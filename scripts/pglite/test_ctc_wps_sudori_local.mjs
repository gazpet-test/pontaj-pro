// Proba LOCALĂ a migrării 20270126a (CTC S9a: WPS / WPQR, poansoane, sudorii pe execuție, semnatarii pe rol) pe PGlite — NU atinge nicio bază reală.
// Baza = producția de azi (02.12.2026) pe felia citită: scheletul S0a (supabase/tests/20270122a_ctc_carte_schelet_schelet.sql) + scheletul S0b
//   (supabase/tests/20270123a_ctc_registru_documente_schelet.sql) + scheletul S9a (supabase/tests/20270126a_ctc_wps_sudori_schelet.sql: HR, izo_suduri,
//   stub-urile porților), apoi migrările 20270122a (S0a) și 20270123a (S0b) REALE, livrate prin pașii runnerului. 20270126a rulează ca runnerul: plafonul EXTINS 15000 +
//   marcajele prologului + PAȘII REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin); revenirea cu 2000.
// 0. Validatorul runnerului (15000 + --plafon-extins / 2000; S0a și S0b rămân pe plafonul standard 5000), fișierele LF fără BOM, detectorul porților Izometrie (scripts/izometrie/porti_regula.mjs).
// 1. Scheletul reproduce VERBATIM blocurile citite (20261018a, porțile 20270114a); amprentele cerute în $pre$ = corpurile din bază și = textul migrărilor S0a /
//    S0b; lista v_straine = cele 28 de străine S0b + cele 21 ale S0b; detaliul funcțiilor + indexurile din revenire = calculate (--scrie-detalii le rescrie).
// 2. Comportamentul = dry-run-ul de pe clonă (blocurile + TOTUL OK, ROLLBACK, nimic rămas) + verificări proprii.
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită supabase/tests/<NUME>.l15.obiecte.tsv (--scrie-obiecte o rescrie); GLOBAL greșit / manifest
//    incomplet = refuzul RUNNERULUI; livrarea aprobată + garda finală.
// 4. Refuzurile migrării (nimic schimbat) și ale revenirii; aplicare → revenire → reaplicare; revenirea refuză cu date / derivă.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: dry-run-ul îi prinde), structurali (postcondițiile îi prind), pe gărzile de stare.
// 6. PORȚILE REALE: poarta E2 a Izometriei (fn_izo_porti_lipsa din 20261230a, cu fixture-ul probei de reconciliere) rămâne verde cu funcțiile S9a create
//    exact cum sunt în migrare; un DEFINER care citește registrul Izometriei sau cheamă fn_izo_* o face roșie (dovada că poarta e vie).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_ctc_wps_sudori_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>, implicit .tmp/pglite; --scrie-obiecte / --scrie-detalii rescriu lista L15 / detaliile revenirii)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 's9a_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270126a_ctc_wps_sudori', NUME_REV = NUME + '_ROLLBACK', NUME_S0A = '20270122a_ctc_carte_schelet', NUME_S0B = '20270123a_ctc_registru_documente'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_SCHELET = `supabase/tests/${NUME}_schelet.sql`
const F_PREVIEW = `supabase/tests/${NUME}_preview.sql`, F_CONC = `supabase/tests/${NUME}_concurenta.sh`
const SCHELET_S0A = citeste('supabase/tests/20270122a_ctc_carte_schelet_schelet.sql'), SCHELET_S0B = citeste(`supabase/tests/${NUME_S0B}_schelet.sql`), SCHELET = citeste(F_SCHELET)
const MIG_S0A = citeste(`supabase/migrations/${NUME_S0A}.sql`), MIG_S0B = citeste(`supabase/migrations/${NUME_S0B}.sql`), REV_S0B = citeste(`supabase/revenire/${NUME_S0B}_ROLLBACK.sql`)
const DRY = citeste(F_DRY)
let MIG = citeste(F_MIG), REV = citeste(F_REV)
// funcțiile fn_ctc_ străine, EXACT după nume: autorizațiile (5), rubrica S2b (2), scheletul S0a (21), registrul S0b (21)
const STRAINE_S0B = ['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
  'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
  'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
  'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
  'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
  'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
  'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma']
const PROPRII_S0B = (() => { const m = /v_proprii constant text\[\] := ARRAY\[([^\]]*)\]/.exec(REV_S0B); return m[1].split(',').map(x => x.trim().replace(/'/g, '')) })()
const STRAINE = [...STRAINE_S0B, ...PROPRII_S0B]
const STRAINE_SQL = `ARRAY[${STRAINE.map(n => `'${n}'`).join(', ')}]`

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
// r3 (02.12.2026): proba cu ROLLBACK pe producție a depășit 5000 ms → 20270126a se livrează cu plafonul EXTINS (--plafon-extins); S0a / S0b au fost livrate cu 5000
const PLAFON_STANDARD = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_LIVRARE = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_EXTINS_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_REVENIRE = 2000
const garda = (nume, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), nume, String(plafon), final], { encoding: 'utf8' })

const U = {
  OWNER: '00000000-0000-4000-8000-0000000009b1', VIEWER: '00000000-0000-4000-8000-0000000009b2', EDITOR: '00000000-0000-4000-8000-0000000009b3',
  RESTRANS: '00000000-0000-4000-8000-0000000009b4', NIMIC: '00000000-0000-4000-8000-0000000009b5',
}
// conturile probei (constrângerile producției din scheletul S0a); RESTRANS = editor CTC restrâns în Execuție la proiectul B. Angajații 1–2 = MP, 3–5 = sudori,
// 6 = RTE pe A. Sudurile A1 (poanson „AB1/CD2”), A2 („AB1;X9”, nedesfăcut), B1 (proiectul B).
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
INSERT INTO public.hr_autorizatii (tip_id, employee_id, numar_autorizatie, emitent, data_emitere, data_expirare, procedeu_sudura) VALUES
  (1, 3, 'A-1', 'ISCIR', DATE '2025-01-01', DATE '2027-01-01', '135'), (1, 4, 'A-2', 'ISCIR', DATE '2024-01-01', DATE '2025-06-01', '135');
INSERT INTO public.hr_autorizatii (tip_id, extern_id, numar_autorizatie, emitent, data_emitere, fara_expirare, procedeu_sudura) VALUES (1, 1, 'A-3', 'ISCIR', DATE '2024-01-01', true, '111');
INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, tip_sudura, stare, poanson, sursa) VALUES (1, 1, 1, 'linie', 'aprobata', 'AB1/CD2', 'dosar'),
  (1, 1, 2, 'linie', 'aprobata', 'AB1;X9', 'dosar'), (2, 2, 1, 'linie', 'aprobata', 'AB1', 'dosar');
INSERT INTO public.hr_decizii (origine, tip_cod, eticheta_functie, nivel, employee_id, proiect_id, an, numar, data_efect, stare, creat_de)
  VALUES ('import', 'RTE', 'RTE', 'proiect', 6, 1, 2026, 1, DATE '2026-01-01', 'emisa', '${U.OWNER}');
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
// baza = producția de azi: S0a + S0b aplicate prin runner (cu date opționale)
async function bazaNoua({ date = true, s0b = true } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET_S0A)
  await db.exec(SCHELET_S0B)
  await db.exec(SCHELET)
  if (date) await db.exec(DATE)
  const a = await livreaza(db, MIG_S0A, { nume: NUME_S0A, plafon: PLAFON_STANDARD })
  if (!a.ok) throw new Error('S0a nu se aplică pe schelet: ' + a.eroare)
  if (s0b) {
    const b = await livreaza(db, MIG_S0B, { nume: NUME_S0B, plafon: PLAFON_STANDARD })
    if (!b.ok) throw new Error('S0b nu se aplică pe schelet: ' + b.eroare)
  }
  return db
}

const TABELE = ['ctc_proceduri_sudare', 'ctc_wps_wpqr', 'ctc_poansoane', 'ctc_autorizatii_domeniu', 'ctc_sudura_executii', 'ctc_sudura_sudori', 'ctc_sudare_intentii', 'ctc_sudare_istoric']
const stare = async db => (await db.query(`SELECT
    (SELECT string_agg(relname::text, ',' ORDER BY relname::text) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
       AND relname = ANY (ARRAY[${TABELE.map(t => `'${t}'`).join(', ')}])) AS relatii,
    (SELECT string_agg(proname::text, ',' ORDER BY proname::text) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_%' AND proname <> ALL (${STRAINE_SQL})) AS functii,
    (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = ANY (${STRAINE_SQL})) AS straine,
    (SELECT string_agg(tgname::text, ',' ORDER BY tgname::text) FROM pg_trigger WHERE NOT tgisinternal AND (tgname LIKE 'trg\\_ctc\\_sudare%' OR tgname LIKE 'trg\\_ctc\\_semnatari%')) AS triggere,
    (SELECT count(*)::int FROM pg_policy WHERE polrelid IN (SELECT oid FROM pg_class WHERE relname = ANY (ARRAY[${TABELE.map(t => `'${t}'`).join(', ')}]))) AS politici,
    (SELECT string_agg(conname || '=' || md5(pg_get_constraintdef(oid)), ',' ORDER BY conname) FROM pg_constraint WHERE conrelid = 'public.ctc_registru_semnaturi'::regclass AND contype = 'c') AS checkuri,
    (SELECT string_agg(tgname::text, ',' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_registru_semnaturi'::regclass AND NOT tgisinternal) AS tg_semn,
    (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_izo\\_porti%') AS stampile,
    (SELECT count(*)::int FROM public.ctc_registru_semnaturi) AS bife`)).rows[0]
const TG_SEMN_VECHI = 'trg_ctc_registru_semn_garda,trg_ctc_registru_semnaturi_fara_stergere,trg_ctc_registru_semnaturi_fara_truncate'
const eVeche = s => s.relatii === null && s.functii === null && s.triggere === null && s.politici === 0 && s.tg_semn === TG_SEMN_VECHI && /hr_decizie_s9a_ck/.test(s.checkuri)
// registrul S0b (ctc_registru_semnaturi) e NEATINS și după migrare: aceleași trigger-e și CHECK-ul rezervat hr_decizie_id IS NULL
const eNoua = s => s.relatii && s.relatii.split(',').length === 8 && s.functii && s.functii.split(',').length === 31 && s.triggere && s.triggere.split(',').length === 27
  && s.politici === 8 && s.tg_semn === TG_SEMN_VECHI && /hr_decizie_s9a_ck/.test(s.checkuri) && !/hr_decizie_ck=/.test(s.checkuri)

async function ca(db, cont, sql, params = [], { rol = 'authenticated' } = {}) {
  const uid = cont ? U[cont] : null
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; ${uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true);` : ''}`)
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { code: e.code, message: e.message } }
}
const BLOCURI_DRY = ['t_drept OK', 't_proceduri OK', 't_poansoane OK', 't_domeniu OK', 't_propune_fara_data OK', 't_executii OK', 't_verificare OK',
  't_propune_cu_data OK', 't_semnatari OK', 'TOTUL OK']
const NUMARA = `SELECT (SELECT count(*) FROM public.profiles)::int AS p, (SELECT count(*) FROM public.employees)::int AS e, (SELECT count(*) FROM public.izo_suduri)::int AS s,
  (SELECT count(*) FROM public.hr_decizii)::int AS d, (SELECT count(*) FROM public.ctc_carti)::int AS c, (SELECT count(*) FROM storage.objects)::int AS o,
  (SELECT count(*) FROM public.ctc_registru_documente)::int AS r, (SELECT count(*) FROM public.ctc_responsabili)::int AS q,
  (SELECT coalesce(sum(n), 0)::int FROM (${TABELE.map(t => `SELECT count(*) AS n FROM public.${t}`).join(' UNION ALL ')}) x) AS s9a`
async function dry(db, text = DRY) {
  const note = []
  const inainte = await db.query(NUMARA)
  let eroare = null
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const dupa = await db.query(NUMARA)
  const lipsa = BLOCURI_DRY.filter(t => !note.some(n => n.startsWith('DRY 20270126a ' + t)))
  return { ok: !eroare && lipsa.length === 0 && JSON.stringify(inainte.rows[0]) === JSON.stringify(dupa.rows[0]), eroare, lipsa, note, ramase: JSON.stringify(inainte.rows[0]) !== JSON.stringify(dupa.rows[0]) }
}
const cuJwt = (cont, sql) => `SELECT set_config('request.jwt.claim.sub', '${U[cont]}', false); ${sql}; SELECT set_config('request.jwt.claim.sub', '', false);`
// date S9a scrise ca editorul (pentru refuzurile revenirii)
const DATE_S9A = cuJwt('EDITOR', `SELECT public.fn_ctc_poanson_adauga(gen_random_uuid(), 'ZZ1', 3, NULL, DATE '2025-01-01', NULL)`)
// o bifă S0b pe rte a titularului RTE (angajatul 6) — S9a nu trebuie să-i completeze hr_decizie_id
const BIFA_TITULAR = cuJwt('EDITOR', `SELECT public.fn_ctc_config_noua(1, (SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1),
    '{"plansa_pvla": "plansa_unitatii", "forma_tabel_sudura": "grupat_pe_echipe", "locul_probelor": "intercalate", "cuplari_dupa_proba_finala": "da", "inchidere_dupa_proba_finala": "da",
      "locul_etalonarilor": "langa_proba", "isc_pe_fd": "dupa_program_avizat", "informare_autoritati": "ceruta", "pachet_proba": "cerut", "pachet_lansare": "cerut",
      "numerotare": {"pvrc": "serie_comuna_proiect_volum", "pvla": "serie_comuna_proiect_volum", "pv_proba": "serie_comuna_proiect_volum", "fd_proba": "registrul_constructorului",
                     "pvv": "fara_numar", "tabel_sudura": "numerotare_proprie", "buletin_vt": "numerotare_proprie", "decizie": "dezactivat"}, "volume": ["conducta"]}'::jsonb, 'x');
  SELECT public.fn_ctc_registru_bifa(gen_random_uuid(), (public.fn_ctc_registru_emite(gen_random_uuid(), 1, 'p2_pvla', NULL, NULL, NULL, true)).id, 'rte', 6, NULL, DATE '2026-03-01')`)

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('0. validatorul runnerului, fișierele, detectorul porților')
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(PLAFON_LIVRARE === 15000 && PLAFON_STANDARD === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE} + --plafon-extins: ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vx.ok && /PLAFON_EXTINS_DIFERIT/.test(vx.out), 'migrarea fără --plafon-extins = refuz PLAFON_EXTINS_DIFERIT: ' + vx.out.split('\n')[0].slice(0, 120))
  const vs = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_STANDARD), '--plafon-extins')
  ok(!vs.ok && /PLAFON_DIFERIT/.test(vs.out), 'migrarea cu runnerul la 5000 (plafonul standard) = refuz PLAFON_DIFERIT: ' + vs.out.split('\n')[0].slice(0, 120))
  const vm2 = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', '2000')
  ok(!vm2.ok && /PLAFON_DIFERIT/.test(vm2.out), 'migrarea cu runnerul la 2000 = refuz: ' + vm2.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr2 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vr2.ok && /PLAFON_DIFERIT/.test(vr2.out), 'revenirea cu runnerul la 15000 = refuz: ' + vr2.out.split('\n')[0].slice(0, 120))
  const vr3 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE), '--plafon-extins')
  ok(!vr3.ok && /PLAFON_EXTINS_DIFERIT/.test(vr3.out), 'revenirea cu --plafon-extins = refuz (nu declară opțiunea): ' + vr3.out.split('\n')[0].slice(0, 120))
  for (const f of [F_MIG, F_REV, F_DRY, F_SCHELET, F_OBIECTE, F_PREVIEW, F_CONC].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb), `${f}: LF, fără BOM`)
  }
  let det
  try { det = { ok: true, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) } }
  ok(det.ok, 'detectorul porților Izometrie (CI izometrie-porti-regula) trece pe tot depozitul: ' + det.out.trim().split('\n').slice(-2).join(' | ').slice(0, 200))
  ok(!/^-- IZO_PORTI: neatins/m.test(MIG) && MIG.includes("EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L'") && MIG.includes('-- IZO PRE')
    && REV.includes("EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L'"), 'ritualul porților (PRE + ștampile + POST) în migrare și în revenire, fără declarația „neatins”')
}

console.log('1. scheletul = blocurile verbatim; amprentele din $pre$; listele exacte; detaliile din revenire = calculate')
const intre = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i + a.length); return i < 0 || j < 0 ? null : t.slice(i + a.length, j) }
{
  const M18 = citeste('supabase/migrations/20261018a_hr_decizii_registru.sql')
  const s18 = intre(SCHELET, '-- PARITATE_20261018A_INCEPUT\n', '\n-- PARITATE_20261018A_SFARSIT')
  ok(s18 && s18.trimEnd() === M18.slice(M18.indexOf('CREATE TABLE public.hr_decizii_semnatari ('), M18.indexOf('CREATE TABLE public.hr_decizii_contor (')).trimEnd(),
    'scheletul reproduce verbatim 20261018a: hr_decizii_semnatari / hr_decizii_tipuri / hr_decizii (CHECK-uri + indexuri)')
  const si = intre(SCHELET, '-- PARITATE_20261018A_IMUABIL_INCEPUT\n', '\n-- PARITATE_20261018A_IMUABIL_SFARSIT')
  ok(si && si.trimEnd() === M18.slice(M18.indexOf('CREATE FUNCTION public._hr_trg_imuabil() RETURNS trigger'), M18.indexOf('CREATE FUNCTION public._hr_trg_revocare() RETURNS trigger')).trimEnd(),
    'scheletul reproduce verbatim 20261018a: garda _hr_trg_imuabil')
  const S14 = citeste('supabase/tests/20270114a_izometrie_buletine_ndt_schelet.sql')
  ok(intre(SCHELET, '-- PARITATE_PORTI_INCEPUT\n', '\n-- PARITATE_PORTI_SFARSIT') === intre(S14, '-- PARITATE_PORTI_INCEPUT\n', '\n-- PARITATE_PORTI_SFARSIT'),
    'stub-urile porților = blocul din scheletul 20270114a')
  // amprentele cerute în $pre$ = corpurile din textul migrărilor S0a / S0b (sursă independentă) și = baza
  const corp = (t, antet) => { const i = t.indexOf(antet); const m = /AS (\$[A-Za-z_]*\$)/.exec(t.slice(i)); const a = i + m.index + m[0].length; return t.slice(a, t.indexOf(m[1], a)) }
  const md5 = s => execFileSync('node', ['-e', 'process.stdout.write(require("crypto").createHash("md5").update(require("fs").readFileSync(0,"utf8"),"utf8").digest("hex"))'], { input: s, encoding: 'utf8' })
  const ampPre = Object.fromEntries([...MIG.matchAll(/\('public\.(fn_\w+)\(([^)]*)\)', '([0-9a-f]{32})'/g)].map(m => [m[1], m[3]]))
  const asteptat = {
    fn_ctc_drept: md5(corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_drept(')), fn_ctc_carte_drept: md5(corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_carte_drept(')),
    fn_executie_proiect_permis: md5(corp(SCHELET_S0B, 'CREATE FUNCTION public.fn_executie_proiect_permis(')),
  }
  ok(Object.keys(asteptat).length === Object.keys(ampPre).length && Object.entries(asteptat).every(([f, m]) => ampPre[f] === m),
    `$pre$ cere EXACT corpurile din migrările S0a / S0b / 20261209a (${Object.keys(ampPre).length} amprente)`)
  const db = await bazaNoua()
  const md5Baza = Object.fromEntries((await db.query(`SELECT p.proname AS n, md5(replace(p.prosrc, chr(13), '')) AS m FROM pg_proc p
      WHERE p.proname IN ('fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_executie_proiect_permis')`)).rows.map(r => [r.n, r.m]))
  ok(Object.keys(md5Baza).length === 3 && Object.entries(md5Baza).every(([f, m]) => ampPre[f] === m), 'cele 3 amprente din $pre$ = corpurile din bază')
  const listaIn = (t, nume) => [...t.matchAll(new RegExp(`${nume} constant text\\[\\] := ARRAY\\[([^\\]]*)\\]`, 'g'))].map(m => m[1].replace(/\s+/g, ' ').trim())
  const asteptStr = STRAINE.map(n => `'${n}'`).join(', ')
  ok(PROPRII_S0B.length === 21 && listaIn(MIG, 'v_straine').length === 2 && listaIn(MIG, 'v_straine').every(x => x === asteptStr),
    `lista v_straine (49 de nume) e identică în $pre$ / $post$ și = străinele S0b + proprii S0b (din revenirea 20270123a)`)
  const strDinBaza = (await db.query(`SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_%' AND proname <> ALL (${STRAINE_SQL})`)).rows[0].n
  ok(strDinBaza === 0, 'în bază (S0a + S0b) nu există fn_ctc_ în afara listei străine')
  const ap = await livreaza(db, FARA_POST(MIG))
  ok(ap.ok, 'aplicarea fără postcondiții (pentru detalii)' + (ap.ok ? '' : ': ' + ap.eroare))
  const det = (await db.query(`SELECT p.oid::regprocedure::text AS fn, p.proname AS nume, jsonb_build_object(
      'tip', p.prokind::text, 'limbaj', l.lanname::text, 'definer', p.prosecdef::text, 'volatil', p.provolatile::text, 'strict', p.proisstrict::text, 'leakproof', p.proleakproof::text,
      'proprietar', pg_get_userbyid(p.proowner)::text, 'config', coalesce(array_to_string(p.proconfig, '; '), '(mostenit)'), 'intoarce', coalesce(pg_get_function_result(p.oid), '-'),
      'acl', coalesce((SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                 || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '(niciun drept)'),
      'corp_md5', md5(replace(p.prosrc, chr(13), ''))) AS d
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_ctc\\_%' AND p.proname <> ALL (${STRAINE_SQL})
    ORDER BY p.oid`)).rows
  ok(det.length === 31, `31 de funcții noi în bază (${det.length})`)
  const proprii = (listaIn(REV, 'v_proprii')[0] || '').split(',').map(x => x.trim().replace(/'/g, '')).sort()
  ok(listaIn(REV, 'v_proprii').length === 1 && JSON.stringify(proprii) === JSON.stringify(det.map(r => r.nume).sort()), `revenirea: v_proprii = EXACT cele 31 de funcții create (${proprii.length})`)
  const linie = r => `      ('${r.fn}', '${r.nume}', jsonb_build_object(${['tip', 'limbaj', 'definer', 'volatil', 'strict', 'leakproof', 'proprietar', 'config', 'intoarce', 'acl', 'corp_md5'].map(k => `'${k}', '${r.d[k].replace(/'/g, "''")}'`).join(', ')}))`
  const A = '-- >>> DETALII 20270126a (generate de scripts/pglite/test_ctc_wps_sudori_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', B = '\n      -- <<< DETALII 20270126a'
  const asteptatDet = det.map(linie).join(',\n')
  const indexuri = (await db.query(`SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C") AS s FROM pg_index i
      WHERE i.indrelid = ANY (ARRAY[${TABELE.map(t => `'public.${t}'::regclass`).join(', ')}])`)).rows[0].s
  const RE_IDX = /IS DISTINCT FROM '((?:[^'\n]|'')*)' THEN {2}-- INDEXURI_20270126a/g
  if (process.argv.includes('--scrie-detalii')) {
    const ia = REV.indexOf(A) + A.length, ib = REV.indexOf(B)
    REV = REV.slice(0, ia) + asteptatDet + REV.slice(ib)
    REV = REV.replace(RE_IDX, () => `IS DISTINCT FROM '${indexuri.replace(/'/g, "''")}' THEN  -- INDEXURI_20270126a`)
    writeFileSync(join(ROOT, F_REV), REV); console.log('     (detaliile + indexurile rescrise în ' + F_REV + ')')
  }
  const blocActual = () => { const a = REV.indexOf(A) + A.length; return REV.slice(a, REV.indexOf(B)) }
  ok(REV.indexOf(A) > 0 && blocActual() === asteptatDet, 'blocul DETALII din revenire = detaliul calculat al celor 31 de funcții')
  const iIn = [...REV.matchAll(RE_IDX)].map(m => m[1].replace(/''/g, "'"))
  // 18 = 8 chei primare + 6 unice (proceduri id_tip / cheie, domeniu activa / versiune, execuții, 2 × sudori … ) + 4 simple (poansoane, execuții, istoric) — scrise de mână
  ok(iIn.length === 1 && iIn[0] === indexuri && indexuri.split(' | ').length === 18, `indexurile din revenire = calculate din baza aplicată (${indexuri.split(' | ').length})`)
  ok(MIG.split('\nEND $pre$;\n').length === 2 && MIG.split('\n-- ─── 10. Postcondi').length === 2 && !MIG.includes('$stare$') && !MIG.includes('$lock$'),
    'marcajele unice ale secțiunilor (proba de concurență extrage DDL-ul dintre $pre$ și postcondiții); fără bloc de lock / stare (niciun obiect existent schimbat)')
  // extractorul REAL al probei de concurență (blocul Python din script) acceptă DDL-ul livrat și refuză un DDL care schimbă registrul S0b (review r2)
  const pyConc = (() => { const t = citeste(F_CONC); return t.slice(t.indexOf("<<'PY'\n") + 7, t.indexOf('\nPY\n')) })()
  const extrage = (migS9a) => {
    const d = mkdtempSync(join(TMP, 'conc_')).split('\\').join('/')
    writeFileSync(d + '/x.py', pyConc); writeFileSync(d + '/mig.sql', migS9a)
    const arg = ['supabase/tests/20270122a_ctc_carte_schelet_schelet.sql', `supabase/tests/${NUME_S0B}_schelet.sql`, F_SCHELET, `supabase/migrations/${NUME_S0A}.sql`,
      `supabase/migrations/${NUME_S0B}.sql`].map(f => join(ROOT, f).split('\\').join('/'))
    try {
      const o = execFileSync('bash', ['-c', 'exec python3 -X utf8 "$@"', '_', d + '/x.py', ...arg, d + '/mig.sql', join(ROOT, F_REV).split('\\').join('/'), d],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      return { ok: existsSync(d + '/ddl_c.sql'), out: o.trim() }
    } catch (e) { return { ok: false, out: String(e.stderr || e.stdout || e.message).trim() } }
  }
  const cu = (instr) => MIG.replace('\n-- ─── 10. Postcondi', '\n' + instr + '\n-- ─── 10. Postcondi')
  const ex1 = extrage(MIG)
  ok(ex1.ok && ex1.out.startsWith('extras:'), `extractorul probei de concurență: DDL-ul livrat acceptat (${ex1.out.slice(0, 60)})`)
  // cazurile review r3, scrise de mână: instrucțiunile care schimbă / blochează registrul S0b = refuz; comentariile și literalii = acceptate
  const refuzate = ['ALTER TABLE public.ctc_registru_semnaturi DROP CONSTRAINT ctc_registru_semnaturi_hr_decizie_s9a_ck;', 'TRUNCATE TABLE public.ctc_registru_semnaturi;',
    'TRUNCATE public.ctc_registru_semnaturi;', 'LOCK TABLE public.ctc_proceduri_sudare, public.ctc_registru_semnaturi IN ACCESS EXCLUSIVE MODE;',
    'LOCK public.ctc_registru_semnaturi;', 'ALTER TABLE ctc_registru_semnaturi DISABLE TRIGGER USER;', 'ALTER TABLE ONLY public.ctc_registru_semnaturi ADD COLUMN x int;',
    'CREATE TRIGGER t BEFORE INSERT ON public.ctc_registru_semnaturi FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
    'GRANT UPDATE ON TABLE public.ctc_registru_semnaturi TO authenticated;', 'DELETE FROM public.ctc_registru_semnaturi;',
    'UPDATE public.ctc_registru_semnaturi SET hr_decizie_id = 1;', 'DROP TABLE IF EXISTS public.ctc_registru_semnaturi;', 'COMMENT ON TABLE public.ctc_registru_semnaturi IS NULL;',
    // review r4: schema între ghilimele, ONLY pe un element din listă, un literal cu „--” înaintea instrucțiunii, un E'…' cu apostrof scăpat
    'ALTER TABLE "public"."ctc_registru_semnaturi" DISABLE TRIGGER USER;', 'LOCK TABLE public.ctc_proceduri_sudare,\n  ONLY public.ctc_registru_semnaturi IN ACCESS EXCLUSIVE MODE;',
    "SELECT '--'; TRUNCATE TABLE public.ctc_registru_semnaturi;", "SELECT E'a\\'--'; TRUNCATE public.ctc_registru_semnaturi;",
    "SELECT '/*'; DELETE FROM public.ctc_registru_semnaturi; SELECT '*/';",
    // review r5: relația precedentă cu „*” (moștenitorii) în listă
    'LOCK TABLE public.ctc_proceduri_sudare *,\n           public.ctc_registru_semnaturi\nIN ACCESS EXCLUSIVE MODE;', 'TRUNCATE public.ctc_poansoane *, public.ctc_registru_semnaturi;',
    'TRUNCATE TABLE ONLY public.ctc_poansoane, ONLY public.ctc_registru_semnaturi *;',
    // review r6 + lista albă: ONLY (rel), SQL dinamic (numele într-un literal executat), numele scris altfel (U&), o a doua citire, EXECUTE dinamic
    'ALTER TABLE ONLY (public.ctc_registru_semnaturi)\n  DISABLE TRIGGER USER;', 'LOCK TABLE ONLY (public.ctc_poansoane),\n  public.ctc_registru_semnaturi IN ACCESS EXCLUSIVE MODE;',
    "DO $x$ BEGIN EXECUTE 'ALTER TABLE public.ctc_registru_semnaturi DISABLE TRIGGER USER'; END $x$;",
    'ALTER TABLE public.U&"ctc_registru_semnatur\\0069" DISABLE TRIGGER USER;', "DO $x$ BEGIN EXECUTE 'TRUNCATE public.ctc_' || 'registru_semnaturi'; END $x$;",
    'CREATE VIEW public.zz AS SELECT * FROM public.ctc_registru_semnaturi;',
    "COMMENT ON FUNCTION public.fn_ctc_semnatari_verifica(bigint) IS 'citeste; nu face UPDATE public.ctc_registru_semnaturi';",
    // review r7: EXECUTE cu o variabilă numită „function” (numele concatenat), EXECUTE într-o funcție nouă, un bloc DO fără EXECUTE
    "DO $x$\nDECLARE\n  function text := 'LOCK TABLE public.ctc_' ||\n                   'registru_semnaturi IN ACCESS EXCLUSIVE MODE';\nBEGIN\n  EXECUTE function;\nEND $x$;",
    "CREATE FUNCTION public.zz_x() RETURNS void LANGUAGE plpgsql AS $f$ BEGIN EXECUTE 'TRUNCATE public.ctc_' || 'registru_semnaturi'; END $f$;",
    "CREATE FUNCTION public.zz_y() RETURNS void LANGUAGE plpgsql AS $f$ DECLARE procedure text := 'x'; BEGIN EXECUTE procedure; END $f$;",
    'DO $x$ BEGIN PERFORM 1; END $x$;',
    // review r8: DO cu corpul ca literal E'…' și cuvântul scris cu escape; corp de funcție ca literal; escape octal / unicode într-un E'…'
    "DO E'BEGIN \\x45XECUTE ''LOCK TABLE public.ctc_'' || ''registru_semnaturi IN ACCESS EXCLUSIVE MODE''; END';",
    "DO 'BEGIN NULL; END';", "DO LANGUAGE plpgsql $x$ BEGIN NULL; END $x$;",
    "CREATE FUNCTION public.zz_z() RETURNS void LANGUAGE plpgsql AS 'BEGIN NULL; END';",
    "CREATE FUNCTION public.zz_w() RETURNS void LANGUAGE plpgsql AS E'BEGIN NULL; END';",
    "SELECT E'\\105XECUTE', E'\\u0045XECUTE';"]
  const acceptate = ['-- ALTER TABLE public.ctc_registru_semnaturi DISABLE TRIGGER USER;', '/* TRUNCATE public.ctc_registru_semnaturi; */',
    "/* nested /* LOCK public.ctc_registru_semnaturi */ */ SELECT 1;"]
  const rauR = refuzate.filter(x => { const e = extrage(cu(x)); return e.ok || !/schimba registrul S0b/.test(e.out) })
  const rauA = acceptate.filter(x => !extrage(cu(x)).ok)
  ok(!rauR.length && !rauA.length, `extractorul: ${refuzate.length} instrucțiuni pe registrul S0b refuzate, ${acceptate.length} comentarii / literali acceptate; abateri: ${[...rauR, ...rauA].join(' | ').slice(0, 200)}`)
  await db.close()
}

console.log('2. comportamentul după aplicare: dry-run-ul de pe clonă + verificări proprii')
{
  const db = await bazaNoua()
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^AMPRENTA_GLOBALA_CITITA inainte: [0-9a-f]{32}/.test(n)) && a.note.some(n => /^20270126a: inceputul schimbarilor la \d+ ms de la BEGIN/.test(n)),
    'migrarea se aplică (pasul „înainte” real; momentul schimbărilor declarat)' + (a.ok ? '' : ': ' + a.eroare))
  ok(eNoua(await stare(db)), 'starea nouă: 8 tabele, 31 funcții, 27 trigger-e, 8 politici; ctc_registru_semnaturi neatins (trigger-ele + CHECK-ul rezervat S0b)')
  // registrul S0b nu e scris de S9a: bifa pe rte a titularului (angajatul 6, RTE pe A) rămâne cu hr_decizie_id NULL (r1 P1: nicio cale de scriere / întoarcere nouă)
  await db.exec(BIFA_TITULAR)
  const bife = (await db.query('SELECT count(*)::int AS n, count(hr_decizie_id)::int AS h FROM public.ctc_registru_semnaturi')).rows[0]
  ok(bife.n === 1 && bife.h === 0, `bifa S0b pe rte: hr_decizie_id rămâne NULL (${JSON.stringify(bife)})`)
  const d = await dry(db)
  d.lipsa.forEach(x => console.log('     lipsă: ' + x)); if (d.eroare) console.log('     ' + d.eroare)
  ok(d.ok, `dry-run: ${BLOCURI_DRY.length} blocuri OK, ROLLBACK, nimic rămas`)
  // contul restrâns: P1 (A) nepermis — propunerea / verificarea = 42501, nu listă goală; proiectul B citit
  const r1 = await ca(db, 'RESTRANS', 'SELECT count(*)::int AS n FROM public.fn_ctc_sudori_propune(1, NULL, NULL, 50)')
  const r2 = await ca(db, 'RESTRANS', 'SELECT count(*)::int AS n FROM public.fn_ctc_sudori_propune(2, NULL, NULL, 50)')
  ok(r1.code === '42501' && r2.rows?.[0]?.n === 1, `contul restrâns: cartea A = 42501, cartea B = 1 sudură (${r1.code} / ${JSON.stringify(r2.rows || r2.code)})`)
  // anon: fără EXECUTE pe RPC-uri; fără drept = 42501 (nu listă goală)
  const an = await ca(db, null, 'SELECT * FROM public.fn_ctc_sudori_persoane()', [], { rol: 'anon' })
  const ni = await ca(db, 'NIMIC', 'SELECT * FROM public.fn_ctc_sudori_persoane()')
  ok(an.code === '42501' && ni.code === '42501', `anon / cont fără modul: 42501 (${an.code} / ${ni.code})`)
  // celula de poanson: tabelul de cazuri scris de mână (decizia 2)
  const cazuri = [['AB1/CD2', ['AB1', 'CD2']], ['ab1 + cd2', ['AB1', 'CD2']], ['CD2,AB1', ['AB1', 'CD2']], ['AB1  CD2', ['AB1', 'CD2']], ['AB1', ['AB1']],
    ['/AB1/', ['AB1']], ['AB1;CD2', null], ['AB1/?', null], ['', null], [null, null], [' / ', null], ['P-1.2', ['P-1.2']], ['A'.repeat(20), ['A'.repeat(20)]], ['A'.repeat(21), null],
    ['AB1\tCD2', ['AB1', 'CD2']], ['AB1//CD2', ['AB1', 'CD2']], ['-AB', null], ['AB1 / CD2 / AB1', ['AB1', 'CD2']]]
  const ab = []
  for (const [c, ast] of cazuri) {
    const r = (await db.query('SELECT public.fn_ctc_poansoane_parseaza($1) AS v', [c])).rows[0].v
    if (JSON.stringify(r) !== JSON.stringify(ast)) ab.push(`${JSON.stringify(c)} → ${JSON.stringify(r)} (aștepta ${JSON.stringify(ast)})`)
  }
  ab.forEach(x => console.log('     ' + x))
  ok(ab.length === 0, `desfacerea celulei de poanson pe ${cazuri.length} cazuri scrise de mână`)
  // rolurile = lista registrului S0b (scrisă de mână aici), partiția pe surse
  const o = (await db.query(`SELECT public.fn_ctc_sudare_optiuni() AS o`)).rows[0].o
  ok(JSON.stringify(o.roluri) === JSON.stringify(['ctc', 'sef_santier', 'rte', 'rts', 'diriginte', 'proiectant', 'isc', 'examinator_vt', 'controlor', 'subcontractor'])
    && JSON.stringify(o.roluri_hr) === JSON.stringify({ rte: ['RTE', 'RTE_MEC'], rts: ['RTS'], sef_santier: ['SEF_SANTIER'] }) && JSON.stringify(o.roluri_rubrica) === '["ctc"]',
  'rolurile și sursele lor (deciziile 6 + 7) = lista scrisă de mână')
  const re = await livreaza(db, MIG)
  ok(!re.ok && /reaplicare/.test(re.eroare), 'reaplicarea = refuz: ' + (re.eroare || 'APLICAT').slice(0, 100))
  const s0 = await stare(db)
  await db.exec(DATE_S9A)
  const s1 = await stare(db)
  const v = await revino(db)
  // DATE_S9A = un poanson + cheia lui de intenție = 2 rânduri
  ok(!v.ok && /exista 2 randuri in tabelele S9a/.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s1), 'revenirea cu date S9a = refuz, nimic schimbat: ' + (v.eroare || 'APLICAT').slice(0, 110))
  ok(JSON.stringify(s0) === JSON.stringify(s1), 'datele nu schimbă obiectele')
  const vs0b = await livreaza(db, REV_S0B, { nume: NUME_S0B + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  ok(!vs0b.ok, 'revenirea S0b cât S9a e aplicată = refuz: ' + (vs0b.eroare || 'APLICAT').slice(0, 110))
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
  ok(g.ok && G && total === listaObiecte(manifest).length && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270126a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier: obiectele noi „creat”; „schimbat” / „sters” DOAR pe ctc_registru_semnaturi (CHECK + trigger) și
  // ștampilele porților (comentarii recalculate identic = nimic); nimic din HR / Izometrie / S0a
  const numeRel = revizuit.filter(x => x.startsWith('relatie\t')).map(x => x.split('\t')[1])
  const numeFn = revizuit.filter(x => x.startsWith('functie\t')).map(x => x.split('\t')[1])
  const schimbate = revizuit.filter(x => /\tschimbat$/.test(x)), sterse = revizuit.filter(x => /\tsters$/.test(x))
  ok(TABELE.every(t => numeRel.includes(`relatie public.${t}`)) && numeFn.length === 31, `lista revizuită: cele 8 tabele + cele 31 de funcții noi (${revizuit.length} rânduri)`)
  ok(schimbate.length === 0 && sterse.length === 0 && revizuit.every(x => /\tcreat$/.test(x)),
    `niciun obiect existent „schimbat” / „sters” (registrul S0b, HR, Izometria, S0a neatinse): ${[...schimbate, ...sterse].join(' | ').slice(0, 200)}`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !l.startsWith('trigger\t')).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'manifest fără rândurile trigger-elor = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_LIVRARE} ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
  `livrarea aprobată: diferența = manifestul; PLAFON_TIMP (${PLAFON_LIVRARE}); LOCK_TINUT declarat` + (j.ok ? '' : ': ' + j.eroare))
  ok(eNoua(await stare(b)), 'după livrarea aprobată: obiectele noi există')
  ok(JSON.stringify((await stare(b)).stampile) === JSON.stringify(s0.stampile), 'ștampilele porților recalculate = cele de dinainte (nimic izo_ schimbat)')
  const d = await dry(b)
  ok(d.ok, 'dry-run după livrarea prin runner: OK, nimic rămas' + (d.eroare ? ': ' + d.eroare : ''))
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_drept FAIL/.test(ef || ''), 'dry-run pe baza fără 20270126a = eșec (t_drept): ' + (ef || 'TRECE').slice(0, 90))
  await fara.close(); await b.close()
}

console.log('4. refuzurile migrării (pe bază nouă, nimic schimbat) și revenirea')
const S0A_DREPT_SCHIMBAT = `CREATE OR REPLACE FUNCTION public.fn_ctc_carte_drept(p_carte bigint, p_scriere boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT public.fn_ctc_drept(p_scriere) $f$`
for (const [eticheta, opt, motiv, pregatire, s0b] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 2000', { plafon: 2000, marcajPlafon: 2000 }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul standard 5000', { plafon: 5000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa: 5000\/session marcaj 5000:\d+ \(cerut 15000\/session/],
  ['plafonul 15000 cu marcajul 5000', { plafon: 15000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa: 15000\/session marcaj 5000:\d+ /],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['porțile Izometrie roșii', {}, /portile Izometrie nu sunt verzi inainte/, `CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e2}'::text[] $f$`],
  ['S0b neaplicată', {}, /lipseste ctc_carti \/ ctc_registru_semnaturi/, null, false],
  ['dreptul pe carte S0a schimbat', {}, /\(S0b\) \/ fn_executie_proiect_permis lipsesc sau nu au amprentele livrate/, S0A_DREPT_SCHIMBAT],
  ['fn_executie_proiect_permis cu EXECUTE pentru anon', {}, /lipsesc sau nu au amprentele livrate/, 'GRANT EXECUTE ON FUNCTION public.fn_executie_proiect_permis(bigint, boolean) TO anon'],
  ['o fn_ctc_ străină necunoscută', {}, /functii fn_ctc_ straine necunoscute .*: fn_ctc_zz/, `CREATE FUNCTION public.fn_ctc_zz() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$`],
  ['un obiect al migrării există deja (tabel cu prefixul)', {}, /obiectele exista deja/, 'CREATE TABLE public.ctc_sudura_vechi (id int)'],
  ['alt trigger pe ctc_registru_semnaturi', {}, /postconditie: triggerele ctc_registru_semnaturi/, 'CREATE TRIGGER trg_zz BEFORE INSERT ON public.ctc_registru_semnaturi FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()'],
  ['CHECK-ul rezervat S0b schimbat', {}, /postconditie: CHECK-urile \/ politica ctc_registru_semnaturi/,
    'ALTER TABLE public.ctc_registru_semnaturi DROP CONSTRAINT ctc_registru_semnaturi_hr_decizie_s9a_ck; ALTER TABLE public.ctc_registru_semnaturi ADD CONSTRAINT ctc_registru_semnaturi_hr_decizie_s9a_ck CHECK (hr_decizie_id IS NULL OR hr_decizie_id > 0)'],
  ['politica bifelor deschisă', {}, /postconditie: CHECK-urile \/ politica ctc_registru_semnaturi/, 'ALTER POLICY ctc_registru_semnaturi_select ON public.ctc_registru_semnaturi USING (true)'],
  ['coloană citită cu alt tip', {}, /coloana izo_suduri\.poanson lipseste sau are alt tip/, 'ALTER TABLE public.izo_suduri ALTER COLUMN poanson TYPE varchar(50)'],
  ['coloană citită lipsă (HR)', {}, /coloana hr_decizii\.data_efect_pana lipseste/, 'ALTER TABLE public.hr_decizii DROP COLUMN data_efect_pana'],
]) {
  const b = await bazaNoua({ s0b: s0b !== false })
  if (pregatire) await b.exec(pregatire)
  const inainte = await stare(b).catch(() => null)
  const r = await livreaza(b, MIG, opt)
  const dupa = await stare(b).catch(() => null)
  ok(!r.ok && motiv.test(r.eroare) && JSON.stringify(inainte) === JSON.stringify(dupa), `${eticheta}: refuz, nimic schimbat (${(r.eroare || 'APLICAT').slice(0, 120)})`)
  await b.close()
}
{
  const db = await bazaNoua()
  const s0 = await stare(db)
  const a = await livreaza(db, MIG)
  ok(a.ok, 'aplicare pentru revenire')
  const s1 = await stare(db)
  ok(!(await revino(db, REV, { plafon: 5000 })).ok && JSON.stringify(await stare(db)) === JSON.stringify(s1), 'revenirea cu plafonul 5000 = refuz (cere 2000)')
  ok(!(await revino(db, REV, { plafon: 15000 })).ok && JSON.stringify(await stare(db)) === JSON.stringify(s1), 'revenirea cu plafonul 15000 = refuz (cere 2000)')
  ok(!(await revino(db, REV, { nume: NUME })).ok, 'revenirea cu marcajul migrării = refuz')
  ok(!(await revino(db, REV, { marcaj: false })).ok, 'revenirea fără marcaj = refuz')
  const v = await revino(db)
  const s2 = await stare(db)
  ok(v.ok && eVeche(s2) && JSON.stringify(s2) === JSON.stringify(s0), 'revenirea: starea de dinainte EXACT (obiecte, CHECK-ul S0b, trigger-e, ștampile)' + (v.ok ? '' : ': ' + v.eroare))
  const v2 = await revino(db)
  ok(!v2.ok && /lipseste un tabel al migrarii/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok, 're-aplicarea după revenire' + (a2.ok ? '' : ': ' + a2.eroare))
  const d = await dry(db)
  ok(d.ok, 're-aplicarea după revenire + dry-run' + (d.eroare ? ': ' + d.eroare : ''))
  const v3 = await revino(db)
  const vs0b = await livreaza(db, REV_S0B, { nume: NUME_S0B + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  ok(v3.ok && vs0b.ok, 'revenirea S9a, apoi a S0b: lanțul se desface în ordine' + (vs0b.ok ? '' : ': ' + vs0b.eroare))
  await db.close()
}
// deriva după livrare / datele: revenirea refuză cu câmpul numit, nimic șters
for (const [nume, pregatire, re] of [
  ['funcție schimbată', `CREATE OR REPLACE FUNCTION public.fn_ctc_poansoane_parseaza(p_celula text) RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$ SELECT NULL::text[] $f$;`,
    /\(fn_ctc_poansoane_parseaza\): corp_md5: are [0-9a-f]{32}, livrat [0-9a-f]{32}$/],
  ['GRANT în plus către service_role', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_sudori_persoane() TO service_role;', /\(fn_ctc_sudori_persoane\): acl: are authenticated:EXECUTE, postgres:EXECUTE, service_role:EXECUTE/],
  ['unealta internă cu EXECUTE pentru authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_titulari_interne(bigint, text, date) TO authenticated;', /\(fn_ctc_titulari_interne\): acl: are authenticated:EXECUTE, postgres:EXECUTE, livrat postgres:EXECUTE$/],
  ['garda poansoanelor dezactivată', 'ALTER TABLE public.ctc_poansoane DISABLE TRIGGER trg_ctc_sudare_poanson_garda;', /trigger-ul ctc_poansoane\.trg_ctc_sudare_poanson_garda nu e cel din 20270126a/],
  ['alt obiect depinde de o funcție', `CREATE FUNCTION public.zz_foloseste() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT public.fn_ctc_sudare_optiuni() $f$;`, /alte obiecte depind de functia fn_ctc_sudare_optiuni/],
  ['alt view peste un tabel nou', `CREATE VIEW public.zz_v AS SELECT id FROM public.ctc_poansoane;`, /alte obiecte \(FK \/ view\) depind de tabelele migrarii/],
  ['politica schimbată', `DROP POLICY ctc_poansoane_select ON public.ctc_poansoane; CREATE POLICY ctc_poansoane_select ON public.ctc_poansoane FOR SELECT TO authenticated USING (true);`, /tabelul ctc_poansoane: RLS \/ proprietar \/ drepturi \/ politica/],
  ['un index lipsă', 'DROP INDEX public.ctc_poansoane_cod_ix', /indexurile tabelelor S9a nu sunt cele livrate/],
  ['date S9a', DATE_S9A, /exista 2 randuri in tabelele S9a/],
]) {
  const db = await bazaNoua()
  await livreaza(db, MIG)
  await db.exec(pregatire)
  const s = await stare(db)
  const v = await revino(db)
  ok(!v.ok && re.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `revenirea refuză (${nume}), nimic șters: ${(v.eroare || 'APLICAT').slice(0, 140)}`)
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
  ['M1 scrierea procedurilor fără dreptul de scriere', [["  IF NOT public.fn_ctc_drept(true) THEN\n    RAISE EXCEPTION 'ctc: registrul poansoanelor cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';\n  END IF;\n  IF v_cod",
    "  IF NOT public.fn_ctc_drept(false) THEN\n    RAISE EXCEPTION 'ctc: registrul poansoanelor cere dreptul de scriere în modulul CTC' USING ERRCODE = '42501';\n  END IF;\n  IF v_cod"]]],
  ['M2 suprapunerea poansoanelor acceptată', [["          AND x.de_la <= coalesce(NEW.pana_la, 'infinity'::date) AND NEW.de_la <= coalesce(x.pana_la, 'infinity'::date)) THEN", '          AND false) THEN']]],
  ['M3 separatorul „;” acceptat', [["    'poanson_separatori', '[/,+[:space:]]+',", "    'poanson_separatori', '[/,+;[:space:]]+',"]]],
  ['M4 un fragment invalid ignorat (celula parțială)', [["              WHEN EXISTS (SELECT 1 FROM f, o WHERE f.v !~ (o.j ->> 'poanson_re')) THEN NULL\n", '']]],
  ['M5 reîncercarea cu aceeași cheie = cerere nouă', [['  IF v_n = 1 THEN RETURN NULL; END IF;', '  RETURN NULL;']]],
  ['M6 aceeași cheie cu altă cerere acceptată', [['v_i.operatie IS DISTINCT FROM p_operatie OR v_i.amprenta IS DISTINCT FROM p_amprenta OR', 'v_i.operatie IS DISTINCT FROM p_operatie OR']]],
  ['M7 domeniul corectat fără CAS', [["  IF v_v.versiune IS DISTINCT FROM p_versiune_curenta THEN\n    RAISE EXCEPTION 'ctc: domeniul", "  IF false THEN\n    RAISE EXCEPTION 'ctc: domeniul"]]],
  ['M8 execuția creată de două ori (CAS scos)', [["  IF v_e.id IS DISTINCT FROM p_executie OR v_e.versiune IS DISTINCT FROM p_versiune THEN\n    RAISE EXCEPTION 'ctc: execuția", "  IF false THEN\n    RAISE EXCEPTION 'ctc: execuția"]]],
  ['M8b CAS doar pe versiune (corectura întârziată scrie peste execuția recreată)', [["  IF v_e.id IS DISTINCT FROM p_executie OR v_e.versiune IS DISTINCT FROM p_versiune THEN\n    RAISE EXCEPTION 'ctc: execuția",
    "  IF (p_versiune IS NULL AND v_e.id IS NOT NULL) OR v_e.versiune IS DISTINCT FROM p_versiune THEN\n    RAISE EXCEPTION 'ctc: execuția"]]],
  ['M9 sudura altui proiect / restrâns acceptată', [["  IF v_proiect IS NULL OR NOT public.fn_executie_proiect_permis(v_proiect, false) THEN\n    RAISE EXCEPTION 'ctc: execuțiile cer", "  IF v_proiect IS NULL THEN\n    RAISE EXCEPTION 'ctc: execuțiile cer"]]],
  ['M10 autorizația altei persoane acceptată', [['          AND a.employee_id::bigint IS NOT DISTINCT FROM p_employee::bigint AND a.extern_id::bigint IS NOT DISTINCT FROM p_extern) THEN', ') THEN']]],
  ['M11 poansonul altei persoane acceptat', [["    PERFORM 1 FROM public.ctc_poansoane x WHERE x.id = p_poanson AND x.stare = 'activa'\n       AND x.employee_id IS NOT DISTINCT FROM p_employee AND x.extern_id IS NOT DISTINCT FROM p_extern FOR KEY SHARE;",
    "    PERFORM 1 FROM public.ctc_poansoane x WHERE x.id = p_poanson AND x.stare = 'activa' FOR KEY SHARE;"]]],
  ['M12 valabilitatea fără expirare (expirata = trecut)', [["                             WHEN NOT sd.a_fara AND sd.a_exp IS NOT NULL AND sd.a_exp < sd.data_executie THEN jsonb_build_array('neconcordanta', 'expirata_la_executie')\n", '']]],
  ['M13 procesul necomparat (orice proces acoperit)', [["                       WHEN sd.w_proc <@ sd.d_proc THEN jsonb_build_array('trecut', 'proces_acoperit')", "                       WHEN true THEN jsonb_build_array('trecut', 'proces_acoperit')"]]],
  ['M14 corectura CTC ignorată (doar procedura)', [['           coalesce(ex.procedee_ctc, pr.procedee) AS w_proc,', '           pr.procedee AS w_proc,']]],
  ['M15 data lipsă = trecut', [["                             WHEN sd.data_executie IS NULL THEN jsonb_build_array('necunoscut', 'data_executie_lipsa')\n", "                             WHEN sd.data_executie IS NULL THEN jsonb_build_array('trecut', 'data_executie_lipsa')\n"]]],
  ['M16 sfârșitul deciziei înlocuite nederivat', [['least(d.data_efect_pana, d.succ_efect - 1),\n', 'd.data_efect_pana,\n']]],
  ['M17 ctc din decizia HR CTC_QC (nu din rubrică)', [["'roluri_hr', jsonb_build_object('rte', jsonb_build_array('RTE', 'RTE_MEC'), 'rts', jsonb_build_array('RTS'), 'sef_santier', jsonb_build_array('SEF_SANTIER')),",
    "'roluri_hr', jsonb_build_object('rte', jsonb_build_array('RTE', 'RTE_MEC'), 'rts', jsonb_build_array('RTS'), 'sef_santier', jsonb_build_array('SEF_SANTIER'), 'ctc', jsonb_build_array('CTC_QC')),"]]],
  ['M18 procedura „fără expirare” fără emitere = trecut (ordinea veche)', [["                WHEN pr.data_emitere IS NULL THEN jsonb_build_array('necunoscut', 'procedura_emitere_lipsa')\n                WHEN pr.fara_expirare THEN jsonb_build_array('trecut', 'procedura_fara_expirare')\n",
    "                WHEN pr.fara_expirare THEN jsonb_build_array('trecut', 'procedura_fara_expirare')\n                WHEN pr.data_emitere IS NULL THEN jsonb_build_array('necunoscut', 'procedura_emitere_lipsa')\n"]]],
  ['M31 închiderea poansonului fără CAS (o cerere veche suprascrie sfârșitul)', [["  IF v_x.pana_la IS DISTINCT FROM p_pana_la_citit THEN", '  IF false THEN']]],
  ['M32 scanul procedurii fără CAS (o cerere veche înlocuiește scanul)', [["  IF v_p.fisier_path IS DISTINCT FROM p_cale_citita THEN", '  IF false THEN']]],
  ['M19 cursorul verificării doar pe execuție (sudorii rămași se pierd)', [['   WHERE p_dupa IS NULL OR (vf.id, coalesce(vf.sudor_id, 0)) > (p_dupa, p_dupa_sudor)', '   WHERE p_dupa IS NULL OR vf.id > p_dupa']]],
  ['M19b plafonul paginii pe execuții, nu pe rânduri', [['   ORDER BY vf.id, coalesce(vf.sudor_id, 0) LIMIT p_limita;', '   ORDER BY vf.id, coalesce(vf.sudor_id, 0);']]],
  ['M20 execuția pe o sudură anulată', [["    IF v_s.proiect_id IS NULL OR v_s.stare = 'anulata' THEN", '    IF v_s.proiect_id IS NULL THEN']]],
  ['M21 retragerea execuției cu sudori activi', [["  IF EXISTS (SELECT 1 FROM public.ctc_sudura_sudori z WHERE z.executie_id = p_executie AND z.stare = 'activa') THEN\n    RAISE EXCEPTION", "  IF false THEN\n    RAISE EXCEPTION"]]],
  ['M22 istoricul nu se scrie la corectură', [['CREATE TRIGGER trg_ctc_sudare_istoric_executie AFTER UPDATE ON public.ctc_sudura_executii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_istoric_scrie();\n', '']]],
  ['M23 politica execuțiilor fără accesul pe proiect', [['CREATE POLICY ctc_sudura_executii_select ON public.ctc_sudura_executii FOR SELECT TO authenticated\n  USING (public.fn_ctc_drept(false) AND public.fn_executie_proiect_permis(proiect_id, false));',
    'CREATE POLICY ctc_sudura_executii_select ON public.ctc_sudura_executii FOR SELECT TO authenticated\n  USING (public.fn_ctc_drept(false));']]],
  ['M24 propunerea fără data de referință (toți titularii codului)', [['                                   AND (r.data_ref IS NULL OR (p.de_la <= r.data_ref AND (p.pana_la IS NULL OR r.data_ref <= p.pana_la)))', '']]],
  ['M25 WPS pe un WPQR retras', [["  SELECT count(*) INTO v_n FROM (SELECT x.id FROM public.ctc_proceduri_sudare x WHERE x.id = ANY (v_wpqr) AND x.tip = 'wpqr' AND x.stare = 'activa' FOR KEY SHARE) AS q;",
    "  SELECT count(*) INTO v_n FROM (SELECT x.id FROM public.ctc_proceduri_sudare x WHERE x.id = ANY (v_wpqr) AND x.tip = 'wpqr' FOR KEY SHARE) AS q;"]]],
  ['M26 zecimalele în plus rotunjite în tăcere', [["  IF p_grosime_min <> round(p_grosime_min, 2) OR p_grosime_max <> round(p_grosime_max, 2) OR p_diametru_min <> round(p_diametru_min, 1)\n     OR p_diametru_max <> round(p_diametru_max, 1) THEN\n    RAISE EXCEPTION 'ctc: grosimea are cel mult 2 zecimale, diametrul cel mult 1' USING ERRCODE = '22023';\n  END IF;\n  IF p_wpqr", '  IF p_wpqr']]],
  ['M27 domeniul procedurii modificabil (garda)', [["  IF to_jsonb(NEW) - 'fisier_path' - 'stare' - 'motiv_retragere' - 'retrasa_de' - 'retrasa_la'\n     IS DISTINCT FROM to_jsonb(OLD) - 'fisier_path' - 'stare' - 'motiv_retragere' - 'retrasa_de' - 'retrasa_la' THEN", '  IF false THEN']]],
  ['M28 vizualizarea propunerii fără dreptul pe proiect', [["  IF NOT public.fn_ctc_carte_drept(p_carte, false) OR v_proiect IS NULL OR NOT public.fn_executie_proiect_permis(v_proiect, false) THEN\n    RAISE EXCEPTION 'ctc: sudurile cărții",
    "  IF NOT public.fn_ctc_carte_drept(p_carte, false) OR v_proiect IS NULL THEN\n    RAISE EXCEPTION 'ctc: sudurile cărții"]]],
  ['M29 scanul fără fișier în arhivă', [["  IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'ctc-documente' AND o.name = p_cale) THEN", '  IF false THEN']]],
  ['M30 perioada RTS fără dată = sigură', [['         (d.data_efect IS NOT NULL AND d.employee_id IS NOT NULL AND NOT d.succ_fara_data', '         (d.employee_id IS NOT NULL AND NOT d.succ_fara_data']]],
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
for (const [nume, inl, re] of [
  ['S1 SELECT pentru anon pe un tabel nou', [['  public.ctc_sudura_sudori, public.ctc_sudare_intentii, public.ctc_sudare_istoric TO authenticated;', '  public.ctc_sudura_sudori, public.ctc_sudare_intentii, public.ctc_sudare_istoric TO authenticated;\nGRANT SELECT ON public.ctc_poansoane TO anon;']], /postconditie: tabelul ctc_poansoane/],
  ['S2 RPC-ul execuției SECURITY INVOKER', [['RETURNS public.ctc_sudura_executii\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$\nDECLARE v_rez bigint; v_proiect bigint;', 'RETURNS public.ctc_sudura_executii\nLANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$\nDECLARE v_rez bigint; v_proiect bigint;']], /postconditie: functia public\.fn_ctc_executie_salveaza/],
  ['S3 fără trigger-ul de refuz al ștergerii', [['CREATE TRIGGER trg_ctc_sudare_executii_fara_stergere BEFORE DELETE ON public.ctc_sudura_executii FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_sudare_refuz_stergere();\n', '']], /postconditie: trigger-ul ctc_sudura_executii\.trg_ctc_sudare_executii_fara_stergere/],
  ['S4 politica execuțiilor deschisă', MUTANTI.find(m => m[0].startsWith('M23'))[1], /postconditie: politica de citire a tabelului ctc_sudura_executii/],
  ['S5 USAGE pe o secvență pentru authenticated', [['CREATE POLICY ctc_proceduri_sudare_select', 'GRANT USAGE ON SEQUENCE public.ctc_poansoane_id_seq TO authenticated;\nCREATE POLICY ctc_proceduri_sudare_select']], /postconditie: secventele tabelelor noi/],
  ['S6 unealta internă cu EXECUTE pentru authenticated', [['COMMENT ON FUNCTION public.fn_ctc_titulari_interne(bigint, text, date)', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_titulari_interne(bigint, text, date) TO authenticated;\nCOMMENT ON FUNCTION public.fn_ctc_titulari_interne(bigint, text, date)']], /postconditie: functia public\.fn_ctc_titulari_interne/],
  ['S7 o funcție nouă cheamă altceva (fn_ctc_autorizatii_drept)', [["  IF NOT public.fn_ctc_drept(false) THEN\n    RAISE EXCEPTION 'ctc: sudorii cer acces la modulul CTC' USING ERRCODE = '42501';",
    "  IF NOT public.fn_ctc_drept(false) OR public.fn_ctc_autorizatii_drept() IS NULL THEN\n    RAISE EXCEPTION 'ctc: sudorii cer acces la modulul CTC' USING ERRCODE = '42501';"]], /cheama in afara .*: (public\.)?fn_ctc_autorizatii_drept\(\)/],
  ['S8 o funcție nouă cheamă fn_izo_ (închiderea porții E2)', [["  IF NOT public.fn_ctc_drept(false) THEN\n    RAISE EXCEPTION 'ctc: sudorii cer acces la modulul CTC' USING ERRCODE = '42501';",
    "  IF NOT public.fn_ctc_drept(false) OR 'fn_izo_x' IS NULL THEN\n    RAISE EXCEPTION 'ctc: sudorii cer acces la modulul CTC' USING ERRCODE = '42501';"]], /cod dinamic \/ fn_izo_/],
  ['S9 indexul execuțiilor fără filtrul „activa”', [["CREATE UNIQUE INDEX ctc_sudura_executii_cheie_uq ON public.ctc_sudura_executii (sudura_id, remediere) WHERE stare = 'activa';", 'CREATE UNIQUE INDEX ctc_sudura_executii_cheie_uq ON public.ctc_sudura_executii (sudura_id, remediere);']], /postconditie: indexul unic ctc_sudura_executii_cheie_uq/],
  ['S10 un trigger nou pe registrul S0b', [['-- ─── 10. Postcondiții', 'CREATE TRIGGER trg_zz BEFORE INSERT ON public.ctc_registru_semnaturi FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();\n-- ─── 10. Postcondiții']], /postconditie: triggerele ctc_registru_semnaturi/],
  ['S11 CHECK-ul rezervat S0b relaxat', [['-- ─── 10. Postcondiții', 'ALTER TABLE public.ctc_registru_semnaturi DROP CONSTRAINT ctc_registru_semnaturi_hr_decizie_s9a_ck;\nALTER TABLE public.ctc_registru_semnaturi ADD CONSTRAINT ctc_registru_semnaturi_hr_decizie_s9a_ck CHECK (hr_decizie_id IS NULL OR hr_decizie_id > 0);\n-- ─── 10. Postcondiții']], /postconditie: CHECK-urile \/ politica ctc_registru_semnaturi/],
  ['S12 un rol în plus în listă', [["'roluri', jsonb_build_array('ctc', 'sef_santier', 'rte', 'rts', 'diriginte', 'proiectant', 'isc', 'examinator_vt', 'controlor', 'subcontractor'),\n    'roluri_hr'",
    "'roluri', jsonb_build_array('ctc', 'sef_santier', 'rte', 'rts', 'diriginte', 'proiectant', 'isc', 'examinator_vt', 'controlor', 'subcontractor', 'rtz'),\n    'roluri_hr'"]], /postconditie: listele rolurilor/],
  ['S13 ștampila porții scrisă literal (nu calculată)', [["  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());\n  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());\n  -- IZO POST",
    "  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());\n  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=0');\n  -- IZO POST"]], /portile Izometrie nu sunt verzi dupa/],
]) {
  const db = await bazaNoua()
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
const SCEN = {
  faraL15: (db, t) => livreaza(db, t, { ag: false }),
  portiRosii: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e2}'::text[] $f$`); return livreaza(db, t) },
  dreptS0a: async (db, t) => { await db.exec(S0A_DREPT_SCHIMBAT); return livreaza(db, t) },
  strainNecunoscut: async (db, t) => { await db.exec(`CREATE FUNCTION public.fn_ctc_zz() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$`); return livreaza(db, t) },
  triggerStrain: async (db, t) => { await db.exec('CREATE TRIGGER trg_zz BEFORE INSERT ON public.ctc_registru_semnaturi FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()'); return livreaza(db, t) },
  revDate: async (db, t) => { await livreaza(db, MIG); await db.exec(DATE_S9A); return revino(db, t) },
  revCorp: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_poansoane_parseaza(p_celula text) RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$ SELECT NULL::text[] $f$;`); return revino(db, t) },
  revTrigger: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER TABLE public.ctc_poansoane DISABLE TRIGGER trg_ctc_sudare_poanson_garda'); return revino(db, t) },
  revDep: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE FUNCTION public.zz_foloseste() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT public.fn_ctc_sudare_optiuni() $f$;`); return revino(db, t) },
  revIndex: async (db, t) => { await livreaza(db, MIG); await db.exec('DROP INDEX public.ctc_poansoane_cod_ix'); return revino(db, t) },
  revPortiRosii: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e2}'::text[] $f$`); return revino(db, t) },
}
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără garda AMPRENTA_GLOBALA', 'mig', [["    RAISE EXCEPTION '20270126a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';\n", '']], 'faraL15'],
  ['P2 migrare: fără PRE-ul porților', 'mig', [["  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN\n    RAISE EXCEPTION '20270126a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();\n  END IF;\n", '']], 'portiRosii'],
  ['P3 migrare: fără cererea amprentelor S0a / S0b', 'mig', [["    RAISE EXCEPTION '20270126a: 20270122a (S0a) / 20270123a (S0b) / fn_executie_proiect_permis lipsesc sau nu au amprentele livrate; S9a se aplica DUPA S0b; nimic schimbat';\n", '']], 'dreptS0a'],
  ['P4 migrare: fără refuzul fn_ctc_ străine necunoscute', 'mig', [['  IF v_necunoscute IS NOT NULL THEN\n', '  IF false THEN\n']], 'strainNecunoscut'],
  ['P5 migrare: fără postcondiția „registrul S0b neatins”', 'mig', [["    RAISE EXCEPTION '20270126a: postconditie: triggerele ctc_registru_semnaturi: %', v_rau;\n", '']], 'triggerStrain'],
  ['R1 revenire: fără refuzul pe date S9a', 'rev', [["  IF v_date > 0 THEN\n    RAISE EXCEPTION '20270126a revenire: exista % randuri in tabelele S9a", "  IF false THEN\n    RAISE EXCEPTION '20270126a revenire: exista % randuri in tabelele S9a"]], 'revDate'],
  ['R3 revenire: fără corp_md5', 'rev', [['     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);', "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);"]], 'revCorp'],
  ['R4 revenire: fără starea trigger-ului', 'rev', [["AND tg.tgtype = r.tip AND tg.tgenabled::text = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0\n                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN\n      RAISE EXCEPTION '20270126a revenire: trigger-ul",
    "AND tg.tgtype = r.tip AND tg.tgqual IS NULL AND tg.tgnargs = 0\n                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN\n      RAISE EXCEPTION '20270126a revenire: trigger-ul"]], 'revTrigger'],
  ['R5 revenire: fără verificarea dependențelor textuale', 'rev', [["                     AND p.prosrc ~ ('[[:<:]]' || r.nume || '[[:>:]]')) THEN", '                     AND false) THEN']], 'revDep'],
  ['R6 revenire: fără definițiile indexurilor', 'rev', [["    RAISE EXCEPTION '20270126a revenire: indexurile tabelelor S9a nu sunt cele livrate';", '    NULL;']], 'revIndex'],
  ['R8 revenire: fără PRE-ul porților', 'rev', [["  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN\n    RAISE EXCEPTION '20270126a revenire: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();\n  END IF;\n", '']], 'revPortiRosii'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro), `${nume} prins: original «${ro.slice(0, 80)}» ≠ mutant «${rm.slice(0, 80)}»`)
}

console.log('6. porțile REALE: poarta E2 a Izometriei cu funcțiile S9a')
{
  const { construiestePortiReale } = await import(pathToFileURL(join(ROOT, 'scripts/pglite/fixturi/porti_reale_e2.mjs')).href)
  const fnS9a = [...MIG.matchAll(/^CREATE FUNCTION public\.fn_ctc_[\s\S]*?\$f\$;$/gm)].map(m => m[0])
  ok(fnS9a.length === 31, `cele 31 de funcții S9a extrase din migrare (${fnS9a.length})`)
  // tabelele citite (izo_suduri, ca pe producție) și tipurile-rând întoarse de RPC-uri există ÎNAINTEA ștampilelor fixture-ului
  const TIPURI = `CREATE TABLE public.izo_suduri (id bigint PRIMARY KEY, proiect_id bigint, tronson_id bigint, nr int, sufix text, stare text, poanson text, data_sudura date);
    ${['ctc_proceduri_sudare', 'ctc_poansoane', 'ctc_autorizatii_domeniu', 'ctc_sudura_executii', 'ctc_sudura_sudori'].map(t => `CREATE TABLE public.${t} (id bigint);`).join(' ')}`
  const { db } = await construiestePortiReale(PGlite, ROOT, TIPURI)
  const lipsa = async () => (await db.query('SELECT public.fn_izo_porti_lipsa() AS v')).rows[0].v
  // ca migrarea: schimbarea, apoi ștampilele calculate, apoi poarta (docs/izometrie/PORTI_REGULA.md)
  const STAMPEAZA = ['fn_izo_porti_definitii:porti', 'fn_izo_porti_e3_definitii:porti_e3', 'fn_izo_porti_e3b_definitii:porti_e3b', 'fn_izo_porti_e4_definitii:porti_e4',
    'fn_izo_porti_e4b_definitii:porti_e4b'].map(x => x.split(':')).map(([f, p]) => `DO $s$ BEGIN EXECUTE format('COMMENT ON FUNCTION public.${f}() IS %L', '${p}=' || public.${f}()); END $s$;`).join('\n')
  ok((await lipsa()).length === 0, 'fixture-ul porților reale: verde înainte')
  await db.exec('SET check_function_bodies = off')
  for (const f of fnS9a) await db.exec(f)
  await db.exec(STAMPEAZA)
  const dupa = await lipsa()
  ok(dupa.length === 0, 'poarta E2 REALĂ rămâne verde cu cele 31 de funcții S9a + ștampilele recalculate (DEFINER-ele care citesc izo_suduri nu intră în închiderea citirilor): ' + JSON.stringify(dupa).slice(0, 200))
  await db.exec(`CREATE FUNCTION public.fn_ctc_zz_mutant() RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT count(*) FROM public.izo_importuri $f$`)
  await db.exec(STAMPEAZA)
  const rosu = await lipsa()
  ok(rosu.some(x => /DEFINER din afara registrului/.test(x)), 'mutant: un DEFINER care citește registrul Izometriei face poarta E2 roșie și după reștampilare (poarta e vie): ' + JSON.stringify(rosu).slice(0, 160))
  await db.exec('DROP FUNCTION public.fn_ctc_zz_mutant()')
  await db.exec(STAMPEAZA)
  ok((await lipsa()).length === 0, 'fără mutant: din nou verde')
  await db.exec(`CREATE FUNCTION public.fn_ctc_zz_mutant2() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT public.fn_izo_porti_definitii() IS NOT NULL $f$`)
  await db.exec(STAMPEAZA)
  const rosu2 = await lipsa()
  ok(rosu2.some(x => /DEFINER din afara registrului/.test(x)), 'mutant: un DEFINER care cheamă fn_izo_* face poarta E2 roșie: ' + JSON.stringify(rosu2).slice(0, 160))
  await db.close()
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
