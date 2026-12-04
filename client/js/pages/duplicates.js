import { api } from '../api.js';
import { html, mount, $, $$, icon, badge, ago, empty, skeleton, toast } from '../ui.js';

export async function duplicatesPage(el) {
  mount(el, skeleton());
  const d = await api.get('/complaints/duplicates/queue');
  const verdict = { duplicate: 'Likely duplicate', potential_duplicate: 'Possible duplicate' };
  mount(el, html`<div class="top"><div><h1>Duplicate review</h1><p class="sub">Reports the text-similarity engine thinks overlap with an earlier report. You make the final call.</p></div></div>
    ${d.items.length ? d.items.map((c) => html`<div class="card" style="margin-bottom:16px" data-id="${c._id}"><div class="row spread" style="margin-bottom:12px"><div class="row"><b>${c.id}</b>${badge(c.status)}<span class="trend ${c.verdict === 'duplicate' ? 'growing' : 'steady'}">${verdict[c.verdict] || c.verdict}</span></div><a class="small" href="#/complaint/${c.id}">Open</a></div>
      <div class="grid g2"><div><div class="small muted">This report</div><div style="font-weight:620">${c.title}</div><p class="small muted" style="margin-top:4px">${c.description}</p></div>
      <div class="stack" style="gap:12px">${c.matches.map((m) => html`<div style="padding:12px;border-radius:12px;background:var(--grey-s)"><div class="row spread"><b>${m.complaintId}</b><span style="font-family:var(--serif);font-size:1.5rem">${m.percent}%</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${m.percent}%"></div></div><div style="margin-top:8px;font-weight:600">${m.title}</div><p class="small muted">${m.description || ''}</p>
        <div class="small muted">${m.distanceM != null ? Math.round(m.distanceM) + ' m apart - ' : ''}${(m.sharedTerms || []).slice(0, 6).join(', ')}</div>
        <button class="btn sm" data-merge="${m.complaintId}" style="margin-top:8px">Merge into ${m.complaintId}</button></div>`)}</div></div>
      <div class="row" style="margin-top:12px"><button class="btn sec sm" data-distinct="1">These are different problems</button></div></div>`)
      : empty('Queue is clear', 'No reports are waiting for a duplicate decision.', 'check')}`);
  const decide = async (card, body, msg) => { try { await api.post(`/complaints/${card.dataset.id}/duplicate-review`, body); toast(msg); duplicatesPage(el); } catch (e) { toast(e.message, 'err'); } };
  $$('[data-merge]', el).forEach((b) => { b.onclick = () => decide(b.closest('.card[data-id]'), { decision: 'confirm_duplicate', linkedTo: b.dataset.merge }, 'Linked as duplicate'); });
  $$('[data-distinct]', el).forEach((b) => { b.onclick = () => decide(b.closest('.card[data-id]'), { decision: 'not_duplicate' }, 'Kept as separate'); });
}
