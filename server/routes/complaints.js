const express = require('express');
const path = require('path');
const config = require('../config');
const { Complaint, Department, User, StatusHistory, Feedback } = require('../models');
const { CATEGORIES, STATUSES, CLOSED } = require('../config/defaults');
const { ApiError, wrap, isId, str, num } = require('../utils/helpers');
const { requireAuth, requireRole } = require('../middleware/auth');
const { images, removeFiles, meta } = require('../middleware/upload');
const analysis = require('../services/analysis');
const { haversineM } = require('../utils/geo');
const { notify, notifyAdmins } = require('../services/notify');
const activity = require('../services/activity');

const router = express.Router();
router.use(requireAuth);
const STAFF = ['admin', 'officer'];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "Sandbox" users (the pre-loaded guided-tour and sample accounts) only ever see sample records; real users never see sample records,
// except a real administrator, who sees everything.
const sandbox = (u) => !!u.seeded;
const scopeFilter = (u) => {
  if (u.role === 'admin') return sandbox(u) ? { seeded: true } : {};
  if (u.role === 'citizen') return { citizen: u._id };
  const dep = u.department && (u.department._id || u.department);
  const or = [{ assignedOfficer: u._id }];
  if (dep) or.push({ department: dep });   // officers can see every complaint in their department, but act only on their own
  return { $and: [{ $or: or }, sandbox(u) ? { seeded: true } : { seeded: { $ne: true } }] };
};
const canAccess = (u, c) => {
  if (u.role === 'admin') return sandbox(u) ? !!c.seeded : true;
  if (u.role === 'citizen') return String(c.citizen._id || c.citizen) === String(u._id);
  if (!!c.seeded !== sandbox(u)) return false;
  const dep = u.department && String(u.department._id || u.department);
  return String(c.assignedOfficer && (c.assignedOfficer._id || c.assignedOfficer)) === String(u._id) ||
    !!(dep && String(c.department && (c.department._id || c.department)) === dep);
};
const POP = [{ path: 'department', select: 'name slaDays' }, { path: 'assignedOfficer', select: 'name email' }, { path: 'citizen', select: 'name email' }];

function buildFilter(req) {
  const q = req.query, f = [scopeFilter(req.user)];
  if (q.q) { const r = new RegExp(esc(str(q.q, 60)), 'i'); f.push({ $or: [{ title: r }, { complaintId: r }, { locationName: r }, { description: r }] }); }
  if (STATUSES.includes(q.status)) f.push({ status: q.status });
  if (q.open === 'true') f.push({ status: { $nin: CLOSED } });
  if (CATEGORIES.includes(q.category)) f.push({ category: q.category });
  if (['Low', 'Medium', 'High', 'Critical'].includes(q.priority)) f.push({ 'priority.level': q.priority });
  if (['Low Risk', 'Moderate Risk', 'High Risk', 'Critical Risk'].includes(q.risk)) f.push({ 'risk.level': q.risk });
  if (isId(q.department)) f.push({ department: q.department });
  if (isId(q.officer)) f.push({ assignedOfficer: q.officer });
  if (q.overdue === 'true') f.push({ 'risk.overdue': true, status: { $nin: CLOSED } });
  if (q.duplicates === 'true') f.push({ 'duplicate.verdict': { $ne: 'no_duplicate' }, 'duplicate.reviewed': false });
  const from = q.from && new Date(q.from), to = q.to && new Date(q.to);
  if (from && !isNaN(from)) f.push({ createdAt: { $gte: from } });
  if (to && !isNaN(to)) f.push({ createdAt: { $lte: new Date(to.getTime() + 86399999) } });
  return f.length > 1 ? { $and: f } : f[0];
}

const imgs = (arr) => (arr || []).map((i) => ({ url: `/api/files/${i.filename}`, name: i.originalName }));
function shape(c, user, extra = {}) {
  const staff = STAFF.includes(user.role);
  const o = {
    id: c.complaintId, _id: c._id, title: c.title, description: c.description, category: c.category, locationName: c.locationName, area: c.area,
    lat: c.lat, lon: c.lon, status: c.status, createdAt: c.createdAt, updatedAt: c.updatedAt, reportedImpact: c.reportedImpact, images: imgs(c.images),
    department: c.department && { id: c.department._id, name: c.department.name }, deadline: c.deadline,
    assignedOfficer: c.assignedOfficer && { id: c.assignedOfficer._id, name: c.assignedOfficer.name },
    resolution: c.resolution && c.resolution.resolvedAt ? { description: c.resolution.description, actionsTaken: c.resolution.actionsTaken, resolvedAt: c.resolution.resolvedAt, evidence: imgs(c.resolution.evidence) } : null,
    ...extra,
  };
  if (staff) {
    Object.assign(o, {
      citizen: c.citizen && { id: c.citizen._id, name: c.citizen.name, email: c.citizen.email },
      classification: c.classification, imageAnalysis: c.imageAnalysis, duplicate: c.duplicate, priority: c.priority, risk: c.risk, analysisStatus: c.analysisStatus,
      notes: c.notes, overdue: !!(c.risk && c.risk.overdue && !CLOSED.includes(c.status)),
    });
  } else {
    o.publicNotes = (c.notes || []).filter((n) => n.public).map((n) => ({ authorName: n.authorName, text: n.text, at: n.at }));
    o.canEdit = ['Submitted', 'Under Review'].includes(c.status) && !c.assignedOfficer;
    o.canWithdraw = ['Submitted', 'Under Review', 'Assigned'].includes(c.status);
    o.canReopen = c.status === 'Resolved';
  }
  return o;
}
const listShape = (c, u) => { const o = shape(c, u); delete o.notes; if (o.priority) o.priority = { score: o.priority.score, level: o.priority.level }; if (o.risk) o.risk = { score: o.risk.score, level: o.risk.level, overdue: o.risk.overdue }; delete o.imageAnalysis; delete o.description; return o; };

async function addHistory(c, to, req, note, pub = true) {
  await StatusHistory.create({ complaint: c._id, from: c.status === to ? undefined : c.status, to, by: req.user._id, byName: req.user.name, byRole: req.user.role, note, public: pub });
}
async function load(req, id) {
  const c = isId(id) ? await Complaint.findById(id).populate(POP) : await Complaint.findOne({ complaintId: String(id) }).populate(POP);
  if (!c || !canAccess(req.user, c)) throw new ApiError(404, 'Complaint not found.');
  return c;
}
async function setStatus(c, to, req, note, pub = true) {
  if (c.status === to && !note) return;
  await addHistory(c, to, req, note, pub);
  c.status = to;
}

// ---- list / map ----
router.get('/', wrap(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page || '1', 10)), limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '20', 10)));
  const sortKey = { priority: { 'priority.score': -1 }, risk: { 'risk.score': -1 }, oldest: { createdAt: 1 }, updated: { updatedAt: -1 } }[req.query.sort] || { createdAt: -1 };
  const filter = buildFilter(req);
  const [rows, total] = await Promise.all([Complaint.find(filter).populate(POP).sort(sortKey).skip((page - 1) * limit).limit(limit), Complaint.countDocuments(filter)]);
  res.json({ items: rows.map((c) => listShape(c, req.user)), total, page, pages: Math.ceil(total / limit) });
}));

router.get('/map', wrap(async (req, res) => {
  const rows = await Complaint.find(buildFilter(req)).select('complaintId title lat lon category status priority.level priority.score locationName createdAt risk.overdue').limit(2000).lean();
  res.json({ items: rows.map((c) => ({ id: c.complaintId, title: c.title, lat: c.lat, lon: c.lon, category: c.category, status: c.status, priority: c.priority && c.priority.level, score: c.priority && c.priority.score, locationName: c.locationName, createdAt: c.createdAt, overdue: !!(c.risk && c.risk.overdue) })) });
}));

// ---- create ----
router.post('/', requireRole('citizen'), images('images'), wrap(async (req, res) => {
  try {
    const title = str(req.body.title, 140), description = str(req.body.description, 3000), locationName = str(req.body.locationName, 200);
    const lat = num(req.body.lat), lon = num(req.body.lon);
    const errors = {};
    if (title.length < 5) errors.title = 'Please enter a title of at least 5 characters.';
    if (description.length < 15) errors.description = 'Please describe the problem in at least 15 characters.';
    if (!locationName) errors.locationName = 'Please enter the location of the issue.';
    if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) errors.location = 'Please pin the location on the map or enter valid coordinates.';
    if (req.body.category && !CATEGORIES.includes(req.body.category)) errors.category = 'Unknown category.';
    if (Object.keys(errors).length) throw new ApiError(400, 'Please correct the highlighted fields.', { fields: errors });
    const chosen = CATEGORIES.includes(req.body.category) ? req.body.category : null;
    const c = new Complaint({
      complaintId: await analysis.nextComplaintId(), citizen: req.user._id, title, description, locationName, area: str(req.body.area, 80) || undefined, lat, lon,
      category: chosen || 'Other Civic Issues', reportedImpact: ['low', 'medium', 'high'].includes(req.body.reportedImpact) ? req.body.reportedImpact : 'medium',
      images: (req.files || []).map(meta), seeded: sandbox(req.user),
    });
    await analysis.analyseComplaint(c, { imageFiles: req.files });
    if (!chosen && c.classification && c.classification.category) c.category = c.classification.category;
    const dep = await analysis.departmentFor(c.category);
    if (dep) { c.department = dep._id; c.deadline = new Date(Date.now() + dep.slaDays * 86400000); }
    c.status = 'Under Review';
    await c.save();
    await StatusHistory.create([{ complaint: c._id, to: 'Submitted', by: req.user._id, byName: req.user.name, byRole: 'citizen', note: 'Complaint submitted.' },
      { complaint: c._id, from: 'Submitted', to: 'Under Review', byName: 'CivicLens', byRole: 'system', note: c.analysisStatus === 'complete' ? 'Automatically analysed and routed for administrative review.' : 'Awaiting analysis; routed for administrative review.' }]);
    await analysis.recomputeScores();
    const routed = await analysis.autoAssign(c, req);
    await notify(req.user._id, { type: 'submitted', title: 'Complaint submitted', message: `Your complaint ${c.complaintId} has been received and is under review.`, complaint: c });
    if (!routed) await notifyAdmins({ type: 'new_complaint', title: 'New complaint awaiting assignment', message: `${c.complaintId}: ${c.title}`, complaint: c }, c.seeded);
    await activity.log(req, 'complaint.create', 'complaint', c.complaintId, c.title);
    const fresh = await Complaint.findById(c._id).populate(POP);
    res.status(201).json({ complaint: shape(fresh, req.user) });
  } catch (e) { removeFiles(req.files); throw e; }
}));

// ---- community board (citizens): nearby open reports with "I'm affected too" ----
router.get('/community/nearby', requireRole('citizen'), wrap(async (req, res) => {
  const lat = parseFloat(req.query.lat), lon = parseFloat(req.query.lon), radius = Math.min(20000, Math.max(200, parseInt(req.query.radius || '3000', 10)));
  const f = { status: { $nin: ['Withdrawn', 'Rejected'] }, seeded: sandbox(req.user) ? true : { $ne: true } };
  if (CATEGORIES.includes(req.query.category)) f.category = req.query.category;
  const rows = await Complaint.find(f).select('complaintId title category status area locationName lat lon createdAt supporters priority.level citizen').sort({ createdAt: -1 }).limit(600).lean();
  const me = String(req.user._id);
  let items = rows.map((c) => ({ id: c.complaintId, title: c.title, category: c.category, status: c.status, area: c.area, locationName: c.locationName, lat: c.lat, lon: c.lon, createdAt: c.createdAt,
    priority: c.priority && c.priority.level, supporters: (c.supporters || []).length, mine: String(c.citizen) === me, supported: (c.supporters || []).some((x) => String(x) === me),
    distanceM: isFinite(lat) && isFinite(lon) ? Math.round(haversineM(lat, lon, c.lat, c.lon)) : null }));
  if (isFinite(lat) && isFinite(lon)) items = items.filter((c) => c.distanceM <= radius).sort((a, b) => a.distanceM - b.distanceM);
  else items = items.sort((a, b) => b.supporters - a.supporters);
  res.json({ items: items.slice(0, 60), radius });
}));
router.post('/community/:id/support', requireRole('citizen'), wrap(async (req, res) => {
  const c = await Complaint.findOne({ complaintId: String(req.params.id), seeded: sandbox(req.user) ? true : { $ne: true } });
  if (!c || ['Withdrawn', 'Rejected', 'Resolved'].includes(c.status)) throw new ApiError(404, 'This report is not open for support.');
  if (String(c.citizen) === String(req.user._id)) throw new ApiError(400, 'This is your own report.');
  const had = c.supporters.some((x) => String(x) === String(req.user._id));
  if (had) c.supporters.pull(req.user._id); else c.supporters.push(req.user._id);
  await c.save();
  if (!had) {
    const n = c.supporters.length;
    if ([1, 5, 10, 25].includes(n)) await notify(c.citizen, { type: 'support', title: n === 1 ? 'Someone else is affected too' : `${n} neighbours are affected too`, message: `${c.complaintId}: ${c.title}`, complaint: c });
    analysis.recomputeScores({ silent: true }).catch(() => {});
  }
  res.json({ supported: !had, supporters: c.supporters.length });
}));

// ---- administrators: duplicate review queue and hotspot bulk assignment ----
router.get('/duplicates/queue', requireRole('admin'), wrap(async (req, res) => {
  const rows = await Complaint.find({ $and: [scopeFilter(req.user), { 'duplicate.verdict': { $ne: 'no_duplicate' }, 'duplicate.reviewed': false, status: { $nin: ['Withdrawn'] } }] })
    .select('complaintId title description locationName status createdAt duplicate priority.level').sort({ 'duplicate.matches.0.percent': -1 }).limit(40).lean();
  const ids = [...new Set(rows.flatMap((r) => r.duplicate.matches.slice(0, 2).map((m) => m.complaintId)))];
  const others = await Complaint.find({ complaintId: { $in: ids } }).select('complaintId title description locationName status createdAt').lean();
  const by = Object.fromEntries(others.map((o) => [o.complaintId, o]));
  res.json({ items: rows.map((r) => ({ _id: r._id, id: r.complaintId, title: r.title, description: r.description, locationName: r.locationName, status: r.status, createdAt: r.createdAt, priority: r.priority && r.priority.level, verdict: r.duplicate.verdict,
    matches: r.duplicate.matches.slice(0, 2).map((m) => ({ ...m, description: by[m.complaintId] && by[m.complaintId].description, locationName: by[m.complaintId] && by[m.complaintId].locationName, status: by[m.complaintId] && by[m.complaintId].status, createdAt: by[m.complaintId] && by[m.complaintId].createdAt })) })) });
}));

router.post('/bulk/assign', requireRole('admin'), wrap(async (req, res) => {
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).slice(0, 200).map(String);
  if (!ids.length) throw new ApiError(400, 'No complaints selected.');
  if (!isId(req.body.department)) throw new ApiError(400, 'Please select a department.');
  const dep = await Department.findById(req.body.department);
  if (!dep) throw new ApiError(400, 'Unknown department.');
  const officer = isId(req.body.officer) ? await User.findOne({ _id: req.body.officer, role: 'officer', status: 'active', department: dep._id, seeded: req.user.seeded ? true : { $ne: true } }) : null;
  if (!officer) throw new ApiError(400, 'Choose an active officer from that department.');
  const list = await Complaint.find({ $and: [scopeFilter(req.user), { complaintId: { $in: ids }, status: { $nin: CLOSED } }] });
  for (const c of list) {
    const sla = c.priority.level === 'Critical' ? Math.min(2, dep.slaDays) : c.priority.level === 'High' ? Math.min(4, dep.slaDays) : dep.slaDays;
    c.department = dep._id; c.assignedOfficer = officer._id; c.assignedAt = new Date(); c.deadline = new Date(Date.now() + sla * 86400000); c.flags.overdueNotified = false;
    await StatusHistory.create({ complaint: c._id, from: c.status, to: c.status === 'In Progress' ? 'In Progress' : 'Assigned', by: req.user._id, byName: req.user.name, byRole: 'admin', public: true, note: `Assigned to ${dep.name} (${officer.name}) as part of a hotspot response.` });
    if (c.status !== 'In Progress') c.status = 'Assigned';
    await c.save();
    await notify(c.citizen, { type: 'status', title: 'Complaint assigned', message: `${c.complaintId} has been assigned to ${dep.name}.`, complaint: c });
  }
  if (list.length) await notify(officer._id, { type: 'assignment', title: `${list.length} complaints assigned (hotspot response)`, message: `You were assigned ${list.length} complaints clustered in the same area. Open your priority queue to start.` });
  await analysis.recomputeScores({ silent: true });
  await activity.log(req, 'complaint.bulk_assign', 'complaint', `${list.length} items`, `${dep.name} / ${officer.name}`);
  res.json({ assigned: list.length });
}));

// ---- detail ----
router.get('/:id', wrap(async (req, res) => {
  const c = await load(req, req.params.id);
  const staff = STAFF.includes(req.user.role);
  const hist = await StatusHistory.find({ complaint: c._id, ...(staff ? {} : { public: true }) }).sort({ at: 1 }).lean();
  const fb = await Feedback.findOne({ complaint: c._id }).lean();
  const extra = { history: hist.map((h) => ({ from: h.from, to: h.to, by: h.byName, role: h.byRole, note: h.note, at: h.at })), feedback: fb && { rating: fb.rating, comment: fb.comment } };
  if (staff) {
    extra.linkedReports = await Complaint.find({ 'duplicate.linkedTo': c.complaintId, 'duplicate.decision': 'confirm_duplicate' }).select('complaintId title status').lean();
    if (req.user.role === 'admin' && c.department) {
      const officers = await User.find({ role: 'officer', status: 'active', department: c.department._id, seeded: c.seeded ? true : { $ne: true } }).select('name').lean();
      const load = await Complaint.aggregate([{ $match: { assignedOfficer: { $in: officers.map((o) => o._id) }, status: { $nin: CLOSED } } }, { $group: { _id: '$assignedOfficer', n: { $sum: 1 } } }]);
      const lm = Object.fromEntries(load.map((l) => [String(l._id), l.n]));
      extra.officers = officers.map((o) => ({ id: o._id, name: o.name, openCount: lm[String(o._id)] || 0 })).sort((a, b) => a.openCount - b.openCount);
      extra.suggestedOfficer = extra.officers[0] || null;
    }
  }
  res.json({ complaint: shape(c, req.user, extra) });
}));

// ---- citizen actions ----
router.patch('/:id', requireRole('citizen'), wrap(async (req, res) => {
  const c = await load(req, req.params.id);
  if (!(['Submitted', 'Under Review'].includes(c.status) && !c.assignedOfficer)) throw new ApiError(409, 'This complaint can no longer be edited because work has started.');
  const t = req.body.title !== undefined ? str(req.body.title, 140) : c.title, d = req.body.description !== undefined ? str(req.body.description, 3000) : c.description;
  const l = req.body.locationName !== undefined ? str(req.body.locationName, 200) : c.locationName;
  if (t.length < 5 || d.length < 15 || !l) throw new ApiError(400, 'Title, description and location are required.');
  const changed = t !== c.title || d !== c.description;
  Object.assign(c, { title: t, description: d, locationName: l });
  await c.save();
  if (changed) { await analysis.analyseComplaint(c); await c.save(); await analysis.recomputeScores(); }
  await addHistory(c, c.status, req, 'Complaint details edited by citizen.', true);
  res.json({ complaint: shape(await Complaint.findById(c._id).populate(POP), req.user) });
}));

router.post('/:id/withdraw', requireRole('citizen'), wrap(async (req, res) => {
  const c = await load(req, req.params.id);
  if (!['Submitted', 'Under Review', 'Assigned'].includes(c.status)) throw new ApiError(409, 'This complaint can no longer be withdrawn.');
  await setStatus(c, 'Withdrawn', req, str(req.body.reason, 300) || 'Withdrawn by citizen.');
  await c.save();
  if (c.assignedOfficer) await notify(c.assignedOfficer, { type: 'withdrawn', title: 'Complaint withdrawn', message: `${c.complaintId} was withdrawn by the citizen.`, complaint: c });
  await activity.log(req, 'complaint.withdraw', 'complaint', c.complaintId, '');
  res.json({ complaint: shape(c, req.user) });
}));

router.post('/:id/reopen', requireRole('citizen'), wrap(async (req, res) => {
  const c = await load(req, req.params.id);
  const reason = str(req.body.reason, 500);
  if (c.status !== 'Resolved') throw new ApiError(409, 'Only resolved complaints can be reopened.');
  if (reason.length < 5) throw new ApiError(400, 'Please explain why the issue is not resolved.');
  await setStatus(c, 'Reopened', req, `Reopened by citizen: ${reason}`);
  c.flags.overdueNotified = false; c.deadline = new Date(Date.now() + 3 * 86400000);
  await c.save();
  await analysis.recomputeScores();
  const doc = { type: 'reopened', title: 'Complaint reopened', message: `${c.complaintId} was reopened by the citizen.`, complaint: c };
  await notifyAdmins(doc, c.seeded); if (c.assignedOfficer) await notify(c.assignedOfficer._id, doc);
  res.json({ complaint: shape(c, req.user) });
}));

router.post('/:id/feedback', requireRole('citizen'), wrap(async (req, res) => {
  const c = await load(req, req.params.id);
  const rating = parseInt(req.body.rating, 10);
  if (c.status !== 'Resolved') throw new ApiError(409, 'Feedback can be given once the complaint is resolved.');
  if (!(rating >= 1 && rating <= 5)) throw new ApiError(400, 'Rating must be between 1 and 5.');
  if (await Feedback.exists({ complaint: c._id })) throw new ApiError(409, 'Feedback has already been submitted.');
  await Feedback.create({ complaint: c._id, citizen: req.user._id, rating, comment: str(req.body.comment, 1000) });
  if (c.assignedOfficer) await notify(c.assignedOfficer._id, { type: 'feedback', title: 'Citizen feedback received', message: `${c.complaintId} was rated ${rating}/5.`, complaint: c });
  res.status(201).json({ ok: true });
}));

// ---- staff actions ----
router.post('/:id/assign', requireRole('admin'), wrap(async (req, res) => {
  const c = await load(req, req.params.id);
  if (CLOSED.includes(c.status)) throw new ApiError(409, 'Closed complaints cannot be assigned.');
  if (!isId(req.body.department)) throw new ApiError(400, 'Please select a department.');
  const dep = await Department.findById(req.body.department);
  if (!dep) throw new ApiError(400, 'Unknown department.');
  let officer = null;
  if (req.body.officer) {
    officer = isId(req.body.officer) ? await User.findOne({ _id: req.body.officer, role: 'officer', status: 'active', seeded: c.seeded ? true : { $ne: true } }) : null;
    if (!officer) throw new ApiError(400, 'Selected officer is not available.');
    if (officer.department && String(officer.department) !== String(dep._id)) throw new ApiError(400, 'The officer does not belong to the selected department.');
  }
  const re = !!(c.assignedOfficer || (c.department && String(c.department._id) !== String(dep._id) && c.status === 'Assigned'));
  let sla = parseInt(req.body.deadlineDays, 10) || dep.slaDays;
  if (c.priority.level === 'Critical') sla = Math.min(sla, 2); else if (c.priority.level === 'High') sla = Math.min(sla, 4);
  c.department = dep._id; c.assignedOfficer = officer ? officer._id : undefined; c.assignedAt = new Date();
  c.deadline = new Date(Date.now() + sla * 86400000); c.flags.overdueNotified = false;
  await setStatus(c, c.status === 'In Progress' ? 'In Progress' : 'Assigned', req, `${re ? 'Reassigned' : 'Assigned'} to ${dep.name}${officer ? ` (${officer.name})` : ''}. Resolution deadline in ${sla} days.`);
  await c.save();
  await analysis.recomputeScores();
  if (officer) await notify(officer._id, { type: 'assignment', title: 'New assignment', message: `${c.complaintId} (${c.title}) has been assigned to you. Deadline: ${c.deadline.toDateString()}.`, complaint: c });
  else await notify((await User.find({ role: 'officer', status: 'active', department: dep._id, seeded: c.seeded ? true : { $ne: true } }).select('_id')).map((u) => u._id), { type: 'assignment', title: 'New complaint in your department', message: `${c.complaintId} (${c.title}) is awaiting an officer.`, complaint: c });
  await notify(c.citizen._id, { type: 'status', title: 'Complaint assigned', message: `${c.complaintId} has been assigned to ${dep.name}.`, complaint: c });
  await activity.log(req, re ? 'complaint.reassign' : 'complaint.assign', 'complaint', c.complaintId, `${dep.name}${officer ? ' / ' + officer.name : ''}`);
  res.json({ complaint: shape(await Complaint.findById(c._id).populate(POP), req.user) });
}));

router.post('/:id/claim', requireRole('officer'), wrap(async (req, res) => {
  const c = await load(req, req.params.id);
  if (c.assignedOfficer) throw new ApiError(409, 'This complaint already has an officer.');
  if (CLOSED.includes(c.status)) throw new ApiError(409, 'Closed complaints cannot be claimed.');
  c.assignedOfficer = req.user._id; c.assignedAt = new Date();
  if (['Under Review', 'Submitted'].includes(c.status)) await setStatus(c, 'Assigned', req, `Claimed by ${req.user.name}.`);
  else await addHistory(c, c.status, req, `Claimed by ${req.user.name}.`);
  await c.save();
  await notify(c.citizen._id, { type: 'status', title: 'Officer assigned', message: `${req.user.name} is now handling ${c.complaintId}.`, complaint: c });
  res.json({ complaint: shape(await Complaint.findById(c._id).populate(POP), req.user) });
}));

router.post('/:id/status', requireRole(...STAFF), wrap(async (req, res) => {
  const c = await load(req, req.params.id);
  const to = req.body.status, note = str(req.body.note, 1000), pub = req.body.public !== false;
  if (!STATUSES.includes(to) || to === 'Withdrawn') throw new ApiError(400, 'Invalid status.');
  if (to === 'Resolved') throw new ApiError(400, 'Use the resolve action and describe the work completed.');
  if (CLOSED.includes(c.status) && c.status !== 'Resolved') throw new ApiError(409, 'This complaint is closed.');
  if (req.user.role === 'officer') {
    if (!c.assignedOfficer || String(c.assignedOfficer._id) !== String(req.user._id)) throw new ApiError(403, 'Claim this complaint before updating it.');
    if (!['In Progress', 'Under Review'].includes(to)) throw new ApiError(403, 'Officers can set In Progress or Under Review; use resolve to close work.');
    if (c.status === 'Resolved') throw new ApiError(409, 'This complaint is already resolved.');
  }
  if (to === 'Rejected' && note.length < 5) throw new ApiError(400, 'Please give a reason for rejecting the complaint.');
  await setStatus(c, to, req, note, pub);
  await c.save();
  await analysis.recomputeScores();
  await notify(c.citizen._id, { type: 'status', title: `Status: ${to}`, message: `${c.complaintId} is now ${to}.${pub && note ? ' ' + note : ''}`, complaint: c });
  await activity.log(req, 'complaint.status', 'complaint', c.complaintId, `-> ${to}`);
  res.json({ complaint: shape(await Complaint.findById(c._id).populate(POP), req.user) });
}));

router.post('/:id/notes', requireRole(...STAFF), wrap(async (req, res) => {
  const c = await load(req, req.params.id);
  const text = str(req.body.text, 2000);
  if (text.length < 3) throw new ApiError(400, 'Please enter a note.');
  c.notes.push({ author: req.user._id, authorName: req.user.name, text, action: str(req.body.action, 300), public: !!req.body.public });
  await c.save();
  if (req.body.public) await notify(c.citizen._id, { type: 'update', title: 'Update from the municipal team', message: `${c.complaintId}: ${text.slice(0, 140)}`, complaint: c });
  res.status(201).json({ notes: c.notes });
}));

router.post('/:id/resolve', requireRole(...STAFF), images('evidence'), wrap(async (req, res) => {
  try {
    const c = await load(req, req.params.id);
    const description = str(req.body.description, 2000), actions = str(req.body.actionsTaken, 2000);
    if (CLOSED.includes(c.status)) throw new ApiError(409, 'This complaint is already closed.');
    if (req.user.role === 'officer' && (!c.assignedOfficer || String(c.assignedOfficer._id) !== String(req.user._id))) throw new ApiError(403, 'Only the assigned officer can resolve this complaint.');
    if (description.length < 10) throw new ApiError(400, 'Please describe how the issue was resolved (at least 10 characters).');
    c.resolution = { description, actionsTaken: actions, resolvedAt: new Date(), resolvedBy: req.user._id, evidence: (req.files || []).map(meta) };
    await setStatus(c, 'Resolved', req, description);
    await c.save();
    await analysis.recomputeScores();
    await notify(c.citizen._id, { type: 'resolved', title: 'Complaint resolved', message: `${c.complaintId} has been resolved. Please review and share your feedback.`, complaint: c });
    await activity.log(req, 'complaint.resolve', 'complaint', c.complaintId, '');
    res.json({ complaint: shape(await Complaint.findById(c._id).populate(POP), req.user) });
  } catch (e) { removeFiles(req.files); throw e; }
}));

router.post('/:id/classification', requireRole(...STAFF), wrap(async (req, res) => {
  const c = await load(req, req.params.id);
  if (!CATEGORIES.includes(req.body.category)) throw new ApiError(400, 'Unknown category.');
  const old = c.category;
  c.category = req.body.category; c.classification.userCorrected = true; c.classification.correctedBy = req.user._id;
  if (c.status === 'Under Review' && !c.assignedOfficer) { const d = await analysis.departmentFor(c.category); if (d) c.department = d._id; }
  await addHistory(c, c.status, req, `Category corrected from ${old} to ${c.category}.`, false);
  await c.save();
  await analysis.recomputeScores();
  await activity.log(req, 'complaint.reclassify', 'complaint', c.complaintId, `${old} -> ${c.category}`);
  res.json({ complaint: shape(await Complaint.findById(c._id).populate(POP), req.user) });
}));

router.post('/:id/duplicate-review', requireRole('admin'), wrap(async (req, res) => {
  const c = await load(req, req.params.id);
  const decision = req.body.decision;
  if (!['confirm_duplicate', 'not_duplicate'].includes(decision)) throw new ApiError(400, 'Invalid decision.');
  let linked = null;
  if (decision === 'confirm_duplicate') {
    linked = str(req.body.linkedTo, 30);
    if (!(c.duplicate.matches || []).some((m) => m.complaintId === linked)) throw new ApiError(400, 'Choose one of the detected matches to link to.');
  }
  Object.assign(c.duplicate, { reviewed: true, decision, linkedTo: linked || undefined, reviewedBy: req.user._id, reviewedAt: new Date() });
  await addHistory(c, c.status, req, decision === 'confirm_duplicate' ? `Linked as a duplicate report of ${linked}.` : 'Duplicate review: reports are distinct.', false);
  await c.save();
  await analysis.recomputeScores();
  await activity.log(req, 'complaint.duplicate_review', 'complaint', c.complaintId, decision + (linked ? ' ' + linked : ''));
  res.json({ complaint: shape(await Complaint.findById(c._id).populate(POP), req.user) });
}));

router.post('/:id/reanalyze', requireRole('admin'), wrap(async (req, res) => {
  const c = await load(req, req.params.id);
  await analysis.analyseComplaint(c); await c.save(); await analysis.recomputeScores();
  await activity.log(req, 'complaint.reanalyze', 'complaint', c.complaintId, c.analysisStatus);
  res.json({ complaint: shape(await Complaint.findById(c._id).populate(POP), req.user) });
}));

module.exports = router;
module.exports.canAccess = canAccess;
module.exports.scopeFilter = scopeFilter;
module.exports.buildFilter = buildFilter;
