// Teste pentru foaia Excel de import în MS Project (excelMSProject.js).
// Valorile așteptate (date, ID-uri, predecesori, marje) sunt calculate de mână pe calendarul din martie 2027 (fără sărbători),
// nu luate din codul testat. Datele sunt sintetice (SubX, SubY); Jilava = fixtura publică din docs/ofertare/grafic_automat_test_jilava.
import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx-js-style'
import { calculeazaGrafic, genereazaMSPDI, foaieMSProject, areCalculMotor, serialExcel, carteMSProject } from './index.js'
import { citesteGraficY } from '../../scripts/grafic/fixtura_jilava.mjs'

const act = (cod, d, extra = {}) => ({ cod, durata_zile_lucratoare: d, categorie: 'executie', ...extra })
const L = (de, la, tip = 'FS', lag_zile = 0) => ({ de, la, tip, lag_zile })
// Date → „AAAA-LL-ZZ HH:MM” în ora locală (ce vede Excel)
const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

// Parserul coloanei Predecessors, scris aici independent de exportator: „3”, „3SS”, „3FF+2d”, „5SF-1d”.
const RE_PRED = /^(\d+)(?:(FS|SS|FF|SF)(?:([+-])(\d+)d)?)?$/
function parsezPredecesori(text, sep) {
  if (text === '') return []
  return text.split(sep).map(t => {
    const m = RE_PRED.exec(t)
    if (!m) throw new Error(`predecesor neînțeles: ${JSON.stringify(t)}`)
    return { id: Number(m[1]), tip: m[2] || 'FS', lag: m[4] ? (m[3] === '-' ? -1 : 1) * Number(m[4]) : 0 }
  })
}

// Grafic mic: rezumat R1 (A, B, C), apoi D, E, jalonul J; toate cele 4 tipuri de legătură, decalaje + și −.
// Start luni 01.03.2027: ziua 0 = 01.03, 1 = 02.03, 2 = 03.03, 3 = 04.03, 4 = 05.03 (vineri), 5 = 08.03 (luni), 6 = 09.03.
function graficMic() {
  return calculeazaGrafic({
    mod: 'schita', data_start: '2027-03-01',
    activitati: [
      { cod: 'R1', rezumat: true, denumire: 'Etapa 1' },
      act('A', 3, { parinte: 'R1', denumire: 'Săpătură', executant: 'Gazpet' }),
      act('B', 2, { parinte: 'R1', denumire: 'Pozare', executant: 'SubX' }),
      act('C', 4, { parinte: 'R1', denumire: 'Sudură', executant: 'Gazpet' }),
      act('D', 2, { denumire: 'Probe', executant: 'SubX' }),
      act('E', 1, { denumire: 'Recepție parțială', executant: 'SubY' }),
      { cod: 'J', jalon: true, durata_zile_lucratoare: 0, categorie: 'jalon', denumire: 'Final' },
    ],
    legaturi: [L('A', 'B', 'SS', 1), L('A', 'C', 'FF', 2), L('C', 'D', 'SF', 3), L('D', 'E', 'FS', 2), L('C', 'J'), L('E', 'J', 'FS', -1)],
  })
}

describe('foaia Excel MS Project — grafic mic calculat de mână', () => {
  const r = graficMic()
  const { randuri, avertismente } = foaieMSProject(r.pozitii)
  const [antet, ...linii] = randuri

  it('antetul în engleză, cu câmpurile MS Project, și un rând pe fiecare poziție', () => {
    expect(r.calculat).toBe(true)
    expect(antet).toEqual(['ID', 'Name', 'Duration', 'Start', 'Finish', 'Predecessors', 'Resource Names', 'Outline Level', 'WBS', 'Milestone', 'Critical', 'Total Slack', 'Executant', 'Subcontractant'])
    expect(linii.length).toBe(7)
    expect(avertismente).toEqual([])
  })

  it('rândurile: ID, durată, date (Date reale, 08:00 / 17:00), predecesori, resurse, nivel, jalon, critic, marjă, subcontractant', () => {
    const vazut = linii.map(l => [l[0], l[1], l[2], fmt(l[3]), fmt(l[4]), l[5], l[6], l[7], l[8], l[9], l[10], l[11], l[12], l[13]])
    expect(vazut).toEqual([
      [1, 'Etapa 1', '5d', '2027-03-01 08:00', '2027-03-05 17:00', '', '', 1, 'R1', 'No', 'Yes', '0d', '', ''],
      [2, 'Săpătură', '3d', '2027-03-01 08:00', '2027-03-03 17:00', '', 'Gazpet', 2, 'A', 'No', 'Yes', '0d', 'Gazpet', ''],
      [3, 'Pozare', '2d', '2027-03-02 08:00', '2027-03-03 17:00', '2SS+1d', 'SubX', 2, 'B', 'No', 'No', '4d', 'SubX', 'SubX'],
      [4, 'Sudură', '4d', '2027-03-02 08:00', '2027-03-05 17:00', '2FF+2d', 'Gazpet', 2, 'C', 'No', 'Yes', '0d', 'Gazpet', ''],
      [5, 'Probe', '2d', '2027-03-03 08:00', '2027-03-04 17:00', '4SF+3d', 'SubX', 1, 'D', 'No', 'Yes', '0d', 'SubX', 'SubX'],
      [6, 'Recepție parțială', '1d', '2027-03-09 08:00', '2027-03-09 17:00', '5FS+2d', 'SubY', 1, 'E', 'No', 'Yes', '0d', 'SubY', 'SubY'],
      [7, 'Final', '0d', '2027-03-08 17:00', '2027-03-08 17:00', '4;6FS-1d', '', 1, 'J', 'Yes', 'No', '1d', '', ''],
    ])
    for (const l of linii) { expect(l[3]).toBeInstanceOf(Date); expect(l[4]).toBeInstanceOf(Date) }
  })

  it('ID-urile și ordinea coincid cu UID-urile din exportul .xml (MSPDI) pe același rezultat', () => {
    const xml = genereazaMSPDI(r)
    const dinXml = [...xml.matchAll(/<Task><UID>(\d+)<\/UID>.*?<WBS>([^<]*)<\/WBS>/g)].map(m => [Number(m[1]), m[2]])
    expect(linii.map(l => [l[0], l[8]])).toEqual(dinXml)
  })

  it('separatorul „,” (MS Project în engleză) și un executant propriu cu alt nume', () => {
    const { randuri: rv } = foaieMSProject(r.pozitii, { separator: ',', propriu: 'SubX' })
    expect(rv[7][5]).toBe('4,6FS-1d')
    expect(rv[3].slice(12)).toEqual(['SubX', ''])
    expect(rv[2].slice(12)).toEqual(['Gazpet', 'Gazpet'])
    expect(() => foaieMSProject(r.pozitii, { separator: '|' })).toThrow(/separator/)
  })

  it('a doua foaie: pașii de import, fără Start/Finish la mapare, calendarul și separatorul', () => {
    const { instructiuni } = foaieMSProject(r.pozitii)
    const t = instructiuni.map(x => x[0]).join('\n')
    expect(t).toMatch(/Import Wizard/)
    expect(t).toMatch(/Start \/ Finish NU le importa/)
    expect(t).toMatch(/Start date = 01\.03\.2027/)
    expect(t).toMatch(/sărbătorile legale/)
    expect(t).toMatch(/„;”/)
    expect(t).not.toMatch(/Atenționări/)
  })
})

describe('foaia Excel MS Project — nimic nu dispare tăcut', () => {
  const r = graficMic()
  const cu = (cod, schimbare) => r.pozitii.map(p => (p.cod === cod ? { ...p, ...schimbare } : p))

  it('predecesor necunoscut → avertisment, legătura scoasă doar ea', () => {
    const poz = cu('J', { predecesori: [{ de: 'C', tip: 'FS', lag: 0 }, { de: 'Z9', tip: 'FS', lag: 0 }] })
    const { randuri, avertismente, instructiuni } = foaieMSProject(poz)
    expect(randuri[7][5]).toBe('4')
    expect(avertismente).toEqual(['J: predecesorul „Z9” nu e în grafic — legătura lipsește din export'])
    expect(instructiuni.map(x => x[0]).join('\n')).toMatch(/Atenționări la export\n {3}• J: predecesorul „Z9”/)
  })

  it('tip de legătură necunoscut / decalaj invalid / legătură pe rezumat → avertismente', () => {
    const poz = cu('E', { predecesori: [{ de: 'D', tip: 'XX', lag: 0 }, { de: 'D', tip: 'FS', lag: 'abc' }] })
      .map(p => (p.cod === 'R1' ? { ...p, predecesori: [{ de: 'A', tip: 'FS', lag: 0 }] } : p))
    const { randuri, avertismente } = foaieMSProject(poz)
    expect(randuri[6][5]).toBe('')
    expect(randuri[1][5]).toBe('')
    expect(avertismente.length).toBe(3)
  })

  it('părinte lipsă → rândul la final, cu avertisment; caractere interzise în resursă → înlocuite în Resource Names, nu în Executant', () => {
    const poz = cu('D', { parinte: 'NU_EXISTA', executant: 'Firma [Sud], SRL' })
    const { randuri, avertismente } = foaieMSProject(poz)
    expect(randuri.length).toBe(8)
    expect(randuri[7][8]).toBe('D')
    expect(randuri[7][6]).toBe('Firma (Sud) - SRL')
    expect(randuri[7][12]).toBe('Firma [Sud], SRL')
    expect(avertismente.length).toBe(2)
  })

  it('activitate limitată la data de start → avertisment cu „Start No Earlier Than”', () => {
    const { avertismente } = foaieMSProject(cu('D', { limitat_la_start: true }))
    expect(avertismente).toEqual([expect.stringMatching(/^Încep la data de start doar prin constrângere.*: D — .*Start No Earlier Than/)])
  })
})

describe('forma versiunii salvate și data Excel', () => {
  it('areCalculMotor: pozițiile motorului da; ieșirea brută a generatorului / gol / null nu', () => {
    expect(areCalculMotor(graficMic().pozitii)).toBe(true)
    expect(areCalculMotor([{ cod: 'A', durata_zile_lucratoare: 3 }])).toBe(false)
    expect(areCalculMotor([])).toBe(false)
    expect(areCalculMotor(null)).toBe(false)
    expect(areCalculMotor([{ cod: 'A', durata: 3, start: '2027-03-01', final: '03.03.2027' }])).toBe(false)
  })
  it('serialExcel: 01.03.2027 08:00 = 46447 + 8/24 (numărat de mână de la 01.01.2025 = 45658)', () => {
    expect(serialExcel(new Date(2027, 2, 1, 8, 0))).toBeCloseTo(46447 + 8 / 24, 10)
    expect(serialExcel(new Date(2027, 2, 8, 17, 0))).toBeCloseTo(46454 + 17 / 24, 10)
  })
})

describe('cartea .xlsx (xlsx-js-style), scrisă și recitită', () => {
  it('două foi; Start / Finish = numere de serie cu format dată + oră; antetul și textul rămân text', () => {
    const f = foaieMSProject(graficMic().pozitii)
    const buf = XLSX.write(carteMSProject(XLSX, f), { type: 'buffer', bookType: 'xlsx' })
    const c = XLSX.read(buf, { type: 'buffer', cellNF: true })
    expect(c.SheetNames).toEqual(['Grafic', 'Instrucțiuni'])
    const g = c.Sheets.Grafic
    expect(g.A1.v).toBe('ID'); expect(g.N1.v).toBe('Subcontractant')
    expect(g.D2).toMatchObject({ t: 'n', z: 'dd.mm.yyyy hh:mm' })
    expect(g.D2.v).toBeCloseTo(46447 + 8 / 24, 8)          // 01.03.2027 08:00
    expect(g.E8.v).toBeCloseTo(46454 + 17 / 24, 8)         // jalonul J: 08.03.2027 17:00
    expect(g.F8).toMatchObject({ t: 's', v: '4;6FS-1d' })
    expect(g.C4).toMatchObject({ t: 's', v: '2d' })
    expect(g['!ref']).toBe('A1:N8')
    expect(c.Sheets['Instrucțiuni'].A1.v).toMatch(/Import în MS Project/)
  })
})

describe('graficul Y (Jilava) — 198 de poziții', () => {
  const y = citesteGraficY()
  const r = calculeazaGrafic({ mod: 'schita', data_start: '2026-11-02', termen: { tip: 'luni', valoare: 3 }, activitati: y.activitati, legaturi: y.legaturi })
  const { randuri, avertismente } = foaieMSProject(r.pozitii)

  it('198 de rânduri + antet, ID-urile = UID-urile din .xml; singurele atenționări = executantul cu „;” în nume (4.6.1, 5.6.1)', () => {
    expect(r.calculat).toBe(true)
    expect(randuri.length).toBe(199)
    expect(avertismente.map(a => a.split(':')[0])).toEqual(['4.6.1', '5.6.1'])
    expect(avertismente[0]).toMatch(/caractere nepermise în numele resursei/)
    const dinXml = [...genereazaMSPDI(r).matchAll(/<Task><UID>(\d+)<\/UID>.*?<WBS>([^<]*)<\/WBS>/g)].map(m => [Number(m[1]), m[2]])
    expect(randuri.slice(1).map(l => [l[0], l[8]])).toEqual(dinXml)
  })

  it('predecesorii exportați refac exact legăturile (parsate înapoi, cu ambele separatoare)', () => {
    for (const sep of [';', ',']) {
      const linii = foaieMSProject(r.pozitii, { separator: sep }).randuri.slice(1)
      const wbs = new Map(linii.map(l => [l[0], l[8]]))
      const inapoi = linii.map(l => [l[8], parsezPredecesori(l[5], sep).map(q => ({ de: wbs.get(q.id), tip: q.tip, lag: q.lag }))])
      const asteptat = r.pozitii.map(p => [p.cod, p.predecesori.map(q => ({ de: q.de, tip: q.tip, lag: q.lag }))])
      expect(new Map(inapoi)).toEqual(new Map(asteptat))
      // legăturile Y chiar folosesc mai multe tipuri și decalaje (testul nu trece pe un grafic doar FS)
      expect(new Set(asteptat.flatMap(([, q]) => q.map(x => x.tip))).size).toBeGreaterThan(1)
    }
  })
})
