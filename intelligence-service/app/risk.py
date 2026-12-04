"""Explainable risk analysis: how likely is a complaint to escalate or stay unresolved?"""
from datetime import datetime, timezone
from .config import RISK_DEFAULTS
from .geo import haversine_m, has_coords
from .priority import _dt, _utc

META = {
    "algorithm": "Weighted multi-factor risk scoring (rule-based) with overdue monitoring",
    "formula": "Risk = W1.Priority + W2.DeadlinePressure + W3.Workload + W4.Recurrence + W5.SimilarReports + W6.HistoricalDelay  (each factor in [0,1])",
    "complexity": "O(n) per complaint; O(n^2) for a full portfolio re-score.",
    "limitations": [
        "Rule-based and explainable, not a trained survival model. Weights are policy choices.",
        "Historical delay uses the average resolution time of already-resolved complaints in the same category; with few resolved cases it is a weak signal.",
        "Workload uses open-complaint counts, not officer availability or skills.",
    ],
}

def level_for(x, th):
    return "Critical Risk" if x >= th["critical"] else "High Risk" if x >= th["high"] else "Moderate Risk" if x >= th["moderate"] else "Low Risk"

def score(c, others, ctx=None, config=None, now=None):
    cfg = {**RISK_DEFAULTS, **(config or {})}
    cfg["weights"] = {**RISK_DEFAULTS["weights"], **((config or {}).get("weights") or {})}
    cfg["thresholds"] = {**RISK_DEFAULTS["thresholds"], **((config or {}).get("thresholds") or {})}
    ctx = ctx or {}
    now = _utc(_dt(now)) if now else datetime.now(timezone.utc)
    if c.get("status") in ("Resolved", "Rejected"):
        return {"score": 0.0, "level": "Low Risk", "overdue": False, "contributions": [], "explanation": "Closed complaint: no residual risk.",
                "closed": True}
    created = _utc(_dt(c.get("created_at")))
    elapsed = max(0.0, (now - created).total_seconds() / 86400)
    deadline = _utc(_dt(c["deadline"])) if c.get("deadline") else None
    if deadline:
        window = max(0.5, (deadline - created).total_seconds() / 86400)
        pressure = min(1.0, elapsed / window)
        overdue = now > deadline
        days_over = max(0.0, (now - deadline).total_seconds() / 86400)
        dtxt = f"{elapsed:.1f} of {window:.1f} allowed days used" + (f", {days_over:.1f} days overdue" if overdue else "")
    else:
        pressure, overdue, dtxt = min(1.0, elapsed / 14), False, f"{elapsed:.1f} days open, no deadline set"
    workload_n = ctx.get("department_open", 0)
    recur = sum(1 for o in others if o.get("id") != c.get("id") and o.get("category") == c.get("category") and has_coords(c) and has_coords(o)
                and haversine_m(c["lat"], c["lon"], o["lat"], o["lon"]) <= cfg["recurrence_radius_m"])
    similar = int(c.get("similar_count", 0))
    avg_res = ctx.get("avg_resolution_days")
    hist = min(1.0, elapsed / (2 * avg_res)) if avg_res else min(1.0, elapsed / 20)   # 1.0 = open for twice the category's typical resolution time
    raw = {"priority": min(1.0, (c.get("priority_score") or 0) / 100), "deadline_pressure": pressure,
           "workload": min(1.0, workload_n / cfg["workload_capacity"]), "recurrence": min(1.0, recur / cfg["recurrence_cap"]),
           "similar_reports": min(1.0, similar / cfg["similar_cap"]), "historical_delay": hist}
    detail = {"priority": f"priority score {c.get('priority_score', 0)}", "deadline_pressure": dtxt,
              "workload": f"{workload_n} open complaints in the department (capacity {cfg['workload_capacity']})",
              "recurrence": f"{recur} same-category complaints within {cfg['recurrence_radius_m']} m",
              "similar_reports": f"{similar} linked/similar reports",
              "historical_delay": (f"open {elapsed:.1f} d vs typical {avg_res:.1f} d for this category (maximum at {2 * avg_res:.1f} d)" if avg_res else f"open {elapsed:.1f} d, no category history")}
    total, contributions = 0.0, []
    for f, v in raw.items():
        ct = cfg["weights"][f] * v
        total += ct
        contributions.append({"factor": f, "raw": round(v, 3), "weight": cfg["weights"][f], "contribution": round(ct, 3), "detail": detail[f]})
    if overdue:
        total = min(1.0, total + 0.10)   # explicit, documented overdue uplift
    total = round(total, 3)
    level = level_for(total, cfg["thresholds"])
    top = sorted(contributions, key=lambda x: -x["contribution"])[:3]
    why = f"{level}: driven by " + "; ".join(x["detail"] for x in top) + (". Overdue uplift of +0.10 applied." if overdue else ".")
    return {"score": total, "level": level, "overdue": overdue, "contributions": contributions, "explanation": why, "closed": False}

def run(complaint, others, ctx=None, config=None, now=None):
    r = score(complaint, others, ctx, config, now)
    r["meta"] = META
    return r

def run_batch(complaints, ctx_by_id=None, config=None, now=None):
    ctx_by_id = ctx_by_id or {}
    return {"meta": META, "results": [{"id": c.get("id"), **score(c, complaints, ctx_by_id.get(c.get("id")), config, now)} for c in complaints]}
