// Motorul chat-ului, RĂSPUNSUL LA UN MESAJ, pe serverul FALS (date inventate, fără rețea): chatFals.testutil.js are cheia străină a
// citatului ca în baza reală (20270312a: (chat_id, reply_to_id) → (chat_id, id), verificată după unicitatea cheii, 23503; ștergerea
// definitivă = SET NULL), chatDocumenteFals.testutil.js are fn_chatdoc_trimite cu p_reply_to_id (amprenta cererii include citatul).
// Valorile așteptate vin din rândurile serverului fals, nu din motor.
import { describe, it, expect, afterEach } from 'vitest'
import { creeazaMotorChat, stocareMemorie } from './chatMotor.js'
import { citesteCoada, cheieElement } from './chatLogica.js'
import { serverFals, mediuFals, asteapta, pana, U1, U2 } from './chatFals.testutil.js'
import { cuDocumente, clientDoc, xhrFals, pdfFals as pdf } from './chatDocumenteFals.testutil.js'

function ceasManual() {
  let n = 0
  const t = new Map()
  return {
    setTimeout: (f, ms) => { const id = ++n; t.set(id, { f, ms }); return id },
    clearTimeout: id => { t.delete(id) },
    setInterval: () => ++n, clearInterval: () => {},
    ruleaza: () => { const de = [...t.entries()].filter(([, x]) => x.ms !== 99999); de.forEach(([id]) => t.delete(id)); de.forEach(([, x]) => x.f()); return de.length },
  }
}
const motoare = []
afterEach(() => { motoare.splice(0).forEach(m => m.opreste()) })
let nUuid = 0
const uuidTest = () => `00000000-0000-4000-a100-${String(++nUuid).padStart(12, '0')}`
function motor(s, { uid = U1, ceas = ceasManual(), stocare = stocareMemorie() } = {}) {
  const m = creeazaMotorChat({ client: clientDoc(s, uid), userId: uid, mediu: { ...mediuFals(), stocare, uuid: uuidTest, timeoutMs: 99999, xhr: xhrFals(s, uid), ...ceas } })
  motoare.push(m)
  return { m, ceas, stocare }
}
const poza = (nume = 'p.png') => new File([new Uint8Array([0x89, 0x50, 0x4E, 0x47, 1, 2, 3])], nume, { type: 'image/png' })
const randCu = (s, cid) => s.chat_messages.filter(x => x.client_id === cid)

describe('răspuns la text: reply_to_id pe rândul nou, păstrat în coada persistentă', () => {
  it('textul pleacă cu reply_to_id; elementul din coadă îl are până la confirmare', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat()
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'unde e excavatorul?' })
    const { m, stocare } = motor(s)
    await m.deschideConversatie(A)
    s.offline = true                                                  // întâi doar în coadă
    const r = m.trimiteText(A, 'la depozit', { raspunsLa: orig.id })
    expect(r.ok).toBe(true)
    expect(citesteCoada(stocare, U1)[0]).toMatchObject({ client_id: r.client_id, reply_to_id: orig.id })
    s.offline = false
    m.golesteCoada()
    await pana(() => m.stare().coada.length === 0)
    expect(randCu(s, r.client_id)).toHaveLength(1)
    expect(randCu(s, r.client_id)[0].reply_to_id).toBe(orig.id)
    expect(m.stare().conv.mesaje.find(x => x.client_id === r.client_id).reply_to_id).toBe(orig.id)
  })

  it('confirmare pierdută: reîncercarea cu ACEEAȘI cheie = același răspuns, o singură dată în bază', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat()
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'întrebare' })
    const { m, ceas } = motor(s)
    await m.deschideConversatie(A)
    s.pierdeConfirmari = 1
    s.realtimeOprit = true
    const r = m.trimiteText(A, 'răspuns', { raspunsLa: orig.id })
    await asteapta()
    expect(m.stare().coada[0]).toMatchObject({ stare: 'asteptare', reply_to_id: orig.id, incercari: 1 })
    ceas.ruleaza()
    await pana(() => m.stare().coada.length === 0)
    expect(randCu(s, r.client_id)).toHaveLength(1)
    expect(randCu(s, r.client_id)[0].reply_to_id).toBe(orig.id)
  })

  it('un element VECHI din coadă, fără câmpul reply_to_id, merge ca până acum (cererea nu are câmpul)', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat()
    const stocare = stocareMemorie()
    const cid = '00000000-0000-4000-a1ff-000000000001'
    stocare.setItem(cheieElement(U1, cid), JSON.stringify({ client_id: cid, chat_id: A, content: 'din coada veche', creat_local: '2026-12-20T08:00:00.000Z', stare: 'asteptare', incercari: 0 }))
    const { m } = motor(s, { stocare })
    await m.deschideConversatie(A)
    m.golesteCoada()
    await pana(() => randCu(s, cid).length === 1)
    const ins = s.cereri.filter(q => q.tabel === 'chat_messages' && q.op === 'insert')
    expect(ins).toHaveLength(1)
    expect('reply_to_id' in ins[0].rand).toBe(false)
    expect(randCu(s, cid)[0].reply_to_id).toBeNull()
  })

  it('o valoare stricată a câmpului în stocare nu se trimite (nici ca citat greșit)', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat()
    const stocare = stocareMemorie()
    const cid = '00000000-0000-4000-a1ff-000000000002'
    stocare.setItem(cheieElement(U1, cid), JSON.stringify({ client_id: cid, chat_id: A, content: 'x', creat_local: '2026-12-20T08:00:00.000Z', stare: 'asteptare', incercari: 0, reply_to_id: '5; drop' }))
    const { m } = motor(s, { stocare })
    await m.deschideConversatie(A)
    m.golesteCoada()
    await asteapta()
    expect(s.cereri.filter(q => q.tabel === 'chat_messages' && q.op === 'insert')).toHaveLength(0)
  })
})

describe('doar la un mesaj confirmat de server, din aceeași conversație', () => {
  it('refuz (nimic în coadă) pentru: alt chat, mesaj neîncărcat / inexistent, mesaj încă în coadă, conversație nedeschisă', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat(); const B = s.adaugaChat()
    const dinB = s.adaugaMesaj({ chat_id: B, sender_id: U2, content: 'în B' })
    const { m, stocare } = motor(s)
    await m.deschideConversatie(A)
    s.offline = true
    const local = m.trimiteText(A, 'încă netrimis')
    for (const raspunsLa of [dinB.id, 999999, 'loc:' + local.client_id, -3, 1.5]) {
      const r = m.trimiteText(A, 'răspuns', { raspunsLa })
      expect(r.ok).toBe(false)
      expect(r.motiv).toMatch(/doar la un mesaj trimis din această conversație/)
    }
    expect(m.trimiteText(B, 'în B', { raspunsLa: dinB.id }).ok).toBe(false)        // B nu e deschisă
    expect(m.trimiteImagine(A, poza(), '', { raspunsLa: dinB.id }).ok).toBe(false)
    expect((await m.trimiteDocument(A, pdf(), { raspunsLa: dinB.id })).ok).toBe(false)
    expect(citesteCoada(stocare, U1).map(x => x.content)).toEqual(['încă netrimis'])
    expect(m.stare().imagini).toHaveLength(0)
    expect(m.stare().documente).toHaveLength(0)
  })
  it('original șters (logic) înainte de trimitere: refuz; fără citat pleacă', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat()
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'de șters' })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    orig.deleted = true
    m._intern.laMesajModificat({ ...orig })
    expect(m.trimiteText(A, 'r', { raspunsLa: orig.id }).ok).toBe(false)
    expect(m.trimiteText(A, 'r').ok).toBe(true)
  })
})

describe('originalul dispare între timp: serverul refuză cheia străină (23503) → mesajul pleacă fără citat, o singură dată', () => {
  it('text: ACEEAȘI cheie, fără citat; încercarea refuzată nu contează', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat()
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'va fi șters' })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    s.offline = true
    const r = m.trimiteText(A, 'răspunsul meu', { raspunsLa: orig.id })
    expect(r.ok).toBe(true)
    s.stergeDefinitiv(orig.id)                                         // cât era în coadă
    s.offline = false
    m.golesteCoada()
    await pana(() => m.stare().coada.length === 0)
    const ins = s.cereri.filter(q => q.tabel === 'chat_messages' && q.op === 'insert')
    expect(ins.map(q => [q.rand.client_id, q.rand.reply_to_id ?? null])).toEqual([[r.client_id, orig.id], [r.client_id, null]])
    expect(randCu(s, r.client_id)).toHaveLength(1)
    expect(randCu(s, r.client_id)[0]).toMatchObject({ content: 'răspunsul meu', reply_to_id: null })
  })
  it('o încercare anterioară SCRISĂ (confirmare pierdută) + originalul șters apoi: reîncercarea dă 23505, nu dublează', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat()
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'întrebare' })
    const { m, ceas } = motor(s)
    await m.deschideConversatie(A)
    s.pierdeConfirmari = 1; s.realtimeOprit = true
    const r = m.trimiteText(A, 'r1', { raspunsLa: orig.id })
    await asteapta()
    expect(randCu(s, r.client_id)).toHaveLength(1)
    s.stergeDefinitiv(orig.id)                                         // SET NULL pe răspunsul deja scris
    ceas.ruleaza()
    await pana(() => m.stare().coada.length === 0)
    expect(randCu(s, r.client_id)).toHaveLength(1)
    expect(s.chat_messages.filter(x => x.content === 'r1')).toHaveLength(1)
  })
  it('poză: aceeași cale și cheie, fără citat, un singur mesaj', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat()
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'trimite o poză' })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    s.laCerere = q => { if (q.tabel === 'chat_messages' && q.op === 'insert' && q.rand.reply_to_id != null) s.stergeDefinitiv(orig.id) }
    const r = m.trimiteImagine(A, poza(), 'aici', { raspunsLa: orig.id })
    expect(r.ok).toBe(true)
    await pana(() => m.stare().imagini.length === 0)
    s.laCerere = null
    const rand = s.chat_messages.filter(x => x.client_id === r.client_id)
    expect(rand).toHaveLength(1)
    expect(rand[0]).toMatchObject({ imagine_path: `${A}/${r.client_id}.png`, reply_to_id: null, content: 'aici' })
  })
  it('poză cu originalul viu: reply_to_id pe rând', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat()
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'trimite o poză' })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    const r = m.trimiteImagine(A, poza(), '', { raspunsLa: orig.id })
    await pana(() => m.stare().imagini.length === 0)
    expect(randCu(s, r.client_id)[0].reply_to_id).toBe(orig.id)
  })
  it('document: fn_chatdoc_trimite primește p_reply_to_id; la 23503 se reapelează cu ACEEAȘI cheie, fără citat; un singur mesaj', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat()
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'trimite raportul' })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    // originalul dispare chiar înaintea primului apel al funcției
    const rpcVechi = s.rpc.push.bind(s.rpc)
    s.rpc.push = x => { if (x.fn === 'fn_chatdoc_trimite' && x.args.p_reply_to_id != null) s.stergeDefinitiv(orig.id); return rpcVechi(x) }
    const r = await m.trimiteDocument(A, pdf(), { raspunsLa: orig.id })
    expect(r.ok).toBe(true)
    await pana(() => m.stare().documente.length === 0)
    const apeluri = s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite')
    expect(apeluri.map(x => [x.args.p_client_id, x.args.p_reply_to_id ?? null])).toEqual([[r.client_id, orig.id], [r.client_id, null]])
    expect(randCu(s, r.client_id)).toHaveLength(1)
    expect(randCu(s, r.client_id)[0].reply_to_id).toBeNull()
  })
  it('document fără citat: apelul e exact cel de până acum (fără p_reply_to_id); cu citat viu: pe rând', async () => {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat()
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'q' })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    const r1 = await m.trimiteDocument(A, pdf('a.pdf'))
    await pana(() => m.stare().documente.length === 0)
    const r2 = await m.trimiteDocument(A, pdf('b.pdf'), { raspunsLa: orig.id })
    await pana(() => m.stare().documente.length === 0)
    const ap = s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite')
    expect(Object.keys(ap[0].args).sort()).toEqual(['p_cale', 'p_chat_id', 'p_client_id', 'p_nume'])
    expect(ap[1].args.p_reply_to_id).toBe(orig.id)
    expect(randCu(s, r1.client_id)[0].reply_to_id).toBeNull()
    expect(randCu(s, r2.client_id)[0].reply_to_id).toBe(orig.id)
  })
})

describe('citatele: originalele neîncărcate se cer în lot, doar din conversația deschisă', () => {
  async function scena(nVechi = 3) {
    const s = cuDocumente(serverFals()); const A = s.adaugaChat(); const B = s.adaugaChat()
    const vechi = []
    for (let i = 0; i < nVechi; i++) vechi.push(s.adaugaMesaj({ chat_id: A, sender_id: U2, content: `vechi ${i}` }))
    for (let i = 0; i < 60; i++) s.adaugaMesaj({ chat_id: A, sender_id: U2, content: `umplutură ${i}` })
    return { s, A, B, vechi }
  }
  const citiriCitate = s => s.cereri.filter(q => q.tabel === 'chat_messages' && q.op === 'select' && q.cols === 'id, chat_id, sender_id, content, imagine_path, created_at, deleted')

  it('un lot, cu filtrul conversației; șters = rândul cu deleted; dispărut / fără drept = null', async () => {
    const { s, A, vechi } = await scena(3)
    vechi[1].deleted = true
    const r0 = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'răspuns 0', reply_to_id: vechi[0].id })
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'răspuns 1', reply_to_id: vechi[1].id })
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'răspuns 2', reply_to_id: vechi[2].id })
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'răspuns 0 bis', reply_to_id: vechi[0].id })
    s.chat_messages.splice(s.chat_messages.indexOf(vechi[2]), 1)       // „fără drept”: serverul nu-l dă (rândul care îl citează rămâne)
    const { m } = motor(s)
    await m.deschideConversatie(A)
    await pana(() => Object.keys(m.stare().citate).length === 3)
    const q = citiriCitate(s)
    expect(q).toHaveLength(1)
    expect(q[0].eq).toEqual([['chat_id', A]])
    expect(q[0].in).toEqual(['id', [vechi[0].id, vechi[1].id, vechi[2].id]])
    const c = m.stare().citate
    expect(c[vechi[0].id]).toMatchObject({ content: 'vechi 0', deleted: false })
    expect(c[vechi[1].id].deleted).toBe(true)
    expect(c[vechi[2].id]).toBeNull()
    expect(m.stare().conv.mesaje.some(x => x.id === r0.id)).toBe(true)
  })

  it('peste 100 de originale: loturi de cel mult 100; eșecul celui de-al doilea = doar acelea „eroare” (nu „indisponibil”), apoi se reiau', async () => {
    const { s, A, vechi } = await scena(130)
    for (const v of vechi) s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r', reply_to_id: v.id, created_at: s.ceas() })
    const eCitat = q => q.tabel === 'chat_messages' && q.cols === 'id, chat_id, sender_id, content, imagine_path, created_at, deleted'
    // cât se încarcă istoricul, citatele nu vin (eroare): toate rămân de cerut
    s.esueaza = q => (eCitat(q) ? { data: null, error: { message: 'upstream', code: '' }, status: 503 } : null)
    const { m } = motor(s)
    await m.deschideConversatie(A)
    await m.incarcaMaiVechi(); await m.incarcaMaiVechi()                  // 150 de rânduri: cele 130 de răspunsuri + 20 de umplutură
    await asteapta()
    expect(m.stare().conv.mesaje.filter(x => x.reply_to_id != null)).toHaveLength(130)
    expect(m.stare().conv.mesaje.some(x => vechi.some(v => v.id === x.id))).toBe(false)   // originalele NU sunt încărcate
    expect(Object.keys(m.stare().citate)).toHaveLength(0)
    // o cerere pentru toate: lotul 1 (100) merge, lotul 2 (30) cade
    let n = 0
    s.esueaza = q => (eCitat(q) && ++n === 2 ? { data: null, error: { message: 'upstream', code: '' }, status: 503 } : null)
    const inainte = citiriCitate(s).length
    await m._intern.asiguraCitate()
    const loturi = citiriCitate(s).slice(inainte)
    expect(loturi.map(q => q.in[1].length)).toEqual([100, 30])
    expect(loturi[0].in[1]).toEqual(vechi.slice(0, 100).map(v => v.id))
    expect(Object.keys(m.stare().citate)).toHaveLength(100)
    expect(Object.keys(m.stare().citateEroare).map(Number).sort((a, b) => a - b)).toEqual(vechi.slice(100).map(v => v.id))
    expect(vechi.slice(100).some(v => v.id in m.stare().citate)).toBe(false)        // eroarea NU e „indisponibil”
    s.esueaza = null
    await m.reincarcaCitate()
    expect(Object.keys(m.stare().citate)).toHaveLength(130)
    expect(Object.keys(m.stare().citateEroare)).toEqual([])
    expect(vechi.every(v => m.stare().citate[v.id]?.content === v.content)).toBe(true)
  })

  it('eroarea NU e „indisponibil”: citateEroare, apoi Reîncearcă aduce originalul', async () => {
    const { s, A, vechi } = await scena(1)
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r', reply_to_id: vechi[0].id })
    s.esueaza = q => (q.cols === 'id, chat_id, sender_id, content, imagine_path, created_at, deleted' ? { data: null, error: { message: 'Timp depășit' }, status: 0 } : null)
    const { m } = motor(s)
    await m.deschideConversatie(A)
    await pana(() => !!m.stare().citateEroare[vechi[0].id])
    expect(vechi[0].id in m.stare().citate).toBe(false)
    s.esueaza = null
    await m.reincarcaCitate()
    expect(m.stare().citate[vechi[0].id].content).toBe('vechi 0')
    expect(m.stare().citateEroare[vechi[0].id]).toBeUndefined()
  })

  it('LIVE: originalul editat / șters prin Realtime se vede în citat; schimbarea conversației golește citatele', async () => {
    const { s, A, B, vechi } = await scena(1)
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r', reply_to_id: vechi[0].id })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    await pana(() => !!m.stare().citate[vechi[0].id])
    m._intern.laMesajModificat({ ...vechi[0], content: 'vechi corectat', edited_at: s.ceas() })
    expect(m.stare().citate[vechi[0].id].content).toBe('vechi corectat')
    m._intern.laMesajModificat({ ...vechi[0], deleted: true })
    expect(m.stare().citate[vechi[0].id].deleted).toBe(true)
    await m.deschideConversatie(B)
    expect(m.stare().citate).toEqual({})
  })

  // ─── runda 2 (jak r1): recitirea la sincronizare + ordinea pe fiecare id ───
  const eCitat = q => q.tabel === 'chat_messages' && q.op === 'select' && q.cols === 'id, chat_id, sender_id, content, imagine_path, created_at, deleted'
  const eroare503 = { data: null, error: { message: 'upstream', code: '' }, status: 503 }

  it('sincronizarea recitește în lot și citatele DEJA știute: originalul șters / editat cât Realtime era oprit se vede', async () => {
    const { s, A, vechi } = await scena(2)
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r0', reply_to_id: vechi[0].id })
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r1', reply_to_id: vechi[1].id })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    await pana(() => Object.keys(m.stare().citate).length === 2)
    s.realtimeOprit = true                                             // fără evenimente: ștergerea și editarea nu vin pe canal
    vechi[0].deleted = true
    vechi[1].content = 'vechi 1 corectat'
    const inainte = citiriCitate(s).length
    await m.sincronizeaza()
    await pana(() => m.stare().citate[vechi[0].id]?.deleted === true && m.stare().citate[vechi[1].id]?.content === 'vechi 1 corectat')
    const noi = citiriCitate(s).slice(inainte)
    expect(noi).toHaveLength(1)                                        // un lot, cu filtrul conversației
    expect(noi[0].eq).toEqual([['chat_id', A]])
    expect(noi[0].in).toEqual(['id', [vechi[0].id, vechi[1].id]])
  })

  it('recitirea eșuată NU face citatul „indisponibil” / „eroare” (rămâne ultima valoare), dar se reia la următoarea citire', async () => {
    const { s, A, vechi } = await scena(1)
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r', reply_to_id: vechi[0].id })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    await pana(() => !!m.stare().citate[vechi[0].id])
    s.realtimeOprit = true
    vechi[0].deleted = true
    s.esueaza = q => (eCitat(q) ? eroare503 : null)
    const inainte = citiriCitate(s).length
    await m.sincronizeaza()
    await pana(() => citiriCitate(s).length > inainte)
    await asteapta()
    expect(m.stare().citate[vechi[0].id]).toMatchObject({ content: 'vechi 0', deleted: false })   // nu null, nu șters, nu eroare
    expect(m.stare().citateEroare[vechi[0].id]).toBeUndefined()
    s.esueaza = null
    await m._intern.asiguraCitate()                                    // orice citire a citatelor de după (fără sincronizare) o reia
    await pana(() => m.stare().citate[vechi[0].id]?.deleted === true)
    // a reușit: nu se mai cere la fiecare citire
    const dupa = citiriCitate(s).length
    await m._intern.asiguraCitate()
    expect(citiriCitate(s).length).toBe(dupa)
  })

  it('ștergerea venită prin Realtime cât citirea originalului e pe drum: răspunsul întârziat (viu) NU o suprascrie', async () => {
    const { s, A, vechi } = await scena(1)
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r', reply_to_id: vechi[0].id })
    let elib = null
    s.laCerere = q => { if (eCitat(q) && !elib) elib = s.opreste('chat_messages') }
    const { m } = motor(s)
    await m.deschideConversatie(A)
    await pana(() => !!elib)
    // citirea a văzut originalul viu; ștergerea ajunge prin Realtime înaintea răspunsului
    m._intern.laMesajModificat({ ...vechi[0], deleted: true })
    expect(m.stare().citate[vechi[0].id].deleted).toBe(true)
    s.laCerere = null
    elib()
    await asteapta()
    expect(m.stare().citate[vechi[0].id].deleted).toBe(true)
  })

  // ─── runda 3 (jak r2): originalul adus în LISTĂ prin derulare / salt ───
  for (const [fel, dispare, asteptat] of [
    ['șters logic', (s, o) => { o.deleted = true }, o => o?.deleted === true],
    ['șters definitiv', (s, o) => { s.chat_messages.splice(s.chat_messages.indexOf(o), 1) }, o => o === null],
  ]) it(`originalul încărcat prin derulare, ${fel} cât Realtime era oprit: după sincronizare iese din listă și citatul nu mai are conținutul vechi`, async () => {
    const { s, A, vechi } = await scena(1)
    const orig = vechi[0]
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r', reply_to_id: orig.id })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    await pana(() => !!m.stare().citate[orig.id])
    expect(await m.incarcaPanaLa(orig.id)).toBe('gasit')
    s.realtimeOprit = true
    dispare(s, orig)
    await m.sincronizeaza()
    await pana(() => asteptat(m.stare().citate[orig.id]))
    expect(m.stare().conv.mesaje.some(x => x.id === orig.id)).toBe(false)
  })

  it('pagina mai veche citită ÎNAINTEA ștergerii și sosită după ea nu readuce originalul șters', async () => {
    const { s, A, vechi } = await scena(1)
    const orig = vechi[0]
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r', reply_to_id: orig.id })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    await pana(() => !!m.stare().citate[orig.id])
    let elib = null
    s.laCerere = q => { if (q.tabel === 'chat_messages' && q.op === 'select' && !eCitat(q) && !elib) elib = s.opreste('chat_messages') }
    const p = m.incarcaMaiVechi()
    await pana(() => !!elib)
    m._intern.laMesajModificat({ ...orig, deleted: true })
    s.laCerere = null
    elib()
    await p
    expect(m.stare().conv.mesaje.length).toBeGreaterThan(0)
    expect(m.stare().conv.mesaje.some(x => x.id === orig.id)).toBe(false)
    expect(m.stare().citate[orig.id].deleted).toBe(true)
  })

  // runda 4 (jak r3): fără eveniment Realtime, ștergerea e aflată doar din citirea citatului; pagina veche sosește după SAU înaintea ei
  for (const [fel, dispare, eDisparut] of [
    ['logic', (s, o) => { s.chat_messages.splice(s.chat_messages.indexOf(o), 1, { ...o, deleted: true }) }, o => o?.deleted === true],
    ['definitiv', (s, o) => { s.chat_messages.splice(s.chat_messages.indexOf(o), 1) }, o => o === null],
  ]) for (const ordine of ['pagina după citat', 'citatul după pagină']) it(`șters ${fel}, aflat doar din citirea citatului (${ordine}): originalul nu rămâne în listă`, async () => {
    const { s, A, vechi } = await scena(1)
    const orig = vechi[0]
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r', reply_to_id: orig.id })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    await pana(() => !!m.stare().citate[orig.id])
    s.realtimeOprit = true
    let elib = null
    const opreste = potrivit => { elib = null; s.laCerere = q => { if (potrivit(q) && !elib) elib = s.opreste('chat_messages') } }
    if (ordine === 'pagina după citat') {
      opreste(q => q.tabel === 'chat_messages' && q.op === 'select' && !eCitat(q))
      const p = m.incarcaMaiVechi()
      await pana(() => !!elib)
      s.laCerere = null
      const poza = s.chat_messages.map(x => ({ ...x }))
      dispare(s, orig)
      await m._intern.asiguraCitate({ recitire: true })
      expect(eDisparut(m.stare().citate[orig.id])).toBe(true)
      // serverul fals citește la eliberare: pagina oprită primește fotografia de DINAINTEA ștergerii
      s.chat_messages.splice(0, s.chat_messages.length, ...poza)
      elib()
      await p
      expect(m.stare().conv.mesaje.length).toBeGreaterThan(50)
    } else {
      // pagina a adus originalul viu; citirea citatului, pornită înaintea ei, răspunde după ea cu ștergerea
      const viu = { ...orig }
      dispare(s, orig)
      opreste(eCitat)
      const c = m._intern.asiguraCitate({ recitire: true })
      await pana(() => !!elib)
      s.laCerere = null
      m._intern.laMesajNou(viu)
      expect(m.stare().conv.mesaje.some(x => x.id === orig.id)).toBe(true)
      elib()
      await c
    }
    expect(eDisparut(m.stare().citate[orig.id])).toBe(true)
    expect(m.stare().conv.mesaje.some(x => x.id === orig.id)).toBe(false)
  })

  it('editarea venită prin Realtime cât citirea originalului (încă neștiut) e pe drum: rămâne editarea', async () => {
    const { s, A, vechi } = await scena(1)
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r', reply_to_id: vechi[0].id })
    let elib = null
    s.laCerere = q => { if (eCitat(q) && !elib) elib = s.opreste('chat_messages') }
    const { m } = motor(s)
    await m.deschideConversatie(A)
    await pana(() => !!elib)
    m._intern.laMesajModificat({ ...vechi[0], content: 'vechi 0 corectat', edited_at: s.ceas() })
    s.laCerere = null
    elib()
    await asteapta()
    expect(m.stare().citate[vechi[0].id].content).toBe('vechi 0 corectat')
  })

  it('recitirea pornită după ștergere, cu serverul încă arătând originalul viu: starea ștearsă nu revine la viu', async () => {
    const { s, A, vechi } = await scena(1)
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r', reply_to_id: vechi[0].id })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    await pana(() => !!m.stare().citate[vechi[0].id])
    m._intern.laMesajModificat({ ...vechi[0], deleted: true })       // serverul (fals) încă îl dă viu: citire dintr-o replică întârziată
    const inainte = citiriCitate(s).length
    await m.sincronizeaza()
    await pana(() => citiriCitate(s).length > inainte)
    await asteapta()
    expect(m.stare().citate[vechi[0].id].deleted).toBe(true)
  })

  it('două citiri suprapuse pe același id: se aplică doar cea mai nouă', async () => {
    const { s, A, vechi } = await scena(1)
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r', reply_to_id: vechi[0].id })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    await pana(() => !!m.stare().citate[vechi[0].id])
    // prima recitire rămâne pe drum (vede „vechi 0”); între timp originalul se editează (fără Realtime) și o a doua recitire îl vede
    let elib = null
    s.laCerere = q => { if (eCitat(q) && !elib) elib = s.opreste('chat_messages') }
    const p1 = m._intern.asiguraCitate({ recitire: true })
    await pana(() => !!elib)
    s.laCerere = null
    const raspunsVechi = { ...vechi[0] }
    vechi[0].content = 'vechi 0 nou'
    await m._intern.asiguraCitate({ recitire: true })
    expect(m.stare().citate[vechi[0].id].content).toBe('vechi 0 nou')
    vechi[0].content = raspunsVechi.content                           // prima citire „vede” versiunea veche
    elib(); await p1
    expect(m.stare().citate[vechi[0].id].content).toBe('vechi 0 nou')
  })

  it('răspunsul întârziat al conversației părăsite nu ajunge în conversația nouă (L24)', async () => {
    const { s, A, B, vechi } = await scena(1)
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'r', reply_to_id: vechi[0].id })
    const { m } = motor(s)
    let elib = null
    s.laCerere = q => { if (q.cols === 'id, chat_id, sender_id, content, imagine_path, created_at, deleted' && !elib) elib = s.opreste('chat_messages') }
    const p = m.deschideConversatie(A)
    await p
    await pana(() => !!elib)
    await m.deschideConversatie(B)
    elib()
    await asteapta()
    expect(m.stare().conv.chatId).toBe(B)
    expect(m.stare().citate).toEqual({})
  })
})

describe('migrarea neaplicată (fără client_id / reply_to_id): nimic nu se strică', () => {
  it('citirea merge fără coloane; răspunsul e refuzat clar; textul simplu pleacă', async () => {
    const s = cuDocumente(serverFals({ areClientId: false })); const A = s.adaugaChat()
    const orig = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'q' })
    const { m } = motor(s)
    await m.deschideConversatie(A)
    expect(m.stare().conv.mesaje).toHaveLength(1)
    expect(m.stare().suportClientId).toBe(false)
    const r = m.trimiteText(A, 'r', { raspunsLa: orig.id })
    expect(r.ok).toBe(false)
    expect(r.motiv).toMatch(/nu e disponibil deocamdată/)
    m.trimiteText(A, 'simplu')
    await pana(() => s.chat_messages.some(x => x.content === 'simplu'))
  })
})
