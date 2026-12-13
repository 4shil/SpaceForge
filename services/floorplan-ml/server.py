"""Local FastAPI inference server for SpaceForge 2D floor-plan extraction."""

from __future__ import annotations

import base64
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from vectorize import classical_wall_mask, masks_to_layout_candidate

ONNX_PATH = Path(__file__).parent / "weights" / "floorplan.onnx"
PT_PATH = Path(__file__).parent / "weights" / "floorplan.pt"

app = FastAPI(title="SpaceForge FloorPlan ML Service", version="0.1.0")

_ort_session = None
if ONNX_PATH.exists():
    import onnxruntime as ort
    _ort_session = ort.InferenceSession(str(ONNX_PATH), providers=["CPUExecutionProvider"])

_ocr_reader = None
try:
    import easyocr  # type: ignore
    _ocr_reader = easyocr.Reader(["en"], gpu=False, verbose=False)
except Exception:
    _ocr_reader = None


class ExtractPlanRequest(BaseModel):
    imageBase64: str
    mimeType: str
    widthPx: int
    heightPx: int
    referenceWidthCm: int
    wallThicknessCm: int = 15
    projectId: str = "project"
    floorId: str = "floor"
    baseRevision: str = ""


@app.get("/health")
def health() -> dict[str, object]:
    return {
        "ok": True,
        "onnxLoaded": _ort_session is not None,
        "ptExists": PT_PATH.exists(),
    }


@app.post("/extract-plan")
def extract_plan(req: ExtractPlanRequest) -> dict[str, object]:
    try:
        raw_bytes = base64.b64decode(req.imageBase64)
        arr = np.frombuffer(raw_bytes, dtype=np.uint8)
        image_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if image_bgr is None:
            raise ValueError("Could not decode image bytes.")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image: {exc}") from exc

    h, w = image_bgr.shape[:2]
    diagnostics: list[str] = []

    if _ort_session is not None:
        img_size = 768
        rgb = cv2.cvtColor(cv2.resize(image_bgr, (img_size, img_size)), cv2.COLOR_BGR2RGB)
        inp = (rgb.transpose(2, 0, 1).astype(np.float32) / 255.0)[None, ...]
        wall_logits, _junc, opening_logits, room_logits = _ort_session.run(None, {"image": inp})
        wall_prob = 1.0 / (1.0 + np.exp(-wall_logits[0, 0]))
        wall_mask = cv2.resize((wall_prob > 0.5).astype(np.uint8) * 255, (w, h), interpolation=cv2.INTER_NEAREST)

        door_prob = 1.0 / (1.0 + np.exp(-opening_logits[0, 0]))
        win_prob = 1.0 / (1.0 + np.exp(-opening_logits[0, 1]))
        opening_cls = np.zeros_like(door_prob, dtype=np.uint8)
        opening_cls[door_prob > 0.5] = 1
        opening_cls[(win_prob > 0.5) & (win_prob >= door_prob)] = 2
        opening_mask = cv2.resize(opening_cls, (w, h), interpolation=cv2.INTER_NEAREST)

        room_cls = np.argmax(room_logits[0], axis=0).astype(np.uint8)
        room_mask = cv2.resize(room_cls, (w, h), interpolation=cv2.INTER_NEAREST)
        model_source = "local-unet-onnx"
        diagnostics.append(f"Inference ran with trained ONNX weights ({ONNX_PATH.name}).")
    else:
        wall_mask = classical_wall_mask(image_bgr)
        opening_mask = None
        room_mask = None
        model_source = "opencv-fallback (train weights/floorplan.onnx for ML segmentation)"
        diagnostics.append("No trained ONNX weights found at weights/floorplan.onnx; used OpenCV threshold fallback.")

    ocr_labels: list[tuple[float, float, str]] = []
    if _ocr_reader is not None:
        try:
            for bbox, text, conf in _ocr_reader.readtext(image_bgr):
                if conf >= 0.45 and text.strip():
                    cx = sum(pt[0] for pt in bbox) / 4.0
                    cy = sum(pt[1] for pt in bbox) / 4.0
                    ocr_labels.append((float(cx), float(cy), str(text)))
        except Exception:
            pass

    candidate = masks_to_layout_candidate(
        width_px=w,
        height_px=h,
        wall_mask=wall_mask,
        opening_mask=opening_mask,
        room_mask=room_mask,
        ocr_labels=ocr_labels,
        reference_width_cm=req.referenceWidthCm,
        wall_thickness_cm=req.wallThicknessCm,
        project_id=req.projectId,
        floor_id=req.floorId,
        base_revision=req.baseRevision,
        model_source=model_source,
    )

    return {
        "candidate": candidate,
        "modelSource": model_source,
        "diagnostics": diagnostics,
    }
