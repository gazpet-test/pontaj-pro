// Proba LOCALĂ a migrării 20270128a (idempotența împărțirii PDF-urilor NDT în tabelul sud_impartiri, review PR #1255 r1) pe PGlite — NU atinge
// nicio bază reală. Baza = „producția din 02.12.2026”: scheletele 20270114a + 20270115b + 20270116a + 20270121a + 20270124a (+ blocul 20260930h
//   verbatim din scheletul 20270122a), seed-ul sintetic, apoi 20270114a, 20270115b, 20270116a, 20270120a, 20270121a, 20270122a și 20270124a livrate ca
//   runnerul (marcajele, pasul L15 v2 real); { cu25: true } adaugă 20270125a (normalizatorul v3.1, aplicat pe producție, lipsă pe clona 176).
//   20270128a se livrează la fel (plafonul extins); revenirea cu 2000.
// 0. validatorul runnerului, fișiere LF fără BOM, versiunea, detectorul porților, amprentele md5 calculate din texte (corpurile noi o dată în migrare și o
//    dată în revenire; fn_sud_drept_buletine din 20270121a; normalizatorul v3 / v3.1 doar anunțat), paritatea constantelor cu edge-ul (cale, pagini).
// 1. refuzurile migrării (marcaj, plafon, L15, porți roșii, obiecte sud_ în plus / lipsă, dreptul derivat, rubrica fără RLS, reaplicare, armare) — nimic
//    schimbat; se aplică și cu 20270125a, și fără ea (nu depinde de normalizator).
// 2. livrarea L15 v2: manifestul generat = lista revizuită supabase/tests/20270128a_izometrie_ndt_impartiri.l15.obiecte.tsv (--scrie-obiecte o rescrie);
//    GLOBAL greșit / manifest incomplet = refuz; livrarea aprobată + garda finală; dry-run-ul de pe clonă rulează aici și nu lasă nimic.
// 3. COMPORTAMENT = dry-run-ul (așteptările scrise de mână acolo) + paritatea validatorului SQL cu supabase/tests/20270128a_impartiri_cazuri.json (aceleași
//    cazuri ca imparte_test.ts) + verificările de aici (atributele obiectelor, RLS ca non-owner).
// 4. revenirea: aplicare → revenire → reaplicare (starea exactă); refuzurile ei (rânduri în tabel, obiect în plus, corp schimbat, porți) — nimic schimbat.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: dry-run-ul / verificările îi prind), structurali (postcondițiile prind), pe gărzi (P / R).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): npm install --no-save @electric-sql/pglite && node scripts/pglite/test_izometrie_ndt_impartiri_local.mjs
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
const TMP = mkdtempSync(join(tmpdir(), 'ndtimp_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270128a_izometrie_ndt_impartiri', NUME_REV = NUME + '_ROLLBACK'
const NUME14 = '20270114a_izometrie_buletine_ndt', NUME15 = '20270115b_izometrie_ndt_citiri', NUME16 = '20270116a_izometrie_coordonate_clase_subcontr'
const NUME20 = '20270120a_izometrie_ndt_remediere', NUME21 = '20270121a_izometrie_ndt_drept_ctc', NUME22 = '20270122a_ctc_carte_schelet'
const NUME24 = '20270124a_izometrie_cod_sudura_v3', NUME25 = '20270125a_izometrie_cod_sudura_v31'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_CAZURI = 'supabase/tests/20270128a_impartiri_cazuri.json'
const F_FIXTURI = 'scripts/pglite/fixturi/executie_constrangeri_productie.sql'
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? readFileSync(process.argv[i + 1], 'utf8').replace(/\r/g, '') : null }
const MIG = arg('--mig') ?? citeste(F_MIG), REV = arg('--rev') ?? citeste(F_REV), DRY = citeste(F_DRY)
const MIG14 = citeste(`supabase/migrations/${NUME14}.sql`), SCHELET14 = citeste(`supabase/tests/${NUME14}_schelet.sql`)
const MIG15 = citeste(`supabase/migrations/${NUME15}.sql`), SCHELET15 = citeste(`supabase/tests/${NUME15}_schelet.sql`)
const MIG16 = citeste(`supabase/migrations/${NUME16}.sql`), SCHELET16 = citeste(`supabase/tests/${NUME16}_schelet.sql`)
const MIG20 = citeste(`supabase/migrations/${NUME20}.sql`)
const MIG21 = citeste(`supabase/migrations/${NUME21}.sql`), SCHELET21 = citeste(`supabase/tests/${NUME21}_schelet.sql`)
const MIG22 = citeste(`supabase/migrations/${NUME22}.sql`), SCHELET24 = citeste(`supabase/tests/${NUME24}_schelet.sql`)
const MIG24 = citeste(`supabase/migrations/${NUME24}.sql`), MIG25 = citeste(`supabase/migrations/${NUME25}.sql`)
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

// ── conturile (sintetice) și datele: aceleași ca proba 20270125a ──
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
  VALUES (${KA}, ${PA}, ${TA12}, 1200, 1, 'DOC-A', '2026-11-20 10:00:00+02'), (${KB}, ${PB}, ${TB12}, 0, 0, 'DOC-B', '2026-11-20 10:00:00+02');`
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
// baza = producția din 02.12.2026 (fără 20270125a, ca clona 176); { cu25: true } = cu normalizatorul v3.1 (ca producția)
async function bazaNoua({ cu25 = false } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET14)
  await db.exec(SCHELET15)
  await db.exec(SCHELET16)
  await db.exec(SCHELET21)
  await db.exec(SCHELET24)
  await db.exec(BLOC_0930H)
  await db.exec(SEED)
  for (const [t, n, plafon] of [[MIG14, NUME14], [MIG15, NUME15], [MIG16, NUME16], [MIG20, NUME20], [MIG21, NUME21], [MIG22, NUME22, PLAFON_22], [MIG24, NUME24],
    ...(cu25 ? [[MIG25, NUME25]] : [])]) {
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
const sudNr = async db => (await db.query(`SELECT (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'sud\\_%' AND relkind = 'r')::int AS t,
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'fn\\_sud\\_%')::int AS f`)).rows[0]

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
const CALE = n => `${PA}/${TA12}/0b8f7a32-5c1d-4e2f-9a6b-${String(n).padStart(12, '0')}.pdf`
const SHA = n => createHash('sha256').update('sursa-' + n).digest('hex')
const K = n => `1d2e3f40-5a6b-4c7d-8e9f-${String(n).padStart(12, '0')}`
const rezerva = (db, cont, k, cale, sha, n = 2, o = { commit: true }) =>
  ca(db, cont, `SELECT public.fn_sud_impartire_rezerva($1::uuid, $2, $3, $4::int, 'claude-haiku-5-5') AS r`, [K(k), cale, sha, n], o)
const salveaza = (db, cont, k, rez, cost, cunoscut, eroare, o = { commit: true }) =>
  ca(db, cont, `SELECT public.fn_sud_impartire_salveaza($1::uuid, $2::jsonb, $3::numeric, $4::boolean, $5) AS id`, [K(k), rez === null ? null : JSON.stringify(rez), cost, cunoscut, eroare], o)
const PAG = (i, o = {}) => ({ ...CAZURI.baza, pagina: i, ...o })
// jsonb reordonează cheile: comparația pe forma canonică (chei sortate, recursiv)
const sorteaza = v => Array.isArray(v) ? v.map(sorteaza) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorteaza(v[k])])) : v
const canonic = v => JSON.stringify(sorteaza(v))
const REZ2 = { versiune: 1, pagini: [PAG(1), PAG(2, { tip: 'anexa', metoda: null, metoda_document: null, anexa_pagina: 1, anexa_din: 1 })] }

// rezultatul unui caz din tabelul comun (aceeași construcție ca imparte_test.ts)
const cazRezultat = c => {
  if ('brut' in c) return c.brut
  const pagini = c.pagini_brute ?? c.pagini_peste_baza.map((o, i) => {
    const p = { ...CAZURI.baza, pagina: i + 1, ...o }
    if (typeof o.__scoate === 'string') delete p[o.__scoate]
    delete p.__scoate
    return p
  })
  return { versiune: c.versiune ?? 1, pagini, ...(c.in_plus ?? {}) }
}

// ── verificările de comportament (în plus față de dry-run): lista abaterilor (goală = bine); așteptatul scris de mână (L25) ──
async function verifica(db) {
  const ab = []
  const asteapta = (cond, msg, r) => { if (!cond) ab.push(msg + (r === undefined ? '' : ': ' + JSON.stringify(r).slice(0, 300))) }
  try {
    // 1. paritatea validatorului SQL cu cazurile comune (aceleași ca valideazaRezultatImpartire din edge)
    let dif = 0
    for (const c of CAZURI.cazuri) {
      const v = (await q(db, 'SELECT public.fn_sud_impartire_valida($1::jsonb, $2::int) IS NULL AS v', [c.brut === null ? null : JSON.stringify(cazRezultat(c)), c.nr_pagini]))[0].v
      if (v !== c.valid) { dif++; if (dif <= 3) ab.push(`paritate „${c.nume}”: SQL ${v}, așteptat ${c.valid}`) }
    }
    asteapta(dif === 0 && CAZURI.cazuri.length >= 30, `paritatea validatorului pe ${CAZURI.cazuri.length} cazuri`, dif)
    // 2. MP-ul proiectului A: rezervă, salvează, reia; MP-ul B și editorul executie nu au drept; anon nu are EXECUTE
    let r = await rezerva(db, 'MPA', 1, CALE(1), SHA(1))
    asteapta(r.rows?.[0]?.r?.rezultat === 'nou', 'MPA rezervă K1 (nou)', r)
    r = await rezerva(db, 'MPB', 1, CALE(1), SHA(1))
    asteapta(r.code === '42501', 'MPB pe calea proiectului A = 42501 (fără răspunsul altuia)', r)
    r = await rezerva(db, 'EXE', 2, CALE(2), SHA(2))
    asteapta(r.code === '42501', 'editorul executie (fără dreptul buletinelor) = 42501', r)
    r = await ca(db, null, `SELECT public.fn_sud_impartire_rezerva($1::uuid, $2, $3, 2, 'claude-haiku-5-5')`, [K(3), CALE(3), SHA(3)], { rol: 'anon' })
    asteapta(r.code === '42501', 'anon: fără EXECUTE', r)
    r = await salveaza(db, 'OWNER', 1, REZ2, 0.0014, true, null)
    asteapta(r.code === '42501', 'owner-ul (cu drept pe proiect) nu închide cererea MP-ului: doar autorul (L08)', r)
    r = await salveaza(db, 'MPA', 1, REZ2, 0.0014, true, null)
    asteapta(Number(r.rows?.[0]?.id) > 0, 'MPA salvează rezultatul K1', r)
    r = await rezerva(db, 'MPA', 1, CALE(1), SHA(1))
    asteapta(r.rows?.[0]?.r?.rezultat === 'gata' && canonic(r.rows[0].r.date) === canonic(REZ2), 'reluarea K1 = gata cu rezultatul salvat', r)
    // 3. RLS ca non-owner: MPA vede rândul, MPB / EXE nu; scrierile directe refuzate (doar SELECT acordat)
    r = await ca(db, 'MPA', 'SELECT count(*)::int AS n FROM public.sud_impartiri'); asteapta(r.rows?.[0]?.n === 1, 'MPA vede 1 cerere', r)
    r = await ca(db, 'MPB', 'SELECT count(*)::int AS n FROM public.sud_impartiri'); asteapta(r.rows?.[0]?.n === 0, 'MPB vede 0', r)
    r = await ca(db, 'EXE', 'SELECT count(*)::int AS n FROM public.sud_impartiri'); asteapta(r.rows?.[0]?.n === 0, 'EXE vede 0', r)
    r = await ca(db, 'MPA', `UPDATE public.sud_impartiri SET stare = 'rezervat'`); asteapta(r.code === '42501', 'UPDATE direct = 42501', r)
    r = await ca(db, 'MPA', 'DELETE FROM public.sud_impartiri'); asteapta(r.code === '42501', 'DELETE direct = 42501', r)
    // 4. atributele obiectelor noi (scrise de mână): DEFINER / INVOKER, volatilitatea, EXECUTE doar authenticated, secvența fără drepturi
    const a = await q(db, `SELECT p.proname, p.prosecdef, p.provolatile, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth,
        has_function_privilege('anon', p.oid, 'EXECUTE') AS anon, has_function_privilege('service_role', p.oid, 'EXECUTE') AS srv
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\\_sud\\_impartire\\_%' ORDER BY p.proname`)
    asteapta(JSON.stringify(a.map(x => [x.proname, x.prosecdef, x.provolatile, x.auth, x.anon, x.srv])) === JSON.stringify([
      ['fn_sud_impartire_rezerva', true, 'v', true, false, false], ['fn_sud_impartire_salveaza', true, 'v', true, false, false],
      ['fn_sud_impartire_valida', false, 'i', true, false, false]]), 'atributele celor 3 funcții', a)
    const sq = await q(db, `SELECT has_sequence_privilege('authenticated', 'public.sud_impartiri_id_seq', 'USAGE') AS u, has_table_privilege('authenticated', 'public.sud_impartiri', 'INSERT') AS i,
      has_table_privilege('service_role', 'public.sud_impartiri', 'UPDATE') AS s`)
    asteapta(!sq[0].u && !sq[0].i && !sq[0].s, 'secvența și tabelul fără drepturi de scriere pentru clienți', sq)
  } catch (e) { ab.push('excepție în verificări: ' + String(e.message).slice(0, 200)) }
  return ab
}

// ── dry-run-ul (clona) pe baza curentă: blocurile ok + TOTUL OK, nimic rămas ──
async function dryRun(db) {
  const s0 = await stare(db)
  const note = []; let eroare = null
  const text = DRY.replace('\nBEGIN;\n', '\nBEGIN;\n' + FIXTURI + '\n')
  if (text === DRY) throw new Error('dry-run: BEGIN negăsit')
  try { await db.exec(text, { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const blocuri = note.filter(n => /^DRY 20270128a \S+ ok/.test(n))
  const ramas = JSON.stringify(await stare(db)) !== JSON.stringify(s0)
  return { ok: !eroare && note.includes('DRY 20270128a TOTUL OK') && blocuri.length >= 9 && !ramas, eroare, blocuri: blocuri.length, ramas }
}

const faraComentarii = t => t.replace(/--[^\n]*/g, '')
const corp = (t, cap) => { const i = t.indexOf(cap); if (i < 0 || t.indexOf(cap, i + 1) >= 0) return null; const a = t.indexOf('AS $f$', i) + 6; return t.slice(a, t.indexOf('$f$', a)) }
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
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, F_CAZURI, 'scripts/pglite/test_izometrie_ndt_impartiri_local.mjs']) {
    const brut = existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), 'utf8') : '\r'
    ok(brut.charCodeAt(0) !== 0xFEFF && !/\r/.test(brut), `${f}: există, fără BOM, LF`)
  }
  ok(/^-- Version 20270128120000\. NEAPLICAT\./.test(MIG), 'versiunea migrării: 20270128120000')
  let det
  try { det = { cod: 0, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { cod: e.status, out: String(e.stdout || '') + String(e.stderr || '') } }
  const linieDet = f => (det.out.split('\n').find(l => l.includes(f)) || 'LIPSA').trim()
  ok(det.cod === 0 && /^OK /.test(linieDet(`migrations/${NUME}.sql`)) && /^OK /.test(linieDet(`revenire/${NUME_REV}.sql`)),
    `detectorul porților: cod ${det.cod}; ${linieDet(`migrations/${NUME}.sql`).slice(0, 110)}; ${linieDet(`revenire/${NUME_REV}.sql`).slice(0, 110)}`)
  // amprentele corpurilor noi: calculate din textul migrării, o dată în postcondiția migrării și o dată în preflight-ul revenirii
  const MIGc = faraComentarii(MIG), REVc = faraComentarii(REV)
  const o = (t, a) => t.split(a).length - 1
  const noi = ['fn_sud_impartire_valida', 'fn_sud_impartire_rezerva', 'fn_sud_impartire_salveaza'].map(n => md5(corp(MIG, `CREATE FUNCTION public.${n}(`)))
  ok(noi.every(a => o(MIGc, a) === 1 && o(REVc, a) === 1), `amprentele corpurilor noi (${noi.map(a => a.slice(0, 8)).join(', ')}) — o dată în migrare și o dată în revenire fiecare`)
  // dreptul folosit: fn_sud_drept_buletine (20270121a) și fn_sud_drept (20270114a) cu amprentele calculate din texte; normalizatorul doar anunțat (v3 / v3.1)
  const aDb = md5(corp(MIG21, 'CREATE FUNCTION public.fn_sud_drept_buletine(')), aSd = md5(corp(MIG14, 'CREATE FUNCTION public.fn_sud_drept('))
  const aV3 = md5(corp(MIG24, 'CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(')), aV31 = md5(corp(MIG25, 'CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza('))
  ok(aDb === '8c722a84c21eef3321683e8c42df2899' && o(MIGc, aDb) === 1 && o(MIGc, aSd) === 1 && o(MIGc, aV3) === 1 && o(MIGc, aV31) === 1,
    `amprentele din preflight calculate din texte: fn_sud_drept_buletine ${aDb.slice(0, 8)}, fn_sud_drept ${aSd.slice(0, 8)}, normalizatorul v3 ${aV3.slice(0, 8)} / v3.1 ${aV31.slice(0, 8)} (doar anunțate)`)
  // normalizatorul NU e cerut: amprentele lui apar doar în CASE-ul anunțului, nu într-o gardă
  const iCase = MIGc.indexOf('SELECT CASE md5(replace(p.prosrc, chr(13), \'\'))')
  ok(iCase > 0 && MIGc.indexOf(aV3) > iCase && MIGc.indexOf(aV31) > iCase && MIGc.indexOf(aV31) < MIGc.indexOf('INTO v_norm'), 'normalizatorul apare doar în anunț (CASE … INTO v_norm), nu într-o gardă')
  // paritatea constantelor cu edge-ul: forma căii (RE_CALE_SURSA), limita de pagini (MAX_PAGINI_IMPARTE), versiunea rezultatului
  const imp = citeste('supabase/functions/izo-ndt-citeste/imparte.ts')
  ok(/MAX_PAGINI_IMPARTE = 40\b/.test(imp) && MIG.includes('nr_pagini BETWEEN 1 AND 40') && MIG.includes('p_nr_pagini > 40')
    && imp.includes("/^([1-9][0-9]{0,17})\\/([1-9][0-9]{0,17})\\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\\.pdf$/")
    && MIG.includes("'^([1-9][0-9]{0,17})/([1-9][0-9]{0,17})/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]pdf$'")
    && /VERSIUNE_REZULTAT = 1\b/.test(imp) && MIG.includes("(p_rezultat->>'versiune')::numeric <> 1"),
  'paritatea cu edge-ul: calea sursei, limita de 40 de pagini, versiunea rezultatului')
  // L01 / L06: lock-ul consultativ al sursei înaintea citirii rândului (rezervare și salvare), aceeași cheie de lock
  const rz = faraComentarii(corp(MIG, 'CREATE FUNCTION public.fn_sud_impartire_rezerva(')), sv = faraComentarii(corp(MIG, 'CREATE FUNCTION public.fn_sud_impartire_salveaza('))
  ok(rz.indexOf('pg_advisory_xact_lock') > 0 && rz.indexOf('pg_advisory_xact_lock') < rz.indexOf('SELECT * INTO c FROM public.sud_impartiri')
    && sv.indexOf('pg_advisory_xact_lock') > 0 && sv.indexOf('pg_advisory_xact_lock') < sv.indexOf('FOR UPDATE')
    && rz.includes("hashtextextended('sud_impartiri|' || v_proiect::text || '|' || p_sha256, 0)") && sv.includes("hashtextextended('sud_impartiri|' || v_proiect::text || '|' || v_sha, 0)"),
  'L01 / L06: lock-ul consultativ al sursei înaintea rândului, aceeași cheie în rezervare și salvare')
  // revenirea: LOCK NOWAIT înaintea numărării rândurilor (L14)
  const REVp = REVc.slice(0, REVc.indexOf('END $pre$;'))
  ok(REVp.indexOf('LOCK TABLE public.sud_impartiri IN ACCESS EXCLUSIVE MODE NOWAIT;') > 0
    && REVp.indexOf('LOCK TABLE public.sud_impartiri IN ACCESS EXCLUSIVE MODE NOWAIT;') < REVp.indexOf('SELECT count(*) FROM public.sud_impartiri INTO v_n'),
  'revenirea: LOCK NOWAIT înaintea verificării „fără date” (L14)')
}

console.log('1. refuzurile migrării (pe bază nouă, nimic schimbat)')
for (const [eticheta, opt, motiv, pregatire] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['marcajul altei migrări', { nume: NUME24 }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 5000', { plafon: 5000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa/],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['porțile Izometrie roșii', {}, /portile Izometrie nu sunt verzi inainte: \{e4b\}/, `CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e4b}'::text[] $f$`],
  ['un tabel sud_ în plus', {}, /lipseste sau are obiecte sud_ in plus/, 'CREATE TABLE public.sud_zz (id int)'],
  ['o funcție fn_sud_ în plus (a 28-a)', {}, /lipseste sau are obiecte sud_ in plus/, `CREATE FUNCTION public.fn_sud_x() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$`],
  ['sud_impartiri există deja (reaplicare manuală)', {}, /exista deja \(reaplicare\)/, 'CREATE TABLE public.sud_impartiri (id int)'],
  ['fn_sud_drept_buletine cu alt corp (derivă față de 20270121a)', {}, /fn_sud_drept_buletine \(20270121a\) \/ fn_sud_drept .* nu au amprentele livrate/,
    `CREATE OR REPLACE FUNCTION public.fn_sud_drept_buletine(p_proiect bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`],
  ['fn_sud_drept_buletine cu EXECUTE pentru anon', {}, /nu au amprentele livrate/, 'GRANT EXECUTE ON FUNCTION public.fn_sud_drept_buletine(bigint) TO anon'],
  ['fn_sud_drept cu alt corp', {}, /nu au amprentele livrate/,
    `CREATE OR REPLACE FUNCTION public.fn_sud_drept(p_proiect bigint, p_nivel text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`],
  ['_hr_azi cu alt corp', {}, /nu au amprentele livrate/, `CREATE OR REPLACE FUNCTION public._hr_azi() RETURNS date LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$ SELECT DATE '2099-01-01' $f$`],
  ['rubrica ctc_responsabili fără RLS', {}, /nu au amprentele livrate/, 'ALTER TABLE public.ctc_responsabili DISABLE ROW LEVEL SECURITY'],
  ['fn_executie_proiect_permis derivat (callee tranzitiv)', {}, /lantul de drept/,
    `CREATE OR REPLACE FUNCTION public.fn_executie_proiect_permis(p_proiect bigint, p_scriere boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`],
  ['coloana proiect_id lipsă pe executie_tronsoane', {}, /coloanele executie_tronsoane/, 'ALTER TABLE public.executie_tronsoane RENAME COLUMN proiect_id TO proiect_x'],
  ['armare persistentă a marcajului', {}, /armare persistenta refuzata/, `ALTER ROLE postgres SET gazpet.livrare_migrare = 'x'`],
]) {
  const b = await bazaNoua()
  let prep = null
  if (pregatire) { try { await b.exec(pregatire) } catch (e) { prep = e.message } }
  const inainte = await stare(b)
  const r = await livreaza(b, MIG, opt)
  ok(!prep && !r.ok && motiv.test(r.eroare) && JSON.stringify(inainte) === JSON.stringify(await stare(b)), `${eticheta}: refuz, nimic schimbat (${(prep || r.eroare || 'APLICAT').slice(0, 130)})`)
  await b.close()
}
for (const cu25 of [false, true]) {
  const b = await bazaNoua({ cu25 })
  const a = await livreaza(b, MIG)
  const nota = cu25 ? 'v3.1 (20270125a)' : 'v3 (20270124a)'
  ok(a.ok && a.note.some(n => n === `20270128a: 27 functii fn_sud_, 11 secvente sud_; normalizatorul (neatins): ${nota}`) && JSON.stringify(await sudNr(b)) === '{"t":13,"f":30}',
    `${cu25 ? 'CU' : 'fără'} 20270125a: se aplică (13 tabele sud_, 30 funcții fn_sud_), normalizatorul anunțat ${nota}` + (a.ok ? '' : ': ' + a.eroare) + ' ' + a.note.filter(n => n.startsWith('20270128a:')).join(' | '))
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(!r.ok && /exista deja \(reaplicare\)/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)), 'reaplicarea = refuz, nimic schimbat: ' + (r.eroare || '').slice(0, 100))
  await b.close()
}

console.log('2. livrarea L15 v2 completă: manifestul = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului; dry-run')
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
    `# 20270128a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  ok(JSON.stringify(fara18) === JSON.stringify(revizuit), `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}`)
  // L25: ce TREBUIE să apară, scris aici independent de generator: tabelul, cele 3 funcții, politica, secvența, create; nimic schimbat în afara lor
  // (eventual ștampilele porților); nimic pe executie_ / storage / alte tabele sud_
  const etichete = revizuit.map(l => l.split('\t'))
  const creat = etichete.filter(x => x[2] === 'creat').map(x => x[1])
  ok(['relatie public.sud_impartiri', 'relatie public.sud_impartiri_id_seq', 'politica public.sud_impartiri.sud_impartiri_citire',
      'functie public.fn_sud_impartire_valida(jsonb,integer)', 'functie public.fn_sud_impartire_rezerva(uuid,text,text,integer,text)',
      'functie public.fn_sud_impartire_salveaza(uuid,jsonb,numeric,boolean,text)', 'relatie public.sud_impartiri_cheie_uq', 'relatie public.sud_impartiri_sursa_ix'].every(x => creat.includes(x))
    && etichete.every(x => x[2] === 'creat' ? /sud_impartiri|fn_sud_impartire_/.test(x[1]) : /fn_izo_porti/.test(x[1]))
    && !etichete.some(x => /executie_|profiles|fn_executie|user_module_access|storage\.|sud_buletin|sud_citiri|sud_coordonate|fn_sud_drept|fn_sud_cod/.test(x[1])),
  `create: doar sud_impartiri (tabel, secvență, politică, indexuri, constrângeri) și cele 3 funcții; altceva doar ștampilele porților: ${etichete.filter(x => x[2] !== 'creat').map(x => x.join(' ')).join(' | ') || 'nimic schimbat'}`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0), 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  const linii = manifest.split('\n'), iTab = linii.findIndex(l => /^relatie\trelatie public\.sud_impartiri\t/.test(l))
  writeFileSync(fIncomplet, linii.filter((_, i) => i !== iTab).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(iTab >= 0 && !gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    'manifest fără rândul tabelului = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  const ms = Number((j.note.map(m => m.match(/^20270128a: sfarsit la (\d+) ms de la BEGIN$/)).find(Boolean) || [])[1])
  ok(j.ok && j.note.some(m => new RegExp(`^AMPRENTA_GLOBALA dupa: ${total} diferente = manifestul`).test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_LIVRARE} ms\\)`).test(m)),
  `livrarea aprobată: diferențele (${total}) = manifestul; PLAFON_TIMP (${PLAFON_LIVRARE}); migrarea pe PGlite: ${ms} ms` + (j.ok ? '' : ': ' + j.eroare))
  ok(JSON.stringify(await sudNr(b)) === '{"t":13,"f":30}', 'după livrarea aprobată: 13 tabele sud_, 30 funcții fn_sud_')
  const d = await dryRun(b)
  ok(d.ok, `dry-run: ${d.blocuri} blocuri ok + TOTUL OK, ROLLBACK (nimic rămas: ${!d.ramas})` + (d.eroare ? ': ' + d.eroare.slice(0, 300) : ''))
  const ab = await verifica(b)
  ok(ab.length === 0, `verificările de comportament după livrarea aprobată (${ab.length} abateri${ab.length ? ':\n      ' + ab.join('\n      ') : ''})`)
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY.replace('\nBEGIN;\n', '\nBEGIN;\n' + FIXTURI + '\n')) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_migrare FAIL/.test(ef || ''), 'dry-run pe baza fără 20270128a = eșec (t_migrare): ' + (ef || 'TRECE').slice(0, 100))
  await fara.close(); await b.close()
}

console.log('3. comportamentul pe baza cu 20270125a (producția): dry-run + verificări')
{
  const db = await bazaNoua({ cu25: true })
  const a = await livreaza(db, MIG)
  ok(a.ok, 'migrarea se aplică' + (a.ok ? '' : ': ' + a.eroare))
  const d = await dryRun(db)
  ok(d.ok, `dry-run cu 20270125a: ${d.blocuri} blocuri ok + TOTUL OK, nimic rămas` + (d.eroare ? ': ' + d.eroare.slice(0, 300) : ''))
  const ab = await verifica(db)
  ok(ab.length === 0, `verificările de comportament (${ab.length} abateri${ab.length ? ':\n      ' + ab.join('\n      ') : ''})`)
  await db.close()
}

console.log('4. revenirea: aplicare → revenire → reaplicare; refuzurile revenirii (nimic schimbat)')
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
  ok(v.ok && JSON.stringify(await stare(db)) === JSON.stringify(s0), 'revenirea: starea EXACTĂ de dinainte (obiecte, corpuri, drepturi, ștampile, date)' + (v.ok ? '' : ': ' + v.eroare))
  const v2 = await revino(db)
  ok(!v2.ok && /starea nu e cea pusa de migrare/.test(v2.eroare), 'revenirea pe starea veche = refuz: ' + (v2.eroare || '').slice(0, 100))
  const a2 = await livreaza(db, MIG)
  ok(a2.ok && (await verifica(db)).length === 0, 're-aplicarea după revenire + verificările de comportament' + (a2.ok ? '' : ': ' + a2.eroare))
  await db.close()
}
for (const [nume, pregatire, re] of [
  ['o cerere rezervată în tabel', db => rezerva(db, 'MPA', 1, CALE(1), SHA(1)), /exista 1 cereri de impartire in sud_impartiri/],
  ['o cerere închisă cu cost 0 (esuat)', async db => { await rezerva(db, 'MPA', 1, CALE(1), SHA(1)); return salveaza(db, 'MPA', 1, null, 0, true, 'plafon_depasit') }, /exista 1 cereri de impartire/],
  ['corpul rezervării schimbat după migrare', db => db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_impartire_rezerva(p_cheie uuid, p_fisier_path text, p_sha256 text, p_nr_pagini integer, p_model text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN NULL; END $f$`), /starea nu e cea pusa de migrare/],
  ['o politică în plus pe sud_impartiri', db => db.exec(`CREATE POLICY sud_impartiri_zz ON public.sud_impartiri FOR SELECT TO authenticated USING (true)`), /starea nu e cea pusa de migrare/],
  ['o vedere peste sud_impartiri', db => db.exec(`CREATE VIEW public.v_zz AS SELECT id FROM public.sud_impartiri`), /starea nu e cea pusa de migrare/],
  ['un tabel sud_ în plus', db => db.exec('CREATE TABLE public.sud_zz (id int)'), /starea nu e cea pusa de migrare/],
  ['o funcție fn_sud_ în plus', db => db.exec('CREATE FUNCTION public.fn_sud_zz() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$'), /starea nu e cea pusa de migrare/],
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

console.log('5. mutanți')
const FARA_POST = t => { const a = t.indexOf('DO $post$'), b = t.indexOf('END $post$;') + 'END $post$;'.length; return t.slice(0, a) + "DO $post$ BEGIN RAISE NOTICE 'postconditii scoase (mutant)'; END $post$;" + t.slice(b) }
ok(MIG.split('DO $post$').length === 2 && MIG.indexOf('END $post$;') > MIG.indexOf('DO $post$'), 'blocul $post$ se găsește o singură dată')
const comport = async text => {
  const db = await bazaNoua()
  try {
    const a = await livreaza(db, text)
    if (!a.ok) return ['aplicare: ' + a.eroare.slice(0, 160)]
    const d = await dryRun(db)
    const ab = await verifica(db)
    return [...(d.ok ? [] : ['dry-run: ' + (d.eroare || `blocuri ${d.blocuri}, rămas ${d.ramas}`).slice(0, 160)]), ...ab]
  } finally { await db.close() }
}
{
  const ab = await comport(FARA_POST(MIG))
  ok(ab.length === 0, `martor: originalul fără postcondiții trece dry-run-ul și verificările (${ab.length} abateri${ab.length ? ': ' + ab[0] : ''})`)
}
const MUTANTI = [
  ['M1 rezervarea fără dreptul buletinelor', [["  IF public.fn_sud_drept_buletine(v_proiect) IS NOT TRUE THEN\n    RAISE EXCEPTION 'sud: doar managerul de proiect, responsabilul CTC sau proprietarul'", "  IF false THEN\n    RAISE EXCEPTION 'sud: doar managerul de proiect, responsabilul CTC sau proprietarul'"]]],
  ['M2 cheia refolosită pe altă sursă acceptată (fără CAS pe legătura cererii)', [["    IF c.fisier_path <> p_fisier_path OR c.fisier_sha256 <> p_sha256 OR c.nr_pagini <> p_nr_pagini OR c.model <> p_model OR c.creat_de <> auth.uid() THEN", "    IF c.creat_de <> auth.uid() THEN"]]],
  ['M3 fără „o singură cerere în lucru pe sursă”', [["               AND creat_la >= now() - interval '5 minutes') THEN\n    RAISE EXCEPTION 'sud: alta impartire", "               AND false) THEN\n    RAISE EXCEPTION 'sud: alta impartire"]]],
  ['M4 fără limita pe sursă', [["        AND NOT (stare = 'esuat' AND cost_cunoscut IS TRUE AND cost_usd = 0)) >= 3 THEN", "        AND NOT (stare = 'esuat' AND cost_cunoscut IS TRUE AND cost_usd = 0)) >= 300 THEN"]]],
  ['M5 limita numără și eșecurile fără cost', [["        AND NOT (stare = 'esuat' AND cost_cunoscut IS TRUE AND cost_usd = 0)) >= 3 THEN", "        ) >= 3 THEN"]]],
  ['M6 salvarea de către alt cont', [["  IF c.creat_de <> auth.uid() OR public.fn_sud_drept_buletine(c.proiect_id) IS NOT TRUE THEN", "  IF public.fn_sud_drept_buletine(c.proiect_id) IS NOT TRUE THEN"]]],
  ['M7 salvarea suprascrie o cerere încheiată', [["    RAISE EXCEPTION 'sud: cererea de impartire e deja incheiata (%)', c.stare USING ERRCODE = '55000';", "    NULL;"]]],
  ['M8 validatorul acceptă sursa „text”', [["    IF jsonb_typeof(x->'sursa') <> 'string' OR x->>'sursa' <> 'ai' THEN", "    IF jsonb_typeof(x->'sursa') <> 'string' THEN"]]],
  ['M9 validatorul fără verificarea datei', [["      IF v_m[3]::int > extract(day FROM make_date(v_m[1]::int, v_m[2]::int, 1) + interval '1 month - 1 day') THEN RETURN format('pagina %s: data', v_i); END IF;\n", '']]],
  ['M10 rezervarea fără tronsonul proiectului din cale', [["  IF NOT EXISTS (SELECT 1 FROM public.executie_tronsoane t WHERE t.id = v_tronson AND t.proiect_id = v_proiect) THEN", "  IF NOT EXISTS (SELECT 1 FROM public.executie_tronsoane t WHERE t.id = v_tronson) THEN"]]],
  ['M11 „necunoscut” niciodată (cererea veche rămâne în curs)', [["WHEN c.creat_la < now() - interval '5 minutes' THEN 'necunoscut' ELSE 'in_curs' END", "ELSE 'in_curs' END"]]],
  ['M12 politica RLS pe dreptul de citire (nu al buletinelor)', [["  USING ((SELECT public.fn_sud_drept_buletine(proiect_id)));", "  USING ((SELECT public.fn_sud_drept(proiect_id, 'citire')));"]]],
  ['M13 INSERT acordat clienților', [["GRANT SELECT ON public.sud_impartiri TO authenticated, service_role;", "GRANT SELECT, INSERT, UPDATE ON public.sud_impartiri TO authenticated, service_role;"]]],
  ['M14 rezultatul nevalidat la salvare', [["  IF v_rau IS NOT NULL THEN RAISE EXCEPTION 'sud: rezultatul impartirii are alta forma (%)', v_rau USING ERRCODE = '22023'; END IF;\n", '']]],
]
for (const [nume, inl] of MUTANTI) {
  let ab
  try { ab = await comport(FARA_POST(aplica(MIG, inl))) } catch (e) { ab = ['excepție: ' + e.message] }
  ok(ab.length > 0 && !/^aplicare: |^excepție: /.test(ab[0]), `${nume} pică comportamental (${(ab[0] || 'NU a picat').slice(0, 160)})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [nume, inl, re] of [
  ['S1 politica USING true', [["  USING ((SELECT public.fn_sud_drept_buletine(proiect_id)));", '  USING (true);']], /politicile sud_impartiri/],
  ['S2 INSERT pentru authenticated', [["GRANT SELECT ON public.sud_impartiri TO authenticated, service_role;", "GRANT SELECT, INSERT ON public.sud_impartiri TO authenticated, service_role;"]], /drepturile tabelelor sud_/],
  ['S3 secvența cu USAGE pentru authenticated', [['-- ─────────── postcondiții ───────────', 'GRANT USAGE ON SEQUENCE public.sud_impartiri_id_seq TO authenticated;\n-- ─────────── postcondiții ───────────']], /secventele sud_/],
  ['S4 validatorul DEFINER', [["LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$\nDECLARE x jsonb;", "LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$\nDECLARE x jsonb;"]], /functiile fn_sud_: fn_sud_impartire_valida/],
  ['S5 EXECUTE pentru anon', [['-- ─────────── postcondiții ───────────', 'GRANT EXECUTE ON FUNCTION public.fn_sud_impartire_rezerva(uuid, text, text, integer, text) TO anon;\n-- ─────────── postcondiții ───────────']], /functiile fn_sud_: fn_sud_impartire_rezerva/],
  ['S6 o funcție fn_sud_ în plus', [['-- ─────────── postcondiții ───────────', 'CREATE FUNCTION public.fn_sud_zz() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT 1 $f$;\nREVOKE ALL ON FUNCTION public.fn_sud_zz() FROM PUBLIC, anon, service_role;\nGRANT EXECUTE ON FUNCTION public.fn_sud_zz() TO authenticated;\n-- ─────────── postcondiții ───────────']], /numarul functiilor fn_sud_/],
  ['S7 o politică în plus', [['-- ─────────── postcondiții ───────────', 'CREATE POLICY sud_impartiri_zz ON public.sud_impartiri FOR SELECT TO authenticated USING (true);\n-- ─────────── postcondiții ───────────']], /politicile sud_impartiri/],
  ['S8 un trigger pe tabelul nou', [['-- ─────────── postcondiții ───────────', 'CREATE FUNCTION public.zz_trg() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$;\nCREATE TRIGGER zz BEFORE INSERT ON public.sud_impartiri FOR EACH ROW EXECUTE FUNCTION public.zz_trg();\n-- ─────────── postcondiții ───────────']], /sud_impartiri \(proprietar, trigger-e, constrangeri\)/],
  ['S9 corpul salvării schimbat (fără validare)', [["  IF v_rau IS NOT NULL THEN RAISE EXCEPTION 'sud: rezultatul impartirii are alta forma (%)', v_rau USING ERRCODE = '22023'; END IF;\n", '']], /functiile noi nu au corpurile/],
  ['S10 un tabel sud_ în plus', [['-- ─────────── postcondiții ───────────', 'CREATE TABLE public.sud_zz (id int);\nALTER TABLE public.sud_zz ENABLE ROW LEVEL SECURITY;\nREVOKE ALL ON public.sud_zz FROM PUBLIC, anon, authenticated, service_role;\nGRANT SELECT ON public.sud_zz TO authenticated, service_role;\n-- ─────────── postcondiții ───────────']], /numarul tabelelor sud_/],
]) {
  const db = await bazaNoua()
  const s = await stare(db)
  let r
  try { r = await livreaza(db, aplica(MIG, inl)) } catch (e) { r = { ok: false, eroare: 'mutant inaplicabil: ' + e.message } }
  ok(!r.ok && re.test(r.eroare) && !/mutant inaplicabil/.test(r.eroare) && JSON.stringify(await stare(db)) === JSON.stringify(s), `${nume}: refuzat (${(r.eroare || 'APLICAT').slice(0, 130)})`)
  await db.close()
}
console.log('   pe gărzile migrării și ale revenirii (același scenariu, alt rezultat)')
const rezultat = async (scenariu, text) => {
  const db = await bazaNoua()
  try { const r = await scenariu(db, text); return `${r.ok ? 'APLICAT' : 'REFUZ ' + r.eroare} | ${JSON.stringify(await stare(db))}` } finally { await db.close() }
}
const SCEN = {
  dreptDeriva: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_drept_buletine(p_proiect bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`); return livreaza(db, FARA_POST(t)) },
  lantDeriva: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_executie_acces_nerestrans() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`); return livreaza(db, FARA_POST(t)) },
  sudInPlus: async (db, t) => { await db.exec('CREATE TABLE public.sud_zz (id int)'); return livreaza(db, FARA_POST(t)) },
  revRand: async (db, t) => { await livreaza(db, MIG); await rezerva(db, 'MPA', 1, CALE(1), SHA(1)); return revino(db, t) },
  revCorp: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_impartire_salveaza(p_cheie uuid, p_rezultat jsonb, p_cost_usd numeric, p_cost_cunoscut boolean, p_eroare text) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ BEGIN RETURN 1; END $f$`); return revino(db, t) },
  revVedere: async (db, t) => { await livreaza(db, MIG); await db.exec('CREATE VIEW public.v_zz AS SELECT id FROM public.sud_impartiri'); return revino(db, t) },
}
const aDb = md5(corp(MIG21, 'CREATE FUNCTION public.fn_sud_drept_buletine('))
const aSalv = md5(corp(MIG, 'CREATE FUNCTION public.fn_sud_impartire_salveaza('))
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără amprenta lui fn_sud_drept_buletine', 'mig', [[`          ('public.fn_sud_drept_buletine(bigint)', '${aDb}', 'sql', true, 's', true),\n`, '']], 'dreptDeriva'],
  ['P2 migrare: fără lanțul tranzitiv al dreptului', 'mig', [["          ('public.fn_executie_acces_nerestrans()', 'b863c5324684dbf4eb9af81474fbc4e1', true, true, 'boolean'),\n", '']], 'lantDeriva'],
  ['P3 migrare: fără numărarea tabelelor sud_ (LIKE)', 'mig', [["     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'sud\\_%') <> 12\n     OR v_f <> 27", "     OR v_f <> 27"]], 'sudInPlus'],
  ['R1 revenire: fără refuzul „are rânduri”', 'rev', [["  IF v_n > 0 THEN RAISE EXCEPTION '20270128a revenire: exista % cereri", "  IF false THEN RAISE EXCEPTION '20270128a revenire: exista % cereri"]], 'revRand'],
  ['R2 revenire: fără amprenta corpului salvării', 'rev', [[`,\n          ('public.fn_sud_impartire_salveaza(uuid, jsonb, numeric, boolean, text)', '${aSalv}')) a(semnatura, amprenta)`, ') a(semnatura, amprenta)']], 'revCorp'],
  // (garda vederilor din revenire nu are mutant „APLICAT”: fără ea, DROP TABLE fără CASCADE refuză oricum — plasa a doua; refuzul e în secțiunea 4)
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro) && /^APLICAT/.test(rm), `${nume} prins: original «${ro.slice(0, 110)}» / mutant «${rm.slice(0, 90)}»`)
}

console.log(`\n${nrOk} verificări OK, ${esec} NU`)
console.log(esec ? `EȘEC: ${esec} verificări picate` : 'TOATE VERIFICĂRILE AU TRECUT')
process.exit(esec ? 1 : 0)
