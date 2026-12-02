// Cititorul sudurilor din dosar (CTC S1): fixture-uri SINTETICE construite din structura reală a celor două formate (doar coduri, fără nume
// de persoane / prețuri). Valorile așteptate sunt scrise de mână din contract (docs/ctc/S1_IMPORT_SUDURI_DOSAR.md), nu din cod (L25).
import { describe, it, expect } from 'vitest'
import {
  eticheta, tronsonDinText, tronsonDinNumeFisier, kmDinText, recunoasteFoaie, citesteCentralizatorIntern, citesteCentralizatorDwg, citesteWorkbook,
  previzualizeazaLocal, construiestePayload, mapeazaEroareDosar, planAreForma, aplicareAreForma, numar2, randuriDinFoaie, MAX_RANDURI, etichetaRemediere,
  compuneCitiri, amprentaCompusa, manifestCompus, pozitieRand,
} from './izoImportSuduriDosar.js'
import { createHash } from 'node:crypto'

const SHA = 'a'.repeat(64)
// foaia „Centralizator” internă: titlul pe rândul 1, antetul pe rândul 3, datele de la rândul 5 (ca în fișierele reale)
const intern = (randuri, titlu = 'Situatie teava montata/suduri pe schema izometrica - Tronson 1 Lot 1') => [
  [titlu], ['PROIECT : CONDUCTA DE TRANSPORT ...'],
  ['Indicativ sudura', 'Serie unica de identificare', 'Sarja', 'Lungime teava             ', 'Poanson sudor', 'Nr.WPS', 'Procedeu de sudura'],
  [], ...randuri,
]
// centralizatorul DWG: antetul pe rândul 12, „TOTAL LANSAT :” pe 13, datele de la 14; rândurile necompletate au 0
const DWG_ANTET = ['POZ.', 'LOT', 'SERIE\r\nUNICĂ DE\r\nIDENTIFICARE', 'TIP', 'DIMENSIUNE', 'ȘARJĂ', 'CANT.', 'TRONSON', 'POZ. KM', 'SUDURĂ', 'PM', 'PA-UT / TOFD', 'UT', 'DOCUMENT']
const dwg = randuri => [[], ['', 'BENEFICIAR'], [], [], [], ['CONDUCTĂ ...'], [], ['SCHEMĂ DE MONTAJ ÎNAINTE DE LANSARE'], [], ['EXECUTANT :', '', '', 'FIRMA'], [],
  DWG_ANTET, ['TOTAL LANSAT :', null, null, null, null, null, 1972.43], ...randuri]
const rd = (poz, serie, sarja, cant, tr, km, sud) => [poz, 0, serie, 'L360', '610X7.1', sarja, cant, tr, km, sud, '183/10.09.2025', '182/10.09.2025', 0, 'DOC-1']
const gol = poz => [poz, 0, 0, 0, 0, 0, 0, 0, 0, 0]

describe('celulele', () => {
  it('eticheta de antet: fără diacritice, spații, puncte', () => {
    expect(eticheta('SERIE\r\nUNICĂ DE\r\nIDENTIFICARE')).toBe('serieunicadeidentificare')
    expect(eticheta('ȘARJĂ')).toBe('sarja'); expect(eticheta('POZ. KM')).toBe('pozkm'); expect(eticheta('Lungime teava             ')).toBe('lungimeteava')
  })
  it('tronsonul din text: token întreg și unic; două tronsoane = ambiguu, nu „primul”', () => {
    expect(tronsonDinText('Situatie teava montata/suduri pe schema izometrica - Tronson 1 Lot 1 Prunisor - Jupa')).toBe(1)
    expect(tronsonDinText('TRONSON 11')).toBe(11); expect(tronsonDinText('T1')).toBe(1); expect(tronsonDinText('TR2')).toBe(2)
    expect(tronsonDinText('TR 1 FOD')).toBe(1); expect(tronsonDinText('_Tr.1 COMPLET')).toBe(1); expect(tronsonDinText('Tronsonul nr. 3')).toBe(3)
    expect(tronsonDinText('Lot 1')).toBe(null); expect(tronsonDinText('')).toBe(null); expect(tronsonDinText(0)).toBe(null); expect(tronsonDinText('  ')).toBe(null)
    // tokenul nu e întreg: nu dau tronsonul 1 — o desemnare de tronson necitibilă e AMBIGUĂ (obiect), nu „niciun tronson”
    expect(tronsonDinText('Tronson 1A')).toEqual({ invalid: 'Tronson 1A', tronsoane: [] }); expect(tronsonDinText('Tronson 1.5')).toEqual({ invalid: 'Tronson 1.5', tronsoane: [] })
    expect(tronsonDinText('T1S108')).toEqual({ invalid: 'T1S108', tronsoane: [] }); expect(tronsonDinText('CTG1')).toBe(null); expect(tronsonDinText('gresit')).toBe(null)
    // două tronsoane în același text = ambiguu (obiect), nu 1 — și când al doilea e listă sau desemnare necitibilă
    expect(tronsonDinText('Tronson 1 / Tronson 2')).toEqual({ invalid: 'Tronson 1 / Tronson 2', tronsoane: [1, 2] })
    expect(tronsonDinText('Tronson 1 / 2')).toEqual({ invalid: 'Tronson 1 / 2', tronsoane: [1] })
    expect(tronsonDinText('Tronson 1-2')).toEqual({ invalid: 'Tronson 1-2', tronsoane: [1] })
    expect(tronsonDinText('Tronson 1, 2')).toEqual({ invalid: 'Tronson 1, 2', tronsoane: [1] })
    expect(tronsonDinText('Tronson 1 / Tronson 2A')).toEqual({ invalid: 'Tronson 1 / Tronson 2A', tronsoane: [1] })
    expect(tronsonDinText('Tronson 2 si tronson 2')).toBe(2)
    expect(tronsonDinText('Tronson 1 Lot 1 - 2')).toBe(1)   // „Lot 1 - 2” nu e listă DUPĂ numărul tronsonului
    // intervale cu en dash / em dash și conectori („si”, „și”, „pana la”, „la”, „and”) = tot liste
    for (const t of ['Tronson 1 – 2', 'Tronson 1 — 2', 'Tronson 1 si 2', 'Tronson 1 și 2', 'Tronson 1 pana la 3', 'Tronson 1 la 3', 'Tronson 1 and 2', 'Tronson 1 + 2', 'Tronson 1 & 2']) expect(tronsonDinText(t), t).toEqual({ invalid: t, tronsoane: [1] })
    // după număr e permis doar sfârșitul / spațiul / paranteza / liniuța / punctuația fără zecimală: „1+2”, „1%”, „1*” = desemnare necitibilă
    for (const t of ['Tronson 1+2', 'Tronson 1%', 'Tronson 1*', 'Tronson 1&2']) expect(tronsonDinText(t), t).toEqual({ invalid: t, tronsoane: [] })
    expect(tronsonDinText('Tronson 1)')).toBe(1); expect(tronsonDinText('(Tronson 1)')).toBe(1); expect(tronsonDinText('Tronson 1.')).toBe(1); expect(tronsonDinText('Tronson 1: schema')).toBe(1)
    // operatorul / procentul și DUPĂ spațiu = desemnare incompletă; liniuța / „/” urmate de text = sufix descriptiv legitim
    for (const t of ['Tronson 1 %', 'Tronson 1 *', 'Tronson 1 +', 'Tronson 1 & co']) expect(tronsonDinText(t), t).toEqual({ invalid: t, tronsoane: [1] })
    expect(tronsonDinText('Tronson 1 - Prunisor - Jupa')).toBe(1); expect(tronsonDinText('Tronson 1 / rev.2')).toBe(1); expect(tronsonDinText('Tronson 1 FOD')).toBe(1)
    expect(tronsonDinText('Tronson 1 Lot 2')).toBe(1); expect(tronsonDinText('Tronson 1 Simeria')).toBe(1)   // „si” doar ca cuvânt întreg urmat de număr
  })
  it('lungimea (numar2): număr sau text RO / EN cu cel mult 2 zecimale; altceva = necitit, fără rotunjire / coerciție', () => {
    expect(numar2(12.37)).toBe(12.37); expect(numar2('12,37')).toBe(12.37); expect(numar2('12.3')).toBe(12.3); expect(numar2('12')).toBe(12); expect(numar2(' 9,03 ')).toBe(9.03)
    expect(numar2(null)).toBe(null); expect(numar2('')).toBe(null); expect(numar2(' ')).toBe(null); expect(numar2(0)).toBe(null); expect(numar2('0')).toBe(null); expect(numar2('0.00')).toBe(null)
    expect(numar2(12.345)).toEqual({ invalid: '12.345' }); expect(numar2('12,345')).toEqual({ invalid: '12,345' }); expect(numar2('0x10')).toEqual({ invalid: '0x10' })
    expect(numar2('12 34')).toEqual({ invalid: '12 34' }); expect(numar2(-1)).toEqual({ invalid: '-1' }); expect(numar2('12,3x')).toEqual({ invalid: '12,3x' }); expect(numar2('1e3')).toEqual({ invalid: '1e3' })
  })
  it('km din POZ. KM: a+bbb.cc, a+bbb, aKm+bbM, număr; 0 / gol = necunoscut; altceva = necitit', () => {
    expect(kmDinText('0+048.97')).toBe(48.97); expect(kmDinText('0+048,97')).toBe(48.97); expect(kmDinText('45+012')).toBe(45012)
    expect(kmDinText('2Km+00M')).toBe(2000); expect(kmDinText(5011.66)).toBe(5011.66); expect(kmDinText('2+000.00')).toBe(2000)
    expect(kmDinText(0)).toBe(null); expect(kmDinText('')).toBe(null); expect(kmDinText(null)).toBe(null)
    expect(kmDinText('km 0+048')).toEqual({ invalid: 'km 0+048' }); expect(kmDinText(48.975)).toEqual({ invalid: '48.975' }); expect(kmDinText(-3)).toEqual({ invalid: '-3' })
    // cifrele nu se lipesc: fragmentele separate de spațiu / linie nouă sunt necitite; spațiile permise doar în jurul lui „+” și înaintea unităților
    expect(kmDinText('12 34')).toEqual({ invalid: '12 34' }); expect(kmDinText('12\n34')).toEqual({ invalid: '12 34' }); expect(kmDinText('0+0 48.97')).toEqual({ invalid: '0+0 48.97' })
    expect(kmDinText('2 Km + 00 M')).toBe(2000); expect(kmDinText('0 + 048.97')).toBe(48.97)
  })
})

describe('randuriDinFoaie (foaia → rânduri, cu utilitarele xlsx reale)', () => {
  it('numerotează de la rândul 1 al foii chiar dacă !ref începe mai jos și păstrează celulele cu eroare ca { eroare }', async () => {
    const XLSX = await import('xlsx-js-style')
    const ws = XLSX.utils.aoa_to_sheet([[]])
    XLSX.utils.sheet_add_aoa(ws, [['titlu'], ['a', 'b']], { origin: 'C3' })
    ws['!ref'] = 'C3:D4'; ws.D4 = { t: 'e', v: 15, w: '#N/A' }
    const rows = randuriDinFoaie(ws, XLSX.utils)
    expect(rows.length).toBe(4); expect(rows[0].every(v => v === null)).toBe(true); expect(rows[2][2]).toBe('titlu'); expect(rows[3][2]).toBe('a'); expect(rows[3][3]).toEqual({ eroare: '#N/A' })
    expect(randuriDinFoaie({}, XLSX.utils)).toEqual([])
  })
  it('formula fără rezultat memorat (stub { t: "z", f }) e { eroare }, nu gol; după scriere + citire cu OPTIUNI_CITIRE rămâne vizibilă', async () => {
    const XLSX = await import('xlsx-js-style')
    const { OPTIUNI_CITIRE } = await import('./izoImportSuduriDosar.js')
    const ws = XLSX.utils.aoa_to_sheet([['a', 'b']]); ws.B1 = { t: 'z', f: '1/0', v: 0 }
    expect(randuriDinFoaie(ws, XLSX.utils)[0]).toEqual(['a', { eroare: 'formulă fără rezultat (=1/0)' }])
    const ws2 = XLSX.utils.aoa_to_sheet([['a', 0]]); ws2.B1 = { t: 'n', f: '1/0' }
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws2, 'F')
    const recitit = XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array', ...OPTIUNI_CITIRE }).Sheets.F
    expect(randuriDinFoaie(recitit, XLSX.utils)[0]).toEqual(['a', { eroare: 'formulă fără rezultat (=1/0)' }])
    // fără sheetStubs celula ar dispărea de tot (de aceea OPTIUNI_CITIRE e obligatorie la citire)
    expect(XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array' }).Sheets.F.B1).toBeUndefined()
  })
  it('numărul formatat ca procent („12%” = 0,12) sau ca dată nu e o lungime / un km: { eroare } cu formatul, și după scriere + recitire', async () => {
    const XLSX = await import('xlsx-js-style')
    const { OPTIUNI_CITIRE } = await import('./izoImportSuduriDosar.js')
    const ws = XLSX.utils.aoa_to_sheet([['a', 0.12, 45000, 12.37]]); ws.B1.z = '0%'; ws.C1.z = 'dd/mm/yyyy'
    expect(randuriDinFoaie(ws, XLSX.utils, XLSX.SSF)[0]).toEqual(['a', { eroare: 'procent (0%)' }, { eroare: 'dată (dd/mm/yyyy)' }, 12.37])
    expect(randuriDinFoaie(ws, XLSX.utils)[0][2]).toEqual({ eroare: 'format „dd/mm/yyyy”' })   // fără SSF data cade tot pe regula „format cu litere” (refuz, alt mesaj)
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'F')
    const recitit = XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array', ...OPTIUNI_CITIRE }).Sheets.F
    const r = randuriDinFoaie(recitit, XLSX.utils, XLSX.SSF)[0]
    expect(r[1]).toEqual({ eroare: 'procent (12%)' }); expect(r[2].eroare).toMatch(/^dată /); expect(r[3]).toBe(12.37)
  })
  it('seria scrisă ca număr cu zerouri inițiale afișate (format „000000” → „000123”) se păstrează ca TEXTUL afișat, nu ca 123', async () => {
    const XLSX = await import('xlsx-js-style')
    const { OPTIUNI_CITIRE } = await import('./izoImportSuduriDosar.js')
    const ws = XLSX.utils.aoa_to_sheet([[123, 123, 45]]); ws.A1.z = '000000'; ws.A1.w = '000123'; ws.C1.z = '000000'; ws.C1.w = '000045'
    expect(randuriDinFoaie(ws, XLSX.utils, XLSX.SSF)[0]).toEqual([{ numar: 123, text: '000123' }, 123, { numar: 45, text: '000045' }])
    // scriere + recitire: scriitorul xlsx-js-style pierde formatul „000000” pur (devine General), dar păstrează „000000;” — Excel scrie „000000” și cititorul îl vede
    const ws2 = XLSX.utils.aoa_to_sheet([[123, 123, 45, 123, 12.37, 0.12]]); ws2.A1.z = '000000;'; ws2.C1.z = '0000;'; ws2.D1.z = '000000_);'; ws2.E1.z = '000000;'; ws2.F1.z = '000000;'   // „_)” = spațiu de aliniere după text
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws2, 'F')
    const recitit = XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array', ...OPTIUNI_CITIRE }).Sheets.F
    expect(recitit.A1.w).toBe('000123'); expect(recitit.D1.w).toBe('000123 '); expect(recitit.E1.w).toBe('000012'); expect(recitit.F1.w).toBe('000000')
    expect(randuriDinFoaie(recitit, XLSX.utils, XLSX.SSF)[0]).toEqual([{ numar: 123, text: '000123' }, 123, { numar: 45, text: '0045' }, { numar: 123, text: '000123' }, { numar: 12.37, text: '000012' }, { numar: 0.12, text: '000000' }])
    // prin cititor: identificatorii iau TEXTUL afișat („000123”), măsurătorile iau NUMĂRUL brut (12.37, nu „000012” = 12; 0.12, nu „000000” = gol)
    const c = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S1', { numar: 123, text: '000123' }, { numar: 7, text: '0007' }, { numar: 12.37, text: '000012' }, 'P'], ['T1S2', 'S2', 'A', { numar: 0.12, text: '000000' }, 'P']]) })
    expect(c.randuri.map(r => [r.serie, r.sarja, r.lungime_m])).toEqual([['000123', '0007', 12.37], ['S2', 'A', 0.12]])
    expect(kmDinText({ numar: 48.97, text: '000048' })).toBe(48.97); expect(kmDinText({ numar: 48.975, text: '000048' })).toEqual({ invalid: '48.975' })
    // o celulă dublă nu e „goală” nici când afișarea ei e „000000”: rândul parțial cu DOAR lungimea / km 0,12 e raportat ca sărit (L12), nu șters
    const partial = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S1', 'S1', 'A', 12], [null, null, null, { numar: 0.12, text: '000000' }]]) })
    expect(partial.sarite).toEqual([{ rand: 6, motiv: 'fără indicativ și fără serie (alte celule completate)', serie: null, sarja: null, lungime: 0.12, poanson: null }])
    const partialDwg = citesteCentralizatorDwg({ fisier: 'x', foaie: 'y', rows: dwg([rd(1, 'S1', 'A', 12, 'T1', 0, 'T1S1'), rd(2, 0, 0, 0, 0, { numar: 0.12, text: '000000' }, 0)]) })
    expect(partialDwg.sarite.map(s => s.rand + ':' + s.motiv)).toEqual(['13:rând de total', '15:fără indicativ și fără serie (completate: km)'])
    // zeroul REAL formatat „000000” rămâne celulă necompletată (convenția formularului): rândul cu zerouri formatate e gol, nu indicativ „000000” / tronson necitit
    const ws0 = XLSX.utils.aoa_to_sheet([[0, 0, 0]]); ws0.A1.z = '000000;'; ws0.B1.z = '000000;'; ws0.C1.z = '000000;'
    const re0 = XLSX.read(XLSX.write((() => { const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, ws0, 'F'); return w })(), { type: 'array', bookType: 'xlsx' }), { type: 'array', ...OPTIUNI_CITIRE }).Sheets.F
    expect(re0.A1.w).toBe('000000'); expect(randuriDinFoaie(re0, XLSX.utils, XLSX.SSF)[0]).toEqual([0, 0, 0])
    const zero = { numar: 0, text: '000000' }
    const cuZerouri = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S1', 'S1', 'A', 12, 'P'], [zero, zero, zero, zero, zero]]) })
    expect(cuZerouri.randuri).toHaveLength(1); expect(cuZerouri.sarite).toEqual([]); expect(previzualizeazaLocal(cuZerouri, { tronsonCod: 'T1' }).aplicabil).toBe(true)
    const dwgZerouri = citesteCentralizatorDwg({ fisier: 'x', foaie: 'y', rows: dwg([rd(1, 'S1', 'A', 12, 'T1', 0, 'T1S1'), [2, zero, zero, zero, zero, zero, zero, zero, zero, zero]]) })
    expect(dwgZerouri.randuri).toHaveLength(1); expect(dwgZerouri.probleme).toEqual([]); expect(dwgZerouri.tronson_text).toBe('T1')
    expect(previzualizeazaLocal(dwgZerouri, { tronsonCod: 'T1' }).aplicabil).toBe(true)
  })
  it('formatul numeric cu unitate / text explicit („0" mm"”, valută, științific) e refuzat cu formatul; formatele pur numerice trec', async () => {
    const XLSX = await import('xlsx-js-style')
    const { OPTIUNI_CITIRE } = await import('./izoImportSuduriDosar.js')
    const ws = XLSX.utils.aoa_to_sheet([[1234, 12.37, 12.3, 1500, 7, 12, 12, 12]])
    ws.A1.z = '0" mm"'; ws.B1.z = '0.00'; ws.C1.z = '#,##0.00'; ws.D1.z = '[Red]#,##0'; ws.E1.z = '0.00E+00'; ws.F1.z = '$0.00'; ws.G1.z = '[$€-407]#,##0.00'; ws.H1.z = '_(#,##0.00_);(#,##0.00)'
    expect(randuriDinFoaie(ws, XLSX.utils, XLSX.SSF)[0]).toEqual([{ eroare: 'format „0" mm"”' }, 12.37, 12.3, 1500, { eroare: 'format „0.00E+00”' }, { eroare: 'format „$0.00”' }, { eroare: 'format „[$€-407]#,##0.00”' }, 12])
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'F')
    const recitit = XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array', ...OPTIUNI_CITIRE }).Sheets.F
    const r = randuriDinFoaie(recitit, XLSX.utils, XLSX.SSF)[0]
    expect(r[0]).toEqual({ eroare: 'format „0" mm"” (afișat 1234 mm)' }); expect(r[1]).toBe(12.37); expect(r[2]).toBe(12.3); expect(r[3]).toBe(1500); expect(r[7]).toBe(12)
    expect(r[5]).toEqual({ eroare: 'format „$0.00” (afișat $12.00)' }); expect(r[6].eroare).toMatch(/^format „\[\$€-407\]#,##0\.00” \(afișat €12[.,]00\)$/)
  })
})

describe('foaia Centralizator (schema internă)', () => {
  const rows = intern([
    ['T1S108', '254CA00001', 'SA00001', 12.37, 'PAA;WGP/AGSL;DIF'], ['T1S107', '254CA00002', 'SA00001', 12.33, 'MCN;PGM/NIC;MOL5'],
    ['T1S78R', '254CA00003', 'SA00002', 12.3, 'TK;TZ/AK;MM'], ['T2S223', '254CA00004', 'SA00002', 12.34], [null, 1393, 2513614, 9.03], [], [null, null, null, null],
  ])
  it('recunoaște foaia și citește rândurile, cu tronsonul din titlu și km lipsă', () => {
    expect(recunoasteFoaie(rows)).toBe('centralizator_intern')
    const c = citesteCentralizatorIntern({ fisier: 'schema.xlsx', foaie: 'Centralizator', rows })
    expect(c.tronson_text).toBe('T1'); expect(c.probleme).toEqual([])
    expect(c.randuri.map(r => [r.rand, r.indicativ, r.serie, r.sarja, r.lungime_m, r.poanson, r.km_m])).toEqual([
      [5, 'T1S108', '254CA00001', 'SA00001', 12.37, 'PAA;WGP/AGSL;DIF', null], [6, 'T1S107', '254CA00002', 'SA00001', 12.33, 'MCN;PGM/NIC;MOL5', null],
      [7, 'T1S78R', '254CA00003', 'SA00002', 12.3, 'TK;TZ/AK;MM', null], [8, 'T2S223', '254CA00004', 'SA00002', 12.34, null, null]])
    // rândul cu serie / șarjă / lungime dar fără indicativ nu dispare tăcut (L12)
    expect(c.sarite).toEqual([{ rand: 9, motiv: 'fără indicativ', serie: '1393', sarja: '2513614', lungime: 9.03, poanson: null }])
  })
  it('un rând cu DOAR poansonul (sau doar lungimea) completat nu e rând gol: e raportat ca sărit', () => {
    const c = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S1', 'S1', 'A', 12, 'P1'], [null, null, null, null, 'P2'], [null, null, null, 7]]) })
    expect(c.randuri).toHaveLength(1)
    expect(c.sarite).toEqual([{ rand: 6, motiv: 'fără indicativ și fără serie (alte celule completate)', serie: null, sarja: null, lungime: null, poanson: 'P2' },
      { rand: 7, motiv: 'fără indicativ și fără serie (alte celule completate)', serie: null, sarja: null, lungime: 7, poanson: null }])
    expect(previzualizeazaLocal(c, { tronsonCod: 'T1' }).avertismente.filter(a => a.cod === 'rand_sarit')).toHaveLength(2)
  })
  it('fără titlu cu tronson → tronson_text null (blocant la previzualizare)', () => {
    const c = citesteCentralizatorIntern({ fisier: 'x.xlsx', foaie: 'Centralizator', rows: intern([['T1S1', 'S1', 'A', 12]], 'Situatie teava montata') })
    expect(c.tronson_text).toBe(null)
    expect(previzualizeazaLocal(c, { tronsonCod: 'T1' }).blocante.map(b => b.cod)).toEqual(['tronson_fisier_lipsa'])
  })
  it('foaia fără antet = necunoscută', () => {
    expect(recunoasteFoaie([['altceva'], ['x', 'y']])).toBe(null)
    expect(citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: [['a']] }).necunoscuta).toBe(true)
  })
  it('antetul cu altă unitate / alt sens („Lungime mm”, „Lungime %”, „Lungime (%)”, „Cant. buc”) nu e formatul cunoscut: foaia nu se recunoaște (refuz, nu presupunerea unității)', () => {
    for (const l of ['Lungime mm', 'Lungime %', 'Lungime (%)', 'Lungime (cm)', 'Lungime totala', 'Lungime m2']) {
      const rows = [['Tronson 1'], [], ['Indicativ sudura', 'Serie unica', 'Sarja', l, 'Poanson'], ['T1S1', 'S1', 'A', 12, 'P']]
      expect(recunoasteFoaie(rows), l).toBe(null); expect(citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows }).necunoscuta, l).toBe(true)
    }
    for (const l of ['Lungime (m)', 'Lungime m', 'Lungime teava', 'Lungime teava (m)', 'LUNGIME  TEAVA   ']) expect(recunoasteFoaie([['Tronson 1'], [], ['Indicativ sudura', 'Serie unica', 'Sarja', l, 'Poanson sudor'], ['T1S1', 'S1', 'A', 12, 'P']]), l).toBe('centralizator_intern')
    for (const c of ['CANT. BUC', 'CANT. (mm)', 'CANT %']) expect(recunoasteFoaie([[...DWG_ANTET.slice(0, 6), c, ...DWG_ANTET.slice(7)], rd(1, 'S1', 'A', 3, 'T1', 0, 'T1S1')]), c).toBe(null)
    expect(recunoasteFoaie([[...DWG_ANTET.slice(0, 6), 'CANT. (m)', ...DWG_ANTET.slice(7)], rd(1, 'S1', 'A', 3, 'T1', 0, 'T1S1')])).toBe('centralizator_dwg')
  })
  it('antet cu două coloane „Indicativ sudura” = ambiguu: nu se alege prima, fișierul nu se citește (problemă → blocant)', () => {
    const rows = [['Tronson 1'], [], ['Indicativ sudura', 'Serie unica', 'Sarja', 'Lungime', 'Poanson', 'Indicativ sudura'], [], ['T1S1', 'S1', 'A', 12, 'P', 'T1S101']]
    const c = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows })
    expect(c.randuri).toEqual([]); expect(c.probleme).toEqual(['antet ambiguu: indicativ (coloanele 1, 6) — fișierul nu se citește'])
    // o coloană cu alt nume („Indicativ sudura actual”) nu e eticheta cunoscută: nu se ia în seamă, nu creează ambiguitate
    expect(citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: [['Tronson 1'], [], ['Indicativ sudura', 'Serie unica', 'Sarja', 'Lungime', 'Poanson', 'Indicativ sudura actual'], ['T1S1', 'S1', 'A', 12, 'P', 'T1S101']] }).randuri.map(r => r.indicativ)).toEqual(['T1S1'])
    expect(previzualizeazaLocal(c, { tronsonCod: 'T1' }).blocante.map(b => b.cod)).toEqual(['fisier', 'tronson_fisier_lipsa'])
  })
  it('titlul cu două tronsoane („Tronson 1 / Tronson 2”) = problemă, fără tronson_text', () => {
    const c = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S1', 'S1', 'A', 12]], 'Schema - Tronson 1 / Tronson 2') })
    expect(c.tronson_text).toBe(null); expect(c.probleme).toEqual(['titlul foii nu spune fără ambiguitate tronsonul: „Schema - Tronson 1 / Tronson 2”'])
    const c12 = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S1', 'S1', 'A', 12]], 'Schema - Tronson 1 / 2') })
    expect(c12.tronson_text).toBe(null); expect(c12.probleme).toEqual(['titlul foii nu spune fără ambiguitate tronsonul: „Schema - Tronson 1 / 2”'])
    expect(previzualizeazaLocal(c12, { tronsonCod: 'T1' }).aplicabil).toBe(false)
    expect(citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S1', 'S1', 'A', 12]], 'Schema - Tronson 1A') }).probleme).toEqual(['titlul foii nu spune fără ambiguitate tronsonul: „Schema - Tronson 1A”'])
    const c2 = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: [['Tronson 1'], ['Lot 2 - Tronson 2'], ['Indicativ sudura', 'Serie unica', 'Sarja', 'Lungime', 'Poanson'], ['T1S1', 'S1', 'A', 12]] })
    expect(c2.tronson_text).toBe(null); expect(c2.probleme).toEqual(['titlul foii numește mai multe tronsoane: T1, T2'])
  })
  it('titlul „Tronson 1+2” / „Tronson 1 %” (desemnare incompletă) nu e acceptat pentru T1, nici cu indicativele celui de-al doilea tratate ca racorduri', () => {
    for (const titlu of ['Tronson 1+2', 'Tronson 1 %']) {
      const c = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S1', 'S1', 'A', 12], ['T2S1', 'S2', 'A', 12]], titlu) })
      expect(c.tronson_text, titlu).toBe(null); expect(c.probleme).toEqual([`titlul foii nu spune fără ambiguitate tronsonul: „${titlu}”`])
      expect(previzualizeazaLocal(c, { tronsonCod: 'T1' }).aplicabil).toBe(false)
    }
  })
  it('celulele cu eroare Excel (#DIV/0! etc.) nu sunt „goale”: rândul e refuzat cu adresa celulei (problemă → blocant)', () => {
    const rows = intern([['T1S1', 'S1', 'A', 12], ['T1S2', 'S2', 'A', { eroare: '#DIV/0!' }], ['T1S3', { eroare: '#REF!' }, 'A', 12]])
    const c = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows })
    expect(c.randuri.map(r => r.indicativ)).toEqual(['T1S1'])
    expect(c.probleme).toEqual(['rândul 6: eroare Excel în lungime (D6: #DIV/0!)', 'rândul 7: eroare Excel în serie (B7: #REF!)'])
    const p = previzualizeazaLocal(c, { tronsonCod: 'T1' })
    expect(p.aplicabil).toBe(false); expect(p.blocante.filter(b => b.cod === 'fisier')).toHaveLength(2)
    // DWG: eroare în TRONSON / POZ. KM — refuz, fără tronson din numele fișierului
    const w = citesteWorkbook({ fisier: 'lansare tronson 3.xlsx', foi: [{ nume: 'y', rows: dwg([rd(1, 'S1', 'A', 12, 0, { eroare: '#N/A' }, 'T3S1'), rd(2, 'S2', 'A', 12, { eroare: '#DIV/0!' }, 0, 'T3S2')]) }] })
    expect(w.randuri).toEqual([]); expect(w.tronson_text).toBe(null)
    expect(w.probleme).toEqual(['rândul 14: eroare Excel în km (I14: #N/A)', 'rândul 15: eroare Excel în tronson (H15: #DIV/0!)', 'coloana TRONSON e goală: tronsonul fișierului nu se poate citi'])
  })
  it('valoarea necitită pe un RACORD (alt tronson) e tot blocant: previzualizarea și constructorul payload-ului au aceeași regulă', () => {
    const c = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S1', 'S1', 'A', 12], ['T2S1', 'S2', 'A', 12.345], ['T1S??', 'S3', 'A', '12,3x']]) })
    const p = previzualizeazaLocal(c, { tronsonCod: 'T1' })
    expect(p.aplicabil).toBe(false)
    expect(p.blocante.map(b => b.cod + '@' + b.rand)).toEqual(['lungime_necitita@6', 'lungime_necitita@7', 'indicativ_necitit@7'])
    expect(() => construiestePayload(c, { fisierSha256: SHA })).toThrow(/necitite/)
    // fără valori necitite racordul trece ca avertisment și payload-ul se construiește
    const c2 = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S1', 'S1', 'A', 12], ['T2S1', 'S2', 'A', 12.34]]) })
    expect(previzualizeazaLocal(c2, { tronsonCod: 'T1' }).aplicabil).toBe(true); expect(construiestePayload(c2, { fisierSha256: SHA }).randuri).toHaveLength(2)
  })
  it('lungimea cu 3 zecimale e necitită (blocant la previzualizare), nu rotunjită', () => {
    const c = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S1', 'S1', 'A', 12.345], ['T1S2', 'S2', 'A', '12,345']]) })
    expect(c.randuri.map(r => r.lungime_m)).toEqual([{ invalid: '12.345' }, { invalid: '12,345' }])
    expect(previzualizeazaLocal(c, { tronsonCod: 'T1' }).blocante.map(b => b.cod + '@' + b.rand)).toEqual(['lungime_necitita@5', 'lungime_necitita@6'])
  })
})

describe('centralizatorul DWG (format beneficiar)', () => {
  const rows = dwg([
    rd(1, '254CA00001', 'SA00001', 12.37, 0, '0+048.97', 'T1S108'), rd(2, '254CA00002', 'SA00001', 12.33, 'T1', '0+061.36', 'T1S107'),
    rd(3, 0, 0, 0, 0, 0, 'T3S1'), rd(4, '254CA00004', 'SA00002', 12.3, 'T1', 0, 'T1S105'), [5, 0, '254CA00009', 'L360', '610X7.1', 'SA00002', 12.3, 'T1', '0+098', 0],
    gol(6), gol(7),
  ])
  it('recunoaște foaia, citește seria / șarja / cantitatea / km / indicativul, tronsonul din coloana TRONSON; 0 = gol', () => {
    expect(recunoasteFoaie(rows)).toBe('centralizator_dwg')
    const c = citesteCentralizatorDwg({ fisier: 'dwg.xlsx', foaie: 'CENTRALIZATOR', rows })
    expect(c.tronson_text).toBe('T1'); expect(c.probleme).toEqual([])
    expect(c.randuri.map(r => [r.rand, r.indicativ, r.serie, r.sarja, r.lungime_m, r.km_m])).toEqual([
      [14, 'T1S108', '254CA00001', 'SA00001', 12.37, 48.97], [15, 'T1S107', '254CA00002', 'SA00001', 12.33, 61.36],
      [16, 'T3S1', null, null, null, null], [17, 'T1S105', '254CA00004', 'SA00002', 12.3, null]])
    // rândul de total și rândul cu serie dar fără indicativ sunt raportate (nu dispar tăcut); rândurile cu 0 peste tot sunt rândurile goale ale formularului
    expect(c.sarite).toEqual([{ rand: 13, motiv: 'rând de total', cant: 1972.43, sarja: null, tronson: null }, { rand: 18, motiv: 'fără indicativ', serie: '254CA00009', sarja: 'SA00002', lungime: 12.3 }])
  })
  it('un rând fără indicativ și serie, dar cu șarjă / tronson / km completate, e raportat ca sărit (nu e rândul gol al formularului) — și TRONSON-ul lui contează la validarea 1', () => {
    const c = citesteCentralizatorDwg({ fisier: 'x', foaie: 'y', rows: dwg([rd(1, 'S1', 'A', 12, 'T1', 0, 'T1S1'), rd(2, 0, 'SARJA2', 0, 'T2', 55, 0), gol(3)]) })
    expect(c.randuri).toHaveLength(1)
    expect(c.sarite).toEqual([{ rand: 13, motiv: 'rând de total', cant: 1972.43, sarja: null, tronson: null }, { rand: 15, motiv: 'fără indicativ și fără serie (completate: sarja, tronson „T2”, km)', cant: null, sarja: 'SARJA2', tronson: 'T2' }])
    expect(c.tronson_text).toBe(null); expect(c.probleme).toEqual(['coloana TRONSON are 2 valori diferite: T1, T2'])
    // TRONSON completat DOAR pe rândul de continuare: nu „coloană goală” → fără tronson din numele fișierului; valoarea necitibilă = problemă
    const doarCont = citesteWorkbook({ fisier: 'lansare tronson 1.xlsx', foi: [{ nume: 'y', rows: dwg([rd(1, 'S1', 'A', 12, 0, 0, 'T1S1'), rd(2, 0, 0, 0, 'T2', 0, 0)]) }] })
    expect(doarCont.tronson_text).toBe('T2'); expect(doarCont.tronson_sursa).toBe('foaie')
    expect(previzualizeazaLocal(doarCont, { tronsonCod: 'T1' }).blocante.map(b => b.cod)).toEqual(['tronson_fisier_diferit'])
    const gresit = citesteWorkbook({ fisier: 'lansare tronson 1.xlsx', foi: [{ nume: 'y', rows: dwg([rd(1, 'S1', 'A', 12, 0, 0, 'T1S1'), rd(2, 0, 0, 0, 'gresit', 0, 0)]) }] })
    expect(gresit.tronson_text).toBe(null); expect(gresit.probleme).toEqual(['coloana TRONSON are valori necitite: gresit (rândul 15)'])
    expect(previzualizeazaLocal(gresit, { tronsonCod: 'T1' }).aplicabil).toBe(false)
  })
  it('un rând cu indicativ se citește oricare ar fi POZ.-ul lui (și „TOTAL …”); TRONSON cu valoare necitită = problemă, fără tronson din numele fișierului', () => {
    const c = citesteCentralizatorDwg({ fisier: 'lansare tronson 3.xlsx', foaie: 'y', rows: dwg([rd('TOTAL 1', 'S1', 'A', 12, 'T3', '0+001', 'T3S1'), rd(2, 'S2', 'A', 12, 'gresit', 0, 'T3S2')]) })
    expect(c.randuri.map(r => r.indicativ)).toEqual(['T3S1', 'T3S2'])
    expect(c.tronson_text).toBe(null); expect(c.probleme).toEqual(['coloana TRONSON are valori necitite: gresit (rândul 15)'])
    const w = citesteWorkbook({ fisier: 'lansare tronson 3.xlsx', foi: [{ nume: 'y', rows: dwg([rd(2, 'S2', 'A', 12, 'gresit', 0, 'T3S2')]) }] })
    expect(w.tronson_text).toBe(null); expect(w.tronson_sursa).toBe(null); expect(w.probleme).toHaveLength(1)
    expect(previzualizeazaLocal(w, { tronsonCod: 'T3' }).blocante.map(b => b.cod)).toEqual(['fisier', 'tronson_fisier_lipsa'])
  })
  it('coloana TRONSON cu două valori → tronson_text null + problemă', () => {
    const c = citesteCentralizatorDwg({ fisier: 'x', foaie: 'y', rows: dwg([rd(1, 'S1', 'A', 12, 'T1', 0, 'T1S1'), rd(2, 'S2', 'A', 12, 'TR2', 0, 'T2S1')]) })
    expect(c.tronson_text).toBe(null); expect(c.probleme).toEqual(['coloana TRONSON are 2 valori diferite: T1, T2'])
  })
  it('citesteWorkbook alege prima foaie recunoscută (IZOMETRIE e desen, nu tabel)', () => {
    const c = citesteWorkbook({ fisier: 'dwg.xlsx', foi: [{ nume: 'IZOMETRIE', rows: [['desen']] }, { nume: 'CENTRALIZATOR', rows }] })
    expect(c.format).toBe('centralizator_dwg'); expect(c.foaie).toBe('CENTRALIZATOR'); expect(c.tronson_sursa).toBe('foaie')
    expect(citesteWorkbook({ fisier: 'x', foi: [{ nume: 'L1', rows: [['legenda']] }] })).toMatchObject({ necunoscuta: true, foi: ['L1'] })
  })
  it('coloana TRONSON goală: tronsonul vine din numele fișierului (spus ca avertisment), altfel rămâne blocant', () => {
    const fara = dwg([rd(1, 'S1', 'A', 12, 0, 0, 'T3S1'), rd(2, 'S2', 'A', 12, 0, 0, 'T3S2')])
    expect(tronsonDinNumeFisier('30-GAZ-CTG1-DWG-00036 -rev.2 Centralizator schema de montaj inainte de lansare tronson 3 .xlsx')).toBe(3)
    expect(tronsonDinNumeFisier('30_GAZ_CTG1_DWG_00068_REV.1_Centralizator Schema de montaj Inainte de lansare_Tr.1 COMPLET (final).xlsx')).toBe(1)
    expect(tronsonDinNumeFisier('Centralizator lansare.xlsx')).toBe(null)
    const c = citesteWorkbook({ fisier: 'lansare tronson 3.xlsx', foi: [{ nume: 'CENTRALIZATOR', rows: fara }] })
    expect(c.tronson_text).toBe('T3'); expect(c.tronson_sursa).toBe('nume_fisier'); expect(c.probleme).toEqual([])
    const p = previzualizeazaLocal(c, { tronsonCod: 'T3' })
    expect(p.aplicabil).toBe(true); expect(p.avertismente.map(a => a.cod)).toEqual(['rand_sarit', 'tronson_din_nume_fisier'])   // rândul de total e raportat, nu șters
    const c2 = citesteWorkbook({ fisier: 'centralizator.xlsx', foi: [{ nume: 'CENTRALIZATOR', rows: fara }] })
    expect(c2.tronson_text).toBe(null)
    expect(previzualizeazaLocal(c2, { tronsonCod: 'T3' }).blocante.map(b => b.cod)).toEqual(['fisier', 'tronson_fisier_lipsa'])
  })
})

// formatul de km al centralizatoarelor beneficiarului (DWG_00145, T2): celula = metri, afișată „2+009.03”; valorile așteptate sunt scrise de mână (L25)
describe('formatul numeric de km „0\\+000.00” (coloana POZ. KM)', () => {
  const KM = '0\\+000.00'
  const scrieCiteste = async ws => {
    const XLSX = await import('xlsx-js-style')
    const { OPTIUNI_CITIRE } = await import('./izoImportSuduriDosar.js')
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'CENTRALIZATOR')
    return randuriDinFoaie(XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array', ...OPTIUNI_CITIRE }).Sheets.CENTRALIZATOR, XLSX.utils, XLSX.SSF)
  }
  it('registru construit în memorie ca DWG_00145 (POZ. KM cu formatul km, formule cumulative cu rezultat): km citit în metri, previzualizarea fără blocante', async () => {
    const XLSX = await import('xlsx-js-style')
    const ws = XLSX.utils.aoa_to_sheet(dwg([
      rd(1, 'S1', 'A', 9.03, 'TRONSON 2', '2+000', 'T2S1'), rd(2, 'S2', 'A', 12.34, 'TRONSON 2', 2009.03, 'T2S2'),
      rd(3, 'S3', 'A', 7.99, 'TRONSON 2', 2017.02, 'T2S3'), rd(4, 'S4', 'A', 12.3, 'TRONSON 2', 48.97, 'T2S4R'),
    ]))
    ws.I14.z = KM; ws.I15.z = KM; ws.I16.z = KM; ws.I17.z = KM; ws.I16.f = 'I15+G16'   // I14 e text „2+000” (ca în fișier), I16 formulă cu rezultat memorat
    const rows = await scrieCiteste(ws)
    expect(rows[13][8]).toBe('2+000')
    expect(rows[14][8]).toEqual({ numar: 2009.03, text: '2+009.03', km: true })
    expect(rows[15][8]).toEqual({ numar: 2017.02, text: '2+017.02', km: true })
    expect(rows[16][8]).toEqual({ numar: 48.97, text: '0+048.97', km: true })   // sub 1 000 m: redarea Excel „0+048.97” (biblioteca afișează „+48.97”)
    const c = citesteWorkbook({ fisier: '30_GAZ_CTG1_DWG_00145_Pachet de probe Tronson 2.xlsx', foi: [{ nume: 'CENTRALIZATOR', rows }] })
    expect(c.probleme).toEqual([]); expect(c.tronson_text).toBe('T2')
    expect(c.randuri.map(r => [r.rand, r.indicativ, r.lungime_m, r.km_m])).toEqual([[14, 'T2S1', 9.03, 2000], [15, 'T2S2', 12.34, 2009.03], [16, 'T2S3', 7.99, 2017.02], [17, 'T2S4R', 12.3, 48.97]])
    const p = previzualizeazaLocal(c, { tronsonCod: 'T2' })
    expect(p.blocante).toEqual([]); expect(p.aplicabil).toBe(true); expect(p.numar).toMatchObject({ total: 4, refaceri: 1 })
    expect(construiestePayload(c, { fisierSha256: SHA }).randuri.map(r => r.km_m)).toEqual([2000, 2009.03, 2017.02, 48.97])
  })
  it('variantele „0\\+000”, „0\\+000.0”, „0"+"000.00”: acceptate doar când afișarea arată exact valoarea; negativ / zecimale ascunse = eroare', async () => {
    const XLSX = await import('xlsx-js-style')
    const ws = XLSX.utils.aoa_to_sheet([[2009, 2009.03, 2009.5, 2009.03, 12345.6, 2009.035, -5, 2017.0200000000002, 0]])
    ws.A1.z = '0\\+000'; ws.B1.z = '0\\+000'; ws.C1.z = '0\\+000.0'; ws.D1.z = '0\\+000.0'; ws.E1.z = '0"+"000.00'; ws.F1.z = KM; ws.G1.z = KM; ws.H1.z = KM; ws.I1.z = KM
    const r = randuriDinFoaie(ws, XLSX.utils, XLSX.SSF)[0]
    expect(r[0]).toEqual({ numar: 2009, text: '2+009', km: true })
    expect(r[1]).toEqual({ eroare: 'format km „0\\+000”: valoarea 2009.03 are mai multe zecimale decât afișează formatul' })
    expect(r[2]).toEqual({ numar: 2009.5, text: '2+009.5', km: true })
    expect(r[3]).toEqual({ eroare: 'format km „0\\+000.0”: valoarea 2009.03 are mai multe zecimale decât afișează formatul' })
    expect(r[4]).toEqual({ numar: 12345.6, text: '12+345.60', km: true })
    expect(r[5]).toEqual({ eroare: 'format km „0\\+000.00”: valoarea 2009.035 are mai multe zecimale decât afișează formatul' })
    expect(r[6]).toEqual({ eroare: 'format km „0\\+000.00”: valoare negativă sau nenumerică' })
    expect(r[7]).toEqual({ numar: 2017.0200000000002, text: '2+017.02', km: true }); expect(kmDinText(r[7])).toBe(2017.02)   // zgomotul de virgulă mobilă al formulelor
    expect(r[8]).toEqual({ numar: 0, text: '0+000.00', km: true }); expect(kmDinText(r[8])).toBe(null)   // 0 = necompletat (convenția formularului)
    // după scriere + recitire, cu textul afișat regenerat de bibliotecă: același rezultat
    const re = await scrieCiteste(ws)
    expect(re[0][0]).toEqual(r[0]); expect(re[0][2]).toEqual(r[2]); expect(re[0][4]).toEqual(r[4]); expect(re[0][7]).toEqual(r[7])
    expect(re[0][1].eroare).toBe('format km „0\\+000” (afișat 2+009): valoarea 2009.03 are mai multe zecimale decât afișează formatul')
    expect(re[0][5].eroare).toBe('format km „0\\+000.00” (afișat 2+009.04): valoarea 2009.035 are mai multe zecimale decât afișează formatul')
  })
  it('afișarea care nu corespunde valorii = eroare; formula fără rezultat rămâne eroare; formele vecine (3 zecimale, secțiuni, culori, unități) rămân refuzate', async () => {
    const XLSX = await import('xlsx-js-style')
    const ws = XLSX.utils.aoa_to_sheet([[2009.03, 2009.03, 2009.03, 2009.03, 2009.03, 2009.03, 2009.03]])
    ws.A1.w = '2+009.04'; ws.A1.z = KM
    ws.B1 = { t: 'z', f: 'I15+G16', z: KM }
    ws.C1.z = '0\\+000.000'; ws.D1.z = '00\\+000.00'; ws.E1.z = '0\\+000.00;'; ws.F1.z = '[Red]0\\+000.00'; ws.G1.z = '0\\+000.00" m"'
    const r = randuriDinFoaie(ws, XLSX.utils, XLSX.SSF)[0]
    expect(r[0]).toEqual({ eroare: 'format km „0\\+000.00” (afișat 2+009.04): afișarea nu corespunde valorii 2009.03' })
    expect(r[1]).toEqual({ eroare: 'formulă fără rezultat (=I15+G16)' })
    expect(r.slice(2).map(x => x.eroare)).toEqual(['format „0\\+000.000”', 'format „00\\+000.00”', 'format „0\\+000.00;”', 'format „[Red]0\\+000.00”', 'format „0\\+000.00" m"”'])
  })
  it('domeniul km (Jakarinos r1): peste 9999+999.99 precizia se pierde → eroare, nu km rotunjit; afișarea cu semn / text = eroare', async () => {
    const XLSX = await import('xlsx-js-style')
    const ws = XLSX.utils.aoa_to_sheet([[100000000000000.03, 9999999.99, 10000000, 2009.03, 2009.03]])
    ws.A1.z = KM; ws.B1.z = KM; ws.C1.z = KM; ws.D1.z = KM; ws.D1.w = '-2+009.03'; ws.E1.z = KM; ws.E1.w = '2+009.03 m'
    const r = randuriDinFoaie(ws, XLSX.utils, XLSX.SSF)[0]
    expect(r[0]).toEqual({ eroare: 'format km „0\\+000.00”: valoarea 100000000000000.03 e în afara domeniului (cel mult 9999999.99 m)' })
    expect(r[1]).toEqual({ numar: 9999999.99, text: '9999+999.99', km: true }); expect(kmDinText(r[1])).toBe(9999999.99)
    expect(r[2]).toEqual({ eroare: 'format km „0\\+000.00”: valoarea 10000000 e în afara domeniului (cel mult 9999999.99 m)' })
    expect(r[3]).toEqual({ eroare: 'format km „0\\+000.00” (afișat -2+009.03): afișarea nu corespunde valorii 2009.03' })
    expect(r[4]).toEqual({ eroare: 'format km „0\\+000.00” (afișat 2+009.03 m): afișarea nu corespunde valorii 2009.03' })
    // afișarea se compară pe componente (Jakarinos r2): separatorii mutați / zecimalele lipsă = altă valoare → eroare; forma bibliotecii sub 1 000 m trece
    const celula = (v, w) => randuriDinFoaie({ '!ref': 'A1', A1: { t: 'n', v, z: KM, w } }, XLSX.utils, XLSX.SSF)[0][0]
    for (const w of ['20+09.03', '2+00903', '2+9.03', '02+009.03', '2+009.030', '2+009.3', '+2009.03', '2009.03', '2+009,03', '2+009.03+'])
      expect(celula(2009.03, w), w).toEqual({ eroare: `format km „0\\+000.00” (afișat ${w}): afișarea nu corespunde valorii 2009.03` })
    expect(celula(2009.03, '2+009.03')).toEqual({ numar: 2009.03, text: '2+009.03', km: true })
    expect(celula(48.97, '+48.97')).toEqual({ numar: 48.97, text: '0+048.97', km: true }); expect(celula(48.97, '0+048.97')).toEqual({ numar: 48.97, text: '0+048.97', km: true })
    expect(celula(48.97, '+4.897')).toEqual({ eroare: 'format km „0\\+000.00” (afișat +4.897): afișarea nu corespunde valorii 48.97' })
    expect(celula(48.97, '+048.9')).toEqual({ eroare: 'format km „0\\+000.00” (afișat +048.9): afișarea nu corespunde valorii 48.97' })
    // după scriere + recitire (afișarea regenerată de bibliotecă): tot eroare, iar rândul DWG nu ajunge în payload
    const re = (await scrieCiteste(ws))[0]
    expect(re[0].eroare).toMatch(/^format km „0\\\+000\.00” \(afișat [^)]*\): valoarea 100000000000000\.03 e în afara domeniului/)
    const c = citesteCentralizatorDwg({ fisier: 'x', foaie: 'y', rows: dwg([rd(1, 'S1', 'A', 12, 'T2', re[0], 'T2S1')]) })
    expect(c.randuri).toEqual([]); expect(c.probleme[0]).toMatch(/^rândul 14: eroare Excel în km \(I14: format km/)
    // același domeniu pe numărul brut (orice format) — regula comună kmDinText / numar2: necitit, nu rotunjit
    expect(kmDinText(100000000000000.03)).toEqual({ invalid: '100000000000000.03' }); expect(kmDinText(10000000)).toEqual({ invalid: '10000000' }); expect(kmDinText(9999999.99)).toBe(9999999.99)
    expect(numar2(1000000)).toEqual({ invalid: '1000000' }); expect(numar2(999999.99)).toBe(999999.99)
  })
  it('celula cu format de km în ORICE altă coloană citită (CANT., SERIE, TRONSON, lungimea schemei interne) = eroare pe rând, ca înainte', () => {
    const kmc = (numar, text) => ({ numar, text, km: true })
    const c = citesteCentralizatorDwg({ fisier: 'x', foaie: 'y', rows: dwg([rd(1, 'S1', 'A', kmc(12.37, '0+012.37'), 'T2', kmc(2009.03, '2+009.03'), 'T2S1'), rd(2, kmc(123, '0+123'), 'A', 12, 'T2', 0, 'T2S2'), rd(3, 'S3', 'A', 12, kmc(2, '0+002'), 0, 'T2S3')]) })
    expect(c.randuri).toEqual([])
    expect(c.probleme).toEqual([
      'rândul 14: eroare Excel în cant (G14: format km (afișat 0+012.37) în afara coloanei POZ. KM)',
      'rândul 15: eroare Excel în serie (C15: format km (afișat 0+123) în afara coloanei POZ. KM)',
      'rândul 16: eroare Excel în tronson (H16: format km (afișat 0+002) în afara coloanei POZ. KM)',
      'coloana TRONSON e goală: tronsonul fișierului nu se poate citi'])
    expect(previzualizeazaLocal(c, { tronsonCod: 'T2' }).aplicabil).toBe(false)
    const i = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S1', 'S1', 'A', kmc(12.37, '0+012.37'), 'P']]) })
    expect(i.randuri).toEqual([]); expect(i.probleme).toEqual(['rândul 5: eroare Excel în lungime (D5: format km (afișat 0+012.37) în afara coloanei POZ. KM)'])
    expect(numar2(kmc(12.37, '0+012.37'))).toEqual({ invalid: 'format km 0+012.37' })   // plasa: o poziție km nu e o lungime
  })
})

describe('previzualizarea locală (aceleași reguli ca serverul, fără bază)', () => {
  const citire = () => citesteCentralizatorIntern({ fisier: 'schema.xlsx', foaie: 'Centralizator', rows: intern([
    ['T1S108', '254CA00001', 'SA00001', 12.37, 'P1'], ['T1S78R', '254CA00003', 'SA00002', 12.3, 'P2'], ['T1S77', null, 'SA00002', 12.3, 'P2'], ['T2S223', '254CA00004', 'SA00002', 12.34]]) })
  it('identitatea: R = remediere scoasă din cheie; racordul altui tronson = avertisment, sărit; fără serie = avertisment', () => {
    const p = previzualizeazaLocal(citire(), { tronsonCod: 'T1' })
    expect(p.aplicabil).toBe(true); expect(p.tronson_nr).toBe(1)
    expect(p.randuri.map(r => [r.cheie, r.refacuta, r.remediere, r.stare])).toEqual([['T1S108', false, 0, 'ok'], ['T1S78', true, 1, 'ok'], ['T1S77', false, 0, 'ok'], [null, false, 0, 'racord']])
    expect(p.avertismente.map(a => a.cod + '@' + a.rand)).toEqual(['fara_serie@7', 'racord_alt_tronson@8'])
    expect(p.numar).toEqual({ total: 3, refaceri: 1, racorduri: 1, remedieri_numerotate: 0, fara_serie: 1, sarite: 0, blocante: 0 })
  })
  it('remedierea numerotată (R2, R3…; spec v1.3 D1): rândul merge la server cu avertisment local, nu e identitate fantomă și nu e blocant local', () => {
    // sufixul se termină în R<cifră> după normalizarea legacy: R2, /R2, AR3 și R1 (R0 / R1 nu sunt în convenție — serverul v2 le refuză ca necitite)
    const c = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S5', 'A', 'S', 12], ['T1S5R2', 'B', 'S', 12], ['T1S6/R2', 'C', 'S', 12], ['T1S7AR3', 'D', 'S', 12], ['T1S8R1', 'E', 'S', 12], ['T1S9R', 'F', 'S', 12]]) })
    const p = previzualizeazaLocal(c, { tronsonCod: 'T1' })
    expect(p.aplicabil).toBe(true); expect(p.blocante).toEqual([])
    expect(p.randuri.map(r => [r.indicativ, r.stare, r.cheie, r.refacuta, r.remediere])).toEqual([
      ['T1S5', 'ok', 'T1S5', false, 0], ['T1S5R2', 'remediere', null, false, 0], ['T1S6/R2', 'remediere', null, false, 0], ['T1S7AR3', 'remediere', null, false, 0],
      ['T1S8R1', 'remediere', null, false, 0], ['T1S9R', 'ok', 'T1S9', true, 1]])
    expect(p.avertismente.map(a => a.cod + '@' + a.rand)).toEqual(['remediere_numerotata@6', 'remediere_numerotata@7', 'remediere_numerotata@8', 'remediere_numerotata@9'])
    expect(p.avertismente[0].detaliu).toMatch(/T1S5R2: remediere numerotată/); expect(p.avertismente[0].detaliu).toMatch(/20270120a/)
    // T1S5 + T1S5R2 NU e dublură locală (dedup-ul pe identitatea reală îl face serverul: indicativ_dublat cu v2, remediere_numerotata cu v1)
    expect(p.numar).toEqual({ total: 2, refaceri: 1, racorduri: 0, remedieri_numerotate: 4, fara_serie: 0, sarite: 0, blocante: 0 })
    // payload-ul le trimite neschimbate (indicativul brut)
    expect(construiestePayload(c, { fisierSha256: 'a'.repeat(64) }).randuri.map(r => r.indicativ)).toEqual(['T1S5', 'T1S5R2', 'T1S6/R2', 'T1S7AR3', 'T1S8R1', 'T1S9R'])
    // un fișier DOAR cu remedieri numerotate nu e „fără rânduri” (serverul decide)
    const c2 = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S5R2', 'B', 'S', 12]]) })
    expect(previzualizeazaLocal(c2, { tronsonCod: 'T1' }).blocante).toEqual([])
    expect(etichetaRemediere(0)).toBe(''); expect(etichetaRemediere(1)).toBe('R'); expect(etichetaRemediere(2)).toBe('R2'); expect(etichetaRemediere(null)).toBe(''); expect(etichetaRemediere('2')).toBe('')
  })
  it('validarea 1: tronsonul ales ≠ tronsonul din fișier = blocant (și toate indicativele devin „alt tronson”); codul tronsonului fără număr = blocant; „TR 1 FOD” = 1 ca pe server', () => {
    expect(previzualizeazaLocal(citire(), { tronsonCod: 'TR2' }).blocante.map(b => b.cod)).toEqual(['tronson_fisier_diferit', 'foaie_alt_tronson'])
    expect(previzualizeazaLocal(citire(), { tronsonCod: 'FOD' }).blocante.map(b => b.cod)).toEqual(['tronson_fara_numar'])
    const p = previzualizeazaLocal(citire(), { tronsonCod: 'TR 1 FOD' })
    expect(p.tronson_nr).toBe(1); expect(p.aplicabil).toBe(true)
  })
  it('duplicatele (și R față de bază), indicativul necitit, km / lungime necitite, > 2 racorduri = blocante', () => {
    const c = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S5', 'A', 'S', 12], ['T1S5R', 'B', 'S', 12], ['T1S??', 'C', 'S', 12], ['T1S6', 'D', 'S', '12,3x'],
      ['T2S1', 'E', 'S', 12], ['T2S2', 'F', 'S', 12], ['T2S3', 'G', 'S', 12]]) })
    const p = previzualizeazaLocal(c, { tronsonCod: 'T1' })
    expect(p.aplicabil).toBe(false)
    expect(p.blocante.map(b => b.cod + '@' + (b.rand ?? '-'))).toEqual(['indicativ_dublat@6', 'indicativ_necitit@7', 'lungime_necitita@8', 'foaie_alt_tronson@-'])
    expect(p.randuri.find(r => r.rand === 8).lungime_m).toEqual({ invalid: '12,3x' })
  })
  it('foaia necunoscută și fișierul fără rânduri ale tronsonului = blocante', () => {
    expect(previzualizeazaLocal({ necunoscuta: true, probleme: ['nicio foaie'], randuri: [], sarite: [] }, { tronsonCod: 'T1' }).blocante[0].cod).toBe('foaie_necunoscuta')
    const c = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T2S1', 'A', 'S', 12]]) })
    expect(previzualizeazaLocal(c, { tronsonCod: 'T1' }).blocante.map(b => b.cod)).toEqual(['fara_randuri'])
  })
  it('peste plafon = blocant', () => {
    const multe = Array.from({ length: MAX_RANDURI + 1 }, (_, i) => [`T1S${i + 1}`, `S${i}`, 'A', 12])
    expect(previzualizeazaLocal(citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern(multe) }), { tronsonCod: 'T1' }).blocante.map(b => b.cod)).toEqual(['prea_multe_randuri'])
  })
})

describe('payload-ul pentru server', () => {
  it('poartă formatul, fișierul, foaia, amprenta, tronsonul din fișier și rândurile cu toate câmpurile (null unde lipsesc)', () => {
    const c = citesteCentralizatorIntern({ fisier: 'schema.xlsx', foaie: 'Centralizator', rows: intern([['T1S108', '254CA00001', 'SA00001', 12.37, 'P1'], ['T1S107', null, null, null, null]]) })
    const p = construiestePayload(c, { fisierSha256: SHA })
    expect(p).toEqual({ format: 'centralizator_intern', fisier: 'schema.xlsx', foaie: 'Centralizator', fisier_sha256: SHA, tronson_text: 'T1', randuri: [
      { rand: 5, indicativ: 'T1S108', serie: '254CA00001', sarja: 'SA00001', lungime_m: 12.37, poanson: 'P1', km_m: null, data_sudura: null },
      { rand: 6, indicativ: 'T1S107', serie: null, sarja: null, lungime_m: null, poanson: null, km_m: null, data_sudura: null }] })
  })
  it('refuză fără amprentă, cu valori necitite sau foaie necunoscută', () => {
    const c = citesteCentralizatorIntern({ fisier: 'x', foaie: 'y', rows: intern([['T1S1', 'A', 'S', 'abc']]) })
    expect(() => construiestePayload(c, { fisierSha256: 'abc' })).toThrow(/amprenta/)
    expect(() => construiestePayload(c, { fisierSha256: SHA })).toThrow(/necitite/)
    expect(() => construiestePayload({ necunoscuta: true }, { fisierSha256: SHA })).toThrow(/recunoscut/)
  })
})

describe('erorile RPC', () => {
  it('clasifică pe SQLSTATE; rețeaua = necunoscut (nu eșec)', () => {
    expect(mapeazaEroareDosar({ code: '23505', message: 'izo_dosar: sursa_deja_importata:17' }, 409)).toMatchObject({ tip: 'sursa_dublura', id: 17 })
    expect(mapeazaEroareDosar({ code: '23505', message: 'izo_dosar: import_id x exista deja cu alt continut' }, 409).tip).toBe('cheie_dublura')
    expect(mapeazaEroareDosar({ code: '42501', message: 'x' }, 403).tip).toBe('drept')
    expect(mapeazaEroareDosar({ code: '22023', message: 'izo_dosar: previzualizarea are 1 blocante' }, 400).mesaj).toBe('previzualizarea are 1 blocante')
    expect(mapeazaEroareDosar({ code: '40001', message: 'x' }, 400).tip).toBe('concurenta')
    expect(mapeazaEroareDosar({ code: 'PGRST202', message: 'x' }, 404).tip).toBe('lipsa_rpc')
    expect(mapeazaEroareDosar({ message: 'Failed to fetch' }).tip).toBe('necunoscut')
    // FĂRĂ status HTTP = necunoscut, oricare ar fi codul din corp (un refuz al funcției vine mereu cu 4xx de la PostgREST)
    expect(mapeazaEroareDosar({ code: '22023', message: 'x' }).tip).toBe('necunoscut'); expect(mapeazaEroareDosar({ code: 'XX000', message: 'x' }).tip).toBe('necunoscut')
    expect(mapeazaEroareDosar({ code: '', message: 'x' }, 503).tip).toBe('necunoscut')
    expect(mapeazaEroareDosar({ message: 'x' }, 0).tip).toBe('necunoscut')
    // orice 4xx e CERT, și fără cod SQLSTATE, și cu „timeout” în mesaj (L05): nu se reîncearcă cu aceeași cheie
    expect(mapeazaEroareDosar({ message: 'Bad request' }, 400).tip).toBe('alta')
    expect(mapeazaEroareDosar({ code: 'XX000', message: 'statement timeout' }, 400).tip).toBe('alta')
    expect(mapeazaEroareDosar({ message: 'Bad request', status: 404 }).tip).toBe('alta')
    // transportul întâi: 5xx / 0 cu un cod SQLSTATE în corp (gateway, timeout) = tot necunoscut, nu refuz cert
    expect(mapeazaEroareDosar({ code: '22023', message: 'bad' }, 503).tip).toBe('necunoscut')
    expect(mapeazaEroareDosar({ code: '42501', message: 'bad' }, 0).tip).toBe('necunoscut')
    expect(mapeazaEroareDosar(null)).toBe(null)
  })
  it('forma rezultatului aplicării: import_id întreg (fără coerciție), duplicat boolean, numărători; altceva = nedovedit', () => {
    const ok = { import_id: 7, duplicat: false, numar: { total: 3, adaugate: 3, modificate: 0, neschimbate: 0, disparute: 0 } }
    expect(aplicareAreForma(ok)).toBe(true); expect(aplicareAreForma({ ...ok, import_id: '7' })).toBe(true)
    expect(aplicareAreForma({})).toBe(false); expect(aplicareAreForma(null)).toBe(false); expect(aplicareAreForma({ ...ok, duplicat: 'false' })).toBe(false)
    expect(aplicareAreForma({ ...ok, numar: { adaugate: 3 } })).toBe(false); expect(aplicareAreForma({ ...ok, import_id: null })).toBe(false)
    for (const id of [[], {}, '', '0', 0, -1, 1.5, '7a', true]) expect(aplicareAreForma({ ...ok, import_id: id }), String(id)).toBe(false)
  })
  it('forma planului: toată forma folosită de ecran (aplicabil, amprenta hex 64, listele, numărătorile), nu doar amprenta', () => {
    const numar = { total: 0, adaugate: 0, modificate: 0, neschimbate: 0, disparute: 0, nerezolvate: 0, racorduri: 0, blocante: 0 }
    const p = { aplicabil: true, randuri: [], blocante: [], avertismente: [], disparute: [], numar, amprenta: 'f'.repeat(64) }
    expect(planAreForma(p)).toBe(true)
    expect(planAreForma({ ...p, amprenta: 'F'.repeat(64) })).toBe(false)
    expect(planAreForma({ ...p, amprenta: 'f'.repeat(63) })).toBe(false)
    expect(planAreForma({ aplicabil: true, randuri: [], amprenta: 'a'.repeat(64) })).toBe(false)   // fără numar / liste: afișarea ar pica
    expect(planAreForma({ ...p, numar: { ...numar, adaugate: '3' } })).toBe(false)
    expect(planAreForma({ ...p, disparute: null })).toBe(false)
    expect(planAreForma({ ...p, aplicabil: 'true' })).toBe(false)
    expect(planAreForma(null)).toBe(false)
    // și elementele listelor: un rând null / cu schimbari care nu e listă / o blocantă fără cod ar pica afișarea
    const rand = { rand: 5, indicativ: 'T1S1', operatie: 'adaugata', schimbari: [], poz_km_m: null, remediere: 0 }
    expect(planAreForma({ ...p, randuri: [rand] })).toBe(true)
    // remediere (contractul r7: numărul remedierii, întreg 0..9) e câmp OBLIGATORIU și prezent: absent / null / text / zecimal / peste 9 = formă refuzată
    for (const ok of [0, 1, 2, 9]) expect(planAreForma({ ...p, randuri: [{ ...rand, remediere: ok }] })).toBe(true)
    for (const rau of [null, '2', 2.5, 10, -1, undefined]) expect(planAreForma({ ...p, randuri: [{ ...rand, remediere: rau }] })).toBe(false)
    const faraRem = { ...rand }; delete faraRem.remediere
    expect(planAreForma({ ...p, randuri: [faraRem] })).toBe(false)
    expect(planAreForma({ ...p, randuri: [rand, faraRem] })).toBe(false)
    expect(planAreForma({ ...p, randuri: [null] })).toBe(false)
    expect(planAreForma({ ...p, randuri: [{ ...rand, schimbari: 'poanson' }] })).toBe(false)
    expect(planAreForma({ ...p, blocante: [{ detaliu: 'x' }] })).toBe(false)
    expect(planAreForma({ ...p, disparute: [{ sudura_id: 1 }] })).toBe(false)
    // câmpurile randate au tipul lor: un obiect într-un câmp text / număr ar pica randarea
    expect(planAreForma({ ...p, randuri: [{ ...rand, serie: { bad: 1 } }] })).toBe(false)
    expect(planAreForma({ ...p, randuri: [{ ...rand, lungime_m: '12' }] })).toBe(false)
    expect(planAreForma({ ...p, randuri: [{ ...rand, schimbari: [{}] }] })).toBe(false)
    expect(planAreForma({ ...p, blocante: [{ cod: 'x', detaliu: { a: 1 } }] })).toBe(false)
    expect(planAreForma({ ...p, randuri: [{ ...rand, serie: null, lungime_m: 12.3, km_m: null, teava_id: 9, cheie: 'T1S1', legatura: 'teava', refacuta: false }] })).toBe(true)
    // poz_km_m (km-ul țevii legate, întreg sau null — singurul km stocat, pe executie_tevi) lângă km_m din schemă (doar comparat): câmp OBLIGATORIU al
    // contractului r4 — proprietatea ABSENTĂ (server vechi) = formă refuzată, `null` explicit = poziție necunoscută legitimă; zecimal / text / undefined = refuz
    expect(planAreForma({ ...p, randuri: [{ ...rand, km_m: 48.97, poz_km_m: 48 }] })).toBe(true)
    expect(planAreForma({ ...p, randuri: [{ ...rand, km_m: 48.97, poz_km_m: null }] })).toBe(true)
    expect(planAreForma({ ...p, randuri: [{ ...rand, poz_km_m: 0 }] })).toBe(true)
    expect(planAreForma({ ...p, randuri: [{ ...rand, poz_km_m: 48.5 }] })).toBe(false)
    expect(planAreForma({ ...p, randuri: [{ ...rand, poz_km_m: '48' }] })).toBe(false)
    expect(planAreForma({ ...p, randuri: [{ ...rand, poz_km_m: undefined }] })).toBe(false)
    const faraPoz = { ...rand }; delete faraPoz.poz_km_m
    expect(planAreForma({ ...p, randuri: [faraPoz] })).toBe(false)
    expect(planAreForma({ ...p, randuri: [rand, faraPoz] })).toBe(false)
    // valorile enumerate (operatie, legatura) doar din listele contractului: un text străin („__proto__”, „stearsa”) = formă refuzată
    expect(planAreForma({ ...p, randuri: [{ ...rand, operatie: '__proto__' }] })).toBe(false)
    expect(planAreForma({ ...p, randuri: [{ ...rand, operatie: 'stearsa' }] })).toBe(false)
    expect(planAreForma({ ...p, randuri: [{ ...rand, legatura: '__proto__' }] })).toBe(false)
    expect(planAreForma({ ...p, randuri: [{ ...rand, legatura: 'fara_serie' }] })).toBe(true)
  })
})

// ════ mai multe fișiere pe același tronson (02.12.2026): forme SINTETICE (coduri inventate); valorile așteptate sunt scrise de mână din regula de
// compunere (rândul din payload = k·100000 + rândul din fișierul k; sursa = SHA-256 al manifestului canonic, calculat aici independent cu node:crypto)
describe('mai multe fișiere pe același tronson (compuneCitiri)', () => {
  const SHA1 = '1'.repeat(64), SHA2 = '2'.repeat(64), SHA3 = '3'.repeat(64)
  // un rând al centralizatorului intern: indicativ, serie, șarjă, lungime, poanson
  const ri = (ind, serie = 'S-' + ind) => [ind, serie, 'SA1', 12.3, 'P1', '', '']
  // datele încep pe rândul 5 al foii (intern): primul rând de date = rândul 5
  const fis = (nume, sha, randuri, titlu = 'Situatie teava montata - Tronson 3 Lot 1', foaie = 'CENTRALIZATOR') =>
    ({ nume, sha256: sha, citire: citesteWorkbook({ fisier: nume, foi: [{ nume: foaie, rows: intern(randuri, titlu) }] }) })
  const asteptatSursa = linii => createHash('sha256').update(['izo_dosar_compus_v1', ...[...linii].sort()].join('\n'), 'utf8').digest('hex')

  it('un singur fișier: citirea lui NEATINSĂ (același obiect), previzualizarea fără poziții „Fk” și fără numărători pe fișier', () => {
    const a = fis('a.xlsx', SHA1, [ri('T3S1'), ri('T3S2')])
    expect(compuneCitiri([a])).toBe(a.citire)
    const p = previzualizeazaLocal(compuneCitiri([a]), { tronsonCod: 'T3' })
    expect(p.aplicabil).toBe(true); expect(p.numar.pe_fisier).toBeUndefined(); expect(p.avertismente.some(m => 'poz' in m)).toBe(false)
    expect(construiestePayload(compuneCitiri([a]), { fisierSha256: SHA1 }).randuri.map(r => r.rand)).toEqual([5, 6])
    expect(() => compuneCitiri([])).toThrow(/niciun fișier/)
  })

  it('două fișiere fără suprapunere: o singură citire, rândurile F1:r / F2:r, sursa compusă, payload-ul contractului', async () => {
    const a = fis('T3 FINAL 1.xlsx', SHA1, [ri('T3S1'), ri('T3S2')]), b = fis('T3 FINAL 2.xlsx', SHA2, [ri('T3S3'), ri('T3S4', null)])
    const c = compuneCitiri([a, b])
    expect(c.probleme).toEqual([]); expect(c.format).toBe('centralizator_intern'); expect(c.tronson_text).toBe('T3')
    expect(c.fisier).toBe('T3 FINAL 1.xlsx | T3 FINAL 2.xlsx'); expect(c.foaie).toBe('CENTRALIZATOR | CENTRALIZATOR')
    expect(c.randuri.map(r => [r.rand, r.fisier_k, r.rand_fisier, r.indicativ])).toEqual([[100005, 1, 5, 'T3S1'], [100006, 1, 6, 'T3S2'], [200005, 2, 5, 'T3S3'], [200006, 2, 6, 'T3S4']])
    expect(c.compus.fisiere.map(f => [f.k, f.nume, f.sha256, f.randuri])).toEqual([[1, 'T3 FINAL 1.xlsx', SHA1, 2], [2, 'T3 FINAL 2.xlsx', SHA2, 2]])
    const p = previzualizeazaLocal(c, { tronsonCod: 'T3' })
    expect(p.aplicabil).toBe(true); expect(p.numar.total).toBe(4)
    expect(p.numar.pe_fisier).toEqual([{ k: 1, nume: 'T3 FINAL 1.xlsx', suduri: 2, remedieri: 0, racorduri: 0, sarite: 0, blocante: 0 }, { k: 2, nume: 'T3 FINAL 2.xlsx', suduri: 2, remedieri: 0, racorduri: 0, sarite: 0, blocante: 0 }])
    expect(p.avertismente).toEqual([{ cod: 'fara_serie', rand: 200006, detaliu: 'T3S4', poz: 'F2:6' }])
    const sursa = await amprentaCompusa([a, b])
    expect(sursa).toBe(asteptatSursa([`${SHA1}\tCENTRALIZATOR`, `${SHA2}\tCENTRALIZATOR`]))
    const pl = construiestePayload(c, { fisierSha256: sursa })
    expect(pl).toEqual({ format: 'centralizator_intern', fisier: 'T3 FINAL 1.xlsx | T3 FINAL 2.xlsx', foaie: 'CENTRALIZATOR | CENTRALIZATOR', fisier_sha256: sursa, tronson_text: 'T3', randuri: [
      { rand: 100005, indicativ: 'T3S1', serie: 'S-T3S1', sarja: 'SA1', lungime_m: 12.3, poanson: 'P1', km_m: null, data_sudura: null },
      { rand: 100006, indicativ: 'T3S2', serie: 'S-T3S2', sarja: 'SA1', lungime_m: 12.3, poanson: 'P1', km_m: null, data_sudura: null },
      { rand: 200005, indicativ: 'T3S3', serie: 'S-T3S3', sarja: 'SA1', lungime_m: 12.3, poanson: 'P1', km_m: null, data_sudura: null },
      { rand: 200006, indicativ: 'T3S4', serie: null, sarja: 'SA1', lungime_m: 12.3, poanson: 'P1', km_m: null, data_sudura: null }] })
    // tronsonul ales diferit: blocantul la plural (urmat, ca la un singur fișier, de racordurile peste plafon și „niciun indicativ al tronsonului”)
    expect(previzualizeazaLocal(c, { tronsonCod: 'T4' }).blocante.map(b => b.cod)).toEqual(['tronson_fisier_diferit', 'foaie_alt_tronson', 'fara_randuri'])
    expect(previzualizeazaLocal(c, { tronsonCod: 'T4' }).blocante[0]).toEqual({ cod: 'tronson_fisier_diferit', detaliu: 'fișierele sunt ale tronsonului 3, ales 4' })
  })

  it('aceeași sudură în două fișiere = BLOCANT cu ambele poziții (nu „prima găsită”); dublura în același fișier rămâne indicativ_dublat', () => {
    const a = fis('a.xlsx', SHA1, [ri('T3S519'), ri('T3S520'), ri('T3S521')]), b = fis('b.xlsx', SHA2, [ri('T3S521'), ri('T3S522')])
    const p = previzualizeazaLocal(compuneCitiri([a, b]), { tronsonCod: 'T3' })
    expect(p.aplicabil).toBe(false)
    expect(p.blocante).toEqual([{ cod: 'sudura_in_doua_fisiere', rand: 200005, detaliu: 'T3S521 (F1:7 și F2:5)', poz: 'F2:5' }])
    expect(p.numar.pe_fisier.map(f => f.blocante)).toEqual([0, 1])
    // aceeași cheie normalizată, scrisă altfel („T3 S521” / „T3S521”) = tot aceeași sudură
    const b2 = fis('b.xlsx', SHA2, [ri('T3 S521')])
    expect(previzualizeazaLocal(compuneCitiri([a, b2]), { tronsonCod: 'T3' }).blocante.map(x => x.cod)).toEqual(['sudura_in_doua_fisiere'])
    const dublaInterna = fis('b.xlsx', SHA2, [ri('T3S600'), ri('T3S600')])
    expect(previzualizeazaLocal(compuneCitiri([a, dublaInterna]), { tronsonCod: 'T3' }).blocante).toEqual([{ cod: 'indicativ_dublat', rand: 200006, detaliu: 'T3S600 (F2:5 și F2:6)', poz: 'F2:6' }])
    // plasa: payload-ul nu se construiește pe o compunere cu probleme
    expect(() => construiestePayload(compuneCitiri([a, a]), { fisierSha256: SHA3 })).toThrow(/compunerea fișierelor are probleme/)
  })

  it('remedierile numerotate (R2…): aceeași sudură în două fișiere e blocant și când una din forme e R2, în orice ordine; în același fișier decide serverul (ca la un singur fișier); R2 se numără pe fișier', () => {
    const blocante = (...f) => previzualizeazaLocal(compuneCitiri(f), { tronsonCod: 'T3' }).blocante
    const a = fis('a.xlsx', SHA1, [ri('T3S5'), ri('T3S6')]), aR = fis('a.xlsx', SHA1, [ri('T3S5R2'), ri('T3S6')])
    const bR = fis('b.xlsx', SHA2, [ri('T3S5R2')]), b = fis('b.xlsx', SHA2, [ri('T3S5')]), bR3 = fis('b.xlsx', SHA2, [ri('T3S5R3')])
    expect(blocante(a, bR)).toEqual([{ cod: 'sudura_in_doua_fisiere', rand: 200005, detaliu: 'T3S5 (F1:5 și F2:5) — T3S5 / T3S5R2', poz: 'F2:5' }])
    expect(blocante(aR, b)).toEqual([{ cod: 'sudura_in_doua_fisiere', rand: 200005, detaliu: 'T3S5 (F1:5 și F2:5) — T3S5R2 / T3S5', poz: 'F2:5' }])
    expect(blocante(aR, bR)).toEqual([{ cod: 'sudura_in_doua_fisiere', rand: 200005, detaliu: 'T3S5 (F1:5 și F2:5)', poz: 'F2:5' }])
    expect(blocante(aR, bR3)).toEqual([{ cod: 'sudura_in_doua_fisiere', rand: 200005, detaliu: 'T3S5 (F1:5 și F2:5) — T3S5R2 / T3S5R3', poz: 'F2:5' }])
    // ordinea inversă: blocantul cade pe rândul din fișierul ales al doilea
    expect(blocante(bR, a)).toEqual([{ cod: 'sudura_in_doua_fisiere', rand: 200005, detaliu: 'T3S5 (F1:5 și F2:5) — T3S5R2 / T3S5', poz: 'F2:5' }])
    // sufixul de cod rămâne în identitate: T3S5AR2 nu e T3S5
    expect(blocante(a, fis('b.xlsx', SHA2, [ri('T3S5AR2')]))).toEqual([])
    // în același fișier: fără blocant local, ca la un singur fișier (serverul aplică regula reală)
    const acelasi = fis('c.xlsx', SHA3, [ri('T3S5'), ri('T3S5R2')])
    expect(previzualizeazaLocal(acelasi.citire, { tronsonCod: 'T3' }).blocante).toEqual([])
    expect(blocante(fis('d.xlsx', SHA1, [ri('T3S9')]), acelasi)).toEqual([])
    // un fișier doar cu R2: contribuția lui se vede pe fișier
    const p = previzualizeazaLocal(compuneCitiri([fis('d.xlsx', SHA1, [ri('T3S9')]), fis('e.xlsx', SHA2, [ri('T3S7R2')])]), { tronsonCod: 'T3' })
    expect(p.aplicabil).toBe(true)
    expect(p.numar.pe_fisier.map(f => [f.k, f.suduri, f.remedieri])).toEqual([[1, 1, 0], [2, 0, 1]])
  })

  it('tronsoane diferite / tronson nespus / formate diferite / același fișier de două ori = probleme pe fișier (blocante), fără „fișierul nu spune” repetat', () => {
    const a = fis('a.xlsx', SHA1, [ri('T3S1')]), b4 = fis('b.xlsx', SHA2, [ri('T4S1')], 'Situatie - Tronson 4 Lot 1')
    const c = compuneCitiri([a, b4])
    expect(c.tronson_text).toBe(null)
    expect(c.probleme).toEqual(['fișierele sunt ale unor tronsoane diferite: F1 T3, F2 T4'])
    const p = previzualizeazaLocal(c, { tronsonCod: 'T3' })
    expect(p.blocante.map(x => x.cod)).toEqual(expect.arrayContaining(['fisier'])); expect(p.blocante.some(x => x.cod === 'tronson_fisier_lipsa')).toBe(false)
    expect(p.aplicabil).toBe(false)
    const fara = fis('b.xlsx', SHA2, [ri('T3S2')], 'Situatie teava montata')
    expect(compuneCitiri([a, fara]).probleme).toEqual(['F2 „b.xlsx”: fișierul nu spune (fără ambiguitate) cărui tronson îi aparține'])
    const d = { nume: 'lansare.xlsx', sha256: SHA2, citire: citesteWorkbook({ fisier: 'lansare.xlsx', foi: [{ nume: 'CENTRALIZATOR', rows: dwg([rd(1, 'S9', 'A', 12, 'T3', '0+010.00', 'T3S9')]) }] }) }
    expect(compuneCitiri([a, d]).probleme).toEqual(['fișierele au formate diferite (F1 schemă internă, F2 centralizator beneficiar): nu se comasează'])
    expect(compuneCitiri([a, { ...a, nume: 'copie.xlsx' }]).probleme).toEqual(['F1 și F2 sunt același fișier (același conținut, SHA-256 identic)'])
    // o foaie nerecunoscută într-unul din fișiere: problema lui, cu numele lui
    const x = { nume: 'x.xlsx', sha256: SHA2, citire: citesteWorkbook({ fisier: 'x.xlsx', foi: [{ nume: 'Foaie1', rows: [['nimic']] }] }) }
    expect(compuneCitiri([a, x]).probleme).toEqual(['F2 „x.xlsx”: nicio foaie recunoscută (Centralizator intern sau CENTRALIZATOR DWG)'])
    expect(previzualizeazaLocal(compuneCitiri([a, x]), { tronsonCod: 'T3' }).aplicabil).toBe(false)
    // fișier fără niciun rând de sudură = problemă (nu „contribuie zero” tăcut)
    expect(compuneCitiri([a, fis('gol.xlsx', SHA2, [])]).probleme).toEqual(['F2 „gol.xlsx”: niciun rând de sudură în foaia „CENTRALIZATOR”'])
    // proveniența nu se taie: numele prea lungi = problemă
    expect(compuneCitiri([a, fis('n'.repeat(300) + '.xlsx', SHA2, [ri('T3S2')])]).probleme).toEqual([expect.stringMatching(/^numele fișierelor puse împreună au 314 caractere \(cel mult 300/)])
    const multe = Array.from({ length: 10 }, (_, i) => fis(`f${i}.xlsx`, String(i).repeat(64), [ri(`T3S${i + 1}`)]))
    expect(compuneCitiri(multe).probleme).toEqual(['10 fișiere (cel mult 9 pe un import)'])
  })

  it('ordinea inversă: aceleași suduri, pozițiile urmează ordinea aleasă, sursa e ACEEAȘI (același set de fișiere)', async () => {
    const a = fis('a.xlsx', SHA1, [ri('T3S1'), ri('T3S521')]), b = fis('b.xlsx', SHA2, [ri('T3S521'), ri('T3S3')], undefined, 'CENTRALIZATOR 2')
    const ab = compuneCitiri([a, b]), ba = compuneCitiri([b, a])
    expect(ba.fisier).toBe('b.xlsx | a.xlsx'); expect(ba.foaie).toBe(ab.foaie); expect(ab.foaie).toBe('CENTRALIZATOR | CENTRALIZATOR 2')
    expect(ba.randuri.map(r => [r.rand, r.indicativ])).toEqual([[100005, 'T3S521'], [100006, 'T3S3'], [200005, 'T3S1'], [200006, 'T3S521']])
    expect(previzualizeazaLocal(ba, { tronsonCod: 'T3' }).blocante).toEqual([{ cod: 'sudura_in_doua_fisiere', rand: 200006, detaliu: 'T3S521 (F1:5 și F2:6)', poz: 'F2:6' }])
    expect(previzualizeazaLocal(ab, { tronsonCod: 'T3' }).blocante).toEqual([{ cod: 'sudura_in_doua_fisiere', rand: 200005, detaliu: 'T3S521 (F1:6 și F2:5)', poz: 'F2:5' }])
    const s1 = await amprentaCompusa([a, b]), s2 = await amprentaCompusa([b, a])
    expect(s1).toBe(s2); expect(s1).toBe(asteptatSursa([`${SHA1}\tCENTRALIZATOR`, `${SHA2}\tCENTRALIZATOR 2`]))
    // altă foaie a aceluiași fișier = altă sursă; un fișier fără amprentă = fără sursă compusă
    expect(await amprentaCompusa([a, { ...b, citire: { ...b.citire, foaie: 'ALTA' } }])).not.toBe(s1)
    expect(await amprentaCompusa([a, { ...b, sha256: null }])).toBe(null)
    expect(manifestCompus([b, a])).toBe(manifestCompus([a, b]))
  })

  it('3 fișiere: F3:r, racordurile și rândurile sărite raportate pe fișierul lor; plafonul de racorduri rămâne pe tot importul (ca serverul)', () => {
    const a = fis('a.xlsx', SHA1, [ri('T3S1'), ri('T3S2')])
    const b = fis('b.xlsx', SHA2, [ri('T3S3'), [null, 'S-ORFAN', 'SA1', 12.3, 'P1', '', '']])
    const c3 = fis('c.xlsx', SHA3, [ri('T3S4'), ri('T4S1')])
    const c = compuneCitiri([a, b, c3])
    expect(c.probleme).toEqual([]); expect(c.fisier).toBe('a.xlsx | b.xlsx | c.xlsx')
    expect(c.randuri.map(r => r.rand)).toEqual([100005, 100006, 200005, 300005, 300006])
    const p = previzualizeazaLocal(c, { tronsonCod: 'T3' })
    expect(p.aplicabil).toBe(true)
    expect(p.numar.pe_fisier.map(f => [f.k, f.suduri, f.racorduri, f.sarite])).toEqual([[1, 2, 0, 0], [2, 1, 0, 1], [3, 1, 1, 0]])
    expect(p.avertismente).toEqual(expect.arrayContaining([{ cod: 'racord_alt_tronson', rand: 300006, detaliu: 'T4S1', poz: 'F3:6' }, { cod: 'rand_sarit', rand: 200006, detaliu: 'fără indicativ (seria S-ORFAN)', poz: 'F2:6' }]))
    expect(pozitieRand(300006, 3)).toBe('F3:6'); expect(pozitieRand(200097, 2)).toBe('F2:97'); expect(pozitieRand(97, 2)).toBe(null); expect(pozitieRand(300001, 2)).toBe(null)
    expect(pozitieRand(200097, 1)).toBe(null); expect(pozitieRand(200000, 2)).toBe(null); expect(pozitieRand('200097', 2)).toBe(null)
    // 3 racorduri în total (câte unul pe fișier) = peste plafonul importului (cel mult 2), ca la server
    const r = (n, s, t) => fis(n, s, [ri('T3S' + t), ri('T4S' + t)])
    expect(previzualizeazaLocal(compuneCitiri([r('a.xlsx', SHA1, 1), r('b.xlsx', SHA2, 2), r('c.xlsx', SHA3, 3)]), { tronsonCod: 'T3' }).blocante.map(x => x.cod)).toEqual(['foaie_alt_tronson'])
  })
})
