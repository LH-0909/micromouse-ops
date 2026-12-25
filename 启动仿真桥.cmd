@echo off
setlocal
cd /d "%~dp0"
set "PY=py -3"
if exist "..\.venv-micromouse-sitl\Scripts\python.exe" set "PY=..\.venv-micromouse-sitl\Scripts\python.exe"
echo.
echo   MICROMOUSE   /   SITL TELEMETRY    127.0.0.1:8766
echo   -------------------------------------------------
echo   [1] PX4          UDP 14550
echo   [2] ArduPilot    UDP 14552
echo   [3] Bridge demo  Synthetic telemetry
echo   [4] Mission demo  Simulated upload and control
echo   [5] Exit
echo.
choice /c 12345 /n /m "Select a source [1-5] "
if errorlevel 5 exit /b
if errorlevel 4 goto mission
if errorlevel 3 goto demo
if errorlevel 2 goto ardu
set "PORT=14550"
goto live
:ardu
set "PORT=14552"
:live
%PY% -B sim\drone_bridge.py --connection udpin:127.0.0.1:%PORT%
goto finish
:demo
%PY% -B sim\drone_bridge.py --demo
goto finish
:mission
%PY% -B sim\drone_bridge.py --demo --enable-control
:finish
if errorlevel 1 (
  echo See docs\DRONE-SITL.md for setup, Python requirements and port selection.
  pause
)
endlocal
