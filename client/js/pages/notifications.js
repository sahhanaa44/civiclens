import { api } from '../api.js';
import { html, mount, $, icon, ago, empty, skeleton, toast } from '../ui.js';

export async function notificationsPage(el, { ctx }) {
  mount(el, skeleton());
  const d = await api.get('/notifications');
  mount(el, html`<div class="top"><div><h1>Notifications</h1><p class="sub">${d.unread} unread</p></div>${d.unread ? html`<button class="btn sec" id="all">Mark all as read</button>` : ''}</div>
    <div class="card">${d.items.length ? d.items.map((n) => html`<div class="notif ${n.read ? '' : 'unread'}" data-id="${n._id}" data-c="${n.complaintId || ''}"><div style="flex:1"><div style="font-weight:${n.read ? 500 : 650}">${n.title}</div><div class="muted small">${n.message}</div></div><div class="small muted nowrap">${ago(n.createdAt)}</div></div>`) : empty('You are all caught up', 'Updates about your complaints will appear here.', 'bell')}</div>`);
  const all = $('#all'); if (all) all.onclick = async () => { await api.post('/notifications/read-all'); notificationsPage(el, { ctx }); };
  el.addEventListener('click', async (e) => { const n = e.target.closest('.notif'); if (!n) return; await api.post(`/notifications/${n.dataset.id}/read`).catch(() => {}); if (n.dataset.c) ctx.navigate('/complaint/' + n.dataset.c); else n.classList.remove('unread'); });
}
