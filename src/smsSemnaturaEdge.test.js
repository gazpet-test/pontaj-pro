// Edge sms-trimite, r3 (invitațiile HR de semnătură, 20270308a): lotul cu „<link>” pleacă cu link PERSONAL pe fiecare mesaj, tokenul cerut BD-ului
// pentru mesajul rezervat (fn_hr_semnatura_sms_emite), fără să apară în răspuns / loguri; orice refuz = mesajul NU pleacă (eșuat).
// Furnizorul e adaptorul SMSLink real cu `fetch` simulat (nu iese nimic în rețea): testul vede EXACT corpul care ar pleca.
import { describe, expect, it, vi } from 'vitest'
import { handler as trimite } from '../supabase/functions/sms-trimite/logica.ts'
import { SABLON_SMS_SEMNATURA, tokenDinFragment } from '../supabase/functions/_shared/semnaturaLink.mjs'
import { lungimeGsm } from '../supabase/functions/_shared/smsText.mjs'

const LOT = '11111111-2222-4333-8444-555555555555'
const M1 = '00000000-0000-4000-8000-000000000001', M2 = '00000000-0000-4000-8000-000000000002', M3 = '00000000-0000-4000-8000-000000000003'
const SECRET_INTERN = 'a'.repeat(32) + '0123456789abcdef0123456789abcdef'
const T1 = '1'.repeat(64), T2 = 'abcdef0123456789'.repeat(4)

// client fals service_role: cronul intern (fn_verifica_secret), rezervarea, emiterea tokenului, rezultatul
function clientFals({ text, mesaje, emitere = {} }) {
  const apeluri = []
  let rezervat = false
  return {
    apeluri,
    auth: { getUser: async () => ({ data: { user: null }, error: null }) },
    rpc: async (fn, args) => {
      apeluri.push([fn, args])
      if (fn === 'fn_verifica_secret') return { data: args.p_secret === SECRET_INTERN, error: null }
      if (fn === 'fn_sms_rezerva') {
        if (rezervat) return { data: { motiv: 'gata', mesaje: [] }, error: null }
        rezervat = true
        return { data: { motiv: 'ok', lot_id: LOT, categorie: 'intern', text, mesaje, ramase: 0 }, error: null }
      }
      if (fn === 'fn_hr_semnatura_sms_emite') {
        const e = emitere[args.p_mesaj_id]
        if (e instanceof Error) throw e
        if (e && e.error) return { data: null, error: e.error }
        return { data: e ?? null, error: null }
      }
      if (fn === 'fn_sms_rezultat') return { data: 'ok', error: null }
      return { data: null, error: { code: '42883' } }
    },
    caUtilizator: () => ({ rpc: async () => ({ data: null, error: { code: '42501' } }) }),
  }
}
// fetch-ul SMSLink simulat: reține corpurile, răspunde „MESSAGE” cu un id
function fetchFals() {
  const corpuri = []
  let n = 100
  const f = async (_url, init) => { corpuri.push(JSON.parse(init.body)); return new Response(JSON.stringify({ response_type: 'MESSAGE', message_id: String(n++) }), { status: 200 }) }
  return { f, corpuri }
}
const env = k => ({ SMS_FURNIZOR: 'smslink', SMSLINK_CONNECTION_ID: 'CONN-TEST', SMSLINK_PASSWORD: 'P'.repeat(12) })[k]
const cron = () => new Request('https://x.invalid/functions/v1/sms-trimite', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-intern-secret': SECRET_INTERN }, body: '{}' })
const deps = (sb, f) => ({ sb, sbUtilizator: sb.caUtilizator, env, fetch: f, acum: () => 0, sleep: async () => {} })
const rezultate = sb => sb.apeluri.filter(([fn]) => fn === 'fn_sms_rezultat').map(([, a]) => a)

describe('sms-trimite — lot cu link personal (invitații de semnătură)', () => {
  it('fiecare mesaj pleacă cu linkul LUI (token cerut pentru acel mesaj), un singur SMS; tokenul nu apare în răspuns / loguri', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sb = clientFals({ text: SABLON_SMS_SEMNATURA, mesaje: [{ id: M1, telefon: '+40700000101', segmente: 1 }, { id: M2, telefon: '+40700000102', segmente: 1 }],
      emitere: { [M1]: { token: T1, employee_id: 101 }, [M2]: { token: T2, employee_id: 102 } } })
    const { f, corpuri } = fetchFals()
    const r = await trimite(cron(), deps(sb, f))
    const corp = await r.json()
    expect(r.status).toBe(200)
    expect(corp).toMatchObject({ ok: true, trimise: 2, esuate: 0, necunoscute: 0 })
    expect(sb.apeluri.filter(([fn]) => fn === 'fn_hr_semnatura_sms_emite').map(([, a]) => a.p_mesaj_id).sort()).toEqual([M1, M2])
    const dupaTel = Object.fromEntries(corpuri.map(c => [c.to, c.message]))
    for (const [tel, tok] of [['0700000101', T1], ['0700000102', T2]]) {
      const text = dupaTel[tel]
      expect(text).toBeTruthy()
      expect(text).not.toContain('<link>')
      expect(lungimeGsm(text)).toBeLessThanOrEqual(160)
      expect(tokenDinFragment(new URL(/https:\/\/\S+/.exec(text)[0]).hash)).toBe(tok)
    }
    expect(JSON.stringify(corp)).not.toContain(T1.slice(0, 16))
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/1111111111111111|abcdef0123456789/)
    expect(rezultate(sb).every(a => a.p_ok === true)).toBe(true)
    log.mockRestore()
  })
  it('emitere refuzată (eroare BD / excepție / token lipsă): mesajul NU pleacă, e marcat eșuat (permanent), ceilalți pleacă', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sb = clientFals({ text: SABLON_SMS_SEMNATURA,
      mesaje: [{ id: M1, telefon: '+40700000101', segmente: 1 }, { id: M2, telefon: '+40700000102', segmente: 1 }, { id: M3, telefon: '+40700000103', segmente: 1 }],
      emitere: { [M1]: { error: { code: '42501' } }, [M2]: new Error('retea'), [M3]: { token: T2 } } })
    const { f, corpuri } = fetchFals()
    const corp = await (await trimite(cron(), deps(sb, f))).json()
    expect(corp).toMatchObject({ trimise: 1, esuate: 2, necunoscute: 0 })
    expect(corpuri.map(c => c.to)).toEqual(['0700000103'])
    const r = Object.fromEntries(rezultate(sb).map(a => [a.p_mesaj_id, a]))
    for (const m of [M1, M2]) expect(r[m]).toMatchObject({ p_ok: false, p_clasa: 'permanent', p_cod_eroare: 'invitatie_refuzata' })
    log.mockRestore()
  })
  it('token invalid de la BD → nu pleacă (invitatie_text)', async () => {
    const sb = clientFals({ text: SABLON_SMS_SEMNATURA, mesaje: [{ id: M1, telefon: '+40700000101', segmente: 1 }], emitere: { [M1]: { token: 'ABC' } } })
    const { f, corpuri } = fetchFals()
    const corp = await (await trimite(cron(), deps(sb, f))).json()
    expect(corp).toMatchObject({ trimise: 0, esuate: 1 })
    expect(corpuri).toEqual([])
    expect(rezultate(sb)[0]).toMatchObject({ p_ok: false, p_cod_eroare: 'invitatie_text' })
  })
  it('text de lot cu marcaj, dar NU șablonul: nimic nu pleacă și niciun token nu se cere', async () => {
    const sb = clientFals({ text: 'Test <link>', mesaje: [{ id: M1, telefon: '+40700000101', segmente: 1 }], emitere: { [M1]: { token: T1 } } })
    const { f, corpuri } = fetchFals()
    const corp = await (await trimite(cron(), deps(sb, f))).json()
    expect(corp).toMatchObject({ trimise: 0, esuate: 1 })
    expect(corpuri).toEqual([])
    expect(sb.apeluri.some(([fn]) => fn === 'fn_hr_semnatura_sms_emite')).toBe(false)
  })
  it('lot obișnuit (fără marcaj): neschimbat — același text, niciun token cerut', async () => {
    const sb = clientFals({ text: 'Maine sedinta la 8', mesaje: [{ id: M1, telefon: '+40700000101', segmente: 1 }] })
    const { f, corpuri } = fetchFals()
    const corp = await (await trimite(cron(), deps(sb, f))).json()
    expect(corp).toMatchObject({ trimise: 1 })
    expect(corpuri[0].message).toBe('Maine sedinta la 8')
    expect(sb.apeluri.some(([fn]) => fn === 'fn_hr_semnatura_sms_emite')).toBe(false)
  })
})
