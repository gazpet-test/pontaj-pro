// Proba LOCALĂ a migrării 20270205a (CTC S4b: registrul PVLA + extinderile S0b a / b / c / d) pe PGlite — NU atinge nicio bază reală.
// Baza = producția de după 20270206a: scheletele S0a / S0b / S9a + scheletul S4b (izo_suduri la forma 20270117a, VERBATIM: izo_suduri_dosar_ck, izo_dosar_importuri,
//   garda a1_izo_suduri_dosar — defectul dry-run-ului de pe clona 176, 06.12.2026) + migrările 20270122a, 20270123a, 20270126a, 20270127a, 20270129a, 20270130a, 20270130b,
//   20270131a, 20270201a, 20270204b, 20270206a REALE, livrate prin pașii runnerului (ca probele S4a / 20270201a / implicitele). Ordinea decisă de coordonator
//   (06.12.2026): 20270205a se aplică A TREIA, după 20270204b (aplicată 05.12) și 20270206a. 20270205a rulează ca runnerul: plafonul EXTINS 15000 +
//   marcajele prologului + PAȘII REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin); revenirea cu 2000.
// 0. Validatorul runnerului, fișierele LF fără BOM, detectorul porților Izometrie, LOCK-urile statice (setul de ZI din text), generatorul = fișierele.
// 1. Sursele independente: corpurile S0b interne / înlocuite fără blocuri (cu rândurile vechi repuse) = corpurile APLICATE (20270123a / 20270130b), octet cu
//    octet; amprentele dependente din $pre$ = textele independente (--scrie-amprente le rescrie); DETALII din revenire = detaliul calculat (--scrie-detalii);
//    ÎNCADRAREA pe toate RPC-urile S4b și ambalajele S0b, clasificată din text.
// 2. Aplicarea pe o bază cu date (S0a / S0b / S4a prin RPC-urile lor): datele S0b neschimbate; fluxul S4b cap-coadă (semnatari externi → șablon D12 → ciornă →
//    verificat de CTC → pornirea seriei „A” → tipărire „721A”; pachet cu numere consecutive; corectura D13 cu rolul proiectantului recalculat; importul istoric
//    fără număr + cu număr; ambalajele S0b: PVLA prin S0b = 23514, PVRC prin S0b = ca azi); dry-run-ul de pe clonă; anon fără drepturi.
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită (--scrie-obiecte); GLOBAL greșit / manifest incomplet = refuzul RUNNERULUI; livrarea aprobată.
// 4. Refuzurile migrării / revenirii (nimic schimbat); aplicare → revenire (= starea de dinainte EXACT) → reaplicare; MUTANȚI.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_ctc_pvla_registru_local.mjs [--pana-la-2] [--scrie-amprente] [--scrie-detalii] [--scrie-obiecte]
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>, implicit .tmp/pglite)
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
const TMP = mkdtempSync(join(tmpdir(), 's4breg_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270205a_ctc_pvla_registru', NUME_REV = NUME + '_ROLLBACK'
const LANT = [['20270122a_ctc_carte_schelet', 5000], ['20270123a_ctc_registru_documente', 5000], ['20270126a_ctc_wps_sudori', 15000], ['20270127a_ctc_poanson_separator', 5000],
  ['20270129a_ctc_subtraversari', 15000], ['20270130a_ctc_subtraversari_tcf_planse', 15000], ['20270130b_ctc_acces_proiect_carte', 15000], ['20270131a_ctc_pvla_catalog', 15000],
  ['20270201a_ctc_citire_proiect_carte', 15000], ['20270204b_ctc_implicite_profil_carte', 5000], ['20270206a_ctc_implicite_v2_checklist_unic', 5000]]
// lanțul până la 20270201a inclusiv (fără straturile implicitelor), pentru refuzurile „stratul lipsă”
const PANA_LA_CITIRE = LANT.findIndex(([n]) => n.startsWith('20270201a')) + 1
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_PREVIEW = `supabase/tests/${NUME}_preview.sql`
const F_CONC = `supabase/tests/${NUME}_concurenta.sh`, F_GEN = 'scripts/pglite/genereaza_20270205a.cjs', F_SAB = `supabase/tests/${NUME}_migrare.sablon`, F_SAB_REV = `supabase/tests/${NUME}_revenire.sablon`
const F_SCHELET = `supabase/tests/${NUME}_schelet.sql`   // izo_suduri la forma 20270117a (blocuri VERBATIM din migrare), încărcat după scheletele S0a / S0b / S9a
const SCHELETE = ['supabase/tests/20270122a_ctc_carte_schelet_schelet.sql', 'supabase/tests/20270123a_ctc_registru_documente_schelet.sql', 'supabase/tests/20270126a_ctc_wps_sudori_schelet.sql', F_SCHELET].map(citeste)
const MIGS = Object.fromEntries(LANT.map(([n]) => [n, citeste(`supabase/migrations/${n}.sql`)]))
const MIG_HR = citeste('supabase/migrations/20261018a_hr_decizii_registru.sql')
let MIG = citeste(F_MIG), REV = citeste(F_REV)
const DRY = existsSync(join(ROOT, F_DRY)) ? citeste(F_DRY) : ''
const GEN = createRequire(import.meta.url)(join(ROOT, F_GEN))
const intre = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i + a.length); return i < 0 || j < 0 ? null : t.slice(i + a.length, j) }
const bloc = (t, fn) => { const m = new RegExp(`^CREATE (?:OR REPLACE )?FUNCTION public\\.${fn}\\(`, 'm').exec(t); if (!m) return null; const j = t.indexOf('$f$;\n', t.indexOf('AS $f$', m.index)); return t.slice(m.index, j + 4) }
const corp = b => b.slice(b.indexOf('AS $f$') + 'AS $f$'.length, b.lastIndexOf('$f$;'))

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const FARA_POST = t => { const a = t.indexOf('DO $post$'), b = t.indexOf('END $post$;') + 'END $post$;'.length; return t.slice(0, a) + "DO $post$ BEGIN RAISE NOTICE 'postconditii scoase (mutant)'; END $post$;" + t.slice(b) }
const aplica = (text, lista) => {
  let t = text
  for (const [din, in_] of lista) { const n = t.split(din).length - 1; if (n !== 1) throw new Error(`mutantul găsește textul de ${n} ori (cerut 1): ` + din.slice(0, 100)); t = t.split(din).join(in_) }
  return t
}

// ── uneltele runnerului (aceleași ca livrare_migrare.sh) ──
const gen = (...a) => execFileSync('bash', [join(ROOT, 'scripts/livrare_amprenta_gen.sh'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const validator = (fisier, ...opt) => {
  try { return { ok: true, out: execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() } }
  catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const ziRelatii = fisier => {
  try { return { ok: true, out: execFileSync('bash', ['-c', '. "$1"; ag_zi_relatii "$2" -', '_', join(ROOT, 'scripts/livrare_amprenta.sh'), fisier], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() } }
  catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const PLAFON_LIVRARE = 15000, PLAFON_REVENIRE = 2000
const garda = (nume, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), nume, String(plafon), final], { encoding: 'utf8' })

const U = { OWNER: '00000000-0000-4000-8000-0000000009c1', VIEWER: '00000000-0000-4000-8000-0000000009c2', EDITOR: '00000000-0000-4000-8000-0000000009c3',
  RESTRANS: '00000000-0000-4000-8000-0000000009c4', NIMIC: '00000000-0000-4000-8000-0000000009c5', CTCU: '00000000-0000-4000-8000-0000000009c6', RTEU: '00000000-0000-4000-8000-0000000009c7' }
// EDITOR = angajatul 1 = MP-ul lui A; CTCU = angajatul 2, responsabil CTC (rubrică); RTEU = angajatul 6, RTE pe A; angajatul 7 = șef de șantier pe A (decizie HR)
const DATE = `
INSERT INTO auth.users (id) VALUES ('${U.OWNER}'), ('${U.VIEWER}'), ('${U.EDITOR}'), ('${U.RESTRANS}'), ('${U.NIMIC}'), ('${U.CTCU}'), ('${U.RTEU}');
INSERT INTO public.employees (name) VALUES ('MP UNU'), ('CTC DOI'), ('SUDOR UNU'), ('SUDOR DOI'), ('SUDOR TREI'), ('RTE UNU'), ('SEF SANTIER UNU');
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
INSERT INTO public.izo_dosar_importuri (proiect_id, tronson_id, import_id, format, fisier, foaie, fisier_sha256, payload_sha256, amprenta_plan, motiv, n_randuri, creat_de)
  VALUES (1, 1, 'proba-a-1', 'centralizator_dwg', 'a.xlsx', 'A', repeat('a', 64), repeat('b', 64), repeat('c', 64), 'proba S4b', 2, '${U.OWNER}'),
         (2, 2, 'proba-b-1', 'centralizator_dwg', 'b.xlsx', 'B', repeat('d', 64), repeat('e', 64), repeat('f', 64), 'proba S4b', 1, '${U.OWNER}');
INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, tip_sudura, stare, poanson, sursa, dosar_import_id) VALUES (1, 1, 1, 'linie', 'aprobata', 'AB1/CD2', 'dosar', 1),
  (1, 1, 2, 'linie', 'aprobata', 'AB1', 'dosar', 1), (2, 2, 1, 'linie', 'aprobata', 'AB1', 'dosar', 2);
INSERT INTO public.hr_decizii_tipuri (cod, denumire, eticheta_functie, nivel, autorizatie_ceruta, rol_cod, unic_activ, camp_efect)
  VALUES ('SEF_SANTIER', 'Sef santier', 'Sef de santier', 'proiect', 'nu', 'sef_santier', true, 'sef_santier_employee_id') ON CONFLICT (cod) DO NOTHING;
INSERT INTO public.hr_decizii (origine, tip_cod, eticheta_functie, nivel, employee_id, proiect_id, an, numar, data_efect, stare, creat_de)
  VALUES ('import', 'RTE', 'RTE', 'proiect', 6, 1, 2026, 1, DATE '2026-01-01', 'emisa', '${U.OWNER}'),
         ('import', 'SEF_SANTIER', 'Sef de santier', 'proiect', 7, 1, 2026, 2, DATE '2026-01-01', 'emisa', '${U.OWNER}');
INSERT INTO public.ctc_responsabili (employee_id, de_la, motiv, creat_de) VALUES (2, DATE '2025-01-01', 'proba', '${U.OWNER}');`
const HR_AZI = `CREATE OR REPLACE FUNCTION public._hr_azi() RETURNS date LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$${corp(bloc(MIG_HR, '_hr_azi'))}$f$;`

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
// datele de dinainte: configurații pe A și B, unitatea T1 pe A (tronson 0–12500) și TB pe B, regulile cărții A (implicitele), textul aprobat LANSARE (fir curent / conductă) pe A
const DATE_CARTI = CONFIG(1) + CONFIG(2)
  + cuJwt('EDITOR', `SELECT public.fn_ctc_unitate_adauga(1, 'tronson', 'T1', 'Tronsonul 1', 'conducta', 'interval_km', 0, 12500, NULL, 1, 'normala')`)
  + cuJwt('EDITOR', `SELECT public.fn_ctc_unitate_adauga(2, 'tronson', 'TB', 'Tronsonul B', 'conducta', 'interval_km', 0, 1000, NULL, 2, 'normala')`)
  + cuJwt('EDITOR', `SELECT public.fn_ctc_pvla_reguli_noua('d0000000-0000-4000-8000-000000020301'::uuid, 1, NULL, '{"montaj_echivalat_lansare": "permis_pana_la", "montaj_echivalat_pana_la": "2026-01-31", "pat_cerut": "F_si_L", "restante_ciorne": "erp", "toleranta_lungime_pct": "necunoscut", "anunt_10_zile": "verificat", "serie_pvla": "continua_serie_istorica"}'::jsonb, 'implicitele')`)
  + cuJwt('CTCU', `SELECT public.fn_ctc_pvla_text_propune('d0000000-0000-4000-8000-000000020302'::uuid, 1, 'fir_curent', 'LANSARE', 'conducta', 'lansare țeavă Dn{dn} ({de_mm} x {grosimi_mm} mm, {marca}), L = {L_m} m – TRONSON {tronson}', 'Lansarea conductei s-a realizat prin așezarea acesteia în șanțul săpat anterior.', 'astuparea șanțului', 'propunere')`)
  + cuJwt('RTEU', `SELECT public.fn_ctc_pvla_text_decide('d0000000-0000-4000-8000-000000020303'::uuid, (SELECT max(id) FROM public.ctc_pvla_texte), 'propus', 'confirma_rte', NULL)`)
  + cuJwt('EDITOR', `SELECT public.fn_ctc_pvla_text_decide('d0000000-0000-4000-8000-000000020304'::uuid, (SELECT max(id) FROM public.ctc_pvla_texte), 'aprobat_ctc_rte', 'aproba', NULL)`)
// baza = producția de după 20270206a: scheletele + lanțul aplicat prin runner (… 20270201a → 20270204b → 20270206a); opțional datele cărților
async function bazaNoua({ date = false, pana = LANT.length } = {}) {
  const db = await PGlite.create()
  for (const s of SCHELETE) await db.exec(s)
  await db.exec(HR_AZI); await db.exec(DATE)
  for (const [n, p] of LANT.slice(0, pana)) {
    const a = await livreaza(db, MIGS[n], { nume: n, plafon: p })
    if (!a.ok) throw new Error(`${n} nu se aplică pe schelet: ` + a.eroare)
  }
  if (date) await db.exec(DATE_CARTI)
  return db
}
const STRAINE_SQL = (() => { const m = MIG.match(/v_straine constant text\[\] := ARRAY\[([^\]]*)\]/); return 'ARRAY[' + m[1].replace(/\s+/g, ' ') + ']' })()
const TABELE = ['ctc_pvla_registru_intentii', 'ctc_registru_serii_continuare', 'ctc_carte_semnatari_externi', 'ctc_pvla_sabloane', 'ctc_pvla_pachete', 'ctc_pvla_import_surse',
  'ctc_pvla_import_randuri', 'ctc_pvla', 'ctc_pvla_suduri', 'ctc_pvla_interpretari', 'ctc_pvla_anexe', 'ctc_pvla_bife_externe', 'ctc_pvla_artefacte']
const stare = async db => (await db.query(`SELECT
    (SELECT string_agg(relname::text, ',' ORDER BY relname::text) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname IN (${TABELE.map(t => `'${t}'`).join(',')})) AS relatii,
    (SELECT string_agg(p.oid::regprocedure::text || '=' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-') || ':' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_ctc\\_%') AS functii,
    (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_%' AND proname <> ALL (${STRAINE_SQL})) AS noi,
    (SELECT string_agg(tgname::text || ':' || tgenabled::text || ':' || tgrelid::regclass::text, ',' ORDER BY tgname::text) FROM pg_trigger WHERE NOT tgisinternal AND tgrelid::regclass::text ~ '^(ctc_|public\\.ctc_)') AS triggere,
    (SELECT string_agg(polname::text || ':' || pg_get_expr(polqual, polrelid), ',' ORDER BY polname::text) FROM pg_policy WHERE polrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'ctc\\_%')) AS politici,
    (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.ctc_registru_documente'::regclass AND k.conname = 'ctc_registru_documente_forma_ck') AS forma_ck,
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(d)::text, '|' ORDER BY d.id), '')) FROM public.ctc_registru_documente d) AS documente,
    (SELECT count(*) || ':' || md5(coalesce(string_agg(to_jsonb(s)::text, '|' ORDER BY s.id), '')) FROM public.ctc_registru_serii s) AS serii`)).rows[0]
const N_NOI = 46
const eNoua = s => s.noi === N_NOI && (s.relatii || '').split(',').length === TABELE.length
const eVeche = s => s.noi === 0 && !s.relatii

async function ca(db, cont, sql, params = [], { rol = 'authenticated' } = {}) {
  const uid = cont ? U[cont] : null
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; ${uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true);` : ''}`)
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { code: e.code, message: e.message } }
}
const r0 = r => (r.rows ? r.rows[0] : r)
let nrCheie = 0
const cheie = () => `e0000000-0000-4000-8000-${String(++nrCheie).padStart(12, '0')}`

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. validatorul runnerului, fișierele, detectorul porților, LOCK-urile statice (setul de ZI), generatorul')
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE} + --plafon-extins: ${vm.out.split('\n')[0].slice(0, 160)}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vx.ok && /PLAFON_EXTINS_DIFERIT/.test(vx.out), 'migrarea fără --plafon-extins = refuz PLAFON_EXTINS_DIFERIT')
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out.split('\n')[0].slice(0, 120))
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, F_PREVIEW, F_CONC, F_GEN, F_SAB, F_SAB_REV, F_SCHELET, 'scripts/pglite/test_ctc_pvla_registru_local.mjs'].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control`)
  }
  let det
  try { det = { ok: true, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) } }
  ok(det.ok, 'detectorul porților Izometrie trece pe tot depozitul: ' + det.out.trim().split('\n').slice(-1).join(' ').slice(0, 160))
  const faraComentarii = t => t.replace(/^\s*--.*$/gm, '')
  const ritual = t => /^-- IZO_PORTI: RITUALUL/m.test(t) && (faraComentarii(t).match(/fn_izo_porti_lipsa\(\) IS DISTINCT FROM/g) || []).length === 2 && (faraComentarii(t).match(/COMMENT ON FUNCTION public\.fn_izo_porti_[a-z0-9_]*definitii\(\) IS %L/g) || []).length === 5
  ok(ritual(MIG) && ritual(REV), 'migrarea și revenirea: ritualul porților Izometrie (garda PRE, 5 ștampile calculate, garda POST), declarat în antet (izo_suduri e citită în funcții DEFINER, ca S9a)')
  ok(!/gen_random_uuid|uuid_generate/i.test(faraComentarii(MIG)), 'migrarea nu generează UUID-uri (cheile S0b derivate sunt deterministe: md5(cheie:id))')
  const locMig = MIG.match(/^\s*LOCK TABLE .*$/gm) || []
  ok(locMig.length === 2 && locMig.every(l => /^LOCK TABLE (public\.[a-z_]+, )*public\.[a-z_]+ IN (ACCESS EXCLUSIVE|SHARE ROW EXCLUSIVE) MODE NOWAIT;$/.test(l))
    && MIG.indexOf('LOCK TABLE public.ctc_registru_documente') < MIG.indexOf("set_config('gazpet.s4b_s0b'") && MIG.indexOf('LOCK TABLE public.ctc_registru_documente') < MIG.indexOf('CREATE TABLE'),
    'migrarea: două LOCK TABLE NOWAIT statice (ACCESS EXCLUSIVE pe documente + serii; SHARE ROW EXCLUSIVE pe țintele FK), ÎNAINTEA citirii datelor și a DDL-ului')
  const zm = ziRelatii(join(ROOT, F_MIG)), zr = ziRelatii(join(ROOT, F_REV))
  ok(zm.ok && zm.out.split('\n').length === 12 && zm.out.includes('public.ctc_registru_documente') && zm.out.includes('public.ctc_pvla_lanturi'), 'runnerul stabilește setul de ZI al migrării din text (12 relații): ' + zm.out.replace(/\n/g, ', ').slice(0, 200))
  ok(zr.ok && zr.out.split('\n').length === 25 && zr.out.includes('public.ctc_pvla'), 'runnerul stabilește setul de ZI al revenirii din text (25 de relații)')
  let gv
  try { gv = { ok: true, out: execFileSync('node', [join(ROOT, F_GEN), '--verifica'], { encoding: 'utf8', cwd: ROOT }) } } catch (e) { gv = { ok: false, out: String(e.stdout || e.message) } }
  ok(gv.ok && /identic; .*identic/.test(gv.out), 'generatorul reproduce EXACT migrarea și revenirea din repo: ' + gv.out.trim())
  // scheletul S4b (izo_suduri la forma 20270117a): blocurile PARITATE = textul migrării 20270117a VERBATIM (sursa independentă a constrângerii care a picat pe clona 176);
  // ștampilele stub-urilor porților refăcute cu blocul $stampile$ din scheletul S9a (fn_izo_ noi în pg_proc schimbă e4b, iar 20270122a $pre$ cere porțile verzi)
  const M17 = citeste('supabase/migrations/20270117a_izometrie_suduri_dosar.sql'), S4B_SCHELET = SCHELETE[3], S9A_SCHELET = SCHELETE[2]
  const p1 = intre(S4B_SCHELET, '-- PARITATE_20270117A_1_INCEPUT\n', '\n-- PARITATE_20270117A_1_SFARSIT'), p2 = intre(S4B_SCHELET, '-- PARITATE_20270117A_2_INCEPUT\n', '\n-- PARITATE_20270117A_2_SFARSIT')
  ok(p1 && p2 && p1.length > 1500 && p2.length > 1500 && M17.includes(p1) && M17.includes(p2) && p1.includes('ADD CONSTRAINT izo_suduri_dosar_ck CHECK (') && p1.includes('CREATE TABLE public.izo_dosar_importuri (')
    && p2.includes('CREATE TRIGGER a1_izo_suduri_dosar BEFORE INSERT OR UPDATE ON public.izo_suduri') && M17.includes('\nALTER TABLE public.izo_dosar_importuri ENABLE ALWAYS TRIGGER a0_izo_dosar_imuabil;\n')
    && S4B_SCHELET.includes('\nALTER TABLE public.izo_dosar_importuri ENABLE ALWAYS TRIGGER a0_izo_dosar_imuabil;\n'),
    `scheletul S4b: fn_izo_sudura_sursa + izo_dosar_importuri + coloanele / CHECK-ul izo_suduri_dosar_ck + garda a1_izo_suduri_dosar = textul 20270117a, verbatim (${p1?.split('\n').length} + ${p2?.split('\n').length} linii)`)
  const st = intre(S4B_SCHELET, '\nDO $stampile$\n', '\nEND $stampile$;')
  ok(st && st.length > 300 && S9A_SCHELET.includes('\nDO $stampile$\n' + st + '\nEND $stampile$;'), 'scheletul S4b reface ștampilele stub-urilor porților cu blocul $stampile$ din scheletul S9a (identic)')
}

console.log('1. sursele independente: corpurile S0b, amprentele dependente, DETALII, încadrarea')
{
  const M_S0B = MIGS['20270123a_ctc_registru_documente'], M_ACC = MIGS['20270130b_ctc_acces_proiect_carte'], M_S0A = MIGS['20270122a_ctc_carte_schelet'], M_S4A = MIGS['20270131a_ctc_pvla_catalog']
  const M_S9A = MIGS['20270126a_ctc_wps_sudori'], M_CIT = MIGS['20270201a_ctc_citire_proiect_carte'], S0B_SCHELET = SCHELETE[1]
  const M_IMPL = MIGS['20270204b_ctc_implicite_profil_carte'], M_IMPL2 = MIGS['20270206a_ctc_implicite_v2_checklist_unic']
  // corpurile interne / înlocuite fără blocuri = corpurile aplicate (independent de generator)
  for (const [nou, mig, vechi] of [['fn_ctc_registru_optiuni', M_S0B, 'fn_ctc_registru_optiuni'], ['fn_ctc_registru_serie_garda', M_S0B, 'fn_ctc_registru_serie_garda'],
    ['fn_ctc_registru_emite_intern', M_ACC, 'fn_ctc_registru_emite'], ['fn_ctc_registru_tipareste_intern', M_ACC, 'fn_ctc_registru_tipareste'],
    ['fn_ctc_registru_versiune_noua_intern', M_ACC, 'fn_ctc_registru_versiune_noua'], ['fn_ctc_registru_import_istoric_intern', M_ACC, 'fn_ctc_registru_import_istoric']]) {
    const c = corp(bloc(MIG, nou)), v = corp(bloc(mig, vechi))
    const nb = GEN.faraBlocuri(c)
    ok(nb === v, `${nou}: corpul fără blocurile 20270205a (cu rândurile vechi repuse) = corpul aplicat din ${mig.slice(0, 9)}, octet cu octet` + (nb === v ? '' : ` (diferă la ${[...nb].findIndex((ch, i) => ch !== v[i])})`))
    ok(c === v || (c.includes('-- >>> 20270205a: ') && c.includes('-- <<< 20270205a')), `${nou}: ${c === v ? 'VERBATIM (fără blocuri)' : 'blocurile marcate'}`)
  }
  // revenirea repune corpurile vechi VERBATIM
  for (const [fn, mig] of [['fn_ctc_registru_optiuni', M_S0B], ['fn_ctc_registru_serie_garda', M_S0B], ['fn_ctc_registru_emite', M_ACC], ['fn_ctc_registru_tipareste', M_ACC],
    ['fn_ctc_registru_versiune_noua', M_ACC], ['fn_ctc_registru_import_istoric', M_ACC]]) {
    ok(corp(bloc(REV, fn)) === corp(bloc(mig, fn)), `revenirea repune ${fn} VERBATIM (${mig.slice(0, 9)})`)
  }
  // amprentele dependente, din textele independente
  const ultimul = (t, fn) => { const m = [...t.matchAll(new RegExp(`^CREATE (?:OR REPLACE )?FUNCTION public\\.${fn}\\(`, 'gm'))]; const i = m[m.length - 1].index; const j = t.indexOf('$f$;\n', t.indexOf('AS $f$', i)); return corp(t.slice(i, j + 4)) }
  const asteptat = {
    fn_ctc_registru_optiuni: md5(corp(bloc(M_S0B, 'fn_ctc_registru_optiuni'))), fn_ctc_registru_serie_garda: md5(corp(bloc(M_S0B, 'fn_ctc_registru_serie_garda'))),
    fn_ctc_registru_doc_garda: md5(corp(bloc(M_S0B, 'fn_ctc_registru_doc_garda'))), fn_ctc_registru_intentie: md5(corp(bloc(M_S0B, 'fn_ctc_registru_intentie'))),
    fn_ctc_registru_aloca: md5(corp(bloc(M_S0B, 'fn_ctc_registru_aloca'))),
    fn_ctc_registru_emite: md5(corp(bloc(M_ACC, 'fn_ctc_registru_emite'))), fn_ctc_registru_tipareste: md5(corp(bloc(M_ACC, 'fn_ctc_registru_tipareste'))),
    fn_ctc_registru_versiune_noua: md5(corp(bloc(M_ACC, 'fn_ctc_registru_versiune_noua'))), fn_ctc_registru_import_istoric: md5(corp(bloc(M_ACC, 'fn_ctc_registru_import_istoric'))),
    fn_ctc_carte_citire: md5(corp(bloc(M_CIT, 'fn_ctc_carte_citire'))), fn_ctc_drept: md5(corp(bloc(M_S0A, 'fn_ctc_drept'))), fn_ctc_carte_drept: md5(corp(bloc(M_S0A, 'fn_ctc_carte_drept'))),
    fn_ctc_config_optiuni: md5(corp(bloc(M_S0A, 'fn_ctc_config_optiuni'))), fn_ctc_pvla_optiuni: md5(corp(bloc(M_S4A, 'fn_ctc_pvla_optiuni'))), fn_ctc_pvla_lista: md5(corp(bloc(M_S4A, 'fn_ctc_pvla_lista'))),
    fn_ctc_pvla_titular: md5(corp(bloc(M_S4A, 'fn_ctc_pvla_titular'))), fn_ctc_pvla_lant_subtraversare: md5(corp(bloc(M_S4A, 'fn_ctc_pvla_lant_subtraversare'))),
    fn_ctc_titulari_interne: md5(corp(bloc(M_S9A, 'fn_ctc_titulari_interne'))), fn_executie_proiect_permis: md5(corp(bloc(S0B_SCHELET, 'fn_executie_proiect_permis'))),
    fn_sud_drept: md5(ultimul(S0B_SCHELET, 'fn_sud_drept')), _hr_azi: md5(corp(bloc(MIG_HR, '_hr_azi'))),
    // straturile de sub 20270205a (ordinea coordonatorului, 06.12.2026): cele 5 funcții ale 20270204b (fn_ctc_carte_creeaza = corpul ÎNLOCUIT de 20270206a) + cea a 20270206a;
    // nechemate de S4b — cerute doar ca stare de start EXACTĂ (textele independente ale celor două migrări)
    fn_ctc_carte_creare_drept: md5(corp(bloc(M_IMPL, 'fn_ctc_carte_creare_drept'))), fn_ctc_implicite_refuz: md5(corp(bloc(M_IMPL, 'fn_ctc_implicite_refuz'))),
    fn_ctc_carte_intentie_garda: md5(corp(bloc(M_IMPL, 'fn_ctc_carte_intentie_garda'))), fn_ctc_carte_intentie: md5(corp(bloc(M_IMPL, 'fn_ctc_carte_intentie'))),
    fn_ctc_carte_creeaza: md5(corp(bloc(M_IMPL2, 'fn_ctc_carte_creeaza'))), fn_ctc_checklist_completeaza: md5(corp(bloc(M_IMPL2, 'fn_ctc_checklist_completeaza'))),
  }
  ok(asteptat.fn_ctc_carte_creeaza !== md5(corp(bloc(M_IMPL, 'fn_ctc_carte_creeaza'))) && (M_IMPL2.match(/b0f089e2cce499439a064635ffb5fb68/g) || []).length === 2,
    'fn_ctc_carte_creeaza: amprenta cerută = corpul 20270206a (nu cel 20270204b, pe care 20270206a îl cere în $pre$ și îl înlocuiește)')
  const A = '      -- >>> AMPRENTE DEPENDINTE (md5 = corpul livrat; generate / verificate de scripts/pglite/test_ctc_pvla_registru_local.mjs --scrie-amprente)\n', B = '        -- <<< AMPRENTE DEPENDINTE'
  const rescrie = t => { const ia = t.indexOf(A), ib = t.indexOf(B); return t.slice(0, ia) + t.slice(ia, ib).replace(/\('public\.(\w+)\(([^)]*)\)', '(?:[0-9a-f]{32}|__MD5_\w+__)'/g, (m, f, sig) => asteptat[f] ? `('public.${f}(${sig})', '${asteptat[f]}'` : m) + t.slice(ib) }
  const rescrieRev = t => t.replace(/\('public\.(\w+)\(([^)]*)\)', '(?:[0-9a-f]{32}|__MD5_\w+__)', '/g, (m, f, sig) => asteptat[f] ? `('public.${f}(${sig})', '${asteptat[f]}', '` : m)
  if (process.argv.includes('--scrie-amprente')) {
    const SAB = rescrie(citeste(F_SAB)), SABR = rescrieRev(citeste(F_SAB_REV))
    writeFileSync(join(ROOT, F_SAB), SAB); writeFileSync(join(ROOT, F_SAB_REV), SABR)
    execFileSync('node', [join(ROOT, F_GEN)], { cwd: ROOT, stdio: 'ignore' })
    MIG = citeste(F_MIG); REV = citeste(F_REV); console.log('     (amprentele rescrise în șabloane; migrarea și revenirea regenerate)')
  }
  // preview-ul cere aceleași amprente (blocul AMPRENTE PREVIEW)
  let PREV = citeste(F_PREVIEW)
  const PA = '      -- >>> AMPRENTE PREVIEW (= AMPRENTE DEPENDINTE din migrare; verificat de proba PGlite)\n', PB = '        -- <<< AMPRENTE PREVIEW'
  if (process.argv.includes('--scrie-amprente')) {
    const ia = PREV.indexOf(PA), ib = PREV.indexOf(PB)
    PREV = PREV.slice(0, ia) + PREV.slice(ia, ib).replace(/\('public\.(\w+)\(([^)]*)\)', '(?:[0-9a-f]{32}|__MD5_\w+__)'/g, (m, f, sig) => asteptat[f] ? `('public.${f}(${sig})', '${asteptat[f]}'` : m) + PREV.slice(ib)
    writeFileSync(join(ROOT, F_PREVIEW), PREV); console.log('     (amprentele preview-ului rescrise)')
  }
  const ampPrev = Object.fromEntries([...(intre(PREV, PA, PB) || '').matchAll(/\('public\.(\w+)\([^)]*\)', '([0-9a-f]{32})'/g)].map(m => [m[1], m[2]]))
  ok(Object.keys(ampPrev).length === Object.keys(asteptat).length && Object.entries(asteptat).every(([f, m]) => ampPrev[f] === m) && !/__MD5_/.test(PREV),
    `preview-ul cere aceleași ${Object.keys(ampPrev).length} amprente ca $pre$`)
  const ampPre = Object.fromEntries([...(intre(MIG, A, B) || '').matchAll(/\('public\.(\w+)\([^)]*\)', '([0-9a-f]{32})'/g)].map(m => [m[1], m[2]]))
  ok(Object.keys(ampPre).length === Object.keys(asteptat).length && Object.entries(asteptat).every(([f, m]) => ampPre[f] === m) && !/__MD5_/.test(MIG),
    `$pre$ cere EXACT corpurile din textele independente (${Object.keys(ampPre).length} / ${Object.keys(asteptat).length} amprente)`)
  const ampRev = Object.fromEntries([...REV.matchAll(/\('public\.(fn_ctc_registru_\w+)\([^)]*\)', '([0-9a-f]{32})', '/g)].map(m => [m[1], m[2]]))
  ok(Object.keys(ampRev).length === 6 && Object.entries(ampRev).every(([f, m]) => asteptat[f] === m) && !/__MD5_/.test(REV), 'postcondiția revenirii cere cele 6 corpuri S0b de dinainte (aceleași amprente)')
  // încadrarea, clasificată din text: fiecare RPC public S4b și fiecare ambalaj S0b
  const functii = [...MIG.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION public\.(fn_ctc_\w+)\(/gm)].map(m => {
    const antet = MIG.slice(m.index, MIG.indexOf(' AS $f$', m.index)), L = corp(MIG.slice(m.index, MIG.indexOf('$f$;\n', m.index) + 4)).split('\n')
    return { fn: m[1], L, trigger: /RETURNS trigger/.test(antet), client: new RegExp(`^GRANT EXECUTE ON FUNCTION public\\.${m[1]}\\([^)]*\\) TO authenticated;$`, 'm').test(MIG),
      scrie: L.some(l => /\bFOR (UPDATE|SHARE|KEY SHARE)\b|^\s*(INSERT|UPDATE|DELETE)\b|_intentie\(|pg_advisory/.test(l.replace(/--.*$/, ''))) }
  })
  const AMB = GEN.AMBALAJE.map(a => a[0])
  const deIncadrat = functii.filter(f => !f.trigger && ((f.client && f.scrie) || AMB.includes(f.fn))).map(f => f.fn)
  const rpcS4b = AMB.concat(functii.filter(f => /^fn_ctc_pvla_(ciorna|verifica|tipareste|pachet|corectura|interpretare|anexa|semnatar|bifa|sablon|artefact|serie|import)/.test(f.fn) && f.client).map(f => f.fn))
  ok(JSON.stringify(deIncadrat.sort()) === JSON.stringify([...new Set(rpcS4b)].sort()) && deIncadrat.length === 28, `clasa: RPC-urile clientului care pot aștepta / scrie = cele 24 S4b + cele 4 ambalaje S0b (${deIncadrat.length})`)
  for (const fn of deIncadrat) {
    const L = functii.find(f => f.fn === fn).L
    const s4b = fn.startsWith('fn_ctc_pvla_')
    const i0 = L.findIndex(l => s4b ? /^  PERFORM public\.fn_ctc_pvla_reg_acces\(v_carte, (true|false)\);$/.test(l) : /^  IF v_carte IS NULL OR NOT public\.fn_ctc_carte_drept\(v_carte, true\) OR NOT coalesce\(public\.fn_executie_proiect_permis/.test(l))
    const b = L.findIndex(l => l === '  BEGIN'), e = L.findIndex(l => l === '  EXCEPTION WHEN OTHERS THEN')
    const nivel = s4b ? (L[i0].match(/, (true|false)\);/) || [])[1] : 'true'
    const handler = s4b ? [`    PERFORM public.fn_ctc_pvla_reg_acces(v_carte, ${nivel});`, '    RAISE;', '  END;'] : ['    IF NOT coalesce(public.fn_ctc_carte_drept(v_carte, true), false) OR NOT coalesce(public.fn_executie_proiect_permis((SELECT c.proiect_id FROM public.ctc_carti c WHERE c.id = v_carte), false), false) THEN', `      RAISE EXCEPTION '${GEN.MSG}' USING ERRCODE = '42501';`, '    END IF;', '    RAISE;', '  END;']
    const inainte = L.slice(0, b).filter(l => /\bFOR (UPDATE|SHARE|KEY SHARE)\b|^\s*(INSERT|UPDATE|DELETE|LOCK)\b|_intentie\(|pg_advisory/.test(l.replace(/--.*$/, '')))
    const retIdx = L.map((l, n) => [l, n]).filter(([l]) => /^\s*RETURN\b/.test(l)).map(([, n]) => n)
    const finalOk = retIdx.every(n => {
      const prev = L.slice(0, n).reverse().find(l => !/^\s*--/.test(l) && l.trim() !== '')
      return s4b ? new RegExp(`PERFORM public\\.fn_ctc_pvla_reg_acces\\(v_carte, ${nivel}\\);$`).test(prev) || /RETURN p; END IF;|RETURN k; END IF;|RETURN i; END IF;|RETURN a; END IF;|RETURN e; END IF;|RETURN x; END IF;|RETURN s; END IF;|RETURN r; END IF;|RETURN v_rez; END IF;/.test(L[n]) : /^\s*END IF;$/.test(prev)
    })
    const retryOk = !s4b || L.some(l => new RegExp(`IF v_rez IS NOT NULL THEN PERFORM public\\.fn_ctc_pvla_reg_acces\\(v_carte, ${nivel}\\);|IF v_rez IS NOT NULL THEN$`).test(l))
    ok(i0 > 0 && b > i0 && b < e && inainte.length === 0 && L.slice(b, e).some(l => (s4b ? /_intentie\(/ : /_intern\(/).test(l)) && JSON.stringify(L.slice(e + 1, e + 1 + handler.length)) === JSON.stringify(handler)
      && finalOk && retryOk && !L.slice(b).some(l => /^\s*v_carte\s*:=|\bINTO\s+v_carte\b/.test(l.replace(/--.*$/, ''))),
      `${fn}: verificarea de la început → ÎNCADRARE (nimic care așteaptă / scrie înainte) → cheia → reîncercarea reverifică → FINAL înaintea rezultatului → handlerul reverifică; v_carte nu se schimbă`)
  }
  // 1b. aplicarea pe baza goală + DETALII
  const db = await bazaNoua()
  // martorul defectului de pe clona 176 (06.12.2026): fixtura veche (sudură „dosar” FĂRĂ rândul de import) e refuzată ȘI aici de CHECK-ul 20270117a reprodus în scheletul S4b;
  // garda a1_izo_suduri_dosar e activă (ENABLE ALWAYS), porțile stub rămân verzi după schelet
  const fx = await ca(db, null, `INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, tip_sudura, stare, poanson, sursa) VALUES (1, 1, 9001, 'linie', 'aprobata', 'ZZ1', 'dosar')`, [], { rol: 'postgres' })
  const izo = (await db.query(`SELECT (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.izo_suduri'::regclass AND k.conname = 'izo_suduri_dosar_ck') AS ck,
    (SELECT g.tgenabled::text FROM pg_trigger g WHERE g.tgrelid = 'public.izo_suduri'::regclass AND g.tgname = 'a1_izo_suduri_dosar') AS tg, public.fn_izo_porti_lipsa()::text AS porti,
    (SELECT count(*)::int FROM public.izo_suduri WHERE dosar_import_id IS NOT NULL) AS cu_import, (SELECT count(*)::int FROM public.izo_suduri) AS total`)).rows[0]
  ok(fx.code === '23514' && /izo_suduri_dosar_ck/.test(fx.message || '') && /fn_izo_sudura_sursa/.test(izo.ck || '') && izo.tg === 'A' && izo.porti === '{}' && izo.cu_import === 3 && izo.total === 3,
    `baza are izo_suduri la forma 20270117a: „dosar” fără dosar_import_id = 23514 izo_suduri_dosar_ck (defectul dry-run-ului de pe clona 176), garda a1 ENABLE ALWAYS, porțile verzi, cele 3 suduri ale fixturii cu import (${fx.code} / ${izo.tg} / ${izo.porti})`)
  const s0 = await stare(db)
  const nStraine = STRAINE_SQL.split("'fn_ctc_").length - 1
  const STRATURI = ['fn_ctc_carte_creare_drept', 'fn_ctc_implicite_refuz', 'fn_ctc_carte_intentie_garda', 'fn_ctc_carte_intentie', 'fn_ctc_carte_creeaza', 'fn_ctc_checklist_completeaza']
  const inBaza = (await db.query(`SELECT proname::text AS f FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_%'`)).rows.map(r => r.f)
  const lipsa = [...STRAINE_SQL.matchAll(/'(fn_ctc_\w+)'/g)].map(m => m[1]).filter(f => !inBaza.includes(f))
  // scheletele nu aduc toate funcțiile fn_ctc_ ale producției (cele de dinaintea lanțului S0a); cele 6 ale straturilor 20270204b / 20270206a trebuie să fie în bază
  ok(eVeche(s0) && nStraine === 122 && STRATURI.every(f => inBaza.includes(f)) && lipsa.every(f => !STRATURI.includes(f)),
    `în bază (lanțul până la 20270206a): nicio fn_ctc_ în afara celor 122 străine (noi ${s0.noi}); cele 6 ale 20270204b / 20270206a prezente; ${inBaza.length} în bază, ${lipsa.length} din listă neaduse de schelete (${lipsa.join(', ')})`)
  const ap = await livreaza(db, MIG)
  ok(ap.ok, 'aplicarea pe baza goală' + (ap.ok ? '' : ': ' + ap.eroare))
  if (!ap.ok) { console.log(ap.note.slice(-5).join('\n')); process.exit(1) }
  const det = (await db.query(`SELECT p.oid::regprocedure::text AS fn, p.proname AS nume, jsonb_build_object(
      'tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text, 'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text,
      'proprietar', pg_get_userbyid(p.proowner)::text, 'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
      'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                 || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
      'corp_md5', md5(replace(p.prosrc, chr(13), ''))) AS d
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_ctc\\_%'
      AND (p.proname <> ALL (${STRAINE_SQL}) OR p.proname IN ('fn_ctc_registru_optiuni', 'fn_ctc_registru_serie_garda', 'fn_ctc_registru_emite', 'fn_ctc_registru_tipareste', 'fn_ctc_registru_versiune_noua', 'fn_ctc_registru_import_istoric'))
    ORDER BY p.proname`)).rows
  ok(det.length === N_NOI + 6, `${N_NOI} funcții noi + 6 înlocuite după aplicare (${det.length})`)
  const linie = r => `      ('${r.fn}', '${r.nume}', jsonb_build_object(${['tip', 'limbaj', 'definer', 'volatil', 'strict', 'leakproof', 'proprietar', 'config', 'intoarce', 'acl', 'corp_md5'].map(k => `'${k}', '${r.d[k].replace(/'/g, "''")}'`).join(', ')}))`
  const asteptatDet = det.map(linie).join(',\n')
  const DA = '      -- >>> DETALII 20270205a (generate de scripts/pglite/test_ctc_pvla_registru_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', DB = '\n      -- <<< DETALII 20270205a'
  if (process.argv.includes('--scrie-detalii')) {
    const SABR = citeste(F_SAB_REV), ia = SABR.indexOf(DA) + DA.length, ib = SABR.indexOf(DB)
    writeFileSync(join(ROOT, F_SAB_REV), SABR.slice(0, ia) + asteptatDet + SABR.slice(ib))
    execFileSync('node', [join(ROOT, F_GEN)], { cwd: ROOT, stdio: 'ignore' }); REV = citeste(F_REV); console.log('     (detaliile rescrise în șablonul revenirii; revenirea regenerată)')
  }
  ok(intre(REV, DA, DB) === asteptatDet, `blocul DETALII 20270205a din revenire = detaliul calculat al celor ${det.length} funcții`)
  const corpuriMig = Object.fromEntries([...MIG.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION public\.(fn_ctc_\w+)\(/gm)].map(m => [m[1], md5(corp(MIG.slice(m.index, MIG.indexOf('$f$;\n', m.index) + 4)))]))
  ok(det.every(r => corpuriMig[r.nume] === r.d.corp_md5), 'corpurile din bază = textul migrării')
  const re = await livreaza(db, MIG)
  ok(!re.ok && /reaplicare/.test(re.eroare), 'reaplicarea = refuz: ' + (re.eroare || 'APLICAT').slice(0, 100))
  await db.close()
}
if (process.argv.includes('--pana-la-1')) { console.log(`\nRULARE SCURTĂ (0–1): ${esec} picate, ${nrOk} trecute`); process.exit(esec ? 1 : 0) }

console.log('2. aplicarea pe o bază cu date; fluxul S4b cap-coadă (valorile așteptate din contract, scrise de mână); ambalajele S0b; anon')
{
  const db = await bazaNoua({ date: true })
  const s0 = await stare(db)
  // un document PVRC emis prin S0b înainte (nu PVLA): migrarea nu îl atinge; un PVLA viu prin S0b ar bloca migrarea (martor mai jos)
  const pvrc = await ca(db, 'EDITOR', `SELECT id, stare FROM public.fn_ctc_registru_emite('${cheie()}', 1, 'p2_pvrc_unitate', 1, NULL, NULL, false)`)
  ok(pvrc.rows?.[0]?.stare === 'ciorna', 'înainte: un PVRC ciornă prin S0b (' + JSON.stringify(r0(pvrc)) + ')')
  const blocat = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_registru_emite('${cheie()}', 1, 'p2_pvla', 1, NULL, NULL, false)`)
  const s0b = await stare(db)
  const refuzPvla = await livreaza(db, MIG)
  ok(!refuzPvla.ok && /documente PVLA vii in registru fara continut S4.*id=/.test(refuzPvla.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s0b), 'PREFLIGHT (d): un PVLA viu emis prin S0b = migrarea refuză cu lista (id / carte / stare), nimic schimbat')
  const anul = await ca(db, 'EDITOR', `SELECT stare FROM public.fn_ctc_registru_anuleaza('${cheie()}', ${blocat.rows[0].id}, 'ciorna de proba, fara continut S4')`)
  ok(anul.rows?.[0]?.stare === 'anulat', 'anularea PVLA-ului prin S0b (decizia owner-ului înaintea aplicării)')
  // fotografia datelor S0b ÎNAINTE de migrare (sursa independentă a comparației „identice”, nu o recitire de după)
  const sPre = await stare(db)
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^20270205a: 2 documente, 0 serii, 0 bife in registru \(neatinse\)/.test(n)), 'migrarea se aplică pe date (documentele S0b numărate sub lock)' + (a.ok ? '' : ': ' + a.eroare))
  const s1 = await stare(db)
  ok(eNoua(s1) && s1.documente === sPre.documente && s1.serii === sPre.serii && sPre.documente.startsWith('2:')
    && /serie_id IS NULL\) AND \(numar_tiparit IS NULL\)/.test(s1.forma_ck), `după: cele ${N_NOI} de funcții noi, 13 tabele, documentele / seriile S0b identice cu fotografia de DINAINTE, CHECK-ul formei relaxat`)
  // dry-run-ul de pe clonă (dacă există): imediat după aplicare, ca pe clonă (tabelele S4b goale); fixturile lui proprii, ROLLBACK la final → starea identică
  if (DRY) {
    const note = []
    let eroare = null
    try { await db.exec(DRY, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
    const lipsa = ['t_drept OK', 't_flux OK', 't_pachet OK', 't_corectura OK', 't_import OK', 't_serie OK', 't_ambalaje OK', 't_in_timpul OK', 'TOTUL OK'].filter(t => !note.some(n => n.startsWith('DRY 20270205a ' + t)))
    const sD = await stare(db)
    const ramas = (await db.query(`SELECT (SELECT count(*) FROM public.ctc_pvla) + (SELECT count(*) FROM public.ctc_pvla_registru_intentii) + (SELECT count(*) FROM public.ctc_carte_semnatari_externi) + (SELECT count(*) FROM auth.users WHERE id::text LIKE 'f0000000-%')
      + (SELECT count(*) FROM public.izo_dosar_importuri WHERE import_id LIKE 'dry-%') + (SELECT count(*) FROM public.izo_suduri WHERE nr = 9001) AS n`)).rows[0].n
    ok(!eroare && lipsa.length === 0 && JSON.stringify(sD) === JSON.stringify(s1) && Number(ramas) === 0,
      `dry-run: blocurile OK, ROLLBACK, nimic rămas (${ramas} rânduri S4b / conturi de probă)${eroare ? ': ' + eroare : ''}${lipsa.length ? ' lipsă: ' + lipsa.join(', ') : ''}`)
  }
  // ambalajele S0b: PVLA = 23514 din fila PVLA; PVRC = comportament neschimbat (tipărirea ciornei PVRC alocă numărul 1 pe seria comună)
  const w1 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_registru_emite('${cheie()}', 1, 'p2_pvla', 1, NULL, NULL, false)`)
  const w1b = await ca(db, 'EDITOR', `SELECT id, stare FROM public.fn_ctc_registru_emite('${cheie()}', 1, 'p2_pvrc_unitate', 1, NULL, NULL, false)`)
  ok(w1.code === '23514' && /fila PVLA/.test(w1.message) && r0(w1b)?.stare === 'ciorna', `ambalaje (d): PVLA prin S0b = 23514 „din fila PVLA”; PVRC prin S0b = ca azi (ciornă emisă) (${w1.code} / ${JSON.stringify(r0(w1b))})`)
  const sA = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_registru_serie_istorica('${cheie()}', 1, 'conducta', 'A', 'seria istorica A, PV-urile de pe hartie')`)
  const serieA = r0(sA)?.id
  const w3 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_registru_import_istoric('${cheie()}', ${serieA}, 'p2_pvla', 1, NULL, '600A', '600A')`)
  ok(serieA && w3.code === '23514' && /fila PVLA/.test(w3.message), 'ambalaj (d): seria istorică A creată prin S0b; importul istoric al unui PVLA prin S0b = 23514 „din fila PVLA”' + (sA.rows ? '' : ': ' + sA.code + ' ' + sA.message))
  // semnatarii externi: dirigintele pe conductă; numele fără prenume = 22023; contul restrâns la B pe cartea A = 42501 (același mesaj ca id inexistent)
  const e1 = await ca(db, 'EDITOR', `SELECT id, stare FROM public.fn_ctc_pvla_semnatar_extern_adauga('${cheie()}', 1, 'diriginte', 'conducta', 'DIRIGINTE UNU', DATE '2025-01-01', NULL, 'contract supervizare')`)
  const e2 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_semnatar_extern_adauga('${cheie()}', 1, 'proiectant', 'conducta', 'PROIECTANT', DATE '2025-01-01', NULL, 'x')`)
  const e3 = await ca(db, 'RESTRANS', `SELECT id FROM public.fn_ctc_pvla_semnatar_extern_adauga('${cheie()}', 1, 'diriginte', 'conducta', 'ALT NUME', DATE '2025-01-01', NULL, 'x')`)
  const e4 = await ca(db, 'RESTRANS', `SELECT id FROM public.fn_ctc_pvla_semnatar_extern_adauga('${cheie()}', 999, 'diriginte', 'conducta', 'ALT NUME', DATE '2025-01-01', NULL, 'x')`)
  ok(e1.rows?.[0]?.stare === 'activa' && e2.code === '22023' && e3.code === '42501' && e3.message === e4.message, `semnatari externi: dirigintele adăugat; nume fără prenume = 22023; contul restrâns = 42501 fără oracol (${e2.code} / ${e3.code})`)
  // șablonul D12: CTC propune, RTE confirmă, MP aprobă; al doilea propus pe aceeași variantă = 23505
  const sb1 = await ca(db, 'CTCU', `SELECT id, stare, versiune FROM public.fn_ctc_pvla_sablon_propune('${cheie()}', 1, 'sabloane/pvla/1/v1.docx', '${'a'.repeat(64)}', false, 'formularul real, 4 roluri')`)
  const sb1b = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_sablon_propune('${cheie()}', 1, 'sabloane/pvla/1/v1b.docx', '${'b'.repeat(64)}', false, 'alt fisier')`)
  const sb2 = await ca(db, 'EDITOR', `SELECT stare FROM public.fn_ctc_pvla_sablon_decide('${cheie()}', ${sb1.rows?.[0]?.id}, 'propus', 'aproba', NULL)`)
  const sb3 = await ca(db, 'RTEU', `SELECT stare FROM public.fn_ctc_pvla_sablon_decide('${cheie()}', ${sb1.rows?.[0]?.id}, 'propus', 'confirma_rte', NULL)`)
  const sb4 = await ca(db, 'EDITOR', `SELECT stare FROM public.fn_ctc_pvla_sablon_decide('${cheie()}', ${sb1.rows?.[0]?.id}, 'aprobat_ctc_rte', 'aproba', NULL)`)
  ok(sb1.rows?.[0]?.stare === 'propus' && sb1b.code === '23505' && sb2.code === '23514' && sb3.rows?.[0]?.stare === 'aprobat_ctc_rte' && sb4.rows?.[0]?.stare === 'aprobat',
    `șablonul D12: propus → (MP sărit = 23514) → RTE confirmă → MP aprobă (${JSON.stringify([r0(sb1)?.stare, sb1b.code, sb2.code, r0(sb3)?.stare, r0(sb4)?.stare])})`)
  // ciorna: LANSARE pe fir curent, sector 1180–1992 în T1 (0–12500), suduri din proiectul A
  const CIORNA = (de, pana) => JSON.stringify({ unitate_id: 1, lant: 'fir_curent', faza_cod: 'LANSARE', obiect: 'conducta', data_inceput: '2026-05-14', data_sfarsit: '2026-05-14',
    localizare: { tip: 'interval', segmente: [{ de_la_m: de, pana_la_m: pana }] }, cantitati: { L_m: pana - de }, teava: { dn: 600, de_mm: 610, grosimi_mm: [7.1, 8.8], marca: 'L360NE' },
    planse: ['Schema de montaj T1'], proiect_nr: 'P-1/2026', proiectant_participare: 'nu_se_aplica', suduri: [{ sudura_id: 1, remediere: 0, identificator: 'T1S1' }, { sudura_id: 2, remediere: 1, identificator: 'T1S2R' }] })
  const c1 = await ca(db, 'EDITOR', `SELECT id, stare, versiune FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, NULL, NULL, '${CIORNA(1180, 1992)}'::jsonb)`)
  ok(c1.rows?.[0]?.stare === 'ciorna' && c1.rows[0].versiune === 1 && (await db.query(`SELECT count(*)::int AS n FROM public.ctc_pvla_suduri WHERE pvla_id = ${c1.rows?.[0]?.id}`)).rows[0].n === 2,
    'ciorna LANSARE creată cu 2 suduri (antet + linii într-un RPC)' + (c1.rows ? '' : ': ' + c1.code + ' ' + c1.message))
  const pv1 = c1.rows[0].id
  // sudura altui proiect = 42501 generic; cheie străină în p_date = 22023; CAS greșit = 40001
  const c2 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${pv1}, 1, '{"suduri": [{"sudura_id": 3, "remediere": 0, "identificator": "X"}]}'::jsonb)`)
  const c3 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${pv1}, 1, '{"camp_strain": 1}'::jsonb)`)
  const c4 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${pv1}, 7, '{"observatii": "x"}'::jsonb)`)
  ok(c2.code === '42501' && c3.code === '22023' && c4.code === '40001', `ciorna: sudura altui proiect = 42501, cheie străină = 22023, CAS greșit = 40001 (${c2.code} / ${c3.code} / ${c4.code})`)
  // verificarea: EDITOR (nu e CTC titular) = 42501; CTCU = verificat, semnatarii aleși (ctc / șef de șantier / rte din surse, dirigintele extern), textul redat
  const v0 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_verifica('${cheie()}', ${pv1}, 1)`)
  const v1 = await ca(db, 'CTCU', `SELECT stare, versiune, amprenta, titlu, concluzie, se_poate_trece_la, semnatari_fotografie AS f, text_id, sablon_id, reguli_id FROM public.fn_ctc_pvla_verifica('${cheie()}', ${pv1}, 1)`)
  const f = r0(v1)?.f
  ok(v0.code === '42501' && r0(v1)?.stare === 'verificata' && r0(v1).titlu === 'lansare țeavă Dn600 (610 x 7.1 și 8.8 mm, L360NE), L = 812 m – TRONSON T1'
    && f?.ctc?.nume_complet === 'CTC DOI' && f?.sef_santier?.nume_complet === 'SEF SANTIER UNU' && f?.rte?.nume_complet === 'RTE UNU' && f?.rte?.hr_decizie_id === 1 && f?.diriginte?.semnatar_extern_id === r0(e1).id
    && f?.diriginte?.prenume === 'UNU' && !f?.proiectant && r0(v1).text_id && r0(v1).sablon_id === r0(sb1).id && r0(v1).reguli_id,
    'verificat de CTC: EDITOR = 42501; CTCU = verificat, titlul redat din textul aprobat, semnatarii din surse la data PV-ului (ctc / șef / rte / diriginte extern), textul / șablonul / regulile fixate'
    + (v1.rows ? '' : ': ' + v1.code + ' ' + v1.message))
  // tipărirea înaintea pornirii seriei = 23514 (regula „continuă seria istorică”); pornirea: CTC titular, ≥ max istoric; apoi 721A
  const t0 = await ca(db, 'EDITOR', `SELECT public.fn_ctc_pvla_tipareste('${cheie()}', ${pv1})`)
  const p0 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_serie_pornire('${cheie()}', 1, 'conducta', ${serieA}, 720, 'cifre_A', 'ultimul numar pe hartie, confirmat')`)
  const p1 = await ca(db, 'CTCU', `SELECT id, ultimul_pe_hartie, sufix_tiparit FROM public.fn_ctc_pvla_serie_pornire('${cheie()}', 1, 'conducta', ${serieA}, 720, 'cifre_A', 'ultimul numar pe hartie, confirmat')`)
  const p2 = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_serie_pornire('${cheie()}', 1, 'conducta', ${serieA}, 800, 'cifre_A', 'inca o data')`)
  ok(t0.code === '23514' && /pornirea seriei/.test(t0.message) && p0.code === '42501' && r0(p1)?.ultimul_pe_hartie === 720 && r0(p1).sufix_tiparit === 'A' && p2.code === '23505'
    && (await db.query(`SELECT ultimul_numar FROM public.ctc_registru_serii WHERE carte_id = 1 AND cheie = 'comuna'`)).rows[0].ultimul_numar === 720,
    `pornirea seriei „A” (b): tipărirea înainte = 23514; EDITOR = 42501; CTCU pornește de la 720 (contorul sare o dată 0 → 720); a doua pornire = 23505 (${t0.code} / ${p0.code} / ${JSON.stringify(r0(p1))} / ${p2.code})`)
  const t1 = await ca(db, 'EDITOR', `SELECT public.fn_ctc_pvla_tipareste('${cheie()}', ${pv1}) AS m`)
  const m1 = r0(t1)?.m
  ok(m1?.numar_afisat === '721A' && m1.numar === 721 && m1.campuri?.nr?.text === '721A' && m1.campuri?.identificare?.text === 'între km1+180 – km1+992' && m1.campuri?.data?.text === '14.05.2026'
    && m1.campuri?.planse?.text === 'Schema de montaj T1' && m1.campuri?.dispozitie_nr?.text === '-' && m1.semnatari?.rte?.nume === 'RTE' && m1.semnatari?.rte?.prenume === 'UNU' && m1.semnatari?.proiectant?.participare === 'nu_se_aplica'
    && (await db.query(`SELECT d.stare, d.numar, d.roluri_cerute, p.stare AS ps FROM public.ctc_pvla p JOIN public.ctc_registru_documente d ON d.id = p.document_id WHERE p.id = ${pv1}`)).rows[0].numar === 721,
    'tipărirea: documentul S0b 721A (seria „A” continuată), manifestul cu rubricile redate și semnatarii, PV-ul tipărit' + (t1.rows ? '' : ': ' + t1.code + ' ' + t1.message))
  const t1r = await ca(db, 'EDITOR', `SELECT public.fn_ctc_pvla_tipareste('${(await db.query(`SELECT cheie FROM public.ctc_pvla_registru_intentii WHERE operatie = 'tipareste'`)).rows[0].cheie}', ${pv1}) AS m`)
  ok(JSON.stringify(r0(t1r)?.m) === JSON.stringify(m1), 'reîncercarea tipăririi (aceeași cheie) = același manifest, fără alt număr')
  // PV-ul tipărit e înghețat: editarea = 23514 (garda), nu 40001
  const c5 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${pv1}, 4, '{"observatii": "x"}'::jsonb)`)
  ok(c5.code === '23514', `PV-ul tipărit e înghețat (${c5.code})`)
  // pachetul zilei: două ciorne LANSARE (sectoare diferite), verificate, tipărite împreună → 722A, 723A, în ordinea (fază, id); tipărirea singură a unui PV din pachet = 23514
  const k1 = await ca(db, 'EDITOR', `SELECT id, versiune FROM public.fn_ctc_pvla_pachet_creeaza('${cheie()}', 1, 1, DATE '2026-05-15', 'km2–km4')`)
  const d1 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, NULL, NULL, '${CIORNA(2000, 3000)}'::jsonb)`)
  const d2 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, NULL, NULL, '${CIORNA(3000, 4000)}'::jsonb)`)
  const m1a = await ca(db, 'EDITOR', `SELECT pachet_id, versiune FROM public.fn_ctc_pvla_pachet_membru('${cheie()}', ${r0(d1)?.id}, 1, ${r0(k1)?.id})`)
  const m2a = await ca(db, 'EDITOR', `SELECT pachet_id, versiune FROM public.fn_ctc_pvla_pachet_membru('${cheie()}', ${r0(d2)?.id}, 1, ${r0(k1)?.id})`)
  const kt0 = await ca(db, 'EDITOR', `SELECT public.fn_ctc_pvla_pachet_tipareste('${cheie()}', ${r0(k1)?.id})`)
  const vd1 = await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(d1)?.id}, 2)`)
  const vd2 = await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(d2)?.id}, 2)`)
  const ts = await ca(db, 'EDITOR', `SELECT public.fn_ctc_pvla_tipareste('${cheie()}', ${r0(d1)?.id})`)
  const kt = await ca(db, 'EDITOR', `SELECT public.fn_ctc_pvla_pachet_tipareste('${cheie()}', ${r0(k1)?.id}) AS m`)
  const km = r0(kt)?.m
  ok(r0(m1a)?.pachet_id === r0(k1)?.id && kt0.code === '23514' && /verificate/.test(kt0.message) && r0(vd1)?.stare === 'verificata' && r0(vd2)?.stare === 'verificata' && ts.code === '23514'
    && km?.pvuri?.length === 2 && km.pvuri[0].numar_afisat === '722A' && km.pvuri[1].numar_afisat === '723A' && km.pvuri[0].pvla_id === r0(d1).id
    && (await db.query(`SELECT stare FROM public.ctc_pvla_pachete WHERE id = ${r0(k1)?.id}`)).rows[0].stare === 'tiparit',
    `pachetul zilei: neverificat = 23514; PV din pachet singur = 23514; tipărit împreună → 722A, 723A în ordinea (fază, id) (${kt0.code} / ${ts.code} / ${JSON.stringify(km?.pvuri?.map(x => x.numar_afisat))})` + (kt.rows ? '' : ': ' + kt.code + ' ' + kt.message))
  // seria comună S0-1: PVRC-ul emis prin S0b primește numărul următor pe aceeași serie (724A), după PVLA-uri — ambalajul nu schimbă comportamentul S0b
  const w2 = await ca(db, 'EDITOR', `SELECT numar, stare, public.fn_ctc_registru_numar_afisat(serie_id, numar) AS afisat FROM public.fn_ctc_registru_tipareste('${cheie()}', ${pvrc.rows[0].id})`)
  ok(r0(w2)?.numar === 724 && r0(w2).afisat === '724A' && r0(w2).stare === 'tiparit', `PVRC tipărit prin S0b după PVLA-uri = 724A pe seria comună (${JSON.stringify(r0(w2))})`)
  // corectura D13: ciornă de corecție pe documentul 721A; identitatea înghețată (23514); cantitatea corectată; verificat; tipărit = versiunea 2, vechea anulată, numărul păstrat
  const doc1 = (await db.query(`SELECT document_id FROM public.ctc_pvla WHERE id = ${pv1}`)).rows[0].document_id
  const x1 = await ca(db, 'EDITOR', `SELECT id, corecteaza_document_id, profil_validare, versiune FROM public.fn_ctc_pvla_corectura_deschide('${cheie()}', ${doc1}, 'continut', 'lungimea tiparita gresit')`)
  const x1b = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_corectura_deschide('${cheie()}', ${doc1}, 'continut', 'inca una')`)
  const x2 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${r0(x1)?.id}, 1, '{"faza_cod": "CULOAR"}'::jsonb)`)
  const x3 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${r0(x1)?.id}, 1, '{"localizare": {"tip": "interval", "segmente": [{"de_la_m": 5000, "pana_la_m": 6000}]}, "tip_corectie": "rectificare_transcriere", "dovada": "jurnal"}'::jsonb)`)
  const x4 = await ca(db, 'EDITOR', `SELECT id, versiune FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${r0(x1)?.id}, 1, '{"cantitati": {"L_m": 810}}'::jsonb)`)
  const x5 = await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(x1)?.id}, 2)`)
  const x6 = await ca(db, 'EDITOR', `SELECT public.fn_ctc_pvla_tipareste('${cheie()}', ${r0(x1)?.id}) AS m`)
  const dv = (await db.query(`SELECT id, stare, versiune, numar, roluri_cerute, document_uid FROM public.ctc_registru_documente WHERE document_uid = (SELECT document_uid FROM public.ctc_registru_documente WHERE id = ${doc1}) ORDER BY versiune`)).rows
  ok(r0(x1)?.corecteaza_document_id === doc1 && r0(x1).profil_validare === 'emitere' && x1b.code === '23505' && x2.code === '23514' && x3.code === '23514' && /disjunct|altă lucrare/.test(x3.message) && r0(x4)?.versiune === 2
    && r0(x5)?.stare === 'verificata' && r0(x6)?.m?.versiune === 2 && r0(x6).m.numar_afisat === '721A' && dv.length === 2 && dv[0].stare === 'anulat' && dv[1].stare === 'tiparit' && dv[1].numar === 721,
    `corectura D13: o corecție vie pe document (23505); faza = înghețată (23514); sector disjunct = 23514; cantitatea corectată → verificat → versiunea 2 cu același număr, vechea anulată (${JSON.stringify([x1b.code, x2.code, x3.code, r0(x6)?.m?.versiune])})` + (x6.rows ? '' : ': ' + x6.code + ' ' + x6.message))
  // interpretarea pe actul nou (versiunea 2): sector în interiorul km-ilor actului = ok; în afara = 23514 (contradicție → corectură); a doua = versiune nouă cu CAS
  const i1 = await ca(db, 'CTCU', `SELECT id, versiune, stare FROM public.fn_ctc_pvla_interpretare_confirma('${cheie()}', ${dv[1].id}, 'sector', '{"segmente": [{"de_la_m": 1200, "pana_la_m": 1900}]}', 'jurnal_santier', 'jurnal 14.05.2026', 'sectorul real', NULL)`)
  const i2 = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_interpretare_confirma('${cheie()}', ${dv[1].id}, 'sector', '{"segmente": [{"de_la_m": 100, "pana_la_m": 500}]}', 'jurnal_santier', 'x', 'x', 1)`)
  const i3 = await ca(db, 'CTCU', `SELECT id, versiune FROM public.fn_ctc_pvla_interpretare_confirma('${cheie()}', ${dv[1].id}, 'sector', '{"segmente": [{"de_la_m": 1180, "pana_la_m": 1992}]}', 'pachet_lansare', 'pachetul 7', 'tot sectorul', 1)`)
  const i4 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_interpretare_confirma('${cheie()}', ${dv[1].id}, 'suduri', '{"suduri": [{"sudura_id": 1}]}', 'schema_S1', 'x', 'x', NULL)`)
  ok(r0(i1)?.versiune === 1 && i2.code === '23514' && r0(i3)?.versiune === 2 && i4.code === '42501'
    && (await db.query(`SELECT stare FROM public.ctc_pvla_interpretari WHERE id = ${r0(i1)?.id}`)).rows[0].stare === 'inlocuita', `interpretări: v1 activă → contradicția cu actul = 23514 → v2 (v1 înlocuită); EDITOR (nu CTC titular) = 42501 (${i2.code} / ${i4.code})`)
  // anexa BM: faza LANSARE nu cere BM = 23514
  await db.exec(`INSERT INTO public.ctc_documente_carte (carte_id, categorie, denumire_document, ordine, sursa, fisier_bucket, fisier_path) VALUES (1, 'bm', 'BM rugozitate 1', 1, 'upload', 'ctc-documente', 'c/1/bm1.pdf')`)
  const bmId = (await db.query(`SELECT max(id) AS id FROM public.ctc_documente_carte`)).rows[0].id
  const an1 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_anexa_leaga('${cheie()}', ${pv1}, ${bmId}, 'rugozitate', 'bm')`)
  ok(an1.code === '23514' && /nu cere BM/.test(an1.message), `anexa BM pe o fază fără BM = 23514 (${an1.code})`)
  // importul istoric (a) + (c): sursa „la SL” cu 2 ancore; una fără număr, una cu 635A; promovate (CTC titular) → documente import_istoric + PV-uri tipărite; dublura = refuz fără referință promovată; reconcilierea
  const su = await ca(db, 'EDITOR', `SELECT id, stare FROM public.fn_ctc_pvla_import_sursa('${cheie()}', 1, 'Procese verbale la SL - T1.docx', '${'c'.repeat(64)}', 'la_sl', 2)`)
  const su2 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_import_sursa('${cheie()}', 1, 'alt nume.docx', '${'c'.repeat(64)}', 'la_sl', 2)`)
  const RAND = (n, valori) => `SELECT id, stare, cheie_semantica FROM public.fn_ctc_pvla_import_rand('${cheie()}', ${r0(su)?.id}, 'p${n}#${n}', '{"faza": "culoar de lucru TRONSON 1", "nr": "${n === 1 ? '' : 'Nr. 635A'}", "concluzii": "S-a decopertat."}', '${JSON.stringify({ nr_crt: n, faza_cod: 'CULOAR', unitate_id: 1, ...valori })}', '["km in afara tronsonului"]')`
  const ra = await ca(db, 'EDITOR', RAND(1, { data_inceput: '2025-07-17', proiectant_participare: 'a_participat' }))
  const rb = await ca(db, 'EDITOR', RAND(2, { numar_tiparit: '635A', numar_canonic: '635A', lant: 'fir_curent', obiect: 'conducta' }))
  const dec1 = await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_import_decide('${cheie()}', ${r0(ra)?.id}, 1, 'confirmat', NULL, NULL, NULL)`)
  const dec2 = await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_import_decide('${cheie()}', ${r0(rb)?.id}, 1, 'dublura_identica', NULL, ${r0(ra)?.id}, NULL)`)
  const dec3 = await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_import_decide('${cheie()}', ${r0(rb)?.id}, 1, 'confirmat', NULL, NULL, NULL)`)
  const pr1 = await ca(db, 'CTCU', `SELECT id, stare, origine, document_id, data_inceput, lant FROM public.fn_ctc_pvla_import_promoveaza('${cheie()}', ${r0(ra)?.id}, 2, NULL, NULL)`)
  const pr2x = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_import_promoveaza('${cheie()}', ${r0(rb)?.id}, 2, NULL, NULL)`)
  const pr2 = await ca(db, 'CTCU', `SELECT id, document_id FROM public.fn_ctc_pvla_import_promoveaza('${cheie()}', ${r0(rb)?.id}, 2, ${serieA}, 'cifre_A')`)
  const di = (await db.query(`SELECT d.origine, d.serie_id, d.numar_tiparit, d.numar_canonic, d.roluri_cerute, d.stare FROM public.ctc_registru_documente d WHERE d.id IN (${r0(pr1)?.document_id || 0}, ${r0(pr2)?.document_id || 0}) ORDER BY d.id`)).rows
  ok(r0(su)?.stare === 'incompleta' && r0(su2)?.id === r0(su)?.id && r0(ra)?.stare === 'citit' && r0(dec1)?.stare === 'confirmat' && dec2.code === '23514' && r0(dec3)?.stare === 'confirmat'
    && r0(pr1)?.stare === 'tiparita' && r0(pr1).origine === 'import_istoric' && r0(pr1).lant === null && new Date(r0(pr1).data_inceput).toISOString().startsWith('2025-07-17') && pr2x.code === '23514'
    && di.length === 2 && di[0].serie_id === null && di[0].numar_tiparit === null && di[0].roluri_cerute.includes('proiectant') && di[1].numar_canonic === '635A' && di[1].serie_id === serieA && !di[1].roluri_cerute.includes('proiectant'),
    'importul istoric: sursa refolosită (același sha256); ancora fără număr → document FĂRĂ serie / număr (a) cu proiectantul ca rol (c); ancora cu 635A pe seria A (componenta 635 ≤ 720); dublura fără referință promovată = 23514; promovarea cu număr fără serie = 23514'
    + ` (${JSON.stringify([r0(su)?.stare, r0(ra)?.stare || ra.code, r0(dec1)?.stare || dec1.code, dec2.code, r0(pr1)?.stare || pr1.code, pr2x.code, di.map(d => [d.serie_id, d.numar_canonic, d.roluri_cerute.includes('proiectant')])])})`)
  const rec0 = await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_import_reconciliaza('${cheie()}', ${r0(su)?.id}, NULL)`)
  ok(r0(rec0)?.stare === 'reconciliata', 'reconcilierea „la SL”: 2 ancore = numitorul 2, toate promovate → reconciliată' + (rec0.rows ? '' : ': ' + rec0.code + ' ' + rec0.message))
  // import după pornire cu număr peste ultimul de pe hârtie (725A) = 23514 (trigger-ul coliziunii)
  const su3 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_import_sursa('${cheie()}', 1, 'T2.docx', '${'d'.repeat(64)}', 'la_sl', 1)`)
  const rc = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_import_rand('${cheie()}', ${r0(su3)?.id}, 'p1#1', '{"faza": "x"}', '${JSON.stringify({ nr_crt: 1, faza_cod: 'CULOAR', unitate_id: 1, numar_tiparit: '725A', numar_canonic: '725A' })}', '[]')`)
  await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_import_decide('${cheie()}', ${r0(rc)?.id}, 1, 'confirmat', NULL, NULL, NULL)`)
  const prc = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_import_promoveaza('${cheie()}', ${r0(rc)?.id}, 2, ${serieA}, 'cifre_A')`)
  ok(prc.code === '23514' && /ultimul număr de pe hârtie/.test(prc.message), `coliziunea (b): un act istoric 725A după pornirea de la 720 = 23514 (${prc.code})`)
  // bifa externă pe documentul 721A v2 (S0b) + asocierea cu dirigintele (CTC titular); altă bifă pe același rol = index unic S0b
  const bf = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_registru_bifa('${cheie()}', ${dv[1].id}, 'diriginte', NULL, 'DIRIGINTE UNU', DATE '2026-05-16')`)
  const as1 = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_bifa_externa_asociaza('${cheie()}', ${r0(bf)?.id}, ${r0(e1).id}, 'semnatura de pe scan')`)
  const as2 = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_bifa_externa_asociaza('${cheie()}', ${r0(bf)?.id}, ${r0(e1).id}, 'inca o data')`)
  ok(r0(as1)?.id && as2.code === '23505', `asocierea bifei externe: o dată (a doua = 23505) (${as2.code})` + (as1.rows ? '' : ': ' + as1.code + ' ' + as1.message))
  // artefactul: pe pachetul tipărit, idempotent pe sha256; paginile acoperă TOATE PV-urile manifestului cu acel șablon (doar d1 = 23514); șablon diferit de manifest = 23514
  const ar0 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_artefact_inregistreaza('${cheie()}', NULL, ${r0(k1).id}, 'pvla/1/partial-${r0(k1).id}.docx', '${'e'.repeat(64)}', 'pvla-docx-v1', ${r0(sb1).id}, '${'a'.repeat(64)}', '[{"pvla_id": ${r0(d1).id}, "pagina": 1}]')`)
  const ar1 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_artefact_inregistreaza('${cheie()}', NULL, ${r0(k1).id}, 'pvla/1/pachet-${r0(k1).id}.docx', '${'e'.repeat(64)}', 'pvla-docx-v1', ${r0(sb1).id}, '${'a'.repeat(64)}', '[{"pvla_id": ${r0(d1).id}, "pagina": 1}, {"pvla_id": ${r0(d2).id}, "pagina": 2}]')`)
  const ar2 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_artefact_inregistreaza('${cheie()}', NULL, ${r0(k1).id}, 'pvla/1/pachet-${r0(k1).id}.docx', '${'e'.repeat(64)}', 'pvla-docx-v1', ${r0(sb1).id}, '${'a'.repeat(64)}', '[{"pvla_id": ${r0(d1).id}, "pagina": 1}, {"pvla_id": ${r0(d2).id}, "pagina": 2}]')`)
  const ar3 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_artefact_inregistreaza('${cheie()}', NULL, ${r0(k1).id}, 'pvla/1/alt.docx', '${'f'.repeat(64)}', 'pvla-docx-v1', ${r0(sb1).id}, '${'b'.repeat(64)}', '[{"pvla_id": ${r0(d1).id}, "pagina": 1}, {"pvla_id": ${r0(d2).id}, "pagina": 2}]')`)
  ok(ar0.code === '23514' && /acopere exact/.test(ar0.message) && r0(ar1)?.id && r0(ar2)?.id === r0(ar1)?.id && ar3.code === '23514',
    `artefactul: paginile doar pe d1 = 23514 (acoperirea); înregistrat cu d1 + d2; același sha256 = același rând; șablon diferit de manifest = 23514 (${ar0.code} / ${ar3.code})` + (ar1.rows ? '' : ': ' + ar1.code + ' ' + ar1.message))
  // ── runda 1 Jakarinos (constatările 1–12), probele reparațiilor ──
  // (1) subtraversarea altei cărți / inexistentă la ciornă = 42501 generic (același mesaj ca accesul refuzat), nimic scris
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${U.RESTRANS}', false);
    INSERT INTO public.ctc_subtraversari (carte_id, categorie, cod, denumire, tip, metoda, executie, creat_de, actualizat_de)
    VALUES (2, 'TD', 'TD1', 'Drum B', 'tub_protectie', 'foraj_orizontal', 'executat', '${U.RESTRANS}', '${U.RESTRANS}');
    SELECT set_config('request.jwt.claim.sub', '', false)`)
  const subB = (await db.query(`SELECT id FROM public.ctc_subtraversari WHERE carte_id = 2 ORDER BY id DESC LIMIT 1`)).rows[0].id
  const nPv0 = (await db.query(`SELECT count(*)::int AS n FROM public.ctc_pvla`)).rows[0].n
  const f1a = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, NULL, NULL, '${CIORNA(4000, 4100)}'::jsonb || '{"subtraversare_id": ${subB}}'::jsonb)`)
  const f1b = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, NULL, NULL, '${CIORNA(4000, 4100)}'::jsonb || '{"subtraversare_id": 999999}'::jsonb)`)
  ok(f1a.code === '42501' && f1b.code === '42501' && f1a.message === e4.message && f1b.message === e4.message && (await db.query(`SELECT count(*)::int AS n FROM public.ctc_pvla`)).rows[0].n === nPv0,
    `(1) subtraversarea altei cărți / inexistentă la ciornă = 42501 generic, fără oracol de existență, nimic scris (${f1a.code} / ${f1b.code})`)
  // (8) JSON null pe câmpurile opționale = NULL SQL (câmp șters), nu 'null'::jsonb; un scalar în locul obiectului / listei = 22023
  const f8a = await ca(db, 'EDITOR', `SELECT id, teava, dispozitie_santier, anunt FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, NULL, NULL, '${CIORNA(4000, 4100)}'::jsonb || '{"teava": null, "dispozitie_santier": null, "anunt": null}'::jsonb)`)
  const f8b = await ca(db, 'EDITOR', `SELECT id, localizare, cantitati, versiune FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${r0(f8a)?.id}, 1, '{"localizare": null, "cantitati": null}'::jsonb)`)
  const f8c = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${r0(f8a)?.id}, 2, '{"teava": 7}'::jsonb)`)
  const f8d = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${r0(f8a)?.id}, 2, '{"planse": "x"}'::jsonb)`)
  ok(r0(f8a)?.id && r0(f8a).teava === null && r0(f8a).dispozitie_santier === null && r0(f8a).anunt === null && r0(f8b)?.localizare === null && JSON.stringify(r0(f8b)?.cantitati) === '{}' && f8c.code === '22023' && f8d.code === '22023',
    `(8) JSON null = NULL SQL la creare (teava / dispoziție / anunț) și la editare (localizare; cantități = {}); scalar în loc de obiect / listă = 22023 (${f8c.code} / ${f8d.code})` + (f8a.rows ? '' : ': ' + f8a.code + ' ' + f8a.message))
  // (5) un segment gol {} = 22023 la verificare (nu omis din textul tipărit); (6) grosimile 10 / 20 se redau „10 și 20”, nu „1 și 2”
  const f5 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, NULL, NULL, '${JSON.stringify({ ...JSON.parse(CIORNA(4200, 4300)), localizare: { tip: 'interval', segmente: [{ de_la_m: 4200, pana_la_m: 4300 }, {}] } })}'::jsonb)`)
  const f5v = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(f5)?.id}, 1)`)
  const f6 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, NULL, NULL, '${JSON.stringify({ ...JSON.parse(CIORNA(4300, 4800)), teava: { dn: 600, de_mm: 610, grosimi_mm: [10, 20], marca: 'L360NE' } })}'::jsonb)`)
  const f6v = await ca(db, 'CTCU', `SELECT titlu FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(f6)?.id}, 1)`)
  ok(r0(f5)?.id && f5v.code === '22023' && /segmentul de km/.test(f5v.message) && r0(f6v)?.titlu === 'lansare țeavă Dn600 (610 x 10 și 20 mm, L360NE), L = 500 m – TRONSON T1',
    `(5) segmentul gol {} = 22023 la verificare; (6) grosimile 10 / 20 redate întregi (${f5v.code} / ${JSON.stringify(r0(f6v)?.titlu || f6v.message)})`)
  // (7) pachet cu DOUĂ variante de șablon (IZOLARE_SUDURI cu proiectant + LANSARE fără): două artefacte, fiecare pe subsetul lui; un fișier pe un subset greșit = 23514
  const ePr = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_semnatar_extern_adauga('${cheie()}', 1, 'proiectant', 'conducta', 'PROIECTANT UNU', DATE '2025-01-01', NULL, 'contract proiectare')`)
  const sbP = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_sablon_propune('${cheie()}', 1, 'sabloane/pvla/1/v1p.docx', '${'9'.repeat(64)}', true, 'varianta cu proiectant')`)
  await ca(db, 'RTEU', `SELECT stare FROM public.fn_ctc_pvla_sablon_decide('${cheie()}', ${r0(sbP)?.id}, 'propus', 'confirma_rte', NULL)`)
  const sbPa = await ca(db, 'EDITOR', `SELECT stare FROM public.fn_ctc_pvla_sablon_decide('${cheie()}', ${r0(sbP)?.id}, 'aprobat_ctc_rte', 'aproba', NULL)`)
  const txI = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_text_propune('${cheie()}', 1, 'fir_curent', 'IZOLARE_SUDURI', 'conducta', 'izolare porțiuni de conductă din zona sudurilor – {N_suduri} buc. – TRONSON {tronson}', 'Lucrările de izolare s-au executat manual.', 'verificarea izolației', 'propunere')`)
  await ca(db, 'RTEU', `SELECT id FROM public.fn_ctc_pvla_text_decide('${cheie()}', ${r0(txI)?.id}, 'propus', 'confirma_rte', NULL)`)
  const txIa = await ca(db, 'EDITOR', `SELECT stare FROM public.fn_ctc_pvla_text_decide('${cheie()}', ${r0(txI)?.id}, 'aprobat_ctc_rte', 'aproba', NULL)`)
  const k2 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_pachet_creeaza('${cheie()}', 1, 1, DATE '2026-05-16', 'km5–km6')`)
  const g1 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, NULL, NULL, '${CIORNA(5000, 5500)}'::jsonb)`)
  const g2 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, NULL, NULL, '${JSON.stringify({ ...JSON.parse(CIORNA(5500, 6000)), faza_cod: 'IZOLARE_SUDURI', cantitati: { N_suduri: 2 }, proiectant_participare: 'a_participat' })}'::jsonb)`)
  await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_pachet_membru('${cheie()}', ${r0(g1)?.id}, 1, ${r0(k2)?.id})`)
  await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_pachet_membru('${cheie()}', ${r0(g2)?.id}, 1, ${r0(k2)?.id})`)
  const g1v = await ca(db, 'CTCU', `SELECT stare, sablon_id FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(g1)?.id}, 2)`)
  const g2v = await ca(db, 'CTCU', `SELECT stare, sablon_id, semnatari_fotografie AS f FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(g2)?.id}, 2)`)
  const kt2 = await ca(db, 'EDITOR', `SELECT public.fn_ctc_pvla_pachet_tipareste('${cheie()}', ${r0(k2)?.id}) AS m`)
  const km2 = r0(kt2)?.m?.pvuri || []
  const ART = (sab, sha, pag, nume) => `SELECT id FROM public.fn_ctc_pvla_artefact_inregistreaza('${cheie()}', NULL, ${r0(k2)?.id}, 'pvla/1/${nume}.docx', '${sha}', 'pvla-docx-v1', ${sab}, '${sab === r0(sbP)?.id ? '9'.repeat(64) : 'a'.repeat(64)}', '${JSON.stringify(pag.map((id, i) => ({ pvla_id: id, pagina: i + 1 })))}')`
  const arP = await ca(db, 'EDITOR', ART(r0(sbP)?.id, '1'.repeat(64), [r0(g2)?.id], 'k2-proiectant'))
  const arL = await ca(db, 'EDITOR', ART(r0(sb1)?.id, '2'.repeat(64), [r0(g1)?.id], 'k2-fara'))
  const arX = await ca(db, 'EDITOR', ART(r0(sb1)?.id, '3'.repeat(64), [r0(g1)?.id, r0(g2)?.id], 'k2-amestec'))
  const arY = await ca(db, 'EDITOR', ART(r0(sbP)?.id, '4'.repeat(64), [r0(g1)?.id], 'k2-gresit'))
  ok(r0(sbPa)?.stare === 'aprobat' && r0(txIa)?.stare === 'aprobat' && r0(g1v)?.sablon_id === r0(sb1)?.id && r0(g2v)?.sablon_id === r0(sbP)?.id && r0(g2v)?.f?.proiectant?.semnatar_extern_id === r0(ePr)?.id
    && km2.length === 2 && km2[0].pvla_id === r0(g2)?.id && km2[0].sablon_id === r0(sbP)?.id && km2[1].sablon_id === r0(sb1)?.id && r0(arP)?.id && r0(arL)?.id && arX.code === '23514' && arY.code === '23514',
    `(7) pachetul cu două variante (IZOLARE cu proiectant → 725A, LANSARE → 726A): două artefacte pe subseturile lor; amestec / subset greșit = 23514 (${JSON.stringify(km2.map(x => [x.numar_afisat, x.sablon_id]))} / ${arP.code || 'ok'} / ${arL.code || 'ok'} / ${arX.code} / ${arY.code})`
    + (kt2.rows ? '' : ': ' + kt2.code + ' ' + kt2.message) + (g2v.rows ? '' : ' | g2v: ' + g2v.code + ' ' + g2v.message))
  // (3) + (4) corectura unui act IMPORTAT: fără număr → tipărirea nu mai refuză (rubrica „nr” necompletată, numar_afisat NULL); lanțul / obiectul NULL în act se
  // completează DOAR din interpretarea „lant_obiect” confirmată și reconfirmată pe ciornă; cu număr (635A) → identitatea istorică păstrată la tipărire
  const docA = r0(pr1).document_id, docB = r0(pr2).document_id
  const cA = await ca(db, 'EDITOR', `SELECT id, profil_validare FROM public.fn_ctc_pvla_corectura_deschide('${cheie()}', ${docA}, 'continut', 'lantul lipsea din act')`)
  const cA1 = await ca(db, 'EDITOR', `SELECT id, versiune FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${r0(cA)?.id}, 1, '{"lant": "fir_curent", "obiect": "conducta"}'::jsonb)`)
  const cA2 = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(cA)?.id}, 2)`)
  const iL = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_interpretare_confirma('${cheie()}', ${docA}, 'lant_obiect', '{"lant": "fir_curent", "obiect": "conducta"}', 'confirmare_ctc', 'fisa tronsonului', 'actul nu scrie lantul', NULL)`)
  const cA3 = await ca(db, 'EDITOR', `SELECT versiune FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${r0(cA)?.id}, 2, '{"interpretari_reconfirmate": [${r0(iL)?.id}]}'::jsonb)`)
  const cA4 = await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(cA)?.id}, 3)`)
  const cA5 = await ca(db, 'EDITOR', `SELECT public.fn_ctc_pvla_tipareste('${cheie()}', ${r0(cA)?.id}) AS m`)
  const mA = r0(cA5)?.m
  ok(r0(cA)?.profil_validare === 'corectura_import' && r0(cA1)?.versiune === 2 && cA2.code === '23514' && /lant_obiect/.test(cA2.message) && r0(iL)?.id && r0(cA3)?.versiune === 3 && r0(cA4)?.stare === 'verificata'
    && mA && mA.numar_afisat === null && mA.campuri?.nr?.forma === 'necompletat_formular' && mA.lant === 'fir_curent'
    && (await db.query(`SELECT count(*)::int AS n FROM public.ctc_pvla_interpretari WHERE document_id = ${mA?.document_id || 0} AND tip = 'lant_obiect' AND stare = 'activa'`)).rows[0].n === 1,
    `(4) completarea lanțului fără interpretare = 23514; cu interpretarea „lant_obiect” reconfirmată = verificat; (3) actul fără număr se tipărește fără număr (nr necompletat), interpretarea copiată pe versiunea nouă`
    + ` (${cA2.code} / ${r0(cA4)?.stare || cA4.code + ' ' + cA4.message} / ${cA5.rows ? JSON.stringify([mA?.numar_afisat, mA?.campuri?.nr]) : cA5.code + ' ' + cA5.message})`)
  const cB = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_corectura_deschide('${cheie()}', ${docB}, 'continut', 'concluzia transcrisa gresit')`)
  await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${r0(cB)?.id}, 1, '{"concluzie": "S-a decopertat tot."}'::jsonb)`)
  const cB1 = await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(cB)?.id}, 2)`)
  const cB2 = await ca(db, 'EDITOR', `SELECT public.fn_ctc_pvla_tipareste('${cheie()}', ${r0(cB)?.id}) AS m`)
  const mB = r0(cB2)?.m
  const dB = (await db.query(`SELECT numar_tiparit, numar_canonic, serie_id, versiune FROM public.ctc_registru_documente WHERE id = ${mB?.document_id || 0}`)).rows[0]
  ok(r0(cB1)?.stare === 'verificata' && mB?.numar_afisat === '635A' && mB.campuri?.nr?.text === '635A' && mB.campuri?.concluzii?.text === 'S-a decopertat tot.' && dB?.numar_tiparit === '635A' && dB.serie_id === serieA && dB.versiune === 2,
    `(3) corectura actului importat 635A: tipărirea păstrează identitatea istorică (635A, seria A, versiunea 2) (${cB2.rows ? JSON.stringify([mB?.numar_afisat, dB]) : cB2.code + ' ' + cB2.message})`)
  // (10) rectificarea de transcriere se deschide direct (dovada vine pe ciornă); verificarea fără dovadă = 23514; (11) abandonul cu versiunea NULL = 22023
  const rT = await ca(db, 'EDITOR', `SELECT id, tip_corectie, dovada FROM public.fn_ctc_pvla_corectura_deschide('${cheie()}', ${dv[1].id}, 'rectificare_transcriere', 'km-ii transcrisi gresit')`)
  const rT1 = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(rT)?.id}, 1)`)
  const rT2 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_abandoneaza('${cheie()}', ${r0(rT)?.id}, NULL, 'renunt')`)
  const rT3 = await ca(db, 'EDITOR', `SELECT stare FROM public.fn_ctc_pvla_ciorna_abandoneaza('${cheie()}', ${r0(rT)?.id}, 1, 'renunt')`)
  ok(r0(rT)?.tip_corectie === 'rectificare_transcriere' && r0(rT).dovada === null && rT1.code === '23514' && /dovada/.test(rT1.message) && rT2.code === '22023' && r0(rT3)?.stare === 'abandonata',
    `(10) rectificarea deschisă direct, fără dovadă; verificarea fără dovadă = 23514; (11) abandon cu versiunea NULL = 22023, cu versiunea citită = abandonată (${rT.code || 'ok'} / ${rT1.code} / ${rT2.code} / ${r0(rT3)?.stare || rT3.code})`)
  // (9) numitorul pe forma canonică: „1”, „01”, „3” = două numere distincte din trei → 23514; (12) o sursă reconciliată e înghețată: varianta → confirmat = 23514
  const s9 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_import_sursa('${cheie()}', 1, 'T3.docx', '${'1'.repeat(64)}', 'la_sl', 3)`)
  for (const [n, a] of [['1', 'a'], ['01', 'b'], ['3', 'c']]) await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_import_rand('${cheie()}', ${r0(s9)?.id}, 'p${a}#${a}', '{"faza": "x ${a}"}', '{"nr_crt": "${n}", "faza_cod": "CULOAR", "unitate_id": 1}', '[]')`)
  for (const r of (await db.query(`SELECT id FROM public.ctc_pvla_import_randuri WHERE sursa_id = ${r0(s9)?.id} ORDER BY id`)).rows) await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_import_decide('${cheie()}', ${r.id}, 1, 'respins', 'proba numitorului', NULL, NULL)`)
  const rec9 = await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_import_reconciliaza('${cheie()}', ${r0(s9)?.id}, NULL)`)
  const s12 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_import_sursa('${cheie()}', 1, 'T4.docx', '${'2'.repeat(64)}', 'la_sl', 1)`)
  const r12 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_import_rand('${cheie()}', ${r0(s12)?.id}, 'p1#1', '{"faza": "y"}', '{"nr_crt": 1, "faza_cod": "CULOAR", "unitate_id": 1}', '[]')`)
  const d12 = await ca(db, 'CTCU', `SELECT stare, versiune FROM public.fn_ctc_pvla_import_decide('${cheie()}', ${r0(r12)?.id}, 1, 'varianta', NULL, NULL, '${cheie()}')`)
  const rec12 = await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_import_reconciliaza('${cheie()}', ${r0(s12)?.id}, NULL)`)
  const d12b = await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_import_decide('${cheie()}', ${r0(r12)?.id}, 2, 'confirmat', NULL, NULL, NULL)`)
  ok(rec9.code === '23514' && /2 numere de ordine distincte/.test(rec9.message) && r0(d12)?.stare === 'varianta' && r0(rec12)?.stare === 'reconciliata' && d12b.code === '23514' && /reconciliată/.test(d12b.message),
    `(9) „1”, „01”, „3” pe numitorul 3 = 23514 (două numere distincte); (12) sursa reconciliată: varianta → confirmat = 23514 (${rec9.code} / ${r0(rec12)?.stare || rec12.code} / ${d12b.code})`)
  // ── runda 2 Jakarinos: (r2-1) interpretarea reconfirmată se revalidează față de conținutul CORECTAT; (r2-2) dublura cere aceeași unitate; (r2-3) scanul: fiecare act
  // promovat are pagini, contigue; (r2-P2-2) pagina = întreg pozitiv
  const i3id = r0(i3)?.id
  const rR = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_corectura_deschide('${cheie()}', ${dv[1].id}, 'rectificare_transcriere', 'capetele sectorului transcrise gresit')`)
  const rR1 = await ca(db, 'EDITOR', `SELECT versiune FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${r0(rR)?.id}, 1, '{"localizare": {"tip": "interval", "segmente": [{"de_la_m": 1180, "pana_la_m": 1500}]}, "cantitati": {"L_m": 320}, "dovada": "jurnalul de santier", "interpretari_reconfirmate": [${i3id}]}'::jsonb)`)
  const rR2 = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(rR)?.id}, 2)`)
  const rR3 = await ca(db, 'EDITOR', `SELECT versiune FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, ${r0(rR)?.id}, 2, '{"interpretari_reconfirmate": []}'::jsonb)`)
  const rR4 = await ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(rR)?.id}, 3)`)
  ok(i3id && r0(rR1)?.versiune === 2 && rR2.code === '23514' && /iese din km-ii/.test(rR2.message) && r0(rR3)?.versiune === 3 && r0(rR4)?.stare === 'verificata',
    `(r2-1) interpretarea „sector 1180–1992” reconfirmată pe rectificarea la 1180–1500 = 23514 (contrazice conținutul corectat); fără ea = verificat (${rR2.code} / ${r0(rR4)?.stare || rR4.code + ' ' + rR4.message})`)
  const sD = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_import_sursa('${cheie()}', 1, 'T6.docx', '${'3'.repeat(64)}', 'la_sl', 2)`)
  const dA = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_import_rand('${cheie()}', ${r0(sD)?.id}, 'd#1', '{"faza": "acelasi text", "concluzii": "identic"}', '{"nr_crt": 1, "faza_cod": "CULOAR", "unitate_id": 1}', '[]')`)
  const dB2 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_import_rand('${cheie()}', ${r0(sD)?.id}, 'd#2', '{"faza": "acelasi text", "concluzii": "identic"}', '{"nr_crt": 2, "faza_cod": "CULOAR", "unitate_id": 2}', '[]')`)
  await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_import_decide('${cheie()}', ${r0(dA)?.id}, 1, 'confirmat', NULL, NULL, NULL)`)
  const dAp = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_import_promoveaza('${cheie()}', ${r0(dA)?.id}, 2, NULL, NULL)`)
  const dBd = await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_import_decide('${cheie()}', ${r0(dB2)?.id}, 1, 'dublura_identica', NULL, ${r0(dA)?.id}, NULL)`)
  ok(r0(dAp)?.id && dBd.code === '23514' && /aceeași unitate/.test(dBd.message) && (await db.query(`SELECT count(*)::int AS n FROM public.ctc_pvla_import_randuri WHERE sursa_id = ${r0(sD)?.id} AND cheie_semantica = (SELECT cheie_semantica FROM public.ctc_pvla_import_randuri WHERE id = ${r0(dA)?.id})`)).rows[0].n === 2,
    `(r2-2) aceeași cheie semantică pe unități diferite nu e dublură identică = 23514 (${dBd.code})`)
  const sS = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_import_sursa('${cheie()}', 1, 'scan-T7.pdf', '${'4'.repeat(64)}', 'scan', 3)`)
  const sx1 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_import_rand('${cheie()}', ${r0(sS)?.id}, 'pag1', '{"faza": "scan unu"}', '{"faza_cod": "CULOAR", "unitate_id": 1}', '[]')`)
  const sx2 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_import_rand('${cheie()}', ${r0(sS)?.id}, 'pag3', '{"faza": "scan doi"}', '{"faza_cod": "CULOAR", "unitate_id": 1}', '[]')`)
  for (const x of [sx1, sx2]) await ca(db, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_import_decide('${cheie()}', ${r0(x)?.id}, 1, 'confirmat', NULL, NULL, NULL)`)
  const sx1p = await ca(db, 'CTCU', `SELECT document_id FROM public.fn_ctc_pvla_import_promoveaza('${cheie()}', ${r0(sx1)?.id}, 2, NULL, NULL)`)
  const sx2p = await ca(db, 'CTCU', `SELECT document_id FROM public.fn_ctc_pvla_import_promoveaza('${cheie()}', ${r0(sx2)?.id}, 2, NULL, NULL)`)
  const PG = (p, r, d) => (r ? { pagina: p, clasificare: 'parte_din_document', rand_id: r0(r).id, document_id: r0(d).document_id } : { pagina: p, clasificare: 'pagina_fara_pv' })
  const REC = (pagini) => ca(db, 'CTCU', `SELECT stare FROM public.fn_ctc_pvla_import_reconciliaza('${cheie()}', ${r0(sS)?.id}, '${JSON.stringify(pagini)}')`)
  const sc1 = await REC([PG(1, sx1, sx1p), PG(2, sx1, sx1p), PG(3)])
  const sc2 = await REC([PG(1, sx1, sx1p), PG(2, sx2, sx2p), PG(3, sx1, sx1p)])
  const sc3 = await REC([PG(1, sx1, sx1p), PG(2, sx1, sx1p), PG(3, sx2, sx2p)])
  ok(r0(sx1p)?.document_id && r0(sx2p)?.document_id && sc1.code === '23514' && /nicio pagină/.test(sc1.message) && sc2.code === '23514' && /contigue/.test(sc2.message) && r0(sc3)?.stare === 'reconciliata',
    `(r2-3) scanul: actul promovat fără pagină = 23514; paginile unui act necontigue = 23514; fiecare act cu paginile lui contigue = reconciliată (${sc1.code} / ${sc2.code} / ${r0(sc3)?.stare || sc3.code + ' ' + sc3.message})`)
  const arZ = await ca(db, 'EDITOR', ART(r0(sbP)?.id, '6'.repeat(64), [r0(g2)?.id], 'k2-pagina-zero').replace('"pagina":1', '"pagina":0'))
  const arF = await ca(db, 'EDITOR', ART(r0(sbP)?.id, '7'.repeat(64), [r0(g2)?.id], 'k2-pagina-fract').replace('"pagina":1', '"pagina":1.5'))
  ok(arZ.code === '23514' && arF.code === '23514', `(r2-P2-2) pagina 0 / 1.5 în artefact = 23514 (${arZ.code} / ${arF.code})`)
  // citirea: cititorul vede PV-urile cărții A (6 de dinainte + 8 din probele rundei 1 + 1 + 3 importate din runda 2); contul restrâns la B nu vede nimic din A; anon nimic
  const rd1 = await ca(db, 'VIEWER', `SELECT count(*)::int AS n FROM public.ctc_pvla WHERE carte_id = 1`)
  const rd2 = await ca(db, 'RESTRANS', `SELECT count(*)::int AS n FROM public.ctc_pvla WHERE carte_id = 1`)
  const rd3 = await ca(db, null, `SELECT count(*) FROM public.ctc_pvla`, [], { rol: 'anon' })
  const rd4 = await ca(db, null, `SELECT public.fn_ctc_pvla_ciorna_salveaza(gen_random_uuid(), 1, NULL, NULL, '{}'::jsonb)`, [], { rol: 'anon' })
  ok(r0(rd1)?.n === 18 && r0(rd2)?.n === 0 && rd3.code === '42501' && rd4.code === '42501', `citirea: viewer-ul vede cele 18 PV-uri ale cărții A, contul restrâns la B niciunul, anon fără SELECT / EXECUTE (${r0(rd1)?.n} / ${r0(rd2)?.n} / ${rd3.code} / ${rd4.code})`)
  await db.close()
}
if (process.argv.includes('--pana-la-2')) { console.log(`\nRULARE SCURTĂ (0–2): ${esec} picate, ${nrOk} trecute`); process.exit(esec ? 1 : 0) }

console.log('3. livrarea L15 v2 completă: manifestul (ROLLBACK) = lista revizuită; refuzurile runnerului; livrarea aprobată + garda finală')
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
    `# 20270205a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  const fn = revizuit.filter(x => x.startsWith('functie\t'))
  ok(fn.filter(x => /\tcreat$/.test(x)).length === N_NOI && fn.filter(x => /\tschimbat$/.test(x)).length === 6 && !revizuit.some(x => /\tsters$/.test(x) && !/forma_ck/.test(x)),
    `lista revizuită: ${N_NOI} funcții create, 6 S0b schimbate (opțiunile, garda seriei, 4 ambalaje), nimic șters în afara CHECK-ului formei (${fn.length} funcții)`)
  const noiRel = /public\.(ctc_pvla(_registru_intentii|_sabloane|_pachete|_import_surse|_import_randuri|_suduri|_interpretari|_anexe|_bife_externe|_artefacte)?|ctc_carte_semnatari_externi|ctc_registru_serii_continuare)(_[a-z_0-9]+)?\b/
  const relStraine = revizuit.filter(x => !x.startsWith('functie\t') && !noiRel.test(x) && !/ intern (ctc_pvla|ctc_carte_semnatari|ctc_registru_serii_continuare)\w*_fk(ey)? /.test(x)
    && !/ctc_registru_documente_forma_ck|trg_ctc_pvla_serie_continuare_garda|public\.ctc_registru_documente\b/.test(x))
  ok(relStraine.length === 0, `în afara funcțiilor: doar obiectele noi, trigger-ele interne ale FK-urilor noi pe ținte, CHECK-ul formei și trigger-ul coliziunii pe documente: ${relStraine.slice(0, 4).join(' | ')}`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !/fn_ctc_registru_emite\(/.test(l)).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'manifest fără ambalajul schimbat = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_LIVRARE} ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
  `livrarea aprobată: diferența = manifestul; PLAFON_TIMP (${PLAFON_LIVRARE}); LOCK_TINUT declarat` + (j.ok ? '' : ': ' + j.eroare))
  ok(eNoua(await stare(b)), `după livrarea aprobată: cele ${N_NOI} de funcții, 13 tabele`)
  await b.close()
}

console.log('4. refuzurile migrării (nimic schimbat); aplicare → revenire (= starea de dinainte EXACT) → reaplicare; refuzurile revenirii; mutanți')
{
  for (const [eticheta, opt, motiv, pana] of [
    ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
    ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
    ['cu plafonul standard 5000', { plafon: 5000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa: 5000\/session marcaj 5000:\d+ \(cerut 15000\/session/],
    ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
    ['20270206a neaplicată (lanțul până la 20270204b): fn_ctc_carte_creeaza are corpul 20270204b, nu cel 20270206a', {}, /nu au amprentele livrate \(public\.fn_ctc_carte_creeaza\(uuid, bigint/, LANT.length - 1],
    ['20270204b + 20270206a neaplicate (lanțul până la 20270201a): amprenta fn_ctc_carte_creare_drept lipsă', {}, /nu au amprentele livrate \(public\.fn_ctc_carte_creare_drept\(\)\)/, PANA_LA_CITIRE],
    ['20270201a neaplicată (fn_ctc_carte_citire lipsă)', {}, /fn_ctc_carte_citire \(20270201a\)/, PANA_LA_CITIRE - 1],
    ['20270131a + 20270201a neaplicate', {}, /lipsesc .*tabelele S0a \/ S0b \/ S6 \/ S4a/, PANA_LA_CITIRE - 2],
  ]) {
    const db = await bazaNoua({ pana })
    const s0 = await stare(db)
    const r = await livreaza(db, MIG, opt)
    ok(!r.ok && motiv.test(r.eroare || '') && JSON.stringify(await stare(db)) === JSON.stringify(s0), `refuz: ${eticheta} → ${(r.eroare || 'APLICAT').slice(0, 110)}`)
    await db.close()
  }
  const db = await bazaNoua({ date: true })
  const s0 = await stare(db)
  const a1 = await livreaza(db, MIG)
  ok(a1.ok, 'aplicare' + (a1.ok ? '' : ': ' + a1.eroare))
  // revenirea refuză cu date S4b (un semnatar extern), apoi fără date trece; starea = cea de dinainte EXACT (funcții / md5 / ACL / comentarii / trigger-e / politici / CHECK)
  const e1 = await ca(db, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_semnatar_extern_adauga('${cheie()}', 1, 'diriginte', 'conducta', 'DIRIGINTE UNU', DATE '2025-01-01', NULL, 'x')`)
  const rv0 = await revino(db)
  ok(r0(e1)?.id && !rv0.ok && /tabelele S4b au \d+ randuri/.test(rv0.eroare) && eNoua(await stare(db)), 'revenirea refuză cu date S4b (nimic schimbat): ' + (rv0.eroare || 'A TRECUT').slice(0, 100))
  const db2 = await bazaNoua({ date: true })
  const s2 = await stare(db2)
  ok((await livreaza(db2, MIG)).ok, 'aplicare pe baza a doua')
  // (13) revenirea verifică starea EXACTĂ a politicilor (expresia) și a trigger-elor (activ / funcție / tip): o politică USING (true) sau un trigger dezactivat = refuz, nimic schimbat
  await db2.exec(`ALTER POLICY ctc_pvla_select ON public.ctc_pvla USING (true)`)
  const rvP = await revino(db2)
  await db2.exec(`ALTER POLICY ctc_pvla_select ON public.ctc_pvla USING (public.fn_ctc_carte_citire(carte_id))`)
  await db2.exec(`ALTER TABLE public.ctc_pvla DISABLE TRIGGER trg_ctc_pvla_reg_pvla_garda`)
  const rvT = await revino(db2)
  await db2.exec(`ALTER TABLE public.ctc_pvla ENABLE TRIGGER trg_ctc_pvla_reg_pvla_garda`)
  ok(!rvP.ok && /politica tabelului ctc_pvla/.test(rvP.eroare) && !rvT.ok && /trigger-ele S4b/.test(rvT.eroare) && eNoua(await stare(db2)),
    `(13) revenirea refuză politica schimbată (USING (true)) și trigger-ul dezactivat, nimic schimbat: ${(rvP.eroare || 'A TRECUT').slice(0, 70)} | ${(rvT.eroare || 'A TRECUT').slice(0, 70)}`)
  const rv1 = await revino(db2)
  ok(rv1.ok && JSON.stringify(await stare(db2)) === JSON.stringify(s2), 'revenirea pe o bază fără date S4b = starea de dinainte EXACT (funcții + md5 + ACL + comentarii, trigger-e, politici, CHECK, date S0b)' + (rv1.ok ? '' : ': ' + rv1.eroare))
  const rv2 = await revino(db2)
  ok(!rv2.ok && /nu e aplicata/.test(rv2.eroare), 'revenirea a doua = refuz (migrarea nu e aplicată)')
  const a2 = await livreaza(db2, MIG)
  ok(a2.ok && eNoua(await stare(db2)), 'reaplicarea după revenire' + (a2.ok ? '' : ': ' + a2.eroare))
  const rvPl = await revino(db2, REV, { plafon: 15000, marcajPlafon: 15000 })
  ok(!rvPl.ok && /PLAFON_TRANZACTIE lipsa: 15000\/session/.test(rvPl.eroare), 'revenirea cu plafonul 15000 = refuz (cerut 2000)')
  await db2.close()
  // mutanți (migrarea aplicată, fiecare pe o bază nouă): prinși de postcondiții sau de probe
  for (const [eticheta, mut, motiv, proba] of [
    ['ambalajul emite fără ruta S4 (23514 pe PVLA)', [["    IF public.fn_ctc_registru_optiuni() -> 'pozitii_ruta_s4' ? p_pozitie_cod THEN\n      RAISE EXCEPTION 'ctc: PVLA se emit / corectează / importă din fila PVLA' USING ERRCODE = '23514';\n    END IF;\n    v_d := public.fn_ctc_registru_emite_intern(", '    v_d := public.fn_ctc_registru_emite_intern(']], /ambalajele S0b nu cheama functiile interne \/ nu verifica ruta S4/],
    ['fără pozitii_ruta_s4 în opțiuni', [["    'pozitii_ruta_s4', jsonb_build_array('p2_pvla', 'c_pvla'),\n", '']], /fn_ctc_registru_optiuni = listele 20270123a \+ pozitii_ruta_s4/],
    ['politica ctc_pvla pe fn_ctc_carte_drept (fără accesul la proiect)', [['CREATE POLICY ctc_pvla_select ON public.ctc_pvla FOR SELECT TO authenticated USING (public.fn_ctc_carte_citire(carte_id));', 'CREATE POLICY ctc_pvla_select ON public.ctc_pvla FOR SELECT TO authenticated USING (public.fn_ctc_carte_drept(carte_id, false));']], /tabelul ctc_pvla \(RLS/],
    ['garda seriei fără saltul confirmat (pornirea pică)', [['                  AND EXISTS (SELECT 1 FROM public.ctc_registru_serii_continuare k WHERE k.serie_id = OLD.id AND k.ultimul_pe_hartie = NEW.ultimul_numar)\n', '                  AND false\n']], null],
    ['trigger-ul coliziunii lipsă', [['CREATE TRIGGER trg_ctc_pvla_serie_continuare_garda BEFORE INSERT OR UPDATE ON public.ctc_registru_documente FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_pvla_serie_continuare_garda();\n', '']], /trigger-ele S4b/],
    ['EXECUTE pentru anon pe un RPC', [['GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_verifica(uuid, bigint, integer) TO authenticated;', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_pvla_verifica(uuid, bigint, integer) TO authenticated, anon;']], /functia public\.fn_ctc_pvla_verifica/],
    // runda 1 Jakarinos: mutanți comportamentali pe reparații (migrarea trece; proba funcțională îi prinde)
    ['ciorna fără verificarea subtraversării pe carte (L09, constatarea 1)', [[`    IF p_date ? 'subtraversare_id' AND (p_date ->> 'subtraversare_id') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.ctc_subtraversari x WHERE x.id = (p_date ->> 'subtraversare_id')::bigint AND x.carte_id = v_carte) THEN
      RAISE EXCEPTION 'ctc: registrul PVLA cere dreptul în modulul CTC și accesul la proiectul cărții' USING ERRCODE = '42501';
    END IF;
`, '']], null, async dbm => {
      const r = await ca(dbm, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, NULL, NULL, '{"unitate_id": 1, "faza_cod": "LANSARE", "subtraversare_id": 999999}'::jsonb)`)
      return { prins: r.code !== '42501', detaliu: `subtraversarea inexistentă = ${r.code} (reparat: 42501)` }
    }],
    ['segmentele comparate cu <> (cheia lipsă trece), constatarea 5', [[`      IF jsonb_typeof(v_seg) IS DISTINCT FROM 'object' OR jsonb_typeof(v_seg -> 'de_la_m') IS DISTINCT FROM 'number' OR jsonb_typeof(v_seg -> 'pana_la_m') IS DISTINCT FROM 'number' THEN`,
      `      IF jsonb_typeof(v_seg -> 'de_la_m') <> 'number' OR jsonb_typeof(v_seg -> 'pana_la_m') <> 'number' THEN`]], null, async dbm => {
      const c = await ca(dbm, 'EDITOR', `SELECT id FROM public.fn_ctc_pvla_ciorna_salveaza('${cheie()}', 1, NULL, NULL, '{"unitate_id": 1, "lant": "fir_curent", "faza_cod": "LANSARE", "obiect": "conducta", "data_inceput": "2026-05-14", "data_sfarsit": "2026-05-14", "localizare": {"tip": "interval", "segmente": [{"de_la_m": 100, "pana_la_m": 200}, {}]}, "cantitati": {"L_m": 100}, "planse": ["x"], "proiect_nr": "P", "proiectant_participare": "nu_se_aplica"}'::jsonb)`)
      const v = await ca(dbm, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_verifica('${cheie()}', ${r0(c)?.id}, 1)`)
      return { prins: v.code !== '22023', detaliu: `segmentul gol la verificare = ${v.code} (reparat: 22023)` }
    }],
  ]) {
    const dbm = await bazaNoua({ date: true })
    const sm = await stare(dbm)
    let text
    try { text = aplica(MIG, mut) } catch (e) { ok(false, `mutant „${eticheta}”: ${e.message}`); await dbm.close(); continue }
    const r = await livreaza(dbm, text)
    if (motiv) ok(!r.ok && motiv.test(r.eroare || '') && JSON.stringify(await stare(dbm)) === JSON.stringify(sm), `mutant „${eticheta}” prins de postcondiții: ${(r.eroare || 'APLICAT').slice(0, 100)}`)
    else if (proba) {
      const p = r.ok ? await proba(dbm) : { prins: false, detaliu: 'migrarea mutantă nu s-a aplicat: ' + r.eroare }
      ok(p.prins, `mutant „${eticheta}” prins de proba funcțională: ${p.detaliu}`)
    } else {
      // mutant comportamental: migrarea trece, dar proba funcțională îl prinde
      const sA = await ca(dbm, 'EDITOR', `SELECT id FROM public.fn_ctc_registru_serie_istorica('${cheie()}', 1, 'conducta', 'A', 'x')`)
      const p = await ca(dbm, 'CTCU', `SELECT id FROM public.fn_ctc_pvla_serie_pornire('${cheie()}', 1, 'conducta', ${r0(sA)?.id}, 720, 'cifre_A', 'x')`)
      ok(r.ok && p.code === '23514' && /crește doar cu 1/.test(p.message || ''), `mutant „${eticheta}” prins de proba funcțională (pornirea = ${p.code} ${(p.message || '').slice(0, 80)})`)
    }
    await dbm.close()
  }
  await db.close()
}

console.log(`\nTOTAL: ${esec} picate, ${nrOk} trecute`)
process.exit(esec ? 1 : 0)
