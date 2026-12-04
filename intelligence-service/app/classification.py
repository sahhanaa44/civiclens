"""Complaint classification: Gemini when configured, otherwise an explainable weighted-lexicon classifier."""
import math
from .config import CATEGORIES, CATEGORY_DEPARTMENT
from .text import preprocess
from . import gemini

META = {
    "algorithm": "Weighted keyword-lexicon classifier (fallback) / Gemini language model (when GEMINI_API_KEY is set)",
    "formula": "score(c) = sum over matched cues of weight(cue, c);  confidence = softmax(score / T)[best] x coverage",
    "complexity": "O(L x C) for a description of L tokens and C categories. Gemini adds one network round trip.",
    "limitations": [
        "The lexicon classifier is rule-based, not a trained model: it only recognises words in its lexicon.",
        "The confidence value is a heuristic ranking signal, not a calibrated probability.",
        "Gemini output is validated against the allowed category list; invalid output is discarded and the lexicon result is used.",
    ],
}

# normalised-token -> weight, per category (tokens are the output of text.preprocess)
LEXICON = {
    "Roads & Potholes": {"pothole": 3, "road": 1.5, "asphalt": 2, "tar": 1.5, "speed": 1, "breaker": 1, "bump": 1.5, "traffic": 1,
                          "signal": 1, "footpath": 1.5, "pavement": 1.5, "junction": 1, "vehicle": 1, "accident": 1, "bridge": 1,
                          "divider": 1.5, "zebra": 1, "crossing": 1, "bus": 0.5, "rut": 2, "resurfac": 2},
    "Water Supply & Leakage": {"leak": 3, "pipe": 2, "water": 1.5, "supply": 1.5, "tap": 1.5, "borewell": 2, "valve": 2, "tank": 1.5,
                                "contaminated": 2, "muddy": 1.5, "pressure": 1.5, "drinking": 2, "metro": 0.5, "meter": 1, "tanker": 2},
    "Waste Management": {"garbage": 3, "bin": 2, "collection": 1.5, "smell": 1.5, "dump": 2, "compost": 2, "plastic": 1.5,
                          "sweeping": 2, "sanitation": 0.5, "rat": 1, "mosquito": 0.5, "heap": 2, "uncollected": 2, "burning": 1.5},
    "Drainage & Sanitation": {"drain": 3, "flood": 2.5, "waterlogging": 3, "manhole": 3, "blocked": 2, "overflow": 2, "sewer": 3,
                               "stormwater": 3, "culvert": 2, "gutter": 2, "septic": 2, "rain": 1.5, "stagnant": 2, "mosquito": 1},
    "Streetlights & Electricity": {"streetlight": 3, "light": 2, "electric": 2, "wire": 2, "pole": 2, "transformer": 3, "power": 1.5,
                                    "lamp": 2, "spark": 2, "cable": 1.5, "voltage": 2, "outage": 2, "blink": 1.5, "flicker": 1.5, "switch": 1},
    "Public Infrastructure": {"damage": 1.5, "bench": 2, "park": 2, "playground": 2, "toilet": 2, "bus_stop": 2, "shelter": 2,
                               "building": 1.5, "wall": 2, "railing": 2, "signboard": 2, "fence": 2, "gate": 1.5, "statue": 1.5,
                               "community": 1.5, "hall": 1.5, "school": 1, "library": 1.5, "collapse": 2},
}
# Words that signal danger / scale; used to produce a severity and public-impact hint (1-5 / 1-3)
SEVERITY_CUES = {"accident": 2, "danger": 2, "dangerous": 2, "injur": 2, "fall": 1, "fell": 1, "open": 1, "exposed": 2, "live": 1,
                 "spark": 2, "flood": 2, "overflow": 2, "burst": 2, "contaminated": 2, "collapse": 2, "risk": 1, "fire": 2, "urgent": 1,
                 "hazard": 2, "emergency": 2, "disease": 2, "fever": 1, "blocked": 1, "stagnant": 1}
IMPACT_CUES = {"school": 2, "hospital": 2, "children": 1, "child": 1, "elderly": 1, "street": 0, "market": 1, "junction": 1, "bus": 1,
               "whole": 1, "entire": 1, "residents": 1, "colony": 1, "families": 1, "traffic": 1, "commuters": 1, "main": 1, "week": 1,
               "days": 1, "month": 1}

def lexicon_classify(title, description):
    toks = preprocess(f"{title}. {description}")
    toks_set = list(dict.fromkeys(toks))
    scores, cues = {c: 0.0 for c in CATEGORIES}, {c: [] for c in CATEGORIES}
    for c, lex in LEXICON.items():
        for t in toks_set:
            for key, w in lex.items():
                if t == key or (len(key) >= 6 and t.startswith(key)):
                    scores[c] += w
                    cues[c].append(t)
                    break
    scores["Other Civic Issues"] = 0.0
    total = sum(scores.values())
    best = max(scores, key=scores.get) if total > 0 else "Other Civic Issues"
    if total > 0:
        z = {c: math.exp(s / 2.5) for c, s in scores.items()}
        zs = sum(z.values())
        coverage = min(1.0, scores[best] / 4.0)
        conf = (z[best] / zs) * coverage + 0.0
        conf = round(min(0.97, max(0.2, conf * 1.6)), 3)
    else:
        conf = 0.25
    ranking = sorted(({"category": c, "score": round(s, 2)} for c, s in scores.items()), key=lambda r: -r["score"])
    sev_raw = sum(w for k, w in SEVERITY_CUES.items() if any(t.startswith(k) for t in toks_set))
    imp_raw = sum(w for k, w in IMPACT_CUES.items() if any(t.startswith(k) for t in toks_set))
    return {
        "category": best, "confidence": conf, "provider": "lexicon", "matched_terms": cues[best], "ranking": ranking,
        "severity_hint": int(min(5, 1 + sev_raw)), "impact_hint": "high" if imp_raw >= 3 else "medium" if imp_raw >= 1 else "low",
        "tokens": toks,
    }

def _validate_gemini(d):
    if not isinstance(d, dict) or d.get("category") not in CATEGORIES:
        return None
    try:
        conf = float(d.get("confidence", 0))
        sev = int(d.get("severity", 3))
    except (TypeError, ValueError):
        return None
    if not (0 <= conf <= 1) or not (1 <= sev <= 5):
        return None
    impact = d.get("public_impact", "medium")
    if impact not in ("low", "medium", "high"):
        impact = "medium"
    return {"category": d["category"], "confidence": round(conf, 3), "severity_hint": sev, "impact_hint": impact,
            "summary": str(d.get("summary", ""))[:300], "matched_terms": [str(x)[:40] for x in (d.get("key_phrases") or [])][:8]}

def run(title, description, use_gemini=True):
    base = lexicon_classify(title, description)
    base["meta"] = META
    base["department"] = CATEGORY_DEPARTMENT[base["category"]]
    base["fallback_reason"] = None
    if use_gemini and gemini.configured():
        prompt = (
            "You triage civic complaints for an Indian municipal corporation. Classify the complaint. "
            f"Allowed categories: {CATEGORIES}. Return JSON with keys: category (one allowed value), confidence (0-1), "
            "severity (integer 1-5, 5 = immediate danger), public_impact (low|medium|high), key_phrases (array of short phrases from the text), "
            f"summary (one sentence).\nTitle: {title}\nDescription: {description}")
        try:
            g = _validate_gemini(gemini.generate_json(prompt))
            if g:
                base.update(g)
                base["provider"] = "gemini"
                base["department"] = CATEGORY_DEPARTMENT[g["category"]]
            else:
                base["fallback_reason"] = "Gemini returned a response that failed validation"
        except Exception as e:  # network, quota, malformed JSON ...
            base["fallback_reason"] = f"Gemini unavailable: {type(e).__name__}"
    elif use_gemini:
        base["fallback_reason"] = "GEMINI_API_KEY not configured"
    return base
