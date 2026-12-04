import { api, qs } from '../api.js';
import { html, raw, mount, $, $$, icon, badge, ago, fmtDate, fmtDateTime, empty, skeleton, toast, modal, confirmBox, text, CATEGORIES, STATUSES } from '../ui.js';

const STAFF = (u) => u.role !== 'citizen';

export async function complaintList(el, { ctx, query }) {
  const staff = STAFF(ctx.user), admin = ctx.user.role === 'admin';
  const f = { q: '', status: query.status || '', category: query.category || '', priority: query.priority || '', risk: query.risk || '', overdue: query.overdue || '', duplicates: query.duplicates || '', department: '', open: query.open || '', sort: query.sort || (staff ? 'priority' : 'newest'), page: 1 };
  const deps = admin ? (await api.get('/departments')).items : [];
  mount(el, html`<div class="top"><div><h1>${ctx.user.role === 'citizen' ? 'My complaints' : ctx.user.role === 'officer' ? 'My complaints' : 'Complaints'}</h1><p class="sub" id="sub"></p></div>
    ${ctx.user.role === 'citizen' ? html`<a class="btn" href="#/new">${icon('plus')} New complaint</a>` : admin ? html`<a class="btn sec" href="#/reports">${icon('download')} Export</a>` : ''}</div>
    <div class="filters"><input class="input" id="q" placeholder="Search by ID, title or place" aria-label="Search" style="min-width:230px">
    <select id="status" aria-label="Status"><option value="">All statuses</option>${[...STATUSES, 'Withdrawn'].map((s) => html`<option ${f.status === s ? 'selected' : ''}>${s}</option>`)}</select>
    <select id="category" aria-label="Category"><option value="">All categories</option>${CATEGORIES.map((s) => html`<option ${f.category === s ? 'selected' : ''}>${s}</option>`)}</select>
    ${staff ? html`<select id="priority" aria-label="Priority"><option value="">Any priority</option>${['Critical', 'High', 'Medium', 'Low'].map((s) => html`<option ${f.priority === s ? 'selected' : ''}>${s}</option>`)}</select>
    <select id="sort" aria-label="Sort"><option value="priority">Highest priority</option><option value="risk">Highest risk</option><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="updated">Recently updated</option></select>
    <label class="row small muted" style="gap:6px"><input type="checkbox" id="overdue" ${f.overdue ? 'checked' : ''}> Overdue only</label>
    ${admin ? html`<label class="row small muted" style="gap:6px"><input type="checkbox" id="duplicates" ${f.duplicates ? 'checked' : ''}> Duplicates to review</label>` : ''}` : ''}</div>
    <div class="card" id="list"></div>`);
  if (staff) $('#sort').value = f.sort;
  const load = async () => {
    $('#list').innerHTML = skeleton(5).__raw.replace('<div class="card">', '<div>');
    const d = await api.get('/complaints' + qs({ ...f, limit: 15 }));
    $('#sub').textContent = `${d.total} complaint${d.total === 1 ? '' : 's'}`;
    if (!d.items.length) return ($('#list').innerHTML = empty('Nothing here', Object.values({ ...f, sort: '', page: '' }).some(Boolean) ? 'No complaints match these filters.' : 'No complaints yet.').__raw);
    $('#list').innerHTML = html`<div class="tbl-wrap"><table><thead><tr><th>Complaint</th><th>Status</th>${staff ? raw('<th>Priority</th><th>Risk</th>') : ''}<th>${staff ? 'Department' : 'Handled by'}</th><th>Submitted</th></tr></thead><tbody>
      ${d.items.map((c) => html`<tr class="click" data-go="${c.id}"><td><div class="t">${c.title}</div><div class="s">${c.id} · ${c.category}</div></td><td>${badge(c.status)}</td>
      ${staff ? html`<td>${badge(c.priority && c.priority.level)} <span class="small muted">${c.priority ? Math.round(c.priority.score) : ''}</span></td><td>${c.overdue ? badge('Overdue') : badge(c.risk && c.risk.level)}</td>` : ''}
      <td class="small">${c.department ? c.department.name : '—'}${c.assignedOfficer ? html`<div class="muted">${c.assignedOfficer.name}</div>` : ''}</td><td class="small muted nowrap">${fmtDate(c.createdAt)}</td></tr>`)}</tbody></table></div>
      <div class="pager"><span>Page ${d.page} of ${d.pages || 1}</span><div class="row"><button class="btn sec sm" id="prev" ${d.page <= 1 ? 'disabled' : ''}>Previous</button><button class="btn sec sm" id="next" ${d.page >= d.pages ? 'disabled' : ''}>Next</button></div></div>`.__raw;
    $('#prev').onclick = () => { f.page--; load(); }; $('#next').onclick = () => { f.page++; load(); };
  };
  let t; const apply = () => { f.page = 1; load().catch((e) => toast(e.message, 'err')); };
  $('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value; apply(); }, 300); };
  ['status', 'category', 'priority', 'sort'].forEach((k) => { const n = $('#' + k); if (n) n.onchange = (e) => { f[k] = e.target.value; apply(); }; });
  ['overdue', 'duplicates'].forEach((k) => { const n = $('#' + k); if (n) n.onchange = (e) => { f[k] = e.target.checked ? 'true' : ''; apply(); }; });
  el.addEventListener('click', (e) => { const r = e.target.closest('[data-go]'); if (r) ctx.navigate('/complaint/' + r.dataset.go); });
  await load();
}

const FACTOR = { severity: 'Severity', location_density: 'Location density', recurrence: 'Recurrence', age: 'Complaint age', public_impact: 'Public impact', priority: 'Priority score', deadline_pressure: 'Deadline pressure', workload: 'Department workload', similar_reports: 'Similar reports', historical_delay: 'Historical delay' };
export const factorBars = (arr, scale = 100, unit = '') => (arr || []).map((x) => html`<div class="factor"><div class="h"><span>${FACTOR[x.factor] || x.factor}</span><span class="mono">${(x.contribution * (scale === 1 ? 100 : 1)).toFixed(1)}${unit}</span></div><div class="bar"><i style="width:${Math.min(100, x.raw * 100)}%"></i></div><div class="small muted" style="margin-top:3px">${x.detail}</div></div>`);

export async function complaintDetail(el, { ctx, arg }) {
  const me = ctx.user, staff = STAFF(me), admin = me.role === 'admin', officer = me.role === 'officer';
  mount(el, skeleton(6));
  const load = async () => { const d = await api.get('/complaints/' + encodeURIComponent(arg)); draw(d.complaint); };
  const act = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg); await load(); ctx.refreshUser(); } catch (e) { toast(e.message, 'err'); } };
  const mine = (c) => officer && c.assignedOfficer && String(c.assignedOfficer.id) === String(me.id);

  function draw(c) {
    const closed = ['Resolved', 'Rejected', 'Withdrawn'].includes(c.status);
    const timeline = html`<div class="timeline">${(c.history || []).map((h, i, a) => html`<div class="tl ${i === a.length - 1 ? 'last' : ''}"><div class="w">${h.to}${h.from && h.from !== h.to ? html` <span class="muted small" style="font-weight:400">from ${h.from}</span>` : ''}</div><div class="n">${h.note || ''}</div><div class="small muted">${fmtDateTime(h.at)} · ${h.by}</div></div>`)}</div>`;
    const imgs = (arr) => arr && arr.length ? html`<div class="gallery">${arr.map((i) => html`<a href="${i.url}" target="_blank" rel="noopener"><img src="${i.url}" alt="${i.name}" loading="lazy"></a>`)}</div>` : '';
    const left = html`<div class="stack">
      <div class="card"><div class="row" style="margin-bottom:10px">${badge(c.status)}${staff ? badge(c.priority && c.priority.level) : ''}${c.overdue ? badge('Overdue') : ''}<span class="chip">${c.category}</span></div>
        <p style="white-space:pre-wrap">${c.description}</p>
        <dl class="kv" style="margin-top:16px"><dt>Location</dt><dd>${c.locationName}</dd><dt>Submitted</dt><dd>${fmtDateTime(c.createdAt)}${staff && c.citizen ? ' by ' + c.citizen.name : ''}</dd>
        <dt>Department</dt><dd>${c.department ? c.department.name : 'Awaiting routing'}</dd><dt>Officer</dt><dd>${c.assignedOfficer ? c.assignedOfficer.name : '—'}</dd>${c.deadline && !closed ? html`<dt>Target date</dt><dd>${fmtDate(c.deadline)}</dd>` : ''}</dl>
        ${c.images.length ? html`<h4 style="margin:18px 0 8px">Photographs</h4>${imgs(c.images)}` : ''}</div>
      <div class="card"><h3>Location</h3><div id="dmap" class="map sm"></div></div>
      ${c.resolution ? html`<div class="card"><h3>Resolution</h3><p>${c.resolution.description}</p>${c.resolution.actionsTaken ? html`<p class="muted small" style="margin-top:8px">Actions taken: ${c.resolution.actionsTaken}</p>` : ''}<p class="small muted" style="margin-top:6px">Resolved ${fmtDateTime(c.resolution.resolvedAt)}</p>${c.resolution.evidence.length ? html`<h4 style="margin:14px 0 8px">Evidence</h4>${imgs(c.resolution.evidence)}` : ''}</div>` : ''}
      <div class="card"><h3>Status timeline</h3>${timeline}</div>
      ${staff ? notesCard(c) : (c.publicNotes && c.publicNotes.length ? html`<div class="card"><h3>Updates from the municipal team</h3>${c.publicNotes.map((n) => html`<div style="margin-bottom:12px"><div>${n.text}</div><div class="small muted">${n.authorName} · ${fmtDateTime(n.at)}</div></div>`)}</div>` : '')}
    </div>`;
    const right = staff ? staffPanels(c, closed) : citizenPanels(c);
    mount(el, html`<div class="top"><div><a href="#/complaints" class="small">← Complaints</a><h1 style="margin-top:4px">${c.title}</h1><p class="sub mono">${c.id}</p></div></div><div class="grid g-main">${left}<div class="stack">${right}</div></div>`);
    wire(c);
    if (window.L) { const m = L.map('dmap', { scrollWheelZoom: false }).setView([c.lat, c.lon], 16); L.Icon.Default.imagePath = '/vendor/leaflet/images/'; L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(m); L.marker([c.lat, c.lon]).addTo(m); }
  }

  const notesCard = (c) => html`<div class="card"><h3>Investigation notes</h3>${(c.notes || []).length ? c.notes.map((n) => html`<div style="margin-bottom:12px"><div>${n.text}</div><div class="small muted">${n.authorName} · ${fmtDateTime(n.at)} ${n.action ? '· Action: ' + n.action : ''} ${n.public ? badge('Visible to citizen') : ''}</div></div>`) : html`<p class="muted small" style="margin-bottom:10px">No notes yet.</p>`}
    ${(admin || mine(c)) && !['Withdrawn'].includes(c.status) ? html`<div class="field" style="margin-top:8px"><textarea id="noteText" placeholder="Add an investigation note" style="min-height:70px"></textarea></div>
    <div class="row spread"><div class="row"><input class="input" id="noteAction" placeholder="Action taken (optional)" style="width:220px"><label class="small muted row" style="gap:5px"><input type="checkbox" id="notePub"> Share with citizen</label></div><button class="btn sm" id="addNote">Add note</button></div>` : ''}</div>`;

  function citizenPanels(c) {
    return html`${c.canEdit ? html`<div class="card"><h3>Your complaint</h3><p class="muted small" style="margin-bottom:10px">You can edit or withdraw while it is awaiting review.</p><div class="row"><button class="btn sec sm" id="edit">Edit details</button><button class="btn danger sm" id="withdraw">Withdraw</button></div></div>` : c.canWithdraw ? html`<div class="card"><button class="btn danger sm" id="withdraw">Withdraw complaint</button></div>` : ''}
      ${c.canReopen ? html`<div class="card"><h3>Is the problem fixed?</h3>${c.feedback ? html`<div class="alert ok">Thanks for your feedback: ${'★'.repeat(c.feedback.rating)}${c.feedback.comment ? ' — ' + c.feedback.comment : ''}</div>` : html`<div class="stars" id="stars">${[1, 2, 3, 4, 5].map((n) => html`<button type="button" data-n="${n}" aria-label="${n} stars">★</button>`)}</div><textarea id="fbText" placeholder="Share your experience (optional)" style="min-height:70px;margin:8px 0"></textarea><button class="btn sm" id="sendFb">Send feedback</button>`}<div style="margin-top:12px"><button class="btn danger sm" id="reopen">Not resolved — reopen</button></div></div>` : ''}
      <div class="card"><h3>What happens next</h3><p class="small muted">${{ 'Under Review': 'Our team is reviewing your report and will route it to the right department.', Assigned: 'Your complaint has been assigned and will be picked up shortly.', 'In Progress': 'An officer is working on this issue.', Resolved: 'The issue has been marked resolved.', Reopened: 'You reopened this complaint. It has been escalated for another look.', Rejected: 'This complaint could not be taken forward. See the timeline for the reason.', Withdrawn: 'You withdrew this complaint.' }[c.status] || ''}</p></div>`;
  }

  function staffPanels(c, closed) {
    const cl = c.classification || {};
    const dup = c.duplicate || {};
    return html`
      ${admin && !closed ? html`<div class="card"><h3>Assignment</h3><div class="field"><label>Department</label><select id="aDept"></select></div><div class="field"><label>Officer ${c.suggestedOfficer ? html`<span class="muted small">· suggested: ${c.suggestedOfficer.name} (${c.suggestedOfficer.openCount} open)</span>` : ''}</label><select id="aOff"></select></div>
        <div class="field"><label>Resolution deadline (days)</label><input class="input" id="aDays" type="number" min="1" max="90" placeholder="Department default"><span class="hint">Critical and High priority cases are capped at 2 and 4 days.</span></div>
        <button class="btn" id="assign" style="width:100%">${c.assignedOfficer ? 'Reassign' : 'Assign'}</button></div>` : ''}
      ${officer && !c.assignedOfficer && c.status === 'Assigned' ? html`<div class="card"><h3>Department pool</h3><p class="muted small" style="margin-bottom:10px">This complaint is waiting for an officer.</p><button class="btn" id="claim">Take this complaint</button></div>` : ''}
      ${(mine(c) || admin) && !closed ? html`<div class="card"><h3>Update</h3><div class="row"><button class="btn sec sm" data-st="In Progress">Mark in progress</button>${admin ? html`<button class="btn sec sm" data-st="Under Review">Under review</button><button class="btn danger sm" id="reject">Reject…</button>` : ''}<button class="btn sm" id="resolve">Resolve…</button></div></div>` : ''}
      ${c.status === 'Resolved' && admin ? html`<div class="card"><p class="small muted">Resolved. ${c.feedback ? 'Citizen rating: ' + c.feedback.rating + '/5.' : 'No feedback yet.'}</p></div>` : ''}
      <div class="card"><div class="card-h"><h3>Priority ${badge(c.priority.level)}</h3><span class="mono" style="font-size:1.3rem">${Math.round(c.priority.score)}<span class="muted small">/100</span></span></div>
        <p class="small" style="margin-bottom:12px">${c.priority.explanation || 'Not scored yet.'}</p>${factorBars(c.priority.contributions, 100, ' pts')}
        ${c.priority.contributions && c.priority.contributions.length ? '' : html`<p class="muted small">Scores appear once the intelligence service has analysed this complaint.</p>`}</div>
      <div class="card"><div class="card-h"><h3>Risk ${c.overdue ? badge('Overdue') : badge(c.risk.level)}</h3><span class="mono">${(c.risk.score * 100).toFixed(0)}<span class="muted small">/100</span></span></div><p class="small" style="margin-bottom:12px">${c.risk.explanation || ''}</p>${factorBars(c.risk.contributions, 1, ' pts')}</div>
      <div class="card"><div class="card-h"><h3>Classification</h3>${cl.provider ? html`<span class="badge">${cl.provider === 'gemini' ? 'Gemini' : 'Rule-based'}</span>` : ''}</div>
        ${cl.category ? html`<dl class="kv"><dt>Suggested</dt><dd>${cl.category} ${cl.confidence != null ? html`<span class="muted small">(${Math.round(cl.confidence * 100)}%)</span>` : ''}</dd><dt>Current</dt><dd>${c.category}${cl.userCorrected ? html` <span class="chip">corrected</span>` : ''}</dd>${cl.matchedTerms && cl.matchedTerms.length ? html`<dt>Key terms</dt><dd><div class="chips">${cl.matchedTerms.map((t) => html`<span class="chip">${t}</span>`)}</div></dd>` : ''}${cl.fallbackReason ? html`<dt>Note</dt><dd class="small muted">${cl.fallbackReason}</dd>` : ''}</dl>`
          : html`<p class="muted small">Not analysed yet.${c.analysisStatus === 'pending' && admin ? ' ' : ''}</p>`}
        ${!closed ? html`<div class="row" style="margin-top:12px"><select id="reclass" style="width:auto">${CATEGORIES.map((x) => html`<option ${x === c.category ? 'selected' : ''}>${x}</option>`)}</select><button class="btn sec sm" id="doReclass">Correct category</button></div>` : ''}
        ${c.imageAnalysis ? html`<h4 style="margin:16px 0 6px">Image analysis</h4>${c.imageAnalysis.available ? html`<p class="small">${c.imageAnalysis.description}</p><p class="small muted">Visible category: ${c.imageAnalysis.category || 'none detected'} · confidence ${Math.round((c.imageAnalysis.confidence || 0) * 100)}%</p>` : html`<p class="small muted">${c.imageAnalysis.reason || 'Not available.'}</p>`}` : ''}</div>
      <div class="card"><div class="card-h"><h3>Duplicate screening</h3>${dup.verdict && dup.verdict !== 'no_duplicate' ? badge(dup.verdict === 'duplicate' ? 'High' : 'Medium', '') : ''}</div>
        ${dup.matches && dup.matches.length ? html`${dup.matches.map((m) => html`<div style="margin-bottom:10px"><div class="row spread"><a href="#/complaint/${m.complaintId}">${m.complaintId}</a><span class="mono">${m.percent}%</span></div><div class="small">${m.title}</div><div class="small muted">${m.distanceM != null ? m.distanceM + ' m away · ' : ''}shared: ${(m.sharedTerms || []).slice(0, 4).join(', ')}</div></div>`)}
          ${dup.reviewed ? html`<div class="alert ok small">${dup.decision === 'confirm_duplicate' ? 'Linked to ' + dup.linkedTo + ' as a duplicate report.' : 'Reviewed: treated as a separate issue.'}</div>` : admin ? html`<div class="row"><select id="dupLink" style="width:auto">${dup.matches.map((m) => html`<option>${m.complaintId}</option>`)}</select><button class="btn sm" id="dupYes">Link as duplicate</button><button class="btn sec sm" id="dupNo">Not a duplicate</button></div><p class="small muted" style="margin-top:6px">Linking raises the area's report count; the complaint is never deleted.</p>` : ''}`
          : html`<p class="muted small">No similar complaints found.</p>`}
        ${(c.linkedReports || []).length ? html`<h4 style="margin:14px 0 6px">Reports linked to this one</h4>${c.linkedReports.map((l) => html`<div class="small"><a href="#/complaint/${l.complaintId}">${l.complaintId}</a> — ${l.title}</div>`)}` : ''}
        ${admin ? html`<button class="btn ghost sm" id="reanalyze" style="margin-top:10px">Re-run analysis</button>` : ''}</div>`;
  }

  async function wire(c) {
    const on = (id, fn) => { const n = document.getElementById(id); if (n) n.onclick = fn; };
    on('withdraw', async () => { if (await confirmBox('Withdraw complaint?', 'This closes the complaint. You can submit a new one later.', 'Withdraw', true)) act(() => api.post(`/complaints/${c._id}/withdraw`, {}), 'Complaint withdrawn'); });
    on('edit', () => { const m = modal('Edit complaint', html`<div class="field"><label>Title</label><input class="input" id="mT" value="${c.title}" maxlength="140"></div><div class="field"><label>Description</label><textarea id="mD" maxlength="3000">${c.description}</textarea></div><div class="field"><label>Location</label><input class="input" id="mL" value="${c.locationName}"></div><div class="row" style="justify-content:flex-end"><button class="btn" id="mS">Save</button></div>`); $('#mS', m.el).onclick = () => act(async () => { await api.patch(`/complaints/${c._id}`, { title: $('#mT', m.el).value, description: $('#mD', m.el).value, locationName: $('#mL', m.el).value }); m.close(); }, 'Changes saved'); });
    on('reopen', () => { const m = modal('Reopen complaint', html`<div class="field"><label>What is still wrong?</label><textarea id="mR" placeholder="Explain why the issue is not resolved"></textarea></div><div class="row" style="justify-content:flex-end"><button class="btn" id="mS">Reopen</button></div>`); $('#mS', m.el).onclick = () => act(async () => { await api.post(`/complaints/${c._id}/reopen`, { reason: $('#mR', m.el).value }); m.close(); }, 'Complaint reopened'); });
    let rating = 0; $$('#stars button').forEach((b) => (b.onclick = () => { rating = +b.dataset.n; $$('#stars button').forEach((x) => x.classList.toggle('on', +x.dataset.n <= rating)); }));
    on('sendFb', () => rating ? act(() => api.post(`/complaints/${c._id}/feedback`, { rating, comment: $('#fbText').value }), 'Thank you for your feedback') : toast('Please choose a star rating.', 'err'));
    if (!staff) return;
    on('addNote', () => act(() => api.post(`/complaints/${c._id}/notes`, { text: $('#noteText').value, action: $('#noteAction').value, public: $('#notePub').checked }), 'Note added'));
    on('claim', () => act(() => api.post(`/complaints/${c._id}/claim`, {}), 'Complaint assigned to you'));
    $$('[data-st]').forEach((b) => (b.onclick = () => act(() => api.post(`/complaints/${c._id}/status`, { status: b.dataset.st }), `Status set to ${b.dataset.st}`)));
    on('reject', () => { const m = modal('Reject complaint', html`<div class="field"><label>Reason (shared with the citizen)</label><textarea id="mR"></textarea></div><div class="row" style="justify-content:flex-end"><button class="btn danger" id="mS">Reject</button></div>`); $('#mS', m.el).onclick = () => act(async () => { await api.post(`/complaints/${c._id}/status`, { status: 'Rejected', note: $('#mR', m.el).value }); m.close(); }, 'Complaint rejected'); });
    on('resolve', () => {
      const m = modal('Mark as resolved', html`<div class="field"><label>How was it resolved?</label><textarea id="mD" placeholder="Describe the work completed"></textarea></div><div class="field"><label>Actions taken</label><input class="input" id="mA"></div><div class="field"><label>Evidence photos (up to 4)</label><input type="file" id="mF" accept="image/jpeg,image/png,image/webp" multiple></div><div class="row" style="justify-content:flex-end"><button class="btn" id="mS">Resolve</button></div>`, { wide: false });
      $('#mS', m.el).onclick = () => act(async () => { const fd = new FormData(); fd.append('description', $('#mD', m.el).value); fd.append('actionsTaken', $('#mA', m.el).value); [...$('#mF', m.el).files].forEach((f) => fd.append('evidence', f)); await api.form(`/complaints/${c._id}/resolve`, fd); m.close(); }, 'Complaint resolved');
    });
    on('doReclass', () => act(() => api.post(`/complaints/${c._id}/classification`, { category: $('#reclass').value }), 'Category updated'));
    on('reanalyze', () => act(() => api.post(`/complaints/${c._id}/reanalyze`, {}), 'Analysis refreshed'));
    on('dupYes', () => act(() => api.post(`/complaints/${c._id}/duplicate-review`, { decision: 'confirm_duplicate', linkedTo: $('#dupLink').value }), 'Linked as duplicate'));
    on('dupNo', () => act(() => api.post(`/complaints/${c._id}/duplicate-review`, { decision: 'not_duplicate' }), 'Marked as separate issue'));
    if (admin && document.getElementById('aDept')) {
      const [deps, users] = await Promise.all([api.get('/departments'), api.get('/admin/users?role=officer&status=active')]);
      const dSel = $('#aDept'), oSel = $('#aOff');
      dSel.innerHTML = deps.items.map((d) => `<option value="${d.id}" ${c.department && c.department.id === d.id ? 'selected' : ''}>${text(d.name)}</option>`).join('');
      const fill = () => { const list = users.items.filter((u) => u.department && u.department.id === dSel.value); oSel.innerHTML = '<option value="">Department pool (any officer)</option>' + list.map((u) => `<option value="${u.id}" ${c.assignedOfficer && c.assignedOfficer.id === u.id ? 'selected' : (!c.assignedOfficer && c.suggestedOfficer && c.suggestedOfficer.id === u.id ? 'selected' : '')}>${text(u.name)} · ${u.openAssigned} open</option>`).join(''); };
      dSel.onchange = fill; fill();
      on('assign', () => act(() => api.post(`/complaints/${c._id}/assign`, { department: dSel.value, officer: oSel.value || undefined, deadlineDays: $('#aDays').value || undefined }), 'Complaint assigned'));
    }
  }
  await load();
}
