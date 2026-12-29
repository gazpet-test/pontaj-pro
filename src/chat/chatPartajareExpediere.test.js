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
import { cachesFals, depune, ID_A, ID_B } from './partajareFals.testutil.js'
import {
  expediereNoua, ruleazaExpediere, reiaExpedieri, citestePartajare, numaraExpedieri, textExpirata, clientIdPartajare, renuntaPartajare,
  aboneazaExpirari, lacatPartajare, PARTAJARE_CHEIE_EXPEDIERE, PARTAJARE_DEPOZIT,
} from './chatPartajare.js'
import { citesteCoada } from './chatLogica.js'

// ceasul unei „file”: timpul (acum) se mută de mână; la ruleaza() pornesc temporizările ajunse la scadență și intervalele (o rundă)
function ceasManual() {
  let n = 0, t = null
  const timp = new Map(), interv = new Map()
  const acum = () => (t == null ? Date.now() : t)
  return {
    acum,
    seteaza: x => { t = x },
    setTimeout: (f, ms) => { const id = ++n; timp.set(id, { f, la: acum() + (Number(ms) || 0) }); return id },
    clearTimeout: id => { timp.delete(id) },
    setInterval: f => { const id = ++n; interv.set(id, f); return id },
    clearInterval: id => { interv.delete(id) },
    ruleaza: () => {
      const x = [...timp].filter(([, o]) => o.la <= acum())
      x.forEach(([id]) => timp.delete(id))
      x.forEach(([, o]) => o.f())
      ;[...interv.values()].forEach(f => f())
    },
  }
}
/** timpul „trece” câte o secundă (temporizările scadente și intervalele rulează) până la cond() */
async function avanseaza(ceas, cond, max = 90) {
  for (let i = 0; i < max; i++) { if (await cond()) return; ceas.seteaza(ceas.acum() + 1000); ceas.ruleaza(); await asteapta(3) }
  throw new Error('condiția nu s-a îndeplinit')
}
const motoare = []
afterEach(() => { motoare.splice(0).forEach(m => m.opreste()) })
function motor(s, { uid = U1, stocare = stocareMemorie(), locks = null, onLine = true, timeoutMs = 99999 } = {}) {
  const mediu = mediuFals({ locks, onLine })
  const ceas = ceasManual()
  const m = creeazaMotorChat({ client: clientDoc(s, uid), userId: uid, mediu: { ...mediu, ...ceas, stocare, timeoutMs, xhr: xhrFals(s, uid) } })
  motoare.push(m)
  return { m, mediu, ceas, stocare }
}
/** anunțurile de expirare primite de ecranul unei file (aboneazaExpirari) */
function anunturi(m) { const l = []; aboneazaExpirari(m, x => l.push(x)); return l }
const DUPA_24H = 86400000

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
    const cs = cachesFals(); const stocare = stocareMemorie(); const locks = lacateComune()
    const exp = await partajare(cs, { chatId: B })
    s.offline = true
    const a = motor(s, { stocare, locks })
    let inscris = null
    const p = ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, noua: exp, caches: cs, locks, laInscriere: x => { inscris = x } })
    await pana(() => inscris)
    expect(inscris).toEqual({ chatId: B, picate: {}, eroareText: null })
    await asteapta()
    expect(s.chat_messages).toHaveLength(0)
    expect(await expedierea(cs)).toMatchObject({ cont: U1, chatId: B, text: { cid: K_TEXT, continut: 'Vezi devizul' }, gata: {} })
    // fila se închide: fișierele din memoria ei se pierd, depozitul rămâne
    a.m.opreste()
    expect(await p).toBe('oprit')
    expect(cs.depozite()).toEqual([PARTAJARE_DEPOZIT + ID_A])
    const b = motor(s, { stocare, locks }); b.m.porneste()
    expect(await reiaExpedieri({ motor: b.m, uid: U1, caches: cs, locks })).toEqual({ pornite: [ID_A] })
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
    const cs = cachesFals(); const stocare = stocareMemorie(); const locks = lacateComune()
    const exp = await partajare(cs, { chatId: B, text: '' })
    s.incarcareMod = 'blocat'                                    // încărcarea documentului stă (legătură agățată)
    s.fisiere.set(`${B}/${K_JPG}.jpg`, { proprietar: U1, marime: 10 })   // poza ajunsese în Storage, mesajul ei nu
    const a = motor(s, { stocare })
    let inscris = null
    const p = ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, noua: exp, caches: cs, locks, laInscriere: x => { inscris = x } })
    await pana(() => inscris && s.xhr.length === 1)
    await pana(() => s.chat_messages.some(m => m.imagine_path))   // poza: 409 „există” = încărcată, apoi mesajul
    s.docFisiere.set(`${B}/${K_PDF}.pdf`, { proprietar: U1, marime: 73, mime: 'application/pdf' })   // octeții ajunseseră înainte de reîncărcare
    a.m.opreste()
    expect(await p).toBe('oprit')
    s.incarcareMod = 'ok'
    const b = motor(s, { stocare }); b.m.porneste()
    await reiaExpedieri({ motor: b.m, uid: U1, caches: cs, locks })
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
    await reiaExpedieri({ motor: b.m, uid: U1, caches: cs, locks: lacateComune() })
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

  it('FĂRĂ Web Locks: două file cu aceeași partajare, conversații diferite, intercalate (A citește, B citește, A scrie, B scrie) → nimic scris, nimic trimis, depozitul rămâne', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat(); const B = s.adaugaChat()
    const cs = cachesFals(); const stocare = stocareMemorie()
    const e1 = await partajare(cs, { chatId: B })
    const e2 = await expediereNoua(ID_A, { uid: U1, chatId: A, text: 'Vezi devizul', fisiere: [{ n: 0, fel: 'document' }, { n: 1, fel: 'poza' }] })
    const a = motor(s, { stocare }), b = motor(s, { stocare })
    // intercalarea exactă: ambele pornesc înainte ca vreuna să fi scris ceva (fără lacăt, „prima scriere câștigă” nu se poate garanta)
    const rez = await Promise.all([
      ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, noua: e1, caches: cs, locks: null, laInscriere: () => { throw new Error('nu trebuia înscris') } }),
      ruleazaExpediere({ motor: b.m, uid: U1, id: ID_A, noua: e2, caches: cs, locks: null, laInscriere: () => { throw new Error('nu trebuia înscris') } }),
    ])
    expect(rez).toEqual(['fara_lacat', 'fara_lacat'])
    await asteapta()
    expect(s.chat_messages).toHaveLength(0)
    expect(s.xhr).toHaveLength(0)
    expect(await expedierea(cs)).toBeNull()                               // nimic scris în depozit
    expect(cs.depozite()).toEqual([PARTAJARE_DEPOZIT + ID_A])            // depozitul rămâne (alegerea se poate face pe un Chrome actualizat)
    for (const x of [a, b]) expect([x.m.stare().coada, x.m.stare().imagini, x.m.stare().documente]).toEqual([[], [], []])
    // reluarea și Renunță, tot fără lacăt: nimic trimis, nimic șters (și o expediere deja scrisă, chiar expirată, rămâne neatinsă)
    await (await cs.open(PARTAJARE_DEPOZIT + ID_A)).put(PARTAJARE_CHEIE_EXPEDIERE, new Response(JSON.stringify({ ...e1, trimis: Date.now() - 2 * DUPA_24H })))
    const ana = anunturi(a.m)
    expect(await reiaExpedieri({ motor: a.m, uid: U1, caches: cs, locks: null })).toEqual({ pornite: [] })
    expect(await ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, caches: cs, locks: null })).toBe('fara_lacat')
    expect(await renuntaPartajare(ID_A, { caches: cs, locks: null })).toBe('fara_lacat')
    await asteapta()
    expect([s.chat_messages.length, cs.depozite().length, ana.length]).toEqual([0, 1, 0])
    expect((await expedierea(cs)).gata).toEqual({})
  })

  it('cererea lacătului aruncă înainte să pornească funcția (pe loc sau după o așteptare): „fara_lacat”, nimic scris / trimis / șters', async () => {
    const s = cuDocumente(serverFals()); const B = s.adaugaChat()
    const cs = cachesFals()
    const exp = await partajare(cs, { chatId: B })
    const a = motor(s)
    const peLoc = { request: () => { throw new Error('SecurityError: lacătele nu sunt disponibile') } }
    const amanat = { request: async () => { await asteapta(1); throw new Error('AbortError') } }
    for (const locks of [peLoc, amanat]) {
      expect(await ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, noua: exp, caches: cs, locks })).toBe('fara_lacat')
      expect(await renuntaPartajare(ID_A, { caches: cs, locks })).toBe('fara_lacat')
      expect(await expedierea(cs)).toBeNull()
    }
    await (await cs.open(PARTAJARE_DEPOZIT + ID_A)).put(PARTAJARE_CHEIE_EXPEDIERE, new Response(JSON.stringify(exp)))
    for (const locks of [peLoc, amanat]) {
      expect(await ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, caches: cs, locks })).toBe('fara_lacat')     // reluarea
      await reiaExpedieri({ motor: a.m, uid: U1, caches: cs, locks })
    }
    await asteapta()
    expect([s.chat_messages.length, s.xhr.length, cs.depozite().length]).toEqual([0, 0, 1])
    expect([a.m.stare().coada, a.m.stare().imagini, a.m.stare().documente]).toEqual([[], [], []])
    // eroarea DIN funcție (lacătul era luat) nu se ascunde sub „fara_lacat”
    const dinFunctie = { request: async (n, o, f) => { await f({ name: n }); throw new Error('după pornire') } }
    expect(await ruleazaExpediere({ motor: a.m, uid: U1, id: ID_B, caches: cs, locks: dinFunctie })).toBe('eroare')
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
    const locks = lacateComune()
    expect(await reiaExpedieri({ motor: b.m, uid: U2, caches: cs, locks })).toEqual({ pornite: [] })
    expect(await ruleazaExpediere({ motor: b.m, uid: U2, id: ID_A, caches: cs, locks })).toBe('lipsa')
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
    const locks = lacateComune(), an = anunturi(b.m)
    b.ceas.seteaza(T + DUPA_24H)
    expect(await reiaExpedieri({ motor: b.m, uid: U1, caches: cs, locks, ceas: b.ceas })).toEqual({ pornite: [ID_A] })
    // nimic din motor, nimic pe server: fiecare cheie căutată pe server, negăsită → sigur netrimis
    await pana(() => an.length === 1)
    expect(an).toEqual([{ id: ID_A, chatId: B, trimis: T, ramase: 3 }])
    expect(cs.depozite()).toEqual([])
    await asteapta()
    expect(s.chat_messages).toHaveLength(0)
    expect(textExpirata({ trimis: T, numeChat: 'Birou test', ramase: 3 }))
      .toBe('Partajarea din 28.12, 14:05 în „Birou test” nu a fost confirmată în 24 de ore (3 elemente) și s-a șters de pe telefon. S-ar putea ca unele să fi ajuns totuși: verifică în conversație înainte să partajezi din nou.')
    // aceeași expediere, cu 1 ms înainte de termen: se reia și ajunge
    const cs2 = cachesFals()
    const exp2 = await partajare(cs2, { chatId: B, trimis: T })
    await (await cs2.open(PARTAJARE_DEPOZIT + ID_A)).put(PARTAJARE_CHEIE_EXPEDIERE, new Response(JSON.stringify(exp2)))
    b.ceas.seteaza(T + DUPA_24H - 1)
    await reiaExpedieri({ motor: b.m, uid: U1, caches: cs2, locks, ceas: b.ceas })
    await pana(() => cs2.depozite().length === 0)
    expect(alemele(s)).toEqual(ASTEPTATE)
    expect(an).toHaveLength(1)
  })
})

// P2-2: la 24 de ore elementele netrimise se RETRAG din motor înainte ca depozitul să se șteargă; „nu s-a trimis” doar pentru ce sigur
// nu mai poate pleca. Motorul REAL, serverul fals; „fără internet” = serverul nu răspunde ȘI telefonul știe că e offline (navigator.onLine).
describe('expirarea după 24 de ore: ce se anunță „netrimis” sigur nu mai pleacă', () => {
  const T = Date.UTC(2026, 11, 28, 8, 0, 0)
  const fisiere2 = [{ n: 0, fel: 'document' }, { n: 1, fel: 'poza' }]
  const goale = m => [m.stare().coada, m.stare().imagini, m.stare().documente]

  it('fără internet la Trimite, fila rămâne deschisă peste 24 h (fără reîncărcare), apoi fereastra și internetul revin: nimic nu pleacă, anunț cu 3; aceeași partajare făcută din nou ajunge o dată', async () => {
    const s = cuDocumente(serverFals()); const B = s.adaugaChat()
    const cs = cachesFals(); const locks = lacateComune()
    const exp = await partajare(cs, { chatId: B, trimis: T })
    s.offline = true
    const a = motor(s, { locks, onLine: false }); a.m.porneste(); a.ceas.seteaza(T)
    const an = anunturi(a.m)
    let inscris = null
    const p = ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, noua: exp, caches: cs, locks, ceas: a.ceas, laInscriere: x => { inscris = x } })
    await pana(() => inscris)
    expect(goale(a.m).map(l => l.length)).toEqual([1, 1, 1])          // text, poză, document: în motor, în așteptare
    // 1 ms înainte de termen: nimic nu se atinge
    a.ceas.seteaza(T + DUPA_24H - 1); a.ceas.ruleaza(); await asteapta()
    expect([an.length, cs.depozite().length]).toEqual([0, 1])
    // la termen, cu fila deschisă: retragerea din motor, apoi ștergerea depozitului și anunțul
    a.ceas.seteaza(T + DUPA_24H)
    await avanseaza(a.ceas, () => an.length === 1)
    expect(await p).toBe('expirat')
    expect(an).toEqual([{ id: ID_A, chatId: B, trimis: T, ramase: 3 }])
    expect(goale(a.m)).toEqual([[], [], []])
    expect(citesteCoada(a.stocare, U1)).toEqual([])                     // și din coada comună a filelor (localStorage)
    expect(cs.depozite()).toEqual([])
    // fereastra și internetul revin: nimic nu pleacă
    s.offline = false; a.mediu.navigatorul.onLine = true
    a.mediu.fereastra.dispatchEvent(new Event('focus')); a.mediu.fereastra.dispatchEvent(new Event('online'))
    expect(await reiaExpedieri({ motor: a.m, uid: U1, caches: cs, locks, ceas: a.ceas })).toEqual({ pornite: [] })
    await avanseaza(a.ceas, () => true); a.ceas.ruleaza(); await asteapta()
    expect(s.chat_messages).toHaveLength(0)
    expect(s.xhr).toHaveLength(0)
    expect(an).toHaveLength(1)
    // omul partajează din nou aceleași fișiere (partajare nouă): ajung o singură dată, nimic din cea veche
    await depune(cs, { id: ID_B, cont: U1, fisiere: [pdfFals('Deviz.pdf'), jpg()] })
    const exp2 = await expediereNoua(ID_B, { uid: U1, chatId: B, text: 'Vezi devizul', fisiere: fisiere2, acum: T + DUPA_24H })
    expect(await ruleazaExpediere({ motor: a.m, uid: U1, id: ID_B, noua: exp2, caches: cs, locks, ceas: a.ceas })).toBe('gata')
    expect(alemele(s)).toEqual([[cheie(ID_B, 'text'), 'Vezi devizul'], [cheie(ID_B, 'f/0'), AGRAFA + 'Deviz.pdf'], [cheie(ID_B, 'f/1'), 'poza']].sort())
    expect(s.chat_documente).toHaveLength(1)
  })

  it('după reîncărcare (textul stă în coada comună din localStorage): expirarea îl scoate de acolo; internetul revine → nimic nu pleacă, anunțul abia când serverul confirmă că nimic n-a ajuns', async () => {
    const s = cuDocumente(serverFals()); const B = s.adaugaChat()
    const cs = cachesFals(); const locks = lacateComune(); const stocare = stocareMemorie()
    const exp = await partajare(cs, { chatId: B, trimis: T })
    s.offline = true
    const a = motor(s, { stocare, locks, onLine: false }); a.m.porneste(); a.ceas.seteaza(T)
    let inscris = null
    const p = ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, noua: exp, caches: cs, locks, ceas: a.ceas, laInscriere: x => { inscris = x } })
    await pana(() => inscris)
    a.m.opreste(); a.ceas.ruleaza()                                      // fila se închide (poza și documentul din memoria ei se pierd)
    expect(await p).toBe('oprit')
    expect(citesteCoada(stocare, U1).map(x => x.client_id)).toEqual([K_TEXT])
    // redeschisă după 24 h, tot fără internet
    const b = motor(s, { stocare, locks, onLine: false }); b.m.porneste(); b.ceas.seteaza(T + DUPA_24H + 5000)
    const an = anunturi(b.m)
    await reiaExpedieri({ motor: b.m, uid: U1, caches: cs, locks, ceas: b.ceas })
    await avanseaza(b.ceas, () => citesteCoada(stocare, U1).length === 0)   // textul, sigur neplecat (nicio încercare), scos din coadă
    b.ceas.ruleaza(); await asteapta()
    // poza și documentul nu mai sunt în niciun motor; dacă ajunseseră pe server nu se poate afla fără internet → nimic anunțat încă
    expect([an.length, cs.depozite().length]).toEqual([0, 1])
    s.offline = false; b.mediu.navigatorul.onLine = true
    b.mediu.fereastra.dispatchEvent(new Event('online'))
    await avanseaza(b.ceas, () => an.length === 1)
    expect(an).toEqual([{ id: ID_A, chatId: B, trimis: T, ramase: 3 }])
    expect(cs.depozite()).toEqual([])
    await avanseaza(b.ceas, () => true); b.ceas.ruleaza(); await asteapta()
    expect(s.chat_messages).toHaveLength(0)
  })

  it('un element în zbor exact la termen: nu e anunțat ca netrimis, nu se abandonează și ajunge O dată; ce nu plecase se retrage și se anunță', async () => {
    const s = cuDocumente(serverFals()); const B = s.adaugaChat()
    const cs = cachesFals(); const locks = lacateComune()
    const exp = await partajare(cs, { chatId: B, trimis: T })
    const elibereaza = s.opreste('chat_messages:insert')                // cererea textului pleacă și stă pe drum
    const a = motor(s, { locks, timeoutMs: 3 * DUPA_24H }); a.m.porneste(); a.ceas.seteaza(T)   // (cererea nu expiră în test)
    const an = anunturi(a.m)
    s.refuzDoc = { code: '42501', message: 'CHAT_DOC_INTERZIS' }          // documentul (firul lui) e refuzat sigur de server: e al omului
    const p = ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, noua: exp, caches: cs, locks, ceas: a.ceas })
    // textul pleacă și stă pe drum; poza așteaptă în spatele textului (neplecată)
    await pana(() => s.cereri.some(c => c.tabel === 'chat_messages' && c.op === 'insert') && a.m.stare().documente[0]?.stare === 'esuat')
    expect(a.m.stare().imagini.map(x => [x.client_id, x.incercari])).toEqual([[K_JPG, 0]])
    a.ceas.seteaza(T + DUPA_24H)
    // poza se retrage; textul e în zbor: se așteaptă (nu se anunță nimic, depozitul rămâne)
    await avanseaza(a.ceas, () => a.m.stare().imagini.length === 0)
    a.ceas.ruleaza(); await asteapta()
    expect([an.length, cs.depozite().length]).toEqual([0, 1])
    expect(citesteCoada(a.stocare, U1).map(x => x.client_id)).toEqual([K_TEXT])
    elibereaza()
    await avanseaza(a.ceas, () => an.length === 1)
    expect(await p).toBe('expirat')
    // doar poza: textul a ajuns, iar documentul refuzat sigur stă în conversație cu motivul lui (Reîncearcă / Șterge): nu se numără
    expect(an).toEqual([{ id: ID_A, chatId: B, trimis: T, ramase: 1 }])
    expect(alemele(s)).toEqual([[K_TEXT, 'Vezi devizul']])
    expect(a.m.stare().documente.map(x => [x.client_id, x.stare])).toEqual([[K_PDF, 'esuat']])
    expect(cs.depozite()).toEqual([])
    await avanseaza(a.ceas, () => true); a.ceas.ruleaza(); await asteapta()
    expect([s.chat_messages.length, s.chat_documente.length, s.fisiere.size]).toEqual([1, 0, 0])
  })

  it('o poză cu cererea de mesaj pornită și răspuns pierdut, la termen: „necunoscut”, nu se scoate și nu se anunță; reluarea cu aceeași cheie o lămurește (ajunsese) → nimic de anunțat', async () => {
    const s = cuDocumente(serverFals()); const B = s.adaugaChat()
    const cs = cachesFals(); const locks = lacateComune()
    await depune(cs, { id: ID_A, cont: U1, fisiere: [jpg()] })
    const exp = await expediereNoua(ID_A, { uid: U1, chatId: B, fisiere: [{ n: 0, fel: 'poza' }], acum: T })
    s.pierdeConfirmari = 1                                               // mesajul pozei se scrie, răspunsul se pierde
    const a = motor(s, { locks }); a.m.porneste(); a.ceas.seteaza(T)
    const an = anunturi(a.m)
    const p = ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, noua: exp, caches: cs, locks, ceas: a.ceas })
    const K = cheie(ID_A, 'f/0')
    await pana(() => s.chat_messages.length === 1 && a.m.stare().imagini[0]?.mesajIncercat === true && a.m.stare().imagini[0]?.stare === 'asteptare')
    await asteapta()                                                     // răspunsul pierdut a ajuns la motor (cererea nu mai e în zbor)
    expect(await a.m.retrage(K, 'poza')).toBe('necunoscut')              // direct: cererea de mesaj a plecat, rezultatul nu se știe
    a.ceas.seteaza(T + DUPA_24H)
    await avanseaza(a.ceas, () => an.length === 0 && cs.depozite().length === 0)
    expect(await p).toBe('expirat')
    expect(an).toEqual([])
    expect(s.chat_messages.map(m => m.client_id)).toEqual([K])           // o singură dată
  })

  it('motor.retrage, direct, pe fiecare fel de element: retras doar ce n-a plecat; în zbor / necunoscut rămân; pe server = ieșit; refuzul sigur = al omului', async () => {
    const s = cuDocumente(serverFals()); const B = s.adaugaChat(); const strain = s.adaugaChat({ members: [U2] })
    const locks = lacateComune()
    const k = n => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
    // fără internet: nicio cerere n-a plecat → retras (și nu mai pleacă la revenirea internetului)
    const off = motor(s, { locks, onLine: false }); off.m.porneste()
    expect(off.m.trimiteText(B, 'unu', { clientId: k(1) }).ok).toBe(true)
    expect(off.m.trimiteImagine(B, jpg(), '', { clientId: k(2) }).ok).toBe(true)
    expect((await off.m.trimiteDocument(B, pdfFals('Unu.pdf'), { clientId: k(3) })).ok).toBe(true)
    await asteapta()
    expect([await off.m.retrage(k(1), 'text'), await off.m.retrage(k(2), 'poza'), await off.m.retrage(k(3), 'document')]).toEqual(['retras', 'retras', 'retras'])
    expect(goale(off.m)).toEqual([[], [], []])
    off.mediu.navigatorul.onLine = true; off.mediu.fereastra.dispatchEvent(new Event('online'))
    await avanseaza(off.ceas, () => true); off.ceas.ruleaza(); await asteapta()
    expect(s.chat_messages).toHaveLength(0)
    // cereri cu rezultat neștiut (scrise, răspuns pierdut) → necunoscut; cerere pe drum → în zbor; refuz sigur → refuzat
    const on = motor(s, { locks }); on.m.porneste()
    s.realtimeOprit = true                                               // fără Realtime: nimic nu lămurește singur răspunsurile pierdute
    s.pierdeConfirmari = 1
    // (fiecare verificat înainte de următoarea trimitere: orice golire nouă a cozii le reia cu aceeași cheie și le lămurește)
    expect(on.m.trimiteText(B, 'doi', { clientId: k(4) }).ok).toBe(true)
    await pana(() => s.chat_messages.length === 1); await asteapta()
    expect(await on.m.retrage(k(4), 'text')).toBe('necunoscut')
    expect(citesteCoada(on.stocare, U1).map(x => [x.client_id, x.incercari])).toEqual([[k(4), 1]])     // nescos
    s.pierdeRaspunsDoc = 1
    expect((await on.m.trimiteDocument(B, pdfFals('Doi.pdf'), { clientId: k(5) })).ok).toBe(true)
    await pana(() => s.chat_documente.length === 1); await asteapta()
    expect(await on.m.retrage(k(5), 'document')).toBe('necunoscut')
    expect(on.m.stare().documente.map(x => [x.client_id, x.rpcNecunoscut])).toEqual([[k(5), true]])
    expect(on.m.trimiteText(strain, 'trei', { clientId: k(6) }).ok).toBe(true)          // nu e membru: refuz sigur (nimic scris)
    await pana(() => citesteCoada(on.stocare, U1).some(x => x.client_id === k(6) && x.stare === 'esuat'))
    expect(await on.m.retrage(k(6), 'text')).toBe('refuzat')
    const elib = s.opreste('storage')
    expect(on.m.trimiteImagine(B, jpg(), '', { clientId: k(7) }).ok).toBe(true)
    await pana(() => on.m.stare().imagini[0]?.incercari === 1)
    expect(await on.m.retrage(k(7), 'poza')).toBe('in_zbor')
    expect(on.m.stare().imagini.map(x => x.client_id)).toEqual([k(7)])
    elib()
    // după lămurire (aceeași cheie): ieșite
    await avanseaza(on.ceas, () => citesteCoada(on.stocare, U1).every(x => x.client_id !== k(4)) && !on.m.stare().documente.length && !on.m.stare().imagini.length)
    expect([await on.m.retrage(k(4), 'text'), await on.m.retrage(k(5), 'document'), await on.m.retrage(k(7), 'poza')]).toEqual(['iesit', 'iesit', 'iesit'])
    expect(s.chat_messages.filter(m => [k(4), k(5), k(7)].includes(m.client_id))).toHaveLength(3)
    // documentul în încărcare: în zbor
    s.incarcareMod = 'blocat'
    expect((await on.m.trimiteDocument(B, pdfFals('Trei.pdf'), { clientId: k(10) })).ok).toBe(true)
    await pana(() => on.m.stare().documente[0]?.faza === 'incarcare')
    expect(await on.m.retrage(k(10), 'document')).toBe('in_zbor')
    expect(on.m.stare().documente.map(x => x.client_id)).toEqual([k(10)])
    // textul în coada comună, cu lacătul cozii ținut de altă filă (care poate fi chiar în pragul trimiterii): în zbor, nescos
    const off2 = motor(s, { locks, onLine: false })
    expect(off2.m.trimiteText(B, 'patru', { clientId: k(11) }).ok).toBe(true)
    await asteapta()
    let elibCoada
    const tinut = locks.request('gazpet_chat_lacat:' + U1, {}, () => new Promise(r => { elibCoada = r }))
    expect(await off2.m.retrage(k(11), 'text')).toBe('in_zbor')
    expect(citesteCoada(off2.stocare, U1).map(x => x.client_id)).toEqual([k(11)])
    elibCoada(); await tinut
    expect(await off2.m.retrage(k(11), 'text')).toBe('retras')
    // elementul pe care motorul nu-l mai are: căutat pe server după cheie
    s.adaugaMesaj({ chat_id: B, sender_id: U1, content: 'de demult', client_id: k(8) })
    expect([await on.m.retrage(k(8), 'text'), await on.m.retrage(k(9), 'poza'), await on.m.retrage('nu-e-cheie', 'text')]).toEqual(['iesit', 'retras', 'necunoscut'])
    s.offline = true
    expect(await on.m.retrage(k(9), 'document')).toBe('necunoscut')     // serverul nu răspunde: nu se știe
  })

  it('altă filă ține lacătul partajării la termen: nimic atins acum și nimic anunțat; după ce îl eliberează, expirarea se face o dată', async () => {
    const s = cuDocumente(serverFals()); const B = s.adaugaChat()
    const cs = cachesFals(); const locks = lacateComune(); const stocare = stocareMemorie()
    const exp = await partajare(cs, { chatId: B, trimis: T })
    s.offline = true
    // fila A: Trimite fără internet; își ține lacătul cât așteaptă confirmările
    const a = motor(s, { stocare, locks, onLine: false }); a.m.porneste(); a.ceas.seteaza(T)
    let inscris = null
    const pa = ruleazaExpediere({ motor: a.m, uid: U1, id: ID_A, noua: exp, caches: cs, locks, ceas: a.ceas, laInscriere: x => { inscris = x } })
    await pana(() => inscris)
    s.offline = false                                                    // serverul răspunde, dar ambele telefoane-file se cred offline
    // fila B, deschisă după termen
    const b = motor(s, { stocare, locks, onLine: false }); b.m.porneste(); b.ceas.seteaza(T + DUPA_24H + 1)
    const anB = anunturi(b.m)
    expect(await reiaExpedieri({ motor: b.m, uid: U1, caches: cs, locks, ceas: b.ceas })).toEqual({ pornite: [ID_A] })
    await asteapta()
    expect(citesteCoada(stocare, U1).map(x => x.client_id)).toEqual([K_TEXT])   // coada neatinsă
    expect([anB.length, cs.depozite().length]).toEqual([0, 1])
    expect((await expedierea(cs)).gata).toEqual({})
    // fila A se închide (lacătul se eliberează); B reîncearcă mai târziu și expiră
    a.m.opreste(); a.ceas.ruleaza()
    expect(await pa).toBe('oprit')
    await avanseaza(b.ceas, () => anB.length === 1)
    expect(anB).toEqual([{ id: ID_A, chatId: B, trimis: T, ramase: 3 }])
    expect(citesteCoada(stocare, U1)).toEqual([])
    expect(cs.depozite()).toEqual([])
    await avanseaza(b.ceas, () => true); b.ceas.ruleaza(); await asteapta()
    expect([s.chat_messages.length, anB.length]).toEqual([0, 1])
  })
})
