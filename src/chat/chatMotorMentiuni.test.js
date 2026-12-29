// Motorul chat-ului și mențiunile „@nume”, pe serverul FALS (chatFals.testutil.js, nume inventate): semnul „@” din listă (citirea
// ușoară cu ILIKE + verificarea exactă), dispariția după citire, caracterele speciale LIKE neutralizate, eroarea care nu strică lista,
// notificarea „<prenume> te-a menționat în <chat>”. Valorile așteptate sunt scrise de mână.
import { describe, it, expect, afterEach } from 'vitest'
import { creeazaMotorChat, stocareMemorie } from './chatMotor.js'
import { serverFals, clientFals, mediuFals, asteapta, pana, U1, U2, U3 } from './chatFals.testutil.js'

const motoare = []
afterEach(() => { motoare.splice(0).forEach(m => m.opreste()) })
let n = 0
const uuidTest = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
const ceas = { setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {} }
function motor(s, uid = U1) {
  const m = creeazaMotorChat({ client: clientFals(s, uid), userId: uid, mediu: { ...mediuFals(), stocare: stocareMemorie(), uuid: uuidTest, timeoutMs: 99999, ...ceas } })
  motoare.push(m)
  return m
}
const profile = (s, eu = 'POPESCU ANA') => s.profiles.push({ id: U1, name: eu }, { id: U2, name: 'IONESCU DAN' }, { id: U3, name: 'IONESCU DANA' })
const citiriMentiuni = s => s.cereri.filter(q => q.tabel === 'chat_messages' && q.ilike)

describe('semnul „@” din lista conversațiilor', () => {
  it('doar conversațiile cu o mențiune NECITITĂ a mea, de la altcineva; dispare după citire', async () => {
    const s = serverFals(); profile(s)
    const A = s.adaugaChat({ name: 'A', members: [U1, U2, U3] })
    const B = s.adaugaChat({ name: 'B', members: [U1, U2] })
    const C = s.adaugaChat({ name: 'C', members: [U1, U2] })
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'vezi @popescu ana, te rog' })
    s.adaugaMesaj({ chat_id: B, sender_id: U2, content: 'pentru @POPESCU ANAMARIA și ana@POPESCU ANA.ro' })  // ILIKE prinde, contractul nu
    s.adaugaMesaj({ chat_id: B, sender_id: U1, content: 'eu scriu @POPESCU ANA' })                         // al meu: nu contează
    s.adaugaMesaj({ chat_id: C, sender_id: U2, content: '@POPESCU ANA vechi' })
    s.chat_members.find(x => x.chat_id === C && x.user_id === U1).last_read_at = s.ceas()               // C citit după mențiune
    s.adaugaMesaj({ chat_id: C, sender_id: U2, content: 'nou, fără mențiune' })
    const m = motor(s)
    await m.incarcaChats()
    await pana(() => Object.keys(m.stare().mentiuni).length > 0)
    expect(m.stare().mentiuni).toEqual({ [A]: true })
    // o singură citire (pagina nu e plină), cu filtrele pe server: fără mesajele mele, nesterse, tiparul numelui meu
    const q = citiriMentiuni(s)
    expect(q).toHaveLength(1)
    expect(q[0].ilike).toEqual(['content', '%@POPESCU ANA%'])
    expect(q[0].neq).toEqual([['sender_id', U1]])
    expect(q[0].eq).toEqual([['deleted', false]])
    // conversația A citită → la următoarea citire a listei semnul nu mai e
    await m.deschideConversatie(A); m.seteazaVizibil(true)
    await pana(() => s.rpc.some(x => x.fn === 'fn_chat_mark_read'))
    await m.incarcaChats(); await asteapta()
    expect(m.stare().mentiuni).toEqual({})
  })

  it('fără necitite: nicio citire de mențiuni; numele meu cu caractere LIKE speciale se scapă', async () => {
    const s = serverFals(); profile(s, 'POP_A 50%')
    const A = s.adaugaChat({ name: 'A' })
    const m = motor(s)
    await m.incarcaChats(); await asteapta()
    expect(citiriMentiuni(s)).toHaveLength(0)
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'hei @POPxA 50% și @POP_A 50x' })                 // ar prinde un tipar nescăpat
    await m.incarcaChats(); await asteapta()
    expect(citiriMentiuni(s).at(-1).ilike).toEqual(['content', '%@POP\\_A 50\\%%'])
    expect(m.stare().mentiuni).toEqual({})
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'acum @pop_a 50%!' })
    await m.incarcaChats()
    await pana(() => m.stare().mentiuni[A] === true)
  })

  it('eroarea citirii mențiunilor nu strică lista: conversațiile rămân, fără eroare de listă, semnul rămâne cel știut', async () => {
    const s = serverFals(); profile(s)
    const A = s.adaugaChat({ name: 'A' })
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: '@POPESCU ANA salut' })
    const m = motor(s)
    await m.incarcaChats()
    await pana(() => m.stare().mentiuni[A] === true)
    s.laCerere = f => { if (f.ilike) throw new Error('cădere de rețea') }
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'încă unul' })
    await m.incarcaChats(); await asteapta()
    expect(m.stare().chatsEroare).toBeNull()
    expect(m.stare().chats.find(c => c.id === A).unread_count).toBe(2)
    expect(m.stare().mentiuni).toEqual({ [A]: true })
  })
})

describe('notificarea din aplicație', () => {
  it('mesajul care mă menționează: „<prenume> te-a menționat în <chat>”; altfel textul obișnuit; „fără sunet” rămâne fără notificare', async () => {
    const s = serverFals(); profile(s)
    const tacut = s.adaugaChat({ name: 'Tăcut', muted: { [U1]: true } })
    const A = s.adaugaChat({ name: 'Șantier', members: [U1, U2, U3] })
    const m = motor(s)
    m.porneste()
    await m.incarcaChats(); await asteapta()
    const ev = []
    m.laEveniment(e => ev.push(e))
    s.emite('INSERT', s.adaugaMesaj({ chat_id: A, sender_id: U2, content: '@Popescu Ana vino la poartă' }))
    await asteapta()
    s.emite('INSERT', s.adaugaMesaj({ chat_id: A, sender_id: U3, content: 'scrie la x@Popescu Ana' }))
    await asteapta()
    s.emite('INSERT', s.adaugaMesaj({ chat_id: tacut, sender_id: U2, content: '@POPESCU ANA în liniște' }))
    await asteapta()
    expect(ev.map(e => [e.chatId, e.mentiune, e.corp])).toEqual([
      [A, true, 'DAN te-a menționat în Șantier\n@Popescu Ana vino la poartă'],
      [A, false, 'IONESCU DANA: scrie la x@Popescu Ana'],
    ])
  })
})

describe('recunoașterea pe membrii conversației, nu pe tot ce s-a citit (Jak r1)', () => {
  it('„@POPESCU ANA MARIA” e pentru ea doar în grupul în care e membră; în celălalt rămâne mențiunea mea', async () => {
    const s = serverFals(); profile(s)
    s.profiles.find(x => x.id === U3).name = 'POPESCU  ANA MARIA'                                          // spații duble în profil
    const A = s.adaugaChat({ name: 'A', members: [U1, U2, U3] })
    const B = s.adaugaChat({ name: 'B', members: [U1, U2] })
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: '@POPESCU ANA MARIA vino' })
    s.adaugaMesaj({ chat_id: B, sender_id: U2, content: '@POPESCU ANA MARIA vino' })
    const m = motor(s)
    m.porneste()
    await m.incarcaChats()
    await pana(() => Object.keys(m.stare().mentiuni).length > 0)
    expect(m.stare().mentiuni).toEqual({ [B]: true })
    const ev = []
    m.laEveniment(e => ev.push(e))
    s.emite('INSERT', s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'iar @POPESCU ANA MARIA' }))
    await asteapta()
    s.emite('INSERT', s.adaugaMesaj({ chat_id: B, sender_id: U2, content: 'iar @POPESCU ANA MARIA' }))
    await asteapta()
    expect(ev.map(e => [e.chatId, e.mentiune])).toEqual([[A, false], [B, true]])
  })
})

describe('mențiunea mai veche decât pagina încărcată (Jak r1)', () => {
  it('se știe la deschidere (fără cele citite) și se aduce la cerere', async () => {
    const s = serverFals(); profile(s)
    const A = s.adaugaChat({ name: 'A' })
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: '@POPESCU ANA citită deja' })
    s.chat_members.find(x => x.chat_id === A && x.user_id === U1).last_read_at = s.ceas()
    const tinta = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: '@POPESCU ANA veche' })
    for (let i = 0; i < 120; i++) s.adaugaMesaj({ chat_id: A, sender_id: U2, content: `mesaj ${i}` })
    const m = motor(s)
    await m.incarcaChats()
    await m.deschideConversatie(A)
    await pana(() => m.stare().conv.mentiuniVechi != null)
    expect(m.stare().conv.mentiuniVechi.map(x => x.id)).toEqual([tinta.id])
    expect(m.stare().conv.mesaje).toHaveLength(50)
    expect(await m.incarcaPanaLa(tinta.id)).toBe('gasit')
    expect(m.stare().conv.mesaje.some(x => x.id === tinta.id)).toBe(true)
    expect(await m.incarcaPanaLa(999999)).toBe('disparut')
  })
  it('peste 200 de suprapuneri respinse nu ascund mențiunea de după ele; eroarea la aducere = „oprit”, reluabil (Jak r2)', async () => {
    const s = serverFals(); profile(s)
    s.profiles.find(x => x.id === U3).name = ' POPESCU ANA MARIA'                                         // spațiu la început în profil
    const A = s.adaugaChat({ name: 'A', members: [U1, U2, U3] })
    s.adaugaMesaj({ chat_id: A, sender_id: U2, content: 'început' })
    s.chat_members.find(x => x.chat_id === A && x.user_id === U1).last_read_at = s.ceas()
    for (let i = 0; i < 210; i++) s.adaugaMesaj({ chat_id: A, sender_id: U2, content: `@POPESCU ANA MARIA ${i}` })
    const tinta = s.adaugaMesaj({ chat_id: A, sender_id: U2, content: '@POPESCU ANA' })
    for (let i = 0; i < 60; i++) s.adaugaMesaj({ chat_id: A, sender_id: U2, content: `mesaj ${i}` })
    const m = motor(s)
    await m.incarcaChats()
    await m.deschideConversatie(A)
    await pana(() => m.stare().conv.mentiuniVechi != null)
    expect(m.stare().conv.mentiuniVechi.map(x => x.id)).toEqual([tinta.id])
    s.offline = true
    expect(await m.incarcaPanaLa(tinta.id)).toBe('oprit')
    s.offline = false
    expect(await m.incarcaPanaLa(tinta.id)).toBe('gasit')
  })
})
