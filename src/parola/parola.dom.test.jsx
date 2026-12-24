// „Am uitat parola”: ecranele REALE în jsdom (formularul de cerere, pagina /parola-noua, intrarea din Chat Web), cu clienți Supabase FALȘI
// (fără rețea, date inventate). Fără jsdom suita PICĂ explicit (REDARI_JSDOM_DIR=<folder cu jsdom>).
import { afterEach, beforeEach, it, expect, vi } from 'vitest'
vi.mock('../lib/supabase.js', () => ({ supabase: {} }))
import '../chat/domTimpuriu.testutil.js'          // PRIMUL: react-router-dom încarcă react-dom, care trebuie să vadă un DOM
import { MemoryRouter } from 'react-router-dom'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'
import AmUitatParola from './AmUitatParola.jsx'
import ParolaNouaPagina from './ParolaNouaPagina.jsx'
import ChatWebApp from '../chat/ChatWebApp.jsx'
import { MESAJE, CHEIE_ULTIMA_CERERE, reseteazaPreluarea, reseteazaPauza, preiaRecuperareDinAdresa, recuperarePreluata } from './parolaLogica.js'
import { CHEIE_TEMA } from '../chat/chatTema.jsx'
import { PALETA_INCHISA } from '../chat/ChatComponente.jsx'

const ERP = 'https://pontaj-pro-sooty.vercel.app'
const TH = 'cod_link_0123456789abcdef'
const U = { id: '00000000-0000-4000-8000-0000000000a1', email: 'test.unu@exemplu.ro', app_metadata: {} }
const TEXT_NEUTRU = 'Dacă adresa are cont, primești un mail în câteva minute. Uită-te și în Spam.'

function stocare(init = {}) {
  const m = new Map(Object.entries(init))
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, removeItem: k => { m.delete(k) }, m }
}
/** clientul fals al recuperării: înregistrează apelurile; fiecare metodă poate fi înlocuită (inclusiv să arunce) */
function clientFals(over = {}) {
  const apeluri = []
  const rasp = (nume, implicit) => async (...a) => { apeluri.push([nume, ...a]); return over[nume] ? over[nume](...a) : implicit }
  const auth = {
    resetPasswordForEmail: rasp('recover', { data: {}, error: null }),
    verifyOtp: rasp('verify', { data: { user: U, session: { access_token: 'x', user: U } }, error: null }),
    setSession: rasp('setSession', { data: { user: U, session: { access_token: 'x', user: U } }, error: null }),
    updateUser: rasp('updateUser', { data: { user: U }, error: null }),
    signOut: rasp('signOut', { error: null }),
  }
  // abonamentele push: doar când testul le urmărește (fără `push`, clientul nu are tabele: parola se schimbă oricum)
  const from = over.push && (tabel => ({ delete: () => ({ eq: async (col, v) => { apeluri.push(['push', tabel, col, v]); return over.push() } }) }))
  return { c: { auth, ...(from ? { from } : {}) }, apeluri, nume: () => apeluri.map(a => a[0]) }
}
function principalFals(uid) {
  const apeluri = []
  return { c: { auth: { getSession: async () => ({ data: { session: uid ? { user: { id: uid } } : null } }), signOut: async p => { apeluri.push(p); return { error: null } } } }, apeluri }
}
const C_TEST = PALETA_INCHISA

let ls
beforeEach(() => {
  reseteazaPreluarea(); reseteazaPauza()
  ls = stocare()
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true })
})
afterEach(() => { curataTot() })

const text = u => u.d.body.textContent
const btn = (u, t) => [...u.d.querySelectorAll('button')].find(b => b.textContent.includes(t))

domObligatoriu('„Am uitat parola” · formularul de cerere', () => {
  it('trimite cu redirectTo către /parola-noua; răspunsul neutru; pauza de 60 s pornește și blochează a doua trimitere', async () => {
    const f = clientFals(); const s = stocare(); let t = 1_000_000
    const u = await monteaza(<AmUitatParola culori={C_TEST} client={f.c} stocare={s} acum={() => t} loc={{ hostname: 'pontaj-pro-sooty.vercel.app', origin: ERP }} emailInitial=" test.unu@exemplu.ro " />)
    await u.apasa(u.d.querySelector('[data-test="parola-uitata-trimite"]'))
    expect(f.apeluri).toEqual([['recover', 'test.unu@exemplu.ro', { redirectTo: `${ERP}/parola-noua` }]])
    expect(u.d.querySelector('[data-test="parola-uitata-mesaj"]').textContent).toBe(TEXT_NEUTRU)
    expect(s.m.get(CHEIE_ULTIMA_CERERE)).toBe('1000000')
    const b = u.d.querySelector('[data-test="parola-uitata-trimite"]')
    expect(b.disabled).toBe(true)
    expect(b.textContent).toBe('Poți cere alt link peste 60 s')
    await u.act(async () => { u.d.querySelector('form').dispatchEvent(new u.j.window.Event('submit', { bubbles: true, cancelable: true })) })
    await u.asteapta()
    expect(f.apeluri.length).toBe(1)
  })
  it('același text pentru adresă fără cont (200) și pentru o eroare a serverului care apare doar la conturi existente (500)', async () => {
    for (const r of [{ data: {}, error: null }, { data: null, error: { name: 'AuthApiError', status: 500, code: 'unexpected_failure', message: 'Error sending recovery email' } }, { data: null, error: { name: 'AuthRetryableFetchError', status: 503, message: 'x' } }]) {
      reseteazaPauza()
      const f = clientFals({ recover: () => r })
      const u = await monteaza(<AmUitatParola culori={C_TEST} client={f.c} stocare={stocare()} emailInitial="a@exemplu.ro" />)
      await u.apasa(u.d.querySelector('[data-test="parola-uitata-trimite"]'))
      expect(u.d.querySelector('[data-test="parola-uitata-mesaj"]').textContent).toBe(TEXT_NEUTRU)
      expect(u.d.querySelector('[data-test="parola-uitata-mesaj"]').getAttribute('role')).toBe('status')
      curataTot()
    }
  })
  it('429 = mesaj de ritm; rețea căzută (excepție) = alt mesaj; ambele ca alertă', async () => {
    const cazuri = [[() => ({ data: null, error: { name: 'AuthApiError', status: 429, code: 'over_email_send_rate_limit' } }), MESAJE.RITM], [() => { throw new TypeError('Failed to fetch') }, MESAJE.RETEA_CERERE]]
    for (const [recover, asteptat] of cazuri) {
      reseteazaPauza()
      const f = clientFals({ recover })
      const u = await monteaza(<AmUitatParola culori={C_TEST} client={f.c} stocare={stocare()} emailInitial="a@exemplu.ro" />)
      await u.apasa(u.d.querySelector('[data-test="parola-uitata-trimite"]'))
      const m = u.d.querySelector('[data-test="parola-uitata-mesaj"]')
      expect(m.textContent).toBe('⚠ ' + asteptat)
      expect(m.getAttribute('role')).toBe('alert')
      curataTot()
    }
  })
  it('adresă invalidă / cont de portal (PIN): nimic trimis, pauza nu pornește', async () => {
    for (const [email, asteptat] of [['ion', MESAJE.EMAIL_INVALID], ['t12@teren.gazpet.ro', MESAJE.CONT_PIN]]) {
      const f = clientFals(); const s = stocare()
      const u = await monteaza(<AmUitatParola culori={C_TEST} client={f.c} stocare={s} emailInitial={email} />)
      await u.apasa(u.d.querySelector('[data-test="parola-uitata-trimite"]'))
      expect(f.apeluri).toEqual([])
      expect(s.m.has(CHEIE_ULTIMA_CERERE)).toBe(false)
      expect(u.d.querySelector('[data-test="parola-uitata-mesaj"]').textContent).toBe('⚠ ' + asteptat)
      curataTot()
    }
  })
  it('pauza păstrată pe dispozitiv: la redeschidere (10 s mai târziu) butonul e blocat 50 s și nu trimite', async () => {
    const f = clientFals(); const s = stocare({ [CHEIE_ULTIMA_CERERE]: '1000000' })
    const u = await monteaza(<AmUitatParola culori={C_TEST} client={f.c} stocare={s} acum={() => 1_010_000} emailInitial="a@exemplu.ro" />)
    const b = u.d.querySelector('[data-test="parola-uitata-trimite"]')
    expect(b.textContent).toBe('Poți cere alt link peste 50 s')
    expect(b.disabled).toBe(true)
    await u.act(async () => { u.d.querySelector('form').dispatchEvent(new u.j.window.Event('submit', { bubbles: true, cancelable: true })) })
    await u.asteapta()
    expect(f.apeluri).toEqual([])
  })
  it('browser care refuză stocarea: după prima cerere, a doua e blocată (pauza din memorie), inclusiv într-un formular redeschis', async () => {
    const f = clientFals(); const blocata = { getItem() { throw new Error('refuzat') }, setItem() { throw new Error('refuzat') } }
    let u = await monteaza(<AmUitatParola culori={C_TEST} client={f.c} stocare={blocata} emailInitial="a@exemplu.ro" />)
    await u.apasa(u.d.querySelector('[data-test="parola-uitata-trimite"]'))
    expect(u.d.querySelector('[data-test="parola-uitata-mesaj"]').textContent).toBe(TEXT_NEUTRU)
    await u.act(async () => { u.d.querySelector('form').dispatchEvent(new u.j.window.Event('submit', { bubbles: true, cancelable: true })) })
    await u.asteapta()
    expect(f.apeluri.length).toBe(1)
    expect(u.d.querySelector('[data-test="parola-uitata-trimite"]').textContent).toMatch(/^Poți cere alt link peste (59|60) s$/)
    curataTot()
    u = await monteaza(<AmUitatParola culori={C_TEST} client={f.c} stocare={blocata} emailInitial="a@exemplu.ro" />)
    expect(u.d.querySelector('[data-test="parola-uitata-trimite"]').disabled).toBe(true)
    await u.act(async () => { u.d.querySelector('form').dispatchEvent(new u.j.window.Event('submit', { bubbles: true, cancelable: true })) })
    await u.asteapta()
    expect(f.apeluri.length).toBe(1)
  })
  it('două trimiteri rapide (dublu clic) = o singură cerere', async () => {
    let elibereaza; const f = clientFals({ recover: () => new Promise(r => { elibereaza = () => r({ data: {}, error: null }) }) })
    const u = await monteaza(<AmUitatParola culori={C_TEST} client={f.c} stocare={stocare()} emailInitial="a@exemplu.ro" />)
    const form = u.d.querySelector('form')
    await u.act(async () => { for (let i = 0; i < 2; i++) form.dispatchEvent(new u.j.window.Event('submit', { bubbles: true, cancelable: true })) })
    await u.asteapta()
    expect(f.apeluri.length).toBe(1)
    await u.act(async () => { elibereaza() }); await u.asteapta()
    expect(u.d.querySelector('[data-test="parola-uitata-mesaj"]').textContent).toBe(TEXT_NEUTRU)
  })
})

domObligatoriu('„Am uitat parola” · pagina /parola-noua', () => {
  const pagina = (props = {}) => {
    const f = props.f || clientFals(); const nav = []; const p = props.principal || principalFals(null)
    return { f, nav, p, el: <ParolaNouaPagina client={f.c} clientPrincipal={p.c} navigheaza={x => nav.push(x)} {...props.extra} /> }
  }
  it('fără link (reîncărcare / altă filă / înapoi): mesaj + „Trimite alt link”; înapoi la intrarea ERP sau a chat-ului', async () => {
    const a = pagina({ extra: { preluare: null } })
    const u = await monteaza(a.el)
    expect(u.d.querySelector('[data-test="etapa-fara_link"]')).not.toBeNull()
    expect(text(u)).toContain(MESAJE.FARA_LINK)
    expect(u.d.querySelector('[data-test="parola-uitata-trimite"]').textContent).toBe('Trimite linkul')
    await u.apasa(u.d.querySelector('[data-test="parola-uitata-inapoi"]'))
    expect(a.nav).toEqual(['/login'])
    expect(a.f.apeluri).toEqual([])
    curataTot()
    const b = pagina({ extra: { preluare: null, dinChat: true } })
    const v = await monteaza(b.el)
    await v.apasa(v.d.querySelector('[data-test="parola-uitata-inapoi"]'))
    expect(b.nav).toEqual(['/chat/'])
  })
  it('link expirat (eroarea venită de la Supabase): mesaj clar; „Trimite alt link” cere din nou, cu ?din=chat dacă a pornit din chat', async () => {
    const a = pagina({ extra: { preluare: { tip: 'eroare', cod: 'otp_expired' }, dinChat: true } })
    const u = await monteaza(a.el)
    expect(text(u)).toContain(MESAJE.LINK_EXPIRAT)
    await u.scrie(u.d.querySelector('#parola-uitata-email'), 'test.unu@exemplu.ro')
    await u.apasa(u.d.querySelector('[data-test="parola-uitata-trimite"]'))
    expect(a.f.apeluri[0][0]).toBe('recover')
    expect(a.f.apeluri[0][2].redirectTo).toMatch(/\/parola-noua\?din=chat$/)
  })
  it('codul se verifică DOAR la „Continuă” (scanerele de mail nu-l consumă); apoi parola de 2 ori, reguli, „Arată parola”, salvare, ieșire globală, înapoi la intrare', async () => {
    // linkul trece prin preluarea reală din adresă (ca main.jsx)
    const loc = { hostname: 'pontaj-pro-sooty.vercel.app', origin: ERP, pathname: '/parola-noua', search: '', hash: `#token_hash=${TH}&type=recovery` }
    preiaRecuperareDinAdresa(loc, { replaceState() {} })
    const p = principalFals(U.id)
    const a = pagina({ principal: p })
    const u = await monteaza(<ParolaNouaPagina client={a.f.c} clientPrincipal={p.c} navigheaza={x => a.nav.push(x)} />)
    expect(u.d.querySelector('[data-test="etapa-confirma"]')).not.toBeNull()
    expect(a.f.apeluri).toEqual([])                       // nimic consumat la deschidere
    expect(u.d.body.innerHTML).not.toContain(TH)          // codul nu apare în pagină
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    expect(a.f.apeluri).toEqual([['verify', { token_hash: TH, type: 'recovery' }]])
    expect(recuperarePreluata()).toBeNull()                // folosit o dată, nu rămâne în memorie
    expect(text(u)).toContain('Contul: ' + U.email)
    const p1 = u.d.querySelector('#parola-noua-1'), p2 = u.d.querySelector('#parola-noua-2')
    expect(p1.type).toBe('password'); expect(p2.type).toBe('password')
    expect(p1.getAttribute('autocomplete')).toBe('new-password')
    await u.scrie(p1, 'scurta1'); await u.scrie(p2, 'scurta1')
    await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
    expect(u.d.querySelector('[data-test="eroare-parola"]').textContent).toBe('⚠ Parola nouă trebuie minim 8 caractere')
    await u.scrie(p1, 'Parola-Noua-1'); await u.scrie(p2, 'Parola-Noua-2')
    await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
    expect(u.d.querySelector('[data-test="eroare-parola"]').textContent).toBe('⚠ Parolele nu se potrivesc')
    expect(a.f.nume()).toEqual(['verify'])
    await u.bifa(u.d.querySelector('[data-test="arata-parola"]'))
    expect(p1.type).toBe('text'); expect(p2.type).toBe('text')
    await u.scrie(p2, 'Parola-Noua-1')
    await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
    expect(a.f.apeluri.slice(1)).toEqual([['updateUser', { password: 'Parola-Noua-1' }], ['signOut', { scope: 'global' }]])
    expect(p.apeluri).toEqual([{ scope: 'local' }])     // ERP-ul deschis pe ACELAȘI cont iese și pe acest dispozitiv
    expect(a.nav).toEqual(['/login?parola=schimbata'])
  })
  it('parola nouă scoate și notificările contului de pe toate dispozitivele, înaintea ieșirii globale; un eșec nu oprește schimbarea', async () => {
    const PUSH = ['push', 'chat_push_abonamente', 'user_id', U.id]
    for (const [raspuns, asteptat] of [[() => ({ error: null }), [PUSH]], [() => ({ error: { code: '500' } }), [PUSH, PUSH]]]) {
      const a = pagina({ f: clientFals({ push: raspuns }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
      const u = await monteaza(a.el)
      await u.apasa(u.d.querySelector('[data-test="continua"]'))
      const [p1, p2] = u.d.querySelectorAll('input[autocomplete="new-password"]')
      await u.scrie(p1, 'Parola-Noua-1'); await u.scrie(p2, 'Parola-Noua-1')
      await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
      expect(a.f.apeluri.slice(1)).toEqual([['updateUser', { password: 'Parola-Noua-1' }], ...asteptat, ['signOut', { scope: 'global' }]])
      expect(a.nav).toEqual(['/login?parola=schimbata'])
    }
  })
  it('răspuns pierdut la salvare (parola poate fi schimbată): notificările se scot imediat, pagina rămâne; refuzul clar nu le atinge', async () => {
    for (const [eroare, scoase] of [[{ name: 'AuthRetryableFetchError', status: 0 }, 1], [{ name: 'AuthWeakPasswordError', status: 422, code: 'weak_password' }, 0]]) {
      const a = pagina({ f: clientFals({ push: () => ({ error: null }), updateUser: () => ({ data: null, error: eroare }) }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
      const u = await monteaza(a.el)
      await u.apasa(u.d.querySelector('[data-test="continua"]'))
      const [p1, p2] = u.d.querySelectorAll('input[autocomplete="new-password"]')
      await u.scrie(p1, 'Parola-Noua-1'); await u.scrie(p2, 'Parola-Noua-1')
      await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
      expect(a.f.nume().filter(n => n === 'push')).toHaveLength(scoase)
      expect(u.d.querySelector('[data-test="eroare-parola"]')).not.toBeNull()
      expect(a.nav).toEqual([])
    }
  })
  it('alt cont deschis în ERP pe acest dispozitiv: nu e scos; din chat → /chat/?parola=schimbata', async () => {
    const p = principalFals('alt-cont')
    const a = pagina({ principal: p, extra: { preluare: { tip: 'cod', tokenHash: TH }, dinChat: true } })
    const u = await monteaza(a.el)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    await u.scrie(u.d.querySelector('#parola-noua-1'), 'Parola-Noua-1'); await u.scrie(u.d.querySelector('#parola-noua-2'), 'Parola-Noua-1')
    await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
    expect(p.apeluri).toEqual([])
    expect(a.nav).toEqual(['/chat/?parola=schimbata'])
  })
  it('șablonul implicit Supabase (sesiunea în adresă): „Continuă” o pune doar în clientul din memorie', async () => {
    const a = pagina({ extra: { preluare: { tip: 'sesiune', accessToken: 'h.e.s', refreshToken: 'r1' } } })
    const u = await monteaza(a.el)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    expect(a.f.apeluri).toEqual([['setSession', { access_token: 'h.e.s', refresh_token: 'r1' }]])
    expect(u.d.querySelector('[data-test="etapa-parola"]')).not.toBeNull()
  })
  it('link expirat la verificare → mesaj + cerere nouă; cont dezactivat → refuz, fără formular; cont de portal → refuz și sesiunea închisă', async () => {
    const exp = pagina({ f: clientFals({ verify: () => ({ data: { user: null, session: null }, error: { name: 'AuthApiError', status: 403, code: 'otp_expired' } }) }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
    let u = await monteaza(exp.el)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    expect(text(u)).toContain(MESAJE.LINK_EXPIRAT)
    expect(u.d.querySelector('[data-test="parola-uitata-trimite"]')).not.toBeNull()
    curataTot()
    const ban = pagina({ f: clientFals({ verify: () => ({ data: { user: null, session: null }, error: { name: 'AuthApiError', status: 403, code: 'user_banned', message: 'User is banned' } }) }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
    u = await monteaza(ban.el)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    expect(u.d.querySelector('[data-test="etapa-blocat"]').textContent).toContain(MESAJE.CONT_INACTIV)
    expect(u.d.querySelector('#parola-noua-1')).toBeNull()
    expect(ban.f.nume()).toEqual(['verify'])
    curataTot()
    const T = { ...U, email: 't9@teren.gazpet.ro', app_metadata: { tip_cont: 'teren' } }
    const ter = pagina({ f: clientFals({ verify: () => ({ data: { user: T, session: { user: T } }, error: null }) }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
    u = await monteaza(ter.el)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    expect(u.d.querySelector('[data-test="etapa-blocat"]').textContent).toContain(MESAJE.CONT_PIN)
    expect(ter.f.apeluri.slice(1)).toEqual([['signOut', { scope: 'local' }]])
    expect(ter.f.nume()).not.toContain('updateUser')
  })
  it('verificare fără răspuns (rețea): rămâne pe „Continuă”, a doua apăsare reîncearcă același cod', async () => {
    let n = 0
    const a = pagina({ f: clientFals({ verify: () => { n++; if (n === 1) throw new TypeError('Failed to fetch'); return { data: { user: U, session: { user: U } }, error: null } } }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
    const u = await monteaza(a.el)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    expect(text(u)).toContain(MESAJE.VERIFICARE_RETEA)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    expect(a.f.apeluri.map(x => x[1].token_hash)).toEqual([TH, TH])
    expect(u.d.querySelector('[data-test="etapa-parola"]')).not.toBeNull()
  })
  it('salvare fără răspuns (L05) → „nu știm”; reluarea cu aceeași parolă primește „la fel ca vechea” = a reușit → ieșire + intrare', async () => {
    let n = 0
    const a = pagina({ f: clientFals({ updateUser: () => { n++; if (n === 1) throw new TypeError('Failed to fetch'); return { data: null, error: { name: 'AuthApiError', status: 422, code: 'same_password' } } } }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
    const u = await monteaza(a.el)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    await u.scrie(u.d.querySelector('#parola-noua-1'), 'Parola-Noua-1'); await u.scrie(u.d.querySelector('#parola-noua-2'), 'Parola-Noua-1')
    await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
    expect(u.d.querySelector('[data-test="eroare-parola"]').textContent).toBe('⚠ ' + MESAJE.SALVARE_RETEA)
    expect(a.nav).toEqual([])
    await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
    expect(a.f.nume()).toEqual(['verify', 'updateUser', 'updateUser', 'signOut'])
    expect(a.nav).toEqual(['/login?parola=schimbata'])
  })
  it('„la fel ca vechea” fără o încercare necunoscută înainte = refuz (alege alta); parolă slabă = mesaj în română', async () => {
    const a = pagina({ f: clientFals({ updateUser: ({ password }) => ({ data: null, error: password === 'Veche-12345' ? { status: 422, code: 'same_password' } : { name: 'AuthWeakPasswordError', status: 422, code: 'weak_password' } }) }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
    const u = await monteaza(a.el)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    await u.scrie(u.d.querySelector('#parola-noua-1'), 'Veche-12345'); await u.scrie(u.d.querySelector('#parola-noua-2'), 'Veche-12345')
    await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
    expect(u.d.querySelector('[data-test="eroare-parola"]').textContent).toBe('⚠ Parola nouă trebuie să fie diferită de cea veche')
    await u.scrie(u.d.querySelector('#parola-noua-1'), 'aaaaaaaa'); await u.scrie(u.d.querySelector('#parola-noua-2'), 'aaaaaaaa')
    await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
    expect(u.d.querySelector('[data-test="eroare-parola"]').textContent).toBe('⚠ ' + MESAJE.PAROLA_SLABA)
    expect(a.f.nume()).not.toContain('signOut')
    expect(a.nav).toEqual([])
  })
  it('ieșirea globală eșuează de două ori: parola rămâne schimbată, intrarea spune să iasă și de pe alte dispozitive', async () => {
    const a = pagina({ f: clientFals({ signOut: () => ({ error: { name: 'AuthRetryableFetchError', status: 0 } }) }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
    const u = await monteaza(a.el)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    await u.scrie(u.d.querySelector('#parola-noua-1'), 'Parola-Noua-1'); await u.scrie(u.d.querySelector('#parola-noua-2'), 'Parola-Noua-1')
    await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
    expect(a.f.apeluri.filter(x => x[0] === 'signOut')).toEqual([['signOut', { scope: 'global' }], ['signOut', { scope: 'global' }]])
    expect(a.nav).toEqual(['/login?parola=schimbata-local'])
  })
  it('„Renunță” și plecarea de pe pagină închid sesiunea de recuperare (doar pe ea)', async () => {
    const a = pagina({ extra: { preluare: { tip: 'cod', tokenHash: TH } } })
    const u = await monteaza(a.el)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    await u.apasa(btn(u, 'Renunță'))
    expect(a.f.apeluri.slice(1)).toEqual([['signOut', { scope: 'local' }]])
    expect(a.nav).toEqual(['/login'])
    curataTot()
    const b = pagina({ extra: { preluare: { tip: 'cod', tokenHash: TH } } })
    const v = await monteaza(b.el)
    await v.apasa(v.d.querySelector('[data-test="continua"]'))
    curataTot()   // demontare (tasta înapoi în aplicație)
    await new Promise(r => setTimeout(r, 0))
    expect(b.f.apeluri.slice(1)).toEqual([['signOut', { scope: 'local' }]])
  })
  it('„Renunță” apăsat cât salvarea e în zbor: dezactivat și ignorat; ieșirea globală pleacă (r1 P1-3)', async () => {
    let elibereaza
    const a = pagina({ f: clientFals({ updateUser: () => new Promise(r => { elibereaza = () => r({ data: { user: U }, error: null }) }) }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
    const u = await monteaza(a.el)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    await u.scrie(u.d.querySelector('#parola-noua-1'), 'Parola-Noua-1'); await u.scrie(u.d.querySelector('#parola-noua-2'), 'Parola-Noua-1')
    await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
    const r = u.d.querySelector('[data-test="renunta"]')
    // butonul e dezactivat (React nu mai cheamă onClick); garda din renunta() rămâne a doua barieră
    expect(r.disabled).toBe(true)
    await u.apasa(r)
    expect(a.nav).toEqual([])
    await u.act(async () => { elibereaza() }); await u.asteapta()
    expect(a.f.apeluri.slice(1)).toEqual([['updateUser', { password: 'Parola-Noua-1' }], ['signOut', { scope: 'global' }]])
    expect(a.nav).toEqual(['/login?parola=schimbata'])
  })
  it('pagina părăsită (demontată) cât salvarea e în zbor: nu închide sesiunea local; după salvare, ieșirea globală tot pleacă', async () => {
    let elibereaza
    const a = pagina({ f: clientFals({ updateUser: () => new Promise(r => { elibereaza = () => r({ data: { user: U }, error: null }) }) }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
    const u = await monteaza(a.el)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    await u.scrie(u.d.querySelector('#parola-noua-1'), 'Parola-Noua-1'); await u.scrie(u.d.querySelector('#parola-noua-2'), 'Parola-Noua-1')
    await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
    curataTot()
    elibereaza()
    for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0))
    expect(a.f.apeluri.slice(1)).toEqual([['updateUser', { password: 'Parola-Noua-1' }], ['signOut', { scope: 'global' }]])
    expect(a.nav).toEqual([])
  })
  it('demontare → refuz (422 parolă slabă / 401 link expirat) → sesiunea de recuperare se închide local, nu global (r2 P2-3)', async () => {
    for (const eroare of [{ name: 'AuthWeakPasswordError', status: 422, code: 'weak_password' }, { name: 'AuthApiError', status: 401, code: 'bad_jwt' }]) {
      reseteazaPreluarea()
      let elibereaza
      const a = pagina({ f: clientFals({ updateUser: () => new Promise(r => { elibereaza = () => r({ data: null, error: eroare }) }) }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
      const u = await monteaza(a.el)
      await u.apasa(u.d.querySelector('[data-test="continua"]'))
      await u.scrie(u.d.querySelector('#parola-noua-1'), 'Parola-Noua-1'); await u.scrie(u.d.querySelector('#parola-noua-2'), 'Parola-Noua-1')
      await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
      curataTot()
      expect(a.f.apeluri.slice(1)).toEqual([['updateUser', { password: 'Parola-Noua-1' }]])
      elibereaza()
      for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0))
      expect(a.f.apeluri.slice(1)).toEqual([['updateUser', { password: 'Parola-Noua-1' }], ['signOut', { scope: 'local' }]])
      expect(a.nav).toEqual([])
    }
  })
  it('demontare → rezultat necunoscut (500) → ieșire globală (parola poate fi schimbată); fără răspuns la ea → măcar locală', async () => {
    for (const [semnOut, asteptat] of [
      [() => ({ error: null }), [['signOut', { scope: 'global' }]]],
      [o => (o?.scope === 'global' ? { error: { name: 'AuthRetryableFetchError', status: 0 } } : { error: null }), [['signOut', { scope: 'global' }], ['signOut', { scope: 'local' }]]],
    ]) {
      reseteazaPreluarea()
      let elibereaza
      const a = pagina({ f: clientFals({ updateUser: () => new Promise(r => { elibereaza = () => r({ data: null, error: { name: 'AuthApiError', status: 500, code: 'unexpected_failure' } }) }), signOut: semnOut }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
      const u = await monteaza(a.el)
      await u.apasa(u.d.querySelector('[data-test="continua"]'))
      await u.scrie(u.d.querySelector('#parola-noua-1'), 'Parola-Noua-1'); await u.scrie(u.d.querySelector('#parola-noua-2'), 'Parola-Noua-1')
      await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
      curataTot()
      elibereaza()
      for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0))
      expect(a.f.apeluri.slice(1)).toEqual([['updateUser', { password: 'Parola-Noua-1' }], ...asteptat])
      expect(a.nav).toEqual([])
    }
  })
  it('salvare cu răspuns 500: „nu știm” (nu „nu s-a schimbat”), apoi reluarea reconciliază (r1 P1-2)', async () => {
    let n = 0
    const a = pagina({ f: clientFals({ updateUser: () => { n++; return n === 1 ? { data: null, error: { name: 'AuthApiError', status: 500, code: 'unexpected_failure' } } : { data: null, error: { name: 'AuthApiError', status: 422, code: 'same_password' } } } }), extra: { preluare: { tip: 'cod', tokenHash: TH } } })
    const u = await monteaza(a.el)
    await u.apasa(u.d.querySelector('[data-test="continua"]'))
    await u.scrie(u.d.querySelector('#parola-noua-1'), 'Parola-Noua-1'); await u.scrie(u.d.querySelector('#parola-noua-2'), 'Parola-Noua-1')
    await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
    expect(u.d.querySelector('[data-test="eroare-parola"]').textContent).toBe('⚠ ' + MESAJE.SALVARE_RETEA)
    await u.apasa(u.d.querySelector('[data-test="salveaza"]'))
    expect(a.nav).toEqual(['/login?parola=schimbata'])
  })
  it('ambele teme: urmează alegerea păstrată (închisă / deschisă) și butonul o comută', async () => {
    ls.setItem(CHEIE_TEMA, 'inchisa')
    const a = pagina({ extra: { preluare: null } })
    const u = await monteaza(a.el)
    expect(u.d.querySelector('[data-test="parola-noua"]').getAttribute('data-tema')).toBe('inchisa')
    await u.apasa(u.d.querySelector('button[aria-label="Temă deschisă"]'))
    expect(u.d.querySelector('[data-test="parola-noua"]').getAttribute('data-tema')).toBe('deschisa')
    expect(ls.getItem(CHEIE_TEMA)).toBe('deschisa')
  })
})

domObligatoriu('„Am uitat parola” · intrarea din Chat Web Gazpet', () => {
  const clientChat = () => ({
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signInWithPassword: async () => ({ data: null, error: { message: 'Invalid login credentials' } }),
    },
  })
  it('„Am uitat parola” → formularul (emailul scris deja trece); cererea pleacă cu ?din=chat; „Înapoi la intrare”', async () => {
    const f = clientFals()
    const u = await monteaza(<MemoryRouter initialEntries={['/']}><ChatWebApp client={clientChat()} clientRecuperare={f.c} /></MemoryRouter>)
    await u.scrie(u.d.querySelector('#chat-email'), 'test.unu@exemplu.ro')
    await u.apasa(u.d.querySelector('[data-test="legatura-am-uitat"]'))
    expect(u.d.querySelector('#parola-uitata-email').value).toBe('test.unu@exemplu.ro')
    await u.apasa(u.d.querySelector('[data-test="parola-uitata-trimite"]'))
    expect(f.apeluri[0][1]).toBe('test.unu@exemplu.ro')
    expect(f.apeluri[0][2].redirectTo).toMatch(/\/parola-noua\?din=chat$/)
    expect(u.d.querySelector('[data-test="parola-uitata-mesaj"]').textContent).toBe(TEXT_NEUTRU)
    await u.apasa(u.d.querySelector('[data-test="parola-uitata-inapoi"]'))
    expect(u.d.querySelector('#chat-parola')).not.toBeNull()
  })
  it('după schimbare: /chat/?parola=schimbata arată mesajul pe ecranul de intrare', async () => {
    const u = await monteaza(<MemoryRouter initialEntries={['/?parola=schimbata']}><ChatWebApp client={clientChat()} clientRecuperare={clientFals().c} /></MemoryRouter>)
    expect(u.d.querySelector('[data-test="parola-schimbata"]').textContent).toBe('✅ ' + MESAJE.SCHIMBATA)
  })
})
