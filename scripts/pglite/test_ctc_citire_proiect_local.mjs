// Proba LOCALĂ a migrării 20270201a (CTC: citirea datelor cărții S0a / S0b după accesul la proiect + garda surselor la COMMIT + reîncercarea S6 / S4a)
// pe PGlite — NU atinge nicio bază reală.
// Baza = producția de după 20270131a: scheletele S0a / S0b / S9a + migrările 20270122a, 20270123a, 20270126a, 20270127a, 20270129a, 20270130a, 20270130b,
//   20270131a REALE, livrate prin pașii runnerului (ca proba S4a). 20270201a rulează ca runnerul: plafonul EXTINS 15000 + marcajele prologului + PAȘII REALI
//   L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin); revenirea cu 2000.
// 0. Validatorul runnerului, fișierele LF fără BOM, detectorul porților Izometrie, LOCK-ul static (o linie; setul de ZI din text), generatorul = fișierele.
// 1. Sursele independente: corpul nou fără blocuri (cu rândul vechi repus) = corpul aplicat (octet cu octet); revenirea = corpurile vechi + vederea 20270122a
//    VERBATIM; DETALII aplicate / noi; STARE 20270131a = DETALII din revenirea S4a; lista celor 114; amprentele chemate; amprentele deparsate (politici,
//    vedere) = cele calculate aici (--scrie-amprente le rescrie în generator); blocurile au forma cerută.
// 2. Aplicarea prin runner + dry-run-ul de pe clonă (toate blocurile, ROLLBACK, nimic rămas); dry-run-ul pe baza fără 20270201a = eșec; preview-ul (fără
//    comenzile psql) pe baza de dinainte: toate amprentele „egal”.
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită (--scrie-obiecte); GLOBAL greșit / manifest incomplet = refuzul RUNNERULUI; livrarea
//    aprobată + garda finală.
// 4. Refuzurile migrării / revenirii (nimic schimbat); aplicare → revenire (= starea de dinainte EXACT) → reaplicare.
// 5. „Acces luat ÎN TIMPUL cererii” (injecție pe funcția de acces, DOAR în probă): garda la COMMIT (tranzacții reale, refuzul la COMMIT), S6 FINAL / RETRY,
//    S4a FINAL; reîncercarea S4a (rezultatul primei salvări; cheile vechi). MUTANȚI: fiecare bloc scos → prins; structurali (postcondițiile îi prind); pe
//    gărzile de stare ale migrării și ale revenirii.
// 6. Poarta E2 REALĂ a Izometriei rămâne verde cu funcțiile de după 20270201a (fără reștampilare).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_ctc_citire_proiect_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>, implicit .tmp/pglite; --scrie-obiecte rescrie lista obiectelor L15; --scrie-amprente rescrie
//   constantele deparsate din generator)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 'citacc_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270201a_ctc_citire_proiect_carte', NUME_REV = NUME + '_ROLLBACK'
const NUME_S0A = '20270122a_ctc_carte_schelet', NUME_S0B = '20270123a_ctc_registru_documente', NUME_S9A = '20270126a_ctc_wps_sudori', NUME_S9AP = '20270127a_ctc_poanson_separator'
const NUME_S6 = '20270129a_ctc_subtraversari', NUME_S6C = '20270130a_ctc_subtraversari_tcf_planse', NUME_ACC = '20270130b_ctc_acces_proiect_carte', NUME_S4A = '20270131a_ctc_pvla_catalog'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_PREVIEW = `supabase/tests/${NUME}_preview.sql`
const F_CONC = `supabase/tests/${NUME}_concurenta.sh`, F_GEN = 'scripts/pglite/genereaza_20270201a.cjs'
const SCHELET_S0A = citeste(`supabase/tests/${NUME_S0A}_schelet.sql`), SCHELET_S0B = citeste(`supabase/tests/${NUME_S0B}_schelet.sql`), SCHELET_S9A = citeste(`supabase/tests/${NUME_S9A}_schelet.sql`)
const MIGS = Object.fromEntries([NUME_S0A, NUME_S0B, NUME_S9A, NUME_S9AP, NUME_S6, NUME_S6C, NUME_ACC, NUME_S4A].map(n => [n, citeste(`supabase/migrations/${n}.sql`)]))
const REVS = Object.fromEntries([NUME_S0B, NUME_S6C, NUME_S4A].map(n => [n, citeste(`supabase/revenire/${n}_ROLLBACK.sql`)]))
const MIG_HR = citeste('supabase/migrations/20261018a_hr_decizii_registru.sql')
const DRY = citeste(F_DRY), MIG = citeste(F_MIG), REV = citeste(F_REV)
const intre = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i + a.length); return i < 0 || j < 0 ? null : t.slice(i + a.length, j) }
const listaIn = (t, nume) => [...t.matchAll(new RegExp(`${nume} constant text\\[\\] := ARRAY\\[([^\\]]*)\\]`, 'g'))].map(m => m[1].replace(/\s+/g, ' ').trim())
const nume = l => l.split(',').map(x => x.trim().replace(/'/g, ''))
const GEN = createRequire(import.meta.url)(join(ROOT, F_GEN))

// [funcție, migrarea care a creat corpul aplicat, revenirea cu DETALII, blocurile așteptate (titlurile, în ordine)]
const TINTE = [
  ['fn_ctc_doc_sursa_garda', NUME_S0B, NUME_S0B, ['accesul la proiectul cărții']],
  ['fn_ctc_subtraversare_salveaza', NUME_S6C, NUME_S6C, ['ÎNCADRARE: ', 'reîncercare', 'înaintea rezultatului', 'ÎNCADRARE, handlerul']],
  ['fn_ctc_subtraversare_anuleaza', NUME_S6, NUME_S6C, ['ÎNCADRARE: ', 'reîncercare', 'înaintea rezultatului', 'ÎNCADRARE, handlerul']],
  ['fn_ctc_pccvi_coloane_salveaza', NUME_S4A, NUME_S4A, ['ÎNCADRARE: ', 'reîncercarea întoarce rezultatul PRIMEI', 'înlocuiește rândul 20270131a', 'înaintea rezultatului', 'ÎNCADRARE, handlerul']],
]
const NOI = ['fn_ctc_carte_citire', 'fn_ctc_doc_sursa_garda_final']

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
const blocuriDin = b => [...b.matchAll(/^( *)-- >>> 20270201a: ([^\n]*)\n([\s\S]*?)\n\1-- <<< 20270201a$/gm)].map(m => ({ ind: m[1], titlu: m[2], text: m[3] }))
// faraBlocuri, independent de generator: scoate blocurile; dintr-un bloc „înlocuiește …” repune rândurile „-- 20270131a: …”
const faraBlocuri = t => {
  const out = []; let in_ = false, inloc = false
  for (const l of t.split('\n')) {
    if (/^\s*-- <<< 20270201a$/.test(l)) { in_ = false; continue }
    const m = /^\s*-- >>> 20270201a: (.*)$/.exec(l)
    if (m) { in_ = true; inloc = m[1].startsWith('înlocuiește'); continue }
    if (!in_) { out.push(l); continue }
    const v = inloc ? /^(\s*)-- 20270131a: (.*)$/.exec(l) : null
    if (v) out.push(v[1] + v[2])
  }
  return out.join('\n')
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
const PLAFON_STANDARD = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_LIVRARE = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_EXTINS_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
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
// aceleași date ca proba S4a; RESTRANS = editor CTC restrâns în Execuție la proiectul 2 (B)
const DATE = `
INSERT INTO auth.users (id) VALUES ('${U.OWNER}'), ('${U.VIEWER}'), ('${U.EDITOR}'), ('${U.RESTRANS}'), ('${U.NIMIC}'), ('${U.CTCU}'), ('${U.RTEU}');
INSERT INTO public.employees (name) VALUES ('MP UNU'), ('MP DOI'), ('SUDOR UNU'), ('SUDOR DOI'), ('SUDOR TREI'), ('RTE UNU');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc, employee_id) VALUES ('${U.OWNER}', 'OWNER', 'teren', true, false, NULL),
  ('${U.VIEWER}', 'VIEWER', 'teren', false, true, NULL), ('${U.EDITOR}', 'EDITOR', 'teren', false, true, 1), ('${U.RESTRANS}', 'RESTRANS', 'teren', false, true, NULL),
  ('${U.NIMIC}', 'NIMIC', 'teren', false, false, NULL), ('${U.CTCU}', 'CTCU', 'teren', false, true, 2), ('${U.RTEU}', 'RTEU', 'teren', false, true, 6);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.VIEWER}', 'ctc', 'viewer'), ('${U.EDITOR}', 'ctc', 'editor'),
  ('${U.RESTRANS}', 'ctc', 'editor'), ('${U.NIMIC}', 'executie', 'admin'), ('${U.CTCU}', 'ctc', 'editor'), ('${U.RTEU}', 'ctc', 'viewer');
INSERT INTO public.executie_proiecte (cod_intern, nume, beneficiar, mp_employee_id) VALUES ('PA', 'Proiect A', 'Transgaz', 1), ('PB', 'Proiect B', 'Transgaz', 2);
INSERT INTO public.executie_tronsoane (proiect_id, cod, km_start_m, km_end_m) VALUES (1, 'T1', 0, 12500), (2, 'T9', 0, 1000);
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('${U.RESTRANS}', 2, 'editor');
INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (1, 'Cartea A'), (2, 'Cartea B');
INSERT INTO public.hr_autorizatii_tipuri (cod, denumire, categorie) VALUES ('SUDOR', 'Sudor', 'sudura'), ('RTE', 'RTE', 'profesional');
INSERT INTO public.hr_personal_extern (nume, firma) VALUES ('EXTERN UNU', 'FIRMA X');
INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES (2, DATE '2025-01-01', 'proba', '${U.OWNER}');`
const corpTxt = (t, antet) => { const i = t.indexOf(antet); const m = /AS (\$[A-Za-z_]*\$)/.exec(t.slice(i)); const a = i + m.index + m[0].length; return t.slice(a, t.indexOf(m[1], a)) }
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
const ED = sql => `SELECT set_config('request.jwt.claim.sub', '${U.EDITOR}', false); ${sql}; SELECT set_config('request.jwt.claim.sub', '', false);`
const SETARI = `'${JSON.stringify({ plansa_pvla: 'plansa_unitatii', forma_tabel_sudura: 'grupat_pe_echipe', locul_probelor: 'intercalate', cuplari_dupa_proba_finala: 'da',
  inchidere_dupa_proba_finala: 'da', locul_etalonarilor: 'langa_proba', isc_pe_fd: 'dupa_program_avizat', informare_autoritati: 'ceruta', pachet_proba: 'cerut',
  pachet_lansare: 'cerut', numerotare: { pvrc: 'serie_comuna_proiect_volum', pvla: 'serie_comuna_proiect_volum', pv_proba: 'serie_comuna_proiect_volum',
    fd_proba: 'registrul_constructorului', pvv: 'fara_numar', tabel_sudura: 'numerotare_proprie', buletin_vt: 'numerotare_proprie', decizie: 'dezactivat' }, volume: ['conducta'] })}'::jsonb`
const PROFIL = `(SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1)`
const COL = gran => `'{"formular": ["pvla"], "semnatari": ["B", "E"], "sondaj_proiectant": "nu", "isc_participa": "nu", "granularitate": "${gran}", "bm_cerute": null}'::jsonb`
const SUB = (k, carte, cod) => `public.fn_ctc_subtraversare_salveaza('${k}'::uuid, ${carte}, NULL, NULL, '${cod}', 'proba', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL, NULL)`
// datele pe cartea B (proiectul 2, al contului RESTRANS), scrise de EDITOR: configurație, rând PCCVI, document semnat cu scan, subtraversare, coloane v1
const DATE_B = [
  `SELECT public.fn_ctc_config_noua(2, ${PROFIL}, ${SETARI}, 'x')`, `SELECT public.fn_ctc_config_noua(1, ${PROFIL}, ${SETARI}, 'x')`,
  `SELECT public.fn_ctc_pccvi_rand_salveaza(2, '1.1', 'alta', 'rand', false, NULL, 'confirmat')`,
  `SELECT public.fn_ctc_registru_emite(gen_random_uuid(), 2, 'p2_pvla', NULL, NULL, NULL, true)`,
  `SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), d.id, r, NULL, 'Ext ' || r, current_date) FROM public.ctc_registru_documente d, unnest(d.roluri_cerute) r WHERE d.carte_id = 2`,
].map(ED).join('\n') + `
INSERT INTO storage.objects (bucket_id, name) SELECT 'ctc-documente', 'registru/2/' || id || '/scan.pdf' FROM public.ctc_registru_documente WHERE carte_id = 2;
` + [`SELECT public.fn_ctc_registru_scan(gen_random_uuid(), d.id, 'registru/2/' || d.id || '/scan.pdf') FROM public.ctc_registru_documente d WHERE d.carte_id = 2`,
  `SELECT public.fn_ctc_registru_avanseaza(gen_random_uuid(), d.id, 'semnat') FROM public.ctc_registru_documente d WHERE d.carte_id = 2`,
  `SELECT ${SUB('00000000-0000-4000-8000-00000000b001', 2, 'TA1')}`,
  `SELECT public.fn_ctc_pccvi_coloane_salveaza('00000000-0000-4000-8000-00000000b002'::uuid, (SELECT min(id) FROM public.ctc_pccvi_randuri WHERE carte_id = 2), NULL, ${COL('sector')})`,
].map(ED).join('\n')
// baza = producția de după 20270131a (lanțul complet prin runner); opțional fără S4a / cu datele lui B (scrise ÎNAINTE de 20270201a)
async function bazaNoua ({ s4a = true, date = false } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET_S0A); await db.exec(SCHELET_S0B); await db.exec(SCHELET_S9A); await db.exec(HR_AZI); await db.exec(DATE)
  const lant = [[NUME_S0A, PLAFON_STANDARD], [NUME_S0B, PLAFON_STANDARD], [NUME_S9A, PLAFON_LIVRARE], [NUME_S9AP, PLAFON_STANDARD], [NUME_S6, PLAFON_LIVRARE],
    [NUME_S6C, PLAFON_LIVRARE], [NUME_ACC, PLAFON_LIVRARE], ...(s4a ? [[NUME_S4A, PLAFON_LIVRARE]] : [])]
  for (const [n, p] of lant) {
    const a = await livreaza(db, MIGS[n], { nume: n, plafon: p })
    if (!a.ok) throw new Error(`${n} nu se aplică pe schelet: ` + a.eroare)
  }
  if (date) await db.exec(DATE_B)
  return db
}
const DETALIU = `SELECT p.proname::text AS nume, jsonb_build_object('tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text,
    'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text, 'proprietar', pg_get_userbyid(p.proowner)::text,
    'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
    'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
       || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
    'corp_md5', md5(replace(p.prosrc, chr(13), '')), 'comentariu', coalesce(obj_description(p.oid, 'pg_proc'), '-')) AS d
  FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_ctc\\_%' ORDER BY p.proname`
const POL_MD5 = `SELECT md5(string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polpermissive::text || ':' || p.polroles::regrole[]::text
    || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), E'\\n' ORDER BY c.relname COLLATE "C", p.polname COLLATE "C")) AS m
  FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('ctc_carte_configuratii', 'ctc_carte_unitati',
    'ctc_pccvi_randuri', 'ctc_pccvi_confirmari', 'ctc_registru_serii', 'ctc_registru_documente', 'ctc_registru_semnaturi', 'ctc_registru_intentii', 'ctc_documente_carte')`
const stare = async db => {
  const r = (await db.query(DETALIU)).rows
  const t = (await db.query(`SELECT (SELECT string_agg(tgname::text || ':' || tgfoid::regprocedure::text || ':' || tgtype || ':' || tgenabled::text || ':' || tgdeferrable::text, ',' ORDER BY tgname::text)
      FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'ctc\\_%')) AS tg,
    (SELECT string_agg(polname::text || ':' || pg_get_expr(polqual, polrelid), ',' ORDER BY polname::text) FROM pg_policy WHERE polrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'ctc\\_%')) AS pol,
    (SELECT string_agg(c.relname::text || ':' || coalesce(c.relacl::text, '-') || ':' || coalesce(c.reloptions::text, '-'), ',' ORDER BY c.relname::text) FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE '%ctc\\_%') AS rel,
    md5(pg_get_viewdef('public.v_ctc_carte_schelet'::regclass)) AS vedere`)).rows[0]
  return JSON.stringify({ fn: r, ...t })
}
// apel ca un cont, în tranzacția lui; COMMIT separat: { rows, n } / { code, unde } — unde = funcția PL/pgSQL care a ridicat eroarea (din contextul
// erorii), „commit” dacă a picat COMMIT-ul; n = câte apeluri ale funcției de acces a făcut instrucțiunea (injecția, citit înainte de COMMIT / ROLLBACK)
const undeDin = e => ((String(e.where || '').match(/PL\/pgSQL function (?:public\.)?(\w+)\(/) || [])[1] || 'instructiune')
async function ca (db, cont, sql, { proba = false } = {}) {
  await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${U[cont]}', true);`)
  let r, n
  try { r = await db.query(sql); const c = (await db.query(`SELECT current_setting('test.n', true) AS n, current_setting('test.nb', true) AS nb, current_setting('test.nc', true) AS nc`)).rows[0]; n = { a: Number(c.n || 0), b: Number(c.nb || 0), c: Number(c.nc || 0) } }
  catch (e) { await db.exec('ROLLBACK'); return { code: e.code, message: e.message, unde: undeDin(e) } }
  try { await db.exec(proba ? 'ROLLBACK' : 'COMMIT'); return { rows: r.rows, n } } catch (e) { try { await db.exec('ROLLBACK') } catch { /* închisă */ } return { code: e.code, message: e.message, unde: 'commit' } }
}
const BLOCURI_DRY = ['t_regresie OK', 't_citire OK', 't_acces_luat OK', 't_garda OK', 't_s6 OK', 't_s4a OK', 'TOTUL OK']
const NUMARA = `SELECT (SELECT count(*) FROM public.profiles)::int AS p, (SELECT count(*) FROM public.ctc_carti)::int AS c, (SELECT count(*) FROM public.executie_proiecte)::int AS ep,
  (SELECT count(*) FROM public.ctc_carte_configuratii)::int AS k, (SELECT count(*) FROM public.ctc_documente_carte)::int AS dc, (SELECT count(*) FROM public.ctc_registru_documente)::int AS d,
  (SELECT count(*) FROM public.ctc_subtraversari)::int AS s, (SELECT count(*) FROM public.ctc_pccvi_coloane)::int AS kc, (SELECT count(*) FROM public.executie_acces_proiect)::int AS a,
  (SELECT count(*) FROM pg_proc WHERE proname LIKE 'zz\\_dry%')::int AS z, (SELECT count(*) FROM pg_trigger WHERE tgname LIKE '%dry\\_20270201a%')::int AS t`
async function dry (db, text = DRY) {
  const note = []
  const inainte = await db.query(NUMARA)
  let eroare = null
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const dupa = await db.query(NUMARA)
  const lipsa = BLOCURI_DRY.filter(t => !note.some(n => n.startsWith('DRY 20270201a ' + t)))
  return { ok: !eroare && lipsa.length === 0 && JSON.stringify(inainte.rows[0]) === JSON.stringify(dupa.rows[0]), eroare, lipsa, note }
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. validatorul runnerului, fișierele, detectorul porților, LOCK-ul static, generatorul')
const LOCK = 'LOCK TABLE public.ctc_documente_carte, public.ctc_carte_configuratii, public.ctc_carte_unitati, public.ctc_pccvi_randuri, public.ctc_pccvi_confirmari, public.ctc_registru_serii, public.ctc_registru_documente, public.ctc_registru_semnaturi, public.ctc_registru_intentii, public.v_ctc_carte_schelet IN ACCESS EXCLUSIVE MODE NOWAIT;'
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(PLAFON_LIVRARE === 15000 && PLAFON_STANDARD === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE} + --plafon-extins: ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vx.ok && /PLAFON_EXTINS_DIFERIT/.test(vx.out), 'migrarea fără --plafon-extins = refuz PLAFON_EXTINS_DIFERIT: ' + vx.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr3 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE), '--plafon-extins')
  ok(!vr3.ok && /PLAFON_EXTINS_DIFERIT/.test(vr3.out), 'revenirea cu --plafon-extins = refuz (nu declară opțiunea): ' + vr3.out.split('\n')[0].slice(0, 120))
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, F_PREVIEW, F_CONC, F_GEN, `supabase/tests/${NUME}_migrare.sablon`, `supabase/tests/${NUME}_revenire.sablon`,
    'scripts/pglite/test_ctc_citire_proiect_local.mjs'].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control (tab doar în .tsv)`)
  }
  for (const f of [F_PREVIEW, F_DRY]) {
    const meta = citeste(f).split('\n').filter(l => l.startsWith('\\'))
    const rele = meta.filter(l => !/^\\echo [^\\]/.test(l))
    const sectiuni = meta.map(l => (l.match(/^\\echo === (\w+)\./) || [])[1]).filter(Boolean).join(',')
    ok(!rele.length && (f !== F_PREVIEW || sectiuni === '0,0a,1,2,3,4,5,6'), `${f}: comenzile psql = doar „\\echo <text>” cu un backslash (${meta.length}; secțiuni ${sectiuni || '-'})${rele.length ? ' RELE: ' + rele.join(' | ').slice(0, 120) : ''}`)
  }
  let det
  try { det = { ok: true, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) } }
  ok(det.ok, 'detectorul porților Izometrie (CI izometrie-porti-regula) trece pe tot depozitul: ' + det.out.trim().split('\n').slice(-2).join(' | ').slice(0, 200))
  ok(/^-- IZO_PORTI: neatins — .{10,}$/m.test(MIG) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(REV), 'migrarea și revenirea declară „IZO_PORTI: neatins”')
  for (const [t, n] of [[MIG, 'migrarea'], [REV, 'revenirea']]) {
    const linii = t.split('\n').filter(l => /^\s*LOCK /.test(l))
    ok(linii.length === 1 && linii[0] === LOCK && t.indexOf(LOCK) > t.indexOf('END $pre$;') && t.indexOf(LOCK) < t.indexOf('DO $stare$') && !/EXECUTE\s+'LOCK/i.test(t),
      `${n}: UN SINGUR LOCK, static, la nivelul de sus, ÎNAINTEA verificărilor de stare ($stare$); nimic dinamic`)
  }
  const asteptatZi = ['ctc_carte_configuratii', 'ctc_carte_unitati', 'ctc_documente_carte', 'ctc_pccvi_confirmari', 'ctc_pccvi_randuri', 'ctc_registru_documente',
    'ctc_registru_intentii', 'ctc_registru_semnaturi', 'ctc_registru_serii', 'v_ctc_carte_schelet'].map(x => 'public.' + x).join('\n')
  const zm = ziRelatii(join(ROOT, F_MIG)), zr = ziRelatii(join(ROOT, F_REV))
  ok(zm.ok && zm.out === asteptatZi && zr.ok && zr.out === asteptatZi, `verificarea de zi a runnerului (ag_zi_relatii) citește setul din text (10 relații; sursele vederii le adaugă pasul de zi): migrare „${zm.out.replace(/\n/g, ', ').slice(0, 120)}”`)
  const fDin = join(TMP, 'lock_dinamic.sql')
  writeFileSync(fDin, MIG.replace(LOCK, "DO $d$ BEGIN EXECUTE 'LOCK TABLE public.ctc_carti IN SHARE ROW EXCLUSIVE MODE NOWAIT'; END $d$;"))
  const zd = ziRelatii(fDin)
  ok(!zd.ok, 'martor: LOCK-ul în SQL dinamic = refuz de zi: ' + zd.out.split('\n')[0].slice(0, 140))
  let g
  try { g = { ok: true, out: execFileSync('node', [join(ROOT, F_GEN), '--verifica'], { encoding: 'utf8', cwd: ROOT }) } } catch (e) { g = { ok: false, out: String(e.stdout || e.message) } }
  ok(g.ok && /fisierele din repo = iesirea generatorului/.test(g.out), 'generatorul: migrarea și revenirea din repo = ieșirea lui (' + g.out.trim() + ')')
}

console.log('1. sursele independente: corpurile, blocurile, DETALII, STARE 20270131a, lista celor 114, amprentele chemate și deparsate')
{
  // rândul DETALII al funcției din blocul „DETALII <migrare>” al revenirii (o revenire are și blocul STARE al migrării dinainte)
  const detaliiRev = (rev, fn) => { const t = REVS[rev]; const m = rev.slice(0, 9); const s = intre(t, `      -- >>> DETALII ${m}`, `      -- <<< DETALII ${m}`) || t; return (s.split('\n').filter(l => l.trimStart().startsWith(`('${fn}(`) && l.includes("'corp_md5'")).map(l => l.trim().replace(/\),?$/, ')'))) }
  for (const [fn, mig, rev, titluri] of TINTE) {
    const vechi = bloc(MIGS[mig], fn), nou = bloc(MIG, fn), repus = bloc(REV, fn)
    const bl = nou ? blocuriDin(nou) : []
    const rd = detaliiRev(rev, fn)
    ok(vechi && nou && repus && faraBlocuri(nou) === vechi.replace(/^CREATE FUNCTION /, 'CREATE OR REPLACE FUNCTION ') && repus === vechi.replace(/^CREATE FUNCTION /, 'CREATE OR REPLACE FUNCTION ')
      && rd.length === 1 && rd[0].includes(`'corp_md5', '${md5(corp(vechi))}'`),
      `${fn}: corpul nou fără blocuri (rândul vechi repus) = corpul ${mig.slice(0, 9)} octet cu octet; revenirea = corpul vechi VERBATIM; md5 vechi = DETALII ${rev.slice(0, 9)}`)
    ok(bl.length === titluri.length && bl.every((b, i) => b.titlu.startsWith(titluri[i]))
      && bl.every(b => (b.titlu.startsWith('ÎNCADRARE: ') ? b.text === '  BEGIN' : /USING ERRCODE = '(42501|40001)'|UPDATE public\.ctc_pvla_intentii/.test(b.text)) && !/EXECUTE|izo_/i.test(b.text)),
      `${fn}: blocurile = ${titluri.join(' + ')} (în ordine)`)
    // FINAL imediat înaintea RETURN-ului rezultatului; după el DOAR handlerul ÎNCADRĂRII, apoi „END $f$;”; RETRY imediat înaintea întoarcerii rezultatului vechi;
    // handlerul = forma EXACTĂ (aceeași expresie ca FINAL); începutul încadrării = imediat după un „END IF;” și înaintea oricărei instrucțiuni care așteaptă
    if (nou) {
      const L = nou.split('\n')
      const iFin = L.findIndex(l => l.startsWith('  -- >>> 20270201a: înaintea rezultatului'))
      const iRe = L.findIndex(l => l.startsWith('  -- >>> 20270201a: reîncercare ('))
      const iIs = L.findIndex(l => l.startsWith('  -- >>> 20270201a: ÎNCADRARE: ')), iIh = L.findIndex(l => l.startsWith('  -- >>> 20270201a: ÎNCADRARE, handlerul'))
      const finSf = L.findIndex((l, n) => n > iFin && l === '  -- <<< 20270201a'), ihSf = L.findIndex((l, n) => n > iIh && l === '  -- <<< 20270201a')
      const finTxt = (bl.find(b => b.titlu.startsWith('înaintea rezultatului')) || {}).text || ''
      const cond = (finTxt.match(/^  IF (.*) THEN$/m) || [])[1], msg = (finTxt.match(/RAISE EXCEPTION '([^']+)' USING ERRCODE = '42501'/) || [])[1]
      const handlerAsteptat = ['  EXCEPTION WHEN OTHERS THEN', `    IF ${cond} THEN`, `      RAISE EXCEPTION '${msg}' USING ERRCODE = '42501';`, '    END IF;', '    RAISE;', '  END;'].join('\n')
      const astInainte = L.slice(0, iIs).filter(l => /\bFOR (UPDATE|SHARE|KEY SHARE|NO KEY UPDATE)\b|^\s*(LOCK|INSERT|UPDATE|DELETE)\b|_intentie\(|pg_advisory/i.test(l.replace(/--.*$/, '')))
      const finOk = iFin < 0 ? !titluri.includes('înaintea rezultatului') : /^  RETURN v_\w+;$/.test(L[finSf + 1]) && L[finSf + 2] === L[iIh] && L[ihSf + 1] === 'END $f$;' && ihSf + 2 === L.length
      const incOk = !titluri.includes('ÎNCADRARE: ') ? iIs < 0 && iIh < 0 : iIs > 0 && L[iIs - 1] === '  END IF;' && astInainte.length === 0 && !!cond && !!msg && (bl.find(b => b.titlu.startsWith('ÎNCADRARE, handlerul')) || {}).text === handlerAsteptat && iIs < Math.min(...[iRe, iFin].filter(x => x >= 0))
      const reOk = iRe < 0 ? !titluri.includes('reîncercare') : L[L.findIndex((l, n) => n > iRe && l === '  -- <<< 20270201a') + 1].startsWith('  IF v_rez IS NOT NULL THEN')
      ok(finOk && reOk && incOk, `${fn}: ordinea — ÎNCADRAREA după verificarea de la început (nimic care așteaptă înainte), ${iRe >= 0 ? 'RETRY înaintea rezultatului vechi, ' : ''}${iFin >= 0 ? 'FINAL înaintea RETURN-ului final' : 'fără FINAL'}, handlerul EXACT (= condiția FINAL) chiar înaintea „END $f$;”`)
    }
  }
  // garda: PRE imediat după IF-ul dreptului; acces pe cartea veche (v_vechi_nou) și pe cea nouă (nu la DELETE)
  const gN = bloc(MIG, 'fn_ctc_doc_sursa_garda').split('\n'), iP = gN.findIndex(l => l.startsWith('  -- >>> 20270201a: accesul'))
  ok(iP > 0 && gN[iP - 1] === '  END IF;' && /fn_ctc_carte_drept\(NEW\.carte_id, true\)\) THEN$/.test(gN[iP - 3]) && gN[iP + 1].includes("(v_vechi_nou AND NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = OLD.carte_id), false), false)) OR (TG_OP <> 'DELETE' AND NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = NEW.carte_id), false), false))"),
    'garda BEFORE: blocul de acces imediat după dreptul pe carte, pe cartea veche (sursă nouă înainte) și pe cea nouă (nu la ștergere)')
  const gBloc = blocuriDin(bloc(MIG, 'fn_ctc_doc_sursa_garda'))[0]?.text || ''
  ok(/IF TG_OP = 'UPDATE' AND NEW\.id IS DISTINCT FROM OLD\.id THEN\n\s+RAISE EXCEPTION '[^']+' USING ERRCODE = '23514';/.test(gBloc),
    'garda BEFORE: id-ul unui rând pe o sursă nouă (înainte sau după) nu se schimbă (împerecherea gărzii de la sfârșitul instrucțiunii e exactă) — review r1 P2')
  // S4a (review r1 P1): pe calea cheii vechi rândul de acum se citește O SINGURĂ dată și chiar rândul verificat se întoarce (fără o a doua citire)
  const s4Bloc = (blocuriDin(bloc(MIG, 'fn_ctc_pccvi_coloane_salveaza')).find(b => b.titlu.startsWith('reîncercarea întoarce')) || {}).text || ''
  ok((s4Bloc.match(/SELECT k\.\* INTO v_k/g) || []).length === 1 && /RAISE EXCEPTION [^\n]+ USING ERRCODE = '40001';\n\s+END IF;\n\s+RETURN v_k;$/.test(s4Bloc),
    'S4a, cheia veche: o singură citire a rândului, verificat și întors în același bloc (review r1 P1)')
  // DETALII aplicate / noi, STARE 20270131a
  const randuri = (t, a, b) => (intre(t, a, b) || '').split('\n').slice(1).map(l => l.trim().replace(/,$/, '')).filter(Boolean)
  const asteptatVechi = TINTE.map(([fn, , rev]) => detaliiRev(rev, fn)[0])
  const asteptatNou = [...asteptatVechi.map((r, i) => r.replace(/'corp_md5', '[0-9a-f]{32}'/, `'corp_md5', '${md5(corp(bloc(MIG, TINTE[i][0])))}'`))]
  ok(JSON.stringify(randuri(MIG, '      -- >>> DETALII APLICATE', '      -- <<< DETALII APLICATE')) === JSON.stringify(asteptatVechi)
    && JSON.stringify(randuri(REV, '      -- >>> DETALII APLICATE', '      -- <<< DETALII APLICATE')) === JSON.stringify(asteptatVechi),
    'DETALII APLICATE (migrare $stare$, revenire $post$) = rândurile DETALII din revenirile 20270123a / 20270130a / 20270131a (4 funcții)')
  const noiMig = randuri(MIG, '      -- >>> DETALII 20270201a', '      -- <<< DETALII 20270201a'), noiRev = randuri(REV, '      -- >>> DETALII 20270201a', '      -- <<< DETALII 20270201a')
  ok(JSON.stringify(noiMig.slice(0, 4)) === JSON.stringify(asteptatNou) && JSON.stringify(noiRev) === JSON.stringify(noiMig) && noiMig.length === 6
    && NOI.every(f => noiMig.some(r => r.includes(`'corp_md5', '${md5(corp(bloc(MIG, f)))}'`) && r.startsWith(`('${f}(`))),
    'DETALII 20270201a (migrare $post$, revenire $stare$) = md5-ul corpurilor din migrare (4 schimbate + 2 noi), restul atributelor = cele aplicate')
  const ST = intre(MIG, '      -- >>> STARE 20270131a (= DETALII din supabase/revenire/20270131a_ctc_pvla_catalog_ROLLBACK.sql; generate de scripts/pglite/genereaza_20270201a.cjs)\n', '\n      -- <<< STARE 20270131a')
  const DS4 = intre(REVS[NUME_S4A], '      -- >>> DETALII 20270131a (generate de scripts/pglite/test_ctc_pvla_catalog_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', '\n      -- <<< DETALII 20270131a')
  ok(ST && DS4 && ST.replace(/,$/, '') === DS4 && DS4.split('\n').length === 26, 'STARE 20270131a din $stare$ = DETALII din revenirea 20270131a (25 de funcții noi + amprenta), octet cu octet')
  const S89 = [...nume(listaIn(MIGS[NUME_S6], 'v_straine')[0]), ...nume(listaIn(REVS[NUME_S6C], 'v_proprii')[0])], S25 = nume(listaIn(REVS[NUME_S4A], 'v_noi')[0])
  const L114 = [...S89, ...S25], lm = listaIn(MIG, 'v_straine').map(nume), lr = listaIn(REV, 'v_straine').map(nume)
  ok(S89.length === 89 && S25.length === 25 && lm.length === 1 && JSON.stringify([...lm[0]].sort()) === JSON.stringify([...L114].sort())
    && lr.length === 1 && JSON.stringify([...lr[0]].sort()) === JSON.stringify([...L114, ...NOI].sort()),
    'v_straine: migrarea = cele 89 (80 din 20270129a + 9 S6) + cele 25 S4a (v_noi din revenirea S4a); revenirea = aceleași + cele 2 noi')
  const amp = Object.fromEntries([...(intre(MIG, 'DO $stare$', 'END $stare$;') || '').matchAll(/\('public\.(fn_\w+)\([^)]*\)', '([0-9a-f]{32})'/g)].map(m => [m[1], m[2]]))
  ok(amp.fn_ctc_drept === md5(corp(bloc(MIGS[NUME_S0A], 'fn_ctc_drept'))) && amp.fn_ctc_carte_drept === md5(corp(bloc(MIGS[NUME_S0A], 'fn_ctc_carte_drept')))
    && amp.fn_executie_proiect_permis === md5(corp(bloc(SCHELET_S0B, 'fn_executie_proiect_permis'))) && amp.fn_sud_drept === md5(corpTxt(SCHELET_S0B, 'CREATE OR REPLACE FUNCTION public.fn_sud_drept('))
    && amp.fn_sud_drept_buletine === (MIGS[NUME_S0B].match(/\('public\.fn_sud_drept_buletine\(bigint\)', '([0-9a-f]{32})'/) || [])[1] && Object.keys(amp).length === 5,
    '$stare$ cere EXACT corpurile funcțiilor chemate (S0a, scheletul 20261209a / 20270114a, constanta 20270123a pentru fn_sud_drept_buletine)')
  // revenirea repune vederea 20270122a VERBATIM; vederea nouă diferă DOAR prin filtrul final (și comentariul lui)
  const vVechi = MIGS[NUME_S0A].slice(MIGS[NUME_S0A].indexOf('CREATE VIEW public.v_ctc_carte_schelet'), MIGS[NUME_S0A].indexOf(' WHERE public.fn_ctc_drept(false);') + ' WHERE public.fn_ctc_drept(false);'.length)
  const vRev = REV.slice(REV.indexOf('CREATE OR REPLACE VIEW public.v_ctc_carte_schelet'), REV.indexOf(' WHERE public.fn_ctc_drept(false);') + ' WHERE public.fn_ctc_drept(false);'.length)
  const vNou = MIG.slice(MIG.indexOf('CREATE OR REPLACE VIEW public.v_ctc_carte_schelet'), MIG.indexOf(' WHERE public.fn_ctc_carte_citire(c.id);') + ' WHERE public.fn_ctc_carte_citire(c.id);'.length)
  const capVechi = vVechi.slice(0, vVechi.indexOf('\n -- doar pentru conturile')), capNou = vNou.slice(0, vNou.indexOf('\n -- 20270201a:'))
  ok(vRev === vVechi.replace('CREATE VIEW ', 'CREATE OR REPLACE VIEW ') && capNou === capVechi.replace('CREATE VIEW ', 'CREATE OR REPLACE VIEW ') && capNou.length > 1000,
    'vederea: revenirea = textul 20270122a VERBATIM; migrarea = același SELECT, doar filtrul final schimbat (fn_ctc_carte_citire)')
}

console.log('2. aplicarea prin runner + dry-run + preview + amprentele deparsate')
{
  const db = await bazaNoua()
  const s0 = await stare(db)
  // preview (fără comenzile psql) pe baza de dinainte: toate amprentele „egal”
  await db.exec('CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version text, name text);')
  let prev
  try { prev = await db.exec(citeste(F_PREVIEW).split('\n').filter(l => !l.startsWith('\\')).join('\n')) } catch (e) { prev = e }
  const a0 = Array.isArray(prev) ? prev.find(r => r.fields?.some(f => f.name === 'egal')) : null
  ok(a0 && a0.rows.length === 12 && a0.rows.every(r => r.egal === true), 'preview (secțiunea 0a) pe baza de dinainte: cele 12 amprente cerute = egal' + (a0 ? ' ' + a0.rows.filter(r => !r.egal).map(r => r.ce).join(', ') : ': ' + String(prev?.message || '').slice(0, 120)))
  const fara = await dry(db)
  ok(!fara.ok && /t_regresie FAIL/.test(fara.eroare || ''), 'dry-run pe baza fără 20270201a = eșec (t_regresie): ' + (fara.eroare || 'TRECE').slice(0, 90))
  const polV = (await db.query(POL_MD5)).rows[0].m, viewV = (await db.query(`SELECT md5(pg_get_viewdef('public.v_ctc_carte_schelet'::regclass)) AS m`)).rows[0].m
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^20270201a: starea de pornire OK/.test(n)) && a.note.some(n => /^20270201a: sfarsit la \d+ ms/.test(n)), 'aplicarea prin runner (L15 v2, 15000)' + (a.ok ? '' : ': ' + a.eroare))
  const polN = (await db.query(POL_MD5)).rows[0].m, viewN = (await db.query(`SELECT md5(pg_get_viewdef('public.v_ctc_carte_schelet'::regclass)) AS m`)).rows[0].m
  const calc = { POLITICI_MD5_VECHI: polV, POLITICI_MD5_NOI: polN, VIEW_MD5_VECHI: viewV, VIEW_MD5_NOU: viewN }
  if (process.argv.includes('--scrie-amprente')) {
    let g = readFileSync(join(ROOT, F_GEN), 'utf8')
    for (const [k, v] of Object.entries(calc)) g = g.replace(new RegExp(`(  ${k}: ')[0-9a-f]{32}(')`), `$1${v}$2`)
    writeFileSync(join(ROOT, F_GEN), g); console.log('     (amprentele deparsate rescrise în generator; rulați generatorul)')
  }
  ok(Object.entries(calc).every(([k, v]) => GEN.CONST[k] === v) && polV !== polN && viewV !== viewN,
    'amprentele deparsate din generator (politici / vedere, înainte și după) = cele calculate pe lanțul real: ' + JSON.stringify(calc).slice(0, 160))
  const det = Object.fromEntries((await db.query(DETALIU)).rows.map(r => [r.nume, r.d]))
  const d0 = Object.fromEntries(JSON.parse(s0).fn.map(r => [r.nume, r.d]))
  const schimbate = Object.keys(d0).filter(f => JSON.stringify(det[f]) !== JSON.stringify(d0[f])), noi = Object.keys(det).filter(f => !(f in d0))
  ok(JSON.stringify(schimbate.sort()) === JSON.stringify(TINTE.map(t => t[0]).sort()) && JSON.stringify(noi.sort()) === JSON.stringify([...NOI].sort())
    && schimbate.every(f => Object.keys(det[f]).every(k => k === 'corp_md5' || det[f][k] === d0[f][k])),
    `după aplicare: schimbate EXACT cele 4 (doar corpul: proprietar, drepturi, DEFINER, calea, comentariul neschimbate), noi EXACT cele 2 (${schimbate.length} / ${noi.length})`)
  const s1 = JSON.parse(await stare(db)), s0j = JSON.parse(s0)
  ok(s1.rel === s0j.rel && s1.tg === s0j.tg.split(',').concat(['del:8', 'ins:4', 'upd:16'].map(x => `trg_ctc_doc_sursa_garda_final_${x.split(':')[0]}:fn_ctc_doc_sursa_garda_final():${x.split(':')[1]}:O:false`)).sort().join(','),
    'drepturile / opțiunile relațiilor ctc_ neschimbate; trigger-ele = cele de dinainte + cele 3 de la sfârșitul instrucțiunii (neamânabile)')
  const d = await dry(db)
  ok(d.ok, `dry-run: ${BLOCURI_DRY.length} blocuri OK, ROLLBACK, nimic rămas` + (d.eroare ? ': ' + d.eroare : '') + (d.lipsa.length ? ' lipsă ' + d.lipsa.join(',') : ''))
  const re = await livreaza(db, MIG)
  ok(!re.ok && /20270201a: obiectele noi exista deja/.test(re.eroare), 'reaplicarea = refuz (obiectele noi există): ' + (re.eroare || 'APLICAT').slice(0, 110))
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
    `# 20270201a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18+ scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier: cele 4 funcții „schimbat”, cele 2 „creat”, cele 9 politici „schimbat”, trigger-ul „creat”, vederea „schimbat”
  const fn = revizuit.filter(x => x.startsWith('functie\t')), pol = revizuit.filter(x => x.startsWith('politica\t')), tg = revizuit.filter(x => x.startsWith('trigger\t'))
  const fnNume = op => fn.filter(x => x.endsWith('\t' + op)).map(x => x.split('\t')[1].match(/public\.(fn_\w+)\(/)[1]).sort()
  ok(JSON.stringify(fnNume('schimbat')) === JSON.stringify(TINTE.map(t => t[0]).sort()) && JSON.stringify(fnNume('creat')) === JSON.stringify([...NOI].sort())
    && pol.length === 9 && pol.every(x => x.endsWith('\tschimbat')) && tg.length === 3 && tg.every(x => x.endsWith('\tcreat') && x.includes('trg_ctc_doc_sursa_garda_final_'))
    && revizuit.filter(x => !/^(functie|politica|trigger|constrangere|relatie|coloana)\t/.test(x)).length === 0,
    `lista revizuită: 4 funcții schimbate + 2 create, 9 politici schimbate, trigger-ul de la COMMIT creat (+ constrângerea lui), vederea (${revizuit.length} rânduri)`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && await stare(b) === s0, 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !/ctc_registru_intentii_select/.test(l)).join('\n'))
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
await refuzMig('S4a neaplicată', null, /lipsesc auth\.uid\(\) \/ tabelele S0a \/ S0b \/ S6 \/ S4a/, { s4a: false })
await refuzMig('o funcție fn_ctc_ în plus (o migrare ulterioară)', `CREATE FUNCTION public.fn_ctc_zz_alta() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;`, /functii fn_ctc_ necunoscute.*fn_ctc_zz_alta/)
await refuzMig('corpul S4a al coloanelor schimbat', `CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_coloane_salveaza(p_cheie uuid, p_rand bigint, p_versiune_citita integer, p_coloane jsonb) RETURNS public.ctc_pccvi_coloane LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`, /starea nu e cea asteptata \(fn_ctc_pccvi_coloane_salveaza\): corp_md5/)
await refuzMig('garda surselor schimbată', `CREATE OR REPLACE FUNCTION public.fn_ctc_doc_sursa_garda() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NEW; END $f$;`, /starea nu e cea asteptata \(fn_ctc_doc_sursa_garda\): corp_md5/)
await refuzMig('o politică de citire schimbată', `ALTER POLICY ctc_registru_serii_select ON public.ctc_registru_serii USING (true);`, /politicile de citire .* nu sunt cele de azi/)
await refuzMig('o politică în plus pe ctc_pccvi_randuri', `CREATE POLICY zz_alta ON public.ctc_pccvi_randuri FOR SELECT TO authenticated USING (true);`, /politicile de citire .* nu sunt cele de azi/)
await refuzMig('un trigger în plus pe ctc_documente_carte', `CREATE TRIGGER zz_alt AFTER INSERT ON public.ctc_documente_carte FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();`, /trigger-ele ctc_documente_carte nu sunt cele de azi/)
await refuzMig('vederea scheletului schimbată', `CREATE OR REPLACE VIEW public.v_ctc_carte_schelet WITH (security_invoker = on) AS SELECT * FROM public.v_ctc_carte_schelet_zz;`.replace('SELECT * FROM public.v_ctc_carte_schelet_zz', (MIGS[NUME_S0A].slice(MIGS[NUME_S0A].indexOf('CREATE VIEW public.v_ctc_carte_schelet WITH (security_invoker = on) AS\n') + 'CREATE VIEW public.v_ctc_carte_schelet WITH (security_invoker = on) AS\n'.length, MIGS[NUME_S0A].indexOf(' WHERE public.fn_ctc_drept(false);')) + ' WHERE true')), /vederea v_ctc_carte_schelet nu e cea din 20270122a/)
await refuzMig('funcția de acces a Execuției schimbată', `CREATE OR REPLACE FUNCTION public.fn_executie_proiect_permis(p_proiect bigint, p_scriere boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$;`, /lipsesc sau nu au amprentele livrate/)
{
  const db = await bazaNoua({ date: true })
  const s0 = await stare(db)
  const a = await livreaza(db, MIG)
  const s1 = await stare(db)
  ok(a.ok, 'aplicare pentru revenire (cu date pe cartea B)' + (a.ok ? '' : ': ' + a.eroare))
  ok(!(await revino(db, REV, { plafon: 5000 })).ok && await stare(db) === s1, 'revenirea cu plafonul 5000 = refuz (cere 2000)')
  ok(!(await revino(db, REV, { nume: NUME })).ok && await stare(db) === s1, 'revenirea cu marcajul migrării = refuz')
  ok(!(await revino(db, REV, { marcaj: false })).ok && await stare(db) === s1, 'revenirea fără marcaj = refuz')
  await db.exec(`CREATE FUNCTION public.fn_ctc_zz_alta() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;`)
  const vA = await revino(db)
  ok(!vA.ok && /functii fn_ctc_ necunoscute .*fn_ctc_zz_alta/.test(vA.eroare), 'revenirea cu o migrare ulterioară aplicată = refuz: ' + (vA.eroare || 'APLICAT').slice(0, 100))
  await db.exec('DROP FUNCTION public.fn_ctc_zz_alta()')
  await db.exec(`CREATE FUNCTION public.zz_depinde(bigint) RETURNS boolean LANGUAGE sql AS $f$ SELECT public.fn_ctc_carte_citire($1) $f$;`)
  const vD = await revino(db)
  ok(!vD.ok && /alte obiecte depind de fn_ctc_carte_citire/.test(vD.eroare), 'revenirea cu un obiect străin care cheamă fn_ctc_carte_citire = refuz: ' + (vD.eroare || 'APLICAT').slice(0, 100))
  await db.exec('DROP FUNCTION public.zz_depinde(bigint)')
  const v = await revino(db)
  ok(v.ok && await stare(db) === s0 && v.note.some(n => /starea de dinainte repusa/.test(n)),
    'revenirea: starea de dinainte EXACT (funcțiile fn_ctc_: corpuri, drepturi, comentarii; trigger-e, politici, drepturi, vederea)' + (v.ok ? '' : ': ' + v.eroare))
  const v2 = await revino(db)
  ok(!v2.ok && /migrarea 20270201a nu e aplicata/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok && await stare(db) === s1, 're-aplicarea după revenire = aceeași stare' + (a2.ok ? '' : ': ' + a2.eroare))
  const d = await dry(db)
  ok(d.ok, 're-aplicarea după revenire + dry-run' + (d.eroare ? ': ' + d.eroare : ''))
  await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversare_anuleaza(p_cheie uuid, p_subtraversare bigint, p_versiune integer, p_motiv text) RETURNS public.ctc_subtraversari LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`)
  const s3 = await stare(db)
  const v3 = await revino(db)
  ok(!v3.ok && /starea nu e cea din 20270201a \(fn_ctc_subtraversare_anuleaza\): corp_md5/.test(v3.eroare) && await stare(db) === s3, 'revenirea cu un corp schimbat după migrare = refuz, nimic schimbat: ' + (v3.eroare || 'APLICAT').slice(0, 100))
  await db.close()
}

console.log('5. acces luat ÎN TIMPUL cererii (injecție pe funcția de acces, doar în probă) + reîncercarea S4a + mutanți')
// funcția de acces cu numărătoare: „da” (regula reală) la primele test.limita apeluri, „nu” după; test.n = câte apeluri au fost
const INJECTIE = `CREATE OR REPLACE FUNCTION public.fn_executie_proiect_permis(p_proiect bigint, p_scriere boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE n integer := coalesce(nullif(current_setting('test.n', true), ''), '0')::integer + 1;
BEGIN
  PERFORM set_config('test.n', n::text, false);
  IF n > coalesce(nullif(current_setting('test.limita', true), ''), '1000000')::integer THEN RETURN false; END IF;
  RETURN p_scriere IS NOT NULL AND (public.fn_executie_acces_nerestrans() OR (p_proiect IS NOT NULL AND p_proiect = ANY (public.fn_executie_acces_lista(p_scriere))));
END $f$;
-- dreptul pe buletinele NDT (S2b) și citirea fișierului (fn_sud_drept 'citire'), fiecare cu numărătoarea lui: „da” la primele test.limita_b /
-- test.limita_c apeluri, „nu” după (regulile reale S2b nu se probează aici: proba privește DOAR reverificarea lor de către garda de la sfârșitul instrucțiunii)
CREATE OR REPLACE FUNCTION public.fn_sud_drept_buletine(p_proiect bigint) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE n integer := coalesce(nullif(current_setting('test.nb', true), ''), '0')::integer + 1;
BEGIN
  PERFORM set_config('test.nb', n::text, false);
  RETURN n <= coalesce(nullif(current_setting('test.limita_b', true), ''), '1000000')::integer;
END $f$;
CREATE OR REPLACE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE n integer;
BEGIN
  IF p_nivel IS DISTINCT FROM 'citire' THEN RETURN true; END IF;
  n := coalesce(nullif(current_setting('test.nc', true), ''), '0')::integer + 1;
  PERFORM set_config('test.nc', n::text, false);
  RETURN n <= coalesce(nullif(current_setting('test.limita_c', true), ''), '1000000')::integer;
END $f$;`
const lim = async (db, l, lb = 1000000, lc = 1000000) => db.exec(`SELECT set_config('test.n', '0', false), set_config('test.limita', '${l}', false), set_config('test.nb', '0', false), set_config('test.limita_b', '${lb}', false), set_config('test.nc', '0', false), set_config('test.limita_c', '${lc}', false)`)
const LEAGA_DOC = d => `INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (2, 'PVLA', 'proba', 900, 'registru', 'ctc-documente', ${Number(d)})`
// scenariile pe o bază (migrarea dată, injecția pusă), ca RESTRANS pe cartea B (proiectul lui): rezultatul fiecărui pas = „ok” / „cod@funcția care a
// refuzat”. CALIBRAREA (pe migrarea ORIGINALĂ, apoi aceleași limite pe mutanți): martorul fiecărui scenariu numără apelurile funcției de acces (N); cu
// limita N - 1 doar ULTIMUL apel spune „nu” — verificarea finală (FINAL e ultima instrucțiune a RPC-ului; garda de instrucțiune rulează după toate
// trigger-ele de rând). Pe un mutant fără blocul respectiv, aceleași limite nu mai ating nicio verificare (sau alta funcție refuză).
async function injectie (text, L = null) {
  const db = await bazaNoua({ date: true })
  try {
    const a = await livreaza(db, text)
    if (!a.ok) return { aplicare: a.eroare }
    await db.exec(INJECTIE)
    // id-urile țintelor citite ÎNAINTE, ca proprietar, și date ca LITERALE: o subinterogare în cerere ar trece prin RLS-ul contului (care cheamă funcția
    // de acces injectată) și ar schimba cererea, nu doar verificarea probată
    const ids = (await db.query(`SELECT (SELECT min(id) FROM public.ctc_registru_documente WHERE carte_id = 2) AS d, (SELECT min(id) FROM public.ctc_pccvi_randuri WHERE carte_id = 2) AS r`)).rows[0]
    const R_B = String(ids.r), LEAGA = LEAGA_DOC(ids.d)
    // un buletin NDT confirmat pe proiectul cărții B (scris ca proprietar), legat ca sursă „buletin_ndt”
    const idB = (await db.query(`INSERT INTO public.sud_buletine (proiect_id, tronson_id, metoda, numar, numar_cheie, data_buletin, fisier_path, fisier_nume, fisier_sha256, stare, incarcat_de, confirmat_de, confirmat_la)
      VALUES (2, 2, 'PM', 'PB-1', 'PB1', DATE '2026-11-02', '2/2/pb1.pdf', 'pb1.pdf', repeat('b', 64), 'confirmat', '${U.EDITOR}', '${U.EDITOR}', now()) RETURNING id`)).rows[0].id
    const LEAGA_NDT = `INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, referinta_id) VALUES (2, 'NDT', 'proba', 901, 'buletin_ndt', 'izo-ndt', ${Number(idB)})`
    const R = {}, N = {}
    const rez = r => r.code ? `${r.code}@${r.unde}` : 'ok'
    const pas = async (k, l, sql, o) => { await lim(db, l); const r = await ca(db, 'RESTRANS', sql, o); R[k] = rez(r); return r }
    const martor = async (k, sql, o) => { await lim(db, 1000000); const r = await ca(db, 'RESTRANS', sql, o); R[k + '_martor'] = rez(r); N[k] = r.n?.a; return r }
    const lm = k => (L ? L[k] : N[k]) - 1
    // garda surselor: PRE (BEFORE, apelul 1) și garda de la sfârșitul instrucțiunii (ultimul apel)
    await martor('garda', LEAGA)
    await pas('garda_final', lm('garda'), LEAGA)
    await pas('garda_pre', 0, LEAGA)
    // dreptul pe buletinul NDT retras DUPĂ garda BEFORE (ultimul apel al dreptului pe buletine = garda de la sfârșitul instrucțiunii); accesul rămâne
    { await lim(db, 1000000); const r = await ca(db, 'RESTRANS', LEAGA_NDT); R.ndt_martor = rez(r); N.ndt = r.n?.b }
    { await lim(db, 1000000, (L ? L.ndt : N.ndt) - 1); R.ndt_final = rez(await ca(db, 'RESTRANS', LEAGA_NDT)) }
    // citirea fișierului NDT (fn_sud_drept 'citire') retrasă DUPĂ garda BEFORE; dreptul pe buletine și accesul rămân (review r2 P2); ROLLBACK
    { await lim(db, 1000000); const r = await ca(db, 'RESTRANS', LEAGA_NDT, { proba: true }); R.ndt_citire_martor = rez(r); N.ndt_citire = r.n?.c }
    { await lim(db, 1000000, 1000000, (L ? L.ndt_citire : N.ndt_citire) - 1); R.ndt_citire_final = rez(await ca(db, 'RESTRANS', LEAGA_NDT, { proba: true })) }
    { await lim(db, 1000000, 1000000, 0); R.ndt_citire_pre = rez(await ca(db, 'RESTRANS', LEAGA_NDT, { proba: true })) }
    // S6 salvarea (FINAL = ultimul apel) și reîncercarea (RETRY = ultimul apel pe calea reîncercării)
    const k6 = '00000000-0000-4000-8000-00000000c601'
    await martor('s6', `SELECT (${SUB(globalThis.crypto.randomUUID(), 2, 'TA7')}).id`, { proba: true })
    await pas('s6_final', lm('s6'), `SELECT (${SUB(globalThis.crypto.randomUUID(), 2, 'TA7')}).id`, { proba: true })
    await pas('s6_facut', 1000000, `SELECT (${SUB(k6, 2, 'TA8')}).id`)
    await martor('s6_retry', `SELECT (${SUB(k6, 2, 'TA8')}).id`, { proba: true })
    await pas('s6_retry', lm('s6_retry'), `SELECT (${SUB(k6, 2, 'TA8')}).id`, { proba: true })
    // S6 anularea
    const ka = '00000000-0000-4000-8000-00000000c602', idTA8 = String((await db.query(`SELECT id FROM public.ctc_subtraversari WHERE carte_id = 2 AND cod = 'TA8'`)).rows[0]?.id ?? 'NULL')
    await martor('anul', `SELECT (public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), ${idTA8}, 1, 'proba')).id`, { proba: true })
    await pas('anul_final', lm('anul'), `SELECT (public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), ${idTA8}, 1, 'proba')).id`, { proba: true })
    await pas('anul_facut', 1000000, `SELECT (public.fn_ctc_subtraversare_anuleaza('${ka}'::uuid, ${idTA8}, 1, 'proba')).id`)
    await martor('anul_retry', `SELECT (public.fn_ctc_subtraversare_anuleaza('${ka}'::uuid, ${idTA8}, 1, 'proba')).id`, { proba: true })
    await pas('anul_retry', lm('anul_retry'), `SELECT (public.fn_ctc_subtraversare_anuleaza('${ka}'::uuid, ${idTA8}, 1, 'proba')).id`, { proba: true })
    // S4a coloanele (FINAL = ultimul apel)
    await martor('s4a', `SELECT (public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), ${R_B}, 1, ${COL('obiect')})).versiune`, { proba: true })
    await pas('s4a_final', lm('s4a'), `SELECT (public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), ${R_B}, 1, ${COL('obiect')})).versiune`, { proba: true })
    // S4a reîncercarea: cheia b002 (scrisă de EDITOR ÎNAINTE de migrare, forma veche) — o reîncercare a EDITOR-ului: versiunea neschimbată = rândul de acum;
    // după o salvare nouă (v2, cu cheia c403 = forma nouă) = 40001; cheia c403 după o salvare v3 = rândul v2 (rezultatul primei salvări)
    await lim(db, 1000000)
    const r1 = await ca(db, 'EDITOR', `SELECT to_jsonb(x) AS j FROM public.fn_ctc_pccvi_coloane_salveaza('00000000-0000-4000-8000-00000000b002'::uuid, ${R_B}, NULL, ${COL('sector')}) x`)
    const v1 = (await db.query(`SELECT to_jsonb(k) AS j FROM public.ctc_pccvi_coloane k WHERE k.rand_id = ${R_B}`)).rows[0].j
    R.s4a_veche_aceeasi = r1.rows && JSON.stringify(r1.rows[0].j) === JSON.stringify(v1) ? 'ok' : JSON.stringify(r1).slice(0, 80)
    const r2 = await ca(db, 'EDITOR', `SELECT to_jsonb(x) AS j FROM public.fn_ctc_pccvi_coloane_salveaza('00000000-0000-4000-8000-00000000c403'::uuid, ${R_B}, 1, ${COL('lot')}) x`)
    const r3 = await ca(db, 'EDITOR', `SELECT to_jsonb(x) AS j FROM public.fn_ctc_pccvi_coloane_salveaza('00000000-0000-4000-8000-00000000b002'::uuid, ${R_B}, NULL, ${COL('sector')}) x`)
    R.s4a_veche_depasita = r3.code || 'ok'
    await ca(db, 'EDITOR', `SELECT (public.fn_ctc_pccvi_coloane_salveaza(gen_random_uuid(), ${R_B}, 2, ${COL('material')})).versiune`)
    const r4 = await ca(db, 'EDITOR', `SELECT to_jsonb(x) AS j FROM public.fn_ctc_pccvi_coloane_salveaza('00000000-0000-4000-8000-00000000c403'::uuid, ${R_B}, 1, ${COL('lot')}) x`)
    R.s4a_noua_prima = r2.rows && r4.rows && JSON.stringify(r4.rows[0].j) === JSON.stringify(r2.rows[0].j) && r2.rows[0].j.versiune === 2 ? 'ok' : JSON.stringify(r4).slice(0, 80)
    return { R, N }
  } finally { await db.close() }
}
const ASTEPTAT = {
  garda_martor: 'ok', garda_final: '42501@fn_ctc_doc_sursa_garda_final', garda_pre: '42501@fn_ctc_doc_sursa_garda',
  ndt_martor: 'ok', ndt_final: '42501@fn_ctc_doc_sursa_garda_final',
  ndt_citire_martor: 'ok', ndt_citire_final: '42501@fn_ctc_doc_sursa_garda_final', ndt_citire_pre: '42501@fn_ctc_doc_sursa_garda',
  s6_martor: 'ok', s6_final: '42501@fn_ctc_subtraversare_salveaza', s6_facut: 'ok', s6_retry_martor: 'ok', s6_retry: '42501@fn_ctc_subtraversare_salveaza',
  anul_martor: 'ok', anul_final: '42501@fn_ctc_subtraversare_anuleaza', anul_facut: 'ok', anul_retry_martor: 'ok', anul_retry: '42501@fn_ctc_subtraversare_anuleaza',
  s4a_martor: 'ok', s4a_final: '42501@fn_ctc_pccvi_coloane_salveaza', s4a_veche_aceeasi: 'ok', s4a_veche_depasita: '40001', s4a_noua_prima: 'ok',
}
let CALIBRARE = null
{
  const { R, N, aplicare } = await injectie(MIG)
  ok(!aplicare, 'baza injecției: migrarea aplicată' + (aplicare ? ': ' + aplicare : ''))
  CALIBRARE = N
  ok(N && Object.values(N).every(n => Number.isInteger(n) && n >= 1), 'calibrarea: apelurile funcției de acces pe fiecare scenariu ' + JSON.stringify(N))
  for (const [k, v] of Object.entries(ASTEPTAT)) ok(R && R[k] === v, `${k}: ${R && R[k]} (așteptat ${v})`)
}
// mutanții: fiecare bloc scos (fără postcondiții) → cel puțin un scenariu se schimbă (aceleași limite ca originalul)
const scoateBloc = (fn, inceput) => {
  const b = bloc(MIG, fn), L = b.split('\n'), i = L.findIndex(l => new RegExp(`^ *-- >>> 20270201a: ${inceput}`).test(l))
  if (i < 0) throw new Error(`${fn}: blocul „${inceput}” lipsește`)
  const ind = L[i].match(/^ */)[0], j = L.findIndex((l, n) => n > i && l === ind + '-- <<< 20270201a')
  const repus = L.slice(i, j + 1).filter(l => /^\s*-- 20270131a: /.test(l)).map(l => l.replace(/-- 20270131a: /, ''))
  return [[b, L.slice(0, i).concat(repus, L.slice(j + 1)).join('\n')]]
}
const ACC = x => `coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = ${x}), false), false)`
const FINAL_FARA_ACCES = [[`FROM noi n WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi') AND (auth.uid() IS NULL OR NOT coalesce(public.fn_ctc_carte_drept(n.carte_id, true), false) OR NOT ${ACC('n.carte_id')})) THEN`,
  `FROM noi n WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi') AND (auth.uid() IS NULL OR NOT coalesce(public.fn_ctc_carte_drept(n.carte_id, true), false))) THEN`]]
for (const [eticheta, inl, cheie] of [
  ['garda fără PRE (accesul se verifică doar la sfârșitul instrucțiunii)', () => scoateBloc('fn_ctc_doc_sursa_garda', 'accesul la proiectul'), 'garda_pre'],
  ['garda de la sfârșitul instrucțiunii fără acces (inserare)', () => FINAL_FARA_ACCES, 'garda_final'],
  ['garda de la sfârșitul instrucțiunii lipsă la inserare', () => [['CREATE TRIGGER trg_ctc_doc_sursa_garda_final_ins AFTER INSERT ON public.ctc_documente_carte\n  REFERENCING NEW TABLE AS noi FOR EACH STATEMENT EXECUTE FUNCTION public.fn_ctc_doc_sursa_garda_final();', '']], 'garda_final'],
  ['garda de la sfârșitul instrucțiunii fără verificarea buletinului NDT (inserare)', () => [["FROM noi n WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi') AND n.sursa = 'buletin_ndt'",
    "FROM noi n WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi') AND n.sursa = 'buletin_ndt' AND false"]], 'ndt_final'],
  ['garda de la sfârșitul instrucțiunii fără fn_sud_drept_buletine (rămâne doar citirea fișierului, inserare)', () => [["AND coalesce(public.fn_sud_drept_buletine(b.proiect_id), false) AND coalesce(public.fn_sud_drept(b.proiect_id, 'citire'), false))) THEN\n      RAISE EXCEPTION 'ctc: buletinul NDT nu există, nu e al proiectului cărții sau nu ai dreptul pe el' USING ERRCODE = '42501';\n    END IF;\n    IF EXISTS (SELECT 1 FROM noi n WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi') AND n.sursa = 'probe'",
    "AND coalesce(public.fn_sud_drept(b.proiect_id, 'citire'), false))) THEN\n      RAISE EXCEPTION 'ctc: buletinul NDT nu există, nu e al proiectului cărții sau nu ai dreptul pe el' USING ERRCODE = '42501';\n    END IF;\n    IF EXISTS (SELECT 1 FROM noi n WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi') AND n.sursa = 'probe'"]], 'ndt_final'],
  ['garda de la sfârșitul instrucțiunii fără citirea fișierului NDT (fn_sud_drept citire, inserare)', () => [["AND coalesce(public.fn_sud_drept_buletine(b.proiect_id), false) AND coalesce(public.fn_sud_drept(b.proiect_id, 'citire'), false))) THEN\n      RAISE EXCEPTION 'ctc: buletinul NDT nu există, nu e al proiectului cărții sau nu ai dreptul pe el' USING ERRCODE = '42501';\n    END IF;\n    IF EXISTS (SELECT 1 FROM noi n WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi') AND n.sursa = 'probe'",
    "AND coalesce(public.fn_sud_drept_buletine(b.proiect_id), false))) THEN\n      RAISE EXCEPTION 'ctc: buletinul NDT nu există, nu e al proiectului cărții sau nu ai dreptul pe el' USING ERRCODE = '42501';\n    END IF;\n    IF EXISTS (SELECT 1 FROM noi n WHERE n.sursa NOT IN ('upload', 'arhiva_comenzi') AND n.sursa = 'probe'"]], 'ndt_citire_final'],
  ['garda BEFORE fără citirea fișierului NDT', () => [["OR NOT public.fn_sud_drept_buletine(v_b.proiect_id)\n       OR NOT public.fn_sud_drept(v_b.proiect_id, 'citire') THEN", 'OR NOT public.fn_sud_drept_buletine(v_b.proiect_id) THEN']], 'ndt_citire_pre'],
  ['S6 salvarea fără FINAL', () => scoateBloc('fn_ctc_subtraversare_salveaza', 'înaintea rezultatului'), 's6_final'],
  ['S6 salvarea fără RETRY', () => scoateBloc('fn_ctc_subtraversare_salveaza', 'reîncercare \\('), 's6_retry'],
  ['S6 anularea fără FINAL', () => scoateBloc('fn_ctc_subtraversare_anuleaza', 'înaintea rezultatului'), 'anul_final'],
  ['S6 anularea fără RETRY', () => scoateBloc('fn_ctc_subtraversare_anuleaza', 'reîncercare \\('), 'anul_retry'],
  ['S4a coloanele fără FINAL', () => scoateBloc('fn_ctc_pccvi_coloane_salveaza', 'înaintea rezultatului'), 's4a_final'],
  ['S4a fără rezultatul primei salvări', () => scoateBloc('fn_ctc_pccvi_coloane_salveaza', 'reîncercarea întoarce'), 's4a_veche_depasita'],
  ['S4a jurnalul fără rândul scris', () => scoateBloc('fn_ctc_pccvi_coloane_salveaza', 'înlocuiește'), 's4a_noua_prima'],
]) {
  let text
  try { text = FARA_POST(aplica(MIG, inl())) } catch (e) { ok(false, `mutant ${eticheta}: nu se construiește (${e.message.slice(0, 100)})`); continue }
  const { R, aplicare } = await injectie(text, CALIBRARE)
  ok(!aplicare && R && R[cheie] !== ASTEPTAT[cheie], `mutant ${eticheta}: prins (${aplicare ? 'aplicare: ' + aplicare.slice(0, 80) : `${cheie} = ${R[cheie]}`})`)
}
// ÎNCADRAREA scoasă (ambele blocuri: începutul + handlerul) pe fiecare din cele 3 funcții → dry-run-ul (secțiunea încadrării: martor + injecție) o prinde
const faraIncadrare = fn => {
  const b = bloc(MIG, fn), L = b.split('\n'), out = []
  let sari = false, n = 0
  for (const l of L) {
    if (/^ *-- >>> 20270201a: ÎNCADRARE/.test(l)) { sari = true; n++; continue }
    if (sari) { if (/^ *-- <<< 20270201a$/.test(l)) sari = false; continue }
    out.push(l)
  }
  if (n !== 2) throw new Error(`${fn}: ÎNCADRAREA are ${n} blocuri (cerut 2)`)
  return [[b, out.join('\n')]]
}
for (const fn of ['fn_ctc_subtraversare_salveaza', 'fn_ctc_subtraversare_anuleaza', 'fn_ctc_pccvi_coloane_salveaza']) {
  let ab
  try {
    const db = await bazaNoua()
    try {
      const a = await livreaza(db, FARA_POST(aplica(MIG, faraIncadrare(fn))))
      if (!a.ok) ab = 'aplicare: ' + a.eroare.slice(0, 120)
      else { const d = await dry(db); ab = d.ok ? '' : 'dry: ' + (d.eroare || 'lipsă ' + d.lipsa.join(',')).slice(0, 160) }
    } finally { await db.close() }
  } catch (e) { ab = 'harness: ' + e.message.slice(0, 120) }
  ok(ab && ab.startsWith('dry: ') && /incadrare/.test(ab), `mutant ${fn} fără ÎNCADRARE: prins de dry-run (${ab || 'NU a picat'})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [eticheta, inl, re] of [
  ['S1 o politică cu altă expresie', [['ALTER POLICY ctc_carte_unitati_select ON public.ctc_carte_unitati USING (public.fn_ctc_carte_citire(carte_id));', 'ALTER POLICY ctc_carte_unitati_select ON public.ctc_carte_unitati USING (public.fn_ctc_carte_drept(carte_id, false));']], /postconditie: politicile de citire/],
  ['S2 fn_ctc_carte_citire SECURITY INVOKER', [['CREATE FUNCTION public.fn_ctc_carte_citire(p_carte bigint) RETURNS boolean\nLANGUAGE sql STABLE SECURITY DEFINER', 'CREATE FUNCTION public.fn_ctc_carte_citire(p_carte bigint) RETURNS boolean\nLANGUAGE sql STABLE SECURITY INVOKER']], /postconditie: functia fn_ctc_carte_citire \(definer/],
  ['S3 EXECUTE pentru anon pe fn_ctc_carte_citire', [['GRANT EXECUTE ON FUNCTION public.fn_ctc_carte_citire(bigint) TO authenticated;', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_carte_citire(bigint) TO authenticated, anon;']], /postconditie: functia fn_ctc_carte_citire \(acl/],
  ['S4 garda de la sfârșitul instrucțiunii pe rând, nu pe instrucțiune', [['CREATE TRIGGER trg_ctc_doc_sursa_garda_final_del AFTER DELETE ON public.ctc_documente_carte\n  REFERENCING OLD TABLE AS vechi FOR EACH STATEMENT', 'CREATE TRIGGER trg_ctc_doc_sursa_garda_final_del AFTER DELETE ON public.ctc_documente_carte\n  REFERENCING OLD TABLE AS vechi FOR EACH ROW']], /postconditie: trigger-ele ctc_documente_carte/],
  ['S5 vederea fără filtrul nou', [[' WHERE public.fn_ctc_carte_citire(c.id);', ' WHERE public.fn_ctc_drept(false);']], /postconditie: vederea v_ctc_carte_schelet/],
  ['S6 o funcție fn_ctc_ nouă în plus', [['-- ─── 6. Postcondiții', 'CREATE FUNCTION public.fn_ctc_zz() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;\n-- ─── 6. Postcondiții']], /postconditie: \d+ functii fn_ctc_/],
  ['S7 garda BEFORE cu altă cale', [["CREATE OR REPLACE FUNCTION public.fn_ctc_doc_sursa_garda() RETURNS trigger\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$", "CREATE OR REPLACE FUNCTION public.fn_ctc_doc_sursa_garda() RETURNS trigger\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_temp, public AS $f$"]], /postconditie: functia fn_ctc_doc_sursa_garda \(config/],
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
  coloaneSchimbat: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_pccvi_coloane_salveaza(p_cheie uuid, p_rand bigint, p_versiune_citita integer, p_coloane jsonb) RETURNS public.ctc_pccvi_coloane LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`); return livreaza(db, t) },
  strain: async (db, t) => { await db.exec(`CREATE FUNCTION public.fn_ctc_zz_alta() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;`); return livreaza(db, t) },
  politica: async (db, t) => { await db.exec(`ALTER POLICY ctc_registru_serii_select ON public.ctc_registru_serii USING (true);`); return livreaza(db, t) },
  trigger: async (db, t) => { await db.exec(`CREATE TRIGGER zz_alt AFTER INSERT ON public.ctc_documente_carte FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();`); return livreaza(db, t) },
  revCorp: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversare_anuleaza(p_cheie uuid, p_subtraversare bigint, p_versiune integer, p_motiv text) RETURNS public.ctc_subtraversari LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$;`); return revino(db, t) },
  revPolitica: async (db, t) => { await livreaza(db, MIG); await db.exec(`ALTER POLICY ctc_registru_serii_select ON public.ctc_registru_serii USING (true);`); return revino(db, t) },
  revDepinde: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE FUNCTION public.zz_depinde(bigint) RETURNS boolean LANGUAGE sql AS $f$ SELECT public.fn_ctc_carte_citire($1) $f$;`); return revino(db, t) },
}
for (const [eticheta, fisier, inl, scenariu] of [
  ['P1 migrare: fără garda AMPRENTA_GLOBALA', 'mig', [["    RAISE EXCEPTION '20270201a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';\n", '']], 'faraL15'],
  ['P2 migrare: fără corp_md5 în starea de pornire', 'mig', [["     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270201a: starea nu e cea asteptata (%): %; nimic schimbat', r.nume, v_rau;",
    "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270201a: starea nu e cea asteptata (%): %; nimic schimbat', r.nume, v_rau;"]], 'coloaneSchimbat'],
  ['P3 migrare: fără inventarul celor 114', 'mig', [["    RAISE EXCEPTION '20270201a: functii fn_ctc_ necunoscute (in afara celor 89 de pana la 20270130b si a celor 25 S4a): %; nimic schimbat', v_necunoscute;", '    NULL;']], 'strain'],
  ['P4 migrare: fără verificarea politicilor', 'mig', [["    RAISE EXCEPTION '20270201a: politicile de citire S0a / S0b / ctc_documente_carte nu sunt cele de azi (sau RLS schimbat); nimic schimbat';", '    NULL;']], 'politica'],
  ['P5 migrare: fără verificarea trigger-elor', 'mig', [["    RAISE EXCEPTION '20270201a: trigger-ele ctc_documente_carte nu sunt cele de azi; nimic schimbat';", '    NULL;']], 'trigger'],
  ['R1 revenire: fără corp_md5', 'rev', [["     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270201a revenire: starea nu e cea din 20270201a (%): %; nimic schimbat', r.nume, v_rau;",
    "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270201a revenire: starea nu e cea din 20270201a (%): %; nimic schimbat', r.nume, v_rau;"]], 'revCorp'],
  ['R2 revenire: fără verificarea politicilor / trigger-ului / vederii', 'rev', [["    RAISE EXCEPTION '20270201a revenire: politicile / trigger-ele / vederea nu sunt cele din 20270201a; nimic schimbat';", '    NULL;']], 'revPolitica'],
  ['R3 revenire: fără verificarea dependențelor', 'rev', [["    RAISE EXCEPTION '20270201a revenire: alte obiecte depind de fn_ctc_carte_citire / fn_ctc_doc_sursa_garda_final; nimic schimbat';", '    NULL;']], 'revDepinde'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro), `${eticheta} prins: original «${ro.slice(0, 90)}» ≠ mutant «${rm.slice(0, 90)}»`)
}

console.log('6. poarta E2 REALĂ a Izometriei cu funcțiile de după 20270201a')
{
  const { construiestePortiReale } = await import(pathToFileURL(join(ROOT, 'scripts/pglite/fixturi/porti_reale_e2.mjs')).href)
  const vechi = TINTE.map(([fn, mig]) => bloc(MIGS[mig], fn).replace(/^CREATE FUNCTION /, 'CREATE OR REPLACE FUNCTION ')), noi = [...TINTE.map(([fn]) => bloc(MIG, fn)), ...NOI.map(f => bloc(MIG, f))]
  ok(vechi.every(Boolean) && noi.every(Boolean) && noi.length === 6, 'funcțiile extrase: 4 vechi, 4 schimbate + 2 noi')
  const TIPURI = ['ctc_subtraversari', 'ctc_pccvi_coloane'].map(t => `CREATE TABLE IF NOT EXISTS public.${t} (id bigint);`).join(' ')
  const { db } = await construiestePortiReale(PGlite, ROOT, TIPURI)
  const lipsa = async () => (await db.query('SELECT public.fn_izo_porti_lipsa() AS v')).rows[0].v
  const STAMPEAZA = ['fn_izo_porti_definitii:porti', 'fn_izo_porti_e3_definitii:porti_e3', 'fn_izo_porti_e3b_definitii:porti_e3b', 'fn_izo_porti_e4_definitii:porti_e4',
    'fn_izo_porti_e4b_definitii:porti_e4b'].map(x => x.split(':')).map(([f, p]) => `DO $s$ BEGIN EXECUTE format('COMMENT ON FUNCTION public.${f}() IS %L', '${p}=' || public.${f}()); END $s$;`).join('\n')
  await db.exec('SET check_function_bodies = off')
  for (const f of vechi) await db.exec(f)
  await db.exec(STAMPEAZA)
  ok((await lipsa()).length === 0, 'fixture-ul porților reale cu cele 4 funcții vechi: verde')
  const stInainte = (await db.query(`SELECT string_agg(coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.proname) AS s FROM pg_proc p WHERE p.proname LIKE 'fn\\_izo\\_porti\\_%definitii'`)).rows[0].s
  for (const f of noi) await db.exec(f)
  const dupa = await lipsa()
  ok(dupa.length === 0, 'poarta E2 REALĂ rămâne verde cu funcțiile de după 20270201a FĂRĂ reștampilare: ' + JSON.stringify(dupa).slice(0, 200))
  await db.exec(STAMPEAZA)
  const stDupa = (await db.query(`SELECT string_agg(coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.proname) AS s FROM pg_proc p WHERE p.proname LIKE 'fn\\_izo\\_porti\\_%definitii'`)).rows[0].s
  ok(stDupa === stInainte, 'ștampilele recalculate cu funcțiile noi = cele de dinainte (20270201a nu atinge nimic amprentat)')
  await db.close()
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
