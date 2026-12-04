import { api } from '../api.js';
import { html, raw, mount, $, $$, icon, toast } from '../ui.js';

const PORTALS = {
  citizen: { label: 'Citizen', title: 'Welcome back', sub: 'Sign in to report problems and follow their progress.', hint: '' },
  officer: { label: 'Officer', title: 'Officer sign in', sub: 'See your priority queue and update citizens as you resolve issues.', hint: 'Officer accounts are approved by an administrator before first sign-in.' },
  admin: { label: 'Administrator', title: 'Administrator sign in', sub: 'Manage hotspots, duplicates, assignments and analytics.', hint: '' },
};

function art() {
  return html`<div class="art"><svg class="bg" viewBox="0 0 500 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g stroke="rgba(255,255,255,.12)" stroke-width="9" fill="none" stroke-linecap="round"><path d="M-20 160C120 200 220 120 520 190M-20 420C160 380 330 470 520 400M120 -20C150 200 90 480 140 720M380 -20C350 220 420 480 380 720"/></g>
    ${[[130, 250, 70], [360, 420, 90], [210, 560, 55]].map(([x, y, r]) => raw(`<circle cx="${x}" cy="${y}" r="${r}" fill="#e0b15a" fill-opacity=".12" stroke="#e0b15a" stroke-opacity=".6" stroke-dasharray="4 6"/>`))}</svg>
    <a class="brand" href="#/" style="padding:0"><span class="logo">${icon('pin')}</span>CivicLens</a>
    <div><h2>Fix the city, one report at a time.</h2><p>Duplicate detection, hotspot discovery and explainable priority scoring, working quietly behind every complaint.</p></div>
    <div class="small" style="opacity:.6">Civic issue intelligence</div></div>`;
}

export function loginPage(el, ctx, query) {
  let portal = ['citizen', 'officer', 'admin'].includes(query.as) ? query.as : 'citizen';
  const render = () => {
    const P = PORTALS[portal];
    mount(el, html`<div class="auth">${art()}<div class="formside"><div class="box">
      <h1>${P.title}</h1><p class="muted">${P.sub}</p>
      <div class="portal" role="tablist">${Object.entries(PORTALS).map(([k, v]) => html`<button type="button" role="tab" data-p="${k}" class="${k === portal ? 'on' : ''}">${v.label}</button>`)}</div>
      ${P.hint ? html`<div class="hint">${P.hint}</div>` : ''}
      <form id="f" class="stack" style="gap:14px" novalidate><div id="err"></div>
        <div class="field"><label for="email">Email</label><input id="email" type="email" autocomplete="username" required></div>
        <div class="field"><label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required></div>
        <button class="btn" style="width:100%;padding:13px">Sign in</button></form>
      <p class="small muted" style="margin-top:18px;text-align:center">${portal === 'citizen' ? html`New here? <a href="#/register">Create a citizen account</a>` : portal === 'officer' ? html`No account yet? <a href="#/register?as=officer">Request officer access</a>` : html`Administrator accounts are created by the system owner.`}</p>
      <p class="small" style="margin-top:8px;text-align:center"><a href="#/">&larr; Back to home</a></p></div></div></div>`);
    $$('.portal button', el).forEach((b) => { b.onclick = () => { portal = b.dataset.p; render(); }; });
    $('#f', el).onsubmit = async (e) => {
      e.preventDefault(); const btn = e.target.querySelector('button.btn'); btn.disabled = true;
      try { await api.post('/auth/login', { email: $('#email', el).value, password: $('#pw', el).value, portal }); await ctx.refreshUser(); ctx.navigate('/app'); }
      catch (err) { btn.disabled = false; mount($('#err', el), html`<div class="alert err">${err.message}</div>`); }
    };
    $('#email', el).focus();
  };
  render();
}

export async function registerPage(el, ctx) {
  const asOfficer = location.hash.includes('as=officer');
  let deps = [];
  if (asOfficer) { try { deps = (await api.get('/departments')).items || []; } catch (e) { /* shown below */ } }
  mount(el, html`<div class="auth">${art()}<div class="formside"><div class="box">
    <h1>${asOfficer ? 'Request officer access' : 'Create your account'}</h1><p class="muted">${asOfficer ? 'An administrator will review and approve your request.' : 'Report civic issues and follow them until they are fixed.'}</p>
    <form id="f" class="stack" style="gap:14px;margin-top:22px" novalidate><div id="err"></div>
      <div class="field"><label for="name">Full name</label><input id="name" autocomplete="name" required></div>
      <div class="field"><label for="email">Email</label><input id="email" type="email" autocomplete="username" required></div>
      ${asOfficer ? html`<div class="field"><label for="dep">Department</label><select id="dep" required><option value="">Select your department</option>${deps.map((d) => html`<option value="${d._id || d.id}">${d.name}</option>`)}</select></div>` : ''}
      <div class="field"><label for="pw">Password</label><input id="pw" type="password" autocomplete="new-password" required><div class="small muted">At least 8 characters, with a letter and a number.</div></div>
      <button class="btn" style="width:100%;padding:13px">${asOfficer ? 'Send request' : 'Create account'}</button></form>
    <p class="small muted" style="margin-top:18px;text-align:center">Already registered? <a href="#/login${asOfficer ? '?as=officer' : ''}">Sign in</a></p></div></div></div>`);
  $('#f', el).onsubmit = async (e) => {
    e.preventDefault(); const btn = e.target.querySelector('button.btn'); btn.disabled = true;
    try {
      const r = await api.post('/auth/register', { name: $('#name', el).value, email: $('#email', el).value, password: $('#pw', el).value, role: asOfficer ? 'officer' : 'citizen', department: asOfficer ? $('#dep', el).value : undefined });
      if (r.pending) { mount($('#err', el), html`<div class="alert ok">${r.message}</div>`); e.target.reset(); return; }
      await ctx.refreshUser(); toast('Welcome to CivicLens'); ctx.navigate('/app');
    } catch (err) { btn.disabled = false; mount($('#err', el), html`<div class="alert err">${err.message}</div>`); }
  };
}
