// Fila „📈 Dashboard” din Execuție montată în jsdom cu un client Supabase FALS (fără rețea). Date sintetice.
// (1) toate cardurile pe o pagină + „Actualizat la”; (2) eroarea unui card rămâne în cardul lui; (3) schimbarea proiectului în timpul citirii:
// răspunsul vechi e ignorat; (4) reîmprospătare doar cât fila e vizibilă; oprire la demontare; (5) butonul TV doar cu garda rutei /tv/.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
vi.mock('../lib/supabase.js', () => ({ supabase: { from: () => { throw new Error('fără rețea în test') } } }))
import DashboardLucrare from './DashboardLucrare.jsx'
import { clientFals } from './tvClientFals.testutil.js'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
if (!JSDOM) console.warn('[DashboardLucrare.test] SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)')
const dom = JSDOM ? describe : describe.skip

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })
const pauza = (ms) => new Promise(r => setTimeout(r, ms))

const eqv = (st, k) => st.filtre.find(f => f[0] === 'eq' && f[1] === k)?.[2]
// date pe proiect: proiectul 25 / 26 se deosebesc prin numărul comenzii
function raspunsuri(extra = {}) {
  return {
    v_pontaj_personal_santier: { sudori: 3 }, meteo_cache: null,
    rapoarte_zilnice: st => st.filtre.some(f => f[0] === 'lte') ? { data: '2026-12-30', utilaje_snapshot: [] } : null,
    logistica_alimentari: [], executie_tronsoane: [{ id: 1, cod: 'T1', status: 'in_lucru', lungime_planificata_km: 1, nr_suduri_plan: 0, nr_suduri_exec: 0 }],
    'izo_suduri#count': 12, izo_documente_intrare: [], logistica_tipuri_documente: [],
    comenzi_furnizor: st => [{ id: 3, numar_comanda: `CF-P${eqv(st, 'proiect_id')}`, furnizor_id: null, status: 'emisa', data_emitere: '2026-12-20' }],
    comenzi: [], user_module_access: [],
    ...extra,
  }
}

async function monteaza(props, { vizibil = { v: 'visible' } } = {}) {
  const j = new JSDOM('<!doctype html><div id="r" style="width:360px"></div>', { pretendToBeVisual: true, url: 'https://erp.local/executie?proiect=25&tab=dashboard' })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.defineProperty(j.window.document, 'visibilityState', { configurable: true, get: () => vizibil.v })
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const randeaza = async p => { await act(async () => { root.render(<DashboardLucrare {...p} />) }) }
  await randeaza(props)
  const asteapta = async (ms = 0) => { await act(async () => { await pauza(ms); for (let i = 0; i < 50; i++) await Promise.resolve() }) }
  let montat = true
  const demonteaza = () => { if (montat) { montat = false; act(() => root.unmount()) } }
  curata.push(() => { demonteaza(); Object.assign(globalThis, vechi) })
  const doc = j.window.document
  return {
    text: () => doc.body.textContent, q: s => doc.querySelector(s), qa: s => [...doc.querySelectorAll(s)], asteapta, randeaza, demonteaza,
    vizibilitate: async v => { vizibil.v = v; await act(async () => { doc.dispatchEvent(new j.window.Event('visibilitychange')) }) },
  }
}
const P25 = { id: 25, cod_intern: 'TST-25', nume: 'Lucrare test', data_termen: '2027-03-31', site_id: 40 }
const P26 = { id: 26, cod_intern: 'TST-26', nume: 'Altă lucrare test', data_termen: null, site_id: 41 }
const nrIncarcari = c => c.apeluri.filter(a => a.tabel === 'v_pontaj_personal_santier').length

dom('DashboardLucrare — fila din Execuție', () => {
  it('toate cardurile pe o pagină, „Actualizat la”, progres din sudurile numărate', async () => {
    const c = clientFals(raspunsuri())
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(30)
    expect(m.qa('[data-card]').map(x => x.getAttribute('data-card'))).toEqual(['oameni', 'utilaje', 'alerte', 'progres', 'comenzi', 'cereri', 'alimentari', 'vremea', 'raport', 'magazie'])
    expect(m.q('[data-actualizat]').textContent).toMatch(/^Actualizat la \d\d:\d\d$/)
    expect(m.q('[data-card-eroare]')).toBe(null)
    expect(m.q('[data-tronson="1"]').textContent).toContain('12 suduri înregistrate')
    expect(m.q('[data-card="cereri"]').textContent).toContain('Nicio cerere deschisă.')
    expect(m.q('[data-comanda="3"]').textContent).toContain('fără termen de livrare')
    expect(c.apeluri.every(a => a.metoda === 'select')).toBe(true)
  })
  it('eroare pe UN card (comenzile): doar cardul acela arată eroarea, restul au datele; antetul spune ce lipsește', async () => {
    const c = clientFals(raspunsuri({ comenzi_furnizor: { error: { code: '42501' } } }))
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(30)
    expect(m.qa('[data-card-eroare]').map(x => x.getAttribute('data-card-eroare'))).toEqual(['comenzi'])
    expect(m.q('[data-card="oameni"]').textContent).toContain('3')
    expect(m.q('[data-actualizat]').textContent).toContain('nu s-au putut citi: comenzile')
  })
  it('schimbarea proiectului în timpul citirii: răspunsul proiectului vechi e ignorat', async () => {
    let lent = true
    const c = clientFals(raspunsuri(), { intarziere: st => pauza(st.tabel === 'v_pontaj_personal_santier' && eqv(st, 'site_id') === 40 && lent ? 120 : 0) })
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(10)
    await m.randeaza({ proiect: P26, client: c, isOwner: true, reimprospatareMs: 100000 })
    await m.asteapta(400)                                          // ambele citiri se termină (a lui 25 abia acum)
    expect(m.q('[data-dashboard-lucrare]').getAttribute('data-dashboard-lucrare')).toBe('26')
    // dovada că citirea proiectului 25 chiar s-a terminat (a ajuns la comenzi) — și totuși ecranul arată 26
    expect(c.apeluri.some(a => a.tabel === 'comenzi_furnizor' && eqv(a, 'proiect_id') === 25)).toBe(true)
    expect(m.text()).toContain('CF-P26'); expect(m.text()).not.toContain('CF-P25')
    lent = false
  })
  it('reîmprospătare doar cât fila e vizibilă; la revenire, citește imediat dacă a trecut intervalul; demontarea oprește tot', async () => {
    const c = clientFals(raspunsuri())
    const m = await monteaza({ proiect: P25, client: c, isOwner: true, reimprospatareMs: 60 })
    await m.asteapta(20)
    expect(nrIncarcari(c)).toBe(1)
    await m.asteapta(80)
    expect(nrIncarcari(c)).toBeGreaterThanOrEqual(2)               // vizibilă: reîmprospătată
    await m.vizibilitate('hidden')
    const ascuns = nrIncarcari(c)
    await m.asteapta(200)
    expect(nrIncarcari(c)).toBe(ascuns)                            // ascunsă: nimic
    await m.vizibilitate('visible')
    await m.asteapta(10)
    expect(nrIncarcari(c)).toBe(ascuns + 1)                         // revenire după interval: imediat
    m.demonteaza()
    const dupa = nrIncarcari(c)
    await pauza(200)
    expect(nrIncarcari(c)).toBe(dupa)
  })
  it('butonul „Deschide pe televizor”: owner da; cont cu cheia exactă „executie” da; fără ea (sau eroare la citire) nu', async () => {
    const m1 = await monteaza({ proiect: P25, client: clientFals(raspunsuri()), isOwner: true, reimprospatareMs: 100000 })
    await m1.asteapta(20)
    expect(m1.q('[data-buton-tv]').getAttribute('href')).toBe('/tv/25')
    expect(m1.q('[data-buton-tv]').getAttribute('target')).toBe('_blank')
    const cu = clientFals(raspunsuri({ user_module_access: [{ module: 'executie' }] }))
    const m2 = await monteaza({ proiect: P25, client: cu, isOwner: false, reimprospatareMs: 100000 })
    await m2.asteapta(20)
    expect(m2.q('[data-buton-tv]')).not.toBe(null)
    const uma = cu.apeluri.find(a => a.tabel === 'user_module_access')
    expect(uma.filtre).toEqual([['eq', 'profile_id', 'u-test'], ['eq', 'module', 'executie']])
    for (const r of [[], [{ module: 'executie.echipe' }], { error: { code: '500' } }]) {
      const m3 = await monteaza({ proiect: P25, client: clientFals(raspunsuri({ user_module_access: r })), isOwner: false, reimprospatareMs: 100000 })
      await m3.asteapta(20)
      expect(m3.q('[data-buton-tv]')).toBe(null)
    }
  })
})
