import { api } from '../api.js';
import { html, raw, mount, $, $$, icon, badge, ago, fmtDate, empty, skeleton, toast, CATEGORIES, text } from '../ui.js';

export async function citizenDashboard(el, { ctx }) {
  mount(el, skeleton());
  const d = await api.get('/dashboard');
  const c = d.counts, open = (c['Under Review'] || 0) + (c.Assigned || 0) + (c['In Progress'] || 0) + (c.Reopened || 0);
  mount(el, html`<div class="top"><div><h1>Hello, ${ctx.user.name.split(' ')[0]}</h1><p class="sub">Report a problem and follow it until it is fixed.</p></div><a class="btn" href="#/new">${icon('plus')} New complaint</a></div>
    <div class="grid g4"><div class="card stat"><div class="k">Total submitted</div><div class="v">${d.total}</div></div><div class="card stat warn"><div class="k">In progress</div><div class="v">${open}</div></div>
      <div class="card stat good"><div class="k">Resolved</div><div class="v">${c.Resolved || 0}</div></div><div class="card stat"><div class="k">Unread updates</div><div class="v">${d.unread}</div></div></div>
    ${d.awaitingFeedback ? html`<div class="alert info" style="margin-top:16px">${d.awaitingFeedback} resolved complaint${d.awaitingFeedback > 1 ? 's' : ''} — open one to confirm the fix or share feedback.</div>` : ''}
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Recent complaints</h3><a href="#/complaints" class="small">View all</a></div>
    ${d.recent.length ? html`<div class="tbl-wrap"><table><tbody>${d.recent.map((r) => html`<tr class="click" data-go="${r.id}"><td><div class="t">${r.title}</div><div class="s">${r.id} · ${r.category}</div></td><td>${badge(r.status)}</td><td class="muted small">${r.department || 'Awaiting routing'}</td><td class="muted small right nowrap">${ago(r.createdAt)}</td></tr>`)}</tbody></table></div>`
      : empty('No complaints yet', 'When you report a problem, you can track it here.', 'inbox')}</div>`);
  el.addEventListener('click', (e) => { const r = e.target.closest('[data-go]'); if (r) ctx.navigate('/complaint/' + r.dataset.go); });
}

const DEFAULT = [13.0827, 80.2707];
export async function newComplaint(el, { ctx, token }) {
  mount(el, html`<div class="top"><div><h1>New complaint</h1><p class="sub">Tell us what is wrong and where. Clear details help us act faster.</p></div></div>
  <form id="f" novalidate><div class="grid g-main"><div class="stack"><div class="card"><div id="msg"></div>
    <div class="field"><label for="title">Title</label><input class="input" id="title" maxlength="140" placeholder="e.g. Deep pothole near the bus stop"><span class="err" id="e-title"></span></div>
    <div class="field"><label for="description">Description</label><textarea id="description" maxlength="3000" placeholder="What is the problem, how long has it been there, and who does it affect?"></textarea><span class="err" id="e-description"></span></div>
    <div id="suggest"></div>
    <div class="grid g2"><div class="field"><label for="category">Category</label><select id="category"><option value="">Detect automatically</option>${CATEGORIES.map((c) => html`<option>${c}</option>`)}</select></div>
      <div class="field"><label for="impact">How many people does this affect?</label><select id="impact"><option value="low">A few people</option><option value="medium" selected>A street or neighbourhood</option><option value="high">Many people / a main road</option></select></div></div></div>
    <div class="card"><h3>Photographs</h3><div class="drop" id="drop" tabindex="0" role="button">${icon('camera')}<div>Click or drop up to 4 images (JPEG, PNG, WebP · max 5 MB each)</div></div>
      <input type="file" id="files" accept="image/jpeg,image/png,image/webp" multiple hidden><div class="previews" id="prev"></div><span class="err small" id="e-files" style="color:var(--red)"></span></div></div>
    <div class="stack"><div class="card"><h3>Location</h3><div class="field"><label for="locationName">Address or landmark</label><input class="input" id="locationName" maxlength="200" placeholder="Street, landmark, area"><span class="err" id="e-locationName"></span></div>
      <div class="field"><label for="area">Area / locality</label><input class="input" id="area" maxlength="80" placeholder="e.g. Velachery"></div>
      <div id="pick" class="map sm" style="height:280px"></div><div class="row spread" style="margin-top:10px"><span class="small muted" id="coords">Tap the map to place the pin.</span><button type="button" class="btn sec sm" id="locate">${icon('pin')} Use my location</button></div><span class="err small" id="e-location" style="color:var(--red)"></span></div>
      <button class="btn lg" id="submit" style="width:100%">Submit complaint</button></div></div></form>`);
  const st = { lat: null, lon: null, files: [] };
  const map = L.map('pick').setView(DEFAULT, 12);
  L.Icon.Default.imagePath = '/vendor/leaflet/images/';
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(map);
  let marker;
  const setPin = (lat, lon, zoom) => { st.lat = +lat.toFixed(6); st.lon = +lon.toFixed(6); marker ? marker.setLatLng([lat, lon]) : (marker = L.marker([lat, lon], { draggable: true }).addTo(map).on('dragend', () => { const p = marker.getLatLng(); setPin(p.lat, p.lng); })); $('#coords').textContent = `Pinned: ${st.lat}, ${st.lon}`; zoom && map.setView([lat, lon], zoom); };
  map.on('click', (e) => setPin(e.latlng.lat, e.latlng.lng));
  $('#locate').onclick = () => navigator.geolocation ? navigator.geolocation.getCurrentPosition((p) => setPin(p.coords.latitude, p.coords.longitude, 16), () => toast('Could not get your location. Tap the map instead.', 'err')) : toast('Location is not available on this device.', 'err');
  // images
  const drawPrev = () => { $('#prev').innerHTML = ''; st.files.forEach((f, i) => { const w = document.createElement('div'); w.style.position = 'relative'; const im = document.createElement('img'); im.src = URL.createObjectURL(f); im.alt = f.name; const x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.className = 'btn sm danger'; x.style.cssText = 'position:absolute;top:-6px;right:-6px;padding:0 7px;border-radius:99px'; x.onclick = () => { st.files.splice(i, 1); drawPrev(); }; w.append(im, x); $('#prev').appendChild(w); }); };
  const squeeze = (f) => new Promise((res) => {   // shrink big photos in the browser so uploads stay fast on mobile data
    if (f.size < 900 * 1024) return res(f);
    const img = new Image(); img.onload = () => { const k = Math.min(1, 1600 / Math.max(img.width, img.height)), cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); cv.toBlob((bl) => res(bl && bl.size < f.size ? new File([bl], f.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : f), 'image/jpeg', 0.82); URL.revokeObjectURL(img.src); };
    img.onerror = () => res(f); img.src = URL.createObjectURL(f);
  });
  const addFiles = async (list) => { $('#e-files').textContent = ''; for (const f0 of [...list]) { if (!/^image\/(jpeg|png|webp)$/.test(f0.type)) { $('#e-files').textContent = 'Only JPEG, PNG or WebP images are allowed.'; continue; } if (f0.size > 25 * 1048576) { $('#e-files').textContent = `${f0.name} is too large.`; continue; } if (st.files.length >= 4) { $('#e-files').textContent = 'You can attach up to 4 images.'; break; } const f = await squeeze(f0); if (f.size > 5 * 1048576) { $('#e-files').textContent = `${f0.name} is still larger than 5 MB after compression.`; continue; } st.files.push(f); } drawPrev(); };
  el.addEventListener('click', async (e) => { const b = e.target.closest('[data-support]'); if (!b) return; b.disabled = true; try { await api.post(`/complaints/community/${b.dataset.support}/support`); b.textContent = 'Added'; toast('Thanks, your voice was added to that report.'); } catch (er) { toast(er.message, 'err'); b.disabled = false; } });
  $('#drop').onclick = () => $('#files').click(); $('#drop').onkeydown = (e) => (e.key === 'Enter' || e.key === ' ') && $('#files').click();
  $('#files').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
  ['dragover', 'dragenter'].forEach((n) => $('#drop').addEventListener(n, (e) => { e.preventDefault(); $('#drop').classList.add('over'); }));
  ['dragleave', 'drop'].forEach((n) => $('#drop').addEventListener(n, (e) => { e.preventDefault(); $('#drop').classList.remove('over'); }));
  $('#drop').addEventListener('drop', (e) => addFiles(e.dataTransfer.files));
  // live suggestion (category + similar open reports)
  let timer, seq = 0;
  const suggest = () => { clearTimeout(timer); timer = setTimeout(async () => {
    const my = ++seq, d = $('#description').value;
    if (d.trim().length < 15 || !token()) return ($('#suggest').innerHTML = '');
    try {
      const r = await api.post('/intelligence/suggest', { title: $('#title').value, description: d, lat: st.lat, lon: st.lon });
      if (my !== seq || !r.classification) return;
      const c = r.classification;
      $('#suggest').innerHTML = html`<div class="alert info"><div class="row spread"><span>Suggested category: <strong>${c.category}</strong> <span class="muted small">(${Math.round(c.confidence * 100)}% confidence)</span></span>${$('#category').value === c.category ? '' : raw('<button type="button" class="btn sm sec" id="apply">Use this</button>')}</div>
        ${r.similar.length ? html`<div style="margin-top:8px" class="small"><strong>Similar reports already exist:</strong> ${r.similar.map((s) => html`<div>${s.id} — ${s.title} <span class="muted">(${Math.round(s.percent)}% similar${s.locationName ? ', ' + s.locationName : ''})</span> <button type="button" class="btn sm sec" data-support="${s.id}">I'm affected too</button></div>`)}<div class="muted" style="margin-top:4px">Same problem? Add your voice instead - it raises the priority. Or submit yours if it is different.</div></div>` : ''}</div>`.__raw;
      const ap = $('#apply'); if (ap) ap.onclick = () => { $('#category').value = c.category; suggest(); };
    } catch (e) { $('#suggest').innerHTML = ''; }
  }, 800); };
  $('#description').addEventListener('input', suggest); $('#title').addEventListener('input', suggest);
  // submit
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); $$('.err').forEach((x) => (x.textContent = '')); $('#msg').innerHTML = '';
    const errs = {};
    if ($('#title').value.trim().length < 5) errs.title = 'Please enter a title of at least 5 characters.';
    if ($('#description').value.trim().length < 15) errs.description = 'Please describe the problem in at least 15 characters.';
    if (!$('#locationName').value.trim()) errs.locationName = 'Please enter the location of the issue.';
    if (st.lat === null) errs.location = 'Please place the pin on the map.';
    if (Object.keys(errs).length) { Object.entries(errs).forEach(([k, v]) => { const n = $('#e-' + k); if (n) n.textContent = v; }); (document.querySelector('.err:not(:empty)') || {}).scrollIntoView?.({ behavior: 'smooth', block: 'center' }); return; }
    const fd = new FormData();
    fd.append('title', $('#title').value); fd.append('description', $('#description').value); fd.append('category', $('#category').value); fd.append('reportedImpact', $('#impact').value);
    fd.append('locationName', $('#locationName').value); fd.append('area', $('#area').value); fd.append('lat', st.lat); fd.append('lon', st.lon);
    st.files.forEach((f) => fd.append('images', f));
    const b = $('#submit'); b.disabled = true; b.textContent = 'Submitting…';
    try { const r = await api.form('/complaints', fd); toast(`Complaint ${r.complaint.id} submitted`); ctx.navigate('/complaint/' + r.complaint.id); }
    catch (err) { b.disabled = false; b.textContent = 'Submit complaint'; $('#msg').innerHTML = `<div class="alert err">${text(err.message)}</div>`; if (err.data && err.data.fields) Object.entries(err.data.fields).forEach(([k, v]) => { const n = $('#e-' + k); if (n) n.textContent = v; }); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  };
}
