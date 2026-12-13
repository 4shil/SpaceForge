# SpaceForge Local FloorPlan ML Service

Locally trained multi-task segmentation + OpenCV vectorization service for converting 2D floor-plan images into editable SpaceForge `LayoutCandidate` v2 plans.

## Setup

```bash
cd services/floorplan-ml
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

## 1. Prepare Dataset & Train Your Local Model

Convert CubiCasa5k (`model.svg` + `F1_scaled.png`) into paired masks, or generate synthetic demo samples to test the pipeline immediately:

```bash
# Option A: CubiCasa5k
python prepare_cubicasa.py --cubicasa-dir /path/to/cubicasa5k --out-dir ./data

# Option B: Quick synthetic smoke-test dataset
python prepare_cubicasa.py --synthetic-demo 24 --out-dir ./data
```

Then train and export ONNX:

```bash
python train.py --data-dir ./data --epochs 40 --img-size 768 --export-onnx weights/floorplan.onnx
python eval.py --data-dir ./data/val --onnx weights/floorplan.onnx
```

## 2. Run the Local Inference Server

```bash
uvicorn server:app --host 127.0.0.1 --port 8001
```

SpaceForge's `/api/ai/extract-plan` route connects to `http://127.0.0.1:8001` by default (override with `SPACEFORGE_FLOORPLAN_ML_URL`).
