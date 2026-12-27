// Proba LOCALĂ a migrării 20270322a (Magazie / Producție: finalizarea lotului într-o singură tranzacție — RPC cu cheie de intenție, serii
// unice, view-ul loturilor incomplete) pe PGlite 0.4.x (PostgreSQL 17) — NU atinge nicio bază reală.
// Baza: rolurile Supabase + auth.uid() (claim-ul sub), postgres NOSUPERUSER ca proprietar (ca pe Supabase), scheletul
// supabase/tests/20270322a_magazie_productie_lot_schelet.sql (SCHEMA REALĂ din dump-ul auditului de noapte 26.12.2026, inclusiv constrângerea
// productie_serii_serie_key UNIQUE (serie), care EXISTĂ pe producție și pe clonă) + date de probă.
// Două baze (r5): „cu index” = scheletul ca atare (calea producției: migrarea PĂSTREAZĂ indexul existent, nu creează al ei, revenirea nu îl
// atinge) și „fără index” (constrângerea scoasă înainte de migrare: migrarea creează productie_serii_serie_unic, revenirea îl scoate).
// Secțiuni (--sectiune t0,t1,t4,t5,t6; implicit toate):
//   t0  validatorul runnerului (dacă python3 e disponibil); refuzurile (fără marcaj, serii dublate, index unic parțial pe serie, poarta Izometrie
//       roșie, TRUNCATE la client); aplicarea pe ambele baze (NOTICE-urile, marcajul de pe coloană, indexul existent neatins / al migrării creat),
//       a doua aplicare refuzată; md5 al corpului RPC = constanta din revenire; corpul curat pentru închiderea citirilor
//   t1  comportamentul, ca utilizator authenticated (pe ambele baze): finalizare completă (bucăți + serii + mișcare + lot), aceeași cheie = „deja”,
//       altă cheie = PT409, cheie refolosită, cantitate / cost schimbate, lot anulat / cantitate zecimală / inexistent / cod de serie lipsă, anon /
//       fără utilizator, ATOMICITATE (o scriere picată = nimic scris), numerotarea continuă peste seriile existente, view-ul loturilor incomplete,
//       indexurile unice (exact unul pe serie, cel așteptat)
//   t4  revenirea (pe ambele baze): refuz fără migrare / fără marcaj / cu RPC-ul schimbat / cu un obiect dependent / cu marcajul în contradicție
//       cu catalogul; aplicare → revenire → stare identică (indexul existent tot acolo) → reaplicare → același comportament
//   t5  MUTANȚI ai migrării și ai revenirii (fiecare TREBUIE prins: de postcondiții sau de comportament), fiecare pe baza unde calea lui rulează
//   t6  scriptul de clonă (psql, ASCII) rulat pe baza locală printr-un mini-psql (\set ignorat, \ir inclus), pe ambele baze + mutanți sub el
// Rulare (din rădăcina repo-ului): PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite> node supabase/tests/pglite/20270322a_magazie_productie_lot_local.mjs
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270322a_magazie_productie_lot_finalizare', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`, F_CLONA = 'supabase/tests/20270322a_magazie_productie_lot_clona.sql'
const MIG = citeste(F_MIG), REV = citeste(F_REV), SCHELET = citeste('supabase/tests/20270322a_magazie_productie_lot_schelet.sql')
const RPC = 'public.fn_productie_lot_finalizeaza(uuid,bigint,integer,numeric)'
// r6: suma și rotunjirea EXACT ca în ecran (src/productieLot.js, costTotalLot) și afișarea ca fmt() din MagazieProductie.jsx
const { costTotalLot, rotunjesteLei } = await import(pathToFileURL(join(ROOT, 'src/productieLot.js')).href)
const fmtRO = n => Number(n).toLocaleString('ro-RO', { maximumFractionDigits: 2 })
const MD5_REV = (REV.match(/IF v_p\.m IS DISTINCT FROM '([0-9a-f]{32})' OR/) || [])[1]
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
const K = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(n => ['k' + n, `0000000a-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`]))
const ziuaRO = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const AZI = ziuaRO(), AN = AZI.slice(0, 4)
const S = n => `GZP-FM8-${AN}-${String(n).padStart(4, '0')}`
// datele probei: produsul 1 (cod FM8) cu loturile 1 (3 buc, cost 150,5), 2 (2 buc, cost 20), 4 (anulat), 5 (2,5 buc), 6 (finalizat pe calea veche
// FĂRĂ serii / mișcare — cazul N1), 7 (finalizat complet, pe calea veche: seria 0007 + bucata 500 + mișcarea), 9 (finalizat parțial: 1 serie din 2,
// fără bucată); produsul 2 (fără cod de serie → FIT2) cu lotul 3 (1 buc, fără componente); produsul 3 ('---', fără cod posibil) cu lotul 8;
// produsul 4 (cod NUM) cu lotul 10 (finalizat complet, seria …-9999) și lotul 11 (2 buc, în lucru → seriile 10000, 10001: pragul lpad);
// r6: produsul 1 cu lotul 12 (1 buc, componenta 13.584999999999999 = 1,3 × 10,45 în float) și lotul 13 (1 buc, 200 de componente cu 15 zecimale)
const SN = n => `GZP-NUM-${AN}-${String(n).padStart(4, '0')}`
const DATE = `
INSERT INTO public.profiles (id, name, is_owner) VALUES ('${U.owner}', 'OWNER_T', true), ('${U.editor}', 'EDITOR_T', false), ('${U.viewer}', 'VIEWER_T', false);
INSERT INTO public.sites (id, name) VALUES (1, 'SITE_T');
INSERT INTO public.productie_produse (id, tip, denumire, dimensiune, clasa, cod_serie) OVERRIDING SYSTEM VALUE VALUES
  (1, 'flansa_multifunctionala', 'Flanșă multifuncțională', '8"', '#300', 'FM8'),
  (2, 'fiting_refulare', 'Fiting de refulare', '2"', NULL, NULL),
  (3, 'altul', '---', NULL, NULL, NULL),
  (4, 'altul', 'Număr mare', NULL, NULL, 'NUM');
INSERT INTO public.productie_loturi (id, produs_id, cod_lot, cantitate, status, data_finalizare, created_by) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'L-001', 3, 'in_lucru', NULL, '${U.editor}'),
  (2, 1, 'L-002', 2, 'in_lucru', NULL, '${U.editor}'),
  (3, 2, NULL, 1, 'in_lucru', NULL, '${U.editor}'),
  (4, 1, 'L-004', 1, 'anulat', NULL, '${U.editor}'),
  (5, 1, 'L-005', 2.5, 'in_lucru', NULL, '${U.editor}'),
  (6, 1, 'L-006', 2, 'finalizat', DATE '2026-12-01', '${U.editor}'),
  (7, 1, 'L-007', 1, 'finalizat', DATE '2026-12-02', '${U.editor}'),
  (8, 3, 'L-008', 1, 'in_lucru', NULL, '${U.editor}'),
  (9, 1, 'L-009', 2, 'finalizat', DATE '2026-12-03', '${U.editor}'),
  (10, 4, 'L-010', 1, 'finalizat', DATE '2026-12-04', '${U.editor}'),
  (11, 4, 'L-011', 2, 'in_lucru', NULL, '${U.editor}'),
  (12, 1, 'L-012', 1, 'in_lucru', NULL, '${U.editor}'),
  (13, 1, 'L-013', 1, 'in_lucru', NULL, '${U.editor}');
SELECT setval(pg_get_serial_sequence('public.productie_loturi', 'id'), 100);
SELECT setval(pg_get_serial_sequence('public.productie_produse', 'id'), 100);
INSERT INTO public.productie_lot_componente (lot_id, tip, descriere, valoare_lei) VALUES
  (1, 'materie_prima', 'Oțel', 100), (1, 'prelucrare', 'Strung', 50.5), (1, 'transport', 'fără valoare', NULL), (2, 'materie_prima', 'Oțel', 20), (7, 'materie_prima', 'x', 10),
  (12, 'materie_prima', 'Oțel 1,3 kg × 10,45 lei (cum salvează ecranul: float)', 13.584999999999999);
-- lotul 13 (r6): 200 de componente cu 15 zecimale; suma ZECIMALĂ exactă = 19.904999999999999 (rotunjită corect: 19,90), dar suma în FLOAT, cum o face
-- ecranul (199 adunări), = 19.905000000000065 → ecranul arată și trimite 19,91: diferența 0,005000000000001 e sub un ban (trece), dar peste vechea
-- toleranță de 0,005 (refuza un lot corect)
INSERT INTO public.productie_lot_componente (lot_id, tip, descriere, valoare_lei)
  SELECT 13, 'altele', 'c' || g, 0.100000000000001 FROM generate_series(1, 199) g;
INSERT INTO public.productie_lot_componente (lot_id, tip, descriere, valoare_lei) VALUES (13, 'altele', 'c200', 0.004999999999800);
INSERT INTO public.magazie_bucati (id, tip_material_id, serie, provenienta, stare, locatie_tip, created_by) VALUES
  (500, 16, '${S(7)}', 'gazpet', 'sosit', 'sediu', '${U.editor}'), (501, 16, '${SN(9999)}', 'gazpet', 'sosit', 'sediu', '${U.editor}');
SELECT setval('public.magazie_bucati_id_seq', 1000);
INSERT INTO public.productie_serii (produs_id, lot_id, serie, magazie_bucata_id, valoare_inventar) VALUES
  (1, 7, '${S(7)}', 500, 10.3), (1, 9, '${S(5)}', NULL, 1), (4, 10, '${SN(9999)}', 501, 1);
INSERT INTO public.productie_stoc_miscari (produs_id, lot_id, tip, cantitate, created_by) VALUES
  (1, 7, 'intrare_productie', 1, '${U.editor}'), (1, 9, 'intrare_productie', 2, '${U.editor}'), (4, 10, 'intrare_productie', 1, '${U.editor}');`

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
// RPC-ul ca utilizator (rolul authenticated + claim-ul sub); întoarce { r } (jsonb) sau { err, msg }
async function rpc(db, uid, cheie, lot, cant, cost, rol = 'authenticated') {
  const x = await caRol(db, rol, uid, `SELECT public.fn_productie_lot_finalizeaza($1::uuid, $2::bigint, $3::integer, $4::numeric) AS r`, [cheie, lot, cant, cost])
  return x.err ? x : { r: x.rows[0].r }
}
const numar = async db => (await q1(db, `SELECT (SELECT count(*) FROM public.magazie_bucati)::int AS bucati, (SELECT count(*) FROM public.productie_serii)::int AS serii,
  (SELECT count(*) FROM public.productie_stoc_miscari)::int AS miscari, (SELECT count(*) FROM public.productie_loturi WHERE status = 'finalizat')::int AS finalizate`))
const lot = async (db, id) => q1(db, 'SELECT id, status, cantitate::text AS cantitate, data_finalizare::text AS data_finalizare, finalizare_cheie, finalizare_cost::text AS finalizare_cost FROM public.productie_loturi WHERE id = $1', [id])
const costLot = async (db, id) => Number(await val(db, 'SELECT coalesce(sum(valoare_lei), 0)::text FROM public.productie_lot_componente WHERE lot_id = $1', [id]))

// faraIndexSerie: scoate constrângerea reală productie_serii_serie_key (calea „migrarea creează indexul ei”); implicit baza e ca producția
async function bazaNoua({ faraIndexSerie = false } = {}) {
  const db = await PGlite.create()
  for (const s of BOOT) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s")).rows[0]
  if (r.cu !== 'postgres' || r.s !== false) throw new Error('bazaNoua: rolul de livrare nu e postgres NOSUPERUSER: ' + JSON.stringify(r))
  await db.exec(SCHELET)
  if (faraIndexSerie) await db.exec('ALTER TABLE public.productie_serii DROP CONSTRAINT productie_serii_serie_key')
  await db.exec(DATE)
  const porti = await val(db, 'SELECT public.fn_izo_porti_lipsa() AS p')
  if (!Array.isArray(porti) || porti.length) throw new Error('bazaNoua: portile nu sunt verzi la pornire: ' + JSON.stringify(porti))
  db.serieDinainte = !faraIndexSerie
  return db
}
const ETICHETA = db => (db.serieDinainte ? 'baza CU index pe serie (ca producția)' : 'baza FĂRĂ index pe serie')
// indexurile unice EXACT pe productie_serii(serie): nume + definiție (predicatul testului, independent de cel din migrare)
const indexuriSerie = db => pg(db, `SELECT c.relname AS nume, pg_get_indexdef(i.indexrelid) AS def, i.indpred IS NULL AS nepartial, i.indisvalid AS valid
    FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
   WHERE i.indrelid = 'public.productie_serii'::regclass AND i.indisunique AND i.indnatts = 1
     AND i.indkey[0] = (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = i.indrelid AND a.attname = 'serie') ORDER BY c.relname`)
const DEF_SERIE_KEY = 'CREATE UNIQUE INDEX productie_serii_serie_key ON public.productie_serii USING btree (serie)'
const DEF_SERIE_UNIC = 'CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii USING btree (serie)'
const marcajSerie = db => val(db, `SELECT split_part(coalesce(col_description('public.productie_loturi'::regclass,
  (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cheie')), ''), ' | serie_unic=', 2) AS m`)
// fotografia completă (catalog + date) pentru „revenirea lasă starea identică”
const STARE = async db => (await q1(db, `SELECT jsonb_build_object(
  'col', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || coalesce(col_description(a.attrelid, a.attnum), '-'), ',' ORDER BY c.relname, a.attnum)
          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v') AND a.attnum > 0 AND NOT a.attisdropped),
  'acl', (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-') || '/' || pg_get_userbyid(c.relowner) || '/' || coalesce(c.reloptions::text, '-') || '/' || c.relrowsecurity || '/' || coalesce(obj_description(c.oid, 'pg_class'), '-'), ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  'fn', (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-') || ':' || p.prosecdef || ':' || coalesce(p.proconfig::text, '-') || ':' || p.provolatile::text || ':' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'idx', (SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY i.indexrelid::regclass::text) FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid WHERE c.relnamespace = 'public'::regnamespace),
  'pol', (SELECT string_agg(p.polname || ':' || p.polrelid::regclass::text || ':' || p.polpermissive || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY p.polname) FROM pg_policy p),
  'trg', (SELECT string_agg(t.tgname || ':' || t.tgrelid::regclass::text || ':' || t.tgtype::text || ':' || t.tgenabled::text || ':' || t.tgfoid::regprocedure::text, ',' ORDER BY t.tgname) FROM pg_trigger t WHERE NOT t.tgisinternal),
  'date', (SELECT md5(concat_ws('#', (SELECT string_agg(to_jsonb(l)::text, ';' ORDER BY l.id) FROM public.productie_loturi l), (SELECT string_agg(to_jsonb(s)::text, ';' ORDER BY s.id) FROM public.productie_serii s),
                                    (SELECT string_agg(to_jsonb(m)::text, ';' ORDER BY m.id) FROM public.productie_stoc_miscari m), (SELECT string_agg(to_jsonb(b)::text, ';' ORDER BY b.id) FROM public.magazie_bucati b))))) AS s`)).s
// poarta Izometrie roșie / verde (un superuser schimbă ștampila; postgres NOSUPERUSER nu poate comenta funcțiile altuia)
async function poarta(db, rosie) {
  await db.exec('RESET ROLE; SET SESSION AUTHORIZATION supabase_admin')
  if (rosie) await db.exec(`COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS 'porti=00000000000000000000000000000000'`)
  else await db.exec(`DO $s$ BEGIN EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii()); END $s$`)
  await db.exec('SET SESSION AUTHORIZATION postgres')
}
const md5Corp = db => val(db, `SELECT md5(replace(p.prosrc, chr(13), '')) AS m FROM pg_proc p WHERE p.oid = '${RPC}'::regprocedure`)
// textul CREATE FUNCTION al RPC-ului (pentru scenariul „corp schimbat”)
const CREATE_RPC = MIG.slice(MIG.indexOf('CREATE FUNCTION public.fn_productie_lot_finalizeaza'), MIG.indexOf('$fn$;') + '$fn$;'.length)

// ══ comportamentul (după 20270322a), ca utilizator; întoarce lista abaterilor ═══════════════════════════════════════════════════════
async function verifica(db) {
  const ab = []
  const cere = (c, m) => { if (!c) ab.push(m) }
  const aprox = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-6
  cere(JSON.stringify(await val(db, 'SELECT public.fn_izo_porti_lipsa() AS p')) === '[]', 'portile Izometrie verzi după migrare (RPC-ul INVOKER intră curat în închiderea citirilor)')
  const n0 = await numar(db)
  // 1. finalizarea lotului 1 (3 buc, cost 150,5): seriile continuă după 0007 (lotul 7, calea veche)
  const r1 = await rpc(db, U.editor, K.k1, 1, 3, 150.5)
  cere(!r1.err && r1.r?.ok === true && r1.r.deja === false && JSON.stringify(r1.r.serii) === JSON.stringify([S(8), S(9), S(10)]) && Number(r1.r.cantitate) === 3
       && aprox(r1.r.cost_total, 150.5) && aprox(r1.r.inventar_total, 155.015) && aprox(r1.r.inventar_buc, 155.015 / 3) && r1.r.data_finalizare === AZI,
    `finalizarea lotului 1: ok, 3 serii 0008..0010, cost 150,5, inventar 155,015 (+3%), data azi → ${JSON.stringify(r1)}`)
  const b = await pg(db, `SELECT b.serie, b.tip_material_id, b.provenienta, b.stare, b.locatie_tip, b.um, b.cantitate::text AS cantitate, b.dimensiune, b.furnizor, b.producator,
      b.data_receptie::text AS data_receptie, b.created_by, b.tip_cod, b.atribute, b.observatii FROM public.magazie_bucati b WHERE b.id > 501 ORDER BY b.serie`)
  cere(b.length === 3 && b.every((x, i) => x.serie === S(8 + i) && x.tip_material_id === 16 && x.provenienta === 'gazpet' && x.stare === 'sosit' && x.locatie_tip === 'sediu'
       && x.um === 'buc' && x.cantitate === '1' && x.dimensiune === '8" #300' && x.furnizor === 'Gazpet Instal (producție proprie)' && x.producator === 'Gazpet Instal + Adrom Evolution'
       && x.data_receptie === AZI && x.created_by === U.editor && x.tip_cod === null && Number(x.atribute?.lot_id) === 1 && Number(x.atribute?.produs_id) === 1
       && aprox(x.atribute?.valoare_inventar, 155.015 / 3) && x.observatii === 'Flanșă multifuncțională — L-001 · valoare inventar 51,67 lei/buc (cost + 3% pierderi tehnologice)'),
    `3 bucăți în magazia mare: tip 16, gazpet, sosit / sediu, 1 buc, dimensiune "8\\" #300", furnizor / producător ca în ecran, data azi, created_by = omul, tip_cod NULL, atribute, observații → ${JSON.stringify(b).slice(0, 600)}`)
  const s = await pg(db, `SELECT s.serie, s.produs_id::text AS produs_id, s.status, s.valoare_inventar::text AS vi, b.serie AS serie_bucata FROM public.productie_serii s
      LEFT JOIN public.magazie_bucati b ON b.id = s.magazie_bucata_id WHERE s.lot_id = 1 ORDER BY s.serie`)
  cere(s.length === 3 && s.every((x, i) => x.serie === S(8 + i) && x.serie_bucata === x.serie && x.produs_id === '1' && x.status === 'in_stoc' && aprox(x.vi, 155.015 / 3)),
    `3 serii pe lot, fiecare legată de bucata ei (magazie_bucata_id), in_stoc, valoare inventar 51,67 → ${JSON.stringify(s)}`)
  const m = await pg(db, `SELECT m.tip, m.cantitate::text AS cantitate, m.data::text AS data, m.created_by, m.note, m.produs_id::text AS produs_id FROM public.productie_stoc_miscari m WHERE m.lot_id = 1`)
  cere(m.length === 1 && m[0].tip === 'intrare_productie' && m[0].cantitate === '3' && m[0].data === AZI && m[0].created_by === U.editor && m[0].produs_id === '1'
       && m[0].note === `Finalizare L-001 · cost 150,50 lei · inventar 155,02 lei (+3%) · serii ${S(8)}…${S(10)}`,
    `o singură mișcare de stoc: intrare_productie 3 buc, azi, nota cu cost / inventar / seriile → ${JSON.stringify(m)}`)
  const l1 = await lot(db, 1)
  cere(l1.status === 'finalizat' && l1.data_finalizare === AZI && l1.finalizare_cheie === K.k1 && l1.cantitate === '3' && l1.finalizare_cost === '150.5',
    `lotul 1: finalizat azi, cu cheia k1 și costul confirmat 150,5 (conținutul legat de cheie) → ${JSON.stringify(l1)}`)
  const n1 = await numar(db)
  cere(n1.bucati === n0.bucati + 3 && n1.serii === n0.serii + 3 && n1.miscari === n0.miscari + 1 && n1.finalizate === n0.finalizate + 1, `numărători: +3 bucăți, +3 serii, +1 mișcare, +1 finalizat → ${JSON.stringify([n0, n1])}`)
  // 1b. garda componentelor (r2): lotul finalizat e închis pentru orice cale (ecran / PostgREST direct / service_role); lotul în lucru rămâne liber
  const g1 = await caRol(db, 'authenticated', U.editor, "UPDATE public.productie_lot_componente SET valoare_lei = 999 WHERE lot_id = 1 AND tip = 'materie_prima'")
  const g2 = await caRol(db, 'authenticated', U.editor, "INSERT INTO public.productie_lot_componente (lot_id, tip, descriere, valoare_lei) VALUES (1, 'altele', 'tarziu', 5)")
  const g3 = await caRol(db, 'authenticated', U.editor, 'DELETE FROM public.productie_lot_componente WHERE lot_id = 7')
  const g4 = await caRol(db, 'service_role', null, "UPDATE public.productie_lot_componente SET valoare_lei = 999 WHERE lot_id = 1 AND tip = 'materie_prima'")
  const g5 = await caRol(db, 'authenticated', U.editor, "UPDATE public.productie_lot_componente SET lot_id = 1 WHERE lot_id = 2")   // reparentare spre lot finalizat
  cere([g1, g2, g3, g4, g5].every(g => g.err === 'PT409' && g.msg === 'LOT_INCHIS') && await costLot(db, 1) === 150.5 && await costLot(db, 7) === 10 && await costLot(db, 2) === 20,
    `garda componentelor: UPDATE / INSERT / DELETE / reparentare pe lot finalizat = PT409 LOT_INCHIS (și ca service_role), costurile neschimbate → ${JSON.stringify([g1, g2, g3, g4, g5].map(g => g.err + ':' + g.msg))}`)
  const g6 = await caRol(db, 'authenticated', U.editor, "UPDATE public.productie_lot_componente SET descriere = 'Oțel S355' WHERE lot_id = 2")
  const g7 = await caRol(db, 'authenticated', U.editor, "INSERT INTO public.productie_lot_componente (lot_id, tip, descriere, valoare_lei) VALUES (8, 'altele', 'temporar', 1) RETURNING id")
  const g8 = await caRol(db, 'authenticated', U.editor, "DELETE FROM public.productie_lot_componente WHERE lot_id = 8 AND descriere = 'temporar'")
  const g9 = await caRol(db, 'authenticated', U.editor, "INSERT INTO public.productie_lot_componente (lot_id, tip, descriere, valoare_lei) VALUES (999, 'altele', 'orfan', 1)")
  cere(!g6.err && !g7.err && !g8.err && g9.err === 'PT404' && g9.msg === 'LOT_INEXISTENT' && await costLot(db, 2) === 20,
    `garda: lotul în lucru rămâne liber (UPDATE / INSERT / DELETE ok), lot inexistent = PT404 LOT_INEXISTENT → ${JSON.stringify([g6.err, g7.err, g8.err, g9.err + ':' + g9.msg])}`)
  // 2. reîncercarea cu aceeași cheie = răspunsul deja scris, nimic în plus; aceeași cheie cu ALT conținut = refuz (L04)
  const r2 = await rpc(db, U.editor, K.k1, 1, 3, 150.5)
  cere(!r2.err && r2.r?.ok === true && r2.r.deja === true && JSON.stringify(r2.r.serii) === JSON.stringify([S(8), S(9), S(10)]) && aprox(r2.r.cost_total, 150.5),
    `aceeași cheie + același conținut pe lotul finalizat: ok + deja + aceleași serii + costul confirmat → ${JSON.stringify(r2)}`)
  const r2b = await rpc(db, U.editor, K.k1, 1, 3, 150.6), r2c = await rpc(db, U.editor, K.k1, 1, 2, 150.5)
  cere(r2b.err === 'PT409' && r2b.msg === 'CHEIE_ALT_CONTINUT' && r2c.err === 'PT409' && r2c.msg === 'CHEIE_ALT_CONTINUT',
    `aceeași cheie, alt cost / altă cantitate: PT409 CHEIE_ALT_CONTINUT → ${JSON.stringify([r2b, r2c])}`)
  // 3. altă cheie pe lotul finalizat = PT409 LOT_FINALIZAT
  const r3 = await rpc(db, U.editor, K.k2, 1, 3, 150.5)
  cere(r3.err === 'PT409' && r3.msg === 'LOT_FINALIZAT', `altă cheie pe lotul finalizat: PT409 LOT_FINALIZAT → ${JSON.stringify(r3)}`)
  // 4. cheia lotului 1 pe alt lot = PT409 CHEIE_FOLOSITA
  const r4 = await rpc(db, U.editor, K.k1, 2, 2, 20)
  cere(r4.err === 'PT409' && r4.msg === 'CHEIE_FOLOSITA', `cheia folosită de alt lot: PT409 CHEIE_FOLOSITA → ${JSON.stringify(r4)}`)
  // 4b. conținutul normalizat la intrare (r3, L04): costul cu mai mult de 2 zecimale / negativ = 22023 COST_PRECIZIE (nimic scris)
  const r4b = await rpc(db, U.editor, K.k3, 2, 2, 20.004), r4c = await rpc(db, U.editor, K.k3, 2, 2, -0.01), r4d = await rpc(db, U.editor, K.k1, 1, 3, 150.501)
  cere(r4b.err === '22023' && r4b.msg === 'COST_PRECIZIE' && r4c.err === '22023' && r4c.msg === 'COST_PRECIZIE' && r4d.err === '22023' && r4d.msg === 'COST_PRECIZIE',
    `costul confirmat cu 3 zecimale / negativ (și pe lotul finalizat, înaintea comparării cu cheia): 22023 COST_PRECIZIE → ${JSON.stringify([r4b, r4c, r4d])}`)
  // 5. cantitatea / costul confirmate ≠ cele salvate = refuz
  const r5 = await rpc(db, U.editor, K.k3, 2, 3, 20), r6 = await rpc(db, U.editor, K.k3, 2, 2, 21), r6b = await rpc(db, U.editor, K.k3, 2, 2, 20.01)
  cere(r5.err === 'PT409' && r5.msg === 'CANTITATE_SCHIMBATA', `cantitatea confirmată 3 ≠ salvată 2: PT409 CANTITATE_SCHIMBATA → ${JSON.stringify(r5)}`)
  cere(r6.err === 'PT409' && r6.msg === 'COST_SCHIMBAT', `costul confirmat 21 ≠ suma componentelor 20: PT409 COST_SCHIMBAT → ${JSON.stringify(r6)}`)
  cere(r6b.err === 'PT409' && r6b.msg === 'COST_SCHIMBAT', `costul confirmat 20,01 (o schimbare reală de un ban față de suma 20): PT409 COST_SCHIMBAT → ${JSON.stringify(r6b)}`)
  // 6. lot anulat / cantitate zecimală / inexistent / produs fără cod de serie posibil
  const r7 = await rpc(db, U.editor, K.k4, 4, 1, 0), r8 = await rpc(db, U.editor, K.k4, 5, 2, 0), r9 = await rpc(db, U.editor, K.k4, 999, 1, 0), r10 = await rpc(db, U.editor, K.k4, 8, 1, 0)
  cere(r7.err === 'PT409' && r7.msg === 'LOT_STARE', `lot anulat: PT409 LOT_STARE → ${JSON.stringify(r7)}`)
  cere(r8.err === 'PT409' && r8.msg === 'CANTITATE_INVALIDA', `cantitate salvată 2,5: PT409 CANTITATE_INVALIDA → ${JSON.stringify(r8)}`)
  cere(r9.err === 'PT404' && r9.msg === 'LOT_INEXISTENT', `lot inexistent: PT404 LOT_INEXISTENT → ${JSON.stringify(r9)}`)
  cere(r10.err === 'PT409' && r10.msg === 'COD_SERIE_LIPSA', `produs fără cod de serie posibil ('---', fără dimensiune): PT409 COD_SERIE_LIPSA → ${JSON.stringify(r10)}`)
  // 6b. ștergerea unui lot în lucru cu componente: cascada trece de gardă (părintele nu mai există în tranzacție)
  await caRol(db, 'authenticated', U.editor, "INSERT INTO public.productie_lot_componente (lot_id, tip, descriere, valoare_lei) VALUES (8, 'altele', 'de sters', 1)")
  const d8 = await caRol(db, 'authenticated', U.editor, 'DELETE FROM public.productie_loturi WHERE id = 8')
  cere(!d8.err && Number(await val(db, 'SELECT count(*) FROM public.productie_lot_componente WHERE lot_id = 8')) === 0 && !(await lot(db, 8)),
    `ștergerea lotului 8 (în lucru, cu componentă): cascada FK trece de gardă, lotul și componenta dispar → ${JSON.stringify(d8)}`)
  // 7. anon / fără utilizator / parametri lipsă
  const r11 = await rpc(db, null, K.k4, 2, 2, 20, 'anon'), r12 = await rpc(db, null, K.k4, 2, 2, 20), r13 = await rpc(db, U.editor, null, 2, 2, 20)
  cere(r11.err === '42501', `anon nu poate executa RPC-ul (42501) → ${JSON.stringify(r11)}`)
  cere(r12.err === '42501' && r12.msg === 'NEAUTENTIFICAT', `authenticated fără claim (auth.uid() NULL): 42501 NEAUTENTIFICAT → ${JSON.stringify(r12)}`)
  cere(r13.err === '22023' && r13.msg === 'PARAMETRI', `cheie NULL: 22023 PARAMETRI → ${JSON.stringify(r13)}`)
  const n2 = await numar(db)
  cere(JSON.stringify(n2) === JSON.stringify(n1) && (await lot(db, 2)).status === 'in_lucru', 'niciun refuz n-a scris nimic (numărători identice, lotul 2 tot în lucru)')
  // 8. ATOMICITATE: mișcarea de stoc pică (CHECK temporar) → nimic scris (nici bucăți, nici serii, lotul rămâne în lucru, fără cheie)
  await pg(db, `ALTER TABLE public.productie_stoc_miscari ADD CONSTRAINT proba_pica CHECK (tip <> 'intrare_productie') NOT VALID`)
  const r14 = await rpc(db, U.editor, K.k5, 2, 2, 20)
  await pg(db, 'ALTER TABLE public.productie_stoc_miscari DROP CONSTRAINT proba_pica')
  const n3 = await numar(db), l2 = await lot(db, 2)
  cere(r14.err === '23514' && JSON.stringify(n3) === JSON.stringify(n1) && l2.status === 'in_lucru' && l2.finalizare_cheie === null
       && Number(await val(db, 'SELECT count(*) FROM public.productie_serii WHERE lot_id = 2')) === 0,
    `atomicitate: ultima scriere (mișcarea) pică → eroare 23514 și NIMIC scris (bucăți / serii / lot neschimbate) → ${JSON.stringify([r14, n3, l2])}`)
  // 9. apoi lotul 2 se finalizează normal, seriile continuă (0011, 0012) — același prefix, după lotul 1
  const r15 = await rpc(db, U.editor, K.k5, 2, 2, 20)
  cere(!r15.err && r15.r?.ok === true && JSON.stringify(r15.r.serii) === JSON.stringify([S(11), S(12)]) && aprox(r15.r.inventar_total, 20.6), `lotul 2 după reîncercare: ok, seriile 0011, 0012 (continuă după lotul 1) → ${JSON.stringify(r15)}`)
  // 10. produs fără cod_serie: codul din denumire + dimensiune (FIT + 2 → FIT2), cod_lot lipsă → „lot #3”, cost 0
  const r16 = await rpc(db, U.editor, K.k6, 3, 1, 0)
  const b3 = await q1(db, `SELECT b.serie, b.dimensiune, b.observatii FROM public.magazie_bucati b WHERE (b.atribute->>'lot_id') = '3'`)
  cere(!r16.err && r16.r?.ok === true && JSON.stringify(r16.r.serii) === JSON.stringify([`GZP-FIT2-${AN}-0001`]) && b3?.serie === `GZP-FIT2-${AN}-0001` && b3.dimensiune === '2"'
       && b3.observatii === 'Fiting de refulare — lot #3 · valoare inventar 0,00 lei/buc (cost + 3% pierderi tehnologice)',
    `lotul 3 (fără cod de serie / cod_lot / componente): seria GZP-FIT2-${AN}-0001, dimensiune "2\\"", observații cu „lot #3” → ${JSON.stringify([r16, b3])}`)
  // 10b. pragul numerotării (r2): după …-9999 vin …-10000 și …-10001 (seria se lungește, nu se taie)
  const r17 = await rpc(db, U.editor, K.k10, 11, 2, 0)
  const b11 = await pg(db, `SELECT b.serie FROM public.magazie_bucati b WHERE (b.atribute->>'lot_id') = '11' ORDER BY b.serie`)
  cere(!r17.err && r17.r?.ok === true && JSON.stringify(r17.r.serii) === JSON.stringify([SN(10000), SN(10001)]) && JSON.stringify(b11.map(x => x.serie)) === JSON.stringify([SN(10000), SN(10001)]),
    `lotul 11 după seria 9999: seriile ${SN(10000)}, ${SN(10001)} (5 cifre, nu tăiate la 1000) → ${JSON.stringify([r17, b11])}`)
  // 10c. r6 (P1-1): lotul 12 = componenta 1,3 × 10,45 așa cum o salvează ecranul (13.584999999999999). Ecranul calculează suma ca în LotModal
  //      (costTotalLot: float, rotunjit la bani PE ZECIMALE) → 13,58, afișat și trimis identic; serverul acceptă (sub un ban); 13,57 / 13,60 = refuz
  const c12 = (await pg(db, 'SELECT valoare_lei::text AS v FROM public.productie_lot_componente WHERE lot_id = 12 ORDER BY id')).map(x => ({ valoare_lei: Number(x.v) }))
  const cost12 = costTotalLot(c12), afisat12 = fmtRO(cost12), afisatVechi12 = fmtRO(c12.reduce((s, c) => s + c.valoare_lei, 0))
  const r18a = await rpc(db, U.editor, K.k11, 12, 1, 13.57), r18b = await rpc(db, U.editor, K.k11, 12, 1, 13.60)
  cere(r18a.err === 'PT409' && r18a.msg === 'COST_SCHIMBAT' && r18b.err === 'PT409' && r18b.msg === 'COST_SCHIMBAT' && (await lot(db, 12)).status === 'in_lucru',
    `lotul 12 (componentă 13.584999999999999): costul confirmat 13,57 / 13,60 (un ban și peste): PT409 COST_SCHIMBAT, nimic scris → ${JSON.stringify([r18a, r18b])}`)
  const r18 = await rpc(db, U.editor, K.k11, 12, 1, cost12)
  const l12 = await lot(db, 12)
  cere(cost12 === 13.58 && afisat12 === '13,58' && afisatVechi12 === '13,58' && !r18.err && r18.r?.ok === true && JSON.stringify(r18.r.serii) === JSON.stringify([S(13)])
       && l12.status === 'finalizat' && l12.finalizare_cost === '13.58' && Math.round(13.584999999999999 * 100) / 100 === 13.59,
    `lotul 12 (1,3 × 10,45 = 13.584999999999999 în float): ecranul afișează „13,58” și trimite 13.58 (Math.round pe float ar fi trimis 13.59) → finalizat, cost confirmat 13.58 → ${JSON.stringify([cost12, afisat12, r18, l12])}`)
  const r18c = await rpc(db, U.editor, K.k11, 12, 1, 13.58)
  cere(!r18c.err && r18c.r?.deja === true && Number(r18c.r.cost_total) === 13.58, `lotul 12: aceeași cheie + același cost rotunjit = „deja” → ${JSON.stringify(r18c)}`)
  // 10d. r6: lotul 13 = 200 de componente cu 15 zecimale. Suma zecimală exactă (numeric) = 19.904999999999999; suma în float a ecranului =
  //      19.905000000000065 → ecranul arată și trimite 19,91; diferența față de numeric = 0,005000000000001 (> vechea toleranță 0,005, < un ban) → ok
  const c13 = (await pg(db, 'SELECT valoare_lei::text AS v FROM public.productie_lot_componente WHERE lot_id = 13 ORDER BY id')).map(x => ({ valoare_lei: Number(x.v) }))
  const suma13 = await val(db, 'SELECT sum(valoare_lei)::text FROM public.productie_lot_componente WHERE lot_id = 13')
  const cost13 = costTotalLot(c13)
  const r19a = await rpc(db, U.editor, K.k12, 13, 1, 19.89), r19b = await rpc(db, U.editor, K.k12, 13, 1, 19.92)
  cere(r19a.err === 'PT409' && r19a.msg === 'COST_SCHIMBAT' && r19b.err === 'PT409' && r19b.msg === 'COST_SCHIMBAT',
    `lotul 13: costul confirmat 19,89 / 19,92 (un ban și peste față de 19.904999999999999): PT409 COST_SCHIMBAT → ${JSON.stringify([r19a, r19b])}`)
  const r19 = await rpc(db, U.editor, K.k12, 13, 1, cost13)
  cere(c13.length === 200 && suma13 === '19.904999999999999' && cost13 === 19.91 && fmtRO(cost13) === '19,91' && !r19.err && r19.r?.ok === true
       && JSON.stringify(r19.r.serii) === JSON.stringify([S(14)]) && (await lot(db, 13)).finalizare_cost === '19.91',
    `lotul 13 (200 componente cu 15 zecimale, suma numeric 19.904999999999999): ecranul trimite 19.91 (suma float rotunjită) → acceptat (diferență 0,005000000000001 < un ban) → ${JSON.stringify([c13.length, suma13, cost13, r19])}`)
  // 11. view-ul loturilor incomplete (ca utilizator): doar 6 (fără serii, fără mișcare) și 9 (1 serie din 2, fără bucată); 1, 2, 3, 7, 12, 13 nu
  const v = await caRol(db, 'authenticated', U.viewer, 'SELECT lot_id::text AS lot_id, cod_lot, prin_rpc, nr_serii::text AS nr_serii, nr_serii_fara_bucata::text AS fb, nr_miscari::text AS nm, cantitate_miscari::text AS cm, lipsuri FROM public.v_productie_loturi_incomplete ORDER BY lot_id')
  cere(!v.err && JSON.stringify(v.rows) === JSON.stringify([
    { lot_id: '6', cod_lot: 'L-006', prin_rpc: false, nr_serii: '0', fb: '0', nm: '0', cm: '0', lipsuri: ['serii: 0 din 2', 'fara miscare de stoc'] },
    { lot_id: '9', cod_lot: 'L-009', prin_rpc: false, nr_serii: '1', fb: '1', nm: '1', cm: '2', lipsuri: ['serii: 1 din 2', 'serii fara bucata in magazie: 1'] }]),
    `view-ul loturilor incomplete: 6 (fără serii, fără mișcare) și 9 (1 serie din 2, fără bucată); loturile complete (1, 2, 3, 7, 10, 11, 12, 13) nu apar → ${JSON.stringify(v).slice(0, 500)}`)
  cere((await caRol(db, 'anon', null, 'SELECT count(*) FROM public.v_productie_loturi_incomplete')).err === '42501', 'anon nu citește view-ul (42501)')
  cere(!(await caRol(db, 'service_role', null, 'SELECT count(*) FROM public.v_productie_loturi_incomplete')).err, 'service_role citește view-ul')
  // 12. indexurile unice: serie dublată / cheie refolosită refuzate și pe calea directă
  const d1 = await caRol(db, 'authenticated', U.editor, `INSERT INTO public.productie_serii (produs_id, lot_id, serie) VALUES (1, 7, $1)`, [S(7)])
  const d2 = await caRol(db, 'authenticated', U.editor, `UPDATE public.productie_loturi SET finalizare_cheie = $1 WHERE id = 7`, [K.k1])
  cere(d1.err === '23505' && d2.err === '23505', `indexurile unice: serie dublată 23505, cheie refolosită 23505 → ${JSON.stringify([d1, d2])}`)
  // 13. indexul unic pe serie (r5): EXACT unul, cel așteptat pe baza respectivă (existent păstrat neschimbat / al migrării creat), marcajul la fel
  const ix = await indexuriSerie(db), mk = await marcajSerie(db)
  if (db.serieDinainte) {
    cere(ix.length === 1 && ix[0].nume === 'productie_serii_serie_key' && ix[0].def === DEF_SERIE_KEY && ix[0].nepartial && ix[0].valid && mk === 'pastrat:productie_serii_serie_key',
      `indexul existent productie_serii_serie_key păstrat neschimbat (singurul pe serie), al migrării absent, marcajul „pastrat” → ${JSON.stringify([ix, mk])}`)
  } else {
    cere(ix.length === 1 && ix[0].nume === 'productie_serii_serie_unic' && ix[0].def === DEF_SERIE_UNIC && ix[0].nepartial && ix[0].valid && mk === 'creat:productie_serii_serie_unic',
      `indexul migrării productie_serii_serie_unic creat (singurul pe serie), marcajul „creat” → ${JSON.stringify([ix, mk])}`)
  }
  return ab
}

// ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
if (ruleaza('t0')) {
  console.log('t0. validatorul, refuzurile, aplicarea, md5 al corpului')
  for (const f of [F_MIG, F_REV]) {
    const v = validator(join(ROOT, f), '--fara-plafon')
    if (!v.ok && /python3|not found|No such file|command not found|Permission|Access is denied|EACCES|ENOENT/i.test(v.out) && !/^REFUZ|refuz/i.test(v.out)) {
      console.log(`  --  ${f}: validatorul nu a putut rula aici (python3 indisponibil): ${v.out.slice(0, 120)} — îl rulează coordonatoarea`)
    } else ok(v.ok && /^OK \d+ /.test(v.out), `${f} trece validatorul (fără plafon): ${v.out.slice(0, 200)}`)
  }
  ok(!!MD5_REV, `revenirea are constanta md5 a corpului RPC: ${MD5_REV}`)
  // A. baza ca producția: constrângerea productie_serii_serie_key UNIQUE (serie) e deja acolo
  let db = await bazaNoua()
  const s0 = await STARE(db)
  ok(/garda start invalida/.test(await eroare(aplicaMig(db, MIG, { marcaj: false })) || ''), 'fără marcajul runnerului: refuz')
  // poarta Izometrie roșie înainte → refuz
  await poarta(db, true)
  const eP = await eroare(aplicaMig(db))
  ok(/portile Izometrie nu sunt verzi inainte/.test(eP || ''), `poarta Izometrie roșie înainte: refuz → ${eP}`)
  await poarta(db, false)
  // TRUNCATE la un rol de client (ar ocoli garda de rând) → refuz; retras → merge
  await pg(db, 'GRANT TRUNCATE ON public.productie_lot_componente TO authenticated')
  const eT = await eroare(aplicaMig(db))
  ok(/au TRUNCATE pe productie_lot_componente/.test(eT || ''), `TRUNCATE acordat lui authenticated pe componente: refuz → ${eT}`)
  await pg(db, 'REVOKE TRUNCATE ON public.productie_lot_componente FROM authenticated')
  // un al doilea index unic pe serie, de ALT fel (parțial), pe lângă cel exact → refuz care îl numește; scos → merge
  await pg(db, 'CREATE UNIQUE INDEX proba_serie_partial ON public.productie_serii (serie) WHERE lot_id IS NOT NULL')
  const ePart = await eroare(aplicaMig(db))
  ok(/indexuri unice de alt fel sau mai multe \(proba_serie_partial \[CREATE UNIQUE INDEX proba_serie_partial ON public\.productie_serii USING btree \(serie\) WHERE \(lot_id IS NOT NULL\)\]\)/.test(ePart || ''),
    `index unic parțial pe serie pe lângă cel exact: refuz care îl numește → ${ePart}`)
  await pg(db, 'DROP INDEX public.proba_serie_partial')
  ok(JSON.stringify(await STARE(db)) === JSON.stringify(s0), 'după refuzuri: starea identică')
  const jurnal = await aplicaMig(db)
  ok(jurnal.some(m => /tipul de material 16 = "Produs finit producție"/.test(m)) && jurnal.some(m => /^20270322a: 2 loturi finalizate azi cu serii \/ bucati \/ miscare incomplete/.test(m))
     && jurnal.some(m => m === '20270322a: productie_serii(serie) are deja indexul unic "productie_serii_serie_key" exact pe (serie), nepartial si valid: se PASTREAZA, productie_serii_serie_unic nu se creeaza')
     && jurnal.some(m => /serii unice \(index existent pastrat: productie_serii_serie_key\) — gata$/.test(m)),
    `aplicarea (${ETICHETA(db)}): NOTICE cu tipul 16, 2 loturi incomplete azi (6 și 9), indexul existent PĂSTRAT, gata → ${jurnal.join(' | ').slice(0, 600)}`)
  {
    const ix = await indexuriSerie(db)
    ok(ix.length === 1 && ix[0].nume === 'productie_serii_serie_key' && ix[0].def === DEF_SERIE_KEY && await marcajSerie(db) === 'pastrat:productie_serii_serie_key'
       && (await val(db, "SELECT to_regclass('public.productie_serii_serie_unic')::text AS r")) === null
       && (await val(db, "SELECT obj_description('public.productie_serii_serie_key'::regclass, 'pg_class') AS c")) === null,
      `după aplicare: productie_serii_serie_key neschimbat (definiție, fără comentariu), singurul pe serie; productie_serii_serie_unic lipsă; marcajul coloanei „pastrat:productie_serii_serie_key” → ${JSON.stringify(ix)}`)
  }
  ok(/obiectele exista deja/.test(await eroare(aplicaMig(db)) || ''), 'a doua aplicare: refuz (există deja)')
  const m5 = await md5Corp(db)
  ok(m5 === MD5_REV, `md5 al corpului RPC pe PG17 (${m5}) = constanta din revenire`)
  const p = await q1(db, `SELECT p.prosecdef, p.provolatile, p.proconfig, p.prosrc, pg_get_userbyid(p.proowner) AS o FROM pg_proc p WHERE p.oid = '${RPC}'::regprocedure`)
  ok(p.prosecdef === false && p.provolatile === 'v' && JSON.stringify(p.proconfig) === JSON.stringify(['search_path=public, pg_temp']) && p.o === 'postgres'
     && !/\bexecute\b/i.test(p.prosrc) && !/set_config|search_path/i.test(p.prosrc) && !/fn_izo_/i.test(p.prosrc) && /\bFOR UPDATE\b/.test(p.prosrc) && /pg_advisory_xact_lock/.test(p.prosrc),
    'RPC-ul: INVOKER, volatile, search_path fixat, proprietar postgres; corpul fără SQL dinamic / set_config / fn_izo_ (închiderea citirilor), cu FOR UPDATE și lacăt consultativ')
  const tg = await q1(db, `SELECT t.tgtype, t.tgenabled, p.prosecdef, p.prosrc, md5(replace(p.prosrc, chr(13), '')) AS m, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
    FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgrelid = 'public.productie_lot_componente'::regclass AND NOT t.tgisinternal`)
  ok(tg && tg.tgtype === 31 && tg.tgenabled === 'O' && tg.prosecdef === false && /FOR SHARE/.test(tg.prosrc) && !/magazie_bucati/.test(tg.prosrc) && tg.auth_exec === false
     && tg.m === (REV.match(/IF v_g\.m IS DISTINCT FROM '([0-9a-f]{32})' OR/) || [])[1],
    `garda componentelor: trigger BEFORE ROW INSERT / UPDATE / DELETE (tgtype 31), activ, funcție INVOKER cu FOR SHARE pe lot, fără magazie_bucati, fără EXECUTE pentru authenticated; md5 = constanta din revenire → ${JSON.stringify([tg?.tgtype, tg?.tgenabled, tg?.m])}`)
  await db.close()
  // B. baza FĂRĂ index pe serie: dublurile refuzate cu nume; aplicarea creează indexul migrării, cu comentariul și marcajul lui
  db = await bazaNoua({ faraIndexSerie: true })
  const s0b = await STARE(db)
  await pg(db, `INSERT INTO public.productie_serii (produs_id, lot_id, serie) VALUES (1, 9, '${S(5)}')`)
  const eDub = await eroare(aplicaMig(db))
  ok(/1 serii dublate in productie_serii \(GZP-FM8-\d{4}-0005 x2\)/.test(eDub || ''), `serii dublate (${ETICHETA(db)}): refuz care le numește → ${eDub}`)
  await pg(db, `DELETE FROM public.productie_serii WHERE ctid = (SELECT max(ctid) FROM public.productie_serii WHERE serie = '${S(5)}')`)
  ok(JSON.stringify(await STARE(db)) === JSON.stringify(s0b), 'după refuz: starea identică')
  const jurnalB = await aplicaMig(db)
  ok(jurnalB.some(m => m === '20270322a: productie_serii(serie) nu are index unic: se creeaza productie_serii_serie_unic') && jurnalB.some(m => /serii unice \(index creat: productie_serii_serie_unic\) — gata$/.test(m)),
    `aplicarea (${ETICHETA(db)}): NOTICE „se creeaza productie_serii_serie_unic”, gata → ${jurnalB.join(' | ').slice(0, 400)}`)
  {
    const ix = await indexuriSerie(db)
    ok(ix.length === 1 && ix[0].nume === 'productie_serii_serie_unic' && ix[0].def === DEF_SERIE_UNIC && await marcajSerie(db) === 'creat:productie_serii_serie_unic'
       && (await val(db, "SELECT obj_description('public.productie_serii_serie_unic'::regclass, 'pg_class') AS c")) === '20270322a: seriile produselor finite sunt unice in baza (nu doar prin numerotarea din ecran)',
      `după aplicare: productie_serii_serie_unic creat (definiție + comentariu), singurul pe serie; marcajul coloanei „creat:productie_serii_serie_unic” → ${JSON.stringify(ix)}`)
  }
  ok(/obiectele exista deja/.test(await eroare(aplicaMig(db)) || ''), 'a doua aplicare: refuz (există deja)')
  await db.close()
}

if (ruleaza('t1')) {
  console.log('t1. comportamentul (ca utilizator), atomicitatea, view-ul, indexurile — pe ambele baze')
  for (const faraIndexSerie of [false, true]) {
    const db = await bazaNoua({ faraIndexSerie })
    await aplicaMig(db)
    const ab = await verifica(db)
    for (const a of ab) ok(false, a)
    ok(ab.length === 0, `comportamentul după 20270322a (${ETICHETA(db)}): ${ab.length} abateri`)
    await db.close()
  }
}

if (ruleaza('t4')) {
  console.log('t4. revenirea')
  const db = await bazaNoua()
  ok(/obiectele migrarii lipsesc/.test(await eroare(revino(db)) || ''), 'revenire pe bază fără migrare: refuz')
  const s0 = await STARE(db)
  await aplicaMig(db)
  const s1 = await STARE(db)
  ok(/garda start invalida/.test(await eroare(revino(db, REV, { marcaj: false })) || ''), 'revenire fără marcaj: refuz')
  // RPC-ul schimbat (corp) → refuz; pus la loc → merge
  await pg(db, CREATE_RPC.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION').replace('v_inv_total := v_cost * 1.03;', 'v_inv_total := v_cost * 1.04;'))
  const eC = await eroare(revino(db))
  ok(/nu e exact cea pusa de 20270322a/.test(eC || ''), `revenire cu corpul RPC schimbat: refuz → ${(eC || '').slice(0, 160)}`)
  await pg(db, CREATE_RPC.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'))
  ok(await md5Corp(db) === MD5_REV, 'corpul pus la loc (md5 = constanta)')
  // atribut schimbat → refuz; pus la loc
  await pg(db, `ALTER FUNCTION ${RPC} SECURITY DEFINER`)
  ok(/nu e exact cea pusa/.test(await eroare(revino(db)) || ''), 'revenire cu RPC-ul făcut DEFINER: refuz')
  await pg(db, `ALTER FUNCTION ${RPC} SECURITY INVOKER`)
  // garda componentelor schimbată (DEFINER) / triggerul dezactivat / comentariul view-ului (amprenta definiției) schimbat → refuz; puse la loc
  await pg(db, 'ALTER FUNCTION public.fn_productie_lot_componente_garda() SECURITY DEFINER')
  ok(/fn_productie_lot_componente_garda nu e exact/.test(await eroare(revino(db)) || ''), 'revenire cu garda componentelor făcută DEFINER: refuz')
  await pg(db, 'ALTER FUNCTION public.fn_productie_lot_componente_garda() SECURITY INVOKER')
  await pg(db, 'ALTER TABLE public.productie_lot_componente DISABLE TRIGGER trg_productie_lot_componente_garda')
  ok(/trg_productie_lot_componente_garda nu e exact/.test(await eroare(revino(db)) || ''), 'revenire cu triggerul dezactivat: refuz')
  await pg(db, 'ALTER TABLE public.productie_lot_componente ENABLE TRIGGER trg_productie_lot_componente_garda')
  const comentariuView = await val(db, "SELECT obj_description('public.v_productie_loturi_incomplete'::regclass, 'pg_class')")
  ok(/ \| def=[0-9a-f]{32}$/.test(comentariuView || ''), `comentariul view-ului poartă md5-ul definiției scris la aplicare → ${String(comentariuView).slice(-45)}`)
  await pg(db, "COMMENT ON VIEW public.v_productie_loturi_incomplete IS 'altceva'")
  ok(/v_productie_loturi_incomplete nu e exact view-ul migrarii/.test(await eroare(revino(db)) || ''), 'revenire cu amprenta definiției view-ului schimbată: refuz')
  await pg(db, `COMMENT ON VIEW public.v_productie_loturi_incomplete IS '${String(comentariuView).replace(/'/g, "''")}'`)
  ok(JSON.stringify(await STARE(db)) === JSON.stringify(s1), 'comentariul view-ului pus la loc (starea de după migrare)')
  // un obiect dependent de view → refuz; scos → merge
  await pg(db, 'CREATE VIEW public.v_proba_dep AS SELECT lot_id FROM public.v_productie_loturi_incomplete')
  ok(/alt obiect depinde de RPC \/ garda \/ view/.test(await eroare(revino(db)) || ''), 'revenire cu un view dependent: refuz')
  await pg(db, 'DROP VIEW public.v_proba_dep')
  // r5: marcajul „pastrat” în contradicție cu catalogul (cineva a pus între timp și indexul migrării) → refuz; scos → merge
  await pg(db, 'CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii (serie)')
  const eIx = await eroare(revino(db))
  ok(/marcajul spune ca migrarea a pastrat indexul "productie_serii_serie_key" pe serie, dar catalogul arata altceva \(2 indexuri unice exact pe serie/.test(eIx || ''),
    `revenire cu al doilea index unic pe serie (al migrării, pus manual) sub marcajul „pastrat”: refuz → ${(eIx || '').slice(0, 200)}`)
  await pg(db, 'DROP INDEX public.productie_serii_serie_unic')
  // r5: marcajul deciziei șters din comentariul coloanei → refuz (revenirea nu ghicește); pus la loc → merge
  const comentariuCheie = await val(db, "SELECT col_description('public.productie_loturi'::regclass, (SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = 'public.productie_loturi'::regclass AND a.attname = 'finalizare_cheie')) AS c")
  ok(/ \| serie_unic=pastrat:productie_serii_serie_key$/.test(comentariuCheie || ''), `comentariul coloanei finalizare_cheie poartă decizia → ${String(comentariuCheie).slice(-60)}`)
  await pg(db, "COMMENT ON COLUMN public.productie_loturi.finalizare_cheie IS 'altceva'")
  ok(/marcajul deciziei pe indexul seriei lipseste/.test(await eroare(revino(db)) || ''), 'revenire fără marcajul deciziei pe coloană: refuz')
  await pg(db, `COMMENT ON COLUMN public.productie_loturi.finalizare_cheie IS '${String(comentariuCheie).replace(/'/g, "''")}'`)
  ok(JSON.stringify(await STARE(db)) === JSON.stringify(s1), 'după refuzurile revenirii: starea de după migrare, identică')
  const j = await revino(db)
  ok(j.some(m => /^20270322a revenire: 0 loturi finalizate prin RPC isi pierd cheia/.test(m)), `revenirea: NOTICE cu loturile care pierd cheia (0 aici) → ${j.join(' | ').slice(0, 300)}`)
  ok(j.some(m => m === '20270322a revenire: indexul unic pe serie "productie_serii_serie_key" era dinaintea migrarii: ramane'), 'revenirea: NOTICE că indexul existent pe serie rămâne')
  ok(JSON.stringify(await STARE(db)) === JSON.stringify(s0), 'aplicare → revenire: stare identică cu cea de dinainte (catalog + date; productie_serii_serie_key tot acolo)')
  ok(/obiectele migrarii lipsesc/.test(await eroare(revino(db)) || ''), 'a doua revenire: refuz')
  await aplicaMig(db)
  ok(JSON.stringify(await STARE(db)) === JSON.stringify(s1), 'reaplicarea: stare identică cu prima aplicare')
  const ab = await verifica(db)
  for (const a of ab) ok(false, a)
  ok(ab.length === 0, `comportamentul după reaplicare: ${ab.length} abateri`)
  // revenirea după ce RPC-ul a scris: cheile se pierd din tabel, dar DOVADA (lot, cheie, cost) e scrisă în NOTICE-uri; datele rămân
  const n = await numar(db)
  const j2 = await revino(db)
  const dovezi = j2.filter(m => /^20270322a revenire: dovada lot \d+ \(/.test(m))
  ok(j2.some(m => /^20270322a revenire: 6 loturi finalizate prin RPC isi pierd cheia/.test(m)) && JSON.stringify(await numar(db)) === JSON.stringify(n)
     && dovezi.length === 6 && dovezi[0] === `20270322a revenire: dovada lot 1 (L-001): cheie ${K.k1}, cost confirmat 150.5, finalizat ${AZI}`
     && dovezi[2] === `20270322a revenire: dovada lot 3 (-): cheie ${K.k6}, cost confirmat 0, finalizat ${AZI}` && /dovada lot 11 \(L-011\): cheie 0000000a-0000-4000-8000-000000000010, cost confirmat 0/.test(dovezi[3])
     && dovezi[4] === `20270322a revenire: dovada lot 12 (L-012): cheie ${K.k11}, cost confirmat 13.58, finalizat ${AZI}` && /dovada lot 13 \(L-013\): cheie 0000000a-0000-4000-8000-000000000012, cost confirmat 19.91/.test(dovezi[5]),
    `revenirea după 6 finalizări prin RPC: NOTICE „6 loturi … pierd cheia” + 6 NOTICE-uri „dovada lot … cheie … cost …” (12: 13.58, 13: 19.91), bucățile / seriile / mișcările rămân → ${dovezi.join(' | ').slice(0, 400)}`)
  await db.close()
  // baza FĂRĂ index pe serie: revenirea scoate indexul migrării; marcajul „creat” fără index → refuz; pus la loc → merge
  console.log('     revenirea pe baza fără index pe serie')
  {
    const db2 = await bazaNoua({ faraIndexSerie: true })
    const s0b = await STARE(db2)
    await aplicaMig(db2)
    const s1b = await STARE(db2)
    await pg(db2, 'DROP INDEX public.productie_serii_serie_unic')
    ok(/marcajul spune ca migrarea a creat productie_serii_serie_unic, dar indexul lipseste/.test(await eroare(revino(db2)) || ''), `revenire cu indexul migrării șters sub marcajul „creat”: refuz (${ETICHETA(db2)})`)
    await pg(db2, DEF_SERIE_UNIC)
    await pg(db2, `COMMENT ON INDEX public.productie_serii_serie_unic IS '20270322a: seriile produselor finite sunt unice in baza (nu doar prin numerotarea din ecran)'`)
    ok(JSON.stringify(await STARE(db2)) === JSON.stringify(s1b), 'indexul migrării pus la loc (starea de după migrare)')
    const jb = await revino(db2)
    ok(!jb.some(m => /era dinaintea migrarii: ramane/.test(m)) && (await indexuriSerie(db2)).length === 0, 'revenirea scoate indexul migrării (niciun index unic pe serie rămas, fără NOTICE „ramane”)')
    ok(JSON.stringify(await STARE(db2)) === JSON.stringify(s0b), `aplicare → revenire (${ETICHETA(db2)}): stare identică cu cea de dinainte`)
    await aplicaMig(db2)
    ok(JSON.stringify(await STARE(db2)) === JSON.stringify(s1b), 'reaplicarea: stare identică cu prima aplicare')
    const ab = await verifica(db2)
    for (const a of ab) ok(false, a)
    ok(ab.length === 0, `comportamentul după reaplicare (${ETICHETA(db2)}): ${ab.length} abateri`)
    await db2.close()
  }
}

if (ruleaza('t5')) {
  console.log('t5. MUTANȚI (fiecare trebuie prins: postcondiții sau comportament)')
  // [din, in_, ori = 1]: textul trebuie găsit de EXACT `ori` ori (implicit o dată); „ori” > 1 doar când aceeași gardă e scrisă în PRE și în POST
  const aplica = (text, lista) => {
    let t = text
    for (const [din, in_, ori = 1] of lista) {
      const n = t.split(din).length - 1
      if (n !== ori) throw new Error(`mutantul găsește textul de ${n} ori (așteptat ${ori}): ` + din.slice(0, 90))
      t = t.split(din).join(in_)
    }
    return t
  }
  const PRE_PORTI = `  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270322a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
`
  const MUT = [
    ['RPC-ul DEFINER (ar ocoli RLS-ul omului și ar face poarta Izometrie roșie)', [['VOLATILE SECURITY INVOKER SET search_path', 'VOLATILE SECURITY DEFINER SET search_path']]],
    ['SQL dinamic în corp (închiderea citirilor)', [['  IF v_uid IS NULL THEN\n', "  IF v_uid IS NULL THEN\n    EXECUTE 'SELECT 1';\n"]]],
    ['orice cheie pe lotul finalizat = „deja” (dublura ar fi ascunsă)', [['IF v_lot.finalizare_cheie IS NOT DISTINCT FROM p_cheie THEN', 'IF true THEN']]],
    ['cheia folosită de alt lot nu mai e refuzată cu nume', [['AND x.id <> p_lot_id) THEN', 'AND false) THEN']]],
    ['toleranța costului nelimitată', [['IF abs(v_cost - p_cost_total) >= 0.01 THEN', 'IF abs(v_cost - p_cost_total) > 1e9 THEN']]],
    // r6: vechea toleranță (> 0,005) refuză lotul 13 (suma float a ecranului 19,91 vs numeric 19.904999999999999: diferență 0,005000000000001)
    ['toleranța veche a costului (> 0.005: refuză un lot corect rotunjit de ecran)', [['IF abs(v_cost - p_cost_total) >= 0.01 THEN', 'IF abs(v_cost - p_cost_total) > 0.005 THEN']]],
    ['toleranța costului la un ban inclusiv (> 0.01: o schimbare reală de un ban ar trece)', [['IF abs(v_cost - p_cost_total) >= 0.01 THEN', 'IF abs(v_cost - p_cost_total) > 0.01 THEN']]],
    ['cantitatea confirmată comparată greșit', [['IF p_cantitate::numeric <> v_lot.cantitate THEN', 'IF p_cantitate::numeric < v_lot.cantitate THEN']]],
    ['numerotarea ignoră seriile existente', [['SELECT coalesce(max(substr(s.serie, length(v_prefix) + 1)::integer), 0) INTO v_nr', 'SELECT 0 INTO v_nr']]],
    ['lotul nu devine finalizat', [["UPDATE public.productie_loturi l SET status = 'finalizat', data_finalizare = v_azi, finalizare_cheie = p_cheie", "UPDATE public.productie_loturi l SET status = 'in_lucru', data_finalizare = v_azi, finalizare_cheie = p_cheie"]]],
    ['cheia nu se scrie pe lot (reîncercarea ar fi refuzată)', [['finalizare_cheie = p_cheie, finalizare_cost = p_cost_total\n   WHERE l.id = p_lot_id', 'finalizare_cheie = NULL, finalizare_cost = p_cost_total\n   WHERE l.id = p_lot_id']]],
    ['costul confirmat nu se scrie pe lot („deja” ar refuza mereu)', [['finalizare_cheie = p_cheie, finalizare_cost = p_cost_total\n   WHERE l.id = p_lot_id', 'finalizare_cheie = p_cheie, finalizare_cost = NULL\n   WHERE l.id = p_lot_id']]],
    ['„deja” fără verificarea conținutului (cheia nelegată de ce s-a confirmat, L04)', [['IF p_cantitate::numeric <> v_lot.cantitate OR v_lot.finalizare_cost IS DISTINCT FROM p_cost_total THEN', 'IF false THEN']]],
    ['costul neverificat la intrare (zecimale în plus / negativ acceptate; „același conținut” n-ar mai fi exact)', [['IF p_cost_total < 0 OR p_cost_total > 1000000000 OR p_cost_total <> round(p_cost_total, 2) THEN', 'IF false THEN']]],
    ['garda fără ordinea crescătoare a loturilor (L06 la reparentare)', [["SELECT coalesce(array_agg(x ORDER BY x), '{}'::bigint[]) INTO v_ids", "SELECT coalesce(array_agg(x), '{}'::bigint[]) INTO v_ids"]]],
    ['preflight-ul nu mai refuză TRUNCATE la rolurile de client', [["  IF has_table_privilege('anon', 'public.productie_lot_componente', 'TRUNCATE')\n     OR has_table_privilege('authenticated', 'public.productie_lot_componente', 'TRUNCATE') THEN", '  IF false THEN']], 'truncate'],
    ['seria se taie peste 9999 (lpad fix la 4)', [["lpad(v_nr::text, greatest(4, length(v_nr::text)), '0')", "lpad(v_nr::text, 4, '0')"]]],
    ['garda componentelor nu refuză lotul finalizat', [["IF v_status = 'finalizat' THEN\n      RAISE EXCEPTION 'LOT_INCHIS'", "IF false THEN\n      RAISE EXCEPTION 'LOT_INCHIS'"]]],
    ['garda fără FOR SHARE pe lot (protocolul de lock rupt)', [['WHERE l.id = v_lot_id FOR SHARE;', 'WHERE l.id = v_lot_id;']]],
    ['garda DEFINER (ar vedea loturi pe care omul nu le vede)', [['RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER', 'RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER']]],
    ['triggerul componentelor necreat', [['CREATE TRIGGER trg_productie_lot_componente_garda BEFORE INSERT OR UPDATE OR DELETE ON public.productie_lot_componente\n  FOR EACH ROW EXECUTE FUNCTION public.fn_productie_lot_componente_garda();\n', '']]],
    ['triggerul doar pe UPDATE (INSERT / DELETE ar trece)', [['BEFORE INSERT OR UPDATE OR DELETE ON public.productie_lot_componente', 'BEFORE UPDATE ON public.productie_lot_componente']]],
    ['mișcarea de stoc cu cantitate greșită', [["'intrare_productie', p_cantitate, v_azi,", "'intrare_productie', 1, v_azi,"]]],
    ['seria fără legătura la bucată', [['VALUES (v_lot.produs_id, p_lot_id, v_serie, v_bucata, v_inv_buc);', 'VALUES (v_lot.produs_id, p_lot_id, v_serie, NULL, v_inv_buc);']]],
    ['view-ul nu mai spune „fara miscare de stoc”', [["CASE WHEN m.nr_miscari = 0 THEN 'fara miscare de stoc'", "CASE WHEN false THEN 'fara miscare de stoc'"]]],
    ['view-ul fără security_invoker', [['CREATE VIEW public.v_productie_loturi_incomplete WITH (security_invoker = on) AS', 'CREATE VIEW public.v_productie_loturi_incomplete AS']]],
    ['anon primește EXECUTE', [['FROM PUBLIC, anon;\nGRANT EXECUTE', 'FROM PUBLIC;\nGRANT EXECUTE']]],
    ['indexul unic pe serie lipsește (baza fără index)', [['    CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii (serie);', '    CREATE INDEX productie_serii_serie_unic ON public.productie_serii (serie);']], null, 'fara'],
    ['preflight-ul nu mai refuză seriile dublate (baza fără index)', [["IF v_nr > 0 THEN\n    RAISE EXCEPTION '20270322a: % serii dublate", "IF false THEN\n    RAISE EXCEPTION '20270322a: % serii dublate"]], 'dubluri', 'fara'],
    ['fără PRE pe porțile Izometrie', [[PRE_PORTI, '']], 'poarta'],
    // r5: indexul unic existent pe serie
    ['migrarea creează indexul ei și când există unul (dublare)', [['  IF v_pastrat IS NULL THEN\n    CREATE UNIQUE INDEX', '  IF true THEN\n    CREATE UNIQUE INDEX']]],
    ['migrarea înlocuiește indexul existent cu al ei (șters + creat sub același marcaj)', [[
      "    EXECUTE format('COMMENT ON COLUMN public.productie_loturi.finalizare_cheie IS %L', v_text || ' | serie_unic=pastrat:' || substr(v_pastrat, 34));",
      "    EXECUTE format('ALTER TABLE public.productie_serii DROP CONSTRAINT %I', substr(v_pastrat, 34));\n    CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii (serie);\n"
        + "    EXECUTE format('COMMENT ON COLUMN public.productie_loturi.finalizare_cheie IS %L', v_text || ' | serie_unic=pastrat:' || substr(v_pastrat, 34));"]]],
    ['marcajul deciziei („pastrat”) nu se scrie pe coloană (revenirea n-ar mai ști)', [["v_text || ' | serie_unic=pastrat:' || substr(v_pastrat, 34));", 'v_text);']]],
    ['preflight-ul ia un index parțial drept index exact pe serie (baza fără index + index parțial)', [['AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indisvalid AND i.indisready AND i.indislive', 'AND i.indexprs IS NULL AND i.indisvalid AND i.indisready AND i.indislive', 2]], 'partial', 'fara'],
  ]
  for (const [nume, lista, mod, baza] of MUT) {
    let text
    try { text = aplica(MIG, lista) } catch (e) { ok(false, `mutantul „${nume}”: ${e.message}`); continue }
    const db = await bazaNoua({ faraIndexSerie: baza === 'fara' })
    if (mod === 'partial') {
      // un index unic PARȚIAL pe serie: originalul refuză („alt fel”); mutantul îl ia drept bun, nu creează al lui → comportamentul îl prinde
      await pg(db, 'CREATE UNIQUE INDEX proba_serie_partial ON public.productie_serii (serie) WHERE lot_id IS NOT NULL')
      const eOrig = await eroare(aplicaMig(db))
      ok(/indexuri unice de alt fel sau mai multe \(proba_serie_partial/.test(eOrig || ''), `mutantul „${nume}”: originalul refuză indexul parțial (${(eOrig || '').slice(0, 100)})`)
      const e = await eroare(aplicaMig(db, text))
      if (e) { ok(true, `mutantul „${nume}”: prins la aplicare (${e.slice(0, 110)})`); await db.close(); continue }
      const ab = await verifica(db)
      ok(ab.length > 0, `mutantul „${nume}”: prins de comportament (${ab.length} abateri; prima: ${(ab[0] || '').slice(0, 140)})`)
      await db.close(); continue
    }
    if (mod === 'poarta') {
      // PRE-ul porților e singura plasă: POST-ul recalculează ștampilele (poarta redevine verde), deci fără PRE mutantul TRECE pe o poartă roșie
      await poarta(db, true)
      const eOrig = await eroare(aplicaMig(db)), eMut = await eroare(aplicaMig(db, text))
      ok(/nu sunt verzi inainte/.test(eOrig || '') && eMut === null, `mutantul „${nume}”: originalul refuză pe poarta roșie, mutantul trece → PRE-ul e plasa (${(eOrig || '').slice(0, 80)} / ${eMut || 'a trecut'})`)
      await db.close(); continue
    }
    if (mod === 'truncate') {
      await pg(db, 'GRANT TRUNCATE ON public.productie_lot_componente TO authenticated')
      const eOrig = await eroare(aplicaMig(db)), eMut = await eroare(aplicaMig(db, text))
      ok(/au TRUNCATE pe productie_lot_componente/.test(eOrig || '') && eMut === null, `mutantul „${nume}”: originalul refuză cu TRUNCATE acordat, mutantul trece → preflight-ul e plasa (${(eOrig || '').slice(0, 80)} / ${eMut || 'a trecut'})`)
      await db.close(); continue
    }
    if (mod === 'dubluri') {
      await pg(db, `INSERT INTO public.productie_serii (produs_id, lot_id, serie) VALUES (1, 9, '${S(5)}')`)
      const e = await eroare(aplicaMig(db, text))
      ok(!!e && !/serii dublate/.test(e) && /productie_serii_serie_unic|duplicate key|could not create unique index/i.test(e), `mutantul „${nume}”: prins la crearea indexului unic (${(e || 'A TRECUT').slice(0, 120)})`)
      await db.close(); continue
    }
    const e = await eroare(aplicaMig(db, text))
    if (e) { ok(true, `mutantul „${nume}”: prins la aplicare (${e.slice(0, 110)})`); await db.close(); continue }
    const ab = await verifica(db)
    ok(ab.length > 0, `mutantul „${nume}”: prins de comportament (${ab.length} abateri; prima: ${(ab[0] || '').slice(0, 140)})`)
    await db.close()
  }
  // mutanții revenirii
  console.log('     mutanții revenirii')
  {
    const db = await bazaNoua(); await aplicaMig(db)
    await pg(db, CREATE_RPC.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION').replace('v_inv_total := v_cost * 1.03;', 'v_inv_total := v_cost * 1.04;'))
    const text = aplica(REV, [[`IF v_p.m IS DISTINCT FROM '${MD5_REV}' OR`, 'IF false OR']])
    const eOrig = await eroare(revino(db)), eMut = await eroare(revino(db, text, { final: 'ROLLBACK' }))
    ok(/nu e exact cea pusa/.test(eOrig || '') && eMut === null, `mutantul revenirii „fără amprenta corpului”: originalul refuză un RPC schimbat, mutantul l-ar șterge → amprenta e plasa (${eMut || 'a trecut'})`)
    await db.close()
  }
  for (const [nume, lista, baza] of [
    ['coloana finalizare_cheie nu se scoate', [['ALTER TABLE public.productie_loturi DROP COLUMN finalizare_cheie;\n', '']]],
    ['coloana finalizare_cost nu se scoate', [['ALTER TABLE public.productie_loturi DROP COLUMN finalizare_cost;\n', '']]],
    ['indexul seriilor (al migrării) nu se scoate (baza fără index)', [['    DROP INDEX public.productie_serii_serie_unic;\n', '']], 'fara'],
    ['revenirea șterge indexul existent păstrat (baza ca producția)', [[
      `    RAISE NOTICE '20270322a revenire: indexul unic pe serie "%" era dinaintea migrarii: ramane', substr(current_setting('gazpet.r20270322a_serie_pastrat', true), 34);`,
      "    EXECUTE format('ALTER TABLE public.productie_serii DROP CONSTRAINT %I', substr(current_setting('gazpet.r20270322a_serie_pastrat', true), 34));"]]],
    ['view-ul nu se scoate', [['DROP VIEW public.v_productie_loturi_incomplete;\n', '']]],
    ['triggerul componentelor nu se scoate', [['DROP TRIGGER trg_productie_lot_componente_garda ON public.productie_lot_componente;\n', '']]],
    ['funcția gărzii nu se scoate', [['DROP FUNCTION public.fn_productie_lot_componente_garda();\n', '']]],
  ]) {
    let text
    try { text = aplica(REV, lista) } catch (e) { ok(false, `mutantul revenirii „${nume}”: ${e.message}`); continue }
    const db = await bazaNoua({ faraIndexSerie: baza === 'fara' }); await aplicaMig(db)
    const e = await eroare(revino(db, text))
    ok(!!e && /mai exista|depinde|depend on it|does not exist|nu sunt verzi|nu mai e acolo neschimbat/.test(e), `mutantul revenirii „${nume}”: prins (${(e || 'A TRECUT').slice(0, 120)})`)
    await db.close()
  }
}

if (ruleaza('t6')) {
  console.log(`t6. scriptul de clonă (${F_CLONA}) pe baza locală: mini-psql (\\set ignorat, \\ir inclus)`)
  const CLONA = citeste(F_CLONA)
  ok(/^[\x00-\x7f]*$/.test(CLONA), 'scriptul de clonă e doar ASCII')
  const inlinat = (text, mig = MIG, rev = REV) => text.replace(/^\\set .*$/mg, '').replace(/^\\ir (\S+)$/mg, (m, p) => {
    if (/migrations\/20270322a_/.test(p)) return mig
    if (/revenire\/20270322a_/.test(p)) return rev
    throw new Error('\\ir necunoscut: ' + p)
  })
  const ruleazaClona = async (db, text) => {
    const note = []
    await db.exec('RESET ROLE')
    try { await db.exec(text, { onNotice: n => note.push(n.message) }); return { note } }
    catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja anulată */ } return { note, err: e.message } }
  }
  // baza fără index (calea „creat”) și, la urmă, baza ca producția (calea „pastrat”) — pe aceasta rulează și mutanții de sub script
  {
    const dbF = await bazaNoua({ faraIndexSerie: true })
    const sF = await STARE(dbF)
    const rF = await ruleazaClona(dbF, inlinat(CLONA))
    ok(!rF.err && rF.note.some(m => m.startsWith('PROBA_20270322a_GATA')), `scriptul de clonă trece pe ${ETICHETA(dbF)}: ${rF.err || rF.note.filter(m => /^OK /.test(m)).join(' / ').slice(0, 300)}`)
    ok(rF.note.some(m => /; index unic pe serie: niciunul$/.test(m)) && rF.note.some(m => /^OK dupa migrare: .*indexul pe serie: creat productie_serii_serie_unic/.test(m)),
      `bilanțul „înainte” fără index + „dupa migrare” cu indexul creat: ${rF.note.filter(m => /^OK (inainte|dupa migrare)/.test(m)).join(' / ')}`)
    ok(JSON.stringify(await STARE(dbF)) === JSON.stringify(sF), 'după scriptul de clonă (ROLLBACK): starea identică')
    await dbF.close()
  }
  const db = await bazaNoua()
  const s0 = await STARE(db)
  // tipul de material 16 lipsă pe „clonă” (bucățile fixturii mutate pe tipul 1 cât lipsește): scriptul îl pune singur, doar în tranzacția anulată (r5)
  await pg(db, 'UPDATE public.magazie_bucati SET tip_material_id = 1 WHERE tip_material_id = 16')
  await pg(db, 'DELETE FROM public.magazie_tipuri_material WHERE id = 16')
  const r = await ruleazaClona(db, inlinat(CLONA))
  ok(!r.err && r.note.some(m => m.startsWith('PROBA_20270322a_GATA')), `scriptul de clonă trece pe ${ETICHETA(db)}: ${r.err || r.note.filter(m => /^OK /.test(m)).join(' / ').slice(0, 500)}`)
  ok(r.note.some(m => /^OK preconditii: .*tipul 16 LIPSEA pe clona: pus doar in aceasta tranzactie/.test(m)) && Number(await val(db, 'SELECT count(*) FROM public.magazie_tipuri_material WHERE id = 16')) === 0,
    `tipul 16 lipsă: pus de script în tranzacția anulată, absent după ROLLBACK → ${r.note.find(m => m.startsWith('OK preconditii')) || '-'}`)
  await pg(db, "INSERT INTO public.magazie_tipuri_material (id, nume, categorie) VALUES (16, 'Produs finit producție', 'altele')")
  await pg(db, 'UPDATE public.magazie_bucati SET tip_material_id = 16 WHERE id IN (500, 501)')
  ok(JSON.stringify(await STARE(db)) === JSON.stringify(s0), 'după scriptul de clonă (ROLLBACK) + tipul 16 pus la loc: starea identică')
  ok(r.note.some(m => /^OK inainte: 13 loturi \(4 finalizate\); 3 serii; 0 dubluri de serie; 2 loturi finalizate incomplete \(id: 6,9\); TRUNCATE client pe componente: niciunul; index unic pe serie: productie_serii_serie_key$/.test(m)), `bilanțul „înainte” al scriptului: ${r.note.find(m => m.startsWith('OK inainte')) || '-'}`)
  ok(r.note.some(m => /^OK dupa migrare: .*indexul pe serie: pastrat productie_serii_serie_key \(neschimbat, al migrarii absent\)/.test(m)), `„dupa migrare”: indexul existent păstrat → ${r.note.find(m => m.startsWith('OK dupa migrare')) || '-'}`)
  ok(r.note.some(m => /^OK RPC \(date de proba, anulate imediat\).*COST_PRECIZIE.*LOT_INCHIS; lot B \(componenta 13\.584999999999999\): 13\.58 = ok, 13\.57 \/ 13\.60 = PT409 COST_SCHIMBAT$/.test(m)),
    'scriptul exercită RPC-ul pe date de probă (finalizare, deja, alt conținut, precizia costului, PT409, garda componentelor, r6: rotunjirea ecranului acceptată / un ban refuzat)')
  // migrare mutantă sub scriptul de clonă: indexul existent înlocuit cu al migrării → fotografia catalogului după revenire ≠ cea de dinainte → proba pică
  const rm0 = await ruleazaClona(db, inlinat(CLONA, MIG.split("    EXECUTE format('COMMENT ON COLUMN public.productie_loturi.finalizare_cheie IS %L', v_text || ' | serie_unic=pastrat:' || substr(v_pastrat, 34));")
    .join("    EXECUTE format('ALTER TABLE public.productie_serii DROP CONSTRAINT %I', substr(v_pastrat, 34));\n    CREATE UNIQUE INDEX productie_serii_serie_unic ON public.productie_serii (serie);\n"
      + "    EXECUTE format('COMMENT ON COLUMN public.productie_loturi.finalizare_cheie IS %L', v_text || ' | serie_unic=pastrat:' || substr(v_pastrat, 34));")))
  ok(!!rm0.err && !rm0.note.some(m => m.startsWith('PROBA_20270322a_GATA')), `scriptul de clonă prinde migrarea mutantă (indexul existent înlocuit): ${(rm0.err || 'A TRECUT').slice(0, 160)}`)
  // migrare mutantă sub scriptul de clonă: cheia nu se scrie → reîncercarea nu mai dă „deja” → proba pică
  const rm = await ruleazaClona(db, inlinat(CLONA, MIG.split('finalizare_cheie = p_cheie, finalizare_cost = p_cost_total\n   WHERE l.id = p_lot_id').join('finalizare_cheie = NULL, finalizare_cost = p_cost_total\n   WHERE l.id = p_lot_id')))
  ok(!!rm.err && !rm.note.some(m => m.startsWith('PROBA_20270322a_GATA')), `scriptul de clonă prinde migrarea mutantă (cheia nescrisă): ${(rm.err || 'A TRECUT').slice(0, 160)}`)
  // revenire mutantă (coloana rămâne) sub script: fotografia de după revenire ≠ cea de dinainte → proba pică
  const rm2 = await ruleazaClona(db, inlinat(CLONA, MIG, REV.split('ALTER TABLE public.productie_loturi DROP COLUMN finalizare_cheie;\n').join('')))
  ok(!!rm2.err && !rm2.note.some(m => m.startsWith('PROBA_20270322a_GATA')), `scriptul de clonă prinde revenirea mutantă (coloana rămasă): ${(rm2.err || 'A TRECUT').slice(0, 160)}`)
  ok(JSON.stringify(await STARE(db)) === JSON.stringify(s0), 'după refuzuri: starea identică')
  await db.close()
}

console.log(esec ? `\nESEC: ${esec} verificari picate (${nrOk} ok)` : `\nTOTUL OK (${nrOk} verificari)`)
process.exit(esec ? 1 : 0)
