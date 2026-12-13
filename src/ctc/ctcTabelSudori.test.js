// Teste — logica „Tabel sudori autorizați” (ctcTabelSudori.js). Date SINTETICE (fără nume, numere de autorizații sau coduri reale).
import { describe, it, expect } from 'vitest'
import { esteTabelSudori, randuriPosibile, construiesteTabel, impartePagini, amprentaSudori, autorizatieValabila, textAutorizatie, CONFIG_SUDORI } from './ctcTabelSudori.js'
import { tipGenerare } from './ctcGenerareSudura.js'

const AZI = '2026-12-13'
const aut = (id, numar, procedeu, extra = {}) => ({ id, numar, procedeu_hr: procedeu, data_expirare: '2027-06-30', fara_expirare: false, inlocuita: false, ...extra })
const poans = (id, cod, extra = {}) => ({ id, cod, de_la: '2026-01-01', pana_la: null, stare: 'activa', ...extra })
const ang = (id, nume, autorizatii, poansoane) => ({ employee_id: id, extern_id: null, nume, firma: null, autorizatii, poansoane })
const ext = (id, nume, firma, autorizatii, poansoane) => ({ employee_id: null, extern_id: id, nume, firma, autorizatii, poansoane })

const SET = () => [
  ext(201, 'ZETA EXT1', 'Firma B', [aut(31, 'AUT-B1', '111')], [poans(21, 'P21')]),
  ang(3, 'GAMMA ANG', [aut(13, 'AUT-G', '135')], [poans(13, 'P13')]),
  ext(101, 'BETA EXT2', 'Firma A', [], [poans(12, 'P12')]),
  ang(1, 'ALFA ANG', [aut(11, 'AUT-A2', '141'), aut(12, 'AUT-A1', '111')], [poans(11, 'P11')]),
  ext(102, 'ALFA EXT1', 'Firma A', [aut(32, 'AUT-X1', null)], [poans(14, 'P14')]),
  ang(2, 'BETA ANG', [aut(14, 'AUT-B', '111')], [poans(15, 'P15')]),
  ext(202, 'ALFA EXT3', 'Firma B', [aut(33, 'AUT-B2', '111')], [poans(16, 'P16')]),
]

describe('poziția', () => {
  it('„Tabel sudori autorizați” (cu / fără diacritice), doar pe poziția GENERALĂ; alte poziții nu', () => {
    expect(esteTabelSudori('Tabel sudori autorizați')).toBe(true)
    expect(esteTabelSudori('TABEL CU SUDORII AUTORIZATI')).toBe(true)
    expect(esteTabelSudori('Certificate de calificare sudori (ISO 9606-1)')).toBe(false)
    expect(esteTabelSudori('Tabel de execuție a sudurilor')).toBe(false)
    expect(tipGenerare({ denumire_document: 'Tabel sudori autorizați', tronson: null })).toBe('tabel_sudori_autorizati')
    expect(tipGenerare({ denumire_document: 'Tabel sudori autorizați', tronson: 'T3' })).toBe(null)
  })
})

describe('rândurile', () => {
  it('3 angajați + 2 firme × 2 externi: angajații întâi, apoi externii pe firmă; în grup după nume; numerotarea 1..n', () => {
    const t = construiesteTabel(SET(), { azi: AZI })
    expect(t.randuri.map(r => r.nume)).toEqual(['ALFA ANG', 'BETA ANG', 'GAMMA ANG', 'ALFA EXT1', 'BETA EXT2', 'ALFA EXT3', 'ZETA EXT1'])
    expect(t.randuri.map(r => r.nr)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(t.randuri.slice(3).map(r => r.firma)).toEqual(['Firma A', 'Firma A', 'Firma B', 'Firma B'])
  })
  it('sudor cu 2 autorizații: ambele pe rând, cu procedeul, ordonate după procedeu; una înlocuită nu apare; fără procedeu = doar numărul', () => {
    const t = construiesteTabel(SET(), { azi: AZI })
    expect(t.randuri[0].autorizatie).toBe('AUT-A1 (111); AUT-A2 (141)')
    expect(t.randuri.find(r => r.nume === 'ALFA EXT1').autorizatie).toBe('AUT-X1')
    const s = SET(); s[3].autorizatii[0].inlocuita = true
    expect(construiesteTabel(s, { azi: AZI }).randuri[0].autorizatie).toBe('AUT-A1 (111)')
  })
  it('procedeul din domeniul CTC are prioritate față de cel din HR', () => {
    expect(textAutorizatie({ numar: 'N1', procedeu_hr: '111', domeniu: { procedeu: '135' } })).toBe('N1 (135)')
  })
  it('sudor fără autorizație: „-” + avertisment; poanson retras nu apare; poanson cu perioada închisă apare, cu avertisment', () => {
    const s = SET()
    s[0].poansoane.push(poans(99, 'P99', { stare: 'retrasa' }))
    s[1].poansoane[0].pana_la = '2026-12-01'
    const t = construiesteTabel(s, { azi: AZI })
    expect(t.randuri.find(r => r.nume === 'BETA EXT2').autorizatie).toBe('-')
    expect(t.avertismente.join(' ')).toMatch(/1 sudori fără autorizație în HR.*BETA EXT2/)
    expect(t.randuri.some(r => r.poanson === 'P99')).toBe(false)
    expect(t.randuri.find(r => r.nume === 'GAMMA ANG')).toBeTruthy()
    expect(t.avertismente.join(' ')).toMatch(/Poansoane cu perioada închisă: GAMMA ANG \(poanson P13, până la 2026-12-01\)/)
  })
  it('autorizația expirată azi: nu e aleasă implicit; aleasă de om = avertisment', () => {
    const s = SET(); s[1].autorizatii[0].data_expirare = '2026-12-12'
    expect(autorizatieValabila(s[1].autorizatii[0], AZI)).toBe(false)
    const t = construiesteTabel(s, { azi: AZI })
    expect(t.randuri.find(r => r.nume === 'GAMMA ANG').autorizatie).toBe('-')
    const t2 = construiesteTabel(s, { azi: AZI, alegeri: { 13: [13] } })
    expect(t2.randuri.find(r => r.nume === 'GAMMA ANG').autorizatie).toBe('AUT-G (135)')
    expect(t2.avertismente.join(' ')).toMatch(/expirate la data de azi, alese totuși: GAMMA ANG \(AUT-G \(135\)\)/)
  })
  it('rând debifat: lipsește din tabel, numerotarea se reface; alegerea autorizațiilor e respectată exact', () => {
    const t = construiesteTabel(SET(), { azi: AZI, excluse: new Set([15]), alegeri: { 11: [12] } })
    expect(t.randuri.map(r => r.nume)).not.toContain('BETA ANG')
    expect(t.randuri.map(r => r.nr)).toEqual([1, 2, 3, 4, 5, 6])
    expect(t.randuri[0].autorizatie).toBe('AUT-A1 (111)')
    expect(t.toate).toHaveLength(7)
  })
  it('același cod de poanson la două persoane: avertisment', () => {
    const s = SET(); s[1].poansoane[0].cod = 'P11'
    expect(construiesteTabel(s, { azi: AZI }).avertismente.join(' ')).toMatch(/Același cod de poanson la persoane diferite.*P11/)
  })
  it('nicio persoană / niciun poanson activ: tabel gol', () => {
    expect(construiesteTabel([], { azi: AZI }).gol).toBe(true)
    expect(randuriPosibile([ang(1, 'X', [], [poans(1, 'P', { stare: 'retrasa' })])], AZI)).toEqual([])
  })
})

describe('paginile și amprenta', () => {
  it('45 de rânduri: două pagini (prima plină, restul pe a doua)', () => {
    const r = Array.from({ length: 45 }, (_, i) => ({ nr: i + 1 }))
    const p = impartePagini(r)
    expect(p.map(x => x.length)).toEqual([CONFIG_SUDORI.randuriPrimaPagina, 45 - CONFIG_SUDORI.randuriPrimaPagina])
    expect(impartePagini([{ nr: 1 }]).length).toBe(1)
  })
  it('amprenta: aceeași pentru aceleași date în altă ordine; alta dacă se schimbă un poanson / o autorizație', () => {
    const a = SET(), b = SET().reverse()
    expect(amprentaSudori(a)).toBe(amprentaSudori(b))
    const c = SET(); c[0].poansoane[0].stare = 'retrasa'
    expect(amprentaSudori(c)).not.toBe(amprentaSudori(a))
    const d = SET(); d[0].autorizatii[0].numar = 'ALT'
    expect(amprentaSudori(d)).not.toBe(amprentaSudori(a))
  })
})
