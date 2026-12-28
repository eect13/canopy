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

echo Building Canopy installer for Windows...
call npm install
if errorlevel 1 (
  pause
  exit /b 1
)

call npx tauri icon src-tauri\icons\icon.png
if errorlevel 1 (
  pause
  exit /b 1
)

call npm run tauri:build
if errorlevel 1 (
  pause
  exit /b 1
)

if not exist dist-windows mkdir dist-windows
copy /Y src-tauri\target\release\bundle\nsis\*.exe dist-windows\
if errorlevel 1 (
  pause
  exit /b 1
)

echo.
echo Installer saved in dist-windows\
pause
endlocal
