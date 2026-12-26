// Edge-urile F1c (NEDEPLOYATE): portal-acces (activare B / C + login) si portal-cont-creeaza (crearea contului de catre HR).
// Logica pura din supabase/functions/_shared/portalAcces.mjs si portalContCreare.mjs, cu clienti falsi (fara retea, fara Supabase).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { trateaza, hmacSursa, textSms, raspunsActivare, furnizorNoop, REFUZ, DURATA_MINIMA_MS } from '../../supabase/functions/_shared/portalAcces.mjs'
import { parolaAruncata, trateazaCreare } from '../../supabase/functions/_shared/portalContCreare.mjs'

const ROOT = join(__dirname, '..', '..')
const citeste = f => readFileSync(join(ROOT, f), 'utf8').replace(/\r/g, '')
const CHEIE = 'k'.repeat(40)
const env = (extra = {}) => k => ({ PORTAL_ACCES_ACTIV: 'da', PORTAL_IP_HMAC_CHEIE: CHEIE, PORTAL_ORIGINE: 'https://app.test', ...extra })[k]
const cerere = (corp, antete = {}) => new Request('https://edge.test/portal-acces', {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.1.2.3, 10.0.0.1', origin: 'https://app.test', ...antete },
  body: typeof corp === 'string' ? corp : JSON.stringify(corp)
})
function sbFals(raspunsuri) {
  const apeluri = []
  return { apeluri, rpc: async (f, p) => { apeluri.push([f, p]); const r = raspunsuri[f]; return typeof r === 'function' ? r(p) : r ?? { data: null, error: { message: 'x' } } } }
}
const deps = (sb, extra = {}) => {
  let t = 0
  const asteptari = []
  return { sb, env: env(), acum: () => t, asteapta: async ms => { asteptari.push(ms); t += ms }, asteptari, ...extra }
}
const corp = async r => ({ status: r.status, json: await r.json() })

describe('portal-acces: porti si raspunsuri uniforme', () => {
  it('inert fara comutator / fara cheia HMAC', async () => {
    expect((await corp(await trateaza(cerere({ actiune: 'login' }), { ...deps(sbFals({})), env: env({ PORTAL_ACCES_ACTIV: undefined }) }))).status).toBe(503)
    expect((await corp(await trateaza(cerere({ actiune: 'login' }), { ...deps(sbFals({})), env: env({ PORTAL_IP_HMAC_CHEIE: 'scurt' }) }))).json.eroare).toBe('configurare')
  })
  it('sursa = HMAC pe IP-ul pus de infrastructura (nu prima valoare din x-forwarded-for, pe care o alege clientul)', async () => {
    const sb = sbFals({ fn_portal_login: { data: { ok: false }, error: null } })
    const c = { actiune: 'login', dispozitiv_id: 'x', cheie: 'y', nume: 'A B', pin: '123456' }
    await trateaza(cerere(c), deps(sb))
    expect(sb.apeluri[0][1].p_sursa).toBe(await hmacSursa('10.0.0.1', CHEIE))
    await trateaza(cerere(c, { 'x-forwarded-for': '1.1.1.1, 10.0.0.1' }), deps(sb))
    expect(sb.apeluri[1][1].p_sursa).toBe(sb.apeluri[0][1].p_sursa)
    await trateaza(cerere(c, { 'cf-connecting-ip': '203.0.113.9' }), deps(sb))
    expect(sb.apeluri[2][1].p_sursa).toBe(await hmacSursa('203.0.113.9', CHEIE))
    expect(sb.apeluri[0][1].p_sursa).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(sb.apeluri)).not.toMatch(/10\.0\.0\.1|203\.0\.113\.9/)
  })
  it('refuzul de login: exact {ok:false}, durata minima atinsa', async () => {
    const d = deps(sbFals({ fn_portal_login: { data: { ok: false }, error: null } }))
    const r = await corp(await trateaza(cerere({ actiune: 'login', dispozitiv_id: 'x', cheie: 'y', nume: 'A B', pin: '123456' }), d))
    expect(r).toEqual({ status: 200, json: REFUZ })
    expect(d.asteptari.reduce((a, b) => a + b, 0)).toBe(DURATA_MINIMA_MS)
  })
  it('eroare RPC / Auth = 503 temporar (necunoscut, nu refuz)', async () => {
    const r = await corp(await trateaza(cerere({ actiune: 'login', dispozitiv_id: 'x', cheie: 'y', nume: 'A B', pin: '123456' }),
      deps(sbFals({ fn_portal_login: { data: null, error: { message: 'timeout' } } }))))
    expect(r).toEqual({ status: 503, json: { ok: false, eroare: 'temporar' } })
  })
  it('login reusit: sesiunea GoTrue prin link magic verificat pe server + tichetul', async () => {
    const sb = sbFals({ fn_portal_login: { data: { ok: true, email: 'a.b@teren.gazpet.ro', tichet: 'a'.repeat(64), expira_la: 'T' }, error: null } })
    const admin = { auth: { admin: { generateLink: async o => (o.type === 'magiclink' && o.email === 'a.b@teren.gazpet.ro' ? { data: { properties: { hashed_token: 'H' } } } : { error: {} }) } } }
    const anon = { auth: { verifyOtp: async o => (o.token_hash === 'H' ? { data: { session: { access_token: 'AT', refresh_token: 'RT', expires_at: 9 } } } : { error: {} }) } }
    const r = await corp(await trateaza(cerere({ actiune: 'login', dispozitiv_id: 'x', cheie: 'y', nume: 'A B', pin: '123456' }), deps(sb, { admin, anon })))
    expect(r.json).toEqual({ ok: true, access_token: 'AT', refresh_token: 'RT', expires_at: 9, tichet: 'a'.repeat(64), expira_la: 'T' })
    expect(r.json.email).toBeUndefined()
  })
  it('activare: doar campurile permise ies spre telefon', () => {
    expect(raspunsActivare({ ok: true, dispozitiv_id: '00000000-0000-4000-8000-000000000001', extra: 1 })).toEqual({ ok: true, dispozitiv_id: '00000000-0000-4000-8000-000000000001' })
    expect(raspunsActivare({ ok: false, pin_slab: true, motiv: 'x' })).toEqual({ ok: false, pin_slab: true })
    expect(raspunsActivare({ ok: false, necunoscut: true })).toEqual(REFUZ)
    expect(raspunsActivare(null)).toEqual(REFUZ)
  })
  it('SMS: raspunsul catre telefon e acelasi; codul nu iese; furnizorul NO-OP nu trimite nimic, rezultatul se scrie', async () => {
    const sb1 = sbFals({ fn_portal_sms_cere: { data: { ok: true, trimite: false }, error: null } })
    const sb2 = sbFals({ fn_portal_sms_cere: { data: { ok: true, trimite: true, trimitere_id: 7, telefon: '+40722000150', cod: '123456' }, error: null },
      fn_portal_sms_rezultat: { data: { ok: true }, error: null } })
    const r1 = await corp(await trateaza(cerere({ actiune: 'sms', nume: 'A B', telefon: '0722' }), deps(sb1)))
    const r2 = await corp(await trateaza(cerere({ actiune: 'sms', nume: 'A B', telefon: '0722' }), deps(sb2)))
    expect(r1).toEqual(r2)
    expect(r2.json).toEqual({ ok: true })
    expect(sb2.apeluri[1]).toEqual(['fn_portal_sms_rezultat', { p_trimitere: 7, p_stare: 'esuat' }])
  })
  it('SMS: furnizorul care arunca = necunoscut', async () => {
    const sb = sbFals({ fn_portal_sms_cere: { data: { ok: true, trimite: true, trimitere_id: 8, telefon: '+40722000150', cod: '654321' }, error: null },
      fn_portal_sms_rezultat: { data: { ok: true }, error: null } })
    await trateaza(cerere({ actiune: 'sms', nume: 'A B', telefon: '0722' }), deps(sb, { furnizor: { trimite: async () => { throw new Error('t') } } }))
    expect(sb.apeluri[1][1].p_stare).toBe('necunoscut')
  })
  it('corp invalid / actiune necunoscuta / prea mare = 400 {ok:false}', async () => {
    for (const c of ['nu json', JSON.stringify({ actiune: 'sterge' }), JSON.stringify({ actiune: 'login', x: 'a'.repeat(5000) })]) {
      expect(await corp(await trateaza(cerere(c), deps(sbFals({}))))).toEqual({ status: 400, json: REFUZ })
    }
  })
  it('textul SMS: GSM-7, fara diacritice, sub 160, doar codul', () => {
    const t = textSms('123456')
    expect(t.length).toBeLessThanOrEqual(160)
    expect(t).toMatch(/^[ -~]+$/)
    expect(t).toContain('123456')
    expect(textSms('12a')).toBe(null)
  })
  it('NO-OP: nu foloseste reteaua', async () => {
    expect(await furnizorNoop.trimite({ catre: '+40722000150', text: 'x' })).toEqual({ stare: 'esuat', motiv: 'furnizor_noop' })
  })
})

describe('portal-cont-creeaza: poarta de rol in cod si reconcilierea pe provisioning_id', () => {
  const PID = '00000000-0000-4000-8000-0000000000aa'
  const req = (corp, jwt = 'JWT') => new Request('https://edge.test/portal-cont-creeaza', { method: 'POST',
    headers: { 'content-type': 'application/json', ...(jwt ? { authorization: `Bearer ${jwt}` } : {}) }, body: JSON.stringify(corp) })
  const stari = s => ({ data: { provisioning_id: PID, employee_id: 9, email: 'a.b@teren.gazpet.ro', stare: s, auth_user_id: s === 'rezervat' ? null : 'U' }, error: null })
  const fals = ({ drept, create, finalizeaza }) => {
    const ap = []
    let i = 0
    return { ap, deps: {
      env: k => ({ PORTAL_CONT_CREARE_ACTIV: 'da' })[k],
      sbUtilizator: jwt => ({ rpc: async (f, p) => { ap.push(['u', f, p, jwt]); return Array.isArray(drept) ? drept[Math.min(i++, drept.length - 1)] : drept } }),
      sb: { auth: { admin: { createUser: async o => { ap.push(['create', o]); return create } } },
        rpc: async (f, p) => { ap.push(['s', f, p]); return finalizeaza } }
    } }
  }
  it('CORS (apel din browserul HR prin functions.invoke): preflight + antete pe toate raspunsurile, doar pentru originea aplicatiei', async () => {
    const f = fals({ drept: stari('finalizat') })
    const env = k => ({ PORTAL_CONT_CREARE_ACTIV: 'da', PORTAL_ORIGINE: 'https://app.test' })[k]
    const pre = await trateazaCreare(new Request('https://edge.test/x', { method: 'OPTIONS', headers: { origin: 'https://app.test' } }), { ...f.deps, env })
    expect(pre.status).toBe(204)
    expect(pre.headers.get('access-control-allow-origin')).toBe('https://app.test')
    expect(pre.headers.get('access-control-allow-headers')).toMatch(/authorization.*x-client-info.*apikey.*content-type/)
    const post = await trateazaCreare(new Request('https://edge.test/x', { method: 'POST', headers: { origin: 'https://app.test', authorization: 'Bearer J',
      'content-type': 'application/json' }, body: JSON.stringify({ provisioning_id: PID }) }), { ...f.deps, env })
    expect(post.status).toBe(200)
    expect(post.headers.get('access-control-allow-origin')).toBe('https://app.test')
    const strain = await trateazaCreare(new Request('https://edge.test/x', { method: 'OPTIONS', headers: { origin: 'https://rau.test' } }), { ...f.deps, env })
    expect(strain.headers.get('access-control-allow-origin')).toBe(null)
  })
  it('inert fara comutator; fara JWT = 401; provisioning_id invalid = 400', async () => {
    const f = fals({ drept: stari('rezervat') })
    expect((await trateazaCreare(req({ provisioning_id: PID }), { ...f.deps, env: () => undefined })).status).toBe(503)
    expect((await trateazaCreare(req({ provisioning_id: PID }, null), f.deps)).status).toBe(401)
    expect((await trateazaCreare(req({ provisioning_id: 'x' }), f.deps)).status).toBe(400)
  })
  it('fara drept / rezervarea altcuiva (42501) = 403, nimic creat', async () => {
    const f = fals({ drept: { data: null, error: { code: '42501', message: 'PORTAL_ACCESS_DENIED' } } })
    expect((await trateazaCreare(req({ provisioning_id: PID }), f.deps)).status).toBe(403)
    expect(f.ap.find(x => x[0] === 'create')).toBeUndefined()
    expect(f.ap[0]).toEqual(['u', 'fn_portal_cont_creare_drept', { p_provisioning_id: PID }, 'JWT'])
  })
  it('rezervat -> creare fara parola cunoscuta, cu app_metadata -> creat -> finalizare', async () => {
    const f = fals({ drept: [stari('rezervat'), stari('creat')], create: { data: { user: { id: 'U' } }, error: null },
      finalizeaza: { data: { stare: 'finalizat', auth_user_id: 'U' }, error: null } })
    const r = await trateazaCreare(req({ provisioning_id: PID }), f.deps)
    expect(await r.json()).toEqual({ ok: true, stare: 'finalizat', auth_user_id: 'U' })
    const c = f.ap.find(x => x[0] === 'create')[1]
    expect(c).toMatchObject({ email: 'a.b@teren.gazpet.ro', email_confirm: true, app_metadata: { tip_cont: 'teren', employee_id: '9', provisioning_id: PID } })
    expect(c.password).toMatch(/^Aa1[0-9a-f]{64}$/)
    expect(f.ap.find(x => x[0] === 's')).toEqual(['s', 'fn_portal_cont_finalizeaza', { p_provisioning_id: PID }])
  })
  it('creare cu timeout, dar contul a aparut (creat) -> continua, fara a doua creare', async () => {
    const f = fals({ drept: [stari('rezervat'), stari('creat')], create: { error: { status: 504 } },
      finalizeaza: { data: { stare: 'finalizat', auth_user_id: 'U' }, error: null } })
    expect((await (await trateazaCreare(req({ provisioning_id: PID }), f.deps)).json()).ok).toBe(true)
    expect(f.ap.filter(x => x[0] === 'create')).toHaveLength(1)
  })
  it('creare esuata si rezervarea neschimbata: 4xx = refuz, 5xx = necunoscut (fara reincercare automata)', async () => {
    const a = fals({ drept: [stari('rezervat'), stari('rezervat')], create: { error: { status: 422 } } })
    expect((await trateazaCreare(req({ provisioning_id: PID }), a.deps)).status).toBe(409)
    const b = fals({ drept: [stari('rezervat'), stari('rezervat')], create: { error: { status: 500 } } })
    expect((await trateazaCreare(req({ provisioning_id: PID }), b.deps)).status).toBe(503)
    expect(b.ap.filter(x => x[0] === 'create')).toHaveLength(1)
  })
  it('finalizat deja = idempotent, nimic creat', async () => {
    const f = fals({ drept: stari('finalizat') })
    expect((await (await trateazaCreare(req({ provisioning_id: PID }), f.deps)).json()).ok).toBe(true)
    expect(f.ap.filter(x => x[0] !== 'u')).toHaveLength(0)
  })
})

describe('static: sursele edge', () => {
  const surse = ['supabase/functions/portal-acces/index.ts', 'supabase/functions/portal-cont-creeaza/index.ts',
    'supabase/functions/_shared/portalAcces.mjs', 'supabase/functions/_shared/portalContCreare.mjs'].map(citeste).join('\n')
  it('fara valori de secrete, fara furnizor SMS real, fara .from() pe tabele', () => {
    expect(surse).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/)
    expect(surse).not.toMatch(/smslink|SMSLINK_|secure\.smslink/i)
    expect(surse).not.toMatch(/\.from\(\s*['"`]/)
    expect(surse).not.toMatch(/\.schema\(/)
    expect(surse).toMatch(/furnizorNoop/)
  })
  it('RPC-urile chemate exista in migrare cu EXECUTE pentru service_role / authenticated', () => {
    const MIG = citeste('supabase/migrations/20270306b_portal_f1c_login_conturi.sql')
    for (const f of ['fn_portal_login', 'fn_portal_activare_confirma', 'fn_portal_sms_cere', 'fn_portal_sms_rezultat']) {
      expect(surse).toContain(`'${f}'`)
      expect(MIG).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION[^;]*public\\.${f}\\([^;]*TO service_role;`))
    }
    expect(MIG).toMatch(/GRANT EXECUTE ON FUNCTION[^;]*public\.fn_portal_cont_creare_drept\(uuid\)\s*TO authenticated;/)
  })
})

describe('parola aruncată trece regulile Auth de pe producție (literă mică + mare + cifră)', () => {
  it('și cu octeți zero: 67 de caractere, sub limita bcrypt de 72', () => {
    for (const v of [0, 0x11, 0xff]) {
      const p = parolaAruncata({ getRandomValues: b => b.fill(v) })
      expect(p).toMatch(/[a-z]/); expect(p).toMatch(/[A-Z]/); expect(p).toMatch(/[0-9]/); expect(p).toHaveLength(67)
    }
    expect(parolaAruncata()).not.toBe(parolaAruncata())
  })
})
