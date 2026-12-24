// Motorul chat-ului pe un server FALS (chatFals.testutil.js, date inventate): scenariile din brief — peste 200 de mesaje, confirmare
// pierdută, două file, schimbare rapidă de chat, offline → online, migrare neaplicată — plus reconcilierea după Realtime pierdut,
// citit doar când e vizibil, „fără sunet”, legăturile pozelor reînnoite, pozele fără dubluri și fără fișiere orfane.
// Valorile așteptate vin din serverul fals (sursă independentă de motor), nu din codul testat.
import { describe, it, expect, afterEach } from 'vitest'
import { creeazaMotorChat, stocareMemorie } from './chatMotor.js'
import { mesajeAfisate, citesteCoada, cheieCoada } from './chatLogica.js'
import { serverFals, clientFals, mediuFals, lacateComune, asteapta, pana, U1, U2, U3 } from './chatFals.testutil.js'

// ceas manual: temporizările motorului (reîncercări, reîmprospătarea listei) pornesc doar când le cere testul
function ceasManual() {
  let n = 0
  const t = new Map()
  return {
    setTimeout: (f, ms) => { const id = ++n; t.set(id, { f, ms }); return id },
    clearTimeout: id => { t.delete(id) },
    setInterval: () => ++n, clearInterval: () => {},
    // rulează temporizările (în afara limitei de timp a cererilor, care e 99999 ms în teste)
    ruleaza: () => { const de = [...t.entries()].filter(([, x]) => x.ms !== 99999); de.forEach(([id]) => t.delete(id)); de.forEach(([, x]) => x.f()); return de.length },
    in_asteptare: () => [...t.values()].filter(x => x.ms !== 99999).map(x => x.ms),
  }
}

const motoare = []
afterEach(() => { motoare.splice(0).forEach(m => m.opreste()) })
let nUuid = 0
const uuidTest = () => `00000000-0000-4000-8000-${String(++nUuid).padStart(12, '0')}`

function motor(s, { uid = U1, stocare = stocareMemorie(), mediu = mediuFals(), ceas = ceasManual(), acum } = {}) {
  const m = creeazaMotorChat({ client: clientFals(s, uid), userId: uid, mediu: { ...mediu, stocare, uuid: uuidTest, timeoutMs: 99999, ...ceas, ...(acum ? { acum } : {}) } })
  motoare.push(m)
  return { m, stocare, mediu, ceas }
}
const afisate = m => { const st = m.stare(); return mesajeAfisate(st.conv.mesaje, [...st.coada, ...st.imagini], st.conv.chatId) }

describe('paginare: ultimele 50, apoi „mesaje mai vechi” pe cursor (created_at, id)', () => {
  it('peste 200 de mesaje (unele cu același moment): ultimele 50 la deschidere, apoi tot istoricul, în ordine, fără dubluri', async () => {
    const s = serverFals()
    const chat = s.adaugaChat()
    // 230 de mesaje; câte trei au exact același created_at (ordinea se decide pe id)
    for (let i = 0; i < 230; i++) {
      const t = s.ceas()
      s.adaugaMesaj({ chat_id: chat, content: `m${i}`, created_at: t })
      if (i % 10 === 0) { s.adaugaMesaj({ chat_id: chat, content: `m${i}b`, created_at: t }); s.adaugaMesaj({ chat_id: chat, content: `m${i}c`, created_at: t }); i += 2 }
    }
    const asteptate = [...s.chat_messages].sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id - b.id)).map(x => x.content)
    expect(asteptate.length).toBeGreaterThan(200)
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    let c = m.stare().conv
    expect(c.mesaje.map(x => x.content)).toEqual(asteptate.slice(-50))
    expect(c.areMaiVechi).toBe(true)
    for (let i = 0; i < 10 && m.stare().conv.areMaiVechi; i++) await m.incarcaMaiVechi()
    c = m.stare().conv
    expect(c.mesaje.map(x => x.content)).toEqual(asteptate)
    expect(new Set(c.mesaje.map(x => x.id)).size).toBe(asteptate.length)
    expect(c.areMaiVechi).toBe(false)
    // cererile au cerut ordinea descrescătoare (created_at, id) cu limită 50 și filtrul pe server înainte de limită
    const citiri = s.cereri.filter(q => q.tabel === 'chat_messages' && q.op === 'select')
    expect(citiri.every(q => q.lim === 50 && q.eq.some(([k, v]) => k === 'deleted' && v === false))).toBe(true)
  })
})

describe('trimitere: client_id, coada locală, stări', () => {
  it('apare imediat „în așteptare”, apoi trimis; o singură dată în bază și pe ecran', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    const { m, stocare } = motor(s)
    await m.deschideConversatie(chat)
    const r = m.trimiteText(chat, '  salut  ')
    expect(r.ok).toBe(true)
    // imediat: în coadă (stocare) și pe ecran, în așteptare
    expect(citesteCoada(stocare, U1).map(x => [x.content, x.stare])).toEqual([['salut', 'asteptare']])
    expect(afisate(m).at(-1)).toMatchObject({ local: true, stare: 'asteptare', content: 'salut' })
    await pana(() => m.stare().coada.length === 0)
    expect(s.chat_messages.filter(x => x.content === 'salut')).toHaveLength(1)
    expect(s.chat_messages.find(x => x.content === 'salut').client_id).toBe(r.client_id)
    expect(afisate(m).filter(x => x.content === 'salut')).toHaveLength(1)
    expect(afisate(m).at(-1).local).toBeUndefined()
  })

  it('confirmare pierdută (scris în bază, răspunsul nu ajunge, fără Realtime): rămâne în așteptare, reluarea cu aceeași cheie NU dublează', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    const { m, ceas } = motor(s)
    await m.deschideConversatie(chat)
    s.realtimeOprit = true
    s.pierdeConfirmari = 1
    const r = m.trimiteText(chat, 'comanda la 8')
    await asteapta()
    expect(s.chat_messages.filter(x => x.content === 'comanda la 8')).toHaveLength(1)     // a ajuns în bază
    expect(m.stare().coada).toMatchObject([{ client_id: r.client_id, stare: 'asteptare', incercari: 1 }])
    expect(ceas.in_asteptare()).toContain(2000)                                         // reîncercare programată
    ceas.ruleaza()
    await pana(() => m.stare().coada.length === 0)
    expect(s.chat_messages.filter(x => x.content === 'comanda la 8')).toHaveLength(1)
    // a doua inserare a primit 23505 → rândul existent citit după (sender_id, client_id)
    const ins = s.cereri.filter(q => q.tabel === 'chat_messages' && q.op === 'insert')
    expect(ins.map(q => q.rand.client_id)).toEqual([r.client_id, r.client_id])
    expect(afisate(m).filter(x => x.content === 'comanda la 8')).toHaveLength(1)
  })

  it('refuz sigur (nu ești membru): „eșuat”, fără reîncercare automată; Reîncearcă / Șterge la alegerea omului', async () => {
    const s = serverFals(); const chat = s.adaugaChat({ members: [U2, U3] })
    const { m, ceas } = motor(s)
    m.trimiteText(chat, 'nu am voie')
    await pana(() => m.stare().coada[0]?.stare === 'esuat')
    expect(m.stare().coada[0].motiv).toMatch(/row-level security/)
    expect(ceas.in_asteptare()).not.toContain(2000)
    m.reincearca(m.stare().coada[0].client_id)
    await pana(() => s.cereri.filter(q => q.op === 'insert').length === 2)
    await pana(() => m.stare().coada[0]?.stare === 'esuat')
    await m.renunta(m.stare().coada[0].client_id)
    expect(m.stare().coada).toEqual([])
    expect(s.chat_messages).toHaveLength(0)
  })

  it('peste 4000 de caractere = refuz local (nu se taie), nimic în coadă', () => {
    const s = serverFals(); const chat = s.adaugaChat()
    const { m } = motor(s)
    const r = m.trimiteText(chat, 'x'.repeat(4001))
    expect(r.ok).toBe(false)
    expect(r.motiv).toMatch(/4000/)
    expect(m.stare().coada).toEqual([])
  })
})

describe('offline → online și reîncărcarea paginii', () => {
  it('mesajele scrise fără internet rămân în coadă după reîncărcare și pleacă în ordine la revenirea internetului', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    const stocare = stocareMemorie()
    const locks = lacateComune()
    s.offline = true
    const a = motor(s, { stocare, mediu: mediuFals({ onLine: false, locks }) })
    a.m.trimiteText(chat, 'primul'); a.m.trimiteText(chat, 'al doilea')
    await asteapta()
    expect(citesteCoada(stocare, U1).map(x => [x.content, x.incercari])).toEqual([['primul', 0], ['al doilea', 0]])   // fără internet nu pleacă nimic
    expect(s.chat_messages).toHaveLength(0)
    a.m.opreste()                                                              // fila se închide / pagina se reîncarcă
    const b = motor(s, { stocare, mediu: mediuFals({ onLine: false, locks }) })
    b.m.porneste()
    await asteapta()
    expect(b.m.stare().coada.map(x => [x.content, x.stare])).toEqual([['primul', 'asteptare'], ['al doilea', 'asteptare']])
    s.offline = false
    b.mediu.navigatorul.onLine = true
    b.mediu.fereastra.dispatchEvent(new Event('online'))
    await pana(() => b.m.stare().coada.length === 0)
    expect(s.chat_messages.map(x => x.content)).toEqual(['primul', 'al doilea'])
    expect(new Set(s.chat_messages.map(x => x.client_id)).size).toBe(2)
  })
})

describe('două file ale aceluiași om', () => {
  for (const cuLacate of [true, false]) {
    it(`golesc aceeași coadă fără dubluri (${cuLacate ? 'Web Locks' : 'fără Web Locks: fiecare filă trimite ce a scris'}, cu și fără migrare)`, async () => {
      for (const areClientId of [true, false]) {
        const s = serverFals({ areClientId }); const chat = s.adaugaChat()
        const stocare = stocareMemorie()
        const locks = cuLacate ? lacateComune() : null
        const a = motor(s, { stocare, mediu: mediuFals({ locks, onLine: false }) })
        const b = motor(s, { stocare, mediu: mediuFals({ locks, onLine: false }) })
        a.m.porneste(); b.m.porneste()
        // adăugări intercalate din cele două file: fiecare mesaj pe cheia lui, niciunul nu se pierde
        a.m.trimiteText(chat, 'unu'); b.m.trimiteText(chat, 'trei'); a.m.trimiteText(chat, 'doi')
        await asteapta()
        expect(citesteCoada(stocare, U1).map(x => x.content)).toEqual(['unu', 'trei', 'doi'])
        expect(b.m.stare().coada).toHaveLength(3)
        // ambele file revin online în același timp
        for (const f of [a, b]) f.mediu.navigatorul.onLine = true
        a.mediu.fereastra.dispatchEvent(new Event('online'))
        b.mediu.fereastra.dispatchEvent(new Event('online'))
        await pana(() => citesteCoada(stocare, U1).length === 0)
        await asteapta()
        expect(s.chat_messages.map(x => x.content).sort()).toEqual(['doi', 'trei', 'unu'])
        // fiecare mesaj o singură dată în bază. Cu Web Locks: o singură cerere pe mesaj (fără migrare, fiecare filă află o dată că lipsește
        // coloana: acea cerere n-a scris nimic). Fără Web Locks, cu client_id dovedit, ambele file pot încerca: serverul refuză dublura (23505)
        const scrieri = s.cereri.filter(q => q.op === 'insert' && (areClientId || !('client_id' in q.rand)))
        if (cuLacate || !areClientId) expect(scrieri).toHaveLength(3)
        else expect(new Set(scrieri.map(q => q.rand.client_id)).size).toBe(3)
        if (areClientId) expect(new Set(s.chat_messages.map(x => x.client_id)).size).toBe(3)
        // cealaltă filă află din evenimentul de stocare
        b.m._intern.laStocare({ key: cheieCoada(U1) + 'x' })
        expect(b.m.stare().coada).toEqual([])
        a.m.opreste(); b.m.opreste()
      }
    })
  }
  it('fără Web Locks și fără migrare: mesajul rămas de la o filă închisă nu pleacă singur; omul îl preia cu „Trimite de aici”', async () => {
    const s = serverFals({ areClientId: false }); const chat = s.adaugaChat()
    const stocare = stocareMemorie()
    const a = motor(s, { stocare, mediu: mediuFals({ onLine: false }) })
    a.m.trimiteText(chat, 'rămas')
    await asteapta()
    a.m.opreste()
    const b = motor(s, { stocare })
    b.m.porneste()
    await b.m.deschideConversatie(chat)
    await asteapta()
    expect(s.chat_messages).toHaveLength(0)
    expect(b.m.stare().preluareManuala).toBe(true)
    const el = b.m.stare().coada[0]
    expect(el.tab).not.toBe(b.m.stare().tabId)
    expect(b.ceas.in_asteptare()).not.toContain(2000)                       // nicio reîncercare în buclă pe un mesaj străin
    b.m.reincearca(el.client_id)
    await pana(() => b.m.stare().coada.length === 0)
    expect(s.chat_messages.map(x => x.content)).toEqual(['rămas'])
  })
  it('fără Web Locks, mesajul altei file pleacă SINGUR îndată ce serverul dovedește client_id (nu rămâne blocat fără buton)', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    const stocare = stocareMemorie()
    const a = motor(s, { stocare, mediu: mediuFals({ onLine: false }) })
    a.m.trimiteText(chat, 'de la fila închisă')
    await asteapta()
    a.m.opreste()
    const b = motor(s, { stocare })
    b.m.porneste()
    await asteapta()
    expect(b.m.stare().suportClientId).toBe(null)                           // încă nedovedit: „Trimite de aici” e vizibil
    expect(b.m.stare().preluareManuala).toBe(true)
    expect(s.chat_messages).toHaveLength(0)
    await b.m.deschideConversatie(chat)                                     // citirea dovedește coloana client_id
    await pana(() => b.m.stare().coada.length === 0)
    expect(b.m.stare().preluareManuala).toBe(false)
    expect(s.chat_messages.map(x => x.content)).toEqual(['de la fila închisă'])
  })
  it('lacăt ocupat de altă filă: nimic nu se trimite de aici, se reîncearcă mai târziu', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    const stocare = stocareMemorie()
    const locks = lacateComune()
    let elib
    const tinut = locks.request('gazpet_chat_lacat:' + U1, {}, () => new Promise(r => { elib = r }))   // fila A trimite chiar acum
    const b = motor(s, { stocare, mediu: mediuFals({ locks }) })
    b.m.trimiteText(chat, 'aștept rândul')
    await asteapta()
    expect(s.chat_messages).toHaveLength(0)
    expect(b.ceas.in_asteptare()).toContain(10000)
    elib(); await tinut
    b.ceas.ruleaza()
    await pana(() => b.m.stare().coada.length === 0)
    expect(s.chat_messages.map(x => x.content)).toEqual(['aștept rândul'])
  })
})

describe('ieșirea din cont (SIGNED_OUT) cât o trimitere e în drum', () => {
  it('INSERT în drum: după logout nimic nu mai scrie în stocare și nu mai pleacă nicio cerere', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    const { m, stocare } = motor(s)
    m.porneste(); await asteapta()
    s.realtimeOprit = true
    const elib = s.opreste('chat_messages:insert')
    m.trimiteText(chat, 'pleacă?')
    await asteapta(3)
    s.emiteAuth('SIGNED_OUT')
    expect(stocare.length).toBe(0)
    const n = s.cereri.length
    elib(); await asteapta()
    expect(stocare.length).toBe(0)                            // confirmarea întârziată nu readuce coada
    expect(s.cereri.length).toBe(n)
  })
  it('citirea după 23505 în drum: după logout nu reface coada și nu mai trimite', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    const { m, stocare, ceas } = motor(s)
    m.porneste(); await asteapta()
    s.realtimeOprit = true
    s.pierdeConfirmari = 1
    m.trimiteText(chat, 'dublu?')
    await asteapta()
    expect(citesteCoada(stocare, U1)).toHaveLength(1)
    const elib = s.opreste('chat_messages:select')           // a doua încercare: INSERT → 23505, apoi citirea după cheie se agață
    ceas.ruleaza()
    await pana(() => s.cereri.filter(q => q.op === 'insert').length === 2)
    await asteapta(3)
    s.emiteAuth('SIGNED_OUT')
    expect(stocare.length).toBe(0)
    const n = s.cereri.length
    elib(); await asteapta()
    expect(stocare.length).toBe(0)
    expect(s.cereri.length).toBe(n)
    expect(m.stare().coada).toEqual([])
  })
})

describe('schimbare rapidă de chat', () => {
  it('răspunsul întârziat al conversației părăsite nu ajunge în conversația nouă', async () => {
    const s = serverFals(); const A = s.adaugaChat({ name: 'A' }); const B = s.adaugaChat({ name: 'B' })
    s.adaugaMesaj({ chat_id: A, content: 'din A' }); s.adaugaMesaj({ chat_id: B, content: 'din B' })
    const { m } = motor(s)
    const elibereaza = s.opreste('chat_messages')        // prima citire de mesaje (a lui A) rămâne agățată
    const pA = m.deschideConversatie(A)
    await asteapta(3)
    await m.deschideConversatie(B)
    expect(m.stare().conv.mesaje.map(x => x.content)).toEqual(['din B'])
    elibereaza()
    await pA
    await asteapta()
    expect(m.stare().conv.chatId).toBe(B)
    expect(m.stare().conv.mesaje.map(x => x.content)).toEqual(['din B'])
  })
})

describe('migrarea chat-ului NEaplicată (comportamentul de azi, fără eroare vizibilă)', () => {
  it('citire, trimitere, confirmare pierdută, crearea unui grup: toate merg fără client_id și fără fn_chat_creeaza', async () => {
    const s = serverFals({ areClientId: false, areFnCreeaza: false }); const chat = s.adaugaChat()
    s.adaugaMesaj({ chat_id: chat, content: 'vechi' })
    const { m, ceas } = motor(s)
    await m.deschideConversatie(chat)
    expect(m.stare().conv.eroare).toBeNull()
    expect(m.stare().conv.mesaje.map(x => x.content)).toEqual(['vechi'])
    expect(m.stare().suportClientId).toBe(false)
    m.trimiteText(chat, 'nou')
    await pana(() => m.stare().coada.length === 0)
    expect(s.chat_messages.map(x => x.content)).toEqual(['vechi', 'nou'])
    // confirmare pierdută fără client_id: nu se poate dovedi că a ajuns → „necunoscut”, fără retrimitere singură (nicio dublură);
    // omul vede rândul în conversație și șterge copia locală
    s.realtimeOprit = true
    s.pierdeConfirmari = 1
    const r2 = m.trimiteText(chat, 'fără dublură')
    await asteapta()
    expect(m.stare().coada).toMatchObject([{ stare: 'asteptare', incercari: 1 }])
    ceas.ruleaza()
    await pana(() => m.stare().coada[0]?.stare === 'necunoscut')
    await asteapta()
    expect(s.chat_messages.filter(x => x.content === 'fără dublură')).toHaveLength(1)
    expect(ceas.in_asteptare()).not.toContain(5000)                          // nu se mai reia singur
    await m.renunta(r2.client_id)
    expect(m.stare().coada).toEqual([])
    expect(s.chat_messages.filter(x => x.content === 'fără dublură')).toHaveLength(1)
    // grupul nou: calea de azi (două scrieri)
    const r = await m.creeazaChat({ nume: 'Grup nou', emoji: '🚛' })
    expect(r.ok).toBe(true)
    expect(s.chat_members.find(x => x.chat_id === r.id && x.user_id === U1)?.member_role).toBe('admin')
    expect(m.stare().chats.some(c => c.id === r.id)).toBe(true)
    expect(m.stare().chatsEroare).toBeNull()
  })
  it('fără migrare, un text identic trimis de pe ALT dispozitiv nu e luat drept confirmarea mesajului local; omul decide', async () => {
    const s = serverFals({ areClientId: false }); const chat = s.adaugaChat()
    const { m, ceas } = motor(s)
    await m.deschideConversatie(chat)                                       // află că lipsește coloana client_id
    s.realtimeOprit = true
    s.offline = true                                                         // cererea pleacă, răspunsul nu vine (n-a scris nimic)
    const r = m.trimiteText(chat, 'DA')
    await asteapta()
    expect(m.stare().coada).toMatchObject([{ stare: 'asteptare', incercari: 1 }])
    s.offline = false
    s.adaugaMesaj({ chat_id: chat, sender_id: U1, content: 'DA' })           // același om, alt dispozitiv, ALT mesaj
    ceas.ruleaza()
    await pana(() => m.stare().coada[0]?.stare === 'necunoscut')
    await asteapta()
    expect(s.chat_messages.filter(x => x.content === 'DA')).toHaveLength(1)  // nimic retrimis singur, nimic „confirmat” după conținut
    expect(afisate(m).at(-1)).toMatchObject({ local: true, stare: 'necunoscut', content: 'DA' })
    m.reincearca(r.client_id)                                                // omul a verificat: al lui nu e acolo
    await pana(() => m.stare().coada.length === 0)
    expect(s.chat_messages.filter(x => x.content === 'DA')).toHaveLength(2)
  })
  it('cu migrarea aplicată, grupul se creează printr-un singur apel atomic', async () => {
    const s = serverFals(); const { m } = motor(s)
    const r = await m.creeazaChat({ nume: '  Echipa  ' })
    expect(r.ok).toBe(true)
    expect(s.rpc.filter(x => x.fn === 'fn_chat_creeaza')).toEqual([{ fn: 'fn_chat_creeaza', uid: U1, args: { p_nume: 'Echipa', p_descriere: null, p_emoji: '💬', p_membri: [] } }])
    expect(s.cereri.filter(q => q.op === 'insert')).toEqual([])
  })
})

describe('reconcilierea după pierderea Realtime (conversația deschisă, nu doar lista)', () => {
  it('mesajele scrise cât Realtime era căzut (peste o pagină), editările și ștergerile apar la reconectare', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    for (let i = 0; i < 60; i++) s.adaugaMesaj({ chat_id: chat, content: `vechi${i}` })
    const { m } = motor(s)
    m.porneste()
    await m.deschideConversatie(chat)
    await asteapta()
    expect(m.stare().conv.mesaje).toHaveLength(50)
    s.deconecteaza()
    const editat = s.chat_messages.find(x => x.content === 'vechi58'); editat.content = 'vechi58 (corectat)'; editat.edited_at = s.ceas()
    s.chat_messages.find(x => x.content === 'vechi59').deleted = true
    for (let i = 0; i < 120; i++) s.adaugaMesaj({ chat_id: chat, content: `lipsa${i}` })
    await asteapta()
    expect(m.stare().conv.mesaje.some(x => x.content === 'lipsa0')).toBe(false)
    s.reconecteaza()
    await pana(() => m.stare().conv.mesaje.some(x => x.content === 'lipsa119'))
    await asteapta()
    const c = m.stare().conv.mesaje.map(x => x.content)
    expect(c.filter(x => x.startsWith('lipsa'))).toEqual(Array.from({ length: 120 }, (_, i) => `lipsa${i}`))
    expect(c).toContain('vechi58 (corectat)')
    expect(c).not.toContain('vechi59')
    expect(c.slice(0, 2)).toEqual(['vechi10', 'vechi11'])
  })
  it('un mesaj Realtime recent NU devine cursor: golul dinaintea lui se recuperează (122 pe server, toate accesibile)', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    s.adaugaMesaj({ chat_id: chat, content: 'm0' })
    const { m } = motor(s)
    m.porneste()
    await m.deschideConversatie(chat)
    await asteapta()
    expect(m.stare().conv.areMaiVechi).toBe(false)
    s.realtimeOprit = true                                // evenimentele se pierd fără ca canalul să-și fi schimbat încă starea
    for (let i = 1; i <= 120; i++) s.adaugaMesaj({ chat_id: chat, content: `m${i}` })
    s.realtimeOprit = false
    s.emite('INSERT', s.adaugaMesaj({ chat_id: chat, content: 'm121' }))
    expect(m.stare().conv.mesaje.map(x => x.content)).toEqual(['m0', 'm121'])
    m._intern.laRevenire()                                 // fereastra revine / reconectare
    await pana(() => m.stare().conv.mesaje.length === 122)
    await asteapta()
    const asteptate = [...s.chat_messages].sort((a, b) => a.id - b.id).map(x => x.content)
    expect(m.stare().conv.mesaje.map(x => x.content)).toEqual(asteptate)
    expect(m.stare().conv.areMaiVechi).toBe(false)
    expect(m.stare().conv.ancora.content).toBe('m121')
  })
  it('mesaje sosite ÎNTRE pașii reconcilierii (fără Realtime): fereastra nu mută ancora peste gol; reconcilierea se reia și îl închide', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    s.adaugaMesaj({ chat_id: chat, content: 'm0' })
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    s.realtimeOprit = true
    let adaugat = false
    // după golul gol (pasul 1), chiar la recitirea după id (pasul 2), sosesc 120 de mesaje; fereastra (pasul 3) vede doar ultimele 50
    s.laCerere = q => {
      if (q.tabel === 'chat_messages' && q.in && !adaugat) { adaugat = true; for (let i = 1; i <= 120; i++) s.adaugaMesaj({ chat_id: chat, content: `m${i}` }) }
    }
    await m.sincronizeaza()
    await pana(() => m.stare().conv.mesaje.length === 121)
    await asteapta()
    const asteptate = [...s.chat_messages].sort((a, b) => a.id - b.id).map(x => x.content)
    expect(m.stare().conv.mesaje.map(x => x.content)).toEqual(asteptate)
    expect(m.stare().conv.areMaiVechi).toBe(false)
    expect(m.stare().conv.ancora.content).toBe('m120')
  })
  it('trafic mai rapid decât reconcilierea (60 de mesaje între pași la fiecare rundă): bucla se oprește, conversația se reîncarcă de la capăt', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    s.adaugaMesaj({ chat_id: chat, content: 'm0' })
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    s.realtimeOprit = true
    let n = 0, runde = 0
    s.laCerere = q => {
      if (q.tabel === 'chat_messages' && q.in && runde < 1000) { runde++; for (let i = 0; i < 60; i++) s.adaugaMesaj({ chat_id: chat, content: `t${++n}` }) }
    }
    const inainte = s.cereri.length
    await m.sincronizeaza()
    await asteapta(60)
    s.laCerere = null
    expect(runde).toBeLessThanOrEqual(3)                                      // cel mult 3 reluări, apoi reîncărcare
    expect(s.cereri.length - inainte).toBeLessThan(40)
    const toate = [...s.chat_messages].sort((a, b) => a.id - b.id).map(x => x.content)
    expect(m.stare().conv.mesaje.map(x => x.content)).toEqual(toate.slice(-50))   // ultimele 50, continue
    expect(m.stare().conv.areMaiVechi).toBe(true)
    for (let i = 0; i < 10 && m.stare().conv.areMaiVechi; i++) await m.incarcaMaiVechi()
    expect(m.stare().conv.mesaje.map(x => x.content)).toEqual(toate)          // tot istoricul accesibil, fără găuri
  })
  it('limita nu se ocolește printr-o reluare deja cerută: fereastra revine (focus) în FIECARE rundă, tot cel mult 3 runde', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    s.adaugaMesaj({ chat_id: chat, content: 'm0' })
    const { m } = motor(s)
    await m.deschideConversatie(chat)
    s.realtimeOprit = true
    let n = 0, runde = 0
    s.laCerere = q => {
      if (q.tabel === 'chat_messages' && q.in && runde < 1000) {
        runde++
        for (let i = 0; i < 60; i++) s.adaugaMesaj({ chat_id: chat, content: `t${++n}` })
        m._intern.laRevenire()                                                 // eveniment în timpul rundei → reluare cerută
      }
    }
    await m.sincronizeaza()
    await asteapta(60)
    s.laCerere = null
    expect(runde).toBeLessThanOrEqual(3)
    const toate = [...s.chat_messages].sort((a, b) => a.id - b.id).map(x => x.content)
    expect(m.stare().conv.mesaje.map(x => x.content)).toEqual(toate.slice(-50))
  })
  it('Realtime aduce mesajele și ștergerile pe loc', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    const { m } = motor(s)
    m.porneste()
    await m.deschideConversatie(chat)
    await asteapta()
    const r = s.adaugaMesaj({ chat_id: chat, content: 'live' }); s.emite('INSERT', r)
    expect(m.stare().conv.mesaje.map(x => x.content)).toEqual(['live'])
    s.emite('UPDATE', { ...r, deleted: true })
    expect(m.stare().conv.mesaje).toEqual([])
  })
})

describe('citit, notificări, legături poze, ciorne', () => {
  it('citit doar când conversația e chiar vizibilă (și fila nu e ascunsă); eroarea RPC se vede', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    s.adaugaMesaj({ chat_id: chat, content: 'de citit' })
    const { m, mediu } = motor(s)
    m.porneste()
    await m.incarcaChats()
    await m.deschideConversatie(chat)
    await asteapta()
    expect(s.rpc.filter(x => x.fn === 'fn_chat_mark_read')).toHaveLength(0)       // panoul închis / lista pe telefon
    mediu.documentul.visibilityState = 'hidden'
    m.seteazaVizibil(true)
    await asteapta()
    expect(s.rpc.filter(x => x.fn === 'fn_chat_mark_read')).toHaveLength(0)       // fila e în fundal
    mediu.documentul.visibilityState = 'visible'
    mediu.documentul.dispatchEvent(new Event('visibilitychange'))
    await pana(() => s.rpc.filter(x => x.fn === 'fn_chat_mark_read').length === 1)
    expect(m.stare().chats[0].unread_count).toBe(0)
    expect(m.stare().totalNecitite).toBe(0)
  })

  it('Realtime căzut: lista (polling) vede un necitit nou → NU se marchează citit până nu e adus pe ecran; reconcilierea eșuată nu marchează', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    s.adaugaMesaj({ chat_id: chat, content: 'primul' })
    const { m } = motor(s)
    m.porneste()
    await m.incarcaChats()
    await m.deschideConversatie(chat)
    m.seteazaVizibil(true)
    await pana(() => s.rpc.filter(x => x.fn === 'fn_chat_mark_read').length === 1)
    await asteapta()
    s.realtimeOprit = true
    s.adaugaMesaj({ chat_id: chat, content: 'nevăzut' })
    const elib = s.opreste('chat_messages')                 // reconcilierea rămâne agățată
    await m.incarcaChats()                                  // polling-ul listei: 1 necitit, mai nou decât ce e pe ecran
    await asteapta()
    expect(m.stare().chats[0].unread_count).toBe(1)
    expect(s.rpc.filter(x => x.fn === 'fn_chat_mark_read')).toHaveLength(1)
    s.offline = true; elib(); await asteapta()               // reconcilierea eșuează
    expect(m.stare().conv.mesaje.map(x => x.content)).toEqual(['primul'])
    expect(s.rpc.filter(x => x.fn === 'fn_chat_mark_read')).toHaveLength(1)
    s.offline = false
    await m.sincronizeaza()                                  // următoarea reconciliere reușește: mesajul e pe ecran, abia apoi citit
    await pana(() => s.rpc.filter(x => x.fn === 'fn_chat_mark_read').length === 2)
    expect(m.stare().conv.mesaje.map(x => x.content)).toEqual(['primul', 'nevăzut'])
  })

  it('notificarea respectă „fără sunet” și nu apare pentru conversația deschisă sub ochii omului', async () => {
    const s = serverFals()
    const tacut = s.adaugaChat({ name: 'Tăcut', muted: { [U1]: true } })
    const normal = s.adaugaChat({ name: 'Normal' })
    s.profiles.push({ id: U2, name: 'TEST COLEG', email: 'coleg@exemplu.test' })
    const { m } = motor(s)
    m.porneste()
    await m.incarcaChats()
    await asteapta()
    const ev = []
    m.laEveniment(e => ev.push(e))
    s.emite('INSERT', s.adaugaMesaj({ chat_id: tacut, content: 'nu suna' }))
    s.emite('INSERT', s.adaugaMesaj({ chat_id: normal, content: 'sună' }))
    await asteapta()
    expect(ev.map(e => [e.chatId, e.corp])).toEqual([[normal, 'TEST COLEG: sună']])
    await m.deschideConversatie(normal); m.seteazaVizibil(true)
    s.emite('INSERT', s.adaugaMesaj({ chat_id: normal, content: 'văzut direct' }))
    await asteapta()
    expect(ev).toHaveLength(1)
  })

  it('legăturile semnate ale pozelor se cer din nou înainte să expire', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    s.adaugaMesaj({ chat_id: chat, content: '', imagine_path: `${chat}/a.png` })
    let t = Date.parse('2026-12-24T10:00:00Z')
    const { m } = motor(s, { acum: () => t })
    await m.deschideConversatie(chat)
    await pana(() => m.stare().urlImagini[`${chat}/a.png`])
    const u1 = m.stare().urlImagini[`${chat}/a.png`].url
    await m.asiguraUrlImagini([`${chat}/a.png`])
    expect(m.stare().urlImagini[`${chat}/a.png`].url).toBe(u1)           // încă valabilă: nicio cerere nouă
    t += 56 * 60 * 1000
    await m.asiguraUrlImagini([`${chat}/a.png`])
    expect(m.stare().urlImagini[`${chat}/a.png`].url).not.toBe(u1)
    // <img> a dat eroare: legătură nouă, dar nu în buclă
    const u2 = m.stare().urlImagini[`${chat}/a.png`].url
    m.reinnoiesteUrl(`${chat}/a.png`); await asteapta()
    const u3 = m.stare().urlImagini[`${chat}/a.png`].url
    m.reinnoiesteUrl(`${chat}/a.png`); await asteapta()
    expect(u3).not.toBe(u2)
    expect(m.stare().urlImagini[`${chat}/a.png`].url).toBe(u3)
  })

  it('ciorna se păstrează pe conversație', () => {
    const s = serverFals(); const { m } = motor(s)
    m.scrieCiorna(1, 'pentru unu'); m.scrieCiorna(2, 'pentru doi')
    expect([m.ciorna(1), m.ciorna(2), m.ciorna(3)]).toEqual(['pentru unu', 'pentru doi', ''])
    m.scrieCiorna(1, '')
    expect(m.ciorna(1)).toBe('')
  })
})

describe('poze', () => {
  const poza = (nume = 'p.jpg') => ({ name: nume, type: 'image/jpeg', size: 1234 })
  it('calea „<chat_id>/<uuid>.<ext>”; confirmare pierdută → reluarea recunoaște poza după cale, fără dublură', async () => {
    const s = serverFals(); const chat = s.adaugaChat()
    const { m, ceas } = motor(s)
    await m.deschideConversatie(chat)
    s.realtimeOprit = true
    s.pierdeConfirmari = 1
    const r = m.trimiteImagine(chat, poza(), 'teren')
    await asteapta()
    expect([...s.fisiere.keys()]).toEqual([`${chat}/${r.client_id}.jpg`])
    expect(m.stare().imagini[0]).toMatchObject({ stare: 'asteptare', incarcat: true })
    ceas.ruleaza()
    await pana(() => m.stare().imagini.length === 0)
    expect(s.chat_messages.filter(x => x.imagine_path === `${chat}/${r.client_id}.jpg`)).toHaveLength(1)
    expect(afisate(m).filter(x => x.imagine_path)).toHaveLength(1)
  })
  it('refuz sigur după încărcare, cu drept de ștergere: fișierul se șterge (confirmat), poza apare „eșuată”', async () => {
    const s = serverFals(); const chat = s.adaugaChat({ members: [U2] })
    s.politicaStergere = true
    const { m } = motor(s)
    m.trimiteImagine(chat, poza())
    await pana(() => m.stare().imagini[0]?.stare === 'esuat')
    expect(s.fisiere.size).toBe(0)
    expect(m.stare().imagini[0].incarcat).toBe(false)
  })
  it('refuz sigur după încărcare, FĂRĂ drept de ștergere (ca azi): fișierul rămas e știut, iar „Șterge” încearcă din nou ștergerea', async () => {
    const s = serverFals(); const chat = s.adaugaChat({ members: [U2] })
    const { m } = motor(s)
    const r = m.trimiteImagine(chat, poza())
    await pana(() => m.stare().imagini[0]?.stare === 'esuat')
    const cale = `${chat}/${r.client_id}.jpg`
    expect([...s.fisiere.keys()]).toEqual([cale])                // serverul n-a șters nimic (listă goală, fără eroare)
    expect(m.stare().imagini[0].incarcat).toBe(true)             // nu se pretinde că a fost șters
    expect(s.stergeri).toEqual([cale])
    await m.renunta(r.client_id)
    expect(s.stergeri).toEqual([cale, cale])                     // „Șterge” a încercat din nou
    expect(m.stare().imagini).toEqual([])
    // cu dreptul de ștergere (după lucrarea A) aceeași cale reușește
    s.politicaStergere = true
    const r2 = m.trimiteImagine(chat, poza())
    await pana(() => m.stare().imagini[0]?.stare === 'esuat')
    expect(s.fisiere.has(`${chat}/${r2.client_id}.jpg`)).toBe(false)
  })
  it('doar imagini, cel mult 8 MB', () => {
    const s = serverFals(); const chat = s.adaugaChat(); const { m } = motor(s)
    expect(m.trimiteImagine(chat, { name: 'a.pdf', type: 'application/pdf', size: 10 }).ok).toBe(false)
    expect(m.trimiteImagine(chat, { name: 'a.png', type: 'image/png', size: 9 * 1024 * 1024 }).ok).toBe(false)
  })
})
