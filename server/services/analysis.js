const config = require('../config');
const { Complaint, Department, User, Counter, StatusHistory, Upload } = require('../models');
const { CLOSED } = require('../config/defaults');
const intel = require('./intelligence');
const settings = require('./settings');
const { notify, notifyAdmins } = require('./notify');

const toPayload = (c) => ({
  id: c.complaintId, title: c.title, description: c.description, category: c.category, lat: c.lat, lon: c.lon, status: c.status,
  area: c.area, created_at: new Date(c.createdAt).toISOString(), resolved_at: c.resolution && c.resolution.resolvedAt ? new Date(c.resolution.resolvedAt).toISOString() : null,
  deadline: c.deadline ? new Date(c.deadline).toISOString() : null, priority: c.priority && c.priority.level, priority_score: c.priority && c.priority.score,
  severity_hint: c.classification && c.classification.severityHint, impact_hint: c.classification && c.classification.impactHint, reported_impact: c.reportedImpact,
  support_count: (c.supporters || []).length,
  similar_count: (c.duplicate && c.duplicate.matches ? c.duplicate.matches.filter((m) => m.verdict !== 'no_duplicate').length : 0) + (c._linkedCount || 0),
  department: c.department ? String(c.department._id || c.department) : null,
});

async function nextComplaintId() {
  const row = await Counter.findOneAndUpdate({ _id: 'complaint' }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  return `CL-${new Date().getFullYear()}-${String(row.seq).padStart(5, '0')}`;
}

async function departmentFor(category) {
  return Department.findOne({ categories: category, active: true });
}

// Classification + image + duplicate screening for one complaint (called at submission and on re-analysis).
async function analyseComplaint(c, { imageFiles } = {}) {
  const cfg = await settings.getAll();
  try {
    const cls = await intel.call('/analyze/classification', { title: c.title, description: c.description });
    const corrected = !!(c.classification && c.classification.userCorrected);
    const prev = corrected ? c.classification.toObject() : {};
    c.classification = {
      ...prev, category: corrected ? prev.category : cls.category, confidence: cls.confidence, provider: cls.provider, matchedTerms: cls.matched_terms,
      severityHint: cls.severity_hint, impactHint: cls.impact_hint, summary: cls.summary, fallbackReason: cls.fallback_reason, userCorrected: corrected,
    };

    let first = (imageFiles || [])[0];
    if (!first && c.images && c.images[0]) { const u = await Upload.findOne({ filename: c.images[0].filename }).lean(); if (u) first = { buffer: u.data.buffer ? Buffer.from(u.data.buffer) : u.data, mimetype: u.mimetype }; }
    if (first) {
      const img = await intel.call('/analyze/image', { image_base64: first.buffer.toString('base64'), mime_type: first.mimetype });
      c.imageAnalysis = img.available
        ? { available: true, category: img.category, confidence: img.confidence, description: img.description, severityHint: img.severity_hint, visibleHazards: img.visible_hazards }
        : { available: false, reason: img.reason };
    }
    const others = await Complaint.find({ _id: { $ne: c._id }, status: { $ne: 'Withdrawn' }, seeded: c.seeded ? true : { $ne: true } }).select('complaintId title description lat lon category status').lean();
    const dup = await intel.call('/analyze/duplicate', {
      complaint: { id: c.complaintId, title: c.title, description: c.description, lat: c.lat, lon: c.lon },
      existing: others.map((o) => ({ id: o.complaintId, title: o.title, description: o.description, lat: o.lat, lon: o.lon })),
      params: cfg.duplicate, explain: false,
    });
    c.duplicate = {
      ...(c.duplicate && c.duplicate.toObject ? c.duplicate.toObject() : {}),
      verdict: dup.verdict,
      matches: (dup.matches || []).filter((m) => m.verdict !== 'no_duplicate').map((m) => ({ complaintId: m.id, title: m.title, percent: m.percent, verdict: m.verdict, distanceM: m.distance_m, sharedTerms: m.shared_terms })),
    };
    c.analysisStatus = 'complete';
  } catch (e) {
    if (!(e instanceof intel.IntelligenceUnavailable)) throw e;
    c.analysisStatus = 'pending';     // the complaint is still saved and processed; an admin can re-run analysis later
  }
  return c;
}

// Re-score priority and risk for every complaint so age / density / overdue status stay current.
// Sample records and real records are scored as two separate groups so they never influence each other.
async function recomputeScores(opts = {}) {
  const cfg = await settings.getAll();
  const all = await Complaint.find({ status: { $ne: 'Withdrawn' } });
  if (!all.length) return { updated: 0 };
  let updated = 0, alerts = 0;
  for (const group of [all.filter((c) => c.seeded), all.filter((c) => !c.seeded)]) {
    if (!group.length) continue;
    const r = await scoreGroup(group, cfg, opts);
    if (r.unavailable) return { updated, unavailable: true };
    updated += r.updated; alerts += r.alerts;
  }
  return { updated, alerts };
}

async function scoreGroup(all, cfg, { silent = false } = {}) {
  const linked = {};
  all.forEach((c) => { if (c.duplicate && c.duplicate.linkedTo && c.duplicate.decision === 'confirm_duplicate') linked[c.duplicate.linkedTo] = (linked[c.duplicate.linkedTo] || 0) + 1; });
  all.forEach((c) => { c._linkedCount = linked[c.complaintId] || 0; });
  const payload = all.map(toPayload);
  let pr, rk;
  try {
    pr = await intel.call('/analyze/priority/batch', { complaints: payload, config: cfg.priority });
  } catch (e) { if (e instanceof intel.IntelligenceUnavailable) return { updated: 0, unavailable: true }; throw e; }
  const prById = Object.fromEntries(pr.results.map((r) => [r.id, r]));
  payload.forEach((p) => { p.priority_score = prById[p.id].score; });
  // context: department workload and historical resolution time per category
  const openByDept = {};
  all.filter((c) => !CLOSED.includes(c.status) && c.department).forEach((c) => { const k = String(c.department); openByDept[k] = (openByDept[k] || 0) + 1; });
  const resolved = all.filter((c) => c.status === 'Resolved' && c.resolution && c.resolution.resolvedAt);
  const avgByCat = {};
  resolved.forEach((c) => { (avgByCat[c.category] = avgByCat[c.category] || []).push((c.resolution.resolvedAt - c.createdAt) / 86400000); });
  Object.keys(avgByCat).forEach((k) => { avgByCat[k] = avgByCat[k].reduce((a, b) => a + b, 0) / avgByCat[k].length; });
  const ctx = Object.fromEntries(all.map((c) => [c.complaintId, { department_open: openByDept[String(c.department)] || 0, avg_resolution_days: avgByCat[c.category] || null }]));
  rk = await intel.call('/analyze/risk/batch', { complaints: payload, context_by_id: ctx, config: cfg.risk });
  const rkById = Object.fromEntries(rk.results.map((r) => [r.id, r]));
  const ops = [], now = new Date(), alerts = [];
  for (const c of all) {
    const p = prById[c.complaintId], r = rkById[c.complaintId];
    const set = {
      'priority.score': p.score, 'priority.level': p.level, 'priority.explanation': p.explanation, 'priority.contributions': p.contributions, 'priority.computedAt': now,
      'risk.score': r.score, 'risk.level': r.level, 'risk.overdue': !!r.overdue, 'risk.explanation': r.explanation, 'risk.contributions': r.contributions, 'risk.computedAt': now,
    };
    if (!CLOSED.includes(c.status)) {
      if (p.level === 'Critical' && !c.flags.criticalNotified) { set['flags.criticalNotified'] = true; alerts.push({ c, kind: 'critical' }); }
      if (r.overdue && !c.flags.overdueNotified) { set['flags.overdueNotified'] = true; alerts.push({ c, kind: 'overdue' }); }
    }
    ops.push({ updateOne: { filter: { _id: c._id }, update: { $set: set } } });
  }
  for (let i = 0; i < ops.length; i += 25) await Complaint.bulkWrite(ops.slice(i, i + 25), { timestamps: false });
  if (!silent) for (const { c, kind } of alerts) {
    const doc = { type: kind === 'critical' ? 'critical_alert' : 'overdue', complaint: c,
      title: kind === 'critical' ? 'Critical priority complaint' : 'Complaint overdue',
      message: kind === 'critical' ? `${c.complaintId} (${c.title}) has reached Critical priority.` : `${c.complaintId} (${c.title}) has passed its resolution deadline.` };
    await notifyAdmins(doc, c.seeded);
    if (c.assignedOfficer) await notify(c.assignedOfficer, doc);
  }
  return { updated: ops.length, alerts: alerts.length };
}

// Smart routing: after scoring, give the complaint to the least-loaded active officer in its department (load is weighted by priority),
// with a deadline tightened by priority. Returns true when an officer was assigned. Administrators can always reassign.
async function autoAssign(c, req) {
  const cfg = await settings.getAll();
  if (cfg.general.autoAssign === false || !c.department || c.assignedOfficer) return false;
  const fresh = await Complaint.findById(c._id);
  if (!fresh.priority || fresh.priority.level === 'Unscored') return false;   // wait until the complaint has been scored
  const dep = await Department.findById(fresh.department);
  const officers = await User.find({ role: 'officer', status: 'active', department: dep._id, seeded: !!fresh.seeded ? true : { $ne: true } }).select('name').lean();
  if (!officers.length) return false;
  const open = await Complaint.find({ assignedOfficer: { $in: officers.map((o) => o._id) }, status: { $nin: CLOSED } }).select('assignedOfficer priority.level').lean();
  const W = { Critical: 3, High: 2, Medium: 1, Low: 1, Unscored: 1 };
  const load = {};
  open.forEach((x) => { const k = String(x.assignedOfficer); load[k] = (load[k] || 0) + (W[x.priority && x.priority.level] || 1); });
  officers.sort((a, b) => (load[String(a._id)] || 0) - (load[String(b._id)] || 0) || a.name.localeCompare(b.name));
  const officer = officers[0];
  let sla = dep.slaDays;
  if (fresh.priority.level === 'Critical') sla = Math.min(sla, 2); else if (fresh.priority.level === 'High') sla = Math.min(sla, 4);
  fresh.assignedOfficer = officer._id; fresh.assignedAt = new Date(); fresh.autoAssigned = true;
  fresh.deadline = new Date(Date.now() + sla * 86400000);
  await StatusHistory.create({ complaint: fresh._id, from: fresh.status, to: 'Assigned', byName: 'CivicLens', byRole: 'system', public: true,
    note: `Routed to ${dep.name} and assigned to ${officer.name} (${fresh.priority.level} priority, deadline in ${sla} days).` });
  fresh.status = 'Assigned';
  await fresh.save();
  await notify(officer._id, { type: 'assignment', title: `New ${fresh.priority.level.toLowerCase()}-priority assignment`, message: `${fresh.complaintId} (${fresh.title}) was assigned to you. Deadline: ${fresh.deadline.toDateString()}.`, complaint: fresh });
  await notify(fresh.citizen, { type: 'status', title: 'Complaint assigned', message: `${fresh.complaintId} was routed to ${dep.name} and assigned to ${officer.name}.`, complaint: fresh });
  c.status = fresh.status; c.assignedOfficer = fresh.assignedOfficer;
  return true;
}

module.exports = { toPayload, nextComplaintId, departmentFor, analyseComplaint, recomputeScores, autoAssign };
