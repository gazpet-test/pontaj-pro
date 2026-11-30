// ═══════════════════════════════════════════════════════════════════════════
// izoNdtImportDosar.js — logica pură a „Importului în masă din dosar” (CTC S2, varianta A, fără migrare; decizia lui Răzvan 29.11.2026)
// Intrare: JSON-ul tronsonului scris de extractorul fără AI (scripts/ctc/ndt_import, format „gazpet-ndt-import-dosar” v1) +
// PDF-urile buletinelor alese de MP. Ieșire: planul de încărcare (previzualizare cu numărători, nimic scris), parametrii pentru
// fn_sud_buletin_incarca și citirea locală păstrată la buletin (sud_buletine.citiri), din care ecranul de confirmare precompletează rândurile.
// JSON-ul e conținut EXTERN (un fișier ales de om): se validează strict, nu declanșează nimic, nu confirmă nimic. Serverul verifică
// oricum forma rândurilor la confirmare (fn_sud_buletin_confirma) și dreptul (owner / MP) la fiecare scriere.
// ═══════════════════════════════════════════════════════════════════════════

import { dataIso, normalizeazaRandBuletin } from './lib/izoNdt.js'
import { METODE, MAX_RANDURI, CAMPURI_INDICATII, tronsonNrDinCod, valideazaIncarcare, pregatesteRanduriConfirmare, randGol } from './izoBuletineNdtLogica.js'

export const FORMAT_IMPORT = 'gazpet-ndt-import-dosar'
export const FORMAT_CITIRE_LOCALA = 'gazpet-ndt-citire-locala'
export const MAX_BULETINE_IMPORT = 500
const RE_SHA = /^[0-9a-f]{64}$/
const STARI = ['local_sigur', 'ai_necesar']
const txt = v => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
const esteObiect = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const esteIso = v => typeof v === 'string' && dataIso(v) === v
// identitatea buletinului pe tronson = metodă + număr + DATA (cu anul) — aceeași cheie ca sud_buletine_cheie_uq pe server. Laboratorul reia
// numerotarea anual (362/2025 ≠ 362/2026), deci numărul singur nu e identitate; laboratorul citit merge în firma_citita (informativ).
const cheieBuletin = (metoda, numar, data) => `${metoda}|${String(numar ?? '').replace(/\s+/g, '').toUpperCase()}|${data}`
// sufixul de remediere NUMEROTATĂ („S438R2” = a doua remediere a aceleiași suduri): normalizatorul serverului (fn_sud_cod_normalizeaza,
// 20270114a) îl ia azi drept sufix de cod („T9S438R2” = altă sudură). Până la migrarea care îl învață, buletinul NU se încarcă.
// Același predicat ca în extractor (RE_REMEDIERE_NUMEROTATA pe sufixul normalizat) + marcajul scris de extractor pe rând.
const RE_REMEDIERE_NUMEROTATA = /R[0-9]$/
export const MARCAJ_REMEDIERE_NUMEROTATA = 'extragere:cod_remediere_numerotata'
const laboratorValid = v => (typeof v === 'string' && v.trim() && v.trim().length <= 200 ? v.trim() : null)

// ── rândurile (aceeași formă în JSON și în sud_buletine.citiri) ──────────
/** Un rând de anexă din JSON: tipuri stricte, fără coerciții. → { ok, rand } | { ok:false, eroare } */
function valideazaRand(r, i) {
  const e = m => ({ ok: false, eroare: `rândul ${i + 1}: ${m}` })
  if (!esteObiect(r)) return e('nu e obiect')
  if (typeof r.cod_raw !== 'string' || !r.cod_raw.trim() || r.cod_raw.length > 80) return e('codul lipsește sau are peste 80 de caractere')
  // extractorul scrie codul cu spațiile strânse; spații albe la margini / TAB / rând nou = alt producător (și normalizarea JS ≠ SQL pe ele)
  if (r.cod_raw !== r.cod_raw.trim() || /[\t\n\r\f\v\u00a0]|\s{2}/.test(r.cod_raw)) return e('codul are spații albe nepermise (TAB, rând nou, spații duble sau la margini)')
  if (r.rezultat !== null && r.rezultat !== undefined && r.rezultat !== 'acceptat' && r.rezultat !== 'respins') return e('rezultatul nu e acceptat / respins')
  if (r.data_inspectie !== null && r.data_inspectie !== undefined && !esteIso(r.data_inspectie)) return e('data inspecției nu e AAAA-LL-ZZ')
  for (const k of CAMPURI_INDICATII) {
    const v = r[k]
    if (!(v === null || v === undefined || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 40))) return e(`${k} are alt tip`)
  }
  if (r.observatii !== null && r.observatii !== undefined && (typeof r.observatii !== 'string' || r.observatii.length > 500)) return e('observațiile au alt tip sau peste 500 de caractere')
  if (r.cod !== null && r.cod !== undefined && typeof r.cod !== 'string') return e('codul normalizat are alt tip')
  if (r.refacuta !== undefined && typeof r.refacuta !== 'boolean') return e('„refăcută” are alt tip')
  if (r.de_verificat !== undefined && r.de_verificat !== null && !(Array.isArray(r.de_verificat) && r.de_verificat.every(x => typeof x === 'string' && x.length <= 200))) return e('„de verificat” are alt format')
  if (r.nr_crt !== undefined && r.nr_crt !== null && !Number.isInteger(r.nr_crt)) return e('nr. crt. are alt tip')
  if (r.pagina !== undefined && r.pagina !== null && !(Number.isInteger(r.pagina) && r.pagina > 0)) return e('pagina are alt tip')
  const rand = {
    cod_raw: r.cod_raw, cod: r.cod ?? null, refacuta: r.refacuta === true, rezultat: r.rezultat ?? null, data_inspectie: r.data_inspectie ?? null,
    ...Object.fromEntries(CAMPURI_INDICATII.map(k => [k, r[k] ?? null])), observatii: r.observatii ?? null,
    nr_crt: r.nr_crt ?? null, pagina: r.pagina ?? null, de_verificat: r.de_verificat || [],
  }
  if (esteObiect(r.indicatii_document)) {
    const d = {}
    for (const k of CAMPURI_INDICATII) {
      const v = r.indicatii_document[k]
      if (!(v === null || v === undefined || typeof v === 'number' || (typeof v === 'string' && v.length <= 40))) return e('indicațiile din document au alt format')
      d[k] = v ?? null
    }
    rand.indicatii_document = d
  }
  return { ok: true, rand }
}

/**
 * Codul normalizat scris de extractor (replica Python a lui fn_sud_cod_normalizeaza) față de normalizarea din ecran
 * (izoNdt.js, cu paritate SQL dovedită pe scripts/ctc/ndt_import/cazuri_cod_sql.json). O diferență = JSON-ul nu e de încredere.
 */
export function verificaCodRand(rand, tronsonNr) {
  const n = normalizeazaRandBuletin(rand.cod_raw, tronsonNr)
  const cod = n.stare === 'ok' ? n.cod : null
  const ref = n.stare === 'ok' ? n.refacuta : false
  if ((rand.cod ?? null) !== cod) return `codul „${rand.cod_raw}”: extractorul dă ${rand.cod ?? '—'}, ecranul ${cod ?? '—'}`
  if (cod && rand.refacuta !== ref) return `codul „${rand.cod_raw}”: refacerea „R” diferă între extractor și ecran`
  return null
}

/**
 * Rândul are o remediere numerotată (R2, R3…), pe care serverul de azi ar înregistra-o ca altă sudură: marcajul extractorului SAU
 * sufixul normalizat de ecran (un JSON cu marcajul șters nu trece). → codul brut al rândului sau null.
 */
export function remediereNumerotata(rand, tronsonNr) {
  if ((rand.de_verificat || []).includes(MARCAJ_REMEDIERE_NUMEROTATA)) return rand.cod_raw
  const n = normalizeazaRandBuletin(rand.cod_raw, tronsonNr)
  return n.stare === 'ok' && RE_REMEDIERE_NUMEROTATA.test(n.sufix || '') ? rand.cod_raw : null
}

/**
 * Codurile cu remediere numerotată ale unui buletin, din TOATE sursele JSON-ului: rândurile (marcaj sau sufix) ȘI motivele extragerii
 * („pagina_N:extragere:<cititor>:cod_remediere_numerotata:<cod>” — un rând citit de un singur cititor poate lipsi din rânduri; Jakarinos #1237 r1 P1).
 * Lista e ordonată și fără dubluri.
 */
export function remedieriNumerotate(b, tronsonNr) {
  const din = new Set()
  for (const r of b.randuri || []) { const c = remediereNumerotata(r, tronsonNr); if (c) din.add(c) }
  for (const m of [...(b.motive || []), ...(b.paginiStare || []).flatMap(p => p.motive || [])]) {
    const x = String(m).match(/^(?:pagina_\d+:)?extragere:\w+:cod_remediere_numerotata:(.*)$/)
    if (x) din.add(x[1] || '?')
  }
  return [...din].sort()
}

// marcajele de rând care NU fac buletinul nesigur (rândul rămâne de verificat pe ecran)
const DE_VERIFICAT_IN_SIGUR = new Set(['indicatii_multiple', 'observatii_diferite'])

/** Paginile buletinului (pagini_stare) → listă validată, sau null dacă forma e greșită. */
function paginiStare(v) {
  if (!Array.isArray(v)) return null
  const out = []
  for (const p of v) {
    if (!esteObiect(p) || !Number.isInteger(p.pagina) || p.pagina < 1 || !STARI.includes(p.stare)) return null
    if (p.motive !== undefined && !(Array.isArray(p.motive) && p.motive.every(x => typeof x === 'string'))) return null
    out.push({ pagina: p.pagina, stare: p.stare, motive: p.motive || [] })
  }
  return out
}

/**
 * Starea „local_sigur” trebuie să decurgă din restul buletinului (Jakarinos r1 P1: un JSON modificat nu poate declara „sigur”
 * un buletin cu motive, pagini nesigure sau rânduri neinterpretate). → mesajul contradicției sau null.
 */
export function contradictieStare(b) {
  if (b.stare !== 'local_sigur') return null
  if (b.motive.length) return `e marcat „sigur”, dar are motive de nesiguranță (${b.motive.slice(0, 2).join('; ')})`
  if (!b.paginiStare?.length) return 'e marcat „sigur”, dar nu are starea paginilor'
  const rea = b.paginiStare.find(p => p.stare !== 'local_sigur' || p.motive.length)
  if (rea) return `e marcat „sigur”, dar pagina ${rea.pagina} nu e sigură`
  if (!b.randuri.length) return 'e marcat „sigur”, dar nu are rânduri'
  const i = b.randuri.findIndex(r => !r.cod || !r.rezultat || !r.data_inspectie || r.de_verificat.some(m => !DE_VERIFICAT_IN_SIGUR.has(m)))
  if (i >= 0) return `e marcat „sigur”, dar rândul ${i + 1} e incomplet sau nesigur`
  return null
}

// ── JSON-ul tronsonului ──────────────────────────────────────────────────
/**
 * Textul fișierului JSON → { ok, date, erori[] }. Formă necunoscută = refuz cu motiv (L18), nu „gol”.
 * date.buletine = lista plată a buletinelor, fiecare cu idLocal („<fișier>#<n>”) și fisierSursa (numele + amprenta PDF-ului din dosar).
 */
export function citesteJsonImport(text) {
  let d
  try { d = JSON.parse(text) } catch (e) { return { ok: false, erori: [`Fișierul nu e JSON valid (${e.message}).`] } }
  const erori = []
  if (!esteObiect(d) || d.format !== FORMAT_IMPORT) return { ok: false, erori: [`Fișierul nu e un import NDT din dosar (format „${esteObiect(d) ? txt(d.format) || '—' : '—'}”, aștept „${FORMAT_IMPORT}”).`] }
  if (d.versiune !== 1) return { ok: false, erori: [`Versiunea ${txt(d.versiune) || '—'} a formatului nu e cunoscută (aștept 1). Reia extractorul.`] }
  if (!esteObiect(d.tronson) || typeof d.tronson.cod !== 'string' || !Number.isInteger(d.tronson.nr)) erori.push('Tronsonul din fișier lipsește sau are alt format.')
  if (!Array.isArray(d.fisiere)) erori.push('Lista de fișiere lipsește.')
  if (erori.length) return { ok: false, erori }
  const buletine = []
  d.fisiere.forEach((f, fi) => {
    const loc = `fișierul ${fi + 1}${esteObiect(f) && f.nume ? ` („${txt(f.nume)}”)` : ''}`
    if (!esteObiect(f) || typeof f.nume !== 'string' || !RE_SHA.test(f.sha256 || '') || !Array.isArray(f.buletine)) { erori.push(`${loc}: nume / amprentă / buletine lipsă sau de alt format.`); return }
    const probleme = Array.isArray(f.probleme) ? f.probleme.filter(x => typeof x === 'string') : []
    f.buletine.forEach((b, bi) => {
      const lb = `${loc}, buletinul ${bi + 1}`
      if (!esteObiect(b)) { erori.push(`${lb}: nu e obiect.`); return }
      if (!STARI.includes(b.stare)) { erori.push(`${lb}: starea „${txt(b.stare)}” nu e cunoscută.`); return }
      if (!Array.isArray(b.randuri) || b.randuri.length > MAX_RANDURI) { erori.push(`${lb}: rândurile lipsesc sau sunt peste ${MAX_RANDURI}.`); return }
      const randuri = []
      for (let i = 0; i < b.randuri.length; i++) {
        const v = valideazaRand(b.randuri[i], i)
        if (!v.ok) { erori.push(`${lb}: ${v.eroare}.`); return }
        randuri.push(v.rand)
      }
      let pdf = null
      if (b.pdf !== null && b.pdf !== undefined) {
        if (!esteObiect(b.pdf) || typeof b.pdf.nume !== 'string' || !b.pdf.nume.trim() || b.pdf.nume.length > 300 || !RE_SHA.test(b.pdf.sha256 || '')) { erori.push(`${lb}: PDF-ul are alt format.`); return }
        pdf = { nume: b.pdf.nume, sha256: b.pdf.sha256, impartit: b.pdf.impartit === true, pagini: Array.isArray(b.pdf.pagini) ? b.pdf.pagini.filter(Number.isInteger) : [] }
      }
      const tiparit = Number.isInteger(b.nr_randuri_tiparit) && b.nr_randuri_tiparit > 0 ? b.nr_randuri_tiparit : null
      const ps = paginiStare(b.pagini_stare)
      if (ps === null) { erori.push(`${lb}: starea paginilor lipsește sau are alt format.`); return }
      if (!Array.isArray(b.motive) || !b.motive.every(x => typeof x === 'string')) { erori.push(`${lb}: motivele au alt format.`); return }
      const motive = b.motive.slice(0, 200)
      const contr = contradictieStare({ stare: b.stare, motive, paginiStare: ps, randuri })
      if (contr) { erori.push(`${lb}: ${contr}.`); return }
      buletine.push({
        idLocal: `${fi + 1}#${bi + 1}`, fisierSursa: { nume: f.nume, sha256: f.sha256, probleme, nrBuletine: f.buletine.length },
        metoda: typeof b.metoda === 'string' ? b.metoda : null, metodaDocument: typeof b.metoda_document === 'string' ? b.metoda_document : null,
        numar: typeof b.numar === 'string' ? b.numar : null, data: esteIso(b.data) ? b.data : null, laborator: laboratorValid(b.laborator),
        stare: b.stare, motive, paginiStare: ps,
        info: Array.isArray(b.info) ? b.info.filter(x => typeof x === 'string').slice(0, 200) : [],
        pagini: Array.isArray(b.pagini) ? b.pagini.filter(Number.isInteger) : [],
        nrRanduriTiparit: tiparit, randuri, pdf,
      })
    })
  })
  if (buletine.length > MAX_BULETINE_IMPORT) erori.push(`Fișierul are ${buletine.length} buletine; un import ia cel mult ${MAX_BULETINE_IMPORT}.`)
  if (erori.length) return { ok: false, erori }
  if (!buletine.length) return { ok: false, erori: ['Fișierul nu are niciun buletin.'] }
  return {
    ok: true, erori: [],
    date: {
      tronson: { cod: d.tronson.cod, nr: d.tronson.nr },
      extractor: esteObiect(d.extractor) ? { nume: txt(d.extractor.nume).slice(0, 100), versiune: txt(d.extractor.versiune).slice(0, 30) } : null,
      generatLa: typeof d.generat_la === 'string' ? d.generat_la.slice(0, 40) : null,
      buletine,
    },
  }
}

// ── planul de încărcare (previzualizarea) ────────────────────────────────
/**
 * Potrivirea PDF ↔ JSON prin amprentă + verificările dinaintea oricărei scrieri. Nu scrie nimic.
 * @param {object} p
 * @param {object} p.date            ieșirea citesteJsonImport(...).date
 * @param {{id, cod}} p.tronson      tronsonul pe care se face importul (D6: din locul încărcării)
 * @param {Array<{nume, sha256, eroare?}>} p.fisiere  PDF-urile alese (cu amprenta calculată în browser)
 * @param {Array} p.existente        buletinele NEANULATE ale proiectului găsite după amprentele din JSON (id, tronson_id, metoda, numar, data_buletin, stare, fisier_sha256)
 * @param {Array} p.buletineTronson  buletinele tronsonului (pentru cheia metodă + număr + dată, §21 R1); null = necitite
 * @param {string} [p.azi]           ziua de azi (AAAA-LL-ZZ), pentru limita datei
 * @returns {{ok:boolean, erori:string[], buletine:Array, fisiereNefolosite:Array, numaratori:object}}
 *   buletine[i].actiune ∈ incarca | deschide (deja în ERP, ciornă) | nimic (deja confirmat / pe alt tronson / blocat), cu `motiv`
 */
export function planImport({ date, tronson, fisiere = [], existente = [], buletineTronson = null, azi } = {}) {
  const erori = []
  const tNr = tronsonNrDinCod(tronson?.cod)
  if (tNr === null) erori.push(`Numărul tronsonului nu se poate citi din codul „${txt(tronson?.cod)}”.`)
  else if (date?.tronson?.nr !== tNr) erori.push(`Fișierul e pentru tronsonul ${txt(date?.tronson?.cod)} (nr. ${date?.tronson?.nr}), iar importul se face pe ${txt(tronson?.cod)}: alege tronsonul potrivit sau JSON-ul lui.`)
  if (buletineTronson === null) erori.push('Buletinele tronsonului nu s-au putut citi: dublurile nu se pot verifica. Reîncarcă pagina.')
  const peSha = new Map()
  for (const f of fisiere) if (f?.sha256 && !f.eroare) { if (!peSha.has(f.sha256)) peSha.set(f.sha256, f) }
  const existPeSha = new Map((existente || []).filter(x => x && x.stare !== 'anulat').map(x => [x.fisier_sha256, x]))
  const cheiOcupate = new Map((buletineTronson || []).filter(b => b.stare !== 'anulat' && !b.fortat_motiv).map(b => [cheieBuletin(b.metoda, b.numar, b.data_buletin), b]))
  const surseCombinate = new Map()
  for (const b of date?.buletine || []) if (b.fisierSursa.nrBuletine > 1) surseCombinate.set(b.fisierSursa.sha256, b.fisierSursa)
  const folosite = new Set()
  const vazuteSha = new Map(), vazuteCheie = new Map()
  const buletine = (date?.buletine || []).map(b => {
    const x = { ...b, fisier: null, existent: null, actiune: 'nimic', motiv: null, eroriFormat: 0, avertismente: [] }
    const bloc = m => { x.actiune = 'nimic'; x.motiv = m; return x }
    // 1. identitatea buletinului (aceleași limite ca formularul manual și serverul): metodă + număr + dată (cu anul) + laboratorul (firma)
    const v = valideazaIncarcare({ metoda: b.metoda, numar: b.numar, data: b.data, firma: b.laborator }, azi)
    if (!b.metoda || !METODE.includes(b.metoda) || !v.ok) return bloc(`Metoda / numărul / data nu sunt clare în citire (${Object.values(v.erori).join(' ') || 'metodă necunoscută'}): încarcă-l manual.`)
    // 2. codurile: extractorul și ecranul trebuie să normalizeze la fel (altfel JSON-ul e de altă versiune sau modificat)
    if (tNr !== null) {
      const dif = b.randuri.map(r => verificaCodRand(r, tNr)).filter(Boolean)
      if (dif.length) return bloc(`Normalizarea codurilor diferă (${dif.length}): ${dif.slice(0, 3).join('; ')}. Reia extractorul.`)
      // 2b. remedierea numerotată (S438R2): serverul ar înregistra „T1S438R2” ca altă sudură → nu se încarcă până la migrarea care știe R2
      //     (din rânduri ȘI din motivele extragerii: un rând citit de un singur cititor poate lipsi din rânduri)
      const rem = remedieriNumerotate(b, tNr)
      if (rem.length) return bloc(`Sudură cu remediere numerotată (${rem.slice(0, 3).join(', ')}${rem.length > 3 ? ', …' : ''}): serverul nu cunoaște încă regula „R2 = a doua remediere a aceleiași suduri” și ar înregistra-o ca altă sudură. Se încarcă după migrarea care o adaugă.`)
    }
    x.eroriFormat = b.randuri.length ? pregatesteRanduriConfirmare(randuriPentruTabel(b.randuri)).erori.length : 0
    // 3. dubluri în JSON
    if (b.pdf) {
      if (vazuteSha.has(b.pdf.sha256)) return bloc(`Același PDF ca buletinul ${vazuteSha.get(b.pdf.sha256)} din fișier.`)
      vazuteSha.set(b.pdf.sha256, `${b.metoda} ${b.numar}`)
    }
    const k = cheieBuletin(b.metoda, b.numar, b.data)
    if (vazuteCheie.has(k)) return bloc(`Apare de două ori în fișier (${vazuteCheie.get(k)}).`)
    vazuteCheie.set(k, b.idLocal)
    // 4. ce există deja în ERP
    const ex = b.pdf ? existPeSha.get(b.pdf.sha256) : null
    if (ex) {
      x.existent = ex
      if (ex.tronson_id !== tronson?.id) return bloc(`PDF-ul e deja încărcat pe alt tronson (buletinul #${ex.id}).`)
      if (ex.metoda !== b.metoda || String(ex.numar).replace(/\s+/g, '').toUpperCase() !== String(b.numar).replace(/\s+/g, '').toUpperCase() || ex.data_buletin !== b.data) {
        return bloc(`PDF-ul e deja încărcat ca alt buletin (#${ex.id}: ${ex.metoda} ${ex.numar} din ${ex.data_buletin}).`)
      }
      if (b.pdf && peSha.has(b.pdf.sha256)) folosite.add(b.pdf.sha256)
      if (ex.stare === 'ciorna') { x.actiune = 'deschide'; x.motiv = `Deja încărcat (#${ex.id}, ciornă): se deschide pentru confirmare.`; return x }
      return bloc(`Deja încărcat și ${ex.stare === 'confirmat' ? 'confirmat' : ex.stare} (#${ex.id}).`)
    }
    const ocupat = cheiOcupate.get(k)
    if (ocupat) return bloc(`Pe tronson există deja buletinul ${ocupat.metoda} ${ocupat.numar} din ${ocupat.data_buletin} (#${ocupat.id}), cu alt fișier: verifică-l înainte (încărcarea forțată se face manual, cu motiv).`)
    // 5. PDF-ul ales
    if (!b.pdf) return bloc(b.fisierSursa.nrBuletine > 1
      ? `PDF-ul din dosar are ${b.fisierSursa.nrBuletine} buletine și nu a fost împărțit (${b.fisierSursa.probleme.join(', ') || 'extractorul a rulat fără PDF-urile sursă'}).`
      : 'Extractorul nu a dat PDF-ul acestui buletin.')
    const f = peSha.get(b.pdf.sha256)
    if (!f) {
      const combinat = [...peSha.keys()].some(s => s === b.fisierSursa.sha256)
      return bloc(combinat
        ? `Ai ales PDF-ul întreg din dosar („${b.fisierSursa.nume}”), care are mai multe buletine: alege fișierul împărțit „${b.pdf.nume}”.`
        : `Lipsește PDF-ul „${b.pdf.nume}” (amprenta ${b.pdf.sha256.slice(0, 12)}…).`)
    }
    folosite.add(b.pdf.sha256)
    x.fisier = f
    if (b.stare !== 'local_sigur') x.avertismente.push('Citirea locală nu e sigură: după încărcare, citește-l cu AI.')
    if (x.eroriFormat) x.avertismente.push(`${x.eroriFormat} valori de corectat la confirmare.`)
    x.actiune = 'incarca'
    return x
  })
  // un PDF al unui buletin din JSON e „recunoscut” chiar dacă buletinul lui e blocat (motivul e pe rândul buletinului)
  for (const b of date?.buletine || []) if (b.pdf && peSha.has(b.pdf.sha256)) folosite.add(b.pdf.sha256)
  const fisiereNefolosite = fisiere.filter(f => f && !folosite.has(f.sha256)).map(f => ({
    ...f, motiv: f.eroare ? f.eroare : surseCombinate.has(f.sha256) ? 'PDF-ul întreg din dosar (are mai multe buletine): în ERP se încarcă fișierele împărțite.' : 'Nu se potrivește cu niciun buletin din JSON (amprentă necunoscută).',
  }))
  const finale = erori.length ? buletine.map(b => ({ ...b, actiune: 'nimic', motiv: b.actiune === 'nimic' && b.motiv ? b.motiv : 'Importul e blocat (vezi erorile de sus).' })) : buletine
  const n = (fn) => finale.filter(fn).length
  const numaratori = {
    total: buletine.length,
    local_sigur: n(b => b.stare === 'local_sigur'), ai_necesar: n(b => b.stare !== 'local_sigur'),
    de_incarcat: n(b => b.actiune === 'incarca'),
    de_incarcat_sigure: n(b => b.actiune === 'incarca' && b.stare === 'local_sigur'),
    deja_ciorna: n(b => b.actiune === 'deschide'), blocate: n(b => b.actiune === 'nimic'),
    randuri_de_incarcat: finale.filter(b => b.actiune === 'incarca').reduce((s, b) => s + b.randuri.length, 0),
    fisiere_alese: fisiere.length, fisiere_nefolosite: fisiereNefolosite.length,
  }
  return { ok: erori.length === 0, erori, buletine: finale, fisiereNefolosite, numaratori }
}

// ── citirea locală păstrată la buletin (sud_buletine.citiri) ─────────────
/** Parametrul p_citiri al lui fn_sud_buletin_incarca: proveniența + rândurile locale (ca precompletarea să supraviețuiască închiderii paginii). */
export function citireLocalaPentruServer(b, { jsonSha256 = null, extractor = null } = {}) {
  return {
    format: FORMAT_CITIRE_LOCALA, versiune: 1, sursa: 'ocr_local', cititori: ['lighton', 'mineru'],
    extractor, json_sha256: jsonSha256, fisier_sursa: { nume: b.fisierSursa?.nume ?? null, sha256: b.fisierSursa?.sha256 ?? null },
    pdf: b.pdf ? { nume: b.pdf.nume, sha256: b.pdf.sha256, impartit: b.pdf.impartit === true, pagini: b.pdf.pagini || [] } : null,
    stare: b.stare, motive: b.motive || [], info: b.info || [], pagini_stare: b.paginiStare || [],
    antet: { numar: b.numar, data: b.data, metoda: b.metoda, laborator: b.laborator ?? null, nr_randuri_tiparit: b.nrRanduriTiparit ?? null },
    randuri: b.randuri,
  }
}

/**
 * sud_buletine.citiri → citirea locală pentru ecranul de confirmare, sau null dacă buletinul nu vine din import (alt format).
 * O citire locală de formă greșită = { eroare } (se spune, nu se ignoră tăcut).
 */
export function citireLocalaDinServer(c) {
  if (!esteObiect(c) || c.format !== FORMAT_CITIRE_LOCALA) return null
  if (c.versiune !== 1 || !STARI.includes(c.stare) || !Array.isArray(c.randuri) || !esteObiect(c.antet)) return { eroare: 'Citirea locală a buletinului are alt format.' }
  const randuri = []
  for (let i = 0; i < c.randuri.length; i++) {
    const v = valideazaRand(c.randuri[i], i)
    if (!v.ok) return { eroare: `Citirea locală a buletinului are un rând de alt format (${v.eroare}).` }
    randuri.push(v.rand)
  }
  const tiparit = Number.isInteger(c.antet.nr_randuri_tiparit) && c.antet.nr_randuri_tiparit > 0 ? c.antet.nr_randuri_tiparit : null
  const ps = paginiStare(c.pagini_stare)
  if (ps === null || !Array.isArray(c.motive) || !c.motive.every(x => typeof x === 'string')) return { eroare: 'Citirea locală a buletinului are alt format (paginile / motivele).' }
  const contr = contradictieStare({ stare: c.stare, motive: c.motive, paginiStare: ps, randuri })
  if (contr) return { eroare: `Citirea locală a buletinului nu e de încredere: ${contr}.` }
  return {
    stare: c.stare, motive: c.motive, paginiStare: ps,
    // paginile PDF-ului încărcat, în numerotarea PDF-ului din dosar (la un PDF împărțit, pagina k a fișierului = pdfPagini[k-1])
    pdfPagini: esteObiect(c.pdf) && Array.isArray(c.pdf.pagini) ? c.pdf.pagini.filter(Number.isInteger) : [],
    info: Array.isArray(c.info) ? c.info.filter(x => typeof x === 'string') : [],
    fisierSursa: esteObiect(c.fisier_sursa) ? txt(c.fisier_sursa.nume) : '',
    antet: { numar: typeof c.antet.numar === 'string' ? c.antet.numar : null, data: esteIso(c.antet.data) ? c.antet.data : null,
      metoda: typeof c.antet.metoda === 'string' ? c.antet.metoda : null, laborator: laboratorValid(c.antet.laborator), nr_randuri_tiparit: tiparit },
    randuri,
  }
}

/** Forma în care importul ține citirea în memorie pentru un buletin deja încărcat (fără citiri pe server) = aceeași ca de pe server. */
export const citireLocalaDinJson = (b) => citireLocalaDinServer(citireLocalaPentruServer(b))

// ── către ecranul de confirmare ──────────────────────────────────────────
const TEXT_DE_VERIFICAT = {
  indicatii_multiple: 'Mai multe indicații în aceeași celulă: valorile sunt mutate întocmai în observații (câmpurile din ERP țin un singur număr). Verifică pe PDF.',
  observatii_diferite: 'Cei doi cititori au citit observații diferite: verifică-le pe PDF.',
  lipsa_in_celalalt_cititor: 'Rând citit de un singur cititor: verifică-l pe PDF.',
  cititori_diferiti: 'Cei doi cititori diferă pe acest rând: verifică-l pe PDF.',
  un_singur_cititor: 'Pagină citită de un singur cititor: verifică rândul pe PDF.',
}
export function textDeVerificat(motiv) {
  if (TEXT_DE_VERIFICAT[motiv]) return TEXT_DE_VERIFICAT[motiv]
  if (motiv === MARCAJ_REMEDIERE_NUMEROTATA) return 'Remediere numerotată (R2, R3…): serverul nu cunoaște încă regula și ar înregistra codul ca altă sudură. Nu se confirmă până la migrarea care o adaugă.'
  if (/^extragere:/.test(motiv)) return 'Rândul nu s-a putut interpreta complet din citirea locală: verifică-l pe PDF.'
  return `De verificat pe PDF (${motiv}).`
}

/** Rândurile citirii locale → rândurile editabile ale tabelului de confirmare (marcate `_local`; cele de verificat cu `_verifica`). */
export function randuriPentruTabel(randuri) {
  return (randuri || []).map(r => {
    const o = randGol()
    o.cod_raw = r.cod_raw ?? ''
    o.rezultat = r.rezultat ?? ''
    o.data_inspectie = r.data_inspectie ?? ''
    for (const k of CAMPURI_INDICATII) o[k] = r[k] ?? ''
    o.observatii = r.observatii ?? ''
    o._local = true
    if (r.de_verificat?.length) o._verifica = r.de_verificat.map(textDeVerificat).join(' ')
    return o
  })
}

/**
 * Citirea locală → „citirea” de pe ecranul de confirmare (aceeași formă ca normalizeazaCitire): antetul (pentru verificările
 * număr / dată / metodă / total tipărit) + semnalele. `cuAvertisment` = precompletare cerută explicit pe un buletin „ai_necesar”.
 */
export function citireConfirmareDinLocala(loc, { cuAvertisment = false } = {}) {
  return {
    antet: { ...loc.antet }, randuri: loc.randuri, incerte: [], partial: false, pagini_necitite: [],
    model: 'citire locală (LightOn + MinerU)', _locala: true,
    avertismente_locale: cuAvertisment ? loc.motive.map(descrieMotiv) : [],
  }
}

/** Motivul tehnic al extractorului → o frază pentru MP. */
export function descrieMotiv(m) {
  const s = String(m ?? '')
  const p = s.match(/^pagina_(\d+):(.*)$/)
  const pag = p ? `pagina ${p[1]}: ` : ''
  const r = p ? p[2] : s
  let x
  if ((x = r.match(/^rand_doar_in:(\w+):(.+)$/))) return `${pag}sudura ${x[2]} e citită doar de ${x[1] === 'mineru' ? 'MinerU' : 'LightOn'}`
  if ((x = r.match(/^diferit:([^:]+):(.+)$/))) return `${pag}la sudura ${x[1]} cititorii diferă (${x[2].split(',').join(', ')})`
  if ((x = r.match(/^extragere:(\w+):cod_remediere_numerotata:(.*)$/))) return `${pag}sudura „${x[2]}” are o remediere numerotată (R2, R3…), pe care serverul nu o cunoaște încă`
  if ((x = r.match(/^extragere:(\w+):([^:]+):(.*)$/))) return `${pag}un rând nu s-a putut interpreta (${x[2]}, „${x[3]}”)`
  if ((x = r.match(/^sudura_dublata:(\w+):(.+)$/))) return `${pag}sudura ${x[2]} apare de două ori`
  if ((x = r.match(/^cititor_lipsa:(\w+)$/))) return `${pag}lipsește citirea ${x[1] === 'mineru' ? 'MinerU' : 'LightOn'}`
  if ((x = r.match(/^pagini_anexa_incomplete:(.*)$/))) return `${pag}anexa nu are toate paginile (găsite: ${x[1] || '—'})`
  if ((x = r.match(/^metoda_raport_(\w+)_tabel_(\w+)$/))) return `${pag}metoda din raport (${x[1]}) nu se potrivește cu tabelul (${x[2]})`
  if ((x = r.match(/^cititor_oprit:(\w+)/))) return `${pag}cititorul ${x[1] === 'mineru' ? 'MinerU' : 'LightOn'} a fost oprit de gardă, cu aceleași rânduri ca celălalt`
  if ((x = r.match(/^suduri_lipsa_fata_de_(pm|paut):(.*)$/))) return `${pag}sudurile ${x[2].split(',').join(', ')} apar în buletinul ${x[1] === 'pm' ? 'PM' : 'PA-UT'} din același PDF, dar nu în acesta`
  const fix = {
    ambii_cititori_opriti: 'ambii cititori au fost opriți de gardă', antet_anexa_lipsa: 'antetul anexei lipsește',
    antet_anexa_diferit: 'antetul anexei diferă între cititori', tip_tabel_nesigur: 'tipul tabelului (PAUT / MT) nu e clar',
    nr_crt_discontinuu: 'numerele curente (nr. crt.) au goluri', fara_marcaj_final: 'lipsește rândul de final al tabelului',
    niciun_rand: 'niciun rând citit', pagina_raport_lipsa: 'pagina de raport lipsește', data_raport_nesigura: 'data raportului nu e sigură',
    metoda_necunoscuta: 'metoda nu se poate stabili', metoda_doar_din_tabel: 'metoda e dedusă doar din tabel',
    laborator_nesigur: 'cititorii nu sunt de acord asupra laboratorului (firma rămâne necompletată)', laborator_necitit: 'laboratorul nu s-a citit de pe pagina de raport',
    numar_neconfirmat_pe_pagina_de_raport: 'numărul raportului nu apare pe pagina de raport', an_neconfirmat_pe_pagina_de_raport: 'anul raportului nu apare pe pagina de raport',
  }
  return pag + (fix[r] || r)
}
