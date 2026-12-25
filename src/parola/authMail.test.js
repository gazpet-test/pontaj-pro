// auth-mail („Send Email Hook” Supabase → Resend): logica pură din supabase/functions/_shared/authMail.mjs, cu Resend fals (fără rețea).
// Semnăturile de test se calculează INDEPENDENT (node:crypto createHmac), nu cu funcția testată. La final: mutanți pe porțile de securitate.
import { describe, expect, it } from 'vitest'
import { createHmac, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as M from '../../supabase/functions/_shared/authMail.mjs'
import { ORIGINE_ERP as ORIGINE_ERP_APP } from '../redari/domeniuPublic.js'

const ROOT = join(__dirname, '..', '..')
const SURSA = join(ROOT, 'supabase/functions/_shared/authMail.mjs')
const citeste = f => readFileSync(join(ROOT, f), 'utf8').replace(/\r/g, '')

const CHEIE = randomBytes(32)
const SECRET = 'v1,whsec_' + CHEIE.toString('base64')
const TOKEN_HASH = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c'
const OTP = '305805'
const EMAIL = 'ion.popescu@gazpet.ro'
const ACUM = 1_800_000_000_000

const payload = (ed = {}, user = {}) => ({
  user: { id: '11111111-2222-3333-4444-555555555555', aud: 'authenticated', role: 'authenticated', email: EMAIL, app_metadata: {}, ...user },
  email_data: { token: OTP, token_hash: TOKEN_HASH, redirect_to: `${ORIGINE_ERP_APP}/parola-noua`, email_action_type: 'recovery',
    site_url: ORIGINE_ERP_APP, token_new: '', token_hash_new: '', ...ed },
})
const semneaza = (id, ts, corp, cheie = CHEIE) => 'v1,' + createHmac('sha256', cheie).update(`${id}.${ts}.${corp}`).digest('base64')

function cerere({ corp, id = 'msg_2kQ0abc', ts = Math.floor(ACUM / 1000), sig, method = 'POST', headers = {} } = {}) {
  const c = corp ?? JSON.stringify(payload())
  const h = { 'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': String(ts),
    'webhook-signature': sig ?? semneaza(id, ts, c), ...headers }
  return new Request('https://x.supabase.co/functions/v1/auth-mail', { method, headers: h, body: method === 'GET' ? undefined : c })
}

/** Resend fals: răspunsuri pe rând (număr = status, 'agata' = nu răspunde până la abort) */
function resendFals(raspunsuri = [200]) {
  const apeluri = []
  const fetcher = async (url, init) => {
    apeluri.push({ url, init, corp: JSON.parse(init.body) })
    const r = raspunsuri[Math.min(apeluri.length - 1, raspunsuri.length - 1)]
    if (r === 'agata') return new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('abort'))))
    if (r === 'retea') throw new Error('retea')
    return new Response(JSON.stringify({ id: 'x', secret: 'corp furnizor' }), { status: r })
  }
  return { fetcher, apeluri }
}

const JURNALE = []
async function ruleaza(req, { raspunsuri, env = {}, acum, mod = M } = {}) {
  const r = resendFals(raspunsuri)
  const jurnal = []
  const res = await mod.trateaza(req, {
    env: k => ({ SEND_EMAIL_HOOK_SECRET: SECRET, RESEND_API_KEY: 're_test_cheie', ...env })[k],
    fetcher: r.fetcher, acum: acum || (() => ACUM), log: o => { jurnal.push(JSON.stringify(o)); JURNALE.push(JSON.stringify(o)) },
  })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null, apeluri: r.apeluri, jurnal, headers: res.headers }
}

describe('auth-mail: semnătura', () => {
  it('semnătură validă → 200 {} și un singur mail', async () => {
    const r = await ruleaza(cerere())
    expect(r.status).toBe(200)
    expect(r.body).toEqual({})
    expect(r.apeluri).toHaveLength(1)
  })
  it('acceptă și secretul fără prefixul v1, și lista cu mai multe semnături', async () => {
    const corp = JSON.stringify(payload())
    const sig = 'v1,' + randomBytes(32).toString('base64') + ' ' + semneaza('msg_2kQ0abc', Math.floor(ACUM / 1000), corp)
    const r = await ruleaza(cerere({ corp, sig }), { env: { SEND_EMAIL_HOOK_SECRET: 'whsec_' + CHEIE.toString('base64') } })
    expect(r.status).toBe(200)
  })
  const cazuri401 = [
    ['semnătură greșită (alt secret)', () => { const c = JSON.stringify(payload()); return cerere({ corp: c, sig: semneaza('msg_2kQ0abc', Math.floor(ACUM / 1000), c, randomBytes(32)) }) }],
    ['semnătură aleatoare de aceeași lungime', () => cerere({ sig: 'v1,' + randomBytes(32).toString('base64') })],
    ['marcaj vechi (10 min)', () => { const ts = Math.floor(ACUM / 1000) - 600; const c = JSON.stringify(payload()); return cerere({ corp: c, ts, sig: semneaza('msg_2kQ0abc', ts, c) }) }],
    ['marcaj din viitor (10 min)', () => { const ts = Math.floor(ACUM / 1000) + 600; const c = JSON.stringify(payload()); return cerere({ corp: c, ts, sig: semneaza('msg_2kQ0abc', ts, c) }) }],
    ['corp modificat după semnare', () => { const c = JSON.stringify(payload()); const sig = semneaza('msg_2kQ0abc', Math.floor(ACUM / 1000), c); return cerere({ corp: c.replace(EMAIL, 'altcineva@evil.test'), sig }) }],
    ['webhook-id schimbat după semnare', () => { const c = JSON.stringify(payload()); return cerere({ corp: c, id: 'msg_alt', sig: semneaza('msg_2kQ0abc', Math.floor(ACUM / 1000), c) }) }],
    ['versiune de semnătură necunoscută (v1a)', () => { const c = JSON.stringify(payload()); return cerere({ corp: c, sig: semneaza('msg_2kQ0abc', Math.floor(ACUM / 1000), c).replace(/^v1,/, 'v1a,') }) }],
    ['fără antet de semnătură', () => cerere({ sig: '' })],
  ]
  for (const [nume, fac] of cazuri401) {
    it(`${nume} → 401, nimic trimis`, async () => {
      const r = await ruleaza(fac())
      expect(r.status).toBe(401)
      expect(r.body.error.http_code).toBe(401)
      expect(r.apeluri).toHaveLength(0)
    })
  }
  it('secret lipsă sau stricat → 500, nimic trimis', async () => {
    for (const s of [undefined, '', 'v1,whsec_', 'parola', 'v1,whsec_!!!']) {
      const r = await ruleaza(cerere(), { env: { SEND_EMAIL_HOOK_SECRET: s } })
      expect(r.status).toBe(500)
      expect(r.apeluri).toHaveLength(0)
    }
  })
  it('doar POST, fără CORS', async () => {
    for (const method of ['GET', 'OPTIONS', 'PUT']) {
      const r = await ruleaza(cerere({ method }))
      expect(r.status).toBe(405)
      expect(r.apeluri).toHaveLength(0)
      expect([...r.headers.keys()].some(k => k.startsWith('access-control'))).toBe(false)
    }
    const r = await ruleaza(cerere())
    expect([...r.headers.keys()].some(k => k.startsWith('access-control'))).toBe(false)
  })
  it('corp prea mare → 413 (după Content-Length și fără el)', async () => {
    const mare = JSON.stringify(payload({}, { user_metadata: { x: 'y'.repeat(M.CORP_MAX) } }))
    const a = await ruleaza(cerere({ corp: mare }))
    expect(a.status).toBe(413)
    const b = await ruleaza(cerere({ corp: '{}', headers: { 'content-length': String(M.CORP_MAX + 1) } }))
    expect(b.status).toBe(413)
    expect(a.apeluri.length + b.apeluri.length).toBe(0)
  })
})

// corp livrat ca flux: 'lent' = nu sosește niciodată, 'eroare' = fluxul cade, 'cancelAgatat' = lent + anularea nu se termină niciodată
function cerereFlux(fel) {
  const sursa = {
    pull: c => (fel === 'eroare' ? c.error(new Error('flux rupt')) : new Promise(() => {})),
    cancel: () => (fel === 'cancelAgatat' ? new Promise(() => {}) : undefined),
  }
  return new Request('https://x.supabase.co/functions/v1/auth-mail', { method: 'POST', body: new ReadableStream(sursa), duplex: 'half',
    headers: { 'webhook-id': 'msg_1', 'webhook-timestamp': String(Math.floor(ACUM / 1000)), 'webhook-signature': 'v1,' + 'A'.repeat(44) } })
}

describe('auth-mail: corpul cererii', () => {
  for (const fel of ['lent', 'eroare', 'cancelAgatat']) {
    it(`corp ${fel} → 400 în forma Supabase, repede, nimic trimis`, async () => {
      const t0 = Date.now()
      const r = await ruleaza(cerereFlux(fel))
      expect(Date.now() - t0).toBeLessThan(M.TIMP_CORP_MS + 500)
      expect(r.status).toBe(400)
      expect(r.body).toEqual({ error: { http_code: 400, message: 'Cerere invalidă' } })
      expect(r.apeluri).toHaveLength(0)
    }, 5000)
  }
  it('excepție neprevăzută → 500 generic în forma Supabase', async () => {
    const req = cerere()
    const res = await M.trateaza(req, { env: () => { throw new Error('secret: x@y.ro') }, fetcher: async () => { throw new Error('nu') }, acum: () => ACUM, log: () => {} })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: { http_code: 500, message: 'Eroare internă' } })
  })
})

describe('auth-mail: tipuri, destinatar, conturi excluse', () => {
  for (const tip of ['signup', 'invite', 'magiclink', 'email_change', 'email', 'reauthentication', 'password_changed_notification', '', null]) {
    it(`tipul ${JSON.stringify(tip)} → refuz clar 400, nimic trimis, jurnal fără date personale`, async () => {
      const r = await ruleaza(cerere({ corp: JSON.stringify(payload({ email_action_type: tip })) }))
      expect(r.status).toBe(400)
      expect(r.body.error.message).toMatch(/nu este folosit de ERP/)
      expect(r.apeluri).toHaveLength(0)
      expect(r.jurnal.join('\n')).toContain('tip_neacceptat')
      expect(r.jurnal.join('\n')).not.toContain('ion.popescu')
    })
  }
  it('destinatarul = exact user.email din payload', async () => {
    const r = await ruleaza(cerere())
    expect(r.apeluri[0].corp.to).toEqual([EMAIL])
    expect(r.apeluri[0].corp.from).toBe('PontajPRO <rapoarte@gazpet.ro>')
    expect(r.apeluri[0].corp.subject).toBe('Resetarea parolei contului Gazpet')
  })
  it('email lipsă / cu mai mulți destinatari → 400, nimic trimis', async () => {
    for (const email of [undefined, '', 'a@b.ro, c@d.ro', 'a@b.ro\r\nBcc: x@y.ro', 'fara-arond']) {
      const r = await ruleaza(cerere({ corp: JSON.stringify(payload({}, { email })) }))
      expect(r.status).toBe(400)
      expect(r.apeluri).toHaveLength(0)
    }
  })
  it('cont de teren (domeniu sau tip_cont) → 200 fără trimitere', async () => {
    for (const u of [{ email: 'ion.popescu@teren.gazpet.ro' }, { email: 'ION@TEREN.GAZPET.RO' }, { app_metadata: { tip_cont: 'teren' } }]) {
      const r = await ruleaza(cerere({ corp: JSON.stringify(payload({}, u)) }))
      expect(r.status).toBe(200)
      expect(r.body).toEqual({})
      expect(r.apeluri).toHaveLength(0)
    }
  })
  it('cont dezactivat (banned_until în viitor sau ilizibil) → 200 fără trimitere; ban expirat → trimis', async () => {
    for (const b of ['2999-12-31T00:00:00Z', '2999-12-31 00:00:00+00', 'nu-e-data']) {
      const r = await ruleaza(cerere({ corp: JSON.stringify(payload({}, { banned_until: b })) }))
      expect(r.status).toBe(200)
      expect(r.apeluri).toHaveLength(0)
    }
    const r = await ruleaza(cerere({ corp: JSON.stringify(payload({}, { banned_until: '2020-01-01T00:00:00Z' })) }))
    expect(r.apeluri).toHaveLength(1)
  })
  it('token_hash lipsă sau cu caractere ciudate → 400, nimic trimis', async () => {
    for (const th of [undefined, '', 'abc', 'abc"def<ghi>jkl', 'a'.repeat(300), 'abcd efgh ijkl']) {
      const r = await ruleaza(cerere({ corp: JSON.stringify(payload({ token_hash: th })) }))
      expect(r.status).toBe(400)
      expect(r.apeluri).toHaveLength(0)
    }
  })
})

describe('auth-mail: linkul și conținutul', () => {
  const linkDin = r => /href="([^"]+)"/.exec(r.apeluri[0].corp.html)[1].replace(/&amp;/g, '&')
  it('implicit: originea ERP + /parola-noua + #token_hash&type=recovery', async () => {
    const r = await ruleaza(cerere())
    expect(linkDin(r)).toBe(`https://pontaj-pro-sooty.vercel.app/parola-noua#token_hash=${TOKEN_HASH}&type=recovery`)
    expect(r.apeluri[0].corp.text).toContain(`https://pontaj-pro-sooty.vercel.app/parola-noua#token_hash=${TOKEN_HASH}&type=recovery`)
  })
  it('?din=chat doar pentru varianta exactă permisă', async () => {
    const r = await ruleaza(cerere({ corp: JSON.stringify(payload({ redirect_to: 'https://pontaj-pro-sooty.vercel.app/parola-noua?din=chat' })) }))
    expect(linkDin(r)).toBe(`https://pontaj-pro-sooty.vercel.app/parola-noua?din=chat#token_hash=${TOKEN_HASH}&type=recovery`)
  })
  for (const ostil of ['https://evil.test/parola-noua', 'https://evil.test/parola-noua?din=chat', 'https://pontaj-pro-sooty.vercel.app.evil.test/parola-noua?din=chat',
    'https://pontaj-pro-sooty.vercel.app/parola-noua?din=chat&x=1', 'javascript:alert(1)', 'http://localhost:5173/parola-noua?din=chat', '', undefined, 42]) {
    it(`redirect_to nepermis ${JSON.stringify(ostil)} → varianta implicită, mereu gazda ERP`, async () => {
      const r = await ruleaza(cerere({ corp: JSON.stringify(payload({ redirect_to: ostil })) }))
      expect(r.status).toBe(200)
      expect(linkDin(r)).toBe(`https://pontaj-pro-sooty.vercel.app/parola-noua#token_hash=${TOKEN_HASH}&type=recovery`)
      expect(JSON.stringify(r.apeluri[0].corp)).not.toMatch(/evil|javascript|localhost/)
    })
  }
  it('textul: română, buton, link în clar, o singură dată, o oră, ignoră; fără nume de unelte', async () => {
    const r = await ruleaza(cerere())
    const { html, text } = r.apeluri[0].corp
    for (const t of [html, text]) {
      expect(t).toContain('merge o singură dată și expiră după o oră')
      expect(t).toContain('Dacă nu ai cerut tu, ignoră mailul')
      expect(t).not.toMatch(/supabase|resend|claude|hook|vercel\.com/i)
      expect(t).not.toMatch(/\bAI\b/)
      expect(t).not.toContain(OTP)
    }
    expect(html).toContain('Alege parola nouă')
    expect(html.match(new RegExp(TOKEN_HASH, 'g'))).toHaveLength(2) // butonul + linkul în clar
  })
  it('originea și domeniul teren sunt aceleași ca în aplicație', () => {
    expect(M.ORIGINE_ERP).toBe(ORIGINE_ERP_APP)
    const f = join(ROOT, 'src/parola/parolaLogica.js')
    if (existsSync(f)) expect(readFileSync(f, 'utf8')).toContain(`export const DOMENIU_TEREN = '${M.DOMENIU_TEREN}'`)
    expect(M.DOMENIU_TEREN).toBe('teren.gazpet.ro')
  })
})

describe('auth-mail: Resend', () => {
  it('Idempotency-Key = id-ul webhook-ului, cheia API în antet', async () => {
    const r = await ruleaza(cerere({ id: 'msg_xyz123' }))
    expect(r.apeluri[0].url).toBe('https://api.resend.com/emails')
    expect(r.apeluri[0].init.headers['Idempotency-Key']).toBe('auth-mail/msg_xyz123')
    expect(r.apeluri[0].init.headers.Authorization).toBe('Bearer re_test_cheie')
  })
  it('429 apoi 200 → o reluare cu ACEEAȘI cheie, 200', async () => {
    const r = await ruleaza(cerere(), { raspunsuri: [429, 200] })
    expect(r.status).toBe(200)
    expect(r.apeluri).toHaveLength(2)
    expect(r.apeluri[1].init.headers['Idempotency-Key']).toBe(r.apeluri[0].init.headers['Idempotency-Key'])
    expect(r.apeluri[1].init.body).toBe(r.apeluri[0].init.body)
  })
  it('5xx de două ori → o singură reluare, eroare în forma Supabase', async () => {
    const r = await ruleaza(cerere(), { raspunsuri: [502, 503, 200] })
    expect(r.apeluri).toHaveLength(2)
    expect(r.status).toBe(503)
    expect(r.body).toEqual({ error: { http_code: 503, message: 'Mailul nu a putut fi trimis acum' } })
    expect(r.headers.get('retry-after')).toBe('1') // Supabase reia doar 429 / 503 cu Retry-After nevid
  })
  it('4xx (cerere refuzată) → fără reluare, 500 fără Retry-After', async () => {
    const r = await ruleaza(cerere(), { raspunsuri: [422, 200] })
    expect(r.apeluri).toHaveLength(1)
    expect(r.status).toBe(500)
    expect(r.headers.get('retry-after')).toBe(null)
  })
  it('reluarea nu pornește dacă nu mai încape în timp', async () => {
    let t = ACUM
    const acum = () => t
    const req = cerere()
    const r0 = resendFals([500, 200])
    const fetcher = async (u, i) => { t += 3000; return r0.fetcher(u, i) } // prima încercare „durează” 3 s
    const res = await M.trateaza(req, { env: k => ({ SEND_EMAIL_HOOK_SECRET: SECRET, RESEND_API_KEY: 'k' })[k], fetcher, acum, log: () => {} })
    expect(r0.apeluri).toHaveLength(1)
    expect(res.status).toBe(503)
  })
  it('timeout → necunoscut (503) sub plafonul hook-ului, fără reluare', async () => {
    const t0 = Date.now()
    const req = cerere({ ts: Math.floor(Date.now() / 1000) })
    const r = await ruleaza(req, { raspunsuri: ['agata', 200], acum: () => Date.now() })
    const durata = Date.now() - t0
    expect(r.status).toBe(503)
    expect(r.apeluri).toHaveLength(1)
    expect(durata).toBeLessThan(M.TERMEN_TOTAL_MS)
    expect(r.apeluri[0].init.signal.aborted).toBe(true)
  }, 10000)
  it('rețea căzută → 503, o singură încercare', async () => {
    const r = await ruleaza(cerere(), { raspunsuri: ['retea', 200] })
    expect(r.status).toBe(503)
    expect(r.apeluri).toHaveLength(1)
  })
  it('cheia Resend lipsă → 500, nimic trimis', async () => {
    const r = await ruleaza(cerere(), { env: { RESEND_API_KEY: '' } })
    expect(r.status).toBe(500)
    expect(r.apeluri).toHaveLength(0)
  })
})

describe('auth-mail: jurnale și configurare', () => {
  it('niciun jurnal nu conține tokenul, codul OTP, adresa întreagă sau corpul furnizorului', async () => {
    await ruleaza(cerere(), { raspunsuri: [503, 200] })
    expect(JURNALE.length).toBeGreaterThan(10)
    const tot = JURNALE.join('\n')
    for (const interzis of [TOKEN_HASH, OTP, 'ion.popescu', 'corp furnizor', 're_test_cheie', CHEIE.toString('base64')]) expect(tot).not.toContain(interzis)
    expect(tot).toContain('"domeniu":"gazpet.ro"')
  })
  it('index.ts: fără CORS, doar cele două secrete; auth-mail în NO_JWT', () => {
    const idx = citeste('supabase/functions/auth-mail/index.ts')
    expect(idx).not.toMatch(/Access-Control|corsHeaders/)
    expect(idx).toContain("from '../_shared/authMail.mjs'")
    const sursa = citeste('supabase/functions/_shared/authMail.mjs')
    expect([...sursa.matchAll(/env\('([A-Z_]+)'\)/g)].map(m => m[1]).sort()).toEqual(['RESEND_API_KEY', 'SEND_EMAIL_HOOK_SECRET'])
    expect(sursa).not.toMatch(/^\s*import /m)
    const noJwt = citeste('.github/workflows/deploy-edge-function.yml').split('\n').find(l => /^\s*NO_JWT=/.test(l))
    expect(noJwt).toContain(' auth-mail ')
  })
})

// ── Mutanți pe porțile de securitate: fiecare trebuie prins de cel puțin o sondă ─────────────────────────────────────────────
const SONDE = {
  semnaturaGresita: async m => (await ruleaza(cerere({ sig: 'v1,' + randomBytes(32).toString('base64') }), { mod: m })).status === 401,
  semnaturaVeche: async m => { const ts = Math.floor(ACUM / 1000) - 600; const c = JSON.stringify(payload()); return (await ruleaza(cerere({ corp: c, ts, sig: semneaza('msg_2kQ0abc', ts, c) }), { mod: m })).status === 401 },
  semnaturaViitor: async m => { const ts = Math.floor(ACUM / 1000) + 600; const c = JSON.stringify(payload()); return (await ruleaza(cerere({ corp: c, ts, sig: semneaza('msg_2kQ0abc', ts, c) }), { mod: m })).status === 401 },
  corpModificat: async m => { const c = JSON.stringify(payload()); const sig = semneaza('msg_2kQ0abc', Math.floor(ACUM / 1000), c); return (await ruleaza(cerere({ corp: c.replace(EMAIL, 'x@evil.test'), sig }), { mod: m })).apeluri.length === 0 },
  valid: async m => { const r = await ruleaza(cerere(), { mod: m }); return r.status === 200 && r.apeluri.length === 1 },
  tipMagic: async m => (await ruleaza(cerere({ corp: JSON.stringify(payload({ email_action_type: 'magiclink' })) }), { mod: m })).apeluri.length === 0,
  redirectOstil: async m => { const r = await ruleaza(cerere({ corp: JSON.stringify(payload({ redirect_to: 'https://evil.test/parola-noua?din=chat' })) }), { mod: m }); return r.apeluri.length === 1 && !/evil|din=chat/.test(r.apeluri[0].corp.html) },
  teren: async m => (await ruleaza(cerere({ corp: JSON.stringify(payload({}, { email: 'a@teren.gazpet.ro' })) }), { mod: m })).apeluri.length === 0,
  dezactivat: async m => (await ruleaza(cerere({ corp: JSON.stringify(payload({}, { banned_until: '2999-12-31T00:00:00Z' })) }), { mod: m })).apeluri.length === 0,
  corpMare: async m => (await ruleaza(cerere({ corp: JSON.stringify(payload({}, { user_metadata: { x: 'y'.repeat(M.CORP_MAX) } })) }), { mod: m })).status === 413,
  idempotenta: async m => (await ruleaza(cerere({ id: 'msg_q' }), { mod: m })).apeluri[0]?.init.headers['Idempotency-Key'] === 'auth-mail/msg_q',
  fara4xxReluare: async m => (await ruleaza(cerere(), { mod: m, raspunsuri: [400, 200] })).apeluri.length === 1,
  retryAfter: async m => (await ruleaza(cerere(), { mod: m, raspunsuri: [503, 503] })).headers.get('retry-after') === '1',
  corpLent: async m => {
    const r = await Promise.race([ruleaza(cerereFlux('lent'), { mod: m }), new Promise(res => setTimeout(() => res(null), 2500))])
    return r !== null && r.status === 400
  },
  corpCancelAgatat: async m => {
    const r = await Promise.race([ruleaza(cerereFlux('cancelAgatat'), { mod: m }), new Promise(res => setTimeout(() => res(null), 2500))])
    return r !== null && r.status === 400
  },
  jurnalCurat: async m => { const r = await ruleaza(cerere(), { mod: m }); const j = r.jurnal.join('\n'); return !j.includes(TOKEN_HASH) && !j.includes('ion.popescu') },
}
const MUTANTI = [
  ['poarta semnăturii scoasă', 'if (!(await verificaSemnatura(cheie, req.headers, corp, acum()))) {', 'if (false) {'],
  ['comparația acceptă orice', 'return d === 0', 'return true'],
  ['fără fereastră de timp', '> TOLERANTA_S) return false', '> 1e12) return false'],
  ['fereastra doar în trecut', 'Math.abs(Math.floor(acumMs / 1000) - t)', '(Math.floor(acumMs / 1000) - t)'],
  ['semnătura fără corp', '`${id}.${ts}.${corp}`', '`${id}.${ts}.`'],
  ['orice tip de mail', "if (ed.email_action_type !== 'recovery') {", 'if (false) {'],
  ['redirect_to folosit ca origine', 'return `${ORIGINE_ERP}${CALE_PAROLA_NOUA}${q}#token_hash', 'return `${typeof redirectTo === \'string\' && redirectTo ? redirectTo.split(\'?\')[0] : ORIGINE_ERP + CALE_PAROLA_NOUA}${q}#token_hash'],
  ['din=chat pe potrivire largă', 'redirectTo === REDIRECT_CHAT', "String(redirectTo).includes('din=chat')"],
  ['conturile teren primesc mail', 'if (esteTeren(user)) {', 'if (false) {'],
  ['conturile dezactivate primesc mail', 'if (esteDezactivat(user, acum())) {', 'if (false) {'],
  ['fără plafon de corp', 'if (total > max) {', 'if (false) {'],
  ['fără cheie de idempotență', "'Idempotency-Key': cheieIdem", "'X-Nimic': cheieIdem"],
  ['reluare și la 4xx', 'const reluabil = status === 429 || status >= 500', 'const reluabil = true'],
  ['fără Retry-After la 503', "http_code === 429 || http_code === 503 ? { ...JSON_H, 'Retry-After': '1' } : JSON_H", 'JSON_H'],
  ['citirea corpului fără termen', 'const pas = await Promise.race([reader.read(), expira])', 'const pas = await reader.read()'],
  ['anularea corpului așteptată', 'if (pas === EXPIRAT) { anuleaza(); return undefined }', 'if (pas === EXPIRAT) { await reader.cancel(); return undefined }'],
  ['adresa întreagă în jurnal', "log({ ev: 'auth_mail_trimitere', tip, domeniu,", "log({ ev: 'auth_mail_trimitere', tip, domeniu, email: user.email, link,"],
]

describe('auth-mail: mutanți pe porțile de securitate', () => {
  it('sursa reală trece toate sondele', async () => {
    for (const [nume, s] of Object.entries(SONDE)) expect([nume, await s(M)]).toEqual([nume, true])
  }, 30000)
  it('fiecare mutant e prins de cel puțin o sondă', async () => {
    const sursa = readFileSync(SURSA, 'utf8')
    mkdirSync(join(ROOT, '.tmp'), { recursive: true })
    const dir = mkdtempSync(join(ROOT, '.tmp', 'auth-mail-mut-'))
    const scapati = []
    try {
      for (const [i, [nume, din, in_]] of MUTANTI.entries()) {
        expect([nume, sursa.split(din).length - 1]).toEqual([nume, 1]) // textul mutat apare o singură dată
        const f = join(dir, `m${i}.mjs`)
        writeFileSync(f, sursa.replace(din, in_))
        const mod = await import(pathToFileURL(f).href)
        const prinsa = []
        for (const [n, s] of Object.entries(SONDE)) { let okS; try { okS = await s(mod) } catch { okS = false } if (!okS) prinsa.push(n) }
        if (!prinsa.length) scapati.push(nume)
      }
    } finally { rmSync(dir, { recursive: true, force: true }) }
    expect(scapati).toEqual([])
  }, 180000)
})
