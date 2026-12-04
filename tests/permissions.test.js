const { test, before, after } = require('node:test');
const assert = require('node:assert');
const T = require('./helpers');
let ctx, cid;
before(async () => {
  ctx = await T.setup();
  const dep = ctx.road;
  const c = await T.M.Complaint.create({ complaintId: 'CL-T-1', citizen: ctx.users.citizen._id, title: 'Private complaint', description: 'A description that is long enough.', category: 'Roads & Potholes', locationName: 'Somewhere', lat: 13, lon: 80.2, department: dep._id, status: 'Under Review' });
  cid = c._id;
});
after(T.teardown);

test('unauthenticated users get 401 on protected endpoints', async () => {
  const a = T.agent(ctx.app);
  for (const p of ['/api/complaints', '/api/dashboard', '/api/notifications', '/api/analytics', '/api/admin/users']) assert.equal((await a.get(p)).status, 401, p);
});
test('citizens cannot reach administrative or officer endpoints', async () => {
  const a = await T.login(ctx.app, 'citizen@test.in');
  for (const p of ['/api/admin/users', '/api/admin/settings', '/api/analytics', '/api/admin/activity', '/api/reports/complaints', '/api/intelligence/status', '/api/intelligence/hotspots']) assert.equal((await a.get(p)).status, 403, p);
  assert.equal((await a.post(`/api/complaints/${cid}/assign`).send({ department: String(ctx.road._id) })).status, 403);
  assert.equal((await a.post(`/api/complaints/${cid}/status`).send({ status: 'In Progress' })).status, 403);
});
test('citizens only see their own complaints', async () => {
  const other = await T.login(ctx.app, 'citizen2@test.in');
  assert.equal((await other.get(`/api/complaints/${cid}`)).status, 404);
  assert.equal((await other.get('/api/complaints')).body.total, 0);
  const owner = await T.login(ctx.app, 'citizen@test.in');
  const d = await owner.get(`/api/complaints/${cid}`);
  assert.equal(d.status, 200);
  assert.equal(d.body.complaint.priority, undefined, 'citizens must not receive internal scoring');
  assert.equal(d.body.complaint.duplicate, undefined);
});
test('officers cannot see complaints outside their department or use admin actions', async () => {
  const o = await T.login(ctx.app, 'officer@test.in');
  await T.M.Complaint.updateOne({ _id: cid }, { department: (await T.M.Department.findOne({ code: 'SWM' }))._id, assignedOfficer: null });
  assert.equal((await o.get(`/api/complaints/${cid}`)).status, 404);
  assert.equal((await o.get('/api/complaints')).body.total, 0);
  assert.equal((await o.get('/api/admin/users')).status, 403);
  assert.equal((await o.post(`/api/complaints/${cid}/assign`).send({ department: String(ctx.road._id) })).status, 403);
});
test('officers cannot update complaints assigned to someone else', async () => {
  await T.M.Complaint.updateOne({ _id: cid }, { department: ctx.road._id, assignedOfficer: ctx.users.admin._id, status: 'Assigned' });
  const o = await T.login(ctx.app, 'officer@test.in');
  assert.equal((await o.get(`/api/complaints/${cid}`)).status, 200);   // department visibility
  assert.ok([403, 404].includes((await o.post(`/api/complaints/${cid}/status`).send({ status: 'In Progress' })).status));
});
test('only administrators can change settings and users', async () => {
  const o = await T.login(ctx.app, 'officer@test.in');
  assert.equal((await o.put('/api/admin/settings/priority').send({ weights: { severity: 0.5 } })).status, 403);
  assert.equal((await o.post('/api/admin/users').send({ name: 'x', email: 'x@y.in', password: 'Abcdefg1', role: 'admin' })).status, 403);
});
