"""CivicLens intelligence service (FastAPI). Stateless: the Node server sends data, this returns calculated results."""
import hmac
from fastapi import Body, Depends, FastAPI, Header, HTTPException
from . import classification, config, duplicate, gemini, hotspots, image, prediction, priority, risk

app = FastAPI(title="CivicLens Intelligence Service", version="2.0.0")

def auth(x_intelligence_key: str = Header(default="")):
    if config.INTELLIGENCE_API_KEY and not hmac.compare_digest(x_intelligence_key, config.INTELLIGENCE_API_KEY):
        raise HTTPException(status_code=401, detail="Invalid service key")

def need(body, *keys):
    for k in keys:
        if k not in body:
            raise HTTPException(status_code=422, detail=f"Missing field: {k}")

@app.get("/health")
def health():
    return {"status": "ok", "gemini_configured": gemini.configured(), "gemini_model": config.GEMINI_MODEL if gemini.configured() else None}

@app.get("/config", dependencies=[Depends(auth)])
def defaults():
    return {"categories": config.CATEGORIES, "category_department": config.CATEGORY_DEPARTMENT, "duplicate": config.DUPLICATE_DEFAULTS,
            "hotspots": config.HOTSPOT_DEFAULTS, "priority": config.PRIORITY_DEFAULTS, "risk": config.RISK_DEFAULTS}

@app.post("/analyze/duplicate", dependencies=[Depends(auth)])
def a_duplicate(body: dict = Body(...)):
    need(body, "complaint", "existing")
    return duplicate.run(body["complaint"], body["existing"], body.get("params"), body.get("explain", True))

@app.post("/analyze/classification", dependencies=[Depends(auth)])
def a_class(body: dict = Body(...)):
    need(body, "title", "description")
    return classification.run(body["title"], body["description"], body.get("use_gemini", True))

@app.post("/analyze/priority", dependencies=[Depends(auth)])
def a_priority(body: dict = Body(...)):
    need(body, "complaint", "others")
    return priority.run(body["complaint"], body["others"], body.get("config"), body.get("now"))

@app.post("/analyze/priority/batch", dependencies=[Depends(auth)])
def a_priority_batch(body: dict = Body(...)):
    need(body, "complaints")
    return priority.run_batch(body["complaints"], body.get("config"), body.get("now"))

@app.post("/analyze/hotspots/kdistance", dependencies=[Depends(auth)])
def a_kdist(body: dict = Body(...)):
    return hotspots.kdistance(body["complaints"], int(body.get("k", 4)))


@app.post("/analyze/hotspots", dependencies=[Depends(auth)])
def a_hotspots(body: dict = Body(...)):
    need(body, "complaints")
    return hotspots.run(body["complaints"], body.get("params"))

@app.post("/analyze/prediction", dependencies=[Depends(auth)])
def a_prediction(body: dict = Body(...)):
    need(body, "records")
    return prediction.run(body["records"], body.get("granularity", "weekly"), body.get("horizon", 4), body.get("category"),
                          body.get("group_by"), body.get("now"))

@app.post("/analyze/risk", dependencies=[Depends(auth)])
def a_risk(body: dict = Body(...)):
    need(body, "complaint", "others")
    return risk.run(body["complaint"], body["others"], body.get("context"), body.get("config"), body.get("now"))

@app.post("/analyze/risk/batch", dependencies=[Depends(auth)])
def a_risk_batch(body: dict = Body(...)):
    need(body, "complaints")
    return risk.run_batch(body["complaints"], body.get("context_by_id"), body.get("config"), body.get("now"))

@app.post("/analyze/image", dependencies=[Depends(auth)])
def a_image(body: dict = Body(...)):
    need(body, "image_base64")
    return image.run(body["image_base64"], body.get("mime_type", "image/jpeg"))
