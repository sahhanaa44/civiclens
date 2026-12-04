
import { api, qs } from '../api.js';
import { html, raw, mount, $, $$, icon, badge, empty, text, toast, modal, CATEGORIES, PRIORITY_COLORS, fmtDate } from '../ui.js';

const SEV = { Critical: '#c0281f', High: '#d9640a', Moderate: '#b4842c', Emerging: '#0f5f4e' };
const TREND = { growing: 'Growing', new: 'New', easing: 'Easing', steady: 'Steady' };

// MapTiler API key
const MAPTILER_KEY = '7acPscQ7OAFdOYmQaA1M';

export async function mapPage(el, { ctx }) {
  const admin = ctx.user.role === 'admin';

  mount(el, html`<div class="top"><div><h1>Geographic view</h1><p class="sub">Complaint locations and DBSCAN hotspots on real coordinates</p></div></div>
  <div class="filters"><select id="fc"><option value="">All categories</option>${CATEGORIES.map((c) => html`<option>${c}</option>`)}</select><select id="fp"><option value="">Any priority</option>${['Critical', 'High', 'Medium', 'Low'].map((c) => html`<option>${c}</option>`)}</select>
  <select id="fs"><option value="open" selected>Open complaints</option><option value="">All statuses</option>${['Under Review', 'Assigned', 'In Progress', 'Resolved', 'Reopened'].map((c) => html`<option>${c}</option>`)}</select>
  <label class="row small muted" style="gap:6px"><input type="checkbox" id="hot" checked> Hotspots</label><label class="row small muted" style="gap:6px"><input type="checkbox" id="pts" checked> Complaints</label></div>
  <div class="grid g-main"><div><div id="map" class="map"></div><div class="row small muted" style="margin-top:10px;gap:14px">${Object.entries(PRIORITY_COLORS).map(([k, v]) => html`<span><i class="dot" style="color:${v}"></i> ${k}</span>`)}<span>○ Isolated (noise)</span></div></div>
  <div class="stack"><div class="card"><h3>DBSCAN parameters</h3><div class="field"><label>Neighbourhood radius (ε): <strong id="epsv">400</strong> m</label><input type="range" id="eps" min="100" max="1500" step="50" value="400"></div>
    <div class="field"><label>Minimum points: <strong id="minv">3</strong></label><input type="range" id="min" min="2" max="10" value="3"></div><button class="btn sec sm" id="tune" style="margin-bottom:8px">Suggest ε from the data</button><p class="small muted">A point with at least this many neighbours within ε is a core point; clusters grow from core points. The suggestion uses the k-distance elbow method.</p></div>
  <div class="card"><div class="card-h"><h3>Detected hotspots</h3><span class="muted small" id="hsum"></span></div><div id="clist" style="max-height:340px;overflow:auto"></div></div></div></div>`);

  const map = L.map('map', { zoomControl: true }).setView([13.0, 80.21], 11);

  // MapTiler replaces the OpenStreetMap public tile server
  L.tileLayer(
    `https://api.maptiler.com/maps/streets-v4/256/{z}/{x}/{y}.png?key=${MAPTILER_KEY}`,
    {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.maptiler.com/copyright/">MapTiler</a> | ' +
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
    }
  ).addTo(map);

  const cluster = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 38 }), hotLayer = L.layerGroup(), f = { eps: 400, min: 3 };
  map.addLayer(cluster); map.addLayer(hotLayer);
  let noise = new Set(), fitted = false, lastClusters = [];

  map.on('popupopen', (ev) => { const b = ev.popup.getElement().querySelector('[data-assign]'); if (b) b.onclick = () => assignHotspot(lastClusters.find((x) => x.cluster === +b.dataset.assign)); });

  async function assignHotspot(c) {
    const [deps, users] = await Promise.all([api.get('/departments'), api.get('/admin/users?role=officer&status=active')]);
    const dom = deps.items.find((d) => d.categories.includes(c.dominant_category)) || deps.items[0];
    const m = modal(`Assign hotspot #${c.cluster}`, html`<p class="muted small" style="margin-bottom:12px">${c.open_count} open complaints clustered around ${c.top_area || 'this area'} will be given to one officer, with deadlines based on priority. Citizens are notified.</p><div class="field"><label>Department</label><select id="hd">${deps.items.map((d) => html`<option value="${d.id}" ${d.id === dom.id ? 'selected' : ''}>${d.name}</option>`)}</select></div><div class="field"><label>Officer</label><select id="ho"></select></div><div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" id="hgo">Assign ${c.open_count} complaints</button></div>`);
    const fill = () => { const l = users.items.filter((u) => u.department && u.department.id === $('#hd').value).sort((a, b) => a.openAssigned - b.openAssigned); $('#ho').innerHTML = l.map((u) => `<option value="${u.id}">${text(u.name)} (${u.openAssigned} open)</option>`).join('') || '<option value="">No officers</option>'; };
    $('#hd').onchange = fill; fill();
    $('#hgo').onclick = async () => { try { const r = await api.post('/complaints/bulk/assign', { ids: c.complaint_ids, department: $('#hd').value, officer: $('#ho').value }); toast(`${r.assigned} complaints assigned`); m.close(); refresh(); } catch (e) { toast(e.message, 'err'); } };
  }

  const filters = () => ({ category: $('#fc').value, priority: $('#fp').value, status: $('#fs').value === 'open' ? '' : $('#fs').value, open: $('#fs').value === 'open' ? 'true' : '' });

  async function loadPoints() {
    const d = await api.get('/complaints/map' + qs(filters()));
    cluster.clearLayers();
    d.items.forEach((c) => {
      const m = L.circleMarker([c.lat, c.lon], { radius: 7, color: '#fff', weight: 1.5, fillColor: PRIORITY_COLORS[c.priority] || '#8e8e93', fillOpacity: noise.has(c.id) ? 0.35 : 0.92 });
      m.bindPopup(`<strong>${text(c.title)}</strong><br><span style="color:#666">${text(c.id)} · ${text(c.category)}</span><br>${text(c.status)} · ${text(c.priority || 'Unscored')}${c.overdue ? ' · overdue' : ''}<br><a href="#/complaint/${encodeURIComponent(c.id)}">Open complaint</a>`);
      cluster.addLayer(m);
    });
    if (!fitted && d.items.length) { map.fitBounds(L.latLngBounds(d.items.map((c) => [c.lat, c.lon])).pad(0.1)); fitted = true; }
    return d.items.length;
  }

  async function loadHot() {
    hotLayer.clearLayers(); $('#clist').innerHTML = '<div class="skeleton"></div>';
    try {
      const h = await api.get('/intelligence/hotspots' + qs({ eps: f.eps, min: f.min, open: $('#fs').value === 'open' ? 'true' : '' }));
      noise = new Set(h.noise);
      $('#hsum').textContent = `${h.n_clusters} clusters · ${h.n_noise} isolated`;
      h.clusters.forEach((c) => {
        const col = SEV[c.severity];
        const shape = c.hull && c.hull.length >= 3 ? L.polygon(c.hull, { color: col, weight: 2.5, fillColor: col, fillOpacity: 0.16, dashArray: '6 5', smoothFactor: 1 }) : L.circle([c.centroid.lat, c.centroid.lon], { radius: Math.max(c.radius_m, 80) * 1.15, color: col, weight: 2, fillColor: col, fillOpacity: 0.16, dashArray: '6 5' });
        const circ = shape;
        circ.bindPopup(`<strong>Hotspot #${c.cluster}</strong> · ${text(c.severity)} · ${TREND[c.trend] || ''}<br>${c.size} complaints (${c.open_count} open)<br>${text(c.dominant_category || '')}${c.top_area ? ' · ' + text(c.top_area) : ''}<br>${c.density_per_km2} per km²<br>${c.recent_count} in the last 14 days vs ${c.previous_count} before${admin ? `<br><button class="btn sm" style="margin-top:8px" data-assign="${c.cluster}">Assign whole hotspot</button>` : ''}`);
        hotLayer.addLayer(circ);
      });
      $('#clist').innerHTML = h.clusters.length ? h.clusters.map((c) => `<div class="factor" data-c="${c.cluster}" style="cursor:pointer"><div class="h"><span><strong>#${c.cluster}</strong> ${text(c.dominant_category || '')}</span><span class="badge" style="background:${SEV[c.severity]}22;color:${SEV[c.severity]}">${c.severity}</span></div><div class="small muted"><span class="trend ${c.trend}">${TREND[c.trend] || ''}</span> ${c.top_area ? text(c.top_area) + ' · ' : ''}${c.size} complaints · ${c.open_count} open · radius ${c.radius_m} m · ${c.density_per_km2}/km²</div></div>`).join('') : '<p class="muted small">No clusters at these settings. Increase the radius or reduce the minimum points.</p>';
      lastClusters = h.clusters;
      $('#clist').onclick = (e) => { const r = e.target.closest('[data-c]'); if (!r) return; const c = h.clusters.find((x) => x.cluster === +r.dataset.c); map.flyTo([c.centroid.lat, c.centroid.lon], 16); };
      return h;
    } catch (e) { $('#clist').innerHTML = `<div class="alert warn small">${text(e.message)}</div>`; noise = new Set(); }
  }

  const refresh = async () => { await loadHot(); await loadPoints(); };
  $('#fc').onchange = $('#fp').onchange = loadPoints; $('#fs').onchange = refresh;
  let t; const debounce = () => { clearTimeout(t); t = setTimeout(refresh, 350); };
  $('#eps').oninput = (e) => { f.eps = +e.target.value; $('#epsv').textContent = f.eps; debounce(); };
  $('#min').oninput = (e) => { f.min = +e.target.value; $('#minv').textContent = f.min; debounce(); };
  $('#tune').onclick = async () => { try { const k = await api.get('/intelligence/hotspots/kdistance'); if (!k.suggested_eps_m) return toast('Not enough data to suggest a radius.'); f.eps = Math.min(1500, Math.max(100, Math.round(k.suggested_eps_m / 50) * 50)); $('#eps').value = f.eps; $('#epsv').textContent = f.eps; toast(`Suggested radius: about ${f.eps} m`); refresh(); } catch (e) { toast(e.message, 'err'); } };
  $('#hot').onchange = (e) => (e.target.checked ? map.addLayer(hotLayer) : map.removeLayer(hotLayer));
  $('#pts').onchange = (e) => (e.target.checked ? map.addLayer(cluster) : map.removeLayer(cluster));
  await refresh();
  setTimeout(() => map.invalidateSize(), 200);
}
