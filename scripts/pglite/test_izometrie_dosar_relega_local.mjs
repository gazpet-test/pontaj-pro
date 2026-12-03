// Proba LOCALĂ a migrării 20270133a (CTC S1: re-legarea sudurilor din dosar la pachetele încărcate după import) pe PGlite — NU atinge nicio bază reală.
// Baza = starea producției pentru obiectele atinse: scheletul 20270117a + seed-ul sintetic, 20270117a livrată ca runnerul (marcajele, pasul L15 v2 real),
//   apoi normalizatorul v3.1 (20270125a, corpul VERBATIM, ca pe producție din 03.12.2026). 20270133a se livrează la fel; revenirea cu plafonul 2000.
// 0. validatorul runnerului, fișiere LF fără BOM, detectorul porților, amprentele md5 calculate din texte (planul 20270117a, funcțiile neatinse, v3.1),
//    planul NOU = planul 20270117a cu EXACT liniile reconcilierii înlocuite (diff pe linii), corpul din revenire = 20270117a verbatim, funcția comună
//    conține interogările reconcilierii verbatim, ordinea LOCK → „fără date” în revenire, cuvintele interzise în funcțiile expuse (poarta 0e).
// 1. refuzurile migrării (marcaj, plafon, L15, porți roșii, planul / aplicarea / dreptul altfel, normalizatorul v1, FORCE RLS, reaplicare) — nimic schimbat.
// 2. livrarea L15 v2: manifestul generat = lista revizuită supabase/tests/20270133a_izometrie_dosar_relega.l15.obiecte.tsv (--scrie-obiecte o rescrie);
//    GLOBAL greșit / manifest incomplet = refuz; livrarea aprobată + garda finală; dry-run-ul de pe clonă rulează aici și nu lasă nimic.
// 3. COMPORTAMENT, ca authenticated cu JWT-ul fiecărui cont sintetic (valorile așteptate scrise de mână din regula contractului, L25):
//    (a) PARITATEA planului de import înainte / după migrare (și după revenire): aceleași payload-uri (scrise de mână + 40 generate determinist) dau
//        EXACT același răspuns, octet cu octet, cu amprenta; acoperirea tuturor ramurilor reconcilierii e verificată;
//    (b) re-legarea în cazul real (import înaintea pachetelor): previzualizarea, paritatea plan de import ↔ re-legare pe aceeași foaie, confirmarea veche,
//        aplicarea, urma, idempotența, sudurile / sursa / istoricul neatinse, rândurile anulate neatinse, garda sursei neocolită;
//    (c) drepturile (owner / MP da; editor cu atribuire, MP-ul altui proiect, fără modul, restrâns, anon, service_role = refuz), validările, citirea urmei,
//        imuabilitatea, aplicarea importului după migrare (calea scriitorului prin planul nou).
// 4. revenirea: aplicare → revenire → starea EXACTĂ de dinainte → reaplicare; refuzurile ei (urmă existentă, obiect în plus, corp schimbat, porți roșii).
// 5. MUTANȚI: comportamentali (verificările de la 3 îi prind), structurali (postcondițiile îi prind), pe revenire.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): npm install --no-save @electric-sql/pglite && node scripts/pglite/test_izometrie_dosar_relega_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite> sau .tmp/pglite; --scrie-obiecte rescrie lista revizuită L15 din manifestul generat)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 'relega_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const sha = s => createHash('sha256').update(s).digest('hex')
const NUME = '20270133a_izometrie_dosar_relega', NUME_REV = NUME + '_ROLLBACK', NUME17 = '20270117a_izometrie_suduri_dosar'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`
const F_SCHELET17 = `supabase/tests/${NUME17}_schelet.sql`, F_FIXTURI = 'scripts/pglite/fixturi/executie_constrangeri_productie.sql'
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? readFileSync(process.argv[i + 1], 'utf8').replace(/\r/g, '') : null }
const MIG = arg('--mig') ?? citeste(F_MIG), REV = arg('--rev') ?? citeste(F_REV), DRY = citeste(F_DRY)
const MIG17 = citeste(`supabase/migrations/${NUME17}.sql`), SCHELET17 = citeste(F_SCHELET17), FIXTURI = citeste(F_FIXTURI)
const M25 = citeste('supabase/migrations/20270125a_izometrie_cod_sudura_v31.sql')
const MD5_PLAN17 = '07613c64f044029314feaf9a54919dac', MD5_V31 = 'ee4d7801465449621adc859a79071fd5', MD5_V32 = '528957e2e34eab5aa80dc5fe3a716a74'

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const aplica = (text, lista) => {
  let t = text
  for (const [din, in_] of lista) {
    const n = t.split(din).length - 1
    if (n !== 1) throw new Error(`mutantul găsește textul de ${n} ori (cerut 1): ` + din.slice(0, 100))
    t = t.split(din).join(in_)
  }
  return t
}
// textul unei funcții (de la antet la „$f$;”) și corpul ei (între „AS $f$” și „$f$”)
const functie = (t, cap) => { const i = t.indexOf(cap); if (i < 0) return null; const a = t.indexOf('AS $f$', i); const b = t.indexOf('$f$;', a + 6); return t.slice(i, b + 4) }
const corp = (t, cap) => { const i = t.indexOf(cap); if (i < 0) return null; const a = t.indexOf('AS $f$', i) + 6; return t.slice(a, t.indexOf('$f$', a)) }
const faraComentarii = t => t.replace(/--[^\n]*/g, '')

// normalizatorul v3.1 = instrucțiunea din 20270125a, VERBATIM (CREATE OR REPLACE, aceeași semnătură / atribute)
const CAP_NORM = 'CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb'
const NORM_V31 = functie(M25, CAP_NORM)
// protocolul lock-ului pe proiect (20261102a, singura definiție; nu e în scheletul 20270117a): cele 3 funcții VERBATIM, cu ACL-ul producției (fără clienți)
const M02a = citeste('supabase/migrations/20261102a_izometrie_e2a_registru.sql')
const CAP_LOCK = ['  CREATE FUNCTION public.fn_izo_lock_proiect(p_proiect bigint, p_exclusiv boolean) RETURNS void', '  CREATE FUNCTION public.fn_izo_blocheaza_tabele() RETURNS void',
  '  CREATE FUNCTION public.fn_izo_lock_partajat(VARIADIC p_proiecte bigint[]) RETURNS void']
const PROTOCOL = CAP_LOCK.map(c => functie(M02a, c)).join('\n') + `
REVOKE ALL ON FUNCTION public.fn_izo_lock_proiect(bigint, boolean), public.fn_izo_blocheaza_tabele(), public.fn_izo_lock_partajat(bigint[]) FROM PUBLIC, anon, authenticated, service_role;`
const MD5_LOCK = ['bf540238a139f50a1e6774b1fcc8a43a', '9d2fcf1af2af8666a2fac892ebfef203', 'fdfe30011238e3c9b31c8c1fac3b4f7e']
// v3.2 (20270132a, PR #1271 nefuzionat): din branch-ul lui, dacă e disponibil local (altfel cazul se sare, declarat)
let NORM_V32 = null
try { NORM_V32 = functie(execFileSync('git', ['-C', ROOT, 'show', 'origin/izometrie/cod-sudura-v32:supabase/migrations/20270132a_izometrie_cod_sudura_v32.sql'], { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }).replace(/\r/g, ''), CAP_NORM) } catch { /* indisponibil */ }

// ── uneltele runnerului (aceleași funcții ca livrare_migrare.sh) ──
const gen = (...a) => execFileSync('bash', [join(ROOT, 'scripts/livrare_amprenta_gen.sh'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const validator = (fisier, ...opt) => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const PLAFON_LIVRARE = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_EXTINS_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_REVENIRE = 2000
const garda = (nume, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), nume, String(plafon), final], { encoding: 'utf8' })

// ── conturile (sintetice) și datele: seed-ul probei 20270117a (pachetele T1 / T2, o bucată în stoc) + ce cere re-legarea ──
const U = { OWNER: '00000000-0000-4000-8000-0000000000d1', MPA: '00000000-0000-4000-8000-0000000000d2', MPB: '00000000-0000-4000-8000-0000000000d3',
  EXE: '00000000-0000-4000-8000-0000000000d4', NOMOD: '00000000-0000-4000-8000-0000000000d6', RSTR: '00000000-0000-4000-8000-0000000000d7' }
const PA = 101, PB = 102, TA1 = 1201, TA2 = 1202, TA4 = 1204, TAX = 1209, TB1 = 2201, KA1 = 5001, KA2 = 5002, KA3 = 5003, KA4 = 5004, KA5 = 5005
const SEED = `
INSERT INTO public.employees (id, name) VALUES (9001, 'MP UNU'), (9002, 'MP DOI');
INSERT INTO public.profiles (id, name, is_owner, employee_id) VALUES ('${U.OWNER}', 'OWNER', true, NULL), ('${U.MPA}', 'MPA', false, 9001), ('${U.MPB}', 'MPB', false, 9002),
  ('${U.EXE}', 'EXE', false, NULL), ('${U.NOMOD}', 'NOMOD', false, NULL), ('${U.RSTR}', 'RSTR', false, NULL);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.EXE}', 'executie', 'editor'), ('${U.RSTR}', 'executie', 'editor'), ('${U.NOMOD}', 'logistica', 'admin');
INSERT INTO public.executie_proiecte (id, cod_intern, nume, mp_employee_id) VALUES (${PA}, 'TEST-A', 'Proiect A', 9001), (${PB}, 'TEST-B', 'Proiect B', 9002);
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('${U.RSTR}', ${PB}, 'viewer');
INSERT INTO public.executie_tronsoane (id, proiect_id, cod, km_start_m, km_end_m) VALUES (${TA1}, ${PA}, 'T1', 0, 2000), (${TA2}, ${PA}, 'T2', 2000, 5000), (${TB1}, ${PB}, 'TR1', 0, 1000),
  (${TA4}, ${PA}, 'T4', 5000, 9000), (${TAX}, ${PA}, 'TRONSON-X', NULL, NULL);
INSERT INTO public.executie_pachete_lansare (id, proiect_id, tronson_id, cod_document_full, km_start_m) VALUES (${KA1}, ${PA}, ${TA1}, 'PL-A1', 48), (${KA2}, ${PA}, ${TA2}, 'PL-A2', 2010), (${KA3}, ${PA}, ${TA1}, 'PL-A3', NULL);
INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES
  (${KA1}, 1, 'teava', '254CA00001', 'SA00001', 12.37, 'T1S108'), (${KA1}, 2, 'teava', '254CA00002', 'SA00001', 13.00, 'T1S107'),
  (${KA1}, 3, 'teava', '254CA00003', 'SA00002', 12.30, 'T1S999'), (${KA1}, 4, 'teava', '254CA00009', 'SA00002', 11.70, 'T1S105'),
  (${KA1}, 5, 'teava', '254CA00007', 'SA00002', 13.00, 'T1S102'), (${KA2}, 1, 'teava', '254CA00007', 'SA00002', 12.30, 'T2S1'),
  (${KA3}, 1, 'teava', '254CA00010', 'SA00002', 12.30, 'T1S100'),
  (${KA2}, 2, 'teava', '254CA00013', 'SA00002', 12.30, 'T2S2'), (${KA2}, 3, 'teava', '254CA00013', 'SA00002', 12.30, 'T2S3');
INSERT INTO public.magazie_bucati (proiect_id, serie, sarja, provenienta, stare, tip_cod) VALUES (${PA}, '254CA00004', 'SA00003', 'beneficiar', 'pe_tronson', 'teava'),
  (${PA}, '254CA00011', 'SA00003', 'beneficiar', 'pe_tronson', 'teava'), (${PA}, '254CA00011', 'SA00003', 'beneficiar', 'pe_tronson', 'curba'),
  (${PA}, '254CA00002', 'SA00001', 'beneficiar', 'pe_tronson', 'teava'), (${PA}, '254CA00009', 'SA00002', 'beneficiar', 'pe_tronson', 'teava'), (${PA}, '254CA00009', 'SA00002', 'beneficiar', 'pe_tronson', 'curba');
INSERT INTO public.izo_atribuiri (proiect_id, profile_id, rol, acordat_de, motiv) VALUES (${PA}, '${U.EXE}', 'inginer_izometrie', 'proba', 'proba PGlite');`
async function livreaza(db, text, { nume = NUME, plafon = PLAFON_LIVRARE, marcajPlafon = plafon, ag = true, marcaj = true, aprobat = '-', manifest = null, final = 'COMMIT' } = {}) {
  await db.exec(plafon === null ? 'RESET transaction_timeout' : `SET transaction_timeout = ${plafon}`)
  const T = randomBytes(8).toString('hex')
  const prolog = [marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : '',
    marcajPlafon === null ? '' : `SELECT set_config('gazpet.plafon_tranzactie', '${marcajPlafon}:' || txid_current(), true);`].join('\n')
  const ina = ag ? gen('inainte', T, aprobat) : ''
  const dupa = ag && manifest !== null ? gen('dupa', T, aprobat, manifest) : ''
  const note = []
  try {
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED;\n${prolog}`)
    await db.exec(`${ina}\n${text}\n;\n${dupa}`, { onNotice: n => note.push(n.message) })
    await db.exec(final, { onNotice: n => note.push(n.message) })
    return { ok: true, note }
  } catch (e) {
    try { await db.exec('ROLLBACK') } catch { /* închisă */ }
    return { ok: false, eroare: String(e.message), note }
  } finally { await db.exec('RESET transaction_timeout') }
}
const revino = (db, text = REV, o = {}) => livreaza(db, text, { nume: NUME_REV, plafon: PLAFON_REVENIRE, ag: false, ...o })
// baza: schelet 20270117a + seed + 20270117a livrată (normalizatorul v1 al scheletului, ca la aplicarea ei) + normalizatorul de azi (implicit v3.1)
async function bazaNoua({ norm = 'v31' } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET17)
  await db.exec(SEED)
  const a = await livreaza(db, MIG17, { nume: NUME17 })
  if (!a.ok) throw new Error('20270117a nu se aplică pe baza probei: ' + a.eroare)
  if (norm === 'v31') await db.exec(NORM_V31)
  else if (norm === 'v32') await db.exec(NORM_V32)
  await db.exec(PROTOCOL + '\n' + RESTAMP)   // (stub-ul porții E4b amprentează funcțiile fn_izo_*: ștampilele refăcute, ca porțile să fie verzi ca pe producție)
  return db
}

// starea obiectelor (pentru „nimic schimbat” / „starea exactă”): relațiile, funcțiile (corp, ACL, DEFINER, proprietar, volatilitate), politicile,
// trigger-ele, constrângerile, ștampilele porților, rândurile izo_suduri / izo_dosar_* (conținut)
const stare = async db => {
  const s = (await db.query(`SELECT
    (SELECT string_agg(c.relname::text || ':' || c.relkind::text || ':' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ',' ORDER BY c.relname)
       FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace) AS rel,
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-') || ':' || p.prosecdef::text || ':' || pg_get_userbyid(p.proowner) || ':' || p.provolatile::text || ':' || coalesce(p.proconfig::text, '-'), ',' ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) AS fn,
    (SELECT string_agg(p.polrelid::regclass::text || '.' || p.polname::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
       ',' ORDER BY p.polrelid::regclass::text, p.polname) FROM pg_policy p) AS pol,
    (SELECT string_agg(g.tgrelid::regclass::text || '.' || g.tgname::text || ':' || g.tgenabled::text, ',' ORDER BY g.tgrelid::regclass::text, g.tgname::text) FROM pg_trigger g WHERE NOT g.tgisinternal) AS trg,
    (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname::text || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conrelid::regclass::text, k.conname::text) FROM pg_constraint k WHERE k.connamespace = 'public'::regnamespace AND k.conrelid <> 0) AS con,
    (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_izo\\_porti%') AS stampile,
    (SELECT md5(coalesce(string_agg(to_jsonb(s)::text, ',' ORDER BY s.id), '')) FROM public.izo_suduri s) AS suduri,
    (SELECT md5(coalesce(string_agg(to_jsonb(d)::text, ',' ORDER BY d.id), '')) FROM public.izo_dosar_suduri d) AS dosar,
    (SELECT count(*)::int FROM public.izo_dosar_importuri) AS importuri, (SELECT count(*)::int FROM public.izo_dosar_istoric) AS istoric`)).rows[0]
  s.relegari = (await db.query(`SELECT to_regclass('public.izo_dosar_relegari') IS NOT NULL AS e`)).rows[0].e
    ? (await db.query('SELECT count(*)::int AS n FROM public.izo_dosar_relegari')).rows[0].n : 'LIPSA'
  return s
}
const egalStare = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const difStare = (a, b) => Object.keys({ ...a, ...b }).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).join(',')

// ── rularea ca un cont / rol: JWT-ul ca PostgREST, AMBELE surse; implicit ROLLBACK, cu { commit: true } rămâne ──
const jwt = (uid, rol) => uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true); SELECT set_config('request.jwt.claims', '{"sub": "${uid}", "role": "${rol}"}', true);`
  : `SELECT set_config('request.jwt.claim.sub', '', true); SELECT set_config('request.jwt.claims', '{"role": "${rol}"}', true);`
async function ca(db, cont, sql, params = [], { rol = 'authenticated', commit = false, pre = '' } = {}) {
  const uid = cont ? U[cont] : null
  await db.exec(`BEGIN; ${pre} SET LOCAL ROLE ${rol}; ${jwt(uid, rol)}`)
  try {
    const api = rol === 'authenticated' || rol === 'anon'
    const id = (await db.query(api ? `SELECT current_user AS u, auth.uid()::text AS uid, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass`
      : `SELECT current_user AS u, NULL::text AS uid, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass`)).rows[0]
    if (id.u !== rol || (api && (uid ? id.uid !== uid : id.uid !== null)) || id.bypass) throw new Error('identitate greșită: ' + JSON.stringify(id))
    const r = await db.query(sql, params)
    await db.exec(commit ? 'COMMIT' : 'ROLLBACK'); return { rows: r.rows, afectate: r.affectedRows ?? null }
  } catch (e) { await db.exec('ROLLBACK'); return { code: e.code ?? 'JS', message: e.message } }
}
async function caPostgres(db, sql) {
  await db.exec('BEGIN')
  try { const r = await db.query(sql); await db.exec('ROLLBACK'); return { rows: r.rows } } catch (e) { await db.exec('ROLLBACK'); return { code: e.code ?? 'JS', message: e.message } }
}
const q = async (db, sql, params = []) => (await db.query(sql, params)).rows
const RESTAMP = `DO $s$ BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $s$;`

// ── payload-uri (date sintetice, doar coduri) ──
const rand = (r, indicativ, serie, extra = {}) => ({ rand: r, indicativ, serie, sarja: 'SA00001', lungime_m: 12.37, poanson: 'PAA;WGP', km_m: null, data_sudura: null, ...extra })
const payload = (shaSursa, tronsonText, randuri, extra = {}) => ({ format: 'centralizator_dwg', fisier: 'fixture.xlsx', foaie: 'CENTRALIZATOR', fisier_sha256: sha(shaSursa), tronson_text: tronsonText, randuri, ...extra })
const planText = (db, c, p, t, pl) => ca(db, c, 'SELECT public.fn_izo_dosar_plan($1::bigint, $2::bigint, $3::jsonb)::text AS t', [p, t, JSON.stringify(pl)])
const plan = (db, c, p, t, pl) => ca(db, c, 'SELECT public.fn_izo_dosar_plan($1::bigint, $2::bigint, $3::jsonb) AS p', [p, t, JSON.stringify(pl)])
const amprenta = async (db, p, t, pl) => (await plan(db, 'MPA', p, t, pl)).rows?.[0]?.p?.amprenta ?? '0'.repeat(64)
const importa = async (db, c, p, t, cheie, pl, motiv = 'import proba') =>
  ca(db, c, 'SELECT public.fn_izo_dosar_aplica($1::bigint, $2::bigint, $3, $4::jsonb, $5, $6) AS r', [p, t, cheie, JSON.stringify(pl), motiv, await amprenta(db, p, t, pl)], { commit: true })
const rplan = (db, c, p, t, o = {}) => ca(db, c, 'SELECT public.fn_izo_dosar_relega_plan($1::bigint, $2::bigint) AS p', [p, t], o)
const relega = (db, c, p, t, motiv, amp, o = {}) => ca(db, c, 'SELECT public.fn_izo_dosar_relega($1::bigint, $2::bigint, $3, $4) AS r', [p, t, motiv, amp], { commit: true, ...o })

// payload-urile planului de import pentru PARITATE (scrise de mână: toate ramurile reconcilierii) — pe T1, după un import inițial (P1)
const P1 = payload('f1', 'T1', [
  rand(14, 'T1S108', '254CA00001', { km_m: 48.97 }), rand(15, 'T1S107', '254CA00002', { km_m: 61.36 }), rand(16, 'T1S106R', '254CA00003', { km_m: 73.66 }),
  rand(17, 'T1S105', '254CA00004', { km_m: 86.02 }), rand(18, 'T1S104', '254CA00005'), rand(19, 'T1S103', null), rand(20, 'T1S102', '254CA00007'), rand(21, 'T2S223', '254CA00006')])
const P2 = payload('f2', 'T1', [{ ...P1.randuri[0], sarja: 'SA00002' }, { ...P1.randuri[1], poanson: 'ALT;ECHIPA' }, P1.randuri[2], P1.randuri[3], rand(22, 'T1S101', '254CA00009')])
const PK = payload('fk', 'T1', [rand(1, 'T1S108', '254CA00001', { km_m: 49.00 }), rand(2, 'T1S107', '254CA00002', { km_m: 59.99 }), rand(3, 'T1S106', '254CA00003', { km_m: 74.01 }),
  rand(4, 'T1S100', '254CA00010', { km_m: 500 }), rand(5, 'T1S105', '254CA00004', { km_m: 0.5 }), rand(6, 'T1S104', '254CA00005', { km_m: 7 }), rand(7, 'T1S102', '254CA00007')])
// serie ambiguă între pachete (254CA00013 de două ori pe T2), în stoc (254CA00011: două rădăcini active), cu spații / puncte / liniuțe (forma canonică)
const PA_ = payload('fa', 'T1', [rand(1, 'T1S50', '254CA00013', { km_m: 10 }), rand(2, 'T1S51', '254CA00011'), rand(3, 'T1S52', '254 ca.00001', { km_m: 47 }),
  rand(4, 'T1S53', ' 254CA-00002 ', { km_m: 63.01 }), rand(5, 'T1S54', '   '), rand(6, 'T1S55', '254CA00099')])
// 40 de payload-uri generate DETERMINIST (mulberry32): identitățile T1S1..T1S400, seriile dintr-un set care atinge toate ramurile, km lângă poziții ± 0..2,5 m
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
const SERII = ['254CA00001', '254ca 00002', '254CA-00003', '254CA00004', '254CA00007', '254CA00009', '254CA00010', '254CA00011', '254CA00013', '254CA99999', null, '  ', '254CA.00007']
const POZ = [48, 61, 73, 85, 98, 2010]
function generat(k) {
  const rnd = mulberry32(1000 + k), n = 3 + Math.floor(rnd() * 25), folosite = new Set(), randuri = []
  for (let i = 0; i < n; i++) {
    let nr = 1 + Math.floor(rnd() * 400); if (folosite.has(nr) && rnd() < 0.7) continue; folosite.add(nr)
    const ind = rnd() < 0.05 ? `T2S${nr}` : (rnd() < 0.1 ? `T1S${nr}R` : `T1S${nr}`)
    const serie = SERII[Math.floor(rnd() * SERII.length)]
    const km = rnd() < 0.3 ? null : Math.round((POZ[Math.floor(rnd() * POZ.length)] + (rnd() * 5 - 2.5)) * 100) / 100
    randuri.push(rand(10 + i, ind, serie, { km_m: km < 0 ? null : km }))
  }
  return payload('g' + k, 'T1', randuri.length ? randuri : [rand(1, 'T1S1', null)])
}
const BATERIE = [['P1', P1], ['P2', P2], ['PK', PK], ['PA', PA_], ...Array.from({ length: 40 }, (_, k) => [`G${k}`, generat(k)])]
// datele de dinaintea bateriei: un import P1 pe T1 (diff-urile de reimport au rânduri existente) — ca MPA, prin calea reală
async function pregatesteParitate(db) {
  const r = await importa(db, 'MPA', PA, TA1, 'paritate-p1', P1)
  if (r.code) throw new Error('importul P1 pentru paritate: ' + r.message)
}
const ruleazaBaterie = async db => {
  const o = {}
  for (const [k, pl] of BATERIE) { const r = await planText(db, 'MPA', PA, TA1, pl); o[k] = r.code ? `EROARE ${r.code}: ${r.message}` : r.rows[0].t }
  return o
}
// acoperirea: fiecare ramură a reconcilierii apare în baterie (altfel paritatea n-ar dovedi nimic pe ea)
const acoperire = o => {
  const c = { teava: 0, bucata: 0, nerezolvata: 0, ambigua: 0, fara_serie: 0, cod_diferit_pachet: 0, km_diferit_pachet: 0, serie_ambigua_pachete: 0, serie_ambigua_stoc: 0, teava_si_bucata: 0 }
  for (const t of Object.values(o)) {
    if (t.startsWith('EROARE')) continue
    const p = JSON.parse(t)
    for (const r of p.randuri) { c[r.legatura]++; if (r.legatura === 'teava' && r.bucata_id != null) c.teava_si_bucata++ }
    for (const a of p.avertismente) if (a.cod in c) c[a.cod]++
  }
  return c
}

// ── (r5) DEPARTAJAREA seriei pe mai multe poziții (țevi tăiate; cerința 03.12.2026): pachetele cu bucăți, inserate ÎNAINTEA ambelor rulări ale bateriei
// (seriile D1CA… nu apar în bateria veche, deci rezultatul ei rămâne octet cu octet). Pe T1: PL-A6 (20 de poziții) + PL-A8 (dublura de graniță);
// pe T2: PL-A7 (prioritatea tronsonului). Lungimile cu 3 zecimale (executie_tevi.lungime_m numeric(8,3)): 6,011 dă |Δ| = 0,011 față de 6,00.
const KA6 = 5006, KA7 = 5007, KA8 = 5008
const POZ_DEP = [
  // [pachet, poziție, serie, lungime, cod sudură]
  [KA6, 1, 'D1CA0001', 1.5, 'GAZPET TR1 S201'], [KA6, 2, 'D1CA0001', 1.5, 'T1S202'],   // două bucăți egale (1,50 + 1,50): doar codul decide (forma lungă a codului → cheia T1S201)
  [KA6, 3, 'D1CA0002', 4.2, null], [KA6, 4, 'D1CA0002', 7.8, null],                    // lungimi diferite, fără cod
  [KA6, 5, 'D1CA0003', 5.0, null], [KA6, 6, 'D1CA0003', 6.011, null],                  // toleranța 0,010 / 0,011
  [KA6, 7, 'D1CA0004', 3.0, 'T1S220'], [KA6, 8, 'D1CA0004', 9.0, null],                // codul pe 7, lungimea pe 8 = conflict
  [KA6, 9, 'D1CA0005', 3.0, 'T1S230'], [KA6, 10, 'D1CA0005', 9.0, 'T1S231'],          // codul și lungimea de acord / în conflict
  [KA6, 11, 'D1CA0006', null, null], [KA6, 12, 'D1CA0006', 2.0, null],                 // poziție fără lungime
  [KA6, 13, 'D1CA0008', 2.0, null], [KA6, 14, 'D1CA0008', 3.0, null],                  // + o poziție pe T2 (PL-A7) cu 4,00: nu e candidat pe T1
  [KA6, 15, 'D1CA0010', 4.0, 'T1S998'], [KA6, 16, 'D1CA0010', 5.0, 'T1S997'],          // aleasă pe lungime, cu alt cod → și cod_diferit_pachet
  [KA6, 17, 'D1CA0012', 2.0, 'T1S320'], [KA6, 18, 'D1CA0012', 3.0, 'T1S320'], [KA6, 19, 'D1CA0012', 5.0, null],  // același cod pe două poziții
  [KA6, 20, 'D1CA0007', 12.0, 'T1S250'], [KA8, 1, 'D1CA0007', 12.0, null],             // dublura de graniță (ultima din PL-A6 = prima din PL-A8)
  [KA7, 1, 'D1CA0008', 4.0, null], [KA7, 2, 'D1CA0009', 6.0, null], [KA7, 3, 'D1CA0009', 7.0, null]]   // pe T2
const PACHETE_DEP = `
INSERT INTO public.executie_pachete_lansare (id, proiect_id, tronson_id, cod_document_full, km_start_m) VALUES (${KA6}, ${PA}, ${TA1}, 'PL-A6', 300), (${KA8}, ${PA}, ${TA1}, 'PL-A8', 900),
  (${KA7}, ${PA}, ${TA2}, 'PL-A7', 2500);
INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES
  ${POZ_DEP.map(([k, p, s, l, c]) => `(${k}, ${p}, 'teava', '${s}', 'SA00009', ${l ?? 'NULL'}, ${c ? `'${c}'` : 'NULL'})`).join(',\n  ')};
INSERT INTO public.magazie_bucati (proiect_id, serie, sarja, provenienta, stare, tip_cod) VALUES (${PA}, 'D1CA0002', 'SA00009', 'beneficiar', 'pe_tronson', 'teava');`
// payload-urile departajării (T1) + rezultatul AȘTEPTAT, scris de mână din regula cerinței: legătura | poziția aleasă (pachet#poziție) | bucata | avertismentele rândului
const dr = (r, ind, serie, lung, extra = {}) => rand(r, ind, serie, { lungime_m: lung, ...extra })
const DEP = [
  ['DEP1', payload('d1', 'T1', [
    dr(1, 'T1S201', 'D1CA0001', 1.5, { km_m: 5000 }), dr(2, 'T1S202', 'D1CA0001', 1.5), dr(3, 'T1S203', 'D1CA0001', 1.5),
    dr(4, 'T1S210', 'D1CA0002', 4.2), dr(5, 'T1S211', 'D1CA0002', 7.81), dr(6, 'T1S212', 'D1CA0002', 7.79), dr(7, 'T1S213', 'D1CA0003', 6.0), dr(8, 'T1S214', 'D1CA0003', 5.01),
    dr(9, 'T1S220', 'D1CA0004', 9.0), dr(10, 'T1S230', 'D1CA0005', 3.0), dr(11, 'T1S231', 'D1CA0005', 3.0), dr(12, 'T1S240', 'D1CA0002', null),
    dr(13, 'T1S241', 'D1CA0006', 5.0), dr(14, 'T1S242', 'D1CA0006', 2.0), dr(15, 'T1S260', 'D1CA0008', 4.0), dr(16, 'T1S261', 'D1CA0008', 3.0),
    dr(17, 'T1S270', 'D1CA0009', 7.0), dr(18, 'T1S300', 'D1CA0010', 4.0), dr(19, 'T1S250', 'D1CA0007', 12.0), dr(20, 'T1S251', 'D1CA0007', 12.0),
    // rânduri fără departajare (paritatea pe ce nu e 'ambigua'): țeava unică, bucata din stoc, seria ambiguă nedepartajabilă (254CA00013: două poziții 12,30 pe T2)
    dr(21, 'T1S108', '254CA00001', 12.37, { km_m: 48.97 }), dr(22, 'T1S105', '254CA00004', 12.37), dr(23, 'T1S106', '254CA00013', 12.37), dr(24, 'T1S104', '254CA99999', 12.37)]), {
    T1S201: 'teava|PL-A6#1|-|departajat_sudura,km_diferit_pachet', T1S202: 'teava|PL-A6#2|-|departajat_sudura', T1S203: 'ambigua|-|-|serie_ambigua_pachete',
    T1S210: 'teava|PL-A6#3|bucata|departajat_lungime', T1S211: 'teava|PL-A6#4|bucata|departajat_lungime', T1S212: 'teava|PL-A6#4|bucata|departajat_lungime',
    T1S213: 'ambigua|-|-|serie_ambigua_pachete', T1S214: 'teava|PL-A6#5|-|departajat_lungime',
    T1S220: 'ambigua|-|-|serie_ambigua_pachete,departajare_conflict', T1S230: 'teava|PL-A6#9|-|departajat_sudura', T1S231: 'ambigua|-|-|serie_ambigua_pachete,departajare_conflict',
    T1S240: 'ambigua|-|-|serie_ambigua_pachete', T1S241: 'ambigua|-|-|serie_ambigua_pachete', T1S242: 'teava|PL-A6#12|-|departajat_lungime',
    T1S260: 'ambigua|-|-|serie_ambigua_pachete', T1S261: 'teava|PL-A6#14|-|departajat_lungime', T1S270: 'teava|PL-A7#3|-|departajat_lungime',
    T1S300: 'teava|PL-A6#15|-|departajat_lungime,cod_diferit_pachet', T1S250: 'teava|PL-A6#20|-|departajat_sudura', T1S251: 'ambigua|-|-|serie_ambigua_pachete',
    T1S108: 'teava|-|-|', T1S105: 'bucata|-|bucata|', T1S106: 'ambigua|-|-|serie_ambigua_pachete', T1S104: 'nerezolvata|-|-|' }],
  // același cod pe DOUĂ poziții (17, 18): lungimea alege doar una DINTRE ele; altfel conflict / ambiguă
  ['DEP2', payload('d2', 'T1', [dr(1, 'T1S320', 'D1CA0012', 3.0)]), { T1S320: 'teava|PL-A6#18|-|departajat_lungime' }],
  ['DEP3', payload('d3', 'T1', [dr(1, 'T1S320', 'D1CA0012', 5.0)]), { T1S320: 'ambigua|-|-|serie_ambigua_pachete,departajare_conflict' }],
  ['DEP4', payload('d4', 'T1', [dr(1, 'T1S320', 'D1CA0012', 2.0)]), { T1S320: 'teava|PL-A6#17|-|departajat_lungime' }],
  ['DEP5', payload('d5', 'T1', [dr(1, 'T1S320', 'D1CA0012', null)]), { T1S320: 'ambigua|-|-|serie_ambigua_pachete' }]]
// poziția (pachet#poziție) a fiecărei țevi, citită ca postgres (pentru „poziția aleasă”)
const pozitii = async db => new Map((await q(db, `SELECT t.id::text AS id, k.cod_document_full || '#' || t.poz_in_pachet AS p FROM public.executie_tevi t JOIN public.executie_pachete_lansare k ON k.id = t.pachet_id`)).map(x => [x.id, x.p]))
const descrie = (p, poz) => Object.fromEntries(p.randuri.map(x => [x.cheie, [x.legatura,
  x.teava_id == null ? '-' : (/^D/.test(x.serie || '') ? poz.get(String(x.teava_id)) : '-'), x.bucata_id == null ? '-' : 'bucata',
  p.avertismente.filter(a => a.rand === x.rand).map(a => a.cod).join(',')].join('|')]))
// forma „neutră” a unui plan: rândurile care erau 'ambigua' în planul VECHI și avertismentele lor scoase, amprenta și numărul nerezolvatelor scoase
// → pe tot restul, planul nou trebuie să fie IDENTIC cu cel vechi
const neutru = (p, ambigue) => JSON.stringify({ ...p, amprenta: null, numar: { ...p.numar, nerezolvate: null },
  randuri: p.randuri.map(x => ambigue.has(x.rand) ? { rand: x.rand, cheie: x.cheie } : x), avertismente: p.avertismente.filter(a => !ambigue.has(a.rand)) })
async function verificaDepPlan(b, vechiDep) {
  const ab = [], poz = await pozitii(b)
  for (const [k, pl, asteptat] of DEP) {
    const r = await planText(b, 'MPA', PA, TA1, pl)
    if (r.code) { ab.push(`${k}: eroare ${r.code} ${r.message}`); continue }
    const nou = JSON.parse(r.rows[0].t), vechi = JSON.parse(vechiDep[k])
    const ambigue = new Set(vechi.randuri.filter(x => x.legatura === 'ambigua').map(x => x.rand))
    // (a) înainte de migrare: toate seriile D1CA… erau 'ambigua' (doar pe ele are voie să se schimbe ceva)
    const neambigueD = vechi.randuri.filter(x => /^D1CA/.test(x.serie || '') && x.legatura !== 'ambigua').map(x => x.cheie)
    if (neambigueD.length) ab.push(`${k}: înainte, rânduri D1CA… ne-ambigue: ${neambigueD.join(',')}`)
    // (b) paritatea pe tot ce NU era 'ambigua'
    if (neutru(nou, ambigue) !== neutru(vechi, ambigue)) ab.push(`${k}: în afara rândurilor 'ambigua', planul nou ≠ planul vechi`)
    // (c) rezultatul departajării = cel scris de mână
    const d = descrie(nou, poz)
    const dif = Object.keys(asteptat).filter(c => d[c] !== asteptat[c])
    if (dif.length || Object.keys(d).length !== Object.keys(asteptat).length) ab.push(`${k}: departajarea ≠ așteptat: ${dif.map(c => `${c} = ${d[c]} (aștepta ${asteptat[c]})`).join('; ')}`)
    // (d) nerezolvatele scad exact cu rândurile departajate; avertismentele departajării au seria + poziția în detaliu
    const departajate = nou.randuri.filter(x => ambigue.has(x.rand) && x.legatura !== 'ambigua').length
    if (nou.numar.nerezolvate !== vechi.numar.nerezolvate - departajate) ab.push(`${k}: nerezolvate ${nou.numar.nerezolvate} ≠ ${vechi.numar.nerezolvate} − ${departajate}`)
    for (const a of nou.avertismente.filter(a => /^departajat_/.test(a.cod))) {
      const x = nou.randuri.find(y => y.rand === a.rand)
      if (!x || x.teava_id == null) { ab.push(`${k}: avertismentul ${a.cod} fără rândul lui legat (rand ${a.rand})`); continue }
      if (!a.detaliu.startsWith(`${x.cheie}: seria ${x.serie} pe `) || !a.detaliu.includes(` ${poz.get(String(x.teava_id)).replace('#', ' pozitia ')} (teava ${x.teava_id}) dupa `)) ab.push(`${k}: detaliul ${a.cod} @${x.cheie}: ${a.detaliu}`)
    }
  }
  return ab
}

// ── (r5) departajarea în RE-LEGARE (cazul real: importul înaintea pachetelor cu țevi tăiate), pe un tronson T5 nou; paritatea cu planul de import ──
const TA5 = 1205, KA51 = 5051, KA52 = 5052
const PL5 = payload('l5', 'T5', [dr(41, 'T5S1', 'D5CA0001', 1.5), dr(42, 'T5S2', 'D5CA0001', 1.5), dr(43, 'T5S3', 'D5CA0002', 4.2), dr(44, 'T5S4', 'D5CA0003', 12.0),
  dr(45, 'T5S5', 'D5CA0003', 12.0), dr(46, 'T5S6', 'D5CA0004', 9.0), dr(47, 'T5S7', 'D5CA0002', null)])
const PACHETE_T5 = `
INSERT INTO public.executie_pachete_lansare (id, proiect_id, tronson_id, cod_document_full, km_start_m) VALUES (${KA51}, ${PA}, ${TA5}, 'PL-A51', 9100), (${KA52}, ${PA}, ${TA5}, 'PL-A52', 9200);
INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES
  (${KA51}, 1, 'teava', 'D5CA0001', 'SA00005', 1.5, 'T5S1'), (${KA51}, 2, 'teava', 'D5CA0001', 'SA00005', 1.5, 'T5S2'), (${KA51}, 3, 'teava', 'D5CA0002', 'SA00005', 4.2, NULL),
  (${KA51}, 4, 'teava', 'D5CA0002', 'SA00005', 7.8, NULL), (${KA51}, 5, 'teava', 'D5CA0004', 'SA00005', 3.0, 'T5S6'), (${KA51}, 6, 'teava', 'D5CA0004', 'SA00005', 9.0, NULL),
  (${KA51}, 7, 'teava', 'D5CA0003', 'SA00005', 12.0, 'T5S4'), (${KA52}, 1, 'teava', 'D5CA0003', 'SA00005', 12.0, NULL);`
async function verificaDepartajare(db) {
  const ab = []
  const asteapta = (cond, msg, r) => { if (!cond) ab.push(msg + (r === undefined ? '' : ': ' + JSON.stringify(r).slice(0, 300))) }
  try {
    await db.exec(`INSERT INTO public.executie_tronsoane (id, proiect_id, cod, km_start_m, km_end_m) VALUES (${TA5}, ${PA}, 'T5', 9000, 12000)`)
    let r = await importa(db, 'MPA', PA, TA5, 't5-l1', PL5, 'dosar T5 inainte de pachete')
    if (r.code) throw new Error('importul T5: ' + r.message)
    await db.exec(PACHETE_T5)
    const poz = await pozitii(db)
    r = await rplan(db, 'MPA', PA, TA5)
    const v = r.rows?.[0]?.p
    const randuri = v ? v.randuri.map(x => `${x.cheie}:${x.din.legatura}>${x.in.legatura}:${x.in.teava_id == null ? '-' : poz.get(String(x.in.teava_id))}`).sort().join(',') : r
    asteapta(randuri === 'T5S1:nerezolvata>teava:PL-A51#1,T5S2:nerezolvata>teava:PL-A51#2,T5S3:nerezolvata>teava:PL-A51#3,T5S4:nerezolvata>teava:PL-A51#7,'
      + 'T5S5:nerezolvata>ambigua:-,T5S6:nerezolvata>ambigua:-,T5S7:nerezolvata>ambigua:-',
    're-legarea departajează: S1 / S2 (1,50 + 1,50) pe cod, S3 pe lungime, S4 pe cod la dublura de graniță; S5 (graniță, fără cod), S6 (conflict), S7 (fără lungime) rămân ambigue', randuri)
    asteapta(v && v.avertismente.map(a => `${a.cod}@${a.cheie}`).sort().join(',') === 'departajare_conflict@T5S6,departajat_lungime@T5S3,departajat_sudura@T5S1,departajat_sudura@T5S2,departajat_sudura@T5S4,'
      + 'serie_ambigua_pachete@T5S5,serie_ambigua_pachete@T5S6,serie_ambigua_pachete@T5S7', 'avertismentele re-legării (cu cheia sudurii)', v?.avertismente)
    // paritatea plan de import ↔ re-legare pe aceeași foaie (aceeași funcție comună, lungimea din fișier = cea stocată)
    const p = (await plan(db, 'MPA', PA, TA5, PL5)).rows?.[0]?.p
    const propus = new Map((v?.randuri || []).map(x => [x.cheie, x.in]))
    const cheiePar = x => [x.legatura, x.teava_id == null ? null : Number(x.teava_id), x.bucata_id == null ? null : Number(x.bucata_id), x.cod_pachet ?? null].join('|')
    const nep = (p?.randuri || []).filter(x => cheiePar(x) !== cheiePar(propus.get(x.cheie) || {}))
    asteapta(p && p.randuri.length === 7 && nep.length === 0, 'paritatea plan de import ↔ re-legare pe departajare (7 rânduri)', nep)
    asteapta(p && JSON.stringify(p.avertismente.map(a => `${a.cod}@${a.rand}`).sort()) === JSON.stringify(v.avertismente.map(a => `${a.cod}@${a.rand}`).sort()),
      'aceleași avertismente în planul de import și în re-legare', [p?.avertismente, v?.avertismente])
    // aplicarea + idempotența
    r = await relega(db, 'MPA', PA, TA5, 'tevi taiate departajate', v?.amprenta)
    asteapta(r.rows?.[0]?.r?.schimbate === 7, 'aplicarea re-leagă cele 7 rânduri (4 țevi departajate, 3 ambigue)', r)
    asteapta(await legaturi(db, TA5) === `1:teava:true:false:T5S1,2:teava:true:false:T5S2,3:teava:true:false:-,4:teava:true:false:T5S4,5:ambigua:false:false:-,6:ambigua:false:false:-,7:ambigua:false:false:-`,
      'legăturile persistate după departajare', await legaturi(db, TA5))
    r = await rplan(db, 'MPA', PA, TA5)
    asteapta(r.rows?.[0]?.p?.numar?.schimbate === 0, 'a doua previzualizare: 0 schimbări', r.rows?.[0]?.p?.numar)
  } catch (e) { ab.push('excepție: ' + String(e.message).slice(0, 300)) }
  return ab
}

// ── cazul real (Lot 1): importul T4 ÎNAINTEA pachetelor, apoi pachetele ──
// T4S1 L4CA0001 (pachet T4, cod T4S1; aceeași serie și pe un pachet T1 → același tronson câștigă), T4S2 L4CA0002 (cod T4S99 ≠ schema), T4S3 L4CA0003
// (bucată în stoc), T4S4 L4CA0004 (de două ori pe T2 = ambiguă), T4S5 fără serie, T4S6 L4CA0006 (nicăieri), T4S7 L4CA0007 (anulată de reimportul PL2)
const PL1 = payload('l1', 'T4', [1, 2, 3, 4, 5, 6, 7].map(n => rand(30 + n, `T4S${n}`, n === 5 ? null : `L4CA000${n}`)))
const PL2 = payload('l2', 'T4', PL1.randuri.filter(r => r.indicativ !== 'T4S7'))
const PACHETE_T4 = `
INSERT INTO public.executie_pachete_lansare (id, proiect_id, tronson_id, cod_document_full, km_start_m) VALUES (${KA4}, ${PA}, ${TA4}, 'PL-A4', 5100), (${KA5}, ${PA}, ${TA1}, 'PL-A5', 1500);
INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES
  (${KA4}, 1, 'teava', 'L4CA0001', 'SA00001', 12.00, 'T4S1'), (${KA4}, 2, 'teava', 'L4CA0002', 'SA00001', 12.00, 'T4S99'), (${KA4}, 3, 'teava', 'L4CA0007', 'SA00001', 12.00, 'T4S7'),
  (${KA5}, 1, 'teava', 'L4CA0001', 'SA00001', 12.00, 'T1S1'), (${KA2}, 4, 'teava', 'L4CA0004', 'SA00002', 12.30, 'T2S4'), (${KA2}, 5, 'teava', 'L4CA0004', 'SA00002', 12.30, 'T2S5');
INSERT INTO public.magazie_bucati (proiect_id, serie, sarja, provenienta, stare, tip_cod) VALUES (${PA}, 'L4CA0003', 'SA00003', 'beneficiar', 'pe_tronson', 'teava');`
const legaturi = async (db, t = TA4) => (await q(db, `SELECT string_agg(s.nr || s.sufix || ':' || d.legatura || ':' || (d.teava_id IS NOT NULL) || ':' || (d.bucata_id IS NOT NULL) || ':' || coalesce(d.cod_pachet, '-'), ',' ORDER BY s.nr) AS s
  FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = $1`, [t]))[0].s
async function pregatesteCazReal(db) {
  for (const [cheie, pl] of [['t4-l1', PL1], ['t4-l2', PL2]]) { const r = await importa(db, 'MPA', PA, TA4, cheie, pl, 'dosar T4 inainte de pachete'); if (r.code) throw new Error(`importul ${cheie}: ${r.message}`) }
  await db.exec(PACHETE_T4)
}

// ── COMPORTAMENTUL re-legării (după migrare): lista abaterilor (goală = bine) ──
async function verificaRelega(db) {
  const ab = []
  const asteapta = (cond, msg, r) => { if (!cond) ab.push(msg + (r === undefined ? '' : ': ' + JSON.stringify(r).slice(0, 300))) }
  try {
    await pregatesteCazReal(db)
    let r = await q(db, 'SELECT 1')
    asteapta(await legaturi(db) === '1:nerezolvata:false:false:-,2:nerezolvata:false:false:-,3:nerezolvata:false:false:-,4:nerezolvata:false:false:-,5:fara_serie:false:false:-,6:nerezolvata:false:false:-,7:nerezolvata:false:false:-',
      'după importurile T4 dinaintea pachetelor: toate nerezolvate (S5 fără serie; S7 anulată de reimport)', await legaturi(db))
    const s7anulata = (await q(db, `SELECT stare FROM public.izo_suduri WHERE tronson_id = ${TA4} AND nr = 7`))[0]?.stare
    asteapta(s7anulata === 'anulata', 'T4S7 e anulată (dispărută la reimportul PL2)', s7anulata)
    const legT1 = await legaturi(db, TA1)
    // (1) previzualizarea: numărătorile, tranzițiile, rândurile, avertismentele (scrise de mână din regulă)
    r = await rplan(db, 'MPA', PA, TA4)
    const v = r.rows?.[0]?.p
    asteapta(v && JSON.stringify(v.numar) === JSON.stringify({ total: 6, schimbate: 4, neschimbate: 2 }), 'previzualizarea: 6 active, 4 se schimbă, 2 rămân', v?.numar ?? r)
    asteapta(v && JSON.stringify(Object.entries(v.inainte).sort()) === JSON.stringify(Object.entries({ teava: 0, bucata: 0, nerezolvata: 5, ambigua: 0, fara_serie: 1 }).sort())
      && JSON.stringify(Object.entries(v.dupa).sort()) === JSON.stringify(Object.entries({ teava: 2, bucata: 1, nerezolvata: 1, ambigua: 1, fara_serie: 1 }).sort()),
    'înainte: 5 nerezolvate + 1 fără serie; după: 2 țeavă, 1 bucată, 1 ambiguă, 1 nerezolvată, 1 fără serie (anulata T4S7 nu se numără)', v && [v.inainte, v.dupa])
    asteapta(v && JSON.stringify(Object.entries(v.tranzitii).sort()) === JSON.stringify([['nerezolvata>ambigua', 1], ['nerezolvata>bucata', 1], ['nerezolvata>teava', 2]]), 'tranzițiile pe tip', v?.tranzitii)
    asteapta(v && v.randuri.map(x => `${x.cheie}:${x.din.legatura}>${x.in.legatura}:${x.in.cod_pachet ?? '-'}:${x.in.teava_id != null}:${x.in.bucata_id != null}`).sort().join(',') ===
      'T4S1:nerezolvata>teava:T4S1:true:false,T4S2:nerezolvata>teava:T4S99:true:false,T4S3:nerezolvata>bucata:-:false:true,T4S4:nerezolvata>ambigua:-:false:false',
    'rândurile care se schimbă: S1 țeava T4 (același tronson câștigă față de T1), S2 țeava (cod diferit), S3 bucata din stoc, S4 ambiguă', v?.randuri)
    asteapta(v && v.avertismente.map(a => `${a.cod}@${a.cheie}`).sort().join(',') === 'cod_diferit_pachet@T4S2,serie_ambigua_pachete@T4S4', 'avertismentele (fără km: nestocat)', v?.avertismente)
    const tS1 = (await q(db, `SELECT id FROM public.executie_tevi WHERE pachet_id = ${KA4} AND poz_in_pachet = 1`))[0].id
    asteapta(v && v.randuri.find(x => x.cheie === 'T4S1')?.in.teava_id === Number(tS1), 'T4S1 legată de țeava pachetului T4 (nu de cea cu aceeași serie de pe T1)', v?.randuri?.find(x => x.cheie === 'T4S1'))
    // (2) PARITATEA (L19): planul de import pe aceeași foaie (PL2) dă aceeași legătură pe fiecare rând (cea propusă sau cea stocată, dacă nu se schimbă)
    r = await plan(db, 'MPA', PA, TA4, PL2)
    const pi = r.rows?.[0]?.p
    const propus = new Map((v?.randuri || []).map(x => [x.cheie, x.in]))
    const stocat = new Map((await q(db, `SELECT 'T4S' || s.nr || s.sufix AS k, d.legatura, d.teava_id, d.bucata_id, d.cod_pachet FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = ${TA4} AND s.stare <> 'anulata'`)).map(x => [x.k, x]))
    const cheiePar = x => [x.legatura, x.teava_id == null ? null : Number(x.teava_id), x.bucata_id == null ? null : Number(x.bucata_id), x.cod_pachet ?? null].join('|')
    const neparitate = (pi?.randuri || []).filter(x => cheiePar(x) !== cheiePar(propus.get(x.cheie) || stocat.get(x.cheie) || {}))
    asteapta(pi && pi.randuri.length === 6 && neparitate.length === 0, 'paritatea plan de import ↔ re-legare pe aceeași foaie (6 rânduri: legătură, țeavă, bucată, cod pachet)', neparitate)
    asteapta(pi && pi.randuri.filter(x => (x.schimbari || []).includes('legatura')).map(x => x.cheie).sort().join(',') === 'T4S1,T4S2,T4S3,T4S4', 'planul de import vede aceleași 4 legături schimbate', pi?.randuri?.map(x => [x.cheie, x.schimbari]))
    // (3) confirmarea veche: o corectare în pachet (codul sudurii) după previzualizare = PT412 (HTTP 412), nimic scris
    const amp0 = v?.amprenta
    await db.exec(`UPDATE public.executie_tevi SET sudura_cod = 'T4S1X' WHERE id = ${tS1}`)
    const s0 = await stare(db)
    r = await relega(db, 'MPA', PA, TA4, 'pachetele incarcate dupa import', amp0)
    asteapta(r.code === 'PT412' && egalStare(s0, await stare(db)), 'confirmarea veche (pachetul s-a schimbat după previzualizare) = PT412, nimic scris', r)
    // o altă scriere pe sudurile tronsonului după previzualizare (server_ver schimbat, ca orice scriere E4b / import) = PT412
    r = await rplan(db, 'MPA', PA, TA4); const amp1 = r.rows?.[0]?.p?.amprenta
    await db.exec(`UPDATE public.izo_suduri SET server_ver = nextval('public.izo_server_ver_seq') WHERE tronson_id = ${TA4} AND nr = 6`)
    const s1 = await stare(db)
    r = await relega(db, 'MPA', PA, TA4, 'pachetele incarcate dupa import', amp1)
    asteapta(r.code === 'PT412' && egalStare(s1, await stare(db)), 'o scriere pe sudurile tronsonului după previzualizare = PT412, nimic scris', r)
    // validările (refuz, nimic scris)
    r = await rplan(db, 'MPA', PA, TA4); const amp = r.rows?.[0]?.p?.amprenta
    asteapta(r.rows?.[0]?.p?.numar?.total === 6 && r.rows[0].p.numar.schimbate === 4 && amp !== amp1 && amp !== amp0, 'după scrierea intermediară: tot 6 active / 4 schimbări, amprentă nouă', r.rows?.[0]?.p?.numar)
    for (const [de, mot, am, cod, pre] of [['motiv gol', '  ', amp, '22023'], ['motiv peste 500', 'x'.repeat(501), amp, '22023'], ['amprentă invalidă', 'ok motiv', 'ABC', '22023'],
      ['amprentă lipsă', 'ok motiv', null, '22023'], ['SERIALIZABLE', 'ok motiv', amp, '25001', 'SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;']]) {
      const sx = await stare(db)
      r = await relega(db, 'MPA', PA, TA4, mot, am, { pre })
      asteapta(r.code === cod && egalStare(sx, await stare(db)), `${de} = ${cod}, nimic scris`, r)
    }
    // (3b) protocolul (Jakarinos r1 P1): în tranzacția aplicării, după RPC, re-legarea ține lock-ul consultativ EXCLUSIV (73010, proiect) — cel pe care
    // scriitorii pachetelor / țevilor / bucăților îl cer PARTAJAT — și ACCESS SHARE pe cele 4 tabele-sursă; nu ține tronsonul FOR UPDATE (nici un lock
    // de rând vizibil: verificat static la §0). Tranzacția de probă se anulează (ROLLBACK), aplicarea reală vine mai jos.
    {
      await db.exec(`BEGIN; SET LOCAL ROLE authenticated; ${jwt(U.MPA, 'authenticated')}`)
      let lk = null
      try {
        await db.query('SELECT public.fn_izo_dosar_relega($1::bigint, $2::bigint, $3, $4)', [PA, TA4, 'proba lock', amp])
        lk = (await db.query(`SELECT (SELECT string_agg(l.mode || ':' || l.granted, ',') FROM pg_locks l WHERE l.locktype = 'advisory' AND l.classid = 73010 AND l.objid = $1 AND l.objsubid = 2 AND l.pid = pg_backend_pid()) AS adv,
          (SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_locks l JOIN pg_class c ON c.oid = l.relation WHERE l.pid = pg_backend_pid() AND l.mode = 'AccessShareLock' AND l.granted
             AND c.relname IN ('executie_pachete_lansare', 'executie_tevi', 'executie_tronsoane', 'magazie_bucati')) AS tab`, [PA])).rows[0]
      } catch (e) { lk = { eroare: e.message } }
      await db.exec('ROLLBACK')
      asteapta(lk?.adv === 'ExclusiveLock:true' && lk?.tab === 'executie_pachete_lansare,executie_tevi,executie_tronsoane,magazie_bucati',
        'aplicarea ține lock-ul exclusiv (73010, proiect) și ACCESS SHARE pe pachete / țevi / tronsoane / bucăți până la COMMIT', lk)
    }
    // (4) aplicarea
    const suduriInainte = await q(db, `SELECT md5(string_agg(to_jsonb(s)::text, ',' ORDER BY s.id)) AS m FROM public.izo_suduri s`)
    const provInainte = await q(db, `SELECT md5(string_agg(concat_ws(':', d.id, d.sudura_id, d.import_id, d.rand, d.indicativ_brut, d.refacuta, d.remediere, d.serie_teava, d.sarja, d.lungime_m, d.poanson), ',' ORDER BY d.id)) AS m FROM public.izo_dosar_suduri d`)
    const anulataInainte = await q(db, `SELECT to_jsonb(d)::text AS j FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = ${TA4} AND s.nr = 7`)
    const nImp = await q(db, 'SELECT (SELECT count(*) FROM public.izo_dosar_importuri)::int AS i, (SELECT count(*) FROM public.izo_dosar_istoric)::int AS h')
    r = await relega(db, 'MPA', PA, TA4, '  pachetele de lansare incarcate dupa import  ', amp)
    const rz = r.rows?.[0]?.r
    asteapta(rz && rz.schimbate === 4 && Number.isInteger(Number(rz.relegare_id)) && JSON.stringify(Object.entries(rz.numar.tranzitii).sort()) === JSON.stringify([['nerezolvata>ambigua', 1], ['nerezolvata>bucata', 1], ['nerezolvata>teava', 2]]),
      'aplicarea: 4 rânduri re-legate, rezultatul cu tranzițiile', rz ?? r)
    asteapta(await legaturi(db) === '1:teava:true:false:T4S1X,2:teava:true:false:T4S99,3:bucata:false:true:-,4:ambigua:false:false:-,5:fara_serie:false:false:-,6:nerezolvata:false:false:-,7:nerezolvata:false:false:-',
      'legăturile persistate (T4S7 anulată rămâne cum era, deși seria ei e acum în pachet)', await legaturi(db))
    asteapta((await q(db, `SELECT md5(string_agg(to_jsonb(s)::text, ',' ORDER BY s.id)) AS m FROM public.izo_suduri s`))[0].m === suduriInainte[0].m, 'izo_suduri neatinse (identitate, poanson, dată, server_ver)')
    asteapta((await q(db, `SELECT md5(string_agg(concat_ws(':', d.id, d.sudura_id, d.import_id, d.rand, d.indicativ_brut, d.refacuta, d.remediere, d.serie_teava, d.sarja, d.lungime_m, d.poanson), ',' ORDER BY d.id)) AS m FROM public.izo_dosar_suduri d`))[0].m === provInainte[0].m,
      'izo_dosar_suduri: doar coloanele legăturii s-au schimbat (importul, rândul, seria, poansonul … neatinse)')
    asteapta((await q(db, `SELECT to_jsonb(d)::text AS j FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = ${TA4} AND s.nr = 7`))[0].j === anulataInainte[0].j, 'rândul dosar al sudurii anulate: neatins (nici actualizat_la)')
    asteapta(JSON.stringify(await q(db, 'SELECT (SELECT count(*) FROM public.izo_dosar_importuri)::int AS i, (SELECT count(*) FROM public.izo_dosar_istoric)::int AS h')) === JSON.stringify(nImp), 'importurile și istoricul importurilor: neatinse')
    asteapta(await legaturi(db, TA1) === legT1, 'alt tronson (T1) neatins')
    // (5) urma: cine / când / motiv / câte / numărătorile / imaginile complete
    const g = (await q(db, 'SELECT * FROM public.izo_dosar_relegari'))
    asteapta(g.length === 1 && g[0].creat_de === U.MPA && g[0].motiv === 'pachetele de lansare incarcate dupa import' && g[0].n_schimbate === 4 && g[0].amprenta_plan === amp
      && Number(g[0].proiect_id) === PA && Number(g[0].tronson_id) === TA4 && g[0].creat_la != null
      && JSON.stringify(Object.entries(g[0].numar.dupa).sort()) === JSON.stringify(Object.entries({ teava: 2, bucata: 1, nerezolvata: 1, ambigua: 1, fara_serie: 1 }).sort())
      && g[0].schimbari.length === 4 && g[0].schimbari.every(x => x.inainte?.legatura === 'nerezolvata' && x.dupa?.legatura && x.inainte.sudura_id === x.dupa.sudura_id && 'serie_teava' in x.inainte && 'actualizat_la' in x.dupa),
    'urma: un rând (MPA, motivul tăiat, 4 schimbări, amprenta confirmată, numărătorile după, imaginile complete înainte / după)', g.map(x => ({ ...x, schimbari: x.schimbari?.length })))
    // (6) idempotența: a doua previzualizare = 0; a doua aplicare = nimic scris; reîncercarea cu amprenta veche = PT412
    r = await rplan(db, 'MPA', PA, TA4)
    const v2 = r.rows?.[0]?.p
    asteapta(v2 && v2.numar.schimbate === 0 && v2.randuri.length === 0 && v2.numar.total === 6, 'a doua previzualizare: 0 schimbări', v2?.numar)
    const s2 = await stare(db)
    r = await relega(db, 'MPA', PA, TA4, 'a doua rulare', v2?.amprenta)
    asteapta(r.rows?.[0]?.r?.schimbate === 0 && r.rows[0].r.relegare_id === null && egalStare(s2, await stare(db)), 'a doua aplicare: 0 schimbări, nimic scris (nici urmă)', r)
    r = await relega(db, 'MPA', PA, TA4, 'pachetele de lansare incarcate dupa import', amp)
    asteapta(r.code === 'PT412' && egalStare(s2, await stare(db)), 'reîncercarea cu amprenta de dinainte = PT412, nimic scris', r)
    // (7) planul de import pe aceeași foaie: fără schimbare de legătură; garda sursei neocolită
    r = await plan(db, 'MPA', PA, TA4, PL2)
    asteapta(r.rows?.[0]?.p && r.rows[0].p.randuri.every(x => !(x.schimbari || []).includes('legatura') && !(x.schimbari || []).includes('cod_pachet')), 'planul de import după re-legare: nicio schimbare de legătură / cod pachet', r.rows?.[0]?.p?.randuri?.map(x => [x.cheie, x.schimbari]))
    r = await importa(db, 'MPA', PA, TA4, 't4-l2-bis', PL2)
    asteapta(r.code === '23505' && /sursa_deja_importata/.test(r.message), 'reimportul aceleiași foi = 23505 sursa_deja_importata (garda sursei neocolită)', r)
  } catch (e) { ab.push('excepție: ' + String(e.message).slice(0, 300)) }
  return ab
}

// ── drepturile, citirea, imuabilitatea, calea importului după migrare ──
async function verificaDrepturi(db) {
  const ab = []
  const asteapta = (cond, msg, r) => { if (!cond) ab.push(msg + (r === undefined ? '' : ': ' + JSON.stringify(r).slice(0, 240))) }
  try {
    await pregatesteCazReal(db)
    let r
    for (const c of ['EXE', 'MPB', 'NOMOD', 'RSTR']) {
      r = await rplan(db, c, PA, TA4); asteapta(r.code === '42501', `${c}: previzualizarea pe A = 42501`, r)
      const s = await stare(db)
      r = await relega(db, c, PA, TA4, 'motiv proba', '0'.repeat(64)); asteapta(r.code === '42501' && egalStare(s, await stare(db)), `${c}: aplicarea pe A = 42501, nimic scris`, r)
    }
    r = await rplan(db, null, PA, TA4, { rol: 'anon' }); asteapta(r.code === '42501' && /permission denied/.test(r.message), 'anon: fără EXECUTE pe previzualizare', r)
    r = await relega(db, null, PA, TA4, 'motiv proba', '0'.repeat(64), { rol: 'anon' }); asteapta(r.code === '42501' && /permission denied/.test(r.message), 'anon: fără EXECUTE pe aplicare', r)
    // service_role (BYPASSRLS, fără JWT de utilizator): fără EXECUTE pe cele două RPC-uri
    for (const sql of [`SELECT public.fn_izo_dosar_relega_plan(${PA}, ${TA4})`, `SELECT public.fn_izo_dosar_relega(${PA}, ${TA4}, 'motiv proba', '${'0'.repeat(64)}')`]) {
      await db.exec('BEGIN; SET LOCAL ROLE service_role')
      try { await db.query(sql); r = { rows: 'TRECE' } } catch (e) { r = { code: e.code, message: e.message } }
      await db.exec('ROLLBACK')
      asteapta(r.code === '42501' && /permission denied/.test(r.message), 'service_role: fără EXECUTE', r)
    }
    r = await ca(db, 'MPA', `SELECT public.fn_izo_dosar_reconciliaza(${PA}, ${TA4}, 4, 'T4S1', 'L4CA0001', NULL, 12.00) AS x`); asteapta(r.code === '42501', 'funcția comună: fără EXECUTE pentru authenticated', r)
    r = await rplan(db, 'MPA', PA, TB1); asteapta(r.code === '22023', 'tronsonul altui proiect = 22023', r)
    r = await rplan(db, 'MPA', PA, TAX); asteapta(r.code === '22023' && /nu are numar/.test(r.message), 'tronsonul fără număr = 22023', r)
    r = await rplan(db, 'OWNER', PA, TA4); asteapta(!r.code && r.rows[0].p.numar.schimbate === 4, 'owner-ul previzualizează', r)
    r = await rplan(db, 'MPB', PB, TB1); asteapta(!r.code && r.rows[0].p.numar.total === 0 && r.rows[0].p.numar.schimbate === 0, 'MPB pe B / TR1: previzualizare goală (fără importuri)', r)
    r = await relega(db, 'MPB', PB, TB1, 'nimic de facut', r.rows?.[0]?.p?.amprenta)
    asteapta(r.rows?.[0]?.r?.schimbate === 0, 'MPB pe B / TR1: aplicare cu 0 schimbări', r)
    // owner-ul aplică (dreptul aceluiași nivel ca importul)
    r = await rplan(db, 'OWNER', PA, TA4)
    r = await relega(db, 'OWNER', PA, TA4, 'owner re-leaga', r.rows?.[0]?.p?.amprenta)
    asteapta(r.rows?.[0]?.r?.schimbate === 4, 'owner-ul aplică', r)
    // citirea urmei: ca importurile (owner / atribuire izo pe proiect); MP-ul altui proiect, fără modul = 0 rânduri; anon = fără SELECT
    for (const [c, n] of [['EXE', 1], ['OWNER', 1], ['MPB', 0], ['NOMOD', 0], ['RSTR', 0]]) {
      r = await ca(db, c, 'SELECT count(*)::int AS n FROM public.izo_dosar_relegari'); asteapta(r.rows?.[0]?.n === n, `${c} vede ${n} rânduri de urmă`, r)
    }
    r = await ca(db, null, 'SELECT count(*) FROM public.izo_dosar_relegari', [], { rol: 'anon' }); asteapta(r.code === '42501', 'anon: fără SELECT pe urmă', r)
    // scrierea directă: nicio cale pentru clienți; urma imuabilă și pentru postgres
    r = await ca(db, 'MPA', `INSERT INTO public.izo_dosar_relegari (proiect_id, tronson_id, motiv, amprenta_plan, n_schimbate, numar, schimbari, creat_de) VALUES (${PA}, ${TA4}, 'fals', '${'0'.repeat(64)}', 1, '{}', '[{}]', '${U.MPA}')`)
    asteapta(r.code === '42501', 'INSERT direct (authenticated) = 42501', r)
    r = await ca(db, 'MPA', `UPDATE public.izo_dosar_suduri SET legatura = 'nerezolvata', teava_id = NULL, cod_pachet = NULL WHERE id > 0`); asteapta(r.code === '42501', 'UPDATE direct pe izo_dosar_suduri (authenticated) = 42501', r)
    for (const [de, sql] of [['UPDATE', `UPDATE public.izo_dosar_relegari SET motiv = 'altul'`], ['DELETE', 'DELETE FROM public.izo_dosar_relegari'], ['TRUNCATE', 'TRUNCATE public.izo_dosar_relegari']]) {
      r = await caPostgres(db, sql); asteapta(r.code === '42501', `${de} pe urmă (postgres) = 42501`, r)
    }
    // calea scriitorului după migrare: un import nou (fn_izo_dosar_aplica → planul nou → funcția comună, ca postgres) se aplică și leagă corect
    r = await importa(db, 'MPA', PA, TA2, 't2-nou', payload('t2n', 'T2', [rand(1, 'T2S1', '254CA00007'), rand(2, 'T2S2', '254CA00013'), rand(3, 'T2S3', null)]))
    // (r5) T2S2 pe 254CA00013 (două poziții pe PL-A2, codurile T2S2 / T2S3, aceeași lungime 12,30): departajată pe codul sudurii → poziția cu T2S2
    asteapta(r.rows?.[0]?.r?.numar?.adaugate === 3 && await legaturi(db, TA2) === '1:teava:true:false:T2S1,2:teava:true:false:T2S2,3:fara_serie:false:false:-'
      && r.rows[0].r.avertismente.map(a => `${a.cod}@${a.rand}`).join(',') === 'departajat_sudura@2',
    'importul după migrare (calea izo_montaj_writer) leagă prin funcția comună (T2S2 departajată pe cod)', [r, await legaturi(db, TA2)])
  } catch (e) { ab.push('excepție: ' + String(e.message).slice(0, 300)) }
  return ab
}

// PARITATEA planului de import: aceeași bază, bateria înainte / după migrare (opțional și după revenire); { mig } = textul (mutanții)
async function verificaParitate(mig = MIG, { cuRevenire = false } = {}) {
  const ab = []
  const b = await bazaNoua()
  try {
    await pregatesteParitate(b)
    await b.exec(PACHETE_DEP)   // (r5) țevile tăiate: serii noi, nefolosite de bateria veche
    const vechi = await ruleazaBaterie(b)
    const depText = async () => { const o = {}; for (const [k, pl] of DEP) { const r = await planText(b, 'MPA', PA, TA1, pl); o[k] = r.code ? `EROARE ${r.code}: ${r.message}` : r.rows[0].t } return o }
    const vechiDep = await depText()
    const a = await livreaza(b, mig)
    if (!a.ok) { ab.push('migrarea nu se aplică: ' + a.eroare.slice(0, 200)); return { ab, vechi } }
    const nou = await ruleazaBaterie(b)
    const dif = Object.keys(vechi).filter(k => vechi[k] !== nou[k])
    if (dif.length) ab.push(`paritate: ${dif.length} payload-uri diferă după migrare (${dif.slice(0, 5).join(', ')}): ${String(vechi[dif[0]]).slice(0, 160)} ≠ ${String(nou[dif[0]]).slice(0, 160)}`)
    // (r5) departajarea: schimbă DOAR rândurile 'ambigua' de dinainte, exact cum cere regula
    const errDep = Object.entries(vechiDep).filter(([, t]) => t.startsWith('EROARE'))
    if (errDep.length) ab.push('bateria departajării înainte de migrare: ' + errDep.map(([k, t]) => k + ' ' + t.slice(0, 120)).join('; '))
    else ab.push(...(await verificaDepPlan(b, vechiDep)).map(x => 'departajare: ' + x))
    if (cuRevenire) {
      const rv = await revino(b)
      if (!rv.ok) ab.push('revenirea: ' + rv.eroare.slice(0, 200))
      const dupaRev = await ruleazaBaterie(b)
      const dif2 = Object.keys(vechi).filter(k => vechi[k] !== dupaRev[k])
      if (dif2.length) ab.push(`paritate după revenire: ${dif2.length} diferă`)
      const depRev = await depText()
      const dif3 = Object.keys(vechiDep).filter(k => vechiDep[k] !== depRev[k])
      if (dif3.length) ab.push(`departajarea după revenire: ${dif3.length} payload-uri diferă de planul 20270117a`)
    }
    return { ab, vechi }
  } finally { await b.close() }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('0. validatorul runnerului, forma fișierelor, amprentele, planul nou = planul 20270117a cu reconcilierea delegată, detectorul porților')
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(PLAFON_LIVRARE === 15000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE} + --plafon-extins: ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vx.ok && /PLAFON_EXTINS_DIFERIT/.test(vx.out), 'migrarea fără --plafon-extins = refuz: ' + vx.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr2 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(!vr2.ok && /PLAFON_DIFERIT/.test(vr2.out), 'revenirea cu runnerul la 15000 = refuz: ' + vr2.out.split('\n')[0].slice(0, 120))
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, `supabase/tests/${NUME}_concurenta.sh`, 'scripts/pglite/test_izometrie_dosar_relega_local.mjs', 'docs/ctc/S1_IMPORT_SUDURI_DOSAR.md', 'src/IzoDosarRelega.jsx', 'src/lib/izoDosarRelega.js']) {
    const brut = existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), 'utf8') : '﻿'
    ok(brut.charCodeAt(0) !== 0xFEFF && !/\r/.test(brut), `${f}: există, fără BOM, LF`)
  }
  ok(/^-- Version 20270133120000\. NEAPLICAT\./.test(MIG), 'versiunea migrării: 20270133120000')
  // amprentele din precondiție = corpurile din textele 20270117a (planul, blocarea, aplicarea, gărzile, sursa) și 20270114a; v3.1 din 20270125a
  const C17 = ['CREATE FUNCTION public.fn_izo_dosar_plan(', 'CREATE FUNCTION public.fn_izo_dosar_blocheaza(', 'CREATE FUNCTION public.fn_izo_dosar_aplica(',
    'CREATE FUNCTION public.fn_izo_dosar_garda(', 'CREATE FUNCTION public.fn_izo_dosar_imuabil(', 'CREATE FUNCTION public.fn_izo_sudura_sursa(']
  const amp17 = C17.map(c => md5(corp(MIG17, c)))
  const preMig = MIG.slice(0, MIG.indexOf('END $pre$;')), postMig = MIG.slice(MIG.indexOf('DO $post$'))
  ok(amp17[0] === MD5_PLAN17 && amp17.every(m => preMig.includes(`'${m}'`)) && amp17.slice(1, 5).every(m => postMig.includes(`'${m}'`)),
    'precondiția cere corpurile 20270117a (calculate din text: ' + amp17.map(m => m.slice(0, 8)).join(' ') + '); postcondiția le cere pe cele 4 neatinse')
  const M14 = citeste('supabase/migrations/20270114a_izometrie_buletine_ndt.sql')
  ok(md5(corp(M14, 'CREATE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text)')) === 'b95f48de906c9d0047579ca69e961349' && preMig.includes("'b95f48de906c9d0047579ca69e961349'")
    && md5(corp(M14, 'CREATE FUNCTION public.fn_sud_tronson_nr(p_cod text)')) === '98b53b0b9a5285bf189e7f4dec9c0d5e' && preMig.includes("'98b53b0b9a5285bf189e7f4dec9c0d5e'"),
  'fn_sud_drept / fn_sud_tronson_nr: amprentele din 20270114a')
  ok(md5(corp(M25, CAP_NORM)) === MD5_V31 && preMig.includes(`'${MD5_V31}'`) && preMig.includes(`'${MD5_V32}'`) && (NORM_V32 === null || md5(corp(NORM_V32, CAP_NORM)) === MD5_V32),
    `normalizatorul: v3.1 = ${MD5_V31.slice(0, 8)} (20270125a), v3.2 = ${MD5_V32.slice(0, 8)} (20270132a${NORM_V32 === null ? ', branch-ul indisponibil local: nereverificat' : ', din branch'})`)
  // amprentele NOI (postcondiția migrării și precondiția revenirii) = corpurile din migrare
  const NOI = [['fn_izo_dosar_plan(bigint, bigint, jsonb)', 'CREATE OR REPLACE FUNCTION public.fn_izo_dosar_plan('], ['fn_izo_dosar_reconciliaza(bigint, bigint, integer, text, text, numeric, numeric)', 'CREATE FUNCTION public.fn_izo_dosar_reconciliaza('],
    ['fn_izo_dosar_relega_plan(bigint, bigint)', 'CREATE FUNCTION public.fn_izo_dosar_relega_plan('], ['fn_izo_dosar_relega(bigint, bigint, text, text)', 'CREATE FUNCTION public.fn_izo_dosar_relega(']]
  ok(NOI.every(([s, c]) => { const m = md5(corp(MIG, c)); return postMig.includes(`('public.${s}', '${m}'`) && REV.includes(`('public.${s}', '${m}'`) }),
    'amprentele celor 4 corpuri din migrare apar în postcondiție și în precondiția revenirii: ' + NOI.map(([, c]) => md5(corp(MIG, c)).slice(0, 8)).join(' '))
  // planul din revenire = 20270117a VERBATIM (tot textul funcției, doar „OR REPLACE” în plus)
  const plan17 = functie(MIG17, 'CREATE FUNCTION public.fn_izo_dosar_plan(')
  ok(functie(REV, 'CREATE OR REPLACE FUNCTION public.fn_izo_dosar_plan(') === plan17.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION') && REV.includes(`'${MD5_PLAN17}'`),
    'revenirea repune planul 20270117a verbatim (textul întreg) și îl verifică după (07613c64)')
  // planul NOU = planul 20270117a cu EXACT liniile reconcilierii înlocuite (diff pe multiseturi de linii)
  const planNou = functie(MIG, 'CREATE OR REPLACE FUNCTION public.fn_izo_dosar_plan(')
  const linii = t => t.split('\n'), multi = l => l.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map())
  const scade = (a, b) => { const m = multi(a), n = multi(b), o = []; for (const [k, v] of m) for (let i = 0; i < v - (n.get(k) || 0); i++) o.push(k); return o }
  const vechiL = linii(plan17.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')), nouL = linii(planNou)
  const scoase = scade(vechiL, nouL), puse = scade(nouL, vechiL)
  const i0 = vechiL.indexOf('    -- reconcilierea cu executie_tevi (serie în pachetele proiectului; același tronson are prioritate) și cu magazie_bucati (rădăcini active)')
  const i1 = vechiL.indexOf("    IF v_leg IN ('nerezolvata', 'ambigua', 'fara_serie') THEN v_ner := v_ner + 1; END IF;")
  const blocVechi = vechiL.slice(i0, i1).filter(l => !l.startsWith('    v_serie := ') && !l.startsWith('    v_poanson := '))
  const asteptatScoase = [...blocVechi, '  -- toleranța km schemă ↔ pachet (metri): poz_km_m e întreg, documentele au centimetri; 1,00 m = ok, 1,01 m = avertisment', '  c_km_toleranta_m CONSTANT numeric := 1.00;',
    '  v_serie text; v_canon text; v_teava bigint; v_tn integer; v_tcod_pachet text; v_poz_km integer; v_bucata bigint; v_bn integer; v_leg text;']
  ok(i0 > 0 && i1 > i0 && JSON.stringify([...scoase].sort()) === JSON.stringify([...asteptatScoase].sort()) && puse.length === 10
    && puse.includes('    v_rec := public.fn_izo_dosar_reconciliaza(p_proiect, p_tronson, v_tnr, v_cheie, v_serie, v_km, v_lung);')
    && puse.filter(l => !l.trimStart().startsWith('--')).every(l => /v_rec|v_avert|jsonb_array_elements\(v_rec|v_serie text; v_teava/.test(l)),
  `planul nou = planul 20270117a fără blocul reconcilierii (${scoase.length} linii scoase, exact cele ${i1 - i0} ale blocului + 3 din DECLARE) și cu ${puse.length} linii puse (apelul funcției comune)`)
  // funcția comună conține interogările reconcilierii VERBATIM (cele două SELECT-uri și regula ramurilor)
  const fc = functie(MIG, 'CREATE FUNCTION public.fn_izo_dosar_reconciliaza(')
  // (indentarea: în plan blocul stă cu 4 spații mai adânc, în ramura ELSE a seriei)
  const sel1 = plan17.slice(plan17.indexOf('      SELECT count(*), min(t.id)'), plan17.indexOf("      SELECT count(*), min(b.id)")).replace(/^    /gm, '')
  const sel2 = plan17.slice(plan17.indexOf("      SELECT count(*), min(b.id)"), plan17.indexOf('      IF v_tn = 1 THEN')).replace(/^    /gm, '')
  ok(sel1.length > 400 && fc.includes(sel1) && sel2.length > 150 && fc.includes(sel2) && fc.includes("c_km_toleranta_m CONSTANT numeric := 1.00;")
    && fc.includes("upper(regexp_replace(v_serie, '[[:space:]._/-]', '', 'g'))"), 'funcția comună: interogările pachete / stoc verbatim din 20270117a, toleranța 1,00 m mutată cu ele')
  // (r5) departajarea: candidații = EXACT condiția numărătorii (aceeași clauză FROM … WHERE, spațiile normalizate), toleranța 0,01 m, ordinea criteriilor
  const spatii = s => s.replace(/\s+/g, ' ').trim()
  const whereNum = sel1.slice(sel1.indexOf('FROM public.executie_tevi t JOIN'), sel1.lastIndexOf(';'))
  const iDep = fc.indexOf('  IF v_tn > 1 THEN\n    SELECT count(*) FILTER (WHERE c.cod)')
  const whereDep = iDep > 0 ? fc.slice(fc.indexOf('FROM public.executie_tevi t JOIN', iDep), fc.indexOf(') c;', iDep)) : ''
  const decizie = ["IF v_n_cod = 1 AND v_n_lung = 1 AND v_t_lung <> v_t_cod THEN v_crit := 'conflict';", "ELSIF v_n_cod = 1 THEN v_ales := v_t_cod; v_crit := 'sudura';",
    "ELSIF v_n_lung = 1 AND v_n_cod = 0 THEN v_ales := v_t_lung; v_crit := 'lungime';", "ELSIF v_n_lung = 1 AND v_n_cod_lung = 1 THEN v_ales := v_t_lung; v_crit := 'lungime';",
    "ELSIF v_n_lung = 1 THEN v_crit := 'conflict';"].map(s => fc.indexOf(s))
  ok(whereNum.length > 300 && spatii(whereDep) === spatii(whereNum) && fc.includes('c_lung_toleranta_m CONSTANT numeric := 0.01;')
    && fc.includes('ELSE abs(t.lungime_m - p_lung) <= c_lung_toleranta_m END AS lung') && decizie.every((x, i) => x > iDep && (i === 0 || x > decizie[i - 1]))
    && fc.indexOf('  IF v_tn = 1 OR v_ales IS NOT NULL THEN') > decizie[4],
  'departajarea: aceeași condiție a candidaților ca numărătoarea (prioritatea tronsonului), toleranța 0,01 m (≤), conflictul verificat înaintea alegerii')
  // poarta 0e: funcțiile EXPUSE (EXECUTE pentru authenticated) fără cuvintele interzise, nici în comentarii
  for (const cap of ['CREATE OR REPLACE FUNCTION public.fn_izo_dosar_plan(', 'CREATE FUNCTION public.fn_izo_dosar_relega_plan(', 'CREATE FUNCTION public.fn_izo_dosar_relega(', 'CREATE FUNCTION public.fn_izo_dosar_reconciliaza(']) {
    const f = functie(MIG, cap).toLowerCase()
    ok(!/set_config|\bexecute\b|request\.jwt|session_authorization|\b(set|reset)\s+(local\s+|session\s+)?role\b|u&/.test(f), `0e: ${cap.replace(/^CREATE (OR REPLACE )?FUNCTION public\./, '')} fără set_config / execute / identitate`)
  }
  // detectorul porților (docs/izometrie/PORTI_REGULA.md, CI izometrie-porti-regula)
  let det
  try { det = { cod: 0, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { cod: e.status, out: String(e.stdout || '') + String(e.stderr || '') } }
  const linieDet = f => (det.out.split('\n').find(l => l.includes(f)) || 'LIPSA').trim()
  ok(det.cod === 0 && /^OK /.test(linieDet(`migrations/${NUME}.sql`)) && /^OK /.test(linieDet(`revenire/${NUME_REV}.sql`)),
    `detectorul porților: cod ${det.cod}; ${linieDet(`migrations/${NUME}.sql`).slice(0, 110)}; ${linieDet(`revenire/${NUME_REV}.sql`).slice(0, 110)}`)
  // L14 în revenire: porți → obiecte → LOCK NOWAIT → „fără date”, toate în $pre$; DROP-urile după
  const REVc = faraComentarii(REV)
  const iS = REVc.indexOf('starea nu e cea pusa de migrare'), iL = REVc.indexOf('LOCK TABLE public.izo_dosar_relegari IN ACCESS EXCLUSIVE MODE NOWAIT;')
  const iN = REVc.indexOf('SELECT count(*) INTO v_n FROM public.izo_dosar_relegari;'), iPre = REVc.indexOf('END $pre$;')
  ok(iS > 0 && REVc.indexOf('portile Izometrie nu sunt verzi inainte') < iS && iL > iS && iL < iN && iN < iPre && REVc.indexOf('DROP FUNCTION public.fn_izo_dosar_relega(') > iPre,
    'revenirea: porți → obiecte → LOCK NOWAIT → „fără date”, toate în $pre$; DROP-urile după (L14)')
  // L06: ordinea lock-urilor din aplicare (Jakarinos r1 P1): dreptul (ieftin) → rândurile (proiect FOR SHARE, tronson FOR SHARE, dosar FOR UPDATE) →
  // protocolul 20261102a (tabele ACCESS SHARE → lock-ul exclusiv 73010) → planul sub lock → amprenta → scrieri; fără tronson FOR UPDATE / fn_izo_dosar_blocheaza
  const fa = faraComentarii(functie(MIG, 'CREATE FUNCTION public.fn_izo_dosar_relega('))
  const ord = ['pg_advisory_xact_lock_shared', "fn_sud_drept(p_proiect, 'scriere')", 'FROM public.executie_proiecte WHERE id = p_proiect FOR SHARE',
    'FROM public.executie_tronsoane WHERE id = p_tronson AND proiect_id = p_proiect FOR SHARE', 'ORDER BY x.id FOR UPDATE', 'fn_izo_lock_proiect(p_proiect, true)',
    // (Jakarinos r2 P1) după lock-ul exclusiv: pachetele proiectului FOR UPDATE NOWAIT, apoi țevile lor FOR SHARE NOWAIT
    'FROM public.executie_pachete_lansare k WHERE k.proiect_id = p_proiect ORDER BY k.id FOR UPDATE NOWAIT',
    'WHERE k.proiect_id = p_proiect ORDER BY t.id FOR SHARE OF t NOWAIT',
    'fn_izo_dosar_relega_plan(p_proiect, p_tronson)', "v_plan->>'amprenta' IS DISTINCT FROM p_amprenta", 'UPDATE public.izo_dosar_suduri'].map(s => fa.indexOf(s))
  ok(ord.every((x, i) => x > 0 && (i === 0 || x > ord[i - 1])) && !/fn_izo_dosar_blocheaza|FOR UPDATE[^;]*executie_tronsoane|executie_tronsoane[^;]*FOR UPDATE/.test(fa),
    'aplicarea: dreptul → proiect / tronson FOR SHARE → dosar FOR UPDATE → fn_izo_lock_proiect (exclusiv 73010) → planul → amprenta → scrieri; tronsonul niciodată FOR UPDATE (L01 / L06)')
  // (Jakarinos r3 P2) refuzul NOWAIT = PT409 (HTTP 409 prin PostgREST), dintr-un sub-bloc care cuprinde EXACT cele două instrucțiuni NOWAIT (acolo
  // lock_not_available nu poate fi expirarea lock_timeout); singurul EXCEPTION din funcție
  const sub = fa.slice(fa.indexOf('  BEGIN\n    PERFORM 1 FROM public.executie_pachete_lansare k'), fa.indexOf('  END;', fa.indexOf('EXCEPTION WHEN lock_not_available')) + 6)
  ok(sub.split('\n').filter(l => l.trim()).length === 6 && (sub.match(/NOWAIT;/g) || []).length === 2 && (fa.match(/EXCEPTION WHEN/g) || []).length === 1
    && sub.includes("  EXCEPTION WHEN lock_not_available THEN\n    RAISE EXCEPTION 'izo_dosar: ocupat: pachetele proiectului au o modificare in curs; nimic scris, reincearca' USING ERRCODE = 'PT409';\n  END;"),
  'refuzul NOWAIT: sub-blocul cu exact cele 2 instrucțiuni NOWAIT → PT409 (HTTP 409, refuz cert), singurul EXCEPTION al aplicării')
  const md5Lock = CAP_LOCK.map(c => md5(corp(M02a, c)))
  ok(JSON.stringify(md5Lock) === JSON.stringify(MD5_LOCK) && MD5_LOCK.every(m => preMig.split(`'${m}'`).length === 2)
    && M02a.split('pg_advisory_xact_lock(73010, p_proiect::integer)').length === 2 && M02a.split('pg_advisory_xact_lock_shared(73010, v::integer)').length === 2,
  'protocolul lock-ului pe proiect: amprentele celor 3 funcții 20261102a (calculate din text) apar în precondiție; aceeași cheie 73010 la exclusiv și partajat')
}

console.log('1. refuzurile migrării (pe bază nouă, nimic schimbat)')
for (const [eticheta, opt, motiv, pregatire, norm] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['marcajul altei migrări', { nume: NUME17 }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 2000', { plafon: 2000, marcajPlafon: 2000 }, /PLAFON_TRANZACTIE lipsa/],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['porțile Izometrie roșii', {}, /portile Izometrie nu sunt verzi inainte: \{e4b\}/, `CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e4b}'::text[] $f$`],
  ['E4: izo_montaj_writer cu USAGE pe o secvență din afara listei', {}, /portile Izometrie nu sunt verzi inainte: \{"E4 ACL schema\/secvente"\}/, 'CREATE SEQUENCE public.zz_seq; GRANT USAGE ON SEQUENCE public.zz_seq TO izo_montaj_writer'],
  ['normalizatorul v1 (20270114a, înainte de v3.1)', {}, /fn_sud_cod_normalizeaza nu e niciunul/, '', 'v1'],
  ['normalizatorul v3.1 devenit DEFINER', {}, /fn_sud_cod_normalizeaza nu e niciunul/, 'ALTER FUNCTION public.fn_sud_cod_normalizeaza(text, integer) SECURITY DEFINER'],
  ['planul 20270117a cu alt corp', {}, /functiile 20270117a .* nu sunt cele revizuite/, `${functie(MIG17, 'CREATE FUNCTION public.fn_izo_dosar_plan(').replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION').replace("c_km_toleranta_m CONSTANT numeric := 1.00;", "c_km_toleranta_m CONSTANT numeric := 2.00;")} ${RESTAMP}`],
  ['aplicarea cu alt proprietar', {}, /functiile 20270117a .* nu sunt cele revizuite/, `ALTER FUNCTION public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text) OWNER TO postgres; ${RESTAMP}`],
  ['planul cu EXECUTE pentru anon', {}, /functiile 20270117a .* nu sunt cele revizuite/, `GRANT EXECUTE ON FUNCTION public.fn_izo_dosar_plan(bigint, bigint, jsonb) TO anon; ${RESTAMP}`],
  ['o funcție fn_izo_dosar_ în plus', {}, /starea 20270117a lipseste sau difera/, `CREATE FUNCTION public.fn_izo_dosar_x() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$; ${RESTAMP}`],
  ['fn_sud_drept cu alt corp', {}, /fn_sud_drept \/ fn_sud_tronson_nr .* nu sunt cele revizuite/, `CREATE OR REPLACE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`],
  ['fn_executie_proiect_permis (callee al dreptului) cu alt corp', {}, /lantul de drept/, `CREATE OR REPLACE FUNCTION public.fn_executie_proiect_permis(p_proiect bigint, p_scriere boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`],
  ['protocolul lock-ului: fn_izo_lock_partajat cu altă cheie', {}, /protocolul lock-ului pe proiect/, `CREATE OR REPLACE FUNCTION public.fn_izo_lock_partajat(VARIADIC p_proiecte bigint[]) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = public, pg_temp AS $f$ BEGIN PERFORM pg_advisory_xact_lock_shared(73011, 1); END $f$; ${RESTAMP}`],
  ['protocolul lock-ului: fn_izo_lock_proiect lipsă', {}, /protocolul lock-ului pe proiect/, `DROP FUNCTION public.fn_izo_lock_proiect(bigint, boolean); ${RESTAMP}`],
  ['izo_dosar_suduri.cod_pachet varchar', {},/coloanele \/ constrangerile citite/, 'ALTER TABLE public.izo_dosar_suduri ALTER COLUMN cod_pachet TYPE varchar(80)'],
  ['CHECK-ul coerenței legăturii lipsă', {}, /coloanele \/ constrangerile citite/, 'ALTER TABLE public.izo_dosar_suduri DROP CONSTRAINT izo_dosar_suduri_coerenta_ck'],
  ['FORCE ROW LEVEL SECURITY pe izo_dosar_suduri', {}, /FORCE ROW LEVEL SECURITY/, 'ALTER TABLE public.izo_dosar_suduri FORCE ROW LEVEL SECURITY'],
  ['un tabel izo_dosar_relegari existent', {}, /exista deja \(reaplicare\)/, 'CREATE TABLE public.izo_dosar_relegari (id int)'],
  ['armare persistentă a marcajului', {}, /armare persistenta refuzata/, `ALTER ROLE postgres SET gazpet.livrare_migrare = 'x'`],
]) {
  const b = await bazaNoua({ norm: norm || 'v31' })
  if (pregatire) await b.exec(pregatire)
  const inainte = await stare(b)
  const r = await livreaza(b, MIG, opt)
  ok(!r.ok && motiv.test(r.eroare) && egalStare(inainte, await stare(b)), `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  await b.close()
}
{
  const b = await bazaNoua()
  const a = await livreaza(b, MIG)
  ok(a.ok && a.note.some(n => n === '20270133a: normalizatorul fn_sud_cod_normalizeaza = v3.1 (20270125a)') && a.note.some(n => /^20270133a: izo_dosar_suduri are 0 randuri active/.test(n)),
    'aplicarea pe v3.1: anunță normalizatorul și numărul rândurilor active / nerezolvate' + (a.ok ? '' : ': ' + a.eroare))
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(!r.ok && /exista deja \(reaplicare\)/.test(r.eroare) && egalStare(s, await stare(b)), 'reaplicarea = refuz, nimic schimbat: ' + (r.eroare || '').slice(0, 100))
  await b.close()
}
if (NORM_V32) {
  const b = await bazaNoua({ norm: 'v32' })
  const a = await livreaza(b, MIG)
  ok(a.ok && a.note.some(n => n === '20270133a: normalizatorul fn_sud_cod_normalizeaza = v3.2 (20270132a)'), 'aplicarea pe v3.2 (20270132a aplicată înainte): acceptată și anunțată' + (a.ok ? '' : ': ' + a.eroare))
  await b.close()
} else console.log('  --  v3.2: branch-ul izometrie/cod-sudura-v32 indisponibil local, cazul sărit (amprenta e verificată doar textual)')

console.log('2. livrarea L15 v2 completă: manifestul = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului; dry-run')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
const dryText = text => { const t = text.replace('\nBEGIN;\n', '\nBEGIN;\n' + FIXTURI + '\n'); if (t === text) throw new Error('dry-run: BEGIN negăsit'); return t }
async function dryRun(db, eticheta) {
  const s0 = await stare(db)
  const note = []; let eroare = null
  try { await db.exec(dryText(DRY), { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const blocuri = note.filter(n => /^DRY 20270133a \S+ ok/.test(n))
  ok(!eroare && note.some(n => n === 'DRY 20270133a TOTUL OK') && blocuri.length >= 9, `${eticheta}dry-run: ${blocuri.length} blocuri ok + TOTUL OK` + (eroare ? ': ' + eroare.slice(0, 300) : ''))
  ok(egalStare(await stare(db), s0), `${eticheta}dry-run: ROLLBACK, nimic rămas`)
  return { note, eroare }
}
{
  const b = await bazaNoua()
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && egalStare(await stare(b), s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270133a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  ok(JSON.stringify(fara18) === JSON.stringify(revizuit), `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}`)
  // L25: ce TREBUIE să apară, independent de generator: tabelul, cele 3 funcții noi, politica și trigger-ele 'creat'; planul 'schimbat' (corp);
  // nimic șters; izo_suduri / izo_dosar_suduri / executie_tevi / fn_sud_* / fn_izo_dosar_aplica / _blocheaza / gărzile neatinse
  const etichete = revizuit.map(l => l.split('\t'))
  const creat = etichete.filter(x => x[2] === 'creat').map(x => x[1]).join('\n')
  ok(creat.includes('relatie public.izo_dosar_relegari') && ['fn_izo_dosar_reconciliaza', 'fn_izo_dosar_relega_plan', 'fn_izo_dosar_relega'].every(f => new RegExp(`functie public\\.${f}\\(`).test(creat))
    && creat.includes('politica public.izo_dosar_relegari.izo_dosar_relegari_api_sel') && creat.includes('trigger public.izo_dosar_relegari.a0_izo_dosar_imuabil') && creat.includes('trigger public.izo_dosar_relegari.a0_izo_dosar_truncate'),
  'lista revizuită: tabelul, cele 3 funcții, politica și cele 2 trigger-e ale urmei „creat”')
  const altfel = etichete.filter(x => x[2] !== 'creat')
  ok(altfel.length >= 1 && altfel.every(x => x[2] === 'schimbat' && /fn_izo_dosar_plan\(/.test(x[1]))
    && !etichete.some(x => /izo_suduri|izo_dosar_suduri\b|izo_dosar_importuri|izo_dosar_istoric|fn_izo_dosar_aplica|fn_izo_dosar_blocheaza|fn_izo_dosar_garda|fn_sud_|executie_tevi|magazie_bucati|schema public|^rol\t/.test(x.join('\t')) && !/executie_(proiecte|tronsoane) intern izo_dosar_relegari_/.test(x[1])),
  `schimbat = doar fn_izo_dosar_plan (${altfel.map(x => x[1]).join('; ')}); nimic șters; tabelele / funcțiile 20270117a, fn_sud_*, pachetele neatinse`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && egalStare(await stare(b), s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  const linii = manifest.split('\n'), iPl = linii.findIndex(l => /fn_izo_dosar_plan\(/.test(l))
  writeFileSync(fIncomplet, linii.filter((_, i) => i !== iPl).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(iPl >= 0 && !gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && egalStare(await stare(b), s0), 'manifest fără rândul planului schimbat = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.ok && j.note.some(m => new RegExp(`^AMPRENTA_GLOBALA dupa: ${total} diferente = manifestul`).test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_LIVRARE} ms\\)`).test(m)),
  `livrarea aprobată: diferențele (${total}) = manifestul; PLAFON_TIMP (${PLAFON_LIVRARE})` + (j.ok ? '' : ': ' + j.eroare))
  await dryRun(b, '')
  const fara = await bazaNoua()
  let ef = null; try { await fara.exec(dryText(DRY)) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_migrare FAIL/.test(ef || ''), 'dry-run pe baza fără 20270133a = eșec (t_migrare): ' + (ef || 'TRECE').slice(0, 100))
  await fara.close(); await b.close()
}

console.log('3. comportamentul, ca authenticated cu JWT-ul fiecărui cont sintetic')
{
  const { ab, vechi } = await verificaParitate(MIG, { cuRevenire: true })
  const c = acoperire(vechi)
  const erori = Object.entries(vechi).filter(([, t]) => t.startsWith('EROARE'))
  ok(ab.length === 0, `(a) paritatea planului de import: ${BATERIE.length} payload-uri identice octet cu octet (cu amprenta) înainte / după migrare și după revenire;`
    + ` departajarea (${DEP.length} payload-uri, ${DEP.reduce((n, [, , e]) => n + Object.keys(e).length, 0)} rânduri): schimbă doar rândurile 'ambigua', exact ca regula scrisă de mână; după revenire = planul vechi` + (ab.length ? ': ' + ab.join(' | ') : ''))
  ok(Object.values(c).every(n => n > 0) && erori.length === 0, '(a) bateria acoperă toate ramurile reconcilierii: ' + JSON.stringify(c) + (erori.length ? ' ERORI: ' + erori.map(([k, t]) => k + ' ' + t.slice(0, 80)).join('; ') : ''))
}
{
  const b = await bazaNoua()
  const a = await livreaza(b, MIG)
  if (!a.ok) throw new Error('migrarea nu se aplică pentru comportament: ' + a.eroare)
  const ab = await verificaRelega(b)
  ok(ab.length === 0, '(b) re-legarea în cazul real: previzualizare, paritate cu planul de import, confirmare veche, validări, aplicare, urmă, idempotență, neatinse' + (ab.length ? ': ' + ab.join(' | ') : ''))
  await b.close()
}
{
  const b = await bazaNoua()
  const a = await livreaza(b, MIG)
  if (!a.ok) throw new Error('migrarea nu se aplică pentru drepturi: ' + a.eroare)
  const ab = await verificaDrepturi(b)
  ok(ab.length === 0, '(c) drepturile, citirea urmei, imuabilitatea, importul după migrare' + (ab.length ? ': ' + ab.join(' | ') : ''))
  await b.close()
}
{
  const b = await bazaNoua()
  const a = await livreaza(b, MIG)
  if (!a.ok) throw new Error('migrarea nu se aplică pentru departajare: ' + a.eroare)
  const ab = await verificaDepartajare(b)
  ok(ab.length === 0, '(d) departajarea în re-legare (țevi tăiate pe T5): cod, lungime, dublura de graniță, conflict, fără lungime; paritate cu planul de import; aplicare + idempotență' + (ab.length ? ': ' + ab.join(' | ') : ''))
  await b.close()
}

console.log('4. revenirea: aplicare → revenire → starea exactă → reaplicare; refuzurile ei')
{
  const b = await bazaNoua()
  const s0 = await stare(b)
  ok((await livreaza(b, MIG)).ok, 'aplicare')
  const rv = await revino(b)
  const s1 = await stare(b)
  ok(rv.ok && egalStare(s0, s1), 'revenirea fără re-legări: starea EXACTĂ de dinainte (funcții cu corp / ACL / proprietar, tabele, politici, trigger-e, ștampile)' + (rv.ok ? (egalStare(s0, s1) ? '' : ': diferă ' + difStare(s0, s1)) : ': ' + rv.eroare))
  ok((await livreaza(b, MIG)).ok, 'reaplicarea după revenire')
  // cu urmă: refuz, nimic schimbat
  await pregatesteCazReal(b)
  const amp = (await rplan(b, 'MPA', PA, TA4)).rows?.[0]?.p?.amprenta
  ok(!(await relega(b, 'MPA', PA, TA4, 'pachete incarcate', amp)).code, 'o re-legare aplicată (urmă)')
  for (const [eticheta, pregatire, motiv] of [
    ['cu urmă în izo_dosar_relegari', '', /exista 1 re-legari inregistrate/],
    ['porțile roșii', `CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e4b}'::text[] $f$`, /portile Izometrie nu sunt verzi inainte/],
  ]) {
    const s = await stare(b)
    if (pregatire) await b.exec('BEGIN; ' + pregatire)
    const r = await revino(b)
    if (pregatire) await b.exec('ROLLBACK')
    ok(!r.ok && motiv.test(r.eroare) && egalStare(s, await stare(b)), `revenirea ${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICATĂ').slice(0, 110)})`)
  }
  await b.close()
  for (const [eticheta, pregatire] of [
    ['o funcție fn_izo_dosar_ în plus', `CREATE FUNCTION public.fn_izo_dosar_x() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$; ${RESTAMP}`],
    ['funcția comună cu alt corp', `CREATE OR REPLACE FUNCTION public.fn_izo_dosar_reconciliaza(p_proiect bigint, p_tronson bigint, p_tnr integer, p_cheie text, p_serie text, p_km numeric, p_lung numeric) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN '{}'::jsonb; END $f$; ${RESTAMP}`],
    ['o vedere peste urmă', 'CREATE VIEW public.zz_v AS SELECT id FROM public.izo_dosar_relegari'],
  ]) {
    const c = await bazaNoua()
    ok((await livreaza(c, MIG)).ok, `aplicare (${eticheta})`)
    await c.exec(pregatire)
    const s = await stare(c)
    const r = await revino(c)
    ok(!r.ok && /starea nu e cea pusa de migrare|un obiect strain depinde/.test(r.eroare) && egalStare(s, await stare(c)), `revenirea cu ${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICATĂ').slice(0, 110)})`)
    await c.close()
  }
}

console.log('5. MUTANȚI: comportamentali (verificările de la 3 îi prind), structurali (postcondițiile îi prind), pe revenire')
const MUT_COMP = [
  ['M1 funcția comună: toleranța km 1,00 → 1,01', 'paritate', [['  c_km_toleranta_m CONSTANT numeric := 1.00;\n  v_serie text := ', '  c_km_toleranta_m CONSTANT numeric := 1.01;\n  v_serie text := ']]],
  ['M2 funcția comună: fără prioritatea aceluiași tronson', 'paritate', [['\n     AND (k.tronson_id = p_tronson OR NOT EXISTS (SELECT 1 FROM public.executie_tevi t2', '\n     AND (true OR NOT EXISTS (SELECT 1 FROM public.executie_tevi t2']]],
  ['M3 planul nou: avertismentele fără rândul din fișier', 'paritate', [["a.x || jsonb_build_object('rand', (r->>'rand')::integer) ORDER BY a.i", 'a.x ORDER BY a.i']]],
  ['M4 funcția comună: bucata păstrată și când stocul e ambiguu', 'paritate', [['    IF v_bn <> 1 THEN v_bucata := NULL; END IF;\n    v_cod_pachet := v_tcod_pachet;', '    v_cod_pachet := v_tcod_pachet;']]],
  ['M5 previzualizarea re-legării ia și sudurile anulate', 'relega', [["            WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson AND s.stare <> 'anulata' AND public.fn_izo_sudura_sursa(s.sursa) = 'dosar'\n            ORDER BY x.id LOOP",
    "            WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson AND public.fn_izo_sudura_sursa(s.sursa) = 'dosar'\n            ORDER BY x.id LOOP"]]],
  ['M6 aplicarea fără compararea amprentei', 'relega', [["  IF v_plan->>'amprenta' IS DISTINCT FROM p_amprenta THEN\n    -- PT412", "  IF false THEN\n    -- PT412"]]],
  ['M7 aplicarea scrie urmă și fără schimbări', 'relega', [["  IF (v_plan->'numar'->>'schimbate')::integer = 0 THEN\n    RETURN", "  IF false THEN\n    RETURN"]]],
  ['M8 previzualizarea fără dreptul de scriere', 'drepturi', [["  IF public.fn_sud_drept(p_proiect, 'scriere') IS NOT TRUE THEN\n    RAISE EXCEPTION 'izo_dosar: doar managerul de proiect reface legaturile sudurilor din dosar' USING ERRCODE = '42501';\n  END IF;\n  v_tnr :=",
    "  IF false THEN\n    RAISE EXCEPTION 'izo_dosar: doar managerul de proiect reface legaturile sudurilor din dosar' USING ERRCODE = '42501';\n  END IF;\n  v_tnr :="]]],
  ['M9 previzualizarea pe dreptul de citire', 'drepturi', [["  IF public.fn_sud_drept(p_proiect, 'scriere') IS NOT TRUE THEN\n    RAISE EXCEPTION 'izo_dosar: doar managerul de proiect reface legaturile sudurilor din dosar' USING ERRCODE = '42501';\n  END IF;\n  v_tnr :=",
    "  IF public.fn_sud_drept(p_proiect, 'citire') IS NOT TRUE THEN\n    RAISE EXCEPTION 'izo_dosar: doar managerul de proiect reface legaturile sudurilor din dosar' USING ERRCODE = '42501';\n  END IF;\n  v_tnr :="]]],
  ['M10 aplicarea rescrie și poansonul din dosar', 'relega', [["           cod_pachet = r->'in'->>'cod_pachet', actualizat_la = now()", "           cod_pachet = r->'in'->>'cod_pachet', actualizat_la = now(), poanson = btrim(poanson) || ' '"]]],
  ['M12 aplicarea fără lock-ul exclusiv pe proiect (Jakarinos r1 P1)', 'relega', [['  PERFORM public.fn_izo_lock_proiect(p_proiect, true);\n', '']]],
  ['M13 aplicarea cu lock-ul pe proiect doar PARTAJAT', 'relega', [['  PERFORM public.fn_izo_lock_proiect(p_proiect, true);\n', '  PERFORM public.fn_izo_lock_proiect(p_proiect, false);\n']]],
  ['M11 amprenta re-legării fără starea tronsonului', 'relega',[["  RETURN v_rez || jsonb_build_object('amprenta', encode(sha256(convert_to('relega|' || v_rez::text || '|' || v_stare::text, 'UTF8')), 'hex'));",
    "  RETURN v_rez || jsonb_build_object('amprenta', encode(sha256(convert_to('relega|' || v_rez::text, 'UTF8')), 'hex'));"]]],
  // (r5) departajarea: fiecare criteriu, toleranța, conflictul, unicitatea, candidații, avertismentul, cele două apeluri
  ['D1 toleranța lungimii 0,01 → 0,011', 'paritate', [['c_lung_toleranta_m CONSTANT numeric := 0.01;', 'c_lung_toleranta_m CONSTANT numeric := 0.011;']]],
  ['D2 toleranța lungimii 0,01 → 0,009', 'paritate', [['c_lung_toleranta_m CONSTANT numeric := 0.01;', 'c_lung_toleranta_m CONSTANT numeric := 0.009;']]],
  ['D3 lungimea cu < în loc de ≤', 'paritate', [['abs(t.lungime_m - p_lung) <= c_lung_toleranta_m', 'abs(t.lungime_m - p_lung) < c_lung_toleranta_m']]],
  ['D4 fără criteriul codului de sudură', 'paritate', [["ELSE coalesce((public.fn_sud_cod_normalizeaza(t.sudura_cod, p_tnr)->>'cheie') = p_cheie, false) END AS cod", 'ELSE false END AS cod']]],
  ['D5 codul comparat brut (fără normalizator)', 'paritate', [["ELSE coalesce((public.fn_sud_cod_normalizeaza(t.sudura_cod, p_tnr)->>'cheie') = p_cheie, false) END AS cod", 'ELSE coalesce(t.sudura_cod = p_cheie, false) END AS cod']]],
  ['D6 fără criteriul lungimii', 'paritate', [['ELSE abs(t.lungime_m - p_lung) <= c_lung_toleranta_m END AS lung', 'ELSE false END AS lung']]],
  ['D7 fără verificarea conflictului (codul câștigă)', 'paritate', [["IF v_n_cod = 1 AND v_n_lung = 1 AND v_t_lung <> v_t_cod THEN v_crit := 'conflict';", "IF false THEN v_crit := 'conflict';"]]],
  ['D8 lungimea alege și când sunt mai multe poziții (min id)', 'paritate', [["ELSIF v_n_lung = 1 AND v_n_cod = 0 THEN v_ales := v_t_lung;", "ELSIF v_n_lung >= 1 AND v_n_cod = 0 THEN v_ales := v_t_lung;"]]],
  ['D9 codul pe mai multe poziții: lungimea alege fără să fie dintre ele', 'paritate', [["ELSIF v_n_lung = 1 AND v_n_cod_lung = 1 THEN v_ales", "ELSIF v_n_lung = 1 THEN v_ales"]]],
  ['D10 candidații departajării fără prioritatea tronsonului', 'paritate', [['\n               AND (k.tronson_id = p_tronson OR NOT EXISTS', '\n               AND (true OR NOT EXISTS']]],
  ['D11 departajat fără avertisment', 'paritate', [["      v_avert := v_avert || jsonb_build_object('cod', 'departajat_' || v_crit, 'detaliu',", "      PERFORM jsonb_build_object('cod', 'departajat_' || v_crit, 'detaliu',"]]],
  ['D12 planul de import fără lungime', 'paritate', [['v_rec := public.fn_izo_dosar_reconciliaza(p_proiect, p_tronson, v_tnr, v_cheie, v_serie, v_km, v_lung);', 'v_rec := public.fn_izo_dosar_reconciliaza(p_proiect, p_tronson, v_tnr, v_cheie, v_serie, v_km, NULL);']]],
  ['D13 re-legarea fără lungimea stocată', 'departajare', [['v_rec := public.fn_izo_dosar_reconciliaza(p_proiect, p_tronson, v_tnr, v_cheie, d.serie_teava, NULL, d.lungime_m);', 'v_rec := public.fn_izo_dosar_reconciliaza(p_proiect, p_tronson, v_tnr, v_cheie, d.serie_teava, NULL, NULL);']]],
  ['D14 conflictul fără avertismentul lui', 'paritate', [["    IF v_conflict IS NOT NULL THEN v_avert := v_avert || jsonb_build_object('cod', 'departajare_conflict', 'detaliu', v_conflict); END IF;\n", '']]],
]
const POST = s => s.slice(0, s.indexOf('DO $post$')) + s.slice(s.indexOf('END $post$;') + 'END $post$;'.length)
for (const [eticheta, tip, lista] of MUT_COMP) {
  // postcondiția scoasă (altfel amprentele corpurilor ar opri mutantul la aplicare): ștampilele porților le reface livrarea prin RESTAMP
  const m = POST(aplica(MIG, lista)) + '\n' + RESTAMP
  let ab
  if (tip === 'paritate') ab = (await verificaParitate(m)).ab
  else {
    const b = await bazaNoua()
    const a = await livreaza(b, m)
    ab = a.ok ? (tip === 'relega' ? await verificaRelega(b) : tip === 'departajare' ? await verificaDepartajare(b) : await verificaDrepturi(b)) : ['nu se aplică: ' + a.eroare.slice(0, 100)]
    await b.close()
  }
  ok(ab.length > 0 && !/nu se aplică/.test(ab[0]), `${eticheta}: prins de verificări (${tip}) — ${String(ab[0] || 'NEPRINS').slice(0, 140)}`)
}
for (const [eticheta, lista] of [
  ['S1 funcția comună cu EXECUTE pentru authenticated', [['GRANT EXECUTE ON FUNCTION public.fn_izo_dosar_relega_plan(bigint, bigint), public.fn_izo_dosar_relega(bigint, bigint, text, text) TO authenticated;',
    'GRANT EXECUTE ON FUNCTION public.fn_izo_dosar_relega_plan(bigint, bigint), public.fn_izo_dosar_relega(bigint, bigint, text, text), public.fn_izo_dosar_reconciliaza(bigint, bigint, integer, text, text, numeric, numeric) TO authenticated;']]],
  ['S2 politica urmei USING (true)', [['FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND public.fn_izo_citire(proiect_id));\nREVOKE ALL ON FUNCTION public.fn_izo_dosar_reconciliaza', 'FOR SELECT TO authenticated USING (true);\nREVOKE ALL ON FUNCTION public.fn_izo_dosar_reconciliaza']]],
  ['S3 INSERT pe urmă pentru authenticated', [['GRANT SELECT ON public.izo_dosar_relegari TO authenticated;', 'GRANT SELECT, INSERT ON public.izo_dosar_relegari TO authenticated;']]],
  ['S4 USAGE pe secvența urmei pentru scriitor', [['GRANT SELECT ON public.izo_dosar_relegari TO authenticated;', 'GRANT SELECT ON public.izo_dosar_relegari TO authenticated; GRANT USAGE ON SEQUENCE public.izo_dosar_relegari_id_seq TO izo_montaj_writer;']]],
  ['S5 trigger-ul de imuabilitate oprit', [['ALTER TABLE public.izo_dosar_relegari ENABLE ALWAYS TRIGGER a0_izo_dosar_imuabil;', 'ALTER TABLE public.izo_dosar_relegari DISABLE TRIGGER a0_izo_dosar_imuabil;']]],
  ['S6 aplicarea re-legării pentru service_role', [['GRANT EXECUTE ON FUNCTION public.fn_izo_dosar_relega_plan(bigint, bigint), public.fn_izo_dosar_relega(bigint, bigint, text, text) TO authenticated;',
    'GRANT EXECUTE ON FUNCTION public.fn_izo_dosar_relega_plan(bigint, bigint), public.fn_izo_dosar_relega(bigint, bigint, text, text) TO authenticated, service_role;']]],
  ['S7 funcția comună DEFINER', [['LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $f$\nDECLARE\n  -- toleranța km', 'LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$\nDECLARE\n  -- toleranța km']]],
]) {
  const b = await bazaNoua()
  const s = await stare(b)
  const r = await livreaza(b, aplica(MIG, lista))
  ok(!r.ok && /20270133a post|portile Izometrie nu sunt verzi dupa/.test(r.eroare) && egalStare(s, await stare(b)), `${eticheta}: postcondiția îl prinde, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 110)})`)
  await b.close()
}
{
  // revenirea fără verificarea urmei: o revenire cu re-legări înregistrate ar trece (verificarea de la 4 o prinde)
  const R1 = aplica(REV, [["  IF v_n > 0 THEN RAISE EXCEPTION '20270133a revenire: exista % re-legari", "  IF false THEN RAISE EXCEPTION '20270133a revenire: exista % re-legari"]])
  const b = await bazaNoua()
  await livreaza(b, MIG); await pregatesteCazReal(b)
  const amp = (await rplan(b, 'MPA', PA, TA4)).rows?.[0]?.p?.amprenta
  await relega(b, 'MPA', PA, TA4, 'pachete incarcate', amp)
  const r = await revino(b, R1)
  ok(r.ok, 'R1 revenirea fără verificarea urmei: ar șterge urma (verificarea „revenirea cu urmă = refuz” de la 4 o prinde)')
  await b.close()
  // revenirea cu planul NOU lăsat (fără CREATE OR REPLACE): postcondiția revenirii o prinde
  const plan17 = functie(MIG17, 'CREATE FUNCTION public.fn_izo_dosar_plan(').replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
  const R2 = aplica(REV, [[plan17, '']])
  const c = await bazaNoua()
  await livreaza(c, MIG)
  const s = await stare(c)
  const r2 = await revino(c, R2)
  ok(!r2.ok && /revenire post: starea 20270117a nu e refacuta/.test(r2.eroare) && egalStare(s, await stare(c)), 'R2 revenirea fără planul 20270117a: postcondiția ei o prinde, nimic schimbat: ' + (r2.eroare || 'APLICATĂ').slice(0, 100))
  await c.close()
}

console.log(`\n${esec === 0 ? 'TOTUL OK' : 'EȘECURI: ' + esec} (${nrOk} verificări trecute)`)
process.exit(esec === 0 ? 0 : 1)
