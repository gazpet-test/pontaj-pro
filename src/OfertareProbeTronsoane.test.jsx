// TKT-2026-0349 — fereastra „Ofertă probe” REALĂ (OfertaModal din Ofertare.jsx) în jsdom, cu un client Supabase FALS (fără rețea):
//   căile de salvare (RPC atomic fn_probe_oferta_salveaza; migrarea lipsă → calea de azi DOAR pentru un tronson; rezultat necunoscut → nicio
//   a doua salvare, L05; neconcordanțe → refuz vizibil, L18) și exportul Excel pe tronsoane. jsdom nu e dependență a proiectului:
//   fără el suita e SĂRITĂ VIZIBIL (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>, ca CatalogDevizPanel.test.jsx).
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const st = vi.hoisted(() => ({ raspuns: {}, cereri: [], rpc: null, excel: null }))
vi.mock('./lib/supabase.js', () => {
  // constructor de cereri: înregistrează (tabel, op, filtre, payload) și întoarce răspunsul configurat pe `tabel:op` (sau `tabel`)
  const from = tabel => {
    const q = { tabel, op: 'select', filtre: [], payload: null, unic: false }
    for (const f of ['select', 'order', 'limit', 'like', 'gt']) q[f] = (...a) => { if (f === 'select' && q.op === 'select') q.coloane = a[0]; return q }
    q.eq = (c, v) => { q.filtre.push(['eq', c, v]); return q }
    q.in = (c, v) => { q.filtre.push(['in', c, v]); return q }
    q.single = () => { q.unic = true; return q }
    q.insert = p => { q.op = 'insert'; q.payload = p; return q }
    q.update = p => { q.op = 'update'; q.payload = p; return q }
    q.then = (res, rej) => {
      st.cereri.push({ tabel, op: q.op, filtre: q.filtre, payload: q.payload, coloane: q.coloane })
      const r = st.raspuns[`${tabel}:${q.op}`] ?? st.raspuns[tabel] ?? { data: q.op === 'select' ? [] : null, error: null }
      return Promise.resolve(typeof r === 'function' ? r(q) : r).then(res, rej)
    }
    return q
  }
  return { supabase: { from, rpc: (nume, params) => { st.cereri.push({ rpc: nume, params }); return Promise.resolve(st.rpc ? st.rpc(nume, params) : { data: 1, error: null }) } } }
})
vi.mock('./OfertareLicitatii.jsx', () => ({ default: () => null }))
vi.mock('./OfertareBiblioteca.jsx', () => ({ default: () => null }))
vi.mock('xlsx-js-style', () => ({
  utils: { aoa_to_sheet: rows => { st.excel = rows; return {} }, book_new: () => ({}), book_append_sheet: () => {} },
  writeFile: () => {},
}))
import { OfertaModal } from './Ofertare.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[OfertareProbeTronsoane.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

// catalogul și calculele (formele din select-urile ecranului)
const CFG = [{ id: 1, cod: 'LMF100', denumire: 'LMF 100', tip_fluid: 'aer', presiune_max_bar: 50, debit_mc_min: 7, tarif_lei_h: 750, spor_pct: 0, categorie_transport: 'V1' }]
const calc = (id, L, P, dn) => ({ id, tip_fluid: 'aer', lungime_m: L, presiune_bar: P, v_conducta_mc: 58.58, durata_proba_h: 5, durata_pistonare_h: 0.42, durata_total_h: 6.3,
  consum_motorina_l: 126, proiect_id: null, config_id: 1, probe_diametre: { dn_label: dn }, probe_configuratii: { denumire: 'LMF 100', tarif_lei_h: 750, categorie_transport: 'V1' },
  executie_proiecte: null })
const OFERTA = { id: 7, calc_id: 101, nr_oferta: 'PP-2026-007', data_oferta: '2026-11-28', client: 'Client Test', localitate: 'Test', distanta_km: 10, transport_lei: 100,
  pistonare_lei: 0, uscare_lei: 0, calibrare_lei: 0, proba_lei: 9000, stat_dispozitie_lei: 0, extra_lei: 0, discount_pct: 0, inc_pistonare: false, inc_uscare: false,
  inc_calibrare: false, status: 'draft', observatii: '' }
const LIPSA_TABEL = { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.probe_oferta_tronsoane' in the schema cache" } }
const LIPSA_RPC = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fn_probe_oferta_salveaza(p_oferta, p_oferta_id, p_tronsoane, p_tronsoane_citite) in the schema cache' } }
const CONTACT_LIPSA = { data: null, error: { code: '42703', message: 'column probe_oferte.client_contact_nume does not exist' } }
const baza = (extra = {}) => Object.assign(st.raspuns, {
  'probe_calcule:select': { data: [calc(101, 1000, 36, 'DN250')], error: null }, probe_diametre: { data: [], error: null }, probe_configuratii: { data: CFG, error: null },
  probe_transport_tarife: { data: [{ categorie: 'V1', denumire: 'Duba', tarif_lei_km: 5, dus_intors: true }], error: null },
  'probe_oferte:select': q => (q.coloane || '').includes('client_contact') ? CONTACT_LIPSA : { data: [], error: null },
  'probe_oferte:update': { data: null, error: null }, ...extra,
})
const doi = { data: [{ oferta_id: 7, calc_id: 101, ordine: 1, eticheta: '10″', probe_calcule: calc(101, 1000, 36, 'DN250') },
  { oferta_id: 7, calc_id: 102, ordine: 2, eticheta: null, probe_calcule: calc(102, 800, 48, 'DN300') }], error: null }

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = []; st.raspuns = {}; st.cereri = []; st.rpc = null; st.excel = null; vi.restoreAllMocks() })

async function monteaza(oferta = OFERTA) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const cb = { onClose: vi.fn(), onSaved: vi.fn(), onError: vi.fn() }
  await act(async () => { root.render(<OfertaModal oferta={oferta} profile={{ id: 'u1', name: 'Coleg' }} {...cb} />) })
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 40; i++) await Promise.resolve() }) }
  await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const d = j.window.document
  const buton = text => [...d.querySelectorAll('button')].find(b => b.textContent.includes(text))
  const apasa = async text => { const b = buton(text); if (!b) throw new Error('lipsește butonul ' + text); await act(async () => { b.click() }); await asteapta() }
  // sub încărcare (suita completă) importurile dinamice (xlsx) întârzie: se așteaptă condiția, cu plafon de 5 s
  const pana = async cond => { for (let i = 0; i < 100 && !cond(); i++) await act(async () => { await new Promise(r => setTimeout(r, 50)) }) }
  return { d, cb, buton, apasa, pana, text: () => d.body.textContent }
}

dom('OfertaModal — salvarea pe tronsoane', () => {
  it('ofertă cu 2 tronsoane: se afișează amândouă; Salvează = UN apel RPC cu ambele calcule, în ordine, și CAS pe lista citită', async () => {
    baza({ 'probe_oferta_tronsoane:select': doi })
    const m = await monteaza()
    expect(m.text()).toContain('Tronson 1')
    expect(m.text()).toContain('Tronson 2')
    expect(m.text()).toContain('DN300')
    await m.apasa('Salvează ofertă')
    const rpc = st.cereri.filter(c => c.rpc)
    expect(rpc).toHaveLength(1)
    expect(rpc[0].rpc).toBe('fn_probe_oferta_salveaza')
    expect(rpc[0].params.p_oferta_id).toBe(7)
    expect(rpc[0].params.p_tronsoane).toEqual([{ calc_id: 101, eticheta: '10″' }, { calc_id: 102, eticheta: null }])
    expect(rpc[0].params.p_tronsoane_citite).toEqual([101, 102])
    expect(rpc[0].params.p_oferta).not.toHaveProperty('calc_id')
    expect(rpc[0].params.p_oferta).not.toHaveProperty('created_by')
    expect(st.cereri.some(c => c.op === 'update' || c.op === 'insert')).toBe(false)   // nimic scris pe lângă RPC
    expect(m.cb.onSaved).toHaveBeenCalledTimes(1)
  })
  it('migrarea neaplicată (tabel + RPC lipsă), ofertă veche cu un tronson: „＋ Tronson” dezactivat; salvarea pe calea de AZI (update cu calc_id)', async () => {
    baza({ 'probe_oferta_tronsoane:select': LIPSA_TABEL })
    st.rpc = () => LIPSA_RPC
    const m = await monteaza()
    expect(m.buton('＋ Tronson').disabled).toBe(true)
    expect(m.text()).toContain('disponibil după actualizarea bazei de date')
    await m.apasa('Salvează ofertă')
    const up = st.cereri.filter(c => c.tabel === 'probe_oferte' && c.op === 'update')
    expect(up).toHaveLength(1)
    expect(up[0].payload).toMatchObject({ calc_id: 101, nr_oferta: 'PP-2026-007', proba_lei: 9000, created_by: 'u1' })
    expect(up[0].filtre).toEqual([['eq', 'id', 7]])
    expect(m.cb.onSaved).toHaveBeenCalledTimes(1)
  })
  it('RPC lipsă dar oferta are 2 tronsoane: NU cade pe calea veche (ar pierde un tronson) — eroare, nimic scris', async () => {
    baza({ 'probe_oferta_tronsoane:select': doi })
    st.rpc = () => LIPSA_RPC
    const m = await monteaza()
    await m.apasa('Salvează ofertă')
    expect(st.cereri.some(c => c.op === 'update' || c.op === 'insert')).toBe(false)
    expect(m.cb.onSaved).not.toHaveBeenCalled()
    expect(m.cb.onError.mock.calls.at(-1)[0]).toMatch(/Lăsați un singur tronson/)
  })
  it('rezultat NECUNOSCUT (rețea): mesaj, butonul Salvează blocat, nicio a doua încercare, nicio cale veche (L05)', async () => {
    baza({ 'probe_oferta_tronsoane:select': doi })
    st.rpc = () => ({ data: null, error: { code: '', message: 'TypeError: Failed to fetch' } })
    const m = await monteaza()
    await m.apasa('Salvează ofertă')
    expect(m.cb.onError.mock.calls.at(-1)[0]).toMatch(/Nu se știe dacă oferta s-a salvat/)
    expect(m.buton('Salvează ofertă').disabled).toBe(true)
    await m.apasa('Salvează ofertă')
    expect(st.cereri.filter(c => c.rpc)).toHaveLength(1)
    expect(st.cereri.some(c => c.op === 'update' || c.op === 'insert')).toBe(false)
    expect(m.cb.onSaved).not.toHaveBeenCalled()
  })
  it('conflict (40001): mesaj de redeschidere, fără onSaved', async () => {
    baza({ 'probe_oferta_tronsoane:select': doi })
    st.rpc = () => ({ data: null, error: { code: '40001', message: 'probe: tronsoanele ofertei s-au schimbat intre timp' } })
    const m = await monteaza()
    await m.apasa('Salvează ofertă')
    expect(m.cb.onError.mock.calls.at(-1)[0]).toMatch(/modificată între timp/)
    expect(m.cb.onSaved).not.toHaveBeenCalled()
  })
  it('neconcordanță (primul tronson ≠ calculul ofertei): problema afișată, salvare și export blocate, niciun RPC (L18)', async () => {
    baza({ 'probe_oferta_tronsoane:select': { data: [{ oferta_id: 7, calc_id: 999, ordine: 1, eticheta: null, probe_calcule: calc(999, 10, 6, 'DN100') }], error: null } })
    const m = await monteaza()
    expect(m.text()).toContain('Primul tronson nu corespunde')
    expect(m.buton('Export Excel').disabled).toBe(true)
    await m.apasa('Salvează ofertă')
    expect(st.cereri.some(c => c.rpc)).toBe(false)
    expect(m.cb.onSaved).not.toHaveBeenCalled()
  })
  it('eroarea la citirea tronsoanelor (alta decât „tabel lipsă”) nu devine „un tronson” (L18)', async () => {
    baza({ 'probe_oferta_tronsoane:select': { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } } })
    const m = await monteaza()
    expect(m.text()).toContain('Tronsoanele ofertei nu s-au putut citi')
    await m.apasa('Salvează ofertă')
    expect(st.cereri.some(c => c.rpc || c.op === 'update')).toBe(false)
  })
  it('ofertă nouă: „＋ Tronson” adaugă al doilea tronson (tabelul există); exportul Excel pe 2 tronsoane are tabelul tronsoanelor', async () => {
    baza({ 'probe_oferta_tronsoane:select': { data: [], error: null } })
    const m = await monteaza({})
    expect(m.text()).not.toContain('Tronson 2')
    await m.apasa('＋ Tronson')
    expect(m.text()).toContain('Tronson 2')
    // ofertă existentă cu 2 tronsoane → export Excel
    curata.splice(0).reverse().forEach(f => f())
    baza({ 'probe_oferta_tronsoane:select': doi })
    const m2 = await monteaza()
    await m2.apasa('Export Excel')
    await m2.pana(() => st.excel)
    const et = (st.excel || []).map(r => r[0]?.v)
    expect(et).toContain('TRONSOANE (2)')
    expect(et).toContain('Transport (o dată pe ofertă)')
  })
})
