// Proba LOCALA a migrarii 20270310b (concedii: cereri automate pe luni calendaristice + refacere la corectura de pontaj + sold zile CO)
// pe PGlite 0.4.x (PostgreSQL 17.5) - NU atinge nicio baza reala.
// Baza: aceeasi ca proba 20270309c (scripts/pglite/test_pontaj_co_autogen_b_local.mjs): baza pozelor + scheletul 20270309c + 20270309b +
// 20270309c prin runner; apoi scheletul supabase/tests/20270310b_concedii_pe_luni_schelet.sql (consolidarea in forma EXACTA a productiei).
// Asteptarile sunt scrise din cerere (brief 22.12: taiere pe luni, generare la inchiderea perioadei, refacere la corectura, cereri semnate /
// scanate neatinse + semnalate, sold pe angajat si an), cu zilele numarate de mana, nu din codul migrarii. Proba pe clona o face coordonatoarea.
// Sectiuni (--sectiune t0,t1,...; implicit toate):
//   t0  validatorul runnerului (migrare + revenire), refuzul preflight pe alt corp al consolidarii (starea identica), refuzul preflight pe
//       alta lista de trigger-e pe pontaj_records (in plus / fara diurna / diurna BEFORE / alta functie), diurna neatinsa, a doua aplicare refuzata
//   t1  comportamentul: proba SQL (calea fara JWT) + manager fara HR / HR / owner prin JWT, soldul si drepturile lui, RLS-ul jurnalului
//   t2  portile: poarta co neschimbata, drepturile EXECUTE ale functiilor noi (anon / authenticated / teren)
//   t3  revenirea: refuzuri, aplicare -> revenire = starea de dinainte, jurnal cu randuri -> arhiva, reaplicare
//   t4  MUTANTI (fiecare TREBUIE prins de comportament, cu aplicarea reusita)
// Rulare (din radacina): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4.6 && node scripts/pglite/test_concedii_pe_luni_local.mjs
// (verde 52/52 pe 0.4.6, instalare curata 22.12.2026; o alta versiune PGlite poate da alta lista information_schema la replay-ul 20270306b)
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { ROOT, citeste, caRunner, bazaPoze, aplicaMig as aplicaPoze } from './poze_upload_baza.mjs'
import { P, DATE_IDENTITATI, DATE_PROBE } from './probe_teren_opt_in_date.mjs'

const NUME = '20270310b_concedii_pe_luni_sold', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const MIG = citeste(F_MIG), REV = citeste(F_REV)
const MIG_A = citeste('supabase/migrations/20270309b_pontaj_co_autogen_fara_blocare.sql')
const MIG_B = citeste('supabase/migrations/20270309c_pontaj_co_autogen_b.sql')
const SCHELET_B = citeste('supabase/tests/20270309c_pontaj_co_autogen_b_schelet.sql')
const SCHELET = citeste('supabase/tests/20270310b_concedii_pe_luni_schelet.sql')
const TEST_SQL = citeste('supabase/tests/20270310b_concedii_pe_luni.test.sql')
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3,t4').split(',')
const ruleaza = s => SECTIUNI.includes(s)
let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }

const PY = (() => {
  if (process.env.PYTHON) return [process.env.PYTHON]
  for (const c of [['python3'], ['py', '-3'], ['python']]) {
    try { if (/^Python 3\./.test(execFileSync(c[0], [...c.slice(1), '--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim())) return c } catch { /* urmatorul */ }
  }
  return ['python3']
})()
const validator = fisier => {
  try {
    const o = execFileSync(PY[0], [...PY.slice(1), join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.stdout || e.message).trim() } }
}

// identitati sintetice (datele probei Probe): E1 = manager cu drept de pontaj, fara HR; H1 = HR editor cu drept de pontaj; O1 = owner;
// V1 = cont fara drept de pontaj si fara HR. Fise: 600, 601 (fara cont).
const DATE = `
INSERT INTO public.employees (id, name, active) VALUES (600, 'MUNCITOR UNU', true), (601, 'MUNCITOR DOI', true);
UPDATE public.profiles SET can_access_pontaj_brut = true WHERE id IN ('${P.E1}', '${P.H1}');`

async function baza({ faraSchelet = false } = {}) {
  const db = await bazaPoze(DATE_IDENTITATI, DATE_PROBE)
  await aplicaPoze(db)
  await db.exec('RESET ROLE')
  await db.exec(SCHELET_B)
  await db.exec(DATE)
  await caRunner(db, '20270309b_pontaj_co_autogen_fara_blocare', MIG_A)
  await caRunner(db, '20270309c_pontaj_co_autogen_b', MIG_B)
  await db.exec('RESET ROLE')
  if (!faraSchelet) await db.exec(SCHELET)
  return db
}
const aplica = (db, text = MIG) => caRunner(db, NUME, text)
const revino = (db, text = REV) => caRunner(db, NUME_REV, text)
const eroare = async p => { try { await p; return null } catch (e) { return e.message } }
const val = async (db, sql, p) => { await db.exec('RESET ROLE'); const r = (await db.query(sql, p)).rows[0]; return r ? Object.values(r)[0] : undefined }

// o cerere ca un client PostgREST: rolul real + JWT (sub); intoarce randurile ultimei interogari (query) sau doar ok (exec)
async function ca(db, uid, sql, { rol = 'authenticated', randuri = false } = {}) {
  const note = []
  await db.exec('RESET ROLE')
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol};`)
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid || ''])
  await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [uid ? JSON.stringify({ sub: uid, role: rol }) : ''])
  try {
    let rows = null
    if (randuri) rows = (await db.query(sql)).rows
    else await db.exec(sql, { onNotice: n => note.push(n.message) })
    await db.exec('COMMIT')
    return { ok: true, note, rows }
  } catch (e) { await db.exec('ROLLBACK'); return { ok: false, cod: e.code, msg: e.message, note } }
}
const pontaj = (emp, zi, norma) => `INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (${emp}, '${zi}', '${norma}')`
// cererile ACTIVE: MM-DD..MM-DD:zile
const active = async (db, emp) => {
  await db.exec('RESET ROLE')
  return (await db.query(`SELECT to_char(c.data_start, 'MM-DD') || '..' || to_char(c.data_sfarsit, 'MM-DD') || ':' || c.nr_zile_lucratoare AS k
    FROM public.hr_cereri_concediu c WHERE c.employee_id = $1 AND c.status NOT IN ('respinsa', 'anulata') ORDER BY c.data_start, c.id`, [emp])).rows.map(x => x.k).join(',') || '-'
}
const STARE = async db => val(db, `SELECT jsonb_build_object(
  'fn', (SELECT string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef, coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner),
         coalesce(p.proconfig::text, '-'), p.provolatile, p.procost, coalesce(obj_description(p.oid, 'pg_proc'), '-')), ',' ORDER BY p.oid::regprocedure::text)
         FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'trg', (SELECT string_agg(x.k, ',' ORDER BY x.k) FROM (SELECT concat_ws(':', t.tgrelid::regclass::text || '.' || t.tgname, t.tgtype, t.tgenabled, t.tgfoid::regprocedure::text,
          pg_get_triggerdef(t.oid)) AS k FROM pg_trigger t WHERE NOT t.tgisinternal) x),
  'tab', (SELECT string_agg(c.relname || ':' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  'pol', (SELECT string_agg(p.polrelid::regclass::text || '.' || p.polname || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY 1)
          FROM pg_policy p),
  'cereri', (SELECT md5(coalesce(string_agg(to_jsonb(c)::text, ',' ORDER BY c.id), '')) FROM public.hr_cereri_concediu c)) AS s`)
const diferente = (a, b) => Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => `${k}: ${String(a[k]).slice(0, 160)} != ${String(b[k]).slice(0, 160)}`)
const poarta = db => val(db, `SELECT coalesce(array_to_string(public.fn_portal_porti_lipsa_co(), ' ; '), 'NULL') AS g`)
const corpCons = db => val(db, `SELECT replace(prosrc, chr(13), '') FROM pg_proc WHERE oid = to_regprocedure('public.fn_concediu_consolidare(integer,date)')`)
// corpul vechi = constanta c_corp_vechi din migrare (paritate verificata cu scheletul in t0)
const CORP_VECHI = (() => { const a = MIG.indexOf('$vechi$') + '$vechi$'.length; return MIG.slice(a, MIG.indexOf('$vechi$', a)).replace(/\r/g, '') })()

// ---- comportamentul DUPA migrare; intoarce lista de abateri (goala = tot ce cere brief-ul) ----
async function verificaDupa(db) {
  const ab = []
  const c = (cond, msg) => { if (!cond) ab.push(msg) }
  let r
  // S. proba SQL (calea fara JWT: taiere pe luni, UPDATE / DELETE, scanata, semnata, re-taiere, idempotenta, jurnal append-only); se anuleaza singura
  const note = []
  try { await db.exec('RESET ROLE'); await db.exec(TEST_SQL, { onNotice: n => note.push(n.message) }) } catch (e) {
    try { await db.exec('ROLLBACK') } catch { /* deja anulata */ }
    ab.push(`S proba SQL: ${e.message}`)
  }
  c(note.filter(x => /^OK {3}/.test(x)).length >= 20 || ab.length > 0, `S proba SQL: prea putine verificari (${note.length})`)
  c(Number(await val(db, 'SELECT count(*) FROM public.employees WHERE id BETWEEN 990601 AND 990603')) === 0, 'S proba SQL: a lasat date in urma')

  // M1. manager fara HR: o zi CO deschisa (04.06.2030 marti, viitor, nepontat) -> cerere de o zi
  r = await ca(db, P.E1, pontaj(600, '2030-06-03', 'CO'))
  c(r.ok && await active(db, 600) === '06-03..06-03:1', `M1 manager: cererea de o zi (${r.ok} ${r.msg || ''} ${await active(db, 600)})`)
  // M2. managerul o face N: pontajul se salveaza, cererea ramane (nu are drept de anulare); consolidarea zilnica o anuleaza
  r = await ca(db, P.E1, `UPDATE public.pontaj_records SET norma = 'N' WHERE employee_id = 600 AND date = '2030-06-03'`)
  c(r.ok && await val(db, `SELECT norma FROM public.pontaj_records WHERE employee_id = 600 AND date = '2030-06-03'`) === 'N'
    && await active(db, 600) === '06-03..06-03:1', `M2 manager: pontaj salvat, cererea neatinsa (${r.ok} ${r.msg || ''} ${await active(db, 600)})`)
  await val(db, 'SELECT public.fn_concediu_consolidare(600, NULL)')
  c(await active(db, 600) === '-' && Number(await val(db, `SELECT count(*) FROM public.hr_concediu_auto_jurnal WHERE employee_id = 600 AND actiune = 'anulata' AND motiv = 'corectura_pontaj'`)) === 1,
    `M2 consolidarea zilnica anuleaza cererea (${await active(db, 600)})`)
  // M3. manager fara HR: perioada inchisa de mai multe zile (10-11.06, 12.06 N) -> cererea pe toata perioada (stiva 20270309c)
  r = await ca(db, P.E1, `INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (600, '2030-06-10', 'CO'), (600, '2030-06-11', 'CO'), (600, '2030-06-12', 'N')`)
  c(r.ok && await active(db, 600) === '06-10..06-11:2', `M3 manager: cererea pe perioada (${r.ok} ${r.msg || ''} ${await active(db, 600)})`)
  // M4. manager fara HR: o perioada care s-ar consolida peste o cerere existenta e lasata (fara anulare), cea libera din acelasi lot se creeaza
  r = await ca(db, P.E1, pontaj(600, '2030-09-16', 'CO'))
  c(r.ok && (await active(db, 600)).endsWith('09-16..09-16:1'), `M4 manager: ziua deschisa (${await active(db, 600)})`)
  r = await ca(db, P.E1, `INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (600, '2030-09-17', 'CO'), (600, '2030-09-18', 'N'),
    (600, '2030-09-23', 'CO'), (600, '2030-09-24', 'N')`)
  c(r.ok && await active(db, 600) === '06-10..06-11:2,09-16..09-16:1,09-23..09-23:1',
    `M4 manager: perioada libera creata, consolidarea lasata (${r.ok} ${r.msg || ''} ${await active(db, 600)})`)
  // H1. HR: perioada peste doua luni (29.07 l - 02.08 v; 03.08 sambata) -> doua cereri; corectura 30.07 -> refacere imediata
  r = await ca(db, P.H1, `INSERT INTO public.pontaj_records (employee_id, date, norma) SELECT 601, d::date, 'CO'
    FROM generate_series('2030-07-29'::timestamp, '2030-08-02'::timestamp, interval '1 day') d`)
  c(r.ok && await active(db, 601) === '07-29..07-31:3,08-01..08-02:2', `H1 HR: taiere pe luni (${r.ok} ${r.msg || ''} ${await active(db, 601)})`)
  r = await ca(db, P.H1, `UPDATE public.pontaj_records SET norma = 'N' WHERE employee_id = 601 AND date = '2030-07-30'`)
  c(r.ok && await active(db, 601) === '07-29..07-29:1,07-31..07-31:1,08-01..08-02:2', `H1 HR: refacere la corectura (${r.ok} ${r.msg || ''} ${await active(db, 601)})`)
  // O1. owner sterge 02.08: perioada 31.07-01.08 ramane deschisa -> zile de cate o zi
  r = await ca(db, P.O1, `DELETE FROM public.pontaj_records WHERE employee_id = 601 AND date = '2030-08-02'`)
  c(r.ok && await active(db, 601) === '07-29..07-29:1,07-31..07-31:1,08-01..08-01:1', `O1 owner: refacere la stergere (${r.ok} ${r.msg || ''} ${await active(db, 601)})`)
  // SOLD (an 2030): 601 = 21 drept, 3 zile in curs (29.07, 31.07, 01.08), 0 aprobate, 3 zile CO in pontaj, 18 ramase
  r = await ca(db, P.H1, 'SELECT * FROM public.fn_hr_concediu_sold(2030) WHERE angajat_id = 601', { randuri: true })
  const s = r.rows?.[0]
  c(r.ok && s && s.an === 2030 && s.drept_zile === 21 && s.zile_aprobate === 0 && s.zile_in_curs === 3 && s.zile_co_pontaj === 3 && s.zile_ramase === 18,
    `SOLD HR: randul 601 (${r.ok} ${r.msg || ''} ${JSON.stringify(s)})`)
  r = await ca(db, P.H1, 'SELECT count(*)::int AS n FROM public.fn_hr_concediu_sold(2030)', { randuri: true })
  c(r.ok && r.rows[0].n === Number(await val(db, 'SELECT count(*) FROM public.employees WHERE active IS TRUE')), `SOLD HR: toti angajatii activi (${JSON.stringify(r.rows)})`)
  r = await ca(db, P.E1, 'SELECT * FROM public.fn_hr_concediu_sold(2030)', { randuri: true })
  c(!r.ok && r.cod === '42501' && /CONCEDII_FARA_DREPT/.test(r.msg), `SOLD manager fara HR: refuz 42501 (${r.cod} ${r.msg})`)
  r = await ca(db, null, 'SELECT * FROM public.fn_hr_concediu_sold(2030)', { rol: 'anon', randuri: true })
  c(!r.ok && r.cod === '42501', `SOLD anon: refuz (${r.cod} ${r.msg})`)
  r = await ca(db, P.H1, 'SELECT * FROM public.fn_hr_concediu_sold(1999)', { randuri: true })
  c(!r.ok && r.cod === 'PT400', `SOLD an invalid: PT400 (${r.cod} ${r.msg})`)
  // JURNAL: HR il citeste, managerul nu vede nimic, nimeni din client nu scrie
  r = await ca(db, P.H1, 'SELECT count(*)::int AS n FROM public.hr_concediu_auto_jurnal', { randuri: true })
  c(r.ok && r.rows[0].n > 0, `JURNAL HR: citire (${JSON.stringify(r.rows)} ${r.msg || ''})`)
  r = await ca(db, P.E1, 'SELECT count(*)::int AS n FROM public.hr_concediu_auto_jurnal', { randuri: true })
  c(r.ok && r.rows[0].n === 0, `JURNAL manager: nimic vizibil (${JSON.stringify(r.rows)} ${r.msg || ''})`)
  r = await ca(db, P.H1, `INSERT INTO public.hr_concediu_auto_jurnal (cerere_id, employee_id, data_start, data_sfarsit, actiune, motiv) VALUES (1, 600, '2030-01-01', '2030-01-01', 'creata', 'zi')`)
  c(!r.ok && r.cod === '42501', `JURNAL: INSERT din client refuzat (${r.cod} ${r.msg})`)
  // PLAN: functiile interne nu sunt executabile din client
  r = await ca(db, P.H1, 'SELECT * FROM public.fn_concediu_plan_auto(600, NULL)', { randuri: true })
  c(!r.ok && r.cod === '42501', `PLAN: refuz din client (${r.cod} ${r.msg})`)
  return ab
}

const main = async () => {
  if (ruleaza('t0')) {
    console.log('t0 validator, preflight')
    const v1 = validator(join(ROOT, F_MIG)), v2 = validator(join(ROOT, F_REV))
    ok(v1.ok, `validatorul accepta migrarea (${v1.out.slice(0, 200)})`)
    ok(v2.ok, `validatorul accepta revenirea (${v2.out.slice(0, 200)})`)
    const corpSchelet = (() => { const a = SCHELET.indexOf('AS $function$') + 'AS $function$'.length; return SCHELET.slice(a, SCHELET.indexOf('$function$;', a)).replace(/\r/g, '') })()
    ok(corpSchelet === CORP_VECHI, 'scheletul are corpul c_corp_vechi al migrarii (paritate)')
    ok(REV.replace(/\r/g, '').includes(`AS $function$${CORP_VECHI}$function$;`) && CORP_VECHI.startsWith('\nDECLARE') && CORP_VECHI.endsWith('\nEND '),
      'revenirea repune exact corpul c_corp_vechi')
    // preflight: consolidarea in forma scheletului 20270309c (alti parametri, corp scurtat) -> refuz, nimic schimbat
    const db0 = await baza({ faraSchelet: true })
    const s0 = await STARE(db0)
    const e0 = await eroare(aplica(db0))
    ok(/fn_concediu_consolidare nu are forma asteptata/.test(e0 || ''), `preflight: alta semnatura a consolidarii refuzata (${(e0 || 'TRECE').slice(0, 120)})`)
    ok(diferente(s0, await STARE(db0)).length === 0, 'preflight: starea identica dupa refuz')
    // preflight: lista trigger-elor de pe pontaj_records trebuie sa fie EXACT cea a productiei (diurna 29 + generarea 4 / 16)
    const TRG = [
      ['un trigger BEFORE DELETE in plus', `CREATE FUNCTION public.t_trg_in_plus() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN OLD; END $f$;
        CREATE TRIGGER t_in_plus BEFORE DELETE ON public.pontaj_records FOR EACH ROW EXECUTE FUNCTION public.t_trg_in_plus();`, /t_in_plus:t_trg_in_plus\(\):11/],
      ['fara trigger-ul de diurna', 'DROP TRIGGER tg_pontaj_warn_diurna_retroactiv ON public.pontaj_records;', /\(trg_pontaj_co_autogen_ins:trg_pontaj_co_autogen\(\):4,/],
      ['diurna BEFORE in loc de AFTER', `DROP TRIGGER tg_pontaj_warn_diurna_retroactiv ON public.pontaj_records;
        CREATE TRIGGER tg_pontaj_warn_diurna_retroactiv BEFORE INSERT OR UPDATE OR DELETE ON public.pontaj_records FOR EACH ROW
          EXECUTE FUNCTION public.fn_pontaj_warn_diurna_retroactiv();`, /tg_pontaj_warn_diurna_retroactiv:fn_pontaj_warn_diurna_retroactiv\(\):31/],
      ['diurna pe alta functie', `CREATE FUNCTION public.t_diurna_alta() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NULL; END $f$;
        DROP TRIGGER tg_pontaj_warn_diurna_retroactiv ON public.pontaj_records;
        CREATE TRIGGER tg_pontaj_warn_diurna_retroactiv AFTER INSERT OR UPDATE OR DELETE ON public.pontaj_records FOR EACH ROW
          EXECUTE FUNCTION public.t_diurna_alta();`, /tg_pontaj_warn_diurna_retroactiv:t_diurna_alta\(\):29/],
    ]
    for (const [nume, sql, lista] of TRG) {
      const dbt = await baza()
      await dbt.exec('RESET ROLE')
      await dbt.exec(sql)
      const st = await STARE(dbt)
      const et = await eroare(aplica(dbt))
      ok(/trigger-ele de pe pontaj_records nu sunt cele revizuite/.test(et || '') && lista.test(et || ''),
        `preflight: ${nume} -> refuz cu lista reala (${(et || 'TRECE').slice(0, 220)})`)
      ok(diferente(st, await STARE(dbt)).length === 0, `preflight: ${nume} -> starea identica`)
    }
    const db = await baza()
    // preflight: aceeasi semnatura, corp diferit cu un singur caracter -> refuz, nimic schimbat
    await db.exec('RESET ROLE')
    await db.exec(`CREATE OR REPLACE FUNCTION public.fn_concediu_consolidare(p_employee_id integer DEFAULT NULL::integer, p_de_la date DEFAULT NULL::date)
      RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$${CORP_VECHI.replace('v_singles int := 0;', 'v_singles int := 0; ')}$function$`)
    const s1 = await STARE(db)
    const e1 = await eroare(aplica(db))
    ok(/corpul fn_concediu_consolidare difera/.test(e1 || ''), `preflight: alt corp al consolidarii refuzat (${(e1 || 'TRECE').slice(0, 120)})`)
    ok(diferente(s1, await STARE(db)).length === 0, 'preflight: starea identica dupa refuz (corp)')
    await db.exec(`CREATE OR REPLACE FUNCTION public.fn_concediu_consolidare(p_employee_id integer DEFAULT NULL::integer, p_de_la date DEFAULT NULL::date)
      RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$${CORP_VECHI}$function$`)
    const DIURNA = `SELECT concat_ws('|', t.oid, t.tgenabled::text, t.tgtype, pg_get_triggerdef(t.oid), p.oid, md5(p.prosrc), p.prosecdef, coalesce(p.proacl::text, '-'))
      FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgname = 'tg_pontaj_warn_diurna_retroactiv' AND t.tgrelid = 'public.pontaj_records'::regclass`
    const LISTA = `SELECT string_agg(t.tgname || ':' || t.tgtype::text || ':' || t.tgenabled::text, ',' ORDER BY t.tgname COLLATE "C") FROM pg_trigger t
      WHERE t.tgrelid = 'public.pontaj_records'::regclass AND NOT t.tgisinternal`
    const diurna0 = await val(db, DIURNA)
    const ea = await eroare(aplica(db))
    ok(ea === null, `aplicarea pe forma productiei${ea ? ' (' + ea.slice(0, 200) + ')' : ''}`)
    ok(diurna0 && await val(db, DIURNA) === diurna0, 'aplicare: trigger-ul de diurna si functia lui neatinse')
    ok(await val(db, LISTA) === 'tg_pontaj_warn_diurna_retroactiv:29:O,trg_pontaj_co_autogen_ins:4:O,trg_pontaj_co_autogen_upd:16:O,trg_pontaj_co_corectura_del:8:O',
      `aplicare: lista trigger-elor de pe pontaj_records (${await val(db, LISTA)})`)
    const corp = await corpCons(db)
    ok(corp.startsWith('\n-- 20270310b') && !corp.includes('"'), 'corpul nou: marcaj, fara ghilimele duble (garda 20270309c)')
    const e2 = await eroare(aplica(db))
    ok(/exista deja/.test(e2 || ''), `a doua aplicare refuzata (${(e2 || 'TRECE').slice(0, 80)})`)
  }
  if (ruleaza('t1')) {
    console.log('t1 comportament')
    const db = await baza()
    await aplica(db)
    const ab = await verificaDupa(db)
    ok(ab.length === 0, `comportamentul dupa migrare = cererea (${ab.length} abateri)${ab.length ? '\n      ' + ab.join('\n      ') : ''}`)
  }
  if (ruleaza('t2')) {
    console.log('t2 porti si drepturi')
    const db = await baza()
    const g0 = await poarta(db)
    await aplica(db)
    ok(await poarta(db) === g0, `poarta co neschimbata (${g0.slice(0, 120)})`)
    const drept = async (rol, f) => val(db, `SELECT has_function_privilege('${rol}', '${f}', 'EXECUTE') AS d`)
    const F = ['public.fn_concediu_plan_auto(integer,date)', 'public.trg_pontaj_co_corectura()', 'public.fn_hr_concediu_sold(integer)',
      'public.fn_concediu_auto_modificabila(text,text,text,uuid,timestamp with time zone,uuid,timestamp with time zone,text)']
    for (const f of F) {
      ok(!(await drept('anon', f)) && !(await drept('teren', f)) && !(await drept('service_role', f)), `${f}: fara EXECUTE pentru anon / teren / service_role`)
      ok((await drept('authenticated', f)) === (f === 'public.fn_hr_concediu_sold(integer)'), `${f}: EXECUTE authenticated doar pe sold`)
    }
    ok(!(await val(db, `SELECT has_table_privilege('authenticated', 'public.hr_concediu_auto_jurnal', 'INSERT') OR has_table_privilege('authenticated', 'public.hr_concediu_auto_jurnal', 'UPDATE')
      OR has_table_privilege('authenticated', 'public.hr_concediu_auto_jurnal', 'DELETE') OR has_table_privilege('anon', 'public.hr_concediu_auto_jurnal', 'SELECT') AS d`)),
      'jurnalul: authenticated doar SELECT, anon nimic')
  }
  if (ruleaza('t3')) {
    console.log('t3 revenire')
    const db = await baza()
    const s0 = await STARE(db)
    await aplica(db)
    ok((await eroare(revino(db))) === null, 'revenirea imediata (jurnal gol)')
    const d1 = diferente(s0, await STARE(db))
    ok(d1.length === 0, `revenire = starea de dinainte${d1.length ? ': ' + d1.join(' | ') : ''}`)
    ok(await corpCons(db) === CORP_VECHI, 'revenire: corpul consolidarii = c_corp_vechi')
    ok((await eroare(aplica(db))) === null, 'reaplicare dupa revenire')
    // cu randuri in jurnal -> arhiva
    await ca(db, P.H1, `INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (601, '2030-03-04', 'CO'), (601, '2030-03-05', 'N')`)
    const nJ = Number(await val(db, 'SELECT count(*) FROM public.hr_concediu_auto_jurnal'))
    ok(nJ > 0, `jurnal cu randuri inainte de revenire (${nJ})`)
    // revenire refuzata daca pe pontaj_records a aparut alt trigger dupa aplicare (lista exacta)
    await db.exec('RESET ROLE')
    await db.exec(`CREATE FUNCTION public.t_trg_rev() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NULL; END $f$;
      CREATE TRIGGER t_rev_in_plus AFTER DELETE ON public.pontaj_records FOR EACH STATEMENT EXECUTE FUNCTION public.t_trg_rev();`)
    const sT = await STARE(db)
    const eT = await eroare(revino(db))
    ok(/nu sunt cele lasate de migrare \(.*t_rev_in_plus:t_trg_rev\(\):8/.test(eT || ''), `revenire refuzata pe un trigger in plus (${(eT || 'TRECE').slice(0, 160)})`)
    ok(diferente(sT, await STARE(db)).length === 0, 'revenire refuzata (trigger): starea identica')
    await db.exec('RESET ROLE')
    await db.exec('DROP TRIGGER t_rev_in_plus ON public.pontaj_records; DROP FUNCTION public.t_trg_rev();')
    // revenire refuzata daca corpul consolidarii s-a schimbat dupa aplicare
    const corp = await corpCons(db)
    await db.exec('RESET ROLE')
    await db.exec(`CREATE OR REPLACE FUNCTION public.fn_concediu_consolidare(p_employee_id integer DEFAULT NULL::integer, p_de_la date DEFAULT NULL::date)
      RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$${corp.replace('RETURN v_create;', 'RETURN v_create + 0;')}$function$`)
    const s1 = await STARE(db)
    const e1 = await eroare(revino(db))
    ok(/nu mai e cel pus de 20270310b/.test(e1 || ''), `revenire refuzata pe corp schimbat (${(e1 || 'TRECE').slice(0, 100)})`)
    ok(diferente(s1, await STARE(db)).length === 0, 'revenire refuzata: starea identica')
    await db.exec(`CREATE OR REPLACE FUNCTION public.fn_concediu_consolidare(p_employee_id integer DEFAULT NULL::integer, p_de_la date DEFAULT NULL::date)
      RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$${corp}$function$`)
    ok((await eroare(revino(db))) === null, 'revenirea cu jurnal plin')
    ok(Number(await val(db, `SELECT count(*) FROM public.hr_concediu_auto_jurnal_arh_20270310b`)) === nJ
      && await val(db, `SELECT to_regclass('public.hr_concediu_auto_jurnal') IS NULL AS x`), 'jurnalul pastrat ca arhiva, cu toate randurile')
    ok((await eroare(aplica(db))) === null, 'reaplicare cu arhiva prezenta')
    const e3 = await eroare(revino(db))
    ok(/arhiva jurnalului exista deja/.test(e3 || ''), `a doua revenire cu arhiva existenta refuzata (${(e3 || 'TRECE').slice(0, 80)})`)
  }
  if (ruleaza('t4')) {
    console.log('t4 mutanti')
    const inloc = (text, din, in_) => { if (!text.includes(din)) throw new Error('mutant: textul nu exista: ' + din.slice(0, 60)); return text.split(din).join(in_) }
    const MUT = [
      ['fara taiere pe luni', t => inloc(inloc(t, "PARTITION BY lb.e, date_trunc('month', lb.d::timestamp) ORDER BY lb.d", 'PARTITION BY lb.e ORDER BY lb.d'),
        'GROUP BY x.e, x.luna, x.g', 'GROUP BY x.e, x.g')],
      ['cererea semnata devine modificabila', t => inloc(t, "SELECT coalesce(p_sursa = 'reconciliere' AND p_status = 'depusa'", "SELECT coalesce(p_sursa = 'reconciliere' OR p_status = 'depusa'")],
      ['managerul incearca anularea', t => inloc(t, 'v_poate_anula := v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS TRUE;', 'v_poate_anula := true;')],
      ['semnalarea fara deduplicare', t => inloc(t, "ON CONFLICT (cerere_id, zile) WHERE actiune = 'semnalata' DO NOTHING\n", '')],
      ['stergerea nu reface', t => inloc(t, "FROM old_rows o WHERE o.norma = 'CO'", "FROM old_rows o WHERE o.norma = 'XX'")],
      ['stergerea reface doar primul angajat din instructiune', t => inloc(t, "WHERE o.norma = 'CO' ORDER BY 1 LOOP", "WHERE o.norma = 'CO' ORDER BY 1 LIMIT 1 LOOP")],
      ['fara refacere la corectura', t => inloc(t, "AND (NOT (daterange(c.data_start, c.data_sfarsit, '[]') = ANY (v_plan))", "AND (false")],
    ]
    for (const [nume, f] of MUT) {
      let text
      try { text = f(MIG.replace(/\r\n/g, '\n')) } catch (e) { ok(false, `mutantul „${nume}”: ${e.message}`); continue }
      const db = await baza()
      const e = await eroare(aplica(db, text))
      if (e) { ok(false, `mutantul „${nume}”: aplicarea a picat (${e.slice(0, 100)}) - mutant invalid`); continue }
      const ab = await verificaDupa(db)
      ok(ab.length > 0, `mutantul „${nume}” e prins (${ab.slice(0, 2).join(' | ').slice(0, 200)})`)
    }
  }
  console.log(`\n${nrOk} OK, ${esec} esecuri`)
  process.exit(esec ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(2) })
