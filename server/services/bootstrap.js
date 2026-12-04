// First-boot setup: departments, the real administrator account (from env), and the pre-loaded sample workspace.
const bcrypt = require('bcryptjs');
const config = require('../config');
const { User, Setting } = require('../models');
const sample = require('./sampleData');
const intel = require('./intelligence');

const state = { running: false, phase: 'idle', message: '', startedAt: null, finishedAt: null, error: null, result: null };
const status = () => ({ ...state });

async function ensureAdmin() {
  if (await User.exists({ role: 'admin', seeded: { $ne: true } })) return;
  const password = config.admin.password;
  if (!password) { console.warn('No real administrator exists and ADMIN_PASSWORD is not set. Set ADMIN_EMAIL and ADMIN_PASSWORD, then restart.'); return; }
  await User.create({ name: config.admin.name, email: config.admin.email, role: 'admin', passwordHash: await bcrypt.hash(password, 12) });
  console.log(`Administrator account created: ${config.admin.email}`);
}

async function waitForIntelligence(ms = 90000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if ((await intel.health()).online) return true; await new Promise((r) => setTimeout(r, 2000)); }
  return false;
}

// Runs in the background; progress is exposed through status() so the admin screen can show it.
async function runSample(kind) {
  if (state.running) return false;
  Object.assign(state, { running: true, phase: 'starting', message: kind === 'remove' ? 'Removing sample data...' : 'Preparing...', startedAt: new Date(), finishedAt: null, error: null, result: null });
  (async () => {
    try {
      if (kind === 'remove') { state.result = await sample.removeSample(); await Setting.updateOne({ key: 'sampleData' }, { key: 'sampleData', value: { state: 'removed' } }, { upsert: true }); }
      else {
        state.phase = 'waiting'; state.message = 'Waiting for the analysis engine...';
        await waitForIntelligence();
        state.phase = 'seeding'; state.message = 'Creating complaints and running duplicate detection, hotspot and priority analysis. This takes about a minute...';
        state.result = await sample.seed({ quiet: true });
        await Setting.updateOne({ key: 'sampleData' }, { key: 'sampleData', value: { state: 'loaded' } }, { upsert: true });
      }
      state.phase = 'done'; state.message = 'Done.';
    } catch (e) { console.error('Sample data job failed:', e); state.phase = 'error'; state.error = e.message; state.message = 'Something went wrong: ' + e.message; }
    finally { state.running = false; state.finishedAt = new Date(); }
  })();
  return true;
}

async function bootstrap() {
  await sample.ensureDepartments();
  await ensureAdmin();
  const flag = await Setting.findOne({ key: 'sampleData' }).lean();
  if (config.autoSeed && !flag && !config.isTest) { console.log('First start: loading the pre-built sample workspace in the background...'); runSample('load'); }
}
module.exports = { bootstrap, runSample, status };
