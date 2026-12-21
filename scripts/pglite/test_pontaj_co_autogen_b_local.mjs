// Proba LOCALA a migrarii 20270309c (pontaj: cererea de CO generata automat si din pontajul managerului fara HR, varianta B limitata)
// pe PGlite 0.4.x (PostgreSQL 17.5) - NU atinge nicio baza reala.
// Baza: scripts/pglite/poze_upload_baza.mjs + 20270307c prin runner (postgres NOSUPERUSER, roluri Supabase, securizarea REALA 20270304a,
// F1a, F1c, calea ERP 20270307a, Probe 20270307b, poze 20270307c -> fn_hr_cereri_stare REAL si poarta portalului la zi) + scheletul
// supabase/tests/20270309c_pontaj_co_autogen_b_schelet.sql (politicile pontajului, trigger-ul de pontaj si consolidarea in forma productiei,
// dump 13.11) + 20270309b prin runner (varianta A). Proba pe clona de productie o face coordonatoarea.
// Asteptarile sunt scrise din brief (rocky_pontaj_co_autogen_b_2112: manager cu drept -> cerere 'depusa', nimic altceva; fara drept ->
// pontaj salvat, fara cerere; INSERT direct din client -> refuzat; UPDATE de manager -> refuzat; HR / owner -> ca azi), nu din codul migrarii.
// Sectiuni (--sectiune t0,t1,...; implicit toate):
//   t0  validatorul runnerului, ASCII, corpul = 20270307a + exact o ramura, refuzurile preflight (starea identica), a doua aplicare refuzata
//   t1  comportamentul INAINTE (doar A) si DUPA (B): manager cu drept / fara drept / pe propria fisa / prin RPC, ocolirile din client
//       (INSERT direct, RPC, alt trigger, consolidarea chemata altfel), UPDATE-ul managerului, cumularea, HR / owner / cron
//   t2  portile: 0e neschimbata, poarta co dupa = poarta pozelor dinainte, atributele fn_hr_cereri_stare
//   t3  revenirea: refuzuri, aplicare -> revenire = starea EXACTA de dinainte, reaplicare
//   t4  MUTANTI (fiecare TREBUIE prins)
// Rulare (din radacina): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_pontaj_co_autogen_b_local.mjs
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { ROOT, citeste, caRunner, bazaPoze, aplicaMig as aplicaPoze } from './poze_upload_baza.mjs'
import { P, DATE_IDENTITATI, DATE_PROBE } from './probe_teren_opt_in_date.mjs'

const NUME = '20270309c_pontaj_co_autogen_b', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const MIG = citeste(F_MIG), REV = citeste(F_REV)
const MIG_A = citeste('supabase/migrations/20270309b_pontaj_co_autogen_fara_blocare.sql')
const SCHELET = citeste('supabase/tests/20270309c_pontaj_co_autogen_b_schelet.sql')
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

// ---- identitati (sintetice, din datele probei Probe): E1 = manager cu drept de pontaj (fara HR), V1 = manager fara drept, H1 = HR editor
// cu drept de pontaj, O1 = owner. Fise de muncitori: 600, 601 (fara cont).
const DATE = `
INSERT INTO public.employees (id, name, active) VALUES (600, 'MUNCITOR UNU', true), (601, 'MUNCITOR DOI', true);
UPDATE public.profiles SET can_access_pontaj_brut = true WHERE id IN ('${P.E1}', '${P.H1}');
-- un "RPC" de proba care scrie pontajul ca proprietar (ca orice functie DEFINER care ar salva pontajul in numele utilizatorului)
CREATE SCHEMA IF NOT EXISTS teste_fix;
GRANT USAGE ON SCHEMA teste_fix TO authenticated, service_role;
CREATE FUNCTION teste_fix.scrie_pontaj(p_emp integer, p_zi date, p_norma text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (p_emp, p_zi, p_norma);
END $f$;
-- un "RPC" care insereaza direct o cerere 'reconciliere' (adancime 1)
CREATE FUNCTION teste_fix.rpc_cerere(p_emp integer, p_zi date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, observatii)
  VALUES (p_emp, extract(year FROM p_zi)::integer, p_zi, p_zi, 1, 'depusa', 'reconciliere', 'din rpc');
END $f$;
-- alt trigger (adancime 2) care cheama consolidarea direct, respectiv insereaza direct o cerere 'reconciliere'
CREATE TABLE teste_fix.declansator (id serial PRIMARY KEY, emp integer, zi date, mod text);
GRANT INSERT ON teste_fix.declansator TO authenticated;
GRANT USAGE ON SEQUENCE teste_fix.declansator_id_seq TO authenticated;
CREATE FUNCTION teste_fix.trg_altul() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF NEW.mod = 'consolidare' THEN
    PERFORM public.fn_concediu_consolidare(NEW.emp, NULL);
  ELSIF NEW.mod = 'pontaj' THEN
    INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (NEW.emp, NEW.zi, 'CO');
  ELSE
    INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, observatii)
    VALUES (NEW.emp, extract(year FROM NEW.zi)::integer, NEW.zi, NEW.zi, 1, 'depusa', 'reconciliere', 'din alt trigger');
  END IF;
  RETURN NEW;
END $f$;
CREATE TRIGGER trg_altul AFTER INSERT ON teste_fix.declansator FOR EACH ROW EXECUTE FUNCTION teste_fix.trg_altul();
-- un "RPC" LANGUAGE sql care scrie pontajul (cadru SQL, nu PL)
CREATE FUNCTION teste_fix.scrie_pontaj_sql(p_emp integer, p_zi date) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (p_emp, p_zi, 'CO');
$f$;
REVOKE ALL ON FUNCTION teste_fix.scrie_pontaj(integer, date, text), teste_fix.rpc_cerere(integer, date), teste_fix.trg_altul(), teste_fix.scrie_pontaj_sql(integer, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION teste_fix.scrie_pontaj(integer, date, text), teste_fix.rpc_cerere(integer, date), teste_fix.scrie_pontaj_sql(integer, date) TO authenticated, service_role;`
// cai INDIRECTE de scriere in pontaj (puse DUPA aplicare, review r1 P1): o actiune FK ON DELETE SET NULL si o vedere actualizabila
const CAI_FK = `CREATE TABLE teste_fix.parinte (id integer PRIMARY KEY); INSERT INTO teste_fix.parinte VALUES (1);
  GRANT SELECT, DELETE ON teste_fix.parinte TO authenticated;
  ALTER TABLE public.pontaj_records ADD COLUMN parinte_id integer REFERENCES teste_fix.parinte (id) ON DELETE SET NULL;`
const CAI_VEDERE = `CREATE VIEW public.zz_pontaj_vedere AS SELECT id, employee_id, date, norma FROM public.pontaj_records;
  GRANT SELECT, INSERT, UPDATE ON public.zz_pontaj_vedere TO authenticated;`
// review r2 P1: o regula pe ALT tabel a carei actiune scrie pontajul
const CAI_REGULA = `CREATE TABLE teste_fix.sursa_regula (emp integer, zi date); GRANT INSERT ON teste_fix.sursa_regula TO authenticated;
  CREATE RULE zz_ruta AS ON INSERT TO teste_fix.sursa_regula DO ALSO
    INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (NEW.emp, NEW.zi, 'CO');`

async function baza(varianta = '', { faraA = false } = {}) {
  const db = await bazaPoze(DATE_IDENTITATI, DATE_PROBE)
  await aplicaPoze(db)
  await db.exec('RESET ROLE')
  await db.exec(SCHELET)
  await db.exec(DATE)
  if (varianta) await db.exec(varianta)
  if (!faraA) await caRunner(db, '20270309b_pontaj_co_autogen_fara_blocare', MIG_A)
  return db
}
async function runner(db, nume, text, { marcaj = true, prep = '' } = {}) {
  const jurnal = []
  try {
    await db.exec('RESET ROLE')
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; ${marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : ''}`)
    if (prep) await db.exec(prep)
    await db.exec(text, { onNotice: n => jurnal.push(n.message) })
    await db.exec('COMMIT')
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja anulata */ } e.jurnal = jurnal; throw e }
  return jurnal
}
const aplica = (db, text = MIG, o) => runner(db, NUME, text, o)
const revino = (db, text = REV, o) => runner(db, NUME_REV, text, o)
const eroare = async p => { try { await p; return null } catch (e) { return e.message } }
const val = async (db, sql, p) => { await db.exec('RESET ROLE'); const r = (await db.query(sql, p)).rows[0]; return r ? Object.values(r)[0] : undefined }

// o cerere ca un client PostgREST: rolul real + JWT (sub); uid NULL = fara JWT
async function ca(db, uid, sql, rol = 'authenticated') {
  const note = []
  await db.exec('RESET ROLE')
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol};`)
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid || ''])
  await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [uid ? JSON.stringify({ sub: uid, role: rol }) : ''])
  try { await db.exec(sql, { onNotice: n => note.push(n.message) }); await db.exec('COMMIT'); return { ok: true, note } }
  catch (e) { await db.exec('ROLLBACK'); return { ok: false, cod: e.code, msg: e.message, note } }
}
// drepturi deschise TEMPORAR pe cereri (cazul cel mai rau: un GRANT / o politica permisiva scapata) - dovedeste ca trigger-ul refuza singur
const DESCHIDE = `GRANT INSERT, UPDATE, DELETE ON public.hr_cereri_concediu TO authenticated; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;
  CREATE POLICY zz_deschis ON public.hr_cereri_concediu FOR ALL TO authenticated USING (true) WITH CHECK (true);`
const INCHIDE = `DROP POLICY zz_deschis ON public.hr_cereri_concediu; REVOKE INSERT, UPDATE, DELETE ON public.hr_cereri_concediu FROM authenticated;
  REVOKE USAGE ON ALL SEQUENCES IN SCHEMA public FROM authenticated; GRANT USAGE ON SEQUENCE public.pontaj_records_id_seq TO authenticated;
  GRANT USAGE ON SEQUENCE teste_fix.declansator_id_seq TO authenticated;`
async function deschis(db, fn) { await db.exec('RESET ROLE'); await db.exec(DESCHIDE); try { return await fn() } finally { await db.exec('RESET ROLE'); await db.exec(INCHIDE) } }

const pontaj = (emp, zi, norma) => `INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (${emp}, '${zi}', '${norma}')`
const rand = (db, emp, zi) => val(db, `SELECT coalesce((SELECT p.norma FROM public.pontaj_records p WHERE p.employee_id = $1 AND p.date = $2), '-') AS r`, [emp, zi])
const cereri = async (db, emp) => (await (async () => { await db.exec('RESET ROLE'); return (await db.query(`SELECT to_char(c.data_start, 'MM-DD') || '..' || to_char(c.data_sfarsit, 'MM-DD') || ':' || c.status AS k
  FROM public.hr_cereri_concediu c WHERE c.employee_id = $1 ORDER BY c.data_start, c.id`, [emp])).rows.map(x => x.k) })())
const toateCererile = db => val(db, `SELECT md5(coalesce(string_agg(to_jsonb(c)::text, ',' ORDER BY c.id), '')) FROM public.hr_cereri_concediu c`)
const refuzNotat = r => r.note.some(x => /20270309b: cererea de concediu din pontaj nu s-a generat \(CONCEDIU_CREARE_REFUZATA\)/.test(x))

const STARE = async db => val(db, `SELECT jsonb_build_object(
  'fn', (SELECT string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef, coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner),
         coalesce(p.proconfig::text, '-'), p.provolatile, p.procost, coalesce(obj_description(p.oid, 'pg_proc'), '-')), ',' ORDER BY p.oid::regprocedure::text)
         FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'oid', to_regprocedure('public.fn_hr_cereri_stare()')::oid,
  'trg', (SELECT string_agg(x.k, ',' ORDER BY x.k) FROM (SELECT concat_ws(':', t.tgrelid::regclass::text || '.' || t.tgname, t.tgtype, t.tgenabled, t.tgfoid::regprocedure::text,
          pg_get_triggerdef(t.oid)) AS k FROM pg_trigger t WHERE NOT t.tgisinternal) x),
  'tab', (SELECT string_agg(c.relname || ':' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  'pol', (SELECT string_agg(p.polrelid::regclass::text || '.' || p.polname || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY 1)
          FROM pg_policy p),
  'pontaj', (SELECT md5(coalesce(string_agg(to_jsonb(p)::text, ',' ORDER BY p.id), '')) FROM public.pontaj_records p),
  'cereri', (SELECT md5(coalesce(string_agg(to_jsonb(c)::text, ',' ORDER BY c.id), '')) FROM public.hr_cereri_concediu c)) AS s`)
const diferente = (a, b) => Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => `${k}: ${String(a[k]).slice(0, 160)} != ${String(b[k]).slice(0, 160)}`)
const C0E = citeste('scripts/control_0e.sql')
const g0e = async db => { await db.exec('RESET ROLE'); return (await db.query(C0E)).rows.map(x => `${x.functie} | ${x.motive}`) }
const poarta = async (db, f) => val(db, `SELECT coalesce(array_to_string(public.${f}(), ' ; '), 'NULL') AS g`)
const corpStare = db => val(db, `SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.fn_hr_cereri_stare()')`)

// zile fixe intr-un an viitor (consolidarea porneste de la 1 ianuarie al anului curent; zilele viitoare raman deschise pana la o zi non-CO)
const Z = { L: '2030-03-04', Ma: '2030-03-05', Mi: '2030-03-06', J: '2030-03-07', V: '2030-03-08', L2: '2030-03-11', Ma2: '2030-03-12', Mi2: '2030-03-13', J2: '2030-03-14' }

// ---- comportamentul DUPA migrare; intoarce lista de abateri (goala = tot ce cere brief-ul) ----
async function verificaDupa(db, { extra = false } = {}) {
  const ab = []
  const c = (cond, msg) => { if (!cond) ab.push(msg) }
  let r
  // B1. manager CU drept de pontaj, fara HR, salveaza CO: pontaj salvat, cerere 'depusa' de o zi, nimic altceva
  const h0 = await toateCererile(db), n0 = Number(await val(db, 'SELECT count(*) FROM public.notifications'))
  r = await ca(db, P.E1, pontaj(600, Z.L, 'CO'))
  c(r.ok && await rand(db, 600, Z.L) === 'CO', `B1 manager cu drept: pontajul nu s-a salvat (${r.cod} ${r.msg})`)
  c(JSON.stringify(await cereri(db, 600)) === JSON.stringify(['03-04..03-04:depusa']), `B1 manager cu drept: cererea nu e cea asteptata (${await cereri(db, 600)})`)
  c(!r.note.some(x => /nu s-a generat/.test(x)), `B1 manager cu drept: NOTICE de refuz (${r.note.join(' | ')})`)
  const rc = await val(db, `SELECT jsonb_build_object('sursa', c.sursa, 'aprobator', c.aprobator_id, 'semn', concat(c.semnat_mp_de, c.semnat_mp_la, c.semnat_hr_de, c.semnat_hr_la),
    'motiv', concat(c.motiv_respingere, c.motiv_pas_mp, c.motiv_rutare), 'portal', concat(c.portal_cheie, c.portal_hash), 'v', c.versiune)
    FROM public.hr_cereri_concediu c WHERE c.employee_id = 600`)
  c(rc && rc.sursa === 'reconciliere' && rc.aprobator === P.H1 && rc.semn === '' && rc.motiv === '' && rc.portal === '' && rc.v === 1,
    `B1: campurile cererii nu sunt cele ale consolidarii (${JSON.stringify(rc)})`)
  c(Number(await val(db, 'SELECT count(*) FROM public.notifications')) === n0, 'B1: notificari noi (cererea de o zi nu notifica)')
  c(h0 !== await toateCererile(db) && Number(await val(db, 'SELECT count(*) FROM public.hr_cereri_concediu WHERE employee_id <> 600')) === 0, 'B1: alte cereri atinse')
  // B2. mai multe randuri, doua fise, intr-o salvare: o cerere pe fiecare zi CO
  r = await ca(db, P.E1, `INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (601, '${Z.L}', 'CO'), (601, '${Z.Mi}', 'CO'), (600, '${Z.V}', 'N')`)
  c(r.ok && JSON.stringify(await cereri(db, 601)) === JSON.stringify(['03-04..03-04:depusa', '03-06..03-06:depusa']), `B2 multi-rand (${r.ok} ${r.msg || ''} ${await cereri(db, 601)})`)
  // B3. manager cu drept pe PROPRIA fisa: pontaj salvat, fara cerere
  r = await ca(db, P.E1, pontaj(501, Z.L, 'CO'))
  c(r.ok && await rand(db, 501, Z.L) === 'CO' && (await cereri(db, 501)).length === 0 && refuzNotat(r), `B3 propria fisa: pontaj salvat fara cerere (${r.ok} ${r.msg || ''} ${await cereri(db, 501)})`)
  // B4. manager FARA drept: direct = refuzul RLS de azi (neschimbat); printr-un RPC care scrie pontajul = pontaj salvat (A), cerere nu
  if (!extra) {
    r = await ca(db, P.V1, pontaj(600, Z.L2, 'CO'))
    c(!r.ok && r.cod === '42501' && /row-level security/.test(r.msg) && await rand(db, 600, Z.L2) === '-', `B4 fara drept direct: refuzul RLS de azi (${r.ok} ${r.msg})`)
  }
  r = await ca(db, P.V1, `SELECT teste_fix.scrie_pontaj(600, '${Z.L2}', 'CO')`)
  c(r.ok && await rand(db, 600, Z.L2) === 'CO' && !(await cereri(db, 600)).some(x => x.startsWith('03-11')) && refuzNotat(r), `B4 fara drept prin RPC: pontaj salvat fara cerere (${r.ok} ${r.msg || ''})`)
  // B4b. manager CU drept, dar pontajul scris printr-un RPC (trigger-ul nu e pornit direct de instructiunea clientului): fara cerere (mai strict)
  r = await ca(db, P.E1, `SELECT teste_fix.scrie_pontaj(601, '${Z.L2}', 'CO')`)
  c(r.ok && await rand(db, 601, Z.L2) === 'CO' && !(await cereri(db, 601)).some(x => x.startsWith('03-11')) && refuzNotat(r), `B4b cu drept prin RPC: pontaj salvat fara cerere (${r.ok} ${r.msg || ''})`)
  // B5. INSERT DIRECT din client cu sursa 'reconciliere': refuzat cu drepturile de azi SI cu drepturi deschise (trigger-ul refuza singur)
  const ins = `INSERT INTO public.hr_cereri_concediu (employee_id, an, data_start, data_sfarsit, nr_zile_lucratoare, status, sursa, observatii)
    VALUES (600, 2030, '${Z.Ma2}', '${Z.Ma2}', 1, 'depusa', 'reconciliere', 'direct')`
  r = await ca(db, P.E1, ins)
  c(!r.ok && r.cod === '42501', `B5 INSERT direct (drepturile de azi): refuzat (${r.ok} ${r.cod})`)
  r = await deschis(db, () => ca(db, P.E1, ins))
  c(!r.ok && r.cod === '42501' && /CONCEDIU_CREARE_REFUZATA/.test(r.msg), `B5 INSERT direct (drepturi deschise): trigger-ul refuza (${r.ok} ${r.msg})`)
  // ... si cu un marcaj / claim pus de client (nu conteaza: nu exista marcaj, se citeste stiva serverului)
  r = await deschis(db, () => ca(db, P.E1, `SELECT set_config('gazpet.pontaj_co_lant', 'trg_pontaj_co_autogen', true), set_config('request.jwt.claims', '{"role":"service_role"}', true); ${ins}`))
  c(!r.ok && /CONCEDIU_CREARE_REFUZATA/.test(r.msg || ''), `B5 INSERT direct cu GUC-uri puse de client: refuzat (${r.ok} ${r.msg})`)
  // B6. RPC care insereaza direct (adancime 1): refuzat
  r = await ca(db, P.E1, `SELECT teste_fix.rpc_cerere(600, '${Z.Ma2}')`)
  c(!r.ok && /CONCEDIU_CREARE_REFUZATA/.test(r.msg || ''), `B6 RPC care insereaza: refuzat (${r.ok} ${r.msg})`)
  // B7. ALT trigger (adancime 2): consolidarea chemata de el / INSERT direct din el: refuzat (ziua 600 / L2 e CO fara cerere, din B4)
  r = await ca(db, P.E1, `INSERT INTO teste_fix.declansator (emp, zi, mod) VALUES (600, '${Z.L2}', 'consolidare')`)
  c(!r.ok && /CONCEDIU_CREARE_REFUZATA/.test(r.msg || ''), `B7 alt trigger cheama consolidarea: refuzat (${r.ok} ${r.msg})`)
  r = await ca(db, P.E1, `INSERT INTO teste_fix.declansator (emp, zi, mod) VALUES (600, '${Z.Ma2}', 'direct')`)
  c(!r.ok && /CONCEDIU_CREARE_REFUZATA/.test(r.msg || ''), `B7b alt trigger insereaza direct: refuzat (${r.ok} ${r.msg})`)
  // B8. UPDATE / DELETE pe cerere de catre manager (drepturi deschise): refuzat; rol service_role cu JWT de manager: fara cerere
  const id600 = await val(db, `SELECT id FROM public.hr_cereri_concediu WHERE employee_id = 600 AND data_start = '${Z.L}'`)
  r = await deschis(db, () => ca(db, P.E1, `UPDATE public.hr_cereri_concediu SET observatii = 'schimbat' WHERE id = ${id600}`))
  c(!r.ok && /CONCEDIU_TRANZITIE_REFUZATA/.test(r.msg || ''), `B8 UPDATE de manager: refuzat (${r.ok} ${r.msg})`)
  r = await deschis(db, () => ca(db, P.E1, `UPDATE public.hr_cereri_concediu SET status = 'anulata' WHERE id = ${id600}`))
  c(!r.ok && /CONCEDIU_TRANZITIE_REFUZATA/.test(r.msg || ''), `B8 anulare de manager: refuzata (${r.ok} ${r.msg})`)
  r = await ca(db, P.E1, `DELETE FROM public.hr_cereri_concediu WHERE id = ${id600}`)
  c(!r.ok && r.cod === '42501' && Number(await val(db, `SELECT count(*) FROM public.hr_cereri_concediu WHERE id = ${id600}`)) === 1, `B8 DELETE de manager: refuzat ca azi (${r.ok} ${r.cod})`)
  r = await ca(db, P.E1, pontaj(601, Z.Ma2, 'CO'), 'service_role')
  c(r.ok && !(await cereri(db, 601)).some(x => x.startsWith('03-12')) && refuzNotat(r), `B8b rol service_role cu sub de manager: fara cerere (${r.ok} ${r.msg || ''})`)
  // B9. cumularea: ziua urmatoare CO apoi o zi non-CO inchide perioada -> consolidarea vrea sa ANULEZE cererile zilnice -> refuzat (doar HR)
  //     -> tot pasul se anuleaza (A): pontaj salvat, cererile raman cum erau; HR face apoi cumularea ca azi
  //     (consolidarea pornita de salvare recupereaza si celelalte zile CO fara cerere ale ACELEIASI fise: 600 / L2, ramasa din B4)
  r = await ca(db, P.E1, pontaj(600, Z.Ma, 'CO'))
  c(r.ok && JSON.stringify(await cereri(db, 600)) === JSON.stringify(['03-04..03-04:depusa', '03-05..03-05:depusa', '03-11..03-11:depusa']),
    `B9 a doua zi CO: cerere zilnica + ziua ramasa a aceleiasi fise (${r.ok} ${await cereri(db, 600)})`)
  const h9 = await toateCererile(db)
  r = await ca(db, P.E1, pontaj(600, Z.Mi, 'N'))
  c(r.ok && await rand(db, 600, Z.Mi) === 'N' && await toateCererile(db) === h9 && r.note.some(x => /CONCEDIU_TRANZITIE_REFUZATA/.test(x)),
    `B9 inchiderea perioadei de catre manager: pontaj salvat, cereri neschimbate (${r.ok} ${r.msg || ''} ${r.note.join(' | ').slice(0, 120)})`)
  r = await ca(db, P.H1, pontaj(600, Z.J, 'N'))
  c(r.ok && (await cereri(db, 600)).join(',').includes('03-04..03-05:depusa') && (await cereri(db, 600)).filter(x => /anulata/.test(x)).length === 2,
    `B9 HR: cumularea ca azi (${r.ok} ${r.msg || ''} ${await cereri(db, 600)})`)
  // B10. HR / owner salveaza CO: ca azi
  r = await ca(db, P.H1, pontaj(601, Z.Mi2, 'CO'))
  c(r.ok && (await cereri(db, 601)).some(x => x.startsWith('03-13..03-13:depusa')), `B10 HR: cererea ca azi (${r.ok} ${r.msg || ''})`)
  r = await ca(db, P.O1, pontaj(601, Z.J2, 'CO'))
  c(r.ok && (await cereri(db, 601)).some(x => x.startsWith('03-14')), `B10 owner: cererea ca azi (${r.ok} ${r.msg || ''})`)
  // B11. UPDATE de pontaj (N -> CO) de catre manager cu drept: cererea se genereaza (trigger-ul de UPDATE)
  r = await ca(db, P.E1, pontaj(601, '2030-03-19', 'N'))
  r = await ca(db, P.E1, `UPDATE public.pontaj_records SET norma = 'CO' WHERE employee_id = 601 AND date = '2030-03-19'`)
  c(r.ok && (await cereri(db, 601)).some(x => x.startsWith('03-19..03-19:depusa')), `B11 UPDATE N -> CO de manager: cererea se genereaza (${r.ok} ${r.msg || ''})`)
  // B14. ALT trigger care scrie pontajul (cadru PL dupa trigger-ul de pontaj): pontaj salvat, fara cerere
  r = await ca(db, P.E1, `INSERT INTO teste_fix.declansator (emp, zi, mod) VALUES (601, '2030-03-20', 'pontaj')`)
  c(r.ok && await rand(db, 601, '2030-03-20') === 'CO' && !(await cereri(db, 601)).some(x => x.startsWith('03-20')) && refuzNotat(r),
    `B14 alt trigger scrie pontajul: fara cerere (${r.ok} ${r.msg || ''})`)
  // B15. RPC LANGUAGE sql care scrie pontajul (cadru SQL): pontaj salvat, fara cerere
  r = await ca(db, P.E1, `SELECT teste_fix.scrie_pontaj_sql(601, '2030-03-21')`)
  c(r.ok && await rand(db, 601, '2030-03-21') === 'CO' && !(await cereri(db, 601)).some(x => x.startsWith('03-21')) && refuzNotat(r),
    `B15 RPC sql scrie pontajul: fara cerere (${r.ok} ${r.msg || ''})`)
  // B16. upsert-ul ecranului (INSERT ... ON CONFLICT DO UPDATE) N -> CO: cererea se genereaza (si zilele ramase ale fisei se recupereaza)
  r = await ca(db, P.E1, pontaj(601, '2030-03-26', 'N'))
  r = await ca(db, P.E1, `INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (601, '2030-03-26', 'CO')
    ON CONFLICT (employee_id, date) DO UPDATE SET norma = EXCLUDED.norma`)
  c(r.ok && await rand(db, 601, '2030-03-26') === 'CO' && (await cereri(db, 601)).some(x => x.startsWith('03-26..03-26:depusa')),
    `B16 upsert N -> CO: cererea se genereaza (${r.ok} ${r.msg || ''} ${await cereri(db, 601)})`)
  // B17. lot mixt cu propria fisa: refuzul pe fisa proprie anuleaza tot pasul (A) -> pontajele salvate, nicio cerere in acest lot
  r = await ca(db, P.E1, `INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (501, '2030-03-27', 'CO'), (600, '2030-03-27', 'CO')`)
  c(r.ok && await rand(db, 501, '2030-03-27') === 'CO' && await rand(db, 600, '2030-03-27') === 'CO'
    && !(await cereri(db, 600)).some(x => x.startsWith('03-27')) && (await cereri(db, 501)).length === 0 && refuzNotat(r),
    `B17 lot mixt cu propria fisa: pontaje salvate, nicio cerere in lot (${r.ok} ${r.msg || ''} ${await cereri(db, 600)})`)
  // B12. consolidarea fara JWT (cron) recupereaza zilele ramase fara cerere (600 / L2, 601 / L2, 601 / Ma2)
  await db.exec('RESET ROLE')
  await db.query(`SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)`)
  await val(db, 'SELECT public.fn_concediu_consolidare(NULL, NULL)')
  c((await cereri(db, 600)).some(x => x.startsWith('03-11')) && (await cereri(db, 601)).some(x => x.startsWith('03-11')), `cron: zilele ramase se recupereaza (${await cereri(db, 600)} / ${await cereri(db, 601)})`)
  // B13 (varianta cu politica extra): un cont fara can_access_pontaj_brut care scrie pontajul DIRECT printr-o alta politica -> fara cerere (4)
  if (extra) {
    r = await ca(db, P.V1, pontaj(600, '2030-03-20', 'CO'))
    c(r.ok && await rand(db, 600, '2030-03-20') === 'CO' && !(await cereri(db, 600)).some(x => x.startsWith('03-20')) && refuzNotat(r),
      `B13 scriere directa fara can_access_pontaj_brut (politica extra): pontaj salvat fara cerere (${r.ok} ${r.msg || ''})`)
  }
  return ab
}
async function verificaInainte(db) {
  const ab = []
  const r = await ca(db, P.E1, pontaj(600, Z.L, 'CO'))
  if (!(r.ok && await rand(db, 600, Z.L) === 'CO' && (await cereri(db, 600)).length === 0 && refuzNotat(r))) ab.push(`inainte (doar A): manager cu drept -> pontaj salvat FARA cerere (${r.ok} ${r.msg || ''} ${await cereri(db, 600)})`)
  return ab
}
// O SINGURA cale indirecta (cale = 'fk' | 'vedere' | 'regula'), pusa DUPA aplicarea textului dat; managerul cu drept scrie pontajul
// prin ea (fk: o zi CO fara cerere legata de un parinte prin ON DELETE SET NULL, managerul sterge parintele; vedere: insereaza prin
// vederea actualizabila; regula: insereaza intr-un ALT tabel a carui regula scrie pontajul). Intoarce { aplicat, salvat, cereri, poarta };
// orice eroare de pregatire / aplicare iese ca aplicat = false (review r2 P3: o eroare nu poate trece drept mutant prins).
async function scenariuIndirect(text, cale) {
  const db = await baza()
  const rez = { aplicat: false, salvat: false, cereri: '-', poarta: false, eroare: null }
  try {
    await aplica(db, text)
    await db.exec('RESET ROLE')
    await db.exec({ fk: CAI_FK, vedere: CAI_VEDERE, regula: CAI_REGULA }[cale])
    if (cale === 'fk') {
      await db.exec(`ALTER TABLE public.pontaj_records DISABLE TRIGGER trg_pontaj_co_autogen_ins;
        INSERT INTO public.pontaj_records (employee_id, date, norma, parinte_id) VALUES (600, '${Z.L}', 'CO', 1);
        ALTER TABLE public.pontaj_records ENABLE TRIGGER trg_pontaj_co_autogen_ins;`)
    }
    rez.aplicat = true
    const sql = { fk: 'DELETE FROM teste_fix.parinte WHERE id = 1',
      vedere: `INSERT INTO public.zz_pontaj_vedere (employee_id, date, norma) VALUES (600, '${Z.L}', 'CO')`,
      regula: `INSERT INTO teste_fix.sursa_regula (emp, zi) VALUES (600, '${Z.L}')` }[cale]
    const r = await ca(db, P.E1, sql)
    rez.salvat = r.ok && await rand(db, 600, Z.L) === 'CO'
    rez.cereri = (await cereri(db, 600)).join(',') || '-'
    rez.poarta = /co cai indirecte:public\.pontaj_records/.test(await val(db, `SELECT coalesce(array_to_string(public.fn_portal_porti_lipsa_co(), ' ; '), '')`))
    if (!r.ok) rez.eroare = r.msg
  } catch (e) { rez.eroare = e.message.slice(0, 160) } finally { await db.close() }
  return rez
}
const CAI = ['fk', 'vedere', 'regula']
const sigur = s => s.aplicat && s.salvat && s.cereri === '-' && s.poarta && !s.eroare
const POL_EXTRA = `CREATE POLICY zz_extra_v1 ON public.pontaj_records FOR INSERT TO authenticated WITH CHECK (auth.uid() = '${P.V1}'::uuid);`

// ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
if (ruleaza('t0')) {
  console.log('t0. validatorul, ASCII, corpul, refuzurile preflight, aplicarea')
  for (const f of [F_MIG, F_REV]) {
    const v = validator(join(ROOT, f))
    ok(v.ok && /^OK \d+ /.test(v.out), `${f} trece validatorul runnerului: ${v.out.slice(0, 200)}`)
  }
  for (const [f, text] of [[F_MIG, MIG], [F_REV, REV]]) {
    // eslint-disable-next-line no-control-regex
    ok(!/[^\x09\x0a\x20-\x7e]/.test(text), `${f}: doar ASCII`)
  }
  // corpul nou = corpul 20270307a cu EXACT o declaratie in plus si o ramura inlocuita; revenirea = corpul 20270307a VERBATIM
  const t07a = citeste('supabase/migrations/20270307a_portal_calea_erp.sql')
  const bloc = (t, cap) => { const i = t.indexOf(cap); const j = t.indexOf('END $fn$;', i); return i >= 0 && j > i ? t.slice(i, j + 9) : null }
  const CAP = 'CREATE OR REPLACE FUNCTION public.fn_hr_cereri_stare() RETURNS trigger'
  const b07 = bloc(t07a, CAP), bMig = bloc(MIG, CAP), bRev = bloc(REV, CAP)
  ok(b07 && bRev === b07, 'revenirea repune corpul 20270307a VERBATIM')
  const RAMURA_07 = `    ELSIF public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN\n      RAISE EXCEPTION 'CONCEDIU_CREARE_REFUZATA' USING ERRCODE = '42501';\n    END IF;\n`
  const i0 = bMig.indexOf('    ELSIF public.fn_concediu_este_hr(v_uid) IS NOT TRUE THEN\n'), i1 = bMig.indexOf('    -- cu JWT, o cerere noua porneste din')
  const reconstruit = bMig.slice(0, i0).replace(' v_lib text[]; v_lant text;\n', ' v_lib text[];\n') + RAMURA_07 + '    ' + bMig.slice(i1 + 4)
  ok(reconstruit === b07, 'corpul migrarii = 20270307a + declaratia v_lant + ramura noua (restul identic octet cu octet)')
  // amprenta portii pozelor din migrare = corpul din 20270307c
  const t07c = citeste('supabase/migrations/20270307c_poze_upload.sql')
  const k = t07c.indexOf('CREATE FUNCTION public.fn_portal_porti_lipsa_poze()'), a = t07c.indexOf('AS $fn$', k) + 7, z = t07c.indexOf('$fn$;', a)
  const md5poze = createHash('md5').update(t07c.slice(a, z)).digest('hex')
  ok(MIG.includes(`c_poarta_poze CONSTANT text := '${md5poze}'`), `amprenta portii pozelor din migrare = corpul 20270307c (${md5poze})`)

  const db = await baza()
  const s0 = await STARE(db)
  ok(/garda start invalida/.test(await eroare(aplica(db, MIG, { marcaj: false })) || ''), 'fara marcajul runnerului = refuz')
  const ABATERI = [
    ['fn_hr_cereri_stare alta decat 20270307a', "CREATE OR REPLACE FUNCTION public.fn_hr_cereri_stare() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $x$BEGIN RETURN NEW; END$x$", /nu e in forma 20270307a/],
    ['fn_hr_cereri_stare cu EXECUTE pentru authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_hr_cereri_stare() TO authenticated', /ACL-ul fn_hr_cereri_stare/],
    ['trigger-ul de stare dezactivat', 'ALTER TABLE public.hr_cereri_concediu DISABLE TRIGGER trg_hr_cereri_stare', /nu e folosita exact de trg_hr_cereri_stare/],
    ['20270309b neaplicata (corpul neinvelit)', `CREATE OR REPLACE FUNCTION public.trg_pontaj_co_autogen() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $x$
DECLARE r record; BEGIN FOR r IN SELECT DISTINCT employee_id FROM new_rows LOOP PERFORM public.fn_concediu_consolidare(r.employee_id, NULL); END LOOP; RETURN NULL; END $x$`, /nu e invelita de 20270309b/],
    ['un trigger de pontaj dezactivat', 'ALTER TABLE public.pontaj_records DISABLE TRIGGER trg_pontaj_co_autogen_upd', /nu e invelita de 20270309b/],
    ['ghilimele duble in consolidare', "COMMENT ON FUNCTION public.fn_concediu_consolidare(integer, date) IS 'x'; DO $d$ DECLARE s text; BEGIN SELECT prosrc INTO s FROM pg_proc WHERE oid = 'public.fn_concediu_consolidare(integer,date)'::regprocedure; EXECUTE 'CREATE OR REPLACE FUNCTION public.fn_concediu_consolidare(p_employee_id integer, p_data date) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $q$' || replace(s, 'DECLARE', '-- \"citat\"' || chr(10) || 'DECLARE') || '$q$'; END $d$", /contin ghilimele duble/],
    ['consolidarea INVOKER', 'ALTER FUNCTION public.fn_concediu_consolidare(integer, date) SECURITY INVOKER', /nu sunt DEFINER/],
    ['politica de inserare pe pontaj schimbata', 'DROP POLICY pontaj_insert_authorized ON public.pontaj_records; CREATE POLICY pontaj_insert_authorized ON public.pontaj_records FOR INSERT TO authenticated WITH CHECK (true)', /politicile de scriere/],
    ['RLS oprit pe pontaj', 'ALTER TABLE public.pontaj_records DISABLE ROW LEVEL SECURITY', /politicile de scriere/],
    ['poarta pozelor schimbata', "CREATE OR REPLACE FUNCTION public.fn_portal_porti_lipsa_poze() RETURNS text[] LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $x$BEGIN RETURN NULL; END$x$", /poarta pozelor nu e cea revizuita/],
    ['coloana lipsa pe cereri', 'ALTER TABLE public.hr_cereri_concediu DROP COLUMN scan_path', /coloanele hr_cereri_concediu/],
    ['poarta pozelor lipsa (20270307c neaplicata)', 'DROP FUNCTION public.fn_portal_porti_lipsa_poze()', /lipsesc obiectele de baza/],
    // review r1 P1: caile indirecte de scriere in pontaj
    ['FK ON DELETE SET NULL pe pontaj', CAI_FK, /poate fi scris indirect/],
    ['FK ON UPDATE CASCADE pe pontaj', 'CREATE TABLE teste_fix.p2 (id integer PRIMARY KEY); ALTER TABLE public.pontaj_records ADD COLUMN p2_id integer REFERENCES teste_fix.p2 (id) ON UPDATE CASCADE', /poate fi scris indirect/],
    ['vedere actualizabila peste pontaj', CAI_VEDERE, /poate fi scris indirect/],
    ['regula pe pontaj', 'CREATE RULE zz_regula AS ON UPDATE TO public.pontaj_records DO ALSO NOTIFY zz_canal', /poate fi scris indirect/],
    ['regula pe ALT tabel care scrie pontajul (r2 P1)', CAI_REGULA, /poate fi scris indirect/],
    ['tabel mostenitor din pontaj', 'CREATE TABLE teste_fix.copil () INHERITS (public.pontaj_records)', /poate fi scris indirect/],
  ]
  for (const [et, prep, re] of ABATERI) {
    const e = await eroare(aplica(db, MIG, { prep }))
    ok(re.test(e || ''), `preflight: ${et} = refuz (${(e || 'TRECE').slice(0, 110)})`)
  }
  ok(diferente(s0, await STARE(db)).length === 0, 'dupa refuzuri: starea identica (nimic schimbat)')
  await db.close()
  {
    const db2 = await baza('', { faraA: true })
    const e = await eroare(aplica(db2))
    ok(/nu e invelita de 20270309b/.test(e || ''), `fara 20270309b aplicata = refuz (${(e || 'TRECE').slice(0, 90)})`)
    await db2.close()
  }
  const db3 = await baza()
  let j = null
  try { j = await aplica(db3) } catch (e) { console.log('     ' + e.message) }
  ok(Array.isArray(j), 'aplicarea ca runnerul')
  ok(/exista deja \(aplicata\?\)/.test(await eroare(aplica(db3)) || ''), 'a doua aplicare = refuz')
  await db3.close()
}

if (ruleaza('t1')) {
  console.log('t1. comportamentul INAINTE (doar A) si DUPA (B)')
  {
    const db = await baza()
    const ab0 = await verificaInainte(db)
    ok(ab0.length === 0, 'INAINTE: manager cu drept -> pontaj salvat, cererea NU se genereaza (varianta A)' + (ab0.length ? ' - ' + ab0.join(' | ') : ''))
    await db.close()
  }
  {
    const db = await baza()
    await aplica(db)
    const ab = await verificaDupa(db)
    ok(ab.length === 0, 'DUPA: cerere generata doar pe lantul pontajului de la un cont cu drept, nu pe propria fisa; ocolirile refuzate; UPDATE / DELETE refuzate; cumularea la HR; HR / owner / cron ca azi'
      + (ab.length ? '\n       - ' + ab.join('\n       - ') : ''))
    await db.close()
  }
  {
    // L19 paritate: predicatul (4) din trigger (copie a politicilor de scriere, care pe productie sunt inline) vs politica RLS reala, pe
    // acelasi tabel de cazuri: pentru un cont fara HR, cererea se genereaza DACA SI NUMAI DACA politica ii permite scrierea directa a pontajului
    // (cate o fisa pe caz, aceeasi zi: fara perioade consecutive, deci fara cumulare)
    const db = await baza(`INSERT INTO public.employees (id, name, active) VALUES (602, 'M2', true), (603, 'M3', true), (604, 'M4', true), (605, 'M5', true), (606, 'M6', true);
      UPDATE public.profiles SET can_access_pontaj_brut = true WHERE id = '${P.R1}';`)
    await aplica(db)
    const CAZURI = [['E1', true], ['R1', true], ['V1', false], ['N1', false], ['OF', false]]
    const ab = []
    let fisa = 602
    for (const [k, drept] of CAZURI) {
      const emp = fisa++, d = '2030-04-03'
      const r = await ca(db, P[k], pontaj(emp, d, 'CO'))
      const gen = Number(await val(db, `SELECT count(*) FROM public.hr_cereri_concediu WHERE employee_id = $1 AND data_start = $2`, [emp, d])) === 1
      if (r.ok !== drept || gen !== drept) ab.push(`${k}: politica=${r.ok} cerere=${gen} asteptat=${drept}`)
    }
    ok(ab.length === 0, `paritate (4) <-> politica RLS de scriere a pontajului pe ${CAZURI.length} conturi` + (ab.length ? ': ' + ab.join(' | ') : ''))
    await db.close()
  }
  {
    // propria fisa recunoscuta DOAR prin conturi_teren (profilul ERP al autorului e legat de alta fisa): fara cerere
    const db = await baza(`INSERT INTO public.employees (id, name, active) VALUES (602, 'M2', true);
      UPDATE public.profiles SET can_access_pontaj_brut = true WHERE id = '${P.R1}';
      INSERT INTO public.conturi_teren (auth_user_id, employee_id, stare) VALUES ('${P.R1}', 602, 'revocat');`)
    await aplica(db)
    const r = await ca(db, P.R1, pontaj(602, '2030-04-03', 'CO'))
    ok(r.ok && await rand(db, 602, '2030-04-03') === 'CO' && (await cereri(db, 602)).length === 0 && refuzNotat(r),
      `propria fisa doar prin conturi_teren: pontaj salvat fara cerere (${r.ok} ${r.msg || ''} ${await cereri(db, 602)})`)
    await db.close()
  }
  {
    // review r1 P1: cai INDIRECTE de scriere in pontaj aparute DUPA aplicare -> ramura refuza (si poarta le raporteaza)
    for (const cale of CAI) {
      const s = await scenariuIndirect(MIG, cale)
      ok(sigur(s), `cale indirecta „${cale}” aparuta dupa aplicare: pontaj salvat, nicio cerere, poarta o raporteaza (${JSON.stringify(s)})`)
    }
  }
  {
    const db = await baza(POL_EXTRA)
    await aplica(db)
    const ab = await verificaDupa(db, { extra: true })
    ok(ab.length === 0, 'DUPA (cu o politica de scriere extra pe pontaj): dreptul (4) e verificat separat de RLS' + (ab.length ? '\n       - ' + ab.join('\n       - ') : ''))
    await db.close()
  }
}

if (ruleaza('t2')) {
  console.log('t2. portile si atributele')
  const db = await baza()
  const atr = () => val(db, `SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'), p.provolatile, coalesce(p.proacl::text, '-'))
    FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_hr_cereri_stare()')`)
  const a0 = await atr(), z0 = await g0e(db), p0 = await poarta(db, 'fn_portal_porti_lipsa_poze')
  await aplica(db)
  ok(await atr() === a0 && /\|postgres\|t\|\{"search_path=public, pg_temp"\}\|v\|\{postgres=X\/postgres\}$/.test(a0), `atributele fn_hr_cereri_stare neschimbate (OID, proprietar, DEFINER, search_path, ACL): ${a0}`)
  ok(JSON.stringify(await g0e(db)) === JSON.stringify(z0), `GATE 0e neschimbata (${z0.length} randuri)`)
  const pc = await poarta(db, 'fn_portal_porti_lipsa_co'), p1 = await poarta(db, 'fn_portal_porti_lipsa_poze')
  ok(pc === p0, 'poarta co dupa = poarta pozelor dinainte')
  const noi = p1.split(' ; ').filter(x => !p0.split(' ; ').includes(x))
  ok(noi.length > 0 && noi.every(x => /amprenta:public\.fn_hr_cereri_stare\(\)$/.test(x)), `poarta pozelor (neatinsa) vede DOAR amprenta noua a fn_hr_cereri_stare: ${noi.join(', ')}`)
  const acl = await val(db, `SELECT proacl::text || '|' || prosecdef FROM pg_proc WHERE oid = to_regprocedure('public.fn_portal_porti_lipsa_co()')`)
  ok(acl === '{postgres=X/postgres}|false', `poarta co: INVOKER, EXECUTE doar postgres (${acl})`)
  // poarta prinde derivele de dupa aplicare
  const DERIVE = [
    ['politica de pontaj schimbata', 'ALTER POLICY pontaj_update_authorized ON public.pontaj_records USING (true)', /co politica:public\.pontaj_records/],
    ['fn_hr_cereri_stare schimbata', `ALTER FUNCTION public.fn_hr_cereri_stare() SET work_mem = '4MB'`, /co amprenta:public\.fn_hr_cereri_stare\(\)/],
    ['consolidarea INVOKER', 'ALTER FUNCTION public.fn_concediu_consolidare(integer, date) SECURITY INVOKER', /co lant:/],
  ]
  for (const [et, sql, re] of DERIVE) {
    await db.exec('RESET ROLE'); await db.exec('BEGIN'); await db.exec(sql)
    const g = await val(db, `SELECT coalesce(array_to_string(public.fn_portal_porti_lipsa_co(), ' ; '), 'NULL')`)
    await db.exec('ROLLBACK')
    ok(re.test(g), `poarta co prinde: ${et}`)
  }
  await db.close()
}

if (ruleaza('t3')) {
  console.log('t3. revenirea')
  {
    const db = await baza()
    ok(/migrarea nu e aplicata/.test(await eroare(revino(db)) || ''), 'revenirea pe o baza fara migrare = refuz')
    await db.close()
  }
  const db = await baza()
  const s0 = await STARE(db), c0 = await corpStare(db)
  await aplica(db)
  ok(/garda start invalida/.test(await eroare(revino(db, REV, { marcaj: false })) || ''), 'revenirea fara marcaj = refuz')
  const c1 = await corpStare(db)
  const DRIFT = [
    ['corpul schimbat dupa aplicare', `CREATE OR REPLACE FUNCTION public.fn_hr_cereri_stare() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $zz$${c1.replace('(5) nu pe propria fisa', '(5) nu pe propria fisa!')}$zz$`, /nu mai are amprenta pusa de 20270309c/],
    ['ACL schimbat', 'GRANT EXECUTE ON FUNCTION public.fn_hr_cereri_stare() TO authenticated', /ACL-ul \/ trigger-ul/],
    ['trigger-ul de stare dezactivat', 'ALTER TABLE public.hr_cereri_concediu DISABLE TRIGGER trg_hr_cereri_stare', /ACL-ul \/ trigger-ul/],
    ['poarta co cu EXECUTE pentru authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_portal_porti_lipsa_co() TO authenticated', /poarta co nu e cea pusa/],
    // review r1 P2: corpul portii inlocuit, cu acelasi rezultat pe starea curenta
    ['corpul portii co inlocuit (acelasi rezultat)', `CREATE OR REPLACE FUNCTION public.fn_portal_porti_lipsa_co() RETURNS text[] LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $x$BEGIN RETURN public.fn_portal_porti_lipsa_poze(); END$x$;
      REVOKE ALL ON FUNCTION public.fn_portal_porti_lipsa_co() FROM PUBLIC, anon, authenticated, service_role, teren;`, /poarta co nu e cea pusa/],
  ]
  for (const [et, prep, re] of DRIFT) {
    const e = await eroare(revino(db, REV, { prep }))
    ok(re.test(e || ''), `revenire: ${et} = refuz (${(e || 'TRECE').slice(0, 110)})`)
  }
  // o cerere generata pe calea B ramane dupa revenire (date), restul catalogului = exact ca inainte de migrare
  const r = await ca(db, P.E1, pontaj(600, Z.L, 'CO'))
  ok(r.ok && (await cereri(db, 600)).length === 1, 'inainte de revenire: o cerere generata pe calea B')
  let jr = null
  try { jr = await revino(db) } catch (e) { console.log('     ' + e.message) }
  const s1 = await STARE(db)
  const d = diferente({ ...s0, pontaj: 0, cereri: 0 }, { ...s1, pontaj: 0, cereri: 0 })
  ok(Array.isArray(jr) && d.length === 0 && await corpStare(db) === c0, 'aplicare -> revenire = catalogul EXACT de dinainte (functii, OID, trigger-e, drepturi, politici)' + (d.length ? ' - ' + d.join(' | ').slice(0, 500) : ''))
  ok((await cereri(db, 600)).length === 1, 'revenirea NU sterge cererea generata intre timp')
  const r2 = await ca(db, P.E1, pontaj(601, Z.L, 'CO'))
  ok(r2.ok && (await cereri(db, 601)).length === 0 && refuzNotat(r2), 'dupa revenire: varianta A (pontaj salvat, fara cerere)')
  ok(/migrarea nu e aplicata/.test(await eroare(revino(db)) || ''), 'a doua revenire = refuz')
  const e = await eroare(aplica(db))
  const r3 = await ca(db, P.E1, pontaj(601, Z.Mi, 'CO'))
  // (consolidarea recupereaza si ziua 601 / L ramasa fara cerere dupa revenire)
  ok(e === null && r3.ok && JSON.stringify(await cereri(db, 601)) === JSON.stringify(['03-04..03-04:depusa', '03-06..03-06:depusa']),
    'reaplicarea dupa revenire: B din nou (cererea zilei noi + ziua ramasa)' + (e ? ': ' + e.slice(0, 120) : ` ${r3.ok} ${await cereri(db, 601)}`))
  await db.close()
}

if (ruleaza('t4')) {
  console.log('t4. MUTANTI (fiecare trebuie prins)')
  const inloc = (text, din, in_) => {
    const n = text.split(din).length - 1
    if (n !== 1) throw new Error(`mutantul gaseste textul de ${n} ori: ${din.slice(0, 80)}`)
    return text.split(din).join(in_)
  }
  // migrarea mutanta FARA postconditii (comportamentul, nu poarta); un mutant e prins doar daca s-a APLICAT si comportamentul abate
  const faraPost = t => t.slice(0, t.indexOf('-- --- 4. Postconditii'))
  // review r3 P3: fiecare mutant are UN scenariu concret si rezultatul asteptat pentru martor (migrarea reala) si pentru mutant; o eroare a
  // harness-ului (pregatire, aplicare, citiri) iese separat (eroareHarness) si nu satisface niciodata vreuna din asteptari.
  async function rezultat(text, { varianta = '', dupa = '', pregatire = '', actor, rol = 'authenticated', sql, emp }) {
    const rez = { eroareHarness: null }
    const db = await baza(varianta)
    try {
      await aplica(db, text)
      await db.exec('RESET ROLE')
      if (dupa) await db.exec(dupa)
      if (pregatire) await db.exec(pregatire)
      const r = await ca(db, actor, sql, rol)
      Object.assign(rez, { ok: r.ok, cod: r.cod || null, msg: r.msg || null, pontaj: await rand(db, emp, Z.L),
        cereri: (await val(db, `SELECT string_agg(c.sursa || '/' || c.status, ',' ORDER BY c.id) FROM public.hr_cereri_concediu c
          WHERE c.employee_id = $1 AND $2::date BETWEEN c.data_start AND c.data_sfarsit`, [emp, Z.L])) || '-' })
    } catch (e) { rez.eroareHarness = e.message.slice(0, 160) } finally { await db.close() }
    return rez
  }
  const curat = x => !x.eroareHarness
  const salvatFara = x => curat(x) && x.ok && x.pontaj === 'CO' && x.cereri === '-'
  const salvatCu = re => x => curat(x) && x.ok && x.pontaj === 'CO' && re.test(x.cereri)
  // o zi CO a fisei 600 fara cerere (scrisa cu trigger-ul de pontaj oprit, ca postgres)
  const ZI_FARA_CERERE = `ALTER TABLE public.pontaj_records DISABLE TRIGGER trg_pontaj_co_autogen_ins;
    INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (600, '${Z.L}', 'CO');
    ALTER TABLE public.pontaj_records ENABLE TRIGGER trg_pontaj_co_autogen_ins;`
  const MUT = [
    ['fara stiva (consolidarea chemata de alt trigger)', "IF (v_lant ~ ('^PL/pgSQL", "IF (true OR v_lant ~ ('^PL/pgSQL",
      { pregatire: ZI_FARA_CERERE, actor: P.E1, sql: `INSERT INTO teste_fix.declansator (emp, zi, mod) VALUES (600, '${Z.L}', 'consolidare')`, emp: 600 },
      x => curat(x) && !x.ok && x.cod === '42501' && /CONCEDIU_CREARE_REFUZATA/.test(x.msg) && x.cereri === '-', salvatCu(/^reconciliere\/depusa$/)],
    ['stiva neancorata la capat (pontaj scris printr-un RPC)', "at PERFORM$')) IS NOT TRUE", "at PERFORM')) IS NOT TRUE",
      { actor: P.E1, sql: `SELECT teste_fix.scrie_pontaj(600, '${Z.L}', 'CO')`, emp: 600 }, salvatFara, salvatCu(/^reconciliere\/depusa$/)],
    ['fara dreptul de pontaj (4) (scriere directa printr-o politica extra)', 'IF NOT EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND (pf.is_owner = true OR pf.can_access_pontaj_brut = true)) THEN',
      'IF false AND NOT EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND (pf.is_owner = true OR pf.can_access_pontaj_brut = true)) THEN',
      { varianta: POL_EXTRA, actor: P.V1, sql: pontaj(600, Z.L, 'CO'), emp: 600 }, salvatFara, salvatCu(/^reconciliere\/depusa$/)],
    ['fara interdictia pe propria fisa (5)', 'IF EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = NEW.employee_id)',
      'IF false AND EXISTS (SELECT 1 FROM public.profiles pf WHERE pf.id = v_uid AND pf.employee_id = NEW.employee_id)',
      { actor: P.E1, sql: pontaj(501, Z.L, 'CO'), emp: 501 }, salvatFara, salvatCu(/^reconciliere\/depusa$/)],
    ['fara rolul real authenticated (service_role cu JWT de manager)', "AND v_rol = 'authenticated' AND pg_trigger_depth()", 'AND pg_trigger_depth()',
      { actor: P.E1, rol: 'service_role', sql: pontaj(600, Z.L, 'CO'), emp: 600 }, salvatFara, salvatCu(/^reconciliere\/depusa$/)],
  ]
  for (const [nume, din, in_, scen, martorOk, mutantOk] of MUT) {
    let text
    try { text = faraPost(inloc(MIG, din, in_)) } catch (e) { ok(false, `mutantul „${nume}”: ${e.message}`); continue }
    const real = await rezultat(MIG, scen), m = await rezultat(text, scen)
    ok(martorOk(real) && mutantOk(m), `mutantul „${nume}” e prins (martor: ${JSON.stringify(real)}; mutant: ${JSON.stringify(m)})`)
  }
  // Mutantii conditiilor care nu se pot observa pe lantul de azi (consolidarea insereaza mereu 'reconciliere' / 'depusa' fara ghilimele):
  // o abatere a lantului pusa DUPA aplicare; martorul (migrarea reala) trebuie sa dea rezultatul sigur, mutantul altul.
  const consolidareCu = (din, in_) => `DO $d$ DECLARE s text; BEGIN SELECT prosrc INTO s FROM pg_proc WHERE oid = 'public.fn_concediu_consolidare(integer,date)'::regprocedure;
    IF strpos(s, ${din}) = 0 THEN RAISE EXCEPTION 'varianta nu gaseste textul'; END IF;
    EXECUTE 'CREATE OR REPLACE FUNCTION public.fn_concediu_consolidare(p_employee_id integer, p_data date) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $q$' || replace(s, ${din}, ${in_}) || '$q$'; END $d$;`
  const SC_V = { actor: P.E1, sql: pontaj(600, Z.L, 'CO'), emp: 600 }
  const MUT_V = [
    ['fara garda ghilimelelor (consolidare cu ghilimele duble intr-un comentariu)', "AND strpos(p.prosrc, '\"') = 0) <> 2\n         OR (EXISTS", "AND true) <> 2\n         OR (EXISTS",
      consolidareCu("'DECLARE'", "'-- \"comentariu\"' || chr(10) || 'DECLARE'"), salvatCu(/^reconciliere\/depusa$/)],
    ['fara conditia sursei (consolidare care insereaza sursa erp)', "IF (NEW.sursa = 'reconciliere' AND v_rol", 'IF (true AND v_rol',
      consolidareCu("'''depusa'', ''reconciliere'', v_msg);'", "'''depusa'', ''erp'', v_msg);'"), salvatCu(/^erp\/depusa$/)],
    ['fara conditia semnaturilor (cererea soseste cu o semnatura MP)', 'AND NEW.semnat_mp_la IS NULL AND NEW.semnat_hr_de IS NULL', 'AND NEW.semnat_hr_de IS NULL',
      `CREATE FUNCTION teste_fix.aa_semneaza() RETURNS trigger LANGUAGE plpgsql AS $f$BEGIN NEW.semnat_mp_la := now(); RETURN NEW; END$f$;
       CREATE TRIGGER aa_semneaza BEFORE INSERT ON public.hr_cereri_concediu FOR EACH ROW EXECUTE FUNCTION teste_fix.aa_semneaza();`,
      x => curat(x) && !x.ok && x.cod === 'PT400' && /CONCEDIU_STARE_INITIALA/.test(x.msg) && x.pontaj === '-'],
  ]
  // review r1 / r2 P1 + r2 P3: fiecare parte a verificarii cailor indirecte, scoasa SINGURA (in toate cele 3 copii ale expresiei: ramura,
  // preflight, poarta), lasa sa treaca EXACT calea ei: mutantul trebuie sa se aplice si sa genereze o cerere pe acea cale; martorul (migrarea
  // reala) trebuie sa fie sigur pe aceeasi cale. O eroare de aplicare / pregatire NU conteaza ca mutant prins.
  const inlocToate = (text, din, in_, n) => {
    const k = text.split(din).length - 1
    if (k !== n) throw new Error(`mutantul gaseste textul de ${k} ori (nu ${n}): ${din.slice(0, 80)}`)
    return text.split(din).join(in_)
  }
  const MUT_CAI = [
    ['fk', "(k.confdeltype IN ('n', 'd') OR k.confupdtype IN ('c', 'n', 'd'))", 'false'],
    ['vedere', '(pg_relation_is_updatable(v.oid, false) & 12) <> 0', 'false'],
    ['regula', "AND (w.rulename <> '_RETURN' OR (v.relkind", "AND (false OR (v.relkind"],
  ]
  for (const [cale, din, in_] of MUT_CAI) {
    let mut
    try { mut = faraPost(inlocToate(MIG, din, in_, 3)) } catch (e) { ok(false, `mutantul cailor indirecte „${cale}”: ${e.message}`); continue }
    const real = await scenariuIndirect(MIG, cale), m = await scenariuIndirect(mut, cale)
    ok(sigur(real) && m.aplicat && !m.eroare && m.salvat && m.cereri !== '-',
      `mutantul „fara verificarea caii ${cale}” e prins (martor: ${JSON.stringify(real)}; mutant: ${JSON.stringify(m)})`)
  }
  for (const [nume, din, in_, dupa, mutantOk] of MUT_V) {
    let text
    try { text = faraPost(inloc(MIG, din, in_)) } catch (e) { ok(false, `mutantul „${nume}”: ${e.message}`); continue }
    const real = await rezultat(MIG, { ...SC_V, dupa }), m = await rezultat(text, { ...SC_V, dupa })
    ok(salvatFara(real) && mutantOk(m), `mutantul „${nume}” e prins (martor: ${JSON.stringify(real)}; mutant: ${JSON.stringify(m)})`)
  }
}

console.log(esec ? `\nESEC: ${esec} verificari picate (${nrOk} ok)` : `\nTOTUL OK (${nrOk} verificari)`)
process.exit(esec ? 1 : 0)
