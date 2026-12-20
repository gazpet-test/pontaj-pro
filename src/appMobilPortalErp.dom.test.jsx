// Test de ecran (jsdom + react-dom) pentru calea ERP a portalului în /m (migrarea 20270307a): ecranul REAL AppMobilManageri, cu clientul
// Supabase FALS (auth + rpc + from în memorie, fără rețea). Așteptările vin din brief (calea ERP, B): un cont ERP vede butonul „Portalul meu”
// DOAR dacă fn_portal_acces_disponibil() = true (eroare / false / rețea căzută = nu apare); ecranele deschise sunt cele ale angajatului și
// cheamă DOAR RPC-urile fn_portal_* din portalLogica.js; un cont teren primește ca înainte ecranul de intrare și NU întreabă disponibilitatea.
// Fără jsdom suita PICĂ explicit (domObligatoriu), ca restul testelor de ecran.
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { domObligatoriu, monteaza, curataTot } from './restDecontat/restDecontat.testutil.jsx'
import { RPC_ANGAJAT } from './portal/portalLogica.js'

const ref = { client: null }
vi.mock('./lib/supabase.js', () => ({
  supabase: {
    auth: { getSession: (...a) => ref.client.auth.getSession(...a), getUser: (...a) => ref.client.auth.getUser(...a) },
    from: (...a) => ref.client.from(...a),
    rpc: (...a) => ref.client.rpc(...a),
    storage: { from: () => { throw new Error('ecranul nu atinge Storage') } },
  },
}))
import AppMobilManageri from './AppMobilManageri.jsx'

const UID = '00000000-0000-4000-8000-000000000400'
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const token = rol => `${b64u({ alg: 'HS256' })}.${b64u({ sub: UID, role: rol })}.semnatura-test`

// clientul fals: răspunsurile RPC pe nume (funcție sau valoare); orice tabel = listă goală, profilul propriu = rândul minim
function client({ rol = 'authenticated', disponibil }) {
  const apeluri = [], tabele = []
  const lant = tabel => {
    const rez = { data: tabel === 'profiles' ? { id: UID, name: 'ERP UNU', role: 'manager', is_owner: false } : [], error: null }
    const o = { select: () => o, eq: () => o, order: () => o, maybeSingle: async () => rez, then: (a, b) => Promise.resolve({ data: [], error: null }).then(a, b) }
    return o
  }
  const rpc = {
    fn_concediu_mp_este_aprobator: { data: false, error: null },
    probe_teren_drept: { data: false, error: null },
    fn_portal_acces_disponibil: disponibil,
    fn_portal_concediu_sold: { data: [{ an: 2026, drept_zile: 21, zile_luate: 3, zile_in_curs: 0, zile_ramase: 18 }], error: null },
    fn_portal_concediu_lista: { data: [], error: null },
    fn_portal_observatie_lista: { data: [], error: null },
  }
  return {
    apeluri, tabele,
    auth: {
      getSession: async () => ({ data: { session: { access_token: token(rol), user: { id: UID } } }, error: null }),
      getUser: async () => ({ data: { user: { id: UID } }, error: null }),
    },
    from: t => { tabele.push(t); return lant(t) },
    rpc: (fn, args) => {
      apeluri.push(fn)
      const r = rpc[fn]
      if (typeof r === 'function') return r(args)
      return Promise.resolve(r === undefined ? { data: null, error: { code: 'PGRST202', message: 'necunoscut in test: ' + fn } } : r)
    },
  }
}
const monteazaM = () => monteaza(<MemoryRouter initialEntries={['/m']}><AppMobilManageri /></MemoryRouter>)
const areButon = m => [...m.d.querySelectorAll('button')].some(b => b.textContent.includes('Portalul meu'))

afterEach(() => { curataTot(); ref.client = null })

domObligatoriu('/m: butonul „Portalul meu” al contului ERP (calea ERP, 20270307a)', () => {
  it('serverul spune „disponibil” -> butonul apare; deschis = Concediu + Observații, doar RPC-urile angajatului', async () => {
    ref.client = client({ disponibil: { data: true, error: null } })
    const m = await monteazaM()
    expect(ref.client.apeluri).toContain('fn_portal_acces_disponibil')
    expect(areButon(m)).toBe(true)
    await m.apasa(m.buton('Portalul meu'))
    expect(m.d.body.textContent).toContain('Concediu')
    expect(m.d.body.textContent).toContain('Observații')
    const inainte = ref.client.apeluri.length, tabeleInainte = ref.client.tabele.length
    await m.apasa(m.buton('Concediu'))
    const dupa = ref.client.apeluri.slice(inainte)
    expect(dupa).toEqual(expect.arrayContaining(['fn_portal_concediu_sold', 'fn_portal_concediu_lista']))
    for (const f of dupa) expect(RPC_ANGAJAT).toContain(f)
    expect(ref.client.tabele.length).toBe(tabeleInainte)              // ecranul angajatului nu citește tabele
    expect(m.d.body.textContent).toContain('18')                       // soldul primit de la server (zile rămase)
  })
  it('„Ieșire” din portal -> înapoi la ecranul de start, butonul încă acolo', async () => {
    ref.client = client({ disponibil: { data: true, error: null } })
    const m = await monteazaM()
    await m.apasa(m.buton('Portalul meu'))
    await m.apasa(m.buton('Ieșire'))
    expect(areButon(m)).toBe(true)
  })
  for (const [caz, disponibil] of [
    ['false', { data: false, error: null }],
    ['eroare 42501', { data: null, error: { code: '42501', message: 'permission denied' } }],
    ['răspuns fără data', { data: null, error: null }],
    ['text „true” (nu boolean)', { data: 'true', error: null }],
    ['rețea căzută (promisiune respinsă)', () => Promise.reject(new TypeError('Failed to fetch'))],
  ]) {
    it(`serverul răspunde ${caz} -> butonul NU apare`, async () => {
      ref.client = client({ disponibil })
      const m = await monteazaM()
      expect(ref.client.apeluri).toContain('fn_portal_acces_disponibil')
      expect(areButon(m)).toBe(false)
      expect(m.d.body.textContent).toContain('Raport')                 // ecranul de start obișnuit rămâne
    })
  }
  it('contul teren: ecranul de intrare al portalului, fără întrebarea de disponibilitate și fără nicio citire', async () => {
    ref.client = client({ rol: 'teren', disponibil: { data: true, error: null } })
    const m = await monteazaM()
    expect(ref.client.apeluri).toEqual([])
    expect(ref.client.tabele).toEqual([])
    expect(areButon(m)).toBe(false)
  })
})
