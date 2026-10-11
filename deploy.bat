@echo off
setlocal
cd /d "%~dp0"

REM Canopy Windows installer. Needs Node 22, Rust, and WebView2.
REM Output: deploy\windows\Canopy_*_x64-setup.exe
REM The installer is a program window. It does not read desktop icons or the real wallpaper.

where node >nul 2>nul || (
  echo Canopy needs Node 22 or newer.
  exit /b 1
)
where cargo >nul 2>nul || (
  echo Canopy needs Rust. Install rustup, then run this again.
  exit /b 1
)

echo Building Canopy for Windows...
call npm install
if errorlevel 1 exit /b 1

call npx --yes @tauri-apps/cli@2 icon src-tauri\icons\icon.png
if errorlevel 1 exit /b 1

call npx --yes @tauri-apps/cli@2 build --bundles nsis
if errorlevel 1 exit /b 1

if not exist deploy\windows mkdir deploy\windows
copy /Y src-tauri\target\release\bundle\nsis\*.exe deploy\windows\
if errorlevel 1 exit /b 1

echo.
echo Installer is in deploy\windows
endlocal
