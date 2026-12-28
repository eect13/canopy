@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul || (
  echo Canopy needs Node.js 22 or newer to run the local web preview.
  pause
  exit /b 1
)

node "%~dp0scripts\preview-launcher.mjs" %*
if errorlevel 1 (
  echo.
  echo Preview stopped with an error.
  pause
  exit /b 1
)
endlocal
