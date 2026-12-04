const express = require('express');
const bcrypt = require('bcryptjs');
const { User, Department, ActivityLog, Complaint } = require('../models');
const { CATEGORIES } = require('../config/defaults');
const { ApiError, wrap, isId, str } = require('../utils/helpers');
const { requireAuth, requireRole } = require('../middleware/auth');
const { notify } = require('../services/notify');
const activity = require('../services/activity');
const settings = require('../services/settings');
const analysis = require('../services/analysis');

const router = express.Router();
const dto = (u) => ({ id: u._id, name: u.name, email: u.email, role: u.role, status: u.status, department: u.department && { id: u.department._id, name: u.department.name }, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt });

router.use(requireAuth, requireRole('admin'));
// The shared guided-tour administrator can look around but cannot change accounts, settings or sample data.
router.use((req, res, next) => (req.user.seeded && req.method !== 'GET' && !req.path.startsWith('/recompute') ? next(new ApiError(403, 'This is read-only in the guided tour. Sign in as an administrator to make changes.')) : next()));

router.get('/users', wrap(async (req, res) => {
  const f = req.user.seeded ? { seeded: true } : {};
  if (['citizen', 'officer', 'admin'].includes(req.query.role)) f.role = req.query.role;
  if (['active', 'pending', 'inactive', 'rejected'].includes(req.query.status)) f.status = req.query.status;
  if (req.query.q) f.$or = [{ name: new RegExp(str(req.query.q, 50).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }, { email: new RegExp(str(req.query.q, 50).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }];
  const users = await User.find(f).populate('department', 'name').sort({ createdAt: -1 }).limit(300);
  const counts = await Complaint.aggregate([{ $match: { assignedOfficer: { $ne: null }, status: { $nin: ['Resolved', 'Rejected', 'Withdrawn'] } } }, { $group: { _id: '$assignedOfficer', n: { $sum: 1 } } }]);
  const cm = Object.fromEntries(counts.map((c) => [String(c._id), c.n]));
  res.json({ items: users.map((u) => ({ ...dto(u), openAssigned: cm[String(u._id)] || 0 })) });
}));

router.post('/users', wrap(async (req, res) => {
  const name = str(req.body.name, 80), email = str(req.body.email, 120).toLowerCase(), pw = String(req.body.password || ''), role = req.body.role;
  if (!['officer', 'admin', 'citizen'].includes(role)) throw new ApiError(400, 'Invalid role.');
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new ApiError(400, 'Name and a valid email are required.');
  if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) throw new ApiError(400, 'Password must be at least 8 characters with a letter and a number.');
  if (role === 'officer' && !(isId(req.body.department) && await Department.exists({ _id: req.body.department }))) throw new ApiError(400, 'Officers need a department.');
  if (await User.exists({ email })) throw new ApiError(409, 'Email already registered.');
  const u = await User.create({ name, email, role, passwordHash: await bcrypt.hash(pw, 12), department: role === 'officer' ? req.body.department : undefined });
  await activity.log(req, 'user.create', 'user', u._id, `${role} ${email}`);
  res.status(201).json({ user: dto(await u.populate('department', 'name')) });
}));

router.patch('/users/:id', wrap(async (req, res) => {
  if (!isId(req.params.id)) throw new ApiError(404, 'User not found.');
  const u = await User.findById(req.params.id);
  if (!u) throw new ApiError(404, 'User not found.');
  if (String(u._id) === String(req.user._id) && (req.body.status && req.body.status !== 'active' || req.body.role && req.body.role !== 'admin')) throw new ApiError(400, 'You cannot deactivate or demote your own account.');
  const prev = u.status;
  if (['active', 'inactive', 'rejected', 'pending'].includes(req.body.status)) u.status = req.body.status;
  if (['citizen', 'officer', 'admin'].includes(req.body.role)) u.role = req.body.role;
  if (req.body.department !== undefined) { if (req.body.department && !(isId(req.body.department) && await Department.exists({ _id: req.body.department }))) throw new ApiError(400, 'Unknown department.'); u.department = req.body.department || undefined; }
  if (u.role === 'officer' && !u.department) throw new ApiError(400, 'Officers need a department.');
  await u.save();
  if (prev === 'pending' && u.status === 'active') await notify(u._id, { type: 'account', title: 'Account approved', message: 'Your officer account has been approved. You can now sign in.' });
  await activity.log(req, 'user.update', 'user', u._id, `${u.email}: ${prev} -> ${u.status}, role ${u.role}`);
  res.json({ user: dto(await u.populate('department', 'name')) });
}));

router.patch('/departments/:id', wrap(async (req, res) => {
  const d = isId(req.params.id) && await Department.findById(req.params.id);
  if (!d) throw new ApiError(404, 'Department not found.');
  const sla = parseInt(req.body.slaDays, 10);
  if (sla >= 1 && sla <= 90) d.slaDays = sla;
  if (typeof req.body.active === 'boolean') d.active = req.body.active;
  if (Array.isArray(req.body.categories)) d.categories = req.body.categories.filter((c) => CATEGORIES.includes(c));
  await d.save();
  await activity.log(req, 'department.update', 'department', d._id, `${d.name}: SLA ${d.slaDays}d`);
  res.json({ ok: true });
}));

router.get('/activity', wrap(async (req, res) => {
  const limit = Math.min(200, parseInt(req.query.limit || '60', 10));
  const f = req.user.seeded ? { actor: { $in: await User.find({ seeded: true }).distinct('_id') } } : {};
  if (req.query.action) f.action = { $regex: '^' + String(req.query.action).replace(/[^a-z._]/gi, '') };
  res.json({ items: await ActivityLog.find(f).sort({ createdAt: -1 }).limit(limit).lean() });
}));

// ---- settings ----
const isNum = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi;
const VALIDATORS = {
  duplicate: (v) => isNum(v.threshold_duplicate, 0.05, 1) && isNum(v.threshold_potential, 0.01, 1) && v.threshold_potential < v.threshold_duplicate && isNum(v.geo_radius_m, 50, 50000) && isNum(v.top_k, 1, 20),
  hotspots: (v) => isNum(v.eps_m, 20, 5000) && isNum(v.min_samples, 2, 50),
  priority: (v) => Object.values(v.weights).every((x) => isNum(x, 0, 1)) && v.thresholds.medium < v.thresholds.high && v.thresholds.high < v.thresholds.critical && isNum(v.thresholds.critical, 1, 100) && isNum(v.age_cap_days, 1, 365),
  risk: (v) => Object.values(v.weights).every((x) => isNum(x, 0, 1)) && v.thresholds.moderate < v.thresholds.high && v.thresholds.high < v.thresholds.critical && isNum(v.thresholds.critical, 0.05, 1),
  general: (v) => isNum(v.defaultSlaDays, 1, 90) && typeof v.autoAssign === 'boolean',
};
router.get('/settings', wrap(async (req, res) => res.json({ settings: await settings.getAll(), defaults: require('../config/defaults').SETTINGS_DEFAULTS })));
router.put('/settings/:key', wrap(async (req, res) => {
  const key = req.params.key;
  if (!VALIDATORS[key]) throw new ApiError(404, 'Unknown setting.');
  const merged = settings.deepMerge((await settings.getAll())[key], req.body);
  let ok = false;
  try { ok = VALIDATORS[key](merged); } catch (e) { ok = false; }
  if (!ok) throw new ApiError(400, 'Invalid values: check ranges, and that thresholds increase (e.g. medium < high < critical).');
  await settings.set(key, merged, req.user._id);
  if (key === 'priority' || key === 'risk') await analysis.recomputeScores();
  await activity.log(req, 'settings.update', 'settings', key, JSON.stringify(req.body).slice(0, 300));
  res.json({ settings: (await settings.getAll())[key] });
}));
router.delete('/settings/:key', wrap(async (req, res) => {
  if (!VALIDATORS[req.params.key]) throw new ApiError(404, 'Unknown setting.');
  await require('../models').Setting.deleteOne({ key: req.params.key });
  if (req.params.key === 'priority' || req.params.key === 'risk') await analysis.recomputeScores();
  await activity.log(req, 'settings.reset', 'settings', req.params.key, '');
  res.json({ settings: (await settings.getAll())[req.params.key] });
}));
// ---- sample data (loaded automatically on first start; these controls reload or remove it) ----
const boot = require('../services/bootstrap');
router.get('/sample-data', wrap(async (req, res) => {
  const [complaints, users] = await Promise.all([Complaint.countDocuments({ seeded: true }), User.countDocuments({ seeded: true })]);
  res.json({ complaints, users, realComplaints: await Complaint.countDocuments({ seeded: { $ne: true } }), job: boot.status() });
}));
router.post('/sample-data/:action', wrap(async (req, res) => {
  const kind = { load: 'load', reload: 'load', remove: 'remove' }[req.params.action];
  if (!kind) throw new ApiError(404, 'Unknown action.');
  if (!(await boot.runSample(kind))) throw new ApiError(409, 'A sample data task is already running.');
  await activity.log(req, 'sampledata.' + req.params.action, 'system', '', '');
  res.status(202).json({ job: boot.status() });
}));
router.post('/recompute', wrap(async (req, res) => res.json(await analysis.recomputeScores())));
module.exports = router;
