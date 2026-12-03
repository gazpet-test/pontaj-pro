// Proba LOCALĂ a migrării 20270132a (normalizatorul codului de sudură v3.2: sudura suplimentară „/k” în sufix, după serie și traversare) pe PGlite — NU
// atinge nicio bază reală. Baza = „producția din 03.12.2026” pe obiectele sud_ / fn_sud_ / izo_: scheletele 20270114a + 20270115b + 20270116a + 20270121a
//   + 20270124a (+ blocul 20260930h verbatim din scheletul 20270122a), seed-ul sintetic, apoi 20270114a, 20270115b, 20270116a, 20270120a, 20270121a
//   (plafonul extins), 20270122a (plafonul 5000), 20270124a (v3), 20270125a (v3.1) și 20270128a (sud_impartiri + fn_sud_impartire_*, aplicată pe
//   producție 03.12 15:28; toate cu plafonul extins) livrate ca runnerul (marcajele, pasul L15 v2 real) → 13 tabele sud_, 30 de funcții fn_sud_.
//   20270132a se livrează la fel; revenirea cu 2000. Obiectele 20270128a (și rândurile sud_impartiri) rămân neatinse de migrare și de revenire. Migrările CTC aplicate pe producție după 20270124a (20270123a, 20270126a, 20270127a,
//   20270129a) NU se rejoacă aici (scheletele lor dublează sud_buletine / storage / izo_suduri): pasul 0 dovedește din textul lor că nu creează /
//   schimbă / șterg nimic sud_ / fn_sud_ / izo_ și nu cheamă normalizatorul, deci nu schimbă nimic din ce numără sau citește 20270132a.
// 0. validatorul runnerului, fișiere LF fără BOM, detectorul porților, amprentele md5 calculate din texte (v3.1 din 20270125a, fn_sud_tronson_nr din
//    20270114a, v3.2 din migrare), corpul din revenire = textul 20270125a (verbatim), ordinea LOCK → verificări pe date, independența migrărilor CTC.
// 1. refuzurile migrării (marcaj, plafon, L15, porți roșii, normalizatorul v3 / derivat / cu alte atribute, fn_sud_tronson_nr derivată, obiecte în plus,
//    date decalate față de v3.1, reaplicare, fără 20270125a / 20270121a) — nimic schimbat; fără 20270122a (independentă) se aplică.
// 2. livrarea L15 v2: manifestul generat = lista revizuită supabase/tests/20270132a_izometrie_cod_sudura_v32.l15.obiecte.tsv (--scrie-obiecte o rescrie);
//    GLOBAL greșit / manifest incomplet = refuz; livrarea aprobată + garda finală; dry-run-ul de pe clonă rulează aici și nu lasă nimic.
// 3. COMPORTAMENT = dry-run-ul (valorile scrise de mână acolo) + verificările de aici: RE-NORMALIZAREA rândurilor 'nepotrivit' scrise ÎNAINTE de migrare
//    (cazul real: „SW 65/2” / „T12SW61/3R2” lângă „SW65” de bază, „/k” pe traversare, seria S cu BIS, alt tronson cu „/k”, /0, „/” gol, literă, 65/66),
//    rândurile 'ok' neatinse (octet cu octet), confirmarea nouă, paritatea cu cazuri_cod_sql.json, eliminarea (SW65/2 ≠ SW65), coordonatele, anon.
// 4. revenirea: aplicare → revenire → reaplicare (starea exactă, cu datele); refuzurile ei (chei „/k” în rânduri / eliminate / coordonate,
//    corp schimbat, obiect în plus, porți) — nimic schimbat; rândurile 'nepotrivit' cu motive v3.2 revin la ieșirea v3.1.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: dry-run-ul / verificările îi prind), structurali (postcondițiile prind), pe gărzi (P / R).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): npm install --no-save @electric-sql/pglite && node scripts/pglite/test_izometrie_cod_sudura_v32_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite> ca alternativă; --scrie-obiecte rescrie lista revizuită L15 din manifestul generat)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const { PGlite } = process.env.PGLITE_DIR
  ? await import(pathToFileURL(join(process.env.PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
  : await import('@electric-sql/pglite')
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TMP = mkdtempSync(join(tmpdir(), 'ndtv32_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270132a_izometrie_cod_sudura_v32', NUME_REV = NUME + '_ROLLBACK'
const NUME14 = '20270114a_izometrie_buletine_ndt', NUME15 = '20270115b_izometrie_ndt_citiri', NUME16 = '20270116a_izometrie_coordonate_clase_subcontr'
const NUME20 = '20270120a_izometrie_ndt_remediere', NUME21 = '20270121a_izometrie_ndt_drept_ctc', NUME22 = '20270122a_ctc_carte_schelet'
const NUME24 = '20270124a_izometrie_cod_sudura_v3', NUME25 = '20270125a_izometrie_cod_sudura_v31', NUME28 = '20270128a_izometrie_ndt_impartiri'
// migrările CTC aplicate pe producție după 20270121a, NErejucate aici (independența lor e dovedită din text în pasul 0)
const CTC_INDEPENDENTE = ['20270123a_ctc_registru_documente', '20270126a_ctc_wps_sudori', '20270127a_ctc_poanson_separator', '20270129a_ctc_subtraversari']
// scheletul 20270124a acoperă și starea de aici (20270125a / 20270132a nu cer nimic în plus: nicio tabelă / coloană nouă)
const F_SCHELET24 = `supabase/tests/${NUME24}_schelet.sql`
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`
const F_FIXTURI = 'scripts/pglite/fixturi/executie_constrangeri_productie.sql', F_CAZURI = 'scripts/ctc/ndt_import/cazuri_cod_sql.json'
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? readFileSync(process.argv[i + 1], 'utf8').replace(/\r/g, '') : null }
const MIG = arg('--mig') ?? citeste(F_MIG), REV = arg('--rev') ?? citeste(F_REV), DRY = citeste(F_DRY)
const MIG14 = citeste(`supabase/migrations/${NUME14}.sql`), SCHELET14 = citeste(`supabase/tests/${NUME14}_schelet.sql`)
const MIG15 = citeste(`supabase/migrations/${NUME15}.sql`), SCHELET15 = citeste(`supabase/tests/${NUME15}_schelet.sql`)
const MIG16 = citeste(`supabase/migrations/${NUME16}.sql`), SCHELET16 = citeste(`supabase/tests/${NUME16}_schelet.sql`)
const MIG20 = citeste(`supabase/migrations/${NUME20}.sql`)
const MIG21 = citeste(`supabase/migrations/${NUME21}.sql`), SCHELET21 = citeste(`supabase/tests/${NUME21}_schelet.sql`)
const MIG22 = citeste(`supabase/migrations/${NUME22}.sql`), SCHELET24 = citeste(F_SCHELET24)
const MIG24 = citeste(`supabase/migrations/${NUME24}.sql`), MIG25 = citeste(`supabase/migrations/${NUME25}.sql`)
const MIG28 = citeste(`supabase/migrations/${NUME28}.sql`)
const BLOC_0930H = (() => {
  const s = citeste(`supabase/tests/${NUME22}_schelet.sql`), a = '-- PARITATE_20260930H_INCEPUT\n', b = '\n-- PARITATE_20260930H_SFARSIT'
  const i = s.indexOf(a), j = s.indexOf(b)
  if (i < 0 || j < i || s.indexOf(a, i + 1) >= 0) throw new Error('blocul 20260930h negăsit în scheletul 20270122a')
  return s.slice(i + a.length, j)
})()
const PLAFON_22 = 5000   // 20270122a se livrează cu plafonul standard (antetul ei: --plafon-tranzactie-ms 5000)
const FIXTURI = citeste(F_FIXTURI), CAZURI = JSON.parse(citeste(F_CAZURI))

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

// ── conturile (sintetice) și datele: aceleași ca proba 20270124a ──
const U = {
  OWNER: '00000000-0000-4000-8000-0000000000d1', MPA: '00000000-0000-4000-8000-0000000000d2', MPB: '00000000-0000-4000-8000-0000000000d3',
  EXE: '00000000-0000-4000-8000-0000000000d4', CTC: '00000000-0000-4000-8000-0000000000d5', NOMOD: '00000000-0000-4000-8000-0000000000d6',
}
const PA = 101, PB = 102, TA12 = 1201, TB12 = 2201, KA = 5001, KB = 5002
const SEED = `
INSERT INTO public.employees (id, name) VALUES (9001, 'MP UNU'), (9002, 'MP DOI');
INSERT INTO public.profiles (id, name, is_owner, employee_id) VALUES ('${U.OWNER}', 'OWNER', true, NULL), ('${U.MPA}', 'MPA', false, 9001),
  ('${U.MPB}', 'MPB', false, 9002), ('${U.EXE}', 'EXE', false, NULL), ('${U.CTC}', 'CTC', false, NULL), ('${U.NOMOD}', 'NOMOD', false, NULL);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.EXE}', 'executie', 'editor'), ('${U.CTC}', 'ctc', 'editor'),
  ('${U.NOMOD}', 'logistica', 'admin');
INSERT INTO public.executie_proiecte (id, cod_intern, nume, mp_employee_id) VALUES (${PA}, 'TEST-A', 'Proiect A', 9001), (${PB}, 'TEST-B', 'Proiect B', 9002);
INSERT INTO public.executie_tronsoane (id, proiect_id, cod) VALUES (${TA12}, ${PA}, 'TR12'), (${TB12}, ${PB}, 'TR12');
INSERT INTO public.executie_pachete_lansare (id, proiect_id, tronson_id, km_start_m, revizie, cod_document_full, updated_at)
  VALUES (${KA}, ${PA}, ${TA12}, 1200, 1, 'DOC-A', '2026-11-20 10:00:00+02'), (${KB}, ${PB}, ${TB12}, 0, 0, 'DOC-B', '2026-11-20 10:00:00+02');
INSERT INTO public.executie_tevi (id, pachet_id, poz_in_pachet, tip_rand, serie_unica, sudura_cod, lungime_m, tip, sarja)
  VALUES (71, ${KA}, 1, 'teava', 'S-1', 'T12S1', 12.5, 'T', 'SJ1'), (72, ${KA}, 2, 'teava', 'S-2', 'T12S2', 11.75, 'T', 'SJ1');`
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
// baza = producția din 03.12.2026 (obiectele sud_ / fn_sud_ / izo_): 20270114a + 20270115b + 20270116a + 20270120a + 20270121a + 20270122a + 20270124a
// + 20270125a + 20270128a, livrate ca runnerul; { fara25: true } = fără 20270125a (normalizatorul v3); { fara24: true } = fără 20270124a / 20270125a (v2);
// { fara21: true } = fără 20270121a (și fără 22a / 24a / 25a / 28a, care o cer); { fara22: true } = fără 20270122a; { fara28: true } = fără 20270128a
async function bazaNoua({ fara21 = false, fara22 = fara21, fara24 = fara21, fara25 = fara24, fara28 = fara21 } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET14)
  await db.exec(SCHELET15)
  await db.exec(SCHELET16)
  await db.exec(SCHELET21)
  await db.exec(SCHELET24)
  await db.exec(BLOC_0930H)
  await db.exec(SEED)
  for (const [t, n, plafon] of [[MIG14, NUME14], [MIG15, NUME15], [MIG16, NUME16], [MIG20, NUME20], ...(fara21 ? [] : [[MIG21, NUME21]]),
    ...(fara22 ? [] : [[MIG22, NUME22, PLAFON_22]]), ...(fara24 ? [] : [[MIG24, NUME24]]), ...(fara25 ? [] : [[MIG25, NUME25]]), ...(fara28 ? [] : [[MIG28, NUME28]])]) {
    const a = await livreaza(db, t, { nume: n, ...(plafon ? { plafon } : {}) })
    if (!a.ok) throw new Error(`${n} nu se aplică pe baza probei: ` + a.eroare)
  }
  return db
}

// starea obiectelor (pentru „nimic schimbat” / „starea exactă”): relațiile public + storage, funcțiile (corp, ACL, DEFINER, volatilitate), constrângerile,
// coloanele, politicile, ștampilele porților, rândurile sud_ (număr + conținut)
const TABELE = ['sud_metode_proiect', 'sud_buletine', 'sud_buletin_randuri', 'sud_suduri_eliminate', 'sud_export_deblocari', 'sud_exporturi', 'sud_citiri',
  'sud_coordonate_incarcari', 'sud_coordonate', 'sud_clase_surse', 'sud_clase_interval', 'sud_pachete_subcontractor', 'sud_impartiri']
const stare = async db => {
  const s = (await db.query(`SELECT
    (SELECT string_agg(c.relname::text || ':' || c.relkind::text || ':' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname)
       FROM pg_class c WHERE c.relnamespace IN ('public'::regnamespace, 'storage'::regnamespace)) AS rel,
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-') || ':' || p.prosecdef::text || ':' || p.provolatile::text, ',' ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) AS fn,
    (SELECT string_agg(c.conrelid::regclass::text || '.' || c.conname || ':' || pg_get_constraintdef(c.oid), ',' ORDER BY c.conrelid::regclass::text, c.conname)
       FROM pg_constraint c WHERE c.connamespace = 'public'::regnamespace) AS con,
    (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || a.atttypid::regtype::text || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY a.attrelid::regclass::text, a.attnum)
       FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped) AS col,
    (SELECT string_agg(p.polrelid::regclass::text || '.' || p.polname::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'),
       ',' ORDER BY p.polrelid::regclass::text, p.polname) FROM pg_policy p) AS pol,
    (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_izo\\_porti%') AS stampile`)).rows[0]
  for (const t of TABELE) {
    const e = (await db.query(`SELECT to_regclass('public.${t}') IS NOT NULL AS e`)).rows[0].e
    s[t] = e ? (await db.query(`SELECT count(*)::int AS n, coalesce(md5(string_agg(to_jsonb(r)::text, ',' ORDER BY to_jsonb(r)::text)), '-') AS m FROM public.${t} r`)).rows[0] : 'LIPSA'
  }
  return s
}
const sudOk = async db => (await db.query(`SELECT (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'sud\\_%' AND relkind = 'r')::int AS t,
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_sud\\_%')::int AS f,
  (SELECT md5(replace(prosrc, chr(13), '')) FROM pg_proc WHERE oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)')) AS n`)).rows[0]
// starea obiectelor 20270128a, citită de probă independent de expresia din migrare (L25): funcțiile fn_sud_impartire_* (corp, atribute, ACL, comentariu),
// relațiile sud_impartiri* (ACL, RLS), coloanele, constrângerile, indexurile, politicile, trigger-ele și RÂNDURILE tabelului
const stare28 = async db => (await db.query(`SELECT
  (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-') || ':' || p.prosecdef::text || ':' || p.provolatile::text
     || ':' || coalesce(p.proconfig::text, '-') || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.oid::regprocedure::text)
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_sud\\_impartire\\_%') AS fn,
  (SELECT string_agg(c.relname::text || ':' || c.relkind::text || ':' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ',' ORDER BY c.relname)
     FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'sud\\_impartiri%') AS rel,
  (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY a.attnum)
     FROM pg_attribute a WHERE a.attrelid = to_regclass('public.sud_impartiri') AND a.attnum > 0 AND NOT a.attisdropped) AS col,
  (SELECT string_agg(c.conname || ':' || pg_get_constraintdef(c.oid), ',' ORDER BY c.conname) FROM pg_constraint c WHERE c.conrelid = to_regclass('public.sud_impartiri')) AS con,
  (SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY 1) FROM pg_index i WHERE i.indrelid = to_regclass('public.sud_impartiri')) AS idx,
  (SELECT string_agg(p.polname || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY p.polname)
     FROM pg_policy p WHERE p.polrelid = to_regclass('public.sud_impartiri')) AS pol,
  (SELECT count(*)::int FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.sud_impartiri')) AS trg,
  (SELECT count(*)::int || ':' || coalesce(md5(string_agg(to_jsonb(r)::text, ',' ORDER BY r.id)), '-') FROM public.sud_impartiri r) AS randuri`)).rows[0]
// o cerere de împărțire rezervată (rândul sud_impartiri al probei: trebuie să rămână octet cu octet după migrare / revenire)
const rezervaImp = db => ca(db, 'MPA', `SELECT public.fn_sud_impartire_rezerva($1::uuid, $2, $3, 2, 'claude-sonnet-5-5') AS r`,
  ['00000000-0000-4000-8000-00000000aa01', `${PA}/${TA12}/00000000-0000-4000-8000-00000000bb01.pdf`, 'c'.repeat(64)], { commit: true })

// ── rularea ca un cont: JWT-ul ca PostgREST, AMBELE surse; implicit ROLLBACK, cu { commit: true } rămâne ──
const jwt = (uid, rol) => uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true); SELECT set_config('request.jwt.claims', '{"sub": "${uid}", "role": "${rol}"}', true);`
  : `SELECT set_config('request.jwt.claim.sub', '', true); SELECT set_config('request.jwt.claims', '{"role": "${rol}"}', true);`
async function ca(db, cont, sql, params = [], { rol = 'authenticated', commit = false } = {}) {
  const uid = cont ? U[cont] : null
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; ${jwt(uid, rol)}`)
  try {
    const id = (await db.query(`SELECT current_user AS u, auth.uid()::text AS uid, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass`)).rows[0]
    if (id.u !== rol || (uid ? id.uid !== uid : id.uid !== null) || id.bypass) throw new Error('identitate greșită: ' + JSON.stringify(id))
    const r = await db.query(sql, params)
    await db.exec(commit ? 'COMMIT' : 'ROLLBACK'); return { rows: r.rows, afectate: r.affectedRows ?? null }
  } catch (e) { await db.exec('ROLLBACK'); return { code: e.code ?? 'JS', message: e.message } }
}
const q = async (db, sql, params = []) => (await db.query(sql, params)).rows
const sha = s => createHash('sha256').update(s).digest('hex')
const urca = (db, cont, cale, bucket = 'izo-ndt') => ca(db, cont, `INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ($2, $1, auth.uid(), auth.uid()::text)`, [cale, bucket], { commit: true })
const incarca = (db, cont, numar, cale, amprenta, data = '2026-10-06') => ca(db, cont, `SELECT public.fn_sud_buletin_incarca($1::bigint, 'PA-UT', $2, $3::date, 'LAB', $4, 'b.pdf', $5, NULL, NULL) AS id`,
  [TA12, numar, data, cale, amprenta], { commit: true })
const confirma = (db, cont, id, randuri) => ca(db, cont, `SELECT public.fn_sud_buletin_confirma($1::bigint, 1, $2::jsonb) AS n`, [id, JSON.stringify(randuri)], { commit: true })
const elimina = (db, cont, cod, motiv = 'cupon', inl = null, o = { commit: true }) => ca(db, cont, `SELECT public.fn_sud_sudura_elimina(${TA12}, $1, $2, $3::text[]) AS id`, [cod, motiv, inl], o)
const coordIncarca = async (db, cont, nume, randuri) => {
  const cale = `${PA}/${TA12}/${nume}.txt`
  const u = await urca(db, cont, cale, 'izo-sud-doc'); if (u.code) return u
  return ca(db, cont, `SELECT public.fn_sud_coord_incarca($1::bigint, $2, 'c.txt', $3, $4::jsonb, NULL) AS id`, [TA12, cale, sha(nume), JSON.stringify(randuri)], { commit: true })
}
const crand = (linie, cod) => ({ linie, cod_raw: cod, cod, x: 584100 + linie, y: 412300, z: 120 })
const R = (cod, rezultat = 'acceptat', data = '2026-10-05') => ({ cod_raw: cod, rezultat, data_inspectie: data })
const randuri = async (db, id) => q(db, `SELECT ordine, cod_raw, stare_cod, motiv_cod, cheie, tronson_nr, nr, sufix, refacuta, remediere FROM public.sud_buletin_randuri WHERE buletin_id = $1 ORDER BY ordine`, [id])
const rez = r => r.map(x => [x.cod_raw, x.stare_cod, x.motiv_cod, x.cheie, x.nr, x.sufix, x.refacuta, x.remediere].join(':')).join(' | ')

// ── un buletin confirmat ÎNAINTE de migrare (normalizatorul v3.1): cazul real (sudura suplimentară „SW 65/2” / „SW61/3” lângă sudura de bază SW65) pe
// care v3.1 îl lasă 'format' / 'td_format', refuzurile cu motivele noi, plus rânduri 'ok' de control (v1 / v2 / v3 / v3.1) ──
const INAINTE = [R('GAZPET TR12 SW65', 'respins', '2026-10-01'), R('GAZPET TR12 SW 65/2'), R('T12SW61/3R2'), R('TR12 TD14 SW65/2'), R('T12S65/2BIS'),
  R('GAZPET TR13 SW65/2', 'respins'), R('T12SW65/0'), R('T12SW65/'), R('T12SW65A/2'), R('T12SW65/66'), R('T12S88?1'), R('T12S5/AR3'), R('T12SA1'),
  R('GAZPET TR12 TD14 SW1'),
  // r3 (granițele de rând): „/k” peste un sfârșit de rând / NBSP rămâne refuzat (motivul nou suplimentara_format), „/” + sfârșit de rând fără cifră = v3.1
  R('T12SW65\n/2'), R('T12SW65' + String.fromCharCode(0xa0) + '/2'), R('T12SW65/\n')]
async function seedInainte(db, nume = 'f1', numar = 'F-1') {
  let r = await urca(db, 'MPA', `${PA}/${TA12}/${nume}.pdf`); if (r.code) throw new Error('urcare: ' + r.message)
  r = await incarca(db, 'MPA', numar, `${PA}/${TA12}/${nume}.pdf`, sha(nume)); if (r.code) throw new Error('incarca: ' + r.message)
  const id = Number(r.rows[0].id)
  r = await confirma(db, 'MPA', id, INAINTE); if (r.code) throw new Error('confirma: ' + r.message)
  return id
}
// (null → '' în join) — valorile scrise de mână din decizie (L25), nu din funcția testată
const ASTEPTAT_V31 = 'GAZPET TR12 SW65:ok::T12S65#SW:65:#SW:false:0 | GAZPET TR12 SW 65/2:nepotrivit:format::::false:0 | T12SW61/3R2:nepotrivit:format::::false:0 | '
  + 'TR12 TD14 SW65/2:nepotrivit:td_format::::false:0 | T12S65/2BIS:nepotrivit:format::::false:0 | GAZPET TR13 SW65/2:nepotrivit:format::::false:0 | '
  + 'T12SW65/0:nepotrivit:format::::false:0 | T12SW65/:nepotrivit:format::::false:0 | T12SW65A/2:nepotrivit:format::::false:0 | T12SW65/66:nepotrivit:format::::false:0 | '
  + 'T12S88?1:nepotrivit:format::::false:0 | T12S5/AR3:ok::T12S5/A:5:/A:true:3 | T12SA1:ok::T12S1#SA:1:#SA:false:0 | '
  + 'GAZPET TR12 TD14 SW1:ok::T12S1#SW@TD14:1:#SW@TD14:false:0 | '
  + 'T12SW65\n/2:nepotrivit:format::::false:0 | T12SW65' + String.fromCharCode(0xa0) + '/2:nepotrivit:format::::false:0 | T12SW65/\n:nepotrivit:format::::false:0'
const ASTEPTAT_V32 ='GAZPET TR12 SW65:ok::T12S65#SW:65:#SW:false:0 | GAZPET TR12 SW 65/2:ok::T12S65#SW/2:65:#SW/2:false:0 | T12SW61/3R2:ok::T12S61#SW/3:61:#SW/3:true:2 | '
  + 'TR12 TD14 SW65/2:ok::T12S65#SW@TD14/2:65:#SW@TD14/2:false:0 | T12S65/2BIS:ok::T12S65/2BIS:65:/2BIS:false:0 | GAZPET TR13 SW65/2:nepotrivit:alt_tronson:::#SW/2:false:0 | '
  + 'T12SW65/0:nepotrivit:suplimentara_numar::::false:0 | T12SW65/:nepotrivit:suplimentara_fara_numar::::false:0 | T12SW65A/2:nepotrivit:suplimentara_litera::::false:0 | '
  + 'T12SW65/66:nepotrivit:suplimentara_ambigua::::false:0 | '
  + 'T12S88?1:nepotrivit:format::::false:0 | T12S5/AR3:ok::T12S5/A:5:/A:true:3 | T12SA1:ok::T12S1#SA:1:#SA:false:0 | '
  + 'GAZPET TR12 TD14 SW1:ok::T12S1#SW@TD14:1:#SW@TD14:false:0 | '
  + 'T12SW65\n/2:nepotrivit:suplimentara_format::::false:0 | T12SW65' + String.fromCharCode(0xa0) + '/2:nepotrivit:suplimentara_format::::false:0 | '
  + 'T12SW65/\n:nepotrivit:format::::false:0'
// rândurile 'ok' de dinainte (SW65 de bază, S5/AR3, SA1, TD14 SW1) rămân OCTET CU OCTET (cheia lor nu se schimbă); cele noi au „/” + cifră în sufix
const randuriOk = async (db, id) => JSON.stringify(await q(db, `SELECT to_jsonb(r) AS j FROM public.sud_buletin_randuri r WHERE buletin_id = $1 AND stare_cod = 'ok' AND sufix !~ '/[0-9]' ORDER BY id`, [id]))
// marcajul de eliminare + o încărcare de coordonate scrise ÎNAINTE (cu v3.1, inclusiv chei cu traversare): cheile lor trebuie să rămână aceleași sub v3.2
async function seedAlteTabele(db) {
  const e = await elimina(db, 'MPA', 'T12S2', 'cupon', ['T12S2A']); if (e.code) throw new Error('elimina: ' + e.message)
  const e2 = await elimina(db, 'MPA', 'GAZPET TR12 SW2', 'cupon', ['T12SW2BIS']); if (e2.code) throw new Error('elimina SW2: ' + e2.message)
  const e3 = await elimina(db, 'MPA', 'TR12 TD14 SW2', 'cupon', ['TR12 TD14 SW2BIS']); if (e3.code) throw new Error('elimina TD14 SW2: ' + e3.message)
  const c = await coordIncarca(db, 'MPA', 'c0', [crand(1, 'T12S1'), crand(2, 'T12S5/A'), crand(3, 'GAZPET TR12 SW1'), crand(4, 'TR12 TD14 SW1')]); if (c.code) throw new Error('coord: ' + c.message)
  // confirmată (o singură încărcare „ciornă” e permisă pe tronson; verificările încarcă alta)
  const k = await ca(db, 'MPA', `SELECT public.fn_sud_coord_confirma($1::bigint, 1, $2::text[]) AS r`, [Number(c.rows[0].id), '{}'], { commit: true }); if (k.code) throw new Error('coord confirma: ' + k.message)
}

// ── verificările de comportament (în plus față de dry-run): lista abaterilor (goală = bine); așteptatul scris de mână (L25) ──
async function verifica(db, idInainte, okInainte) {
  const ab = []
  const asteapta = (cond, msg, r) => { if (!cond) ab.push(msg + (r === undefined ? '' : ': ' + JSON.stringify(r).slice(0, 300))) }
  try {
    // 1. re-normalizarea: rândurile scrise ÎNAINTE (v3.1: 'format' / 'td_format') au acum coloanele derivate ale lui v3.2
    if (idInainte) {
      const r = rez(await randuri(db, idInainte))
      asteapta(r === ASTEPTAT_V32, 're-normalizare: SW 65/2 ≠ SW65, SW61/3R2 rem. 2, TD14 SW65/2, S65/2BIS, alt tronson cu „/k”, motivele „/k”', r)
      asteapta(await randuriOk(db, idInainte) === okInainte, 'rândurile ok de dinainte (SW65, S5/AR3, SA1, TD14 SW1) sunt identice octet cu octet')
    }
    // 2. confirmarea nouă scrie aceleași rânduri; cheia = T + tronson_nr + S + nr + sufix (cum o refac consumatorii)
    let r = await urca(db, 'MPA', `${PA}/${TA12}/n1.pdf`); asteapta(!r.code, 'MPA urcă n1', r)
    r = await incarca(db, 'MPA', 'N-1', `${PA}/${TA12}/n1.pdf`, sha('n1')); asteapta(!r.code, 'MPA încarcă N-1', r)
    const b1 = Number(r.rows?.[0]?.id)
    r = await confirma(db, 'MPA', b1, INAINTE); asteapta(r.rows?.[0]?.n === INAINTE.length, `MPA confirmă ${INAINTE.length} rânduri`, r)
    const rr = rez(await randuri(db, b1))
    asteapta(rr === ASTEPTAT_V32, 'confirmarea sub v3.2 = aceleași rânduri ca re-normalizarea', rr)
    r = await q(db, `SELECT count(*)::int AS n FROM public.sud_buletin_randuri WHERE buletin_id = $1 AND stare_cod = 'ok' AND cheie IS DISTINCT FROM 'T' || tronson_nr || 'S' || nr || sufix`, [b1])
    asteapta(r[0].n === 0, 'cheia fiecărui rând ok = T + tronson_nr + S + nr + sufix', r)
    // 3. paritatea cu cazurile replicilor (Python / JS): ieșirea SQL = „asteptat” din cazuri_cod_sql.json
    let dif = 0
    for (const c of CAZURI.cazuri) {
      const s = (await q(db, 'SELECT public.fn_sud_cod_normalizeaza($1, $2::int) AS n', [c.in, c.tronson]))[0].n
      if (JSON.stringify(sort(s)) !== JSON.stringify(sort(c.asteptat))) { dif++; if (dif <= 3) ab.push(`paritate ${JSON.stringify(c.in)}/${c.tronson}: SQL ${JSON.stringify(s)} ≠ ${JSON.stringify(c.asteptat)}`) }
    }
    const motiveSup = ['suplimentara_numar', 'suplimentara_fara_numar', 'suplimentara_litera', 'suplimentara_ambigua', 'suplimentara_format']
    asteapta(dif === 0 && CAZURI.cazuri.some(c => /\/[1-9]/.test(c.asteptat?.cheie ?? '') && c.asteptat.stare === 'ok') && motiveSup.every(m => CAZURI.cazuri.some(c => c.asteptat?.motiv === m)),
      `paritatea cu cazuri_cod_sql.json (${CAZURI.cazuri.length} cazuri; suduri suplimentare „/k”, motivele „/k”)`, dif)
    // 4. eliminarea: SW65/2 și SW65 (de bază) sunt marcaje diferite; codul remediat și „/0” refuzate; BIS de pe „/k” ca înlocuitoare
    r = await elimina(db, 'MPA', 'T12SW65/2R', 'x', null, {}); asteapta(r.code === '22023', 'eliminarea cu SW65/2R = 22023', r)
    r = await elimina(db, 'MPA', 'T12SW65/0', 'x', null, {}); asteapta(r.code === '22023', 'eliminarea cu „/0” = 22023', r)
    r = await elimina(db, 'MPA', 'GAZPET TR12 SW 65/2', 'cupon SW65/2'); asteapta(!r.code, 'eliminarea SW 65/2', r)
    const eK = Number(r.rows?.[0]?.id)
    r = await elimina(db, 'MPA', 'GAZPET TR12 SW65', 'cupon SW65'); asteapta(!r.code, 'eliminarea SW65 (de bază) separat de SW65/2 (fără 23505)', r)
    r = await elimina(db, 'MPA', 'T12S65#SW/2', 'iar', null, {}); asteapta(r.code === '23505', 'SW65/2 a doua oară (forma canonică) = 23505', r)
    r = await elimina(db, 'MPA', 'T12SW61/3', 'taiata pentru proba', ['T12SW61/3BIS']); asteapta(!r.code, 'eliminarea SW61/3 cu înlocuitoarea SW61/3BIS', r)
    const eBis = Number(r.rows?.[0]?.id)
    r = await q(db, `SELECT id, cheie, inlocuita_de FROM public.sud_suduri_eliminate WHERE id IN ($1, $2) ORDER BY id`, [eK, eBis])
    asteapta(JSON.stringify(r.map(x => [x.cheie, x.inlocuita_de])) === '[["T12S65#SW/2",[]],["T12S61#SW/3",["T12S61#SW/3BIS"]]]', 'cheile marcajelor: T12S65#SW/2; T12S61#SW/3 înlocuită de T12S61#SW/3BIS', r)
    // 5. coordonatele: SW65/2, SW65/2 de pe TD14, SW1 de pe traseu și SW65 de bază în același fișier = patru chei (fără „dublură”), CHECK-ul trece
    // (SW1 de pe traseu pe linia 3 = aceleași coordonate ca în încărcarea confirmată din seedAlteTabele: nu e o înlocuire)
    r = await coordIncarca(db, 'MPA', 'c1', [crand(1, 'T12SW65/2'), crand(2, 'T12S65#SW@TD14/2'), crand(3, 'GAZPET TR12 SW1'), crand(5, 'TR12 SW 65')]); asteapta(!r.code, 'coordonatele cu SW65/2 / TD14 SW65/2 / SW1 / SW65 se încarcă', r)
    const inc = Number(r.rows?.[0]?.id)
    r = await q(db, `SELECT string_agg(cheie, ',' ORDER BY linie) AS c FROM public.sud_coordonate WHERE incarcare_id = $1`, [inc])
    asteapta(r[0]?.c === 'T12S65#SW/2,T12S65#SW@TD14/2,T12S1#SW,T12S65#SW', 'cheile coordonatelor (SW65/2 ≠ SW65 ≠ TD14 SW65/2)', r)
    r = await ca(db, 'MPA', `SELECT public.fn_sud_coord_confirma($1::bigint, 1, $2::text[]) AS r`, [inc, '{}'], { commit: true }); asteapta(!r.code, 'confirmarea coordonatelor (cheile recalculate = cele de la încărcare)', r)
    // 6. clientul: anon fără EXECUTE pe normalizator
    r = await ca(db, null, `SELECT public.fn_sud_cod_normalizeaza('T1SW65/2', 1)`, [], { rol: 'anon' }); asteapta(r.code === '42501', 'anon: fără EXECUTE pe normalizator', r)
  } catch (e) { ab.push('excepție în verificări: ' + String(e.message).slice(0, 200)) }
  return ab
}
function sort(o) { return o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]])) : o }

// ── dry-run-ul (clona) pe baza curentă: blocurile ok + TOTUL OK, nimic rămas ──
async function dryRun(db) {
  const s0 = await stare(db)
  const note = []; let eroare = null
  const text = DRY.replace('\nBEGIN;\n', '\nBEGIN;\n' + FIXTURI + '\n')
  if (text === DRY) throw new Error('dry-run: BEGIN negăsit')
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const blocuri = note.filter(n => /^DRY 20270132a \S+ ok/.test(n))
  const ramas = JSON.stringify(await stare(db)) !== JSON.stringify(s0)
  return { ok: !eroare && note.includes('DRY 20270132a TOTUL OK') && blocuri.length >= 7 && !ramas, eroare, blocuri: blocuri.length, ramas }
}

const faraComentarii = t => t.replace(/--[^\n]*/g, '')
const corp = (t, cap) => { const i = t.indexOf(cap); if (i < 0 || t.indexOf(cap, i + 1) >= 0) return null; const a = t.indexOf('AS $f$', i) + 6; return t.slice(a, t.indexOf('$f$', a)) }
const defin = (t, cap) => { const i = t.indexOf(cap); return t.slice(i, t.indexOf('END $f$;', i) + 8) }
const CAP_NORM = 'CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza('
console.log('0. validatorul runnerului, forma fișierelor, detectorul porților, amprentele md5 calculate din texte')
const aV31 = md5(corp(MIG25, CAP_NORM)), aV32 = md5(corp(MIG, CAP_NORM)), aTr = md5(corp(MIG14, 'CREATE FUNCTION public.fn_sud_tronson_nr('))
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(PLAFON_LIVRARE === 15000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE} + --plafon-extins: ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vx.ok && /PLAFON_EXTINS_DIFERIT/.test(vx.out), 'migrarea fără --plafon-extins = refuz PLAFON_EXTINS_DIFERIT: ' + vx.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr2 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vr2.ok && /PLAFON_DIFERIT/.test(vr2.out), 'revenirea cu runnerul la 15000 = refuz: ' + vr2.out.split('\n')[0].slice(0, 120))
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, 'scripts/pglite/test_izometrie_cod_sudura_v32_local.mjs']) {
    const brut = existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), 'utf8') : '\r'
    ok(brut.charCodeAt(0) !== 0xFEFF && !/\r/.test(brut), `${f}: există, fără BOM, LF`)
  }
  ok(/^-- Version 20270132120000\. NEAPLICAT\./.test(MIG), 'versiunea migrării: 20270132120000')
  // migrările CTC de pe producție nerejucate aici: nu creează / schimbă / șterg nimic sud_ / fn_sud_ / izo_ (nici triggere / politici pe tabele sud_ / izo_)
  // și nu cheamă normalizatorul → nu schimbă nimic din ce numără, citește sau scrie 20270132a (singurul lor contact cu izo_: ștampilele porților, recalculate)
  for (const n of CTC_INDEPENDENTE) {
    const t = faraComentarii(citeste(`supabase/migrations/${n}.sql`))
    const ddl = t.match(/\b(?:CREATE|ALTER|DROP)\s+(?:OR\s+REPLACE\s+)?(?:UNIQUE\s+)?(?:TABLE|FUNCTION|TRIGGER|POLICY|INDEX|VIEW|SEQUENCE)\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?(?:public\.)?(?:sud_|fn_sud_|izo_|fn_izo_)\w*/gi) || []
    const pe = t.match(/\bCREATE\s+(?:TRIGGER|POLICY|(?:UNIQUE\s+)?INDEX)\b[^;]*?\bON\s+(?:public\.)?(?:sud_|izo_)\w*/gi) || []
    const scrie = t.match(/\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM|TRUNCATE)\s+(?:public\.)?(?:sud_|izo_)\w*/gi) || []
    ok(t.length > 1000 && !ddl.length && !pe.length && !scrie.length && !/fn_sud_cod_normalizeaza|fn_sud_tronson_nr/.test(t),
      `${n}: independentă de 20270132a (fără DDL / scrieri pe sud_ / izo_, fără normalizator)${ddl.length + pe.length + scrie.length ? ': ' + [...ddl, ...pe, ...scrie].join(' | ').slice(0, 160) : ''}`)
  }
  let det
  try { det = { cod: 0, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { cod: e.status, out: String(e.stdout || '') + String(e.stderr || '') } }
  const linieDet = f => (det.out.split('\n').find(l => l.includes(f)) || 'LIPSA').trim()
  ok(det.cod === 0 && /^OK /.test(linieDet(`migrations/${NUME}.sql`)) && /^OK /.test(linieDet(`revenire/${NUME_REV}.sql`)),
    `detectorul porților: cod ${det.cod}; ${linieDet(`migrations/${NUME}.sql`).slice(0, 110)}; ${linieDet(`revenire/${NUME_REV}.sql`).slice(0, 110)}`)
  // amprentele calculate din texte: v3.1 (20270125a) în preflight-ul migrării + postcondiția revenirii; v3.2 în postcondiția migrării + preflight-ul
  // revenirii; fn_sud_tronson_nr (20270114a) în preflight-ul migrării + al revenirii — fiecare EXACT o dată pe fișier
  const MIGc = faraComentarii(MIG), REVc = faraComentarii(REV)
  const o = (t, a) => t.split(a).length - 1
  ok(aV31 === 'ee4d7801465449621adc859a79071fd5' && o(MIGc, aV31) === 1 && o(MIGc, aV32) === 1 && o(MIGc, aTr) === 1 && o(REVc, aV31) === 1 && o(REVc, aV32) === 1 && o(REVc, aTr) === 1,
    `amprentele: v3.1 ${aV31.slice(0, 8)} (= 20270125a), v3.2 ${aV32.slice(0, 8)}, fn_sud_tronson_nr ${aTr.slice(0, 8)} — o dată în migrare și o dată în revenire fiecare`)
  // corpul din revenire = textul 20270125a (verbatim), între marcaje
  const blocRev = REV.slice(REV.indexOf('-- CORP_20270125A_INCEPUT\n') + '-- CORP_20270125A_INCEPUT\n'.length, REV.indexOf('\n-- CORP_20270125A_SFARSIT'))
  ok(blocRev === defin(MIG25, CAP_NORM), 'corpul din revenire = textul 20270125a (verbatim)')
  // starea cerută: 13 tabele sud_ (lista explicită + LIKE, cu sud_impartiri), EXACT 30 funcții fn_sud_ (26 + fn_sud_drept_buletine 20270121a, cu amprenta
  // livrată, + 3 fn_sud_impartire_* 20270128a), bucket-ul izo-sud-doc
  const aDb = md5(corp(MIG21, 'CREATE FUNCTION public.fn_sud_drept_buletine('))
  ok(/'sud_coordonate_incarcari', 'sud_coordonate', 'sud_clase_surse', 'sud_clase_interval', 'sud_pachete_subcontractor', 'sud_impartiri'\)\) <> 13\n/.test(MIGc)
    && /c\.relname LIKE 'sud\\_%'\) <> 13\n {5}OR v_f <> 30\n/.test(MIGc) && /izo-sud-doc/.test(MIGc)
    && /<> 13\n {5}OR to_regclass\('public\.sud_impartiri'\) IS NULL\n/.test(REVc) && /OR v_f <> 30 OR to_regprocedure\('public\.fn_sud_drept_buletine\(bigint\)'\) IS NULL/.test(REVc)
    && o(MIGc, ' <> 12') === 0 && o(REVc, ' <> 12') === 0 && o(MIGc, ' <> 27') === 0 && o(REVc, ' <> 27') === 0
    && aDb === '8c722a84c21eef3321683e8c42df2899' && o(MIGc, aDb) === 1,
  `starea cerută: 13 tabele sud_ (listă + LIKE), 30 funcții fn_sud_ = 26 + fn_sud_drept_buletine (amprenta ${aDb.slice(0, 8)} calculată din 20270121a) + 3 fn_sud_impartire_*; nicio urmă de 12 / 27; bucket-ul izo-sud-doc`)
  // 20270128a: amprentele celor 3 funcții calculate din textul ei (= constantele postcondiției ei), o dată în preflight-ul migrării și o dată în dry-run;
  // migrarea și revenirea NU scriu nimic pe obiectele ei (nicio instrucțiune DDL / DML / LOCK / GRANT / COMMENT care le numește)
  const a28 = ['fn_sud_impartire_valida', 'fn_sud_impartire_rezerva', 'fn_sud_impartire_salveaza'].map(f => md5(corp(MIG28, `CREATE FUNCTION public.${f}(`)))
  const DRYc = faraComentarii(DRY)
  ok(a28.every(a => o(faraComentarii(MIG28), a) === 1 && o(MIGc, a) === 1 && o(DRYc, a) === 1 && o(REVc, a) === 0),
    `amprentele 20270128a (${a28.map(a => a.slice(0, 8)).join(' / ')}) calculate din textul ei: o dată în preflight-ul migrării, o dată în dry-run`)
  const scrie28 = t => t.match(/\b(?:CREATE|ALTER|DROP|COMMENT\s+ON|GRANT|REVOKE|LOCK|TRUNCATE|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^;]*?\b(?:sud_impartiri|fn_sud_impartire_)\w*/gi) || []
  ok(!scrie28(MIGc).length && !scrie28(REVc).length, 'migrarea și revenirea nu scriu nimic pe sud_impartiri / fn_sud_impartire_* (doar le citesc): '
    + ([...scrie28(MIGc), ...scrie28(REVc)].join(' | ').slice(0, 160) || 'nimic'))
  // amprenta obiectelor 20270128a: ACEEAȘI expresie (text identic) în preflight + postcondiție, în migrare și în revenire (o singură definiție, L19)
  const CAP_IMP = 'SELECT md5(string_agg(x, chr(10) ORDER BY x)) FROM (\n'
  const expresii = t => t.split(CAP_IMP).slice(1).map(x => x.slice(0, x.indexOf(') s)')))
  const eM = expresii(MIGc), eR = expresii(REVc), toate = [...eM, ...eR]
  const iPre = t => t.indexOf(CAP_IMP) < t.indexOf('END $pre$;') && t.indexOf(CAP_IMP, t.indexOf('END $pre$;')) > t.indexOf('DO $post$')
  ok(eM.length === 2 && eR.length === 2 && toate.every(x => x.length > 500 && x === toate[0]) && iPre(MIGc) && iPre(REVc)
    && /'g\|' \|\| t\.tgname/.test(toate[0]) && /'p\|' \|\| p\.polname/.test(toate[0]) && /coalesce\(p\.proacl::text, '-'\)/.test(toate[0])
    && o(MIGc, "current_setting('gazpet.v32_imp', true)") === 2 && o(REVc, "current_setting('gazpet.v32_imp', true)") === 2,
    `amprenta obiectelor 20270128a: aceeași expresie (funcții, relații, coloane, constrângeri, indexuri, politici, trigger-e) în preflight și postcondiție, în migrare și în revenire (${toate[0] ? md5(toate[0]).slice(0, 8) : 'LIPSA'})`)
  // L01 / L06 / L14: în migrare LOCK ACCESS EXCLUSIVE NOWAIT ÎNAINTEA verificării pe date (după structură), în $pre$; postcondiția îl recitește;
  // în revenire lock-urile (în ordinea din antet) ÎNAINTEA numărării cheilor „@TD”
  const iL = MIGc.indexOf('LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;'), iD = MIGc.indexOf('nu corespund normalizatorului v3.1;')
  ok(MIGc.split('LOCK TABLE ').length === 2 && iL > MIGc.indexOf('coloanele citite de re-normalizare lipsesc') && iL < iD && iD < MIGc.indexOf('END $pre$;')
    && MIGc.indexOf("l.mode = 'AccessExclusiveLock' AND l.granted") > MIGc.indexOf('DO $post$'),
  'migrarea: structura → LOCK ACCESS EXCLUSIVE NOWAIT → verificarea pe date, în $pre$; postcondiția cere lock-ul încă ținut')
  const iR1 = REVc.indexOf('LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;'), iR2 = REVc.indexOf('LOCK TABLE public.sud_suduri_eliminate, public.sud_coordonate IN SHARE MODE NOWAIT;')
  const iR3 = REVc.indexOf('LOCK TABLE public.izo_suduri IN SHARE MODE NOWAIT;'), iRn = REVc.indexOf('SELECT count(*) INTO v_n FROM public.sud_buletin_randuri')
  ok(iR1 > REVc.indexOf('starea nu e cea pusa de migrare') && iR1 < iR2 && iR2 < iR3 && iR3 < iRn && iRn < REVc.indexOf('END $pre$;'),
    'revenirea: verificarea stării → LOCK-uri NOWAIT (sud_buletin_randuri → eliminate / coordonate → izo_suduri) → numărarea cheilor „/k”, în $pre$ (L14 / L06)')
  // regula replicilor: aceleași motive noi și aceeași regulă pentru k în Python și JS ca în SQL; niciun câmp nou în ieșire (nimic „suplimentara” ca cheie jsonb)
  const py = citeste('scripts/ctc/ndt_import/cod_sudura.py'), js = citeste('src/lib/izoNdt.js')
  // r3: și aceeași gardă pe textul brut (ASCII tipăribil + spațiu simplu) și același „/<cifră>” brut, cu clase explicite (paritatea comportamentală:
  // scripts/pglite/test_ndt_import_cod_local.mjs)
  ok(['suplimentara_numar', 'suplimentara_fara_numar', 'suplimentara_litera', 'suplimentara_ambigua', 'suplimentara_format', '^[1-9][0-9]?$',
    '[ -~]*', '/[^A-Za-z0-9]*[0-9]'].every(x => py.includes(x) && js.includes(x) && MIG.includes(x))
    && !/jsonb_build_object\([^)]*'suplimentara'/.test(corp(MIG, CAP_NORM)),
    'replicile Python / JS au aceleași motive noi și regula lui k ca SQL-ul; ieșirea nu primește câmpuri noi')
}

console.log('1. refuzurile migrării (pe bază nouă, nimic schimbat)')
for (const [eticheta, opt, motiv, pregatire] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['marcajul altei migrări', { nume: NUME24 }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 5000', { plafon: 5000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa/],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['porțile Izometrie roșii', {}, /portile Izometrie nu sunt verzi inainte: \{e4b\}/, `CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e4b}'::text[] $f$`],
  ['normalizatorul cu alt corp (derivă)', {}, /normalizatorul nu e v3\.1/, `CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN '{}'::jsonb; END $f$`],
  ['normalizatorul SECURITY DEFINER', {}, /normalizatorul nu e v3\.1/, 'ALTER FUNCTION public.fn_sud_cod_normalizeaza(text, integer) SECURITY DEFINER'],
  ['normalizatorul STABLE', {}, /normalizatorul nu e v3\.1/, 'ALTER FUNCTION public.fn_sud_cod_normalizeaza(text, integer) STABLE'],
  ['normalizatorul cu EXECUTE pentru anon', {}, /normalizatorul nu e v3\.1/, 'GRANT EXECUTE ON FUNCTION public.fn_sud_cod_normalizeaza(text, integer) TO anon'],
  ['normalizatorul fără EXECUTE pentru authenticated', {}, /normalizatorul nu e v3\.1/, 'REVOKE EXECUTE ON FUNCTION public.fn_sud_cod_normalizeaza(text, integer) FROM authenticated'],
  ['fn_sud_tronson_nr cu alt corp', {}, /fn_sud_tronson_nr nu e cea din 20270114a/, `CREATE OR REPLACE FUNCTION public.fn_sud_tronson_nr(p_cod text) RETURNS integer LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN 12; END $f$`],
  ['un CHECK în plus pe sud_buletin_randuri', {}, /CHECK-urile sud_buletin_randuri nu sunt cele din 20270120a/, 'ALTER TABLE public.sud_buletin_randuri ADD CONSTRAINT sud_buletin_randuri_zz_ck CHECK (ordine > 0)'],
  ['coloana sufix lipsă', {}, /coloanele citite de re-normalizare/, 'ALTER TABLE public.sud_buletin_randuri DROP COLUMN sufix'],
  ['bucket-ul izo-sud-doc lipsă', {}, /starea 20270114a .*20270125a \+ 20270128a lipseste/, `SELECT set_config('storage.allow_delete_query', 'true', false); DELETE FROM storage.buckets WHERE id = 'izo-sud-doc'; SELECT set_config('storage.allow_delete_query', 'false', false)`],
  ['un tabel sud_ în plus (al 14-lea)', {}, /lipseste sau are obiecte sud_ in plus \(13 tabele \/ 30 functii/, 'CREATE TABLE public.sud_zz (id int)'],
  ['o funcție fn_sud_ în plus (a 31-a)', {}, /lipseste sau are obiecte sud_ in plus/, `CREATE FUNCTION public.fn_sud_x() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$`],
  ['fn_sud_drept_buletine scoasă + altă funcție fn_sud_ în locul ei (tot 30)', {}, /lipseste sau are obiecte sud_ in plus/, `DROP FUNCTION public.fn_sud_drept_buletine(bigint) CASCADE; CREATE FUNCTION public.fn_sud_x() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$`],
  ['sud_impartiri scoasă + alt tabel sud_ în locul ei (tot 13)', {}, /lipseste sau are obiecte sud_ in plus/, 'DROP TABLE public.sud_impartiri CASCADE; CREATE TABLE public.sud_zz (id int)'],
  ['o fn_sud_impartire_* scoasă + altă funcție fn_sud_ în locul ei (tot 30)', {}, /lipseste sau are obiecte sud_ in plus/, `DROP FUNCTION public.fn_sud_impartire_valida(jsonb, integer); CREATE FUNCTION public.fn_sud_x() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$`],
  ['fn_sud_impartire_salveaza cu alt corp (derivă față de 20270128a)', {}, /20270128a \(sud_impartiri \+ fn_sud_impartire_\*\) lipseste sau nu are amprentele livrate/,
    `CREATE OR REPLACE FUNCTION public.fn_sud_impartire_salveaza(p_cheie uuid, p_rezultat jsonb, p_cost_usd numeric, p_cost_cunoscut boolean, p_eroare text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN 1; END $f$`],
  ['fn_sud_impartire_rezerva cu EXECUTE pentru service_role', {}, /20270128a \(sud_impartiri \+ fn_sud_impartire_\*\) lipseste/, 'GRANT EXECUTE ON FUNCTION public.fn_sud_impartire_rezerva(uuid, text, text, integer, text) TO service_role'],
  ['fn_sud_impartire_valida SECURITY DEFINER', {}, /20270128a \(sud_impartiri \+ fn_sud_impartire_\*\) lipseste/, 'ALTER FUNCTION public.fn_sud_impartire_valida(jsonb, integer) SECURITY DEFINER'],
  ['sud_impartiri cu RLS forțat', {}, /20270128a \(sud_impartiri \+ fn_sud_impartire_\*\) lipseste/, 'ALTER TABLE public.sud_impartiri FORCE ROW LEVEL SECURITY'],
  ['fn_sud_drept_buletine cu alt corp (derivă față de 20270121a)', {}, /20270121a \(fn_sud_drept_buletine \+ ctc_responsabili\) lipseste sau nu are amprenta/,
    `CREATE OR REPLACE FUNCTION public.fn_sud_drept_buletine(p_proiect bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`],
  ['rubrica ctc_responsabili fără RLS', {}, /20270121a \(fn_sud_drept_buletine \+ ctc_responsabili\) lipseste/, 'ALTER TABLE public.ctc_responsabili DISABLE ROW LEVEL SECURITY'],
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
  // fără 20270125a (normalizatorul v3) și fără 20270124a / 20270125a (v2) = refuz, nimic schimbat
  for (const [o, et] of [[{ fara25: true }, 'fără 20270125a (v3)'], [{ fara24: true }, 'fără 20270124a + 20270125a (v2)']]) {
    const b = await bazaNoua(o)
    const s = await stare(b)
    const r = await livreaza(b, MIG)
    ok(!r.ok && /normalizatorul nu e v3\.1/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)), `${et} = refuz, nimic schimbat: ` + (r.eroare || 'APLICAT').slice(0, 110))
    await b.close()
  }
}
{
  // fără 20270128a (starea dinaintea producției de azi: 12 tabele / 27 de funcții) = refuz, nimic schimbat
  const b = await bazaNoua({ fara28: true })
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(!r.ok && /lipseste sau are obiecte sud_ in plus \(13 tabele \/ 30 functii/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)),
    'fără 20270128a (12 tabele / 27 de funcții) = refuz, nimic schimbat: ' + (r.eroare || 'APLICAT').slice(0, 130))
  await b.close()
}
{
  // fără 20270121a (și deci fără 20270122a / 20270124a / 20270125a / 20270128a): 26 de funcții fn_sud_ = refuz, nimic schimbat
  const b = await bazaNoua({ fara21: true })
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(!r.ok && /lipseste sau are obiecte sud_ in plus/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)), 'fără 20270121a = refuz, nimic schimbat: ' + (r.eroare || 'APLICAT').slice(0, 130))
  await b.close()
}
{
  // un rând decalat față de v3.1 (ex. tronson redenumit după confirmare) = refuz cu numărul rândurilor (decizie umană), nimic schimbat
  const b = await bazaNoua()
  await seedInainte(b)
  await b.exec(`UPDATE public.executie_tronsoane SET cod = 'TR13' WHERE id = ${TA12}`)
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  // (cele 4 rânduri ok — SW65, S5/AR3, SA1, TD14 SW1 — devin „alt tronson” sub TR13; cele refuzate de v3.1 rămân refuzate de v3.1)
  ok(!r.ok && /4 randuri din sud_buletin_randuri nu corespund normalizatorului v3\.1;/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)),
    'tronson redenumit după confirmare (rândurile ok nu mai = v3.1) = refuz cu numărul lor, nimic schimbat: ' + (r.eroare || 'APLICAT').slice(0, 130))
  await b.close()
}
{
  // fără 20270122a (independentă: nimic sud_ / fn_sud_ / izo_) migrarea se aplică, anunță „NEaplicata”, iar revenirea merge
  const b = await bazaNoua({ fara22: true })
  const r = await livreaza(b, MIG)
  ok(r.ok && r.note.some(n => /^20270132a: 30 functii fn_sud_ \(26 \+ fn_sud_drept_buletine 20270121a \+ 3 fn_sud_impartire_\* 20270128a\); 20270122a \(ctc_\*, independenta\) NEaplicata$/.test(n)),
    'fără 20270122a (independentă): se aplică, 30 de funcții, 20270122a anunțată NEaplicata' + (r.ok ? '' : ': ' + r.eroare))
  const v = await revino(b)
  ok(v.ok, 'și revenirea pe starea fără 20270122a' + (v.ok ? '' : ': ' + v.eroare))
  await b.close()
}
{
  const b = await bazaNoua()
  const i28 = await stare28(b)
  const a = await livreaza(b, MIG)
  ok(a.ok && a.note.some(n => /^20270132a: 30 functii fn_sud_ \(26 \+ fn_sud_drept_buletine 20270121a \+ 3 fn_sud_impartire_\* 20270128a\); 20270122a \(ctc_\*, independenta\) aplicata$/.test(n)),
    'pe starea producției (cu 20270121a + 20270122a + 20270124a + 20270125a + 20270128a): se aplică, 30 de funcții, 20270122a anunțată aplicata' + (a.ok ? '' : ': ' + a.eroare))
  ok(i28.fn && i28.fn.split(',fn_sud_impartire').length === 3 && /sud_impartiri:r:/.test(i28.rel) && JSON.stringify(i28) === JSON.stringify(await stare28(b)),
    'obiectele 20270128a (3 funcții, sud_impartiri cu coloanele / constrângerile / indexurile / politica) neatinse de migrare')
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(!r.ok && /normalizatorul nu e v3\.1/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)), 'reaplicarea = refuz, nimic schimbat: ' + (r.eroare || '').slice(0, 100))
  await b.close()
}

console.log('2. livrarea L15 v2 completă: manifestul = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului; dry-run')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaNoua()
  const idI = await seedInainte(b)
  await seedAlteTabele(b)
  const ri = await rezervaImp(b)
  if (ri.code) throw new Error('rezervare sud_impartiri: ' + ri.message)
  const i28 = await stare28(b)
  const rv = rez(await randuri(b, idI))
  ok(rv === ASTEPTAT_V31, 'ÎNAINTE de migrare (v3.1): SW 65/2 / SW61/3R2 / S65/2BIS / alt tronson cu /k / /0 / „/” / A/2 / 65/66 = „format”, TD14 SW65/2 = td_format; SW65 / S5/AR3 / SA1 / TD14 SW1 ok' + (rv === ASTEPTAT_V31 ? '' : ': ' + rv))
  const okInainte = await randuriOk(b, idI)
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  // r3: + 2 rânduri cu „/k” peste o graniță (SW65⏎/2, SW65 NBSP /2: format → suplimentara_format); „SW65/⏎” rămâne format (= v3.1, neatins)
  // r4: numărătorile SEPARATE (devenite ok / doar motivul / alt tronson) și tranzițiile, scrise de mână din INAINTE (L25): ok = SW 65/2, SW61/3R2,
  // S65/2BIS (format) + TD14 SW65/2 (td_format); doar motivul = /0, „/” (excepția de compatibilitate), A/2, 65/66, SW65⏎/2, SW65 NBSP /2; alt tronson = TR13 /2
  ok(g.note.some(m => /^20270132a: 11 randuri nepotrivite re-normalizate cu v3\.2: 4 devenite ok, 6 doar motivul \(stare nepotrivit neschimbata, restul coloanelor identice\), 1 alt tronson cu sufixul v3\.2$/.test(m)),
    'anunță 11 rânduri re-normalizate: 4 devenite ok, 6 doar motivul (stare neschimbată), 1 alt tronson')
  const TRANZITII = ['alte format -> alt_tronson: 1', 'motiv format -> suplimentara_ambigua: 1', 'motiv format -> suplimentara_fara_numar: 1', 'motiv format -> suplimentara_format: 2',
    'motiv format -> suplimentara_litera: 1', 'motiv format -> suplimentara_numar: 1', 'ok format -> ok: 3', 'ok td_format -> ok: 1']
  const tr = (g.note.map(m => m.match(/^20270132a: tranzitii \(clasa motiv_vechi -> motiv_nou: numar\): (.*)$/)).find(Boolean) || [])[1]
  ok(tr && JSON.stringify(tr.split(', ').sort()) === JSON.stringify([...TRANZITII].sort()), 'tranzițiile anunțate = lista scrisă de mână: ' + tr)
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270132a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  ok(JSON.stringify(fara18) === JSON.stringify(revizuit), `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}`)
  // L25: ce TREBUIE să apară, scris aici independent de generator: normalizatorul „schimbat”; nimic creat; nimic pe executie_ / storage / alte tabele
  const etichete = revizuit.map(l => l.split('\t'))
  ok(etichete.some(x => /fn_sud_cod_normalizeaza/.test(x[1]) && x[2] !== 'creat') && !etichete.some(x => x[2] === 'creat')
    && etichete.every(x => /fn_sud_cod_normalizeaza|fn_izo_porti/.test(x[1]))
    && !etichete.some(x => /executie_|profiles|fn_executie|user_module_access|storage\.|sud_buletin_randuri|sud_coordonate|sud_suduri/.test(x[1])),
  `schimbat: doar normalizatorul (+ eventual ștampilele porților), nimic creat, nicio tabelă: ${etichete.map(x => x.join(' ')).join(' | ') || 'nimic'}`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  const linii = manifest.split('\n'), iNorm = linii.findIndex(l => /fn_sud_cod_normalizeaza/.test(l))
  writeFileSync(fIncomplet, linii.filter((_, i) => i !== iNorm).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(iNorm >= 0 && !gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    'manifest fără rândul normalizatorului = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  const ms = Number((j.note.map(m => m.match(/^20270132a: sfarsit la (\d+) ms de la BEGIN, lock-uri puternice tinute de \d+ ms$/)).find(Boolean) || [])[1])
  ok(j.ok && j.note.some(m => new RegExp(`^AMPRENTA_GLOBALA dupa: ${total} diferente = manifestul`).test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_LIVRARE} ms\\)`).test(m))
    && j.note.some(m => /^20270132a: lock la \d+ ms de la BEGIN \(1 incercari, NOWAIT\)$/.test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
  `livrarea aprobată: diferențele (${total}) = manifestul; PLAFON_TIMP (${PLAFON_LIVRARE}); lock-ul declarat (LOCK_TINUT); migrarea pe PGlite: ${ms} ms` + (j.ok ? '' : ': ' + j.eroare))
  const so = await sudOk(b)
  ok(JSON.stringify(so) === JSON.stringify({ t: 13, f: 30, n: aV32 }), 'după livrarea aprobată: 13 tabele sud_, 30 funcții fn_sud_ (cu fn_sud_drept_buletine + fn_sud_impartire_*), normalizatorul = corpul v3.2: ' + JSON.stringify(so))
  ok(JSON.stringify(await stare28(b)) === JSON.stringify(i28) && /^1:/.test(i28.randuri),
    'după livrarea aprobată: obiectele 20270128a și rândul sud_impartiri (cererea rezervată înainte) octet cu octet: ' + i28.randuri.slice(0, 12))
  const d = await dryRun(b)
  ok(d.ok, `dry-run: ${d.blocuri} blocuri ok + TOTUL OK, ROLLBACK (nimic rămas: ${!d.ramas})` + (d.eroare ? ': ' + d.eroare.slice(0, 300) : ''))
  const ab = await verifica(b, idI, okInainte)
  ok(ab.length === 0, `verificările de comportament după livrarea aprobată, cu re-normalizare (${ab.length} abateri${ab.length ? ':\n      ' + ab.join('\n      ') : ''})`)
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY.replace('\nBEGIN;\n', '\nBEGIN;\n' + FIXTURI + '\n')) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_migrare FAIL/.test(ef || ''), 'dry-run pe baza fără 20270132a = eșec (t_migrare): ' + (ef || 'TRECE').slice(0, 100))
  await fara.close(); await b.close()
}

console.log('3. comportamentul pe o bază fără rânduri vechi (migrare „curată”, 0 rânduri re-normalizate)')
{
  const db = await bazaNoua()
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(m => /^20270132a: 0 randuri nepotrivite re-normalizate cu v3\.2: 0 devenite ok, 0 doar motivul .*, 0 alt tronson /.test(m))
    && a.note.some(m => m === '20270132a: tranzitii (clasa motiv_vechi -> motiv_nou: numar): niciuna'), 'migrarea se aplică; 0 rânduri re-normalizate, nicio tranziție' + (a.ok ? '' : ': ' + a.eroare))
  const ab = await verifica(db, null, null)
  ok(ab.length === 0, `verificările de comportament (${ab.length} abateri${ab.length ? ':\n      ' + ab.join('\n      ') : ''})`)
  await db.close()
}

console.log('4. revenirea: aplicare → revenire → reaplicare; refuzurile revenirii (nimic schimbat)')
{
  // starea EXACTĂ (cu datele): rândurile 'nepotrivit' cu motive v3.2 (/0, literă, „/” gol, alt tronson cu „/k”) revin la ieșirea v3.1
  const db = await bazaNoua()
  let r = await urca(db, 'MPA', `${PA}/${TA12}/r0.pdf`); r = await incarca(db, 'MPA', 'R-0', `${PA}/${TA12}/r0.pdf`, sha('r0'))
  const idR = Number(r.rows[0].id)
  await confirma(db, 'MPA', idR, [R('T12S1'), R('T12SW65/0'), R('T12SW65A/2'), R('T12SW65/'), R('GAZPET TR13 SW65/2'), R('GAZPET TR12 SW1'), R('GAZPET TR12 TD14 SW1')])
  await seedAlteTabele(db)
  if ((await rezervaImp(db)).code) throw new Error('rezervare sud_impartiri')
  const s0 = await stare(db), i28 = await stare28(db)
  ok((await livreaza(db, MIG)).ok, 'aplicare pentru revenire')
  const s1 = await stare(db)
  ok(s1.sud_buletin_randuri.m !== s0.sud_buletin_randuri.m, 'migrarea a re-normalizat motivele rândurilor „/k” / alt tronson cu „/k”')
  for (const [n, o] of [['cu plafonul 15000', { plafon: 15000 }], ['cu marcajul migrării', { nume: NUME }], ['fără marcaj', { marcaj: false }], ['fără plafon', { plafon: null, marcajPlafon: null }]]) {
    const v = await revino(db, REV, o)
    ok(!v.ok && JSON.stringify(await stare(db)) === JSON.stringify(s1), `revenirea ${n} = refuz, nimic schimbat (${(v.eroare || 'APLICAT').slice(0, 90)})`)
  }
  const v = await revino(db)
  ok(v.ok && JSON.stringify(await stare(db)) === JSON.stringify(s0) && v.note.some(m => /^20270132a revenire: 4 randuri nepotrivite readuse la iesirea v3\.1$/.test(m)),
    'revenirea: starea EXACTĂ a producției de dinainte (20270125a + 20270128a: obiecte, corpuri, drepturi, ștampile, DATE: 4 rânduri readuse la v3.1, rândul sud_impartiri neatins)' + (v.ok ? '' : ': ' + v.eroare))
  ok(JSON.stringify(await stare28(db)) === JSON.stringify(i28) && /^1:/.test(i28.randuri), 'după aplicare + revenire: obiectele 20270128a și rândul sud_impartiri octet cu octet')
  const v2 = await revino(db)
  ok(!v2.ok && /starea nu e cea pusa de migrare/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok && (await verifica(db, null, null)).length === 0, 're-aplicarea după revenire + verificările de comportament' + (a2.ok ? '' : ': ' + a2.eroare))
  await db.close()
}
const confirmaDupa = async (db, coduri) => {
  await urca(db, 'MPA', `${PA}/${TA12}/v${coduri.length}.pdf`); const i = await incarca(db, 'MPA', `V-${coduri.length}`, `${PA}/${TA12}/v${coduri.length}.pdf`, sha('v' + coduri.join()))
  return confirma(db, 'MPA', Number(i.rows[0].id), coduri.map(c => R(c)))
}
// (izo_suduri — 20270117a — nu e în baza acestei probe, ca la 20270124a / 20270125a: numărarea „/k” pe izo_suduri a revenirii e probată pe date reale de
//  import în scripts/pglite/test_izometrie_suduri_dosar_local.mjs, secțiunea 3e, cu regexul citit din acest fișier de revenire)
for (const [nume, pregatire, re] of [
  ['un rând ok cu „/k” (SW65/2)', db => confirmaDupa(db, ['GAZPET TR12 SW 65/2']), /exista chei v3\.2 .*: 1 randuri de buletin ok, 0 marcaje de eliminare, 0 coordonate, 0 suduri Izometrie/],
  ['un rând ok cu „/k”, seria S (S65/2)', db => confirmaDupa(db, ['T12S65/2', 'T12S1']), /: 1 randuri de buletin ok, 0 marcaje/],
  ['un rând ok cu „/k” pe traversare (TD14 SW65/2)', db => confirmaDupa(db, ['TR12 TD14 SW65/2', 'T12S2', 'T12S3']), /: 1 randuri de buletin ok, 0 marcaje/],
  ['un marcaj de eliminare pe SW65/2', db => elimina(db, 'MPA', 'T12SW65/2', 'cupon'), /: 0 randuri de buletin ok, 1 marcaje de eliminare, 0 coordonate/],
  ['un marcaj cu înlocuitoare „/k”', db => elimina(db, 'MPA', 'T12S210', 'taiata', ['T12S210/2BIS']), /: 0 randuri de buletin ok, 1 marcaje de eliminare/],
  ['o coordonată pe SW65/2', db => coordIncarca(db, 'MPA', 'cr', [crand(1, 'T12SW65/2')]), /: 0 randuri de buletin ok, 0 marcaje de eliminare, 1 coordonate/],
  ['corpul normalizatorului schimbat după migrare', db => db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN '{}'::jsonb; END $f$`), /starea nu e cea pusa de migrare/],
  ['normalizatorul cu EXECUTE pentru anon', db => db.exec('GRANT EXECUTE ON FUNCTION public.fn_sud_cod_normalizeaza(text, integer) TO anon'), /starea nu e cea pusa de migrare/],
  ['un tabel sud_ în plus', db => db.exec('CREATE TABLE public.sud_zz (id int)'), /starea nu e cea pusa de migrare/],
  ['o funcție fn_sud_ în plus', db => db.exec('CREATE FUNCTION public.fn_sud_zz() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$'), /starea nu e cea pusa de migrare/],
  ['sud_impartiri scoasă (12 tabele)', db => db.exec('DROP TABLE public.sud_impartiri CASCADE'), /starea nu e cea pusa de migrare/],
  ['o fn_sud_impartire_* scoasă + altă funcție fn_sud_ (tot 30)', db => db.exec('DROP FUNCTION public.fn_sud_impartire_valida(jsonb, integer); CREATE FUNCTION public.fn_sud_zz() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$'), /starea nu e cea pusa de migrare/],
  ['porțile Izometrie roșii', db => db.exec(`CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e4b}'::text[] $f$`), /portile Izometrie nu sunt verzi inainte/],
]) {
  const db = await bazaNoua()
  await livreaza(db, MIG)
  const p = await pregatire(db)
  if (p?.code) console.log('     pregătire: ' + p.message)
  const s = await stare(db)
  const v = await revino(db)
  ok(!v.ok && re.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `revenirea refuză (${nume}), nimic schimbat: ${(v.eroare || 'APLICAT').slice(0, 150)}`)
  await db.close()
}
{
  // cheile v1 / v3.1 cu „/” urmat de LITERĂ („/A1”) și cu traversare NU opresc revenirea (nu sunt chei v3.2)
  const db = await bazaNoua()
  await livreaza(db, MIG)
  const c = await confirmaDupa(db, ['T12S5/A1', 'GAZPET TR12 TD14 SW1'])
  const e = await elimina(db, 'MPA', 'T12S5/A1', 'cupon', ['T12S5/A2'])
  const v = await revino(db)
  ok(!c.code && !e.code && v.ok, 'revenirea trece cu „/A1” / „/A2” (sufix v1) + TD14 SW1 (v3.1) în rânduri și marcaje' + (v.ok ? '' : ': ' + v.eroare))
  await db.close()
}

console.log('5. mutanți')
const FARA_POST = t => { const a = t.indexOf('DO $post$'), b = t.indexOf('END $post$;') + 'END $post$;'.length; return t.slice(0, a) + "DO $post$ BEGIN RAISE NOTICE 'postconditii scoase (mutant)'; END $post$;" + t.slice(b) }
ok(MIG.split('DO $post$').length === 2 && MIG.indexOf('END $post$;') > MIG.indexOf('DO $post$'), 'blocul $post$ se găsește o singură dată')
const comport = async text => {
  const db = await bazaNoua()
  try {
    const idI = await seedInainte(db)
    const okI = await randuriOk(db, idI)
    const a = await livreaza(db, text)
    if (!a.ok) return ['aplicare: ' + a.eroare.slice(0, 160)]
    const d = await dryRun(db)
    const ab = await verifica(db, idI, okI)
    return [...(d.ok ? [] : ['dry-run: ' + (d.eroare || `blocuri ${d.blocuri}, rămas ${d.ramas}`).slice(0, 160)]), ...ab]
  } finally { await db.close() }
}
{
  const ab = await comport(FARA_POST(MIG))
  ok(ab.length === 0, `martor: originalul fără postcondiții trece dry-run-ul și verificările (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
}
const L_K = "  IF v_k IS NOT NULL THEN v_suf := '/' || v_k || v_suf; END IF;\n"
const L_LOC = "  IF v_loc IS NOT NULL THEN v_suf := '@' || v_loc || v_suf; END IF;\n"
const MUTANTI = [
  ['M1 fără ramura v3.2 (sudurile „/k” rămân refuzate)', [["            v_m := regexp_match(v_s, '^(?:T(?:R)?\\s*-?\\s*([0-9]{1,3})\\s*-?\\s*)?(?:TD", "            v_m := regexp_match(v_s || '!', '^(?:T(?:R)?\\s*-?\\s*([0-9]{1,3})\\s*-?\\s*)?(?:TD"],
    ["              v_m := regexp_match(v_s, '^(?:T(?:R)?\\s*-?\\s*([0-9]{1,3})\\s*-?\\s*S\\s*-?\\s*|S\\s*-?\\s*)", "              v_m := regexp_match(v_s || '!', '^(?:T(?:R)?\\s*-?\\s*([0-9]{1,3})\\s*-?\\s*S\\s*-?\\s*|S\\s*-?\\s*)"]]],
  ['M2 „/k” NU intră în sufix (SW65/2 = SW65: amestecul interzis)', [[L_K, '']]],
  ['M3 „/k” înaintea traversării în sufix („#SW/2@TD14”: altă cheie decât cea aleasă)', [[L_K + L_LOC, L_LOC + L_K]]],
  ['M4 BIS / NOU fără „/k” în „inlocuieste”', [[" || coalesce('@' || v_loc, '') || coalesce('/' || v_k, ''); END IF;", " || coalesce('@' || v_loc, ''); END IF;"]]],
  ['M5 k nul / cu zero în față acceptat', [["IF v_m[8] !~ '^[1-9][0-9]?$' THEN", "IF v_m[8] !~ '^[0-9]{1,2}$' THEN"]]],
  ['M6 fără refuzul „k > nr” (SW65/66 citit ca sudură suplimentară)', [["  IF v_k > v_nr THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'suplimentara_ambigua'); END IF;\n", '']]],
  // (M7 „fără re-normalizarea rândurilor vechi” e acum structural, S14: numărătoarea clasificării r4 o refuză la aplicare)
  ['M8 literă după „/k” acceptată (SW65/2A ghicit)', [["  IF v_k IS NOT NULL AND v_suf NOT IN ('', 'BIS', 'NOU') THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'suplimentara_litera'); END IF;\n", '']]],
  ['M9 motivele „/k” ghicite ca format (fără motivul explicit)', [["              IF v_g AND v_mot IN ('format', 'td_format') AND strpos(v_s, '/') > 0 THEN", '              IF false THEN']]],
  // r3 (granițele de rând, Jakarinos P1 / P2): garda pe textul brut și refuzul explicit
  ['M12 fără gardă („SW65\\n/2” citit peste granița de rând)', [["            v_g := coalesce(p_raw, '') ~ '^[ -~]*$';", '            v_g := true;']]],
  ['M13 garda cu \\s (tab / sfârșit de rând / U+2009 admise)', [["            v_g := coalesce(p_raw, '') ~ '^[ -~]*$';", "            v_g := coalesce(p_raw, '') ~ '^[ -~\\s]*$';"]]],
  ['M14 fără refuzul suplimentara_format pe textul negardat (motivul v3.1 „format”)', [["              IF NOT v_g AND coalesce(p_raw, '') ~ '/[^A-Za-z0-9]*[0-9]' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'suplimentara_format'); END IF;\n", '']]],
  ['M15 rafinarea „/k” și pe textul negardat („SW65/\\n” = suplimentara_fara_numar)', [["              IF v_g AND v_mot IN ('format', 'td_format') AND strpos(v_s, '/') > 0 THEN", "              IF v_mot IN ('format', 'td_format') AND strpos(v_s, '/') > 0 THEN"]]],
  ['M16 „/<cifră>” căutat pe textul curățat cu \\s (NBSP după „/” scapă)', [["IF NOT v_g AND coalesce(p_raw, '') ~ '/[^A-Za-z0-9]*[0-9]' THEN", "IF NOT v_g AND v_s ~ '/\\s*[0-9]' THEN"]]],
  ['M10 litera înaintea lui „/k” fără motivul ei', [["                              WHEN v_s ~ 'S[AWR]?\\s*-?\\s*[0-9]+\\s*[A-Z]+\\s*/\\s*[0-9]|/\\s*[0-9]+\\s*[A-Z]' THEN 'suplimentara_litera'\n", '']]],
  ['M11 seria pierdută pe ramura „/k” (SW65/2 = S65/2)', [["              v_m := ARRAY[v_m[1], v_m[3], v_m[4], v_m[5], NULL, v_m[7], v_m[2], v_m[6]];", "              v_m := ARRAY[v_m[1], NULL, v_m[4], v_m[5], NULL, v_m[7], v_m[2], v_m[6]];"]]],
]
for (const [nume, inl] of MUTANTI) {
  let ab
  try { ab = await comport(FARA_POST(aplica(MIG, inl))) } catch (e) { ab = ['excepție: ' + e.message] }
  ok(ab.length > 0 && !/^aplicare: |^excepție: /.test(ab[0]), `${nume} pică comportamental (${(ab[0] || 'NU a picat').slice(0, 160)})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
const DECL = "LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$\nDECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := ''; v_ref boolean := false; v_rem integer := 0; v_ser"
for (const [nume, inl, re] of [
  ['S1 normalizatorul DEFINER', [[DECL, DECL.replace('IMMUTABLE SET', 'IMMUTABLE SECURITY DEFINER SET')]], /functiile fn_sud_: fn_sud_cod_normalizeaza/],
  ['S2 normalizatorul VOLATILE', [[DECL, DECL.replace('IMMUTABLE SET', 'SET')]], /normalizatorul nu e corpul din aceasta migrare/],
  ['S3 GRANT EXECUTE pentru anon', [['-- ─────────── postcondiții ───────────', 'GRANT EXECUTE ON FUNCTION public.fn_sud_cod_normalizeaza(text, integer) TO anon;\n-- ─────────── postcondiții ───────────']], /functiile fn_sud_: fn_sud_cod_normalizeaza/],
  ['S4 o funcție fn_sud_ în plus', [['-- ─────────── postcondiții ───────────', 'CREATE FUNCTION public.fn_sud_zz() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT 1 $f$;\nREVOKE ALL ON FUNCTION public.fn_sud_zz() FROM PUBLIC, anon, service_role;\nGRANT EXECUTE ON FUNCTION public.fn_sud_zz() TO authenticated;\n-- ─────────── postcondiții ───────────']], /numarul functiilor fn_sud_/],
  ['S5 re-normalizarea strică un rând cu „/k”', [['-- ─────────── postcondiții ───────────', "UPDATE public.sud_buletin_randuri SET cheie = cheie || 'X' WHERE stare_cod = 'ok' AND sufix = '#SW/2';\n-- ─────────── postcondiții ───────────"]], /randuri din sud_buletin_randuri nu corespund normalizatorului v3\.2/],
  // (rândul devenit 'ok' fără cheie: îl oprește CHECK-ul existent sud_buletin_randuri_cheie_ck din 20270114a, înaintea postcondițiilor)
  ['S7 re-normalizarea nu rescrie cheia', [["         cheie = x.n->>'cheie'\n    FROM (SELECT r2.id", "         cheie = r.cheie\n    FROM (SELECT r2.id"]], /sud_buletin_randuri_cheie_ck/],
  ['S6 un CHECK nou pe sud_buletin_randuri', [['-- ─────────── postcondiții ───────────', "ALTER TABLE public.sud_buletin_randuri ADD CONSTRAINT sud_buletin_randuri_zz_ck CHECK (ordine > 0);\n-- ─────────── postcondiții ───────────"]], /numarul constrangerilor CHECK/],
  // (orice schimbare a CORPULUI normalizatorului — ex. „/k” scos din sufix — e oprită de amprenta v3.2 din postcondiție)
  ['S8 corpul normalizatorului schimbat („/k” scos din sufix)', [[L_K, '']], /normalizatorul nu e corpul din aceasta migrare/],
  // obiectele 20270128a atinse de migrare: amprenta lor din preflight ≠ cea din postcondiție
  ['S9 comentariu pe fn_sud_impartire_valida', [['-- ─────────── postcondiții ───────────', "COMMENT ON FUNCTION public.fn_sud_impartire_valida(jsonb, integer) IS 'x';\n-- ─────────── postcondiții ───────────"]], /obiectele 20270128a \(sud_impartiri \/ fn_sud_impartire_\*\) s-au schimbat/],
  ['S10 politica sud_impartiri relaxată', [['-- ─────────── postcondiții ───────────', 'DROP POLICY sud_impartiri_citire ON public.sud_impartiri;\nCREATE POLICY sud_impartiri_citire ON public.sud_impartiri FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);\n-- ─────────── postcondiții ───────────']], /obiectele 20270128a .* s-au schimbat/],
  ['S11 un index nou pe sud_impartiri', [['-- ─────────── postcondiții ───────────', 'CREATE INDEX sud_impartiri_zz_ix ON public.sud_impartiri (creat_la);\n-- ─────────── postcondiții ───────────']], /obiectele 20270128a .* s-au schimbat/],
  ['S12 corpul fn_sud_impartire_salveaza înlocuit', [['-- ─────────── postcondiții ───────────', "CREATE OR REPLACE FUNCTION public.fn_sud_impartire_salveaza(p_cheie uuid, p_rezultat jsonb, p_cost_usd numeric, p_cost_cunoscut boolean, p_eroare text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN 1; END $f$;\n-- ─────────── postcondiții ───────────"]], /obiectele 20270128a .* s-au schimbat/],
  ['S13 o coloană nouă pe sud_impartiri', [['-- ─────────── postcondiții ───────────', 'ALTER TABLE public.sud_impartiri ADD COLUMN zz text;\n-- ─────────── postcondiții ───────────']], /obiectele 20270128a .* s-au schimbat/],
  // r4: numărătoarea clasificării (fostul M7: re-normalizarea nu scrie nimic) și postcondiția „rândurile ok de dinainte octet cu octet, nerescrise”
  ['S14 fără re-normalizarea rândurilor vechi', [["           WHERE r2.stare_cod = 'nepotrivit') x", '           WHERE false) x']], /re-normalizarea a scris 0 randuri, clasificarea a numarat 11 \(ok 4 \+ doar motivul 6 \+ alte coloane 1\)/],
  // un rând 'ok' vechi atins pe o coloană nederivată (cod_raw cu un spațiu la final: aceeași cheie, deci „toate = v3.2” trece)
  ['S15 un rând ok vechi atins (cod_raw + spațiu, aceeași cheie)', [['-- ─────────── postcondiții ───────────', "UPDATE public.sud_buletin_randuri SET cod_raw = cod_raw || ' ' WHERE cod_raw = 'T12SA1';\n-- ─────────── postcondiții ───────────"]], /randurile ok de dinainte nu mai sunt octet cu octet/],
  // un rând 'ok' vechi rescris cu ACELEAȘI valori (octeții identici, dar rândul a fost atins de tranzacție)
  ['S16 rândurile ok vechi rescrise identic', [['-- ─────────── postcondiții ───────────', "UPDATE public.sud_buletin_randuri SET stare_cod = stare_cod WHERE stare_cod = 'ok' AND sufix !~ '/[0-9]';\n-- ─────────── postcondiții ───────────"]], /randurile ok de dinainte nu mai sunt octet cu octet/],
  // un rând 'nepotrivit' pe care v3.2 nu-l schimbă, rescris identic: rândurile scrise ≠ cele re-normalizate
  ['S17 un rând nepotrivit neschimbat rescris', [['-- ─────────── postcondiții ───────────', "UPDATE public.sud_buletin_randuri SET motiv_cod = motiv_cod WHERE cod_raw = 'T12S88?1';\n-- ─────────── postcondiții ───────────"]], /randurile scrise de migrare nu sunt exact cele re-normalizate \(asteptat 11\/4\)/],
]) {
  const db = await bazaNoua()
  await seedInainte(db)
  const s = await stare(db)
  let r
  try { r = await livreaza(db, aplica(MIG, inl)) } catch (e) { r = { ok: false, eroare: 'mutant inaplicabil: ' + e.message } }
  ok(!r.ok && re.test(r.eroare) && !/mutant inaplicabil/.test(r.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `${nume}: refuzat (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  await db.close()
}
{
  // revenirea care atinge obiectele 20270128a: postcondiția ei o oprește, nimic schimbat
  const CAP_RP = 'DO $post$\nDECLARE v_n bigint;\n'
  for (const [nume, sql] of [['comentariu pe fn_sud_impartire_rezerva', "COMMENT ON FUNCTION public.fn_sud_impartire_rezerva(uuid, text, text, integer, text) IS 'x';\n"],
    ['EXECUTE pentru anon pe fn_sud_impartire_valida', 'GRANT EXECUTE ON FUNCTION public.fn_sud_impartire_valida(jsonb, integer) TO anon;\n']]) {
    const db = await bazaNoua()
    await livreaza(db, MIG)
    const s = await stare(db)
    let v
    try { v = await revino(db, aplica(REV, [[CAP_RP, sql + CAP_RP]])) } catch (e) { v = { ok: false, eroare: 'mutant inaplicabil: ' + e.message } }
    ok(!v.ok && /revenire post: obiectele 20270128a \(sud_impartiri \/ fn_sud_impartire_\*\) s-au schimbat/.test(v.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s),
      `revenirea mutantă (${nume}): refuzată de postcondiție, nimic schimbat (${(v.eroare || 'APLICAT').slice(0, 110)})`)
    await db.close()
  }
}
console.log('   pe gărzile migrării și ale revenirii (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${JSON.stringify(await stare(db))}` } finally { await db.close() }
}
const SCEN = {
  normDeriva: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'format'); END $f$`); return livreaza(db, FARA_POST(t)) },
  trDeriva: async (db, t) => { await seedInainte(db); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_tronson_nr(p_cod text) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$ SELECT 12 $f$`); return livreaza(db, FARA_POST(t)) },
  decalat: async (db, t) => { await seedInainte(db); await db.exec(`UPDATE public.executie_tronsoane SET cod = 'TR13' WHERE id = ${TA12}`); return livreaza(db, FARA_POST(t)) },
  // o coordonată / un marcaj pe care v3.1 nu-l citea și v3.2 îl citește altfel (scris direct, ca postgres): postcondiția compară amprentele v3.1 / v3.2
  coordV32: async (db, t) => { await db.exec(`INSERT INTO public.sud_coordonate_incarcari (id, proiect_id, tronson_id, fisier_path, fisier_nume, fisier_sha256, nr_randuri, incarcat_de) OVERRIDING SYSTEM VALUE VALUES (77, ${PA}, ${TA12}, '${PA}/${TA12}/x.txt', 'x.txt', '${'a'.repeat(64)}', 1, '${U.MPA}');
    INSERT INTO public.sud_coordonate (incarcare_id, proiect_id, tronson_id, linie, cod_raw, cod, cheie, cod_corectat, x, y, z) VALUES (77, ${PA}, ${TA12}, 1, 'T12SW65/2', 'T12SW65/2', 'T12S65', false, 1, 2, 3)`); return livreaza(db, t) },
  elimV32: async (db, t) => { await db.exec(`INSERT INTO public.sud_suduri_eliminate (proiect_id, tronson_id, cheie, motiv, inlocuita_de, creat_de) VALUES (${PA}, ${TA12}, 'T12S7', 'cupon', ARRAY['T12SW7/2'], '${U.MPA}')`); return livreaza(db, t) },
  revElim: async (db, t) => { await livreaza(db, MIG); await elimina(db, 'MPA', 'T12SW65/2', 'cupon'); return revino(db, t) },
  revCoord: async (db, t) => { await livreaza(db, MIG); await coordIncarca(db, 'MPA', 'cr', [crand(1, 'T12SW65/2')]); return revino(db, t) },
  revCorp: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'format'); END $f$`); return revino(db, t) },
  // 20270128a derivată (corpul salvării înlocuit, aceleași atribute): numărătorile trec, doar amprenta 20270128a o oprește
  imp28Deriva: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_impartire_salveaza(p_cheie uuid, p_rezultat jsonb, p_cost_usd numeric, p_cost_cunoscut boolean, p_eroare text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN 1; END $f$`); return livreaza(db, t) },
}
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără amprenta normalizatorului v3.1', 'mig', [["          ('public.fn_sud_cod_normalizeaza(text, integer)', 'ee4d7801465449621adc859a79071fd5', 'plpgsql'),\n", '']], 'normDeriva'],
  ['P2 migrare: fără amprenta lui fn_sud_tronson_nr', 'mig', [[",\n          ('public.fn_sud_tronson_nr(text)', '98b53b0b9a5285bf189e7f4dec9c0d5e', 'sql')) a(semnatura, amprenta, limbaj)", ") a(semnatura, amprenta, limbaj)"]], 'trDeriva'],
  ['P3 migrare: fără preflight-ul „toate rândurile = v3.1”', 'mig', [["  IF v_n > 0 THEN\n    RAISE EXCEPTION '20270132a: % randuri din sud_buletin_randuri nu corespund normalizatorului v3.1;", "  IF false THEN\n    RAISE EXCEPTION '20270132a: % randuri din sud_buletin_randuri nu corespund normalizatorului v3.1;"]], 'decalat'],
  ['P4 migrare: fără amprenta v3.1 / v3.2 a coordonatelor', 'mig', [["       WHERE c.id <= split_part(current_setting('gazpet.v32_coord', true), '/', 1)::bigint) IS DISTINCT FROM current_setting('gazpet.v32_coord', true) THEN", "       WHERE c.id <= split_part(current_setting('gazpet.v32_coord', true), '/', 1)::bigint) IS NULL THEN"]], 'coordV32'],
  ['P5 migrare: fără amprenta v3.1 / v3.2 a sudurilor eliminate', 'mig', [["       WHERE e.id <= split_part(current_setting('gazpet.v32_elim', true), '/', 1)::bigint) IS DISTINCT FROM current_setting('gazpet.v32_elim', true) THEN", "       WHERE e.id <= split_part(current_setting('gazpet.v32_elim', true), '/', 1)::bigint) IS NULL THEN"]], 'elimV32'],
  ['P6 migrare: fără amprenta corpului fn_sud_impartire_salveaza (20270128a)', 'mig', [["md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta OR l.lanname IS DISTINCT FROM 'plpgsql'\n", "l.lanname IS DISTINCT FROM 'plpgsql'\n"]], 'imp28Deriva'],
  ['R1 revenire: fără numărarea marcajelor de eliminare', 'rev', [['  IF v_n + v_e + v_c + v_i > 0 THEN', '  IF v_n + v_c + v_i > 0 THEN']], 'revElim'],
  ['R2 revenire: fără numărarea coordonatelor', 'rev', [['  IF v_n + v_e + v_c + v_i > 0 THEN', '  IF v_n + v_e + v_i > 0 THEN']], 'revCoord'],
  // (fără numărarea rândurilor de buletin, un rând 'ok' cu „/k” e oprit oricum de postcondiția revenirii „toate rândurile = v3.1”: plasa a doua)
  ['R3 revenire: fără amprenta corpului v3.2', 'rev', [[`WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)') AND md5(replace(p.prosrc, chr(13), '')) = '${aV32}'`, "WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)')"]], 'revCorp'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro) && /^APLICAT/.test(rm), `${nume} prins: original «${ro.slice(0, 110)}» / mutant «${rm.slice(0, 90)}»`)
}

console.log(`\n${nrOk} verificări OK, ${esec} NU`)
console.log(esec ? `EȘEC: ${esec} verificări picate` : 'TOATE VERIFICĂRILE AU TRECUT')
process.exit(esec ? 1 : 0)
