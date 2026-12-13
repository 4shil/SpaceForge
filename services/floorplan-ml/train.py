"""
Training script for FloorPlanMultiTaskUNet on CubiCasa5k-style paired masks.

Expected dataset layout:
  data/
    train/
      images/     (*.png / *.jpg)
      walls/      (*.png binary 0/255)
      junctions/  (*.npy shape (4, H, W) float32 in [0, 1], optional)
      openings/   (*.png 0=bg, 1=door, 2=window)
      rooms/      (*.png 0..6 semantic room class IDs)
    val/
      ...

Run:
  python train.py --data-dir ./data --epochs 40 --img-size 768 --export-onnx weights/floorplan.onnx
"""

from __future__ import annotations

import argparse
from pathlib import Path

import cv2
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.data import DataLoader, Dataset

from model import FloorPlanMultiTaskUNet, build_model


class FloorPlanDataset(Dataset):
    """Loads paired floor-plan images and multi-task supervision masks."""

    def __init__(self, split_dir: Path, img_size: int = 768, augment: bool = False) -> None:
        self.img_dir = split_dir / "images"
        self.wall_dir = split_dir / "walls"
        self.junction_dir = split_dir / "junctions"
        self.opening_dir = split_dir / "openings"
        self.room_dir = split_dir / "rooms"
        self.img_size = img_size
        self.augment = augment
        self.samples = sorted(
            [p for p in self.img_dir.iterdir() if p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}]
        )
        if not self.samples:
            raise FileNotFoundError(f"No training images found in {self.img_dir}")

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, idx: int) -> dict[str, torch.Tensor]:
        img_path = self.samples[idx]
        stem = img_path.stem

        image = cv2.cvtColor(cv2.imread(str(img_path)), cv2.COLOR_BGR2RGB)
        wall = self._read_mask(self.wall_dir / f"{stem}.png", image.shape[:2])
        opening = self._read_mask(self.opening_dir / f"{stem}.png", image.shape[:2])
        room = self._read_mask(self.room_dir / f"{stem}.png", image.shape[:2])

        j_path = self.junction_dir / f"{stem}.npy"
        if j_path.exists():
            junction = np.load(str(j_path)).astype(np.float32)
        else:
            junction = np.zeros((4, image.shape[0], image.shape[1]), dtype=np.float32)

        image = cv2.resize(image, (self.img_size, self.img_size), interpolation=cv2.INTER_AREA)
        wall = cv2.resize(wall, (self.img_size, self.img_size), interpolation=cv2.INTER_NEAREST)
        opening = cv2.resize(opening, (self.img_size, self.img_size), interpolation=cv2.INTER_NEAREST)
        room = cv2.resize(room, (self.img_size, self.img_size), interpolation=cv2.INTER_NEAREST)
        junction = np.stack(
            [cv2.resize(junction[c], (self.img_size, self.img_size), interpolation=cv2.INTER_LINEAR) for c in range(4)],
            axis=0,
        )

        if self.augment:
            k = np.random.randint(0, 4)
            if k:
                image = np.rot90(image, k).copy()
                wall = np.rot90(wall, k).copy()
                opening = np.rot90(opening, k).copy()
                room = np.rot90(room, k).copy()
                junction = np.rot90(junction, k, axes=(1, 2)).copy()
            if np.random.rand() < 0.5:
                alpha = np.random.uniform(0.85, 1.15)
                beta = np.random.uniform(-12, 12)
                image = np.clip(image.astype(np.float32) * alpha + beta, 0, 255).astype(np.uint8)

        img_t = torch.from_numpy(image.transpose(2, 0, 1)).float() / 255.0
        wall_t = torch.from_numpy((wall > 127).astype(np.float32)).unsqueeze(0)
        opening_t = torch.stack(
            [
                torch.from_numpy((opening == 1).astype(np.float32)),
                torch.from_numpy((opening == 2).astype(np.float32)),
            ],
            dim=0,
        )
        room_t = torch.from_numpy(np.clip(room, 0, FloorPlanMultiTaskUNet.NUM_ROOM_CLASSES - 1)).long()
        junction_t = torch.from_numpy(junction).float()

        return {
            "image": img_t,
            "walls": wall_t,
            "junctions": junction_t,
            "openings": opening_t,
            "rooms": room_t,
        }

    @staticmethod
    def _read_mask(path: Path, hw: tuple[int, int]) -> np.ndarray:
        if path.exists():
            m = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
            if m is not None:
                return m
        return np.zeros(hw, dtype=np.uint8)


def dice_loss(logits: torch.Tensor, targets: torch.Tensor, eps: float = 1e-5) -> torch.Tensor:
    probs = torch.sigmoid(logits)
    num = 2.0 * (probs * targets).sum(dim=(2, 3)) + eps
    den = probs.sum(dim=(2, 3)) + targets.sum(dim=(2, 3)) + eps
    return (1.0 - num / den).mean()


def compute_loss(preds: dict[str, torch.Tensor], batch: dict[str, torch.Tensor]) -> torch.Tensor:
    bce = nn.BCEWithLogitsLoss()
    wall_loss = bce(preds["walls"], batch["walls"]) + dice_loss(preds["walls"], batch["walls"])
    opening_loss = bce(preds["openings"], batch["openings"]) + dice_loss(preds["openings"], batch["openings"])
    junction_loss = F.mse_loss(torch.sigmoid(preds["junctions"]), batch["junctions"])
    room_loss = F.cross_entropy(preds["rooms"], batch["rooms"])
    return wall_loss + opening_loss + 0.5 * junction_loss + 0.75 * room_loss


@torch.no_grad()
def evaluate_wall_iou(model: nn.Module, loader: DataLoader, device: torch.device) -> float:
    model.eval()
    ious: list[float] = []
    for batch in loader:
        imgs = batch["image"].to(device)
        gt = batch["walls"].to(device) > 0.5
        pred = torch.sigmoid(model(imgs)["walls"]) > 0.5
        inter = (pred & gt).sum().item()
        union = (pred | gt).sum().item()
        ious.append(inter / max(union, 1))
    return float(np.mean(ious)) if ious else 0.0


def export_onnx(model: nn.Module, img_size: int, output_path: Path) -> None:
    model.eval()
    output_path.parent.mkdir(parents=True, exist_ok=True)
    dummy = torch.randn(1, 3, img_size, img_size)
    torch.onnx.export(
        model.cpu(),
        dummy,
        str(output_path),
        input_names=["image"],
        output_names=["walls", "junctions", "openings", "rooms"],
        dynamic_axes={"image": {0: "batch", 2: "height", 3: "width"}},
        opset_version=17,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Train FloorPlanMultiTaskUNet")
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--epochs", type=int, default=40)
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--img-size", type=int, default=768)
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--backbone", choices=["resnet34", "unet"], default="resnet34")
    parser.add_argument("--base-channels", type=int, default=32)
    parser.add_argument("--no-pretrained", action="store_true")
    parser.add_argument("--num-workers", type=int, default=0)
    parser.add_argument("--save-pt", type=Path, default=Path("weights/floorplan.pt"))
    parser.add_argument("--export-onnx", type=Path, default=Path("weights/floorplan.onnx"))
    args = parser.parse_args()

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    train_ds = FloorPlanDataset(args.data_dir / "train", img_size=args.img_size, augment=True)
    val_ds = FloorPlanDataset(args.data_dir / "val", img_size=args.img_size, augment=False)
    train_loader = DataLoader(train_ds, batch_size=args.batch_size, shuffle=True, num_workers=args.num_workers)
    val_loader = DataLoader(val_ds, batch_size=args.batch_size, shuffle=False, num_workers=args.num_workers)

    model = build_model(args.backbone, pretrained=not args.no_pretrained).to(device) if args.backbone == "resnet34" else FloorPlanMultiTaskUNet(base_channels=args.base_channels).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)

    best_iou = 0.0
    args.save_pt.parent.mkdir(parents=True, exist_ok=True)

    for epoch in range(1, args.epochs + 1):
        model.train()
        total_loss = 0.0
        for batch in train_loader:
            batch_dev = {k: v.to(device) for k, v in batch.items()}
            optimizer.zero_grad()
            preds = model(batch_dev["image"])
            loss = compute_loss(preds, batch_dev)
            loss.backward()
            optimizer.step()
            total_loss += float(loss.item())

        val_iou = evaluate_wall_iou(model, val_loader, device)
        print(f"Epoch {epoch:03d}/{args.epochs} | loss={total_loss / len(train_loader):.4f} | val_wall_iou={val_iou:.4f}")
        if val_iou >= best_iou:
            best_iou = val_iou
            torch.save(model.state_dict(), args.save_pt)

    model.load_state_dict(torch.load(args.save_pt, map_location="cpu"))
    export_onnx(model, args.img_size, args.export_onnx)
    print(f"Saved best PyTorch weights ({best_iou:.4f} wall IoU) -> {args.save_pt}")
    print(f"Exported ONNX model -> {args.export_onnx}")


if __name__ == "__main__":
    main()
