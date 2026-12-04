// Mirrors intelligence-service/app/config.py. Effective values are stored in the Settings collection and sent with every request.
const CATEGORIES = ['Roads & Potholes', 'Water Supply & Leakage', 'Waste Management', 'Drainage & Sanitation', 'Streetlights & Electricity', 'Public Infrastructure', 'Other Civic Issues'];
const CATEGORY_DEPARTMENT = {
  'Roads & Potholes': 'Roads & Transport', 'Water Supply & Leakage': 'Water Supply', 'Waste Management': 'Solid Waste Management',
  'Drainage & Sanitation': 'Stormwater & Sanitation', 'Streetlights & Electricity': 'Electrical Services',
  'Public Infrastructure': 'Public Works', 'Other Civic Issues': 'General Administration',
};
const STATUSES = ['Submitted', 'Under Review', 'Assigned', 'In Progress', 'Resolved', 'Rejected', 'Reopened', 'Withdrawn'];
const CLOSED = ['Resolved', 'Rejected', 'Withdrawn'];
const SETTINGS_DEFAULTS = {
  duplicate: { threshold_duplicate: 0.60, threshold_potential: 0.30, geo_radius_m: 1500, top_k: 5 },
  hotspots: { eps_m: 400, min_samples: 3, severity_thresholds: { critical: 10, high: 6, moderate: 4 } },
  priority: {
    weights: { severity: 0.30, location_density: 0.20, recurrence: 0.15, age: 0.15, public_impact: 0.20 },
    thresholds: { medium: 50, high: 63, critical: 74 },
    density_radius_m: 500, density_cap: 6, recurrence_radius_m: 750, recurrence_window_days: 90, recurrence_cap: 5, age_cap_days: 14,
    category_severity: { 'Roads & Potholes': 0.60, 'Water Supply & Leakage': 0.60, 'Waste Management': 0.50, 'Drainage & Sanitation': 0.65,
      'Streetlights & Electricity': 0.55, 'Public Infrastructure': 0.70, 'Other Civic Issues': 0.30 },
    impact_levels: { low: 0.25, medium: 0.55, high: 0.90 },
  },
  risk: {
    weights: { priority: 0.25, deadline_pressure: 0.25, workload: 0.15, recurrence: 0.15, similar_reports: 0.10, historical_delay: 0.10 },
    thresholds: { moderate: 0.40, high: 0.60, critical: 0.78 }, workload_capacity: 25, recurrence_radius_m: 750, recurrence_cap: 10, similar_cap: 8,
  },
  general: { defaultSlaDays: 7, autoAssign: true },
};
module.exports = { CATEGORIES, CATEGORY_DEPARTMENT, STATUSES, CLOSED, SETTINGS_DEFAULTS };
