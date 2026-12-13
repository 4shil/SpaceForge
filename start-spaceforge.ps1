# Start both the local FloorPlan ML FastAPI server (port 8001) and SpaceForge web app (port 5173).
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$mlDir = Join-Path $root "services\floorplan-ml"
$uvicorn = Join-Path $mlDir ".venv\Scripts\uvicorn.exe"

if (-not (Test-Path $uvicorn)) {
  Write-Host "Python venv not found. Run: cd services/floorplan-ml; python -m venv .venv; .\.venv\Scripts\pip.exe install -r requirements.txt" -ForegroundColor Yellow
  exit 1
}

Write-Host "Starting SpaceForge FloorPlan ML server on http://127.0.0.1:8001 ..." -ForegroundColor Cyan
$mlProc = Start-Process -FilePath $uvicorn -ArgumentList "server:app", "--host", "127.0.0.1", "--port", "8001" -WorkingDirectory $mlDir -PassThru

try {
  Write-Host "Starting SpaceForge web studio on http://localhost:5173 ..." -ForegroundColor Cyan
  Set-Location $root
  npm.cmd run dev
} finally {
  if ($mlProc -and -not $mlProc.HasExited) {
    Stop-Process -Id $mlProc.Id -Force -ErrorAction SilentlyContinue
  }
}
