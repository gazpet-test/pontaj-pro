// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: „Partajare” din telefon (Android, aplicația instalată), partea paginii, fără React.
// Drumul: meniul Partajare → POST pe /chat/partajare-primire → service worker-ul (public/sw.js) pune fișierele + textul într-un depozit
// local temporar (Cache Storage, un cache pe partajare, id aleator) → 303 spre /chat/partajare?id=<id> → pagina de alegere
// (ChatPartajare.jsx) citește depozitul de aici, omul alege O conversație și apasă Trimite (căile existente ale motorului).
// Numele și limitele sunt ACELEAȘI cu ale service worker-ului (testul de paritate din sw.test.js le compară).
// EXPEDIEREA (după Trimite, L04 / L05): întâi se scrie în depozit contul, conversația aleasă, textul final și câte un client_id STABIL pentru
// text și pentru fiecare fișier (derivate din id-ul partajării: aceleași în orice filă și la orice reîncărcare). Abia apoi elementele intră
// în motor, cu ACELE chei. Depozitul rămâne până când fiecare element e confirmat de server (sau refuzat sigur / scos de om); la pornirea
// chat-ului cu același cont, expedierile neterminate se reiau în conversația aleasă, cu aceleași chei: ce a ajuns deja se recunoaște
// pe server (sender_id + client_id, calea unică), nu se dublează. O expediere se ține 24 de ore: atunci elementele netrimise se retrag
// din motor (cele cu o cerere pe drum / rezultat neștiut se lămuresc întâi), depozitul se șterge și omul află ce nu a fost confirmat (o cerere
// pierdută la reîncărcare sau coada golită la pornire mai poate ajunge: anunțul cere verificarea în conversație, nu afirmă „netrimis”).
// O singură filă lucrează pe o partajare (Web Locks). Fără Web Locks nu se începe, nu se reia, nu se expiră și nu se renunță la nimic.
// Siguranța: depozitul neales se șterge la Renunță, la ieșirea din cont și după o oră (cel mult 3 nealese, service worker-ul); contul
// logat la partajare e notat în depozit (marcajul scris aici de pagină), iar alt cont nu-l vede.
// iPhone-ul nu are „share_target”: nimic de aici nu se arată acolo.
// ════════════════════════════════════════════════════════════════════════════
import { TIPURI_DOCUMENT, MARIME_MAXIMA_DOCUMENT, verificaDocument, imagineCaPoza, formatMarime } from './chatDocumente.js'
import { MARIME_MAXIMA_POZA } from './chatMotor.js'

export const PARTAJARE_PREFIX = 'gazpet-partajare-'          // toate cache-urile „Partajare” (depozitele + marcajul contului)
export const PARTAJARE_PRIMIRE = '/chat/partajare-primire'
export const PARTAJARE_PAGINA = '/chat/partajare'
export const PARTAJARE_DEPOZIT = 'gazpet-partajare-d-'
export const PARTAJARE_CONT = 'gazpet-partajare-cont'
export const PARTAJARE_CHEIE_DATE = '/chat/__partajare/date'
export const PARTAJARE_CHEIE_FISIER = '/chat/__partajare/f/'
export const PARTAJARE_CHEIE_CONT = '/chat/__partajare/cont'
export const PARTAJARE_CHEIE_EXPEDIERE = '/chat/__partajare/expediere'
export const PARTAJARE_MAX_FISIERE = 10
export const PARTAJARE_MAX_OCTETI = 26214400
export const PARTAJARE_MAX_TEXT = 4000
export const PARTAJARE_DURATA_MS = 3600000                    // partajarea nealeasă: o oră
export const PARTAJARE_EXPEDIERE_MS = 86400000                // expedierea neterminată (după Trimite): 24 de ore, apoi mesaj + ștergere
export const PARTAJARE_PASTRARE_MS = 604800000                // plafonul service worker-ului pentru o expediere nereluată (7 zile)
export const PARTAJARE_MAX_NEALESE = 3
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// tipurile primite la Partajare (manifestul): documentele agrafei (extensii + tipuri, ca ACCEPT_DOCUMENTE) + orice imagine
export const ACCEPT_PARTAJARE = Object.freeze([
  ...Object.keys(TIPURI_DOCUMENT).map(e => '.' + e),
  ...new Set(Object.values(TIPURI_DOCUMENT)),
  'application/x-zip-compressed',
  'image/*',
])

export const idPartajareValid = id => typeof id === 'string' && UUID.test(id)
const cachesImplicit = () => { try { return globalThis.caches || null } catch { return null } }
const locksImplicit = () => { try { const l = globalThis.navigator?.locks; return l && typeof l.request === 'function' ? l : null } catch { return null } }
const json = async (c, k) => { const r = await c.match(k); return r ? r.json() : null }
const scrieJson = (c, k, v) => c.put(k, new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } }))
const contDin = uid => String(uid || '').toLowerCase()
export const lacatPartajare = id => `gazpet-partajare:${id}`

/** marcajul contului logat (citit de service worker la partajare); fără Cache Storage = nimic */
export async function marcheazaCont(uid, caches = cachesImplicit()) {
  if (!caches || !idPartajareValid(contDin(uid))) return false
  try {
    const c = await caches.open(PARTAJARE_CONT)
    await scrieJson(c, PARTAJARE_CHEIE_CONT, { cont: contDin(uid) })
    return true
  } catch { return false }
}
export async function stergeMarcajCont(caches = cachesImplicit()) {
  if (!caches) return
  try { await caches.delete(PARTAJARE_CONT) } catch { /* nimic */ }
}
/** ieșirea din cont: toate depozitele (și expedierile netrimise; omul a fost întrebat înainte) + marcajul */
export async function stergeToatePartajarile(caches = cachesImplicit()) {
  if (!caches) return
  try {
    for (const n of await caches.keys()) if (n.startsWith(PARTAJARE_DEPOZIT) || n === PARTAJARE_CONT) await caches.delete(n)
  } catch { /* nimic */ }
}
export async function stergePartajare(id, caches = cachesImplicit()) {
  if (!caches || !idPartajareValid(id)) return
  try { await caches.delete(PARTAJARE_DEPOZIT + id) } catch { /* nimic */ }
}

/** o partajare e încă valabilă la `acum`: creată acum mai puțin de o oră (nu din viitor) — aceeași regulă ca în service worker */
export const partajareValabila = (creat, acum) => Number.isSafeInteger(creat) && creat <= acum + 60000 && acum - creat < PARTAJARE_DURATA_MS
/** expedierea începută la `trimis` se mai reia la `acum` (sub 24 de ore, nu din viitor) */
export const expediereValabila = (trimis, acum) => Number.isSafeInteger(trimis) && trimis <= acum + 60000 && acum - trimis < PARTAJARE_EXPEDIERE_MS

/** forma completă a expedierii scrise la Trimite (altceva = nu se reia și nu se arată) */
export function expediereValida(e) {
  if (!e || typeof e !== 'object' || e.v !== 1) return false
  if (!idPartajareValid(e.cont) || !(Number.isSafeInteger(e.chatId) && e.chatId > 0) || !Number.isSafeInteger(e.trimis)) return false
  if (e.text !== null && !(e.text && idPartajareValid(e.text.cid) && typeof e.text.continut === 'string' && e.text.continut.trim())) return false
  if (!Array.isArray(e.fisiere) || e.fisiere.length > PARTAJARE_MAX_FISIERE) return false
  if (!e.fisiere.every(f => f && Number.isSafeInteger(f.n) && f.n >= 0 && (f.fel === 'poza' || f.fel === 'document') && idPartajareValid(f.cid))) return false
  return !!e.gata && typeof e.gata === 'object' && !Array.isArray(e.gata)
}

/**
 * client_id-ul unui element al partajării: SHA-256 din id-ul ei aleator (neghicibil) + eticheta elementului ('text', 'f/<n>'), în forma unui
 * UUID. Stabilit O SINGURĂ dată pe partajare, fără nicio scriere: orice filă și orice reîncărcare obțin aceeași cheie, deci serverul
 * oprește dublura chiar și fără Web Locks. Fără SHA-256 în browser = eroare (nu se trimite nimic).
 */
export async function clientIdPartajare(id, eticheta, subtle = globalThis.crypto?.subtle) {
  if (!idPartajareValid(id) || !subtle) throw new Error('chei de trimitere indisponibile')
  const h = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(`gazpet-partajare|${id}|${eticheta}`))).slice(0, 16)
  h[6] = (h[6] & 15) | 64; h[8] = (h[8] & 63) | 128
  const x = Array.from(h, b => b.toString(16).padStart(2, '0')).join('')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`
}

/** expedierea de scris la Trimite: contul, conversația aleasă, textul final, cheile; fisiere = [{ n, fel: 'poza' | 'document' }] */
export async function expediereNoua(id, { uid, chatId, text = '', fisiere = [], acum = Date.now() }) {
  return {
    v: 1, cont: contDin(uid), chatId, trimis: acum,
    text: text ? { cid: await clientIdPartajare(id, 'text'), continut: text } : null,
    fisiere: await Promise.all(fisiere.map(async f => ({ n: f.n, fel: f.fel, cid: await clientIdPartajare(id, 'f/' + f.n) }))),
    gata: {},
  }
}

// fișierele depozitului, copiate în memorie (File)
async function fisiereDin(c, d) {
  const fisiere = []
  for (const el of d.fisiere.slice(0, PARTAJARE_MAX_FISIERE)) {
    const marime = Number(el?.marime)
    const x = { n: Number(el?.n), nume: String(el?.nume ?? ''), tip: String(el?.tip ?? ''), marime: Number.isFinite(marime) ? marime : 0, fisier: null }
    if (el?.salvat === true) {
      const rf = await c.match(PARTAJARE_CHEIE_FISIER + x.n)
      if (rf) x.fisier = new File([await rf.arrayBuffer()], x.nume, { type: x.tip })
    }
    fisiere.push(x)
  }
  return fisiere
}

/**
 * Citește depozitul unei partajări pentru contul `uid`. Fișierele se copiază în memorie (File).
 * { stare: 'ok', creat, titlu, text, url, fisiere: [{ n, nume, tip, marime, fisier: File | null }], peste }
 * | { stare: 'trimisa', chatId } (Trimite a fost deja apăsat de acest cont: expedierea se reia singură)
 * | { stare: 'lipsa' } (id greșit / inexistent / alt cont) | { stare: 'expirat' } | { stare: 'incomplet' } | { stare: 'eroare' } (Cache Storage indisponibil / citire eșuată)
 * Expirat, incomplet, alt cont (înainte de Trimite): depozitul se șterge. O expediere a altui cont nu se arată și nu se atinge.
 */
export async function citestePartajare(id, uid, { caches = cachesImplicit(), acum = Date.now() } = {}) {
  if (!idPartajareValid(id)) return { stare: 'lipsa' }
  if (!caches) return { stare: 'eroare' }
  const nume = PARTAJARE_DEPOZIT + id
  try {
    if (!(await caches.has(nume))) return { stare: 'lipsa' }
    const c = await caches.open(nume)
    const exp = await json(c, PARTAJARE_CHEIE_EXPEDIERE)
    if (exp != null) return expediereValida(exp) && exp.cont === contDin(uid) ? { stare: 'trimisa', chatId: exp.chatId } : { stare: 'lipsa' }
    const d = await json(c, PARTAJARE_CHEIE_DATE)
    const sterge = async stare => { await caches.delete(nume).catch(() => {}); return { stare } }
    if (!d || typeof d !== 'object' || d.v !== 1) return sterge('incomplet')
    if (!partajareValabila(d.creat, acum)) return sterge('expirat')
    // contul de la partajare (dacă era cunoscut) trebuie să fie cel logat acum; altfel nu se arată nimic (și nu se spune de ce)
    if (d.cont != null && String(d.cont).toLowerCase() !== contDin(uid)) return sterge('lipsa')
    if (d.complet !== true || !Array.isArray(d.fisiere)) return sterge('incomplet')
    const text = v => (typeof v === 'string' ? v.slice(0, PARTAJARE_MAX_TEXT) : '')
    return { stare: 'ok', creat: d.creat, titlu: text(d.titlu), text: text(d.text), url: text(d.url), fisiere: await fisiereDin(c, d), peste: Number.isSafeInteger(d.peste) && d.peste > 0 ? d.peste : 0 }
  } catch { return { stare: 'eroare' } }
}

/**
 * Textul de propus în câmpul mesajului: titlul, textul și linkul partajate, fără repetări (Android pune des linkul și în „text”, iar
 * titlul paginii și la început). O bucată cuprinsă în alta se scoate; ordinea rămâne titlu, text, link.
 */
export function textPropus({ titlu, text, url } = {}) {
  const parti = []
  for (const p of [titlu, text, url].map(x => String(x ?? '').trim()).filter(Boolean)) {
    if (parti.some(q => q.includes(p))) continue
    for (let i = parti.length - 1; i >= 0; i--) if (p.includes(parti[i])) parti.splice(i, 1)
    parti.push(p)
  }
  return parti.join('\n')
}

/**
 * Ce se poate trimite din fișierul primit (verificările sincrone, aceleași ca la agrafă): o imagine → poză (max. 8 MB),
 * altfel document din lista pozitivă (max. 25 MB). { ok, fel: 'poza' | 'document', fisier, motiv }
 */
export function clasificaFisier(el, { docSuport = null } = {}) {
  if (!el?.fisier) {
    if (el?.marime > PARTAJARE_MAX_OCTETI) return { ok: false, motiv: `Fișierul e prea mare (${formatMarime(el.marime)}); se pot trimite cel mult 25 MB.` }
    if (!(el?.marime > 0)) return { ok: false, motiv: 'Fișierul e gol.' }
    return { ok: false, motiv: 'Fișierul nu a ajuns întreg; partajează-l din nou.' }
  }
  const poza = imagineCaPoza(el.fisier)
  if (poza) {
    if (poza.size > MARIME_MAXIMA_POZA) return { ok: false, motiv: 'Imaginea e prea mare (max. 8 MB).' }
    return { ok: true, fel: 'poza', fisier: poza }
  }
  const v = verificaDocument(el.fisier)
  if (!v.ok) return v
  if (docSuport === false) return { ok: false, motiv: 'Documentele nu sunt încă disponibile.' }
  if (v.marime > MARIME_MAXIMA_DOCUMENT) return { ok: false, motiv: 'Fișierul e prea mare (max. 25 MB).' }
  return { ok: true, fel: 'document', fisier: el.fisier }
}

// ─── o singură filă pe o partajare: Web Locks („ifAvailable”: ocupat = altă filă lucrează pe ea). Fără un lacăt REAL (Web Locks lipsă,
// sau cererea lacătului aruncă înainte să pornească funcția) nu se lucrează deloc pe partajare: 'fara_lacat' = nimic scris, nimic
// trimis, nimic șters (fără lacăt, „prima scriere câștigă” nu se poate garanta; Chrome-ul care oferă „Partajare” are Web Locks) ───
async function cuLacat(locks, id, fn) {
  if (!locks || typeof locks.request !== 'function') return 'fara_lacat'
  let pornit = false
  try {
    return await locks.request(lacatPartajare(id), { ifAvailable: true }, l => { if (!l) return 'ocupat'; pornit = true; return fn() })
  } catch (e) {
    if (pornit) throw e
    return 'fara_lacat'                           // lacătele nu merg în acest context
  }
}

/** Renunță (înainte de Trimite): depozitul se șterge; dacă Trimite a fost deja apăsat (altă filă) → 'deja', nimic șters; fără lacăt → 'fara_lacat' */
export async function renuntaPartajare(id, { caches = cachesImplicit(), locks = locksImplicit() } = {}) {
  if (!caches || !idPartajareValid(id)) return 'lipsa'
  try {
    return await cuLacat(locks, id, async () => {
      const nume = PARTAJARE_DEPOZIT + id
      if (!(await caches.has(nume))) return 'lipsa'
      if ((await json(await caches.open(nume), PARTAJARE_CHEIE_EXPEDIERE)) != null) return 'deja'
      await caches.delete(nume)
      return 'ok'
    })
  } catch { return 'eroare' }
}

// starea unui element în motor: null = încă în lucru; 'iesit' = nu mai e acolo (confirmat de server sau scos de om);
// 'refuzat' = refuz sigur (eșuat) / rezultat pe care îl decide omul în conversație (necunoscut, fără client_id)
function stareElement(st, cid, fel) {
  const x = (fel === 'text' ? st.coada : fel === 'poza' ? st.imagini : st.documente).find(e => e.client_id === cid)
  if (!x) return 'iesit'
  return x.stare === 'esuat' || x.stare === 'necunoscut' ? 'refuzat' : null
}
// așteptarea confirmărilor: până când fiecare element e confirmat / refuzat ('gata'), motorul se oprește ('oprit') sau trece termenul de
// 24 de ore ('termen'). Termenul se verifică la fiecare schimbare a motorului și la fiecare secundă, nu doar la pornire / revenire
function asteaptaTerminare(motor, asteptate, laTerminat, ceas, termen) {
  const sI = ceas.setInterval || ((f, ms) => setInterval(f, ms)), cI = ceas.clearInterval || (t => clearInterval(t))
  const acum = ceas.acum || (() => Date.now())
  return new Promise(res => {
    const ramase = new Map(asteptate.map(x => [x.cid, x.fel]))
    let terminat = false, dezab = null, t = null
    const fin = r => { if (terminat) return; terminat = true; try { dezab?.() } catch { /* nimic */ } if (t != null) cI(t); res(r) }
    const verifica = () => {
      if (terminat) return
      if (motor.esteOprit?.()) { fin('oprit'); return }        // ieșire din cont / pagină închisă: se reia la următoarea pornire
      const st = motor.stare()
      for (const [cid, fel] of [...ramase]) { const s = stareElement(st, cid, fel); if (s) { ramase.delete(cid); laTerminat(cid, s) } }
      if (!ramase.size) fin('gata')
      else if (acum() >= termen) fin('termen')
    }
    dezab = motor.aboneaza(verifica)
    t = sI(verifica, 1000)
    verifica()
  })
}

// pauza între două runde de retragere (1 s, apoi dublată până la 30 s): un element în zbor se lămurește repede, unul „necunoscut”
// (fără internet) nu trebuie întrebat pe server la fiecare schimbare a motorului
function pauza(ceas, ms) {
  const sT = ceas.setTimeout || ((f, x) => setTimeout(f, x))
  return new Promise(res => { sT(res, ms) })
}

const elementeExpediere = exp => [...(exp.text ? [{ cid: exp.text.cid, fel: 'text' }] : []), ...exp.fisiere.map(f => ({ cid: f.cid, fel: f.fel }))]

/**
 * Expirarea (24 de ore de la Trimite), DOAR cu lacătul partajării ținut: fiecare element încă deschis se RETRAGE din motor (motor.retrage)
 * înainte ca depozitul să se șteargă. 'retras' = sigur netrimis și nu mai poate pleca (se numără în mesajul pentru om); 'iesit' / 'refuzat'
 * = închise, nu se numără; 'in_zbor' / 'necunoscut' = NU se abandonează și nu se numără: se așteaptă lămurirea (motorul le reia cu
 * aceeași cheie, serverul recunoaște dublura), depozitul rămâne până atunci. Fiecare rezultat se notează în depozit (o reluare după
 * închidere continuă de unde a rămas). 'gata' = toate închise | 'oprit' = motorul s-a oprit (se reia la pornire).
 */
async function retrageTot({ motor, exp, gata, noteaza, ceas }) {
  let ramase = elementeExpediere(exp).filter(x => !gata[x.cid])
  let ms = 1000
  while (ramase.length) {
    if (motor.esteOprit?.()) return 'oprit'
    const inca = []
    for (const x of ramase) {
      let r
      try { r = await motor.retrage(x.cid, x.fel) } catch { r = 'necunoscut' }
      if (motor.esteOprit?.()) return 'oprit'
      if (r === 'retras' || r === 'iesit' || r === 'refuzat') noteaza(x.cid, r)
      else inca.push(x)
    }
    ramase = inca
    if (ramase.length) { await pauza(ceas, ms); ms = Math.min(ms * 2, 30000) }
  }
  return 'gata'
}

// cine află de expedierile expirate (ecranul chat-ului): pe motor, ca anunțul să ajungă și când expiră fila care a apăsat Trimite
const ascultatoriExpirare = new WeakMap()
/** f({ id, chatId, trimis, ramase }) la fiecare expediere expirată cu elemente sigur netrimise; întoarce dezabonarea */
export function aboneazaExpirari(motor, f) {
  if (!motor || typeof f !== 'function') return () => {}
  let s = ascultatoriExpirare.get(motor)
  if (!s) { s = new Set(); ascultatoriExpirare.set(motor, s) }
  s.add(f)
  return () => { s.delete(f) }
}
function anuntaExpirata(motor, x) {
  for (const f of [...(ascultatoriExpirare.get(motor) || [])]) { try { f(x) } catch { /* ecranul a plecat */ } }
}

async function expediaza({ motor, uid, id, noua, caches, laInscriere, ceas }) {
  const acum = ceas.acum || (() => Date.now())
  const nume = PARTAJARE_DEPOZIT + id
  if (!(await caches.has(nume))) return 'lipsa'
  // același obiect până la capăt: o scriere de după ștergerea depozitului (ieșire din cont) nu-l mai reînvie sub nume
  const c = await caches.open(nume)
  const d = await json(c, PARTAJARE_CHEIE_DATE)
  let exp = await json(c, PARTAJARE_CHEIE_EXPEDIERE)
  if (noua) {
    // prima scriere câștigă: lacătul e ținut (fără el nu se ajunge aici), deci o expediere existentă = deja trimisă (altă filă / dublu-clic)
    if (exp != null) return 'deja'
    if (!d || d.complet !== true) return 'lipsa'
    await scrieJson(c, PARTAJARE_CHEIE_EXPEDIERE, noua)
    exp = noua
  }
  if (!expediereValida(exp) || exp.cont !== uid || !d || d.complet !== true || !Array.isArray(d.fisiere)) return 'lipsa'
  const gata = { ...exp.gata }
  let scriere = Promise.resolve()
  const noteaza = (cid, cum) => {
    gata[cid] = cum
    const e = { ...exp, gata: { ...gata } }
    scriere = scriere.then(() => scrieJson(c, PARTAJARE_CHEIE_EXPEDIERE, e)).catch(() => {})
  }
  // expirarea: întâi retragerea din motor, abia apoi ștergerea depozitului și anunțul (doar elementele SIGUR netrimise)
  const expira = async () => {
    const r = await retrageTot({ motor, exp, gata, noteaza, ceas })
    await scriere
    if (r !== 'gata') return r
    await caches.delete(nume)
    const ramase = elementeExpediere(exp).filter(x => gata[x.cid] === 'retras').length
    if (ramase > 0) anuntaExpirata(motor, { id, chatId: exp.chatId, trimis: exp.trimis, ramase })
    return 'expirat'
  }
  if (!expediereValabila(exp.trimis, acum())) return expira()
  // înscrierea în motor cu ACELEAȘI chei (ce e deja în motor nu se dublează; ce a ajuns pe server se recunoaște acolo)
  const asteptate = [], picate = {}
  let eroareText = null
  if (exp.text && !gata[exp.text.cid]) {
    const r = motor.trimiteText(exp.chatId, exp.text.continut, { clientId: exp.text.cid })
    if (r?.inchis) return 'oprit'
    if (r?.ok) asteptate.push({ cid: exp.text.cid, fel: 'text' })
    else { eroareText = r?.motiv || 'Mesajul nu s-a putut trimite.'; noteaza(exp.text.cid, 'refuzat') }
  }
  const lista = exp.fisiere.some(f => !gata[f.cid]) ? await fisiereDin(c, d) : []
  for (const f of exp.fisiere) {
    if (gata[f.cid]) continue
    const el = lista.find(x => x.n === f.n)
    const cl = el ? clasificaFisier(el) : { ok: false, motiv: 'Fișierul nu mai e pe telefon; partajează-l din nou.' }
    let r
    if (!cl.ok || cl.fel !== f.fel) r = { ok: false, motiv: cl.motiv || 'Nu s-a putut trimite.' }
    else if (f.fel === 'poza') r = motor.trimiteImagine(exp.chatId, cl.fisier, '', { clientId: f.cid })
    else r = await motor.trimiteDocument(exp.chatId, cl.fisier, { clientId: f.cid })
    if (r?.inchis) return 'oprit'
    if (r?.ok) asteptate.push({ cid: f.cid, fel: f.fel })
    else { picate[f.n] = r?.motiv || 'Nu s-a putut trimite.'; noteaza(f.cid, 'refuzat') }
  }
  try { laInscriere?.({ chatId: exp.chatId, picate, eroareText }) } catch { /* ecranul a plecat */ }
  // depozitul rămâne până când FIECARE element e confirmat de server (sau refuzat sigur / scos de om), sau până la termen
  const rez = await asteaptaTerminare(motor, asteptate, noteaza, ceas, exp.trimis + PARTAJARE_EXPEDIERE_MS)
  if (rez === 'termen') return expira()
  await scriere
  if (rez !== 'gata') return rez
  await caches.delete(nume)
  return 'gata'
}

const inCurs = new WeakMap()                 // motor → id-urile expediate acum în fila asta (o expediere nu pornește de două ori aici)
/**
 * Expedierea unei partajări: `noua` (de la Trimite) se scrie întâi în depozit, apoi elementele intră în motor; fără `noua` = reluarea
 * expedierii deja scrise. Totul se face DOAR cu lacătul partajării ținut. Rezultat: 'gata' (toate confirmate, depozitul șters) |
 * 'deja' (Trimite apăsat deja, altă filă / dublu-clic) | 'ocupat' (altă filă lucrează pe ea) | 'fara_lacat' (browserul nu dă un lacăt:
 * nimic scris, nimic trimis, depozitul rămâne) | 'expirat' (24 de ore: elementele netrimise retrase din motor, depozitul șters, omul
 * anunțat prin aboneazaExpirari) | 'lipsa' (nimic de expediat pentru acest cont) | 'oprit' (motorul s-a oprit: se reia la pornire) | 'eroare'.
 * laInscriere({ chatId, picate: { n: motiv }, eroareText }) se cheamă după înscrierea în motor (ecranul deschide conversația).
 */
export async function ruleazaExpediere({ motor, uid, id, noua = null, caches = cachesImplicit(), locks = locksImplicit(), laInscriere = null, ceas = {} }) {
  const u = contDin(uid)
  if (!motor || !caches || !idPartajareValid(id) || !idPartajareValid(u)) return 'eroare'
  let aici = inCurs.get(motor)
  if (!aici) { aici = new Set(); inCurs.set(motor, aici) }
  if (aici.has(id)) return 'ocupat'
  aici.add(id)
  try {
    return await cuLacat(locks, id, () => expediaza({ motor, uid: u, id, noua, caches, laInscriere, ceas }))
  } catch (e) {
    console.warn('chat: partajare', e)
    return 'eroare'
  } finally { aici.delete(id) }
}

/**
 * La pornirea chat-ului (și la revenirea internetului / a ferestrei): expedierile neterminate ale contului se reiau în fundal, sub lacătul
 * partajării (ruleazaExpediere). Tot acolo, cu lacătul ținut, se expiră cele de peste 24 de ore (anunțul vine prin aboneazaExpirari);
 * dacă lacătul îl ține altă filă, nu se atinge nimic acum și nu se anunță nimic: se reîncearcă mai târziu. Fără Web Locks: nimic.
 * Partajările nealese, expedierile altui cont și cele la care lucrează deja fila asta nu se ating. Întoarce { pornite: [id] }.
 */
export async function reiaExpedieri({ motor, uid, caches = cachesImplicit(), locks = locksImplicit(), ceas = {} }) {
  const pornite = []
  const u = contDin(uid)
  if (!motor || !caches || !idPartajareValid(u) || !locks) return { pornite }
  let nume = []
  try { nume = (await caches.keys()).filter(k => k.startsWith(PARTAJARE_DEPOZIT)) } catch { return { pornite } }
  for (const n of nume) {
    const id = n.slice(PARTAJARE_DEPOZIT.length)
    if (!idPartajareValid(id) || inCurs.get(motor)?.has(id)) continue
    let exp = null
    try { exp = await json(await caches.open(n), PARTAJARE_CHEIE_EXPEDIERE) } catch { continue }
    if (!expediereValida(exp) || exp.cont !== u) continue
    reiaInFundal({ motor, uid: u, id, caches, locks, ceas })            // în fundal; rezultatul se vede în conversație
    pornite.push(id)
  }
  return { pornite }
}

// „ocupat” = altă filă (sau fila închisă de curând, care eliberează lacătul la următorul control, sub 1 s) lucrează pe ea:
// se reîncearcă rar (2 s, apoi dublat până la 1 min) cât motorul acestei file merge; lacătul cerut „ifAvailable” nu așteaptă pe nimeni
function reiaInFundal(x, ms = 2000) {
  ruleazaExpediere(x).then(rez => {
    if (rez !== 'ocupat' || x.motor.esteOprit?.()) return
    const sT = x.ceas.setTimeout || ((f, t) => setTimeout(f, t))
    sT(() => { if (!x.motor.esteOprit?.()) reiaInFundal(x, Math.min(ms * 2, 60000)) }, ms)
  }, () => {})
}

/** câte expedieri netrimise are contul pe acest dispozitiv (întrebarea de la ieșirea din cont) */
export async function numaraExpedieri(uid, caches = cachesImplicit()) {
  const u = contDin(uid)
  if (!caches || !idPartajareValid(u)) return 0
  let n = 0
  try {
    for (const k of await caches.keys()) {
      if (!k.startsWith(PARTAJARE_DEPOZIT)) continue
      const exp = await json(await caches.open(k), PARTAJARE_CHEIE_EXPEDIERE).catch(() => null)
      if (expediereValida(exp) && exp.cont === u) n++
    }
  } catch { return n }
  return n
}

/** mesajul pentru o expediere ștearsă după 24 de ore (ora României) */
export function textExpirata({ trimis, numeChat, ramase }) {
  const cand = new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(trimis))
  const ce = ramase === 1 ? 'un element' : `${ramase} elemente`
  return `Partajarea din ${cand}${numeChat ? ` în „${numeChat}”` : ''} nu a fost confirmată în 24 de ore (${ce}) și s-a șters de pe telefon. S-ar putea ca unele să fi ajuns totuși: verifică în conversație înainte să partajezi din nou.`
}
