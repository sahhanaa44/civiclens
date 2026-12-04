"""TF-IDF + cosine similarity duplicate detection (scikit-learn)."""
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from .config import DUPLICATE_DEFAULTS
from .geo import haversine_m, has_coords
from .text import analyzer, preprocess

META = {
    "algorithm": "TF-IDF + Cosine Similarity",
    "formula": "cosine(A,B) = (A . B) / (||A|| x ||B||),  tf-idf(t,d) = (1 + ln tf) x (ln((1+n)/(1+df)) + 1)",
    "complexity": "Vectorising n documents of average length L: O(n.L). Comparing one new complaint with n stored ones: "
                  "O(n.V) with V = vocabulary size (sparse, so effectively O(n.L)). All pairs would be O(n^2.V).",
    "limitations": [
        "Bag-of-words: understands shared vocabulary, not meaning. Only words listed in the synonym table are treated as equal.",
        "Very short complaints give unstable scores because IDF is estimated from a small corpus.",
        "Text only: the similarity is combined with distance for the verdict, but images are not compared.",
        "A high score is a prompt for human review, never grounds for automatic rejection.",
    ],
}

def _text(c):
    return f"{c.get('title','')}. {c.get('description','')}"

def _verdict(sim, th_dup, th_pot, dist, geo_radius):
    v = "duplicate" if sim >= th_dup else "potential_duplicate" if sim >= th_pot else "no_duplicate"
    capped = False
    if v == "duplicate" and dist is not None and dist > geo_radius:
        v, capped = "potential_duplicate", True
    return v, capped

def run(new, existing, params=None, explain=True):
    p = {**DUPLICATE_DEFAULTS, **(params or {})}
    ex = [c for c in existing if c.get("id") != new.get("id")]
    docs = [_text(new)] + [_text(c) for c in ex]
    result = {"meta": META, "params": p, "corpus_size": len(docs), "matches": [], "verdict": "no_duplicate"}
    new_tokens = preprocess(docs[0])
    result["preprocessing"] = {"original": docs[0], "tokens": new_tokens}
    if not ex or not new_tokens:
        result["note"] = "No comparable complaints or no usable words after pre-processing."
        return result
    vec = TfidfVectorizer(analyzer=analyzer, sublinear_tf=True)
    try:
        X = vec.fit_transform(docs)
    except ValueError:
        result["note"] = "Vocabulary is empty after pre-processing."
        return result
    sims = (X[1:] @ X[0].T).toarray().ravel()   # rows are L2-normalised, so dot product == cosine
    vocab = np.array(vec.get_feature_names_out())
    order = np.argsort(-sims)[: int(p["top_k"])]
    for i in order:
        c = ex[int(i)]
        sim = float(sims[i])
        if sim <= 0:
            continue
        dist = haversine_m(new["lat"], new["lon"], c["lat"], c["lon"]) if has_coords(new) and has_coords(c) else None
        verdict, capped = _verdict(sim, p["threshold_duplicate"], p["threshold_potential"], dist, p["geo_radius_m"])
        shared = np.intersect1d(X[0].nonzero()[1], X[int(i) + 1].nonzero()[1])
        shared_terms = sorted(((str(vocab[j]), float(X[0][0, j] * X[int(i) + 1][0, j])) for j in shared),
                              key=lambda t: -t[1])
        result["matches"].append({
            "id": c.get("id"), "title": c.get("title"), "similarity": round(sim, 4), "percent": round(sim * 100, 1),
            "verdict": verdict, "capped_by_distance": capped,
            "distance_m": None if dist is None else round(dist),
            "shared_terms": [t for t, _ in shared_terms[:8]],
        })
    if result["matches"]:
        rank = {"duplicate": 2, "potential_duplicate": 1, "no_duplicate": 0}
        result["verdict"] = max((m["verdict"] for m in result["matches"]), key=lambda v: rank[v])
    if explain and result["matches"]:
        best = result["matches"][0]
        bi = next(i for i, c in enumerate(ex) if c.get("id") == best["id"])
        a, b = X[0], X[bi + 1]
        ja, jb = a.nonzero()[1], b.nonzero()[1]
        top = lambda row, idx: sorted(((str(vocab[j]), round(float(row[0, j]), 4)) for j in idx), key=lambda t: -t[1])[:10]
        shared_idx = np.intersect1d(ja, jb)
        result["trace"] = {
            "vocabulary_size": int(len(vocab)),
            "new_top_terms": top(a, ja),
            "best_match_id": best["id"],
            "best_match_tokens": preprocess(_text(ex[bi])),
            "best_match_top_terms": top(b, jb),
            "shared_term_products": sorted(
                [{"term": str(vocab[j]), "w_new": round(float(a[0, j]), 4), "w_match": round(float(b[0, j]), 4),
                  "product": round(float(a[0, j] * b[0, j]), 4)} for j in shared_idx], key=lambda t: -t["product"])[:10],
            "dot_product": round(float(a.multiply(b).sum()), 4),
            "norm_new": round(float(np.sqrt(a.multiply(a).sum())), 4),
            "norm_match": round(float(np.sqrt(b.multiply(b).sum())), 4),
            "similarity": round(float(sims[bi]), 4),
            "note": "Vectors are L2-normalised by scikit-learn, so both norms are 1 and cosine equals the dot product.",
        }
    return result
