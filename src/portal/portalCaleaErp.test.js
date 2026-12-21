// Calea ERP a portalului (migrarea 20270307a): logica butonului + verificări statice între ecran și migrare.
// Așteptările vin din brief (B: butonul doar după fn_portal_acces_disponibil; ecranele ERP și teren = aceeași listă de RPC-uri;
// ecranele nu cheamă tabele) și din contractul migrării (GRANT-urile), nu din codul testat (L25).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RPC_ANGAJAT, RPC_DISPONIBIL, arataPortalErp } from './portalLogica.js'

const AICI = dirname(fileURLToPath(import.meta.url))
const citeste = rel => readFileSync(join(AICI, rel), 'utf8').replace(/\r/g, '')
const faraComentarii = c => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
const MIG = citeste('../../supabase/migrations/20270307a_portal_calea_erp.sql')
const F1A = citeste('../../supabase/migrations/20270305a_portal_f1a_concediu_observatii.sql')
const REV = citeste('../../supabase/revenire/20270307a_portal_calea_erp_ROLLBACK.sql')
const functiiDin = bloc => [...bloc.matchAll(/public\.(fn_[a-z_]+)\(/g)].map(m => m[1]).sort()
const blocGrant = (text, inceput) => { const g = text.slice(text.indexOf(inceput)); return g.slice(0, g.indexOf(';')) }

describe('arataPortalErp: butonul apare DOAR la true de la server (L18, fail-closed)', () => {
  it('true boolean fără eroare -> da', () => expect(arataPortalErp({ data: true, error: null })).toBe(true))
  for (const [caz, r] of [['false', { data: false, error: null }], ['eroare', { data: true, error: { code: '42501' } }], ['null', null],
    ['undefined', undefined], ['data lipsă', { error: null }], ['text "true"', { data: 'true', error: null }], ['1', { data: 1, error: null }]])
    it(`${caz} -> nu`, () => expect(arataPortalErp(r)).toBe(false))
})

describe('contractul cu migrarea 20270307a', () => {
  it('authenticated primește EXACT cele 6 RPC-uri ale angajatului (aceeași listă ca teren în F1a = RPC_ANGAJAT)', () => {
    const erp = functiiDin(blocGrant(MIG, 'GRANT EXECUTE ON FUNCTION public.fn_portal_concediu_sold()'))
    expect(blocGrant(MIG, 'GRANT EXECUTE ON FUNCTION public.fn_portal_concediu_sold()')).toMatch(/TO authenticated$/)
    const teren = functiiDin(blocGrant(F1A, 'GRANT EXECUTE ON FUNCTION public.fn_portal_concediu_sold()'))
    expect(blocGrant(F1A, 'GRANT EXECUTE ON FUNCTION public.fn_portal_concediu_sold()')).toMatch(/TO teren$/)
    expect(erp).toEqual([...RPC_ANGAJAT].sort())
    expect(teren).toEqual([...RPC_ANGAJAT].sort())
  })
  it('funcția de disponibilitate: numele din ecran, EXECUTE pentru authenticated + teren, nimic altceva nou', () => {
    expect(MIG).toContain(`CREATE FUNCTION public.${RPC_DISPONIBIL}() RETURNS boolean`)
    expect(MIG).toContain(`GRANT EXECUTE ON FUNCTION public.${RPC_DISPONIBIL}() TO authenticated, teren;`)
    const noi = [...MIG.matchAll(/^CREATE FUNCTION public\.([a-z_]+)\(/gm)].map(m => m[1]).sort()
    expect(noi).toEqual(['fn_portal_acces_disponibil', 'fn_portal_porti_lipsa_erp'])
    // fără drepturi noi pe tabele, fără user_module_access / roluri
    expect(MIG).not.toMatch(/GRANT\s+(SELECT|INSERT|UPDATE|DELETE|ALL)[^;]*\bON\s+(TABLE\s+)?public\.(?!fn_)/i)
    expect(MIG).not.toMatch(/INSERT INTO public\.user_module_access|CREATE ROLE|ALTER ROLE|GRANT\s+\w+\s+TO\s+\w+;/i)
  })
  it('revenirea retrage EXACT ce a dat migrarea și repune corpurile F1a / F1c', () => {
    const rev = functiiDin(blocGrant(REV, 'REVOKE EXECUTE ON FUNCTION public.fn_portal_concediu_sold()'))
    expect(rev).toEqual([...RPC_ANGAJAT].sort())
    expect(blocGrant(REV, 'REVOKE EXECUTE ON FUNCTION public.fn_portal_concediu_sold()')).toMatch(/FROM authenticated$/)
    expect(REV).toContain('DROP FUNCTION public.fn_portal_acces_disponibil();')
    expect(REV).toContain('DROP FUNCTION public.fn_portal_porti_lipsa_erp();')
  })
})

// corpul unei funcții (de la antet până la „END $fn$;”)
const corp = (text, antet) => { const a = text.indexOf(antet); if (a < 0) return null; const b = text.indexOf('\nEND $fn$;', a); return text.slice(a, b + 10) }
const F1C = citeste('../../supabase/migrations/20270306b_portal_f1c_login_conturi.sql')
describe('paritatea corpurilor (VERBATIM + doar înlocuirile declarate)', () => {
  it('revenirea: identitatea = corpul F1c, trigger-ul și observația = corpurile F1a, octet cu octet', () => {
    const a = 'CREATE OR REPLACE FUNCTION public.fn_portal_angajat_curent() RETURNS integer'
    expect(corp(REV, a)).toBe(corp(F1C, a))
    for (const f of ['fn_hr_cereri_stare() RETURNS trigger', 'fn_portal_observatie_depune('])
      expect(corp(REV, 'CREATE OR REPLACE FUNCTION public.' + f)).toBe(corp(F1A, 'CREATE FUNCTION public.' + f).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'))
  })
  it('migrarea: trigger-ul și observația = F1a cu EXACT înlocuirile declarate (identitatea portalului; autorul nu se notifică)', () => {
    const stareF1a = corp(F1A, 'CREATE FUNCTION public.fn_hr_cereri_stare() RETURNS trigger')
    const stareErp = corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_hr_cereri_stare() RETURNS trigger')
    // ce a dispărut: DOAR cele două verificări ale contului teren (depunere / anulare); ce a apărut: identitatea portalului = fișa
    const linii = t => t.split('\n')
    const scoase = linii(stareF1a).filter(l => !linii(stareErp).includes(l))
    const puse = linii(stareErp).filter(l => !linii(stareF1a).includes(l))
    expect(scoase.filter(l => !/^\s*--/.test(l)).sort()).toEqual([
      "      IF NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.employee_id = NEW.employee_id AND ct.stare = 'activ')",
      '         OR public.fn_teren_eligibil(v_uid) IS NOT TRUE THEN',
      'CREATE FUNCTION public.fn_hr_cereri_stare() RETURNS trigger',
      "      IF NOT EXISTS (SELECT 1 FROM public.conturi_teren ct WHERE ct.auth_user_id = v_uid AND ct.employee_id = OLD.employee_id AND ct.stare = 'activ')",
      '         OR public.fn_teren_eligibil(v_uid) IS NOT TRUE THEN'].sort())
    expect(puse.filter(l => !/^\s*--/.test(l))).toEqual([
      'CREATE OR REPLACE FUNCTION public.fn_hr_cereri_stare() RETURNS trigger',
      '      IF public.fn_portal_angajat_curent() IS DISTINCT FROM NEW.employee_id THEN',
      '      IF public.fn_portal_angajat_curent() IS DISTINCT FROM OLD.employee_id THEN'])
    const obsF1a = corp(F1A, 'CREATE FUNCTION public.fn_portal_observatie_depune(')
    const obsErp = corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_portal_observatie_depune(')
    const pref = obsF1a.slice(0, obsF1a.indexOf('  INSERT INTO public.notifications')).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
    expect(obsErp.startsWith(pref)).toBe(true)                                         // tot ce e înaintea notificării: identic
    expect(obsErp.slice(obsErp.lastIndexOf('  RETURN jsonb_build_object'))).toBe(obsF1a.slice(obsF1a.lastIndexOf('  RETURN jsonb_build_object')))
    // între ele: DOAR blocul notificării (2 linii de comentariu + condițiile asupra autorului)
    const mijloc = t => t.slice(t.indexOf('  INSERT INTO public.notifications'), t.lastIndexOf('  RETURN jsonb_build_object'))
    expect(mijloc(obsErp)).toContain("                   AND pd2.profile_id IS DISTINCT FROM v_uid\n")
    expect(mijloc(obsErp)).toContain('   WHERE d.pid IS NOT NULL AND d.pid IS DISTINCT FROM v_uid\n     AND NOT EXISTS (SELECT 1 FROM public.profiles s WHERE s.id = d.pid AND s.employee_id = v_emp)\n')
  })
})

describe('/m: calea ERP în ecran', () => {
  const cod = faraComentarii(citeste('../AppMobilManageri.jsx'))
  it('butonul „Portalul meu” există DOAR sub portalErp, iar portalErp se deschide DOAR la true de la fn_portal_acces_disponibil, pe clientul legat', () => {
    // porțile /m (21.12.2026): fiecare buton are câmpul vizibil (lista se filtrează pe vizibil === true) în loc de spread-ul condiționat
    expect(cod).toMatch(/\{ icon: '[^']+', label: 'Portalul meu[^\n]*, vizibil: !!portalErp \},?\n/)
    expect(cod).toMatch(/\]\.filter\(b => b\.vizibil === true\)/)
    expect(cod).toMatch(/pc\.client\.rpc\('fn_portal_acces_disponibil'\)\)\s*\.then\(r => \{ if \(pc\.activ\(\) && contRef\.current === pc\.uid && arataPortalErp\(r\)\) setPortalErp\(\{ uid: pc\.uid, client: pc\.client \}\) \}\)/)
    // singurele alte scrieri ale lui portalErp: închiderea (null)
    expect([...cod.matchAll(/setPortalErp\((?!\{ uid: pc\.uid)/g)].map(m => cod.slice(m.index, m.index + 18))).toEqual(['setPortalErp(null)'])
    expect(cod).not.toMatch(/supabase\.rpc\('fn_portal_/)                 // portalul nu folosește niciodată clientul ERP comun
  })
  it('întrebarea de disponibilitate vine DUPĂ recunoașterea contului teren (teren nu întreabă nimic)', () => {
    expect(cod.indexOf('if (esteContTeren(session))')).toBeGreaterThan(0)
    expect(cod.indexOf("pc.client.rpc('fn_portal_acces_disponibil')")).toBeGreaterThan(cod.indexOf('if (esteContTeren(session))'))
  })
  it('ecranul deschis e PortalAngajat (același ca la teren, deci aceeași listă de RPC-uri), cu clientul LEGAT de cont și uid-ul lui', () => {
    expect(cod).toMatch(/if \(view === 'portal_erp' && portalErp\) return <Shell><PortalAngajat key=\{portalErp\.uid\} client=\{portalErp\.client\} uid=\{portalErp\.uid\}/)
    expect(faraComentarii(citeste('./PortalIntrare.jsx'))).toMatch(/<PortalAngajat /)
  })
  it('schimbarea contului sesiunii închide clientul portalului și portalul (onAuthStateChange), la fel demontarea', () => {
    const ef = cod.slice(cod.indexOf('supabase.auth.onAuthStateChange('), cod.indexOf('}, [])', cod.indexOf('supabase.auth.onAuthStateChange(')))
    expect(ef).toMatch(/if \(contRef\.current === null \|\| uid === contRef\.current\) return/)
    expect(ef).toMatch(/portalRef\.current\.inchide\(\)/)
    expect(ef).toMatch(/setPortalErp\(null\)/)
    expect(ef).toMatch(/unsubscribe\(\)/)
  })
})

// Clientul portalului ERP legat de cont (Jakarinos r1 P1): SDK-ul REAL, transportul fals; contul din tokenul fiecărei cereri
const URL_SB = 'https://proiect-test.supabase.co', ANON = 'cheie-publica-test'
const UID_A = '00000000-0000-4000-8000-000000000400', UID_B = '00000000-0000-4000-8000-000000000401'
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const tok = uid => `${b64u({ alg: 'HS256' })}.${b64u({ sub: uid, role: 'authenticated' })}.semnatura-test`
const { creeazaClientPortalErp } = await import('./portalClient.js')
const { subJwt } = await import('./portalLogica.js')
function transport() {
  const trimise = []
  vi.stubGlobal('fetch', vi.fn(async (input, init) => {
    trimise.push({ fn: /\/rpc\/([a-z0-9_]+)/.exec(String(input))?.[1], sub: subJwt(String(new Headers(init?.headers || {}).get('authorization') || '').replace(/^Bearer\s+/i, '')) })
    return new Response(JSON.stringify({ id: 1 }), { status: 200, headers: { 'content-type': 'application/json' } })
  }))
  return trimise
}
describe('creeazaClientPortalErp: o cerere a contului A nu pleacă niciodată cu sesiunea altui cont', () => {
  afterEach(() => vi.unstubAllGlobals())
  const nou = (uid, cit) => creeazaClientPortalErp(uid, cit, { url: URL_SB, cheiePublica: ANON })
  it('tokenul contului legat -> cererea pleacă, cu acel token', async () => {
    const trimise = transport()
    const pc = nou(UID_A, async () => tok(UID_A))
    const r = await pc.client.rpc('fn_portal_concediu_sold')
    expect(r.error).toBe(null)
    expect(trimise).toEqual([{ fn: 'fn_portal_concediu_sold', sub: UID_A }])
  })
  it('sesiunea curentă e a lui B -> NIMIC nu pleacă (401 FARA_SESIUNE local), rezultat „necunoscut” pentru ecran (intenția rămâne)', async () => {
    const trimise = transport()
    const pc = nou(UID_A, async () => tok(UID_B))
    const r = await pc.client.rpc('fn_portal_concediu_depune', { p_cheie: 'k', p_data_start: '2027-01-04', p_data_sfarsit: '2027-01-05' })
    expect(trimise).toEqual([])
    expect(r.error?.code).toBe('FARA_SESIUNE')
    expect(r.status).toBe(401)
  })
  // bariera (Jakarinos r2): cererea e PORNITĂ efectiv (.then) și callback-ul de token e deja INTRAT înainte de schimbare / închidere
  const cuBariera = () => {
    let intrat, porneste
    const intrare = new Promise(r => { intrat = r }), asteptare = new Promise(r => { porneste = r })
    return { intrare, porneste, asteapta: async () => { intrat(); await asteptare } }
  }
  it('scenariul r1: trimiterea a început și așteaptă, contul se schimbă A -> B, apoi continuă -> nimic nu pleacă', async () => {
    const trimise = transport()
    let sesiune = tok(UID_A)
    const b = cuBariera()
    const pc = nou(UID_A, async () => { await b.asteapta(); return sesiune })   // tokenul se citește la expediere, după așteptare
    const p = pc.client.rpc('fn_portal_concediu_depune', { p_cheie: 'k', p_data_start: '2027-01-04', p_data_sfarsit: '2027-01-05' }).then(x => x)
    await b.intrare                                                              // cererea a pornit și e în callback
    sesiune = tok(UID_B)                                                         // schimbarea contului cât timp cererea așteaptă
    b.porneste()
    const r = await p
    expect(trimise).toEqual([])
    expect(r.error?.code).toBe('FARA_SESIUNE')
  })
  it('control pentru barieră: fără schimbare, aceeași cerere pornită și așteptată PLEACĂ cu tokenul lui A', async () => {
    const trimise = transport()
    const b = cuBariera()
    const pc = nou(UID_A, async () => { await b.asteapta(); return tok(UID_A) })
    const p = pc.client.rpc('fn_portal_concediu_sold').then(x => x)
    await b.intrare
    b.porneste()
    expect((await p).error).toBe(null)
    expect(trimise).toEqual([{ fn: 'fn_portal_concediu_sold', sub: UID_A }])
  })
  it('închis (cont schimbat / demontare) -> nimic nu mai pleacă, chiar cu tokenul contului legat', async () => {
    const trimise = transport()
    const pc = nou(UID_A, async () => tok(UID_A))
    pc.inchide()
    expect(pc.activ()).toBe(false)
    expect((await pc.client.rpc('fn_portal_concediu_sold')).error?.code).toBe('FARA_SESIUNE')
    expect(trimise).toEqual([])
  })
  it('închis CÂT TIMP cererea își citea tokenul -> nimic nu pleacă', async () => {
    const trimise = transport()
    const b = cuBariera()
    const pc = nou(UID_A, async () => { await b.asteapta(); return tok(UID_A) })
    const p = pc.client.rpc('fn_portal_concediu_sold').then(x => x)
    await b.intrare                                                              // cererea a pornit și e în callback
    pc.inchide(); b.porneste()
    expect((await p).error?.code).toBe('FARA_SESIUNE')
    expect(trimise).toEqual([])
  })
  for (const [caz, uid, cit] of [['fără sesiune', UID_A, async () => null], ['citirea sesiunii aruncă', UID_A, async () => { throw new Error('x') }],
    ['token fără sub', UID_A, async () => `${b64u({ alg: 'HS256' })}.${b64u({ role: 'authenticated' })}.s`], ['token stricat', UID_A, async () => 'nu-e-jwt'],
    ['uid gol', '', async () => tok('')], ['uid lipsă', null, async () => tok(UID_A)]])
    it(`${caz} -> nimic nu pleacă`, async () => {
      const trimise = transport()
      expect((await nou(uid, cit).client.rpc('fn_portal_concediu_sold')).error?.code).toBe('FARA_SESIUNE')
      expect(trimise).toEqual([])
    })
})
