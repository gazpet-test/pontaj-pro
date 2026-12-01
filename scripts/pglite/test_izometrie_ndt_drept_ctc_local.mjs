// Proba LOCALĂ a migrării 20270121a (CTC S2b: dreptul responsabilului CTC pe buletinele NDT, rubrica „Responsabili CTC” a firmei) pe PGlite — NU atinge nicio bază reală.
// Baza = „producția de după 20270120a”: scheletele 20270114a + 20270115b + 20270116a + 20270121a (_hr_azi), seed-ul sintetic (conturi, proiecte, module,
//   accesul restrâns la proiecte), apoi 20270114a, 20270115b, 20270116a și 20270120a livrate ca runnerul (plafonul extins, marcajele, pasul L15 v2 real).
//   20270121a se livrează la fel; revenirea cu 2000. Rubrica se populează DUPĂ migrare, prin RPC-urile ei, ca owner (așa cum o face ecranul).
// 0. validatorul runnerului (15000 + --plafon-extins / 2000), fișiere LF fără BOM, detectorul porților, amprentele md5 calculate din texte: corpurile
//    vechi (20270114a / 20270115b / 20270120a / 20261018a) din preflight, corpurile noi din postcondiții și din revenire, corpurile din revenire =
//    textele vechi (verbatim), corpurile noi = cele vechi + EXACT condiția de drept; politicile din migrare = textele 20270114a cu funcția nouă.
// 1. refuzurile migrării (marcaj, plafon, L15, porți roșii, fără 20270120a, corpuri derivate, _hr_azi derivată, coloane, FORCE RLS, politici schimbate,
//    obiecte în plus, tabelul / RPC-urile deja existente, reaplicare) — nimic schimbat.
// 2. livrarea L15 v2: manifestul generat = lista revizuită supabase/tests/20270121a_izometrie_ndt_drept_ctc.l15.obiecte.tsv (--scrie-obiecte o rescrie);
//    GLOBAL greșit / manifest incomplet = refuz; livrarea aprobată + garda finală; dry-run-ul de pe clonă rulează aici și nu lasă nimic.
// 3. COMPORTAMENT = dry-run-ul + verificările de aici: rubrica (RPC-uri, refuzuri, istoric), matricea dreptului (12 conturi × 2 proiecte, așteptatul scris
//    de mână), nivelele vechi ale lui fn_sud_drept IDENTICE înainte / după (fotografie), încărcarea / confirmarea / citirea AI de către CTC pe ORICE proiect,
//    refuzurile (retras, viitor, fără modul, proiect nepermis, fără rubrică), retragerea imediată, ce rămâne la MP, storage, anon, service_role.
// 4. revenirea: aplicare → revenire → reaplicare; cu rânduri în rubrică = REFUZ (L14), după golire trece și anunță buletinele CTC; refuzurile revenirii.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: dry-run-ul / verificările îi prind), structurali (postcondițiile), pe gărzi (P / R).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): npm install --no-save @electric-sql/pglite && node scripts/pglite/test_izometrie_ndt_drept_ctc_local.mjs
//   (--scrie-obiecte rescrie lista revizuită L15 din manifestul generat; PGLITE_DIR = folderul cu pachetul @electric-sql/pglite, dacă nu e în node_modules)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const { PGlite } = await import(process.env.PGLITE_DIR ? pathToFileURL(join(process.env.PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href : '@electric-sql/pglite')
const TMP = mkdtempSync(join(tmpdir(), 'ndtctc_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270121a_izometrie_ndt_drept_ctc', NUME_REV = NUME + '_ROLLBACK'
const NUME14 = '20270114a_izometrie_buletine_ndt', NUME15 = '20270115b_izometrie_ndt_citiri', NUME16 = '20270116a_izometrie_coordonate_clase_subcontr'
const NUME20 = '20270120a_izometrie_ndt_remediere', NUME18 = '20261018a_hr_decizii_registru'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_SCHELET = `supabase/tests/${NUME}_schelet.sql`
const F_MIG14 = `supabase/migrations/${NUME14}.sql`, F_SCHELET14 = `supabase/tests/${NUME14}_schelet.sql`
const F_MIG15 = `supabase/migrations/${NUME15}.sql`, F_SCHELET15 = `supabase/tests/${NUME15}_schelet.sql`
const F_MIG16 = `supabase/migrations/${NUME16}.sql`, F_SCHELET16 = `supabase/tests/${NUME16}_schelet.sql`
const F_MIG20 = `supabase/migrations/${NUME20}.sql`, F_MIG18 = `supabase/migrations/${NUME18}.sql`
const F_FIXTURI = 'scripts/pglite/fixturi/executie_constrangeri_productie.sql'
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? readFileSync(process.argv[i + 1], 'utf8').replace(/\r/g, '') : null }
const MIG = arg('--mig') ?? citeste(F_MIG), REV = arg('--rev') ?? citeste(F_REV), DRY = citeste(F_DRY), SCHELET = citeste(F_SCHELET)
const MIG14 = citeste(F_MIG14), SCHELET14 = citeste(F_SCHELET14), MIG15 = citeste(F_MIG15), SCHELET15 = citeste(F_SCHELET15)
const MIG16 = citeste(F_MIG16), SCHELET16 = citeste(F_SCHELET16), MIG20 = citeste(F_MIG20), MIG18 = citeste(F_MIG18)
const FIXTURI = citeste(F_FIXTURI)
const DRY_BLOCURI = 10   // t_migrare, fixturi, t_rubrica, t_drept, t_incarca, t_confirma, t_restul_scriere, t_citire_ai, t_retragere_imediata, t_anon

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
// înlocuiri cu numărul EXACT de apariții cerut (implicit 1); un text găsit altfel = mutant greșit, nu rezultat
const aplicaN = (text, lista, cerut = 1) => {
  let t = text
  for (const [din, in_] of lista) {
    const n = t.split(din).length - 1
    if (n !== cerut) throw new Error(`mutantul găsește textul de ${n} ori (cerut ${cerut}): ` + din.slice(0, 100))
    t = t.split(din).join(in_)
  }
  return t
}
const aplica = (text, lista) => aplicaN(text, lista, 1)
const arguments_n = nume => { const m = nume.match(/×(\d)$/); return m ? Number(m[1]) : (/în pre și post$/.test(nume) ? 2 : 1) }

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

// ── conturile (sintetice) și datele: ca proba 20270120a + conturile rubricii în toate situațiile ──
//   CTC = responsabil în rubrică (modul ctc) → buletine pe ORICE proiect; CTCB = al doilea responsabil (modul ctc); RETRAS = adăugat apoi retras;
//   VIITOR = de_la mâine; FARAMOD = în rubrică, fără niciun modul; RESTRANS = în rubrică, modul ctc, acces 20261209a doar pe A; EXEMOD = în rubrică cu
//   modulul executie (nu ctc); NOMOD = modul străin, fără rubrică; EXE = editor executie fără rubrică; FARAFISA = cont fără fișă (nu poate fi în rubrică)
const U = {
  OWNER: '00000000-0000-4000-8000-0000000000d1', MPA: '00000000-0000-4000-8000-0000000000d2', MPB: '00000000-0000-4000-8000-0000000000d3',
  EXE: '00000000-0000-4000-8000-0000000000d4', CTC: '00000000-0000-4000-8000-0000000000d5', NOMOD: '00000000-0000-4000-8000-0000000000d6',
  CTCB: '00000000-0000-4000-8000-0000000000e1', RETRAS: '00000000-0000-4000-8000-0000000000e2', VIITOR: '00000000-0000-4000-8000-0000000000e3',
  FARAMOD: '00000000-0000-4000-8000-0000000000e4', RESTRANS: '00000000-0000-4000-8000-0000000000e5', EXEMOD: '00000000-0000-4000-8000-0000000000e6',
  FARAFISA: '00000000-0000-4000-8000-0000000000e7',
}
const E = { CTC: 9005, CTCB: 9011, RETRAS: 9012, VIITOR: 9013, FARAMOD: 9014, RESTRANS: 9015, EXEMOD: 9016, LIBER: 9017 }
const PA = 101, PB = 102, TA12 = 1201, TB12 = 2201, KA = 5001, KB = 5002
// executie_pachete_lansare pe PRODUCȚIE (scris de mână din dumpul schemei clonei, CREATE TABLE public.executie_pachete_lansare): [coloană, tip, NOT NULL]
const PACHETE_PROD = [['id', 'bigint', true], ['proiect_id', 'bigint', true], ['tronson_id', 'bigint', true], ['numar_document', 'integer', false],
  ['cod_document_full', 'text', false], ['revizie', 'integer', true], ['parent_pachet_id', 'bigint', false], ['legare_de_pachet_id', 'bigint', false],
  ['km_start_m', 'integer', false], ['data_lansare', 'date', false], ['respins_la', 'timestamp with time zone', false], ['respins_motiv', 'text', false],
  ['nr_tevi', 'integer', true], ['total_lungime_m', 'numeric(10,2)', true], ['nr_pending_sant', 'integer', true], ['observatii', 'text', false],
  ['created_at', 'timestamp with time zone', true], ['updated_at', 'timestamp with time zone', true], ['tip_pachet', 'text', true], ['status', 'text', true],
  ['trimis_aprobare_la', 'timestamp with time zone', false], ['aprobat_la', 'timestamp with time zone', false], ['aprobat_de', 'text', false],
  ['pdf_aprobare_path', 'text', false], ['pdf_aprobare_nume', 'text', false]]
const SEED = `
INSERT INTO public.employees (id, name) VALUES (9001, 'MP UNU'), (9002, 'MP DOI'), (${E.CTC}, 'CTC UNU'), (${E.CTCB}, 'CTC DOI'), (${E.RETRAS}, 'CTC RETRAS'),
  (${E.VIITOR}, 'CTC VIITOR'), (${E.FARAMOD}, 'CTC FARA MODUL'), (${E.RESTRANS}, 'CTC RESTRANS'), (${E.EXEMOD}, 'CTC EXECUTIE'), (${E.LIBER}, 'FARA CONT');
INSERT INTO public.profiles (id, name, is_owner, employee_id) VALUES ('${U.OWNER}', 'OWNER', true, NULL), ('${U.MPA}', 'MPA', false, 9001),
  ('${U.MPB}', 'MPB', false, 9002), ('${U.EXE}', 'EXE', false, NULL), ('${U.CTC}', 'CTC', false, ${E.CTC}), ('${U.NOMOD}', 'NOMOD', false, NULL),
  ('${U.CTCB}', 'CTCB', false, ${E.CTCB}), ('${U.RETRAS}', 'RETRAS', false, ${E.RETRAS}), ('${U.VIITOR}', 'VIITOR', false, ${E.VIITOR}),
  ('${U.FARAMOD}', 'FARAMOD', false, ${E.FARAMOD}), ('${U.RESTRANS}', 'RESTRANS', false, ${E.RESTRANS}), ('${U.EXEMOD}', 'EXEMOD', false, ${E.EXEMOD}),
  ('${U.FARAFISA}', 'FARAFISA', false, NULL);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.EXE}', 'executie', 'editor'), ('${U.CTC}', 'ctc', 'editor'),
  ('${U.NOMOD}', 'logistica', 'admin'), ('${U.CTCB}', 'ctc', 'editor'), ('${U.RETRAS}', 'ctc', 'editor'), ('${U.VIITOR}', 'ctc', 'editor'),
  ('${U.RESTRANS}', 'ctc', 'editor'), ('${U.EXEMOD}', 'executie', 'editor'), ('${U.FARAFISA}', 'ctc', 'editor');
INSERT INTO public.executie_proiecte (id, cod_intern, nume, mp_employee_id) VALUES (${PA}, 'TEST-A', 'Proiect A', 9001), (${PB}, 'TEST-B', 'Proiect B', 9002);
INSERT INTO public.executie_tronsoane (id, proiect_id, cod) VALUES (${TA12}, ${PA}, 'TR12'), (${TB12}, ${PB}, 'TR12');
INSERT INTO public.executie_pachete_lansare (id, proiect_id, tronson_id, km_start_m, revizie, cod_document_full, updated_at)
  VALUES (${KA}, ${PA}, ${TA12}, 1200, 1, 'DOC-A', '2026-11-20 10:00:00+02'), (${KB}, ${PB}, ${TB12}, 0, 0, 'DOC-B', '2026-11-20 10:00:00+02');
INSERT INTO public.executie_tevi (id, pachet_id, poz_in_pachet, tip_rand, serie_unica, sudura_cod, lungime_m, tip, sarja)
  VALUES (71, ${KA}, 1, 'teava', 'S-1', 'T12S1', 12.5, 'T', 'SJ1'), (72, ${KA}, 2, 'teava', 'S-2', 'T12S2', 11.75, 'T', 'SJ1');
-- RESTRANS: accesul la proiecte (20261209a) doar pe A
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('${U.RESTRANS}', ${PA}, 'viewer');`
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
// baza „de după 20270120a” (fără 20270121a); { fara20: true } = fără 20270120a (migrarea trebuie să refuze: cere corpul 20270120a al confirmării)
async function bazaNoua({ fara20 = false } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET14)
  await db.exec(SCHELET15)
  await db.exec(SCHELET16)
  await db.exec(SCHELET)
  await db.exec(SEED)
  for (const [t, n] of [[MIG14, NUME14], [MIG15, NUME15], [MIG16, NUME16], ...(fara20 ? [] : [[MIG20, NUME20]])]) {
    const a = await livreaza(db, t, { nume: n })
    if (!a.ok) throw new Error(`${n} nu se aplică pe baza probei: ` + a.eroare)
  }
  return db
}

// starea obiectelor (pentru „nimic schimbat”): relațiile public + storage, funcțiile (corp, ACL, DEFINER, volatilitate), constrângerile, coloanele,
// politicile, ștampilele porților, rândurile sud_ / rubricii (număr + conținut)
const TABELE = ['sud_metode_proiect', 'sud_buletine', 'sud_buletin_randuri', 'sud_suduri_eliminate', 'sud_export_deblocari', 'sud_exporturi', 'sud_citiri',
  'sud_coordonate_incarcari', 'sud_coordonate', 'sud_clase_surse', 'sud_clase_interval', 'sud_pachete_subcontractor', 'ctc_responsabili']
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
  (to_regprocedure('public.fn_sud_drept_buletine(bigint)') IS NOT NULL)::int AS b,
  (to_regclass('public.ctc_responsabili') IS NOT NULL)::int AS r,
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_ctc\\_responsabil\\_%')::int AS rpc`)).rows[0]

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
const urca = (db, cont, cale) => ca(db, cont, `INSERT INTO storage.objects (bucket_id, name, owner, owner_id) VALUES ('izo-ndt', $1, auth.uid(), auth.uid()::text)`, [cale], { commit: true })
const incarca = (db, cont, numar, cale, amprenta, tronson = TA12, data = '2026-10-06') => ca(db, cont, `SELECT public.fn_sud_buletin_incarca($1::bigint, 'PA-UT', $2, $3::date, 'LAB', $4, 'b.pdf', $5, NULL, NULL) AS id`,
  [tronson, numar, data, cale, amprenta], { commit: true })
const confirma = (db, cont, id, randuri) => ca(db, cont, `SELECT public.fn_sud_buletin_confirma($1::bigint, 1, $2::jsonb) AS n`, [id, JSON.stringify(randuri)], { commit: true })
const adauga = (db, cont, emp, deLa = null, motiv = null, o = { commit: true }) => ca(db, cont, `SELECT public.fn_ctc_responsabil_adauga($1::integer, $2::date, $3) AS id`, [emp, deLa, motiv], o)
const retrage = (db, cont, id, motiv, o = { commit: true }) => ca(db, cont, `SELECT public.fn_ctc_responsabil_retrage($1::bigint, $2) AS id`, [id, motiv], o)
const R = (cod, rezultat = 'acceptat', data = '2026-10-05') => ({ cod_raw: cod, rezultat, data_inspectie: data })
const CONTURI = ['OWNER', 'MPA', 'MPB', 'EXE', 'CTC', 'NOMOD', 'CTCB', 'RETRAS', 'VIITOR', 'FARAMOD', 'RESTRANS', 'EXEMOD', 'FARAFISA']
// fotografia nivelelor VECHI ale lui fn_sud_drept (citire / export / scriere) pe toate conturile × PA / PB, ca text; trebuie identică înainte / după
async function nivelVechi(db) {
  const out = []
  for (const c of CONTURI) for (const p of [PA, PB]) {
    const r = await ca(db, c, `SELECT public.fn_sud_drept($1, 'citire') AS c, public.fn_sud_drept($1, 'export') AS e, public.fn_sud_drept($1, 'scriere') AS s`, [p])
    out.push(`${c}/${p}:${r.code ? 'ERR ' + r.code : [r.rows[0].c, r.rows[0].e, r.rows[0].s].map(x => x ? 't' : 'f').join('')}`)
  }
  return out.join(' ')
}
// matricea dreptului buletinelor DUPĂ popularea rubricii (scrisă de mână, decizia S0-4 / 4A + rubrica firmei): cont → [PA, PB]
const ASTEPTAT_BULETINE = {
  OWNER: ['t', 't'], MPA: ['t', 'f'], MPB: ['f', 't'], EXE: ['f', 'f'], CTC: ['t', 't'], NOMOD: ['f', 'f'], CTCB: ['t', 't'],
  RETRAS: ['f', 'f'], VIITOR: ['f', 'f'], FARAMOD: ['f', 'f'], RESTRANS: ['t', 'f'], EXEMOD: ['t', 't'], FARAFISA: ['f', 'f'],
}
// proiect inexistent (-1): adevărat DOAR pentru cei cu drept pe ORICE id — owner (fn_sud_drept, neschimbat) și responsabilul nerestrâns (citirea 20261209a
// = toate proiectele, rubrica e a firmei); RESTRANS nu (20261209a îi dă doar A)
const ASTEPTAT_INEXISTENT = new Set(['OWNER', 'CTC', 'CTCB', 'EXEMOD'])
// nivelele vechi, scrise de mână: cont → PA, PB ca „citire export scriere” (regula 20270114a: MP-ul FĂRĂ modul executie / ctc n-are „citire”, dar are
// export / scriere pe proiectul lui; RESTRANS vede doar A — neschimbat aici)
const ASTEPTAT_VECHI = {
  OWNER: ['ttt', 'ttt'], MPA: ['ftt', 'fff'], MPB: ['fff', 'ftt'], EXE: ['ttf', 'ttf'], CTC: ['tff', 'tff'], NOMOD: ['fff', 'fff'], CTCB: ['tff', 'tff'],
  RETRAS: ['tff', 'tff'], VIITOR: ['tff', 'tff'], FARAMOD: ['fff', 'fff'], RESTRANS: ['tff', 'fff'], EXEMOD: ['ttf', 'ttf'], FARAFISA: ['tff', 'tff'],
}
const vechiAsteptat = CONTURI.flatMap(c => [PA, PB].map((p, i) => `${c}/${p}:${ASTEPTAT_VECHI[c][i]}`)).join(' ')

// rubrica, ca owner, prin RPC-uri (așa cum o face ecranul): CTC, CTCB, VIITOR (de mâine), FARAMOD, RESTRANS, EXEMOD active; RETRAS adăugat + retras.
// Întoarce lista abaterilor (goală = bine) și id-urile rândurilor.
async function populeazaRubrica(db) {
  const ab = [], id = {}
  const asteapta = (cond, msg, r) => { if (!cond) ab.push(msg + (r === undefined ? '' : ': ' + JSON.stringify(r).slice(0, 260))) }
  const azi = (await q(db, 'SELECT public._hr_azi()::text AS z'))[0].z
  const maine = (await q(db, `SELECT (public._hr_azi() + 1)::text AS z`))[0].z
  for (const [k, emp, deLa, motiv] of [['CTC', E.CTC, null, 'responsabil CTC al firmei'], ['CTCB', E.CTCB, azi, ''], ['RETRAS', E.RETRAS, null, 'se retrage'],
    ['VIITOR', E.VIITOR, maine, 'de maine'], ['FARAMOD', E.FARAMOD, null, null], ['RESTRANS', E.RESTRANS, null, 'acces restrans'], ['EXEMOD', E.EXEMOD, null, 'modul executie']]) {
    const r = await adauga(db, 'OWNER', emp, deLa, motiv)
    asteapta(!r.code && Number(r.rows?.[0]?.id) > 0, `owner adaugă ${k} în rubrică`, r); id[k] = Number(r.rows?.[0]?.id)
  }
  const rr = await retrage(db, 'OWNER', id.RETRAS, 'nu mai e responsabil')
  asteapta(!rr.code && Number(rr.rows?.[0]?.id) === id.RETRAS, 'owner retrage RETRAS', rr)
  return { ab, id, azi }
}

// ── verificările de comportament (în plus față de dry-run): lista abaterilor (goală = bine); așteptatul scris de mână (L25) ──
async function verifica(db, fotografieVeche) {
  const ab = []
  const asteapta = (cond, msg, r) => { if (!cond) ab.push(msg + (r === undefined ? '' : ': ' + JSON.stringify(r).slice(0, 260))) }
  try {
    // 0. rubrica goală după migrare; ÎNAINTE de populare nimeni în afara owner-ului / MP-ului n-are buletine (rubrica goală = comportamentul de azi)
    let r = await q(db, 'SELECT count(*)::int AS n FROM public.ctc_responsabili'); asteapta(r[0]?.n === 0, 'rubrica e goală după migrare', r)
    r = await ca(db, 'CTC', `SELECT public.fn_sud_drept_buletine($1) AS a`, [PA]); asteapta(!r.code && r.rows[0].a === false, 'rubrica goală: CTC n-are buletine (ca azi)', r)
    // 1. RPC-urile rubricii: ne-owner refuzat (42501), scrierea directă refuzată (42501), angajat inexistent / de_la departe / motiv lung (22023)
    r = await adauga(db, 'MPA', E.CTC); asteapta(r.code === '42501', 'MP adaugă în rubrică = 42501', r)
    r = await adauga(db, 'CTC', E.CTC); asteapta(r.code === '42501', 'un angajat se adaugă singur = 42501', r)
    r = await ca(db, 'OWNER', `INSERT INTO public.ctc_responsabili (employee_id, de_la, creat_de) VALUES ($1, public._hr_azi(), auth.uid()) RETURNING id`, [E.CTC]); asteapta(r.code === '42501', 'owner scrie direct în rubrică = 42501 (doar RPC)', r)
    r = await adauga(db, 'OWNER', -5); asteapta(r.code === '22023', 'angajat inexistent = 22023', r)
    r = await adauga(db, 'OWNER', E.LIBER, '2031-01-01'); asteapta(r.code === '22023', 'de_la peste un an = 22023', r)
    r = await adauga(db, 'OWNER', E.LIBER, null, 'm'.repeat(501)); asteapta(r.code === '22023', 'motiv peste 500 = 22023', r)
    r = await q(db, 'SELECT count(*)::int AS n FROM public.ctc_responsabili'); asteapta(r[0]?.n === 0, 'refuzurile n-au scris nimic', r)
    // 2. popularea (owner, prin RPC) + duplicatul activ (23505, nimic scris) + retragerea repetată (55000) + rând inexistent (22023) + fără motiv (22023)
    const pop = await populeazaRubrica(db); ab.push(...pop.ab)
    r = await adauga(db, 'OWNER', E.CTC, null, 'din nou'); asteapta(r.code === '23505' && /responsabil_deja_activ/.test(r.message), 'același angajat a doua oară = 23505', r)
    r = await retrage(db, 'OWNER', pop.id.RETRAS, 'din nou'); asteapta(r.code === '55000', 'retragerea repetată = 55000', r)
    r = await retrage(db, 'OWNER', -9, 'x'); asteapta(r.code === '22023', 'retragerea unui rând inexistent = 22023', r)
    r = await retrage(db, 'OWNER', pop.id.CTCB, '   '); asteapta(r.code === '22023', 'retragerea fără motiv = 22023', r)
    r = await retrage(db, 'MPA', pop.id.CTCB, 'motiv'); asteapta(r.code === '42501', 'MP retrage = 42501', r)
    r = await ca(db, 'OWNER', `UPDATE public.ctc_responsabili SET activ = true WHERE id = $1 RETURNING id`, [pop.id.RETRAS]); asteapta(r.code === '42501', 'owner reactivează direct = 42501', r)
    r = await ca(db, 'OWNER', `DELETE FROM public.ctc_responsabili WHERE id = $1 RETURNING id`, [pop.id.RETRAS]); asteapta(r.code === '42501', 'owner șterge direct = 42501', r)
    r = await q(db, `SELECT activ, pana_la::text AS p, retras_de, retras_motiv, de_la::text AS d FROM public.ctc_responsabili WHERE id = $1`, [pop.id.RETRAS])
    asteapta(r[0]?.activ === false && r[0]?.p === pop.azi && r[0]?.retras_de === U.OWNER && r[0]?.retras_motiv === 'nu mai e responsabil' && r[0]?.d === pop.azi, 'rândul retras: activ f, pana_la = azi, retras_de owner, motivul', r)
    // re-adăugarea după retragere = rând NOU (istoricul rămâne), apoi retras la loc
    r = await adauga(db, 'OWNER', E.RETRAS, null, 'din nou'); asteapta(!r.code && Number(r.rows[0].id) !== pop.id.RETRAS, 're-adăugarea după retragere = rând nou', r)
    r = await retrage(db, 'OWNER', Number(r.rows?.[0]?.id), 'din nou retras'); asteapta(!r.code, 'retras din nou', r)
    r = await q(db, `SELECT count(*)::int AS n, count(*) FILTER (WHERE activ)::int AS a FROM public.ctc_responsabili WHERE employee_id = $1`, [E.RETRAS]); asteapta(r[0]?.n === 2 && r[0]?.a === 0, 'istoricul lui RETRAS: 2 rânduri, 0 active', r)
    r = await q(db, `SELECT count(*)::int AS n, count(*) FILTER (WHERE activ)::int AS a FROM public.ctc_responsabili`); asteapta(r[0]?.n === 8 && r[0]?.a === 6, 'rubrica: 8 rânduri, 6 active', r)
    // citirea rubricii: orice cont logat (și fără modul CTC) o vede întreagă; anon nu
    r = await ca(db, 'NOMOD', 'SELECT count(*)::int AS n FROM public.ctc_responsabili'); asteapta(!r.code && r.rows[0].n === 8, 'un cont fără modul CTC citește rubrica', r)
    r = await ca(db, null, 'SELECT count(*) FROM public.ctc_responsabili', [], { rol: 'anon' }); asteapta(r.code === '42501', 'anon nu citește rubrica', r)
    // 3. matricea dreptului buletinelor (13 conturi × 2 proiecte) + NULL = fals; proiect inexistent după ASTEPTAT_INEXISTENT
    for (const c of CONTURI) {
      r = await ca(db, c, `SELECT public.fn_sud_drept_buletine($1) AS a, public.fn_sud_drept_buletine($2) AS b, public.fn_sud_drept_buletine(NULL) AS n, public.fn_sud_drept_buletine(-1) AS x`, [PA, PB])
      const got = r.code ? 'ERR ' + r.code : [r.rows[0].a, r.rows[0].b].map(x => x ? 't' : 'f').join('')
      asteapta(got === ASTEPTAT_BULETINE[c].join(''), `dreptul buletinelor ${c} pe A/B = ${ASTEPTAT_BULETINE[c].join('')}`, got)
      asteapta(!r.code && r.rows[0].n === false && r.rows[0].x === ASTEPTAT_INEXISTENT.has(c), `${c}: NULL = fals; proiect inexistent = ${ASTEPTAT_INEXISTENT.has(c) ? 'adevărat (drept pe orice id)' : 'fals'}`, r.rows?.[0])
    }
    // 4. nivelele vechi ale lui fn_sud_drept: identice cu fotografia de dinaintea migrării și cu așteptatul scris de mână
    const dupa = await nivelVechi(db)
    asteapta(dupa === fotografieVeche, 'nivelele citire / export / scriere identice înainte / după migrare', { inainte: fotografieVeche.slice(0, 200), dupa: dupa.slice(0, 200) })
    asteapta(dupa === vechiAsteptat, 'nivelele vechi = așteptatul scris de mână (CTC: doar citire; EXE: citire + export; RESTRANS: doar A)', dupa.slice(0, 300))
    // 5. storage: CTC urcă în arhiva lui A ȘI a lui B (rubrica e a firmei); RESTRANS doar în A; EXE / RETRAS / VIITOR / FARAMOD / FARAFISA nu urcă în A
    r = await urca(db, 'CTC', `${PA}/${TA12}/c1.pdf`); asteapta(!r.code, 'CTC urcă în izo-ndt pe A', r)
    r = await urca(db, 'CTC', `${PB}/${TB12}/c1.pdf`); asteapta(!r.code, 'CTC urcă în izo-ndt pe B (toate proiectele)', r)
    r = await urca(db, 'RESTRANS', `${PA}/${TA12}/rs.pdf`); asteapta(!r.code, 'RESTRANS urcă pe A', r)
    r = await urca(db, 'RESTRANS', `${PB}/${TB12}/rs.pdf`); asteapta(r.code === '42501', 'RESTRANS NU urcă pe B (proiect nepermis)', r)
    for (const c of ['EXE', 'RETRAS', 'VIITOR', 'FARAMOD', 'FARAFISA', 'NOMOD']) { r = await urca(db, c, `${PA}/${TA12}/${c}.pdf`); asteapta(r.code === '42501', `${c} NU urcă pe A`, r) }
    // 6. încărcarea: CTC înregistrează pe A și pe B; EXE / RETRAS refuzați cu 42501 (înaintea validărilor de conținut)
    r = await incarca(db, 'CTC', 'C-1', `${PA}/${TA12}/c1.pdf`, sha('c1')); asteapta(!r.code, 'CTC încarcă C-1 pe A', r)
    const b1 = Number(r.rows?.[0]?.id)
    r = await incarca(db, 'CTC', 'C-B', `${PB}/${TB12}/c1.pdf`, sha('cb'), TB12); asteapta(!r.code, 'CTC încarcă C-B pe B', r)
    const bB = Number(r.rows?.[0]?.id)
    r = await incarca(db, 'EXE', 'X-1', `${PA}/${TA12}/x.pdf`, sha('x')); asteapta(r.code === '42501' && /responsabilul CTC/.test(r.message), 'EXE încarcă = 42501 cu mesajul nou', r)
    r = await incarca(db, 'RETRAS', 'X-2', `${PA}/${TA12}/x.pdf`, sha('x2')); asteapta(r.code === '42501', 'RETRAS încarcă = 42501', r)
    r = await q(db, `SELECT stare, incarcat_de FROM public.sud_buletine WHERE id = $1`, [b1]); asteapta(r[0]?.stare === 'ciorna' && r[0]?.incarcat_de === U.CTC, 'ciorna e a CTC-ului', r)
    // 7. confirmarea: EXE / RETRAS nu; CTC da (corpul 20270120a: R2 = remedierea 2, aceeași cheie); CTCB (al doilea responsabil) confirmă ciorna de pe B
    const RANDURI = [R('GAZPET TR12 S438', 'respins', '2026-10-01'), R('GAZPET TR12 S438R2'), R('T12S50A')]
    r = await confirma(db, 'EXE', b1, RANDURI); asteapta(r.code === '42501', 'EXE confirmă = 42501', r)
    r = await confirma(db, 'RETRAS', b1, RANDURI); asteapta(r.code === '42501', 'RETRAS confirmă = 42501', r)
    r = await confirma(db, 'CTC', b1, RANDURI); asteapta(r.rows?.[0]?.n === 3, 'CTC confirmă 3 rânduri', r)
    r = await q(db, `SELECT string_agg(concat_ws(':', stare_cod, cheie, remediere, rezultat), ',' ORDER BY ordine) AS s FROM public.sud_buletin_randuri WHERE buletin_id = $1`, [b1])
    asteapta(r[0]?.s === 'ok:T12S438:0:respins,ok:T12S438:2:acceptat,ok:T12S50A:0:acceptat', 'rândurile confirmate (R2 = remedierea 2 pe aceeași cheie)', r)
    r = await q(db, `SELECT stare, versiune, confirmat_de FROM public.sud_buletine WHERE id = $1`, [b1]); asteapta(r[0]?.stare === 'confirmat' && r[0]?.versiune === 2 && r[0]?.confirmat_de === U.CTC, 'buletinul confirmat v2 de CTC', r)
    r = await confirma(db, 'CTCB', bB, [R('T12S3')]); asteapta(r.rows?.[0]?.n === 1, 'CTCB confirmă ciorna lui CTC de pe B (doi responsabili, toate proiectele)', r)
    // 8. ce NU primește CTC (nivelul 'scriere' rămâne la MP / owner): anulare, metode, eliminare, deblocare, scriere directă
    r = await ca(db, 'CTC', `SELECT public.fn_sud_buletin_anuleaza($1, 'motiv proba')`, [b1]); asteapta(r.code === '42501', 'CTC anulează = 42501', r)
    r = await ca(db, 'CTC', `SELECT public.fn_sud_metode_seteaza($1, ARRAY['PM'])`, [PA]); asteapta(r.code === '42501', 'CTC setează metodele = 42501', r)
    r = await ca(db, 'CTC', `SELECT public.fn_sud_sudura_elimina($1, 'T12S9', 'cupon', NULL)`, [TA12]); asteapta(r.code === '42501', 'CTC elimină sudura = 42501', r)
    r = await ca(db, 'CTC', `SELECT public.fn_sud_export_deblocheaza($1, 'izo', 'motiv lung', '["x"]'::jsonb)`, [KA]); asteapta(r.code === '42501', 'CTC deblochează exportul = 42501', r)
    r = await ca(db, 'CTC', `UPDATE public.sud_buletine SET stare = 'anulat' WHERE id = $1 RETURNING id`, [b1]); asteapta(r.code === '42501', 'CTC scrie direct = 42501', r)
    // 9. MP-ul: ca până acum (încarcă + confirmă + anulează); metodele
    r = await urca(db, 'MPA', `${PA}/${TA12}/m1.pdf`); r = await incarca(db, 'MPA', 'M-1', `${PA}/${TA12}/m1.pdf`, sha('m1')); asteapta(!r.code, 'MPA încarcă M-1', r)
    const b2 = Number(r.rows?.[0]?.id)
    r = await confirma(db, 'MPA', b2, [R('T12S7')]); asteapta(r.rows?.[0]?.n === 1, 'MPA confirmă', r)
    r = await ca(db, 'MPA', `SELECT public.fn_sud_metode_seteaza($1, ARRAY['PM'])`, [PA], { commit: true }); asteapta(!r.code, 'MPA setează metodele', r)
    r = await ca(db, 'MPA', `SELECT public.fn_sud_buletin_anuleaza($1, 'corectura')`, [b1], { commit: true }); asteapta(!r.code, 'MPA anulează ciorna / buletinul CTC-ului', r)
    // 10. citirea AI: CTC rezervă + închide pe ciorna lui; EXE refuzat
    r = await urca(db, 'CTC', `${PA}/${TA12}/c2.pdf`); r = await incarca(db, 'CTC', 'C-2', `${PA}/${TA12}/c2.pdf`, sha('c2')); asteapta(!r.code, 'CTC încarcă C-2', r)
    const b3 = Number(r.rows?.[0]?.id), cheie = '00000000-0000-4000-8000-00000000c0de'
    r = await ca(db, 'EXE', `SELECT public.fn_sud_citire_rezerva($1, 'principal', 'claude-sonnet-5-5', $2::uuid)`, [b3, cheie]); asteapta(r.code === '42501', 'EXE rezervă citirea = 42501', r)
    r = await ca(db, 'CTC', `SELECT public.fn_sud_citire_rezerva($1, 'principal', 'claude-sonnet-5-5', $2::uuid) AS r`, [b3, cheie], { commit: true }); asteapta(r.rows?.[0]?.r?.rezultat === 'nou', 'CTC rezervă citirea', r)
    r = await ca(db, 'CTC', `SELECT public.fn_sud_citire_salveaza($1::uuid, NULL, 0, true, 'proba') AS id`, [cheie], { commit: true }); asteapta(!r.code, 'CTC închide cererea', r)
    r = await q(db, `SELECT stare, creat_de FROM public.sud_citiri WHERE cheie_idempotenta = $1`, [cheie]); asteapta(r[0]?.stare === 'esuat' && r[0]?.creat_de === U.CTC, 'cererea esuat, a CTC-ului', r)
    // 11. retragerea taie dreptul IMEDIAT (nu la sfârșitul zilei): CTCB retras → 42501 la urcare / confirmare; ciorna lui rămâne, o confirmă MP-ul
    r = await urca(db, 'CTCB', `${PB}/${TB12}/cb2.pdf`); r = await incarca(db, 'CTCB', 'CB-2', `${PB}/${TB12}/cb2.pdf`, sha('cb2'), TB12); asteapta(!r.code, 'CTCB încarcă CB-2 pe B', r)
    const b4 = Number(r.rows?.[0]?.id)
    r = await retrage(db, 'OWNER', pop.id.CTCB, 'pleaca din firma'); asteapta(!r.code, 'owner retrage CTCB', r)
    r = await ca(db, 'CTCB', `SELECT public.fn_sud_drept_buletine($1) AS a`, [PB]); asteapta(!r.code && r.rows[0].a === false, 'după retragere CTCB n-are buletine', r)
    r = await urca(db, 'CTCB', `${PB}/${TB12}/cb3.pdf`); asteapta(r.code === '42501', 'după retragere CTCB nu urcă', r)
    r = await confirma(db, 'CTCB', b4, [R('T12S4')]); asteapta(r.code === '42501', 'după retragere CTCB nu confirmă ciorna lui', r)
    r = await confirma(db, 'MPB', b4, [R('T12S4')]); asteapta(r.rows?.[0]?.n === 1, 'MPB confirmă ciorna retrasului', r)
    r = await q(db, `SELECT activ, pana_la::text AS p FROM public.ctc_responsabili WHERE id = $1`, [pop.id.CTCB]); asteapta(r[0]?.activ === false && r[0]?.p === pop.azi, 'rândul CTCB retras azi', r)
    // 12. anon: fără EXECUTE; service_role: fără EXECUTE pe funcția nouă și pe RPC-urile rubricii
    r = await ca(db, null, `SELECT public.fn_sud_drept_buletine(1)`, [], { rol: 'anon' }); asteapta(r.code === '42501', 'anon: fără EXECUTE pe dreptul buletinelor', r)
    r = await ca(db, null, `SELECT public.fn_ctc_responsabil_adauga(1, NULL, NULL)`, [], { rol: 'anon' }); asteapta(r.code === '42501', 'anon: fără EXECUTE pe adăugare', r)
    // service_role (BYPASSRLS, deci în afara lui `ca`): fără EXECUTE pe funcțiile noi
    for (const f of ['public.fn_sud_drept_buletine(1)', 'public.fn_ctc_responsabil_adauga(1, NULL, NULL)', "public.fn_ctc_responsabil_retrage(1, 'x')"]) {
      await db.exec('BEGIN; SET LOCAL ROLE service_role')
      try { await db.query(`SELECT ${f}`); ab.push(`service_role: EXECUTE pe ${f} a trecut`) }
      catch (e) { if (e.code !== '42501') ab.push(`service_role: alt cod ${e.code} pe ${f}`) } finally { await db.exec('ROLLBACK') }
    }
  } catch (e) { ab.push('excepție în verificări: ' + String(e.message).slice(0, 200)) }
  return ab
}

// ── dry-run-ul (clona) pe baza curentă: blocurile ok + TOTUL OK, nimic rămas ──
// ok = toate blocurile + TOTUL OK + NICIO urmă (starea obiectelor și a rândurilor identică; Jakarinos r1 P2: urmele intră în verdict, nu doar în afișare)
async function dryRun(db, dry = DRY) {
  const s0 = await stare(db)
  const note = []; let eroare = null
  const text = dry.replace('\nBEGIN;\n', '\nBEGIN;\n' + FIXTURI + '\n')
  if (text === dry) throw new Error('dry-run: BEGIN negăsit')
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const blocuri = note.filter(n => /^DRY 20270121a \S+ ok/.test(n))
  const ramas = JSON.stringify(await stare(db)) !== JSON.stringify(s0)
  return { ok: !eroare && note.includes('DRY 20270121a TOTUL OK') && blocuri.length === DRY_BLOCURI && !ramas, eroare, blocuri: blocuri.length, ramas }
}

const faraComentarii = t => t.replace(/--[^\n]*/g, '')
const corp = (t, cap) => { const i = t.indexOf(cap); if (i < 0 || t.indexOf(cap, i + 1) >= 0) return null; const a = t.indexOf('AS $f$', i) + 6; return t.slice(a, t.indexOf('$f$', a)) }
const defin = (t, cap) => { const i = t.indexOf(cap); return t.slice(i, t.indexOf('END $f$;', i) + 8) }
console.log('0. validatorul runnerului, forma fișierelor, detectorul porților, amprentele md5 calculate din texte')
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(PLAFON_LIVRARE === 15000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE} + --plafon-extins: ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vx.ok && /PLAFON_EXTINS_DIFERIT/.test(vx.out), 'migrarea fără --plafon-extins = refuz PLAFON_EXTINS_DIFERIT: ' + vx.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr2 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vr2.ok && /PLAFON_DIFERIT/.test(vr2.out), 'revenirea cu runnerul la 15000 = refuz: ' + vr2.out.split('\n')[0].slice(0, 120))
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, F_SCHELET, 'scripts/pglite/test_izometrie_ndt_drept_ctc_local.mjs']) {
    const brut = existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), 'utf8') : '\r'
    ok(brut.charCodeAt(0) !== 0xFEFF && !/\r/.test(brut), `${f}: există, fără BOM, LF`)
  }
  ok(/^-- Version 20270121120000\. NEAPLICAT\./.test(MIG), 'versiunea migrării: 20270121120000')
  let det
  try { det = { cod: 0, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { cod: e.status, out: String(e.stdout || '') + String(e.stderr || '') } }
  const linieDet = f => (det.out.split('\n').find(l => l.includes(f)) || 'LIPSA').trim()
  ok(det.cod === 0 && /^OK /.test(linieDet(`migrations/${NUME}.sql`)) && /^OK /.test(linieDet(`revenire/${NUME_REV}.sql`)),
    `detectorul porților: cod ${det.cod}; ${linieDet(`migrations/${NUME}.sql`).slice(0, 110)}; ${linieDet(`revenire/${NUME_REV}.sql`).slice(0, 110)}`)
  const MIGc = faraComentarii(MIG), REVc = faraComentarii(REV)
  // amprentele VECHI (calculate din textele migrărilor aplicate) apar EXACT o dată în preflight-ul migrării și o dată în postcondițiile revenirii
  const vechi = {
    drept: md5(corp(MIG14, 'CREATE FUNCTION public.fn_sud_drept(')), incarca: md5(corp(MIG14, 'CREATE FUNCTION public.fn_sud_buletin_incarca(')),
    confirma: md5(corp(MIG20, 'CREATE OR REPLACE FUNCTION public.fn_sud_buletin_confirma(')), rezerva: md5(corp(MIG15, 'CREATE FUNCTION public.fn_sud_citire_rezerva(')),
    salveaza: md5(corp(MIG15, 'CREATE FUNCTION public.fn_sud_citire_salveaza(')), azi: md5(corp(MIG18, 'CREATE FUNCTION public._hr_azi()')),
    export: md5(corp(MIG16, 'CREATE OR REPLACE FUNCTION public.fn_sud_export_inregistreaza(')), norm: md5(corp(MIG20, 'CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(')),
  }
  ok(vechi.drept === 'b95f48de906c9d0047579ca69e961349' && vechi.confirma === 'a066787a2333d60ce4188d03bcc8956d' && vechi.export === '027413e5b45bd549c4e626e1839a01ca'
    && vechi.norm === '0e6d9be4ce3ad2a7be23c0860e5d3e3d' && vechi.azi === 'b4ab0dd33f1f608407aa6d6f29d4ed04',
  `amprentele vechi calculate din texte = constantele revizuite (drept ${vechi.drept.slice(0, 8)}, confirma 20270120a ${vechi.confirma.slice(0, 8)}, _hr_azi ${vechi.azi.slice(0, 8)})`)
  ok(['incarca', 'confirma', 'rezerva', 'salveaza', 'azi'].every(k => MIGc.split(vechi[k]).length === 2)
    && MIGc.split(vechi.drept).length === 3 && MIGc.split(vechi.export).length === 3 && MIGc.split(vechi.norm).length === 3,
  'migrarea: amprentele corpurilor înlocuite + _hr_azi o dată (preflight); fn_sud_drept / exportul / normalizatorul de două ori (preflight + „neatins” în post)')
  ok(['incarca', 'confirma', 'rezerva', 'salveaza'].every(k => REVc.split(vechi[k]).length === 2) && REVc.split(vechi.drept).length === 3,
    'revenirea: amprentele vechi ale celor 4 corpuri o dată (post); fn_sud_drept în pre + post (neatinsă)')
  // amprentele NOI (calculate din textul migrării): o dată în postcondiții, o dată în preflight-ul revenirii; corpurile funcțiilor noi la fel
  const noi = {
    buletine: md5(corp(MIG, 'CREATE FUNCTION public.fn_sud_drept_buletine(')), adauga: md5(corp(MIG, 'CREATE FUNCTION public.fn_ctc_responsabil_adauga(')),
    retrage: md5(corp(MIG, 'CREATE FUNCTION public.fn_ctc_responsabil_retrage(')), incarca: md5(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_sud_buletin_incarca(')),
    confirma: md5(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_sud_buletin_confirma(')), rezerva: md5(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_sud_citire_rezerva(')),
    salveaza: md5(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_sud_citire_salveaza(')),
  }
  ok(Object.values(noi).every(a => MIGc.split(a).length === 2 && REVc.split(a).length === 2), `amprentele noi (${Object.values(noi).map(a => a.slice(0, 8)).join(', ')}) o dată în post și o dată în revenire (pre)`)
  ok(!/CREATE (OR REPLACE )?FUNCTION public\.fn_sud_drept\(/.test(MIG) && !/CREATE (OR REPLACE )?FUNCTION public\.fn_sud_drept\(/.test(REV), 'fn_sud_drept nu e definită nici în migrare, nici în revenire (neatinsă)')
  ok(!/hr_decizii|CTC_QC/.test(MIGc) && !/hr_decizii|CTC_QC/.test(REVc) && !/hr_decizii|CTC_QC/.test(faraComentarii(DRY)), 'nicio legătură cu registrul deciziilor HR (hr_decizii / CTC_QC) în migrare, revenire, dry-run')
  // corpurile din revenire = textele vechi VERBATIM (20270114a / 20270120a / 20270115b; CREATE FUNCTION → CREATE OR REPLACE)
  const bloc = (t, a, b) => t.slice(t.indexOf(a) + a.length, t.indexOf(b))
  ok(bloc(REV, '-- CORP_20270114A_INCEPUT\n', '\n-- CORP_20270114A_SFARSIT') === defin(MIG14, 'CREATE FUNCTION public.fn_sud_buletin_incarca(').replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'),
    'revenirea: fn_sud_buletin_incarca = textul 20270114a (verbatim)')
  ok(bloc(REV, '-- CORP_20270120A_INCEPUT\n', '\n-- CORP_20270120A_SFARSIT') === defin(MIG20, 'CREATE OR REPLACE FUNCTION public.fn_sud_buletin_confirma('),
    'revenirea: fn_sud_buletin_confirma = textul 20270120a (verbatim)')
  ok(bloc(REV, '-- CORP_20270115B_INCEPUT\n', '\n-- CORP_20270115B_SFARSIT') === (defin(MIG15, 'CREATE FUNCTION public.fn_sud_citire_rezerva(') + '\n' + defin(MIG15, 'CREATE FUNCTION public.fn_sud_citire_salveaza(')).replace(/CREATE FUNCTION/g, 'CREATE OR REPLACE FUNCTION'),
    'revenirea: fn_sud_citire_rezerva + fn_sud_citire_salveaza = textele 20270115b (verbatim)')
  // corpurile noi = cele vechi + EXACT condiția de drept (și mesajul 42501); nicio altă schimbare
  const DREPT_VECHI = s => s.split(`public.fn_sud_drept_buletine(${s.match(/fn_sud_drept_buletine\(([^)]+)\)/)[1]})`).join(`public.fn_sud_drept(${s.match(/fn_sud_drept_buletine\(([^)]+)\)/)[1]}, 'scriere')`)
    .split("'sud: doar managerul de proiect sau responsabilul CTC'").join("'sud: doar managerul de proiect'")
  ok(DREPT_VECHI(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_sud_buletin_incarca(')) === corp(MIG14, 'CREATE FUNCTION public.fn_sud_buletin_incarca('), 'corpul nou al încărcării = 20270114a + doar dreptul buletinelor')
  ok(DREPT_VECHI(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_sud_buletin_confirma(')) === corp(MIG20, 'CREATE OR REPLACE FUNCTION public.fn_sud_buletin_confirma('), 'corpul nou al confirmării = 20270120a + doar dreptul buletinelor')
  ok(DREPT_VECHI(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_sud_citire_rezerva(')) === corp(MIG15, 'CREATE FUNCTION public.fn_sud_citire_rezerva('), 'corpul nou al rezervării = 20270115b + doar dreptul buletinelor')
  ok(DREPT_VECHI(corp(MIG, 'CREATE OR REPLACE FUNCTION public.fn_sud_citire_salveaza(')) === corp(MIG15, 'CREATE FUNCTION public.fn_sud_citire_salveaza('), 'corpul nou al salvării = 20270115b + doar dreptul buletinelor')
  // politicile din migrare = textele 20270114a ale celor două politici (CREATE → ALTER, fn_sud_drept 'scriere' → fn_sud_drept_buletine); revenirea le repune verbatim
  const pol14 = n => { const i = MIG14.indexOf(`CREATE POLICY ${n} ON storage.objects`); return MIG14.slice(MIG14.indexOf('WITH CHECK', i), MIG14.indexOf(');', i) + 2) }
  const polMig = (t, n) => { const i = t.indexOf(`ALTER POLICY ${n} ON storage.objects`); return t.slice(t.indexOf('WITH CHECK', i), t.indexOf(');', i) + 2) }
  const laVechi = s => s.split("public.fn_sud_drept_buletine(split_part(name, '/', 1)::bigint)").join("public.fn_sud_drept(split_part(name, '/', 1)::bigint, 'scriere')")
  ok(laVechi(polMig(MIG, 'sud_ndt_incarcare')) === pol14('sud_ndt_incarcare') && laVechi(polMig(MIG, 'sud_ndt_r_ins')) === pol14('sud_ndt_r_ins'),
    'politicile de încărcare din migrare = textele 20270114a cu funcția nouă (nicio altă schimbare)')
  ok(polMig(REV, 'sud_ndt_incarcare') === pol14('sud_ndt_incarcare') && polMig(REV, 'sud_ndt_r_ins') === pol14('sud_ndt_r_ins'), 'revenirea repune politicile cu textele 20270114a (verbatim)')
  ok((MIGc.match(/ALTER POLICY /g) || []).length === 2 && (MIGc.match(/CREATE POLICY /g) || []).length === 1 && !/DROP POLICY/.test(MIGc)
    && (REVc.match(/ALTER POLICY /g) || []).length === 2 && !/CREATE POLICY|DROP POLICY/.test(REVc),
  'exact două ALTER POLICY + o CREATE POLICY (rubrica) în migrare; două ALTER POLICY în revenire, niciun CREATE / DROP POLICY (tabelul pleacă cu DROP TABLE)')
  ok(/DROP TABLE public\.ctc_responsabili;/.test(REVc) && REVc.indexOf('DROP FUNCTION public.fn_ctc_responsabil_retrage(bigint, text);') < REVc.indexOf('DROP TABLE public.ctc_responsabili;')
    && /LOCK TABLE public\.ctc_responsabili IN ACCESS EXCLUSIVE MODE;/.test(REVc) && !/DELETE FROM public\.ctc_responsabili|TRUNCATE/.test(REVc)
    && REVc.split('LOCK TABLE public.ctc_responsabili IN ACCESS EXCLUSIVE MODE;').length === 2
    && REVc.indexOf('LOCK TABLE public.ctc_responsabili IN ACCESS EXCLUSIVE MODE;') < REVc.indexOf('v_rau := CASE')
    && REVc.indexOf('v_rau := CASE') < REVc.indexOf('FROM public.ctc_responsabili;')
    // Jakarinos r5 P1: înghețarea obiectelor secundare (employees, secvența, indexurile, rândurile pg_class prin GRANT către proprietar) după LOCK și
    // ÎNAINTEA verificărilor; reverificarea tipului rândului lipită de DROP TABLE
    && (() => { const p = ['LOCK TABLE public.ctc_responsabili IN ACCESS EXCLUSIVE MODE;', 'LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE;',
        'ALTER SEQUENCE public.ctc_responsabili_id_seq OWNER TO postgres;', 'ALTER INDEX public.ctc_responsabili_pkey OWNER TO postgres;',
        'ALTER INDEX public.ctc_responsabili_activ_uq OWNER TO postgres;', 'GRANT SELECT ON public.ctc_responsabili TO postgres;',
        'GRANT SELECT ON SEQUENCE public.ctc_responsabili_id_seq TO postgres;', 'GRANT USAGE ON TYPE public.ctc_responsabili TO postgres;', 'v_rau := CASE'].map(s => [REVc.split(s).length, REVc.indexOf(s)])
      return p.every(([n]) => n === 2) && p.every(([, i], k) => k === 0 || i > p[k - 1][1]) })()
    // Jakarinos r6: numărătoarea ștergerilor din pg_description / pg_seclabel ÎNCADREAZĂ DROP TABLE (nicio instrucțiune între)
    && /END \$numar\$;\nDROP TABLE public\.ctc_responsabili;\nDO \$sterse\$/.test(REV) && REVc.split('DROP TABLE public.ctc_responsabili;').length === 2,
  'revenirea: RPC-urile înaintea tabelului; LOCK → înghețarea employees / secvenței / indexurilor / rândurilor pg_class și pg_type → verificarea formei → numărarea (L14, Jakarinos r3 P1 + r5 P1); DROP TABLE încadrat de $numar$ / $sterse$ (r6); fără DELETE / TRUNCATE pe rubrică')
  // scheletul: _hr_azi verbatim din 20261018a; fără registrul HR
  ok(bloc(SCHELET, '-- PARITATE_20261018A_INCEPUT\n', '\n-- PARITATE_20261018A_SFARSIT') === MIG18.slice(MIG18.indexOf('CREATE FUNCTION public._hr_azi()'), MIG18.indexOf('$f$;', MIG18.indexOf('CREATE FUNCTION public._hr_azi()')) + 4),
    'scheletul: _hr_azi = textul 20261018a (verbatim)')
  ok(!/CREATE TABLE/.test(faraComentarii(SCHELET)), 'scheletul nu creează tabele (ctc_responsabili o creează migrarea; employees / profiles sunt în 20270114a)')
  // fixtura dry-run-ului scrie în executie_pachete_lansare DOAR coloane ale producției (clona 01.12.2026: „cod” nu există)
  const insPachet = (faraComentarii(DRY).match(/INSERT INTO public\.executie_pachete_lansare \(([^)]*)\)/g) || []).map(s => s.match(/\(([^)]*)\)/)[1].split(/,\s*/))
  ok(insPachet.length === 1 && insPachet.every(c => c.every(x => PACHETE_PROD.some(([n]) => n === x))),
    'dry-run-ul scrie în executie_pachete_lansare doar coloane ale producției: ' + JSON.stringify(insPachet))
  // lista albă --plafon-extins din testul amprentei globale
  ok(/'20270121a_izometrie_ndt_drept_ctc'/.test(citeste('src/amprentaGlobalaL15v2.test.js')) && /20270121a\)_\//.test(citeste('src/amprentaGlobalaL15v2.test.js')), 'migrarea e în lista albă --plafon-extins (src/amprentaGlobalaL15v2.test.js)')
}

console.log('1. refuzurile migrării (pe bază nouă, nimic schimbat)')
for (const [eticheta, opt, motiv, pregatire] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['marcajul altei migrări', { nume: NUME20 }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 5000', { plafon: 5000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa/],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['porțile Izometrie roșii', {}, /portile Izometrie nu sunt verzi inainte: \{e4b\}/, `CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e4b}'::text[] $f$`],
  ['fn_sud_drept cu alt corp (derivă)', {}, /nu sunt corpurile revizuite/, `CREATE OR REPLACE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`],
  ['confirmarea cu corpul 20270114a (20270120a lipsă pe funcție)', {}, /nu sunt corpurile revizuite/, defin(MIG14, 'CREATE FUNCTION public.fn_sud_buletin_confirma(').replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')],
  ['încărcarea SECURITY INVOKER', {}, /nu sunt corpurile revizuite/, 'ALTER FUNCTION public.fn_sud_buletin_incarca(bigint, text, text, date, text, text, text, text, jsonb, text) SECURITY INVOKER'],
  ['_hr_azi cu alt corp (altă zi de business)', {}, /nu sunt corpurile revizuite/, `CREATE OR REPLACE FUNCTION public._hr_azi() RETURNS date LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$ SELECT current_date $f$`],
  ['_hr_azi SECURITY DEFINER', {}, /nu sunt corpurile revizuite/, 'ALTER FUNCTION public._hr_azi() SECURITY DEFINER'],
  ['_hr_azi fără EXECUTE pentru authenticated', {}, /nu sunt corpurile revizuite/, 'REVOKE EXECUTE ON FUNCTION public._hr_azi() FROM authenticated'],
  ['rezervarea citirii cu EXECUTE pentru anon', {}, /nu sunt corpurile revizuite/, 'GRANT EXECUTE ON FUNCTION public.fn_sud_citire_rezerva(bigint, text, text, uuid) TO anon'],
  ['employees.id cu alt tip (FK-ul rubricii)', {}, /coloanele citite/, 'ALTER TABLE public.employees ALTER COLUMN id TYPE bigint'],
  ['profiles.is_owner lipsă', {}, /coloanele citite/, 'ALTER TABLE public.profiles DROP COLUMN is_owner'],
  ['profiles cu FORCE ROW LEVEL SECURITY', {}, /FORCE ROW LEVEL SECURITY/, 'ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY'],
  ['employees cu FORCE ROW LEVEL SECURITY', {}, /FORCE ROW LEVEL SECURITY/, 'ALTER TABLE public.employees FORCE ROW LEVEL SECURITY'],
  ['politica de încărcare schimbată (deschisă)', {}, /politicile sud_ndt_incarcare/, `ALTER POLICY sud_ndt_incarcare ON storage.objects WITH CHECK (bucket_id = 'izo-ndt')`],
  ['politica restrictivă de încărcare schimbată', {}, /politicile sud_ndt_incarcare/, `ALTER POLICY sud_ndt_r_ins ON storage.objects WITH CHECK (true)`],
  ['o politică sud_ndt_ în plus', {}, /politicile sud_ndt_incarcare/, `CREATE POLICY sud_ndt_zz ON storage.objects FOR SELECT TO authenticated USING (false)`],
  // (o funcție fn_sud_ în plus e prinsă și de numărătoarea stratului, care vine înaintea verificării „există deja”)
  ['funcția nouă există deja', {}, /exista deja|lipseste sau are obiecte sud_ in plus/, `CREATE FUNCTION public.fn_sud_drept_buletine(p bigint) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$`],
  ['tabelul rubricii există deja (alt tabel cu același nume)', {}, /exista deja/, 'CREATE TABLE public.ctc_responsabili (id int)'],
  ['un RPC al rubricii există deja', {}, /exista deja/, `CREATE FUNCTION public.fn_ctc_responsabil_adauga() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$`],
  ['o funcție fn_sud_ în plus', {}, /starea 20270114a \+ 20270115b \+ 20270116a \+ 20270120a lipseste/, `CREATE FUNCTION public.fn_sud_x() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$`],
  ['un tabel sud_ în plus', {}, /starea 20270114a \+ 20270115b \+ 20270116a \+ 20270120a lipseste/, 'CREATE TABLE public.sud_zz (id int)'],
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
  // fără 20270120a (confirmarea 20270114a, fără coloana remediere) = refuz: migrarea cere starea de după 20270120a
  const b = await bazaNoua({ fara20: true })
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(!r.ok && /starea 20270114a \+ 20270115b \+ 20270116a \+ 20270120a lipseste/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)),
    `fără 20270120a = refuz, nimic schimbat: ${(r.eroare || 'APLICAT').slice(0, 110)}`)
  await b.close()
}
{
  const b = await bazaNoua()
  const a = await livreaza(b, MIG)
  ok(a.ok, 'aplicare pentru reaplicare' + (a.ok ? '' : ': ' + a.eroare))
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(!r.ok && /lipseste sau are obiecte sud_ in plus|exista deja/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)), 'reaplicarea = refuz, nimic schimbat: ' + (r.eroare || '').slice(0, 100))
  await b.close()
}

console.log('2. livrarea L15 v2 completă: manifestul = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului; dry-run; comportament')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaNoua()
  const foto = await nivelVechi(b)
  ok(foto === vechiAsteptat, 'ÎNAINTE de migrare: nivelele vechi = așteptatul scris de mână' + (foto === vechiAsteptat ? '' : ': ' + foto.slice(0, 300)))
  const r0 = await ca(b, 'CTC', `SELECT public.fn_sud_drept_buletine(${PA})`)
  ok(r0.code === '42883', 'ÎNAINTE de migrare: fn_sud_drept_buletine nu există (42883; clientul cade pe nivelul scriere)')
  const r0b = await ca(b, 'OWNER', 'SELECT count(*) FROM public.ctc_responsabili')
  ok(r0b.code === '42P01', 'ÎNAINTE de migrare: rubrica nu există (42P01; ecranul spune că migrarea nu e aplicată)')
  const u0 = await urca(b, 'CTC', `${PA}/${TA12}/inainte.pdf`)
  ok(u0.code === '42501', 'ÎNAINTE de migrare: CTC nu poate urca în izo-ndt (42501)')
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270121a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  ok(JSON.stringify(fara18) === JSON.stringify(revizuit), `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}`)
  // L25: ce TREBUIE să apară, scris aici independent de generator: „creat” = funcția nouă + RPC-urile + rubrica (relația, secvența, pk, indexul unic, tipul,
  // coloanele, constrângerile, politica, trigger-ele interne ale FK-ului pe employees); „schimbat” = cele 4 funcții și cele 2 politici; nimic pe fn_sud_drept /
  // executie_ / profiles / alte politici
  const etichete = revizuit.map(l => l.split('\t'))
  const creat = etichete.filter(x => x[2] === 'creat').map(x => x[1])
  const cere = (re, n) => { const m = creat.filter(x => re.test(x)); return m.length === n }
  ok(cere(/fn_sud_drept_buletine\(bigint\)/, 1) && cere(/fn_ctc_responsabil_adauga\(integer,date,text\)/, 1) && cere(/fn_ctc_responsabil_retrage\(bigint,text\)/, 1)
    && cere(/^relatie public\.ctc_responsabili$/, 1) && cere(/^relatie public\.ctc_responsabili_id_seq$/, 1) && cere(/^relatie public\.ctc_responsabili_pkey$/, 1) && cere(/^relatie public\.ctc_responsabili_activ_uq$/, 1)
    && cere(/^politica public\.ctc_responsabili\.ctc_responsabili_citire$/, 1) && cere(/^coloana public\.ctc_responsabili\./, 11)
    && cere(/^constrangere tabel public\.ctc_responsabili\./, 5) && cere(/^tip public\.ctc_responsabili(\[\])?$/, 2)
    && cere(/^trigger public\.employees intern ctc_responsabili_employee_id_fkey /, 2) && cere(/^trigger public\.ctc_responsabili intern ctc_responsabili_employee_id_fkey /, 2)
    && creat.every(x => /fn_sud_drept_buletine|fn_ctc_responsabil_|ctc_responsabili/.test(x)) && creat.length === 30,
  `„creat” (${creat.length}, așteptat 30): funcția nouă, 2 RPC-uri, rubrica (relație, secvență, pk, index unic, tip ×2, 11 coloane, 5 constrângeri, politica, 4 trigger-e interne ale FK-ului pe employees), nimic altceva`)
  const altfel = etichete.filter(x => x[2] !== 'creat')
  ok(altfel.some(x => /fn_sud_buletin_incarca/.test(x[1])) && altfel.some(x => /fn_sud_buletin_confirma/.test(x[1])) && altfel.some(x => /fn_sud_citire_rezerva/.test(x[1]))
    && altfel.some(x => /fn_sud_citire_salveaza/.test(x[1])) && altfel.some(x => /sud_ndt_incarcare/.test(x[1])) && altfel.some(x => /sud_ndt_r_ins/.test(x[1]))
    && altfel.every(x => /fn_sud_buletin_incarca|fn_sud_buletin_confirma|fn_sud_citire_rezerva|fn_sud_citire_salveaza|sud_ndt_incarcare|sud_ndt_r_ins|fn_izo_porti/.test(x[1]))
    && !etichete.some(x => /fn_sud_drept\(bigint,text\)|executie_|profiles|hr_decizii|fn_executie|user_module_access|sud_buletine\b|sud_citiri\b|sud_ndt_citire|sud_ndt_r_sel|sud_ndt_r_del|sud_ndt_sterge_orfan|sud_ndt_r_anon|sud_ndt_r_upd/.test(x[1])),
  `„schimbat”: cele 4 funcții + cele 2 politici de încărcare (+ eventual ștampilele), nimic pe fn_sud_drept / tabele existente / celelalte politici: ${altfel.map(x => x.join(' ')).join(' | ') || 'nimic'}`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  const linii = manifest.split('\n'), iPol = linii.findIndex(l => /ctc_responsabili_citire\t/.test(l))
  writeFileSync(fIncomplet, linii.filter((_, i) => i !== iPol).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(iPol >= 0 && !gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    'manifest fără rândul politicii rubricii = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  const ms = Number((j.note.map(m => m.match(/^20270121a: sfarsit la (\d+) ms de la BEGIN$/)).find(Boolean) || [])[1])
  ok(j.ok && j.note.some(m => new RegExp(`^AMPRENTA_GLOBALA dupa: ${total} diferente = manifestul`).test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_LIVRARE} ms\\)`).test(m)),
  `livrarea aprobată: diferențele (${total}) = manifestul; PLAFON_TIMP (${PLAFON_LIVRARE}); migrarea pe PGlite: ${ms} ms` + (j.ok ? '' : ': ' + j.eroare))
  const so = await sudOk(b)
  ok(JSON.stringify(so) === '{"t":12,"f":27,"b":1,"r":1,"rpc":2}', 'după livrarea aprobată: 12 tabele sud_, 27 funcții fn_sud_, dreptul buletinelor, rubrica + 2 RPC-uri: ' + JSON.stringify(so))
  const d = await dryRun(b)
  ok(d.ok, `dry-run: ${d.blocuri} blocuri ok (așteptat ${DRY_BLOCURI}) + TOTUL OK, ROLLBACK (nimic rămas: ${!d.ramas})` + (d.eroare ? ': ' + d.eroare.slice(0, 300) : ''))
  const ab = await verifica(b, foto)
  ok(ab.length === 0, `verificările de comportament după livrarea aprobată (${ab.length} abateri${ab.length ? ':\n      ' + ab.join('\n      ') : ''})`)
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY.replace('\nBEGIN;\n', '\nBEGIN;\n' + FIXTURI + '\n')) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_migrare FAIL/.test(ef || ''), 'dry-run pe baza fără 20270121a = eșec (t_migrare): ' + (ef || 'TRECE').slice(0, 100))
  await fara.close(); await b.close()
  // scheletul = producția pe executie_pachete_lansare (coloane, tipuri, NOT NULL în ordine; CHECK-urile status / tip_pachet), apoi mutantul fixturii
  // de dinaintea reparației (coloana „cod”): pe scheletul aliniat pică EXACT ca pe clona din 01.12.2026, în blocul FIXTURI
  const pc = await bazaNoua()
  const col = (await pc.query(`SELECT a.attname AS n, format_type(a.atttypid, a.atttypmod) AS t, a.attnotnull AS nn FROM pg_attribute a
    WHERE a.attrelid = 'public.executie_pachete_lansare'::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`)).rows.map(r => [r.n, r.t, r.nn])
  const ordProd = PACHETE_PROD.slice().sort((x, y) => x[0].localeCompare(y[0])), ordSch = col.slice().sort((x, y) => x[0].localeCompare(y[0]))
  ok(JSON.stringify(ordSch) === JSON.stringify(ordProd), `scheletul: executie_pachete_lansare = producția (${col.length} coloane, tipuri, NOT NULL)` +
    (JSON.stringify(ordSch) === JSON.stringify(ordProd) ? '' : ': ' + JSON.stringify(ordSch.filter(c => !ordProd.some(p => JSON.stringify(p) === JSON.stringify(c))))))
  const ck = (await pc.query(`SELECT conname FROM pg_constraint WHERE conrelid = 'public.executie_pachete_lansare'::regclass AND contype = 'c' ORDER BY 1`)).rows.map(r => r.conname)
  ok(JSON.stringify(ck) === '["executie_pachete_lansare_status_check","executie_pachete_lansare_tip_pachet_check"]', 'scheletul: CHECK-urile status / tip_pachet ale producției: ' + JSON.stringify(ck))
  await livreaza(pc, MIG)
  const DRY_COD = aplica(DRY, [['INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id) VALUES (v1, t1) RETURNING id INTO k1;',
    "INSERT INTO public.executie_pachete_lansare (proiect_id, tronson_id, cod) VALUES (v1, t1, 'PL-DRY') RETURNING id INTO k1;"]])
  const dcod = await dryRun(pc, DRY_COD)
  ok(!dcod.ok && /column "cod" of relation "executie_pachete_lansare" does not exist/.test(dcod.eroare || '') && dcod.blocuri === 1 && !dcod.ramas,
    `fixtura veche (coloana „cod”) pe scheletul aliniat = eroarea clonei, în FIXTURI (${dcod.blocuri} bloc ok, nimic rămas): ` + (dcod.eroare || 'TRECE').slice(0, 120))
  await pc.close()
  // mutantul dry-run-ului (Jakarinos r1 P2): același fișier cu COMMIT în loc de ROLLBACK la final = toate blocurile trec, dar rămân urme → verdict NEGATIV
  const cu = await bazaNoua()
  await livreaza(cu, MIG)
  const DRY_COMMIT = DRY.replace(/\nROLLBACK;\n$/, '\nCOMMIT;\n')
  const dc = await dryRun(cu, DRY_COMMIT)
  ok(DRY_COMMIT !== DRY && !dc.ok && dc.ramas && dc.blocuri === DRY_BLOCURI && !dc.eroare, `dry-run cu COMMIT (mutant): ${DRY_BLOCURI} blocuri ok, dar urme rămase → verdict negativ (ramas ${dc.ramas})`)
  await cu.close()
}

console.log('3. revenirea: aplicare → revenire → reaplicare; cu rânduri în rubrică = refuz; cu buletine ale CTC-ului; refuzurile revenirii (nimic schimbat)')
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
  ok(v.ok && JSON.stringify(await stare(db)) === JSON.stringify(s0) && v.note.some(m => /^20270121a revenire: 0 buletine incarcate si 0 confirmate/.test(m)),
    'revenirea (rubrica goală): starea EXACTĂ de după 20270120a (obiecte, corpuri, drepturi, politici, ștampile; tabelul / secvența / tipul șterse); 0 buletine ale CTC anunțate' + (v.ok ? '' : ': ' + v.eroare))
  const v2 = await revino(db)
  ok(!v2.ok && /starea nu e cea pusa de migrare/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const foto = await nivelVechi(db)
  const a2 = await livreaza(db, MIG)
  ok(a2.ok && (await verifica(db, foto)).length === 0, 're-aplicarea după revenire + verificările de comportament' + (a2.ok ? '' : ': ' + a2.eroare))
  await db.close()
}
{
  // rânduri în rubrică + buletine ale CTC-ului: revenirea REFUZĂ cât rubrica are rânduri (L14: tabelul s-ar pierde cu istoricul); după golirea rubricii
  // (ca postgres, decizie umană) TRECE și anunță buletinele CTC-ului; după revenire MP-ul le vede / confirmă
  const db = await bazaNoua()
  await livreaza(db, MIG)
  const pop = await populeazaRubrica(db); ok(pop.ab.length === 0, 'rubrica populată prin RPC-uri ca owner' + (pop.ab.length ? ': ' + pop.ab[0] : ''))
  await urca(db, 'CTC', `${PA}/${TA12}/r1.pdf`); const i1 = await incarca(db, 'CTC', 'R-1', `${PA}/${TA12}/r1.pdf`, sha('r1'))
  await confirma(db, 'CTC', Number(i1.rows[0].id), [R('T12S9')])
  await urca(db, 'CTC', `${PA}/${TA12}/r2.pdf`); const i2 = await incarca(db, 'CTC', 'R-2', `${PA}/${TA12}/r2.pdf`, sha('r2'))
  // o cerere de citire AI a CTC-ului rămasă în lucru: după revenire n-o mai poate închide (cost necunoscut, L05) — anunțată, nu refuzată
  const cheieL = '00000000-0000-4000-8000-00000000c1de'
  const rz = await ca(db, 'CTC', `SELECT public.fn_sud_citire_rezerva($1, 'principal', 'claude-sonnet-5-5', $2::uuid) AS r`, [Number(i2.rows[0].id), cheieL], { commit: true })
  ok(rz.rows?.[0]?.r?.rezultat === 'nou', 'CTC pornește o citire AI pe ciorna lui înaintea revenirii', rz)
  const sPlin = await stare(db)
  const vr = await revino(db)
  ok(!vr.ok && /rubrica ctc_responsabili are 7 randuri \(6 active\)/.test(vr.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(sPlin),
    'revenirea cu rânduri în rubrică = REFUZ (7 rânduri, 6 active), nimic schimbat: ' + (vr.eroare || 'APLICAT').slice(0, 140))
  // golirea rubricii = decizie umană (postgres, în afara revenirii); apoi revenirea trece
  await db.exec('DELETE FROM public.ctc_responsabili')
  const v = await revino(db)
  ok(v.ok && v.note.some(m => /^20270121a revenire: 2 buletine incarcate si 1 confirmate de alt cont decat owner \/ MP.*; 1 cereri de citire AI in lucru ale lor raman necunoscute \(L05\)$/.test(m)),
    'revenirea după golirea rubricii: trece, anunță 2 încărcate / 1 confirmat / 1 citire în lucru' + (v.ok ? '' : ': ' + v.eroare))
  const inch = await ca(db, 'CTC', `SELECT public.fn_sud_citire_salveaza($1::uuid, NULL, 0, true, 'proba')`, [cheieL])
  ok(inch.code === '42501', 'după revenire CTC nu mai poate închide cererea lui (42501): rămâne în lucru → necunoscut (L05)', inch)
  const st = await q(db, `SELECT stare FROM public.sud_citiri WHERE cheie_idempotenta = $1`, [cheieL]); ok(st[0]?.stare === 'in_curs', 'cererea rămâne in_curs', st)
  const r = await ca(db, 'CTC', `SELECT public.fn_sud_buletin_confirma($1, 1, $2::jsonb)`, [Number(i2.rows[0].id), JSON.stringify([R('T12S8')])])
  ok(r.code === '42501' && /doar managerul de proiect/.test(r.message), 'după revenire CTC nu mai confirmă ciorna lui (42501, mesajul vechi)', r)
  const r2 = await confirma(db, 'MPA', Number(i2.rows[0].id), [R('T12S8')])
  ok(r2.rows?.[0]?.n === 1, 'după revenire MP-ul confirmă ciorna CTC-ului', r2)
  const u = await urca(db, 'CTC', `${PA}/${TA12}/r3.pdf`)
  ok(u.code === '42501', 'după revenire CTC nu mai urcă în izo-ndt', u)
  const rb = await ca(db, 'OWNER', 'SELECT count(*) FROM public.ctc_responsabili')
  ok(rb.code === '42P01', 'după revenire rubrica nu mai există (42P01)', rb)
  await db.close()
}
for (const [nume, pregatire, re] of [
  ['corpul funcției noi schimbat după migrare', async db => db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_drept_buletine(p_proiect bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`), /starea nu e cea pusa de migrare/],
  ['funcția nouă INVOKER', async db => db.exec('ALTER FUNCTION public.fn_sud_drept_buletine(bigint) SECURITY INVOKER'), /starea nu e cea pusa de migrare/],
  ['funcția nouă cu EXECUTE pentru anon', async db => db.exec('GRANT EXECUTE ON FUNCTION public.fn_sud_drept_buletine(bigint) TO anon'), /starea nu e cea pusa de migrare/],
  ['RPC-ul de adăugare cu alt corp după migrare', async db => db.exec(`CREATE OR REPLACE FUNCTION public.fn_ctc_responsabil_adauga(p_employee integer, p_de_la date, p_motiv text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN 1; END $f$`), /starea nu e cea pusa de migrare/],
  ['RPC-ul de retragere cu EXECUTE pentru service_role', async db => db.exec('GRANT EXECUTE ON FUNCTION public.fn_ctc_responsabil_retrage(bigint, text) TO service_role'), /starea nu e cea pusa de migrare/],
  ['rubrica cu o coloană în plus', async db => db.exec('ALTER TABLE public.ctc_responsabili ADD COLUMN nota text'), /nu are forma pusa de migrare/],
  ['rubrica cu o vedere dependentă', async db => db.exec('CREATE VIEW public.v_ctc_resp AS SELECT id FROM public.ctc_responsabili'), /nu are forma pusa de migrare|dependente noi/],
  ['rubrica cu un index în plus', async db => db.exec('CREATE INDEX ctc_resp_zz ON public.ctc_responsabili (de_la)'), /nu are forma pusa de migrare/],
  ['rubrica fără politica de citire', async db => db.exec('DROP POLICY ctc_responsabili_citire ON public.ctc_responsabili'), /nu are forma pusa de migrare/],
  ['corpul confirmării schimbat după migrare', async db => db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_buletin_confirma(p_id bigint, p_versiune integer, p_randuri jsonb) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN 1; END $f$`), /starea nu e cea pusa de migrare/],
  // Jakarinos r1 P1: derivele de ATRIBUTE ale corpurilor înlocuite (CREATE OR REPLACE le-ar păstra) = refuz
  ['proprietarul încărcării schimbat după migrare', async db => db.exec('ALTER FUNCTION public.fn_sud_buletin_incarca(bigint, text, text, date, text, text, text, text, jsonb, text) OWNER TO authenticated'), /starea nu e cea pusa de migrare/],
  ['încărcarea SECURITY INVOKER după migrare', async db => db.exec('ALTER FUNCTION public.fn_sud_buletin_incarca(bigint, text, text, date, text, text, text, text, jsonb, text) SECURITY INVOKER'), /starea nu e cea pusa de migrare/],
  ['confirmarea STABLE după migrare', async db => db.exec('ALTER FUNCTION public.fn_sud_buletin_confirma(bigint, integer, jsonb) STABLE'), /starea nu e cea pusa de migrare/],
  ['rezervarea citirii cu EXECUTE pentru anon după migrare', async db => db.exec('GRANT EXECUTE ON FUNCTION public.fn_sud_citire_rezerva(bigint, text, text, uuid) TO anon'), /starea nu e cea pusa de migrare/],
  ['salvarea citirii fără EXECUTE pentru authenticated după migrare', async db => db.exec('REVOKE EXECUTE ON FUNCTION public.fn_sud_citire_salveaza(uuid, jsonb, numeric, boolean, text) FROM authenticated'), /starea nu e cea pusa de migrare/],
  ['fn_sud_drept cu alt proprietar după migrare', async db => db.exec('ALTER FUNCTION public.fn_sud_drept(bigint, text) OWNER TO authenticated'), /starea nu e cea pusa de migrare/],
  ['politica de încărcare schimbată după migrare', async db => db.exec(`ALTER POLICY sud_ndt_incarcare ON storage.objects WITH CHECK (true)`), /starea nu e cea pusa de migrare/],
  ['politica restrictivă schimbată după migrare', async db => db.exec(`ALTER POLICY sud_ndt_r_ins ON storage.objects WITH CHECK (true)`), /starea nu e cea pusa de migrare/],
  ['fn_sud_drept schimbată după migrare', async db => db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`), /starea nu e cea pusa de migrare/],
  ['o funcție fn_sud_ în plus', async db => db.exec('CREATE FUNCTION public.fn_sud_zz() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$'), /starea nu e cea pusa de migrare/],
  ['un tabel sud_ în plus', async db => db.exec('CREATE TABLE public.sud_zz (id int)'), /starea nu e cea pusa de migrare/],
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
// Jakarinos r3 P1: configurația rubricii schimbată SUB ACELAȘI NUME sau adăugată după migrare (rubrica goală, deci refuzul pe rânduri nu ajută) =
// REFUZ cu motivul exact, iar schimbarea RĂMÂNE pe loc (martorul o citește după refuz) + restul stării neschimbat
const T_RUB = "'public.ctc_responsabili'::regclass"
const TRIGGER_ZZ = 'CREATE FUNCTION public.zz_trg() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$;\n'
  + 'CREATE TRIGGER zz_trg BEFORE INSERT ON public.ctc_responsabili FOR EACH ROW EXECUTE FUNCTION public.zz_trg();'
for (const [nume, pregatire, motiv, martor] of [
  ['politica de citire USING (false), același nume', 'ALTER POLICY ctc_responsabili_citire ON public.ctc_responsabili USING (false)', 'politica de citire',
    `SELECT pg_get_expr(polqual, polrelid) = 'false' AS ok FROM pg_policy WHERE polrelid = ${T_RUB} AND polname = 'ctc_responsabili_citire'`],
  ['politica de citire cu rolul anon în plus', 'ALTER POLICY ctc_responsabili_citire ON public.ctc_responsabili TO authenticated, anon', 'politica de citire',
    `SELECT cardinality(polroles) = 2 AS ok FROM pg_policy WHERE polrelid = ${T_RUB} AND polname = 'ctc_responsabili_citire'`],
  ['un trigger al utilizatorului pe rubrică', TRIGGER_ZZ, 'triggere', `SELECT count(*) = 1 AS ok FROM pg_trigger WHERE tgrelid = ${T_RUB} AND tgname = 'zz_trg'`],
  ['triggerele cheii străine dezactivate', 'ALTER TABLE public.ctc_responsabili DISABLE TRIGGER ALL', 'triggere',
    `SELECT bool_and(tgenabled = 'D') AS ok FROM pg_trigger WHERE tgrelid = ${T_RUB}`],
  ['RLS dezactivat', 'ALTER TABLE public.ctc_responsabili DISABLE ROW LEVEL SECURITY', 'tabelul: proprietar / RLS', `SELECT NOT relrowsecurity AS ok FROM pg_class WHERE oid = ${T_RUB}`],
  ['FORCE RLS', 'ALTER TABLE public.ctc_responsabili FORCE ROW LEVEL SECURITY', 'tabelul: proprietar / RLS', `SELECT relforcerowsecurity AS ok FROM pg_class WHERE oid = ${T_RUB}`],
  ['INSERT pentru authenticated', 'GRANT INSERT ON public.ctc_responsabili TO authenticated', 'drepturile tabelului', `SELECT has_table_privilege('authenticated', ${T_RUB}, 'INSERT') AS ok`],
  ['drept pe o coloană', 'GRANT UPDATE (motiv) ON public.ctc_responsabili TO authenticated', 'coloanele', `SELECT has_column_privilege('authenticated', ${T_RUB}, 'motiv', 'UPDATE') AS ok`],
  ['valoarea implicită a motivului schimbată', "ALTER TABLE public.ctc_responsabili ALTER COLUMN motiv SET DEFAULT 'x'", 'coloanele',
    `SELECT pg_get_expr(adbin, adrelid) = '''x''::text' AS ok FROM pg_attrdef WHERE adrelid = ${T_RUB} AND adnum = 6`],
  ['CHECK-ul perioadei redefinit sub același nume', 'ALTER TABLE public.ctc_responsabili DROP CONSTRAINT ctc_responsabili_perioada_ck, ADD CONSTRAINT ctc_responsabili_perioada_ck CHECK (true)', 'constrangerile',
    `SELECT pg_get_constraintdef(oid) = 'CHECK (true)' AS ok FROM pg_constraint WHERE conrelid = ${T_RUB} AND conname = 'ctc_responsabili_perioada_ck'`],
  ['indexul unic redefinit sub același nume', 'DROP INDEX public.ctc_responsabili_activ_uq; CREATE UNIQUE INDEX ctc_responsabili_activ_uq ON public.ctc_responsabili (employee_id, de_la) WHERE activ', 'indexurile',
    "SELECT pg_get_indexdef('public.ctc_responsabili_activ_uq'::regclass) LIKE '%(employee_id, de_la)%' AS ok"],
  ['comentariu pe tabel', "COMMENT ON TABLE public.ctc_responsabili IS 'nota'", 'comentarii', `SELECT obj_description(${T_RUB}, 'pg_class') = 'nota' AS ok`],
  ['secvența cu USAGE pentru authenticated', 'GRANT USAGE ON SEQUENCE public.ctc_responsabili_id_seq TO authenticated', 'secventa',
    "SELECT has_sequence_privilege('authenticated', 'public.ctc_responsabili_id_seq', 'USAGE') AS ok"],
  ['tabelul cu alt proprietar', 'ALTER TABLE public.ctc_responsabili OWNER TO authenticated', 'tabelul: proprietar', `SELECT pg_get_userbyid(relowner) = 'authenticated' AS ok FROM pg_class WHERE oid = ${T_RUB}`],
  ['statistici extinse pe rubrică', 'CREATE STATISTICS public.zz_stat ON employee_id, de_la FROM public.ctc_responsabili', 'dependente noi',
    "SELECT count(*) = 1 AS ok FROM pg_statistic_ext WHERE stxname = 'zz_stat'"],
  ['rubrica într-o publicație', 'CREATE PUBLICATION zz_pub FOR TABLE public.ctc_responsabili', 'dependente noi', "SELECT count(*) = 1 AS ok FROM pg_publication_rel pr JOIN pg_publication p ON p.oid = pr.prpubid WHERE p.pubname = 'zz_pub'"],
  ['o politică a altui tabel care citește rubrica', 'CREATE POLICY zz_pol ON public.employees FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.ctc_responsabili))', 'dependente noi',
    "SELECT count(*) = 1 AS ok FROM pg_policy WHERE polname = 'zz_pol'"],
  ['o regulă pe rubrică', 'CREATE RULE zz_reg AS ON DELETE TO public.ctc_responsabili DO INSTEAD NOTHING', 'reguli', "SELECT count(*) = 1 AS ok FROM pg_rewrite WHERE rulename = 'zz_reg'"],
  // Jakarinos r4: moștenirea în ambele sensuri, atributele configurabile ale coloanelor / indexurilor, comentariul pe tipul rândului
  ['rubrica moștenește alt tabel (exemplul r4)', 'CREATE TABLE public.zz_parent (employee_id integer NOT NULL); ALTER TABLE public.ctc_responsabili INHERIT public.zz_parent', 'mostenire',
    `SELECT count(*) = 1 AS ok FROM pg_inherits WHERE inhrelid = ${T_RUB}`],
  ['rubrica moștenește un tabel fără coloane', 'CREATE TABLE public.zz_parent0 (); ALTER TABLE public.ctc_responsabili INHERIT public.zz_parent0', 'mostenire',
    `SELECT count(*) = 1 AS ok FROM pg_inherits WHERE inhrelid = ${T_RUB}`],
  ['un tabel care moștenește rubrica', 'CREATE TABLE public.zz_copil () INHERITS (public.ctc_responsabili)', 'tabelul: proprietar',
    `SELECT count(*) = 1 AS ok FROM pg_inherits WHERE inhparent = ${T_RUB}`],
  ['ținta de statistici a unei coloane', 'ALTER TABLE public.ctc_responsabili ALTER COLUMN motiv SET STATISTICS 1000', 'coloanele: statistici',
    `SELECT attstattarget = 1000 AS ok FROM pg_attribute WHERE attrelid = ${T_RUB} AND attname = 'motiv'`],
  ['stocarea unei coloane', 'ALTER TABLE public.ctc_responsabili ALTER COLUMN motiv SET STORAGE EXTERNAL', 'coloanele: statistici',
    `SELECT attstorage = 'e' AS ok FROM pg_attribute WHERE attrelid = ${T_RUB} AND attname = 'motiv'`],
  ['compresia unei coloane', 'ALTER TABLE public.ctc_responsabili ALTER COLUMN motiv SET COMPRESSION pglz', 'coloanele: statistici',
    `SELECT attcompression = 'p' AS ok FROM pg_attribute WHERE attrelid = ${T_RUB} AND attname = 'motiv'`],
  ['opțiuni pe o coloană (n_distinct)', 'ALTER TABLE public.ctc_responsabili ALTER COLUMN employee_id SET (n_distinct = 5)', 'coloanele: statistici',
    `SELECT array_to_string(attoptions, ',') LIKE '%n_distinct=5%' AS ok FROM pg_attribute WHERE attrelid = ${T_RUB} AND attname = 'employee_id'`],
  ['CLUSTER ON pe cheia primară', 'ALTER TABLE public.ctc_responsabili CLUSTER ON ctc_responsabili_pkey', 'indexurile',
    "SELECT indisclustered AS ok FROM pg_index WHERE indexrelid = 'public.ctc_responsabili_pkey'::regclass"],
  ['opțiuni pe tabela TOAST', 'ALTER TABLE public.ctc_responsabili SET (toast.autovacuum_enabled = false)', 'tabelul: proprietar',
    `SELECT t.reloptions IS NOT NULL AS ok FROM pg_class c JOIN pg_class t ON t.oid = c.reltoastrelid WHERE c.oid = ${T_RUB}`],
  ['comentariu pe tipul rândului (exemplul r4)', "COMMENT ON TYPE public.ctc_responsabili IS 'config nou'", 'comentarii',
    "SELECT obj_description('public.ctc_responsabili'::regtype, 'pg_type') = 'config nou' AS ok"],
  ['comentariu pe o coloană', "COMMENT ON COLUMN public.ctc_responsabili.motiv IS 'nota'", 'comentarii', `SELECT col_description(${T_RUB}, 6) = 'nota' AS ok`],
  // Jakarinos r5 P2: triggerele RI de pe CELĂLALT capăt al cheii străine (employees) pleacă și ele cu DROP TABLE
  ['comentariu pe un trigger al cheii străine de pe employees', `DO $c$ BEGIN EXECUTE format('COMMENT ON TRIGGER %I ON public.employees IS %L',
      (SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.employees'::regclass AND tgconstrrelid = 'public.ctc_responsabili'::regclass ORDER BY tgname LIMIT 1), 'nota'); END $c$`, 'comentarii',
    `SELECT count(*) = 1 AS ok FROM pg_description d JOIN pg_trigger t ON t.oid = d.objoid AND d.classoid = 'pg_trigger'::regclass WHERE t.tgconstrrelid = ${T_RUB} AND d.description = 'nota'`],
  ['USAGE pe tipul rândului pentru anon', 'GRANT USAGE ON TYPE public.ctc_responsabili TO anon', 'drepturile tipului',
    "SELECT has_type_privilege('anon', 'public.ctc_responsabili'::regtype, 'USAGE') AND array_to_string((SELECT typacl FROM pg_type WHERE oid = 'public.ctc_responsabili'::regtype), ',') LIKE '%anon=U%' AS ok"],
]) {
  const db = await bazaNoua()
  await livreaza(db, MIG)
  let r = null
  try { await db.exec(pregatire) } catch (e) { r = 'pregătirea a picat: ' + e.message }
  const s = await stare(db)
  const v = r ? { ok: false, eroare: r } : await revino(db)
  const m = r ? false : (await db.query(martor)).rows[0]?.ok === true
  ok(!v.ok && v.eroare.includes('tabelul ctc_responsabili nu are forma pusa de migrare') && v.eroare.includes(`(${motiv}`) && m && JSON.stringify(await stare(db)) === JSON.stringify(s),
    `revenirea refuză (${nume}) cu motivul „${motiv}”, schimbarea rămâne, nimic altceva schimbat: ${(v.eroare || 'APLICAT').slice(0, 150)}`)
  await db.close()
}
// Jakarinos r6: numărătoarea ștergerilor din jurul lui DROP TABLE prinde comentariile pe care verificarea din $pre$ nu le vede pentru că apar DUPĂ
// verificare. O conexiune nu poate intercala o altă sesiune: echivalentul e revenirea FĂRĂ verificarea comentariilor în $pre$ (tipul / triggerul RI de
// pe employees), cu comentariul pus înainte → refuzul vine din $sterse$, după DROP TABLE, iar ROLLBACK-ul păstrează totul. (Intercalarea reală cu
// două sesiuni pe PG17: claude-tasks/s2b_clona/concurenta_revenire.sh, partea II.)
const REV_FARA_TIP_PRE = aplica(REV, [["                     OR (d.classoid = 'pg_type'::regclass AND d.objoid IN (v_tip, v_tip_arr))\n", '']])
const REV_FARA_TRG_PRE = aplica(REV, [["\n                                                                                OR t.tgconstrrelid = 'public.ctc_responsabili'::regclass)))", ')))']])
for (const [nume, pregatire, text, martor] of [
  ['comentariu pe tip, nevăzut de $pre$ (= comis după verificare)', "COMMENT ON TYPE public.ctc_responsabili IS 'dupa verificare'", REV_FARA_TIP_PRE,
    "SELECT obj_description('public.ctc_responsabili'::regtype, 'pg_type') = 'dupa verificare' AS ok"],
  ['comentariu pe triggerul RI de pe employees, nevăzut de $pre$ (= comis după verificare)', `DO $c$ BEGIN EXECUTE format('COMMENT ON TRIGGER %I ON public.employees IS %L',
      (SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.employees'::regclass AND tgconstrrelid = 'public.ctc_responsabili'::regclass ORDER BY tgname LIMIT 1), 'dupa verificare'); END $c$`, REV_FARA_TRG_PRE,
    `SELECT count(*) = 1 AS ok FROM pg_description d JOIN pg_trigger t ON t.oid = d.objoid AND d.classoid = 'pg_trigger'::regclass WHERE t.tgconstrrelid = ${T_RUB} AND d.description = 'dupa verificare'`],
]) {
  const db = await bazaNoua()
  await livreaza(db, MIG)
  await db.exec(pregatire)
  const s = await stare(db)
  const v = await revino(db, text)
  const m = (await db.query(martor)).rows[0]?.ok === true
  ok(!v.ok && /DROP TABLE ar fi sters comentarii \/ etichete puse dupa migrare/.test(v.eroare) && m && JSON.stringify(await stare(db)) === JSON.stringify(s),
    `revenirea refuză din numărătoarea lui DROP TABLE (${nume}), schimbarea rămâne: ${(v.eroare || 'APLICAT').slice(0, 170)}`)
  await db.close()
}

console.log('4. mutanți')
const FARA_POST = t => { const a = t.indexOf('DO $post$'), b = t.indexOf('END $post$;') + 'END $post$;'.length; return t.slice(0, a) + "DO $post$ BEGIN RAISE NOTICE 'postconditii scoase (mutant)'; END $post$;" + t.slice(b) }
ok(MIG.split('DO $post$').length === 2 && MIG.indexOf('END $post$;') > MIG.indexOf('DO $post$'), 'blocul $post$ se găsește o singură dată')
const comport = async text => {
  const db = await bazaNoua()
  try {
    const foto = await nivelVechi(db)
    const a = await livreaza(db, text)
    if (!a.ok) return ['aplicare: ' + a.eroare.slice(0, 160)]
    const d = await dryRun(db)
    const ab = await verifica(db, foto)
    return [...(d.ok ? [] : ['dry-run: ' + (d.eroare || `blocuri ${d.blocuri}, rămas ${d.ramas}`).slice(0, 160)]), ...ab]
  } finally { await db.close() }
}
{
  const ab = await comport(FARA_POST(MIG))
  ok(ab.length === 0, `martor: originalul fără postcondiții trece dry-run-ul și verificările (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
}
const OWNER_CK = "  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_owner IS TRUE) THEN\n    RAISE EXCEPTION 'ctc: doar owner-ul schimba rubrica responsabililor CTC' USING ERRCODE = '42501';\n  END IF;\n"
const MUTANTI = [
  ['M1 rândul retras dă drept (fără activ)', [["                       AND r.activ AND r.de_la <= public._hr_azi())), false)", "                       AND r.de_la <= public._hr_azi())), false)"]]],
  ['M2 rândul cu efect viitor dă drept (fără de_la)', [["                       AND r.activ AND r.de_la <= public._hr_azi())), false)", '                       AND r.activ)), false)']]],
  ['M3 fără citirea (modulul / proiectul permis) — rubrica singură dă drept', [["    OR (public.fn_sud_drept(p_proiect, 'citire')\n        AND EXISTS", '    OR (true\n        AND EXISTS']]],
  ['M4 fișa contului neverificată (orice cont cu modul = CTC)', [["JOIN public.ctc_responsabili r ON r.employee_id::bigint = p.employee_id::bigint", 'JOIN public.ctc_responsabili r ON true']]],
  ['M5 dreptul buletinelor lărgit la export (editorul executie ar încărca)', [["  SELECT coalesce(public.fn_sud_drept(p_proiect, 'scriere')\n", "  SELECT coalesce(public.fn_sud_drept(p_proiect, 'export')\n"]]],
  ['M6 încărcarea rămâne pe nivelul scriere', [["  IF public.fn_sud_drept_buletine(v_proiect) IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect sau responsabilul CTC' USING ERRCODE = '42501'; END IF;\n  IF p_data IS NULL", "  IF public.fn_sud_drept(v_proiect, 'scriere') IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect sau responsabilul CTC' USING ERRCODE = '42501'; END IF;\n  IF p_data IS NULL"]]],
  ['M7 confirmarea rămâne pe nivelul scriere', [["  IF public.fn_sud_drept_buletine(b.proiect_id) IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect sau responsabilul CTC' USING ERRCODE = '42501'; END IF;\n  IF b.stare <> 'ciorna' THEN RAISE EXCEPTION 'sud: buletinul nu e ciorna (%)', b.stare USING ERRCODE = '55000'; END IF;\n  IF p_versiune", "  IF public.fn_sud_drept(b.proiect_id, 'scriere') IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect sau responsabilul CTC' USING ERRCODE = '42501'; END IF;\n  IF b.stare <> 'ciorna' THEN RAISE EXCEPTION 'sud: buletinul nu e ciorna (%)', b.stare USING ERRCODE = '55000'; END IF;\n  IF p_versiune"]]],
  ['M8 rezervarea citirii rămâne pe nivelul scriere', [["  IF public.fn_sud_drept_buletine(b.proiect_id) IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect sau responsabilul CTC' USING ERRCODE = '42501'; END IF;\n  IF p_cheie IS NULL", "  IF public.fn_sud_drept(b.proiect_id, 'scriere') IS NOT TRUE THEN RAISE EXCEPTION 'sud: doar managerul de proiect sau responsabilul CTC' USING ERRCODE = '42501'; END IF;\n  IF p_cheie IS NULL"]]],
  ['M9 politica permisivă de încărcare neschimbată', [["ALTER POLICY sud_ndt_incarcare ON storage.objects\n  WITH CHECK (bucket_id = 'izo-ndt' AND name ~ '^[0-9]{1,18}/[0-9]{1,18}/[^/]+$' AND owner_id = (SELECT auth.uid())::text\n              AND EXISTS (SELECT 1 FROM public.executie_tronsoane t WHERE t.id = split_part(name, '/', 2)::bigint\n                            AND t.proiect_id = split_part(name, '/', 1)::bigint)\n              AND (SELECT public.fn_sud_drept_buletine(split_part(name, '/', 1)::bigint)));\n", '']]],
  ['M10 politica restrictivă de încărcare neschimbată', [["ALTER POLICY sud_ndt_r_ins ON storage.objects\n  WITH CHECK (bucket_id IS DISTINCT FROM 'izo-ndt' OR (auth.uid() IS NOT NULL AND name ~ '^[0-9]{1,18}/[0-9]{1,18}/[^/]+$'\n              AND owner_id = auth.uid()::text AND public.fn_sud_drept_buletine(split_part(name, '/', 1)::bigint)\n              AND EXISTS (SELECT 1 FROM public.executie_tronsoane t WHERE t.id = split_part(name, '/', 2)::bigint\n                            AND t.proiect_id = split_part(name, '/', 1)::bigint)));\n", '']]],
  // rubrica
  ['M11 adăugarea fără verificarea owner-ului (orice cont adaugă)', [[OWNER_CK + "  IF p_employee IS NULL", '  IF p_employee IS NULL']]],
  ['M12 retragerea fără verificarea owner-ului', [[OWNER_CK + "  IF p_motiv IS NULL", '  IF p_motiv IS NULL']]],
  ['M13 duplicatul activ trece în tăcere (fără refuzul 23505)', [["  IF v_id IS NULL THEN RAISE EXCEPTION 'ctc: responsabil_deja_activ' USING ERRCODE = '23505'; END IF;\n", '']]],
  ['M14 retragerea nu taie dreptul (activ rămâne adevărat)', [["     SET activ = false, pana_la = greatest(public._hr_azi(), de_la), retras_de = auth.uid(), retras_la = now(), retras_motiv = btrim(p_motiv)", "     SET pana_la = greatest(public._hr_azi(), de_la), retras_de = auth.uid(), retras_la = now(), retras_motiv = btrim(p_motiv)"]]],
  ['M15 retragerea repetată trece (fără 55000)', [["  IF NOT r.activ THEN RAISE EXCEPTION 'ctc: responsabilul e deja retras' USING ERRCODE = '55000'; END IF;\n", '']]],
  ['M16 retragerea fără motiv obligatoriu', [["  IF p_motiv IS NULL OR p_motiv !~ '[^[:space:]]' OR length(p_motiv) > 500 THEN", "  IF length(p_motiv) > 500 THEN"]]],
  ['M17 rubrica cu politică de scriere pentru authenticated', [['CREATE POLICY ctc_responsabili_citire ON public.ctc_responsabili FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);', "CREATE POLICY ctc_responsabili_citire ON public.ctc_responsabili FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);\nGRANT INSERT, UPDATE, DELETE ON public.ctc_responsabili TO authenticated;\nCREATE POLICY ctc_responsabili_zz ON public.ctc_responsabili FOR ALL TO authenticated USING (true) WITH CHECK (true);"]]],
]
for (const [nume, inl] of MUTANTI) {
  let ab
  try { ab = await comport(FARA_POST(aplica(MIG, inl))) } catch (e) { ab = ['excepție: ' + e.message] }
  ok(ab.length > 0 && !/^aplicare: |^excepție: /.test(ab[0]), `${nume} pică comportamental (${(ab[0] || 'NU a picat').slice(0, 160)})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [nume, inl, re] of [
  ['S1 funcția nouă cu EXECUTE pentru anon', [['REVOKE ALL ON FUNCTION public.fn_sud_drept_buletine(bigint) FROM PUBLIC, anon, service_role;', 'REVOKE ALL ON FUNCTION public.fn_sud_drept_buletine(bigint) FROM PUBLIC, service_role;']], /functiile fn_sud_ \/ fn_ctc_responsabil_: fn_sud_drept_buletine/],
  ['S2 funcția nouă cu EXECUTE pentru service_role', [['REVOKE ALL ON FUNCTION public.fn_sud_drept_buletine(bigint) FROM PUBLIC, anon, service_role;', 'REVOKE ALL ON FUNCTION public.fn_sud_drept_buletine(bigint) FROM PUBLIC, anon;']], /functiile fn_sud_ \/ fn_ctc_responsabil_: fn_sud_drept_buletine/],
  ['S3 funcția nouă SECURITY INVOKER', [['CREATE FUNCTION public.fn_sud_drept_buletine(p_proiect bigint) RETURNS boolean\nLANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$', 'CREATE FUNCTION public.fn_sud_drept_buletine(p_proiect bigint) RETURNS boolean\nLANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$']], /functiile fn_sud_ \/ fn_ctc_responsabil_: fn_sud_drept_buletine/],
  ['S4 funcția nouă VOLATILE', [['CREATE FUNCTION public.fn_sud_drept_buletine(p_proiect bigint) RETURNS boolean\nLANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$', 'CREATE FUNCTION public.fn_sud_drept_buletine(p_proiect bigint) RETURNS boolean\nLANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $f$']], /nu e sql STABLE SECURITY DEFINER/],
  // (fără GRANT explicit, privilegiile implicite ale schemei tot i-ar da EXECUTE lui authenticated — mutant echivalent; cel real e REVOKE-ul)
  ['S5 funcția nouă fără EXECUTE pentru authenticated', [['REVOKE ALL ON FUNCTION public.fn_sud_drept_buletine(bigint) FROM PUBLIC, anon, service_role;\nGRANT EXECUTE ON FUNCTION public.fn_sud_drept_buletine(bigint) TO authenticated;\n', 'REVOKE ALL ON FUNCTION public.fn_sud_drept_buletine(bigint) FROM PUBLIC, anon, service_role, authenticated;\n']], /functiile fn_sud_ \/ fn_ctc_responsabil_: fn_sud_drept_buletine/],
  ['S6 o funcție fn_sud_ în plus', [['-- ─────────── postcondiții ───────────', 'CREATE FUNCTION public.fn_sud_zz() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT 1 $f$;\nREVOKE ALL ON FUNCTION public.fn_sud_zz() FROM PUBLIC, anon, service_role;\nGRANT EXECUTE ON FUNCTION public.fn_sud_zz() TO authenticated;\n-- ─────────── postcondiții ───────────']], /numarul functiilor fn_sud_/],
  ['S7 politica permisivă de încărcare neschimbată (postcondiția o cere)', [["ALTER POLICY sud_ndt_incarcare ON storage.objects\n  WITH CHECK (bucket_id = 'izo-ndt' AND name ~ '^[0-9]{1,18}/[0-9]{1,18}/[^/]+$' AND owner_id = (SELECT auth.uid())::text\n              AND EXISTS (SELECT 1 FROM public.executie_tronsoane t WHERE t.id = split_part(name, '/', 2)::bigint\n                            AND t.proiect_id = split_part(name, '/', 1)::bigint)\n              AND (SELECT public.fn_sud_drept_buletine(split_part(name, '/', 1)::bigint)));\n", '']], /politicile sud_ndt_incarcare \/ sud_ndt_r_ins nu au definitiile acestei migrari/],
  ['S8 politica de citire trecută pe dreptul buletinelor (citirea rămâne la nivelul citire)', [['-- ─────────── postcondiții ───────────', "ALTER POLICY sud_ndt_citire ON storage.objects USING (bucket_id = 'izo-ndt' AND (SELECT public.fn_sud_drept_buletine(split_part(name, '/', 1)::bigint)));\n-- ─────────── postcondiții ───────────"]], /o politica de citire \/ stergere numeste dreptul buletinelor/],
  ['S9 fn_sud_drept lărgită în aceeași migrare (nivelul scriere la CTC)', [['-- ─────────── postcondiții ───────────', `CREATE OR REPLACE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$;\n-- ─────────── postcondiții ───────────`]], /un corp neatins .* s-a schimbat/],
  ['S10 anularea trecută pe dreptul buletinelor (în afara deciziei)', [['-- ─────────── postcondiții ───────────', defin(MIG14, 'CREATE FUNCTION public.fn_sud_buletin_anuleaza(').replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION').replace("public.fn_sud_drept(b.proiect_id, 'scriere')", 'public.fn_sud_drept_buletine(b.proiect_id)') + '\n-- ─────────── postcondiții ───────────']], /un corp neatins .* s-a schimbat/],
  // rubrica
  ['S11 rubrica fără RLS', [['ALTER TABLE public.ctc_responsabili ENABLE ROW LEVEL SECURITY;\n', '']], /drepturile tabelelor sud_ \/ ctc_responsabili: ctc_responsabili/],
  ['S12 rubrica cu INSERT pentru authenticated', [['GRANT SELECT ON public.ctc_responsabili TO authenticated, service_role;', 'GRANT SELECT ON public.ctc_responsabili TO authenticated, service_role;\nGRANT INSERT ON public.ctc_responsabili TO authenticated;']], /drepturile tabelelor sud_ \/ ctc_responsabili: ctc_responsabili/],
  ['S13 politica rubricii deschisă (USING true)', [['FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);', 'FOR SELECT TO authenticated USING (true);']], /politicile rubricii/],
  ['S14 rubrica fără indexul unic al rândului activ', [['CREATE UNIQUE INDEX ctc_responsabili_activ_uq ON public.ctc_responsabili (employee_id) WHERE activ;\n', ''], ['  ON CONFLICT (employee_id) WHERE activ DO NOTHING RETURNING id INTO v_id;', '  RETURNING id INTO v_id;']], /indexurile rubricii/],
  ['S15 secvența rubricii cu drepturi pentru clienți', [['REVOKE ALL ON SEQUENCE public.ctc_responsabili_id_seq FROM PUBLIC, anon, authenticated, service_role;\n', '']], /secventa rubricii are drepturi/],
  ['S16 RPC-ul de adăugare cu EXECUTE pentru anon', [['REVOKE ALL ON FUNCTION public.fn_ctc_responsabil_adauga(integer, date, text) FROM PUBLIC, anon, service_role;', 'REVOKE ALL ON FUNCTION public.fn_ctc_responsabil_adauga(integer, date, text) FROM PUBLIC, service_role;']], /functiile fn_sud_ \/ fn_ctc_responsabil_: fn_ctc_responsabil_adauga/],
  ['S17 RPC-ul de retragere SECURITY INVOKER', [['CREATE FUNCTION public.fn_ctc_responsabil_retrage(p_id bigint, p_motiv text) RETURNS bigint\nLANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$', 'CREATE FUNCTION public.fn_ctc_responsabil_retrage(p_id bigint, p_motiv text) RETURNS bigint\nLANGUAGE plpgsql SET search_path = public, pg_temp AS $f$']], /functiile fn_sud_ \/ fn_ctc_responsabil_: fn_ctc_responsabil_retrage/],
  ['S18 rubrica seedată (cineva adăugat de migrare)', [['-- ─────────── postcondiții ───────────', "INSERT INTO public.ctc_responsabili (employee_id, de_la, creat_de) VALUES (9005, public._hr_azi(), '00000000-0000-4000-8000-0000000000d1');\n-- ─────────── postcondiții ───────────"]], /rubrica nu e goala/],
  ['S19 CHECK-ul activ ⇔ pana_la scos', [['  CONSTRAINT ctc_responsabili_activ_ck CHECK (activ = (pana_la IS NULL) AND activ = (retras_la IS NULL) AND activ = (retras_de IS NULL) AND activ = (retras_motiv IS NULL)),\n', '']], /constrangerile rubricii/],
]) {
  const db = await bazaNoua()
  const s = await stare(db)
  let r
  try { r = await livreaza(db, aplica(MIG, inl)) } catch (e) { r = { ok: false, eroare: 'mutant inaplicabil: ' + e.message } }
  ok(!r.ok && re.test(r.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `${nume}: refuzat (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  await db.close()
}
console.log('   pe gărzile migrării și ale revenirii (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${JSON.stringify(await stare(db))}` } finally { await db.close() }
}
const SCEN = {
  dreptDeriva: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT p_nivel = 'citire' $f$`); return livreaza(db, FARA_POST(t)) },
  aziDeriva: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public._hr_azi() RETURNS date LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$ SELECT current_date $f$`); return livreaza(db, t) },
  tabelStrain: async (db, t) => { await db.exec('CREATE TABLE public.ctc_responsabili_vechi (id int)'); return livreaza(db, FARA_POST(t)) },
  politicaDeschisa: async (db, t) => { await db.exec(`ALTER POLICY sud_ndt_r_ins ON storage.objects WITH CHECK (true)`); return livreaza(db, FARA_POST(t)) },
  forceRls: async (db, t) => { await db.exec('ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY'); return livreaza(db, t) },
  revCorpSchimbat: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_drept_buletine(p_proiect bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`); return revino(db, t) },
  revPoliticaSchimbata: async (db, t) => { await livreaza(db, MIG); await db.exec(`ALTER POLICY sud_ndt_incarcare ON storage.objects WITH CHECK (true)`); return revino(db, t) },
  revDreptSchimbat: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`); return revino(db, t) },
  revProprietar: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER FUNCTION public.fn_sud_buletin_incarca(bigint, text, text, date, text, text, text, text, jsonb, text) OWNER TO authenticated'); return revino(db, t) },
  revInvoker: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER FUNCTION public.fn_sud_buletin_confirma(bigint, integer, jsonb) SECURITY INVOKER'); return revino(db, t) },
  revCuRanduri: async (db, t) => { await livreaza(db, MIG); const p = await populeazaRubrica(db); if (p.ab.length) throw new Error(p.ab[0]); return revino(db, t) },
  revColoanaInPlus: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER TABLE public.ctc_responsabili ADD COLUMN nota text'); return revino(db, t) },
  // Jakarinos r3 P1: schimbări sub același nume / adăugate după migrare
  revPoliticaRubricii: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER POLICY ctc_responsabili_citire ON public.ctc_responsabili USING (false)'); return revino(db, t) },
  revTrigger: async (db, t) => { await livreaza(db, MIG); await db.exec(TRIGGER_ZZ); return revino(db, t) },
  revImplicit: async (db, t) => { await livreaza(db, MIG); await db.exec("ALTER TABLE public.ctc_responsabili ALTER COLUMN motiv SET DEFAULT 'x'"); return revino(db, t) },
  revGrant: async (db, t) => { await livreaza(db, MIG); await db.exec('GRANT INSERT ON public.ctc_responsabili TO authenticated'); return revino(db, t) },
  revCheck: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER TABLE public.ctc_responsabili DROP CONSTRAINT ctc_responsabili_perioada_ck, ADD CONSTRAINT ctc_responsabili_perioada_ck CHECK (true)'); return revino(db, t) },
  revStatistici: async (db, t) => { await livreaza(db, MIG); await db.exec('CREATE STATISTICS public.zz_stat ON employee_id, de_la FROM public.ctc_responsabili'); return revino(db, t) },
  // Jakarinos r4
  revMostenire: async (db, t) => { await livreaza(db, MIG); await db.exec('CREATE TABLE public.zz_parent0 (); ALTER TABLE public.ctc_responsabili INHERIT public.zz_parent0'); return revino(db, t) },
  revStatColoana: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER TABLE public.ctc_responsabili ALTER COLUMN motiv SET STATISTICS 1000'); return revino(db, t) },
  revCluster: async (db, t) => { await livreaza(db, MIG); await db.exec('ALTER TABLE public.ctc_responsabili CLUSTER ON ctc_responsabili_pkey'); return revino(db, t) },
  revComentariuTip: async (db, t) => { await livreaza(db, MIG); await db.exec("COMMENT ON TYPE public.ctc_responsabili IS 'config nou'"); return revino(db, t) },
  revComentariuTriggerFk: async (db, t) => { await livreaza(db, MIG); await db.exec(`DO $c$ BEGIN EXECUTE format('COMMENT ON TRIGGER %I ON public.employees IS %L',
      (SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.employees'::regclass AND tgconstrrelid = 'public.ctc_responsabili'::regclass ORDER BY tgname LIMIT 1), 'nota'); END $c$`); return revino(db, t) },
}
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără amprenta lui fn_sud_drept', 'mig', [["          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', 'sql', true, 's', true),\n", '']], 'dreptDeriva'],
  ['P2 migrare: fără amprenta lui _hr_azi', 'mig', [["          ('public._hr_azi()', 'b4ab0dd33f1f608407aa6d6f29d4ed04', 'sql', false, 's', true)) a(semnatura, amprenta, limbaj, definer, vol, cu_auth)", "          ('public.fn_sud_cod_normalizeaza(text, integer)', '0e6d9be4ce3ad2a7be23c0860e5d3e3d', 'plpgsql', false, 'i', true)) a(semnatura, amprenta, limbaj, definer, vol, cu_auth)"]], 'aziDeriva'],
  ['P3 migrare: fără verificarea „nicio relație ctc_responsabili%” (un tabel străin cu prefixul rubricii)', 'mig', [["     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ctc\\_responsabili%')\n", '']], 'tabelStrain'],
  ['P4 migrare: fără definiția exactă a politicii restrictive', 'mig', [["     IS DISTINCT FROM '((bucket_id IS DISTINCT FROM ''izo-ndt''::text) OR ((auth.uid() IS NOT NULL) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (auth.uid())::text) AND fn_sud_drept((split_part(name, ''/''::text, 1))::bigint, ''scriere''::text) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint))))))'\n     OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname LIKE 'sud\\_ndt\\_%') <> 8 THEN", "     IS NULL\n     OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname LIKE 'sud\\_ndt\\_%') <> 8 THEN"]], 'politicaDeschisa'],
  ['P5 migrare: fără verificarea FORCE RLS / proprietar pe employees / profiles', 'mig', [["  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.oid IN ('public.employees'::regclass, 'public.profiles'::regclass)\n              AND (c.relforcerowsecurity OR pg_get_userbyid(c.relowner) IS DISTINCT FROM 'postgres')) THEN\n    RAISE EXCEPTION '20270121a: employees / profiles au FORCE ROW LEVEL SECURITY sau alt proprietar decat postgres (functiile DEFINER nu le-ar citi intreg)';\n  END IF;\n", '']], 'forceRls'],
  ['R1 revenire: fără amprenta corpului funcției noi', 'rev', [["          ('public.fn_sud_drept_buletine(bigint)', '8c722a84c21eef3321683e8c42df2899', 'sql', 's'),\n", '']], 'revCorpSchimbat'],
  ['R2 revenire: fără definiția exactă a politicii permisive', 'rev', [["        IS DISTINCT FROM '((bucket_id = ''izo-ndt''::text) AND (name ~ ''^[0-9]{1,18}/[0-9]{1,18}/[^/]+$''::text) AND (owner_id = (( SELECT auth.uid() AS uid))::text) AND (EXISTS ( SELECT 1 FROM executie_tronsoane t WHERE ((t.id = (split_part(objects.name, ''/''::text, 2))::bigint) AND (t.proiect_id = (split_part(objects.name, ''/''::text, 1))::bigint)))) AND ( SELECT fn_sud_drept_buletine((split_part(objects.name, ''/''::text, 1))::bigint) AS fn_sud_drept_buletine))'\n     OR (SELECT regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\\s+', ' ', 'g') FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_r_ins'", "        IS NULL\n     OR (SELECT regexp_replace(pg_get_expr(p.polwithcheck, p.polrelid), '\\s+', ' ', 'g') FROM pg_policy p WHERE p.polrelid = 'storage.objects'::regclass AND p.polname = 'sud_ndt_r_ins'"]], 'revPoliticaSchimbata'],
  // R3: amprenta lui fn_sud_drept apare în pre ȘI în post ale revenirii (ambele o cer) → mutantul o scoate din AMBELE (de două ori), altfel post o prinde
  ['R3 revenire: fără amprenta lui fn_sud_drept (neatinsă) în pre și post', 'rev', [["          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', 'sql', true, 's'),\n", '']], 'revDreptSchimbat'],
  // Jakarinos r1 P1: fără proprietar / DEFINER în pre ȘI post, revenirea ar „reface” o funcție cu alt proprietar sau INVOKER (verificarea proprietarului
  // apare de 3 ori: funcțiile noi + corpurile în pre, corpurile în post)
  ['R4 revenire: fără proprietarul corpurilor în pre și post ×3', 'rev', [["           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres' OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')\n", "           OR NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')\n"]], 'revProprietar'],
  ['R5 revenire: fără DEFINER-ul corpurilor în pre și post', 'rev', [["           OR p.prosecdef IS DISTINCT FROM a.definer OR p.provolatile IS DISTINCT FROM a.vol OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']\n", "           OR p.provolatile IS DISTINCT FROM a.vol OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']\n"]], 'revInvoker'],
  // L14: fără refuzul pe rânduri, revenirea ar șterge rubrica populată (cu istoricul ei)
  ['R6 revenire: fără refuzul „rubrica are rânduri” (L14)', 'rev', [["  IF v_n <> 0 THEN\n    RAISE EXCEPTION '20270121a revenire: rubrica ctc_responsabili are % randuri (% active): tabelul s-ar pierde cu istoricul lui; golirea rubricii e decizie umana (DELETE ca postgres, dupa „da”), apoi revenirea; nimic schimbat', v_n, v_c;\n  END IF;\n", '']], 'revCuRanduri'],
  ['R7 revenire: fără forma exactă a coloanelor (o coloană adăugată după migrare s-ar pierde)', 'rev', [["         IS DISTINCT FROM 'id:bigint:true:a:-:-:-,", "         IS NULL AND 'x' IS DISTINCT FROM 'id:bigint:true:a:-:-:-,"]], 'revColoanaInPlus'],
  // Jakarinos r3 P1: fiecare gardă nouă prinde singură scenariul ei (mutantul o scoate; unde garda generică l-ar prinde și ea, mutantul o lărgește și pe ea)
  ['R8 revenire: politica rubricii verificată doar pe nume (USING false sub același nume)', 'rev', [["p.polpermissive::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-')", "p.polpermissive::text || ':' || '(auth.uid() IS NOT NULL)'"]], 'revPoliticaRubricii'],
  ['R9 revenire: fără verificarea triggerelor (și garda generică lărgită la orice trigger)', 'rev', [["                   AND (NOT t.tgisinternal OR t.tgenabled <> 'O')) THEN 'triggere'", "                   AND false) THEN 'triggere'"], ["(SELECT t.oid FROM pg_trigger t WHERE t.tgisinternal))", '(SELECT t.oid FROM pg_trigger t))']], 'revTrigger'],
  ['R10 revenire: fără valorile implicite ale coloanelor', 'rev', [["coalesce(pg_get_expr(d.adbin, d.adrelid), '-')", "CASE a.attname WHEN 'activ' THEN 'true' WHEN 'motiv' THEN '''''::text' WHEN 'creat_la' THEN 'now()' ELSE '-' END"]], 'revImplicit'],
  ['R11 revenire: fără drepturile tabelului', 'rev', [["         IS DISTINCT FROM 'authenticated=SELECT,service_role=SELECT' THEN 'drepturile tabelului'", "         IS NULL AND false THEN 'drepturile tabelului'"]], 'revGrant'],
  ['R12 revenire: constrângerile verificate doar pe nume (CHECK true sub același nume)', 'rev', [["string_agg(c.conname || '=' || pg_get_constraintdef(c.oid), '; ' ORDER BY c.conname) FROM pg_constraint c WHERE c.conrelid = 'public.ctc_responsabili'::regclass AND c.contype <> 'n')\n         IS DISTINCT FROM", "string_agg(c.conname || '=' || CASE c.conname WHEN 'ctc_responsabili_perioada_ck' THEN 'CHECK (((pana_la IS NULL) OR (pana_la >= de_la)))' ELSE pg_get_constraintdef(c.oid) END, '; ' ORDER BY c.conname) FROM pg_constraint c WHERE c.conrelid = 'public.ctc_responsabili'::regclass AND c.contype <> 'n')\n         IS DISTINCT FROM"]], 'revCheck'],
  ['R13 revenire: fără garda generică pe dependențe (statistici extinse)', 'rev', [["    WHEN EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_class'::regclass\n", "    WHEN false AND EXISTS (SELECT 1 FROM pg_depend d WHERE d.refclassid = 'pg_class'::regclass\n"]], 'revStatistici'],
  // Jakarinos r4: moștenirea o prind DOUĂ gărzi (pg_inherits și garda inversă pe pg_depend) → mutantul le scoate pe amândouă
  ['R14 revenire: fără moștenire (pg_inherits + garda inversă)', 'rev', [["    WHEN EXISTS (SELECT 1 FROM pg_inherits i WHERE i.inhrelid = 'public.ctc_responsabili'::regclass OR i.inhparent = 'public.ctc_responsabili'::regclass) THEN 'mostenire'", "    WHEN false THEN 'mostenire'"],
    ["    WHEN EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass\n", "    WHEN false AND EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass\n"]], 'revMostenire'],
  ['R15 revenire: fără atributele configurabile ale coloanelor (SET STATISTICS)', 'rev', [["    WHEN EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid\n", "    WHEN false AND EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid\n"]], 'revStatColoana'],
  ['R16 revenire: fără CLUSTER ON pe indexuri', 'rev', [["|| ':' || i.indisclustered::text || ':' || i.indisreplident::text", "|| ':' || 'false' || ':' || i.indisreplident::text"]], 'revCluster'],
  // r6: comentariile tipului le prind $pre$ ȘI numărătoarea din jurul lui DROP TABLE → mutantul le scoate pe amândouă
  ['R17 revenire: fără comentariile tipului rândului ($pre$ + numărătoarea)', 'rev', [["                     OR (d.classoid = 'pg_type'::regclass AND d.objoid IN (v_tip, v_tip_arr))\n", ''],
    ["  IF current_setting('revenire_20270121a.sterse', true) IS DISTINCT FROM v_dupa THEN", '  IF false THEN']], 'revComentariuTip'],
  // R19: pe revenirea fără verificarea comentariilor tipului în $pre$ (= comentariu comis după verificare), doar numărătoarea mai refuză
  ['R19 revenire: fără numărătoarea ștergerilor din jurul lui DROP TABLE (comentariu pe tip după verificare)', 'rev_fara_tip_pre', [["  IF current_setting('revenire_20270121a.sterse', true) IS DISTINCT FROM v_dupa THEN", '  IF false THEN']], 'revComentariuTip'],
  ['R18 revenire: comentariile triggerelor doar pe rubrică (nu și cele RI de pe employees) + fără numărătoare', 'rev', [["\n                                                                                OR t.tgconstrrelid = 'public.ctc_responsabili'::regclass)))", ')))'],
    ["  IF current_setting('revenire_20270121a.sterse', true) IS DISTINCT FROM v_dupa THEN", '  IF false THEN']], 'revComentariuTriggerFk'],
]) {
  const orig = fisier === 'mig' ? MIG : fisier === 'rev_fara_tip_pre' ? REV_FARA_TIP_PRE : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplicaN(orig, inl, arguments_n(nume))) } catch (e) { ro = 'x'; rm = 'x: ' + e.message; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro) && /^APLICAT/.test(rm), `${nume} prins: original «${ro.slice(0, 90)}» / mutant «${rm.slice(0, 90)}»`)
}

console.log(`\n${nrOk} verificări OK, ${esec} NU`)
console.log(esec ? `EȘEC: ${esec} verificări picate` : 'TOATE VERIFICĂRILE AU TRECUT')
process.exit(esec ? 1 : 0)
