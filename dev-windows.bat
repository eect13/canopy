@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul || (
  echo Canopy needs Node.js 22 or newer.
  pause
  exit /b 1
)
where cargo >nul 2>nul || (
  echo Canopy needs Rust. Install rustup, then run this again.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

echo Starting Canopy for Windows...
call npm run tauri:dev
if errorlevel 1 (
  pause
  exit /b 1
)
endlocal
