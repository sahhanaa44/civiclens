const express = require('express');
const { Complaint, User, Department, ActivityLog, Feedback, Notification, PredictionRecord } = require('../models');
const { CATEGORIES, CLOSED, STATUSES } = require('../config/defaults');
const { ApiError, wrap, isId, str, toCsv } = require('../utils/helpers');
const { requireAuth, requireRole } = require('../middleware/auth');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const intel = require('../services/intelligence');
const settings = require('../services/settings');
const analysis = require('../services/analysis');
const activity = require('../services/activity');
const { scopeFilter, buildFilter } = require('./complaints');
const { haversineM } = require('../utils/geo');

const router = express.Router();
router.use(requireAuth);
const DAY = 86400000;
const tally = (arr, key) => arr.reduce((m, x) => { const k = typeof key === 'function' ? key(x) : x[key]; m[k] = (m[k] || 0) + 1; return m; }, {});
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const r1 = (n) => (n === null ? null : Math.round(n * 10) / 10);
const resDays = (c) => (c.resolution && c.resolution.resolvedAt ? (c.resolution.resolvedAt - c.createdAt) / DAY : null);
const weekStart = (d) => { const x = new Date(d); x.setUTCHours(0, 0, 0, 0); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };

// ---------------- dashboards ----------------
router.get('/dashboard', wrap(async (req, res) => {
  const u = req.user;
  const unread = await Notification.countDocuments({ user: u._id, read: false });
  if (u.role === 'citizen') {
    const mine = await Complaint.find({ citizen: u._id }).populate('department', 'name').sort({ createdAt: -1 }).lean();
    return res.json({ role: 'citizen', unread, counts: tally(mine, 'status'), total: mine.length,
      recent: mine.slice(0, 6).map((c) => ({ id: c.complaintId, title: c.title, status: c.status, category: c.category, department: c.department && c.department.name, createdAt: c.createdAt })),
      awaitingFeedback: mine.filter((c) => c.status === 'Resolved').length });
  }
  if (u.role === 'officer') {
    const mine = await Complaint.find({ assignedOfficer: u._id }).sort({ createdAt: -1 }).lean();
    const open = mine.filter((c) => !CLOSED.includes(c.status));
    const pool = u.department ? await Complaint.countDocuments({ department: u.department._id, assignedOfficer: null, status: 'Assigned' }) : 0;
    const deptOpen = u.department ? await Complaint.aggregate([{ $match: { department: u.department._id, status: { $nin: CLOSED }, assignedOfficer: { $ne: null } } }, { $group: { _id: '$assignedOfficer', n: { $sum: 1 } } }]) : [];
    const names = Object.fromEntries((await User.find({ _id: { $in: deptOpen.map((d) => d._id) } }).select('name').lean()).map((x) => [String(x._id), x.name]));
    const res_ = mine.filter((c) => c.status === 'Resolved');
    const fb = await Feedback.find({ complaint: { $in: res_.map((c) => c._id) } }).lean();
    return res.json({ role: 'officer', unread, department: u.department && u.department.name, assigned: open.length, pendingAssignments: open.filter((c) => c.status === 'Assigned').length,
      underInvestigation: open.filter((c) => c.status === 'In Progress').length, resolved: res_.length, overdue: open.filter((c) => c.risk && c.risk.overdue).length,
      highPriority: open.filter((c) => ['High', 'Critical'].includes(c.priority && c.priority.level)).length, departmentPool: pool,
      workload: deptOpen.map((d) => ({ officer: names[String(d._id)] || 'Officer', open: d.n, you: String(d._id) === String(u._id) })).sort((a, b) => b.open - a.open),
      performance: { resolved: res_.length, avgResolutionDays: r1(avg(res_.map(resDays).filter((x) => x !== null))), avgRating: r1(avg(fb.map((f) => f.rating))), onTimeRate: res_.length ? Math.round(100 * res_.filter((c) => !c.deadline || c.resolution.resolvedAt <= c.deadline).length / res_.length) : null },
      recent: mine.filter((c) => c.assignedAt).sort((a, b) => b.assignedAt - a.assignedAt).slice(0, 6).map((c) => ({ id: c.complaintId, title: c.title, status: c.status, priority: c.priority && c.priority.level, assignedAt: c.assignedAt, overdue: !!(c.risk && c.risk.overdue) })),
      statusCounts: tally(mine, 'status') });
  }
  // admin
  const sc = scopeFilter(u), uf = u.seeded ? { seeded: true } : {};
  const all = await Complaint.find({ $and: [sc, { status: { $ne: 'Withdrawn' } }] }).populate('department', 'name').lean();
  const open = all.filter((c) => !CLOSED.includes(c.status));
  const resolved = all.filter((c) => c.status === 'Resolved');
  const [citizens, officers, pendingOfficers, deps, activityRows, fb] = await Promise.all([
    User.countDocuments({ role: 'citizen', ...uf }), User.countDocuments({ role: 'officer', status: 'active', ...uf }), User.countDocuments({ role: 'officer', status: 'pending', ...uf }),
    Department.find().lean(), ActivityLog.find(u.seeded ? { actor: { $in: await User.find({ seeded: true }).distinct('_id') } } : {}).sort({ createdAt: -1 }).limit(8).lean(), Feedback.find({ complaint: { $in: resolved.map((c) => c._id) } }).lean()]);
  const areas = tally(all.filter((c) => c.area), 'area');
  return res.json({ role: 'admin', unread,
    users: { citizens, officers, pendingOfficers },
    totals: { all: all.length, ...Object.fromEntries(STATUSES.filter((s) => s !== 'Withdrawn').map((s) => [s, all.filter((c) => c.status === s).length])) },
    attention: { critical: open.filter((c) => c.priority.level === 'Critical').length, high: open.filter((c) => c.priority.level === 'High').length, overdue: open.filter((c) => c.risk.overdue).length,
      unassigned: open.filter((c) => !c.assignedOfficer && c.status !== 'Assigned').length, duplicatesToReview: open.filter((c) => c.duplicate && c.duplicate.verdict !== 'no_duplicate' && !c.duplicate.reviewed).length,
      pendingAnalysis: all.filter((c) => c.analysisStatus === 'pending').length },
    resolution: { rate: all.length ? Math.round(100 * resolved.length / all.length) : 0, avgDays: r1(avg(resolved.map(resDays).filter((x) => x !== null))), avgRating: r1(avg(fb.map((f) => f.rating))) },
    departments: deps.map((d) => { const mine = all.filter((c) => c.department && String(c.department._id) === String(d._id)); const rs = mine.filter((c) => c.status === 'Resolved'); const op = mine.filter((c) => !CLOSED.includes(c.status));
      return { id: d._id, name: d.name, total: mine.length, open: op.length, resolved: rs.length, overdue: op.filter((c) => c.risk.overdue).length, avgDays: r1(avg(rs.map(resDays).filter((x) => x !== null))) }; }),
    categories: CATEGORIES.map((c) => ({ category: c, count: all.filter((x) => x.category === c).length })),
    areas: Object.entries(areas).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([area, count]) => ({ area, count })),
    recentActivity: activityRows.map((a) => ({ actor: a.actorName, role: a.actorRole, action: a.action, entityId: a.entityId, details: a.details, at: a.createdAt })),
    urgent: open.filter((c) => c.priority.level === 'Critical' || c.risk.overdue).sort((a, b) => b.risk.score - a.risk.score).slice(0, 6).map((c) => ({ id: c.complaintId, title: c.title, priority: c.priority.level, risk: c.risk.level, overdue: c.risk.overdue, status: c.status, department: c.department && c.department.name })) });
}));

// ---------------- analytics ----------------
async function analyticsData(q, user) {
  const f = { ...(user ? scopeFilter(user) : {}) };
  if (CATEGORIES.includes(q.category)) f.category = q.category;
  if (isId(q.department)) f.department = q.department;
  const from = q.from && new Date(q.from), to = q.to && new Date(q.to);
  f.createdAt = {};
  if (from && !isNaN(from)) f.createdAt.$gte = from;
  if (to && !isNaN(to)) f.createdAt.$lte = new Date(to.getTime() + 86399999);
  if (!Object.keys(f.createdAt).length) delete f.createdAt;
  f.status = { $ne: 'Withdrawn' };
  const all = await Complaint.find(f).populate('department', 'name').lean();
  const now = new Date();
  const resolved = all.filter((c) => c.status === 'Resolved');
  const open = all.filter((c) => !CLOSED.includes(c.status));
  const daily = tally(all, (c) => c.createdAt.toISOString().slice(0, 10)), weekly = tally(all, (c) => weekStart(c.createdAt));
  const miss = all.filter((c) => c.deadline && ((c.resolution && c.resolution.resolvedAt && c.resolution.resolvedAt > c.deadline) || (!CLOSED.includes(c.status) && c.deadline < now)));
  const missedWeekly = tally(miss, (c) => weekStart(c.deadline));
  const deps = await Department.find().lean();
  const resolvedWeekly = tally(resolved.filter((c) => c.resolution && c.resolution.resolvedAt), (c) => weekStart(c.resolution.resolvedAt));
  const sortedKeys = (o) => Object.keys(o).sort();
  return {
    total: all.length, resolutionRate: all.length ? Math.round(1000 * resolved.length / all.length) / 10 : 0, avgResolutionDays: r1(avg(resolved.map(resDays).filter((x) => x !== null))),
    overdueNow: open.filter((c) => c.risk && c.risk.overdue).length,
    daily: sortedKeys(daily).map((d) => ({ date: d, count: daily[d] })),
    weekly: sortedKeys({ ...weekly, ...resolvedWeekly }).filter((d) => new Date(d).getTime() + 7 * DAY <= now.getTime()).map((d) => ({ week: d, reported: weekly[d] || 0, resolved: resolvedWeekly[d] || 0 })),
    overdueTrend: sortedKeys(missedWeekly).map((d) => ({ week: d, missed: missedWeekly[d] })),
    categories: CATEGORIES.map((c) => ({ label: c, count: all.filter((x) => x.category === c).length })),
    statuses: STATUSES.filter((s) => s !== 'Withdrawn').map((s) => ({ label: s, count: all.filter((x) => x.status === s).length })),
    priorities: ['Low', 'Medium', 'High', 'Critical'].map((p) => ({ label: p, count: open.filter((x) => x.priority.level === p).length })),
    risks: ['Low Risk', 'Moderate Risk', 'High Risk', 'Critical Risk'].map((p) => ({ label: p, count: open.filter((x) => x.risk.level === p).length })),
    departments: deps.map((d) => { const m = all.filter((c) => c.department && String(c.department._id) === String(d._id)); const rs = m.filter((c) => c.status === 'Resolved');
      return { label: d.name, open: m.filter((c) => !CLOSED.includes(c.status)).length, resolved: rs.length, avgDays: r1(avg(rs.map(resDays).filter((x) => x !== null))) }; }),
    areas: Object.entries(tally(all.filter((c) => c.area), 'area')).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([label, count]) => ({ label, count })),
  };
}
router.get('/analytics', requireRole('admin'), wrap(async (req, res) => res.json(await analyticsData(req.query, req.user))));

// ---------------- reports (CSV) ----------------
router.get('/reports/:type', requireRole('admin'), wrap(async (req, res) => {
  const type = req.params.type;
  let csv, name;
  if (type === 'complaints') {
    const rows = await Complaint.find(buildFilter(req)).populate('department', 'name').populate('assignedOfficer', 'name').sort({ createdAt: -1 }).limit(5000).lean();
    csv = toCsv(rows, [
      { header: 'Complaint ID', get: (c) => c.complaintId }, { header: 'Title', get: (c) => c.title }, { header: 'Category', get: (c) => c.category }, { header: 'Status', get: (c) => c.status },
      { header: 'Priority', get: (c) => c.priority.level }, { header: 'Priority score', get: (c) => c.priority.score }, { header: 'Risk', get: (c) => c.risk.level }, { header: 'Overdue', get: (c) => (c.risk.overdue ? 'Yes' : 'No') },
      { header: 'Department', get: (c) => c.department && c.department.name }, { header: 'Officer', get: (c) => c.assignedOfficer && c.assignedOfficer.name }, { header: 'Location', get: (c) => c.locationName },
      { header: 'Latitude', get: (c) => c.lat }, { header: 'Longitude', get: (c) => c.lon }, { header: 'Submitted', get: (c) => c.createdAt.toISOString() }, { header: 'Deadline', get: (c) => c.deadline && c.deadline.toISOString() },
      { header: 'Resolved', get: (c) => c.resolution && c.resolution.resolvedAt && c.resolution.resolvedAt.toISOString() }, { header: 'Duplicate verdict', get: (c) => c.duplicate.verdict }]);
    name = 'complaints';
  } else if (type === 'departments') {
    const a = await analyticsData(req.query, req.user);
    csv = toCsv(a.departments, [{ header: 'Department', get: (d) => d.label }, { header: 'Open', get: (d) => d.open }, { header: 'Resolved', get: (d) => d.resolved }, { header: 'Average resolution days', get: (d) => d.avgDays }]);
    name = 'department-performance';
  } else if (type === 'summary') {
    const a = await analyticsData(req.query, req.user);
    const rows = [['Total complaints', a.total], ['Resolution rate (%)', a.resolutionRate], ['Average resolution (days)', a.avgResolutionDays], ['Overdue now', a.overdueNow],
      ...a.categories.map((c) => [`Category: ${c.label}`, c.count]), ...a.statuses.map((c) => [`Status: ${c.label}`, c.count]), ...a.priorities.map((c) => [`Open priority: ${c.label}`, c.count])];
    csv = toCsv(rows, [{ header: 'Metric', get: (r) => r[0] }, { header: 'Value', get: (r) => r[1] }]);
    name = 'summary';
  } else throw new ApiError(404, 'Unknown report.');
  await activity.log(req, 'report.export', 'report', type, '');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="civiclens-${name}-${new Date().toISOString().slice(0, 10)}.csv"` });
  res.send('\ufeff' + csv);
}));

// ---------------- intelligence ----------------
const suggestLimiter = rateLimit({ windowMs: 60000, limit: config.isTest ? 1000 : 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many suggestions requested. Please slow down.' } });
const unavailable = (res, e) => res.status(503).json({ error: 'The intelligence service is currently unavailable. Start intelligence-service (see README) and try again.', detail: e.message, offline: true });
const guard = (fn) => wrap(async (req, res) => { try { await fn(req, res); } catch (e) { if (e instanceof intel.IntelligenceUnavailable) return unavailable(res, e); throw e; } });

router.get('/intelligence/status', requireRole('admin', 'officer'), wrap(async (req, res) => res.json(await intel.health())));

// Citizen-facing helper used while typing a complaint: category suggestion + similar open reports (public, minimal fields).
router.post('/intelligence/suggest', suggestLimiter, guard(async (req, res) => {
  const title = str(req.body.title, 140), description = str(req.body.description, 3000);
  if (description.length < 10) return res.json({ available: true, classification: null, similar: [] });
  const cls = await intel.call('/analyze/classification', { title, description });
  const lat = parseFloat(req.body.lat), lon = parseFloat(req.body.lon);
  const radius = (await settings.getAll()).duplicate.geo_radius_m;
  let others = await Complaint.find({ status: { $nin: ['Withdrawn', 'Rejected'] }, seeded: req.user.seeded ? true : { $ne: true } }).select('complaintId title description lat lon locationName status supporters').limit(1500).lean();
  if (isFinite(lat) && isFinite(lon)) others = others.filter((o) => haversineM(lat, lon, o.lat, o.lon) <= radius * 2);
  const dup = await intel.call('/analyze/duplicate', { complaint: { id: '__new', title, description, ...(isFinite(lat) && isFinite(lon) ? { lat, lon } : {}) }, existing: others.map((o) => ({ id: o.complaintId, title: o.title, description: o.description, lat: o.lat, lon: o.lon })), params: (await settings.getAll()).duplicate, explain: false });
  const byId = Object.fromEntries(others.map((o) => [o.complaintId, o]));
  res.json({ available: true, classification: { category: cls.category, confidence: cls.confidence, provider: cls.provider, matchedTerms: cls.matched_terms, summary: cls.summary },
    similar: (dup.matches || []).filter((m) => m.verdict !== 'no_duplicate').slice(0, 3).map((m) => ({ id: m.id, title: m.title, percent: m.percent, locationName: byId[m.id] && byId[m.id].locationName, status: byId[m.id] && byId[m.id].status })) });
}));

let hotCache = {};
router.get('/intelligence/hotspots', requireRole('admin', 'officer'), guard(async (req, res) => {
  const cfg = await settings.getAll();
  const params = { ...cfg.hotspots, ...(req.query.eps ? { eps_m: +req.query.eps } : {}), ...(req.query.min ? { min_samples: +req.query.min } : {}) };
  const key = `${req.user.role}:${req.user._id}:${JSON.stringify(params)}:${req.query.open || ''}`;
  if (hotCache[key] && Date.now() - hotCache[key].t < 30000) return res.json(hotCache[key].v);
  const filter = { $and: [scopeFilter(req.user), { status: { $ne: 'Withdrawn' } }, ...(req.query.open === 'true' ? [{ status: { $nin: CLOSED } }] : [])] };
  const rows = await Complaint.find(filter).select('complaintId lat lon category status area createdAt').lean();
  const out = await intel.call('/analyze/hotspots', { complaints: rows.map((c) => ({ id: c.complaintId, lat: c.lat, lon: c.lon, category: c.category, status: c.status, area: c.area, created_at: new Date(c.createdAt).toISOString() })), params });
  hotCache = Object.fromEntries(Object.entries(hotCache).slice(-20)); hotCache[key] = { t: Date.now(), v: out };
  res.json(out);
}));

router.get('/intelligence/hotspots/kdistance', requireRole('admin', 'officer'), guard(async (req, res) => {
  const rows = await Complaint.find({ $and: [scopeFilter(req.user), { status: { $ne: 'Withdrawn' } }] }).select('complaintId lat lon').lean();
  res.json(await intel.call('/analyze/hotspots/kdistance', { complaints: rows.map((c) => ({ id: c.complaintId, lat: c.lat, lon: c.lon })), k: Math.min(10, Math.max(2, +req.query.k || 4)) }));
}));

const lab = express.Router();
lab.use(requireRole('admin'));
lab.use((req, res, next) => { req.labScope = scopeFilter(req.user); next(); });
const loadOne = async (id, req) => { const c = await Complaint.findOne({ $and: [req.labScope, { complaintId: String(id) }] }); if (!c) throw new ApiError(404, 'Complaint not found.'); return c; };

lab.post('/duplicate', guard(async (req, res) => {
  const cfg = await settings.getAll();
  const params = { ...cfg.duplicate, ...(req.body.params || {}) };
  let target;
  if (req.body.complaintId) { const c = await loadOne(req.body.complaintId, req); target = { id: c.complaintId, title: c.title, description: c.description, lat: c.lat, lon: c.lon }; }
  else { const t = str(req.body.title, 140), d = str(req.body.description, 3000); if (t.length + d.length < 8) throw new ApiError(400, 'Enter some complaint text or choose a complaint.'); target = { id: '__input', title: t, description: d }; }
  const others = await Complaint.find({ $and: [req.labScope, { status: { $ne: 'Withdrawn' } }] }).select('complaintId title description lat lon').lean();
  res.json(await intel.call('/analyze/duplicate', { complaint: target, existing: others.map((o) => ({ id: o.complaintId, title: o.title, description: o.description, lat: o.lat, lon: o.lon })), params, explain: true }));
}));
lab.post('/classification', guard(async (req, res) => {
  let title = str(req.body.title, 140), description = str(req.body.description, 3000);
  if (req.body.complaintId) { const c = await loadOne(req.body.complaintId, req); title = c.title; description = c.description; }
  if (title.length + description.length < 5) throw new ApiError(400, 'Enter some complaint text or choose a complaint.');
  res.json(await intel.call('/analyze/classification', { title, description, use_gemini: req.body.useGemini !== false }));
}));
lab.post('/hotspots', guard(async (req, res) => {
  const cfg = await settings.getAll();
  const f = { status: { $ne: 'Withdrawn' } };
  if (CATEGORIES.includes(req.body.category)) f.category = req.body.category;
  if (req.body.openOnly) f.status = { $nin: CLOSED };
  const rows = await Complaint.find({ $and: [req.labScope, f] }).select('complaintId title lat lon category status').lean();
  res.json({ ...(await intel.call('/analyze/hotspots', { complaints: rows.map((c) => ({ id: c.complaintId, lat: c.lat, lon: c.lon, category: c.category, status: c.status, title: c.title })), params: { ...cfg.hotspots, ...(req.body.params || {}) } })), titles: Object.fromEntries(rows.map((c) => [c.complaintId, c.title])) });
}));
lab.post('/priority', guard(async (req, res) => {
  const cfg = await settings.getAll();
  const c = await loadOne(req.body.complaintId, req);
  const all = await Complaint.find({ $and: [req.labScope, { status: { $ne: 'Withdrawn' } }] });
  const override = req.body.config || {};
  const merged = { ...cfg.priority, ...override, weights: { ...cfg.priority.weights, ...(override.weights || {}) }, thresholds: { ...cfg.priority.thresholds, ...(override.thresholds || {}) } };
  res.json({ complaintId: c.complaintId, title: c.title, stored: { score: c.priority.score, level: c.priority.level }, ...(await intel.call('/analyze/priority', { complaint: analysis.toPayload(c), others: all.map(analysis.toPayload), config: merged })) });
}));
lab.post('/risk', guard(async (req, res) => {
  const cfg = await settings.getAll();
  const c = await loadOne(req.body.complaintId, req);
  const all = await Complaint.find({ $and: [req.labScope, { status: { $ne: 'Withdrawn' } }] });
  const same = all.filter((x) => x.status === 'Resolved' && x.category === c.category && x.resolution && x.resolution.resolvedAt).map((x) => (x.resolution.resolvedAt - x.createdAt) / DAY);
  const ctx = { department_open: all.filter((x) => !CLOSED.includes(x.status) && String(x.department) === String(c.department)).length, avg_resolution_days: avg(same) };
  res.json({ complaintId: c.complaintId, title: c.title, context: ctx, ...(await intel.call('/analyze/risk', { complaint: analysis.toPayload(c), others: all.map(analysis.toPayload), context: ctx, config: cfg.risk })) });
}));
lab.post('/prediction', guard(async (req, res) => {
  const rows = await Complaint.find({ $and: [req.labScope, { status: { $ne: 'Withdrawn' } }] }).select('createdAt category area').lean();
  const out = await intel.call('/analyze/prediction', { records: rows.map((r) => ({ created_at: r.createdAt.toISOString(), category: r.category, area: r.area })), granularity: req.body.granularity || 'weekly', horizon: parseInt(req.body.horizon || 4, 10), category: CATEGORIES.includes(req.body.category) ? req.body.category : null, group_by: req.body.groupBy || 'category' });
  if (!out.error) await PredictionRecord.create({ generatedBy: req.user._id, params: { granularity: out.granularity, horizon: out.horizon, category: out.category }, summary: { direction: out.model.direction, slope: out.model.slope_per_period, mae: out.metrics && out.metrics.mae, next: out.forecast[0] } });
  res.json(out);
}));
lab.post('/image', guard(async (req, res) => {
  const c = await loadOne(req.body.complaintId, req);
  const im = c.images[parseInt(req.body.index || 0, 10)];
  if (!im) throw new ApiError(400, 'This complaint has no image to analyse.');
  const up = await require('../models').Upload.findOne({ filename: im.filename }).lean();
  if (!up) throw new ApiError(404, 'Image file not found.');
  const buf = Buffer.from(up.data.buffer || up.data);
  res.json({ complaintId: c.complaintId, image: `/api/files/${im.filename}`, ...(await intel.call('/analyze/image', { image_base64: buf.toString('base64'), mime_type: im.mimetype })) });
}));
lab.get('/complaints', wrap(async (req, res) => {
  const rows = await Complaint.find({ $and: [req.labScope, { status: { $ne: 'Withdrawn' } }] }).sort({ createdAt: -1 }).limit(400).select('complaintId title category status images').lean();
  res.json({ items: rows.map((c) => ({ id: c.complaintId, title: c.title, category: c.category, status: c.status, hasImage: c.images.length > 0 })) });
}));
router.use('/intelligence/run', lab);
module.exports = router;
