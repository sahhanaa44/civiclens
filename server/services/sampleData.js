/* Sample workspace: departments, staff, citizens and ~230 illustrative complaints analysed by the real intelligence pipeline.
   Everything created here is flagged `seeded: true`, so it can be reloaded or removed without touching real users or real complaints. */
const bcrypt = require('bcryptjs');
const config = require('../config');
const M = require('../models');
const D = require('../../scripts/seed-data');
const analysis = require('./analysis');
const intel = require('./intelligence');
const { SETTINGS_DEFAULTS } = require('../config/defaults');

const DAY = 86400000;
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R = rng(20260901);
const pick = (a) => a[Math.floor(R() * a.length)];
const wpick = (pairs) => { const tot = pairs.reduce((s, p) => s + p[1], 0); let x = R() * tot; for (const [v, w] of pairs) { if ((x -= w) <= 0) return v; } return pairs[0][0]; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(2 * Math.PI * R());
const poisson = (l) => { const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= R(); } while (p > L); return k - 1; };

async function removeSample() {
  const ids = await M.Complaint.find({ seeded: true }).distinct('_id');
  const users = await M.User.find({ seeded: true }).distinct('_id');
  await Promise.all([
    M.StatusHistory.deleteMany({ complaint: { $in: ids } }), M.Feedback.deleteMany({ complaint: { $in: ids } }),
    M.Notification.deleteMany({ $or: [{ user: { $in: users } }, { complaint: { $in: ids } }] }), M.ActivityLog.deleteMany({ actor: { $in: users } }),
  ]);
  const up = (await M.Complaint.find({ seeded: true }).select('images').lean()).flatMap((c) => (c.images || []).map((i) => i.filename));
  if (up.length) await M.Upload.deleteMany({ filename: { $in: up } });
  const c = await M.Complaint.deleteMany({ seeded: true }); const u = await M.User.deleteMany({ seeded: true });
  return { complaints: c.deletedCount, users: u.deletedCount };
}
async function ensureDepartments() {
  for (const d of D.DEPARTMENTS) await M.Department.updateOne({ code: d.code }, { $setOnInsert: d }, { upsert: true });
  return M.Department.find({ code: { $in: D.DEPARTMENTS.map((d) => d.code) } });
}

async function seed({ quiet = true, withAnalysis = true } = {}) {
  const log = (...a) => !quiet && console.log(...a);
  await removeSample();
  const now = Date.now();
  const hash = await bcrypt.hash(config.seedPassword, 10);

  const deps = await ensureDepartments();
  const depByCode = Object.fromEntries(deps.map((d) => [d.code, d]));
  const admin = await M.User.create({ name: 'A. Meenakshi', email: 'sample.admin@civiclens.in', role: 'admin', seeded: true, demoRole: 'admin' });
  const officers = [];
  for (const [name, mail, code] of D.OFFICERS) officers.push(await M.User.create({ name, email: `${mail}@civiclens.in`, passwordHash: hash, role: 'officer', department: depByCode[code]._id, seeded: true, ...(mail === 'aravind.k' ? { demoRole: 'officer' } : {}) }));
  await M.User.create({ name: D.PENDING_OFFICER[0], email: `${D.PENDING_OFFICER[1]}@civiclens.in`, passwordHash: hash, role: 'officer', status: 'pending', department: depByCode[D.PENDING_OFFICER[2]]._id, seeded: true });
  const citizens = [];
  for (const name of D.CITIZENS) citizens.push(await M.User.create({ name, email: name.toLowerCase().replace(/[^a-z]+/g, '.') + '@example.com', passwordHash: hash, role: 'citizen', seeded: true, ...(name === 'Ananya Krishnan' ? { demoRole: 'citizen' } : {}) }));
  const officersByDept = {};
  officers.forEach((o) => { (officersByDept[String(o.department)] = officersByDept[String(o.department)] || []).push(o); });

  // ---- generate complaints over the last 110 days with a rising trend and weekday rhythm ----
  const DAYS = 110, WD = [1.3, 1.15, 1.05, 1, 1.0, 0.7, 0.6];
  const siteList = D.SITES.map((s) => [s, s[5]]);
  const planned = [];
  for (let d = DAYS; d >= 0; d--) {
    const date = new Date(now - d * DAY);
    const lam = (1.1 + 1.9 * ((DAYS - d) / DAYS)) * WD[(date.getUTCDay() + 6) % 7];
    for (let i = poisson(lam); i > 0; i--) {
      const s = wpick(siteList);
      const cat = wpick(Object.entries(s[6]));
      const created = new Date(now - d * DAY - R() * 0.6 * DAY); created.setUTCHours(1 + Math.floor(R() * 15), Math.floor(R() * 60));
      if (created.getTime() > now - 3600000) continue;
      planned.push({ s, cat, created });
      if (R() < 0.13) planned.push({ s, cat, created: new Date(Math.min(now - 7200000, created.getTime() + (0.3 + R() * 2.5) * DAY)), dupOf: true });   // near-duplicate re-report
    }
  }
  planned.sort((a, b) => a.created - b.created);

  const docs = [], histories = [], feedback = [];
  const counter = await M.Counter.findById('complaint').lean();
  let seq = counter ? counter.seq : 0;
  const year = new Date(now).getFullYear();
  for (const p of planned) {
    const [area, site, lat, lon, spread] = p.s;
    const tpls = D.T[p.cat];
    const [title, desc] = pick(tpls);
    const dep = deps.find((d) => d.categories.includes(p.cat));
    const age = (now - p.created) / DAY;
    const r = R();
    let status;
    if (age > 45) status = r < 0.93 ? 'Resolved' : r < 0.97 ? 'Rejected' : r < 0.98 ? 'Reopened' : r < 0.99 ? 'In Progress' : 'Assigned';
    else if (age > 15) status = r < 0.78 ? 'Resolved' : r < 0.81 ? 'Rejected' : r < 0.90 ? 'In Progress' : r < 0.96 ? 'Assigned' : 'Under Review';
    else if (age > 3) status = r < 0.30 ? 'Resolved' : r < 0.58 ? 'In Progress' : r < 0.85 ? 'Assigned' : 'Under Review';
    else status = r < 0.70 ? 'Under Review' : r < 0.90 ? 'Assigned' : 'In Progress';
    const officer = ['Assigned', 'In Progress', 'Resolved', 'Reopened'].includes(status) ? pick(officersByDept[String(dep._id)] || officersByDept[String(depByCode.GAD._id)]) : null;
    if (status === 'Assigned' && officer && R() < 0.2) { /* department pool: unclaimed */ }
    const assignedAt = officer ? new Date(p.created.getTime() + (0.2 + R() * 1.5) * DAY) : null;
    const resolvedAt = status === 'Resolved' || status === 'Reopened' ? new Date(p.created.getTime() + (1.5 + R() * (dep.slaDays * 1.6)) * DAY) : null;
    let finalStatus = status;
    if (resolvedAt && resolvedAt.getTime() > now - 3600000) finalStatus = status === 'Resolved' ? 'In Progress' : status;
    const resolvedOk = finalStatus === 'Resolved';
    let deadline = new Date(p.created.getTime() + dep.slaDays * DAY);
    if (!['Resolved', 'Rejected'].includes(finalStatus) && deadline.getTime() < now && R() < 0.75) deadline = new Date(now + (1 + R() * 5) * DAY);   // most open cases were given revised target dates; the rest are genuinely overdue
    const cid = `CL-${year}-${String(++seq).padStart(5, '0')}`;
    const citizen = pick(citizens);
    const doc = {
      complaintId: cid, citizen: citizen._id, title, description: desc.replace('{s}', site), category: p.cat, locationName: `${site}, ${area}, Chennai`, area,
      lat: +(lat + gauss() * spread).toFixed(6), lon: +(lon + gauss() * spread).toFixed(6), reportedImpact: wpick([['low', 2], ['medium', 5], ['high', 2.5]]),
      status: finalStatus === 'Reopened' ? 'Reopened' : finalStatus, department: dep._id, assignedOfficer: officer && finalStatus !== 'Under Review' ? officer._id : undefined,
      assignedAt: assignedAt || undefined, deadline, createdAt: p.created, updatedAt: resolvedAt && resolvedOk ? resolvedAt : (assignedAt || p.created),
      analysisStatus: 'pending', notes: [], seeded: true,
    };
    doc.title = title.replace('{s}', site);
    if (resolvedAt && (resolvedOk || finalStatus === 'Reopened')) doc.resolution = { description: pick(D.RESOLUTION[p.cat]), actionsTaken: 'Site inspected, work completed and verified by the officer.', resolvedAt, resolvedBy: officer && officer._id };
    if (finalStatus === 'In Progress' && officer) doc.notes.push({ author: officer._id, authorName: officer.name, text: 'Site visit completed. Material requested and work scheduled.', action: 'Site inspection', public: true, at: new Date(Math.min(now, (assignedAt || p.created).getTime() + 0.8 * DAY)) });
    docs.push(doc);
    const H = (to, from, at, byName, byRole, note, by) => histories.push({ cid, to, from, at, byName, byRole, note, by });
    H('Submitted', undefined, p.created, citizen.name, 'citizen', 'Complaint submitted.', citizen._id);
    H('Under Review', 'Submitted', new Date(p.created.getTime() + 60000), 'CivicLens', 'system', 'Automatically analysed and routed for administrative review.');
    if (officer && assignedAt) H('Assigned', 'Under Review', assignedAt, admin.name, 'admin', `Assigned to ${dep.name} (${officer.name}).`, admin._id);
    if (['In Progress', 'Resolved', 'Reopened'].includes(finalStatus) && officer) H('In Progress', 'Assigned', new Date(assignedAt.getTime() + (0.4 + R()) * DAY), officer.name, 'officer', 'Work started.', officer._id);
    if (resolvedOk) H('Resolved', 'In Progress', resolvedAt, officer.name, 'officer', doc.resolution.description, officer._id);
    if (finalStatus === 'Reopened') { H('Resolved', 'In Progress', resolvedAt, officer.name, 'officer', doc.resolution.description, officer._id); H('Reopened', 'Resolved', new Date(Math.min(now - 3600000, resolvedAt.getTime() + 2 * DAY)), citizen.name, 'citizen', 'Reopened by citizen: the problem has returned.', citizen._id); }
    if (finalStatus === 'Rejected') { doc.status = 'Rejected'; H('Rejected', 'Under Review', new Date(p.created.getTime() + 1.2 * DAY), admin.name, 'admin', 'Not a municipal responsibility; the citizen was advised to contact the concerned agency.', admin._id); doc.assignedOfficer = undefined; }
  }
  const inserted = await M.Complaint.insertMany(docs, { timestamps: false });
  const idMap = Object.fromEntries(inserted.map((c) => [c.complaintId, c._id]));
  await M.StatusHistory.insertMany(histories.map((h) => ({ complaint: idMap[h.cid], from: h.from, to: h.to, at: h.at, byName: h.byName, byRole: h.byRole, note: h.note, by: h.by, public: true })));
  for (const c of inserted.filter((x) => x.status === 'Resolved' && R() < 0.6)) feedback.push({ complaint: c._id, citizen: c.citizen, rating: wpick([[5, 4], [4, 3], [3, 1.5], [2, 0.6], [1, 0.3]]), comment: pick(D.FEEDBACK) });
  await M.Feedback.insertMany(feedback);
  await M.Counter.findOneAndUpdate({ _id: 'complaint' }, { seq }, { upsert: true });

  for (const [key, value] of Object.entries(SETTINGS_DEFAULTS)) await M.Setting.updateOne({ key }, { $setOnInsert: { key, value } }, { upsert: true });

  // ---- real analysis: classification, duplicate screening, priority and risk via the intelligence service ----
  let analysed = false;
  if (withAnalysis) {
    const h = await intel.health();
    if (!h.online) log('\n! Intelligence service is not reachable - complaints were saved but not analysed. Start it and run the "Re-run analysis" action in Settings, or re-seed.');
    else {
      log(`Analysing ${inserted.length} complaints with the intelligence service...`);
      const list = await M.Complaint.find({ seeded: true }).sort({ createdAt: 1 });
      const others = list.map((c) => ({ _id: c._id, complaintId: c.complaintId, title: c.title, description: c.description, lat: c.lat, lon: c.lon }));
      let i = 0;
      const worker = async () => { while (i < list.length) { const c = list[i++]; await analysis.analyseComplaint(c, { others }); } };
      await Promise.all(Array.from({ length: parseInt(process.env.SEED_CONCURRENCY || '4', 10) }, worker));
      for (let k = 0; k < list.length; k += 25) {   // persist analysis results in modest bulk writes
        await M.Complaint.bulkWrite(list.slice(k, k + 25).map((c) => ({ updateOne: { filter: { _id: c._id }, update: { $set: {
          classification: c.classification.toObject(), imageAnalysis: c.imageAnalysis, duplicate: c.duplicate.toObject(), analysisStatus: c.analysisStatus } } } })), { timestamps: false });
      }
      // Past duplicate reviews: closed reports that matched another are marked as reviewed; recent ones stay in the review queue
      for (const c of await M.Complaint.find({ seeded: true, 'duplicate.verdict': { $ne: 'no_duplicate' } })) {
        const old = (now - c.createdAt) / DAY > 12;
        if (old || ['Resolved', 'Rejected'].includes(c.status)) {
          const top = c.duplicate.matches[0];
          const confirm = top && top.percent >= 55;
          Object.assign(c.duplicate, { reviewed: true, decision: confirm ? 'confirm_duplicate' : 'not_duplicate', linkedTo: confirm ? top.complaintId : undefined, reviewedBy: admin._id, reviewedAt: new Date(c.createdAt.getTime() + 1.5 * DAY) });
          await c.save();
        }
      }
      const r = await analysis.recomputeScores({ silent: true });   // sample history: set alert flags without flooding notifications
      analysed = !r.unavailable;
      log(`Priority and risk scores computed for ${r.updated} complaints.`);
    }
  }
  // ---- notifications, activity ----
  const open = await M.Complaint.find({ seeded: true, status: { $in: ['Assigned', 'In Progress'] }, assignedOfficer: { $ne: null } }).sort({ assignedAt: -1 }).limit(25);
  await M.Notification.insertMany(open.map((c) => ({ user: c.assignedOfficer, type: 'assignment', title: 'New assignment', message: `${c.complaintId} (${c.title}) has been assigned to you.`, complaint: c._id, complaintId: c.complaintId, read: R() < 0.5, createdAt: c.assignedAt })));
  await M.Notification.insertMany((await M.Complaint.find({ seeded: true, status: 'Resolved' }).sort({ updatedAt: -1 }).limit(20)).map((c) => ({ user: c.citizen, type: 'resolved', title: 'Complaint resolved', message: `${c.complaintId} has been resolved. Please review and share your feedback.`, complaint: c._id, complaintId: c.complaintId, read: R() < 0.6, createdAt: c.resolution.resolvedAt })));
  const acts = [['user.update', 'user', 'Approved officer account'], ['complaint.assign', 'complaint', 'Assigned to department'], ['settings.update', 'settings', 'Reviewed priority weights'], ['report.export', 'report', 'complaints']];
  await M.ActivityLog.insertMany(Array.from({ length: 24 }, (_, i) => { const a = pick(acts); return { actor: admin._id, actorName: admin.name, actorRole: 'admin', action: a[0], entity: a[1], entityId: a[1] === 'complaint' ? `CL-${year}-${String(1 + Math.floor(R() * seq)).padStart(5, '0')}` : '', details: a[2], createdAt: new Date(now - i * 6 * 3600000) }; }));

  log(`\nSeeded ${deps.length} departments, ${officers.length + 2} staff accounts, ${citizens.length} citizens and ${inserted.length} complaints (${feedback.length} with feedback).`);
  return { complaints: inserted.length, analysed };
}

module.exports = { seed, removeSample, ensureDepartments };
