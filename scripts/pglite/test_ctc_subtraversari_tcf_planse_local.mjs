// Proba LOCALĂ a migrării 20270130a (CTC S6+: TCF, lista de planșe, textele categoriilor) pe PGlite — NU atinge nicio bază reală.
// Baza = producția de azi (02.12.2026) pe felia citită: scheletele S0a / S0b / S9a + migrările 20270122a, 20270123a, 20270126a, 20270127a și 20270129a (S6,
//   plafon extins) REALE, livrate prin pașii runnerului (ca scripts/pglite/test_ctc_subtraversari_local.mjs). 20270130a rulează ca runnerul: plafonul EXTINS
//   15000 + marcajele prologului + PAȘII REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin); revenirea cu 2000.
// 0. Validatorul runnerului (15000 + --plafon-extins / 2000), fișierele LF fără BOM, detectorul porților Izometrie (declarația „neatins”).
// 1. Sursele independente: blocurile „STARE 20270129a” (migrare $pre$, revenire $post$) = DETALII din revenirea 20270129a; corpurile repuse de revenire =
//    md5-urile 20270129a; amprentele S0a = textul S0a; lista celor 80 de străine = cea din 20270129a; CHECK-urile (CK_20270129a / CK_20270130a) și detaliul
//    funcțiilor din revenire = calculate pe bază (--scrie-ck / --scrie-detalii le rescriu).
// 2. Datele S6 existente (scrise prin RPC-ul 20270129a: planșă / fără planșă / modificată + anulată) trec în listă FĂRĂ PIERDERE; dry-run-ul de pe clonă
//    (blocurile + TOTUL OK, ROLLBACK, nimic rămas) + verificări proprii (listele = contractul, forma codului și a listei pe cazuri, contul restrâns, anon).
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită supabase/tests/<NUME>.l15.obiecte.tsv (--scrie-obiecte); GLOBAL greșit / manifest
//    incomplet = refuzul RUNNERULUI; livrarea aprobată + garda finală.
// 4. Refuzurile migrării (nimic schimbat: CF activ / anulat, 20270129a lipsă / schimbată, …) și ale revenirii (TCF, listă care nu încape, derivă);
//    aplicare → revenire (= starea 20270129a EXACT, cu datele) → reaplicare; lanțul S6+ → S6 → S9a+ → S9a desfăcut în ordine.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: dry-run-ul îi prinde), structurali (postcondițiile îi prind), pe gărzile de stare / revenire.
// 6. Poarta E2 REALĂ a Izometriei rămâne verde cu funcțiile S6 de după 20270130a.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_ctc_subtraversari_tcf_planse_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>, implicit .tmp/pglite; --scrie-obiecte / --scrie-detalii / --scrie-ck rescriu fișierele)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 's6c_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270130a_ctc_subtraversari_tcf_planse', NUME_REV = NUME + '_ROLLBACK'
const NUME_S6 = '20270129a_ctc_subtraversari'
const NUME_S0A = '20270122a_ctc_carte_schelet', NUME_S0B = '20270123a_ctc_registru_documente', NUME_S9A = '20270126a_ctc_wps_sudori', NUME_S9AP = '20270127a_ctc_poanson_separator'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_PREVIEW = `supabase/tests/${NUME}_preview.sql`
const F_CONC = `supabase/tests/${NUME}_concurenta.sh`
const SCHELET_S0A = citeste('supabase/tests/20270122a_ctc_carte_schelet_schelet.sql'), SCHELET_S0B = citeste(`supabase/tests/${NUME_S0B}_schelet.sql`)
const SCHELET_S9A = citeste(`supabase/tests/${NUME_S9A}_schelet.sql`)
const MIG_S0A = citeste(`supabase/migrations/${NUME_S0A}.sql`), MIG_S0B = citeste(`supabase/migrations/${NUME_S0B}.sql`), MIG_S9A = citeste(`supabase/migrations/${NUME_S9A}.sql`)
const MIG_S9AP = citeste(`supabase/migrations/${NUME_S9AP}.sql`), MIG_S6 = citeste(`supabase/migrations/${NUME_S6}.sql`)
const REV_S9A = citeste(`supabase/revenire/${NUME_S9A}_ROLLBACK.sql`), REV_S9AP = citeste(`supabase/revenire/${NUME_S9AP}_ROLLBACK.sql`), REV_S6 = citeste(`supabase/revenire/${NUME_S6}_ROLLBACK.sql`)
const DRY = citeste(F_DRY)
let MIG = citeste(F_MIG), REV = citeste(F_REV)
// cele 80 de străine = lista v_straine din 20270129a (sursă independentă de 20270130a; proba 20270129a o leagă de revenirile S0b / S9a)
const listaIn = (t, nume) => [...t.matchAll(new RegExp(`${nume} constant text\\[\\] := ARRAY\\[([^\\]]*)\\]`, 'g'))].map(m => m[1].replace(/\s+/g, ' ').trim())
const STRAINE = listaIn(MIG_S6, 'v_straine')[0].split(',').map(x => x.trim().replace(/'/g, ''))
const STRAINE_SQL = `ARRAY[${STRAINE.map(n => `'${n}'`).join(', ')}]`
// detaliul celor 8 funcții 20270129a = blocul DETALII din revenirea ei (sursa independentă a „stării de pornire”)
const intre = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i + a.length); return i < 0 || j < 0 ? null : t.slice(i + a.length, j) }
const DET_S6 = intre(REV_S6, '-- >>> DETALII 20270129a (generate de scripts/pglite/test_ctc_subtraversari_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', '\n      -- <<< DETALII 20270129a')
const MD5_S6 = Object.fromEntries([...DET_S6.matchAll(/\('(fn_\w+)\([^']*\)', '\w+', jsonb_build_object\([^\n]*'corp_md5', '([0-9a-f]{32})'\)\)/g)].map(m => [m[1], m[2]]))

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
const garda = (nume, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), nume, String(plafon), final], { encoding: 'utf8' })

const U = {
  OWNER: '00000000-0000-4000-8000-0000000009b1', VIEWER: '00000000-0000-4000-8000-0000000009b2', EDITOR: '00000000-0000-4000-8000-0000000009b3',
  RESTRANS: '00000000-0000-4000-8000-0000000009b4', NIMIC: '00000000-0000-4000-8000-0000000009b5',
}
// aceleași date ca proba 20270129a (baza comună a lanțului); RESTRANS = editor CTC restrâns în Execuție la proiectul B
const DATE = `
INSERT INTO auth.users (id) VALUES ('${U.OWNER}'), ('${U.VIEWER}'), ('${U.EDITOR}'), ('${U.RESTRANS}'), ('${U.NIMIC}');
INSERT INTO public.employees (name) VALUES ('MP UNU'), ('MP DOI'), ('SUDOR UNU'), ('SUDOR DOI'), ('SUDOR TREI'), ('RTE UNU');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_ctc, employee_id) VALUES ('${U.OWNER}', 'OWNER', 'teren', true, false, NULL),
  ('${U.VIEWER}', 'VIEWER', 'teren', false, true, NULL), ('${U.EDITOR}', 'EDITOR', 'teren', false, true, 1), ('${U.RESTRANS}', 'RESTRANS', 'teren', false, true, 2),
  ('${U.NIMIC}', 'NIMIC', 'teren', false, false, NULL);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.VIEWER}', 'ctc', 'viewer'), ('${U.EDITOR}', 'ctc', 'editor'),
  ('${U.RESTRANS}', 'ctc', 'editor'), ('${U.NIMIC}', 'executie', 'admin');
INSERT INTO public.executie_proiecte (cod_intern, nume, beneficiar, mp_employee_id) VALUES ('PA', 'Proiect A', 'Transgaz', 1), ('PB', 'Proiect B', 'Transgaz', 2);
INSERT INTO public.executie_tronsoane (proiect_id, cod, km_start_m, km_end_m) VALUES (1, 'T1', 0, 12500), (2, 'T9', 0, 1000);
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('${U.RESTRANS}', 2, 'editor');
INSERT INTO public.ctc_carti (proiect_id, denumire_obiectiv) VALUES (1, 'Cartea A'), (2, 'Cartea B');
INSERT INTO public.hr_autorizatii_tipuri (cod, denumire, categorie) VALUES ('SUDOR', 'Sudor', 'sudura'), ('RTE', 'RTE', 'profesional');
INSERT INTO public.hr_personal_extern (nume, firma) VALUES ('EXTERN UNU', 'FIRMA X');
INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, tip_sudura, stare, poanson, sursa) VALUES (1, 1, 1, 'linie', 'aprobata', 'AB1/CD2', 'dosar'),
  (2, 2, 1, 'linie', 'aprobata', 'AB1', 'dosar');
INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES (2, DATE '2025-01-01', 'proba', '${U.OWNER}');`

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
const cuJwt = (cont, sql) => `SELECT set_config('request.jwt.claim.sub', '${U[cont]}', false); ${sql}; SELECT set_config('request.jwt.claim.sub', '', false);`
const SETARI = `'{"plansa_pvla": "plansa_unitatii", "forma_tabel_sudura": "grupat_pe_echipe", "locul_probelor": "intercalate", "cuplari_dupa_proba_finala": "da", "inchidere_dupa_proba_finala": "da",
  "locul_etalonarilor": "langa_proba", "isc_pe_fd": "dupa_program_avizat", "informare_autoritati": "ceruta", "pachet_proba": "cerut", "pachet_lansare": "cerut",
  "numerotare": {"pvrc": "serie_comuna_proiect_volum", "pvla": "serie_comuna_proiect_volum", "pv_proba": "serie_comuna_proiect_volum", "fd_proba": "registrul_constructorului",
                 "pvv": "fara_numar", "tabel_sudura": "numerotare_proprie", "buletin_vt": "numerotare_proprie", "decizie": "dezactivat"}, "volume": ["conducta"]}'::jsonb`
const CONFIG = carte => cuJwt('EDITOR', `SELECT public.fn_ctc_config_noua(${carte}, (SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1), ${SETARI}, 'x')`)
// salvarea pe semnătura 20270129a (planșa text) și pe cea nouă (lista jsonb)
const K_SQL = cheie => (cheie ? `'${cheie}'::uuid` : 'gen_random_uuid()')
const SALV29 = (cod, plansa, { id = 'NULL', vers = 'NULL', motiv = 'NULL', cheie = null } = {}) => `SELECT public.fn_ctc_subtraversare_salveaza(${K_SQL(cheie)}, 1, ${id}, ${vers}, '${cod}', 'Sintetic ${cod}', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL,
  'necunoscut', ${plansa === null ? 'NULL::text' : `'${plansa}'::text`}, 'planificat', NULL, NULL, ${motiv})`
const SALV30 = (cod, planse, { carte = 1, id = 'NULL', vers = 'NULL', motiv = 'NULL', cheie = null } = {}) => `SELECT public.fn_ctc_subtraversare_salveaza(${K_SQL(cheie)}, ${carte}, ${id}, ${vers}, '${cod}', 'Sintetic ${cod}', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL,
  'necunoscut', ${planse === null ? 'NULL' : `'${planse}'::jsonb`}, 'planificat', NULL, NULL, ${motiv})`
// datele S6 de dinainte (scrise prin RPC-ul 20270129a): TA4 cu planșă, TD14 fără, TD15 cu planșă modificată (v2) apoi anulată → 3 rânduri, 2 de istoric
const DATE_S6 = CONFIG(1) + cuJwt('EDITOR', SALV29('TA4', 'PL-SINT-1')) + cuJwt('EDITOR', SALV29('TD14', null)) + cuJwt('EDITOR', SALV29('TD15', 'PL-SINT-15'))
  + cuJwt('EDITOR', SALV29('TD15', 'PL-SINT-15B', { id: '(SELECT id FROM public.ctc_subtraversari WHERE cod = \'TD15\')', vers: 1, motiv: "'planșa corectată'" }))
  + cuJwt('EDITOR', `SELECT public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), (SELECT id FROM public.ctc_subtraversari WHERE cod = 'TD15'), 2, 'proba')`)
// baza = producția de azi: S0a + S0b (5000) + S9a (15000) + S9a+ (5000) + S6 (15000) aplicate prin runner; opțional datele S6 de dinainte
async function bazaNoua({ s6 = true, date = false } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET_S0A); await db.exec(SCHELET_S0B); await db.exec(SCHELET_S9A); await db.exec(DATE)
  const lant = [[NUME_S0A, MIG_S0A, PLAFON_STANDARD], [NUME_S0B, MIG_S0B, PLAFON_STANDARD], [NUME_S9A, MIG_S9A, PLAFON_LIVRARE], [NUME_S9AP, MIG_S9AP, PLAFON_STANDARD],
    ...(s6 ? [[NUME_S6, MIG_S6, PLAFON_LIVRARE]] : [])]
  for (const [n, t, p] of lant) {
    const a = await livreaza(db, t, { nume: n, plafon: p })
    if (!a.ok) throw new Error(`${n} nu se aplică pe schelet: ` + a.eroare)
  }
  if (date) await db.exec(DATE_S6)
  return db
}

const TABELE = ['ctc_subtraversari', 'ctc_subtraversari_intentii', 'ctc_subtraversari_istoric']
const CK_SQL = `SELECT string_agg(k.conname || ': ' || pg_get_constraintdef(k.oid), ' | ' ORDER BY k.conname COLLATE "C") AS s FROM pg_constraint k
  WHERE k.conrelid = 'public.ctc_subtraversari'::regclass AND k.contype = 'c'`
const stare = async db => (await db.query(`SELECT
    (SELECT string_agg(relname::text, ',' ORDER BY relname::text) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname LIKE 'ctc\\_subtravers%') AS relatii,
    (SELECT string_agg(p.oid::regprocedure::text || '=' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-'), ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_ctc\\_%' AND p.proname <> ALL (${STRAINE_SQL})) AS functii,
    (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = ANY (${STRAINE_SQL})) AS straine,
    (SELECT string_agg(tgname::text || ':' || tgenabled::text, ',' ORDER BY tgname::text) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg\\_ctc\\_subtravers%') AS triggere,
    (SELECT string_agg(polname::text || ':' || pg_get_expr(polqual, polrelid), ',' ORDER BY polname::text) FROM pg_policy WHERE polrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'ctc\\_subtravers%')) AS politici,
    (SELECT string_agg(attname::text || ':' || format_type(atttypid, atttypmod) || ':' || attnotnull::text || ':' || attnum, ',' ORDER BY attnum) FROM pg_attribute
       WHERE attrelid = to_regclass('public.ctc_subtraversari') AND attnum > 0 AND NOT attisdropped) AS coloane,
    (SELECT string_agg(k.conname || ': ' || pg_get_constraintdef(k.oid), ' | ' ORDER BY k.conname COLLATE "C") FROM pg_constraint k WHERE k.conrelid = to_regclass('public.ctc_subtraversari')) AS constrangeri,
    (SELECT obj_description(to_regclass('public.ctc_subtraversari'), 'pg_class')) AS comentariu,
    (SELECT string_agg(tgname::text || ':' || tgisinternal::text, ',' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_carti'::regclass AND NOT tgisinternal) AS tg_carti,
    (SELECT string_agg(p.oid::regprocedure::text || '=' || md5(p.prosrc), ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
       AND p.proname = ANY (${STRAINE_SQL})) AS corpuri_straine,
    (SELECT CASE WHEN to_regclass('public.ctc_subtraversari') IS NULL THEN '-' ELSE (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.ctc_subtraversari x) END) AS date_s6,
    (SELECT CASE WHEN to_regclass('public.ctc_subtraversari_istoric') IS NULL THEN '-' ELSE (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(h)::text, '|' ORDER BY h.id), '')) FROM public.ctc_subtraversari_istoric h) END) AS istoric_s6,
    (SELECT CASE WHEN to_regclass('public.ctc_subtraversari_intentii') IS NULL THEN '-' ELSE (SELECT count(*)::text FROM public.ctc_subtraversari_intentii) END) AS chei_s6,
    (SELECT count(*)::int FROM public.ctc_carte_unitati) AS unitati`)).rows[0]
// funcțiile numărate după amprenta corpului (semnăturile și ACL-urile conțin virgule)
const nFn = s => ((s.functii || '').match(/=[0-9a-f]{32}:/g) || []).length
const eNoua = s => /planse_valide\(jsonb\)/.test(s.functii || '') && nFn(s) === 9 && /,planse:jsonb:true:/.test(s.coloane) && !/plansa:/.test(s.coloane)
const eS6 = s => !/planse_valide/.test(s.functii || '') && nFn(s) === 8 && /,plansa:text:false:/.test(s.coloane)

async function ca(db, cont, sql, params = [], { rol = 'authenticated' } = {}) {
  const uid = cont ? U[cont] : null
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; ${uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true);` : ''}`)
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { code: e.code, message: e.message } }
}
const BLOCURI_DRY = ['t_drept OK', 't_creare OK', 't_planse OK', 't_legaturi OK', 't_modificare OK', 't_anulare OK', 't_citire OK', 'TOTUL OK']
const NUMARA = `SELECT (SELECT count(*) FROM public.profiles)::int AS p, (SELECT count(*) FROM public.ctc_carti)::int AS c, (SELECT count(*) FROM public.executie_proiecte)::int AS ep,
  (SELECT count(*) FROM public.executie_tronsoane)::int AS et, (SELECT count(*) FROM public.ctc_carte_unitati)::int AS u, (SELECT count(*) FROM public.ctc_carte_configuratii)::int AS k,
  (SELECT coalesce(sum(n), 0)::int FROM (${TABELE.map(t => `SELECT count(*) AS n FROM public.${t}`).join(' UNION ALL ')}) x) AS s6`
async function dry(db, text = DRY) {
  const note = []
  const inainte = await db.query(NUMARA)
  let eroare = null
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const dupa = await db.query(NUMARA)
  const lipsa = BLOCURI_DRY.filter(t => !note.some(n => n.startsWith('DRY 20270130a ' + t)))
  return { ok: !eroare && lipsa.length === 0 && JSON.stringify(inainte.rows[0]) === JSON.stringify(dupa.rows[0]), eroare, lipsa, note }
}
const RE_CK29 = /IS DISTINCT FROM '((?:[^'\n]|'')*)' THEN {2}-- CK_20270129a/g, RE_CK30 = /IS DISTINCT FROM '((?:[^'\n]|'')*)' THEN {2}-- CK_20270130a/g
const pune = (t, re, val, eticheta) => t.replace(re, () => `IS DISTINCT FROM '${val.replace(/'/g, "''")}' THEN  -- ${eticheta}`)
const scoate = (t, re) => [...t.matchAll(re)].map(m => m[1].replace(/''/g, "'"))

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. validatorul runnerului, fișierele, detectorul porților')
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(PLAFON_LIVRARE === 15000 && PLAFON_STANDARD === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE} + --plafon-extins: ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vx.ok && /PLAFON_EXTINS_DIFERIT/.test(vx.out), 'migrarea fără --plafon-extins = refuz PLAFON_EXTINS_DIFERIT: ' + vx.out.split('\n')[0].slice(0, 120))
  const vs = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_STANDARD), '--plafon-extins')
  ok(!vs.ok && /PLAFON_DIFERIT/.test(vs.out), 'migrarea cu runnerul la 5000 (plafonul standard) = refuz PLAFON_DIFERIT: ' + vs.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr2 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vr2.ok && /PLAFON_DIFERIT/.test(vr2.out), 'revenirea cu runnerul la 15000 = refuz: ' + vr2.out.split('\n')[0].slice(0, 120))
  const vr3 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE), '--plafon-extins')
  ok(!vr3.ok && /PLAFON_EXTINS_DIFERIT/.test(vr3.out), 'revenirea cu --plafon-extins = refuz (nu declară opțiunea): ' + vr3.out.split('\n')[0].slice(0, 120))
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, F_PREVIEW, F_CONC, 'scripts/pglite/test_ctc_subtraversari_tcf_planse_local.mjs'].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control (tab doar în .tsv)`)
  }
  let det
  try { det = { ok: true, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) } }
  ok(det.ok, 'detectorul porților Izometrie (CI izometrie-porti-regula) trece pe tot depozitul: ' + det.out.trim().split('\n').slice(-2).join(' | ').slice(0, 200))
  const faraComentarii = t => t.replace(/^\s*--.*$/gm, '')
  const faraRegexPost = t => t.split("p.prosrc ~* '(fn_)?izo_|sud_'").join('')
  ok(/^-- IZO_PORTI: neatins — .{10,}$/m.test(MIG) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(REV) && MIG.split("p.prosrc ~* '(fn_)?izo_|sud_'").length === 2
    && !/izo_|sud_/i.test(faraRegexPost(faraComentarii(MIG))) && !/izo_|sud_/i.test(faraComentarii(REV)),
    'migrarea și revenirea: declarația „IZO_PORTI: neatins”, fără niciun nume izo_ / sud_ în afara comentariilor (și a regex-ului postcondiției, o dată)')
  ok(!/gen_random_uuid|uuid_generate/i.test(faraComentarii(MIG)), 'migrarea nu generează UUID-uri')
  ok(MIG.split('\nEND $pre$;\n').length === 2 && MIG.split('\n-- ─── 5. Postcondi').length === 2 && (MIG.match(/^\s*LOCK TABLE /gm) || []).length === 1
    && /LOCK TABLE public\.ctc_subtraversari IN ACCESS EXCLUSIVE MODE NOWAIT;/.test(MIG) && MIG.indexOf('LOCK TABLE public.ctc_subtraversari') < MIG.indexOf("x.categorie = 'CF'"),
    'migrarea: un singur LOCK TABLE (ctc_subtraversari, NOWAIT), ÎNAINTEA verificării datelor (CF)')
}

console.log('1. sursele independente: starea 20270129a, corpurile repuse, amprentele; CHECK-urile și detaliile calculate')
{
  const corp = (t, antet) => { const i = t.indexOf(antet); const m = /AS (\$[A-Za-z_]*\$)/.exec(t.slice(i)); const a = i + m.index + m[0].length; return t.slice(a, t.indexOf(m[1], a)) }
  // amprentele S0a din $pre$ = textul migrării S0a / scheletului 20261209a
  const ampPre = Object.fromEntries([...MIG.matchAll(/\('public\.(fn_\w+)\(([^)]*)\)', '([0-9a-f]{32})'/g)].map(m => [m[1], m[3]]))
  const asteptat = { fn_ctc_drept: md5(corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_drept(')), fn_ctc_carte_drept: md5(corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_carte_drept(')),
    fn_executie_proiect_permis: md5(corp(SCHELET_S0B, 'CREATE FUNCTION public.fn_executie_proiect_permis(')) }
  ok(Object.keys(asteptat).length === Object.keys(ampPre).length && Object.entries(asteptat).every(([f, m]) => ampPre[f] === m),
    `$pre$ cere EXACT corpurile din migrarea S0a / scheletul 20261209a (${Object.keys(ampPre).length} amprente)`)
  // „STARE 20270129a” (migrare $pre$ + revenire $post$) = DETALII din revenirea 20270129a, octet cu octet
  const SA = '-- >>> STARE 20270129a (= DETALII din supabase/revenire/20270129a_ctc_subtraversari_ROLLBACK.sql; verificat de proba PGlite)\n', SB = '\n      -- <<< STARE 20270129a'
  ok(DET_S6 && Object.keys(MD5_S6).length === 8 && intre(MIG, SA, SB) === DET_S6 && intre(REV, SA, SB) === DET_S6 && MIG.split(SA).length === 2 && REV.split(SA).length === 2,
    'blocurile „STARE 20270129a” din migrare ($pre$) și din revenire ($post$) = DETALII din revenirea 20270129a (8 funcții)')
  // corpurile repuse de revenire = 20270129a (md5 pe textul dintre $f$): optiuni și salveaza (semnătura veche)
  const corpRev = antet => md5(corp(REV, antet))
  ok(corpRev('CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversari_optiuni()') === MD5_S6.fn_ctc_subtraversari_optiuni
    && corpRev('CREATE FUNCTION public.fn_ctc_subtraversare_salveaza(') === MD5_S6.fn_ctc_subtraversare_salveaza
    && corp(REV, 'CREATE FUNCTION public.fn_ctc_subtraversare_salveaza(') === corp(MIG_S6, 'CREATE FUNCTION public.fn_ctc_subtraversare_salveaza('),
    'revenirea repune corpurile 20270129a VERBATIM (optiuni, salvarea cu p_plansa) = md5-urile din DETALII 20270129a')
  // corpurile neatinse de 20270130a (postcondiția le cere cu md5-ul 20270129a)
  const corpPost = Object.fromEntries([...MIG.matchAll(/\('public\.(fn_ctc_subtravers\w+)\([^']*\)', '\w+', (?:true|false), '\w', '[^']*', '([0-9a-f]{32})'\)/g)].map(m => [m[1], m[2]]))
  ok(Object.keys(corpPost).length === 6 && Object.entries(corpPost).every(([f, m]) => MD5_S6[f] === m), `$post$: cele 6 funcții neatinse cer corpul 20270129a (${Object.keys(corpPost).join(', ')})`)
  ok(listaIn(MIG, 'v_straine').length === 2 && listaIn(MIG, 'v_straine').every(x => x === listaIn(MIG_S6, 'v_straine')[0]) && STRAINE.length === 80,
    'lista v_straine (80) din $pre$ / $post$ = cea din 20270129a')
  // CHECK-urile: CK_20270129a (migrare $pre$, revenire $post$) = baza cu 20270129a; CK_20270130a (migrare $post$, revenire $stare$) = după aplicare
  const db = await bazaNoua()
  const ck29 = (await db.query(CK_SQL)).rows[0].s
  let PREV = citeste(F_PREVIEW)
  if (process.argv.includes('--scrie-ck')) {
    MIG = pune(MIG, RE_CK29, ck29, 'CK_20270129a'); REV = pune(REV, RE_CK29, ck29, 'CK_20270129a'); PREV = pune(PREV, RE_CK29, ck29, 'CK_20270129a')
    writeFileSync(join(ROOT, F_MIG), MIG); writeFileSync(join(ROOT, F_REV), REV); writeFileSync(join(ROOT, F_PREVIEW), PREV); console.log('     (CK_20270129a rescris)')
  }
  ok(scoate(MIG, RE_CK29).length === 1 && scoate(REV, RE_CK29).length === 1 && scoate(PREV, RE_CK29).length === 1
    && [...scoate(MIG, RE_CK29), ...scoate(REV, RE_CK29), ...scoate(PREV, RE_CK29)].every(x => x === ck29) && ck29.split(' | ').length === 22,
    `CK_20270129a (migrare $pre$ + revenire $post$ + preview) = CHECK-urile bazei cu 20270129a (${ck29.split(' | ').length})`)
  // preview-ul cere aceleași 11 amprente ca $pre$ (3 S0a + 8 S6, din sursele independente)
  const ampPrev = Object.fromEntries([...PREV.matchAll(/\('public\.(fn_\w+)\([^)]*\)', '([0-9a-f]{32})'\)/g)].map(m => [m[1], m[2]]))
  ok(Object.keys(ampPrev).length === 11 && Object.entries(asteptat).every(([f, m]) => ampPrev[f] === m) && Object.entries(MD5_S6).every(([f, m]) => ampPrev[f] === m),
    `preview-ul cere amprentele S0a (3) + 20270129a (8) din sursele independente (${Object.keys(ampPrev).length})`)
  ok(/ctc_subtraversari_plansa_check: CHECK \(\(\(plansa IS NULL\) OR/.test(ck29) && /ctc_subtraversari_categorie_check: CHECK/.test(ck29), 'CK_20270129a conține planșa unică și lista categoriilor (scris de mână: forma)')
  const strDinBaza = (await db.query(`SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_%' AND proname <> ALL (${STRAINE_SQL})`)).rows[0].n
  ok(strDinBaza === 8 && eS6(await stare(db)), 'în bază (S0a + S0b + S9a + S9a+ + S6): exact cele 8 funcții S6 în afara celor 80 străine; starea 20270129a')
  const ap = await livreaza(db, FARA_POST(MIG))
  ok(ap.ok, 'aplicarea fără postcondiții (pentru detalii / CK_20270130a)' + (ap.ok ? '' : ': ' + ap.eroare))
  const ck30 = (await db.query(CK_SQL)).rows[0].s
  if (process.argv.includes('--scrie-ck')) {
    MIG = pune(MIG, RE_CK30, ck30, 'CK_20270130a'); REV = pune(REV, RE_CK30, ck30, 'CK_20270130a')
    writeFileSync(join(ROOT, F_MIG), MIG); writeFileSync(join(ROOT, F_REV), REV); console.log('     (CK_20270130a rescris)')
  }
  ok(scoate(MIG, RE_CK30).length === 1 && scoate(REV, RE_CK30).length === 1 && [...scoate(MIG, RE_CK30), ...scoate(REV, RE_CK30)].every(x => x === ck30) && ck30.split(' | ').length === 22,
    `CK_20270130a (migrare $post$ + revenire $stare$) = CHECK-urile după aplicare (${ck30.split(' | ').length})`)
  ok(/ctc_subtraversari_planse_check: CHECK \(fn_ctc_subtraversari_planse_valide\(planse\)\)/.test(ck30) && !/plansa/.test(ck30), 'CK_20270130a: lista de planșe, fără planșa unică (scris de mână: forma)')
  const det = (await db.query(`SELECT p.oid::regprocedure::text AS fn, p.proname AS nume, jsonb_build_object(
      'tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text, 'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text,
      'proprietar', pg_get_userbyid(p.proowner)::text, 'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
      'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                 || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
      'corp_md5', md5(replace(p.prosrc, chr(13), ''))) AS d
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_ctc\\_%' AND p.proname <> ALL (${STRAINE_SQL})
    ORDER BY p.proname`)).rows
  ok(det.length === 9, `9 funcții S6 după aplicare (${det.length})`)
  const propriiRev = (listaIn(REV, 'v_proprii')[0] || '').split(',').map(x => x.trim().replace(/'/g, '')).sort()
  ok(listaIn(REV, 'v_proprii').length === 1 && JSON.stringify(propriiRev) === JSON.stringify(det.map(r => r.nume).sort()), `revenirea: v_proprii = EXACT cele 9 funcții S6 (${propriiRev.length})`)
  const linie = r => `      ('${r.fn}', '${r.nume}', jsonb_build_object(${['tip', 'limbaj', 'definer', 'volatil', 'strict', 'leakproof', 'proprietar', 'config', 'intoarce', 'acl', 'corp_md5'].map(k => `'${k}', '${r.d[k].replace(/'/g, "''")}'`).join(', ')}))`
  const A = '-- >>> DETALII 20270130a (generate de scripts/pglite/test_ctc_subtraversari_tcf_planse_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', B = '\n      -- <<< DETALII 20270130a'
  const asteptatDet = det.map(linie).join(',\n')
  if (process.argv.includes('--scrie-detalii')) {
    const ia = REV.indexOf(A) + A.length, ib = REV.indexOf(B)
    REV = REV.slice(0, ia) + asteptatDet + REV.slice(ib)
    writeFileSync(join(ROOT, F_REV), REV); console.log('     (detaliile rescrise în ' + F_REV + ')')
  }
  const blocActual = () => { const a = REV.indexOf(A) + A.length; return REV.slice(a, REV.indexOf(B)) }
  ok(REV.indexOf(A) > 0 && blocActual() === asteptatDet, 'blocul DETALII 20270130a din revenire = detaliul calculat al celor 9 funcții')
  // corpurile neatinse chiar sunt cele 20270129a; cele 3 schimbate au corpul din textul migrării
  const neat = det.filter(r => !['fn_ctc_subtraversari_optiuni', 'fn_ctc_subtraversari_planse_valide', 'fn_ctc_subtraversare_salveaza'].includes(r.nume))
  ok(neat.length === 6 && neat.every(r => r.d.corp_md5 === MD5_S6[r.nume])
    && det.find(r => r.nume === 'fn_ctc_subtraversare_salveaza').d.corp_md5 === md5(corp(MIG, 'CREATE FUNCTION public.fn_ctc_subtraversare_salveaza('))
    && det.find(r => r.nume === 'fn_ctc_subtraversari_optiuni').d.corp_md5 === md5(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversari_optiuni()')),
    'după aplicare: 6 corpuri = 20270129a; salvarea / listele = textul 20270130a')
  await db.close()
}

console.log('2. datele de dinainte → lista, fără pierdere; dry-run-ul de pe clonă + verificări proprii')
{
  const db = await bazaNoua({ date: true })
  const s0 = await stare(db)
  const inainte = (await db.query(`SELECT cod, plansa, versiune, stare, actualizat_la::text AS la FROM public.ctc_subtraversari ORDER BY id`)).rows
  ok(inainte.length === 3 && s0.istoric_s6.startsWith('2:') && inainte.map(r => r.plansa).join(',') === 'PL-SINT-1,,PL-SINT-15B', 'datele 20270129a: TA4 (planșă), TD14 (fără), TD15 v2 anulată; 2 rânduri de istoric')
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^AMPRENTA_GLOBALA_CITITA inainte: [0-9a-f]{32}/.test(n)) && a.note.some(n => /^20270130a: 3 subtraversari \(2 cu plansa\), 2 randuri de istoric; nicio subtraversare CF/.test(n)),
    'migrarea se aplică pe date (pasul „înainte” real; datele numărate sub lock)' + (a.ok ? '' : ': ' + a.eroare))
  const s1 = await stare(db)
  const dupa = (await db.query(`SELECT cod, planse, versiune, stare, actualizat_la::text AS la FROM public.ctc_subtraversari ORDER BY id`)).rows
  // jsonb ordonează cheile (mai scurtă întâi): {fel, numar}
  ok(eNoua(s1) && JSON.stringify(dupa.map(r => r.planse)) === JSON.stringify([[{ fel: 'necunoscut', numar: 'PL-SINT-1' }], [], [{ fel: 'necunoscut', numar: 'PL-SINT-15B' }]])
    && dupa.every((r, i) => r.versiune === inainte[i].versiune && r.stare === inainte[i].stare && r.la === inainte[i].la) && s1.istoric_s6 === s0.istoric_s6 && s1.chei_s6 === s0.chei_s6,
    'planșa unică → [{numar, fel: necunoscut}], NULL → []; versiunile, stările, ora modificării, istoricul și cheile neatinse')
  ok(s1.corpuri_straine === s0.corpuri_straine && s1.tg_carti === s0.tg_carti && s1.triggere === s0.triggere && s1.politici === s0.politici && s1.relatii === s0.relatii,
    'cele 80 de străine, trigger-ele / politicile / tabelele S6 și ctc_carti: neschimbate')
  // anulata rămâne finală după conversie (garda neschimbată)
  const td15 = await ca(db, 'EDITOR', SALV30('TD15', '[]', { id: "(SELECT id FROM public.ctc_subtraversari WHERE cod = 'TD15')", vers: 2, motiv: "'dupa migrare'" }))
  ok(td15.code === '23514', `TD15 anulată (convertită) nu se modifică (${td15.code})`)
  // retry pe o cheie 20270129a cu cererea veche = funcția nu mai există (nimic scris); cheia veche rămâne în jurnal
  const vechi = await ca(db, 'EDITOR', SALV29('TA9', 'PL-X'))
  ok(vechi.code === '42883', `semnătura veche (planșa text) după migrare = 42883, nimic scris (${vechi.code})`)
  const d = await dry(db)
  d.lipsa.forEach(x => console.log('     lipsă: ' + x)); if (d.eroare) console.log('     ' + d.eroare)
  ok(d.ok, `dry-run: ${BLOCURI_DRY.length} blocuri OK, ROLLBACK, nimic rămas (pe o bază cu date S6 convertite)`)
  // anon: fără SELECT / EXECUTE
  const an = await ca(db, null, 'SELECT count(*) FROM public.ctc_subtraversari', [], { rol: 'anon' })
  const an2 = await ca(db, null, `SELECT public.fn_ctc_subtraversari_planse_valide('[]')`, [], { rol: 'anon' })
  ok(an.code === '42501' && an2.code === '42501', `anon: fără SELECT / EXECUTE (${an.code} / ${an2.code})`)
  // listele = contractul scris de mână (docs/ctc/S6_SUBTRAVERSARI.md §8)
  const o = (await db.query('SELECT public.fn_ctc_subtraversari_optiuni() AS o')).rows[0].o
  ok(JSON.stringify(o.categorii) === '["TA","TD","THC","TCF"]' && o.categorii_denumiri.TA === 'Traversare apă' && o.categorii_denumiri.TD === 'Traversare drum'
    && o.categorii_denumiri.THC === 'Traversare canal hidrografic' && o.categorii_denumiri.TCF === 'Traversare cale ferată'
    && JSON.stringify(o.planse_feluri) === '["detaliu_executie","plan_situatie","altul","necunoscut"]' && o.planse_max === 20 && o.plansa_max_caractere === 60
    && JSON.stringify(o.tipuri) === '["lest","tub_protectie","fir_curent","necunoscut"]' && JSON.stringify(o.metode) === '["sapatura_deschisa","foraj_orizontal","necunoscut"]'
    && JSON.stringify(o.executie) === '["planificat","executat"]' && JSON.stringify(o.izometrie_cheie) === '{"TD":"@TD"}', 'listele = contractul scris de mână (TCF, THC = Traversare canal hidrografic, metoda păstrată)')
  const cazuri = [['TA4', true], ['TD14', true], ['THC', true], ['TCF1', true], ['TCF', true], ['TCF999', true], ['CF1', false], ['CF', false], ['TCF0', false], ['TCF01', false],
    ['TD999', true], ['TD1000', false], ['TD014', false], ['TD0', false], ['TX4', false], ['TD14A', false], ['TCF2B', false], ['td14', false], ['TA', true], ['T4', false],
    ['THC2', true], ['TDD4', false], [' TD4', false], ['TC1', false]]
  const ab = []
  for (const [c, ast] of cazuri) { const r = (await db.query(`SELECT $1 ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re') AS v`, [c])).rows[0].v; if (r !== ast) ab.push(`${c} → ${r}`) }
  ok(ab.length === 0, `forma codului pe ${cazuri.length} cazuri scrise de mână ${ab.join(' | ')}`)
  const lc = [['[]', true], ['[{"numar":"A","fel":"altul"}]', true], ['[{"numar":"A","fel":"necunoscut"},{"numar":"B","fel":"plan_situatie"}]', true],
    ['[{"numar":"A","fel":"altul"},{"numar":"a","fel":"altul"}]', false], ['[{"numar":"A","fel":"x"}]', false], ['[{"numar":"A"}]', false], ['[{"fel":"altul"}]', false],
    ['[{"numar":"A","fel":"altul","x":1}]', false], ['[{"numar":" A","fel":"altul"}]', false], ['[{"numar":"A ","fel":"altul"}]', false], ['[{"numar":"","fel":"altul"}]', false],
    ['[{"numar":1,"fel":"altul"}]', false], ['[{"numar":"A","fel":null}]', false], ['["A"]', false], ['[null]', false], ['{"numar":"A","fel":"altul"}', false], ['"A"', false], ['null', false],
    [JSON.stringify(Array.from({ length: 20 }, (_, i) => ({ numar: 'P' + i, fel: 'altul' }))), true], [JSON.stringify(Array.from({ length: 21 }, (_, i) => ({ numar: 'P' + i, fel: 'altul' }))), false],
    [JSON.stringify([{ numar: 'x'.repeat(60), fel: 'altul' }]), true], [JSON.stringify([{ numar: 'x'.repeat(61), fel: 'altul' }]), false], ['[{"numar":"Ă-1","fel":"altul"},{"numar":"ă-1","fel":"altul"}]', false]]
  const ab2 = []
  for (const [j, ast] of lc) { const r = (await db.query(`SELECT public.fn_ctc_subtraversari_planse_valide($1::jsonb) AS v`, [j])).rows[0].v; if (r !== ast) ab2.push(`${j.slice(0, 40)} → ${r}`) }
  const rNull = (await db.query(`SELECT public.fn_ctc_subtraversari_planse_valide(NULL) AS v`)).rows[0].v
  ok(ab2.length === 0 && rNull === false, `forma listei de planșe pe ${lc.length + 1} cazuri scrise de mână ${ab2.join(' | ')}`)
  // contul restrâns: carte A (proiect nepermis) = 42501; carte B = permisă (scrie, citește)
  await db.exec(CONFIG(2))
  const r1 = await ca(db, 'RESTRANS', SALV30('TCF1', '[]', { carte: 1 })), r2 = await ca(db, 'RESTRANS', SALV30('TCF1', '[{"numar":"PS-1","fel":"plan_situatie"}]', { carte: 2 }))
  const l1 = await ca(db, 'RESTRANS', 'SELECT carte_id, cod, planse FROM public.ctc_subtraversari ORDER BY id')
  ok(r1.code === '42501' && r2.rows?.length === 1 && JSON.stringify(l1.rows) === '[{"carte_id":2,"cod":"TCF1","planse":[{"fel":"plan_situatie","numar":"PS-1"}]}]',
    `contul restrâns: A = 42501, B scrie TCF1 cu planșa; citește doar B (${r1.code} / ${JSON.stringify(l1.rows || l1.code).slice(0, 120)})`)
  const re = await livreaza(db, MIG)
  ok(!re.ok && /reaplicare/.test(re.eroare), 'reaplicarea = refuz: ' + (re.eroare || 'APLICAT').slice(0, 100))
  await db.close()
}
{
  // review r1 P2-3: cheia de intenție peste schimbarea de contract. O cerere VECHE comisă (cheia K, planșa NULL) cu răspunsul pierdut; după migrare, cererea
  // „echivalentă” pe semnătura nouă cu ACEEAȘI cheie = CT409 (amprenta e pe forma nouă), nimic scris — iar jurnalul cheilor (citit de ecran) dă rezultatul
  // cererii vechi: reconcilierea se face din jurnal, nu prin retrimitere (docs/ctc/S6_SUBTRAVERSARI.md §8.4).
  const K = 'c0000000-0000-4000-8000-000000000130'
  const db = await bazaNoua()
  await db.exec(CONFIG(1) + cuJwt('EDITOR', SALV29('TA6', null, { cheie: K })))
  const id6 = (await db.query(`SELECT id FROM public.ctc_subtraversari WHERE cod = 'TA6'`)).rows[0].id
  const a = await livreaza(db, MIG)
  const r = await ca(db, 'EDITOR', SALV30('TA6', '[]', { cheie: K }))
  const j = await ca(db, 'EDITOR', `SELECT rezultat_id, operatie FROM public.ctc_subtraversari_intentii WHERE cheie = '${K}'`)
  const n = (await db.query(`SELECT count(*)::int AS n FROM public.ctc_subtraversari WHERE cod = 'TA6'`)).rows[0].n
  ok(a.ok && r.code === 'CT409' && JSON.stringify(j.rows) === JSON.stringify([{ rezultat_id: id6, operatie: 'salveaza' }]) && n === 1,
    `cheia veche peste migrare: retrimiterea pe forma nouă = CT409, nimic scris; jurnalul (vizibil contului) dă rezultatul #${id6} (${r.code} / ${JSON.stringify(j.rows || j.code)})`)
  await db.close()
}

console.log('3. livrarea L15 v2 completă: manifestul (ROLLBACK) = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaNoua({ date: true })
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270130a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier: validatorul creat; salvarea veche ștearsă + cea nouă creată; listele schimbate; doar ctc_subtraversari atins
  const fn = revizuit.filter(x => x.startsWith('functie\t'))
  ok(fn.some(x => /fn_ctc_subtraversari_planse_valide\(jsonb\)\tcreat$/.test(x)) && fn.some(x => /fn_ctc_subtraversare_salveaza\([^)]*\btext, text, date[^)]*\)\tsters$/.test(x) || /salveaza.*\tsters$/.test(x))
    && fn.some(x => /fn_ctc_subtraversare_salveaza\([^)]*jsonb[^)]*\)\tcreat$/.test(x)) && fn.some(x => /fn_ctc_subtraversari_optiuni\(\)\tschimbat$/.test(x)) && fn.length === 4,
    `lista revizuită: validatorul creat, salvarea veche ștearsă / nouă creată, listele schimbate (${fn.length} funcții)`)
  const alteRel = revizuit.filter(x => !x.startsWith('functie\t') && !/ctc_subtraversari\b(?!_)/.test(x))
  ok(alteRel.length === 0, `în afara funcțiilor, doar ctc_subtraversari (coloana, CHECK-urile, comentariul): ${alteRel.slice(0, 4).join(' | ')}`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !/planse_valide/.test(l)).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'manifest fără validatorul planșelor = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_LIVRARE} ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
  `livrarea aprobată: diferența = manifestul; PLAFON_TIMP (${PLAFON_LIVRARE}); LOCK_TINUT declarat` + (j.ok ? '' : ': ' + j.eroare))
  ok(eNoua(await stare(b)), 'după livrarea aprobată: coloana planse, validatorul, salvarea nouă')
  const d = await dry(b)
  ok(d.ok, 'dry-run după livrarea prin runner: OK, nimic rămas' + (d.eroare ? ': ' + d.eroare : ''))
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_drept FAIL/.test(ef || ''), 'dry-run pe baza fără 20270130a = eșec (t_drept): ' + (ef || 'TRECE').slice(0, 90))
  await fara.close(); await b.close()
}

console.log('4. refuzurile migrării (nimic schimbat) și revenirea')
const S0A_DREPT_SCHIMBAT = `CREATE OR REPLACE FUNCTION public.fn_ctc_carte_drept(p_carte bigint, p_scriere boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT public.fn_ctc_drept(p_scriere) $f$`
const ANULEAZA_SCHIMBAT = `CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversare_anuleaza(p_cheie uuid, p_subtraversare bigint, p_versiune integer, p_motiv text) RETURNS public.ctc_subtraversari
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RAISE EXCEPTION 'x'; END $f$`
const CF_ACTIV = CONFIG(1) + cuJwt('EDITOR', SALV29('CF5', null))
const CF_ANULAT = CF_ACTIV + cuJwt('EDITOR', `SELECT public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), (SELECT id FROM public.ctc_subtraversari WHERE cod = 'CF5'), 1, 'proba')`)
for (const [eticheta, opt, motiv, pregatire, s6 = true] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 2000', { plafon: 2000, marcajPlafon: 2000 }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul standard 5000', { plafon: 5000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa: 5000\/session marcaj 5000:\d+ \(cerut 15000\/session/],
  ['plafonul 15000 cu marcajul 5000', { plafon: 15000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa: 15000\/session marcaj 5000:\d+ /],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['20270129a neaplicată', {}, /20270129a \(S6\) nu e aplicata/, null, false],
  ['o subtraversare CF activă', {}, /exista 1 subtraversari cu codul CF<n> \(active sau anulate\)/, CF_ACTIV],
  ['o subtraversare CF anulată', {}, /exista 1 subtraversari cu codul CF<n> \(active sau anulate\)/, CF_ANULAT],
  ['dreptul pe carte S0a schimbat', {}, /\(S0a\) \/ fn_executie_proiect_permis lipsesc sau nu au amprentele livrate/, S0A_DREPT_SCHIMBAT],
  ['anularea 20270129a schimbată', {}, /starea nu e cea din 20270129a \(fn_ctc_subtraversare_anuleaza\): corp_md5: are [0-9a-f]{32}, livrat 583edc45/, ANULEAZA_SCHIMBAT],
  ['salvarea 20270129a cu EXECUTE pentru anon', {}, /\(fn_ctc_subtraversare_salveaza\): acl: are anon:EXECUTE, authenticated:EXECUTE/, 'GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text) TO anon'],
  ['o fn_ctc_ necunoscută', {}, /functii fn_ctc_ necunoscute .*: fn_ctc_zz/, `CREATE FUNCTION public.fn_ctc_zz() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$`],
  ['validatorul există deja (reaplicare)', {}, /obiectele exista deja \(reaplicare\)/, `CREATE FUNCTION public.fn_ctc_subtraversari_planse_valide(p text) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$`],
  ['CHECK-ul planșei schimbat', {}, /nu e in starea 20270129a \(coloana plansa text \/ CHECK-urile exacte\)/, 'ALTER TABLE public.ctc_subtraversari DROP CONSTRAINT ctc_subtraversari_plansa_check'],
  ['garda dezactivată', {}, /trigger-ul ctc_subtraversari\.trg_ctc_subtraversare_garda nu e cel din 20270129a/, 'ALTER TABLE public.ctc_subtraversari DISABLE TRIGGER trg_ctc_subtraversare_garda'],
  ['indexul unic al codului lipsă', {}, /indexurile tabelelor S6 nu sunt cele din 20270129a/, 'DROP INDEX public.ctc_subtraversari_cod_uq'],
  // review r1 P2-1: cititorii tabelului din afara S6 (coloana plansa se schimbă)
  ['o funcție străină citește coloana plansa', {}, /alte obiecte \(vederi \/ functii\) citesc tabelul ctc_subtraversari \(coloana plansa se schimba\)/, `CREATE FUNCTION public.raport_plansa() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT plansa FROM public.ctc_subtraversari LIMIT 1 $f$`],
  ['o funcție străină (altă schemă, majuscule) citește tabelul', {}, /citesc tabelul ctc_subtraversari/, `CREATE SCHEMA zz; CREATE FUNCTION zz.n() RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT count(*) FROM PUBLIC.CTC_SUBTRAVERSARI $f$`],
  ['o vedere peste tabel', {}, /citesc tabelul ctc_subtraversari/, 'CREATE VIEW public.zz_vw AS SELECT id, plansa FROM public.ctc_subtraversari'],
  // review r1 P2-2: securitatea tabelelor S6
  ['RLS dezactivat pe ctc_subtraversari', {}, /tabelul ctc_subtraversari nu e in starea 20270129a \(RLS \/ proprietar \/ drepturi \/ politica\)/, 'ALTER TABLE public.ctc_subtraversari DISABLE ROW LEVEL SECURITY'],
  ['INSERT pentru authenticated pe istoric', {}, /tabelul ctc_subtraversari_istoric nu e in starea 20270129a/, 'GRANT INSERT ON public.ctc_subtraversari_istoric TO authenticated'],
  ['o politică relaxată pe chei', {}, /tabelul ctc_subtraversari_intentii nu e in starea 20270129a/, 'DROP POLICY ctc_subtraversari_intentii_select ON public.ctc_subtraversari_intentii; CREATE POLICY ctc_subtraversari_intentii_select ON public.ctc_subtraversari_intentii FOR SELECT TO authenticated USING (true)'],
  ['o funcție străină cheamă salvarea (semnătura veche)', {}, /alte obiecte depind de fn_ctc_subtraversare_salveaza/, `CREATE FUNCTION public.zz_salv() RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT (PUBLIC.FN_CTC_SUBTRAVERSARE_SALVEAZA(NULL, 1, NULL, NULL, 'TA1', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL::text, 'planificat', NULL, NULL, NULL)).id $f$`],
]) {
  const b = await bazaNoua({ s6 })
  if (pregatire) await b.exec(pregatire)
  const inainte = await stare(b).catch(() => null)
  const r = await livreaza(b, MIG, opt)
  const dupa = await stare(b).catch(() => null)
  ok(!r.ok && motiv.test(r.eroare) && JSON.stringify(inainte) === JSON.stringify(dupa), `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  await b.close()
}
{
  const db = await bazaNoua({ date: true })
  const s0 = await stare(db)
  const a = await livreaza(db, MIG)
  ok(a.ok, 'aplicare pentru revenire (cu datele de dinainte)')
  const s1 = await stare(db)
  ok(!(await revino(db, REV, { plafon: 5000 })).ok && JSON.stringify(await stare(db)) === JSON.stringify(s1), 'revenirea cu plafonul 5000 = refuz (cere 2000)')
  ok(!(await revino(db, REV, { plafon: 15000 })).ok && JSON.stringify(await stare(db)) === JSON.stringify(s1), 'revenirea cu plafonul 15000 = refuz (cere 2000)')
  ok(!(await revino(db, REV, { nume: NUME })).ok, 'revenirea cu marcajul migrării = refuz')
  ok(!(await revino(db, REV, { marcaj: false })).ok, 'revenirea fără marcaj = refuz')
  const v = await revino(db)
  const s2 = await stare(db)
  const dif = Object.keys(s0).filter(k => JSON.stringify(s0[k]) !== JSON.stringify(s2[k]))
  ok(v.ok && eS6(s2) && dif.length === 0, 'revenirea: starea 20270129a EXACT (funcții + drepturi, coloane + poziții, CHECK-uri, comentariu, DATELE rând cu rând, istoric, chei)' + (v.ok ? '' : ': ' + v.eroare) + (dif.length ? ' diferă: ' + dif.join(',') : ''))
  const v2 = await revino(db)
  ok(!v2.ok && /migrarea 20270130a nu e aplicata/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok && eNoua(await stare(db)), 're-aplicarea după revenire' + (a2.ok ? '' : ': ' + a2.eroare))
  const d = await dry(db)
  ok(d.ok, 're-aplicarea după revenire + dry-run' + (d.eroare ? ': ' + d.eroare : ''))
  // o listă reprezentabilă scrisă DUPĂ migrare (o planșă cu fel necunoscut, una goală) se întoarce la planșa unică
  await db.exec(cuJwt('EDITOR', SALV30('TA7', '[{"numar":"PL-7","fel":"necunoscut"}]')))
  const v4 = await revino(db)
  const ta7 = v4.ok ? (await db.query(`SELECT plansa FROM public.ctc_subtraversari WHERE cod = 'TA7'`)).rows[0]?.plansa : null
  ok(v4.ok && ta7 === 'PL-7', 'revenirea cu o listă reprezentabilă scrisă după migrare: TA7 → plansa „PL-7”' + (v4.ok ? '' : ': ' + v4.eroare))
  await db.close()
}
{
  // lanțul fără date S6: S6+ → S6 → S9a+ → S9a, desfăcut în ordine
  const db = await bazaNoua()
  const a = await livreaza(db, MIG)
  const v = await revino(db)
  const v6 = await livreaza(db, REV_S6, { nume: NUME_S6 + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  const vp = await livreaza(db, REV_S9AP, { nume: NUME_S9AP + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  const vs9a = await livreaza(db, REV_S9A, { nume: NUME_S9A + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  ok(a.ok && v.ok && v6.ok && vp.ok && vs9a.ok, 'lanțul: S6+ aplicat, apoi revenirile S6+, S6, S9a+, S9a în ordine' + [a, v, v6, vp, vs9a].map(x => x.ok ? '' : ': ' + x.eroare).join(''))
  const db2 = await bazaNoua()
  await livreaza(db2, MIG)
  const v6d = await livreaza(db2, REV_S6, { nume: NUME_S6 + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  ok(!v6d.ok && /starea nu e cea din 20270129a/.test(v6d.eroare), 'revenirea S6 cu S6+ încă aplicată = refuz (cere întâi revenirea S6+): ' + (v6d.eroare || 'APLICAT').slice(0, 110))
  await db.close(); await db2.close()
}
// revenirea refuză cu câmpul numit, nimic schimbat: datele care nu încap în 20270129a, deriva după livrare
for (const [nume, pregatire, re] of [
  ['un cod TCF', cuJwt('EDITOR', SALV30('TCF3', '[]')), /exista 1 subtraversari cu codul TCF/],
  ['un cod TCF anulat', cuJwt('EDITOR', SALV30('TCF3', '[]')) + cuJwt('EDITOR', `SELECT public.fn_ctc_subtraversare_anuleaza(gen_random_uuid(), (SELECT id FROM public.ctc_subtraversari WHERE cod = 'TCF3'), 1, 'proba')`), /exista 1 subtraversari cu codul TCF/],
  ['două planșe', cuJwt('EDITOR', SALV30('TA8', '[{"numar":"A","fel":"necunoscut"},{"numar":"B","fel":"necunoscut"}]')), /1 subtraversari au mai multe planse sau o plansa cu felul cunoscut/],
  ['o planșă cu felul cunoscut', cuJwt('EDITOR', SALV30('TA8', '[{"numar":"A","fel":"detaliu_executie"}]')), /1 subtraversari au mai multe planse sau o plansa cu felul cunoscut/],
  ['validatorul schimbat', `CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversari_planse_valide(p_planse jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$ SELECT true $f$;`,
    /\(fn_ctc_subtraversari_planse_valide\): corp_md5: are [0-9a-f]{32}, livrat [0-9a-f]{32}$/],
  ['GRANT în plus pe validator', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversari_planse_valide(jsonb) TO service_role;', /\(fn_ctc_subtraversari_planse_valide\): acl: are authenticated:EXECUTE, postgres:EXECUTE, service_role:EXECUTE/],
  ['CHECK-ul listei scos', 'ALTER TABLE public.ctc_subtraversari DROP CONSTRAINT ctc_subtraversari_planse_check;', /coloana planse \/ CHECK-urile ctc_subtraversari/],
  ['garda dezactivată', 'ALTER TABLE public.ctc_subtraversari DISABLE TRIGGER trg_ctc_subtraversare_garda;', /trigger-ul ctc_subtraversari\.trg_ctc_subtraversare_garda nu e cel din 20270130a/],
  // review r2 P2: indexurile (unicitatea codului / unității)
  ['indexul unic al codului lipsă', 'DROP INDEX public.ctc_subtraversari_cod_uq;', /indexurile tabelelor S6 nu sunt cele livrate/],
  ['indexul unic al unității fără filtru', "DROP INDEX public.ctc_subtraversari_unitate_uq; CREATE UNIQUE INDEX ctc_subtraversari_unitate_uq ON public.ctc_subtraversari (unitate_id) WHERE unitate_id IS NOT NULL;", /indexurile tabelelor S6 nu sunt cele livrate/],
  ['un index în plus', 'CREATE INDEX zz_ix ON public.ctc_subtraversari (cod);', /indexurile tabelelor S6 nu sunt cele livrate/],
  // review r1 P2-2: securitatea tabelelor
  ['RLS dezactivat', 'ALTER TABLE public.ctc_subtraversari DISABLE ROW LEVEL SECURITY;', /tabelul ctc_subtraversari: RLS \/ proprietar \/ drepturi \/ politica/],
  ['RLS forțat', 'ALTER TABLE public.ctc_subtraversari FORCE ROW LEVEL SECURITY;', /tabelul ctc_subtraversari: RLS/],
  ['INSERT pentru authenticated pe chei', 'GRANT INSERT ON public.ctc_subtraversari_intentii TO authenticated;', /tabelul ctc_subtraversari_intentii: RLS/],
  ['drept pe o coloană', 'GRANT UPDATE (planse) ON public.ctc_subtraversari TO authenticated;', /tabelul ctc_subtraversari: RLS/],
  ['politica istoricului relaxată', 'DROP POLICY ctc_subtraversari_istoric_select ON public.ctc_subtraversari_istoric; CREATE POLICY ctc_subtraversari_istoric_select ON public.ctc_subtraversari_istoric FOR SELECT TO authenticated USING (true);', /tabelul ctc_subtraversari_istoric: RLS/],
  ['alt obiect cheamă validatorul (majuscule)', `CREATE FUNCTION public.zz_v() RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT PUBLIC.FN_CTC_SUBTRAVERSARI_PLANSE_VALIDE('[]') $f$;`, /alte obiecte depind de functia fn_ctc_subtraversari_planse_valide/],
  ['alt obiect cheamă salvarea nouă', `CREATE FUNCTION public.zz_s() RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT (public.fn_ctc_subtraversare_salveaza(NULL, 1, NULL, NULL, 'TA1', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', '[]'::jsonb, 'planificat', NULL, NULL, NULL)).id $f$;`, /alte obiecte depind de functia fn_ctc_subtraversare_salveaza/],
  ['o vedere peste tabel', 'CREATE VIEW public.zz_vw AS SELECT id, planse FROM public.ctc_subtraversari;', /alte obiecte \(vederi \/ functii\) citesc tabelul ctc_subtraversari/],
  ['o funcție străină citește tabelul', `CREATE FUNCTION public.zz_n() RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT count(*) FROM public.ctc_subtraversari WHERE planse <> '[]' $f$;`, /alte obiecte \(vederi \/ functii\) citesc tabelul ctc_subtraversari/],
]) {
  const db = await bazaNoua()
  await db.exec(CONFIG(1))
  await livreaza(db, MIG)
  await db.exec(pregatire)
  const s = await stare(db)
  const v = await revino(db)
  ok(!v.ok && re.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `revenirea refuză (${nume}), nimic schimbat: ${(v.eroare || 'APLICAT').slice(0, 140)}`)
  await db.close()
}

console.log('5. mutanți')
const comport = async text => {
  const db = await bazaNoua()
  try {
    const a = await livreaza(db, text)
    if (!a.ok) return ['aplicare: ' + a.eroare.slice(0, 120)]
    const d = await dry(db)
    return d.ok ? [] : ['dry: ' + (d.eroare || 'lipsă ' + d.lipsa.join(',')).slice(0, 160)]
  } finally { await db.close() }
}
{
  const ab = await comport(FARA_POST(MIG))
  ok(ab.length === 0, `martor: originalul fără postcondiții trece dry-run-ul (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
}
const MUTANTI = [
  ['M1 CF păstrat în categorii și în forma codului', [["    'categorii', jsonb_build_array('TA', 'TD', 'THC', 'TCF'),", "    'categorii', jsonb_build_array('TA', 'TD', 'THC', 'TCF', 'CF'),"],
    ["    'cod_re', '^(TA|TD|THC|TCF)([1-9][0-9]{0,2})?$',", "    'cod_re', '^(TA|TD|THC|TCF|CF)([1-9][0-9]{0,2})?$',"]]],
  ['M2 categoria TCF necitită din cod (prefixul vechi)', [["  v_categorie := substring(v_cod FROM '^(THC|TCF|TA|TD)');", "  v_categorie := substring(v_cod FROM '^(THC|TA|TD|CF)');"]]],
  ['M3 lista neverificată în RPC (rămâne doar CHECK-ul)', [['  IF NOT public.fn_ctc_subtraversari_planse_valide(v_planse) THEN', '  IF false THEN']]],
  ['M4 numere repetate acceptate', [["    ELSE (SELECT count(DISTINCT lower(e.x ->> 'numar')) FROM jsonb_array_elements(p_planse) e(x)) = jsonb_array_length(p_planse)", '    ELSE true']]],
  ['M5 repetarea comparată cu majuscule', [["count(DISTINCT lower(e.x ->> 'numar'))", "count(DISTINCT (e.x ->> 'numar'))"]]],
  ['M6 numărul netăiat de alb în RPC', [["THEN jsonb_set(e.x, '{numar}', to_jsonb(regexp_replace(e.x ->> 'numar', '^[[:space:]]+|[[:space:]]+$', '', 'g')))", 'THEN e.x']]],
  ['M7 lista în afara amprentei cheii (altă listă pe aceeași cheie = aceeași cerere)', [['p_km_start_m, p_km_end_m, v_teava, p_tip, v_tub, p_metoda, v_planse, p_executie,', 'p_km_start_m, p_km_end_m, v_teava, p_tip, v_tub, p_metoda, p_executie,']]],
  ['M8 felul neverificat', [["                    ELSE NOT (public.fn_ctc_subtraversari_optiuni() -> 'planse_feluri' ? (e.x ->> 'fel'))", '                    ELSE false']]],
  ['M9 chei în plus acceptate', [["WHEN (SELECT array_agg(k ORDER BY k COLLATE \"C\") FROM jsonb_object_keys(e.x) k) IS DISTINCT FROM ARRAY['fel', 'numar'] THEN true", "WHEN NOT (e.x ? 'fel' AND e.x ? 'numar') THEN true"]]],
  ['M10 plafonul de 20 neaplicat', [["    WHEN jsonb_array_length(p_planse) > (public.fn_ctc_subtraversari_optiuni() ->> 'planse_max')::integer THEN false\n", '']]],
  ['M11 fără CHECK pe listă (calea directă)', [['  ADD CONSTRAINT ctc_subtraversari_planse_check CHECK (public.fn_ctc_subtraversari_planse_valide(planse)),\n', '']]],
  ['M12 lista fără NOT NULL', [['  ALTER COLUMN planse SET NOT NULL,\n', '']]],
  ['M13 lista nescrisă la modificare', [['           metoda = p_metoda, planse = v_planse, executie = p_executie,', '           metoda = p_metoda, executie = p_executie,']]],
  ['M14 ordinea listei neprezervată (inversată)', [['                                 ELSE e.x END ORDER BY e.i), \'[]\'::jsonb)', '                                 ELSE e.x END ORDER BY e.i DESC), \'[]\'::jsonb)']]],
  ['M15 CHECK-urile pe liste nerepuse (CF trece pe calea directă)', [["  ADD CONSTRAINT ctc_subtraversari_categorie_check CHECK (public.fn_ctc_subtraversari_optiuni() -> 'categorii' ? categorie),\n", ''],
    ["  ADD CONSTRAINT ctc_subtraversari_cod_check CHECK (cod ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re'));", "  ADD CONSTRAINT ctc_subtraversari_zz CHECK (true);"]]],
  ['M16 semnătura veche păstrată', [['DROP FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text);\n', '']]],
]
for (const [nume, inl] of MUTANTI) {
  let text
  try { text = FARA_POST(aplica(MIG, inl)) } catch (e) { ok(false, `${nume}: mutantul nu se construiește (${e.message.slice(0, 120)})`); continue }
  let ab
  try { ab = await comport(text) } catch (e) { ok(false, `${nume}: excepție în harness (${e.message.slice(0, 120)})`); continue }
  if (ab.length && ab[0].startsWith('aplicare: ')) { ok(false, `${nume}: mutantul nu se aplică — nu e un mutant comportamental (${ab[0].slice(0, 120)})`); continue }
  ok(ab.length > 0, `${nume} pică comportamental (${(ab[0] || 'NU a picat').slice(0, 150)})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [nume, inl, re, date = false] of [
  ['S1 CF păstrat în categorii', MUTANTI[0][1], /postconditie: listele subtraversarilor/],
  ['S2 THC fără denumirea cerută', [["'THC', 'Traversare canal hidrografic'", "'THC', 'THC'"]], /postconditie: listele subtraversarilor/],
  ['S3 validatorul cu EXECUTE pentru anon', [['GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversari_planse_valide(jsonb) TO authenticated;', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversari_planse_valide(jsonb) TO authenticated, anon;']], /postconditie: functia public\.fn_ctc_subtraversari_planse_valide/],
  ['S4 salvarea SECURITY INVOKER', [['RETURNS public.ctc_subtraversari\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$\nDECLARE v_rez bigint; v_proiect bigint;', 'RETURNS public.ctc_subtraversari\nLANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$\nDECLARE v_rez bigint; v_proiect bigint;']], /postconditie: functia public\.fn_ctc_subtraversare_salveaza/],
  ['S5 conversia pierde planșa (date)', [["USING (CASE WHEN plansa IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('numar', plansa, 'fel', 'necunoscut')) END)", "USING ('[]'::jsonb)"]], /postconditie: datele/, true],
  ['S6 conversia cu felul inventat (date)', [["jsonb_build_object('numar', plansa, 'fel', 'necunoscut')", "jsonb_build_object('numar', plansa, 'fel', 'detaliu_executie')"]], /postconditie: datele/, true],
  ['S7 lista fără valoare implicită', [["  ALTER COLUMN planse SET DEFAULT '[]'::jsonb,\n", '']], /postconditie: coloana planse/],
  ['S8 CHECK-urile pe liste nerepuse', MUTANTI.find(m => m[0].startsWith('M15'))[1], /postconditie: coloana planse \/ CHECK-urile/],
  ['S9 semnătura veche păstrată', MUTANTI.find(m => m[0].startsWith('M16'))[1], /postconditie: 10 functii fn_ctc_ S6|postconditie: .*functii fn_ctc_ S6/],
  ['S10 validatorul numește registrul Izometriei', [["    WHEN p_planse IS NULL OR jsonb_typeof(p_planse) IS DISTINCT FROM 'array' THEN false", "    WHEN p_planse IS NULL OR jsonb_typeof(p_planse) IS DISTINCT FROM 'array' OR 'izo_suduri' IS NULL THEN false"]], /cod dinamic sau nume din registrul Izometriei/],
  ['S11 garda atinsă (corpul 20270129a schimbat)', [['-- ─── 5. Postcondiții', "CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversare_refuz_stergere() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$ BEGIN RETURN OLD; END $f$;\n-- ─── 5. Postcondiții"]], /postconditie: functia public\.fn_ctc_subtraversare_refuz_stergere/],
  ['S12 o politică relaxată', [['-- ─── 5. Postcondiții', 'DROP POLICY ctc_subtraversari_select ON public.ctc_subtraversari; CREATE POLICY ctc_subtraversari_select ON public.ctc_subtraversari FOR SELECT TO authenticated USING (true);\n-- ─── 5. Postcondiții']], /trigger-ele \/ politicile \/ indexurile \/ drepturile S6/],
  ['S14 RLS oprit de migrare', [['-- ─── 5. Postcondiții', 'ALTER TABLE public.ctc_subtraversari DISABLE ROW LEVEL SECURITY;\n-- ─── 5. Postcondiții']], /postconditie: tabelul ctc_subtraversari \(RLS/],
  ['S15 istoricul atins de migrare (conținut, nu număr)', [['-- ─── 5. Postcondiții', "ALTER TABLE public.ctc_subtraversari_istoric DISABLE TRIGGER trg_ctc_subtraversari_istoric_fara_modificare; UPDATE public.ctc_subtraversari_istoric SET motiv = motiv || '.'; ALTER TABLE public.ctc_subtraversari_istoric ENABLE TRIGGER trg_ctc_subtraversari_istoric_fara_modificare;\n-- ─── 5. Postcondiții"]], /postconditie: datele/, true],
  ['S13 SQL dinamic în salvare', [["  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN\n    RAISE EXCEPTION 'ctc: subtraversările cer", "  EXECUTE 'SELECT 1';\n  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN\n    RAISE EXCEPTION 'ctc: subtraversările cer"]], /cod dinamic/],
]) {
  const db = await bazaNoua({ date })
  const s = await stare(db)
  let r
  try { r = await livreaza(db, aplica(MIG, inl)) } catch (e) { r = { ok: true, eroare: 'mutant: ' + e.message } }
  ok(!r.ok && re.test(r.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `${nume}: refuzat de postcondiții (${(r.eroare || 'APLICAT').slice(0, 110)})`)
  await db.close()
}
console.log('   pe gărzile de stare ale migrării și pe revenire (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${JSON.stringify(await stare(db))}` } finally { await db.close() }
}
const dupaMig = async (db, sql) => { await db.exec(CONFIG(1)); await livreaza(db, MIG); if (sql) await db.exec(sql) }
const SCEN = {
  faraL15: (db, t) => livreaza(db, t, { ag: false }),
  cfActiv: async (db, t) => { await db.exec(CF_ACTIV); return livreaza(db, t) },
  anuleazaSchimbat: async (db, t) => { await db.exec(ANULEAZA_SCHIMBAT); return livreaza(db, t) },
  dreptS0a: async (db, t) => { await db.exec(S0A_DREPT_SCHIMBAT); return livreaza(db, t) },
  checkPlansa: async (db, t) => { await db.exec('ALTER TABLE public.ctc_subtraversari DROP CONSTRAINT ctc_subtraversari_plansa_check'); return livreaza(db, t) },
  strainSalv: async (db, t) => { await db.exec(`CREATE FUNCTION public.zz_salv() RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT (PUBLIC.FN_CTC_SUBTRAVERSARE_SALVEAZA(NULL, 1, NULL, NULL, 'TA1', 'x', NULL, NULL, NULL, NULL, NULL, 'lest', NULL, 'necunoscut', NULL::text, 'planificat', NULL, NULL, NULL)).id $f$`); return livreaza(db, t) },
  revTcf: async (db, t) => { await dupaMig(db, cuJwt('EDITOR', SALV30('TCF3', '[]'))); return revino(db, t) },
  revDouaPlanse: async (db, t) => { await dupaMig(db, cuJwt('EDITOR', SALV30('TA8', '[{"numar":"A","fel":"necunoscut"},{"numar":"B","fel":"necunoscut"}]'))); return revino(db, t) },
  revFelCunoscut: async (db, t) => { await dupaMig(db, cuJwt('EDITOR', SALV30('TA8', '[{"numar":"A","fel":"plan_situatie"}]'))); return revino(db, t) },
  revCorp: async (db, t) => { await dupaMig(db, `CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversari_planse_valide(p_planse jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$ SELECT true $f$;`); return revino(db, t) },
  revCheck: async (db, t) => { await dupaMig(db, 'ALTER TABLE public.ctc_subtraversari DROP CONSTRAINT ctc_subtraversari_planse_check'); return revino(db, t) },
  revDep: async (db, t) => { await dupaMig(db, `CREATE FUNCTION public.zz_v() RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT PUBLIC.FN_CTC_SUBTRAVERSARI_PLANSE_VALIDE('[]') $f$;`); return revino(db, t) },
  revVedere: async (db, t) => { await dupaMig(db, 'CREATE VIEW public.zz_vw AS SELECT id, planse FROM public.ctc_subtraversari;'); return revino(db, t) },
  strainCiteste: async (db, t) => { await db.exec(`CREATE FUNCTION public.raport_plansa() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT plansa FROM public.ctc_subtraversari LIMIT 1 $f$`); return livreaza(db, t) },
  rlsOff: async (db, t) => { await db.exec('ALTER TABLE public.ctc_subtraversari DISABLE ROW LEVEL SECURITY'); return livreaza(db, t) },
  grantIstoric: async (db, t) => { await db.exec('GRANT INSERT ON public.ctc_subtraversari_istoric TO authenticated'); return livreaza(db, t) },
  revIndex: async (db, t) => { await dupaMig(db, 'DROP INDEX public.ctc_subtraversari_cod_uq;'); return revino(db, t) },
  indexLipsa: async (db, t) => { await db.exec('DROP INDEX public.ctc_subtraversari_cod_uq'); return livreaza(db, t) },
  revRls: async (db, t) => { await dupaMig(db, 'ALTER TABLE public.ctc_subtraversari DISABLE ROW LEVEL SECURITY;'); return revino(db, t) },
}
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără garda AMPRENTA_GLOBALA', 'mig', [["    RAISE EXCEPTION '20270130a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';\n", '']], 'faraL15'],
  ['P2 migrare: fără refuzul CF (date)', 'mig', [['  IF v_n > 0 THEN\n    RAISE EXCEPTION \'20270130a: exista % subtraversari cu codul CF<n>', '  IF false THEN\n    RAISE EXCEPTION \'20270130a: exista % subtraversari cu codul CF<n>']], 'cfActiv'],
  ['P3 migrare: fără cererea stării 20270129a (corpuri)', 'mig', [["     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270130a: starea nu e cea din 20270129a (%): %; nimic schimbat', r.nume, v_rau;",
    "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270130a: starea nu e cea din 20270129a (%): %; nimic schimbat', r.nume, v_rau;"]], 'anuleazaSchimbat'],
  ['P4 migrare: fără cererea amprentelor S0a', 'mig', [["    RAISE EXCEPTION '20270130a: 20270122a (S0a) / fn_executie_proiect_permis lipsesc sau nu au amprentele livrate; nimic schimbat';\n", '']], 'dreptS0a'],
  ['P5 migrare: fără CHECK-urile exacte 20270129a', 'mig', [["    RAISE EXCEPTION '20270130a: ctc_subtraversari nu e in starea 20270129a (coloana plansa text / CHECK-urile exacte); nimic schimbat';", '    NULL;']], 'checkPlansa'],
  ['P6 migrare: fără căutarea apelurilor străine ale salvării', 'mig', [["                   AND p.prosrc ~* '[[:<:]]fn_ctc_subtraversare_salveaza[[:>:]]') THEN", '                   AND false) THEN']], 'strainSalv'],
  ['P7 migrare: fără căutarea cititorilor străini ai tabelului (review r1 P2-1)', 'mig', [["    RAISE EXCEPTION '20270130a: alte obiecte (vederi / functii) citesc tabelul ctc_subtraversari (coloana plansa se schimba); nimic schimbat';", '    NULL;']], 'strainCiteste'],
  ['P8 migrare: fără securitatea tabelelor în $pre$ (RLS oprit)', 'mig', [["      RAISE EXCEPTION '20270130a: tabelul % nu e in starea 20270129a (RLS / proprietar / drepturi / politica); nimic schimbat', r.t;", '      NULL;']], 'rlsOff'],
  ['P9 migrare: fără securitatea tabelelor în $pre$ (drept în plus)', 'mig', [["      RAISE EXCEPTION '20270130a: tabelul % nu e in starea 20270129a (RLS / proprietar / drepturi / politica); nimic schimbat', r.t;", '      NULL;']], 'grantIstoric'],
  ['R8 revenire: fără securitatea tabelelor (review r1 P2-2)', 'rev', [["      RAISE EXCEPTION '20270130a revenire: starea nu e cea din 20270130a (tabelul %: RLS / proprietar / drepturi / politica); nimic schimbat', r.t;", '      NULL;']], 'revRls'],
  ['R9 revenire: fără verificarea indexurilor (review r2 P2)', 'rev', [["    RAISE EXCEPTION '20270130a revenire: indexurile tabelelor S6 nu sunt cele livrate (20270129a / 20270130a); nimic schimbat';", '    NULL;']], 'revIndex'],
  ['P10 migrare: fără verificarea indexurilor în $pre$', 'mig', [["    RAISE EXCEPTION '20270130a: indexurile tabelelor S6 nu sunt cele din 20270129a; nimic schimbat';", '    NULL;']], 'indexLipsa'],
  ['R1 revenire: fără refuzul TCF', 'rev', [["  IF v_n > 0 THEN\n    RAISE EXCEPTION '20270130a revenire: exista % subtraversari cu codul TCF", "  IF false THEN\n    RAISE EXCEPTION '20270130a revenire: exista % subtraversari cu codul TCF"]], 'revTcf'],
  ['R2 revenire: fără refuzul listelor cu mai multe planșe', 'rev', [['   WHERE jsonb_array_length(x.planse) > 1 OR (jsonb_array_length(x.planse) = 1', '   WHERE (jsonb_array_length(x.planse) = 1']], 'revDouaPlanse'],
  ['R3 revenire: felul cunoscut trecut ca planșă unică', 'rev', [["OR (jsonb_array_length(x.planse) = 1 AND x.planse -> 0 ->> 'fel' IS DISTINCT FROM 'necunoscut');", ';']], 'revFelCunoscut'],
  ['R4 revenire: fără corp_md5', 'rev', [["     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270130a revenire: starea nu e cea din 20270130a (%): %', r.nume, v_rau;",
    "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);\n    IF v_rau IS NOT NULL THEN\n      RAISE EXCEPTION '20270130a revenire: starea nu e cea din 20270130a (%): %', r.nume, v_rau;"]], 'revCorp'],
  ['R5 revenire: fără CHECK-urile exacte 20270130a', 'rev', [["    RAISE EXCEPTION '20270130a revenire: starea nu e cea din 20270130a (coloana planse / CHECK-urile ctc_subtraversari); nimic schimbat';", '    NULL;']], 'revCheck'],
  ['R6 revenire: dependențele textuale sensibile la majuscule', 'rev', [["                     AND p.prosrc ~* ('[[:<:]]' || r.nume || '[[:>:]]')) THEN\n      RAISE EXCEPTION '20270130a revenire: alte obiecte depind de functia %', r.nume;",
    "                     AND p.prosrc ~ ('[[:<:]]' || r.nume || '[[:>:]]')) THEN\n      RAISE EXCEPTION '20270130a revenire: alte obiecte depind de functia %', r.nume;"]], 'revDep'],
  ['R7 revenire: fără refuzul vederilor peste tabel', 'rev', [["    RAISE EXCEPTION '20270130a revenire: alte obiecte (vederi / functii) citesc tabelul ctc_subtraversari; nimic schimbat';", '    NULL;']], 'revVedere'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro), `${nume} prins: original «${ro.slice(0, 90)}» ≠ mutant «${rm.slice(0, 90)}»`)
}

console.log('6. poarta E2 REALĂ a Izometriei cu funcțiile S6 de după 20270130a')
{
  const { construiestePortiReale } = await import(pathToFileURL(join(ROOT, 'scripts/pglite/fixturi/porti_reale_e2.mjs')).href)
  const fn29 = [...MIG_S6.matchAll(/^CREATE FUNCTION public\.fn_ctc_[\s\S]*?\$f\$;$/gm)].map(m => m[0])
  const fn30 = [...MIG.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION public\.fn_ctc_[\s\S]*?\$f\$;$/gm)].map(m => m[0])
  ok(fn29.length === 8 && fn30.length === 3, `funcțiile extrase: 8 din 20270129a, 3 din 20270130a (${fn29.length} / ${fn30.length})`)
  const TIPURI = TABELE.map(t => `CREATE TABLE public.${t} (id bigint);`).join(' ')
  const { db } = await construiestePortiReale(PGlite, ROOT, TIPURI)
  const lipsa = async () => (await db.query('SELECT public.fn_izo_porti_lipsa() AS v')).rows[0].v
  const STAMPEAZA = ['fn_izo_porti_definitii:porti', 'fn_izo_porti_e3_definitii:porti_e3', 'fn_izo_porti_e3b_definitii:porti_e3b', 'fn_izo_porti_e4_definitii:porti_e4',
    'fn_izo_porti_e4b_definitii:porti_e4b'].map(x => x.split(':')).map(([f, p]) => `DO $s$ BEGIN EXECUTE format('COMMENT ON FUNCTION public.${f}() IS %L', '${p}=' || public.${f}()); END $s$;`).join('\n')
  ok((await lipsa()).length === 0, 'fixture-ul porților reale: verde înainte')
  const stampileInainte = (await db.query(`SELECT string_agg(coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.proname) AS s FROM pg_proc p WHERE p.proname LIKE 'fn\\_izo\\_porti\\_%definitii'`)).rows[0].s
  await db.exec('SET check_function_bodies = off')
  for (const f of fn29) await db.exec(f)
  await db.exec('DROP FUNCTION public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text)')
  for (const f of fn30) await db.exec(f)
  const dupaFara = await lipsa()
  ok(dupaFara.length === 0, 'poarta E2 REALĂ rămâne verde cu cele 9 funcții S6 de după 20270130a FĂRĂ reștampilare: ' + JSON.stringify(dupaFara).slice(0, 200))
  await db.exec(STAMPEAZA)
  const stampileDupa = (await db.query(`SELECT string_agg(coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.proname) AS s FROM pg_proc p WHERE p.proname LIKE 'fn\\_izo\\_porti\\_%definitii'`)).rows[0].s
  ok(stampileDupa === stampileInainte, 'ștampilele recalculate cu funcțiile S6 = cele de dinainte (S6+ nu atinge nimic amprentat)')
  await db.exec(`CREATE FUNCTION public.fn_ctc_zz_mutant() RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT count(*) FROM public.izo_importuri $f$`)
  await db.exec(STAMPEAZA)
  const rosu = await lipsa()
  ok(rosu.some(x => /DEFINER din afara registrului/.test(x)), 'mutant: un DEFINER care citește registrul Izometriei face poarta E2 roșie (poarta e vie): ' + JSON.stringify(rosu).slice(0, 160))
  await db.close()
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
