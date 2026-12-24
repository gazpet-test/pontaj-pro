// Logica pură a chat-ului: timpul la microsecundă din formatele serverului / Realtime, ordinea (created_at, id), combinarea și reconcilierea,
// cursoarele, clasificarea erorilor (refuz ≠ necunoscut ≠ duplicat ≠ coloană lipsă), coada / ciornele locale, notificări. Date inventate.
import { describe, it, expect } from 'vitest'
import * as L from './chatLogica.js'
import { stocareMemorie } from './chatMotor.js'

const M = (id, created_at, extra = {}) => ({ id, chat_id: 1, sender_id: 'u2', content: `m${id}`, created_at, ...extra })

describe('timp și ordine', () => {
  it('același moment în formatele PostgREST, Realtime și ISO dă aceleași microsecunde', () => {
    const a = L.microsDin('2026-12-24T10:00:00.123456+00:00')
    expect(L.microsDin('2026-12-24 10:00:00.123456+00')).toBe(a)
    expect(L.microsDin('2026-12-24T12:00:00.123456+02:00')).toBe(a)
    expect(L.microsDin('2026-12-24T10:00:00.123456Z')).toBe(a)
    expect(L.isoDinMicros(a)).toBe('2026-12-24T10:00:00.123456Z')
    expect(L.microsDin('2026-12-24T10:00:00.1234569Z')).toBe(a)        // zecimalele în plus se taie la µs
    expect(L.microsDin('2026-12-24T10:00:00.1+00:00') - L.microsDin('2026-12-24T10:00:00Z')).toBe(100000)
    for (const rau of [null, '', 'ieri', '2026-13-45', '2026-12-24T10:00']) expect(Number.isNaN(L.microsDin(rau))).toBe(true)
  })
  it('ordinea e (created_at, id), cu microsecundele care contează; timpul invalid nu dispare, merge la final', () => {
    const l = [M(5, '2026-12-24T10:00:00.000002Z'), M(3, '2026-12-24T10:00:00.000001Z'), M(4, '2026-12-24T10:00:00.000001+00:00'), M(9, 'stricat'), M(1, '2026-12-24 10:00:00.000002+00')]
    expect([...l].sort(L.comparaMesaje).map(x => x.id)).toEqual([3, 4, 1, 5, 9])
  })
  it('combinarea: fără dubluri, rândul nou înlocuiește, deleted = true scoate', () => {
    const a = [M(1, '2026-12-24T10:00:01Z'), M(2, '2026-12-24T10:00:02Z')]
    const r = L.combinaMesaje(a, [M(2, '2026-12-24T10:00:02Z', { content: 'editat' }), M(3, '2026-12-24T10:00:00Z'), M(1, '2026-12-24T10:00:01Z', { deleted: true })])
    expect(r.map(x => [x.id, x.content])).toEqual([[3, 'm3'], [2, 'editat']])
  })
  it('fereastra: șterge doar ce era cunoscut la cerere și cade în interval; Realtime venit după cerere rămâne', () => {
    const lista = [1, 2, 3, 4, 5].map(i => M(i, `2026-12-24T10:00:0${i}Z`))
    const f = [M(3, '2026-12-24T10:00:03Z', { content: 'nou3' }), M(5, '2026-12-24T10:00:05Z')]   // 4 a fost șters; 6 a venit prin Realtime
    const cuSase = [...lista, M(6, '2026-12-24T10:00:06Z')]
    const r = L.aplicaFereastra(cuSase, f, { plin: true, cunoscuteLaCerere: new Set(['1', '2', '3', '4', '5']) })
    expect(r.map(x => x.id)).toEqual([1, 2, 3, 5, 6])          // 1-2 sub fereastră (plină) rămân; 4 dispare; 6 rămâne
    expect(r.find(x => x.id === 3).content).toBe('nou3')
    const r2 = L.aplicaFereastra(lista, f, { plin: false, cunoscuteLaCerere: new Set(['1', '2', '3', '4', '5']) })
    expect(r2.map(x => x.id)).toEqual([3, 5])                  // fereastra NEplină = tot istoricul: 1, 2, 4 nu mai există
    expect(L.aplicaFereastra(lista, [], { plin: false, cunoscuteLaCerere: new Set(['1', '2', '3', '4', '5']) })).toEqual([])
  })
  it('recitirea după id: editat, șters logic, șters definitiv; restul neatins', () => {
    const lista = [1, 2, 3, 4].map(i => M(i, `2026-12-24T10:00:0${i}Z`))
    const r = L.aplicaRecitire(lista, [2, 3, 4], [M(2, '2026-12-24T10:00:02Z', { content: 'corectat' }), M(3, '2026-12-24T10:00:03Z', { deleted: true })])
    expect(r.map(x => [x.id, x.content])).toEqual([[1, 'm1'], [2, 'corectat']])
  })
  it('cursoarele: strict mai vechi / mai noi, cu timpul canonic între ghilimele', () => {
    const m = M(77, '2026-12-24 12:00:00.5+02')
    expect(L.filtruMaiVechi(m)).toBe('created_at.lt."2026-12-24T10:00:00.500000Z",and(created_at.eq."2026-12-24T10:00:00.500000Z",id.lt.77)')
    expect(L.filtruMaiNoi(m)).toBe('created_at.gt."2026-12-24T10:00:00.500000Z",and(created_at.eq."2026-12-24T10:00:00.500000Z",id.gt.77)')
  })
})

describe('clasificarea erorilor la trimitere', () => {
  const cazuri = [
    [{ code: '23505' }, 409, 'duplicat'],
    [{ code: 'PGRST204', message: "Could not find the 'client_id' column of 'chat_messages' in the schema cache" }, 400, 'lipsa_coloana'],
    [{ code: '42703', message: 'column chat_messages.client_id does not exist' }, 400, 'lipsa_coloana'],
    [{ code: 'PGRST204', message: "Could not find the 'alt' column" }, 400, 'refuz'],
    [{ code: '42501', message: 'new row violates row-level security policy' }, 403, 'refuz'],
    [{ code: '23514' }, 400, 'refuz'],
    [{ code: '23503' }, 409, 'refuz'],
    [{ code: 'FARA_SESIUNE' }, 401, 'sesiune'],
    [{ code: 'PGRST301' }, 401, 'sesiune'],
    [{ message: 'TypeError: Failed to fetch', code: '' }, 0, 'necunoscut'],
    [{ message: 'Timp depășit' }, undefined, 'necunoscut'],
    [{ code: '57014' }, 500, 'necunoscut'],
    [{ code: '' }, 503, 'necunoscut'],
    [{ code: '' }, 429, 'necunoscut'],
    [{ code: '' }, 408, 'necunoscut'],
  ]
  for (const [e, s, t] of cazuri) it(`${e.code || e.message} / ${s} → ${t}`, () => expect(L.clasificaEroare(e, s)).toBe(t))
  it('Storage: „există deja” = încărcat de o încercare anterioară; rețea = necunoscut; 4xx = refuz', () => {
    expect(L.clasificaEroareStorage(null)).toBeNull()
    expect(L.clasificaEroareStorage({ statusCode: '409', error: 'Duplicate', message: 'The resource already exists' })).toBe('exista')
    expect(L.clasificaEroareStorage({ message: 'Failed to fetch' })).toBe('necunoscut')
    expect(L.clasificaEroareStorage({ statusCode: '403', message: 'new row violates row-level security policy' })).toBe('refuz')
    expect(L.clasificaEroareStorage({ statusCode: '413', message: 'Payload too large' })).toBe('refuz')
    expect(L.clasificaEroareStorage({ statusCode: '502' })).toBe('necunoscut')
  })
  it('funcția lipsă (migrarea neaplicată) se recunoaște doar pentru funcția cerută', () => {
    expect(L.eLipsaFunctie({ code: 'PGRST202', message: 'Could not find the function public.fn_chat_creeaza(...)' }, 'fn_chat_creeaza')).toBe(true)
    expect(L.eLipsaFunctie({ code: 'PGRST202', message: 'Could not find the function public.alta' }, 'fn_chat_creeaza')).toBe(false)
    expect(L.eLipsaFunctie({ code: '42501', message: 'fn_chat_creeaza' }, 'fn_chat_creeaza')).toBe(false)
  })
})

describe('coada și ciornele locale', () => {
  const CID = '00000000-0000-4000-8000-000000000009'
  const el = (extra = {}) => ({ client_id: CID, chat_id: 3, content: 'x', creat_local: '2026-12-24T10:00:00.000Z', stare: 'asteptare', incercari: 0, ...extra })
  const pune = (s, uid, x) => s.setItem(L.cheieElement(uid, x.client_id), JSON.stringify(x))
  it('se citește doar ce e valid (cheie uuid = cheia stocării, chat, text 1..4000, stare cunoscută); stocarea stricată nu aruncă', () => {
    const s = stocareMemorie()
    const id = n => `00000000-0000-4000-8000-00000000001${n}`
    pune(s, 'u1', el())
    pune(s, 'u1', el({ client_id: id(1), stare: 'necunoscut' }))
    s.setItem(L.cheieElement('u1', 'nu-e-uuid'), JSON.stringify(el({ client_id: 'nu-e-uuid' })))
    for (const [i, rau] of [{ content: '   ' }, { stare: 'trimis' }, { content: 'y'.repeat(4001) }, { chat_id: -1 }, { tab: 5 }].entries()) pune(s, 'u1', el({ client_id: id(2 + i), ...rau }))
    s.setItem(L.cheieElement('u1', id(8)), JSON.stringify(el({ client_id: id(9) })))   // conținutul nu corespunde cheii
    s.setItem(L.cheieElement('u1', id(7)), '{stricat')
    expect(L.citesteCoada(s, 'u1').map(x => x.client_id)).toEqual([CID, id(1)])
  })
  it('un mesaj pe cheie: două „file” care adaugă intercalat (citire → scriere) nu-și pierd mesajele', () => {
    const s = stocareMemorie()
    // fila A citește coada (goală), fila B adaugă, fila A adaugă: cu o listă comună A ar suprascrie mesajul lui B
    const vazutA = L.citesteCoada(s, 'u1')
    expect(L.scrieElement(s, 'u1', el({ client_id: '00000000-0000-4000-8000-0000000000b1', content: 'din B' }))).toBe(true)
    expect(vazutA).toEqual([])
    expect(L.scrieElement(s, 'u1', el({ client_id: '00000000-0000-4000-8000-0000000000a1', content: 'din A', creat_local: '2026-12-24T10:00:01Z' }))).toBe(true)
    expect(L.citesteCoada(s, 'u1').map(x => x.content)).toEqual(['din B', 'din A'])
  })
  it('modificaElement: doar dacă mesajul încă există (confirmat de altă filă = nimic, nu-l readuce); null = scos', () => {
    const s = stocareMemorie()
    expect(L.modificaElement(s, 'u1', CID, x => ({ ...x, incercari: 1 }))).toEqual({ el: null, ok: true })
    expect(s.length).toBe(0)
    L.scrieElement(s, 'u1', el())
    expect(L.modificaElement(s, 'u1', CID, x => ({ ...x, incercari: 2 })).el.incercari).toBe(2)
    expect(L.modificaElement(s, 'u1', CID, x => ({ ...x, client_id: '00000000-0000-4000-8000-000000000001' })).el.client_id).toBe(CID)   // cheia nu se schimbă
    expect(L.modificaElement(s, 'u1', CID, () => null)).toEqual({ el: null, ok: true })
    expect(L.citesteCoada(s, 'u1')).toEqual([])
  })
  it('coada e pe utilizator; ieșirea din cont șterge coada, ciornele și lacătul (și doar ale chat-ului)', () => {
    const s = stocareMemorie({ altceva: '1' })
    L.scrieElement(s, 'u1', el())
    L.scrieElement(s, 'u2', el())
    L.scrieCiorna(s, 'u1', 3, 'ciornă')
    expect(L.citesteCoada(s, 'u2')).toHaveLength(1)
    expect(L.curataChatLocal(s, 'u2')).toBe(2)          // alt cont intră: rămâne doar al lui
    expect(L.citesteCoada(s, 'u1')).toEqual([])
    expect(L.citesteCoada(s, 'u2')).toHaveLength(1)
    L.curataChatLocal(s)
    expect(s.length).toBe(1)
    expect(s.getItem('altceva')).toBe('1')
  })
  it('stocarea care refuză scrierea e raportată (false / ok = false), nu ignorată', () => {
    const s = stocareMemorie(); L.scrieElement(s, 'u1', el()); s.setItem = () => { throw new Error('QuotaExceededError') }
    expect(L.scrieElement(s, 'u1', el({ client_id: '00000000-0000-4000-8000-000000000001' }))).toBe(false)
    expect(L.modificaElement(s, 'u1', CID, x => ({ ...x, incercari: 1 })).ok).toBe(false)
  })
})

describe('la zi (se poate marca citit)', () => {
  const chat = (last_message_at) => ({ id: 1, last_message_at })
  it('ancora acoperă ultimul mesaj din listă și tot ce a venit prin Realtime; altfel nu', () => {
    const a = M(10, '2026-12-24T10:00:10Z')
    expect(L.laZi(a, chat('2026-12-24T10:00:10Z'), [a])).toBe(true)
    expect(L.laZi(a, chat('2026-12-24T10:00:11Z'), [a])).toBe(false)                         // lista știe ceva mai nou
    expect(L.laZi(a, chat('2026-12-24T10:00:10Z'), [a, M(30, '2026-12-24T10:00:30Z')])).toBe(false)   // Realtime peste un posibil gol
    expect(L.laZi(a, chat(null), [a, { id: 'loc:x', local: true, created_at: '2026-12-24T11:00:00Z' }])).toBe(true)   // netrimisele mele nu contează
    expect(L.laZi(null, chat(null), [])).toBe(true)
    expect(L.laZi(null, chat('2026-12-24T10:00:00Z'), [])).toBe(false)
    expect(L.laZi(a, undefined, [a])).toBe(false)
  })
  it('celMaiNou: ordinea (created_at, id), indiferent de forma timpului', () => {
    expect(L.celMaiNou([M(2, '2026-12-24T10:00:00.5+00:00'), M(1, '2026-12-24T10:00:00.500001Z')], []).id).toBe(1)
    expect(L.celMaiNou([])).toBe(null)
  })
})

describe('ce se afișează, citit, notificări, text', () => {
  it('netrimisele stau la final, în ordinea scrierii; cele deja confirmate (același client_id) nu apar de două ori', () => {
    const server = [M(1, '2026-12-24T10:00:01Z', { client_id: 'c1' })]
    const loc = [{ client_id: 'c3', chat_id: 1, content: 'trei', creat_local: '2026-12-24T09:00:03Z', stare: 'esuat' }, { client_id: 'c2', chat_id: 1, content: 'doi', creat_local: '2026-12-24T09:00:02Z', stare: 'asteptare' },
      { client_id: 'c1', chat_id: 1, content: 'm1', creat_local: '2026-12-24T09:00:01Z', stare: 'asteptare' }, { client_id: 'c9', chat_id: 2, content: 'alt chat', creat_local: '2026-12-24T09:00:01Z', stare: 'asteptare' }]
    expect(L.mesajeAfisate(server, loc, 1).map(x => x.content)).toEqual(['m1', 'doi', 'trei'])
  })
  it('necitite: contorul serverului sau un mesaj al altcuiva mai nou decât ultima citire (nu ale mele, nu cele locale)', () => {
    const chat = { unread_count: 0, last_read_at: '2026-12-24T10:00:00Z' }
    expect(L.areNecitite(chat, [M(1, '2026-12-24T09:00:00Z')], 'u1')).toBe(false)
    expect(L.areNecitite(chat, [M(1, '2026-12-24T11:00:00Z', { sender_id: 'u1' })], 'u1')).toBe(false)
    expect(L.areNecitite(chat, [M(1, '2026-12-24T11:00:00Z')], 'u1')).toBe(true)
    expect(L.areNecitite({ ...chat, unread_count: 2 }, [], 'u1')).toBe(true)
    expect(L.areNecitite(undefined, [M(1, '2026-12-24T11:00:00Z')], 'u1')).toBe(false)
  })
  it('notificare: nu pentru mine, nu „fără sunet”, nu chat necunoscut, nu conversația deschisă în fereastra activă', () => {
    const chat = { id: 1, muted: false, notifications_enabled: true }
    const baza = { mesaj: M(1, '2026-12-24T10:00:00Z'), chat, uid: 'u1', conversatieVizibila: false, chatDeschisId: null, fereastraActiva: true }
    expect(L.trebuieNotificat(baza)).toBe(true)
    expect(L.trebuieNotificat({ ...baza, mesaj: M(1, 'x', { sender_id: 'u1' }) })).toBe(false)
    expect(L.trebuieNotificat({ ...baza, chat: { ...chat, muted: true } })).toBe(false)
    expect(L.trebuieNotificat({ ...baza, chat: { ...chat, notifications_enabled: false } })).toBe(false)
    expect(L.trebuieNotificat({ ...baza, chat: undefined })).toBe(false)
    expect(L.trebuieNotificat({ ...baza, conversatieVizibila: true, chatDeschisId: 1 })).toBe(false)
    expect(L.trebuieNotificat({ ...baza, conversatieVizibila: true, chatDeschisId: 1, fereastraActiva: false })).toBe(true)
    expect(L.trebuieNotificat({ ...baza, conversatieVizibila: true, chatDeschisId: 2 })).toBe(true)
  })
  it('totalul de necitite nu numără conversațiile „fără sunet”', () => {
    expect(L.totalNecitite([{ unread_count: 3 }, { unread_count: 2, muted: true }, { unread_count: null }, { unread_count: -1 }])).toBe(3)
  })
  it('legătura semnată se reînnoiește cu 5 minute înainte de expirare', () => {
    expect(L.trebuieReinnoit(undefined, 0)).toBe(true)
    expect(L.trebuieReinnoit({ url: 'u', expira: 1_000_000 }, 1_000_000 - 6 * 60000)).toBe(false)
    expect(L.trebuieReinnoit({ url: 'u', expira: 1_000_000 }, 1_000_000 - 4 * 60000)).toBe(true)
  })
  it('textul: fără spații la capete, gol = refuz, peste 4000 = refuz (nu tăiere)', () => {
    expect(L.verificaText('  a  ')).toEqual({ ok: true, text: 'a' })
    expect(L.verificaText(' \n ').ok).toBe(false)
    expect(L.verificaText('a'.repeat(4000)).ok).toBe(true)
    expect(L.verificaText('a'.repeat(4001)).ok).toBe(false)
  })
  it('uuid v4 și extensia pozei', () => {
    expect(L.uuidNou()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(L.extensiePoza({ name: 'Poza.JPEG', type: 'image/jpeg' })).toBe('jpeg')
    expect(L.extensiePoza({ name: 'image', type: 'image/png' })).toBe('png')
    expect(L.extensiePoza({ name: 'a.p/n..g', type: 'image/png' })).toBe('g')
    expect(L.pauzaReincercare(0)).toBe(2000)
    expect(L.pauzaReincercare(99)).toBe(60000)
  })
})
