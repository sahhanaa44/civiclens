"""DBSCAN geographical hotspot detection with Haversine distance."""
import math
from collections import Counter
import numpy as np
from sklearn.cluster import DBSCAN
from .config import HOTSPOT_DEFAULTS
from .geo import R_EARTH_M, haversine_m, has_coords

META = {
    "algorithm": "DBSCAN (Density-Based Spatial Clustering of Applications with Noise)",
    "formula": "N_eps(p) = { q : d_haversine(p,q) <= eps };  p is a CORE point if |N_eps(p)| >= minPts;  "
               "d = 2R.asin( sqrt( sin^2(dphi/2) + cos(phi1).cos(phi2).sin^2(dlambda/2) ) )",
    "complexity": "O(n log n) average with a spatial index (ball tree), O(n^2) worst case; memory O(n).",
    "limitations": [
        "One global eps: dense city cores and sparse suburbs cannot both be tuned with a single value.",
        "Results are sensitive to eps and minPts; the Laboratory lets you vary them and see the effect.",
        "Reports describe where people complained, not where problems exist: under-reporting areas stay invisible.",
        "Border points that lie within eps of two clusters are assigned to whichever cluster reaches them first.",
    ],
}

def _severity(size, th):
    return "Critical" if size >= th["critical"] else "High" if size >= th["high"] else "Moderate" if size >= th["moderate"] else "Emerging"

def _hull(points):
    """Convex hull (monotone chain) of (lat, lon) pairs, returned as [[lat, lon], ...] for drawing the cluster outline."""
    pts = sorted(set((round(a, 6), round(b, 6)) for a, b in points))
    if len(pts) < 3:
        return [list(p) for p in pts]
    def cross(o, a, b):
        return (a[1] - o[1]) * (b[0] - o[0]) - (a[0] - o[0]) * (b[1] - o[1])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0:
            lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0:
            up.pop()
        up.append(p)
    return [list(p) for p in lo[:-1] + up[:-1]]


def _dt(v):
    from datetime import datetime, timezone
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except Exception:
        return None


def kdistance(complaints, k=4):
    """Sorted distance (m) from each point to its k-th nearest neighbour: the classic 'elbow' plot used to choose DBSCAN's eps."""
    pts = [c for c in complaints if has_coords(c)]
    if len(pts) <= k:
        return {"k": k, "distances_m": [], "suggested_eps_m": None}
    from sklearn.neighbors import NearestNeighbors
    X = np.radians(np.array([[c["lat"], c["lon"]] for c in pts], dtype=float))
    d, _ = NearestNeighbors(n_neighbors=k + 1, metric="haversine", algorithm="ball_tree").fit(X).kneighbors(X)
    dist = np.sort(d[:, k] * R_EARTH_M)
    # elbow = point farthest from the straight line joining first and last values
    n = len(dist)
    xs = np.arange(n) / max(1, n - 1)
    ys = (dist - dist[0]) / max(1e-9, dist[-1] - dist[0])
    elbow = int(np.argmax(xs - ys)) if n > 2 else 0
    sample = dist if n <= 200 else dist[np.linspace(0, n - 1, 200).astype(int)]
    return {"k": k, "distances_m": [round(float(v), 1) for v in sample], "suggested_eps_m": round(float(dist[elbow])), "elbow_index": round(elbow / max(1, n - 1), 3)}


def run(complaints, params=None):
    p = {**HOTSPOT_DEFAULTS, **(params or {})}
    pts = [c for c in complaints if has_coords(c)]
    out = {"meta": META, "params": p, "n_points": len(pts), "clusters": [], "points": [], "noise": []}
    if not pts:
        return out
    X = np.radians(np.array([[c["lat"], c["lon"]] for c in pts], dtype=float))
    eps_rad = float(p["eps_m"]) / R_EARTH_M
    db = DBSCAN(eps=eps_rad, min_samples=int(p["min_samples"]), metric="haversine", algorithm="ball_tree").fit(X)
    labels, core = db.labels_, set(db.core_sample_indices_.tolist())
    from sklearn.neighbors import NearestNeighbors
    nn = NearestNeighbors(radius=eps_rad, metric="haversine", algorithm="ball_tree").fit(X)
    neigh = nn.radius_neighbors(X, return_distance=False)
    for i, c in enumerate(pts):
        role = "core" if i in core else ("noise" if labels[i] == -1 else "border")
        out["points"].append({"id": c.get("id"), "lat": c["lat"], "lon": c["lon"], "cluster": int(labels[i]) if labels[i] != -1 else None,
                              "role": role, "neighbours_within_eps": int(len(neigh[i])), "category": c.get("category"), "area": c.get("area")})
        if role == "noise":
            out["noise"].append(c.get("id"))
    for k in sorted(set(labels) - {-1}):
        idx = [i for i, l in enumerate(labels) if l == k]
        members = [pts[i] for i in idx]
        clat = sum(m["lat"] for m in members) / len(members)
        clon = sum(m["lon"] for m in members) / len(members)
        radius = max(50.0, max(haversine_m(clat, clon, m["lat"], m["lon"]) for m in members))
        area = math.pi * (radius / 1000) ** 2
        cats = Counter(m.get("category") for m in members).most_common()
        # growth: reports in the last 14 days versus the 14 days before
        now_ref = max([d for d in (_dt(m.get("created_at")) for m in pts) if d] or [None]) if any(m.get("created_at") for m in pts) else None
        recent = previous = 0
        if now_ref:
            for m in members:
                d = _dt(m.get("created_at"))
                if not d:
                    continue
                age = (now_ref - d).total_seconds() / 86400
                recent += age <= 14
                previous += 14 < age <= 28
        trend = "new" if recent and not previous else "growing" if recent > previous * 1.25 else "easing" if recent < previous * 0.75 else "steady"
        out["clusters"].append({
            "cluster": int(k), "size": len(members), "centroid": {"lat": round(clat, 6), "lon": round(clon, 6)},
            "radius_m": round(radius), "area_km2": round(area, 4), "density_per_km2": round(len(members) / area, 1),
            "core_points": sum(1 for i in idx if i in core), "border_points": sum(1 for i in idx if i not in core),
            "dominant_category": cats[0][0] if cats else None,
            "category_mix": [{"category": c, "count": n} for c, n in cats],
            "open_count": sum(1 for m in members if m.get("status") not in ("Resolved", "Rejected")),
            "hull": _hull([(m["lat"], m["lon"]) for m in members]),
            "recent_count": recent, "previous_count": previous, "trend": trend,
            "top_area": Counter(m.get("area") for m in members if m.get("area")).most_common(1)[0][0] if any(m.get("area") for m in members) else None,
            "severity": _severity(len(members), p["severity_thresholds"]),
            "complaint_ids": [m.get("id") for m in members],
        })
    out["clusters"].sort(key=lambda c: -c["size"])
    out["n_clusters"], out["n_noise"] = len(out["clusters"]), len(out["noise"])
    return out
