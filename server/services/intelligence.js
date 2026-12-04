const config = require('../config');
class IntelligenceUnavailable extends Error {
  constructor(msg, status) { super(msg); this.name = 'IntelligenceUnavailable'; this.status = status; }
}
async function call(path, body, { method = 'POST', timeoutMs } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs || config.intelligence.timeoutMs);
  try {
    const res = await fetch(config.intelligence.url + path, {
      method, signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', ...(config.intelligence.key ? { 'X-Intelligence-Key': config.intelligence.key } : {}) },
      body: method === 'GET' ? undefined : JSON.stringify(body || {}),
    });
    if (!res.ok) throw new IntelligenceUnavailable(`Intelligence service returned ${res.status}`, res.status);
    return await res.json();
  } catch (e) {
    if (e instanceof IntelligenceUnavailable) throw e;
    throw new IntelligenceUnavailable(e.name === 'AbortError' ? 'Intelligence service timed out' : 'Intelligence service is not reachable');
  } finally { clearTimeout(t); }
}
async function health() {
  try { return { online: true, ...(await call('/health', null, { method: 'GET', timeoutMs: 2500 })) }; } catch (e) { return { online: false, reason: e.message }; }
}
module.exports = { call, health, IntelligenceUnavailable };
