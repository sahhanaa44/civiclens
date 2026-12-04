"""Image analysis. Only runs when a vision provider (Gemini) is configured; never fabricates output."""
from .config import CATEGORIES
from . import gemini

META = {
    "algorithm": "Gemini multimodal image understanding",
    "formula": "n/a (hosted vision-language model)",
    "complexity": "One network round trip; cost depends on the provider.",
    "limitations": ["Requires GEMINI_API_KEY.", "The model can misjudge photographs; results are suggestions for the officer, not findings."],
}

def run(image_b64, mime):
    if not gemini.configured():
        return {"meta": META, "available": False, "reason": "No image-analysis provider is configured (set GEMINI_API_KEY)."}
    prompt = (f"Look at this photograph submitted with a civic complaint. Allowed categories: {CATEGORIES}. Return JSON: "
              "category (one allowed value or null if no civic issue is visible), confidence (0-1), description (one sentence of what is visible), "
              "severity (1-5), visible_hazards (array of short strings).")
    try:
        d = gemini.generate_json(prompt, image_b64, mime)
    except Exception as e:
        return {"meta": META, "available": False, "reason": f"Provider error: {type(e).__name__}"}
    cat = d.get("category")
    try:
        conf, sev = float(d.get("confidence", 0)), int(d.get("severity", 3))
    except (TypeError, ValueError):
        return {"meta": META, "available": False, "reason": "Provider response failed validation"}
    if (cat is not None and cat not in CATEGORIES) or not (0 <= conf <= 1) or not (1 <= sev <= 5):
        return {"meta": META, "available": False, "reason": "Provider response failed validation"}
    return {"meta": META, "available": True, "provider": "gemini", "category": cat, "confidence": conf,
            "description": str(d.get("description", ""))[:300], "severity_hint": sev,
            "visible_hazards": [str(x)[:60] for x in (d.get("visible_hazards") or [])][:6]}
