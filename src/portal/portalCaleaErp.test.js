// Calea ERP a portalului (migrarea 20270307a): logica butonului + verificări statice între ecran și migrare.
// Așteptările vin din brief (B: butonul doar după fn_portal_acces_disponibil; ecranele ERP și teren = aceeași listă de RPC-uri;
// ecranele nu cheamă tabele) și din contractul migrării (GRANT-urile), nu din codul testat (L25).
import { describe, expect, it } from 'vitest'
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
  it('butonul „Portalul meu” există DOAR sub portalErp, iar portalErp vine DOAR din fn_portal_acces_disponibil prin arataPortalErp', () => {
    expect(cod).toMatch(/\.\.\.\(portalErp \? \[\{ icon: '[^']+', label: 'Portalul meu/)
    expect([...cod.matchAll(/setPortalErp\(/g)].length).toBe(2)
    expect(cod).toMatch(/supabase\.rpc\('fn_portal_acces_disponibil'\)\)\.then\(r => setPortalErp\(arataPortalErp\(r\) \? \{ uid: user\.id \} : null\)\)\.catch\(\(\) => setPortalErp\(null\)\)/)
  })
  it('întrebarea de disponibilitate vine DUPĂ recunoașterea contului teren (teren nu întreabă nimic)', () => {
    expect(cod.indexOf('if (esteContTeren(session))')).toBeGreaterThan(0)
    expect(cod.indexOf("supabase.rpc('fn_portal_acces_disponibil')")).toBeGreaterThan(cod.indexOf('if (esteContTeren(session))'))
  })
  it('ecranul deschis e PortalAngajat (același ca la teren, deci aceeași listă de RPC-uri), cu clientul ERP și uid-ul contului', () => {
    expect(cod).toMatch(/if \(view === 'portal_erp' && portalErp\) return <Shell><PortalAngajat key=\{portalErp\.uid\} client=\{supabase\} uid=\{portalErp\.uid\}/)
    expect(faraComentarii(citeste('./PortalIntrare.jsx'))).toMatch(/<PortalAngajat /)
  })
})
