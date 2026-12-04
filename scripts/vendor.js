// Copies browser libraries and fonts from node_modules into client/vendor so the client folder is fully static
// (Vercel serves it directly; Express serves it too). Runs automatically after `npm install`.
const fs = require('fs'), path = require('path');
const nm = path.join(__dirname, '..', 'node_modules'), out = path.join(__dirname, '..', 'client', 'vendor');
const cp = (from, to) => { const src = path.join(nm, from); if (!fs.existsSync(src)) return false; fs.mkdirSync(path.dirname(path.join(out, to)), { recursive: true }); fs.cpSync(src, path.join(out, to), { recursive: true }); return true; };
const jobs = [['leaflet/dist', 'leaflet'], ['leaflet.markercluster/dist', 'markercluster'], ['chart.js/dist/chart.umd.js', 'chart/chart.umd.js']];
const fonts = [['@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'fonts/inter.woff2'], ['@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2', 'fonts/fraunces.woff2'], ['@fontsource-variable/fraunces/files/fraunces-latin-wght-italic.woff2', 'fonts/fraunces-italic.woff2']];
let n = 0; [...jobs, ...fonts].forEach(([a, b]) => { if (cp(a, b)) n++; });
if (n) console.log(`vendor: copied ${n} assets to client/vendor`);
