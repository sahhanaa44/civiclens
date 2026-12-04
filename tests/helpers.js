process.env.NODE_ENV = 'test';
process.env.ENABLE_SCHEDULER = 'false';
process.env.UPLOAD_DIR = require('path').join(require('os').tmpdir(), 'civiclens-test-uploads');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const request = require('supertest');
const config = require('../server/config');
const M = require('../server/models');
const intel = require('../server/services/intelligence');

const TEST_URI = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/civiclens_test';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const PW = 'Passw0rd!x';

async function setup() {
  await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(M).map((m) => m.init().catch(() => {})));
  const { createApp } = require('../server/app');
  const app = createApp();
  const hash = await bcrypt.hash(PW, 4);
  const road = await M.Department.create({ name: 'Roads & Transport', code: 'RDT', categories: ['Roads & Potholes'], slaDays: 7 });
  await M.Department.create({ name: 'Solid Waste Management', code: 'SWM', categories: ['Waste Management'], slaDays: 3 });
  await M.Department.create({ name: 'General Administration', code: 'GAD', categories: ['Other Civic Issues'], slaDays: 7 });
  const users = {
    admin: await M.User.create({ name: 'Admin One', email: 'admin@test.in', passwordHash: hash, role: 'admin' }),
    officer: await M.User.create({ name: 'Officer One', email: 'officer@test.in', passwordHash: hash, role: 'officer', department: road._id }),
    citizen: await M.User.create({ name: 'Citizen One', email: 'citizen@test.in', passwordHash: hash, role: 'citizen' }),
    citizen2: await M.User.create({ name: 'Citizen Two', email: 'citizen2@test.in', passwordHash: hash, role: 'citizen' }),
  };
  return { app, users, road };
}
const agent = (app) => { const a = request.agent(app); const orig = a; ['post', 'put', 'patch', 'delete', 'get'].forEach((m) => { const f = a[m].bind(a); a[m] = (...args) => f(...args).set('X-Requested-With', 'CivicLens'); }); return a; };
async function login(app, email) { const a = agent(app); const r = await a.post('/api/auth/login').send({ email, password: PW }); if (r.status !== 200) throw new Error('login failed for ' + email + ': ' + JSON.stringify(r.body)); return a; }
async function teardown() { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); require('fs').rmSync(config.uploads.dir, { recursive: true, force: true }); }
const intelOnline = async () => (await intel.health()).online;
const submit = (a, over = {}, files = []) => {
  let r = a.post('/api/complaints');
  const fields = { title: 'Deep pothole near bus stop', description: 'There is a large pothole near the main bus stop that is dangerous for two wheelers.', locationName: 'GST Road, Pallavaram', lat: '12.968', lon: '80.149', ...over };
  Object.entries(fields).forEach(([k, v]) => { r = r.field(k, v); });
  files.forEach((f) => { r = r.attach('images', f.buffer, { filename: f.name, contentType: f.type }); });
  return r;
};
module.exports = { setup, teardown, agent, login, submit, intelOnline, PNG, PW, config, M, intel, request };
