// Proba LOCALĂ a migrării 20270321a (Logistică: depășirile extreme de revizie nu mai dispar din alerte; „fără ore” = nu se știe) pe
// PGlite 0.4.x (PostgreSQL 17) — NU atinge nicio bază reală.
// Baza: rolurile Supabase + auth.uid() (claim-ul sub), postgres NOSUPERUSER ca proprietar (ca pe Supabase), scheletul 20270302c
// (supabase/tests/20270302c_logistica_mentenanta_trepte_schelet.sql), apoi migrarea 20270302c aplicată ca runnerul (starea producției:
// „#1444 trepte service senile (20270302c) aplicat”), apoi 20270321a.
// Secțiuni (--sectiune t0,t1,t4,t5; implicit toate):
//   t0  validatorul runnerului (dacă python3 e disponibil); md5 al view-urilor de dinainte = constantele din migrare; refuzurile; lock-ul doar
//       pe cele două view-uri; aplicarea; a doua aplicare refuzată; md5 al definițiilor noi = constantele din revenire
//   t1  comportamentul: fiecare prag (km / ore / zile), la limită și sub limită; vândut / deep_sleep / la cerere; utilajul pe trepte fără ore;
//       regula celor 3 CTE; înainte / după pe TOATE activele = doar rândurile căutate; declarația tehnică (false / NULL / true); drepturile
//   t4  revenirea: refuz fără marcaj / pe bază fără migrare / cu view schimbat; aplicare → revenire → stare identică → reaplicare
//   t5  MUTANȚI ai migrării și ai revenirii (fiecare TREBUIE prins: de comportament sau de postcondiții)
//   t6  scriptul de clonă (psql, ASCII) rulat pe baza locală printr-un mini-psql (\set ignorat, \ir inclus) + migrare mutantă sub el
// Rulare (din rădăcina repo-ului): PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite> node supabase/tests/pglite/20270321a_logistica_alerte_depasiri_local.mjs
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270321a_logistica_alerte_depasiri_extreme', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const MIG = citeste(F_MIG), REV = citeste(F_REV)
const N_TREPTE = '20270302c_logistica_mentenanta_trepte'
const MIG_TREPTE = citeste(`supabase/migrations/${N_TREPTE}.sql`), SCHELET = citeste(`supabase/tests/${N_TREPTE}_schelet.sql`)
const MD5_ALERTE_VECHI = 'db2838940bd1921b49d3eee75cd9a1f4', MD5_DECL_VECHI = '8f6ccc095813657bf4345b5474b94ed4'
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t4,t5,t6').split(',')
const ruleaza = s => SECTIUNI.includes(s)

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }

const validator = (fisier, ...opt) => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}

const BOOT = ['CREATE ROLE cp_boot SUPERUSER', 'SET SESSION AUTHORIZATION cp_boot', 'ALTER ROLE postgres RENAME TO supabase_admin',
  'SET SESSION AUTHORIZATION supabase_admin', 'DROP ROLE cp_boot', 'CREATE ROLE postgres LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB BYPASSRLS',
  "DO $g$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $g$", 'GRANT ALL ON SCHEMA public TO postgres',
  'CREATE ROLE anon NOLOGIN NOINHERIT', 'CREATE ROLE authenticated NOLOGIN NOINHERIT', 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS',
  'GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role', 'GRANT anon, authenticated, service_role TO postgres',
  'CREATE SCHEMA auth', 'GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, postgres',
  `CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$f$`, 'GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role, postgres']

const U = { owner: '00000000-0000-4000-8000-000000000001', editor: '00000000-0000-4000-8000-000000000002', viewer: '00000000-0000-4000-8000-000000000004' }
const ziuaRO = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const plusZile = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const AZI = ziuaRO()
// activele probei (toate MARCA_T, fără număr): 201 km -60000 (extrem) · 202 km -50000 (limita: extrem) · 203 km -49999 (critic vechi) · 204 km +550 (urgent)
// 205 ore -6000 (extrem) · 206 ore -4999 (critic vechi) · 207 zile -400 (extrem) · 208 zile -365 (limita: extrem) · 209 zile -364 (depășită, vechi)
// 210 vândut / 211 la cerere / 212 deep_sleep cu km -60000 (nimic) · 213 plan pe trepte cu bază, fără ore + fișă km extremă (doar rândul „fără ore”)
// 214 plan pe trepte, ore 1200 (ok: nimic) · 215 fără nimic, cu acte (declarație OK) · 216 fara_service_gazpet cu km -60000 (alerta da, declarația rămâne OK)
// 217 plan pe trepte cu bază 500, RESTANȚĂ și ore necunoscute (r1 P1: avea deja rând critic „(ore necunoscute); restanțe: …” → rămâne identic)
// 218 ore -5000 (limita: extrem, ascuns până azi)
// 219 km -60000 cu MARCA NULL (r2 P1: mesajul nou cu COALESCE; fără el mesajul ar fi NULL, rândul nou n-ar fi recunoscut și migrarea ar refuza)
const DATE = `
INSERT INTO public.profiles (id, name, is_owner) VALUES ('${U.owner}', 'OWNER_T', true), ('${U.editor}', 'EDITOR_T', false), ('${U.viewer}', 'VIEWER_T', false);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.editor}', 'logistica', 'editor'), ('${U.viewer}', 'logistica', 'viewer');
INSERT INTO public.logistica_categorii (id, tip, subcategorie) VALUES (1, 'Utilaj', 'Excavator senile'), (2, 'Autoturism', 'Berlina');
INSERT INTO public.logistica_active (id, cod_intern, nr_inmatriculare, categorie_id, marca, model, ore_functionare_actuale, km_actuali, vandut, deep_sleep, service_la_cerere, fara_service_gazpet) VALUES
  (201, 'T-201', NULL, 2, 'MARCA_T', 'M201', NULL, 160000, false, false, false, false),
  (202, 'T-202', NULL, 2, 'MARCA_T', 'M202', NULL, 150000, false, false, false, false),
  (203, 'T-203', NULL, 2, 'MARCA_T', 'M203', NULL, 149999, false, false, false, false),
  (204, 'T-204', NULL, 2, 'MARCA_T', 'M204', NULL, 99450, false, false, false, false),
  (205, 'T-205', NULL, 1, 'MARCA_T', 'M205', 7000, NULL, false, false, false, false),
  (206, 'T-206', NULL, 1, 'MARCA_T', 'M206', 5999, NULL, false, false, false, false),
  (207, 'T-207', NULL, 2, 'MARCA_T', 'M207', NULL, 1000, false, false, false, false),
  (208, 'T-208', NULL, 2, 'MARCA_T', 'M208', NULL, 1000, false, false, false, false),
  (209, 'T-209', NULL, 2, 'MARCA_T', 'M209', NULL, 1000, false, false, false, false),
  (210, 'T-210', NULL, 2, 'MARCA_T', 'M210', NULL, 160000, true, false, false, false),
  (211, 'T-211', NULL, 2, 'MARCA_T', 'M211', NULL, 160000, false, false, true, false),
  (212, 'T-212', NULL, 2, 'MARCA_T', 'M212', NULL, 160000, false, true, false, false),
  (213, 'T-213', NULL, 1, 'MARCA_T', 'M213', NULL, 90000, false, false, false, false),
  (214, 'T-214', NULL, 1, 'MARCA_T', 'M214', 1200, NULL, false, false, false, false),
  (215, 'T-215', NULL, 2, 'MARCA_T', 'M215', NULL, 1000, false, false, false, false),
  (216, 'T-216', NULL, 2, 'MARCA_T', 'M216', NULL, 160000, false, false, false, true),
  (217, 'T-217', NULL, 1, 'MARCA_T', 'M217', NULL, NULL, false, false, false, false),
  (218, 'T-218', NULL, 1, 'MARCA_T', 'M218', 6000, NULL, false, false, false, false),
  (219, 'T-219', NULL, 2, NULL, 'M219', NULL, 160000, false, false, false, false);
SELECT setval('public.logistica_active_id_seq', 500);
INSERT INTO public.logistica_service_fise (activ_id, data_fisei, titlu, tip, status, urmatoarea_km, urmatoarea_ore, urmatoarea_data) VALUES
  (201, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', 100000, NULL, NULL),
  (202, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', 100000, NULL, NULL),
  (203, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', 100000, NULL, NULL),
  (204, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', 100000, NULL, NULL),
  (205, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', NULL, 1000, NULL),
  (206, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', NULL, 1000, NULL),
  (207, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', NULL, NULL, DATE '${plusZile(AZI, -400)}'),
  (208, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', NULL, NULL, DATE '${plusZile(AZI, -365)}'),
  (209, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', NULL, NULL, DATE '${plusZile(AZI, -364)}'),
  (210, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', 100000, NULL, NULL),
  (211, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', 100000, NULL, NULL),
  (212, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', 100000, NULL, NULL),
  (213, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', 1000, NULL, NULL),
  (216, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', 100000, NULL, NULL),
  (218, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', NULL, 1000, NULL),
  (219, DATE '2025-01-10', 'revizie', 'mentenanta', 'finalizat', 100000, NULL, NULL);
INSERT INTO public.logistica_service_itemi_preset (id, grupa, denumire, aplicabil_pt, cantitate_default, ordine) VALUES
  (1, '1. Mentenanță Periodică', 'Ulei motor', 'Utilaj', '25 L', 1), (2, '1. Mentenanță Periodică', 'Filtru ulei motor', 'Utilaj', '1 buc', 2);
SELECT setval('public.logistica_service_itemi_preset_id_seq', 100);
INSERT INTO public.logistica_tipuri_documente (id, nume) VALUES (1, 'ITP'), (2, 'RCA'), (3, 'Rovinietă'), (4, 'ISCIR');
INSERT INTO public.logistica_documente (tip_id, data_expirare, entitate_tip, entitate_id) VALUES
  (1, DATE '${plusZile(AZI, 200)}', 'activ', 201), (2, DATE '${plusZile(AZI, 200)}', 'activ', 201), (3, DATE '${plusZile(AZI, 200)}', 'activ', 201),
  (1, DATE '${plusZile(AZI, 200)}', 'activ', 204), (2, DATE '${plusZile(AZI, 200)}', 'activ', 204), (3, DATE '${plusZile(AZI, 200)}', 'activ', 204),
  (1, DATE '${plusZile(AZI, 200)}', 'activ', 215), (2, DATE '${plusZile(AZI, 200)}', 'activ', 215), (3, DATE '${plusZile(AZI, 200)}', 'activ', 215),
  (1, DATE '${plusZile(AZI, 200)}', 'activ', 216), (2, DATE '${plusZile(AZI, 200)}', 'activ', 216), (3, DATE '${plusZile(AZI, 200)}', 'activ', 216);`
// șablonul (calea „seed”: scris de postgres după 20270302c) + planurile 213 (fără ore) și 214 (ore 1200) prin RPC-ul real, ca editor
const SABLON = `
INSERT INTO public.logistica_ment_sabloane (clasa, nume, versiune, stare, pas_ore, sursa) VALUES ('Utilaj pe senile', 'SABLON_T', 1, 'orientativ', 500, 'proba');
INSERT INTO public.logistica_ment_sablon_linii (sablon_id, preset_id, tip, interval_ore, cantitate, ordine) SELECT s.id, v.p, v.t, v.i, v.c, v.o
  FROM public.logistica_ment_sabloane s, (VALUES (1, 'ciclic', 500, '25 L', 10), (2, 'ciclic', 1000, NULL, 20)) v(p, t, i, c, o) WHERE s.nume = 'SABLON_T';`

async function caRunner(db, nume, text, { marcaj = true, final = 'COMMIT' } = {}) {
  const jurnal = []
  try {
    await db.exec('RESET ROLE')
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; ${marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : ''}`)
    await db.exec(text, { onNotice: n => jurnal.push(n.message) })
    await db.exec(final)
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja anulată */ } e.jurnal = jurnal; throw e }
  return jurnal
}
const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME_REV, text, o)
const eroare = async p => { try { await p; return null } catch (e) { return e.message } }
const q1 = async (db, sql, p) => (await db.query(sql, p)).rows[0]
const val = async (db, sql, p) => { const r = await q1(db, sql, p); return r ? Object.values(r)[0] : undefined }
const pg = async (db, sql, p) => { await db.exec('RESET ROLE'); return (await db.query(sql, p)).rows }
async function caRol(db, rol, uid, sql, params) {
  await db.exec(`RESET ROLE; BEGIN; SET LOCAL ROLE ${rol};`)
  if (uid) await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid])
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message } }
}

// baza „producție”: schelet + date + 20270302c aplicată ca runnerul + șablon + planurile 213 / 214
async function bazaNoua() {
  const db = await PGlite.create()
  for (const s of BOOT) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s")).rows[0]
  if (r.cu !== 'postgres' || r.s !== false) throw new Error('bazaNoua: rolul de livrare nu e postgres NOSUPERUSER: ' + JSON.stringify(r))
  await db.exec(SCHELET)
  await db.exec(DATE)
  await caRunner(db, N_TREPTE, MIG_TREPTE)
  await db.exec('RESET ROLE'); await db.exec(SABLON)
  const S = Number(await val(db, "SELECT id FROM public.logistica_ment_sabloane WHERE nume = 'SABLON_T'"))
  for (const [activ, baza] of [[213, 1000], [214, 1000], [217, 500]]) {
    const a = await caRol(db, 'authenticated', U.editor, 'SELECT public.fn_ment_asignare_salveaza($1::integer, $2::bigint, $3::integer, $4::text, NULL::integer, NULL::integer) AS r', [activ, S, baza, 'fisa de proba'])
    if (a.err || a.rows[0].r?.ok !== true) throw new Error(`bazaNoua: planul ${activ}: ${JSON.stringify(a)}`)
  }
  // 217 (r1 P1): service pe trepte la 500 h cu o operație NEFĂCUTĂ (restanță) și ore necunoscute. RPC-ul fn_ment_service_finalizeaza scrie mereu
  // orele pe fișă (ore_live n-ar mai fi NULL, iar fișa-dovadă nu se mai poate schimba), deci starea se construiește direct, ca postgres, în
  // forma pe care o lasă RPC-ul: fișă finalizată fără ore + rândul de service + efectuarea 'nefacut' (treapta 500). v_ment_trepte_stare o
  // vede ca 'depasit' (nr_restante > 0 se evaluează înaintea lui 'fara_ore'), cu ore_ramase NULL.
  await db.exec('RESET ROLE')
  await db.exec(`
INSERT INTO public.logistica_service_fise (activ_id, data_fisei, titlu, tip, status) VALUES (217, DATE '${plusZile(AZI, -30)}', 'Service 500 h', 'mentenanta', 'finalizat');
INSERT INTO public.logistica_ment_servicii (cheie, amprenta, activ_id, asignare_id, fisa_id, treapta_ore, eticheta_ore, baza_inainte, versiune_asignare, linii, ore_contor, data_service, creat_de)
  SELECT gen_random_uuid(), md5('proba 217'), 217, x.id, f.id, 500, 500, 0, x.versiune, '{"1": "25 L"}'::jsonb, 520, DATE '${plusZile(AZI, -30)}', '${U.editor}'
    FROM public.logistica_ment_asignari x, public.logistica_service_fise f WHERE x.activ_id = 217 AND x.activa AND f.activ_id = 217;
INSERT INTO public.logistica_ment_efectuari (serviciu_id, asignare_id, activ_id, preset_id, stare, motiv, treapta_ore, intrare_id, ore_contor)
  SELECT s.id, s.asignare_id, 217, 2, 'nefacut', 'treapta', 500, NULL, 520 FROM public.logistica_ment_servicii s WHERE s.activ_id = 217;`)
  const st = await q1(db, 'SELECT nivel, ore_ramase, nr_restante, ore_live FROM public.v_ment_trepte_stare WHERE activ_id = 217')
  if (!st || st.nivel !== 'depasit' || st.ore_ramase !== null || st.ore_live !== null || Number(st.nr_restante) !== 1) throw new Error('bazaNoua: 217 nu e „depășit cu ore necunoscute”: ' + JSON.stringify(st))
  return db
}
const alerte = async (db, activ) => (await caRol(db, 'authenticated', U.viewer, 'SELECT * FROM public.v_logistica_alerte_globale WHERE asset_id = $1 ORDER BY tip, mesaj', [activ])).rows || []
const toateAlertele = async db => (await caRol(db, 'authenticated', U.viewer, 'SELECT tip, asset_id, km_ramase::text AS km, nivel, mesaj FROM public.v_logistica_alerte_globale ORDER BY asset_id NULLS LAST, tip, mesaj')).rows || []
const declaratie = async (db, activ) => (await caRol(db, 'authenticated', U.viewer, 'SELECT * FROM public.v_declaratie_tehnica_status WHERE activ_id = $1', [activ])).rows?.[0]
const STARE = async db => (await q1(db, `SELECT jsonb_build_object(
  'col', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY c.relname, a.attnum)
          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v') AND a.attnum > 0 AND NOT a.attisdropped),
  'acl', (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-') || '/' || pg_get_userbyid(c.relowner) || '/' || coalesce(c.reloptions::text, '-'), ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  'fn', (SELECT string_agg(p.proname || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-'), ',' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'dep', (SELECT coalesce(string_agg(DISTINCT r.ev_class::regclass::text, ',' ORDER BY r.ev_class::regclass::text), '-') FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
          WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = 'public.v_logistica_alerte_globale'::regclass AND r.ev_class <> 'public.v_logistica_alerte_globale'::regclass),
  'view', (SELECT md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) || '/' || md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true))),
  'alerte', (SELECT coalesce(string_agg(g.tip || '|' || coalesce(g.asset_id::text, '-') || '|' || coalesce(g.km_ramase::text, '-') || '|' || g.nivel || '|' || g.mesaj, ';' ORDER BY g.asset_id NULLS LAST, g.tip, g.mesaj), '') FROM public.v_logistica_alerte_globale g),
  'decl', (SELECT coalesce(string_agg(d.activ_id || '|' || coalesce(d.service_ok::text, 'null') || '|' || d.poate_emite_declaratie::text, ';' ORDER BY d.activ_id), '') FROM public.v_declaratie_tehnica_status d)) AS s`)).s
// un superuser (supabase_admin, cel autentificat în sesiune) mută view-ul pe un rol străin / îl aduce înapoi la postgres
async function proprietarStrain(db, view, pune) {
  await db.exec('RESET ROLE; SET SESSION AUTHORIZATION supabase_admin')
  if (pune) await db.exec(`CREATE ROLE strain_t; GRANT CREATE ON SCHEMA public TO strain_t; ALTER VIEW public.${view} OWNER TO strain_t`)
  else await db.exec(`ALTER VIEW public.${view} OWNER TO postgres; REVOKE CREATE ON SCHEMA public FROM strain_t; DROP ROLE strain_t`)
  await db.exec('SET SESSION AUTHORIZATION postgres')
}
const md5Alerte = db => val(db, `SELECT md5(pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)) AS m`)
const md5Decl = db => val(db, `SELECT md5(pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true)) AS m`)
const MD5_REV = {
  alerte: (REV.match(/IF v_m1 IS DISTINCT FROM '([0-9a-f]{32})' THEN\n    RAISE EXCEPTION '20270321a revenire: v_logistica_alerte_globale nu e definitia pusa de migrare/) || [])[1],
  decl: (REV.match(/IF v_m2 IS DISTINCT FROM '([0-9a-f]{32})' THEN\n    RAISE EXCEPTION '20270321a revenire: v_declaratie_tehnica_status nu e definitia pusa de migrare/) || [])[1],
}
const NIVELURI = new Set(['critic', 'urgent', 'aproape'])

// ══ comportamentul (după 20270321a); întoarce lista abaterilor ═══════════════════════════════════════════════════════════════
async function verifica(db, { inainte } = {}) {
  const ab = []
  const cere = (c, m) => { if (!c) ab.push(m) }
  const unul = async (activ, tip, nivel, km, re, et) => {
    const a = await alerte(db, activ)
    cere(a.length === 1 && a[0].tip === tip && a[0].nivel === nivel && (km === null ? a[0].km_ramase === null : Number(a[0].km_ramase) === km) && re.test(a[0].mesaj),
      `${et}: ${activ} → ${JSON.stringify(a)}`)
  }
  const nimic = async (activ, et) => { const a = await alerte(db, activ); cere(a.length === 0, `${et}: ${activ} → ${JSON.stringify(a)}`) }
  await unul(201, 'revizie_km', 'critic', -60000, /^de verificat: revizie depășită sau kilometraj greșit — MARCA_T  \(60000 km peste 100000\)$/, 'km extrem (-60000) = critic, de verificat')
  await unul(202, 'revizie_km', 'critic', -50000, /^de verificat: revizie depășită sau kilometraj greșit — MARCA_T  \(50000 km peste 100000\)$/, 'km la limită (-50000, ascuns până azi) = critic, de verificat')
  await unul(203, 'revizie_km', 'critic', -49999, /^Revizie km: MARCA_T  \(-49999 km până la 100000\)$/, 'km -49999 = critic, mesajul vechi')
  await unul(204, 'revizie_km', 'urgent', 550, /^Revizie km: MARCA_T  \(550 km până la 100000\)$/, 'km +550 = urgent, neschimbat')
  await unul(205, 'revizie_ore', 'critic', -6000, /^de verificat: revizie depășită sau contor de ore greșit — MARCA_T  \(6000 ore peste 1000\)$/, 'ore extrem (-6000) = critic, de verificat')
  await unul(206, 'revizie_ore', 'critic', -4999, /^Revizie ore: MARCA_T  \(-4999 ore până la 1000\)$/, 'ore -4999 = critic, mesajul vechi')
  await unul(207, 'revizie_data', 'critic', -400, /^de verificat: revizie depășită sau dată greșită — MARCA_T  din \d\d\.\d\d\.\d{4} \(acum 400 zile\)$/, 'zile extrem (-400) = critic, de verificat')
  await unul(208, 'revizie_data', 'critic', -365, /^de verificat: revizie depășită sau dată greșită — MARCA_T  din \d\d\.\d\d\.\d{4} \(acum 365 zile\)$/, 'zile la limită (-365, ascuns până azi) = critic, de verificat')
  await unul(209, 'revizie_data', 'critic', -364, /^Revizie DEPĂȘITĂ: MARCA_T  din \d\d\.\d\d\.\d{4} \(acum 364 zile\)$/, 'zile -364 = critic, mesajul vechi')
  await nimic(210, 'vândut cu km extrem = nimic'); await nimic(211, 'service la cerere cu km extrem = nimic'); await nimic(212, 'deep_sleep cu km extrem = nimic')
  await unul(213, 'revizie_ore', 'urgent', null, /^Service 500 h: MARCA_T  \(ore necunoscute, de verificat\)$/, 'plan pe trepte fără ore = urgent, scadență necunoscută; fișa km extremă NU dă rând (regula celor 3 CTE)')
  await nimic(214, 'plan pe trepte la zi = nimic'); await nimic(215, 'fără fișe = nimic')
  await unul(216, 'revizie_km', 'critic', -60000, /^de verificat: revizie depășită sau kilometraj greșit — MARCA_T  \(60000 km peste 100000\)$/, 'fara_service_gazpet cu km extrem: alerta apare')
  // r1 P1: depășit (restanță) cu ore necunoscute = rândul critic VECHI, cu mesajul vechi (fără „de verificat”), km_ramase NULL
  await unul(217, 'revizie_ore', 'critic', null, /^Service 1000 h: MARCA_T  \(ore necunoscute\); restanțe: Filtru ulei motor$/, 'plan pe trepte depășit (restanță) cu ore necunoscute = critic, mesajul vechi neschimbat')
  await unul(218, 'revizie_ore', 'critic', -5000, /^de verificat: revizie depășită sau contor de ore greșit — MARCA_T  \(5000 ore peste 1000\)$/, 'ore la limită (-5000, ascuns până azi) = critic, de verificat')
  // r2 P1: marca NULL → mesajul nou e tot text (COALESCE), nu NULL; rândul e recunoscut de postcondiții ca depășire extremă
  await unul(219, 'revizie_km', 'critic', -60000, /^de verificat: revizie depășită sau kilometraj greșit —   \(60000 km peste 100000\)$/, 'km extrem cu marca necunoscută (NULL) = critic, mesaj text (nu NULL)')
  const toate = await toateAlertele(db)
  cere(toate.every(x => NIVELURI.has(x.nivel)), `nivelurile rămân critic / urgent / aproape → ${[...new Set(toate.map(x => x.nivel))]}`)
  cere(toate.length === 14, `14 rânduri în total → ${toate.length}`)
  cere(toate.every(x => typeof x.mesaj === 'string' && x.mesaj.length > 0), 'niciun rând nu are mesaj NULL / gol')
  if (inainte) {
    // înainte / după pe TOATE activele: nimic nu dispare, nimic vechi nu se schimbă (nici 217), rândurile noi = exact cele 9 căutate
    const cheie = x => `${x.tip}|${x.asset_id}|${x.km}|${x.nivel}|${x.mesaj}`
    const sI = new Set(inainte.map(cheie)), sD = new Set(toate.map(cheie))
    const disparute = [...sI].filter(k => !sD.has(k)), noi = toate.filter(x => !sI.has(cheie(x)))
    cere(disparute.length === 0, `niciun rând de dinainte nu dispare → ${disparute.join(' ; ').slice(0, 300)}`)
    cere(inainte.some(x => x.asset_id === 217 && sD.has(cheie(x))), 'rândul critic al lui 217 (restanță, ore necunoscute) e identic înainte și după')
    cere(noi.map(x => x.asset_id).sort((a, b) => a - b).join(',') === '201,202,205,207,208,213,216,218,219', `rândurile noi = 201,202,205,207,208,213,216,218,219 → ${noi.map(x => x.asset_id).sort((a, b) => a - b)}`)
    cere(noi.every(x => (x.nivel === 'critic' && x.mesaj.startsWith('de verificat: revizie dep')) || (x.nivel === 'urgent' && x.km === null)), 'rândurile noi sunt doar de cele două feluri')
  }
  // declarația tehnică: false (critic) / NULL (necunoscut) / true; poate_emite_declaratie
  const d = {}
  for (const a of [201, 203, 204, 207, 213, 215, 216, 217, 218, 219]) d[a] = await declaratie(db, a)
  cere(d[217]?.service_ok === false && d[217].poate_emite_declaratie === false, `declarație 217 (critic vechi cu km_ramase NULL): false are prioritate față de „nu se știe” → ${JSON.stringify(d[217])}`)
  cere(d[218]?.service_ok === false, `declarație 218 (ore la limită): false → ${d[218]?.service_ok}`)
  cere(d[219]?.service_ok === false && d[219].poate_emite_declaratie === false, `declarație 219 (km extrem, marca NULL): false → ${JSON.stringify(d[219])}`)
  cere(d[201]?.service_ok === false && d[201].poate_emite_declaratie === false && d[201].itp_ok === true, `declarație 201 (km extrem, acte valabile): service_ok false, nu emite → ${JSON.stringify(d[201])}`)
  cere(d[203]?.service_ok === false, `declarație 203 (critic vechi): false → ${d[203]?.service_ok}`)
  cere(d[204]?.service_ok === true && d[204].poate_emite_declaratie === true, `declarație 204 (urgent, acte): true / emite → ${JSON.stringify(d[204])}`)
  cere(d[207]?.service_ok === false, `declarație 207 (zile extrem): false → ${d[207]?.service_ok}`)
  cere(d[213]?.service_ok === null && d[213].poate_emite_declaratie === false && d[213].clasa === 'utilaj' && d[213].necesita_iscir === false,
    `declarație 213 (fără ore): service_ok NULL („nu se știe”), nu emite → ${JSON.stringify(d[213])}`)
  cere(d[215]?.service_ok === true && d[215].poate_emite_declaratie === true, `declarație 215 (fără nimic, acte): true / emite → ${JSON.stringify(d[215])}`)
  cere(d[216]?.service_ok === true && d[216].poate_emite_declaratie === true && d[216].fara_service === true, `declarație 216 (fara_service_gazpet): rămâne true / emite → ${JSON.stringify(d[216])}`)
  // drepturile (neschimbate): anon nu citește, authenticated și service_role da
  cere((await caRol(db, 'anon', null, 'SELECT count(*) FROM public.v_logistica_alerte_globale')).err === '42501', 'drepturi: anon nu citește alertele')
  // anon pe declarație: ca înainte (RLS pe logistica_active nu îi dă niciun rând; funcțiile fn_ment_* nu ajung să fie chemate) — nimic vizibil
  const anonD = await caRol(db, 'anon', null, 'SELECT count(*)::int AS n FROM public.v_declaratie_tehnica_status')
  cere(anonD.err === '42501' || anonD.rows?.[0]?.n === 0, `drepturi: anon nu vede nimic în declarație → ${JSON.stringify(anonD)}`)
  cere(!(await caRol(db, 'service_role', null, 'SELECT count(*) FROM public.v_logistica_alerte_globale')).err, 'drepturi: service_role (pagina QR) citește alertele')
  cere(!(await caRol(db, 'authenticated', U.viewer, 'SELECT count(*) FROM public.v_declaratie_tehnica_status')).err, 'drepturi: authenticated citește declarația')
  return ab
}

// ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
if (ruleaza('t0')) {
  console.log('t0. validatorul, md5 de dinainte, refuzurile, lock-ul, aplicarea, md5 noi')
  for (const f of [F_MIG, F_REV]) {
    const v = validator(join(ROOT, f), '--fara-plafon')
    if (!v.ok && /python3|not found|No such file|command not found|Permission|Access is denied|EACCES|ENOENT/i.test(v.out) && !/^REFUZ|refuz/i.test(v.out)) {
      console.log(`  --  ${f}: validatorul nu a putut rula aici (python3 indisponibil): ${v.out.slice(0, 120)} — îl rulează coordonatoarea`)
    } else ok(v.ok && /^OK \d+ /.test(v.out), `${f} trece validatorul (fără plafon): ${v.out.slice(0, 200)}`)
  }
  const db = await bazaNoua()
  ok(await md5Alerte(db) === MD5_ALERTE_VECHI, `v_logistica_alerte_globale după 20270302c dă pe PG17 md5 ${await md5Alerte(db)} = constanta din preflight`)
  ok(await md5Decl(db) === MD5_DECL_VECHI, `v_declaratie_tehnica_status (20270229d) dă md5 ${await md5Decl(db)} = constanta din preflight`)
  const inainte = await toateAlertele(db)
  ok(inainte.map(x => x.asset_id).join(',') === '203,204,206,209,217',
    `înainte de 20270321a: ${inainte.length} alerte (${inainte.map(x => x.asset_id).join(',')}): 201 / 202 / 205 / 207 / 208 / 216 / 218 / 219 ascunse, 213 „la zi”, 217 critic`)
  ok(!inainte.some(x => [201, 202, 205, 207, 208, 213, 216, 218, 219].includes(x.asset_id)), 'înainte: depășirile extreme și utilajul fără ore NU apar (defectul D11 reprodus)')
  ok(inainte.some(x => x.asset_id === 217 && x.nivel === 'critic' && x.km === null && /\(ore necunoscute\); restanțe/.test(x.mesaj)), 'înainte: 217 (restanță + ore necunoscute) are deja rând critic cu „(ore necunoscute)” (cazul r1 P1)')
  const dI = await declaratie(db, 201), dI13 = await declaratie(db, 213)
  ok(dI?.service_ok === true && dI.poate_emite_declaratie === true && dI13?.service_ok === true, `înainte: declarația dă service_ok = true la 201 (km -60000) și 213 (fără ore) — defectul`)
  const s0 = await STARE(db)
  ok(/garda start invalida/.test(await eroare(aplicaMig(db, MIG, { marcaj: false })) || ''), 'fără marcajul runnerului = refuz')
  // r1 P2: proprietarul se verifică ÎNAINTE de ALTER VIEW … OWNER TO postgres (un superuser a mutat view-ul pe alt rol)
  await proprietarStrain(db, 'v_logistica_alerte_globale', true)
  ok(/proprietarul view-urilor nu e postgres — nimic schimbat/.test(await eroare(aplicaMig(db)) || ''), 'view cu alt proprietar = refuz înaintea ALTER-ului')
  ok(await val(db, "SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.v_logistica_alerte_globale'::regclass") === 'strain_t', 'proprietarul străin NU a fost schimbat de migrarea refuzată')
  await proprietarStrain(db, 'v_logistica_alerte_globale', false)
  // r1 P2: fotografia unică cere funcții STABLE / IMMUTABLE în lanțul view-urilor
  await db.exec('ALTER FUNCTION public.fn_ment_prag_ore() VOLATILE')
  ok(/functii VOLATILE in lantul view-urilor \(fn_ment_prag_ore\(\)\)/.test(await eroare(aplicaMig(db)) || ''), 'funcție VOLATILE în lanțul view-urilor = refuz (numită)')
  await db.exec('ALTER FUNCTION public.fn_ment_prag_ore() IMMUTABLE')
  // r2 P2: o funcție IMMUTABLE / STABLE din lanț cheamă una VOLATILE din corp (sql ca text: fără dependențe în pg_depend) → lanțul se
  // închide peste corpuri și refuzul numește funcția VOLATILE ascunsă
  const defPrag = await val(db, "SELECT pg_get_functiondef('public.fn_ment_prag_ore()'::regprocedure)")
  await db.exec(`CREATE FUNCTION public.fn_proba_volatila_t() RETURNS integer LANGUAGE sql VOLATILE AS 'SELECT 0';
    CREATE OR REPLACE FUNCTION public.fn_ment_prag_ore() RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $fn$ SELECT 50 + 0 * public.fn_proba_volatila_t() $fn$`)
  ok(/functii VOLATILE in lantul view-urilor \(fn_proba_volatila_t\(\)\)/.test(await eroare(aplicaMig(db)) || ''), 'funcție VOLATILE chemată din corpul unei funcții IMMUTABLE din lanț = refuz (numită)')
  // dovada că închiderea peste corpuri e cea care prinde: fără scanarea corpurilor (pg_depend singur) migrarea ar fi trecut — rulată și anulată
  const faraCorpuri = MIG.split("AND p.prosrc ~* ('\\m' || p2.proname || '\\M')").join('AND false')
  if (faraCorpuri === MIG) throw new Error('mutantul „fără scanarea corpurilor” nu găsește textul')
  const eFara = await eroare(aplicaMig(db, faraCorpuri, { final: 'ROLLBACK' }))
  ok(eFara === null, `fără închiderea peste corpuri apelul ascuns NU ar fi prins (dovada că proba e sensibilă la ea): ${eFara || 'a trecut (anulată)'}`)
  await db.exec(defPrag); await db.exec('DROP FUNCTION public.fn_proba_volatila_t()')
  const v = await val(db, `SELECT pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)`)
  await db.exec(`CREATE OR REPLACE VIEW public.v_logistica_alerte_globale WITH (security_invoker = on) AS ${v.replace("'urgent'::text", "'urgent2'::text")}`)
  ok(/definitia v_logistica_alerte_globale nu e cea revizuita/.test(await eroare(aplicaMig(db)) || ''), 'definiția view-ului de alerte schimbată = refuz')
  await db.exec(`CREATE OR REPLACE VIEW public.v_logistica_alerte_globale WITH (security_invoker = on) AS ${v}`)
  const vd = await val(db, `SELECT pg_get_viewdef('public.v_declaratie_tehnica_status'::regclass, true)`)
  await db.exec(`CREATE OR REPLACE VIEW public.v_declaratie_tehnica_status WITH (security_invoker = on) AS ${vd.replace("'Container'::text", "'Container2'::text")}`)
  ok(/definitia v_declaratie_tehnica_status nu e cea revizuita/.test(await eroare(aplicaMig(db)) || ''), 'definiția declarației schimbată = refuz')
  await db.exec(`CREATE OR REPLACE VIEW public.v_declaratie_tehnica_status WITH (security_invoker = on) AS ${vd}`)
  await db.exec('ALTER VIEW public.v_logistica_alerte_globale SET (security_invoker = off)')
  ok(/security_invoker = on/.test(await eroare(aplicaMig(db)) || ''), 'view fără security_invoker = refuz')
  await db.exec('ALTER VIEW public.v_logistica_alerte_globale SET (security_invoker = on)')
  await db.exec('REVOKE SELECT ON public.v_declaratie_tehnica_status FROM anon')
  ok(/drepturile v_declaratie_tehnica_status difera/.test(await eroare(aplicaMig(db)) || ''), 'drepturi diferite pe declarație = refuz')
  await db.exec('GRANT SELECT ON public.v_declaratie_tehnica_status TO anon')
  const s0b = await STARE(db)
  const difS = Object.keys(s0).filter(k => s0[k] !== s0b[k])
  ok(difS.length === 0, 'după refuzuri: starea identică' + (difS.length ? ' — diferă: ' + difS.join(',') : ''))
  await db.exec('RESET ROLE; BEGIN; ALTER VIEW public.v_logistica_alerte_globale OWNER TO postgres; ALTER VIEW public.v_declaratie_tehnica_status OWNER TO postgres;')
  const lk = (await db.query(`SELECT c.relname::text AS r, l.mode FROM pg_locks l JOIN pg_class c ON c.oid = l.relation WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation'
    AND c.relnamespace = 'public'::regnamespace AND l.mode = 'AccessExclusiveLock' ORDER BY 1`)).rows
  await db.exec('ROLLBACK')
  ok(lk.length === 2 && lk[0].r === 'v_declaratie_tehnica_status' && lk[1].r === 'v_logistica_alerte_globale', `lock-ul de preflight doar pe cele două view-uri: ${JSON.stringify(lk)}`)
  let j = null
  try { j = await aplicaMig(db) } catch (e) { console.log('     ' + e.message) }
  ok(Array.isArray(j) && j.some(m => /^20270321a: 5 alerte inainte, 14 dupa; noi: 8 depasiri extreme \(critic, de verificat\), 1 scadente necunoscute \(urgent\); declaratia: 8 active cu service_ok schimbat$/.test(m)),
    `aplicarea ca runnerul; NOTICE-ul cu bilanțul: ${JSON.stringify(j)}`)
  ok(Array.isArray(j) && j.some(m => /^20270321a: functiile din lantul view-urilor \(toate STABLE s \/ IMMUTABLE i\): fn_ment_asteptate\(bigint,integer\) s, fn_ment_eticheta\(bigint,integer\) s, fn_ment_prag_ore\(\) i$/.test(m)),
    'NOTICE-ul cu lanțul funcțiilor (închis peste corpuri): fn_ment_asteptate, fn_ment_eticheta, fn_ment_prag_ore')
  ok(/nu e cea revizuita/.test(await eroare(aplicaMig(db)) || ''), 'a doua aplicare = refuz')
  const n1 = await md5Alerte(db), n2 = await md5Decl(db)
  console.log(`     md5 noi (pg_get_viewdef, PG 17): alerte ${n1}, declaratie ${n2}`)
  ok(MD5_REV.alerte === n1, `revenirea cere exact md5-ul definiției noi a alertelor (${MD5_REV.alerte})`)
  ok(MD5_REV.decl === n2, `revenirea cere exact md5-ul definiției noi a declarației (${MD5_REV.decl})`)
  await db.close()
}

if (ruleaza('t1')) {
  console.log('t1. comportamentul după 20270321a (praguri, filtre, 3 CTE, înainte / după, declarația, drepturile)')
  const db = await bazaNoua()
  const inainte = await toateAlertele(db)
  await aplicaMig(db)
  const ab = await verifica(db, { inainte })
  ok(ab.length === 0, 'comportament' + (ab.length ? ':\n       - ' + ab.join('\n       - ') : ''))
  await db.close()
}

if (ruleaza('t4')) {
  console.log('t4. revenirea')
  const db = await bazaNoua()
  const s0 = await STARE(db)
  ok(/nu e definitia pusa de migrare/.test(await eroare(revino(db)) || ''), 'revenirea pe o bază fără migrare = refuz')
  await aplicaMig(db)
  ok(/garda start invalida/.test(await eroare(revino(db, REV, { marcaj: false })) || ''), 'revenirea fără marcaj = refuz')
  await proprietarStrain(db, 'v_declaratie_tehnica_status', true)
  ok(/proprietarul view-urilor nu e postgres; nimic schimbat/.test(await eroare(revino(db)) || ''), 'revenirea pe view cu alt proprietar = refuz înaintea ALTER-ului')
  ok(await val(db, "SELECT pg_get_userbyid(c.relowner) FROM pg_class c WHERE c.oid = 'public.v_declaratie_tehnica_status'::regclass") === 'strain_t', 'revenirea refuzată nu a schimbat proprietarul')
  await proprietarStrain(db, 'v_declaratie_tehnica_status', false)
  const v = await val(db, `SELECT pg_get_viewdef('public.v_logistica_alerte_globale'::regclass, true)`)
  await db.exec(`CREATE OR REPLACE VIEW public.v_logistica_alerte_globale WITH (security_invoker = on) AS ${v.replace("'urgent'::text", "'urgent2'::text")}`)
  ok(/nu e definitia pusa de migrare/.test(await eroare(revino(db)) || ''), 'view schimbat după migrare = refuz al revenirii')
  await db.exec(`CREATE OR REPLACE VIEW public.v_logistica_alerte_globale WITH (security_invoker = on) AS ${v}`)
  let jr = null
  try { jr = await revino(db) } catch (e) { console.log('     ' + e.message) }
  const s1 = await STARE(db)
  const difR = Object.keys(s0).filter(k => s0[k] !== s1[k])
  ok(Array.isArray(jr) && difR.length === 0, 'aplicare → revenire: schema, drepturile, view-urile (md5 vechi), alertele și declarația = starea de dinainte'
    + (difR.length ? ' — diferă: ' + difR.map(k => `${k}: ${String(s0[k]).slice(0, 200)} ≠ ${String(s1[k]).slice(0, 200)}`).join(' | ') : ''))
  await aplicaMig(db)
  const ab = await verifica(db)
  ok(ab.length === 0, 'reaplicarea după revenire: comportamentul' + (ab.length ? ': ' + ab.join(' | ') : ''))
  await db.close()
}

if (ruleaza('t5')) {
  console.log('t5. MUTANȚI (comportament; postcondițiile rămân — un mutant refuzat la aplicare e tot prins)')
  // [din, in_] = textul trebuie să fie UNIC; [din, in_, 'prima'] = apare și în definiția inlinată din postcondiții (textul vechi, în migrare;
  // textul nou, în revenire) → se schimbă DOAR prima apariție (view-ul creat), inlinarea rămâne martor
  const aplica = (text, lista) => {
    let t = text
    for (const [din, in_, mod] of lista) {
      const n = t.split(din).length - 1
      if (mod === 'prima' ? n < 2 : n !== 1) throw new Error(`mutantul găsește textul de ${n} ori${mod === 'prima' ? ' (aștepta ≥ 2)' : ''}: ` + din.slice(0, 90))
      t = mod === 'prima' ? t.replace(din, in_) : t.split(din).join(in_)
    }
    return t
  }
  const MUT = [
    // r1 P1: forma din runda 1 — „de verificat” la orice ore necunoscute, deci și la rândul critic vechi al lui 217 (mesajul se schimbă)
    ['„de verificat” și la depășit cu ore necunoscute (forma r1: rândul critic vechi se schimbă)', [["                      WHEN (t.nivel = 'fara_ore'::text) THEN ' (ore necunoscute, de verificat)'::text\n                      WHEN (t.ore_ramase IS NULL) THEN ' (ore necunoscute)'::text\n", "                      WHEN (t.ore_ramase IS NULL) THEN ' (ore necunoscute, de verificat)'::text\n"]]],
    ['pragul „de verificat” la ore strict (-5000 rămâne cu mesajul vechi)', [['WHEN (((uf.urm_ore)::numeric - (km.ore_live)::numeric) <= (- (5000)::numeric))', 'WHEN (((uf.urm_ore)::numeric - (km.ore_live)::numeric) < (- (5000)::numeric))']]],
    // r2 P1: forma din runda 2 — marca NULL (219) dă mesaj NULL → rândul nou nu e recunoscut → postcondițiile refuză (refuz fals pe producție)
    ['mesajul nou fără COALESCE pe marcă (forma r2: marca NULL dă mesaj NULL)', [["'de verificat: revizie depășită sau kilometraj greșit — '::text || COALESCE(a.marca, ''::text))", "'de verificat: revizie depășită sau kilometraj greșit — '::text || a.marca)"]]],
    // martorul inlinat (textul vechi) greșit: fotografia „înainte” n-ar mai fi cea reală → postcondițiile refuză
    ['textul vechi inlinat în postcondiții greșit (limita de jos la km mutată)', [['AND (((uf.urm_km)::numeric - km.km_live) > (- (50000)::numeric)))', 'AND (((uf.urm_km)::numeric - km.km_live) > (- (40000)::numeric)))']]],
    ['limita de jos păstrată la km (extremele rămân ascunse)', [['AND (((uf.urm_km)::numeric - km.km_live) < (1500)::numeric))\n', 'AND (((uf.urm_km)::numeric - km.km_live) < (1500)::numeric) AND (((uf.urm_km)::numeric - km.km_live) > (- (50000)::numeric)))\n']]],
    ['limita de jos păstrată la ore', [['AND (((uf.urm_ore)::numeric - (km.ore_live)::numeric) < (200)::numeric))\n', 'AND (((uf.urm_ore)::numeric - (km.ore_live)::numeric) < (200)::numeric) AND (((uf.urm_ore)::numeric - (km.ore_live)::numeric) > (- (5000)::numeric)))\n']]],
    ['limita de jos păstrată la zile', [['AND ((uf.urm_data - CURRENT_DATE) < 30))\n', "AND ((uf.urm_data - CURRENT_DATE) < 30) AND ((uf.urm_data - CURRENT_DATE) > '-365'::integer))\n"]]],
    ['„fără ore” nu intră în alerte', [["ARRAY['depasit'::text, 'aproape'::text, 'fara_ore'::text]", "ARRAY['depasit'::text, 'aproape'::text]"]]],
    ['pragul „de verificat” la km strict (-50000 rămâne cu mesajul vechi)', [['WHEN (((uf.urm_km)::numeric - km.km_live) <= (- (50000)::numeric))', 'WHEN (((uf.urm_km)::numeric - km.km_live) < (- (50000)::numeric))']]],
    ['pragul „de verificat” la zile strict', [["WHEN ((uf.urm_data - CURRENT_DATE) <= '-365'::integer)", "WHEN ((uf.urm_data - CURRENT_DATE) < '-365'::integer)"]]],
    ['mesajul extrem fără „de verificat”', [["'de verificat: revizie depășită sau kilometraj greșit — '::text", "'Revizie km (depășită mult): '::text"]]],
    ['„fără ore” drept critic (blochează declarația ca o depășire)', [["                      WHEN (t.nivel = 'depasit'::text) THEN 'critic'::text\n                      ELSE 'urgent'::text", "                      WHEN (t.nivel = 'aproape'::text) THEN 'urgent'::text\n                      ELSE 'critic'::text"]]],
    ['declarația ignoră scadența necunoscută (service_ok true la „fără ore”)', [['              WHEN sn.activ_id IS NOT NULL THEN NULL::boolean\n', '']]],
    ['declarația: utilajul fără ore poate emite', [["              WHEN 'utilaj'::text THEN (cat.fara_service OR (sd.activ_id IS NULL AND sn.activ_id IS NULL)) AND", "              WHEN 'utilaj'::text THEN (cat.fara_service OR sd.activ_id IS NULL) AND"]]],
    ['„necunoscut” = orice urgent (nu km_ramase NULL)', [["AND g.km_ramase IS NULL\n", "AND g.nivel = 'urgent'::text\n"]]],
    ['filtrul vândut scos din revizii_km', [['WHERE ((uf.urm_km IS NOT NULL) AND (km.km_live IS NOT NULL) AND (a.vandut = false) AND (a.deep_sleep = false)', 'WHERE ((uf.urm_km IS NOT NULL) AND (km.km_live IS NOT NULL) AND (a.deep_sleep = false)', 'prima']]],
    ['filtrul „are plan pe trepte” scos din revizii_km (regula celor 3 CTE)', [["AND (((uf.urm_km)::numeric - km.km_live) < (1500)::numeric))\n              AND NOT (EXISTS (SELECT 1 FROM pe_trepte pt WHERE pt.activ_id = a.id))\n", "AND (((uf.urm_km)::numeric - km.km_live) < (1500)::numeric))\n"]]],
    ['pragul critic la km 600 (rândurile vechi se schimbă)', [["WHEN (((uf.urm_km)::numeric - km.km_live) < (500)::numeric) THEN 'critic'::text", "WHEN (((uf.urm_km)::numeric - km.km_live) < (600)::numeric) THEN 'critic'::text", 'prima']]],
  ]
  for (const [nume, lista] of MUT) {
    let text
    try { text = aplica(MIG, lista) } catch (e) { ok(false, `mutantul „${nume}”: ${e.message}`); continue }
    const db = await bazaNoua()
    const inainte = await toateAlertele(db)
    let ab
    try { await aplicaMig(db, text); ab = await verifica(db, { inainte }) } catch (e) { ab = ['refuzat la aplicare: ' + e.message.slice(0, 140)] }
    ok(ab.length > 0, `mutantul „${nume}” e prins (${ab.length}): ${ab.join(' | ').slice(0, 200) || 'NIMIC'}`)
    await db.close()
  }
  // mutanții revenirii: textul vechi repus greșit → md5-ul final diferă → refuz (nimic schimbat); martorul inlinat (textul migrării) greșit →
  // comparația pe date refuză
  for (const [nume, lista, re] of [
    ['revenirea repune alertele cu alt text', [["                      ELSE 'urgent'::text\n                  END AS nivel,\n              (((((((('Service '::text", "                      ELSE 'urgent2'::text\n                  END AS nivel,\n              (((((((('Service '::text"]], /difera de 2027/],
    ['revenirea repune declarația cu alt text', [["      cat.fara_service OR sd.activ_id IS NULL AS service_ok,", "      cat.fara_service OR sd.activ_id IS NOT NULL AS service_ok,"]], /difera de 2027/],
    ['revenirea compară cu alt text al migrării (martorul inlinat greșit)', [["'de verificat: revizie depășită sau kilometraj greșit — '::text", "'Revizie km (mult depășită): '::text"]], /alertele difera altfel decat prin randurile aduse de migrare/],
    // r2 P2: un rând dispărut cu mesaj NULL (martorul fără COALESCE pe marcă, activul 219) e STRĂIN (predicatul IS NOT TRUE), nu „al migrării”
    ['martorul inlinat fără COALESCE pe marcă (rând dispărut cu mesaj NULL = străin)', [["'de verificat: revizie depășită sau kilometraj greșit — '::text || COALESCE(a.marca, ''::text))", "'de verificat: revizie depășită sau kilometraj greșit — '::text || a.marca)"]], /alertele difera altfel decat prin randurile aduse de migrare \(noi=0, disparute straine=1\)/],
  ]) {
    let text
    try { text = aplica(REV, lista) } catch (e) { ok(false, `mutantul revenirii „${nume}”: ${e.message}`); continue }
    const db = await bazaNoua()
    await aplicaMig(db)
    const s = await STARE(db)
    const e = await eroare(revino(db, text))
    const s2 = await STARE(db)
    ok(re.test(e || '') && JSON.stringify(s) === JSON.stringify(s2), `mutantul revenirii „${nume}” e prins: ${(e || 'A TRECUT').slice(0, 160)}`)
    await db.close()
  }
  // dovada că IS NOT TRUE e cel care prinde rândul cu mesaj NULL (r2 P2): cu NOT (forma r2) același martor greșit ar fi trecut neobservat
  {
    const PRED = "WHERE (d.mesaj LIKE 'de verificat: revizie dep%' AND d.nivel = 'critic') IS NOT TRUE\n               AND (d.tip = 'revizie_ore' AND d.nivel = 'urgent' AND d.km_ramase IS NULL AND d.mesaj LIKE 'Service %(ore necunoscute, de verificat)%') IS NOT TRUE"
    const PRED_R2 = "WHERE NOT (d.mesaj LIKE 'de verificat: revizie dep%' AND d.nivel = 'critic')\n               AND NOT (d.tip = 'revizie_ore' AND d.nivel = 'urgent' AND d.km_ramase IS NULL AND d.mesaj LIKE 'Service %(ore necunoscute, de verificat)%')"
    const text = aplica(REV, [["'de verificat: revizie depășită sau kilometraj greșit — '::text || COALESCE(a.marca, ''::text))", "'de verificat: revizie depășită sau kilometraj greșit — '::text || a.marca)"], [PRED, PRED_R2]])
    const db = await bazaNoua()
    await aplicaMig(db)
    const e = await eroare(revino(db, text))
    ok(e === null, `cu NOT în loc de IS NOT TRUE, rândul dispărut cu mesaj NULL ar trece neobservat (dovada că IS NOT TRUE e necesar): ${e || 'a trecut'}`)
    await db.close()
  }
}

if (ruleaza('t6')) {
  console.log('t6. scriptul de clonă (supabase/tests/20270321a_logistica_alerte_depasiri_clona.sql) pe baza locală: mini-psql (\\set ignorat, \\ir inclus)')
  const F_CLONA = 'supabase/tests/20270321a_logistica_alerte_depasiri_clona.sql'
  const CLONA = citeste(F_CLONA)
  ok(/^[\x00-\x7f]*$/.test(CLONA), 'scriptul de clonă e doar ASCII')
  const inlinat = (text, mig = MIG, rev = REV) => text.replace(/^\\set .*$/mg, '').replace(/^\\ir (\S+)$/mg, (m, p) => {
    if (/migrations\/20270321a_/.test(p)) return mig
    if (/revenire\/20270321a_/.test(p)) return rev
    throw new Error('\\ir necunoscut: ' + p)
  })
  const ruleazaClona = async (db, text) => {
    const note = []
    await db.exec('RESET ROLE')
    try { await db.exec(text, { onNotice: n => note.push(n.message) }); return { note } }
    catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja anulată */ } return { note, err: e.message } }
  }
  const db = await bazaNoua()
  const s0 = await STARE(db)
  const r = await ruleazaClona(db, inlinat(CLONA))
  ok(!r.err && r.note.some(m => m.startsWith('PROBA_20270321a_GATA')), `scriptul de clonă trece pe baza locală (5 ascunse + 3 extreme la limită, 1 cu marca NULL, 1 fără ore, 1 depășit cu ore necunoscute): ${r.err || r.note.filter(m => /^OK /.test(m)).join(' / ').slice(0, 400)}`)
  ok(r.note.some(m => /^OK inainte: 5 alerte; 8 depasiri extreme ascunse azi \(1 cu marca necunoscuta\); 1 utilaje pe trepte fara ore; 1 depasite cu ore necunoscute \(raman identice\)$/.test(m)), `bilanțul „înainte” al scriptului: ${r.note.find(m => m.startsWith('OK inainte')) || '-'}`)
  ok(r.note.some(m => /^ {3}ascuns azi: activ 219 revizie_km \(60000 peste scadenta\) service_ok=t poate_emite=f are_rand_in_alerte=f marca_necunoscuta=t$/.test(m)), `scriptul listează activul cu marca necunoscută (fără acte: poate_emite=f): ${r.note.find(m => /activ 219/.test(m)) || '-'}`)
  const s1 = await STARE(db)
  ok(JSON.stringify(s0) === JSON.stringify(s1), 'după scriptul de clonă (ROLLBACK): starea identică')
  // mutant al migrării sub scriptul de clonă: pragul strict lasă -50000 cu mesajul vechi → scriptul trebuie să pice (refuzul vine din postcondițiile migrării sau din verificările scriptului)
  const rm = await ruleazaClona(db, inlinat(CLONA, MIG.split('WHEN (((uf.urm_km)::numeric - km.km_live) <= (- (50000)::numeric))').join('WHEN (((uf.urm_km)::numeric - km.km_live) < (- (50000)::numeric))')))
  ok(!!rm.err && !rm.note.some(m => m.startsWith('PROBA_20270321a_GATA')), `scriptul de clonă prinde migrarea mutantă: ${(rm.err || 'A TRECUT').slice(0, 160)}`)
  // mutant al scriptului: verificarea „fiecare ascuns are rând critic” scoasă → tot pică (randurile noi ≠ ascunse + fără ore rămâne) — dovada că scriptul are două plase
  const rm2 = await ruleazaClona(db, inlinat(CLONA.split("  IF v_n <> 0 THEN RAISE EXCEPTION 'PROBA %: % active ascunse fara rand critic").join("  IF false THEN RAISE EXCEPTION 'PROBA %: % active ascunse fara rand critic"),
    MIG.split("'de verificat: revizie depășită sau kilometraj greșit — '::text").join("'Revizie km (mult depășită): '::text")))
  ok(!!rm2.err && !rm2.note.some(m => m.startsWith('PROBA_20270321a_GATA')), `scriptul de clonă (cu o plasă scoasă) tot prinde mesajul greșit: ${(rm2.err || 'A TRECUT').slice(0, 160)}`)
  ok(JSON.stringify(s0) === JSON.stringify(await STARE(db)), 'după refuzuri: starea identică')
  await db.close()
}

console.log(esec ? `\nESEC: ${esec} verificari picate (${nrOk} ok)` : `\nTOTUL OK (${nrOk} verificari)`)
process.exit(esec ? 1 : 0)
