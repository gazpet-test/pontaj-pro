// TKT-2026-0424 — memoria „unde am rămas” și filtrul pe proiect din CTC → Arhivă comenzi. Valori scrise de mână (L25), nume inventate.
import { describe, it, expect, afterEach } from 'vitest'
import {
  cheieDescarcate, citesteDescarcate, marcheazaDescarcate, eMemorieDescarcate, documenteNoi, cheieDoc,
  optiuniProiecte, proiectValid, cheieFiltruProiect, citesteFiltruProiect, salveazaFiltruProiect, TOATE_PROIECTELE,
} from './ctcArhivaMemorie.js'

// localStorage fals: Map + jurnal de apeluri; `arunca` = getItem / setItem aruncă (browser cu stocarea blocată / plină)
function depozitFals({ arunca = null, initial = {} } = {}) {
  const m = new Map(Object.entries(initial))
  const apeluri = []
  return {
    m, apeluri,
    getItem(k) { apeluri.push(['get', k]); if (arunca === 'get' || arunca === 'tot') throw new Error('SecurityError'); return m.has(k) ? m.get(k) : null },
    setItem(k, v) { apeluri.push(['set', k]); if (arunca === 'set' || arunca === 'tot') throw new Error('QuotaExceededError'); m.set(k, String(v)) },
  }
}
const K = 'ctc_arhiva_calitate_descarcate_v1'

describe('cheia memoriei: utilizator + proiect', () => {
  it('cheie pe utilizator și proiect; fără unul dintre ele → fără cheie', () => {
    expect(cheieDescarcate('u-1', 'p1')).toBe(`${K}:u-1:p1`)
    expect(cheieDescarcate(null, 'p1')).toBeNull()
    expect(cheieDescarcate('', 'p1')).toBeNull()
    expect(cheieDescarcate('   ', 'p1')).toBeNull()
    expect(cheieDescarcate({}, 'p1')).toBeNull()
    expect(cheieDescarcate('u-1', null)).toBeNull()
    expect(cheieDescarcate('u-1', '')).toBeNull()
  })
  it('id-ul documentului: numărul și textul lui sunt același document', () => {
    expect(cheieDoc(12)).toBe('12')
    expect(cheieDoc('12')).toBe('12')
    expect(cheieDoc(null)).toBeNull()
    expect(cheieDoc(NaN)).toBeNull()
    expect(cheieDoc('')).toBeNull()
  })
})

const DOCS = [1, 2, 3].map(id => ({ id }))
describe('marcheazaDescarcate / citesteDescarcate', () => {
  it('se marchează doar id-urile date (cele puse în arhivă); restul rămân noi', () => {
    const st = depozitFals()
    expect(marcheazaDescarcate('u1', 'p1', [1, 3], st)).toBe(true)
    expect([...citesteDescarcate('u1', 'p1', DOCS, st)]).toEqual(['1', '3'])
    expect(documenteNoi(DOCS, citesteDescarcate('u1', 'p1', DOCS, st)).map(d => d.id)).toEqual([2])
    expect([...st.m.entries()]).toEqual([[`${K}:u1:p1:1`, '1'], [`${K}:u1:p1:3`, '1']])
  })
  it('un document încărcat ulterior, cu dată veche, tot apare ca nou (memoria e pe id, nu pe dată)', () => {
    const st = depozitFals()
    marcheazaDescarcate('u1', 'p1', [5, 6], st)
    const docs = [
      { id: 5, uploadat_la: '2026-12-20T10:00:00+00:00' },
      { id: 9, uploadat_la: '2020-01-01T08:00:00+00:00' },   // adăugat după descărcare, dar cu dată mai veche
      { id: 6, uploadat_la: '2026-12-21T10:00:00+00:00' },
    ]
    expect(documenteNoi(docs, citesteDescarcate('u1', 'p1', docs, st)).map(d => d.id)).toEqual([9])
  })
  it('a doua descărcare se adaugă la prima; „7” = 7', () => {
    const st = depozitFals()
    marcheazaDescarcate('u1', 'p1', [7], st)
    marcheazaDescarcate('u1', 'p1', ['7', 8], st)
    expect([...citesteDescarcate('u1', 'p1', [{ id: '7' }, { id: 8 }, { id: 78 }], st)]).toEqual(['7', '8'])
    expect(st.m.size).toBe(2)
  })
  it('două file deschise nu-și suprascriu semnele: scrierea nu citește și atinge doar cheile ei (Jak r1–r2)', () => {
    const st = depozitFals({ initial: { [`${K}:u1:p1:2`]: '1' } })
    expect(marcheazaDescarcate('u1', 'p1', [1], st)).toBe(true)
    expect(st.apeluri).toEqual([['set', `${K}:u1:p1:1`]])
    expect([...citesteDescarcate('u1', 'p1', DOCS, st)]).toEqual(['1', '2'])
  })
  it('utilizatori și proiecte separate', () => {
    const st = depozitFals()
    marcheazaDescarcate('u1', 'p1', [1], st)
    marcheazaDescarcate('u2', 'p2', [2], st)
    expect([...citesteDescarcate('u1', 'p1', DOCS, st)]).toEqual(['1'])
    expect([...citesteDescarcate('u2', 'p1', DOCS, st)]).toEqual([])
    expect([...citesteDescarcate('u1', 'p2', DOCS, st)]).toEqual([])
    expect([...citesteDescarcate('u2', 'p2', DOCS, st)]).toEqual(['2'])
  })
  it('fără utilizator: nu se citește și nu se scrie nimic', () => {
    const st = depozitFals({ initial: { [`${K}:null:p1:1`]: '1' } })
    expect(marcheazaDescarcate(null, 'p1', [1], st)).toBe(false)
    expect([...citesteDescarcate(null, 'p1', DOCS, st)]).toEqual([])
    expect(marcheazaDescarcate('', 'p1', [1], st)).toBe(false)
    expect(st.apeluri).toEqual([])
  })
  it('fără id-uri puse în arhivă → nu scrie nimic; listă de documente lipsă → nimic', () => {
    const st = depozitFals()
    expect(marcheazaDescarcate('u1', 'p1', [], st)).toBe(false)
    expect(marcheazaDescarcate('u1', 'p1', [null, undefined], st)).toBe(false)
    expect(marcheazaDescarcate('u1', 'p1', undefined, st)).toBe(false)
    expect([...citesteDescarcate('u1', 'p1', undefined, st)]).toEqual([])
    expect([...citesteDescarcate('u1', 'p1', [null, {}], st)]).toEqual([])
    expect(st.apeluri).toEqual([])
  })
  it('storage care aruncă / lipsește → nimic descărcat, fără excepții; scrierea imposibilă întoarce false', () => {
    for (const arunca of ['get', 'set', 'tot']) {
      const st = depozitFals({ arunca })
      expect([...citesteDescarcate('u1', 'p1', DOCS, st)]).toEqual([])
      expect(marcheazaDescarcate('u1', 'p1', [1], st)).toBe(arunca === 'get')
    }
    expect([...citesteDescarcate('u1', 'p1', DOCS, null)]).toEqual([])
    expect(marcheazaDescarcate('u1', 'p1', [1], null)).toBe(false)
  })
  it('evenimentul „storage”: doar cheile memoriei sau golirea completă', () => {
    expect(eMemorieDescarcate(`${K}:u1:p1:1`)).toBe(true)
    expect(eMemorieDescarcate(null)).toBe(true)
    expect(eMemorieDescarcate('ctc_tab')).toBe(false)
  })
})

describe('localStorage implicit indisponibil (accesarea lui aruncă)', () => {
  const vechi = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  afterEach(() => { if (vechi) Object.defineProperty(globalThis, 'localStorage', vechi); else delete globalThis.localStorage })
  it('memoria și filtrul nu aruncă', () => {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError') } })
    expect([...citesteDescarcate('u1', 'p1')]).toEqual([])
    expect(marcheazaDescarcate('u1', 'p1', [1])).toBe(false)
    expect(citesteFiltruProiect('u1')).toBe('toate')
    expect(salveazaFiltruProiect('u1', 'p1')).toBe(false)
  })
})

describe('filtrul pe proiect', () => {
  const rows = [
    { id: 1, _proiectCheie: 'p2', _proiectId: 2, _proiect: 'PR-2' },
    { id: 2, _proiectCheie: 'p1', _proiectId: 1, _proiect: 'PR-1' },
    { id: 3, _proiectCheie: 'p1', _proiectId: 1, _proiect: 'PR-1' },
    { id: 4, _proiectCheie: 'p4', _proiectId: 4, _proiect: 'LOT-A' },
    { id: 5, _proiectCheie: null, _proiectId: null, _proiect: 'Fără proiect' },
    { id: 6, _proiectCheie: 'p3', _proiectId: 3, _proiect: 'LOT-A' },
    { id: 7, _proiectCheie: 'p5', _proiectId: 5, _proiect: 'Șantier B' },
  ]
  it('opțiunile: proiectele cu documente și numărul lor; etichetele identice se deosebesc prin id; fără „Fără proiect”', () => {
    expect(optiuniProiecte(rows).map(o => [o.cheie, o.eticheta, o.n])).toEqual([
      ['p3', 'LOT-A (id 3)', 1],
      ['p4', 'LOT-A (id 4)', 1],
      ['p1', 'PR-1', 2],
      ['p2', 'PR-2', 1],
      ['p5', 'Șantier B', 1],
    ])
    expect(optiuniProiecte(undefined)).toEqual([])
  })
  it('proiectul salvat care nu mai e în listă → „Toate proiectele”', () => {
    const opt = optiuniProiecte(rows)
    expect(proiectValid('p1', opt)).toBe('p1')
    expect(proiectValid('p9', opt)).toBe(TOATE_PROIECTELE)
    expect(proiectValid('toate', opt)).toBe('toate')
    expect(proiectValid(null, opt)).toBe('toate')
    expect(proiectValid('p1', [])).toBe('toate')
  })
  it('alegerea se ține minte pe utilizator; fără utilizator sau storage stricat → „toate”', () => {
    const st = depozitFals()
    expect(cheieFiltruProiect('u1')).toBe('ctc_arhiva_filtru_proiect_v1:u1')
    expect(salveazaFiltruProiect('u1', 'p2', st)).toBe(true)
    expect(citesteFiltruProiect('u1', st)).toBe('p2')
    expect(citesteFiltruProiect('u2', st)).toBe('toate')
    expect(salveazaFiltruProiect(null, 'p2', st)).toBe(false)
    expect(citesteFiltruProiect(null, st)).toBe('toate')
    expect(citesteFiltruProiect('u1', depozitFals({ arunca: 'get' }))).toBe('toate')
    expect(salveazaFiltruProiect('u1', 'p2', depozitFals({ arunca: 'set' }))).toBe(false)
  })
})
