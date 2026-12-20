// Baza comuna a probelor locale F1a (portal angajat): PGlite 0.4.x (PostgreSQL 17.5), NU atinge nicio baza reala.
// postgres NOSUPERUSER ca proprietar (oid 10 redenumit supabase_admin, ca pe Supabase), rolurile API, auth.uid() din claim-ul sub,
// drepturile implicite Supabase (ALTER DEFAULT PRIVILEGES: tabele / functii / secvente noi -> anon, authenticated, service_role),
// apoi scheletul supabase/tests/20270305a_portal_f1a_schelet.sql, poarta E1 extrasa VERBATIM din 20261118a si securizarea
// (inlocuitorul supabase/tests/20270305a_portal_f1a_securizare_standin.sql pana exista migrarea reala 20270304a).
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR)
  : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
export const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')

export const NUME = '20270305a_portal_f1a_concediu_observatii', NUME_REV = NUME + '_ROLLBACK'
export const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
export const MIG = citeste(F_MIG), REV = citeste(F_REV)
const SCHELET = citeste('supabase/tests/20270305a_portal_f1a_schelet.sql')
const F_SEC_REAL = 'supabase/migrations/20270304a_hr_cereri_concediu_securizare.sql'
export const SECURIZARE_REALA = existsSync(join(ROOT, F_SEC_REAL))
const SECURIZARE = SECURIZARE_REALA ? null : citeste('supabase/tests/20270305a_portal_f1a_securizare_standin.sql')

const BOOT = ['CREATE ROLE cp_boot SUPERUSER', 'SET SESSION AUTHORIZATION cp_boot', 'ALTER ROLE postgres RENAME TO supabase_admin',
  'SET SESSION AUTHORIZATION supabase_admin', 'DROP ROLE cp_boot', 'CREATE ROLE postgres LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB BYPASSRLS',
  "DO $g$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $g$", 'GRANT ALL ON SCHEMA public TO postgres',
  'CREATE ROLE anon NOLOGIN NOINHERIT', 'CREATE ROLE authenticated NOLOGIN NOINHERIT', 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS',
  'GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role', 'GRANT anon, authenticated, service_role TO postgres',
  'CREATE SCHEMA auth', 'GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, postgres',
  `CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$f$`, 'GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role, postgres',
  'GRANT CREATE ON SCHEMA auth TO postgres',
  // authenticator (rolul PostgREST) e membru al rolurilor API, ca pe Supabase
  'CREATE ROLE authenticator NOLOGIN NOINHERIT', 'GRANT anon, authenticated, service_role TO authenticator']
// drepturile implicite ale platformei Supabase pentru obiectele create de postgres in public
const IMPLICITE = `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;`

// Poarta E1 din 20261118a, VERBATIM: blocul CREATE FUNCTION public.<f> ... pana la linia REVOKE a lui + GRANT-urile urmatoare pe f.
const E1 = citeste('supabase/migrations/20261118a_portal_teren_identitate.sql')
function extrageFunctie(text, f) {
  const start = text.indexOf(`CREATE FUNCTION public.${f}(`)
  if (start < 0) throw new Error('E1: lipseste ' + f)
  const rev = text.indexOf(`\nREVOKE ALL ON FUNCTION public.${f}(`, start)
  if (rev < 0) throw new Error('E1: lipseste REVOKE ' + f)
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

export const MD5_POARTA_E1 = '38488af5684b583108b6ca7fc00fcb36'

// Fixture-ul pentru un cluster PostgreSQL 17 REAL si DISPENSABIL (scripts/portal/test_f1a_concurenta_pg17.sh): aceeasi baza ca proba PGlite,
// rulata ca superuser postgres. Rolurile de cluster se creeaza DOAR daca lipsesc (scriptul le noteaza inainte si le sterge pe cele create de el).
export const ROLURI_CLUSTER = ['anon', 'authenticated', 'service_role', 'authenticator', 'supabase_auth_admin', 'teren']
export function fixturaPG(dateBaza) {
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
`
  const schelet = SCHELET.replace('CREATE ROLE supabase_auth_admin NOLOGIN NOINHERIT;\n', '')
    .replace('CREATE ROLE teren NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;\n', '')
    .replace('GRANT teren TO postgres;\n', '')
  if (schelet.includes('CREATE ROLE')) throw new Error('fixturaPG: scheletul inca are CREATE ROLE')
  // securizarea REALA (20270304a, aplicata pe productie la 19.12.2026): aceeasi livrare ca runnerul (tranzactie READ COMMITTED, marcajul legat de txid)
  const securizare = SECURIZARE_REALA
    ? ['BEGIN ISOLATION LEVEL READ COMMITTED;', `SELECT set_config('gazpet.livrare_migrare', '20270304a_hr_cereri_concediu_securizare:' || txid_current(), true);`,
       citeste(F_SEC_REAL), 'COMMIT;'].join('\n')
    : SECURIZARE
  return [roluri, schelet, 'SET search_path = public, pg_temp;', POARTA_E1, 'RESET search_path;', IMPLICITE, securizare, dateBaza].join('\n')
}

export async function bazaNoua({ cuSecurizare = true } = {}) {
  const db = await PGlite.create()
  for (const s of BOOT) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s, (SELECT rolname::text FROM pg_roles WHERE oid = 10) AS boot")).rows[0]
  if (r.cu !== 'postgres' || r.s !== false || r.boot !== 'supabase_admin') throw new Error('bazaNoua: rolul de livrare nu e postgres NOSUPERUSER: ' + JSON.stringify(r))
  await db.exec(SCHELET)
  await db.exec('SET search_path = public, pg_temp')
  await db.exec(POARTA_E1)
  await db.exec('RESET search_path')
  await db.exec(IMPLICITE)
  if (cuSecurizare) {
    if (SECURIZARE_REALA) await caRunner(db, '20270304a_hr_cereri_concediu_securizare', citeste(F_SEC_REAL))
    else await db.exec(SECURIZARE)
  }
  return db
}

export async function caRunner(db, nume, text, { marcaj = true, final = 'COMMIT' } = {}) {
  const jurnal = []
  try {
    await db.exec('RESET ROLE')
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; ${marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : ''}`)
    await db.exec(text, { onNotice: n => jurnal.push(n.message) })
    await db.exec(final)
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja anulata */ } e.jurnal = jurnal; throw e }
  return jurnal
}
export const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
export const revino = (db, text = REV, o) => caRunner(db, NUME_REV, text, o)
