// Motorul chat-ului, MESAJELE VOCALE (etapa 3), pe serverul FALS (chatFals + chatDocumenteFals, date inventate) extins după 20270327a:
// fn_chatdoc_trimite_vocal (numele pus de server, durata 1..300 verificată înaintea lacătului, amprenta cu durata, doar audio cu tipul
// canonic), coloanele vocal / durata_s (42703 înainte de migrare), bucketul care refuză audio înainte de migrare (415).
// Garanțiile documentelor: aceeași cheie la reluare, fără dublare, răspunsul la mesaj inclus. Valorile așteptate vin din serverul fals.
import { describe, it, expect, afterEach } from 'vitest'
import { creeazaMotorChat, stocareMemorie } from './chatMotor.js'
import { serverFals, mediuFals, asteapta, pana, U1, U2 } from './chatFals.testutil.js'
import { cuDocumente, clientDoc, xhrFals } from './chatDocumenteFals.testutil.js'
import { MOTIV_COLEG_INACTIV } from './chatLogica.js'

function ceasManual() {
  let n = 0
  const t = new Map()
  return {
    setTimeout: (f, ms) => { const id = ++n; t.set(id, { f, ms }); return id },
    clearTimeout: id => { t.delete(id) },
    setInterval: () => ++n, clearInterval: () => {},
    ruleaza: () => { const de = [...t.entries()].filter(([, x]) => x.ms !== 99999); de.forEach(([id]) => t.delete(id)); de.forEach(([, x]) => x.f()); return de.length },
    in_asteptare: () => [...t.values()].filter(x => x.ms !== 99999).map(x => x.ms),
  }
}
const motoare = []
afterEach(() => { motoare.splice(0).forEach(m => m.opreste()) })
let nUuid = 0
const uuidTest = () => `00000000-0000-4000-a400-${String(++nUuid).padStart(12, '0')}`
function motor(s, { uid = U1, ceas = ceasManual() } = {}) {
  const m = creeazaMotorChat({ client: clientDoc(s, uid), userId: uid, mediu: { ...mediuFals(), stocare: stocareMemorie(), uuid: uuidTest, timeoutMs: 99999, xhr: xhrFals(s, uid), ...ceas } })
  motoare.push(m)
  return { m, ceas }
}
const MIC = String.fromCodePoint(0x1F3A4)
const inreg = (durata_s = 42, extensie = 'webm', mime = 'audio/webm', n = 2000) => ({ blob: new Blob([new Uint8Array(n)], { type: mime }), durata_s, extensie, mime })
async function pregatit(s, A) {
  s.profiles.push({ id: U1, name: 'POPESCU ANA' }, { id: U2, name: 'IONESCU DAN' })
  const x = motor(s)
  await x.m.incarcaChats()
  await x.m.verificaDocumente()
  await x.m.deschideConversatie(A)
  return x
}
const apeluriVocal = s => s.rpc.filter(q => q.fn === 'fn_chatdoc_trimite_vocal')

describe('cu etapa 3: încărcare cu tipul canonic, fn_chatdoc_trimite_vocal, mesajul „🎤 Mesaj vocal (m:ss)”', () => {
  it('webm (Chrome / Android) și m4a (iPhone): calea, tipul, argumentele, rândul documentului marcat vocal', async () => {
    const s = cuDocumente(serverFals({ et3: true })); const A = s.adaugaChat()
    const { m } = await pregatit(s, A)
    const r = m.trimiteVocal(A, inreg(42))
    expect(r.ok).toBe(true)
    await pana(() => m.stare().documente.length === 0)
    const x = s.xhr[0]
    expect(x.antete['content-type']).toBe('audio/webm')
    expect(x.url).toMatch(new RegExp(`/chat-documente/${A}/${r.client_id}\\.webm$`))
    expect(apeluriVocal(s)).toHaveLength(1)
    expect(apeluriVocal(s)[0].args).toEqual({ p_chat_id: A, p_cale: `${A}/${r.client_id}.webm`, p_durata_s: 42, p_client_id: r.client_id })
    const msg = s.chat_messages.find(q => q.client_id === r.client_id)
    expect(msg.content).toBe(`${MIC} Mesaj vocal (0:42)`)
    expect(s.chat_documente.find(d => d.mesaj_id === msg.id)).toMatchObject({ vocal: true, durata_s: 42, nume: 'Mesaj vocal.webm', mime: 'audio/webm' })
    expect(m.stare().docInfo[msg.id]).toMatchObject({ vocal: true, durata_s: 42 })
    const r2 = m.trimiteVocal(A, inreg(7, 'm4a', 'audio/mp4'))
    await pana(() => m.stare().documente.length === 0)
    expect(s.xhr[1].antete['content-type']).toBe('audio/mp4')
    expect(s.chat_messages.find(q => q.client_id === r2.client_id).content).toBe(`${MIC} Mesaj vocal (0:07)`)
  })

  it('confirmare pierdută: reapel cu ACEEAȘI cheie și aceeași durată = același mesaj, unul singur', async () => {
    const s = cuDocumente(serverFals({ et3: true })); const A = s.adaugaChat()
    const { m, ceas } = await pregatit(s, A)
    s.pierdeRaspunsDoc = 1
    const r = m.trimiteVocal(A, inreg(12))
    await pana(() => apeluriVocal(s).length === 1 && m.stare().documente[0]?.faza === 'coada')
    expect(m.stare().documente[0]).toMatchObject({ stare: 'asteptare', rpcNecunoscut: true })
    ceas.ruleaza()
    await pana(() => m.stare().documente.length === 0)
    expect(apeluriVocal(s).map(q => [q.args.p_client_id, q.args.p_durata_s])).toEqual([[r.client_id, 12], [r.client_id, 12]])
    expect(s.chat_messages.filter(q => q.client_id === r.client_id)).toHaveLength(1)
    expect(s.xhr).toHaveLength(1)
  })

  it('răspuns la un mesaj: p_reply_to_id pleacă și rămâne pe rând', async () => {
    const s = cuDocumente(serverFals({ et3: true })); const A = s.adaugaChat()
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'unde ești?' })
    const { m } = await pregatit(s, A)
    const r = m.trimiteVocal(A, inreg(5), { raspunsLa: orig.id })
    await pana(() => m.stare().documente.length === 0)
    expect(apeluriVocal(s)[0].args.p_reply_to_id).toBe(orig.id)
    expect(s.chat_messages.find(q => q.client_id === r.client_id).reply_to_id).toBe(orig.id)
  })

  it('refuzurile locale: durată în afara 1..300, format nepermis, conversație cu coleg inactiv; nimic urcat', async () => {
    const s = cuDocumente(serverFals({ et3: true })); const A = s.adaugaChat()
    const D = s.adaugaDirect(U1, U2)
    s.inactivi.add(U2)
    const { m } = await pregatit(s, A)
    expect(m.trimiteVocal(A, inreg(0)).ok).toBe(false)
    expect(m.trimiteVocal(A, inreg(301)).ok).toBe(false)
    expect(m.trimiteVocal(A, inreg(5, 'flac', 'audio/flac')).ok).toBe(false)
    expect(m.trimiteVocal(D, inreg(5))).toEqual({ ok: false, motiv: MOTIV_COLEG_INACTIV })
    await asteapta()
    expect(s.xhr).toHaveLength(0)
    expect(apeluriVocal(s)).toHaveLength(0)
  })

  it('funcția vocalelor lipsă pe server (ecranul crede altceva): vocalul „eșuat” cu motiv clar; documentele rămân disponibile', async () => {
    const s = cuDocumente(serverFals({ et3: true })); const A = s.adaugaChat()
    const { m } = await pregatit(s, A)
    s.refuzDoc = { code: 'PGRST202', message: 'Could not find the function public.fn_chatdoc_trimite_vocal(p_cale, p_chat_id, p_client_id, p_durata_s) in the schema cache' }
    m.trimiteVocal(A, inreg(5))
    await pana(() => m.stare().documente[0]?.stare === 'esuat')
    expect(m.stare().documente[0].motiv).toBe('Mesajele vocale nu sunt disponibile acum pe server.')
    expect(m.stare().docSuport).toBe(true)
  })

  it('vocalele din istoric: rândul documentului se citește cu marcajul vocal; legătura semnată NU se cere la încărcarea listei', async () => {
    const s = cuDocumente(serverFals({ et3: true })); const A = s.adaugaChat()
    const { m: altul } = await pregatit(s, A)
    altul.trimiteVocal(A, inreg(33))
    await pana(() => altul.stare().documente.length === 0)
    const msg = s.chat_messages.find(q => q.content.startsWith(MIC))
    const { m } = motor(s, { uid: U2 })
    await m.incarcaChats()
    await m.deschideConversatie(A)
    await pana(() => !!m.stare().docInfo[msg.id])
    expect(m.stare().docInfo[msg.id]).toMatchObject({ vocal: true, durata_s: 33, mime: 'audio/webm' })
    expect(s.semnateDoc).toHaveLength(0)
    const sel = s.cereri.filter(q => q.tabel === 'chat_documente' && q.in)
    expect(sel.some(q => /vocal, durata_s/.test(q.cols))).toBe(true)
  })
})

describe('fără etapa 3 (migrarea neaplicată): nimic nou, nicio eroare', () => {
  it('trimiterea e refuzată local (nimic urcat); citirea documentelor nu cere coloanele noi; un text „🎤 Mesaj vocal (…)” rămâne text', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat()
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: `${MIC} Mesaj vocal (0:10)` })
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: String.fromCodePoint(0x1F4CE) + ' Raport.pdf' })
    const { m } = await pregatit(s, A)
    expect(m.stare().et3).toBe(false)
    expect(m.trimiteVocal(A, inreg(5))).toEqual({ ok: false, motiv: 'Mesajele vocale nu sunt încă disponibile.' })
    await asteapta()
    expect(s.xhr).toHaveLength(0)
    const sel = s.cereri.filter(q => q.tabel === 'chat_documente' && q.in)
    expect(sel.length).toBeGreaterThan(0)
    expect(sel.every(q => !/vocal|durata_s/.test(q.cols))).toBe(true)
    const vocal = s.chat_messages.find(q => q.content.startsWith(MIC))
    expect(sel.some(q => q.in[1].map(Number).includes(vocal.id))).toBe(false)
    expect(m.stare().docEroare).toEqual({})
  })

  it('bucketul fără tipurile audio (dacă totuși pleacă): refuz clar la încărcare, nimic scris', async () => {
    const s = cuDocumente(serverFals({ et3: true })); const A = s.adaugaChat()
    const { m } = await pregatit(s, A)
    s.et3 = false                                                     // revenire pe server după citirea paginii
    m.trimiteVocal(A, inreg(5))
    await pana(() => m.stare().documente[0]?.stare === 'esuat')
    expect(m.stare().documente[0].motiv).toBe('Tip de fișier nepermis.')
    expect(apeluriVocal(s)).toHaveLength(0)
  })
})
