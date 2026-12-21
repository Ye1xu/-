@echo off
setlocal
cd /d "%~dp0"

where py >nul 2>nul
if %errorlevel%==0 (
  set "PYTHON=py"
) else (
  set "PYTHON=python"
)

echo Starting campus wayfinding demo at http://localhost:8080
start "" cmd /c "timeout /t 1 /nobreak >nul && start http://localhost:8080"
%PYTHON% server.py
endlocal
