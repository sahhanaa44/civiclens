import { api, ApiError } from './api.js';
import { html, raw, mount, $, $$, icon, initials, toast, text, ago } from './ui.js';
import { landing } from './pages/landing.js';
import { loginPage, registerPage } from './pages/auth.js';
import { citizenDashboard, newComplaint } from './pages/citizen.js';
import { complaintList, complaintDetail } from './pages/complaints.js';
import { officerDashboard } from './pages/officer.js';
import { adminDashboard } from './pages/admin.js';
import { mapPage } from './pages/map.js';
import { analyticsPage } from './pages/analytics.js';
import { labPage } from './pages/lab.js';
import { usersPage, activityPage, settingsPage, reportsPage } from './pages/manage.js';
import { notificationsPage } from './pages/notifications.js';
import { communityPage } from './pages/community.js';
import { duplicatesPage } from './pages/duplicates.js';

const app = document.getElementById('app');
const ctx = { user: null, unread: 0, navigate: (h) => { location.hash = h; }, refreshUser };
const NAV = {
  citizen: [['app', 'Overview', 'home'], ['new', 'New complaint', 'plus'], ['complaints', 'My complaints', 'list'], ['community', 'Nearby reports', 'map'], ['notifications', 'Notifications', 'bell']],
  officer: [['app', 'Priority queue', 'home'], ['complaints', 'All department issues', 'list'], ['map', 'Hotspot map', 'map'], ['notifications', 'Notifications', 'bell']],
  admin: [['app', 'Overview', 'home'], ['complaints', 'Complaints', 'list'], ['map', 'Geographic view', 'map'], ['duplicates', 'Duplicate review', 'layers'], ['analytics', 'Analytics', 'chart'], ['intelligence', 'Intelligence Centre', 'brain'],
    ['_', 'Administration'], ['users', 'People', 'users'], ['reports', 'Reports', 'download'], ['activity', 'Audit log', 'shield'], ['settings', 'Settings', 'gear'], ['notifications', 'Notifications', 'bell']],
};
const TITLES = { app: 'Overview', community: 'Nearby reports', duplicates: 'Duplicate review', new: 'New complaint', complaints: 'Complaints', notifications: 'Notifications', map: 'Geographic view', analytics: 'Analytics', intelligence: 'Intelligence Centre', users: 'People', reports: 'Reports', activity: 'Audit log', settings: 'Settings' };
const ROLE_PAGES = {
  citizen: { community: communityPage, app: citizenDashboard, new: newComplaint, complaints: complaintList, complaint: complaintDetail, notifications: notificationsPage },
  officer: { app: officerDashboard, complaints: complaintList, complaint: complaintDetail, map: mapPage, notifications: notificationsPage },
  admin: { duplicates: duplicatesPage, app: adminDashboard, complaints: complaintList, complaint: complaintDetail, map: mapPage, analytics: analyticsPage, intelligence: labPage, users: usersPage, reports: reportsPage, activity: activityPage, settings: settingsPage, notifications: notificationsPage },
};

async function refreshUser() {
  try { ctx.user = (await api.get('/auth/me')).user; } catch (e) { ctx.user = null; }
  return ctx.user;
}
async function refreshUnread() {
  if (!ctx.user) return;
  try { const prev = ctx.unread; ctx.unread = (await api.get('/notifications')).unread; if (prev !== undefined && ctx.unread > prev && ctx.shown) toast('You have a new notification'); ctx.shown = true; for (const b of [$('#nav-unread'), $('#bell-n')]) if (b) { b.textContent = ctx.unread; b.style.display = ctx.unread ? '' : 'none'; } } catch (e) { /* ignore */ }
}
const parse = () => { const h = location.hash.replace(/^#\/?/, '').split('?')[0]; const [page, ...rest] = h.split('/'); return { page: page || '', arg: rest.join('/'), query: Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || '')) }; };

function shell(active) {
  const u = ctx.user;
  const items = NAV[u.role].map((n) => n[0] === '_' ? html`<div class="sec">${n[1]}</div>` :
    html`<a href="#/${n[0]}" class="${n[0] === active ? 'active' : ''}">${icon(n[2])}<span>${n[1]}</span>${n[0] === 'notifications' ? raw(`<span class="count" id="nav-unread" style="${ctx.unread ? '' : 'display:none'}">${ctx.unread}</span>`) : ''}</a>`);
  mount(app, html`<div class="shell"><aside class="side" id="side"><a class="brand" href="#/app"><span class="logo">${icon('pin')}</span>CivicLens</a>
    <nav class="nav">${items}</nav>
    <div class="me"><span class="avatar">${initials(u.name)}</span><div style="min-width:0;flex:1"><div style="font-weight:600;font-size:.88rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${u.name}</div><div class="small muted" style="text-transform:capitalize">${u.role}${u.department ? ' · ' + u.department.name : ''}</div></div>
    <button class="btn ghost sm" id="logout" title="Sign out" aria-label="Sign out">${icon('logout')}</button></div></aside>
    <div><div class="topbar"><button class="btn sec sm burger" id="burger" aria-label="Menu">${icon('menu')}</button><span class="grow"></span>
      ${u.demo ? html`<label class="chip">Viewing as <select id="roleSwitch" aria-label="Switch role">${[['admin', 'Administrator'], ['officer', 'Officer'], ['citizen', 'Citizen']].map(([v, l]) => html`<option value="${v}" ${v === u.role ? 'selected' : ''}>${l}</option>`)}</select></label>` : ''}
      <div style="position:relative"><button class="bell" id="bell" aria-label="Notifications">${icon('bell')}<b id="bell-n" style="${ctx.unread ? '' : 'display:none'}">${ctx.unread}</b></button><div class="pop" id="pop" style="display:none"></div></div></div>
      <main class="main" id="view"></main></div></div>`);
  const rs = $('#roleSwitch'); if (rs) rs.onchange = async () => { try { await api.post('/auth/demo', { role: rs.value }); await refreshUser(); location.hash = '#/app'; route(); } catch (e) { toast(e.message, 'err'); } };
  $('#bell').onclick = async (e) => {
    e.stopPropagation(); const pop = $('#pop');
    if (pop.style.display !== 'none') { pop.style.display = 'none'; return; }
    pop.style.display = ''; mount(pop, html`<header>Notifications</header><div class="it muted">Loading...</div>`);
    const d = await api.get('/notifications').catch(() => ({ items: [] }));
    mount(pop, html`<header><span>Notifications</span><a href="#/notifications" class="small">See all</a></header>${d.items.slice(0, 7).map((n) => html`<div class="it ${n.read ? '' : 'unread'}" data-c="${n.complaintId || ''}"><b>${n.title}</b><div class="muted">${n.message}</div><small>${ago(n.createdAt)}</small></div>`)}${d.items.length ? '' : html`<div class="it muted">You're all caught up.</div>`}`);
    $$('.it[data-c]', pop).forEach((it) => { it.onclick = () => { pop.style.display = 'none'; if (it.dataset.c) location.hash = '#/complaint/' + it.dataset.c; }; });
    api.post('/notifications/read-all').then(() => refreshUnread()).catch(() => {});
  };
  document.addEventListener('click', (e) => { const pop = $('#pop'); if (pop && !pop.contains(e.target)) pop.style.display = 'none'; });
  $('#burger').onclick = () => $('#side').classList.toggle('open');
  $('#side').addEventListener('click', (e) => e.target.closest('a') && $('#side').classList.remove('open'));
  $('#logout').onclick = async () => { await api.post('/auth/logout').catch(() => {}); ctx.user = null; ctx.navigate('/'); };
  return $('#view');
}

let renderToken = 0;
async function route() {
  const token = ++renderToken;
  const { page, arg, query } = parse();
  if (!ctx.user) await refreshUser();
  if (token !== renderToken) return;
  if (!ctx.user) {
    document.title = 'CivicLens';
    if (page === 'login') return loginPage(app, ctx, query);
    if (page === 'register') return registerPage(app, ctx);
    if (page === '' || page === 'home') return landing(app, ctx);
    return ctx.navigate('/login');
  }
  if (page === '' || page === 'login' || page === 'register') return ctx.navigate('/app');
  const fn = ROLE_PAGES[ctx.user.role][page === 'app' ? 'app' : page];
  const view = shell(page === 'complaint' ? 'complaints' : page);
  document.title = `${page === 'complaint' ? arg : TITLES[page] || 'CivicLens'} — CivicLens`;
  if (!fn) { mount(view, html`<div class="empty"><h3>Page not found</h3><p>This page is not available for your account.</p><a class="btn" href="#/app">Go to overview</a></div>`); return; }
  window.scrollTo(0, 0);
  try { await fn(view, { arg, query, ctx, token: () => token === renderToken }); }
  catch (e) {
    if (e instanceof ApiError && e.status === 401) { ctx.user = null; return ctx.navigate('/login'); }
    mount(view, html`<div class="card"><div class="alert err">${e.message || 'Something went wrong.'}</div><button class="btn sec" onclick="location.reload()">Reload</button></div>`);
  }
  refreshUnread();
}
window.addEventListener('hashchange', route);
route();
setInterval(refreshUnread, 20000);
