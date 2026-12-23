@echo off
REM Run the Fake News Detector backend and frontend together.
setlocal enabledelayedexpansion
set "ROOT_DIR=%~dp0"
set "BACKEND_DIR=%ROOT_DIR%backend"
set "FRONTEND_DIR=%ROOT_DIR%frontend"

cd /d "%ROOT_DIR%"

REM Start backend in a new terminal
start "Backend" cmd /k "cd /d ""%BACKEND_DIR%"" && node server.js"

REM Start frontend in a new terminal
start "Frontend" cmd /k "cd /d ""%FRONTEND_DIR%"" && python -m http.server 5500"

timeout /t 2 /nobreak

echo.
echo ========================================
echo Backend: http://localhost:5050
echo Frontend: http://localhost:5500
echo ========================================
echo.
echo Visit http://localhost:5500 in your browser
echo.
pause
