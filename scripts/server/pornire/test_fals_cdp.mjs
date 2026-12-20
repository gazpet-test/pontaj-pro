// test_fals_cdp.mjs - server CDP FALS pentru teste_pornire.ps1 (nu e Edge, nu deschide nimic real).
// node test_fals_cdp.mjs <port> <dosar>
//   GET /json/version -> {Browser}; GET /json/list -> <dosar>/pagini.json ([{type,url}]);
//   PUT /json/new?<url> -> adauga <url> in <dosar>/put.log (si in pagini.json, daca nu exista <dosar>/nu_adauga);
//        daca exista <dosar>/lent: raspunde abia dupa 15 s (clientul are timeout 10 s = rezultat ambiguu);
//   orice altceva -> 404 + o linie in <dosar>/altele.log (testele cer ca fisierul sa nu existe: nimic altceva atins).
// Asculta DOAR pe 127.0.0.1.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const [, , portS, dir] = process.argv;
const port = Number(portS);
if (!Number.isInteger(port) || !dir) { console.error('folosire: <port> <dosar>'); process.exit(2); }
const f = n => path.join(dir, n);
const citestePagini = () => { try { return JSON.parse(fs.readFileSync(f('pagini.json'), 'utf8')); } catch { return []; } };
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const trimite = (cod, o) => { res.writeHead(cod, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.method === 'GET' && u.pathname === '/json/version') return trimite(200, { Browser: 'Fals/1.0' });
  if (req.method === 'GET' && u.pathname === '/json/list') return trimite(200, citestePagini().map((p, i) => ({ id: 'T' + i, type: p.type || 'page', url: p.url, title: '' })));
  if (req.method === 'PUT' && u.pathname === '/json/new') {
    const tinta = decodeURIComponent(req.url.slice(req.url.indexOf('?') + 1));
    fs.appendFileSync(f('put.log'), tinta + '\n');
    if (!fs.existsSync(f('nu_adauga'))) { const p = citestePagini(); p.push({ type: 'page', url: tinta }); fs.writeFileSync(f('pagini.json'), JSON.stringify(p)); }
    const gata = () => trimite(200, { id: 'NOU', type: 'page', url: tinta });
    return fs.existsSync(f('lent')) ? setTimeout(gata, 15000) : gata();
  }
  fs.appendFileSync(f('altele.log'), `${req.method} ${u.pathname}\n`);
  trimite(404, {});
}).listen(port, '127.0.0.1', () => console.log('FALS_CDP_GATA ' + port));
