// Răspunsul la un mesaj în pagina Chat Web REALĂ (jsdom + react-dom), cu serverul Supabase FALS (chatFals.testutil.js, nume inventate):
// „Răspunde” (tastatură / mouse / atingere), bara de citat (autor, „Tu”, Esc, Renunță, golită la trimitere și la schimbarea conversației),
// glisarea pe telefon (prag, margine, verticală, două degete, pointercancel), citatul din bulă (live, șters, HTML rămâne text) și saltul la
// original cu evidențiere. Fără jsdom suita PICĂ explicit (REDARI_JSDOM_DIR).
import { afterEach, it, expect, vi } from 'vitest'
vi.mock('../lib/supabase.js', () => ({ supabase: {} }))
import './domTimpuriu.testutil.js'          // PRIMUL: react-router-dom încarcă react-dom, care trebuie să vadă un DOM
import { MemoryRouter } from 'react-router-dom'
import { stocareMemorie } from './chatMotor.js'
import ChatWebApp from './ChatWebApp.jsx'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'
import { serverFals, clientFals, U1, U2 } from './chatFals.testutil.js'

afterEach(() => { curataTot() })

async function scena(s, { cale = '/' } = {}) {
  s.profiles.push({ id: U1, name: 'POPESCU ANA' }, { id: U2, name: 'IONESCU DAN' })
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
  const W = u.j.window
  const caseta = () => u.d.querySelector('textarea[aria-label="Mesaj"]')
  const tasta = async (key, el = caseta()) => { await u.act(async () => { el.dispatchEvent(new W.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) }); await u.asteapta() }
  const rand = id => u.d.querySelector(`[data-mesaj-id="${id}"] [data-rand-mesaj]`)
  const bula = id => rand(id)?.firstElementChild                    // elementul care se mișcă la glisare
  const buton = id => rand(id)?.querySelector('[data-test="buton-raspunde"]')
  const bara = () => u.d.querySelector('[data-test="bara-citat"]')
  // evenimente de indicator (PointerEvent dacă jsdom îl are; altfel MouseEvent cu pointerId / pointerType)
  const ptr = async (el, type, { x, y, id = 1, tip = 'touch' }) => {
    const C = W.PointerEvent || W.MouseEvent
    const ev = new C(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: id, pointerType: tip })
    if (ev.pointerId !== id) Object.defineProperty(ev, 'pointerId', { value: id })
    if (ev.pointerType !== tip) Object.defineProperty(ev, 'pointerType', { value: tip })
    await u.act(async () => { el.dispatchEvent(ev) })
  }
  const gliseaza = async (id, pasi, { sfarsit = 'pointerup', degete = 1 } = {}) => {
    const t = rand(id).querySelector('[data-text]') || rand(id)
    const [x0, y0] = pasi[0]
    await ptr(t, 'pointerdown', { x: x0, y: y0 })
    if (degete > 1) await ptr(t, 'pointerdown', { x: x0 + 40, y: y0 + 5, id: 2 })
    for (const [x, y] of pasi.slice(1)) await ptr(t, 'pointermove', { x, y })
    const ultim = pasi[pasi.length - 1]
    await ptr(t, sfarsit, { x: ultim[0], y: ultim[1] })
    if (degete > 1) await ptr(t, 'pointerup', { x: x0 + 40, y: y0 + 5, id: 2 })
    await u.asteapta()
  }
  return { u, W, caseta, tasta, rand, bula, buton, bara, ptr, gliseaza }
}
const doi = s => s.adaugaChat({ name: 'Șantier test', members: [U1, U2] })

domObligatoriu('Chat Web Gazpet · răspuns la un mesaj (jsdom + react-dom)', () => {
  it('„Răspunde” de la tastatură: bara (autor + rând), focus în casetă, Enter trimite cu reply_to_id; bara se golește; bula arată citatul', async () => {
    const s = serverFals(); const A = doi(s)
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'unde e\nexcavatorul?' })
    const { u, caseta, tasta, buton, bara } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => !!buton(orig.id) && u.text().includes('IONESCU DAN'))
    // ascuns până la focus / mouse, dar accesibil de la tastatură
    expect(buton(orig.id).style.opacity).toBe('0')
    await u.act(async () => { buton(orig.id).focus() })
    expect(buton(orig.id).style.opacity).toBe('1')
    await u.apasa(buton(orig.id))
    expect(!!bara()).toBe(true)
    expect(bara().querySelector('[data-bara-autor]').textContent).toBe('IONESCU DAN')
    expect(bara().querySelector('[data-bara-text]').textContent).toBe('unde e excavatorul?')
    expect(u.d.activeElement).toBe(caseta())
    await u.scrie(caseta(), 'la depozit')
    await tasta('Enter')
    await u.pana(() => s.chat_messages.some(x => x.content === 'la depozit'))
    expect(s.chat_messages.find(x => x.content === 'la depozit').reply_to_id).toBe(orig.id)
    expect(bara()).toBeNull()
    const nou = s.chat_messages.find(x => x.content === 'la depozit')
    await u.pana(() => !!u.d.querySelector(`[data-mesaj-id="${nou.id}"] [data-test="citat"]`))
    const citat = u.d.querySelector(`[data-mesaj-id="${nou.id}"] [data-test="citat"]`)
    expect(citat.querySelector('[data-citat-autor]').textContent).toBe('IONESCU DAN')
    expect(citat.querySelector('[data-citat-text]').textContent).toBe('unde e excavatorul?')
  })

  it('la mesajul meu: „Tu”; Esc renunță; „×” renunță; un mesaj fără bară pleacă fără citat', async () => {
    const s = serverFals(); const A = doi(s)
    const al_meu = s.adaugaMesaj({ chat_id: A, sender_id: U1, content: 'am ajuns' })
    const { u, caseta, tasta, buton, bara } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => !!buton(al_meu.id))
    await u.apasa(buton(al_meu.id))
    expect(bara().querySelector('[data-bara-autor]').textContent).toBe('Tu')
    await tasta('Escape')
    expect(bara()).toBeNull()
    await u.apasa(buton(al_meu.id))
    await u.apasa(u.d.querySelector('[data-test="renunta-raspuns"]'))
    expect(bara()).toBeNull()
    await u.scrie(caseta(), 'simplu')
    await tasta('Enter')
    await u.pana(() => s.chat_messages.some(x => x.content === 'simplu'))
    expect(s.chat_messages.find(x => x.content === 'simplu').reply_to_id).toBeNull()
  })

  it('schimbarea conversației golește bara (nu se amestecă între conversații)', async () => {
    const s = serverFals(); const A = doi(s); const B = s.adaugaChat({ name: 'Birou test', members: [U1, U2] })
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'în A' })
    s.adaugaMesaj({ chat_id: B, sender_id: U2, content: 'în B' })
    const { u, caseta, tasta, buton, bara } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => !!buton(orig.id))
    await u.apasa(buton(orig.id))
    expect(!!bara()).toBe(true)
    await u.apasa(u.d.querySelector(`[data-chat-id="${B}"]`))
    await u.pana(() => u.text().includes('în B'))
    expect(bara()).toBeNull()
    await u.scrie(caseta(), 'mesaj în B')
    await tasta('Enter')
    await u.pana(() => s.chat_messages.some(x => x.content === 'mesaj în B'))
    expect(s.chat_messages.find(x => x.content === 'mesaj în B')).toMatchObject({ chat_id: B, reply_to_id: null })
    await u.apasa(u.d.querySelector(`[data-chat-id="${A}"]`))
    await u.pana(() => !!buton(orig.id))
    expect(bara()).toBeNull()
  })

  it('telefon: glisare peste prag = bara; sub prag = revine; de la margine, verticală, cu două degete, anulată = nimic', async () => {
    const s = serverFals(); const A = doi(s)
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'glisează aici' })
    const { u, bula, bara, gliseaza, ptr, rand } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => !!rand(orig.id))
    expect(rand(orig.id).style.touchAction).toBe('pan-y pinch-zoom')
    // sub prag (50 px): revine, fără bară
    await gliseaza(orig.id, [[100, 300], [115, 301], [150, 302]])
    expect(bara()).toBeNull()
    expect(bula(orig.id).style.transform).toBe('')
    // de la margine (primii 24 px)
    await gliseaza(orig.id, [[10, 300], [30, 300], [120, 300]])
    expect(bara()).toBeNull()
    // verticală (derulare)
    await gliseaza(orig.id, [[100, 300], [106, 330], [200, 330]])
    expect(bara()).toBeNull()
    // două degete
    await gliseaza(orig.id, [[100, 300], [130, 300], [200, 300]], { degete: 2 })
    expect(bara()).toBeNull()
    // anulată de browser (pointercancel) chiar peste prag
    await gliseaza(orig.id, [[100, 300], [130, 300], [200, 300]], { sfarsit: 'pointercancel' })
    expect(bara()).toBeNull()
    expect(bula(orig.id).style.transform).toBe('')
    // în timpul gestului bula urmează degetul (cel mult limita), apoi eliberarea peste prag = răspuns
    const t = rand(orig.id).querySelector('[data-text]')
    await ptr(t, 'pointerdown', { x: 100, y: 300 })
    await ptr(t, 'pointermove', { x: 130, y: 301 })
    expect(bula(orig.id).style.transform).toBe('translateX(30px)')
    await ptr(t, 'pointermove', { x: 600, y: 302 })
    expect(bula(orig.id).style.transform).toBe('translateX(96px)')
    await ptr(t, 'pointerup', { x: 600, y: 302 })
    await u.asteapta()
    expect(!!bara()).toBe(true)
    expect(bara().querySelector('[data-bara-text]').textContent).toBe('glisează aici')
    expect(bula(orig.id).style.transform).toBe('')
  })

  it('telefon: al doilea deget pus ÎN AFARA bulelor (caseta, fundalul) anulează glisarea în curs; pus înainte, o împiedică', async () => {
    const s = serverFals(); const A = doi(s)
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'două degete' })
    const { u, bula, bara, ptr, rand, caseta, gliseaza } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => !!rand(orig.id))
    const t = rand(orig.id).querySelector('[data-text]')
    const fundal = u.d.querySelector('[data-test="mesaje"]')
    // (a) glisarea pornită pe bulă; al doilea deget pe caseta de scris → bula revine, eliberarea peste prag nu mai răspunde
    await ptr(t, 'pointerdown', { x: 100, y: 300 })
    await ptr(t, 'pointermove', { x: 130, y: 301 })
    expect(bula(orig.id).style.transform).toBe('translateX(30px)')
    await ptr(caseta(), 'pointerdown', { x: 400, y: 700, id: 2 })
    expect(bula(orig.id).style.transform).toBe('')
    await ptr(caseta(), 'pointerup', { x: 400, y: 700, id: 2 })
    await ptr(t, 'pointermove', { x: 220, y: 302 })
    await ptr(t, 'pointerup', { x: 220, y: 302 })
    await u.asteapta()
    expect(bara()).toBeNull()
    expect(bula(orig.id).style.transform).toBe('')
    // (b) un deget ține fundalul, apoi altul glisează bula → nicio glisare
    await ptr(fundal, 'pointerdown', { x: 300, y: 100, id: 3 })
    await ptr(t, 'pointerdown', { x: 100, y: 300, id: 4 })
    await ptr(t, 'pointermove', { x: 130, y: 300, id: 4 })
    expect(bula(orig.id).style.transform).toBe('')
    await ptr(t, 'pointermove', { x: 220, y: 300, id: 4 })
    await ptr(t, 'pointerup', { x: 220, y: 300, id: 4 })
    await ptr(fundal, 'pointerup', { x: 300, y: 100, id: 3 })
    await u.asteapta()
    expect(bara()).toBeNull()
    // (c) degetele ridicate: glisarea cu un deget merge din nou (numărătoarea nu rămâne încărcată)
    await gliseaza(orig.id, [[100, 300], [130, 300], [220, 300]])
    expect(!!bara()).toBe(true)
  })

  it('telefon: un deget „pierdut” (fără pointerup: fereastra a pierdut focusul) nu blochează glisările următoare', async () => {
    const s = serverFals(); const A = doi(s)
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'deget pierdut' })
    const { u, W, bara, ptr, rand, gliseaza } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => !!rand(orig.id))
    await ptr(u.d.querySelector('[data-test="mesaje"]'), 'pointerdown', { x: 300, y: 100, id: 7 })
    await gliseaza(orig.id, [[100, 300], [130, 300], [220, 300]])
    expect(bara()).toBeNull()                                        // cât al doilea deget e pe ecran: nimic
    await u.act(async () => { W.dispatchEvent(new W.Event('blur')) })  // pointerup-ul lui nu mai vine (altă aplicație, notificare)
    await gliseaza(orig.id, [[100, 300], [130, 300], [220, 300]])
    expect(!!bara()).toBe(true)
  })

  it('telefon, calea fără gest: atingerea bulei arată „Răspunde”', async () => {
    const s = serverFals(); const A = doi(s)
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'atinge-mă' })
    const { u, W, buton, bara, ptr, rand } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => !!rand(orig.id))
    const t = rand(orig.id).querySelector('[data-text]')
    await ptr(t, 'pointerdown', { x: 100, y: 300 })
    await ptr(t, 'pointerup', { x: 100, y: 300 })
    await u.act(async () => { t.dispatchEvent(new W.MouseEvent('click', { bubbles: true })) })
    expect(buton(orig.id).style.opacity).toBe('1')
    await u.apasa(buton(orig.id))
    expect(!!bara()).toBe(true)
  })

  it('citatul duce la originalul neîncărcat (adus pe pagini) și îl evidențiază; original șters = „Mesaj șters” fără conținutul vechi; HTML rămâne text', async () => {
    const s = serverFals(); const A = doi(s)
    const vechi = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'vezi <b>planul</b> <img src=x onerror=alert(1)>' })
    const sters = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'conținut secret vechi' })
    sters.deleted = true
    for (let i = 0; i < 70; i++) s.adaugaMesaj({ chat_id: A, sender_id: U2, content: `mesaj ${i}` })
    const r1 = s.adaugaMesaj({ chat_id: A, sender_id: U1, content: 'răspund la vechi', reply_to_id: vechi.id })
    const r2 = s.adaugaMesaj({ chat_id: A, sender_id: U1, content: 'răspund la șters', reply_to_id: sters.id })
    const { u } = await scena(s, { cale: `/c/${A}` })
    const citat = id => u.d.querySelector(`[data-mesaj-id="${id}"] [data-test="citat"]`)
    await u.pana(() => citat(r1.id)?.getAttribute('data-citat-stare') === 'ok' && citat(r2.id)?.getAttribute('data-citat-stare') === 'sters')
    expect(citat(r1.id).querySelector('[data-citat-text]').textContent).toBe('vezi <b>planul</b> <img src=x onerror=alert(1)>')
    expect(citat(r1.id).querySelector('b, img')).toBeNull()
    expect(citat(r2.id).textContent).toBe('Mesaj șters')
    expect(u.text()).not.toContain('conținut secret vechi')
    expect(citat(r2.id).tagName).toBe('DIV')                                // nu se poate apăsa
    expect(!!u.d.querySelector(`[data-mesaj-id="${vechi.id}"]`)).toBe(false)
    await u.apasa(citat(r1.id))
    await u.pana(() => u.d.querySelector(`[data-mesaj-id="${vechi.id}"]`)?.getAttribute('data-evidentiat') === 'da')
  })

  it('originalul șters cât bara e deschisă: bara spune că mesajul pleacă fără citat, și chiar pleacă fără', async () => {
    const s = serverFals(); const A = doi(s)
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'pleacă' })
    const { u, caseta, tasta, buton, bara } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => !!buton(orig.id))
    await u.apasa(buton(orig.id))
    orig.deleted = true
    await u.act(async () => { s.emite('UPDATE', orig) })
    await u.pana(() => !!u.d.querySelector('[data-test="bara-fara-citat"]'))
    expect(bara().querySelector('[data-bara-text]').textContent).toBe('Mesaj șters')
    await u.scrie(caseta(), 'tot trimit')
    await tasta('Enter')
    await u.pana(() => s.chat_messages.some(x => x.content === 'tot trimit'))
    expect(s.chat_messages.find(x => x.content === 'tot trimit').reply_to_id).toBeNull()
    expect(bara()).toBeNull()
  })
})
