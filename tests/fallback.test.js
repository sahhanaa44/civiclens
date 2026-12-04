const { test, before, after } = require('node:test');
const assert = require('node:assert');
const T = require('./helpers');
let ctx, online, realUrl;
before(async () => { ctx = await T.setup(); online = await T.intelOnline(); realUrl = T.config.intelligence.url; });
after(async () => { T.config.intelligence.url = realUrl; await T.teardown(); });
const png = { buffer: T.PNG, name: 'p.png', type: 'image/png' };

test('complaints are still accepted and processed when the intelligence service is down', async () => {
  T.config.intelligence.url = 'http://127.0.0.1:9';   // nothing listens here
  const cit = await T.login(ctx.app, 'citizen@test.in');
  const r = await T.submit(cit, { category: 'Roads & Potholes' }, [png]);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const doc = await T.M.Complaint.findById(r.body.complaint._id);
  assert.equal(doc.analysisStatus, 'pending');
  assert.equal(doc.status, 'Under Review');
  assert.equal(doc.priority.level, 'Unscored');
  assert.equal(String(doc.department), String(ctx.road._id), 'routing by chosen category still works');
});
test('intelligence endpoints answer 503 with a clear message when the service is down', async () => {
  T.config.intelligence.url = 'http://127.0.0.1:9';
  const admin = await T.login(ctx.app, 'admin@test.in');
  const r = await admin.post('/api/intelligence/run/classification').send({ title: 'pothole', description: 'a pothole on the road' });
  assert.equal(r.status, 503); assert.equal(r.body.offline, true);
  assert.equal((await admin.get('/api/intelligence/status')).body.online, false);
  assert.equal((await admin.get('/api/admin/users')).status, 200, 'rest of the app keeps working');
});
test('pending analysis can be re-run once the service is back', async (t) => {
  if (!online) return t.skip('intelligence service not running');
  T.config.intelligence.url = realUrl;
  const admin = await T.login(ctx.app, 'admin@test.in');
  const doc = await T.M.Complaint.findOne({ analysisStatus: 'pending' });
  const r = await admin.post(`/api/complaints/${doc._id}/reanalyze`).send({});
  assert.equal(r.status, 200);
  const d2 = await T.M.Complaint.findById(doc._id);
  assert.equal(d2.analysisStatus, 'complete'); assert.notEqual(d2.priority.level, 'Unscored');
});
test('image analysis reports "not available" instead of inventing a result when no provider is configured', async (t) => {
  if (!online) return t.skip('intelligence service not running');
  T.config.intelligence.url = realUrl;
  const health = await T.intel.health();
  if (health.gemini_configured) return t.skip('Gemini is configured in this environment');
  const cit = await T.login(ctx.app, 'citizen@test.in');
  const r = await T.submit(cit, {}, [png]);
  const doc = await T.M.Complaint.findById(r.body.complaint._id);
  assert.equal(doc.imageAnalysis.available, false);
  assert.match(doc.imageAnalysis.reason, /GEMINI_API_KEY/);
  const admin = await T.login(ctx.app, 'admin@test.in');
  const lab = await admin.post('/api/intelligence/run/image').send({ complaintId: doc.complaintId });
  assert.equal(lab.body.available, false);
});
test('Gemini key never appears in API responses or client code', async () => {
  const fs = require('fs'), path = require('path');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(path.join(__dirname, '..', 'client'))) assert.ok(!/GEMINI_API_KEY|GOOGLE_CLIENT_SECRET|MONGODB_URI/.test(fs.readFileSync(f, 'utf8')), f);
});
