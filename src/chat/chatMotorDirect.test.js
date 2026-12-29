// Motorul chat-ului, CONVERSAȚIILE ÎN DOI și „FĂRĂ SUNET” (etapa 3), pe serverul FALS (chatFals.testutil.js, date inventate) extins după
// migrarea 20270327a: fn_chat_direct_deschide (42501 / PT400 / PT409 doar la creare / 55P03), fn_chat_directe_mele, trigger-ul mesajelor
// (PT409 CHAT_DIRECT_CONT_INACTIV înaintea politicii și a unicității), membrii ficși, „fără sunet” doar pe rândul propriu.
// Fiecare scenariu rulează și FĂRĂ migrare (funcțiile lipsesc: PGRST202): nimic nou nu apare, nicio eroare repetată.
// Valorile așteptate vin din serverul fals, nu din motor.
import { describe, it, expect, afterEach } from 'vitest'
import { creeazaMotorChat, stocareMemorie } from './chatMotor.js'
import { serverFals, clientFals, mediuFals, asteapta, pana, U1, U2, U3 } from './chatFals.testutil.js'
import { cuDocumente, clientDoc, xhrFals, pdfFals as pdf } from './chatDocumenteFals.testutil.js'
import { MOTIV_COLEG_INACTIV, NUME_COLEG_STERS } from './chatLogica.js'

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
const uuidTest = () => `00000000-0000-4000-a300-${String(++nUuid).padStart(12, '0')}`
function motor(s, { uid = U1, ceas = ceasManual(), stocare = stocareMemorie(), doc = false } = {}) {
  const client = doc ? clientDoc(s, uid) : clientFals(s, uid)
  const m = creeazaMotorChat({ client, userId: uid, mediu: { ...mediuFals(), stocare, uuid: uuidTest, timeoutMs: 99999, ...ceas, ...(doc ? { xhr: xhrFals(s, uid) } : {}) } })
  motoare.push(m)
  return { m, ceas, stocare }
}
const oameni = s => s.profiles.push(
  { id: U1, name: 'POPESCU ANA', email: 'ana@exemplu.test' },
  { id: U2, name: 'IONESCU  DAN', email: 'dan@exemplu.test' },
  { id: U3, name: 'VASILE MIHAI', email: 'mihai@exemplu.test' })
const apeluri = (s, fn) => s.rpc.filter(x => x.fn === fn).length

describe('fără migrare (funcțiile etapei 3 lipsesc): nimic nou, nicio eroare repetată', () => {
  it('o singură întrebare la pornire, apoi niciuna; lista și numele rămân cele de azi; deschiderea nu cheamă serverul', async () => {
    const s = serverFals(); oameni(s)
    const A = s.adaugaChat({ name: 'Grup test' })
    const { m } = motor(s)
    await m.incarcaChats()
    await m.incarcaChats()
    await m.incarcaChats()
    expect(m.stare().et3).toBe(false)
    expect(apeluri(s, 'fn_chat_directe_mele')).toBe(1)
    expect(m.stare().chats.map(c => [c.id, c.name, !!c.direct])).toEqual([[A, 'Grup test', false]])
    expect(m.stare().chatsEroare).toBeNull()
    const r = await m.deschideDirect(U2)
    expect(r.ok).toBe(false)
    expect(apeluri(s, 'fn_chat_direct_deschide')).toBe(0)
  })

  it('liste citite deodată cât prima întrebare e pe drum (rețea lentă): tot O singură întrebare', async () => {
    const s = serverFals(); oameni(s)
    s.adaugaChat({ name: 'Grup test' })
    const { m } = motor(s)
    const elib = s.opreste('rpc:fn_chat_directe_mele')
    const p = [m.incarcaChats(), m.incarcaChats()]
    await pana(() => apeluri(s, 'fn_chat_directe_mele') === 1)
    p.push(m.incarcaChats())
    await new Promise(r => setTimeout(r, 30))
    elib(); await Promise.all(p)
    expect(m.stare().et3).toBe(false)
    expect(apeluri(s, 'fn_chat_directe_mele')).toBe(1)
  })

  it('după aplicarea migrării, un motor nou (reîncărcarea paginii) vede conversațiile în doi, fără alt cod', async () => {
    const s = serverFals(); oameni(s)
    const { m } = motor(s)
    await m.incarcaChats()
    expect(m.stare().et3).toBe(false)
    s.et3 = true                                                      // migrarea aplicată între timp
    const D = s.adaugaDirect(U1, U2)
    await m.incarcaChats()
    expect(m.stare().et3).toBe(false)                                 // aceeași pagină: nu mai întreabă
    const { m: m2 } = motor(s)
    await m2.incarcaChats()
    expect(m2.stare().et3).toBe(true)
    expect(m2.stare().chats.find(c => c.id === D)).toMatchObject({ direct: true, name: 'IONESCU DAN', celalalt: U2, poate_scrie: true })
  })

  it('cu migrare dar fără nicio conversație în doi: lista directelor se cere o dată, nu la fiecare citire a listei', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    s.adaugaChat({ name: 'Grup test' })
    const { m } = motor(s)
    await m.incarcaChats(); await m.incarcaChats(); await m.incarcaChats()
    expect(m.stare().et3).toBe(true)
    expect(apeluri(s, 'fn_chat_directe_mele')).toBe(1)
    s.adaugaDirect(U1, U2)                                            // apare una (ex. deschisă de coleg): de acum se urmărește
    await m.incarcaChats(); await m.incarcaChats()
    expect(apeluri(s, 'fn_chat_directe_mele')).toBe(3)
  })

  it('o eroare de rețea la lista directelor NU înseamnă „fără migrare”: se reia la următoarea citire', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const D = s.adaugaDirect(U1, U2)
    const { m } = motor(s)
    const elib = s.opreste('rpc:fn_chat_directe_mele')               // lista vine; cererea directelor pică pe rețea
    const p = m.incarcaChats()
    await pana(() => apeluri(s, 'fn_chat_directe_mele') === 1)
    s.offline = true; elib(); await p
    s.offline = false
    expect(m.stare().et3).toBe(null)
    expect(m.stare().chats.find(c => c.id === D).name).toBe('Conversație în doi')
    await m.incarcaChats()
    expect(m.stare().et3).toBe(true)
    expect(m.stare().chats.find(c => c.id === D).name).toBe('IONESCU DAN')
  })
})

describe('conversația în doi: deschidere idempotentă, numele celuilalt', () => {
  it('dublu clic = O cerere, aceeași conversație; a doua filă = aceeași conversație; o singură pereche pe server', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const { m } = motor(s)
    await m.incarcaChats()
    const [a, b] = await Promise.all([m.deschideDirect(U2), m.deschideDirect(U2)])
    expect(a).toEqual(b)
    expect(a.ok).toBe(true)
    expect(apeluri(s, 'fn_chat_direct_deschide')).toBe(1)
    const { m: fila2 } = motor(s)
    await fila2.incarcaChats()
    const c = await fila2.deschideDirect(U2.toUpperCase())
    expect(c).toEqual({ ok: true, id: a.id })
    expect(s.chat_directe).toHaveLength(1)
    // celălalt vede aceeași conversație, cu numele MEU
    const { m: el } = motor(s, { uid: U2 })
    await el.incarcaChats()
    expect(el.stare().chats.find(x => x.id === a.id)).toMatchObject({ direct: true, name: 'POPESCU ANA', celalalt: U1 })
    // în lista mea: numele lui, nu numele tehnic; apare imediat după deschidere
    expect(m.stare().chats.find(x => x.id === a.id)).toMatchObject({ name: 'IONESCU DAN', nume_tehnic: 'Conversație în doi' })
  })

  it('55P03 (ocupat) se reia O dată; a doua oară ocupat = mesaj clar, nimic creat', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const { m, ceas } = motor(s)
    await m.incarcaChats()
    s.ocupatDirect = 1
    const p = m.deschideDirect(U2)
    await pana(() => ceas.in_asteptare().includes(400))
    ceas.ruleaza()
    expect((await p).ok).toBe(true)
    expect(apeluri(s, 'fn_chat_direct_deschide')).toBe(2)
    s.ocupatDirect = 2
    const q = m.deschideDirect(U3)
    await pana(() => ceas.in_asteptare().includes(400))
    ceas.ruleaza()
    const r = await q
    expect(r).toEqual({ ok: false, motiv: 'Serverul e ocupat chiar acum; încearcă din nou.' })
    expect(s.chat_directe).toHaveLength(1)
  })

  it('cu mine însumi / id stricat: refuz local; coleg inactiv fără conversație = PT409 spus clar', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const { m } = motor(s)
    await m.incarcaChats()
    expect((await m.deschideDirect(U1)).ok).toBe(false)
    expect((await m.deschideDirect('x; drop')).motiv).toBe('Colegul ales nu e valid.')
    expect(apeluri(s, 'fn_chat_direct_deschide')).toBe(0)
    s.inactivi.add(U3)
    const r = await m.deschideDirect(U3)
    expect(r).toEqual({ ok: false, motiv: 'Colegul nu mai are cont activ; nu se poate începe o conversație nouă cu el.' })
    expect(s.chat_directe).toHaveLength(0)
  })

  it('conversațiile în doi ale ALTORA nu apar (nici pentru un cont care le vede prin politici)', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const strain = s.adaugaDirect(U2, U3)
    const G = s.adaugaChat({ name: 'Grup test', members: [U2, U3] })
    s.vedeTot = true
    const { m } = motor(s)
    await m.incarcaChats()
    const ids = m.stare().chats.map(c => c.id)
    expect(ids).not.toContain(strain)
    expect(ids).toContain(G)                                         // grupurile rămân ca azi
  })

  it('conversație cu un cont ȘTERS (lipsește din lista directelor citită): nume neutru, doar citire', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const D = s.adaugaDirect(U1, U2)
    s.chat_directe.length = 0                                          // perechea nu mai e întoarsă
    const { m } = motor(s)
    await m.incarcaChats()
    expect(m.stare().chats.find(c => c.id === D)).toMatchObject({ direct: true, name: NUME_COLEG_STERS, poate_scrie: false })
  })
})

describe('coleg dezactivat: se citește, scrierea e refuzată clar', () => {
  it('lista spune „doar citire”: textul nu intră în coadă și nu pleacă nicio cerere', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const D = s.adaugaDirect(U1, U2)
    s.adaugaMesaj({ chat_id: D, sender_id: U2, content: 'mesaj vechi' })
    s.inactivi.add(U2)
    const { m } = motor(s)
    await m.incarcaChats()
    await m.deschideConversatie(D)
    expect(m.stare().conv.mesaje.map(x => x.content)).toEqual(['mesaj vechi'])
    expect(m.stare().chats.find(c => c.id === D).poate_scrie).toBe(false)
    const r = m.trimiteText(D, 'mai ești?')
    expect(r).toEqual({ ok: false, motiv: MOTIV_COLEG_INACTIV })
    expect(m.stare().coada).toHaveLength(0)
    expect(s.cereri.filter(q => q.tabel === 'chat_messages' && q.op === 'insert')).toHaveLength(0)
  })

  it('dezactivat DUPĂ citirea listei: serverul refuză (PT409), mesajul e „eșuat” cu motivul clar, lista se recitește', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const D = s.adaugaDirect(U1, U2)
    const { m, ceas } = motor(s)
    await m.incarcaChats()
    await m.deschideConversatie(D)
    s.inactivi.add(U2)
    const r = m.trimiteText(D, 'salut')
    expect(r.ok).toBe(true)
    await pana(() => m.stare().coada[0]?.stare === 'esuat')
    expect(m.stare().coada[0].motiv).toBe('Colegul nu mai are cont activ; conversația rămâne de citit.')
    expect(s.chat_messages.filter(x => x.content === 'salut')).toHaveLength(0)
    ceas.ruleaza()
    await pana(() => m.stare().chats.find(c => c.id === D).poate_scrie === false)
  })

  it('refuz PT409 DUPĂ o încercare cu rezultat necunoscut: întâi căutarea după cheie (prima încercare chiar s-a scris)', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const D = s.adaugaDirect(U1, U2)
    const { m, ceas } = motor(s)
    await m.incarcaChats()
    await m.deschideConversatie(D)
    s.pierdeConfirmari = 1; s.realtimeOprit = true
    const r = m.trimiteText(D, 'ajuns?')
    await pana(() => ceas.in_asteptare().length > 0)                  // confirmarea s-a pierdut: reîncercarea e programată
    expect(m.stare().coada[0]).toMatchObject({ stare: 'asteptare', incercari: 1 })
    s.inactivi.add(U2)                                                // între timp colegul e dezactivat: a doua încercare dă PT409
    ceas.ruleaza()
    await pana(() => m.stare().coada.length === 0)
    expect(s.chat_messages.filter(x => x.client_id === r.client_id)).toHaveLength(1)
    expect(m.stare().conv.mesaje.some(x => x.client_id === r.client_id)).toBe(true)
  })

  it('documentul în conversația cu un coleg dezactivat: refuz local, nimic urcat', async () => {
    const s = cuDocumente(serverFals({ et3: true })); oameni(s)
    const D = s.adaugaDirect(U1, U2)
    s.inactivi.add(U2)
    const { m } = motor(s, { doc: true })
    await m.incarcaChats()
    await m.verificaDocumente()
    await m.deschideConversatie(D)
    const r = await m.trimiteDocument(D, pdf('deviz.pdf'))
    expect(r.ok).toBe(false)
    expect(r.motiv).toBe(MOTIV_COLEG_INACTIV)
    expect(s.fisiere.size).toBe(0)
  })

  it('membrii sunt ficși: adăugarea în conversația în doi e refuzată de server', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const D = s.adaugaDirect(U1, U2)
    const r = await clientFals(s, U1).from('chat_members').insert({ chat_id: D, user_id: U3 })
    expect(r.error).toMatchObject({ code: '42501', message: 'CHAT_DIRECT_MEMBRI_FICSI' })
  })
})

describe('colegii pentru „Mesaj nou”', () => {
  it('toate paginile (keyset pe id, sub plafon), fără mine, fără nume gol, dublurile marcate', async () => {
    const s = serverFals({ et3: true })
    for (let i = 1; i <= 1203; i++) s.profiles.push({ id: `00000000-0000-4000-9000-${String(i).padStart(12, '0')}`, name: i === 7 ? '  ' : `COLEG ${i}`, email: `c${i}@exemplu.test` })
    s.profiles.push({ id: U1, name: 'POPESCU ANA' }, { id: U2, name: 'Ionescu Dan' }, { id: U3, name: 'IONESCU DAN' })
    const { m } = motor(s)
    const r = await m.colegi()
    expect(r.ok).toBe(true)
    expect(r.colegi).toHaveLength(1203 - 1 + 2)
    expect(r.colegi.some(c => c.id === U1)).toBe(false)
    expect(r.colegi.filter(c => c.dublura).map(c => c.id).sort()).toEqual([U2, U3].sort())
    const pag = s.cereri.filter(q => q.tabel === 'profiles')
    expect(pag.length).toBeGreaterThanOrEqual(4)
    expect(pag.every(q => q.lim === 500)).toBe(true)
  })

  it('eroarea de citire = mesaj, nu listă goală', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    s.offline = true
    const { m } = motor(s)
    const r = await m.colegi()
    expect(r.ok).toBe(false)
    expect(r.motiv).toMatch(/nu s-a putut citi/)
  })
})

describe('„fără sunet”: doar rândul meu, CAS; mențiunea trece doar cu etapa 3', () => {
  it('se schimbă pe rândul meu; o schimbare din altă fereastră între timp = mesaj, starea reală recitită', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const A = s.adaugaChat({ name: 'Grup test' })
    const { m } = motor(s)
    await m.incarcaChats()
    expect(await m.seteazaFaraSunet(A, true)).toEqual({ ok: true })
    expect(s.chat_members.find(x => x.chat_id === A && x.user_id === U1).muted).toBe(true)
    expect(s.chat_members.find(x => x.chat_id === A && x.user_id === U2).muted).toBe(false)
    expect(m.stare().chats.find(c => c.id === A).muted).toBe(true)
    const upd = s.cereri.filter(q => q.tabel === 'chat_members' && q.op === 'update')
    expect(upd).toHaveLength(1)
    expect(upd[0].eq).toEqual([['chat_id', A], ['user_id', U1], ['muted', false]])
  })

  it('CAS: ecranul arată „activ”, altă fereastră l-a oprit; cererea de oprire nu suprascrie orbește', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const A = s.adaugaChat({ name: 'Grup test', muted: { [U1]: true } })
    const { m } = motor(s)
    await m.incarcaChats()
    s.chat_members.find(x => x.chat_id === A && x.user_id === U1).muted = false   // altă fereastră
    const r = await m.seteazaFaraSunet(A, false)
    expect(r.ok).toBe(false)
    expect(r.motiv).toMatch(/schimbat între timp/)
    expect(m.stare().chats.find(c => c.id === A).muted).toBe(false)          // starea reală, recitită
  })

  it('rețea căzută: eroarea se spune, nimic presupus', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const A = s.adaugaChat({ name: 'Grup test' })
    const { m } = motor(s)
    await m.incarcaChats()
    s.offline = true
    const r = await m.seteazaFaraSunet(A, true)
    expect(r.ok).toBe(false)
    expect(s.chat_members.find(x => x.chat_id === A && x.user_id === U1).muted).toBe(false)
  })

  async function notificari(et3) {
    const s = serverFals({ et3 }); oameni(s)
    const A = s.adaugaChat({ name: 'Grup test', members: [U1, U2], muted: { [U1]: true } })
    const { m } = motor(s)
    m.porneste()
    await m.incarcaChats()
    await asteapta()
    const ev = []
    m.laEveniment(e => { if (e.tip === 'notificare') ev.push(e) })
    s.emite('INSERT', s.adaugaMesaj({ chat_id: A, content: 'fără mențiune' }))
    s.emite('INSERT', s.adaugaMesaj({ chat_id: A, content: 'cu @ dar pentru altcineva @VASILE MIHAI' }))
    s.emite('INSERT', s.adaugaMesaj({ chat_id: A, content: '@POPESCU ANA vino la poartă' }))
    await asteapta(60)
    return ev
  }
  it('cu etapa 3: „fără sunet” lasă să treacă DOAR mențiunea mea', async () => {
    const ev = await notificari(true)
    expect(ev.map(e => e.mentiune)).toEqual([true])
    expect(ev[0].corp).toMatch(/te-a menționat în Grup test\n@POPESCU ANA vino la poartă/)
  })
  it('fără etapa 3: „fără sunet” = nicio notificare, nici la mențiune (ca azi)', async () => {
    expect(await notificari(false)).toEqual([])
  })
  it('în doi: notificarea nu spune „în <nume tehnic>”', async () => {
    const s = serverFals({ et3: true }); oameni(s)
    const D = s.adaugaDirect(U1, U2)
    const { m } = motor(s)
    m.porneste()
    await m.incarcaChats()
    await asteapta()
    const ev = []
    m.laEveniment(e => { if (e.tip === 'notificare') ev.push(e) })
    s.emite('INSERT', s.adaugaMesaj({ chat_id: D, content: 'bună' }))
    await asteapta(60)
    expect(ev).toHaveLength(1)
    expect(ev[0].titlu).toContain('IONESCU DAN')
    expect(ev[0].titlu).not.toContain('Conversație în doi')
  })
})
