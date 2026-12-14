// Teste pentru foaia Excel de import în MS Project (excelMSProject.js).
// Valorile așteptate (date, ID-uri, predecesori, marje) sunt calculate de mână pe calendarul din martie 2027 (fără sărbători),
// nu luate din codul testat. Datele sunt sintetice (SubX, SubY); Jilava = fixtura publică din docs/ofertare/grafic_automat_test_jilava.
import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx-js-style'
import { calculeazaGrafic, genereazaMSPDI, foaieMSProject, areCalculMotor, serialExcel, carteMSProject, rezultatPentruMSPDI } from './index.js'
import { verificaVersiune } from './excelMSProject.js'
import { citesteGraficY } from '../../scripts/grafic/fixtura_jilava.mjs'

const act = (cod, d, extra = {}) => ({ cod, durata_zile_lucratoare: d, categorie: 'executie', ...extra })
const L = (de, la, tip = 'FS', lag_zile = 0) => ({ de, la, tip, lag_zile })
// Date → „AAAA-LL-ZZ HH:MM” în ora locală (ce vede Excel)
const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
// pozițiile ca în BD (grafic_versiuni.activitati e jsonb) + snapshot-ul pe care îl scrie workerul: data_start = data dată motorului,
// parametri = parametrii dați motorului (aici: exact obiectul `parametri` din intrarea testului, {} dacă testul n-a dat),
// legaturi = legăturile date motorului (workerul: `iesire.legaturi || []`), ținute de `calc` pentru fiecare rezultat
const intrari = new WeakMap()
const calc = (intrare) => { const r = calculeazaGrafic(intrare); intrari.set(r, intrare); return r }
const caInBd = (r) => JSON.parse(JSON.stringify(r.pozitii))
const snap = (r, parametri = {}) => ({ data_start: r.data_start, parametri: JSON.parse(JSON.stringify(parametri)), legaturi: JSON.parse(JSON.stringify(intrari.get(r).legaturi || [])) })
const optVersiune = (r, parametri = {}) => ({ snapshot: snap(r, parametri) })
const text = (instr) => instr.map(x => x[0]).join('\n')
// atenționările „obișnuite” (după cele de neconfirmare, care stau primele)
const fara = (f) => f.avertismente.slice(f.neconfirmat.length)

// Parserul coloanei Predecessors, scris aici independent de exportator: „3”, „3SS”, „3FF+2d”, „5SF-1d”.
const RE_PRED = /^(\d+)(?:(FS|SS|FF|SF)(?:([+-])(\d+)d)?)?$/
function parsezPredecesori(t, sep) {
  if (t === '') return []
  return t.split(sep).map(x => {
    const m = RE_PRED.exec(x)
    if (!m) throw new Error(`predecesor neînțeles: ${JSON.stringify(x)}`)
    return { id: Number(m[1]), tip: m[2] || 'FS', lag: m[4] ? (m[3] === '-' ? -1 : 1) * Number(m[4]) : 0 }
  })
}
// Excepțiile de calendar din .xml, citite independent (FromDate / ToDate / Name / DayWorking)
const RE_EXC = /<Exception><EnteredByOccurrences>0<\/EnteredByOccurrences><TimePeriod><FromDate>(\d{4}-\d{2}-\d{2})T00:00:00<\/FromDate><ToDate>(\d{4}-\d{2}-\d{2})T23:59:00<\/ToDate><\/TimePeriod><Occurrences>1<\/Occurrences><Name>([^<]*)<\/Name><Type>1<\/Type><DayWorking>([01])<\/DayWorking>/g
const exceptiiDinXml = (xml) => [...xml.matchAll(RE_EXC)].map(m => ({ de: m[1], pana: m[2], nume: m[3], lucratoare: m[4] === '1' }))

// Grafic mic: rezumat R1 (A, B, C), apoi D, E, jalonul J; toate cele 4 tipuri de legătură, decalaje + și −.
// Start luni 01.03.2027: ziua 0 = 01.03, 1 = 02.03, 2 = 03.03, 3 = 04.03, 4 = 05.03 (vineri), 5 = 08.03 (luni), 6 = 09.03.
function graficMic(extra = {}) {
  return calc({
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
    ...extra,
  })
}

describe('foaia Excel MS Project — grafic mic calculat de mână', () => {
  const r = graficMic()
  const { randuri, avertismente, confirmat } = foaieMSProject(caInBd(r), optVersiune(r))
  const [antet, ...linii] = randuri

  it('antetul în engleză, cu câmpurile MS Project, și un rând pe fiecare poziție', () => {
    expect(r.calculat).toBe(true)
    expect(antet).toEqual(['ID', 'Name', 'Duration', 'Start', 'Finish', 'Predecessors', 'Resource Names', 'Outline Level', 'WBS', 'Milestone', 'Critical', 'Total Slack', 'Executant', 'Subcontractant'])
    expect(linii.length).toBe(7)
    expect(avertismente).toEqual([])
    expect(confirmat).toBe(true)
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

  it('separatorul „,” (MS Project în engleză) în ambele forme (simplu + tip/decalaj) și un executant propriu cu alt nume', () => {
    // executantul propriu vine din parametrii calculului (snapshot.parametri.executant_propriu), ca în motor
    const rs = graficMic({ parametri: { executant_propriu: 'SubX' } })
    const { randuri: rv, instructiuni, confirmat: ok } = foaieMSProject(caInBd(rs), { ...optVersiune(rs, { executant_propriu: 'SubX' }), separator: ',' })
    expect(ok).toBe(true)
    expect(rv[7][5]).toBe('4,6FS-1d')
    expect(parsezPredecesori(rv[7][5], ',')).toEqual([{ id: 4, tip: 'FS', lag: 0 }, { id: 6, tip: 'FS', lag: -1 }])
    expect(rv[3].slice(12)).toEqual(['SubX', ''])
    expect(rv[2].slice(12)).toEqual(['Gazpet', 'Gazpet'])
    expect(text(instructiuni)).toMatch(/Exportul folosește „,”\. Îl alegi în ERP înainte de export/)
    expect(text(instructiuni)).toMatch(/List separator/)
    expect(() => foaieMSProject(caInBd(r), { ...optVersiune(r), separator: '|' })).toThrow(/separator/)
  })

  it('a doua foaie: pașii de import, fără Start/Finish la mapare, data de start, calendarul cu excepțiile, .xml și separatorul', () => {
    const { instructiuni, exceptii } = foaieMSProject(caInBd(r), optVersiune(r))
    const t = text(instructiuni)
    expect(t).toMatch(/Import Wizard/)
    expect(t).toMatch(/Start \/ Finish NU le importa/)
    expect(t).toMatch(/Start date = 01\.03\.2027 \(data de start a calculului\)/)
    expect(t).toMatch(/8 ore pe zi, 40 pe săptămână/)
    expect(t).toMatch(/Hours per day” = 8/)
    expect(t).toMatch(/2027–2028, aceeași listă ca în fișierul \.xml/)
    // sărbătorile legale în zile lucrătoare (01.01.2027 = vineri; 24.01.2027 = duminică → nu apare)
    expect(t).toMatch(/• 01\.01\.2027 · nelucrătoare · sărbătoare legală: Anul Nou\n/)
    expect(t).not.toMatch(/24\.01\.2027/)
    expect(exceptii.every(e => !e.lucratoare)).toBe(true)
    expect(t).toMatch(/MS Project \.xml/)
    expect(t).toMatch(/Exportul folosește „;”/)
    expect(t).not.toMatch(/Atenționări/)
  })
})

describe('data de start a proiectului = data de start a calculului (r1 Jak P1)', () => {
  // primul rând (rezumatul R) are doar X, care începe după Y; Y (rând ulterior, independent) începe în prima zi
  const r = calc({
    mod: 'schita', data_start: '2027-02-27', // sâmbătă → prima zi lucrătoare luni 01.03.2027
    activitati: [{ cod: 'R', rezumat: true, denumire: 'Etapa' }, act('X', 2, { parinte: 'R' }), act('Y', 5)],
    legaturi: [L('Y', 'X')],
  })

  it('primul rând începe pe 08.03, dar Start date = 01.03.2027 (prima zi lucrătoare de la data de start 27.02.2027)', () => {
    const { randuri, instructiuni, avertismente, primaZi } = foaieMSProject(caInBd(r), optVersiune(r))
    expect(fmt(randuri[1][3])).toBe('2027-03-08 08:00')
    expect(fmt(randuri[3][3])).toBe('2027-03-01 08:00')
    expect(primaZi).toBe('2027-03-01')
    expect(text(instructiuni)).toMatch(/Start date = 01\.03\.2027 \(prima zi lucrătoare de la data de start a calculului, 27\.02\.2027\)/)
    expect(avertismente).toEqual([])
  })

  it('fără data de start în versiune: neconfirmat + cea mai devreme dată dintre TOATE pozițiile (nu primul rând) + avertisment', () => {
    const f = foaieMSProject(caInBd(r), { snapshot: { ...snap(r), data_start: undefined } })
    expect(f.primaZi).toBe('2027-03-01')
    expect(f.confirmat).toBe(false)
    expect(f.neconfirmat).toEqual([expect.stringMatching(/^Calendarul și datele versiunii nu se pot confirma \(data de start a calculului lipsește din versiune\)/)])
    expect(text(f.instructiuni)).toMatch(/Start date = 01\.03\.2027 \(cea mai devreme dată din grafic: data de start a calculului lipsește/)
    expect(fara(f)).toEqual([expect.stringMatching(/^Data de start a calculului lipsește din versiune — .*\(01\.03\.2027\)/)])
    const inv = foaieMSProject(caInBd(r), { snapshot: { ...snap(r), data_start:'2027-02-30' } })
    expect(fara(inv)).toEqual([expect.stringMatching(/^Data de start a calculului \(„2027-02-30”\) e invalidă/)])
    expect(() => rezultatPentruMSPDI(caInBd(r), { ...snap(r), data_start:'2027-02-30' })).toThrow(/data de start a calculului \(„2027-02-30”\) e invalidă/)
  })

  it('altă dată de start decât cea a calculului → datele nu corespund (neconfirmat, .xml refuzat) + „încep înainte”', () => {
    const f = foaieMSProject(caInBd(r), { snapshot: { ...snap(r), data_start:'2027-03-02' } })
    expect(f.confirmat).toBe(false)
    // ziua 5 de la luni 01.03 = luni 08.03; de la marți 02.03 = marți 09.03; Y (ziua 0) ar fi 02.03
    expect(f.neconfirmat).toEqual([expect.stringMatching(/^Datele salvate NU corespund calculului .*: R: start "2027-03-08" ≠ "2027-03-09".*; X: .*; Y: start "2027-03-01" ≠ "2027-03-02"/)])
    expect(fara(f)).toEqual([expect.stringMatching(/^Încep înaintea datei de start a calculului \(02\.03\.2027\): Y —/)])
    expect(() => rezultatPentruMSPDI(caInBd(r), { ...snap(r), data_start:'2027-03-02' })).toThrow(/nu corespund calculului/)
  })
})

describe('calendarul versiunii în foaia „Instrucțiuni” (r1 Jak P1)', () => {
  // oprire marți 02.03.2027 + sâmbătă 06.03.2027 lucrată
  const calendar = { opriri: [{ de: '2027-03-02', pana: '2027-03-02', motiv: 'aviz' }], lucratoare_suplimentare: ['2027-03-06'] }
  const r = calc({ mod: 'schita', data_start: '2027-03-01', activitati: [act('A', 2), act('B', 5)], legaturi: [L('A', 'B')], parametri: { calendar } })

  it('o activitate de 2 zile de luni se termină miercuri (oprirea de marți) și în foaie; excepțiile apar în foaie', () => {
    const { randuri, instructiuni, avertismente } = foaieMSProject(caInBd(r), optVersiune(r, { calendar }))
    expect([fmt(randuri[1][3]), fmt(randuri[1][4])]).toEqual(['2027-03-01 08:00', '2027-03-03 17:00'])
    // B: 5 zile din joi 04.03: 04, 05, 06 (sâmbătă lucrată), 08, 09
    expect([fmt(randuri[2][3]), fmt(randuri[2][4])]).toEqual(['2027-03-04 08:00', '2027-03-09 17:00'])
    const t = text(instructiuni)
    expect(t).toMatch(/• 02\.03\.2027 · nelucrătoare · oprire: aviz\n/)
    expect(t).toMatch(/• 06\.03\.2027 · LUCRĂTOARE 08:00–12:00 și 13:00–17:00 · Zi lucrată suplimentar\n/)
    expect(avertismente).toEqual([])
  })

  it('lista de excepții din foaie = lista din exportul .xml al aceleiași versiuni (aceleași zile, nume, tip)', () => {
    const { exceptii, instructiuni } = foaieMSProject(caInBd(r), optVersiune(r, { calendar }))
    const xml = exceptiiDinXml(genereazaMSPDI(r))
    expect(xml.length).toBeGreaterThan(10)
    expect(exceptii).toEqual(xml)
    const t = text(instructiuni)
    for (const e of xml) expect(t).toContain(`${e.nume}`)
  })

  it('fara_sarbatori_legale: true → avertisment vizibil în foaie; excepțiile nu mai au sărbătorile', () => {
    const rf = calc({ mod: 'schita', data_start: '2027-03-01', activitati: [act('A', 2)], legaturi: [], parametri: { calendar: { fara_sarbatori_legale: true } } })
    const { instructiuni, exceptii, avertismente } = foaieMSProject(caInBd(rf), optVersiune(rf, { calendar: { fara_sarbatori_legale: true } }))
    expect(avertismente).toEqual([expect.stringMatching(/^Versiunea e calculată FĂRĂ sărbătorile legale/)])
    expect(text(instructiuni)).toMatch(/Atenționări la export\n {3}• Versiunea e calculată FĂRĂ sărbătorile legale/)
    expect(exceptii).toEqual([])
    expect(text(instructiuni)).toMatch(/nicio excepție față de luni–vineri/)
  })

  it('calendarul necunoscut (snapshot / parametri lipsă, calendar de altă formă sau invalid) → Excel cu avertisment SUS, .xml refuzat', () => {
    const cazuri = [
      [undefined, /snapshot-ul versiunii lipsește/],
      [{ data_start: r.data_start }, /parametrii calculului lipsesc din snapshot/],
      [{ data_start: r.data_start, parametri: null }, /parametrii calculului lipsesc/],
      [{ data_start: r.data_start, parametri: [] }, /parametrii calculului lipsesc/],
      [{ data_start: r.data_start, parametri: { calendar: 'opriri' } }, /calendarul versiunii are o formă necunoscută/],
      [{ data_start: r.data_start, parametri: { calendar: [] } }, /calendarul versiunii are o formă necunoscută/],
      [{ data_start: r.data_start, parametri: { calendar: { opriri: [{ de: '2027-03-05', pana: '2027-03-01' }] } } }, /calendarul versiunii e invalid \(.*inversate/],
    ]
    for (const [snapshot, motiv] of cazuri) {
      const f = foaieMSProject(caInBd(r), { snapshot })
      expect(f.confirmat).toBe(false)
      expect(f.neconfirmat[0]).toMatch(/^Calendarul și datele versiunii nu se pot confirma/)
      expect(f.neconfirmat[0]).toMatch(motiv)
      expect(f.neconfirmat[0]).toMatch(/verifică excepțiile de calendar în MS Project/)
      // avertismentul stă sus în „Instrucțiuni”, înaintea pașilor
      const t = text(f.instructiuni)
      expect(t.indexOf('⚠ ATENȚIE')).toBeGreaterThan(-1)
      expect(t.indexOf('⚠ ATENȚIE')).toBeLessThan(t.indexOf('1. MS Project'))
      expect(t).toMatch(/NECONFIRMATE/)
      expect(() => rezultatPentruMSPDI(caInBd(r), snapshot)).toThrow(motiv)
    }
  })
})

describe('consistența cu calculul (r2 Jak P1 nr. 2): calendarul / datele modificate după calcul', () => {
  // calculat cu oprire marți 02.03.2027: A (2 zile) luni 01.03 → miercuri 03.03; B (FS, 3 zile) joi 04.03 → luni 08.03
  const calendar = { opriri: [{ de: '2027-03-02', pana: '2027-03-02', motiv: 'aviz' }] }
  const r = calc({ mod: 'schita', data_start: '2027-03-01', activitati: [act('A', 2), act('B', 3)], legaturi: [L('A', 'B')], parametri: { calendar } })

  it('calendarul complet → confirmat: Excel fără atenționări, .xml refăcut = .xml din calcul', () => {
    expect([r.pozitii[0].final, r.pozitii[1].start, r.pozitii[1].final]).toEqual(['2027-03-03', '2027-03-04', '2027-03-08'])
    const f = foaieMSProject(caInBd(r), optVersiune(r, { calendar }))
    expect(f.confirmat).toBe(true)
    expect(f.avertismente).toEqual([])
    expect(genereazaMSPDI(rezultatPentruMSPDI(caInBd(r), snap(r, { calendar })))).toBe(genereazaMSPDI(r))
  })

  it('oprirea ștearsă din snapshot (parametri prezent, fără calendar) → .xml refuzat, Excel cu avertisment care numește A și B', () => {
    for (const parametri of [{}, { calendar: {} }, { calendar: { opriri: [] } }]) {
      expect(() => rezultatPentruMSPDI(caInBd(r), snap(r, parametri))).toThrow(/pozițiile salvate nu corespund calculului pe calendarul versiunii: A: final "2027-03-03" ≠ "2027-03-02"/)
      const f = foaieMSProject(caInBd(r), optVersiune(r, parametri))
      expect(f.confirmat).toBe(false)
      expect(f.neconfirmat).toEqual([expect.stringMatching(/^Datele salvate NU corespund calculului pe calendarul versiunii .*A: final "2027-03-03" ≠ "2027-03-02".*; B: start "2027-03-04" ≠ "2027-03-03"/)])
      expect(text(f.instructiuni)).toMatch(/⚠ ATENȚIE — versiunea NU se poate confirma/)
    }
  })

  it('o poziție modificată după calcul (dată, index, marjă, critic, nivel, legătură scoasă) → refuz, cu poziția și câmpul numite', () => {
    const cu = (cod, sch) => caInBd(r).map(p => (p.cod === cod ? { ...p, ...sch } : p))
    const s = snap(r, { calendar })
    expect(() => rezultatPentruMSPDI(cu('B', { final: '2027-03-09' }), s)).toThrow(/B: final "2027-03-09" ≠ "2027-03-08"/)
    expect(() => rezultatPentruMSPDI(cu('B', { final_moment: '2027-03-08T16:00:00' }), s)).toThrow(/B: final_moment/)
    expect(() => rezultatPentruMSPDI(cu('B', { es: 3 }), s)).toThrow(/B: es 3 ≠ 2/)
    expect(() => rezultatPentruMSPDI(cu('A', { marja: 1 }), s)).toThrow(/A: marja 1 ≠ 0/)
    expect(() => rezultatPentruMSPDI(cu('A', { critic: false }), s)).toThrow(/A: critic false ≠ true/)
    expect(() => rezultatPentruMSPDI(cu('A', { nivel: 1 }), s)).toThrow(/A: nivel 1 ≠ 0/)
    expect(() => rezultatPentruMSPDI(cu('B', { durata: 4 }), s)).toThrow(/B: .*ef 5 ≠ 6/)
    // legătura A → B scoasă: refuzată de comparația legăturilor (r3) și, separat, B ar începe în ziua 0 → nepotrivire la recalculare
    expect(() => rezultatPentruMSPDI(cu('B', { predecesori: [] }), s)).toThrow(/legăturile salvate nu sunt cele ale calculului: A → B FS\+0: în calcul 1, în poziții 0/)
    expect(verificaVersiune(cu('B', { predecesori: [] }), s).nepotriviri).toContainEqual(expect.stringMatching(/^B: es 2 ≠ 0/))
    expect(() => rezultatPentruMSPDI(cu('B', { limitat_la_start: true }), s)).toThrow(/B: limitat_la_start true ≠ false/)
  })
})

describe('câmpurile obligatorii (r2 Jak P1 nr. 3): lipsă / greșit = .xml refuzat cu câmpul numit, Excel cu avertisment', () => {
  const r = graficMic()
  const s = snap(r)
  const fara1 = (cod, camp) => caInBd(r).map(p => { if (p.cod !== cod) return p; const q = { ...p }; delete q[camp]; return q })
  const cu = (cod, sch) => caInBd(r).map(p => (p.cod === cod ? { ...p, ...sch } : p))

  it('predecesori lipsă (NU devine []), es nenumeric, critic lipsă — refuz numit + avertisment Excel', () => {
    const cazuri = [
      [fara1('B', 'predecesori'), /B: „predecesori” lipsește sau nu e listă/],
      [cu('B', { predecesori: null }), /B: „predecesori” lipsește sau nu e listă/],
      [cu('B', { es: '1' }), /B: „es” lipsește sau nu e număr întreg \("1"\)/],
      [fara1('C', 'critic'), /C: „critic” lipsește sau nu e adevărat \/ fals \(lipsă\)/],
      [cu('C', { critic: 1 }), /C: „critic” lipsește sau nu e adevărat \/ fals \(1\)/],
    ]
    for (const [poz, motiv] of cazuri) {
      expect(() => rezultatPentruMSPDI(poz, s)).toThrow(motiv)
      const f = foaieMSProject(poz, { snapshot: s })
      expect(f.confirmat).toBe(false)
      expect(f.neconfirmat).toEqual([expect.stringMatching(/^Poziții cu câmpuri lipsă sau greșite \(fișierul \.xml se refuză\): /)])
      expect(f.neconfirmat[0]).toMatch(motiv)
    }
  })

  it('fiecare câmp de care depinde exportul, șters pe rând → refuz cu câmpul numit', () => {
    for (const camp of ['nivel', 'durata', 'es', 'ef', 'ls', 'lf', 'marja', 'rezumat', 'jalon', 'critic', 'limitat_la_start',
      'start', 'final', 'ls_data', 'lf_data', 'start_moment', 'final_moment', 'parinte', 'predecesori']) {
      const poz = fara1('D', camp)
      // start / final / durata lipsă = nici măcar calculul motorului (areCalculMotor), refuzat înainte
      expect(() => rezultatPentruMSPDI(poz, s)).toThrow(['start', 'final', 'durata'].includes(camp) ? /calculul motorului/ : new RegExp(`D: „${camp}” lipsește`))
    }
  })

  it('legături: tip necunoscut / cu litere mici, decalaj zecimal / text / lipsă, capăt necunoscut; cod dublat', () => {
    const leg = (q) => cu('E', { predecesori: [q] })
    expect(() => rezultatPentruMSPDI(leg({ de: 'D', tip: 'XX', lag: 2 }), s)).toThrow(/E: „predecesori”, legătura 1: „tip” \("XX"\) nu e FS/)
    expect(() => rezultatPentruMSPDI(leg({ de: 'D', tip: 'fs', lag: 2 }), s)).toThrow(/E: „predecesori”, legătura 1: „tip” \("fs"\)/)
    expect(() => rezultatPentruMSPDI(leg({ de: 'D', tip: 'FS', lag: 1.5 }), s)).toThrow(/„lag” \(1\.5\) nu e număr întreg/)
    expect(() => rezultatPentruMSPDI(leg({ de: 'D', tip: 'FS', lag: '2' }), s)).toThrow(/„lag” \("2"\) nu e număr întreg/)
    expect(() => rezultatPentruMSPDI(leg({ de: 'D', tip: 'FS' }), s)).toThrow(/„lag” \(lipsă\) nu e număr întreg/)
    expect(() => rezultatPentruMSPDI(leg({ de: 'Z9', tip: 'FS', lag: 2 }), s)).toThrow(/„de” \("Z9"\) nu e un cod din grafic/)
    expect(() => rezultatPentruMSPDI(cu('E', { cod: 'D' }), s)).toThrow(/D: „cod” e dublat/)
  })
})

describe('foaia Excel MS Project — nimic nu dispare tăcut', () => {
  const r = graficMic()
  const cu = (cod, schimbare) => caInBd(r).map(p => (p.cod === cod ? { ...p, ...schimbare } : p))
  const opt = optVersiune(r)

  it('predecesor necunoscut → avertisment, legătura scoasă doar ea', () => {
    const poz = cu('J', { predecesori: [{ de: 'C', tip: 'FS', lag: 0 }, { de: 'Z9', tip: 'FS', lag: 0 }] })
    const f = foaieMSProject(poz, opt), { randuri, instructiuni } = f
    expect(randuri[7][5]).toBe('4')
    expect(f.neconfirmat).toEqual([expect.stringMatching(/^Poziții cu câmpuri lipsă .*J: „predecesori”, legătura 2: „de” \("Z9"\)/)])
    expect(fara(f)).toEqual(['J: predecesorul „Z9” nu e în grafic — legătura lipsește din export'])
    expect(text(instructiuni)).toMatch(/Atenționări la export\n {3}• J: predecesorul „Z9”/)
  })

  it('tip de legătură necunoscut / decalaj invalid / legătură pe rezumat → avertismente', () => {
    const poz = cu('E', { predecesori: [{ de: 'D', tip: 'XX', lag: 0 }, { de: 'D', tip: 'FS', lag: 'abc' }] })
      .map(p => (p.cod === 'R1' ? { ...p, predecesori: [{ de: 'A', tip: 'FS', lag: 0 }] } : p))
    const f = foaieMSProject(poz, opt), { randuri } = f
    expect(randuri[6][5]).toBe('')
    expect(randuri[1][5]).toBe('')
    expect(f.confirmat).toBe(false)
    expect(fara(f).length).toBe(3)
  })

  it('orfan de nivel 2 (părinte lipsă) → la final, Outline Level 1, iar avertismentul spune exact asta (r1 Jak P2)', () => {
    const poz = cu('B', { parinte: 'NU_EXISTA' })
    const f = foaieMSProject(poz, opt), { randuri } = f
    expect(randuri.length).toBe(8)
    expect(randuri.slice(1).map(l => [l[8], l[7]])).toEqual([['R1', 1], ['A', 2], ['C', 2], ['D', 1], ['E', 1], ['J', 1], ['B', 1]])
    expect(f.neconfirmat).toEqual([expect.stringMatching(/^Datele salvate NU corespund .*structura nu se poate recalcula: B: părintele NU_EXISTA nu există/)])
    expect(fara(f)).toEqual(['B: părintele „NU_EXISTA” nu e în grafic — rândul e pus la final, pe primul nivel (Outline Level 1)'])
    // legătura spre B (A → B SS+1) urmează ID-ul nou al lui B
    expect(randuri[7][5]).toBe('2SS+1d')
  })

  it('orfan cu copii: copiii rămân sub el (ierarhia relativă păstrată), la final; un ciclu de părinți nu dispare', () => {
    const poz = cu('R1', { parinte: 'LIPSA', nivel: 1 }).map(p => (['A', 'B', 'C'].includes(p.cod) ? { ...p, nivel: 2 } : p))
    const f = foaieMSProject(poz, opt), { randuri } = f
    expect(randuri.slice(1).map(l => [l[8], l[7]])).toEqual([['D', 1], ['E', 1], ['J', 1], ['R1', 1], ['A', 2], ['B', 2], ['C', 2]])
    expect(f.confirmat).toBe(false)
    expect(fara(f)).toEqual(['R1: părintele „LIPSA” nu e în grafic — rândul e pus la final, pe primul nivel (Outline Level 1), cu 3 rânduri sub el (ierarhia lor păstrată)'])
    const ciclu = caInBd(r).map(p => (p.cod === 'D' ? { ...p, parinte: 'E' } : p.cod === 'E' ? { ...p, parinte: 'D' } : p))
    const c = foaieMSProject(ciclu, opt)
    expect(c.randuri.length).toBe(8)
    expect(c.randuri.slice(-2).map(l => [l[8], l[7]])).toEqual([['D', 1], ['E', 2]])
    expect(c.confirmat).toBe(false)
    expect(fara(c)[0]).toMatch(/^D: ierarhie circulară/)
  })

  it('nivelul salvat diferit de structură → se folosește structura, cu avertisment', () => {
    const f = foaieMSProject(cu('A', { nivel: 3 }), opt), { randuri } = f
    expect(randuri[2][7]).toBe(2)
    expect(f.neconfirmat).toEqual([expect.stringMatching(/A: nivel 3 ≠ 1/)])
    expect(fara(f)).toEqual(['A: nivelul salvat (4) diferă de cel din structură (2) — s-a folosit structura'])
  })

  it('caractere interzise în resursă → înlocuite în Resource Names, nu în Executant', () => {
    const { randuri, avertismente, confirmat } = foaieMSProject(cu('D', { executant: 'Firma [Sud], SRL' }), opt)
    expect(randuri[5][6]).toBe('Firma (Sud) - SRL')
    expect(randuri[5][12]).toBe('Firma [Sud], SRL')
    expect(confirmat).toBe(true) // executantul nu schimbă calculul
    expect(avertismente.length).toBe(1)
  })

  it('activitate limitată la data de start → avertisment cu „Start No Earlier Than”', () => {
    // pe graficul mic D nu e limitat de motor: marcajul pus de mână e și o nepotrivire cu calculul
    const f = foaieMSProject(cu('D', { limitat_la_start: true }), opt)
    expect(f.neconfirmat).toEqual([expect.stringMatching(/D: limitat_la_start true ≠ false/)])
    expect(fara(f)).toEqual([expect.stringMatching(/^Încep la data de start doar prin constrângere.*: D — .*Start No Earlier Than/)])
  })
})

describe('legăturile = cele date motorului (r3 Jak P1 nr. 1): multiset, independent de ordine, cu multiplicitate', () => {
  // A (5 zile) și B (2 zile) independente, ambele încep în ziua 0; A→B SS+0 e redundantă pentru CPM: B începe oricum la 0,
  // iar LS-ul lui A (0) e deja ≤ LS-ul lui B (3) — fără ea, toate datele și indexurile rămân identice.
  const r = calc({ mod: 'schita', data_start: '2027-03-01', activitati: [act('A', 5), act('B', 2)], legaturi: [L('A', 'B', 'SS', 0)] })
  const s = snap(r)
  const faraLegatura = caInBd(r).map(p => (p.cod === 'B' ? { ...p, predecesori: [] } : p))

  it('A→B SS+0 redundantă ștearsă din B: recalcularea nu o vede, dar .xml-ul e refuzat și Excel-ul avertizează', () => {
    expect(r.calculat).toBe(true)
    expect(r.pozitii.map(p => [p.cod, p.es, p.ls, p.marja])).toEqual([['A', 0, 0, 0], ['B', 0, 3, 3]])
    // dovada că legătura e redundantă: fără ea, recalcularea pe calendarul versiunii dă exact pozițiile salvate
    const v = verificaVersiune(faraLegatura, s)
    expect(v.nepotriviri).toEqual([])
    expect(v.legaturi).toEqual(['A → B SS+0: în calcul 1, în poziții 0'])
    expect(v.confirmat).toBe(false)
    expect(() => rezultatPentruMSPDI(faraLegatura, s)).toThrow(/legăturile salvate nu sunt cele ale calculului: A → B SS\+0: în calcul 1, în poziții 0/)
    const f = foaieMSProject(faraLegatura, { snapshot: s })
    expect(f.confirmat).toBe(false)
    expect(f.neconfirmat).toEqual([expect.stringMatching(/^Legăturile salvate NU sunt cele ale calculului .*A → B SS\+0: în calcul 1, în poziții 0/)])
    expect(text(f.instructiuni)).toMatch(/⚠ ATENȚIE — versiunea NU se poate confirma/)
    // o legătură în plus (copia celei existente) — tot nevăzută de recalculare, tot refuzată
    const dubla = caInBd(r).map(p => (p.cod === 'B' ? { ...p, predecesori: [...p.predecesori, ...p.predecesori] } : p))
    expect(verificaVersiune(dubla, s).nepotriviri).toEqual([])
    expect(() => rezultatPentruMSPDI(dubla, s)).toThrow(/A → B SS\+0: în calcul 1, în poziții 2/)
    // versiunea neatinsă trece
    expect(genereazaMSPDI(rezultatPentruMSPDI(caInBd(r), s))).toBe(genereazaMSPDI(r))
  })

  it('aceleași legături în altă ordine (în snapshot și în poziții) → trece', () => {
    const rm = graficMic()
    const sm = snap(rm)
    const invers = { ...sm, legaturi: sm.legaturi.slice().reverse() }
    expect(foaieMSProject(caInBd(rm), { snapshot: invers }).confirmat).toBe(true)
    const pozInvers = caInBd(rm).map(p => ({ ...p, predecesori: p.predecesori.slice().reverse() }))
    expect(pozInvers.find(p => p.cod === 'J').predecesori.map(q => q.de)).toEqual(['E', 'C'])
    expect(genereazaMSPDI(rezultatPentruMSPDI(pozInvers, invers)).length).toBeGreaterThan(0)
  })

  it('legătura dublată (A→B SS+1 și FF+1, ca 4.3.16 → 4.3.17 în Jilava) trece; două legături identice se numără amândouă', () => {
    const rd = calc({ mod: 'schita', data_start: '2027-03-01', activitati: [act('A', 3), act('B', 3)], legaturi: [L('A', 'B', 'SS', 1), L('A', 'B', 'FF', 1)] })
    expect(rd.pozitii[1].predecesori.map(q => `${q.tip}${q.lag}`)).toEqual(['SS1', 'FF1'])
    expect(verificaVersiune(caInBd(rd), snap(rd)).confirmat).toBe(true)
    expect(genereazaMSPDI(rezultatPentruMSPDI(caInBd(rd), snap(rd)))).toBe(genereazaMSPDI(rd))
    // aceeași legătură de două ori: motorul le păstrează pe amândouă; una scoasă = refuz (un set n-ar vedea diferența)
    const r2 = calc({ mod: 'schita', data_start: '2027-03-01', activitati: [act('A', 3), act('B', 3)], legaturi: [L('A', 'B'), L('A', 'B')] })
    expect(r2.pozitii[1].predecesori.length).toBe(2)
    expect(verificaVersiune(caInBd(r2), snap(r2)).confirmat).toBe(true)
    const una = caInBd(r2).map(p => (p.cod === 'B' ? { ...p, predecesori: p.predecesori.slice(0, 1) } : p))
    expect(verificaVersiune(una, snap(r2)).nepotriviri).toEqual([])
    expect(() => rezultatPentruMSPDI(una, snap(r2))).toThrow(/A → B FS\+0: în calcul 2, în poziții 1/)
  })

  it('normalizarea ca în motor: tip lipsă = FS, litere mici, capete cu spații, lag_zile lipsă = 0', () => {
    const rn = calc({ mod: 'schita', data_start: '2027-03-01', activitati: [act('A', 3), act('B', 2), act('C', 2)],
      legaturi: [{ de: ' A ', la: 'B' }, { de: 'A', la: 'C ', tip: 'ss', lag_zile: 1 }] })
    expect(rn.calculat).toBe(true)
    expect(rn.pozitii.map(p => p.predecesori.map(q => `${q.de}${q.tip}${q.lag}`))).toEqual([[], ['AFS0'], ['ASS1']])
    expect(verificaVersiune(caInBd(rn), snap(rn)).confirmat).toBe(true)
    // tipul diferit (SS salvat ca FS) = altă legătură
    const alt = caInBd(rn).map(p => (p.cod === 'C' ? { ...p, predecesori: [{ ...p.predecesori[0], tip: 'FS' }] } : p))
    expect(verificaVersiune(alt, snap(rn)).legaturi).toEqual(['A → C SS+1: în calcul 1, în poziții 0', 'A → C FS+1: în calcul 0, în poziții 1'])
  })

  it('snapshot.legaturi lipsă / null / alt tip, cu parametri prezent → necunoscut: .xml refuzat, Excel cu avertisment', () => {
    // și pe un grafic FĂRĂ legături (unde „lipsă” tratat ca [] ar trece în tăcere)
    const r0 = calc({ mod: 'schita', data_start: '2027-03-01', activitati: [act('A', 3), act('B', 2)], legaturi: [] })
    for (const rr of [r, r0]) {
      for (const legaturi of [undefined, null, {}, 'A-B']) {
        const sx = { ...snap(rr), legaturi }
        if (legaturi === undefined) delete sx.legaturi
        expect(() => rezultatPentruMSPDI(caInBd(rr), sx)).toThrow(/legăturile calculului lipsesc din snapshot-ul versiunii/)
        const f = foaieMSProject(caInBd(rr), { snapshot: sx })
        expect(f.confirmat).toBe(false)
        expect(f.neconfirmat[0]).toMatch(/^Calendarul și datele versiunii nu se pot confirma \(legăturile calculului lipsesc din snapshot-ul versiunii\)/)
      }
    }
    expect(verificaVersiune(caInBd(r0), snap(r0)).confirmat).toBe(true)
  })
})

describe('câmpurile salvate mereu de motor (r3 Jak P1 nr. 2): proprietate lipsă ≠ null', () => {
  const r = graficMic()
  const s = snap(r)
  const fara1 = (cod, camp) => caInBd(r).map(p => { if (p.cod !== cod) return p; const q = { ...p }; delete q[camp]; return q })
  const cu = (cod, sch) => caInBd(r).map(p => (p.cod === cod ? { ...p, ...sch } : p))

  it('executant șters dintr-o activitate care îl avea → .xml refuzat numit, Excel cu avertisment (recalcularea nu-l vede)', () => {
    const poz = fara1('A', 'executant')
    expect(verificaVersiune(poz, s).nepotriviri).toEqual([])
    expect(() => rezultatPentruMSPDI(poz, s)).toThrow(/A: „executant” lipsește \(motorul îl salvează mereu, cu null când n-are valoare\)/)
    const f = foaieMSProject(poz, { snapshot: s })
    expect(f.confirmat).toBe(false)
    expect(f.neconfirmat).toEqual([expect.stringMatching(/^Poziții cu câmpuri lipsă sau greșite .*A: „executant” lipsește/)])
    expect(() => rezultatPentruMSPDI(cu('A', { executant: 5 }), s)).toThrow(/A: „executant” nu e text sau null \(5\)/)
  })

  it('executant: null salvat de motor (rezumatul R1, jalonul J, o activitate fără executant) → trece', () => {
    expect(r.pozitii.filter(p => p.executant === null).map(p => p.cod)).toEqual(['R1', 'J'])
    const rf = calc({ mod: 'schita', data_start: '2027-03-01', activitati: [act('A', 3), act('B', 2, { executant: 'SubX' })], legaturi: [L('A', 'B')] })
    expect(caInBd(rf)[0].executant).toBe(null)
    expect(verificaVersiune(caInBd(rf), snap(rf)).confirmat).toBe(true)
    expect(genereazaMSPDI(rezultatPentruMSPDI(caInBd(rf), snap(rf)))).toBe(genereazaMSPDI(rf))
    // null pe celelalte câmpuri text (unde motorul pune null) trece și el
    expect(verificaVersiune(cu('D', { categorie: null, tip_echipa: null, sursa_durata: null }), s).confirmat).toBe(true)
  })

  it('denumire, categorie, tip_echipa, sursa_durata, articole_deviz, utilaje: lipsă = refuz numit; tip greșit = refuz', () => {
    for (const camp of ['denumire', 'categorie', 'tip_echipa', 'sursa_durata', 'articole_deviz', 'utilaje']) {
      expect(() => rezultatPentruMSPDI(fara1('D', camp), s)).toThrow(new RegExp(`D: „${camp}” lipsește`))
      expect(foaieMSProject(fara1('D', camp), { snapshot: s }).neconfirmat[0]).toMatch(new RegExp(`D: „${camp}” lipsește`))
    }
    expect(() => rezultatPentruMSPDI(cu('D', { denumire: null }), s)).toThrow(/D: „denumire” nu e text \(null\)/)
    expect(() => rezultatPentruMSPDI(cu('D', { tip_echipa: 3 }), s)).toThrow(/D: „tip_echipa” nu e text sau null \(3\)/)
    expect(() => rezultatPentruMSPDI(cu('D', { articole_deviz: null }), s)).toThrow(/D: „articole_deviz” lipsește sau nu e listă \(null\)/)
    expect(() => rezultatPentruMSPDI(cu('D', { utilaje: 'excavator' }), s)).toThrow(/D: „utilaje” lipsește sau nu e listă/)
  })
})

describe('MS Project .xml refăcut din versiunea salvată (pozițiile + snapshot)', () => {
  it('identic cu .xml-ul generat direct din calcul (grafic mic, cu calendar cu opriri și executant propriu)', () => {
    const calendar = { opriri: [{ de: '2027-03-02', pana: '2027-03-03', motiv: 'aviz' }] }
    const r = graficMic({ parametri: { calendar, executant_propriu: 'Gazpet', subcontractanti: ['SubX'] } })
    const rez = rezultatPentruMSPDI(caInBd(r), snap(r, { calendar, executant_propriu: 'Gazpet', subcontractanti: ['SubX'] }))
    expect(genereazaMSPDI(rez)).toBe(genereazaMSPDI(r))
    // cheile lipsă dintr-un `parametri` prezent = implicitele motorului (executant „Gazpet”, fără subcontractanți, calendarul implicit)
    const r0 = graficMic({ parametri: {} })
    expect(genereazaMSPDI(rezultatPentruMSPDI(caInBd(r0), snap(r0, {})))).toBe(genereazaMSPDI(r0))
  })

  it('refuză ce n-ar reproduce calculul: fără data de start, fără parametri, orfan, momente lipsă, legătură spre cod necunoscut', () => {
    const r = graficMic(), poz = caInBd(r), s = snap(r)
    expect(() => rezultatPentruMSPDI(poz, { parametri: {} })).toThrow(/data de start a calculului lipsește/)
    expect(() => rezultatPentruMSPDI(poz, { data_start: r.data_start })).toThrow(/parametrii calculului lipsesc/)
    expect(() => rezultatPentruMSPDI(poz.map(p => (p.cod === 'B' ? { ...p, parinte: 'X' } : p)), s)).toThrow(/B: părintele X nu există/)
    expect(() => rezultatPentruMSPDI(poz.map(p => (p.cod === 'B' ? { ...p, start_moment: undefined } : p)), s)).toThrow(/B: „start_moment” lipsește/)
    expect(() => rezultatPentruMSPDI(poz.map(p => (p.cod === 'J' ? { ...p, predecesori: [{ de: 'Z', tip: 'FS', lag: 0 }] } : p)), s)).toThrow(/J: „predecesori”, legătura 1: „de” \("Z"\)/)
    expect(() => rezultatPentruMSPDI([{ cod: 'A', durata_zile_lucratoare: 3 }], s)).toThrow(/calculul motorului/)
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
    const r = graficMic()
    const f = foaieMSProject(caInBd(r), optVersiune(r))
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
  const r = calc({ mod: 'schita', data_start: '2026-11-02', termen: { tip: 'luni', valoare: 3 }, activitati: y.activitati, legaturi: y.legaturi })
  const { randuri, avertismente, exceptii } = foaieMSProject(caInBd(r), optVersiune(r))

  it('198 de rânduri + antet, ID-urile = UID-urile din .xml; singurele atenționări = executantul cu „;” în nume (4.6.1, 5.6.1)', () => {
    expect(r.calculat).toBe(true)
    expect(randuri.length).toBe(199)
    expect(avertismente.map(a => a.split(':')[0])).toEqual(['4.6.1', '5.6.1'])
    expect(avertismente[0]).toMatch(/caractere nepermise în numele resursei/)
    const xml = genereazaMSPDI(r)
    const dinXml = [...xml.matchAll(/<Task><UID>(\d+)<\/UID>.*?<WBS>([^<]*)<\/WBS>/g)].map(m => [Number(m[1]), m[2]])
    expect(randuri.slice(1).map(l => [l[0], l[8]])).toEqual(dinXml)
    // aceleași niveluri și aceleași excepții de calendar ca în .xml
    const nivXml = [...xml.matchAll(/<Task>.*?<OutlineLevel>(\d+)<\/OutlineLevel>/g)].map(m => Number(m[1]))
    expect(randuri.slice(1).map(l => l[7])).toEqual(nivXml)
    expect(exceptii).toEqual(exceptiiDinXml(xml))
  })

  it('.xml refăcut din versiunea salvată = .xml din calcul', () => {
    expect(genereazaMSPDI(rezultatPentruMSPDI(caInBd(r), snap(r)))).toBe(genereazaMSPDI(r))
    // și foaia Excel a lui Y e confirmată (calculul se reface exact, 198 de poziții)
    expect(foaieMSProject(caInBd(r), optVersiune(r)).confirmat).toBe(true)
  })

  it('predecesorii exportați refac exact legăturile (parsate înapoi, cu ambele separatoare)', () => {
    for (const sep of [';', ',']) {
      const linii = foaieMSProject(caInBd(r), { ...optVersiune(r), separator: sep }).randuri.slice(1)
      const wbs = new Map(linii.map(l => [l[0], l[8]]))
      const inapoi = linii.map(l => [l[8], parsezPredecesori(l[5], sep).map(q => ({ de: wbs.get(q.id), tip: q.tip, lag: q.lag }))])
      const asteptat = r.pozitii.map(p => [p.cod, p.predecesori.map(q => ({ de: q.de, tip: q.tip, lag: q.lag }))])
      expect(new Map(inapoi)).toEqual(new Map(asteptat))
      // legăturile Y chiar folosesc mai multe tipuri și decalaje (testul nu trece pe un grafic doar FS)
      expect(new Set(asteptat.flatMap(([, q]) => q.map(x => x.tip))).size).toBeGreaterThan(1)
    }
  })
})
