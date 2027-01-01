// Teste pentru legarea jurnal ↔ ofertă și comparația la dată (jurnalOferta.js) — date SINTETICE. Așteptările sunt calculate de mână
// în comentarii (L25), pe oferta din jurnalOferta.fixture.js: ZZ0301 (001 QA01X1 12,5 × 100 lei; 002 / 003 QB02X1 3 / 2 × 310;
// 004 TRZ01 20 × 5; 005 7000001 4 × 25), ZZ0302 (001 TRZ01 20 × 5; 002 GD17A1% 10 × 6), ZZ0401 pe alt obiect.
import { describe, it, expect } from 'vitest'
import { ofertaDinRanduri } from './ofertaDoclib.js'
import { citesteJurnalFoaie } from './jurnalSantier.js'
import { legaJurnalOferta, comparaLaData, tipLucrare, codComparabil, numarObiect, sfarsitLuna, indexOferte, devizPentruStadiu } from './jurnalOferta.js'
import { factorUm } from './um.js'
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
    expect(l.articole[2].legatura.motiv).toMatch(/UM fără conversie sigură: jurnal „M”, ofertă „MC”/)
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
    expect(R.liste.de_facturat).toEqual(['0003|ZZ0301|QA01X1', '0003|ZZ0301|QB02X1|#003', '0003|ZZ0302|TRZ01', '0003|ZZ0302|GD17A1%'])
    expect(R.liste.de_facturat_incert).toEqual(['0003|ZZ0301|7000001']) // SL1 îl are în „M”, oferta în „BUC.” → decontatul lui nu se știe
    expect(R.liste.decontat_peste_lucrat).toEqual(['0003|ZZ0301|TRZ01'])
    expect(pe(R, '0003|ZZ0301|TRZ01').decontat_peste_lucrat).toBe(2)
    expect(R.liste.lucrat_peste_revizuit).toEqual(['0003|ZZ0301|QB02X1|#003'])
    expect(pe(R, '0003|ZZ0301|QB02X1|#003').lucrat_peste_revizuit).toBe(0.5)
    expect(R.liste.fara_jurnal).toEqual(['0004|ZZ0401|QA01X1'])
    expect(R.liste.decontat_nelegat.map(x => [x.cod, x.motiv])).toEqual([
      ['NUEXISTA', 'articolul 0003|ZZ0301|NUEXISTA nu există în ofertă'], ['7000001', 'UM fără conversie sigură: situație „M”, ofertă „BUC.”'],
    ])
    expect(R.liste.jurnal_de_verificat.map(x => [x.cod, x.lucrat])).toEqual([['EXTRA1', 0], ['QA01X1', 1], ['QZ99', 0]])
    expect(R.complet).toBe(false)
  })
  it('totaluri pe tronson și pe tipul lucrării (lei, prețul ofertei)', () => {
    const t3 = R.totaluri.pe_tronson.find(t => t.obiect_cod === '0003')
    // nefacturat cert: 200 + 310 + 100 + 36 = 646, incert (7000001): 100; decontat: 6×100 + 1×310 + 12×5 = 970; renunțat lucrat: 1 × 310
    expect(t3).toMatchObject({ articole: 7, fara_jurnal: 0, valoare_nefacturata: 646, valoare_nefacturata_incert: 100, valoare_decontata: 970, valoare_renuntat_lucrat: 310 })
    // lucrat în limită cert: 8×100 + 2×310 + 10×5 + 20×5 + 6×6 = 800 + 620 + 50 + 100 + 36 = 1606, incert 4×25 = 100; peste revizuit 0,5 × 310 = 155
    expect(t3).toMatchObject({ valoare_lucrata_in_limita: 1606, valoare_lucrata_in_limita_incert: 100, valoare_peste_revizuit: 155 })
    expect(R.totaluri.pe_tronson.find(t => t.obiect_cod === '0004')).toMatchObject({ articole: 1, fara_jurnal: 1, valoare_nefacturata: 0 })
    expect(R.totaluri.pe_tip_lucrare.map(t => [t.tip_lucrare, t.articole, t.valoare_nefacturata])).toEqual([['Firul conductei', 6, 510], ['Subtraversare sintetica', 2, 136]])
    expect(R.totaluri.proiect).toMatchObject({ articole: 8, valoare_nefacturata: 646 })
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
    expect(R.liste.modificari_nelegate[0].motiv).toBe('fără articol în ofertă')
    expect(R.probleme.map(p => p.motiv)).toContain('1 modificări (NR / NCS / AA) nu au articol în ofertă, cantitate, tip sau UM sigur — revizuitul lor e necunoscut')
  })
  it('modificare din ERP fără cantitate / cu tip necunoscut pe un articol găsit → revizuitul lui e NECUNOSCUT (nu ignorat, nu pus la AA)', () => {
    const R = comparaLaData({ oferte: OFERTE, legare: LEGARE, situatii: [], data: '2026-03-31', modificari: [
      { cheie: '0003|ZZ0301|TRZ01', cantitate: NaN, tip: 'NCS' }, { cheie: '0003|ZZ0302|TRZ01', cantitate: 1, tip: 'XX' },
    ] })
    expect(pe(R, '0003|ZZ0301|TRZ01')).toMatchObject({ revizuit: null, nefacturat: null, incert: true, revizuit_incert: ['modificare din ERP fără cantitate'] })
    expect(pe(R, '0003|ZZ0302|TRZ01')).toMatchObject({ revizuit: null, aa_cant: 0, incert: true })
    expect(R.liste.modificari_nelegate.map(m => m.motiv)).toEqual(['fără cantitate', 'tip necunoscut („XX”)'])
    expect(R.liste.de_facturat).not.toContain('0003|ZZ0302|TRZ01') // înainte: revizuit 21 și 20 de facturat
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
    // nefacturat 2 × 100 = 200 lei, dar INCERT: nu la „de facturat”, nu în totalul cert; separat
    expect(pe(R, '0003|ZZ0301|QA01X1')).toMatchObject({ nefacturat: 2, valoare_nefacturata: 200 })
    expect(R.liste.de_facturat).toEqual([])
    expect(R.liste.de_facturat_incert).toEqual(['0003|ZZ0301|QA01X1'])
    expect(R.totaluri.proiect).toMatchObject({ valoare_nefacturata: 0, valoare_nefacturata_incert: 200, valoare_lucrata_in_limita: 0, valoare_lucrata_in_limita_incert: 200 })
  })
  it('data invalidă → eroare', () => {
    expect(() => comparaLaData({ oferte: OFERTE, legare: LEGARE, data: '31.03.2026' })).toThrow(/AAAA-LL-ZZ/)
  })
})

describe('UM: conversie doar prin factori siguri, înainte de potrivire și de calcule', () => {
  // ZZ0301 / 001 QA01X1 e în „100 MC.” (12,5 × 100 lei); jurnalul și situația scriu în „MC”
  const J = citesteJurnalFoaie(foaieJurnal({ randuri: [
    { b: 'Obiect nr. ', c: '3 T' }, { b: 'STADIUL FIZIC :', c: '4.1.3/1 X' },
    { b: 'EXTRA1', c: 'RAND IN PLUS', d: 'M', e: 1 }, // poz. 1 ≠ QA01X1
    { b: 'QA01X1', c: 'SAPATURA', d: 'MC', e: 1250, zile: { [Z[0]]: 500, [Z[1]]: 300 } }, // poz. 2 ≠; 1250 MC = 12,5 × 100 MC → cod + cantitate
    { b: 'TRZ01', c: 'TRANSPORT', d: 'KG', e: 20, zile: { [Z[0]]: 1000 } }, // poz. 3 ≠; 20 = 20, dar KG → TONA nu e în listă: fără conversie sigură
  ] }), { azi: '2026-03-10' })
  const L = legaJurnalOferta(J, [O1])
  const S = { eticheta: 'S', complet: true, devize: [{ deviz_cod: 'ZZ0301', luna: 3, an: 2026, linii: [lin('ZZ0301', '001', 'QA01X1', 'MC', 600)] }] }
  it('legarea: cantitatea jurnalului e dusă în UM-ul ofertei înainte de comparația cod + cantitate; UM neconvertibil = de verificat', () => {
    expect(L.articole.map(a => [a.cod, a.legatura.nivel, a.legatura.factor_um ?? null])).toEqual([['EXTRA1', 'de_verificat', null], ['QA01X1', 'cod_cantitate', 0.01], ['TRZ01', 'de_verificat', null]])
    expect(L.articole[2].legatura.motiv).toBe('cod + cantitate duc la articolul 004, dar UM fără conversie sigură: jurnal „KG”, ofertă „TONA”')
    expect(L.articole[1].legatura.avertisment).toBeNull()
  })
  it('lucrat 500 + 300 MC = 8 × 100 MC, decontat 600 MC = 6 × 100 MC → nefacturat 2 × 100 lei (nu 800 / 600 „unități de ofertă”)', () => {
    const R = comparaLaData({ oferte: [O1], legare: L, situatii: [S], data: '2026-03-31' })
    const a = pe(R, '0003|ZZ0301|QA01X1')
    expect(a).toMatchObject({ lucrat: 8, lucrat_um_jurnal: 800, jurnal_um: 'MC', jurnal_factor_um: 0.01, decontat: 6, revizuit: 12.5, nefacturat: 2, valoare_nefacturata: 200, lucrat_peste_revizuit: null })
    expect(a.avertismente).toEqual(['S: 600 MC = 6 100 MC.', 'jurnalul scrie în „MC”: lucrat 800 MC = 8 100 MC.'])
    expect(J.articole[1].zile.map(z => z[1])).toEqual([500, 300]) // jurnalul își păstrează UM-ul propriu
    expect(R.liste.jurnal_de_verificat.find(x => x.cod === 'TRZ01')).toMatchObject({ um: 'KG', lucrat: 1000 })
  })
  it('linia de situație sau modificarea din ERP într-un UM fără conversie sigură nu se adună; modificarea cu UM convertibil se convertește', () => {
    const S2 = { ...S, devize: [{ ...S.devize[0], linii: [lin('ZZ0301', '001', 'QA01X1', 'M', 600)] }] }
    const R = comparaLaData({ oferte: [O1], legare: L, situatii: [S2], data: '2026-03-31', modificari: [{ cheie: '0003|ZZ0301|QA01X1', cantitate: 200, tip: 'NCS', um: 'MC' }] })
    expect(pe(R, '0003|ZZ0301|QA01X1')).toMatchObject({ decontat: 0, ncs_cant: 2, revizuit: 14.5 })
    expect(R.liste.decontat_nelegat.map(x => x.motiv)).toEqual(['UM fără conversie sigură: situație „M”, ofertă „100 MC.”'])
    const R2 = comparaLaData({ oferte: [O1], legare: L, situatii: [S], data: '2026-03-31', modificari: [{ cheie: '0003|ZZ0301|QA01X1', cantitate: 200, tip: 'NCS', um: 'M' }] })
    expect(pe(R2, '0003|ZZ0301|QA01X1')).toMatchObject({ revizuit: null, incert: true })
  })
  it('factorUm: doar lista comună (aceeași cu BD)', () => {
    expect(factorUm('MC', '100 MC.')).toBe(0.01)
    expect(factorUm('HM.', 'M')).toBe(100)
    expect(factorUm('M.C.', 'MC')).toBe(1)
    expect(factorUm('ora', 'ORA')).toBe(1)
    expect(factorUm('T', 'KG')).toBe(1000)
    expect(factorUm('KG', 'TONA')).toBeNull()
    expect(factorUm('M', 'MC')).toBeNull()
    expect(factorUm('', 'M')).toBeNull()
  })
})

describe('revizuit necunoscut: NR / NCS / revizuit necitibile nu devin 0', () => {
  it('ofertă 10, NR #VALUE!, revizuit declarat 0, lucrat 5 → revizuit necunoscut, nimic de facturat', () => {
    const J = citesteJurnalFoaie(foaieJurnal({ randuri: [
      { b: 'Obiect nr. ', c: '3 T' }, { b: 'STADIUL FIZIC :', c: ' ZZ0302 4.1.20/1 X' }, { b: 'TRZ01', c: 'T', d: 'TONA', e: 20, h: 20 },
      { b: 'GD17A1', c: 'S', d: 'BUC.', e: 10, f: { t: 'e', v: 15, w: '#VALUE!' }, h: 0, zile: { [Z[0]]: 5 } },
    ] }), { azi: '2026-03-10' })
    const R = comparaLaData({ oferte: [O2], legare: legaJurnalOferta(J, [O2]), data: '2026-03-31' })
    expect(pe(R, '0003|ZZ0302|GD17A1%')).toMatchObject({ lucrat: 5, revizuit: null, nefacturat: null, valoare_nefacturata: null, incert: true })
    expect(pe(R, '0003|ZZ0302|GD17A1%').revizuit_incert).toEqual(['celulă necitibilă în jurnal: NOTE DE RENUNȚARE: eroare Excel (#VALUE!) (F27)']) // rândurile 24–27
    expect(R.liste.de_facturat).toEqual([]) // înainte: revizuit 10 → 5 de facturat
    expect(R.liste.incerte).toEqual(['0003|ZZ0302|GD17A1%'])
    expect(R.totaluri.proiect.valoare_nefacturata).toBe(0)
  })
  it('cu revizuitul din ERP, celula necitibilă din jurnal = avertisment; articolul rămâne incert (nefacturat doar în lista separată)', () => {
    const J = citesteJurnalFoaie(foaieJurnal({ randuri: [
      { b: 'Obiect nr. ', c: '3 T' }, { b: 'STADIUL FIZIC :', c: ' ZZ0302 4.1.20/1 X' }, { b: 'TRZ01', c: 'T', d: 'TONA', e: 20 },
      { b: 'GD17A1', c: 'S', d: 'BUC.', e: 10, g: { t: 's', v: 'vezi NCS' }, zile: { [Z[0]]: 5 } },
    ] }), { azi: '2026-03-10' })
    const R = comparaLaData({ oferte: [O2], legare: legaJurnalOferta(J, [O2]), data: '2026-03-31', modificari: [] })
    expect(pe(R, '0003|ZZ0302|GD17A1%')).toMatchObject({ revizuit: 10, revizuit_sursa: 'erp', nefacturat: 5, incert: true, lucrat_incert: [], jurnal_incert: ['NOTE COMANDĂ SUPLIMENTARĂ: text, nu cantitate („vezi NCS”) (G27)'] })
    expect(pe(R, '0003|ZZ0302|GD17A1%').avertismente[0]).toMatch(/^jurnalul are o celulă necitibilă \(NOTE COMANDĂ SUPLIMENTARĂ: text/)
    expect([R.liste.de_facturat, R.liste.de_facturat_incert]).toEqual([[], ['0003|ZZ0302|GD17A1%']])
  })
})

describe('linii de situație marcate „diverse” / „os” de cititorul F3: nu se sar tăcut', () => {
  it('cu articol în ofertă → decontat (cu avertisment); fără articol → listată la „decontat nelegat”', () => {
    const S = { eticheta: 'S', complet: true, devize: [{ deviz_cod: 'ZZ0301', luna: 3, an: 2026, linii: [
      { ...lin('ZZ0301', '004', 'TRZ01', 'TONA', 3), tip_rand: 'diverse' }, // denumirea conține „diverse”, dar codul e articolul 004
      { ...lin('ZZ0301', '099', 'DIV', 'LEI', 1), tip_rand: 'diverse' },
    ] }] }
    const R = comparaLaData({ oferte: OFERTE, legare: LEGARE, situatii: [S], data: '2026-03-31' })
    expect(pe(R, '0003|ZZ0301|TRZ01')).toMatchObject({ decontat: 3, nefacturat: 7 }) // înainte: decontat 0 (sărită tăcut)
    expect(pe(R, '0003|ZZ0301|TRZ01').avertismente).toContain('S: linia 004 e marcată „diverse” în situație, dar are articol în ofertă — se adună la decontat')
    expect(R.liste.decontat_nelegat.map(x => [x.cod, x.tip_rand, x.motiv])).toEqual([['DIV', 'diverse', 'linie marcată „diverse” în situație, fără articol în ofertă (articolul 0003|ZZ0301|DIV nu există în ofertă)']])
  })
})

describe('complet: sursele lipsă / incomplete și legăturile nerezolvate, cu motivele scrise', () => {
  const Oc = ofertaDinRanduri(randuriOferta({ articole: [['001', 'A1', 'X', 5, 'M', [1, 0, 0, 0]]] }), { fisier: 'ZZ0301.xls' })
  const RJ = [{ b: 'Obiect nr. ', c: '3 T' }, { b: 'STADIUL FIZIC :', c: '4.1.3/1 X' }, { b: 'A1', c: 'X', d: 'M', e: 5, h: 5, zile: { [Z[0]]: 2 } }]
  const Jc = citesteJurnalFoaie(foaieJurnal({ randuri: RJ }), { azi: '2026-03-10' })
  const Sc = { eticheta: 'S', complet: true, devize: [{ deviz_cod: 'ZZ0301', luna: 3, an: 2026, linii: [lin('ZZ0301', '001', 'A1', 'M', 1)] }] }
  const cmp = (oferte, legare, situatii = [Sc]) => comparaLaData({ oferte, legare, situatii, data: '2026-03-31' })
  it('toate sursele complete și legate → complet, fără motive', () => {
    expect([Oc.complet, Jc.complet]).toEqual([true, true])
    const R = cmp([Oc], legaJurnalOferta(Jc, [Oc]))
    expect(R).toMatchObject({ complet: true, motive_incomplet: [] })
    expect(R.liste.de_facturat).toEqual(['0003|ZZ0301|A1'])
  })
  it('ofertă cu totalul general nereconciliat → incomplet (înainte: complet)', () => {
    const O = ofertaDinRanduri(randuriOferta({ articole: [['001', 'A1', 'X', 5, 'M', [1, 0, 0, 0]]], strica: { totalGeneral: 5 } }), { fisier: 'ZZ0301.xls' })
    expect(O.complet).toBe(false)
    expect(cmp([O], legaJurnalOferta(Jc, [O])).motive_incomplet).toEqual(['1 devize ale ofertei nu sunt citite complet / reconciliate (ZZ0301)', '1 articole incerte (lucrat / decontat / revizuit îndoielnice)'])
  })
  it('fără jurnal (legare fără jurnal sau lipsă) → incomplet (înainte: complet)', () => {
    expect(cmp([Oc], legaJurnalOferta(null, [Oc])).motive_incomplet).toEqual(['jurnalul lipsește — lucratul e necunoscut pe toate articolele'])
    expect(cmp([Oc], null)).toMatchObject({ complet: false, motive_incomplet: ['jurnalul lipsește — lucratul e necunoscut pe toate articolele'] })
  })
  it('jurnal citit incomplet (cantitate pe un rând care nu e articol) → incomplet', () => {
    const J = citesteJurnalFoaie(foaieJurnal({ randuri: [...RJ, { h: 0, zile: { [Z[1]]: 7 } }] }), { azi: '2026-03-10' })
    expect(J.complet).toBe(false)
    expect(cmp([Oc], legaJurnalOferta(J, [Oc])).motive_incomplet).toEqual(['jurnalul nu e citit complet (1 probleme în citire)'])
  })
  it('situație necitită complet / fără `complet` → incomplet', () => {
    expect(cmp([Oc], legaJurnalOferta(Jc, [Oc]), [{ ...Sc, complet: false }]).motive_incomplet).toEqual(['1 situații nu sunt citite complet / reconciliate (S)', '1 articole incerte (lucrat / decontat / revizuit îndoielnice)'])
    const { complet, ...faraComplet } = Sc
    expect(cmp([Oc], legaJurnalOferta(Jc, [Oc]), [faraComplet]).complet).toBe(false)
  })
  it('articol al ofertei fără rând de jurnal și rând de jurnal nelegat → incomplet, cu ambele motive', () => {
    const O = ofertaDinRanduri(randuriOferta({ articole: [['001', 'A1', 'X', 5, 'M', [1, 0, 0, 0]], ['002', 'B1', 'Y', 1, 'M', [1, 0, 0, 0]]] }), { fisier: 'ZZ0301.xls' })
    const J = citesteJurnalFoaie(foaieJurnal({ randuri: [...RJ, { b: 'C1', c: 'Z', d: 'M', e: 1 }] }), { azi: '2026-03-10' })
    expect(cmp([O], legaJurnalOferta(J, [O])).motive_incomplet).toEqual(['1 rânduri de jurnal nelegate de ofertă (de verificat)', '1 articole ale ofertei fără rând de jurnal — lucratul lor e necunoscut'])
  })
})

describe('certitudinea pe articol: ce nu e sigur nu se propune la facturat', () => {
  const of = (um, pu = 10, extra = {}) => ofertaDinRanduri(randuriOferta({ articole: [['001', 'QA01X1', 'SAPATURA', 10, um, [pu, 0, 0, 0]], ['002', 'QB02X1', 'MONTAJ', 10, 'M', [1, 0, 0, 0]]], ...extra }), { fisier: 'ZZ0301.xls' })
  const jr = (um, e, q) => citesteJurnalFoaie(foaieJurnal({ randuri: [{ b: 'Obiect nr. ', c: '3 TRONSON FICTIV 3' }, { b: 'STADIUL FIZIC :', c: '4.1.3/1 Firul conductei' }, { b: 'QA01X1', c: 'S', d: um, e, h: e, zile: { [Z[0]]: q } }, { b: 'QB02X1', c: 'M', d: 'M', e: 10, h: 10, zile: { [Z[0]]: 4 } }] }), { azi: '2026-03-10' })
  const sit = (um, extra = {}) => ({ eticheta: 'S', complet: true, devize: [{ deviz_cod: 'ZZ0301', luna: 3, an: 2026, linii: [lin('ZZ0301', '001', 'QA01X1', um, 5)] }], ...extra })
  const cmp = (o, j, situatii, data = '2026-03-31') => comparaLaData({ oferte: [o], legare: legaJurnalOferta(j, [o]), situatii, data })
  const CH = '0003|ZZ0301|QA01X1'
  const art = r => r.articole.find(a => a.cod === 'QA01X1')
  it('situație în UM fără conversie → articolul incert, nu „decontat 0” sigur; celălalt articol rămâne cert', () => {
    const r = cmp(of('M'), jr('M', 10, 5), [sit('MC')])
    expect(art(r)).toMatchObject({ incert: true, decontat: 0 })
    expect(r.liste.de_facturat_incert).toEqual([art(r).cheie])
    expect(r.liste.de_facturat).toEqual([r.articole.find(a => a.cod === 'QB02X1').cheie])
    expect(r.totaluri.proiect).toMatchObject({ valoare_nefacturata: 4, valoare_nefacturata_incert: 50 }) // 4 × 1; 5 × 10
  })
  it('aceeași linie dintr-o lună de după data aleasă nu face articolul incert', () => {
    expect(art(cmp(of('M'), jr('M', 10, 5), [sit('MC')], '2026-03-10')).incert).toBe(false)
  })
  it('deviz de ofertă nereconciliat → nimic cert de facturat', () => {
    const o = of('M', 10, { strica: { totalGeneral: 100 } })
    expect(o.complet).toBe(false)
    const r = cmp(o, jr('M', 10, 5), [])
    expect(r.liste.de_facturat).toEqual([])
    expect(r.totaluri.proiect).toMatchObject({ valoare_nefacturata: 0, valoare_nefacturata_incert: 54 }) // 50 + 4
  })
  it('situație citită incomplet → articolele devizelor ei sunt incerte', () => {
    expect(cmp(of('M'), jr('M', 10, 5), [sit('M', { complet: false })]).liste.de_facturat).toEqual([])
  })
  it('cod repetat în deviz, nr care nu decide → ambele articole posibile sunt incerte', () => {
    const r = comparaLaData({ oferte: OFERTE, legare: LEGARE, data: '2026-03-31', situatii: [{ eticheta: 'S', complet: true, devize: [{ deviz_cod: 'ZZ0301', luna: 3, an: 2026, linii: [lin('ZZ0301', '099', 'QB02X1', 'HM.', 1)] }] }] })
    expect(r.articole.filter(a => a.deviz_cod === 'ZZ0301' && a.cod === 'QB02X1').map(a => a.incert)).toEqual([true, true])
  })
  it('0,01 MC pe „100 MC” = 0,0001 × 10.000 lei = 1 leu, apare și în listă, și în total', () => {
    const r = cmp(of('100 MC.', 10000), jr('MC', 1000, 0.01), [])
    expect(r.liste.de_facturat).toContain(art(r).cheie)
    expect(art(r).valoare_nefacturata).toBe(1)
  })
  it('renunțare parțială: 1 × 100 MC cu NR 99,99 MC → rămâne 0,01 MC de facturat (1 leu), nu „renunțat”', () => {
    const o = ofertaDinRanduri(randuriOferta({ articole: [['001', 'QA01X1', 'SAPATURA', 1, '100 MC.', [10000, 0, 0, 0]]] }), { fisier: 'ZZ0301.xls' })
    const r = comparaLaData({ oferte: [o], legare: legaJurnalOferta(jr('MC', 100, 0.01), [o]), data: '2026-03-31', modificari: [{ obiect_cod: '0003', deviz_cod: 'ZZ0301', cod: 'QA01X1', nr: '001', cantitate: -99.99, tip: 'NR', um: 'MC' }] })
    expect(art(r)).toMatchObject({ renuntat_lucrat: false, valoare_nefacturata: 1 })
  })
  it('0,001 MP pe „HA” (0,0000001) nu dispare la rotunjire', () => {
    if (factorUm('MP', 'HA') == null) throw new Error('UM de test fără factor')
    const r = cmp(of('HA', 100000), jr('MP', 100000, 0.001), [])
    expect(art(r).valoare_nefacturata).toBe(0.01)
    expect(r.liste.de_facturat).toContain(CH)
  })
  it('rotunjirea situației (3 zecimale × 100 MC) nu devine rest de facturat', () => {
    const s = sit('100 MC.'); s.devize[0].linii[0].cantitate = 0.123
    const r = cmp(of('100 MC.'), jr('MC', 1000, 12.34), [s])
    expect(art(r)).toMatchObject({ cheie: CH, lucrat: 0.1234, decontat: 0.123 })
    expect(r.liste.de_facturat).not.toContain(CH) // 0,1234 − 0,123 = 0,0004 < 0,0005
  })
})

describe('ajutoare', () => {
  it('tipLucrare (denumiri și repere vădit fictive)', () => {
    expect(tipLucrare('4.1.1/2 Subtraversare apa TAZ9 Pârâul Fictiv')).toBe('Subtraversare apa')
    expect(tipLucrare('4.1.3/4 Subtraversare drum TDZ9 DZ999 la Km 0+000')).toBe('Subtraversare drum')
    expect(tipLucrare('4.1.1/9 Probe de presiune tr.99')).toBe('Probe de presiune')
    expect(tipLucrare('4.1.1/12 Realizare terase tr. 99')).toBe('Realizare terase')
    expect(tipLucrare('4 2.12 /5 Montaj utilaje tehnologice')).toBe('Montaj utilaje tehnologice')
    expect(tipLucrare(' ZZ0203 4.1.2/1 Firul conductei')).toBe('Firul conductei')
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
