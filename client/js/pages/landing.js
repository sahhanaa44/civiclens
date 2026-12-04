import { html, raw, mount, $, $$, icon } from '../ui.js';
import { api } from '../api.js';

// ---- tiny client-side versions of the three engines, used only for the interactive illustrations ----
const STOP = new Set('the a an and or of to in on at is are was were be been it this that for with near by from has have had not no there very our their you your i we they as but so if then than into out up'.split(' '));
const tok = (t) => t.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
const BG = ['garbage not collected for days overflowing bin smell', 'streetlight not working dark road at night', 'water pipe leaking on the road wasted', 'drain blocked waterlogging after rain', 'broken footpath slabs missing unsafe for walking', 'large pothole dangerous for two wheelers on the road'];
function similarity(a, b) {
  const docs = [tok(a), tok(b), ...BG.map(tok)], N = docs.length;
  const df = {}; docs.forEach((d) => new Set(d).forEach((w) => { df[w] = (df[w] || 0) + 1; }));
  const vec = (d) => { const v = {}; d.forEach((w) => { v[w] = (v[w] || 0) + 1; }); Object.keys(v).forEach((w) => { v[w] = (1 + Math.log(v[w])) * (Math.log((1 + N) / (1 + df[w])) + 1); }); return v; };
  const va = vec(docs[0]), vb = vec(docs[1]);
  const dot = Object.keys(va).reduce((s, w) => s + (vb[w] ? va[w] * vb[w] : 0), 0);
  const na = Math.sqrt(Object.values(va).reduce((s, x) => s + x * x, 0)), nb = Math.sqrt(Object.values(vb).reduce((s, x) => s + x * x, 0));
  return { score: na && nb ? dot / (na * nb) : 0, shared: Object.keys(va).filter((w) => vb[w]) };
}
function dbscan(pts, eps, minPts) {
  const lab = new Array(pts.length).fill(undefined), near = (i) => pts.map((p, j) => (Math.hypot(p.x - pts[i].x, p.y - pts[i].y) <= eps ? j : -1)).filter((j) => j >= 0);
  let c = -1;
  pts.forEach((_, i) => {
    if (lab[i] !== undefined) return;
    const n = near(i); if (n.length < minPts) { lab[i] = -1; return; }
    c++; lab[i] = c; const q = [...n];
    while (q.length) { const j = q.pop(); if (lab[j] === -1) lab[j] = c; if (lab[j] !== undefined) continue; lab[j] = c; const nj = near(j); if (nj.length >= minPts) q.push(...nj); }
  });
  return lab;
}
const COL = ['#0f5f4e', '#b4842c', '#c2410c', '#1d4ed8', '#7c3aed', '#be185d', '#0e7490'];

const HERO_DOTS = (() => { const r = (s) => { s = Math.sin(s) * 10000; return s - Math.floor(s); }; const out = []; [[150, 170, 9], [330, 250, 12], [230, 380, 7]].forEach(([cx, cy, n], k) => { for (let i = 0; i < n; i++) out.push([cx + (r(k * 40 + i) - .5) * 70, cy + (r(k * 90 + i + 5) - .5) * 70]); }); for (let i = 0; i < 9; i++) out.push([40 + r(i * 7) * 420, 40 + r(i * 13 + 3) * 420]); return out; })();

export async function landing(el, ctx) {
  document.title = 'CivicLens - Civic issues, understood';
  const roads = '<path d="M0 120 C120 150 200 90 500 130 M0 300 C160 260 300 340 500 290 M110 0 C140 140 90 300 130 500 M340 0 C320 120 380 300 350 500" />';
  mount(el, html`<div class="lp">
  <nav class="topnav"><a class="brand" href="#/" style="padding:0"><span class="logo">${icon('pin')}</span>CivicLens</a><span class="sp"></span>
    <a class="l" href="#engines" data-s="engines">The engines</a><a class="l" href="#roles" data-s="roles">Who it's for</a>
    <a class="btn sec sm" href="#/login">Sign in</a><button class="btn sm" data-demo="admin">Launch live demo</button></nav>

  <header class="hero"><div>
    <span class="eyebrow">Civic issue intelligence</span>
    <h1>Every report, <em>understood</em> before it is read.</h1>
    <p class="lead">Citizens report a problem. CivicLens finds duplicates, spots emerging hotspots, ranks what matters most, hands it to the right officer, and keeps everyone informed until it is fixed.</p>
    <div class="cta"><button class="btn xl" data-demo="admin">${icon('spark')} Launch live demo</button><a class="btn sec xl" href="#/login">Sign in</a></div>
    <div class="proof"><div><b>3</b>analysis engines</div><div><b>~230</b>pre-loaded reports to explore</div><div><b>0</b>sign-up needed to look around</div></div>
  </div>
  <div class="stage" aria-hidden="true">
    <svg class="map" viewBox="0 0 500 500" preserveAspectRatio="xMidYMid slice"><g stroke="rgba(255,255,255,.14)" stroke-width="10" fill="none" stroke-linecap="round">${raw(roads)}</g><g stroke="rgba(255,255,255,.07)" stroke-width="1" fill="none">${raw(Array.from({ length: 10 }, (_, i) => `<path d="M${i * 50} 0V500M0 ${i * 50}H500"/>`).join(''))}</g>
      ${[[150, 170, 62, '#e0b15a'], [330, 250, 76, '#ff8a6b'], [230, 380, 52, '#7be0c3']].map(([x, y, r, c], i) => raw(`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" fill-opacity=".14" stroke="${c}" stroke-dasharray="4 5" stroke-opacity=".8"/><circle class="pulse" style="animation-delay:${i * .9}s" cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${c}" stroke-width="2"/>`))}
      ${HERO_DOTS.map(([x, y], i) => raw(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.2" fill="${i < 28 ? '#fff' : 'rgba(255,255,255,.4)'}"/>`))}</svg>
    <div class="float f1"><span class="t">Duplicate detected</span><b>87% match</b><span style="color:#6a756f">"Garbage heap near market"</span></div>
    <div class="float f2"><span class="t">Hotspot - DBSCAN</span><b>14 reports, growing</b><span style="color:#6a756f">Velachery main road</span></div>
    <div class="float f3"><span class="t">Priority score</span><b style="color:#b3261e">92 - Critical</b><span style="color:#6a756f">Assigned to K. Aravind</span></div>
  </div></header>

  <section id="engines"><div class="sec-h"><span class="eyebrow">The engines</span><h2>Three algorithms doing the heavy lifting</h2><p>Not black boxes. Each result comes with the reasoning behind it. Try them right here, in your browser.</p></div>
  <div class="lab-card"><div class="tabs3"><button data-t="dup" class="on">Duplicate detection<small>TF-IDF + cosine similarity</small></button><button data-t="db">Hotspot discovery<small>DBSCAN clustering</small></button><button data-t="pri">Priority scoring<small>Weighted, explainable</small></button></div><div id="labBody"></div></div></section>

  <section id="roles"><div class="sec-h"><span class="eyebrow">Built for three people</span><h2>One platform, three clear jobs</h2></div>
  <div class="roles">
    <div class="role"><div class="num">I</div><h3>Citizens</h3><ul><li>Report with a map pin and photos</li><li>See similar reports first and say "I'm affected too"</li><li>Follow every status change and get notified when it's fixed</li></ul></div>
    <div class="role"><div class="num">II</div><h3>Officers</h3><ul><li>A ranked priority queue, most urgent first</li><li>Every complaint in your department, with deadlines</li><li>Resolve with proof and the citizen is told instantly</li></ul></div>
    <div class="role"><div class="num">III</div><h3>Administrators</h3><ul><li>Hotspot map, duplicate review and analytics</li><li>Tune the algorithms and see the effect live</li><li>Assign a whole hotspot to one officer in one click</li></ul></div></div></section>

  <section><div class="sec-h"><span class="eyebrow">How it flows</span><h2>From report to resolution</h2></div>
  <div class="steps"><div class="step"><h4>Report</h4><p>Describe it, pin it, add photos.</p></div><div class="step"><h4>Analyse</h4><p>Category, duplicates and priority in seconds.</p></div><div class="step"><h4>Assign</h4><p>Routed to the least-loaded officer in the right department.</p></div><div class="step"><h4>Resolve</h4><p>The officer fixes it and uploads proof.</p></div><div class="step"><h4>Notify</h4><p>The citizen is told and can confirm or reopen.</p></div></div></section>

  <div class="band"><h2>See it with real-looking data</h2><p>Open the live demo to explore the dashboards, the hotspot map and the officer queue, with hundreds of reports already analysed.</p>
    <button class="btn xl sec" data-demo="admin" style="background:#fff;color:#0f5f4e">Launch live demo</button></div>
  <footer><span>CivicLens - civic issue intelligence</span><span><a href="#/login">Sign in</a> - <a href="#/register">Create a citizen account</a></span></footer></div>`);

  const go = async (btn) => {
    const label = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Opening...';
    try { await api.post('/auth/demo', { role: btn.dataset.demo }); await ctx.refreshUser(); ctx.navigate('/app'); }
    catch (e) { btn.disabled = false; btn.innerHTML = label; alert(e.message); }
  };
  $$('[data-demo]', el).forEach((b) => { b.onclick = () => go(b); });
  $$('[data-s]', el).forEach((a) => { a.onclick = (e) => { e.preventDefault(); document.getElementById(a.dataset.s).scrollIntoView({ behavior: 'smooth' }); }; });

  const body = $('#labBody', el);
  const tabs = { dup: dupLab, db: dbLab, pri: priLab };
  $$('.tabs3 button', el).forEach((b) => { b.onclick = () => { $$('.tabs3 button', el).forEach((x) => x.classList.toggle('on', x === b)); tabs[b.dataset.t](body); }; });
  dupLab(body);
}

function dupLab(body) {
  mount(body, html`<div class="lab-body"><div><h3>Is this the same problem?</h3><p class="muted small" style="margin:6px 0 12px">Two citizens describe a problem in different words. CivicLens weighs rare, meaningful words more heavily than common ones.</p>
    <label class="small muted">Report A</label><textarea id="a">Huge pothole on GST Road near Pallavaram flyover, two wheelers are slipping at night.</textarea>
    <label class="small muted">Report B</label><textarea id="b">Deep hole in the road beside the Pallavaram flyover is dangerous for bikes after dark.</textarea></div>
    <div style="display:flex;flex-direction:column;justify-content:center;gap:12px"><div class="small muted">Similarity</div><div class="big" id="pct">-</div><div class="bar-track"><div class="bar-fill" id="pbar" style="width:0"></div></div><div id="verdict" style="font-weight:600"></div><div><div class="small muted" style="margin-bottom:4px">Words that matched</div><div id="kws"></div></div></div></div>`);
  const run = () => {
    const r = similarity($('#a', body).value, $('#b', body).value), p = Math.round(r.score * 100);
    $('#pct', body).textContent = p + '%'; $('#pbar', body).style.width = p + '%';
    $('#verdict', body).textContent = p >= 55 ? 'Likely duplicate - merged for review' : p >= 30 ? 'Possible duplicate - flagged to the administrator' : 'Different problems - kept separate';
    $('#kws', body).innerHTML = r.shared.map((w) => `<span class="kw">${w}</span>`).join('') || '<span class="muted small">none</span>';
  };
  $$('textarea', body).forEach((t) => t.addEventListener('input', run)); run();
}

function dbLab(body) {
  const W = 520, H = 340; let pts = [];
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  [[120, 110, 16], [370, 120, 14], [250, 250, 12]].forEach(([cx, cy, n]) => { for (let i = 0; i < n; i++) pts.push({ x: cx + (rnd() - .5) * 70, y: cy + (rnd() - .5) * 60 }); });
  for (let i = 0; i < 10; i++) pts.push({ x: rnd() * W, y: rnd() * H });
  mount(body, html`<div class="lab-body"><div><svg id="cv" viewBox="0 0 ${W} ${H}" style="width:100%;border-radius:16px;background:var(--bg);border:1px solid var(--line2);cursor:crosshair"></svg><p class="small muted" style="margin-top:8px">Click the map to add reports.</p></div>
    <div style="display:flex;flex-direction:column;justify-content:center;gap:16px"><h3>Where are problems concentrating?</h3><p class="muted small">DBSCAN groups reports that sit close together and ignores one-off scatter. Change the two knobs and watch hotspots form.</p>
    <div><label class="small muted">Neighbourhood radius (eps): <b id="ev"></b> m</label><input type="range" id="eps" min="15" max="90" value="38"></div>
    <div><label class="small muted">Reports needed to form a hotspot (minPts): <b id="mv"></b></label><input type="range" id="mp" min="2" max="8" value="4"></div>
    <div id="sum" style="font-weight:600"></div><button class="btn sec sm" id="clr" style="align-self:flex-start">Clear all</button></div></div>`);
  const svg = $('#cv', body);
  const draw = () => {
    const eps = +$('#eps', body).value, mp = +$('#mp', body).value; $('#ev', body).textContent = eps * 10; $('#mv', body).textContent = mp;
    const lab = dbscan(pts, eps, mp), k = Math.max(-1, ...lab) + 1;
    svg.innerHTML = pts.map((p, i) => `<circle cx="${p.x}" cy="${p.y}" r="${lab[i] < 0 ? 4 : 5.5}" fill="${lab[i] < 0 ? '#9aa6a0' : COL[lab[i] % COL.length]}" opacity="${lab[i] < 0 ? .7 : .95}"/>`).join('');
    $('#sum', body).textContent = `${k} hotspot${k === 1 ? '' : 's'} found - ${lab.filter((l) => l < 0).length} isolated reports`;
  };
  svg.onclick = (e) => { const r = svg.getBoundingClientRect(); pts.push({ x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }); draw(); };
  $('#clr', body).onclick = () => { pts = []; draw(); };
  $$('input', body).forEach((i) => i.addEventListener('input', draw)); draw();
}

function priLab(body) {
  const F = [['severity', 'Severity of the issue', 0.9, .30], ['density', 'Other open reports nearby', .6, .20], ['recurrence', 'Keeps coming back', .5, .15], ['age', 'Days unresolved', .3, .15], ['impact', 'People affected', .8, .20]];
  mount(body, html`<div class="lab-body"><div style="display:flex;flex-direction:column;gap:14px"><h3>Why is this ranked first?</h3>${F.map(([k, l, v]) => html`<div><label class="small muted">${l}: <b id="v-${k}"></b></label><input type="range" min="0" max="100" value="${v * 100}" data-k="${k}"></div>`)}</div>
    <div style="display:flex;flex-direction:column;gap:14px;justify-content:center"><div class="row" style="gap:18px"><div class="ring" id="rg" style="width:110px;height:110px"><span id="sc" style="width:88px;height:88px;font-size:1.9rem;font-family:var(--serif)"></span></div><div><div class="small muted">Priority</div><div id="lv" style="font-size:1.5rem;font-family:var(--serif)"></div></div></div>
    <div id="cb" class="stack" style="gap:8px"></div></div></div>`);
  const run = () => {
    let total = 0; const rows = [];
    F.forEach(([k, l, , w]) => { const v = +$(`[data-k=${k}]`, body).value / 100; $(`#v-${k}`, body).textContent = Math.round(v * 100) + '%'; total += v * w; rows.push([l, v * w * 100]); });
    const s = Math.round(total * 100), lv = s >= 75 ? 'Critical' : s >= 55 ? 'High' : s >= 35 ? 'Medium' : 'Low', c = s >= 75 ? '#b3261e' : s >= 55 ? '#c2410c' : s >= 35 ? '#b4842c' : '#1d7a4b';
    $('#sc', body).textContent = s; $('#lv', body).textContent = lv; $('#lv', body).style.color = c; const rg = $('#rg', body); rg.style.setProperty('--v', s); rg.style.setProperty('--c', c);
    $('#cb', body).innerHTML = rows.map(([l, v]) => `<div><div class="row spread small"><span>${l}</span><b>+${v.toFixed(1)}</b></div><div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, v * 3.4)}%"></div></div></div>`).join('');
  };
  $$('input', body).forEach((i) => i.addEventListener('input', run)); run();
}
