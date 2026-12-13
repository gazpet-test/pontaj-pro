// Test de componentă pentru LogisticaAlocari (jsdom + react-dom, client Supabase FALS). Fără jsdom (REDARI_JSDOM_DIR) suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
vi.mock('../lib/supabase.js', () => ({ supabase: null }))
import LogisticaAlocari from './LogisticaAlocari.jsx'

let JSDOM = null
for (const s of [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
if (!JSDOM) console.warn('[LogisticaAlocari.test] SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)')
const dom = JSDOM ? describe : describe.skip

const AZI = '2026-12-14'
// tabele în memorie cu filtrele care contează (eq / in / gt pe id / limit); lte / lt / gte / or se ignoră (rândurile de test sunt deja în perioadă)
function tabele(T) {
  return { from: t => {
    const f = { eq: [], in: [], gt: 0, lim: Infinity }
    const q = { select: () => q, lte: () => q, lt: () => q, gte: () => q, or: () => q, order: () => q, eq: (c, v) => { f.eq.push([c, v]); return q }, in: (c, v) => { f.in.push([c, v]); return q },
      gt: (c, v) => { if (c === 'id') f.gt = v; return q }, limit: n => { f.lim = n; return q },
      then: (a, b) => Promise.resolve({ data: (T[t] || []).filter(r => f.eq.every(([c, v]) => r[c] === v) && f.in.every(([c, v]) => v.includes(r[c])) && r.id > f.gt).sort((x, y) => x.id - y.id).slice(0, f.lim), error: null }).then(a, b) }
    return q
  } }
}
function clientFals({ rpc = async () => ({ data: { ok: true }, error: null }), jurnal = [], alocari = null } = {}) {
  const T = {
    logistica_active: [{ id: 1, nr_inmatriculare: 'PH01ABC', categorie_id: 1, stare: 'Functional', vandut: false }, { id: 2, nr_inmatriculare: 'PH02XYZ', categorie_id: 1, stare: 'Functional', vandut: false }, { id: 3, nr_inmatriculare: 'PH03LIB', categorie_id: 1, stare: 'Functional', vandut: false }],
    logistica_categorii: [{ id: 1, tip: 'excavator' }], sites: [{ id: 4, name: 'Lot 1' }, { id: 6, name: 'Lot 2' }],
    logistica_alocari: alocari || [{ id: 10, active_id: 1, site_id: 4, status: 'aprobata', data_start: '2026-06-01', data_end: '2027-01-10', data_finalizare: null }, { id: 12, active_id: 1, site_id: 4, status: 'aprobata', data_start: '2026-01-01', data_end: '2026-08-27', data_finalizare: null }, { id: 11, active_id: 2, site_id: 6, status: 'aprobata', data_start: '2026-06-01', data_end: '2027-03-01', data_finalizare: null }],
    logistica_alocari_jurnal: jurnal,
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
  await act(async () => { root.render(<LogisticaAlocari client={client} canEdit azi={AZI} {...props} />) }); await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const q = s => d.querySelector(`[data-test="${s}"]`); const qa = s => [...d.querySelectorAll(`[data-test="${s}"]`)]
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const alege = async (sel, val) => { const set = Object.getOwnPropertyDescriptor(j.window.HTMLSelectElement.prototype, 'value').set; await act(async () => { set.call(sel, val); sel.dispatchEvent(new j.window.Event('change', { bubbles: true })) }); await asteapta() }
  return { d, q, qa, apasa, alege, window: j.window, text: () => d.body.textContent }
}

dom('LogisticaAlocari', () => {
  it('listează alocările cu utilaj / șantier / perioadă și marcajul „pusă de MP” din jurnal', async () => {
    const c = clientFals({ jurnal: [{ id: 1, alocare_id: 11, actiune: 'aloca', sursa: 'mp', de_nume: 'POPESCU MP', la: '2026-12-13T08:00:00Z' }] }); const u = await monteaza(c)
    expect(u.qa('alocari-rand').length).toBe(2); expect(u.text()).toMatch(/PH01ABC/); expect(u.text()).toMatch(/Lot 2/)
    expect(u.q('alocari-pusa').textContent).toMatch(/pusă de MP: POPESCU MP, 13\.12\.2026/)
  })
  it('mod „expirate”: doar alocările cu sfârșit înainte de data aleasă (cele 84 de prelungit)', async () => {
    const c = clientFals(); const u = await monteaza(c); await u.alege(u.q('alocari-mod'), 'expirate')
    expect(u.qa('alocari-rand').length).toBe(1); expect(u.text()).toMatch(/27\.08\.2026/)
  })
  it('„doar puse de MP” filtrează lista', async () => {
    const c = clientFals({ jurnal: [{ id: 1, alocare_id: 11, actiune: 'aloca', sursa: 'mp', de_nume: 'POPESCU MP', la: '2026-12-13T08:00:00Z' }] }); const u = await monteaza(c)
    await u.apasa(u.q('alocari-doar-mp')); expect(u.qa('alocari-rand').length).toBe(1)
  })
  it('prelungire în masă: bifezi, confirmi, RPC cu toate id-urile și data nouă; mesaj de succes', async () => {
    const c = clientFals(); const u = await monteaza(c); u.window.confirm = () => true; globalThis.window.confirm = u.window.confirm
    await u.apasa(u.q('alocari-toate'))
    await u.apasa(u.q('alocari-prelungeste'))
    expect(c.apeluri[0]).toEqual(['fn_logistica_alocari_prelungeste', { p_alocari: [10, 11], p_data_end: '2027-02-12' }]); expect(u.q('alocari-mesaj').textContent).toMatch(/2 alocări prelungite/)
  })
  it('garda rămâne până se termină reîncărcarea listei de după scriere: o a doua acțiune pe rândurile vechi nu pornește', async () => {
    const c = clientFals(); const f = c.from; let tine = false
    c.from = t => { if (tine && t === 'logistica_alocari') { const q = { select: () => q, eq: () => q, lte: () => q, lt: () => q, gte: () => q, or: () => q, order: () => q, in: () => q, gt: () => q, limit: () => q, then: () => new Promise(() => {}) }; return q } return f(t) }
    const u = await monteaza(c); u.window.confirm = () => true; globalThis.window.confirm = u.window.confirm
    await u.apasa(u.qa('alocari-bifa')[0]); tine = true
    await u.apasa(u.q('alocari-prelungeste'))   // RPC reușește, reîncărcarea rămâne în așteptare
    expect(c.apeluri.length).toBe(1); expect(u.q('alocari-prelungeste').disabled).toBe(true)
    await u.apasa(u.q('alocari-prelungeste')); await u.apasa(u.qa('alocari-anuleaza')[0] || u.q('alocari-prelungeste'))
    expect(c.apeluri.length).toBe(1)   // nicio a doua acțiune cât timp lista nu s-a reîncărcat
  })
  it('„selectează toate” nu depășește limita de 200 pe lot a RPC-ului', async () => {
    const mari = [...Array(250)].map((_, i) => ({ id: i + 100, active_id: 1, site_id: 4, status: 'aprobata', data_start: '2026-06-01', data_end: '2027-02-01', data_finalizare: null }))
    const u = await monteaza(clientFals({ alocari: mari }))
    await u.apasa(u.q('alocari-toate')); expect(u.q('alocari-nr-bifate').textContent).toMatch(/^200 bifate/)
  })
  it('refuz din BD (suprapunere / fără drept): eroarea rămâne vizibilă, fără mesaj de succes', async () => {
    const c = clientFals({ rpc: async () => ({ data: null, error: { message: 'alocarea 10: prelungirea se suprapune cu alocarile {5} ale aceluiasi utilaj' } }) }); const u = await monteaza(c)
    u.window.confirm = () => true; globalThis.window.confirm = u.window.confirm
    await u.apasa(u.qa('alocari-bifa')[0]); await u.apasa(u.q('alocari-prelungeste'))
    expect(u.q('alocari-eroare').textContent).toMatch(/se suprapune/); expect(u.q('alocari-mesaj')).toBeNull()
  })
  it('anulare cere motiv (min. 3 caractere) și îl trimite; închidere cere data', async () => {
    const c = clientFals(); const u = await monteaza(c)
    u.window.prompt = () => 'ab'; globalThis.window.prompt = u.window.prompt
    await u.apasa(u.qa('alocari-anuleaza')[0]); expect(c.apeluri).toEqual([]); expect(u.q('alocari-eroare').textContent).toMatch(/cel puțin 3/)
    u.window.prompt = () => 'introdusă greșit'; globalThis.window.prompt = u.window.prompt
    await u.apasa(u.qa('alocari-anuleaza')[0]); expect(c.apeluri[0]).toEqual(['fn_logistica_alocari_anuleaza', { p_alocare: 10, p_motiv: 'introdusă greșit' }])
  })
  it('schimbarea filtrului în timpul unei acțiuni NU deblochează comenzile; rezultatul scrierii se vede după ce se termină', async () => {
    let termina; const c = clientFals({ rpc: () => new Promise(r => { termina = r }) }); const u = await monteaza(c)
    u.window.prompt = () => 'introdusă greșit'; globalThis.window.prompt = u.window.prompt
    await u.apasa(u.qa('alocari-anuleaza')[0])   // RPC agățat
    await u.alege(u.q('alocari-mod'), 'toate')
    expect(u.qa('alocari-anuleaza')[0].disabled).toBe(true)
    termina({ data: { ok: true }, error: null }); await u.apasa(u.q('alocari-doar-mp')); await u.apasa(u.q('alocari-doar-mp'))
    expect(u.q('alocari-mesaj').textContent).toMatch(/a fost anulată/)
    expect(u.qa('alocari-rand').length).toBe(3)   // lista corespunde filtrului CURENT („toate nefinalizate”), nu celui de la pornirea acțiunii (active: 2)
  })
  it('alocare / mutare: citește alocarea curentă (alocarea văzută), cere confirmare pentru mutare și o trimite', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.alege(u.q('alocari-utilaj'), '2'); await u.alege(u.q('alocari-site-nou'), '4')
    u.window.confirm = m => { expect(m).toMatch(/acum pe Lot 2/); return true }; globalThis.window.confirm = u.window.confirm
    await u.apasa(u.q('alocari-aloca'))
    expect(c.apeluri[0]).toEqual(['fn_logistica_alocari_aloca', { p_active: 2, p_site: 4, p_data_start: AZI, p_data_end: '2027-02-12', p_alocare_vazuta: 11 }])
  })
  it('alocare nouă (utilaj liber) cere confirmare: refuzată = nicio scriere; acceptată = RPC fără alocare văzută', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.alege(u.q('alocari-utilaj'), '3'); await u.alege(u.q('alocari-site-nou'), '6')
    let intrebari = []; u.window.confirm = m => { intrebari.push(m); return false }; globalThis.window.confirm = u.window.confirm
    await u.apasa(u.q('alocari-aloca')); expect(c.apeluri).toEqual([]); expect(intrebari[0]).toMatch(/Aloci utilajul PH03LIB pe Lot 2/)
    u.window.confirm = () => true; globalThis.window.confirm = u.window.confirm
    await u.apasa(u.q('alocari-aloca')); expect(c.apeluri[0][1]).toMatchObject({ p_active: 3, p_site: 6, p_alocare_vazuta: null })
  })
  it('eroare la verificarea dreptului: se afișează distinct (nu e „fără drept”)', async () => {
    const c = clientFals(); c.auth = { getUser: async () => ({ data: { user: { id: 'u1' } } }) }
    const f = c.from; c.from = t => (t === 'profiles' ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'retea cazuta' } }) }) }) } : t === 'user_module_access' ? { select: () => ({ eq: () => ({ in: async () => ({ data: [], error: null }) }) }) } : f(t))
    const u = await monteaza(c, { canEdit: false }); expect(u.q('alocari-eroare-drept').textContent).toMatch(/retea cazuta/)
  })
  it('doar citire (canEdit=false): fără bife, fără butoane, fără formular', async () => {
    const u = await monteaza(clientFals(), { canEdit: false })
    expect(u.qa('alocari-rand').length).toBe(2); expect(u.q('alocari-prelungeste')).toBeNull(); expect(u.q('alocari-aloca')).toBeNull(); expect(u.qa('alocari-anuleaza').length).toBe(0); expect(u.q('alocari-toate')).toBeNull()
  })
  it('migrarea lipsă: mesaj explicit, nu listă goală', async () => {
    const c = clientFals({ rpc: async () => ({ data: null, error: { message: 'Could not find the function public.fn_logistica_alocari_prelungeste' } }) }); const u = await monteaza(c)
    u.window.confirm = () => true; globalThis.window.confirm = u.window.confirm
    await u.apasa(u.qa('alocari-bifa')[0]); await u.apasa(u.q('alocari-prelungeste'))
    expect(u.q('alocari-eroare').textContent).toMatch(/migrarea 20270227b/)
  })
})
