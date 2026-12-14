# Start SpaceForge web app (port 5173). External-AI-only: the local FloorPlan ML
# service (services/floorplan-ml) was removed; image extraction uses the
# configured external provider instead.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "Starting SpaceForge web studio on http://localhost:5173 ..." -ForegroundColor Cyan
Set-Location $root
npm.cmd run dev
