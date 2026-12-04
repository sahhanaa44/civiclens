const { test, before, after } = require('node:test');
const assert = require('node:assert');
const T = require('./helpers');
let ctx;
before(async () => { ctx = await T.setup(); });
after(T.teardown);

test('registration validates input and rejects duplicates', async () => {
  const a = T.agent(ctx.app);
  assert.equal((await a.post('/api/auth/register').send({ name: 'A', email: 'x', password: 'short' })).status, 400);
  assert.equal((await a.post('/api/auth/register').send({ name: 'Weak Pw', email: 'weak@test.in', password: 'onlyletters' })).status, 400);
  const ok = await a.post('/api/auth/register').send({ name: 'New Citizen', email: 'New@Test.in', password: 'Goodpass1' });
  assert.equal(ok.status, 201); assert.equal(ok.body.user.role, 'citizen');
  assert.equal((await a.get('/api/auth/me')).body.user.email, 'new@test.in');
  assert.equal((await T.agent(ctx.app).post('/api/auth/register').send({ name: 'Dup', email: 'new@test.in', password: 'Goodpass1' })).status, 409);
});

test('password hashes are stored, never plain text', async () => {
  const u = await T.M.User.findOne({ email: 'new@test.in' }).select('+passwordHash');
  assert.ok(u.passwordHash.startsWith('$2'));
  assert.notEqual(u.passwordHash, 'Goodpass1');
});

test('login: wrong password rejected, correct accepted, session protects routes', async () => {
  const a = T.agent(ctx.app);
  assert.equal((await a.get('/api/auth/me')).body.user, null);
  assert.equal((await a.post('/api/auth/login').send({ email: 'citizen@test.in', password: 'wrong' })).status, 401);
  assert.equal((await a.post('/api/auth/login').send({ email: 'citizen@test.in', password: T.PW })).status, 200);
  assert.equal((await a.get('/api/auth/me')).body.user.email, 'citizen@test.in');
  await a.post('/api/auth/logout');
  assert.equal((await a.get('/api/auth/me')).body.user, null);
});

test('officer accounts need administrator approval', async () => {
  const dep = await T.M.Department.findOne({ code: 'SWM' });
  const a = T.agent(ctx.app);
  const r = await a.post('/api/auth/register').send({ name: 'Pending Officer', email: 'pend@test.in', password: 'Goodpass1', role: 'officer', department: String(dep._id) });
  assert.equal(r.status, 201); assert.equal(r.body.pending, true);
  assert.equal((await a.post('/api/auth/login').send({ email: 'pend@test.in', password: 'Goodpass1' })).status, 403);
  const admin = await T.login(ctx.app, 'admin@test.in');
  const u = await T.M.User.findOne({ email: 'pend@test.in' });
  assert.equal((await admin.patch(`/api/admin/users/${u._id}`).send({ status: 'active' })).status, 200);
  assert.equal((await a.post('/api/auth/login').send({ email: 'pend@test.in', password: 'Goodpass1' })).status, 200);
  assert.ok(await T.M.Notification.findOne({ user: u._id, type: 'account' }));
});

test('inactive accounts cannot sign in; admin cannot deactivate self', async () => {
  const admin = await T.login(ctx.app, 'admin@test.in');
  const c2 = await T.M.User.findOne({ email: 'citizen2@test.in' });
  await admin.patch(`/api/admin/users/${c2._id}`).send({ status: 'inactive' });
  assert.equal((await T.agent(ctx.app).post('/api/auth/login').send({ email: 'citizen2@test.in', password: T.PW })).status, 403);
  await admin.patch(`/api/admin/users/${c2._id}`).send({ status: 'active' });
  assert.equal((await admin.patch(`/api/admin/users/${ctx.users.admin._id}`).send({ status: 'inactive' })).status, 400);
});

test('state-changing API calls require the CSRF header', async () => {
  const r = await T.request(ctx.app).post('/api/auth/login').send({ email: 'citizen@test.in', password: T.PW });
  assert.equal(r.status, 403);
});

test('portal mismatch is rejected and the demo entry signs in without a password', async () => {
  const r = await T.agent(ctx.app).post('/api/auth/login').send({ email: 'citizen@test.in', password: T.PW, portal: 'admin' });
  assert.equal(r.status, 403);
  const ok = await T.agent(ctx.app).post('/api/auth/login').send({ email: 'citizen@test.in', password: T.PW, portal: 'citizen' });
  assert.equal(ok.status, 200);
  assert.equal((await T.agent(ctx.app).post('/api/auth/demo').send({ role: 'admin' })).status, 503);   // no sample accounts in the test database
  await T.M.User.create({ name: 'Tour Admin', email: 'tour@test.in', role: 'admin', seeded: true, demoRole: 'admin' });
  const d = await T.agent(ctx.app).post('/api/auth/demo').send({ role: 'admin' });
  assert.equal(d.status, 200); assert.equal(d.body.user.demo, true);
  assert.equal((await T.M.User.findOne({ email: 'tour@test.in' }).select('+passwordHash')).passwordHash, undefined);
});
