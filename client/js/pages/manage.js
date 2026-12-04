import { api, qs } from '../api.js';
import { html, raw, mount, $, $$, icon, badge, ago, fmtDate, fmtDateTime, empty, skeleton, toast, modal, confirmBox, text, CATEGORIES } from '../ui.js';

export async function usersPage(el, { ctx }) {
  const deps = (await api.get('/departments')).items;
  const f = { role: '', status: '', q: '' };
  mount(el, html`<div class="top"><div><h1>People</h1><p class="sub">Manage citizens, officers and administrators</p></div><button class="btn" id="add">${icon('plus')} Add account</button></div>
    <div class="filters"><input class="input" id="q" placeholder="Search name or email"><select id="role"><option value="">All roles</option><option value="citizen">Citizens</option><option value="officer">Officers</option><option value="admin">Administrators</option></select>
    <select id="status"><option value="">Any status</option><option value="active">Active</option><option value="pending">Pending approval</option><option value="inactive">Inactive</option><option value="rejected">Rejected</option></select></div><div class="card" id="list"></div>`);
  const load = async () => {
    const d = await api.get('/admin/users' + qs(f));
    $('#list').innerHTML = d.items.length ? html`<div class="tbl-wrap"><table><thead><tr><th>Name</th><th>Role</th><th>Department</th><th>Status</th><th>Open cases</th><th>Last sign-in</th><th></th></tr></thead><tbody>
      ${d.items.map((u) => html`<tr><td><div class="t">${u.name}</div><div class="s">${u.email}</div></td><td style="text-transform:capitalize">${u.role}</td><td class="small">${u.department ? u.department.name : '—'}</td>
      <td>${badge(u.status === 'active' ? 'Low' : u.status === 'pending' ? 'Medium' : 'High', '') && html`<span class="badge b-${u.status === 'active' ? 'Low' : u.status === 'pending' ? 'Medium' : 'High'}">${u.status}</span>`}</td><td>${u.role === 'officer' ? u.openAssigned : '—'}</td><td class="small muted">${u.lastLoginAt ? ago(u.lastLoginAt) : 'Never'}</td>
      <td class="right nowrap">${u.status === 'pending' ? html`<button class="btn sm" data-a="approve" data-id="${u.id}">Approve</button> <button class="btn danger sm" data-a="reject" data-id="${u.id}">Reject</button>` : u.status === 'active' ? html`<button class="btn sec sm" data-a="deactivate" data-id="${u.id}" ${u.id === ctx.user.id ? 'disabled' : ''}>Deactivate</button>` : html`<button class="btn sec sm" data-a="activate" data-id="${u.id}">Activate</button>`}</td></tr>`)}</tbody></table></div>`.__raw : empty('No accounts match', 'Try different filters.', 'users').__raw;
  };
  let t; $('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value; load(); }, 300); };
  ['role', 'status'].forEach((k) => ($('#' + k).onchange = (e) => { f[k] = e.target.value; load(); }));
  $('#list').onclick = async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const map = { approve: 'active', activate: 'active', reject: 'rejected', deactivate: 'inactive' };
    try { await api.patch('/admin/users/' + b.dataset.id, { status: map[b.dataset.a] }); toast('Account updated'); load(); } catch (err) { toast(err.message, 'err'); }
  };
  $('#add').onclick = () => {
    const m = modal('Add account', html`<div class="field"><label>Role</label><select id="mr"><option value="officer">Municipal officer</option><option value="admin">Administrator</option><option value="citizen">Citizen</option></select></div><div class="field"><label>Full name</label><input class="input" id="mn"></div><div class="field"><label>Email</label><input class="input" id="me" type="email"></div>
      <div class="field" id="mdw"><label>Department</label><select id="md">${deps.map((d) => html`<option value="${d.id}">${d.name}</option>`)}</select></div><div class="field"><label>Temporary password</label><input class="input" id="mp" type="text" placeholder="At least 8 characters, letter and number"></div><div class="row" style="justify-content:flex-end"><button class="btn" id="ms">Create</button></div>`);
    $('#mr', m.el).onchange = (e) => ($('#mdw', m.el).style.display = e.target.value === 'officer' ? '' : 'none');
    $('#ms', m.el).onclick = async () => { try { await api.post('/admin/users', { role: $('#mr', m.el).value, name: $('#mn', m.el).value, email: $('#me', m.el).value, password: $('#mp', m.el).value, department: $('#md', m.el).value }); m.close(); toast('Account created'); load(); } catch (err) { toast(err.message, 'err'); } };
  };
  await load();
}

export async function reportsPage(el) {
  const deps = (await api.get('/departments')).items;
  const f = { from: '', to: '', category: '', department: '', status: '' };
  mount(el, html`<div class="top"><div><h1>Reports</h1><p class="sub">Download data as CSV for the selected filters</p></div></div>
    <div class="card"><div class="grid g3"><div class="field"><label>From</label><input class="input" type="date" id="from"></div><div class="field"><label>To</label><input class="input" type="date" id="to"></div>
    <div class="field"><label>Category</label><select id="category"><option value="">All</option>${CATEGORIES.map((c) => html`<option>${c}</option>`)}</select></div><div class="field"><label>Department</label><select id="department"><option value="">All</option>${deps.map((d) => html`<option value="${d.id}">${d.name}</option>`)}</select></div>
    <div class="field"><label>Status</label><select id="status"><option value="">All</option>${['Under Review', 'Assigned', 'In Progress', 'Resolved', 'Rejected', 'Reopened'].map((c) => html`<option>${c}</option>`)}</select></div></div></div>
    <div class="grid g3" style="margin-top:16px">${[['complaints', 'Complaint register', 'Every complaint with status, priority, risk, department, officer and dates.'], ['departments', 'Department performance', 'Open and resolved counts with average resolution time.'], ['summary', 'Summary metrics', 'Totals, resolution rate and distributions.']].map(([k, t, d]) => html`<div class="card"><h3>${t}</h3><p class="muted small" style="margin-bottom:14px">${d}</p><button class="btn sec" data-r="${k}">${icon('download')} Download CSV</button></div>`)}</div>`);
  ['from', 'to', 'category', 'department', 'status'].forEach((k) => ($('#' + k).onchange = (e) => (f[k] = e.target.value)));
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-r]'); if (!b) return; b.disabled = true;
    try {
      const res = await fetch('/api/reports/' + b.dataset.r + qs(f), { credentials: 'same-origin', headers: { 'X-Requested-With': 'CivicLens' } });
      if (!res.ok) throw new Error((await res.json()).error || 'Export failed');
      const blob = await res.blob(), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = (res.headers.get('content-disposition') || '').match(/filename="(.+)"/)?.[1] || 'report.csv'; a.click(); URL.revokeObjectURL(a.href); toast('Report downloaded');
    } catch (err) { toast(err.message, 'err'); } b.disabled = false;
  });
}

export async function activityPage(el) {
  mount(el, skeleton());
  const d = await api.get('/admin/activity?limit=120');
  mount(el, html`<div class="top"><div><h1>Audit log</h1><p class="sub">Administrative and workflow actions, newest first</p></div></div><div class="card">${d.items.length ? html`<div class="tbl-wrap"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Details</th></tr></thead><tbody>${d.items.map((a) => html`<tr><td class="small muted nowrap">${fmtDateTime(a.createdAt)}</td><td class="small">${a.actorName || 'System'} <span class="muted">${a.actorRole || ''}</span></td><td><span class="chip">${a.action}</span></td><td class="small mono">${a.entityId || ''}</td><td class="small muted">${a.details || ''}</td></tr>`)}</tbody></table></div>` : empty('No activity yet', 'Actions will be recorded here.', 'shield')}</div>`);
}

const LABEL = { severity: 'Severity', location_density: 'Location density', recurrence: 'Recurrence', age: 'Complaint age', public_impact: 'Public impact', priority: 'Priority score', deadline_pressure: 'Deadline pressure', workload: 'Department workload', similar_reports: 'Similar reports', historical_delay: 'Historical delay' };
export async function settingsPage(el, { ctx }) {
  const load = async () => {
    const { settings: s } = await api.get('/admin/settings');
    const deps = (await api.get('/departments')).items;
    setTimeout(() => sampleData(el, s), 0);
    const slider = (grp, k, v) => html`<div class="field"><label>${LABEL[k] || k}: <b id="${grp}-${k}-v">${v}</b></label><input type="range" data-g="${grp}" data-k="${k}" min="0" max="1" step="0.05" value="${v}"></div>`;
    mount(el, html`<div class="top"><div><h1>Settings</h1><p class="sub">Every weight and threshold used by the algorithms is configurable here</p></div></div>
    <div class="card" id="sdcard" style="margin-bottom:16px"></div>
    <div class="grid g2"><div class="card"><div class="card-h"><h3>Priority weights</h3><button class="btn ghost sm" data-reset="priority">Reset</button></div><p class="small muted" style="margin-bottom:12px">Weights are normalised so they always sum to 1. Saving re-scores every complaint.</p>${Object.entries(s.priority.weights).map(([k, v]) => slider('pw', k, v))}
      <div class="grid g3">${['medium', 'high', 'critical'].map((k) => html`<div class="field"><label>${k} ≥</label><input class="input" type="number" min="1" max="100" data-g="pt" data-k="${k}" value="${s.priority.thresholds[k]}"></div>`)}</div><button class="btn" data-save="priority">Save priority settings</button></div>
    <div class="card"><div class="card-h"><h3>Risk weights</h3><button class="btn ghost sm" data-reset="risk">Reset</button></div>${Object.entries(s.risk.weights).map(([k, v]) => slider('rw', k, v))}
      <div class="grid g3">${['moderate', 'high', 'critical'].map((k) => html`<div class="field"><label>${k} ≥</label><input class="input" type="number" step="0.05" min="0.05" max="1" data-g="rt" data-k="${k}" value="${s.risk.thresholds[k]}"></div>`)}</div><button class="btn" data-save="risk">Save risk settings</button></div>
    <div class="card"><div class="card-h"><h3>Duplicate detection</h3><button class="btn ghost sm" data-reset="duplicate">Reset</button></div><div class="grid g2"><div class="field"><label>Duplicate ≥ (cosine)</label><input class="input" type="number" step="0.05" id="d1" value="${s.duplicate.threshold_duplicate}"></div><div class="field"><label>Potential duplicate ≥</label><input class="input" type="number" step="0.05" id="d2" value="${s.duplicate.threshold_potential}"></div><div class="field"><label>Geographic radius (m)</label><input class="input" type="number" id="d3" value="${s.duplicate.geo_radius_m}"></div></div><button class="btn" data-save="duplicate">Save</button></div>
    <div class="card"><div class="card-h"><h3>Hotspot defaults (DBSCAN)</h3><button class="btn ghost sm" data-reset="hotspots">Reset</button></div><div class="grid g2"><div class="field"><label>Radius ε (m)</label><input class="input" type="number" id="h1" value="${s.hotspots.eps_m}"></div><div class="field"><label>Minimum points</label><input class="input" type="number" id="h2" value="${s.hotspots.min_samples}"></div></div><button class="btn" data-save="hotspots">Save</button></div>
    <div class="card" style="grid-column:1/-1"><h3>Department resolution targets</h3><div class="tbl-wrap"><table><thead><tr><th>Department</th><th>Target (days)</th><th></th></tr></thead><tbody>${deps.map((d) => html`<tr><td class="t">${d.name}</td><td style="width:140px"><input class="input" type="number" min="1" max="90" value="${d.slaDays}" data-sla="${d.id}"></td><td><button class="btn sec sm" data-sla-save="${d.id}">Save</button></td></tr>`)}</tbody></table></div></div></div>`);
    $$('input[type=range]').forEach((r) => (r.oninput = () => ($(`#${r.dataset.g}-${r.dataset.k}-v`).textContent = r.value)));
  };
  const collect = (g) => Object.fromEntries($$(`[data-g="${g}"]`).map((n) => [n.dataset.k, +n.value]));
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    try {
      if (b.dataset.save) {
        const k = b.dataset.save; let body;
        if (k === 'priority') body = { weights: collect('pw'), thresholds: collect('pt') };
        if (k === 'risk') body = { weights: collect('rw'), thresholds: collect('rt') };
        if (k === 'duplicate') body = { threshold_duplicate: +$('#d1').value, threshold_potential: +$('#d2').value, geo_radius_m: +$('#d3').value };
        if (k === 'hotspots') body = { eps_m: +$('#h1').value, min_samples: +$('#h2').value };
        b.disabled = true; await api.put('/admin/settings/' + k, body); toast('Settings saved' + (k === 'priority' || k === 'risk' ? ' and complaints re-scored' : '')); b.disabled = false;
      } else if (b.dataset.reset) {
        if (await confirmBox('Reset to defaults?', 'The documented default values will be restored.', 'Reset')) { await api.del('/admin/settings/' + b.dataset.reset); toast('Defaults restored'); load(); }
      } else if (b.dataset.slaSave) {
        const v = $(`[data-sla="${b.dataset.slaSave}"]`).value; await api.patch('/admin/departments/' + b.dataset.slaSave, { slaDays: +v }); toast('Target updated');
      }
    } catch (err) { toast(err.message, 'err'); b.disabled = false; }
  });
  await load();
}

// Sample data controls: load / reload / remove the pre-built workspace, and the auto-assignment switch.
async function sampleData(el, s) {
  const box = el.querySelector('#sdcard'); if (!box) return;
  let timer;
  const draw = async () => {
    if (!document.body.contains(box)) return clearTimeout(timer);
    const d = await api.get('/admin/sample-data').catch(() => null); if (!d) return;
    const j = d.job, running = j.running;
    mount(box, html`<div class="card-h"><h3>Sample data and routing</h3></div>
      <div class="grid g2"><div><p class="small muted" style="margin-bottom:10px">${d.complaints ? html`The workspace currently holds <b>${d.complaints}</b> sample complaints and <b>${d.users}</b> sample accounts, plus <b>${d.realComplaints}</b> real complaint${d.realComplaints === 1 ? '' : 's'}. Sample and real records never mix: real citizens and officers only ever see real records.` : 'No sample data is loaded. Load it to fill the dashboards, map and officer queues with realistic, fully analysed reports.'}</p>
        <div class="row"><button class="btn" id="sdLoad" ${running ? 'disabled' : ''}>${d.complaints ? 'Reload sample data' : 'Load sample data'}</button>${d.complaints ? html`<button class="btn sec" id="sdRemove" ${running ? 'disabled' : ''}>Remove sample data</button>` : ''}</div>
        ${running ? html`<div class="alert info" style="margin-top:12px"><span class="spin" style="display:inline-block;vertical-align:-2px"></span> ${j.message}</div>` : j.phase === 'error' ? html`<div class="alert err" style="margin-top:12px">${j.message}</div>` : j.phase === 'done' ? html`<div class="alert ok" style="margin-top:12px">Done. Open the Overview to see it.</div>` : ''}</div>
      <div><label class="row" style="gap:10px;cursor:pointer"><input type="checkbox" id="autoAssign" ${s.general.autoAssign !== false ? 'checked' : ''} style="width:auto"><span><b>Assign automatically</b><span class="small muted" style="display:block">New complaints are scored, routed to the right department and given to the least-loaded officer, with a tighter deadline for high priority. You can always reassign.</span></span></label></div></div>`);
    const run = async (a) => { try { await api.post('/admin/sample-data/' + a); toast('Started'); } catch (e) { toast(e.message, 'err'); } draw(); };
    const l = box.querySelector('#sdLoad'), r = box.querySelector('#sdRemove');
    if (l) l.onclick = () => run(d.complaints ? 'reload' : 'load');
    if (r) r.onclick = () => { if (confirm('Remove all sample complaints and sample accounts? Real data is not affected.')) run('remove'); };
    box.querySelector('#autoAssign').onchange = async (e) => { try { await api.put('/admin/settings/general', { autoAssign: e.target.checked }); s.general.autoAssign = e.target.checked; toast('Saved'); } catch (er) { toast(er.message, 'err'); e.target.checked = !e.target.checked; } };
    if (running) timer = setTimeout(draw, 2500);
  };
  draw();
}
