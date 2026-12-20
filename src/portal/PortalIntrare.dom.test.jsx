// Test de ecran (jsdom + react-dom) pentru activarea / intrarea angajatului în portal (F1d), pe traseul REAL: clic -> componentă -> edge
// (fals) -> sesiunea portalului (falsă: instaleaza / dezafecteaza / client.rpc; o sesiune NOUĂ la fiecare intrare) + revocarea (spion).
// Comportamentul SDK-ului real (token golit, fără modul Auth, revocare la 503 / agățată) e testat în portalClient.test.js. Fără rețea. Fără jsdom suita PICĂ explicit
// (domObligatoriu), ca restul testelor de ecran. Așteptările vin din brief / spec §5 și din contractul edge-ului (portalAcces.mjs), nu din
// codul testat (L25); constatările Jakarinos r1 au fiecare testul lor (marcate „r1 P…”).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import PortalIntrare from './PortalIntrare.jsx'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'
import { MESAJE, STOCARE_DISPOZITIVE, salveazaDispozitiv } from './portalIntrareLogica.js'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }
const ID1 = '11111111-2222-4333-8444-555555555555', ID2 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const K1 = '1'.repeat(64), K2 = '2'.repeat(64)
const UID = '99999999-8888-4777-8666-555555555555'
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const TICHET = 'e'.repeat(64), ACCESS = `${b64u({ alg: 'HS256' })}.${b64u({ sub: UID, role: 'teren' })}.semnatura-test`, REFRESH = 'refresh-secret-xyz'
// CSPRNG fals: la fiecare apel octeții încep de la alt număr (cheile așteptate se calculează independent)
let apelCripto = 0
const cripto = { getRandomValues: vi.fn(a => { const b = 16 + 40 * apelCripto++; for (let i = 0; i < a.length; i++) a[i] = (b + i) % 256; return a }) }
const cheieNr = n => Array.from({ length: 32 }, (_, i) => ((16 + 40 * n + i) % 256).toString(16).padStart(2, '0')).join('')
const ok = data => ({ data, error: null, status: 200 })
const RETEA = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }
const REFUZ_42501 = { data: null, error: { code: '42501', message: 'PORTAL_ACCESS_DENIED' }, status: 403 }
const LOGIN_OK = { tip: 'ok', date: { ok: true, access_token: ACCESS, refresh_token: REFRESH, expires_at: 1, tichet: TICHET, expira_la: '2027-01-01T10:15:00+00:00' } }
const nicioData = () => new Promise(() => {})   // cerere agățată

// fabrica de sesiuni ale portalului, falsă (ca portalClient.creeazaSesiunePortal): fiecare sesiune are id-ul ei și tokenul într-o variabilă;
// după dezafectare, client.rpc se comportă ca garda comună (401 FARA_SESIUNE, nimic trimis). revocaAcces = spion (tokenurile revocate).
function fabrica(rpc = {}, { revoca = null } = {}) {
  const jurnal = [], sesiuni = [], revocari = []
  const creeazaSesiune = vi.fn(() => {
    const id = sesiuni.length + 1
    let tok = null
    const s = {
      id,
      token: () => tok,
      instaleaza: vi.fn(t => { jurnal.push([id, 'instaleaza', t]); tok = t }),
      dezafecteaza: vi.fn(() => { jurnal.push([id, 'dezafecteaza']); const v = tok; tok = null; return v }),
      client: {
        rpc: vi.fn(async (fn, args) => {
          if (!tok) { jurnal.push([id, 'blocat', fn]); return { data: null, error: { code: 'FARA_SESIUNE', message: 'Fără sesiune' }, status: 401 } }
          jurnal.push([id, 'rpc', fn, args])
          const r = rpc[fn]
          return typeof r === 'function' ? r(args) : (r || ok({ ok: true, expira_la: '2027-01-01T10:15:00+00:00' }))
        }),
      },
    }
    sesiuni.push(s)
    return s
  })
  const revocaAcces = vi.fn(t => { jurnal.push([0, 'revoca', t]); revocari.push(t); return revoca ? revoca(t) : Promise.resolve() })
  const pasi = () => jurnal.map(x => (x[1] === 'rpc' ? x[2] : x[1]))
  return { creeazaSesiune, revocaAcces, jurnal, sesiuni, revocari, pasi }
}
let consola
beforeEach(() => {
  cripto.getRandomValues.mockClear(); apelCripto = 0
  consola = ['log', 'info', 'warn', 'error', 'debug'].map(k => vi.spyOn(console, k).mockImplementation(() => {}))
})
afterEach(() => {
  curataTot()
  // nimic din ce e secret nu apare în consolă (nici în erori)
  const tot = JSON.stringify(consola.flatMap(s => s.mock.calls))
  for (const secret of ['583920', '271845', cheieNr(0), cheieNr(1), K1, K2, TICHET, ACCESS, REFRESH, ID1, ID2]) expect(tot).not.toContain(secret)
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
const intra = async (u, pin = '583920') => { await u.scrie(u.camp('PIN-ul tău'), pin); await u.apasa(u.buton('Intră')) }
const vizibil = async u => { await u.act(async () => { u.d.dispatchEvent(new u.j.window.Event('visibilitychange')) }); await u.asteapta() }

domObligatoriu('Portal angajat - activare și intrare (jsdom + react-dom)', () => {
  it('activare C: clic -> POST cu corpul EXACT (cheie CSPRNG nouă, fără telefon); dispozitivul păstrat; apoi ecranul PIN', async () => {
    const storage = mem(), f = fabrica()
    const trimite = vi.fn(async () => ({ tip: 'ok', date: { ok: true, dispozitiv_id: ID1 } }))
    const laActivat = vi.fn()
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={storage} cripto={cripto} laActivat={laActivat} />)
    expect(u.text()).toContain('Activează portalul')
    await umple(u, { nume: ' Pop Ion ' })
    expect(u.camp('Codul').value).toBe('ABCDE-23456')
    await u.apasa(u.buton('Activează'))
    expect(trimite).toHaveBeenCalledTimes(1)
    expect(trimite.mock.calls[0][0]).toEqual({ actiune: 'activare', nume: 'Pop Ion', telefon: null, cod: 'ABCDE23456', cheie: cheieNr(0), pin: '583920' })
    const salvat = JSON.parse(storage.getItem(STOCARE_DISPOZITIVE))
    expect(salvat).toEqual([{ dispozitiv_id: ID1, cheie: cheieNr(0), nume: 'Pop Ion', activat_la: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }])
    expect([...storage.m.keys()]).toEqual([STOCARE_DISPOZITIVE])           // PIN-ul nu se păstrează nicăieri
    expect(storage.getItem(STOCARE_DISPOZITIVE)).not.toContain('583920')
    expect(u.text()).toContain(MESAJE.ACTIVAT)
    expect(u.camp('PIN-ul tău')).not.toBe(null)
    expect(laActivat).toHaveBeenCalledTimes(1)
    expect(f.creeazaSesiune).not.toHaveBeenCalled()                         // activarea nu creează nicio sesiune
    expect(u.d.body.innerHTML).not.toContain(cheieNr(0))
  })

  it('refuz uniform -> mesaj generic, nimic păstrat; necunoscut -> reîncercarea ACELEIAȘI activări trimite ACEEAȘI cheie (L05)', async () => {
    const storage = mem(), f = fabrica()
    const r = [{ tip: 'refuz' }, { tip: 'temporar' }, { tip: 'ok', date: { ok: true, dispozitiv_id: ID1 } }]
    const trimite = vi.fn(async () => r.shift())
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={storage} cripto={cripto} />)
    await umple(u)
    await u.apasa(u.buton('Activează'))
    expect(u.text()).toContain(MESAJE.ACTIVARE_REFUZ)
    expect(storage.getItem(STOCARE_DISPOZITIVE)).toBe(null)
    await u.apasa(u.buton('Activează'))
    expect(u.text()).toContain(MESAJE.ACTIVARE_NECUNOSCUT)
    await u.apasa(u.buton('Activează'))
    expect(trimite).toHaveBeenCalledTimes(3)
    expect(new Set(trimite.mock.calls.map(c => c[0].cheie))).toEqual(new Set([cheieNr(0)]))
    expect(cripto.getRandomValues).toHaveBeenCalledTimes(1)
    expect(u.text()).toContain(MESAJE.ACTIVAT)
  })

  it('r1 P2-6: după un rezultat necunoscut, un COD NOU (sau alt nume) = intenție nouă = cheie nouă; înapoi la codul vechi = cheia lui', async () => {
    const f = fabrica(), trimite = vi.fn(async () => ({ tip: 'temporar' }))
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={mem()} cripto={cripto} />)
    await umple(u, { cod: 'ABCDE-23456' }); await u.apasa(u.buton('Activează'))
    await u.apasa(u.buton('Activează'))                                     // aceeași activare: aceeași cheie
    await umple(u, { cod: 'FGHJK-23456' }); await u.apasa(u.buton('Activează'))   // cod nou de la HR: cheie nouă
    await umple(u, { cod: 'FGHJK-23456', nume: 'Vasile Ana' }); await u.apasa(u.buton('Activează'))
    const chei = trimite.mock.calls.map(c => c[0].cheie)
    expect(chei[0]).toBe(cheieNr(0))
    expect(chei[1]).toBe(cheieNr(0))
    expect(chei[2]).toBe(cheieNr(1))
    expect(chei[3]).toBe(cheieNr(2))
  })

  it('pin_slab / dispozitive_maxim (după un cod valid) au mesajul lor; edge-ul oprit = „nu e pornit”', async () => {
    const storage = mem(), f = fabrica()
    const r = [{ tip: 'pin_slab' }, { tip: 'dispozitive_maxim' }, { tip: 'indisponibil' }]
    const trimite = vi.fn(async () => r.shift())
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={storage} cripto={cripto} />)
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
    const f = fabrica(), trimite = vi.fn()
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={mem()} cripto={cripto} />)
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
    const u2 = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={blocat} cripto={cripto} />)
    await umple(u2); await u2.apasa(u2.buton('Activează'))
    expect(u2.text()).toContain(MESAJE.STOCARE)
    expect(trimite).not.toHaveBeenCalled()
    expect(cripto.getRandomValues).not.toHaveBeenCalled()
  })

  it('r1 P2-4: un cod HR valid format numai din cifre 2-9 pleacă la server', async () => {
    const f = fabrica(), trimite = vi.fn(async () => ({ tip: 'refuz' }))
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={mem()} cripto={cripto} />)
    await umple(u, { cod: '23456-78923' }); await u.apasa(u.buton('Activează'))
    expect(trimite.mock.calls[0][0].cod).toBe('2345678923')
  })

  it('r1 P2-5: omonimii pe același telefon rămân DOUĂ intrări (cu ziua activării); la 10 nume activarea e refuzată ÎNAINTE de trimitere', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion', activat_la: '2026-12-19' })
    const f = fabrica(), trimite = vi.fn(async () => ({ tip: 'ok', date: { ok: true, dispozitiv_id: ID2 } }))
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={storage} cripto={cripto} codInitial="ABCDE23456" />)
    await umple(u, { nume: 'Ion Pop', cod: 'ABCDE23456' }); await u.apasa(u.buton('Activează'))
    expect(JSON.parse(storage.getItem(STOCARE_DISPOZITIVE)).map(x => x.dispozitiv_id)).toEqual([ID2, ID1])
    await u.apasa(u.buton('Nu ești tu? Alege alt nume'))
    expect(u.text()).toContain('activat pe 19.12.2026')
    expect(u.butoane().filter(b => /Pop Ion|Ion Pop/.test(b.textContent)).length).toBe(2)
    curataTot()
    // plafonul: 10 intrări -> nimic trimis, nimic eliminat
    const plin = mem()
    for (let i = 0; i < 10; i++) salveazaDispozitiv(plin, { dispozitiv_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, cheie: 'c'.repeat(64), nume: `Nume Test${'x'.repeat(i)}` })
    const inainte = plin.getItem(STOCARE_DISPOZITIVE)
    const t2 = vi.fn()
    const u2 = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={t2} storage={plin} cripto={cripto} codInitial="ABCDE23456" />)
    await umple(u2, { cod: 'ABCDE23456' }); await u2.apasa(u2.buton('Activează'))
    expect(u2.text()).toContain(MESAJE.PREA_MULTE_NUME)
    expect(t2).not.toHaveBeenCalled()
    expect(plin.getItem(STOCARE_DISPOZITIVE)).toBe(inainte)
  })

  it('codul din QR vine precompletat (24 de caractere)', async () => {
    const f = fabrica(), trimite = vi.fn(async () => ({ tip: 'refuz' }))
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })} cripto={cripto}
      codInitial="ABCDE23456ABCDE23456ABCD" />)
    expect(u.text()).toContain('Codul din QR a fost preluat')
    expect(u.camp('Codul').value).toBe('ABCDE23456ABCDE23456ABCD')
    await u.scrie(u.camp('Numele'), 'Vasile Ana'); await u.scrie(u.camp('PIN'), '271845'); await u.scrie(u.camp('PIN din nou'), '271845')
    await u.apasa(u.buton('Activează'))
    expect(trimite.mock.calls[0][0].cod).toBe('ABCDE23456ABCDE23456ABCD')
  })

  it('intrare: POST login cu dispozitivul + cheia + numele + PIN; sesiune NOUĂ: tokenul instalat -> fn_portal_sesiune_porneste(tichet) -> abia apoi portalul', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = fabrica()
    const trimite = vi.fn(async () => LOGIN_OK)
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={storage} cripto={cripto} />)
    expect(u.text()).toContain('Intră în portal')
    expect(u.text()).toContain('Pop Ion')
    expect(f.creeazaSesiune).not.toHaveBeenCalled()
    await intra(u)
    expect(trimite.mock.calls[0][0]).toEqual({ actiune: 'login', dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion', pin: '583920' })
    expect(f.sesiuni.length).toBe(1)
    // 20270307c: portalul contului teren întreabă apoi (doar citire) dacă arată butonul Probe — DUPĂ pornirea sesiunii, cu clientul ei
    expect(f.pasi()).toEqual(['instaleaza', 'fn_portal_sesiune_porneste', 'probe_teren_acces'])
    expect(f.jurnal[0][2]).toBe(ACCESS)
    expect(f.jurnal[1][3]).toEqual({ p_tichet: TICHET })
    expect(JSON.stringify(f.jurnal)).not.toContain(REFRESH)            // refresh_token-ul nu se păstrează / folosește nicăieri
    expect(u.text()).toContain('Bine ai venit')
    expect(u.text()).toContain('Mai ai 15 minute')
    // sesiunea, tichetul și PIN-ul NU ajung în stocarea telefonului și nici pe ecran
    expect([...storage.m.keys()]).toEqual([STOCARE_DISPOZITIVE])
    const st = storage.getItem(STOCARE_DISPOZITIVE)
    for (const s of [TICHET, ACCESS, REFRESH, '583920']) { expect(st).not.toContain(s); expect(u.d.body.innerHTML).not.toContain(s) }
    expect(u.d.body.innerHTML).not.toContain(K1)
  })

  it('refuz la intrare: mesaj generic, PIN-ul se golește; la a 5-a: „prea multe încercări”; niciun client creat', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = fabrica(), trimite = vi.fn(async () => ({ tip: 'refuz' }))
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={storage} cripto={cripto} />)
    for (let i = 1; i <= 5; i++) {
      await intra(u)
      expect(u.camp('PIN-ul tău').value).toBe('')
      expect(u.text()).toContain(i < 5 ? MESAJE.LOGIN_REFUZ : MESAJE.LOGIN_BLOCAT)
    }
    expect(f.creeazaSesiune).not.toHaveBeenCalled()
  })

  it('„temporar” la intrare = încearcă din nou (nu refuz); sesiune cu formă greșită = nefolosită', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = fabrica()
    const r = [{ tip: 'temporar' }, { tip: 'ok', date: { ...LOGIN_OK.date, tichet: 'scurt' } }, { tip: 'ok', date: { ...LOGIN_OK.date, access_token: 'fara.sub.valid' } }]
    const trimite = vi.fn(async () => r.shift())
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={storage} cripto={cripto} />)
    for (let i = 0; i < 3; i++) { await intra(u); expect(u.text()).toContain(MESAJE.TEMPORAR) }
    expect(f.creeazaSesiune).not.toHaveBeenCalled()
  })

  it('tichetul refuzat (42501) -> sesiunea dezafectată + revocată în fundal, fără portal', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = fabrica({ fn_portal_sesiune_porneste: REFUZ_42501 })
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await intra(u)
    expect(u.text()).toContain(MESAJE.TEMPORAR)
    expect(u.text()).not.toContain('Bine ai venit')
    expect(f.sesiuni[0].token()).toBe(null)
    expect(f.revocari).toEqual([ACCESS])
  })

  it('pornirea cu rezultat necunoscut (rețea) se lămurește întrebând serverul: stare ok -> portal; stare refuzată -> fără portal', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = fabrica({ fn_portal_sesiune_porneste: RETEA })
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await intra(u)
    expect(f.pasi()).toEqual(['instaleaza', 'fn_portal_sesiune_porneste', 'fn_portal_sesiune_stare', 'probe_teren_acces'])
    expect(u.text()).toContain('Bine ai venit')
    curataTot()
    const g = fabrica({ fn_portal_sesiune_porneste: RETEA, fn_portal_sesiune_stare: REFUZ_42501 })
    const u2 = await monteaza(<PortalIntrare creeazaSesiune={g.creeazaSesiune} revocaAcces={g.revocaAcces} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await intra(u2)
    expect(u2.text()).not.toContain('Bine ai venit')
    expect(g.sesiuni[0].token()).toBe(null)
    expect(g.revocari).toEqual([ACCESS])
    // porneste NU se repetă orb (tichetul e de unică folosință)
    expect(g.pasi().filter(x => x === 'fn_portal_sesiune_porneste').length).toBe(1)
  })

  it('expirarea după 15 minute (ceas fals): la revenirea în pagină se cere din nou PIN-ul; sesiunea e închisă', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = fabrica()
    let ceas = Date.UTC(2027, 0, 1, 10, 0, 0), mono = 1000
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto}
      acum={() => ceas} monoton={() => mono} />)
    await intra(u)
    expect(u.text()).toContain('Bine ai venit')
    ceas += 14 * 60000 + 59000; mono += 14 * 60000 + 59000      // încă în termen
    await vizibil(u)
    expect(u.text()).toContain('Bine ai venit')
    ceas += 1000; mono += 1000                                    // minutul 15
    await vizibil(u)
    await u.pana(() => u.text().includes(MESAJE.EXPIRAT))
    expect(u.text()).not.toContain('Bine ai venit')
    expect(u.camp('PIN-ul tău')).not.toBe(null)
    expect(f.sesiuni[0].token()).toBe(null)
    expect(f.revocari).toEqual([ACCESS])
  })

  it('r1 P2-3: ceasul telefonului dat ÎNAPOI nu prelungește sesiunea (ceasul monoton decide)', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = fabrica()
    let ceas = Date.UTC(2027, 0, 1, 10, 0, 0), mono = 5000
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto}
      acum={() => ceas} monoton={() => mono} />)
    await intra(u)
    ceas -= 60 * 60000; mono += 15 * 60000                       // ceasul corectat cu o oră înapoi, dar au trecut 15 minute
    await vizibil(u)
    await u.pana(() => u.text().includes(MESAJE.EXPIRAT))
  })

  it('r1 P2-3: la revenirea în pagină se întreabă și serverul (refuz cert -> PIN), chiar dacă ceasurile spun că mai e timp', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    let stare = ok({ ok: true, expira_la: 'x' })
    const f = fabrica({ fn_portal_sesiune_stare: () => stare })
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await intra(u)
    await vizibil(u)
    expect(u.text()).toContain('Bine ai venit')
    stare = RETEA                                                 // necunoscut != expirat
    await vizibil(u)
    expect(u.text()).toContain('Bine ai venit')
    stare = REFUZ_42501
    await vizibil(u)
    await u.pana(() => u.text().includes(MESAJE.EXPIRAT))
  })

  it('serverul spune că sesiunea nu mai e validă (verificarea de la minut) -> se cere PIN-ul; rețeaua căzută NU închide', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    let stare = RETEA
    const f = fabrica({ fn_portal_sesiune_stare: () => stare })
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await intra(u)
    expect(u.text()).toContain('Bine ai venit')
    await u.act(async () => { vi.advanceTimersByTime(60000) }); await u.asteapta()
    expect(u.text()).toContain('Bine ai venit')
    stare = REFUZ_42501
    await u.act(async () => { vi.advanceTimersByTime(60000) }); await u.asteapta()
    await u.pana(() => u.text().includes(MESAJE.EXPIRAT))
  })

  it('ieșirea: portalul dispare, sesiunea e dezafectată SINCRON (tokenul golit), apoi revocată (o dată)', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = fabrica()
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await intra(u)
    await u.apasa(u.buton('Ieșire'))
    expect(u.text()).toContain(MESAJE.IESIT)
    expect(u.camp('PIN-ul tău')).not.toBe(null)
    expect(f.pasi().slice(-2)).toEqual(['dezafecteaza', 'revoca'])
    expect(f.sesiuni[0].token()).toBe(null)
    expect(f.revocari).toEqual([ACCESS])
  })

  it('r1 P1-1: ieșirea cu revocarea AGĂȚATĂ: portalul dispare și tokenul e golit imediat; o singură revocare', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = fabrica({}, { revoca: nicioData })
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await intra(u)
    await u.apasa(u.buton('Ieșire'))
    // imediat după clic: datele portalului nu mai sunt pe ecran și clientul nu mai are token, deși revocarea n-a răspuns
    expect(u.text()).not.toContain('Bine ai venit')
    expect(u.text()).toContain(MESAJE.IESIT)
    expect(f.sesiuni[0].token()).toBe(null)
    expect(f.revocari).toEqual([ACCESS])
    // o cerere a ecranului vechi pornită după ieșire nu mai pleacă ca utilizator
    expect((await f.sesiuni[0].client.rpc('fn_portal_concediu_sold')).error.code).toBe('FARA_SESIUNE')
  })

  it('r2 P1-1: revocarea eșuată (503) nu ține nimic: tokenul e golit ÎNAINTE de revocare; intrarea următoare = sesiune nouă', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    const f = fabrica({}, { revoca: async () => ({ error: { status: 503 } }) })
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await intra(u)
    await u.apasa(u.buton('Ieșire'))
    const iDez = f.jurnal.findIndex(x => x[1] === 'dezafecteaza'), iRev = f.jurnal.findIndex(x => x[1] === 'revoca')
    expect(iDez).toBeGreaterThan(-1)
    expect(iDez).toBeLessThan(iRev)
    const dupaIesire = f.sesiuni[0].client.rpc.mock.calls.length
    await intra(u)
    expect(u.text()).toContain('Bine ai venit')
    expect(f.sesiuni.length).toBe(2)
    expect(f.sesiuni[0].client.rpc.mock.calls.length).toBe(dupaIesire)   // instanța veche nu mai e folosită de ecran
    expect(f.sesiuni[0].token()).toBe(null)
    expect(f.sesiuni[1].token()).toBe(ACCESS)
  })

  it('r1 P1-2 / r2 P1-1: demontarea în timpul pornirii dezafectează sesiunea intrării imediat; răspunsul întârziat nu reinstalează nimic', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    let elibereaza
    const f = fabrica({ fn_portal_sesiune_porneste: () => new Promise(r => { elibereaza = () => r(ok({ ok: true, expira_la: 'x' })) }) })
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto} />)
    await intra(u)
    expect(f.pasi()).toEqual(['instaleaza', 'fn_portal_sesiune_porneste'])
    await u.demonteaza()
    expect(f.sesiuni[0].token()).toBe(null)                        // sincron, fără să aștepte rețeaua
    expect(f.revocari).toEqual([ACCESS])
    elibereaza()
    await new Promise(r => setTimeout(r, 60))
    expect(f.sesiuni[0].token()).toBe(null)
    expect(f.pasi().filter(x => x === 'fn_portal_sesiune_stare' || x === 'instaleaza').length).toBe(1)
    expect(f.revocari).toEqual([ACCESS])                           // a doua abandonare nu mai are ce revoca
  })

  it('r2 P2-1: pornirea AGĂȚATĂ (porneste + stare fără răspuns) -> după termen: necunoscut, ecranul se reactivează, sesiunea abandonată', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' })
    let elibereaza
    const f = fabrica({ fn_portal_sesiune_porneste: () => new Promise(r => { elibereaza = () => r(ok({ ok: true, expira_la: 'x' })) }), fn_portal_sesiune_stare: nicioData })
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={vi.fn(async () => LOGIN_OK)} storage={storage} cripto={cripto}
      termenPornireMs={40} />)
    await u.scrie(u.camp('PIN-ul tău'), '583920')
    await u.apasa(u.buton('Intră'))
    await u.pana(() => u.text().includes(MESAJE.TEMPORAR))
    expect(u.text()).not.toContain('Bine ai venit')
    expect(u.buton('Intră').disabled).toBe(false)
    expect(f.pasi().filter(x => x === 'fn_portal_sesiune_porneste').length).toBe(1)   // tichetul nu se retrimite
    expect(f.sesiuni[0].token()).toBe(null)
    expect(f.revocari).toEqual([ACCESS])
    // răspunsul întârziat al pornirii nu mai schimbă nimic
    elibereaza()
    await new Promise(r => setTimeout(r, 60)); await u.asteapta()
    expect(u.text()).not.toContain('Bine ai venit')
    expect(f.sesiuni[0].token()).toBe(null)
  })

  it('telefon comun: lista numelor (fără cheie / PIN), alegi numele -> login cu dispozitivul LUI', async () => {
    const storage = cuDispozitiv({ dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion' }, { dispozitiv_id: ID2, cheie: K2, nume: 'Vasile Ana' })
    const f = fabrica(), trimite = vi.fn(async () => ({ tip: 'refuz' }))
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={storage} cripto={cripto} />)
    expect(u.text()).toContain('Cine intră?')
    expect(u.text()).toContain('Pop Ion')
    expect(u.text()).toContain('Vasile Ana')
    for (const s of [K1, K2, ID1, ID2]) expect(u.d.body.innerHTML).not.toContain(s)
    await u.apasa(u.buton('Pop Ion'))
    await intra(u)
    expect(trimite.mock.calls[0][0]).toEqual({ actiune: 'login', dispozitiv_id: ID1, cheie: K1, nume: 'Pop Ion', pin: '583920' })
    await u.apasa(u.buton('Nu ești tu? Alege alt nume'))
    await u.apasa(u.buton('Vasile Ana'))
    await intra(u, '271845')
    expect(trimite.mock.calls[1][0]).toEqual({ actiune: 'login', dispozitiv_id: ID2, cheie: K2, nume: 'Vasile Ana', pin: '271845' })
    // scoaterea unui nume de pe telefon (doar local, cu confirmare)
    const conf = vi.fn(() => true); u.j.window.confirm = conf
    await u.apasa(u.buton('Scoate numele meu de pe acest telefon'))
    expect(conf).toHaveBeenCalledTimes(1)
    expect(JSON.parse(storage.getItem(STOCARE_DISPOZITIVE)).map(x => x.dispozitiv_id)).toEqual([ID1])
    expect(u.text()).toContain('Pop Ion')
    expect(trimite).toHaveBeenCalledTimes(2)
  })

  it('calea B (SMS) e ascunsă implicit; pornită explicit: cererea SMS trimite numele + telefonul normalizat, apoi codul de 6 cifre', async () => {
    const f = fabrica()
    const u0 = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={vi.fn()} storage={mem()} cripto={cripto} />)
    expect(u0.text()).not.toContain('SMS')
    curataTot()
    const trimite = vi.fn(async c => (c.actiune === 'sms' ? { tip: 'ok', date: { ok: true } } : { tip: 'refuz' }))
    const u = await monteaza(<PortalIntrare creeazaSesiune={f.creeazaSesiune} revocaAcces={f.revocaAcces} trimite={trimite} storage={mem()} cripto={cripto} smsActiv />)
    await u.apasa(u.buton('Primește-l prin SMS'))
    await u.scrie(u.camp('Numele'), 'Pop Ion'); await u.scrie(u.camp('Telefon'), '0722 123 456')
    await u.apasa(u.buton('Trimite-mi codul prin SMS'))
    expect(trimite.mock.calls[0][0]).toEqual({ actiune: 'sms', nume: 'Pop Ion', telefon: '+40722123456' })
    expect(u.text()).toContain(MESAJE.SMS_TRIMIS)
    await u.scrie(u.camp('Codul'), '12a3456'); await u.scrie(u.camp('PIN'), '583920'); await u.scrie(u.camp('PIN din nou'), '583920')
    await u.apasa(u.buton('Activează'))
    expect(trimite.mock.calls[1][0]).toEqual({ actiune: 'activare', nume: 'Pop Ion', telefon: '+40722123456', cod: '123456', cheie: cheieNr(0), pin: '583920' })
  })
})
