import fs from 'node:fs'

export const MARCAJ = 'PROPUNERE - de confirmat de birou si CTC'
const norm = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim()

// Catalogul se CITEȘTE din S4; regulile de mai jos sunt doar propuneri pe articole.
export function catalogS4(md = fs.readFileSync(new URL('../../../docs/ctc/S4_PVLA.md', import.meta.url), 'utf8')) {
  const coduri = new Set()
  for (const line of md.split(/\r?\n/)) {
    const m = /^\|[ \t]*\d+[ \t]*\|[ \t]*`([A-Z_]+)`[ \t]*\|/.exec(line)
    if (m) coduri.add(m[1])
  }
  if (!coduri.size) throw new Error('Catalog S4 nerecunoscut')
  return coduri
}

export function propuneri(articole, catalog = catalogS4()) {
  return articole.map(a => {
    const cod = norm(a.articol), s = norm(a.stadiu)
    const sub = /^\d+(?:\.\d+)*(?:\/\d+)?[ \t]+SUBTRAVERSARE[ \t]+.+$/.test(s)
    const fir = /^\d+(?:\.\d+)*(?:\/\d+)?[ \t]+FIRUL CONDUCTEI$/.test(s)
    const loc = sub ? 'subtraversare' : fir ? 'km de la-la' : 'de verificat'
    let faza = '', activitate = 'de verificat', loc_cerut = loc, obiect = 'de verificat'
    let motiv = 'Articol fără regulă sigură; biroul stabilește activitatea, faza și locul.'
    const propune = (act, f, l = loc, o = 'conducta') => {
      activitate = act; faza = f; loc_cerut = l; obiect = o
      motiv = 'Asociere propusă după cod și stadiu; cantitatea nu dovedește locul sau execuția fazei. Fără emitere PV.'
    }
    if (/^TRA\d+[A-Z0-9]*$/.test(cod)) propune('Transport materiale', '', 'nimic', '')
    else if (/^\d+(?:\.\d+)*(?:\/\d+)?[ \t]+PREGATIRE CULOAR DE LUCRU$/.test(s) && cod === 'TSC19B1') propune('Pregătire culoar', 'CULOAR', 'km de la-la')
    else if (/^\d+(?:\.\d+)*(?:\/\d+)?[ \t]+REFACERI AMPLASAMENTE$/.test(s) && ['TSD03A1', 'TSE04B1', 'IFF09B1', 'IFF10A1', 'IFF12A1', 'IFF13A1-1', 'IFH14A1-1', 'TSH13A1', 'TSH12B1'].includes(cod)) propune('Refacere amplasament', 'REDARE_TEREN', 'km de la-la')
    else if (fir || sub) {
      if (['TSC04A1', 'TSC04B1'].includes(cod)) propune('Săpătură șanț', 'SANT')
      else if (['TSD02B1', 'TSD06A1'].includes(cod)) propune('Astupare și compactare', 'ASTUPARE')
      else if (['GA04J1', 'GA04J2', 'GA04J3'].includes(cod)) propune('Lansare / montaj conductă', sub ? 'SUBTR_MONTAJ' : 'LANSARE')
      else if (cod === 'GA09C1' && sub) propune('Montaj tub de protecție', 'SUBTR_MONTAJ_TUB', 'subtraversare', 'tub_protectie')
      else if (cod === 'GD05F1' && fir) propune('Montare curbe', 'MONTAJ_CURBA')
      else if (cod === 'IZMTT' && fir) propune('Izolare suduri conductă', 'IZOLARE_SUDURI', 'sudura')
      else if (cod === 'IZMTT' && sub) {
        activitate = 'Izolare suduri'; loc_cerut = 'sudura'
        motiv = 'De verificat: articolul nu identifică sigur sudurile conductei față de cele ale tubului. Nu se atribuie obiect sau fază.'
      } else if (cod === 'M1L05I1') {
        activitate = 'Control nedistructiv suduri'; loc_cerut = 'sudura'; obiect = 'de verificat'
        motiv = 'Controlul sudurilor este în afara S4 (§1.2); nu se substituie curățării sau izolării. Obiect de confirmat.'
      } else if (cod === 'GG01VC1') {
        activitate = 'Verificare izolație'; motiv = 'PVV aparține S5, nu unei faze S4 (§1.2). Loc și obiect de confirmat.'
      }
    }
    if (faza && !catalog.has(faza)) throw new Error(`Faza propusă lipsește din S4: ${faza}`)
    return { marcaj: MARCAJ, rand: a.sursa.rand, tronson: a.tronson ?? '', stadiu: a.stadiu ?? '', articol: a.articol,
      denumire: a.denumire, unitate: a.unitate, activitate, faza, loc_cerut, obiect,
      stare: faza || loc_cerut === 'nimic' ? 'propus' : 'de verificat', motiv,
      sursa_catalog: 'docs/ctc/S4_PVLA.md §1.2; referință migrare 20270131a (fără citire BD)',
      sursa_rand: `${a.sursa.foaie}!${a.sursa.celula}` }
  })
}
const chei = ['marcaj', 'rand', 'tronson', 'stadiu', 'articol', 'denumire', 'unitate', 'activitate', 'faza', 'loc_cerut', 'obiect', 'stare', 'motiv', 'sursa_catalog', 'sursa_rand']
const csv = v => {
  let s = String(v ?? '')
  if (/^[=+@\-\t\r\n]/.test(s)) s = `'${s}` // text extern, niciodată formulă în Excel
  return `"${s.replace(/"/g, '""')}"`
}
export const tabelCsv = rows => '\uFEFF' + [chei.map(csv).join(','), ...rows.map(r => chei.map(k => csv(r[k])).join(','))].join('\r\n') + '\r\n'
const md = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\|/g, '&#124;').replace(/`/g, '&#96;').replace(/[\r\n]/g, ' ')
export const tabelMd = rows => `# ${MARCAJ}\n\nNu este configurație ERP. Fără km inventat; fără validare automată. Articolele aceleiași activități nu se adună între UM diferite și nu se transformă în PV-uri separate automat. Necunoscut nu înseamnă fără PV. Lanțul și obiectul sunt de confirmat după S4/S6; tipul subtraversării nu se deduce din codul articolului.\n\n| ${chei.join(' | ')} |\n| ${chei.map(() => '---').join(' | ')} |\n${rows.map(r => `| ${chei.map(k => md(r[k])).join(' | ')} |`).join('\n')}\n`
