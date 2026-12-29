// Mențiunile „@nume” în pagina Chat Web REALĂ (jsdom + react-dom), cu serverul Supabase FALS (chatFals.testutil.js, nume inventate):
// „@” → lista → alegere → trimis; Enter alege fără să trimită; săgeți; Esc; alegerea la mijlocul textului; bula „pentru tine”; textul
// cu HTML rămâne text; semnul „@” din listă și dispariția lui; butonul „@ N”. Fără jsdom suita PICĂ explicit (REDARI_JSDOM_DIR).
import { afterEach, it, expect, vi } from 'vitest'
vi.mock('../lib/supabase.js', () => ({ supabase: {} }))
import './domTimpuriu.testutil.js'          // PRIMUL: react-router-dom încarcă react-dom, care trebuie să vadă un DOM
import { MemoryRouter } from 'react-router-dom'
import { stocareMemorie } from './chatMotor.js'
import ChatWebApp from './ChatWebApp.jsx'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'
import { serverFals, clientFals, U1, U2, U3 } from './chatFals.testutil.js'

afterEach(() => { curataTot() })

async function scena(s, { cale = '/' } = {}) {
  // eu = U1; doi colegi cu nume suprapuse
  s.profiles.push({ id: U1, name: 'POPESCU ANA' }, { id: U2, name: 'IONESCU DAN' }, { id: U3, name: 'IONESCU DANA' })
  const client = clientFals(s, U1)
  client.auth = {
    getSession: async () => ({ data: { session: { user: { id: U1 } } }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  }
  Object.defineProperty(globalThis, 'localStorage', { value: stocareMemorie(), configurable: true, writable: true })
  const u = await monteaza(<MemoryRouter initialEntries={[cale]}><ChatWebApp client={client} /></MemoryRouter>)
  Object.defineProperty(u.j.window, 'innerWidth', { value: 1280, configurable: true })
  await u.act(async () => { u.j.window.dispatchEvent(new u.j.window.Event('resize')) })
  await u.asteapta()
  const caseta = () => u.d.querySelector('textarea[aria-label="Mesaj"]')
  const tasta = async (key, extra = {}) => { await u.act(async () => { caseta().dispatchEvent(new u.j.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra })) }); await u.asteapta() }
  const lista = () => u.d.querySelector('[role="listbox"][data-test="lista-mentiuni"]')
  const optiuni = () => [...u.d.querySelectorAll('[role="option"][data-test="optiune-mentiune"]')].map(x => x.textContent)
  // scrie cu cursorul pus explicit (la mijlocul textului), ca o tastatură care compune cuvântul: doar evenimentul „input”
  const scrieLa = async (val, pozitie) => {
    const el = caseta()
    const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set
    await u.act(async () => { set.call(el, val); el.setSelectionRange(pozitie, pozitie); el.dispatchEvent(new u.j.window.Event('input', { bubbles: true })) })
    await u.asteapta()
  }
  return { u, caseta, tasta, lista, optiuni, scrieLa }
}
const grup = s => s.adaugaChat({ name: 'Șantier test', members: [U1, U2, U3] })

domObligatoriu('Chat Web Gazpet · mențiuni „@nume” (jsdom + react-dom)', () => {
  it('„@” → lista membrilor (fără mine) → alegere cu click → „@Nume ” în casetă → trimis; bula arată mențiunea îngroșată', async () => {
    const s = serverFals(); const A = grup(s)
    const { u, caseta, tasta, lista, optiuni } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => u.text().includes('Niciun mesaj încă') && u.text().includes('IONESCU DANA'))
    await u.scrie(caseta(), '@')
    expect(!!lista()).toBe(true)
    expect(optiuni()).toEqual(['IDIONESCU DAN', 'IDIONESCU DANA'])          // inițialele avatarului + numele; fără POPESCU ANA (eu)
    expect(caseta().getAttribute('aria-expanded')).toBe('true')
    await u.scrie(caseta(), '@dana')
    expect(optiuni()).toEqual(['IDIONESCU DANA'])
    await u.apasa(u.d.querySelector('[data-test="optiune-mentiune"]'))
    expect(caseta().value).toBe('@IONESCU DANA ')
    expect(!!lista()).toBe(false)
    expect(s.chat_messages).toHaveLength(0)
    await u.scrie(caseta(), '@IONESCU DANA vino')
    await tasta('Enter')
    await u.pana(() => s.chat_messages.some(x => x.content === '@IONESCU DANA vino'))
    await u.pana(() => !!u.d.querySelector(`[data-mesaj="server"] [data-mentiune="${U3}"]`))
    expect(u.d.querySelector(`[data-mentiune="${U3}"]`).textContent).toBe('@IONESCU DANA')
    expect(u.d.querySelector('[data-pentru-tine]')).toBeNull()               // mesajul meu nu e „pentru tine”
  })

  it('cu lista deschisă: săgeți + Enter aleg și NU trimit; Esc închide (Enter trimite apoi); alegerea merge și la mijlocul textului', async () => {
    const s = serverFals(); const A = grup(s)
    const { u, caseta, tasta, lista, optiuni, scrieLa } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => u.text().includes('IONESCU DANA'))
    await u.scrie(caseta(), 'salut @io')
    expect(optiuni()).toEqual(['IDIONESCU DAN', 'IDIONESCU DANA'])
    expect(u.d.querySelector('[role="option"][aria-selected="true"]').textContent).toBe('IDIONESCU DAN')
    await tasta('ArrowDown')
    expect(u.d.querySelector('[role="option"][aria-selected="true"]').textContent).toBe('IDIONESCU DANA')
    await tasta('Enter')
    expect(caseta().value).toBe('salut @IONESCU DANA ')
    expect(s.chat_messages).toHaveLength(0)
    // Esc
    await u.scrie(caseta(), 'salut @IONESCU DANA @')
    expect(!!lista()).toBe(true)
    await tasta('Escape')
    expect(!!lista()).toBe(false)
    expect(caseta().value).toBe('salut @IONESCU DANA @')
    await tasta('Enter')
    await u.pana(() => s.chat_messages.some(x => x.content === 'salut @IONESCU DANA @'))
    // la mijlocul textului: cursorul după „@da”
    await scrieLa('vezi @da și restul', 8)
    expect(optiuni()).toEqual(['IDIONESCU DAN', 'IDIONESCU DANA'])
    await tasta('Tab')
    expect(caseta().value).toBe('vezi @IONESCU DAN și restul')
    expect(caseta().selectionStart).toBe(18)
    expect(!!lista()).toBe(false)
  })

  it('bula altcuiva care mă menționează: fundal / margine distinctă + „pentru tine”; textul cu HTML rămâne text; rândurile noi se păstrează', async () => {
    const s = serverFals(); const A = grup(s)
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'salut @popescu ana,\nvezi <b>asta</b> <img src=x onerror=alert(1)>' })
    s.adaugaMesaj({ chat_id: A, sender_id: U3, content: 'iar @IONESCU DAN vine mâine' })
    const { u } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => u.d.querySelectorAll('[data-mentiune]').length === 2)
    const tine = [...u.d.querySelectorAll('[data-pentru-tine]')]
    expect(tine).toHaveLength(1)
    expect(tine[0].querySelector('[data-test="pentru-tine"]').textContent).toBe('pentru tine')
    expect(tine[0].getAttribute('style')).toContain('border-left')
    const text = tine[0].querySelector('[data-text]')
    expect(text.textContent).toBe('salut @popescu ana,\nvezi <b>asta</b> <img src=x onerror=alert(1)>')
    expect(text.querySelector('b, img')).toBeNull()
    expect(text.querySelector(`[data-mentiune="${U1}"]`).textContent).toBe('@popescu ana')
    expect(u.d.querySelector(`[data-mentiune="${U2}"]`).textContent).toBe('@IONESCU DAN')
    expect(u.d.querySelector(`[data-mentiune="${U2}"]`).closest('[data-pentru-tine]')).toBeNull()
  })

  it('lista: semnul „@” la conversația cu mențiune necitită (nu la cealaltă); dispare după citire; „@ N” duce prin mențiuni și dispare după ultima', async () => {
    const s = serverFals(); const A = grup(s)
    const B = s.adaugaChat({ name: 'Birou test', members: [U1, U2] })
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: '@POPESCU ANA prima' })
    s.adaugaMesaj({ chat_id: A, sender_id: U3, content: 'fără' })
    s.adaugaMesaj({ chat_id: A, sender_id: U3, content: 'a doua, @Popescu Ana' })
    s.adaugaMesaj({ chat_id: B, sender_id: U2, content: 'necitit fără mențiune' })
    const { u } = await scena(s)
    const semn = id => u.d.querySelector(`[data-chat-id="${id}"] [data-test="semn-mentiune"]`)
    await u.pana(() => !!semn(A))
    expect(!!semn(B)).toBe(false)
    expect(u.d.querySelector(`[data-chat-id="${B}"]`).textContent).toContain('1')       // necititele lui B rămân
    await u.apasa(u.d.querySelector(`[data-chat-id="${A}"]`))
    await u.pana(() => !!u.d.querySelector('[data-test="salt-mentiune"]'))
    const salt = () => u.d.querySelector('[data-test="salt-mentiune"]')
    expect(salt().textContent.trim()).toBe('@ 2')
    await u.pana(() => !semn(A))                                                          // citită → semnul pleacă
    await u.apasa(salt())
    expect(salt().textContent.trim()).toBe('@ 1')
    await u.apasa(salt())
    expect(!!salt()).toBe(false)
  })

  it('Android: Enter cu keyCode 229 și lista deschisă alege, nu trimite; în compunere nu face nimic (Jak r1)', async () => {
    const s = serverFals(); const A = grup(s)
    const { u, caseta, tasta } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => u.text().includes('IONESCU DANA'))
    await u.scrie(caseta(), 'salut @dana')
    await tasta('Enter', { keyCode: 229, isComposing: true })
    expect(caseta().value).toBe('salut @dana')
    await tasta('Enter', { keyCode: 229 })
    expect(caseta().value).toBe('salut @IONESCU DANA ')
    expect(s.chat_messages).toHaveLength(0)
  })

  it('mențiune necitită mai veche decât pagina încărcată: „@ 1” o aduce, apoi dispare (Jak r1)', async () => {
    const s = serverFals(); const A = grup(s)
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'început' })
    s.chat_members.find(x => x.chat_id === A && x.user_id === U1).last_read_at = s.ceas()
    const tinta = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: '@POPESCU ANA veche' })
    for (let i = 0; i < 70; i++) s.adaugaMesaj({ chat_id: A, sender_id: U3, content: `mesaj ${i}` })
    const { u } = await scena(s, { cale: `/c/${A}` })
    const salt = () => u.d.querySelector('[data-test="salt-mentiune"]')
    await u.pana(() => !!salt())
    expect(salt().textContent.trim()).toBe('@ 1')
    expect(!!u.d.querySelector(`[data-mesaj-id="${tinta.id}"]`)).toBe(false)
    await u.apasa(salt())
    await u.pana(() => !!u.d.querySelector(`[data-mesaj-id="${tinta.id}"]`))
    await u.pana(() => !salt())
  })

  it('conversație cu membrii încă necitiți: „@” nu deschide nicio listă și nu dă eroare', async () => {
    const s = serverFals(); const A = grup(s)
    const elib = s.opreste('chat_members')
    const { u, caseta, lista } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => !!caseta())
    await u.scrie(caseta(), '@io')
    expect(!!lista()).toBe(false)
    expect(u.d.querySelector('[role="alert"]')).toBeNull()
    elib()
    await u.pana(() => u.text().includes('IONESCU DANA'))
    await u.scrie(caseta(), '@io ')
    await u.scrie(caseta(), '@io')
    expect(!!lista()).toBe(true)
  })
})
