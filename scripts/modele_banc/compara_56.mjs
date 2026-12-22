// Banc de comparație între două modele Claude (pregătirea trecerii pe 5.6, 22.12.2026): ACELAȘI prompt + ACELEAȘI documente pe
// modelul vechi și pe cel nou; salvează răspunsurile brute, textul, tokenii, costul și durata, plus un rând de rezumat.
// Pașii de rulare: scripts/modele_banc/README.md. Nu scrie nimic în BD, nu atinge ERP-ul: doar Anthropic API + fișiere locale.
//
// Reguli (docs/paw/LECTII_REVIEW.md):
//  - cheia vine DOAR din variabila de mediu ANTHROPIC_API_KEY; nu se scrie în fișiere, nu se afișează, nu intră în mesajele de eroare;
//  - destinația e FIXĂ (DESTINATIE, paw-data\out\modele_56), fără opțiune care s-o schimbe; fiecare cale scrisă se verifică DUPĂ
//    rezolvare (realpath): legături / joncțiuni, „..”, separatori în nume și fișiere existente = refuz (vezi destinatie());
//    componentele existente se verifică ÎNAINTEA oricărei creări (se creează doar ultimul nivel); fișierele cumulate cu hard link
//    (nlink > 1) = refuz, verificat pe handle-ul deschis (r3);
//  - L22: înaintea apelului plătit se numără tokenii (count_tokens, gratuit) și se calculează costul MAXIM (intrare + max_tokens ieșire);
//    plafonul (--plafon-usd, implicit 1 USD) e TOTAL, pe toate rulările: registrul durabil registru_cost.jsonl din destinație
//    (rezervare scrisă cu fsync ÎNAINTEA fiecărui apel plătit, rezultat după), sub lacăt exclusiv (registru_cost.lock, creat cu O_EXCL,
//    ținut toată rularea; al doilea proces refuză). La pornire: deja angajat = rezervări fără rezultat + costuri reale + necunoscute
//    (la costul maxim); deja angajat + maximul rulării peste plafon = refuz, fără niciun apel plătit;
//    model fără tarif cunoscut = refuz, până se dă tariful explicit (--pret-nou in,out în $ / 1M tokeni) — nu se inventează;
//  - L05: timeout / eroare de rețea / 5xx / crash = rezultat „necunoscut” (cost necunoscut), fără reîncercare automată: același apel
//    (identitate = sha256 pe corpul exact al cererii + repetarea) NU mai pornește până nu îl reconciliază un om (--reconciliaza);
//  - L21: răspunsul se ia după tip (doar blocurile `text`), stop_reason se raportează (max_tokens / refusal = rezultat incomplet).
// Fără dependențe: Node 20+ (fetch). Tarifele modelelor cunoscute vin din supabase/functions/_shared/modele.mjs.
import { createHash, randomUUID } from 'node:crypto'
import { closeSync, constants as fsConstants, existsSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync,
  statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { MODEL_SONNET, PRET } from '../../supabase/functions/_shared/modele.mjs'

export const URL_MESAJE = 'https://api.anthropic.com/v1/messages'
export const URL_NUMARARE = 'https://api.anthropic.com/v1/messages/count_tokens'
export const VERSIUNE_API = '2023-06-01'
// Destinația FIXĂ a rezultatelor (răspunsuri brute, texte extrase din documente, registrul de cost). Nu e în repo și nu se schimbă
// din linia de comandă.
export const DESTINATIE = 'C:\\Users\\Public\\paw-data\\out\\modele_56'
export const REGISTRU = 'registru_cost.jsonl'
export const LACAT = 'registru_cost.lock'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const CAZURI = Object.freeze(['ofertare_scan', 'aviz_e3', 'buletin_ndt', 'cantitati', 'arbitraj_ocr'])
export const GANDIRE = Object.freeze(['omis', 'between_tools', 'disabled', 'adaptive'])
const TIP_IMAGINE = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }
const TIP_TEXT = new Set(['.txt', '.md', '.csv', '.json'])
export const MAX_OCTETI_DOC = 30 * 1024 * 1024
export const MAX_OCTETI_TOTAL = 30 * 1024 * 1024
const ID_VALID = /^claude-[a-z0-9-]{1,60}$/

/** Argumentele din linia de comandă → configurație validată (aruncă Error cu mesaj în română la orice abatere).
 *  Două moduri: bancul (implicit) și `--reconciliaza <id rezervare> --cost-real-usd <x>` (un om închide un apel „necunoscut” cu
 *  costul văzut în consola Anthropic; fără niciun apel). Destinația NU e argument (DESTINATIE e fixă). */
export function citesteArgumente(argv) {
  const urm = (i, nume) => { if (i + 1 >= argv.length || String(argv[i + 1]).startsWith('--')) throw new Error(`lipsește valoarea pentru ${nume}`); return argv[i + 1] }
  if (argv[0] === '--reconciliaza') {
    const r = { mod: 'reconciliere', id: urm(0, '--reconciliaza'), costUsd: null }
    if (argv[2] !== '--cost-real-usd' || argv.length !== 4) throw new Error('reconciliere: --reconciliaza <id rezervare> --cost-real-usd <cost din consola Anthropic>, nimic altceva')
    r.costUsd = Number(urm(2, '--cost-real-usd'))
    if (!UUID.test(r.id)) throw new Error('--reconciliaza: ID de rezervare invalid (UUID din registru_cost.jsonl)')
    if (!/^[0-9]+(?:\.[0-9]+)?$/.test(argv[3]) || !Number.isFinite(r.costUsd) || r.costUsd > 20) throw new Error('--cost-real-usd: număr ≥ 0 și ≤ 20, cu punct zecimal')
    return r
  }
  const c = { mod: 'banc', docs: [], vechi: MODEL_SONNET, nou: null, caz: null, prompt: null, text: null, maxTokens: 8000, gandire: 'omis',
    plafonUsd: 1, pretNou: null, repetari: 1, doarEstimare: false, locPrompt: 'user', schema: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    switch (a) {
      case '--caz': c.caz = urm(i, a); i++; break
      case '--doc': c.docs.push(urm(i, a)); i++; break
      case '--prompt': c.prompt = urm(i, a); i++; break
      case '--text': c.text = urm(i, a); i++; break
      case '--vechi': c.vechi = urm(i, a); i++; break
      case '--nou': c.nou = urm(i, a); i++; break
      case '--max-tokens': c.maxTokens = Number(urm(i, a)); i++; break
      case '--gandire': c.gandire = urm(i, a); i++; break
      case '--plafon-usd': c.plafonUsd = Number(urm(i, a)); i++; break
      case '--pret-nou': c.pretNou = urm(i, a); i++; break
      case '--repetari': c.repetari = Number(urm(i, a)); i++; break
      case '--loc-prompt': c.locPrompt = urm(i, a); i++; break
      case '--schema': c.schema = urm(i, a); i++; break
      case '--doar-estimare': c.doarEstimare = true; break
      default: throw new Error(`argument necunoscut: ${a}`)
    }
  }
  if (!CAZURI.includes(c.caz)) throw new Error(`--caz trebuie să fie unul din: ${CAZURI.join(', ')}`)
  if (!c.docs.length) throw new Error('cel puțin un --doc <cale>')
  if (!c.prompt) throw new Error('--prompt <fișier cu instrucțiunile> este obligatoriu (vezi prompturi/ din README)')
  for (const [n, v] of [['--vechi', c.vechi], ['--nou', c.nou]]) if (typeof v !== 'string' || !ID_VALID.test(v)) throw new Error(`${n}: ID de model invalid sau lipsă`)
  if (c.vechi === c.nou) throw new Error('--vechi și --nou sunt același model')
  if (!Number.isInteger(c.maxTokens) || c.maxTokens < 1 || c.maxTokens > 64000) throw new Error('--max-tokens: întreg între 1 și 64000')
  if (!GANDIRE.includes(c.gandire)) throw new Error(`--gandire: ${GANDIRE.join(' / ')}`)
  if (!['user', 'system'].includes(c.locPrompt)) throw new Error('--loc-prompt: user (după documente, ca la citirea Ofertare) sau system')
  if (!Number.isFinite(c.plafonUsd) || c.plafonUsd <= 0 || c.plafonUsd > 20) throw new Error('--plafon-usd: număr > 0 și ≤ 20')
  if (!Number.isInteger(c.repetari) || c.repetari < 1 || c.repetari > 5) throw new Error('--repetari: întreg între 1 și 5')
  if (c.pretNou !== null) {
    const m = /^([0-9]+(?:\.[0-9]+)?),([0-9]+(?:\.[0-9]+)?)$/.exec(c.pretNou)
    if (!m || !(Number(m[1]) > 0) || !(Number(m[2]) > 0)) throw new Error('--pret-nou: „intrare,iesire” în $ pe 1M tokeni, cu punct zecimal (ex. 2,10 = 2 $ intrare și 10 $ ieșire; 0.5,2.5)')
    c.pretNou = { in: Number(m[1]) / 1e6, out: Number(m[2]) / 1e6 }
  }
  return c
}

/** Tariful unui model: din modele.mjs (cu treapta lui), altfel --pret-nou pentru modelul nou; altfel null (= refuz). */
export function tarif(model, cfg) {
  if (Object.hasOwn(PRET, model)) return PRET[model]
  if (model === cfg.nou && cfg.pretNou) return cfg.pretNou
  return null
}

/** Rata aplicabilă pentru numărul dat de tokeni de intrare (treapta „peste prag”, unde există). */
export function rata(t, tokeniIntrare) {
  return t.prag !== undefined && t.peste && tokeniIntrare > t.prag ? t.peste : t
}

/** Costul MAXIM al unui apel (intrarea numărată + tot plafonul de ieșire la rata de ieșire). */
export const costMaxim = (t, tokeniIntrare, maxTokens) => { const r = rata(t, tokeniIntrare); return tokeniIntrare * r.in + maxTokens * r.out }

/** Costul real din `usage`; null dacă usage lipsește sau e incomplet (= cost necunoscut, nu 0). Cache-ul nu e folosit (fără cache_control). */
export function costReal(t, usage) {
  const tin = usage?.input_tokens, tout = usage?.output_tokens
  if (!Number.isFinite(tin) || !Number.isFinite(tout)) return null
  const cr = usage.cache_read_input_tokens || 0, cw = usage.cache_creation_input_tokens || 0
  const r = rata(t, tin + cr + cw)
  return tin * r.in + tout * r.out + cr * r.in * 0.1 + cw * r.in * 1.25
}

/** Blocurile de conținut ale mesajului: documentele (PDF / imagine / text) + textul suplimentar (ex. citirile OCR la arbitraj). */
export function construiesteContinut(docs, textSuplimentar) {
  const blocuri = [], amprente = []
  let total = 0
  for (const d of docs) {
    const b = d.octeti
    if (b.length === 0) throw new Error(`${d.nume}: fișier gol`)
    if (b.length > MAX_OCTETI_DOC) throw new Error(`${d.nume}: peste ${MAX_OCTETI_DOC} octeți`)
    total += b.length
    if (total > MAX_OCTETI_TOTAL) throw new Error(`documentele au împreună peste ${MAX_OCTETI_TOTAL} octeți`)
    const ext = extname(d.nume).toLowerCase()
    amprente.push({ nume: d.nume, octeti: b.length, sha256: createHash('sha256').update(b).digest('hex') })
    if (ext === '.pdf') {
      if (b.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error(`${d.nume}: nu începe cu %PDF-`)
      blocuri.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b.toString('base64') } })
    } else if (TIP_IMAGINE[ext]) {
      blocuri.push({ type: 'image', source: { type: 'base64', media_type: TIP_IMAGINE[ext], data: b.toString('base64') } })
    } else if (TIP_TEXT.has(ext)) {
      blocuri.push({ type: 'text', text: `<document nume="${basename(d.nume).replace(/[<>"]/g, '_')}">\n${b.toString('utf8')}\n</document>` })
    } else throw new Error(`${d.nume}: tip nesuportat (PDF, imagine PNG/JPEG/WEBP/GIF sau text)`)
  }
  if (textSuplimentar) blocuri.push({ type: 'text', text: textSuplimentar })
  return { blocuri, amprente }
}

/** Corpul cererii, identic pentru ambele modele (doar `model` diferă). Fără temperature / top_p / top_k (400 pe modelele 5.x).
 *  locPrompt 'user' = instrucțiunile DUPĂ documente, în mesajul utilizatorului (ca la citirea Ofertare); 'system' = prompt de sistem.
 *  schema = răspuns structurat (output_config.format json_schema), ca la extragerea cantităților. */
export function corpCerere(model, prompt, blocuri, maxTokens, gandire, locPrompt = 'user', schema = null) {
  const continut = locPrompt === 'user' ? [...blocuri, { type: 'text', text: prompt }] : blocuri
  const corp = { model, max_tokens: maxTokens, messages: [{ role: 'user', content: continut }] }
  if (locPrompt === 'system') corp.system = prompt
  if (gandire !== 'omis') corp.thinking = { type: gandire }
  if (schema) corp.output_config = { format: { type: 'json_schema', schema } }
  return corp
}

/** Textul răspunsului: DOAR blocurile `text` (pot veni întâi blocuri `thinking`). */
export const textRaspuns = (data) => (Array.isArray(data?.content) ? data.content : []).filter((b) => b?.type === 'text').map((b) => b.text || '').join('\n')

/** Numerele dintr-un text (cu separatori RO/EN păstrați ca text), pentru o comparație grosieră între răspunsuri. */
export const numere = (s) => String(s || '').match(/[-+]?[0-9]+(?:[.,][0-9]+)*/g) || []

/** Diferența simetrică pe multiseturi de numere: câte apar doar într-unul (cu multiplicitate). */
export function diferentaNumere(a, b) {
  const n = new Map()
  for (const x of a) n.set(x, (n.get(x) || 0) + 1)
  for (const x of b) n.set(x, (n.get(x) || 0) - 1)
  let doarA = 0, doarB = 0
  for (const v of n.values()) { if (v > 0) doarA += v; else doarB -= v }
  return { doar_vechi: doarA, doar_nou: doarB }
}

const antete = (cheie) => ({ 'x-api-key': cheie, 'anthropic-version': VERSIUNE_API, 'content-type': 'application/json' })
// Mesajul de eroare al API-ului, scurtat; cheia nu ajunge niciodată aici (nu e în răspuns), dar tăiem oricum la 300 de caractere.
const scurt = (s) => String(s || '').replace(/sk-ant-[A-Za-z0-9_-]+/g, '[cheie]').slice(0, 300)

/** Numără tokenii de intrare (gratuit). Întoarce { ok, tokeni } sau { ok:false, eroare, status }. */
export async function numaraTokeni(fetchImpl, cheie, corp) {
  const { max_tokens: _m, ...faraMax } = corp
  let r
  try { r = await fetchImpl(URL_NUMARARE, { method: 'POST', headers: antete(cheie), body: JSON.stringify(faraMax), signal: AbortSignal.timeout(120_000) }) } catch (e) {
    return { ok: false, status: null, eroare: 'rețea / timeout la numărare: ' + scurt(e?.name || e) }
  }
  const txt = await r.text()
  if (!r.ok) return { ok: false, status: r.status, eroare: scurt(txt) }
  let j
  try { j = JSON.parse(txt) } catch (_) { return { ok: false, status: r.status, eroare: 'răspuns de numărare fără JSON' } }
  return Number.isInteger(j?.input_tokens) && j.input_tokens > 0 ? { ok: true, tokeni: j.input_tokens } : { ok: false, status: r.status, eroare: 'răspuns de numărare fără input_tokens' }
}

/** Apelul plătit. Clasificare: ok (200 + JSON) / esec (4xx determinist) / necunoscut (rețea, timeout, 5xx, JSON stricat). */
export async function apeleaza(fetchImpl, cheie, corp, timeoutMs = 600_000) {
  const t0 = Date.now()
  let r
  try { r = await fetchImpl(URL_MESAJE, { method: 'POST', headers: antete(cheie), body: JSON.stringify(corp), signal: AbortSignal.timeout(timeoutMs) }) } catch (e) {
    return { stare: 'necunoscut', status: null, eroare: 'rețea / timeout: ' + scurt(e?.name || e), durata_ms: Date.now() - t0 }
  }
  const txt = await r.text()
  const durata_ms = Date.now() - t0
  if (r.status >= 500) return { stare: 'necunoscut', status: r.status, eroare: scurt(txt), durata_ms }
  if (!r.ok) return { stare: 'esec', status: r.status, eroare: scurt(txt), durata_ms }
  try { return { stare: 'ok', status: r.status, raspuns: JSON.parse(txt), durata_ms } } catch (_) {
    return { stare: 'necunoscut', status: r.status, eroare: 'HTTP 200 fără JSON valid', durata_ms }
  }
}

const sigur = (s) => String(s).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80)
const csv = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
export const COLOANE_REZUMAT = ['data', 'caz', 'documente_sha256', 'model', 'repetare', 'stare', 'status_http', 'stop_reason', 'tokeni_in', 'tokeni_out',
  'cost_usd', 'durata_ms', 'caractere_text', 'numere_doar_vechi', 'numere_doar_nou', 'gandire', 'max_tokens', 'dosar']

// ── destinația (P1: scrieri DOAR în dosarul fix, verificate după rezolvarea căii) ───────────────────────────────────────────
const egaleCai = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
const lstatSauNull = (p) => { try { return lstatSync(p) } catch (e) { if (e?.code === 'ENOENT') return null; throw e } }
const { O_WRONLY, O_APPEND } = fsConstants

/** Dosar obișnuit EXISTENT a cărui cale rezolvată (realpath: toate componentele, cu legături / joncțiuni / nume scurte 8.3
 *  rezolvate) e identică cu cea scrisă; altfel Error. Nu creează nimic. */
function verificaDosar(p, ce) {
  const st = lstatSauNull(p)
  if (!st) throw new Error(`${ce} ${p} nu există — refuz (nu se creează lanțul de dosare; doar ultimul nivel, după verificare)`)
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${ce} ${p} nu e un dosar obișnuit (legătură / joncțiune refuzată)`)
  const real = realpathSync.native(p)
  if (!egaleCai(real, p)) throw new Error(`${ce} ${p} se rezolvă în altă parte (${real}) — refuz`)
}

/** Handle-ul deschis pe calea `p` trebuie să fie un fișier obișnuit cu UN singur nume (nlink = 1: fără hard link spre alt loc),
 *  același fișier ca intrarea din dosar (lstat după deschidere: nu legătură, același dispozitiv + index). Verificarea e pe handle,
 *  deci prinde și o înlocuire făcută între verificarea căii și deschidere. */
export function verificaHandle(fd, p) {
  const f = fstatSync(fd, { bigint: true })
  const l = lstatSync(p, { bigint: true })
  if (!f.isFile() || f.nlink !== 1n || l.isSymbolicLink() || !l.isFile() || l.ino !== f.ino || l.dev !== f.dev) {
    throw new Error(`${p} nu e un fișier obișnuit cu un singur nume (hard link / legătură / înlocuit) — refuz`)
  }
}

/** Scrierile bancului, închise în `radacina` (în producție DOAR DESTINATIE — vezi depProductie). Nu atinge discul până la prima
 *  operație. Reguli: ÎNAINTEA oricărei creări, dosarul părinte al rădăcinii (paw-data\out) trebuie să existe și să fie un dosar
 *  obișnuit a cărui cale rezolvată (realpath) e IDENTICĂ cu cea scrisă — deci nicio componentă existentă nu e legătură / joncțiune;
 *  se creează doar ultimul nivel (rădăcina, fără `recursive`), apoi se reverifică; numele sunt simple (fără separatori, „:”, „.”,
 *  „..”), cel mult dosar + fișier; dosarul părinte al fiecărei căi se reverifică prin realpath; fișierele de rezultat se creează
 *  doar noi (O_EXCL); fișierele cumulate (rezumat, registru) trebuie să fie fișiere obișnuite cu un singur nume (nlink = 1), nu
 *  legături, verificate pe handle-ul deschis (verificaHandle). */
export function destinatie(radacina) {
  const rad = resolve(radacina)
  let verificata = false
  function pregateste() {
    if (verificata) return
    const parinte = dirname(rad)
    if (egaleCai(parinte, rad)) throw new Error(`destinația ${rad} e rădăcina unui disc — refuz`)
    verificaDosar(parinte, 'dosarul părinte al destinației')      // componentele existente, ÎNAINTEA oricărei creări
    if (!lstatSauNull(rad)) {
      try { mkdirSync(rad) } catch (e) { if (e?.code !== 'EEXIST') throw e }   // doar ultimul nivel; EEXIST = reverificat mai jos
    }
    verificaDosar(parinte, 'dosarul părinte al destinației')
    verificaDosar(rad, 'destinația')
    verificata = true
  }
  function cale(...parti) {
    pregateste()
    if (parti.length < 1 || parti.length > 2) throw new Error('cale nepermisă în destinație')
    for (const x of parti) {
      if (typeof x !== 'string' || x === '' || x === '.' || x === '..' || /[\\/:\0]/.test(x) || x.length > 120) throw new Error(`nume nepermis în destinație: ${String(x).slice(0, 40)}`)
    }
    const p = resolve(rad, ...parti)
    const rel = relative(rad, p)
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) throw new Error('calea iese din destinație — refuz')
    const parinte = dirname(p)
    const st = lstatSync(parinte)
    if (st.isSymbolicLink() || !st.isDirectory() || !egaleCai(realpathSync.native(parinte), parinte)) throw new Error(`dosarul ${parinte} nu e un dosar obișnuit din destinație — refuz`)
    return p
  }
  const fisierObisnuit = (p) => {
    const l = lstatSauNull(p)
    if (l && (l.isSymbolicLink() || !l.isFile() || l.nlink !== 1)) throw new Error(`${p} nu e un fișier obișnuit cu un singur nume (hard link / legătură) — refuz`)
    return l
  }
  /** Adaugă la un fișier cumulat: deschis FĂRĂ creare (O_WRONLY | O_APPEND) dacă există, altfel creat nou (O_EXCL) cu antetul;
   *  scrierea are loc doar după verificaHandle pe handle-ul deschis. */
  function adaugaCumulat(p, continut, antet, durabil) {
    fisierObisnuit(p)
    let fd, nou = false
    try { fd = openSync(p, O_WRONLY | O_APPEND) } catch (e) {
      if (e?.code !== 'ENOENT') throw e
      fd = openSync(p, 'wx'); nou = true
    }
    try {
      verificaHandle(fd, p)
      writeSync(fd, nou && antet ? antet + continut : continut)
      if (durabil) fsyncSync(fd)
    } finally { closeSync(fd) }
  }
  return {
    get radacina() { return rad },
    /** Dosar NOU direct în destinație (existent = refuz, nu se amestecă rulările). Întoarce calea absolută. */
    dosarNou(nume) {
      const p = cale(nume)
      mkdirSync(p)
      const st = lstatSync(p)
      if (st.isSymbolicLink() || !st.isDirectory() || !egaleCai(realpathSync.native(p), p)) throw new Error(`dosarul ${p} nu se rezolvă la el însuși — refuz`)
      return p
    },
    /** Fișier NOU într-un dosar al rulării (existent = refuz, inclusiv o legătură pusă dinainte). */
    scrieNou(dosar, nume, continut) { writeFileSync(cale(dosar, nume), continut, { flag: 'wx' }) },
    /** Adaugă la un fișier cumulat din rădăcină; îl creează (cu antet) doar dacă lipsește. */
    adaugaLa(nume, continut, antet) { adaugaCumulat(cale(nume), continut, antet, false) },
    /** Verifică dinainte un fișier cumulat (lipsă = bine; altfel fișier obișnuit cu un singur nume), fără să scrie. */
    verificaCumulat(nume) { fisierObisnuit(cale(nume)) },
    /** Textul unui fișier din rădăcină sau null dacă lipsește. */
    citesteText(nume) { const p = cale(nume); return fisierObisnuit(p) ? readFileSync(p, 'utf8') : null },
    /** O linie adăugată durabil (fsync înainte de întoarcere). */
    adaugaDurabil(nume, linie) { adaugaCumulat(cale(nume), linie, null, true) },
    /** Fișier creat atomic, doar dacă nu există (O_EXCL); existent = Error cu code EEXIST. */
    creeazaExclusiv(nume, continut) {
      const fd = openSync(cale(nume), 'wx')
      try { writeSync(fd, continut); fsyncSync(fd) } finally { closeSync(fd) }
    },
    sterge(nume) { const p = cale(nume); if (fisierObisnuit(p)) unlinkSync(p) },
  }
}

// ── registrul de cost (P1 / L22: plafon durabil între rulări) ─────────────────────────────────────────────────────────────
// registru_cost.jsonl, o linie JSON per eveniment, doar adăugări cu fsync:
//   rezervare  {tip, id, rulare, identitate, caz, model, repetare, cost_maxim_usd, plafon_usd, ora}  — ÎNAINTEA apelului plătit
//   rezultat   {tip, id, stare: ok|esec|necunoscut, status_http, cost_real_usd|null, ora}             — după apel, o singură dată
//   reconciliere {tip, id, cost_usd, ora}                                                                — un om, pe un apel nerezolvat
// Cost angajat pe rezervare: reconciliat = costul dat; fără rezultat (crash / întrerupere) = costul maxim; ok cu usage = costul real;
// ok fără usage sau „necunoscut” = costul maxim; „esec” (4xx determinist, nefacturat) = 0. Nerezolvat = fără rezultat, „necunoscut”
// sau ok fără usage, nereconciliat: apelul cu aceeași identitate NU mai pornește. Orice linie stricată / neterminată = refuz.
const fin = (x) => typeof x === 'number' && Number.isFinite(x)

/** Starea registrului din textul lui: { angajat, nerezolvate: [{ id, identitate, model, repetare, caz, cost_maxim_usd }], intrari }. */
export function stareRegistru(text) {
  const intrari = new Map()
  const s = text ?? ''
  if (s !== '' && !s.endsWith('\n')) throw new Error(`${REGISTRU}: ultima linie e neterminată (scriere întreruptă) — verificare manuală, niciun apel`)
  const linii = s === '' ? [] : s.slice(0, -1).split('\n')
  linii.forEach((l, i) => {
    const err = (m) => new Error(`${REGISTRU} linia ${i + 1}: ${m} — verificare manuală, niciun apel`)
    let r
    try { r = JSON.parse(l) } catch (_) { throw err('nu e JSON') }
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !UUID.test(r.id)) throw err('fără id valid')
    const e = intrari.get(r.id)
    if (r.tip === 'rezervare') {
      if (e) throw err('rezervare dublă')
      if (typeof r.identitate !== 'string' || !/^[0-9a-f]{64}$/.test(r.identitate) || !fin(r.cost_maxim_usd) || r.cost_maxim_usd <= 0) throw err('rezervare incompletă')
      intrari.set(r.id, { rezervare: r, rezultat: null, reconciliere: null })
    } else if (r.tip === 'rezultat') {
      if (!e) throw err('rezultat fără rezervare')
      if (e.rezultat || e.reconciliere) throw err('al doilea rezultat pe aceeași rezervare')
      if (!['ok', 'esec', 'necunoscut'].includes(r.stare)) throw err('stare necunoscută')
      if (!(r.cost_real_usd === null || (fin(r.cost_real_usd) && r.cost_real_usd >= 0)) || (r.stare !== 'ok' && r.cost_real_usd !== null)) throw err('cost real invalid')
      e.rezultat = r
    } else if (r.tip === 'reconciliere') {
      if (!e) throw err('reconciliere fără rezervare')
      if (!nerezolvat(e)) throw err('reconciliere pe un apel deja rezolvat')
      if (!fin(r.cost_usd) || r.cost_usd < 0) throw err('cost reconciliat invalid')
      e.reconciliere = r
    } else throw err('tip necunoscut')
  })
  let angajat = 0
  const nerezolvate = []
  for (const [id, e] of intrari) {
    angajat += costAngajat(e)
    if (nerezolvat(e)) {
      const { identitate, model, repetare, caz, cost_maxim_usd } = e.rezervare
      nerezolvate.push({ id, identitate, model, repetare, caz, cost_maxim_usd })
    }
  }
  return { angajat, nerezolvate, intrari }
}
function nerezolvat(e) {
  if (e.reconciliere) return false
  if (!e.rezultat) return true
  return e.rezultat.stare === 'necunoscut' || (e.rezultat.stare === 'ok' && e.rezultat.cost_real_usd === null)
}
function costAngajat(e) {
  if (e.reconciliere) return e.reconciliere.cost_usd
  if (!e.rezultat || e.rezultat.stare === 'necunoscut') return e.rezervare.cost_maxim_usd
  if (e.rezultat.stare === 'esec') return 0
  return e.rezultat.cost_real_usd === null ? e.rezervare.cost_maxim_usd : e.rezultat.cost_real_usd
}

/** Registrul de cost din destinație, cu lacăt exclusiv (fișier creat cu O_EXCL). Citirile și scrierile cer lacătul luat. */
export function deschideRegistru(dest, { acum = () => new Date().toISOString(), pid = process.pid } = {}) {
  let token = null
  const tinut = () => { if (!token) throw new Error('registrul de cost nu e sub lacăt') }
  return {
    ia() {
      if (token) throw new Error('lacătul registrului e deja luat de această rulare')
      const t = randomUUID()
      try { dest.creeazaExclusiv(LACAT, JSON.stringify({ token: t, pid, luat_la: acum() }) + '\n') } catch (e) {
        if (e?.code !== 'EEXIST') throw e
        let info = ''
        try { const j = JSON.parse(dest.citesteText(LACAT) || ''); info = ` (pid ${Number(j.pid) || '?'}, din ${String(j.luat_la).slice(0, 30)})` } catch (_) { /* lacăt necitibil: doar mesajul general */ }
        throw new Error(`registrul de cost e ocupat${info}: rulează alt banc sau a rămas lacătul unei rulări oprite brusc. Niciun apel. ` +
          `Verifică procesul; abia după ce e sigur oprit, șterge manual ${LACAT} din ${dest.radacina}`)
      }
      token = t
    },
    /** Eliberează DOAR lacătul propriu (tokenul din fișier = al acestei rulări). */
    elibereaza() {
      if (!token) return
      const t = token
      token = null
      let j = null
      try { j = JSON.parse(dest.citesteText(LACAT) || '') } catch (_) { j = null }
      if (j?.token === t) dest.sterge(LACAT)
    },
    stare() { tinut(); return stareRegistru(dest.citesteText(REGISTRU)) },
    scrie(rec) { tinut(); dest.adaugaDurabil(REGISTRU, JSON.stringify(rec) + '\n') },
  }
}

/** Identitatea unui apel: sha256 pe corpul EXACT al cererii (model, prompt, documente, parametri) + numărul repetării. */
export const identitateApel = (corp, repetare) => createHash('sha256').update(JSON.stringify(corp)).update('\n#' + repetare).digest('hex')

/** Un om închide un apel nerezolvat cu costul real văzut în consola Anthropic (L05: nu se reia orbește, se reconciliază). */
export function reconciliaza(registru, id, costUsd, acum) {
  registru.ia()
  try {
    const st = registru.stare()
    if (!st.intrari.has(id)) throw new Error(`rezervarea ${id} nu există în registru`)
    if (!st.nerezolvate.some((x) => x.id === id)) throw new Error(`rezervarea ${id} nu e nerezolvată (are deja cost real, eșec sau reconciliere)`)
    registru.scrie({ tip: 'reconciliere', id, cost_usd: costUsd, ora: acum() })
    return { id, cost_usd: costUsd }
  } finally { registru.elibereaza() }
}

/** Rularea completă (testabilă: fetch, ceas, destinația și registrul vin ca dependențe). Întoarce rezumatul. */
export async function ruleaza(cfg, dep) {
  const { fetchImpl, cheie, citeste, dest, registru, acum, log } = dep
  if (typeof cheie !== 'string' || cheie.trim() === '') throw new Error('ANTHROPIC_API_KEY nu e setată în mediu (scriptul nu citește cheia din fișiere)')
  const prompt = citeste(cfg.prompt).toString('utf8').trim()
  if (!prompt) throw new Error('--prompt: fișierul e gol')
  let schema = null
  if (cfg.schema) {
    try { schema = JSON.parse(citeste(cfg.schema).toString('utf8')) } catch (_) { throw new Error('--schema: fișierul nu e JSON valid') }
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) throw new Error('--schema: trebuie să fie un obiect JSON Schema')
  }
  const corp = (m) => corpCerere(m, prompt, blocuri, cfg.maxTokens, cfg.gandire, cfg.locPrompt, schema)
  const textSupl = cfg.text ? citeste(cfg.text).toString('utf8') : null
  const docs = cfg.docs.map((p) => ({ nume: p, octeti: citeste(p) }))
  const { blocuri, amprente } = construiesteContinut(docs, textSupl)
  const modele = [cfg.vechi, cfg.nou]
  const tarife = Object.fromEntries(modele.map((m) => [m, tarif(m, cfg)]))
  for (const m of modele) if (!tarife[m]) throw new Error(`${m}: tarif necunoscut — dă tariful cu --pret-nou in,out ($ / 1M tokeni) înainte de orice apel plătit`)

  // L22: numărare gratuită + costul MAXIM al rulării, ÎNAINTE de primul apel plătit
  const numarate = {}, ident = {}
  let maxim = 0
  for (const m of modele) {
    const n = await numaraTokeni(fetchImpl, cheie, corp(m))
    if (!n.ok) throw new Error(`${m}: numărarea tokenilor a eșuat (HTTP ${n.status ?? '-'}): ${n.eroare} — niciun apel plătit`)
    numarate[m] = n.tokeni
    maxim += costMaxim(tarife[m], n.tokeni, cfg.maxTokens) * cfg.repetari
  }
  const plan = []
  for (let rep = 1; rep <= cfg.repetari; rep++) for (const m of modele) {
    plan.push({ m, rep, identitate: identitateApel(corp(m), rep), costMax: costMaxim(tarife[m], numarate[m], cfg.maxTokens) })
  }
  for (const p of plan) ident[`${p.m}#${p.rep}`] = p.identitate

  // de aici până la final: sub lacătul registrului (al doilea proces refuză); eliberat și la eroare
  registru.ia()
  try {
    const st = registru.stare()
    dest.verificaCumulat('rezumat.csv')   // r3: rezumatul cu hard link / legătură = refuz ÎNAINTEA apelurilor plătite, nu după
    const blocate =st.nerezolvate.filter((e) => plan.some((p) => p.identitate === e.identitate))
    if (blocate.length) {
      throw new Error(`apel cu rezultat necunoscut în registru (${blocate.map((e) => `${e.id}: ${e.model} r${e.repetare}`).join('; ')}) — nu se reia automat. ` +
        'Verifică în consola Anthropic și închide-l cu --reconciliaza <id> --cost-real-usd <cost>. Niciun apel plătit')
    }
    log(`Tokeni de intrare: ${modele.map((m) => `${m} ${numarate[m]}`).join(', ')}; deja angajat în registru ${st.angajat.toFixed(4)} USD; ` +
      `cost MAXIM al rulării ${maxim.toFixed(4)} USD; plafon TOTAL ${cfg.plafonUsd} USD`)
    if (st.angajat + maxim > cfg.plafonUsd) {
      throw new Error(`deja angajat ${st.angajat.toFixed(4)} USD + costul maxim al rulării ${maxim.toFixed(4)} USD depășește plafonul total ${cfg.plafonUsd} USD — ` +
        'niciun apel plătit (plafonul se mărește doar cu acordul pe cheltuială; sau scade --max-tokens)')
    }
    if (cfg.doarEstimare) return { estimare: true, maxim, numarate, angajat: st.angajat }

    const ora = acum()
    const idRulare = randomUUID()
    const dosar = dest.dosarNou(`${ora.replace(/[:.]/g, '-')}_${idRulare.slice(0, 8)}_${sigur(cfg.caz)}_${sigur(basename(cfg.docs[0]))}`)
    const numeDosar = basename(dosar)
    dest.scrieNou(numeDosar, 'cerere.json', JSON.stringify({ rulare: idRulare, caz: cfg.caz, modele, gandire: cfg.gandire, max_tokens: cfg.maxTokens,
      repetari: cfg.repetari, prompt: cfg.prompt, prompt_sha256: createHash('sha256').update(prompt).digest('hex'), loc_prompt: cfg.locPrompt,
      schema: cfg.schema, text_suplimentar: cfg.text, documente: amprente, tokeni_numarati: numarate, identitati: ident, cost_maxim_usd: maxim,
      deja_angajat_usd: st.angajat, plafon_total_usd: cfg.plafonUsd, pornit_la: ora }, null, 2))

    const rezultate = []
    for (const p of plan) {
      const { m, rep } = p
      // reverificare la fiecare apel (registrul se recitește): plafonul total și identitatea încă nerezolvată
      const s = registru.stare()
      if (s.nerezolvate.some((e) => e.identitate === p.identitate)) throw new Error(`${m} r${rep}: apel deja nerezolvat în registru — oprire, niciun apel nou`)
      if (s.angajat + p.costMax > cfg.plafonUsd) throw new Error(`${m} r${rep}: plafonul total ${cfg.plafonUsd} USD ar fi depășit — oprire, niciun apel nou`)
      const idRez = randomUUID()
      registru.scrie({ tip: 'rezervare', id: idRez, rulare: idRulare, identitate: p.identitate, caz: cfg.caz, model: m, repetare: rep,
        cost_maxim_usd: p.costMax, plafon_usd: cfg.plafonUsd, ora: acum() })
      const r = await apeleaza(fetchImpl, cheie, corp(m))
      const cost = r.stare === 'ok' ? costReal(tarife[m], r.raspuns?.usage) : null
      registru.scrie({ tip: 'rezultat', id: idRez, stare: r.stare, status_http: r.status ?? null, cost_real_usd: cost, ora: acum() })
      const baza = `${sigur(m)}_r${rep}`
      const text = r.stare === 'ok' ? textRaspuns(r.raspuns) : ''
      dest.scrieNou(numeDosar, baza + '.json', JSON.stringify(r.stare === 'ok' ? r.raspuns : { stare: r.stare, status: r.status, eroare: r.eroare }, null, 2))
      if (r.stare === 'ok') dest.scrieNou(numeDosar, baza + '.txt', text)
      rezultate.push({ model: m, repetare: rep, stare: r.stare, status_http: r.status, stop_reason: r.raspuns?.stop_reason ?? null,
        tokeni_in: r.raspuns?.usage?.input_tokens ?? null, tokeni_out: r.raspuns?.usage?.output_tokens ?? null,
        cost_usd: cost === null ? null : Number(cost.toFixed(6)), durata_ms: r.durata_ms, caractere_text: text.length, text, eroare: r.eroare ?? null,
        rezervare: idRez })
      log(`${m} r${rep}: ${r.stare}${r.status ? ' HTTP ' + r.status : ''}${r.raspuns?.stop_reason ? ', ' + r.raspuns.stop_reason : ''}${cost === null ? `, cost necunoscut (rezervarea ${idRez} rămâne la costul maxim)` : ', ' + cost.toFixed(4) + ' USD'}`)
      // L05: necunoscut = nu se reîncearcă automat; rularea continuă cu celelalte apeluri (fiecare e independent), costul rămâne la maxim în registru
    }
    // comparația grosieră pe numere, pereche cu pereche (aceeași repetare)
    for (let rep = 1; rep <= cfg.repetari; rep++) {
      const v = rezultate.find((x) => x.repetare === rep && x.model === cfg.vechi), n = rezultate.find((x) => x.repetare === rep && x.model === cfg.nou)
      const d = v.stare === 'ok' && n.stare === 'ok' ? diferentaNumere(numere(v.text), numere(n.text)) : { doar_vechi: null, doar_nou: null }
      for (const x of [v, n]) { x.numere_doar_vechi = d.doar_vechi; x.numere_doar_nou = d.doar_nou }
    }
    const sha = amprente.map((a) => a.sha256.slice(0, 16)).join('+')
    const linii = rezultate.map((x) => COLOANE_REZUMAT.map((k) => csv(({ data: ora, caz: cfg.caz, documente_sha256: sha, gandire: cfg.gandire, max_tokens: cfg.maxTokens, dosar, ...x })[k])).join(','))
    dest.adaugaLa('rezumat.csv', linii.join('\n') + '\n', COLOANE_REZUMAT.join(',') + '\n')
    const rez = { dosar, cost_maxim_usd: maxim, deja_angajat_usd: st.angajat, rezultate: rezultate.map(({ text: _t, ...x }) => x) }
    dest.scrieNou(numeDosar, 'rezumat.json', JSON.stringify(rez, null, 2))
    return rez
  } finally { registru.elibereaza() }
}

// ── pornirea din linia de comandă ─────────────────────────────────────────────────────────────────────────────────────────
/** Dependențele reale: destinația e ÎNTOTDEAUNA DESTINATIE (nicio opțiune n-o schimbă); nu atinge discul până la rulare. */
export function depProductie() {
  const dest = destinatie(DESTINATIE)
  const acum = () => new Date().toISOString()
  return {
    fetchImpl: fetch,
    cheie: process.env.ANTHROPIC_API_KEY,
    citeste: (p) => { const a = resolve(p); if (!existsSync(a) || !statSync(a).isFile()) throw new Error(`fișier inexistent: ${p}`); return readFileSync(a) },
    dest,
    registru: deschideRegistru(dest, { acum }),
    acum,
    log: (s) => console.log(s),
  }
}

async function main() {
  let cfg
  try { cfg = citesteArgumente(process.argv.slice(2)) } catch (e) {
    console.error('Eroare: ' + e.message + '\nVezi scripts/modele_banc/README.md'); process.exit(2)
  }
  const dep = depProductie()
  // Ctrl+C: registrul e deja durabil (apelul în zbor rămâne rezervat la costul maxim, nerezolvat) → se eliberează doar lacătul propriu
  process.once('SIGINT', () => {
    try { dep.registru.elibereaza() } catch (_) { /* lacătul rămâne: următoarea rulare refuză până la verificarea manuală */ }
    console.error('Întrerupt: apelul în zbor (dacă era) rămâne „necunoscut” în registru, la costul maxim.'); process.exit(130)
  })
  try {
    if (cfg.mod === 'reconciliere') {
      const r = reconciliaza(dep.registru, cfg.id, cfg.costUsd, dep.acum)
      console.log(`Reconciliat: ${r.id} = ${r.cost_usd} USD (fără niciun apel).`)
      return
    }
    const rez = await ruleaza(cfg, dep)
    if (rez.estimare) console.log(`Doar estimare: niciun apel plătit (deja angajat ${rez.angajat.toFixed(4)} USD).`)
    else console.log(`Gata. Rezultatele: ${rez.dosar} (și rândurile din rezumat.csv)`)
  } catch (e) { console.error('Oprit: ' + e.message); process.exit(1) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main()
