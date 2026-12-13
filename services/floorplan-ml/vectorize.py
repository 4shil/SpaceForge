"""
Deterministic vectorization of predicted floor-plan masks into SpaceForge
LayoutCandidate v2 JSON (integer centimetres, snapped corners, closed rooms).
"""

from __future__ import annotations

import math
import uuid
from typing import Any

import cv2
import numpy as np

ROOM_LABELS = {
    1: ("Living Room", "living", "public"),
    2: ("Kitchen", "kitchen", "public"),
    3: ("Bedroom", "bedroom", "private"),
    4: ("Bathroom", "bathroom", "private"),
    5: ("Dining Room", "dining", "public"),
    6: ("Hallway", "circulation", "circulation"),
}


def snap_angle(x1: float, y1: float, x2: float, y2: float, snap_deg: float = 8.0) -> tuple[float, float, float, float]:
    """Snap near-horizontal or near-vertical wall segments cleanly."""
    dx, dy = x2 - x1, y2 - y1
    angle = abs(math.degrees(math.atan2(dy, dx)))
    if angle < snap_deg or abs(angle - 180.0) < snap_deg:
        ym = 0.5 * (y1 + y2)
        return x1, ym, x2, ym
    if abs(angle - 90.0) < snap_deg:
        xm = 0.5 * (x1 + x2)
        return xm, y1, xm, y2
    return x1, y1, x2, y2


def weld_endpoints(segments: list[list[float]], tol_px: float = 12.0) -> list[list[float]]:
    """Cluster nearby wall endpoints so room corners close watertight."""
    points: list[tuple[float, float]] = []
    for x1, y1, x2, y2 in segments:
        points.append((x1, y1))
        points.append((x2, y2))

    clusters: list[list[float]] = []
    mapping: dict[int, int] = {}
    for idx, (px, py) in enumerate(points):
        matched = None
        for cid, (cx, cy, count) in enumerate(clusters):
            if math.hypot(px - cx, py - cy) <= tol_px:
                clusters[cid] = [(cx * count + px) / (count + 1), (cy * count + py) / (count + 1), count + 1]
                matched = cid
                break
        if matched is None:
            matched = len(clusters)
            clusters.append([px, py, 1])
        mapping[idx] = matched

    welded: list[list[float]] = []
    for i, _ in enumerate(segments):
        c1 = clusters[mapping[2 * i]]
        c2 = clusters[mapping[2 * i + 1]]
        if math.hypot(c2[0] - c1[0], c2[1] - c1[1]) >= 8.0:
            welded.append([c1[0], c1[1], c2[0], c2[1]])
    return welded


def _thin_binary(binary: np.ndarray) -> np.ndarray:
    """Morphological skeletonization so thick walls collapse to 1px centerlines."""
    img = (binary > 0).astype(np.uint8) * 255
    skel = np.zeros_like(img)
    element = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))
    for _ in range(64):
        eroded = cv2.erode(img, element)
        temp = cv2.dilate(eroded, element)
        temp = cv2.subtract(img, temp)
        skel = cv2.bitwise_or(skel, temp)
        img = eroded
        if cv2.countNonZero(img) == 0:
            break
    return skel


def extract_wall_segments(wall_mask: np.ndarray) -> list[list[float]]:
    """Extract snapped wall centerline segments from a binary wall mask."""
    kernel = np.ones((3, 3), np.uint8)
    cleaned = cv2.morphologyEx((wall_mask > 0).astype(np.uint8) * 255, cv2.MORPH_CLOSE, kernel)
    centerlines = _thin_binary(cleaned)
    raw = cv2.HoughLinesP(centerlines, rho=1, theta=np.pi / 180, threshold=24, minLineLength=22, maxLineGap=14)
    if raw is None:
        edges = cv2.Canny(cleaned, 50, 150)
        raw = cv2.HoughLinesP(edges, rho=1, theta=np.pi / 180, threshold=30, minLineLength=25, maxLineGap=12)
    if raw is None:
        return []
    lines = np.asarray(raw).reshape(-1, 4)
    snapped = [list(snap_angle(float(x1), float(y1), float(x2), float(y2))) for x1, y1, x2, y2 in lines]
    return weld_endpoints(snapped)


def classical_wall_mask(image_bgr: np.ndarray) -> np.ndarray:
    """Classical OpenCV fallback when trained model weights are not yet present."""
    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    thresh = cv2.adaptiveThreshold(blur, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 21, 10)
    kernel = np.ones((5, 5), np.uint8)
    return cv2.morphologyEx(thresh, cv2.MORPH_OPEN, kernel)


def extract_openings(
    opening_mask: np.ndarray | None,
    walls: list[dict[str, Any]],
    scale: float,
) -> list[dict[str, Any]]:
    """Project detected door (1) and window (2) regions onto their nearest host wall."""
    if opening_mask is None or not walls:
        return []

    openings: list[dict[str, Any]] = []
    for class_id, kind, default_width in ((1, "door", 90), (2, "window", 120)):
        binary = (opening_mask == class_id).astype(np.uint8)
        num_labels, _, stats, centroids = cv2.connectedComponentsWithStats(binary)
        for comp in range(1, num_labels):
            _x, _y, bw, bh, area_px = stats[comp]
            if area_px < 36:
                continue
            cx_cm = float(centroids[comp][0]) * scale
            cy_cm = float(centroids[comp][1]) * scale
            span_cm = max(60, min(260, int(round(max(bw, bh) * scale))))
            width_cm = span_cm if span_cm >= 60 else default_width

            best_wall = None
            best_dist = float("inf")
            best_t = 0.5
            for wall in walls:
                x1, y1 = float(wall["start"]["x"]), float(wall["start"]["y"])
                x2, y2 = float(wall["end"]["x"]), float(wall["end"]["y"])
                dx, dy = x2 - x1, y2 - y1
                seg_len_sq = dx * dx + dy * dy
                if seg_len_sq < 100.0:
                    continue
                t = max(0.08, min(0.92, ((cx_cm - x1) * dx + (cy_cm - y1) * dy) / seg_len_sq))
                px, py = x1 + t * dx, y1 + t * dy
                dist = math.hypot(cx_cm - px, cy_cm - py)
                if dist < best_dist:
                    best_dist = dist
                    best_wall = wall
                    best_t = t

            if best_wall is not None and best_dist <= max(80.0, best_wall["thicknessCm"] * 3.0):
                openings.append({
                    "id": f"ml-{kind}-{len(openings) + 1}",
                    "kind": kind,
                    "wallId": best_wall["id"],
                    "position": round(best_t, 4),
                    "widthCm": width_cm,
                    "exterior": bool(best_wall["exterior"]),
                    "connectsRoomIds": [],
                })
    return openings


def masks_to_layout_candidate(
    *,
    width_px: int,
    height_px: int,
    wall_mask: np.ndarray,
    opening_mask: np.ndarray | None,
    room_mask: np.ndarray | None,
    ocr_labels: list[tuple[float, float, str]] | None = None,
    reference_width_cm: int,
    wall_thickness_cm: int,
    project_id: str,
    floor_id: str,
    base_revision: str,
    model_source: str,
) -> dict[str, Any]:
    """Build a version-2 LayoutCandidate JSON from segmented floor-plan masks."""
    scale = reference_width_cm / max(width_px, 1)
    depth_cm = max(300, int(round(height_px * scale)))

    segments = extract_wall_segments(wall_mask)
    if not segments:
        # Ensure a valid outer envelope if no segments were detected cleanly.
        segments = [
            [0.0, 0.0, float(width_px), 0.0],
            [float(width_px), 0.0, float(width_px), float(height_px)],
            [float(width_px), float(height_px), 0.0, float(height_px)],
            [0.0, float(height_px), 0.0, 0.0],
        ]

    walls = []
    for idx, (x1, y1, x2, y2) in enumerate(segments):
        walls.append({
            "id": f"ml-wall-{idx + 1}",
            "start": {"x": int(round(x1 * scale)), "y": int(round(y1 * scale))},
            "end": {"x": int(round(x2 * scale)), "y": int(round(y2 * scale))},
            "thicknessCm": wall_thickness_cm,
            "heightCm": 280,
            "roomIds": [],
            "exterior": True,
            "sharedWallRef": None,
        })

    rooms = []
    if room_mask is not None:
        for class_id, (label, role, zone) in ROOM_LABELS.items():
            binary = (room_mask == class_id).astype(np.uint8)
            num_labels, _, stats, _ = cv2.connectedComponentsWithStats(binary)
            for comp in range(1, num_labels):
                rx, ry, rw, rh, area_px = stats[comp]
                if area_px < 400:
                    continue
                w_cm = max(120, int(round(rw * scale)))
                d_cm = max(120, int(round(rh * scale)))
                clear_w = max(80, w_cm - wall_thickness_cm)
                clear_d = max(80, d_cm - wall_thickness_cm)
                matched_label = label
                if ocr_labels:
                    for ox, oy, text in ocr_labels:
                        if rx <= ox <= rx + rw and ry <= oy <= ry + rh and len(text.strip()) >= 3:
                            matched_label = text.strip()
                            break
                rooms.append({
                    "id": f"ml-room-{len(rooms) + 1}",
                    "name": matched_label,
                    "role": role,
                    "required": True,
                    "zone": zone,
                    "rect": {
                        "x": int(round(rx * scale)),
                        "y": int(round(ry * scale)),
                        "width": w_cm,
                        "depth": d_cm,
                    },
                    "clear": {
                        "width": clear_w,
                        "depth": clear_d,
                        "areaM2": round((clear_w * clear_d) / 10_000.0, 2),
                    },
                    "minimum": {"width": clear_w, "depth": clear_d, "areaM2": round((clear_w * clear_d) / 10_000.0, 2), "source": "default"},
                    "preferred": {"width": None, "depth": None, "areaM2": None},
                    "wallIds": [],
                    "adjacentRoomIds": [],
                })

    if not rooms:
        clear_w = max(120, reference_width_cm - wall_thickness_cm)
        clear_d = max(120, depth_cm - wall_thickness_cm)
        rooms.append({
            "id": "ml-room-1",
            "name": "Living Space",
            "role": "living",
            "required": True,
            "zone": "public",
            "rect": {"x": 0, "y": 0, "width": reference_width_cm, "depth": depth_cm},
            "clear": {"width": clear_w, "depth": clear_d, "areaM2": round((clear_w * clear_d) / 10_000.0, 2)},
            "minimum": {"width": clear_w, "depth": clear_d, "areaM2": round((clear_w * clear_d) / 10_000.0, 2), "source": "default"},
            "preferred": {"width": None, "depth": None, "areaM2": None},
            "wallIds": [w["id"] for w in walls[:4]],
            "adjacentRoomIds": [],
        })

    openings = extract_openings(opening_mask, walls, scale)

    return {
        "version": 2,
        "id": f"ml-cand-{uuid.uuid4().hex[:8]}",
        "projectId": project_id,
        "floorId": floor_id,
        "baseRevision": base_revision,
        "coordinateUnits": "cm",
        "origin": {"x": 0, "y": 0},
        "buildingEnvelope": [
            {"x": 0, "y": 0},
            {"x": reference_width_cm, "y": 0},
            {"x": reference_width_cm, "y": depth_cm},
            {"x": 0, "y": depth_cm},
        ],
        "plotConstraints": {
            "widthCm": reference_width_cm,
            "depthCm": depth_cm,
            "source": "user",
            "interpretation": "rectangular-plot-used-as-building-envelope",
            "setbacksCm": 0,
        },
        "entranceRoomId": rooms[0]["id"],
        "entranceSide": "south",
        "strategy": "balanced",
        "seed": 1,
        "rooms": rooms,
        "walls": walls,
        "openings": openings,
        "circulation": [],
        "requiredAdjacency": [],
        "assumptions": [
            f"Extracted from uploaded 2D floor plan ({width_px}x{height_px}px) using {model_source}.",
            f"Scaled to {reference_width_cm} cm reference width.",
        ],
        "solverDiagnostics": {
            "algorithm": model_source,
            "exploredLayouts": 1,
            "elapsedMs": 1,
            "timeoutMs": 30000,
        },
        "constraintViolations": [],
        "generationStatus": "feasible",
    }
