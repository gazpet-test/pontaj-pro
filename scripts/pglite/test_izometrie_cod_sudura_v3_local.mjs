// Proba LOCALĂ a migrării 20270124a (normalizatorul codului de sudură v3: seriile SA / SW / SR în sufix ca „#S?”, BIS / NOU) pe PGlite — NU atinge
// nicio bază reală. Baza = „producția din 01.12.2026”: scheletele 20270114a + 20270115b + 20270116a + 20270121a + 20270124a (+ blocul 20260930h
//   verbatim din scheletul 20270122a), seed-ul sintetic, apoi 20270114a, 20270115b, 20270116a, 20270120a, 20270121a (plafonul extins) și 20270122a
//   (plafonul 5000) livrate ca runnerul (marcajele, pasul L15 v2 real). 20270124a se livrează la fel; revenirea cu 2000.
// 0. validatorul runnerului, fișiere LF fără BOM, detectorul porților, amprentele md5 calculate din texte (v2 din 20270120a, fn_sud_tronson_nr din
//    20270114a, v3 din migrare), corpul din revenire = textul 20270120a (verbatim), ordinea LOCK → verificări pe date.
// 1. refuzurile migrării (marcaj, plafon, L15, porți roșii, normalizatorul v1 / derivat / cu alte atribute, fn_sud_tronson_nr derivată, obiecte în plus,
//    date decalate față de v2, reaplicare, fără 20270121a / fn_sud_drept_buletine derivată) — nimic schimbat; fără 20270122a (independentă) se aplică.
// 2. livrarea L15 v2: manifestul generat = lista revizuită supabase/tests/20270124a_izometrie_cod_sudura_v3.l15.obiecte.tsv (--scrie-obiecte o rescrie);
//    GLOBAL greșit / manifest incomplet = refuz; livrarea aprobată + garda finală; dry-run-ul de pe clonă rulează aici și nu lasă nimic.
// 3. COMPORTAMENT = dry-run-ul (valorile scrise de mână acolo) + verificările de aici: RE-NORMALIZAREA rândurilor 'nepotrivit' scrise ÎNAINTE de migrare
//    (SA1 → T12S1#SA, BIS, TD, alt tronson cu serie), rândurile 'ok' neatinse (octet cu octet), confirmarea nouă, paritatea cu cazuri_cod_sql.json,
//    eliminarea (SA1 ≠ S1), coordonatele (fn_sud_coord_incarca cu SA1 și S1 în același fișier), anon.
// 4. revenirea: aplicare → revenire → reaplicare (starea exactă, cu datele); refuzurile ei (chei v3 în rânduri / eliminate / coordonate, corp schimbat,
//    obiect în plus, porți) — nimic schimbat; rândurile 'nepotrivit' cu motive v3 revin la ieșirea v2.
// 5. MUTANȚI: comportamentali (postcondițiile scoase: dry-run-ul / verificările îi prind), structurali (postcondițiile prind), pe gărzi (P / R).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): npm install --no-save @electric-sql/pglite && node scripts/pglite/test_izometrie_cod_sudura_v3_local.mjs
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
const TMP = mkdtempSync(join(tmpdir(), 'ndtv3_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270124a_izometrie_cod_sudura_v3', NUME_REV = NUME + '_ROLLBACK'
const NUME14 = '20270114a_izometrie_buletine_ndt', NUME15 = '20270115b_izometrie_ndt_citiri', NUME16 = '20270116a_izometrie_coordonate_clase_subcontr'
const NUME20 = '20270120a_izometrie_ndt_remediere', NUME21 = '20270121a_izometrie_ndt_drept_ctc', NUME22 = '20270122a_ctc_carte_schelet'
const F_SCHELET24 = `supabase/tests/20270124a_izometrie_cod_sudura_v3_schelet.sql`
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
const F_DRY = `supabase/tests/${NUME}_dryrun.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`
const F_FIXTURI = 'scripts/pglite/fixturi/executie_constrangeri_productie.sql', F_CAZURI = 'scripts/ctc/ndt_import/cazuri_cod_sql.json'
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? readFileSync(process.argv[i + 1], 'utf8').replace(/\r/g, '') : null }
const MIG = arg('--mig') ?? citeste(F_MIG), REV = arg('--rev') ?? citeste(F_REV), DRY = citeste(F_DRY)
const MIG14 = citeste(`supabase/migrations/${NUME14}.sql`), SCHELET14 = citeste(`supabase/tests/${NUME14}_schelet.sql`)
const MIG15 = citeste(`supabase/migrations/${NUME15}.sql`), SCHELET15 = citeste(`supabase/tests/${NUME15}_schelet.sql`)
const MIG16 = citeste(`supabase/migrations/${NUME16}.sql`), SCHELET16 = citeste(`supabase/tests/${NUME16}_schelet.sql`)
const MIG20 = citeste(`supabase/migrations/${NUME20}.sql`)
// producția din 01.12.2026: + 20270121a (CTC S2b, cu scheletul ei) și 20270122a (CTC S0a; blocul 20260930h VERBATIM dintre marcajele scheletului ei)
const MIG21 = citeste(`supabase/migrations/${NUME21}.sql`), SCHELET21 = citeste(`supabase/tests/${NUME21}_schelet.sql`)
const MIG22 = citeste(`supabase/migrations/${NUME22}.sql`), SCHELET24 = citeste(F_SCHELET24)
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

// ── conturile (sintetice) și datele: aceleași ca proba 20270120a ──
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
// baza = producția din 01.12.2026: 20270114a + 20270115b + 20270116a + 20270120a + 20270121a + 20270122a, livrate ca runnerul (20270122a cu plafonul 5000);
// { fara20: true } = fără 20270120a (și fără 21a / 22a, care o cer); { fara21: true } = fără 20270121a (și fără 22a, care o cere); { fara22: true } = fără 20270122a
async function bazaNoua({ fara20 = false, fara21 = fara20, fara22 = fara21 } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET14)
  await db.exec(SCHELET15)
  await db.exec(SCHELET16)
  await db.exec(SCHELET21)
  await db.exec(SCHELET24)
  await db.exec(BLOC_0930H)
  await db.exec(SEED)
  for (const [t, n, plafon] of [[MIG14, NUME14], [MIG15, NUME15], [MIG16, NUME16], ...(fara20 ? [] : [[MIG20, NUME20]]), ...(fara21 ? [] : [[MIG21, NUME21]]),
    ...(fara22 ? [] : [[MIG22, NUME22, PLAFON_22]])]) {
    const a = await livreaza(db, t, { nume: n, ...(plafon ? { plafon } : {}) })
    if (!a.ok) throw new Error(`${n} nu se aplică pe baza probei: ` + a.eroare)
  }
  return db
}

// starea obiectelor (pentru „nimic schimbat” / „starea exactă”): relațiile public + storage, funcțiile (corp, ACL, DEFINER, volatilitate), constrângerile,
// coloanele, politicile, ștampilele porților, rândurile sud_ (număr + conținut)
const TABELE = ['sud_metode_proiect', 'sud_buletine', 'sud_buletin_randuri', 'sud_suduri_eliminate', 'sud_export_deblocari', 'sud_exporturi', 'sud_citiri',
  'sud_coordonate_incarcari', 'sud_coordonate', 'sud_clase_surse', 'sud_clase_interval', 'sud_pachete_subcontractor']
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

// ── un buletin confirmat ÎNAINTE de migrare (normalizatorul v2): coduri pe care v2 le lasă 'format' și v3 le citește, plus rânduri 'ok' de control ──
const INAINTE = [R('GAZPET TR12 S1', 'respins', '2026-10-01'), R('GAZPET TR12 SA1'), R('T12SSR20R2'), R('T12S191BIS'), R('TD12SW5'), R('GAZPET TR13 SA5', 'respins'),
  R('T12SA1#SA'), R('T12S5/AR3'), R('T12S88?1'), R('T12S5SA')]
async function seedInainte(db, nume = 'f1', numar = 'F-1') {
  let r = await urca(db, 'MPA', `${PA}/${TA12}/${nume}.pdf`); if (r.code) throw new Error('urcare: ' + r.message)
  r = await incarca(db, 'MPA', numar, `${PA}/${TA12}/${nume}.pdf`, sha(nume)); if (r.code) throw new Error('incarca: ' + r.message)
  const id = Number(r.rows[0].id)
  r = await confirma(db, 'MPA', id, INAINTE); if (r.code) throw new Error('confirma: ' + r.message)
  return id
}
// (null → '' în join) — valorile scrise de mână din decizie (L25), nu din funcția testată
const ASTEPTAT_V2 = 'GAZPET TR12 S1:ok::T12S1:1::false:0 | GAZPET TR12 SA1:nepotrivit:format::::false:0 | T12SSR20R2:nepotrivit:format::::false:0 | '
  + 'T12S191BIS:nepotrivit:format::::false:0 | TD12SW5:nepotrivit:format::::false:0 | GAZPET TR13 SA5:nepotrivit:format::::false:0 | '
  + 'T12SA1#SA:nepotrivit:format::::false:0 | T12S5/AR3:ok::T12S5/A:5:/A:true:3 | T12S88?1:nepotrivit:format::::false:0 | T12S5SA:ok::T12S5SA:5:SA:false:0'
const ASTEPTAT_V3 = 'GAZPET TR12 S1:ok::T12S1:1::false:0 | GAZPET TR12 SA1:ok::T12S1#SA:1:#SA:false:0 | T12SSR20R2:ok::T12S20#SR:20:#SR:true:2 | '
  + 'T12S191BIS:ok::T12S191BIS:191:BIS:false:0 | TD12SW5:nepotrivit:prefix_td_neclar::::false:0 | GAZPET TR13 SA5:nepotrivit:alt_tronson:::#SA:false:0 | '
  + 'T12SA1#SA:nepotrivit:serie_ambigua::::false:0 | T12S5/AR3:ok::T12S5/A:5:/A:true:3 | T12S88?1:nepotrivit:format::::false:0 | T12S5SA:ok::T12S5SA:5:SA:false:0'
// rândurile 'ok' de dinainte (S1, /AR3, 5SA) rămân OCTET CU OCTET (cheia lor nu se schimbă)
const randuriOk = async (db, id) => JSON.stringify(await q(db, `SELECT to_jsonb(r) AS j FROM public.sud_buletin_randuri r WHERE buletin_id = $1 AND stare_cod = 'ok' AND sufix NOT LIKE '#%' AND sufix NOT IN ('BIS', 'NOU') ORDER BY id`, [id]))
// marcajul de eliminare + o încărcare de coordonate scrise ÎNAINTE (cu v2): cheile lor trebuie să rămână aceleași sub v3
async function seedAlteTabele(db) {
  const e = await elimina(db, 'MPA', 'T12S2', 'cupon', ['T12S2A']); if (e.code) throw new Error('elimina: ' + e.message)
  const c = await coordIncarca(db, 'MPA', 'c0', [crand(1, 'T12S1'), crand(2, 'T12S5/A')]); if (c.code) throw new Error('coord: ' + c.message)
  // confirmată (o singură încărcare „ciornă” e permisă pe tronson; verificările încarcă alta)
  const k = await ca(db, 'MPA', `SELECT public.fn_sud_coord_confirma($1::bigint, 1, $2::text[]) AS r`, [Number(c.rows[0].id), '{}'], { commit: true }); if (k.code) throw new Error('coord confirma: ' + k.message)
}

// ── verificările de comportament (în plus față de dry-run): lista abaterilor (goală = bine); așteptatul scris de mână (L25) ──
async function verifica(db, idInainte, okInainte) {
  const ab = []
  const asteapta = (cond, msg, r) => { if (!cond) ab.push(msg + (r === undefined ? '' : ': ' + JSON.stringify(r).slice(0, 300))) }
  try {
    // 1. re-normalizarea: rândurile scrise ÎNAINTE (v2: 'format') au acum coloanele derivate ale lui v3; rândurile 'ok' neatinse
    if (idInainte) {
      const r = rez(await randuri(db, idInainte))
      asteapta(r === ASTEPTAT_V3, 're-normalizare: SA1 → T12S1#SA, SSR20R2 → T12S20#SR rem. 2, S191BIS, TD / serie ambiguă / alt tronson cu motiv, S1 / /AR3 / 5SA neschimbate', r)
      asteapta(await randuriOk(db, idInainte) === okInainte, 'rândurile ok de dinainte (S1, S5/AR3, S5SA) sunt identice octet cu octet')
    }
    // 2. confirmarea nouă scrie aceleași rânduri; S1 și SA1 = chei diferite; cheia = T + tronson_nr + S + nr + sufix (cum o refac consumatorii)
    let r = await urca(db, 'MPA', `${PA}/${TA12}/n1.pdf`); asteapta(!r.code, 'MPA urcă n1', r)
    r = await incarca(db, 'MPA', 'N-1', `${PA}/${TA12}/n1.pdf`, sha('n1')); asteapta(!r.code, 'MPA încarcă N-1', r)
    const b1 = Number(r.rows?.[0]?.id)
    r = await confirma(db, 'MPA', b1, INAINTE); asteapta(r.rows?.[0]?.n === INAINTE.length, `MPA confirmă ${INAINTE.length} rânduri`, r)
    const rr = rez(await randuri(db, b1))
    asteapta(rr === ASTEPTAT_V3, 'confirmarea sub v3 = aceleași rânduri ca re-normalizarea', rr)
    r = await q(db, `SELECT count(*)::int AS n FROM public.sud_buletin_randuri WHERE buletin_id = $1 AND stare_cod = 'ok' AND cheie IS DISTINCT FROM 'T' || tronson_nr || 'S' || nr || sufix`, [b1])
    asteapta(r[0].n === 0, 'cheia fiecărui rând ok = T + tronson_nr + S + nr + sufix', r)
    // 3. paritatea cu cazurile replicilor (Python / JS): ieșirea SQL = „asteptat” din cazuri_cod_sql.json. De la v3.1 (20270125a) tabelul comun e
    //    ieșirea v3.1, care diferă de v3 DOAR pe codurile cu „TD” / „@” (traversarea de drum); acolo v3 refuză (TD…: prefix_td_neclar / format).
    //    De la v3.2 (20270132a) tabelul e ieșirea v3.2: în plus codurile cu „/” urmat de cifră sau la capăt (sudura suplimentară „/k”), refuzate de v3
    let dif = 0, nV3 = 0, nTd = 0
    for (const c of CAZURI.cazuri) {
      const s = (await q(db, 'SELECT public.fn_sud_cod_normalizeaza($1, $2::int) AS n', [c.in, c.tronson]))[0].n
      // (v3.2 r3: și orice cod pe care v3.2 îl refuză cu un motiv „/k” — ex. „SW65/ſſſ2” = suplimentara_format —, după ieșirea v3.2 din tabel)
      if (/TD|@|\/\s*(?:[0-9]|$)/.test(String(c.in ?? '').toUpperCase()) || /^suplimentara_/.test(c.asteptat?.motiv ?? '')) {
        nTd++
        if (s.stare !== 'nepotrivit' || !['prefix_td_neclar', 'format', 'serie_ambigua', 'remediere_ambigua', 'fara_tronson'].includes(s.motiv)) { dif++; ab.push(`v3 pe un cod TD / @ ${JSON.stringify(c.in)}: ${JSON.stringify(s)}`) }
        continue
      }
      nV3++
      if (JSON.stringify(sort(s)) !== JSON.stringify(sort(c.asteptat))) { dif++; if (dif <= 3) ab.push(`paritate ${JSON.stringify(c.in)}/${c.tronson}: SQL ${JSON.stringify(s)} ≠ ${JSON.stringify(c.asteptat)}`) }
    }
    asteapta(dif === 0 && nV3 >= 130 && nTd > 0 && ['SA', 'SW', 'SR'].every(x => CAZURI.cazuri.some(c => c.asteptat?.serie === x)) && CAZURI.cazuri.some(c => c.asteptat?.inlocuieste),
      `paritatea cu cazuri_cod_sql.json (${nV3} cazuri fără TD / @ = v3; ${nTd} cu TD / @ refuzate de v3)`, dif)
    // 4. eliminarea: SA1 și S1 sunt marcaje diferite; codul remediat și cel TD refuzate; BIS ca înlocuitoare
    r = await elimina(db, 'MPA', 'T12SA1R', 'x', null, {}); asteapta(r.code === '22023', 'eliminarea cu SA1R = 22023', r)
    r = await elimina(db, 'MPA', 'TD12SW5', 'x', null, {}); asteapta(r.code === '22023', 'eliminarea cu TD12SW5 = 22023', r)
    r = await elimina(db, 'MPA', 'T12SA1', 'cupon SA1'); asteapta(!r.code, 'eliminarea SA1', r)
    const eSa = Number(r.rows?.[0]?.id)
    r = await elimina(db, 'MPA', 'T12S1', 'cupon S1'); asteapta(!r.code, 'eliminarea S1 separat de SA1 (fără 23505)', r)
    r = await elimina(db, 'MPA', 'T12 SA 1', 'iar', null, {}); asteapta(r.code === '23505', 'SA1 a doua oară = 23505', r)
    r = await elimina(db, 'MPA', 'T12S191', 'taiata pentru proba', ['T12S191BIS']); asteapta(!r.code, 'eliminarea S191 cu înlocuitoarea S191BIS', r)
    const eBis = Number(r.rows?.[0]?.id)
    r = await q(db, `SELECT id, cheie, inlocuita_de FROM public.sud_suduri_eliminate WHERE id IN ($1, $2) ORDER BY id`, [eSa, eBis])
    asteapta(JSON.stringify(r.map(x => [x.cheie, x.inlocuita_de])) === '[["T12S1#SA",[]],["T12S191",["T12S191BIS"]]]', 'cheile marcajelor: T12S1#SA; T12S191 înlocuită de T12S191BIS', r)
    // 5. coordonatele: SA1 și S1 în același fișier = două chei (fără „dublură”), CHECK-ul ^T[0-9]+S[0-9]+ trece, confirmarea le recalculează la fel
    r = await coordIncarca(db, 'MPA', 'c1', [crand(1, 'T12S1'), crand(2, 'T12SA1'), crand(3, 'T12S191BIS'), crand(4, 'T12SSR20')]); asteapta(!r.code, 'coordonatele cu S1 / SA1 / S191BIS / SSR20 se încarcă', r)
    const inc = Number(r.rows?.[0]?.id)
    r = await q(db, `SELECT string_agg(cheie, ',' ORDER BY linie) AS c FROM public.sud_coordonate WHERE incarcare_id = $1`, [inc])
    asteapta(r[0]?.c === 'T12S1,T12S1#SA,T12S191BIS,T12S20#SR', 'cheile coordonatelor', r)
    r = await ca(db, 'MPA', `SELECT public.fn_sud_coord_confirma($1::bigint, 1, $2::text[]) AS r`, [inc, '{}'], { commit: true }); asteapta(!r.code, 'confirmarea coordonatelor (cheile recalculate = cele de la încărcare)', r)
    // 6. clientul: anon fără EXECUTE pe normalizator
    r = await ca(db, null, `SELECT public.fn_sud_cod_normalizeaza('T1SA1', 1)`, [], { rol: 'anon' }); asteapta(r.code === '42501', 'anon: fără EXECUTE pe normalizator', r)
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
  const blocuri = note.filter(n => /^DRY 20270124a \S+ ok/.test(n))
  const ramas = JSON.stringify(await stare(db)) !== JSON.stringify(s0)
  return { ok: !eroare && note.includes('DRY 20270124a TOTUL OK') && blocuri.length >= 7 && !ramas, eroare, blocuri: blocuri.length, ramas }
}

const faraComentarii = t => t.replace(/--[^\n]*/g, '')
const corp = (t, cap) => { const i = t.indexOf(cap); if (i < 0 || t.indexOf(cap, i + 1) >= 0) return null; const a = t.indexOf('AS $f$', i) + 6; return t.slice(a, t.indexOf('$f$', a)) }
const defin = (t, cap) => { const i = t.indexOf(cap); return t.slice(i, t.indexOf('END $f$;', i) + 8) }
const CAP_NORM = 'CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza('
console.log('0. validatorul runnerului, forma fișierelor, detectorul porților, amprentele md5 calculate din texte')
const aV2 = md5(corp(MIG20, CAP_NORM)), aV3 = md5(corp(MIG, CAP_NORM)), aTr = md5(corp(MIG14, 'CREATE FUNCTION public.fn_sud_tronson_nr('))
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE), '--plafon-extins')
  ok(PLAFON_LIVRARE === 15000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_LIVRARE} + --plafon-extins: ${vm.out}`)
  const vx = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vx.ok && /PLAFON_EXTINS_DIFERIT/.test(vx.out), 'migrarea fără --plafon-extins = refuz PLAFON_EXTINS_DIFERIT: ' + vx.out.split('\n')[0].slice(0, 120))
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vr2 = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
  ok(!vr2.ok && /PLAFON_DIFERIT/.test(vr2.out), 'revenirea cu runnerul la 15000 = refuz: ' + vr2.out.split('\n')[0].slice(0, 120))
  for (const f of [F_MIG, F_REV, F_DRY, F_OBIECTE, F_SCHELET24, 'scripts/pglite/test_izometrie_cod_sudura_v3_local.mjs']) {
    const brut = existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), 'utf8') : '\r'
    ok(brut.charCodeAt(0) !== 0xFEFF && !/\r/.test(brut), `${f}: există, fără BOM, LF`)
  }
  ok(/^-- Version 20270124120000\. NEAPLICAT\./.test(MIG), 'versiunea migrării: 20270124120000')
  let det
  try { det = { cod: 0, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { cod: e.status, out: String(e.stdout || '') + String(e.stderr || '') } }
  const linieDet = f => (det.out.split('\n').find(l => l.includes(f)) || 'LIPSA').trim()
  ok(det.cod === 0 && /^OK /.test(linieDet(`migrations/${NUME}.sql`)) && /^OK /.test(linieDet(`revenire/${NUME_REV}.sql`)),
    `detectorul porților: cod ${det.cod}; ${linieDet(`migrations/${NUME}.sql`).slice(0, 110)}; ${linieDet(`revenire/${NUME_REV}.sql`).slice(0, 110)}`)
  // amprentele calculate din texte: v2 (20270120a) în preflight-ul migrării + postcondiția revenirii; v3 în postcondiția migrării + preflight-ul revenirii;
  // fn_sud_tronson_nr (20270114a) în preflight-ul migrării + al revenirii — fiecare EXACT o dată pe fișier
  const MIGc = faraComentarii(MIG), REVc = faraComentarii(REV)
  const o = (t, a) => t.split(a).length - 1
  ok(aV2 === '0e6d9be4ce3ad2a7be23c0860e5d3e3d' && o(MIGc, aV2) === 1 && o(MIGc, aV3) === 1 && o(MIGc, aTr) === 1 && o(REVc, aV2) === 1 && o(REVc, aV3) === 1 && o(REVc, aTr) === 1,
    `amprentele: v2 ${aV2.slice(0, 8)} (= 20270120a), v3 ${aV3.slice(0, 8)}, fn_sud_tronson_nr ${aTr.slice(0, 8)} — o dată în migrare și o dată în revenire fiecare`)
  // corpul din revenire = textul 20270120a (verbatim), între marcaje
  const blocRev = REV.slice(REV.indexOf('-- CORP_20270120A_INCEPUT\n') + '-- CORP_20270120A_INCEPUT\n'.length, REV.indexOf('\n-- CORP_20270120A_SFARSIT'))
  ok(blocRev === defin(MIG20, CAP_NORM), 'corpul din revenire = textul 20270120a (verbatim)')
  // starea cerută: 12 tabele sud_ (lista explicită + LIKE), EXACT 27 funcții fn_sud_ (26 + fn_sud_drept_buletine 20270121a, cu amprenta livrată), bucket-ul izo-sud-doc
  const aDb = md5(corp(MIG21, 'CREATE FUNCTION public.fn_sud_drept_buletine('))
  ok(/'sud_coordonate_incarcari', 'sud_coordonate', 'sud_clase_surse', 'sud_clase_interval', 'sud_pachete_subcontractor'\)\) <> 12/.test(MIGc)
    && /OR v_f <> 27\n/.test(MIGc) && /izo-sud-doc/.test(MIGc) && /OR v_f <> 27 OR to_regprocedure\('public\.fn_sud_drept_buletine\(bigint\)'\) IS NULL/.test(REVc)
    && aDb === '8c722a84c21eef3321683e8c42df2899' && o(MIGc, aDb) === 1 && o(faraComentarii(MIG22), aDb) === 1,
  `starea cerută: 12 tabele sud_ (listă + LIKE), 27 funcții fn_sud_ = 26 + fn_sud_drept_buletine (amprenta ${aDb.slice(0, 8)} calculată din 20270121a = constanta 20270122a), bucket-ul izo-sud-doc`)
  // 20270122a nu are obiecte numărate aici (sud_ / fn_sud_ / izo_): toate obiectele create de ea sunt ctc_* / fn_ctc_* / trg_ctc_* / v_ctc_*
  const create22 = [...faraComentarii(MIG22).matchAll(/CREATE (?:OR REPLACE )?(?:FUNCTION|TABLE|VIEW|TRIGGER|POLICY|UNIQUE INDEX|INDEX) (?:public\.)?([a-z_0-9]+)/g)].map(m => m[1])
  ok(create22.length > 30 && create22.every(n => /^(fn_ctc_|ctc_|trg_ctc_|v_ctc_)/.test(n)), `20270122a creează doar ctc_* / fn_ctc_* / trg_ctc_* / v_ctc_* (${create22.length} obiecte; nimic sud_ / fn_sud_ / izo_)`)
  // L01 / L06 / L14: în migrare LOCK ACCESS EXCLUSIVE NOWAIT ÎNAINTEA verificării pe date (după structură), în $pre$; postcondiția îl recitește;
  // în revenire lock-urile (în ordinea din antet) ÎNAINTEA numărării cheilor v3
  const iL = MIGc.indexOf('LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;'), iD = MIGc.indexOf('nu corespund normalizatorului v2')
  ok(MIGc.split('LOCK TABLE ').length === 2 && iL > MIGc.indexOf('coloanele citite de re-normalizare lipsesc') && iL < iD && iD < MIGc.indexOf('END $pre$;')
    && MIGc.indexOf("l.mode = 'AccessExclusiveLock' AND l.granted") > MIGc.indexOf('DO $post$'),
  'migrarea: structura → LOCK ACCESS EXCLUSIVE NOWAIT → verificarea pe date, în $pre$; postcondiția cere lock-ul încă ținut')
  const iR1 = REVc.indexOf('LOCK TABLE public.sud_buletin_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;'), iR2 = REVc.indexOf('LOCK TABLE public.sud_suduri_eliminate, public.sud_coordonate IN SHARE MODE NOWAIT;')
  const iR3 = REVc.indexOf('LOCK TABLE public.izo_suduri IN SHARE MODE NOWAIT;'), iRn = REVc.indexOf('SELECT count(*) INTO v_n FROM public.sud_buletin_randuri')
  ok(iR1 > REVc.indexOf('starea nu e cea pusa de migrare') && iR1 < iR2 && iR2 < iR3 && iR3 < iRn && iRn < REVc.indexOf('END $pre$;'),
    'revenirea: verificarea stării → LOCK-uri NOWAIT (sud_buletin_randuri → eliminate / coordonate → izo_suduri) → numărarea cheilor v3, în $pre$ (L14 / L06)')
  // regula replicilor: aceleași motive noi în Python și JS ca în SQL (de la v3.1, 20270125a, replicile urmează v3.1: „prefix_td_neclar” nu mai e
  // produs — TD e traversarea de drum —, restul regulilor v3 rămân; proba lor: scripts/pglite/test_izometrie_cod_sudura_v31_local.mjs)
  const py = citeste('scripts/ctc/ndt_import/cod_sudura.py'), js = citeste('src/lib/izoNdt.js')
  ok(['serie_ambigua', 'inlocuieste', '#S([AWR])'].every(x => py.includes(x) && js.includes(x) && MIG.includes(x)) && MIG.includes('prefix_td_neclar'),
    'replicile Python / JS au aceleași motive noi, câmpul inlocuieste și marcajul seriei „#S([AWR])” ca SQL-ul')
}

console.log('1. refuzurile migrării (pe bază nouă, nimic schimbat)')
for (const [eticheta, opt, motiv, pregatire] of [
  ['fără marcajul runnerului', { marcaj: false }, /garda start invalida/],
  ['marcajul altei migrări', { nume: NUME20 }, /garda start invalida/],
  ['fără plafonul tranzacției', { plafon: null, marcajPlafon: null }, /PLAFON_TRANZACTIE lipsa/],
  ['cu plafonul 5000', { plafon: 5000, marcajPlafon: 5000 }, /PLAFON_TRANZACTIE lipsa/],
  ['fără pasul „înainte” L15 v2', { ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  ['porțile Izometrie roșii', {}, /portile Izometrie nu sunt verzi inainte: \{e4b\}/, `CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT '{e4b}'::text[] $f$`],
  ['normalizatorul cu alt corp (derivă)', {}, /normalizatorul nu e v2/, `CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN '{}'::jsonb; END $f$`],
  ['normalizatorul SECURITY DEFINER', {}, /normalizatorul nu e v2/, 'ALTER FUNCTION public.fn_sud_cod_normalizeaza(text, integer) SECURITY DEFINER'],
  ['normalizatorul STABLE', {}, /normalizatorul nu e v2/, 'ALTER FUNCTION public.fn_sud_cod_normalizeaza(text, integer) STABLE'],
  ['normalizatorul cu EXECUTE pentru anon', {}, /normalizatorul nu e v2/, 'GRANT EXECUTE ON FUNCTION public.fn_sud_cod_normalizeaza(text, integer) TO anon'],
  ['normalizatorul fără EXECUTE pentru authenticated', {}, /normalizatorul nu e v2/, 'REVOKE EXECUTE ON FUNCTION public.fn_sud_cod_normalizeaza(text, integer) FROM authenticated'],
  ['fn_sud_tronson_nr cu alt corp', {}, /fn_sud_tronson_nr nu e cea din 20270114a/, `CREATE OR REPLACE FUNCTION public.fn_sud_tronson_nr(p_cod text) RETURNS integer LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN 12; END $f$`],
  ['un CHECK în plus pe sud_buletin_randuri', {}, /CHECK-urile sud_buletin_randuri nu sunt cele din 20270120a/, 'ALTER TABLE public.sud_buletin_randuri ADD CONSTRAINT sud_buletin_randuri_zz_ck CHECK (ordine > 0)'],
  ['coloana sufix lipsă', {}, /coloanele citite de re-normalizare/, 'ALTER TABLE public.sud_buletin_randuri DROP COLUMN sufix'],
  ['bucket-ul izo-sud-doc lipsă', {}, /starea 20270114a \+ 20270115b \+ 20270116a \+ 20270120a \+ 20270121a lipseste/, `SELECT set_config('storage.allow_delete_query', 'true', false); DELETE FROM storage.buckets WHERE id = 'izo-sud-doc'; SELECT set_config('storage.allow_delete_query', 'false', false)`],
  ['un tabel sud_ în plus', {}, /lipseste sau are obiecte sud_ in plus/, 'CREATE TABLE public.sud_zz (id int)'],
  ['o funcție fn_sud_ în plus (a 28-a)', {}, /lipseste sau are obiecte sud_ in plus/, `CREATE FUNCTION public.fn_sud_x() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$`],
  ['fn_sud_drept_buletine scoasă + altă funcție fn_sud_ în locul ei (tot 27)', {}, /lipseste sau are obiecte sud_ in plus/, `DROP FUNCTION public.fn_sud_drept_buletine(bigint) CASCADE; CREATE FUNCTION public.fn_sud_x() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$`],
  ['fn_sud_drept_buletine cu alt corp (derivă față de 20270121a)', {}, /20270121a \(fn_sud_drept_buletine \+ ctc_responsabili\) lipseste sau nu are amprenta/,
    `CREATE OR REPLACE FUNCTION public.fn_sud_drept_buletine(p_proiect bigint) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT true $f$`],
  ['fn_sud_drept_buletine SECURITY INVOKER', {}, /20270121a \(fn_sud_drept_buletine \+ ctc_responsabili\) lipseste/, 'ALTER FUNCTION public.fn_sud_drept_buletine(bigint) SECURITY INVOKER'],
  ['fn_sud_drept_buletine cu EXECUTE pentru anon', {}, /20270121a \(fn_sud_drept_buletine \+ ctc_responsabili\) lipseste/, 'GRANT EXECUTE ON FUNCTION public.fn_sud_drept_buletine(bigint) TO anon'],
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
  // fără 20270120a (normalizatorul v1, fără coloana remediere; deci și fără 20270121a / 20270122a, care o cer) = refuz
  const b = await bazaNoua({ fara20: true })
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(!r.ok && /normalizatorul nu e v2|coloanele citite de re-normalizare|20270121a neaplicata\?/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)), 'fără 20270120a (v1) = refuz, nimic schimbat: ' + (r.eroare || 'APLICAT').slice(0, 110))
  await b.close()
}
{
  // un rând decalat față de v2 (ex. tronson redenumit după confirmare / scris altfel) = refuz cu numărul rândurilor (decizie umană), nimic schimbat
  const b = await bazaNoua()
  await seedInainte(b)
  await b.exec(`UPDATE public.executie_tronsoane SET cod = 'TR13' WHERE id = ${TA12}`)
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  // (cele 3 rânduri ok — S1, S5/AR3, S5SA — devin „alt tronson” sub TR13; cele 'format' rămân 'format')
  ok(!r.ok && /3 randuri din sud_buletin_randuri nu corespund normalizatorului v2/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)),
    'tronson redenumit după confirmare (rândurile ok nu mai = v2) = refuz cu numărul lor, nimic schimbat: ' + (r.eroare || 'APLICAT').slice(0, 130))
  await b.close()
}
// r3 (Jakarinos P2): forma „RR” — v2 o citea 'ok' cu cheia instabilă T12S7R, v3 o refuză ('remediere_ambigua') → dacă există deja astfel de chei
// (rând 'ok', coordonată, marcaj de eliminare / înlocuitoare), migrarea refuză explicit, nimic schimbat
for (const [eticheta, pregateste] of [
  ['un rând de buletin „T12S7RR” confirmat cu v2', async b => {
    let r = await urca(b, 'MPA', `${PA}/${TA12}/rr.pdf`); if (r.code) throw new Error('urcare: ' + r.message)
    r = await incarca(b, 'MPA', 'F-RR', `${PA}/${TA12}/rr.pdf`, sha('rr')); if (r.code) throw new Error('incarca: ' + r.message)
    r = await confirma(b, 'MPA', Number(r.rows[0].id), [R('GAZPET TR12 S1'), R('T12S7RR')]); if (r.code) throw new Error('confirma: ' + r.message)
    return (await q(b, `SELECT cheie FROM public.sud_buletin_randuri WHERE cod_raw = 'T12S7RR'`))[0]?.cheie
  }],
  ['o coordonată „T12S7RR” încărcată cu v2', async b => {
    const c = await coordIncarca(b, 'MPA', 'crr', [crand(1, 'T12S1'), crand(2, 'T12S7RR')]); if (c.code) throw new Error('coord: ' + c.message)
    return (await q(b, `SELECT cheie FROM public.sud_coordonate WHERE cod = 'T12S7RR'`))[0]?.cheie
  }],
  ['o înlocuitoare „T12S7RR” la o sudură eliminată cu v2', async b => {
    const e = await elimina(b, 'MPA', 'T12S7', 'cupon', ['T12S7RR']); if (e.code) throw new Error('elimina: ' + e.message)
    return (await q(b, `SELECT inlocuita_de[1] AS k FROM public.sud_suduri_eliminate WHERE cheie = 'T12S7'`))[0]?.k
  }],
]) {
  const b = await bazaNoua()
  let cheieV2
  try { cheieV2 = await pregateste(b) } catch (e) { cheieV2 = 'EROARE ' + e.message }
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(cheieV2 === 'T12S7R' && !r.ok && /1 chei v2 terminate in R \(forma RR/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)),
    `${eticheta} (cheia v2 ${cheieV2}) = refuz explicit, nimic schimbat: ` + (r.eroare || 'APLICAT').slice(0, 130))
  await b.close()
}
{
  // fără 20270121a (starea de dinaintea producției de azi: 26 de funcții fn_sud_, fără rubrică) = refuz, nimic schimbat
  const b = await bazaNoua({ fara21: true })
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(!r.ok && /20270121a neaplicata\?/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)), 'fără 20270121a = refuz, nimic schimbat: ' + (r.eroare || 'APLICAT').slice(0, 130))
  await b.close()
}
{
  // fără 20270122a (independentă: nimic sud_ / fn_sud_ / izo_) migrarea se aplică, anunță „NEaplicata”, iar revenirea merge
  const b = await bazaNoua({ fara22: true })
  const r = await livreaza(b, MIG)
  ok(r.ok && r.note.some(n => /^20270124a: 27 functii fn_sud_ \(26 \+ fn_sud_drept_buletine 20270121a\); 20270122a \(ctc_\*, independenta\) NEaplicata$/.test(n)),
    'fără 20270122a (independentă): se aplică, 27 de funcții, 20270122a anunțată NEaplicata' + (r.ok ? '' : ': ' + r.eroare))
  const v = await revino(b)
  ok(v.ok, 'și revenirea pe starea fără 20270122a' + (v.ok ? '' : ': ' + v.eroare))
  await b.close()
}
{
  const b = await bazaNoua()
  const a = await livreaza(b, MIG)
  ok(a.ok && a.note.some(n => /^20270124a: 27 functii fn_sud_ \(26 \+ fn_sud_drept_buletine 20270121a\); 20270122a \(ctc_\*, independenta\) aplicata$/.test(n)),
    'pe starea producției (cu 20270121a + 20270122a): se aplică, 27 de funcții, 20270122a anunțată aplicata' + (a.ok ? '' : ': ' + a.eroare))
  const s = await stare(b)
  const r = await livreaza(b, MIG)
  ok(!r.ok && /normalizatorul nu e v2/.test(r.eroare) && JSON.stringify(s) === JSON.stringify(await stare(b)), 'reaplicarea = refuz, nimic schimbat: ' + (r.eroare || '').slice(0, 100))
  await b.close()
}

console.log('2. livrarea L15 v2 completă: manifestul = lista revizuită; livrarea aprobată + garda finală; refuzurile runnerului; dry-run')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await bazaNoua()
  const idI = await seedInainte(b)
  await seedAlteTabele(b)
  const rv = rez(await randuri(b, idI))
  ok(rv === ASTEPTAT_V2, 'ÎNAINTE de migrare (v2): SA1 / SSR20R2 / S191BIS / TD / alt tronson cu serie = „format”, S1 / S5/AR3 / S5SA ok' + (rv === ASTEPTAT_V2 ? '' : ': ' + rv))
  const okInainte = await randuriOk(b, idI)
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && JSON.stringify(await stare(b)) === JSON.stringify(s0),
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  ok(g.note.some(m => /^20270124a: 6 randuri nepotrivite re-normalizate cu v3/.test(m)), 'anunță 6 rânduri re-normalizate (SA1, SSR20R2, S191BIS, TD, alt tronson, serie ambiguă)')
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270124a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n` + fara18.join('\n') + '\n')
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
  const ms = Number((j.note.map(m => m.match(/^20270124a: sfarsit la (\d+) ms de la BEGIN, lock-uri puternice tinute de \d+ ms$/)).find(Boolean) || [])[1])
  ok(j.ok && j.note.some(m => new RegExp(`^AMPRENTA_GLOBALA dupa: ${total} diferente = manifestul`).test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_LIVRARE} ms\\)`).test(m))
    && j.note.some(m => /^20270124a: lock la \d+ ms de la BEGIN \(1 incercari, NOWAIT\)$/.test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
  `livrarea aprobată: diferențele (${total}) = manifestul; PLAFON_TIMP (${PLAFON_LIVRARE}); lock-ul declarat (LOCK_TINUT); migrarea pe PGlite: ${ms} ms` + (j.ok ? '' : ': ' + j.eroare))
  const so = await sudOk(b)
  ok(JSON.stringify(so) === JSON.stringify({ t: 12, f: 27, n: aV3 }), 'după livrarea aprobată: 12 tabele sud_, 27 funcții fn_sud_ (cu fn_sud_drept_buletine), normalizatorul = corpul v3: ' + JSON.stringify(so))
  const d = await dryRun(b)
  ok(d.ok, `dry-run: ${d.blocuri} blocuri ok + TOTUL OK, ROLLBACK (nimic rămas: ${!d.ramas})` + (d.eroare ? ': ' + d.eroare.slice(0, 300) : ''))
  const ab = await verifica(b, idI, okInainte)
  ok(ab.length === 0, `verificările de comportament după livrarea aprobată, cu re-normalizare (${ab.length} abateri${ab.length ? ':\n      ' + ab.join('\n      ') : ''})`)
  const fara = await bazaNoua()
  let ef = null
  try { await fara.exec(DRY.replace('\nBEGIN;\n', '\nBEGIN;\n' + FIXTURI + '\n')) } catch (e) { ef = e.message; try { await fara.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(/t_migrare FAIL/.test(ef || ''), 'dry-run pe baza fără 20270124a = eșec (t_migrare): ' + (ef || 'TRECE').slice(0, 100))
  await fara.close(); await b.close()
}

console.log('3. comportamentul pe o bază fără rânduri vechi (migrare „curată”, 0 rânduri re-normalizate)')
{
  const db = await bazaNoua()
  const a = await livreaza(db, MIG)
  ok(a.ok && a.note.some(m => /^20270124a: 0 randuri nepotrivite re-normalizate/.test(m)), 'migrarea se aplică; 0 rânduri re-normalizate' + (a.ok ? '' : ': ' + a.eroare))
  const ab = await verifica(db, null, null)
  ok(ab.length === 0, `verificările de comportament (${ab.length} abateri${ab.length ? ':\n      ' + ab.join('\n      ') : ''})`)
  await db.close()
}

console.log('4. revenirea: aplicare → revenire → reaplicare; refuzurile revenirii (nimic schimbat)')
{
  // starea EXACTĂ (cu datele): rândurile 'nepotrivit' cu motive v3 (TD, alt tronson cu serie, serie ambiguă) revin la ieșirea v2
  const db = await bazaNoua()
  let r = await urca(db, 'MPA', `${PA}/${TA12}/r0.pdf`); r = await incarca(db, 'MPA', 'R-0', `${PA}/${TA12}/r0.pdf`, sha('r0'))
  const idR = Number(r.rows[0].id)
  await confirma(db, 'MPA', idR, [R('T12S1'), R('TD12SW5'), R('GAZPET TR13 SA5'), R('T12SA1#SA'), R('T12S5/AR3')])
  await seedAlteTabele(db)
  const s0 = await stare(db)
  ok((await livreaza(db, MIG)).ok, 'aplicare pentru revenire')
  const s1 = await stare(db)
  ok(s1.sud_buletin_randuri.m !== s0.sud_buletin_randuri.m, 'migrarea a re-normalizat motivele rândurilor TD / alt tronson / serie ambiguă')
  for (const [n, o] of [['cu plafonul 15000', { plafon: 15000 }], ['cu marcajul migrării', { nume: NUME }], ['fără marcaj', { marcaj: false }], ['fără plafon', { plafon: null, marcajPlafon: null }]]) {
    const v = await revino(db, REV, o)
    ok(!v.ok && JSON.stringify(await stare(db)) === JSON.stringify(s1), `revenirea ${n} = refuz, nimic schimbat (${(v.eroare || 'APLICAT').slice(0, 90)})`)
  }
  const v = await revino(db)
  ok(v.ok && JSON.stringify(await stare(db)) === JSON.stringify(s0) && v.note.some(m => /^20270124a revenire: 3 randuri nepotrivite readuse la iesirea v2$/.test(m)),
    'revenirea: starea EXACTĂ a producției de dinainte (20270120a + 21a + 22a: obiecte, corpuri, drepturi, ștampile, DATE: 3 rânduri readuse la v2)' + (v.ok ? '' : ': ' + v.eroare))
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
for (const [nume, pregatire, re] of [
  ['un rând ok cu serie (SA1)', db => confirmaDupa(db, ['T12SA1']), /exista chei v3 .*: 1 randuri de buletin ok, 0 marcaje de eliminare, 0 coordonate, 0 suduri Izometrie/],
  ['un rând ok BIS', db => confirmaDupa(db, ['T12S191BIS', 'T12S1']), /: 1 randuri de buletin ok, 0 marcaje/],
  ['un marcaj de eliminare pe SA1', db => elimina(db, 'MPA', 'T12SA1', 'cupon'), /: 0 randuri de buletin ok, 1 marcaje de eliminare, 0 coordonate/],
  ['un marcaj cu înlocuitoare NOU', db => elimina(db, 'MPA', 'T12S210', 'taiata', ['T12S210NOU']), /: 0 randuri de buletin ok, 1 marcaje de eliminare/],
  ['o coordonată pe SR20', db => coordIncarca(db, 'MPA', 'cr', [crand(1, 'T12SSR20')]), /: 0 randuri de buletin ok, 0 marcaje de eliminare, 1 coordonate/],
  ['corpul normalizatorului schimbat după migrare', db => db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN '{}'::jsonb; END $f$`), /starea nu e cea pusa de migrare/],
  ['normalizatorul cu EXECUTE pentru anon', db => db.exec('GRANT EXECUTE ON FUNCTION public.fn_sud_cod_normalizeaza(text, integer) TO anon'), /starea nu e cea pusa de migrare/],
  ['un tabel sud_ în plus', db => db.exec('CREATE TABLE public.sud_zz (id int)'), /starea nu e cea pusa de migrare/],
  ['o funcție fn_sud_ în plus', db => db.exec('CREATE FUNCTION public.fn_sud_zz() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$'), /starea nu e cea pusa de migrare/],
  ['fn_sud_drept_buletine (20270121a) scoasă + altă fn_sud_ în locul ei', db => db.exec('DROP FUNCTION public.fn_sud_drept_buletine(bigint) CASCADE; CREATE FUNCTION public.fn_sud_zz() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$'), /starea nu e cea pusa de migrare/],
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
const L_SER = "IF v_ser <> 'S' THEN v_suf := '#' || v_ser || v_suf; END IF;"
const MUTANTI = [
  ['M1 fără ramura v3 (seriile / BIS / NOU rămân „format”)', [["      v_m := regexp_match(v_s, '^T(?:R)?\\s*-?\\s*([0-9]{1,3})\\s*-?\\s*(?:(?:S", "      v_m := regexp_match(v_s || '!', '^T(?:R)?\\s*-?\\s*([0-9]{1,3})\\s*-?\\s*(?:(?:S"],
    ["        v_m := regexp_match(v_s, '^(?:(?:S", "        v_m := regexp_match(v_s || '!', '^(?:(?:S"]]],
  ['M2 seria NU intră în sufix (SA1 = S1: amestecul interzis)', [[`  ${L_SER}\n`, '']]],
  ['M3 seria intră în sufix ÎNAINTEA remedierii (#SR luat drept refacere)', [[`  ${L_SER}\n`, ''], ["  v_suf := regexp_replace(v_suf, '\\s', '', 'g');\n", `  v_suf := regexp_replace(v_suf, '\\s', '', 'g');\n  ${L_SER}\n`]]],
  ['M4 BIS / NOU fără „inlocuieste”', [["  IF v_suf IN ('BIS', 'NOU') THEN v_inl :=", "  IF false THEN v_inl :="]]],
  ['M5 „TD…” ghicit ca format (fără motivul explicit)', [["CASE WHEN v_s ~ '^TD' THEN 'prefix_td_neclar' WHEN", "CASE WHEN"]]],
  ['M6 „#” ambiguu fără motivul explicit', [["WHEN strpos(v_s, '#') > 0 THEN 'serie_ambigua' ", '']]],
  ['M7 fără re-normalizarea rândurilor vechi', [["           WHERE r2.stare_cod = 'nepotrivit') x", '           WHERE false) x']]],
  ['M10 fără refuzul „RR” (cheia T10S1#SAR, recitită T10S1#SA)', [["  IF right(v_suf, 1) = 'R' THEN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'remediere_ambigua'); END IF;\n", '']]],
  ['M9 BIS / NOU acceptate și cu „/” (forma neconfirmată)', [["((?:BIS|NOU)(?:\\s*R[0-9]?)?|(?:/\\s*)?[A-Z]{1,2}[0-9]?)?$');\n      IF v_m IS NOT NULL THEN\n", "((?:/\\s*)?(?:BIS|NOU)(?:\\s*R[0-9]?)?|(?:/\\s*)?[A-Z]{1,2}[0-9]?)?$');\n      IF v_m IS NOT NULL THEN\n"]]],
]
for (const [nume, inl] of MUTANTI) {
  let ab
  try { ab = await comport(FARA_POST(aplica(MIG, inl))) } catch (e) { ab = ['excepție: ' + e.message] }
  ok(ab.length > 0 && !/^aplicare: |^excepție: /.test(ab[0]), `${nume} pică comportamental (${(ab[0] || 'NU a picat').slice(0, 160)})`)
}
console.log('   structurali (cu postcondiții: aplicarea e refuzată, nimic schimbat)')
for (const [nume, inl, re] of [
  ['S1 normalizatorul DEFINER', [['LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$\nDECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := \'\'; v_ref boolean := false; v_rem integer := 0; v_ser', 'LANGUAGE plpgsql IMMUTABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$\nDECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := \'\'; v_ref boolean := false; v_rem integer := 0; v_ser']], /functiile fn_sud_: fn_sud_cod_normalizeaza/],
  ['S2 normalizatorul VOLATILE', [['LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$\nDECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := \'\'; v_ref boolean := false; v_rem integer := 0; v_ser', 'LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$\nDECLARE v_s text; v_m text[]; v_t integer; v_nr integer; v_suf text := \'\'; v_ref boolean := false; v_rem integer := 0; v_ser']], /normalizatorul nu e corpul din aceasta migrare/],
  ['S3 GRANT EXECUTE pentru anon', [['-- ─────────── postcondiții ───────────', 'GRANT EXECUTE ON FUNCTION public.fn_sud_cod_normalizeaza(text, integer) TO anon;\n-- ─────────── postcondiții ───────────']], /functiile fn_sud_: fn_sud_cod_normalizeaza/],
  ['S4 o funcție fn_sud_ în plus', [['-- ─────────── postcondiții ───────────', 'CREATE FUNCTION public.fn_sud_zz() RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT 1 $f$;\nREVOKE ALL ON FUNCTION public.fn_sud_zz() FROM PUBLIC, anon, service_role;\nGRANT EXECUTE ON FUNCTION public.fn_sud_zz() TO authenticated;\n-- ─────────── postcondiții ───────────']], /numarul functiilor fn_sud_/],
  ['S5 re-normalizarea strică un rând ok', [['-- ─────────── postcondiții ───────────', "UPDATE public.sud_buletin_randuri SET cheie = cheie || 'X' WHERE stare_cod = 'ok' AND sufix = 'SA';\n-- ─────────── postcondiții ───────────"]], /randuri din sud_buletin_randuri nu corespund normalizatorului v3/],
  // (rândul devenit 'ok' fără cheie: îl oprește CHECK-ul existent sud_buletin_randuri_cheie_ck din 20270114a, înaintea postcondițiilor)
  ['S7 re-normalizarea nu rescrie cheia', [["         cheie = x.n->>'cheie'\n    FROM (SELECT r2.id", "         cheie = r.cheie\n    FROM (SELECT r2.id"]], /sud_buletin_randuri_cheie_ck/],
  ['S6 un CHECK nou pe sud_buletin_randuri', [['-- ─────────── postcondiții ───────────', "ALTER TABLE public.sud_buletin_randuri ADD CONSTRAINT sud_buletin_randuri_zz_ck CHECK (ordine > 0);\n-- ─────────── postcondiții ───────────"]], /numarul constrangerilor CHECK/],
]) {
  const db = await bazaNoua()
  await seedInainte(db)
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
  normDeriva: async (db, t) => { await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'format'); END $f$`); return livreaza(db, FARA_POST(t)) },
  trDeriva: async (db, t) => { await seedInainte(db); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_tronson_nr(p_cod text) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$ SELECT 12 $f$`); return livreaza(db, FARA_POST(t)) },
  decalat: async (db, t) => { await seedInainte(db); await db.exec(`UPDATE public.executie_tronsoane SET cod = 'TR13' WHERE id = ${TA12}`); return livreaza(db, FARA_POST(t)) },
  // r3: o coordonată „RR” încărcată cu v2 (cheia T12S7R); fără postcondiții, doar preflight-ul explicit o oprește
  rr: async (db, t) => { const c = await coordIncarca(db, 'MPA', 'crr', [crand(1, 'T12S7RR')]); if (c.code) throw new Error('coord: ' + c.message); return livreaza(db, FARA_POST(t)) },
  // o coordonată / un marcaj pe care v2 nu-l citea și v3 îl citește altfel (scris direct, ca postgres): postcondiția compară amprentele v2 / v3
  coordV3: async (db, t) => { await db.exec(`INSERT INTO public.sud_coordonate_incarcari (id, proiect_id, tronson_id, fisier_path, fisier_nume, fisier_sha256, nr_randuri, incarcat_de) OVERRIDING SYSTEM VALUE VALUES (77, ${PA}, ${TA12}, '${PA}/${TA12}/x.txt', 'x.txt', '${'a'.repeat(64)}', 1, '${U.MPA}');
    INSERT INTO public.sud_coordonate (incarcare_id, proiect_id, tronson_id, linie, cod_raw, cod, cheie, cod_corectat, x, y, z) VALUES (77, ${PA}, ${TA12}, 1, 'T12S1#SA', 'T12S1#SA', 'T12S1', false, 1, 2, 3)`); return livreaza(db, t) },
  elimV3: async (db, t) => { await db.exec(`INSERT INTO public.sud_suduri_eliminate (proiect_id, tronson_id, cheie, motiv, inlocuita_de, creat_de) VALUES (${PA}, ${TA12}, 'T12S7', 'cupon', ARRAY['T12S7#SA'], '${U.MPA}')`); return livreaza(db, t) },
  revElim: async (db, t) => { await livreaza(db, MIG); await elimina(db, 'MPA', 'T12SA1', 'cupon'); return revino(db, t) },
  revCoord: async (db, t) => { await livreaza(db, MIG); await coordIncarca(db, 'MPA', 'cr', [crand(1, 'T12SSR20')]); return revino(db, t) },
  revCorp: async (db, t) => { await livreaza(db, MIG); await db.exec(`CREATE OR REPLACE FUNCTION public.fn_sud_cod_normalizeaza(p_raw text, p_tronson integer) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public, pg_temp AS $f$ BEGIN RETURN jsonb_build_object('stare', 'nepotrivit', 'motiv', 'format'); END $f$`); return revino(db, t) },
}
for (const [nume, fisier, inl, scenariu] of [
  ['P1 migrare: fără amprenta normalizatorului v2', 'mig', [["          ('public.fn_sud_cod_normalizeaza(text, integer)', '0e6d9be4ce3ad2a7be23c0860e5d3e3d', 'plpgsql'),\n", '']], 'normDeriva'],
  ['P2 migrare: fără amprenta lui fn_sud_tronson_nr', 'mig', [[",\n          ('public.fn_sud_tronson_nr(text)', '98b53b0b9a5285bf189e7f4dec9c0d5e', 'sql')) a(semnatura, amprenta, limbaj)", ") a(semnatura, amprenta, limbaj)"]], 'trDeriva'],
  ['P3 migrare: fără preflight-ul „toate rândurile = v2”', 'mig', [["  IF v_n > 0 THEN\n    RAISE EXCEPTION '20270124a: % randuri din sud_buletin_randuri nu corespund normalizatorului v2", "  IF false THEN\n    RAISE EXCEPTION '20270124a: % randuri din sud_buletin_randuri nu corespund normalizatorului v2"]], 'decalat'],
  ['P4 migrare: fără amprenta v2 / v3 a coordonatelor', 'mig', [["       WHERE c.id <= split_part(current_setting('gazpet.v3_coord', true), '/', 1)::bigint) IS DISTINCT FROM current_setting('gazpet.v3_coord', true) THEN", "       WHERE c.id <= split_part(current_setting('gazpet.v3_coord', true), '/', 1)::bigint) IS NULL THEN"]], 'coordV3'],
  ['P5 migrare: fără amprenta v2 / v3 a sudurilor eliminate', 'mig', [["       WHERE e.id <= split_part(current_setting('gazpet.v3_elim', true), '/', 1)::bigint) IS DISTINCT FROM current_setting('gazpet.v3_elim', true) THEN", "       WHERE e.id <= split_part(current_setting('gazpet.v3_elim', true), '/', 1)::bigint) IS NULL THEN"]], 'elimV3'],
  ['P6 migrare: fără refuzul cheilor v2 „RR”', 'mig', [["  IF v_n > 0 THEN\n    RAISE EXCEPTION '20270124a: % chei v2 terminate in R", "  IF false THEN\n    RAISE EXCEPTION '20270124a: % chei v2 terminate in R"]], 'rr'],
  ['R1 revenire: fără numărarea marcajelor de eliminare', 'rev', [['  IF v_n + v_e + v_c + v_i > 0 THEN', '  IF v_n + v_c + v_i > 0 THEN']], 'revElim'],
  ['R2 revenire: fără numărarea coordonatelor', 'rev', [['  IF v_n + v_e + v_c + v_i > 0 THEN', '  IF v_n + v_e + v_i > 0 THEN']], 'revCoord'],
  ['R3 revenire: fără amprenta corpului v3', 'rev', [["WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)') AND md5(replace(p.prosrc, chr(13), '')) = '63b33ad0eec37e1548c62632622671b4'", "WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)')"]], 'revCorp'],
]) {
  const orig = fisier === 'mig' ? MIG : REV
  let ro, rm
  try { ro = await rezultat(SCEN[scenariu], orig); rm = await rezultat(SCEN[scenariu], aplica(orig, inl)) } catch (e) { ro = 'x'; rm = 'x'; console.log('     ' + e.message) }
  ok(ro !== rm && /^REFUZ/.test(ro) && /^APLICAT/.test(rm), `${nume} prins: original «${ro.slice(0, 110)}» / mutant «${rm.slice(0, 90)}»`)
}

console.log(`\n${nrOk} verificări OK, ${esec} NU`)
console.log(esec ? `EȘEC: ${esec} verificări picate` : 'TOATE VERIFICĂRILE AU TRECUT')
process.exit(esec ? 1 : 0)
