// Pornirea workerului pe serverul AI (NU se pornește din acest PR: deploy-ul și secretele le aprobă owner-ul — worker/grafic-automat/README.md).
//   node worker/grafic-automat/main.mjs            bucla: preia o cerere, o procesează, apoi următoarea; coada goală → pauză
//   node worker/grafic-automat/main.mjs --o-data   o singură preluare (proba pe TEST), apoi iese
// Un singur proces (o cerere odată); SIGINT / SIGTERM → termină cererea curentă, apoi iese (nu lasă procese în urmă).
// Fișierul OPRIT (GRAFIC_FISIER_OPRIT, dat de lansator) e verificat înaintea fiecărei preluări, al fiecărei rezervări, chiar înaintea fiecărui HTTP
// și înaintea salvării rezultatului (P1-4). Codul de ieșire (P2-8): 0 = ok (inclusiv coada goală, întrebări, versiune salvată), 3 = oprit prin OPRIT,
// 1 = eșec operațional (preluare eșuată, cerere întreruptă, cerere închisă cu „eroare” din alt motiv decât OPRIT).
import { citesteConfig } from './config.mjs'
import { creeazaRpc, creeazaCoada, EroareRpc } from './rpc.mjs'
import { proceseazaCerere, semnalOprire } from './worker.mjs'

const jurnal = m => console.log(`${new Date().toISOString()} ${m}`)
const cfg = citesteConfig()
const coada = creeazaCoada(creeazaRpc({ url: cfg.url, cheieAnon: cfg.cheieAnon }), cfg.secret)
const oData = process.argv.includes('--o-data')
const oprit = semnalOprire(cfg.fisierOprit)
let opreste = false
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { opreste = true; jurnal(`${s}: se oprește după cererea curentă`) })
const dormi = ms => new Promise(r => { const t = setTimeout(r, ms); const v = setInterval(() => { if (opreste || oprit()) { clearTimeout(t); clearInterval(v); r() } }, 1000); setTimeout(() => clearInterval(v), ms + 10) })

jurnal(`pornit: ${cfg.lucrator}, model ${cfg.model}`)
while (!opreste) {
  if (oprit()) { jurnal('OPRIT: nu mai preiau nimic'); if (!process.exitCode) process.exitCode = 3; break }
  let cerere = null
  try { cerere = await coada.preia(cfg.lucrator) } catch (e) {
    jurnal(`preluare eșuată: ${e instanceof EroareRpc ? `${e.tip} ${e.status ?? ''} ${e.cod ?? ''}` : e?.message}`)
    if (oData) { process.exitCode = 1; break }   // P2-8: lansatorul vede eșecul (codul de ieșire), nu doar jurnalul
    await dormi(cfg.pauzaMs); continue
  }
  if (!cerere) { if (oData) { jurnal('coada e goală'); break } await dormi(cfg.pauzaMs); continue }
  jurnal(`preluat: cererea ${cerere.id} (licitația ${cerere.licitatie_id}, iterația ${cerere.iteratie}, mod ${cerere.mod})`)
  try {
    const r = await proceseazaCerere({ coada, cerere, model: cfg.model, apiKey: cfg.apiKey, jurnal, oprit })
    jurnal(`cererea ${cerere.id}: ${r.stare}${r.motiv ? ` (${r.motiv})` : ''}`)
    if (r.motiv === 'oprit_manual') { if (!process.exitCode) process.exitCode = 3 }
    else if (r.tip === 'eroare' || r.stare === 'eroare') process.exitCode = 1   // eșecul cererii nu se raportează „ok”
  } catch (e) {
    // eroare neclasificată (RPC necunoscut după reluări etc.): preluarea expiră în BD și cererea se reia sau se închide acolo (w_preia); nimic nu se ghicește aici
    process.exitCode = 1
    jurnal(`cererea ${cerere.id}: întreruptă (${e instanceof EroareRpc ? `${e.tip} ${e.status ?? ''} ${e.cod ?? ''}` : e?.name || 'eroare'}); preluarea expiră în BD`)
  }
  if (oData) break
}
jurnal('oprit')
