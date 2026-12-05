// Proba LOCALĂ a migrării 20270204b (CTC: implicitele configurației pe profil + crearea cărții cu implicitele profilului aplicate ATOMIC) pe PGlite —
// NU atinge nicio bază reală.
// Baza = producția de după 20270201a: scheletele S0a / S0b / S9a + migrările 20270122a, 20270123a, 20270126a, 20270127a, 20270129a, 20270130a, 20270130b,
//   20270131a, 20270201a REALE, livrate prin pașii runnerului (ca proba 20270201a). 20270204b rulează ca runnerul: plafonul STANDARD 5000 + marcajele
//   prologului + PAȘII REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin); revenirea cu 2000.
// 0. Validatorul runnerului (5000 fără --plafon-extins; 2000), fișierele LF fără BOM, detectorul porților Izometrie, LOCK-ul static (o linie; setul de ZI din
//    text), sintaxa scriptului de concurență, structura RPC-ului (PRE → ÎNCADRARE → RETRY → FINAL → handler EXACT).
// 1. Sursele independente: amprentele funcțiilor chemate = corpurile din textul migrărilor anterioare (--scrie-amprente le rescrie în migrare și în preview);
//    lista celor 116 = v_straine din revenirea 20270201a; amprentele deparsate (politicile ctc_carti, politica jurnalului) = cele calculate aici; DETALII din
//    revenire = detaliul calculat al celor 5 funcții (--scrie-detalii).
// 2. Aplicarea prin runner + dry-run-ul de pe clonă (toate blocurile, ROLLBACK, nimic rămas); dry-run-ul pe baza fără 20270204b = eșec; preview-ul (fără
//    comenzile psql) pe baza de dinainte: toate amprentele „egal”; reaplicarea = refuz.
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită (--scrie-obiecte); GLOBAL greșit / manifest incomplet = refuzul RUNNERULUI; livrarea
//    aprobată + garda finală.
// 4. Refuzurile migrării / revenirii (nimic schimbat); aplicare → revenire (= starea de dinainte EXACT) → reaplicare; refuzul revenirii cu chei scrise.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: dry-run-ul îi prinde), structurali (postcondițiile îi prind), pe gărzile de stare ale migrării și revenirii.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_ctc_implicite_profil_local.mjs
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
const TMP = mkdtempSync(join(tmpdir(), 'impl_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270204b_ctc_implicite_profil_carte', NUME_REV = NUME + '_ROLLBACK'
const NUME_S0A = '20270122a_ctc_carte_schelet', NUME_S0B = '20270123a_ctc_registru_documente', NUME_S9A = '20270126a_ctc_wps_sudori', NUME_S9AP = '20270127a_ctc_poanson_separator'
const NUME_S6 = '20270129a_ctc_subtraversari', NUME_S6C = '20270130a_ctc_subtraversari_tcf_planse', NUME_ACC = '20270130b_ctc_acces_proiect_carte', NUME_S4A = '20270131a_ctc_pvla_catalog'
const NUME_CIT = '20270201a_ctc_citire_proiect_carte'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_PREVIEW = `supabase/tests/${NUME}_preview.sql`
const F_CONC = `supabase/tests/${NUME}_concurenta.sh`, F_TEST = 'scripts/pglite/test_ctc_implicite_profil_local.mjs'
const SCHELET_S0A = citeste(`supabase/tests/${NUME_S0A}_schelet.sql`), SCHELET_S0B = citeste(`supabase/tests/${NUME_S0B}_schelet.sql`), SCHELET_S9A = citeste(`supabase/tests/${NUME_S9A}_schelet.sql`)
const MIGS = Object.fromEntries([NUME_S0A, NUME_S0B, NUME_S9A, NUME_S9AP, NUME_S6, NUME_S6C, NUME_ACC, NUME_S4A, NUME_CIT].map(n => [n, citeste(`supabase/migrations/${n}.sql`)]))
const REV_CIT = citeste(`supabase/revenire/${NUME_CIT}_ROLLBACK.sql`)
const MIG_HR = citeste('supabase/migrations/20261018a_hr_decizii_registru.sql')
let MIG = citeste(F_MIG), REV = citeste(F_REV), PREVIEW = citeste(F_PREVIEW)
const DRY = citeste(F_DRY)
const intre = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i + a.length); return i < 0 || j < 0 ? null : t.slice(i + a.length, j) }
const listaIn = (t, nume) => [...t.matchAll(new RegExp(`${nume} constant text\\[\\] := ARRAY\\[([^\\]]*)\\]`, 'g'))].map(m => m[1].replace(/\s+/g, ' ').trim())
const nume = l => l.split(',').map(x => x.trim().replace(/'/g, ''))
const NOI = ['fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza']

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
// aceleași date ca proba 20270201a (+ un template activ); RESTRANS = editor CTC restrâns în Execuție la proiectul 2 (B)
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
// baza = producția de după 20270201a (lanțul complet prin runner); opțional fără 20270201a
async function bazaNoua ({ citire = true } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET_S0A); await db.exec(SCHELET_S0B); await db.exec(SCHELET_S9A); await db.exec(HR_AZI); await db.exec(DATE)
  const lant = [[NUME_S0A, PLAFON_STANDARD], [NUME_S0B, PLAFON_STANDARD], [NUME_S9A, PLAFON_EXTINS], [NUME_S9AP, PLAFON_STANDARD], [NUME_S6, PLAFON_EXTINS],
    [NUME_S6C, PLAFON_EXTINS], [NUME_ACC, PLAFON_EXTINS], [NUME_S4A, PLAFON_EXTINS], ...(citire ? [[NUME_CIT, PLAFON_EXTINS]] : [])]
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
const POL_CARTI_MD5 = `SELECT md5(string_agg(p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
    || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\\n' ORDER BY p.polname COLLATE "C")) AS m
  FROM pg_policy p WHERE p.polrelid = 'public.ctc_carti'::regclass`
const stare = async db => {
  const r = (await db.query(DETALIU)).rows
  const t = (await db.query(`SELECT (SELECT string_agg(tgname::text || ':' || tgfoid::regprocedure::text || ':' || tgtype || ':' || tgenabled::text || ':' || tgdeferrable::text, ',' ORDER BY tgname::text)
      FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'ctc\\_%')) AS tg,
    (SELECT string_agg(polname::text || ':' || polcmd::text || ':' || coalesce(pg_get_expr(polqual, polrelid), '-') || ':' || coalesce(pg_get_expr(polwithcheck, polrelid), '-'), ',' ORDER BY polname::text)
      FROM pg_policy WHERE polrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'ctc\\_%')) AS pol,
    (SELECT string_agg(c.relname::text || ':' || coalesce(c.relacl::text, '-') || ':' || coalesce(c.reloptions::text, '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname::text) FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE '%ctc\\_%') AS rel,
    (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname COLLATE "C") FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ctc_config_implicite', 'ctc_carte_intentii', 'ctc_carti')) AS con,
    (SELECT count(*) FROM public.ctc_carti) AS carti, (SELECT count(*) FROM public.ctc_carte_configuratii) AS cfg, (SELECT count(*) FROM public.ctc_pvla_reguli) AS reg,
    coalesce((SELECT count(*)::text FROM pg_class WHERE relname = 'ctc_config_implicite'), '0') AS impl`)).rows[0]
  return JSON.stringify({ fn: r, ...t })
}
// apel ca un cont, în tranzacția lui; COMMIT separat: { rows } / { code, message }
async function ca (db, cont, sql, { proba = false } = {}) {
  await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${U[cont]}', true); SELECT set_config('request.jwt.claims', '{"sub": "${U[cont]}", "role": "authenticated"}', true);`)
  let r
  try { r = await db.query(sql) } catch (e) { await db.exec('ROLLBACK'); return { code: e.code ?? 'JS', message: e.message } }
  try { await db.exec(proba ? 'ROLLBACK' : 'COMMIT'); return { rows: r.rows } } catch (e) { try { await db.exec('ROLLBACK') } catch { /* închisă */ } return { code: e.code ?? 'JS', message: e.message } }
}
const BLOCURI_DRY = ['t_drept OK', 't_creare OK', 't_citire OK', 't_reincercare OK', 't_in_timpul OK', 'TOTUL OK']
const NUMARA = `SELECT (SELECT count(*) FROM public.profiles)::int AS p, (SELECT count(*) FROM public.ctc_carti)::int AS c, (SELECT count(*) FROM public.executie_proiecte)::int AS ep,
  (SELECT count(*) FROM public.ctc_carte_configuratii)::int AS k, (SELECT count(*) FROM public.ctc_pvla_reguli)::int AS g, (SELECT count(*) FROM public.ctc_profiluri)::int AS pr,
  (SELECT count(*) FROM public.ctc_templates)::int AS t, (SELECT count(*) FROM public.executie_acces_proiect)::int AS a,
  coalesce((SELECT count(*)::text FROM pg_class WHERE relname = 'ctc_config_implicite'), '0') AS impl, (SELECT count(*) FROM pg_proc WHERE proname LIKE 'pv\\_%')::int AS z`
async function dry (db, text = DRY) {
  const note = []
  const inainte = await db.query(NUMARA)
  let eroare = null
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const dupa = await db.query(NUMARA)
  const lipsa = BLOCURI_DRY.filter(t => !note.some(n => n.startsWith('DRY 20270204b ' + t)))
  return { ok: !eroare && lipsa.length === 0 && JSON.stringify(inainte.rows[0]) === JSON.stringify(dupa.rows[0]), eroare, lipsa, note }
}
// structura tabelelor noi, exact cum o calculează revenirea (aceleași expresii): coloane (tip / NOT NULL / default, în ordine), constrângeri (nume:fel, FĂRĂ
// cele NOT NULL de tip 'n' — există doar în pg_constraint pe PG 18, nu pe PG 17 al producției; NOT NULL e în attnotnull), indexuri (nume)
const STRUCTURA = `SELECT t,
  (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY a.attnum)
     FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = to_regclass('public.' || t) AND a.attnum > 0 AND NOT a.attisdropped) AS coloane,
  (SELECT string_agg(k.conname || ':' || k.contype::text, ',' ORDER BY k.conname COLLATE "C") FROM pg_constraint k WHERE k.conrelid = to_regclass('public.' || t) AND k.contype <> 'n') AS constrangeri,
  (SELECT string_agg(i.indexname, ',' ORDER BY i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename = t) AS indexuri
  FROM unnest(ARRAY['ctc_carte_intentii', 'ctc_config_implicite']) t ORDER BY t`
// o coloană nouă cu date puse prin DEFAULT (ce ar face o migrare ulterioară de schemă, fără funcții noi): revenirea 20270204b trebuie să refuze (DROP TABLE ar șterge-o)
const COLOANA_NOUA = `ALTER TABLE public.ctc_config_implicite ADD COLUMN observatii text NOT NULL DEFAULT 'decizie ulterioara';`
// implicite NOI pe o versiune de profil nouă (ce ar face o migrare ulterioară de date, fără funcții noi): revenirea 20270204b trebuie să le refuze
const IMPLICITE_V2 = `INSERT INTO public.ctc_profiluri (cod, denumire) VALUES ('zz_impl2', 'Profil proba implicite v2');
INSERT INTO public.ctc_profil_versiuni (profil_id, versiune, stare, sursa) SELECT id, 1, 'activa', 'proba PGlite' FROM public.ctc_profiluri WHERE cod = 'zz_impl2';
INSERT INTO public.ctc_config_implicite (profil_versiune_id, numerotare, plansa_pvla, forma_tabel_sudura, locul_probelor, cuplari_dupa_proba_finala, inchidere_dupa_proba_finala,
                                         locul_etalonarilor, isc_pe_fd, informare_autoritati, pachet_proba, pachet_lansare, volume, sursa)
SELECT v.id, i.numerotare, i.plansa_pvla, i.forma_tabel_sudura, 'grupate', i.cuplari_dupa_proba_finala, i.inchidere_dupa_proba_finala, i.locul_etalonarilor, i.isc_pe_fd,
       i.informare_autoritati, i.pachet_proba, i.pachet_lansare, i.volume, 'proba PGlite: implicite v2'
  FROM public.ctc_config_implicite i, public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'zz_impl2';`
const CRE = (cheie, proiect, den = 'Cartea proba', profil = '(SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = \'transgaz\' AND v.versiune = 1)') =>
  `SELECT public.fn_ctc_carte_creeaza('${cheie}'::uuid, ${profil}, ${proiect}, NULL, (SELECT min(id) FROM public.ctc_templates WHERE activ), '${den}', NULL, NULL, NULL, NULL, NULL, ARRAY['T1']::text[]) AS r`

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. validatorul runnerului, fișierele, detectorul porților, LOCK-ul static, concurența (sintaxa), structura RPC-ului')
const LOCK = 'LOCK TABLE public.ctc_profil_versiuni IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
const LOCK_REV1 = 'LOCK TABLE public.ctc_carte_intentii, public.ctc_config_implicite IN ACCESS EXCLUSIVE MODE NOWAIT;'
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
  ok(liniiM.length === 1 && liniiM[0] === LOCK && MIG.indexOf(LOCK) > MIG.indexOf('END $pre$;') && MIG.indexOf(LOCK) < MIG.indexOf('DO $stare$') && !/EXECUTE\s+'LOCK/i.test(MIG),
    'migrarea: UN SINGUR LOCK, static, la nivelul de sus, ÎNAINTEA verificărilor de stare ($stare$); nimic dinamic')
  const liniiR = REV.split('\n').filter(l => /^\s*LOCK /.test(l))
  ok(liniiR.length === 2 && liniiR[0] === LOCK_REV1 && liniiR[1] === LOCK && REV.indexOf(LOCK_REV1) > REV.indexOf('END $pre$;') && REV.indexOf(LOCK) < REV.indexOf('DO $stare$'),
    'revenirea: DOUĂ LOCK-uri statice (tabelele noi ACCESS EXCLUSIVE, apoi ținta FK-ului), înaintea verificărilor de stare')
  const zm = ziRelatii(join(ROOT, F_MIG)), zr = ziRelatii(join(ROOT, F_REV))
  ok(zm.ok && zm.out === 'public.ctc_profil_versiuni' && zr.ok && zr.out.split('\n').sort().join(',') === 'public.ctc_carte_intentii,public.ctc_config_implicite,public.ctc_profil_versiuni',
    `verificarea de zi a runnerului (ag_zi_relatii) citește setul din text: migrare „${zm.out}”, revenire „${zr.out.replace(/\n/g, ', ')}”` + (zm.ok ? '' : ' ' + zm.out.slice(0, 160)))
  const fDin = join(TMP, 'lock_dinamic.sql')
  writeFileSync(fDin, MIG.replace(LOCK, "DO $d$ BEGIN EXECUTE 'LOCK TABLE public.ctc_profil_versiuni IN SHARE ROW EXCLUSIVE MODE NOWAIT'; END $d$;"))
  const zd = ziRelatii(fDin)
  ok(!zd.ok, 'martor: LOCK-ul în SQL dinamic = refuz de zi: ' + zd.out.split('\n')[0].slice(0, 140))
  let sh
  try { sh = { ok: true, out: execFileSync('bash', ['-n', join(ROOT, F_CONC)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } } catch (e) { sh = { ok: false, out: String(e.stderr || e.message) } }
  ok(sh.ok, 'scriptul de concurență trece verificarea de sintaxă bash -n' + (sh.ok ? '' : ': ' + sh.out.slice(0, 160)))
  const st = structuraRpc(MIG)
  ok(st.ok, `RPC-ul: PRE (3 refuzuri generice: drept de creare, acces la proiect, scriere CTC cu profil) → ÎNCADRARE imediat după (nimic care așteaptă / scrie înainte) → cheia → RETRY (cartea recitită, proiectul ACTUAL, condiția lui FINAL) → FINAL (proiectul EFECTIV) → RETURN → handler EXACT (condiția pe proiectul cererii + traducerea 23505) înaintea END (${st.poz})`)
}
// structura RPC-ului (verificată pe TEXT, deci și pe mutanți): PRE (3 verificări) → ÎNCADRARE (BEGIN) → validări → cheia → RETRY (reverificare înaintea
// rezultatului vechi) → scrieri → FINAL → RETURN → handler EXACT
function structuraRpc(textMig) {
  const rpc = bloc(textMig, 'fn_ctc_carte_creeaza').split('\n')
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
  // RETRY: cartea rezultată recitită (proiectul ACTUAL), lipsă = 42501, apoi EXACT condiția lui FINAL; handlerul: diagnosticul constrângerii, condiția
  // cu proiectul CERERII (cartea poate nu există încă), traducerea 23505 pe indexul unic al proiectului, RAISE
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

console.log('1. sursele independente: amprentele chemate, lista celor 116, politicile deparsate, DETALII din revenire')
{
  // amprentele funcțiilor chemate = corpurile din TEXTUL migrărilor care le-au livrat (nu din baza aplicată)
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
  ]
  const blocMig = asteptat.map(a => `          ('${a[0]}', '${a[1]}', '${a[2]}', '${a[3]}', ${a[4]}, ${a[5]})`).join(',\n') + '\n'
  const DA = '  -- >>> AMPRENTE DEPENDINTE (verificate de scripts/pglite/test_ctc_implicite_profil_local.mjs pe lanțul real)\n  IF EXISTS (SELECT 1 FROM (VALUES\n', DB = '        -- <<< AMPRENTE DEPENDINTE'
  const blocPrev = asteptat.map(a => `    ('${a[0].replace(/^public\.(\w+)\(.*$/, '$1')}', (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('${a[0]}')), '${a[1]}'),`).join('\n') + '\n'
  const PA = '    -- >>> AMPRENTE PREVIEW (= AMPRENTE DEPENDINTE din migrare; verificat de proba PGlite)\n', PB = '    -- <<< AMPRENTE PREVIEW'
  if (process.argv.includes('--scrie-amprente')) {
    MIG = MIG.slice(0, MIG.indexOf(DA) + DA.length) + blocMig + MIG.slice(MIG.indexOf(DB))
    PREVIEW = PREVIEW.slice(0, PREVIEW.indexOf(PA) + PA.length) + blocPrev + PREVIEW.slice(PREVIEW.indexOf(PB))
    writeFileSync(join(ROOT, F_MIG), MIG); writeFileSync(join(ROOT, F_PREVIEW), PREVIEW); console.log('     (amprentele dependențelor rescrise în migrare și în preview)')
  }
  ok(intre(MIG, DA, DB) === blocMig, 'AMPRENTE DEPENDINTE din $pre$ = md5 pe corpurile din textul migrărilor S0a / 20270130b / S4a / 20270201a / scheletul 20261209a (14 funcții, atributele exacte)')
  ok(intre(PREVIEW, PA, PB) === blocPrev, 'AMPRENTE PREVIEW (secțiunea 0a) = aceleași 14 amprente')
  // lista celor 116 = v_straine din revenirea 20270201a (114 + 2); în migrare ($pre$ și $post$) și în revenire ($stare$ și $post$); v_noi = cele 5
  const L116 = nume(listaIn(REV_CIT, 'v_straine')[0]), lm = listaIn(MIG, 'v_straine').map(nume), lr = listaIn(REV, 'v_straine').map(nume)
  ok(L116.length === 116 && lm.length === 2 && lr.length === 2 && [...lm, ...lr].every(l => JSON.stringify([...l].sort()) === JSON.stringify([...L116].sort())),
    'v_straine (migrare $pre$ + $post$, revenire $stare$ + $post$) = cele 116 din revenirea 20270201a')
  const vn = [...listaIn(MIG, 'v_noi').map(nume), ...listaIn(REV, 'v_noi').map(nume)]
  ok(vn.length === 2 && vn.every(l => JSON.stringify(l) === JSON.stringify(NOI)) && NOI.every(f => bloc(MIG, f)), 'v_noi (migrare $post$, revenire $stare$) = cele 5 funcții noi, toate definite în migrare')
  // revenirea = DROP pe exact obiectele create; migrarea nu are CREATE OR REPLACE (doar obiecte noi)
  ok(!/CREATE OR REPLACE/.test(MIG) && NOI.every(f => new RegExp(`^DROP FUNCTION public\\.${f}\\(`, 'm').test(REV)) && /^DROP TABLE public\.ctc_config_implicite;$/m.test(REV) && /^DROP TABLE public\.ctc_carte_intentii;$/m.test(REV),
    'migrarea creează doar obiecte noi (fără CREATE OR REPLACE); revenirea le scoate pe toate (5 funcții, 2 tabele)')
}

console.log('2. aplicarea prin runner + politicile deparsate + DETALII + dry-run + preview')
{
  const db = await bazaNoua()
  const s0 = await stare(db)
  const polCarti = (await db.query(POL_CARTI_MD5)).rows[0].m
  // preview (fără comenzile psql) pe baza de dinainte: toate amprentele „egal” (după rescrierea constantelor deparsate)
  await db.exec('CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text, name text);')
  const fara = await dry(db)
  ok(!fara.ok && /t_drept FAIL: migrarea 20270204b nu e aplicata/.test(fara.eroare || ''), 'dry-run pe baza fără 20270204b = eșec (t_drept): ' + (fara.eroare || 'TRECE').slice(0, 90))
  // constantele deparsate: POLITICI_CARTI_MD5 (migrare $pre$ + preview; calculată pe baza de DINAINTE), POLITICA_INTENTII_MD5 (migrare $post$ + revenire
  // $stare$; calculată pe o bază de probă cu migrarea aplicată fără postcondiții, apoi scrisă în constante)
  const reC = /'[0-9a-f]{32}'(  -- POLITICI_CARTI_MD5)/g, reI = /'[0-9a-f]{32}'(\)\) v\(t, pol, pol_md5\) LOOP   -- POLITICA_INTENTII_MD5)/, reIR = /'[0-9a-f]{32}'(\)  -- POLITICA_INTENTII_MD5)/
  const rePC = /'[0-9a-f]{32}'(\),  -- POLITICI_CARTI_MD5)/
  const Q_POL_INT = `SELECT md5(pg_get_expr(p.polqual, p.polrelid)) AS m FROM pg_policy p WHERE p.polrelid = 'public.ctc_carte_intentii'::regclass AND p.polname = 'ctc_carte_intentii_select'`
  if (process.argv.includes('--scrie-amprente')) {
    MIG = MIG.replace(reC, `'${polCarti}'$1`); PREVIEW = PREVIEW.replace(rePC, `'${polCarti}'$1`)
    const proba = await bazaNoua()
    const ap = await livreaza(proba, FARA_POST(MIG))
    const polIntProba = ap.ok ? (await proba.query(Q_POL_INT)).rows[0].m : null
    await proba.close()
    if (polIntProba) { MIG = MIG.replace(reI, `'${polIntProba}'$1`); REV = REV.replace(reIR, `'${polIntProba}'$1`) }
    writeFileSync(join(ROOT, F_MIG), MIG); writeFileSync(join(ROOT, F_REV), REV); writeFileSync(join(ROOT, F_PREVIEW), PREVIEW); console.log('     (constantele deparsate rescrise)' + (polIntProba ? '' : ' POLITICA_INTENTII_MD5 necalculată: ' + ap.eroare))
  }
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^20270204b: tabela tinta obtinuta/.test(n)) && a.note.some(n => /^20270204b: sfarsit la \d+ ms/.test(n)), 'aplicarea prin runner (L15 v2, 5000)' + (a.ok ? '' : ': ' + a.eroare))
  const polInt = a.ok ? (await db.query(Q_POL_INT)).rows[0].m : null
  ok((MIG.match(reC) || []).length === 1 && MIG.includes(`'${polCarti}'  -- POLITICI_CARTI_MD5`) && PREVIEW.includes(`'${polCarti}'),  -- POLITICI_CARTI_MD5`),
    `POLITICI_CARTI_MD5 (migrare $pre$, preview) = deparsarea celor 4 politici 20260930h pe scheletul VERBATIM: ${polCarti}`)
  ok(polInt && MIG.includes(`'${polInt}')) v(t, pol, pol_md5) LOOP   -- POLITICA_INTENTII_MD5`) && REV.includes(`'${polInt}')  -- POLITICA_INTENTII_MD5`),
    `POLITICA_INTENTII_MD5 (migrare $post$, revenire $stare$) = deparsarea politicii jurnalului: ${polInt}`)
  let prev
  try { prev = await db.exec(PREVIEW.split('\n').filter(l => !l.startsWith('\\')).join('\n')) } catch (e) { prev = e }
  const a0 = Array.isArray(prev) ? prev.find(r => r.fields?.some(f => f.name === 'egal')) : null
  ok(a0 && a0.rows.length === 16 && a0.rows.every(r => r.egal === true), 'preview (secțiunea 0a) după aplicare: cele 16 amprente cerute = egal' + (a0 ? ' ' + a0.rows.filter(r => !r.egal).map(r => r.ce).join(', ') : ': ' + String(prev?.message || '').slice(0, 120)))
  // DETALII din revenire = detaliul calculat al celor 5 funcții noi
  const det = (await db.query(DETALIU)).rows.filter(r => NOI.includes(r.nume))
  const linie = r => `      ('${r.fn.replace(/^public\./, '')}', '${r.nume}', jsonb_build_object(${['tip', 'limbaj', 'definer', 'volatil', 'strict', 'leakproof', 'proprietar', 'config', 'intoarce', 'acl', 'corp_md5'].map(k => `'${k}', '${r.d[k].replace(/'/g, "''")}'`).join(', ')}))`
  const asteptatDet = det.sort((x, y) => (x.nume < y.nume ? -1 : 1)).map(linie).join(',\n')
  const DA = '      -- >>> DETALII 20270204b (generate de scripts/pglite/test_ctc_implicite_profil_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', DB = '\n      -- <<< DETALII 20270204b'
  if (process.argv.includes('--scrie-detalii')) {
    REV = REV.slice(0, REV.indexOf(DA) + DA.length) + asteptatDet + REV.slice(REV.indexOf(DB))
    writeFileSync(join(ROOT, F_REV), REV); console.log('     (detaliile rescrise în ' + F_REV + ')')
  }
  ok(det.length === 5 && intre(REV, DA, DB) === asteptatDet, 'blocul DETALII 20270204b din revenire = detaliul calculat al celor 5 funcții noi')
  // structura EXACTĂ a tabelelor noi (coloane / constrângeri / indexuri, fără deparsarea CHECK-urilor) = constantele din revenire (--scrie-detalii le rescrie)
  const struct = (await db.query(STRUCTURA)).rows
  const asteptatStr = struct.map(r => `      ('${r.t}', '${r.coloane.replace(/'/g, "''")}', '${r.constrangeri}', '${r.indexuri}')`).join(',\n')
  const SA = '      -- >>> STRUCTURA 20270204b (generate de scripts/pglite/test_ctc_implicite_profil_local.mjs --scrie-detalii)\n', SB = '\n      -- <<< STRUCTURA 20270204b'
  if (process.argv.includes('--scrie-detalii')) {
    REV = REV.slice(0, REV.indexOf(SA) + SA.length) + asteptatStr + REV.slice(REV.indexOf(SB))
    writeFileSync(join(ROOT, F_REV), REV); console.log('     (structura rescrisă în ' + F_REV + ')')
  }
  ok(struct.length === 2 && struct.every(r => r.coloane && r.constrangeri && r.indexuri) && intre(REV, SA, SB) === asteptatStr,
    `blocul STRUCTURA 20270204b din revenire = structura calculată a celor 2 tabele (${struct.map(r => r.t + ': ' + r.coloane.split(',').length + ' coloane, ' + r.constrangeri.split(',').length + ' constrângeri, ' + r.indexuri.split(',').length + ' indexuri').join('; ')})`)
  const corpuriMig = Object.fromEntries(NOI.map(f => [f, md5(corp(bloc(MIG, f)))]))
  ok(det.every(r => corpuriMig[r.nume] === r.d.corp_md5), 'corpurile din bază = textul migrării (5 funcții)')
  const s1 = JSON.parse(await stare(db)), s0j = JSON.parse(s0)
  const fnVechi = s1.fn.filter(r => !NOI.includes(r.nume)).map(r => JSON.stringify(r)).join() === s0j.fn.map(r => JSON.stringify(r)).join()
  const dateOk = s1.carti === s0j.carti && s1.cfg === s0j.cfg && s1.reg === s0j.reg
  const tgOk = s1.tg.split(',').length === s0j.tg.split(',').length + 5
  ok(fnVechi && dateOk && s1.pol.includes('ctc_carti_insert') && tgOk,
    `după aplicare: funcțiile de dinainte neschimbate (detaliu complet: ${fnVechi}), datele neatinse (${dateOk}), +5 trigger-e (${s0j.tg.split(',').length} → ${s1.tg.split(',').length})`)
  const d = await dry(db)
  ok(d.ok, `dry-run: ${BLOCURI_DRY.length} blocuri OK, ROLLBACK, nimic rămas` + (d.eroare ? ': ' + d.eroare : '') + (d.lipsa.length ? ' lipsă ' + d.lipsa.join(',') : ''))
  // regresiile vechi DUPĂ 20270204b (L25): dry-run-urile migrărilor anterioare pe lanțul CTC trec neschimbate pe baza cu 20270204b aplicată
  for (const n of [NUME_ACC, NUME_S4A, NUME_CIT]) {
    const f = `supabase/tests/${n}_dryrun.sql`
    if (!existsSync(join(ROOT, f))) { ok(false, `regresia ${n}: dry-run-ul lipsește (${f})`); continue }
    const note = []
    const inainte = await db.query(NUMARA)
    let eroare = null
    try { await db.exec(citeste(f), { onNotice: x => note.push(x.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
    const dupa = await db.query(NUMARA)
    ok(!eroare && note.some(x => x === `DRY ${n.slice(0, 9)} TOTUL OK`) && JSON.stringify(inainte.rows[0]) === JSON.stringify(dupa.rows[0]),
      `regresia ${n}: dry-run-ul vechi trece după 20270204b, ROLLBACK, nimic rămas` + (eroare ? ': ' + eroare.slice(0, 160) : ''))
  }
  const re = await livreaza(db, MIG)
  ok(!re.ok && /20270204b: obiectele exista deja/.test(re.eroare), 'reaplicarea = refuz (obiectele există): ' + (re.eroare || 'APLICAT').slice(0, 110))
  // creare reală ca EDITOR (nerestrâns) pe proiectul C: configurația v1 + regulile v1; RESTRANS (doar B) pe C = 42501; vederea scheletului
  const c = await ca(db, 'EDITOR', CRE('00000000-0000-4000-8000-00000000c001', 3))
  const r = c.rows?.[0]?.r
  ok(r && r.configuratie_versiune === 1 && r.reguli_versiune === 1 && r.motiv === 'implicitele profilului transgaz v1' && r.profil?.cod === 'transgaz' && r.carte?.proiect_id === 3,
    'EDITOR creează pe proiectul C: configurația v1 + regulile v1 din implicitele profilului ' + JSON.stringify(c).slice(0, 160))
  const rs = await ca(db, 'RESTRANS', CRE('00000000-0000-4000-8000-00000000c002', 3))
  const rsN = await ca(db, 'RESTRANS', CRE('00000000-0000-4000-8000-00000000c003', 'NULL'))
  ok(rs.code === '42501' && rsN.code === '42501' && rs.message === rsN.message, 'RESTRANS: proiect nepermis și carte fără proiect = același 42501 generic')
  const vz = await ca(db, 'EDITOR', `SELECT configuratie_versiune, setari_necunoscute, profil_cod FROM public.v_ctc_carte_schelet WHERE carte_id = ${r?.carte_id ?? -1}`)
  ok(vz.rows?.[0]?.configuratie_versiune === 1 && vz.rows?.[0]?.setari_necunoscute === 10 && vz.rows?.[0]?.profil_cod === 'transgaz', 'vederea scheletului: configurația v1 cu 10 setări necunoscute (numerotarea e decisă)')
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
    `# 20270204b: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18+ scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier: 5 funcții create, 2 tabele (+ 2 indexuri PK) și tipurile lor, 2 politici, 5 trigger-e proprii + 4 interne ale FK-ului
  // (pe ctc_config_implicite și pe ținta ctc_profil_versiuni), coloane și constrângeri; nimic „schimbat” / „sters”
  const fn = revizuit.filter(x => x.startsWith('functie\t')), pol = revizuit.filter(x => x.startsWith('politica\t')), tg = revizuit.filter(x => x.startsWith('trigger\t')), rel = revizuit.filter(x => x.startsWith('relatie\t'))
  const fnNume = op => fn.filter(x => x.endsWith('\t' + op)).map(x => x.split('\t')[1].match(/public\.(fn_\w+)\(/)[1]).sort()
  const tgProprii = tg.filter(x => !/ intern /.test(x)), tgInterne = tg.filter(x => / intern /.test(x))
  ok(JSON.stringify(fnNume('creat')) === JSON.stringify([...NOI].sort()) && fn.length === 5 && rel.length === 4 && pol.length === 2 && tgProprii.length === 5 && tgInterne.length === 4
    && tgInterne.every(x => /ctc_config_implicite_profil_versiune_id_fkey/.test(x)) && revizuit.filter(x => x.startsWith('tip\t')).length === 4
    && revizuit.every(x => x.endsWith('\tcreat')) && revizuit.filter(x => !/^(functie|politica|trigger|constrangere|relatie|coloana|tip)\t/.test(x)).length === 0,
    `lista revizuită: doar obiecte CREATE (5 funcții, 2 tabele + 2 indexuri PK, 4 tipuri, 2 politici, 5 trigger-e proprii + 4 interne FK, coloane, constrângeri); nimic schimbat / șters (${revizuit.length} rânduri)`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && await stare(b) === s0, 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !/ctc_carte_intentii_select/.test(l)).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && await stare(b) === s0, 'manifest fără politica jurnalului = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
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
    ok(!r.ok && re.test(r.eroare) && await stare(db) === s, `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  } finally { await db.close() }
}
await refuzMig('20270201a neaplicată (fn_ctc_carte_citire lipsă)', null, /functiile chemate .* lipsesc sau nu au amprentele livrate/, { citire: false })
await refuzMig('o funcție fn_ctc_ în plus (o migrare ulterioară)', `CREATE FUNCTION public.fn_ctc_zz_alta() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;`, /functii fn_ctc_ necunoscute.*fn_ctc_zz_alta/)
await refuzMig('corpul fn_ctc_config_noua schimbat', `CREATE OR REPLACE FUNCTION public.fn_ctc_config_noua(p_carte bigint, p_profil_versiune_id bigint, p_setari jsonb, p_motiv text) RETURNS public.ctc_carte_configuratii LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`, /functiile chemate .* lipsesc sau nu au amprentele livrate/)
await refuzMig('o politică ctc_carti schimbată', `ALTER POLICY ctc_carti_insert ON public.ctc_carti WITH CHECK (true);`, /politicile \/ RLS \/ trigger-ele ctc_carti nu sunt cele de azi/)
await refuzMig('un trigger în plus pe ctc_carti', `CREATE TRIGGER zz_alt AFTER INSERT ON public.ctc_carti FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();`, /politicile \/ RLS \/ trigger-ele ctc_carti nu sunt cele de azi/)
await refuzMig('profilul transgaz v1 retras', `UPDATE public.ctc_profil_versiuni SET stare = 'retrasa' WHERE versiune = 1;`, /profilul transgaz v1 activ lipseste/)
await refuzMig('un tabel cu numele implicitelor există deja', `CREATE TABLE public.ctc_config_implicite_x (id int);`, /obiectele exista deja/)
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
  await db.exec(`CREATE FUNCTION public.zz_depinde() RETURNS boolean LANGUAGE sql AS $f$ SELECT public.fn_ctc_carte_creare_drept() $f$;`)
  const vD = await revino(db)
  ok(!vD.ok && /alte obiecte depind de tabelele \/ functiile 20270204b/.test(vD.eroare), 'revenirea cu un obiect străin care cheamă fn_ctc_carte_creare_drept = refuz: ' + (vD.eroare || 'APLICAT').slice(0, 100))
  await db.exec('DROP FUNCTION public.zz_depinde()')
  // implicite NOI (o versiune de profil nouă, dintr-o migrare ulterioară fără funcții noi) = revenirea refuză pe date; implicitele rămân
  const s0i = await stare(db)
  await db.exec(IMPLICITE_V2)
  const vI = await revino(db)
  ok(!vI.ok && /implicitele nu sunt exact seed-ul livrat \(2 randuri/.test(vI.eroare) && await stare(db) === s0i && (await db.query('SELECT count(*)::int AS n FROM public.ctc_config_implicite')).rows[0].n === 2,
    'revenirea cu implicite noi (profil v2 adăugat după migrare) = refuz pe date, implicitele păstrate: ' + (vI.eroare || 'APLICAT').slice(0, 110))
  // curățenie (doar în probă, ca superuser: trigger-ul de refuz e oprit pe durata ștergerii și repornit; starea se compară după)
  await db.exec(`ALTER TABLE public.ctc_config_implicite DISABLE TRIGGER trg_ctc_config_implicite_fara_modificare;
                 DELETE FROM public.ctc_config_implicite WHERE profil_versiune_id = (SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'zz_impl2');
                 ALTER TABLE public.ctc_config_implicite ENABLE TRIGGER trg_ctc_config_implicite_fara_modificare;
                 DELETE FROM public.ctc_profil_versiuni WHERE profil_id = (SELECT id FROM public.ctc_profiluri WHERE cod = 'zz_impl2'); DELETE FROM public.ctc_profiluri WHERE cod = 'zz_impl2';`)
  ok(await stare(db) === s0i, 'după curățenia probei implicitelor v2: starea de dinainte')
  // o coloană nouă pe tabelul implicitelor (o migrare ulterioară de schemă) = revenirea refuză pe structură; coloana și datele ei rămân
  await db.exec(COLOANA_NOUA)
  const s0c = await stare(db)
  const vC = await revino(db)
  ok(!vC.ok && /structura tabelului ctc_config_implicite nu e cea livrata/.test(vC.eroare) && await stare(db) === s0c
     && (await db.query(`SELECT count(*)::int AS n FROM public.ctc_config_implicite WHERE observatii = 'decizie ulterioara'`)).rows[0].n === 1,
    'revenirea cu o coloană nouă (cu date prin DEFAULT) pe implicite = refuz pe structură, coloana păstrată: ' + (vC.eroare || 'APLICAT').slice(0, 110))
  await db.exec('ALTER TABLE public.ctc_config_implicite DROP COLUMN observatii')
  ok(await stare(db) === s0i, 'după curățenia probei coloanei noi: starea de dinainte')
  // o carte creată prin RPC (cheia scrisă) = revenirea refuză pe date; cartea rămâne
  const c = await ca(db, 'EDITOR', CRE('00000000-0000-4000-8000-00000000c011', 3))
  const vJ = await revino(db)
  ok(c.rows && !vJ.ok && /jurnalul cheilor are 1 randuri/.test(vJ.eroare), 'revenirea cu o cheie de intenție scrisă (carte creată prin RPC) = refuz pe date: ' + (vJ.eroare || 'APLICAT').slice(0, 100))
  await db.close()
  // revenirea curată: pe o bază fără chei
  const db2 = await bazaNoua()
  const s0b = await stare(db2)
  const a2 = await livreaza(db2, MIG)
  const s1b = await stare(db2)
  const v = await revino(db2)
  ok(a2.ok && v.ok && await stare(db2) === s0b && v.note.some(n => /starea de dinainte repusa/.test(n)),
    'revenirea: starea de dinainte EXACT (funcțiile fn_ctc_, trigger-e, politici, drepturi, constrângeri; datele)' + (v.ok ? '' : ': ' + v.eroare))
  const v2 = await revino(db2)
  ok(!v2.ok && /migrarea 20270204b nu e aplicata/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a3 = await livreaza(db2, MIG)
  ok(a3.ok && await stare(db2) === s1b, 're-aplicarea după revenire = aceeași stare' + (a3.ok ? '' : ': ' + a3.eroare))
  const d = await dry(db2)
  ok(d.ok, 're-aplicarea după revenire + dry-run' + (d.eroare ? ': ' + d.eroare : ''))
  await db2.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_carte_creare_drept() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$;`)
  const s3 = await stare(db2)
  const v3 = await revino(db2)
  ok(!v3.ok && /starea nu e cea din 20270204b \(fn_ctc_carte_creare_drept\): corp_md5/.test(v3.eroare) && await stare(db2) === s3, 'revenirea cu un corp schimbat după migrare = refuz, nimic schimbat: ' + (v3.eroare || 'APLICAT').slice(0, 100))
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
const RPC = bloc(MIG, 'fn_ctc_carte_creeaza')
const PRE_ACCES = "  IF NOT coalesce(public.fn_executie_proiect_permis(p_proiect_id, false), false) THEN\n    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';\n  END IF;\n  IF p_profil_versiune_id IS NOT NULL"
const RETRY = (RPC.match(/  IF v_rez IS NOT NULL THEN\n[\s\S]*?\n    RETURN v_rez;\n  END IF;\n/) || [])[0]
const FINAL = (RPC.match(/  -- FINAL:[\s\S]*?\n  RETURN v_rez;\n/) || [])[0]
const HANDLER = (RPC.match(/  -- ÎNCADRARE fn_ctc_carte_creeaza, handlerul[\s\S]*?\n  END;\n/) || [])[0]
await mutantComportamental('RPC fără PRE pe accesul la proiect (oracol: proiect nepermis ≠ inexistent)', [[PRE_ACCES, '  IF p_profil_versiune_id IS NOT NULL']])
await mutantComportamental('RPC fără reverificarea la RETRY (rezultatul vechi după retragerea accesului)', [[RETRY, RETRY.replace(/    IF NOT coalesce\(public\.fn_ctc_carte_creare_drept\(\), false\)[\s\S]*?    END IF;\n/, '')]])
await mutantComportamental('RPC fără FINAL (accesul retras înaintea rezultatului)', [[FINAL, '  RETURN v_rez;\n']])
await mutantComportamental('RETRY pe proiectul din CERERE, nu al cărții (cartea mutată pe alt proiect după creare)', [[RETRY, RETRY.replace('fn_executie_proiect_permis(v_c.proiect_id, false)', 'fn_executie_proiect_permis(p_proiect_id, false)')]])
await mutantComportamental('RETRY fără recitirea cărții (cartea ștearsă → rezultatul vechi)', [[RETRY, RETRY.replace("    SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = (v_rez ->> 'carte_id')::bigint;\n    IF v_c.id IS NULL THEN\n      RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';\n    END IF;\n", "    SELECT c.* INTO v_c FROM public.ctc_carti c WHERE c.id = (v_rez ->> 'carte_id')::bigint;\n")]])
await mutantComportamental('RPC fără handlerul încadrării (CT409 / 23505 după retragerea accesului)', [[HANDLER, "  EXCEPTION WHEN OTHERS THEN\n    RAISE;\n  END;\n"], ['  -- >>> ÎNCADRARE fn_ctc_carte_creeaza', '  -- >>> ÎNCADRARE fn_ctc_carte_creeaza (mutant)']])
await mutantComportamental('RPC fără cheia de intenție (retry = a doua carte)', [["  v_rez := public.fn_ctc_carte_intentie(p_cheie, 'carte_creeaza', md5(jsonb_build_array(p_profil_versiune_id, p_proiect_id, p_contract_id, p_template_id, v_den, v_ben, v_nr,\n                                                                                      p_data_contract, v_loc, v_jud, to_jsonb(v_tr))::text));", '  v_rez := NULL;'], ['  UPDATE public.ctc_carte_intentii i SET rezultat = v_rez WHERE i.cheie = p_cheie;', '']])
await mutantComportamental('RPC fără configurația din implicite', [["      v_k := public.fn_ctc_config_noua(v_c.id, p_profil_versiune_id,", "      v_k := NULL; IF false THEN v_k := public.fn_ctc_config_noua(v_c.id, p_profil_versiune_id,"], ["               v_motiv);\n      v_rez := v_rez || jsonb_build_object('configuratie_id', v_k.id, 'configuratie_versiune', v_k.versiune);", "               v_motiv); END IF;\n      v_rez := v_rez || jsonb_build_object('configuratie_id', v_k.id, 'configuratie_versiune', v_k.versiune);"]])
await mutantComportamental('RPC fără regulile PVLA din implicite', [["        v_r := public.fn_ctc_pvla_reguli_noua(md5(p_cheie::text || ':reguli')::uuid, v_c.id, NULL,", "        v_r := NULL; IF false THEN v_r := public.fn_ctc_pvla_reguli_noua(md5(p_cheie::text || ':reguli')::uuid, v_c.id, NULL,"], ["                 v_motiv);\n        v_rez := v_rez || jsonb_build_object('reguli_id', v_r.id, 'reguli_versiune', v_r.versiune);", "                 v_motiv); END IF;\n        v_rez := v_rez || jsonb_build_object('reguli_id', v_r.id, 'reguli_versiune', v_r.versiune);"]])
// Jakarinos r1: politica jurnalului fără accesul la proiect (P1-1), validarea de stare înaintea cheii (P1-2), configurația pe cartea fără proiect (D), motivul lipsă (P2-5)
await mutantComportamental('politica jurnalului fără accesul la proiectul cărții (rezultatul citibil după restrângere)', [["EXISTS (SELECT 1 FROM public.ctc_carti c WHERE c.id = (rezultat ->> 'carte_id')::bigint\n                                            AND coalesce(public.fn_executie_proiect_permis(c.proiect_id, false), false))));", "EXISTS (SELECT 1 FROM public.ctc_carti c WHERE c.id = (rezultat ->> 'carte_id')::bigint)));"]])
await mutantComportamental('validarea template-ului ÎNAINTEA cheii (retry după dezactivare = 22023, nu rezultatul vechi)', [['  -- cheia intenției (L04): amprenta pe forma canonică', "  IF NOT EXISTS (SELECT 1 FROM public.ctc_templates t WHERE t.id = p_template_id AND t.activ) THEN\n    RAISE EXCEPTION 'ctc: template inactiv' USING ERRCODE = '22023';\n  END IF;\n  -- cheia intenției (L04): amprenta pe forma canonică"]])
await mutantComportamental('configurația scrisă și pe cartea fără proiect (proiect_id ar îngheța NULL)', [['  ELSIF v_c.proiect_id IS NULL THEN\n', '  ELSIF false THEN\n']])
await mutantComportamental('lipsa regulilor neexplicată fără profil (reguli_lipsa NULL)', [["jsonb_build_object('configuratie_lipsa', 'fara_profil', 'reguli_lipsa', 'fara_profil')", "jsonb_build_object('configuratie_lipsa', 'fara_profil')"]])
// PRE pe scrierea CTC cu profil: mutantul e ECHIVALENT comportamental (handler-ul reverifică aceeași condiție și dă același 42501 generic, cu totul
// anulat) → nu îl poate deosebi nicio probă pe bază; îl prinde verificarea de STRUCTURĂ (secțiunea 0), rulată aici pe textul mutat.
{
  const t = aplica(MIG, [["  IF p_profil_versiune_id IS NOT NULL AND NOT coalesce(public.fn_ctc_drept(true), false) THEN\n    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';\n  END IF;\n  -- >>> ÎNCADRARE", '  -- >>> ÎNCADRARE']])
  ok(!structuraRpc(t).ok, 'mutant RPC cu profil fără PRE pe scrierea CTC (echivalent comportamental: handler-ul dă același refuz generic): prins de verificarea structurii')
  const t2 = aplica(MIG, [[HANDLER, "  EXCEPTION WHEN OTHERS THEN\n    IF NOT coalesce(public.fn_ctc_carte_creare_drept(), false) OR NOT coalesce(public.fn_executie_proiect_permis(p_proiect_id, false), false) THEN\n      RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';\n    END IF;\n    RAISE;\n  END;\n"]])
  ok(!structuraRpc(t2).ok, 'mutant handlerul fără condiția profilului (≠ RETRY): prins de verificarea structurii')
}
await mutantComportamental('dreptul de creare fără owner (doar steagul)', [["AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_owner IS TRUE OR p.can_access_ctc IS TRUE))", "AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.can_access_ctc IS TRUE)"]])
await mutantComportamental('dreptul de creare și pentru modulul CTC fără steag', [["AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_owner IS TRUE OR p.can_access_ctc IS TRUE))", "AND (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_owner IS TRUE OR p.can_access_ctc IS TRUE)) OR public.fn_ctc_drept(true))"]])
await mutantComportamental('seed-ul cu locul probelor „intercalate” (varianta clientului, nedecisă)', [["       'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut',\n       ARRAY['conducta']::text[],", "       'necunoscut', 'necunoscut', 'intercalate', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut', 'necunoscut',\n       ARRAY['conducta']::text[],"]])
await mutantComportamental('politica jurnalului fără contul propriu', [["  USING (creat_de = auth.uid() AND public.fn_ctc_carte_creare_drept()", "  USING (public.fn_ctc_carte_creare_drept()"]])
await mutantComportamental('politica implicitelor deschisă', [["CREATE POLICY ctc_config_implicite_select ON public.ctc_config_implicite FOR SELECT TO authenticated USING (public.fn_ctc_drept(false));", "CREATE POLICY ctc_config_implicite_select ON public.ctc_config_implicite FOR SELECT TO authenticated USING (true);"]])
await mutantComportamental('garda jurnalului lasă rezultatul să se rescrie', [["  IF to_jsonb(NEW) - 'rezultat' IS DISTINCT FROM to_jsonb(OLD) - 'rezultat' OR OLD.rezultat IS NOT NULL OR NEW.rezultat IS NULL THEN", "  IF to_jsonb(NEW) - 'rezultat' IS DISTINCT FROM to_jsonb(OLD) - 'rezultat' THEN"]])
await mutantComportamental('tronsoanele necurățate / dublurile acceptate', [["     OR cardinality(v_tr) <> (SELECT count(DISTINCT x) FROM unnest(v_tr) x) THEN", "     OR false THEN"]])
await mutantComportamental('handlerul fără traducerea 23505 pe indexul unic al proiectului (mesajul brut al constrângerii ajunge la ecran)', [["    IF SQLSTATE = '23505' AND v_con = 'ctc_carti_proiect_unic' THEN\n      RAISE EXCEPTION 'ctc: proiectul are deja o carte tehnică (o singură carte pe proiect)' USING ERRCODE = '23505';\n    END IF;\n", '']])
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [eticheta, inl, re] of [
  ['S1 implicitele fără RLS', [['ALTER TABLE public.ctc_config_implicite ENABLE ROW LEVEL SECURITY;\n', '']], /postconditie: tabelul ctc_config_implicite/],
  ['S2 RPC-ul SECURITY INVOKER', [['RETURNS jsonb\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$\nDECLARE v_rez jsonb; v_c public.ctc_carti%ROWTYPE;', 'RETURNS jsonb\nLANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$\nDECLARE v_rez jsonb; v_c public.ctc_carti%ROWTYPE;']], /postconditie: functia public\.fn_ctc_carte_creeaza/],
  ['S3 EXECUTE pentru anon pe RPC', [['GRANT EXECUTE ON FUNCTION public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[]) TO authenticated;', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_carte_creeaza(uuid, bigint, bigint, bigint, bigint, text, text, text, date, text, text, text[]) TO authenticated, anon;']], /postconditie: functia public\.fn_ctc_carte_creeaza/],
  ['S4 EXECUTE pentru clienți pe unealta cheii', [['REVOKE ALL ON FUNCTION public.fn_ctc_carte_intentie(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;', 'REVOKE ALL ON FUNCTION public.fn_ctc_carte_intentie(uuid, text, text) FROM PUBLIC, anon, service_role;']], /postconditie: functia public\.fn_ctc_carte_intentie\(/],
  ['S5 trigger-ul de refuz lipsă pe implicite', [['CREATE TRIGGER trg_ctc_config_implicite_fara_modificare BEFORE UPDATE OR DELETE ON public.ctc_config_implicite FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_implicite_refuz();\n', '']], /postconditie: secvente neasteptate sau trigger-ele/],
  ['S6 un CHECK al implicitelor scos', [["  locul_probelor               text NOT NULL CONSTRAINT ctc_config_implicite_probe_ck CHECK (locul_probelor = ANY (public.fn_ctc_config_valori('locul_probelor'))),", '  locul_probelor               text NOT NULL,']], /postconditie: constrangerile ctc_config_implicite/],
  ['S7 o funcție fn_ctc_ nouă în plus', [['-- ─── 9. Postcondiții', 'CREATE FUNCTION public.fn_ctc_zz() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;\n-- ─── 9. Postcondiții']], /postconditie: \d+ functii fn_ctc_ noi/],
  ['S8 seed-ul cu volumele {conducta, constructii}', [["       ARRAY['conducta']::text[],\n       'Decizia owner-ului", "       ARRAY['conducta', 'constructii']::text[],\n       'Decizia owner-ului"]], /postconditie: seed-ul implicitelor/],
  ['S9 GRANT INSERT pe jurnal pentru clienți', [['GRANT SELECT ON public.ctc_config_implicite, public.ctc_carte_intentii TO authenticated;', 'GRANT SELECT ON public.ctc_config_implicite TO authenticated; GRANT SELECT, INSERT ON public.ctc_carte_intentii TO authenticated;']], /postconditie: tabelul ctc_carte_intentii/],
  ['S10 RPC-ul cheamă o funcție nepermisă', [["  IF NOT public.fn_ctc_carte_creare_drept() THEN\n    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';\n  END IF;\n  IF NOT coalesce(public.fn_executie_proiect_permis(p_proiect_id, false), false) THEN", "  IF NOT public.fn_ctc_carte_creare_drept() OR NOT public.fn_ctc_carte_citire(1) THEN\n    RAISE EXCEPTION '%', m_generic USING ERRCODE = '42501';\n  END IF;\n  IF NOT coalesce(public.fn_executie_proiect_permis(p_proiect_id, false), false) THEN"]], /postconditie: functiile noi cheama in afara/],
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
  revImpl2: async (db, t) => { await livreaza(db, MIG); await db.exec(IMPLICITE_V2); return revino(db, t) },
  revColoana: async (db, t) => { await livreaza(db, MIG); await db.exec(COLOANA_NOUA); return revino(db, t) },
  configSchimbat: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_config_noua(p_carte bigint, p_profil_versiune_id bigint, p_setari jsonb, p_motiv text) RETURNS public.ctc_carte_configuratii LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`); return livreaza(db, t) },
  strain: async (db, t) => { await db.exec(`CREATE FUNCTION public.fn_ctc_zz_alta() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;`); return livreaza(db, t) },
  politica: async (db, t) => { await db.exec(`ALTER POLICY ctc_carti_insert ON public.ctc_carti WITH CHECK (true);`); return livreaza(db, t) },
  revCorp: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_carte_creare_drept() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$;`); return revino(db, t) },
  revDepinde: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE FUNCTION public.zz_depinde() RETURNS boolean LANGUAGE sql AS $f$ SELECT public.fn_ctc_carte_creare_drept() $f$;`); return revino(db, t) },
  revChei: async (db, t) => { await livreaza(db, MIG); await ca(db, 'EDITOR', CRE('00000000-0000-4000-8000-00000000c021', 3)); return revino(db, t) },
}
for (const [eticheta, fisier, inl, scenariu] of [
  ['P1 migrare: fără garda AMPRENTA_GLOBALA', 'mig', [["    RAISE EXCEPTION '20270204b: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';\n", '']], 'faraL15'],
  ['P2 migrare: fără amprentele funcțiilor chemate', 'mig', [["    RAISE EXCEPTION '20270204b: functiile chemate (S0a / 20270130b / S4a / 20270201a / fn_executie_proiect_permis) lipsesc sau nu au amprentele livrate; nimic schimbat';", '    NULL;']], 'configSchimbat'],
  ['P3 migrare: fără inventarul celor 116', 'mig', [["    RAISE EXCEPTION '20270204b: functii fn_ctc_ necunoscute (in afara celor 116 de dupa 20270201a): %; nimic schimbat', v_necunoscute;", '    NULL;']], 'strain'],
  ['P4 migrare: fără verificarea politicilor ctc_carti', 'mig', [["    RAISE EXCEPTION '20270204b: politicile / RLS / trigger-ele ctc_carti nu sunt cele de azi (20260930h + 20270122a); dreptul de creare din RPC e scris pe politica de INSERT; nimic schimbat';", '    NULL;']], 'politica'],
  ['R1 revenire: fără corp_md5', 'rev', [["     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270204b revenire: starea nu e cea din 20270204b (%): %; nimic schimbat', r.nume, v_rau;",
    "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270204b revenire: starea nu e cea din 20270204b (%): %; nimic schimbat', r.nume, v_rau;"]], 'revCorp'],
  ['R2 revenire: fără verificarea dependențelor', 'rev', [["    RAISE EXCEPTION '20270204b revenire: alte obiecte depind de tabelele / functiile 20270204b; nimic schimbat';", '    NULL;']], 'revDepinde'],
  ['R3 revenire: fără refuzul pe date (cheile scrise)', 'rev', [["    RAISE EXCEPTION '20270204b revenire: jurnalul cheilor are % randuri (carti create prin RPC); scoaterea lui e o decizie separata; nimic schimbat', v_n;", '    NULL;']], 'revChei'],
  ['R4 revenire: fără compararea implicitelor cu seed-ul (implicite v2 șterse de DROP TABLE)', 'rev', [["    RAISE EXCEPTION '20270204b revenire: implicitele nu sunt exact seed-ul livrat (% randuri; versiuni noi dintr-o migrare ulterioara se revin intai); nimic schimbat', v_n;", '    NULL;']], 'revImpl2'],
  ['R5 revenire: fără verificarea structurii tabelelor (coloana nouă cu date ștearsă de DROP TABLE)', 'rev', [["      RAISE EXCEPTION '20270204b revenire: structura tabelului % nu e cea livrata (coloane / constrangeri / indexuri schimbate de o migrare ulterioara: se revine intai ea); nimic schimbat', r.t;", '      NULL;']], 'revColoana'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro), `${eticheta} prins: original «${ro.slice(0, 90)}» ≠ mutant «${rm.slice(0, 90)}»`)
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
