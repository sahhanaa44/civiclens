"""Explainable weighted priority scoring (rule-based, NOT a trained model)."""
from datetime import datetime, timezone
from .config import PRIORITY_DEFAULTS
from .geo import haversine_m, has_coords

META = {
    "algorithm": "Weighted multi-factor priority scoring (rule-based)",
    "formula": "Score = 100 x ( W1.Severity + W2.LocationDensity + W3.Recurrence + W4.Age + W5.PublicImpact ), every factor normalised to [0,1], weights sum to 1",
    "complexity": "O(n) per complaint (one pass over the other complaints for the geographic factors); O(n^2) for a full re-score.",
    "limitations": [
        "This is a transparent formula with configurable weights. It is not learned from data and does not 'predict' priority.",
        "Weights and thresholds encode policy choices; change them in Settings and the effect is immediate and visible.",
        "Caps (e.g. 6 nearby complaints = density 1.0) saturate the factor, so very large clusters are not distinguished further.",
    ],
}

def _dt(v):
    if isinstance(v, datetime):
        return v
    if not v:
        return datetime.now(timezone.utc)
    return datetime.fromisoformat(str(v).replace("Z", "+00:00"))

def _utc(d):
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)

def _cfg(overrides):
    o = overrides or {}
    cfg = {**PRIORITY_DEFAULTS, **{k: v for k, v in o.items() if k in PRIORITY_DEFAULTS and k not in ("weights", "thresholds")}}
    w = {**PRIORITY_DEFAULTS["weights"], **(o.get("weights") or {})}
    s = sum(w.values()) or 1
    cfg["weights"] = {k: v / s for k, v in w.items()}
    cfg["thresholds"] = {**PRIORITY_DEFAULTS["thresholds"], **(o.get("thresholds") or {})}
    return cfg

def level_for(score, th):
    return "Critical" if score >= th["critical"] else "High" if score >= th["high"] else "Medium" if score >= th["medium"] else "Low"

def score(c, others, config=None, now=None):
    cfg = _cfg(config)
    now = _utc(_dt(now)) if now else datetime.now(timezone.utc)
    created = _utc(_dt(c.get("created_at")))
    end = _utc(_dt(c["resolved_at"])) if c.get("resolved_at") else now
    age_days = max(0.0, (end - created).total_seconds() / 86400)
    near_open = same_cat = 0
    for o in others:
        if o.get("id") == c.get("id") or not (has_coords(c) and has_coords(o)):
            continue
        d = haversine_m(c["lat"], c["lon"], o["lat"], o["lon"])
        if d <= cfg["density_radius_m"] and o.get("status") not in ("Resolved", "Rejected"):
            near_open += 1
        if d <= cfg["recurrence_radius_m"] and o.get("category") == c.get("category"):
            oc = _utc(_dt(o.get("created_at")))
            if 0 <= (now - oc).days <= cfg["recurrence_window_days"]:
                same_cat += 1
    base = cfg["category_severity"].get(c.get("category"), 0.4)
    hint = c.get("severity_hint")
    sev = base if hint is None else 0.5 * base + 0.5 * (max(1, min(5, hint)) - 1) / 4
    reported = cfg["impact_levels"].get(c.get("reported_impact") or "", None)
    hinted = cfg["impact_levels"].get(c.get("impact_hint") or "", None)
    vals = [v for v in (reported, hinted) if v is not None]
    impact = sum(vals) / len(vals) if vals else 0.4
    supporters = int(c.get("support_count") or 0)   # neighbours who confirmed they are affected too
    impact = min(1.0, impact + min(0.3, 0.06 * supporters))
    raw = {"severity": sev, "location_density": min(1.0, near_open / cfg["density_cap"]),
           "recurrence": min(1.0, same_cat / cfg["recurrence_cap"]), "age": min(1.0, age_days / cfg["age_cap_days"]),
           "public_impact": impact}
    detail = {
        "severity": f"category base {base:.2f}" + ("" if hint is None else f" blended with text severity {hint}/5"),
        "location_density": f"{near_open} open complaints within {cfg['density_radius_m']} m (cap {cfg['density_cap']})",
        "recurrence": f"{same_cat} same-category reports within {cfg['recurrence_radius_m']} m in {cfg['recurrence_window_days']} days (cap {cfg['recurrence_cap']})",
        "age": f"{age_days:.1f} days open (cap {cfg['age_cap_days']})",
        "public_impact": "reported impact " + str(c.get("reported_impact") or "n/a") + ", text-derived " + str(c.get("impact_hint") or "n/a") + (f", +{min(0.3, 0.06 * supporters):.2f} from {supporters} neighbours affected too" if supporters else ""),
    }
    contributions = []
    total = 0.0
    for f, v in raw.items():
        contrib = cfg["weights"][f] * v * 100
        total += contrib
        contributions.append({"factor": f, "raw": round(v, 3), "weight": round(cfg["weights"][f], 3),
                              "contribution": round(contrib, 2), "detail": detail[f]})
    total = round(total, 1)
    level = level_for(total, cfg["thresholds"])
    top = [x for x in sorted(contributions, key=lambda x: -x["contribution"]) if x["raw"] >= 0.5][:3]
    names = {"severity": "high inherent severity", "location_density": "many open complaints nearby", "recurrence": "repeated reports in the same area",
             "age": "extended time unresolved", "public_impact": "high public impact"}
    why = (f"{level} priority because of " + ", ".join(names[x["factor"]] for x in top) + ".") if top else \
          f"{level} priority: no single factor is strongly elevated."
    return {"score": total, "level": level, "contributions": contributions, "explanation": why,
            "inputs": {"age_days": round(age_days, 2), "near_open": near_open, "same_category_recent": same_cat},
            "weights": cfg["weights"], "thresholds": cfg["thresholds"]}

def run(complaint, others, config=None, now=None):
    r = score(complaint, others, config, now)
    r["meta"] = META
    return r

def run_batch(complaints, config=None, now=None):
    return {"meta": META, "results": [{"id": c.get("id"), **score(c, complaints, config, now)} for c in complaints]}
