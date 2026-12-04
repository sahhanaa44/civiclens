import os, sys
from datetime import datetime, timedelta, timezone
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.pop("GEMINI_API_KEY", None)
import pytest
from fastapi.testclient import TestClient
from app import classification, duplicate, hotspots, prediction, priority, risk
from app.main import app
from app.geo import haversine_m

NOW = datetime(2026, 11, 13, 12, 0, tzinfo=timezone.utc)
iso = lambda d: (NOW - timedelta(days=d)).isoformat()

# ---------- duplicate detection ----------
def test_duplicate_finds_paraphrase_and_ignores_unrelated():
    new = {"id": "N", "title": "Large pothole near the main bus stop", "description": "There is a large pothole near the main bus stop."}
    ex = [{"id": "A", "title": "Deep hole on road", "description": "The road has a deep hole beside the bus stand."},
          {"id": "B", "title": "Garbage heap", "description": "Garbage has not been collected for a week and smells."},
          {"id": "C", "title": "Streetlight off", "description": "The streetlight in front of the temple is not working."}]
    r = duplicate.run(new, ex)
    assert r["matches"][0]["id"] == "A"
    assert r["verdict"] in ("potential_duplicate", "duplicate")
    assert all(m["id"] != "B" or m["percent"] < 30 for m in r["matches"])
    assert abs(r["trace"]["dot_product"] - r["matches"][0]["similarity"]) < 1e-3

def test_duplicate_identical_text_scores_near_one_and_geo_cap():
    base = {"title": "Open manhole on Mount Road", "description": "Open manhole with no cover, dangerous for two wheelers."}
    new = {**base, "id": "N", "lat": 13.0, "lon": 80.2}
    far = {**base, "id": "F", "lat": 13.1, "lon": 80.3}
    r = duplicate.run(new, [far, {"id": "X", "title": "Tree fallen", "description": "A tree has fallen across the lane.", "lat": 13.0, "lon": 80.2}])
    m = r["matches"][0]
    assert m["similarity"] > 0.95 and m["capped_by_distance"] and m["verdict"] == "potential_duplicate"

def test_duplicate_handles_empty_corpus():
    assert duplicate.run({"id": "N", "title": "x road", "description": "pothole"}, [])["matches"] == []

# ---------- DBSCAN ----------
def _pts():
    pts = [{"id": f"a{i}", "lat": 12.9500 + i * 0.0003, "lon": 80.1500, "category": "Roads & Potholes", "status": "Submitted"} for i in range(5)]
    pts += [{"id": f"b{i}", "lat": 13.0500, "lon": 80.2500 + i * 0.0004, "category": "Waste Management", "status": "Assigned"} for i in range(4)]
    pts += [{"id": "lonely", "lat": 13.2, "lon": 80.0, "category": "Other Civic Issues", "status": "Submitted"}]
    return pts

def test_dbscan_clusters_and_noise():
    r = hotspots.run(_pts(), {"eps_m": 200, "min_samples": 3})
    assert r["n_clusters"] == 2 and r["noise"] == ["lonely"]
    assert sorted(c["size"] for c in r["clusters"]) == [4, 5]
    assert r["clusters"][0]["dominant_category"] == "Roads & Potholes"
    roles = {p["id"]: p["role"] for p in r["points"]}
    assert roles["lonely"] == "noise" and roles["a2"] == "core"

def test_dbscan_eps_effect_and_min_samples():
    assert hotspots.run(_pts(), {"eps_m": 5, "min_samples": 3})["n_clusters"] == 0
    assert hotspots.run(_pts(), {"eps_m": 200, "min_samples": 5})["n_clusters"] == 1

def test_haversine_known_distance():
    assert abs(haversine_m(13.0827, 80.2707, 12.9716, 80.2209) - 13_000) < 1_500   # Chennai Central -> Guindy approx.

# ---------- priority ----------
def _c(**k):
    d = {"id": "P", "category": "Drainage & Sanitation", "lat": 13.0, "lon": 80.2, "created_at": iso(0), "status": "Submitted"}
    d.update(k)
    return d

def test_priority_is_weighted_sum_and_explained():
    crowd = [_c(id=f"o{i}", lat=13.0 + i * 0.0002, created_at=iso(10)) for i in range(8)]
    r = priority.run(_c(created_at=iso(12), severity_hint=5, reported_impact="high"), crowd, now=NOW.isoformat())
    assert abs(sum(x["contribution"] for x in r["contributions"]) - r["score"]) < 0.2
    assert r["level"] in ("High", "Critical") and "because of" in r["explanation"]

def test_priority_low_for_isolated_new_minor_issue():
    r = priority.run(_c(category="Other Civic Issues", severity_hint=1, reported_impact="low"), [], now=NOW.isoformat())
    assert r["level"] == "Low"

def test_priority_weights_configurable():
    c = _c(created_at=iso(14))
    a = priority.run(c, [], {"weights": {"age": 1.0, "severity": 0, "location_density": 0, "recurrence": 0, "public_impact": 0}}, NOW.isoformat())
    assert a["score"] == 100.0

# ---------- risk ----------
def test_risk_overdue_high_and_closed_zero():
    c = _c(created_at=iso(20), deadline=iso(10), priority_score=80, similar_count=3, status="Assigned")
    r = risk.run(c, [], {"department_open": 15, "avg_resolution_days": 6}, now=NOW.isoformat())
    assert r["overdue"] and r["level"] in ("High Risk", "Critical Risk")
    assert risk.run({**c, "status": "Resolved"}, [], now=NOW.isoformat())["score"] == 0

def test_risk_low_for_fresh_complaint():
    c = _c(created_at=iso(0.2), deadline=NOW.replace(day=20).isoformat(), priority_score=15)
    assert risk.run(c, [], {"department_open": 1, "avg_resolution_days": 7}, now=NOW.isoformat())["level"] == "Low Risk"

# ---------- prediction ----------
def _recs(n_weeks=14, growth=1):
    recs = []
    for w in range(n_weeks):
        for j in range(5 + w * growth):
            recs.append({"created_at": iso((n_weeks - w) * 7 - 1 - (j % 6)), "category": "Roads & Potholes" if j % 2 else "Waste Management"})
    return recs

def test_prediction_detects_increasing_trend_with_metrics():
    r = prediction.run(_recs(), "weekly", 3, group_by="category", now=NOW.isoformat())
    assert r["model"]["direction"] == "increasing" and r["model"]["slope_per_period"] > 0.5
    assert len(r["forecast"]) == 3 and r["metrics"]["mae"] is not None
    assert r["forecast"][0]["lower"] <= r["forecast"][0]["predicted"] <= r["forecast"][0]["upper"]

def test_prediction_refuses_tiny_history():
    assert "error" in prediction.run(_recs(1)[:3], "weekly", 2, now=NOW.isoformat())

def test_prediction_stable_series():
    r = prediction.run(_recs(12, growth=0), "weekly", 2, now=NOW.isoformat())
    assert r["model"]["direction"] == "stable"

# ---------- classification & API ----------
@pytest.mark.parametrize("title,desc,cat", [
    ("Big pothole", "Deep pothole on the main road damaging vehicles", "Roads & Potholes"),
    ("Pipe burst", "Drinking water pipe leaking near the tank for two days", "Water Supply & Leakage"),
    ("Garbage not cleared", "Garbage bin overflowing and bad smell, no collection", "Waste Management"),
    ("Open manhole", "Manhole cover missing, drain blocked and street flooded", "Drainage & Sanitation"),
    ("Streetlight", "Street light not working, whole lane dark", "Streetlights & Electricity"),
    ("Broken bench", "Park bench and railing damaged in the playground", "Public Infrastructure"),
])
def test_classification_fallback(title, desc, cat):
    r = classification.run(title, desc)
    assert r["category"] == cat and r["provider"] == "lexicon" and r["fallback_reason"] == "GEMINI_API_KEY not configured"
    assert 0 < r["confidence"] <= 1

def test_classification_unknown_is_other():
    assert classification.run("Noise", "Loud music every night from the wedding hall")["category"] in ("Other Civic Issues", "Public Infrastructure")

def test_gemini_output_validation():
    assert classification._validate_gemini({"category": "Nonsense", "confidence": 0.9, "severity": 3}) is None
    assert classification._validate_gemini({"category": "Roads & Potholes", "confidence": 1.7, "severity": 3}) is None
    assert classification._validate_gemini({"category": "Roads & Potholes", "confidence": 0.8, "severity": 4})["severity_hint"] == 4

def test_api_endpoints_and_image_without_provider():
    c = TestClient(app)
    assert c.get("/health").json()["status"] == "ok"
    assert c.post("/analyze/image", json={"image_base64": "AAAA"}).json()["available"] is False
    assert c.post("/analyze/classification", json={"title": "a", "description": "pothole on road"}).json()["category"] == "Roads & Potholes"
    assert c.post("/analyze/hotspots", json={"complaints": _pts(), "params": {"eps_m": 200, "min_samples": 3}}).json()["n_clusters"] == 2
    assert c.post("/analyze/duplicate", json={"complaint": {"title": "x"}}).status_code == 422

def test_api_key_enforced(monkeypatch):
    from app import config
    monkeypatch.setattr(config, "INTELLIGENCE_API_KEY", "secret")
    c = TestClient(app)
    assert c.post("/analyze/hotspots", json={"complaints": []}).status_code == 401
    assert c.post("/analyze/hotspots", json={"complaints": []}, headers={"X-Intelligence-Key": "secret"}).status_code == 200
