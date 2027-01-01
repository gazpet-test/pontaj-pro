// Teste pentru logica ecranelor „Jurnal de șantier” / „Oferta Doclib” / comparația (jurnalEcranLogica.js) — date SINTETICE; așteptările
// sunt numărate de mână în comentarii (L25), nu luate din codul testat. Paritatea cu serverul (diferențe, potrivire) e verificată separat,
// pe PGlite, de supabase/tests/pglite/20270402a_executie_jurnal_santier_local.mjs.
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import {
  codPotrivire, cheiJurnal, zileJurnal, articolePentruServer, diferenteTrecut, potrivireCod, potrivireSlaba, previzualizareJurnal, lipsaAcceptari,
  payloadJurnal, previzualizareOferta, amprentaLot, payloadOfertaObiect, sursePentruComparatie, modificariDinBaza, totaluriCuIndirecte, rezultatTrimitere,
  citesteIntentie, scrieIntentie, stergeIntentie, cheieRegistruJurnal, mesajRefuzJurnal, MAX_LINII_OBIECT, reconciliereDeviz,
  citesteIntentiiOferta, scrieIntentieOferta, stergeIntentieOferta, cheieRegistruOferta, stareObiecteOferta,
} from './jurnalEcranLogica.js'
import { clasificaEroare, sha256Hex } from './incarcareLogica.js'
import { comparaLaData, legaJurnalOferta } from './jurnalOferta.js'
import { randArticol } from './comparatieExport.js'

const art = (rand, cod, zile, extra = {}) => ({ rand, grup: 1, obiect_text: 'TRONSON 1', obiect_nr: 1, stadiu_text: '4.1.1/1 Sapaturi', deviz_cod: 'D01', capitol: '4.1.1/1',
  pozitie: rand, cod, faza: null, denumire: 'Articol ' + cod, um: 'MC', cantitate_oferta: 100, nr_renuntare: null, ncs: null, revizuit: null, realizat_excel: null,
  context_incert: false, incert: [], necitite: {}, zile, ...extra })

describe('codPotrivire / cheiJurnal / zileJurnal', () => {
  it('codul: majuscule, fără spații și fără „%” (ca fn_executie_jurnal_cod)', () => {
    expect(codPotrivire(' tsa 01%a1\t')).toBe('TSA01A1')
    expect(codPotrivire(null)).toBe('')
  })
  it('cheia rândului: obiect | deviz | cod[faza] | a câta apariție', () => {
    const k = cheiJurnal([art(1, 'GC01', []), art(2, 'gc01', []), art(3, 'GC01', [], { faza: 2 }), art(4, 'X1', [], { obiect_nr: null, obiect_text: ' tronson  2 ', deviz_cod: null })])
    expect(k).toEqual(['1|D01|GC01|1', '1|D01|GC01|2', '1|D01|GC01[2]|1', 'TRONSON 2|4.1.1/1|X1|1'])
  })
  it('zilele: prima / ultima și numărul celulelor', () => {
    expect(zileJurnal([art(1, 'A', [['2026-10-03', 1], ['2026-10-01', 2]]), art(2, 'B', [['2026-10-09', 3]])])).toEqual({ prima_zi: '2026-10-01', ultima_zi: '2026-10-09', celule: 3 })
    expect(zileJurnal([])).toEqual({ prima_zi: null, ultima_zi: null, celule: 0 })
  })
})

describe('articolePentruServer', () => {
  it('numerele la 6 zecimale; celula care devine 0 nu se trimite, dar e listată; sursa păstrată', () => {
    const { articole, rotunjite } = articolePentruServer({ articole: [art(5, 'A', [['2026-10-01', 1.23456789, 'T30'], ['2026-10-02', 0.0000001, 'U30'], ['2026-10-03', -2]])] })
    expect(articole[0].zile).toEqual([['2026-10-01', 1.234568, 'T30'], ['2026-10-03', -2]])
    expect(rotunjite).toEqual([{ rand: 5, zi: '2026-10-02', valoare: 0.0000001, sursa: 'U30' }])
    expect(articole[0].cheie_jurnal).toBe('1|D01|A|1')
    expect(Object.keys(articole[0]).sort()).toEqual(['capitol', 'cantitate_oferta', 'cheie_jurnal', 'cod', 'context_incert', 'denumire', 'deviz_cod', 'faza', 'grup', 'incert',
      'ncs', 'necitite', 'nr_renuntare', 'obiect_nr', 'obiect_text', 'pozitie', 'rand', 'realizat_excel', 'revizuit', 'stadiu_text', 'um', 'zile'].sort())
  })
})

describe('diferenteTrecut — pragul 0,0005, doar zilele ≤ ultima zi activă, lipsă = 0', () => {
  const V = [{ cheie_jurnal: 'k1', zile: [['2026-10-01', 10], ['2026-10-02', 5], ['2026-10-20', 1]] }, { cheie_jurnal: 'k2', zile: [['2026-10-03', 1]] }]
  it('schimbare, ștergere, adăugare în trecut; zilele de după ultima zi activă nu contează', () => {
    const N = [{ cheie_jurnal: 'k1', zile: [['2026-10-01', 10.0005], ['2026-10-20', 7]] }, { cheie_jurnal: 'k3', zile: [['2026-10-04', 2], ['2026-10-11', 9]] }, { cheie_jurnal: 'k2', zile: [['2026-10-03', 1.000501]] }]
    // k1 01.10: |0,0005| nu e > 0,0005 → nu; k1 02.10: 5 → lipsă; k2 03.10: 0,000501 > 0,0005 → da; k3 04.10: nou în trecut; k1 20.10 și k3 11.10 după 10.10 → nu
    expect(diferenteTrecut(V, N, '2026-10-10')).toEqual([
      { cheie_jurnal: 'k1', zi: '2026-10-02', vechi: 5, nou: null },
      { cheie_jurnal: 'k2', zi: '2026-10-03', vechi: 1, nou: 1.000501 },
      { cheie_jurnal: 'k3', zi: '2026-10-04', vechi: null, nou: 2 },
    ])
  })
  it('fără versiune activă = nicio diferență', () => { expect(diferenteTrecut(V, [], null)).toEqual([]) })
})

describe('potrivireCod', () => {
  it('partea codurilor jurnalului găsite în ofertă, la 4 zecimale; null = necunoscut (slab)', () => {
    // 2 din 3 coduri nevide (al patrulea e gol) → 0,6667
    expect(potrivireCod([{ cod: 'TSA 01A1' }, { cod: 'gc01' }, { cod: 'XYZ' }, { cod: '' }], [{ cod: 'TSA01A1' }, { cod: 'GC01' }])).toBe(0.6667)
    expect(potrivireCod([{ cod: 'A' }], [])).toBe(null)
    expect(potrivireSlaba(null)).toBe(true)
    expect(potrivireSlaba(0.5999)).toBe(true)
    expect(potrivireSlaba(0.6)).toBe(false)
  })
})

describe('previzualizareJurnal / lipsaAcceptari / payloadJurnal', () => {
  const J = { versiune: 'jurnal-santier-1', antet: { data_raportului: '2026-10-15' }, complet: true, probleme: [], avertismente: [],
    articole: [art(1, 'GC01', [['2026-10-03', 90], ['2026-10-12', 4]]), art(2, 'XX9', [['2026-10-05', 1]])] }
  const activ = { id: 7, amprenta: 'b'.repeat(64), ultima_zi: '2026-10-10', data_raport: '2026-10-20' }
  const articoleActive = [{ cheie_jurnal: '1|D01|GC01|1', zile: [['2026-10-03', 100]] }]
  it('mai vechi (data raportului mai mică), diferențele din trecut, potrivirea slabă, ce cere serverul', () => {
    const p = previzualizareJurnal({ jurnal: J, fisier: 'j.xlsx', amprenta: 'a'.repeat(64), activ, articoleActive, liniiOferta: [{ cod: 'GC01' }] })
    expect([p.prima_zi, p.ultima_zi, p.celule, p.articole, p.data_raport]).toEqual(['2026-10-03', '2026-10-12', 3, 2, '2026-10-15'])
    expect(p.mai_veche).toBe(true)                  // 15.10 < 20.10
    // GC01 03.10: 100 → 90; XX9 05.10 nou (≤ 10.10) → 2 diferențe
    expect(p.diferente.map(d => [d.cheie_jurnal, d.zi])).toEqual([['1|D01|GC01|1', '2026-10-03'], ['1|D01|XX9|1', '2026-10-05']])
    expect(p.potrivire).toBe(0.5)                   // 1 din 2
    expect(p.cere).toEqual({ mai_veche: true, diferente: 2, probleme: false, potrivire: true })
    expect(lipsaAcceptari(p, {})).toHaveLength(3)
    expect(lipsaAcceptari(p, { mai_veche: true, diferente: true, potrivire_motiv: '  ' })).toHaveLength(1)
    expect(lipsaAcceptari(p, { mai_veche: true, diferente: true, potrivire_motiv: 'jurnal comasat' })).toEqual([])
    const d = payloadJurnal(p, { mai_veche: true, diferente: true, potrivire_motiv: ' jurnal comasat ' }, J)
    expect(d.acceptari).toEqual({ mai_veche: true, diferente: 2, potrivire_motiv: 'jurnal comasat' })
    expect(Object.keys(d).sort()).toEqual(['acceptari', 'amprenta', 'articole', 'complet', 'data_raport', 'fisier_nume', 'prima_zi', 'probleme', 'ultima_zi', 'versiune_cititor'])
  })
  it('același fișier ca versiunea activă = blocat; fără versiune activă nimic nu e „mai vechi”', () => {
    expect(previzualizareJurnal({ jurnal: J, fisier: 'j', amprenta: activ.amprenta, activ, articoleActive }).blocaje).toContain('acest fișier este deja versiunea activă a jurnalului')
    const p = previzualizareJurnal({ jurnal: J, fisier: 'j', amprenta: 'c'.repeat(64), activ: null, liniiOferta: [{ cod: 'GC01' }, { cod: 'XX9' }] })
    expect(p.cere).toEqual({ mai_veche: false, diferente: 0, probleme: false, potrivire: false })
    expect(payloadJurnal(p, {}, J).acceptari).toEqual({})
  })
  it('jurnal citit cu probleme cere acceptul; fără articole = blocaj', () => {
    const p = previzualizareJurnal({ jurnal: { ...J, complet: false, probleme: [{ motiv: 'x' }] }, fisier: 'j', amprenta: 'c'.repeat(64), liniiOferta: [{ cod: 'GC01' }, { cod: 'XX9' }] })
    expect(p.cere.probleme).toBe(true)
    expect(payloadJurnal(p, { probleme: true }, J).acceptari).toEqual({ probleme: true })
    expect(previzualizareJurnal({ jurnal: { ...J, articole: [] }, fisier: 'j', amprenta: 'c'.repeat(64) }).blocaje).toContain('jurnalul nu are niciun articol citit')
  })
})

// ── oferta ──
// devizul sintetic se leagă financiar: directe = articole + 10 (un rând „alte”), general = directe + 50 + 49
const of = (obiect, deviz, articole, extra = {}) => {
  const suma = articole.reduce((s, [, , q, pu]) => s + q * pu, 0)
  return {
    obiect_cod: obiect, obiect_nume: 'TRONSON ' + obiect, deviz_cod: deviz, deviz_nume: `4.1.1/1 Lucrari ${deviz}`, capitol: '4.1.1/1',
    articole: articole.map(([nr, cod, q, pu]) => ({ nr, cod, faza: null, denumire: 'Art ' + cod, um: 'MC', cantitate: q, pret_unitar: pu, valoare: q * pu, tip_rand: 'articol', cheie: null })),
    control: { total_general: suma + 10 + 99, total_directe: { total: suma + 10 }, alte: [{ valoare: 10 }], indirecte: { valoare: 50 }, profit: { valoare: 49 } }, probleme: [], complet: true, ...extra,
  }
}
describe('previzualizareOferta', () => {
  const F = [
    { nume: 'a.xls', amprenta: '1'.repeat(64), oferta: of('0001', 'D01', [['001', 'A1', 10, 5], ['002', 'A2', 2, 50]]) },
    { nume: 'b.xls', amprenta: '2'.repeat(64), oferta: of('0001', 'D02', [['001', 'B1', 1, 100]], { complet: false, probleme: [{ motiv: 'suma ≠ total' }] }) },
    { nume: 'b_copie.xls', amprenta: '2'.repeat(64), oferta: of('0001', 'D02', [['001', 'B1', 1, 100]]) },
    { nume: 'c.xls', amprenta: '3'.repeat(64), oferta: of('0002', 'D01', [['001', 'C1', 3, 10]]) },
    { nume: 'stricat.xls', eroare: 'format necunoscut' },
  ]
  it('totaluri, dubluri (același conținut = o dată), necitite, nereconciliate, pe obiect', () => {
    const p = previzualizareOferta(F, { ofertaExistenta: [{ obiect_cod: '0002', confirmat: true }], devizeExistente: [{ obiect_cod: '0002' }] })
    expect(p.devize).toBe(3)                         // a, b, c (copia lui b sărită)
    expect(p.total_general).toBe(607)                // 259 + 209 + 139
    expect(p.total_directe).toBe(310)                // 160 + 110 + 40
    expect(p.total_articole).toBe(280)               // 50 + 100 + 100 + 30
    expect(p.erori).toEqual([{ fisier: 'stricat.xls', motiv: 'format necunoscut' }])
    expect(p.dubluri.map(d => [d.fisier, !!d.blocheaza])).toEqual([['b_copie.xls', false]])
    expect(p.nereconciliate.map(n => n.deviz_cod)).toEqual(['D02'])
    expect(p.incomplet).toBe(true)
    expect(p.obiecte.map(o => [o.obiect_k, o.devize.length, o.linii, o.incomplet, o.cere_inlocuire, o.lot_activ])).toEqual([['0001', 2, 3, true, false, false], ['0002', 1, 1, false, true, true]])
    expect(p.blocaje).toEqual(['1 fișiere nu au putut fi citite — scoateți-le din selecție sau corectați-le'])
    const d = p.obiecte[0].devize[0].rpc
    expect(d).toEqual({ obiect_cod: '0001', deviz_cod: 'D01', deviz_nume: '4.1.1/1 Lucrari D01', fisier_nume: 'a.xls', fisier_amprenta: '1'.repeat(64), articole: 2,
      valoare_articole: 150, total_directe: 160, alte_directe: 10, alte_randuri: 1, indirecte: 50, profit: 49, total_general: 259, complet: true, probleme: 0 })
    expect(p.obiecte[0].devize.map(d => [d.deviz_cod, d.reconciliat])).toEqual([['D01', true], ['D02', false]])
  })
  // pct. 4: egalitățile financiare (aceeași regulă ca fn_executie_jurnal_deviz_reconciliat; paritatea pe 14 cazuri o verifică proba PGlite)
  it('reconciliereDeviz: directe = articole + alte (toleranță pe rânduri, max 1 leu); general = directe + indirecte + profit (± 0,03)', () => {
    const B = { complet: true, probleme: 0, articole: 3, valoare_articole: 600, total_directe: 610, alte_directe: 10, alte_randuri: 1, indirecte: 20, profit: 30, total_general: 660 }
    expect(reconciliereDeviz(B)).toEqual({ reconciliat: true, motive: [] })
    expect(reconciliereDeviz({ ...B, total_general: 1000000 }).reconciliat).toBe(false)          // totalul general citit greșit (în vechea regulă: factor 1.666,67)
    expect(reconciliereDeviz({ ...B, total_general: 660.03 }).reconciliat).toBe(true)
    expect(reconciliereDeviz({ ...B, total_general: 660.04 }).reconciliat).toBe(false)
    expect(reconciliereDeviz({ ...B, total_directe: 610.05, total_general: 660.05 }).reconciliat).toBe(true) // toleranța 0,01 × (3 articole + 1 rând + 1) = 0,05
    expect(reconciliereDeviz({ ...B, total_directe: 610.06, total_general: 660.06 }).reconciliat).toBe(false)
    expect(reconciliereDeviz({ ...B, alte_directe: null }).reconciliat).toBe(false)                 // un rând „alte” fără valoare
    expect(reconciliereDeviz({ ...B, alte_randuri: 0 }).reconciliat).toBe(false)                    // alte directe fără rânduri
    expect(reconciliereDeviz({ ...B, indirecte: null }).motive.join()).toMatch(/indirecte/)
    expect(reconciliereDeviz({ ...B, complet: false }).reconciliat).toBe(false)
  })
  it('același deviz în două fișiere diferite = blocaj; articol fără cantitate = blocaj', () => {
    const p = previzualizareOferta([F[0], { nume: 'a2.xls', amprenta: '9'.repeat(64), oferta: of('0001', 'D01', [['001', 'A1', 1, 1]]) }])
    expect(p.blocaje).toContain('același deviz apare în două fișiere — păstrați unul singur')
    const q = previzualizareOferta([{ nume: 'x.xls', amprenta: '4'.repeat(64), oferta: { ...of('0003', 'D01', [['001', 'X', 1, 1]]), articole: [{ nr: '001', cod: 'X', um: 'MC', cantitate: null, valoare: 5, pret_unitar: 1, tip_rand: 'articol' }] } }])
    expect(q.blocaje.some(b => /fără cantitate/.test(b))).toBe(true)
  })
  it(`peste ${MAX_LINII_OBIECT} de linii pe obiect = blocaj (limita RPC-ului bazei)`, () => {
    const mult = Array.from({ length: MAX_LINII_OBIECT + 1 }, (_, i) => [String(i + 1).padStart(4, '0'), 'C' + i, 1, 1])
    const p = previzualizareOferta([{ nume: 'm.xls', amprenta: '5'.repeat(64), oferta: of('0004', 'D01', mult) }])
    expect(p.blocaje.some(b => /cel mult 5000/.test(b))).toBe(true)
  })
  it('amprenta lotului = sha256 al amprentelor sortate, unite cu „\\n” (calculată independent cu node:crypto)', async () => {
    const a = ['f'.repeat(64), '0'.repeat(64)]
    const asteptat = createHash('sha256').update(`${'0'.repeat(64)}\n${'f'.repeat(64)}`).digest('hex')
    expect(await amprentaLot(a, sha256Hex)).toBe(asteptat)
  })
  it('cererea pe obiect: motivul doar la obiectul incomplet; „înlocuiește” boolean', () => {
    const p = previzualizareOferta(F.slice(0, 2))
    const c = payloadOfertaObiect(p.obiecte[0], { amprenta: 'x', inlocuieste: 'da', motiv: '  rotunjire  ' })
    expect([c.p_amprenta, c.p_inlocuieste, c.p_motiv, c.p_linii.length, c.p_devize.length]).toEqual(['x', false, 'rotunjire', 3, 2])
    const p2 = previzualizareOferta([F[3]])
    expect(payloadOfertaObiect(p2.obiecte[0], { amprenta: 'y', inlocuieste: true, motiv: 'm' }).p_motiv).toBe(null)
  })
})

describe('sursele comparației', () => {
  // modificările vin de la server SEPARAT pe surse (fn_executie_jurnal_modificari): NR / NCS / AA pe cheie, în UM-ul bazei
  const S = {
    oferta: [
      { obiect_cod: '0001', obiect_nume: 'T1', deviz_cod: 'D01', deviz_nume: '4.1.1/1 Sapaturi', nr: '001', cod: 'A1', denumire: 'a', um: 'MC', cantitate: 10, pret_unitar: 5, valoare: 50, tip_rand: 'articol', cheie: '0001|D01|A1', confirmat: true },
      { obiect_cod: '0001', obiect_nume: 'T1', deviz_cod: 'D02', deviz_nume: '4.1.2/1 Montaj', nr: '001', cod: 'B1', denumire: 'b', um: 'HM', cantitate: 2, pret_unitar: 100, valoare: 200, tip_rand: 'articol', cheie: '0001|D02|B1', confirmat: true },
    ],
    devize: [{ obiect_cod: '0001', deviz_cod: 'D01', fisier_nume: 'D01.xls', suma_articole: 50, total_general: 60, factor: 1.2, complet: true, probleme: 0, reconciliat: true, alte_randuri: 0 }],
    modificari: [
      { cheie: '0001|D01|A1', um: 'MC', nr: -2, ncs: 0, aa: 0, separat: true, motiv: null, nou: false, articol: null },
      { cheie: '0001|D02|B1', um: 'M', nr: 0, ncs: 0, aa: 50, separat: true, motiv: null, nou: false, articol: null },
      { cheie: '0001|D09|N1', um: 'BUC', nr: 0, ncs: 0, aa: 3, separat: true, motiv: null, nou: true,
        articol: { obiect_cod: '0001', obiect_nume: 'T1', deviz_cod: 'D09', deviz_nume: '4.1.9/1 Diverse', nr: '001', cod: 'N1', denumire: 'n', um: 'BUC', pret_unitar: 10, tip_rand: 'articol' } },
    ],
    situatii: [{ nr_situatie: '1', luna: 10, an: 2026, linii: [{ obiect_cod: '0001', deviz_cod: 'D01', nr: '009', cod: 'ALT', um: 'MC', cantitate: 4, cheie: '0001|D01|A1', tip_rand: 'articol' }] }],
    jurnal: { id: 3, fisier_nume: 'j.xlsx', complet: true, probleme: 0, prima_zi: '2026-10-01', ultima_zi: '2026-10-09', articole: [
      { ...art(1, 'A1', [['2026-10-01', 3], ['2026-10-09', 2]]), zile: [['2026-10-01', 3], ['2026-10-09', 2]] }] },
  }
  it('factorul doar pentru devizele din Doclib RECONCILIATE pe server; devizul fără totaluri = factor necunoscut; articolul nou în devizul lui', () => {
    const s = sursePentruComparatie(S)
    expect(s.oferte.map(o => [o.deviz_cod, o.factor, o.sursa_totaluri, o.complet])).toEqual([['D01', 1.2, 'doclib', true], ['D02', null, 'fara', true], ['D09', null, 'fara', true]])
    expect(s.oferte[2].articole).toEqual([{ cheie: '0001|D09|N1', obiect_cod: '0001', obiect_nume: 'T1', deviz_cod: 'D09', deviz_nume: '4.1.9/1 Diverse', nr: '001', cod: 'N1',
      denumire: 'n', um: 'BUC', cantitate: 0, pret_unitar: 10, valoare: 0, tip_rand: 'articol', nou: true }])
    expect(s.jurnal.grupuri).toHaveLength(1)
    expect(s.situatii[0].devize[0].linii[0].cheie).toBe('0001|D01|A1')
    // pct. 4: devizul pe care serverul nu l-a reconciliat (total general care nu se leagă) = fără factor și necitit complet, chiar dacă are totaluri
    const n = sursePentruComparatie({ ...S, devize: [{ ...S.devize[0], total_general: 1000000, factor: 20000, reconciliat: false }] })
    expect([n.oferte[0].factor, n.oferte[0].complet]).toEqual([null, false])
  })
  it('modificările: NR / NCS / AA pe SURSE (nu diferența netă); cheia neseparată = cantitate necunoscută, cu motivul serverului', () => {
    expect(modificariDinBaza(S.modificari)).toEqual([
      { cheie: '0001|D01|A1', cantitate: -2, tip: 'NR', um: 'MC', fara_oferta: false },
      { cheie: '0001|D02|B1', cantitate: 50, tip: 'AA', um: 'M', fara_oferta: false },
      { cheie: '0001|D09|N1', cantitate: 3, tip: 'AA', um: 'BUC', fara_oferta: true },
    ])
    // oferta 10, NR −15, AA +5: net 0 — dar sunt DOUĂ modificări (diferența netă ar fi pierdut renunțarea)
    expect(modificariDinBaza([{ cheie: 'k', um: 'MC', nr: -15, ncs: 0, aa: 5, separat: true, motiv: null, nou: false }]).map(m => [m.tip, m.cantitate])).toEqual([['NR', -15], ['AA', 5]])
    for (const motiv of ['um_incert', 'lista_completa', 'cantitate_lipsa', 'sume_diferite', 'lipsa_din_baza']) {
      const [m] = modificariDinBaza([{ cheie: 'k', um: 'MC', nr: 0, ncs: 0, aa: 0, separat: false, motiv, nou: false }])
      expect(m.cantitate).toBe(null)
      expect(m.motiv).not.toBe(motiv)          // textul pentru om, nu codul
      expect(m.motiv.length).toBeGreaterThan(20)
    }
  })
  it('comparația: oferta 10, NR −15, AA +5 = renunțat (revizuit 0), nu „nemodificat”; cheia neseparată = revizuit necunoscut, spus', () => {
    const O = [{ obiect_cod: '0001', obiect_nume: 'T1', deviz_cod: 'D01', deviz_nume: '4.1.1/1 Sapaturi', nr: '001', cod: 'A1', denumire: 'a', um: 'MC', cantitate: 10, pret_unitar: 5, valoare: 50, tip_rand: 'articol', cheie: '0001|D01|A1', confirmat: true }]
    const jr = { ...S.jurnal, articole: [{ ...art(1, 'A1', [['2026-10-01', 4]]), zile: [['2026-10-01', 4]] }] }
    const s = sursePentruComparatie({ oferta: O, devize: [], situatii: [], jurnal: jr,
      modificari: [{ cheie: '0001|D01|A1', um: 'MC', nr: -15, ncs: 0, aa: 5, separat: true, motiv: null, nou: false, articol: null }] })
    const rez = comparaLaData({ oferte: s.oferte, legare: legaJurnalOferta(s.jurnal, s.oferte), situatii: [], modificari: s.modificari, data: '2026-10-31' })
    const a = rez.articole[0]
    expect([a.revizuit, a.nr_cant, a.aa_cant, a.renuntat_lucrat]).toEqual([0, -15, 5, true])     // lucrat 4 peste o renunțare totală
    expect(rez.liste.renuntat_lucrat).toEqual(['0001|D01|A1'])
    const sn = sursePentruComparatie({ oferta: O, devize: [], situatii: [], jurnal: jr,
      modificari: [{ cheie: '0001|D01|A1', um: 'MC', nr: 0, ncs: 0, aa: 0, separat: false, motiv: 'lista_completa', nou: false, articol: null }] })
    const rn = comparaLaData({ oferte: sn.oferte, legare: legaJurnalOferta(sn.jurnal, sn.oferte), situatii: [], modificari: sn.modificari, data: '2026-10-31' })
    expect(rn.articole[0].revizuit).toBe(null)
    expect(rn.articole[0].incert).toBe(true)
    expect(rn.articole[0].revizuit_incert.join()).toMatch(/nu se poate separa pe surse: .*listă completă/)
    expect(rn.liste.modificari_nelegate).toHaveLength(1)
  })
  it('comparația: linia de situație cu cheia articolului se leagă pe cheie (codul ei diferă); cu indirecte doar unde factorul e cunoscut', () => {
    const s = sursePentruComparatie(S)
    const rez = comparaLaData({ oferte: s.oferte, legare: legaJurnalOferta(s.jurnal, s.oferte), situatii: s.situatii, modificari: s.modificari, data: '2026-10-31' })
    const a1 = rez.articole.find(a => a.cheie === '0001|D01|A1')
    // revizuit 10 − 2 = 8; lucrat 3 + 2 = 5; decontat 4 (legat pe cheie, deși codul liniei e ALT); de facturat min(5, 8) − 4 = 1 → 5 lei
    expect([a1.revizuit, a1.lucrat, a1.decontat, a1.nefacturat, a1.valoare_nefacturata]).toEqual([8, 5, 4, 1, 5])
    // B1: 2 HM + AA 50 M (= 0,5 HM) = 2,5 HM; N1 (articol nou din AA): 0 + 3 = 3 BUC
    expect(rez.articole.find(a => a.cheie === '0001|D02|B1').revizuit).toBe(2.5)
    expect(rez.articole.find(a => a.cheie === '0001|D09|N1').revizuit).toBe(3)
    expect(rez.liste.decontat_nelegat).toEqual([])
    const cu = totaluriCuIndirecte(rez, s.oferte)
    expect(cu.devize_fara_factor).toEqual(['D02', 'D09'])
    expect(cu.pe_tronson.get('0001').cunoscut).toBe(false)   // D02 fără factor în același tronson → necunoscut, nu sumă parțială
  })
  // pct. 1: cheia explicită a liniei de situație, absentă din oferta curentă = linie NELEGATĂ; nu trece pe alt articol cu același cod
  it('linia de situație cu o cheie care nu mai există în ofertă rămâne nelegată; articolul cu același cod devine incert (decontat necunoscut)', () => {
    const s = sursePentruComparatie({ ...S, situatii: [{ nr_situatie: '1', luna: 10, an: 2026,
      linii: [{ obiect_cod: '0001', deviz_cod: 'D01', nr: '001', cod: 'A1', um: 'MC', cantitate: 4, cheie: '0001|D01|A1|VECHE', tip_rand: 'articol' }] }] })
    const rez = comparaLaData({ oferte: s.oferte, legare: legaJurnalOferta(s.jurnal, s.oferte), situatii: s.situatii, modificari: s.modificari, data: '2026-10-31' })
    const a1 = rez.articole.find(a => a.cheie === '0001|D01|A1')
    expect(a1.decontat).toBe(0)                               // nu 4: linia nu s-a mutat pe A1 după cod
    expect(a1.incert).toBe(true)
    expect(a1.decontat_incert.join()).toMatch(/nu mai există în oferta curentă/)
    expect(rez.liste.de_facturat).not.toContain('0001|D01|A1') // nimic „de facturat” cert pe un articol cu decontat necunoscut
    expect(rez.liste.decontat_nelegat.map(l => [l.cod, l.cantitate])).toEqual([['A1', 4]])
  })
  // r3 #1570 (pct. 1): articol NOU din NCS, scris în act ca 2 × „100 MC” la 5.000 lei = 10.000 lei. Serverul îl dă în UM-ul normalizat:
  // NCS 200 MC și prețul 5.000 / 100 = 50 lei / MC (fn_executie_jurnal_modificari). Lucrat în jurnal în MC (100 + 50), decontat în situație
  // în „100 MC” (1 × 100 MC). Așteptările, numărate de mână: revizuit 200 MC × 50 = 10.000 lei (= valoarea actului, nu 1.000.000);
  // lucrat 150 MC (în limita revizuitului) = 7.500; decontat 100 MC = 5.000; de facturat 150 − 100 = 50 MC = 2.500 lei.
  it('articol nou din NCS în „100 MC”: prețul în același UM cu cantitățile → revizuit = valoarea actului; lucrat în MC, decontat în 100 MC', () => {
    const O = [{ obiect_cod: '0001', obiect_nume: 'T1', deviz_cod: 'D01', deviz_nume: '4.1.1/1 Sapaturi', nr: '001', cod: 'A1', denumire: 'a', um: 'MC', cantitate: 10, pret_unitar: 5, valoare: 50, tip_rand: 'articol', cheie: '0001|D01|A1', confirmat: true }]
    const nou = { cheie: '0001|D01|N2', um: 'MC', nr: 0, ncs: 200, aa: 0, separat: true, motiv: null, nou: true,
      articol: { obiect_cod: '0001', obiect_nume: 'T1', deviz_cod: 'D01', deviz_nume: '4.1.1/1 Sapaturi', nr: '002', cod: 'N2', denumire: 'sapatura noua', um: 'MC', pret_unitar: 50, tip_rand: 'articol' } }
    const jr = { ...S.jurnal, articole: [
      { ...art(1, 'A1', [['2026-10-01', 4]]), zile: [['2026-10-01', 4]] },
      { ...art(2, 'N2', [['2026-10-05', 100], ['2026-10-20', 50]], { cantitate_oferta: 0 }), zile: [['2026-10-05', 100], ['2026-10-20', 50]] }] }
    const sit = [{ nr_situatie: '1', luna: 10, an: 2026, linii: [{ obiect_cod: '0001', deviz_cod: 'D01', nr: '002', cod: 'N2', um: '100 MC', cantitate: 1, cheie: '0001|D01|N2', tip_rand: 'articol' }] }]
    const s = sursePentruComparatie({ oferta: O, devize: [], situatii: sit, jurnal: jr, modificari: [nou] })
    const rez = comparaLaData({ oferte: s.oferte, legare: legaJurnalOferta(s.jurnal, s.oferte), situatii: s.situatii, modificari: s.modificari, data: '2026-10-31' })
    const a = rez.articole.find(x => x.cheie === '0001|D01|N2')
    expect([a.um, a.pret_unitar, a.cantitate_oferta, a.revizuit, a.lucrat, a.decontat, a.nefacturat]).toEqual(['MC', 50, 0, 200, 150, 100, 50])
    expect([a.valoare_nefacturata, a.incert]).toEqual([2500, false])
    // A1: revizuit 10 × 5 = 50, lucrat 4 × 5 = 20, decontat 0 → totalurile proiectului = N2 + A1
    expect([rez.totaluri.proiect.valoare_revizuita, rez.totaluri.proiect.valoare_lucrata_in_limita, rez.totaluri.proiect.valoare_decontata]).toEqual([10050, 7520, 5000])
    // exportul .xlsx: rândul articolului are UM-ul și prețul în aceeași unitate cu cantitățile
    const rand = randArticol(a)
    expect(rand.slice(6, 8)).toEqual(['MC', 50])
    // un server vechi care ar trimite prețul în UM-ul brut („100 MC”) → preț necunoscut, nu × 100
    const vechi = sursePentruComparatie({ oferta: O, devize: [], situatii: [], jurnal: null,
      modificari: [{ ...nou, articol: { ...nou.articol, um: '100 MC', pret_unitar: 5000 } }] })
    expect(vechi.oferte[0].articole.find(x => x.cheie === '0001|D01|N2').pret_unitar).toBe(null)
  })
  // pct. 6: aceeași cheie de grupare pe tipul lucrării pentru totalurile directe și pentru cele cu indirecte
  it('tipul lucrării scris diferit („Sapaturi” / „SAPATURI ”) = un singur grup, găsit în totalurile cu indirecte', () => {
    const O = [
      { obiect_cod: '0001', obiect_nume: 'T1', deviz_cod: 'D01', deviz_nume: '4.1.1/1 Sapaturi', nr: '001', cod: 'A1', denumire: 'a', um: 'MC', cantitate: 10, pret_unitar: 5, valoare: 50, tip_rand: 'articol', cheie: '0001|D01|A1', confirmat: true },
      { obiect_cod: '0002', obiect_nume: 'T2', deviz_cod: 'D11', deviz_nume: '4.2.1/1 SAPATURI ', nr: '001', cod: 'A1', denumire: 'a', um: 'MC', cantitate: 10, pret_unitar: 5, valoare: 50, tip_rand: 'articol', cheie: '0002|D11|A1', confirmat: true },
    ]
    const dv = (o, d) => ({ obiect_cod: o, deviz_cod: d, fisier_nume: d + '.xls', suma_articole: 50, total_general: 60, factor: 1.2, complet: true, probleme: 0, reconciliat: true, alte_randuri: 0 })
    const s = sursePentruComparatie({ oferta: O, devize: [dv('0001', 'D01'), dv('0002', 'D11')], situatii: [], modificari: [], jurnal: null })
    const rez = comparaLaData({ oferte: s.oferte, legare: null, situatii: [], modificari: s.modificari, data: '2026-10-31' })
    expect(rez.totaluri.pe_tip_lucrare).toHaveLength(1)
    const cu = totaluriCuIndirecte(rez, s.oferte)
    expect(cu.pe_tip_lucrare.size).toBe(1)
    const g = cu.pe_tip_lucrare.get(rez.totaluri.pe_tip_lucrare[0].id)
    expect([g.cunoscut, g.valoare_revizuita]).toEqual([true, 120])   // 2 × 50 × 1,2
  })
  // pct. 7: o singură regulă de rotunjire — totalul = suma valorilor afișate; abaterea față de suma nerotunjită e listată, nu ascunsă
  it('rotunjirea: totalul = suma valorilor rotunjite pe articol; diferența față de suma nerotunjită apare în diferente_rotunjire', () => {
    const O = [1, 2].map(i => ({ obiect_cod: '0001', obiect_nume: 'T1', deviz_cod: 'D01', deviz_nume: '4.1.1/1 Sapaturi', nr: '00' + i, cod: 'A' + i, denumire: 'a', um: 'MC',
      cantitate: 1, pret_unitar: 0.006, valoare: 0.006, tip_rand: 'articol', cheie: '0001|D01|A' + i, confirmat: true }))
    const s = sursePentruComparatie({ oferta: O, devize: [{ obiect_cod: '0001', deviz_cod: 'D01', fisier_nume: 'D01.xls', suma_articole: 0.012, total_general: 0.012, factor: 1,
      complet: true, probleme: 0, reconciliat: true, alte_randuri: 0 }], situatii: [], modificari: [], jurnal: null })
    const rez = comparaLaData({ oferte: s.oferte, legare: null, situatii: [], modificari: s.modificari, data: '2026-10-31' })
    const p = rez.totaluri.proiect
    // fiecare articol afișează 0,01 (0,006 rotunjit) → totalul 0,02 = suma rândurilor, deși 0,012 nerotunjit ar da 0,01
    expect(p.valoare_revizuita_incert + p.valoare_revizuita).toBe(0.02)
    const camp = p.valoare_revizuita ? 'valoare_revizuita' : 'valoare_revizuita_incert'
    expect(p.diferente_rotunjire).toEqual([{ camp, afisat: 0.02, nerotunjit: 0.01 }])
    const cu = totaluriCuIndirecte({ articole: rez.articole.map(a => ({ ...a, incert: false })) }, s.oferte)
    expect(cu.proiect.valoare_revizuita).toBe(0.02)
    expect(cu.proiect.diferente_rotunjire).toEqual([{ camp: 'valoare_revizuita', afisat: 0.02, nerotunjit: 0.01 }])
  })
})

// pct. 2: registrul intenției pentru ofertă + reconcilierea cu serverul (după timeout / reîncărcarea paginii)
describe('oferta: registrul intenției și reconcilierea cu loturile de pe server', () => {
  const memL = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k),
    key: i => [...m.keys()][i] ?? null, get length() { return m.size }, m } }
  const A = 'a'.repeat(64), B = 'b'.repeat(64), C = 'c'.repeat(64)
  it('scrisă și recitită pe cheia (proiect, amprenta lotului); citirea ia doar proiectul cerut; intrarea stricată = ignorată', () => {
    const s = memL()
    expect(scrieIntentieOferta(s, 7, { obiect_k: '0001', amprenta: A, inlocuieste: false, motiv: null })).toBe(true)
    expect(scrieIntentieOferta(s, 7, { obiect_k: '0002', amprenta: B, inlocuieste: true, motiv: 'rotunjire' })).toBe(true)
    expect(scrieIntentieOferta(s, 8, { obiect_k: '0001', amprenta: C, inlocuieste: false, motiv: null })).toBe(true)
    expect(citesteIntentiiOferta(s, 7).map(i => [i.obiect_k, i.amprenta, i.inlocuieste, i.motiv])).toEqual([['0001', A, false, null], ['0002', B, true, 'rotunjire']])
    s.setItem(cheieRegistruOferta(7, C), JSON.stringify({ obiect_k: '0003', amprenta: A, inlocuieste: false, motiv: null }))  // amprenta ≠ cheia
    expect(citesteIntentiiOferta(s, 7)).toHaveLength(2)
    stergeIntentieOferta(s, 7, A)
    expect(citesteIntentiiOferta(s, 7).map(i => i.amprenta)).toEqual([B])
    expect(scrieIntentieOferta({ setItem: () => { throw new Error('QuotaExceeded') }, getItem: () => null }, 7, { obiect_k: '0001', amprenta: A, inlocuieste: false, motiv: null })).toBe(false)
  })
  it('stareObiecteOferta: lotul cu aceeași amprentă pe server = intrat; intenție fără lot = de retrimis identic; alte fișiere pe obiect = blocat', () => {
    const intentii = [
      { obiect_k: '0001', amprenta: A, inlocuieste: false, motiv: null },     // intrat pe server (de șters din registru)
      { obiect_k: '0002', amprenta: B, inlocuieste: true, motiv: 'm' },       // rezultat necunoscut, serverul nu-l are
      { obiect_k: '0003', amprenta: C, inlocuieste: false, motiv: null },     // pentru 0003 omul a ales acum ALTE fișiere
    ]
    const r = stareObiecteOferta({
      obiecte: [{ obiect_k: '0001' }, { obiect_k: '0002' }, { obiect_k: '0003' }],
      amprente: { '0001': A, '0002': B, '0003': 'd'.repeat(64) },
      loturi: [{ id: 1, amprenta: A, activ: true, obiect_k: '0001||' }], intentii,
    })
    expect(r.pe_obiect['0001']).toEqual({ amprenta: A, server: 'activ', intentie: null, alta: null })
    expect(r.pe_obiect['0002']).toEqual({ amprenta: B, server: null, intentie: intentii[1], alta: null })
    expect(r.pe_obiect['0003'].alta).toEqual(intentii[2])
    expect(r.intrate).toEqual([intentii[0]])
    expect(r.orfane).toEqual([])
    // după reîncărcare, fără fișierele selectate: intenția rămasă fără lot pe server = orfană (spusă omului), cea intrată = de șters
    const r2 = stareObiecteOferta({ obiecte: [], amprente: {}, loturi: [{ id: 1, amprenta: A, activ: false }], intentii })
    expect(r2.intrate).toEqual([intentii[0]])
    expect(r2.orfane).toEqual([intentii[1], intentii[2]])
  })
})

describe('trimiterea: rezultatTrimitere + registrul intenției', () => {
  const E = (hint, code = '22023', status = 400) => ({ error: { code, hint, message: 'm' }, status })
  it('clasificarea: ok / scris / fișier / refuz dovedit / nedovedit (înaintea cheii) / necunoscut', () => {
    expect(rezultatTrimitere({ data: { deja: true }, error: null }, clasificaEroare)).toEqual({ stare: 'ok', data: { deja: true } })
    expect(rezultatTrimitere(E('cheie_alt_continut', '23505', 409), clasificaEroare).stare).toBe('scris')
    expect(rezultatTrimitere(E('lot_alt_continut', '23505', 409), clasificaEroare).stare).toBe('scris')
    expect(rezultatTrimitere(E('fisier_deja', '23505', 409), clasificaEroare).stare).toBe('fisier')
    expect(rezultatTrimitere(E('conflict', 'PT409', 409), clasificaEroare).stare).toBe('refuz')
    expect(rezultatTrimitere(E('diferente'), clasificaEroare).stare).toBe('refuz')
    expect(rezultatTrimitere(E('drept', '42501', 403), clasificaEroare).stare).toBe('nedovedit')
    expect(rezultatTrimitere(E('parametri'), clasificaEroare).stare).toBe('nedovedit')
    expect(rezultatTrimitere(E(undefined, '23505', 409), clasificaEroare).stare).toBe('nedovedit')
    expect(rezultatTrimitere({ error: { message: 'Bad gateway' }, status: 502 }, clasificaEroare).stare).toBe('necunoscut')
    expect(rezultatTrimitere(new Error('Failed to fetch'), clasificaEroare).stare).toBe('necunoscut')
  })
  const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }
  it('registrul: scris și recitit; spațiu indisponibil = false (nu se trimite); intrare stricată = ignorată', () => {
    const s = mem(), k = cheieRegistruJurnal(5)
    const v = { cheie: '0b8f0c3e-3d7c-4a57-8f7a-2f2b1c9d0e11', amprenta: 'a'.repeat(64), fisier: 'j.xlsx', la: 'x' }
    expect(scrieIntentie(s, k, v)).toBe(true)
    expect(citesteIntentie(s, k)).toEqual(v)
    stergeIntentie(s, k)
    expect(citesteIntentie(s, k)).toBe(null)
    expect(scrieIntentie({ setItem: () => { throw new Error('QuotaExceeded') }, getItem: () => null }, k, v)).toBe(false)
    expect(scrieIntentie({ setItem: () => {}, getItem: () => null }, k, v)).toBe(false)   // scriere „reușită” dar nerecitită = nu
    s.setItem(k, '{"cheie":"x","amprenta":"y"}')
    expect(citesteIntentie(s, k)).toBe(null)
  })
  it('mesajele: codul stabil din hint; diferențele cu numărul din detaliu', () => {
    expect(mesajRefuzJurnal({ hint: 'diferente', details: '{"diferente": 3}' })).toMatch(/\(3 celule\)/)
    expect(mesajRefuzJurnal({ hint: 'necunoscut_aici', message: 'text server' })).toBe('text server')
  })
})
