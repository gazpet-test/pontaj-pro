// test_fals_cdp.mjs - server CDP FALS pentru teste_pornire.ps1 (nu e Edge, nu deschide nimic real).
// node test_fals_cdp.mjs <port> <dosar>
//   GET /json/version -> {Browser}; GET /json/list -> <dosar>/pagini.json ([{type,url}]), sau HTTP 500 daca exista <dosar>/eroare;
//   orice altceva -> 404 + o linie in <dosar>/altele.log (testele cer ca fisierul sa nu existe: verificarea nu face nimic in afara de GET).
// Asculta DOAR pe 127.0.0.1.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const [, , portS, dir] = process.argv;
const port = Number(portS);
if (!Number.isInteger(port) || !dir) { console.error('folosire: <port> <dosar>'); process.exit(2); }
const f = n => path.join(dir, n);
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const trimite = (cod, o) => { res.writeHead(cod, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.method === 'GET' && u.pathname === '/json/version') return trimite(200, { Browser: 'Fals/1.0' });
  if (req.method === 'GET' && u.pathname === '/json/list') {
    if (fs.existsSync(f('eroare'))) return trimite(500, { eroare: 'fals' });
    let p = []; try { p = JSON.parse(fs.readFileSync(f('pagini.json'), 'utf8')); } catch {}
    return trimite(200, p.map((x, i) => ({ id: 'T' + i, type: x.type || 'page', url: x.url, title: '' })));
  }
  fs.appendFileSync(f('altele.log'), `${req.method} ${u.pathname}\n`);
  trimite(404, {});
}).listen(port, '127.0.0.1', () => console.log('FALS_CDP_GATA ' + port));
