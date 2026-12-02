@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-win.ps1"
if errorlevel 1 (
  echo.
  echo Registration failed.
  pause
  exit /b 1
)
echo.
pause
