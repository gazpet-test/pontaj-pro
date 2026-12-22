// Test de ecran (jsdom + react-dom) pentru HR > „Observații” — butonul „Vezi poza” (22.12.2026): componenta REALĂ, clientul Supabase FALS
// (lista prin from('portal_observatii') pe pagini, funcția edge poze-upload prin functions.invoke, Storage-ul ARUNCĂ: bucket-ul e închis
// clienților), descărcarea URL-ului semnat prin fetch fals. Fără jsdom suita PICĂ explicit (domObligatoriu), ca restul testelor de ecran.
import React from 'react'
import { afterEach, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'

const st = vi.hoisted(() => ({ randuri: [], edge: [], raspuns: null, storage: [] }))
vi.mock('./lib/supabase.js', () => ({ supabase: {
  from: t => {
    if (t === 'profiles') return { select: () => Promise.resolve({ data: [{ id: 'u1', name: 'HR UNU' }], error: null }) }
    if (t !== 'portal_observatii') throw new Error('tabel neașteptat ' + t)
    let dupa = null
    const q = { select: () => q, in: () => q, order: () => q, limit: () => q, lt: (_c, v) => { dupa = v; return q },
      then: (res, rej) => Promise.resolve({ data: dupa == null ? st.randuri.map(r => ({ ...r })) : [], error: null, status: 200 }).then(res, rej) }
    return q
  },
  rpc: f => { throw new Error('RPC neașteptat ' + f) },
  functions: { invoke: async (n, o) => { st.edge.push([n, o.body]); return typeof st.raspuns === 'function' ? st.raspuns(o.body) : st.raspuns } },
  storage: { from: b => { st.storage.push(b); throw new Error('Storage atins direct: ' + b) } },
} }))
import HrObservatiiPortal from './HrObservatiiPortal.jsx'
import { MESAJE_VEZI, MESAJ_RETEA, MESAJ_CONFIG } from './hrObservatiiPoza.js'
import { domObligatoriu, monteaza, curataTot, amana } from './restDecontat/restDecontat.testutil.jsx'

const P = '0f4c2a8e-1b2c-4d3e-8f90-123456789abc'
// originea cu care ecranul verifică URL-ul = VITE_SUPABASE_URL, FIXATĂ în test (vi.stubEnv): rezultatul nu depinde de .env.local
// (runda 2, 22.12.2026: înainte testul trecea doar cu .env.local; în CI, fără variabilă, ecranul accepta orice https)
const BAZA = 'https://proiect.supabase.test'
const URL_OK = `${BAZA}/storage/v1/object/sign/portal-observatii/observatii/121/${P}.jpg?token=tok`
const ok = data => ({ data, error: null })
const http = (status, corp) => ({ data: null, error: { name: 'FunctionsHttpError', context: new Response(JSON.stringify(corp), { status }) } })
const obs = o => ({ id: 2, employee_id: 121, data: '2026-12-20', tip: 'alta', mesaj: 'Test Poza', stare: 'trimisa', raspuns_hr: null, preluat_de: null, preluat_la: null,
  rezolvat_de: null, rezolvat_la: null, sef_santier_profile_id: null, motiv_copie: 'copie_fara_sef', versiune: 1, created_at: '2026-12-20T08:00:00Z',
  poza_path: `observatii/121/${P}.jpg`, ...o })

let descarcari = []
let urlUri = []
let eliberate = []
function pregateste({ randuri = [obs(), obs({ id: 1, mesaj: 'Fără poză', poza_path: null })], raspuns = ok({ ok: true, url: URL_OK, expira_in: 300 }) } = {}) {
  Object.assign(st, { randuri, edge: [], raspuns, storage: [] })
  descarcari = []; urlUri = []; eliberate = []
  vi.stubEnv('VITE_SUPABASE_URL', BAZA)
  vi.stubGlobal('fetch', async (url, opt) => { descarcari.push([url, opt]); return new Response(new Blob([new Uint8Array([0xff, 0xd8, 1, 0xff, 0xd9])], { type: 'image/jpeg' }), { status: 200 }) })
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => { const u = `blob:test-${urlUri.length + 1}`; urlUri.push(u); return u })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(u => { eliberate.push(u) })
}
const monteazaEcran = () => monteaza(<HrObservatiiPortal employees={[{ id: 121, name: 'POPESCU ION' }]} showToast={() => {}} />)
const img = u => u.d.querySelector('img')
const butoanePoza = u => u.butoane().filter(b => b.textContent.includes('Vezi poza'))

afterEach(() => { curataTot(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

domObligatoriu('HR > Observații: „Vezi poza” (jsdom + react-dom)', () => {
  it('butonul apare DOAR la observația cu poză; clic -> edge cu id-ul -> poza afișată; „Închide” o scoate și eliberează URL-ul local', async () => {
    pregateste()
    const u = await monteazaEcran()
    await u.pana(() => u.text().includes('Fără poză'))
    expect(butoanePoza(u).length).toBe(1)
    expect(u.text()).not.toContain('are poză')
    await u.apasa(butoanePoza(u)[0])
    await u.pana(() => !!img(u))
    expect(st.edge).toEqual([['poze-upload', { actiune: 'vezi_observatie', id: 2 }]])
    expect(descarcari).toEqual([[URL_OK, { cache: 'no-store', credentials: 'omit', redirect: 'error' }]])
    expect(img(u).getAttribute('src')).toBe('blob:test-1')
    expect(u.text()).toContain('POPESCU ION')
    expect(st.storage).toEqual([])
    await u.apasa(u.buton('Închide'))
    expect(img(u)).toBe(null)
    expect(eliberate).toEqual(['blob:test-1'])
  })

  it('refuzul serverului = mesaj clar în fereastră, nimic descărcat; „Reîncearcă” cere din nou (aceeași observație) și arată poza', async () => {
    let n = 0
    pregateste({ raspuns: () => (n++ === 0 ? http(403, { ok: false, eroare: 'POZE_ACCES_REFUZAT' }) : ok({ ok: true, url: URL_OK, expira_in: 300 })) })
    const u = await monteazaEcran()
    await u.pana(() => butoanePoza(u).length === 1)
    await u.apasa(butoanePoza(u)[0])
    await u.pana(() => u.text().includes(MESAJE_VEZI.POZE_ACCES_REFUZAT))
    expect(descarcari).toEqual([])
    expect(img(u)).toBe(null)
    await u.apasa(u.buton('Reîncearcă'))
    await u.pana(() => !!img(u))
    expect(st.edge.map(e => e[1])).toEqual([{ actiune: 'vezi_observatie', id: 2 }, { actiune: 'vezi_observatie', id: 2 }])
  })

  it('fișierul lipsă / URL străin = mesaj, fără imagine', async () => {
    pregateste({ raspuns: http(404, { ok: false, eroare: 'POZE_FISIER_LIPSA' }) })
    const u = await monteazaEcran()
    await u.pana(() => butoanePoza(u).length === 1)
    await u.apasa(butoanePoza(u)[0])
    await u.pana(() => u.text().includes(MESAJE_VEZI.POZE_FISIER_LIPSA))
    await u.apasa(u.buton('Închide'))
    st.raspuns = ok({ ok: true, url: `https://rau.test/storage/v1/object/sign/portal-observatii/observatii/121/${P}.jpg?token=t`, expira_in: 300 })
    await u.apasa(butoanePoza(u)[0])
    await u.pana(() => u.text().includes(MESAJ_RETEA))
    expect(st.edge.length).toBe(2)
    expect(descarcari).toEqual([])
    expect(img(u)).toBe(null)
  })

  it('fără VITE_SUPABASE_URL (originea de comparat lipsește) = mesaj de configurare, nimic cerut / descărcat (fail-closed)', async () => {
    pregateste({ raspuns: ok({ ok: true, url: `https://rau.test/storage/v1/object/sign/portal-observatii/observatii/121/${P}.jpg?token=t`, expira_in: 300 }) })
    vi.stubEnv('VITE_SUPABASE_URL', '')
    const u = await monteazaEcran()
    await u.pana(() => butoanePoza(u).length === 1)
    await u.apasa(butoanePoza(u)[0])
    await u.pana(() => u.text().includes(MESAJ_CONFIG))
    expect(st.edge).toEqual([])
    expect(descarcari).toEqual([])
    expect(img(u)).toBe(null)
  })

  it('L24: fereastra închisă înainte de răspuns -> răspunsul întârziat e aruncat (nicio imagine, niciun URL local)', async () => {
    const a = amana()
    pregateste({ raspuns: () => a.p })
    const u = await monteazaEcran()
    await u.pana(() => butoanePoza(u).length === 1)
    await u.apasa(butoanePoza(u)[0])
    await u.pana(() => u.text().includes('Se încarcă poza'))
    await u.apasa(u.buton('Închide'))
    a.res(ok({ ok: true, url: URL_OK, expira_in: 300 }))
    await u.asteapta(4)
    expect(img(u)).toBe(null)
    expect(urlUri).toEqual([])
  })

  it('demontarea eliberează URL-ul local al pozei deschise', async () => {
    pregateste()
    const u = await monteazaEcran()
    await u.pana(() => butoanePoza(u).length === 1)
    await u.apasa(butoanePoza(u)[0])
    await u.pana(() => !!img(u))
    await u.demonteaza()
    expect(eliberate).toEqual(['blob:test-1'])
  })
})

it('static: ecranul nu atinge Storage-ul direct; poza trece doar prin ajutorul edge (id-ul observației)', () => {
  const cod = readFileSync(new URL('./HrObservatiiPortal.jsx', import.meta.url), 'utf8').replace(/\r/g, '')
  expect(cod).not.toMatch(/\.storage\b|createSignedUrl|portal-observatii'/)
  expect(cod).toMatch(/veziPozaObservatie\(supabase, o\.id, \{ baza: import\.meta\.env\.VITE_SUPABASE_URL \}\)/)
  const ajutor = readFileSync(new URL('./hrObservatiiPoza.js', import.meta.url), 'utf8')
  expect(ajutor).toMatch(/client\.functions\.invoke\(FUNCTIE, \{ body: \{ actiune: ACTIUNE_VEZI, id \} \}\)/)
  expect(ajutor).not.toMatch(/\.storage\b|\.rpc\(|\.from\(/)
})
