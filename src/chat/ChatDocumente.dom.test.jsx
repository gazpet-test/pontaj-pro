// Documentele de la agrafă pe ECRAN: panoul de chat din ERP (InternalChat.jsx) REAL în jsdom, cu serverul Supabase FALS (chatFals.testutil.js
// + chatDocumenteFals.testutil.js, date inventate): meniul agrafei (Poză / Document, Cameră doar pe telefon), opțiunea „indisponibil
// deocamdată” fără migrare, alegerea unui document → cardul cu progres → trimis (Deschide / Descarcă, link scurt cerut la apăsare),
// fișier prea mare = mesaj clar înainte de încărcare, tragerea unui fișier, anularea, „📎 nume” în lista de conversații.
// Fără jsdom suita PICĂ explicit (domObligatoriu; REDARI_JSDOM_DIR=<folder cu jsdom>).
import { afterEach, it, expect, vi } from 'vitest'
const ref = vi.hoisted(() => ({ client: null }))
vi.mock('../lib/supabase.js', () => ({ supabase: new Proxy({}, { get: (_, k) => (typeof ref.client[k] === 'function' ? ref.client[k].bind(ref.client) : ref.client[k]) }) }))
import InternalChat from '../InternalChat.jsx'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'
import { serverFals, U1, U2 } from './chatFals.testutil.js'
import { AGRAFA, cuDocumente, clientDoc, xhrFals, adaugaDocument, pdfFals } from './chatDocumenteFals.testutil.js'
import { stocareMemorie } from './chatMotor.js'

const vechiXhr = globalThis.XMLHttpRequest
afterEach(() => { curataTot(); ref.client = null; globalThis.XMLHttpRequest = vechiXhr })

// lățimea ferestrei pusă ÎNAINTEA randării panoului (care o citește la montare): 360 px = telefon
function Latime({ px, children }) { if (px) Object.defineProperty(window, 'innerWidth', { value: px, configurable: true }); return children }

async function scena(s, { uid = U1, px = null } = {}) {
  ref.client = clientDoc(s, uid)
  const fabrica = xhrFals(s, uid)
  globalThis.XMLHttpRequest = function XMLHttpRequestFals() { return fabrica() }
  Object.defineProperty(globalThis, 'localStorage', { value: stocareMemorie(), configurable: true, writable: true })
  s.profiles.push({ id: U1, name: 'TEST UNU', email: 'unu@exemplu.test' }, { id: U2, name: 'TEST DOI', email: 'doi@exemplu.test' })
  const u = await monteaza(<Latime px={px}><InternalChat profile={{ id: uid, name: 'TEST UNU' }} /></Latime>)
  const deschide = async () => { await u.act(async () => { u.j.window.dispatchEvent(new u.j.window.CustomEvent('gazpet:chat-toggle', { detail: { open: true } })) }); await u.asteapta() }
  const agrafa = () => u.d.querySelector('button[aria-label="Atașează"]')
  const optiuni = () => [...u.d.querySelectorAll('[role="menu"] [role="menuitem"]')].map(b => [b.textContent.trim(), b.disabled])
  const intrareDoc = () => u.d.querySelector('input[aria-label="Alege un document"]')
  const carduri = () => [...u.d.querySelectorAll('[data-test="document"]')]
  const numeCarduri = () => carduri().map(c => c.querySelector('[data-test="document-nume"]').textContent)
  return { u, deschide, agrafa, optiuni, intrareDoc, carduri, numeCarduri }
}

domObligatoriu('Chat · documente la agrafă (panoul din ERP, jsdom)', () => {
  it('meniul agrafei: Poză și Document pe calculator (fără Cameră); Escape îl închide; selectorul nu cere poze', async () => {
    const s = cuDocumente(serverFals()); s.adaugaChat()
    const { u, deschide, agrafa, optiuni, intrareDoc } = await scena(s)
    await deschide()
    await u.pana(() => !!agrafa())
    await u.apasa(agrafa())
    expect(agrafa().getAttribute('aria-expanded')).toBe('true')
    expect(optiuni()).toEqual([['🖼️Poză', false], ['📄Document', false]])
    await u.act(async () => { u.j.window.dispatchEvent(new u.j.window.KeyboardEvent('keydown', { key: 'Escape' })) })
    await u.asteapta()
    expect(u.d.querySelector('[role="menu"]')).toBeNull()
    const accept = intrareDoc().getAttribute('accept').split(',')
    expect(accept).toContain('.pdf')
    expect(accept).toContain('.xlsx')
    expect(accept).toContain('.dwg')
    expect(accept.some(a => a.startsWith('image/'))).toBe(false)
  })

  it('pe telefon (360 px): Poză, Cameră (aparatul foto din spate), Document', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { u, deschide, agrafa, optiuni } = await scena(s, { px: 360 })
    await deschide()
    await u.pana(() => !!u.d.querySelector(`[data-chat-id="${chat}"]`))
    await u.apasa(u.d.querySelector(`[data-chat-id="${chat}"]`))
    await u.pana(() => !!agrafa())
    await u.apasa(agrafa())
    expect(optiuni()).toEqual([['🖼️Poză', false], ['📷Cameră', false], ['📄Document', false]])
    const camera = u.d.querySelector('input[aria-label="Fă o poză"]')
    expect([camera.getAttribute('accept'), camera.getAttribute('capture')]).toEqual(['image/*', 'environment'])
  })

  it('fără migrarea documentelor: „Document: indisponibil deocamdată”, dezactivat; nicio eroare pe ecran', async () => {
    const s = cuDocumente(serverFals(), { aplicata: false }); s.adaugaChat()
    const { u, deschide, agrafa, optiuni } = await scena(s)
    await deschide()
    await u.pana(() => !!agrafa())
    await u.apasa(agrafa())
    await u.pana(() => optiuni().some(([t]) => t.includes('indisponibil')))
    expect(optiuni()).toEqual([['🖼️Poză', false], ['📄Document: indisponibil deocamdată', true]])
    expect(u.d.querySelectorAll('[role="alert"]')).toHaveLength(0)
  })

  it('un document ales: cardul apare imediat, apoi e trimis (o singură dată); Descarcă cere un link scurt cu numele original', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { u, deschide, intrareDoc, carduri, numeCarduri } = await scena(s)
    await deschide()
    await u.pana(() => !!intrareDoc())
    await u.alegeFisier(intrareDoc(), pdfFals('Ofertă finală – lot 2.pdf'))
    await u.pana(() => numeCarduri().includes('Ofertă finală – lot 2.pdf'))
    await u.pana(() => !!u.d.querySelector('button[aria-label="Descarcă Ofertă finală – lot 2.pdf"]'))
    expect(s.chat_messages.filter(m => m.content === AGRAFA + 'Ofertă finală – lot 2.pdf')).toHaveLength(1)
    expect(carduri()).toHaveLength(1)
    expect(carduri()[0].textContent).toContain('PDF · 73 B')
    // textul „📎 nume” nu se repetă sub card
    expect(u.d.querySelector('[data-mesaj="server"] [data-text]').textContent).toBe('')
    expect(s.semnateDoc).toHaveLength(0)                     // linkul se cere doar la apăsare
    const deschise = []
    u.j.window.HTMLAnchorElement.prototype.click = function () { deschise.push([this.href, this.target]) }
    await u.apasa(u.d.querySelector('button[aria-label="Descarcă Ofertă finală – lot 2.pdf"]'))
    await u.pana(() => s.semnateDoc.length === 1 && deschise.length === 1)
    expect(s.semnateDoc[0]).toMatchObject({ sec: 120, opt: undefined })
    expect(deschise[0]).toEqual([`https://fals.local/doc/${s.chat_documente[0].cale}?e=120&download=${encodeURIComponent('Ofertă finală – lot 2.pdf')}`, ''])   // descărcarea, în aceeași filă
    expect(u.d.querySelector('button[aria-label="Deschide Ofertă finală – lot 2.pdf"]')).not.toBeNull()
    // lista de conversații arată „📎 nume” (se reîmprospătează la scurt timp după trimitere)
    await u.pana(() => u.d.querySelector(`[data-chat-id="${chat}"]`).textContent.includes(AGRAFA + 'Ofertă finală – lot 2.pdf'))
  })

  it('fișier prea mare / tip nepermis: mesaj clar ÎNAINTE de încărcare, nimic trimis', async () => {
    const s = cuDocumente(serverFals()); s.adaugaChat()
    const { u, deschide, intrareDoc, carduri } = await scena(s)
    await deschide()
    await u.pana(() => !!intrareDoc())
    await u.alegeFisier(intrareDoc(), { name: 'Plan mare.pdf', size: 26214401, type: 'application/pdf' })
    await u.pana(() => !!u.d.querySelector('[role="alert"]'))
    expect(u.d.querySelector('[role="alert"]').textContent).toMatch(/prea mare.*25 MB/)
    await u.alegeFisier(intrareDoc(), { name: 'pagina.html', size: 10, type: 'text/html' })
    await u.pana(() => /nepermis/.test(u.d.querySelector('[role="alert"]')?.textContent || ''))
    expect(s.xhr).toHaveLength(0)
    expect(carduri()).toHaveLength(0)
  })

  it('un JPG ales din „Document”: previzualizarea pozei, fără mesaj de tip nepermis și fără încărcare ca document', async () => {
    const s = cuDocumente(serverFals()); s.adaugaChat()
    const { u, deschide, intrareDoc, carduri } = await scena(s)
    await deschide()
    await u.pana(() => !!intrareDoc())
    await u.alegeFisier(intrareDoc(), { name: 'Felicitare.jpg', size: 2000, type: 'image/jpeg' })
    await u.pana(() => !!u.d.querySelector('input[aria-label="Text pentru poză"]'))
    expect(u.d.body.textContent).not.toMatch(/nepermis/)
    expect(s.xhr).toHaveLength(0)
    expect(carduri()).toHaveLength(0)
  })

  it('tragerea unui fișier pe conversație îl trimite ca document', async () => {
    const s = cuDocumente(serverFals()); s.adaugaChat()
    const { u, deschide, numeCarduri } = await scena(s)
    await deschide()
    const caseta = await (async () => { await u.pana(() => !!u.d.querySelector('textarea[aria-label="Mesaj"]')); return u.d.querySelector('textarea[aria-label="Mesaj"]') })()
    const fis = pdfFals('Situație plată.pdf')
    const ev = new u.j.window.Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'dataTransfer', { value: { files: [fis], items: [{ kind: 'file', type: 'application/pdf' }], types: ['Files'] } })
    await u.act(async () => { caseta.dispatchEvent(ev) })
    await u.asteapta()
    await u.pana(() => numeCarduri().includes('Situație plată.pdf') && s.chat_documente.length === 1)
    expect(s.chat_documente[0].nume).toBe('Situație plată.pdf')
  })

  it('anularea în timpul încărcării: cardul dispare, nimic trimis, nicio ștergere cerută', async () => {
    const s = cuDocumente(serverFals()); s.adaugaChat()
    s.incarcareMod = 'blocat'
    const { u, deschide, intrareDoc, carduri } = await scena(s)
    await deschide()
    await u.pana(() => !!intrareDoc())
    await u.alegeFisier(intrareDoc(), pdfFals('Deviz.pdf'))
    await u.pana(() => /Se încarcă \d+%/.test(carduri()[0]?.textContent || ''))
    expect(u.d.querySelector('[role="progressbar"]')).not.toBeNull()
    await u.apasa(u.buton('Anulează'))
    await u.pana(() => carduri().length === 0)
    expect(s.xhr[0].abortat).toBe(true)
    expect(s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite')).toHaveLength(0)
    expect(s.stergeri).toEqual([])
  })

  it('documentul primit de la altcineva: card cu iconiță, nume, mărime; .xlsx are doar Descarcă', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    adaugaDocument(s, { chat_id: chat, sender_id: U2, nume: 'Situație lucrări.xlsx', marime: 2 * 1024 * 1024 })
    const { u, deschide, carduri } = await scena(s)
    await deschide()
    await u.pana(() => carduri().length === 1)
    expect(carduri()[0].textContent).toContain('📗')
    expect(carduri()[0].textContent).toContain('XLSX · 2,0 MB')
    expect(u.d.querySelector('button[aria-label="Descarcă Situație lucrări.xlsx"]')).not.toBeNull()
    expect(u.d.querySelector('button[aria-label="Deschide Situație lucrări.xlsx"]')).toBeNull()
  })

  it.each([
    ['Descarcă', true], ['Deschide', false],
  ])('linkul („%s”) vine după ce omul a trecut în alt chat: nicio descărcare / navigare; fila provizorie a PDF-ului se închide', async (buton, descarca) => {
    const s = cuDocumente(serverFals()); const a = s.adaugaChat({ name: 'Chat A' }); const b = s.adaugaChat({ name: 'Chat B' })
    adaugaDocument(s, { chat_id: a, sender_id: U2, nume: 'Proces-verbal.pdf' })
    const { u, deschide, carduri } = await scena(s)
    await deschide()
    await u.pana(() => !!u.d.querySelector(`[data-chat-id="${a}"]`))
    await u.apasa(u.d.querySelector(`[data-chat-id="${a}"]`))
    await u.pana(() => carduri().length === 1 && !!u.d.querySelector(`button[aria-label="${buton} Proces-verbal.pdf"]`))
    const deschise = []
    u.j.window.HTMLAnchorElement.prototype.click = function () { deschise.push(this.href) }
    const file = []
    u.j.window.open = () => { const f = { closed: false, location: {}, close() { this.closed = true } }; file.push(f); return f }
    s.amanaSemnare = true
    await u.apasa(u.d.querySelector(`button[aria-label="${buton} Proces-verbal.pdf"]`))
    await u.pana(() => s.semnateDoc.length === 1 && s.semnariAmanate.length === 1)
    expect(s.semnateDoc[0].opt).toBeUndefined()
    // Deschide (PDF) creează fila ÎN apăsare; Descarcă nu
    expect(file).toHaveLength(descarca ? 0 : 1)
    await u.apasa(u.d.querySelector(`[data-chat-id="${b}"]`))
    await u.pana(() => carduri().length === 0)
    await u.act(async () => { expect(s.elibereazaSemnari()).toBe(1) })
    await u.asteapta()
    expect(deschise).toEqual([])
    if (!descarca) expect([file[0].closed, file[0].location.href]).toEqual([true, undefined])
  })

  it('citirea documentului dă eroare: mesaj clar cu Reîncearcă (nu un mesaj „fără document”), apoi cardul apare', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    adaugaDocument(s, { chat_id: chat, sender_id: U2, nume: 'Situație.xlsx' })
    s.eroareCitireDoc = 1
    const { u, deschide, carduri } = await scena(s)
    await deschide()
    await u.pana(() => !!u.d.querySelector('[data-test="document-eroare"]'))
    expect(u.d.querySelector('[data-test="document-eroare"]').textContent).toContain('Documentul nu s-a putut încărca.')
    expect(carduri()).toHaveLength(0)
    await u.apasa(u.buton('Reîncearcă'))
    await u.pana(() => carduri().length === 1)
    expect(u.d.querySelector('[data-test="document-eroare"]')).toBeNull()
  })

  it('trimitere fără răspuns sigur: cardul spune „Se verifică dacă a ajuns…” și nu mai oferă Anulează', async () => {
    const s = cuDocumente(serverFals()); s.adaugaChat()
    s.amanaCommitDoc = 1
    const { u, deschide, intrareDoc, carduri } = await scena(s)
    await deschide()
    await u.pana(() => !!intrareDoc())
    await u.alegeFisier(intrareDoc(), pdfFals('Deviz.pdf'))
    await u.pana(() => /Se verifică dacă a ajuns/.test(carduri()[0]?.textContent || ''))
    expect([...carduri()[0].querySelectorAll('button')].map(x => x.textContent)).not.toContain('Anulează')
    expect(s.chat_messages.filter(m => m.content === AGRAFA + 'Deviz.pdf')).toHaveLength(0)
  })
})
