// rapoarte/registru.mjs — registrul de profiluri de raport WinMentor (docs/FINANCIAR/WINMENTOR_IMPORT.md §1, felia F1), fără I/O și fără rețea.
// Recunoașterea unui fișier se face DOAR după semnătura exactă a formei lui (spec v5.1 §5.1: normalizare permisă doar pentru spații la capete, NBSP, spații
// multiple — `norm` din parser, aceeași funcție; fără fuzzy): zero profiluri active potrivite → FORMAT_NECUNOSCUT, mai multe → AMBIGUU (bug de registru).
// Omul NU alege tipul raportului; tipul din subiectul mailului (dacă există) doar se COMPARĂ cu cel detectat (nepotrivit → import invalid).
// Fișierul e CONȚINUT EXTERN (CLAUDE.md pct. 10): antetul lui e date. Rezultatul unei nepotriviri poartă DOAR amprenta + numărători (semnătură, foi, coloane),
// niciodată textul antetului sau rânduri de date (antetul necunoscut poate conține date personale).
// Semnătura = sha256 (hex) peste forma canonică JSON { algoritm, foi_vizibile, coloane, antet }: nr. foilor vizibile; primele RANDURI_ANTET rânduri ale primei
// foi vizibile, fiecare cu `coloane` celule normalizate (gol = ''); coloane = 1 + indexul ultimei coloane cu o celulă nevidă ORIUNDE în foaie (aceeași regulă
// de „nevid” ca parserul), deci o celulă în plus în afara antetului schimbă și ea semnătura.
// Profilul: { cod_parser, familie, versiune, stare, tip_subiect, semnatura_sha256, variante_sha256, forma, parseaza } — `forma` vine din modulul parserului
// (o singură sursă), iar semnăturile scrise aici sunt RECALCULATE din ea la validarea registrului (neconcordanță = registru invalid, nu se procesează nimic).
import { norm, decodeazaRefCelula, SEMNATURA_ANTET, PARSER_VERSIUNE, TIP_SUBIECT, parseazaWorkbook } from '../wmeAnalizaDescriptiva.mjs'

export const ALGORITM_SEMNATURA = 'antet_v1'
export const RANDURI_ANTET = 2
export const STARI_PROFIL = Object.freeze(['activ', 'retras'])
const HEX64 = /^[0-9a-f]{64}$/
const COD = /^[a-z][a-z0-9_]{2,60}$/

export const PROFILURI = Object.freeze([
  Object.freeze({
    cod_parser: PARSER_VERSIUNE, familie: 'miscari_dimensiuni', versiune: 1, stare: 'activ', tip_subiect: TIP_SUBIECT,
    // antetul din spec §5.1 (B1 gol) și varianta acceptată de parser (B1 = „Document”); recalculate din SEMNATURA_ANTET la validare
    semnatura_sha256: 'f2b4d7c0e94f60b92d92c42418001895b67b5b5f2cee5274578682607df6d849',
    variante_sha256: Object.freeze(['65ae4434ef878a51c62b5fa3873ce77ace660d234faebfbd876ab80c6cbbe5ae']),
    forma: SEMNATURA_ANTET, parseaza: parseazaWorkbook,
  }),
])

// Motivele scrise în import (invalid_motiv / audit): texte FIXE, fără nimic din fișier.
export const MOTIVE = Object.freeze({
  FORMAT_NECUNOSCUT: 'format necunoscut — niciun profil de raport din registru nu are semnatura acestui fisier',
  AMBIGUU: 'format ambiguu — mai multe profiluri de raport au aceeasi semnatura (eroare de registru)',
  REGISTRU_INVALID: 'registrul de profiluri de raport e invalid (eroare interna) — fisierul nu s-a procesat',
  DETECTIE_ESUATA: 'detectia formatului a esuat (eroare interna) — fisierul nu s-a procesat',
  NEPOTRIVIT: 'tipul raportului din subiectul mailului nu coincide cu tipul detectat din fisier',
})

/** Forma canonică (text) peste care se calculează semnătura. */
export function formaCanonica({ foi_vizibile, coloane, antet }) {
  return JSON.stringify({ algoritm: ALGORITM_SEMNATURA, foi_vizibile, coloane, antet })
}
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('')
/** sha256 hex al formei canonice (Web Crypto: același în Deno și în Node). */
export async function semnaturaForma(forma) {
  return hex(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(formaCanonica(forma))))
}
const valoareCelula = cel => {
  if (!cel || cel.t === 'z') return null
  const v = cel.v
  if (v === null || v === undefined) return null
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.toISOString() : null
  return typeof v === 'string' && norm(v) === null ? null : v
}

/**
 * Forma unui workbook SheetJS: { foi, foi_vizibile, coloane, antet } (antet = RANDURI_ANTET rânduri × `coloane` texte normalizate) sau null dacă workbook-ul
 * nu are structura minimă. Foile ascunse se recunosc ca în parser (Workbook.Sheets[i].Hidden > 0).
 */
export function formaWorkbook(wb) {
  if (!wb || !Array.isArray(wb.SheetNames) || !wb.Sheets || typeof wb.Sheets !== 'object') return null
  const meta = wb.Workbook?.Sheets || []
  const vizibile = wb.SheetNames.filter((_, i) => !(meta[i] && Number(meta[i].Hidden) > 0))
  const forma = { foi: wb.SheetNames.length, foi_vizibile: vizibile.length, coloane: 0, antet: [] }
  const ws = vizibile.length ? wb.Sheets[vizibile[0]] : null
  const antet = Array.from({ length: RANDURI_ANTET }, () => new Map())
  let maxC = -1
  if (ws && typeof ws === 'object') {
    for (const cheie of Object.keys(ws)) {
      if (cheie[0] === '!') continue
      const p = decodeazaRefCelula(cheie)
      if (!p) continue
      const v = valoareCelula(ws[cheie])
      if (v === null) continue
      if (p.c > maxC) maxC = p.c
      if (p.r < RANDURI_ANTET) antet[p.r].set(p.c, norm(v) ?? '')
    }
  }
  forma.coloane = maxC + 1
  forma.antet = antet.map(m => Array.from({ length: forma.coloane }, (_, c) => m.get(c) ?? ''))
  return forma
}

/** Semnăturile unui profil, în ordinea [principală, ...variante], recalculate din `forma` lui. */
async function semnaturiDinForma(forma) {
  const out = []
  for (const antet of forma.variante) out.push(await semnaturaForma({ foi_vizibile: forma.foi_vizibile, coloane: forma.coloane, antet }))
  return out
}
const formaValida = f => f && Number.isInteger(f.foi_vizibile) && f.foi_vizibile >= 1 && Number.isInteger(f.coloane) && f.coloane >= 1 && Array.isArray(f.variante) && f.variante.length >= 1 &&
  f.variante.every(v => Array.isArray(v) && v.length === RANDURI_ANTET && v.every(r => Array.isArray(r) && r.length === f.coloane && r.every(x => typeof x === 'string' && x === (norm(x) ?? ''))))

/**
 * Validarea registrului (fail-closed): câmpuri cu forma corectă, cod_parser unic, semnăturile scrise = cele recalculate din `forma`, și NICIO semnătură comună
 * între profiluri (active SAU retrase — WINMENTOR_IMPORT.md §1) sau în interiorul aceluiași profil. Întoarce { ok, erori: [{ cod, cod_parser }] }.
 */
export async function valideazaRegistru(profiluri) {
  const erori = []
  if (!Array.isArray(profiluri) || profiluri.length === 0) return { ok: false, erori: [{ cod: 'REGISTRU_GOL', cod_parser: null }] }
  const coduri = new Set(), vazute = new Map()
  for (const p of profiluri) {
    const cod_parser = p && typeof p.cod_parser === 'string' ? p.cod_parser : null
    if (!p || typeof p !== 'object' || !COD.test(String(cod_parser)) || !COD.test(String(p.familie)) || !Number.isInteger(p.versiune) || p.versiune < 1 ||
      !STARI_PROFIL.includes(p.stare) || !(p.tip_subiect === null || COD.test(String(p.tip_subiect))) || !HEX64.test(String(p.semnatura_sha256)) ||
      !Array.isArray(p.variante_sha256) || !p.variante_sha256.every(s => HEX64.test(String(s))) || typeof p.parseaza !== 'function' || !formaValida(p.forma)) {
      erori.push({ cod: 'PROFIL_INVALID', cod_parser }); continue
    }
    if (coduri.has(cod_parser)) erori.push({ cod: 'COD_DUPLICAT', cod_parser })
    coduri.add(cod_parser)
    const scrise = [p.semnatura_sha256, ...p.variante_sha256]
    const calculate = await semnaturiDinForma(p.forma)
    if (scrise.length !== calculate.length || scrise.some((s, i) => s !== calculate[i])) erori.push({ cod: 'SEMNATURA_NECONCORDANTA', cod_parser })
    for (const s of scrise) {
      if (vazute.has(s)) erori.push({ cod: 'COLIZIUNE', cod_parser, cu: vazute.get(s) })
      else vazute.set(s, cod_parser)
    }
  }
  return { ok: erori.length === 0, erori }
}
const validari = new WeakMap()
const validareMemo = profiluri => {
  if (!Array.isArray(profiluri) || !Object.isFrozen(profiluri)) return valideazaRegistru(profiluri)   // registrele nefixate se revalidează la fiecare apel
  if (!validari.has(profiluri)) validari.set(profiluri, valideazaRegistru(profiluri))
  return validari.get(profiluri)
}

/**
 * Detecția profilului unui workbook. Întoarce PROFILUL (obiectul din registru) sau { eroare, semnatura, nr_foi, nr_foi_vizibile, nr_coloane } cu
 * eroare ∈ FORMAT_NECUNOSCUT (zero profiluri active) | AMBIGUU (mai multe) | REGISTRU_INVALID (registrul nu trece validarea: nu se procesează nimic).
 */
export async function detecteaza(wb, { profiluri = PROFILURI } = {}) {
  const f = formaWorkbook(wb)
  const semnatura = f ? await semnaturaForma(f) : null
  const meta = { semnatura, nr_foi: f ? f.foi : 0, nr_foi_vizibile: f ? f.foi_vizibile : 0, nr_coloane: f ? f.coloane : 0 }
  const v = await validareMemo(profiluri)
  const activi = (Array.isArray(profiluri) ? profiluri : []).filter(p => p && p.stare === 'activ')
  const potriviri = semnatura === null ? [] : activi.filter(p => p.semnatura_sha256 === semnatura || (Array.isArray(p.variante_sha256) && p.variante_sha256.includes(semnatura)))
  if (potriviri.length > 1) return { eroare: 'AMBIGUU', ...meta }
  if (!v.ok) return { eroare: 'REGISTRU_INVALID', ...meta }
  if (potriviri.length === 0) return { eroare: 'FORMAT_NECUNOSCUT', ...meta }
  return potriviri[0]
}

/** Tipul din subiectul mailului față de profilul detectat: 'fara_subiect' (încărcare manuală / reluare), 'potrivit' sau 'nepotrivit'. */
export function verificaTipSubiect(profil, tipSubiect) {
  if (tipSubiect === null || tipSubiect === undefined) return 'fara_subiect'
  return profil && typeof profil.tip_subiect === 'string' && profil.tip_subiect === tipSubiect ? 'potrivit' : 'nepotrivit'
}

/** raport_validare pentru un import invalidat de registru: DOAR codul + amprenta + numărători (listă albă), fără text din fișier. */
export function raportDetectie(det) {
  const nr = x => (Number.isInteger(x) && x >= 0 ? x : null)
  return { cod: String(det?.eroare || ''), semnatura: HEX64.test(String(det?.semnatura)) ? det.semnatura : null, nr_foi: nr(det?.nr_foi), nr_foi_vizibile: nr(det?.nr_foi_vizibile), nr_coloane: nr(det?.nr_coloane) }
}
