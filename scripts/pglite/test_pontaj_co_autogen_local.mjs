// Proba LOCALA a migrarii 20270309b (pontaj: generarea automata a cererii de CO nu mai blocheaza salvarea pontajului) pe PGlite 0.4.x
// (PostgreSQL 17.5) - NU atinge nicio baza reala.
// Baza: scripts/pglite/portal_erp_baza.mjs (postgres NOSUPERUSER, roluri Supabase, securizarea REALA 20270304a, F1a + F1c, apoi 20270307a
// prin runner -> trigger-ul de stare fn_hr_cereri_stare REAL, cu poarta HR) + scheletul supabase/tests/20270309b_pontaj_co_autogen_schelet.sql
// (trigger-ul de pe pontaj e un FIXTURE: definitia reala nu e in repo; proba cu corpul real o face coordonatoarea pe clona).
// Asteptarile sunt scrise din brief (rocky_pontaj_co_403_2112: non-HR -> pontaj salvat fara cerere; HR / owner -> ca azi; alte erori -> ca azi),
// nu din codul migrarii (L25).
// Sectiuni (--sectiune t0,t1,...; implicit toate):
//   t0  validatorul runnerului, ASCII, refuzurile preflight (starea identica dupa refuzuri), a doua aplicare refuzata
//   t1  comportamentul pe fixture-ul standard: INAINTE (bug-ul reprodus) si DUPA (non-HR / HR / owner / service_role / cron / multi-rand /
//       alte erori), atributele functiei, poarta 0e, poarta ERP a portalului
//   t2  forme diferite ale corpului vechi (fara DECLARE si fara ";" final, eticheta + comentariu final, trigger BEFORE care modifica NEW,
//       "$function$" in corp): aplicare, comportament, revenire = corpul VERBATIM, comportamentul vechi inapoi, reaplicare
//   t3  revenirea: refuzuri (fara migrare / fara marcaj / corp schimbat / trigger in plus), aplicare -> revenire = starea EXACTA de dinainte
//   t4  MUTANTI ai migrarii si ai revenirii (fiecare TREBUIE prins)
// Rulare (din radacina): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_pontaj_co_autogen_local.mjs
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { ROOT, citeste, caRunner, bazaF1c, aplicaMig as aplicaErp } from './portal_erp_baza.mjs'

const NUME = '20270309b_pontaj_co_autogen_fara_blocare', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const MIG = citeste(F_MIG), REV = citeste(F_REV)
const SCHELET = citeste('supabase/tests/20270309b_pontaj_co_autogen_schelet.sql')
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3,t4').split(',')
const ruleaza = s => SECTIUNI.includes(s)
let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }

// interpretorul: PYTHON din mediu, altfel python3 / py -3 / python (primul care e Python 3)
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

// ---- identitati sintetice ----
const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const P = { M: u(500), H: u(502), O: u(503), V: u(504) }   // M = manager de santier fara HR, H = HR editor, O = owner, V = HR viewer (nu e HR)
const DATE = `
INSERT INTO public.employees (id, name) VALUES (500, 'MANAGER SANTIER'), (501, 'MUNCITOR UNU'), (502, 'HR UNU'), (503, 'OWNER UNU'), (504, 'HR VIEWER');
INSERT INTO public.profiles (id, name, role, is_owner, employee_id) VALUES
  ('${P.M}', 'M', 'manager', false, 500), ('${P.H}', 'H', 'hr', false, 502), ('${P.O}', 'O', 'superadmin', true, 503), ('${P.V}', 'V', 'hr', false, 504);
INSERT INTO public.conturi_tip (auth_user_id, tip) VALUES ('${P.M}', 'erp'), ('${P.H}', 'erp'), ('${P.O}', 'erp'), ('${P.V}', 'erp');
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${P.H}', 'hr', 'editor'), ('${P.V}', 'hr', 'viewer'), ('${P.M}', 'pontaj', 'editor');`

async function baza(varianta = '') {
  const db = await bazaF1c(DATE)
  await aplicaErp(db)
  await db.exec(SCHELET)
  if (varianta) await db.exec(varianta)
  return db
}
// ca runnerul (tranzactie READ COMMITTED, marcaj legat de txid); prep = abaterea de stare pusa in ACEEASI tranzactie (se anuleaza la refuz)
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
void caRunner
const aplica = (db, text = MIG, o) => runner(db, NUME, text, o)
const revino = (db, text = REV, o) => runner(db, NUME_REV, text, o)
const eroare = async p => { try { await p; return null } catch (e) { return e.message } }
const val = async (db, sql, p) => { await db.exec('RESET ROLE'); const r = (await db.query(sql, p)).rows[0]; return r ? Object.values(r)[0] : undefined }

// o cerere ca un client PostgREST: rolul real + JWT (sub); uid NULL = fara JWT (service_role)
async function ca(db, uid, sql, rol = 'authenticated') {
  const note = []
  await db.exec('RESET ROLE')
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol};`)
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid || ''])
  await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [uid ? JSON.stringify({ sub: uid, role: rol }) : ''])
  try { await db.exec(sql, { onNotice: n => note.push(n.message) }); await db.exec('COMMIT'); return { ok: true, note } }
  catch (e) { await db.exec('ROLLBACK'); return { ok: false, cod: e.code, msg: e.message, note } }
}
const pontaj = (emp, zi, norma, notes = null) => `INSERT INTO public.pontaj_records (employee_id, date, norma, notes) VALUES (${emp}, '${zi}', '${norma}', ${notes === null ? 'NULL' : `'${notes}'`})`
const schimbaNorma = (emp, zi, norma) => `UPDATE public.pontaj_records SET norma = '${norma}' WHERE employee_id = ${emp} AND date = '${zi}'`
const rand = (db, emp, zi) => val(db, `SELECT coalesce((SELECT to_jsonb(p) - 'id' FROM public.pontaj_records p WHERE p.employee_id = $1 AND p.date = $2), 'null'::jsonb) AS r`, [emp, zi])
const cereri = async (db, emp, zi, stare = null) => Number(await val(db, `SELECT count(*) FROM public.hr_cereri_concediu c WHERE c.employee_id = $1 AND $2::date BETWEEN c.data_start AND c.data_sfarsit
  AND c.sursa = 'reconciliere' AND ($3::text IS NULL OR c.status = $3)`, [emp, zi, stare]))

// fotografia catalogului + datelor (revenirea = starea de dinainte; refuzurile nu schimba nimic)
const STARE = async db => val(db, `SELECT jsonb_build_object(
  'fn', (SELECT string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef, coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner),
         coalesce(p.proconfig::text, '-'), p.provolatile, p.procost, coalesce(obj_description(p.oid, 'pg_proc'), '-')), ',' ORDER BY p.oid::regprocedure::text)
         FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'oid', to_regprocedure('public.trg_pontaj_co_autogen()')::oid,
  'trg', (SELECT string_agg(x.k, ',' ORDER BY x.k) FROM (SELECT concat_ws(':', t.tgrelid::regclass::text || '.' || t.tgname, t.tgtype, t.tgenabled, t.tgfoid::regprocedure::text,
          pg_get_triggerdef(t.oid)) AS k FROM pg_trigger t WHERE NOT t.tgisinternal) x),
  'tab', (SELECT string_agg(c.relname || ':' || coalesce(c.relacl::text, '-'), ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  'pontaj', (SELECT md5(coalesce(string_agg(to_jsonb(p)::text, ',' ORDER BY p.id), '')) FROM public.pontaj_records p),
  'cereri', (SELECT md5(coalesce(string_agg(to_jsonb(c)::text, ',' ORDER BY c.id), '')) FROM public.hr_cereri_concediu c)) AS s`)
const diferente = (a, b) => Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => `${k}: ${String(a[k]).slice(0, 200)} != ${String(b[k]).slice(0, 200)}`)
const C0E = citeste('scripts/control_0e.sql')
const g0e = async db => { await db.exec('RESET ROLE'); return (await db.query(C0E)).rows.map(x => `${x.functie} | ${x.motive}`) }
const gErp = async db => val(db, `SELECT coalesce(array_to_string(public.fn_portal_porti_lipsa_erp(), ' ; '), 'NULL') AS g`)
const corp = db => val(db, `SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('public.trg_pontaj_co_autogen()')`)

// comportamentul DUPA migrare (asteptarile din brief); intoarce lista de abateri (goala = tot ce se cere)
async function verificaDupa(db, { inainte = false, before = false } = {}) {
  const ab = []
  const c = (cond, msg) => { if (!cond) ab.push(msg) }
  // 1. manager fara HR salveaza CO: pontaj salvat, fara cerere, NOTICE cu motivul refuzului
  let r = await ca(db, P.M, pontaj(501, '2026-12-14', 'CO', 'trimis'))
  c(r.ok, `non-HR CO: pontajul nu s-a salvat (${r.cod} ${r.msg})`)
  const rd = await rand(db, 501, '2026-12-14')
  c(rd && rd.norma === 'CO' && rd.notes === 'trimis', `non-HR CO: randul salvat nu e cel trimis (${JSON.stringify(rd)})`)
  c(await cereri(db, 501, '2026-12-14') === 0, 'non-HR CO: s-a generat totusi o cerere')
  c(r.note.some(x => /20270309b: cererea de concediu din pontaj nu s-a generat \(CONCEDIU_CREARE_REFUZATA\)/.test(x)), `non-HR CO: lipseste NOTICE-ul (${r.note.join(' | ').slice(0, 120)})`)
  // 2. HR viewer (nu e HR pentru concedii): la fel ca managerul
  r = await ca(db, P.V, pontaj(501, '2026-12-11', 'CO'))
  c(r.ok && await cereri(db, 501, '2026-12-11') === 0, `HR viewer CO: pontaj salvat fara cerere (${r.ok} ${r.msg || ''})`)
  // 3. HR editor: cererea se genereaza ca azi
  r = await ca(db, P.H, pontaj(501, '2026-12-15', 'CO', before ? 'hr' : null))
  c(r.ok && await cereri(db, 501, '2026-12-15', 'depusa') === 1, `HR CO: cererea nu s-a generat ca azi (${r.ok} ${r.msg || ''})`)
  if (before) {
    const rh = await rand(db, 501, '2026-12-15')
    c(rh && rh.notes === 'hr [CO]', `HR CO (trigger BEFORE): randul nu are modificarea trigger-ului (${JSON.stringify(rh)})`)
  }
  // 4. owner: ca azi
  r = await ca(db, P.O, pontaj(501, '2026-12-16', 'CO'))
  c(r.ok && await cereri(db, 501, '2026-12-16', 'depusa') === 1, `owner CO: cererea nu s-a generat ca azi (${r.ok} ${r.msg || ''})`)
  // 5. manager fara HR scoate CO-ul unei zile cu cerere: pontaj salvat, cererea ramane (anularea e refuzata de poarta)
  r = await ca(db, P.M, schimbaNorma(501, '2026-12-15', 'N'))
  c(r.ok && (await rand(db, 501, '2026-12-15'))?.norma === 'N', `non-HR scoate CO: pontajul nu s-a salvat (${r.cod} ${r.msg})`)
  c(await cereri(db, 501, '2026-12-15', 'depusa') === 1, 'non-HR scoate CO: cererea nu mai e depusa')
  c(r.note.some(x => /CONCEDIU_TRANZITIE_REFUZATA/.test(x)), 'non-HR scoate CO: lipseste NOTICE-ul cu refuzul anularii')
  // 6. HR scoate CO: cererea se anuleaza ca azi
  r = await ca(db, P.H, schimbaNorma(501, '2026-12-16', 'N'))
  c(r.ok && await cereri(db, 501, '2026-12-16', 'anulata') === 1, `HR scoate CO: cererea nu s-a anulat ca azi (${r.ok} ${r.msg || ''})`)
  // 7. alta eroare decat refuzul de drept (FK: angajat inexistent, cu HR) cade ca azi, pontajul nu se salveaza
  r = await ca(db, P.H, pontaj(999, '2026-12-14', 'CO'))
  c(!r.ok && r.cod === '23503' && (await rand(db, 999, '2026-12-14')) === null, `HR CO pe angajat inexistent: trebuia sa cada cu 23503 (${r.ok} ${r.cod})`)
  // 8. service_role (fara JWT): ca azi
  r = await ca(db, null, pontaj(501, '2026-12-17', 'CO'), 'service_role')
  c(r.ok && await cereri(db, 501, '2026-12-17', 'depusa') === 1, `service_role CO: cererea nu s-a generat (${r.ok} ${r.msg || ''})`)
  // 9. zi normala de la non-HR: nimic special
  r = await ca(db, P.M, pontaj(501, '2026-12-18', 'N'))
  c(r.ok && await cereri(db, 501, '2026-12-18') === 0, `non-HR zi normala (${r.ok} ${r.msg || ''})`)
  // 10. mai multe randuri CO intr-o salvare (ca ecranul de pontaj): toate salvate, nicio cerere
  r = await ca(db, P.M, `INSERT INTO public.pontaj_records (employee_id, date, norma) VALUES (501, '2026-12-21', 'CO'), (501, '2026-12-22', 'CO'), (500, '2026-12-21', 'N')`)
  c(r.ok && Number(await val(db, `SELECT count(*) FROM public.pontaj_records WHERE date IN ('2026-12-21', '2026-12-22')`)) === 3
    && await cereri(db, 501, '2026-12-21') === 0 && await cereri(db, 501, '2026-12-22') === 0, `non-HR multi-rand (${r.ok} ${r.msg || ''})`)
  // 10b. un 42501 cu text sensibil (sintetic) din corpul vechi: pontaj salvat, NOTICE-ul are DOAR textul constant, fara mesajul brut
  r = await ca(db, P.M, pontaj(501, '2026-12-23', 'N', 'sensibil-test'))
  c(r.ok && (await rand(db, 501, '2026-12-23'))?.notes === 'sensibil-test', `42501 cu text sensibil: pontajul nu s-a salvat (${r.cod} ${r.msg})`)
  c(r.note.some(x => /nu s-a generat \(alt refuz de drept\)/.test(x)) && !r.note.some(x => /CNP|1960101123456|POPESCU/.test(x)),
    `42501 cu text sensibil: NOTICE-ul nu e constant / scapa mesajul brut (${r.note.join(' | ').slice(0, 160)})`)
  // 11. consolidarea fara JWT (cron-ul) recupereaza zilele CO fara cerere (fixture-ul consolidarii citeste teste_fix.co_pontat; consolidarea
  //     reala citeste pontajul -> zilele CO din pontaj se copiaza intai acolo)
  await db.exec('RESET ROLE')
  await db.query(`SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)`)
  await db.exec(`INSERT INTO teste_fix.co_pontat (employee_id, zi) SELECT p.employee_id, p.date FROM public.pontaj_records p
    WHERE p.norma = 'CO' AND NOT EXISTS (SELECT 1 FROM teste_fix.co_pontat x WHERE x.employee_id = p.employee_id AND x.zi = p.date)`)
  await val(db, 'SELECT public.fn_concediu_consolidare(501, NULL)')
  c(await cereri(db, 501, '2026-12-14', 'depusa') === 1 && await cereri(db, 501, '2026-12-21', 'depusa') === 1, 'cron: cererile lipsa nu s-au generat')
  void inainte
  return ab
}
// comportamentul INAINTE (bug-ul): managerul fara HR nu poate salva CO; HR da
async function verificaInainte(db) {
  const ab = []
  const c = (cond, msg) => { if (!cond) ab.push(msg) }
  let r = await ca(db, P.M, pontaj(501, '2026-12-14', 'CO'))
  c(!r.ok && r.cod === '42501' && /CONCEDIU_CREARE_REFUZATA/.test(r.msg) && (await rand(db, 501, '2026-12-14')) === null,
    `inainte: non-HR CO trebuia refuzat cu 42501 CONCEDIU_CREARE_REFUZATA (${r.ok} ${r.cod} ${r.msg || ''})`)
  r = await ca(db, P.H, pontaj(501, '2026-12-20', 'CO'))
  c(r.ok && await cereri(db, 501, '2026-12-20', 'depusa') === 1, 'inainte: HR CO genereaza cererea')
  r = await ca(db, P.M, schimbaNorma(501, '2026-12-20', 'N'))
  c(!r.ok && r.cod === '42501' && (await rand(db, 501, '2026-12-20'))?.norma === 'CO', `inainte: non-HR scoate CO trebuia refuzat (${r.ok} ${r.cod})`)
  // curatenie: zilele folosite aici nu se mai folosesc dupa
  return ab
}

// ---- formele corpului vechi (t2) ----
const FIX = (corp, extra = '') => `CREATE OR REPLACE FUNCTION public.trg_pontaj_co_autogen() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$${corp}$fn$;${extra}`
const LOGICA = `  IF NEW.notes = 'sensibil-test' THEN
    RAISE EXCEPTION 'refuz cu date sensibile CNP 1960101123456 POPESCU' USING ERRCODE = '42501';
  END IF;
  IF NEW.norma = 'CO' AND (TG_OP = 'INSERT' OR OLD.norma IS DISTINCT FROM 'CO') THEN
    INSERT INTO teste_fix.co_pontat (employee_id, zi) VALUES (NEW.employee_id, NEW.date);
    PERFORM public.fn_concediu_consolidare(NEW.employee_id, NEW.date);
  ELSIF TG_OP = 'UPDATE' AND OLD.norma = 'CO' AND NEW.norma IS DISTINCT FROM 'CO' THEN
    DELETE FROM teste_fix.co_pontat p WHERE p.employee_id = OLD.employee_id AND p.zi = OLD.date;
    UPDATE public.hr_cereri_concediu c SET status = 'anulata', observatii = 'Ziua nu mai e CO in pontaj (fixture).'
     WHERE c.employee_id = OLD.employee_id AND c.sursa = 'reconciliere' AND c.status = 'depusa' AND OLD.date BETWEEN c.data_start AND c.data_sfarsit;
  END IF;
`
const VARIANTE = [
  ['fara DECLARE, fara ";" dupa END', FIX(`\nBEGIN\n${LOGICA}  RETURN NEW;\nEND`), {}],
  ['eticheta + comentariu dupa END', FIX(`<<corp>>\nDECLARE\n  v_n integer := 0;\nBEGIN\n${LOGICA}  RETURN NEW;\nEND corp -- sfarsit; cu punct si virgula in comentariu\n`), {}],
  ['";" + comentariu dupa END', FIX(`BEGIN\n${LOGICA}  RETURN NEW;\nEND; -- final\n`), {}],
  ['"$function$" in corp (delimitatorul se alege altfel)', FIX(`BEGIN\n  -- mentiune: $function$ si $functionx\n${LOGICA}  RETURN NEW;\nEND;`), {}],
  ['antet cu "$user" in search_path (r1 P3)', `CREATE OR REPLACE FUNCTION public.trg_pontaj_co_autogen() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = "$user", public, pg_temp AS $fn$BEGIN\n${LOGICA}  RETURN NEW;\nEND;$fn$;`, {}],
  ['trigger BEFORE care modifica NEW inainte de generare', FIX(`
BEGIN
  IF NEW.norma = 'CO' THEN
    NEW.notes := coalesce(NEW.notes, '') || ' [CO]';
  END IF;
${LOGICA}  RETURN NEW;
END;
`, `
DROP TRIGGER trg_pontaj_co_autogen_ins ON public.pontaj_records;
DROP TRIGGER trg_pontaj_co_autogen_upd ON public.pontaj_records;
CREATE TRIGGER trg_pontaj_co_autogen_ins BEFORE INSERT ON public.pontaj_records FOR EACH ROW EXECUTE FUNCTION public.trg_pontaj_co_autogen();
CREATE TRIGGER trg_pontaj_co_autogen_upd BEFORE UPDATE ON public.pontaj_records FOR EACH ROW EXECUTE FUNCTION public.trg_pontaj_co_autogen();`), { before: true }],
]
// in varianta BEFORE, managerul trebuie sa vada randul EXACT cum l-a trimis (fara " [CO]" adaugat de trigger inainte de refuz)
// r1 P2 (Jakarinos): un corp vechi care foloseste un nume co403_* ca nume de coloana; invelit fara gardă, plpgsql.variable_conflict = error
// il face ambiguu (42702) -> preflight-ul trebuie sa-l refuze
const COLIZIUNE = FIX(`\nBEGIN\n  SELECT co403_mesaj INTO NEW.notes FROM (VALUES ('pastrat'::text)) AS s(co403_mesaj);\n${LOGICA}  RETURN NEW;\nEND;\n`)

// ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
if (ruleaza('t0')) {
  console.log('t0. validatorul runnerului, refuzurile preflight, aplicarea')
  for (const f of [F_MIG, F_REV]) {
    const v = validator(join(ROOT, f))
    ok(v.ok && /^OK \d+ /.test(v.out), `${f} trece validatorul runnerului: ${v.out.slice(0, 200)}`)
  }
  for (const [f, text] of [[F_MIG, MIG], [F_REV, REV]]) {
    // eslint-disable-next-line no-control-regex
    ok(!/[^\x09\x0a\x20-\x7e]/.test(text), `${f}: doar ASCII`)
  }
  const db = await baza()
  const s0 = await STARE(db)
  ok(/garda start invalida/.test(await eroare(aplica(db, MIG, { marcaj: false })) || ''), 'fara marcajul runnerului = refuz')
  const ABATERI = [
    ['functia devenita INVOKER', 'ALTER FUNCTION public.trg_pontaj_co_autogen() SECURITY INVOKER', /nu e trigger-ul plpgsql DEFINER/],
    ['un al treilea trigger pe functie', 'CREATE TRIGGER trg_strain AFTER DELETE ON public.pontaj_records FOR EACH ROW EXECUTE FUNCTION public.trg_pontaj_co_autogen()', /nu e folosita exact/],
    ['trigger-ul de UPDATE scos', 'DROP TRIGGER trg_pontaj_co_autogen_upd ON public.pontaj_records', /nu e folosita exact/],
    ['optiune de compilator la inceputul corpului', FIX('#variable_conflict use_column\nBEGIN\n  RETURN NEW;\nEND'), /optiuni de compilator/],
    ['coliziune de nume cu blocul exterior (r1 P2, exemplul Jakarinos)', COLIZIUNE, /foloseste deja identificatori co403/],
    ['coliziune scrisa cu majuscule / citata', FIX('BEGIN\n  PERFORM 1 FROM (VALUES (1)) AS s("CO403_Mesaj");\n  RETURN NEW;\nEND'), /foloseste deja identificatori co403/],
    ['un trigger dezactivat', 'ALTER TABLE public.pontaj_records DISABLE TRIGGER trg_pontaj_co_autogen_ins', /nu e folosita exact/],
    ['functia lipsa', 'DROP TRIGGER trg_pontaj_co_autogen_ins ON public.pontaj_records; DROP TRIGGER trg_pontaj_co_autogen_upd ON public.pontaj_records; DROP FUNCTION public.trg_pontaj_co_autogen()', /lipsesc pontaj_records \/ trg_pontaj_co_autogen/],
  ]
  for (const [et, prep, re] of ABATERI) {
    const e = await eroare(aplica(db, MIG, { prep }))
    ok(re.test(e || ''), `preflight: ${et} = refuz (${(e || 'TRECE').slice(0, 110)})`)
  }
  ok(diferente(s0, await STARE(db)).length === 0, 'dupa refuzuri: starea identica (nimic schimbat)')
  let j = null
  try { j = await aplica(db) } catch (e) { console.log('     ' + e.message) }
  ok(Array.isArray(j) && j.some(x => /invelita \(terminatia blocului interior: fara ;\)/.test(x)), `aplicarea ca runnerul (${(j || []).filter(x => /20270309b/.test(x)).join(' | ')})`)
  ok(/deja invelita/.test(await eroare(aplica(db)) || ''), 'a doua aplicare = refuz')
  await db.close()
}

if (ruleaza('t1')) {
  console.log('t1. comportamentul pe fixture-ul standard (INAINTE / DUPA), atributele, portile')
  const db = await baza()
  const ab0 = await verificaInainte(db)
  ok(ab0.length === 0, 'INAINTE: bug-ul se reproduce (non-HR CO = 42501 CONCEDIU_CREARE_REFUZATA, pontaj nesalvat; HR merge)' + (ab0.length ? ' - ' + ab0.join(' | ') : ''))
  const atr = () => val(db, `SELECT concat_ws('|', p.oid, pg_get_userbyid(p.proowner), p.prosecdef, coalesce(p.proconfig::text, '-'), p.provolatile, p.procost,
    coalesce(p.proacl::text, '-'), coalesce(obj_description(p.oid, 'pg_proc'), '-')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.trg_pontaj_co_autogen()')`)
  const a0 = await atr(), z0 = await g0e(db), e0 = await gErp(db), c0 = await corp(db)
  await aplica(db)
  ok(await atr() === a0 && /\|postgres\|t\|\{"search_path=public, pg_temp"\}\|/.test(a0), `atributele functiei neschimbate (OID, proprietar, DEFINER, search_path, ACL, comentariu): ${a0.slice(0, 120)}`)
  const c1 = await corp(db)
  ok(c1.includes(c0) && c1.split(c0).length === 2, 'corpul vechi apare VERBATIM o singura data in corpul nou')
  const z1 = await g0e(db)
  ok(JSON.stringify(z1) === JSON.stringify(z0) && !z1.some(x => /trg_pontaj_co_autogen/.test(x)), `GATE 0e neschimbata (${z0.length} -> ${z1.length} randuri)`)
  ok(await gErp(db) === e0, `poarta ERP a portalului neschimbata (${String(e0).slice(0, 80)})`)
  const ab = await verificaDupa(db)
  ok(ab.length === 0, 'DUPA: non-HR / HR viewer -> pontaj salvat fara cerere (+NOTICE); HR / owner / service_role -> ca azi; anularea HR ca azi; FK cade ca azi; multi-rand; cron recupereaza'
    + (ab.length ? ' - ' + ab.join(' | ') : ''))
  await db.close()
}

if (ruleaza('t2')) {
  console.log('t2. forme diferite ale corpului vechi: aplicare, comportament, revenire VERBATIM, reaplicare')
  for (const [nume, sql, opt] of VARIANTE) {
    const db = await baza(sql)
    const c0 = await corp(db), s0 = await STARE(db)
    let e = await eroare(aplica(db))
    ok(e === null, `[${nume}] aplicarea` + (e ? ': ' + e.slice(0, 150) : ''))
    if (e) { await db.close(); continue }
    const ab = await verificaDupa(db, opt)
    ok(ab.length === 0, `[${nume}] comportamentul cerut` + (ab.length ? ' - ' + ab.join(' | ') : ''))
    e = await eroare(revino(db))
    ok(e === null && await corp(db) === c0, `[${nume}] revenirea repune corpul VERBATIM` + (e ? ': ' + e.slice(0, 150) : ''))
    const s1 = await STARE(db)
    const d = diferente({ ...s0, pontaj: 0, cereri: 0 }, { ...s1, pontaj: 0, cereri: 0 })
    ok(d.length === 0, `[${nume}] dupa revenire: catalogul identic cu cel de dinainte` + (d.length ? ' - ' + d.join(' | ').slice(0, 400) : ''))
    const r = await ca(db, P.M, pontaj(501, '2026-12-28', 'CO'))
    ok(!r.ok && r.cod === '42501', `[${nume}] dupa revenire: comportamentul vechi (non-HR CO = 42501)`)
    e = await eroare(aplica(db))
    const r2 = await ca(db, P.M, pontaj(501, '2026-12-29', 'CO'))
    ok(e === null && r2.ok, `[${nume}] reaplicarea dupa revenire` + (e ? ': ' + e.slice(0, 120) : ''))
    await db.close()
  }
}

if (ruleaza('t3')) {
  console.log('t3. revenirea: refuzuri, starea EXACTA de dinainte')
  {
    const db = await baza()
    ok(/nu are antetul pus de migrare/.test(await eroare(revino(db)) || ''), 'revenirea pe o baza fara migrare = refuz')
    await db.close()
  }
  const db = await baza()
  const s0 = await STARE(db)
  await aplica(db)
  ok(/garda start invalida/.test(await eroare(revino(db, REV, { marcaj: false })) || ''), 'revenirea fara marcaj = refuz')
  const c1 = await corp(db)
  const DRIFT = [
    ['corpul schimbat dupa migrare (in blocul interior)', FIX(c1.replace("'Ziua nu mai e CO in pontaj (fixture).'", "'schimbat'")), /blocul interior nu mai e corpul vechi/],
    ['antetul schimbat dupa migrare', FIX(c1.replace('co403_rand_initial := NEW;', 'co403_rand_initial := NEW; -- x')), /nu are antetul pus de migrare/],
    ['un trigger in plus pe functie', 'CREATE TRIGGER trg_strain AFTER DELETE ON public.pontaj_records FOR EACH ROW EXECUTE FUNCTION public.trg_pontaj_co_autogen()', /trigger-ele .* difera de cele de la aplicare/],
    ['functia devenita INVOKER', 'ALTER FUNCTION public.trg_pontaj_co_autogen() SECURITY INVOKER', /atributele .* difera de cele de la aplicare/],
    // r1 P2 (Jakarinos): deriva fata de APLICARE, nu fata de inceputul revenirii
    ['un trigger dezactivat dupa aplicare', 'ALTER TABLE public.pontaj_records DISABLE TRIGGER trg_pontaj_co_autogen_ins', /trigger-ele .* difera de cele de la aplicare/],
    ['definitia unui trigger schimbata sub acelasi nume', 'DROP TRIGGER trg_pontaj_co_autogen_upd ON public.pontaj_records; CREATE TRIGGER trg_pontaj_co_autogen_upd AFTER UPDATE OF norma ON public.pontaj_records FOR EACH ROW EXECUTE FUNCTION public.trg_pontaj_co_autogen()', /trigger-ele .* difera de cele de la aplicare/],
    ['search_path schimbat', 'ALTER FUNCTION public.trg_pontaj_co_autogen() SET search_path = public', /atributele .* difera de cele de la aplicare/],
    ['ACL schimbat', 'REVOKE EXECUTE ON FUNCTION public.trg_pontaj_co_autogen() FROM anon', /atributele .* difera de cele de la aplicare/],
    ['comentariu schimbat', "COMMENT ON FUNCTION public.trg_pontaj_co_autogen() IS 'alt comentariu'", /atributele .* difera de cele de la aplicare/],
  ]
  for (const [et, prep, re] of DRIFT) {
    const e = await eroare(revino(db, REV, { prep }))
    ok(re.test(e || ''), `revenire: ${et} = refuz (${(e || 'TRECE').slice(0, 110)})`)
  }
  let jr = null
  try { jr = await revino(db) } catch (e) { console.log('     ' + e.message) }
  const d = diferente(s0, await STARE(db))
  ok(Array.isArray(jr) && d.length === 0, 'aplicare -> revenire = starea EXACTA de dinainte (functii, OID, trigger-e, drepturi, date)' + (d.length ? ' - ' + d.join(' | ').slice(0, 600) : ''))
  ok(/nu are antetul pus de migrare/.test(await eroare(revino(db)) || ''), 'a doua revenire = refuz')
  await db.close()
}

if (ruleaza('t4')) {
  console.log('t4. MUTANTI (fiecare trebuie prins de comportament / postconditii / revenire)')
  const inloc = (text, din, in_) => {
    const n = text.split(din).length - 1
    if (n < 1) throw new Error('mutantul nu gaseste: ' + din.slice(0, 80))
    return text.split(din).join(in_)
  }
  const MUT = [
    ['prinde ORICE eroare (WHEN OTHERS)', 'EXCEPTION WHEN insufficient_privilege THEN', 'EXCEPTION WHEN OTHERS THEN', ''],
    ['prinde alta clasa (unique_violation) = nu repara nimic', 'EXCEPTION WHEN insufficient_privilege THEN', 'EXCEPTION WHEN unique_violation THEN', ''],
    ['intoarce NEW modificat de corpul vechi', 'RETURN co403_rand_initial;', 'RETURN NEW;', 'BEFORE'],
    ['intoarce NULL (randul nu se mai salveaza)', 'RETURN co403_rand_initial;', 'RETURN NULL;', 'BEFORE'],
  ]
  for (const [nume, din, in_, var_] of MUT) {
    const text = inloc(MIG, din, in_)
    const v = var_ ? VARIANTE.find(x => x[2].before) : null
    const db = await baza(v ? v[1] : '')
    let ab
    try { await aplica(db, text); ab = await verificaDupa(db, v ? v[2] : {}) } catch (e) { ab = ['refuzat la aplicare: ' + e.message.slice(0, 120)] }
    ok(ab.length > 0, `mutantul „${nume}” e prins: ${ab.join(' | ').slice(0, 170) || 'NIMIC'}`)
    await db.close()
  }
  // postconditia: corpul vechi alterat la invelire (o litera) -> refuz la aplicare
  {
    const text = inloc(MIG, 'v_nou := v_antet || v_src || v_term || v_coada;', "v_nou := v_antet || replace(v_src, 'fixture', 'fixturE') || v_term || v_coada;")
    const db = await baza()
    const e = await eroare(aplica(db, text))
    ok(/corpul vechi nu e VERBATIM/.test(e || ''), `mutantul „corp vechi alterat la invelire” e prins (${(e || 'TRECE').slice(0, 90)})`)
    await db.close()
  }
  // postconditia: atributele (search_path pierdut la reconstruire) -> refuz
  {
    const text = inloc(MIG, "EXECUTE v_cap || v_tag_nou || v_nou || v_tag_nou;", "EXECUTE replace(v_cap, 'SET search_path', 'SET work_mem TO ''4MB''' || chr(10) || ' SET search_path') || v_tag_nou || v_nou || v_tag_nou;")
    const db = await baza()
    const e = await eroare(aplica(db, text))
    ok(/atributele \/ trigger-ele trg_pontaj_co_autogen\(\) s-au schimbat/.test(e || ''), `mutantul „configuratie schimbata la reconstruire” e prins (${(e || 'TRECE').slice(0, 90)})`)
    await db.close()
  }
  // r1 P2: NOTICE cu mesajul brut -> proba cu text sensibil
  {
    const text = inloc(MIG, "THEN co403_mesaj ELSE ''alt refuz de drept'' END", "THEN co403_mesaj ELSE co403_mesaj END")
    const db = await baza()
    let ab
    try { await aplica(db, text); ab = await verificaDupa(db) } catch (e) { ab = ['refuzat la aplicare: ' + e.message.slice(0, 120)] }
    ok(ab.some(x => /text sensibil/.test(x)), `mutantul „NOTICE cu mesajul brut” e prins: ${ab.join(' | ').slice(0, 170) || 'NIMIC'}`)
    await db.close()
  }
  // r1 P2: fara garda de coliziune -> corpul cu co403_mesaj ca nume de coloana se invelește si cade la executie (42702)
  {
    const text = inloc(MIG, "IF strpos(lower(v_src), 'co403') > 0 THEN", 'IF false THEN')
    const db = await baza(COLIZIUNE)
    let ab
    try { await aplica(db, text); ab = await verificaDupa(db) } catch (e) { ab = ['refuzat la aplicare: ' + e.message.slice(0, 120)] }
    ok(ab.length > 0 && !/^refuzat la aplicare/.test(ab[0]), `mutantul „fara garda de coliziune” e prins (corpul invelit cade): ${ab.join(' | ').slice(0, 170) || 'NIMIC'}`)
    await db.close()
  }
  // r1 P2: revenirea fara comparatia atributelor cu aplicarea -> accepta un search_path schimbat dupa aplicare
  {
    const text = inloc(REV, 'IS DISTINCT FROM v_ma THEN', 'IS DISTINCT FROM v_ma AND false THEN')
    const db = await baza()
    await aplica(db)
    const eReal = await eroare(revino(db, REV, { prep: 'ALTER FUNCTION public.trg_pontaj_co_autogen() SET search_path = public' }))
    const e = await eroare(revino(db, text, { prep: 'ALTER FUNCTION public.trg_pontaj_co_autogen() SET search_path = public' }))
    // fara verificarea din pre, postconditia revenirii (atributele de dupa = amprenta de la aplicare) refuza tot
    ok(/difera de cele de la aplicare/.test(eReal || '') && /revenire post: atributele/.test(e || ''),
      `mutantul revenirii „fara comparatia cu aplicarea” e prins de postconditie (real: ${(eReal || 'TRECE').slice(0, 60)}; mutant: ${(e || 'TRECE').slice(0, 60)})`)
    await db.close()
  }
  // revenirea care nu repune nimic -> postconditia revenirii
  {
    const text = inloc(REV, 'EXECUTE v_cap || v_tag_v || v_vechi || v_tag_v;', 'NULL;')
    const db = await baza()
    await aplica(db)
    const e = await eroare(revino(db, text))
    ok(/corpul repus nu e cel vechi/.test(e || ''), `mutantul revenirii „nu repune corpul” e prins (${(e || 'TRECE').slice(0, 90)})`)
    await db.close()
  }
  // revenirea care repune corpul cu un caracter in plus (terminatia ";" gresita) -> postconditia revenirii (amprenta)
  {
    const text = inloc(REV, "v_vechi := left(v_corp, length(v_corp) - length(chr(10) || c_coada));", "v_vechi := left(v_corp, length(v_corp) - length(chr(10) || c_coada)) || ' ';")
    const db = await baza()
    await aplica(db)
    const e = await eroare(revino(db, text))
    ok(/amprenta corpului repus/.test(e || ''), `mutantul revenirii „corp repus cu un caracter in plus” e prins (${(e || 'TRECE').slice(0, 90)})`)
    await db.close()
  }
}

console.log(esec ? `\nESEC: ${esec} verificari picate (${nrOk} ok)` : `\nTOTUL OK (${nrOk} verificari)`)
process.exit(esec ? 1 : 0)
