// Test de ecran (jsdom + react-dom) pentru calea ERP a portalului în /m (migrarea 20270307a): ecranul REAL AppMobilManageri. Clientul ERP
// comun e FALS (auth + rpc + from în memorie); clientul portalului ERP e cel REAL (creeazaClientPortalErp: supabase-js din lockfile), cu
// transportul fals (fetch stub) care înregistrează contul (sub) din tokenul FIECĂREI cereri. Fără rețea. Așteptările vin din brief (B) și din
// review-ul Jakarinos r1 P1 (o cerere a contului A nu pleacă niciodată cu sesiunea contului B), nu din codul testat (L25).
// Fără jsdom suita PICĂ explicit (domObligatoriu), ca restul testelor de ecran.
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { domObligatoriu, monteaza, curataTot } from './restDecontat/restDecontat.testutil.jsx'
import { RPC_ANGAJAT } from './portal/portalLogica.js'

const URL_SB = 'https://proiect-test.supabase.co', ANON = 'cheie-publica-test'
const ref = { client: null }
vi.mock('./lib/supabase.js', () => ({
  supabase: {
    auth: {
      getSession: (...a) => ref.client.auth.getSession(...a), getUser: (...a) => ref.client.auth.getUser(...a),
      onAuthStateChange: (...a) => ref.client.auth.onAuthStateChange(...a),
    },
    from: (...a) => ref.client.from(...a),
    rpc: (...a) => ref.client.rpc(...a),
    storage: { from: () => { throw new Error('ecranul nu atinge Storage') } },
  },
}))
// clientul portalului ERP = cel REAL; testul îi dă doar adresa și cheia publică (în teste nu există variabilele de mediu)
vi.mock('./portal/portalClient.js', async orig => {
  const m = await orig()
  return { ...m, creeazaClientPortalErp: (uid, cit) => m.creeazaClientPortalErp(uid, cit, { url: URL_SB, cheiePublica: ANON }) }
})
import AppMobilManageri from './AppMobilManageri.jsx'

const UID_A = '00000000-0000-4000-8000-000000000400', UID_B = '00000000-0000-4000-8000-000000000401'
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const token = (uid, rol = 'authenticated') => `${b64u({ alg: 'HS256' })}.${b64u({ sub: uid, role: rol })}.semnatura-test`
const subDin = h => { const t = String(h || '').replace(/^Bearer\s+/i, ''); try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()).sub } catch { return null } }

// clientul ERP fals: sesiunea curentă e schimbabilă (schimbaCont), cu ascultătorii onAuthStateChange
function client({ rol = 'authenticated', faraAscultator = false } = {}) {
  let sesiune = { access_token: token(UID_A, rol), user: { id: UID_A } }
  const apeluri = [], tabele = [], ascultatori = new Set()
  const lant = tabel => {
    const rez = { data: tabel === 'profiles' ? { id: UID_A, name: 'ERP UNU', role: 'manager', is_owner: false } : [], error: null }
    // porțile /m (21.12.2026): „Raport lucrare” apare doar cu cel puțin o lucrare alocată -> contul de test are una (ca înainte, butonul
    // „Raport” e martorul că ecranul de start obișnuit a rămas)
    const lista = tabel === 'profile_sites' ? [{ site_id: 1, sites: { id: 1, name: 'Lucrare test' } }] : []
    const o = { select: () => o, eq: () => o, order: () => o, maybeSingle: async () => rez, then: (a, b) => Promise.resolve({ data: lista, error: null }).then(a, b) }
    return o
  }
  return {
    apeluri, tabele,
    schimbaCont(uid) {
      sesiune = uid ? { access_token: token(uid), user: { id: uid } } : null
      for (const f of [...ascultatori]) f(uid ? 'SIGNED_IN' : 'SIGNED_OUT', sesiune)
    },
    auth: {
      getSession: async () => ({ data: { session: sesiune }, error: null }),
      getUser: async () => ({ data: { user: sesiune?.user || null }, error: null }),
      onAuthStateChange: f => { if (faraAscultator) throw new TypeError('onAuthStateChange lipsa'); ascultatori.add(f); return { data: { subscription: { unsubscribe: () => ascultatori.delete(f) } } } },
    },
    from: t => { tabele.push(t); return lant(t) },
    rpc: fn => { apeluri.push(fn); return Promise.resolve({ data: false, error: null }) },   // fn_concediu_mp_este_aprobator / probe_teren_acces
  }
}
// transportul fals al clientului portalului: răspunsul pe numele RPC-ului; fiecare cerere înregistrează funcția și contul din token
function transport(raspunsuri) {
  const trimise = []
  const f = vi.fn(async (input, init) => {
    const fn = /\/rest\/v1\/rpc\/([a-z0-9_]+)/.exec(String(input))?.[1]
    const h = new Headers(init?.headers || {})
    trimise.push({ fn, sub: subDin(h.get('authorization')) })
    const r = typeof raspunsuri[fn] === 'function' ? await raspunsuri[fn]() : raspunsuri[fn]
    if (r && typeof r === 'object' && r.__status) return new Response(JSON.stringify(r.corp), { status: r.__status, headers: { 'content-type': 'application/json' } })
    return new Response(JSON.stringify(r === undefined ? { code: 'PGRST202', message: 'necunoscut ' + fn } : r),
      { status: r === undefined ? 404 : 200, headers: { 'content-type': 'application/json' } })
  })
  vi.stubGlobal('fetch', f)
  return trimise
}
const BAZA = {
  fn_portal_acces_disponibil: true,
  fn_portal_concediu_sold: [{ an: 2026, drept_zile: 21, zile_luate: 3, zile_in_curs: 0, zile_ramase: 18 }],
  fn_portal_concediu_lista: [], fn_portal_observatie_lista: [],
}
const monteazaM = () => monteaza(<MemoryRouter initialEntries={['/m']}><AppMobilManageri /></MemoryRouter>)
const areButon = m => [...m.d.querySelectorAll('button')].some(b => b.textContent.includes('Portalul meu'))

afterEach(() => { curataTot(); ref.client = null; vi.unstubAllGlobals() })

domObligatoriu('/m: butonul „Portalul meu” al contului ERP (calea ERP, 20270307a)', () => {
  it('serverul spune „disponibil” -> butonul apare; deschis = Concediu + Observații, doar RPC-urile angajatului, toate cu tokenul contului', async () => {
    ref.client = client()
    const trimise = transport(BAZA)
    const m = await monteazaM()
    expect(trimise).toEqual([{ fn: 'fn_portal_acces_disponibil', sub: UID_A }])
    expect(areButon(m)).toBe(true)
    await m.apasa(m.buton('Portalul meu'))
    expect(m.d.body.textContent).toContain('Concediu')
    expect(m.d.body.textContent).toContain('Observații')
    const n = trimise.length, tabeleInainte = ref.client.tabele.length, erpInainte = ref.client.apeluri.length
    await m.apasa(m.buton('Concediu'))
    const dupa = trimise.slice(n)
    expect(dupa.map(x => x.fn)).toEqual(expect.arrayContaining(['fn_portal_concediu_sold', 'fn_portal_concediu_lista']))
    for (const x of dupa) { expect(RPC_ANGAJAT).toContain(x.fn); expect(x.sub).toBe(UID_A) }
    expect(ref.client.tabele.length).toBe(tabeleInainte)              // ecranul angajatului nu citește tabele
    expect(ref.client.apeluri.length).toBe(erpInainte)                // și nu folosește clientul ERP comun
    expect(m.d.body.textContent).toContain('18')                       // soldul primit de la server (zile rămase)
  })
  it('„Ieșire” din portal -> înapoi la ecranul de start, butonul încă acolo', async () => {
    ref.client = client(); transport(BAZA)
    const m = await monteazaM()
    await m.apasa(m.buton('Portalul meu'))
    await m.apasa(m.buton('Ieșire'))
    expect(areButon(m)).toBe(true)
  })
  it('r1 P1: contul sesiunii se schimbă (A -> B) cu portalul deschis -> portalul dispare, nimic nu mai pleacă, niciodată cu tokenul lui B', async () => {
    ref.client = client()
    const trimise = transport(BAZA)
    const m = await monteazaM()
    await m.apasa(m.buton('Portalul meu'))
    await m.apasa(m.buton('Concediu'))
    const n = trimise.length
    await m.act(async () => { ref.client.schimbaCont(UID_B) })
    await m.asteapta()
    expect(m.d.body.textContent).not.toContain('Observații')
    expect(areButon(m)).toBe(false)
    expect(trimise.slice(n)).toEqual([])
    expect(trimise.every(x => x.sub === UID_A)).toBe(true)
  })
  it('r1 P1: răspunsul de disponibilitate sosit DUPĂ schimbarea contului nu deschide nimic', async () => {
    ref.client = client()
    let elibereaza
    const trimise = transport({ ...BAZA, fn_portal_acces_disponibil: () => new Promise(r => { elibereaza = () => r(true) }) })
    const m = await monteazaM()
    expect(trimise).toEqual([{ fn: 'fn_portal_acces_disponibil', sub: UID_A }])
    await m.act(async () => { ref.client.schimbaCont(UID_B) })
    elibereaza()
    await m.asteapta()
    expect(areButon(m)).toBe(false)
  })
  for (const [caz, disponibil] of [
    ['false', false],
    ['eroare 42501 (HTTP 403)', { __status: 403, corp: { code: '42501', message: 'permission denied for function fn_portal_acces_disponibil' } }],
    ['null', null],
    ['text „true” (nu boolean)', 'true'],
  ]) {
    it(`serverul răspunde ${caz} -> butonul NU apare`, async () => {
      ref.client = client()
      const trimise = transport({ ...BAZA, fn_portal_acces_disponibil: disponibil })
      const m = await monteazaM()
      expect(trimise.map(x => x.fn)).toContain('fn_portal_acces_disponibil')
      expect(areButon(m)).toBe(false)
      expect(m.d.body.textContent).toContain('Raport')                 // ecranul de start obișnuit rămâne
    })
  }
  it('rețea căzută (fetch respins) -> butonul NU apare', async () => {
    ref.client = client()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const m = await monteazaM()
    expect(areButon(m)).toBe(false)
  })
  it('fără ascultătorul de schimbare a contului -> portalul ERP NU se oferă (fail-closed), nicio cerere, lansatorul merge', async () => {
    ref.client = client({ faraAscultator: true })
    const trimise = transport(BAZA)
    const m = await monteazaM()
    expect(trimise).toEqual([])
    expect(areButon(m)).toBe(false)
    expect(m.d.body.textContent).toContain('Raport')
  })
  it('contul teren: ecranul de intrare al portalului, fără întrebarea de disponibilitate și fără nicio citire', async () => {
    ref.client = client({ rol: 'teren' })
    const trimise = transport(BAZA)
    const m = await monteazaM()
    expect(ref.client.apeluri).toEqual([])
    expect(ref.client.tabele).toEqual([])
    expect(trimise).toEqual([])
    expect(areButon(m)).toBe(false)
  })
})
