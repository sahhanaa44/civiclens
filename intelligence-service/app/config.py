"""Central, documented configuration for every algorithm. Nothing here is hidden inside algorithm code:
the Node server can override any of these values per request (they are stored in the Settings collection)."""
import os

CATEGORIES = [
    "Roads & Potholes",
    "Water Supply & Leakage",
    "Waste Management",
    "Drainage & Sanitation",
    "Streetlights & Electricity",
    "Public Infrastructure",
    "Other Civic Issues",
]

# Category -> default responsible department
CATEGORY_DEPARTMENT = {
    "Roads & Potholes": "Roads & Transport",
    "Water Supply & Leakage": "Water Supply",
    "Waste Management": "Solid Waste Management",
    "Drainage & Sanitation": "Stormwater & Sanitation",
    "Streetlights & Electricity": "Electrical Services",
    "Public Infrastructure": "Public Works",
    "Other Civic Issues": "General Administration",
}

DUPLICATE_DEFAULTS = {
    "threshold_duplicate": 0.60,   # cosine >= this -> "duplicate"
    "threshold_potential": 0.30,   # cosine >= this -> "potential_duplicate"
    "geo_radius_m": 1500,          # beyond this distance a match is capped at "potential_duplicate"
    "top_k": 5,
}

HOTSPOT_DEFAULTS = {
    "eps_m": 400,          # DBSCAN neighbourhood radius in metres
    "min_samples": 3,      # points (incl. itself) needed for a core point
    "severity_thresholds": {"critical": 10, "high": 6, "moderate": 4},  # cluster sizes
}

PRIORITY_DEFAULTS = {
    "weights": {"severity": 0.30, "location_density": 0.20, "recurrence": 0.15, "age": 0.15, "public_impact": 0.20},
    "thresholds": {"medium": 50, "high": 63, "critical": 74},      # on a 0-100 score
    "density_radius_m": 500, "density_cap": 6,
    "recurrence_radius_m": 750, "recurrence_window_days": 90, "recurrence_cap": 5,
    "age_cap_days": 14,
    "category_severity": {
        "Roads & Potholes": 0.60, "Water Supply & Leakage": 0.60, "Waste Management": 0.50,
        "Drainage & Sanitation": 0.65, "Streetlights & Electricity": 0.55,
        "Public Infrastructure": 0.70, "Other Civic Issues": 0.30,
    },
    "impact_levels": {"low": 0.25, "medium": 0.55, "high": 0.90},
}

RISK_DEFAULTS = {
    "weights": {"priority": 0.25, "deadline_pressure": 0.25, "workload": 0.15, "recurrence": 0.15,
                "similar_reports": 0.10, "historical_delay": 0.10},
    "thresholds": {"moderate": 0.40, "high": 0.60, "critical": 0.78},
    "workload_capacity": 25,       # open complaints per department that counts as "fully loaded"
    "recurrence_radius_m": 750, "recurrence_cap": 10,
    "similar_cap": 8,
}

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
GEMINI_TIMEOUT = float(os.getenv("GEMINI_TIMEOUT", "25"))
INTELLIGENCE_API_KEY = os.getenv("INTELLIGENCE_API_KEY", "").strip()
