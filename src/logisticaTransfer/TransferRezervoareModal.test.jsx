// Test de componentă pentru TransferRezervoareModal (jsdom + react-dom, client Supabase FALS, stocare locală falsă). Fără jsdom (REDARI_JSDOM_DIR)
// suita e SĂRITĂ VIZIBIL. Răspunsurile false au forma reală supabase-js: { data, error, status } (statusul pe răspuns).
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
vi.mock('../lib/supabase.js', () => ({ supabase: null }))
import TransferRezervoareModal from './TransferRezervoareModal.jsx'
import { PREFIX_REGISTRU } from '../lib/transferRezervoare.js'

let JSDOM = null
for (const s of [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
if (!JSDOM) console.warn('[TransferRezervoareModal.test] SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)')
const dom = JSDOM ? describe : describe.skip

const AZI = '2026-12-18', UID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const G = { bg: '#000', surface: '#111', border: '#222', border2: '#333', text: '#fff', muted: '#999', dim: '#777', blue: '#00f', green: '#0f0', red: '#f00', yellow: '#ff0', orange: '#f80', greenDim: '#010', redDim: '#100', yellowDim: '#110' }
const S = { card: {}, input: {}, btnP: {}, btnS: {} }
const REZ = [
  { id: 1, nume: 'Gazpet - Oscar 1', tip: 'rezervor_propriu', activ: true, stoc_curent_litri: 5000, capacitate_litri: 10000 },
  { id: 2, nume: 'Gazpet - Oscar 2', tip: 'rezervor_propriu', activ: true, stoc_curent_litri: -46225, capacitate_litri: 10000 },
  { id: 5, nume: 'Rompetrol', tip: 'statie_externa', activ: true, stoc_curent_litri: 0, capacitate_litri: null },
]
const TR = (o = {}) => ({ id: 1, cheie: 'c-1', numar_aviz: 'TR-2026-0001', an: 2026, secventa: 1, rezervor_sursa_id: 1, rezervor_destinatie_id: 2, cantitate_litri: 100, data_transfer: '2026-12-10',
  observatii: null, motiv_stoc: null, creat_de: UID, creat_de_nume: 'EDITOR UNU', anulat_la: null, anulat_de_nume: null, motiv_anulare: null, ...o })

// tabele în memorie cu filtrele folosite (eq / in / gt pe id / limit / maybeSingle)
// amanaPrimaCitireCheie: prima citire pe cheie răspunde abia la ctl.elibereaza() (rândurile se calculează atunci)
function clientFals({ transferuri = [TR()], rpc = async () => ({ data: { ok: true, deja: false, id: 9, numar_aviz: 'TR-2026-0009' }, error: null, status: 200 }), drept = true, eroareLista = null, amanaPrimaCitireCheie = false } = {}) {
  let elibereaza = null, amanata = false
  const poarta = new Promise(r => { elibereaza = r })
  const T = {
    logistica_rezervoare: REZ, logistica_transferuri_rezervor: transferuri,
    profiles: [{ id: UID, is_owner: false }], user_module_access: drept ? [{ profile_id: UID, module: 'logistica', access_level: 'editor' }] : [{ profile_id: UID, module: 'logistica', access_level: 'viewer' }],
  }
  const apeluri = [], citiriCheie = []
  const from = t => {
    const f = { eq: [], in: [], gt: 0, lim: Infinity }
    const rezultat = () => {
      if (eroareLista && t === 'logistica_transferuri_rezervor' && !f.eq.length) return { data: null, error: { message: eroareLista }, status: 500 }
      if (t === 'logistica_transferuri_rezervor' && f.eq.some(([c]) => c === 'cheie')) citiriCheie.push(f.eq.find(([c]) => c === 'cheie')[1])
      const d = (T[t] || []).filter(r => f.eq.every(([c, v]) => r[c] === v) && f.in.every(([c, v]) => v.includes(r[c])) && (r.id === undefined || typeof r.id !== 'number' || r.id > f.gt))
        .sort((x, y) => (x.id > y.id ? 1 : -1)).slice(0, f.lim)
      return { data: d, error: null, status: 200 }
    }
    const q = { select: () => q, order: () => q, eq: (c, v) => { f.eq.push([c, v]); return q }, in: (c, v) => { f.in.push([c, v]); return q },
      gt: (c, v) => { if (c === 'id') f.gt = v; return q }, limit: n => { f.lim = n; return q },
      maybeSingle: () => Promise.resolve(rezultat()).then(r => ({ ...r, data: r.data?.[0] || null })),
      then: (a, b) => {
        if (amanaPrimaCitireCheie && !amanata && t === 'logistica_transferuri_rezervor' && f.eq.some(([c]) => c === 'cheie')) { amanata = true; return poarta.then(() => rezultat()).then(a, b) }
        return Promise.resolve(rezultat()).then(a, b)
      } }
    return q
  }
  return { apeluri, citiriCheie, T, from, elibereaza: () => elibereaza(), auth: { getUser: async () => ({ data: { user: { id: UID } }, error: null }) }, rpc: async (n, a) => { apeluri.push([n, a]); return rpc(n, a) } }
}
function stocare() { const m = new Map(); return { get length() { return m.size }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }

let curata = []
afterEach(() => { curata.forEach(f => f()); curata = [] })
async function monteaza(client, props = {}, { confirm = () => true, prompt = () => null } = {}) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document }
  j.window.confirm = vi.fn(confirm); j.window.prompt = vi.fn(prompt)
  Object.assign(globalThis, { window: j.window, document: j.window.document }); globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client'); const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r')); const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 60; i++) await Promise.resolve() }) }
  const st = props.storage || stocare()
  const onChanged = vi.fn()
  await act(async () => { root.render(<TransferRezervoareModal G={G} S={S} client={client} azi={AZI} storage={st} onClose={() => {}} onChanged={onChanged} {...props} />) }); await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const q = s => d.querySelector(`[data-test="${s}"]`); const qa = s => [...d.querySelectorAll(`[data-test="${s}"]`)]
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const alege = async (sel, val) => { const set = Object.getOwnPropertyDescriptor(j.window.HTMLSelectElement.prototype, 'value').set; await act(async () => { set.call(sel, val); sel.dispatchEvent(new j.window.Event('change', { bubbles: true })) }); await asteapta() }
  const scrie = async (inp, val) => { const set = Object.getOwnPropertyDescriptor(j.window.HTMLInputElement.prototype, 'value').set; await act(async () => { set.call(inp, val); inp.dispatchEvent(new j.window.Event('input', { bubbles: true })) }); await asteapta() }
  const completeaza = async (o = {}) => {
    await alege(q('transfer-sursa'), String(o.sursa ?? 1)); await alege(q('transfer-destinatie'), String(o.destinatie ?? 2)); await scrie(q('transfer-litri'), o.litri ?? '300.5')
    if (o.motiv !== undefined) await scrie(q('transfer-motiv'), o.motiv)
  }
  return { d, q, qa, apasa, alege, scrie, completeaza, st, onChanged, window: j.window, text: () => d.body.textContent }
}
const intrari = st => [...st.m.keys()].filter(k => k.startsWith(PREFIX_REGISTRU))

dom('TransferRezervoareModal', () => {
  it('lista: transferurile, cele anulate marcate; rezervoarele eligibile doar proprii și active', async () => {
    const c = clientFals({ transferuri: [TR(), TR({ id: 2, numar_aviz: 'TR-2026-0002', data_transfer: '2026-12-12', anulat_la: '2026-12-13T10:00:00Z', anulat_de_nume: 'OWNER', motiv_anulare: 'greșit' })] })
    const u = await monteaza(c)
    expect(u.qa('transfer-rand').map(r => r.textContent.slice(0, 12))).toEqual(['TR-2026-0002', 'TR-2026-0001'])
    expect(u.q('transfer-anulat').textContent).toMatch(/Anulat de OWNER/)
    expect(u.qa('transfer-anuleaza')).toHaveLength(1)
    expect([...u.q('transfer-sursa').options].map(o => o.value)).toEqual(['', '1', '2'])
  })
  it('transferul: registrul local scris ÎNAINTE de RPC, parametrii exacți, apoi scos; cheie nouă pentru următorul', async () => {
    let inZborLaApel = null
    const c = clientFals({ rpc: async () => ({ data: { ok: true, deja: false, id: 9, numar_aviz: 'TR-2026-0009' }, error: null, status: 200 }) })
    const u = await monteaza(c)
    const rpc0 = c.rpc; c.rpc = async (n, a) => { inZborLaApel = intrari(u.st); return rpc0(n, a) }
    await u.completeaza(); await u.scrie(u.q('transfer-observatii'), '  cu pompa  ')
    expect(u.q('transfer-previzualizare').textContent).toMatch(/4\.699,5 L/)
    await u.apasa(u.q('transfer-trimite'))
    const [n, a] = c.apeluri[0]
    expect(n).toBe('fn_logistica_transfer_rezervor')
    expect(a).toEqual({ p_cheie: expect.stringMatching(/^[0-9a-f-]{36}$/), p_sursa: 1, p_destinatie: 2, p_cantitate: 300.5, p_data: AZI, p_observatii: 'cu pompa', p_motiv_stoc: null })
    expect(inZborLaApel).toEqual([PREFIX_REGISTRU + a.p_cheie])
    expect(intrari(u.st)).toEqual([])
    expect(u.q('transfer-mesaj').textContent).toMatch(/TR-2026-0009 s-a înregistrat/)
    expect(u.onChanged).toHaveBeenCalled()
    await u.completeaza({ litri: '10' }); await u.apasa(u.q('transfer-trimite'))
    expect(c.apeluri[1][1].p_cheie).not.toBe(a.p_cheie)
  })
  it('stocul sursei insuficient: câmpul Motiv apare, fără motiv nu se trimite nimic, cu motiv se trimite', async () => {
    const c = clientFals(); const u = await monteaza(c)
    await u.completeaza({ sursa: 2, destinatie: 1, litri: '10' })
    expect(u.q('transfer-motiv')).not.toBeNull()
    await u.apasa(u.q('transfer-trimite'))
    expect(c.apeluri).toHaveLength(0)
    expect(u.q('transfer-eroare').textContent).toMatch(/scrie motivul/)
    await u.scrie(u.q('transfer-motiv'), 'stoc greșit în aplicație')
    await u.apasa(u.q('transfer-trimite'))
    expect(c.apeluri[0][1].p_motiv_stoc).toBe('stoc greșit în aplicație')
  })
  it('rezultat NECUNOSCUT (rețea): cererea rămâne marcată nelămurită, cu aceeași cheie în formular; „Retrimite” = aceeași cheie și același conținut', async () => {
    let n = 0
    const c = clientFals({ rpc: async () => (++n === 1 ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } : { data: { ok: true, deja: true, id: 9, numar_aviz: 'TR-2026-0009' }, error: null, status: 200 }) })
    const u = await monteaza(c)
    await u.completeaza(); await u.apasa(u.q('transfer-trimite'))
    const k = c.apeluri[0][1].p_cheie
    expect(c.citiriCheie).toEqual([k])                         // s-a căutat pe server
    expect(intrari(u.st)).toEqual([PREFIX_REGISTRU + k])        // rămâne în registru, marcată nelămurită
    expect(JSON.parse(u.st.getItem(PREFIX_REGISTRU + k)).ambiguu).toBe(true)
    expect(u.q('transfer-nelamurit').textContent).toMatch(/cererea din formular/)
    expect(u.q('transfer-continua')).toBeNull()
    expect(u.q('transfer-sursa').disabled).toBe(false)          // aceeași cheie: modificarea nu poate dubla
    expect(u.q('transfer-eroare').textContent).toMatch(/Nu se știe dacă transferul s-a salvat/)
    await u.apasa(u.q('transfer-retrimite'))
    expect(c.apeluri[1][1]).toEqual(c.apeluri[0][1])
    expect(intrari(u.st)).toEqual([])
    expect(u.q('transfer-nelamurit')).toBeNull()
    expect(u.q('transfer-mesaj').textContent).toMatch(/era deja salvat/)
  })
  it('necunoscut, apoi formularul modificat: tot ACEEAȘI cheie (serverul refuză dublura: CHEIE_ALTA dacă originalul a trecut)', async () => {
    let n = 0
    const c = clientFals({ rpc: async () => (++n === 1 ? { data: null, error: { message: 'Failed to fetch' }, status: 0 } : { data: { ok: true, deja: false, id: 9, numar_aviz: 'TR-2026-0009' }, error: null, status: 200 }) })
    const u = await monteaza(c)
    await u.completeaza(); await u.apasa(u.q('transfer-trimite'))
    await u.scrie(u.q('transfer-litri'), '250'); await u.apasa(u.q('transfer-trimite'))
    expect(c.apeluri[1][1]).toMatchObject({ p_cheie: c.apeluri[0][1].p_cheie, p_cantitate: 250 })
    expect(intrari(u.st)).toEqual([])
  })
  it('scenariul r2 (Jakarinos P1): cererea rămasă de la o deschidere anterioară, retrimisă și refuzată (429) înainte de server → NU iese din registru', async () => {
    const st = stocare(), k = '11111111-2222-4333-8444-555555555557'
    st.setItem(PREFIX_REGISTRU + k, JSON.stringify({ v: 1, uid: UID, payload: { p_cheie: k, p_sursa: 1, p_destinatie: 2, p_cantitate: 50, p_data: AZI, p_observatii: null, p_motiv_stoc: null }, la: 'x', ambiguu: false }))
    const c = clientFals({ rpc: async () => ({ data: null, error: { code: 'PGRST000', message: 'Too Many Requests' }, status: 429 }) })
    const u = await monteaza(c, { storage: st })
    expect(JSON.parse(st.getItem(PREFIX_REGISTRU + k)).ambiguu).toBe(true)   // supraviețuitoarele unei reîncărcări = nelămurite
    expect(u.q('transfer-trimite').disabled).toBe(true)
    await u.apasa(u.q('transfer-retrimite'))
    expect(c.apeluri[0][1].p_cheie).toBe(k)
    expect(intrari(st)).toEqual([PREFIX_REGISTRU + k])
    expect(u.q('transfer-trimite').disabled).toBe(true)
    expect(u.q('transfer-eroare').textContent).toMatch(/rămâne în evidență/)
  })
  it('r3 (Jakarinos r2 P1): marcajul „nelămurită” nu se poate scrie în browser după timeout → retrimitere 429 + SELECT gol → cererea tot rămâne', async () => {
    const st = stocare(); const set0 = st.setItem; let cade = false
    st.setItem = (k, v) => { if (cade) throw new Error('QuotaExceededError'); return set0(k, v) }
    let n = 0
    const c = clientFals({ rpc: async () => (++n === 1 ? (cade = true, { data: null, error: { message: 'Failed to fetch' }, status: 0 })
      : { data: null, error: { code: 'PGRST000', message: 'Too Many Requests' }, status: 429 }) })
    const u = await monteaza(c, { storage: st })
    await u.completeaza(); await u.apasa(u.q('transfer-trimite'))
    const k = c.apeluri[0][1].p_cheie
    expect(JSON.parse(st.getItem(PREFIX_REGISTRU + k)).ambiguu).toBe(false)   // marcajul persistent a eșuat
    await u.apasa(u.q('transfer-retrimite'))
    expect(c.apeluri[1][1].p_cheie).toBe(k)
    expect(intrari(st)).toEqual([PREFIX_REGISTRU + k])
    expect(u.q('transfer-eroare').textContent).toMatch(/rămâne în evidență/)
  })
  it('r3: cererea recuperată la deschidere, cu marcajul imposibil de scris → retrimitere 429 → rămâne, formularul blocat', async () => {
    const st = stocare(), k = '11111111-2222-4333-8444-55555555555a'
    st.setItem(PREFIX_REGISTRU + k, JSON.stringify({ v: 1, uid: UID, payload: { p_cheie: k, p_sursa: 1, p_destinatie: 2, p_cantitate: 50, p_data: AZI, p_observatii: null, p_motiv_stoc: null }, la: 'x', ambiguu: false }))
    st.setItem = () => { throw new Error('QuotaExceededError') }
    const c = clientFals({ rpc: async () => ({ data: null, error: { code: 'PT409', message: 'REZERVOR_OCUPAT', details: null, hint: null }, status: 409 }) })
    const u = await monteaza(c, { storage: st })
    expect(JSON.parse(st.getItem(PREFIX_REGISTRU + k)).ambiguu).toBe(false)
    await u.apasa(u.q('transfer-retrimite'))
    expect(intrari(st)).toEqual([PREFIX_REGISTRU + k])
    expect(u.q('transfer-trimite').disabled).toBe(true)
  })
  it('refuz cert al unei retrimiteri după un rezultat necunoscut (409) → cererea rămâne nelămurită', async () => {
    let n = 0
    const c = clientFals({ rpc: async () => (++n === 1 ? { data: null, error: { message: 'Failed to fetch' }, status: 0 }
      : { data: null, error: { code: 'PT409', message: 'REZERVOR_OCUPAT', details: null, hint: null }, status: 409 }) })
    const u = await monteaza(c)
    await u.completeaza(); await u.apasa(u.q('transfer-trimite')); await u.apasa(u.q('transfer-retrimite'))
    expect(intrari(u.st)).toHaveLength(1)
    expect(u.q('transfer-eroare').textContent).toMatch(/folosit chiar acum[\s\S]*rămâne în evidență/)
  })
  it('răspuns 200 incomplet ({ ok: true } fără id / aviz / deja) = necunoscut: cererea și cheia rămân', async () => {
    const c = clientFals({ rpc: async () => ({ data: { ok: true }, error: null, status: 200 }) })
    const u = await monteaza(c)
    await u.completeaza(); await u.apasa(u.q('transfer-trimite'))
    expect(intrari(u.st)).toHaveLength(1)
    expect(u.q('transfer-mesaj')).toBeNull()
    await u.apasa(u.q('transfer-trimite'))
    expect(c.apeluri[1][1].p_cheie).toBe(c.apeluri[0][1].p_cheie)
  })
  it('„Continuă în formular”: cererea nelămurită intră în formular cu cheia ei; formularul se deblochează', async () => {
    const st = stocare(), k = '11111111-2222-4333-8444-555555555558'
    st.setItem(PREFIX_REGISTRU + k, JSON.stringify({ v: 1, uid: UID, payload: { p_cheie: k, p_sursa: 2, p_destinatie: 1, p_cantitate: 12.5, p_data: '2026-12-15', p_observatii: 'obs', p_motiv_stoc: 'motiv bun' }, la: 'x' }))
    const c = clientFals(); const u = await monteaza(c, { storage: st })
    await u.apasa(u.q('transfer-continua'))
    expect(u.q('transfer-trimite').disabled).toBe(false)
    expect(u.q('transfer-litri').value).toBe('12.5'); expect(u.q('transfer-motiv').value).toBe('motiv bun')
    await u.apasa(u.q('transfer-trimite'))
    expect(c.apeluri[0][1]).toEqual({ p_cheie: k, p_sursa: 2, p_destinatie: 1, p_cantitate: 12.5, p_data: '2026-12-15', p_observatii: 'obs', p_motiv_stoc: 'motiv bun' })
    expect(intrari(st)).toEqual([])
  })
  it('verificarea întârziată (r2, Jakarinos P2): rezultatul vechi al unei chei nu golește formularul nou', async () => {
    const st = stocare(), k = '11111111-2222-4333-8444-555555555559'
    st.setItem(PREFIX_REGISTRU + k, JSON.stringify({ v: 1, uid: UID, payload: { p_cheie: k, p_sursa: 1, p_destinatie: 2, p_cantitate: 50, p_data: AZI, p_observatii: null, p_motiv_stoc: null }, la: 'x' }))
    const c = clientFals({ amanaPrimaCitireCheie: true, transferuri: [TR({ id: 7, cheie: k, numar_aviz: 'TR-2026-0007', cantitate_litri: 50, data_transfer: AZI })] })
    const u = await monteaza(c, { storage: st })            // verificarea de la deschidere stă
    await u.apasa(u.q('transfer-verifica'))                 // a doua o găsește
    expect(intrari(st)).toEqual([]); expect(u.q('transfer-trimite').disabled).toBe(false)
    await u.completeaza({ litri: '77' })
    c.elibereaza(); await u.scrie(u.q('transfer-observatii'), 'x')
    expect(u.q('transfer-litri').value).toBe('77')
    expect(u.q('transfer-sursa').value).toBe('1')
  })
  it('5xx: tot necunoscut (nu refuz)', async () => {
    const c = clientFals({ rpc: async () => ({ data: null, error: { code: 'PGRST003', message: 'timeout' }, status: 504 }) })
    const u = await monteaza(c); await u.completeaza(); await u.apasa(u.q('transfer-trimite'))
    expect(intrari(u.st)).toHaveLength(1)
    expect(u.q('transfer-nelamurit')).not.toBeNull()
  })
  it('necunoscut, dar rândul e pe server (identic) = salvat, registrul golit', async () => {
    const c = clientFals({ rpc: async () => ({ data: null, error: { message: 'Failed to fetch' }, status: 0 }) })
    const u = await monteaza(c)
    c.from = (orig => t => { const q = orig(t); const eq0 = q.eq; q.eq = (col, v) => { if (col === 'cheie') c.T.logistica_transferuri_rezervor = [...c.T.logistica_transferuri_rezervor, TR({ id: 9, cheie: v, numar_aviz: 'TR-2026-0009', cantitate_litri: 300.5, data_transfer: AZI })]; return eq0(col, v) }; return q })(c.from)
    await u.completeaza(); await u.apasa(u.q('transfer-trimite'))
    expect(intrari(u.st)).toEqual([])
    expect(u.q('transfer-mesaj').textContent).toMatch(/TR-2026-0009 e înregistrat/)
  })
  it('după reîncărcare: cererea rămasă în registru se lămurește singură pe server', async () => {
    const st = stocare(), k = '11111111-2222-4333-8444-555555555555'
    const payload = { p_cheie: k, p_sursa: 1, p_destinatie: 2, p_cantitate: 50, p_data: AZI, p_observatii: null, p_motiv_stoc: null }
    st.setItem(PREFIX_REGISTRU + k, JSON.stringify({ v: 1, uid: UID, payload, la: '2026-12-18T08:00:00Z' }))
    const c = clientFals({ transferuri: [TR({ id: 7, cheie: k, numar_aviz: 'TR-2026-0007', cantitate_litri: 50, data_transfer: AZI })] })
    const u = await monteaza(c, { storage: st })
    expect(c.citiriCheie).toEqual([k])
    expect(intrari(st)).toEqual([])
    expect(u.q('transfer-mesaj').textContent).toMatch(/TR-2026-0007 e înregistrat/)
    expect(c.apeluri).toHaveLength(0)
  })
  it('după reîncărcare: cererea negăsită rămâne nelămurită, formularul blocat', async () => {
    const st = stocare(), k = '11111111-2222-4333-8444-555555555556'
    st.setItem(PREFIX_REGISTRU + k, JSON.stringify({ v: 1, uid: UID, payload: { p_cheie: k, p_sursa: 1, p_destinatie: 2, p_cantitate: 50, p_data: AZI, p_observatii: null, p_motiv_stoc: null }, la: 'x' }))
    const u = await monteaza(clientFals(), { storage: st })
    expect(u.q('transfer-nelamurit').textContent).toMatch(/50 L din Gazpet - Oscar 1 în Gazpet - Oscar 2/)
    expect(u.q('transfer-trimite').disabled).toBe(true)
    expect(intrari(st)).toHaveLength(1)
  })
  it('refuz cert al serverului (409 STOC_INSUFICIENT): registrul golit, câmpul Motiv apare, cheia păstrată la reîncercare', async () => {
    let n = 0
    const c = clientFals({ rpc: async () => (++n === 1
      ? { data: null, error: { code: 'PT409', message: 'STOC_INSUFICIENT', details: '{"stoc": 100}', hint: 'Stocul rezervorului sursă (100 L) e mai mic decât cantitatea: transferul cere un motiv scris.' }, status: 409 }
      : { data: { ok: true, deja: false, id: 9, numar_aviz: 'TR-2026-0009' }, error: null, status: 200 }) })
    const u = await monteaza(c)
    await u.completeaza({ litri: '300' }); await u.apasa(u.q('transfer-trimite'))
    expect(intrari(u.st)).toEqual([])
    expect(u.q('transfer-eroare').textContent).toMatch(/100 L/)
    expect(u.q('transfer-motiv')).not.toBeNull()
    expect(u.q('transfer-sursa').disabled).toBe(false)
    await u.scrie(u.q('transfer-motiv'), 'citit la pompă'); await u.apasa(u.q('transfer-trimite'))
    expect(c.apeluri[1][1].p_cheie).toBe(c.apeluri[0][1].p_cheie)
    expect(c.apeluri[1][1].p_motiv_stoc).toBe('citit la pompă')
  })
  it('stocarea locală nu merge: cererea NU se trimite', async () => {
    const st = stocare(); st.setItem = () => { throw new Error('QuotaExceededError') }
    const c = clientFals(); const u = await monteaza(c, { storage: st })
    await u.completeaza(); await u.apasa(u.q('transfer-trimite'))
    expect(c.apeluri).toHaveLength(0)
    expect(u.q('transfer-eroare').textContent).toMatch(/NU am trimis-o/)
  })
  it('confirmarea refuzată de om: nimic trimis, nimic în registru', async () => {
    const c = clientFals(); const u = await monteaza(c, {}, { confirm: () => false })
    await u.completeaza(); await u.apasa(u.q('transfer-trimite'))
    expect(c.apeluri).toHaveLength(0); expect(intrari(u.st)).toEqual([])
  })
  it('anularea: motivul obligatoriu, confirmarea când destinația coboară sub zero, apelul RPC-ului', async () => {
    const c = clientFals({ rpc: async () => ({ data: { ok: true, deja: false, id: 1, numar_aviz: 'TR-2026-0001', destinatie_sub_zero: true }, error: null, status: 200 }) })
    const u = await monteaza(c, {}, { prompt: () => '  introdus greșit ' })
    await u.apasa(u.q('transfer-anuleaza'))
    expect(u.window.confirm).toHaveBeenCalledWith(expect.stringMatching(/sub zero/))
    const [n, a] = c.apeluri[0]
    expect(n).toBe('fn_logistica_transfer_rezervor_anuleaza')
    expect(a).toEqual({ p_transfer: 1, p_cheie: expect.stringMatching(/^[0-9a-f-]{36}$/), p_motiv: 'introdus greșit' })
    expect(u.q('transfer-mesaj').textContent).toMatch(/destinația e sub zero/)
  })
  it('anularea cu motiv prea scurt: nimic trimis', async () => {
    const c = clientFals(); const u = await monteaza(c, {}, { prompt: () => 'ab' })
    await u.apasa(u.q('transfer-anuleaza'))
    expect(c.apeluri).toHaveLength(0)
  })
  it('fără drept de scriere: lista se vede, formularul și „Anulează” nu', async () => {
    const u = await monteaza(clientFals({ drept: false }), { canEdit: false })
    expect(u.q('transfer-form')).toBeNull()
    expect(u.qa('transfer-anuleaza')).toHaveLength(0)
    expect(u.qa('transfer-rand')).toHaveLength(1)
  })
  it('lista nu se poate citi: eroarea arătată, NU „niciun transfer” (L18)', async () => {
    const u = await monteaza(clientFals({ eroareLista: 'permission denied' }))
    expect(u.q('transfer-eroare-lista').textContent).toMatch(/permission denied/)
    expect(u.q('transfer-gol')).toBeNull()
  })
})
