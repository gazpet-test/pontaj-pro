// Mesajele vocale în pagina Chat Web REALĂ (jsdom + react-dom), cu serverul Supabase FALS (chatFals + chatDocumenteFals, date inventate)
// și un microfon / MediaRecorder FALS: microfonul apare doar cu etapa 3 și caseta goală, permisiunea se cere doar la apăsare,
// înregistrare → ascultare → Trimite (doar la apăsare) → mesajul „🎤 Mesaj vocal (0:42)”; în bulă: play / pauză, legătura semnată cerută
// LA REDARE, un singur vocal odată; refuzul permisiunii pe iPhone; Renunță; înregistrarea pierdută la o filă închisă.
// Fără jsdom suita PICĂ explicit (REDARI_JSDOM_DIR).
import { afterEach, it, expect, vi } from 'vitest'
vi.mock('../lib/supabase.js', () => ({ supabase: {} }))
import './domTimpuriu.testutil.js'          // PRIMUL: react-router-dom încarcă react-dom, care trebuie să vadă un DOM
import { MemoryRouter } from 'react-router-dom'
import { stocareMemorie } from './chatMotor.js'
import ChatWebApp from './ChatWebApp.jsx'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'
import { serverFals, U1, U2 } from './chatFals.testutil.js'
import { cuDocumente, clientDoc, xhrFals } from './chatDocumenteFals.testutil.js'

const MIC = String.fromCodePoint(0x1F3A4)
const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const vechi = { MR: globalThis.MediaRecorder, xhr: globalThis.XMLHttpRequest, ua: Object.getOwnPropertyDescriptor(globalThis.navigator, 'userAgent'), md: Object.getOwnPropertyDescriptor(globalThis.navigator, 'mediaDevices') }
let decalaj = 0
const dataReala = Date.now.bind(Date)
afterEach(() => {
  curataTot()
  globalThis.MediaRecorder = vechi.MR; globalThis.XMLHttpRequest = vechi.xhr
  if (vechi.md) Object.defineProperty(globalThis.navigator, 'mediaDevices', vechi.md); else delete globalThis.navigator.mediaDevices
  if (vechi.ua) Object.defineProperty(globalThis.navigator, 'userAgent', vechi.ua)
  vi.restoreAllMocks(); decalaj = 0
})

/** microfonul și MediaRecorder falși (globale, ca în browser) */
function microfonFals({ eroare = null, ua = null } = {}) {
  const x = { cereri: 0, piste: [] }
  class MR {
    static isTypeSupported(t) { return t === 'audio/webm;codecs=opus' || t === 'audio/webm' }
    constructor(stream, opt) { this.mimeType = opt?.mimeType || 'audio/webm'; this.state = 'inactive' }
    start() { this.state = 'recording' }
    stop() { if (this.state === 'inactive') return; this.state = 'inactive'; Promise.resolve().then(() => { this.ondataavailable?.({ data: new Blob([new Uint8Array(3000)]) }); this.onstop?.() }) }
  }
  globalThis.MediaRecorder = MR
  Object.defineProperty(globalThis.navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => {
    x.cereri++
    if (eroare) throw Object.assign(new Error('x'), { name: eroare })
    const p = { oprit: false, stop() { this.oprit = true } }
    x.piste.push(p)
    return { getTracks: () => [p] }
  } } })
  if (ua) Object.defineProperty(globalThis.navigator, 'userAgent', { configurable: true, value: ua })
  return x
}

async function scena(s, { cale, stocare = stocareMemorie() } = {}) {
  s.profiles.push({ id: U1, name: 'POPESCU ANA' }, { id: U2, name: 'IONESCU DAN' })
  const client = clientDoc(s, U1)
  client.auth.getSession = async () => ({ data: { session: { user: { id: U1 }, access_token: 'tok' } }, error: null })
  client.auth.onAuthStateChange = () => ({ data: { subscription: { unsubscribe() {} } } })
  const fabrica = xhrFals(s, U1)
  globalThis.XMLHttpRequest = function XMLHttpRequestFals() { return fabrica() }
  Object.defineProperty(globalThis, 'localStorage', { value: stocare, configurable: true, writable: true })
  // ceasul controlorului (Date.now) se poate muta înainte fără să afecteze așteptările (decalaj constant, crescător)
  vi.spyOn(Date, 'now').mockImplementation(() => dataReala() + decalaj)
  const u = await monteaza(<MemoryRouter initialEntries={[cale]}><ChatWebApp client={client} /></MemoryRouter>)
  Object.defineProperty(u.j.window, 'innerWidth', { value: 1280, configurable: true })
  await u.act(async () => { u.j.window.dispatchEvent(new u.j.window.Event('resize')) })
  await u.asteapta()
  // redarea în jsdom: play / pause emit evenimentele, ca în browser; se notează ce element a fost oprit
  const pauze = []
  const HM = u.j.window.HTMLMediaElement.prototype
  HM.play = function () { this.dispatchEvent(new u.j.window.Event('play')); return Promise.resolve() }
  HM.pause = function () { pauze.push(this); this.dispatchEvent(new u.j.window.Event('pause')) }
  const q = sel => u.d.querySelector(sel)
  return { u, q, pauze, microfon: () => q('[data-test="buton-microfon"]'), caseta: () => q('textarea[aria-label="Mesaj"]'), bara: () => q('[data-test="inregistrare-vocala"]') }
}
/** un vocal deja trimis (mesaj + rândul documentului + fișierul), ca după fn_chatdoc_trimite_vocal */
function vocalPeServer(s, chat, durata, nr) {
  const cale = `${chat}/00000000-0000-4000-a500-${String(nr).padStart(12, '0')}.webm`
  const m = s.adaugaMesaj({ chat_id: chat, sender_id: U2, content: `${MIC} Mesaj vocal (${Math.floor(durata / 60)}:${String(durata % 60).padStart(2, '0')})` })
  s.docFisiere.set(cale, { proprietar: U2, marime: 3000, mime: 'audio/webm' })
  s.chat_documente.push({ mesaj_id: m.id, chat_id: chat, cale, nume: 'Mesaj vocal.webm', extensie: 'webm', mime: 'audio/webm', marime: 3000, cerere: '', vocal: true, durata_s: durata })
  return m
}

domObligatoriu('Chat Web Gazpet · mesaje vocale (jsdom + react-dom)', () => {
  it('FĂRĂ migrare: niciun microfon; „Trimite” rămâne ca azi', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat({ name: 'Șantier test' })
    microfonFals()
    const { u, microfon, q } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => u.text().includes('Niciun mesaj încă'))
    expect(microfon()).toBeNull()
    expect(!!q('button[aria-label="Trimite"]')).toBe(true)
  })

  it('CU migrare: microfon doar cu caseta goală → înregistrare (permisiunea cerută la apăsare) → ascultare → Trimite → mesajul „🎤 Mesaj vocal (0:42)”', async () => {
    const s = cuDocumente(serverFals({ et3: true })); const A = s.adaugaChat({ name: 'Șantier test' })
    const mic = microfonFals()
    const { u, q, microfon, caseta, bara } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => !!microfon())
    await u.scrie(caseta(), 'text')
    expect(microfon()).toBeNull()
    await u.scrie(caseta(), '')
    expect(mic.cereri).toBe(0)                                                // nimic cerut înainte de apăsare
    await u.apasa(microfon())
    await u.pana(() => bara()?.dataset.faza === 'inregistreaza')
    expect(mic.cereri).toBe(1)
    expect(caseta()).toBeNull()
    decalaj += 42_400
    await u.apasa(q('[data-test="vocal-opreste"]'))
    await u.pana(() => bara()?.dataset.faza === 'gata')
    expect(q('[data-test="vocal-durata-gata"]').textContent).toBe('0:42')
    expect(!!q('[data-test="vocal-ascultare"]')).toBe(true)
    expect(mic.piste[0].oprit).toBe(true)                                    // microfonul eliberat la oprire
    expect(s.xhr).toHaveLength(0)                                             // nimic trimis fără apăsarea lui Trimite
    await u.apasa(q('[data-test="vocal-trimite"]'))
    await u.pana(() => s.chat_messages.some(m => m.content === `${MIC} Mesaj vocal (0:42)`))
    expect(bara()).toBeNull()
    expect(!!caseta()).toBe(true)
    const msg = s.chat_messages.find(m => m.content === `${MIC} Mesaj vocal (0:42)`)
    await u.pana(() => !!q(`[data-mesaj-id="${msg.id}"] [data-test="vocal-play"]`))
    expect(q(`[data-mesaj-id="${msg.id}"]`).textContent).not.toContain('Mesaj vocal (0:42)')   // textul nu se repetă sub card
    expect(q(`[data-mesaj-id="${msg.id}"] [data-test="vocal-durata"]`).textContent).toBe('0:42')
  })

  it('„Trimite” în timpul înregistrării: se oprește și pleacă; „Renunță”: nimic trimis, microfonul eliberat', async () => {
    const s = cuDocumente(serverFals({ et3: true })); const A = s.adaugaChat({ name: 'Șantier test' })
    const mic = microfonFals()
    const { u, q, microfon, bara } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => !!microfon())
    await u.apasa(microfon())
    await u.pana(() => bara()?.dataset.faza === 'inregistreaza')
    decalaj += 3000
    await u.apasa(q('[data-test="vocal-trimite"]'))
    await u.pana(() => s.chat_messages.some(m => m.content === `${MIC} Mesaj vocal (0:03)`))
    await u.pana(() => !!microfon())
    await u.apasa(microfon())
    await u.pana(() => bara()?.dataset.faza === 'inregistreaza')
    decalaj += 5000
    await u.apasa(q('[data-test="vocal-renunta"]'))
    expect(bara()).toBeNull()
    expect(mic.piste[1].oprit).toBe(true)
    await u.asteapta()
    expect(s.chat_messages.filter(m => m.content.startsWith(MIC))).toHaveLength(1)
  })

  it('în bulă: legătura se cere LA REDARE (nu la încărcare); un singur vocal se aude odată', async () => {
    const s = cuDocumente(serverFals({ et3: true })); const A = s.adaugaChat({ name: 'Șantier test' })
    const v1 = vocalPeServer(s, A, 12, 1), v2 = vocalPeServer(s, A, 75, 2)
    microfonFals()
    const { u, q, pauze } = await scena(s, { cale: `/c/${A}` })
    const play = id => q(`[data-mesaj-id="${id}"] [data-test="vocal-play"]`)
    await u.pana(() => !!play(v1.id) && !!play(v2.id))
    expect(q(`[data-mesaj-id="${v2.id}"] [data-test="vocal-durata"]`).textContent).toBe('1:15')
    expect(s.semnateDoc).toHaveLength(0)
    await u.apasa(play(v1.id))
    await u.pana(() => !!q(`[data-mesaj-id="${v1.id}"] [data-test="vocal-pauza"]`))
    expect(s.semnateDoc.map(x => x.cale)).toEqual([s.chat_documente.find(d => d.mesaj_id === v1.id).cale])
    const a1 = q(`[data-mesaj-id="${v1.id}"] audio`)
    expect(String(a1.src)).toContain('fals.local/doc/')
    await u.apasa(play(v2.id))
    await u.pana(() => !!q(`[data-mesaj-id="${v2.id}"] [data-test="vocal-pauza"]`))
    // (elementele DOM nu se dau lui expect: formatarea ferestrei jsdom aruncă)
    expect(pauze.includes(a1)).toBe(true)                                     // primul s-a oprit
    expect(!!play(v1.id)).toBe(true)
  })

  it('permisiunea refuzată pe iPhone: explicația cu Setări → Safari → Microfon; Închide readuce caseta', async () => {
    const s = cuDocumente(serverFals({ et3: true })); const A = s.adaugaChat({ name: 'Șantier test' })
    microfonFals({ eroare: 'NotAllowedError', ua: UA_IPHONE })
    const { u, q, microfon, caseta } = await scena(s, { cale: `/c/${A}` })
    await u.pana(() => !!microfon())
    await u.apasa(microfon())
    await u.pana(() => !!q('[data-test="vocal-eroare"]'))
    expect(q('[data-test="vocal-eroare"]').textContent).toContain('Setări → Safari → Microfon')
    await u.apasa(q('[data-test="vocal-renunta"]'))
    expect(!!caseta()).toBe(true)
  })

  it('o înregistrare rămasă de la o filă închisă se spune la deschidere (nu dispare în tăcere)', async () => {
    const s = cuDocumente(serverFals({ et3: true })); const A = s.adaugaChat({ name: 'Șantier test' })
    microfonFals()
    const stocare = stocareMemorie()
    const t = Date.now() - 60_000
    stocare.setItem(`chat_vocal_in_curs:${U1}`, JSON.stringify({ inceput: t, bataie: t + 10_000 }))
    const { u, q } = await scena(s, { cale: `/c/${A}`, stocare })
    await u.pana(() => !!q('[data-test="vocal-pierdut"]'))
    expect(q('[data-test="vocal-pierdut"]').textContent).toContain('s-a pierdut')
    expect(stocare.getItem(`chat_vocal_in_curs:${U1}`)).toBeNull()
  })
})
