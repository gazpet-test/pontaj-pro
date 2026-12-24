// Pagina Chat Web Gazpet (ChatWebApp + ChatWebPagina) REALĂ în jsdom, cu serverul Supabase FALS (chatFals.testutil.js, date inventate):
// două coloane pe calculator / una pe telefon, conversație inexistentă, titlul filei cu necititele, Enter / Shift+Enter, separatorul
// „necitite”, numele colorat în grup, Ctrl+V poză → previzualizare → trimisă la <chat_id>/<uuid>.<ext>, tema păstrată, intrarea în
// cont, ieșirea cu mesaje netrimise (confirmare), legătura spre ERP. Fără jsdom suita PICĂ explicit (REDARI_JSDOM_DIR=<folder cu jsdom>).
import { afterEach, it, expect, vi } from 'vitest'
vi.mock('../lib/supabase.js', () => ({ supabase: {} }))
import './domTimpuriu.testutil.js'          // PRIMUL: react-router-dom încarcă react-dom, care trebuie să vadă un DOM
import { MemoryRouter } from 'react-router-dom'
import { stocareMemorie } from './chatMotor.js'
import ChatWebApp from './ChatWebApp.jsx'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'
import { serverFals, clientFals, U1, U2, U3 } from './chatFals.testutil.js'
import { citesteCoada } from './chatLogica.js'
import { CHEIE_TEMA } from './chatTema.jsx'

let stocare
afterEach(() => { curataTot() })

/** clientul fals al unui utilizator + autentificarea (sesiune, intrare, ieșire) */
function clientCuAuth(s, uid, { logat = true } = {}) {
  const c = clientFals(s, uid)
  let sesiune = logat ? { user: { id: uid } } : null
  const asc = new Set()
  const emite = ev => { for (const f of [...asc]) f(ev, sesiune) }
  c.auth = {
    getSession: async () => ({ data: { session: sesiune }, error: null }),
    onAuthStateChange: cb => { asc.add(cb); return { data: { subscription: { unsubscribe() { asc.delete(cb) } } } } },
    signInWithPassword: async ({ password }) => {
      if (password !== 'parola-test') return { data: null, error: { message: 'Invalid login credentials' } }
      sesiune = { user: { id: uid } }; emite('SIGNED_IN'); return { data: { session: sesiune }, error: null }
    },
    signOut: async () => { sesiune = null; emite('SIGNED_OUT'); return { error: null } },
  }
  c.iesiri = () => sesiune === null
  return c
}

async function scena(s, { cale = '/', logat = true, latime = 1280 } = {}) {
  s.profiles.push({ id: U1, name: 'TEST UNU' }, { id: U2, name: 'TEST DOI' }, { id: U3, name: 'TEST TREI' })
  const client = clientCuAuth(s, U1, { logat })
  stocare = stocareMemorie()
  Object.defineProperty(globalThis, 'localStorage', { value: stocare, configurable: true, writable: true })
  const u = await monteaza(<MemoryRouter initialEntries={[cale]}><ChatWebApp client={client} /></MemoryRouter>)
  if (latime !== 1024) {
    Object.defineProperty(u.j.window, 'innerWidth', { value: latime, configurable: true })
    await u.act(async () => { u.j.window.dispatchEvent(new u.j.window.Event('resize')) })
    await u.asteapta()
  }
  const caseta = () => u.d.querySelector('textarea[aria-label="Mesaj"]')
  const tasta = async (key, extra = {}) => { await u.act(async () => { caseta().dispatchEvent(new u.j.window.KeyboardEvent('keydown', { key, bubbles: true, ...extra })) }); await u.asteapta() }
  const bule = () => [...u.d.querySelectorAll('[data-mesaj] [data-text]')].map(x => x.textContent)
  const coloana = n => u.d.querySelector(`[data-test="coloana-${n}"]`)
  return { u, client, caseta, tasta, bule, coloana }
}

domObligatoriu('Chat Web Gazpet · pagina pe tot ecranul (jsdom + react-dom)', () => {
  it('calculator: lista + conversația alăturate; titlul filei cu necititele; Enter trimite, Shift+Enter nu; separator „necitite”; nume colorat în grup', async () => {
    const s = serverFals()
    const A = s.adaugaChat({ name: 'Șantier test', members: [U1, U2, U3] })
    const B = s.adaugaChat({ name: 'Birou test' })
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'primul' })
    s.adaugaMesaj({ chat_id: A, sender_id: U3, content: 'al doilea' })
    s.adaugaMesaj({ chat_id: B, sender_id: U2, content: 'în birou' })
    const { u, caseta, tasta, bule, coloana } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => bule().length === 2)
    expect(coloana('lista')).not.toBeNull()
    expect(coloana('conv')).not.toBeNull()
    expect(coloana('lista').getAttribute('style')).toContain('clamp(350px, 30vw, 400px)')
    expect(u.d.querySelector('[data-test="separator-necitite"]')?.textContent).toBe('2 mesaje necitite')
    expect([...u.d.querySelectorAll('[data-expeditor]')].map(x => x.textContent)).toEqual(['TEST DOI', 'TEST TREI'])
    // conversația deschisă se marchează citită; titlul arată doar ce a rămas necitit (B)
    await u.pana(() => u.d.title === '(1) Chat Web Gazpet')
    await u.scrie(caseta(), 'rândul unu')
    await tasta('Enter', { shiftKey: true })
    expect(s.chat_messages.some(x => x.content.startsWith('rândul unu'))).toBe(false)
    await tasta('Enter')
    await u.pana(() => s.chat_messages.some(x => x.content === 'rândul unu'))
    await u.pana(() => !u.d.querySelector('[data-mesaj="local"]'))
    expect(bule().at(-1)).toBe('rândul unu')
    expect(caseta().value).toBe('')
    // altă conversație din listă → ruta /c/<id> (lista rămâne)
    await u.apasa(u.d.querySelector(`[data-chat-id="${B}"]`))
    await u.pana(() => bule().includes('în birou'))
    expect(coloana('lista')).not.toBeNull()
    await u.pana(() => u.d.title === 'Chat Web Gazpet')
  })

  it('conversație inexistentă (sau fără acces) → mesaj clar, nimic deschis; „Înapoi” duce la pagina de început', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Alt grup', members: [U2, U3] }); s.adaugaChat({ name: 'Al meu' })
    const { u } = await scena(s, { cale: '/c/999' })
    await u.pana(() => !!u.d.querySelector('[data-test="conv-inexistenta"]'))
    expect(u.d.querySelector('textarea[aria-label="Mesaj"]')).toBeNull()
    await u.apasa(u.buton('Înapoi la conversații'))
    await u.pana(() => !!u.d.querySelector('[data-test="bun-venit"]'))
    const { u: u2 } = await scena(serverFals(), { cale: '/c/abc' })
    await u2.pana(() => !!u2.d.querySelector('[data-test="conv-inexistenta"]'))
  })

  it('telefon: o singură coloană — lista, apoi conversația cu ← înapoi', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Grup mobil' }); s.adaugaMesaj({ chat_id: A, content: 'pe telefon' })
    const { u, bule, coloana } = await scena(s, { latime: 400 })
    await u.pana(() => !!u.d.querySelector(`[data-chat-id="${A}"]`))
    expect(coloana('conv')).toBeNull()
    expect(coloana('lista').getAttribute('style')).toContain('width: 100%')
    await u.apasa(u.d.querySelector(`[data-chat-id="${A}"]`))
    await u.pana(() => bule().includes('pe telefon'))
    expect(coloana('lista')).toBeNull()
    await u.apasa(u.d.querySelector('[aria-label="Înapoi la conversații"]'))
    await u.pana(() => !!coloana('lista'))
    expect(coloana('conv')).toBeNull()
  })

  it('telefon, /c/<id> deschis direct cu lista în eroare: eroarea + Reîncearcă + Înapoi (nu „Se încarcă” fără ieșire)', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Grup direct' }); s.adaugaMesaj({ chat_id: A, content: 'după reîncercare' })
    s.offline = true
    const { u, bule } = await scena(s, { cale: `/c/${A}`, latime: 400 })
    await u.pana(() => !!u.d.querySelector('[data-test="lista-eroare"]'))
    expect(u.d.querySelector('[data-test="coloana-lista"]')).toBeNull()        // pe telefon lista e ascunsă: eroarea e aici
    expect(u.d.querySelector('[data-test="conv-inexistenta"]')).toBeNull()     // lista necitită nu dovedește că lipsește
    s.offline = false
    await u.apasa(u.buton('Reîncearcă'))
    await u.pana(() => bule().includes('după reîncercare'))
    // și ieșirea spre listă merge din aceeași stare
    s.offline = true
    const { u: u2 } = await scena(s, { cale: `/c/${A}`, latime: 400 })
    await u2.pana(() => !!u2.d.querySelector('[data-test="lista-eroare"]'))
    await u2.apasa(u2.buton('Înapoi la conversații'))
    await u2.pana(() => !!u2.d.querySelector('[data-test="coloana-lista"]'))
  })

  it('poza cu text prea lung: refuzul se vede ÎN previzualizare, nimic nu pleacă; textul scurtat trimite', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Poze lungi' })
    const { u, caseta } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => u.text().includes('Niciun mesaj încă'))
    const fisier = new u.j.window.File([new Uint8Array([137, 80, 78, 71])], 'captura.png', { type: 'image/png' })
    const ev = new u.j.window.Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'clipboardData', { value: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => fisier }] } })
    await u.act(async () => { caseta().dispatchEvent(ev) })
    await u.asteapta()
    const dialog = () => u.d.querySelector('[role="dialog"][aria-label="Trimite poza"]')
    await u.scrie(u.d.querySelector('input[aria-label="Text pentru poză"]'), 'x'.repeat(4001))
    await u.apasa(u.d.querySelector('button[aria-label="Trimite poza"]'))
    expect(dialog()).not.toBeNull()
    expect(dialog().querySelector('[role="alert"]')?.textContent).toMatch(/4000/)
    expect(s.fisiere.size).toBe(0)
    expect(s.chat_messages).toHaveLength(0)
    await u.scrie(u.d.querySelector('input[aria-label="Text pentru poză"]'), 'scurt')
    await u.apasa(u.d.querySelector('button[aria-label="Trimite poza"]'))
    await u.pana(() => s.chat_messages.some(x => x.content === 'scurt' && x.imagine_path))
    expect(dialog()).toBeNull()
    // alt refuz al motorului (fișier gol): tot în previzualizare
    const gol = new u.j.window.File([], 'gol.png', { type: 'image/png' })
    const ev2 = new u.j.window.Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(ev2, 'clipboardData', { value: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => gol }] } })
    await u.act(async () => { caseta().dispatchEvent(ev2) })
    await u.asteapta()
    await u.apasa(u.d.querySelector('button[aria-label="Trimite poza"]'))
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe('Fișierul e gol.')
  })

  it('Ctrl+V cu o poză → previzualizare cu text → trimisă în bucket la <chat_id>/<uuid>.<ext>, cu textul ei', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Poze' })
    const { u, caseta } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => u.text().includes('Niciun mesaj încă'))
    const fisier = new u.j.window.File([new Uint8Array([137, 80, 78, 71])], 'captura.png', { type: 'image/png' })
    const ev = new u.j.window.Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'clipboardData', { value: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => fisier }] } })
    await u.act(async () => { caseta().dispatchEvent(ev) })
    await u.asteapta()
    expect(u.d.querySelector('[role="dialog"][aria-label="Trimite poza"]')).not.toBeNull()
    expect(s.fisiere.size).toBe(0)                                      // nimic trimis până nu confirmă omul
    await u.scrie(u.d.querySelector('input[aria-label="Text pentru poză"]'), 'stadiul de azi')
    await u.apasa(u.d.querySelector('button[aria-label="Trimite poza"]'))
    await u.pana(() => s.chat_messages.some(x => x.imagine_path))
    const m = s.chat_messages.find(x => x.imagine_path)
    expect(m.imagine_path).toMatch(new RegExp(`^${A}/[0-9a-f-]{36}\\.png$`))
    expect(m.content).toBe('stadiul de azi')
    expect([...s.fisiere.keys()]).toEqual([m.imagine_path])
    expect(u.d.querySelector('[role="dialog"][aria-label="Trimite poza"]')).toBeNull()
  })

  it('tema: comutată din antet, aplicată paginii și controalelor native, păstrată pe dispozitiv', async () => {
    const s = serverFals(); s.adaugaChat()
    const { u } = await scena(s)
    const pagina = () => u.d.querySelector('[data-test="chat-web"]')
    const prima = pagina().getAttribute('data-tema')
    const buton = u.d.querySelector(prima === 'inchisa' ? '[aria-label="Temă deschisă"]' : '[aria-label="Temă închisă"]')
    await u.apasa(buton)
    const aDoua = pagina().getAttribute('data-tema')
    expect(aDoua).not.toBe(prima)
    expect(stocare.getItem(CHEIE_TEMA)).toBe(aDoua)
    expect(u.d.documentElement.style.colorScheme).toBe(aDoua === 'inchisa' ? 'dark' : 'light')
  })

  it('intrare în cont pe pagină (parolă greșită = mesaj), apoi lista; ieșirea cu mesaje netrimise cere confirmare; legătura spre ERP', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'După intrare' })
    const { u, client, caseta, tasta } = await scena(s, { logat: false, cale: `/c/${A}` })
    expect(u.d.querySelector('input[type="password"]')).not.toBeNull()
    await u.scrie(u.d.querySelector('input[type="email"]'), 'unu@exemplu.test')
    await u.scrie(u.d.querySelector('input[type="password"]'), 'gresita')
    await u.apasa(u.buton('Intră în chat'))
    await u.pana(() => u.text().includes('Email sau parolă incorectă'))
    await u.scrie(u.d.querySelector('input[type="password"]'), 'parola-test')
    await u.apasa(u.buton('Intră în chat'))
    await u.pana(() => !!caseta())
    expect(u.d.querySelector('a[title="Deschide ERP-ul Gazpet"]').getAttribute('href')).toBe('/')
    // un mesaj rămas în coadă (fără internet) → ieșirea întreabă; „nu” = rămâne în cont, coada intactă
    s.offline = true
    await u.scrie(caseta(), 'încă netrimis')
    await tasta('Enter')
    await u.pana(() => citesteCoada(stocare, U1).length === 1)
    const intrebari = []
    u.j.window.confirm = t => { intrebari.push(t); return false }
    await u.apasa(u.d.querySelector('[aria-label="Ieși din cont"]'))
    expect(intrebari[0]).toContain('1 mesaj netrimis')
    expect(client.iesiri()).toBe(false)
    expect(citesteCoada(stocare, U1)).toHaveLength(1)
    // „da” = iese; coada contului se golește; apare din nou intrarea
    u.j.window.confirm = () => true
    await u.apasa(u.d.querySelector('[aria-label="Ieși din cont"]'))
    await u.pana(() => client.iesiri())
    await u.pana(() => !!u.d.querySelector('input[type="password"]'))
    expect(citesteCoada(stocare, U1)).toEqual([])
  })
})
