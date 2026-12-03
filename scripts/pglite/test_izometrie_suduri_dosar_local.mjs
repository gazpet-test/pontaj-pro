// Proba LOCALĂ a migrării 20270117a (CTC S1: sudurile din dosar în izo_suduri) pe PGlite — NU atinge nicio bază reală.
// Baza: schema falsă supabase/tests/20270117a_izometrie_suduri_dosar_schelet.sql (rolurile Supabase + E4b, auth.uid(), tabelele citite cu tipurile din
//   producție, blocurile VERBATIM: izo_suduri + garda E4b (20261109b), fn_izo_uid / fn_izo_citire (20261102a), lanțul de drept 20261209a, fn_sud_*
//   (20270114a), stub-urile porților, cascada POZ KM a producției: poz_km_m DERIVAT din km_start_m al pachetului + lungimi, nu scris de mână). Migrarea rulează ca runnerul: plafonul 15000 (sesiune, extins) + marcajele prologului + PAȘII REALI L15 v2
//   (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin din scripts/livrare_mesaj.sh); revenirea cu plafonul 2000, fără amprenta globală.
// 0. validatorul runnerului, fișiere LF fără BOM, paritatea textuală a blocurilor copiate și amprentele md5 din migrare, detectorul porților.
// 1. refuzurile migrării (marcaj, plafon, pasul L15, porți roșii, reaplicare, coloană cu alt tip, funcție de drept / gardă E4b schimbată, FORCE RLS, rol lipsă).
// 2. livrarea L15 v2: manifestul generat = lista revizuită supabase/tests/20270117a_izometrie_suduri_dosar.l15.obiecte.tsv (--scrie-obiecte o rescrie);
//    GLOBAL greșit / manifest incomplet = refuzul runnerului; livrarea aprobată + garda finală; dry-run-ul de pe clonă rulează aici și nu lasă nimic.
// 3. COMPORTAMENT (valorile așteptate scrise de mână din docs/ctc/S1_IMPORT_SUDURI_DOSAR.md, L25), ca authenticated cu JWT-ul fiecărui cont sintetic:
//    dreptul, validările planului, aplicarea (idempotență, aceeași sursă, reimport cu diff + istoric), citirile, fluxul de teren E4b neatins, gărzile.
// 4. revenirea: aplicare → revenire → reaplicare; revenirea cu date / obiect lipsă sau în plus / porți roșii = refuz, nimic schimbat.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: verificările de la 3 trebuie să-i prindă), structurali (postcondițiile îi prind), pe gărzi.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): npm install --no-save @electric-sql/pglite && node scripts/pglite/test_izometrie_suduri_dosar_local.mjs
//   (--scrie-obiecte rescrie lista revizuită L15 din manifestul generat; PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite> pentru o instalare în afara repo-ului)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 'dosar_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const sha = s => createHash('sha256').update(s).digest('hex')
const NUME = '20270117a_izometrie_suduri_dosar', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_SCHELET = `supabase/tests/${NUME}_schelet.sql`
const F_FIXTURI = 'scripts/pglite/fixturi/executie_constrangeri_productie.sql'
// normalizatorul v2 (fn_sud_cod_normalizeaza din 20270120a, #1239 head c03e0154, cu cheia 'remediere'), copiat VERBATIM în fixtură; md5-ul corpului =
// a doua amprentă acceptată de precondiția 20270117a (prima = v1, 20270114a = producție). Proba rulează migrarea în AMBELE stări ale normalizatorului.
const F_NORM_V2 = 'supabase/tests/20270117a_normalizator_v2_fixture.sql', MD5_V1 = '32a362818c35312d99338496073003bb', MD5_V2 = '0e6d9be4ce3ad2a7be23c0860e5d3e3d'
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? readFileSync(process.argv[i + 1], 'utf8').replace(/\r/g, '') : null }
const MIG = arg('--mig') ?? citeste(F_MIG), REV = arg('--rev') ?? citeste(F_REV), DRY = citeste(F_DRY), SCHELET = citeste(F_SCHELET), FIXTURI = citeste(F_FIXTURI)
const NORM_V2 = citeste(F_NORM_V2)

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

// ── conturile (sintetice) și datele ──
const U = { OWNER: '00000000-0000-4000-8000-0000000000d1', MPA: '00000000-0000-4000-8000-0000000000d2', MPB: '00000000-0000-4000-8000-0000000000d3',
  EXE: '00000000-0000-4000-8000-0000000000d4', NOMOD: '00000000-0000-4000-8000-0000000000d6', RSTR: '00000000-0000-4000-8000-0000000000d7' }
// proiectele: A (MP = MPA; T1 cu un pachet de 5 țevi (km_start_m 48) + un pachet FĂRĂ km_start_m cu o țeavă (poziție NULL) + o țeavă pe T2 (km_start_m 2010);
// o bucată în stoc), B (MP = MPB). EXE: editor executie cu atribuire izo pe A (citește). RSTR: MP-ul lui A? nu — un cont RESTRÂNS (20261209a) la B ca viewer, fără drept pe A.
// poz_km_m NU se scrie de mână (proba pe clona 176, 30.11.2026): îl derivă cascada producției din schelet (prima țeavă = km_start_m, apoi + lungimea proprie,
// ROUND la metru) → 48 / 61 / 73 / 85 / 98 pe KA1, 2010 pe KA2, NULL pe KA3; secțiunea 0 verifică pozițiile derivate.
const PA = 101, PB = 102, TA1 = 1201, TA2 = 1202, TB1 = 2201, KA1 = 5001, KA2 = 5002, KA3 = 5003
const SEED = `
INSERT INTO public.employees (id, name) VALUES (9001, 'MP UNU'), (9002, 'MP DOI');
INSERT INTO public.profiles (id, name, is_owner, employee_id) VALUES ('${U.OWNER}', 'OWNER', true, NULL), ('${U.MPA}', 'MPA', false, 9001), ('${U.MPB}', 'MPB', false, 9002),
  ('${U.EXE}', 'EXE', false, NULL), ('${U.NOMOD}', 'NOMOD', false, NULL), ('${U.RSTR}', 'RSTR', false, NULL);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.EXE}', 'executie', 'editor'), ('${U.RSTR}', 'executie', 'editor'), ('${U.NOMOD}', 'logistica', 'admin');
INSERT INTO public.executie_proiecte (id, cod_intern, nume, mp_employee_id) VALUES (${PA}, 'TEST-A', 'Proiect A', 9001), (${PB}, 'TEST-B', 'Proiect B', 9002);
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('${U.RSTR}', ${PB}, 'viewer');
INSERT INTO public.executie_tronsoane (id, proiect_id, cod, km_start_m, km_end_m) VALUES (${TA1}, ${PA}, 'T1', 0, 2000), (${TA2}, ${PA}, 'T2', 2000, 5000), (${TB1}, ${PB}, 'TR1', 0, 1000);
INSERT INTO public.executie_pachete_lansare (id, proiect_id, tronson_id, cod_document_full, km_start_m) VALUES (${KA1}, ${PA}, ${TA1}, 'PL-A1', 48), (${KA2}, ${PA}, ${TA2}, 'PL-A2', 2010), (${KA3}, ${PA}, ${TA1}, 'PL-A3', NULL);
INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES
  (${KA1}, 1, 'teava', '254CA00001', 'SA00001', 12.37, 'T1S108'), (${KA1}, 2, 'teava', '254CA00002', 'SA00001', 13.00, 'T1S107'),
  (${KA1}, 3, 'teava', '254CA00003', 'SA00002', 12.30, 'T1S999'), (${KA1}, 4, 'teava', '254CA00009', 'SA00002', 11.70, 'T1S105'),
  (${KA1}, 5, 'teava', '254CA00007', 'SA00002', 13.00, 'T1S102'), (${KA2}, 1, 'teava', '254CA00007', 'SA00002', 12.30, 'T2S1'),
  (${KA3}, 1, 'teava', '254CA00010', 'SA00002', 12.30, 'T1S100');
INSERT INTO public.magazie_bucati (proiect_id, serie, sarja, provenienta, stare, tip_cod) VALUES (${PA}, '254CA00004', 'SA00003', 'beneficiar', 'pe_tronson', 'teava');
INSERT INTO public.izo_atribuiri (proiect_id, profile_id, rol, acordat_de, motiv) VALUES (${PA}, '${U.EXE}', 'inginer_izometrie', 'proba', 'proba PGlite');
INSERT INTO public.izo_preverificari (id, uid, proiect_id, tronson_id, autor_profile_id, dispozitiv_id) OVERRIDING SYSTEM VALUE VALUES (7001, gen_random_uuid(), ${PA}, ${TA1}, '${U.MPA}', gen_random_uuid());
INSERT INTO public.izo_declaratii (id, uid, preverificare_id, proiect_id, tronson_id, tip, stare, declarat_de, declarat_de_angajat, dispozitiv_id, ultimul_op_id, identificare, data_montaj) OVERRIDING SYSTEM VALUE
  VALUES (8001, gen_random_uuid(), 7001, ${PA}, ${TA1}, 'montaj', 'ciorna', '${U.MPA}', 9001, gen_random_uuid(), gen_random_uuid(), 'nerezolvata', '2026-11-01');`
async function bazaNoua(schelet = SCHELET) {
  const db = await PGlite.create()
  await db.exec(schelet)
  await db.exec(SEED)
  return db
}
// pozițiile derivate ale țevilor din seed (cascada producției), pe pachet / poziție
const pozitiiSeed = async db => (await db.query(`SELECT string_agg(coalesce(t.poz_km_m::text, '-'), ',' ORDER BY t.pachet_id, t.poz_in_pachet) AS s FROM public.executie_tevi t`)).rows[0].s

// Livrarea migrării ca runnerul (tiparul 20270114a): plafonul de sesiune ÎNAINTE de BEGIN, marcajele prologului, pasul „înainte” REAL
// (aprobat sau „-”), opțional pasul „după” (manifest „-” = generatorul de manifest) și instrucțiunea finală.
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

// starea obiectelor (pentru „nimic schimbat”): relațiile public, coloanele izo_suduri, funcțiile (corp, ACL, DEFINER, owner), politicile, trigger-ele, rândurile
const stare = async db => {
  const s = (await db.query(`SELECT
    (SELECT string_agg(c.relname::text || ':' || c.relkind::text || ':' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname)
       FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace) AS rel,
    (SELECT string_agg(a.attname::text || ':' || a.atttypid::text || ':' || a.attnotnull::text || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY a.attnum)
       FROM pg_attribute a WHERE a.attrelid = 'public.izo_suduri'::regclass AND a.attnum > 0 AND NOT a.attisdropped) AS col,
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-') || ':' || p.prosecdef::text || ':' || pg_get_userbyid(p.proowner), ',' ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) AS fn,
    (SELECT string_agg(p.polrelid::regclass::text || '.' || p.polname::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
       ',' ORDER BY p.polrelid::regclass::text, p.polname) FROM pg_policy p) AS pol,
    (SELECT string_agg(g.tgrelid::regclass::text || '.' || g.tgname::text || ':' || g.tgenabled::text, ',' ORDER BY g.tgrelid::regclass::text, g.tgname::text) FROM pg_trigger g WHERE NOT g.tgisinternal) AS trg,
    (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname::text || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conrelid::regclass::text, k.conname::text) FROM pg_constraint k WHERE k.connamespace = 'public'::regnamespace AND k.conrelid <> 0) AS con,
    (SELECT string_agg(n.nspname::text || ':' || coalesce(n.nspacl::text, '-'), ',') FROM pg_namespace n WHERE n.nspname = 'public') AS sch,
    (SELECT count(*)::int FROM public.izo_suduri) AS suduri`)).rows[0]
  for (const t of ['izo_dosar_importuri', 'izo_dosar_suduri', 'izo_dosar_istoric']) {
    const e = (await db.query(`SELECT to_regclass('public.${t}') IS NOT NULL AS e`)).rows[0].e
    s[t] = e ? (await db.query(`SELECT count(*)::int AS n FROM public.${t}`)).rows[0].n : 'LIPSA'
  }
  return s
}
const dosarOk = async db => (await db.query(`SELECT (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'izo\\_dosar\\_%' AND relkind = 'r')::int AS t,
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_izo\\_dosar\\_%')::int AS f,
  (SELECT count(*) FROM pg_policy WHERE polname LIKE 'izo\\_dosar\\_%')::int AS p,
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'izo_suduri' AND column_name IN ('sursa', 'dosar_import_id'))::int AS c,
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('izo_suduri', 'izo_dosar_suduri') AND column_name = 'km_m')::int AS km`)).rows[0]

// ── rularea ca un cont / rol: JWT-ul ca PostgREST, AMBELE surse; implicit ROLLBACK, cu { commit: true } rămâne; secvențial (aceeași conexiune) ──
const jwt = (uid, rol) => uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true); SELECT set_config('request.jwt.claims', '{"sub": "${uid}", "role": "${rol}"}', true);`
  : `SELECT set_config('request.jwt.claim.sub', '', true); SELECT set_config('request.jwt.claims', '{"role": "${rol}"}', true);`
async function ca(db, cont, sql, params = [], { rol = 'authenticated', commit = false, pre = '' } = {}) {
  const uid = cont ? U[cont] : null
  // `pre` rulează ca postgres, ÎNAINTEA schimbării rolului (pregătiri administrative ale scenariului, anulate la ROLLBACK)
  await db.exec(`BEGIN; ${pre} SET LOCAL ROLE ${rol}; ${jwt(uid, rol)}`)
  try {
    // identitatea: rolurile API cu JWT-ul lor și fără BYPASSRLS; rolurile E4b (fără drept pe schema auth) doar current_user
    const api = rol === 'authenticated' || rol === 'anon'
    const id = (await db.query(api ? `SELECT current_user AS u, auth.uid()::text AS uid, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass`
      : `SELECT current_user AS u, NULL::text AS uid, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass`)).rows[0]
    if (id.u !== rol || (api && (uid ? id.uid !== uid : id.uid !== null)) || id.bypass) throw new Error('identitate greșită: ' + JSON.stringify(id))
    const r = await db.query(sql, params)
    await db.exec(commit ? 'COMMIT' : 'ROLLBACK'); return { rows: r.rows, afectate: r.affectedRows ?? null }
  } catch (e) { await db.exec('ROLLBACK'); return { code: e.code ?? 'JS', message: e.message } }
}
// ca postgres direct (sesiune administrativă, fără JWT): pentru gărzile care trebuie să refuze și superuserul; ROLLBACK la final
async function caPostgres(db, sql) {
  await db.exec('BEGIN')
  try { const r = await db.query(sql); await db.exec('ROLLBACK'); return { rows: r.rows, afectate: r.affectedRows ?? null } }
  catch (e) { await db.exec('ROLLBACK'); return { code: e.code ?? 'JS', message: e.message } }
}
// compararea obiectelor indiferent de ordinea cheilor (jsonb le sortează după lungime)
const egal = (a, b) => JSON.stringify(Object.keys(a || {}).sort().map(k => [k, a[k]])) === JSON.stringify(Object.keys(b || {}).sort().map(k => [k, b[k]]))
// ștampilele porților (stub-urile din schelet) refăcute după o schimbare de scenariu, ca porțile să fie verzi și să se vadă GARDA proprie a migrării
const RESTAMP = `DO $s$ BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $s$;`
const q = async (db, sql, params = []) => (await db.query(sql, params)).rows
// payload-ul (date sintetice, doar coduri)
const rand = (r, indicativ, serie, extra = {}) => ({ rand: r, indicativ, serie, sarja: 'SA00001', lungime_m: 12.37, poanson: 'PAA;WGP/AGSL;DIF', km_m: null, data_sudura: null, ...extra })
const payload = (shaSursa, tronsonText, randuri, extra = {}) => ({ format: 'centralizator_dwg', fisier: 'fixture_t1.xlsx', foaie: 'CENTRALIZATOR', fisier_sha256: sha(shaSursa), tronson_text: tronsonText, randuri, ...extra })
const P1 = payload('f1', 'T1', [
  rand(14, 'T1S108', '254CA00001', { km_m: 48.97 }), rand(15, 'T1S107', '254CA00002', { km_m: 61.36 }), rand(16, 'T1S106R', '254CA00003', { km_m: 73.66 }),
  rand(17, 'T1S105', '254CA00004', { km_m: 86.02 }), rand(18, 'T1S104', '254CA00005'), rand(19, 'T1S103', null), rand(20, 'T1S102', '254CA00007'), rand(21, 'T2S223', '254CA00006')])
// P2 (reimport): T1S108 cu altă șarjă (schimbare DOAR de proveniență), T1S107 cu alt poanson, T1S101 nouă; T1S102 / 103 / 104 lipsesc (dispărute)
const P2 = payload('f2', 'T1', [{ ...P1.randuri[0], sarja: 'SA00002' }, { ...P1.randuri[1], poanson: 'ALT;ECHIPA' }, P1.randuri[2], P1.randuri[3], rand(22, 'T1S101', '254CA00009')])
const plan = (db, c, p, t, pl, o) => ca(db, c, 'SELECT public.fn_izo_dosar_plan($1::bigint, $2::bigint, $3::jsonb) AS p', [p, t, JSON.stringify(pl)], o)
// amprenta planului, ca MPA (dacă planul e refuzat, o amprentă hex oarecare: aplicarea pică oricum înaintea comparării)
const AMP0 = '0'.repeat(64)
const amprenta = async (db, p, t, pl) => { const r = await plan(db, 'MPA', p, t, pl); return r.rows?.[0]?.p?.amprenta ?? AMP0 }
const aplicaRpc = async (db, c, p, t, cheie, pl, motiv, amp = null) =>
  ca(db, c, 'SELECT public.fn_izo_dosar_aplica($1::bigint, $2::bigint, $3, $4::jsonb, $5, $6) AS r', [p, t, cheie, JSON.stringify(pl), motiv, amp ?? await amprenta(db, p, t, pl)], { commit: true })
const codurile = (v, k) => (v?.[k] || []).map(x => x.cod + (x.rand ? '@' + x.rand : '')).sort().join(',')

// ── COMPORTAMENTUL (după migrare): lista abaterilor (goală = bine). Valorile așteptate vin din contract (docs/ctc/S1_IMPORT_SUDURI_DOSAR.md), scrise de mână (L25). ──
async function verifica(db) {
  const ab = []
  try { await verificaPasi(db, ab) } catch (e) { ab.push('excepție în verificări: ' + String(e.message).slice(0, 200)) }
  return ab
}
async function verificaPasi(db, ab) {
  const asteapta = (cond, msg, r) => { if (!cond) ab.push(msg + (r === undefined ? '' : ': ' + JSON.stringify(r).slice(0, 240))) }
  let r
  // (a) dreptul planului: MP-ul proiectului și owner-ul; editorul executie (cu atribuire izo), MP-ul altui proiect, fără modul, restrâns = 42501
  for (const c of ['EXE', 'MPB', 'NOMOD', 'RSTR']) { r = await plan(db, c, PA, TA1, P1); asteapta(r.code === '42501', `${c}: planul pe A = 42501`, r) }
  r = await plan(db, null, PA, TA1, P1, { rol: 'anon' }); asteapta(r.code === '42501', 'anon: fără EXECUTE pe plan', r)
  r = await plan(db, 'MPA', PA, TB1, P1); asteapta(r.code === '22023', 'tronsonul altui proiect = 22023', r)
  r = await plan(db, 'MPB', PB, TB1, payload('fb', 'TR1', [rand(1, 'T1S1', null)])); asteapta(!r.code && r.rows[0].p.aplicabil === true, 'MPB planifică pe B / TR1', r)
  // (b) planul MPA pe T1: numărători, legături, avertismente, cheile (scrise de mână din contract)
  r = await plan(db, 'MPA', PA, TA1, P1)
  const v = r.rows?.[0]?.p
  asteapta(v?.aplicabil === true && egal(v.numar, { total: 7, adaugate: 7, blocante: 0, disparute: 0, racorduri: 1, modificate: 0, nerezolvate: 2, neschimbate: 0 }), 'planul: 7 suduri adăugate, 1 racord, 2 nerezolvate', v?.numar)
  asteapta(v && v.randuri.map(x => `${x.cheie}:${x.legatura}:${x.refacuta}:${x.operatie}`).join(',') ===
    'T1S108:teava:false:adaugata,T1S107:teava:false:adaugata,T1S106:teava:true:adaugata,T1S105:bucata:false:adaugata,T1S104:nerezolvata:false:adaugata,T1S103:fara_serie:false:adaugata,T1S102:teava:false:adaugata',
    'legăturile: țeavă (pachet, inclusiv seria dublată pe alt tronson → același tronson), bucată din stoc, nerezolvată, fără serie; R = remediere scoasă din cheie', v?.randuri?.map(x => `${x.cheie}:${x.legatura}:${x.refacuta}`))
  asteapta(v && codurile(v, 'avertismente') === 'cod_diferit_pachet@16,racord_alt_tronson@21', 'avertismentele: codul pachetului diferă la T1S106 (T1S999), racordul T2S223 sărit', v?.avertismente)
  asteapta(v && v.randuri[0].teava_id != null && v.randuri[0].cod_pachet === 'T1S108' && v.randuri[3].bucata_id != null && v.randuri[3].teava_id == null, 'referințele la țeavă / bucată sunt completate', v?.randuri?.slice(0, 4))
  asteapta(v && v.randuri.map(x => `${x.km_m ?? '-'}/${x.poz_km_m ?? '-'}`).join(',') === '48.97/48,61.36/61,73.66/73,86.02/-,-/-,-/-,-/98', 'planul arată km-ul din schemă lângă poz_km_m al țevii legate (bucata / nerezolvata / fără serie: fără poz_km_m)', v?.randuri?.map(x => [x.km_m, x.poz_km_m]))
  // (b2) un singur km pe sudură: km-ul din schemă se compară cu poz_km_m al țevii legate, ±1 m (constanta c_km_toleranta_m), la limită: 1,00 m = ok, 1,01 m = km_diferit_pachet;
  // țeavă fără poz_km_m, bucată din stoc, serie nerezolvată = fără comparație; km lipsă = fără comparație
  const PK = payload('fk', 'T1', [rand(1, 'T1S108', '254CA00001', { km_m: 49.00 }), rand(2, 'T1S107', '254CA00002', { km_m: 59.99 }), rand(3, 'T1S106', '254CA00003', { km_m: 74.01 }),
    rand(4, 'T1S100', '254CA00010', { km_m: 500 }), rand(5, 'T1S105', '254CA00004', { km_m: 0.5 }), rand(6, 'T1S104', '254CA00005', { km_m: 7 }), rand(7, 'T1S102', '254CA00007')])
  r = await plan(db, 'MPA', PA, TA1, PK)
  const vk = r.rows?.[0]?.p
  asteapta(vk?.aplicabil === true && codurile(vk, 'avertismente') === 'cod_diferit_pachet@3,km_diferit_pachet@2,km_diferit_pachet@3',
    'toleranța km: 49.00/48 (1,00 m) ok; 59.99/61 și 74.01/73 (1,01 m) = km_diferit_pachet; țeava fără poz_km_m, bucata, nerezolvata, km lipsă = fără comparație', vk?.avertismente)
  asteapta(vk && vk.avertismente.filter(a => a.cod === 'km_diferit_pachet').map(a => a.detaliu).join('|') === 'T1S107: km schema 59.99 m / pachet 61 m (toleranta 1.00 m)|T1S106: km schema 74.01 m / pachet 73 m (toleranta 1.00 m)',
    'detaliul avertismentului km: cheia, km-ul din schemă, km-ul pachetului, toleranța', vk?.avertismente)
  asteapta(vk && vk.randuri.map(x => `${x.legatura}:${x.poz_km_m ?? '-'}`).join(',') === 'teava:48,teava:61,teava:73,teava:-,bucata:-,nerezolvata:-,teava:98', 'poz_km_m vine doar de la țeava legată', vk?.randuri?.map(x => [x.legatura, x.poz_km_m]))
  // amprenta stării previzualizate: hex 64, aceeași la două previzualizări identice, alta la alt conținut (și alta după orice scriere — mai jos)
  r = await plan(db, 'MPA', PA, TA1, P1)
  asteapta(/^[0-9a-f]{64}$/.test(v?.amprenta || '') && r.rows?.[0]?.p.amprenta === v.amprenta, 'amprenta planului: hex 64, stabilă pe aceeași stare + același conținut', v?.amprenta)
  r = await plan(db, 'MPA', PA, TA1, P2); asteapta(r.rows?.[0]?.p.amprenta && r.rows[0].p.amprenta !== v.amprenta, 'alt conținut = altă amprentă', r.rows?.[0]?.p.amprenta)
  // (c) validările (spec §5.1 / §5.7 + contract)
  r = await plan(db, 'MPA', PA, TA1, { ...P1, tronson_text: 'T2' }); asteapta(r.rows?.[0]?.p.aplicabil === false && codurile(r.rows[0].p, 'blocante') === 'tronson_fisier_diferit', 'foaia altui tronson (T2) = blocant', r)
  r = await plan(db, 'MPA', PA, TA1, { ...P1, tronson_text: 'Tronson 1' }); asteapta(r.rows?.[0]?.p.aplicabil === false && codurile(r.rows[0].p, 'blocante') === 'tronson_fisier_lipsa', 'tronsonul în altă formă decât T<n> / TR<n> = necitit (cititorul îl normalizează)', r)
  r = await plan(db, 'MPA', PA, TA1, { ...P1, tronson_text: null }); asteapta(r.rows?.[0]?.p.aplicabil === false && codurile(r.rows[0].p, 'blocante') === 'tronson_fisier_lipsa', 'tronsonul lipsă din fișier = blocant', r)
  r = await plan(db, 'MPA', PA, TA1, payload('fd', 'T1', [rand(1, 'T1S5', '254CA00001'), rand(2, 'T1S5R', '254CA00002')])); asteapta(r.rows?.[0]?.p.aplicabil === false && codurile(r.rows[0].p, 'blocante') === 'indicativ_dublat@2', 'T1S5 și T1S5R = aceeași identitate = blocant', r)
  r = await plan(db, 'MPA', PA, TA1, payload('fe', 'T1', [rand(1, 'T2S1', null), rand(2, 'T2S2', null), rand(3, 'T2S3', null)])); asteapta(r.rows?.[0]?.p.aplicabil === false && /foaie_alt_tronson/.test(codurile(r.rows[0].p, 'blocante')), '3 indicative ale altui tronson = blocant (foaia copiată)', r)
  r = await plan(db, 'MPA', PA, TA1, payload('ff', 'T1', [rand(1, 'T1S??', null)])); asteapta(r.rows?.[0]?.p.aplicabil === false && codurile(r.rows[0].p, 'blocante') === 'indicativ_necitit@1', 'indicativ necitit = blocant', r)
  // remedierea numerotată cu normalizatorul v1 (fără cheia 'remediere', producție azi): „R<cifră>” la finalul sufixului („R2”, „/R2”, „R1”, „AR3”) = blocant pe rând
  // 'remediere_numerotata' (nu identitate fantomă „T1S300R2”); „R” simplu = remediere 1; rândurile bune ale aceluiași fișier rămân în plan
  r = await plan(db, 'MPA', PA, TA1, PR)
  asteapta(r.rows?.[0]?.p.aplicabil === false && codurile(r.rows[0].p, 'blocante') === 'remediere_numerotata@1,remediere_numerotata@3,remediere_numerotata@4,remediere_numerotata@6'
    && r.rows[0].p.randuri.map(x => `${x.cheie}:${x.refacuta}:${x.remediere}`).join(',') === 'T1S301:false:0,T1S303:true:1'
    && r.rows[0].p.blocante.every(b => /remediere numerotata/.test(b.detaliu) && /20270120a/.test(b.detaliu)),
  'v1: T1S300R2, T1S301/R2, T1S302R1, T1S304AR3 = blocante remediere_numerotata (cu trimiterea la 20270120a); T1S301 (0) și T1S303R (1) rămân în plan', r.rows?.[0]?.p && { b: r.rows[0].p.blocante, r: r.rows[0].p.randuri.map(x => [x.cheie, x.remediere]) })
  for (const [de, pl, cod] of [
    ['indicativ număr', payload('fg', 'T1', [{ rand: 1, indicativ: 108 }]), '22023'], ['rând fără rand', payload('fg', 'T1', [{ indicativ: 'T1S1' }]), '22023'],
    ['rand 0 (în afara CHECK-ului 1..1000000)', payload('fg', 'T1', [rand(0, 'T1S1', null)]), '22023'], ['rand 1000001', payload('fg', 'T1', [rand(1000001, 'T1S1', null)]), '22023'],
    ['km cu 3 zecimale', payload('fg', 'T1', [rand(1, 'T1S1', null, { km_m: 48.975 })]), '22023'], ['km negativ', payload('fg', 'T1', [rand(1, 'T1S1', null, { km_m: -1 })]), '22023'],
    ['lungime text', payload('fg', 'T1', [rand(1, 'T1S1', null, { lungime_m: '12,37' })]), '22023'], ['data în viitor', payload('fg', 'T1', [rand(1, 'T1S1', null, { data_sudura: '2099-01-01' })]), '22023'],
    ['data în alt format', payload('fg', 'T1', [rand(1, 'T1S1', null, { data_sudura: '01.11.2026' })]), '22023'], ['sha invalid', payload('fg', 'T1', [rand(1, 'T1S1', null)], { fisier_sha256: 'abc' }), '22023'],
    ['format necunoscut', payload('fg', 'T1', [rand(1, 'T1S1', null)], { format: 'xlsx' }), '22023'], ['rânduri goale', payload('fg', 'T1', []), '22023'],
    ['peste 5000 de rânduri', payload('fg', 'T1', Array.from({ length: 5001 }, (_, i) => rand(i + 1, 'T1S' + (i + 1), null))), '22023'],
    ['poanson peste 200', payload('fg', 'T1', [rand(1, 'T1S1', null, { poanson: 'P'.repeat(201) })]), '22023'], ['payload listă', [1], '22023']]) {
    r = await plan(db, 'MPA', PA, TA1, pl); asteapta(r.code === cod, `plan: ${de} = ${cod} (refuz, nu coerciție)`, r)
  }
  // (d) aplicarea: refuzuri fără scriere, apoi importul inițial
  const apl = (c, cheie, pl, motiv = 'import initial din dosar', amp = null) => aplicaRpc(db, c, PA, TA1, cheie, pl, motiv, amp)
  r = await apl('MPA', 'imp-0', P1, ''); asteapta(r.code === '22023', 'motiv lipsă = 22023', r)
  r = await apl('MPA', 'x', P1); asteapta(r.code === '22023', 'import_id invalid = 22023', r)
  r = await apl('MPA', 'imp-0', P1, 'motiv', 'abc'); asteapta(r.code === '22023' && /amprenta/.test(r.message), 'amprenta lipsă / invalidă = 22023', r)
  r = await apl('MPA', 'imp-x', { ...P1, tronson_text: 'T2' }); asteapta(r.code === '22023' && /blocante/.test(r.message), 'aplicarea cu blocante = 22023, nimic scris', r)
  for (const c of ['EXE', 'MPB', 'NOMOD', 'RSTR']) { r = await apl(c, 'imp-' + c, P1); asteapta(r.code === '42501', `${c}: aplicarea pe A = 42501`, r) }
  r = await q(db, `SELECT (SELECT count(*)::int FROM public.izo_dosar_importuri) AS i, (SELECT count(*)::int FROM public.izo_suduri WHERE sursa IS NOT NULL) AS s`)
  asteapta(r[0].i === 0 && r[0].s === 0, 'după refuzuri: nimic scris', r)
  // confirmarea veche (Jakarinos r1 P1): A previzualizează P1 (amprenta a1); între timp se aplică alt import (imp-1 cu P1); A confirmă cu a1 = 40001, nimic scris
  const a1 = await amprenta(db, PA, TA1, P1)
  r = await apl('MPA', 'imp-1', P1, 'import initial din dosar', a1); asteapta(!r.code && r.rows[0].r.duplicat === false && r.rows[0].r.numar.adaugate === 7 && r.rows[0].r.numar.nerezolvate === 2, 'MPA aplică importul inițial: 7 adăugate', r)
  const imp1 = Number(r.rows?.[0]?.r?.import_id)
  r = await apl('MPA', 'imp-1', P1, 'import initial din dosar', a1); asteapta(!r.code && r.rows[0].r.duplicat === true && Number(r.rows[0].r.import_id) === imp1, 'aceeași cheie + aceleași argumente (retry) = duplicat (rezultatul anterior)', r)
  r = await apl('MPA', 'imp-1', { ...P1, foaie: 'ALTA' }, 'import initial din dosar', a1); asteapta(r.code === '23505' && /alt continut/.test(r.message), 'aceeași cheie + alt conținut = 23505', r)
  r = await apl('MPA', 'imp-1', P1, 'alt motiv', a1); asteapta(r.code === '23505' && /alt continut/.test(r.message), 'aceeași cheie + alt motiv = 23505 (nu duplicat tăcut)', r)
  r = await aplicaRpc(db, 'MPA', PA, TA2, 'imp-1', P1, 'import initial din dosar', a1); asteapta(r.code === '23505' && /alt continut/.test(r.message), 'aceeași cheie + alt tronson = 23505, nu rezultatul importului de pe T1', r)
  r = await apl('MPA', 'imp-1', P1, 'import initial din dosar'); asteapta(r.code === '23505' && /alt continut/.test(r.message), 'aceeași cheie + altă amprentă (previzualizare nouă) = 23505', r)
  r = await apl('MPA', 'imp-1b', P2, 'confirmare veche', a1); asteapta(r.code === '40001' && /s-a schimbat de la previzualizare/.test(r.message), 'confirmare veche (amprenta dinaintea importului) = 40001, previzualizare nouă', r)
  r = await apl('MPA', 'imp-2', P1, 'aceeasi sursa'); asteapta(r.code === '23505' && new RegExp(`sursa_deja_importata:${imp1}$`).test(r.message), 'aceeași sursă (sha256 + foaie) = 23505 cu id-ul importului', r)
  r = await q(db, `SELECT count(*)::int AS n FROM public.izo_dosar_importuri`); asteapta(r[0].n === 1, 'după refuzurile de după import: un singur import', r)
  r = await q(db, `SELECT amprenta_plan = $1 AS a FROM public.izo_dosar_importuri WHERE id = $2`, [a1, imp1]); asteapta(r[0]?.a === true, 'importul păstrează amprenta confirmată', r)
  r = await q(db, `SELECT nr, sufix, stare, sursa, tip_sudura, declaratie_id, data_sudura, poanson, dosar_import_id::int AS imp FROM public.izo_suduri WHERE tronson_id = ${TA1} ORDER BY nr`)
  asteapta(r.length === 7 && r.every(x => x.stare === 'aprobata' && x.sursa === 'dosar' && x.tip_sudura === 'linie' && x.declaratie_id === null && x.data_sudura === null && x.imp === imp1)
    && r.map(x => `${x.nr}${x.sufix}`).join(',') === '102,103,104,105,106,107,108',
  'sudurile dosar: aprobate, sursa dosar, fără declarație / dată (marcaj), legate de import', r.map(x => `${x.nr}:${x.stare}:${x.sursa}`))
  // un singur km pe sudură: nicio coloană km pe izo_suduri / izo_dosar_suduri (poziția = executie_tevi.poz_km_m a țevii legate); avertismentul km rămâne în rezultatul importului
  r = await q(db, `SELECT (SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('izo_suduri', 'izo_dosar_suduri') AND column_name = 'km_m') AS km,
                          (SELECT count(*)::int FROM public.izo_dosar_importuri i, jsonb_array_elements(i.rezultat->'avertismente') a WHERE i.id = $1 AND a->>'cod' = 'km_diferit_pachet') AS av`, [imp1])
  asteapta(r[0].km === 0 && r[0].av === 0, 'km-ul din schemă nu e stocat (nicio coloană km); P1 e în toleranță → fără avertisment km în rezultat', r)
  r = await q(db, `SELECT d.legatura, d.refacuta, d.rand, d.indicativ_brut, (d.teava_id IS NOT NULL) AS t, (d.bucata_id IS NOT NULL) AS b FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = ${TA1} ORDER BY s.nr`)
  asteapta(r.map(x => `${x.legatura}:${x.refacuta}:${x.t}:${x.b}`).join(',') === 'teava:false:true:false,fara_serie:false:false:false,nerezolvata:false:false:false,bucata:false:false:true,teava:true:true:false,teava:false:true:false,teava:false:true:false'
    && r[4].indicativ_brut === 'T1S106R' && r[4].rand === 16, 'proveniența: legăturile, refacerea, rândul și indicativul brut', r)
  r = await q(db, `SELECT d.remediere FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = ${TA1} ORDER BY s.nr`)
  asteapta(r.map(x => x.remediere).join(',') === '0,0,0,0,1,0,0', 'numărul remedierii persistat: „R” = 1 (T1S106R), restul 0', r)
  // CHECK-ul izo_dosar_suduri_remediere_ck și pentru scrierea administrativă directă (postgres): remediere fără refacuta / peste 9 / refacuta fără remediere = 23514
  for (const [de, s] of [['remediere 2 pe o sudură nerefăcută', `UPDATE public.izo_dosar_suduri SET remediere = 2 WHERE sudura_id = (SELECT id FROM public.izo_suduri WHERE tronson_id = ${TA1} AND nr = 108)`],
    // limita negativă (Jakarinos r7 P2): gruparea greșită „(a AND b AND refacuta) = (remediere > 0)” ar accepta -1 pe o sudură nerefăcută
    ['remediere -1 pe o sudură nerefăcută', `UPDATE public.izo_dosar_suduri SET remediere = -1 WHERE sudura_id = (SELECT id FROM public.izo_suduri WHERE tronson_id = ${TA1} AND nr = 108)`],
    ['remediere 10', `UPDATE public.izo_dosar_suduri SET refacuta = true, remediere = 10 WHERE sudura_id = (SELECT id FROM public.izo_suduri WHERE tronson_id = ${TA1} AND nr = 108)`],
    ['refacuta fără remediere', `UPDATE public.izo_dosar_suduri SET remediere = 0 WHERE sudura_id = (SELECT id FROM public.izo_suduri WHERE tronson_id = ${TA1} AND nr = 106)`]]) {
    r = await caPostgres(db, s); asteapta(r.code === '23514', `CHECK remediere: ${de} = 23514`, r)
  }
  r = await q(db, `SELECT operatie, count(*)::int AS n FROM public.izo_dosar_istoric WHERE import_id = $1 GROUP BY 1`, [imp1]); asteapta(r.length === 1 && r[0].operatie === 'adaugata' && r[0].n === 7, 'istoricul: 7 adăugate', r)
  r = await q(db, `SELECT h.inainte, h.dupa->'sudura'->>'nr' AS nr, h.dupa->'sudura'->>'sursa' AS sursa, h.dupa->'dosar'->>'serie_teava' AS serie, (h.dupa->'dosar'->>'sudura_id')::int = h.sudura_id AS leg
                     FROM public.izo_dosar_istoric h WHERE h.import_id = $1 AND h.sudura_id = (SELECT id FROM public.izo_suduri WHERE tronson_id = ${TA1} AND nr = 108)`, [imp1])
  asteapta(r[0] && r[0].inainte === null && r[0].nr === '108' && r[0].sursa === 'dosar' && r[0].serie === '254CA00001' && r[0].leg === true, 'istoricul adăugării: dupa = {sudura, dosar} citite din tabele', r)
  r = await q(db, `SELECT format, fisier, foaie, n_randuri, motiv, creat_de::text AS de, rezultat->'numar'->>'adaugate' AS a, stare FROM public.izo_dosar_importuri WHERE id = $1`, [imp1])
  asteapta(r[0]?.format === 'centralizator_dwg' && r[0].n_randuri === 8 && r[0].motiv === 'import initial din dosar' && r[0].de === U.MPA && r[0].a === '7' && r[0].stare === 'aplicat', 'importul: autorul = serverul, rezultatul păstrat', r)
  // (e) reimportul: diff + istoric + motiv
  r = await plan(db, 'MPA', PA, TA1, P2)
  const v2 = r.rows?.[0]?.p
  asteapta(v2 && egal(v2.numar, { total: 5, adaugate: 1, blocante: 0, disparute: 3, racorduri: 0, modificate: 2, nerezolvate: 0, neschimbate: 2 })
    && v2.randuri.map(x => `${x.cheie}:${x.operatie}:${(x.schimbari || []).join('/')}`).join(',') === 'T1S108:modificata:sarja,T1S107:modificata:poanson,T1S106:neschimbata:,T1S105:neschimbata:,T1S101:adaugata:'
    && v2.disparute.map(x => x.cheie).join(',') === 'T1S102,T1S103,T1S104', 'planul reimportului: 1 adăugată, 2 modificate (șarja = doar proveniență; poansonul), 2 neschimbate, 3 dispărute', v2 && { numar: v2.numar, disp: v2.disparute })
  r = await apl('MPA', 'imp-3', P2, 'schema revizuita rev.2'); asteapta(!r.code && egal(r.rows[0].r.numar, { total: 5, adaugate: 1, modificate: 2, neschimbate: 2, disparute: 3, nerezolvate: 0, racorduri: 0 }), 'aplicarea reimportului', r)
  const imp3 = Number(r.rows?.[0]?.r?.import_id)
  r = await q(db, `SELECT nr, stare, poanson, dosar_import_id::int AS imp FROM public.izo_suduri WHERE tronson_id = ${TA1} ORDER BY nr`)
  asteapta(r.map(x => `${x.nr}:${x.stare}:${x.poanson}:${x.imp === imp3 ? 'nou' : 'vechi'}`).join(',') ===
    `101:aprobata:PAA;WGP/AGSL;DIF:nou,102:anulata:PAA;WGP/AGSL;DIF:nou,103:anulata:PAA;WGP/AGSL;DIF:nou,104:anulata:PAA;WGP/AGSL;DIF:nou,105:aprobata:PAA;WGP/AGSL;DIF:vechi,106:aprobata:PAA;WGP/AGSL;DIF:vechi,107:aprobata:ALT;ECHIPA:nou,108:aprobata:PAA;WGP/AGSL;DIF:nou`,
  'după reimport: dispărutele anulate (nu șterse), modificatele cu importul nou (și cea cu schimbare doar de proveniență), neschimbatele neatinse (importul vechi)', r)
  r = await q(db, `SELECT operatie, count(*)::int AS n, min(motiv) AS m FROM public.izo_dosar_istoric WHERE import_id = $1 GROUP BY 1 ORDER BY 1`, [imp3])
  asteapta(JSON.stringify(r) === JSON.stringify([{ operatie: 'adaugata', n: 1, m: 'schema revizuita rev.2' }, { operatie: 'disparuta', n: 3, m: 'schema revizuita rev.2' }, { operatie: 'modificata', n: 2, m: 'schema revizuita rev.2' }]), 'istoricul reimportului cu motivul', r)
  // imaginile COMPLETE {sudura, dosar} înainte / după (Jakarinos r1 P2): poansonul pe sudură; șarja DOAR în proveniență, cu sudura neschimbată în afară de import / server_ver
  r = await q(db, `SELECT s.nr, h.inainte->'sudura'->>'poanson' AS pa, h.dupa->'sudura'->>'poanson' AS pb, h.inainte->'dosar'->>'sarja' AS sa, h.dupa->'dosar'->>'sarja' AS sb,
                          (h.inainte->'sudura'->>'dosar_import_id')::int AS ia, (h.dupa->'sudura'->>'dosar_import_id')::int AS ib, (h.dupa->'dosar'->>'import_id')::int AS idb,
                          (h.inainte->'sudura'->>'server_ver')::int < (h.dupa->'sudura'->>'server_ver')::int AS ver
                     FROM public.izo_dosar_istoric h JOIN public.izo_suduri s ON s.id = h.sudura_id WHERE h.import_id = $1 AND h.operatie = 'modificata' ORDER BY s.nr`, [imp3])
  asteapta(r.length === 2 && r[0].nr === 107 && r[0].pa === 'PAA;WGP/AGSL;DIF' && r[0].pb === 'ALT;ECHIPA' && r[0].sa === 'SA00001' && r[0].sb === 'SA00001'
    && r[1].nr === 108 && r[1].pa === r[1].pb && r[1].sa === 'SA00001' && r[1].sb === 'SA00002'
    && r.every(x => x.ia === imp1 && x.ib === imp3 && x.idb === imp3 && x.ver === true), 'istoricul modificărilor: perechea completă {sudura, dosar} (poanson pe sudură; șarja doar în proveniență)', r)
  r = await q(db, `SELECT h.inainte->'sudura'->>'stare' AS a, h.dupa->'sudura'->>'stare' AS b, h.inainte->'dosar'->>'legatura' AS la, h.dupa->'dosar'->>'legatura' AS lb, (h.dupa->'dosar'->>'import_id')::int AS i
                     FROM public.izo_dosar_istoric h WHERE h.import_id = $1 AND h.operatie = 'disparuta'`, [imp3])
  asteapta(r.length === 3 && r.every(x => x.a === 'aprobata' && x.b === 'anulata' && x.la === x.lb && x.i === imp3), 'istoricul dispărutelor: {sudura, dosar} înainte (aprobată) / după (anulată, proveniența legată de importul nou)', r)
  r = await caPostgres(db, `INSERT INTO public.izo_dosar_istoric (import_id, sudura_id, operatie, inainte, dupa, motiv) VALUES (${imp3}, (SELECT min(id) FROM public.izo_suduri), 'modificata', '{"poanson": "x"}', '{"sudura": {}, "dosar": {}}', 'forma')`)
  asteapta(r.code === '23514', 'CHECK: istoric cu imaginea „înainte” incompletă = 23514', r)
  // altă foaie a aceluiași fișier (același sha256) = altă sursă: se aplică (aici fără schimbări)
  r = await apl('MPA', 'imp-3b', { ...P2, foaie: 'L2' }, 'a doua foaie a registrului'); asteapta(!r.code && r.rows[0].r.numar.neschimbate === 5, 'același fișier, altă foaie = sursă nouă (aplicabilă)', r)
  // o sudură dispărută reapare într-un import ulterior = rând nou (cea anulată rămâne istoric)
  const P3 = payload('f3', 'T1', [...P2.randuri, rand(23, 'T1S102', '254CA00007')])
  r = await apl('MPA', 'imp-4', P3, 'reaparuta'); asteapta(!r.code && r.rows[0].r.numar.adaugate === 1 && r.rows[0].r.numar.disparute === 0, 'reapariția unei suduri anulate = adăugată din nou', r)
  r = await q(db, `SELECT count(*)::int AS n, count(*) FILTER (WHERE stare = 'anulata')::int AS a FROM public.izo_suduri WHERE tronson_id = ${TA1} AND nr = 102`); asteapta(r[0].n === 2 && r[0].a === 1, 'T1S102: rândul anulat + rândul nou', r)
  // reconcilierea persistată = cea afișată (Jakarinos r2 P2): codul sudurii din pachet se corectează în editorul pachetului → la următorul import
  // T1S108 e „modificată” doar prin cod_pachet, cu perechea în istoric; aceeași sursă nu se reaplică, deci o sursă nouă cu același conținut
  await q(db, `UPDATE public.executie_tevi SET sudura_cod = 'T1S208' WHERE serie_unica = '254CA00001'`)
  const P3b = { ...P3, fisier_sha256: sha('f3b') }
  r = await plan(db, 'MPA', PA, TA1, P3b)
  const v3 = r.rows?.[0]?.p
  asteapta(v3 && v3.numar.modificate === 1 && v3.numar.neschimbate === 5 && v3.randuri.find(x => x.cheie === 'T1S108')?.schimbari?.join() === 'cod_pachet'
    && v3.randuri.find(x => x.cheie === 'T1S108')?.cod_pachet === 'T1S208' && codurile(v3, 'avertismente') === 'cod_diferit_pachet@14,cod_diferit_pachet@16,cod_diferit_pachet@22',
  'codul din pachet corectat între importuri = T1S108 „modificată” doar prin cod_pachet (+ avertismentul validării 7)', v3 && { numar: v3.numar, r108: v3.randuri.find(x => x.cheie === 'T1S108') })
  r = await apl('MPA', 'imp-4b', P3b, 'cod pachet corectat'); asteapta(!r.code && r.rows[0].r.numar.modificate === 1, 'aplicarea schimbării doar de cod_pachet', r)
  const imp4b = Number(r.rows?.[0]?.r?.import_id)
  r = await q(db, `SELECT d.cod_pachet AS c, h.inainte->'dosar'->>'cod_pachet' AS a, h.dupa->'dosar'->>'cod_pachet' AS b, h.inainte->'sudura'->>'poanson' = h.dupa->'sudura'->>'poanson' AS p
                     FROM public.izo_dosar_istoric h JOIN public.izo_dosar_suduri d ON d.sudura_id = h.sudura_id WHERE h.import_id = $1 AND h.operatie = 'modificata'`, [imp4b])
  asteapta(r.length === 1 && r[0].c === 'T1S208' && r[0].a === 'T1S108' && r[0].b === 'T1S208' && r[0].p === true, 'proveniența persistată are codul nou; istoricul are perechea cod_pachet vechi / nou', r)
  // (f) citirile: owner și atribuirea izo (EXE) văd; MP fără atribuire, MP-ul lui B, fără modul, restrâns = nimic (ca izo_suduri, fn_izo_citire)
  const VEDE = { OWNER: [9, 5, 9, 15], EXE: [9, 5, 9, 15], MPA: [0, 0, 0, 0], MPB: [0, 0, 0, 0], NOMOD: [0, 0, 0, 0], RSTR: [0, 0, 0, 0] }
  for (const [c, a] of Object.entries(VEDE)) {
    r = await ca(db, c, `SELECT (SELECT count(*)::int FROM public.izo_suduri) AS s, (SELECT count(*)::int FROM public.izo_dosar_importuri) AS i, (SELECT count(*)::int FROM public.izo_dosar_suduri) AS d, (SELECT count(*)::int FROM public.izo_dosar_istoric) AS h`)
    asteapta(r.rows && [r.rows[0].s, r.rows[0].i, r.rows[0].d, r.rows[0].h].join() === a.join(), `${c} vede [suduri, importuri, proveniențe, istoric] = [${a}]`, r)
  }
  r = await ca(db, null, `SELECT count(*) FROM public.izo_dosar_importuri`, [], { rol: 'anon' }); asteapta(r.code === '42501', 'anon: fără SELECT', r)
  // (g) scrierile directe = refuz (owner inclusiv); ștergerea / trunchierea = refuz chiar ca postgres (istoric imuabil)
  for (const c of ['OWNER', 'MPA']) {
    r = await ca(db, c, `INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, sursa, dosar_import_id) VALUES (${PA}, ${TA1}, 700, '', 'linie', 'aprobata', 'dosar', ${imp1})`); asteapta(r.code === '42501', `${c}: INSERT direct izo_suduri = 42501`, r)
    r = await ca(db, c, `UPDATE public.izo_suduri SET poanson = 'x' WHERE sursa = 'dosar'`); asteapta(r.code === '42501', `${c}: UPDATE direct izo_suduri = 42501`, r)
    r = await ca(db, c, `INSERT INTO public.izo_dosar_importuri (proiect_id, tronson_id, import_id, format, fisier, foaie, fisier_sha256, payload_sha256, motiv, n_randuri, creat_de) VALUES (${PA}, ${TA1}, 'x-1', 'centralizator_dwg', 'f', 's', '${'a'.repeat(64)}', '${'b'.repeat(64)}', 'motiv', 1, auth.uid())`); asteapta(r.code === '42501', `${c}: INSERT direct importuri = 42501`, r)
    r = await ca(db, c, `UPDATE public.izo_dosar_istoric SET motiv = 'x'`); asteapta(r.code === '42501', `${c}: UPDATE istoric = 42501`, r)
    r = await ca(db, c, `DELETE FROM public.izo_dosar_suduri`); asteapta(r.code === '42501', `${c}: DELETE proveniențe = 42501`, r)
    r = await ca(db, c, `SELECT nextval('public.izo_dosar_importuri_id_seq')`); asteapta(r.code === '42501', `${c}: nextval pe secvența importurilor = 42501`, r)
  }
  // secvențele identity ale tabelelor noi: ale lui postgres, fără niciun drept în afara proprietarului — nici scriitorul (poarta E4 ține lista exactă a secvențelor
  // cu USAGE pentru izo_montaj_writer); importurile de mai sus au alocat id-urile fără USAGE (identity = nextval intern), dar nextval direct ca scriitor = 42501
  r = await q(db, `SELECT c.relname, has_sequence_privilege('izo_montaj_writer', c.oid, 'USAGE') AS w, pg_get_userbyid(c.relowner) AS o,
                          (SELECT count(*)::int FROM aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) e WHERE e.grantee <> c.relowner) AS straini,
                          (SELECT last_value FROM pg_sequences s WHERE s.schemaname = 'public' AND s.sequencename = c.relname)::int AS ultima
                     FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S' AND c.relname LIKE 'izo\\_dosar\\_%' ORDER BY 1`)
  asteapta(r.length === 3 && r.every(x => x.w === false && x.o === 'postgres' && x.straini === 0 && x.ultima >= 1), 'secvențele izo_dosar_: ale lui postgres, fără drepturi (nici USAGE pentru scriitor), avansate de importuri (identity intern)', r)
  r = await ca(db, null, `SELECT nextval('public.izo_dosar_importuri_id_seq')`, [], { rol: 'izo_montaj_writer' }); asteapta(r.code === '42501', 'scriitorul: nextval direct pe secvența importurilor = 42501 (fără USAGE)', r)
  // (regula E4 singură, nu toată poarta: verificările rulează și pe mutanții FARA_POST, care nu mai reștampilează stub-urile)
  r = await q(db, `SELECT public.fn_izo_porti_e4_lipsa() AS p`); asteapta(JSON.stringify(r[0]?.p) === '[]', 'regula E4 „ACL schema/secvente” rămâne verde după importuri', r)
  for (const [t, s] of [['izo_dosar_istoric', 'UPDATE public.izo_dosar_istoric SET motiv = \'x\''], ['izo_dosar_istoric', 'DELETE FROM public.izo_dosar_istoric'], ['izo_dosar_importuri', 'DELETE FROM public.izo_dosar_importuri'],
    ['izo_dosar_suduri', 'TRUNCATE public.izo_dosar_suduri'], ['izo_suduri', 'DELETE FROM public.izo_suduri']]) {
    r = await caPostgres(db, s); asteapta(r.code === '42501', `postgres: ${s.split(' ')[0]} pe ${t} = 42501 (imuabil)`, r)
  }
  // (h) fluxul de teren E4b neschimbat: fn_izo_sudura_ins ca izo_teren_editor (declarația 8001), apoi anularea; RPC-urile de teren nu ating sudurile dosar
  r = await ca(db, null, `SELECT public.fn_izo_sudura_ins(8001, 500, '', 'linie', 'Gazpet', 'XX', DATE '2026-11-02') AS id`, [], { rol: 'izo_teren_editor', commit: true })
  asteapta(!r.code && Number.isInteger(Number(r.rows?.[0]?.id)), 'teren: fn_izo_sudura_ins (imaginea exactă din garda E4b) merge după migrare', r)
  const s500 = Number(r.rows?.[0]?.id)
  r = await q(db, `SELECT sursa, dosar_import_id, stare, declaratie_id::int AS d FROM public.izo_suduri WHERE id = $1`, [s500])
  asteapta(r[0] && r[0].sursa === null && r[0].dosar_import_id === null && r[0].stare === 'declarata' && r[0].d === 8001, 'sudura de teren: fără coloane dosar, cu declarația ei', r)
  r = await ca(db, null, `SELECT public.fn_izo_sudura_stare((SELECT id FROM public.izo_suduri WHERE nr = 108 AND tronson_id = ${TA1}), 'anulata', NULL)`, [], { rol: 'izo_teren_editor', commit: true })
  asteapta(r.code === '42501' && /sudura_finala/.test(r.message), 'teren: RPC-ul de stare nu atinge o sudură dosar (aprobată) = 42501', r)
  // conflictul cu terenul: identitatea 500 e a unei suduri de teren active → importul o refuză
  r = await plan(db, 'MPA', PA, TA1, payload('fh', 'T1', [rand(1, 'T1S500', null)])); asteapta(r.rows?.[0]?.p.aplicabil === false && codurile(r.rows[0].p, 'blocante') === 'exista_din_teren@1', 'identitatea unei suduri de teren active = blocant', r)
  // o scriere de TEREN pe tronson schimbă amprenta: confirmarea dinaintea ei = 40001
  const aT = await amprenta(db, PA, TA1, P3)
  r = await ca(db, null, `SELECT public.fn_izo_sudura_stare(${s500}, 'anulata', NULL)`, [], { rol: 'izo_teren_editor', commit: true }); asteapta(!r.code, 'teren: anularea sudurii de teren merge', r)
  r = await apl('MPA', 'imp-5', P3, 'dupa teren', aT); asteapta(r.code === '40001', 'confirmare dinaintea unei scrieri de teren pe tronson = 40001 (amprenta cuprinde și sudurile de teren)', r)
  r = await plan(db, 'MPA', PA, TA1, payload('fh', 'T1', [rand(1, 'T1S500', null)])); asteapta(r.rows?.[0]?.p.aplicabil === true, 'după anularea sudurii de teren identitatea e liberă', r)
  // (i) garda a1 izolat (a0 oprită DOAR în această tranzacție anulată): sudura de teren nu se inserează ca scriitor; o sudură dosar nu se modifică ca teren editor
  const PRE_A0 = 'ALTER TABLE public.izo_suduri DISABLE TRIGGER a0_izo_suduri_proiectie;'
  r = await ca(db, null, `INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, declaratie_id, data_sudura, server_ver) VALUES (${PA}, ${TA1}, 600, '', 'linie', 'declarata', 8001, DATE '2026-11-02', 1)`, [], { rol: 'izo_montaj_writer', pre: PRE_A0 })
  asteapta(r.code === '42501' && /fluxul de teren/.test(r.message), 'a1: o sudură de teren inserată de scriitorul de montaj = 42501', r)
  r = await ca(db, null, `UPDATE public.izo_suduri SET poanson = 'x' WHERE nr = 108 AND tronson_id = ${TA1}`, [], { rol: 'izo_teren_editor', pre: PRE_A0 })
  asteapta(r.code === '42501' && /importul din dosar/.test(r.message), 'a1: o sudură dosar modificată de editorul de teren = 42501', r)
  r = await ca(db, null, `INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, sursa, dosar_import_id, server_ver) VALUES (${PA}, ${TA1}, 601, '', 'linie', 'aprobata', 'dosar', ${imp1}, 1)`, [], { rol: 'izo_montaj_writer', pre: PRE_A0 })
  asteapta(!r.code, 'a1 (a0 oprită): scriitorul de montaj poate insera un rând dosar — garda E4b e cea care cere imaginea exactă', r)
  // (j) CHECK-ul condiționat (ca postgres direct — gărzile lasă fixturile administrative): dosar fără import / teren fără declarație / dosar cu declarație = 23514
  for (const [de, s] of [['dosar fără import_id', `INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, sursa, server_ver) VALUES (${PA}, ${TA1}, 610, '', 'linie', 'aprobata', 'dosar', 1)`],
    ['teren fără declarație', `INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, data_sudura, server_ver) VALUES (${PA}, ${TA1}, 611, '', 'linie', 'declarata', DATE '2026-11-02', 1)`],
    ['dosar cu declarație', `INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, sursa, dosar_import_id, declaratie_id, server_ver) VALUES (${PA}, ${TA1}, 613, '', 'linie', 'aprobata', 'dosar', ${imp1}, 8001, 1)`],
    ['sursa necunoscută', `INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, sursa, dosar_import_id, server_ver) VALUES (${PA}, ${TA1}, 614, '', 'linie', 'aprobata', 'teren', ${imp1}, 1)`]]) {
    r = await caPostgres(db, s); asteapta(r.code === '23514', `CHECK: ${de} = 23514`, r)
  }
  // (k) km în afara toleranței = avertisment, nu blocant: importul se aplică, iar avertismentele km rămân în rezultatul importului (singura urmă a km-ului din schemă);
  // la o previzualizare ulterioară cu alt km nimic nu e „modificată” prin km (nu e stocat), dar avertismentul reapare
  const ak = await amprenta(db, PA, TA1, PK)
  r = await apl('MPA', 'imp-k', PK, 'km in afara tolerantei', ak); asteapta(!r.code && r.rows[0].r.avertismente.filter(a => a.cod === 'km_diferit_pachet').length === 2, 'aplicarea payload-ului cu km în afara toleranței: trece, cu avertismentele în răspuns', r)
  const impK = Number(r.rows?.[0]?.r?.import_id), rK = r.rows?.[0]?.r || { avertismente: [] }
  r = await q(db, `SELECT count(*)::int AS n FROM public.izo_dosar_importuri i, jsonb_array_elements(i.rezultat->'avertismente') a WHERE i.import_id = 'imp-k' AND a->>'cod' = 'km_diferit_pachet'`)
  asteapta(r[0].n === 2, 'rezultatul importului păstrează cele 2 avertismente km_diferit_pachet', r)
  r = await plan(db, 'MPA', PA, TA1, { ...PK, fisier_sha256: sha('fk3'), randuri: PK.randuri.map(x => ({ ...x, km_m: x.km_m == null ? null : x.km_m + 1 })) })
  asteapta(r.rows?.[0]?.p.numar.modificate === 0 && r.rows[0].p.numar.neschimbate === 7 && codurile(r.rows[0].p, 'avertismente') === 'cod_diferit_pachet@1,cod_diferit_pachet@3,km_diferit_pachet@1,km_diferit_pachet@3',
    'alt km la previzualizarea următoare: nimic „modificată” (km-ul nu e stocat), avertismentele recalculate (50.00/48 și 75.01/73 afară, 60.99/61 înăuntru; codul pachetului T1S208 rămâne raportat)', r.rows?.[0]?.p && { numar: r.rows[0].p.numar, av: r.rows[0].p.avertismente })
  // (k2) scenariile cerute de Jakarinos r4: poz_km_m e în fotografia confirmată (amprenta cuprinde poz_km_m și avertismentele), deci o corectare a poziției în pachet
  // între previzualizare și aplicare = 40001 fără scriere — și când rămâne în toleranță, și la tranziția valoare ↔ NULL; retry-ul identic al unui import aplicat
  // întoarce rezultatul anterior și după corectarea poziției; două țevi eligibile cu aceeași serie și poziții nenule = ambigua fără poz_km_m și fără avertisment km;
  // rândul următor fără serie are poz_km_m resetat; limita negativă exactă (−1,00 m) = ok.
  // Pozițiile se schimbă cum se schimbă pe PRODUCȚIE (cascada din schelet): km_start_m pe pachet (mută tot pachetul), lungimea unei țevi (mută pozițiile de după ea)
  const PK2 = { ...PK, fisier_sha256: sha('fk4') }
  const aPoz = await amprenta(db, PA, TA1, PK2)
  r = await q(db, `SELECT count(*)::int AS n FROM public.izo_dosar_importuri`); const nImp = r[0].n
  await q(db, `UPDATE public.executie_pachete_lansare SET km_start_m = 49 WHERE id = ${KA1}`)
  r = await q(db, `SELECT poz_km_m FROM public.executie_tevi WHERE serie_unica = '254CA00001' AND pachet_id = ${KA1}`); asteapta(r[0]?.poz_km_m === 49, 'km_start_m 48 → 49 pe pachet: cascada mută țeava 1 la 49', r)
  r = await apl('MPA', 'imp-poz1', PK2, 'poz corectata in toleranta', aPoz); asteapta(r.code === '40001', 'km_start_m al pachetului corectat 48 → 49 (țeava 1: 49, în toleranță față de 49,00) între previzualizare și aplicare = 40001 (fotografia confirmată cuprinde poziția țevii)', r)
  await q(db, `UPDATE public.executie_pachete_lansare SET km_start_m = NULL WHERE id = ${KA1}`)
  r = await q(db, `SELECT count(*)::int AS n FROM public.executie_tevi WHERE pachet_id = ${KA1} AND poz_km_m IS NOT NULL`); asteapta(r[0].n === 0, 'pachet fără km_start_m: cascada face toate pozițiile NULL', r)
  r = await apl('MPA', 'imp-poz2', PK2, 'poz devenita NULL', aPoz); asteapta(r.code === '40001', 'pozițiile 48… → NULL (km_start_m șters pe pachet; amprenta capturată la 48) între previzualizare și aplicare = 40001', r)
  const aNull = await amprenta(db, PA, TA1, PK2)
  await q(db, `UPDATE public.executie_pachete_lansare SET km_start_m = 48 WHERE id = ${KA1}`)
  r = await apl('MPA', 'imp-poz3', PK2, 'poz NULL -> 48', aNull); asteapta(r.code === '40001', 'pozițiile NULL → 48… (km_start_m pus la loc) între previzualizare și aplicare = 40001', r)
  r = await q(db, `SELECT count(*)::int AS n FROM public.izo_dosar_importuri`); asteapta(r[0].n === nImp, 'cele trei refuzuri 40001 n-au scris nimic', r)
  // retry-ul identic după o corectare EFECTIVĂ a poziției (lungimea țevii 2: 13,00 → 12,00 m, deci 61 → 60: 59,99 nu mai e în afara toleranței în planul curent, iar
  // avertismentul @2 dispare din planul recalculat; țeava 3 ajunge la 72, 74,01 rămâne afară): răspunsul trebuie să fie EXACT rezultatul salvat (avertismentele istorice,
  // nu cele recalculate), același id, niciun import nou (Jakarinos r5)
  await q(db, `UPDATE public.executie_tevi SET lungime_m = 12.00 WHERE serie_unica = '254CA00002' AND pachet_id = ${KA1}`)
  r = await q(db, `SELECT string_agg(poz_km_m::text, ',' ORDER BY poz_in_pachet) AS s FROM public.executie_tevi WHERE pachet_id = ${KA1}`); asteapta(r[0].s === '48,60,72,84,97', 'lungimea țevii 2 13,00 → 12,00: cascada mută pozițiile de după ea cu −1 m', r)
  r = await plan(db, 'MPA', PA, TA1, PK); asteapta(codurile(r.rows?.[0]?.p, 'avertismente') === 'cod_diferit_pachet@1,cod_diferit_pachet@3,km_diferit_pachet@3', 'după corectarea 61 → 60 planul curent nu mai are avertismentul km pe rândul 2', r.rows?.[0]?.p?.avertismente)
  r = await apl('MPA', 'imp-k', PK, 'km in afara tolerantei', ak)
  asteapta(!r.code && r.rows[0].r.duplicat === true && Number(r.rows[0].r.import_id) === impK && JSON.stringify(r.rows[0].r.avertismente) === JSON.stringify(rK.avertismente)
    && r.rows[0].r.avertismente.filter(a => a.cod === 'km_diferit_pachet').map(a => a.rand).join() === '2,3',
  'retry-ul identic al importului imp-k după o corectare efectivă a poziției = duplicat cu rezultatul SALVAT (avertismentele istorice @2 și @3, nu cele recalculate), același id', r)
  r = await q(db, `SELECT count(*)::int AS n FROM public.izo_dosar_importuri`); asteapta(r[0].n === nImp, 'retry-ul n-a creat import nou', r)
  await q(db, `UPDATE public.executie_tevi SET lungime_m = 13.00 WHERE serie_unica = '254CA00002' AND pachet_id = ${KA1}`)
  r = await q(db, `SELECT string_agg(poz_km_m::text, ',' ORDER BY poz_in_pachet) AS s FROM public.executie_tevi WHERE pachet_id = ${KA1}`); asteapta(r[0].s === '48,61,73,85,98', 'lungimea pusă la loc: pozițiile inițiale', r)
  // ambiguitatea cu poziții nenule (derivate de cascadă: 110, 123), resetarea poz_km_m între rânduri (rândul fără serie vine DUPĂ o țeavă unică cu poziție nenulă), limita negativă exactă
  await q(db, `INSERT INTO public.executie_tevi (pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES (${KA1}, 7, 'teava', '254CA00011', 'SA00002', 12.30, 'T1S300'), (${KA1}, 8, 'teava', '254CA00011', 'SA00002', 12.30, 'T1S300')`)
  r = await q(db, `SELECT string_agg(poz_km_m::text, ',' ORDER BY poz_in_pachet) AS s FROM public.executie_tevi WHERE pachet_id = ${KA1} AND poz_in_pachet >= 7`); asteapta(r[0].s === '110,123', 'cele două țevi noi au poziții nenule derivate (98 + 12,30 → 110; + 12,30 → 123)', r)
  r = await plan(db, 'MPA', PA, TA1, payload('fk5', 'T1', [rand(1, 'T1S300', '254CA00011', { km_m: 300 }), rand(2, 'T1S107', '254CA00002', { km_m: 60.00 }), rand(3, 'T1S301', null, { km_m: 5 })]))
  asteapta(r.rows?.[0]?.p.randuri.map(x => `${x.legatura}:${x.poz_km_m ?? '-'}`).join(',') === 'ambigua:-,teava:61,fara_serie:-' && codurile(r.rows[0].p, 'avertismente') === 'serie_ambigua_pachete@1',
    'două țevi eligibile cu aceeași serie și poziții nenule = ambigua fără poz_km_m și fără avertisment km; 60.00/61 (−1,00 m exact) = ok; rândul fără serie de după o țeavă cu poziție nenulă are poz_km_m resetat', r.rows?.[0]?.p && { r: r.rows[0].p.randuri.map(x => [x.legatura, x.poz_km_m]), av: r.rows[0].p.avertismente })
}

// ── remedierea numerotată cu normalizatorul v2 (20270120a): instalat SUB migrarea aplicată (ordinea 20270117a → 20270120a) sau dinainte (3b) ──
// Valorile așteptate: contract §3 (R2..R9 = aceeași sudură, refacuta, remediere = cifra; R0 / R1 = indicativ necitit „remediere_ambigua”; dublura
// T1S301 / T1S301R2; diff-ul 'remediere'); scrise de mână (L25).
async function verificaRemediereV2(db, { instaleaza }) {
  const ab = []
  const asteapta = (cond, msg, r) => { if (!cond) ab.push(msg + (r === undefined ? '' : ': ' + JSON.stringify(r).slice(0, 240))) }
  try {
    let r
    if (instaleaza) {
      // (Jakarinos r7) o sudură importată pe v1 ca „R” (remediere 1), ÎNAINTEA trecerii la v2; după instalare, „R2” pe ea = aceeași sudură (mai jos)
      r = await aplicaRpc(db, 'MPA', PA, TA1, 'imp-r400', payload('fr400', 'T1', [rand(1, 'T1S400R', null)]), 'remediere simpla pe v1'); asteapta(!r.code && r.rows[0].r.numar.adaugate === 1, 'v1: importul lui T1S400R', r)
      r = await q(db, `SELECT d.remediere, d.refacuta FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = ${TA1} AND s.nr = 400 AND s.stare <> 'anulata'`)
      asteapta(r.length === 1 && r[0].remediere === 1 && r[0].refacuta === true, 'premisa: T1S400R importată pe v1 are remediere 1', r)
      await db.exec(`${NORM_V2} ${RESTAMP}`)   // ca 20270120a: CREATE OR REPLACE + ștampilele porților recalculate
    }
    r = await q(db, `SELECT md5(replace(p.prosrc, chr(13), '')) AS m, (public.fn_sud_cod_normalizeaza('T1S1R2', 1) ? 'remediere') AS k FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)')`)
    asteapta(r[0]?.m === MD5_V2 && r[0].k === true, 'normalizatorul instalat e v2 (md5 + cheia remediere)', r)
    if (instaleaza) {
      // (Jakarinos r7) T1S400R importată pe v1 (remediere 1, mai sus) → pe v2, T1S400R2 = ACEEAȘI sudură T1S400, „modificata” DOAR prin 'remediere' (1 → 2);
      // doar plan (fără scriere), înaintea importurilor de mai jos, care ar anula-o ca „dispărută”
      r = await plan(db, 'MPA', PA, TA1, payload('fr401', 'T1', [rand(1, 'T1S400R2', null)]))
      const x = r.rows?.[0]?.p?.randuri?.[0]
      asteapta(x && x.cheie === 'T1S400' && x.operatie === 'modificata' && (x.schimbari || []).join() === 'remediere' && x.remediere === 2 && x.refacuta === true && Number.isInteger(x.sudura_id),
        'v1 → v2: T1S400R2 pe sudura importată ca T1S400R = aceeași identitate (același sudura_id), modificată doar prin remediere (1 → 2)', x)
    }
    r = await plan(db, 'MPA', PA, TA1, PR)
    const v = r.rows?.[0]?.p
    asteapta(v?.aplicabil === false && codurile(v, 'blocante') === 'indicativ_dublat@3,indicativ_necitit@4'
      && v.blocante.find(b => b.cod === 'indicativ_necitit')?.detaliu.includes('remediere_ambigua')
      && v.randuri.map(x => `${x.cheie}:${x.refacuta}:${x.remediere}:${x.sufix}`).join(',') === 'T1S300:true:2:,T1S301:false:0:,T1S303:true:1:,T1S304A:true:3:A',
    'v2: R2 / AR3 = remedieri ale aceleiași suduri (cheia fără „R<cifră>”, refacuta, numărul); T1S301/R2 = dublura lui T1S301; R1 = necitit (remediere_ambigua)', v && { b: v.blocante, r: v.randuri.map(x => [x.cheie, x.remediere, x.sufix]) })
    // aplicarea: numărul se persistă; a treia remediere a aceleiași suduri = „modificata” doar prin 'remediere'; originala fără R = refacuta + remediere
    const PR2 = payload('fr2', 'T1', [rand(1, 'T1S300R2', null), rand(2, 'T1S303R', null)])
    r = await aplicaRpc(db, 'MPA', PA, TA1, 'imp-r2', PR2, 'remediere numerotata'); asteapta(!r.code && r.rows[0].r.numar.adaugate === 2, 'v2: aplicarea remedierilor numerotate', r)
    r = await q(db, `SELECT s.nr, s.sufix, d.refacuta, d.remediere, d.indicativ_brut FROM public.izo_dosar_suduri d JOIN public.izo_suduri s ON s.id = d.sudura_id WHERE s.tronson_id = ${TA1} AND s.nr IN (300, 303) ORDER BY s.nr`)
    asteapta(r.map(x => `${x.nr}${x.sufix}:${x.refacuta}:${x.remediere}:${x.indicativ_brut}`).join(',') === '300:true:2:T1S300R2,303:true:1:T1S303R', 'v2: proveniența persistată: remediere 2 / 1, identitatea fără „R<cifră>”', r)
    const PR3 = payload('fr3', 'T1', [rand(1, 'T1S300R3', null), rand(2, 'T1S303', null)])
    r = await plan(db, 'MPA', PA, TA1, PR3)
    asteapta(r.rows?.[0]?.p.randuri.map(x => `${x.cheie}:${x.operatie}:${(x.schimbari || []).slice().sort().join('/')}`).join(',') === 'T1S300:modificata:remediere,T1S303:modificata:refacuta/remediere',
      'v2: R2 → R3 = modificată doar prin remediere; R → fără R = modificată prin refacuta + remediere', r.rows?.[0]?.p?.randuri)
    r = await aplicaRpc(db, 'MPA', PA, TA1, 'imp-r3', PR3, 'a treia remediere'); asteapta(!r.code && r.rows[0].r.numar.modificate === 2, 'v2: aplicarea schimbării numărului', r)
    const imp = Number(r.rows?.[0]?.r?.import_id)
    r = await q(db, `SELECT s.nr, (h.inainte->'dosar'->>'remediere')::int AS a, (h.dupa->'dosar'->>'remediere')::int AS b, d.remediere, d.refacuta
                       FROM public.izo_dosar_istoric h JOIN public.izo_suduri s ON s.id = h.sudura_id JOIN public.izo_dosar_suduri d ON d.sudura_id = s.id WHERE h.import_id = $1 ORDER BY s.nr`, [imp])
    asteapta(r.map(x => `${x.nr}:${x.a}>${x.b}:${x.remediere}:${x.refacuta}`).join(',') === '300:2>3:3:true,303:1>0:0:false', 'v2: istoricul are perechea remediere înainte / după; proveniența are numărul nou', r)
  } catch (e) { ab.push('excepție în verificările v2: ' + String(e.message).slice(0, 200)) }
  return ab
}
// payload-ul remedierilor numerotate (același în v1 și v2; rezultatele diferă după normalizator)
const PR = payload('fr', 'T1', [rand(1, 'T1S300R2', null), rand(2, 'T1S301', null), rand(3, 'T1S301/R2', null), rand(4, 'T1S302R1', null), rand(5, 'T1S303R', null), rand(6, 'T1S304AR3', null)])

// ── paritatea blocurilor copiate: textul din schelet = textul din migrările sursă ──
const bloc = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i); return i < 0 || j < 0 ? null : t.slice(i, j + b.length) }
const functie = (t, cap, delim = '$f$') => { const i = t.indexOf(cap); if (i < 0) return null; const a = t.indexOf(`AS ${delim}`, i); const b = t.indexOf(`${delim};`, a + 3 + delim.length); return t.slice(i, b + delim.length + 1) }
const corp = (t, cap, delim = '$f$') => { const i = t.indexOf(cap); const a = t.indexOf(`AS ${delim}`, i) + 3 + delim.length; return t.slice(a, t.indexOf(delim, a)) }

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const faraComentarii = t => t.replace(/--[^\n]*/g, '')
console.log('0. validatorul runnerului, forma fișierelor, paritatea scheletului, amprentele din migrare, detectorul porților')
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(PLAFON_LIVRARE === 15000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE} + --plafon-extins: ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vx.ok && /PLAFON_EXTINS_DIFERIT/.test(vx.out), 'migrarea fără --plafon-extins = refuz: ' + vx.out.split('\n')[0].slice(0, 120))
  const vm2 = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', '2000')
  ok(!vm2.ok && /PLAFON_DIFERIT/.test(vm2.out), 'migrarea cu runnerul la 2000 = refuz: ' + vm2.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr2 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(!vr2.ok && /PLAFON_DIFERIT/.test(vr2.out), 'revenirea cu runnerul la 15000 = refuz: ' + vr2.out.split('\n')[0].slice(0, 120))
  for (const f of [F_MIG, F_REV, F_DRY, F_SCHELET, F_OBIECTE, F_NORM_V2, 'scripts/pglite/test_izometrie_suduri_dosar_local.mjs', 'docs/ctc/S1_IMPORT_SUDURI_DOSAR.md']) {
    const brut = existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), 'utf8') : '﻿'
    ok(brut.charCodeAt(0) !== 0xFEFF && !/\r/.test(brut), `${f}: există, fără BOM, LF`)
  }
  ok(/^-- Version 20270117120000\. NEAPLICAT\./.test(MIG), 'versiunea migrării: 20270117120000')
  // paritatea textuală a blocurilor copiate în schelet
  const M09b = citeste('supabase/migrations/20261109b_izometrie_e4b_teren.sql'), M02a = citeste('supabase/migrations/20261102a_izometrie_e2a_registru.sql')
  const M11a = citeste('supabase/migrations/20261111a_izometrie_gps_curatare.sql'), M14a = citeste('supabase/migrations/20270114a_izometrie_buletine_ndt.sql')
  const S0105 = citeste('supabase/tests/20270105a_executie_rest_decontat_schelet.sql'), S0114 = citeste('supabase/tests/20270114a_izometrie_buletine_ndt_schelet.sql')
  ok(bloc(SCHELET, '-- PARITATE_20261209A_INCEPUT', '-- PARITATE_20261209A_SFARSIT') === bloc(S0105, '-- PARITATE_20261209A_INCEPUT', '-- PARITATE_20261209A_SFARSIT'), 'blocul 20261209a din schelet = scheletul 20270105a (verbatim)')
  ok(bloc(SCHELET, '-- PARITATE_PORTI_INCEPUT', '-- PARITATE_PORTI_SFARSIT') === bloc(S0114, '-- PARITATE_PORTI_INCEPUT', '-- PARITATE_PORTI_SFARSIT'), 'stub-urile porților din schelet = scheletul 20270114a (verbatim)')
  // poarta E4 „ACL schema/secvente” (proba pe clona 176, 30.11.2026: r8 a picat pe ea, stub-ul n-o vedea): scheletul reproduce regula din ULTIMA definiție a
  // fn_izo_porti_e4_lipsa din migrări (20261111a; corpul ei e amprentat în 20261230a, care compune poarta cu ea) — lista secvențelor și verificarea schemei identice
  const defE4 = readdirSync(join(ROOT, 'supabase/migrations')).filter(f => /\.sql$/.test(f) && citeste('supabase/migrations/' + f).includes('FUNCTION public.fn_izo_porti_e4_lipsa() RETURNS text[]')).sort()
  const M30a = citeste('supabase/migrations/20261230a_izometrie_porti_reconciliere.sql')
  const e4Prod = functie(M11a, 'CREATE OR REPLACE FUNCTION public.fn_izo_porti_e4_lipsa() RETURNS text[]'), e4Schelet = functie(SCHELET, 'CREATE FUNCTION public.fn_izo_porti_e4_lipsa() RETURNS text[]')
  const listaProd = [...(e4Prod || '').matchAll(/'public\.([a-z_]+_seq)'::regclass/g)].map(m => m[1]), listaSchelet = [...(e4Schelet || '').matchAll(/'([a-z_]+_seq)'/g)].map(m => m[1])
  ok(defE4.at(-1) === '20261111a_izometrie_gps_curatare.sql' && M30a.includes(`('fn_izo_porti_e4_lipsa', '${md5(corp(M11a, 'CREATE OR REPLACE FUNCTION public.fn_izo_porti_e4_lipsa() RETURNS text[]'))}')`)
    && M30a.includes('v := v || public.fn_izo_porti_e4_lipsa();'),
  `ultima definiție a fn_izo_porti_e4_lipsa din migrări = 20261111a (${defE4.join(', ')}), amprentată și compusă în poarta reală (20261230a)`)
  ok(listaProd.length === 9 && JSON.stringify(listaProd) === JSON.stringify(listaSchelet) && e4Prod.includes("has_schema_privilege('izo_montaj_writer','public','CREATE')") && e4Schelet.includes("has_schema_privilege('izo_montaj_writer','public','CREATE')")
    && e4Prod.includes("has_sequence_privilege('izo_montaj_writer',c.oid,'USAGE') IS DISTINCT FROM") && e4Schelet.includes("has_sequence_privilege('izo_montaj_writer',c.oid,'USAGE') IS DISTINCT FROM")
    && e4Prod.includes("'E4 ACL schema/secvente'") && e4Schelet.includes("'E4 ACL schema/secvente'") && SCHELET.includes('SELECT public.fn_izo_porti_lipsa_stampile() || public.fn_izo_porti_e4_lipsa()'),
  `regula E4 din schelet = regula 20261111a: CREATE pe schemă + USAGE exact pe cele ${listaProd.length} secvențe (${listaSchelet.join(', ')}); compusă în fn_izo_porti_lipsa`)
  // cascada POZ KM a producției (proba pe clona 176, 30.11.2026: dry-run-ul r10 a picat fiindcă fixtura scria poz_km_m de mână, iar cascada îl făcea NULL):
  // corpurile din schelet = corp_md5 (md5 pe prosrc fără CR) citite pe PRODUCȚIE (amprente L15, 12.11.2026; egale cu dumpul clonei 176 din 13.11), trigger-ele
  // de instrucțiune cu tabelele de tranziție și trigger-ul km_start_m, exact ca în producție; poz_km_m e derivat, nu scris de mână
  const blocKm = bloc(SCHELET, '-- PARITATE_POZ_KM_INCEPUT', '-- PARITATE_POZ_KM_SFARSIT') || ''
  const CASCADA = [['fn_executie_recalc_poz_km(p_pachet_id bigint) RETURNS void', '1f3babaea31bdbd705e193d5e39aade4'], ['fn_executie_tevi_trg_insert_recalc() RETURNS trigger', '565d03a45caa0163e36e8c4213e7f2f9'],
    ['fn_executie_tevi_trg_update_recalc() RETURNS trigger', '2556458ca12b6541b54601be4d5f442d'], ['fn_executie_tevi_trg_delete_recalc() RETURNS trigger', '456b62a6ce397dd28638c2c0c405b38a'],
    ['fn_executie_pachete_trg_recalc_km() RETURNS trigger', '992148c2f750ef936b95480cf1c603c9']]
  const md5Cascada = CASCADA.map(([cap, m]) => { const c = functie(blocKm, 'CREATE FUNCTION public.' + cap, '$$'); return c ? [cap.split('(')[0], md5(corp(blocKm, 'CREATE FUNCTION public.' + cap, '$$')) === m && /LANGUAGE plpgsql SECURITY DEFINER\n    SET search_path TO 'public', 'pg_temp'/.test(c)] : [cap.split('(')[0], false] })
  ok(md5Cascada.every(x => x[1]) && blocKm.split('CREATE FUNCTION').length === 6
    && blocKm.includes('CREATE TRIGGER trg_executie_tevi_insert_recalc AFTER INSERT ON public.executie_tevi REFERENCING NEW TABLE AS new_table FOR EACH STATEMENT EXECUTE FUNCTION public.fn_executie_tevi_trg_insert_recalc();')
    && blocKm.includes('CREATE TRIGGER trg_executie_tevi_update_recalc AFTER UPDATE ON public.executie_tevi REFERENCING OLD TABLE AS old_table NEW TABLE AS new_table FOR EACH STATEMENT EXECUTE FUNCTION public.fn_executie_tevi_trg_update_recalc();')
    && blocKm.includes('CREATE TRIGGER trg_executie_tevi_delete_recalc AFTER DELETE ON public.executie_tevi REFERENCING OLD TABLE AS old_table FOR EACH STATEMENT EXECUTE FUNCTION public.fn_executie_tevi_trg_delete_recalc();')
    && blocKm.includes('CREATE TRIGGER trg_executie_pachete_recalc_poz_km AFTER UPDATE ON public.executie_pachete_lansare FOR EACH ROW WHEN ((old.km_start_m IS DISTINCT FROM new.km_start_m)) EXECUTE FUNCTION public.fn_executie_pachete_trg_recalc_km();'),
  `cascada POZ KM din schelet = producția (corp_md5 12.11.2026, DEFINER + search_path): ${md5Cascada.map(x => x[0].replace('fn_executie_', '') + (x[1] ? '=' : '≠')).join(' ')}; cele 4 trigger-e exact`)
  {
    const b0 = await bazaNoua()
    const poz = await pozitiiSeed(b0)
    ok(poz === '48,61,73,85,98,2010,-', 'seed: poz_km_m e DERIVAT de cascadă (km_start_m 48 → 48 / 61 / 73 / 85 / 98; 2010 → 2010; pachetul fără km_start_m → NULL), nu scris de mână: ' + poz)
    // o corectare a km_start_m pe pachet mută toate pozițiile; lungimea schimbată mută pozițiile de după ea; pozițiile scrise de mână sunt suprascrise la următoarea recalculare
    await b0.exec(`UPDATE public.executie_pachete_lansare SET km_start_m = 50 WHERE id = ${KA1}`)
    const p1 = await pozitiiSeed(b0)
    await b0.exec(`UPDATE public.executie_tevi SET poz_km_m = 7 WHERE pachet_id = ${KA1} AND poz_in_pachet = 3; UPDATE public.executie_tevi SET lungime_m = 12.00 WHERE pachet_id = ${KA1} AND poz_in_pachet = 2`)
    const p2 = await pozitiiSeed(b0)
    ok(p1 === '50,63,75,87,100,2010,-' && p2 === '50,62,74,86,99,2010,-', `cascada: km_start_m 48 → 50 mută tot pachetul (${p1}); lungimea țevii 2 13,00 → 12,00 recalculează pozițiile (și pe cea scrisă de mână „7”): ${p2}`)
    await b0.close()
  }
  const tabele = bloc(SCHELET, 'CREATE TABLE public.izo_suduri (', 'CREATE UNIQUE INDEX ux_izo_capat_decl ON public.izo_suduri_capete(bucata_decl_uid,capat_litera) WHERE activ;')
  ok(tabele && tabele.length > 800 && M09b.includes(tabele), 'izo_suduri + izo_suduri_capete din schelet = textul 20261109b (verbatim)')
  const rls = bloc(SCHELET, 'ALTER TABLE public.izo_suduri ENABLE ROW LEVEL SECURITY;', 'ALTER TABLE public.izo_suduri_capete ENABLE ALWAYS TRIGGER a0_izo_teren_truncate;')
  ok(rls && M09b.includes(rls), 'RLS + politicile api + trigger-ele imuabile ale izo_suduri din schelet = 20261109b (verbatim)')
  const F4B = [['fn_izo_suduri_marcheaza', '  CREATE FUNCTION public.fn_izo_suduri_marcheaza(p_tabel text,p_inainte jsonb,p_dupa jsonb)'], ['fn_izo_suduri_garda', '  CREATE FUNCTION public.fn_izo_suduri_garda()'],
    ['fn_izo_sudura_ins', '  CREATE FUNCTION public.fn_izo_sudura_ins(p_decl bigint,p_nr integer,p_sufix text,p_tip text,p_executant text,p_poanson text,p_data date)'], ['fn_izo_sudura_stare', '  CREATE FUNCTION public.fn_izo_sudura_stare(p_id bigint,p_stare text,p_tranzitie boolean)']]
  ok(F4B.every(([, cap]) => functie(SCHELET, cap) !== null && functie(SCHELET, cap) === functie(M09b, cap)), 'cele 4 funcții E4b din schelet = textul 20261109b (verbatim)')
  const dr1 = bloc(SCHELET, 'GRANT SELECT ON public.izo_suduri TO izo_teren_editor;', 'GRANT USAGE ON SEQUENCE public.izo_suduri_capete_id_seq TO izo_teren_editor;')
  const dr2 = bloc(SCHELET, 'GRANT SELECT ON public.izo_suduri TO izo_montaj_writer;', 'GRANT USAGE ON SEQUENCE public.izo_suduri_capete_id_seq TO izo_montaj_writer;')
  const trg = bloc(SCHELET, 'CREATE TRIGGER a0_izo_suduri_proiectie BEFORE INSERT OR UPDATE ON public.izo_suduri', 'ALTER TABLE public.izo_suduri_capete ENABLE ALWAYS TRIGGER a0_izo_suduri_proiectie;')
  ok(dr1 && dr2 && trg && M09b.includes(dr1) && M09b.includes(dr2) && M09b.includes(trg), 'drepturile / politicile rolurilor E4b și trigger-ul gărzii din schelet = 20261109b (verbatim)')
  ok(functie(SCHELET, '  CREATE FUNCTION public.fn_izo_uid()') === functie(M02a, '  CREATE FUNCTION public.fn_izo_uid()') && functie(SCHELET, '  CREATE FUNCTION public.fn_izo_citire(p_proiect bigint)') === functie(M02a, '  CREATE FUNCTION public.fn_izo_citire(p_proiect bigint)'), 'fn_izo_uid / fn_izo_citire din schelet = 20261102a (verbatim)')
  const capLocuri = '  CREATE FUNCTION public.fn_izo_blocheaza_locuri(p_proiect bigint, p_depozite integer[], p_tronsoane bigint[]) RETURNS void'
  ok(functie(SCHELET, capLocuri) !== null && functie(SCHELET, capLocuri) === functie(M02a, capLocuri), 'fn_izo_blocheaza_locuri (intrarea în lock-uri E4b / stoc) din schelet = 20261102a (verbatim)')
  ok(functie(SCHELET, 'CREATE OR REPLACE FUNCTION public.fn_izo_teren_imuabil()') === functie(M11a, 'CREATE OR REPLACE FUNCTION public.fn_izo_teren_imuabil()'), 'fn_izo_teren_imuabil din schelet = 20261111a (= producție)')
  const F14 = ['CREATE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text)', 'CREATE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer)', 'CREATE FUNCTION public.fn_sud_tronson_nr(p_cod text)']
  ok(F14.every(cap => functie(SCHELET, cap) !== null && functie(SCHELET, cap) === functie(M14a, cap)), 'fn_sud_drept / fn_sud_cod_normalizeaza / fn_sud_tronson_nr din schelet = 20270114a (verbatim)')
  // amprentele md5 din precondiție = corpurile din texte (și corpul gărzii citit de chat pe producție 28.11.2026 = 550de127…)
  const amp = { fn_sud_drept: md5(corp(M14a, F14[0])), fn_sud_cod_normalizeaza: md5(corp(M14a, F14[1])), fn_sud_tronson_nr: md5(corp(M14a, F14[2])),
    fn_izo_suduri_garda: md5(corp(M09b, F4B[1][1])), fn_izo_suduri_marcheaza: md5(corp(M09b, F4B[0][1])) }
  const MIGc = faraComentarii(MIG)
  const aparitii = h => MIGc.split(h).length - 1
  ok(amp.fn_izo_suduri_garda === '550de127621b88860387016a2637171f' && amp.fn_sud_drept === 'b95f48de906c9d0047579ca69e961349' && amp.fn_sud_cod_normalizeaza === MD5_V1
    && aparitii(amp.fn_sud_drept) === 1 && aparitii(amp.fn_sud_cod_normalizeaza) === 1 && aparitii(amp.fn_sud_tronson_nr) === 1
    && aparitii(amp.fn_izo_suduri_garda) === 2 && aparitii(amp.fn_izo_suduri_marcheaza) === 2,
  'amprentele celor 5 funcții calculate din texte apar în migrare (fn_sud_* o dată în precondiție; garda și marcajul E4b în precondiție și în postcondiție): ' + Object.entries(amp).map(([k, v]) => k + '=' + v.slice(0, 8)).join(' '))
  // normalizatorul v2 (fixtura verbatim din 20270120a): amprenta corpului = a doua amprentă acceptată; fixtura e un singur CREATE OR REPLACE, IMMUTABLE, aceeași semnătură
  const capV2 = 'CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb'
  ok(md5(corp(NORM_V2, capV2)) === MD5_V2 && aparitii(MD5_V2) === 1 && NORM_V2.split('CREATE ').length === 2 && /LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS \$f\$/.test(NORM_V2),
    `normalizatorul v2 (fixtura 20270120a): md5 ${md5(corp(NORM_V2, capV2)).slice(0, 8)} = a doua amprentă din precondiție, o singură funcție, IMMUTABLE`)
  ok(NORM_V2.includes("'remediere', v_rem") && !functie(SCHELET, F14[1]).includes('remediere'), 'v2 întoarce cheia „remediere”; v1 (scheletul = producție) nu o are — garda planului se sprijină exact pe această diferență')
  ok(faraComentarii(REV).split('550de127621b88860387016a2637171f').length === 2, 'revenirea verifică aceeași amprentă a gărzii E4b')
  // gate 0e: funcțiile EXPUSE (EXECUTE pentru authenticated) nu conțin cuvintele interzise (set_config / execute / request.jwt / set role), nici în comentarii
  for (const cap of ['CREATE FUNCTION public.fn_izo_dosar_plan(', 'CREATE FUNCTION public.fn_izo_dosar_aplica(', 'CREATE FUNCTION public.fn_izo_sudura_sursa(']) {
    const f = functie(MIG, cap).toLowerCase()
    ok(!/set_config|\bexecute\b|request\.jwt|session_authorization|\b(set|reset)\s+(local\s+|session\s+)?role\b|u&/.test(f), `0e: ${cap.slice(23, 60)} fără set_config / execute / identitate`)
  }
  // regula porților (docs/izometrie/PORTI_REGULA.md, CI izometrie-porti-regula): migrarea și revenirea trec detectorul
  let det
  try { det = { cod: 0, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { cod: e.status, out: String(e.stdout || '') + String(e.stderr || '') } }
  const linieDet = f => (det.out.split('\n').find(l => l.includes(f)) || 'LIPSA').trim()
  ok(det.cod === 0 && /^OK /.test(linieDet(`migrations/${NUME}.sql`)) && /^OK /.test(linieDet(`revenire/${NUME_REV}.sql`)),
    `detectorul porților: cod ${det.cod}; ${linieDet(`migrations/${NUME}.sql`).slice(0, 110)}; ${linieDet(`revenire/${NUME_REV}.sql`).slice(0, 110)}`)
  // L14 în revenire: LOCK (NOWAIT) pe izo_suduri + tabelele dosar ÎNAINTEA numărării datelor, după verificarea obiectelor, în blocul $pre$; DROP-urile după
  const REVc = faraComentarii(REV)
  const iL = REVc.indexOf('LOCK TABLE public.izo_suduri, public.izo_dosar_importuri, public.izo_dosar_suduri, public.izo_dosar_istoric IN ACCESS EXCLUSIVE MODE NOWAIT;')
  const iN = REVc.indexOf('SELECT (SELECT count(*) FROM public.izo_suduri WHERE sursa IS NOT NULL'), iPre = REVc.indexOf('END $pre$;'), iS = REVc.indexOf('starea nu e cea pusa de migrare')
  ok(iS > 0 && REVc.indexOf('portile Izometrie nu sunt verzi inainte') < iS && iL > iS && iL < iN && iN < iPre && REVc.indexOf('DROP TRIGGER a1_izo_suduri_dosar') > iPre, 'revenirea: porți → obiecte → LOCK NOWAIT → „fără date”, toate în $pre$; DROP-urile după (L14)')
  ok(REVc.indexOf('ALTER TABLE public.izo_suduri DROP CONSTRAINT izo_suduri_dosar_ck;') < REVc.indexOf('DROP FUNCTION public.fn_izo_sudura_sursa(text);'), 'revenirea scoate CHECK-ul înaintea funcției de care depinde')
}

console.log('1. refuzurile migrării (pe bază nouă, nimic schimbat)')
for (const [eticheta, opt, motiv, pregatire] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['marcajul altei migrări', { nume: '20270114a_izometrie_buletine_ndt' }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 2000', { plafon: 2000, marcajPlafon: 2000 }, /PLAFON_TRANZACTIE lipsa/],
  ['plafon fără marcajul prologului', { marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['porțile Izometrie roșii', {}, /portile Izometrie nu sunt verzi inainte: \{e4b\}/, `CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e4b}'::text[] $f$`],
  ['porțile Izometrie lipsă', {}, /dependente lipsa \(portile/, 'DROP FUNCTION public.fn_izo_porti_lipsa()'],
  // regula REALĂ a porții E4 (nu stub-ul): o secvență în plus cu USAGE pentru scriitor, una din listă fără USAGE, CREATE pe schemă = roșu ÎNAINTE, mesajul exact de pe clonă
  ['E4: izo_montaj_writer cu USAGE pe o secvență din afara listei porții', {}, /portile Izometrie nu sunt verzi inainte: \{"E4 ACL schema\/secvente"\}/, 'CREATE SEQUENCE public.zz_seq; GRANT USAGE ON SEQUENCE public.zz_seq TO izo_montaj_writer'],
  ['E4: izo_montaj_writer fără USAGE pe o secvență din lista porții', {}, /portile Izometrie nu sunt verzi inainte: \{"E4 ACL schema\/secvente"\}/, 'REVOKE USAGE ON SEQUENCE public.izo_suduri_capete_id_seq FROM izo_montaj_writer'],
  ['E4: izo_montaj_writer cu CREATE pe schema public', {}, /portile Izometrie nu sunt verzi inainte: \{"E4 ACL schema\/secvente"\}/, 'GRANT CREATE ON SCHEMA public TO izo_montaj_writer'],
  ['fn_sud_drept lipsă (20270114a neaplicată)', {}, /dependente lipsa/, 'DROP FUNCTION public.fn_sud_drept(bigint, text)'],
  ['izo_suduri.data_sudura deja NULL-abilă', {}, /tipurile sau NOT NULL-urile asteptate/, 'ALTER TABLE public.izo_suduri ALTER COLUMN data_sudura DROP NOT NULL'],
  ['executie_tevi.serie_unica varchar', {}, /tipurile sau NOT NULL-urile asteptate/, 'ALTER TABLE public.executie_tevi ALTER COLUMN serie_unica TYPE varchar(40)'],
  ['magazie_bucati.serie_canon lipsă', {}, /tipurile sau NOT NULL-urile asteptate/, 'ALTER TABLE public.magazie_bucati DROP COLUMN serie_canon'],
  ['fn_sud_drept cu alt corp', {}, /nu sunt cele revizuite/, `CREATE OR REPLACE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`],
  ['fn_executie_proiect_permis (callee al dreptului) cu alt corp', {}, /lantul de drept .* nu e cel revizuit/, `CREATE OR REPLACE FUNCTION public.fn_executie_proiect_permis(p_proiect bigint, p_scriere boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`],
  ['fn_sud_cod_normalizeaza devenită DEFINER', {}, /niciunul dintre corpurile revizuite/, 'ALTER FUNCTION public.fn_sud_cod_normalizeaza(text, integer) SECURITY DEFINER'],
  ['fn_sud_cod_normalizeaza cu alt corp (nici v1, nici v2)', {}, /niciunul dintre corpurile revizuite/, `CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN jsonb_build_object('stare', 'ok', 'remediere', 0); END $f$; ${RESTAMP}`],
  ['fn_sud_cod_normalizeaza v2 devenită VOLATILE', {}, /niciunul dintre corpurile revizuite/, `${NORM_V2} ALTER FUNCTION public.fn_sud_cod_normalizeaza(text, integer) VOLATILE; ${RESTAMP}`],
  // (scenariile care schimbă obiecte amprentate de stub-urile porților le reștampilează, ca refuzul să fie al GĂRZII proprii, nu al porților)
  ['garda E4b cu alt corp', {}, /nu sunt cele revizuite/, `CREATE OR REPLACE FUNCTION public.fn_izo_suduri_garda() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$ BEGIN RETURN NEW; END $f$; ${RESTAMP}`],
  ['garda E4b cu alt proprietar', {}, /nu sunt cele revizuite/, `ALTER FUNCTION public.fn_izo_suduri_garda() OWNER TO postgres; ${RESTAMP}`],
  ['trigger-ul gărzii E4b lipsă', {}, /a0_izo_suduri_proiectie sau indexul/, 'DROP TRIGGER a0_izo_suduri_proiectie ON public.izo_suduri'],
  ['trigger-ul gărzii E4b oprit', {}, /a0_izo_suduri_proiectie sau indexul/, 'ALTER TABLE public.izo_suduri DISABLE TRIGGER a0_izo_suduri_proiectie'],
  ['indexul identității sudurii schimbat', {}, /a0_izo_suduri_proiectie sau indexul/, 'DROP INDEX public.ux_izo_sudura_cod; CREATE UNIQUE INDEX ux_izo_sudura_cod ON public.izo_suduri (proiect_id, tronson_id, nr) WHERE stare <> \'anulata\''],
  ['FORCE ROW LEVEL SECURITY pe executie_tevi', {}, /FORCE ROW LEVEL SECURITY/, 'ALTER TABLE public.executie_tevi FORCE ROW LEVEL SECURITY'],
  // (fără rol, poarta E4 reală — has_schema_privilege('izo_montaj_writer', …) — aruncă 42704 înaintea verificării rolurilor din $pre$; pe producție la fel: tot refuz, nimic schimbat)
  ['rolul izo_montaj_writer lipsă', {}, /rolurile E4b|role "izo_montaj_writer" does not exist/, `REASSIGN OWNED BY izo_montaj_writer TO postgres; DROP OWNED BY izo_montaj_writer; DROP ROLE izo_montaj_writer; ${RESTAMP}`],
  ['postgres fără SET pe izo_montaj_writer', {}, /rolurile E4b/, 'REVOKE izo_montaj_writer FROM postgres'],
  ['o coloană nouă existentă (reaplicare)', {}, /exista deja \(reaplicare\)/, `ALTER TABLE public.izo_suduri ADD COLUMN dosar_import_id bigint; ${RESTAMP}`],
  ['un tabel izo_dosar_ existent', {}, /exista deja \(reaplicare\)/, 'CREATE TABLE public.izo_dosar_x (id int)'],
  ['o funcție fn_izo_dosar_ existentă', {}, /exista deja \(reaplicare\)/, `CREATE FUNCTION public.fn_izo_dosar_x() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$; ${RESTAMP}`],
  ['armare persistentă a marcajului', {}, /armare persistenta refuzata/, `ALTER ROLE postgres SET gazpet.livrare_migrare = 'x'`],
]) {
  const b = await bazaNoua()
  if (pregatire) await b.exec(pregatire)
  const inainte = await stare(b)
  const r = await livreaza(b, MIG, opt)
  ok(!r.ok && motiv.test(r.eroare) && JSON.stringify(inainte) === JSON.stringify(await stare(b)), `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  await b.close()
}
{
  const b = await bazaNoua()
  const a = await livreaza(b, MIG)
  ok(a.ok, 'aplicare pentru reaplicare' + (a.ok ? '' : ': ' + a.eroare))
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(!r.ok && /exista deja \(reaplicare\)/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)), 'reaplicarea = refuz, nimic schimbat: ' + (r.eroare || '').slice(0, 100))
  await b.close()
}
{
  // (Jakarinos r9) limita regulii E4, declarată: UPDATE fără USAGE pe o secvență străină NU o înroșește (verifică doar USAGE + CREATE pe schemă) — migrarea se aplică;
  // pe secvențele EI, aceeași situație e refuzată de postcondiția ACL (mutantul S23). PUBLIC cu USAGE pe o secvență străină = drept efectiv al scriitorului → E4 roșie.
  const b = await bazaNoua()
  await b.exec('CREATE SEQUENCE public.zz_upd_seq; GRANT UPDATE ON SEQUENCE public.zz_upd_seq TO izo_montaj_writer')
  const e4 = (await q(b, 'SELECT public.fn_izo_porti_e4_lipsa() AS p'))[0].p
  const a = await livreaza(b, MIG)
  ok(JSON.stringify(e4) === '[]' && a.ok, 'E4: UPDATE fără USAGE pe o secvență străină lasă poarta verde (regula ei = USAGE); migrarea se aplică' + (a.ok ? '' : ': ' + a.eroare))
  await b.exec('CREATE SEQUENCE public.zz_pub_seq; GRANT USAGE ON SEQUENCE public.zz_pub_seq TO PUBLIC')
  ok(JSON.stringify((await q(b, 'SELECT public.fn_izo_porti_e4_lipsa() AS p'))[0].p) === '["E4 ACL schema/secvente"]', 'E4: USAGE prin PUBLIC pe o secvență străină = drept efectiv al scriitorului → roșu')
  await b.close()
}

console.log('2. livrarea L15 v2 completă: manifestul = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului; dry-run')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
async function dryRun(db, eticheta) {
  const s0 = await stare(db)
  const note = []; let eroare = null
  const text = DRY.replace('\nBEGIN;\n', '\nBEGIN;\n' + FIXTURI + '\n')
  if (text === DRY) throw new Error('dry-run: BEGIN negăsit')
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const blocuri = note.filter(n => /^DRY 20270117a \S+ ok/.test(n))
  ok(!eroare && note.some(n => n === 'DRY 20270117a TOTUL OK') && blocuri.length >= 9, `${eticheta}dry-run: ${blocuri.length} blocuri ok + TOTUL OK` + (eroare ? ': ' + eroare.slice(0, 300) : ''))
  ok(JSON.stringify(await stare(db)) === JSON.stringify(s0), `${eticheta}dry-run: ROLLBACK, nimic rămas (obiecte, drepturi, politici, rânduri)`)
  return note
}
{
  const b = await bazaNoua()
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270117a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  ok(JSON.stringify(fara18) === JSON.stringify(revizuit), `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}`)
  // L25: ce TREBUIE să apară, independent de generator: tabelele, funcțiile, politicile și coloanele noi 'creat'; izo_suduri.declaratie_id / data_sudura 'schimbat';
  // nimic 'schimbat' / 'sters' în afara lui izo_suduri (ACL, coloane) — garda E4b, fn_sud_*, schema public, rolurile rămân neatinse
  const etichete = revizuit.map(l => l.split('\t'))
  const creat = etichete.filter(x => x[2] === 'creat').map(x => x[1]).join('\n')
  ok(['izo_dosar_importuri', 'izo_dosar_suduri', 'izo_dosar_istoric'].every(t => creat.includes('relatie public.' + t))
    && ['fn_izo_sudura_sursa', 'fn_izo_dosar_imuabil', 'fn_izo_dosar_garda', 'fn_izo_dosar_plan', 'fn_izo_dosar_blocheaza', 'fn_izo_dosar_aplica'].every(f => creat.includes('functie public.' + f))
    && ['izo_suduri.sursa', 'izo_suduri.dosar_import_id', 'izo_dosar_suduri.remediere'].every(c => creat.includes('coloana public.' + c)) && !/km_m|km_ck/.test(creat)
    && creat.includes('constrangere tabel public.izo_dosar_suduri.izo_dosar_suduri_remediere_ck')
    && creat.includes('politica public.izo_suduri.izo_montaj_suduri_ins') && creat.includes('trigger public.izo_suduri.a1_izo_suduri_dosar')
    && (creat.match(/politica public\.izo_dosar_/g) || []).length === 11,
  'lista revizuită conține cele 3 tabele, cele 6 funcții, cele 2 coloane noi (fără km), coloana + CHECK-ul remedierii, politica scriitorului, trigger-ul a1 și cele 11 politici izo_dosar_ ca „creat”')
  const altfel = etichete.filter(x => x[2] !== 'creat')
  // „schimbat” = doar coloanele lui izo_suduri (ACL-ul pe coloane al scriitorului pe cele 15 vechi; declaratie_id / data_sudura NULL-abile); nimic „sters”;
  // obiectele create pe tabele străine = doar trigger-ele interne ale FK-urilor (executie_proiecte / executie_tronsoane); garda E4b, fn_sud_*, schema, rolurile neatinse
  ok(altfel.length >= 3 && altfel.every(x => x[2] === 'schimbat' && /^coloana public\.izo_suduri\./.test(x[1]))
    && altfel.some(x => x[1] === 'coloana public.izo_suduri.declaratie_id') && altfel.some(x => x[1] === 'coloana public.izo_suduri.data_sudura')
    && etichete.filter(x => x[2] === 'creat' && /executie_proiecte|executie_tronsoane/.test(x[1])).every(x => /^trigger public\.executie_(proiecte|tronsoane) intern izo_dosar_importuri_/.test(x[1]))
    && !etichete.some(x => /fn_izo_suduri_garda|fn_izo_suduri_marcheaza|fn_sud_|schema public|^rol\t|^membru\t|executie_tevi|fn_izo_sudura_ins|magazie_bucati/.test(x.join('\t'))),
  `schimbat = doar coloane izo_suduri (${altfel.length}); nimic șters; pe executie_* doar trigger-ele interne ale FK-urilor; garda E4b, fn_sud_*, schema, rolurile neatinse`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  const linii = manifest.split('\n'), iPol = linii.findIndex(l => /izo_montaj_suduri_ins/.test(l))
  writeFileSync(fIncomplet, linii.filter((_, i) => i !== iPol).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(iPol >= 0 && !gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    'manifest fără rândul politicii scriitorului = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.ok && j.note.some(m => new RegExp(`^AMPRENTA_GLOBALA dupa: ${total} diferente = manifestul`).test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_LIVRARE} ms\\)`).test(m)),
  `livrarea aprobată: diferențele (${total}) = manifestul; PLAFON_TIMP (${PLAFON_LIVRARE})` + (j.ok ? '' : ': ' + j.eroare))
  const so = await dosarOk(b)
  ok(JSON.stringify(so) === '{"t":3,"f":5,"p":11,"c":2,"km":0}', 'după livrarea aprobată: 3 tabele, 5 funcții fn_izo_dosar_, 11 politici, 2 coloane noi, nicio coloană km: ' + JSON.stringify(so))
  await dryRun(b, '')
  const dryText = text => text.replace('\nBEGIN;\n', '\nBEGIN;\n' + FIXTURI + '\n')
  const dryEroare = async (db, text) => { let e = null; try { await db.exec(dryText(text)) } catch (x) { e = x.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } } return e }
  const fara = await bazaNoua()
  const ef = await dryEroare(fara, DRY)
  ok(/t_migrare FAIL/.test(ef || ''), 'dry-run pe baza fără 20270117a = eșec (t_migrare): ' + (ef || 'TRECE').slice(0, 100))
  await fara.close()
  // regresia de pe clona 176 (30.11.2026, dry-run r10): fixtura scria poz_km_m DE MÂNĂ pe țevi și pachetul n-avea km_start_m → cascada producției (acum în schelet)
  // le face NULL → planul nu compară km → EXACT eroarea de pe clonă (fără avertismentul km_diferit_pachet@16). Scheletul r10 (fără cascadă) o lăsa să treacă.
  const DRY_R10 = aplica(DRY, [['INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id, km_start_m) VALUES (v, v_t, 48) RETURNING id INTO v_k;', 'INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id) VALUES (v, v_t) RETURNING id INTO v_k;'],
    ["(pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, sudura_cod) VALUES\n    (v_k, 1, 'teava', 'DRY1CA00001', 'SA00001', 12.37, 'T1S108'), (v_k, 2, 'teava', 'DRY1CA00002', 'SA00001', 13.00, 'T1S107'),\n    (v_k, 3, 'teava', 'DRY1CA00003', 'SA00002', 12.30, 'T1S999'), (v_k, 4, 'teava', 'DRY1CA00009', 'SA00002', 11.70, 'T1S105');",
      "(pachet_id, poz_in_pachet, tip_rand, serie_unica, sarja, lungime_m, poz_km_m, sudura_cod) VALUES\n    (v_k, 1, 'teava', 'DRY1CA00001', 'SA00001', 12.37, 48, 'T1S108'), (v_k, 2, 'teava', 'DRY1CA00002', 'SA00001', 12.33, 61, 'T1S107'),\n    (v_k, 3, 'teava', 'DRY1CA00003', 'SA00002', 12.30, 73, 'T1S999'), (v_k, 4, 'teava', 'DRY1CA00009', 'SA00002', 12.30, 85, 'T1S105');"],
    ["  IF v_s IS DISTINCT FROM '48,61,73,85' THEN\n", '  IF false THEN\n']])
  const s0b = await stare(b)
  const e10 = await dryEroare(b, DRY_R10)
  ok(/t_plan FAIL: avertismentele = cod_diferit_pachet@16,racord_alt_tronson@19/.test(e10 || '') && JSON.stringify(await stare(b)) === JSON.stringify(s0b),
    'fixtura r10 (poz_km_m scris de mână, pachet fără km_start_m) sub cascada producției = EXACT eroarea de pe clona 176: ' + (e10 || 'TRECE').slice(0, 120))
  // fixtura nouă pe un schelet FĂRĂ cascadă (= scheletul r10): verificarea din FIXTURI prinde lipsa derivării (poziții NULL), nu un t_plan „trecut” fără comparație
  const SCHELET_R10 = SCHELET.replace(bloc(SCHELET, '-- PARITATE_POZ_KM_INCEPUT', '-- PARITATE_POZ_KM_SFARSIT'), '')
  const r10 = await bazaNoua(SCHELET_R10)
  ok(SCHELET_R10.length < SCHELET.length - 2000 && await pozitiiSeed(r10) === '-,-,-,-,-,-,-', 'scheletul fără cascadă: pozițiile seed-ului rămân NULL (nimic nu le derivă)')
  ok((await livreaza(r10, MIG)).ok, 'migrarea se aplică și pe scheletul fără cascadă (nu depinde de ea)')
  const er10 = await dryEroare(r10, DRY)
  ok(/fixturi FAIL: poz_km_m derivat de cascada pachetului = -,-,-,- /.test(er10 || ''), 'fixtura nouă fără cascadă = FAIL explicit în FIXTURI (nu test trecut pe poziții NULL): ' + (er10 || 'TRECE').slice(0, 140))
  await r10.close(); await b.close()
}

console.log('3. comportamentul, ca authenticated cu JWT-ul fiecărui cont sintetic (+ rolurile E4b)')
{
  const db = await bazaNoua()
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^20270117a: sfarsit la \d+ ms de la BEGIN$/.test(n)), 'migrarea se aplică' + (a.ok ? '' : ': ' + a.eroare))
  ok(a.note.some(n => /^20270117a: normalizatorul fn_sud_cod_normalizeaza = v1 \(20270114a/.test(n)), 'precondiția anunță normalizatorul v1 (producție): R2..R9 blocate în plan')
  // porțile Izometrie întregi (ștampilele + regula E4 reală) verzi după aplicare — ce a picat pe clona 176 la r8
  ok(JSON.stringify((await q(db, 'SELECT public.fn_izo_porti_lipsa() AS p'))[0].p) === '[]', 'porțile Izometrie (ștampile + regula E4 reală) sunt verzi după aplicare')
  const ab = await verifica(db)
  ok(ab.length === 0, `verificările de comportament (${ab.length} abateri${ab.length ? ':\n      ' + ab.join('\n      ') : ''})`)
  ok(JSON.stringify((await q(db, 'SELECT public.fn_izo_porti_lipsa() AS p'))[0].p) === '[]', 'porțile Izometrie rămân verzi după importuri și fluxul de teren')
  // normalizatorul devine v2 SUB migrarea aplicată (ordinea 20270117a → 20270120a): aceleași rânduri R2..R9 intră ca remedieri numerotate, fără alt deploy
  const ab2 = await verificaRemediereV2(db, { instaleaza: true })
  ok(ab2.length === 0, `remedierea numerotată după trecerea la normalizatorul v2 (${ab2.length} abateri${ab2.length ? ':\n      ' + ab2.join('\n      ') : ''})`)
  await db.close()
}
console.log('3b. ordinea inversă (20270120a aplicată ÎNAINTE): migrarea se aplică pe normalizatorul v2, R2..R9 intră din prima; dry-run-ul pe ramura v2')
{
  const db = await bazaNoua()
  await db.exec(`${NORM_V2} ${RESTAMP}`)
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^20270117a: normalizatorul fn_sud_cod_normalizeaza = v2 \(20270120a/.test(n)), 'migrarea se aplică pe normalizatorul v2 și îl anunță' + (a.ok ? '' : ': ' + a.eroare))
  // dry-run-ul ÎNAINTEA verificărilor cu scrieri (t_aplica cere o bază fără importuri); ROLLBACK-ul lui lasă baza curată
  const note = await dryRun(db, 'v2: ')
  ok(note.some(n => /^DRY 20270117a t_remediere ok \(normalizator v2/.test(n)), 'dry-run-ul pe v2 trece ramura „R2..R9 = remedieri numerotate”')
  const ab = await verificaRemediereV2(db, { instaleaza: false })
  ok(ab.length === 0, `remedierea numerotată pe baza cu v2 dinainte (${ab.length} abateri${ab.length ? ':\n      ' + ab.join('\n      ') : ''})`)
  await db.close()
}
console.log('3c. normalizatorul v3 (20270124a, aplicată DUPĂ 20270117a): seriile SA / SW / SR și BIS / NOU intră ca suduri distincte, fără amestec cu seria S')
{
  // ordinea producției: 20270120a (v2) → 20270117a → 20270124a (v3, corpul copiat din migrare + ștampilele recalculate, ca acolo)
  const MIG24 = citeste('supabase/migrations/20270124a_izometrie_cod_sudura_v3.sql')
  const capV3 = 'CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza('
  const NORM_V3 = MIG24.slice(MIG24.indexOf(capV3), MIG24.indexOf('END $f$;', MIG24.indexOf(capV3)) + 'END $f$;'.length)
  const db = await bazaNoua()
  await db.exec(`${NORM_V2} ${RESTAMP}`)
  const a = await livreaza(db, MIG)
  ok(a.ok, '20270117a se aplică pe v2 (înaintea lui 20270124a)' + (a.ok ? '' : ': ' + a.eroare))
  await db.exec(`${NORM_V3} ${RESTAMP}`)
  ok(md5(corp(NORM_V3, capV3)) === md5(corp(MIG24, capV3)) && JSON.stringify((await q(db, 'SELECT public.fn_sud_cod_normalizeaza($1, 1) AS n', ['T1SA1']))[0].n?.cheie) === '"T1S1#SA"'
    && JSON.stringify((await q(db, 'SELECT public.fn_izo_porti_lipsa() AS p'))[0].p) === '[]', 'normalizatorul v3 instalat (corpul 20270124a), porțile verzi')
  const PV3 = payload('fv3', 'T1', [rand(1, 'T1S1', null), rand(2, 'T1SA1', null), rand(3, 'T1 SW 1', null), rand(4, 'T1SSR1', null), rand(5, 'T1S191BIS', null), rand(6, 'T1SA2R2', null)])
  let r = await plan(db, 'MPA', PA, TA1, PV3)
  const v = r.rows?.[0]?.p
  ok(v?.aplicabil === true && v.randuri.map(x => `${x.cheie}:${x.nr}:${x.sufix}:${x.remediere}:${x.operatie}`).join(',')
    === 'T1S1:1::0:adaugata,T1S1#SA:1:#SA:0:adaugata,T1S1#SW:1:#SW:0:adaugata,T1S1#SR:1:#SR:0:adaugata,T1S191BIS:191:BIS:0:adaugata,T1S2#SA:2:#SA:2:adaugata',
  'planul v3: S1 / SA1 / SW1 / SR1 = patru suduri (nr 1, sufixe distincte), S191BIS distinctă, SA2R2 = remedierea 2 a lui SA2', v && (v.randuri || []).map(x => [x.cheie, x.sufix, x.remediere]))
  r = await aplicaRpc(db, 'MPA', PA, TA1, 'imp-v3', PV3, 'serii v3')
  ok(!r.code && r.rows[0].r.numar.adaugate === 6, 'aplicarea v3: 6 suduri adăugate' + (r.code ? ': ' + r.message : ''))
  r = await q(db, `SELECT string_agg(s.nr || ':' || s.sufix, ',' ORDER BY s.nr, s.sufix) AS l FROM public.izo_suduri s WHERE s.tronson_id = ${TA1} AND s.stare <> 'anulata' AND public.fn_izo_sudura_sursa(s.sursa) = 'dosar'`)
  ok(r[0]?.l === '1:,1:#SA,1:#SR,1:#SW,2:#SA,191:BIS', 'izo_suduri: (nr, sufix) distincte pe serie, unicitatea (proiect, tronson, nr, sufix) le ține separat: ' + r[0]?.l)
  // reimportul aceleiași surse = nimic schimbat, nimic „dispărut” (cheia T + tronson + S + nr + sufix refăcută de plan = cheia normalizatorului)
  r = await plan(db, 'MPA', PA, TA1, PV3)
  ok(r.rows?.[0]?.p?.numar?.neschimbate === 6 && r.rows[0].p.numar.disparute === 0, 'reimportul: 6 neschimbate, 0 dispărute', r.rows?.[0]?.p?.numar)
  // S1 dispare din sursă → doar S1 e „dispărută”, nu și SA1 / SW1 / SR1
  r = await plan(db, 'MPA', PA, TA1, payload('fv3b', 'T1', PV3.randuri.slice(1)))
  ok((r.rows?.[0]?.p?.disparute || []).map(x => x.cheie).join() === 'T1S1', 'fără S1 în sursă: dispare DOAR T1S1 (nu SA1 / SW1 / SR1)', r.rows?.[0]?.p?.disparute)
  await db.close()
}
console.log('3d. normalizatorul v3.1 (20270125a, după 20270124a): sudurile de pe traversarea de drum „TD14” sunt ALTE suduri decât cele de pe traseu cu același număr')
{
  // ordinea producției: 20270120a (v2) → 20270117a → 20270124a (v3) → 20270125a (v3.1, corpul copiat din migrare + ștampilele recalculate, ca acolo)
  const MIG25 = citeste('supabase/migrations/20270125a_izometrie_cod_sudura_v31.sql')
  const capV31 = 'CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza('
  const NORM_V31 = MIG25.slice(MIG25.indexOf(capV31), MIG25.indexOf('END $f$;', MIG25.indexOf(capV31)) + 'END $f$;'.length)
  const db = await bazaNoua()
  await db.exec(`${NORM_V2} ${RESTAMP}`)
  const a = await livreaza(db, MIG)
  ok(a.ok, '20270117a se aplică pe v2 (înaintea lui 20270124a / 20270125a)' + (a.ok ? '' : ': ' + a.eroare))
  await db.exec(`${NORM_V31} ${RESTAMP}`)
  ok(md5(corp(NORM_V31, capV31)) === md5(corp(MIG25, capV31)) && JSON.stringify((await q(db, 'SELECT public.fn_sud_cod_normalizeaza($1, 1) AS n', ['TR1 TD14 SW1']))[0].n?.cheie) === '"T1S1#SW@TD14"'
    && JSON.stringify((await q(db, 'SELECT public.fn_izo_porti_lipsa() AS p'))[0].p) === '[]', 'normalizatorul v3.1 instalat (corpul 20270125a), porțile verzi')
  // cazul real Lot 1 (pe T1 aici): SW1 / SW2 pe traseu și SW1 / SW2 pe traversarea TD14, plus S5 pe traversare (seria S) și o remediere numerotată
  const PV31 = payload('fv31', 'T1', [rand(1, 'GAZPET TR1 SW1', null), rand(2, 'GAZPET TR1 TD14 SW1', null), rand(3, 'TR1 SW2', null), rand(4, 'TR1 TD14 SW2', null),
    rand(5, 'TR1 TD14 S5', null), rand(6, 'TR1 TD14 SW3R2', null)])
  let r = await plan(db, 'MPA', PA, TA1, PV31)
  const v = r.rows?.[0]?.p
  ok(v?.aplicabil === true && v.randuri.map(x => `${x.cheie}:${x.nr}:${x.sufix}:${x.remediere}:${x.operatie}`).join(',')
    === 'T1S1#SW:1:#SW:0:adaugata,T1S1#SW@TD14:1:#SW@TD14:0:adaugata,T1S2#SW:2:#SW:0:adaugata,T1S2#SW@TD14:2:#SW@TD14:0:adaugata,T1S5@TD14:5:@TD14:0:adaugata,T1S3#SW@TD14:3:#SW@TD14:2:adaugata',
  'planul v3.1: SW1 / SW2 de pe traseu și de pe TD14 = patru suduri (fără „indicativ_dublat”), TD14 S5 distinctă, TD14 SW3R2 = remedierea 2', v && (v.randuri || []).map(x => [x.cheie, x.sufix, x.remediere]))
  r = await aplicaRpc(db, 'MPA', PA, TA1, 'imp-v31', PV31, 'traversare v3.1')
  ok(!r.code && r.rows[0].r.numar.adaugate === 6, 'aplicarea v3.1: 6 suduri adăugate' + (r.code ? ': ' + r.message : ''))
  r = await q(db, `SELECT string_agg(s.nr || ':' || s.sufix, ',' ORDER BY s.nr, s.sufix) AS l FROM public.izo_suduri s WHERE s.tronson_id = ${TA1} AND s.stare <> 'anulata' AND public.fn_izo_sudura_sursa(s.sursa) = 'dosar'`)
  ok(r[0]?.l === '1:#SW,1:#SW@TD14,2:#SW,2:#SW@TD14,3:#SW@TD14,5:@TD14', 'izo_suduri: (nr, sufix) distincte traseu / traversare, unicitatea (proiect, tronson, nr, sufix) le ține separat: ' + r[0]?.l)
  // reimportul aceleiași surse = nimic schimbat, nimic „dispărut” (cheia T + tronson + S + nr + sufix refăcută de plan = cheia normalizatorului)
  r = await plan(db, 'MPA', PA, TA1, PV31)
  ok(r.rows?.[0]?.p?.numar?.neschimbate === 6 && r.rows[0].p.numar.disparute === 0, 'reimportul: 6 neschimbate, 0 dispărute', r.rows?.[0]?.p?.numar)
  // TD14 SW1 dispare din sursă → doar ea e „dispărută”, nu și SW1 de pe traseu
  r = await plan(db, 'MPA', PA, TA1, payload('fv31b', 'T1', PV31.randuri.filter(x => x.indicativ !== 'GAZPET TR1 TD14 SW1')))
  ok((r.rows?.[0]?.p?.disparute || []).map(x => x.cheie).join() === 'T1S1#SW@TD14', 'fără TD14 SW1 în sursă: dispare DOAR T1S1#SW@TD14 (nu SW1 de pe traseu)', r.rows?.[0]?.p?.disparute)
  // TD fără număr = rând refuzat cu motivul lui (blocant), nu ghicit
  r = await plan(db, 'MPA', PA, TA1, payload('fv31c', 'T1', [rand(1, 'TR1 TD SW9', null), rand(2, 'T1S1', null)]))
  ok(r.rows?.[0]?.p?.aplicabil === false && JSON.stringify(r.rows[0].p.blocante || []).includes('td_fara_numar'), 'TD fără număr: planul nu e aplicabil, motivul td_fara_numar apare', r.rows?.[0]?.p?.blocante)
  await db.close()
}
console.log('3e. normalizatorul v3.2 (20270132a, după 20270125a): sudurile suplimentare „/k” sunt ALTE suduri decât sudura de bază cu același număr')
{
  // ordinea producției: 20270120a (v2) → 20270117a → … → 20270132a (v3.2, corpul copiat din migrare + ștampilele recalculate, ca acolo)
  const MIG32 = citeste('supabase/migrations/20270132a_izometrie_cod_sudura_v32.sql')
  const REV32 = citeste('supabase/revenire/20270132a_izometrie_cod_sudura_v32_ROLLBACK.sql')
  const capV32 = 'CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza('
  const NORM_V32 = MIG32.slice(MIG32.indexOf(capV32), MIG32.indexOf('END $f$;', MIG32.indexOf(capV32)) + 'END $f$;'.length)
  const db = await bazaNoua()
  await db.exec(`${NORM_V2} ${RESTAMP}`)
  const a = await livreaza(db, MIG)
  ok(a.ok, '20270117a se aplică pe v2 (înaintea lui 20270124a / 20270125a / 20270132a)' + (a.ok ? '' : ': ' + a.eroare))
  await db.exec(`${NORM_V32} ${RESTAMP}`)
  ok(md5(corp(NORM_V32, capV32)) === md5(corp(MIG32, capV32)) && JSON.stringify((await q(db, 'SELECT public.fn_sud_cod_normalizeaza($1, 1) AS n', ['T1SW65/2']))[0].n?.cheie) === '"T1S65#SW/2"'
    && JSON.stringify((await q(db, 'SELECT public.fn_izo_porti_lipsa() AS p'))[0].p) === '[]', 'normalizatorul v3.2 instalat (corpul 20270132a), porțile verzi')
  // cazul real Lot 1 (pe T1 aici): SW65 de bază, SW65/2 și SW61/3 suplimentare, SW65/2 pe traversarea TD14, S65/2 pe seria S, o remediere numerotată pe „/k”
  const PV32 = payload('fv32', 'T1', [rand(1, 'GAZPET TR1 SW65', null), rand(2, 'GAZPET TR1 SW 65/2', null), rand(3, 'T1SW61/3', null), rand(4, 'TR1 TD14 SW65/2', null),
    rand(5, 'T1S65/2', null), rand(6, 'T1SW64/2R2', null)])
  let r = await plan(db, 'MPA', PA, TA1, PV32)
  const v = r.rows?.[0]?.p
  ok(v?.aplicabil === true && v.randuri.map(x => `${x.cheie}:${x.nr}:${x.sufix}:${x.remediere}:${x.operatie}`).join(',')
    === 'T1S65#SW:65:#SW:0:adaugata,T1S65#SW/2:65:#SW/2:0:adaugata,T1S61#SW/3:61:#SW/3:0:adaugata,T1S65#SW@TD14/2:65:#SW@TD14/2:0:adaugata,T1S65/2:65:/2:0:adaugata,T1S64#SW/2:64:#SW/2:2:adaugata',
  'planul v3.2: SW65 și SW65/2 = două suduri (fără „indicativ_dublat”), SW61/3, TD14 SW65/2 și S65/2 distincte, SW64/2R2 = remedierea 2', v && (v.randuri || []).map(x => [x.cheie, x.sufix, x.remediere]))
  r = await aplicaRpc(db, 'MPA', PA, TA1, 'imp-v32', PV32, 'suplimentare v3.2')
  ok(!r.code && r.rows[0].r.numar.adaugate === 6, 'aplicarea v3.2: 6 suduri adăugate' + (r.code ? ': ' + r.message : ''))
  r = await q(db, `SELECT string_agg(s.nr || ':' || s.sufix, ',' ORDER BY s.nr, s.sufix) AS l FROM public.izo_suduri s WHERE s.tronson_id = ${TA1} AND s.stare <> 'anulata' AND public.fn_izo_sudura_sursa(s.sursa) = 'dosar'`)
  ok(r[0]?.l === '61:#SW/3,64:#SW/2,65:#SW,65:#SW/2,65:#SW@TD14/2,65:/2', 'izo_suduri: (nr, sufix) distincte bază / „/k” / traversare, unicitatea le ține separat: ' + r[0]?.l)
  // reimportul aceleiași surse = nimic schimbat, nimic „dispărut”
  r = await plan(db, 'MPA', PA, TA1, PV32)
  ok(r.rows?.[0]?.p?.numar?.neschimbate === 6 && r.rows[0].p.numar.disparute === 0, 'reimportul: 6 neschimbate, 0 dispărute', r.rows?.[0]?.p?.numar)
  // SW65/2 dispare din sursă → doar ea e „dispărută”, nu și SW65 de bază
  r = await plan(db, 'MPA', PA, TA1, payload('fv32b', 'T1', PV32.randuri.filter(x => x.indicativ !== 'GAZPET TR1 SW 65/2')))
  ok((r.rows?.[0]?.p?.disparute || []).map(x => x.cheie).join() === 'T1S65#SW/2', 'fără SW65/2 în sursă: dispare DOAR T1S65#SW/2 (nu SW65 de bază)', r.rows?.[0]?.p?.disparute)
  // „/0” = rând refuzat cu motivul lui (blocant), nu ghicit
  r = await plan(db, 'MPA', PA, TA1, payload('fv32c', 'T1', [rand(1, 'T1SW65/0', null), rand(2, 'T1S1', null)]))
  ok(r.rows?.[0]?.p?.aplicabil === false && JSON.stringify(r.rows[0].p.blocante || []).includes('suplimentara_numar'), '„/0”: planul nu e aplicabil, motivul suplimentara_numar apare', r.rows?.[0]?.p?.blocante)
  // revenirea 20270132a numără sudurile Izometrie cu „/k” (neanulate) cu EXACT regexul ei: cele 5 (SW65/2, SW61/3, TD14 SW65/2, S65/2 și SW64/2, a cărei
  // remediere e pe aceeași cheie „/k”), nu și SW65 de bază
  const reK = (REV32.match(/FROM public\.izo_suduri s WHERE s\.stare <> 'anulata' AND s\.sufix ~ '([^']+)'/) || [])[1]
  r = reK ? await q(db, `SELECT count(*)::int AS n FROM public.izo_suduri s WHERE s.tronson_id = ${TA1} AND s.stare <> 'anulata' AND s.sufix ~ $1`, [reK]) : [{ n: -1 }]
  ok(reK === '^(#S[AWR])?(@TD[0-9]+)?/[0-9]' && r[0]?.n === 5, `revenirea 20270132a vede cele 5 suduri Izometrie cu „/k” (regexul ei: ${reK})`, r)
  await db.close()
}

console.log('4. revenirea: aplicare → revenire → reaplicare; refuzurile revenirii (nimic schimbat)')
{
  const db = await bazaNoua()
  const s0 = await stare(db)
  ok((await livreaza(db, MIG)).ok, 'aplicare pentru revenire')
  const s1 = await stare(db)
  for (const [n, o] of [['cu plafonul 15000', { plafon: 15000 }], ['cu marcajul migrării', { nume: NUME }], ['fără marcaj', { marcaj: false }], ['fără plafon', { plafon: null, marcajPlafon: null }]]) {
    const v = await revino(db, REV, o)
    ok(!v.ok && JSON.stringify(await stare(db)) === JSON.stringify(s1), `revenirea ${n} = refuz, nimic schimbat (${(v.eroare || 'APLICAT').slice(0, 90)})`)
  }
  const v = await revino(db)
  ok(v.ok && JSON.stringify(await stare(db)) === JSON.stringify(s0), 'revenirea: starea EXACTĂ dinaintea migrării (obiecte, coloane, drepturi, politici, trigger-e)' + (v.ok ? '' : ': ' + v.eroare))
  const v2 = await revino(db)
  ok(!v2.ok && /starea nu e cea pusa de migrare/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok && (await verifica(db)).length === 0, 're-aplicarea după revenire + verificările de comportament' + (a2.ok ? '' : ': ' + a2.eroare))
  await db.close()
}
for (const [nume, pregatire, re] of [
  ['un import aplicat (suduri dosar + istoric)', async db => aplicaRpc(db, 'MPA', PA, TA1, 'imp-r', P1, 'inainte de revenire'), /exista \d+ randuri din importul din dosar/],
  // (după o schimbare amprentată de stub-urile porților, reștampilarea face refuzul să fie al gărzii proprii a revenirii; porțile roșii au scenariul lor)
  ['o funcție a migrării lipsă', async db => db.exec(`DROP FUNCTION public.fn_izo_dosar_blocheaza(bigint, bigint); ${RESTAMP}`), /starea nu e cea pusa de migrare/],
  ['un tabel izo_dosar_ în plus', async db => db.exec('CREATE TABLE public.izo_dosar_zz (id int)'), /starea nu e cea pusa de migrare/],
  ['o funcție fn_izo_dosar_ în plus', async db => db.exec(`CREATE FUNCTION public.fn_izo_dosar_zz() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$; ${RESTAMP}`), /starea nu e cea pusa de migrare/],
  ['trigger-ul a1 lipsă', async db => db.exec(`DROP TRIGGER a1_izo_suduri_dosar ON public.izo_suduri; ${RESTAMP}`), /starea nu e cea pusa de migrare/],
  ['politica scriitorului lipsă', async db => db.exec(`DROP POLICY izo_montaj_suduri_ins ON public.izo_suduri; ${RESTAMP}`), /starea nu e cea pusa de migrare/],
  ['o politică izo_dosar_ în plus', async db => db.exec(`CREATE POLICY izo_dosar_zz ON public.izo_dosar_istoric FOR SELECT TO authenticated USING (false); ${RESTAMP}`), /starea nu e cea pusa de migrare/],
  ['aplicarea cu alt proprietar', async db => db.exec(`ALTER FUNCTION public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text) OWNER TO postgres; ${RESTAMP}`), /starea nu e cea pusa de migrare/],
  ['garda E4b schimbată între timp', async db => db.exec(`CREATE OR REPLACE FUNCTION public.fn_izo_suduri_garda() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$ BEGIN RETURN NEW; END $f$; ${RESTAMP}`), /garda E4b nu e cea revizuita/],
  ['o vedere străină peste fn_izo_sudura_sursa', async db => db.exec('CREATE VIEW public.v_zz AS SELECT public.fn_izo_sudura_sursa(sursa) AS s FROM public.izo_suduri'), /un obiect strain depinde/],
  ['un import inserat administrativ (fără suduri)', async db => db.exec(`INSERT INTO public.izo_dosar_importuri (proiect_id, tronson_id, import_id, format, fisier, foaie, fisier_sha256, payload_sha256, amprenta_plan, motiv, n_randuri, creat_de) VALUES (${PA}, ${TA1}, 'adm-1', 'centralizator_dwg', 'f', 's', '${'a'.repeat(64)}', '${'b'.repeat(64)}', '${'c'.repeat(64)}', 'fixtura', 1, '${U.OWNER}')`), /exista 1 randuri din importul din dosar/],
  ['porțile Izometrie roșii', async db => db.exec(`CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e4b}'::text[] $f$`), /portile Izometrie nu sunt verzi inainte/],
]) {
  const db = await bazaNoua()
  await livreaza(db, MIG)
  await pregatire(db)
  const s = await stare(db)
  const v = await revino(db)
  ok(!v.ok && re.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `revenirea refuză (${nume}), nimic schimbat: ${(v.eroare || 'APLICAT').slice(0, 110)}`)
  await db.close()
}

console.log('5. mutanți')
const FARA_POST = t => { const a = t.indexOf('DO $post$'), b = t.indexOf('END $post$;') + 'END $post$;'.length; return t.slice(0, a) + "DO $post$ BEGIN RAISE NOTICE 'postconditii scoase (mutant)'; END $post$;" + t.slice(b) }
ok(MIG.split('DO $post$').length === 2 && MIG.indexOf('END $post$;') > MIG.indexOf('DO $post$'), 'blocul $post$ se găsește o singură dată')
const comport = async text => {
  const db = await bazaNoua()
  try {
    const a = await livreaza(db, text)
    if (!a.ok) return ['aplicare: ' + a.eroare.slice(0, 160)]
    return await verifica(db)
  } finally { await db.close() }
}
{
  const ab = await comport(FARA_POST(MIG))
  ok(ab.length === 0, `martor: originalul fără postcondiții trece toate verificările (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
}
const MUTANTI = [
  ['M1 DEFAULT \'teren\' pe sursa (garda E4b compară imaginea exactă: fluxul de teren ar fi refuzat)',
    [["  ADD COLUMN sursa text CONSTRAINT izo_suduri_sursa_ck CHECK (sursa IS NULL OR sursa = 'dosar'),", "  ADD COLUMN sursa text DEFAULT 'teren' CONSTRAINT izo_suduri_sursa_ck CHECK (sursa IN ('teren', 'dosar')),"]]],
  ['M2 planul fără dreptul MP-ului (fn_sud_drept)',
    [["  IF public.fn_sud_drept(p_proiect, 'scriere') IS NOT TRUE THEN RAISE EXCEPTION 'izo_dosar: doar managerul de proiect importa suduri din dosar' USING ERRCODE = '42501'; END IF;\n", '']]],
  ['M3 validarea 1 (tronsonul din fișier) scoasă', [['  ELSIF v_tnr IS NOT NULL AND v_ttext <> v_tnr THEN\n', '  ELSIF false THEN\n']]],
  ['M4 fără dedup pe identitate (T1S5 și T1S5R)', [['    IF v_cheie = ANY (v_chei) THEN\n', '    IF false THEN\n']]],
  // remedierea numerotată (v1.3): fără gardă, „T1S300R2” ar intra ca identitate fantomă pe normalizatorul v1; numărul se ia DOAR din normalizator / din „R”
  ['M34 garda remedierii numerotate scoasă (R2 = altă sudură pe normalizatorul v1)', [["    IF NOT (v_n ? 'remediere') AND v_suf ~ 'R[0-9]$' THEN\n", '    IF false THEN\n']]],
  ['M35 numărul remedierii mereu 0 în plan („R” n-ar mai fi remediere 1; CHECK-ul ar refuza scrierea)', [["      'refacuta', v_ref, 'remediere', v_rem, 'serie', v_serie,", "      'refacuta', v_ref, 'remediere', 0, 'serie', v_serie,"]]],
  ['M5 a1: o sudură dosar modificată de editorul de teren acceptată',
    [["    IF public.fn_izo_sudura_sursa(OLD.sursa) = 'dosar' AND current_user <> 'izo_montaj_writer' THEN\n      RAISE EXCEPTION 'izo_dosar: sudura din dosar se modifica doar prin importul din dosar' USING ERRCODE = '42501';\n    END IF;\n", '']]],
  ['M6 a1: sudura de teren inserată de orice rol scriitor', [["      IF current_user <> 'izo_teren_editor' OR NEW.dosar_import_id IS NOT NULL THEN\n", '      IF NEW.dosar_import_id IS NOT NULL THEN\n']]],
  // un singur km pe sudură (r2): toleranța e constanta c_km_toleranta_m, comparată strict (1,00 m = ok, 1,01 m = avertisment)
  ['M30 toleranța km lărgită la 2 m (1,01 m n-ar mai fi raportat)', [['  c_km_toleranta_m CONSTANT numeric := 1.00;', '  c_km_toleranta_m CONSTANT numeric := 2.00;']]],
  ['M31 toleranța km închisă (1,00 m ar fi raportat)', [['        IF v_km IS NOT NULL AND v_poz_km IS NOT NULL AND abs(v_km - v_poz_km) > c_km_toleranta_m THEN', '        IF v_km IS NOT NULL AND v_poz_km IS NOT NULL AND abs(v_km - v_poz_km) >= c_km_toleranta_m THEN']]],
  ['M32 comparația km scoasă (diferența față de pachet trece neraportată)', [['        IF v_km IS NOT NULL AND v_poz_km IS NOT NULL AND abs(v_km - v_poz_km) > c_km_toleranta_m THEN', '        IF false THEN']]],
  ['M33 poz_km_m luat de la orice țeavă cu seria (și de pe alt tronson), nu de la cea legată', [["      SELECT count(*), min(t.id), min(t.sudura_cod), min(t.poz_km_m) INTO v_tn, v_teava, v_tcod_pachet, v_poz_km", "      SELECT count(*), min(t.id), min(t.sudura_cod), (SELECT max(t3.poz_km_m) FROM public.executie_tevi t3 WHERE upper(regexp_replace(t3.serie_unica, '[[:space:]._/-]', '', 'g')) = v_canon) INTO v_tn, v_teava, v_tcod_pachet, v_poz_km"]]],
  ['M7 idempotența fără compararea conținutului (altă sursă pe aceeași cheie trece ca duplicat)', [['    IF v_exist.tronson_id = p_tronson AND v_exist.payload_sha256 = v_sha AND v_exist.motiv = btrim(p_motiv) AND v_exist.amprenta_plan = p_amprenta THEN\n', '    IF v_exist.tronson_id = p_tronson AND v_exist.motiv = btrim(p_motiv) AND v_exist.amprenta_plan = p_amprenta THEN\n']]],
  ['M22 identitatea cererii fără tronson (aceeași cheie pe alt tronson = „duplicat”)', [['    IF v_exist.tronson_id = p_tronson AND v_exist.payload_sha256 = v_sha AND v_exist.motiv = btrim(p_motiv) AND v_exist.amprenta_plan = p_amprenta THEN\n', '    IF v_exist.payload_sha256 = v_sha AND v_exist.motiv = btrim(p_motiv) AND v_exist.amprenta_plan = p_amprenta THEN\n']]],
  ['M23 identitatea cererii fără motiv (motivul schimbat la retry ignorat)', [['    IF v_exist.tronson_id = p_tronson AND v_exist.payload_sha256 = v_sha AND v_exist.motiv = btrim(p_motiv) AND v_exist.amprenta_plan = p_amprenta THEN\n', '    IF v_exist.tronson_id = p_tronson AND v_exist.payload_sha256 = v_sha AND v_exist.amprenta_plan = p_amprenta THEN\n']]],
  ['M24 confirmarea veche acceptată (amprenta previzualizării necomparată)', [["  IF v_plan->>'amprenta' IS DISTINCT FROM p_amprenta THEN\n", '  IF false THEN\n']]],
  ['M25 amprenta planului fără starea sudurilor (doar conținutul: o scriere de teren / alt import nu o schimbă)', [["  RETURN v_rez || jsonb_build_object('amprenta', encode(sha256(convert_to(v_rez::text || '|' || v_stare::text, 'UTF8')), 'hex'));", "  RETURN v_rez || jsonb_build_object('amprenta', encode(sha256(convert_to(p_payload::text, 'UTF8')), 'hex'));"]]],
  ['M26 sursa = doar fișierul (a doua foaie a registrului refuzată)', [["   WHERE i.proiect_id = p_proiect AND i.fisier_sha256 = p_payload->>'fisier_sha256' AND i.foaie = btrim(p_payload->>'foaie') AND i.stare = 'aplicat';", "   WHERE i.proiect_id = p_proiect AND i.fisier_sha256 = p_payload->>'fisier_sha256' AND i.stare = 'aplicat';"],
    ['CREATE UNIQUE INDEX izo_dosar_importuri_sursa_uq ON public.izo_dosar_importuri (proiect_id, fisier_sha256, foaie) WHERE stare = \'aplicat\';', 'CREATE UNIQUE INDEX izo_dosar_importuri_sursa_uq ON public.izo_dosar_importuri (proiect_id, fisier_sha256) WHERE stare = \'aplicat\';']]],
  ['M27 rand 0 acceptat de plan (pică abia la CHECK-ul scrierii)', [["(r->>'rand') !~ '^([1-9][0-9]{0,5}|1000000)$'", "(r->>'rand') !~ '^[0-9]{1,7}$'"]]],
  ['M29 diff-ul ignoră cod_pachet (reconcilierea afișată ≠ cea persistată)', [["        CASE WHEN v_existent.cod_pachet IS DISTINCT FROM v_cod_pachet THEN 'cod_pachet' END]) c WHERE c IS NOT NULL);", '        NULL]) c WHERE c IS NOT NULL);']]],
  ['M8 aceeași sursă acceptată (mesajul contract sursa_deja_importata)', [["  IF v_id IS NOT NULL THEN RAISE EXCEPTION 'izo_dosar: sursa_deja_importata:%', v_id USING ERRCODE = '23505'; END IF;\n", '']]],
  ['M9 identitatea unei suduri de teren active nu mai blochează', [["                 AND s.stare <> 'anulata' AND public.fn_izo_sudura_sursa(s.sursa) = 'teren') THEN\n      v_bloc := v_bloc || jsonb_build_object('cod', 'exista_din_teren'", "                 AND false) THEN\n      v_bloc := v_bloc || jsonb_build_object('cod', 'exista_din_teren'"]]],
  ['M10 limita racordurilor scoasă (foaia altui tronson trece)', [['  IF v_rac > 2 THEN\n', '  IF false THEN\n']]],
  ['M11 dispărutele nu se calculează', [["     AND NOT (('T' || v_tnr || 'S' || s.nr || s.sufix) = ANY (v_chei));", '     AND false;']]],
  ['M12 diff-ul ignoră poansonul', [["        CASE WHEN v_existent.poanson IS DISTINCT FROM v_poanson THEN 'poanson' END,\n", '']]],
  ['M13 sudurile dosar scrise ca „declarata” (RPC-urile de teren le-ar putea anula)', [["'nr', (r->>'nr')::integer, 'sufix', r->>'sufix', 'tip_sudura', 'linie', 'stare', 'aprobata',", "'nr', (r->>'nr')::integer, 'sufix', r->>'sufix', 'tip_sudura', 'linie', 'stare', 'declarata',"]]],
  ['M14 km cu mai mult de 2 zecimale acceptat (rotunjire tăcută)', [['    IF v_km IS NOT NULL AND (v_km < 0 OR v_km > 10000000 OR v_km <> round(v_km, 2)) THEN', '    IF v_km IS NOT NULL AND (v_km < 0 OR v_km > 10000000) THEN']]],
  ['M15 motivul nu mai e obligatoriu', [["  IF length(btrim(coalesce(p_motiv, ''))) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'izo_dosar: motivul importului e obligatoriu (3..500)' USING ERRCODE = '22023'; END IF;\n", "  p_motiv := coalesce(nullif(btrim(p_motiv), ''), 'fara motiv');\n"]]],
  ['M16 tipurile rândurilor nu se verifică (coerciție tăcută)', [["    IF jsonb_typeof(r) <> 'object' OR jsonb_typeof(r->'rand') IS DISTINCT FROM 'number' OR (r->>'rand') !~ '^([1-9][0-9]{0,5}|1000000)$'\n", "    IF false AND (jsonb_typeof(r) <> 'object' OR jsonb_typeof(r->'rand') IS DISTINCT FROM 'number' OR (r->>'rand') !~ '^([1-9][0-9]{0,5}|1000000)$'\n"],
    ["       OR (jsonb_typeof(r->'data_sudura') = 'string' AND (r->>'data_sudura') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') THEN\n", "       OR (jsonb_typeof(r->'data_sudura') = 'string' AND (r->>'data_sudura') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')) THEN\n"]]],
  ['M17 aplicarea cu blocante continuă', [["  IF (v_plan->>'aplicabil')::boolean IS NOT TRUE THEN\n", '  IF false THEN\n']]],
  ['M18 reconcilierea nu preferă același tronson (seria dublată devine ambiguă)',
    [["         AND (k.tronson_id = p_tronson OR NOT EXISTS (SELECT 1 FROM public.executie_tevi t2 JOIN public.executie_pachete_lansare k2 ON k2.id = t2.pachet_id\n                                                        WHERE k2.proiect_id = p_proiect AND k2.tronson_id = p_tronson AND t2.serie_unica IS NOT NULL\n                                                          AND upper(regexp_replace(t2.serie_unica, '[[:space:]._/-]', '', 'g')) = v_canon));", ';']]],
  ['M19 istoricul primește la modificare imaginea sudurii de DUPĂ în loc de cea dinainte', [["      VALUES (v_imp, v_s.id, 'modificata', jsonb_build_object('sudura', to_jsonb(v_s), 'dosar', to_jsonb(v_d)), jsonb_build_object('sudura', to_jsonb(v_n), 'dosar', to_jsonb(v_d2)), btrim(p_motiv));", "      VALUES (v_imp, v_s.id, 'modificata', jsonb_build_object('sudura', to_jsonb(v_n), 'dosar', to_jsonb(v_d)), jsonb_build_object('sudura', to_jsonb(v_n), 'dosar', to_jsonb(v_d2)), btrim(p_motiv));"]]],
  ['M28 istoricul primește la modificare proveniența de DUPĂ în loc de cea dinainte (schimbarea doar de șarjă n-ar mai avea perechea)', [["      VALUES (v_imp, v_s.id, 'modificata', jsonb_build_object('sudura', to_jsonb(v_s), 'dosar', to_jsonb(v_d)), jsonb_build_object('sudura', to_jsonb(v_n), 'dosar', to_jsonb(v_d2)), btrim(p_motiv));", "      VALUES (v_imp, v_s.id, 'modificata', jsonb_build_object('sudura', to_jsonb(v_s), 'dosar', to_jsonb(v_d2)), jsonb_build_object('sudura', to_jsonb(v_n), 'dosar', to_jsonb(v_d2)), btrim(p_motiv));"]]],
  ['M20 dispărutele nu se anulează (doar istoric)', [["    UPDATE public.izo_suduri SET stare = v_n.stare, dosar_import_id = v_n.dosar_import_id, server_ver = v_n.server_ver WHERE id = v_s.id RETURNING * INTO STRICT v_n;", "    UPDATE public.izo_suduri SET dosar_import_id = v_n.dosar_import_id, server_ver = v_n.server_ver WHERE id = v_s.id RETURNING * INTO STRICT v_n;"],
    ["    v_n := v_s; v_n.stare := 'anulata'; v_n.dosar_import_id := v_imp; v_n.server_ver := nextval('public.izo_server_ver_seq');", "    v_n := v_s; v_n.dosar_import_id := v_imp; v_n.server_ver := nextval('public.izo_server_ver_seq');"]]],
  ['M21 citirea tabelelor noi pentru orice cont logat', [["CREATE POLICY izo_dosar_importuri_api_sel ON public.izo_dosar_importuri FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND public.fn_izo_citire(proiect_id));", "CREATE POLICY izo_dosar_importuri_api_sel ON public.izo_dosar_importuri FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);"]]],
]
for (const [nume, inl] of MUTANTI) {
  let ab
  try { ab = await comport(FARA_POST(aplica(MIG, inl))) } catch (e) { ab = ['excepție: ' + e.message] }
  ok(ab.length > 0 && !/^aplicare: |^excepție: /.test(ab[0]), `${nume} pică comportamental (${(ab[0] || 'NU a picat').slice(0, 160)})`)
}
console.log('   comportamentali pe normalizatorul v2 (vizibili doar când remedierea are număr ≥ 2)')
const comportV2 = async text => {
  const db = await bazaNoua()
  try {
    const a = await livreaza(db, text)
    if (!a.ok) return ['aplicare: ' + a.eroare.slice(0, 160)]
    return await verificaRemediereV2(db, { instaleaza: true })
  } finally { await db.close() }
}
for (const [nume, inl] of [
  ['M36 diff-ul ignoră numărul remedierii (R2 → R3 ar fi „neschimbata”)', [["        CASE WHEN v_existent.remediere IS DISTINCT FROM v_rem THEN 'remediere' END,\n", '']]],
  ['M37 numărul remedierii luat din „R” simplu, nu din normalizator (R2 ar fi scris ca 1)', [["    v_rem := CASE WHEN v_n ? 'remediere' THEN (v_n->>'remediere')::integer ELSE CASE WHEN v_ref THEN 1 ELSE 0 END END;", '    v_rem := CASE WHEN v_ref THEN 1 ELSE 0 END;']]],
  ['M38 proveniența nu actualizează numărul la reimport', [['             remediere = (r->>\'remediere\')::smallint, serie_teava = r->>\'serie\',', '             serie_teava = r->>\'serie\',']]],
]) {
  let ab
  try { ab = await comportV2(FARA_POST(aplica(MIG, inl))) } catch (e) { ab = ['excepție: ' + e.message] }
  ok(ab.length > 0 && !/^aplicare: |^excepție: /.test(ab[0]), `${nume} pică comportamental pe v2 (${(ab[0] || 'NU a picat').slice(0, 160)})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [nume, inl, re] of [
  ['S1 fără REVOKE pe tabelele noi (ALL implicit rămâne)', [['REVOKE ALL ON public.izo_dosar_importuri, public.izo_dosar_suduri, public.izo_dosar_istoric FROM PUBLIC, anon, authenticated, service_role;\n', '']], /drepturile tabelelor izo_dosar_/],
  ['S2 RLS oprit pe istoric', [['ALTER TABLE public.izo_dosar_istoric ENABLE ROW LEVEL SECURITY;\n', '']], /drepturile tabelelor izo_dosar_: izo_dosar_istoric/],
  ['S3 EXECUTE pentru anon pe plan', [['GRANT EXECUTE ON FUNCTION public.fn_izo_dosar_plan(bigint, bigint, jsonb) TO authenticated, izo_montaj_writer;', 'GRANT EXECUTE ON FUNCTION public.fn_izo_dosar_plan(bigint, bigint, jsonb) TO authenticated, izo_montaj_writer, anon;']], /functiile fn_izo_dosar_ \/ fn_izo_sudura_sursa: fn_izo_dosar_plan/],
  ['S4 aplicarea rămasă a lui postgres (fără ALTER OWNER)', [['ALTER FUNCTION public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text) OWNER TO izo_montaj_writer;\n', '']], /functiile fn_izo_dosar_ \/ fn_izo_sudura_sursa: fn_izo_dosar_aplica/],
  // politicile se compară EXACT (Jakarinos r1 P2): o condiție lărgită, un rol în plus, alt tabel sau o politică lipsă pică în postcondiție
  ['S11 politica api_sel lărgită cu „OR true” (numele funcției rămâne în text)', [['CREATE POLICY izo_dosar_importuri_api_sel ON public.izo_dosar_importuri FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND public.fn_izo_citire(proiect_id));', 'CREATE POLICY izo_dosar_importuri_api_sel ON public.izo_dosar_importuri FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND (public.fn_izo_citire(proiect_id) OR true));']], /politicile izo_dosar_ \/ izo_montaj_suduri_ins nu sunt exact cele asteptate: .*izo_dosar_importuri_api_sel/],
  ['S12 politica de INSERT a scriitorului fără condiția sursei (textul fn_izo_sudura_sursa rămâne doar în comentariu)', [["CREATE POLICY izo_montaj_suduri_ins ON public.izo_suduri FOR INSERT TO izo_montaj_writer WITH CHECK (proiect_id IS NOT NULL AND public.fn_izo_sudura_sursa(sursa) = 'dosar');", "CREATE POLICY izo_montaj_suduri_ins ON public.izo_suduri FOR INSERT TO izo_montaj_writer WITH CHECK (proiect_id IS NOT NULL); -- fn_izo_sudura_sursa"]], /nu sunt exact cele asteptate: .*izo_montaj_suduri_ins/],
  ['S13 politica api_sel a istoricului și pentru anon', [['CREATE POLICY izo_dosar_istoric_api_sel ON public.izo_dosar_istoric FOR SELECT TO authenticated\n', 'CREATE POLICY izo_dosar_istoric_api_sel ON public.izo_dosar_istoric FOR SELECT TO authenticated, anon\n']], /nu sunt exact cele asteptate: .*izo_dosar_istoric_api_sel/],
  ['S14 politica writer_upd a importurilor fără WITH CHECK', [['CREATE POLICY izo_dosar_importuri_writer_upd ON public.izo_dosar_importuri FOR UPDATE TO izo_montaj_writer USING (proiect_id IS NOT NULL) WITH CHECK (proiect_id IS NOT NULL);', 'CREATE POLICY izo_dosar_importuri_writer_upd ON public.izo_dosar_importuri FOR UPDATE TO izo_montaj_writer USING (proiect_id IS NOT NULL);']], /nu sunt exact cele asteptate: .*izo_dosar_importuri_writer_upd/],
  ['S15 indexul sursei fără foaie', [['CREATE UNIQUE INDEX izo_dosar_importuri_sursa_uq ON public.izo_dosar_importuri (proiect_id, fisier_sha256, foaie) WHERE stare = \'aplicat\';', 'CREATE UNIQUE INDEX izo_dosar_importuri_sursa_uq ON public.izo_dosar_importuri (proiect_id, fisier_sha256) WHERE stare = \'aplicat\';']], /indexul sursei importului/],
  ['S5 trigger-ul a1 fără ENABLE ALWAYS', [['ALTER TABLE public.izo_suduri ENABLE ALWAYS TRIGGER a1_izo_suduri_dosar;\n', '']], /izo_suduri \(coloane \/ constrangeri \/ trigger/],
  ['S6 CREATE pe schema public rămas la scriitor', [['REVOKE CREATE ON SCHEMA public FROM izo_montaj_writer;\n', '']], /CREATE pe schema public a ramas/],
  ['S7 secvențele noi cu drepturi pentru clienți', [['REVOKE ALL ON SEQUENCE public.izo_dosar_importuri_id_seq, public.izo_dosar_suduri_id_seq, public.izo_dosar_istoric_id_seq FROM PUBLIC, anon, authenticated, service_role;\n', '']], /secventele izo_dosar_/],
  // r8 → r9 (clona 176, 30.11.2026): GRANT USAGE pe secvențele noi pentru scriitor = poarta E4 roșie; postcondiția secvențelor îl prinde întâi (S21), iar fără ea
  // îl prinde poarta reprodusă în schelet, cu EXACT mesajul de pe clonă (S22) — stub-ul vechi l-ar fi lăsat să treacă
  ['S21 USAGE pe secvențele noi pentru scriitor (textul r8)', [['GRANT SELECT, INSERT ON public.izo_dosar_istoric TO izo_montaj_writer;\n', 'GRANT SELECT, INSERT ON public.izo_dosar_istoric TO izo_montaj_writer;\nGRANT USAGE ON SEQUENCE public.izo_dosar_importuri_id_seq, public.izo_dosar_suduri_id_seq, public.izo_dosar_istoric_id_seq TO izo_montaj_writer;\n']],
    /secventele izo_dosar_ \(numar sau drepturi\): izo_dosar_importuri_id_seq, izo_dosar_istoric_id_seq, izo_dosar_suduri_id_seq/],
  ['S22 ca S21, fără postcondiția secvențelor: poarta E4 reprodusă dă mesajul de pe clonă', [['GRANT SELECT, INSERT ON public.izo_dosar_istoric TO izo_montaj_writer;\n', 'GRANT SELECT, INSERT ON public.izo_dosar_istoric TO izo_montaj_writer;\nGRANT USAGE ON SEQUENCE public.izo_dosar_importuri_id_seq, public.izo_dosar_suduri_id_seq, public.izo_dosar_istoric_id_seq TO izo_montaj_writer;\n'],
    ["          OR has_sequence_privilege('izo_montaj_writer', c.oid, 'USAGE') OR has_sequence_privilege('izo_teren_editor', c.oid, 'USAGE'));\n  IF v_rau IS NOT NULL\n", "          OR false);\n  IF false\n"]],
    /portile Izometrie nu sunt verzi dupa: \{"E4 ACL schema\/secvente"\}/],
  // (Jakarinos r9) responsabilitățile celor două gărzi: E4 verifică doar USAGE (+ CREATE pe schemă), deci UPDATE fără USAGE pe o secvență nouă o lasă verde — îl refuză
  // postcondiția ACL a migrării (niciun beneficiar în afara proprietarului); USAGE prin PUBLIC = dreptul EFECTIV (nu doar grantul direct), refuzat la fel
  ['S23 UPDATE (fără USAGE) pe o secvență nouă pentru scriitor: E4 rămâne verde, postcondiția ACL refuză', [['GRANT SELECT, INSERT ON public.izo_dosar_istoric TO izo_montaj_writer;\n', 'GRANT SELECT, INSERT ON public.izo_dosar_istoric TO izo_montaj_writer;\nGRANT UPDATE ON SEQUENCE public.izo_dosar_suduri_id_seq TO izo_montaj_writer;\n']],
    /secventele izo_dosar_ \(numar sau drepturi\): izo_dosar_suduri_id_seq/],
  ['S24 USAGE prin PUBLIC pe o secvență nouă (dreptul efectiv, nu grantul direct)', [['GRANT SELECT, INSERT ON public.izo_dosar_istoric TO izo_montaj_writer;\n', 'GRANT SELECT, INSERT ON public.izo_dosar_istoric TO izo_montaj_writer;\nGRANT USAGE ON SEQUENCE public.izo_dosar_importuri_id_seq TO PUBLIC;\n']],
    /secventele izo_dosar_ \(numar sau drepturi\): izo_dosar_importuri_id_seq/],
  ['S8 UPDATE pe tot tabelul izo_suduri pentru scriitor', [['GRANT UPDATE (poanson, data_sudura, dosar_import_id) ON public.izo_suduri TO izo_montaj_writer;', 'GRANT UPDATE ON public.izo_suduri TO izo_montaj_writer;']], /drepturile pe coloane ale scriitorului/],
  ['S16 o a doua poziție stocată (coloana km_m pe izo_dosar_suduri)', [["  poanson text CONSTRAINT izo_dosar_suduri_poanson_ck CHECK (poanson IS NULL OR length(poanson) <= 200),\n", "  poanson text CONSTRAINT izo_dosar_suduri_poanson_ck CHECK (poanson IS NULL OR length(poanson) <= 200),\n  km_m numeric(10,2),\n"]], /izo_suduri \(coloane \/ constrangeri \/ trigger/],
  ['S17 CHECK-ul remedierii lipsă (refacuta și numărul ar putea diverge)', [['  CONSTRAINT izo_dosar_suduri_remediere_ck CHECK (remediere >= 0 AND remediere <= 9 AND refacuta = (remediere > 0)),\n', '']], /izo_dosar_suduri\.remediere \(coloana \/ CHECK-ul/],
  ['S18 CHECK-ul remedierii lărgit (fără legătura cu refacuta)', [['  CONSTRAINT izo_dosar_suduri_remediere_ck CHECK (remediere >= 0 AND remediere <= 9 AND refacuta = (remediere > 0)),\n', '  CONSTRAINT izo_dosar_suduri_remediere_ck CHECK (remediere >= 0 AND remediere <= 9),\n']], /izo_dosar_suduri\.remediere \(coloana \/ CHECK-ul/],
  // Jakarinos r7 P2: aceeași expresie fără paranteze, altă grupare (acceptă remediere = -1 pe o sudură nerefăcută); postcondiția compară definiția CU paranteze
  ['S20 CHECK-ul remedierii cu gruparea greșită „(a AND b AND refacuta) = (remediere > 0)”', [['  CONSTRAINT izo_dosar_suduri_remediere_ck CHECK (remediere >= 0 AND remediere <= 9 AND refacuta = (remediere > 0)),\n', '  CONSTRAINT izo_dosar_suduri_remediere_ck CHECK ((remediere >= 0 AND remediere <= 9 AND refacuta) = (remediere > 0)),\n']], /izo_dosar_suduri\.remediere \(coloana \/ CHECK-ul/],
  ['S19 scriitorul fără UPDATE pe remediere (reimportul n-ar putea schimba numărul)', [['GRANT SELECT, INSERT, UPDATE (import_id, rand, indicativ_brut, refacuta, remediere, serie_teava,', 'GRANT SELECT, INSERT, UPDATE (import_id, rand, indicativ_brut, refacuta, serie_teava,']], /drepturile pe coloane ale scriitorului/],
  ['S9 o politică izo_dosar_ lipsă', [['CREATE POLICY izo_dosar_istoric_writer_sel ON public.izo_dosar_istoric FOR SELECT TO izo_montaj_writer USING (sudura_id IS NOT NULL);\n', '']], /nu sunt exact cele asteptate: \? <> izo_dosar_istoric\.izo_dosar_istoric_writer_sel/],
  ['S10 CHECK-ul condiționat fără sursa', [["ALTER TABLE public.izo_suduri ADD CONSTRAINT izo_suduri_dosar_ck CHECK (\n  (public.fn_izo_sudura_sursa(sursa) = 'dosar') = (dosar_import_id IS NOT NULL)", "ALTER TABLE public.izo_suduri ADD CONSTRAINT izo_suduri_dosar_ck CHECK (\n  (coalesce(sursa, 'teren') = 'dosar') = (dosar_import_id IS NOT NULL)"],
    ["  AND (public.fn_izo_sudura_sursa(sursa) = 'dosar' OR (declaratie_id IS NOT NULL AND data_sudura IS NOT NULL))\n  AND (public.fn_izo_sudura_sursa(sursa) = 'teren' OR declaratie_id IS NULL));", "  AND (coalesce(sursa, 'teren') = 'dosar' OR (declaratie_id IS NOT NULL AND data_sudura IS NOT NULL))\n  AND (coalesce(sursa, 'teren') = 'teren' OR declaratie_id IS NULL));"]], /fn_izo_sudura_sursa \/ izo_suduri_dosar_ck/],
]) {
  const db = await bazaNoua()
  const s = await stare(db)
  let r
  try { r = await livreaza(db, aplica(MIG, inl)) } catch (e) { r = { ok: false, eroare: 'mutant inaplicabil: ' + e.message } }
  ok(!r.ok && re.test(r.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `${nume}: refuzat de postcondiții (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  await db.close()
}
console.log('   pe gărzile migrării și ale revenirii (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${JSON.stringify(await stare(db))}` } finally { await db.close() }
}
const SCEN = {
  gardaDeriva: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_izo_suduri_garda() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$ BEGIN RETURN NEW; END $f$; ${RESTAMP}`); return livreaza(db, t) },
  forceRls: async (db, t) => { await db.exec('ALTER TABLE public.executie_tevi FORCE ROW LEVEL SECURITY'); return livreaza(db, t) },
  dreptDeriva: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`); return livreaza(db, t) },
  normDeriva: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN jsonb_build_object('stare', 'ok', 'nr', 1, 'sufix', '', 'cheie', 'T1S1', 'refacuta', false, 'remediere', 0); END $f$; ${RESTAMP}`); return livreaza(db, t) },
  // un import fără suduri (rând administrativ): fără verificarea „fără date”, revenirea ar șterge tabelul cu rândul lui (sudurile dosar s-ar opri oricum la SET NOT NULL)
  revCuDate: async (db, t) => { await livreaza(db, MIG); await db.exec(`INSERT INTO public.izo_dosar_importuri (proiect_id, tronson_id, import_id, format, fisier, foaie, fisier_sha256, payload_sha256, amprenta_plan, motiv, n_randuri, creat_de) VALUES (${PA}, ${TA1}, 'adm-1', 'centralizator_dwg', 'f', 's', '${'a'.repeat(64)}', '${'b'.repeat(64)}', '${'c'.repeat(64)}', 'fixtura', 1, '${U.OWNER}')`); return revino(db, t) },
  revAltOwner: async (db, t) => { await livreaza(db, MIG); await db.exec(`ALTER FUNCTION public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text) OWNER TO postgres; ${RESTAMP}`); return revino(db, t) },
}
for (const [nume, fisier, inl, scenariu] of [
  // (P1: amprenta gărzii e verificată și în postcondiție — apărare dublă; mutantul le scoate pe amândouă, ca să se vadă că fiecare refuză singură)
  ['P1 migrare: fără amprenta gărzii E4b (pre + post)', 'mig', [["          ('public.fn_izo_suduri_garda()', '550de127621b88860387016a2637171f', 'izo_montaj_writer', false, 'plpgsql', false),\n", ''],
    ["  IF (SELECT md5(replace(p.prosrc, chr(13), '')) || '|' || pg_get_userbyid(p.proowner) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_izo_suduri_garda()'))\n       IS DISTINCT FROM '550de127621b88860387016a2637171f|izo_montaj_writer'\n     OR (SELECT", '  IF (SELECT']], 'gardaDeriva'],
  ['P2 migrare: fără verificarea FORCE ROW LEVEL SECURITY', 'mig', [["  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relforcerowsecurity\n               AND c.relname IN ('izo_suduri', 'executie_tevi', 'executie_pachete_lansare', 'executie_tronsoane', 'executie_proiecte', 'magazie_bucati'))\n     OR EXISTS", '  IF EXISTS']], 'forceRls'],
  ['P3 migrare: fără amprenta fn_sud_drept', 'mig', [["          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', 'postgres', true, 'sql', true),\n", '']], 'dreptDeriva'],
  ['P4 migrare: normalizatorul neverificat (un corp străin, nici v1 nici v2, ar fi acceptat)', 'mig', [["  IF v_norm IS NULL THEN\n    RAISE EXCEPTION '20270117a: fn_sud_cod_normalizeaza nu e niciunul dintre corpurile revizuite (20270114a / 20270120a) sau are alte atribute';\n  END IF;\n", '']], 'normDeriva'],
  ['R1 revenire: fără verificarea „fără date”', 'rev', [["  IF v_n > 0 THEN RAISE EXCEPTION '20270117a revenire: exista % randuri din importul din dosar (suduri dosar / importuri / istoric); revenirea nu sterge date (decizie separata)', v_n; END IF;\n", '']], 'revCuDate'],
  // (obiectele în plus sunt prinse și de postcondiția revenirii — apărare dublă, mutantul ar fi echivalent; aici: proprietarul aplicării, pe care doar precondiția îl vede)
  ['R2 revenire: fără verificarea proprietarului aplicării', 'rev', [["     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text)')\n                      AND pg_get_userbyid(p.proowner) = 'izo_montaj_writer' AND p.prosecdef)\n", '']], 'revAltOwner'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro) && /^APLICAT/.test(rm), `${nume} prins: original «${ro.slice(0, 90)}» / mutant «${rm.slice(0, 90)}»`)
}

console.log(`\n${nrOk} verificări OK, ${esec} NU`)
console.log(esec ? `EȘEC: ${esec} verificări picate` : 'TOATE VERIFICĂRILE AU TRECUT')
process.exit(esec ? 1 : 0)
