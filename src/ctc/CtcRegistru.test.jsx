// Test de componentă (CTC S0b, Jakarinos ecran r2 P1): fila „🔢 Registru” montată cu react-dom în jsdom, cu un client Supabase FALS (fără rețea).
// Scenariul: sesiunea trece de la contul A la contul B FĂRĂ demontarea componentei — (1) înaintea evenimentului de autentificare, o retrimitere a
// intenției lui A nu pleacă (controlerul verifică contul sesiunii înaintea apelului); (2) după eveniment, B nu vede intenția lui A, iar urma ei rămâne.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const fals = vi.hoisted(() => ({ cont: 'cont-A', ascultatori: [], rpc: [] }))
vi.mock('../lib/supabase.js', () => {
  const OPT = {
    stari: ['ciorna', 'tiparit', 'semnat', 'in_carte', 'anulat'], roluri: ['ctc', 'sef_santier'], politici_emitere: ['serie_pe_tip_proiect', 'fara_numar'],
    tipuri_dezactivate: ['decizie'], pozitii_tip: { p2_pvla: 'pvla' },
    tranzitii: { ciorna: ['tiparit', 'anulat'], tiparit: ['semnat', 'anulat'], semnat: ['in_carte', 'anulat'], in_carte: ['anulat'], anulat: [] },
  }
  const constructor = () => {
    const q = { select: () => q, eq: () => q, order: () => q, limit: () => q, gt: () => q, in: () => q, then: (a, b) => Promise.resolve({ data: [], error: null }).then(a, b) }
    return q
  }
  return { supabase: {
    auth: {
      getSession: async () => ({ data: { session: fals.cont ? { user: { id: fals.cont } } : null }, error: null }),
      onAuthStateChange: (f) => { fals.ascultatori.push(f); return { data: { subscription: { unsubscribe: () => { fals.ascultatori = fals.ascultatori.filter(x => x !== f) } } } } },
    },
    rpc: async (nume, args) => {
      fals.rpc.push([nume, args])
      if (nume === 'fn_ctc_registru_optiuni') return { data: OPT, error: null, status: 200 }
      if (nume === 'fn_ctc_drept') return { data: true, error: null, status: 200 }
      return { data: null, error: { message: 'Failed to fetch' }, status: 0 }
    },
    from: () => constructor(),
  } }
})
import CtcRegistru from './CtcRegistru.jsx'
import { PREFIX_INTENTIE } from './ctcRegistru.js'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcRegistru.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} — ${MOTIV_SARIT}`)

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })

async function monteaza(element, pregateste) {
  // localStorage cere o origine reală în jsdom
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true, url: 'https://erp.local/' })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  pregateste?.(j.window.localStorage)
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 40; i++) await Promise.resolve() }) }
  await act(async () => { root.render(element) })
  await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const butoane = text => [...d.querySelectorAll('button')].filter(x => x.textContent.includes(text))
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const eveniment = async (cont) => { await act(async () => { fals.ascultatori.forEach(f => f('SIGNED_IN', cont ? { user: { id: cont } } : null)) }); await asteapta() }
  return { j, d, butoane, apasa, eveniment, asteapta }
}

const INTENTIE_A = { cheie: 'kA', operatie: 'emite', carte: 7, cont: 'cont-A', la: '2026-12-02T09:00:00.000Z',
  payload: { pozitie_cod: 'p2_pvla', unitate: null, roluri_extra: [], tipareste: true } }

dom('CtcRegistru: schimbarea contului fără demontare (Jakarinos ecran r2 P1)', () => {
  it(numeDom('A → B: retrimiterea lui A nu pleacă sub sesiunea lui B; după eveniment B nu vede intenția lui A, care rămâne a lui A'), async () => {
    fals.cont = 'cont-A'; fals.rpc = []; fals.ascultatori = []
    const toast = []
    let ls = null
    const m = await monteaza(<CtcRegistru carte={{ id: 7 }} activa={null} pozitii={[]} unitati={[]} showToast={(t, tip) => toast.push([tip || 'ok', t])} />,
      (s) => { ls = s; s.setItem(PREFIX_INTENTIE + 'kA', JSON.stringify(INTENTIE_A)) })
    expect(m.d.body.textContent).toContain('Acțiuni de lămurit')
    expect(m.butoane('Retrimite identic').length).toBe(1)
    expect(fals.ascultatori.length).toBe(1)

    // sesiunea trece pe B (alt tab), evenimentul încă n-a ajuns: retrimiterea e refuzată local, fără apel
    fals.cont = 'cont-B'
    await m.apasa(m.butoane('Retrimite identic')[0])
    expect(fals.rpc.filter(([n]) => n === 'fn_ctc_registru_emite')).toEqual([])
    expect(toast.some(([, t]) => /Sesiunea s-a schimbat/.test(t))).toBe(true)

    // evenimentul ajunge: controler nou pentru B (fără intenția lui A); urma lui A rămâne neatinsă
    await m.eveniment('cont-B')
    expect(m.d.body.textContent).not.toContain('Acțiuni de lămurit')
    expect(m.butoane('Retrimite identic').length).toBe(0)
    expect(JSON.parse(ls.getItem(PREFIX_INTENTIE + 'kA'))).toMatchObject({ cont: 'cont-A', cheie: 'kA' })
    expect(JSON.parse(ls.getItem(PREFIX_INTENTIE + 'kA')).abandonata).toBe(undefined)

    // înapoi pe A: intenția reapare (aceeași cheie)
    fals.cont = 'cont-A'
    await m.eveniment('cont-A')
    expect(m.butoane('Retrimite identic').length).toBe(1)
    expect(fals.rpc.filter(([n]) => n === 'fn_ctc_registru_emite')).toEqual([])
  })
  it(numeDom('browser fără Web Locks: retrimiterea nu pleacă, „Renunță” nu modifică nimic, mesajul spune de ce'), async () => {
    fals.cont = 'cont-A'; fals.rpc = []; fals.ascultatori = []
    const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true })
    curata.push(() => { if (nav) Object.defineProperty(globalThis, 'navigator', nav); else delete globalThis.navigator })
    const toast = []
    let ls = null
    const m = await monteaza(<CtcRegistru carte={{ id: 7 }} activa={null} pozitii={[]} unitati={[]} showToast={(t, tip) => toast.push([tip || 'ok', t])} />,
      (s) => { ls = s; s.setItem(PREFIX_INTENTIE + 'kA', JSON.stringify(INTENTIE_A)) })
    await m.apasa(m.butoane('Retrimite identic')[0])
    expect(fals.rpc.filter(([n]) => n === 'fn_ctc_registru_emite')).toEqual([])
    expect(toast.some(([, t]) => /Web Locks/.test(t))).toBe(true)
    await m.apasa(m.butoane('Renunță')[0])
    expect(JSON.parse(ls.getItem(PREFIX_INTENTIE + 'kA')).abandonata).toBe(undefined)
  })
})
