// J0: cititor LOCAL, fără BD/AI. Nicio formulă Excel nu se execută.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import XLSX from 'xlsx-js-style'
import { parseNumar } from '../../../src/izoDocumenteLogica.js'
import { propuneri, tabelCsv, tabelMd } from './propuneri.mjs'

export const VERSIUNE = 'jurnal-j0-1'
const FOAIE = 'Baza Date'
const ANTET = 20, PRIMUL_RAND = 23, PRIMA_ZI = 19 // indici zero-based
const UM = new Set(['M', 'M.', 'ML', 'ML.', 'HM.', 'KM.', 'MP.', 'M.P.', 'MC.', 'M.C.', 'M.STER', '100 MC.', '100 MP.', 'BUC.', 'BUC', 'KG', 'KG.', 'T', 'T.', 'TO', 'TONE', 'TONA', 'HA', 'ORE', 'ORA', 'SET', 'SET.'])
const text = c => c?.f == null && typeof c?.v === 'string' ? c.v.trim() : ''
const identificator = c => text(c) || (c?.f == null && c?.t === 'n' && Number.isSafeInteger(c.v) && c.v >= 0 ? String(c.v) : '')
const plin = c => !!c && (c.f != null || c.t === 'e' || (c.v != null && c.v !== ''))
const adresa = (r, c) => XLSX.utils.encode_cell({ r, c })
const acopera = (m, r, c) => r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c
// Formatul numeric al celulei (z; numai fără z, textul afișat w): procentul și moneda nu sunt cantități fizice.
function formatNefizic(c) {
  const f = typeof c?.z === 'string' ? c.z : c?.w
  if (typeof f !== 'string') return null
  if (f.includes('%')) return 'format_procent'
  // [$-418] = doar cod de limbă; [$€-...] / "lei" / RON = monedă.
  if (/[$€£¥]|lei|\bron\b|eur|usd/i.test(f.replace(/\[\$-[^\]]*\]/g, ''))) return 'format_moneda'
  return null
}

// Textul numeric ambiguu NU trece prin helper ca și când convenția ar fi cunoscută.
export function cantitate(c) {
  if (c?.f != null) return { motiv: 'formula_necalculata_local' }
  if (c?.t === 'e') return { motiv: 'eroare_excel' }
  if (c?.t === 'n' && Number.isFinite(c.v)) { const f = formatNefizic(c); return f ? { motiv: f } : { valoare: c.v } }
  if (typeof c?.v !== 'string') return { motiv: 'tip_cantitate_necunoscut' }
  const s = c.v.trim()
  if (!/^-?\d+(?:[.,]\d+)?$/.test(s)) return { motiv: 'text_cantitate_invalid' }
  if (/^-?\d{1,3}[.,]\d{3}$/.test(s)) return { motiv: 'separator_ambiguu' }
  const n = parseNumar(s)
  return Number.isFinite(n) ? { valoare: n } : { motiv: 'cantitate_nefinita' }
}

function zi(c, date1904) {
  if (c?.t !== 'n' || !Number.isInteger(c.v) || c.v < 1 || (!date1904 && c.v === 60)) return null
  const d = XLSX.SSF.parse_date_code(c.v, { date1904 })
  if (!d || d.y < 2000 || d.y > 2100) return null
  return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`
}

export function citesteWorkbook(wb, fisier = 'sintetic.xlsx') {
  const ws = wb.Sheets?.[FOAIE]
  if (!ws?.['!ref']) throw new Error('Lipsește foaia Baza Date sau dimensiunea ei')
  const range = XLSX.utils.decode_range(ws['!ref'])
  if (range.e.r < PRIMUL_RAND || range.e.c < PRIMA_ZI || range.e.r > 99999 || range.e.c > 16383) throw new Error('Dimensiune în afara profilului J0')
  for (const [addr, cell] of Object.entries(ws)) {
    if (addr.startsWith('!') || !plin(cell)) continue
    const p = XLSX.utils.decode_cell(addr)
    if (p.r > range.e.r || p.c > range.e.c || p.r < range.s.r || p.c < range.s.c) throw new Error('Celulă în afara dimensiunii declarate; fișier trunchiat')
  }
  const get = (r, c) => ws[adresa(r, c)]
  if (text(get(21, 1)) !== 'CAPITOL DE LUCRĂRI' || text(get(21, 3)) !== 'U.M.' || text(get(21, 4)) !== 'CANT.') throw new Error('Antet F3 nerecunoscut; necesită profil revizuit')
  const sursa = (r, c) => ({ fisier, foaie: FOAIE, rand: r + 1, coloana: XLSX.utils.encode_col(c), celula: adresa(r, c) })
  const inregistrari = [], de_verificat = [], ignorate = [], articole = [], avertismente = []
  const motivCount = {}, zile = new Set(), coduri = new Set(), obiecte = new Set(), stadii = new Set()
  const zileCol = new Map(), seriale = new Map()
  let total = 0, goale = 0, formuleAntet = 0
  const incert = (r, c, motiv) => de_verificat.push({ stare: 'de verificat', motiv, sursa: sursa(r, c) })
  for (let c = PRIMA_ZI; c <= range.e.c; c++) {
    const cell = get(ANTET, c), data = zi(cell, !!wb.Workbook?.WBProps?.date1904)
    if (!data) { incert(ANTET, c, 'antet_zi_invalid'); continue }
    if (cell.f != null) formuleAntet++
    if (!seriale.has(cell.v)) seriale.set(cell.v, [])
    seriale.get(cell.v).push(c)
    zileCol.set(c, data)
  }
  for (const cols of seriale.values()) if (cols.length > 1) for (const c of cols) { zileCol.delete(c); incert(ANTET, c, 'zi_duplicata') }
  const fuziuni = ws['!merges'] || []
  for (const m of fuziuni) if (m.s.r <= ANTET && m.e.r >= ANTET && m.e.c >= PRIMA_ZI) {
    for (let c = Math.max(PRIMA_ZI, m.s.c); c <= m.e.c; c++) { zileCol.delete(c); incert(ANTET, c, 'antet_zi_fuzionat') }
  }
  for (let c = PRIMA_ZI + 1; c <= range.e.c; c++) {
    const a = get(ANTET, c - 1), b = get(ANTET, c)
    if (zileCol.has(c) && zileCol.has(c - 1) && b.v !== a.v + 1) { avertismente.push({ motiv: 'calendar_necontinuu', sursa: sursa(ANTET, c) }) }
  }
  if (formuleAntet) avertismente.push({ motiv: 'date_din_cache_excel_neactualizat_local', numar: formuleAntet })
  // Nu propagăm obiectul/stadiul peste un antet deteriorat.
  let tronson = null, stadiu = null, contextIncert = false
  for (let r = PRIMUL_RAND; r <= range.e.r; r++) {
    const b = identificator(get(r, 1)), denumire = text(get(r, 2)), unitate = text(get(r, 3))
    let tip = 'necunoscut'
    // O valoare ascunsă sub o fuziune (nu în colțul stânga-sus) în B/C/D nu e metadata sigură.
    const ascunse = [1, 2, 3].filter(c => plin(get(r, c)) && fuziuni.some(m => acopera(m, r, c) && (r !== m.s.r || c !== m.s.c)))
    if (ascunse.length) {
      tip = 'metadata_in_fuziune'
      for (const c of ascunse) incert(r, c, 'metadata_in_fuziune')
      if (b === 'Obiect nr.' || b === 'STADIUL FIZIC :') { contextIncert = true; tronson = null; stadiu = null }
    } else if (b === 'Obiect nr.') {
      tronson = identificator(get(r, 2)) || null; stadiu = null; contextIncert = !tronson; tip = 'antet_obiect'
      if (tronson) obiecte.add(tronson); else incert(r, 2, 'obiect_lipsa')
    } else if (b === 'STADIUL FIZIC :') {
      stadiu = denumire || null; tip = 'antet_stadiu'
      if (stadiu) stadii.add(`${tronson}\u0000${stadiu}`); else incert(r, 2, 'stadiu_lipsa')
    } else if (b || denumire || unitate) {
      if (b && denumire && unitate && /^[A-Za-z0-9][A-Za-z0-9._/-]*(?:[ \t]*\[[ \t]*\d+[ \t]*\])?$/.test(b)) {
        tip = 'articol'
        const a = { articol: b, denumire, unitate, tronson, stadiu, sursa: sursa(r, 1) }
        articole.push(a); coduri.add(b)
        if (!UM.has(unitate)) incert(r, 3, 'unitate_necunoscuta')
        if (!tronson || !stadiu || contextIncert) incert(r, 1, 'context_articol_necunoscut')
      } else if (!b && denumire && !unitate && get(r, 1)?.f == null) {
        // Profilul F3 are explicații pe rând separat (numai C); nu sunt antete de grup.
        tip = 'nota_articol'
        incert(r, 2, 'nota_articol_neimportata')
      } else {
        contextIncert = true; tronson = null; stadiu = null
        incert(r, 1, 'rand_nerecunoscut_context_resetat')
      }
    }
    for (let c = PRIMA_ZI; c <= range.e.c; c++) {
      total++
      const cell = get(r, c)
      if (!plin(cell)) { goale++; continue }
      if (fuziuni.some(m => acopera(m, r, c))) { incert(r, c, 'cantitate_in_celula_fuzionata'); continue }
      const ignore = motiv => { ignorate.push({ motiv, sursa: sursa(r, c) }); motivCount[motiv] = (motivCount[motiv] || 0) + 1 }
      // Numai golul și zero numeric sunt omise fără intervenție. Pe antete, chiar și totalurile trebuie explicate.
      if (tip === 'metadata_in_fuziune') { incert(r, c, tip); continue }
      if (tip === 'antet_obiect' || tip === 'antet_stadiu') { ignore(tip); continue }
      if (tip !== 'articol') { incert(r, c, 'cantitate_pe_rand_nerecunoscut'); continue }
      const n = cantitate(cell)
      if (n.motiv) { incert(r, c, n.motiv); continue }
      if (!zileCol.has(c)) { incert(r, c, 'coloana_fara_zi_sigura'); continue }
      if (!tronson || !stadiu || contextIncert || !UM.has(unitate)) { incert(r, c, 'context_sau_unitate_necunoscuta'); continue }
      if (n.valoare === 0) { ignore('zero_explicit'); continue }
      // Corecțiile negative se păstrează cu semn; nu le transformăm în zero.
      zile.add(zileCol.get(c))
      inregistrari.push({ zi: zileCol.get(c), tronson, stadiu, articol: b, denumire, unitate, cantitate: n.valoare,
        km_de_la: null, km_pana_la: null, zi_confirmata: false, stare: 'neconfirmata', sursa: sursa(r, c),
        sursa_antet: sursa(ANTET, c), sursa_articol: sursa(r, 1), formula: null })
    }
  }
  if (!articole.length) avertismente.push({ motiv: 'niciun_articol_identificat' })
  if (!inregistrari.length) avertismente.push({ motiv: 'nicio_cantitate_identificata' })
  const incerteMatrice = de_verificat.filter(x => x.sursa.rand >= PRIMUL_RAND + 1 && XLSX.utils.decode_col(x.sursa.coloana) >= PRIMA_ZI).length
  return { versiune: VERSIUNE, domeniu: 'Baza Date: articole F3 și coloane zilnice; fără observațiile din celelalte foi',
    foi_neimportate: (wb.SheetNames || []).filter(n => n !== FOAIE), complet: !de_verificat.length && !avertismente.length,
    numaratori: { randuri_foaie: range.e.r + 1, coloane_foaie: range.e.c + 1, coloane_zile: range.e.c - PRIMA_ZI + 1,
      zile_cu_cantitati: zile.size, prima_zi: [...zile].sort()[0] ?? null, ultima_zi: [...zile].sort().at(-1) ?? null,
      articole_randuri: articole.length, articole_coduri_distincte: coduri.size, tronsoane_obiecte: obiecte.size, stadii: stadii.size,
      celule_matrice: total, celule_goale: goale, inregistrari: inregistrari.length, celule_ignorate: ignorate.length,
      celule_de_verificat: incerteMatrice, probleme: de_verificat.length, ignorate_pe_motiv: motivCount,
      reconciliere: total === goale + inregistrari.length + ignorate.length + incerteMatrice },
    avertismente, de_verificat, ignorate, articole, inregistrari }
}

export function citesteFisier(fisier) {
  const bytes = fs.readFileSync(fisier)
  const wb = XLSX.read(bytes, { type: 'buffer', cellFormula: true, cellDates: false, sheetStubs: true, cellNF: true })
  return { ...citesteWorkbook(wb, path.resolve(fisier)), sha256: crypto.createHash('sha256').update(bytes).digest('hex') }
}

// Ieșirea cu date reale este interzisă în repo și pe volume de rețea uzuale.
export function verificaIesire(dir, repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')) {
  if (!dir || /^(?:[\\/]{2}|[A-BD-Z]:)/i.test(dir)) throw new Error('Ieșirea trebuie să fie locală (pe Windows: C:), în afara repo-ului')
  const target = path.resolve(dir)
  let ancestor = target
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor)
  const real = path.resolve(fs.realpathSync(ancestor), path.relative(ancestor, target))
  const root = fs.realpathSync(repo), rel = path.relative(root, real)
  if (!rel || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel)) || /^(?:[\\/]{2}|[A-BD-Z]:)/i.test(real)) throw new Error('Ieșirea în repo sau pe NAS este interzisă')
  return real
}

export function raportMd(r) {
  return `# Jurnal J0 — citire locală\n\nFără km, zi neconfirmată, fără validare și fără import în ERP.\n\nComplet: ${r.complet}. Rezultatele din formule nu sunt recalculate.\n\n\`\`\`json\n${JSON.stringify(r.numaratori, null, 2)}\n\`\`\`\n\nProblemele cu coordonate sunt în jurnal.json (de_verificat); celulele omise în ignorate, golurile sunt numărate agregat.\n\nAvertismente: ${JSON.stringify(r.avertismente)}\n`
}

export function main(argv) {
  const [fisier, ...args] = argv
  const verifica = args.length === 1 && args[0] === '--verifica'
  if (!fisier || (!verifica && !(args.length === 2 && args[0] === '--iesire'))) throw new Error('Utilizare: citeste.mjs fisier.xlsx --verifica | --iesire director_local_extern')
  const dir = verifica ? null : verificaIesire(args[1])
  const rezultat = citesteFisier(fisier)
  const tabel = propuneri(rezultat.articole)
  const numaratori = { ...rezultat.numaratori, propuneri: tabel.length, propuneri_cu_faza: tabel.filter(x => x.faza).length }
  if (dir) {
    fs.mkdirSync(dir, { recursive: true })
    // Nu suprascriem o execuție precedentă; o revizie se scrie într-un director nou.
    for (const name of ['jurnal.json', 'raport.md', 'propuneri.csv', 'propuneri.md']) if (fs.existsSync(path.join(dir, name))) throw new Error('Ieșirea există deja; alege un director nou')
    fs.writeFileSync(path.join(dir, 'jurnal.json'), JSON.stringify(rezultat, null, 2), { flag: 'wx' })
    fs.writeFileSync(path.join(dir, 'raport.md'), raportMd(rezultat), { flag: 'wx' })
    fs.writeFileSync(path.join(dir, 'propuneri.csv'), tabelCsv(tabel), { flag: 'wx' })
    fs.writeFileSync(path.join(dir, 'propuneri.md'), tabelMd(tabel), { flag: 'wx' })
  }
  console.log(JSON.stringify({ complet: rezultat.complet, numaratori, motive_de_verificat: [...new Set(rezultat.de_verificat.map(x => x.motiv))], avertismente: rezultat.avertismente.map(x => ({ motiv: x.motiv, numar: x.numar })) }, null, 2))
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)) } catch (e) { console.error(`Citire J0 refuzată: ${e.code || e.message}`); process.exitCode = 1 }
}
