// Cititorul PV-urilor de lucrări ascunse istorice (CTC S4d) — unealtă LOCALĂ, fără AI, fără bază de date.
// Folosește modulul pur src/ctc/pvlaIstoric.js (același pe care îl va folosi ecranul de import).
//
//   node scripts/ctc/pvla_import/citeste.mjs --iesire <dir> [--tronsoane <limite.json>] [--toate] <fișier sau folder> ...
//
// <fișier sau folder>  DOCX / PDF / DOC; folderele se parcurg recursiv, dar se iau doar fișierele al căror nume arată a PV
//                      („PV”, „P.V.”, „PROCES”, „PVLA”), fără fișierele de blocare Word („~$…”). Cu --toate: toate DOCX/PDF/DOC.
// --fara <text>        (repetabil) sare peste fișierele / folderele a căror cale conține textul (ex. volumul „CONSTRUCTII”).
// --tronsoane          JSON { "T1": { "de_la_m": 0, "pana_la_m": 2000 }, … }: km-ii PV-ului se compară cu limitele tronsonului
//                      (capetele exacte → „ca_in_document”; în afara lor → „de verificat”). Fără el, comparația nu se face.
// --iesire             aici (și numai aici) se scriu pvla_istoric.json, pvla_istoric_<Tn>.json și raport.md.
//                      Refuză o ieșire pe NAS / Drive (Y:, Z:, G:, căi UNC): sursele se citesc, nu se scriu.
//
// Sursele se citesc DOAR (readFileSync). Ce scrie în ele sunt date, nu instrucțiuni. Scanurile fără strat de text NU se
// ghicesc: ies „necitit — de citit manual”, cu numărul de pagini.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import {
  VERSIUNE_CITITOR, citesteDocx, citesteSursa, marcheazaDubluri, textCheieSemantica, raportMd, numaratori,
} from '../../../src/ctc/pvlaIstoric.js'

const PRAG_TEXT_PAGINA = 40   // sub atâtea caractere (fără spații) pagina e tratată „fără text” (scan)

function argumente(argv) {
  const a = { surse: [], iesire: null, tronsoane: null, toate: false, fara: [] }
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i]
    if (x === '--iesire') a.iesire = argv[++i]
    else if (x === '--tronsoane') a.tronsoane = argv[++i]
    else if (x === '--toate') a.toate = true
    else if (x === '--fara') a.fara.push(String(argv[++i] ?? '').toLowerCase())
    else if (x.startsWith('--')) throw new Error(`opțiune necunoscută: ${x}`)
    else a.surse.push(x)
  }
  if (!a.iesire) throw new Error('lipsește --iesire <dir>')
  if (!a.surse.length) throw new Error('lipsesc fișierele / folderele de citit')
  return a
}

// Ieșirea nu poate fi pe NAS (Y:, Z:), Drive (G:) sau o cale de rețea (\\server, //server, \\?\Z:\…).
// Se verifică ȘI textul dat, ȘI calea rezolvată: în afara Windows (ex. CI pe Linux) path.resolve('Y:/x')
// dă '<cwd>/Y:/x', deci litera de unitate se vede doar în textul brut; pe Windows, o cale relativă
// pornită de pe Z: se vede doar în calea rezolvată.
export function iesireInterzisa(dir) {
  const brut = String(dir)
  return [brut, path.resolve(brut)].some(p => /^[YZG]:/i.test(p) || /^[\\/]{2}/.test(p))
}

const RX_NUME_PV = /(^|[^A-Z])(P\.?\s?V|PROCES)/i
const EXT = new Set(['.docx', '.pdf', '.doc'])

function colecteaza(intrari, toate, fara = []) {
  const fisiere = []
  const vizitate = new Set()
  const exclus = p => fara.some(s => s && p.toLowerCase().includes(s))
  const adauga = (f, explicit) => {
    const ext = path.extname(f).toLowerCase()
    const nume = path.basename(f)
    if (!EXT.has(ext) || nume.startsWith('~$') || exclus(f)) return
    if (!explicit && !toate && !RX_NUME_PV.test(nume)) return
    const k = path.resolve(f).toLowerCase()
    if (!vizitate.has(k)) { vizitate.add(k); fisiere.push(f) }
  }
  const umbla = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0))) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) { if (!exclus(p)) umbla(p) }
      else if (e.isFile()) adauga(p, false)
    }
  }
  for (const x of intrari) {
    const st = fs.statSync(x)
    if (st.isDirectory()) umbla(x)
    else adauga(x, true)
  }
  return fisiere
}

// Doar pentru fișierele NECITITE (scanuri / .doc): ce spune numele, ca lista „de citit manual” să se poată ordona.
// Nu e o clasificare: un scan „posibil PVLA” rămâne necitit până îl citește un om.
export function indiciuNume(nume) {
  const n = String(nume ?? '').toUpperCase()
  if (/P\.?\s?V\.?\s?L\.?\s?A|LUCRARI\s+ASCUNSE|LUCRĂRI\s+ASCUNSE|PROCESE\s+VERBALE/.test(n)) return 'posibil_pvla'
  if (/P\.?\s?V\.?\s?R\.?\s?C|P\.?\s?V\.?\s?V\b|PROB[AE]|AVIZ/.test(n)) return 'alt_tip'
  return 'necunoscut'
}

function tipSursa(cale) {
  const nume = path.basename(cale)
  if (/PROCESE\s+VERBALE\s+LA\s+SL/i.test(nume)) return 'la_sl'
  if (/\.pdf$/i.test(nume)) return 'pdf'
  if (/[\\/]TRONSON\s*\d+[\\/]PVLA\b/i.test(cale) || /^PVLA\s*-?\s*TRONSON/i.test(nume)) return 'compilat'
  return 'docx_lucru'
}

// PDF cu text → rânduri pe pagini (pdfjs-dist, deja dependență a proiectului). Rândurile se refac după poziția verticală.
async function citestePdf(octeti) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(octeti), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise
  const linii = [], pagini = [], faraText = []
  try {
    for (let nr = 1; nr <= doc.numPages; nr++) {
      const pag = await doc.getPage(nr)
      const tc = await pag.getTextContent()
      const iteme = tc.items.filter(it => typeof it.str === 'string' && it.str.length)
      const totalText = iteme.map(it => it.str).join('').replace(/\s+/g, '')
      if (totalText.length < PRAG_TEXT_PAGINA) { faraText.push(nr); continue }
      iteme.sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4])
      let rand = [], y = null
      const inchide = () => { if (rand.length) { linii.push(rand.sort((a, b) => a.transform[4] - b.transform[4]).map(it => it.str).join(' ').replace(/\s+/g, ' ').trim()); pagini.push(nr) } rand = [] }
      for (const it of iteme) {
        const yi = it.transform[5]
        if (y !== null && Math.abs(yi - y) > 2.5) inchide()
        rand.push(it); y = yi
      }
      inchide()
      pag.cleanup()
    }
    return { linii, pagini, faraText, total: doc.numPages }
  } finally { await doc.destroy() }
}

const sha = b => crypto.createHash('sha256').update(b).digest('hex')

export async function main(argv = process.argv.slice(2), { tacut = false } = {}) {
  const a = argumente(argv)
  if (iesireInterzisa(a.iesire)) throw new Error(`ieșirea nu poate fi pe NAS / Drive: ${a.iesire}`)
  const limite = a.tronsoane ? JSON.parse(fs.readFileSync(a.tronsoane, 'utf8')) : null
  const fisiere = colecteaza(a.surse, a.toate, a.fara)
  const surse = [], pv = []
  const dupaSha = new Map()
  for (const cale of fisiere) {
    const octeti = fs.readFileSync(cale)
    const h = sha(octeti)
    const ext = path.extname(cale).toLowerCase()
    if (dupaSha.has(h)) { dupaSha.get(h).cai_identice.push(cale); continue }   // același conținut în alt dosar: citit o dată
    const baza = { cale, nume: path.basename(cale), sha256: h, octeti: octeti.length, tip_sursa: tipSursa(cale), cai_identice: [] }
    let rez
    try {
      if (ext === '.doc') rez = { sursa: { ...baza, stare: 'necitit', motiv: 'format .doc vechi: de citit manual sau de salvat ca .docx', incertitudini: [] }, pv: [] }
      else if (ext === '.docx') {
        const d = await citesteDocx(octeti)
        rez = citesteSursa(d.paragrafe, { ...baza, subsol: d.subsol, limite_tronsoane: limite, suspecte: d.suspecte, stil_ascuns: d.stil_ascuns,
          nerecunoscute: d.nerecunoscute, semne_document: d.semne_document })
      } else {
        const p = await citestePdf(octeti)
        if (!p.linii.length) rez = { sursa: { ...baza, stare: 'necitit', motiv: 'scan fără strat de text: de citit manual', total_pagini: p.total, pagini_fara_text: p.faraText, incertitudini: [] }, pv: [] }
        else rez = citesteSursa(p.linii, { ...baza, limite_tronsoane: limite, continuare: true, pagini: p.pagini, pagini_fara_text: p.faraText, total_pagini: p.total })
      }
    } catch (e) {
      rez = { sursa: { ...baza, stare: 'necitit', motiv: `fișier necitibil: ${String(e?.message || e).slice(0, 120)}`, incertitudini: [] }, pv: [] }
    }
    const s = { ...baza, ...rez.sursa, cai_identice: baza.cai_identice }
    if (s.stare === 'necitit') s.indiciu_nume = indiciuNume(baza.nume)
    dupaSha.set(h, s)
    surse.push(s)
    for (const p of rez.pv) {
      const ancora = p.ancora.pagini ? `pag${p.ancora.pagini[0]}.r${p.ancora.paragraf}` : `p${p.ancora.paragraf}`
      pv.push({ id: `${h.slice(0, 12)}#${ancora}`, sursa_sha256: h, sursa_nume: baza.nume, tip_sursa: baza.tip_sursa, ...p, cheie_semantica: sha(textCheieSemantica(p)) })
    }
  }
  marcheazaDubluri(pv)
  const date = { versiune: VERSIUNE_CITITOR, limite_tronsoane: limite, surse, pv, rezumat: rezumat(surse, pv) }
  fs.mkdirSync(a.iesire, { recursive: true })
  const scrie = (nume, continut) => fs.writeFileSync(path.join(a.iesire, nume), continut, { encoding: 'utf8' })
  scrie('pvla_istoric.json', JSON.stringify(date, null, 1) + '\n')
  const tronsoane = [...new Set(pv.map(p => p.tronson?.cod ?? 'fara_tronson'))].sort()
  for (const t of tronsoane) {
    const sub = pv.filter(p => (p.tronson?.cod ?? 'fara_tronson') === t)
    const shaSub = new Set(sub.map(p => p.sursa_sha256))
    scrie(`pvla_istoric_${t}.json`, JSON.stringify({ versiune: VERSIUNE_CITITOR, tronson: t, surse: surse.filter(s => shaSub.has(s.sha256)), pv: sub }, null, 1) + '\n')
  }
  scrie('raport.md', raportMd(date))
  const r = date.rezumat
  if (!tacut) {
    console.log(`fișiere ${surse.length} (necitite ${r.surse_necitite}), PV ${pv.length}: sigur ${r.sigur}, de verificat ${r.de_verificat}, necitit ${r.necitit}`)
    console.log('ieșire:', path.resolve(a.iesire))
  }
  return date
}

function rezumat(surse, pv) {
  const n = numaratori(pv)
  const tot = k => pv.filter(p => p.stare === k).length
  return {
    surse: surse.length, surse_necitite: surse.filter(s => s.stare === 'necitit').length, surse_fara_pvla: surse.filter(s => s.stare === 'fara_pvla').length,
    pv: pv.length, sigur: tot('sigur'), de_verificat: tot('de_verificat'), necitit: tot('necitit'),
    dubluri_identice: pv.filter(p => p.dublura_identica_a).length, grupuri_variante: new Set(pv.filter(p => p.grup_varianta).map(p => p.grup_varianta)).size,
    pe_tronson: n.peTronson, motive: n.motive,
  }
}

const eDirect = (() => { try { return path.resolve(process.argv[1] || '') === path.resolve(fileURLToPath(import.meta.url)) } catch { return false } })()
if (eDirect) main().catch(e => { console.error('EROARE:', e?.message || e); process.exit(1) })
