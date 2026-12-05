@echo off
cd /d "%~dp0"

echo ============================================================
echo   DejaVu - Launching Local Stack (FastAPI + Streamlit)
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

echo Starting Streamlit frontend on http://localhost:8501 ...
start "DejaVu Frontend (Streamlit)" cmd /k ".venv\Scripts\python.exe -m streamlit run frontend/app.py"

echo.
echo Both services are starting in separate windows:
echo   - FastAPI API Docs : http://127.0.0.1:8000/docs
echo   - Streamlit App    : http://localhost:8501
echo.
exit /b 0
