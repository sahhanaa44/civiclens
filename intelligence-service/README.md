# CivicLens Intelligence Service

Stateless FastAPI service. The Node server sends complaint data; this service returns calculated results.

    python -m venv .venv && .venv\Scripts\activate      (Windows)   |   source .venv/bin/activate   (macOS/Linux)
    pip install -r requirements.txt
    python -m uvicorn app.main:app --port 8001
    pytest                                                          # 24 algorithm and API tests

Endpoints (all POST except /health and /config): `/analyze/duplicate`, `/analyze/classification`, `/analyze/priority`,
`/analyze/priority/batch`, `/analyze/hotspots`, `/analyze/prediction`, `/analyze/risk`, `/analyze/risk/batch`, `/analyze/image`.
Interactive API docs: http://127.0.0.1:8001/docs
