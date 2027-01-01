// ═══════════════════════════════════════════════════════════════════════════
// restDecontat/ofertaDoclib.js — cititorul DETERMINIST (fără AI, fără BD) al ofertei exportate din programul de devize în .xls
// („form_c4c5”, un fișier pe deviz). Rulează în browser și în Node (teste). devizParser.js citește greșit acest format (ia antetul
// drept articol, fără preț / deviz / obiect), de aceea el are cititorul lui; devizParser.js rămâne neschimbat.
//
// FORMATUL (calibrat local pe devize de ofertă reale, 01.01.2027; nicio cifră și nicio denumire reală în repo):
//   coloana 0, sus:  „Obiectivul: <cod> <clasificare> <nume>”, „Obiectul: <cod> <clasificare> <nume>”, „Lista cu cantitatile de lucrari”,
//                    „Deviz oferta <COD> <capitol> <nume>” (numele poate continua pe rândurile următoare), „Categoria de lucrari: …”,
//                    „Preturile sunt exprimate in RON”
//   antetul:         0 Nr. crt. | 1 Simbol | 2 Capitol de lucr. … | 3 Cantitatea | 4 UM | 5 P.U. … | 9 VALOARE | 13 TOTAL
//                    rândul următor: 5–8 Material / Manopera / Utilaj / Transport, 9–12 valorile, 13 GENERAL; apoi rândul 0 … 13
//   articolele:      coloana 0 = 3 cifre; 1 simbol (cu faza opțională „[ 1]”); 2 denumire; 3 cantitate; 4 UM; 5–8 PU; 9–12 valori; 13 total.
//                    Un rând doar cu text în coloana 2 între articole = nota articolului de deasupra (nu e articol).
//   după articole:   „Cheltuieli directe din articole:” + MATERIALE / MANOPERA / UTILAJ / TRANSPORT / TOTAL (valoarea în coloana 3);
//                    „Detaliere transporturi:” (informativ, valoarea în coloana 5); „Alte cheltuieli directe:” + rânduri (ex. contribuția
//                    asiguratorie: procent în coloana 3, valoare în coloana 5; uneori niciunul); „Total cheltuieli directe:” + aceleași 5 rânduri;
//                    „Cheltuieli indirecte:” și „Profit:” (procent 3, valoare 5); „TOTAL GENERAL DEVIZ:” (coloana 5).
//
// CONTROLUL (L12 — nimic nu dispare tăcut; diferența neexplicată = problemă afișată): `complet: true` DOAR dacă
//   (a) suma articolelor (coloana 13 și fiecare componentă 9–12) = „Cheltuieli directe din articole” (toleranța de rotunjire `toleranta` din
//       parsareSituatie.js — aceeași definiție);
//   (b) „Total cheltuieli directe” − „Cheltuieli directe din articole” = suma „Alte cheltuieli directe” (reconciliate EXPLICIT, rând cu rând);
//   (c) „TOTAL GENERAL DEVIZ” = total cheltuieli directe + indirecte + profit;
//   (d) fiecare articol: cantitate × PU = valoarea pe fiecare componentă, iar componentele adunate = totalul lui;
//   și niciun rând necunoscut. Fișier fără „Deviz oferta” / fără antetul de mai sus = REFUZ (Error), nu rezultat gol (L18).
// Numerele: DOAR celule numerice (L11: fără reparsare de text — o celulă text acolo unde trebuie un număr e problemă).
// Cheia: cheieClient (oglinda fn_rest_decontat_cheie); nr intră doar când codul se repetă în deviz — aceeași regulă ca migrarea 20270105a.
// ═══════════════════════════════════════════════════════════════════════════
import { RE_OBIECTIV, RE_OBIECT, RE_DEVIZ, RE_CATEGORIA, RE_PRETURI, toleranta, tipRand } from './parsareSituatie.js'
import { cheieClient } from './potrivire.js'
import { norm } from '../lib/diacritice.js'

export const VERSIUNE_OFERTA_DOCLIB = 'oferta-doclib-1'
export const MOTIV_FORMAT_DOCLIB = 'format nerecunoscut: oferta se încarcă din fișierul .xls al devizului (rândurile „Obiectul:”, „Deviz oferta …”, antetul Nr. crt. / Simbol / Cantitatea / UM / P.U. / VALOARE / TOTAL și rândul 0 … 13)'

// ── mici ajutoare (o singură definiție, folosite și de jurnalSantier.js / jurnalOferta.js) ──
/** textul unei celule: spațiile (și rândurile noi) reduse la unul, fără capete; non-text = '' */
export const textCelula = c => (typeof c === 'string' ? c.replace(/\s+/g, ' ').trim() : '')
const numarCelula = c => (typeof c === 'number' && Number.isFinite(c) ? c : null)
const rot = (x, z) => Math.round(x * 10 ** z) / 10 ** z
const rot2 = x => rot(x, 2)
const eticheta = s => norm(s).replace(/:\s*$/, '').replace(/\s+/g, ' ').trim()

/** capitolul de la începutul numelui devizului / stadiului: „4.1.20 /1 Firul conductei” → „4.1.20/1” (spațiile din jurul „/” nu contează) */
export const RE_CAPITOL = /^(\d+(?:\.\d+)*)[ \t]*\/[ \t]*(\d+)(?=[ \t]|$)/
export function capitolDin(text) {
  const m = String(text ?? '').trim().match(RE_CAPITOL)
  return m ? `${m[1]}/${m[2]}` : null
}
/** simbolul articolului fără faza „[ n ]”: „GC01M1    [ 1]” → { cod: 'GC01M1', faza: 1 }; fără fază → faza null */
export const RE_FAZA = /^(.*?)[ \t]*\[[ \t]*(\d+)[ \t]*\]$/
export function separaFaza(simbol) {
  const s = String(simbol ?? '').replace(/\s+/g, ' ').trim()
  const m = s.match(RE_FAZA)
  return m ? { cod: m[1].trim(), faza: Number(m[2]) } : { cod: s, faza: null }
}

// ── antetul tabelului: recunoscut pe conținut, nu pe număr de rând ──
const COMPONENTE = ['material', 'manopera', 'utilaj', 'transport']
function esteAntet(r) {
  const e = j => eticheta(textCelula(r?.[j]))
  return /^nr\.? ?crt/.test(e(0)) && e(1) === 'simbol' && e(3).startsWith('cantitat') && e(4) === 'um' && e(13).includes('total')
}
const esteSubantet = r => COMPONENTE.every((k, i) => eticheta(textCelula(r?.[5 + i])).startsWith(k))
const esteIndex = r => Array.from({ length: 14 }, (_, j) => j).every(j => String(r?.[j] ?? '').trim() === String(j))
const gol = r => !r || r.every(c => c == null || (typeof c === 'string' && c.trim() === ''))

/** rândurile arată a ofertă Doclib? (pentru alegerea foii; decizia finală o ia ofertaDinRanduri, care refuză clar) */
export function arataOfertaDoclib(rows) {
  return (rows || []).some(r => /^Deviz oferta\b/.test(textCelula(r?.[0]))) && (rows || []).some(esteAntet)
}

/**
 * ofertaDinRanduri(rows, { fisier }) → { versiune, fisier, obiectiv, obiect_cod, obiect_nume, deviz_cod, deviz_nume, capitol, articole,
 *   note, control: { articole, alte, total_directe, indirecte, profit, total_general, detalii_transport }, reconciliere, probleme,
 *   avertismente, complet }
 * rows = tabloul de rânduri al foii (sheet_to_json cu header: 1, raw: true, blankrows: true). Format nerecunoscut → Error (L18).
 */
export function ofertaDinRanduri(rows, { fisier = null } = {}) {
  rows = rows || []
  const probleme = [], avertismente = []
  const problema = (i, motiv, extra) => probleme.push({ rand: i + 1, motiv, ...(extra || {}) })
  let obiectiv = null, obiect = null, deviz = null, iAntet = -1, stareNume = null

  // 1. antetul documentului (coloana 0), până la antetul tabelului
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (esteAntet(r)) { iAntet = i; break }
    const t = textCelula(r?.[0])
    let m
    if (!t) { stareNume = null; continue }
    if ((m = t.match(RE_OBIECTIV))) { obiectiv = m[1].trim(); stareNume = 'obiectiv'; continue }
    if ((m = t.match(RE_OBIECT))) { obiect = { cod: m[1], nume: m[2].trim() }; stareNume = 'obiect'; continue }
    if (/^Deviz oferta\b/.test(t) && (m = t.match(RE_DEVIZ))) {
      if (deviz) throw new Error(`${MOTIV_FORMAT_DOCLIB}; fișierul are mai multe rânduri „Deviz oferta” (rândurile ${deviz.rand} și ${i + 1}) — se încarcă un fișier pe deviz`)
      deviz = { cod: m[1], nume: m[2].trim(), rand: i + 1 }; stareNume = 'deviz'; continue
    }
    if (RE_CATEGORIA.test(t) || RE_PRETURI.test(t) || /^Lista cu cantitatile/i.test(t)) { stareNume = null; continue }
    // continuarea numelui devizului (unele devize reale au numele pe două rânduri)
    if (stareNume === 'deviz') { deviz.nume = `${deviz.nume} ${t}`.trim(); continue }
    avertismente.push({ rand: i + 1, motiv: `rând necunoscut în antetul documentului: „${t.slice(0, 80)}”` })
  }
  if (!deviz) throw new Error(`${MOTIV_FORMAT_DOCLIB}; niciun rând „Deviz oferta <cod> …” în coloana 0${fisier ? ` (${fisier})` : ''}`)
  if (iAntet < 0) throw new Error(`${MOTIV_FORMAT_DOCLIB}; antetul tabelului (Nr. crt. / Simbol / Cantitatea / UM / TOTAL) nu a fost găsit${fisier ? ` (${fisier})` : ''}`)
  if (!esteSubantet(rows[iAntet + 1])) throw new Error(`${MOTIV_FORMAT_DOCLIB}; sub antet lipsesc coloanele Material / Manopera / Utilaj / Transport (rândul ${iAntet + 2})`)
  const iIndex = iAntet + 2
  if (!esteIndex(rows[iIndex])) throw new Error(`${MOTIV_FORMAT_DOCLIB}; rândul ${iIndex + 1} nu e rândul de numerotare 0 … 13 al coloanelor`)
  if (!obiect) problema(0, '„Obiectul: <cod> …” nu a fost găsit — articolele nu au obiect')

  const devizNume = deviz.nume
  const antet = {
    obiect_cod: obiect?.cod || '', obiect_nume: obiect?.nume || '', deviz_cod: deviz.cod, deviz_nume: devizNume,
  }

  // 2. articolele, până la „Cheltuieli directe din articole”
  const articole = [], note = []
  let i = iIndex + 1
  for (; i < rows.length; i++) {
    const r = rows[i]
    if (gol(r)) continue
    const c0 = r[0], t2 = textCelula(r[2])
    if (/^cheltuieli directe din articole$/.test(eticheta(t2))) break
    const nrTxt = typeof c0 === 'string' ? c0.trim() : (Number.isInteger(c0) && c0 >= 1 && c0 <= 999 ? String(c0).padStart(3, '0') : '')
    if (/^\d{3}$/.test(nrTxt)) { articole.push(articolDinRand(r, i, nrTxt, antet, problema)); continue }
    // nota: doar text în coloana 2 (restul gol) — aparține articolului de deasupra
    const doarNota = t2 && r.every((c, j) => j === 2 || c == null || (typeof c === 'string' && c.trim() === ''))
    if (doarNota && articole.length) {
      const a = articole[articole.length - 1]
      a.nota = a.nota ? `${a.nota} | ${t2}` : t2
      note.push({ rand: i + 1, nr: a.nr, text: t2 })
      continue
    }
    problema(i, `rând necunoscut în zona articolelor: „${r.map(c => (c == null ? '' : String(c))).filter(Boolean).join(' | ').slice(0, 100)}”`)
  }
  if (i >= rows.length) problema(rows.length - 1, '„Cheltuieli directe din articole:” nu a fost găsit — articolele nu pot fi verificate')
  if (articole.length === 0) problema(iIndex, 'niciun articol (coloana 0 cu 3 cifre) după antet')

  // 3. blocul de control
  const control = {
    articole: {}, alte: [], total_directe: {}, indirecte: null, profit: null, total_general: null, detalii_transport: [],
  }
  let sectiune = null, dupaTotal = false
  const COMP_CONTROL = { materiale: 'material', manopera: 'manopera', utilaj: 'utilaj', transport: 'transport', total: 'total' }
  for (i = i + 1; i < rows.length; i++) {
    const r = rows[i]
    if (gol(r)) continue
    const lab = eticheta(textCelula(r[2])), v3 = numarCelula(r[3]), v5 = numarCelula(r[5])
    const arata = () => r.map(c => (c == null ? '' : String(c))).filter(Boolean).join(' | ').slice(0, 100)
    if (dupaTotal) { problema(i, `rând după „TOTAL GENERAL DEVIZ”: „${arata()}”`); continue }
    if (/^\d{3}$/.test(textCelula(r[0]))) { problema(i, `articol după „Cheltuieli directe din articole” — nu intră în control: „${arata()}”`); continue }
    if (lab === 'detaliere transporturi') { sectiune = 'transport'; continue }
    if (lab === 'alte cheltuieli directe') { sectiune = 'alte'; continue }
    if (lab === 'total cheltuieli directe') { sectiune = 'total_directe'; continue }
    if (lab === 'cheltuieli indirecte' || lab === 'profit') {
      if (v5 == null) problema(i, `„${textCelula(r[2])}” fără valoare în coloana 5`)
      control[lab === 'profit' ? 'profit' : 'indirecte'] = { procent: v3, valoare: v5 }
      sectiune = null; continue
    }
    if (lab === 'total general deviz') {
      if (v5 == null) problema(i, '„TOTAL GENERAL DEVIZ” fără valoare în coloana 5')
      control.total_general = v5; dupaTotal = true; continue
    }
    if (sectiune === null || sectiune === 'articole' || sectiune === 'total_directe') {
      const k = COMP_CONTROL[lab]
      const tinta = sectiune === 'total_directe' ? control.total_directe : control.articole
      if (k && v3 != null) { tinta[k] = v3; if (sectiune === null) sectiune = 'articole'; continue }
    }
    if (sectiune === 'transport' && lab && v5 != null) { control.detalii_transport.push({ denumire: textCelula(r[2]), valoare: v5 }); continue }
    if (sectiune === 'alte' && lab) {
      if (v5 == null) { problema(i, `„Alte cheltuieli directe”: rândul „${textCelula(r[2])}” nu are valoare în coloana 5 — nu poate fi reconciliat`); continue }
      control.alte.push({ denumire: textCelula(r[2]), procent: v3, valoare: v5, rand: i + 1 }); continue
    }
    problema(i, `rând necunoscut în blocul de control: „${arata()}”`)
  }

  // 4. reconcilierea (L12: fiecare pas cu diferența scrisă; nimic nu se compensează tăcut)
  const n = articole.length
  const tol = toleranta(n)
  const suma = { total: 0 }
  for (const k of COMPONENTE) suma[k] = 0
  for (const a of articole) {
    if (a.valoare != null) suma.total += a.valoare
    for (const k of COMPONENTE) if (a.valori[k] != null) suma[k] += a.valori[k]
  }
  for (const k of Object.keys(suma)) suma[k] = rot2(suma[k])
  const reconciliere = { toleranta: tol, suma_articole: suma, componente: {}, alte: null, total_general: null }
  const lipsa = k => ['material', 'manopera', 'utilaj', 'transport', 'total'].filter(x => control[k][x] == null)
  if (lipsa('articole').length) problema(iIndex, `„Cheltuieli directe din articole” incomplet: lipsesc ${lipsa('articole').join(', ')}`)
  for (const k of [...COMPONENTE, 'total']) {
    const c = control.articole[k]
    if (c == null) continue
    const dif = rot2(c - suma[k])
    reconciliere.componente[k] = { articole: suma[k], control: c, diferenta: dif, ok: Math.abs(dif) <= tol + 1e-9 }
    if (!reconciliere.componente[k].ok) problema(iIndex, `suma articolelor (${k}: ${suma[k]} lei, ${n} articole) ≠ „Cheltuieli directe din articole” (${c} lei) — diferență ${dif} lei, toleranță ${tol} lei: un articol lipsește, e în plus sau e citit greșit`, { componenta: k, diferenta: dif })
  }
  if (lipsa('total_directe').length) problema(iIndex, `„Total cheltuieli directe” incomplet: lipsesc ${lipsa('total_directe').join(', ')}`)
  if (control.articole.total != null && control.total_directe.total != null) {
    const alteSuma = rot2(control.alte.reduce((s, x) => s + x.valoare, 0))
    const salt = rot2(control.total_directe.total - control.articole.total)
    const neexplicat = rot2(salt - alteSuma)
    const tolAlte = toleranta(control.alte.length + 1)
    reconciliere.alte = { diferenta_directe: salt, alte_cheltuieli: alteSuma, neexplicat, toleranta: tolAlte, ok: Math.abs(neexplicat) <= tolAlte + 1e-9, randuri: control.alte.map(x => ({ denumire: x.denumire, valoare: x.valoare })) }
    if (!reconciliere.alte.ok) problema(iIndex, `„Total cheltuieli directe” (${control.total_directe.total} lei) − „Cheltuieli directe din articole” (${control.articole.total} lei) = ${salt} lei, dar „Alte cheltuieli directe” explică doar ${alteSuma} lei — diferență neexplicată ${neexplicat} lei`, { diferenta: neexplicat })
  }
  if (control.total_general == null) problema(rows.length - 1, '„TOTAL GENERAL DEVIZ:” nu a fost găsit')
  if (control.indirecte == null) problema(rows.length - 1, '„Cheltuieli indirecte:” nu a fost găsit')
  if (control.profit == null) problema(rows.length - 1, '„Profit:” nu a fost găsit')
  if (control.total_general != null && control.total_directe.total != null && control.indirecte?.valoare != null && control.profit?.valoare != null) {
    const calc = rot2(control.total_directe.total + control.indirecte.valoare + control.profit.valoare)
    const dif = rot2(control.total_general - calc)
    const t = toleranta(3)
    reconciliere.total_general = { calculat: calc, document: control.total_general, diferenta: dif, toleranta: t, ok: Math.abs(dif) <= t + 1e-9 }
    if (!reconciliere.total_general.ok) problema(rows.length - 1, `„TOTAL GENERAL DEVIZ” (${control.total_general} lei) ≠ total cheltuieli directe + indirecte + profit (${calc} lei) — diferență ${dif} lei`, { diferenta: dif })
  }

  // 5. cheia (oglinda fn_rest_decontat_cheie; nr doar când codul se repetă în deviz, ca în 20270105a)
  const rep = new Map()
  for (const a of articole) { const k = cheieClient(a.obiect_cod, a.deviz_cod, a.cod, null); rep.set(k, (rep.get(k) || 0) + 1) }
  for (const a of articole) a.cheie = cheieClient(a.obiect_cod, a.deviz_cod, a.cod, rep.get(cheieClient(a.obiect_cod, a.deviz_cod, a.cod, null)) > 1 ? a.nr : null)

  return {
    versiune: VERSIUNE_OFERTA_DOCLIB, fisier, obiectiv, ...antet, capitol: capitolDin(devizNume),
    articole, note, control, reconciliere, probleme, avertismente, complet: probleme.length === 0,
  }
}

function articolDinRand(r, i, nr, antet, problema) {
  const simbol = typeof r[1] === 'number' && Number.isSafeInteger(r[1]) ? String(r[1]) : textCelula(r[1])
  const { cod, faza } = separaFaza(simbol)
  const a = {
    ...antet, nr, cod, faza, denumire: textCelula(r[2]), um: textCelula(r[4]), cantitate: numarCelula(r[3]),
    pu: {}, valori: {}, pret_unitar: null, valoare: numarCelula(r[13]), nota: null, tip_rand: 'articol', rand: i + 1,
  }
  const et = `articolul ${nr}${cod ? ` „${cod}”` : ''}`
  if (!cod) problema(i, `${et}: simbolul lipsește`, { nr })
  else if (/\s/.test(cod)) problema(i, `${et}: simbolul conține spații — nu e o formă cunoscută`, { nr })
  if (!a.um) problema(i, `${et}: UM lipsește`, { nr })
  if (a.cantitate == null) problema(i, `${et}: cantitatea nu e număr („${String(r[3] ?? '').slice(0, 30)}”)`, { nr })
  if (a.valoare == null) problema(i, `${et}: TOTAL (coloana 13) nu e număr`, { nr })
  let pu = 0, puOk = true
  COMPONENTE.forEach((k, j) => {
    a.pu[k] = numarCelula(r[5 + j]); a.valori[k] = numarCelula(r[9 + j])
    if (a.pu[k] == null || a.valori[k] == null) { puOk = false; problema(i, `${et}: prețul / valoarea de ${k} nu e număr`, { nr }); return }
    pu += a.pu[k]
    // PU-ul e tipărit cu 5 zecimale, valoarea e calculată din PU-ul neîntrunchiat (la cantități mari diferența trece de un ban) → toleranța
    // crește cu cantitatea: 0,005 lei + cantitate × 0,00001
    if (a.cantitate != null && Math.abs(a.cantitate * a.pu[k] - a.valori[k]) > 0.005 + Math.abs(a.cantitate) * 1e-5) {
      problema(i, `${et}: ${k} — cantitate × PU (${rot(a.cantitate * a.pu[k], 4)}) ≠ valoarea din document (${a.valori[k]})`, { nr })
    }
  })
  if (puOk) {
    a.pret_unitar = rot(pu, 6)
    const s = COMPONENTE.reduce((x, k) => x + a.valori[k], 0)
    if (a.valoare != null && Math.abs(s - a.valoare) > 0.005 + Math.abs(a.valoare) * 1e-9) problema(i, `${et}: valorile pe componente (${rot(s, 4)}) ≠ TOTAL (${a.valoare})`, { nr })
  }
  if (a.cantitate != null && a.cantitate < 0) problema(i, `${et}: cantitate negativă într-o ofertă`, { nr })
  a.tip_rand = tipRand(a.denumire, a.cod)
  return a
}

/** Fișierul ofertei (File din browser / { name, arrayBuffer() }): .xls / .xlsx cu EXACT o foaie recunoscută; altfel refuz clar. */
export async function parseOfertaDoclib(file) {
  const nume = file?.name || ''
  if (!/\.xlsx?$/i.test(nume)) throw new Error(`${MOTIV_FORMAT_DOCLIB}; fișierul „${nume || 'fără nume'}” nu e .xls / .xlsx`)
  const _x = await import('xlsx-js-style')
  const XLSX = _x.default?.read ? _x.default : _x
  let wb
  try { wb = XLSX.read(await file.arrayBuffer(), { type: 'array' }) } catch (e) { throw new Error(`${MOTIV_FORMAT_DOCLIB}; fișierul „${nume}” nu poate fi deschis ca registru Excel (${e.message})`) }
  const gasite = []
  for (const s of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, blankrows: true, defval: null, raw: true })
    if (arataOfertaDoclib(rows)) gasite.push({ foaie: s, rows })
  }
  if (gasite.length === 0) throw new Error(`${MOTIV_FORMAT_DOCLIB}; nicio foaie din „${nume}” nu are forma ofertei (foi: ${wb.SheetNames.join(', ')})`)
  if (gasite.length > 1) throw new Error(`${MOTIV_FORMAT_DOCLIB}; „${nume}” are ${gasite.length} foi cu forma ofertei (${gasite.map(g => g.foaie).join(', ')}) — se încarcă un fișier pe deviz`)
  return { ...ofertaDinRanduri(gasite[0].rows, { fisier: nume }), foaie: gasite[0].foaie }
}

/** Articolul ofertei → obiectul pentru fn_rest_decontat_confirma_baza (aceleași câmpuri ca liniePentruRpcBaza din parsareSituatie.js). */
export const articolOfertaPentruRpcBaza = a => ({
  obiect_cod: a.obiect_cod, obiect_nume: a.obiect_nume, deviz_cod: a.deviz_cod, deviz_nume: a.deviz_nume, nr: a.nr, cod: a.cod,
  denumire: a.denumire, um: a.um, cantitate: a.cantitate, pret_unitar: a.pret_unitar, valoare: a.valoare, tip_rand: a.tip_rand,
})
