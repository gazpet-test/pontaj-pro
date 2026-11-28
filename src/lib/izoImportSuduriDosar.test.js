// Cititorul sudurilor din dosar (CTC S1): fixture-uri SINTETICE construite din structura reală a celor două formate (doar coduri, fără nume
// de persoane / prețuri). Valorile așteptate sunt scrise de mână din contract (docs/ctc/S1_IMPORT_SUDURI_DOSAR.md), nu din cod (L25).
import { describe, it, expect } from 'vitest'
import {
  eticheta, tronsonDinText, tronsonDinNumeFisier, kmDinText, recunoasteFoaie, citesteCentralizatorIntern, citesteCentralizatorDwg, citesteWorkbook,
  previzualizeazaLocal, construiestePayload, mapeazaEroareDosar, planAreForma, MAX_RANDURI,
} from './izoImportSuduriDosar.js'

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
  it('tronsonul din text', () => {
    expect(tronsonDinText('Situatie teava montata/suduri pe schema izometrica - Tronson 1 Lot 1 Prunisor - Jupa')).toBe(1)
    expect(tronsonDinText('TRONSON 11')).toBe(11); expect(tronsonDinText('T1')).toBe(1); expect(tronsonDinText('TR2')).toBe(2)
    expect(tronsonDinText('Lot 1')).toBe(null); expect(tronsonDinText('')).toBe(null); expect(tronsonDinText(0)).toBe(null)
  })
  it('km din POZ. KM: a+bbb.cc, a+bbb, aKm+bbM, număr; 0 / gol = necunoscut; altceva = necitit', () => {
    expect(kmDinText('0+048.97')).toBe(48.97); expect(kmDinText('0+048,97')).toBe(48.97); expect(kmDinText('45+012')).toBe(45012)
    expect(kmDinText('2Km+00M')).toBe(2000); expect(kmDinText(5011.66)).toBe(5011.66); expect(kmDinText('2+000.00')).toBe(2000)
    expect(kmDinText(0)).toBe(null); expect(kmDinText('')).toBe(null); expect(kmDinText(null)).toBe(null)
    expect(kmDinText('km 0+048')).toEqual({ invalid: 'km 0+048' }); expect(kmDinText(48.975)).toEqual({ invalid: '48.975' }); expect(kmDinText(-3)).toEqual({ invalid: '-3' })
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
    expect(c.sarite).toEqual([{ rand: 9, motiv: 'fără indicativ', serie: '1393', sarja: '2513614', lungime: 9.03 }])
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
    // rândul cu serie dar fără indicativ e raportat; rândurile cu 0 peste tot sunt rândurile goale ale formularului
    expect(c.sarite).toEqual([{ rand: 18, motiv: 'fără indicativ', serie: '254CA00009', sarja: 'SA00002', lungime: 12.3 }])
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
    expect(p.aplicabil).toBe(true); expect(p.avertismente.map(a => a.cod)).toEqual(['tronson_din_nume_fisier'])
    const c2 = citesteWorkbook({ fisier: 'centralizator.xlsx', foi: [{ nume: 'CENTRALIZATOR', rows: fara }] })
    expect(c2.tronson_text).toBe(null)
    expect(previzualizeazaLocal(c2, { tronsonCod: 'T3' }).blocante.map(b => b.cod)).toEqual(['fisier', 'tronson_fisier_lipsa'])
  })
})

describe('previzualizarea locală (aceleași reguli ca serverul, fără bază)', () => {
  const citire = () => citesteCentralizatorIntern({ fisier: 'schema.xlsx', foaie: 'Centralizator', rows: intern([
    ['T1S108', '254CA00001', 'SA00001', 12.37, 'P1'], ['T1S78R', '254CA00003', 'SA00002', 12.3, 'P2'], ['T1S77', null, 'SA00002', 12.3, 'P2'], ['T2S223', '254CA00004', 'SA00002', 12.34]]) })
  it('identitatea: R = remediere scoasă din cheie; racordul altui tronson = avertisment, sărit; fără serie = avertisment', () => {
    const p = previzualizeazaLocal(citire(), { tronsonCod: 'T1' })
    expect(p.aplicabil).toBe(true); expect(p.tronson_nr).toBe(1)
    expect(p.randuri.map(r => [r.cheie, r.refacuta, r.stare])).toEqual([['T1S108', false, 'ok'], ['T1S78', true, 'ok'], ['T1S77', false, 'ok'], [null, false, 'racord']])
    expect(p.avertismente.map(a => a.cod + '@' + a.rand)).toEqual(['fara_serie@7', 'racord_alt_tronson@8'])
    expect(p.numar).toEqual({ total: 3, refaceri: 1, racorduri: 1, fara_serie: 1, sarite: 0, blocante: 0 })
  })
  it('validarea 1: tronsonul ales ≠ tronsonul din fișier = blocant (și toate indicativele devin „alt tronson”); codul tronsonului fără număr = blocant', () => {
    expect(previzualizeazaLocal(citire(), { tronsonCod: 'TR2' }).blocante.map(b => b.cod)).toEqual(['tronson_fisier_diferit', 'foaie_alt_tronson'])
    expect(previzualizeazaLocal(citire(), { tronsonCod: 'FOD' }).blocante.map(b => b.cod)).toEqual(['tronson_fara_numar'])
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
    expect(mapeazaEroareDosar({ code: '23505', message: 'izo_dosar: sursa_deja_importata:17' })).toMatchObject({ tip: 'sursa_dublura', id: 17 })
    expect(mapeazaEroareDosar({ code: '23505', message: 'izo_dosar: import_id x exista deja cu alt continut' }).tip).toBe('cheie_dublura')
    expect(mapeazaEroareDosar({ code: '42501', message: 'x' }).tip).toBe('drept')
    expect(mapeazaEroareDosar({ code: '22023', message: 'izo_dosar: previzualizarea are 1 blocante' }).mesaj).toBe('previzualizarea are 1 blocante')
    expect(mapeazaEroareDosar({ code: '40001', message: 'x' }).tip).toBe('concurenta')
    expect(mapeazaEroareDosar({ code: 'PGRST202', message: 'x' }).tip).toBe('lipsa_rpc')
    expect(mapeazaEroareDosar({ message: 'Failed to fetch' }).tip).toBe('necunoscut')
    expect(mapeazaEroareDosar({ code: '', message: 'x' }, 503).tip).toBe('necunoscut')
    expect(mapeazaEroareDosar(null)).toBe(null)
  })
  it('forma planului: aplicabil boolean + randuri + amprenta hex 64 (fără ea aplicarea nu se poate confirma)', () => {
    const p = { aplicabil: true, randuri: [], amprenta: 'f'.repeat(64) }
    expect(planAreForma(p)).toBe(true)
    expect(planAreForma({ ...p, amprenta: 'F'.repeat(64) })).toBe(false)
    expect(planAreForma({ ...p, amprenta: 'f'.repeat(63) })).toBe(false)
    expect(planAreForma({ aplicabil: true, randuri: [] })).toBe(false)
    expect(planAreForma({ ...p, aplicabil: 'true' })).toBe(false)
    expect(planAreForma(null)).toBe(false)
  })
})
