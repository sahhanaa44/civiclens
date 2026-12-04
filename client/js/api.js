export class ApiError extends Error { constructor(m, status, data) { super(m); this.status = status; this.data = data; } }
function wake(on) {
  let el = document.getElementById('wake');
  if (on && !el) { el = document.createElement('div'); el.id = 'wake'; el.innerHTML = '<span class="spin"></span> Waking the server up - the first request after a quiet period can take up to a minute.'; document.body.appendChild(el); }
  else if (!on && el) el.remove();
}
async function req(method, url, body, isForm) {
  const opts = { method, headers: { 'X-Requested-With': 'CivicLens' }, credentials: 'same-origin' };
  if (body !== undefined) { if (isForm) opts.body = body; else { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); } }
  let res;
  const slow = setTimeout(() => wake(true), 3500);   // free hosting sleeps when idle; tell people why the first request is slow
  try { res = await fetch('/api' + url, opts); } catch (e) { throw new ApiError('Cannot reach the server. Check your connection and try again.', 0); }
  finally { clearTimeout(slow); wake(false); }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw new ApiError((data && data.error) || `Request failed (${res.status})`, res.status, data);
  return data;
}
export const api = {
  get: (u) => req('GET', u), post: (u, b) => req('POST', u, b ?? {}), put: (u, b) => req('PUT', u, b), patch: (u, b) => req('PATCH', u, b), del: (u) => req('DELETE', u),
  form: (u, fd) => req('POST', u, fd, true),
};
export const qs = (o) => { const p = new URLSearchParams(); Object.entries(o).forEach(([k, v]) => v !== '' && v != null && p.set(k, v)); const s = p.toString(); return s ? '?' + s : ''; };
