// Sesiunea portalului cu SDK-ul REAL (@supabase/supabase-js din lockfile), transport fals (fetch stub), fără rețea — Jakarinos r2 P1-1:
// după dezafectare clientul nu mai are niciun token (nici în realtime), nu mai poate trimite nimic ca utilizator, nu are modul Auth (deci
// niciun ascultător / reîmprospătare / stocare internă), iar revocarea (inchide + logout) se termină și la 503, și la cerere agățată.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { creeazaSesiunePortal, revocaAccesPortal } from './portalClient.js'

const URL_SB = 'https://proiect-test.supabase.co', ANON = 'cheie-publica-test'
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMTExMTExMS0yMjIyLTQzMzMtODQ0NC01NTU1NTU1NTU1NTUifQ.semnatura'
const raspuns = (status, corp) => new Response(JSON.stringify(corp), { status, headers: { 'content-type': 'application/json' } })
const autorizare = init => { const h = new Headers(init?.headers || {}); return h.get('authorization') }

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('sesiunea portalului (SDK real, transport fals)', () => {
  it('cu token: RPC-ul pleacă cu tokenul; după dezafectare: nimic nu mai pleacă ca utilizator, tokenul e întors o singură dată', async () => {
    const fetchFals = vi.fn(async () => raspuns(200, { ok: true }))
    vi.stubGlobal('fetch', fetchFals)
    const s = creeazaSesiunePortal({ url: URL_SB, cheiePublica: ANON })
    s.instaleaza(TOKEN)
    const r1 = await s.client.rpc('fn_portal_sesiune_stare')
    expect(r1.error).toBe(null)
    expect(fetchFals).toHaveBeenCalledTimes(1)
    expect(String(fetchFals.mock.calls[0][0])).toContain('/rest/v1/rpc/fn_portal_sesiune_stare')
    expect(autorizare(fetchFals.mock.calls[0][1])).toBe(`Bearer ${TOKEN}`)
    expect(s.dezafecteaza()).toBe(TOKEN)
    expect(s.dezafecteaza()).toBe(null)                          // a doua oară: nimic de întors
    const r2 = await s.client.rpc('fn_portal_sesiune_stare')
    expect(fetchFals).toHaveBeenCalledTimes(1)                   // garda comună a oprit cererea fără token de utilizator
    expect(r2.error?.code).toBe('FARA_SESIUNE')
    // realtime nu mai ține tokenul DUPĂ câteva microtask-uri (își recitește tokenul din aceeași variabilă, acum nulă) — nu sincron (Jakarinos r3)
    await new Promise(r => setTimeout(r, 10))
    expect(s.client.realtime.accessTokenValue ?? null).toBe(null)
  })

  it('fără modulul Auth: nicio sesiune / ascultător / reîmprospătare internă a SDK-ului (supabase.auth nu există)', () => {
    vi.stubGlobal('fetch', vi.fn())
    const s = creeazaSesiunePortal({ url: URL_SB, cheiePublica: ANON })
    expect(() => s.client.auth.getSession).toThrow(/accessToken option/)
    expect(() => s.client.auth.setSession).toThrow(/accessToken option/)
  })

  it('tokenul nu e citit decât din variabilă: o sesiune nouă nu vede tokenul alteia', async () => {
    const fetchFals = vi.fn(async () => raspuns(200, { ok: true }))
    vi.stubGlobal('fetch', fetchFals)
    const a = creeazaSesiunePortal({ url: URL_SB, cheiePublica: ANON }), b = creeazaSesiunePortal({ url: URL_SB, cheiePublica: ANON })
    a.instaleaza(TOKEN)
    const rb = await b.client.rpc('fn_portal_sesiune_stare')
    expect(rb.error?.code).toBe('FARA_SESIUNE')
    expect(fetchFals).not.toHaveBeenCalled()
  })

  it('revocarea: fn_portal_sesiune_inchide + logout scope=local cu tokenul; se termină și la 503', async () => {
    const fetchFals = vi.fn(async () => raspuns(503, { message: 'Service Unavailable' }))
    vi.stubGlobal('fetch', fetchFals)
    await revocaAccesPortal(TOKEN, { url: URL_SB, cheiePublica: ANON, fetchFn: fetchFals, termenMs: 50 })
    const adrese = fetchFals.mock.calls.map(c => String(c[0]))
    expect(adrese[0]).toContain('/rest/v1/rpc/fn_portal_sesiune_inchide')
    expect(adrese[1]).toBe(`${URL_SB}/auth/v1/logout?scope=local`)
    for (const c of fetchFals.mock.calls) expect(autorizare(c[1])).toBe(`Bearer ${TOKEN}`)
    expect(fetchFals.mock.calls[1][1].method).toBe('POST')
  })

  it('revocarea cu cereri AGĂȚATE se termină după termen (nu ține nimic deschis)', async () => {
    const agatat = vi.fn((u, init) => new Promise((_, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('abort')))))
    vi.stubGlobal('fetch', agatat)
    const t0 = Date.now()
    await revocaAccesPortal(TOKEN, { url: URL_SB, cheiePublica: ANON, fetchFn: agatat, termenMs: 40 })
    expect(Date.now() - t0).toBeLessThan(1000)
    expect(agatat).toHaveBeenCalledTimes(2)
  })

  it('fără token / fără adresă: nimic trimis', async () => {
    const f = vi.fn()
    await revocaAccesPortal(null, { url: URL_SB, cheiePublica: ANON, fetchFn: f })
    await revocaAccesPortal('', { url: URL_SB, cheiePublica: ANON, fetchFn: f })
    await revocaAccesPortal(TOKEN, { url: '', cheiePublica: ANON, fetchFn: f })
    expect(f).not.toHaveBeenCalled()
  })
})
