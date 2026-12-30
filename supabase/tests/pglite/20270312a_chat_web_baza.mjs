// Baza probelor locale pentru 20270312a (Chat Web Gazpet, baza de date): PGlite 0.4.x (PostgreSQL 17.5), NU atinge nicio baza reala.
// postgres NOSUPERUSER + BYPASSRLS ca rol de livrare (oid 10 redenumit supabase_admin, ca pe Supabase; forma din portal_f1a_baza.mjs), rolurile
// API (anon / authenticated / service_role BYPASSRLS, authenticator), teren (rolul portalului, fara drepturi pe chat), auth.uid() din claim-ul
// sub, drepturile implicite Supabase pentru obiectele noi din public, apoi scheletul supabase/tests/20270312a_chat_web_schelet.sql (structura
// reala a chat-ului din exportul productiei, 24.12.2026).
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR)
  : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
export const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')

export const NUME = '20270312a_chat_web_baza', NUME_REV = NUME + '_ROLLBACK'
export const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
export const F_SCHELET = 'supabase/tests/20270312a_chat_web_schelet.sql', F_TEST = 'supabase/tests/20270312a_chat_web.test.sql'

const BOOT = ['CREATE ROLE cp_boot SUPERUSER', 'SET SESSION AUTHORIZATION cp_boot', 'ALTER ROLE postgres RENAME TO supabase_admin',
  'SET SESSION AUTHORIZATION supabase_admin', 'DROP ROLE cp_boot', 'CREATE ROLE postgres LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB BYPASSRLS',
  "DO $g$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $g$", 'GRANT ALL ON SCHEMA public TO postgres',
  'CREATE ROLE anon NOLOGIN NOINHERIT', 'CREATE ROLE authenticated NOLOGIN NOINHERIT', 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS',
  'CREATE ROLE teren NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
  'GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role', 'GRANT anon, authenticated, service_role, teren TO postgres',
  'CREATE SCHEMA auth AUTHORIZATION postgres', 'GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role',
  `CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$f$`, 'GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role, postgres',
  'CREATE ROLE authenticator NOLOGIN NOINHERIT', 'GRANT anon, authenticated, service_role TO authenticator']
// drepturile implicite ale platformei Supabase pentru obiectele create de postgres in public
const IMPLICITE = `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;`

// icu = true: baza are colatia implicita ICU en-US (ca productia si clona), nu C; ordinea textelor fara COLLATE explicit difera (ex. "_" inainte de "(").
async function creeaza(icu) {
  if (!icu) return PGlite.create()
  const b = await PGlite.create()
  await b.exec("CREATE DATABASE icu TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER icu ICU_LOCALE 'en-US' LOCALE 'C'")
  const date = await b.dumpDataDir('none')
  await b.close()
  const db = await PGlite.create({ loadDataDir: date, database: 'icu' })
  const r = (await db.query("SELECT d.datlocprovider::text AS p, d.datlocale AS l FROM pg_database d WHERE d.datname = current_database()")).rows[0]
  if (r.p !== 'i' || r.l !== 'en-US') throw new Error('bazaChat: baza ICU nu are colatia ceruta: ' + JSON.stringify(r))
  return db
}

export async function bazaChat({ schelet = citeste(F_SCHELET), icu = false } = {}) {
  const db = await creeaza(icu)
  for (const s of BOOT) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s, (SELECT rolname::text FROM pg_roles WHERE oid = 10) AS boot")).rows[0]
  if (r.cu !== 'postgres' || r.s !== false || r.boot !== 'supabase_admin') throw new Error('bazaChat: rolul de livrare nu e postgres NOSUPERUSER: ' + JSON.stringify(r))
  await db.exec(IMPLICITE)
  await db.exec(schelet)
  return db
}

// ca runner-ul (scripts/livrare_migrare.sh): READ COMMITTED, marcajul legat de txid, fisierul, COMMIT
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
export const aplica = (db, text = citeste(F_MIG), o) => caRunner(db, NUME, text, o)
export const revino = (db, text = citeste(F_REV), o) => caRunner(db, NUME_REV, text, o)
