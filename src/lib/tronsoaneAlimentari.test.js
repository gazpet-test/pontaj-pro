// Logistica / alimentări — tronsonul: citirea (keyset, lipsă ≠ eroare), etichete, filtre, importul fișei, raportul pe lună.
// Valori așteptate scrise de mână (L25); clientul Supabase e fals, cu filtrele aplicate pe date (ca serverul).
import { describe, it, expect, beforeAll } from 'vitest'
import {
  citesteTronsoane, eLipsaInBd, numeTronson, stareTronson, textTronson, potrivesteFiltruTronson, cheieTronson, eNuStiu,
  potrivesteTronsonFisa, aplicaTronsonFisa, textRespinseTronson, lunaLaData, citesteLitriTronsonLuna, grupeazaRaportTronson,
  optiuniFiltruTronson,
} from './tronsoaneAlimentari.js'

// șantierele 4 și 5 = ACELAȘI proiect (T1 / T2 / „Traversare DN1” cod T3); șantierul 6: T1 (alt proiect, același cod), x;
// șantierul 9: „Dublu” = denumirea unuia și codul altuia
const PROIECT_A = [{ tronson_id: 11, cod: 'T1', denumire: 'Prunișor', ordine: 1 }, { tronson_id: 12, cod: 'T2', denumire: 'Jupa', ordine: 2 },
  { tronson_id: 13, cod: 'T3', denumire: 'Traversare DN1', ordine: 3 }]
const RANDURI = [
  ...PROIECT_A.map(t => ({ site_id: 4, ...t })),
  ...PROIECT_A.map(t => ({ site_id: 5, ...t })),
  { site_id: 6, tronson_id: 21, cod: 'T1', denumire: 'Lot 2 nord', ordine: 1 },
  { site_id: 6, tronson_id: 22, cod: 'X', denumire: 'x', ordine: 2 },
  { site_id: 9, tronson_id: 31, cod: 'A', denumire: 'Dublu', ordine: 1 },
  { site_id: 9, tronson_id: 32, cod: 'Dublu', denumire: 'B', ordine: 2 },
]

// rpc fals: aplică or (cursorul compus) / order / limit pe RANDURI ca PostgREST; eroare = { code, message } pe apelul n
function clientFals({ randuri = RANDURI, eroare = null, laApelul = 1 } = {}) {
  let apeluri = 0
  return {
    apeluri: () => apeluri,
    rpc(nume, args) {
      expect(nume).toBe('fn_tronsoane_santier'); expect(args).toEqual({ p_site_id: null })
      const st = { dupa: null, lim: 1000, ordine: [] }
      const q = {
        or(f) {
          const m = /^tronson_id\.gt\.(\d+),and\(tronson_id\.eq\.(\d+),site_id\.gt\.(\d+)\)$/.exec(f)
          expect(m && m[1] === m[2]).toBe(true)
          st.dupa = { t: Number(m[1]), s: Number(m[3]) }; return q
        },
        order(c, o) { st.ordine.push(c); expect(o).toEqual({ ascending: true }); return q },
        limit(n) { st.lim = n; return q },
        then(res, rej) {
          apeluri++
          expect(st.ordine).toEqual(['tronson_id', 'site_id'])
          if (eroare && apeluri === laApelul) return Promise.resolve({ data: null, error: eroare }).then(res, rej)
          const d = randuri.filter(r => !st.dupa || r.tronson_id > st.dupa.t || (r.tronson_id === st.dupa.t && r.site_id > st.dupa.s))
            .sort((a, b) => a.tronson_id - b.tronson_id || a.site_id - b.site_id).slice(0, st.lim)
          return Promise.resolve({ data: d, error: null }).then(res, rej)
        },
      }
      return q
    },
  }
}

describe('citesteTronsoane', () => {
  it('toate paginile (keyset compus până la pagina goală), inclusiv pagina care se termină între două șantiere ale aceluiași tronson', async () => {
    for (const pas of [1, 2, 3, 1000]) {
      const c = clientFals()
      const r = await citesteTronsoane(c, pas)
      expect(r.stare).toBe('ok')
      expect([...r.harta.keys()]).toEqual([11, 12, 13, 21, 22, 31, 32])
      expect([...r.santiere].sort()).toEqual([4, 5, 6, 9])
      expect(r.peSantier.get(4).map(t => t.id)).toEqual([11, 12, 13])
      expect(r.peSantier.get(5).map(t => t.id)).toEqual([11, 12, 13])
      expect(r.peSantier.get(6).map(t => t.id)).toEqual([21, 22])
      expect(c.apeluri()).toBe(Math.ceil(RANDURI.length / pas) + 1)   // paginile cu date + pagina goală
    }
  })
  it('perechea (tronson, șantier) dublă = eroare', async () => {
    await expect(citesteTronsoane(clientFals({ randuri: [RANDURI[0], { ...RANDURI[0] }] }))).rejects.toThrow(/dublă/)
  })
  it('funcția lipsă (migrarea neaplicată) = „lipsa”, nu eroare', async () => {
    expect((await citesteTronsoane(clientFals({ eroare: { code: 'PGRST202', message: 'x' } }))).stare).toBe('lipsa')
  })
  it('eroare de rețea / altă eroare = aruncată (nu „fără tronsoane”), și pe pagina a doua', async () => {
    await expect(citesteTronsoane(clientFals({ eroare: { code: '', message: 'TypeError: Failed to fetch' } }))).rejects.toBeTruthy()
    await expect(citesteTronsoane(clientFals({ eroare: { code: '57014', message: 'timeout' }, laApelul: 2 }), 3)).rejects.toBeTruthy()
  })
  it('eLipsaInBd: doar codurile de obiect lipsă', () => {
    for (const c of ['PGRST202', '42883', '42P01', 'PGRST205', '42703', 'PGRST200', 'PGRST204']) expect(eLipsaInBd({ code: c })).toBe(true)
    for (const c of ['', '57014', '42501', 'PGRST301', undefined]) expect(eLipsaInBd({ code: c })).toBe(false)
    expect(eLipsaInBd(null)).toBe(false)
  })
})

// starea citită prin funcția reală (cursorul compus e testat mai sus), cu paginile de 2 rânduri
let INFO
beforeAll(async () => { INFO = await citesteTronsoane(clientFals(), 2) })

describe('lista de alimentări: stare, text, filtru', () => {
  const cazuri = [
    ['tronson ales', { site_id: 4, tronson_id: 12, tronson_nu_stiu: false }, 'tronson', 'T2 — Jupa'],
    ['nu știu', { site_id: 4, tronson_id: null, tronson_nu_stiu: true }, 'nu_stiu', 'nu știu'],
    ['necompletat pe șantier cu tronsoane', { site_id: 4, tronson_id: null, tronson_nu_stiu: false }, 'necompletat', 'necompletat'],
    ['necompletat: coloanele lipsă (migrare neaplicată / rând vechi)', { site_id: 6 }, 'necompletat', 'necompletat'],
    ['șantier fără tronsoane', { site_id: 7, tronson_id: null, tronson_nu_stiu: false }, 'nu_se_aplica', ''],
    ['fără șantier', { site_id: null }, 'nu_se_aplica', ''],
    ['tronson negăsit în hartă', { site_id: 4, tronson_id: 99 }, 'tronson', 'tronson #99'],
  ]
  for (const [nume, a, stare, text] of cazuri) it(nume, () => {
    expect(stareTronson(a, INFO.santiere)).toBe(stare)
    expect(textTronson(a, INFO)).toBe(text)
  })
  it('filtrul', () => {
    const rs = cazuri.map(c => c[1])
    const ids = f => rs.map((a, i) => potrivesteFiltruTronson(a, f, INFO) ? i : null).filter(x => x != null)
    expect(ids('Toate')).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(ids('nu_stiu')).toEqual([1])
    expect(ids('necompletat')).toEqual([2, 3])
    expect(ids('12')).toEqual([0])
    expect(ids('99')).toEqual([6])
    expect(ids('11')).toEqual([])
  })
  it('r2: proiect cu două șantiere — „necompletat” pe ambele; filtrul pe tronson le prinde pe amândouă', () => {
    expect(stareTronson({ site_id: 5 }, INFO.santiere)).toBe('necompletat')
    expect(potrivesteFiltruTronson({ site_id: 5, tronson_id: 11 }, '11', INFO)).toBe(true)
  })
  it('r2: opțiunile filtrului — o opțiune pe tronson, cu toate șantierele lui, în ordine', () => {
    const o = optiuniFiltruTronson(INFO, [{ id: 4, name: 'Lot A' }, { id: 5, name: 'Lot A bis' }, { id: 6, name: 'Lot B' }, { id: 9, name: 'Lot C' }])
    expect(o).toEqual([
      { value: '11', label: 'Lot A, Lot A bis · T1 — Prunișor' },
      { value: '12', label: 'Lot A, Lot A bis · T2 — Jupa' },
      { value: '13', label: 'Lot A, Lot A bis · T3 — Traversare DN1' },
      { value: '21', label: 'Lot B · T1 — Lot 2 nord' },
      { value: '22', label: 'Lot B · X — x' },
      { value: '31', label: 'Lot C · A — Dublu' },
      { value: '32', label: 'Lot C · Dublu — B' },
    ])
    expect(optiuniFiltruTronson(null, [])).toEqual([])
  })
  it('numeTronson', () => {
    expect(numeTronson(INFO.harta, 13)).toBe('T3 — Traversare DN1')
    expect(numeTronson(INFO.harta, 5)).toBe('tronson #5')
  })
})

describe('importul fișei: potrivirea coloanei „Tronson”', () => {
  const cazuri = [
    ['gol', '', 4, { stare: 'gol' }],
    ['doar spații', '   ', 4, { stare: 'gol' }],
    ['cod exact', 'T2', 4, { stare: 'ok', id: 12 }],
    ['cod cu litere mici și spații la capete', '  t2 ', 4, { stare: 'ok', id: 12 }],
    ['denumire exactă', 'Traversare DN1', 4, { stare: 'ok', id: 13 }],
    ['denumire cu diacritice', 'prunișor', 4, { stare: 'ok', id: 11 }],
    ['denumire fără diacritice NU se potrivește (exact)', 'Prunisor', 4, { stare: 'nepotrivit' }],
    ['subșir NU se potrivește', 'Traversare', 4, { stare: 'nepotrivit' }],
    ['spațiu în interior diferit NU se potrivește', 'Traversare  DN1', 4, { stare: 'nepotrivit' }],
    ['același cod pe alt șantier: tronsonul ȘANTIERULUI rândului', 'T1', 6, { stare: 'ok', id: 21 }],
    ['r2: al doilea șantier al ACELUIAȘI proiect vede aceleași tronsoane', 'T1', 5, { stare: 'ok', id: 11 }],
    ['r2: primul șantier al proiectului comun', 'jupa', 4, { stare: 'ok', id: 12 }],
    ['tronson al altui șantier', 'Jupa', 6, { stare: 'nepotrivit' }],
    ['ambiguu: codul unuia = denumirea altuia', 'Dublu', 9, { stare: 'ambiguu' }],
    ['nu știu', 'nu știu', 4, { stare: 'nu_stiu' }],
    ['NU STIU fără diacritice', 'NU STIU', 4, { stare: 'nu_stiu' }],
    ['nu ştiu cu ş (sedilă)', 'nu ştiu', 4, { stare: 'nu_stiu' }],
    ['„nu știu încă” NU e „nu știu” (ancorat)', 'nu știu încă', 4, { stare: 'nepotrivit' }],
    ['nu știu pe șantier fără tronsoane = gol', 'nu știu', 7, { stare: 'gol' }],
    ['tronson pe șantier fără tronsoane', 'T1', 7, { stare: 'fara_tronsoane' }],
    ['tronson pe rând fără șantier', 'T1', null, { stare: 'fara_tronsoane' }],
  ]
  for (const [nume, v, site, astept] of cazuri) it(nume, () => expect(potrivesteTronsonFisa(v, site, INFO)).toEqual(astept))
  it('cheie / nu știu', () => {
    expect(cheieTronson(null)).toBe('')
    expect(eNuStiu('nu  știu')).toBe(true)
    expect(eNuStiu('nustiu')).toBe(false)
  })
})

describe('importul fișei: aplicarea pe rânduri', () => {
  const r = (i, site, t) => ({ active_id: i, activ_label: `UT${i}`, data_alimentare: '2026-12-01', cantitate_litri: 10, site_id: site, tronson_text: t })
  it('fără nicio valoare de tronson: câmpurile NU se pun (importul merge și înainte de migrare)', () => {
    const o = aplicaTronsonFisa([r(1, 4, ''), r(2, 7, null)], INFO)
    expect(o.respinse).toEqual([])
    expect(o.randuri).toEqual([
      { active_id: 1, activ_label: 'UT1', data_alimentare: '2026-12-01', cantitate_litri: 10, site_id: 4 },
      { active_id: 2, activ_label: 'UT2', data_alimentare: '2026-12-01', cantitate_litri: 10, site_id: 7 },
    ])
  })
  it('cu valori: TOATE rândurile primesc ambele câmpuri; nepotrivitele sunt respinse cu motiv', () => {
    const o = aplicaTronsonFisa([r(1, 4, 'T2'), r(2, 4, 'nu știu'), r(3, 7, ''), r(4, 4, 'T9'), r(5, 9, 'Dublu'), r(6, 7, 'T1')], INFO)
    expect(o.randuri.map(x => [x.active_id, x.tronson_id, x.tronson_nu_stiu])).toEqual([[1, 12, false], [2, null, true], [3, null, false]])
    expect(o.randuri.every(x => !('tronson_text' in x))).toBe(true)
    expect(o.respinse.map(x => [x.rand.active_id, x.motiv])).toEqual([
      [4, 'tronsonul nu există pe șantierul rândului'],
      [5, 'denumirea se potrivește cu mai multe tronsoane'],
      [6, 'șantierul rândului nu are tronsoane (sau rândul n-are șantier)'],
    ])
    expect(textRespinseTronson(o.respinse)).toMatch(/^3 rânduri NEimportate din cauza tronsonului \(2026-12-01 · UT4 · „T9”: tronsonul nu există/)
  })
  it('tronsoanele indisponibile (migrarea neaplicată): rândurile cu valoare respinse, restul fără câmpuri', () => {
    const o = aplicaTronsonFisa([r(1, 4, 'T2'), r(2, 4, '')], null)
    expect(o.respinse.map(x => [x.rand.active_id, x.motiv])).toEqual([[1, 'tronsoanele nu sunt încă disponibile în ERP']])
    expect(o.randuri).toEqual([{ active_id: 2, activ_label: 'UT2', data_alimentare: '2026-12-01', cantitate_litri: 10, site_id: 4 }])
  })
  it('textRespinseTronson: gol = null; peste 5 = „… +N”', () => {
    expect(textRespinseTronson([])).toBe(null)
    const multe = Array.from({ length: 7 }, (_, i) => ({ rand: r(i, 4, 'X'), motiv: 'm' }))
    expect(textRespinseTronson(multe)).toMatch(/ … \+2\)$/)
  })
})

describe('raportul litri pe tronson / lună', () => {
  it('lunaLaData', () => {
    expect(lunaLaData('2026-12')).toBe('2026-12-01')
    for (const x of ['2026-13', '2026-1', '26-12', '2026-12-01', '', null]) expect(lunaLaData(x)).toBe(null)
  })
  function clientView({ data = [], error = null } = {}) {
    const fil = []
    return {
      fil,
      from(t) {
        expect(t).toBe('v_logistica_litri_tronson_luna')
        const q = {
          select(c) { expect(c).toBe('luna, site_id, tronson_id, stare, litri, nr_alimentari'); return q },
          eq(c, v) { fil.push([c, v]); return q },
          order() { return q },
          limit(n) { expect(n).toBe(1000); return Promise.resolve({ data, error }) },
        }
        return q
      },
    }
  }
  it('filtrele pe server: luna (prima zi) + șantierul opțional', async () => {
    const c = clientView({ data: [] })
    expect(await citesteLitriTronsonLuna(c, '2026-11', 4)).toEqual({ stare: 'ok', randuri: [] })
    expect(c.fil).toEqual([['luna', '2026-11-01'], ['site_id', 4]])
  })
  it('vederea lipsă = „lipsa”; altă eroare aruncată; plafonul atins = eroare (nu raport trunchiat)', async () => {
    expect((await citesteLitriTronsonLuna(clientView({ error: { code: '42P01' } }), '2026-11')).stare).toBe('lipsa')
    await expect(citesteLitriTronsonLuna(clientView({ error: { code: '', message: 'Failed to fetch' } }), '2026-11')).rejects.toBeTruthy()
    await expect(citesteLitriTronsonLuna(clientView({ data: Array.from({ length: 1000 }, () => ({})) }), '2026-11')).rejects.toThrow(/plafonul/)
    await expect(citesteLitriTronsonLuna(clientView(), 'noiembrie')).rejects.toThrow(/luna/)
  })
  it('gruparea: tronsoanele în ordine, apoi „nu știu”, apoi „necompletat”, separate; totaluri', () => {
    const g = grupeazaRaportTronson([
      { site_id: 4, tronson_id: null, stare: 'necompletat', litri: 40, nr_alimentari: 2 },
      { site_id: 4, tronson_id: 13, stare: 'tronson', litri: '100.5', nr_alimentari: 3 },
      { site_id: 4, tronson_id: null, stare: 'nu_stiu', litri: 0, nr_alimentari: 1 },
      { site_id: 4, tronson_id: 11, stare: 'tronson', litri: 20.25, nr_alimentari: 1 },
      { site_id: 6, tronson_id: 21, stare: 'tronson', litri: 5, nr_alimentari: 1 },
    ], INFO.harta, [{ id: 4, name: 'Lot 1' }, { id: 6, name: 'Altul' }])
    expect(g.map(s => s.nume)).toEqual(['Altul', 'Lot 1'])
    const lot1 = g[1]
    expect(lot1.randuri.map(x => [x.eticheta, x.litri, x.nr])).toEqual([
      ['T1 — Prunișor', 20.25, 1], ['T3 — Traversare DN1', 100.5, 3], ['Nu știu', 0, 1], ['Necompletat', 40, 2],
    ])
    expect(lot1.totalLitri).toBe(160.75)
    expect(lot1.totalNr).toBe(7)
  })
  it('stare necunoscută / litri nenumerici / tronson fără id = eroare (nu ignorat)', () => {
    expect(() => grupeazaRaportTronson([{ site_id: 4, stare: 'altceva', litri: 1, nr_alimentari: 1 }], INFO.harta, [])).toThrow(/stare/)
    expect(() => grupeazaRaportTronson([{ site_id: 4, stare: 'nu_stiu', litri: 'x', nr_alimentari: 1 }], INFO.harta, [])).toThrow(/litri/)
    // r3 (Jakarinos r2 P2): lipsa valorii nu devine 0
    for (const [litri, nr] of [[null, 1], [1, null], ['', 1], [1, ' '], [undefined, 1], [true, 1]]) {
      expect(() => grupeazaRaportTronson([{ site_id: 4, stare: 'nu_stiu', litri, nr_alimentari: nr }], INFO.harta, [])).toThrow(/lipsă/)
    }
    expect(grupeazaRaportTronson([{ site_id: 4, stare: 'nu_stiu', litri: '0', nr_alimentari: 0 }], INFO.harta, [])[0].totalLitri).toBe(0)
    expect(() => grupeazaRaportTronson([{ site_id: 4, stare: 'tronson', tronson_id: null, litri: 1, nr_alimentari: 1 }], INFO.harta, [])).toThrow(/fără tronson/)
  })
})
