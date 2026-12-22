// Proba LOCALA a migrarii 20270310b (concedii: cereri automate pe luni calendaristice + refacere la corectura de pontaj + sold zile CO)
// pe PGlite 0.4.x (PostgreSQL 17.5) - NU atinge nicio baza reala.
// Baza: aceeasi ca proba 20270309c (scripts/pglite/test_pontaj_co_autogen_b_local.mjs): baza pozelor + scheletul 20270309c + 20270309b +
// 20270309c prin runner; apoi scheletul supabase/tests/20270310b_concedii_pe_luni_schelet.sql (consolidarea in forma EXACTA a productiei).
// Asteptarile sunt scrise din cerere (brief 22.12: taiere pe luni, generare la inchiderea perioadei, refacere la corectura, cereri semnate /
// scanate neatinse + semnalate, sold pe angajat si an), cu zilele numarate de mana, nu din codul migrarii. Proba pe clona o face coordonatoarea.
// Sectiuni (--sectiune t0,t1,...; implicit toate; --test-sql <fisier> = alta versiune a probei SQL):
//   t0  validatorul runnerului (migrare + revenire), refuzul preflight pe alt corp al consolidarii (starea identica), refuzul preflight pe
//       alta lista de trigger-e pe pontaj_records (in plus / fara diurna / diurna BEFORE / alta functie), diurna neatinsa, a doua aplicare refuzata
//   t1  comportamentul: proba SQL (calea fara JWT) + manager fara HR / HR / owner prin JWT, soldul si drepturile lui, RLS-ul jurnalului
//   t2  portile: poarta co neschimbata, drepturile EXECUTE ale functiilor noi (anon / authenticated / teren)
//   t3  revenirea: refuzuri, aplicare -> revenire = starea de dinainte, jurnal cu randuri -> arhiva, reaplicare
//   t4  MUTANTI (fiecare TREBUIE prins de comportament, cu aplicarea reusita)
//   t5  (r3) proba SQL pe forma clonei: diurna reala fara sonda (trigger-sonda in tranzactia probei), garda coloanelor NOT NULL fara implicit
//   t6  (r3) previzualizarea pe productie (supabase/tests/20270310b_previzualizare_productie.sql): paritate textuala cu migrarea, doar citire,
//       paritate cu PRIMA consolidare dupa aplicare (jurnal, notificari, valoarea intoarsa), asteptari scrise de mana, mutanti
// Baza are constrangerea productiei employees.department NOT NULL fara implicit (proba clonei 22.12.2026).
// Rulare (din radacina): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4.6 && node scripts/pglite/test_concedii_pe_luni_local.mjs
// (verde 68/68 pe 0.4.6, instalare curata 22.12.2026, r3; r4: t0-t3,t5,t6 62/62 + t2,t4 23/23; o alta versiune PGlite poate da alta lista
// information_schema la replay-ul 20270306b). Cursa cu semnarea (doua sesiuni) NU se poate proba pe PGlite (o singura sesiune):
// supabase/tests/20270310b_concedii_concurenta.sh, pe clona.
// r5 (review jak r2): preflight-ul pe corpul trigger-ului de salvare (t0, doua refuzuri), ordinea comuna intr-o instructiune pe doi angajati
// (A9) si suprapunerea a doua cereri protejate (A10) in proba SQL, revenirea pe trigger (t3, trei refuzuri + lantul 10b -> 09c -> 09b),
// mutanti noi (t4: fara semnalarea suprapunerilor, suprapunerea anuleaza, ordinea descrescatoare; t6: previzualizarea fara suprapuneri).
// Verde pe 0.4.6 (22.12.2026): t0 28/28; t1,t2,t3,t5,t6 + t3,t4 fara esecuri. Deadlock-ul intre DOUA sesiuni: S5 / S6 pe clona.
// r6 (review jak r3 P1): A11 in proba SQL (UPSERT mixt intr-o instructiune: UPDATE inaintea INSERT; lock-ul GLOBAL al consolidarii tinut),
// mutanti t4 noi: fara lock-ul global, lock-ul global dupa lock-ul angajatului. Cursa reala UPSERT mixt (doua sesiuni): S7 / S7m pe clona.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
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
// --test-sql <fisier> = alta versiune a probei SQL (ex. cea de dinaintea r3, ca dovada ca baza noua o prinde); implicit fisierul din repo
const TEST_SQL = citeste(process.argv.includes('--test-sql') ? process.argv[process.argv.indexOf('--test-sql') + 1] : 'supabase/tests/20270310b_concedii_pe_luni.test.sql')
const PREV = citeste('supabase/tests/20270310b_previzualizare_productie.sql')
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3,t4,t5,t6').split(',')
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
// r3: constrangerea PRODUCTIEI pe employees gasita de proba clonei (22.12.2026: department NOT NULL, fara valoare implicita - schema falsa a
// bazei pozelor ii dadea implicit 'test', de aceea proba locala nu prindea fixture-ul; celelalte coloane
// NOT NULL ale clonei - colaborare_externa_status, protejat_la_stergere, qr_pin_active - au valoare implicita, iar garda din proba SQL refuza cu
// lista completa orice coloana NOT NULL fara implicit nescrisa de fixture-uri). Fisele existente primesc o valoare, ca pe productie.
const CONSTRANGERI_EMP = `
ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS department text;
UPDATE public.employees SET department = 'MOSTENIT' WHERE department IS NULL;
ALTER TABLE public.employees ALTER COLUMN department SET NOT NULL;
ALTER TABLE public.employees ALTER COLUMN department DROP DEFAULT;`

async function baza({ faraSchelet = false } = {}) {
  const db = await bazaPoze(DATE_IDENTITATI, DATE_PROBE)
  await aplicaPoze(db)
  await db.exec('RESET ROLE')
  await db.exec(SCHELET_B)
  await db.exec(DATE)
  await db.exec(CONSTRANGERI_EMP)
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
  c(Number(await val(db, 'SELECT count(*) FROM public.employees WHERE id BETWEEN 990601 AND 990606')) === 0, 'S proba SQL: a lasat date in urma')

  // M1. manager fara HR: o zi CO deschisa (04.06.2030 marti, viitor, nepontat) -> cerere de o zi
  r = await ca(db, P.E1, pontaj(600, '2030-06-03', 'CO'))
  c(r.ok && await active(db, 600) === '06-03..06-03:1', `M1 manager: cererea de o zi (${r.ok} ${r.msg || ''} ${await active(db, 600)})`)
  // M2. managerul o face N: pontajul se salveaza, cererea ramane (nu are drept de anulare); consolidarea zilnica o anuleaza
  r = await ca(db, P.E1, `UPDATE public.pontaj_records SET norma = 'N' WHERE employee_id = 600 AND date = '2030-06-03'`)
  c(r.ok && await val(db, `SELECT norma FROM public.pontaj_records WHERE employee_id = 600 AND date = '2030-06-03'`) === 'N'
    && await active(db, 600) === '06-03..06-03:1', `M2 manager: pontaj salvat, cererea neatinsa (${r.ok} ${r.msg || ''} ${await active(db, 600)})`)
  await val(db, 'SELECT public.fn_concediu_consolidare(600, NULL)')
  c(await active(db, 600) === '-' && Number(await val(db, `SELECT count(*) FROM public.hr_concediu_auto_jurnal WHERE employee_id = 600 AND actiune = 'anulata' AND motiv = 'pontaj_alt_cod'`)) === 1,
    `M2 consolidarea zilnica anuleaza cererea, motiv pontaj_alt_cod (${await active(db, 600)})`)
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
  c(r.ok && s && s.an === 2030 && s.drept_zile === 21 && s.zile_aprobate === 0 && s.zile_in_curs === 3 && s.zile_co_pontaj === 3
    && s.zile_co_fara_cerere === 0 && s.zile_ramase === 18, `SOLD HR: randul 601 (${r.ok} ${r.msg || ''} ${JSON.stringify(s)})`)
  // SOLD r4 (P2 jak): 5 zile CO in iulie 2031 fara cerere (07-11.07, luni-vineri; generarea oprita) + o cerere scanata pe 5 zile in august
  // (04-08.08) fara CO in pontaj -> fara cerere = 5 (diferenta de multimi), nu 0 (diferenta de totaluri)
  await db.exec('RESET ROLE')
  await db.exec(`ALTER TABLE public.pontaj_records DISABLE TRIGGER USER;
    INSERT INTO public.pontaj_records (employee_id, date, norma) SELECT 600, d::date, 'CO' FROM generate_series('2031-07-07'::timestamp, '2031-07-11'::timestamp, interval '1 day') d;
    ALTER TABLE public.pontaj_records ENABLE TRIGGER USER;
    INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, scan_path, observatii)
      VALUES (600, 2031, '2031-08-04', '2031-08-08', 5, 'depusa', 'import_scanat', 'concedii/600/scan_sold.pdf', 'scan sold');`)
  r = await ca(db, P.H1, 'SELECT * FROM public.fn_hr_concediu_sold(2031) WHERE angajat_id = 600', { randuri: true })
  const s2 = r.rows?.[0]
  c(r.ok && s2 && s2.zile_co_pontaj === 5 && s2.zile_in_curs === 5 && s2.zile_co_fara_cerere === 5 && s2.zile_ramase === 16,
    `SOLD HR: fara cerere pe multimi de zile, nu pe totaluri (${r.ok} ${r.msg || ''} ${JSON.stringify(s2)})`)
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
    // r5 (L06): preflight pe corpul trigger-ului de salvare (invelit de 20270309b). (a) corpul interior schimbat FARA amprenta 20270309b
    // refacuta -> refuz pe amprenta; (b) corpul interior altul decat cel revizuit, cu amprenta din antet refacuta (consistent) -> refuz pe text
    const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
    const M1 = '  -- 20270309b corpul anterior:\n', M2 = '  -- 20270309b sfarsitul corpului anterior\n'
    const TRG_CAZURI = [
      ['corpul interior schimbat fara amprenta', false, /nu mai e cel invelit de 20270309b/],
      ['alt corp interior (amprenta refacuta)', true, /corpul interior al trg_pontaj_co_autogen difera de cel revizuit \(md5 [0-9a-f]{32}: DECLARE r record; BEGIN FOR r IN SELECT DISTINCT employee_id FROM new_rows WHERE employee_id > 0 LOOP/],
    ]
    for (const [nume, amprenta, asteptat] of TRG_CAZURI) {
      const dbt = await baza()
      await dbt.exec('RESET ROLE')
      const r = (await dbt.query(`SELECT pg_get_functiondef(p.oid) AS d, p.prosrc AS s FROM pg_proc p WHERE p.oid = to_regprocedure('public.trg_pontaj_co_autogen()')`)).rows[0]
      const a = r.s.indexOf(M1) + M1.length, b = r.s.indexOf(M2)
      const bloc = r.s.slice(a, b)
      const interior = bloc.endsWith('\n;\n') ? bloc.slice(0, -3) : bloc.slice(0, -1)
      const nouInt = interior.replace('FROM new_rows LOOP', 'FROM new_rows WHERE employee_id > 0 LOOP')
      let s2 = r.s.slice(0, a) + bloc.replace(interior, nouInt) + r.s.slice(b)
      if (amprenta) s2 = s2.replace(`-- Amprente la aplicare: corp ${md5(interior)} atribute `, `-- Amprente la aplicare: corp ${md5(nouInt)} atribute `)
      ok(s2 !== r.s && (!amprenta || s2.includes(md5(nouInt))), `preflight trigger: ${nume} - corpul de proba s-a construit`)
      await dbt.exec(r.d.replace(r.s, s2))
      const st = await STARE(dbt)
      const et = await eroare(aplica(dbt))
      ok(asteptat.test(et || ''), `preflight trigger: ${nume} -> refuz (${(et || 'TRECE').slice(0, 200)})`)
      ok(diferente(st, await STARE(dbt)).length === 0, `preflight trigger: ${nume} -> starea identica`)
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
    // r5: trigger-ul de salvare = corpul de dinainte + ordinea, o data; fara ghilimele duble; invelisul 20270309b la inceput
    const ORD_INS = " ORDER BY employee_id /* 20270310b L06: angajatii in ordine crescatoare, ca la consolidarea zilnica si la stergere */"
    const tsrc = await val(db, `SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.trg_pontaj_co_autogen()')`)
    ok(tsrc.split(ORD_INS).length === 2 && tsrc.includes('FROM new_rows' + ORD_INS + ' LOOP') && !tsrc.includes('"') && tsrc.startsWith('\n-- 20270309b inceput:'),
      'trigger-ul de salvare: ordinea comuna inserata o data, invelisul 20270309b intact, fara ghilimele duble')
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
      'public.fn_concediu_auto_modificabila(text,text,text,uuid,timestamp with time zone,uuid,timestamp with time zone,text)',
      'public.fn_concediu_motiv_anulare(integer,bigint,date,date,daterange[],daterange[])']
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
    // r5: revenirea refuza un trigger de salvare schimbat dupa aplicare (ordinea scoasa de altcineva); apoi lantul complet de reveniri
    // 20270310b -> 20270309c -> 20270309b trece (amprenta din antetul 20270309b se potriveste din nou dupa scoaterea ordinii)
    const dbr = await baza()
    const sR0 = await STARE(dbr)
    await aplica(dbr)
    await dbr.exec('RESET ROLE')
    const tr = (await dbr.query(`SELECT pg_get_functiondef(p.oid) AS d, p.prosrc AS s FROM pg_proc p WHERE p.oid = to_regprocedure('public.trg_pontaj_co_autogen()')`)).rows[0]
    const ORD_INS = " ORDER BY employee_id /* 20270310b L06: angajatii in ordine crescatoare, ca la consolidarea zilnica si la stergere */"
    const SCHIMBARI = [
      ['inserarea de doua ori (a doua intr-un comentariu)', s => s.replace('  RETURN NULL;\n', '  RETURN NULL; --' + ORD_INS + '\n'), /trg_pontaj_co_autogen nu mai e in forma lasata de migrare/],
      ['un spatiu in plus langa inserare', s => s.replace(ORD_INS, ORD_INS + ' '), /corpul interior al trg_pontaj_co_autogen nu e cel de dinainte \+ ordinea/],
      ['ordinea scoasa', s => s.replace(ORD_INS, ''), /migrarea nu e aplicata/],
    ]
    for (const [nume, f, asteptat] of SCHIMBARI) {
      await dbr.exec('RESET ROLE')
      await dbr.exec(tr.d.replace(tr.s, f(tr.s)))
      const sR1 = await STARE(dbr)
      const eR = await eroare(revino(dbr))
      ok(asteptat.test(eR || ''), `revenire refuzata: trigger-ul de salvare schimbat dupa aplicare (${nume}) (${(eR || 'TRECE').slice(0, 120)})`)
      ok(diferente(sR1, await STARE(dbr)).length === 0, `revenire refuzata (${nume}): starea identica`)
    }
    await dbr.exec('RESET ROLE')
    await dbr.exec(tr.d)
    ok((await eroare(revino(dbr))) === null, 'revenirea dupa refacerea trigger-ului')
    const d0 = diferente(sR0, await STARE(dbr))
    ok(d0.length === 0, `revenire = starea de dinainte, inclusiv trigger-ul de salvare (md5 prosrc)${d0.length ? ': ' + d0.join(' | ') : ''}`)
    const e09c = await eroare(caRunner(dbr, '20270309c_pontaj_co_autogen_b_ROLLBACK', citeste('supabase/revenire/20270309c_pontaj_co_autogen_b_ROLLBACK.sql')))
    const e09b = e09c ? 'nerulata' : await eroare(caRunner(dbr, '20270309b_pontaj_co_autogen_fara_blocare_ROLLBACK', citeste('supabase/revenire/20270309b_pontaj_co_autogen_fara_blocare_ROLLBACK.sql')))
    ok(e09c === null && e09b === null, `lantul de reveniri 20270310b -> 20270309c -> 20270309b trece (${(e09c || e09b || 'ok').slice(0, 160)})`)
  }
  if (ruleaza('t4')) {
    console.log('t4 mutanti')
    const inloc = (text, din, in_) => { if (!text.includes(din)) throw new Error('mutant: textul nu exista: ' + din.slice(0, 60)); return text.split(din).join(in_) }
    const MUT = [
      ['fara taiere pe luni', t => inloc(inloc(t, "PARTITION BY lb.e, date_trunc('month', lb.d::timestamp) ORDER BY lb.d", 'PARTITION BY lb.e ORDER BY lb.d'),
        'GROUP BY x.e, x.luna, x.g', 'GROUP BY x.e, x.g')],
      ['cererea semnata devine modificabila', t => inloc(t, "SELECT coalesce(p_sursa = 'reconciliere' AND p_status = 'depusa'", "SELECT coalesce(p_sursa = 'reconciliere' OR p_status = 'depusa'")],
      ['managerul incearca anularea', t => inloc(t, 'v_poate_anula := v_uid IS NULL OR public.fn_concediu_este_hr(v_uid) IS TRUE;', 'v_poate_anula := true;')],
      ['semnalarea fara deduplicare', t => inloc(t, "ON CONFLICT (cerere_id, motiv, zile, cerere_pereche) WHERE actiune = 'semnalata' DO NOTHING\n", '')],
      // r5: suprapunerea a doua cereri protejate (A10) si ordinea comuna a angajatilor in trigger-ul de salvare (A9, comportament)
      ['fara semnalarea suprapunerilor', t => inloc(t, "WHERE a.employee_id = v_emp AND a.status NOT IN ('respinsa', 'anulata')", "WHERE false AND a.employee_id = v_emp AND a.status NOT IN ('respinsa', 'anulata')")],
      ['suprapunerea anuleaza cererea protejata', t => inloc(t, "RETURNING id INTO v_jid;\n      IF v_jid IS NOT NULL THEN\n        INSERT INTO public.notifications (profile_id, type, modul, title, message, link_to)\n        VALUES (v_natalia, 'warning', 'HR', '⚠️ Concediu: cereri suprapuse',",
        "RETURNING id INTO v_jid;\n      UPDATE public.hr_cereri_concediu SET status = 'anulata' WHERE id = r.id_b;\n      IF v_jid IS NOT NULL THEN\n        INSERT INTO public.notifications (profile_id, type, modul, title, message, link_to)\n        VALUES (v_natalia, 'warning', 'HR', '⚠️ Concediu: cereri suprapuse',")],
      ['trigger-ul de salvare in ordine descrescatoare', t => inloc(inloc(t, "c_ins CONSTANT text := ' ORDER BY employee_id /*", "c_ins CONSTANT text := ' ORDER BY employee_id DESC /*"),
        "'FROM new_rows ORDER BY employee_id /\\* 20270310b L06:", "'FROM new_rows ORDER BY employee_id DESC /\\* 20270310b L06:")],
      // r6 (review jak r3 P1, UPSERT mixt): lock-ul GLOBAL al consolidarii (A11; cursa reala cu doua sesiuni: S7 / S7m pe clona)
      ['consolidarea fara lock-ul global', t => inloc(t, "    PERFORM pg_advisory_xact_lock(hashtextextended('concediu.consolidare', 0));\n", '')],
      ['lock-ul global DUPA lock-ul angajatului', t => inloc(t,
        "    PERFORM pg_advisory_xact_lock(hashtextextended('concediu.consolidare', 0));\n    -- L01: lock-ul angajatului inaintea citirilor (doua salvari concurente nu creeaza aceeasi cerere de doua ori)\n    PERFORM pg_advisory_xact_lock(hashtextextended('concediu.consolidare:' || v_emp::text, 0));\n",
        "    -- L01: lock-ul angajatului inaintea citirilor (doua salvari concurente nu creeaza aceeasi cerere de doua ori)\n    PERFORM pg_advisory_xact_lock(hashtextextended('concediu.consolidare:' || v_emp::text, 0));\n    PERFORM pg_advisory_xact_lock(hashtextextended('concediu.consolidare', 0));\n")],
      ['stergerea nu reface', t => inloc(t, "FROM old_rows o WHERE o.norma = 'CO'", "FROM old_rows o WHERE o.norma = 'XX'")],
      ['stergerea reface doar primul angajat din instructiune', t => inloc(t, "WHERE o.norma = 'CO' ORDER BY 1 LOOP", "WHERE o.norma = 'CO' ORDER BY 1 LIMIT 1 LOOP")],
      ['fara refacere la corectura', t => inloc(t, "AND (NOT (daterange(c.data_start, c.data_sfarsit, '[]') = ANY (v_plan))", "AND (false")],
      // r4: fiecare motiv explicit e verificat de comportament (o ramura scoasa = alt motiv in jurnal)
      ['motivul pontaj_alt_cod devine implicit', t => inloc(t, "THEN 'pontaj_alt_cod'", "THEN 'nepotrivire_plan'")],
      ['motivul co_scos devine implicit', t => inloc(t, "THEN 'co_scos'", "THEN 'nepotrivire_plan'")],
      ['motivul perioada_deschisa devine implicit', t => inloc(t, "THEN 'perioada_deschisa'", "THEN 'nepotrivire_plan'")],
      ['soldul: fara cerere pe totaluri', t => inloc(t, 'count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM zc WHERE zc.e = zpd.e AND zc.d = zpd.d))::integer AS fara',
        'greatest(0, count(*) - coalesce((SELECT zca.aprob + zca.curs FROM zca WHERE zca.e = zpd.e), 0))::integer AS fara')],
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
  if (ruleaza('t5')) {
    console.log('t5 proba SQL pe forma clonei (r3)')
    const ruleazaProba = async d => {
      const note = []
      await d.exec('RESET ROLE')
      try { await d.exec(TEST_SQL, { onNotice: n => note.push(n.message) }); return { e: null, note } } catch (x) {
        try { await d.exec('ROLLBACK') } catch { /* deja anulata */ }
        return { e: x.message, note }
      }
    }
    // (a) corpul real al diurnei nu e sonda (ca pe clona): proba pune trigger-ul-sonda in tranzactia ei, ordinea e masurata, nimic nu ramane
    let db = await baza()
    await aplica(db)
    await db.exec('RESET ROLE')
    await db.exec(`CREATE OR REPLACE FUNCTION public.fn_pontaj_warn_diurna_retroactiv() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
      SET search_path = public, pg_temp AS $fn$ BEGIN IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $fn$`)
    let r = await ruleazaProba(db)
    ok(r.e === null && r.note.some(n => /trigger-sonda AFTER ROW/.test(n)) && r.note.filter(n => /^OK {3}A[38] diurna/.test(n)).length === 2,
      `diurna reala (fara sonda): proba trece cu trigger-ul-sonda din tranzactie (${(r.e || r.note.filter(n => /sonda|diurna/.test(n)).join(' / ')).slice(0, 200)})`)
    ok(await val(db, `SELECT to_regprocedure('public.t_sonda_diurna_20270310b()') IS NULL
      AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 't_sonda_diurna_20270310b') AS x`), 'trigger-ul-sonda nu ramane dupa proba (ROLLBACK)')
    // (b) pe schelet, functia de diurna E sonda: fara trigger in plus
    db = await baza()
    await aplica(db)
    r = await ruleazaProba(db)
    ok(r.e === null && r.note.some(n => /functia de diurna a scheletului/.test(n)), `schelet: sonda = functia de diurna (${(r.e || '').slice(0, 120)})`)
    // (c) coloane NOT NULL fara implicit nescrise de fixture-uri -> refuz cu lista COMPLETA, inaintea primului INSERT
    db = await baza()
    await aplica(db)
    await db.exec('RESET ROLE')
    await db.exec(`ALTER TABLE public.employees ADD COLUMN t_extra text; UPDATE public.employees SET t_extra = 'x'; ALTER TABLE public.employees ALTER COLUMN t_extra SET NOT NULL;
      ALTER TABLE public.pontaj_records ADD COLUMN t_extra2 integer; UPDATE public.pontaj_records SET t_extra2 = 0; ALTER TABLE public.pontaj_records ALTER COLUMN t_extra2 SET NOT NULL;`)
    r = await ruleazaProba(db)
    ok(/fixture: nicio coloana NOT NULL fara implicit nescrisa de proba \(employees\.t_extra, pontaj_records\.t_extra2\)/.test(r.e || ''),
      `coloane NOT NULL fara implicit in plus -> refuz cu lista completa (${(r.e || 'TRECE').slice(0, 200)})`)
  }
  if (ruleaza('t6')) {
    console.log('t6 previzualizarea pe productie (r3): paritate textuala cu migrarea + paritate cu prima consolidare')
    const norm = s => s.replace(/\r/g, '').replace(/\s+/g, ' ').trim()
    const intre = (t, a, b) => {
      const i = t.indexOf(a), j = i < 0 ? -1 : t.indexOf(b, i + a.length)
      if (j < 0) throw new Error('marcaj lipsa: ' + a)
      return t.slice(i + a.length, j)
    }
    const corpMig = n => {
      const i = MIG.indexOf(`CREATE FUNCTION public.${n}(`)
      if (i < 0) throw new Error('functia lipseste din migrare: ' + n)
      const a = MIG.indexOf('AS $fn$', i) + 'AS $fn$'.length
      return MIG.slice(a, MIG.indexOf('$fn$;', a))
    }
    const inloc = (text, din, in_) => { if (!text.includes(din)) throw new Error('mutant: textul nu exista: ' + din.slice(0, 60)); return text.split(din).join(in_) }
    // T. paritate textuala: blocul PLAN = corpul fn_concediu_plan_auto + 3 inlocuiri; cereri.modif = corpul fn_concediu_auto_modificabila;
    //    fereastra p0 = v_min0 al consolidarii cu p_de_la NULL
    const COL = ['sursa', 'status', 'semnatura_angajat_path', 'semnat_mp_de', 'semnat_mp_la', 'semnat_hr_de', 'semnat_hr_la', 'scan_path']
    const predCorp = norm(corpMig('fn_concediu_auto_modificabila')).replace(/^SELECT /, '')
    const pred = x => '(' + COL.reduce((s, c) => s.split(`p_${c}`).join(`${x}.${c}`), predCorp) + ')'
    const APEL = /public\.fn_concediu_auto_modificabila\((\w+)\.sursa, \1\.status, \1\.semnatura_angajat_path, \1\.semnat_mp_de, \1\.semnat_mp_la, \1\.semnat_hr_de, \1\.semnat_hr_la, \1\.scan_path\)/g
    const planMig = text => norm(text).split('p_employee_id').join('f.e').split('p_de_la').join('f.dl').replace(APEL, (_, x) => pred(x))
    // r4: blocul MOTIV = corpul fn_concediu_motiv_anulare + inlocuirile parametrilor (p_deschise inaintea lui p_de) + predicatul inline
    const motivMig = text => norm(text).replace(APEL, (_, x) => pred(x)).replace(/\bp_deschise\b/g, 'pr.v_deschise').replace(/\bp_plan\b/g, 'pr.v_plan')
      .replace(/\bp_employee_id\b/g, 'c.employee_id').replace(/\bp_id\b/g, 'c.id').replace(/\bp_ds\b/g, 'c.data_start').replace(/\bp_de\b/g, 'c.data_sfarsit')
    const paritateText = prevText => {
      const ab = []
      if (norm(intre(prevText, '-- PLAN inceput', '-- PLAN sfarsit')) !== planMig(corpMig('fn_concediu_plan_auto'))) ab.push('blocul PLAN')
      if (norm(intre(prevText, '-- MOTIV inceput', '-- MOTIV sfarsit')) !== motivMig(corpMig('fn_concediu_motiv_anulare'))) ab.push('blocul MOTIV')
      if (!norm(intre(prevText, '-- PRED inceput', '-- PRED sfarsit')).includes(pred('c') + ' AS modif')) ab.push('cereri.modif')
      const vmin0 = norm(MIG.match(/v_min0 date := ([\s\S]*?);\n/)[1]).split('p_de_la').join('NULL::date')
      if (norm(intre(prevText, 'p0 AS (', ' AS min0')).replace(/^SELECT /, '') !== vmin0) ab.push('fereastra p0')
      return ab
    }
    const abT = paritateText(PREV)
    ok(abT.length === 0, `paritate textuala cu migrarea (PLAN, MOTIV, PRED, fereastra)${abT.length ? ': ' + abT.join(', ') : ''}`)
    APEL.lastIndex = 0
    const areApel = t => { APEL.lastIndex = 0; const r = APEL.test(norm(t)); APEL.lastIndex = 0; return r }
    ok(areApel(corpMig('fn_concediu_plan_auto')) && planMig(corpMig('fn_concediu_plan_auto')).indexOf('fn_concediu_auto_modificabila') < 0
      && areApel(corpMig('fn_concediu_motiv_anulare')) && motivMig(corpMig('fn_concediu_motiv_anulare')).indexOf('fn_concediu_auto_modificabila') < 0
      && !/\bp_\w+/.test(motivMig(corpMig('fn_concediu_motiv_anulare'))),
      'paritate textuala: inlocuirea apelului predicatului si a parametrilor chiar a avut loc (PLAN + MOTIV)')
    // D. doar citire: fara comentarii, instructiunile = BEGIN READ ONLY / SET LOCAL / WITH ... SELECT / ROLLBACK; nicio scriere / DDL;
    //    singura functie din public chemata = fn_zile_lucratoare (existenta pe productie)
    const cod = PREV.replace(/--[^\n]*/g, '')
    const instr = cod.split(';').map(s => s.trim()).filter(Boolean)
    ok(instr.map(s => s.split(/\s+/).slice(0, 3).join(' ')).join(' | ') === 'BEGIN TRANSACTION READ | SET LOCAL statement_timeout | WITH RECURSIVE p0 | ROLLBACK'
      && /^BEGIN TRANSACTION READ ONLY$/.test(instr[0]) && instr[3] === 'ROLLBACK' && instr.length === 4,
      `doar citire: 4 instructiuni (BEGIN READ ONLY, SET LOCAL, o interogare, ROLLBACK) (${instr.map(s => s.slice(0, 30)).join(' | ')})`)
    ok(!/\b(INSERT|UPDATE|DELETE|MERGE|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|COPY|CALL|DO|LOCK|INTO|NOTIFY|nextval|setval|set_config|pg_advisory)\b/.test(cod),
      'doar citire: nicio scriere, DDL, INTO, lock sau set_config')
    const fns = [...new Set([...cod.matchAll(/public\.(\w+)\s*\(/g)].map(m => m[1]))]
    ok(fns.join(',') === 'fn_zile_lucratoare', `functiile din public chemate: doar fn_zile_lucratoare (${fns.join(',')})`)

    // B. paritate de comportament: aceleasi date sintetice -> previzualizarea INAINTE de aplicare = jurnalul + notificarile + valoarea intoarsa
    //    de prima consolidare (fara JWT) DUPA aplicare. Scenariul acopera toate motivele (r4: dublura, pontaj_alt_cod, co_scos, retaiere_luna,
    //    consolidare, acoperita, perioada_deschisa, nepotrivire_plan), extinderea ferestrei, perioada deschisa, semnalarea cererii semnate si a
    //    celei scanate.
    const zi = v => v instanceof Date ? v.toISOString().slice(0, 10) : (v === null || v === undefined ? '' : String(v))
    const previzualizare = async (d, text) => {
      await d.exec('RESET ROLE')
      try {
        const rs = await d.exec(text)
        const rez = rs.find(x => (x.fields || []).some(f => f.name === 'sectiune'))
        return rez.rows
      } catch (e) { try { await d.exec('ROLLBACK') } catch { /* deja anulata */ } throw e }
    }
    const scenariu = async (prevText) => {
      const ab = []
      const d = await baza()
      await d.exec('RESET ROLE')
      const min0 = zi(await val(d, `SELECT date_trunc('month', least(date_trunc('year', (now() AT TIME ZONE 'Europe/Bucharest'))::date,
        (date_trunc('month', (now() AT TIME ZONE 'Europe/Bucharest')) - interval '1 month')::date)::timestamp)::date AS d`))
      await d.exec(`
        ALTER TABLE public.pontaj_records DISABLE TRIGGER USER;
        INSERT INTO public.employees (id, name, department, active) SELECT g, 'T_PREV_' || g, 'proba 20270310b', true FROM generate_series(990701, 990712) g;
        INSERT INTO public.pontaj_records (employee_id, date, norma)
          SELECT 990701, x::date, 'CO' FROM generate_series('2030-03-27'::timestamp, '2030-04-02'::timestamp, interval '1 day') x UNION ALL SELECT 990701, '2030-04-03', 'N'
          UNION ALL SELECT 990702, x::date, 'CO' FROM generate_series('2030-05-06'::timestamp, '2030-05-08'::timestamp, interval '1 day') x UNION ALL SELECT 990702, '2030-05-09', 'N'
          UNION ALL SELECT 990703, '2030-06-10', 'N'
          UNION ALL VALUES (990704, '2030-07-08'::date, 'CO'), (990704, '2030-07-09', 'N'), (990704, '2030-07-10', 'CO'), (990704, '2030-07-11', 'N')
          UNION ALL VALUES (990705, '2030-09-02'::date, 'CO'), (990705, '2030-09-03', 'CO'), (990705, '2030-09-04', 'N')
          UNION ALL SELECT 990706, x::date, 'CO' FROM generate_series(DATE '${min0}' - 3, DATE '${min0}' + 4, interval '1 day') x UNION ALL SELECT 990706, DATE '${min0}' + 5, 'N'
          UNION ALL SELECT 990707, '2030-06-04', 'CO'
          UNION ALL VALUES (990708, '2030-10-07'::date, 'CO'), (990708, '2030-10-08', 'N')
          UNION ALL SELECT 990708, x::date, 'N' FROM generate_series(DATE '${min0}' - 3, DATE '${min0}' - 1, interval '1 day') x
          -- r4: 990710 perioada deschisa (04-05.11 luni-marti CO, 06.11 nepontat); 990711 doua perioade (21.06 vineri, 24.06 luni; 25.06 N)
          UNION ALL VALUES (990710, '2030-11-04'::date, 'CO'), (990710, '2030-11-05', 'CO')
          UNION ALL VALUES (990711, '2030-06-21'::date, 'CO'), (990711, '2030-06-24', 'CO'), (990711, '2030-06-25', 'N');
        ALTER TABLE public.pontaj_records ENABLE TRIGGER USER;
        INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, observatii) VALUES
          (990701, 2030, '2030-03-27', '2030-04-02', 5, 'depusa', 'reconciliere', 'p'),
          (990702, 2030, '2030-05-06', '2030-05-06', 1, 'depusa', 'reconciliere', 'p'), (990702, 2030, '2030-05-07', '2030-05-07', 1, 'depusa', 'reconciliere', 'p'),
          (990702, 2030, '2030-05-08', '2030-05-08', 1, 'depusa', 'reconciliere', 'p'),
          (990703, 2030, '2030-06-10', '2030-06-10', 1, 'depusa', 'reconciliere', 'p'),
          -- r4: 990709 = cerere automata pe o zi fara niciun rand de pontaj (CO scos); 990710 / 990711 = cereri pe 2 zile / peste doua perioade
          (990709, 2030, '2030-06-17', '2030-06-17', 1, 'depusa', 'reconciliere', 'p'),
          (990710, 2030, '2030-11-04', '2030-11-05', 2, 'depusa', 'reconciliere', 'p'),
          (990711, 2030, '2030-06-21', '2030-06-24', 2, 'depusa', 'reconciliere', 'p');
        INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, semnat_mp_de, semnat_mp_la, observatii)
          VALUES (990704, 2030, '2030-07-08', '2030-07-10', 3, 'aprobata_mp', 'reconciliere', '38d7120e-76be-40f5-9159-47f89b907bcc', '2030-07-01 10:00+03'::timestamptz, 'semnata'),
                 -- semnata, peste inceputul ferestrei, cu N in zilele DINAINTEA ferestrei: consolidarea nu le semnaleaza (fereastra incepe la min0)
                 (990708, extract(year FROM DATE '${min0}' - 3)::integer, DATE '${min0}' - 3, DATE '${min0}' + 1, 2, 'aprobata_mp', 'reconciliere',
                  '38d7120e-76be-40f5-9159-47f89b907bcc', (DATE '${min0}' - 10)::timestamptz, 'semnata peste fereastra');
        INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, observatii) VALUES
          (990704, 2030, '2030-07-10', '2030-07-10', 1, 'depusa', 'reconciliere', 'p'),
          (990705, 2030, '2030-09-02', '2030-09-03', 2, 'depusa', 'reconciliere', 'p'), (990705, 2030, '2030-09-02', '2030-09-03', 2, 'depusa', 'reconciliere', 'p');
        INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, observatii)
          SELECT 990706, extract(year FROM DATE '${min0}' - 3)::integer, DATE '${min0}' - 3, DATE '${min0}' + 4,
                 public.fn_zile_lucratoare(DATE '${min0}' - 3, DATE '${min0}' + 4), 'depusa', 'reconciliere', 'p';
        INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, scan_path, observatii)
          VALUES (990708, 2030, '2030-10-07', '2030-10-09', 3, 'depusa', 'import_scanat', 'concedii/990708/scan_t.pdf', 'scan');
        -- r5: 990712 = doua cereri protejate suprapuse (automata semnata de MP 02-03.12 + depusa de om 03-04.12), fara pontaj -> o semnalare
        INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, semnat_mp_de, semnat_mp_la, observatii)
          VALUES (990712, 2030, '2030-12-02', '2030-12-03', 2, 'aprobata_mp', 'reconciliere', '38d7120e-76be-40f5-9159-47f89b907bcc', '2030-11-20 10:00+02'::timestamptz, 'semnata');
        INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, observatii)
          VALUES (990712, 2030, '2030-12-03', '2030-12-04', 2, 'depusa', 'erp', 'depusa de om');`)
      const p0 = await previzualizare(d, prevText)
      const ea = await eroare(aplica(d))
      if (ea) { ab.push('aplicarea: ' + ea.slice(0, 120)); return { ab, p0 } }
      const p1 = await previzualizare(d, prevText)
      if (JSON.stringify(p1) !== JSON.stringify(p0)) ab.push('previzualizarea difera dupa aplicare (inainte de consolidare)')
      await d.exec('RESET ROLE')
      await d.query(`SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)`)
      const n0 = Number(await val(d, 'SELECT count(*) FROM public.notifications'))
      const ret = Number(await val(d, 'SELECT public.fn_concediu_consolidare(NULL, NULL) AS n'))
      const n1 = Number(await val(d, 'SELECT count(*) FROM public.notifications'))
      const jur = (await d.query(`SELECT j.actiune, j.employee_id::text AS e, CASE WHEN j.actiune = 'creata' THEN '' ELSE j.cerere_id::text END AS c,
          j.data_start::text AS ds, j.data_sfarsit::text AS de, j.motiv, coalesce(array_to_string(j.zile, ' '), '') AS z,
          CASE WHEN j.actiune = 'creata' THEN c.nr_zile_lucratoare::text ELSE '' END AS nz
        FROM public.hr_concediu_auto_jurnal j LEFT JOIN public.hr_cereri_concediu c ON c.id = j.cerere_id`)).rows
        .map(x => [x.actiune, x.e, x.c, x.ds, x.de, x.motiv, x.z, x.nz].join('|')).sort()
      const det = p0.filter(x => x.sectiune === '1 detaliu').map(x => [x.actiune, zi(x.angajat_id), x.actiune === 'creata' ? '' : zi(x.cerere_id),
        zi(x.data_start), zi(x.data_sfarsit), x.motiv, (x.zile || []).map(zi).join(' '), x.actiune === 'creata' ? zi(x.zile_lucratoare) : ''].join('|')).sort()
      if (JSON.stringify(det) !== JSON.stringify(jur)) {
        ab.push(`detaliul != jurnalul (in plus: ${det.filter(k => !jur.includes(k)).slice(0, 3).join(' ; ')} / lipsa: ${jur.filter(k => !det.includes(k)).slice(0, 3).join(' ; ')})`)
      }
      const tot = (a, m) => Number(p0.find(x => x.sectiune === '4 total' && x.actiune === a && x.motiv === m)?.numar)
      if (n1 - n0 !== tot('notificari HR', 'semnalari + rezumat')) ab.push(`notificari: ${n1 - n0} != ${tot('notificari HR', 'semnalari + rezumat')}`)
      if (ret !== tot('valoarea intoarsa', 'cereri create')) ab.push(`valoarea intoarsa: ${ret} != ${tot('valoarea intoarsa', 'cereri create')}`)
      const p2 = await previzualizare(d, prevText)
      if (p2.some(x => x.sectiune === '1 detaliu' && x.actiune !== 'semnalata')) ab.push('dupa consolidare previzualizarea mai are creari / anulari (idempotenta)')
      return { ab, p0, min0, nDet: det.length }
    }
    const s = await scenariu(PREV)
    ok(s.ab.length === 0, `paritate de comportament: previzualizarea = prima consolidare (${s.nDet} actiuni)${s.ab.length ? ': ' + s.ab.join(' | ') : ''}`)
    // asteptarile scrise de mana din cerere (zilele numarate pe calendar: 2030-03-27 miercuri, 2030-06-04 marti), nu din cod
    const scurt = x => [x.actiune, zi(x.angajat_id), x.motiv, zi(x.data_start), zi(x.data_sfarsit),
      ...(x.actiune === 'creata' ? [zi(x.zile_lucratoare)] : x.actiune === 'semnalata' ? [(x.zile || []).map(zi).join(' ')] : [])].join('|')
    const ASTEPT = [
      'anulata|990701|retaiere_luna|2030-03-27|2030-04-02', 'creata|990701|perioada|2030-03-27|2030-03-31|3', 'creata|990701|perioada|2030-04-01|2030-04-02|2',
      'anulata|990702|consolidare|2030-05-06|2030-05-06', 'anulata|990702|consolidare|2030-05-07|2030-05-07', 'anulata|990702|consolidare|2030-05-08|2030-05-08',
      'creata|990702|perioada|2030-05-06|2030-05-08|3',
      'anulata|990703|pontaj_alt_cod|2030-06-10|2030-06-10',
      // r4: motivele explicite (10.06 pontata N; 17.06 fara pontaj; 04-05.11 perioada deschisa; 21-24.06 doua perioade inchise separat)
      'anulata|990709|co_scos|2030-06-17|2030-06-17',
      'anulata|990710|perioada_deschisa|2030-11-04|2030-11-05', 'creata|990710|zi|2030-11-04|2030-11-04|1', 'creata|990710|zi|2030-11-05|2030-11-05|1',
      'anulata|990711|nepotrivire_plan|2030-06-21|2030-06-24', 'creata|990711|zi|2030-06-21|2030-06-21|1', 'creata|990711|zi|2030-06-24|2030-06-24|1',
      'anulata|990704|acoperita|2030-07-10|2030-07-10', 'semnalata|990704|pontaj_fara_co|2030-07-08|2030-07-10|2030-07-09',
      'anulata|990705|dublura|2030-09-02|2030-09-03',
      'creata|990707|zi|2030-06-04|2030-06-04|1',
      'semnalata|990708|pontaj_fara_co|2030-10-07|2030-10-09|2030-10-08',
      // r5: suprapunerea a doua cereri protejate: randul pe cererea cu id-ul mai mare (03-04.12), zilele comune = 03.12
      'semnalata|990712|suprapunere|2030-12-03|2030-12-04|2030-12-03',
    ].sort()
    const reale = s.p0.filter(x => x.sectiune === '1 detaliu' && Number(x.angajat_id) >= 990701 && Number(x.angajat_id) <= 990712 && Number(x.angajat_id) !== 990706).map(scurt).sort()
    ok(JSON.stringify(reale) === JSON.stringify(ASTEPT), `asteptarile scrise de mana (${reale.length}/${ASTEPT.length})${JSON.stringify(reale) === JSON.stringify(ASTEPT) ? '' : ': ' + reale.join(' ; ')}`)
    // fereastra extinsa (990706): cererea care incepe cu 3 zile inaintea ferestrei e re-taiata, iar bucata din luna dinainte se creeaza
    const minus3 = new Date(Date.parse(s.min0 + 'T00:00:00Z') - 3 * 86400000).toISOString().slice(0, 10)
    const e6 = s.p0.filter(x => x.sectiune === '1 detaliu' && Number(x.angajat_id) === 990706).map(x => `${x.actiune}|${x.motiv}|${zi(x.data_start)}`).sort()
    ok(JSON.stringify(e6) === JSON.stringify([`anulata|retaiere_luna|${minus3}`, `creata|perioada|${minus3}`, `creata|perioada|${s.min0}`].sort()),
      `fereastra extinsa: re-taiere + bucata din luna dinainte (${e6.join(' ; ')})`)
    // M. mutanti pe previzualizare: fiecare TREBUIE prins (de paritatea cu consolidarea si / sau de paritatea textuala)
    const MUTP = [
      ['fara extinderea ferestrei', t => inloc(t, 'WHERE n.dl < fr.dl', 'WHERE false')],
      ['fara motivul consolidare', t => inloc(t, "THEN 'consolidare'", "THEN 'nepotrivire_plan'")],
      ['motivul co_scos inainte de pontaj_alt_cod (ordinea verificarilor)', t => inloc(t, "AND EXISTS (SELECT 1 FROM public.pontaj_records p WHERE p.employee_id = c.employee_id AND p.date = z.d::date)) THEN 'pontaj_alt_cod'",
        "AND true) THEN 'pontaj_alt_cod'")],
      ['planul fara taiere pe luni', t => inloc(inloc(t, "PARTITION BY lb.e, date_trunc('month', lb.d::timestamp) ORDER BY lb.d", 'PARTITION BY lb.e ORDER BY lb.d'),
        'GROUP BY x.e, x.luna, x.g', 'GROUP BY x.e, x.g')],
      ['semnalarea incepe inaintea ferestrei', t => inloc(t, 'generate_series(greatest(c.data_start, f.dl)::timestamp', 'generate_series(c.data_start::timestamp')],
      ['previzualizarea fara suprapuneri (r5)', t => inloc(t, "WHERE a.status NOT IN ('respinsa', 'anulata') AND NOT a.modif", "WHERE false AND a.status NOT IN ('respinsa', 'anulata') AND NOT a.modif")],
    ]
    for (const [nume, f] of MUTP) {
      let text
      try { text = f(PREV.replace(/\r\n/g, '\n')) } catch (e) { ok(false, `mutantul „${nume}”: ${e.message}`); continue }
      let abM
      try { abM = (await scenariu(text)).ab } catch (e) { ok(false, `mutantul „${nume}”: previzualizarea a picat (${e.message.slice(0, 100)}) - mutant invalid`); continue }
      const abTM = paritateText(text)
      ok(abM.length > 0 || abTM.length > 0, `mutantul „${nume}” e prins (${[...abTM.map(x => 'text: ' + x), ...abM].slice(0, 2).join(' | ').slice(0, 200)})`)
    }
  }
  console.log(`\n${nrOk} OK, ${esec} esecuri`)
  process.exit(esec ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(2) })
