#!/usr/bin/env sh
# Starts the Python intelligence service on port 8001 (macOS / Linux)
cd "$(dirname "$0")/../intelligence-service" || exit 1
[ -d .venv ] || python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
python -m uvicorn app.main:app --port 8001
