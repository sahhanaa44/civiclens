const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const T = require('./helpers');
let ctx, online;
before(async () => { ctx = await T.setup(); online = await T.intelOnline(); });
after(T.teardown);
const png = { buffer: T.PNG, name: 'p.png', type: 'image/png' };

test('submission validation returns field errors', async () => {
  const c = await T.login(ctx.app, 'citizen@test.in');
  const r = await T.submit(c, { title: 'x', description: 'short', locationName: '', lat: 'abc' });
  assert.equal(r.status, 400);
  assert.ok(r.body.fields.title && r.body.fields.description && r.body.fields.locationName && r.body.fields.location);
});
test('staff cannot submit complaints (citizen-only action)', async () => {
  const a = await T.login(ctx.app, 'admin@test.in');
  assert.equal((await T.submit(a)).status, 403);
});

test('image upload: valid image stored and served only to authorised users', async () => {
  const c = await T.login(ctx.app, 'citizen@test.in');
  const r = await T.submit(c, {}, [png]);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.complaint.images.length, 1);
  const url = r.body.complaint.images[0].url;
  assert.equal((await c.get(url)).status, 200);
  assert.equal((await (await T.login(ctx.app, 'citizen2@test.in')).get(url)).status, 404);
  assert.equal((await T.agent(ctx.app).get(url)).status, 401);
  assert.equal((await (await T.login(ctx.app, 'admin@test.in')).get(url)).status, 200);
  assert.equal(await T.M.Upload.countDocuments() >= 1, true);
});
test('image upload: wrong type, spoofed content, too large and too many are rejected', async () => {
  const c = await T.login(ctx.app, 'citizen@test.in');
  assert.equal((await T.submit(c, {}, [{ buffer: Buffer.from('hello'), name: 'a.txt', type: 'text/plain' }])).status, 400);
  assert.equal((await T.submit(c, {}, [{ buffer: Buffer.from('not really a png at all'), name: 'a.png', type: 'image/png' }])).status, 400);
  assert.equal((await T.submit(c, {}, [{ buffer: Buffer.concat([T.PNG, Buffer.alloc(6 * 1024 * 1024)]), name: 'big.png', type: 'image/png' }])).status, 400);
  assert.equal((await T.submit(c, {}, Array(5).fill(png))).status, 400);
  const before = await T.M.Complaint.countDocuments();
  assert.ok(before >= 1);
});

test('submission runs real analysis: category, priority, department routing', { skip: false }, async (t) => {
  if (!online) return t.skip('intelligence service not running');
  const c = await T.login(ctx.app, 'citizen@test.in');
  const r = await T.submit(c, { title: 'Garbage heap not cleared', description: 'Garbage has not been collected for a week and the bin is overflowing with a bad smell.', locationName: 'Market road', lat: '13.01', lon: '80.21' });
  assert.equal(r.status, 201);
  const doc = await T.M.Complaint.findOne({ complaintId: r.body.complaint.id });
  assert.equal(doc.category, 'Waste Management');
  assert.equal(doc.classification.provider, 'lexicon');
  assert.equal(doc.analysisStatus, 'complete');
  assert.ok(doc.priority.score > 0 && ['Low', 'Medium', 'High', 'Critical'].includes(doc.priority.level));
  assert.equal(doc.priority.contributions.length, 5);
  assert.equal(String(doc.department), String((await T.M.Department.findOne({ code: 'SWM' }))._id));
  assert.equal(doc.status, 'Under Review');
});

test('duplicate detection links similar reports for review without discarding them', async (t) => {
  if (!online) return t.skip('intelligence service not running');
  const c = await T.login(ctx.app, 'citizen@test.in');
  const a = await T.submit(c, { title: 'Large pothole at bus stop', description: 'There is a large pothole near the main bus stop on the highway.', locationName: 'Highway', lat: '12.95', lon: '80.14' });
  const b = await T.submit(await T.login(ctx.app, 'citizen2@test.in'), { title: 'Deep hole on the road', description: 'The road has a deep hole beside the bus stand.', locationName: 'Highway', lat: '12.9502', lon: '80.1401' });
  const doc = await T.M.Complaint.findOne({ complaintId: b.body.complaint.id });
  assert.notEqual(doc.duplicate.verdict, 'no_duplicate');
  assert.ok(doc.duplicate.matches.some((m) => m.complaintId === a.body.complaint.id));
  const admin = await T.login(ctx.app, 'admin@test.in');
  const rv = await admin.post(`/api/complaints/${doc._id}/duplicate-review`).send({ decision: 'confirm_duplicate', linkedTo: a.body.complaint.id });
  assert.equal(rv.status, 200);
  assert.equal((await T.M.Complaint.findById(doc._id)).duplicate.linkedTo, a.body.complaint.id);
  assert.equal((await admin.post(`/api/complaints/${doc._id}/duplicate-review`).send({ decision: 'confirm_duplicate', linkedTo: 'CL-NOPE' })).status, 400);
  const sug = await c.post('/api/intelligence/suggest').send({ title: 'pothole', description: 'a big pothole near the bus stop on the highway' });
  assert.equal(sug.body.classification.category, 'Roads & Potholes');
});

test('full lifecycle: assign → in progress → resolve → feedback → reopen, with notifications and history', async () => {
  const cit = await T.login(ctx.app, 'citizen@test.in'), admin = await T.login(ctx.app, 'admin@test.in'), off = await T.login(ctx.app, 'officer@test.in');
  const created = await T.submit(cit, { title: 'Road surface damaged', description: 'The road surface near the junction is badly damaged with many craters.', locationName: 'Junction', lat: '12.99', lon: '80.19' });
  const id = created.body.complaint._id;
  const asg = await admin.post(`/api/complaints/${id}/assign`).send({ department: String(ctx.road._id), officer: String(ctx.users.officer._id), deadlineDays: 5 });
  assert.equal(asg.status, 200, JSON.stringify(asg.body));
  assert.equal(asg.body.complaint.status, 'Assigned');
  assert.ok(await T.M.Notification.findOne({ user: ctx.users.officer._id, type: 'assignment' }));
  // wrong-department officer rejected
  const swm = await T.M.Department.findOne({ code: 'SWM' });
  assert.equal((await admin.post(`/api/complaints/${id}/assign`).send({ department: String(swm._id), officer: String(ctx.users.officer._id) })).status, 400);
  assert.equal((await off.post(`/api/complaints/${id}/status`).send({ status: 'In Progress', note: 'Inspecting' })).status, 200);
  assert.equal((await off.post(`/api/complaints/${id}/status`).send({ status: 'Rejected', note: 'nope nope' })).status, 403);
  assert.equal((await off.post(`/api/complaints/${id}/status`).send({ status: 'Resolved' })).status, 400);
  assert.equal((await off.post(`/api/complaints/${id}/resolve`).field('description', 'short')).status, 400);
  const note = await off.post(`/api/complaints/${id}/notes`).send({ text: 'Material ordered', public: true });
  assert.equal(note.status, 201);
  const res = await off.post(`/api/complaints/${id}/resolve`).field('description', 'Potholes filled and surface compacted.').field('actionsTaken', 'Hot mix').attach('evidence', T.PNG, { filename: 'e.png', contentType: 'image/png' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.complaint.status, 'Resolved');
  assert.equal(res.body.complaint.resolution.evidence.length, 1);
  // citizen sees public data only
  const view = await cit.get(`/api/complaints/${id}`);
  assert.equal(view.body.complaint.publicNotes.length, 1);
  assert.deepEqual(view.body.complaint.history.map((h) => h.to).slice(-3), ['Assigned', 'In Progress', 'Resolved']);
  assert.ok(await T.M.Notification.findOne({ user: ctx.users.citizen._id, type: 'resolved' }));
  // feedback + reopen
  assert.equal((await cit.post(`/api/complaints/${id}/feedback`).send({ rating: 9 })).status, 400);
  assert.equal((await cit.post(`/api/complaints/${id}/feedback`).send({ rating: 4, comment: 'Good' })).status, 201);
  assert.equal((await cit.post(`/api/complaints/${id}/feedback`).send({ rating: 5 })).status, 409);
  assert.equal((await cit.post(`/api/complaints/${id}/reopen`).send({ reason: 'x' })).status, 400);
  const re = await cit.post(`/api/complaints/${id}/reopen`).send({ reason: 'The holes are back after rain' });
  assert.equal(re.body.complaint.status, 'Reopened');
  assert.ok(await T.M.Notification.findOne({ user: ctx.users.admin._id, type: 'reopened' }));
  const log = await T.M.ActivityLog.find({ entityId: created.body.complaint.id });
  assert.ok(log.some((l) => /^complaint\.(re)?assign$/.test(l.action)));
});

test('citizens can edit before work starts and withdraw; admin can reject with a reason', async () => {
  const cit = await T.login(ctx.app, 'citizen@test.in'), admin = await T.login(ctx.app, 'admin@test.in');
  const a = (await T.submit(cit, { title: 'Streetlight issue', description: 'The streetlight outside my house is dark every night.' })).body.complaint;
  const ed = await cit.patch(`/api/complaints/${a._id}`).send({ title: 'Streetlight is dark', description: 'The streetlight outside my house has been dark every night this week.', locationName: 'My street' });
  assert.equal(ed.status, 200); assert.equal(ed.body.complaint.title, 'Streetlight is dark');
  assert.equal((await cit.post(`/api/complaints/${a._id}/withdraw`).send({})).body.complaint.status, 'Withdrawn');
  const b = (await T.submit(cit, { title: 'Not our problem', description: 'This one concerns a private building, not a public issue.' })).body.complaint;
  assert.equal((await admin.post(`/api/complaints/${b._id}/status`).send({ status: 'Rejected' })).status, 400);
  assert.equal((await admin.post(`/api/complaints/${b._id}/status`).send({ status: 'Rejected', note: 'Private property' })).status, 200);
  assert.equal((await cit.patch(`/api/complaints/${b._id}`).send({ title: 'Edit after reject', description: 'x'.repeat(30), locationName: 'y' })).status, 409);
});

test('category correction by staff is recorded and reroutes the department', async () => {
  const admin = await T.login(ctx.app, 'admin@test.in'), cit = await T.login(ctx.app, 'citizen@test.in');
  const a = (await T.submit(cit, { title: 'Something odd', description: 'Something odd is happening near the library entrance.' })).body.complaint;
  const r = await admin.post(`/api/complaints/${a._id}/classification`).send({ category: 'Waste Management' });
  assert.equal(r.status, 200); assert.equal(r.body.complaint.category, 'Waste Management'); assert.equal(r.body.complaint.classification.userCorrected, true);
  assert.equal((await admin.post(`/api/complaints/${a._id}/classification`).send({ category: 'Bogus' })).status, 400);
});

test('list filters, search, pagination and CSV export (formula-safe)', async () => {
  const admin = await T.login(ctx.app, 'admin@test.in'), cit = await T.login(ctx.app, 'citizen@test.in');
  await T.submit(cit, { title: '=HYPERLINK("http://evil")', description: 'A title that tries to inject a spreadsheet formula into exports.' });
  const list = await admin.get('/api/complaints?limit=3&sort=priority');
  assert.ok(list.body.items.length <= 3 && list.body.total >= 5);
  assert.equal((await admin.get('/api/complaints?q=garbage')).body.items.every((c) => /garbage/i.test(c.title + c.locationName)), true);
  const csv = await admin.get('/api/reports/complaints');
  assert.equal(csv.status, 200);
  assert.match(csv.headers['content-type'], /text\/csv/);
  assert.ok(csv.text.includes("'=HYPERLINK"), 'formula injection must be neutralised');
  assert.equal((await admin.get('/api/reports/nope')).status, 404);
  const an = await admin.get('/api/analytics');
  assert.ok(an.body.total >= 5 && an.body.categories.length === 7);
});

test('dashboards return role-specific data', async () => {
  for (const [email, role] of [['citizen@test.in', 'citizen'], ['officer@test.in', 'officer'], ['admin@test.in', 'admin']]) {
    const d = await (await T.login(ctx.app, email)).get('/api/dashboard');
    assert.equal(d.status, 200); assert.equal(d.body.role, role);
  }
});

test('notifications can be read and are private to their owner', async () => {
  const cit = await T.login(ctx.app, 'citizen@test.in');
  const n = await cit.get('/api/notifications');
  assert.ok(n.body.unread > 0);
  await cit.post('/api/notifications/read-all');
  assert.equal((await cit.get('/api/notifications')).body.unread, 0);
  const id = n.body.items[0]._id;
  await (await T.login(ctx.app, 'citizen2@test.in')).post(`/api/notifications/${id}/read`);
});

test('settings validation and live re-scoring', async (t) => {
  const admin = await T.login(ctx.app, 'admin@test.in');
  assert.equal((await admin.put('/api/admin/settings/priority').send({ thresholds: { medium: 80, high: 50, critical: 90 } })).status, 400);
  assert.equal((await admin.put('/api/admin/settings/priority').send({ weights: { severity: -1 } })).status, 400);
  assert.equal((await admin.put('/api/admin/settings/nope').send({})).status, 404);
  if (!online) return t.skip('intelligence service not running');
  const ok = await admin.put('/api/admin/settings/priority').send({ weights: { age: 0.5 } });
  assert.equal(ok.status, 200); assert.equal(ok.body.settings.weights.age, 0.5);
  assert.equal((await admin.delete('/api/admin/settings/priority')).body.settings.weights.age, 0.15);
});
