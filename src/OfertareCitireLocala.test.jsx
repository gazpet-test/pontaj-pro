// „🖨️ Citire locală (scanate)” (20270310a, Faza 2): componenta reală cu react-dom în jsdom, client Supabase FALS cu plafonul max-rows
// (src/lib/supabaseFalsPlafon.js) + RPC-uri înregistrate. Așteptări din brief / BD (nu din codul testat): toate cererile licitației, și peste
// 1000 (L23); tabelele lipsă (migrarea neaplicată) = secțiunea nu apare; altă eroare = afișată, nu „nimic” (L18); „Anulează” doar pe o cerere
// vie blocată, cu id-ul ei; „Oprește verificarea automată” cheamă RPC-ul pe licitație; eroarea serverului se arată.
// jsdom nu e dependență a proiectului: fără el suita e SĂRITĂ VIZIBIL (REDARI_JSDOM_DIR=<dir jsdom>).
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const st = vi.hoisted(() => ({ tabele: {}, cereri: [], erori: {}, rpc: [], rpcRasp: {} }))
vi.mock('./lib/supabase.js', async () => {
  const { creeazaClientFals } = await import('./lib/supabaseFalsPlafon.js')
  const c = creeazaClientFals(st)
  return { supabase: { ...c, rpc: (nume, a) => { st.rpc.push([nume, a]); return Promise.resolve(st.rpcRasp[nume] || { data: { ok: true }, error: null }) } } }
})
import OfertareCitireLocala from './OfertareCitireLocala.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[OfertareCitireLocala.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip

const LIC = 103
let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = []; Object.assign(st, { tabele: {}, cereri: [], erori: {}, rpc: [], rpcRasp: {} }); vi.restoreAllMocks() })

async function monteaza(docs = [], onTerminata = undefined) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  j.window.confirm = () => true
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const toast = vi.fn()
  const astepta = async () => { await act(async () => { for (let i = 0; i < 80; i++) await Promise.resolve() }) }
  await act(async () => { root.render(<OfertareCitireLocala licitatieId={LIC} docs={docs} reloadKey={1} showToast={toast} onTerminata={onTerminata} />) })
  await astepta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const buton = t => [...j.window.document.querySelectorAll('button')].find(b => b.textContent.includes(t))
  const clic = async b => { await act(async () => { b.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await astepta() }
  const randeaza = async (lic, rk = 1) => { await act(async () => { root.render(<OfertareCitireLocala licitatieId={lic} docs={docs} reloadKey={rk} showToast={toast} onTerminata={onTerminata} />) }); await astepta() }
  return { d: j.window.document, toast, buton, clic, randeaza, astepta }
}
const acumIso = ms => new Date(Date.now() + ms).toISOString()

dom('Citire locală (scanate) — ecranul', () => {
  it('(#1486 r8) o cerere care trece din „vie” în „scrisă” cere reîncărcarea listei de documente (o dată, doar pe aceeași licitație)', async () => {
    st.tabele.ofertare_ocrl_cereri = [{ id: 1, licitatie_id: LIC, document_id: 7001, stare: 'preluata', preluari: 1, heartbeat_la: acumIso(-60_000) }]
    const terminata = vi.fn()
    const { randeaza } = await monteaza([], terminata)
    expect(terminata).not.toHaveBeenCalled()
    st.tabele.ofertare_ocrl_cereri[0].stare = 'scrisa'
    await randeaza(LIC, 2)
    expect(terminata).toHaveBeenCalledTimes(1)
    await randeaza(LIC, 3)
    expect(terminata).toHaveBeenCalledTimes(1)
    // altă licitație, cu propriile cereri: nicio „terminare” moștenită
    st.tabele.ofertare_ocrl_cereri.push({ id: 2, licitatie_id: 104, document_id: 7002, stare: 'scrisa', preluari: 1 })
    await randeaza(104, 4)
    expect(terminata).toHaveBeenCalledTimes(1)
  })
  it('(#1486 r7) răspunsul întârziat al „Oprește” pe licitația A nu ascunde licitația B, afișată între timp', async () => {
    st.tabele.ofertare_ocrl_plafon = [{ licitatie_id: LIC, plafon_usd: 25, rezervat_usd: 0, consumat_usd: 0, activ: true },
      { licitatie_id: 104, plafon_usd: 10, rezervat_usd: 0, consumat_usd: 1, activ: true }]
    let rezolva
    st.rpcRasp.fn_ofertare_ocrl_plafon_opreste = new Promise(r => { rezolva = r })
    const { d, toast, buton, clic, randeaza, astepta } = await monteaza()
    expect(d.body.textContent).toMatch(/plafon 25,00 USD/)
    await clic(buton('Oprește verificarea automată'))
    await randeaza(104)
    expect(d.body.textContent).toMatch(/plafon 10,00 USD/)
    rezolva({ data: { oprite: 1 }, error: null })
    await astepta()
    expect(d.body.textContent).toMatch(/plafon 10,00 USD/)
    expect(toast).not.toHaveBeenCalled()
    expect(buton('Oprește verificarea automată').disabled).toBe(false)
  })
  it('tabelele lipsă (migrarea neaplicată) = secțiunea NU apare', async () => {
    st.erori = { ofertare_ocrl_cereri: { code: '42P01', message: 'nu există' }, ofertare_ocrl_plafon: { code: 'PGRST205', message: 'nu există' } }
    const { d } = await monteaza()
    expect(d.body.textContent).not.toMatch(/Citire locală/)
  })
  it('altă eroare la citire = afișată (nu „nicio cerere”)', async () => {
    st.erori = { ofertare_ocrl_cereri: { code: '42501', message: 'permission denied for table' } }
    const { d } = await monteaza()
    expect(d.body.textContent).toMatch(/starea nu s-a putut încărca — permission denied for table/)
  })
  it('1.200 de documente scanate (peste plafonul de 1000) = toate numărate; plafonul afișat', async () => {
    st.tabele.ofertare_ocrl_cereri = Array.from({ length: 1200 }, (_, i) => ({ id: i + 1, licitatie_id: LIC, document_id: 5000 + i, stare: 'scrisa', preluari: 1 }))
      .concat([{ id: 9000, licitatie_id: 999, document_id: 1, stare: 'ceruta', preluari: 0 }])
    st.tabele.ofertare_ocrl_plafon = [{ licitatie_id: LIC, plafon_usd: 25, rezervat_usd: 0.26, consumat_usd: 3.5, activ: true }]
    const { d } = await monteaza([{ id: 5000, nume_original: 'cs/Fisa de date.pdf' }])
    expect(d.body.textContent).toMatch(/0 în lucru · 1200 documente/)
    expect(d.body.textContent).toMatch(/plafon 25,00 USD · rezervat 0,26 · consumat 3,50 · verificarea automată e activă/)
    expect(d.body.textContent).toMatch(/Fisa de date\.pdf/)
    expect(d.body.textContent).not.toMatch(/Claude/)
  })
  it('„Anulează” doar pe cererea vie BLOCATĂ, cu id-ul ei; eroarea serverului se arată', async () => {
    st.tabele.ofertare_ocrl_cereri = [
      { id: 11, licitatie_id: LIC, document_id: 1, stare: 'preluata', preluari: 2, faza: 'citire', lease_pana: acumIso(-60_000), heartbeat_la: acumIso(-3 * 3600_000) },
      { id: 12, licitatie_id: LIC, document_id: 2, stare: 'preluata', preluari: 1, faza: 'arbitraj', lease_pana: acumIso(3600_000), heartbeat_la: acumIso(-60_000) },
      { id: 13, licitatie_id: LIC, document_id: 3, stare: 'esuata', preluari: 5, motiv: 'PDF ilizibil' },
    ]
    const { d, buton, clic } = await monteaza([{ id: 1, nume_original: 'a.pdf' }, { id: 2, nume_original: 'b.pdf' }, { id: 3, nume_original: 'c.pdf' }])
    const anulari = [...d.querySelectorAll('button')].filter(b => b.textContent === 'Anulează')
    expect(anulari.length).toBe(1)
    expect(d.body.textContent).toMatch(/BLOCATĂ/); expect(d.body.textContent).toMatch(/verificarea diferențelor/); expect(d.body.textContent).toMatch(/PDF ilizibil/)
    st.rpcRasp.fn_ofertare_ocrl_anuleaza = { data: null, error: { code: '42501', message: 'Cerere inexistenta sau fara drept de anulare' } }
    await clic(buton('Anulează'))
    expect(st.rpc).toEqual([['fn_ofertare_ocrl_anuleaza', { p_cerere_id: 11 }]])
    expect(d.body.textContent).toMatch(/Anularea nu s-a făcut: Cerere inexistenta sau fara drept de anulare/)
  })
  it('„Oprește verificarea automată” = RPC-ul pe licitație; butonul lipsește când e deja oprită', async () => {
    st.tabele.ofertare_ocrl_cereri = [{ id: 1, licitatie_id: LIC, document_id: 1, stare: 'ceruta', preluari: 0 }]
    st.tabele.ofertare_ocrl_plafon = [{ licitatie_id: LIC, plafon_usd: 10, rezervat_usd: 0, consumat_usd: 0, activ: true }]
    const { buton, clic, toast } = await monteaza()
    st.rpcRasp.fn_ofertare_ocrl_plafon_opreste = { data: { ok: true, oprite: 1 }, error: null }
    await clic(buton('Oprește verificarea automată'))
    expect(st.rpc).toEqual([['fn_ofertare_ocrl_plafon_opreste', { p_licitatie_id: LIC }]])
    expect(toast).toHaveBeenCalledWith('Verificarea automată a fost oprită', 'ok')
    st.tabele.ofertare_ocrl_plafon[0].activ = false
    const m2 = await monteaza()
    expect(m2.buton('Oprește verificarea automată')).toBeUndefined()
    expect(m2.d.body.textContent).toMatch(/verificarea automată e OPRITĂ/)
  })
})
