// Fixture din test_izometrie_ndt_drept_ctc_local.mjs (baza 20270121a).
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const { PGlite } = await import(process.env.PGLITE_DIR ? pathToFileURL(join(process.env.PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href : '@electric-sql/pglite')
mkdirSync(join(ROOT, '.tmp'), { recursive: true })
const TMP = mkdtempSync(join(ROOT, '.tmp/ndtctc_'))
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
const PLAFON_LIVRARE = 15000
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
async function livreaza(db, text, { nume = NUME, plafon = PLAFON_LIVRARE, marcajPlafon = plafon, ag = true, marcaj = true, aprobat = '-', manifest = null, final = 'COMMIT', izol = 'READ COMMITTED' } = {}) {
  await db.exec(plafon === null ? 'RESET transaction_timeout' : `SET transaction_timeout = ${plafon}`)
  const T = randomBytes(8).toString('hex')
  const prolog = [marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : '',
    marcajPlafon === null ? '' : `SELECT set_config('gazpet.plafon_tranzactie', '${marcajPlafon}:' || txid_current(), true);`].join('\n')
  const ina = ag ? gen('inainte', T, aprobat) : ''
  const dupa = ag && manifest !== null ? gen('dupa', T, aprobat, manifest) : ''
  const note = []
  try {
    await db.exec(`BEGIN ISOLATION LEVEL ${izol};\n${prolog}`)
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
    if (id.u !== rol || (uid ? id.uid !== uid : id.uid !== null) || id.bypass !== (rol === 'service_role')) throw new Error('identitate greșită: ' + JSON.stringify(id))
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

export { bazaNoua, livreaza, ca, q, U, E, PA, PB, TA12, TB12, populeazaRubrica, nivelVechi, stare, citeste, gen };
