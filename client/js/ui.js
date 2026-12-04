// Tiny UI toolkit: escaped html templates, icons, formatting, toasts, modals.
export const raw = (s) => ({ __raw: String(s) });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const html = (strings, ...vals) => raw(strings.reduce((out, s, i) => {
  let v = vals[i - 1];
  if (Array.isArray(v)) v = v.map((x) => (x && x.__raw !== undefined ? x.__raw : esc(x))).join('');
  else if (v && v.__raw !== undefined) v = v.__raw;
  else v = esc(v);
  return out + v + s;
}));
export const text = esc;
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const mount = (el, tpl) => { el.innerHTML = tpl.__raw !== undefined ? tpl.__raw : String(tpl); };

const P = {
  home: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>', plus: '<path d="M12 5v14M5 12h14"/>', list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  bell: '<path d="M6 8a6 6 0 1112 0c0 7 3 9 3 9H3s3-2 3-9M10 21a2 2 0 004 0"/>', map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', brain: '<path d="M9 4a3 3 0 00-3 3 3 3 0 00-2 5 3 3 0 002 5 3 3 0 006 0V4a3 3 0 00-3 0zM15 4a3 3 0 013 3 3 3 0 012 5 3 3 0 01-2 5 3 3 0 01-6 0"/>',
  users: '<path d="M16 20v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 10a4 4 0 100-8 4 4 0 000 8zM22 20v-2a4 4 0 00-3-3.9M16 2.1a4 4 0 010 7.8"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14 3h-4l-.4 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 000 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2L10 21h4l.4-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.2-.8.2-1.2z"/>',
  file: '<path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V9zM14 3v6h6M8 13h8M8 17h5"/>', shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  logout: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/>', pin: '<path d="M12 22s7-6.5 7-12a7 7 0 10-14 0c0 5.5 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
  check: '<path d="M5 12l5 5 9-10"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', alert: '<path d="M12 3l10 18H2zM12 10v5M12 18h.01"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>', spark: '<path d="M12 3l2.2 6.3L21 12l-6.8 2.7L12 21l-2.2-6.3L3 12l6.8-2.7z"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5"/>', inbox: '<path d="M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5"/>', camera: '<path d="M4 7h3l2-3h6l2 3h3v13H4zM12 17a4 4 0 100-8 4 4 0 000 8z"/>',
};
export const icon = (n) => raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`);

export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const ago = (d) => { const s = (Date.now() - new Date(d)) / 1000; if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`; if (s < 86400) return `${Math.floor(s / 3600)} h ago`; if (s < 86400 * 14) return `${Math.floor(s / 86400)} d ago`; return fmtDate(d); };
export const badge = (v, extra = '') => (v ? html`<span class="badge b-${String(v).replace(/ /g, '-')}">${v}${raw(extra)}</span>` : html`<span class="muted">—</span>`);
export const initials = (n) => (n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
export const empty = (title, msg, ic = 'inbox') => html`<div class="empty">${icon(ic)}<h3>${title}</h3><p>${msg}</p></div>`;
export const skeleton = (n = 4) => raw('<div class="card">' + Array.from({ length: n }, (_, i) => `<div class="skeleton" style="width:${90 - i * 12}%"></div>`).join('') + '</div>');
export const pct = (n) => `${Math.round(n)}%`;

export function toast(msg, kind = 'ok') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`; t.textContent = msg; t.setAttribute('role', kind === 'err' ? 'alert' : 'status');
  $('#toasts').appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 300); }, kind === 'err' ? 6000 : 3200);
}
export function modal(title, body, { wide = false, onMount } = {}) {
  const o = document.createElement('div');
  o.className = 'overlay'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true');
  o.innerHTML = `<div class="modal${wide ? ' wide' : ''}"><h2>${esc(title)}</h2><div class="mbody"></div></div>`;
  $('.mbody', o).innerHTML = body.__raw !== undefined ? body.__raw : body;
  const close = () => { o.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  o.addEventListener('mousedown', (e) => e.target === o && close());
  document.body.appendChild(o);
  const first = $('input,textarea,select,button', o); first && first.focus();
  if (onMount) onMount(o, close);
  return { el: o, close };
}
export function confirmBox(title, message, okLabel = 'Confirm', danger = false) {
  return new Promise((resolve) => {
    const m = modal(title, html`<p class="muted" style="margin-bottom:18px">${message}</p><div class="row" style="justify-content:flex-end"><button class="btn sec" data-x="no">Cancel</button><button class="btn ${danger ? 'danger' : ''}" data-x="yes">${okLabel}</button></div>`);
    m.el.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (b) { m.close(); resolve(b.dataset.x === 'yes'); } });
  });
}
export function chartColors() {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  return { text: dark ? '#a1a1a6' : '#6e6e73', grid: dark ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.06)', accent: dark ? '#2f8cff' : '#0071e3',
    palette: dark ? ['#2f8cff', '#8e7bff', '#30d1b0', '#ffb340', '#ff6961', '#64d2ff', '#a1a1a6'] : ['#0071e3', '#6e5ce6', '#1fa88a', '#e08a00', '#d70015', '#32a7d6', '#8e8e93'] };
}
const charts = new Map();
export function drawChart(id, cfg) {
  const el = document.getElementById(id);
  if (!el || !window.Chart) return;
  if (charts.get(id)) charts.get(id).destroy();
  const c = chartColors();
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily; Chart.defaults.color = c.text;
  cfg.options = { responsive: true, maintainAspectRatio: false, animation: { duration: 500 }, ...cfg.options };
  charts.set(id, new Chart(el, cfg));
}
export const CATEGORIES = ['Roads & Potholes', 'Water Supply & Leakage', 'Waste Management', 'Drainage & Sanitation', 'Streetlights & Electricity', 'Public Infrastructure', 'Other Civic Issues'];
export const STATUSES = ['Under Review', 'Assigned', 'In Progress', 'Resolved', 'Rejected', 'Reopened'];
export const PRIORITY_COLORS = { Low: '#2e8b57', Medium: '#d4a017', High: '#d9640a', Critical: '#c0281f' };
export const CAT_COLORS = ['#0f5f4e', '#b4842c', '#2a7fb8', '#7a4fb5', '#c2410c', '#be185d', '#7d8a84'];
