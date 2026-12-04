@echo off
REM Starts the Python intelligence service on port 8001 (Windows)
cd /d "%~dp0..\intelligence-service"
if not exist .venv ( python -m venv .venv )
call .venv\Scripts\activate.bat
pip install -r requirements.txt
python -m uvicorn app.main:app --port 8001
