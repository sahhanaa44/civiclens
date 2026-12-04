import { api, qs } from '../api.js';
import { html, mount, $, $$, icon, badge, ago, empty, skeleton, toast, CATEGORIES } from '../ui.js';

export async function communityPage(el, { ctx }) {
  let loc = null, radius = 3000, category = '';
  const load = async () => {
    mount($('#list', el), skeleton(3));
    const d = await api.get('/complaints/community/nearby' + qs({ lat: loc && loc.lat, lon: loc && loc.lon, radius, category }));
    const near = loc ? `within ${radius >= 1000 ? radius / 1000 + ' km' : radius + ' m'} of you` : 'across the city';
    mount($('#list', el), d.items.length ? html`<p class="muted small" style="margin-bottom:12px">${d.items.length} open report${d.items.length > 1 ? 's' : ''} ${near}. If one matches your problem, add your voice instead of filing a duplicate. More voices raise its priority.</p>
      <div class="comm">${d.items.map((c) => html`<div class="card"><div class="row spread"><span class="small muted">${c.id}</span>${badge(c.status)}</div>
        <div><div style="font-weight:620">${c.title}</div><div class="small muted">${c.category} - ${c.area || c.locationName}${c.distanceM != null ? ' - ' + (c.distanceM < 1000 ? c.distanceM + ' m' : (c.distanceM / 1000).toFixed(1) + ' km') + ' away' : ''}</div></div>
        <div class="row spread"><span class="small muted">${c.supporters} neighbour${c.supporters === 1 ? '' : 's'} affected - ${ago(c.createdAt)}</span>
        ${c.mine ? html`<span class="small muted">Your report</span>` : html`<button class="btn sm ${c.supported ? '' : 'sec'} me-too ${c.supported ? 'on' : ''}" data-id="${c.id}">${c.supported ? 'You are affected too' : "I'm affected too"}</button>`}</div></div>`)}</div>`
      : empty('Nothing reported nearby', 'Be the first to report a problem in your area.', 'map'));
    $$('.me-too', el).forEach((b) => { b.onclick = async () => { b.disabled = true; try { const r = await api.post(`/complaints/community/${b.dataset.id}/support`); toast(r.supported ? 'Added. Thank you for speaking up.' : 'Removed.'); load(); } catch (e) { toast(e.message, 'err'); b.disabled = false; } }; });
  };
  mount(el, html`<div class="top"><div><h1>Nearby reports</h1><p class="sub">See what your neighbours have already reported.</p></div><a class="btn" href="#/new">${icon('plus')} New complaint</a></div>
    <div class="card" style="margin-bottom:16px"><div class="row"><button class="btn sec sm" id="loc">${icon('pin')} Use my location</button>
      <select id="rad" style="max-width:160px"><option value="1000">1 km</option><option value="3000" selected>3 km</option><option value="8000">8 km</option><option value="20000">20 km</option></select>
      <select id="cat" style="max-width:240px"><option value="">All categories</option>${CATEGORIES.map((c) => html`<option>${c}</option>`)}</select></div></div><div id="list"></div>`);
  $('#rad', el).onchange = (e) => { radius = +e.target.value; load(); };
  $('#cat', el).onchange = (e) => { category = e.target.value; load(); };
  $('#loc', el).onclick = () => navigator.geolocation ? navigator.geolocation.getCurrentPosition((p) => { loc = { lat: p.coords.latitude, lon: p.coords.longitude }; load(); }, () => toast('Location permission was denied. Showing reports across the city.', 'err')) : toast('Location is not available in this browser.', 'err');
  load();
}
