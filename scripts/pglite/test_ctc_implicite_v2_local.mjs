// Proba LOCALĂ a migrării 20270206a (CTC: implicitele v2 ale profilului Transgaz + unicitatea checklist-ului în BD) pe PGlite — NU atinge nicio bază reală.
// Baza = producția de după 20270204b: scheletele S0a / S0b / S9a + migrările 20270122a, 20270123a, 20270126a, 20270127a, 20270129a, 20270130a, 20270130b,
//   20270131a, 20270201a, 20270204b REALE, livrate prin pașii runnerului (ca proba 20270204b). 20270206a rulează ca runnerul: plafonul STANDARD 5000 +
//   marcajele prologului + PAȘII REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin); revenirea cu 2000.
// 0. Validatorul runnerului (5000; 2000), fișierele LF fără BOM, detectorul porților Izometrie, LOCK-urile statice (câte unul pe linie; setul de ZI din text),
//    sintaxa scriptului de concurență, structura RPC-urilor (creare: PRE → ÎNCADRARE → RETRY → FINAL → handler EXACT, neschimbată; completare: PRE → ÎNCADRARE →
//    lock → INSERT ON CONFLICT → FINAL → handler EXACT), corpul fn_ctc_carte_creeaza = 20270204b VERBATIM în afara blocurilor marcate (migrare) și EXACT (revenire).
// 1. Sursele independente: amprentele funcțiilor chemate / înlocuite = corpurile din textul migrărilor anterioare (--scrie-amprente); lista celor 121 = v_straine
//    din revenirea 20270201a + v_noi din 20270204b; STRUCTURA 20270204b = blocul din revenirea 20270204b; DETALII / STRUCTURA 20270206a din revenire =
//    calculate (--scrie-detalii); POLITICI_DOC_MD5 = deparsarea pe scheletul verbatim (--scrie-amprente).
// 2. Aplicarea prin runner + dry-run-ul de pe clonă (toate blocurile, ROLLBACK, nimic rămas); dry-run-ul pe baza fără 20270206a = eșec; preview-ul pe baza
//    de dinainte: toate amprentele „egal”; regresiile dry-run-urilor vechi; dry-run-ul 20270204b = depășit (pică pe fixtura lui, fără urme); reaplicarea = refuz.
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită (--scrie-obiecte); GLOBAL greșit / manifest incomplet = refuzul RUNNERULUI; livrarea aprobată.
// 4. Refuzurile migrării (inclusiv DUBLURI_CHECKLIST) / revenirii (nimic schimbat); aplicare → revenire (= starea de dinainte EXACT) → reaplicare.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: dry-run-ul îi prinde), structurali (postcondițiile îi prind), pe gărzile de stare ale migrării și revenirii.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_ctc_implicite_v2_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>, implicit .tmp/pglite; --scrie-obiecte / --scrie-detalii / --scrie-amprente rescriu fișierele)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 'imp2_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270206a_ctc_implicite_v2_checklist_unic', NUME_REV = NUME + '_ROLLBACK'
const NUME_S0A = '20270122a_ctc_carte_schelet', NUME_S0B = '20270123a_ctc_registru_documente', NUME_S9A = '20270126a_ctc_wps_sudori', NUME_S9AP = '20270127a_ctc_poanson_separator'
const NUME_S6 = '20270129a_ctc_subtraversari', NUME_S6C = '20270130a_ctc_subtraversari_tcf_planse', NUME_ACC = '20270130b_ctc_acces_proiect_carte', NUME_S4A = '20270131a_ctc_pvla_catalog'
const NUME_CIT = '20270201a_ctc_citire_proiect_carte', NUME_IMPL = '20270204b_ctc_implicite_profil_carte'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_PREVIEW = `supabase/tests/${NUME}_preview.sql`
const F_CONC = `supabase/tests/${NUME}_concurenta.sh`, F_TEST = 'scripts/pglite/test_ctc_implicite_v2_local.mjs'
const SCHELET_S0A = citeste(`supabase/tests/${NUME_S0A}_schelet.sql`), SCHELET_S0B = citeste(`supabase/tests/${NUME_S0B}_schelet.sql`), SCHELET_S9A = citeste(`supabase/tests/${NUME_S9A}_schelet.sql`)
const MIGS = Object.fromEntries([NUME_S0A, NUME_S0B, NUME_S9A, NUME_S9AP, NUME_S6, NUME_S6C, NUME_ACC, NUME_S4A, NUME_CIT, NUME_IMPL].map(n => [n, citeste(`supabase/migrations/${n}.sql`)]))
const REV_CIT = citeste(`supabase/revenire/${NUME_CIT}_ROLLBACK.sql`), REV_IMPL = citeste(`supabase/revenire/${NUME_IMPL}_ROLLBACK.sql`)
const MIG_HR = citeste('supabase/migrations/20261018a_hr_decizii_registru.sql')
let MIG = citeste(F_MIG), REV = citeste(F_REV), PREVIEW = citeste(F_PREVIEW)
const DRY = citeste(F_DRY)
const intre = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i + a.length); return i < 0 || j < 0 ? null : t.slice(i + a.length, j) }
const listaIn = (t, nume) => [...t.matchAll(new RegExp(`${nume} constant text\\[\\] := ARRAY\\[([^\\]]*)\\]`, 'g'))].map(m => m[1].replace(/\s+/g, ' ').trim())
const nume = l => l.split(',').map(x => x.trim().replace(/'/g, ''))
const NOI_IMPL = ['fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza']
const NOI = ['fn_ctc_checklist_completeaza'], ATINSE = ['fn_ctc_checklist_completeaza', 'fn_ctc_carte_creeaza']
const SEMN_CREEAZA = 'fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[])'
const DEF_CREEAZA = 'fn_ctc_carte_creeaza(p_cheie uuid, p_profil_versiune_id bigint, p_proiect_id bigint, p_contract_id bigint, p_template_id bigint, p_denumire_obiectiv text, p_beneficiar_nume text, p_numar_contract text, p_data_contract date, p_localitate text, p_judet text, p_tronsoane text[])'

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
const FARA_POST = t => { const a = t.indexOf('DO $post$'), b = t.indexOf('END $post$;') + 'END $post$;'.length; return t.slice(0, a) + "DO $post$ BEGIN RAISE NOTICE 'postconditii scoase (mutant)'; END $post$;" + t.slice(b) }
const bloc = (t, fn) => { const m = new RegExp(`^CREATE (?:OR REPLACE )?FUNCTION public\\.${fn}\\(`, 'm').exec(t); if (!m) return null; const j = t.indexOf('$f$;\n', t.indexOf('AS $f$', m.index)); return t.slice(m.index, j + 4) }
const corp = b => b.slice(b.indexOf('AS $f$') + 'AS $f$'.length, b.lastIndexOf('$f$;'))
const corpTxt = (t, antet) => { const i = t.indexOf(antet); const m = /AS (\$[A-Za-z_]*\$)/.exec(t.slice(i)); const a = i + m.index + m[0].length; return t.slice(a, t.indexOf(m[1], a)) }
const linieComentariu = (t, inceput) => t.split('\n').find(l => l.startsWith(inceput))

// ── uneltele runnerului (aceleași funcții ca livrare_migrare.sh) ──
const gen = (...a) => execFileSync('bash', [join(ROOT, 'scripts/livrare_amprenta_gen.sh'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const validator = (fisier, ...opt) => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const PLAFON_STANDARD = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_EXTINS = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_EXTINS_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_LIVRARE = PLAFON_STANDARD
const PLAFON_REVENIRE = 2000
const garda = (n, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), n, String(plafon), final], { encoding: 'utf8' })
const ziRelatii = fisier => {
  try { return { ok: true, out: execFileSync('bash', ['-c', '. "$1"; ag_zi_relatii "$2" - ""', '_', join(ROOT, 'scripts/livrare_amprenta.sh'), fisier], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() } }
  catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}

const U = {
  OWNER: '00000000-0000-4000-8000-0000000009b1', VIEWER: '00000000-0000-4000-8000-0000000009b2', EDITOR: '00000000-0000-4000-8000-0000000009b3',
  RESTRANS: '00000000-0000-4000-8000-0000000009b4', NIMIC: '00000000-0000-4000-8000-0000000009b5', CTCU: '00000000-0000-4000-8000-0000000009b6',
  RTEU: '00000000-0000-4000-8000-0000000009b7',
}
// aceleași date ca proba 20270204b (+ două poziții pe template-ul 1: generală + repetabilă pe tronson); RESTRANS = editor CTC restrâns în Execuție la proiectul 2 (B)
const DATE = `
INSERT INTO auth.users (id) VALUES ('${U.OWNER}'), ('${U.VIEWER}'), ('${U.EDITOR}'), ('${U.RESTRANS}'), ('${U.NIMIC}'), ('${U.CTCU}'), ('${U.RTEU}');
INSERT INTO public.employees (name) VALUES ('MP UNU'), ('MP DOI'), ('SUDOR UNU'), ('SUDOR DOI'), ('SUDOR TREI'), ('RTE UNU');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc, employee_id) VALUES ('${U.OWNER}', 'OWNER', 'teren', true, false, NULL),
  ('${U.VIEWER}', 'VIEWER', 'teren', false, true, NULL), ('${U.EDITOR}', 'EDITOR', 'teren', false, true, 1), ('${U.RESTRANS}', 'RESTRANS', 'teren', false, true, NULL),
  ('${U.NIMIC}', 'NIMIC', 'teren', false, false, NULL), ('${U.CTCU}', 'CTCU', 'teren', false, true, 2), ('${U.RTEU}', 'RTEU', 'teren', false, true, 6);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.VIEWER}', 'ctc', 'viewer'), ('${U.EDITOR}', 'ctc', 'editor'),
  ('${U.RESTRANS}', 'ctc', 'editor'), ('${U.NIMIC}', 'executie', 'admin'), ('${U.CTCU}', 'ctc', 'editor'), ('${U.RTEU}', 'ctc', 'viewer');
INSERT INTO public.executie_proiecte (cod_intern, nume, beneficiar, mp_employee_id) VALUES ('PA', 'Proiect A', 'Transgaz', 1), ('PB', 'Proiect B', 'Transgaz', 2), ('PC', 'Proiect C', 'Transgaz', NULL);
INSERT INTO public.executie_tronsoane (proiect_id, cod, km_start_m, km_end_m) VALUES (1, 'T1', 0, 12500), (2, 'T9', 0, 1000);
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('${U.RESTRANS}', 2, 'editor');
INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (1, 'Cartea A'), (2, 'Cartea B');
INSERT INTO public.ctc_templates (beneficiar_nume, denumire, activ) VALUES ('Transgaz', 'Template proba', true);
INSERT INTO public.ctc_template_pozitii (template_id, categorie, denumire_document, ordine, obligatoriu, repetabil) VALUES (1, 'Autorizații & avize', 'Pozitia generala', 10, true, false), (1, 'PVLA lucrări ascunse', 'Pozitia pe tronson', 610, true, true);
INSERT INTO public.hr_autorizatii_tipuri (cod, denumire, categorie) VALUES ('SUDOR', 'Sudor', 'sudura'), ('RTE', 'RTE', 'profesional');
INSERT INTO public.hr_personal_extern (nume, firma) VALUES ('EXTERN UNU', 'FIRMA X');
INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES (2, DATE '2025-01-01', 'proba', '${U.OWNER}');`
const HR_AZI = `CREATE OR REPLACE FUNCTION public._hr_azi() RETURNS date LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$${corpTxt(MIG_HR, 'CREATE FUNCTION public._hr_azi()')}$f$;`

async function livreaza(db, text, { nume: n = NUME, plafon = PLAFON_LIVRARE, marcajPlafon = plafon, ag = true, marcaj = true, aprobat = '-', manifest = null, final = 'COMMIT' } = {}) {
  await db.exec(plafon === null ? 'RESET transaction_timeout' : `SET transaction_timeout = ${plafon}`)
  const T = randomBytes(8).toString('hex')
  const prolog = [marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${n}:' || txid_current(), true);` : '',
    marcajPlafon === null ? '' : `SELECT set_config('gazpet.plafon_tranzactie', '${marcajPlafon}:' || txid_current(), true);`].join('\n')
  const ina = ag ? gen('inainte', T, aprobat) : ''
  const dupa = ag && manifest !== null ? gen('dupa', T, aprobat, manifest) : ''
  const note = []
  try {
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED;\n${prolog}`)
    await db.exec(`${ina}\n${text}\n;\n${dupa}`, { onNotice: m => note.push(m.message) })
    await db.exec(final, { onNotice: m => note.push(m.message) })
    return { ok: true, note }
  } catch (e) {
    try { await db.exec('ROLLBACK') } catch { /* închisă */ }
    return { ok: false, eroare: String(e.message), note }
  } finally { await db.exec('RESET transaction_timeout') }
}
const revino = (db, text = REV, o = {}) => livreaza(db, text, { nume: NUME_REV, plafon: PLAFON_REVENIRE, ag: false, ...o })
// baza = producția de după 20270204b (lanțul complet prin runner); opțional fără 20270204b
async function bazaNoua ({ impl = true } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET_S0A); await db.exec(SCHELET_S0B); await db.exec(SCHELET_S9A); await db.exec(HR_AZI); await db.exec(DATE)
  const lant = [[NUME_S0A, PLAFON_STANDARD], [NUME_S0B, PLAFON_STANDARD], [NUME_S9A, PLAFON_EXTINS], [NUME_S9AP, PLAFON_STANDARD], [NUME_S6, PLAFON_EXTINS],
    [NUME_S6C, PLAFON_EXTINS], [NUME_ACC, PLAFON_EXTINS], [NUME_S4A, PLAFON_EXTINS], [NUME_CIT, PLAFON_EXTINS], ...(impl ? [[NUME_IMPL, PLAFON_STANDARD]] : [])]
  for (const [n, p] of lant) {
    const a = await livreaza(db, MIGS[n], { nume: n, plafon: p })
    if (!a.ok) throw new Error(`${n} nu se aplică pe schelet: ` + a.eroare)
  }
  return db
}
const DETALIU = `SELECT p.oid::regprocedure::text AS fn, p.proname::text AS nume, jsonb_build_object('tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text,
    'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text, 'proprietar', pg_get_userbyid(p.proowner)::text,
    'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
    'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
       || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
    'corp_md5', md5(replace(p.prosrc, chr(13), '')), 'comentariu', coalesce(obj_description(p.oid, 'pg_proc'), '-')) AS d
  FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_ctc\\_%' ORDER BY p.proname`
const POL_MD5 = tabel => `SELECT md5(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
    || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\\n' ORDER BY p.polname COLLATE "C")) AS m
  FROM pg_policy p WHERE p.polrelid = 'public.${tabel}'::regclass`
const stare = async db => {
  const r = (await db.query(DETALIU)).rows
  // baza fără 20270204b (proba refuzului): tabelul implicitelor lipsește → amprentele lui = '-'
  const areImpl = (await db.query(`SELECT to_regclass('public.ctc_config_implicite') IS NOT NULL AS a`)).rows[0].a
  const t = (await db.query(areImpl ? Q_STARE : Q_STARE.replace(`(SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = 'public.ctc_config_implicite'::regclass AND a.attnum > 0 AND NOT a.attisdropped) AS col`, `'-' AS col`)
    .replace(`(SELECT md5(coalesce(string_agg(to_jsonb(i)::text, '|' ORDER BY i.profil_versiune_id), '')) FROM public.ctc_config_implicite i) AS impl`, `'-' AS impl`)
    .replace(`(SELECT count(*) FROM public.ctc_carte_intentii) AS chei`, `0 AS chei`))).rows[0]
  return JSON.stringify({ fn: r, ...t })
}
const Q_STARE = `SELECT (SELECT string_agg(tgname::text || ':' || tgfoid::regprocedure::text || ':' || tgtype || ':' || tgenabled::text || ':' || tgdeferrable::text, ',' ORDER BY tgname::text)
      FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'ctc\\_%')) AS tg,
    (SELECT string_agg(polname::text || ':' || polcmd::text || ':' || coalesce(pg_get_expr(polqual, polrelid), '-') || ':' || coalesce(pg_get_expr(polwithcheck, polrelid), '-'), ',' ORDER BY polname::text)
      FROM pg_policy WHERE polrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'ctc\\_%')) AS pol,
    (SELECT string_agg(c.relname::text || ':' || c.relkind::text || ':' || coalesce(c.relacl::text, '-') || ':' || coalesce(c.reloptions::text, '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname::text) FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE '%ctc\\_%') AS rel,
    (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C") FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ctc_config_implicite', 'ctc_carte_intentii', 'ctc_carti', 'ctc_documente_carte')) AS con,
    (SELECT string_agg(i.indexname || ':' || i.indexdef, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename IN ('ctc_documente_carte', 'ctc_config_implicite')) AS idx,
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = 'public.ctc_config_implicite'::regclass AND a.attnum > 0 AND NOT a.attisdropped) AS col,
    coalesce((SELECT pg_get_viewdef(to_regclass('public.v_ctc_config_implicite_active'))), '-') AS vedere,
    (SELECT count(*) FROM public.ctc_carti) AS carti, (SELECT count(*) FROM public.ctc_carte_configuratii) AS cfg, (SELECT count(*) FROM public.ctc_pvla_reguli) AS reg,
    (SELECT count(*) FROM public.ctc_documente_carte) AS doc, (SELECT count(*) FROM public.ctc_carte_intentii) AS chei,
    (SELECT md5(coalesce(string_agg(to_jsonb(i)::text, '|' ORDER BY i.profil_versiune_id), '')) FROM public.ctc_config_implicite i) AS impl`
// apel ca un cont, în tranzacția lui; COMMIT separat: { rows } / { code, message }
async function ca (db, cont, sql, { proba = false } = {}) {
  await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${U[cont]}', true); SELECT set_config('request.jwt.claims', '{"sub": "${U[cont]}", "role": "authenticated"}', true);`)
  let r
  try { r = await db.query(sql) } catch (e) { await db.exec('ROLLBACK'); return { code: e.code ?? 'JS', message: e.message } }
  try { await db.exec(proba ? 'ROLLBACK' : 'COMMIT'); return { rows: r.rows } } catch (e) { try { await db.exec('ROLLBACK') } catch { /* închisă */ } return { code: e.code ?? 'JS', message: e.message } }
}
const BLOCURI_DRY = ['t_drept OK', 't_implicite OK', 't_checklist OK', 't_in_timpul OK', 'TOTUL OK']
const NUMARA = `SELECT (SELECT count(*) FROM public.profiles)::int AS p, (SELECT count(*) FROM public.ctc_carti)::int AS c, (SELECT count(*) FROM public.executie_proiecte)::int AS ep,
  (SELECT count(*) FROM public.ctc_carte_configuratii)::int AS k, (SELECT count(*) FROM public.ctc_pvla_reguli)::int AS g, (SELECT count(*) FROM public.ctc_profiluri)::int AS pr,
  (SELECT count(*) FROM public.ctc_templates)::int AS t, (SELECT count(*) FROM public.ctc_template_pozitii)::int AS tp, (SELECT count(*) FROM public.executie_acces_proiect)::int AS a,
  (SELECT count(*) FROM public.ctc_documente_carte)::int AS d, (SELECT count(*) FROM public.ctc_config_implicite)::int AS impl, (SELECT count(*) FROM pg_proc WHERE proname LIKE 'pv\\_%')::int AS z`
async function dry (db, text = DRY, prefix = 'DRY 20270206a ', blocuri = BLOCURI_DRY) {
  const note = []
  const inainte = await db.query(NUMARA)
  let eroare = null
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const dupa = await db.query(NUMARA)
  const lipsa = blocuri.filter(t => !note.some(n => n.startsWith(prefix + t)))
  return { ok: !eroare && lipsa.length === 0 && JSON.stringify(inainte.rows[0]) === JSON.stringify(dupa.rows[0]), eroare, lipsa, note, neschimbat: JSON.stringify(inainte.rows[0]) === JSON.stringify(dupa.rows[0]) }
}
// structura tabelelor, exact cum o calculează revenirea (aceleași expresii): coloane (tip / NOT NULL / default, în ordine), constrângeri (nume:fel, FĂRĂ
// cele NOT NULL de tip 'n' — există doar în pg_constraint pe PG 18, nu pe PG 17 al producției), indexuri (nume)
const STRUCTURA = `SELECT t,
  (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY a.attnum)
     FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = to_regclass('public.' || t) AND a.attnum > 0 AND NOT a.attisdropped) AS coloane,
  (SELECT string_agg(k.conname || ':' || k.contype::text, ',' ORDER BY k.conname COLLATE "C") FROM pg_constraint k WHERE k.conrelid = to_regclass('public.' || t) AND k.contype <> 'n') AS constrangeri,
  (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = t) AS indexuri
  FROM unnest(ARRAY['ctc_carte_intentii', 'ctc_config_implicite']) t ORDER BY t`
const linieStructura = r => `      ('${r.t}', '${r.coloane.replace(/'/g, "''")}', '${r.constrangeri}', '${r.indexuri}')`
// o coloană nouă cu date puse prin DEFAULT (ce ar face o migrare ulterioară de schemă): revenirea 20270206a trebuie să refuze (DROP COLUMN versiune ar lăsa structura alta)
const COLOANA_NOUA = `ALTER TABLE public.ctc_config_implicite ADD COLUMN observatii text NOT NULL DEFAULT 'decizie ulterioara';`
// implicite v3 (ce ar face o migrare ulterioară de date): revenirea 20270206a trebuie să refuze (ar șterge doar v2 și ar lăsa v1 + v3 pe aceeași cheie)
const IMPLICITE_V3 = `INSERT INTO public.ctc_config_implicite (profil_versiune_id, versiune, numerotare, plansa_pvla, forma_tabel_sudura, locul_probelor, cuplari_dupa_proba_finala, inchidere_dupa_proba_finala,
                                         locul_etalonarilor, isc_pe_fd, informare_autoritati, pachet_proba, pachet_lansare, volume, sursa)
SELECT i.profil_versiune_id, 3, i.numerotare, i.plansa_pvla, i.forma_tabel_sudura, 'grupate', i.cuplari_dupa_proba_finala, i.inchidere_dupa_proba_finala, i.locul_etalonarilor, i.isc_pe_fd,
       i.informare_autoritati, i.pachet_proba, i.pachet_lansare, i.volume, 'proba PGlite: implicite v3'
  FROM public.ctc_config_implicite i WHERE i.versiune = 2;`
const CURATA_V3 = `ALTER TABLE public.ctc_config_implicite DISABLE TRIGGER trg_ctc_config_implicite_fara_modificare;
DELETE FROM public.ctc_config_implicite WHERE versiune = 3;
ALTER TABLE public.ctc_config_implicite ENABLE TRIGGER trg_ctc_config_implicite_fara_modificare;`
// două rânduri de checklist pe aceeași cheie (dubluri existente în producție): migrarea trebuie să refuze (preflight), nimic schimbat
const DUBLURI = `INSERT INTO public.ctc_documente_carte (carte_id, template_pozitie_id, tronson, categorie, denumire_document, ordine) VALUES (1, 1, NULL, 'Cat', 'Dublura', 10), (1, 1, NULL, 'Cat', 'Dublura', 10);`
const PROFIL = '(SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = \'transgaz\' AND v.versiune = 1)'
// SELECT-ul livrat al vederii (din textul migrării) și o definiție schimbată doar în SELECT (prima versiune, nu ultima): coloane / opțiuni / drepturi identice
const SEL_VEDERE = (() => { const i = MIG.indexOf('  SELECT DISTINCT ON (i.profil_versiune_id)'); return MIG.slice(i, MIG.indexOf('versiune DESC;', i) + 'versiune DESC;'.length) })()
const VEDERE_ASC = 'CREATE OR REPLACE VIEW public.v_ctc_config_implicite_active WITH (security_invoker = on) AS ' + SEL_VEDERE.replace('ORDER BY i.profil_versiune_id, i.versiune DESC;', 'ORDER BY i.profil_versiune_id, i.versiune ASC;')
const CRE = (cheie, proiect, den = 'Cartea proba', profil = PROFIL) =>
  `SELECT public.fn_ctc_carte_creeaza('${cheie}'::uuid, ${profil}, ${proiect}, NULL, (SELECT min(id) FROM public.ctc_templates WHERE activ), '${den}', NULL, NULL, NULL, NULL, NULL, ARRAY['T1']::text[]) AS r`
const COMPL = (carte, poz = `'[{"template_pozitie_id": 1, "tronson": null, "ordine": 10000}, {"template_pozitie_id": 2, "tronson": "T1", "ordine": 600010}]'::jsonb`) =>
  `SELECT public.fn_ctc_checklist_completeaza(${carte}, ${poz}) AS r`

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. validatorul runnerului, fișierele, detectorul porților, LOCK-urile statice, concurența (sintaxa), structura RPC-urilor, corpul VERBATIM')
const LOCK1 = 'LOCK TABLE public.ctc_config_implicite IN ACCESS EXCLUSIVE MODE NOWAIT;'
const LOCK2 = 'LOCK TABLE public.ctc_documente_carte IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
const LOCK_REV = 'LOCK TABLE public.ctc_config_implicite, public.ctc_documente_carte IN ACCESS EXCLUSIVE MODE NOWAIT;'
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(PLAFON_LIVRARE === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE} (standard, fără --plafon-extins): ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(!vx.ok && /PLAFON_(EXTINS_)?DIFERIT/.test(vx.out), 'migrarea cu --plafon-extins = refuz (nu declară opțiunea / alt plafon): ' + vx.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, F_PREVIEW, F_CONC, F_TEST].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control (tab doar în .tsv)`)
  }
  for (const f of [F_PREVIEW, F_DRY]) {
    const meta = citeste(f).split('\n').filter(l => l.startsWith('\\'))
    const rele = meta.filter(l => !/^\\echo [^\\]/.test(l))
    const sectiuni = meta.map(l => (l.match(/^\\echo === (\w+)\./) || [])[1]).filter(Boolean).join(',')
    ok(!rele.length && (f !== F_PREVIEW || sectiuni === '0,0a,1,2,3,4,5'), `${f}: comenzile psql = doar „\\echo <text>” cu un backslash (${meta.length}; secțiuni ${sectiuni || '-'})${rele.length ? ' RELE: ' + rele.join(' | ').slice(0, 120) : ''}`)
  }
  let det
  try { det = { ok: true, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) } }
  ok(det.ok, 'detectorul porților Izometrie (CI izometrie-porti-regula) trece pe tot depozitul: ' + det.out.trim().split('\n').slice(-2).join(' | ').slice(0, 200))
  ok(/^-- IZO_PORTI: neatins — .{10,}$/m.test(MIG) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(REV), 'migrarea și revenirea declară „IZO_PORTI: neatins”')
  const liniiM = MIG.split('\n').filter(l => /^\s*LOCK /.test(l))
  ok(liniiM.length === 2 && liniiM[0] === LOCK1 && liniiM[1] === LOCK2 && MIG.indexOf(LOCK1) > MIG.indexOf('END $pre$;') && MIG.indexOf(LOCK2) < MIG.indexOf('DO $stare$') && !/EXECUTE\s+'LOCK/i.test(MIG),
    'migrarea: DOUĂ LOCK-uri statice, câte unul pe linie, la nivelul de sus, ÎNAINTEA verificărilor de stare ($stare$); nimic dinamic')
  const liniiR = REV.split('\n').filter(l => /^\s*LOCK /.test(l))
  ok(liniiR.length === 1 && liniiR[0] === LOCK_REV && REV.indexOf(LOCK_REV) > REV.indexOf('END $pre$;') && REV.indexOf(LOCK_REV) < REV.indexOf('DO $stare$'),
    'revenirea: UN LOCK static (ambele tabele, ACCESS EXCLUSIVE NOWAIT), înaintea verificărilor de stare')
  const zm = ziRelatii(join(ROOT, F_MIG)), zr = ziRelatii(join(ROOT, F_REV))
  ok(zm.ok && zm.out.split('\n').sort().join(',') === 'public.ctc_config_implicite,public.ctc_documente_carte' && zr.ok && zr.out.split('\n').sort().join(',') === 'public.ctc_config_implicite,public.ctc_documente_carte',
    `verificarea de zi a runnerului (ag_zi_relatii) citește setul din text: migrare „${zm.out.replace(/\n/g, ', ')}”, revenire „${zr.out.replace(/\n/g, ', ')}”` + (zm.ok ? '' : ' ' + zm.out.slice(0, 160)))
  const fDin = join(TMP, 'lock_dinamic.sql')
  writeFileSync(fDin, MIG.replace(LOCK1, "DO $d$ BEGIN EXECUTE 'LOCK TABLE public.ctc_config_implicite IN ACCESS EXCLUSIVE MODE NOWAIT'; END $d$;"))
  const zd = ziRelatii(fDin)
  ok(!zd.ok, 'martor: LOCK-ul în SQL dinamic = refuz de zi: ' + zd.out.split('\n')[0].slice(0, 140))
  let sh
  try { sh = { ok: true, out: execFileSync('bash', ['-n', join(ROOT, F_CONC)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } } catch (e) { sh = { ok: false, out: String(e.stderr || e.message) } }
  ok(sh.ok, 'scriptul de concurență trece verificarea de sintaxă bash -n' + (sh.ok ? '' : ': ' + sh.out.slice(0, 160)))
  const st = structuraRpc(MIG), stv = structuraRpc(REV)
  ok(st.ok && stv.ok, `fn_ctc_carte_creeaza (migrare și revenire): PRE (3 refuzuri generice) → ÎNCADRARE → cheia → RETRY → FINAL → RETURN → handler EXACT, ca în 20270204b (${st.poz} / ${stv.poz})`)
  const sc = structuraCompl(MIG)
  ok(sc.ok, `fn_ctc_checklist_completeaza: PRE (2 refuzuri generice: dreptul, cartea / accesul) → ÎNCADRARE imediat după (nimic care așteaptă / scrie înainte) → forma → cartea FOR NO KEY UPDATE (fără FOR UPDATE nicăieri) → pozițiile sursă FOR SHARE ORDER BY id → validarea pe ele → INSERT ON CONFLICT pe indexul parțial → verificarea L12 → FINAL (proiectul cărții) → RETURN → handler EXACT (aceeași condiție ca FINAL) înaintea END (${sc.poz})`)
  // CREATE TEMP VIEW al revenirii = EXACT textul SELECT-ului vederii din migrare (deparsarea pe același server se compară în $stare$)
  const selView = t => { const i = t.indexOf('  SELECT DISTINCT ON (i.profil_versiune_id)'); return t.slice(i, t.indexOf('versiune DESC;', i) + 'versiune DESC;'.length) }
  ok(selView(MIG).length > 200 && selView(MIG) === selView(REV) && /^CREATE TEMP VIEW rev_20270206a_vedere_livrata AS$/m.test(REV) && /^DROP VIEW pg_temp\.rev_20270206a_vedere_livrata;$/m.test(REV)
    && REV.indexOf('CREATE TEMP VIEW') > REV.indexOf(LOCK_REV) && REV.indexOf('CREATE TEMP VIEW') < REV.indexOf('DO $stare$'),
    'revenirea: vederea temporară cu definiția LIVRATĂ (același SELECT ca în migrare), creată după LOCK și înaintea $stare$, scoasă la final')
  // corpul fn_ctc_carte_creeaza: revenirea = 20270204b VERBATIM (bloc + comentariu); migrarea = 20270204b + DOAR schimbările marcate 20270206a
  const blocVechi = bloc(MIGS[NUME_IMPL], 'fn_ctc_carte_creeaza'), blocRev = bloc(REV, 'fn_ctc_carte_creeaza'), blocNou = bloc(MIG, 'fn_ctc_carte_creeaza')
  const comVechi = linieComentariu(MIGS[NUME_IMPL], 'COMMENT ON FUNCTION public.fn_ctc_carte_creeaza('), comRev = linieComentariu(REV, 'COMMENT ON FUNCTION public.fn_ctc_carte_creeaza(')
  ok(blocRev === blocVechi.replace(/^CREATE FUNCTION/, 'CREATE OR REPLACE FUNCTION') && comRev === comVechi && md5(corp(blocRev)) === 'b0f089e2cce499439a064635ffb5fb68',
    'revenirea pune la loc fn_ctc_carte_creeaza EXACT ca în 20270204b (blocul, comentariul; md5 b0f089e2… = DETALII 20270204b)')
  const dif = diferentaCreeaza(blocNou, blocVechi)
  ok(dif.ok, `migrarea: fn_ctc_carte_creeaza = 20270204b VERBATIM în afara liniilor marcate 20270206a (scoase: ${dif.scoase.length}, adăugate: ${dif.adaugate.length}, nemarcate: ${dif.nemarcate.length})` + (dif.ok ? '' : ' ' + JSON.stringify(dif).slice(0, 400)))
}
// structura RPC-ului de creare (verificată pe TEXT, deci și pe mutanți), identică cu proba 20270204b: PRE (3 verificări) → ÎNCADRARE (BEGIN) → validări → cheia
// → RETRY (reverificare înaintea rezultatului vechi) → scrieri → FINAL → RETURN → handler EXACT
function structuraRpc(text) {
  const rpc = bloc(text, 'fn_ctc_carte_creeaza').split('\n')
  const iInc = rpc.findIndex(l => l.startsWith('  -- >>> ÎNCADRARE fn_ctc_carte_creeaza')), iBegin = rpc.findIndex((l, n) => n > iInc && l === '  BEGIN')
  const iCheie = rpc.findIndex(l => l.includes('v_rez := public.fn_ctc_carte_intentie(')), iRetry = rpc.findIndex(l => l.startsWith('  IF v_rez IS NOT NULL THEN'))
  const iRetRetry = rpc.findIndex((l, n) => n > iRetry && l === '    RETURN v_rez;'), iFinal = rpc.findIndex(l => l.startsWith('  -- FINAL:')), iRet = rpc.findIndex((l, n) => n > iFinal && l === '  RETURN v_rez;')
  const iHandler = rpc.findIndex(l => l === '  EXCEPTION WHEN OTHERS THEN'), iEnd = rpc.findIndex(l => l === 'END $f$;')
  const asteaptaInainte = rpc.slice(0, iBegin).filter(l => /\bFOR (UPDATE|SHARE|KEY SHARE)\b|^\s*(LOCK|INSERT|UPDATE|DELETE)\b|_intentie\(|pg_advisory|fn_ctc_config_noua\(|fn_ctc_pvla_reguli_noua\(/i.test(l.replace(/--.*$/, '')))
  const preOk = rpc.slice(0, iInc).filter(l => /RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501'/.test(l)).length === 3
    && rpc.slice(0, iInc).some(l => l.includes('fn_ctc_carte_creare_drept()')) && rpc.slice(0, iInc).some(l => l.includes('fn_executie_proiect_permis(p_proiect_id, false)')) && rpc.slice(0, iInc).some(l => l.includes('fn_ctc_drept(true)'))
  const norm = s => (s || '').replace(/\s+/g, ' ')
  const cond = (rpc.slice(iFinal, iRet + 1).join('\n').match(/IF (NOT coalesce\(public\.fn_ctc_carte_creare_drept\(\), false\)[\s\S]*?) THEN\n/) || [])[1]
  const condH = (rpc.slice(iHandler, iEnd).join('\n').match(/IF (NOT coalesce\(public\.fn_ctc_carte_creare_drept\(\), false\)[\s\S]*?) THEN\n/) || [])[1]
  const condR = (rpc.slice(iRetry, iRetRetry).join('\n').match(/IF (NOT coalesce\(public\.fn_ctc_carte_creare_drept\(\), false\)[\s\S]*?) THEN\n/) || [])[1]
  const retryText = rpc.slice(iRetry, iRetRetry + 1).join('\n')
  const retryOk = retryText.includes("    SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = (v_rez ->> 'carte_id')::bigint;\n    IF v_c.id IS NULL THEN\n      RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';\n    END IF;\n")
  const handlerAsteptat = ['  EXCEPTION WHEN OTHERS THEN', '    GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME;', `    IF ${condH} THEN`, "      RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';", '    END IF;',
    "    IF SQLSTATE = '23505' AND v_con = 'ctc_carti_proiect_unic' THEN", "      RAISE EXCEPTION 'ctc: proiectul are deja o carte tehnică (o singură carte pe proiect)' USING ERRCODE = '23505';", '    END IF;',
    '    RAISE;', '  END;', '  -- <<< ÎNCADRARE fn_ctc_carte_creeaza'].join('\n')
  const okS = iInc > 0 && iBegin === iInc + 2 && asteaptaInainte.length === 0 && preOk && iCheie > iBegin && iRetry === iCheie + 2 && iRetRetry > iRetry && iFinal > iRetRetry && iRet === iFinal + 6
    && iHandler > iRet && iEnd === iHandler + handlerAsteptat.split('\n').length && !!cond && !!condH && !!condR && retryOk
    && norm(condH) === norm(cond).replace(/v_c\.proiect_id/, 'p_proiect_id') && norm(condR) === norm(cond)
    && rpc.slice(iHandler, iEnd).join('\n') === handlerAsteptat
  return { ok: okS, poz: [iInc, iBegin, iCheie, iRetry, iFinal, iRet, iHandler, iEnd].join('/') }
}
// structura RPC-ului de completare: PRE (2 verificări: dreptul; cartea citită + accesul) → ÎNCADRARE (BEGIN) → validări → cartea FOR UPDATE → INSERT ON CONFLICT
// pe indexul parțial → FINAL → RETURN → handler EXACT (aceeași condiție ca FINAL, pe proiectul cărții)
function structuraCompl(text) {
  const b = bloc(text, 'fn_ctc_checklist_completeaza')
  if (!b) return { ok: false, poz: 'lipsa' }
  const rpc = b.split('\n')
  const iInc = rpc.findIndex(l => l.startsWith('  -- >>> ÎNCADRARE fn_ctc_checklist_completeaza')), iBegin = rpc.findIndex((l, n) => n > iInc && l === '  BEGIN')
  // cartea FOR NO KEY UPDATE (nu FOR UPDATE: verificarea FK a unei inserări directe concurente nu trebuie să aștepte cartea — ciclul din review r1), apoi
  // pozițiile sursă FOR SHARE (ORDER BY id) ÎNAINTEA validării, apoi INSERT ON CONFLICT, apoi verificarea L12 (fiecare poziție cerută există), apoi FINAL
  const iLock = rpc.findIndex(l => l === '  SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = p_carte_id FOR NO KEY UPDATE;')
  const iShare = rpc.findIndex(l => l === "  PERFORM 1 FROM public.ctc_template_pozitii t WHERE t.id IN (SELECT (x ->> 'template_pozitie_id')::bigint FROM jsonb_array_elements(p_pozitii) x) ORDER BY t.id FOR SHARE;")
  const iValid = rpc.findIndex(l => l.startsWith('  FOR r IN SELECT x.template_pozitie_id, x.tronson, t.id AS t_id, t.repetabil'))
  const iIns = rpc.findIndex(l => l === '               ON CONFLICT (carte_id, template_pozitie_id, tronson) WHERE template_pozitie_id IS NOT NULL DO NOTHING')
  const iL12 = rpc.findIndex(l => l === '  IF (SELECT count(*) FROM jsonb_to_recordset(p_pozitii) AS x(template_pozitie_id bigint, tronson text, ordine integer)')
  const iFinal = rpc.findIndex(l => l.startsWith('  -- FINAL:')), iRet = rpc.findIndex((l, n) => n > iFinal && l.startsWith('  RETURN jsonb_build_object('))
  const iHandler = rpc.findIndex(l => l === '  EXCEPTION WHEN OTHERS THEN'), iEnd = rpc.findIndex(l => l === 'END $f$;')
  const faraForUpdate = !rpc.some(l => /\bFOR UPDATE\b/.test(l.replace(/--.*$/, '')))
  const asteaptaInainte = rpc.slice(0, iBegin).filter(l => /\bFOR (UPDATE|NO KEY UPDATE|SHARE|KEY SHARE)\b|^\s*(LOCK|INSERT|UPDATE|DELETE)\b|pg_advisory/i.test(l.replace(/--.*$/, '')))
  const pre = rpc.slice(0, iInc)
  const preOk = pre.filter(l => /RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501'/.test(l)).length === 2
    && pre.some(l => l === '  IF NOT public.fn_ctc_carte_creare_drept() THEN') && pre.some(l => l === '  IF v_c.id IS NULL OR NOT coalesce(public.fn_executie_proiect_permis(v_c.proiect_id, false), false) THEN')
    && pre.some(l => l === '  SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = p_carte_id;')
  const cond = (rpc.slice(iFinal, iRet + 1).join('\n').match(/IF (NOT coalesce\(public\.fn_ctc_carte_creare_drept\(\), false\)[\s\S]*?) THEN\n/) || [])[1]
  const handlerAsteptat = ['  EXCEPTION WHEN OTHERS THEN', `    IF ${cond} THEN`, "      RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';", '    END IF;', '    RAISE;', '  END;', '  -- <<< ÎNCADRARE fn_ctc_checklist_completeaza'].join('\n')
  const okS = iInc > 0 && iBegin === iInc + 1 && asteaptaInainte.length === 0 && preOk && iLock > iBegin && iShare > iLock && iValid > iShare && iIns > iValid && iL12 > iIns && iFinal > iL12 && iRet === iFinal + 5
    && faraForUpdate && iHandler > iRet && iEnd === iHandler + handlerAsteptat.split('\n').length && !!cond && cond.includes('fn_executie_proiect_permis(v_c.proiect_id, false)')
    && rpc.slice(iHandler, iEnd).join('\n') === handlerAsteptat
  return { ok: okS, poz: [iInc, iBegin, iLock, iShare, iValid, iIns, iL12, iFinal, iRet, iHandler, iEnd].join('/') }
}
// diferența pe linii față de blocul 20270204b: liniile scoase = EXACT cele 4 înlocuite; liniile adăugate = toate marcate „20270206a” sau în blocurile >>> / <<< 20270206a
function diferentaCreeaza(nou, vechi) {
  const oldL = vechi.split('\n'), newL = nou.split('\n')
  const scoase = oldL.filter(l => !newL.includes(l))
  const adaugate = newL.filter(l => !oldL.includes(l))
  const asteptatScoase = ['CREATE FUNCTION public.fn_ctc_carte_creeaza(p_cheie uuid, p_profil_versiune_id bigint, p_proiect_id bigint, p_contract_id bigint, p_template_id bigint,',
    "                              'reguli_id', NULL, 'reguli_versiune', NULL, 'motiv', NULL, 'configuratie_lipsa', NULL, 'reguli_lipsa', NULL);",
    '    SELECT i.* INTO v_impl FROM public.ctc_config_implicite i WHERE i.profil_versiune_id = p_profil_versiune_id;',
    '               v_motiv);',
    "      v_rez := v_rez || jsonb_build_object('configuratie_id', v_k.id, 'configuratie_versiune', v_k.versiune);"]
  let inBloc = false
  const nemarcate = []
  for (const l of newL) {
    if (l.includes('-- >>> 20270206a')) { inBloc = true; continue }
    if (l.includes('-- <<< 20270206a')) { inBloc = false; continue }
    if (!oldL.includes(l) && !inBloc && !l.includes('20270206a') && l !== 'CREATE OR REPLACE FUNCTION public.fn_ctc_carte_creeaza(p_cheie uuid, p_profil_versiune_id bigint, p_proiect_id bigint, p_contract_id bigint, p_template_id bigint,') nemarcate.push(l)
  }
  return { ok: JSON.stringify(scoase) === JSON.stringify(asteptatScoase) && nemarcate.length === 0 && adaugate.length >= 8, scoase, adaugate, nemarcate }
}

console.log('1. sursele independente: amprentele chemate / înlocuite, lista celor 121, STRUCTURA 20270204b, politicile deparsate')
{
  // amprentele = corpurile din TEXTUL migrărilor care le-au livrat (nu din baza aplicată): cele 14 ale 20270204b + cele 5 ale 20270204b (corpurile din textul 20270204b)
  const asteptat = [
    ['public.fn_ctc_drept(boolean)', md5(corp(bloc(MIGS[NUME_S0A], 'fn_ctc_drept'))), 'sql', 's', 'true', 'true'],
    ['public.fn_ctc_carte_drept(bigint, boolean)', md5(corp(bloc(MIGS[NUME_S0A], 'fn_ctc_carte_drept'))), 'sql', 's', 'true', 'true'],
    ['public.fn_ctc_carte_citire(bigint)', md5(corp(bloc(MIGS[NUME_CIT], 'fn_ctc_carte_citire'))), 'sql', 's', 'true', 'true'],
    ['public.fn_executie_proiect_permis(bigint, boolean)', md5(corp(bloc(SCHELET_S0B, 'fn_executie_proiect_permis'))), 'sql', 's', 'true', 'true'],
    ['public.fn_ctc_config_optiuni()', md5(corp(bloc(MIGS[NUME_S0A], 'fn_ctc_config_optiuni'))), 'sql', 'i', 'false', 'true'],
    ['public.fn_ctc_config_valori(text)', md5(corp(bloc(MIGS[NUME_S0A], 'fn_ctc_config_valori'))), 'sql', 'i', 'false', 'true'],
    ['public.fn_ctc_numerotare_valida(jsonb)', md5(corp(bloc(MIGS[NUME_S0A], 'fn_ctc_numerotare_valida'))), 'sql', 'i', 'false', 'true'],
    ['public.fn_ctc_volume_valide(text[])', md5(corp(bloc(MIGS[NUME_S0A], 'fn_ctc_volume_valide'))), 'sql', 'i', 'false', 'true'],
    ['public.fn_ctc_config_setari_valide(jsonb)', md5(corp(bloc(MIGS[NUME_S0A], 'fn_ctc_config_setari_valide'))), 'sql', 'i', 'false', 'true'],
    ['public.fn_ctc_config_noua(bigint, bigint, jsonb, text)', md5(corp(bloc(MIGS[NUME_ACC], 'fn_ctc_config_noua'))), 'plpgsql', 'v', 'true', 'true'],
    ['public.fn_ctc_pvla_optiuni()', md5(corp(bloc(MIGS[NUME_S4A], 'fn_ctc_pvla_optiuni'))), 'sql', 'i', 'false', 'true'],
    ['public.fn_ctc_pvla_reguli_valide(jsonb)', md5(corp(bloc(MIGS[NUME_S4A], 'fn_ctc_pvla_reguli_valide'))), 'plpgsql', 'i', 'false', 'true'],
    ['public.fn_ctc_pvla_intentie(uuid, text, text)', md5(corp(bloc(MIGS[NUME_S4A], 'fn_ctc_pvla_intentie'))), 'plpgsql', 'v', 'true', 'false'],
    ['public.fn_ctc_pvla_reguli_noua(uuid, bigint, integer, jsonb, text)', md5(corp(bloc(MIGS[NUME_S4A], 'fn_ctc_pvla_reguli_noua'))), 'plpgsql', 'v', 'true', 'true'],
    ['public.fn_ctc_carte_creare_drept()', md5(corp(bloc(MIGS[NUME_IMPL], 'fn_ctc_carte_creare_drept'))), 'sql', 's', 'true', 'true'],
    ['public.fn_ctc_implicite_refuz()', md5(corp(bloc(MIGS[NUME_IMPL], 'fn_ctc_implicite_refuz'))), 'plpgsql', 'v', 'false', 'false'],
    ['public.fn_ctc_carte_intentie_garda()', md5(corp(bloc(MIGS[NUME_IMPL], 'fn_ctc_carte_intentie_garda'))), 'plpgsql', 'v', 'false', 'false'],
    ['public.fn_ctc_carte_intentie(uuid, text, text)', md5(corp(bloc(MIGS[NUME_IMPL], 'fn_ctc_carte_intentie'))), 'plpgsql', 'v', 'true', 'false'],
    [`public.${SEMN_CREEAZA}`, md5(corp(bloc(MIGS[NUME_IMPL], 'fn_ctc_carte_creeaza'))), 'plpgsql', 'v', 'true', 'true'],
  ]
  const blocMig = asteptat.map(a => `          ('${a[0]}', '${a[1]}', '${a[2]}', '${a[3]}', ${a[4]}, ${a[5]})`).join(',\n') + '\n'
  const DA = '  -- >>> AMPRENTE DEPENDINTE (verificate de scripts/pglite/test_ctc_implicite_v2_local.mjs pe lanțul real)\n  IF EXISTS (SELECT 1 FROM (VALUES\n', DB = '        -- <<< AMPRENTE DEPENDINTE'
  const blocPrev = asteptat.map(a => `    ('${a[0].replace(/^public\.(\w+)\(.*$/, '$1')}', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('${a[0]}')), '${a[1]}'),`).join('\n') + '\n'
  const PA = '    -- >>> AMPRENTE PREVIEW (= AMPRENTE DEPENDINTE din migrare; verificat de proba PGlite)\n', PB = '    -- <<< AMPRENTE PREVIEW'
  if (process.argv.includes('--scrie-amprente')) {
    MIG = MIG.slice(0, MIG.indexOf(DA) + DA.length) + blocMig + MIG.slice(MIG.indexOf(DB))
    PREVIEW = PREVIEW.slice(0, PREVIEW.indexOf(PA) + PA.length) + blocPrev + PREVIEW.slice(PREVIEW.indexOf(PB))
    writeFileSync(join(ROOT, F_MIG), MIG); writeFileSync(join(ROOT, F_PREVIEW), PREVIEW); console.log('     (amprentele dependențelor rescrise în migrare și în preview)')
  }
  ok(intre(MIG, DA, DB) === blocMig, 'AMPRENTE DEPENDINTE din $pre$ = md5 pe corpurile din textul migrărilor S0a / 20270130b / S4a / 20270201a / scheletul 20261209a / 20270204b (19 funcții, atributele exacte)')
  ok(intre(PREVIEW, PA, PB) === blocPrev, 'AMPRENTE PREVIEW (secțiunea 0a) = aceleași 19 amprente')
  ok(asteptat[18][1] === 'b0f089e2cce499439a064635ffb5fb68' && REV_IMPL.includes("'corp_md5', 'b0f089e2cce499439a064635ffb5fb68'") && (MIG.match(/b0f089e2cce499439a064635ffb5fb68/g) || []).length === 2 && (REV.match(/b0f089e2cce499439a064635ffb5fb68/g) || []).length === 2,
    'md5-ul corpului 20270204b al fn_ctc_carte_creeaza (textul migrării) = DETALII din revenirea 20270204b; folosit în $pre$ + $post$ (migrare) și în antet + $post$ (revenire)')
  // lista celor 121 = v_straine din revenirea 20270201a (116) + v_noi din 20270204b (5); în migrare ($pre$ și $post$) și în revenire ($stare$ și $post$)
  const L116 = nume(listaIn(REV_CIT, 'v_straine')[0]), NOI_IMPL_TXT = nume(listaIn(MIGS[NUME_IMPL], 'v_noi')[0])
  const L121 = [...L116, ...NOI_IMPL_TXT]
  const lm = listaIn(MIG, 'v_straine').map(nume), lr = listaIn(REV, 'v_straine').map(nume)
  ok(L116.length === 116 && JSON.stringify(NOI_IMPL_TXT) === JSON.stringify(NOI_IMPL) && lm.length === 2 && lr.length === 2
    && [...lm, ...lr].every(l => l.length === 121 && JSON.stringify([...l].sort()) === JSON.stringify([...L121].sort())),
    'v_straine (migrare $pre$ + $post$, revenire $stare$ + $post$) = cele 116 din revenirea 20270201a + cele 5 din 20270204b (121)')
  const vn = listaIn(REV, 'v_noi').map(nume), va = listaIn(MIG, 'v_noi').map(nume), vat = listaIn(MIG, 'v_atinse').map(nume)
  ok(vn.length === 1 && JSON.stringify(vn[0]) === JSON.stringify(NOI) && va.length === 1 && JSON.stringify(va[0]) === JSON.stringify(NOI) && vat.length === 1 && JSON.stringify(vat[0]) === JSON.stringify(ATINSE)
    && NOI.every(f => bloc(MIG, f)) && !!bloc(MIG, 'fn_ctc_carte_creeaza'),
    'v_noi (migrare $post$, revenire $stare$) = fn_ctc_checklist_completeaza; v_atinse (migrare $post$) = + fn_ctc_carte_creeaza; ambele definite în migrare')
  // STRUCTURA 20270204b (în $pre$ al migrării și în $post$ al revenirii) = EXACT blocul din revenirea 20270204b
  const SA4 = '-- >>> STRUCTURA 20270204b', SB4 = '-- <<< STRUCTURA 20270204b'
  const randuri = t => intre(t, SA4, SB4).split('\n').filter(l => l.startsWith("      ('ctc_")).join('\n')
  ok(randuri(MIG) === randuri(REV_IMPL) && randuri(REV) === randuri(REV_IMPL) && randuri(REV_IMPL).split('\n').length === 2,
    'STRUCTURA 20270204b (migrare $pre$, revenire $post$) = blocul STRUCTURA din revenirea 20270204b (2 tabele)')
  ok((MIG.match(/^CREATE OR REPLACE FUNCTION public\./gm) || []).length === 1 && (MIG.match(/^CREATE FUNCTION public\./gm) || []).length === 1 && /^CREATE VIEW public\.v_ctc_config_implicite_active /m.test(MIG)
    && /^CREATE UNIQUE INDEX ctc_documente_carte_template_unitate_uq /m.test(MIG) && /^ALTER TABLE public\.ctc_config_implicite ADD COLUMN versiune /m.test(MIG) && !/CREATE TABLE/.test(MIG)
    && /^DROP FUNCTION public\.fn_ctc_checklist_completeaza\(bigint, jsonb\);$/m.test(REV) && /^DROP VIEW public\.v_ctc_config_implicite_active;$/m.test(REV)
    && /^DROP INDEX public\.ctc_documente_carte_template_unitate_uq;$/m.test(REV) && /^ALTER TABLE public\.ctc_config_implicite DROP COLUMN versiune;$/m.test(REV)
    && (REV.match(/^CREATE OR REPLACE FUNCTION public\./gm) || []).length === 1 && !/UPDATE public\.ctc_config_implicite/.test(MIG) && !/DELETE FROM public\.ctc_config_implicite/.test(MIG)
    && (REV.match(/DELETE FROM public\.ctc_config_implicite i WHERE i\.versiune = 2;/g) || []).length === 1 && !/UPDATE public\.ctc_config_implicite/.test(REV),
    'migrarea: 1 funcție nouă + 1 înlocuită, vederea, indexul, coloana; fără CREATE TABLE, fără UPDATE / DELETE pe implicite; revenirea le scoate pe toate (o singură ștergere: rândul v2)')
}

console.log('2. aplicarea prin runner + politicile deparsate + DETALII / STRUCTURA + dry-run + preview + regresii')
{
  const db = await bazaNoua()
  const s0 = await stare(db)
  const polCarti = (await db.query(POL_MD5('ctc_carti'))).rows[0].m, polDoc = (await db.query(POL_MD5('ctc_documente_carte'))).rows[0].m
  await db.exec('CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text, name text);')
  const fara = await dry(db)
  ok(!fara.ok && /t_drept FAIL: migrarea 20270206a nu e aplicata/.test(fara.eroare || '') && fara.neschimbat, 'dry-run pe baza fără 20270206a = eșec (t_drept), nimic rămas: ' + (fara.eroare || 'TRECE').slice(0, 90))
  // constantele deparsate: POLITICI_DOC_MD5 (migrare $pre$ + preview; calculată pe baza de DINAINTE, pe scheletul VERBATIM); POLITICI_CARTI_MD5 = cea din 20270204b
  const reD = /'[0-9a-f]{32}'(  -- POLITICI_DOC_MD5)/, reDP = /'[0-9a-f]{32}'(\),  -- POLITICI_DOC_MD5)/
  if (process.argv.includes('--scrie-amprente')) {
    MIG = MIG.replace(reD, `'${polDoc}'$1`); PREVIEW = PREVIEW.replace(reDP, `'${polDoc}'$1`)
    writeFileSync(join(ROOT, F_MIG), MIG); writeFileSync(join(ROOT, F_PREVIEW), PREVIEW); console.log('     (POLITICI_DOC_MD5 rescrisă)')
  }
  ok((MIG.match(reD) || [])[0] === `'${polDoc}'  -- POLITICI_DOC_MD5` && PREVIEW.includes(`'${polDoc}'),  -- POLITICI_DOC_MD5`), `POLITICI_DOC_MD5 (migrare $pre$, preview) = deparsarea politicilor ctc_documente_carte (20260930h + 20270123a + 20270201a) pe scheletul VERBATIM: ${polDoc}`)
  ok(polCarti === 'ad820016d2ec4b642f963ee8ef6a34cc' && MIG.includes(`'${polCarti}'  -- POLITICI_CARTI_MD5`) && PREVIEW.includes(`'${polCarti}'),  -- POLITICI_CARTI_MD5`), `POLITICI_CARTI_MD5 = cea din 20270204b (${polCarti}), în migrare și preview`)
  // preview (fără comenzile psql) pe baza de DINAINTE: toate amprentele „egal”; dublurile 0
  let prev
  try { prev = await db.exec(PREVIEW.split('\n').filter(l => !l.startsWith('\\')).join('\n')) } catch (e) { prev = e }
  const a0 = Array.isArray(prev) ? prev.find(r => r.fields?.some(f => f.name === 'egal')) : null
  const a2 = Array.isArray(prev) ? prev.find(r => r.fields?.some(f => f.name === 'grupuri_dublate')) : null
  ok(a0 && a0.rows.length === 25 && a0.rows.every(r => r.egal === true) && a2 && String(a2.rows[0].grupuri_dublate) === '0',
    'preview pe baza de dinainte: cele 25 de amprente cerute = egal; preflight 0 grupuri dublate' + (a0 ? ' ' + a0.rows.filter(r => !r.egal).map(r => r.ce).join(', ') : ': ' + String(prev?.message || '').slice(0, 160)))
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^20270206a: tabelele tinta obtinute/.test(n)) && a.note.some(n => /^20270206a: sfarsit la \d+ ms/.test(n)), 'aplicarea prin runner (L15 v2, 5000)' + (a.ok ? '' : ': ' + a.eroare))
  // DETALII din revenire = detaliul calculat al funcției noi + al celei înlocuite; STRUCTURA 20270206a = structura calculată a celor 2 tabele
  const det = (await db.query(DETALIU)).rows.filter(r => ATINSE.includes(r.nume))
  const linie = r => `      ('${r.fn.replace(/^public\./, '')}', '${r.nume}', jsonb_build_object(${['tip', 'limbaj', 'definer', 'volatil', 'strict', 'leakproof', 'proprietar', 'config', 'intoarce', 'acl', 'corp_md5'].map(k => `'${k}', '${r.d[k].replace(/'/g, "''")}'`).join(', ')}))`
  const asteptatDet = det.sort((x, y) => (x.nume < y.nume ? -1 : 1)).map(linie).join(',\n')
  const DA = '      -- >>> DETALII 20270206a (generate de scripts/pglite/test_ctc_implicite_v2_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', DB = '\n      -- <<< DETALII 20270206a'
  const struct = (await db.query(STRUCTURA)).rows
  const asteptatStr = struct.map(linieStructura).join(',\n')
  const SA = '      -- >>> STRUCTURA 20270206a (generate de scripts/pglite/test_ctc_implicite_v2_local.mjs --scrie-detalii)\n', SB = '\n      -- <<< STRUCTURA 20270206a'
  if (process.argv.includes('--scrie-detalii')) {
    REV = REV.slice(0, REV.indexOf(DA) + DA.length) + asteptatDet + REV.slice(REV.indexOf(DB))
    REV = REV.slice(0, REV.indexOf(SA) + SA.length) + asteptatStr + REV.slice(REV.indexOf(SB))
    writeFileSync(join(ROOT, F_REV), REV); console.log('     (DETALII + STRUCTURA 20270206a rescrise în ' + F_REV + ')')
  }
  ok(det.length === 2 && intre(REV, DA, DB) === asteptatDet, 'blocul DETALII 20270206a din revenire = detaliul calculat al celor 2 funcții atinse')
  ok(struct.length === 2 && intre(REV, SA, SB) === asteptatStr && struct[1].coloane.endsWith(',versiune:integer:true:-') && struct[1].constrangeri.includes('ctc_config_implicite_versiune_ck:c'),
    `blocul STRUCTURA 20270206a din revenire = structura calculată (${struct.map(r => r.t + ': ' + r.coloane.split(',').length + ' coloane, ' + r.constrangeri.split(',').length + ' constrângeri').join('; ')}); versiune ultima, fără default`)
  const corpuriMig = Object.fromEntries(ATINSE.map(f => [f, md5(corp(bloc(MIG, f)))]))
  ok(det.every(r => corpuriMig[r.nume] === r.d.corp_md5), 'corpurile din bază = textul migrării (2 funcții)')
  const s1 = JSON.parse(await stare(db)), s0j = JSON.parse(s0)
  const fnVechi = s1.fn.filter(r => !ATINSE.includes(r.nume)).map(r => JSON.stringify(r)).join() === s0j.fn.filter(r => r.nume !== 'fn_ctc_carte_creeaza').map(r => JSON.stringify(r)).join()
  const cr0 = s0j.fn.find(r => r.nume === 'fn_ctc_carte_creeaza').d, cr1 = s1.fn.find(r => r.nume === 'fn_ctc_carte_creeaza').d
  const crOk = Object.keys(cr0).every(k => k === 'corp_md5' || k === 'comentariu' || cr0[k] === cr1[k]) && cr0.corp_md5 !== cr1.corp_md5
  const dateOk = s1.carti === s0j.carti && s1.cfg === s0j.cfg && s1.reg === s0j.reg && s1.doc === s0j.doc && s1.chei === s0j.chei && s1.tg === s0j.tg && s1.pol === s0j.pol
  ok(fnVechi && crOk && dateOk && s1.col.endsWith(',versiune:integer:true') && s1.vedere !== '-' && s1.idx.includes('ctc_documente_carte_template_unitate_uq:CREATE UNIQUE INDEX'),
    `după aplicare: funcțiile neatinse identice (${fnVechi}), fn_ctc_carte_creeaza doar cu corpul / comentariul schimbat (${crOk}), datele / trigger-ele / politicile neatinse (${dateOk}), coloana versiune, vederea, indexul unic`)
  const d = await dry(db)
  ok(d.ok, `dry-run: ${BLOCURI_DRY.length} blocuri OK, ROLLBACK, nimic rămas` + (d.eroare ? ': ' + d.eroare : '') + (d.lipsa.length ? ' lipsă ' + d.lipsa.join(',') : ''))
  // regresiile vechi DUPĂ 20270206a (L25): dry-run-urile 20270130b / 20270131a / 20270201a trec neschimbate; dry-run-ul 20270204b e DEPĂȘIT (fixtura lui scrie
  // implicite fără versiune și așteaptă 10 setări necunoscute) → pică, fără urme; dry-run-ul 20270206a îl acoperă (t_implicite)
  for (const n of [NUME_ACC, NUME_S4A, NUME_CIT]) {
    const f = `supabase/tests/${n}_dryrun.sql`
    if (!existsSync(join(ROOT, f))) { ok(false, `regresia ${n}: dry-run-ul lipsește (${f})`); continue }
    const r = await dry(db, citeste(f), `DRY ${n.slice(0, 9)} `, ['TOTUL OK'])
    ok(r.ok, `regresia ${n}: dry-run-ul vechi trece după 20270206a, ROLLBACK, nimic rămas` + (r.eroare ? ': ' + r.eroare.slice(0, 160) : ''))
  }
  const r4 = await dry(db, citeste(`supabase/tests/${NUME_IMPL}_dryrun.sql`), 'DRY 20270204b ', ['TOTUL OK'])
  ok(!r4.ok && r4.neschimbat, 'dry-run-ul 20270204b după 20270206a = depășit (pică, fără urme; implicitele au acum versiune și v2): ' + (r4.eroare || 'TRECE').slice(0, 120))
  const re = await livreaza(db, MIG)
  ok(!re.ok && /20270206a: obiectele exista deja/.test(re.eroare), 'reaplicarea = refuz (obiectele există): ' + (re.eroare || 'APLICAT').slice(0, 110))
  // creare reală ca EDITOR pe proiectul C: configurația din implicitele v2 (intercalate, motivul cu versiunea, implicite_versiune 2); completarea checklist-ului: 2 rânduri, retry 0
  const c = await ca(db, 'EDITOR', CRE('00000000-0000-4000-8000-00000000c001', 3))
  const r = c.rows?.[0]?.r
  const cfg = r ? (await db.query(`SELECT locul_probelor, cuplari_dupa_proba_finala, motiv FROM public.ctc_carte_configuratii WHERE id = ${r.configuratie_id}`)).rows[0] : null
  ok(r && r.configuratie_versiune === 1 && r.implicite_versiune === 2 && r.motiv === 'implicitele profilului transgaz v1' && cfg?.locul_probelor === 'intercalate' && cfg?.cuplari_dupa_proba_finala === 'da' && cfg?.motiv === 'implicitele profilului transgaz v1 (implicite v2)',
    'EDITOR creează pe proiectul C: configurația din implicitele v2 (intercalate / da), motivul „… (implicite v2)”, implicite_versiune 2 ' + JSON.stringify(c).slice(0, 160))
  const k1 = await ca(db, 'EDITOR', COMPL(r?.carte_id ?? -1)), k2 = await ca(db, 'EDITOR', COMPL(r?.carte_id ?? -1))
  ok(k1.rows?.[0]?.r?.inserate === 2 && k1.rows?.[0]?.r?.existente_template === 2 && k2.rows?.[0]?.r?.inserate === 0 && k2.rows?.[0]?.r?.existente_template === 2,
    'EDITOR completează checklist-ul cărții noi: 2 inserate, retry 0 ' + JSON.stringify(k1).slice(0, 120))
  const rs = await ca(db, 'RESTRANS', COMPL(r?.carte_id ?? -1)), rsN = await ca(db, 'RESTRANS', COMPL(-1))
  ok(rs.code === '42501' && rsN.code === '42501' && rs.message === rsN.message, 'RESTRANS: cartea de pe un proiect nepermis și cartea inexistentă = același 42501 generic')
  const vz = await ca(db, 'EDITOR', `SELECT versiune, locul_probelor FROM public.v_ctc_config_implicite_active WHERE profil_versiune_id = ${PROFIL}`)
  const vn = await ca(db, 'NIMIC', 'SELECT count(*)::int AS n FROM public.v_ctc_config_implicite_active')
  ok(vz.rows?.length === 1 && vz.rows[0].versiune === 2 && vz.rows[0].locul_probelor === 'intercalate' && vn.rows?.[0]?.n === 0, 'vederea activă: EDITOR vede v2 (o linie); un cont fără modul nu vede nimic')
  await db.close()
}

console.log('3. livrarea L15 v2 completă: manifestul (ROLLBACK) = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaNoua()
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && await stare(b) === s0,
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270206a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18+ scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier: funcția nouă CREATĂ, RPC-ul de creare SCHIMBAT (nu creat / șters), vederea (relație + regula _RETURN + 2 tipuri +
  // cele 15 coloane) și indexul create, coloana versiune + CHECK-ul ei create, PK-ul SCHIMBAT (constrângerea și indexul lui), nimic șters, nimic pe alte obiecte
  const fn = revizuit.filter(x => x.startsWith('functie\t')), rel = revizuit.filter(x => x.startsWith('relatie\t')), col = revizuit.filter(x => x.startsWith('coloana\t'))
  const sterse = revizuit.filter(x => x.endsWith('\tsters'))
  ok(fn.length === 2 && fn.some(x => /fn_ctc_checklist_completeaza\(bigint,jsonb\)\tcreat$/.test(x)) && fn.some(x => /fn_ctc_carte_creeaza\(.*\tschimbat$/.test(x))
    && rel.length === 3 && rel.some(x => /public\.v_ctc_config_implicite_active\tcreat$/.test(x)) && rel.some(x => /public\.ctc_documente_carte_template_unitate_uq\tcreat$/.test(x)) && rel.some(x => /public\.ctc_config_implicite_pkey\tschimbat$/.test(x))
    && col.length === 16 && col.filter(x => /public\.ctc_config_implicite\.versiune\tcreat$/.test(x)).length === 1 && col.filter(x => /public\.v_ctc_config_implicite_active\.\w+\tcreat$/.test(x)).length === 15
    && revizuit.filter(x => x.startsWith('constrangere\t')).length === 2 && revizuit.some(x => /ctc_config_implicite_versiune_ck\tcreat$/.test(x)) && revizuit.some(x => /constrangere tabel public\.ctc_config_implicite\.ctc_config_implicite_pkey\tschimbat$/.test(x))
    && revizuit.filter(x => x.startsWith('tip\t')).length === 2 && revizuit.filter(x => x.startsWith('regula\t')).length === 1 && sterse.length === 0
    && revizuit.every(x => /^(functie|politica|trigger|constrangere|relatie|coloana|tip|regula)\t/.test(x))
    && revizuit.every(x => /ctc_config_implicite|ctc_documente_carte_template_unitate_uq|fn_ctc_checklist_completeaza|fn_ctc_carte_creeaza|v_ctc_config_implicite_active/.test(x)),
    `lista revizuită: funcția nouă creată + RPC-ul de creare schimbat, vederea (relație, regulă, 2 tipuri, 15 coloane) + indexul create, coloana versiune + CHECK-ul create, PK-ul schimbat; nimic șters; nicio politică / trigger (${revizuit.length} rânduri)`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && await stare(b) === s0, 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !/ctc_documente_carte_template_unitate_uq/.test(l)).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && await stare(b) === s0, 'manifest fără indexul unic = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_LIVRARE} ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
  `livrarea aprobată: diferența = manifestul; PLAFON_TIMP (${PLAFON_LIVRARE}); LOCK_TINUT declarat` + (j.ok ? '' : ': ' + j.eroare))
  const d = await dry(b)
  ok(d.ok, 'dry-run după livrarea prin runner: OK, nimic rămas' + (d.eroare ? ': ' + d.eroare : ''))
  await b.close()
}

console.log('4. refuzurile migrării și ale revenirii; aplicare → revenire → reaplicare')
const refuzMig = async (eticheta, pregatire, re, o = {}) => {
  const db = await bazaNoua(o)
  try {
    if (pregatire) await db.exec(pregatire)
    const s = await stare(db)
    const r = await livreaza(db, MIG)
    ok(!r.ok && re.test(r.eroare) && await stare(db) === s, `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 140)})`)
  } finally { await db.close() }
}
await refuzMig('20270204b neaplicată', null, /lipsesc tabelele cerute/, { impl: false })
await refuzMig('o funcție fn_ctc_ în plus (o migrare ulterioară)', `CREATE FUNCTION public.fn_ctc_zz_alta() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;`, /functii fn_ctc_ necunoscute.*fn_ctc_zz_alta/)
await refuzMig('corpul fn_ctc_carte_creeaza schimbat (nu e cel 20270204b)', `CREATE OR REPLACE FUNCTION public.${DEF_CREEAZA} RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`, /functiile chemate \/ inlocuite .* lipsesc sau nu au amprentele livrate/)
await refuzMig('o politică ctc_documente_carte schimbată', `ALTER POLICY ctc_documente_carte_insert ON public.ctc_documente_carte WITH CHECK (true);`, /politicile \/ RLS ctc_documente_carte sau ctc_carti nu sunt cele de azi/)
await refuzMig('un index în plus pe ctc_documente_carte', `CREATE INDEX zz_alt ON public.ctc_documente_carte (status);`, /indexurile ctc_documente_carte nu sunt cele de azi/)
await refuzMig('dubluri existente în checklist (preflight)', DUBLURI, /DUBLURI_CHECKLIST: 1 grupuri de pozitii dublate .* primele: carte 1 \/ pozitie 1 \/ unitate \(generala\): id-urile \d+,\d+; nimic schimbat/)
await refuzMig('implicitele v1 nu sunt exact seed-ul 20270204b', `ALTER TABLE public.ctc_config_implicite DISABLE TRIGGER trg_ctc_config_implicite_fara_modificare; UPDATE public.ctc_config_implicite SET sursa = 'altceva'; ALTER TABLE public.ctc_config_implicite ENABLE TRIGGER trg_ctc_config_implicite_fara_modificare;`, /implicitele nu sunt exact seed-ul 20270204b/)
await refuzMig('profilul transgaz v1 retras', `UPDATE public.ctc_profil_versiuni SET stare = 'retrasa' WHERE versiune = 1;`, /profilul transgaz v1 activ lipseste/)
await refuzMig('o vedere cu numele implicitelor active există deja', `CREATE VIEW public.v_ctc_config_implicite_active_x AS SELECT 1 AS x;`, /obiectele exista deja/)
{
  const db = await bazaNoua()
  const s0 = await stare(db)
  const a = await livreaza(db, MIG)
  const s1 = await stare(db)
  ok(a.ok, 'aplicare pentru revenire' + (a.ok ? '' : ': ' + a.eroare))
  ok(!(await revino(db, REV, { plafon: 5000 })).ok && await stare(db) === s1, 'revenirea cu plafonul 5000 = refuz (cere 2000)')
  ok(!(await revino(db, REV, { nume: NUME })).ok && await stare(db) === s1, 'revenirea cu marcajul migrării = refuz')
  ok(!(await revino(db, REV, { marcaj: false })).ok && await stare(db) === s1, 'revenirea fără marcaj = refuz')
  await db.exec(`CREATE FUNCTION public.fn_ctc_zz_alta() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;`)
  const vA = await revino(db)
  ok(!vA.ok && /functii fn_ctc_ necunoscute .*fn_ctc_zz_alta/.test(vA.eroare), 'revenirea cu o migrare ulterioară aplicată = refuz: ' + (vA.eroare || 'APLICAT').slice(0, 100))
  await db.exec('DROP FUNCTION public.fn_ctc_zz_alta()')
  await db.exec(`CREATE FUNCTION public.zz_depinde() RETURNS jsonb LANGUAGE sql AS $f$ SELECT public.fn_ctc_checklist_completeaza(1, '[]'::jsonb) $f$;`)
  const vD = await revino(db)
  ok(!vD.ok && /alte obiecte depind de vederea \/ RPC-ul \/ indexul 20270206a/.test(vD.eroare), 'revenirea cu un obiect străin care cheamă RPC-ul de completare = refuz: ' + (vD.eroare || 'APLICAT').slice(0, 100))
  await db.exec('DROP FUNCTION public.zz_depinde()')
  await db.exec(`CREATE VIEW public.zz_vedere AS SELECT * FROM public.v_ctc_config_implicite_active;`)
  const vV = await revino(db)
  ok(!vV.ok && /alte obiecte depind de vederea \/ RPC-ul \/ indexul 20270206a/.test(vV.eroare), 'revenirea cu o vedere străină peste vederea activă = refuz: ' + (vV.eroare || 'APLICAT').slice(0, 100))
  await db.exec('DROP VIEW public.zz_vedere')
  // implicite v3 (o migrare ulterioară de date) = revenirea refuză pe date; rândurile rămân
  const s0i = await stare(db)
  await db.exec(IMPLICITE_V3)
  const vI = await revino(db)
  ok(!vI.ok && /implicitele nu sunt exact v1 \(20270204b\) \+ v2 \(20270206a\) \(3 randuri/.test(vI.eroare) && (await db.query('SELECT count(*)::int AS n FROM public.ctc_config_implicite')).rows[0].n === 3,
    'revenirea cu implicite v3 adăugate după migrare = refuz pe date, implicitele păstrate: ' + (vI.eroare || 'APLICAT').slice(0, 110))
  await db.exec(CURATA_V3)
  ok(await stare(db) === s0i, 'după curățenia probei implicitelor v3: starea de dinainte')
  await db.exec(COLOANA_NOUA)
  const s0c = await stare(db)
  const vC = await revino(db)
  ok(!vC.ok && /structura tabelului ctc_config_implicite nu e cea livrata/.test(vC.eroare) && await stare(db) === s0c
     && (await db.query(`SELECT count(*)::int AS n FROM public.ctc_config_implicite WHERE observatii = 'decizie ulterioara'`)).rows[0].n === 2,
    'revenirea cu o coloană nouă (cu date prin DEFAULT) pe implicite = refuz pe structură, coloana păstrată: ' + (vC.eroare || 'APLICAT').slice(0, 110))
  await db.exec('ALTER TABLE public.ctc_config_implicite DROP COLUMN observatii')
  ok(await stare(db) === s0i, 'după curățenia probei coloanei noi: starea de dinainte')
  // definiția vederii schimbată de o migrare ulterioară (aceleași coloane, opțiuni, drepturi; doar SELECT-ul) = revenirea refuză; pusă la loc = starea de dinainte
  await db.exec(VEDERE_ASC)
  const s0v = await stare(db)
  const vV2 = await revino(db)
  ok(!vV2.ok && /definitia vederii v_ctc_config_implicite_active nu e cea livrata/.test(vV2.eroare) && await stare(db) === s0v, 'revenirea cu definiția vederii schimbată (doar SELECT-ul) = refuz, nimic schimbat: ' + (vV2.eroare || 'APLICAT').slice(0, 110))
  await db.exec('CREATE OR REPLACE VIEW public.v_ctc_config_implicite_active WITH (security_invoker = on) AS ' + SEL_VEDERE)
  ok(await stare(db) === s0i, 'după punerea la loc a definiției vederii: starea de dinainte')
  await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_checklist_completeaza(p_carte_id bigint, p_pozitii jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`)
  const s3 = await stare(db)
  const v3 = await revino(db)
  ok(!v3.ok && /starea nu e cea din 20270206a \(fn_ctc_checklist_completeaza\): corp_md5/.test(v3.eroare) && await stare(db) === s3, 'revenirea cu un corp schimbat după migrare = refuz, nimic schimbat: ' + (v3.eroare || 'APLICAT').slice(0, 100))
  await db.close()
  // revenirea curată: după o carte creată pe implicitele v2 și un checklist completat prin RPC (datele rămân; cele două rânduri de implicite → v1)
  const db2 = await bazaNoua()
  const s0b = await stare(db2)
  const a2 = await livreaza(db2, MIG)
  const s1b = await stare(db2)
  const c = await ca(db2, 'EDITOR', CRE('00000000-0000-4000-8000-00000000c011', 3))
  const k = await ca(db2, 'EDITOR', COMPL(c.rows?.[0]?.r?.carte_id ?? -1))
  const nDoc = (await db2.query('SELECT count(*)::int AS n FROM public.ctc_documente_carte')).rows[0].n
  const v = await revino(db2)
  const s2b = JSON.parse(await stare(db2)), s0bj = JSON.parse(s0b)
  const dupaFaraDate = { ...s2b, carti: 0, cfg: 0, reg: 0, doc: 0, chei: 0 }, inainteFaraDate = { ...s0bj, carti: 0, cfg: 0, reg: 0, doc: 0, chei: 0 }
  ok(a2.ok && c.rows && k.rows?.[0]?.r?.inserate === 2 && v.ok && JSON.stringify(dupaFaraDate) === JSON.stringify(inainteFaraDate)
     && s2b.carti === s0bj.carti + 1 && s2b.cfg === s0bj.cfg + 1 && s2b.doc === nDoc && s2b.impl === s0bj.impl && v.note.some(n => /starea de dinainte repusa/.test(n)) && v.note.some(n => /configuratii create din implicitele v2 \(raman, cu motivul lor\): 1/.test(n)),
    'revenirea după o carte pe implicitele v2 + checklist completat: starea de schemă EXACT cea de dinainte (funcții, trigger-e, politici, drepturi, constrângeri, indexuri, coloane, implicitele v1 identice); cartea, configurația și rândurile de checklist rămân' + (v.ok ? '' : ': ' + v.eroare))
  const v2 = await revino(db2)
  ok(!v2.ok && /migrarea 20270206a nu e aplicata/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a3 = await livreaza(db2, MIG)
  const s3b = JSON.parse(await stare(db2))
  ok(a3.ok && JSON.stringify({ ...s3b, carti: 0, cfg: 0, reg: 0, doc: 0, chei: 0 }) === JSON.stringify({ ...JSON.parse(s1b), carti: 0, cfg: 0, reg: 0, doc: 0, chei: 0 }), 're-aplicarea după revenire = aceeași schemă' + (a3.ok ? '' : ': ' + a3.eroare))
  const d = await dry(db2)
  ok(d.ok, 're-aplicarea după revenire + dry-run' + (d.eroare ? ': ' + d.eroare : ''))
  await db2.close()
}

console.log('5. mutanți: comportamentali (fără postcondiții: dry-run-ul îi prinde), structurali (postcondițiile îi prind), pe gărzile de stare')
const mutantComportamental = async (eticheta, inl) => {
  let text
  try { text = FARA_POST(aplica(MIG, inl)) } catch (e) { ok(false, `mutant ${eticheta}: nu se construiește (${e.message.slice(0, 100)})`); return }
  const db = await bazaNoua()
  try {
    const a = await livreaza(db, text)
    if (!a.ok) { ok(true, `mutant ${eticheta}: prins la aplicare (${a.eroare.slice(0, 100)})`); return }
    const d = await dry(db)
    ok(!d.ok, `mutant ${eticheta}: prins de dry-run (${d.ok ? 'NU a picat' : (d.eroare || 'lipsă ' + d.lipsa.join(',')).slice(0, 150)})`)
  } finally { await db.close() }
}
const RPC = bloc(MIG, 'fn_ctc_checklist_completeaza')
const PRE_ACCES = "  SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = p_carte_id;\n  IF v_c.id IS NULL OR NOT coalesce(public.fn_executie_proiect_permis(v_c.proiect_id, false), false) THEN\n    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';\n  END IF;\n"
const FINAL = (RPC.match(/  -- FINAL: înaintea rezultatului, după toate lock-urile[\s\S]*?\n  END IF;\n  RETURN jsonb_build_object\(/) || [])[0]
const HANDLER = (RPC.match(/  -- ÎNCADRARE fn_ctc_checklist_completeaza, handlerul[\s\S]*?\n  END;\n/) || [])[0]
await mutantComportamental('RPC completare fără PRE pe accesul la proiect (oracol: carte nepermisă ≠ inexistentă)', [[PRE_ACCES, "  SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = p_carte_id;\n  IF v_c.id IS NULL THEN\n    RAISE EXCEPTION 'ctc: cartea nu exista' USING ERRCODE = '22023';\n  END IF;\n"]])
await mutantComportamental('RPC completare fără FINAL (accesul retras înaintea rezultatului)', [[FINAL, '  RETURN jsonb_build_object(']])
await mutantComportamental('RPC completare fără handlerul încadrării (22023 după retragerea accesului)', [[HANDLER, "  EXCEPTION WHEN OTHERS THEN\n    RAISE;\n  END;\n"], ['  -- >>> ÎNCADRARE fn_ctc_checklist_completeaza', '  -- >>> ÎNCADRARE fn_ctc_checklist_completeaza (mutant)']])
await mutantComportamental('poziția altui template acceptată', [['             LEFT JOIN public.ctc_template_pozitii t ON t.id = x.template_pozitie_id AND t.template_id = v_c.template_id LOOP', '             LEFT JOIN public.ctc_template_pozitii t ON t.id = x.template_pozitie_id LOOP']])
await mutantComportamental('unitatea străină acceptată', [["    IF r.tronson IS NOT NULL AND NOT (r.tronson = ANY (coalesce(v_c.tronsoane, '{}'::text[]))) THEN", '    IF false THEN']])
await mutantComportamental('poziție nerepetabilă cu unitate acceptată', [['    IF NOT r.repetabil AND r.tronson IS NOT NULL THEN', '    IF false THEN']])
await mutantComportamental('dublurile din cerere acceptate (ON CONFLICT le înghite tăcut)', [["  IF (SELECT count(*) FROM jsonb_array_elements(p_pozitii) x) <> (SELECT count(DISTINCT (x ->> 'template_pozitie_id') || '|' || coalesce(x ->> 'tronson', '')) FROM jsonb_array_elements(p_pozitii) x) THEN", '  IF false THEN']])
await mutantComportamental('chei în plus în cerere acceptate (conținut din client ignorat tăcut)', [["       OR (SELECT count(*) FROM jsonb_object_keys(v_el)) <> 3\n", '']])
await mutantComportamental('seed-ul v2 cu locul probelor „grupate”', [["SELECT i.profil_versiune_id, 2, i.numerotare, i.plansa_pvla, i.forma_tabel_sudura, 'intercalate', 'da', 'da',", "SELECT i.profil_versiune_id, 2, i.numerotare, i.plansa_pvla, i.forma_tabel_sudura, 'grupate', 'da', 'da',"]])
await mutantComportamental('vederea activă = PRIMA versiune (ORDER BY versiune ASC)', [['   ORDER BY i.profil_versiune_id, i.versiune DESC;', '   ORDER BY i.profil_versiune_id, i.versiune ASC;']])
await mutantComportamental('fn_ctc_carte_creeaza citește tabelul, nu vederea (prima din două versiuni)', [['    SELECT i.* INTO v_impl FROM public.v_ctc_config_implicite_active i WHERE i.profil_versiune_id = p_profil_versiune_id;', '    SELECT i.* INTO v_impl FROM public.ctc_config_implicite i WHERE i.profil_versiune_id = p_profil_versiune_id ORDER BY i.versiune LIMIT 1;']])
await mutantComportamental('motivul configurației fără versiunea implicitelor', [["      v_motiv_cfg := format('%s (implicite v%s)', v_motiv, v_impl.versiune);", '      v_motiv_cfg := v_motiv;']])
await mutantComportamental('răspunsul fără implicite_versiune', [["      v_rez := v_rez || jsonb_build_object('configuratie_id', v_k.id, 'configuratie_versiune', v_k.versiune, 'implicite_versiune', v_impl.versiune);", "      v_rez := v_rez || jsonb_build_object('configuratie_id', v_k.id, 'configuratie_versiune', v_k.versiune);"]])
await mutantComportamental('indexul fără NULLS NOT DISTINCT (poziția generală dublabilă)', [['CREATE UNIQUE INDEX ctc_documente_carte_template_unitate_uq ON public.ctc_documente_carte (carte_id, template_pozitie_id, tronson) NULLS NOT DISTINCT WHERE template_pozitie_id IS NOT NULL;', 'CREATE UNIQUE INDEX ctc_documente_carte_template_unitate_uq ON public.ctc_documente_carte (carte_id, template_pozitie_id, tronson) WHERE template_pozitie_id IS NOT NULL;']])
await mutantComportamental('indexul fără predicat (pozițiile de mână, fără template, blocate)', [['CREATE UNIQUE INDEX ctc_documente_carte_template_unitate_uq ON public.ctc_documente_carte (carte_id, template_pozitie_id, tronson) NULLS NOT DISTINCT WHERE template_pozitie_id IS NOT NULL;', 'CREATE UNIQUE INDEX ctc_documente_carte_template_unitate_uq ON public.ctc_documente_carte (carte_id, template_pozitie_id, tronson) NULLS NOT DISTINCT;'], ["               ON CONFLICT (carte_id, template_pozitie_id, tronson) WHERE template_pozitie_id IS NOT NULL DO NOTHING", '               ON CONFLICT (carte_id, template_pozitie_id, tronson) DO NOTHING']])
await mutantComportamental('conținutul din cerere în loc de template (categoria din JSON)', [["               SELECT v_c.id, t.id, x.tronson, t.categorie, t.denumire_document, x.ordine, t.obligatoriu, 'lipsa'", "               SELECT v_c.id, t.id, x.tronson, t.categorie, t.denumire_document, x.ordine, NOT t.obligatoriu, 'lipsa'"]])
// PRE pe cartea FOR UPDATE înaintea validărilor de formă: echivalent comportamental în probe pe o singură sesiune → prins de verificarea structurii (secțiunea 0)
{
  const t = aplica(MIG, [['  SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = p_carte_id;\n  IF v_c.id IS NULL OR NOT coalesce(public.fn_executie_proiect_permis(v_c.proiect_id, false), false) THEN', '  SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = p_carte_id FOR UPDATE;\n  IF v_c.id IS NULL OR NOT coalesce(public.fn_executie_proiect_permis(v_c.proiect_id, false), false) THEN']])
  ok(!structuraCompl(t).ok, 'mutant RPC completare cu lock ÎNAINTEA încadrării (așteaptă înaintea refuzului generic): prins de verificarea structurii')
  const t2 = aplica(MIG, [[HANDLER, "  EXCEPTION WHEN OTHERS THEN\n    IF NOT coalesce(public.fn_ctc_carte_creare_drept(), false) THEN\n      RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';\n    END IF;\n    RAISE;\n  END;\n"]])
  ok(!structuraCompl(t2).ok, 'mutant handlerul fără condiția accesului la proiect (≠ FINAL): prins de verificarea structurii')
  // intercalările cu două sesiuni (poziția sursă editată între validare și copiere; inserarea directă vs FOR UPDATE) nu se pot proba pe o conexiune: le prinde
  // verificarea structurii (textul) aici și scriptul de concurență pe cluster (c_template_vs_rpc, c_lock_carte_vs_direct); garda L12 e probată COMPORTAMENTAL mai jos
  const t5 = aplica(MIG, [['  SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = p_carte_id FOR NO KEY UPDATE;', '  SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = p_carte_id FOR UPDATE;']])
  ok(!structuraCompl(t5).ok, 'mutant cartea FOR UPDATE în loc de FOR NO KEY UPDATE (ciclu cu verificarea FK a inserării directe): prins de verificarea structurii')
  const t6 = aplica(MIG, [["  PERFORM 1 FROM public.ctc_template_pozitii t WHERE t.id IN (SELECT (x ->> 'template_pozitie_id')::bigint FROM jsonb_array_elements(p_pozitii) x) ORDER BY t.id FOR SHARE;\n", '']])
  ok(!structuraCompl(t6).ok, 'mutant fără FOR SHARE pe pozițiile sursă (editabile între validare și copiere): prins de verificarea structurii')
  const t4 = aplica(MIG, [["  IF v_den = '' OR length(v_den) > 300 OR v_den ~ '[[:cntrl:]]' THEN", "  IF v_den = '' OR length(v_den) > 301 OR v_den ~ '[[:cntrl:]]' THEN"]])
  ok(!diferentaCreeaza(bloc(t4, 'fn_ctc_carte_creeaza'), bloc(MIGS[NUME_IMPL], 'fn_ctc_carte_creeaza')).ok, 'mutant: o linie NEMARCATĂ schimbată în corpul 20270204b al fn_ctc_carte_creeaza: prinsă de verificarea VERBATIM')
}
// garda L12 (fiecare poziție cerută există după INSERT), COMPORTAMENTAL (Jakarinos r2 P2): o completare efectiv INCOMPLETĂ — un trigger BEFORE INSERT străin pe
// checklist înghite (RETURN NULL) rândul pe tronson, ce ar face un trigger / o regulă adăugată ulterior de alt modul. Originalul refuză ATOMIC (P0001, niciun rând
// scris, nici cele care treceau de trigger); mutantul fără RAISE întoarce succes parțial (inserate 1) și lasă rândul → prins. Același caz pe PG17 real:
// c_rand_pierdut din scriptul de concurență.
{
  const RAND_PIERDUT = `CREATE FUNCTION public.zz_pierde_rand() RETURNS trigger LANGUAGE plpgsql AS $t$ BEGIN IF NEW.tronson IS NOT NULL THEN RETURN NULL; END IF; RETURN NEW; END $t$;
CREATE TRIGGER zz_pierde_rand BEFORE INSERT ON public.ctc_documente_carte FOR EACH ROW EXECUTE FUNCTION public.zz_pierde_rand();`
  const RAISE_L12 = "    RAISE EXCEPTION 'ctc: completarea checklist-ului nu a putut scrie toate pozițiile cerute (nimic păstrat)' USING ERRCODE = 'P0001';\n"
  const probaL12 = async text => {
    const db = await bazaNoua()
    try {
      const a = await livreaza(db, text)
      if (!a.ok) return { aplicat: false, eroare: a.eroare }
      const c = await ca(db, 'EDITOR', CRE('00000000-0000-4000-8000-00000000c012', 3))
      const carte = c.rows?.[0]?.r?.carte_id ?? -1
      const nr = async () => (await db.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE template_pozitie_id = 1)::int AS gen FROM public.ctc_documente_carte WHERE carte_id = ${carte}`)).rows[0]
      await db.exec(RAND_PIERDUT)
      const n0 = await nr()
      const k = await ca(db, 'EDITOR', COMPL(carte))
      const n1 = await nr()
      await db.exec('DROP TRIGGER zz_pierde_rand ON public.ctc_documente_carte; DROP FUNCTION public.zz_pierde_rand();')
      const k2 = await ca(db, 'EDITOR', COMPL(carte))
      return { aplicat: true, carte, n0, k, n1, k2, n2: await nr() }
    } finally { await db.close() }
  }
  const o = await probaL12(MIG)
  ok(o.aplicat && o.carte > 0 && o.n0.n === 0 && o.k.code === 'P0001' && /nu a putut scrie toate pozițiile cerute/.test(o.k.message) && o.n1.n === 0 && o.n1.gen === 0,
    `L12 original: completarea cu un rând înghițit de trigger = P0001, NIMIC scris (nici poziția generală, care trecea de trigger): ${o.aplicat ? JSON.stringify({ k: o.k.code, dupa: o.n1 }) : o.eroare}`)
  ok(o.aplicat && o.k2.rows?.[0]?.r?.inserate === 2 && o.n2.n === 2 && o.n2.gen === 1, `L12 original, martor: fără trigger aceeași completare trece (2 inserate): ${o.aplicat ? JSON.stringify({ r: o.k2.rows?.[0]?.r ?? o.k2, dupa: o.n2 }) : o.eroare}`)
  let m
  try { m = await probaL12(FARA_POST(aplica(MIG, [[RAISE_L12, '    NULL;\n']]))) } catch (e) { m = { aplicat: false, eroare: e.message } }
  ok(m.aplicat && m.k.rows?.[0]?.r?.inserate === 1 && m.n1.n === 1 && m.n1.gen === 1,
    `mutant fără RAISE-ul L12: ACELAȘI caz = „succes” parțial (inserate 1, poziția generală rămâne scrisă, cea pe tronson lipsește tăcut) → prins: ${m.aplicat ? JSON.stringify({ k: m.k.rows?.[0]?.r ?? m.k.code, dupa: m.n1 }) : m.eroare}`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [eticheta, inl, re] of [
  ['S1 vederea fără security_invoker', [['CREATE VIEW public.v_ctc_config_implicite_active WITH (security_invoker = on) AS', 'CREATE VIEW public.v_ctc_config_implicite_active AS']], /postconditie: vederea v_ctc_config_implicite_active/],
  ['S2 RPC-ul de completare SECURITY INVOKER', [['CREATE FUNCTION public.fn_ctc_checklist_completeaza(p_carte_id bigint, p_pozitii jsonb) RETURNS jsonb\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$', 'CREATE FUNCTION public.fn_ctc_checklist_completeaza(p_carte_id bigint, p_pozitii jsonb) RETURNS jsonb\nLANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$']], /postconditie: functia public\.fn_ctc_checklist_completeaza/],
  ['S3 EXECUTE pentru anon pe RPC', [['GRANT EXECUTE ON FUNCTION public.fn_ctc_checklist_completeaza(bigint, jsonb) TO authenticated;', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_checklist_completeaza(bigint, jsonb) TO authenticated, anon;']], /postconditie: functia public\.fn_ctc_checklist_completeaza/],
  ['S4 indexul fără UNIQUE', [['CREATE UNIQUE INDEX ctc_documente_carte_template_unitate_uq ON public.ctc_documente_carte', 'CREATE INDEX ctc_documente_carte_template_unitate_uq ON public.ctc_documente_carte'], ["               ON CONFLICT (carte_id, template_pozitie_id, tronson) WHERE template_pozitie_id IS NOT NULL DO NOTHING\n", '']], /postconditie: indexul unic ctc_documente_carte_template_unitate_uq/],
  ['S5 seed-ul v2 cu volumele schimbate', [["       i.locul_etalonarilor, i.isc_pe_fd, i.informare_autoritati, i.pachet_proba, i.pachet_lansare, i.volume,\n       'Decizia owner-ului din 05.12.2026", "       i.locul_etalonarilor, i.isc_pe_fd, i.informare_autoritati, i.pachet_proba, i.pachet_lansare, ARRAY['conducta', 'constructii']::text[],\n       'Decizia owner-ului din 05.12.2026"]], /postconditie: seed-ul implicitelor/],
  ['S6 GRANT INSERT pe vedere pentru clienți', [['GRANT SELECT ON public.v_ctc_config_implicite_active TO authenticated;', 'GRANT SELECT, INSERT ON public.v_ctc_config_implicite_active TO authenticated;']], /postconditie: vederea v_ctc_config_implicite_active/],
  ['S7 DEFAULT-ul păstrat pe versiune', [['ALTER TABLE public.ctc_config_implicite ALTER COLUMN versiune DROP DEFAULT;\n', '']], /postconditie: structura ctc_config_implicite/],
  ['S8 RPC-ul cheamă o funcție nepermisă', [['  IF NOT public.fn_ctc_carte_creare_drept() THEN\n    RAISE EXCEPTION \'%\', m_generic USING ERRCODE = \'42501\';\n  END IF;\n  SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = p_carte_id;', '  IF NOT public.fn_ctc_carte_creare_drept() OR NOT public.fn_ctc_carte_citire(p_carte_id) THEN\n    RAISE EXCEPTION \'%\', m_generic USING ERRCODE = \'42501\';\n  END IF;\n  SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = p_carte_id;']], /postconditie: functiile atinse cheama in afara/],
  ['S9 PK-ul rămas pe profil_versiune_id (fără versiune)', [['ALTER TABLE public.ctc_config_implicite DROP CONSTRAINT ctc_config_implicite_pkey;\nALTER TABLE public.ctc_config_implicite ADD CONSTRAINT ctc_config_implicite_pkey PRIMARY KEY (profil_versiune_id, versiune);\n', '']], /duplicate key|postconditie: structura ctc_config_implicite/],
  ['S10 o funcție fn_ctc_ nouă în plus', [['-- ─── 8. Postcondiții', 'CREATE FUNCTION public.fn_ctc_zz() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;\n-- ─── 8. Postcondiții']], /postconditie: \d+ functii fn_ctc_ noi/],
  ['S11 fn_ctc_carte_creeaza nu mai e înlocuită (corpul 20270204b rămâne)', [[bloc(MIG, 'fn_ctc_carte_creeaza'), bloc(MIGS[NUME_IMPL], 'fn_ctc_carte_creeaza').replace(/^CREATE FUNCTION/, 'CREATE OR REPLACE FUNCTION')]], /postconditie: .*fn_ctc_carte_creeaza nu are corpul 20270206a/],
]) {
  const db = await bazaNoua()
  const s = await stare(db)
  let r
  try { r = await livreaza(db, aplica(MIG, inl)) } catch (e) { r = { ok: true, eroare: 'mutant: ' + e.message } }
  ok(!r.ok && re.test(r.eroare) && await stare(db) === s, `${eticheta}: refuzat de postcondiții (${(r.eroare || 'APLICAT').slice(0, 110)})`)
  await db.close()
}
console.log('   pe gărzile de stare ale migrării și ale revenirii (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${await stare(db)}` } finally { await db.close() }
}
const SCEN = {
  faraL15: (db, t) => livreaza(db, t, { ag: false }),
  dubluri: async (db, t) => { await db.exec(DUBLURI); return livreaza(db, t) },
  creeazaSchimbat: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.${DEF_CREEAZA} RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`); return livreaza(db, t) },
  strain: async (db, t) => { await db.exec(`CREATE FUNCTION public.fn_ctc_zz_alta() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;`); return livreaza(db, t) },
  politica: async (db, t) => { await db.exec(`ALTER POLICY ctc_documente_carte_insert ON public.ctc_documente_carte WITH CHECK (true);`); return livreaza(db, t) },
  revCorp: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_checklist_completeaza(p_carte_id bigint, p_pozitii jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`); return revino(db, t) },
  revDepinde: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE VIEW public.zz_vedere AS SELECT * FROM public.v_ctc_config_implicite_active;`); return revino(db, t) },
  revImpl3: async (db, t) => { await livreaza(db, MIG); await db.exec(IMPLICITE_V3); return revino(db, t) },
  revColoana: async (db, t) => { await livreaza(db, MIG); await db.exec(COLOANA_NOUA); return revino(db, t) },
  revVedere: async (db, t) => { await livreaza(db, MIG); await db.exec(VEDERE_ASC); return revino(db, t) },
}
for (const [eticheta, fisier, inl, scenariu] of [
  ['P1 migrare: fără garda AMPRENTA_GLOBALA', 'mig', [["    RAISE EXCEPTION '20270206a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';\n", '']], 'faraL15'],
  ['P2 migrare: fără amprentele funcțiilor chemate / înlocuite', 'mig', [["    RAISE EXCEPTION '20270206a: functiile chemate / inlocuite (S0a / 20270130b / S4a / 20270201a / fn_executie_proiect_permis / 20270204b) lipsesc sau nu au amprentele livrate; nimic schimbat';", '    NULL;']], 'creeazaSchimbat'],
  ['P3 migrare: fără inventarul celor 121', 'mig', [["    RAISE EXCEPTION '20270206a: functii fn_ctc_ necunoscute (in afara celor 121 de dupa 20270204b): %; nimic schimbat', v_necunoscute;", '    NULL;']], 'strain'],
  ['P4 migrare: fără preflight-ul dublurilor (indexul pică brut)', 'mig', [["  IF v_n > 0 THEN\n    RAISE EXCEPTION '20270206a: DUBLURI_CHECKLIST:", "  IF false THEN\n    RAISE EXCEPTION '20270206a: DUBLURI_CHECKLIST:"]], 'dubluri'],
  ['P5 migrare: fără verificarea politicilor checklist-ului', 'mig', [["    RAISE EXCEPTION '20270206a: politicile / RLS ctc_documente_carte sau ctc_carti nu sunt cele de azi, ori regula de INSERT pe checklist difera de cea pe ctc_carti (dreptul RPC-ului e scris pe ea); nimic schimbat';", '    NULL;']], 'politica'],
  ['R1 revenire: fără corp_md5', 'rev', [["     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270206a revenire: starea nu e cea din 20270206a (%): %; nimic schimbat', r.nume, v_rau;",
    "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270206a revenire: starea nu e cea din 20270206a (%): %; nimic schimbat', r.nume, v_rau;"]], 'revCorp'],
  ['R2 revenire: fără verificarea dependențelor', 'rev', [["    RAISE EXCEPTION '20270206a revenire: alte obiecte depind de vederea / RPC-ul / indexul 20270206a; nimic schimbat';", '    NULL;']], 'revDepinde'],
  ['R3 revenire: fără compararea implicitelor cu v1 + v2 (v3 ar rămâne pe cheia lui v1)', 'rev', [["    RAISE EXCEPTION '20270206a revenire: implicitele nu sunt exact v1 (20270204b) + v2 (20270206a) (% randuri; versiuni noi dintr-o migrare ulterioara se revin intai); nimic schimbat', v_n;", '    NULL;']], 'revImpl3'],
  ['R4 revenire: fără verificarea structurii tabelelor (coloana nouă ar rămâne)', 'rev', [["      RAISE EXCEPTION '20270206a revenire: structura tabelului % nu e cea livrata (coloane / constrangeri / indexuri schimbate de o migrare ulterioara: se revine intai ea); nimic schimbat', r.t;", '      NULL;']], 'revColoana'],
  ['R5 revenire: fără compararea definiției vederii (o vedere redefinită ar fi ștearsă)', 'rev', [["    RAISE EXCEPTION '20270206a revenire: definitia vederii v_ctc_config_implicite_active nu e cea livrata (schimbata de o migrare ulterioara: se revine intai ea); nimic schimbat';", '    NULL;']], 'revVedere'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro), `${eticheta} prins: original «${ro.slice(0, 90)}» ≠ mutant «${rm.slice(0, 90)}»`)
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
