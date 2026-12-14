// contabExpertMail.mjs — logica funcției edge contab-expert-mail (preluarea exporturilor WinMentor Expert din mail + recuperarea lunilor lipsă; brief-ul
// owner-ului din 06.12.2026, feliile 2 și 3), testabilă în Node fără rețea: Gmail, auth, drepturi, storage și RPC-urile vin prin `deps`.
// Mailurile sunt CONȚINUT EXTERN (CLAUDE.md pct. 10): subiectul se citește cu o gramatică ancorată (subiectExport), atașamentul se parsează strict
// (wmeAnalizaDescriptiva), nimic din corpul mailului nu se interpretează și nu se păstrează. Niciun mail nu se trimite, nimic nu se marchează în Gmail.
// Trei moduri (rutate de trateazaCerere, chemată din index.ts):
//   • cauta  (om cu contab_propune): listează mesajele cu exportul de la o dată încolo (implicit august 2026), pagină cu pagină (cursorul Gmail întors ca
//            `urmatoarea_pagina`), cu ce există deja în ERP pe fiecare (contab_expert_intern_mail_stari); nu scrie nimic;
//   • preia  (om cu contab_propune): ia atașamentul unui mesaj ales și îl trece prin ACELAȘI flux ca încărcarea manuală (propuneCaActor → import PROPUS,
//            în așteptarea activării de un om cu contab_activeaza); cerere_id vine din ecran și se păstrează acolo până la un răspuns cert (L04 / L05);
//   • cron   (jobul pg_cron, cu x-intern-secret din Vault): mesajele din ultimele zile, fereastra parcursă ZI cu ZI și fiecare zi complet (toate paginile);
//            cele fără import se preiau în numele contului de
//            automatizare (contab_config_flux.automat_profile_id, citit din BD prin contab_expert_intern_mail_context — NU din cerere, L08); cerere_id și
//            calea obiectului sunt DERIVATE din id-ul mesajului, deci o rulare întreruptă DUPĂ creare (import rămas în 'procesare' cu cererea cronului) se
//            RELUĂ la rularea următoare cu aceeași cheie și același actor (BD-ul reconciliază: intern_creeaza întoarce `existent`); un import în 'procesare'
//            al altei cereri (om) se lasă în pace; invalid / respins / propus / activ se sar (reluarea unui invalid e decizia unui om, din ecran). NU activează.
// Poarta fluxului (contab_config_flux.flux_nou_activ) se verifică ÎNAINTEA oricărei citiri din Gmail / scrieri în storage, pe toate cele trei căi (L18 / L20).
// Fișa a–e: în antetul funcției edge (contab-expert-mail/index.ts) și în docs/FINANCIAR/IMPORT_EXPERT_MAIL.md.
import { propuneCaActor, poartaPropune, felEroareRpc } from './contabExpertHandler.mjs'
import { subiectExport, LIMITE, SUBIECT_MAX, TIP_SUBIECT } from './wmeAnalizaDescriptiva.mjs'

export const IDENTITATE_MAIL = 'edge:contab-expert-mail'
export const ZILE_CRON = 10                         // fereastra cronului: mesajele din ultimele zile (rulările ratate se recuperează; dedup pe id-ul mesajului)
export const DE_LA_IMPLICIT = '2026-08-01'          // recuperarea istoricului: de la primul export lipsă (iulie e deja în ERP, legacy)
export const PAGINA = 50                            // mesaje pe pagină (Gmail list)
export const MAX_PAGINI_ZI = 20                     // cronul parcurge fereastra ZI cu ZI (after:/before: pe fiecare zi), fiecare zi complet, cel mult 20 × 50 mesaje pe zi;
                                                    // o zi peste plafon → `partial: true` + ziua în `zile_partiale` (completitudinea nu depinde de numărul total din fereastră)
export const GMAIL_Q_BAZA = 'subject:("export winmentor") has:attachment filename:xlsx'
const MSGID = /^[A-Za-z0-9_-]{1,64}$/, UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, ZI = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, CURSOR = /^[A-Za-z0-9_-]{1,200}$/
const out = (status, cod, extra = {}) => ({ status, body: { ok: status < 400, cod, ...extra } })
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('')

/**
 * Începutul unei zile calendaristice (YYYY-MM-DD) într-un fus, în secunde Unix — corect și la trecerea orei de vară / iarnă (Gmail interpretează
 * after:YYYY/MM/DD la miezul nopții PST; cu secunde Unix limita e exact cea din București; Jakarinos mail r3 P2).
 */
export function epocaInceputZi(zi, tz = 'Europe/Bucharest') {
  const [a, l, z] = zi.split('-').map(Number)
  let t = Date.UTC(a, l - 1, z, 0, 0, 0)
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  for (let k = 0; k < 3; k++) {   // t = momentul care, citit în tz, e exact zi 00:00:00 (două iterații ajung și peste o tranziție DST)
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).filter(x => x.type !== 'literal').map(x => [x.type, Number(x.value)]))
    const local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
    const tinta = Date.UTC(a, l - 1, z, 0, 0, 0)
    if (local === tinta) break
    t += tinta - local
  }
  return Math.floor(t / 1000)
}
const ziUrmatoare = zi => { const [a, l, z] = zi.split('-').map(Number); return new Date(Date.UTC(a, l - 1, z + 1)).toISOString().slice(0, 10) }
/** Interogarea Gmail: de la o dată (after: începutul zilei București, în secunde), o singură zi (after: ziua, before: ziua următoare, București) sau ultimele N zile (newer_than). */
export function interogareGmail({ de_la = null, zi = null, zile = null } = {}) {
  if (zi) return `${GMAIL_Q_BAZA} after:${epocaInceputZi(zi)} before:${epocaInceputZi(ziUrmatoare(zi))}`
  if (de_la) return `${GMAIL_Q_BAZA} after:${epocaInceputZi(de_la)}`
  return `${GMAIL_Q_BAZA} newer_than:${Math.max(1, Math.min(365, Number(zile) || ZILE_CRON))}d`
}
/** Zilele ferestrei cronului (București), de la cea mai veche la azi inclusiv: ZILE_CRON + 1 zile calendaristice. */
export function zileFereastra(acumMs = Date.now(), zile = ZILE_CRON) {
  const azi = ziBucuresti(acumMs), [a, l, z] = azi.split('-').map(Number)
  return Array.from({ length: zile + 1 }, (_, i) => new Date(Date.UTC(a, l - 1, z - zile + i)).toISOString().slice(0, 10))
}

/** UUID (forma v4) DERIVAT determinist dintr-un sha256 (Uint8Array / ArrayBuffer): aceeași intrare → același id (cheia cererii / obiectului pentru un mesaj). */
export function uuidDinSha(sha) {
  const h = hex(sha)
  if (h.length < 32) throw new Error('sha prea scurt')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`
}
/** Cheile deterministe ale unui mesaj: cerere_id și uuid-ul obiectului din storage (L04: retry = aceeași cerere; L05: rularea întreruptă se reia identic). */
export async function cheiMesaj(gmailMessageId, sha256) {
  const enc = s => new TextEncoder().encode(s)
  return { cerere_id: uuidDinSha(await sha256(enc(`contab-expert-mail:cerere:${gmailMessageId}`))), obiect_uuid: uuidDinSha(await sha256(enc(`contab-expert-mail:obiect:${gmailMessageId}`))) }
}

/** YYYY-MM-DD există în calendar (luna 01–12, ziua reală a lunii). */
export const ziCalendaristica = s => { const [a, l, z] = String(s).split('-').map(Number); const d = new Date(Date.UTC(a, l - 1, z)); return l >= 1 && l <= 12 && d.getUTCFullYear() === a && d.getUTCMonth() === l - 1 && d.getUTCDate() === z }
/** Ziua calendaristică (Europe/Bucharest) a unui moment. */
export const ziBucuresti = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
const ultimaZi = luna => { const [a, l] = luna.split('-').map(Number); return `${a}-${String(l).padStart(2, '0')}-${String(new Date(Date.UTC(a, l, 0)).getUTCDate()).padStart(2, '0')}` }
/**
 * „Date până la” pentru un INTERMEDIAR venit din mail: subiectul nu spune ziua, deci se ia ziua trimiterii mailului (Europe/Bucharest), tăiată la luna
 * exportului (mail trimis în luna următoare → ultima zi a lunii). E o PRESUPUNERE, etichetată ca atare (`perioada_dedusa: true`) și vizibilă omului înainte de
 * activare; dacă nu e cea reală, încarcă manual cu ziua corectă. Pentru FINAL nu se folosește (luna întreagă).
 */
export function perioadaPanaDinMail(luna, dataMailMs) {
  const zi = ziBucuresti(dataMailMs), fin = ultimaZi(luna)
  if (zi < luna) return luna
  return zi > fin ? fin : zi
}

const antet = (headers, nume) => (headers || []).find(h => String(h?.name || '').toLowerCase() === nume)?.value ?? ''
/**
 * Câmpurile cerute Gmail-ului la messages.get (răspuns parțial, `fields=`): id, data, antetele și arborele MIME cu filename / mimeType / attachmentId / size pe
 * ADANCIME_MIME niveluri de `parts`; nivelul următor e cerut DOAR ca santinelă (`parts(partId)`): dacă apare, arborele continuă dincolo de ce vedem → mesajul e
 * „structură MIME incompletă” (nepotrivit, încărcare manuală), NU „exact un atașament” (Jakarinos mail r3 P2). Corpul (`body.data`) și `snippet` nu se cer.
 */
export const ADANCIME_MIME = 4
const PARTE = 'filename,mimeType,body(attachmentId,size)'
export const CAMPURI_MESAJ = `id,internalDate,payload(headers,${PARTE},${Array.from({ length: ADANCIME_MIME }, () => `parts(${PARTE},`).join('')}parts(partId)${')'.repeat(ADANCIME_MIME)})`
/** Proiecția pe care o face Google pentru CAMPURI_MESAJ (folosită în teste, ca adapterul să fie probat cu aceeași trunchiere). */
export function proiecteazaCampuri(msg) {
  const parte = (p, niv) => {
    if (!p || typeof p !== 'object') return undefined
    if (niv > ADANCIME_MIME) return { partId: p.partId ?? '' }
    const o = {}
    if (p.filename !== undefined) o.filename = p.filename
    if (p.mimeType !== undefined) o.mimeType = p.mimeType
    if (p.body && (p.body.attachmentId !== undefined || p.body.size !== undefined)) o.body = { ...(p.body.attachmentId !== undefined ? { attachmentId: p.body.attachmentId } : {}), ...(p.body.size !== undefined ? { size: p.body.size } : {}) }
    if (Array.isArray(p.parts) && p.parts.length) o.parts = p.parts.map(x => parte(x, niv + 1))
    return o
  }
  const out = {}
  if (msg?.id !== undefined) out.id = msg.id
  if (msg?.internalDate !== undefined) out.internalDate = msg.internalDate
  if (msg?.payload) { out.payload = parte(msg.payload, 0); if (msg.payload.headers) out.payload.headers = msg.payload.headers }
  return out
}
// TOATE părțile cu nume de fișier se numără (și cele cu octeții inline, fără attachmentId — Gmail le permite; Jakarinos mail r4 P2): două .xlsx = refuz, oricum ar fi stocate
function atasamente(payload, acc = [], niv = 0, st = { adancime: 0 }) {
  if (!payload || typeof payload !== 'object') return acc
  st.adancime = Math.max(st.adancime, niv)
  const nume = String(payload.filename || '')
  if (nume) acc.push({ nume, attachmentId: payload.body?.attachmentId ? String(payload.body.attachmentId) : null, marime: Number(payload.body?.size) || 0, xlsx: /\.xlsx$/i.test(nume) })
  for (const p of payload.parts || []) atasamente(p, acc, niv + 1, st)
  return acc
}
/**
 * Descrierea unui mesaj Gmail (proiecția CAMPURI_MESAJ): id, data, subiect (text, scurtat DOAR pentru afișare), domeniul expeditorului, luna / varianta din subiect,
 * atașamentele. `potrivit` = subiect recunoscut INTEGRAL (gramatica ancorată, ≤ 300 caractere) + arbore MIME COMPLET (fără santinelă dincolo de ADANCIME_MIME)
 * + EXACT un atașament .xlsx cu id de atașament și mărime în limită. Altfel `motiv` spune de ce nu (date, nu decizie).
 */
export function descrieMesaj(msg) {
  const id = String(msg?.id || '')
  const headers = msg?.payload?.headers || []
  const subiectIntreg = String(antet(headers, 'subject') || '')
  const subiect = subiectIntreg.slice(0, SUBIECT_MAX)
  const de = String(antet(headers, 'from') || '')
  const domeniu = (de.match(/@([A-Za-z0-9.-]+)/) || [])[1] || null
  const dataMs = Number(msg?.internalDate) || null
  const sub = subiectExport(subiectIntreg)
  const st = { adancime: 0 }
  const at = atasamente(msg?.payload, [], 0, st)
  const xlsx = at.filter(a => a.xlsx)
  let motiv = null
  if (!MSGID.test(id)) motiv = 'id de mesaj cu forma gresita'
  else if (!dataMs) motiv = 'mesaj fara data'
  else if (subiectIntreg.length > SUBIECT_MAX) motiv = `subiect peste ${SUBIECT_MAX} caractere`
  else if (!sub) motiv = 'subiectul nu e EXACT in forma „export WinMentor (Analiza Descriptivă) – LUNA AN VARIANTA INTERMEDIARA|FINALA” (fara text in plus)'
  else if (st.adancime > ADANCIME_MIME) motiv = `structura MIME incompleta (parti dincolo de ${ADANCIME_MIME} niveluri): incarcare manuala`
  else if (xlsx.length === 0) motiv = 'fara atasament .xlsx'
  else if (xlsx.length > 1) motiv = `${xlsx.length} atasamente .xlsx (se asteapta unul singur)`
  else if (!xlsx[0].attachmentId) motiv = 'atasamentul .xlsx e inline (fara id de atasament): incarcare manuala'
  else if (xlsx[0].marime > LIMITE.fisier_comprimat) motiv = 'atasamentul depaseste 10 MB'
  return { id, data: dataMs ? new Date(dataMs).toISOString() : null, data_ms: dataMs, subiect, expeditor_domeniu: domeniu, luna: sub?.luna ?? null, varianta: sub?.varianta ?? null,
    atasamente: at.map(a => ({ nume: a.nume.slice(0, 200), marime: a.marime, xlsx: a.xlsx, inline: !a.attachmentId })), atasament: xlsx.length === 1 && xlsx[0].attachmentId ? xlsx[0] : null, potrivit: motiv === null, motiv }
}

/** Poarta fluxului + contul de automatizare, din BD (contab_expert_intern_mail_context). Verificată pe TOATE căile înaintea Gmail / storage. */
async function contextFlux(deps) {
  const ctx = await deps.rpcServer('contab_expert_intern_mail_context', {})
  if (ctx?.error) return { raspuns: felEroareRpc(ctx) === 'cert' ? out(ctx.error.code === 'PGRST202' ? 409 : 500, ctx.error.code === 'PGRST202' ? 'FLUX_INACTIV' : 'context_refuzat') : out(503, 'necunoscut', { pas: 'context' }) }
  const c = ctx.data
  if (!c?.ok) return { raspuns: out(403, c?.cod || 'context_refuzat') }
  if (c.flux_activ !== true) return { raspuns: out(409, 'FLUX_INACTIV') }
  return { c }
}
/** Stările din ERP pentru o listă de id-uri de mesaj (în bucăți de 100), prin interna de citire; eroare = necunoscut (nu se presupune „lipsă”). */
async function stariErp(ids, deps) {
  const map = new Map()
  for (let i = 0; i < ids.length; i += 100) {
    const r = await deps.rpcServer('contab_expert_intern_mail_stari', { p_ids: ids.slice(i, i + 100) })
    if (r?.error) return { error: felEroareRpc(r) === 'cert' ? 'refuz' : 'necunoscut', cod: r.error.code }
    if (!r.data?.ok) return { error: 'refuz', cod: r.data?.cod }
    for (const s of r.data.stari || []) { const l = map.get(s.gmail_message_id) || []; l.push(s); map.set(s.gmail_message_id, l) }
  }
  return { map }
}
const raspunsStari = st => out(st.error === 'necunoscut' ? 503 : 500, st.error === 'necunoscut' ? 'necunoscut' : 'stari_refuzate', { pas: 'stari', cod_bd: st.cod })
/** O pagină de id-uri din Gmail: { ids, next } (adapterul întoarce cursorul; fără cursor = ultima pagină). */
async function paginaGmail(deps, q, cursor) {
  const r = await deps.gmail.lista(q, PAGINA, cursor || null)
  const ids = (Array.isArray(r) ? r : r?.ids || []).map(String).filter(id => MSGID.test(id))
  const next = Array.isArray(r) ? null : (r?.next ? String(r.next) : null)
  return { ids, next: next && CURSOR.test(next) ? next : null }
}
const descriere = async (ids, deps) => {
  const mesaje = []
  for (const id of ids) {
    try { mesaje.push(descrieMesaj(await deps.gmail.mesaj(id))) }
    catch (e) { mesaje.push({ id, potrivit: false, motiv: 'mesajul nu s-a putut citi din Gmail', eroare: String(e?.message || e).slice(0, 120) }) }
  }
  return mesaje
}
const faraIntern = ({ data_ms, atasament, ...rest }) => rest

/** cauta: o pagină de mesaje cu exportul, de la o dată încolo, cu starea din ERP pe fiecare; `urmatoarea_pagina` = cursorul pentru continuare. Doar citire. */
export async function cauta({ jwt, cerere }, deps) {
  const poarta = await poartaPropune(jwt, deps)
  if (!poarta.ok) return poarta.raspuns
  const de_la = cerere?.de_la == null || cerere.de_la === '' ? DE_LA_IMPLICIT : String(cerere.de_la)
  if (!ZI.test(de_la) || de_la < '2026-01-01' || !ziCalendaristica(de_la)) return out(400, 'cerere_invalida', { camp: 'de_la' })
  const pagina = cerere?.pagina == null || cerere.pagina === '' ? null : String(cerere.pagina)
  if (pagina !== null && !CURSOR.test(pagina)) return out(400, 'cerere_invalida', { camp: 'pagina' })
  const fx = await contextFlux(deps)
  if (fx.raspuns) return fx.raspuns
  if (!deps.gmail) return out(500, 'gmail_neconfigurat')
  const q = interogareGmail({ de_la })
  let pg
  try { pg = await paginaGmail(deps, q, pagina) } catch (e) { return out(502, 'gmail_indisponibil', { pas: 'lista', detaliu: String(e?.message || e).slice(0, 120) }) }
  const mesaje = await descriere(pg.ids, deps)
  const st = pg.ids.length ? await stariErp(pg.ids, deps) : { map: new Map() }
  if (st.error) return raspunsStari(st)
  for (const m of mesaje) m.in_erp = (st.map.get(m.id) || []).map(s => ({ import_id: s.import_id, stare: s.stare, luna: s.luna, varianta: s.varianta, revizie: s.revizie, cerere_id: s.cerere_id }))
  mesaje.sort((a, b) => (b.data_ms || 0) - (a.data_ms || 0))
  return out(200, 'ok', { interogare: q, de_la, pagina, urmatoarea_pagina: pg.next, partial: pg.next !== null, mesaje: mesaje.map(faraIntern) })
}

/**
 * Atașamentul unui mesaj potrivit → cererea pentru propuneCaActor (fără cerere_id / obiect_uuid: le pune apelantul). Un mesaj e „potrivit” doar dacă subiectul
 * trece gramatica subiectExport, deci tipul din subiect = TIP_SUBIECT; registrul îl compară cu tipul detectat din fișier (nepotrivit → import invalid).
 */
async function cerereDinMesaj(m, deps) {
  let bytes
  try { bytes = await deps.gmail.atasament(m.id, m.atasament.attachmentId) } catch (e) { return { eroare: out(502, 'gmail_indisponibil', { pas: 'atasament', detaliu: String(e?.message || e).slice(0, 120) }) } }
  if (!(bytes instanceof Uint8Array) || !bytes.length) return { eroare: out(502, 'gmail_indisponibil', { pas: 'atasament', detaliu: 'atasament gol' }) }
  return { cerere: { luna: m.luna, varianta: m.varianta, perioada_pana: m.varianta === 'intermediar' ? perioadaPanaDinMail(m.luna, m.data_ms) : null, fisier_nume: m.atasament.nume, bytes, gmail_message_id: m.id, tip_subiect: TIP_SUBIECT } }
}

/** preia: un om cu contab_propune preia atașamentul unui mesaj ales → import PROPUS (același flux ca încărcarea manuală). Poarta fluxului înaintea Gmail / storage. */
export async function preia({ jwt, cerere }, deps) {
  const poarta = await poartaPropune(jwt, deps)
  if (!poarta.ok) return poarta.raspuns
  const id = String(cerere?.gmail_message_id || ''), cerere_id = String(cerere?.cerere_id || '')
  if (!MSGID.test(id)) return out(400, 'cerere_invalida', { camp: 'gmail_message_id' })
  if (!UUID.test(cerere_id)) return out(400, 'cerere_invalida', { camp: 'cerere_id' })
  const fx = await contextFlux(deps)
  if (fx.raspuns) return fx.raspuns
  if (!deps.gmail) return out(500, 'gmail_neconfigurat')
  let m
  try { m = descrieMesaj(await deps.gmail.mesaj(id)) } catch (e) { return out(502, 'gmail_indisponibil', { pas: 'mesaj', detaliu: String(e?.message || e).slice(0, 120) }) }
  if (m.id !== id) return out(502, 'gmail_indisponibil', { pas: 'mesaj', detaliu: 'alt id in raspuns' })
  if (!m.potrivit) return out(422, 'mesaj_nepotrivit', { motiv: m.motiv, subiect: m.subiect })
  const c = await cerereDinMesaj(m, deps)
  if (c.eroare) return c.eroare
  const r = await propuneCaActor({ actor: poarta.uid, cerere: { ...c.cerere, cerere_id }, identitate: IDENTITATE_MAIL }, deps)
  r.body.gmail_message_id = id; r.body.luna = m.luna; r.body.varianta = m.varianta; r.body.perioada_pana = c.cerere.perioada_pana; r.body.perioada_dedusa = m.varianta === 'intermediar'
  return r
}

/**
 * cron: apelat DOAR de jobul pg_cron (poarta x-intern-secret o face index.ts / trateazaCerere înainte). Actorul = contul de automatizare din BD. Parcurge fereastra
 * ZI cu ZI, fiecare zi complet (cel mult MAX_PAGINI_ZI pagini pe zi; o zi peste → partial + ziua). Pe fiecare mesaj: import în propus / activ / inlocuit / depasit / invalid / respins → `exista` (sărit);
 * în 'procesare' cu cererea PROPRIE a cronului (cerere_id derivat + actorul automat) → `reluat` (aceleași chei; BD-ul întoarce existent și continuă loturile /
 * sigilarea); în 'procesare' cu altă cerere (om) → `in_lucru` (lăsat în pace); fără import → preluat. Rezultatul: raport pe mesaj, fără subiecte / nume.
 */
export async function cron(deps) {
  const fx = await contextFlux(deps)
  if (fx.raspuns) return fx.raspuns
  const c = fx.c
  if (!c.automat_profile_id || !UUID.test(String(c.automat_profile_id))) return out(409, 'automat_neconfigurat', { mesaj: 'contab_config_flux.automat_profile_id lipseste: owner-ul il seteaza' })
  if (c.automat_poate_propune !== true) return out(403, 'automat_fara_drept', { mesaj: 'contul de automatizare nu are financiar.contab_propune' })
  if (!deps.gmail) return out(500, 'gmail_neconfigurat')
  // fereastra se parcurge ZI cu ZI (after:/before:), fiecare zi complet (toate paginile, cel mult MAX_PAGINI_ZI): mesajele deja importate din zilele aglomerate nu pot
  // „ascunde” mesajele altei zile, iar o rulare ratată se recuperează la următoarea fără stare persistată (Jakarinos mail r2 P1.2); o zi peste plafon = partial, ziua raportată
  const zile = zileFereastra(deps.acum ? deps.acum() : Date.now())
  const ids = [], vazute = new Set(), zilePartiale = []
  try {
    for (const zi of zile) {
      const q = interogareGmail({ zi }); let cursor = null
      for (let p = 0; ; p++) {
        if (p >= MAX_PAGINI_ZI) { zilePartiale.push(zi); break }
        const pg = await paginaGmail(deps, q, cursor)
        for (const id of pg.ids) if (!vazute.has(id)) { vazute.add(id); ids.push(id) }
        if (!pg.next) break
        cursor = pg.next
      }
    }
  } catch (e) { return out(502, 'gmail_indisponibil', { pas: 'lista', detaliu: String(e?.message || e).slice(0, 120), citite: ids.length }) }
  const partial = zilePartiale.length > 0
  if (!ids.length) return out(200, 'ok', { gasite: 0, partial, zile_partiale: zilePartiale, zile: [zile[0], zile[zile.length - 1]], raport: [] })
  const st = await stariErp(ids, deps)
  if (st.error) return raspunsStari(st)
  const raport = []
  // stările ÎNTÂI: mesajele deja importate (orice stare ≠ procesare) se raportează fără să li se mai citească metadatele din Gmail (durata rulării ∝ mesajele noi)
  const deCitit = []
  for (const id of ids) {
    const altfel = (st.map.get(id) || []).find(s => s.stare !== 'procesare')
    if (altfel) raport.push({ id, cod: 'exista', import_id: altfel.import_id, stare: altfel.stare }); else deCitit.push(id)
  }
  for (const m of await descriere(deCitit, deps)) {
    const existente = st.map.get(m.id) || []
    if (!m.potrivit) { raport.push({ id: m.id, cod: 'nepotrivit', motiv: m.motiv }); continue }
    const chei = await cheiMesaj(m.id, deps.sha256)
    const inProcesare = existente.find(s => s.stare === 'procesare')
    const propriu = inProcesare && inProcesare.cerere_id === chei.cerere_id && inProcesare.propus_de === c.automat_profile_id
    if (inProcesare && !propriu) { raport.push({ id: m.id, cod: 'in_lucru', import_id: inProcesare.import_id, stare: 'procesare' }); continue }
    const cc = await cerereDinMesaj(m, deps)
    if (cc.eroare) { raport.push({ id: m.id, cod: cc.eroare.body.cod, pas: cc.eroare.body.pas }); continue }
    const r = await propuneCaActor({ actor: c.automat_profile_id, cerere: { ...cc.cerere, ...chei }, identitate: IDENTITATE_MAIL }, deps)
    raport.push({ id: m.id, luna: m.luna, varianta: m.varianta, cod: propriu && r.body.ok ? 'reluat' : r.body.cod, status: r.status, import_id: r.body.import_id ?? null })
  }
  const poz = new Map(ids.map((id, i) => [id, i]))
  raport.sort((a, b) => poz.get(a.id) - poz.get(b.id))   // în ordinea mesajelor (zi cu zi, pagină cu pagină), indiferent de ordinea prelucrării
  return out(200, 'ok', { gasite: ids.length, partial, zile_partiale: zilePartiale, zile: [zile[0], zile[zile.length - 1]], raport })
}

/**
 * Rutarea cererii HTTP (chemată din index.ts, testabilă aici): `intern` = secretul cronului verificat în BD (fals la secret lipsă / greșit); altfel calea omului
 * cu JWT (fără JWT = 401; JWT fără utilizator = 401 din poartă) și `mod` ∈ cauta | preia. Nicio citire din Gmail / storage nu are loc înaintea porților.
 */
export async function trateazaCerere({ intern, jwt, corp }, deps) {
  if (intern === true) return cron(deps)
  if (!jwt) return out(401, 'neautentificat')
  const cerere = corp && typeof corp === 'object' ? corp : null
  if (!cerere) return out(400, 'cerere_invalida')
  if (cerere.mod === 'cauta') return cauta({ jwt, cerere }, deps)
  if (cerere.mod === 'preia') return preia({ jwt, cerere }, deps)
  return out(400, 'cerere_invalida', { camp: 'mod' })
}
