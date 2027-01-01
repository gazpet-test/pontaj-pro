// Comenzile către furnizori + cererile de pe șantier (31.12.2026): stadii în cuvinte, întârzieri pe ziua României, fără bani. Date sintetice.
import { describe, it, expect } from 'vitest'
import { sumarComenziFurnizor, sumarCereri, ziDin, inceputZiBucuresti, STADIU_CF, CF_CITITE, materialeComanda, citesteMaterialeComanda, COLOANE_MATERIALE } from './tvComenzi.js'
import { clientFals } from './tvClientFals.testutil.js'

// ---- materialele unei comenzi (comenzi_furnizor_linii), doar în filă ----
const lin = (id, extra = {}) => ({ id, comanda_furnizor_id: 3, denumire: `Material test ${id}`, um: 'buc', cantitate: 10, cantitate_primita: null, termen_livrare: null, display_order: id, ...extra })
describe('materialeComanda', () => {
  it('primit din comandat; NULL = nicio recepție (nu 0); complet doar cu primit ≥ comandat; fără termen numărat', () => {
    const m = materialeComanda([
      lin(1, { cantitate_primita: 4, termen_livrare: '2027-01-05' }),
      lin(2, { cantitate_primita: 10, termen_livrare: '2026-12-20' }),
      lin(3, { termen_livrare: '2026-12-30' }),
      lin(4, { cantitate: 2.5, um: 'to' }),
    ], 3, AZI)
    expect(m.lista.map(x => [x.id, x.primit, x.comandat, x.complet, x.faraTermen, x.depasit])).toEqual([
      [1, 4, 10, false, false, false],
      [2, 10, 10, true, false, false],        // termen trecut, dar primit tot = nu e depășit
      [3, null, 10, false, false, true],      // termen trecut, nimic primit = depășit
      [4, null, 2.5, false, true, false],
    ])
    expect(m.faraTermen).toBe(1)
    expect(m.complete).toBe(1)
  })
  it('rândurile altei comenzi sunt ignorate; ordinea = display_order, apoi id; denumire goală are text', () => {
    const m = materialeComanda([lin(9, { display_order: 1 }), lin(5, { display_order: 2 }), lin(6, { comanda_furnizor_id: 99 }), lin(7, { display_order: 2, denumire: '  ' })], 3, AZI)
    expect(m.lista.map(x => x.id)).toEqual([9, 5, 7])
    expect(m.lista[2].denumire).toBe('reper fără denumire')
  })
  it('cantitate lipsă / text = necunoscută (null), niciodată „complet”', () => {
    const m = materialeComanda([lin(1, { cantitate: null, cantitate_primita: 0 }), lin(2, { cantitate: 'x', cantitate_primita: 'y' })], 3, AZI)
    expect(m.lista.map(x => [x.comandat, x.primit, x.complet])).toEqual([[null, 0, false], [null, null, false]])
  })
  it('citirea: doar select, fără prețuri, filtrată pe comandă, pe pagini până la pagina goală (peste 1000 de repere nu se taie)', async () => {
    const multe = Array.from({ length: 1203 }, (_, i) => lin(i + 1))
    const c = clientFals({ comenzi_furnizor_linii: multe })
    const r = await citesteMaterialeComanda(c, 3)
    expect(r.length).toBe(1203)
    expect(c.apeluri.length).toBeGreaterThanOrEqual(3)
    for (const a of c.apeluri) {
      expect(a.metoda).toBe('select')
      expect(a.coloane).toBe(COLOANE_MATERIALE)
      expect(a.filtre).toEqual([['eq', 'comanda_furnizor_id', 3]])
    }
    expect(COLOANE_MATERIALE).not.toMatch(/pret|valoare|moneda|curs/)
  })
  it('eroarea serverului se aruncă (nu listă goală)', async () => {
    await expect(citesteMaterialeComanda(clientFals({ comenzi_furnizor_linii: { error: { code: '42501' } } }), 3)).rejects.toMatchObject({ code: '42501' })
  })
})

const AZI = '2026-12-31'
const F = new Map([['7', 'Furnizor Test A'], ['8', 'Furnizor Test B']])

describe('ziua României', () => {
  it('ziDin: dată simplă, moment UTC seara târziu = ziua următoare în România', () => {
    expect(ziDin('2026-12-20')).toBe('2026-12-20')
    expect(ziDin('2026-12-20T22:30:00+00:00')).toBe('2026-12-21')
    expect(ziDin('')).toBe(null); expect(ziDin('nu')).toBe(null)
  })
  it('începutul zilei: iarna +02:00, vara +03:00', () => {
    expect(inceputZiBucuresti('2026-12-01')).toBe('2026-12-01T00:00:00+02:00')
    expect(inceputZiBucuresti('2026-07-01')).toBe('2026-07-01T00:00:00+03:00')
    expect(inceputZiBucuresti('2027-03-28')).toBe('2027-03-28T00:00:00+02:00')   // ziua schimbării orei: miezul nopții e încă +02:00
  })
})

describe('comenzi către furnizori', () => {
  const rand = (id, status, x = {}) => ({ id, numar_comanda: `CF-${id}`, furnizor_id: 7, status, data_emitere: '2026-12-10', data_livrare_estimata: null, este_servicii: false, ...x })
  it('sumarul pe stadii; anulate / respinse / necunoscute nu se numără nicăieri', () => {
    const r = sumarComenziFurnizor([rand(1, 'in_aprobare'), rand(2, 'emisa'), rand(3, 'emisa'), rand(4, 'in_tranzit'), rand(5, 'ajunsa'),
      rand(6, 'anulata'), rand(7, 'respinsa'), rand(8, 'stare_noua')], 4, F, AZI)
    expect(r.sumar).toEqual({ in_aprobare: 1, emisa: 2, in_tranzit: 1, ajunsa: 1, receptionate30: 4 })
    expect(r.lista.map(x => x.id)).toEqual([2, 3, 4, 5])                // în aprobare nu e în lista deschiselor
  })
  it('cele mai vechi întâi; fără dată la final; furnizorul după nume', () => {
    const r = sumarComenziFurnizor([rand(1, 'emisa', { data_emitere: '2026-12-20' }), rand(2, 'emisa', { data_emitere: null }), rand(3, 'in_tranzit', { data_emitere: '2026-11-02', furnizor_id: 8 }),
      rand(4, 'emisa', { furnizor_id: null })], 0, F, AZI)
    expect(r.lista.map(x => x.id)).toEqual([3, 4, 1, 2])
    expect(r.lista.map(x => x.furnizor)).toEqual(['Furnizor Test B', 'furnizor necompletat', 'Furnizor Test A', 'Furnizor Test A'])
  })
  it('întârziată = termenul estimat a trecut (ziua României); azi nu e întârziere; ajunsă nu e întârziată; fără termen spus ca atare', () => {
    const r = sumarComenziFurnizor([
      rand(1, 'emisa', { data_livrare_estimata: '2026-12-28' }), rand(2, 'in_tranzit', { data_livrare_estimata: AZI }),
      rand(3, 'ajunsa', { data_livrare_estimata: '2026-12-01' }), rand(4, 'emisa'),
      rand(5, 'emisa', { data_livrare_estimata: '2026-12-30T22:30:00Z' }),   // = 31.12 în România → nu e întârziată
    ], 0, F, AZI)
    const p = Object.fromEntries(r.lista.map(x => [x.id, x]))
    expect([p[1].intarziata, p[1].zileIntarziere]).toEqual([true, 3])
    expect(p[2].intarziata).toBe(false); expect(p[3].intarziata).toBe(false); expect(p[5].intarziata).toBe(false)
    expect(p[4]).toMatchObject({ livrare: null, intarziata: false })
    expect(r.intarziate).toBe(1)
  })
  it('stadiile în cuvinte; nicio valoare de bani în rezultat chiar dacă rândul ar avea', () => {
    const r = sumarComenziFurnizor([rand(1, 'in_tranzit', { valoare_totala: 99999, moneda: 'EUR', note_interne: 'secret' })], 0, F, AZI)
    expect(r.lista[0].stadiu).toBe('pe drum')
    expect(JSON.stringify(r)).not.toMatch(/99999|EUR|secret/)
    for (const s of CF_CITITE) expect(STADIU_CF[s]).toBeTruthy()
  })
})

describe('cereri de pe șantier', () => {
  const c = (id, status, x = {}) => ({ id, numar_comanda: `CI-${id}`, status, data_termen_estimat: null, created_at: '2026-12-15T08:00:00Z', ...x })
  it('doar cele deschise, cele mai vechi întâi, cu stadiul; finalizatele doar numărate', () => {
    const r = sumarCereri([c(1, 'in_lucru', { created_at: '2026-12-20T08:00:00Z' }), c(2, 'deschis'), c(3, 'finalizata'), c(4, 'anulata'), c(5, 'comandata')], 6, AZI)
    expect(r.deschise.map(x => [x.id, x.stadiu])).toEqual([[2, 'trimisă, neanalizată'], [5, 'comandată'], [1, 'în lucru la achiziții']])
    expect(r.finalizate30).toBe(6)
  })
  it('goală = listă goală (ecranul spune „Nicio cerere deschisă”); termen depășit pe ziua României', () => {
    expect(sumarCereri([], 0, AZI).deschise).toEqual([])
    const r = sumarCereri([c(1, 'in_analiza', { data_termen_estimat: '2026-12-29' }), c(2, 'in_analiza', { data_termen_estimat: AZI })], 0, AZI)
    expect(r.deschise.map(x => [x.depasit, x.zileDepasire])).toEqual([[true, 2], [false, 0]])
  })
})
