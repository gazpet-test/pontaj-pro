// Panoul de chat din ERP (InternalChat.jsx) REAL în jsdom, cu serverul Supabase FALS (chatFals.testutil.js, date inventate):
// ultimele 50 + „mesaje mai vechi”, trimiterea vizibilă imediat (🕓 → ✓), offline → online, refuz cu Reîncearcă / Șterge, ciorna pe
// conversație, citit doar cu panoul deschis, schimbare rapidă de chat, migrarea neaplicată fără eroare pe ecran.
// Fără jsdom suita PICĂ explicit (domObligatoriu; REDARI_JSDOM_DIR=<folder cu jsdom>).
import { afterEach, it, expect, vi } from 'vitest'
const ref = vi.hoisted(() => ({ client: null }))
vi.mock('../lib/supabase.js', () => ({ supabase: new Proxy({}, { get: (_, k) => (typeof ref.client[k] === 'function' ? ref.client[k].bind(ref.client) : ref.client[k]) }) }))
import InternalChat from '../InternalChat.jsx'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'
import { serverFals, clientFals, U1, U2 } from './chatFals.testutil.js'
import { stocareMemorie } from './chatMotor.js'
import { citesteCoada } from './chatLogica.js'

let stocare
afterEach(() => { curataTot(); ref.client = null })

async function scena(s, { uid = U1 } = {}) {
  ref.client = clientFals(s, uid)
  stocare = stocareMemorie()
  Object.defineProperty(globalThis, 'localStorage', { value: stocare, configurable: true, writable: true })
  s.profiles.push({ id: U1, name: 'TEST UNU', email: 'unu@exemplu.test' }, { id: U2, name: 'TEST DOI', email: 'doi@exemplu.test' })
  const u = await monteaza(<InternalChat profile={{ id: uid, name: 'TEST UNU' }} />)
  const deschide = async () => { await u.act(async () => { u.j.window.dispatchEvent(new u.j.window.CustomEvent('gazpet:chat-toggle', { detail: { open: true } })) }); await u.asteapta() }
  const caseta = () => u.d.querySelector('textarea[aria-label="Mesaj"]')
  const enter = async () => { await u.act(async () => { caseta().dispatchEvent(new u.j.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) }); await u.asteapta() }
  const bule = () => [...u.d.querySelectorAll('[data-mesaj] [data-text]')].map(x => x.textContent)
  const alegeChat = async id => u.apasa(u.d.querySelector(`[data-chat-id="${id}"]`))
  return { u, deschide, caseta, enter, bule, alegeChat }
}

domObligatoriu('Chat · panoul din ERP (jsdom + react-dom)', () => {
  it('ultimele 50 la deschidere, apoi „mesaje mai vechi”; mesajul trimis apare imediat cu 🕓 și devine ✓', async () => {
    const s = serverFals(); const chat = s.adaugaChat({ name: 'Grup test' })
    for (let i = 0; i < 230; i++) s.adaugaMesaj({ chat_id: chat, content: `vechi ${i}` })
    const { u, deschide, caseta, enter, bule } = await scena(s)
    await deschide()
    await u.pana(() => bule().length === 50)
    expect(bule()[0]).toBe('vechi 180')
    expect(bule().at(-1)).toBe('vechi 229')
    await u.apasa(u.buton('Mesaje mai vechi'))
    await u.pana(() => bule().length === 100)
    expect(bule()[0]).toBe('vechi 130')
    // trimiterea: serverul „agățat” → bula e deja pe ecran, în așteptare
    const elib = s.opreste('chat_messages')
    await u.scrie(caseta(), 'salut echipa')
    await enter()
    expect(caseta().value).toBe('')
    await u.pana(() => u.text().includes('salut echipa'))
    expect(u.d.querySelector('[data-mesaj="local"] [data-text]')?.textContent).toBe('salut echipa')
    expect(u.d.querySelector('[title="În așteptare"]')).not.toBeNull()
    elib()
    await u.pana(() => !u.d.querySelector('[data-mesaj="local"]'))
    expect(bule().filter(x => x === 'salut echipa')).toHaveLength(1)
    expect(s.chat_messages.filter(x => x.content === 'salut echipa')).toHaveLength(1)
  })

  it('fără internet: mesajul rămâne în coadă (și în stocare); la revenire pleacă singur', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    const { u, deschide, caseta, enter } = await scena(s)
    await deschide()
    await u.pana(() => u.text().includes('Niciun mesaj încă'))
    s.offline = true
    await u.scrie(caseta(), 'de pe șantier')
    await enter()
    await u.pana(() => !!u.d.querySelector('[data-mesaj="local"]'))
    expect(citesteCoada(stocare, U1).map(x => x.content)).toEqual(['de pe șantier'])
    s.offline = false
    await u.act(async () => { u.j.window.dispatchEvent(new u.j.window.Event('online')) })
    await u.pana(() => !u.d.querySelector('[data-mesaj="local"]'))
    expect(s.chat_messages.map(x => [x.chat_id, x.content])).toEqual([[chat, 'de pe șantier']])
    expect(citesteCoada(stocare, U1)).toEqual([])
  })

  it('refuz sigur: „Netrimis” cu Reîncearcă / Șterge; peste 4000 de caractere = mesaj clar, nimic trimis', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    const { u, deschide, caseta, enter } = await scena(s)
    await deschide()
    await u.pana(() => u.text().includes('Niciun mesaj încă'))
    s.chat_members.splice(s.chat_members.findIndex(m => m.chat_id === chat && m.user_id === U1), 1)  // scos din grup între timp
    await u.scrie(caseta(), 'nu mai am voie')
    await enter()
    await u.pana(() => u.text().includes('Netrimis'))
    await u.apasa(u.buton('Șterge'))
    expect(u.text()).not.toContain('nu mai am voie')
    await u.scrie(caseta(), 'x'.repeat(4001))
    await enter()
    expect(u.text()).toContain('cel mult 4000')
    expect(caseta().value).toHaveLength(4001)
  })

  it('ciorna rămâne pe conversația ei; schimbarea rapidă nu amestecă mesajele', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Alfa' }); const B = s.adaugaChat({ name: 'Beta' })
    s.adaugaMesaj({ chat_id: A, content: 'în alfa' }); s.adaugaMesaj({ chat_id: B, content: 'în beta' })
    const { u, deschide, caseta, bule, alegeChat } = await scena(s)
    await deschide()
    await alegeChat(A)
    await u.pana(() => bule().includes('în alfa'))
    await u.scrie(caseta(), 'ciornă pentru alfa')
    await alegeChat(B)
    await u.pana(() => bule().includes('în beta'))
    expect(caseta().value).toBe('')
    await alegeChat(A)
    await u.pana(() => bule().includes('în alfa'))
    expect(caseta().value).toBe('ciornă pentru alfa')
    // B agățat (prima cerere de mesaje), apoi A, apoi din nou B: răspunsul întârziat nu amestecă nimic
    const elib = s.opreste('chat_messages')
    await alegeChat(B)
    expect(u.text()).toContain('Se încarcă')
    await alegeChat(A)
    await u.pana(() => bule().includes('în alfa'))
    await alegeChat(B)
    await u.pana(() => bule().includes('în beta'))
    elib()
    await u.asteapta()
    expect(bule()).toEqual(['în beta'])
    await alegeChat(A)
    await u.pana(() => bule().includes('în alfa'))
    expect(bule()).toEqual(['în alfa'])
  })

  it('citit doar cu panoul deschis pe conversație; migrarea neaplicată nu arată nicio eroare', async () => {
    const s = serverFals({ areClientId: false, areFnCreeaza: false }); const chat = s.adaugaChat()
    s.adaugaMesaj({ chat_id: chat, sender_id: U2, content: 'necitit' })
    const { u, deschide, caseta, enter, bule } = await scena(s)
    await u.asteapta()
    expect(s.rpc.filter(x => x.fn === 'fn_chat_mark_read')).toHaveLength(0)     // panoul închis: nimic marcat
    await deschide()
    await u.pana(() => bule().includes('necitit'))
    await u.pana(() => s.rpc.filter(x => x.fn === 'fn_chat_mark_read').length === 1)
    await u.scrie(caseta(), 'răspuns')
    await enter()
    await u.pana(() => s.chat_messages.some(x => x.content === 'răspuns'))
    await u.pana(() => !u.d.querySelector('[data-mesaj="local"]'))
    expect(u.d.querySelectorAll('[role="alert"]')).toHaveLength(0)
  })

  it('notificările cu aplicația închisă NU se pornesc din ERP: clopoțelul e o legătură spre Chat Web (?notificari=1), fără cerere de permisiune', async () => {
    const s = serverFals(); s.adaugaChat()
    let cereri = 0
    Object.defineProperty(globalThis, 'Notification', { value: { permission: 'default', requestPermission: async () => { cereri++; return 'granted' } }, configurable: true, writable: true })
    try {
      const { u, deschide } = await scena(s)
      await deschide()
      const l = u.d.querySelector('[data-test="legatura-notificari"]')
      expect(l.tagName).toBe('A')
      expect(l.getAttribute('aria-label')).toBe('Pornește notificările în Chat Web')
      expect(l.getAttribute('href')).toMatch(/\/chat\/\?notificari=1$/)
      expect(l.getAttribute('target')).toBe('_blank')
      await u.apasa(l)
      expect(cereri).toBe(0)
    } finally { delete globalThis.Notification }
  })

  it('participanții: apăsarea pe antet arată cine e în conversație; se închide odată cu panoul', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup test', members: [U2, U1] })
    const { u, deschide } = await scena(s)
    await deschide()
    const antet = () => u.d.querySelector('button[aria-label="Participanți: Grup test"]')
    await u.pana(() => !!antet())
    await u.apasa(antet())
    await u.pana(() => u.d.querySelectorAll('[data-participant]').length === 2)
    const f = u.d.querySelector('[data-test="participanti"]')
    expect(f.textContent).toContain('TEST DOI')
    expect(f.textContent).toContain('TEST UNU (tu)')
    expect(f.textContent).not.toContain('Modifică membrii')
    await u.apasa(f.querySelector('button[aria-label="Închide"]'))
    expect(u.d.querySelector('[data-test="participanti"]')).toBeNull()
  })
})
