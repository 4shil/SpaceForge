"""
Evaluate trained FloorPlanMultiTaskUNet weights on a validation split.

Prints Wall IoU/Dice, Door IoU/Dice, Window IoU/Dice, and Room mIoU
for final-year project benchmarking.

Run:
  python eval.py --data-dir ./data/val --onnx weights/floorplan.onnx
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import onnxruntime as ort
from torch.utils.data import DataLoader

from model import FloorPlanMultiTaskUNet
from train import FloorPlanDataset


def binary_metrics(pred: np.ndarray, gt: np.ndarray) -> tuple[float, float]:
    inter = float(np.logical_and(pred, gt).sum())
    union = float(np.logical_or(pred, gt).sum())
    denom = float(pred.sum() + gt.sum())
    iou = inter / union if union > 0 else 1.0
    dice = (2.0 * inter / denom) if denom > 0 else 1.0
    return iou, dice


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate ONNX floor-plan model")
    parser.add_argument("--data-dir", type=Path, default=Path("data/val"))
    parser.add_argument("--onnx", type=Path, default=Path("weights/floorplan.onnx"))
    parser.add_argument("--img-size", type=int, default=768)
    args = parser.parse_args()

    if not args.onnx.exists():
        raise SystemExit(f"ONNX model not found at {args.onnx}")

    ds = FloorPlanDataset(args.data_dir, img_size=args.img_size, augment=False)
    loader = DataLoader(ds, batch_size=1, shuffle=False)
    sess = ort.InferenceSession(str(args.onnx), providers=["CPUExecutionProvider"])

    wall_ious, wall_dices = [], []
    door_ious, door_dices = [], []
    win_ious, win_dices = [], []
    room_ious = []

    for batch in loader:
        inp = batch["image"].numpy()
        wall_l, _junc, open_l, room_l = sess.run(None, {"image": inp})

        wall_pred = (1.0 / (1.0 + np.exp(-wall_l[0, 0]))) > 0.5
        wall_gt = batch["walls"][0, 0].numpy() > 0.5
        wi, wd = binary_metrics(wall_pred, wall_gt)
        wall_ious.append(wi)
        wall_dices.append(wd)

        door_pred = (1.0 / (1.0 + np.exp(-open_l[0, 0]))) > 0.5
        door_gt = batch["openings"][0, 0].numpy() > 0.5
        di, dd = binary_metrics(door_pred, door_gt)
        door_ious.append(di)
        door_dices.append(dd)

        win_pred = (1.0 / (1.0 + np.exp(-open_l[0, 1]))) > 0.5
        win_gt = batch["openings"][0, 1].numpy() > 0.5
        vi, vd = binary_metrics(win_pred, win_gt)
        win_ious.append(vi)
        win_dices.append(vd)

        room_pred = np.argmax(room_l[0], axis=0)
        room_gt = batch["rooms"][0].numpy()
        cls_ious = []
        for cls_id in range(1, FloorPlanMultiTaskUNet.NUM_ROOM_CLASSES):
            gt_c = room_gt == cls_id
            if gt_c.any():
                ci, _ = binary_metrics(room_pred == cls_id, gt_c)
                cls_ious.append(ci)
        if cls_ious:
            room_ious.append(float(np.mean(cls_ious)))

    print(f"Evaluated {len(ds)} validation plans ({args.onnx}):")
    print(f"  Walls   | IoU: {np.mean(wall_ious):.4f} | Dice: {np.mean(wall_dices):.4f}")
    print(f"  Doors   | IoU: {np.mean(door_ious):.4f} | Dice: {np.mean(door_dices):.4f}")
    print(f"  Windows | IoU: {np.mean(win_ious):.4f} | Dice: {np.mean(win_dices):.4f}")
    print(f"  Rooms   | mIoU: {np.mean(room_ious) if room_ious else 0.0:.4f}")


if __name__ == "__main__":
    main()
