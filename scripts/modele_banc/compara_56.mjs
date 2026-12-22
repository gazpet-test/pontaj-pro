// Banc de comparație între două modele Claude (pregătirea trecerii pe 5.6, 22.12.2026): ACELAȘI prompt + ACELEAȘI documente pe
// modelul vechi și pe cel nou; salvează răspunsurile brute, textul, tokenii, costul și durata, plus un rând de rezumat.
// Pașii de rulare: scripts/modele_banc/README.md. Nu scrie nimic în BD, nu atinge ERP-ul: doar Anthropic API + fișiere locale.
//
// Reguli (docs/paw/LECTII_REVIEW.md):
//  - cheia vine DOAR din variabila de mediu ANTHROPIC_API_KEY; nu se scrie în fișiere, nu se afișează, nu intră în mesajele de eroare;
//  - L22: înaintea apelului plătit se numără tokenii (count_tokens, gratuit) și se calculează costul MAXIM (intrare + max_tokens ieșire);
//    peste plafon (--plafon-usd, implicit 1 USD pe toată rularea) = refuz, fără niciun apel plătit; model fără tarif cunoscut = refuz,
//    până se dă tariful explicit (--pret-nou in,out în $ / 1M tokeni) — nu se inventează;
//  - L05: timeout / eroare de rețea / 5xx = rezultat „necunoscut” (cost necunoscut), fără reîncercare automată;
//  - L21: răspunsul se ia după tip (doar blocurile `text`), stop_reason se raportează (max_tokens / refusal = rezultat incomplet).
// Fără dependențe: Node 20+ (fetch). Tarifele modelelor cunoscute vin din supabase/functions/_shared/modele.mjs.
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { MODEL_SONNET, PRET } from '../../supabase/functions/_shared/modele.mjs'

export const URL_MESAJE = 'https://api.anthropic.com/v1/messages'
export const URL_NUMARARE = 'https://api.anthropic.com/v1/messages/count_tokens'
export const VERSIUNE_API = '2023-06-01'
export const IESIRE_IMPLICITA = 'C:\\Users\\Public\\paw-data\\out\\modele_56'
export const CAZURI = Object.freeze(['ofertare_scan', 'aviz_e3', 'buletin_ndt', 'cantitati', 'arbitraj_ocr'])
export const GANDIRE = Object.freeze(['omis', 'between_tools', 'disabled', 'adaptive'])
const TIP_IMAGINE = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }
const TIP_TEXT = new Set(['.txt', '.md', '.csv', '.json'])
export const MAX_OCTETI_DOC = 30 * 1024 * 1024
export const MAX_OCTETI_TOTAL = 30 * 1024 * 1024
const ID_VALID = /^claude-[a-z0-9-]{1,60}$/

/** Argumentele din linia de comandă → configurație validată (aruncă Error cu mesaj în română la orice abatere). */
export function citesteArgumente(argv) {
  const c = { docs: [], vechi: MODEL_SONNET, nou: null, caz: null, prompt: null, text: null, maxTokens: 8000, gandire: 'omis',
    plafonUsd: 1, pretNou: null, repetari: 1, iesire: IESIRE_IMPLICITA, doarEstimare: false, locPrompt: 'user', schema: null }
  const urm = (i, nume) => { if (i + 1 >= argv.length || String(argv[i + 1]).startsWith('--')) throw new Error(`lipsește valoarea pentru ${nume}`); return argv[i + 1] }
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
      case '--iesire': c.iesire = urm(i, a); i++; break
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

/** Rularea completă (testabilă: fetch, ceas și sistemul de fișiere vin ca dependențe). Întoarce rezumatul. */
export async function ruleaza(cfg, dep) {
  const { fetchImpl, cheie, citeste, scrie, adauga, creeazaDosar, acum, log } = dep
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

  // L22: numărare gratuită + costul MAXIM al rulării, comparat cu plafonul, ÎNAINTE de primul apel plătit
  const numarate = {}
  let maxim = 0
  for (const m of modele) {
    const n = await numaraTokeni(fetchImpl, cheie, corp(m))
    if (!n.ok) throw new Error(`${m}: numărarea tokenilor a eșuat (HTTP ${n.status ?? '-'}): ${n.eroare} — niciun apel plătit`)
    numarate[m] = n.tokeni
    maxim += costMaxim(tarife[m], n.tokeni, cfg.maxTokens) * cfg.repetari
  }
  log(`Tokeni de intrare: ${modele.map((m) => `${m} ${numarate[m]}`).join(', ')}; cost MAXIM al rulării ${maxim.toFixed(4)} USD (plafon ${cfg.plafonUsd})`)
  if (maxim > cfg.plafonUsd) throw new Error(`costul maxim ${maxim.toFixed(4)} USD depășește plafonul ${cfg.plafonUsd} USD — niciun apel plătit (mărește --plafon-usd sau scade --max-tokens)`)
  if (cfg.doarEstimare) return { estimare: true, maxim, numarate }

  const ora = acum()
  const dosar = join(cfg.iesire, `${ora.replace(/[:.]/g, '-')}_${sigur(cfg.caz)}_${sigur(basename(cfg.docs[0]))}`)
  creeazaDosar(dosar)
  scrie(join(dosar, 'cerere.json'), JSON.stringify({ caz: cfg.caz, modele, gandire: cfg.gandire, max_tokens: cfg.maxTokens, repetari: cfg.repetari,
    prompt: cfg.prompt, prompt_sha256: createHash('sha256').update(prompt).digest('hex'), loc_prompt: cfg.locPrompt, schema: cfg.schema,
    text_suplimentar: cfg.text, documente: amprente, tokeni_numarati: numarate, cost_maxim_usd: maxim, pornit_la: ora }, null, 2))

  const rezultate = []
  for (let rep = 1; rep <= cfg.repetari; rep++) {
    for (const m of modele) {
      const r = await apeleaza(fetchImpl, cheie, corp(m))
      const baza = `${sigur(m)}_r${rep}`
      const text = r.stare === 'ok' ? textRaspuns(r.raspuns) : ''
      const cost = r.stare === 'ok' ? costReal(tarife[m], r.raspuns?.usage) : null
      scrie(join(dosar, baza + '.json'), JSON.stringify(r.stare === 'ok' ? r.raspuns : { stare: r.stare, status: r.status, eroare: r.eroare }, null, 2))
      if (r.stare === 'ok') scrie(join(dosar, baza + '.txt'), text)
      rezultate.push({ model: m, repetare: rep, stare: r.stare, status_http: r.status, stop_reason: r.raspuns?.stop_reason ?? null,
        tokeni_in: r.raspuns?.usage?.input_tokens ?? null, tokeni_out: r.raspuns?.usage?.output_tokens ?? null,
        cost_usd: cost === null ? null : Number(cost.toFixed(6)), durata_ms: r.durata_ms, caractere_text: text.length, text, eroare: r.eroare ?? null })
      log(`${m} r${rep}: ${r.stare}${r.status ? ' HTTP ' + r.status : ''}${r.raspuns?.stop_reason ? ', ' + r.raspuns.stop_reason : ''}${cost === null ? ', cost necunoscut' : ', ' + cost.toFixed(4) + ' USD'}`)
      // L05: necunoscut = nu se reîncearcă automat; rularea continuă cu celelalte apeluri (fiecare e independent), costul rămâne necunoscut
    }
  }
  // comparația grosieră pe numere, pereche cu pereche (aceeași repetare)
  for (let rep = 1; rep <= cfg.repetari; rep++) {
    const v = rezultate.find((x) => x.repetare === rep && x.model === cfg.vechi), n = rezultate.find((x) => x.repetare === rep && x.model === cfg.nou)
    const d = v.stare === 'ok' && n.stare === 'ok' ? diferentaNumere(numere(v.text), numere(n.text)) : { doar_vechi: null, doar_nou: null }
    for (const x of [v, n]) { x.numere_doar_vechi = d.doar_vechi; x.numere_doar_nou = d.doar_nou }
  }
  const sha = amprente.map((a) => a.sha256.slice(0, 16)).join('+')
  const fisierRez = join(cfg.iesire, 'rezumat.csv')
  const linii = rezultate.map((x) => COLOANE_REZUMAT.map((k) => csv(({ data: ora, caz: cfg.caz, documente_sha256: sha, gandire: cfg.gandire, max_tokens: cfg.maxTokens, dosar, ...x })[k])).join(','))
  adauga(fisierRez, linii.join('\n') + '\n', COLOANE_REZUMAT.join(',') + '\n')
  const rez = { dosar, cost_maxim_usd: maxim, rezultate: rezultate.map(({ text: _t, ...x }) => x) }
  scrie(join(dosar, 'rezumat.json'), JSON.stringify(rez, null, 2))
  return rez
}

// ── pornirea din linia de comandă ─────────────────────────────────────────────────────────────────────────────────────────
async function main() {
  let cfg
  try { cfg = citesteArgumente(process.argv.slice(2)) } catch (e) {
    console.error('Eroare: ' + e.message + '\nVezi scripts/modele_banc/README.md'); process.exit(2)
  }
  const dep = {
    fetchImpl: fetch,
    cheie: process.env.ANTHROPIC_API_KEY,
    citeste: (p) => { const a = resolve(p); if (!existsSync(a) || !statSync(a).isFile()) throw new Error(`fișier inexistent: ${p}`); return readFileSync(a) },
    scrie: (p, s) => writeFileSync(p, s),
    adauga: (p, s, antet) => { if (!existsSync(p)) writeFileSync(p, antet); appendFileSync(p, s) },
    creeazaDosar: (p) => mkdirSync(p, { recursive: true }),
    acum: () => new Date().toISOString(),
    log: (s) => console.log(s),
  }
  try {
    const rez = await ruleaza(cfg, dep)
    if (rez.estimare) console.log('Doar estimare: niciun apel plătit.')
    else console.log(`Gata. Rezultatele: ${rez.dosar} (și rândurile din rezumat.csv)`)
  } catch (e) { console.error('Oprit: ' + e.message); process.exit(1) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main()
