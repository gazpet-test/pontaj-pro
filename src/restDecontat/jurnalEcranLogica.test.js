// Teste pentru logica ecranelor „Jurnal de șantier” / „Oferta Doclib” / comparația (jurnalEcranLogica.js) — date SINTETICE; așteptările
// sunt numărate de mână în comentarii (L25), nu luate din codul testat. Paritatea cu serverul (diferențe, potrivire) e verificată separat,
// pe PGlite, de supabase/tests/pglite/20270402a_executie_jurnal_santier_local.mjs.
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import {
  codPotrivire, cheiJurnal, zileJurnal, articolePentruServer, diferenteTrecut, potrivireCod, potrivireSlaba, previzualizareJurnal, lipsaAcceptari,
  payloadJurnal, previzualizareOferta, amprentaLot, payloadOfertaObiect, sursePentruComparatie, modificariDinBaza, totaluriCuIndirecte, rezultatTrimitere,
  citesteIntentie, scrieIntentie, stergeIntentie, cheieRegistruJurnal, mesajRefuzJurnal, MAX_LINII_OBIECT,
} from './jurnalEcranLogica.js'
import { clasificaEroare, sha256Hex } from './incarcareLogica.js'
import { comparaLaData, legaJurnalOferta } from './jurnalOferta.js'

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
const of = (obiect, deviz, articole, extra = {}) => ({
  obiect_cod: obiect, obiect_nume: 'TRONSON ' + obiect, deviz_cod: deviz, deviz_nume: `4.1.1/1 Lucrari ${deviz}`, capitol: '4.1.1/1',
  articole: articole.map(([nr, cod, q, pu]) => ({ nr, cod, faza: null, denumire: 'Art ' + cod, um: 'MC', cantitate: q, pret_unitar: pu, valoare: q * pu, tip_rand: 'articol', cheie: null })),
  control: { total_general: 999, total_directe: { total: 900 }, alte: [{ valoare: 10 }], indirecte: { valoare: 50 }, profit: { valoare: 49 } }, probleme: [], complet: true, ...extra,
})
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
    expect(p.total_general).toBe(2997)               // 3 × 999
    expect(p.total_directe).toBe(2700)
    expect(p.total_articole).toBe(280)               // 50 + 100 + 100 + 30
    expect(p.erori).toEqual([{ fisier: 'stricat.xls', motiv: 'format necunoscut' }])
    expect(p.dubluri.map(d => [d.fisier, !!d.blocheaza])).toEqual([['b_copie.xls', false]])
    expect(p.nereconciliate.map(n => n.deviz_cod)).toEqual(['D02'])
    expect(p.incomplet).toBe(true)
    expect(p.obiecte.map(o => [o.obiect_k, o.devize.length, o.linii, o.incomplet, o.cere_inlocuire, o.lot_activ])).toEqual([['0001', 2, 3, true, false, false], ['0002', 1, 1, false, true, true]])
    expect(p.blocaje).toEqual(['1 fișiere nu au putut fi citite — scoateți-le din selecție sau corectați-le'])
    const d = p.obiecte[0].devize[0].rpc
    expect(d).toEqual({ obiect_cod: '0001', deviz_cod: 'D01', deviz_nume: '4.1.1/1 Lucrari D01', fisier_nume: 'a.xls', fisier_amprenta: '1'.repeat(64), articole: 2,
      valoare_articole: 150, total_directe: 900, alte_directe: 10, indirecte: 50, profit: 49, total_general: 999, complet: true, probleme: 0 })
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
  const S = {
    oferta: [
      { obiect_cod: '0001', obiect_nume: 'T1', deviz_cod: 'D01', deviz_nume: '4.1.1/1 Sapaturi', nr: '001', cod: 'A1', denumire: 'a', um: 'MC', cantitate: 10, pret_unitar: 5, valoare: 50, tip_rand: 'articol', cheie: '0001|D01|A1', confirmat: true },
      { obiect_cod: '0001', obiect_nume: 'T1', deviz_cod: 'D02', deviz_nume: '4.1.2/1 Montaj', nr: '001', cod: 'B1', denumire: 'b', um: 'HM', cantitate: 2, pret_unitar: 100, valoare: 200, tip_rand: 'articol', cheie: '0001|D02|B1', confirmat: true },
    ],
    devize: [{ obiect_cod: '0001', deviz_cod: 'D01', fisier_nume: 'D01.xls', suma_articole: 50, total_general: 60, factor: 1.2, complet: true, probleme: 0 }],
    baza: [{ cheie: '0001|D01|A1', um: 'MC', um_incert: false, cantitate: 8, surse: ['contract_initial', 'nota_renuntare'] },
      { cheie: '0001|D02|B1', um: 'M', um_incert: false, cantitate: 250, surse: ['contract_initial', 'act_aditional'] },
      { cheie: '0001|D09|N1', um: 'BUC', um_incert: false, cantitate: 3, surse: ['act_aditional'] }],
    situatii: [{ nr_situatie: '1', luna: 10, an: 2026, linii: [{ obiect_cod: '0001', deviz_cod: 'D01', nr: '009', cod: 'ALT', um: 'MC', cantitate: 4, cheie: '0001|D01|A1', tip_rand: 'articol' }] }],
    jurnal: { id: 3, fisier_nume: 'j.xlsx', complet: true, probleme: 0, prima_zi: '2026-10-01', ultima_zi: '2026-10-09', articole: [
      { ...art(1, 'A1', [['2026-10-01', 3], ['2026-10-09', 2]]), zile: [['2026-10-01', 3], ['2026-10-09', 2]] }] },
  }
  it('factorul doar pentru devizele din Doclib; devizul fără totaluri = factor necunoscut', () => {
    const s = sursePentruComparatie(S)
    expect(s.oferte.map(o => [o.deviz_cod, o.factor, o.sursa_totaluri, o.complet])).toEqual([['D01', 1.2, 'doclib', true], ['D02', null, 'fara', true]])
    expect(s.jurnal.grupuri).toHaveLength(1)
    expect(s.situatii[0].devize[0].linii[0].cheie).toBe('0001|D01|A1')
  })
  it('modificările = bază − ofertă în UM-ul bazei: NR (−2 MC), AA (HM → M: 250 − 200 = +50), articol nou doar în bază', () => {
    expect(modificariDinBaza(S.baza, S.oferta)).toEqual([
      { cheie: '0001|D01|A1', cantitate: -2, tip: 'NR', um: 'MC', fara_oferta: false },
      { cheie: '0001|D02|B1', cantitate: 50, tip: 'AA', um: 'M', fara_oferta: false },
      { cheie: '0001|D09|N1', cantitate: 3, tip: 'AA', um: 'BUC', fara_oferta: true },
    ])
    expect(modificariDinBaza([{ cheie: 'k', um: 'MC', um_incert: true, cantitate: 1, surse: [] }], [])[0].cantitate).toBe(null)
  })
  it('comparația: linia de situație cu cheia articolului se leagă pe cheie (codul ei diferă); cu indirecte doar unde factorul e cunoscut', () => {
    const s = sursePentruComparatie(S)
    const rez = comparaLaData({ oferte: s.oferte, legare: legaJurnalOferta(s.jurnal, s.oferte), situatii: s.situatii, modificari: s.modificari, data: '2026-10-31' })
    const a1 = rez.articole.find(a => a.cheie === '0001|D01|A1')
    // revizuit 10 − 2 = 8; lucrat 3 + 2 = 5; decontat 4 (legat pe cheie, deși codul liniei e ALT); de facturat min(5, 8) − 4 = 1 → 5 lei
    expect([a1.revizuit, a1.lucrat, a1.decontat, a1.nefacturat, a1.valoare_nefacturata]).toEqual([8, 5, 4, 1, 5])
    expect(rez.liste.decontat_nelegat).toEqual([])
    const cu = totaluriCuIndirecte(rez, s.oferte)
    expect(cu.devize_fara_factor).toEqual(['D02'])
    expect(cu.pe_tronson.get('0001').cunoscut).toBe(false)   // D02 fără factor în același tronson → necunoscut, nu sumă parțială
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
