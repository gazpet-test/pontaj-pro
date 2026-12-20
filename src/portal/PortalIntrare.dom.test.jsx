// Test de ecran (jsdom + react-dom) pentru activarea / intrarea angajatului în portal (F1d), pe traseul REAL: clic -> componentă -> edge
// (fals) -> client (fals: setSession / rpc / signOut). Fără rețea. Fără jsdom suita PICĂ explicit (domObligatoriu), ca restul testelor de ecran.
// Așteptările vin din brief / spec §5 și din contractul edge-ului (portalAcces.mjs), nu din codul testat (L25).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import PortalIntrare from './PortalIntrare.jsx'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'
import { MESAJE, STOCARE_DISPOZITIVE, salveazaDispozitiv } from './portalIntrareLogica.js'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }
const ID1 = '11111111-2222-4333-8444-555555555555', ID2 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const K1 = '1'.repeat(64), K2 = '2'.repeat(64)
const UID = '99999999-8888-4777-8666-555555555555'
const TICHET = 'e'.repeat(64), ACCESS = 'hdr.payload-acces.sig', REFRESH = 'refresh-secret-xyz'
// CSPRNG fals: octeții 0x10..0x2f (cheia așteptată calculată independent)
const cripto = { getRandomValues: vi.fn(a => { for (let i = 0; i < a.length; i++) a[i] = 16 + i; return a }) }
const CHEIE_ASTEPTATA = Array.from({ length: 32 }, (_, i) => (16 + i).toString(16)).join('')
const ok = data => ({ data, error: null, status: 200 })
const RETEA = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }
const REFUZ_42501 = { data: null, error: { code: '42501', message: 'PORTAL_ACCESS_DENIED' }, status: 403 }
const LOGIN_OK = { tip: 'ok', date: { ok: true, access_token: ACCESS, refresh_token: REFRESH, expires_at: 1, tichet: TICHET, expira_la: '2027-01-01T10:15:00+00:00' } }

// clientul portalului, fals: auth (setSession / signOut) + rpc; jurnalul de apeluri în ordine
function clientFals(rpc = {}) {
  const jurnal = []
  const client = {
    auth: {
      setSession: vi.fn(async s => { jurnal.push(['setSession', s]); return { data: { session: { user: { id: UID } } }, error: null } }),
      signOut: vi.fn(async o => { jurnal.push(['signOut', o]); return { error: null } }),
    },
    rpc: vi.fn(async (f, args) => { jurnal.push(['rpc', f, args]); const r = rpc[f]; return typeof r === 'function' ? r(args) : (r || ok({ ok: true, expira_la: '2027-01-01T10:15:00+00:00' })) }),
  }
  return { client, jurnal }
}
let consola
beforeEach(() => {
  cripto.getRandomValues.mockClear()
  consola =['log', 'info', 'warn', 'error', 'debug'].map(k => vi.spyOn(console, k).mockImplementation(() => {}))
})
afterEach(() => {
  curataTot()
  // nimic din ce e secret nu apare în consolă (nici în erori)
  const tot = JSON.stringify(consola.flatMap(s => s.mock.calls))
  for (const secret of ['583920', '271845', CHEIE_ASTEPTATA, K1, K2, TICHET, ACCESS, REFRESH, ID1, ID2]) expect(tot).not.toContain(secret)
  vi.restoreAllMocks()
  vi.useRealTimers()
})
const umple = async (u, { nume = 'Pop Ion', cod = 'abcde-23456', pin = '583920', pin2 = pin } = {}) => {
  await u.scrie(u.camp('Numele'), nume)
  await u.scrie(u.camp('Codul'), cod)
  await u.scrie(u.camp('PIN'), pin)
  await u.scrie(u.camp('PIN din nou'), pin2)
}
const cuDispozitiv = (...d) => { const st = mem(); for (const x of d) salveazaDispozitiv(st, x); return st }

domObligatoriu('Portal angajat - activare și intrare (jsdom + react-dom)', () => {
  it('activare C: clic -> POST cu corpul EXACT (cheie CSPRNG nouă, fără telefon); dispozitivul păstrat; apoi ecranul PIN', async () => {
    const storage = mem(), f = clientFals()
    const trimite = vi.fn(async () => ({ tip: 'ok', date: { ok: true, dispozitiv_id: ID1 } }))
    const laActivat = vi.fn()
    const u = await monteaza(<PortalIntrare client={f.client} trimite={trimite} storage={storage} cripto={cripto} laActivat={laActivat} />)
    expect(u.text()).toContain('Activează portalul')
    await umple(u, { nume: ' Pop Ion ' })
    expect(u.camp('Codul').value).toBe('ABCDE-23456')
    await u.apasa(u.buton('Activează'))
    expect(trimite).toHaveBeenCalledTimes(1)
    expect(trimite.mock.calls[0][0]).toEqual({ actiune: 'activare', nume: 'Pop Ion', telefon: null, cod: 'ABCDE23456', cheie: CHEIE_ASTEPTATA, pin: '583920' })
    expect(JSON.parse(storage.getItem(STOCARE_DISPOZITIVE))).toEqual([{ dispozitiv_id: ID1, cheie: CHEIE_ASTEPTATA, nume: 'Pop Ion' }])
    expect([...storage.m.keys()]).toEqual([STOCARE_DISPOZITIVE])           // PIN-ul nu se păstrează nicăieri
    expect(storage.getItem(STOCARE_DISPOZITIVE)).not.toContain('583920')
    expect(u.text()).toContain(MESAJE.ACTIVAT)
    expect(u.camp('PIN-ul tău')).not.toBe(null)
    expect(laActivat).toHaveBeenCalledTimes(1)
    expect(f.client.rpc).not.toHaveBeenCalled()
    expect(u.text()).not.toContain(CHEIE_ASTEPTATA)
  })

  it('refuz uniform -> mesaj generic, nimic păstrat; necunoscut -> reîncercarea trimite ACEEAȘI cheie (L05)', async () => {
    const storage = mem(), f = clientFals()
    const r = [{ tip: 'refuz' }, { tip: 'temporar' }, { tip: 'ok', date: { ok: true, dispozitiv_id: ID1 } }]
    const trimite = vi.fn(async () => r.shift())
    const u = await monteaza(<PortalIntrare client={f.client} trimite={trimite} storage={storage} cripto={cripto} />)
    await umple(u)
    await u.apasa(u.buton('Activează'))
    expect(u.text()).toContain(MESAJE.ACTIVARE_REFUZ)
    expect(storage.getItem(STOCARE_DISPOZITIVE)).toBe(null)
    await u.apasa(u.buton('Activează'))
    expect(u.text()).toContain(MESAJE.ACTIVARE_NECUNOSCUT)
    await u.apasa(u.buton('Activează'))
    expect(trimite).toHaveBeenCalledTimes(3)
    const chei = trimite.mock.calls.map(c => c[0].cheie)
    expect(new Set(chei).size).toBe(1)
    expect(cripto.getRandomValues).toHaveBeenCalledTimes(1)
    expect(u.text()).toContain(MESAJE.ACTIVAT)
  })

  it('pin_slab / dispozitive_maxim (după un cod valid) au mesajul lor; edge-ul oprit = „nu e pornit”', async () => {
    const storage = mem(), f = clientFals()
    const r = [{ tip: 'pin_slab' }, { tip: 'dispozitive_maxim' }, { tip: 'indisponibil' }]
    const trimite = vi.fn(async () => r.shift())
    const u = await monteaza(<PortalIntrare client={f.client} trimite={trimite} storage={storage} cripto={cripto} />)
    await umple(u)
    await u.apasa(u.buton('Activează'))
    expect(u.text()).toContain(MESAJE.ACTIVARE_PIN_SLAB)
    expect(u.camp('PIN').value).toBe('')                    // PIN-ul refuzat se scrie din nou
    await u.scrie(u.camp('PIN'), '271845'); await u.scrie(u.camp('PIN din nou'), '271845')
    await u.apasa(u.buton('Activează'))
    expect(u.text()).toContain(MESAJE.ACTIVARE_MAXIM)
    await u.apasa(u.buton('Activează'))
    expect(u.text()).toContain(MESAJE.INDISPONIBIL)
    expect(storage.getItem(STOCARE_DISPOZITIVE)).toBe(null)
  })

  it('validările locale NU trimit nimic: nume dintr-un cuvânt, cod greșit, PIN slab, PIN-uri diferite, telefon fără stocare', async () => {
    const f = clientFals(), trimite = vi.fn()
    const u = await monteaza(<PortalIntrare client={f.client} trimite={trimite} storage={mem()} cripto={cripto} />)
    await umple(u, { nume: 'Ion' }); await u.apasa(u.buton('Activează'))
    expect(u.text()).toContain(MESAJE.NUME_INVALID)
    await umple(u, { cod: 'ABCDE-2345O' }); await u.apasa(u.buton('Activează'))
    expect(u.text()).toContain(MESAJE.COD_LITERE)
    await umple(u, { pin: '123456' }); await u.apasa(u.buton('Activează'))
    expect(u.text()).toContain(MESAJE.PIN_SLAB)
    await umple(u, { pin: '121212' }); await u.apasa(u.buton('Activează'))
    expect(u.text()).toContain(MESAJE.PIN_SLAB)
    await umple(u, { pin: '583920', pin2: '583921' }); await u.apasa(u.buton('Activează'))
    expect(u.text()).toContain(MESAJE.PIN_DIFERIT)
    expect(trimite).not.toHaveBeenCalled()
    curataTot()
    const blocat = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') }, removeItem: () => {} }
    const u2 = await monteaza(<PortalIntrare client={f.client} trimite={trimite} storage={blocat} cripto={cripto} />)
    await umple(u2); await u2.apasa(u2.buton('Activează'))
    expect(u2.text()).toContain(MESAJE.STOCARE)
    expect(trimite).not.toHaveBeenCalled()
    expect(cripto.getRandomValues).not.toHaveBeenCalled()
  })

  it('codul din QR vine precompletat (24 de caractere)', async () => {
    const f = clientFals(), trimite = vi.fn(async () => ({ tip: 'refuz' }))
    const u = await monteaza(<PortalIntrare client={f.client} trimite={trimite} storage={cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })} cripto={cripto}
      codInitial="ABCDE23456ABCDE23456ABCD" />)
    expect(u.text()).toContain('Codul din QR a fost preluat')
    expect(u.camp('Codul').value).toBe('ABCDE23456ABCDE23456ABCD')
    await u.scrie(u.camp('Numele'), 'Vasile Ana'); await u.scrie(u.camp('PIN'), '271845'); await u.scrie(u.camp('PIN din nou'), '271845')
    await u.apasa(u.buton('Activează'))
    expect(trimite.mock.calls[0][0].cod).toBe('ABCDE23456ABCDE23456ABCD')
  })

  it('intrare: POST login cu dispozitivul + cheia + numele + PIN; setSession -> fn_portal_sesiune_porneste(tichet) -> abia apoi portalul', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = clientFals()
    const trimite = vi.fn(async () => LOGIN_OK)
    const u = await monteaza(<PortalIntrare client={f.client} trimite={trimite} storage={storage} cripto={cripto} />)
    expect(u.text()).toContain('Intră în portal')
    expect(u.text()).toContain('Pop Ion')
    await u.scrie(u.camp('PIN-ul tău'), '583920')
    await u.apasa(u.buton('Intră'))
    expect(trimite.mock.calls[0][0]).toEqual({ actiune: 'login', dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion', pin: '583920' })
    expect(f.jurnal.map(x => x[0] === 'rpc' ? x[1] : x[0])).toEqual(['setSession', 'fn_portal_sesiune_porneste'])
    expect(f.jurnal[0][1]).toEqual({ access_token: ACCESS, refresh_token: REFRESH })
    expect(f.jurnal[1][2]).toEqual({ p_tichet: TICHET })
    expect(u.text()).toContain('Bine ai venit')
    expect(u.text()).toContain('Mai ai 15 minute')
    // sesiunea, tichetul și PIN-ul NU ajung în stocarea telefonului și nici pe ecran
    expect([...storage.m.keys()]).toEqual([STOCARE_DISPOZITIVE])
    const st = storage.getItem(STOCARE_DISPOZITIVE)
    for (const s of [TICHET, ACCESS, REFRESH, '583920']) { expect(st).not.toContain(s); expect(u.d.body.innerHTML).not.toContain(s) }
    expect(u.d.body.innerHTML).not.toContain(K1)
  })

  it('refuz la intrare: mesaj generic, PIN-ul se golește; la a 5-a: „prea multe încercări”; fără sesiune', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = clientFals(), trimite = vi.fn(async () => ({ tip: 'refuz' }))
    const u = await monteaza(<PortalIntrare client={f.client} trimite={trimite} storage={storage} cripto={cripto} />)
    for (let i = 1; i <= 5; i++) {
      await u.scrie(u.camp('PIN-ul tău'), '583920')
      await u.apasa(u.buton('Intră'))
      expect(u.camp('PIN-ul tău').value).toBe('')
      expect(u.text()).toContain(i < 5 ? MESAJE.LOGIN_REFUZ : MESAJE.LOGIN_BLOCAT)
    }
    expect(f.client.auth.setSession).not.toHaveBeenCalled()
    expect(f.client.rpc).not.toHaveBeenCalled()
  })

  it('„temporar” la intrare = încearcă din nou (nu refuz); sesiune cu formă greșită = nefolosită', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = clientFals()
    const r = [{ tip: 'temporar' }, { tip: 'ok', date: { ...LOGIN_OK.date, tichet: 'scurt' } }]
    const trimite = vi.fn(async () => r.shift())
    const u = await monteaza(<PortalIntrare client={f.client} trimite={trimite} storage={storage} cripto={cripto} />)
    for (let i = 0; i < 2; i++) {
      await u.scrie(u.camp('PIN-ul tău'), '583920'); await u.apasa(u.buton('Intră'))
      expect(u.text()).toContain(MESAJE.TEMPORAR)
    }
    expect(f.client.auth.setSession).not.toHaveBeenCalled()
  })

  it('tichetul refuzat (42501) -> sesiunea se șterge (signOut local), fără portal', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = clientFals({ fn_portal_sesiune_porneste: REFUZ_42501 })
    const u = await monteaza(<PortalIntrare client={f.client} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await u.scrie(u.camp('PIN-ul tău'), '583920'); await u.apasa(u.buton('Intră'))
    expect(u.text()).toContain(MESAJE.TEMPORAR)
    expect(u.text()).not.toContain('Bine ai venit')
    expect(f.client.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('pornirea cu rezultat necunoscut (rețea) se lămurește întrebând serverul: stare ok -> portal; stare refuzată -> fără portal', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = clientFals({ fn_portal_sesiune_porneste: RETEA })
    const u = await monteaza(<PortalIntrare client={f.client} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await u.scrie(u.camp('PIN-ul tău'), '583920'); await u.apasa(u.buton('Intră'))
    expect(f.jurnal.filter(x => x[0] === 'rpc').map(x => x[1])).toEqual(['fn_portal_sesiune_porneste', 'fn_portal_sesiune_stare'])
    expect(u.text()).toContain('Bine ai venit')
    curataTot()
    const g = clientFals({ fn_portal_sesiune_porneste: RETEA, fn_portal_sesiune_stare: REFUZ_42501 })
    const u2 = await monteaza(<PortalIntrare client={g.client} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await u2.scrie(u2.camp('PIN-ul tău'), '583920'); await u2.apasa(u2.buton('Intră'))
    expect(u2.text()).not.toContain('Bine ai venit')
    expect(g.client.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    // porneste NU se repetă orb (tichetul e de unică folosință)
    expect(g.jurnal.filter(x => x[1] === 'fn_portal_sesiune_porneste').length).toBe(1)
  })

  it('expirarea după 15 minute (ceas fals): la revenirea în pagină se cere din nou PIN-ul; sesiunea e închisă', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = clientFals()
    let ceas = Date.UTC(2027, 0, 1, 10, 0, 0)
    const u = await monteaza(<PortalIntrare client={f.client} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} acum={() => ceas} />)
    await u.scrie(u.camp('PIN-ul tău'), '583920'); await u.apasa(u.buton('Intră'))
    expect(u.text()).toContain('Bine ai venit')
    ceas += 14 * 60000 + 59000                                // încă în termen
    await u.act(async () => { u.d.dispatchEvent(new u.j.window.Event('visibilitychange')) }); await u.asteapta()
    expect(u.text()).toContain('Bine ai venit')
    ceas += 1000                                              // minutul 15
    await u.act(async () => { u.d.dispatchEvent(new u.j.window.Event('visibilitychange')) }); await u.asteapta()
    await u.pana(() => u.text().includes(MESAJE.EXPIRAT))
    expect(u.text()).not.toContain('Bine ai venit')
    expect(u.camp('PIN-ul tău')).not.toBe(null)
    expect(f.jurnal.some(x => x[1] === 'fn_portal_sesiune_inchide')).toBe(true)
    expect(f.client.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('serverul spune că sesiunea nu mai e validă (verificarea de la minut) -> se cere PIN-ul; rețeaua căzută NU închide', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    let stare = RETEA
    const f = clientFals({ fn_portal_sesiune_stare: () => stare })
    const u = await monteaza(<PortalIntrare client={f.client} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await u.scrie(u.camp('PIN-ul tău'), '583920'); await u.apasa(u.buton('Intră'))
    expect(u.text()).toContain('Bine ai venit')
    await u.act(async () => { vi.advanceTimersByTime(60000) }); await u.asteapta()
    expect(u.text()).toContain('Bine ai venit')                // necunoscut != expirat
    stare = REFUZ_42501
    await u.act(async () => { vi.advanceTimersByTime(60000) }); await u.asteapta()
    await u.pana(() => u.text().includes(MESAJE.EXPIRAT))
  })

  it('ieșirea: fn_portal_sesiune_inchide + signOut local, înapoi la PIN', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = clientFals()
    const u = await monteaza(<PortalIntrare client={f.client} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await u.scrie(u.camp('PIN-ul tău'), '583920'); await u.apasa(u.buton('Intră'))
    await u.apasa(u.buton('Ieșire'))
    const ordine = f.jurnal.map(x => x[0] === 'rpc' ? x[1] : x[0])
    expect(ordine.slice(-2)).toEqual(['fn_portal_sesiune_inchide', 'signOut'])
    expect(f.client.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(u.text()).toContain(MESAJE.IESIT)
    expect(u.camp('PIN-ul tău')).not.toBe(null)
  })

  it('telefon comun: lista numelor (fără cheie / PIN), alegi numele -> login cu dispozitivul LUI', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' }, { dispozitiv_id: ID2, cheie: K2, nume: 'Vasile Ana' })
    const f = clientFals(), trimite = vi.fn(async () => ({ tip: 'refuz' }))
    const u = await monteaza(<PortalIntrare client={f.client} trimite={trimite} storage={storage} cripto={cripto} />)
    expect(u.text()).toContain('Cine intră?')
    expect(u.text()).toContain('Pop Ion')
    expect(u.text()).toContain('Vasile Ana')
    for (const s of [K1, K2, ID1, ID2]) expect(u.d.body.innerHTML).not.toContain(s)
    await u.apasa(u.buton('Pop Ion'))
    await u.scrie(u.camp('PIN-ul tău'), '583920'); await u.apasa(u.buton('Intră'))
    expect(trimite.mock.calls[0][0]).toEqual({ actiune: 'login', dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion', pin: '583920' })
    await u.apasa(u.buton('Nu ești tu? Alege alt nume'))
    await u.apasa(u.buton('Vasile Ana'))
    await u.scrie(u.camp('PIN-ul tău'), '271845'); await u.apasa(u.buton('Intră'))
    expect(trimite.mock.calls[1][0]).toEqual({ actiune: 'login', dispozitiv_id: ID2, cheie: K2, nume: 'Vasile Ana', pin: '271845' })
    // scoaterea unui nume de pe telefon (doar local, cu confirmare)
    u.j.window.confirm = vi.fn(() => true)
    const conf = vi.fn(() => true); globalThis.window.confirm = conf
    await u.apasa(u.buton('Scoate numele meu de pe acest telefon'))
    expect(conf).toHaveBeenCalledTimes(1)
    expect(JSON.parse(storage.getItem(STOCARE_DISPOZITIVE)).map(x => x.dispozitiv_id)).toEqual([ID1])
    expect(u.text()).toContain('Pop Ion')
    expect(trimite).toHaveBeenCalledTimes(2)
  })

  it('calea B (SMS) e ascunsă implicit; pornită explicit: cererea SMS trimite numele + telefonul normalizat, apoi codul de 6 cifre', async () => {
    const f = clientFals()
    const u0 = await monteaza(<PortalIntrare client={f.client} trimite={vi.fn()} storage={mem()} cripto={cripto} />)
    expect(u0.text()).not.toContain('SMS')
    curataTot()
    const trimite = vi.fn(async c => (c.actiune === 'sms' ? { tip: 'ok', date: { ok: true } } : { tip: 'refuz' }))
    const u = await monteaza(<PortalIntrare client={f.client} trimite={trimite} storage={mem()} cripto={cripto} smsActiv />)
    await u.apasa(u.buton('Primește-l prin SMS'))
    await u.scrie(u.camp('Numele'), 'Pop Ion'); await u.scrie(u.camp('Telefon'), '0722 123 456')
    await u.apasa(u.buton('Trimite-mi codul prin SMS'))
    expect(trimite.mock.calls[0][0]).toEqual({ actiune: 'sms', nume: 'Pop Ion', telefon: '+40722123456' })
    expect(u.text()).toContain(MESAJE.SMS_TRIMIS)
    await u.scrie(u.camp('Codul'), '12a3456'); await u.scrie(u.camp('PIN'), '583920'); await u.scrie(u.camp('PIN din nou'), '583920')
    await u.apasa(u.buton('Activează'))
    expect(trimite.mock.calls[1][0]).toEqual({ actiune: 'activare', nume: 'Pop Ion', telefon: '+40722123456', cod: '123456', cheie: CHEIE_ASTEPTATA, pin: '583920' })
  })
})
