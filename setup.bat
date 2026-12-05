@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ============================================================
echo   DejaVu - AI Organizational Memory System
echo   TRIVORA 2026 - Project Echo | One-Click Windows Setup
echo ============================================================
echo.

echo [1/6] Checking Python 3.10+ installation...
set "PYTHON_CMD="
python --version >nul 2>&1
if !errorlevel! equ 0 (
    python -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>&1
    if !errorlevel! equ 0 (
        set "PYTHON_CMD=python"
    )
)

if not defined PYTHON_CMD (
    py -3 --version >nul 2>&1
    if !errorlevel! equ 0 (
        py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>&1
        if !errorlevel! equ 0 (
            set "PYTHON_CMD=py -3"
        )
    )
)

if not defined PYTHON_CMD (
    echo.
    echo [ERROR] Python 3.10 or higher was not found on your PATH.
    echo Please install Python 3.10+ from https://www.python.org/downloads/
    echo IMPORTANT: Check "Add Python to PATH" during installation.
    echo.
    pause
    exit /b 1
)

for /f "delims=" %%v in ('!PYTHON_CMD! --version 2^>^&1') do echo       Found %%v using "!PYTHON_CMD!"
echo.

echo [2/6] Setting up virtual environment (.venv)...
if not exist ".venv\Scripts\python.exe" (
    !PYTHON_CMD! -m venv .venv
    if !errorlevel! neq 0 (
        echo.
        echo [ERROR] Failed to create virtual environment in .venv.
        echo.
        pause
        exit /b 1
    )
    echo       Created .venv successfully.
) else (
    echo       Existing .venv found. Reusing .venv.
)
echo.

echo [3/6] Upgrading pip, setuptools, and wheel...
".venv\Scripts\python.exe" -m pip install --upgrade pip setuptools wheel
if !errorlevel! neq 0 (
    echo.
    echo [ERROR] Failed to upgrade pip, setuptools, and wheel.
    echo Check your internet connection and try again.
    echo.
    pause
    exit /b 1
)
echo.

echo [4/6] Installing backend and frontend dependencies...
".venv\Scripts\python.exe" -m pip install -r backend\requirements.txt -r frontend\requirements.txt
if !errorlevel! neq 0 (
    echo.
    echo [ERROR] Failed to install Python dependencies from requirements.txt.
    echo Scroll up to inspect the pip error message.
    echo.
    pause
    exit /b 1
)
echo.

echo [5/6] Checking .env configuration...
if not exist ".env" (
    if exist ".env.example" (
        copy /Y ".env.example" ".env" >nul
        echo       Created .env from .env.example.
        echo.
        echo  ************************************************************
        echo   ACTION REQUIRED: Open .env and paste your real keys for:
        echo     - GEMINI_API_KEY
        echo     - SUPABASE_URL
        echo     - SUPABASE_KEY
        echo  ************************************************************
    ) else (
        echo [WARNING] .env.example was not found; skipping .env creation.
    )
) else (
    echo       Existing .env found. Keeping your current configuration.
)
echo.

echo [6/6] Verifying installed packages...
".venv\Scripts\python.exe" -c "import fastapi, uvicorn, streamlit, supabase, google.genai, pypdf, pydantic, dotenv, requests; print('      All required packages imported successfully!')"
if !errorlevel! neq 0 (
    echo.
    echo [ERROR] Dependency verification failed. Some packages could not be imported.
    echo.
    pause
    exit /b 1
)

echo.
echo ============================================================
echo   SETUP COMPLETE!
echo ============================================================
echo   Next steps:
echo     1. Open .env and add GEMINI_API_KEY, SUPABASE_URL, SUPABASE_KEY
echo     2. Run schema.sql in your Supabase SQL Editor (once per team)
echo     3. Double-click run_local.bat to launch FastAPI + Streamlit
echo ============================================================
echo.
pause
exit /b 0
