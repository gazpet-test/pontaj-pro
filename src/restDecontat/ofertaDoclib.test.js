// Teste pentru cititorul ofertei .xls (ofertaDoclib.js) — date SINTETICE. Valorile așteptate sunt calculate de mână în comentarii
// (L25: nu din codul testat): 5 articole → materiale 150, manoperă 1.500, utilaj 1.250, transport 100, total 3.000 lei;
// contribuția 2,25% × 1.500 = 33,75; total direct 3.033,75; indirecte 10% = 303,375; profit 5% × 3.337,125 = 166,85625; total general 3.503,98.
import { describe, it, expect } from 'vitest'
import XLSX from 'xlsx-js-style'
import { ofertaDinRanduri, parseOfertaDoclib, capitolDin, separaFaza, arataOfertaDoclib, articolOfertaPentruRpcBaza, MOTIV_FORMAT_DOCLIB } from './ofertaDoclib.js'
import { parseDevizExcel } from '../devizParser.js'
import { randuriOferta, ARTICOLE_OFERTA } from './jurnalOferta.fixture.js'

const probleme = r => r.probleme.map(p => p.motiv).join(' || ')

describe('ofertaDinRanduri — forma bună', () => {
  const r = ofertaDinRanduri(randuriOferta({ note: { '004': 'transport rutier al materialului sintetic 20 to' } }), { fisier: 'ZZ0301.xls' })
  it('antetul: obiect, deviz, capitol', () => {
    expect(r.obiect_cod).toBe('0003')
    expect(r.obiect_nume).toBe('TRONSON FICTIV 3')
    expect(r.deviz_cod).toBe('ZZ0301')
    expect(r.deviz_nume).toBe('4.1.3/1 Firul conductei tr.3')
    expect(r.capitol).toBe('4.1.3/1')
    expect(r.obiectiv).toBe('0999 45000000 OBIECTIV DE TEST') // spațiile multiple reduse la unul (textCelula)
  })
  it('articolele: nr, cod fără fază, UM brut, cantitate, preț unitar = suma celor 4, valoare', () => {
    expect(r.articole.map(a => [a.nr, a.cod, a.faza, a.um, a.cantitate, a.pret_unitar, a.valoare])).toEqual([
      ['001', 'QA01X1', 1, '100 MC.', 12.5, 100, 1250],
      ['002', 'QB02X1', null, 'HM.', 3, 310, 930],
      ['003', 'QB02X1', null, 'HM.', 2, 310, 620],
      ['004', 'TRZ01', null, 'TONA', 20, 5, 100],
      ['005', '7000001', null, 'BUC.', 4, 25, 100],
    ])
    expect(r.articole[0].pu).toEqual({ material: 0, manopera: 40, utilaj: 60, transport: 0 })
  })
  it('cheia: nr doar la codul repetat în deviz (ca fn_rest_decontat_cheie pe document)', () => {
    expect(r.articole.map(a => a.cheie)).toEqual(['0003|ZZ0301|QA01X1', '0003|ZZ0301|QB02X1|#002', '0003|ZZ0301|QB02X1|#003', '0003|ZZ0301|TRZ01', '0003|ZZ0301|7000001'])
  })
  it('nota de sub un articol: nu e articol, se lipește de cel de deasupra', () => {
    expect(r.articole).toHaveLength(5)
    expect(r.articole[3].nota).toBe('transport rutier al materialului sintetic 20 to')
    expect(r.note).toEqual([{ rand: expect.any(Number), nr: '004', text: 'transport rutier al materialului sintetic 20 to' }])
  })
  it('controlul: suma articolelor = cheltuielile directe din articole, alte cheltuieli explică saltul, totalul general se împacă', () => {
    expect(r.reconciliere.suma_articole).toEqual({ total: 3000, material: 150, manopera: 1500, utilaj: 1250, transport: 100 })
    expect(Object.values(r.reconciliere.componente).every(c => c.ok)).toBe(true)
    expect(r.reconciliere.alte).toMatchObject({ diferenta_directe: 33.75, alte_cheltuieli: 33.75, neexplicat: 0, ok: true })
    expect(r.reconciliere.total_general).toMatchObject({ calculat: 3503.98, document: 3503.98, ok: true })
    expect(r.control.indirecte).toEqual({ procent: 0.1, valoare: 303.375 })
    expect(r.control.detalii_transport).toEqual([{ denumire: '-Articole TRA', valoare: 100 }])
    expect(r.probleme).toEqual([])
    expect(r.complet).toBe(true)
  })
  it('articolul pentru RPC-ul bazei are câmpurile liniei AA / NR / NCS', () => {
    expect(articolOfertaPentruRpcBaza(r.articole[1])).toEqual({
      obiect_cod: '0003', obiect_nume: 'TRONSON FICTIV 3', deviz_cod: 'ZZ0301', deviz_nume: '4.1.3/1 Firul conductei tr.3', nr: '002', cod: 'QB02X1',
      denumire: 'MONTAJ TEAVA SINTETICA', um: 'HM.', cantitate: 3, pret_unitar: 310, valoare: 930, tip_rand: 'articol',
    })
  })
})

describe('ofertaDinRanduri — variante ale formei reale', () => {
  it('numele devizului pe două rânduri', () => {
    const r = ofertaDinRanduri(randuriOferta({ deviz: 'Deviz oferta ZZ0302 4.2.9/4 Instalatie sintetica de protectie contra', devizContinuare: 'descarcarilor SR9' }))
    expect(r.deviz_nume).toBe('4.2.9/4 Instalatie sintetica de protectie contra descarcarilor SR9')
    expect(r.complet).toBe(true)
  })
  it('capitol cu spațiu înainte de „/”', () => {
    const r = ofertaDinRanduri(randuriOferta({ deviz: 'Deviz oferta ZZ0303 4.1.20 /1 Subtraversare sintetica' }))
    expect(r.capitol).toBe('4.1.20/1')
  })
  it('„Alte cheltuieli directe” fără niciun rând (total direct = articole) → complet', () => {
    const r = ofertaDinRanduri(randuriOferta({ alte: [] }))
    expect(r.reconciliere.alte).toMatchObject({ diferenta_directe: 0, alte_cheltuieli: 0, neexplicat: 0, ok: true })
    expect(r.complet).toBe(true)
  })
})

describe('ofertaDinRanduri — probleme afișate, nu ignorate (L12)', () => {
  it('total direct ≠ articole + alte cheltuieli → diferența neexplicată e problemă', () => {
    const r = ofertaDinRanduri(randuriOferta({ strica: { saltNeexplicat: 12.5 } }))
    expect(r.complet).toBe(false)
    expect(r.reconciliere.alte).toMatchObject({ diferenta_directe: 46.25, alte_cheltuieli: 33.75, neexplicat: 12.5, ok: false })
    expect(probleme(r)).toMatch(/diferență neexplicată 12.5 lei/)
  })
  it('un articol lipsă (controlul are mai mult) → suma articolelor ≠ controlul', () => {
    const r = ofertaDinRanduri(randuriOferta({ strica: { controlArticole: 3100 } }))
    expect(r.complet).toBe(false)
    expect(r.reconciliere.componente.total).toMatchObject({ articole: 3000, control: 3100, diferenta: 100, ok: false })
  })
  it('totalul general nu se împacă', () => {
    const r = ofertaDinRanduri(randuriOferta({ strica: { totalGeneral: 5 } }))
    expect(r.complet).toBe(false)
    expect(probleme(r)).toMatch(/TOTAL GENERAL DEVIZ/)
  })
  it('cantitate × PU ≠ valoarea (peste toleranța de rotunjire a PU-ului)', () => {
    const rows = randuriOferta()
    const i = rows.findIndex(x => x[0] === '002')
    rows[i][10] = 601 // manopera: 3 × 200 = 600
    rows[i][13] += 1
    const r = ofertaDinRanduri(rows)
    expect(probleme(r)).toMatch(/articolul 002 „QB02X1”: manopera — cantitate × PU \(600\) ≠ valoarea din document \(601\)/)
  })
  it('PU tipărit cu 5 zecimale: abaterea de rotunjire pe cantități mari NU e problemă', () => {
    const rows = randuriOferta({ articole: [['001', 'QZ01', 'SINTETIC', 1500, 'MP', [1.00001, 0, 0, 0]]] })
    const i = rows.findIndex(x => x[0] === '001')
    rows[i][9] = 1500.0117 // calculat din PU-ul neîntrunchiat (1,0000078); 1500 × 1,00001 = 1500,015
    const r = ofertaDinRanduri(rows)
    expect(r.probleme.filter(p => /PU/.test(p.motiv))).toEqual([])
  })
  it('text în locul unui număr → problemă pe articol (fără reparsare, L11)', () => {
    const rows = randuriOferta()
    rows[rows.findIndex(x => x[0] === '004')][3] = '20'
    const r = ofertaDinRanduri(rows)
    expect(r.articole[3].cantitate).toBeNull()
    expect(probleme(r)).toMatch(/articolul 004 „TRZ01”: cantitatea nu e număr/)
  })
  it('rând necunoscut în zona articolelor', () => {
    const rows = randuriOferta()
    rows.splice(rows.findIndex(x => x[0] === '003'), 0, ['SUBTOTAL', null, null, 5])
    expect(probleme(ofertaDinRanduri(rows))).toMatch(/rând necunoscut în zona articolelor/)
  })
  it('rând „Alte cheltuieli” fără valoare', () => {
    const rows = randuriOferta()
    rows.splice(rows.findIndex(x => x[2] === 'Alte cheltuieli directe:') + 1, 0, [null, null, 'Cheltuiala sintetica fara valoare', 0.01])
    expect(probleme(ofertaDinRanduri(rows))).toMatch(/nu are valoare în coloana 5/)
  })
})

describe('ofertaDinRanduri — refuz clar la format nerecunoscut (L18)', () => {
  it('fără „Deviz oferta”', () => {
    expect(() => ofertaDinRanduri(randuriOferta({ deviz: 'Deviz ZZ0301 4.1.3/1 Situatie' }))).toThrow(/niciun rând „Deviz oferta/)
  })
  it('două devize în același fișier', () => {
    const rows = randuriOferta()
    rows.splice(5, 0, ['Deviz oferta ZZ0399 4.1.9/9 Alt deviz'])
    expect(() => ofertaDinRanduri(rows)).toThrow(/mai multe rânduri „Deviz oferta”/)
  })
  it('fără antetul tabelului / fără rândul 0 … 13', () => {
    expect(() => ofertaDinRanduri([[], ['Deviz oferta ZZ0301 4.1.3/1 X'], ['001', 'A', 'B', 1, 'M']])).toThrow(/antetul tabelului/)
    expect(() => ofertaDinRanduri(randuriOferta({ strica: { faraIndex: true } }))).toThrow(/numerotare 0 … 13/)
    expect(() => ofertaDinRanduri([])).toThrow(MOTIV_FORMAT_DOCLIB.slice(0, 40))
  })
})

describe('ajutoare', () => {
  it('capitolDin (pozitiv + negativ, L13)', () => {
    expect(capitolDin('1.2.1/1 Pregatire culoar')).toBe('1.2.1/1')
    expect(capitolDin('4.1.20 /1 Subtraversare')).toBe('4.1.20/1')
    expect(capitolDin('4.1.20 / 12')).toBe('4.1.20/12')
    expect(capitolDin('Firul conductei 4.1.1/1')).toBeNull()
    expect(capitolDin('4.1.1/1x')).toBeNull()
    expect(capitolDin(null)).toBeNull()
  })
  it('separaFaza', () => {
    expect(separaFaza('GC01M1    [ 1]')).toEqual({ cod: 'GC01M1', faza: 1 })
    expect(separaFaza('GD17A1%')).toEqual({ cod: 'GD17A1%', faza: null })
    expect(separaFaza('[2]')).toEqual({ cod: '', faza: 2 })
  })
})

describe('parseOfertaDoclib — fișierul .xls (dus și întors prin SheetJS, ca în browser)', () => {
  const fisier = (nume, rows, foi = ['form_c4c5']) => {
    const wb = XLSX.utils.book_new()
    for (const f of foi) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), f)
    const buf = XLSX.write(wb, { type: 'array', bookType: /\.xlsx$/.test(nume) ? 'xlsx' : 'biff8' })
    return { name: nume, arrayBuffer: async () => buf }
  }
  it('.xls (BIFF8): același rezultat ca pe rânduri', async () => {
    const r = await parseOfertaDoclib(fisier('ZZ0301 Firul conductei.xls', randuriOferta()))
    expect(r.complet).toBe(true)
    expect(r.foaie).toBe('form_c4c5')
    expect(r.articole.map(a => a.cheie)).toEqual(ofertaDinRanduri(randuriOferta()).articole.map(a => a.cheie))
    expect(r.control.total_general).toBe(3503.98)
  })
  it('alt tip de fișier / registru fără foaia ofertei / două foi cu ofertă → refuz', async () => {
    await expect(parseOfertaDoclib({ name: 'x.docx', arrayBuffer: async () => new ArrayBuffer(0) })).rejects.toThrow(/nu e .xls/)
    await expect(parseOfertaDoclib(fisier('x.xlsx', [['altceva']], ['Foaie1']))).rejects.toThrow(/nicio foaie/)
    await expect(parseOfertaDoclib(fisier('x.xlsx', randuriOferta(), ['a', 'b']))).rejects.toThrow(/2 foi cu forma ofertei/)
  })
  it('arataOfertaDoclib: doar cu „Deviz oferta” ȘI antet', () => {
    expect(arataOfertaDoclib(randuriOferta())).toBe(true)
    expect(arataOfertaDoclib([['Deviz oferta ZZ0301 X']])).toBe(false)
  })
  it('de ce e nevoie de cititorul nou: devizParser.parseDevizExcel citește antetul drept articol și nu are preț (comportament vechi, neschimbat)', async () => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(randuriOferta()), 'form_c4c5')
    const out = await parseDevizExcel(XLSX.write(wb, { type: 'array', bookType: 'biff8' }))
    expect(out.every(a => a.valoare === null && a.deviz_cod === '')).toBe(true)
    expect(out.length).not.toBe(ARTICOLE_OFERTA.length)
  })
})
