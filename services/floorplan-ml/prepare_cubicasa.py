"""
Prepare paired training/validation masks for FloorPlanMultiTaskUNet.

Supports:
  1. CubiCasa5k SVG + PNG folders:
     python prepare_cubicasa.py --cubicasa-dir /path/to/cubicasa5k --out-dir ./data
  2. Synthetic floor-plan generator for immediate smoke-testing of train.py & eval.py:
     python prepare_cubicasa.py --synthetic-demo 24 --out-dir ./data
"""

from __future__ import annotations

import argparse
import re
import xml.etree.ElementTree as ET
from pathlib import Path

import cv2
import numpy as np

ROOM_CLASS_MAP = {
    "livingroom": 1,
    "living": 1,
    "kitchen": 2,
    "bedroom": 3,
    "bath": 4,
    "bathroom": 4,
    "wc": 4,
    "toilet": 4,
    "dining": 5,
    "hall": 6,
    "corridor": 6,
    "entry": 6,
    "lobby": 6,
}


def _parse_points(points_attr: str) -> np.ndarray | None:
    nums = [float(v) for v in re.findall(r"[-+]?\d*\.?\d+", points_attr)]
    if len(nums) < 6:
        return None
    pts = np.array(nums, dtype=np.float32).reshape(-1, 2)
    return np.round(pts).astype(np.int32)


def build_junction_heatmaps(wall_mask: np.ndarray, sigma: float = 4.0) -> np.ndarray:
    """Derive 4-channel corner/junction Gaussian heatmaps from a wall mask."""
    h, w = wall_mask.shape[:2]
    heatmaps = np.zeros((4, h, w), dtype=np.float32)
    gray = (wall_mask > 127).astype(np.float32)
    corners = cv2.goodFeaturesToTrack(gray, maxCorners=120, qualityLevel=0.05, minDistance=12)
    if corners is None:
        return heatmaps
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    denom = 2.0 * sigma * sigma
    for idx, pt in enumerate(corners):
        cx, cy = float(pt[0][0]), float(pt[0][1])
        ch = idx % 4
        blob = np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / denom)
        heatmaps[ch] = np.maximum(heatmaps[ch], blob)
    return heatmaps


def convert_cubicasa_sample(sample_dir: Path, out_split: Path, name: str) -> bool:
    img_path = sample_dir / "F1_scaled.png"
    if not img_path.exists():
        img_path = sample_dir / "F1_original.png"
    svg_path = sample_dir / "model.svg"
    if not img_path.exists() or not svg_path.exists():
        return False

    image = cv2.imread(str(img_path))
    if image is None:
        return False
    h, w = image.shape[:2]

    wall_mask = np.zeros((h, w), dtype=np.uint8)
    opening_mask = np.zeros((h, w), dtype=np.uint8)
    room_mask = np.zeros((h, w), dtype=np.uint8)

    tree = ET.parse(svg_path)
    root = tree.getroot()
    for elem in root.iter():
        cls = (elem.attrib.get("class") or elem.attrib.get("id") or "").lower()
        for poly in elem.findall(".//{*}polygon"):
            pts = _parse_points(poly.attrib.get("points", ""))
            if pts is None:
                continue
            if "wall" in cls:
                cv2.fillPoly(wall_mask, [pts], 255)
            elif "door" in cls:
                cv2.fillPoly(opening_mask, [pts], 1)
            elif "window" in cls:
                cv2.fillPoly(opening_mask, [pts], 2)
            elif "space" in cls or "room" in cls:
                room_id = 1
                for key, cid in ROOM_CLASS_MAP.items():
                    if key in cls:
                        room_id = cid
                        break
                cv2.fillPoly(room_mask, [pts], room_id)

    for sub in ("images", "walls", "openings", "rooms", "junctions"):
        (out_split / sub).mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out_split / "images" / f"{name}.png"), image)
    cv2.imwrite(str(out_split / "walls" / f"{name}.png"), wall_mask)
    cv2.imwrite(str(out_split / "openings" / f"{name}.png"), opening_mask)
    cv2.imwrite(str(out_split / "rooms" / f"{name}.png"), room_mask)
    np.save(str(out_split / "junctions" / f"{name}.npy"), build_junction_heatmaps(wall_mask))
    return True


def generate_synthetic_sample(out_split: Path, idx: int, size: int = 768) -> None:
    """Generate a clean synthetic 2D floor plan + ground-truth masks for pipeline testing."""
    rng = np.random.default_rng(1000 + idx)
    image = np.full((size, size, 3), 248, dtype=np.uint8)
    wall_mask = np.zeros((size, size), dtype=np.uint8)
    opening_mask = np.zeros((size, size), dtype=np.uint8)
    room_mask = np.zeros((size, size), dtype=np.uint8)

    margin = int(rng.integers(70, 110))
    x0, y0 = margin, margin
    x1, y1 = size - margin, size - margin
    split_x = int(rng.integers(int(size * 0.4), int(size * 0.6)))
    split_y = int(rng.integers(int(size * 0.42), int(size * 0.62)))
    t = int(rng.integers(10, 16))

    # Room regions (living=1, kitchen=2, bedroom=3, bathroom=4)
    cv2.rectangle(room_mask, (x0, y0), (split_x, split_y), 1, -1)
    cv2.rectangle(room_mask, (split_x, y0), (x1, split_y), 2, -1)
    cv2.rectangle(room_mask, (x0, split_y), (split_x, y1), 3, -1)
    cv2.rectangle(room_mask, (split_x, split_y), (x1, y1), 4, -1)

    # Walls on both image and mask
    wall_lines = [
        ((x0, y0), (x1, y0)),
        ((x1, y0), (x1, y1)),
        ((x1, y1), (x0, y1)),
        ((x0, y1), (x0, y0)),
        ((split_x, y0), (split_x, y1)),
        ((x0, split_y), (x1, split_y)),
    ]
    for p1, p2 in wall_lines:
        cv2.line(image, p1, p2, (28, 28, 28), t)
        cv2.line(wall_mask, p1, p2, 255, t)

    # Doors (class 1) and windows (class 2)
    door_y = (y0 + split_y) // 2
    cv2.line(image, (split_x, door_y - 18), (split_x, door_y + 18), (248, 248, 248), t + 2)
    cv2.line(opening_mask, (split_x, door_y - 18), (split_x, door_y + 18), 1, t)

    win_x = (x0 + split_x) // 2
    cv2.line(image, (win_x - 24, y0), (win_x + 24, y0), (70, 150, 220), t + 2)
    cv2.line(opening_mask, (win_x - 24, y0), (win_x + 24, y0), 2, t)

    for sub in ("images", "walls", "openings", "rooms", "junctions"):
        (out_split / sub).mkdir(parents=True, exist_ok=True)
    stem = f"syn_{idx:04d}"
    cv2.imwrite(str(out_split / "images" / f"{stem}.png"), image)
    cv2.imwrite(str(out_split / "walls" / f"{stem}.png"), wall_mask)
    cv2.imwrite(str(out_split / "openings" / f"{stem}.png"), opening_mask)
    cv2.imwrite(str(out_split / "rooms" / f"{stem}.png"), room_mask)
    np.save(str(out_split / "junctions" / f"{stem}.npy"), build_junction_heatmaps(wall_mask))


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare floor-plan training dataset")
    parser.add_argument("--cubicasa-dir", type=Path, default=None)
    parser.add_argument("--synthetic-demo", type=int, default=0, help="Generate N synthetic plans instead")
    parser.add_argument("--out-dir", type=Path, default=Path("data"))
    parser.add_argument("--val-ratio", type=float, default=0.15)
    args = parser.parse_args()

    if args.synthetic_demo > 0:
        n_val = max(1, int(round(args.synthetic_demo * args.val_ratio)))
        for i in range(args.synthetic_demo):
            split = args.out_dir / ("val" if i < n_val else "train")
            generate_synthetic_sample(split, i)
        print(f"Generated {args.synthetic_demo} synthetic samples in {args.out_dir}")
        return

    if args.cubicasa_dir is None or not args.cubicasa_dir.exists():
        raise SystemExit("Provide --cubicasa-dir <path> or --synthetic-demo <count>.")

    sample_dirs = sorted({p.parent for p in args.cubicasa_dir.rglob("model.svg")})
    n_val = max(1, int(round(len(sample_dirs) * args.val_ratio)))
    converted = 0
    for idx, sample_dir in enumerate(sample_dirs):
        split = args.out_dir / ("val" if idx < n_val else "train")
        if convert_cubicasa_sample(sample_dir, split, f"cc_{idx:05d}"):
            converted += 1
    print(f"Converted {converted}/{len(sample_dirs)} CubiCasa5k samples into {args.out_dir}")


if __name__ == "__main__":
    main()
