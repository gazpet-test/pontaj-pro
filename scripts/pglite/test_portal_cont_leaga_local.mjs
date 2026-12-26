// Proba LOCALA a migrarii 20270317a (legarea contului teren dupa createUser) pe PGlite 0.4.x - NU atinge nicio baza reala.
// Ordinea REALA GoTrue (fapt de productie, 26.12.2026): INSERT in auth.users FARA app_metadata (doar provider-ul), apoi UPDATE
// raw_app_meta_data in aceeasi tranzactie, ca supabase_auth_admin, cu trigger-ul REAL on_auth_user_created -> handle_new_user (VERBATIM 20261119a).
// Apoi RPC-ul nou in contextul REAL PostgREST cu cheia service_role (session_user = authenticator, SET ROLE service_role, claims role
// service_role), cu trigger-ele REALE de pe profiles (20260930j + 20260929c, VERBATIM) si fn_portal_cont_finalizeaza VERBATIM (19a).
// Asteptarile vin din sursa independenta: starea scrisa de ramura teren a lui handle_new_user (acelasi trigger, INSERT cu metadatele deja
// puse = ce presupuneau testele vechi), nu din functia testata. Simplificari declarate: fn_cont_candidati_angajat = 0 candidati (ca fixture-ul
// 1b); portile E1..poze = poarta pozelor stub (poarta co e VERBATIM); PGlite ruleaza ca superuser (functiile DEFINER sunt ale lui postgres).
// Sectiuni: t0 runner + preflight, t1 drepturi, t2 ordinea GoTrue + legare + finalizare + paritate, t3 refuzuri fara urme, t4 poarta,
// t5 revenire, t6 mutanti de cod.
// Rulare (din radacina): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_portal_cont_leaga_local.mjs
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { citeste, valori, corp, amprenta } from '../portal/leaga_amprente.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIR = existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT
const { PGlite } = await import(pathToFileURL(join(DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const NUME = '20270317a_portal_cont_leaga'
const MIG = citeste(`supabase/migrations/${NUME}.sql`)
const REV = citeste(`supabase/revenire/${NUME}_ROLLBACK.sql`)
const felie = (txt, de, pana) => {
  const a = txt.indexOf(de), b = txt.indexOf(pana, a + de.length)
  if (a < 0 || b < 0) throw new Error('extragere esuata: ' + de)
  return txt.slice(a, b)
}
const M18 = citeste('supabase/migrations/20261118a_portal_teren_identitate.sql')
const M19 = citeste('supabase/migrations/20261119a_portal_teren_provisioning.sql')
const M29C = citeste('supabase/migrations/20260929c_conturi_legare_automata.sql')
const M30J = citeste('supabase/migrations/20260930j_sec_f2_profiles_uid_null.sql')
const M09C = citeste('supabase/migrations/20270309c_pontaj_co_autogen_b.sql')
const AUDIT_18A = felie(M18, 'CREATE FUNCTION public.fn_conturi_tip_audit', 'CREATE FUNCTION public.fn_teren_eligibil')
// hook-ul de token si eligibilitatea teren, VERBATIM din 18a (cine primeste token dupa legare / cu modul acordat)
const TEREN_ELIG = felie(M18, 'CREATE FUNCTION public.fn_teren_eligibil', 'CREATE FUNCTION public.fn_portal_uid()')
const HOOK = felie(M18, 'CREATE FUNCTION public.fn_auth_token_hook', '-- Lista celor 21')
const AUDIT_19A = felie(M19, 'CREATE FUNCTION public.fn_portal_provisioning_audit', 'CREATE TRIGGER portal_provisioning_audit')
const ELIGIBIL = felie(M19, 'CREATE FUNCTION public.fn_portal_angajat_eligibil', 'DO $elig_manifest$')
const PREG_FIN = felie(M19, 'CREATE FUNCTION public.fn_portal_cont_pregateste', 'CREATE FUNCTION public.fn_cont_aproba_erp')
const APROBA = felie(M19, 'CREATE FUNCTION public.fn_cont_aproba_erp', 'CREATE FUNCTION public.fn_portal_revoca_la_plecare')
const HANDLE = felie(M19, 'CREATE OR REPLACE FUNCTION public.handle_new_user()', '-- r9 (P1-01) / r10: PUNCTUL UNIC')
const IDENT = felie(M29C, 'CREATE OR REPLACE FUNCTION public.fn_identitate_claims', 'CREATE OR REPLACE FUNCTION public.fn_nume_cuvinte')
const NOTIF = felie(M29C, 'CREATE OR REPLACE FUNCTION public.fn_cont_notifica_owneri', '-- A.3 handle_new_user')
const LEGATURA = felie(M29C, 'CREATE OR REPLACE FUNCTION public.fn_profiles_protectie_legatura', '-- A.5')
const PROFILE4 = felie(M30J, 'CREATE OR REPLACE FUNCTION public.prevent_role_escalation()', 'DO $post$')
const POARTA_CO = felie(M09C, 'CREATE FUNCTION public.fn_portal_porti_lipsa_co', '-- --- 3. Drepturile')

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const HR = u(1), CHEIE = u(900), CHEIE2 = u(901), CONT = u(500), CONT2 = u(501)
const EMAIL = 'miloi.portal.test@teren.gazpet.ro' // = calculul real din fn_portal_cont_pregateste: prenumele, apoi numele de familie

const SCHELET = `
SET check_function_bodies = off;
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE teren NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS; CREATE ROLE supabase_auth_admin NOLOGIN;
CREATE ROLE authenticator NOINHERIT NOLOGIN; GRANT anon, authenticated, service_role, teren TO authenticator;
CREATE SCHEMA auth AUTHORIZATION supabase_auth_admin; GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, teren, postgres;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $f$;
GRANT EXECUTE ON FUNCTION auth.uid() TO PUBLIC;
-- auth.users: coloanele folosite + indexul unic pe email (GoTrue)
CREATE TABLE auth.users (id uuid PRIMARY KEY, email varchar(255), raw_app_meta_data jsonb, raw_user_meta_data jsonb, created_at timestamptz DEFAULT now(),
  last_sign_in_at timestamptz, banned_until timestamptz, email_confirmed_at timestamptz, instance_id uuid, aud varchar(255), role varchar(255), updated_at timestamptz);
ALTER TABLE auth.users OWNER TO supabase_auth_admin;
CREATE UNIQUE INDEX users_email_partial_key ON auth.users (email);
CREATE TABLE auth.sessions (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, created_at timestamptz DEFAULT now());
CREATE TABLE auth.refresh_tokens (id bigserial PRIMARY KEY, token varchar(255), user_id varchar(255), revoked boolean, session_id uuid);
ALTER TABLE auth.sessions OWNER TO supabase_auth_admin; ALTER TABLE auth.refresh_tokens OWNER TO supabase_auth_admin;
GRANT SELECT, UPDATE ON auth.users TO postgres; GRANT SELECT ON auth.sessions, auth.refresh_tokens TO postgres;
CREATE TABLE public.employees (id integer PRIMARY KEY, name text NOT NULL, active boolean DEFAULT true, termination_date date);
CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, email text, name text, role text,
  is_owner boolean NOT NULL DEFAULT false, employee_id bigint REFERENCES public.employees(id), department text, tip_cont text,
  can_access_salarii boolean DEFAULT false, can_access_personal_data boolean DEFAULT false, can_access_pontaj_brut boolean DEFAULT false,
  can_modify_employees boolean DEFAULT false, can_manage_contracts boolean DEFAULT false, can_access_diurne boolean DEFAULT false,
  can_access_financiar boolean DEFAULT false,
  CONSTRAINT profiles_role_chk CHECK (role IN ('superadmin','admin_logistica','manager_santier','sef_echipa','contabilitate','hr','gestionar','magazioner','teren','in_asteptare')));
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.user_module_access (id serial PRIMARY KEY, profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE, module text NOT NULL, access_level text);
CREATE TABLE public.notifications (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, profile_id uuid, type text, modul text, title text, message text,
  link_to text, read_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.conturi_inchideri_jurnal (id bigserial PRIMARY KEY, profile_id uuid NOT NULL, restaurat_la timestamptz);
CREATE TABLE public.conturi_tip (auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, tip text NOT NULL CHECK (tip IN ('erp','teren','neaprobat')),
  sursa text NOT NULL CHECK (sursa ~ '[^[:space:]]'), clasificat_de uuid, clasificat_la timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.conturi_tip_jurnal (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, auth_user_id uuid NOT NULL,
  operatie text NOT NULL CHECK (operatie IN ('INSERT','UPDATE','DELETE')), vechi jsonb, nou jsonb, autor uuid, rol_sesiune text NOT NULL,
  la timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE public.portal_provisioning (provisioning_id uuid PRIMARY KEY, employee_id integer NOT NULL REFERENCES public.employees(id),
  email_calculat text NOT NULL UNIQUE CHECK (email_calculat ~ '^[a-z0-9]+([.][a-z0-9]+)*@teren[.]gazpet[.]ro$'),
  stare text NOT NULL CHECK (stare IN ('rezervat','creat','finalizat','anulat')), cerut_de uuid NOT NULL, cerut_la timestamptz NOT NULL DEFAULT clock_timestamp(),
  payload_sha256 bytea NOT NULL CHECK (octet_length(payload_sha256)=32), auth_user_id uuid UNIQUE REFERENCES auth.users(id),
  CHECK ((stare='rezervat' AND auth_user_id IS NULL) OR stare='anulat' OR (stare IN ('creat','finalizat') AND auth_user_id IS NOT NULL)));
CREATE UNIQUE INDEX portal_provisioning_employee_deschis ON public.portal_provisioning(employee_id) WHERE stare IN ('rezervat','creat');
CREATE TABLE public.conturi_teren (auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE, employee_id integer UNIQUE REFERENCES public.employees(id),
  stare text NOT NULL CHECK (stare IN ('in_creare','activ','revocat')),
  provisioning_id uuid UNIQUE REFERENCES public.portal_provisioning(provisioning_id), creat_la timestamptz DEFAULT now(), revocat_la timestamptz, revocat_motiv text);
CREATE TABLE public.portal_provisioning_jurnal (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, tabela text NOT NULL, operatie text NOT NULL,
  vechi jsonb, nou jsonb, autor uuid, rol_sesiune text NOT NULL, la timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE public.conturi_tip ENABLE ROW LEVEL SECURITY; ALTER TABLE public.conturi_teren ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_provisioning ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role, teren;
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
REVOKE ALL ON public.conturi_tip, public.conturi_teren, public.conturi_tip_jurnal, public.portal_provisioning, public.portal_provisioning_jurnal
  FROM PUBLIC, anon, authenticated, service_role, teren;
CREATE FUNCTION public.fn_cont_candidati_angajat(text) RETURNS TABLE(employee_id integer, employee_name text, metoda text, profil_legat uuid)
  LANGUAGE sql SET search_path TO 'public','pg_temp' AS $$ SELECT NULL::integer, NULL::text, NULL::text, NULL::uuid WHERE false $$;
${AUDIT_18A}
CREATE TRIGGER conturi_tip_audit AFTER INSERT OR UPDATE OR DELETE ON public.conturi_tip FOR EACH ROW EXECUTE FUNCTION public.fn_conturi_tip_audit();
CREATE TRIGGER conturi_jurnal_imuabil BEFORE UPDATE OR DELETE OR TRUNCATE ON public.conturi_tip_jurnal FOR EACH STATEMENT EXECUTE FUNCTION public.fn_conturi_jurnal_imuabil();
${AUDIT_19A}
CREATE TRIGGER portal_provisioning_audit AFTER INSERT OR UPDATE OR DELETE ON public.portal_provisioning FOR EACH ROW EXECUTE FUNCTION public.fn_portal_provisioning_audit();
CREATE TRIGGER portal_conturi_teren_audit AFTER INSERT OR UPDATE OR DELETE ON public.conturi_teren FOR EACH ROW EXECUTE FUNCTION public.fn_portal_provisioning_audit();
CREATE TRIGGER portal_provisioning_jurnal_imuabil BEFORE UPDATE OR DELETE OR TRUNCATE ON public.portal_provisioning_jurnal FOR EACH STATEMENT EXECUTE FUNCTION public.fn_conturi_jurnal_imuabil();
${TEREN_ELIG}
${HOOK}
GRANT SELECT ON public.conturi_tip TO supabase_auth_admin;
CREATE POLICY conturi_tip_hook ON public.conturi_tip FOR SELECT TO supabase_auth_admin USING (auth_user_id IS NOT NULL);
${ELIGIBIL}
${PREG_FIN}
${APROBA}
${IDENT}
${NOTIF}
${LEGATURA}
${PROFILE4}
CREATE TRIGGER prevent_role_escalation_trigger BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION prevent_role_escalation();
CREATE TRIGGER trg_profiles_campuri_owner_only BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION fn_profiles_campuri_owner_only();
CREATE TRIGGER trg_enforce_owner_only_salary_flags BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION enforce_owner_only_salary_flags();
CREATE TRIGGER trg_protect_can_access_pontaj_brut BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION protect_can_access_pontaj_brut();
${HANDLE}
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated, service_role, teren;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
-- portile de dedesubt (E1..poze) = stub determinist; poarta co VERBATIM (amprenta verificata de preflight); poarta 1b = stub
CREATE FUNCTION public.fn_portal_porti_lipsa_poze() RETURNS text[] LANGUAGE sql STABLE AS $$ SELECT ARRAY['stub poze']::text[] $$;
CREATE FUNCTION public.fn_portal_porti_lipsa_1b() RETURNS text[] LANGUAGE sql STABLE AS $$ SELECT '{}'::text[] $$;
${POARTA_CO}
REVOKE ALL ON FUNCTION public.fn_portal_porti_lipsa_co() FROM PUBLIC, anon, authenticated, service_role, teren;
RESET check_function_bodies;
-- datele: owner-ul HR (rezerva), fisa de test (ca fisa 194) si inca doua fise
INSERT INTO auth.users(id, email, raw_app_meta_data) VALUES ('${HR}', 'owner@gazpet.ro', '{"provider":"email"}');
UPDATE public.profiles SET role = 'superadmin', is_owner = true WHERE id = '${HR}';
UPDATE public.conturi_tip SET tip = 'erp', sursa = 'proba' WHERE auth_user_id = '${HR}';
INSERT INTO public.employees(id, name) VALUES (194, 'TEST MILOI PORTAL'), (195, 'ALT ANGAJAT'), (196, 'AL TREILEA OM');
`

const runner = async (db, nume, text) => {
  try {
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);\n${text}\nCOMMIT;`)
    return { ok: true }
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja inchisa */ } return { ok: false, err: e.message } }
}
const aplica = (db, t = MIG) => runner(db, NUME, t)
const revino = (db, t = REV) => runner(db, NUME + '_ROLLBACK', t)
async function baza() { const db = await PGlite.create(); await db.exec(SCHELET); return db }

// rezervarea: fn_portal_cont_pregateste REAL (19a), cu JWT-ul owner-ului
async function rezerva(db, emp = 194, cheie = CHEIE) {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claims', '{"role":"authenticated","sub":"${HR}"}', false);`)
  try { return (await db.query(`SELECT public.fn_portal_cont_pregateste(${emp}, '${cheie}') AS r`)).rows[0].r }
  finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '', false);`) }
}
// GoTrue admin createUser, ordinea REALA: INSERT fara app_metadata (doar provider-ul), apoi UPDATE cu metadatele, o tranzactie, ca supabase_auth_admin
async function gotrue(db, { id = CONT, email = EMAIL, meta, faraUpdate = false, inainte = false } = {}) {
  const md = JSON.stringify(meta)
  await db.exec('SET SESSION AUTHORIZATION supabase_auth_admin')
  try {
    if (inainte) { // ce presupuneau testele vechi: metadatele deja in INSERT
      await db.exec(`INSERT INTO auth.users(id, email, raw_app_meta_data, email_confirmed_at) VALUES ('${id}', '${email}', '${JSON.stringify({ provider: 'email', providers: ['email'], ...meta })}', now())`)
      return
    }
    await db.exec(`BEGIN;
      INSERT INTO auth.users(id, email, raw_app_meta_data, raw_user_meta_data, email_confirmed_at) VALUES ('${id}', '${email}', '{"provider":"email","providers":["email"]}', '{}', now());
      ${faraUpdate ? '' : `UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data || '${md}'::jsonb WHERE id = '${id}';`}
      COMMIT;`)
  } finally { await db.exec('SET SESSION AUTHORIZATION postgres') }
}
const metaOk = (emp = 194, pid = CHEIE) => ({ tip_cont: 'teren', employee_id: String(emp), provisioning_id: pid })
// apel ca edge-ul: PostgREST cu cheia service_role (conexiunea authenticator, SET ROLE service_role, claims role service_role)
async function caServiciu(db, sql) {
  await db.exec(`SET SESSION AUTHORIZATION authenticator; SET ROLE service_role; SELECT set_config('request.jwt.claims', '{"role":"service_role","iss":"supabase"}', false);`)
  try { return { rows: (await db.query(sql)).rows } } catch (e) { return { err: e.message, code: e.code } }
  finally { await db.exec(`RESET ROLE; SET SESSION AUTHORIZATION postgres; SELECT set_config('request.jwt.claims', '', false);`) }
}
async function caRol(db, rol, sql, sub = HR) {
  await db.exec(`SET SESSION AUTHORIZATION authenticator; SET ROLE ${rol}; SELECT set_config('request.jwt.claims', '{"role":"${rol}","sub":"${sub}"}', false);`)
  try { return { rows: (await db.query(sql)).rows } } catch (e) { return { err: e.message, code: e.code } }
  finally { await db.exec(`RESET ROLE; SET SESSION AUTHORIZATION postgres; SELECT set_config('request.jwt.claims', '', false);`) }
}
// hook-ul de token REAL, apelat ca GoTrue (sesiunea supabase_auth_admin), pe un eveniment cu rolul cerut de client
async function hook(db, id = CONT) {
  await db.exec('SET SESSION AUTHORIZATION supabase_auth_admin')
  try { return (await db.query(`SELECT public.fn_auth_token_hook(jsonb_build_object('user_id', '${id}', 'claims', jsonb_build_object('role', 'authenticated', 'sub', '${id}'))) AS h`)).rows[0].h }
  finally { await db.exec('SET SESSION AUTHORIZATION postgres') }
}
const leaga = (db, pid = CHEIE) => caServiciu(db, `SELECT public.fn_portal_cont_leaga('${pid}') AS r`)
const finalizeaza = (db, pid = CHEIE) => caServiciu(db, `SELECT public.fn_portal_cont_finalizeaza('${pid}') AS r`)
// fotografia completa a tabelelor atinse (inclusiv jurnalele): "fara urme" = identica
const poza = async db => (await db.query(`SELECT jsonb_build_object(
  'users', (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM auth.users x), 'profiles', (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM public.profiles x),
  'tip', (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.auth_user_id) FROM public.conturi_tip x), 'teren', (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.auth_user_id) FROM public.conturi_teren x),
  'prov', (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.provisioning_id) FROM public.portal_provisioning x),
  'jt', (SELECT count(*) FROM public.conturi_tip_jurnal), 'jp', (SELECT count(*) FROM public.portal_provisioning_jurnal),
  'notif', (SELECT count(*) FROM public.notifications), 'uma', (SELECT count(*) FROM public.user_module_access)) AS p`)).rows[0].p
// starea contului, fara marcaje de timp si chei generate: comparabila intre cele doua cai
const stare = async (db, id = CONT, pid = CHEIE) => (await db.query(`SELECT jsonb_build_object(
  'tip', (SELECT jsonb_build_object('tip', tip, 'sursa', sursa, 'clasificat_de', clasificat_de) FROM public.conturi_tip WHERE auth_user_id = '${id}'),
  'teren', (SELECT jsonb_build_object('employee_id', employee_id, 'stare', stare, 'provisioning_id', provisioning_id, 'are_creat_la', creat_la IS NOT NULL)
            FROM public.conturi_teren WHERE auth_user_id = '${id}'),
  'profil', (SELECT to_jsonb(p) - 'id' FROM public.profiles p WHERE id = '${id}'),
  'prov', (SELECT jsonb_build_object('stare', stare, 'auth_user_id', auth_user_id) FROM public.portal_provisioning WHERE provisioning_id = '${pid}'),
  'uma', (SELECT count(*) FROM public.user_module_access WHERE profile_id = '${id}')) AS s`)).rows[0].s

console.log('t0 runner + preflight')
{
  const v = valori()
  ok(MIG.includes(`'${v.handle_19a}'`) && MIG.includes(`'${v.finalizeaza_19a}'`) && MIG.includes(`'${v.poarta_co}'`) && MIG.includes(`'${v.leaga}'`),
    'constantele migrarii = amprentele recalculate din fisiere')
  ok(REV.includes(`'${v.leaga}'`) && REV.includes(`'${v.poarta_leaga}'`), 'constantele revenirii = amprentele recalculate din migrare')
  const db = await baza()
  const cat = async (f, sig) => (await db.query(`SELECT md5(replace(prosrc, chr(13), '')) AS m FROM pg_proc WHERE oid = to_regprocedure('${sig}')`)).rows[0]?.m
  ok(await cat(db, 'public.handle_new_user()') === v.handle_19a && await cat(db, 'public.fn_portal_cont_finalizeaza(uuid)') === v.finalizeaza_19a
    && await cat(db, 'public.fn_portal_porti_lipsa_co()') === v.poarta_co, 'catalogul probei are corpurile VERBATIM (aceleasi md5 ca preflight-ul)')
  ok(!(await runner(db, 'alt_nume', MIG)).ok, 'fara marcajul corect = refuz (garda)')
  await db.exec(`CREATE OR REPLACE FUNCTION public.fn_portal_porti_lipsa_co() RETURNS text[] LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $fn$ BEGIN RETURN '{}'; END $fn$`)
  const a1 = await aplica(db)
  ok(!a1.ok && /poarta co nu e cea revizuita/.test(a1.err), 'poarta co schimbata = refuz, nimic schimbat')
  const db2 = await baza()
  await db2.exec(HANDLE.replace("'cont_nou_e1_1b'", "'cont_nou_x'"))
  const a2 = await aplica(db2)
  ok(!a2.ok && /nu sunt in forma 20261119a/.test(a2.err), 'handle_new_user schimbat = refuz (RPC-ul depinde de ramura ERP exacta)')
  ok((await db2.query("SELECT to_regprocedure('public.fn_portal_cont_leaga(uuid)') IS NULL AS n")).rows[0].n, '... si functia nu exista')
  const db3 = await baza()
  ok((await aplica(db3)).ok, 'aplicare prin runner')
  const a3 = await aplica(db3)
  ok(!a3.ok && /exista deja/.test(a3.err), 'a doua aplicare = refuz')
}

const db = await baza()
await aplica(db)
console.log('t1 drepturi')
{
  for (const rol of ['anon', 'authenticated', 'teren']) {
    const r = await caRol(db, rol, `SELECT public.fn_portal_cont_leaga('${CHEIE}')`)
    ok(r.code === '42501' && /permission denied/.test(r.err), `${rol} nu poate executa (chiar cu sub de owner)`)
  }
  const pg = await db.query(`SELECT public.fn_portal_cont_leaga('${CHEIE}')`).then(() => ({}), e => ({ err: e.message }))
  ok(/PORTAL_ACCESS_DENIED/.test(pg.err || ''), 'conexiune directa fara rolul service_role = PORTAL_ACCESS_DENIED (poarta din corp)')
  const acl = (await db.query("SELECT proacl::text AS a, prosecdef, proconfig FROM pg_proc WHERE oid = 'public.fn_portal_cont_leaga(uuid)'::regprocedure")).rows[0]
  ok(acl.a === '{postgres=X/postgres,service_role=X/postgres}' && acl.prosecdef && egal(acl.proconfig, ['search_path=public, pg_temp']),
    'ACL exact {postgres, service_role}, DEFINER, search_path fix')
  ok(egal((await db.query('SELECT public.fn_portal_porti_lipsa_leaga() AS v')).rows[0].v, (await db.query('SELECT public.fn_portal_porti_lipsa_co() AS v')).rows[0].v),
    'poarta leaga = poarta co (functia noua acceptata exact)')
}

console.log('t2 ordinea REALA GoTrue -> legare -> finalizare')
let STARE_CORECTA
{
  // sursa independenta: ramura teren a lui handle_new_user (metadatele deja in INSERT), apoi finalizarea reala
  const ref = await baza(); await aplica(ref)
  await rezerva(ref)
  await gotrue(ref, { meta: metaOk(), inainte: true })
  const sr = await stare(ref)
  ok(sr.prov.stare === 'creat' && sr.tip.tip === 'teren', 'referinta: cu metadatele in INSERT, trigger-ul leaga contul (ce presupuneau testele vechi)')
  const fr = await finalizeaza(ref)
  ok(fr.rows?.[0].r.stare === 'finalizat', 'referinta: finalizarea reala reuseste')
  STARE_CORECTA = await stare(ref)

  const r0 = await rezerva(db)
  ok(r0.stare === 'rezervat' && r0.email === EMAIL, 'rezervarea reala: emailul calculat din numele fisei')
  const p0 = await poza(db)
  const n0 = await leaga(db)
  ok(n0.code === 'PT404' && /PORTAL_LINK_NO_ACCOUNT/.test(n0.err), 'inainte de crearea contului: PT404 (niciun cont), nimic scris')
  ok(egal(await poza(db), p0), '... fara urme')
  await gotrue(db, { meta: metaOk() })
  const s1 = await stare(db)
  ok(s1.tip.tip === 'neaprobat' && s1.tip.sursa === 'cont_nou_e1_1b' && s1.profil.role === 'in_asteptare' && s1.teren === null && s1.prov.stare === 'rezervat',
    'BUG REPRODUS: ordinea GoTrue -> ramura ERP (neaprobat / in_asteptare / fara conturi_teren / rezervat), ca fisa 194 pe productie')
  const fz = await finalizeaza(db)
  ok(/PORTAL_FINALIZE_INVALID/.test(fz.err || ''), 'finalizarea singura refuza contul nelegat (de aici 503 in edge)')
  const l1 = await leaga(db)
  ok(l1.rows?.[0].r.stare === 'creat' && l1.rows[0].r.auth_user_id === CONT, 'fn_portal_cont_leaga (ca service_role prin PostgREST): creat')
  const s2 = await stare(db)
  ok(s2.tip.tip === 'teren' && s2.tip.sursa === 'provisioning_e1_1b' && s2.tip.clasificat_de === HR && s2.teren.stare === 'in_creare'
    && s2.profil.role === 'teren' && s2.profil.employee_id === 194 && s2.profil.name === 'TEST MILOI PORTAL', 'starea ramurii teren (clasificare, cont, profil)')
  const jt = (await db.query(`SELECT operatie, vechi->>'tip' AS v, nou->>'tip' AS n, rol_sesiune FROM public.conturi_tip_jurnal WHERE auth_user_id = '${CONT}' ORDER BY id`)).rows
  ok(egal(jt.map(x => [x.operatie, x.v, x.n]), [['INSERT', null, 'neaprobat'], ['UPDATE', 'neaprobat', 'teren']]) && jt[1].rol_sesiune === 'authenticator',
    'jurnalul pastreaza trecerea neaprobat -> teren (cine: conexiunea PostgREST)')
  const p1 = await poza(db)
  const l2 = await leaga(db)
  ok(l2.rows?.[0].r.stare === 'creat' && egal(await poza(db), p1), 'a doua legare (cerere dubla / raspuns pierdut) = idempotent, nimic scris')
  const f1 = await finalizeaza(db)
  ok(f1.rows?.[0].r.stare === 'finalizat', 'fn_portal_cont_finalizeaza (NESCHIMBATA) reuseste dupa legare')
  const sf = await stare(db)
  ok(egal(sf, STARE_CORECTA), 'stare finala = EXACT starea caii cu metadatele in INSERT (tip, cont teren, profil complet, rezervare)')
  if (!egal(sf, STARE_CORECTA)) console.log('     ', JSON.stringify(sf), '\n      vs', JSON.stringify(STARE_CORECTA))
  const p2 = await poza(db)
  const l3 = await leaga(db)
  ok(l3.rows?.[0].r.stare === 'finalizat' && egal(await poza(db), p2), 'legare dupa finalizare = idempotent (finalizat), nimic scris')
  const ap = await caRol(db, 'authenticated', `SELECT public.fn_cont_aproba_erp('${CONT}', 'hr')`)
  ok(/PORTAL_TARGET_CLASSIFIED/.test(ap.err || ''), 'contul legat nu mai poate fi aprobat ca ERP')
  ok((await hook(db)).claims?.role === 'teren', 'hook-ul REAL (18a) dupa finalizare: token cu rolul teren (niciodata authenticated)')
}

console.log('t2b modul acordat DUPA legare (fereastra pe care SHARE nu o poate inchide): fara niciun acces')
{
  const d = await baza(); await aplica(d); await rezerva(d); await gotrue(d, { meta: metaOk() })
  ok((await hook(d)).error?.http_code === 403, 'inainte de legare (neaprobat): hook-ul nu emite token')
  ok((await leaga(d)).rows?.[0].r.stare === 'creat', 'legare')
  ok((await hook(d)).error?.http_code === 403, 'legat, nefinalizat (in_creare): hook-ul nu emite token')
  await d.exec(`INSERT INTO public.user_module_access(profile_id, module) VALUES ('${CONT}', 'hr')`)
  ok(/PORTAL_FINALIZE_INVALID/.test((await finalizeaza(d)).err || ''), 'modul acordat intre legare si finalizare: finalizarea refuza')
  ok((await hook(d)).error?.http_code === 403, '... si hook-ul nu emite niciun token (contul ramane fara acces pana se scoate modulul)')
  const r2 = await leaga(d)
  ok(r2.rows?.[0].r.stare === 'creat', 'reluarea: legarea raspunde idempotent creat; edge-ul vede finalizarea refuzata (503, nimic dat)')
}

console.log('t3 refuzuri fara urme (mutanti de date)')
// fiecare: baza noua, rezervare reala, pregatire, apoi legarea trebuie refuzata cu codul asteptat si fara nicio schimbare
const CAZURI = [
  ['metadate lipsa (fara UPDATE-ul GoTrue)', async d => gotrue(d, { meta: {}, faraUpdate: true }), 'PT409'],
  ['tip_cont diferit', async d => gotrue(d, { meta: { ...metaOk(), tip_cont: 'erp' } }), 'PT409'],
  ['alt angajat in metadate', async d => gotrue(d, { meta: metaOk(195) }), 'PT409'],
  ['alt provisioning_id in metadate', async d => gotrue(d, { meta: metaOk(194, CHEIE2) }), 'PT409'],
  ['employee_id numeric (nu sir, ca in edge)', async d => gotrue(d, { meta: { ...metaOk(), employee_id: 194 } }), 'PT409'],
  ['alt email (contul nu e al rezervarii)', async d => gotrue(d, { email: 'alt.om@teren.gazpet.ro', meta: metaOk() }), 'PT404'],
  ['cont ERP real neaprobat cu emailul rezervarii (fara metadate teren)', async d => gotrue(d, { meta: { provider: 'email' } }), 'PT409'],
  ['cont aprobat ERP intre timp', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`UPDATE public.conturi_tip SET tip = 'erp', sursa = 'aprobare_owner_e1_1b' WHERE auth_user_id = '${CONT}'`) }, 'PT409'],
  ['clasificare din reconciliere (alta sursa)', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`UPDATE public.conturi_tip SET sursa = 'reconciliere_e1_1b' WHERE auth_user_id = '${CONT}'`) }, 'PT409'],
  ['cont cu module', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`INSERT INTO public.user_module_access(profile_id, module) VALUES ('${CONT}', 'hr')`) }, 'PT409'],
  ['profil owner', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`ALTER TABLE public.profiles DISABLE TRIGGER USER; UPDATE public.profiles SET is_owner = true WHERE id = '${CONT}'; ALTER TABLE public.profiles ENABLE TRIGGER USER`) }, 'PT409'],
  ['profil cu alt rol', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`ALTER TABLE public.profiles DISABLE TRIGGER USER; UPDATE public.profiles SET role = 'hr' WHERE id = '${CONT}'; ALTER TABLE public.profiles ENABLE TRIGGER USER`) }, 'PT409'],
  ['profil cu drept de salarii (can_*)', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`ALTER TABLE public.profiles DISABLE TRIGGER USER; UPDATE public.profiles SET can_access_salarii = true WHERE id = '${CONT}'; ALTER TABLE public.profiles ENABLE TRIGGER USER`) }, 'PT409'],
  ['profil marcat tip_cont', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`ALTER TABLE public.profiles DISABLE TRIGGER USER; UPDATE public.profiles SET tip_cont = 'test' WHERE id = '${CONT}'; ALTER TABLE public.profiles ENABLE TRIGGER USER`) }, 'PT409'],
  ['cont cu sesiune', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`INSERT INTO auth.sessions(id, user_id) VALUES ('${u(700)}', '${CONT}')`) }, 'PT409'],
  ['cont cu token de reimprospatare', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`INSERT INTO auth.refresh_tokens(token, user_id, revoked) VALUES ('x', '${CONT}', true)`) }, 'PT409'],
  ['cont suspendat', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`UPDATE auth.users SET banned_until = now() + interval '1 day' WHERE id = '${CONT}'`) }, 'PT409'],
  ['cont deja logat', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`UPDATE auth.users SET last_sign_in_at = now() WHERE id = '${CONT}'`) }, 'PT409'],
  ['cont inchis (jurnal de inchidere)', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`INSERT INTO public.conturi_inchideri_jurnal(profile_id) VALUES ('${CONT}')`) }, 'PT409'],
  ['doua conturi cu acelasi email (litere diferite)', async d => { await gotrue(d, { meta: metaOk() }); await gotrue(d, { id: CONT2, email: EMAIL.toUpperCase(), meta: metaOk() }) }, 'PT409'],
  ['fisa inactiva', async d => { await gotrue(d, { meta: metaOk() }); await d.exec('UPDATE public.employees SET active = false WHERE id = 194') }, 'PT409'],
  ['fisa are deja profil ERP', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`ALTER TABLE public.profiles DISABLE TRIGGER USER; UPDATE public.profiles SET employee_id = 194 WHERE id = '${HR}'; ALTER TABLE public.profiles ENABLE TRIGGER USER`) }, 'PT409'],
  ['rezervare anulata', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`UPDATE public.portal_provisioning SET stare = 'anulat' WHERE provisioning_id = '${CHEIE}'`) }, 'PT409'],
  ['rezervare inexistenta', async d => { await gotrue(d, { meta: metaOk() }); await d.exec(`SELECT 1`) }, 'PT409', CHEIE2]
]
for (const [nume, pregateste, cod, pid] of CAZURI) {
  const d = await baza(); await aplica(d); await rezerva(d)
  await pregateste(d)
  const inainte = await poza(d)
  const r = await leaga(d, pid || CHEIE)
  ok(r.code === cod && egal(await poza(d), inainte), `${nume}: ${cod} fara urme (${r.err ? r.err.slice(0, 50) : 'REUSIT'})`)
}

console.log('t4 poarta leaga')
{
  const d = await baza(); await aplica(d)
  const co = (await d.query('SELECT public.fn_portal_porti_lipsa_co() AS v')).rows[0].v
  const pl = async () => (await d.query('SELECT public.fn_portal_porti_lipsa_leaga() AS v')).rows[0].v
  ok(egal(await pl(), co), 'verde relativ (= poarta co)')
  await d.exec("GRANT EXECUTE ON FUNCTION public.fn_portal_cont_leaga(uuid) TO authenticated")
  ok((await pl()).includes('leaga functie:public.fn_portal_cont_leaga(uuid)'), 'EXECUTE pentru authenticated = rosu')
  await d.exec("REVOKE EXECUTE ON FUNCTION public.fn_portal_cont_leaga(uuid) FROM authenticated; GRANT EXECUTE ON FUNCTION public.fn_portal_cont_leaga(uuid) TO service_role WITH GRANT OPTION")
  ok((await pl()).includes('leaga functie:public.fn_portal_cont_leaga(uuid)'), 'service_role cu optiune de transmitere = rosu')
  await d.exec("REVOKE ALL ON FUNCTION public.fn_portal_cont_leaga(uuid) FROM service_role; GRANT EXECUTE ON FUNCTION public.fn_portal_cont_leaga(uuid) TO service_role")
  ok(egal(await pl(), co), 'reparat = verde')
  await d.exec("ALTER FUNCTION public.fn_portal_cont_leaga(uuid) SECURITY INVOKER")
  ok((await pl()).includes('leaga amprenta:public.fn_portal_cont_leaga(uuid)'), 'INVOKER in loc de DEFINER = rosu (amprenta)')
  const d2 = await baza(); await aplica(d2)
  const corp = MIG.slice(MIG.indexOf('CREATE FUNCTION public.fn_portal_cont_leaga'), MIG.indexOf('-- --- 2. Poarta leaga'))
  await d2.exec(corp.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION').replace("OR u.last_sign_in_at IS NOT NULL", ''))
  ok((await d2.query('SELECT public.fn_portal_porti_lipsa_leaga() AS v')).rows[0].v.includes('leaga amprenta:public.fn_portal_cont_leaga(uuid)'), 'corp schimbat = rosu')
  await d2.exec("GRANT EXECUTE ON FUNCTION public.fn_portal_porti_lipsa_leaga() TO PUBLIC")
  ok((await d2.query('SELECT public.fn_portal_porti_lipsa_leaga() AS v')).rows[0].v.includes('leaga functie:public.fn_portal_porti_lipsa_leaga()'), 'poarta executabila de PUBLIC = rosu')
  const t = (await d.query("SELECT has_function_privilege('teren', 'public.fn_portal_cont_leaga(uuid)', 'EXECUTE') AS t")).rows[0].t
  ok(t === false, 'teren nu are EXECUTE (functia nu intra in poarta E1 "functie:")')
}

console.log('t5 revenire')
{
  const d = await baza(); await aplica(d)
  await rezerva(d); await gotrue(d, { meta: metaOk() }); await leaga(d)
  const s = await stare(d)
  ok((await revino(d)).ok, 'revenire')
  ok((await d.query("SELECT to_regprocedure('public.fn_portal_cont_leaga(uuid)') IS NULL AND to_regprocedure('public.fn_portal_porti_lipsa_leaga()') IS NULL AS n")).rows[0].n, 'functiile sterse')
  ok(egal(await stare(d), s), 'contul legat ramane neatins')
  ok(!(await revino(d)).ok, 'a doua revenire = refuz')
  ok((await aplica(d)).ok, 'reaplicare dupa revenire')
  const DERIVE = [
    ['EXECUTE authenticated in plus', 'GRANT EXECUTE ON FUNCTION public.fn_portal_cont_leaga(uuid) TO authenticated'],
    ['service_role scos', 'REVOKE EXECUTE ON FUNCTION public.fn_portal_cont_leaga(uuid) FROM service_role'],
    ['corp schimbat', "COMMENT ON FUNCTION public.fn_portal_cont_leaga(uuid) IS 'x'; ALTER FUNCTION public.fn_portal_cont_leaga(uuid) SECURITY INVOKER"],
    ['poarta DEFINER', 'ALTER FUNCTION public.fn_portal_porti_lipsa_leaga() SECURITY DEFINER'],
    ['poarta executabila de service_role', 'GRANT EXECUTE ON FUNCTION public.fn_portal_porti_lipsa_leaga() TO service_role']
  ]
  for (const [nume, sql] of DERIVE) {
    const x = await baza(); await aplica(x); await x.exec(sql)
    const r = await revino(x)
    const ramane = (await x.query("SELECT to_regprocedure('public.fn_portal_cont_leaga(uuid)') IS NOT NULL AS e")).rows[0].e
    ok(!r.ok && /nu sunt cele livrate/.test(r.err) && ramane, `deriva (${nume}) = revenirea refuza, functiile raman`)
  }
}

console.log('t6 mutanti de cod (fiecare trebuie prins de aplicare sau de scenariile t2 / t3)')
const MUTANTI = [
  ['fara poarta service_role', s => s.replace("IF session_user <> 'service_role' AND current_setting('role', true) IS DISTINCT FROM 'service_role' THEN\n    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED'", "IF false THEN\n    RAISE EXCEPTION 'PORTAL_ACCESS_DENIED'")],
  ['fara verificarea tip_cont', s => s.replace("OR u.raw_app_meta_data -> 'tip_cont' IS DISTINCT FROM to_jsonb('teren'::text)", '')],
  ['employee_id comparat ca text (->>)', s => s.replace("OR u.raw_app_meta_data -> 'employee_id' IS DISTINCT FROM to_jsonb(r.employee_id::text)", "OR u.raw_app_meta_data ->> 'employee_id' IS DISTINCT FROM r.employee_id::text")],
  ['fara verificarea provisioning_id', s => s.replace("OR u.raw_app_meta_data -> 'provisioning_id' IS DISTINCT FROM to_jsonb(r.provisioning_id::text)", '')],
  ['fara verificarea logarii', s => s.replace('OR u.last_sign_in_at IS NOT NULL', '')],
  ['fara verificarea sursei', s => s.replace("OR t.sursa IS DISTINCT FROM 'cont_nou_e1_1b' OR t.clasificat_de IS NOT NULL", '').replace("AND sursa = 'cont_nou_e1_1b' AND clasificat_de IS NULL;", ';')],
  ['fara verificarea modulelor', s => s.replace('OR EXISTS (SELECT 1 FROM public.user_module_access a WHERE a.profile_id = u.id)\n     OR EXISTS (SELECT 1 FROM public.conturi_inchideri_jurnal', 'OR EXISTS (SELECT 1 FROM public.conturi_inchideri_jurnal')],
  ['fara verificarea sesiunilor', s => s.replace('OR EXISTS (SELECT 1 FROM auth.sessions s WHERE s.user_id = u.id)\n     OR EXISTS (SELECT 1 FROM auth.refresh_tokens rt WHERE rt.user_id = u.id::text)', '')],
  ['fara verificarea drepturilor can_*', s => s.replace("OR EXISTS (SELECT 1 FROM jsonb_each(p.j) f WHERE f.key LIKE 'can\\_%' AND f.value IS DISTINCT FROM 'false'::jsonb AND f.value IS DISTINCT FROM 'null'::jsonb)", '')],
  ['fara verificarea jurnalului de inchidere', s => s.replace('OR EXISTS (SELECT 1 FROM public.conturi_inchideri_jurnal j WHERE j.profile_id = u.id)', '')],
  ['cautare cu prima potrivire (LIMIT 1)', s => s.replace('IF cardinality(v_ids) <> 1 THEN', 'IF false THEN')],
  ['fara eligibilitatea fisei', s => s.replace('IF public.fn_portal_angajat_eligibil(v_emp) IS NOT TRUE\n     OR EXISTS', 'IF EXISTS')],
  ['rezervarea anulata acceptata', s => s.replace("IF r.stare IS DISTINCT FROM 'rezervat' OR r.auth_user_id IS NOT NULL THEN", 'IF false THEN').replace("WHERE provisioning_id = r.provisioning_id AND stare = 'rezervat' AND auth_user_id IS NULL;", 'WHERE provisioning_id = r.provisioning_id;')],
  ['alta sursa scrisa (nu provisioning_e1_1b)', s => s.replace("sursa = 'provisioning_e1_1b'", "sursa = 'leaga'")],
  ['clasificat_de neschimbat', s => s.replace('clasificat_de = r.cerut_de, ', '')],
  ['EXECUTE si pentru authenticated', s => s.replace('GRANT EXECUTE ON FUNCTION public.fn_portal_cont_leaga(uuid) TO service_role;', 'GRANT EXECUTE ON FUNCTION public.fn_portal_cont_leaga(uuid) TO service_role, authenticated;')]
]
async function scenariiPrind(t) {
  const d = await baza()
  const a = await aplica(d, t)
  if (!a.ok) return 'aplicare refuzata'
  if (!(await caRol(d, 'authenticated', `SELECT public.fn_portal_cont_leaga('${CHEIE}')`)).err) return 'authenticated executa'
  const dir = await d.query(`SELECT public.fn_portal_cont_leaga('${CHEIE}')`).then(() => ({}), e => ({ err: e.message }))
  if (!/PORTAL_ACCESS_DENIED/.test(dir.err || '')) return 'fara rol service_role trece'
  for (const [, pregateste, cod, pid] of CAZURI) {
    const x = await baza(); await aplica(x, t); await rezerva(x); await pregateste(x)
    const inainte = await poza(x)
    const r = await leaga(x, pid || CHEIE)
    if (r.code !== cod || !egal(await poza(x), inainte)) return 'refuz ratat'
  }
  const y = await baza(); await aplica(y, t); await rezerva(y); await gotrue(y, { meta: metaOk() })
  await leaga(y); await finalizeaza(y)
  if (!egal(await stare(y), STARE_CORECTA)) return 'stare finala diferita'
  return null
}
for (const [nume, f] of MUTANTI) {
  let t = f(MIG)
  if (t === MIG) { ok(false, `mutant ${nume}: inlocuirea nu s-a aplicat`); continue }
  // autorul mutantului recalculeaza si amprenta (altfel postconditia l-ar opri trivial): se testeaza COMPORTAMENTUL
  t = t.split(`'${valori().leaga}'`).join(`'${amprenta(corp(t, 'public.fn_portal_cont_leaga('), true)}'`)
  const prins = await scenariiPrind(t)
  // GRANT-ul e in afara corpului: acolo postconditia migrarii e chiar garda (aplicare refuzata = prins)
  ok(/EXECUTE/.test(nume) ? prins !== null : (prins !== null && prins !== 'aplicare refuzata'), `mutant ${nume}: prins (${prins})`)
}
ok((await scenariiPrind(MIG)) === null, 'migrarea nemodificata trece toate scenariile (martor)')

console.log('t7 scriptul de clona (supabase/tests) rulat aici: ambele moduri, fara urme, refuzuri si mutanti')
{
  const CLONA = citeste(`supabase/tests/${NUME}_clona.sql`)
  const BRUT = (await import('node:fs')).readFileSync(join(ROOT, `supabase/tests/${NUME}_clona.sql`))
  ok(!BRUT.includes(13) && BRUT.every(o => o < 128), 'scriptul de clona: ASCII (fara BOM), fara CR')
  const ruleaza = async d => {
    const note = []
    try { await d.exec(CLONA.replace(/^\\set .*$/m, ''), { onNotice: n => note.push(n.message) }); return { note } }
    catch (e) { await d.exec('ROLLBACK').catch(() => {}); return { err: e.message, note } }
  }
  const gata = r => !r.err && r.note.some(n => n.startsWith('PROBA_20270317a_GATA'))
  // modul "reluare": contul ramas blocat ca fisa 194 pe productie
  const a = await baza(); await aplica(a); await rezerva(a); await gotrue(a, { meta: metaOk() })
  const pa = await poza(a)
  const ra = await ruleaza(a)
  ok(gata(ra) && ra.note.some(n => /blocajul real/.test(n)), `clona, modul reluare: trece (${ra.err || ra.note.length + ' randuri'})`)
  ok(egal(await poza(a), pa), 'clona, modul reluare: ROLLBACK, nicio urma')
  // modul "sintetic": clona fara blocaj -> rezervare reala + ordinea GoTrue facute de script
  const b = await baza(); await aplica(b)
  const pb = await poza(b)
  const rb = await ruleaza(b)
  ok(gata(rb) && rb.note.some(n => /ordinea GoTrue/.test(n)), `clona, modul sintetic: trece (${rb.err || rb.note.length + ' randuri'})`)
  ok(egal(await poza(b), pb), 'clona, modul sintetic: ROLLBACK, nicio urma')
  const c = await baza()
  ok(/nu e aplicata/.test((await ruleaza(c)).err || ''), 'clona fara migrare = oprire cu mesaj clar')
  const e = await baza(); await aplica(e); await rezerva(e); await gotrue(e, { meta: metaOk() }); await leaga(e)
  ok(/deja cont teren legat/.test((await ruleaza(e)).err || ''), 'cont deja legat = oprire (proba nu dovedeste nimic acolo)')
  const g = await baza(); await aplica(g); await rezerva(g); await gotrue(g, { meta: metaOk(195) })
  ok(/nu e in starea gresita/.test((await ruleaza(g)).err || ''), 'cont cu alte metadate = oprire inainte de orice proba')
  for (const nume of ['fara verificarea logarii', 'fara verificarea sursei', 'alta sursa scrisa (nu provisioning_e1_1b)', 'clasificat_de neschimbat']) {
    let t = MUTANTI.find(m => m[0] === nume)[1](MIG)
    t = t.split(`'${valori().leaga}'`).join(`'${amprenta(corp(t, 'public.fn_portal_cont_leaga('), true)}'`)
    const x = await baza(); const ax = await aplica(x, t)
    const rx = ax.ok ? await ruleaza(x) : { err: 'aplicare refuzata' }
    ok(!gata(rx) && ax.ok, `clona prinde mutantul ${nume} (${(rx.err || '').slice(0, 70)})`)
  }
}

console.log(`\n${nrOk} OK, ${esec} NU`)
process.exit(esec ? 1 : 0)
