// Proba LOCALĂ a migrării 20270129a (CTC S6: registrul subtraversărilor) pe PGlite — NU atinge nicio bază reală.
// Baza = producția de azi (02.12.2026) pe felia citită: scheletele S0a / S0b / S9a + migrările 20270122a, 20270123a (plafon 5000), 20270126a (plafon
//   extins 15000) și 20270127a (5000) REALE, livrate prin pașii runnerului (ca scripts/pglite/test_ctc_poanson_separator_local.mjs). 20270129a rulează ca
//   runnerul: plafonul EXTINS 15000 + marcajele prologului + PAȘII REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin); revenirea cu 2000.
// 0. Validatorul runnerului (15000 + --plafon-extins / 2000), fișierele LF fără BOM, detectorul porților Izometrie (declarația „neatins”, fără ritual).
// 1. Amprentele cerute în $pre$ = corpurile din TEXTUL migrărilor S0a / 20261209a (sursă independentă) și = baza; lista v_straine = cele 80 de nume (28 +
//    proprii S0b + proprii S9a, citite din revenirile lor); detaliul funcțiilor + indexurile din revenire = calculate (--scrie-detalii le rescrie).
// 2. Comportamentul = dry-run-ul de pe clonă (blocurile + TOTUL OK, ROLLBACK, nimic rămas) + verificări proprii (contul restrâns, anon, listele).
// 3. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită supabase/tests/<NUME>.l15.obiecte.tsv (--scrie-obiecte o rescrie); GLOBAL greșit / manifest
//    incomplet = refuzul RUNNERULUI; livrarea aprobată + garda finală.
// 4. Refuzurile migrării (nimic schimbat) și ale revenirii; aplicare → revenire → reaplicare; revenirea refuză cu date / derivă; lanțul S6 → S9a desfăcut în ordine.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: dry-run-ul îi prinde), structurali (postcondițiile îi prind), pe gărzile de stare.
// 6. Poarta E2 REALĂ a Izometriei rămâne verde cu funcțiile S6 (nu citesc registrul, nu cheamă fn_izo_*).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_ctc_subtraversari_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>, implicit .tmp/pglite; --scrie-obiecte / --scrie-detalii rescriu lista L15 / detaliile revenirii)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 's6_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270129a_ctc_subtraversari', NUME_REV = NUME + '_ROLLBACK'
const NUME_S0A = '20270122a_ctc_carte_schelet', NUME_S0B = '20270123a_ctc_registru_documente', NUME_S9A = '20270126a_ctc_wps_sudori', NUME_S9AP = '20270127a_ctc_poanson_separator'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_PREVIEW = `supabase/tests/${NUME}_preview.sql`
const F_CONC = `supabase/tests/${NUME}_concurenta.sh`
const SCHELET_S0A = citeste('supabase/tests/20270122a_ctc_carte_schelet_schelet.sql'), SCHELET_S0B = citeste(`supabase/tests/${NUME_S0B}_schelet.sql`)
const SCHELET_S9A = citeste(`supabase/tests/${NUME_S9A}_schelet.sql`)
const MIG_S0A = citeste(`supabase/migrations/${NUME_S0A}.sql`), MIG_S0B = citeste(`supabase/migrations/${NUME_S0B}.sql`), MIG_S9A = citeste(`supabase/migrations/${NUME_S9A}.sql`)
const MIG_S9AP = citeste(`supabase/migrations/${NUME_S9AP}.sql`)
const REV_S0B = citeste(`supabase/revenire/${NUME_S0B}_ROLLBACK.sql`), REV_S9A = citeste(`supabase/revenire/${NUME_S9A}_ROLLBACK.sql`), REV_S9AP = citeste(`supabase/revenire/${NUME_S9AP}_ROLLBACK.sql`)
const DRY = citeste(F_DRY)
let MIG = citeste(F_MIG), REV = citeste(F_REV)
// funcțiile fn_ctc_ străine, EXACT după nume: autorizațiile (5), rubrica S2b (2), scheletul S0a (21) — scrise de mână — + registrul S0b (21) și S9a (31),
// citite din revenirile lor (sursă independentă de migrarea S6)
const STRAINE_S0A = ['fn_ctc_autorizatii_drept', 'fn_ctc_autorizatii_sudori', 'fn_ctc_autorizatie_fisier', 'fn_ctc_autorizatii_ndt',
  'fn_ctc_autorizatie_ndt_fisier', 'fn_ctc_responsabil_adauga', 'fn_ctc_responsabil_retrage',
  'fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_ctc_config_optiuni', 'fn_ctc_config_valori', 'fn_ctc_pccvi_tipuri',
  'fn_ctc_numerotare_valida', 'fn_ctc_volume_valide', 'fn_ctc_segmente_valide', 'fn_ctc_config_setari_valide',
  'fn_ctc_unitate_garda', 'fn_ctc_pccvi_garda', 'fn_ctc_config_garda', 'fn_ctc_confirmare_garda', 'fn_ctc_carti_proiect_inghetat',
  'fn_ctc_refuz_stergere', 'fn_ctc_config_noua', 'fn_ctc_unitate_adauga', 'fn_ctc_unitate_retrage', 'fn_ctc_pccvi_rand_salveaza',
  'fn_ctc_pccvi_amprenta', 'fn_ctc_pccvi_confirma']
const proprii = t => { const m = /v_proprii constant text\[\] := ARRAY\[([^\]]*)\]/.exec(t); return m[1].split(',').map(x => x.trim().replace(/'/g, '')) }
const PROPRII_S0B = proprii(REV_S0B), PROPRII_S9A = proprii(REV_S9A)
const STRAINE = [...STRAINE_S0A, ...PROPRII_S0B, ...PROPRII_S9A]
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
const PLAFON_STANDARD = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_LIVRARE = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_EXTINS_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_REVENIRE = 2000
const garda = (nume, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), nume, String(plafon), final], { encoding: 'utf8' })

const U = {
  OWNER: '00000000-0000-4000-8000-0000000009b1', VIEWER: '00000000-0000-4000-8000-0000000009b2', EDITOR: '00000000-0000-4000-8000-0000000009b3',
  RESTRANS: '00000000-0000-4000-8000-0000000009b4', NIMIC: '00000000-0000-4000-8000-0000000009b5',
}
// aceleași date ca probele 20270126a / 20270127a (baza comună a lanțului); RESTRANS = editor CTC restrâns în Execuție la proiectul B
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
// baza = producția de azi: S0a + S0b (5000) + S9a (15000) + S9a+ (5000) aplicate prin runner
async function bazaNoua({ s0a = true } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET_S0A); await db.exec(SCHELET_S0B); await db.exec(SCHELET_S9A); await db.exec(DATE)
  const lant = s0a ? [[NUME_S0A, MIG_S0A, PLAFON_STANDARD], [NUME_S0B, MIG_S0B, PLAFON_STANDARD], [NUME_S9A, MIG_S9A, PLAFON_LIVRARE], [NUME_S9AP, MIG_S9AP, PLAFON_STANDARD]] : []
  for (const [n, t, p] of lant) {
    const a = await livreaza(db, t, { nume: n, plafon: p })
    if (!a.ok) throw new Error(`${n} nu se aplică pe schelet: ` + a.eroare)
  }
  return db
}

const TABELE = ['ctc_subtraversari', 'ctc_subtraversari_intentii', 'ctc_subtraversari_istoric']
const stare = async db => (await db.query(`SELECT
    (SELECT string_agg(relname::text, ',' ORDER BY relname::text) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname LIKE 'ctc\\_subtravers%') AS relatii,
    (SELECT string_agg(proname::text, ',' ORDER BY proname::text) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_%' AND proname <> ALL (${STRAINE_SQL})) AS functii,
    (SELECT count(*)::int FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = ANY (${STRAINE_SQL})) AS straine,
    (SELECT string_agg(tgname::text, ',' ORDER BY tgname::text) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'trg\\_ctc\\_subtravers%') AS triggere,
    (SELECT count(*)::int FROM pg_policy WHERE polrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'ctc\\_subtravers%')) AS politici,
    (SELECT string_agg(tgname::text || ':' || tgisinternal::text, ',' ORDER BY tgname::text) FROM pg_trigger WHERE tgrelid = 'public.ctc_carti'::regclass AND NOT tgisinternal) AS tg_carti,
    (SELECT count(*)::int FROM pg_constraint WHERE contype = 'f' AND confrelid = 'public.ctc_carti'::regclass) AS fk_carti,
    (SELECT string_agg(p.oid::regprocedure::text || '=' || md5(p.prosrc), ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
       AND p.proname = ANY (${STRAINE_SQL})) AS corpuri_straine,
    (SELECT count(*)::int FROM public.ctc_carte_unitati) AS unitati`)).rows[0]
const eVeche = s => s.relatii === null && s.functii === null && s.triggere === null && s.politici === 0
const eNoua = s => s.relatii === TABELE.slice().sort().join(',') && s.functii && s.functii.split(',').length === 8 && s.triggere && s.triggere.split(',').length === 9
  && s.politici === 3

async function ca(db, cont, sql, params = [], { rol = 'authenticated' } = {}) {
  const uid = cont ? U[cont] : null
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; ${uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true);` : ''}`)
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { code: e.code, message: e.message } }
}
const BLOCURI_DRY = ['t_drept OK', 't_creare OK', 't_legaturi OK', 't_modificare OK', 't_anulare OK', 't_citire OK', 'TOTUL OK']
const NUMARA = `SELECT (SELECT count(*) FROM public.profiles)::int AS p, (SELECT count(*) FROM public.ctc_carti)::int AS c, (SELECT count(*) FROM public.executie_proiecte)::int AS ep,
  (SELECT count(*) FROM public.executie_tronsoane)::int AS et, (SELECT count(*) FROM public.ctc_carte_unitati)::int AS u, (SELECT count(*) FROM public.ctc_carte_configuratii)::int AS k,
  (SELECT coalesce(sum(n), 0)::int FROM (${TABELE.map(t => `SELECT count(*) AS n FROM public.${t}`).join(' UNION ALL ')}) x) AS s6`
async function dry(db, text = DRY) {
  const note = []
  const inainte = await db.query(NUMARA)
  let eroare = null
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const dupa = await db.query(NUMARA)
  const lipsa = BLOCURI_DRY.filter(t => !note.some(n => n.startsWith('DRY 20270129a ' + t)))
  return { ok: !eroare && lipsa.length === 0 && JSON.stringify(inainte.rows[0]) === JSON.stringify(dupa.rows[0]), eroare, lipsa, note }
}
const cuJwt = (cont, sql) => `SELECT set_config('request.jwt.claim.sub', '${U[cont]}', false); ${sql}; SELECT set_config('request.jwt.claim.sub', '', false);`
const SETARI = `'{"plansa_pvla": "plansa_unitatii", "forma_tabel_sudura": "grupat_pe_echipe", "locul_probelor": "intercalate", "cuplari_dupa_proba_finala": "da", "inchidere_dupa_proba_finala": "da",
  "locul_etalonarilor": "langa_proba", "isc_pe_fd": "dupa_program_avizat", "informare_autoritati": "ceruta", "pachet_proba": "cerut", "pachet_lansare": "cerut",
  "numerotare": {"pvrc": "serie_comuna_proiect_volum", "pvla": "serie_comuna_proiect_volum", "pv_proba": "serie_comuna_proiect_volum", "fd_proba": "registrul_constructorului",
                 "pvv": "fara_numar", "tabel_sudura": "numerotare_proprie", "buletin_vt": "numerotare_proprie", "decizie": "dezactivat"}, "volume": ["conducta"]}'::jsonb`
const CONFIG_A = cuJwt('EDITOR', `SELECT public.fn_ctc_config_noua(1, (SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1), ${SETARI}, 'x')`)
// o subtraversare scrisă ca editorul (pentru refuzurile revenirii): rândul + cheia lui de intenție = 2 rânduri
const DATE_S6 = CONFIG_A + cuJwt('EDITOR', `SELECT public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), 1, NULL, NULL, 'TA4', 'Paraul sintetic', NULL, NULL, 14355, 14387, 32, 'lest', NULL,
  'sapatura_deschisa', NULL, 'planificat', NULL, NULL, NULL)`)
const SALVEAZA = 'public.fn_ctc_subtraversare_salveaza(uuid, bigint, bigint, integer, text, text, bigint, bigint, integer, integer, numeric, text, numeric, text, text, text, date, text, text)'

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
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, F_PREVIEW, F_CONC, 'scripts/pglite/test_ctc_subtraversari_local.mjs'].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control (tab doar în .tsv)`)
  }
  let det
  try { det = { ok: true, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) } }
  ok(det.ok, 'detectorul porților Izometrie (CI izometrie-porti-regula) trece pe tot depozitul: ' + det.out.trim().split('\n').slice(-2).join(' | ').slice(0, 200))
  const faraComentarii = t => t.replace(/^\s*--.*$/gm, '')
  // singura apariție permisă: regex-ul postcondiției care REFUZĂ un corp nou cu izo_ / sud_ (text comparat, nu SQL executat)
  const faraRegexPost = t => t.split("p.prosrc ~* '(fn_)?izo_|sud_'").join('')
  ok(/^-- IZO_PORTI: neatins — .{10,}$/m.test(MIG) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(REV) && MIG.split("p.prosrc ~* '(fn_)?izo_|sud_'").length === 2
    && !/izo_|sud_/i.test(faraRegexPost(faraComentarii(MIG))) && !/izo_|sud_/i.test(faraComentarii(REV)),
    'migrarea și revenirea: declarația „IZO_PORTI: neatins”, fără niciun nume izo_ / sud_ în afara comentariilor (și a regex-ului postcondiției, o dată)')
  // fără UUID generat în funcții (lecția S0b / S9a: UUID-ul vine din client / DEFAULT de coloană)
  ok(!/gen_random_uuid|uuid_generate/i.test(faraComentarii(MIG)), 'migrarea nu generează UUID-uri în funcții')
}

console.log('1. amprentele din $pre$; listele exacte; detaliile din revenire = calculate')
const intre = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i + a.length); return i < 0 || j < 0 ? null : t.slice(i + a.length, j) }
{
  const corp = (t, antet) => { const i = t.indexOf(antet); const m = /AS (\$[A-Za-z_]*\$)/.exec(t.slice(i)); const a = i + m.index + m[0].length; return t.slice(a, t.indexOf(m[1], a)) }
  const ampPre = Object.fromEntries([...MIG.matchAll(/\('public\.(fn_\w+)\(([^)]*)\)', '([0-9a-f]{32})'/g)].map(m => [m[1], m[3]]))
  const asteptat = {
    fn_ctc_drept: md5(corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_drept(')), fn_ctc_carte_drept: md5(corp(MIG_S0A, 'CREATE FUNCTION public.fn_ctc_carte_drept(')),
    fn_executie_proiect_permis: md5(corp(SCHELET_S0B, 'CREATE FUNCTION public.fn_executie_proiect_permis(')),
  }
  ok(Object.keys(asteptat).length === Object.keys(ampPre).length && Object.entries(asteptat).every(([f, m]) => ampPre[f] === m),
    `$pre$ cere EXACT corpurile din migrarea S0a / scheletul 20261209a (${Object.keys(ampPre).length} amprente)`)
  const db = await bazaNoua()
  const md5Baza = Object.fromEntries((await db.query(`SELECT p.proname AS n, md5(replace(p.prosrc, chr(13), '')) AS m FROM pg_proc p
      WHERE p.proname IN ('fn_ctc_drept', 'fn_ctc_carte_drept', 'fn_executie_proiect_permis')`)).rows.map(r => [r.n, r.m]))
  ok(Object.keys(md5Baza).length === 3 && Object.entries(md5Baza).every(([f, m]) => ampPre[f] === m), 'cele 3 amprente din $pre$ = corpurile din bază')
  const listaIn = (t, nume) => [...t.matchAll(new RegExp(`${nume} constant text\\[\\] := ARRAY\\[([^\\]]*)\\]`, 'g'))].map(m => m[1].replace(/\s+/g, ' ').trim())
  const asteptStr = STRAINE.map(n => `'${n}'`).join(', ')
  ok(PROPRII_S0B.length === 21 && PROPRII_S9A.length === 31 && STRAINE.length === 80 && listaIn(MIG, 'v_straine').length === 2 && listaIn(MIG, 'v_straine').every(x => x === asteptStr),
    'lista v_straine (80 de nume) e identică în $pre$ / $post$ și = 28 scrise de mână + proprii S0b (21) + proprii S9a (31), din revenirile lor')
  const strDinBaza = (await db.query(`SELECT count(*)::int AS n FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_%' AND proname <> ALL (${STRAINE_SQL})`)).rows[0].n
  ok(strDinBaza === 0 && eVeche(await stare(db)), 'în bază (S0a + S0b + S9a + S9a+) nu există fn_ctc_ în afara celor 80 străine; starea veche')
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
  ok(det.length === 8, `8 funcții noi în bază (${det.length})`)
  const propriiRev = (listaIn(REV, 'v_proprii')[0] || '').split(',').map(x => x.trim().replace(/'/g, '')).sort()
  ok(listaIn(REV, 'v_proprii').length === 1 && JSON.stringify(propriiRev) === JSON.stringify(det.map(r => r.nume).sort()), `revenirea: v_proprii = EXACT cele 8 funcții create (${propriiRev.length})`)
  const linie = r => `      ('${r.fn}', '${r.nume}', jsonb_build_object(${['tip', 'limbaj', 'definer', 'volatil', 'strict', 'leakproof', 'proprietar', 'config', 'intoarce', 'acl', 'corp_md5'].map(k => `'${k}', '${r.d[k].replace(/'/g, "''")}'`).join(', ')}))`
  const A = '-- >>> DETALII 20270129a (generate de scripts/pglite/test_ctc_subtraversari_local.mjs --scrie-detalii; corp_md5 = textul migrării)\n', B = '\n      -- <<< DETALII 20270129a'
  const asteptatDet = det.map(linie).join(',\n')
  const indexuri = (await db.query(`SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY pg_get_indexdef(i.indexrelid) COLLATE "C") AS s FROM pg_index i
      WHERE i.indrelid = ANY (ARRAY[${TABELE.map(t => `'public.${t}'::regclass`).join(', ')}])`)).rows[0].s
  const RE_IDX = /IS DISTINCT FROM '((?:[^'\n]|'')*)' THEN {2}-- INDEXURI_20270129a/g
  if (process.argv.includes('--scrie-detalii')) {
    const ia = REV.indexOf(A) + A.length, ib = REV.indexOf(B)
    REV = REV.slice(0, ia) + asteptatDet + REV.slice(ib)
    REV = REV.replace(RE_IDX, () => `IS DISTINCT FROM '${indexuri.replace(/'/g, "''")}' THEN  -- INDEXURI_20270129a`)
    writeFileSync(join(ROOT, F_REV), REV); console.log('     (detaliile + indexurile rescrise în ' + F_REV + ')')
  }
  const blocActual = () => { const a = REV.indexOf(A) + A.length; return REV.slice(a, REV.indexOf(B)) }
  ok(REV.indexOf(A) > 0 && blocActual() === asteptatDet, 'blocul DETALII din revenire = detaliul calculat al celor 8 funcții')
  const iIn = [...REV.matchAll(RE_IDX)].map(m => m[1].replace(/''/g, "'"))
  // 7 = 3 chei primare + 2 unice (cod, unitate) + 2 simple (carte, istoric) — scrise de mână
  ok(iIn.length === 1 && iIn[0] === indexuri && indexuri.split(' | ').length === 7, `indexurile din revenire = calculate din baza aplicată (${indexuri.split(' | ').length})`)
  ok(MIG.split('\nEND $pre$;\n').length === 2 && MIG.split('\n-- ─── 8. Postcondi').length === 2 && !MIG.includes('$stare$') && !MIG.includes('LOCK TABLE'),
    'marcajele unice ale secțiunilor; fără bloc de lock / stare (niciun obiect existent schimbat)')
  await db.close()
}

console.log('2. comportamentul după aplicare: dry-run-ul de pe clonă + verificări proprii')
{
  const db = await bazaNoua()
  const s0 = await stare(db)
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(n => /^AMPRENTA_GLOBALA_CITITA inainte: [0-9a-f]{32}/.test(n)) && a.note.some(n => /^20270129a: inceputul schimbarilor la \d+ ms de la BEGIN/.test(n)),
    'migrarea se aplică (pasul „înainte” real; momentul schimbărilor declarat)' + (a.ok ? '' : ': ' + a.eroare))
  const s1 = await stare(db)
  ok(eNoua(s1) && s1.corpuri_straine === s0.corpuri_straine && s1.tg_carti === s0.tg_carti && s1.fk_carti === s0.fk_carti + 1,
    'starea nouă: 3 tabele, 8 funcții, 9 trigger-e, 3 politici; cele 80 de funcții străine cu aceleași corpuri; ctc_carti: aceleași trigger-e, + FK-ul nou')
  const d = await dry(db)
  d.lipsa.forEach(x => console.log('     lipsă: ' + x)); if (d.eroare) console.log('     ' + d.eroare)
  ok(d.ok, `dry-run: ${BLOCURI_DRY.length} blocuri OK, ROLLBACK, nimic rămas`)
  // anon: fără EXECUTE pe RPC-uri și fără SELECT
  const an = await ca(db, null, 'SELECT count(*) FROM public.ctc_subtraversari', [], { rol: 'anon' })
  const an2 = await ca(db, null, `SELECT public.fn_ctc_subtraversari_optiuni()`, [], { rol: 'anon' })
  ok(an.code === '42501' && an2.code === '42501', `anon: fără SELECT / EXECUTE (${an.code} / ${an2.code})`)
  // listele = cele scrise de mână (contractul docs/ctc/S6_SUBTRAVERSARI.md §2)
  const o = (await db.query('SELECT public.fn_ctc_subtraversari_optiuni() AS o')).rows[0].o
  ok(JSON.stringify(o.categorii) === '["TA","TD","THC","CF"]' && JSON.stringify(o.tipuri) === '["lest","tub_protectie","fir_curent","necunoscut"]'
    && JSON.stringify(o.metode) === '["sapatura_deschisa","foraj_orizontal","necunoscut"]' && JSON.stringify(o.executie) === '["planificat","executat"]'
    && JSON.stringify(o.izometrie_cheie) === '{"TD":"@TD"}', 'listele = contractul scris de mână')
  // forma codului: tabelul de cazuri scris de mână (regex-ul din BD)
  const cazuri = [['TA4', true], ['TD14', true], ['THC', true], ['CF1', true], ['TD999', true], ['TD1000', false], ['TD014', false], ['TD0', false], ['TX4', false],
    ['TD14A', false], ['td14', false], ['TA', true], ['T4', false], ['THC2', true], ['TDD4', false], [' TD4', false]]
  const ab = []
  for (const [c, ast] of cazuri) {
    const r = (await db.query(`SELECT $1 ~ (public.fn_ctc_subtraversari_optiuni() ->> 'cod_re') AS v`, [c])).rows[0].v
    if (r !== ast) ab.push(`${c} → ${r}`)
  }
  ok(ab.length === 0, `forma codului pe ${cazuri.length} cazuri scrise de mână ${ab.join(' | ')}`)
  // contul restrâns: carte A (proiect nepermis) = 42501; carte B = permisă (scrie, citește)
  await db.exec(CONFIG_A)
  await db.exec(cuJwt('EDITOR', `SELECT public.fn_ctc_config_noua(2, (SELECT v.id FROM public.ctc_profil_versiuni v JOIN public.ctc_profiluri p ON p.id = v.profil_id WHERE p.cod = 'transgaz' AND v.versiune = 1), ${SETARI}, 'x')`))
  const sa = (carte, cod) => `SELECT (public.fn_ctc_subtraversare_salveaza(gen_random_uuid(), ${carte}, NULL, NULL, '${cod}', 'x', NULL, NULL, NULL, NULL, NULL, 'necunoscut', NULL, 'necunoscut', NULL, 'planificat', NULL, NULL, NULL)).id`
  const r1 = await ca(db, 'RESTRANS', sa(1, 'TA1')), r2 = await ca(db, 'RESTRANS', sa(2, 'TA1')), r3 = await ca(db, 'EDITOR', sa(1, 'TA1'))
  const l1 = await ca(db, 'RESTRANS', 'SELECT carte_id FROM public.ctc_subtraversari ORDER BY id'), l2 = await ca(db, 'VIEWER', 'SELECT carte_id FROM public.ctc_subtraversari ORDER BY id')
  const l3 = await ca(db, 'NIMIC', 'SELECT carte_id FROM public.ctc_subtraversari ORDER BY id')
  ok(r1.code === '42501' && r2.rows?.length === 1 && r3.rows?.length === 1 && JSON.stringify(l1.rows) === '[{"carte_id":2}]' && l2.rows?.length === 2 && l3.rows?.length === 0,
    `contul restrâns: A = 42501, B scrie; citirea: restrâns doar B, viewer A + B, fără modul 0 (${r1.code} / ${JSON.stringify(l1.rows || l1.code)} / ${l2.rows?.length} / ${l3.rows?.length})`)
  // TRUNCATE (și ca proprietar, cu date) = 23514, pe fiecare tabel S6; nimic șters
  const trunc = []
  for (const t of ['ctc_subtraversari_istoric', 'ctc_subtraversari_intentii', 'ctc_subtraversari CASCADE']) {
    try { await db.exec(`TRUNCATE public.${t}`); trunc.push(t + ': TRECE') } catch (e) { if (e.code !== '23514') trunc.push(t + ': ' + e.code) }
  }
  const nS6 = (await db.query('SELECT (SELECT count(*) FROM public.ctc_subtraversari)::int AS n')).rows[0].n
  ok(trunc.length === 0 && nS6 === 2, `TRUNCATE pe tabelele S6 = 23514, nimic șters (${trunc.join(' | ') || 'ok'}; ${nS6} rânduri)`)
  const re = await livreaza(db, MIG)
  ok(!re.ok && /reaplicare/.test(re.eroare), 'reaplicarea = refuz: ' + (re.eroare || 'APLICAT').slice(0, 100))
  const v = await revino(db)
  ok(!v.ok && /exista \d+ randuri in tabelele S6/.test(v.eroare), 'revenirea cu date S6 = refuz: ' + (v.eroare || 'APLICAT').slice(0, 110))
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
    `# 20270129a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier: obiectele noi „creat”; „schimbat” DOAR pe ctc_carti (trigger-ele interne ale FK-ului nou, dacă manifestul le vede)
  const numeRel = revizuit.filter(x => x.startsWith('relatie\t')).map(x => x.split('\t')[1])
  const numeFn = revizuit.filter(x => x.startsWith('functie\t')).map(x => x.split('\t')[1])
  const schimbate = revizuit.filter(x => /\tschimbat$/.test(x)), sterse = revizuit.filter(x => /\tsters$/.test(x))
  ok(TABELE.every(t => numeRel.includes(`relatie public.${t}`)) && numeFn.length === 8, `lista revizuită: cele 3 tabele + cele 8 funcții noi (${revizuit.length} rânduri)`)
  ok(sterse.length === 0 && schimbate.every(x => /ctc_carti/.test(x)) && revizuit.every(x => /\t(creat|schimbat)$/.test(x)),
    `niciun obiect existent „sters”; „schimbat” doar pe ctc_carti (FK-ul nou): ${[...schimbate, ...sterse].join(' | ').slice(0, 200)}`)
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
  const d = await dry(b)
  ok(d.ok, 'dry-run după livrarea prin runner: OK, nimic rămas' + (d.eroare ? ': ' + d.eroare : ''))
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_drept FAIL/.test(ef || ''), 'dry-run pe baza fără 20270129a = eșec (t_drept): ' + (ef || 'TRECE').slice(0, 90))
  await fara.close(); await b.close()
}

console.log('4. refuzurile migrării (pe bază nouă, nimic schimbat) și revenirea')
const S0A_DREPT_SCHIMBAT = `CREATE OR REPLACE FUNCTION public.fn_ctc_carte_drept(p_carte bigint, p_scriere boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT public.fn_ctc_drept(p_scriere) $f$`
for (const [eticheta, opt, motiv, pregatire] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 2000', { plafon: 2000, marcajPlafon: 2000 }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul standard 5000', { plafon: 5000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa: 5000\/session marcaj 5000:\d+ \(cerut 15000\/session/],
  ['plafonul 15000 cu marcajul 5000', { plafon: 15000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa: 15000\/session marcaj 5000:\d+ /],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['dreptul pe carte S0a schimbat', {}, /\(S0a\) \/ fn_executie_proiect_permis lipsesc sau nu au amprentele livrate/, S0A_DREPT_SCHIMBAT],
  ['fn_executie_proiect_permis cu EXECUTE pentru anon', {}, /lipsesc sau nu au amprentele livrate/, 'GRANT EXECUTE ON FUNCTION public.fn_executie_proiect_permis(bigint, boolean) TO anon'],
  ['o fn_ctc_ străină necunoscută', {}, /functii fn_ctc_ straine necunoscute .*: fn_ctc_zz/, `CREATE FUNCTION public.fn_ctc_zz() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$`],
  ['un obiect al migrării există deja (tabel cu prefixul)', {}, /obiectele exista deja/, 'CREATE TABLE public.ctc_subtraversari_vechi (id int)'],
  ['trigger-ul S0a de pe ctc_carti dezactivat', {}, /fara trigger-ul trg_ctc_carti_proiect_inghetat activ/, 'ALTER TABLE public.ctc_carti DISABLE TRIGGER trg_ctc_carti_proiect_inghetat'],
  ['coloană citită cu alt tip', {}, /coloana ctc_carte_unitati\.tip lipseste sau are alt tip/, 'ALTER TABLE public.ctc_carte_unitati ALTER COLUMN tip TYPE varchar(40)'],
  ['un trigger utilizator nou pe ctc_carti', {}, /postconditie: ctc_carti/, `CREATE FUNCTION public.zz_t() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$; CREATE TRIGGER trg_ctc_zz BEFORE UPDATE ON public.ctc_carti FOR EACH ROW EXECUTE FUNCTION public.zz_t()`],
]) {
  const b = await bazaNoua()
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
  ok(v.ok && eVeche(s2) && JSON.stringify(s2) === JSON.stringify(s0), 'revenirea: starea de dinainte EXACT (obiecte, FK-urile pe ctc_carti, trigger-e, corpurile străine)' + (v.ok ? '' : ': ' + v.eroare))
  const v2 = await revino(db)
  ok(!v2.ok && /lipseste un tabel al migrarii/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok, 're-aplicarea după revenire' + (a2.ok ? '' : ': ' + a2.eroare))
  const d = await dry(db)
  ok(d.ok, 're-aplicarea după revenire + dry-run' + (d.eroare ? ': ' + d.eroare : ''))
  const v3 = await revino(db)
  const vp = await livreaza(db, REV_S9AP, { nume: NUME_S9AP + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  const vs9a = await livreaza(db, REV_S9A, { nume: NUME_S9A + '_ROLLBACK', plafon: PLAFON_REVENIRE, ag: false })
  ok(v3.ok && vp.ok && vs9a.ok, 'revenirea S6, apoi S9a+ și S9a: lanțul se desface în ordine' + (vp.ok ? '' : ': ' + vp.eroare) + (vs9a.ok ? '' : ': ' + vs9a.eroare))
  await db.close()
}
// deriva după livrare / datele: revenirea refuză cu câmpul numit, nimic șters
for (const [nume, pregatire, re] of [
  ['funcție schimbată', `CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversari_optiuni() RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$ SELECT '{}'::jsonb $f$;`,
    /\(fn_ctc_subtraversari_optiuni\): corp_md5: are [0-9a-f]{32}, livrat [0-9a-f]{32}$/],
  ['GRANT în plus către service_role', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversari_optiuni() TO service_role;', /\(fn_ctc_subtraversari_optiuni\): acl: are authenticated:EXECUTE, postgres:EXECUTE, service_role:EXECUTE/],
  ['unealta internă cu EXECUTE pentru authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversare_intentie(uuid, text, text) TO authenticated;', /\(fn_ctc_subtraversare_intentie\): acl: are authenticated:EXECUTE, postgres:EXECUTE, livrat postgres:EXECUTE$/],
  ['garda dezactivată', 'ALTER TABLE public.ctc_subtraversari DISABLE TRIGGER trg_ctc_subtraversare_garda;', /trigger-ul ctc_subtraversari\.trg_ctc_subtraversare_garda nu e cel din 20270129a/],
  ['alt obiect depinde de o funcție', `CREATE FUNCTION public.zz_foloseste() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT public.fn_ctc_subtraversari_optiuni() $f$;`, /alte obiecte depind de functia fn_ctc_subtraversari_optiuni/],
  // review r2 P2: apelul scris cu MAJUSCULE (identificator fără ghilimele = același nume)
  ['alt obiect cheamă o funcție cu majuscule', `CREATE FUNCTION public.zz_upper() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT PUBLIC.FN_CTC_SUBTRAVERSARI_OPTIUNI() $f$;`, /alte obiecte depind de functia fn_ctc_subtraversari_optiuni/],
  ['alt view peste un tabel nou', `CREATE VIEW public.zz_v AS SELECT id FROM public.ctc_subtraversari;`, /alte obiecte \(FK \/ view\) depind de tabelele migrarii/],
  ['alt FK spre un tabel nou', `CREATE TABLE public.zz_f (id bigint REFERENCES public.ctc_subtraversari(id));`, /alte obiecte \(FK \/ view\) depind de tabelele migrarii/],
  // review r1 P2-2: aceeași pereche de tabele, altă coloană / altă proprietate
  ['FK-ul cărții mutat pe altă coloană (aceeași pereche de tabele)', 'ALTER TABLE public.ctc_subtraversari DROP CONSTRAINT ctc_subtraversari_carte_id_fkey; ALTER TABLE public.ctc_subtraversari ADD CONSTRAINT ctc_subtraversari_carte_id_fkey FOREIGN KEY (proiect_id) REFERENCES public.ctc_carti(id);', /FK-urile lor nu sunt cele livrate/],
  ['FK-ul cărții DEFERRABLE', 'ALTER TABLE public.ctc_subtraversari ALTER CONSTRAINT ctc_subtraversari_carte_id_fkey DEFERRABLE;', /FK-urile lor nu sunt cele livrate/],
  // review r1 P2-3: o funcție străină care citește un tabel S6 (dependență pe care catalogul nu o vede)
  ['funcție străină care citește un tabel S6', `CREATE FUNCTION public.zz_numara() RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT count(*) FROM public.ctc_subtraversari_istoric $f$;`, /functii din afara migrarii numesc tabelele S6: zz_numara\(\)/],
  ['politica schimbată', `DROP POLICY ctc_subtraversari_select ON public.ctc_subtraversari; CREATE POLICY ctc_subtraversari_select ON public.ctc_subtraversari FOR SELECT TO authenticated USING (true);`, /tabelul ctc_subtraversari: RLS \/ proprietar \/ drepturi \/ politica/],
  ['un index lipsă', 'DROP INDEX public.ctc_subtraversari_carte_ix', /indexurile tabelelor S6 nu sunt cele livrate/],
  ['date S6', DATE_S6, /exista 2 randuri in tabelele S6/],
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
  ['M1 scrierea cu dreptul de citire', [["  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN\n    RAISE EXCEPTION 'ctc: subtraversările cer", "  IF NOT public.fn_ctc_carte_drept(p_carte, false) THEN\n    RAISE EXCEPTION 'ctc: subtraversările cer"]]],
  ['M2 fără accesul pe proiect la salvare', [['  IF v_proiect IS NOT NULL AND NOT public.fn_executie_proiect_permis(v_proiect, false) THEN', '  IF false THEN']]],
  ['M3 modificarea fără CAS pe versiune', [["    IF v_s.versiune IS DISTINCT FROM p_versiune THEN\n      RAISE EXCEPTION 'ctc: subtraversarea s-a schimbat între timp (acum v%); reîncarcă', v_s.versiune USING ERRCODE = '40001';\n    END IF;\n  END IF;\n  -- mesajele",
    "    IF false THEN\n      RAISE EXCEPTION 'ctc: subtraversarea s-a schimbat între timp (acum v%); reîncarcă', v_s.versiune USING ERRCODE = '40001';\n    END IF;\n  END IF;\n  -- mesajele"]]],
  ['M4 forma codului neverificată în RPC (rămâne doar CHECK-ul)', [["  IF v_cod !~ (v_o ->> 'cod_re') THEN", '  IF false THEN']]],
  ['M5 tubul acceptat la lest (rămâne doar CHECK-ul)', [["  IF p_lungime_tub_m IS NOT NULL AND NOT (v_o -> 'tipuri_cu_tub' ? p_tip) THEN", '  IF false THEN']]],
  ['M6 reîncercarea cu aceeași cheie = cerere nouă', [['  IF v_n = 1 THEN RETURN NULL; END IF;', '  RETURN NULL;']]],
  ['M7 aceeași cheie cu altă cerere acceptată', [['v_i.operatie IS DISTINCT FROM p_operatie OR v_i.amprenta IS DISTINCT FROM p_amprenta OR', 'v_i.operatie IS DISTINCT FROM p_operatie OR']]],
  ['M8 unitatea legată neverificată', [["    IF v_u.carte_id IS DISTINCT FROM NEW.carte_id OR v_u.tip IS DISTINCT FROM 'subtraversare' OR v_u.stare IS DISTINCT FROM 'activa' THEN", '    IF false THEN']]],
  ['M9 unitatea retrasă acceptată la legare', [["OR v_u.stare IS DISTINCT FROM 'activa' THEN", ' THEN']]],
  ['M10 legătura reverificată și neschimbată (unitatea retrasă blochează orice modificare)', [['  IF NEW.unitate_id IS NOT NULL AND (TG_OP = \'INSERT\' OR NEW.unitate_id IS DISTINCT FROM OLD.unitate_id) THEN', '  IF NEW.unitate_id IS NOT NULL THEN']]],
  ['M11 tronsonul altui proiect acceptat', [['    IF v_tr_proiect IS NULL OR v_tr_proiect <> NEW.proiect_id THEN', '    IF v_tr_proiect IS NULL THEN']]],
  ['M12 istoricul nu se scrie', [['CREATE TRIGGER trg_ctc_subtraversare_istoric AFTER UPDATE ON public.ctc_subtraversari FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_subtraversare_istoric_scrie();\n', '']]],
  ['M13 politica fără accesul pe proiect', [['CREATE POLICY ctc_subtraversari_select ON public.ctc_subtraversari FOR SELECT TO authenticated\n  USING (public.fn_ctc_carte_drept(carte_id, false) AND public.fn_executie_proiect_permis(proiect_id, false));',
    'CREATE POLICY ctc_subtraversari_select ON public.ctc_subtraversari FOR SELECT TO authenticated\n  USING (public.fn_ctc_carte_drept(carte_id, false));']]],
  ['M14 anularea fără CAS', [["  IF v_s.versiune IS DISTINCT FROM p_versiune THEN\n    RAISE EXCEPTION 'ctc: subtraversarea s-a schimbat între timp (acum v%); reîncarcă', v_s.versiune USING ERRCODE = '40001';\n  END IF;\n  UPDATE public.ctc_subtraversari x SET stare = 'anulata'",
    "  IF false THEN\n    RAISE EXCEPTION 'ctc: subtraversarea s-a schimbat între timp (acum v%); reîncarcă', v_s.versiune USING ERRCODE = '40001';\n  END IF;\n  UPDATE public.ctc_subtraversari x SET stare = 'anulata'"]]],
  ['M15 anularea fără accesul pe proiect', [['  IF v_s.id IS NULL OR NOT public.fn_ctc_carte_drept(v_s.carte_id, true) OR NOT public.fn_executie_proiect_permis(v_s.proiect_id, false) THEN', '  IF v_s.id IS NULL OR NOT public.fn_ctc_carte_drept(v_s.carte_id, true) THEN']]],
  ['M16 o subtraversare anulată se poate modifica (garda)', [["    IF OLD.stare = 'anulata' THEN RAISE EXCEPTION 'ctc: o subtraversare anulată nu se mai modifică' USING ERRCODE = '23514'; END IF;\n", '']]],
  ['M17 codul unic pe carte și după anulare (index fără filtru)', [["CREATE UNIQUE INDEX ctc_subtraversari_cod_uq ON public.ctc_subtraversari (carte_id, cod) WHERE stare = 'activa';", 'CREATE UNIQUE INDEX ctc_subtraversari_cod_uq ON public.ctc_subtraversari (carte_id, cod);']]],
  ['M18 zecimalele în plus rotunjite în tăcere', [['OR p_lungime_teava_m <> round(p_lungime_teava_m, 2)\n', '\n']]],
  ['M19 data viitoare acceptată', [["(p_executie <> 'executat' OR p_data_executie > (now() AT TIME ZONE 'Europe/Bucharest')::date OR", "(p_executie <> 'executat' OR"]]],
  ['M20 km doar „de la” acceptat în RPC (rămâne CHECK-ul)', [['  IF (p_km_start_m IS NULL) <> (p_km_end_m IS NULL) OR p_km_start_m < 0 OR p_km_end_m < p_km_start_m THEN', '  IF false THEN']]],
  ['M21 proveniența din client (garda nu suprascrie creat_de)', [['    NEW.creat_de := auth.uid(); NEW.creat_la := now(); NEW.actualizat_de := auth.uid(); NEW.actualizat_la := now(); NEW.versiune := 1;', '    NEW.versiune := 1;']]],
  ['M22 cartea fără configurație acceptată', [["    IF NOT EXISTS (SELECT 1 FROM public.ctc_carte_configuratii k WHERE k.carte_id = NEW.carte_id AND k.stare = 'activa') THEN", '    IF false THEN'],
    ["  IF NOT FOUND THEN\n    RAISE EXCEPTION 'ctc: cartea nu are configurație activă", "  IF false THEN\n    RAISE EXCEPTION 'ctc: cartea nu are configurație activă"]]],
  ['M23 carte / proiect modificabile (garda)', [['    IF NEW.carte_id <> OLD.carte_id OR NEW.proiect_id <> OLD.proiect_id OR NEW.creat_de <> OLD.creat_de OR NEW.creat_la <> OLD.creat_la THEN', '    IF false THEN']]],
  ['M25 denumirea cu alb la capete acceptată (CHECK relaxat; P2-1)', [["  denumire          text NOT NULL CHECK (denumire ~ '[^[:space:]]' AND denumire !~ '^[[:space:]]|[[:space:]]$' AND length(denumire) <= 200),", "  denumire          text NOT NULL CHECK (length(denumire) <= 200),"]]],
  ['M26 textele normalizate doar cu btrim (tab / rând nou rămân; P2-1)', [["  v_den text := regexp_replace(coalesce(p_denumire, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');", "  v_den text := btrim(coalesce(p_denumire, ''));"],
    ["  denumire          text NOT NULL CHECK (denumire ~ '[^[:space:]]' AND denumire !~ '^[[:space:]]|[[:space:]]$' AND length(denumire) <= 200),", "  denumire          text NOT NULL CHECK (length(denumire) <= 200),"]]],
  ['M24 fără cont logat acceptat (garda)', [["  IF auth.uid() IS NULL THEN\n    RAISE EXCEPTION 'ctc: subtraversările se scriu doar de un cont logat'", "  IF false THEN\n    RAISE EXCEPTION 'ctc: subtraversările se scriu doar de un cont logat'"]]],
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
  ['S1 SELECT pentru anon pe un tabel nou', [['GRANT SELECT ON public.ctc_subtraversari, public.ctc_subtraversari_intentii, public.ctc_subtraversari_istoric TO authenticated;', 'GRANT SELECT ON public.ctc_subtraversari, public.ctc_subtraversari_intentii, public.ctc_subtraversari_istoric TO authenticated;\nGRANT SELECT ON public.ctc_subtraversari TO anon;']], /postconditie: tabelul ctc_subtraversari /],
  ['S2 RPC-ul de salvare SECURITY INVOKER', [['RETURNS public.ctc_subtraversari\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$\nDECLARE v_rez bigint; v_proiect bigint;', 'RETURNS public.ctc_subtraversari\nLANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$\nDECLARE v_rez bigint; v_proiect bigint;']], /postconditie: functia public\.fn_ctc_subtraversare_salveaza/],
  ['S3 fără trigger-ul de refuz al ștergerii', [['CREATE TRIGGER trg_ctc_subtraversari_fara_stergere BEFORE DELETE ON public.ctc_subtraversari FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_subtraversare_refuz_stergere();\n', '']], /postconditie: trigger-ul ctc_subtraversari\.trg_ctc_subtraversari_fara_stergere/],
  ['S4 politica fără accesul pe proiect', MUTANTI.find(m => m[0].startsWith('M13'))[1], /postconditie: politica de citire a tabelului ctc_subtraversari/],
  ['S5 USAGE pe o secvență pentru authenticated', [['CREATE POLICY ctc_subtraversari_select', 'GRANT USAGE ON SEQUENCE public.ctc_subtraversari_id_seq TO authenticated;\nCREATE POLICY ctc_subtraversari_select']], /postconditie: secventele tabelelor noi/],
  ['S6 unealta internă cu EXECUTE pentru authenticated', [['COMMENT ON FUNCTION public.fn_ctc_subtraversare_intentie(uuid, text, text)', 'GRANT EXECUTE ON FUNCTION public.fn_ctc_subtraversare_intentie(uuid, text, text) TO authenticated;\nCOMMENT ON FUNCTION public.fn_ctc_subtraversare_intentie(uuid, text, text)']], /postconditie: functia public\.fn_ctc_subtraversare_intentie/],
  ['S7 o funcție nouă cheamă altceva (fn_ctc_autorizatii_drept)', [["  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN\n    RAISE EXCEPTION 'ctc: subtraversările cer", "  IF NOT public.fn_ctc_carte_drept(p_carte, true) OR public.fn_ctc_autorizatii_drept() IS NULL THEN\n    RAISE EXCEPTION 'ctc: subtraversările cer"]], /cheama in afara .*fn_ctc_autorizatii_drept/],
  ['S8 o funcție nouă numește registrul Izometriei', [["  IF NOT public.fn_ctc_carte_drept(p_carte, true) THEN\n    RAISE EXCEPTION 'ctc: subtraversările cer", "  IF NOT public.fn_ctc_carte_drept(p_carte, true) OR 'izo_suduri' IS NULL THEN\n    RAISE EXCEPTION 'ctc: subtraversările cer"]], /cod dinamic sau nume din registrul Izometriei/],
  ['S9 indexul codului fără filtrul „activa”', MUTANTI.find(m => m[0].startsWith('M17'))[1], /postconditie: indexul unic ctc_subtraversari_cod_uq/],
  ['S10 un trigger nou pe ctc_carti', [['-- ─── 8. Postcondiții', 'CREATE TRIGGER trg_ctc_zz BEFORE UPDATE ON public.ctc_carti FOR EACH ROW EXECUTE FUNCTION public.fn_ctc_subtraversare_intentie_garda();\n-- ─── 8. Postcondiții']], /postconditie: ctc_carti/],
  ['S11 o categorie în plus', [["    'categorii', jsonb_build_array('TA', 'TD', 'THC', 'CF'),", "    'categorii', jsonb_build_array('TA', 'TD', 'THC', 'CF', 'TX'),"]], /postconditie: listele subtraversarilor/],
  ['S12 forma codului acceptă zerouri în față', [["    'cod_re', '^(TA|TD|THC|CF)([1-9][0-9]{0,2})?$',", "    'cod_re', '^(TA|TD|THC|CF)([0-9]{1,3})?$',"]], /postconditie: listele subtraversarilor/],
  ['S14 FK-ul cărții DEFERRABLE (P2-2)', [['  carte_id          bigint NOT NULL REFERENCES public.ctc_carti(id),', '  carte_id          bigint NOT NULL REFERENCES public.ctc_carti(id) DEFERRABLE,']], /FK-urile exacte ale tabelelor noi/],
  ['S13 SQL dinamic într-o funcție nouă', [["  RAISE EXCEPTION 'ctc: % nu se șterge și nu se rescrie", "  EXECUTE 'SELECT 1';\n  RAISE EXCEPTION 'ctc: % nu se șterge și nu se rescrie"]], /cod dinamic/],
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
  dreptS0a: async (db, t) => { await db.exec(S0A_DREPT_SCHIMBAT); return livreaza(db, t) },
  strainNecunoscut: async (db, t) => { await db.exec(`CREATE FUNCTION public.fn_ctc_zz() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$`); return livreaza(db, t) },
  triggerS0aOprit: async (db, t) => { await db.exec('ALTER TABLE public.ctc_carti DISABLE TRIGGER trg_ctc_carti_proiect_inghetat'); return livreaza(db, t) },
  revDate: async (db, t) => { await livreaza(db, MIG); await db.exec(DATE_S6); return revino(db, t) },
  revCorp: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_subtraversari_optiuni() RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public, pg_temp AS $f$ SELECT '{}'::jsonb $f$;`); return revino(db, t) },
  revTrigger: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER TABLE public.ctc_subtraversari DISABLE TRIGGER trg_ctc_subtraversare_garda'); return revino(db, t) },
  revDep: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE FUNCTION public.zz_foloseste() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT public.fn_ctc_subtraversari_optiuni() $f$;`); return revino(db, t) },
  revIndex: async (db, t) => { await livreaza(db, MIG); await db.exec('DROP INDEX public.ctc_subtraversari_carte_ix'); return revino(db, t) },
  revFk: async (db, t) => { await livreaza(db, MIG); await db.exec('CREATE TABLE public.zz_f (id bigint REFERENCES public.ctc_subtraversari(id))'); return revino(db, t) },
  revDepMajuscule: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE FUNCTION public.zz_upper() RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT PUBLIC.FN_CTC_SUBTRAVERSARI_OPTIUNI() $f$;`); return revino(db, t) },
  revFkColoana: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER TABLE public.ctc_subtraversari DROP CONSTRAINT ctc_subtraversari_carte_id_fkey; ALTER TABLE public.ctc_subtraversari ADD CONSTRAINT ctc_subtraversari_carte_id_fkey FOREIGN KEY (proiect_id) REFERENCES public.ctc_carti(id)'); return revino(db, t) },
  revFnTabel: async (db, t) => { await livreaza(db, MIG); await db.exec('CREATE FUNCTION public.zz_numara() RETURNS bigint LANGUAGE sql STABLE AS $f$ SELECT count(*) FROM public.ctc_subtraversari $f$'); return revino(db, t) },
}
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără garda AMPRENTA_GLOBALA', 'mig', [["    RAISE EXCEPTION '20270129a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';\n", '']], 'faraL15'],
  ['P2 migrare: fără cererea amprentelor S0a', 'mig', [["    RAISE EXCEPTION '20270129a: 20270122a (S0a) / fn_executie_proiect_permis lipsesc sau nu au amprentele livrate; S6 se aplica DUPA S0a; nimic schimbat';\n", '']], 'dreptS0a'],
  ['P3 migrare: fără refuzul fn_ctc_ străine necunoscute', 'mig', [['  IF v_necunoscute IS NOT NULL THEN\n', '  IF false THEN\n']], 'strainNecunoscut'],
  ['P4 migrare: fără cererea trigger-ului S0a activ', 'mig', [["AND tg.tgenabled::text = 'O' AND tg.tgfoid = to_regprocedure('public.fn_ctc_carti_proiect_inghetat()')) THEN", "AND tg.tgfoid = to_regprocedure('public.fn_ctc_carti_proiect_inghetat()')) THEN"]], 'triggerS0aOprit'],
  ['R1 revenire: fără refuzul pe date S6', 'rev', [["  IF v_date > 0 THEN\n    RAISE EXCEPTION '20270129a revenire: exista % randuri in tabelele S6", "  IF false THEN\n    RAISE EXCEPTION '20270129a revenire: exista % randuri in tabelele S6"]], 'revDate'],
  ['R3 revenire: fără corp_md5', 'rev', [['     WHERE (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);', "     WHERE k <> 'corp_md5' AND (v_are ->> k) IS DISTINCT FROM (r.livrat ->> k);"]], 'revCorp'],
  ['R4 revenire: fără starea trigger-ului', 'rev', [["AND tg.tgtype = r.tip AND tg.tgenabled::text = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0\n                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN\n      RAISE EXCEPTION '20270129a revenire: trigger-ul",
    "AND tg.tgtype = r.tip AND tg.tgqual IS NULL AND tg.tgnargs = 0\n                     AND coalesce(array_length(tg.tgattr::int2[], 1), 0) = 0) THEN\n      RAISE EXCEPTION '20270129a revenire: trigger-ul"]], 'revTrigger'],
  ['R5 revenire: fără verificarea dependențelor textuale', 'rev', [["                     AND p.prosrc ~* ('[[:<:]]' || r.nume || '[[:>:]]')) THEN", '                     AND false) THEN']], 'revDep'],
  ['R10 revenire: dependențele textuale sensibile la majuscule (review r2 P2)', 'rev', [["                     AND p.prosrc ~* ('[[:<:]]' || r.nume || '[[:>:]]')) THEN", "                     AND p.prosrc ~ ('[[:<:]]' || r.nume || '[[:>:]]')) THEN"]], 'revDepMajuscule'],
  ['R6 revenire: fără definițiile indexurilor', 'rev', [["    RAISE EXCEPTION '20270129a revenire: indexurile tabelelor S6 nu sunt cele livrate';", '    NULL;']], 'revIndex'],
  ['R7 revenire: fără refuzul FK-urilor străine', 'rev', [["               AND NOT (k.conrelid = ANY (ARRAY(SELECT to_regclass('public.' || t) FROM unnest(v_tabele) t))))\n     OR EXISTS (SELECT 1 FROM pg_depend d",
    "               AND false)\n     OR EXISTS (SELECT 1 FROM pg_depend d"]], 'revFk'],
  ['R8 revenire: FK-urile comparate doar pe perechea de tabele (P2-2)', 'rev', [["     OR (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ': ' || pg_get_constraintdef(k.oid) || ' ' || k.convalidated::text || '/' || k.condeferrable::text,",
    "     OR (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ': ' || 'FOREIGN KEY (' || CASE k.conrelid WHEN 'public.ctc_subtraversari'::regclass THEN 'carte_id' ELSE 'subtraversare_id' END || ') REFERENCES ' || k.confrelid::regclass::text || '(id) true/false',"]], 'revFkColoana'],
  ['R9 revenire: fără căutarea tabelelor S6 în corpurile străine (P2-3)', 'rev', [["     AND p.prosrc ~* '[[:<:]]ctc_subtraversari(_intentii|_istoric)?[[:>:]]';", "     AND false;"]], 'revFnTabel'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro), `${nume} prins: original «${ro.slice(0, 80)}» ≠ mutant «${rm.slice(0, 80)}»`)
}

console.log('6. poarta E2 REALĂ a Izometriei cu funcțiile S6')
{
  const { construiestePortiReale } = await import(pathToFileURL(join(ROOT, 'scripts/pglite/fixturi/porti_reale_e2.mjs')).href)
  const fnS6 = [...MIG.matchAll(/^CREATE FUNCTION public\.fn_ctc_[\s\S]*?\$f\$;$/gm)].map(m => m[0])
  ok(fnS6.length === 8, `cele 8 funcții S6 extrase din migrare (${fnS6.length})`)
  const TIPURI = TABELE.map(t => `CREATE TABLE public.${t} (id bigint);`).join(' ')
  const { db } = await construiestePortiReale(PGlite, ROOT, TIPURI)
  const lipsa = async () => (await db.query('SELECT public.fn_izo_porti_lipsa() AS v')).rows[0].v
  const STAMPEAZA = ['fn_izo_porti_definitii:porti', 'fn_izo_porti_e3_definitii:porti_e3', 'fn_izo_porti_e3b_definitii:porti_e3b', 'fn_izo_porti_e4_definitii:porti_e4',
    'fn_izo_porti_e4b_definitii:porti_e4b'].map(x => x.split(':')).map(([f, p]) => `DO $s$ BEGIN EXECUTE format('COMMENT ON FUNCTION public.${f}() IS %L', '${p}=' || public.${f}()); END $s$;`).join('\n')
  ok((await lipsa()).length === 0, 'fixture-ul porților reale: verde înainte')
  const stampileInainte = (await db.query(`SELECT string_agg(coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.proname) AS s FROM pg_proc p WHERE p.proname LIKE 'fn\\_izo\\_porti\\_%definitii'`)).rows[0].s
  await db.exec('SET check_function_bodies = off')
  for (const f of fnS6) await db.exec(f)
  const dupaFara = await lipsa()
  ok(dupaFara.length === 0, 'poarta E2 REALĂ rămâne verde cu cele 8 funcții S6 FĂRĂ reștampilare (nimic din registrul porților nu se schimbă): ' + JSON.stringify(dupaFara).slice(0, 200))
  await db.exec(STAMPEAZA)
  const stampileDupa = (await db.query(`SELECT string_agg(coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.proname) AS s FROM pg_proc p WHERE p.proname LIKE 'fn\\_izo\\_porti\\_%definitii'`)).rows[0].s
  ok(stampileDupa === stampileInainte, 'ștampilele recalculate cu funcțiile S6 = cele de dinainte (S6 nu atinge nimic amprentat)')
  await db.exec(`CREATE FUNCTION public.fn_ctc_zz_mutant() RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT count(*) FROM public.izo_importuri $f$`)
  await db.exec(STAMPEAZA)
  const rosu = await lipsa()
  ok(rosu.some(x => /DEFINER din afara registrului/.test(x)), 'mutant: un DEFINER care citește registrul Izometriei face poarta E2 roșie (poarta e vie): ' + JSON.stringify(rosu).slice(0, 160))
  await db.close()
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
