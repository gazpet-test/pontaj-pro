// „Partajare” din telefon pe ECRAN: ChatWebApp + pagina /partajare REALE în jsdom, cu serverul Supabase FALS (chatFals + chatDocumenteFals,
// date inventate) și Cache Storage-ul fals (partajareFals.testutil.js), în care depozitul e pus exact cum îl pune service worker-ul.
// Alegere → trimis în conversația aleasă (text + poză + document, pe căile motorului) → conversația deschisă; Renunță; neintrat în cont
// (întâi intrarea) și alt cont; fișier nepermis lângă unul bun; dublu-clic; reîncărcarea înainte / după Trimite; text fără fișier;
// pagina „fără service worker”; fraza din fereastra de instalare doar pe Android.
// Fără jsdom suita PICĂ explicit (REDARI_JSDOM_DIR=<folder cu jsdom>).
import { afterEach, it, expect, vi } from 'vitest'
vi.mock('../lib/supabase.js', () => ({ supabase: {} }))
import './domTimpuriu.testutil.js'          // PRIMUL: react-router-dom încarcă react-dom, care trebuie să vadă un DOM
import { MemoryRouter, useLocation } from 'react-router-dom'
import { stocareMemorie } from './chatMotor.js'
import ChatWebApp from './ChatWebApp.jsx'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'
import { serverFals, clientFals, U1, U2 } from './chatFals.testutil.js'
import { AGRAFA, cuDocumente, clientDoc, xhrFals, pdfFals } from './chatDocumenteFals.testutil.js'
import { cachesFals, depune, ID_A } from './partajareFals.testutil.js'

const vechi = { xhr: globalThis.XMLHttpRequest, caches: globalThis.caches }
afterEach(() => { curataTot(); globalThis.XMLHttpRequest = vechi.xhr; globalThis.caches = vechi.caches })

const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const jpg = (nume = 'IMG_0001.jpg') => new File([new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 74, 70, 73, 70])], nume, { type: 'image/jpeg' })

/** clientul fals cu documente + autentificarea (sesiune cu token: încărcarea documentelor îl cere) */
function clientCuAuth(s, uid, { logat = true } = {}) {
  const c = clientFals(s, uid)
  let sesiune = logat ? { user: { id: uid }, access_token: 'tok-' + uid } : null
  const asc = new Set()
  const emite = ev => { for (const f of [...asc]) f(ev, sesiune) }
  c.auth = {
    getSession: async () => ({ data: { session: sesiune }, error: null }),
    onAuthStateChange: cb => { asc.add(cb); return { data: { subscription: { unsubscribe() { asc.delete(cb) } } } } },
    signInWithPassword: async ({ password }) => {
      if (password !== 'parola-test') return { data: null, error: { message: 'Invalid login credentials' } }
      sesiune = { user: { id: uid }, access_token: 'tok-' + uid }; emite('SIGNED_IN'); return { data: { session: sesiune }, error: null }
    },
    signOut: async () => { sesiune = null; emite('SIGNED_OUT'); return { error: null } },
  }
  return clientDoc(s, uid, c)
}

// ruta curentă, ca s-o putem citi (MemoryRouter nu schimbă adresa ferestrei)
function Ruta() { const l = useLocation(); return <span data-test="ruta" data-cale={l.pathname + l.search} /> }
function Fereastra({ ua, children }) {
  if (ua) Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true })
  window.matchMedia = q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })
  return children
}

async function scena(s, { cale, logat = true, uid = U1, cs, stocare = stocareMemorie(), ua = null }) {
  if (!s.profiles.length) s.profiles.push({ id: U1, name: 'TEST UNU' }, { id: U2, name: 'TEST DOI' })
  const client = clientCuAuth(s, uid, { logat })
  const fabrica = xhrFals(s, uid)
  globalThis.XMLHttpRequest = function XMLHttpRequestFals() { return fabrica() }
  globalThis.caches = cs
  Object.defineProperty(globalThis, 'localStorage', { value: stocare, configurable: true, writable: true })
  const u = await monteaza(<Fereastra ua={ua}><MemoryRouter initialEntries={[cale]}><ChatWebApp client={client} /><Ruta /></MemoryRouter></Fereastra>)
  const ruta = () => u.d.querySelector('[data-test="ruta"]').getAttribute('data-cale')
  const randuri = () => [...u.d.querySelectorAll('[data-test="partajare-fisier"]')].map(r => [r.querySelector('[data-test="partajare-nume"]').textContent, r.getAttribute('data-ok'),
    r.querySelector('[data-test="partajare-motiv"]')?.textContent || null])
  const tinte = () => [...u.d.querySelectorAll('[data-tinta]')].map(b => b.textContent)
  const tinta = id => u.d.querySelector(`[data-tinta="chat-${id}"]`)
  const trimite = () => u.d.querySelector('button[aria-label="Trimite"]')
  const mesaj = () => u.d.querySelector('textarea[aria-label="Mesaj (opțional)"]')
  return { u, client, ruta, randuri, tinte, tinta, trimite, mesaj, stocare }
}

/** server cu două conversații: A are un mesaj (deci e mai recentă), B nu */
function server() {
  const s = cuDocumente(serverFals())
  const A = s.adaugaChat({ name: 'Șantier Nord test' })
  const B = s.adaugaChat({ name: 'Birou test' })
  s.adaugaMesaj({ chat_id: A, content: 'ultimul mesaj' })
  return { s, A, B }
}

domObligatoriu('Chat Web · „Partajare” din telefon (jsdom + react-dom)', () => {
  it('alegere → trimis în conversația ALEASĂ (text + poză + document, câte o dată), apoi conversația se deschide; depozitul se șterge', async () => {
    const { s, A, B } = server()
    const cs = cachesFals()
    await depune(cs, { id: ID_A, cont: U1, text: 'Vezi devizul', fisiere: [pdfFals('Deviz lot 2.pdf'), jpg()] })
    const { u, ruta, randuri, tinte, tinta, trimite, mesaj } = await scena(s, { cale: `/partajare?id=${ID_A}`, cs })
    await u.pana(() => randuri().length === 2 && tinte().length === 2)
    expect(randuri()).toEqual([['Deviz lot 2.pdf', 'da', null], ['IMG_0001.jpg', 'da', null]])
    expect(tinte()[0]).toContain('Șantier Nord test')             // cea mai recentă prima
    expect(mesaj().value).toBe('Vezi devizul')
    expect(trimite().disabled).toBe(true)                          // nimic ales: nu se poate trimite
    await u.apasa(tinta(B))
    expect(tinta(B).getAttribute('aria-checked')).toBe('true')
    expect(s.chat_messages.filter(m => m.chat_id === B)).toHaveLength(0)   // alegerea singură nu trimite nimic
    await u.apasa(trimite())
    await u.pana(() => ruta() === `/c/${B}`)
    await u.pana(() => s.chat_documente.length === 1 && s.chat_messages.some(m => m.imagine_path))
    const inB = s.chat_messages.filter(m => m.chat_id === B)
    expect(inB.map(m => (m.imagine_path ? 'poza' : m.content)).sort()).toEqual([AGRAFA + 'Deviz lot 2.pdf', 'Vezi devizul', 'poza'].sort())
    expect(inB.find(m => m.imagine_path).imagine_path.startsWith(`${B}/`)).toBe(true)
    expect(s.chat_documente[0]).toMatchObject({ chat_id: B, nume: 'Deviz lot 2.pdf' })
    expect(s.chat_messages.filter(m => m.chat_id === A).map(m => m.content)).toEqual(['ultimul mesaj'])
    expect(cs.depozite()).toEqual([])
  })

  it('Renunță: nimic trimis, depozitul se șterge, înapoi la conversații', async () => {
    const { s, A } = server()
    const cs = cachesFals()
    await depune(cs, { id: ID_A, cont: U1, fisiere: [pdfFals('Contract.pdf')] })
    const { u, ruta, randuri, tinta } = await scena(s, { cale: `/partajare?id=${ID_A}`, cs })
    await u.pana(() => randuri().length === 1 && !!tinta(A))
    await u.apasa(tinta(A))
    await u.apasa(u.buton('Renunță'))
    await u.pana(() => ruta() === '/')
    await u.pana(() => !!u.d.querySelector('[data-test="bun-venit"]'))
    expect(cs.depozite()).toEqual([])
    expect(s.chat_messages.map(m => m.content)).toEqual(['ultimul mesaj'])
    expect(s.xhr).toHaveLength(0)
  })

  it('neintrat în cont: întâi intrarea (cu explicație), apoi alegerea; alt cont decât cel de la partajare nu vede fișierele', async () => {
    const { s } = server()
    const cs = cachesFals()
    await depune(cs, { id: ID_A, cont: null, fisiere: [pdfFals('Releveu.pdf')] })
    const { u, randuri } = await scena(s, { cale: `/partajare?id=${ID_A}`, cs, logat: false })
    expect(u.d.querySelector('[data-test="partajare-intra"]').textContent).toBe('Intră în cont ca să trimiți ce ai partajat.')
    expect(u.text()).not.toContain('Releveu.pdf')
    await u.scrie(u.d.querySelector('#chat-email'), 'unu@exemplu.test')
    await u.scrie(u.d.querySelector('#chat-parola'), 'parola-test')
    await u.act(async () => { u.d.querySelector('form').dispatchEvent(new u.j.window.Event('submit', { bubbles: true, cancelable: true })) })
    await u.pana(() => randuri().length === 1)
    expect(randuri()[0][0]).toBe('Releveu.pdf')
    curataTot()
    // partajat de contul DOI, deschis de contul UNU: nimic de văzut, depozitul se șterge
    const { s: s2 } = server()
    const cs2 = cachesFals()
    await depune(cs2, { id: ID_A, cont: U2, fisiere: [pdfFals('Al altcuiva.pdf')] })
    const { u: u2 } = await scena(s2, { cale: `/partajare?id=${ID_A}`, cs: cs2 })
    await u2.pana(() => !!u2.d.querySelector('[data-test="partajare-mesaj"]'))
    expect(u2.d.querySelector('[data-test="partajare-mesaj"]').textContent).toMatch(/^Nu mai e nimic de trimis/)
    expect(u2.text()).not.toContain('Al altcuiva.pdf')
    expect(cs2.depozite()).toEqual([])
  })

  it('fișier nepermis / fals lângă unul bun: motivul pe rândul lui (înainte de Trimite); cel bun pleacă, celelalte nu', async () => {
    const { s, B } = server()
    const cs = cachesFals()
    const exe = new File([new Uint8Array([77, 90, 0, 0])], 'instalare.exe', { type: 'application/octet-stream' })
    const docxFals = new File(['nu e o arhivă'], 'Ofertă.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
    await depune(cs, { id: ID_A, cont: U1, fisiere: [exe, pdfFals('Bun.pdf'), docxFals, { nume: 'Plan uriaș.pdf', tip: 'application/pdf', marime: 30 * 1024 * 1024 }] })
    const { u, ruta, randuri, tinta, trimite } = await scena(s, { cale: `/partajare?id=${ID_A}`, cs })
    await u.pana(() => randuri().length === 4 && randuri()[2][1] === 'nu')
    expect(randuri()).toEqual([
      ['instalare.exe', 'nu', expect.stringMatching(/^Tip de fișier nepermis \(\.exe\)/)],
      ['Bun.pdf', 'da', null],
      ['Ofertă.docx', 'nu', 'Fișierul nu pare a fi un .docx adevărat (conținutul nu se potrivește cu extensia).'],
      ['Plan uriaș.pdf', 'nu', 'Fișierul e prea mare (30,0 MB); se pot trimite cel mult 25 MB.'],
    ])
    await u.apasa(tinta(B))
    await u.apasa(trimite())
    await u.pana(() => ruta() === `/c/${B}`)
    await u.pana(() => s.chat_documente.length === 1)
    expect(s.chat_documente.map(d => d.nume)).toEqual(['Bun.pdf'])
    expect(s.xhr).toHaveLength(1)
  })

  it('dublu-clic pe Trimite: o singură trimitere', async () => {
    const { s, B } = server()
    const cs = cachesFals()
    await depune(cs, { id: ID_A, cont: U1, text: 'o singură dată', fisiere: [pdfFals('Unic.pdf')] })
    const { u, ruta, randuri, tinta, trimite } = await scena(s, { cale: `/partajare?id=${ID_A}`, cs })
    await u.pana(() => randuri().length === 1 && !!tinta(B))
    await u.apasa(tinta(B))
    const b = trimite()
    await u.act(async () => {
      b.dispatchEvent(new u.j.window.MouseEvent('click', { bubbles: true }))
      b.dispatchEvent(new u.j.window.MouseEvent('click', { bubbles: true }))
    })
    await u.asteapta()
    await u.pana(() => ruta() === `/c/${B}` && s.chat_documente.length === 1)
    await u.asteapta(10)
    expect(s.chat_messages.filter(m => m.content === 'o singură dată')).toHaveLength(1)
    expect(s.chat_documente).toHaveLength(1)
    expect(s.xhr).toHaveLength(1)
  })

  it('reîncărcarea: înainte de Trimite arată din nou alegerea; după Trimite nu mai trimite nimic (chiar dacă ștergerea depozitului n-a apucat)', async () => {
    const { s, B } = server()
    const cs = cachesFals()
    const stergeReal = cs.delete
    await depune(cs, { id: ID_A, cont: U1, text: 'după reîncărcare', fisiere: [pdfFals('Reluare.pdf')] })
    const stocare = stocareMemorie()                           // același localStorage în toate „încărcările” paginii
    const p1 = await scena(s, { cale: `/partajare?id=${ID_A}`, cs, stocare })
    await p1.u.pana(() => p1.randuri().length === 1)
    curataTot()                                                // „reîncărcare” înainte de Trimite
    const p2 = await scena(s, { cale: `/partajare?id=${ID_A}`, cs, stocare })
    await p2.u.pana(() => p2.randuri().length === 1 && !!p2.tinta(B))
    cs.delete = async () => false                              // ca și cum pagina s-ar închide înainte de ștergerea depozitului
    await p2.u.apasa(p2.tinta(B))
    await p2.u.apasa(p2.trimite())
    await p2.u.pana(() => p2.ruta() === `/c/${B}` && s.chat_documente.length === 1)
    expect(cs.depozite()).toHaveLength(1)                     // depozitul a rămas…
    curataTot()                                                // „reîncărcare” după Trimite
    cs.delete = stergeReal
    const p3 = await scena(s, { cale: `/partajare?id=${ID_A}`, cs, stocare })
    await p3.u.pana(() => !!p3.u.d.querySelector('[data-test="partajare-mesaj"]'))
    expect(p3.u.d.querySelector('[data-test="partajare-mesaj"]').textContent).toMatch(/^Nu mai e nimic de trimis/)
    await p3.u.asteapta(10)
    expect(s.chat_messages.filter(m => m.content === 'după reîncărcare')).toHaveLength(1)   // …dar nu s-a trimis a doua oară
    expect(s.chat_documente).toHaveLength(1)
    expect(cs.depozite()).toEqual([])                         // și acum se șterge
  })

  it('text / link fără fișier: mesaj text editabil, trimis cum l-a lăsat omul', async () => {
    const { s, A } = server()
    const cs = cachesFals()
    await depune(cs, { id: ID_A, cont: U1, titlu: 'Normativ gaze', url: 'https://exemplu.test/normativ' })
    const { u, ruta, randuri, tinta, trimite, mesaj } = await scena(s, { cale: `/partajare?id=${ID_A}`, cs })
    await u.pana(() => !!mesaj() && !!tinta(A))
    expect(randuri()).toEqual([])
    expect(mesaj().value).toBe('Normativ gaze\nhttps://exemplu.test/normativ')
    await u.scrie(mesaj(), 'De citit: https://exemplu.test/normativ')
    await u.apasa(tinta(A))
    await u.apasa(trimite())
    await u.pana(() => ruta() === `/c/${A}`)
    await u.pana(() => s.chat_messages.some(m => m.content === 'De citit: https://exemplu.test/normativ'))
    expect(s.chat_messages.filter(m => m.chat_id === A).map(m => m.content)).toEqual(['ultimul mesaj', 'De citit: https://exemplu.test/normativ'])
  })

  it('fără service worker (POST ajuns la server, redirecționat): pagina chat-ului cu un mesaj clar, nu o eroare', async () => {
    const { s } = server()
    const { u } = await scena(s, { cale: '/partajare?eroare=fara-sw', cs: cachesFals() })
    await u.pana(() => !!u.d.querySelector('[data-test="partajare-mesaj"]'))
    expect(u.d.querySelector('[data-test="partajare-mesaj"]').textContent).toBe('Partajarea nu a ajuns în aplicație. Deschide o dată Chat Gazpet (cu internet), apoi încearcă din nou din meniul Partajare.')
    expect(u.buton('La conversații')).toBeTruthy()
  })

  it('ieșirea din cont șterge depozitele și marcajul contului', async () => {
    const { s } = server()
    const cs = cachesFals()
    await depune(cs, { id: ID_A, cont: U1, fisiere: [pdfFals('Nefolosit.pdf')] })
    const { u } = await scena(s, { cale: '/', cs })
    await u.pana(() => cs.nume().includes('gazpet-partajare-cont'))   // marcajul contului logat (citit de service worker la partajare)
    window.confirm = () => true
    await u.apasa(u.d.querySelector('button[aria-label="Ieși din cont"]'))
    await u.pana(() => cs.nume().length === 0)
  })

  it('fereastra de instalare: fraza despre Partajare doar pe Android (pe iPhone nicio promisiune)', async () => {
    for (const [ua, are] of [[UA_ANDROID, true], [UA_IPHONE, false]]) {
      const { s } = server()
      const { u } = await scena(s, { cale: '/', cs: cachesFals(), ua })
      await u.pana(() => !!u.d.querySelector('button[aria-label="Instalează pe calculator / telefon"]'))
      await u.apasa(u.d.querySelector('button[aria-label="Instalează pe calculator / telefon"]'))
      await u.pana(() => !!u.d.querySelector('[role="dialog"][aria-label="Instalează Chat Web Gazpet"]'))
      expect(!!u.d.querySelector('[data-test="nota-partajare"]')).toBe(are)
      expect(u.text().includes('apare și la Partajare')).toBe(are)
      curataTot()
    }
  })
})
