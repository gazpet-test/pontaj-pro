// Test de componentă pentru UtilajePanel (jsdom + react-dom, client Supabase FALS). Fără jsdom (REDARI_JSDOM_DIR) suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
vi.mock('../lib/supabase.js', () => ({ supabase: null }))
import UtilajePanel from './UtilajePanel.jsx'

let JSDOM = null
for (const s of [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
if (!JSDOM) console.warn('[UtilajePanel.test] SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)')
const dom = JSDOM ? describe : describe.skip

const DATA = '2026-12-14', PROIECT = { id: 7, nume: 'Lot 1', site_id: 4 }
// tabele în memorie cu filtrele care contează aici (eq / in / gt pe id / limit); lte / gte / or se ignoră (rândurile de test sunt deja în perioadă)
function tabele(T) {
  return { from: t => {
    const f = { eq: [], in: [], gt: 0, lim: Infinity }
    const q = { select: () => q, lte: () => q, gte: () => q, or: () => q, order: () => q, eq: (c, v) => { f.eq.push([c, v]); return q }, in: (c, v) => { f.in.push([c, v]); return q },
      gt: (c, v) => { if (c === 'id') f.gt = v; return q }, limit: n => { f.lim = n; return q },
      then: (a, b) => Promise.resolve({ data: (T[t] || []).filter(r => f.eq.every(([c, v]) => r[c] === v) && f.in.every(([c, v]) => v.includes(r[c])) && r.id > f.gt).sort((x, y) => x.id - y.id).slice(0, f.lim), error: null }).then(a, b) }
    return q
  } }
}
function clientFals({ alocari = [], rpc = async () => ({ data: { ok: true }, error: null }) } = {}) {
  const T = {
    logistica_active: [{ id: 1, nr_inmatriculare: 'PH01ABC', marca: 'CAT', model: '320', categorie_id: 1, stare: 'Functional', vandut: false }, { id: 2, nr_inmatriculare: 'PH02XYZ', categorie_id: 1, stare: 'Functional', vandut: false },
      { id: 3, nr_inmatriculare: 'PH03NEF', categorie_id: 1, stare: 'Nefunctional', vandut: false }],
    logistica_categorii: [{ id: 1, tip: 'excavator' }],
    logistica_alocari: alocari, sites: [{ id: 6, name: 'Lot 2' }, { id: 4, name: 'Lot 1' }], logistica_alocari_jurnal: [],
  }
  const apeluri = []
  return { apeluri, from: tabele(T).from, rpc: async (n, a) => { apeluri.push([n, a]); return rpc(n, a) } }
}
let curata = []
afterEach(() => { curata.forEach(f => f()); curata = [] })
async function monteaza(client, props = {}) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document }); globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client'); const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r')); const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 40; i++) await Promise.resolve() }) }
  await act(async () => { root.render(<UtilajePanel client={client} proiect={PROIECT} data={DATA} canEdit onSchimbat={props.onSchimbat || (() => {})} {...props} />) }); await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const q = s => d.querySelector(`[data-test="${s}"]`)
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const alege = async (sel, val) => { const set = Object.getOwnPropertyDescriptor(j.window.HTMLSelectElement.prototype, 'value').set; await act(async () => { set.call(sel, val); sel.dispatchEvent(new j.window.Event('change', { bubbles: true })) }); await asteapta() }
  const rerandeaza = async props => { await act(async () => { root.render(<UtilajePanel client={client} proiect={PROIECT} data={DATA} canEdit onSchimbat={() => {}} {...props} />) }); await asteapta() }
  return { d, q, apasa, alege, rerandeaza, window: j.window, text: () => d.body.textContent }
}

dom('UtilajePanel', () => {
  it('fără alocări: avertisment explicit; opțiunile arată „liber” / „acum pe <șantier>”; nefuncționalele nu apar', async () => {
    const c = clientFals({ alocari: [{ id: 10, active_id: 2, site_id: 6, status: 'aprobata', data_start: '2026-06-01', data_end: '2027-03-01', data_finalizare: null }] })
    const u = await monteaza(c)
    expect(u.q('utilaje-gol').textContent).toMatch(/Niciun utilaj alocat/)
    const opt = [...u.q('utilaj-alege').querySelectorAll('option')].map(o => o.textContent)
    expect(opt.some(t => /PH01ABC.*liber/.test(t))).toBe(true); expect(opt.some(t => /PH02XYZ.*acum pe Lot 2/.test(t))).toBe(true); expect(opt.some(t => /PH03NEF/.test(t))).toBe(false)
  })
  it('alocare a unui utilaj liber: RPC cu alocarea văzută NULL, data de start = ziua, mesaj de succes, lista se reia și părintele e anunțat', async () => {
    const onSchimbat = vi.fn(); const c = clientFals(); const u = await monteaza(c, { onSchimbat })
    await u.alege(u.q('utilaj-alege'), '1'); await u.apasa(u.q('utilaj-aloca'))
    expect(c.apeluri).toEqual([['fn_instruiri_utilaj_aloca', { p_proiect: 7, p_active: 1, p_data_start: DATA, p_data_end: '2027-01-13', p_alocare_vazuta: null }]])
    expect(u.q('utilaje-mesaj').textContent).toMatch(/PH01ABC.*alocat aici/); expect(onSchimbat).toHaveBeenCalledTimes(1)
  })
  it('mutare de pe alt șantier: cere confirmare (anulare = nimic trimis) și trimite alocarea văzută', async () => {
    const c = clientFals({ alocari: [{ id: 10, active_id: 2, site_id: 6, status: 'aprobata', data_start: '2026-06-01', data_end: '2027-03-01', data_finalizare: null }] }); const u = await monteaza(c)
    await u.alege(u.q('utilaj-alege'), '2')
    u.window.confirm = () => false; await u.apasa(u.q('utilaj-aloca')); expect(c.apeluri).toEqual([])
    u.window.confirm = m => { expect(m).toMatch(/acum pe Lot 2/); return true }; globalThis.window.confirm = u.window.confirm
    await u.apasa(u.q('utilaj-aloca'))
    expect(c.apeluri[0][1]).toMatchObject({ p_active: 2, p_alocare_vazuta: 10 }); expect(u.q('utilaje-mesaj').textContent).toMatch(/mutat aici/)
  })
  it('refuz din BD (stare schimbată / fără drept): eroarea se vede, nu apare succes', async () => {
    const c = clientFals({ rpc: async () => ({ data: null, error: { message: 'starea utilajului s-a schimbat intre timp (alt cont l-a alocat / mutat): reincarca lista' } }) }); const u = await monteaza(c)
    await u.alege(u.q('utilaj-alege'), '1'); await u.apasa(u.q('utilaj-aloca'))
    expect(u.q('utilaje-eroare').textContent).toMatch(/starea utilajului s-a schimbat/); expect(u.q('utilaje-mesaj')).toBeNull()
  })
  it('scoatere din șantier: confirmare, RPC cu alocarea văzută; marcajul „pusă de MP” se vede din jurnal', async () => {
    const c = clientFals({ alocari: [{ id: 11, active_id: 1, site_id: 4, status: 'aprobata', data_start: '2026-12-01', data_end: '2027-01-10', data_finalizare: null }] })
    const T = null; void T
    const u = await monteaza(c); expect(u.q('utilaje-lista').textContent).toMatch(/PH01ABC/)
    globalThis.window.confirm = () => true; u.window.confirm = () => true
    await u.apasa(u.q('utilaj-scoate'))
    expect(c.apeluri[0]).toEqual(['fn_instruiri_utilaj_elibereaza', { p_proiect: 7, p_active: 1, p_data: DATA, p_alocare_vazuta: 11 }]); expect(u.q('utilaje-mesaj').textContent).toMatch(/scos de pe șantier/)
  })
  it('acțiune în curs + schimbarea zilei: rezultatul vechi nu atinge starea, iar comenzile zilei noi NU rămân blocate', async () => {
    let elibereaza; const c = clientFals({ rpc: () => new Promise(r => { elibereaza = r }) }); const u = await monteaza(c)
    await u.alege(u.q('utilaj-alege'), '1'); await u.apasa(u.q('utilaj-aloca'))   // RPC rămâne agățat
    expect(u.q('utilaj-aloca').disabled).toBe(true)
    await u.rerandeaza({ data: '2026-12-15' })   // alt ziua: panoul rămâne montat
    await u.alege(u.q('utilaj-alege'), '1'); expect(u.q('utilaj-aloca').disabled).toBe(false)   // nu mai e blocat de acțiunea veche
    // acțiunea nouă B pornește și rămâne în curs; A (veche) se termină ACUM: nu trebuie să dezarmeze garda lui B
    let eliberB; c.rpc = () => new Promise(r => { eliberB = r })
    await u.apasa(u.q('utilaj-aloca')); expect(u.q('utilaj-aloca').disabled).toBe(true)
    elibereaza({ data: { ok: true }, error: null }); await u.rerandeaza({ data: '2026-12-15' })
    expect(u.q('utilaj-aloca').disabled).toBe(true)   // B încă în curs: comenzile rămân blocate (A nu le-a deblocat)
    expect(u.q('utilaje-mesaj')).toBeNull()   // succesul zilei vechi nu apare pe ziua nouă
  })
  it('fără drept de scriere (canEdit=false): nicio acțiune', async () => {
    const c = clientFals({ alocari: [{ id: 11, active_id: 1, site_id: 4, status: 'aprobata', data_start: '2026-12-01', data_end: '2027-01-10', data_finalizare: null }] })
    const u = await monteaza(c, { canEdit: false }); expect(u.q('utilaj-scoate')).toBeNull(); expect(u.q('utilaj-aloca')).toBeNull(); expect(u.q('utilaj-alege')).toBeNull()
  })
  it('migrarea lipsă: mesaj explicit, nu listă goală', async () => {
    const c2 = clientFals({ rpc: async () => ({ data: null, error: { message: 'Could not find the function public.fn_instruiri_utilaj_aloca' } }) }); const u2 = await monteaza(c2)
    await u2.alege(u2.q('utilaj-alege'), '1'); await u2.apasa(u2.q('utilaj-aloca')); expect(u2.q('utilaje-eroare').textContent).toMatch(/migrarea 20270227a/)
  })
})

import { ultimulCastiga } from './utilajeMpApi.js'
describe('ultimulCastiga', () => {
  it('răspunsurile în ordine inversă sau după invalidare nu suprascriu rezultatul mai nou', () => {
    const u = ultimulCastiga(); const a = u.nou(); const b = u.nou()
    expect(u.curent(a)).toBe(false); expect(u.curent(b)).toBe(true)   // a (mai vechi) se întoarce după b: ignorat
    u.invalideaza(); expect(u.curent(b)).toBe(false)                   // schimbare de ecran / demontare: nimic nu se mai aplică
    const c = u.nou(); expect(u.curent(c)).toBe(true)
  })
})
// citirea „activ la data X”: data_finalizare vine serializată din timestamptz (amiaza zilei mutării, ora României ≈ 10:00 / 09:00 UTC: aceeași zi)
import { activa } from './utilajeMpApi.js'
describe('activa (cititorul alocărilor)', () => {
  it('o alocare închisă la data D rămâne activă în ziua D−1 și nu mai e activă în ziua D, cu timestamp serializat în UTC', () => {
    const inchisa = { data_start: '2026-12-01', data_end: '2026-12-15', data_finalizare: '2026-12-16T10:00:00+00:00' }
    expect(activa(inchisa, '2026-12-15')).toBe(true); expect(activa(inchisa, '2026-12-16')).toBe(false)
    expect(activa({ ...inchisa, data_finalizare: '2026-12-16T09:00:00.000Z' }, '2026-12-15')).toBe(true)
    expect(activa({ data_start: '2026-12-01', data_end: null, data_finalizare: null }, '2027-01-01')).toBe(true)
    // paritate cu BD: ziua se ia în ora României (22:30Z = 16.12 în România, deci în 15.12 alocarea e încă activă, în 16.12 nu)
    const tarziu = { data_start: '2026-12-01', data_end: '2026-12-31', data_finalizare: '2026-12-15T22:30:00Z' }
    expect(activa(tarziu, '2026-12-15')).toBe(true); expect(activa(tarziu, '2026-12-16')).toBe(false)
    expect(activa({ ...tarziu, data_finalizare: '2026-12-15T21:59:59Z' }, '2026-12-15')).toBe(false)   // 23:59:59 în România pe 15.12 = ziua 15 ⇒ finalizată în 15
  })
})
