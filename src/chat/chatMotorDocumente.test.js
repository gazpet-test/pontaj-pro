// Motorul chat-ului, documentele de la agrafă, pe un server FALS (date inventate, fără rețea): serverul fals de bază (chatFals.testutil.js)
// + documentele (chatDocumenteFals.testutil.js: chat_documente, fn_chatdoc_trimite, bucketul fără ștergere, încărcarea XHR falsă).
// Valorile așteptate vin din serverul fals, nu din motor.
import { describe, it, expect, afterEach } from 'vitest'
import { creeazaMotorChat, stocareMemorie } from './chatMotor.js'
import { mesajeAfisate } from './chatLogica.js'
import { serverFals, mediuFals, asteapta, pana, U1, U2, U3 } from './chatFals.testutil.js'
import { AGRAFA, cuDocumente, clientDoc, xhrFals, adaugaDocument, pdfFals as pdf } from './chatDocumenteFals.testutil.js'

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
const uuidTest = () => `00000000-0000-4000-9000-${String(++nUuid).padStart(12, '0')}`
function motor(s, { uid = U1, ceas = ceasManual(), mediu = mediuFals() } = {}) {
  const m = creeazaMotorChat({ client: clientDoc(s, uid), userId: uid, mediu: { ...mediu, stocare: stocareMemorie(), uuid: uuidTest, timeoutMs: 99999, xhr: xhrFals(s, uid), ...ceas } })
  motoare.push(m)
  return { m, ceas }
}
const afisate = m => { const st = m.stare(); return mesajeAfisate(st.conv.mesaje, [...st.coada, ...st.imagini, ...st.documente], st.conv.chatId) }

describe('documente: migrarea neaplicată', () => {
  it('opțiunea devine „indisponibilă” și nimic nu pleacă', async () => {
    const s = cuDocumente(serverFals(), { aplicata: false }); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    expect(await m.verificaDocumente()).toBe(false)
    expect(m.stare().docSuport).toBe(false)
    const r = await m.trimiteDocument(chat, pdf())
    expect(r.ok).toBe(false)
    expect(r.motiv).toMatch(/nu sunt încă disponibile/)
    expect(s.xhr).toHaveLength(0)
    expect(s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite')).toHaveLength(0)
  })
  it('o eroare de rețea NU se ia drept „indisponibil” (se mai întreabă)', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    s.offline = true
    expect(await m.verificaDocumente()).toBe(null)
    s.offline = false
    expect(await m.verificaDocumente()).toBe(true)
  })
})

describe('documente: trimiterea', () => {
  it('încărcare cu tipul canonic și fără suprascriere, progres, apoi un singur mesaj „📎 nume” cu documentul', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    const progrese = new Set()
    m.aboneaza(() => { for (const d of m.stare().documente) progrese.add(Math.round(d.progres * 100)) })
    const r = await m.trimiteDocument(chat, new File([new Uint8Array([0x50, 0x4B, 3, 4, 1, 2])], 'C:\\x\\Situație  lucrări.xlsx', { type: 'application/octet-stream' }))
    expect(r.ok).toBe(true)
    expect(m.stare().documente).toHaveLength(1)
    await pana(() => m.stare().documente.length === 0)
    const x = s.xhr[0]
    expect(x.metoda).toBe('POST')
    expect(x.url).toBe(`https://fals.local/storage/v1/object/chat-documente/${chat}/${r.client_id}.xlsx`)
    expect(x.antete['content-type']).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(x.antete['x-upsert']).toBe('false')
    expect(x.antete.authorization).toBe('Bearer tok-' + U1)
    expect(progrese.has(50)).toBe(true)
    const trimise = s.chat_messages.filter(z => z.client_id === r.client_id)
    expect(trimise).toHaveLength(1)
    expect(trimise[0].content).toBe(AGRAFA + 'Situație lucrări.xlsx')
    expect(s.chat_documente).toHaveLength(1)
    expect(m.stare().docInfo[trimise[0].id]).toMatchObject({ nume: 'Situație lucrări.xlsx', extensie: 'xlsx', marime: 6 })
    expect(afisate(m).filter(z => z.content === AGRAFA + 'Situație lucrări.xlsx')).toHaveLength(1)
  })
  it.each([
    ['prea mare', { name: 'mare.pdf', size: 26214401, type: 'application/pdf' }, /prea mare/],
    ['tip nepermis', { name: 'pagina.html', size: 10, type: 'text/html' }, /nepermis/],
    ['macro redenumit', new File([new Uint8Array([0x50, 0x4B, 3, 4, ...[...'xl/vbaProject.bin'].map(c => c.charCodeAt(0))])], 'a.xlsx'), /macro/],
  ])('%s: mesaj clar, nimic încărcat', async (_n, f, motiv) => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    const r = await m.trimiteDocument(chat, f)
    expect(r.ok).toBe(false)
    expect(r.motiv).toMatch(motiv)
    await asteapta(5)
    expect(s.xhr).toHaveLength(0)
    expect(m.stare().documente).toHaveLength(0)
  })
  it('legătura cade în timpul încărcării: rămâne în așteptare, se reia singură și pleacă o singură dată', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m, ceas } = motor(s)
    await m.deschideConversatie(chat)
    s.incarcareMod = 'cade'
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => s.xhr.length === 1 && m.stare().documente[0]?.faza === 'coada')
    expect(m.stare().documente[0]).toMatchObject({ stare: 'asteptare', incarcat: false })
    expect(s.docFisiere.size).toBe(0)
    s.incarcareMod = 'ok'
    ceas.ruleaza()
    await pana(() => m.stare().documente.length === 0)
    expect(s.xhr).toHaveLength(2)
    expect(s.chat_messages.filter(z => z.client_id === r.client_id)).toHaveLength(1)
  })
  it('fișierul urcat, răspunsul trimiterii pierdut (mesajul scris): reluarea dă ACELAȘI mesaj, fără dublură; reîncărcarea primește „există”', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m, ceas } = motor(s)
    await m.deschideConversatie(chat)
    s.pierdeRaspunsDoc = 1
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite').length === 1 && m.stare().documente[0]?.faza === 'coada')
    expect(m.stare().documente[0]).toMatchObject({ stare: 'asteptare', incarcat: true })
    ceas.ruleaza()
    await pana(() => m.stare().documente.length === 0)
    const apeluri = s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite')
    expect(apeluri).toHaveLength(2)
    expect(apeluri[1].args).toEqual(apeluri[0].args)
    expect(s.chat_messages.filter(z => z.client_id === r.client_id)).toHaveLength(1)
    expect(s.chat_documente).toHaveLength(1)
  })
  it('încărcarea reluată după ce fișierul a ajuns totuși (409 „există”) merge mai departe', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    const cid = '00000000-0000-4000-9000-' + String(nUuid + 1).padStart(12, '0')
    s.docFisiere.set(`${chat}/${cid}.pdf`, { proprietar: U1, marime: 73, mime: 'application/pdf' })
    const r = await m.trimiteDocument(chat, pdf())
    expect(r.client_id).toBe(cid)
    await pana(() => m.stare().documente.length === 0)
    expect(s.xhr[0].status).toBe(400)
    expect(s.chat_messages.filter(z => z.client_id === cid)).toHaveLength(1)
  })
  it('refuz sigur (nu mai e membru): „eșuat” cu motivul, fără nicio cerere de ștergere; „Renunță” îl scoate', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    s.refuzDoc = { code: '42501', message: 'CHAT_ACCES_REFUZAT' }
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => m.stare().documente[0]?.stare === 'esuat')
    expect(m.stare().documente[0].motiv).toMatch(/membru/)
    expect(s.stergeri).toEqual([])
    expect(s.docFisiere.size).toBe(1)
    // Reîncearcă: același fișier (deja urcat), aceeași cheie
    m.reincearca(r.client_id)
    await pana(() => m.stare().documente.length === 0)
    expect(s.xhr).toHaveLength(1)
    expect(s.chat_messages.filter(z => z.client_id === r.client_id)).toHaveLength(1)
  })
  it('anularea în timpul încărcării: cererea se oprește, nimic nu se trimite și nimic nu se șterge', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    s.incarcareMod = 'blocat'
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => s.xhr.length === 1 && m.stare().documente[0]?.faza === 'incarcare')
    await m.anuleazaDocument(r.client_id)
    await pana(() => m.stare().documente.length === 0)
    expect(s.xhr[0].abortat).toBe(true)
    expect(s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite')).toHaveLength(0)
    expect(s.stergeri).toEqual([])
    expect(s.chat_messages.filter(z => z.client_id === r.client_id)).toHaveLength(0)
  })
  it('după o trimitere cu rezultat necunoscut anularea NU se confirmă: documentul rămâne și se reconciliază cu aceeași cheie', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m, ceas } = motor(s)
    await m.deschideConversatie(chat)
    s.pierdeRaspunsDoc = 1
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite').length === 1 && m.stare().documente[0]?.faza === 'coada')
    expect(m.stare().documente[0]).toMatchObject({ stare: 'asteptare', rpcNecunoscut: true })
    await m.anuleazaDocument(r.client_id)
    await asteapta(5)
    // elementul e tot acolo (sau a fost scos DOAR pentru că mesajul a sosit), nu „anulat”
    const ramas = m.stare().documente.find(x => x.client_id === r.client_id)
    if (ramas) expect(ramas.anulat).toBe(false)
    ceas.ruleaza()
    await pana(() => m.stare().documente.length === 0)
    const mesaje = s.chat_messages.filter(z => z.client_id === r.client_id)
    expect(mesaje).toHaveLength(1)
    expect(m.stare().docInfo[mesaje[0].id]).toMatchObject({ nume: 'Raport.pdf' })
    expect(afisate(m).filter(z => z.id === mesaje[0].id)).toHaveLength(1)
  })
  it('trimitere expirată la client care se scrie MAI TÂRZIU: anularea nu scoate nimic, iar reluarea cu aceeași cheie dă un singur mesaj', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m, ceas } = motor(s)
    await m.deschideConversatie(chat)
    s.amanaCommitDoc = 1
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite').length === 1 && m.stare().documente[0]?.faza === 'coada')
    // la acest moment o citire după cale ar fi GOALĂ (nimic scris încă): anularea totuși nu are voie să scoată documentul
    expect(s.chat_documente).toHaveLength(0)
    await m.anuleazaDocument(r.client_id)
    await asteapta(5)
    expect(m.stare().documente).toHaveLength(1)
    expect(m.stare().documente[0]).toMatchObject({ client_id: r.client_id, stare: 'asteptare', anulat: false, rpcNecunoscut: true })
    // tranzacția întârziată comite acum
    s.commituriAmanate.shift()()
    expect(s.chat_messages.filter(z => z.client_id === r.client_id)).toHaveLength(1)
    ceas.ruleaza()
    await pana(() => m.stare().documente.length === 0)
    const apeluri = s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite')
    apeluri.forEach(a => expect(a.args).toEqual(apeluri[0].args))
    expect(s.chat_messages.filter(z => z.client_id === r.client_id)).toHaveLength(1)
    expect(s.chat_documente).toHaveLength(1)
    expect(s.stergeri).toEqual([])
  })
  it.each([
    ['schema veche (PGRST202)', { code: 'PGRST202', message: 'Could not find the function public.fn_chatdoc_trimite(p_cale, p_chat_id, p_client_id, p_nume) in the schema cache' }],
    ['drept lipsă (42501 fără CHAT_)', { code: '42501', message: 'permission denied for function fn_chatdoc_trimite' }],
    ['cale refuzată înaintea lacătului', { code: 'PT400', message: 'CHAT_DOC_CALE_INVALIDA' }],
  ])('necunoscut, apoi refuz de DINAINTEA funcției (%s): incertitudinea rămâne; commit-ul întârziat se vede la reluare', async (_n, eroare) => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m, ceas } = motor(s)
    await m.deschideConversatie(chat)
    s.amanaCommitDoc = 1
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite').length === 1 && m.stare().documente[0]?.faza === 'coada')
    s.refuzDoc = eroare
    ceas.ruleaza()
    await pana(() => s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite').length === 2 && m.stare().documente[0]?.faza === 'coada')
    expect(m.stare().documente[0]).toMatchObject({ client_id: r.client_id, stare: 'asteptare', rpcNecunoscut: true })
    await m.renunta(r.client_id)
    await m.anuleazaDocument(r.client_id)
    await asteapta(5)
    expect(m.stare().documente).toHaveLength(1)
    // prima tranzacție comite abia acum
    s.commituriAmanate.shift()()
    ceas.ruleaza()
    await pana(() => m.stare().documente.length === 0)
    const apeluri = s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite')
    expect(apeluri).toHaveLength(3)
    apeluri.forEach(a => expect(a.args).toEqual(apeluri[0].args))
    expect(s.chat_messages.filter(z => z.client_id === r.client_id)).toHaveLength(1)
    expect(s.stergeri).toEqual([])
  })
  it('fără încercare necunoscută înainte, un refuz de dinaintea funcției e eșec obișnuit (nimic nu putea fi scris)', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    s.refuzDoc = { code: 'PT400', message: 'CHAT_DOC_CALE_INVALIDA' }
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => m.stare().documente[0]?.stare === 'esuat')
    expect(m.stare().documente[0].rpcNecunoscut).toBe(false)
    await m.renunta(r.client_id)
    await pana(() => m.stare().documente.length === 0)
  })
  it('necunoscut, apoi refuz SIGUR pe aceeași cheie: abia atunci „Șterge” scoate documentul (nimic scris)', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat()
    const { m, ceas } = motor(s)
    await m.deschideConversatie(chat)
    s.amanaCommitDoc = 1
    const r = await m.trimiteDocument(chat, pdf())
    await pana(() => s.rpc.filter(x => x.fn === 'fn_chatdoc_trimite').length === 1 && m.stare().documente[0]?.faza === 'coada')
    s.commituriAmanate.length = 0                       // cererea expirată nu ajunge niciodată la server
    s.refuzDoc = { code: '42501', message: 'CHAT_ACCES_REFUZAT' }
    ceas.ruleaza()
    await pana(() => m.stare().documente[0]?.stare === 'esuat')
    expect(m.stare().documente[0].rpcNecunoscut).toBe(false)
    await m.renunta(r.client_id)
    await pana(() => m.stare().documente.length === 0)
    expect(s.chat_messages.filter(z => z.client_id === r.client_id)).toHaveLength(0)
    expect(s.stergeri).toEqual([])
  })
})

describe('documente: eroarea la citirea documentelor (≠ „fără document”)', () => {
  it('document mai vechi decât ultima pagină, citire cu eroare: notat „necitit”, recuperat la sincronizare fără redeschidere', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat({ members: [U1, U2] })
    const { mesaj } = adaugaDocument(s, { chat_id: chat, sender_id: U2, nume: 'Vechi.pdf' })
    for (let i = 0; i < 55; i++) s.adaugaMesaj({ chat_id: chat, sender_id: U2, content: 'm' + i })
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    expect(m.stare().conv.mesaje.some(x => x.id === mesaj.id)).toBe(false)
    s.eroareCitireDoc = 1
    await m.incarcaMaiVechi()
    await pana(() => m.stare().docEroare[mesaj.id] === true)
    expect(mesaj.id in m.stare().docInfo).toBe(false)
    await m.sincronizeaza()
    await pana(() => m.stare().docInfo[mesaj.id])
    expect(m.stare().docInfo[mesaj.id]).toMatchObject({ nume: 'Vechi.pdf' })
    expect(m.stare().docEroare[mesaj.id]).toBeUndefined()
  })
  it('„Reîncearcă” (reincarcaDocumente) recitește documentele necitite ale conversației', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat({ members: [U1, U2] })
    const { mesaj } = adaugaDocument(s, { chat_id: chat, sender_id: U2 })
    s.eroareCitireDoc = 1
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    await pana(() => m.stare().docEroare[mesaj.id] === true)
    await m.reincarcaDocumente()
    expect(m.stare().docInfo[mesaj.id]).toMatchObject({ nume: 'Raport.pdf' })
    expect(m.stare().docEroare[mesaj.id]).toBeUndefined()
  })
})

describe('documente: citirea și descărcarea', () => {
  it('mesajul „📎 …” al altcuiva primește documentul; legătura semnată scurtă cu numele original, cerută la apăsare', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat({ members: [U1, U2] })
    const { m: m2 } = motor(s, { uid: U2 })
    await m2.deschideConversatie(chat)
    s.incarcareMod = 'ok'
    await m2.trimiteDocument(chat, pdf('Plan șantier.pdf'))
    await pana(() => s.chat_documente.length === 1)
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    const mid = s.chat_documente[0].mesaj_id
    await pana(() => m.stare().docInfo[mid])
    expect(m.stare().docInfo[mid]).toMatchObject({ nume: 'Plan șantier.pdf', extensie: 'pdf', mime: 'application/pdf' })
    expect(s.semnateDoc).toHaveLength(0)
    const l = await m.linkDocument(s.chat_documente[0].cale, 'Plan șantier.pdf')
    expect(l.ok).toBe(true)
    expect(s.semnateDoc).toEqual([{ cale: s.chat_documente[0].cale, sec: 120, opt: undefined, uid: U1 }])
    // numele codificat exact O dată (serverul îl decodifică și îl pune în Content-Disposition); „&” / „#” din nume nu rup adresa
    expect(l.url).toBe(`https://fals.local/doc/${s.chat_documente[0].cale}?e=120&download=Plan%20%C8%99antier.pdf`)
    expect(new URL((await m.linkDocument(s.chat_documente[0].cale, 'A & B #1 50%.pdf')).url).searchParams.get('download')).toBe('A & B #1 50%.pdf')
    s.semnateDoc.length = 1
    const v = await m.linkDocument(s.chat_documente[0].cale, 'Plan șantier.pdf', { descarca: false })
    expect(v.ok).toBe(true)
    expect(v.url).not.toContain('download')
    expect(s.semnateDoc[1].opt).toBeUndefined()
  })
  it('un mesaj „📎 …” fără document (text scris de mână) rămâne mesaj obișnuit; nemembrul nu vede rândul', async () => {
    const s = cuDocumente(serverFals()); const chat = s.adaugaChat({ members: [U1, U2] })
    const scris = s.adaugaMesaj({ chat_id: chat, content: AGRAFA + 'doar text' })
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    await pana(() => scris.id in m.stare().docInfo)
    expect(m.stare().docInfo[scris.id]).toBeNull()
    const { m: m3 } = motor(s, { uid: U3 })
    await m3._intern.asiguraDocumente([scris])
    expect(m3.stare().docInfo[scris.id]).toBeNull()
  })
})
