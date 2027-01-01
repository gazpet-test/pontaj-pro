// Teste pentru legarea jurnal ↔ ofertă și comparația la dată (jurnalOferta.js) — date SINTETICE. Așteptările sunt calculate de mână
// în comentarii (L25), pe oferta din jurnalOferta.fixture.js: ZZ0301 (001 QA01X1 12,5 × 100 lei; 002 / 003 QB02X1 3 / 2 × 310;
// 004 TRZ01 20 × 5; 005 7000001 4 × 25), ZZ0302 (001 TRZ01 20 × 5; 002 GD17A1% 10 × 6), ZZ0401 pe alt obiect.
import { describe, it, expect } from 'vitest'
import { ofertaDinRanduri } from './ofertaDoclib.js'
import { citesteJurnalFoaie } from './jurnalSantier.js'
import { legaJurnalOferta, comparaLaData, tipLucrare, codComparabil, numarObiect, sfarsitLuna, indexOferte, devizPentruStadiu } from './jurnalOferta.js'
import { randuriOferta, foaieJurnal } from './jurnalOferta.fixture.js'

const Z = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05']
const O1 = ofertaDinRanduri(randuriOferta(), { fisier: 'ZZ0301.xls' })
const O2 = ofertaDinRanduri(randuriOferta({
  deviz: 'Deviz oferta ZZ0302 4.1.20/1 Subtraversare sintetica TD1',
  articole: [['001', 'TRZ01', 'TRANSPORT SINTETIC', 20, 'TONA', [0, 0, 0, 5]], ['002', 'GD17A1%', 'SUDURA SINTETICA', 10, 'BUC.', [1, 2, 3, 0]]],
}), { fisier: 'ZZ0302.xls' })
const O3 = ofertaDinRanduri(randuriOferta({
  obiect: 'Obiectul:    0004  45000000    TRONSON FICTIV 4', deviz: 'Deviz oferta ZZ0401 4.1.3/1 Firul conductei tr.4',
  articole: [['001', 'QA01X1', 'SAPATURA SINTETICA', 1, 'M', [1, 0, 0, 0]]],
}), { fisier: 'ZZ0401.xls' })
const OFERTE = [O1, O2, O3]

const JURNAL = citesteJurnalFoaie(foaieJurnal({
  randuri: [
    { b: 'Obiect nr. ', c: '3 TRONSON FICTIV 3' },
    { b: 'STADIUL FIZIC :', c: '4.1.3/1 Firul conductei' }, // fără cod: obiect 3 + capitol 4.1.3/1 → ZZ0301 (ZZ0401 e pe obiectul 4)
    { b: 'QA01X1', c: 'SAPATURA', d: '100 MC.', e: 12.5, h: 12.5, zile: { [Z[0]]: 5, [Z[1]]: 3 } }, // poz. 1 = 001 → pozitie
    { b: 'QB02X1', c: 'MONTAJ', d: 'HM.', e: 3, f: 3, g: 0, h: 0, zile: { [Z[1]]: 1 } }, // poz. 2 = 002; NR 3 → revizuit 0, lucrat 1
    { b: 'EXTRA1', c: 'RAND IN PLUS', d: 'M', e: 1, h: 1 }, // poz. 3 ≠ cod; EXTRA1 nu există → de verificat
    { b: 'QB02X1', c: 'MONTAJ 2', d: 'HM.', e: 2, h: 2, zile: { [Z[0]]: 2.5 } }, // poz. 4 ≠; cod + cant. 2 → 003
    { b: 'TRZ01', c: 'TRANSPORT', d: 'TONA', e: 20, h: 20, zile: { [Z[2]]: 10 } }, // poz. 5 ≠; cod + cant. 20 → 004
    { b: 7000001, c: 'PIESA', d: 'BUC', e: 4, h: 4, zile: { [Z[0]]: 4 } }, // poz. 6 nu există; cod + cant. → 005 (BUC = BUC.)
    { b: 'STADIUL FIZIC :', c: ' ZZ0302 4.1.20 /1 Subtraversare' }, // cod scris → ZZ0302 (obiect și capitol la fel)
    { b: 'TRZ01', c: 'TRANSPORT', d: 'TONA', e: 20, h: 20, zile: { [Z[3]]: 20 } },
    { b: 'GD17A1', c: 'SUDURA', d: 'BUC.', e: 10, h: 10, zile: { [Z[1]]: 6 } }, // „%” lipsă în jurnal
    { b: 'Obiect nr. ', c: '4 TRONSON FICTIV 4' },
    { b: 'STADIUL FIZIC :', c: 'ZZ0302 4.1.3/1 Cod gresit' }, // cod existent, dar alt obiect → tot stadiul de verificat
    { b: 'QA01X1', c: 'SAPATURA', d: 'M', e: 1, h: 1, zile: { [Z[0]]: 1 } },
    { b: 'Obiect nr. ', c: '5 TRONSON FICTIV 5' },
    { b: 'STADIUL FIZIC :', c: '4.1.9/9 Deviz inexistent' },
    { b: 'QZ99', c: 'NECUNOSCUT', d: 'M', e: 1, h: 1 },
  ],
}), { azi: '2026-03-10' })
const LEGARE = legaJurnalOferta(JURNAL, OFERTE)
const lin = (deviz, nr, cod, um, cantitate) => ({ obiect_cod: '0003', deviz_cod: deviz, nr, cod, um, cantitate, tip_rand: 'articol' })
const SL1 = {
  eticheta: 'SL1', devize: [
    { deviz_cod: 'ZZ0301', luna: 3, an: 2026, linii: [lin('ZZ0301', '001', 'QA01X1', '100 MC.', 6), lin('ZZ0301', '003', 'QB02X1', 'HM.', 1), lin('ZZ0301', '004', 'TRZ01', 'TONA', 12), lin('ZZ0301', '009', 'NUEXISTA', 'M', 1), lin('ZZ0301', '005', '7000001', 'M', 1)] },
    { deviz_cod: 'ZZ0302', luna: 4, an: 2026, linii: [lin('ZZ0302', '002', 'GD17A1%', 'BUC.', 5)] },
  ],
}
const pe = (rez, cheie) => rez.articole.find(a => a.cheie === cheie)

describe('legaJurnalOferta — stadiu → deviz', () => {
  it('fără cod: obiect + capitol; cu cod: codul, verificat cu obiectul și capitolul', () => {
    expect(LEGARE.stadii.map(s => [s.obiect_nr, s.deviz_cod_oferta, s.nivel])).toEqual([
      [3, 'ZZ0301', 'capitol'], [3, 'ZZ0302', 'cod'], [4, null, 'de_verificat'], [5, null, 'de_verificat'],
    ])
    expect(LEGARE.stadii[2].motiv).toMatch(/obiectul din jurnal \(4\) ≠ obiectul devizului în ofertă \(3\)/)
    expect(LEGARE.stadii[3].motiv).toMatch(/niciun deviz al ofertei pe obiectul 5 cu capitolul 4.1.9\/9/)
  })
  it('două devize pe același obiect + capitol → de verificat (nu alegem)', () => {
    const O1bis = { ...O1, deviz_cod: 'ZZ0309', articole: [] }
    const idx = indexOferte([O1, O1bis])
    expect(devizPentruStadiu({ obiect_nr: 3, capitol: '4.1.3/1' }, idx).motiv).toMatch(/2 devize ale ofertei pe obiectul 3 cu capitolul 4.1.3\/1 \(ZZ0301, ZZ0309\)/)
  })
  it('același cod de deviz în două fișiere de ofertă → devizul nu se folosește', () => {
    const l = legaJurnalOferta(JURNAL, [O1, O1, O2])
    expect(l.probleme[0].motiv).toMatch(/ZZ0301 apare în două fișiere/)
    expect(l.stadii[0].nivel).toBe('de_verificat')
  })
})

describe('legaJurnalOferta — rând → articol', () => {
  it('poziție + cod, apoi cod + cantitate unică, altfel de verificat', () => {
    expect(LEGARE.articole.map(a => [a.cod, a.pozitie, a.legatura.nivel, a.legatura.nr ?? null])).toEqual([
      ['QA01X1', 1, 'pozitie', '001'], ['QB02X1', 2, 'pozitie', '002'], ['EXTRA1', 3, 'de_verificat', null], ['QB02X1', 4, 'cod_cantitate', '003'],
      ['TRZ01', 5, 'cod_cantitate', '004'], ['7000001', 6, 'cod_cantitate', '005'], ['TRZ01', 1, 'pozitie', '001'], ['GD17A1', 2, 'pozitie', '002'],
      ['QA01X1', 1, 'de_verificat', null], ['QZ99', 1, 'de_verificat', null],
    ])
    expect(LEGARE.articole[2].legatura.motiv).toMatch(/codul EXTRA1 nu există în devizul ZZ0301 \(la poziția 3 oferta are QB02X1\)/)
    expect(LEGARE.articole[3].legatura.cheie).toBe('0003|ZZ0301|QB02X1|#003')
    expect(LEGARE.rezumat).toEqual({ pozitie: 4, cod_cantitate: 3, de_verificat: 3 })
    expect(LEGARE.oferta_fara_jurnal).toEqual(['0004|ZZ0401|QA01X1'])
    expect(LEGARE.devize_fara_jurnal).toEqual(['ZZ0401'])
  })
  it('cod + cantitate cu doi candidați → de verificat; UM diferit → de verificat; cantitate diferită la poziție → avertisment', () => {
    const O = ofertaDinRanduri(randuriOferta({ articole: [['001', 'A1', 'X', 5, 'M', [1, 0, 0, 0]], ['002', 'A1', 'Y', 5, 'M', [1, 0, 0, 0]], ['003', 'B1', 'Z', 2, 'MC', [1, 0, 0, 0]]] }))
    const J = citesteJurnalFoaie(foaieJurnal({ randuri: [
      { b: 'Obiect nr. ', c: '3 T' }, { b: 'STADIUL FIZIC :', c: '4.1.3/1 X' },
      { b: 'B1', c: 'Z', d: 'MC', e: 2.5 }, // poz. 1 ≠ A1; B1 cu 2,5 nu există → de verificat
      { b: 'A1', c: 'X', d: 'M', e: 5 }, // poz. 2 = A1 (002) → poziție
      { b: 'B1', c: 'Z', d: 'M', e: 2 }, // poz. 3 = B1, dar UM M ≠ MC → de verificat
      { b: 'A1', c: 'X', d: 'M', e: 7 }, // poz. 4 nu există; A1 cu 7 nu există → de verificat
    ] }), { azi: '2026-03-10' })
    const l = legaJurnalOferta(J, [O])
    expect(l.articole.map(a => a.legatura.nivel)).toEqual(['de_verificat', 'pozitie', 'de_verificat', 'de_verificat'])
    expect(l.articole[2].legatura.motiv).toMatch(/UM diferit: jurnal „M”, ofertă „MC”/)
    const J2 = citesteJurnalFoaie(foaieJurnal({ randuri: [{ b: 'Obiect nr. ', c: '3 T' }, { b: 'STADIUL FIZIC :', c: '4.1.3/1 X' }, { b: 'A1', c: 'X', d: 'M', e: 6 }, { b: 'A1', c: 'X', d: 'M', e: 5 }, { b: 'A2', c: 'W', d: 'M', e: 5 }] }), { azi: '2026-03-10' })
    const l2 = legaJurnalOferta(J2, [O])
    expect(l2.articole[0].legatura).toMatchObject({ nivel: 'pozitie', avertisment: 'cantitatea de ofertă din jurnal (6) ≠ oferta (5)' })
    expect(l2.articole[1].legatura.nivel).toBe('pozitie')
  })
  it('doi candidați cod + cantitate (niciunul la poziție) → de verificat, cu numerele lor', () => {
    const O = ofertaDinRanduri(randuriOferta({ articole: [['001', 'C0', 'X', 1, 'M', [1, 0, 0, 0]], ['002', 'A1', 'X', 5, 'M', [1, 0, 0, 0]], ['003', 'A1', 'Y', 5, 'M', [1, 0, 0, 0]]] }))
    const J = citesteJurnalFoaie(foaieJurnal({ randuri: [{ b: 'Obiect nr. ', c: '3 T' }, { b: 'STADIUL FIZIC :', c: '4.1.3/1 X' }, { b: 'A1', c: 'X', d: 'M', e: 5 }] }), { azi: '2026-03-10' })
    expect(legaJurnalOferta(J, [O]).articole[0].legatura.motiv).toBe('2 articole ale devizului au codul A1 și aceeași cantitate (002, 003)')
  })
})

describe('comparaLaData — la 31.03.2026, revizuit din jurnal', () => {
  const R = comparaLaData({ oferte: OFERTE, legare: LEGARE, situatii: [SL1], data: '2026-03-31' })
  it('lucrat / decontat / revizuit / nefacturat pe articol', () => {
    const v = k => { const a = pe(R, k); return [a.revizuit, a.lucrat, a.decontat, a.nefacturat, a.valoare_nefacturata] }
    expect(v('0003|ZZ0301|QA01X1')).toEqual([12.5, 8, 6, 2, 200]) // min(8; 12,5) − 6 = 2 × 100 lei
    expect(v('0003|ZZ0301|QB02X1|#002')).toEqual([0, 1, 0, 0, 0]) // renunțat prin NR, lucrat 1
    expect(v('0003|ZZ0301|QB02X1|#003')).toEqual([2, 2.5, 1, 1, 310]) // min(2,5; 2) − 1 = 1 × 310
    expect(v('0003|ZZ0301|TRZ01')).toEqual([20, 10, 12, 0, 0]) // decontat peste lucrat
    expect(v('0003|ZZ0301|7000001')).toEqual([4, 4, 0, 4, 100]) // linia de situație cu UM „M” nu se adună
    expect(v('0003|ZZ0302|TRZ01')).toEqual([20, 20, 0, 20, 100])
    expect(v('0003|ZZ0302|GD17A1%')).toEqual([10, 6, 0, 6, 36]) // situația din aprilie nu intră la 31.03
    expect(pe(R, '0004|ZZ0401|QA01X1')).toMatchObject({ lucrat: null, nefacturat: null, revizuit_sursa: 'oferta' })
  })
  it('renunțat prin act, apare lucrat: listă separată, NICIODATĂ la de facturat', () => {
    expect(R.liste.renuntat_lucrat).toEqual(['0003|ZZ0301|QB02X1|#002'])
    expect(R.liste.de_facturat).not.toContain('0003|ZZ0301|QB02X1|#002')
    expect(R.liste.lucrat_peste_revizuit).not.toContain('0003|ZZ0301|QB02X1|#002')
    expect(pe(R, '0003|ZZ0301|QB02X1|#002')).toMatchObject({ renuntat_lucrat: true, nr_cant: -3, revizuit_sursa: 'jurnal' })
  })
  it('listele: de facturat, decontat peste lucrat, lucrat peste revizuit, fără jurnal, linii de situație fără articol', () => {
    expect(R.liste.de_facturat).toEqual(['0003|ZZ0301|QA01X1', '0003|ZZ0301|QB02X1|#003', '0003|ZZ0301|7000001', '0003|ZZ0302|TRZ01', '0003|ZZ0302|GD17A1%'])
    expect(R.liste.decontat_peste_lucrat).toEqual(['0003|ZZ0301|TRZ01'])
    expect(pe(R, '0003|ZZ0301|TRZ01').decontat_peste_lucrat).toBe(2)
    expect(R.liste.lucrat_peste_revizuit).toEqual(['0003|ZZ0301|QB02X1|#003'])
    expect(pe(R, '0003|ZZ0301|QB02X1|#003').lucrat_peste_revizuit).toBe(0.5)
    expect(R.liste.fara_jurnal).toEqual(['0004|ZZ0401|QA01X1'])
    expect(R.liste.decontat_nelegat.map(x => [x.cod, x.motiv])).toEqual([
      ['NUEXISTA', 'articolul 0003|ZZ0301|NUEXISTA nu există în ofertă'], ['7000001', 'UM diferit: situație „M”, ofertă „BUC.”'],
    ])
    expect(R.liste.jurnal_de_verificat.map(x => [x.cod, x.lucrat])).toEqual([['EXTRA1', 0], ['QA01X1', 1], ['QZ99', 0]])
    expect(R.complet).toBe(false)
  })
  it('totaluri pe tronson și pe tipul lucrării (lei, prețul ofertei)', () => {
    const t3 = R.totaluri.pe_tronson.find(t => t.obiect_cod === '0003')
    // nefacturat: 200 + 310 + 100 + 100 + 36 = 746; decontat: 6×100 + 1×310 + 12×5 = 970; renunțat lucrat: 1 × 310
    expect(t3).toMatchObject({ articole: 7, fara_jurnal: 0, valoare_nefacturata: 746, valoare_decontata: 970, valoare_renuntat_lucrat: 310 })
    // lucrat în limită: 8×100 + 2×310 + 10×5 + 4×25 + 20×5 + 6×6 = 800 + 620 + 50 + 100 + 100 + 36 = 1706; peste revizuit 0,5 × 310 = 155
    expect(t3).toMatchObject({ valoare_lucrata_in_limita: 1706, valoare_peste_revizuit: 155 })
    expect(R.totaluri.pe_tronson.find(t => t.obiect_cod === '0004')).toMatchObject({ articole: 1, fara_jurnal: 1, valoare_nefacturata: 0 })
    expect(R.totaluri.pe_tip_lucrare.map(t => [t.tip_lucrare, t.articole, t.valoare_nefacturata])).toEqual([['Firul conductei', 6, 610], ['Subtraversare sintetica', 2, 136]])
    expect(R.totaluri.proiect).toMatchObject({ articole: 8, valoare_nefacturata: 746 })
    expect(R.factori_deviz.find(f => f.deviz_cod === 'ZZ0301').factor).toBeCloseTo(3503.98 / 3000, 6)
  })
})

describe('comparaLaData — data aleasă, sursele revizuitului, situațiile îndoielnice', () => {
  it('la 03.03.2026: doar zilele până atunci; situația din martie încă neîncheiată', () => {
    const R = comparaLaData({ oferte: OFERTE, legare: LEGARE, situatii: [SL1], data: '2026-03-03' })
    expect([pe(R, '0003|ZZ0301|QA01X1').lucrat, pe(R, '0003|ZZ0301|QA01X1').decontat]).toEqual([8, 0])
    expect(pe(R, '0003|ZZ0302|TRZ01').lucrat).toBe(0)
  })
  it('la 30.04.2026 situația din aprilie intră', () => {
    const R = comparaLaData({ oferte: OFERTE, legare: LEGARE, situatii: [SL1], data: '2026-04-30' })
    expect(pe(R, '0003|ZZ0302|GD17A1%')).toMatchObject({ decontat: 5, nefacturat: 1 })
  })
  it('modificările din ERP (cu semn) înlocuiesc coloanele jurnalului; diferențele = avertisment; cele fără articol = problemă', () => {
    const R = comparaLaData({ oferte: OFERTE, legare: LEGARE, situatii: [], data: '2026-03-31', modificari: [
      { cheie: '0003|ZZ0301|QB02X1|#002', cantitate: -3, tip: 'NR' },
      { obiect_cod: '0003', deviz_cod: 'ZZ0301', cod: 'QA01X1', nr: '001', cantitate: 2, tip: 'NCS' },
      { cheie: '0003|ZZ0301|NIMIC', cantitate: 1, tip: 'NCS' },
    ] })
    expect(pe(R, '0003|ZZ0301|QA01X1')).toMatchObject({ revizuit: 14.5, ncs_cant: 2, revizuit_sursa: 'erp', avertismente: ['jurnalul are NR 0 / NCS 0, ERP-ul NR 0 / NCS 2'] })
    expect(pe(R, '0003|ZZ0301|QB02X1|#002')).toMatchObject({ revizuit: 0, renuntat_lucrat: true })
    expect(pe(R, '0003|ZZ0301|7000001')).toMatchObject({ revizuit: 4, revizuit_sursa: 'erp' })
    expect(R.liste.modificari_nelegate).toHaveLength(1)
    expect(R.probleme.map(p => p.motiv)).toContain('1 modificări (NR / NCS / AA) nu au articol în ofertă sau nu au cantitate — revizuitul lor e necunoscut')
  })
  it('același deviz pe aceeași lună în două situații → problemă, articolele incerte (nu se ascunde dublarea)', () => {
    const SL1b = { eticheta: 'SL1 refăcută', devize: [{ deviz_cod: 'ZZ0301', luna: 3, an: 2026, linii: [lin('ZZ0301', '001', 'QA01X1', '100 MC.', 1)] }] }
    const R = comparaLaData({ oferte: OFERTE, legare: LEGARE, situatii: [SL1, SL1b], data: '2026-03-31' })
    expect(R.probleme.map(p => p.motiv).join(' ')).toMatch(/ZZ0301 pe luna 3\/2026 apare în două situații \(SL1 și SL1 refăcută\)/)
    expect(pe(R, '0003|ZZ0301|QA01X1')).toMatchObject({ decontat: 7, incert: true })
    expect(R.liste.incerte).toContain('0003|ZZ0301|QA01X1')
  })
  it('deviz de situație fără lună / an → nu se adună, articolul e incert', () => {
    const S = { devize: [{ deviz_cod: 'ZZ0301', luna: null, an: null, linii: [lin('ZZ0301', '001', 'QA01X1', '100 MC.', 1)] }] }
    const R = comparaLaData({ oferte: OFERTE, legare: LEGARE, situatii: [S], data: '2026-03-31' })
    expect(pe(R, '0003|ZZ0301|QA01X1')).toMatchObject({ decontat: 0, decontat_incert: ['situația 1: devizul ZZ0301 fără lună / an'], incert: true })
  })
  it('#VALUE! în jurnal până la dată → lucrat incert', () => {
    const J = citesteJurnalFoaie(foaieJurnal({ randuri: [{ b: 'Obiect nr. ', c: '3 T' }, { b: 'STADIUL FIZIC :', c: '4.1.3/1 X' }, { b: 'QA01X1', c: 'S', d: '100 MC.', e: 12.5, zile: { [Z[0]]: { t: 'e', v: 15, w: '#VALUE!' }, [Z[1]]: 2 } }] }), { azi: '2026-03-10' })
    const R = comparaLaData({ oferte: [O1], legare: legaJurnalOferta(J, [O1]), data: '2026-03-31' })
    expect(pe(R, '0003|ZZ0301|QA01X1')).toMatchObject({ lucrat: 2, incert: true })
    expect(pe(R, '0003|ZZ0301|QA01X1').lucrat_incert[0]).toMatch(/#VALUE!/)
  })
  it('data invalidă → eroare', () => {
    expect(() => comparaLaData({ oferte: OFERTE, legare: LEGARE, data: '31.03.2026' })).toThrow(/AAAA-LL-ZZ/)
  })
})

describe('ajutoare', () => {
  it('tipLucrare', () => {
    expect(tipLucrare('4.1.1/2 Subtraversare apa TA1 P. Zegaia')).toBe('Subtraversare apa')
    expect(tipLucrare('4.1.3/4 Subtraversare drum TD4 DJ607 A la Km 18+827')).toBe('Subtraversare drum')
    expect(tipLucrare('4.1.1/9 Probe de presiune tr.12')).toBe('Probe de presiune')
    expect(tipLucrare('4.1.1/12 Realizare terase tr. 12')).toBe('Realizare terase')
    expect(tipLucrare('4 2.12 /5 Montaj utilaje tehnologice')).toBe('Montaj utilaje tehnologice')
    expect(tipLucrare(' BJ0203 4.1.2/1 Firul conductei')).toBe('Firul conductei')
    expect(tipLucrare('')).toBe('(fără nume)')
  })
  it('codComparabil, numarObiect, sfarsitLuna', () => {
    expect(codComparabil('gd17a1%')).toBe(codComparabil('GD17A1'))
    expect(codComparabil('A1')).not.toBe(codComparabil('A11'))
    expect(numarObiect('0012')).toBe(12)
    expect(numarObiect('12 TRONSON 12')).toBe(12)
    expect(numarObiect('TRONSON')).toBeNull()
    expect(sfarsitLuna(2026, 2)).toBe('2026-02-28')
    expect(sfarsitLuna(2028, 2)).toBe('2028-02-29')
    expect(sfarsitLuna(2026, 12)).toBe('2026-12-31')
  })
})
