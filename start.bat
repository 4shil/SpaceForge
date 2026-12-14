@echo off
setlocal
cd /d "%~dp0"

if not exist "node_modules" (
  echo node_modules not found. Installing dependencies...
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

if /i "%~1"=="dev" (
  echo Starting SpaceForge in dev mode on http://localhost:5173 ...
  call npm run dev
  if errorlevel 1 pause
  exit /b 0
)

if not exist "build\index.js" (
  echo Building production bundle for fast startup...
  set "NODE_ENV=production"
  call npm run build
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

echo Starting SpaceForge on http://localhost:5173 ...
set "PORT=5173"
set "ORIGIN=http://localhost:5173"
node build/index.js

if errorlevel 1 pause
