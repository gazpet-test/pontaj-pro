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
import { CHEIE_AMANARE, CHEIE_INSTALATA } from './chatInstalare.jsx'
import { browserFals, serverPushFals, CHEIE_A } from './pushFals.testutil.js'
import { porneste, cheieMarcaj } from './chatPush.js'

const UA_EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'
const UA_WEBVIEW = 'Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36'
const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'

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

/** pregătește fereastra jsdom (userAgent, display-mode) ÎNAINTEA randării paginii: componenta-părinte se randează prima */
function Fereastra({ ua, moduri = [], children }) {
  if (ua) Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true })
  window.matchMedia = q => ({ matches: moduri.some(m => q === `(display-mode: ${m})`), media: q, addEventListener() {}, removeEventListener() {} })
  return children
}

async function scena(s, { cale = '/', logat = true, latime = 1280, stocareData = null, ua = null, moduri = [], push = null } = {}) {
  s.profiles.push({ id: U1, name: 'TEST UNU' }, { id: U2, name: 'TEST DOI' }, { id: U3, name: 'TEST TREI' })
  const client = clientCuAuth(s, U1, { logat })
  if (push) push.sp.decoreaza(client, U1)                 // partea livrării A (edge chat-push, chat_push_*) + browserul cu Web Push
  stocare = stocareData || stocareMemorie()
  Object.defineProperty(globalThis, 'localStorage', { value: stocare, configurable: true, writable: true })
  const u = await monteaza(<Fereastra ua={ua} moduri={moduri}><MemoryRouter initialEntries={[cale]}><ChatWebApp client={client} mediuPush={push?.b.m} /></MemoryRouter></Fereastra>)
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

  // ─── instalarea (banda din listă, pașii, „mai târziu”, după instalare) ───
  const banda = u => u.d.querySelector('[data-test="banda-instalare"]')
  const dialogInstalare = u => u.d.querySelector('[role="dialog"][aria-label="Instalează Chat Web Gazpet"]')

  it('marca: „Chat Web Gazpet” în antet și pe pagina goală (nu „GAZPET Chat”)', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Unu' })
    const { u, coloana } = await scena(s)
    await u.pana(() => !!u.d.querySelector('[data-test="bun-venit"]'))
    const marci = [...u.d.querySelectorAll('[data-test="marca-nume"]')]
    expect(marci).toHaveLength(2)
    for (const m of marci) expect(m.textContent).toBe('Chat Web Gazpet')
    expect(coloana('lista').contains(marci[0])).toBe(true)
    expect(u.text()).not.toContain('GAZPET Chat')
  })

  it('calculator: banda sub căutare, lista rămâne; fără fereastra browserului → pașii Edge primii (iconița pe desktop) + nota ERP; Escape închide', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Grup banda' })
    const { u, coloana } = await scena(s, { ua: UA_EDGE })
    await u.pana(() => !!u.d.querySelector(`[data-chat-id="${A}"]`))
    const b = banda(u)
    expect(b).not.toBeNull()
    expect(b.textContent).toContain('Instalează Chat Web Gazpet')
    expect(b.textContent).toContain('Iconiță pe calculator și pe telefon')
    expect(coloana('lista').contains(b)).toBe(true)
    // ordinea în pagină: căutarea, apoi banda, apoi conversațiile
    const cautare = u.d.querySelector('input[aria-label="Caută o conversație"]')
    const conv = u.d.querySelector(`[data-chat-id="${A}"]`)
    expect(cautare.compareDocumentPosition(b) & u.j.window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(b.compareDocumentPosition(conv) & u.j.window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await u.apasa([...b.querySelectorAll('button')].find(x => x.textContent === 'Instalează'))
    const d = dialogInstalare(u)
    expect(d).not.toBeNull()
    const blocuri = [...d.querySelectorAll('[data-platforma]')]
    expect(blocuri[0].getAttribute('data-platforma')).toBe('edge')
    expect(blocuri[0].textContent).toContain('browserul tău')
    expect(blocuri[0].textContent).toContain('bifează „Creează comandă rapidă pe desktop”')
    expect(d.querySelector('[data-test="nota-erp"]').textContent).toContain('Ai deja ERP-ul instalat')
    expect(d.querySelector('[data-test="deschide-in-browser"]')).toBeNull()
    await u.act(async () => { u.j.window.dispatchEvent(new u.j.window.KeyboardEvent('keydown', { key: 'Escape' })) })
    await u.asteapta()
    expect(dialogInstalare(u)).toBeNull()
    expect(banda(u)).not.toBeNull()
  })

  it('cu fereastra browserului (beforeinstallprompt): „Instalează” o deschide, fără pași; appinstalled → „Gata, iconița e pe ecran”, banda dispare și nu revine', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const { u } = await scena(s, { ua: UA_EDGE })
    await u.pana(() => !!banda(u))
    const cereri = []
    const ev = new u.j.window.Event('beforeinstallprompt', { cancelable: true })
    ev.prompt = async () => { cereri.push('prompt') }
    ev.userChoice = Promise.resolve({ outcome: 'dismissed' })
    await u.act(async () => { u.j.window.dispatchEvent(ev) })
    await u.asteapta()
    expect(ev.defaultPrevented).toBe(true)
    await u.apasa([...banda(u).querySelectorAll('button')].find(x => x.textContent === 'Instalează'))
    expect(cereri).toEqual(['prompt'])
    expect(dialogInstalare(u)).toBeNull()                      // fereastra browserului, nu pașii noștri
    expect(banda(u)).not.toBeNull()                            // refuzată în fereastra browserului: banda rămâne
    // a doua apăsare: evenimentul s-a consumat → pașii
    await u.apasa([...banda(u).querySelectorAll('button')].find(x => x.textContent === 'Instalează'))
    expect(cereri).toEqual(['prompt'])
    expect(dialogInstalare(u)).not.toBeNull()
    // instalată (din meniu sau fereastra browserului): mesajul scurt, pașii și banda dispar, iconița din antet la fel
    await u.act(async () => { u.j.window.dispatchEvent(new u.j.window.Event('appinstalled')) })
    await u.asteapta()
    expect(u.d.querySelector('[data-test="instalare-gata"]')?.textContent).toContain('Gata, iconița e pe ecran')
    expect(dialogInstalare(u)).toBeNull()
    expect(banda(u)).toBeNull()
    expect(u.d.querySelector('[aria-label="Instalează pe calculator / telefon"]')).toBeNull()
    expect(stocare.getItem(CHEIE_INSTALATA)).toBe('1')
    // reîncărcată în browser pe același dispozitiv: banda nu mai apare (iconița din antet rămâne, pentru alt browser)
    curataTot()
    const { u: u2 } = await scena(serverFals(), { ua: UA_EDGE, stocareData: stocare })
    await u2.pana(() => !!u2.d.querySelector('[data-test="bun-venit"]'))
    expect(banda(u2)).toBeNull()
    expect(u2.d.querySelector('[aria-label="Instalează pe calculator / telefon"]')).not.toBeNull()
    // browserul o propune din nou (dezinstalată): banda revine
    const ev2 = new u2.j.window.Event('beforeinstallprompt', { cancelable: true })
    ev2.prompt = async () => {}; ev2.userChoice = Promise.resolve({ outcome: 'dismissed' })
    await u2.act(async () => { u2.j.window.dispatchEvent(ev2) })
    await u2.asteapta()
    expect(banda(u2)).not.toBeNull()
    expect(stocare.getItem(CHEIE_INSTALATA)).toBeNull()
  })

  it('acceptată în fereastra browserului → „Gata” și banda dispare (fără să mai aștepte appinstalled)', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const { u } = await scena(s, { ua: UA_EDGE })
    await u.pana(() => !!banda(u))
    const ev = new u.j.window.Event('beforeinstallprompt', { cancelable: true })
    ev.prompt = async () => {}; ev.userChoice = Promise.resolve({ outcome: 'accepted' })
    await u.act(async () => { u.j.window.dispatchEvent(ev) })
    await u.asteapta()
    await u.apasa([...banda(u).querySelectorAll('button')].find(x => x.textContent === 'Instalează'))
    await u.pana(() => !banda(u))
    expect(u.d.querySelector('[data-test="instalare-gata"]')).not.toBeNull()
    expect(dialogInstalare(u)).toBeNull()
  })

  it('X („mai târziu”): banda dispare 14 zile pe dispozitiv, iconița din antet rămâne și deschide pașii; după 14 zile revine', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const { u } = await scena(s, { ua: UA_EDGE })
    await u.pana(() => !!banda(u))
    const inainte = Date.now()
    await u.apasa(banda(u).querySelector('[aria-label="Mai târziu"]'))
    expect(banda(u)).toBeNull()
    const t = Number(stocare.getItem(CHEIE_AMANARE))
    expect(t).toBeGreaterThanOrEqual(inainte)
    expect(t).toBeLessThanOrEqual(Date.now())
    const icon = u.d.querySelector('[aria-label="Instalează pe calculator / telefon"]')
    expect(icon).not.toBeNull()
    await u.apasa(icon)
    expect(dialogInstalare(u)).not.toBeNull()
    // reîncărcată: tot ascunsă
    curataTot()
    const { u: u2 } = await scena(serverFals(), { ua: UA_EDGE, stocareData: stocare })
    await u2.pana(() => !!u2.d.querySelector('[data-test="bun-venit"]'))
    expect(banda(u2)).toBeNull()
    // X apăsat acum 15 zile: revine
    stocare.setItem(CHEIE_AMANARE, String(Date.now() - 15 * 86400000))
    curataTot()
    const { u: u3 } = await scena(serverFals(), { ua: UA_EDGE, stocareData: stocare })
    await u3.pana(() => !!banda(u3))
  })

  it('amânarea expiră cu pagina DESCHISĂ (fără remontare): la termen (temporizator) și la revenirea în fereastră după somn (ceasul sărit)', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    // (1) X apăsat acum 14 zile minus 300 ms: banda ascunsă la deschidere, revine singură la termen
    const st0 = stocareMemorie()
    st0.setItem(CHEIE_AMANARE, String(Date.now() - 14 * 86400000 + 300))
    const { u } = await scena(s, { ua: UA_EDGE, stocareData: st0 })
    await u.pana(() => !!u.d.querySelector('[data-test="bun-venit"]'))
    expect(banda(u)).toBeNull()
    await u.pana(() => !!banda(u), 3000)
    // (2) X acum; ceasul sare 15 zile (calculatorul a dormit, temporizatorul n-a apucat): revenirea în fereastră o reverifică
    await u.apasa(banda(u).querySelector('[aria-label="Mai târziu"]'))
    expect(banda(u)).toBeNull()
    const real = Date.now.bind(Date)
    const ceas = vi.spyOn(Date, 'now').mockImplementation(() => real() + 15 * 86400000)
    try {
      await u.act(async () => { u.j.window.dispatchEvent(new u.j.window.Event('focus')) })
      await u.asteapta()
      expect(banda(u)).not.toBeNull()
    } finally { ceas.mockRestore() }
  })

  it('instalată, apoi browserul o propune din nou în ACEEAȘI pagină (dezinstalată): banda, iconița și butonul revin, mesajul vechi dispare', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const { u } = await scena(s, { ua: UA_EDGE })
    await u.pana(() => !!banda(u))
    await u.act(async () => { u.j.window.dispatchEvent(new u.j.window.Event('appinstalled')) })
    await u.asteapta()
    expect(banda(u)).toBeNull()
    expect(u.d.querySelector('[data-test="instalare-gata"]')).not.toBeNull()
    const cereri = []
    const ev = new u.j.window.Event('beforeinstallprompt', { cancelable: true })
    ev.prompt = async () => { cereri.push('prompt') }; ev.userChoice = Promise.resolve({ outcome: 'dismissed' })
    await u.act(async () => { u.j.window.dispatchEvent(ev) })
    await u.asteapta()
    expect(banda(u)).not.toBeNull()
    expect(u.d.querySelector('[aria-label="Instalează pe calculator / telefon"]')).not.toBeNull()
    expect(u.d.querySelector('[data-test="instalare-gata"]')).toBeNull()
    expect(stocare.getItem(CHEIE_INSTALATA)).toBeNull()
    await u.apasa([...banda(u).querySelectorAll('button')].find(x => x.textContent === 'Instalează'))
    expect(cereri).toEqual(['prompt'])
  })

  it('răspunsul întârziat al unei propuneri VECHI („accepted” sosit după o propunere nouă) nu ascunde banda și nu arată „Gata”', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const { u } = await scena(s, { ua: UA_EDGE })
    await u.pana(() => !!banda(u))
    let raspunde
    const ev = new u.j.window.Event('beforeinstallprompt', { cancelable: true })
    ev.prompt = async () => {}; ev.userChoice = new Promise(r => { raspunde = r })
    await u.act(async () => { u.j.window.dispatchEvent(ev) })
    await u.asteapta()
    await u.apasa([...banda(u).querySelectorAll('button')].find(x => x.textContent === 'Instalează'))
    const ev2 = new u.j.window.Event('beforeinstallprompt', { cancelable: true })
    ev2.prompt = async () => {}; ev2.userChoice = Promise.resolve({ outcome: 'dismissed' })
    await u.act(async () => { u.j.window.dispatchEvent(ev2) })
    await u.asteapta()
    await u.act(async () => { raspunde({ outcome: 'accepted' }) })
    await u.asteapta()
    expect(banda(u)).not.toBeNull()
    expect(u.d.querySelector('[data-test="instalare-gata"]')).toBeNull()
    expect(stocare.getItem(CHEIE_INSTALATA)).toBeNull()
  })

  it('Android cu Chrome obișnuit (poate fi o filă deschisă din WhatsApp): „Ai deschis linkul din WhatsApp…” are adresa de copiat', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const { u } = await scena(s, { latime: 360, ua: UA_ANDROID })
    await u.pana(() => !!banda(u))
    const copiate = []
    Object.defineProperty(u.j.window.navigator, 'clipboard', { value: { writeText: async t => { copiate.push(t) } }, configurable: true })
    await u.apasa([...banda(u).querySelectorAll('button')].find(x => x.textContent === 'Instalează'))
    const d = dialogInstalare(u)
    expect(d.querySelector('[data-test="deschide-in-browser"]')).toBeNull()        // Chrome obișnuit nu e tratat ca WebView
    const bloc = d.querySelector('[data-platforma]')
    expect(bloc.getAttribute('data-platforma')).toBe('android')
    const opt = bloc.querySelector('[data-test="din-alta-aplicatie"]')
    expect(opt.textContent).toContain('Ai deschis linkul din WhatsApp sau din mail?')
    expect(opt.textContent).toContain('„Deschide în Chrome”')
    expect(opt.querySelector('input[aria-label="Adresa chat-ului"]').value).toBe(`${u.j.window.location.origin}/chat/`)
    await u.apasa([...opt.querySelectorAll('button')].find(x => x.textContent === 'Copiază'))
    expect(copiate).toEqual([`${u.j.window.location.origin}/chat/`])
  })

  it('deschisă ca aplicație (display-mode standalone): nici banda, nici iconița din antet', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Grup app' })
    const { u } = await scena(s, { ua: UA_EDGE, moduri: ['standalone'] })
    await u.pana(() => !!u.d.querySelector(`[data-chat-id="${A}"]`))
    expect(banda(u)).toBeNull()
    expect(u.d.querySelector('[aria-label="Instalează pe calculator / telefon"]')).toBeNull()
    expect(u.text()).not.toContain('Instalează pe calculator')
  })

  it('telefon, ambele teme: banda sub căutare, lista vizibilă; din WhatsApp (WebView) → „Deschide în Chrome / Edge” cu adresa de copiat', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'Grup telefon' })
    const { u, coloana } = await scena(s, { latime: 360, ua: UA_WEBVIEW })
    await u.pana(() => !!u.d.querySelector(`[data-chat-id="${A}"]`))
    for (let i = 0; i < 2; i++) {
      expect(banda(u)).not.toBeNull()
      expect(coloana('lista').contains(u.d.querySelector(`[data-chat-id="${A}"]`))).toBe(true)
      const pagina = u.d.querySelector('[data-test="chat-web"]')
      const tema = pagina.getAttribute('data-tema')
      await u.apasa(u.d.querySelector(tema === 'inchisa' ? '[aria-label="Temă deschisă"]' : '[aria-label="Temă închisă"]'))
      expect(pagina.getAttribute('data-tema')).not.toBe(tema)
    }
    const copiate = []
    Object.defineProperty(u.j.window.navigator, 'clipboard', { value: { writeText: async t => { copiate.push(t) } }, configurable: true })
    await u.apasa([...banda(u).querySelectorAll('button')].find(x => x.textContent === 'Instalează'))
    const d = dialogInstalare(u)
    const bloc = d.querySelector('[data-test="deschide-in-browser"]')
    expect(bloc.textContent).toContain('Deschide în Chrome / Edge')
    const adresa = bloc.querySelector('input[aria-label="Adresa chat-ului"]')
    expect(adresa.value).toBe(`${u.j.window.location.origin}/chat/`)
    await u.apasa(u.buton('Copiază'))
    expect(copiate).toEqual([adresa.value])
    expect(bloc.textContent).toContain('Adresa e copiată.')
    // apoi pașii pentru Chrome pe Android (unde se deschide)
    expect(d.querySelector('[data-platforma]').getAttribute('data-platforma')).toBe('android')
    expect(d.querySelector('[data-test="nota-erp"]')).toBeNull()       // aici nu instalează nimic: întâi alt browser
    // copierea refuzată de browser: adresa rămâne selectată, cu explicația
    Object.defineProperty(u.j.window.navigator, 'clipboard', { value: { writeText: async () => { throw new Error('refuz') } }, configurable: true })
    await u.apasa(u.buton('Copiază'))
    expect(bloc.textContent).toContain('Adresa e selectată')
  })

  it('iPhone în Safari: pașii iPhone primii (Distribuie → ecranul principal), fără blocul „Deschide în”', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const { u } = await scena(s, { latime: 390, ua: UA_IPHONE })
    await u.pana(() => !!banda(u))
    await u.apasa([...banda(u).querySelectorAll('button')].find(x => x.textContent === 'Instalează'))
    const d = dialogInstalare(u)
    expect(d.querySelector('[data-platforma]').getAttribute('data-platforma')).toBe('iphone')
    expect(d.querySelector('[data-platforma]').textContent).toContain('„Adaugă pe ecranul principal”')
    expect(d.querySelector('[data-test="deschide-in-browser"]')).toBeNull()
  })

  // ─── notificările cu aplicația închisă (Web Push), cu browserul și serverul livrării A FALSE (pushFals.testutil.js) ───
  const clopotel = u => u.d.querySelector('button[aria-label="Notificări"], button[aria-label="Notificări pornite"]')
  const panou = u => u.d.querySelector('[data-test="panou-notificari"]')
  const stareP = u => panou(u)?.getAttribute('data-stare')

  it('înainte ca livrarea A să fie aplicată: pagina nu cere nimic serverului; clopoțelul spune „indisponibile deocamdată”, fără erori în consolă', async () => {
    const erori = []
    const ce = console.error, cw = console.warn
    console.error = (...a) => { erori.push(a.join(' ')); ce(...a) }
    console.warn = (...a) => { erori.push(a.join(' ')); cw(...a) }
    try {
      const s = serverFals(); s.adaugaChat({ name: 'Grup' })
      const b = browserFals({ ua: UA_EDGE, permisiune: 'granted' })
      const sp = serverPushFals({ aplicat: false })
      const { u } = await scena(s, { push: { b, sp }, ua: UA_EDGE })
      await u.pana(() => !!clopotel(u))
      await u.asteapta()
      expect(sp.jurnal).toEqual([])                                     // fără notificări pornite: nicio cerere la deschidere
      await u.apasa(clopotel(u))
      await u.pana(() => stareP(u) === 'indisponibil')
      expect(panou(u).textContent).toContain('Indisponibile deocamdată')
      expect(b.cereriPermisiune).toBe(0)                                // permisiunea doar la „Pornește”
      expect(panou(u).querySelector('[data-test="porneste-notificari"]')).toBeNull()
      expect(erori).toEqual([])
    } finally { console.error = ce; console.warn = cw }
  })

  it('Android: pornire din clopoțel (permisiunea la apăsare), probă, „arată textul”, indiciul pentru baterie; ieșirea dezleagă ÎNAINTE de signOut', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const b = browserFals({ ua: UA_ANDROID })
    const sp = serverPushFals()
    const { u, client } = await scena(s, { push: { b, sp }, ua: UA_ANDROID, latime: 390 })
    const iesire = client.auth.signOut
    client.auth.signOut = async () => { sp.jurnal.push({ tip: 'signOut' }); return iesire() }
    await u.pana(() => !!clopotel(u))
    expect(clopotel(u).textContent).toBe('🔕')
    await u.apasa(clopotel(u))
    await u.pana(() => stareP(u) === 'oprit' && !!panou(u).querySelector('[data-test="porneste-notificari"]'))
    expect(b.cereriPermisiune).toBe(0)
    await u.apasa(panou(u).querySelector('[data-test="porneste-notificari"]'))
    await u.pana(() => stareP(u) === 'pornit')
    expect(b.cereriPermisiune).toBe(1)
    expect(sp.abonamente).toMatchObject([{ user_id: U1, endpoint: b.curent.endpoint }])
    expect(panou(u).querySelector('[data-test="indiciu-android"]').textContent).toContain('economisirea bateriei')
    await u.pana(() => !panou(u).querySelector('[data-test="arata-text"]').disabled)
    expect(panou(u).querySelector('[data-test="arata-text"]').checked).toBe(false)
    await u.apasa(panou(u).querySelector('[data-test="arata-text"]'))
    await u.pana(() => sp.setari.get(U1) === true)
    await u.apasa(panou(u).querySelector('[data-test="proba-notificari"]'))
    await u.pana(() => (panou(u).querySelector('[data-test="mesaj-notificari"]')?.textContent || '').includes('a plecat'))
    await u.apasa(panou(u).querySelector('[aria-label="Închide"]'))
    expect(panou(u)).toBeNull()
    expect(clopotel(u).textContent).toBe('🔔')
    // ieșirea: rândul de abonament șters și abonamentul anulat ÎNAINTE de signOut
    const ab = b.curent
    u.j.window.confirm = () => true
    await u.apasa(u.d.querySelector('[aria-label="Ieși din cont"]'))
    await u.pana(() => client.iesiri())
    const pasi = sp.jurnal.map(x => (x.tip === 'tabel' ? `${x.op}:${x.tabel}` : x.tip === 'signOut' ? 'signOut' : null)).filter(Boolean)
    expect(pasi.indexOf('delete:chat_push_abonamente')).toBeGreaterThan(-1)
    expect(pasi.indexOf('delete:chat_push_abonamente')).toBeLessThan(pasi.indexOf('signOut'))
    expect(ab.anulat).toBe(true)
    expect(sp.abonamente).toEqual([])
  })

  it('ieșirea fără internet: abonamentul se anulează local oricum, iar ieșirea se face', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const b = browserFals({ ua: UA_EDGE })
    const sp = serverPushFals()
    const { u, client } = await scena(s, { push: { b, sp }, ua: UA_EDGE })
    await u.pana(() => !!clopotel(u))
    await u.apasa(clopotel(u))
    await u.pana(() => !!panou(u)?.querySelector('[data-test="porneste-notificari"]'))
    await u.apasa(panou(u).querySelector('[data-test="porneste-notificari"]'))
    await u.pana(() => stareP(u) === 'pornit')
    await u.apasa(panou(u).querySelector('[aria-label="Închide"]'))
    const ab = b.curent
    sp.offline = true
    u.j.window.confirm = () => true
    await u.apasa(u.d.querySelector('[aria-label="Ieși din cont"]'))
    await u.pana(() => client.iesiri(), 6000)
    expect(ab.anulat).toBe(true)
  })

  it('iPhone în Safari (neinstalat): clopoțelul spune că merge doar din iconița de pe ecran și arată pașii; nicio permisiune cerută', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const b = browserFals({ ua: UA_IPHONE })
    const sp = serverPushFals()
    const { u } = await scena(s, { push: { b, sp }, ua: UA_IPHONE, latime: 390 })
    await u.pana(() => !!clopotel(u))
    await u.apasa(clopotel(u))
    await u.pana(() => stareP(u) === 'iphone_neinstalat')
    expect(panou(u).textContent).toContain('Adaugă pe ecranul principal')
    expect(panou(u).textContent).toContain('iOS 16.4')
    await u.apasa(panou(u).querySelector('[data-test="pasi-iphone"]'))
    expect(panou(u)).toBeNull()
    expect(dialogInstalare(u)).not.toBeNull()
    expect(b.cereriPermisiune).toBe(0)
    expect(sp.jurnal).toEqual([])
  })

  it('notificările paginii: apar cât push-ul nu e ales; cu push pornit le face doar sw-ul; după „Oprește” nu mai apar deloc (r1 Jakarinos)', async () => {
    const s = serverFals()
    const A = s.adaugaChat({ name: 'Alfa' })
    const B = s.adaugaChat({ name: 'Beta' })
    const b = browserFals({ ua: UA_EDGE, permisiune: 'granted' })
    const sp = serverPushFals()
    const { u } = await scena(s, { cale: `/c/${A}`, push: { b, sp }, ua: UA_EDGE })
    await u.pana(() => !!clopotel(u))
    u.d.hasFocus = () => false                                           // fereastra în fundal
    const vine = async text => { await u.act(async () => { s.emite('INSERT', s.adaugaMesaj({ chat_id: B, sender_id: U2, content: text })) }); await u.asteapta() }
    await vine('unu')
    await u.pana(() => (b.notificariPagina || []).length === 1)
    expect(b.notificariPagina[0].tag).toBe(`chat-${B}`)                 // aceeași etichetă ca notificarea din sw.js
    await u.apasa(clopotel(u))
    await u.pana(() => !!panou(u)?.querySelector('[data-test="porneste-notificari"]'))
    await u.apasa(panou(u).querySelector('[data-test="porneste-notificari"]'))
    await u.pana(() => stareP(u) === 'pornit')
    await vine('doi')
    expect(b.notificariPagina).toHaveLength(1)                           // pornite: doar service worker-ul
    await u.apasa(panou(u).querySelector('[data-test="opreste-notificari"]'))
    await u.pana(() => stareP(u) === 'oprit')
    await u.apasa(panou(u).querySelector('[aria-label="Închide"]'))
    await vine('trei')
    expect(b.notificariPagina).toHaveLength(1)                           // oprite explicit: nici pagina
  })

  it('pornite în ALTĂ filă: fila aceasta nu mai face notificări de pagină și își recitește starea (clopoțelul devine 🔔) (r2 Jakarinos)', async () => {
    const s = serverFals()
    const A = s.adaugaChat({ name: 'Alfa' })
    const B = s.adaugaChat({ name: 'Beta' })
    const b = browserFals({ ua: UA_EDGE, permisiune: 'granted' })
    const sp = serverPushFals()
    const { u } = await scena(s, { cale: `/c/${A}`, push: { b, sp }, ua: UA_EDGE })
    await u.pana(() => !!clopotel(u))
    expect(clopotel(u).textContent).toBe('🔕')
    u.d.hasFocus = () => false
    // cealaltă filă pornește notificările (aceeași stocare, același abonament); evenimentul „storage” încă n-a ajuns
    await porneste(b.fila2(), { client: sp.decoreaza({}, U1), uid: U1, cheie: CHEIE_A })
    await u.act(async () => { s.emite('INSERT', s.adaugaMesaj({ chat_id: B, sender_id: U2, content: 'unu' })) }); await u.asteapta()
    expect(b.notificariPagina || []).toEqual([])                          // regula e citită la afișare, nu din starea veche a filei
    await u.act(async () => { b.m.win.emiteStorage(cheieMarcaj(U1)) })
    await u.pana(() => clopotel(u).textContent === '🔔')
  })

  it('înregistrare neconfirmată (fără internet), apoi probă tot fără internet: rămâne „neconfirmate” (r2 Jakarinos)', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const b = browserFals({ ua: UA_EDGE })
    const sp = serverPushFals()
    const { u } = await scena(s, { push: { b, sp }, ua: UA_EDGE })
    await u.pana(() => !!clopotel(u))
    await u.apasa(clopotel(u))
    await u.pana(() => !!panou(u)?.querySelector('[data-test="porneste-notificari"]'))
    sp.offline = true
    await u.apasa(panou(u).querySelector('[data-test="porneste-notificari"]'))
    await u.pana(() => stareP(u) === 'pornit')
    expect(panou(u).querySelector('[data-test="stare-notificari"]').textContent).toContain('neconfirmate')
    await u.apasa(panou(u).querySelector('[data-test="proba-notificari"]'))
    await u.pana(() => (panou(u).querySelector('[data-test="mesaj-notificari"]')?.textContent || '').includes('fără internet'))
    expect(panou(u).querySelector('[data-test="stare-notificari"]').textContent).toContain('neconfirmate')
    expect(clopotel(u).textContent).toBe('🔕')
  })

  it('proba rămasă în așteptare: „Oprește” se poate apăsa și oprește notificările (r3 Jakarinos)', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const b = browserFals({ ua: UA_EDGE })
    const sp = serverPushFals()
    const { u } = await scena(s, { push: { b, sp }, ua: UA_EDGE })
    await u.pana(() => !!clopotel(u))
    await u.apasa(clopotel(u))
    await u.pana(() => !!panou(u)?.querySelector('[data-test="porneste-notificari"]'))
    await u.apasa(panou(u).querySelector('[data-test="porneste-notificari"]'))
    await u.pana(() => stareP(u) === 'pornit')
    let elib
    sp.probaAgatata = new Promise(r => { elib = r })
    await u.apasa(panou(u).querySelector('[data-test="proba-notificari"]'))
    expect(panou(u).querySelector('[data-test="proba-notificari"]').disabled).toBe(true)
    const opr = panou(u).querySelector('[data-test="opreste-notificari"]')
    expect(opr.disabled).toBe(false)
    await u.apasa(opr)
    await u.pana(() => stareP(u) === 'oprit', 8000)
    expect(b.abonamente.filter(x => !x.anulat)).toEqual([])
    expect(sp.abonamente).toEqual([])
    elib()
    await u.asteapta()
    await new Promise(r => setTimeout(r, 50))
    expect(stareP(u)).toBe('oprit')                                   // proba eliberată târziu nu readuce „pornite”
    expect(b.abonamente.filter(x => !x.anulat)).toEqual([])
  }, 15000)

  it('probă întreruptă de o repornire din altă filă: pagina nu arată „oprite” din greșeală (r3 Jakarinos)', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const b = browserFals({ ua: UA_EDGE })
    const sp = serverPushFals()
    const { u } = await scena(s, { push: { b, sp }, ua: UA_EDGE })
    await u.pana(() => !!clopotel(u))
    await u.apasa(clopotel(u))
    await u.pana(() => !!panou(u)?.querySelector('[data-test="porneste-notificari"]'))
    await u.apasa(panou(u).querySelector('[data-test="porneste-notificari"]'))
    await u.pana(() => stareP(u) === 'pornit')
    let elib
    sp.probaAgatata = new Promise(r => { elib = r })
    await u.apasa(panou(u).querySelector('[data-test="proba-notificari"]'))
    await u.act(async () => { await porneste(b.fila2(), { client: sp.decoreaza({}, U1), uid: U1, cheie: CHEIE_A }) })
    sp.probaAgatata = null
    elib()
    await u.pana(() => panou(u).querySelector('[data-test="proba-notificari"]').disabled === false)
    expect(stareP(u)).toBe('pornit')
  })

  it('blocate din browser: starea + cum se deblochează (calculator)', async () => {
    const s = serverFals(); s.adaugaChat({ name: 'Grup' })
    const b = browserFals({ ua: UA_EDGE, permisiune: 'denied' })
    const { u } = await scena(s, { push: { b, sp: serverPushFals() }, ua: UA_EDGE })
    await u.pana(() => !!clopotel(u))
    await u.apasa(clopotel(u))
    await u.pana(() => stareP(u) === 'blocat')
    expect(panou(u).querySelector('[data-test="deblocare"]').textContent).toContain('lacătul')
  })

  it('legătura din ERP (?notificari=1) deschide fereastra notificărilor; clic pe notificare (mesajul service worker-ului) deschide conversația', async () => {
    const s = serverFals()
    const A = s.adaugaChat({ name: 'Șantier test' })
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'salut' })
    const b = browserFals({ ua: UA_EDGE })
    const sp = serverPushFals()
    const { u, bule } = await scena(s, { cale: '/?notificari=1', push: { b, sp }, ua: UA_EDGE })
    await u.pana(() => stareP(u) === 'oprit')
    expect(b.cereriPermisiune).toBe(0)
    await u.apasa(panou(u).querySelector('[aria-label="Închide"]'))
    // sw.js întreabă dacă o conversație e pe ecran (nu e) și cere deschiderea ei
    expect(await b.mesajSw({ tip: 'gazpet-chat-vizibil', chatId: A })).toEqual({ chatId: A, vizibil: false })
    let raspuns
    await u.act(async () => { raspuns = await b.mesajSw({ tip: 'gazpet-chat-deschide', chatId: A }) })
    expect(raspuns).toEqual({ chatId: A, deschis: true })
    await u.pana(() => bule().includes('salut'))
  })

  it('participanții: apăsarea pe antet arată lista (administratorul primul), pe telefon la fel; „Modifică membrii” doar la administrator; Escape și schimbarea conversației închid', async () => {
    const s = serverFals()
    const A = s.adaugaChat({ name: 'Al meu', members: [U1, U3, U2] })
    const B = s.adaugaChat({ name: 'Al altuia', members: [U2, U1] })
    const { u } = await scena(s, { cale: `/c/${B}`, latime: 390 })
    const fereastra = () => u.d.querySelector('[data-test="participanti"]')
    const nume = () => [...u.d.querySelectorAll('[data-participant]')].map(x => x.textContent)
    const antet = n => u.d.querySelector(`button[aria-label="Participanți: ${n}"]`)
    await u.pana(() => !!antet('Al altuia'))
    expect(fereastra()).toBeNull()
    await u.apasa(antet('Al altuia'))
    await u.pana(() => nume().length === 2)
    expect(nume()[0]).toContain('TEST DOI')
    expect(nume()[0]).toContain('Administrator')
    expect(nume()[1]).toContain('TEST UNU (tu)')
    expect(fereastra().textContent).toContain('2 participanți')
    expect(fereastra().textContent).not.toContain('Modifică membrii')
    await u.act(async () => { u.j.window.dispatchEvent(new u.j.window.KeyboardEvent('keydown', { key: 'Escape' })) }); await u.asteapta()
    expect(fereastra()).toBeNull()
    // înapoi la listă cu fereastra deschisă, apoi altă conversație: nu reapare singură
    await u.apasa(antet('Al altuia'))
    await u.pana(() => !!fereastra())
    await u.apasa(u.d.querySelector('button[aria-label="Înapoi la conversații"]'))
    expect(fereastra()).toBeNull()
    await u.apasa(u.d.querySelector(`[data-chat-id="${A}"]`))
    await u.pana(() => !!antet('Al meu'))
    expect(fereastra()).toBeNull()
    await u.apasa(antet('Al meu'))
    await u.pana(() => nume().length === 3)
    // tastatura: focusul intră în fereastră și se învârte între butoanele ei
    const tab = async shiftKey => { await u.act(async () => { u.d.activeElement.dispatchEvent(new u.j.window.KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true })) }) }
    expect(u.d.activeElement.getAttribute('aria-label')).toBe('Închide')
    await tab(true)
    expect(u.d.activeElement.textContent).toBe('Modifică membrii')
    await tab(false)
    expect(u.d.activeElement.getAttribute('aria-label')).toBe('Închide')
    await u.apasa(u.buton('Modifică membrii'))
    expect(fereastra()).toBeNull()
    expect(u.text()).toContain('+ Adaugă membru')
  })
})
