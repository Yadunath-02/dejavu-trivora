@echo off
cd /d "%~dp0"

echo ============================================================
echo   DejaVu - Launching Local Stack (FastAPI + React Web UI)
echo ============================================================
echo.

if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Virtual environment .venv was not found.
    echo Please double-click setup.bat first to install dependencies.
    echo.
    pause
    exit /b 1
)

echo Starting FastAPI backend on http://127.0.0.1:8000 ...
start "DejaVu Backend (FastAPI)" cmd /k ".venv\Scripts\python.exe -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000"

timeout /t 2 /nobreak >nul

where npm >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] npm was not found on PATH. Install Node.js 18+ or run Streamlit backup manually:
    echo         .venv\Scripts\python.exe -m streamlit run frontend/app.py
    pause
    exit /b 1
)

if not exist "web\node_modules" (
    echo Installing web dependencies first...
    pushd web
    call npm install
    popd
)

echo Starting React frontend on http://localhost:5173 ...
start "DejaVu Web (Vite + React)" cmd /k "cd /d "%~dp0web" && npm run dev"

timeout /t 2 /nobreak >nul
start "" http://localhost:5173

echo.
echo Both services are starting in separate windows:
echo   - FastAPI API Docs : http://127.0.0.1:8000/docs
echo   - DejaVu Web UI    : http://localhost:5173
echo   (Streamlit backup remains available at frontend/app.py)
echo.
exit /b 0
