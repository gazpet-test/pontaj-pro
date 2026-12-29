// „Trimite locația” pe ECRAN: pagina Chat Web REALĂ în jsdom (serverul Supabase FALS, date inventate) și geolocația falsă a ferestrei.
// Meniul agrafei → permisiunea (o singură poziție, precizie mare, cu limită de timp) → confirmarea cu precizia → Trimite = mesajul TEXT
// în formatul contractului → bula arată cardul cu „Deschide harta” (filă nouă, noopener). Refuzul permisiunii / fără semnal = mesaj clar,
// nimic trimis. Un text care seamănă dar nu respectă formatul rămâne text. Panoul din ERP nu primește opțiunea.
// Fără jsdom suita PICĂ explicit (REDARI_JSDOM_DIR=<folder cu jsdom>).
import { afterEach, it, expect, vi } from 'vitest'
vi.mock('../lib/supabase.js', () => ({ supabase: {} }))
import './domTimpuriu.testutil.js'
import { MemoryRouter } from 'react-router-dom'
import { stocareMemorie } from './chatMotor.js'
import ChatWebApp from './ChatWebApp.jsx'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'
import { serverFals, clientFals, U1, U2 } from './chatFals.testutil.js'
import { cachesFals } from './partajareFals.testutil.js'

const vechi = { caches: globalThis.caches }
afterEach(() => { curataTot(); globalThis.caches = vechi.caches })
const PIN = String.fromCodePoint(0x1F4CD)
const PM = String.fromCharCode(0xB1)

function client(s, uid) {
  const c = clientFals(s, uid)
  const sesiune = { user: { id: uid }, access_token: 'tok' }
  c.auth = { getSession: async () => ({ data: { session: sesiune }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({ error: null }) }
  return c
}
/** geolocația falsă: cererile se notează; raspunde(ok | eroare) le rezolvă pe toate cele în așteptare */
function geoFals() {
  const g = { cereri: [] }
  g.getCurrentPosition = (ok, er, opt) => { g.cereri.push({ ok, er, opt }) }
  g.watchPosition = () => { throw new Error('fără urmărire') }
  g.raspunde = r => { const l = g.cereri.splice(0); for (const c of l) { if (r.code) c.er(r); else c.ok({ coords: r }) } }
  return g
}

async function scena(s, cale) {
  s.profiles.push({ id: U1, name: 'TEST UNU' }, { id: U2, name: 'TEST DOI' })
  globalThis.caches = cachesFals()
  Object.defineProperty(globalThis, 'localStorage', { value: stocareMemorie(), configurable: true, writable: true })
  const u = await monteaza(<MemoryRouter initialEntries={[cale]}><ChatWebApp client={client(s, U1)} /></MemoryRouter>)
  const geo = geoFals()
  Object.defineProperty(u.j.window.navigator, 'geolocation', { value: geo, configurable: true })
  const agrafa = () => u.d.querySelector('button[aria-label="Atașează"]')
  const optiuni = () => [...u.d.querySelectorAll('[role="menu"] [role="menuitem"]')].map(b => b.textContent.trim())
  const deschideLocatia = async () => {
    await u.pana(() => !!agrafa())
    await u.apasa(agrafa())
    await u.apasa(u.d.querySelector('[data-test="agrafa-locatie"]'))
    await u.pana(() => !!u.d.querySelector('[data-test="fereastra-locatie"]'))
  }
  return { u, geo, agrafa, optiuni, deschideLocatia }
}

domObligatoriu('Chat Web · „Trimite locația” (jsdom + react-dom)', () => {
  it('agrafa → „Trimite locația” → o poziție (precizie mare, limită de timp) → confirmare cu ±metri → Trimite = mesajul contractului → card cu „Deschide harta”', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Șantier test' })
    const { u, geo, agrafa, optiuni, deschideLocatia } = await scena(s, `/c/${A}`)
    await u.pana(() => !!agrafa())
    await u.apasa(agrafa())
    expect(optiuni()).toEqual(['🖼️Poză', '📄Document', `${PIN}Trimite locația`])
    await u.apasa(agrafa())                                    // închide meniul
    await deschideLocatia()
    expect(geo.cereri).toHaveLength(1)
    expect(geo.cereri[0].opt).toEqual({ enableHighAccuracy: true, timeout: 20000, maximumAge: 0 })
    expect(u.d.querySelector('[data-test="fereastra-locatie"]').textContent).toContain('Se caută poziția')
    expect(s.chat_messages).toHaveLength(0)
    await u.act(async () => { geo.raspunde({ latitude: 44.9465123, longitude: 26.0123449, accuracy: 12.4 }) })
    await u.pana(() => !!u.d.querySelector('[data-test="pozitie-gasita"]'))
    expect(u.d.querySelector('[data-test="pozitie-gasita"]').textContent).toContain(`±12 m`)
    expect(s.chat_messages).toHaveLength(0)                    // nimic trimis înainte de Trimite
    await u.apasa(u.buton('Trimite'))
    await u.pana(() => s.chat_messages.length === 1)
    expect(s.chat_messages[0].content).toBe(`${PIN} Locație (${PM}12 m): https://www.google.com/maps?q=44.946512,26.012345`)
    expect(u.d.querySelector('[data-test="fereastra-locatie"]')).toBeNull()
    await u.pana(() => !!u.d.querySelector('[data-mesaj="server"] [data-test="card-locatie"]'))
    const a = u.d.querySelector('[data-test="deschide-harta"]')
    expect([a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')]).toEqual(['https://www.google.com/maps?q=44.946512,26.012345', '_blank', 'noopener noreferrer'])
    expect(u.d.querySelector('[data-test="card-locatie"]').textContent).toContain(`precizie ±12 m`)
    expect(u.d.querySelector('iframe')).toBeNull()             // fără hartă încărcată în chat
  })

  it('cu bara de răspuns deschisă: locația pleacă CA RĂSPUNS (cu citatul) și închide bara; textul următor pleacă fără citat', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Șantier test' })
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'unde sunteți?' })
    const { u, geo, deschideLocatia } = await scena(s, `/c/${A}`)
    const butonRaspunde = () => u.d.querySelector(`[data-mesaj-id="${orig.id}"] [data-test="buton-raspunde"]`)
    const bare = () => [...u.d.querySelectorAll('[data-test="bara-citat"]')]
    await u.pana(() => !!butonRaspunde())
    await u.apasa(butonRaspunde())
    expect(bare()).toHaveLength(1)
    await deschideLocatia()
    // fereastra acoperă caseta: bara se vede și în ea
    expect(!!u.d.querySelector('[data-test="fereastra-locatie"] [data-test="bara-citat"]')).toBe(true)
    await u.act(async () => { geo.raspunde({ latitude: 44.9465123, longitude: 26.0123449, accuracy: 12.4 }) })
    await u.pana(() => !!u.d.querySelector('[data-test="pozitie-gasita"]'))
    await u.apasa(u.buton('Trimite'))
    await u.pana(() => s.chat_messages.length === 2)
    const loc = s.chat_messages.find(m => m.content.startsWith(PIN))
    expect(loc.reply_to_id).toBe(orig.id)
    expect(u.d.querySelector('[data-test="fereastra-locatie"]')).toBeNull()
    expect(bare()).toHaveLength(0)                               // bara consumată: nu trece la mesajul următor
    const caseta = u.d.querySelector('textarea[aria-label="Mesaj"]')
    await u.scrie(caseta, 'am plecat')
    await u.act(async () => { caseta.dispatchEvent(new u.j.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    await u.pana(() => s.chat_messages.some(m => m.content === 'am plecat'))
    expect(s.chat_messages.find(m => m.content === 'am plecat').reply_to_id).toBeNull()
  })

  it('„Renunță” la răspuns din fereastra locației: locația pleacă fără citat', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Șantier test' })
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'unde sunteți?' })
    const { u, geo, deschideLocatia } = await scena(s, `/c/${A}`)
    const butonRaspunde = () => u.d.querySelector(`[data-mesaj-id="${orig.id}"] [data-test="buton-raspunde"]`)
    await u.pana(() => !!butonRaspunde())
    await u.apasa(butonRaspunde())
    await deschideLocatia()
    await u.apasa(u.d.querySelector('[data-test="fereastra-locatie"] [data-test="renunta-raspuns"]'))
    expect(u.d.querySelector('[data-test="bara-citat"]')).toBeNull()
    await u.act(async () => { geo.raspunde({ latitude: 44.9465123, longitude: 26.0123449, accuracy: 12.4 }) })
    await u.pana(() => !!u.d.querySelector('[data-test="pozitie-gasita"]'))
    await u.apasa(u.buton('Trimite'))
    await u.pana(() => s.chat_messages.length === 2)
    expect(s.chat_messages.find(m => m.content.startsWith(PIN)).reply_to_id).toBeNull()
  })

  it('refuzul permisiunii: mesaj clar cu ce e de făcut, nimic trimis; „Încearcă din nou” cere din nou; fără semnal / timp depășit au mesajul lor', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Șantier test' })
    const { u, geo, deschideLocatia } = await scena(s, `/c/${A}`)
    await deschideLocatia()
    await u.act(async () => { geo.raspunde({ code: 1, message: 'User denied Geolocation' }) })
    await u.pana(() => !!u.d.querySelector('[data-test="eroare-locatie"]'))
    expect(u.d.querySelector('[data-test="eroare-locatie"]').textContent).toMatch(/^Nu ai dat voie la locație\. Permite-o din setările browserului/)
    expect(u.butoane().map(b => b.textContent)).not.toContain('Trimite')
    await u.apasa(u.buton('Încearcă din nou'))
    expect(geo.cereri).toHaveLength(1)
    await u.act(async () => { geo.raspunde({ code: 2 }) })
    await u.pana(() => /fără semnal/.test(u.d.querySelector('[data-test="eroare-locatie"]')?.textContent || ''))
    await u.apasa(u.buton('Încearcă din nou'))
    await u.act(async () => { geo.raspunde({ code: 3 }) })
    await u.pana(() => /nu a venit la timp/.test(u.d.querySelector('[data-test="eroare-locatie"]')?.textContent || ''))
    await u.apasa(u.buton('Renunță'))
    expect(u.d.querySelector('[data-test="fereastra-locatie"]')).toBeNull()
    expect(s.chat_messages).toHaveLength(0)
  })

  it('poziția venită după Renunță nu deschide nimic și nu trimite nimic (L24)', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Șantier test' })
    const { u, geo, deschideLocatia } = await scena(s, `/c/${A}`)
    await deschideLocatia()
    await u.apasa(u.buton('Renunță'))
    await u.act(async () => { geo.raspunde({ latitude: 45, longitude: 26, accuracy: 5 }) })
    await u.asteapta()
    expect(u.d.querySelector('[data-test="fereastra-locatie"]')).toBeNull()
    expect(s.chat_messages).toHaveLength(0)
  })

  it('un text care doar seamănă (alt domeniu / text în plus / coordonate greșite) rămâne text simplu, fără card', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Șantier test' })
    const falsuri = [
      `${PIN} Locație (${PM}12 m): https://maps.exemplu.test/maps?q=44.946512,26.012345`,
      `${PIN} Locație (${PM}12 m): https://www.google.com/maps?q=44.946512,26.012345 vino repede`,
      `${PIN} Locație (${PM}12 m): https://www.google.com/maps?q=95.000000,26.012345`,
    ]
    for (const content of falsuri) s.adaugaMesaj({ chat_id: A, content })
    s.adaugaMesaj({ chat_id: A, content: `${PIN} Locație (${PM}3 m): https://www.google.com/maps?q=45.000000,25.000000` })
    const { u } = await scena(s, `/c/${A}`)
    await u.pana(() => u.d.querySelectorAll('[data-mesaj]').length === 4)
    expect([...u.d.querySelectorAll('[data-mesaj] [data-text]')].map(x => x.textContent)).toEqual(falsuri)
    expect(u.d.querySelectorAll('[data-test="card-locatie"]')).toHaveLength(1)
  })
})
