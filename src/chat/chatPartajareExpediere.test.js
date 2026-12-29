// „Partajare” din telefon: EXPEDIEREA după Trimite (chatPartajare.js: ruleazaExpediere / reiaExpedieri), cu motorul REAL (chatMotor.js)
// pe serverul FALS (chatFals + chatDocumenteFals: unicitatea (sender_id, client_id), Storage cu 409 „există”, fn_chatdoc_trimite
// idempotent pe cheie) și Cache Storage-ul fals. „Reîncărcarea” = motorul vechi se oprește (memoria filei se pierde), apoi un motor
// nou cu același localStorage și același Cache Storage. Cheile așteptate se calculează aici separat (node:crypto), din contract (L25).
// Date inventate.
import { describe, it, expect, afterEach } from 'vitest'
import { createHash } from 'node:crypto'
import { creeazaMotorChat, stocareMemorie } from './chatMotor.js'
import { serverFals, mediuFals, lacateComune, asteapta, pana, U1, U2 } from './chatFals.testutil.js'
import { AGRAFA, cuDocumente, clientDoc, xhrFals, pdfFals } from './chatDocumenteFals.testutil.js'
import { cachesFals, depune, ID_A } from './partajareFals.testutil.js'
import {
  expediereNoua, ruleazaExpediere, reiaExpedieri, citestePartajare, numaraExpedieri, textExpirata, clientIdPartajare,
  PARTAJARE_CHEIE_EXPEDIERE, PARTAJARE_DEPOZIT,
} from './chatPartajare.js'

function ceasManual() {
  let n = 0
  const t = new Map()
  return {
    setTimeout: (f, ms) => { const id = ++n; t.set(id, { f, ms }); return id },
    clearTimeout: id => { t.delete(id) },
    setInterval: () => ++n, clearInterval: () => {},
  }
}
const motoare = []
afterEach(() => { motoare.splice(0).forEach(m => m.opreste()) })
function motor(s, { uid = U1, stocare = stocareMemorie(), locks = null } = {}) {
  const mediu = mediuFals({ locks })
  const ceas = ceasManual()
  const m = creeazaMotorChat({ client: clientDoc(s, uid), userId: uid, mediu: { ...mediu, ...ceas, stocare, timeoutMs: 99999, xhr: xhrFals(s, uid) } })
  motoare.push(m)
  return { m, mediu, ceas, stocare }
}

// cheia așteptată, din contract: SHA-256("gazpet-partajare|<id>|<eticheta>"), primii 16 octeți, biții de versiune 4 / variantă 10
function cheie(id, eticheta) {
  const h = createHash('sha256').update(`gazpet-partajare|${id}|${eticheta}`).digest().subarray(0, 16)
  h[6] = (h[6] & 0x0f) | 0x40; h[8] = (h[8] & 0x3f) | 0x80
  const x = h.toString('hex')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`
}
const K_TEXT = cheie(ID_A, 'text'), K_PDF = cheie(ID_A, 'f/0'), K_JPG = cheie(ID_A, 'f/1')
const jpg = () => new File([new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 74, 70, 73, 70])], 'IMG_0001.jpg', { type: 'image/jpeg' })

/** depozitul ca de service worker (PDF + poză) și expedierea scrisă la Trimite (nu încă în depozit) */
async function partajare(cs, { chatId, uid = U1, text = 'Vezi devizul', trimis = Date.now() }) {
  await depune(cs, { id: ID_A, cont: uid, fisiere: [pdfFals('Deviz.pdf'), jpg()] })
  return expediereNoua(ID_A, { uid, chatId, text, fisiere: [{ n: 0, fel: 'document' }, { n: 1, fel: 'poza' }], acum: trimis })
}
const expedierea = async cs => { const r = await (await cs.open(PARTAJARE_DEPOZIT + ID_A)).match(PARTAJARE_CHEIE_EXPEDIERE); return r ? r.json() : null }
/** mesajele mele, câte unul pe cheie: [cheie, conținut / „poza”] sortate */
const alemele = s => s.chat_messages.filter(m => m.sender_id === U1).map(m => [m.client_id, m.imagine_path ? 'poza' : m.content]).sort()
const ASTEPTATE = [[K_TEXT, 'Vezi devizul'], [K_PDF, AGRAFA + 'Deviz.pdf'], [K_JPG, 'poza']].sort()

describe('cheile stabile ale unei partajări', () => {
  it('derivate din id (SHA-256), aceleași la fiecare calcul; altă etichetă / alt id = altă cheie', async () => {
    expect(await clientIdPartajare(ID_A, 'text')).toBe(K_TEXT)
    expect(await clientIdPartajare(ID_A, 'text')).toBe(K_TEXT)
    expect(K_PDF).not.toBe(K_TEXT)
    expect(await clientIdPartajare('1a2b3c4d-5e6f-4a1b-9c2d-3e4f5a6b7c8d', 'text')).not.toBe(K_TEXT)
    const e = await expediereNoua(ID_A, { uid: U1.toUpperCase(), chatId: 12, text: 'x', fisiere: [{ n: 0, fel: 'document' }, { n: 1, fel: 'poza' }], acum: 5 })
    expect(e).toMatchObject({ v: 1, cont: U1, chatId: 12, trimis: 5, text: { cid: K_TEXT, continut: 'x' }, fisiere: [{ n: 0, fel: 'document', cid: K_PDF }, { n: 1, fel: 'poza', cid: K_JPG }], gata: {} })
    await expect(clientIdPartajare(ID_A, 'text', null)).rejects.toThrow()          // fără SHA-256: nimic nu pleacă
  })
  it('motorul: cheie dată = folosită (calea pozei / documentului iese din ea); a doua oară = același element; cheie invalidă = refuz', async () => {
    const s = cuDocumente(serverFals()); const B = s.adaugaChat()
    const { m } = motor(s)
    expect(m.trimiteText(B, 'unu', { clientId: K_TEXT })).toEqual({ ok: true, client_id: K_TEXT })
    expect(m.trimiteText(B, 'unu', { clientId: K_TEXT })).toEqual({ ok: true, client_id: K_TEXT, exista: true })
    expect(m.trimiteText(B, 'unu', { clientId: 'nu-e-cheie' }).ok).toBe(false)
    expect(m.trimiteImagine(B, jpg(), '', { clientId: K_JPG })).toEqual({ ok: true, client_id: K_JPG })
    expect(m.stare().imagini.map(x => x.cale)).toEqual([`${B}/${K_JPG}.jpg`])
    expect(m.trimiteImagine(B, jpg(), '', { clientId: K_JPG }).exista).toBe(true)
    expect(await m.trimiteDocument(B, pdfFals('Deviz.pdf'), { clientId: K_PDF })).toEqual({ ok: true, client_id: K_PDF })
    expect((await m.trimiteDocument(B, pdfFals('Deviz.pdf'), { clientId: K_PDF })).exista).toBe(true)
    await pana(() => s.chat_documente.length === 1 && s.chat_messages.length === 3)
    expect(alemele(s)).toEqual([[K_TEXT, 'unu'], [K_PDF, AGRAFA + 'Deviz.pdf'], [K_JPG, 'poza']].sort())
    expect(s.chat_documente.map(d => d.cale)).toEqual([`${B}/${K_PDF}.pdf`])
    // fără cheie: ca până acum (cheie nouă la fiecare trimitere)
    const r = m.trimiteText(B, 'doi')
    expect(r.ok).toBe(true)
    expect(r.client_id).not.toBe(K_TEXT)
  })
})

describe('expedierea: nimic nu se pierde, nimic nu se dublează', () => {
  it('offline la Trimite → „reîncărcare” → internetul revine: fiecare element ajunge O dată, în conversația aleasă, apoi depozitul se șterge', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat(); const B = s.adaugaChat()
    const cs = cachesFals(); const stocare = stocareMemorie()
    const exp = await partajare(cs, { chatId: B })
    s.offline = true
    const a = motor(s, { stocare })
    let inscris = null
    const p = ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, noua: exp, caches: cs, locks: null, laInscriere: x => { inscris = x } })
    await pana(() => inscris)
    expect(inscris).toEqual({ chatId: B, picate: {}, eroareText: null })
    await asteapta()
    expect(s.chat_messages).toHaveLength(0)
    expect(await expedierea(cs)).toMatchObject({ cont: U1, chatId: B, text: { cid: K_TEXT, continut: 'Vezi devizul' }, gata: {} })
    // fila se închide: fișierele din memoria ei se pierd, depozitul rămâne
    a.m.opreste()
    expect(await p).toBe('oprit')
    expect(cs.depozite()).toEqual([PARTAJARE_DEPOZIT + ID_A])
    const b = motor(s, { stocare }); b.m.porneste()
    expect((await reiaExpedieri({ motor: b.m, uid: U1, caches: cs, locks: null })).expirate).toEqual([])
    await asteapta()
    expect(s.chat_messages).toHaveLength(0)
    s.offline = false
    b.mediu.fereastra.dispatchEvent(new Event('online'))
    await pana(() => cs.depozite().length === 0)
    expect(alemele(s)).toEqual(ASTEPTATE)
    expect(s.chat_messages.every(m => m.chat_id === B)).toBe(true)
    expect(s.chat_messages.find(m => m.imagine_path).imagine_path).toBe(`${B}/${K_JPG}.jpg`)
    expect(s.chat_documente.map(d => [d.chat_id, d.cale])).toEqual([[B, `${B}/${K_PDF}.pdf`]])
    expect(s.chat_messages.filter(m => m.chat_id === A)).toHaveLength(0)
  })

  it('reîncărcare în timpul încărcării documentului (fișierul ajunsese deja în Storage, la fel poza): reluarea îl recunoaște, nu-l refuză', async () => {
    const s = cuDocumente(serverFals()); const B = s.adaugaChat()
    const cs = cachesFals(); const stocare = stocareMemorie()
    const exp = await partajare(cs, { chatId: B, text: '' })
    s.incarcareMod = 'blocat'                                    // încărcarea documentului stă (legătură agățată)
    s.fisiere.set(`${B}/${K_JPG}.jpg`, { proprietar: U1, marime: 10 })   // poza ajunsese în Storage, mesajul ei nu
    const a = motor(s, { stocare })
    let inscris = null
    const p = ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, noua: exp, caches: cs, locks: null, laInscriere: x => { inscris = x } })
    await pana(() => inscris && s.xhr.length === 1)
    await pana(() => s.chat_messages.some(m => m.imagine_path))   // poza: 409 „există” = încărcată, apoi mesajul
    s.docFisiere.set(`${B}/${K_PDF}.pdf`, { proprietar: U1, marime: 73, mime: 'application/pdf' })   // octeții ajunseseră înainte de reîncărcare
    a.m.opreste()
    expect(await p).toBe('oprit')
    s.incarcareMod = 'ok'
    const b = motor(s, { stocare }); b.m.porneste()
    await reiaExpedieri({ motor: b.m, uid: U1, caches: cs, locks: null })
    await pana(() => cs.depozite().length === 0)
    expect(s.xhr).toHaveLength(2)
    expect([s.xhr[1].status, JSON.parse(s.xhr[1].responseText).statusCode]).toEqual([400, '409'])     // „există” → mai departe
    expect(alemele(s)).toEqual([[K_PDF, AGRAFA + 'Deviz.pdf'], [K_JPG, 'poza']].sort())
    expect(s.chat_documente).toHaveLength(1)
  })

  it('elementele ajunseseră pe server înainte de reîncărcare (confirmarea nu apucase depozitul): reluarea le recunoaște, nimic dublat', async () => {
    const s = cuDocumente(serverFals()); const B = s.adaugaChat()
    const cs = cachesFals()
    const exp = await partajare(cs, { chatId: B })
    await (await cs.open(PARTAJARE_DEPOZIT + ID_A)).put(PARTAJARE_CHEIE_EXPEDIERE, new Response(JSON.stringify(exp)))
    // ce scrisese fila veche pe server (rândurile cu cheile partajării), înainte să se închidă
    s.adaugaMesaj({ chat_id: B, sender_id: U1, content: 'Vezi devizul', client_id: K_TEXT })
    s.fisiere.set(`${B}/${K_JPG}.jpg`, { proprietar: U1, marime: 10 })
    s.adaugaMesaj({ chat_id: B, sender_id: U1, content: '', imagine_path: `${B}/${K_JPG}.jpg`, client_id: K_JPG })
    const caleDoc = `${B}/${K_PDF}.pdf`
    s.docFisiere.set(caleDoc, { proprietar: U1, marime: 73, mime: 'application/pdf' })
    const md = s.adaugaMesaj({ chat_id: B, sender_id: U1, content: AGRAFA + 'Deviz.pdf', client_id: K_PDF })
    s.chat_documente.push({ mesaj_id: md.id, chat_id: B, cale: caleDoc, nume: 'Deviz.pdf', extensie: 'pdf', mime: 'application/pdf', marime: 73, cerere: `${B}|${caleDoc}|Deviz.pdf|` })
    const inainte = s.chat_messages.length
    const b = motor(s); b.m.porneste()
    await reiaExpedieri({ motor: b.m, uid: U1, caches: cs, locks: null })
    await pana(() => cs.depozite().length === 0)
    expect(s.chat_messages).toHaveLength(inainte)
    expect(alemele(s)).toEqual(ASTEPTATE)
    expect(s.chat_documente).toHaveLength(1)
    expect([...s.fisiere.keys()]).toEqual([`${B}/${K_JPG}.jpg`])                 // poza recunoscută după cale: nicio încărcare nouă
  })

  it('două file cu Web Locks: prima scriere câștigă; a doua află că e deja trimisă (nimic de la ea)', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat(); const B = s.adaugaChat()
    const cs = cachesFals(); const locks = lacateComune(); const stocare = stocareMemorie()
    const e1 = await partajare(cs, { chatId: B })
    const e2 = await expediereNoua(ID_A, { uid: U1, chatId: A, text: 'altceva', fisiere: [{ n: 0, fel: 'document' }, { n: 1, fel: 'poza' }] })
    const a = motor(s, { stocare, locks }), b = motor(s, { stocare, locks })
    const [r1, r2] = await Promise.all([
      ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, noua: e1, caches: cs, locks }),
      ruleazaExpediere({ motor: b.m, uid: U1, id: ID_A, noua: e2, caches: cs, locks }),
    ])
    expect([r1, r2]).toEqual(['gata', 'ocupat'])
    expect(alemele(s)).toEqual(ASTEPTATE)
    expect(s.chat_messages.every(m => m.chat_id === B)).toBe(true)
    // după terminare: aceeași partajare din nou = nimic de trimis
    expect(await ruleazaExpediere({ motor: b.m, uid: U1, id: ID_A, noua: e2, caches: cs, locks })).toBe('lipsa')
    expect(s.chat_messages).toHaveLength(3)
  })

  it('două file FĂRĂ Web Locks, conversații diferite: cheile comune fac serverul să oprească dublura (o dată fiecare element)', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat(); const B = s.adaugaChat()
    const cs = cachesFals()
    const e1 = await partajare(cs, { chatId: B })
    const e2 = await expediereNoua(ID_A, { uid: U1, chatId: A, text: 'Vezi devizul', fisiere: [{ n: 0, fel: 'document' }, { n: 1, fel: 'poza' }] })
    const a = motor(s), b = motor(s)
    const rez = await Promise.all([
      ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, noua: e1, caches: cs, locks: null }),
      ruleazaExpediere({ motor: b.m, uid: U1, id: ID_A, noua: e2, caches: cs, locks: null }),
    ])
    // scrierea cu recitire: a doua filă vede expedierea primei (semnul altei file) și nu trimite nimic
    expect(rez).toEqual(['deja', 'gata'])
    expect(alemele(s)).toEqual(ASTEPTATE)
    expect(s.chat_messages.every(m => m.chat_id === A)).toBe(true)
    expect(s.chat_documente).toHaveLength(1)
    expect(cs.depozite()).toEqual([])
  })

  it('cursa fără Web Locks (ambele file trec de recitire, conversații diferite): serverul recunoaște cheile, fiecare element ajunge o dată', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat(); const B = s.adaugaChat()
    const a = motor(s), b = motor(s)
    // ce ar înscrie fiecare filă din aceeași partajare (aceleași chei), fiecare în conversația ei
    for (const [x, chat] of [[a, A], [b, B]]) {
      expect(x.m.trimiteText(chat, 'Vezi devizul', { clientId: K_TEXT }).ok).toBe(true)
      expect(x.m.trimiteImagine(chat, jpg(), '', { clientId: K_JPG }).ok).toBe(true)
      expect((await x.m.trimiteDocument(chat, pdfFals('Deviz.pdf'), { clientId: K_PDF })).ok).toBe(true)
    }
    const gol = x => { const st = x.m.stare(); return !st.coada.length && !st.imagini.length && !st.documente.length }
    await pana(() => gol(a) && gol(b))
    expect(alemele(s)).toEqual(ASTEPTATE)
    expect(s.chat_documente).toHaveLength(1)
    // nimic rămas „eșuat” sau „în așteptare” în vreo filă (elementele au fost confirmate prin cheie, nu refuzate)
    expect([a, b].flatMap(x => [...x.m.stare().imagini, ...x.m.stare().documente])).toEqual([])
  })

  it('alt cont după reîncărcare: nu reia, nu vede și nu șterge expedierea primului cont', async () => {
    const s = cuDocumente(serverFals()); const B = s.adaugaChat()
    const cs = cachesFals()
    const exp = await partajare(cs, { chatId: B })
    await (await cs.open(PARTAJARE_DEPOZIT + ID_A)).put(PARTAJARE_CHEIE_EXPEDIERE, new Response(JSON.stringify(exp)))
    const b = motor(s, { uid: U2 }); b.m.porneste()
    expect(await reiaExpedieri({ motor: b.m, uid: U2, caches: cs, locks: null })).toEqual({ expirate: [] })
    expect(await ruleazaExpediere({ motor: b.m, uid: U2, id: ID_A, caches: cs, locks: null })).toBe('lipsa')
    await asteapta()
    expect(s.chat_messages).toHaveLength(0)
    expect(await citestePartajare(ID_A, U2, { caches: cs })).toEqual({ stare: 'lipsa' })
    expect(await citestePartajare(ID_A, U1, { caches: cs })).toEqual({ stare: 'trimisa', chatId: B })
    expect(cs.depozite()).toEqual([PARTAJARE_DEPOZIT + ID_A])
    expect([await numaraExpedieri(U1, cs), await numaraExpedieri(U2, cs)]).toEqual([1, 0])
  })

  it('24 de ore: cu 1 ms înainte se reia; la 24:00:00 se șterge fără trimitere și omul află (ora României)', async () => {
    const T = Date.UTC(2026, 11, 28, 12, 5, 0)              // 28.12, 14:05 la București
    const s = cuDocumente(serverFals()); const B = s.adaugaChat({ name: 'Birou test' })
    const cs = cachesFals()
    const exp = await partajare(cs, { chatId: B, trimis: T })
    await (await cs.open(PARTAJARE_DEPOZIT + ID_A)).put(PARTAJARE_CHEIE_EXPEDIERE, new Response(JSON.stringify(exp)))
    const b = motor(s); b.m.porneste()
    expect(await reiaExpedieri({ motor: b.m, uid: U1, caches: cs, locks: null, acum: T + 86400000 }))
      .toEqual({ expirate: [{ id: ID_A, chatId: B, trimis: T, ramase: 3 }] })
    await asteapta()
    expect(cs.depozite()).toEqual([])
    expect(s.chat_messages).toHaveLength(0)
    expect(textExpirata({ trimis: T, numeChat: 'Birou test', ramase: 3 }))
      .toBe('Partajarea din 28.12, 14:05 în „Birou test” nu s-a putut trimite în 24 de ore (3 elemente) și s-a șters de pe telefon. Verifică în conversație ce a ajuns și partajează din nou ce lipsește.')
    // aceeași expediere, cu 1 ms înainte de termen: se reia și ajunge
    const cs2 = cachesFals()
    const exp2 = await partajare(cs2, { chatId: B, trimis: T })
    await (await cs2.open(PARTAJARE_DEPOZIT + ID_A)).put(PARTAJARE_CHEIE_EXPEDIERE, new Response(JSON.stringify(exp2)))
    expect(await reiaExpedieri({ motor: b.m, uid: U1, caches: cs2, locks: null, acum: T + 86400000 - 1 })).toEqual({ expirate: [] })
    await pana(() => cs2.depozite().length === 0)
    expect(alemele(s)).toEqual(ASTEPTATE)
  })
})
