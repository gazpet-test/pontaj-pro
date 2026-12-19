// FleetLink (Atlas Copco, API AEMP 2.0 / ISO 15143-3) — logica funcției edge fleetlink-sync, FAZA 1 = orele de funcționare.
// Fără dependențe: rulează în Deno (edge) și în Node (vitest: src/fleetlinkSync.test.js). Totul se injectează (fetch, BD, ceas, poarta cronului).
// Fluxul: poarta → fn_fleetlink_rulare_porneste (BD: o singură rulare în curs) → token OAuth2 client_credentials (HTTP Basic) → TOATE paginile
//   din endpoint-ul extins (Links rel=next, doar pe aceeași origine https) → extragerea orelor pe serie → fn_fleetlink_rulare_inchide (BD, atomic:
//   legarea seriei de activ, judecata citirii, scrierea în telemetrie, jurnalul). Funcția edge NU decide nimic despre utilaje: le decide BD-ul (L19).
// Conținut EXTERN = date: din răspunsul FleetLink se păstrează DOAR seria (forma canonică), momentul orelor (ISO UTC), orele (număr) și NUMELE
//   câmpurilor (pentru faza 2). Nimic din răspuns nu ajunge în jurnal ca text, nu se loghează, nu se trimite mai departe.
// NICIO scriere spre FleetLink: doar POST la token (cerut de OAuth2) și GET pe flotă. Nicio comandă către utilaje.

export const SECRETE = ['FLEETLINK_TOKEN_URL', 'FLEETLINK_USERNAME', 'FLEETLINK_PASSWORD', 'FLEETLINK_ENDPOINT_EXT']
export const LIMITE = Object.freeze({ pagini: 50, utilaje: 2000, octetiRaspuns: 5000000, timeoutCerereMs: 20000, termenTotalMs: 90000, campuri: 200 })

// ── forma canonică a seriei (ACEEAȘI regulă ca public.fn_fleetlink_serie_canonica din 20270302a; paritate în testul PGlite) ──
// spațiile ASCII (spațiu, tab, LF, VT, FF, CR) se scot; rămâne doar ASCII [A-Za-z0-9._/-], 1–64, începe cu literă / cifră; abia apoi majuscule
// (verificarea înaintea majusculelor: toUpperCase / upper() diferă pe litere non-ASCII, ex. „ß”).
const SPATII = /[\t\n\v\f\r ]+/g
const SERIE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/
export function serieCanonica(s) {
  if (typeof s !== 'string') return null
  const x = s.replace(SPATII, '')
  return SERIE.test(x) ? x.toUpperCase() : null
}

const esteObiect = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const CAMP = /^[A-Za-z][A-Za-z0-9_]{0,63}$/

// Orele: număr finit 0 ≤ h < 1.000.000 (sau text zecimal cu punct), rotunjit EXPLICIT la 2 zecimale (BD-ul refuză mai multe zecimale în loc
// să le rotunjească în tăcere). Altceva = null.
export function oreValide(v) {
  let n = null
  if (typeof v === 'number') n = v
  else if (typeof v === 'string' && /^[0-9]{1,7}([.][0-9]{1,6})?$/.test(v)) n = Number(v)
  if (n === null || !Number.isFinite(n) || n < 0) return null
  const r = Math.round(n * 100) / 100
  return r < 1000000 ? r : null
}

// Momentul orelor: ISO 8601 CU fus (Z sau ±HH:MM / ±HHMM); fără fus = ambiguu = null. Componentele se verifică (fără „30 februarie” rostogolit),
// anul 2000–2100. Întoarce 'AAAA-LL-ZZTHH:MM:SS.sssZ' (UTC) sau null.
const MOMENT = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:[.]([0-9]{1,9}))?)?(Z|[+-][0-9]{2}:?[0-9]{2})$/
export function momentValid(v) {
  if (typeof v !== 'string') return null
  const m = MOMENT.exec(v)
  if (!m) return null
  const [an, luna, zi, ora, min] = [1, 2, 3, 4, 5].map(i => Number(m[i]))
  const sec = m[6] === undefined ? 0 : Number(m[6])
  const ms = m[7] === undefined ? 0 : Number((m[7] + '00').slice(0, 3))
  if (an < 2000 || an > 2100 || luna < 1 || luna > 12 || ora > 23 || min > 59 || sec > 59) return null
  const zileLuna = new Date(Date.UTC(an, luna, 0)).getUTCDate()
  if (zi < 1 || zi > zileLuna) return null
  let offsetMin = 0
  if (m[8] !== 'Z') {
    const f = m[8].replace(':', '')
    const oh = Number(f.slice(1, 3)), om = Number(f.slice(3, 5))
    if (oh > 14 || om > 59) return null
    offsetMin = (f[0] === '-' ? -1 : 1) * (oh * 60 + om)
  }
  const t = Date.UTC(an, luna - 1, zi, ora, min, sec, ms) - offsetMin * 60000
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

// ── configurarea (Edge Secrets; doar numele lor apar în cod) ──
export function citesteConfig(env) {
  const v = {}
  for (const k of SECRETE) v[k] = typeof env(k) === 'string' ? env(k).trim() : ''
  if (SECRETE.some(k => !v[k])) return { ok: false, eroare: 'configurare_lipsa' }
  let tok, end
  try { tok = new URL(v.FLEETLINK_TOKEN_URL); end = new URL(v.FLEETLINK_ENDPOINT_EXT) } catch (_) { return { ok: false, eroare: 'configurare_invalida' } }
  if (tok.protocol !== 'https:' || end.protocol !== 'https:' || tok.username || tok.password || end.username || end.password
      || end.search || end.hash || tok.hash) {
    return { ok: false, eroare: 'configurare_invalida' }
  }
  return { ok: true, cfg: { tokenUrl: tok.href, endpoint: end.href.replace(/\/+$/, ''), origine: end.origin, username: v.FLEETLINK_USERNAME, password: v.FLEETLINK_PASSWORD } }
}

const base64Utf8 = s => { let b = ''; for (const o of new TextEncoder().encode(s)) b += String.fromCharCode(o); return btoa(b) }

// ── diagnosticul la un răspuns de neînțeles (19.12.2026: din edge-ul Supabase FleetLink a răspuns 200, dar nu cu JSON-ul așteptat, iar din
// node-ul de pe server același cod merge). Review #1445 r1: niciun filtru pe text nu garantează că un corp arbitrar nu conține secrete →
// diagnosticul NU conține text din corp. Doar trăsături structurale: statusul, tipul MIME de bază (din listă: altfel „altul”), mărimea,
// primul caracter ne-spațiu (doar dintr-o listă fixă), forma (json / html / text / gol), la JSON NUMELE cheilor de pe primul nivel și din
// Fleet DOAR dintr-o listă fixă (CHEI_CUNOSCUTE) + câte chei sunt altele (r2: un nume de cheie poate fi secret) și, la orice formă, care cuvinte dintr-o LISTĂ FIXĂ apar în corp (semnalele unei
// pagini de protecție / autentificare). La răspunsul token: doar status, tip, mărime. Nu intră în BD (închiderea refuză chei necunoscute):
// doar în jurnalul funcției edge și în răspunsul către BUTON (utilizator verificat de poartă). Nu și către cron (r2: pg_net păstrează
// corpul răspunsului în net._http_response, deci ar ajunge în BD).
const TIPURI_MIME = ['application/json', 'application/problem+json', 'text/html', 'text/plain', 'application/xml', 'text/xml', 'application/octet-stream']
const PRIM_CARACTER = ['{', '[', '<', '"']
export const SEMNALE = ['cloudflare', 'captcha', 'challenge', 'access denied', 'forbidden', 'blocked', 'firewall', 'waf', 'incapsula', 'akamai',
  'login', 'sign in', 'unauthorized', 'maintenance', 'error', 'rate limit', 'too many requests', 'not found', 'fleet', 'equipment']
// r2: numele cheilor NU se copiază (un nume de cheie poate fi el însuși un secret): doar care nume dintr-o LISTĂ FIXĂ apar + câte sunt altele
export const CHEI_CUNOSCUTE = ['Fleet', 'Equipment', 'Links', 'version', 'snapshotTime', 'fleet', 'equipment', 'links', 'error', 'errors', 'message',
  'status', 'title', 'detail', 'type', 'code', 'data', 'items', 'value', 'results', 'error_description']
const tipContinut = h => {
  let v = ''
  try { v = String(h?.get?.('content-type') ?? '').split(';')[0].trim().toLowerCase() } catch (_) { return null }
  if (!v) return null
  return TIPURI_MIME.includes(v) ? v : 'altul'
}
const numeChei = o => (o && typeof o === 'object' && !Array.isArray(o) ? CHEI_CUNOSCUTE.filter(k => Object.prototype.hasOwnProperty.call(o, k)) : null)
const alteChei = o => (o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o).filter(k => !CHEI_CUNOSCUTE.includes(k)).length : null)
export function diagnosticRaspuns(r, { faraCorp = false } = {}) {
  const d = { http: Number.isSafeInteger(r?.status) ? r.status : null, content_type: r?.ct ?? null }
  if (r?.preaMare) return { ...d, octeti: 'peste_plafon' }
  const text = typeof r?.text === 'string' ? r.text : ''
  d.octeti = new TextEncoder().encode(text).byteLength
  if (faraCorp) return d
  const t = text.trim()
  const prim = t ? t[0] : ''
  d.primul_caracter = !prim ? null : PRIM_CARACTER.includes(prim) ? prim : 'altul'
  let j, json = false
  try { j = JSON.parse(t); json = true } catch (_) { /* nu e JSON */ }
  const mic = t.toLowerCase()
  d.forma = !t ? 'gol' : json ? 'json' : /<html|<!doctype html/i.test(t.slice(0, 2000)) ? 'html' : 'text'
  if (json) {
    d.chei = numeChei(j); d.alte_chei = alteChei(j)
    d.tip_json = Array.isArray(j) ? 'lista' : j === null ? 'null' : typeof j
    if (esteObiect(j) && 'Fleet' in j) { d.tip_fleet = Array.isArray(j.Fleet) ? 'lista' : j.Fleet === null ? 'null' : typeof j.Fleet; d.chei_fleet = numeChei(j.Fleet); d.alte_chei_fleet = alteChei(j.Fleet) }
  }
  d.semnale = SEMNALE.filter(w => mic.includes(w))
  return d
}

// O cerere HTTP cu termen (cel mai mic dintre timeout-ul cererii și ce a rămas din termenul total), FĂRĂ redirecționări urmate (antetul de
// autorizare nu pleacă spre altă adresă) și cu corpul citit până la plafon. Nu aruncă: { status, text } | { timp } | { retea } | { preaMare }.
async function cerere(d, url, init) {
  const ramas = d.termen - d.acum()
  if (ramas <= 0) return { timp: true }
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), Math.min(LIMITE.timeoutCerereMs, ramas))
  try {
    const r = await d.fetch(url, { ...init, redirect: 'manual', signal: ctl.signal })
    const status = r.status
    const ct = tipContinut(r.headers)
    let text = ''
    if (r.body && typeof r.body.getReader === 'function') {
      const rd = r.body.getReader(), dec = new TextDecoder(), parti = []
      let n = 0
      for (;;) {
        const { done, value } = await rd.read()
        if (done) break
        n += value.byteLength
        if (n > LIMITE.octetiRaspuns) { try { await rd.cancel() } catch (_) { /* nimic */ } return { preaMare: true, status, ct } }
        parti.push(dec.decode(value, { stream: true }))
      }
      parti.push(dec.decode())
      text = parti.join('')
    } else {
      text = await r.text()
      if (new TextEncoder().encode(text).byteLength > LIMITE.octetiRaspuns) return { preaMare: true, status, ct }
    }
    return { status, text, ct }
  } catch (_) {
    return ctl.signal.aborted ? { timp: true } : { retea: true }
  } finally {
    clearTimeout(t)
  }
}

// ── token OAuth2 client_credentials, autentificare HTTP Basic ──
export async function obtineToken(cfg, d) {
  const r = await cerere(d, cfg.tokenUrl, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + base64Utf8(`${cfg.username}:${cfg.password}`), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: 'grant_type=client_credentials',
  })
  if (r.timp) return { ok: false, eroare: 'timp_depasit' }
  if (r.retea) return { ok: false, eroare: 'token_indisponibil' }
  if (r.preaMare) return { ok: false, eroare: 'token_invalid', http: r.status, diagnostic: diagnosticRaspuns(r, { faraCorp: true }) }
  // 400 / 401 / 403 = credențiale / cerere refuzate (determinist); 3xx / 5xx / altceva = indisponibil
  if ([400, 401, 403].includes(r.status)) return { ok: false, eroare: 'token_refuzat', http: r.status }
  if (r.status < 200 || r.status > 299) return { ok: false, eroare: 'token_indisponibil', http: r.status }
  let j
  try { j = JSON.parse(r.text) } catch (_) { return { ok: false, eroare: 'token_invalid', http: r.status, diagnostic: diagnosticRaspuns(r, { faraCorp: true }) } }
  const tok = esteObiect(j) ? j.access_token : null
  const tip = esteObiect(j) ? j.token_type : null
  if (typeof tok !== 'string' || !/^[!-~]{1,8192}$/.test(tok) || (tip != null && !(typeof tip === 'string' && /^bearer$/i.test(tip)))) {
    return { ok: false, eroare: 'token_invalid', http: r.status, diagnostic: diagnosticRaspuns(r, { faraCorp: true }) }
  }
  return { ok: true, token: tok }
}

// Următoarea pagină din Fleet.Links (rel = next, cel mult unul). Href relativ sau absolut, DOAR https pe originea endpoint-ului.
// Întoarce { ok: true, url: string | null } sau { ok: false }.
export function paginaUrmatoare(links, curent, origine) {
  if (links === undefined || links === null) return { ok: true, url: null }
  if (!Array.isArray(links)) return { ok: false }
  const next = []
  for (const l of links) {
    if (!esteObiect(l)) return { ok: false }
    if (typeof l.rel === 'string' && l.rel.toLowerCase() === 'next') next.push(l)
  }
  if (next.length === 0) return { ok: true, url: null }
  if (next.length > 1 || typeof next[0].href !== 'string' || !next[0].href) return { ok: false }
  let u
  try { u = new URL(next[0].href, curent) } catch (_) { return { ok: false } }
  if (u.protocol !== 'https:' || u.origin !== origine || u.username || u.password) return { ok: false }
  u.hash = ''
  return { ok: true, url: u.href }
}

// ── răspunsul XML (ISO 15143-3 / AEMP 2.0) — 19.12.2026: din edge-ul Supabase FleetLink răspunde text/xml deși cererea are
// „Accept: application/json” (de pe server, același antet dă JSON). JSON rămâne calea principală; XML-ul se citește doar dacă JSON-ul nu se
// poate citi. Parser propriu, fără dependențe: elemente, atribute, text, CDATA, entitățile XML de bază și numerice; prefixele de namespace se
// ignoră. DOCTYPE / ENTITY / instrucțiuni de procesare (în afara declarației) = refuz (fără entități externe). Limite: adâncime, noduri.
export const LIMITE_XML = Object.freeze({ adancime: 32, noduri: 200000, atributePeElement: 64, nsPeElement: 16 })
const NS_XML = 'http://www.w3.org/XML/1998/namespace'
export const NS_ISO = 'http://standards.iso.org/iso/15143/-3'
const ENT = Object.freeze({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })
const areEnt = k => Object.prototype.hasOwnProperty.call(ENT, k)
function decodeazaEnt(t) {
  // strict: orice „&” care nu începe o referință cunoscută (cele 5 de bază sau numerică validă) = refuz (nu se lasă ca text)
  return t.replace(/&(#x[0-9a-fA-F]{1,6};|#[0-9]{1,7};|[A-Za-z][A-Za-z0-9]{0,15};)?/g, (m, e) => {
    if (!e) throw new Error('xml: & fara referinta')
    const r = e.slice(0, -1)
    if (r[0] === '#') {
      const n = r[1] === 'x' ? parseInt(r.slice(2), 16) : parseInt(r.slice(1), 10)
      if (!(n > 0 && n <= 0x10ffff) || (n >= 0xd800 && n <= 0xdfff)) throw new Error('xml: referinta numerica invalida')
      return String.fromCodePoint(n)
    }
    if (!areEnt(r)) throw new Error('xml: entitate necunoscuta')
    return ENT[r]
  })
}
// sfârșitul tagului: primul „>” în afara ghilimelelor (r1: „>” în valoarea unui atribut nu închide tagul)
function sfarsitTag(s, de) {
  let q = null
  for (let k = de; k < s.length; k++) {
    const c = s[k]
    if (q) { if (c === q) q = null } else if (c === '"' || c === "'") q = c; else if (c === '>') return k
  }
  return -1
}
// text → arbore { nume (local), ns (URI sau ''), atr: {local: valoare} (doar atributele fără prefix sau din NS_ISO), copii, text } sau aruncă.
// r1: namespace-uri rezolvate (xmlns / xmlns:p pe fiecare element, moștenite); închiderea se compară pe numele CALIFICAT; atribute duplicate =
// refuz; prefix nedeclarat = refuz.
export function parseazaXml(text) {
  const s = String(text)
  let i = 0, noduri = 0
  const stiva = [], rad = { nume: null, ns: '', atr: {}, copii: [], text: '', q: null, nsMap: Object.assign(Object.create(null), { '': '', xml: NS_XML }) }
  let crt = rad
  if (s.charCodeAt(0) === 0xfeff) i = 1
  while (i < s.length) {
    const lt = s.indexOf('<', i)
    if (lt < 0) { crt.text += decodeazaEnt(s.slice(i)); break }
    if (lt > i) crt.text += decodeazaEnt(s.slice(i, lt))
    if (s.startsWith('<?', lt)) {
      const e = s.indexOf('?>', lt); if (e < 0) throw new Error('xml: ?> lipsa')
      if (!/^<\?xml[\s?]/.test(s.slice(lt, lt + 6)) || lt !== (s.charCodeAt(0) === 0xfeff ? 1 : 0)) throw new Error('xml: instructiune de procesare')
      i = e + 2; continue
    }
    if (s.startsWith('<!--', lt)) {
      const e = s.indexOf('-->', lt + 4); if (e < 0) throw new Error('xml: comentariu neinchis')
      if (s.slice(lt + 4, e).includes('--') || s[e - 1] === '-') throw new Error('xml: -- in comentariu')
      i = e + 3; continue
    }
    if (s.startsWith('<![CDATA[', lt)) {
      if (crt === rad) throw new Error('xml: CDATA in afara radacinii')
      const e = s.indexOf(']]>', lt + 9); if (e < 0) throw new Error('xml: CDATA neinchis'); crt.text += s.slice(lt + 9, e); i = e + 3; continue
    }
    if (s.startsWith('<!', lt)) throw new Error('xml: DOCTYPE / declaratie refuzata')
    const gt = sfarsitTag(s, lt + 1); if (gt < 0) throw new Error('xml: > lipsa')
    let tag = s.slice(lt + 1, gt)
    if (tag[0] === '/') {
      const q = tag.slice(1).trim()
      if (!stiva.length || crt.q !== q) throw new Error('xml: inchidere nepotrivita')
      crt = stiva.pop(); i = gt + 1; continue
    }
    const gol = tag.endsWith('/'); if (gol) tag = tag.slice(0, -1)
    const m = /^([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)([\s\S]*)$/.exec(tag); if (!m) throw new Error('xml: element invalid')
    const reA = /\s+([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)\s*=\s*("([^"<]*)"|'([^'<]*)')/y
    const rest = m[2], brute = [], vazuteBrute = new Set()
    let pos = 0, nrNs = 0
    for (;;) {
      if (/^\s*$/.test(rest.slice(pos))) break
      reA.lastIndex = pos; const a = reA.exec(rest); if (!a) throw new Error('xml: atribut invalid')
      // r2: Set (fără cost pătratic) + limite pe element
      if (vazuteBrute.has(a[1])) throw new Error('xml: atribut duplicat')
      vazuteBrute.add(a[1])
      if (brute.length >= LIMITE_XML.atributePeElement) throw new Error('xml: prea multe atribute')
      if ((a[1] === 'xmlns' || a[1].startsWith('xmlns:')) && ++nrNs > LIMITE_XML.nsPeElement) throw new Error('xml: prea multe declaratii xmlns')
      brute.push([a[1], decodeazaEnt(a[3] ?? a[4])]); pos = reA.lastIndex
    }
    const nsMap = Object.assign(Object.create(null), crt.nsMap)
    for (const [n, v] of brute) {
      if (n === 'xmlns') nsMap[''] = v
      else if (n.startsWith('xmlns:')) { const pr = n.slice(6); if (pr === 'xml' || pr === 'xmlns') throw new Error('xml: prefix rezervat redeclarat'); nsMap[pr] = v }
    }
    const rez = q => { const k = q.indexOf(':'); const pr = k < 0 ? '' : q.slice(0, k); if (!(pr in nsMap)) throw new Error('xml: prefix nedeclarat'); return { ns: nsMap[pr], local: k < 0 ? q : q.slice(k + 1) } }
    const en = rez(m[1])
    // r2: unicitatea pe numele EXTINS pentru TOATE atributele, înaintea filtrării; apoi doar cele fără namespace sau din NS_ISO
    const atr = {}, extinse = new Set()
    for (const [n, v] of brute) {
      if (n === 'xmlns' || n.startsWith('xmlns:')) continue
      const k = n.indexOf(':'), local = k < 0 ? n : n.slice(k + 1), ns = k < 0 ? '' : rez(n).ns
      const cheie = ns + '\u0000' + local
      if (extinse.has(cheie)) throw new Error('xml: atribut duplicat dupa namespace')
      extinse.add(cheie)
      if (ns && ns !== NS_ISO) continue
      if (Object.prototype.hasOwnProperty.call(atr, local)) throw new Error('xml: atribut duplicat dupa namespace')
      atr[local] = v
    }
    if (++noduri > LIMITE_XML.noduri) throw new Error('xml: prea multe noduri')
    const el = { nume: en.local, ns: en.ns, atr, copii: [], text: '', q: m[1], nsMap }
    if (crt === rad && rad.copii.length) throw new Error('xml: radacina')
    crt.copii.push(el)
    if (!gol) { if (stiva.length >= LIMITE_XML.adancime) throw new Error('xml: prea adanc'); stiva.push(crt); crt = el }
    i = gt + 1
  }
  if (stiva.length) throw new Error('xml: elemente neinchise')
  if (rad.copii.length !== 1 || rad.text.trim()) throw new Error('xml: radacina')
  return rad.copii[0]
}
// doar elementele FleetLink: namespace-ul ISO 15143-3 sau fără namespace (r1: un element din alt namespace nu e confundat cu un câmp)
const alNostru = el => el.ns === NS_ISO || el.ns === ''
const toti = (el, n) => el.copii.filter(c => c.nume === n && alNostru(c))
// exact UN element cu numele dat; 0 → null; mai multe → 'ambiguu'
const unic = (el, n) => { const t = toti(el, n); return t.length === 0 ? null : t.length === 1 ? t[0] : 'ambiguu' }
// r2: un câmp scalar (serie / Hour / rel / href) trebuie să fie FRUNZĂ: cu elemente copil = 'ambiguu' (textul din jurul lor nu se lipește)
const textEl = el => (el && el !== 'ambiguu' && el.copii.length === 0 ? el.text.trim() : null)
const frunza = el => el && el !== 'ambiguu' && el.copii.length === 0
// arbore Fleet (ISO 15143-3) → aceeași formă ca JSON-ul extins ({ Fleet: { Links: [{rel, href}], Equipment: [{ <serie>: { … } }] } }).
// r1: orice ambiguitate în utilaj (mai multe EquipmentHeader / SerialNumber / CumulativeOperatingHours / Hour) = utilajul INVALID (element gol,
// numărat de extrageCitiri), nu o citire aleasă; la fel lipsa seriei. Celelalte câmpuri = obiecte goale (doar numele contează, ca la JSON).
export function fleetDinXml(rad) {
  if (rad.nume !== 'Fleet' || !alNostru(rad)) return null
  // r2: o legătură ambiguă (rel / href duplicate sau cu copii, ori lipsă) NU devine „fără next” (ar opri paginarea cu succes): eroare
  // r3: valoarea vine dintr-o SINGURĂ sursă — element copil frunză SAU atribut pe Links (ambele / niciuna = ambiguu); goală = ambiguu
  const valLink = (l, n) => {
    const el = unic(l, n), are = Object.prototype.hasOwnProperty.call(l.atr, n)
    if (el === 'ambiguu' || (el && are) || (!el && !are)) throw new Error('xml: legatura ambigua')
    if (el && !frunza(el)) throw new Error('xml: legatura ambigua')
    const v = el ? textEl(el) : String(l.atr[n]).trim()
    if (!v) throw new Error('xml: legatura goala')
    return v
  }
  const links = toti(rad, 'Links').map(l => ({ rel: valLink(l, 'rel'), href: valLink(l, 'href') }))
  const echip = toti(rad, 'Equipment').map(eq => {
    const hdr = unic(eq, 'EquipmentHeader')
    if (!hdr || hdr === 'ambiguu') return {}
    const sn = unic(hdr, 'SerialNumber')
    if (!frunza(sn)) return {}
    const serie = textEl(sn); if (!serie) return {}
    const coh = unic(eq, 'CumulativeOperatingHours')
    if (coh === 'ambiguu') return {}
    const v = {}
    if (coh) {
      const h = unic(coh, 'Hour'); if (h && !frunza(h)) return {}
      v.CumulativeOperatingHours = { datetime: coh.atr.datetime ?? null, Hour: textEl(h) }
    }
    for (const c of eq.copii) if (alNostru(c) && c.nume !== 'EquipmentHeader' && c.nume !== 'CumulativeOperatingHours') v[c.nume] = {}
    return { [serie]: v }
  })
  return { Fleet: { version: rad.atr.version ?? null, snapshotTime: rad.atr.snapshotTime ?? null, Links: links, Equipment: echip } }
}
// JSON întâi; dacă nu e JSON și arată a XML (tip xml sau începe cu „<”), XML-ul ISO 15143-3. null = de neînțeles.
export function citesteCorpFleet(text, ct) {
  try { return { j: JSON.parse(text), format: 'json' } } catch (_) { /* nu e JSON */ }
  const t = String(text).replace(/^\uFEFF/, '').trimStart()
  if (!(t.startsWith('<') || /xml/i.test(ct || ''))) return null
  try { const j = fleetDinXml(parseazaXml(t)); return j ? { j, format: 'xml' } : null } catch (_) { return null }
}

// ── flota: TOATE paginile, prima = <endpoint>/1 ──
export async function citesteFlota(cfg, token, d) {
  let url = cfg.endpoint + '/1'
  const vazute = new Set(), echipamente = []
  let pagini = 0
  while (url) {
    if (vazute.has(url)) return { ok: false, eroare: 'paginare_invalida', pagini }
    if (pagini >= LIMITE.pagini) return { ok: false, eroare: 'paginare_prea_lunga', pagini }
    vazute.add(url)
    const r = await cerere(d, url, { method: 'GET', headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } })
    if (r.timp) return { ok: false, eroare: 'timp_depasit', pagini }
    if (r.retea) return { ok: false, eroare: 'flota_indisponibila', pagini }
    if (r.preaMare) return { ok: false, eroare: 'raspuns_invalid', http: r.status, pagini, diagnostic: diagnosticRaspuns(r) }
    if (r.status === 401 || r.status === 403) return { ok: false, eroare: 'flota_refuzata', http: r.status, pagini }
    if (r.status < 200 || r.status > 299) return { ok: false, eroare: 'flota_indisponibila', http: r.status, pagini }
    const cit = citesteCorpFleet(r.text, r.ct)
    if (!cit) return { ok: false, eroare: 'raspuns_invalid', http: r.status, pagini, diagnostic: diagnosticRaspuns(r) }
    const j = cit.j
    const fleet = esteObiect(j) ? j.Fleet : null
    if (!esteObiect(fleet)) return { ok: false, eroare: 'raspuns_invalid', http: r.status, pagini, diagnostic: diagnosticRaspuns(r) }
    const eq = fleet.Equipment
    if (eq !== undefined && eq !== null && !Array.isArray(eq)) return { ok: false, eroare: 'raspuns_invalid', http: r.status, pagini, diagnostic: diagnosticRaspuns(r) }
    pagini++
    for (const el of eq || []) echipamente.push(el)
    if (echipamente.length > LIMITE.utilaje) return { ok: false, eroare: 'prea_multe_utilaje', pagini }
    const urm = paginaUrmatoare(fleet.Links, url, cfg.origine)
    if (!urm.ok) return { ok: false, eroare: 'paginare_invalida', pagini }
    url = urm.url
  }
  return { ok: true, pagini, echipamente }
}

// ── extragerea: fiecare element din Equipment = un obiect cu O SINGURĂ cheie (seria) ──
// Nimic nu dispare tacit (L12): elementele necitibile = `invalide`, utilajele fără CumulativeOperatingHours = `fara_ore`, ambele în jurnal.
// `campuri` = numele câmpurilor văzute (doar nume, cel mult LIMITE.campuri; pentru faza 2 — alarme / mentenanță — fără valori).
export function extrageCitiri(echipamente) {
  const citiri = [], campuri = new Set()
  let invalide = 0, faraOre = 0
  for (const el of echipamente || []) {
    if (!esteObiect(el)) { invalide++; continue }
    const chei = Object.keys(el)
    if (chei.length !== 1) { invalide++; continue }
    const serie = serieCanonica(chei[0]), v = el[chei[0]]
    if (!serie || !esteObiect(v)) { invalide++; continue }
    for (const k of Object.keys(v)) if (CAMP.test(k) && campuri.size < LIMITE.campuri) campuri.add(k)
    const coh = v.CumulativeOperatingHours
    if (coh === undefined || coh === null) { faraOre++; continue }
    const ore = esteObiect(coh) ? oreValide(coh.Hour) : null
    const la = esteObiect(coh) ? momentValid(coh.datetime) : null
    if (ore === null || la === null) { invalide++; continue }
    citiri.push({ serie, citit_la: la, ore })
  }
  return { citiri, invalide, fara_ore: faraOre, campuri: [...campuri].sort() }
}

// Rezultatul trimis la fn_fleetlink_rulare_inchide. Nu aruncă: orice excepție neprevăzută = 'eroare_interna'.
export async function citesteFleetLink(env, d) {
  try {
    const c = citesteConfig(env)
    if (!c.ok) return { eroare: c.eroare }
    const t = await obtineToken(c.cfg, d)
    if (!t.ok) return { eroare: t.eroare, http_status: t.http ?? null, ...(t.diagnostic ? { diagnostic: t.diagnostic } : {}) }
    const f = await citesteFlota(c.cfg, t.token, d)
    if (!f.ok) return { eroare: f.eroare, http_status: f.http ?? null, pagini: f.pagini ?? 0, ...(f.diagnostic ? { diagnostic: f.diagnostic } : {}) }
    const x = extrageCitiri(f.echipamente)
    return { eroare: null, pagini: f.pagini, utilaje_citite: f.echipamente.length, fara_ore: x.fara_ore, invalide: x.invalide, campuri: x.campuri, citiri: x.citiri }
  } catch (_) {
    return { eroare: 'eroare_interna' }
  }
}

const CONTOARE = ['pagini', 'utilaje_citite', 'fara_ore', 'invalide', 'legate', 'nelegate', 'ambigue', 'noi_valide', 'suspecte', 'repetate', 'conflicte']

// O rulare completă. apelant = 'cron' | 'buton'; userId doar la buton (verificat de poartă). Întoarce { status, body } (body fără serii / date FleetLink).
export async function ruleazaSync({ sb, env, fetch, apelant, userId = null, acum = () => Date.now() }) {
  const p = await sb.rpc('fn_fleetlink_rulare_porneste', { p_apelant: apelant, p_user: apelant === 'buton' ? userId : null })
  if (p.error) return { status: p.error.code === '42501' ? 403 : 500, body: { ok: false, error: p.error.code === '42501' ? 'fara_drept' : 'scriere_bd' } }
  if (!p.data || p.data.ok !== true || !Number.isSafeInteger(p.data.rulare)) {
    const motiv = p.data?.motiv === 'prea_des' ? 'prea_des' : p.data?.motiv === 'ocupat' ? 'ocupat' : 'scriere_bd'
    return { status: motiv === 'scriere_bd' ? 500 : 409, body: { ok: false, error: motiv } }
  }
  const rulare = p.data.rulare
  const { diagnostic = null, ...rez } = await citesteFleetLink(env, { fetch, acum, termen: acum() + LIMITE.termenTotalMs })
  // diagnosticul NU pleacă în BD (închiderea refuză chei necunoscute): doar în jurnal și în răspuns
  const i = await sb.rpc('fn_fleetlink_rulare_inchide', { p_rulare: rulare, p_rezultat: rez })
  // L05: eroare la închidere = rezultat NECUNOSCUT (poate s-a scris): nu se reîncearcă de aici; rularea rămasă „în curs” devine „abandonată”
  // după 15 minute, la următoarea pornire. Citirile sunt idempotente (serie + moment), deci rularea următoare reconciliază.
  if (i.error || !esteObiect(i.data)) return { status: 500, body: { ok: false, rulare, error: 'rezultat_necunoscut', ...(diagnostic ? { diagnostic } : {}) } }
  const contoare = {}
  for (const k of CONTOARE) contoare[k] = Number.isSafeInteger(i.data[k]) ? i.data[k] : (Number.isSafeInteger(rez[k]) ? rez[k] : null)
  return { status: 200, body: { ok: i.data.ok === true, rulare, stare: i.data.stare ?? null, eroare: i.data.eroare ?? null, deja: i.data.deja === true, contoare, ...(diagnostic ? { diagnostic } : {}) } }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status, b) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Poarta (verify_jwt NU ajunge: cheia anon e și ea un JWT valid — PR #318):
//   'cron'  = antetul x-intern-secret verificat în BD (esteApelIntern din _shared/poartaIntern.ts, injectat);
//   'buton' = JWT de utilizator real (auth.getUser) + fn_fleetlink_poate_porni() = true cerut CU JWT-ul lui (owner / admin logistică; L08);
//   altfel 401 (fără utilizator) / 403 (fără drept sau verificare eșuată). Orice eroare → refuz (fail closed).
export async function poarta(req, deps) {
  try { if (await deps.esteApelIntern(req, deps.sb)) return { ok: true, apelant: 'cron', userId: null } } catch (_) { /* continuă cu JWT-ul */ }
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim()
  if (!jwt) return { ok: false, status: 401 }
  try {
    const { data: u, error } = await deps.sb.auth.getUser(jwt)
    const uid = !error && typeof u?.user?.id === 'string' && UUID.test(u.user.id) ? u.user.id : null
    if (!uid) return { ok: false, status: 401 }
    const { data: drept, error: e2 } = await deps.sbUtilizator(jwt).rpc('fn_fleetlink_poate_porni')
    if (e2 || drept !== true) return { ok: false, status: 403 }
    return { ok: true, apelant: 'buton', userId: uid }
  } catch (_) {
    return { ok: false, status: 403 }
  }
}

// deps = { sb (service_role: DOAR cele două RPC-uri ale rulării + poarta), sbUtilizator(jwt), esteApelIntern, env, fetch, acum? }
export async function handler(req, deps) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json(405, { ok: false, error: 'doar POST' })
  const g = await poarta(req, deps)
  if (!g.ok) return json(g.status, { ok: false, error: g.status === 401 ? 'neautorizat' : 'fara_drept' })
  let r
  try {
    r = await ruleazaSync({ sb: deps.sb, env: deps.env, fetch: deps.fetch, apelant: g.apelant, userId: g.userId, acum: deps.acum })
  } catch (_) {
    r = { status: 500, body: { ok: false, error: 'eroare_interna' } }
  }
  // jurnalul funcției: apelantul, codurile / contoarele și, DOAR la un răspuns de neînțeles, diagnosticul curățat (fără serii, fără token)
  console.log('fleetlink-sync', JSON.stringify({ apelant: g.apelant, status: r.status, ok: r.body.ok, stare: r.body.stare ?? null, eroare: r.body.eroare ?? r.body.error ?? null, contoare: r.body.contoare ?? null, diagnostic: r.body.diagnostic ?? null }))
  // r2: cronul (pg_net) păstrează corpul răspunsului în BD (net._http_response) → către cron fără diagnostic; acesta rămâne în jurnal
  const { diagnostic: _d, ...faraDiag } = r.body
  return json(r.status, { ...(g.apelant === 'cron' ? faraDiag : r.body), apelant: g.apelant })
}
