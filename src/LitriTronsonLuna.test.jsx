// Raportul „Litri pe tronson / lună” (react-dom în jsdom): luna curentă din România, filtrele trimise la server, rândurile „nu știu” /
// „necompletat” separate, eroarea vizibilă (nu tabel gol), vederea lipsă = notă. Client Supabase fals; valori așteptate scrise de mână (L25).
import React from 'react'
import { afterEach, describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
import { lunaCurentaRo } from './LitriTronsonLuna.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
if (!JSDOM) console.warn('[LitriTronsonLuna.test] SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)')
const dom = JSDOM ? describe : describe.skip

describe('lunaCurentaRo', () => {
  it('ziua din România, nu UTC: 31.12 23:30 UTC = ianuarie la București', () => {
    expect(lunaCurentaRo(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01')
    expect(lunaCurentaRo(new Date('2026-11-30T21:59:00Z'))).toBe('2026-11')
  })
})

const G = { muted: '#888', text: '#fff', red: '#f00', orange: '#fa0', yellow: '#ff0', border: '#333' }
const S = { card: {}, input: {} }
const HARTA = new Map([[11, { id: 11, site_id: 4, cod: 'T1', denumire: 'Prunișor', ordine: 1 }], [12, { id: 12, site_id: 4, cod: 'T2', denumire: 'Jupa', ordine: 2 }]])
const SITES = [{ id: 4, name: 'Lot 1' }]

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })

async function monteaza(raspuns) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const cereri = []
  const supabase = {
    from(t) {
      const c = { t, eq: [] }; cereri.push(c)
      const q = { select() { return q }, eq(k, v) { c.eq.push([k, v]); return q }, order() { return q }, limit() { return Promise.resolve(raspuns) } }
      return q
    },
  }
  const { default: LitriTronsonLuna } = await import('./LitriTronsonLuna.jsx')
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  await act(async () => { root.render(<LitriTronsonLuna supabase={supabase} sites={SITES} harta={HARTA} G={G} S={S} />) })
  await act(async () => { for (let k = 0; k < 20; k++) await Promise.resolve() })
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  return { text: () => j.window.document.body.textContent, cereri, d: j.window.document }
}

dom('LitriTronsonLuna', () => {
  it('rândurile: tronsoanele, apoi „nu știu” și „necompletat” separate; filtrul pe luna curentă (România)', async () => {
    const p = await monteaza({ data: [
      { luna: '2026-12-01', site_id: 4, tronson_id: null, stare: 'necompletat', litri: 40, nr_alimentari: 2 },
      { luna: '2026-12-01', site_id: 4, tronson_id: 12, stare: 'tronson', litri: 100.5, nr_alimentari: 3 },
      { luna: '2026-12-01', site_id: 4, tronson_id: null, stare: 'nu_stiu', litri: 10, nr_alimentari: 1 },
    ], error: null })
    expect(p.cereri[0].t).toBe('v_logistica_litri_tronson_luna')
    expect(p.cereri[0].eq).toEqual([['luna', `${lunaCurentaRo()}-01`]])
    const randuri = [...p.d.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent))
    expect(randuri).toEqual([['T2 — Jupa', '100,5 L', '3'], ['Nu știu (ales de șofer)', '10,0 L', '1'], ['Necompletat', '40,0 L', '2']])
    expect(p.text()).toMatch(/Lot 1 · 150,5 L · 6 alimentări/)
  })
  it('eroarea de citire = mesaj vizibil, nu tabel gol', async () => {
    const p = await monteaza({ data: null, error: { code: '', message: 'Failed to fetch' } })
    expect(p.text()).toMatch(/Raportul nu s-a putut încărca: Failed to fetch/)
    expect(p.d.querySelectorAll('tbody tr').length).toBe(0)
  })
  it('vederea lipsă (migrarea neaplicată) = notă, nu eroare', async () => {
    const p = await monteaza({ data: null, error: { code: '42P01', message: 'relation does not exist' } })
    expect(p.text()).toMatch(/nu e încă disponibil/)
  })
  it('un rând cu stare necunoscută = eroare vizibilă', async () => {
    const p = await monteaza({ data: [{ luna: '2026-12-01', site_id: 4, tronson_id: null, stare: 'altceva', litri: 1, nr_alimentari: 1 }], error: null })
    expect(p.text()).toMatch(/Raportul nu s-a putut încărca: raport: stare necunoscută/)
  })
})
