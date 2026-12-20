// Baza comuna a probelor locale F1c (portal angajat: login B + conturi): PGlite 0.4.x (PostgreSQL 17.5) cu pgcrypto, NU atinge nicio baza reala.
// Pornește de la aceeasi baza ca F1a (scripts/pglite/portal_f1a_baza.mjs: postgres NOSUPERUSER, rolurile Supabase, drepturile implicite,
// scheletul din dump-ul clonei 177, poarta E1 verbatim, securizarea REALA 20270304a), aplica 20270305a (F1a) prin runner si adauga:
//   * pgcrypto in schema extensions (ca pe Supabase), auth.jwt() cu corpul de productie (md5 pe pg_get_functiondef = ancora din 20261119a),
//   * un pg_cron FALS (cron.job + schedule / alter_job / unschedule) - pe productie e extensia reala,
//   * supabase/tests/20270306b_portal_f1c_schelet.sql: coloanele PII din employees (data_nasterii, cnp), portal_provisioning (forma 19a)
//     si fn_portal_cont_pregateste VERBATIM din 20261119a (pentru paritatea dreptului de creare).
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ROOT, citeste, caRunner, SECURIZARE_REALA } from './portal_f1a_baza.mjs'

const PGLITE_DIR = process.env.PGLITE_DIR ? process.env.PGLITE_DIR
  : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const { pgcrypto } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/contrib/pgcrypto.js')).href)

export { ROOT, citeste, caRunner }
export const NUME_F1A = '20270305a_portal_f1a_concediu_observatii'
export const MIG_F1A = citeste(`supabase/migrations/${NUME_F1A}.sql`)
export const NUME = '20270306b_portal_f1c_login_conturi', NUME_REV = NUME + '_ROLLBACK'
export const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
export const MIG = citeste(F_MIG), REV = citeste(F_REV)
export const SCHELET_F1A = citeste('supabase/tests/20270305a_portal_f1a_schelet.sql')
export const SCHELET_F1C = citeste('supabase/tests/20270306b_portal_f1c_schelet.sql')
const F_SEC = 'supabase/migrations/20270304a_hr_cereri_concediu_securizare.sql'
if (!SECURIZARE_REALA) throw new Error('portal_f1c_baza: lipseste securizarea reala 20270304a')

// auth.jwt(): corpul de productie (spatiul de dupa "select" conteaza pentru amprenta; scris cu fromCharCode, nu in fisier)
const SP = String.fromCharCode(32)
export const AUTH_JWT = 'CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $f$\n  select' + SP + '\n    coalesce(\n'
  + "        nullif(current_setting('request.jwt.claim', true), ''),\n        nullif(current_setting('request.jwt.claims', true), '')\n    )::jsonb\n$f$"

const BOOT = ['CREATE ROLE cp_boot SUPERUSER', 'SET SESSION AUTHORIZATION cp_boot', 'ALTER ROLE postgres RENAME TO supabase_admin',
  'SET SESSION AUTHORIZATION supabase_admin', 'DROP ROLE cp_boot', 'CREATE ROLE postgres LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB BYPASSRLS',
  "DO $g$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $g$", 'GRANT ALL ON SCHEMA public TO postgres',
  'CREATE ROLE anon NOLOGIN NOINHERIT', 'CREATE ROLE authenticated NOLOGIN NOINHERIT', 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS',
  'GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role', 'GRANT anon, authenticated, service_role TO postgres',
  'CREATE SCHEMA auth', 'GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, postgres',
  `CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$f$`, 'GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role, postgres',
  AUTH_JWT, 'GRANT EXECUTE ON FUNCTION auth.jwt() TO anon, authenticated, service_role, postgres',
  'GRANT CREATE ON SCHEMA auth TO postgres',
  'CREATE ROLE authenticator NOLOGIN NOINHERIT', 'GRANT anon, authenticated, service_role TO authenticator',
  // pgcrypto in extensions (ca pe Supabase)
  'CREATE SCHEMA extensions', 'CREATE EXTENSION pgcrypto SCHEMA extensions',
  'GRANT USAGE ON SCHEMA extensions TO postgres, anon, authenticated, service_role',
  // pg_cron FALS: doar tabelul si cele trei functii folosite (pe productie: extensia reala, proprietar supabase_admin)
  'CREATE SCHEMA cron',
  `CREATE TABLE cron.job (jobid bigserial PRIMARY KEY, schedule text NOT NULL, command text NOT NULL, nodename text NOT NULL DEFAULT 'localhost',
    nodeport integer NOT NULL DEFAULT 5432, database text NOT NULL DEFAULT current_database(), username text NOT NULL DEFAULT current_user,
    active boolean NOT NULL DEFAULT true, jobname text UNIQUE)`,
  `CREATE FUNCTION cron.schedule(job_name text, schedule text, command text) RETURNS bigint LANGUAGE sql AS $f$
    INSERT INTO cron.job (schedule, command, jobname) VALUES (schedule, command, job_name) RETURNING jobid $f$`,
  `CREATE FUNCTION cron.alter_job(job_id bigint, schedule text DEFAULT NULL, command text DEFAULT NULL, database text DEFAULT NULL,
    username text DEFAULT NULL, active boolean DEFAULT NULL) RETURNS void LANGUAGE sql AS $f$
    UPDATE cron.job j SET schedule = coalesce(alter_job.schedule, j.schedule), command = coalesce(alter_job.command, j.command),
      active = coalesce(alter_job.active, j.active) WHERE j.jobid = job_id $f$`,
  `CREATE FUNCTION cron.unschedule(job_name text) RETURNS boolean LANGUAGE plpgsql AS $f$
    BEGIN DELETE FROM cron.job j WHERE j.jobname = job_name; RETURN FOUND; END $f$`,
  'GRANT USAGE ON SCHEMA cron TO postgres', 'GRANT SELECT, INSERT, UPDATE, DELETE ON cron.job TO postgres',
  'GRANT USAGE ON SEQUENCE cron.job_jobid_seq TO postgres']
const IMPLICITE = `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;`

// Poarta E1 din 20261118a, VERBATIM (aceeasi extragere ca in portal_f1a_baza.mjs)
const E1 = citeste('supabase/migrations/20261118a_portal_teren_identitate.sql')
const E1B = citeste('supabase/migrations/20261119a_portal_teren_provisioning.sql')
export function extrageFunctie(text, f) {
  const start = text.indexOf(`CREATE FUNCTION public.${f}(`)
  if (start < 0) throw new Error('extrage: lipseste ' + f)
  const rev = text.indexOf(`\nREVOKE ALL ON FUNCTION public.${f}(`, start)
  if (rev < 0) throw new Error('extrage: lipseste REVOKE ' + f)
  let fin = text.indexOf('\n', rev + 1)
  for (;;) {
    const urm = text.indexOf('\n', fin + 1)
    const linie = text.slice(fin + 1, urm < 0 ? undefined : urm)
    if (!linie.startsWith(`GRANT EXECUTE ON FUNCTION public.${f}(`)) break
    fin = urm
  }
  return text.slice(start, fin) + '\n'
}
const POARTA_E1 = [
  ...['fn_conturi_jurnal_imuabil', 'fn_portal_catalog_amprenta', 'fn_portal_teren_rel_drept', 'fn_portal_net_rel_amprenta',
    'fn_portal_net_rel_aprobat', 'fn_portal_net_rel_acceptat'].map(f => extrageFunctie(E1, f)),
  E1.slice(E1.indexOf('CREATE TABLE public.portal_public_baseline'), E1.indexOf('-- INSERT initial se face mai jos')),
  extrageFunctie(E1, 'fn_portal_porti_lipsa')].join('\n')
// fn_portal_cont_pregateste VERBATIM din 20261119a (fluxul existent apelat de ecranul HR; paritatea dreptului de creare)
export const PREGATESTE = extrageFunctie(E1B, 'fn_portal_cont_pregateste')

export async function bazaF1a() {
  const db = await PGlite.create({ extensions: { pgcrypto } })
  for (const s of BOOT) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s")).rows[0]
  if (r.cu !== 'postgres' || r.s !== false) throw new Error('bazaF1a: rolul de livrare nu e postgres NOSUPERUSER')
  await db.exec(SCHELET_F1A)
  await db.exec('SET search_path = public, pg_temp')
  await db.exec(POARTA_E1)
  await db.exec('RESET search_path')
  await db.exec(IMPLICITE)
  await db.exec(SCHELET_F1C)
  await db.exec('SET search_path = public, pg_temp')
  await db.exec(PREGATESTE)
  await db.exec('RESET search_path')
  await caRunner(db, '20270304a_hr_cereri_concediu_securizare', citeste(F_SEC))
  return db
}
export const aplicaF1a = db => caRunner(db, NUME_F1A, MIG_F1A)
export const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
export const revino = (db, text = REV, o) => caRunner(db, NUME_REV, text, o)

// Fixture pentru un cluster PostgreSQL 17 REAL si DISPENSABIL (scripts/portal/test_f1c_concurenta_pg17.sh), rulat ca superuser: aceleasi
// obiecte ca proba PGlite (rolurile de cluster se creeaza DOAR daca lipsesc; scriptul le sterge pe cele create de el).
export function fixturaPG(dateBaza, mig = MIG) {
  const roluri = `DO $r$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN CREATE ROLE authenticator NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN CREATE ROLE supabase_auth_admin NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'teren') THEN
    CREATE ROLE teren NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; END IF;
END $r$;
GRANT anon, authenticated, service_role TO authenticator;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$f$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
${AUTH_JWT};
GRANT EXECUTE ON FUNCTION auth.jwt() TO anon, authenticated, service_role;
${BOOT.slice(BOOT.indexOf('CREATE SCHEMA extensions')).join(';\n')};
`
  const schelet = SCHELET_F1A.replace('CREATE ROLE supabase_auth_admin NOLOGIN NOINHERIT;\n', '')
    .replace('CREATE ROLE teren NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;\n', '')
    .replace('GRANT teren TO postgres;\n', '')
  if (schelet.includes('CREATE ROLE')) throw new Error('fixturaPG: scheletul inca are CREATE ROLE')
  const runner = (nume, text) => ['BEGIN ISOLATION LEVEL READ COMMITTED;', `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);`,
    text, 'COMMIT;'].join('\n')
  return [roluri, schelet, 'SET search_path = public, pg_temp;', POARTA_E1, 'RESET search_path;', IMPLICITE, SCHELET_F1C,
    'SET search_path = public, pg_temp;', PREGATESTE, 'RESET search_path;',
    runner('20270304a_hr_cereri_concediu_securizare', citeste(F_SEC)), runner(NUME_F1A, MIG_F1A), dateBaza, runner(NUME, mig)].join('\n')
}
