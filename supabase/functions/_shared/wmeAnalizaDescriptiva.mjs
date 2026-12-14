// wmeAnalizaDescriptiva.mjs — parserul v1 al exportului WinMentor Expert „Analiza descriptivă” (docs/FINANCIAR/IMPORT_EXPERT_SPEC.md §5), fără I/O și fără
// rețea: primește un workbook SheetJS (xlsx pe Deno / xlsx-js-style în teste — aceeași structură) și întoarce liniile sursă + manifestul SAU un refuz
// `invalid` cu motivul exact (L12: nimic nu dispare tăcut; L13: conversii stricte, fără fuzzy). Fișierul e CONȚINUT EXTERN (CLAUDE.md pct. 10): textul
// celulelor e date, nu instrucțiuni; nimic nu se interpretează.
//   * schema fizică EXACTĂ (12 coloane A–L, antet pe 2 rânduri), o singură foaie vizibilă; foi / rânduri / coloane ascunse, formule, celule nevide în afara A–L,
//     rânduri necunoscute → invalid (fail-closed la schimbarea formatului coloanelor — cerința owner-ului, 06.12.2026);
//   * clasificarea fiecărui rând fizic (antet / detaliu / subtotal / total_general / gol / necunoscut), toate numărate în manifest;
//   * sume: număr finit sau text EN („1234.56”) / RO („1.234,56”); ambiguu, NaN, text liber → invalid; cel mult 4 zecimale și 12 cifre întregi (refuz ÎNAINTE
//     de cast, nu rotunjire); gol ≠ 0; venit și cheltuială nenule pe aceeași linie → invalid;
//   * date: „DD.MM.YYYY” validat calendaristic, sau serial Excel 1900 (fără fus); nr_crt întreg pozitiv, repetat → invalid, goluri → avertisment;
//   * texte: cel mult 500 de caractere (peste → invalid, nu trunchiere), „... ...” / gol la .Personal = lipsă;
//   * aritmetica sumelor în întregi scalați (10^4), ca totalurile să fie exacte (I6); manifestul poartă sumele ca text zecimal.
// Limitele arhivei (ZIP-bombă, §5.4 P18) le verifică `inspecteazaZip` ÎNAINTE de SheetJS, pe antetele locale (zipFlux.mjs, fără decomprimare).
import { fluxDinBuf, parcurgeZip } from './zipFlux.mjs'

export const PARSER_VERSIUNE = 'wme_analiza_descriptiva_v1'
export const LIMITE = Object.freeze({
  fisier_comprimat: 10 * 1024 * 1024, fisier_decomprimat: 50 * 1024 * 1024, foi: 3, randuri: 20000, coloane: 50, celule_nevide: 300000, text: 500, lot: 500,
})
// antetul EXACT (după normalizare); B1 e gol structural (celula îmbinată „Document” acoperă B1:C1 în unele exporturi) — se acceptă gol SAU „Document”
export const ANTET_1 = Object.freeze(['Nr', '', 'Document', '.Parteneri', '.Articole stoc', '.Gestiuni', '.CONTRACT', 'Inca', 'drare', '.TRONSON', '.Plan conturi', '.Personal'])
export const ANTET_2 = Object.freeze(['crt', 'Nr', 'Data', '', '', '', '', 'Venit', 'Chelt', '', '', ''])
export const COLOANE = Object.freeze(['nr_crt', 'document_nr', 'document_data', 'partener', 'articol', 'gestiune', 'contract_brut', 'venit', 'cheltuiala', 'tronson', 'cont', 'persoana_nume'])
// Forma antetului pentru registrul de profiluri (rapoarte/registru.mjs, WINMENTOR_IMPORT.md §1): construită din ACELEAȘI constante ca verificarea din
// parseazaWorkbook (ANTET_1 / ANTET_2), deci o singură sursă. Fiecare variantă = o semnătură EXACTĂ a aceluiași profil (nu potrivire aproximativă): a doua e
// forma pe care parserul o acceptă deja, B1 = „Document” (celula îmbinată B1:C1 din unele exporturi).
export const SEMNATURA_ANTET = Object.freeze({
  foi_vizibile: 1,
  coloane: ANTET_1.length,
  variante: Object.freeze([
    Object.freeze([ANTET_1, ANTET_2]),
    Object.freeze([Object.freeze(ANTET_1.map((v, i) => (i === 1 ? ANTET_1[2] : v))), ANTET_2]),
  ]),
})
// Tipul de raport pe care îl recunoaște subiectExport (gramatica subiectului de mai jos): registrul îl compară cu tipul detectat din fișier.
export const TIP_SUBIECT = 'analiza_descriptiva'
const SCARA = 10000n
const MAX_INTREG = 10n ** 12n

/** Normalizarea textului (§5.1): NBSP → spațiu, spații multiple → unul, capete tăiate; gol → null. Non-text → text. */
export function norm(v) {
  if (v === null || v === undefined) return null
  const s = String(v).replace(/ /g, ' ').replace(/[ \t\r\n\f\v]+/g, ' ').trim()
  return s === '' ? null : s
}
// Refuzul parserului: `tip` = cod FIX (din TIPURI_INVALID), `motiv` / `detalii` = textul complet pentru teste și diagnostic local — pot conține text din
// celule, deci NU ajung în BD / răspuns: acolo merge DOAR raportInvalidSigur(p) (Jakarinos #1425 r1 P1).
const invalid = (tip, motiv, detalii = {}) => ({ ok: false, cod: 'INVALID', tip, motiv, detalii })
/** Textul FIX al fiecărui tip de refuz (fără nimic din fișier); tipurile necunoscute → PARSER_REFUZ. */
export const TIPURI_INVALID = Object.freeze({
  WORKBOOK_NECITIBIL: 'workbook necitibil', SHA_LIPSA: 'sha256 lipsa (calculat de server)', FARA_FOI: 'fara foi', PREA_MULTE_FOI: 'prea multe foi',
  FOI_ASCUNSE: 'format necunoscut — parser v1 nu se aplica: foi ascunse', NU_O_FOAIE: 'format necunoscut — parser v1 nu se aplica: nu e exact o foaie',
  FOAIE_GOALA: 'foaia e goala', INTERVAL_NECITIBIL: 'intervalul foii necitibil', PREA_MULTE_RANDURI: 'prea multe randuri', PREA_MULTE_COLOANE: 'prea multe coloane',
  COLOANE_ASCUNSE: 'format necunoscut — parser v1 nu se aplica: coloane ascunse', RANDURI_ASCUNSE: 'format necunoscut — parser v1 nu se aplica: randuri ascunse',
  FORMULE: 'format necunoscut — parser v1 nu se aplica: formule in foaie', CELULA_EROARE: 'celula cu eroare Excel', CELULA_LOGICA: 'celula logica',
  PREA_MULTE_CELULE: 'prea multe celule nevide', CELULE_IN_AFARA: 'format necunoscut — parser v1 nu se aplica: celule nevide in afara coloanelor A-L',
  TEXT_PREA_LUNG: `text peste ${LIMITE.text} caractere`, FARA_ANTET: 'format necunoscut — parser v1 nu se aplica: fisierul nu are antet pe 2 randuri + detalii',
  ANTET_DIFERIT: 'format necunoscut — parser v1 nu se aplica: antetul difera', NR_CRT_REPETAT: 'nr_crt repetat', DATA_LIPSA: 'document fara data',
  DATA_INVALIDA: 'data documentului invalida', VENIT_INVALID: 'venit invalid', CHELTUIALA_INVALIDA: 'cheltuiala invalida',
  VENIT_SI_CHELTUIALA: 'venit si cheltuiala nenule pe aceeasi linie', CONT_LIPSA: 'cont lipsa', TOTAL_GENERAL_INVALID: 'totalul general are sume neconvertibile',
  TOTAL_GENERAL_DIFERIT: 'total general repetat cu valori diferite', RAND_NECUNOSCUT: 'rand necunoscut', ZERO_DETALII: 'zero randuri de detaliu',
  TOTAL_GENERAL_REPETAT: 'total general repetat', TOTAL_DIFERA_DE_SUMA: 'totalul general din fisier difera de suma detaliilor',
  PARSER_REFUZ: 'fisierul nu a trecut verificarea parserului',
})
const INTREG_POZ = v => Number.isSafeInteger(v) && v >= 0
const REF_CELULA = /^[A-Z]{1,3}[1-9][0-9]{0,6}$/, LITERA_COL = /^[A-L]$/
/**
 * Raportul de invalidare SIGUR pentru BD / răspuns (Jakarinos #1425 r1 P1): DOAR tipul (cod fix), textul fix al tipului și poziția (rând, celulă, coloană) +
 * numărători, fiecare validat pe formă; niciun text de celulă (antet, început de rând, sume, erori Excel). Orice alt câmp din `detalii` se ignoră (listă albă).
 * Întoarce { tip, motiv, detalii }.
 */
export function raportInvalidSigur(p) {
  const tip = typeof p?.tip === 'string' && Object.hasOwn(TIPURI_INVALID, p.tip) ? p.tip : 'PARSER_REFUZ'
  const d = p?.detalii && typeof p.detalii === 'object' ? p.detalii : {}
  const sig = {}
  for (const k of ['rand', 'foi', 'vizibile', 'de_cate_ori']) if (INTREG_POZ(d[k])) sig[k] = d[k]
  if (typeof d.celula === 'string' && REF_CELULA.test(d.celula)) sig.celula = d.celula
  if (typeof d.coloana === 'string' && LITERA_COL.test(d.coloana)) sig.coloana = d.coloana
  if (Array.isArray(d.randuri)) { const r = d.randuri.filter(INTREG_POZ).slice(0, 10); if (r.length) sig.randuri = r }
  let motiv = TIPURI_INVALID[tip]
  if (sig.rand !== undefined) motiv += ` la ${sig.rand}`
  if (sig.celula !== undefined) motiv += ` (celula ${sig.celula})`
  else if (sig.coloana !== undefined) motiv += ` (coloana ${sig.coloana})`
  return { tip, motiv, detalii: sig }
}

/** Text zecimal canonic (≤ 12 cifre întregi, ≤ 4 zecimale) → BigInt scalat cu 10^4; null la formă greșită. */
export function laScalat(text) {
  const m = /^(-?)([0-9]{1,12})(?:\.([0-9]{1,4}))?$/.exec(text)
  if (!m) return null
  const zec = (m[3] || '').padEnd(4, '0')
  const v = BigInt(m[2]) * SCARA + BigInt(zec)
  return m[1] ? -v : v
}
/** BigInt scalat → text canonic cu 4 zecimale („-12.3400”). */
export function dinScalat(v) {
  const neg = v < 0n, a = neg ? -v : v
  return (neg ? '-' : '') + (a / SCARA).toString() + '.' + (a % SCARA).toString().padStart(4, '0')
}
/**
 * O sumă dintr-o celulă (§5.3): număr finit sau text explicit; întoarce { scalat, text } (text = canonic cu 4 zecimale), null pentru celulă goală,
 * sau { eroare } pentru ambiguu / neconvertibil / peste limite (peste 4 zecimale sau 12 cifre întregi = refuz, nu rotunjire).
 */
export function suma(cel) {
  if (cel === null || cel === undefined) return null
  let s
  if (typeof cel === 'number') {
    if (!Number.isFinite(cel)) return { eroare: 'suma nu e un numar finit' }
    // reprezentarea zecimală cea mai scurtă a numărului (ca în fișier), fără notație exponențială
    s = cel.toString()
    if (/e/i.test(s)) {
      const [mant, exp] = s.split(/e/i); const e = Number(exp); const [i, f = ''] = mant.replace('-', '').split('.')
      s = (cel < 0 ? '-' : '') + (e >= 0 ? i + f.padEnd(e, '0').slice(0, e) + (f.length > e ? '.' + f.slice(e) : '') : '0.' + '0'.repeat(-e - 1) + i + f)
    }
  } else {
    const t = norm(cel)
    if (t === null) return null
    if (/^-?[0-9]{1,3}(\.[0-9]{3})+,[0-9]+$/.test(t) || /^-?[0-9]+,[0-9]+$/.test(t)) s = t.replace(/\./g, '').replace(',', '.')   // românesc: 1.234,56 / 1234,56
    else if (/^-?[0-9]{1,3}(\.[0-9]{3})+$/.test(t)) return { eroare: `suma ambigua (punct de mii sau zecimale?): ${t}` }   // 1.234 — EN 1,234 sau RO 1234?
    else if (/^-?[0-9]+(\.[0-9]+)?$/.test(t)) s = t
    else return { eroare: `suma neconvertibila: ${t.slice(0, 40)}` }
  }
  s = s.replace(/^(-?)0+(?=[0-9])/, '$1')
  if (/^-?\./.test(s)) s = s.replace('.', '0.')
  const m = /^(-?)([0-9]+)(?:\.([0-9]+))?$/.exec(s)
  if (!m) return { eroare: `suma neconvertibila: ${s.slice(0, 40)}` }
  if (m[2].length > 12) return { eroare: `suma peste 12 cifre intregi: ${s}` }
  if ((m[3] || '').length > 4) return { eroare: `suma cu mai mult de 4 zecimale: ${s}` }
  const scalat = laScalat(m[1] + m[2] + (m[3] ? '.' + m[3] : ''))
  if (scalat === null) return { eroare: `suma neconvertibila: ${s}` }
  if (scalat === 0n && m[1]) return { scalat: 0n, text: dinScalat(0n) }
  return { scalat, text: dinScalat(scalat) }
}
const zilePeLuna = (a, l) => [31, (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][l - 1]
const iso = (a, l, z) => `${a}-${String(l).padStart(2, '0')}-${String(z).padStart(2, '0')}`
/** Data documentului: „DD.MM.YYYY” validată calendaristic sau serial Excel 1900 (întreg, fără fus); altceva → { eroare }. */
export function data(cel) {
  if (cel === null || cel === undefined) return null
  if (typeof cel === 'number') {
    if (!Number.isInteger(cel) || cel < 1 || cel > 2958465 || cel === 60) return { eroare: `serial de data invalid: ${cel}` }   // 60 = „29.02.1900”, inexistent
    // 1900-based: zilele de după 60 se decalează cu 1 (bug-ul Lotus păstrat de Excel)
    const zile = cel > 60 ? cel - 1 : cel
    const d = new Date(Date.UTC(1899, 11, 31) + zile * 86400000)
    if (d.getUTCFullYear() < 1990 || d.getUTCFullYear() > 2100) return { eroare: `serial de data in afara intervalului 1990-2100: ${cel}` }
    return { iso: iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) }
  }
  const t = norm(cel)
  if (t === null) return null
  const m = /^([0-9]{2})\.([0-9]{2})\.([0-9]{4})$/.exec(t)
  if (!m) return { eroare: `data nu e DD.MM.YYYY: ${t.slice(0, 20)}` }
  const z = Number(m[1]), l = Number(m[2]), a = Number(m[3])
  if (l < 1 || l > 12 || z < 1 || z > zilePeLuna(a, l) || a < 1990 || a > 2100) return { eroare: `data necalendaristica: ${t}` }
  return { iso: iso(a, l, z) }
}
/** nr_crt: întreg pozitiv (număr sau text cu cifre, „12.0” acceptat); altceva → null. */
export function nrCrt(cel) {
  if (typeof cel === 'number') return Number.isInteger(cel) && cel >= 1 && cel <= 9999999 ? cel : null
  const t = norm(cel)
  if (t === null) return null
  const m = /^([0-9]{1,7})(?:\.0+)?$/.exec(t)
  return m && Number(m[1]) >= 1 ? Number(m[1]) : null
}
/** .Personal: „... ...” (orice număr de puncte / spații) și gol = lipsă. */
export function persoana(cel) {
  const t = norm(cel)
  return t === null || /^[. ]+$/.test(t) ? null : t
}

/**
 * Inspecția arhivei ZIP (§5.4 P18), pe antetele locale, FĂRĂ decomprimare: mărime comprimată, mărime declarată decomprimată, intrări criptate / nesuportate,
 * prezența workbook-ului. `bytes` = Uint8Array. Întoarce { ok, motiv, intrari, comprimat, decomprimat }.
 */
// Textul FIX al fiecărui refuz al arhivei (fără nume de intrări din fișier): îl primește răspunsul HTTP; `motiv` complet rămâne pentru teste / diagnostic local.
export const TIPURI_ARHIVA = Object.freeze({
  NU_SUNT_OCTETI: 'fisierul nu e un sir de octeti', GOL: 'fisier gol', PREA_MARE: `fisier peste ${LIMITE.fisier_comprimat} octeti comprimat`,
  NU_E_ZIP: 'fisierul nu e o arhiva ZIP (xlsx)', NEPARCURSA: 'arhiva nu se poate parcurge', INTRARI_NESUPORTATE: 'intrari nesuportate in arhiva',
  BOMBA_ZIP: 'arhiva declara prea multi octeti decomprimati — posibila bomba ZIP', FARA_WORKBOOK: 'arhiva nu contine xl/workbook.xml (nu e un xlsx)',
  METODA_NESUPORTATA: 'metoda de compresie nesuportata in arhiva', ARHIVA_RESPINSA: 'arhiva respinsa',
})
export const motivArhivaSigur = z => TIPURI_ARHIVA[typeof z?.tip === 'string' && Object.hasOwn(TIPURI_ARHIVA, z.tip) ? z.tip : 'ARHIVA_RESPINSA']
export async function inspecteazaZip(bytes, limite = LIMITE) {
  if (!(bytes instanceof Uint8Array)) return { ok: false, tip: 'NU_SUNT_OCTETI', motiv: 'fisierul nu e un sir de octeti' }
  if (bytes.length === 0) return { ok: false, tip: 'GOL', motiv: 'fisier gol' }
  if (bytes.length > limite.fisier_comprimat) return { ok: false, tip: 'PREA_MARE', motiv: `fisier peste ${limite.fisier_comprimat} octeti comprimat` }
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return { ok: false, tip: 'NU_E_ZIP', motiv: 'fisierul nu e o arhiva ZIP (xlsx)' }
  const intrari = []; const erori = []
  let decomprimat = 0
  const rz = await parcurgeZip(fluxDinBuf(bytes), h => { intrari.push({ nume: h.nume, csize: h.csize, usize: h.usize, metoda: h.metoda }); decomprimat += h.usize; return false },
    async () => 'continua', (nume, motiv) => erori.push(`${nume}: ${motiv}`), { maxIesire: limite.fisier_decomprimat })
  if (!rz.complet) return { ok: false, tip: 'NEPARCURSA', motiv: `arhiva nu se poate parcurge: ${rz.motiv}` }
  if (erori.length) return { ok: false, tip: 'INTRARI_NESUPORTATE', motiv: `intrari nesuportate in arhiva: ${erori.slice(0, 3).join('; ')}` }
  if (decomprimat > limite.fisier_decomprimat) return { ok: false, tip: 'BOMBA_ZIP', motiv: `arhiva declara ${decomprimat} octeti decomprimati (peste ${limite.fisier_decomprimat}) — posibila bomba ZIP` }
  if (!intrari.some(i => i.nume === 'xl/workbook.xml')) return { ok: false, tip: 'FARA_WORKBOOK', motiv: 'arhiva nu contine xl/workbook.xml (nu e un xlsx)' }
  if (intrari.some(i => i.metoda !== 0 && i.metoda !== 8)) return { ok: false, tip: 'METODA_NESUPORTATA', motiv: 'metoda de compresie nesuportata in arhiva' }
  return { ok: true, motiv: null, intrari: intrari.length, comprimat: bytes.length, decomprimat }
}

const litere = n => { let s = ''; n += 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26) } return s }
const decodeazaRef = ref => { const m = /^([A-Z]+)([0-9]+)$/.exec(ref); if (!m) return null; let c = 0; for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64); return { c: c - 1, r: Number(m[2]) - 1 } }

/**
 * Parsează workbook-ul SheetJS citit cu { cellStyles: true, cellNF: true } (altfel rândurile ascunse și formatele de dată nu se văd).
 * Întoarce { ok: true, linii, manifest, avertismente } sau { ok: false, cod: 'INVALID', motiv, detalii }.
 * `sha256` = hash-ul calculat de server pe octeții primiți (intră în manifest).
 */
export function parseazaWorkbook(wb, { sha256, limite = LIMITE } = {}) {
  if (!wb || !Array.isArray(wb.SheetNames) || !wb.Sheets) return invalid('WORKBOOK_NECITIBIL', 'workbook necitibil')
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return invalid('SHA_LIPSA', 'sha256 lipsa (calculat de server)')
  const nrFoi = wb.SheetNames.length
  if (nrFoi === 0) return invalid('FARA_FOI', 'fara foi')
  if (nrFoi > limite.foi) return invalid('PREA_MULTE_FOI', `${nrFoi} foi (cel mult ${limite.foi})`)
  const meta = wb.Workbook?.Sheets || []
  const vizibile = wb.SheetNames.filter((_, i) => !(meta[i] && Number(meta[i].Hidden) > 0))
  if (vizibile.length !== nrFoi) return invalid('FOI_ASCUNSE', 'format necunoscut — parser v1 nu se aplica: foi ascunse', { foi: nrFoi, vizibile: vizibile.length })
  if (vizibile.length !== 1) return invalid('NU_O_FOAIE', 'format necunoscut — parser v1 nu se aplica: nu e exact o foaie', { foi: nrFoi, vizibile: vizibile.length })
  const ws = wb.Sheets[vizibile[0]]
  if (!ws || !ws['!ref']) return invalid('FOAIE_GOALA', 'foaia e goala')
  const ref = ws['!ref'].split(':'); const a = decodeazaRef(ref[0]), b = decodeazaRef(ref[1] || ref[0])
  if (!a || !b) return invalid('INTERVAL_NECITIBIL', 'intervalul foii necitibil')
  if (b.r + 1 > limite.randuri) return invalid('PREA_MULTE_RANDURI', `${b.r + 1} randuri (cel mult ${limite.randuri})`)
  if (b.c + 1 > limite.coloane) return invalid('PREA_MULTE_COLOANE', `${b.c + 1} coloane (cel mult ${limite.coloane})`)
  if ((ws['!cols'] || []).some(c => c && c.hidden)) return invalid('COLOANE_ASCUNSE', 'format necunoscut — parser v1 nu se aplica: coloane ascunse')
  const randuriAscunse = (ws['!rows'] || []).map((r, i) => (r && r.hidden ? i + 1 : 0)).filter(Boolean)
  if (randuriAscunse.length) return invalid('RANDURI_ASCUNSE', 'format necunoscut — parser v1 nu se aplica: randuri ascunse', { randuri: randuriAscunse.slice(0, 10) })
  // celulele: matrice [rand][12], numărând celulele nevide și refuzând formule / celule în afara A–L
  const grila = []; let nevide = 0
  for (const cheie of Object.keys(ws)) {
    if (cheie[0] === '!') continue
    const p = decodeazaRef(cheie)
    if (!p) continue
    const cel = ws[cheie]
    if (!cel || cel.t === 'z') continue
    if (cel.f !== undefined || cel.F !== undefined) return invalid('FORMULE', 'format necunoscut — parser v1 nu se aplica: formule in foaie', { celula: cheie })
    if (cel.t === 'e') return invalid('CELULA_EROARE', `celula cu eroare Excel (${cel.w || cel.v}) la ${cheie}`, { celula: cheie })
    let v = cel.v
    if (cel.t === 'b') return invalid('CELULA_LOGICA', `celula logica la ${cheie}`, { celula: cheie })
    if (cel.t === 'd') { const d = cel.v instanceof Date ? cel.v : new Date(cel.v); v = iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()).split('-').reverse().join('.') }
    if (cel.t === 'n' && typeof cel.z === 'string' && /[dy]/i.test(cel.z.replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, ''))) { const dd = data(cel.v); if (dd && !dd.eroare) v = dd.iso.split('-').reverse().join('.') }
    if (v === null || v === undefined || (typeof v === 'string' && norm(v) === null)) continue
    nevide++
    if (nevide > limite.celule_nevide) return invalid('PREA_MULTE_CELULE', `peste ${limite.celule_nevide} celule nevide`)
    if (p.c > 11) return invalid('CELULE_IN_AFARA', 'format necunoscut — parser v1 nu se aplica: celule nevide in afara coloanelor A-L', { celula: cheie })
    if (typeof v === 'string' && v.length > limite.text) return invalid('TEXT_PREA_LUNG', `text peste ${limite.text} caractere la ${cheie}`, { celula: cheie })
    ;(grila[p.r] ||= [])[p.c] = v
  }
  const nrRanduri = b.r + 1
  if (nrRanduri < 3) return invalid('FARA_ANTET', 'format necunoscut — parser v1 nu se aplica: fisierul nu are antet pe 2 randuri + detalii')
  const antet = i => Array.from({ length: 12 }, (_, c) => norm(grila[i]?.[c]) ?? '')
  const a1 = antet(0), a2 = antet(1)
  const a1ok = a1.every((v, i) => v === ANTET_1[i] || (i === 1 && v === 'Document'))
  if (!a1ok || !a2.every((v, i) => v === ANTET_2[i])) return invalid('ANTET_DIFERIT', 'format necunoscut — parser v1 nu se aplica: antetul difera', { antet_1: a1, antet_2: a2 })
  const clase = { antet: 2, detaliu: 0, subtotal: 0, total_general: 0, gol: 0, necunoscut: 0 }
  const linii = []; const nrCrtVazute = new Set(); let sv = 0n, sc = 0n; let totalGeneral = null; let totaluriGasite = 0
  for (let r = 2; r < nrRanduri; r++) {
    const rand = grila[r] || []
    const celule = Array.from({ length: 12 }, (_, c) => rand[c] ?? null)
    if (celule.every(v => v === null)) { clase.gol++; continue }
    const aText = norm(celule[0])
    const nc = nrCrt(celule[0])
    if (nc !== null) {
      clase.detaliu++
      if (nrCrtVazute.has(nc)) return invalid('NR_CRT_REPETAT', `nr_crt repetat (${nc}) la randul ${r + 1}`, { rand: r + 1 })
      nrCrtVazute.add(nc)
      const d = data(celule[2])
      if (d === null) return invalid('DATA_LIPSA', `document fara data la randul ${r + 1}`, { rand: r + 1, celula: `C${r + 1}` })
      if (d.eroare) return invalid('DATA_INVALIDA', `${d.eroare} (randul ${r + 1})`, { rand: r + 1, celula: `C${r + 1}` })
      const v = suma(celule[7]), ch = suma(celule[8])
      if (v && v.eroare) return invalid('VENIT_INVALID', `venit: ${v.eroare} (randul ${r + 1})`, { rand: r + 1, celula: `H${r + 1}` })
      if (ch && ch.eroare) return invalid('CHELTUIALA_INVALIDA', `cheltuiala: ${ch.eroare} (randul ${r + 1})`, { rand: r + 1, celula: `I${r + 1}` })
      if (v && ch && v.scalat !== 0n && ch.scalat !== 0n) return invalid('VENIT_SI_CHELTUIALA', `venit si cheltuiala nenule pe aceeasi linie (randul ${r + 1})`, { rand: r + 1 })
      const cont = norm(celule[10])
      if (cont === null) return invalid('CONT_LIPSA', `cont lipsa la randul ${r + 1}`, { rand: r + 1, celula: `K${r + 1}` })
      linii.push({
        rand_fizic: r + 1, nr_crt: nc, document_nr: norm(celule[1]), document_data: d.iso, partener: norm(celule[3]), articol: norm(celule[4]), gestiune: norm(celule[5]),
        contract_brut: norm(celule[6]), venit: v ? v.text : null, cheltuiala: ch ? ch.text : null, tronson: norm(celule[9]), cont, persoana_nume: persoana(celule[11]),
      })
      if (v) sv += v.scalat
      if (ch) sc += ch.scalat
      continue
    }
    if (aText !== null && aText.replace(/ /g, '').toUpperCase() === 'TOTALGENERAL') {
      clase.total_general++; totaluriGasite++
      const v = suma(celule[7]), ch = suma(celule[8])
      if ((v && v.eroare) || (ch && ch.eroare)) return invalid('TOTAL_GENERAL_INVALID', `totalul general are sume neconvertibile (randul ${r + 1})`, { rand: r + 1 })
      const tg = { venit: v ? v.text : dinScalat(0n), chelt: ch ? ch.text : dinScalat(0n) }
      if (totalGeneral && (totalGeneral.venit !== tg.venit || totalGeneral.chelt !== tg.chelt)) return invalid('TOTAL_GENERAL_DIFERIT', 'total general repetat cu valori diferite', { rand: r + 1 })
      totalGeneral = tg
      continue
    }
    if (aText !== null && /^Total /.test(aText) && celule.slice(1, 7).every(v => v === null)) { clase.subtotal++; continue }
    clase.necunoscut++
    return invalid('RAND_NECUNOSCUT', `rand necunoscut la ${r + 1}`, { rand: r + 1 })   // fără textul celulelor (Jakarinos #1425 r1 P1)
  }
  if (clase.detaliu === 0) return invalid('ZERO_DETALII', 'zero randuri de detaliu')
  if (totaluriGasite > 1) return invalid('TOTAL_GENERAL_REPETAT', 'total general repetat', { de_cate_ori: totaluriGasite })
  if (totalGeneral && (laScalat(totalGeneral.venit) !== sv || laScalat(totalGeneral.chelt) !== sc)) {
    return invalid('TOTAL_DIFERA_DE_SUMA', 'totalul general din fisier difera de suma detaliilor', { total_general: totalGeneral, suma_venit: dinScalat(sv), suma_chelt: dinScalat(sc) })
  }
  const avertismente = []
  const maxNc = Math.max(...nrCrtVazute)
  if (maxNc - nrCrtVazute.size > 0) avertismente.push({ cod: 'goluri_nr_crt', nr: maxNc - nrCrtVazute.size })
  if (!totalGeneral) avertismente.push({ cod: 'fara_total_general' })
  const goale = linii.filter(l => l.venit === null && l.cheltuiala === null).length
  if (goale) avertismente.push({ cod: 'sume_goale', nr: goale })
  const manifest = {
    parser_versiune: PARSER_VERSIUNE, sha256_fisier: sha256, foi: nrFoi, foi_vizibile: vizibile.length, randuri: clase, formule: 0, ascunse: 0,
    total_general: totalGeneral, nr_linii: linii.length, suma_venit: dinScalat(sv), suma_chelt: dinScalat(sc),
  }
  return { ok: true, linii, manifest, avertismente }
}

/** Loturile pentru intern_adauga_sursa (≤ 500 de rânduri fiecare). */
export function loturi(linii, marime = LIMITE.lot) {
  const out = []
  for (let i = 0; i < linii.length; i += marime) out.push(linii.slice(i, i + marime))
  return out
}

/**
 * Subiectul mailului contabilității: „export WinMentor (Analiza Descriptivă) – <LUNA> <AN> VARIANTA <INTERMEDIARA|FINALA>” → { luna: 'YYYY-MM-01', varianta }
 * sau null (subiect nerecunoscut = date, nu se ghicește). GRAMATICĂ ANCORATĂ pe ÎNTREGUL subiect (Jakarinos mail r1 P1.3): toleranțele sunt DOAR cele declarate —
 * prefixe de răspuns / redirecționare („RE:”, „FW:”, „FWD:”, repetate), majuscule / diacritice, spații multiple, liniuța dintre titlu și lună („-”, „–”, „—”, „:” sau
 * lipsă), cuvântul „Descriptiva/ă” cu sau fără „ă”. Orice alt text (două perioade, două variante, „corecție …”, note) = null. Peste 300 de caractere = null.
 */
export const LUNI = Object.freeze(['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'])
export const SUBIECT_MAX = 300
export function subiectExport(subiect) {
  const s = norm(subiect)
  if (!s || s.length > SUBIECT_MAX) return null
  const t = s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const m = /^(?:(?:re|fw|fwd) ?: ?)*export winmentor ?\( ?analiza descriptiva ?\) ?(?:[-–—:] ?)?(ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie) (20[0-9]{2}) varianta (intermediara|finala)$/.exec(t)
  if (!m) return null
  return { luna: `${m[2]}-${String(LUNI.indexOf(m[1]) + 1).padStart(2, '0')}-01`, varianta: m[3] === 'finala' ? 'final' : 'intermediar' }
}
export const litereColoana = litere
export const decodeazaRefCelula = decodeazaRef
