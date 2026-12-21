// Ecranul Probe REAL (src/ProbeTerenMobil.jsx) in jsdom, cu clienti Supabase FALSI (fara retea), dupa 20270307b:
//   * citeste DOAR prin RPC-urile fn_probe_teren_* / probe_teren_acces ale clientului primit (niciun .from(), nimic pe clientul global);
//   * raspuns cu alta forma (nu tablou) = eroare vizibila, nu lista goala (L18);
//   * Jakarinos r1 P2: clientul schimbat cat ecranul e deschis -> ecran NOU; raspunsul intarziat al clientului vechi nu ajunge in ecran,
//     iar cererile urmatoare pleaca doar pe clientul nou.
// jsdom nu e dependenta a proiectului: REDARI_JSDOM_DIR=<dir cu jsdom instalat> (altfel suita e sarita vizibil, ca UscareMobil.test.jsx).
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const global = vi.hoisted(() => ({ apeluri: [] }))
vi.mock('./lib/supabase.js', () => ({ supabase: {
  rpc: (...a) => { global.apeluri.push(a[0]); return Promise.resolve({ data: null, error: { message: 'clientul global nu trebuie folosit' } }) },
  from: t => { global.apeluri.push('from:' + t); throw new Error('from interzis') },
  storage: { from: () => { throw new Error('storage global interzis') } },
} }))
import ProbeTerenMobil from './ProbeTerenMobil.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* urmatoarea sursa */ } }
const MOTIV_SARIT = 'SARIT: lipseste jsdom (nu e dependenta a proiectului; ruleaza cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[probeTerenClient.dom.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

const amana = () => { let res; const p = new Promise(r => { res = r }); return { p, res } }
// client fals: raspunsuri pe RPC (functie sau valoare); orice .from() pe tabele = eroare inregistrata
function clientFals(nume, raspunsuri) {
  const st = { rpc: [], from: [] }
  const client = {
    rpc: (fn, a) => {
      st.rpc.push({ fn, a })
      const r = raspunsuri[fn]
      if (r === undefined) return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'rpc neasteptat ' + fn } })
      return Promise.resolve(typeof r === 'function' ? r(a) : { data: r, error: null })
    },
    from: t => { st.from.push(t); throw new Error(nume + ': citire directa din ' + t) },
    storage: { from: () => ({ upload: async () => ({ error: null }), download: async () => ({ error: null }) }) },
  }
  return { client, st }
}

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = []; global.apeluri.length = 0 })

async function monteaza(props, { strict = false } = {}) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document, ss: Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage') }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  const m = new Map()
  Object.defineProperty(globalThis, 'sessionStorage', { value: { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }, configurable: true, writable: true })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 60; i++) await Promise.resolve() }) }
  const el = p => (strict ? <React.StrictMode><ProbeTerenMobil {...p} /></React.StrictMode> : <ProbeTerenMobil {...p} />)
  await act(async () => { root.render(el(props)) })
  await asteapta()
  curata.push(() => {
    act(() => root.unmount())
    Object.assign(globalThis, { window: vechi.window, document: vechi.document })
    if (vechi.ss) Object.defineProperty(globalThis, 'sessionStorage', vechi.ss); else delete globalThis.sessionStorage
  })
  const d = j.window.document
  return {
    d, asteapta,
    randeaza: async p => { await act(async () => { root.render(el(p)) }); await asteapta() },
    optiuni: () => [...d.querySelectorAll('option')].map(o => o.textContent.trim()).filter(t => t !== 'Alege...'),
    text: () => d.body.textContent,
  }
}

const PROFIL = { id: 'u1' }
const DE_BAZA = { probe_teren_acces: true, fn_probe_teren_active: [{ id: 70, cod_intern: 'C-01', marca: 'Kaeser', model: 'M50', nr_inmatriculare: null }] }

dom('ecranul Probe citeste prin RPC-urile clientului primit (20270307b)', () => {
  it('lista de lucrari vine din fn_probe_teren_proiecte; nicio citire directa, nimic pe clientul global', async () => {
    const a = clientFals('A', { ...DE_BAZA, fn_probe_teren_proiecte: [{ id: 50, nume: 'LUCRARE A', cod_intern: 'LA' }] })
    const u = await monteaza({ profile: PROFIL, onBack: () => {}, clientSupabase: a.client })
    expect(u.optiuni()).toEqual(['LA LUCRARE A'])
    expect(a.st.from).toEqual([])
    expect(a.st.rpc.map(r => r.fn)).toEqual(['probe_teren_acces', 'fn_probe_teren_proiecte', 'fn_probe_teren_active'])
    expect(a.st.rpc[0].a).toEqual({ p_scriere: true })
    expect(global.apeluri).toEqual([])
  })
  it('raspuns care nu e tablou = eroare vizibila, nu lista goala', async () => {
    const a = clientFals('A', { ...DE_BAZA, fn_probe_teren_proiecte: { nu: 'tablou' } })
    const u = await monteaza({ profile: PROFIL, onBack: () => {}, clientSupabase: a.client })
    expect(u.d.querySelector('[role="alert"]')?.textContent || '').toContain('Nu s-a putut incarca')
    expect(u.optiuni()).toEqual([])
  })
  it('refuzul accesului (false) = mesajul de drept, fara alte citiri', async () => {
    const a = clientFals('A', { probe_teren_acces: false })
    const u = await monteaza({ profile: PROFIL, onBack: () => {}, clientSupabase: a.client })
    expect(u.text()).toContain('Ai nevoie de drept explicit')
    expect(a.st.rpc.map(r => r.fn)).toEqual(['probe_teren_acces'])
  })
  it('Jakarinos r1 P2: clientul schimbat -> ecran nou; raspunsul intarziat al clientului vechi nu ajunge; cererile pleaca pe cel nou', async () => {
    const intarziat = amana()
    const a = clientFals('A', { ...DE_BAZA, fn_probe_teren_proiecte: () => intarziat.p })
    const b = clientFals('B', { ...DE_BAZA, fn_probe_teren_proiecte: [{ id: 51, nume: 'LUCRARE B', cod_intern: 'LB' }] })
    const u = await monteaza({ profile: PROFIL, onBack: () => {}, clientSupabase: a.client })
    expect(a.st.rpc.map(r => r.fn)).toEqual(['probe_teren_acces', 'fn_probe_teren_proiecte'])   // cererea A porneste si asteapta
    await u.randeaza({ profile: PROFIL, onBack: () => {}, clientSupabase: b.client })
    expect(u.optiuni()).toEqual(['LB LUCRARE B'])
    intarziat.res({ data: [{ id: 50, nume: 'LUCRARE A', cod_intern: 'LA' }], error: null })
    await u.asteapta()
    expect(u.optiuni()).toEqual(['LB LUCRARE B'])                                                  // raspunsul vechi nu intra in ecranul nou
    expect(a.st.rpc.map(r => r.fn)).toEqual(['probe_teren_acces', 'fn_probe_teren_proiecte'])   // nimic nou pe A
    expect(b.st.rpc.map(r => r.fn)).toEqual(['probe_teren_acces', 'fn_probe_teren_proiecte', 'fn_probe_teren_active'])
  })
  it('Jakarinos r2: in React StrictMode (setup -> cleanup -> setup) ecranul se incarca normal (lista de lucrari, fara mesaj fals de drept)', async () => {
    const a = clientFals('A', { ...DE_BAZA, fn_probe_teren_proiecte: [{ id: 50, nume: 'LUCRARE A', cod_intern: 'LA' }] })
    const u = await monteaza({ profile: PROFIL, onBack: () => {}, clientSupabase: a.client }, { strict: true })
    expect(u.optiuni()).toEqual(['LA LUCRARE A'])
    expect(u.text()).not.toContain('Ai nevoie de drept explicit')
    expect(a.st.rpc.map(r => r.fn)).toContain('fn_probe_teren_active')
  })
  it('Jakarinos r2: StrictMode + clientul schimbat cu raspuns intarziat -> doar clientul nou in ecran', async () => {
    const intarziat = amana()
    const a = clientFals('A', { ...DE_BAZA, fn_probe_teren_proiecte: () => intarziat.p })
    const b = clientFals('B', { ...DE_BAZA, fn_probe_teren_proiecte: [{ id: 51, nume: 'LUCRARE B', cod_intern: 'LB' }] })
    const u = await monteaza({ profile: PROFIL, onBack: () => {}, clientSupabase: a.client }, { strict: true })
    await u.randeaza({ profile: PROFIL, onBack: () => {}, clientSupabase: b.client })
    expect(u.optiuni()).toEqual(['LB LUCRARE B'])
    intarziat.res({ data: [{ id: 50, nume: 'LUCRARE A', cod_intern: 'LA' }], error: null })
    await u.asteapta()
    expect(u.optiuni()).toEqual(['LB LUCRARE B'])
    expect(a.st.rpc.some(r => r.fn === 'fn_probe_teren_active')).toBe(false)
  })
  it('control: acelasi client la re-randare -> acelasi ecran (fara citiri noi)', async () => {
    const a = clientFals('A', { ...DE_BAZA, fn_probe_teren_proiecte: [{ id: 50, nume: 'LUCRARE A', cod_intern: 'LA' }] })
    const u = await monteaza({ profile: PROFIL, onBack: () => {}, clientSupabase: a.client })
    await u.randeaza({ profile: PROFIL, onBack: () => {}, clientSupabase: a.client })
    expect(a.st.rpc.length).toBe(3)
    expect(u.optiuni()).toEqual(['LA LUCRARE A'])
  })
})
