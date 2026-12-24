// Functia edge chat-push (migrarea 20270313a, NEAPLICATA; edge NEPUBLICAT): logica din supabase/functions/_shared/chatPush.mjs, fara retea
// (fetch-ul si criptarea sunt inlocuite). Asteptarile vin din brief (chat_push: 201 / 404 / 410 / 429 / 5xx / timeout, secretul comparat in
// cod, verify_jwt nu e poarta, payload minim) si din migrare (lista serviciilor de push din CHECK, rezultatele acceptate de
// fn_chat_push_rezultate) - L25: sursa independenta de codul testat.
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { trateaza, clasifica, trimiteUnul, proceseazaCoada, endpointPermis, secundeRetryAfter, configVapid, inParalel, randPreluat,
  ENDPOINT_RE, ENDPOINT_TEXT, ANTET_SECRET } from '../supabase/functions/_shared/chatPush.mjs'

const citeste = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r/g, '')
const MIG = citeste('supabase/migrations/20270313a_chat_web_push.sql')
const SECRET = 'ab'.repeat(32)
const PUB = 'B' + 'x'.repeat(86), PRIV = 'p'.repeat(43)
const ENV = { VAPID_PUBLIC_KEY: PUB, VAPID_PRIVATE_KEY: PRIV, VAPID_SUBJECT: 'mailto:it@example.invalid', CHAT_PUSH_ORIGINE: 'https://erp.example.invalid' }
const env = (o = ENV) => k => o[k]
const VAPID = configVapid(env())
const EP = 'https://fcm.googleapis.com/fcm/send/abc123:XYZ_-'
const JWT = 'Bearer ' + 'e'.repeat(30) + '.' + 'f'.repeat(30) + '.' + 'g'.repeat(30)

// criptarea inlocuita: intoarce cererea, pastreaza ce a primit
function detaliiFalse() {
  const apeluri = []
  const f = (ab, text, o) => { apeluri.push({ ab, text, o }); return { endpoint: ab.endpoint, method: 'POST', headers: { TTL: String(o.TTL), Topic: o.topic }, body: new Uint8Array([1, 2, 3]) } }
  f.apeluri = apeluri
  return f
}
// raspunsuri pe endpoint: numar = status; { status, retryAfter }; 'timeout' (asteapta abortul); 'retea' (aruncare)
function fetchFals(raspunsuri) {
  const cereri = []
  const f = (url, o) => {
    cereri.push({ url, o })
    const r = typeof raspunsuri === 'function' ? raspunsuri(url) : raspunsuri
    if (r === 'timeout') return new Promise((_, rej) => o.signal.addEventListener('abort', () => rej(new Error('abort'))))
    if (r === 'retea') return Promise.reject(new TypeError('fetch failed'))
    const st = typeof r === 'number' ? r : r.status
    const ra = typeof r === 'object' ? r.retryAfter : undefined
    return Promise.resolve({ status: st, headers: { get: k => (k === 'retry-after' && ra !== undefined ? String(ra) : null) } })
  }
  f.cereri = cereri
  return f
}
const cerere = (corp, antete = {}, metoda = 'POST') => new Request('https://x.example.invalid/functions/v1/chat-push', { method: metoda, headers: { 'content-type': 'application/json', ...antete }, body: metoda === 'POST' ? (typeof corp === 'string' ? corp : JSON.stringify(corp)) : undefined })

describe('lista serviciilor de push (acelasi text ca CHECK-ul din migrare)', () => {
  it('ENDPOINT_TEXT = regula din migrare (CHECK + fn_chat_push_aboneaza), caracter cu caracter; ENDPOINT_RE e construit din el', () => {
    const dinMig = [...MIG.matchAll(/endpoint ~ '(\^https:[^']+)'|p_endpoint !~ '(\^https:[^']+)'/g)].map(m => m[1] || m[2])
    expect(dinMig.length).toBe(2)
    expect(new Set(dinMig).size).toBe(1)
    expect(ENDPOINT_TEXT).toBe(dinMig[0])
    expect(ENDPOINT_RE.source).toBe(new RegExp(dinMig[0]).source)
  })
  it('accepta serviciile browserelor', () => {
    for (const e of [EP, 'https://updates.push.services.mozilla.com/wpush/v2/gAAAA', 'https://wns2-db5p.notify.windows.com/w/?token=AbC%2B',
      'https://web.push.apple.com/QGx_abc']) expect(endpointPermis(e)).toBe(true)
  })
  it('refuza orice alta adresa', () => {
    for (const e of ['http://fcm.googleapis.com/x', 'https://evil.example/x', 'https://fcm.googleapis.com.evil.example/x', 'https://fcm.googleapis.com@evil.example/x',
      'https://x.notify.windows.com.evil.example/x', 'https://fcm.googleapis.com/a b', 'https://fcm.googleapis.com/', 'https://FCM.googleapis.com/x',
      'https://fcm.googleapis.com/' + 'a'.repeat(1000), 'https://web.push.apple.com/x\n', null, 42]) expect(endpointPermis(e)).toBe(false)
  })
})

describe('clasificarea raspunsului', () => {
  it('201 = trimis; 404 / 410 = abonament expirat', () => {
    expect(clasifica({ status: 201 })).toEqual({ rezultat: 'trimis', cod: 'http_201' })
    expect(clasifica({ status: 404 })).toEqual({ rezultat: 'abonament_expirat', cod: 'http_404' })
    expect(clasifica({ status: 410 })).toEqual({ rezultat: 'abonament_expirat', cod: 'http_410' })
  })
  it('429 / 5xx = reluare, cu Retry-After (secunde sau data), plafon 3600', () => {
    expect(clasifica({ status: 429, retryAfter: '120' })).toEqual({ rezultat: 'reia', cod: 'http_429', reia_dupa_s: 120 })
    expect(clasifica({ status: 429 })).toEqual({ rezultat: 'reia', cod: 'http_429' })
    expect(clasifica({ status: 503, retryAfter: '99999' })).toEqual({ rezultat: 'reia', cod: 'http_503', reia_dupa_s: 3600 })
    expect(clasifica({ status: 500 })).toEqual({ rezultat: 'reia', cod: 'http_500' })
    const acum = Date.parse('2026-12-24T10:00:00Z')
    expect(clasifica({ status: 429, retryAfter: 'Thu, 24 Dec 2026 10:05:00 GMT' }, acum)).toEqual({ rezultat: 'reia', cod: 'http_429', reia_dupa_s: 300 })
    expect(secundeRetryAfter('-5')).toBe(0)
    expect(secundeRetryAfter('maine')).toBe(0)
  })
  it('timeout / retea = reluare; alte 4xx / criptare = esuat', () => {
    expect(clasifica({ eroare: 'timeout' })).toEqual({ rezultat: 'reia', cod: 'timeout' })
    expect(clasifica({ eroare: 'retea' })).toEqual({ rezultat: 'reia', cod: 'retea' })
    expect(clasifica({ eroare: 'criptare' })).toEqual({ rezultat: 'esuat', cod: 'criptare' })
    for (const s of [400, 401, 403, 413]) expect(clasifica({ status: s })).toEqual({ rezultat: 'esuat', cod: 'http_' + s })
  })
  it('rezultatele sunt exact cele acceptate de fn_chat_push_rezultate, codurile au forma din CHECK', () => {
    const acceptate = /NOT IN \('trimis', 'abonament_expirat', 'reia', 'esuat'\)/.test(MIG)
    expect(acceptate).toBe(true)
    for (const r of [{ status: 201 }, { status: 410 }, { status: 429 }, { status: 418 }, { eroare: 'timeout' }, { eroare: 'criptare' }, { status: 'x' }]) {
      const c = clasifica(r)
      expect(['trimis', 'abonament_expirat', 'reia', 'esuat']).toContain(c.rezultat)
      expect(c.cod).toMatch(/^[a-z0-9_]{1,40}$/)
    }
  })
})

describe('o trimitere', () => {
  const ab = { endpoint: EP, p256dh: 'k'.repeat(87), auth: 'a'.repeat(22), continut: { v: 1, c: 7, m: 9, t: 'Santier', b: 'Mesaj nou de la ION', n: 2 }, topic: 'c7' }
  it('201: criptare cu cheile abonamentului, VAPID, TTL 1 zi, urgenta mare, eticheta pe chat, aes128gcm; continutul = exact ce da BD-ul', async () => {
    const detalii = detaliiFalse(), fetchFn = fetchFals(201)
    expect(await trimiteUnul(ab, { vapid: VAPID, detalii, fetchFn })).toEqual({ rezultat: 'trimis', cod: 'http_201' })
    const { ab: a, text, o } = detalii.apeluri[0]
    expect(a).toEqual({ endpoint: EP, keys: { p256dh: ab.p256dh, auth: ab.auth } })
    expect(JSON.parse(text)).toEqual(ab.continut)
    expect(o).toEqual({ vapidDetails: { subject: ENV.VAPID_SUBJECT, publicKey: PUB, privateKey: PRIV }, TTL: 86400, urgency: 'high', contentEncoding: 'aes128gcm', topic: 'c7' })
    expect(fetchFn.cereri).toHaveLength(1)
    expect(fetchFn.cereri[0].url).toBe(EP)
    expect(fetchFn.cereri[0].o.redirect).toBe('manual')
  })
  it('404 / 410 / 429 / 5xx / timeout / retea', async () => {
    const r = async x => trimiteUnul(ab, { vapid: VAPID, detalii: detaliiFalse(), fetchFn: fetchFals(x), timeoutMs: 20 })
    expect((await r(404)).rezultat).toBe('abonament_expirat')
    expect((await r(410)).rezultat).toBe('abonament_expirat')
    expect(await r({ status: 429, retryAfter: 60 })).toEqual({ rezultat: 'reia', cod: 'http_429', reia_dupa_s: 60 })
    expect(await r(502)).toEqual({ rezultat: 'reia', cod: 'http_502' })
    expect(await r('timeout')).toEqual({ rezultat: 'reia', cod: 'timeout' })
    expect(await r('retea')).toEqual({ rezultat: 'reia', cod: 'retea' })
  })
  it('endpoint interzis: nicio criptare, nicio cerere', async () => {
    const detalii = detaliiFalse(), fetchFn = fetchFals(201)
    expect(await trimiteUnul({ ...ab, endpoint: 'https://evil.example/x' }, { vapid: VAPID, detalii, fetchFn })).toEqual({ rezultat: 'esuat', cod: 'endpoint_interzis' })
    expect(detalii.apeluri).toHaveLength(0)
    expect(fetchFn.cereri).toHaveLength(0)
  })
  it('criptarea esuata = esuat, fara cerere; cererea spre alta adresa decat abonamentul = refuzata', async () => {
    const fetchFn = fetchFals(201)
    expect(await trimiteUnul(ab, { vapid: VAPID, detalii: () => { throw new Error('cheie') }, fetchFn })).toEqual({ rezultat: 'esuat', cod: 'criptare' })
    expect(await trimiteUnul(ab, { vapid: VAPID, detalii: () => ({ endpoint: 'https://web.push.apple.com/alt', headers: {}, body: '' }), fetchFn })).toEqual({ rezultat: 'esuat', cod: 'endpoint_interzis' })
    expect(fetchFn.cereri).toHaveLength(0)
  })
})

describe('coada (modul intern)', () => {
  // BD falsa: randurile de preluat pe loturi, rezultatele primite
  // verifica(id) -> true / false / 'eroare' / 'arunca' (implicit true: inca de trimis)
  function bdFalsa(loturi, { eroarePreia = false, eroareRez = false, aplicate = null, verifica = () => true } = {}) {
    const preluari = [], rezultate = [], verificari = []
    const rpc = async (n, a) => {
      if (n === 'fn_chat_push_preia') { preluari.push(a); if (eroarePreia) return { data: null, error: { code: 'XX' } }; return { data: loturi.shift() || [], error: null } }
      if (n === 'fn_chat_push_verifica') {
        verificari.push(a)
        const v = verifica(a.p_id)
        if (v === 'arunca') throw new TypeError('fetch failed')
        return v === 'eroare' ? { data: null, error: { code: 'XX' } } : { data: v, error: null }
      }
      if (n === 'fn_chat_push_rezultate') { rezultate.push(a); if (eroareRez) return { data: null, error: { code: 'XX' } }; return { data: aplicate ?? a.p_rezultate.length, error: null } }
      throw new Error('rpc neasteptat ' + n)
    }
    return { rpc, preluari, rezultate, verificari }
  }
  const rand = (id, ep = EP, chat = 7) => ({ coada_id: id, ab_endpoint: ep, ab_p256dh: 'k'.repeat(87), ab_auth: 'a'.repeat(22), continut: { v: 1, c: chat, m: 100 + id, t: 'Santier', b: 'Mesaj nou de la ION', n: 1 } })
  it('loturi pana la golire; tokenul rularii si cheia publica la preluare; rezultatele pe id', async () => {
    const lot1 = Array.from({ length: 3 }, (_, i) => rand(i + 1))
    const bd = bdFalsa([lot1, [rand(9, 'https://web.push.apple.com/x', 8)]])
    const fetchFn = fetchFals(u => (u === EP ? 201 : 410))
    const t = await proceseazaCoada({ rpc: bd.rpc, vapid: VAPID, detalii: detaliiFalse(), fetchFn, token: 'tok', lot: 3 })
    expect(bd.preluari).toEqual([{ p_token: 'tok', p_limita: 3, p_cheie: PUB }, { p_token: 'tok', p_limita: 3, p_cheie: PUB }])
    expect(bd.rezultate[0]).toEqual({ p_token: 'tok', p_rezultate: [1, 2, 3].map(id => ({ id, rezultat: 'trimis', cod: 'http_201' })) })
    expect(bd.rezultate[1].p_rezultate).toEqual([{ id: 9, rezultat: 'abonament_expirat', cod: 'http_410' }])
    expect(t).toMatchObject({ loturi: 2, trimise: 3, expirate: 1, reluate: 0, esuate: 0 })
  })
  it('eticheta (Topic) pe chat: c<id>', async () => {
    const detalii = detaliiFalse()
    await proceseazaCoada({ rpc: bdFalsa([[rand(1, EP, 42)]]).rpc, vapid: VAPID, detalii, fetchFn: fetchFals(201), token: 't' })
    expect(detalii.apeluri[0].o.topic).toBe('c42')
  })
  it('reluare cu Retry-After trimisa BD-ului; rand cu continut invalid = esuat, fara cerere', async () => {
    const bd = bdFalsa([[rand(1), { coada_id: 2, ab_endpoint: EP, continut: { v: 2 } }]])
    const fetchFn = fetchFals({ status: 429, retryAfter: 90 })
    await proceseazaCoada({ rpc: bd.rpc, vapid: VAPID, detalii: detaliiFalse(), fetchFn, token: 't' })
    expect(bd.rezultate[0].p_rezultate).toEqual([{ id: 1, rezultat: 'reia', cod: 'http_429', reia_dupa_s: 90 }, { id: 2, rezultat: 'esuat', cod: 'continut_invalid' }])
    expect(fetchFn.cereri).toHaveLength(1)
  })
  it('cel mult PARALEL cereri deodata', async () => {
    let active = 0, max = 0
    const fetchFn = () => { active++; max = Math.max(max, active); return new Promise(r => setTimeout(() => { active--; r({ status: 201, headers: { get: () => null } }) }, 5)) }
    await proceseazaCoada({ rpc: bdFalsa([Array.from({ length: 25 }, (_, i) => rand(i + 1))]).rpc, vapid: VAPID, detalii: detaliiFalse(), fetchFn, token: 't', paralel: 4, lot: 50 })
    expect(max).toBe(4)
  })
  it('timpul: nu mai preia cand nu mai ajunge pentru un lot', async () => {
    let t = 0
    const bd = bdFalsa([[rand(1)], [rand(2)], [rand(3)]])
    const total = await proceseazaCoada({ rpc: bd.rpc, vapid: VAPID, detalii: detaliiFalse(), fetchFn: fetchFals(201), token: 't', lot: 1, acum: () => (t += 15000), timpMaximMs: 40000, timeoutMs: 10000 })
    expect(bd.preluari.length).toBeLessThan(3)
    expect(total.loturi).toBe(bd.preluari.length)
  })
  it('erorile BD opresc rularea (fara trimitere pe un lot nepreluat); CAS pierdut = numarat', async () => {
    const fetchFn = fetchFals(201)
    expect((await proceseazaCoada({ rpc: bdFalsa([[rand(1)]], { eroarePreia: true }).rpc, vapid: VAPID, detalii: detaliiFalse(), fetchFn, token: 't' })).eroare).toBe('preia')
    expect(fetchFn.cereri).toHaveLength(0)
    expect((await proceseazaCoada({ rpc: bdFalsa([[rand(1)]], { eroareRez: true }).rpc, vapid: VAPID, detalii: detaliiFalse(), fetchFn, token: 't' })).eroare).toBe('rezultate')
    expect((await proceseazaCoada({ rpc: bdFalsa([[rand(1), rand(2)]], { aplicate: 1 }).rpc, vapid: VAPID, detalii: detaliiFalse(), fetchFn: fetchFals(201), token: 't' })).neinregistrate).toBe(1)
  })
  it('fiecare sarcina se verifica in BD chiar inainte de cererea ei (tokenul rularii, id-ul, cheia); false = nicio cerere, nimic raportat', async () => {
    const bd = bdFalsa([[rand(1), rand(2), rand(3)]], { verifica: id => id !== 2 })
    const fetchFn = fetchFals(201)
    const t = await proceseazaCoada({ rpc: bd.rpc, vapid: VAPID, detalii: detaliiFalse(), fetchFn, token: 'tok' })
    expect(bd.verificari).toEqual([1, 2, 3].map(id => ({ p_token: 'tok', p_id: id, p_cheie: PUB })))
    expect(fetchFn.cereri).toHaveLength(2)
    expect(bd.rezultate[0].p_rezultate.map(r => r.id)).toEqual([1, 3])
    expect(t).toMatchObject({ trimise: 2, anulate: 1 })
  })
  it('mesaj sters DUPA preluare, cat sarcina asteapta un loc: verificarea de la momentul trimiterii o opreste', async () => {
    // 3 sarcini, o singura cerere deodata; mesajul sarcinii 3 se sterge cat ruleaza cererea 1
    const sterse = new Set()
    const bd = bdFalsa([[rand(1), rand(2), rand(3)]], { verifica: id => !sterse.has(id) })
    const fetchFn = async (u, o) => { if (fetchFn.n++ === 0) sterse.add(3); return { status: 201, headers: { get: () => null } } }
    fetchFn.n = 0
    await proceseazaCoada({ rpc: bd.rpc, vapid: VAPID, detalii: detaliiFalse(), fetchFn, token: 't', paralel: 1 })
    expect(fetchFn.n).toBe(2)
    expect(bd.rezultate[0].p_rezultate.map(r => r.id)).toEqual([1, 2])
  })
  it('verificarea esuata (eroare BD / retea) = reluare, fara cerere', async () => {
    for (const v of ['eroare', 'arunca']) {
      const bd = bdFalsa([[rand(1)]], { verifica: () => v })
      const fetchFn = fetchFals(201)
      await proceseazaCoada({ rpc: bd.rpc, vapid: VAPID, detalii: detaliiFalse(), fetchFn, token: 't' })
      expect(fetchFn.cereri).toHaveLength(0)
      expect(bd.rezultate[0].p_rezultate).toEqual([{ id: 1, rezultat: 'reia', cod: 'verificare' }])
    }
  })
  it('lot scurt = oprire (preluarea a inchis deja tot ce nu mai e de trimis); lot plin = inca o preluare', async () => {
    let bd = bdFalsa([[rand(1), rand(2)], [rand(3)]])
    await proceseazaCoada({ rpc: bd.rpc, vapid: VAPID, detalii: detaliiFalse(), fetchFn: fetchFals(201), token: 't', lot: 3 })
    expect(bd.preluari).toHaveLength(1)
    bd = bdFalsa([[rand(1), rand(2), rand(3)], [rand(4)]])
    await proceseazaCoada({ rpc: bd.rpc, vapid: VAPID, detalii: detaliiFalse(), fetchFn: fetchFals(201), token: 't', lot: 3 })
    expect(bd.preluari).toHaveLength(2)
  })
  it('randPreluat / inParalel', async () => {
    expect(randPreluat({ coada_id: 0 })).toBe(null)
    expect(randPreluat(rand(3)).topic).toBe('c7')
    expect(await inParalel([3, 1, 2], 2, async x => x * 2)).toEqual([6, 2, 4])
  })
})

describe('intrarea (trateaza)', () => {
  const VERS = '2027-03-13T10:00:00.123456+00:00'
  function deps({ secretBun = true, envO = ENV, proba = null, fetchR = 201, loturi = [], expirat = async () => ({ data: true, error: null }) } = {}) {
    const apeluri = []
    const server = { rpc: async (n, a) => {
      apeluri.push(['server', n, a])
      if (n === 'fn_verifica_secret') return { data: secretBun && a.p_nume === 'CHAT_PUSH_SECRET' && a.p_secret === SECRET, error: null }
      if (n === 'fn_chat_push_preia') return { data: loturi.shift() || [], error: null }
      if (n === 'fn_chat_push_verifica') return { data: true, error: null }
      if (n === 'fn_chat_push_rezultate') return { data: a.p_rezultate.length, error: null }
      throw new Error('rpc ' + n)
    } }
    const caUtilizator = auth => ({ rpc: async (n, a) => {
      apeluri.push(['utilizator', n, a, auth])
      if (n === 'fn_chat_push_proba_expirat') return expirat(a)
      if (n !== 'fn_chat_push_proba') throw new Error('rpc ' + n)
      return proba ?? { data: [{ ab_id: 1, ab_endpoint: a.p_endpoint, ab_p256dh: 'k'.repeat(87), ab_auth: 'a'.repeat(22), ab_cheie: PUB, ab_versiune: VERS }], error: null }
    } })
    const detalii = detaliiFalse(), fetchFn = fetchFals(fetchR)
    return { env: env(envO), server, caUtilizator, detalii, fetchFn, uuid: () => 'u-1', acum: () => Date.now(), apeluri }
  }
  const corpJson = async r => JSON.parse(await r.text())
  it('intern: fara secret valid = 401, nimic preluat; formatul gresit nu ajunge nici la BD', async () => {
    let d = deps()
    let r = await trateaza(cerere({ mod: 'mesaj' }, { [ANTET_SECRET]: 'scurt' }), d)
    expect(r.status).toBe(401)
    expect(d.apeluri).toEqual([])
    d = deps({ secretBun: false })
    r = await trateaza(cerere({ mod: 'mesaj' }, { [ANTET_SECRET]: SECRET }), d)
    expect(r.status).toBe(401)
    expect(d.apeluri.map(a => a[1])).toEqual(['fn_verifica_secret'])
    d = deps()
    for (const c of [{ mod: 'altul' }, { mod: 'mesaj', x: 1 }, {}]) expect((await trateaza(cerere(c, { [ANTET_SECRET]: SECRET }), d)).status).toBe(401)
    expect(d.apeluri).toEqual([])
  })
  it('intern: secret bun -> coada procesata, raspuns fara date ale oamenilor', async () => {
    const d = deps({ loturi: [[{ coada_id: 5, ab_endpoint: EP, ab_p256dh: 'k'.repeat(87), ab_auth: 'a'.repeat(22), continut: { v: 1, c: 1, m: 2, t: 'T', b: 'B', n: 0 } }]] })
    const r = await trateaza(cerere({ mod: 'plasa' }, { [ANTET_SECRET]: SECRET }), d)
    expect(r.status).toBe(200)
    const c = await corpJson(r)
    expect(c).toMatchObject({ ok: true, trimise: 1 })
    expect(JSON.stringify(c)).not.toMatch(/fcm|Mesaj|ab_/)
    expect(d.apeluri.filter(a => a[0] === 'server').map(a => a[1])).toEqual(['fn_verifica_secret', 'fn_chat_push_preia', 'fn_chat_push_verifica', 'fn_chat_push_rezultate'])
  })
  it('intern: fara cheile VAPID = 503 (coada ramane pentru plasa)', async () => {
    const d = deps({ envO: { ...ENV, VAPID_PRIVATE_KEY: '' } })
    const r = await trateaza(cerere({ mod: 'mesaj' }, { [ANTET_SECRET]: SECRET }), d)
    expect(r.status).toBe(503)
    expect(d.apeluri.map(a => a[1])).toEqual(['fn_verifica_secret'])
  })
  it('utilizator: fara JWT = 401; config = cheia publica; fara chei = 503 (clientul: „indisponibil deocamdata”)', async () => {
    expect((await trateaza(cerere({ actiune: 'config' }), deps())).status).toBe(401)
    const r = await trateaza(cerere({ actiune: 'config' }, { authorization: JWT }), deps())
    expect(r.status).toBe(200)
    expect(await corpJson(r)).toEqual({ ok: true, cheie_publica: PUB })
    expect((await trateaza(cerere({ actiune: 'config' }, { authorization: JWT }), deps({ envO: { ...ENV, VAPID_PUBLIC_KEY: 'x' } }))).status).toBe(503)
  })
  it('utilizator: proba prin RPC cu JWT-ul lui, notificarea de proba spre endpoint-ul lui', async () => {
    const d = deps()
    const r = await trateaza(cerere({ actiune: 'proba', endpoint: EP }, { authorization: JWT }), d)
    expect(r.status).toBe(200)
    expect(d.apeluri).toEqual([['utilizator', 'fn_chat_push_proba', { p_endpoint: EP }, JWT]])
    expect(JSON.parse(d.detalii.apeluri[0].text)).toMatchObject({ v: 1, proba: true, u: '/chat/' })
    // calea e relativa (fara domeniu): sw.js o deschide pe originea lui (chat.gazpet.ro sau ERP-ul)
    expect(d.detalii.apeluri[0].text).not.toMatch(/https?:|gazpet|\/\//)
    expect(d.fetchFn.cereri[0].url).toBe(EP)
  })
  it('utilizator: proba refuzata de BD -> 429 / 404 / 403 / 503 (migrare neaplicata); cheie schimbata -> 409; endpoint interzis -> 400', async () => {
    const cu = async (proba, ep = EP) => (await trateaza(cerere({ actiune: 'proba', endpoint: ep }, { authorization: JWT }), deps({ proba }))).status
    expect(await cu({ data: null, error: { code: 'PT429' } })).toBe(429)
    expect(await cu({ data: null, error: { code: 'PT404' } })).toBe(404)
    expect(await cu({ data: null, error: { code: '42501' } })).toBe(403)
    expect(await cu({ data: null, error: { code: 'PGRST202' } })).toBe(503)
    expect(await cu({ data: [{ ab_id: 1, ab_endpoint: EP, ab_p256dh: 'k'.repeat(87), ab_auth: 'a'.repeat(22), ab_cheie: 'C'.repeat(87) }], error: null })).toBe(409)
    expect(await cu(null, 'https://evil.example/x')).toBe(400)
  })
  it('utilizator: proba cu 404 / 410 de la serviciu -> abonamentul testat marcat expirat (cu JWT-ul lui, versiunea testata) + 410 la client', async () => {
    for (const cod of [404, 410]) {
      const d = deps({ fetchR: cod })
      const r = await trateaza(cerere({ actiune: 'proba', endpoint: EP }, { authorization: JWT }), d)
      expect(r.status).toBe(410)
      expect(await corpJson(r)).toEqual({ ok: false, eroare: 'ABONAMENT_EXPIRAT', rezultat: 'abonament_expirat', cod: 'http_' + cod, marcat: true })
      expect(d.apeluri).toEqual([['utilizator', 'fn_chat_push_proba', { p_endpoint: EP }, JWT],
        ['utilizator', 'fn_chat_push_proba_expirat', { p_id: 1, p_versiune: VERS }, JWT]])
      expect(d.apeluri.some(a => a[0] === 'server')).toBe(false)
    }
    // marcarea picata / aruncata: clientul afla tot 410 (se reaboneaza), marcat = false
    for (const expirat of [async () => ({ data: null, error: { code: '57014' } }), async () => { throw new Error('retea') }, async () => ({ data: false, error: null })]) {
      const r = await trateaza(cerere({ actiune: 'proba', endpoint: EP }, { authorization: JWT }), deps({ fetchR: 410, expirat }))
      expect(r.status).toBe(410)
      expect((await corpJson(r)).marcat).toBe(false)
    }
    // alte esecuri NU marcheaza nimic
    for (const cod of [400, 429, 500]) {
      const d = deps({ fetchR: cod })
      expect((await trateaza(cerere({ actiune: 'proba', endpoint: EP }, { authorization: JWT }), d)).status).toBe(502)
      expect(d.apeluri.map(a => a[1])).toEqual(['fn_chat_push_proba'])
    }
  })
  it('metoda / corp / CORS', async () => {
    expect((await trateaza(cerere(null, {}, 'GET'), deps())).status).toBe(405)
    expect((await trateaza(cerere('{nu e json', { authorization: JWT }), deps())).status).toBe(400)
    expect((await trateaza(cerere({ actiune: 'altceva' }, { authorization: JWT }), deps())).status).toBe(400)
    expect((await trateaza(cerere('x'.repeat(5000), { authorization: JWT }), deps())).status).toBe(413)
    const o = await trateaza(new Request('https://x.example.invalid/', { method: 'OPTIONS', headers: { origin: 'https://erp.example.invalid' } }), deps())
    expect(o.status).toBe(204)
    expect(o.headers.get('access-control-allow-origin')).toBe('https://erp.example.invalid')
    const s = await trateaza(new Request('https://x.example.invalid/', { method: 'OPTIONS', headers: { origin: 'https://evil.example' } }), deps())
    expect(s.headers.get('access-control-allow-origin')).toBe(null)
  })
  it('chat-push e in NO_JWT (verify_jwt = false, poarta in cod) si entrypoint-ul fixeaza web-push 3.6.7', () => {
    const wf = citeste('.github/workflows/deploy-edge-function.yml')
    expect(/^\s*NO_JWT=".* chat-push .*"/m.test(wf)).toBe(true)
    // editarea listei nu lipeste doua nume (fiecare nume = o functie existenta in supabase/functions)
    const nume = wf.match(/^\s*NO_JWT="([^"]*)"/m)[1].trim().split(/\s+/)
    expect(nume.filter(t => !existsSync(new URL('../supabase/functions/' + t, import.meta.url)))).toEqual([])
    expect(nume).toContain('cleanup-recycle-bin')
    expect(nume).toContain('detect-ordine')
    const idx = citeste('supabase/functions/chat-push/index.ts')
    expect(idx).toContain("from 'npm:web-push@3.6.7'")
    expect(idx).toContain("from '../_shared/chatPush.mjs'")
  })
})
