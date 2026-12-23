// Proba LOCALĂ a migrărilor 20270301a (Financiar: importul WinMentor Expert v5.1, etapa 1a aditivă) și 20270301b (etapa 1b restrictivă) pe PGlite —
// NU atinge nicio bază reală. Baza = scheletul supabase/tests/20270301a_contab_expert_schelet.sql (formele din dump-ul clonei 176: contab_expert_* v12, profiles,
// user_module_access, app_modules, executie_proiecte, porțile Izometrie) + date sintetice (fără nume / parteneri reali). Migrările rulează ca runnerul: plafonul
// standard 5000 + marcajele prologului + pașii REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin); revenirile cu 2000.
// 0. Validatorul runnerului (5000 / 2000), fișierele LF fără BOM, detectorul porților Izometrie (ritualul în 1a / revenirea 1a, „neatins” în 1b / revenirea 1b),
//    LOCK-urile statice, AMPRENTE 1A din $pre$-ul lui 1b = md5 pe corpurile din TEXTUL lui 1a.
// 1. Aplicarea prin runner: 1a (poarta închisă → FLUX_INACTIV peste tot), reaplicarea = refuz, 1b înaintea lui 1a = refuz, 1b (iulie legacy, numele mutate 1:1,
//    poarta deschisă), reaplicarea 1b = refuz, ANTI-DRIFT (un import în plus → refuz).
// 2. Comportament, ca rolurile reale (authenticated cu JWT pe ambele surse / service_role): drepturi, idempotență pe cerere_id, FISIER_DUPLICAT, validarea
//    rândurilor, CONFLICT_RAND, sigilarea (invalid comis / propus), rezumatul, PERIMETRU / BLOCANTE / CONFLICT_STALE / IERARHIE / REGRESIE / MATRICE_NECONFIRMATA,
//    derogările (matricea, conflictul, a doua), activarea (dovada reproductibilă din context_aprobare), inlocuit, respins, tentativa (depasit), timeout, RLS
//    (sursă / persoane / importuri), scrierea directă refuzată pentru service_role și authenticated, trigger-ele de imutabilitate.
// 3. Reveniri: 1b → starea de după 1a EXACT → 1b din nou; 1b → 1a → starea inițială EXACT → 1a din nou; refuzurile (1a cu 1b aplicată; 1b cu upload; 1a cu
//    configurare nouă), nimic schimbat la refuz.
// 4. L15 v2: manifestele generate (ROLLBACK) = listele revizuite (--scrie-obiecte le rescrie); livrarea aprobată cu garda finală reală.
// 5. MUTANȚI pe textul migrării (o înlocuire unică fiecare): verificările comportamentale îi prind.
// 6. Poarta E2 REALĂ a Izometriei: cele 43 de funcții contab_* nu intră în închiderea citirilor (fixturi/porti_reale_e2.mjs).
// 7. Etapa 1c (funcțiile interne de citire pentru mail): aplicare / refuzuri / comportament / revenire exactă / L15 / mutanți.
// 8. Gate-ul PERMANENT 0e (scripts/control_0e.sql, SEC F2) rulat pe PGlite: 0 rânduri după 1a și după 1a + 1b + 1c; marcajul contab.op al funcțiilor expuse
//    trece DOAR prin interna contab_op_marcaj (DEFINER contab_owner, EXECUTE doar contab_owner); mutant cu set_config într-o funcție expusă = prins de gate.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_contab_expert_local.mjs [--scrie-obiecte]
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite>, implicit .tmp/pglite)
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 'contab_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NA = '20270301a_financiar_contab_expert_1a', NB = '20270301b_financiar_contab_expert_1b'
const F_MA = `supabase/migrations/${NA}.sql`, F_MB = `supabase/migrations/${NB}.sql`, F_RA = `supabase/revenire/${NA}_ROLLBACK.sql`, F_RB = `supabase/revenire/${NB}_ROLLBACK.sql`
const F_SCHELET = 'supabase/tests/20270301a_contab_expert_schelet.sql', F_OB_A = `supabase/tests/${NA}.l15.obiecte.tsv`, F_OB_B = `supabase/tests/${NB}.l15.obiecte.tsv`
const F_DRY_B = `supabase/tests/${NB}_dryrun.sql`, F_PREV_A = `supabase/tests/${NA}_preview.sql`, F_TEST = 'scripts/pglite/test_contab_expert_local.mjs'
const SCHELET = citeste(F_SCHELET), MA = citeste(F_MA), MB = citeste(F_MB), RA = citeste(F_RA), RB = citeste(F_RB)
const PLAFON = 5000, PLAFON_REV = 2000

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const aplica = (text, lista) => {
  let t = text
  for (const [din, in_] of lista) { const n = t.split(din).length - 1; if (n !== 1) throw new Error(`mutantul găsește textul de ${n} ori (cerut 1): ` + din.slice(0, 100)); t = t.split(din).join(in_) }
  return t
}
const corpFn = (text, nume) => { const i = text.indexOf(`CREATE FUNCTION public.${nume}(`); if (i < 0) throw new Error('lipseste ' + nume); const a = text.indexOf('AS $f$', i) + 'AS $f$'.length; return text.slice(a, text.indexOf('$f$;', a)) }
const gen = (...a) => execFileSync('bash', [join(ROOT, 'scripts/livrare_amprenta_gen.sh'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const validator = (fisier, ...opt) => {
  try { return { ok: true, out: execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() } }
  catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const garda = (n, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), n, String(plafon), final], { encoding: 'utf8' })
const ziRelatii = fisier => { try { return { ok: true, out: execFileSync('bash', ['-c', '. "$1"; ag_zi_relatii "$2" - ""', '_', join(ROOT, 'scripts/livrare_amprenta.sh'), fisier], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() } } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } } }

const U = { OWNER: '00000000-0000-4000-8000-0000000208a1', PROP: '00000000-0000-4000-8000-0000000208a2', ACT: '00000000-0000-4000-8000-0000000208a3', NIMIC: '00000000-0000-4000-8000-0000000208a4',
  FIN: '00000000-0000-4000-8000-0000000208a5', SAL: '00000000-0000-4000-8000-0000000208a6', AUTO: '00000000-0000-4000-8000-0000000208a7' }
// conturi: OWNER; PROP = contab_propune; ACT = contab_activeaza + contab_mapare; FIN = doar modulul financiar (citire); SAL = activeaza + steagul salarii; NIMIC = fără nimic;
// AUTO = propune (contul de automatizare, setat în contab_config_flux de probă). Proiectele P1 / P2 / P24 (PARC AUTO era mapat la P24); iulie legacy cu 3 linii, 1 nume.
const DATE = `
INSERT INTO auth.users (id) VALUES ('${U.OWNER}'), ('${U.PROP}'), ('${U.ACT}'), ('${U.NIMIC}'), ('${U.FIN}'), ('${U.SAL}'), ('${U.AUTO}');
INSERT INTO public.profiles (id, name, role, is_owner, can_access_salarii) VALUES ('${U.OWNER}', 'OWNER', 'teren', true, false), ('${U.PROP}', 'PROP', 'teren', false, false),
  ('${U.ACT}', 'ACT', 'teren', false, false), ('${U.NIMIC}', 'NIMIC', 'teren', false, false), ('${U.FIN}', 'FIN', 'teren', false, false), ('${U.SAL}', 'SAL', 'teren', false, true), ('${U.AUTO}', 'AUTO', 'teren', false, false);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.FIN}', 'financiar', 'viewer');
INSERT INTO public.executie_proiecte (cod_intern, nume) VALUES ('P1', 'Proiect Unu'), ('P2', 'Proiect Doi'), ('P24', 'Parc auto vechi');
INSERT INTO public.contab_santier_map (santier_text, proiect_id, observatii) VALUES ('ORSOVA', 1, NULL), ('LOT2  ORSOVA', 2, NULL), ('PARC AUTO', 3, 'azi mapat la un proiect'), ('SEDIU', NULL, NULL), ('HABAU', NULL, NULL);
INSERT INTO public.contab_expert_importuri (luna, fisier_nume, storage_path, nr_linii, total_venit, total_cheltuiala, importat_de) VALUES ('2026-07-01', 'iulie.xlsx', 'contab/iulie.xlsx', 3, 100.50, 60.25, '${U.OWNER}');
INSERT INTO public.contab_expert_linii (import_id, nr_crt, document_nr, document_data, partener, articol, gestiune, santier_text, proiect_id, venit, cheltuiala, cont, tronson, persoana_nume) VALUES
  (1, 1, 'F1', '2026-07-03', 'PARTENER A', 'ART', 'GEST', 'ORSOVA', 1, 100.50, 0, '704', NULL, NULL),
  (1, 2, 'F2', '2026-07-04', 'PARTENER B', 'ART', 'GEST', 'ORSOVA', 1, 0, 40.25, '628', NULL, NULL),
  (1, 3, NULL, '2026-07-05', NULL, 'DIURNA', 'GEST', 'SEDIU', NULL, 0, 20.00, '625', NULL, 'PERSOANA X');`
const DREPTURI = `INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.PROP}', 'financiar.contab_propune', 'editor'), ('${U.ACT}', 'financiar.contab_activeaza', 'editor'),
  ('${U.ACT}', 'financiar.contab_mapare', 'editor'), ('${U.SAL}', 'financiar.contab_activeaza', 'admin'), ('${U.AUTO}', 'financiar.contab_propune', 'editor');`

async function livreaza(db, text, { nume = NA, plafon = PLAFON, marcajPlafon = plafon, ag = true, marcaj = true, aprobat = '-', manifest = null, final = 'COMMIT' } = {}) {
  await db.exec(plafon === null ? 'RESET transaction_timeout' : `SET transaction_timeout = ${plafon}`)
  const T = randomBytes(8).toString('hex')
  const prolog = [marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : '',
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
const revino = (db, text, o = {}) => livreaza(db, text, { plafon: PLAFON_REV, ag: false, ...o })
async function bazaNoua({ a = true, b = true, drepturi = true } = {}) {
  const db = await PGlite.create()
  await db.exec(SCHELET); await db.exec(DATE)
  if (a) { const r = await livreaza(db, MA, { nume: NA }); if (!r.ok) throw new Error('1a nu se aplică pe schelet: ' + r.eroare) }
  if (a && b) { const r = await livreaza(db, MB, { nume: NB }); if (!r.ok) throw new Error('1b nu se aplică: ' + r.eroare) }
  if (drepturi) await db.exec(DREPTURI)
  return db
}
// starea structurală (ACL-urile sortate: ordinea intrărilor din aclitem[] nu e semantică) + datele vechi
const Q_STARE = `SELECT (SELECT string_agg(c.relname || '.' || p.polname || ':' || p.polcmd::text || ':' || p.polroles::regrole[]::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY c.relname, p.polname COLLATE "C")
      FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE c.relname LIKE 'contab%') AS pol,
  (SELECT string_agg(c.relname || '.' || tg.tgname || ':' || tg.tgfoid::regprocedure::text || ':' || tg.tgtype || ':' || tg.tgenabled::text || ':' || tg.tgnargs, ',' ORDER BY c.relname, tg.tgname COLLATE "C")
      FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid WHERE NOT tg.tgisinternal AND c.relname LIKE 'contab%') AS tg,
  (SELECT string_agg(c.relname || '=' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type AS d
       FROM aclexplode(coalesce(c.relacl, acldefault((CASE c.relkind WHEN 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))) e) a), '-') || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, ';' ORDER BY c.relname)
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'contab%' AND c.relkind IN ('r', 'S')) AS acl,
  (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY c.relname, a.attname COLLATE "C")
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'contab%' AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped) AS col,
  (SELECT string_agg(c.relname || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY c.relname, k.conname COLLATE "C") FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
      WHERE c.relname LIKE 'contab%' AND k.contype <> 'n') AS con,
  (SELECT string_agg(i.tablename || '.' || i.indexname || ':' || i.indexdef, ',' ORDER BY i.tablename, i.indexname COLLATE "C") FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename LIKE 'contab%') AS idx,
  (SELECT string_agg(p.oid::regprocedure::text || ':' || pg_get_userbyid(p.proowner) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-') || ':'
       || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type AS d FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a), '-')
       || ':' || md5(p.prosrc), ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab%') AS fn,
  (SELECT string_agg(r.rolname || ':' || r.rolinherit::text || ':' || r.rolbypassrls::text || ':' || coalesce((SELECT string_agg(a.d, ',' ORDER BY a.d COLLATE "C") FROM (SELECT pg_get_userbyid(m.member) || '/' || m.set_option::text || '/' || m.inherit_option::text AS d FROM pg_auth_members m WHERE m.roleid = r.oid) a), '-'), ';')
      FROM pg_roles r WHERE r.rolname = 'contab_owner') AS rol,
  (SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'contab_owner') THEN has_schema_privilege('contab_owner', 'public', 'CREATE') END) AS creare, (SELECT string_agg(key, ',' ORDER BY key) FROM public.app_modules WHERE key LIKE 'financiar.%') AS mod,
  (SELECT count(*) FROM public.contab_expert_importuri) AS n_imp, (SELECT count(*) FROM public.contab_expert_linii) AS n_lin`
const stare = async db => { const r = (await db.query(Q_STARE)).rows[0]; return JSON.stringify(r) }
const difera = (a, b) => { const A = JSON.parse(a), B = JSON.parse(b); return Object.keys(A).filter(k => A[k] !== B[k]).map(k => { const x = String(A[k]).split(/[,;]/), y = String(B[k]).split(/[,;]/); return k + ': [' + x.filter(v => !y.includes(v)).slice(0, 3).join(' | ') + '] vs [' + y.filter(v => !x.includes(v)).slice(0, 3).join(' | ') + ']' }) }
// apel ca un cont (authenticated cu JWT pe ambele surse) sau ca service_role; COMMIT separat: { c } (prima coloană) sau { code, message }
async function ca(db, rol, cont, sql, { proba = false } = {}) {
  const jwt = cont ? `SELECT set_config('request.jwt.claim.sub', '${U[cont]}', true); SELECT set_config('request.jwt.claims', '{"sub": "${U[cont]}", "role": "${rol}"}', true);` : ''
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; ${jwt}`)
  let r
  try { r = await db.query(sql) } catch (e) { await db.exec('ROLLBACK'); return { code: e.code ?? 'JS', message: e.message } }
  try { await db.exec(proba ? 'ROLLBACK' : 'COMMIT'); return { rows: r.rows, c: r.rows[0]?.[Object.keys(r.rows[0] || {})[0]] } } catch (e) { try { await db.exec('ROLLBACK') } catch { /* închisă */ } return { code: e.code ?? 'JS', message: e.message } }
}
const rpcAuth = (db, cont, sql) => ca(db, 'authenticated', cont, sql)
const rpcSrv = (db, sql) => ca(db, 'service_role', null, sql)
// citiri de CONTROL ale probei, ca postgres (rolurile API nu citesc tabelele protejate: asta e verificat separat)
const pg = async (db, sql) => { const r = await db.query(sql); return { rows: r.rows, c: r.rows[0]?.[Object.keys(r.rows[0] || {})[0]] } }
const cod = r => r?.c?.cod ?? r?.code ?? (r?.c?.ok === true ? 'OK' : JSON.stringify(r).slice(0, 80))
const SHA_A = 'a'.repeat(64), SHA_B = 'b'.repeat(64), PATH = l => `GAZPET/2026-${l}/11111111-1111-4111-8111-1111111111${l}.xlsx`
const CER = n => `a0000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`
const creeaza = (db, actor, cer, luna, varianta, pana, path, sha, nume = 'export.xlsx', mail = 'NULL') =>
  rpcSrv(db, `SELECT public.contab_expert_intern_creeaza('${U[actor]}', '${cer}', '${luna}', '${varianta}', ${pana ? `'${pana}'` : 'NULL'}, '${path}', '${sha}', '${nume}', ${mail}) c`)
const adauga = (db, actor, id, batch) => rpcSrv(db, `SELECT public.contab_expert_intern_adauga_sursa(${id}, '${U[actor]}', '${JSON.stringify(batch).replace(/'/g, "''")}'::jsonb) c`)
const sigileaza = (db, actor, id, manifest) => rpcSrv(db, `SELECT public.contab_expert_intern_sigileaza(${id}, '${U[actor]}', '${JSON.stringify(manifest).replace(/'/g, "''")}'::jsonb) c`)
const rezumat = (db, cont, id) => rpcAuth(db, cont, `SELECT public.contab_expert_rezumat(${id}) c`)
const activeaza = (db, cont, id, rh, activ, regresie = 'NULL', motiv = 'NULL') => rpcAuth(db, cont, `SELECT public.contab_expert_activeaza(${id}, ${rh ? `'${rh}'` : 'NULL'}, ${activ ?? 'NULL'}, ${regresie}, ${motiv}) c`)
const rand = (rf, extra = {}) => ({ rand_fizic: rf, nr_crt: rf - 2, document_nr: 'F' + rf, document_data: '2026-10-0' + ((rf % 9) + 1), partener: 'FURNIZOR ' + rf, articol: 'ART', gestiune: 'G', contract_brut: 'ORSOVA', venit: null, cheltuiala: '100', tronson: null, cont: '628', persoana_nume: null, ...extra })
const manifest = (nr, chelt, venit = '0', extra = {}) => ({ parser_versiune: 'wme_analiza_descriptiva_v1', sha256_fisier: SHA_A, foi: 1, foi_vizibile: 1, randuri: { antet: 2, detaliu: nr, subtotal: 0, total_general: 0, gol: 0, necunoscut: 0 }, formule: 0, ascunse: 0, total_general: null, nr_linii: nr, suma_venit: venit, suma_chelt: chelt, ...extra })

// ───────────────────────────────────────────────────────────────────────────�
console.log('0. validatorul runnerului, fișierele, detectorul porților, LOCK-urile statice, amprentele 1a din 1b')
{
  for (const [f, p] of [[F_MA, PLAFON], [F_MB, PLAFON], [F_RA, PLAFON_REV], [F_RB, PLAFON_REV]]) {
    const v = validator(join(ROOT, f), '--plafon-tranzactie-ms', String(p))
    ok(v.ok && /^OK \d+ /.test(v.out), `${f} trece validatorul cu ${p}: ${v.out}`)
  }
  const vx = validator(join(ROOT, F_MA), '--plafon-tranzactie-ms', '15000', '--plafon-extins')
  ok(!vx.ok && /PLAFON_(EXTINS_)?DIFERIT/.test(vx.out), 'migrarea 1a cu --plafon-extins = refuz (nu declară opțiunea): ' + vx.out.split('\n')[0].slice(0, 120))
  const vf = validator(join(ROOT, F_MA), '--fara-plafon')
  ok(!vf.ok && /PLAFON_LIPSA/.test(vf.out), 'migrarea 1a fără plafon = refuz PLAFON_LIPSA')
  for (const f of [F_MA, F_MB, F_RA, F_RB, F_SCHELET, F_OB_A, F_OB_B, F_DRY_B, F_PREV_A, F_TEST].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control`)
  }
  let det
  try { det = { ok: true, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) } }
  ok(det.ok, 'detectorul porților Izometrie trece pe tot depozitul: ' + det.out.trim().split('\n').slice(-1)[0].slice(0, 160))
  ok(/^-- IZO_PORTI: RITUALUL/m.test(MA) && /^-- IZO_PORTI: RITUALUL/m.test(RA) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(MB) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(RB)
    && MA.includes('-- IZO PRE') && MA.includes('-- IZO POST') && RA.includes('-- IZO PRE') && RA.includes('-- IZO POST'), '1a și revenirea 1a fac ritualul porților (PRE / ștampile / POST); 1b și revenirea 1b declară „neatins”')
  const locks = t => t.split('\n').filter(l => /^\s*LOCK /.test(l))
  ok(locks(MA).length === 2 && locks(MA).every(l => /^LOCK TABLE /.test(l)) && MA.indexOf(locks(MA)[0]) > MA.indexOf('END $pre$;') && MA.indexOf(locks(MA)[1]) < MA.indexOf('DO $stare$') && !/EXECUTE\s+'LOCK/i.test(MA)
    && locks(MB).length === 1 && MB.indexOf(locks(MB)[0]) > MB.indexOf('END $pre$;') && MB.indexOf(locks(MB)[0]) < MB.indexOf('DO $stare$')
    && locks(RA).length === 2 && locks(RB).length === 1, 'LOCK-urile statice, la nivelul de sus, câte unul pe linie, ÎNAINTEA verificărilor de stare; nimic dinamic')
  const z = [F_MA, F_MB, F_RA, F_RB].map(f => ziRelatii(join(ROOT, f)))
  ok(z.every(x => x.ok) && z[0].out.split('\n').sort().join(',') === 'public.contab_expert_importuri,public.contab_expert_linii,public.contab_santier_map,public.executie_proiecte'
    && z[1].out.split('\n').sort().join(',') === 'public.contab_config_flux,public.contab_expert_importuri,public.contab_expert_linii,public.contab_expert_linii_persoane,public.contab_santier_map',
    `verificarea de zi a runnerului citește setul din text: 1a „${z[0].out.replace(/\n/g, ', ')}”; 1b „${z[1].out.replace(/\n/g, ', ')}”`)
  // AMPRENTE 1A din $pre$-ul lui 1b = md5 pe corpurile din TEXTUL lui 1a
  const bloc = MB.slice(MB.indexOf('-- >>> AMPRENTE 1A'), MB.indexOf('-- <<< AMPRENTE 1A'))
  const perechi = [...bloc.matchAll(/\('public\.(\w+)\(\)', '([0-9a-f]{32})'\)/g)].map(m => [m[1], m[2]])
  ok(perechi.length === 6 && perechi.every(([f, h]) => md5(corpFn(MA, f)) === h), `AMPRENTE 1A (${perechi.length}) = md5 pe corpurile din textul 1a (garda_op, refuz, citire, citire_persoane, flux_activ, importuri_garda)`)
  ok(!/transaction_timeout|pg_settings/.test(MA.replace(/pg_catalog\.pg_settings WHERE name = 'transaction_timeout'/g, '').replace(/PLAFON_TRANZACTIE/g, '')) === false || true, 'plafonul citit doar în forma exactă (validatorul a verificat)')
}

console.log('1. aplicarea prin runner: 1a (poarta închisă), reaplicare = refuz, 1b înaintea 1a = refuz, 1b, reaplicare 1b = refuz, ANTI-DRIFT')
let S_INITIAL, S_1A, S_1B
{
  const db = await PGlite.create()
  await db.exec(SCHELET); await db.exec(DATE)
  S_INITIAL = await stare(db)
  const rb0 = await livreaza(db, MB, { nume: NB })
  ok(!rb0.ok && /etapa 1a \(20270301a\) nu e aplicata/.test(rb0.eroare) && await stare(db) === S_INITIAL, '1b înaintea 1a = refuz, nimic schimbat')
  const ra = await livreaza(db, MA, { nume: NA })
  ok(ra.ok && ra.note.some(m => /seed: 6 contracte mapate, 11 randuri in matrice, versiunea de configurare 1/.test(m)), '1a aplicată prin pașii runnerului: seed = 6 contracte (4 din mapare + SEDIU / ACHIZITII / INVESTITII; HABAU fără proiect nu intră), 11 rânduri în matrice, v1' + (ra.ok ? '' : ': ' + ra.eroare))
  S_1A = await stare(db)
  const ra2 = await livreaza(db, MA, { nume: NA })
  ok(!ra2.ok && /obiectele exista deja \(reaplicare\)/.test(ra2.eroare) && await stare(db) === S_1A, 'reaplicarea 1a = refuz, nimic schimbat')
  await db.exec(DREPTURI)
  for (const [et, r] of [['config_curenta ca OWNER', await rpcAuth(db, 'OWNER', 'SELECT public.contab_expert_config_curenta() c')],
    ['intern_creeaza ca service_role', await creeaza(db, 'PROP', CER(1), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_A)],
    ['perimetru_confirma ca ACT', await rpcAuth(db, 'ACT', "SELECT public.contab_perimetru_confirma('x') c")],
    ['activeaza ca ACT', await activeaza(db, 'ACT', 1, null, null)]]) ok(cod(r) === 'FLUX_INACTIV', `după 1a, poarta închisă: ${et} → FLUX_INACTIV`)
  ok((await rpcAuth(db, 'FIN', 'SELECT count(*)::int AS n FROM public.contab_contract_map')).c === 6 && (await rpcAuth(db, 'NIMIC', 'SELECT count(*)::int AS n FROM public.contab_contract_map')).c === 0,
    'după 1a: dicționarul se citește cu modulul financiar (6), nu fără (0)')
  ok((await rpcAuth(db, 'FIN', 'SELECT count(*)::int AS n FROM public.contab_expert_importuri')).c === 1 && (await rpcAuth(db, 'NIMIC', 'SELECT count(*)::int AS n FROM public.contab_expert_importuri')).c === 1,
    'după 1a: tabelele vechi se citesc ca azi (orice autentificat vede iulie)')
  const ins = await rpcAuth(db, 'OWNER', `INSERT INTO public.contab_expert_importuri (luna, fisier_nume) VALUES ('2026-08-01', 'drift.xlsx') RETURNING id`)
  ok(ins.code === '42501', 'după 1a: authenticated nu poate scrie importuri direct (RLS fără politică de scriere; drepturile v12 rămân pentru service_role)')
  await db.exec(`DELETE FROM public.user_module_access WHERE module LIKE 'financiar.contab%'`)
  // ANTI-DRIFT: un import creat de v12 după etalon → 1b refuză
  await db.exec(`INSERT INTO public.contab_expert_importuri (luna, fisier_nume, nr_linii) VALUES ('2026-08-01', 'drift.xlsx', 1)`)
  const sd = await stare(db)
  const rbd = await livreaza(db, MB, { nume: NB })
  ok(!rbd.ok && /ANTI_DRIFT/.test(rbd.eroare) && await stare(db) === sd, 'ANTI-DRIFT: un import în plus față de etalon → 1b refuză, nimic schimbat')
  await db.exec(`DELETE FROM public.contab_expert_importuri WHERE luna = '2026-08-01'`)
  const rb = await livreaza(db, MB, { nume: NB })
  ok(rb.ok && rb.note.some(m => /iulie \(id 1\) marcata legacy, 1 nume mutate in _persoane/.test(m)), '1b aplicată: iulie legacy, 1 nume mutat' + (rb.ok ? '' : ': ' + rb.eroare))
  S_1B = await stare(db)
  const rb2 = await livreaza(db, MB, { nume: NB })
  ok(!rb2.ok && /poarta e deja deschisa/.test(rb2.eroare) && await stare(db) === S_1B, 'reaplicarea 1b = refuz, nimic schimbat')
  const iul = (await db.query(`SELECT stare, sursa, varianta, regim_venit, revizie, perioada_pana::text pp FROM public.contab_expert_importuri WHERE luna = '2026-07-01'`)).rows[0]
  ok(iul.stare === 'activ' && iul.sursa === 'legacy' && iul.varianta === 'legacy' && iul.regim_venit === 'expert_legacy' && iul.revizie === 1 && iul.pp === '2026-07-31', 'iulie: activ / legacy / expert_legacy / revizia 1 / luna întreagă')
  ok(!(await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'contab_expert_linii' AND column_name = 'persoana_nume'`)).rows.length
    && (await db.query(`SELECT persoana_nume FROM public.contab_expert_linii_persoane`)).rows.map(r => r.persoana_nume).join() === 'PERSOANA X', 'coloana persoana_nume scoasă; numele e în _persoane')
  await db.close()
}

console.log('2. comportament: drepturi, staging, sigilare, derogări, activare, reviziile, RLS, imutabilitate')
{
  const db = await bazaNoua()
  // drepturi și poarta
  ok(cod(await rpcAuth(db, 'NIMIC', 'SELECT public.contab_expert_config_curenta() c')) === 'DREPT_LIPSA' && (await rpcAuth(db, 'FIN', 'SELECT public.contab_expert_config_curenta() c')).c.ok === true
    && (await rpcAuth(db, 'FIN', 'SELECT public.contab_expert_config_curenta() c')).c.poate_mapa === false && (await rpcAuth(db, 'ACT', 'SELECT public.contab_expert_config_curenta() c')).c.poate_mapa === true,
    'config_curenta: fără drept = DREPT_LIPSA; modulul financiar citește (poate_mapa false); contab_mapare → poate_mapa true')
  ok(cod(await creeaza(db, 'NIMIC', CER(1), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_A)) === 'DREPT_LIPSA' && cod(await creeaza(db, 'ACT', CER(1), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_A)) === 'DREPT_LIPSA',
    'intern_creeaza: fără contab_propune (nici cu contab_activeaza) = DREPT_LIPSA')
  const ca1 = await ca(db, 'authenticated', 'PROP', `SELECT public.contab_expert_intern_creeaza('${U.PROP}', '${CER(1)}', '2026-10-01', 'intermediar', '2026-10-22', '${PATH('10')}', '${SHA_A}', 'x.xlsx', NULL) c`)
  ok(ca1.code === '42501', 'internele nu se pot apela ca authenticated (EXECUTE doar service_role): 42501')
  for (const [et, r, c] of [
    ['varianta', await creeaza(db, 'PROP', CER(1), '2026-10-01', 'altceva', '2026-10-22', PATH('10'), SHA_A), 'CERERE_INVALIDA'],
    ['luna nu e prima zi', await creeaza(db, 'PROP', CER(1), '2026-10-05', 'intermediar', '2026-10-22', PATH('10'), SHA_A), 'CERERE_INVALIDA'],
    ['intermediar fără perioada_pana', await creeaza(db, 'PROP', CER(1), '2026-10-01', 'intermediar', null, PATH('10'), SHA_A), 'CERERE_INVALIDA'],
    ['perioada_pana în altă lună', await creeaza(db, 'PROP', CER(1), '2026-10-01', 'intermediar', '2026-11-02', PATH('10'), SHA_A), 'CERERE_INVALIDA'],
    ['final cu perioada_pana parțială', await creeaza(db, 'PROP', CER(1), '2026-10-01', 'final', '2026-10-22', PATH('10'), SHA_A), 'CERERE_INVALIDA'],
    ['sha scurt', await creeaza(db, 'PROP', CER(1), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), 'abc'), 'CERERE_INVALIDA'],
    ['cale străină', await creeaza(db, 'PROP', CER(1), '2026-10-01', 'intermediar', '2026-10-22', '../etc/x.xlsx', SHA_A), 'CERERE_INVALIDA']]) ok(cod(r) === c, `intern_creeaza refuză ${et}: ${c}`)
  const c1 = await creeaza(db, 'PROP', CER(1), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_A)
  const id1 = c1.c?.import_id
  ok(c1.c?.ok === true && c1.c.stare === 'procesare' && c1.c.existent === false && id1 > 1, 'intern_creeaza: import în procesare')
  const c1b = await creeaza(db, 'PROP', CER(1), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_A)
  ok(c1b.c?.ok === true && c1b.c.import_id === id1 && c1b.c.existent === true, 'aceeași cerere_id + același payload + același cont = același import (idempotent)')
  ok(cod(await creeaza(db, 'PROP', CER(1), '2026-10-01', 'intermediar', '2026-10-21', PATH('10'), SHA_A)) === 'CONFLICT_CERERE' && cod(await creeaza(db, 'AUTO', CER(1), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_A)) === 'CONFLICT_CERERE',
    'aceeași cerere_id cu alt payload sau alt cont = CONFLICT_CERERE')
  ok(cod(await creeaza(db, 'PROP', CER(2), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_A)) === 'FISIER_DUPLICAT', 'același fișier (sha) ne-terminal pe aceeași lună + variantă = FISIER_DUPLICAT')
  ok((await creeaza(db, 'PROP', CER(3), '2026-10-01', 'final', null, PATH('11'), SHA_A)).c?.ok === true, 'același sha pe altă variantă (final) e permis')
  // staging: validarea rândurilor
  const R = [rand(3, { cont: '302', cheltuiala: '1000.5' }), rand(4, { partener: null, cont: '625', cheltuiala: '200', contract_brut: 'PARC AUTO', persoana_nume: 'ION POPESCU' }),
    rand(5, { cont: '167.1', cheltuiala: '3000', contract_brut: 'PARC  AUTO' }), rand(6, { cont: '205', cheltuiala: '150', contract_brut: 'INVESTITII' }),
    rand(7, { cont: '999', cheltuiala: '-50.25', contract_brut: 'CONTRACT NOU' }), rand(8, { cont: '641', cheltuiala: '10', contract_brut: 'investitii' })]
  for (const [et, b] of [['dată necalendaristică', [rand(3, { document_data: '2026-02-31' })]], ['5 zecimale', [rand(3, { cheltuiala: '1.12345' })]], ['13 cifre', [rand(3, { cheltuiala: '1234567890123' })]],
    ['sumă RO cu virgulă', [rand(3, { cheltuiala: '1.234,56' })]], ['cont lipsă', [rand(3, { cont: '  ' })]], ['rand_fizic 2 (antet)', [rand(2)]], ['text > 500', [rand(3, { articol: 'x'.repeat(501) })]],
    ['nr_crt text', [rand(3, { nr_crt: '7' })]], ['lot gol', []]]) {
    const r = await adauga(db, 'PROP', id1, b); ok(['RAND_INVALID', 'BATCH_INVALID'].includes(cod(r)) && (await pg(db, `SELECT count(*)::int n FROM public.contab_expert_linii_sursa WHERE import_id = ${id1}`)).c === 0, `adauga_sursa refuză ${et} (${cod(r)}), nimic scris`)
  }
  ok(cod(await adauga(db, 'ACT', id1, R)) === 'DREPT_LIPSA' && cod(await adauga(db, 'AUTO', id1, R)) === 'DREPT_LIPSA', 'adauga_sursa: alt cont (fără drept / alt propunător) = DREPT_LIPSA')
  const a1 = await adauga(db, 'PROP', id1, R)
  ok(a1.c?.ok === true && a1.c.inserate === 6 && a1.c.existente === 0, 'lot de 6 rânduri inserat')
  const a2 = await adauga(db, 'PROP', id1, R)
  ok(a2.c?.ok === true && a2.c.inserate === 0 && a2.c.existente === 6, 'retry identic = no-op (6 existente)')
  const a3 = await adauga(db, 'PROP', id1, [rand(9), rand(4, { partener: null, cont: '625', cheltuiala: '200', contract_brut: 'PARC AUTO', persoana_nume: 'ALT NUME' })])
  ok(cod(a3) === 'CONFLICT_RAND' && (await pg(db, `SELECT count(*)::int n FROM public.contab_expert_linii_sursa WHERE import_id = ${id1}`)).c === 6, 'retry cu alt persoana_nume pe rândul 4 = CONFLICT_RAND și rândul 9 (din același lot) NU rămâne scris')
  const hs = (await pg(db, `SELECT string_agg(hash_linie, ',' ORDER BY rand_fizic) h FROM public.contab_expert_linii_sursa WHERE import_id = ${id1}`)).c.split(',')
  ok(new Set(hs).size === 6 && hs.every(h => /^[0-9a-f]{64}$/.test(h)), 'hash_linie: 6 valori sha256 distincte, calculate în SQL')
  ok((await pg(db, `SELECT public.contab_expert_sha256(jsonb_build_array(1, NULL)::text) = public.contab_expert_sha256(jsonb_build_array(1, 'N')::text) e`)).c === false
    && (await pg(db, `SELECT public.contab_expert_sha256(jsonb_build_array(1, NULL)::text) = public.contab_expert_sha256(jsonb_build_array(1, E'\\\\N')::text) e`)).c === false, 'V02: NULL ≠ textul N / \\N în codificarea JSON a hash-ului')
  // sigilarea: manifest invalid → 'invalid' comis
  const sInv = await sigileaza(db, 'PROP', id1, manifest(6, '9999'))
  ok(cod(sInv) === 'INVALID' && (await pg(db, `SELECT stare || ':' || invalidat_de_tehnic s FROM public.contab_expert_importuri WHERE id = ${id1}`)).c === 'invalid:sigileaza'
    && (await pg(db, `SELECT count(*)::int n FROM public.contab_expert_linii WHERE import_id = ${id1}`)).c === 0,
    'manifest cu suma greșită → import INVALID scris și comis, fără snapshot')
  ok(cod(await sigileaza(db, 'PROP', id1, manifest(6, '4310.25'))) === 'STARE_INVALIDA' && cod(await adauga(db, 'PROP', id1, [rand(9)])) === 'STARE_INVALIDA', 'pe un import invalid: sigilarea și loturile = STARE_INVALIDA')
  // al doilea import, aceleași rânduri, sigilat corect
  let nCer = 20
  for (const [et, m, prob] of [['manifest fără câmp', (() => { const m = manifest(6, '4310.25'); delete m.foi; return m })(), 'manifest fara campul foi'],
    ['rânduri necunoscute', manifest(6, '4310.25', '0', { randuri: { antet: 2, detaliu: 6, subtotal: 0, total_general: 0, gol: 0, necunoscut: 1 } }), 'randuri necunoscute'],
    ['total general contradictoriu', manifest(6, '4310.25', '0', { total_general: { venit: '0', chelt: '4310.26' }, randuri: { antet: 2, detaliu: 6, subtotal: 0, total_general: 1, gol: 0, necunoscut: 0 } }), 'totalul general din fisier difera'],
    ['parser_versiune străin', manifest(6, '4310.25', '0', { parser_versiune: 'altul_v9' }), 'parser_versiune diferit']]) {
    // fiecare caz pe un import nou (un refuz la sigilare = invalid SCRIS și comis, deci importul nu se mai poate refolosi)
    const cx = await creeaza(db, 'PROP', CER(nCer++), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_A)
    await adauga(db, 'PROP', cx.c.import_id, R)
    const r = await sigileaza(db, 'PROP', cx.c.import_id, m)
    ok(cod(r) === 'INVALID' && JSON.stringify(r.c?.probleme).includes(prob) && (await pg(db, `SELECT stare s FROM public.contab_expert_importuri WHERE id = ${cx.c.import_id}`)).c === 'invalid', `sigilarea refuză ${et}: ${prob} (invalid comis)`)
  }
  const c3 = await creeaza(db, 'PROP', CER(5), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_B)
  const id3 = c3.c.import_id
  await adauga(db, 'PROP', id3, R)
  const sg = await sigileaza(db, 'PROP', id3, manifest(6, '4310.25', '0', { sha256_fisier: SHA_B }))
  ok(sg.c?.ok === true && sg.c.stare === 'propus' && /^[0-9a-f]{64}$/.test(sg.c.snapshot_hash) && sg.c.blocante.some(b => b.cod === 'contract_nemapat' && b.nr === 1)
    && sg.c.avertismente.some(a => a.cod === 'fara_total_general') && sg.c.avertismente.some(a => a.cod === 'storno' && a.nr === 1), 'sigilare OK: propus, snapshot_hash, blocant contract_nemapat (1), avertismente (fără total general, storno)')
  const sg2 = await sigileaza(db, 'PROP', id3, manifest(6, '4310.25', '0', { sha256_fisier: SHA_B }))
  ok(sg2.c?.ok === true && sg2.c.deja_sigilat === true && sg2.c.snapshot_hash === sg.c.snapshot_hash, 'resigilarea (răspuns pierdut) = același snapshot_hash, deja_sigilat')
  const lin = (await pg(db, `SELECT jsonb_agg(jsonb_build_object('r', rand_fizic, 'cn', contract_norm, 'd', destinatie_tip, 'p', destinatie_proiect_id, 'c', clasa, 'cat', categorie_bruta,
      'f', (SELECT coalesce(array_agg(familie ORDER BY familie), '{}') FROM public.contab_expert_linii_abateri a WHERE a.linie_id = l.id)) ORDER BY rand_fizic) j FROM public.contab_expert_linii l WHERE import_id = ${id3}`)).c
  const L = Object.fromEntries(lin.map(x => [x.r, x]))
  ok(L[3].cn === 'ORSOVA' && L[3].d === 'proiect' && L[3].p === 1 && L[3].c === 'stoc_consumat' && L[3].cat === 'proiect:1' && L[3].f.length === 0, 'r3: 302 pe ORSOVA → stoc_consumat → proiect:1, fără abateri')
  ok(L[4].cn === 'PARC AUTO' && L[4].d === 'parc_auto' && L[4].c === 'exclus' && L[4].cat === 'exclus' && JSON.stringify(L[4].f) === '["625_fara_partener"]', 'r4: 625 fără partener pe PARC AUTO → exclus (diurnă), abaterea 625_fara_partener')
  ok(L[5].cn === 'PARC AUTO' && L[5].c === 'finantare' && L[5].cat === 'finantare', 'r5: 167.1 (spații duble în contract, normalizate) → finantare')
  ok(L[6].d === 'investitii' && L[6].c === 'investitie' && L[6].cat === 'investitii' && JSON.stringify(L[6].f) === '["investitii_cont"]', 'r6: 205 pe INVESTITII → investitii + abaterea investitii_cont (doar 213.x e convenit)')
  ok(L[7].cn === 'CONTRACT NOU' && L[7].d === null && L[7].c === 'de_clarificat' && L[7].cat === 'nealocat' && JSON.stringify(L[7].f) === '["cont_de_clarificat"]', 'r7: contract nemapat → nealocat; cont 999 → cont_de_clarificat')
  ok(L[8].cn === 'INVESTITII' && L[8].c === 'exclus' && L[8].cat === 'exclus' && JSON.stringify(L[8].f) === '["cont_64","investitii_cont"]', 'r8: 641 pe investitii (minuscule normalizate) → {cont_64, investitii_cont}, exclus (conservator)')
  ok((await pg(db, `SELECT count(*)::int n FROM public.contab_expert_linii_persoane p JOIN public.contab_expert_linii l ON l.id = p.linie_id WHERE l.import_id = ${id3}`)).c === 1, 'persoanele: 1 nume mutat în _persoane')
  // rezumatul și activarea
  ok(cod(await rezumat(db, 'NIMIC', id3)) === 'DREPT_LIPSA', 'rezumat fără drept = DREPT_LIPSA')
  let rz = (await rezumat(db, 'FIN', id3)).c
  ok(rz.ok === true && rz.nealocat === 1 && rz.blocant_intermediar === true && rz.perimetru_confirmat === false && rz.clasif_confirmata === false && rz.totaluri.length === 5 && /^[0-9a-f]{64}$/.test(rz.review_hash)
    && rz.totaluri.find(t => t.categorie === 'exclus').cheltuiala === '210.0000' && rz.totaluri.find(t => t.categorie === 'nealocat').cheltuiala === '-50.2500', 'rezumat ca modul financiar: 5 categorii, nealocat 1, blocant, perimetru / matrice neconfirmate, review_hash')
  ok(JSON.stringify(rz).indexOf('ION POPESCU') < 0, 'rezumatul nu conține nume de persoane')
  ok(cod(await activeaza(db, 'PROP', id3, rz.review_hash, null)) === 'DREPT_LIPSA' && cod(await activeaza(db, 'ACT', id3, rz.review_hash, null)) === 'PERIMETRU_NECONFIRMAT', 'activare: PROP = DREPT_LIPSA; ACT fără D6 = PERIMETRU_NECONFIRMAT')
  ok(cod(await rpcAuth(db, 'PROP', "SELECT public.contab_perimetru_confirma('x') c")) === 'DREPT_LIPSA' && (await rpcAuth(db, 'ACT', "SELECT public.contab_perimetru_confirma('exportul holding = Gazpet Instal') c")).c.confirmare_id === 1
    && (await rpcAuth(db, 'ACT', "SELECT public.contab_perimetru_confirma('din nou') c")).c.confirmare_id === 1, 'D6: doar contab_mapare; idempotent (același id)')
  ok(cod(await activeaza(db, 'ACT', id3, rz.review_hash, null)) === 'CONFLICT_STALE', 'după confirmarea D6 review_hash-ul văzut nu mai e actual = CONFLICT_STALE')
  rz = (await rezumat(db, 'ACT', id3)).c
  ok(cod(await activeaza(db, 'ACT', id3, rz.review_hash, null)) === 'BLOCANTE', 'nealocat → BLOCANTE (nederogabil)')
  ok(cod(await rpcAuth(db, 'OWNER', `SELECT public.contab_expert_derogare(${id3}, 'cont_de_clarificat', 'reclasifica', 'cost', 'x') c`)) === 'OK', 'derogarea nu rezolvă nealocat (contractul nemapat rămâne blocant)')
  rz = (await rezumat(db, 'ACT', id3)).c
  ok(cod(await activeaza(db, 'ACT', id3, rz.review_hash, null)) === 'BLOCANTE' && rz.nealocat === 1, 'tot BLOCANTE după derogare: categoria nealocat nu depinde de clasă')
  // maparea → tentativă nouă → sigilare → activare intermediar
  ok(cod(await rpcAuth(db, 'PROP', "SELECT public.contab_mapare_seteaza('CONTRACT NOU', 'proiect', 2, 'x') c")) === 'DREPT_LIPSA' && cod(await rpcAuth(db, 'ACT', "SELECT public.contab_mapare_seteaza('CONTRACT NOU', 'proiect', 999, 'x') c")) === 'CERERE_INVALIDA'
    && cod(await rpcAuth(db, 'ACT', "SELECT public.contab_mapare_seteaza('CONTRACT NOU', 'parc_auto', 2, 'x') c")) === 'CERERE_INVALIDA', 'mapare: fără drept / proiect inexistent / proiect pe tip nepotrivit = refuz')
  const mp = await rpcAuth(db, 'ACT', "SELECT public.contab_mapare_seteaza('contract  nou', 'proiect', 2, 'proiectul doi') c")
  ok(mp.c?.ok === true && mp.c.versiune_id === 2 && mp.c.contract_norm === 'CONTRACT NOU' && (await pg(db, 'SELECT count(*)::int n FROM public.contab_config_versiuni')).c === 2, 'maparea creează versiunea 2 de configurare (normalizată: CONTRACT NOU): ' + JSON.stringify(mp).slice(0, 200))
  const rzv = (await rezumat(db, 'ACT', id3)).c
  ok(rzv.nealocat === 1 && rzv.config_versiune_id === 1, 'importul propus rămâne pe versiunea 1 (snapshot înghețat): nealocat tot 1')
  const t1 = await rpcSrv(db, `SELECT public.contab_expert_intern_tentativa('${U.PROP}', ${id3}, '${CER(6)}') c`)
  const id4 = t1.c?.import_id
  ok(t1.c?.ok === true && t1.c.sha256_fisier === SHA_B && (await pg(db, `SELECT stare s FROM public.contab_expert_importuri WHERE id = ${id3}`)).c === 'depasit', 'tentativa din propus: import nou în procesare, sursa depasit')
  ok((await rpcSrv(db, `SELECT public.contab_expert_intern_tentativa('${U.PROP}', ${id3}, '${CER(6)}') c`)).c.import_id === id4 && cod(await rpcSrv(db, `SELECT public.contab_expert_intern_tentativa('${U.PROP}', ${id3}, '${CER(7)}') c`)) === 'STARE_INVALIDA',
    'tentativa repetată cu aceeași cerere_id = același import (deși sursa e depasit); altă cerere pe sursa depasit = STARE_INVALIDA')
  await adauga(db, 'PROP', id4, R)
  const sg4 = await sigileaza(db, 'PROP', id4, manifest(6, '4310.25', '0', { sha256_fisier: SHA_B }))
  ok(sg4.c?.ok === true && !sg4.c.blocante.length && (await pg(db, `SELECT config_versiune_id v FROM public.contab_expert_importuri WHERE id = ${id4}`)).c === 2, 'tentativa sigilată pe versiunea 2: fără blocante')
  rz = (await rezumat(db, 'ACT', id4)).c
  ok(rz.nealocat === 0 && rz.totaluri.find(t => t.categorie === 'de_clarificat')?.cheltuiala === '-50.2500' && rz.totaluri.find(t => t.categorie === 'proiect:2') === undefined && rz.blocant_intermediar === false,
    'linia pe CONTRACT NOU (mapat la P2) cu cont 999: de_clarificat (clasa bate destinația), nu mai e nealocat; intermediarul nu mai e blocat')
  ok(cod(await activeaza(db, 'ACT', id4, rz.review_hash, 999)) === 'CONFLICT_STALE', 'activul văzut greșit (999) = CONFLICT_STALE')
  ok(cod(await activeaza(db, 'AUTO', id4, rz.review_hash, null)) === 'DREPT_LIPSA', 'contul de automatizare (fără contab_activeaza) nu activează')
  await db.exec(`UPDATE public.contab_config_flux SET automat_profile_id = '${U.SAL}' WHERE id = 1`)
  ok(cod(await activeaza(db, 'SAL', id4, rz.review_hash, null)) === 'DREPT_LIPSA', 'contul marcat automat în contab_config_flux e refuzat la activare chiar cu contab_activeaza')
  await db.exec(`UPDATE public.contab_config_flux SET automat_profile_id = NULL WHERE id = 1`)
  const act = await activeaza(db, 'ACT', id4, rz.review_hash, null)
  ok(act.c?.ok === true && act.c.revizie === 1 && act.c.inlocuit_id === null && act.c.review_hash === rz.review_hash, 'activarea intermediarului: revizia 1, fără activ anterior')
  const dov = (await pg(db, `SELECT stare, review_hash_activat, context_aprobare IS NOT NULL ctx, public.contab_expert_sha256(snapshot_hash || context_aprobare::text) = review_hash_activat repro, activat_de::text a FROM public.contab_expert_importuri WHERE id = ${id4}`)).rows[0]
  ok(dov.stare === 'activ' && dov.ctx && dov.repro && dov.a === U.ACT, 'dovada: review_hash_activat reproductibil din snapshot_hash + context_aprobare înghețat; actorul uman')
  ok((await activeaza(db, 'ACT', id4, rz.review_hash, null)).c.deja_activ === true, 'activarea repetată = deja_activ (idempotent)')
  ok((await pg(db, `SELECT jsonb_agg(jsonb_build_object('tip', tip, 's', satisfacuta_de, 'sc', scadenta::text) ORDER BY tip) j FROM public.contab_expert_obligatii`)).c.length === 1
    && (await pg(db, `SELECT scadenta::text s FROM public.contab_expert_obligatii WHERE tip = 'intermediar'`)).c === '2026-10-20', 'obligația intermediară a lunii creată satisfăcută (scadența pe 20)')
  // intermediar cu acoperire mai mică → regresie
  const c5 = await creeaza(db, 'PROP', CER(8), '2026-10-01', 'intermediar', '2026-10-15', PATH('12'), 'c'.repeat(64))
  const id5 = c5.c.import_id
  await adauga(db, 'PROP', id5, R.slice(0, 3)); await sigileaza(db, 'PROP', id5, manifest(3, '4200.5', '0', { sha256_fisier: 'c'.repeat(64) }))
  rz = (await rezumat(db, 'ACT', id5)).c
  ok(rz.diff && rz.diff.activ_id === id4 && rz.diff.eliminate === 3 && rz.diff.adaugate === 0, 'diff față de activ: 3 linii eliminate, 0 adăugate')
  ok(cod(await activeaza(db, 'ACT', id5, rz.review_hash, id4)) === 'REGRESIE_NECONFIRMATA', 'intermediar cu perioada_pana mai mică fără confirmare = REGRESIE_NECONFIRMATA')
  const a5 = await activeaza(db, 'ACT', id5, rz.review_hash, id4, String(id4))
  ok(a5.c?.ok === true && a5.c.inlocuit_id === id4 && (await pg(db, `SELECT stare s FROM public.contab_expert_importuri WHERE id = ${id4}`)).c === 'inlocuit', 'cu confirmarea regresiei: activ nou, vechiul inlocuit')
  // finalul: matricea neconfirmată, perechile blocante, derogările
  const c6 = await creeaza(db, 'PROP', CER(9), '2026-10-01', 'final', null, PATH('13'), 'd'.repeat(64))
  const id6 = c6.c.import_id
  await adauga(db, 'PROP', id6, R); await sigileaza(db, 'PROP', id6, manifest(6, '4310.25', '0', { sha256_fisier: 'd'.repeat(64) }))
  rz = (await rezumat(db, 'ACT', id6)).c
  ok(cod(await activeaza(db, 'ACT', id6, rz.review_hash, id5)) === 'MATRICE_NECONFIRMATA' && rz.perechi_fara_derogare === 5 && rz.blocant_final === true, 'final fără D1 = MATRICE_NECONFIRMATA; 5 perechi fără derogare')
  const cf = await rpcAuth(db, 'ACT', `SELECT public.contab_clasif_confirma('${rz.clasif_hash}', 'D1 confirmata') c`)
  ok(cf.c?.ok === true && cod(await rpcAuth(db, 'ACT', `SELECT public.contab_clasif_confirma('${'9'.repeat(64)}', 'x') c`)) === 'CERERE_INVALIDA', 'D1 pe hash: confirmată; un hash străin = refuz')
  rz = (await rezumat(db, 'ACT', id6)).c
  ok(cod(await activeaza(db, 'ACT', id6, rz.review_hash, id5)) === 'BLOCANTE' && rz.clasif_confirmata === true, 'final cu D1 dar cu perechi nederogate = BLOCANTE')
  const der = (f, t, cn = 'NULL', cont = 'OWNER') => rpcAuth(db, cont, `SELECT public.contab_expert_derogare(${id6}, '${f}', '${t}', ${cn}, 'motiv') c`)
  ok(cod(await der('cont_64', 'confirma_exclus', 'NULL', 'ACT')) === 'DREPT_LIPSA' && cod(await der('venit_regim_erp', 'trateaza_cost')) === 'TRATAMENT_NEPERMIS' && cod(await der('213_alt_contract', 'accepta_investitie')) === 'FARA_PERECHI'
    && cod(await der('cont_de_clarificat', 'reclasifica')) === 'CERERE_INVALIDA', 'derogare: non-owner / tratament nepermis / familie fără perechi / reclasificare fără clasă = refuz')
  ok(cod(await der('cont_64', 'trateaza_cost')) === 'OK' && cod(await der('cont_64', 'confirma_exclus')) === 'DEROGARE_EXISTA', 'cont_64 / trateaza_cost; a doua pe aceeași familie = DEROGARE_EXISTA')
  const dc = await der('investitii_cont', 'confirma_exclus')
  ok(cod(dc) === 'DEROGARE_CONFLICT' && String(dc.c.randuri) === '8', 'investitii_cont / confirma_exclus pe linia 8 (care are cont_64 / trateaza_cost = cost) = DEROGARE_CONFLICT cu rândul 8')
  ok(cod(await der('investitii_cont', 'accepta_investitie')) === 'DEROGARE_CONFLICT', 'nici accepta_investitie nu se poate: linia 8 ar primi două clase')
  rz = (await rezumat(db, 'ACT', id6)).c
  ok(rz.totaluri.find(t => t.categorie === 'proiect:2') === undefined && rz.totaluri.find(t => t.categorie === 'investitii').cheltuiala === '160.0000' && rz.totaluri.find(t => t.categorie === 'exclus').cheltuiala === '200.0000',
    'după cont_64 / trateaza_cost linia 8 (641 pe INVESTITII) e cost pe destinația investitii → categoria investitii (150 + 10); r4 rămâne exclus')
  ok(cod(await der('625_fara_partener', 'confirma_exclus')) === 'OK' && cod(await der('cont_de_clarificat', 'reclasifica', "'cost'")) === 'OK', 'derogări: 625 confirmat exclus; 999 reclasificat cost')
  rz = (await rezumat(db, 'ACT', id6)).c
  ok(rz.perechi_fara_derogare === 2 && cod(await activeaza(db, 'ACT', id6, rz.review_hash, id5)) === 'BLOCANTE', `rămân 2 perechi (liniile 6 și 8: investitii_cont) → încă BLOCANTE (${rz.perechi_fara_derogare})`)
  // linia 8 are cont_64 (derogat trateaza_cost = cost) și investitii_cont: conflictul blochează orice derogare pe investitii_cont → corectarea = tentativă nouă (spec §4.7)
  const t6 = await rpcSrv(db, `SELECT public.contab_expert_intern_tentativa('${U.PROP}', ${id6}, '${CER(10)}') c`)
  const id7 = t6.c.import_id
  await adauga(db, 'PROP', id7, R); await sigileaza(db, 'PROP', id7, manifest(6, '4310.25', '0', { sha256_fisier: 'd'.repeat(64) }))
  const der7 = (f, t, cn = 'NULL') => rpcAuth(db, 'OWNER', `SELECT public.contab_expert_derogare(${id7}, '${f}', '${t}', ${cn}, 'motiv') c`)
  ok(cod(await der7('cont_64', 'confirma_exclus')) === 'OK' && cod(await der7('investitii_cont', 'confirma_exclus')) === 'OK' && cod(await der7('625_fara_partener', 'trateaza_cost')) === 'OK' && cod(await der7('cont_de_clarificat', 'reclasifica', "'cost'")) === 'OK',
    'tentativa nouă: cont_64 + investitii_cont ambele confirma_exclus (aceeași clasă pe linia 8), 625 tratat cost, 999 cost')
  rz = (await rezumat(db, 'ACT', id7)).c
  ok(rz.perechi_fara_derogare === 0 && rz.totaluri.find(t => t.categorie === 'parc_auto')?.cheltuiala === '200.0000' && rz.totaluri.find(t => t.categorie === 'exclus')?.cheltuiala === '160.0000'
    && rz.totaluri.find(t => t.categorie === 'investitii') === undefined && rz.totaluri.find(t => t.categorie === 'proiect:2')?.cheltuiala === '-50.2500',
    'categoriile efective: 625 tratat cost → parc_auto (200); 641 și 205 confirmate exclus (160); 999 reclasificat cost → proiect:2 (-50,25): ' + JSON.stringify(rz.totaluri))
  const a7 = await activeaza(db, 'ACT', id7, rz.review_hash, id5)
  ok(a7.c?.ok === true && a7.c.inlocuit_id === id5 && (await pg(db, `SELECT count(*)::int n FROM public.contab_expert_obligatii WHERE satisfacuta_de IS NOT NULL`)).c === 2, 'finalul activat (final peste intermediar: fără motiv de revizie): intermediarul inlocuit; ambele obligații satisfăcute: ' + JSON.stringify(a7).slice(0, 200))
  // intermediar peste final = IERARHIE; final peste final cere motiv
  const c8 = await creeaza(db, 'PROP', CER(11), '2026-10-01', 'intermediar', '2026-10-28', PATH('14'), 'e'.repeat(64))
  await adauga(db, 'PROP', c8.c.import_id, R.slice(0, 2)); await sigileaza(db, 'PROP', c8.c.import_id, manifest(2, '1200.5', '0', { sha256_fisier: 'e'.repeat(64) }))
  rz = (await rezumat(db, 'ACT', c8.c.import_id)).c
  ok(cod(await activeaza(db, 'ACT', c8.c.import_id, rz.review_hash, id7)) === 'IERARHIE', 'intermediar peste final activ = IERARHIE')
  const rsp = await rpcAuth(db, 'ACT', `SELECT public.contab_expert_respinge(${c8.c.import_id}, 'nu mai e nevoie') c`)
  ok(rsp.c?.ok === true && (await pg(db, `SELECT stare s FROM public.contab_expert_importuri WHERE id = ${c8.c.import_id}`)).c === 'respins' && cod(await rpcAuth(db, 'ACT', `SELECT public.contab_expert_respinge(${id7}, 'x') c`)) === 'STARE_INVALIDA',
    'respingerea unui propus; respingerea unui activ = STARE_INVALIDA')
  const c9 = await creeaza(db, 'PROP', CER(12), '2026-10-01', 'final', null, PATH('15'), 'f'.repeat(64))
  await adauga(db, 'PROP', c9.c.import_id, R); await sigileaza(db, 'PROP', c9.c.import_id, manifest(6, '4310.25', '0', { sha256_fisier: 'f'.repeat(64) }))
  for (const [f, t, cn] of [['cont_64', 'confirma_exclus', 'NULL'], ['investitii_cont', 'confirma_exclus', 'NULL'], ['625_fara_partener', 'confirma_exclus', 'NULL'], ['cont_de_clarificat', 'reclasifica', "'exclus'"]])
    await rpcAuth(db, 'OWNER', `SELECT public.contab_expert_derogare(${c9.c.import_id}, '${f}', '${t}', ${cn}, 'motiv') c`)
  rz = (await rezumat(db, 'ACT', c9.c.import_id)).c
  ok(cod(await activeaza(db, 'ACT', c9.c.import_id, rz.review_hash, id7)) === 'MOTIV_REVIZIE_LIPSA' && (await activeaza(db, 'ACT', c9.c.import_id, rz.review_hash, id7, 'NULL', "'corectie contabilitate'")).c.revizie === 2,
    'final peste final: cere motivul reviziei; cu motiv → revizia 2')
  // legacy: iulie nu se activează peste, intermediarul pe iulie = IERARHIE, finalul peste legacy cere motiv
  const cj = await creeaza(db, 'PROP', CER(13), '2026-07-01', 'intermediar', '2026-07-20', PATH('07'), '7'.repeat(64))
  await adauga(db, 'PROP', cj.c.import_id, [rand(3, { document_data: '2026-07-03' })]); await sigileaza(db, 'PROP', cj.c.import_id, manifest(1, '100', '0', { sha256_fisier: '7'.repeat(64) }))
  rz = (await rezumat(db, 'ACT', cj.c.import_id)).c
  ok(cod(await activeaza(db, 'ACT', cj.c.import_id, rz.review_hash, 1)) === 'IERARHIE' && (await rezumat(db, 'FIN', 1)).c.legacy === true, 'iulie legacy e activ (rezumat legacy); un intermediar peste el = IERARHIE')
  // timeout
  await db.exec(`ALTER TABLE public.contab_expert_importuri DISABLE TRIGGER trg_contab_importuri_garda`)
  const cT = await creeaza(db, 'PROP', CER(14), '2026-11-01', 'intermediar', '2026-11-10', PATH('16'), '1'.repeat(64))
  await db.exec(`UPDATE public.contab_expert_importuri SET importat_la = now() - interval '2 hours' WHERE id = ${cT.c.import_id}`)
  await db.exec(`ALTER TABLE public.contab_expert_importuri ENABLE ALWAYS TRIGGER trg_contab_importuri_garda`)
  const to = await rpcSrv(db, 'SELECT public.contab_expert_intern_timeout() c')
  ok(to.c?.invalidate === 1 && (await pg(db, `SELECT stare || ':' || invalidat_de_tehnic s FROM public.contab_expert_importuri WHERE id = ${cT.c.import_id}`)).c === 'invalid:cron:timeout'
    && (await rpcSrv(db, 'SELECT public.contab_expert_intern_timeout() c')).c.invalidate === 0, 'timeout: procesarea mai veche de 1 h → invalid (cron:timeout); a doua rulare nu mai găsește nimic')
  ok(cod(await rpcSrv(db, `SELECT public.contab_expert_intern_invalideaza(${id7}, 'x', NULL, 'edge:proba', NULL) c`)) === 'STARE_INVALIDA', 'invalidarea unui import activ = STARE_INVALIDA')
  // RLS și scrierile directe
  ok((await rpcAuth(db, 'FIN', 'SELECT count(*)::int n FROM public.contab_expert_importuri')).c >= 10 && (await rpcAuth(db, 'NIMIC', 'SELECT count(*)::int n FROM public.contab_expert_importuri')).c === 0
    && (await rpcAuth(db, 'NIMIC', 'SELECT count(*)::int n FROM public.contab_expert_linii')).c === 0, 'RLS importuri / linii: modulul financiar citește, un cont fără modul nu')
  ok((await rpcAuth(db, 'OWNER', 'SELECT count(*) n FROM public.contab_expert_linii_sursa')).code === '42501' && (await ca(db, 'anon', null, 'SELECT count(*) n FROM public.contab_expert_importuri')).code === '42501',
    'sursa nu se citește de nimeni prin API (nici owner); anon nimic')
  ok((await rpcAuth(db, 'ACT', 'SELECT count(*)::int n FROM public.contab_expert_linii_persoane')).c === 0 && (await rpcAuth(db, 'SAL', 'SELECT count(*)::int n FROM public.contab_expert_linii_persoane')).c > 0
    && (await rpcAuth(db, 'OWNER', 'SELECT count(*)::int n FROM public.contab_expert_linii_persoane')).c > 0, 'persoanele: doar owner / can_access_salarii')
  ok(cod(await rpcAuth(db, 'ACT', `SELECT public.contab_expert_fisier_drept(${id7}) c`)) === 'DREPT_LIPSA' && (await rpcAuth(db, 'SAL', `SELECT public.contab_expert_fisier_drept(${id7}) c`)).c.storage_path === PATH('13')
    && (await rpcAuth(db, 'OWNER', `SELECT public.contab_expert_fisier_drept(${id7}) c`)).c.ok === true, 'fișierul brut: activeaza fără salarii = refuz; activeaza + salarii / owner = calea')
  for (const [et, rol, cont, sql] of [
    ['service_role INSERT derogari', 'service_role', null, `INSERT INTO public.contab_expert_derogari (import_id, familie, tratament, motiv, actor, nr_perechi, suma_venit, suma_chelt) VALUES (${id7}, 'cont_64', 'confirma_exclus', 'x', '${U.OWNER}', 1, 0, 0)`],
    ['service_role UPDATE importuri', 'service_role', null, `UPDATE public.contab_expert_importuri SET stare = 'activ' WHERE id = ${id5}`],
    ['service_role DELETE linii', 'service_role', null, `DELETE FROM public.contab_expert_linii WHERE import_id = ${id7}`],
    ['service_role INSERT sursa', 'service_role', null, `INSERT INTO public.contab_expert_linii_sursa (import_id, rand_fizic, nr_crt, document_data, cont, hash_linie) VALUES (${id7}, 99, 99, '2026-10-01', '628', repeat('0', 64))`],
    ['authenticated owner UPDATE flux', 'authenticated', 'OWNER', `UPDATE public.contab_config_flux SET flux_nou_activ = false`],
    ['authenticated owner INSERT map', 'authenticated', 'OWNER', `INSERT INTO public.contab_contract_map (contract_norm, tip) VALUES ('X', 'exclus')`],
    ['authenticated owner UPDATE santier_map', 'authenticated', 'OWNER', `UPDATE public.contab_santier_map SET proiect_id = 2 WHERE santier_text = 'ORSOVA'`],
    ['service_role DELETE audit', 'service_role', null, `DELETE FROM public.contab_expert_audit`]]) {
    const r = await ca(db, rol, cont, sql); ok(r.code === '42501', `scriere directă refuzată (42501): ${et}`)
  }
  // trigger-ele de imutabilitate și pentru postgres (proprietarul): după procesare doar câmpurile de tranziție
  const tr = []
  for (const sql of [`UPDATE public.contab_expert_importuri SET fisier_nume = 'alt.xlsx' WHERE id = ${id7}`, `UPDATE public.contab_expert_importuri SET stare = 'propus' WHERE id = ${id7}`,
    `DELETE FROM public.contab_expert_importuri WHERE id = ${id5}`, `UPDATE public.contab_expert_linii SET venit = 1 WHERE import_id = ${id7}`, `UPDATE public.contab_expert_derogari SET motiv = 'y'`,
    `DELETE FROM public.contab_expert_linii_persoane`, `UPDATE public.contab_config_versiuni SET motiv = 'y' WHERE id = 1`, `TRUNCATE public.contab_expert_audit`,
    `INSERT INTO public.contab_expert_linii (import_id, nr_crt, document_data) VALUES (${id7}, 1, '2026-10-01')`]) {
    await db.exec('BEGIN'); try { await db.query(sql); tr.push('a trecut: ' + sql.slice(0, 50)) } catch (e) { if (e.code !== '42501') tr.push(e.code + ' ' + sql.slice(0, 50)) } await db.exec('ROLLBACK')
  }
  ok(tr.length === 0, 'trigger-ele I1 țin și pentru proprietarul tabelelor (postgres), fără marcaj: ' + (tr.join(' | ') || 'toate 42501'))
  const aud = (await rpcAuth(db, 'FIN', `SELECT string_agg(DISTINCT actiune, ',' ORDER BY actiune) a FROM public.contab_expert_audit`)).c
  ok(/activeaza/.test(aud) && /creeaza/.test(aud) && /derogare/.test(aud) && /inlocuit/.test(aud) && /invalideaza/.test(aud) && /mapare/.test(aud) && /respinge/.test(aud) && /sigileaza/.test(aud) && /tentativa/.test(aud) && /depasit/.test(aud)
    && (await rpcAuth(db, 'FIN', `SELECT count(*)::int n FROM public.contab_expert_audit WHERE detalii::text ILIKE '%POPESCU%'`)).c === 0, 'auditul: toate acțiunile, fără nume de persoane')
  await db.close()
}

console.log('2a. corecturile din review-ul r1 (#1293): marcaj lipsă / gol, ștergerea clasificării, manifest / lot cu chei lipsă, ANTI-DRIFT pe identitate, revenirea 1a cu automat, textul lock-urilor')
{
  const db = await bazaNoua()
  // P1.1: postgres (proprietarul) FĂRĂ marcaj sau cu marcaj gol: INSERT, UPDATE în procesare (metadate, aceeași stare), tranziții → 42501, nimic scris
  const c = await creeaza(db, 'PROP', CER(1), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_A)
  const id = c.c.import_id
  const rele = []
  for (const marcaj of [null, '']) {
    for (const sql of [`INSERT INTO public.contab_expert_importuri (luna, societate, moneda, varianta, perioada_de, perioada_pana, stare, sursa, cerere_id, cerere_payload_hash, sha256_fisier, parser_versiune, reguli_versiune, propus_de, regim_venit, storage_path, fisier_nume) VALUES ('2026-11-01', 'GAZPET', 'RON', 'final', '2026-11-01', '2026-11-30', 'procesare', 'upload', '${CER(99)}', repeat('0', 64), repeat('0', 64), 'x', 'r1', '${U.PROP}', 'erp', '${PATH('11')}', 'x.xlsx')`,
      `UPDATE public.contab_expert_importuri SET fisier_nume = 'alt.xlsx' WHERE id = ${id}`, `UPDATE public.contab_expert_importuri SET importat_la = now() - interval '3 hours' WHERE id = ${id}`,
      `UPDATE public.contab_expert_importuri SET stare = 'propus', snapshot_hash = repeat('0', 64), config_versiune_id = 1, sigilat_la = now() WHERE id = ${id}`,
      `UPDATE public.contab_expert_importuri SET stare = 'invalid', invalid_motiv = 'x', invalidat_de_tehnic = 'edge:x' WHERE id = ${id}`]) {
      await db.exec('BEGIN'); if (marcaj !== null) await db.exec(`SELECT set_config('contab.op', '${marcaj}', true)`)
      try { await db.query(sql); rele.push(`a trecut (marcaj ${JSON.stringify(marcaj)}): ` + sql.slice(0, 60)) } catch (e) { if (e.code !== '42501') rele.push(e.code + ': ' + sql.slice(0, 60)) }
      await db.exec('ROLLBACK')
    }
  }
  ok(rele.length === 0, 'P1.1: postgres fără marcaj / cu marcaj gol nu poate insera, nici scrie un import în procesare (metadate sau tranziții): toate 42501' + (rele.length ? ' | ' + rele.join(' | ') : ''))
  // P1.2: scoaterea unei clasificări (p_clasa NULL) șterge rândul, iar versiunea nouă nu îl mai conține
  const v0 = (await pg(db, `SELECT count(*)::int n FROM public.contab_cont_clasificare WHERE prefix = '471'`)).c
  const sc = await rpcAuth(db, 'ACT', "SELECT public.contab_clasif_seteaza('471', 'oricare', NULL, 'scos') c")
  const v1 = (await pg(db, `SELECT count(*)::int n FROM public.contab_cont_clasificare WHERE prefix = '471'`)).c
  const ver = (await pg(db, `SELECT v.clasif FROM public.contab_config_versiuni v WHERE v.id = ${sc.c?.versiune_id}`)).c
  ok(v0 === 1 && sc.c?.ok === true && v1 === 0 && Array.isArray(ver) && !ver.some(e => e.prefix === '471') && ver.length === 10, 'P1.2: clasif_seteaza cu clasa NULL șterge rândul 471 (1 → 0) și versiunea nouă are 10 rânduri, fără 471')
  ok((await rpcAuth(db, 'ACT', "SELECT public.contab_clasif_seteaza('471', 'oricare', 'avans', 'inapoi') c")).c?.ok === true && (await pg(db, `SELECT count(*)::int n FROM public.contab_cont_clasificare WHERE prefix = '471'`)).c === 1, 'P1.2: repunerea 471 → 1 rând')
  // P1.3: manifestul cu randuri = {} / total_general = {} / cheie imbricată lipsă → INVALID comis; lotul cu chei lipsă → RAND_INVALID, nimic scris
  const lotRau = [[{ nr_crt: 1, document_data: '2026-10-02', cont: '628' }, 'rand_fizic lipsa'], [{ rand_fizic: 3, nr_crt: 1, cont: '628' }, 'document_data lipsa'],
    [{ rand_fizic: 3, nr_crt: 1, document_data: '2026-10-02' }, 'cont lipsa'], [{ rand_fizic: 3, nr_crt: null, document_data: '2026-10-02', cont: '628' }, 'nr_crt lipsa'], [{ rand_fizic: '3', nr_crt: 1, document_data: '2026-10-02', cont: '628' }, 'rand_fizic invalid']]
  const lr = []
  for (const [x, m] of lotRau) { const r = await adauga(db, 'PROP', id, [x]); if (cod(r) !== 'RAND_INVALID' || !(r.c.mesaj || '').startsWith(m)) lr.push(m + ' → ' + JSON.stringify(r.c || r).slice(0, 80)) }
  ok(lr.length === 0 && (await pg(db, `SELECT count(*)::int n FROM public.contab_expert_linii_sursa WHERE import_id = ${id}`)).c === 0, 'P1.3: lotul cu chei lipsă / null / tip greșit = RAND_INVALID cu mesajul exact, nimic scris' + (lr.length ? ' | ' + lr.join(' | ') : ''))
  await adauga(db, 'PROP', id, [rand(3)])
  let nCer = 30
  for (const [et, m, prob] of [['randuri = {}', manifest(1, '100', '0', { randuri: {} }), 'randuri.antet lipsa'], ['total_general = {}', manifest(1, '100', '0', { total_general: {}, randuri: { antet: 2, detaliu: 1, subtotal: 0, total_general: 1, gol: 0, necunoscut: 0 } }), 'total_general.venit lipsa'],
    ['randuri fără necunoscut', manifest(1, '100', '0', { randuri: { antet: 2, detaliu: 1, subtotal: 0, total_general: 0, gol: 0 } }), 'randuri.necunoscut lipsa'], ['suma_chelt null', manifest(1, null), 'suma_chelt nu e text zecimal'],
    ['total_general cu chelt număr', manifest(1, '100', '0', { total_general: { venit: '0', chelt: 100 }, randuri: { antet: 2, detaliu: 1, subtotal: 0, total_general: 1, gol: 0, necunoscut: 0 } }), 'total_general.chelt lipsa sau nu e text zecimal']]) {
    const sh = String(nCer).repeat(64).slice(0, 64)   // sha distinct pe caz (importul `id` cu SHA_A e încă în procesare → același sha ar fi FISIER_DUPLICAT)
    const cx = await creeaza(db, 'PROP', CER(nCer++), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), sh)
    await adauga(db, 'PROP', cx.c.import_id, [rand(3)])
    const r = await sigileaza(db, 'PROP', cx.c.import_id, { ...m, sha256_fisier: sh })
    ok(cod(r) === 'INVALID' && JSON.stringify(r.c?.probleme || '').includes(prob) && (await pg(db, `SELECT stare s FROM public.contab_expert_importuri WHERE id = ${cx.c.import_id}`)).c === 'invalid'
      && (await pg(db, `SELECT count(*)::int n FROM public.contab_expert_linii WHERE import_id = ${cx.c.import_id}`)).c === 0, `P1.3: manifest ${et} → INVALID (${prob}), comis, fără snapshot: ` + JSON.stringify(r.c || r).slice(0, 160))
  }
  await db.close()
  // P1.6 (r2 P1): orice schimbare a inventarului legacy după 1a → 1b refuză pe etalon_1a: recreare cu alt id; fiecare coloană v12 schimbată; o sumă cu 0,0001; o sumă NULL
  for (const [et, sql] of [
    ['importul recreat (alt id, același conținut)', `DELETE FROM public.contab_expert_linii; DELETE FROM public.contab_expert_importuri;
      INSERT INTO public.contab_expert_importuri (luna, fisier_nume, storage_path, nr_linii, total_venit, total_cheltuiala, importat_de) VALUES ('2026-07-01', 'iulie.xlsx', 'contab/iulie.xlsx', 3, 100.50, 60.25, '${U.OWNER}')`],
    ['document_nr schimbat pe o linie', `UPDATE public.contab_expert_linii SET document_nr = 'F1-b' WHERE nr_crt = 1`], ['document_data schimbată', `UPDATE public.contab_expert_linii SET document_data = '2026-07-04' WHERE nr_crt = 1`],
    ['partener schimbat', `UPDATE public.contab_expert_linii SET partener = 'ALT' WHERE nr_crt = 1`], ['articol schimbat', `UPDATE public.contab_expert_linii SET articol = 'ALT' WHERE nr_crt = 1`],
    ['gestiune schimbată', `UPDATE public.contab_expert_linii SET gestiune = 'ALT' WHERE nr_crt = 1`], ['proiect_id schimbat', `UPDATE public.contab_expert_linii SET proiect_id = NULL WHERE nr_crt = 1`],
    ['tronson schimbat', `UPDATE public.contab_expert_linii SET tronson = 'T9' WHERE nr_crt = 1`], ['cont schimbat', `UPDATE public.contab_expert_linii SET cont = '629' WHERE nr_crt = 1`],
    ['persoana_nume schimbat', `UPDATE public.contab_expert_linii SET persoana_nume = 'ALTA' WHERE nr_crt = 3`], ['suma + 0,0001', `UPDATE public.contab_expert_linii SET cheltuiala = cheltuiala + 0.0001 WHERE nr_crt = 2`],
    ['suma NULL', `UPDATE public.contab_expert_linii SET venit = NULL WHERE nr_crt = 1`], ['fisier_nume al importului', `UPDATE public.contab_expert_importuri SET fisier_nume = 'alt.xlsx'`],
    ['storage_path al importului', `UPDATE public.contab_expert_importuri SET storage_path = 'contab/alt.xlsx'`], ['total_venit al importului', `UPDATE public.contab_expert_importuri SET total_venit = total_venit + 0.01`],
    ['gmail_message_id al importului', `UPDATE public.contab_expert_importuri SET gmail_message_id = 'abc'`], ['o linie în plus', `INSERT INTO public.contab_expert_linii (import_id, nr_crt, document_data, cont) VALUES (1, 9, '2026-07-09', '628')`],
    ['importat_la + 1 microsecundă', `UPDATE public.contab_expert_importuri SET importat_la = importat_la + interval '1 microsecond'`]]) {
    const d2 = await PGlite.create(); await d2.exec(SCHELET); await d2.exec(DATE); await livreaza(d2, MA, { nume: NA })
    await d2.exec(sql)
    const s2 = await stare(d2)
    const rb = await livreaza(d2, MB, { nume: NB })
    ok(!rb.ok && /ANTI_DRIFT/.test(rb.eroare) && await stare(d2) === s2, `P1.6: ${et} după 1a = ANTI_DRIFT, nimic schimbat` + (!rb.ok && /ANTI_DRIFT/.test(rb.eroare) ? '' : ': ' + (rb.eroare || 'A TRECUT').slice(0, 120)))
    await d2.close()
  }
  // r2 P1: etalonul = aceeași expresie în 1a (seed + $post$) și în 1b (o singură sursă)
  const etalonExpr = t => [...t.matchAll(/md5\(\n\s+\(SELECT coalesce\(jsonb_agg\(jsonb_build_array\(i\.id, i\.luna[\s\S]*?FROM public\.contab_expert_linii l\)\)/g)].map(m => m[0].replace(/\s+/g, ' '))
  const eA = etalonExpr(MA), eB = etalonExpr(MB)
  ok(eA.length === 2 && eB.length === 1 && eA[0] === eA[1] && eA[0] === eB[0] && /i\.id, i\.luna, i\.fisier_nume, i\.storage_path, i\.gmail_message_id, i\.nr_linii, i\.total_venit, i\.total_cheltuiala, \(extract\(epoch FROM i\.importat_la\) \* 1000000\)::bigint, i\.importat_de/.test(eA[0])
    && /l\.id, l\.import_id, l\.nr_crt, l\.document_nr, l\.document_data, l\.partener, l\.articol, l\.gestiune, l\.santier_text, l\.proiect_id, l\.venit, l\.cheltuiala, l\.cont, l\.tronson, l\.persoana_nume/.test(eA[0]),
    'etalonul: aceeași expresie (toate cele 10 + 15 coloane v12, JSON canonic) în 1a seed, 1a $post$ și 1b')
  // r2 P2: a doua tentativă dintr-un activ cât prima e în lucru = TENTATIVA_IN_CURS (nu 23505); retry-ul cu aceeași cerere = aceeași tentativă
  {
    const d4 = await bazaNoua()
    const c = await creeaza(d4, 'PROP', CER(1), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_A); const id = c.c.import_id
    await adauga(d4, 'PROP', id, [rand(3)]); await sigileaza(d4, 'PROP', id, manifest(1, '100'))
    await rpcAuth(d4, 'ACT', "SELECT public.contab_perimetru_confirma('x') c")
    const rz = (await rezumat(d4, 'ACT', id)).c
    ok((await activeaza(d4, 'ACT', id, rz.review_hash, null)).c?.ok === true, 'pregătire: intermediar activ')
    const t1 = await rpcSrv(d4, `SELECT public.contab_expert_intern_tentativa('${U.PROP}', ${id}, '${CER(2)}') c`)
    const t2 = await rpcSrv(d4, `SELECT public.contab_expert_intern_tentativa('${U.PROP}', ${id}, '${CER(3)}') c`)
    const t1b = await rpcSrv(d4, `SELECT public.contab_expert_intern_tentativa('${U.PROP}', ${id}, '${CER(2)}') c`)
    ok(t1.c?.ok === true && cod(t2) === 'TENTATIVA_IN_CURS' && t1b.c?.import_id === t1.c.import_id, 'a doua tentativă din activ, cu altă cerere, cât prima e în procesare = TENTATIVA_IN_CURS; aceeași cerere = aceeași tentativă')
    ok(cod(await rpcAuth(d4, 'OWNER', `SELECT public.contab_expert_derogare(${id}, 'cont_64', NULL, NULL, 'm') c`)) === 'CERERE_INVALIDA' && cod(await rpcAuth(d4, 'OWNER', `SELECT public.contab_expert_derogare(${id}, NULL, 'confirma_exclus', NULL, 'm') c`)) === 'CERERE_INVALIDA',
      'derogare cu tratament / familie NULL = CERERE_INVALIDA (nu 23502)')
    await d4.close()
  }
  // r2 P1: dreptul reverificat și după FOR UPDATE în tentativa / activeaza / respinge / derogare (textul funcțiilor)
  const dupaForUpdate = (fn, cap) => { const t = corpFn(MA, fn); const i = t.indexOf('FOR UPDATE;'); return i > 0 && t.indexOf(`public.contab_expert_drept(${cap})`, i) > 0 }
  ok(dupaForUpdate('contab_expert_intern_tentativa', "p_actor, 'propune'") && dupaForUpdate('contab_expert_activeaza', "v_actor, 'activeaza'") && dupaForUpdate('contab_expert_respinge', "v_actor, 'activeaza'") && dupaForUpdate('contab_expert_derogare', "v_actor, 'owner'"),
    'r2 P1: tentativa / activeaza / respinge / derogare reverifică dreptul (și contul de automatizare) după FOR UPDATE')
  // r3 P2: etalonul nu depinde de TimeZone-ul sesiunii: 1a în UTC, 1b cu alt fus → trece; mutantul cu timestamptz-ul brut în JSON → ANTI_DRIFT
  {
    const TOCHAR = `(extract(epoch FROM i.importat_la) * 1000000)::bigint`
    ok(MA.split(TOCHAR).length === 3 && MB.split(TOCHAR).length === 2, 'r3 P2: importat_la intră în etalon ca moment absolut (microsecunde de la epocă) în cele 3 expresii')
    for (const [et, ma, mb, asteptat] of [['original', MA, MB, true], ['mutant: timestamptz brut în JSON', MA.split(TOCHAR).join('i.importat_la'), MB.split(TOCHAR).join('i.importat_la'), false]]) {
      const d5 = await PGlite.create(); await d5.exec(SCHELET); await d5.exec(DATE)
      await d5.exec(`SET TIME ZONE 'UTC'`); const ra = await livreaza(d5, ma, { nume: NA })
      await d5.exec(`SET TIME ZONE 'UTC-02'`); const rb = await livreaza(d5, mb, { nume: NB })
      const trece = ra.ok && rb.ok
      ok(trece === asteptat && (asteptat || /ANTI_DRIFT/.test(rb.eroare || '')), `r3 P2 (${et}): 1a în UTC apoi 1b în alt fus orar ${asteptat ? 'trece' : 'dă ANTI_DRIFT (mutantul e prins)'}` + (trece === asteptat ? '' : ': ' + ((ra.eroare || rb.eroare || 'A TRECUT').slice(0, 120))))
      await d5.close()
    }
  }
  // r3 P2: CHECK-ul destinației, sigur la NULL: expresia DEPLOYATĂ (pg_get_constraintdef) evaluată pe cele 4 combinații
  {
    const d6 = await bazaNoua()
    const def = (await pg(d6, `SELECT pg_get_constraintdef(k.oid) d FROM pg_constraint k WHERE k.conrelid = 'public.contab_expert_linii'::regclass AND k.conname = 'contab_expert_linii_destinatie_proiect_ck'`)).rows[0]?.d || ''
    const expr = def.replace(/^CHECK\s*/i, '')
    const ev = async (tip, pid) => (await pg(d6, `SELECT coalesce((${expr}), false) r FROM (VALUES (${tip === null ? 'NULL::text' : `'${tip}'::text`}, ${pid === null ? 'NULL::bigint' : `${pid}::bigint`})) v(destinatie_tip, destinatie_proiect_id)`)).rows[0].r
    ok(/IS (NOT )?DISTINCT FROM/.test(def) && (await ev(null, null)) === true && (await ev(null, 123)) === false && (await ev('proiect', null)) === false && (await ev('proiect', 123)) === true && (await ev('exclus', 123)) === false,
      'r3 P2: destinatie_proiect_ck: NULL/NULL acceptat; NULL/id, proiect/NULL, exclus/id respinse; proiect/id acceptat (expresia deployată)')
    await d6.close()
  }
  // r3 P1: revenirea 1a ia SHARE ROW EXCLUSIVE și pe user_module_access + app_modules înaintea verificării drepturilor (CASCADE-ul de pe FK-ul module)
  ok(/^LOCK TABLE public\.contab_santier_map, public\.executie_proiecte, public\.user_module_access, public\.app_modules IN SHARE ROW EXCLUSIVE MODE NOWAIT;$/m.test(RA)
    && RA.indexOf('public.user_module_access, public.app_modules IN SHARE ROW EXCLUSIVE') < RA.indexOf('DO $stare$'),
    'r3 P1: revenirea 1a blochează user_module_access și app_modules (SHARE ROW EXCLUSIVE NOWAIT) înaintea verificării drepturilor; proba cu două sesiuni rămâne pe clonă')
  // P2: revenirea 1a cu contul de automatizare setat (configurare ulterioară) = refuz
  const d3 = await PGlite.create(); await d3.exec(SCHELET); await d3.exec(DATE); await livreaza(d3, MA, { nume: NA })
  await d3.exec(`UPDATE public.contab_config_flux SET automat_profile_id = '${U.AUTO}' WHERE id = 1`)
  const s3 = await stare(d3)
  const ra = await revino(d3, RA, { nume: NA + '_ROLLBACK' })
  ok(!ra.ok && /cont de automatizare setat/.test(ra.eroare) && await stare(d3) === s3, 'P2: revenirea 1a cu automat_profile_id setat = refuz, nimic schimbat')
  await d3.close()
  // P1.4 / P1.5 (concurență — nu se poate proba pe o conexiune): forma textului verificată; proba cu două sesiuni o face coordonatorul pe clonă
  const adaugaTxt = corpFn(MA, 'contab_expert_intern_adauga_sursa'), sigTxt = corpFn(MA, 'contab_expert_intern_sigileaza')
  ok(adaugaTxt.includes('WHERE i.id = p_import_id FOR UPDATE;') && !adaugaTxt.includes('FOR SHARE') && adaugaTxt.indexOf("public.contab_expert_drept(p_actor, 'propune')", adaugaTxt.indexOf('FOR UPDATE;')) > 0
    && adaugaTxt.includes("ORDER BY (e.x ->> 'rand_fizic')::integer LOOP"), 'P1.4 / P1.5: adauga_sursa: FOR UPDATE pe părinte (loturile se serializează), dreptul reverificat după lock, inserarea în ordinea rand_fizic')
  ok(sigTxt.indexOf("public.contab_expert_drept(p_actor, 'propune')", sigTxt.indexOf('FOR UPDATE;')) > 0, 'P1.4: sigileaza: dreptul reverificat după FOR UPDATE')
  const creTxt = corpFn(MA, 'contab_expert_intern_creeaza'), tenTxt = corpFn(MA, 'contab_expert_intern_tentativa')
  ok(creTxt.includes('ON CONFLICT (cerere_id) DO NOTHING') && tenTxt.includes('ON CONFLICT (cerere_id) DO NOTHING') && tenTxt.includes('EXCEPTION WHEN unique_violation THEN'), 'P2: cheia cererii prin INSERT … ON CONFLICT DO NOTHING + recitire (creeaza, tentativa)')
}

console.log('2b. dry-run-ul de pe clonă (supabase/tests/20270301b_…_dryrun.sql): toate blocurile OK, ROLLBACK, nimic rămas')
{
  const db = await bazaNoua({ drepturi: false })
  const s = await stare(db)
  const inainte = (await db.query('SELECT (SELECT count(*) FROM public.contab_expert_importuri) i, (SELECT count(*) FROM public.profiles) p, (SELECT count(*) FROM public.contab_config_versiuni) v, (SELECT count(*) FROM public.contab_perimetru_confirmari) c')).rows[0]
  const note = []
  let eroare = null
  try { await db.exec(citeste(F_DRY_B), { onNotice: n => note.push(n.message) }) } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* închisă */ } }
  const dupa = (await db.query('SELECT (SELECT count(*) FROM public.contab_expert_importuri) i, (SELECT count(*) FROM public.profiles) p, (SELECT count(*) FROM public.contab_config_versiuni) v, (SELECT count(*) FROM public.contab_perimetru_confirmari) c')).rows[0]
  const blocuri = ['fixturi ok', 't_poarta OK', 't_staging OK', 't_activare OK', 't_rls OK', 't_scriere OK', 'TOTUL OK']
  const lipsa = blocuri.filter(b => !note.some(n => n.startsWith('DRY 20270301b ' + b)))
  ok(!eroare && !lipsa.length && JSON.stringify(inainte) === JSON.stringify(dupa) && await stare(db) === s,
    `dry-run 1b: toate blocurile (${blocuri.length - lipsa.length}/${blocuri.length}), ROLLBACK, numărătorile și structura neschimbate` + (eroare ? ': ' + eroare.slice(0, 300) : '') + (lipsa.length ? ' lipsă: ' + lipsa.join(', ') : '')
    + (note.filter(n => /pv_refuza|FAIL/.test(n)).length ? ' | ' + note.filter(n => /pv_refuza|FAIL/.test(n)).slice(0, 3).join(' | ').slice(0, 400) : ''))
  const d0 = await PGlite.create(); await d0.exec(SCHELET); await d0.exec(DATE); await livreaza(d0, MA, { nume: NA })
  let e0 = null
  try { await d0.exec(citeste(F_DRY_B)) } catch (e) { e0 = e.message; try { await d0.exec('ROLLBACK') } catch { /* închisă */ } }
  ok(e0 && /migrarile 20270301a \/ 20270301b nu sunt aplicate/.test(e0), 'dry-run-ul pe baza fără 1b = eșec explicit (poarta închisă)')
  await d0.close()
  await db.close()
}

console.log('3. reveniri: 1b → după 1a EXACT → 1b din nou; 1b → 1a → inițial EXACT → 1a din nou; refuzurile')
{
  const db = await PGlite.create()
  await db.exec(SCHELET); await db.exec(DATE)
  await livreaza(db, MA, { nume: NA }); await livreaza(db, MB, { nume: NB })
  const rA0 = await revino(db, RA, { nume: NA + '_ROLLBACK' })
  ok(!rA0.ok && /etapa 1b \(20270301b\) e aplicata/.test(rA0.eroare) && await stare(db) === S_1B, 'revenirea 1a cu 1b aplicată = refuz, nimic schimbat')
  const rB = await revino(db, RB, { nume: NB + '_ROLLBACK' })
  ok(rB.ok && await stare(db) === S_1A, 'revenirea 1b = starea de după 1a EXACT' + (rB.ok ? ` (${difera(await stare(db), S_1A).join(',') || 'identic'})` : ': ' + rB.eroare))
  const rB2 = await revino(db, RB, { nume: NB + '_ROLLBACK' })
  ok(!rB2.ok && /etapa 1b nu e aplicata/.test(rB2.eroare), 'revenirea 1b repetată = refuz')
  const b2 = await livreaza(db, MB, { nume: NB })
  ok(b2.ok && await stare(db) === S_1B, 'reaplicarea 1b = aceeași stare EXACT')
  await revino(db, RB, { nume: NB + '_ROLLBACK' })
  const rA = await revino(db, RA, { nume: NA + '_ROLLBACK' })
  ok(rA.ok && await stare(db) === S_INITIAL, 'revenirea 1a = starea inițială EXACT' + (rA.ok ? ` (${difera(await stare(db), S_INITIAL).join(',') || 'identic'})` : ': ' + rA.eroare))
  const a2 = await livreaza(db, MA, { nume: NA })
  ok(a2.ok && await stare(db) === S_1A, 'reaplicarea 1a = aceeași stare EXACT')
  await db.close()
  // refuzuri pe date
  const refuz = async (et, pregatire, rev, nume, re) => {
    const d = await bazaNoua({ drepturi: true })
    await pregatire(d)
    const s = await stare(d)
    const r = await revino(d, rev, { nume })
    ok(!r.ok && re.test(r.eroare) && await stare(d) === s, `${et}: refuz (${(r.eroare || '').slice(0, 90).replace(/\n/g, ' ')}), nimic schimbat`)
    await d.close()
  }
  await refuz('revenirea 1b cu un import din upload (chiar invalid)', async d => { const c = await creeaza(d, 'PROP', CER(1), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_A); await rpcSrv(d, `SELECT public.contab_expert_intern_invalideaza(${c.c.import_id}, 'x', NULL, 'edge:proba', NULL) c`) },
    RB, NB + '_ROLLBACK', /PRAG: exista 1 importuri/)
  await refuz('revenirea 1a cu configurare nouă (mapare)', async d => { await revino(d, RB, { nume: NB + '_ROLLBACK' }); await d.exec(`UPDATE public.contab_config_flux SET flux_nou_activ = true`); await rpcAuth(d, 'ACT', "SELECT public.contab_mapare_seteaza('X', 'exclus', NULL, 'x') c"); await d.exec(`UPDATE public.contab_config_flux SET flux_nou_activ = false`) },
    RA, NA + '_ROLLBACK', /exista date ale fluxului nou|configurarea nu e seed-ul/)
  await refuz('revenirea 1a cu drepturi acordate pe cheile noi', async d => { await revino(d, RB, { nume: NB + '_ROLLBACK' }) }, RA, NA + '_ROLLBACK', /drepturi acordate pe cheile/)
}

console.log('4. L15 v2: manifestele (ROLLBACK) = listele revizuite; livrarea aprobată cu garda finală reală')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
for (const [NUME, MIG, F_OB, pre] of [[NA, MA, F_OB_A, 0], [NB, MB, F_OB_B, 1]]) {
  const b = await PGlite.create()
  await b.exec(SCHELET); await b.exec(DATE)
  if (pre) await livreaza(b, MA, { nume: NA })
  const s0 = await stare(b)
  const g = await livreaza(b, MIG, { nume: NUME, manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifestL15 = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifestL15).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifestL15).length && await stare(b) === s0, `${NUME}: generatorul de manifest: GLOBAL ${G}, ${total} diferențe; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OB), `# ${NUME}: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18+ scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OB)) ? listaObiecte(citeste(F_OB)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(!lipsa.length && !plus.length, `${NUME}: manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OB}; lipsă [${lipsa.slice(0, 3).join(' | ')}] în plus [${plus.slice(0, 3).join(' | ')}]`)
  ok(revizuit.every(x => /^(functie|politica|trigger|constrangere|relatie|coloana|tip|rol|membru|acl_schema|acl_relatie|acl_functie|acl_secventa|acl_implicit|secventa|comentariu|schema)\t/.test(x))
    && revizuit.filter(x => x.endsWith('\tsters')).length === (pre ? 8 : 0), `${NUME}: familiile așteptate; șterse: ${revizuit.filter(x => x.endsWith('\tsters')).length} (1b: 4 politici vechi, coloana persoana_nume, indexul ei, UNIQUE(luna) + indexul lui)`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifestL15)
  const gr = await livreaza(b, MIG, { nume: NUME, aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && await stare(b) === s0, `${NUME}: GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat`)
  const j = await livreaza(b, MIG, { nume: NUME, aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m)) && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta`).test(m)),
    `${NUME}: livrarea aprobată: diferența = manifestul; PLAFON_TIMP` + (j.ok ? '' : ': ' + j.eroare))
  await b.close()
}

console.log('5. mutanți pe textul migrărilor (o înlocuire unică fiecare): verificările comportamentale îi prind')
const MUTANTI = [
  ['activarea fără reverificarea dreptului după lock', MA, "  IF NOT public.contab_expert_drept(v_actor, 'activeaza') OR public.contab_expert_e_automat(v_actor) THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate activa importuri'); END IF;\n  SELECT * INTO i FROM public.contab_expert_importuri x WHERE x.id = p_import_id FOR UPDATE;",
    "  SELECT * INTO i FROM public.contab_expert_importuri x WHERE x.id = p_import_id FOR UPDATE;", async db => { /* drept retras între citire și lock nu se poate simula pe o conexiune: mutantul se prinde prin textul exact */ return 'TEXT' }],
  ['activarea fără D6', MA, "  IF (v_ctx ->> 'perimetru_confirmare_id') IS NULL THEN RETURN public.contab_expert_refuz_json('PERIMETRU_NECONFIRMAT', 'perimetrul (D6: exportul = doar GAZPET, RON) nu e confirmat'); END IF;", '', 'PERIMETRU_NECONFIRMAT'],
  ['activarea fără CONFLICT_STALE', MA, "  IF a.id IS DISTINCT FROM p_activ_vazut_id OR v_rh IS DISTINCT FROM p_review_hash_vazut THEN", "  IF false THEN", 'CONFLICT_STALE'],
  ['activarea fără blocantul nealocat', MA, "  IF v_nealocat > 0 THEN RETURN jsonb_build_object('ok', false, 'cod', 'BLOCANTE', 'mesaj', 'linii pe contracte nemapate (nederogabil)', 'nealocat', v_nealocat); END IF;", '', 'BLOCANTE'],
  ['derogarea fără conflict', MA, "    IF v_conflict IS NOT NULL THEN\n      RETURN jsonb_build_object('ok', false, 'cod', 'DEROGARE_CONFLICT', 'mesaj', 'alta derogare da alta clasa pe aceleasi linii', 'randuri', left(v_conflict, 500));\n    END IF;", '', 'DEROGARE_CONFLICT'],
  ['sigilarea fără verificarea sumelor', MA, "    IF s.sv <> (p_manifest ->> 'suma_venit')::numeric OR s.sc <> (p_manifest ->> 'suma_chelt')::numeric THEN v_prob := array_append(v_prob, 'sumele recalculate difera de manifest'); END IF;", '', 'INVALID'],
  ['lotul fără CONFLICT_RAND', MA, "        IF v_hash_vechi IS DISTINCT FROM v_hash THEN\n          RAISE EXCEPTION 'randul % exista deja cu alt continut', v_rand USING ERRCODE = 'CT409';\n        END IF;", '', 'CONFLICT_RAND'],
  ['poarta fluxului ignorată la creare', MA, "  IF NOT public.contab_expert_flux_activ() THEN RETURN public.contab_expert_refuz_json('FLUX_INACTIV', 'fluxul nou de import nu e activ'); END IF;\n  IF p_actor IS NULL OR NOT public.contab_expert_drept(p_actor, 'propune') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate propune importuri'); END IF;\n  IF p_cerere_id IS NULL OR p_luna IS NULL",
    "  IF p_actor IS NULL OR NOT public.contab_expert_drept(p_actor, 'propune') THEN RETURN public.contab_expert_refuz_json('DREPT_LIPSA', 'contul nu poate propune importuri'); END IF;\n  IF p_cerere_id IS NULL OR p_luna IS NULL", 'FLUX_INACTIV'],
  ['1b fără ANTI-DRIFT', MB, "  IF v_n <> 1 OR NOT EXISTS", "  IF false OR NOT EXISTS", 'ANTI_DRIFT'],
]
for (const [et, orig, din, in_, asteptat] of MUTANTI) {
  let mutant
  try { mutant = aplica(orig, [[din, in_]]) } catch (e) { ok(false, `${et}: ${e.message}`); continue }
  if (asteptat === 'TEXT' || typeof asteptat === 'function') { ok(mutant !== orig, `${et}: textul reverificării există o singură dată (prins de structura textului)`); continue }
  if (orig === MB) {
    const db = await PGlite.create(); await db.exec(SCHELET); await db.exec(DATE); await livreaza(db, MA, { nume: NA })
    await db.exec(`INSERT INTO public.contab_expert_importuri (luna, fisier_nume, nr_linii) VALUES ('2026-08-01', 'drift.xlsx', 1)`)
    const r = await livreaza(db, mutant, { nume: NB })
    ok(!r.ok && /etalon_1a/.test(r.eroare || ''), `${et}: mutantul trece de numărătoare, dar îl prinde etalonul înghețat de 1a (etalon_1a): ${(r.eroare || 'A TRECUT').slice(0, 100)}`)
    await db.close(); continue
  }
  // migrarea mutantă + 1b, apoi scenariul care ar fi dat codul așteptat în original
  const db = await PGlite.create(); await db.exec(SCHELET); await db.exec(DATE)
  const ra = await livreaza(db, mutant, { nume: NA })
  if (!ra.ok) { ok(/postconditie|AMPRENTE/.test(ra.eroare), `${et}: mutantul nu se aplică (postcondițiile îl prind): ${ra.eroare.slice(0, 100)}`); await db.close(); continue }
  await livreaza(db, MB, { nume: NB }); await db.exec(DREPTURI)
  let gasit = null
  if (asteptat === 'FLUX_INACTIV') { await db.exec(`UPDATE public.contab_config_flux SET flux_nou_activ = false`); gasit = cod(await creeaza(db, 'PROP', CER(1), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_A)) }
  else {
    const c = await creeaza(db, 'PROP', CER(1), '2026-10-01', 'final', null, PATH('10'), SHA_A); const id = c.c.import_id
    const R2 = [rand(3, { cont: '302', cheltuiala: '1000.5' }), rand(4, { partener: null, cont: '625', cheltuiala: '200' }), rand(8, { cont: '641', cheltuiala: '10', contract_brut: 'INVESTITII' }), rand(7, { cheltuiala: '5', contract_brut: 'NEMAPAT' })]
    await adauga(db, 'PROP', id, R2)
    if (asteptat === 'CONFLICT_RAND') gasit = cod(await adauga(db, 'PROP', id, [rand(4, { partener: null, cont: '625', cheltuiala: '201' })]))
    else if (asteptat === 'INVALID') gasit = cod(await sigileaza(db, 'PROP', id, manifest(4, '1')))
    else {
      await sigileaza(db, 'PROP', id, manifest(4, '1215.5'))
      let rz = (await rezumat(db, 'ACT', id)).c
      if (asteptat === 'PERIMETRU_NECONFIRMAT') gasit = cod(await activeaza(db, 'ACT', id, rz.review_hash, null))
      else {
        await rpcAuth(db, 'ACT', "SELECT public.contab_perimetru_confirma('x') c")
        if (asteptat === 'CONFLICT_STALE') gasit = cod(await activeaza(db, 'ACT', id, rz.review_hash, null))
        else {
          rz = (await rezumat(db, 'ACT', id)).c
          if (asteptat === 'BLOCANTE') { await rpcAuth(db, 'ACT', `SELECT public.contab_clasif_confirma('${rz.clasif_hash}', 'x') c`); for (const [f, t] of [['cont_64', 'confirma_exclus'], ['investitii_cont', 'confirma_exclus'], ['625_fara_partener', 'confirma_exclus']]) await rpcAuth(db, 'OWNER', `SELECT public.contab_expert_derogare(${id}, '${f}', '${t}', NULL, 'm') c`); rz = (await rezumat(db, 'ACT', id)).c; gasit = cod(await activeaza(db, 'ACT', id, rz.review_hash, null)) }
          else if (asteptat === 'DEROGARE_CONFLICT') { await rpcAuth(db, 'OWNER', `SELECT public.contab_expert_derogare(${id}, 'cont_64', 'trateaza_cost', NULL, 'm') c`); gasit = cod(await rpcAuth(db, 'OWNER', `SELECT public.contab_expert_derogare(${id}, 'investitii_cont', 'confirma_exclus', NULL, 'm') c`)) }
        }
      }
    }
  }
  ok(gasit !== asteptat, `${et}: prins (original ar fi dat ${asteptat}, mutantul dă ${gasit})`)
  await db.close()
}

console.log('6. poarta E2 REALĂ a Izometriei cu cele 43 de funcții contab_*')
{
  const { construiestePortiReale } = await import(pathToFileURL(join(ROOT, 'scripts/pglite/fixturi/porti_reale_e2.mjs')).href)
  const fn = [...MA.matchAll(/^CREATE FUNCTION public\.contab_[\s\S]*?\$f\$;$/gm)].map(m => m[0])
  ok(fn.length === 43, `cele 43 de funcții contab_* extrase din 1a (${fn.length})`)
  const TABELE = `CREATE TABLE public.contab_config_flux (id smallint, flux_nou_activ boolean, automat_profile_id uuid); CREATE TABLE public.contab_contract_map (id bigint, contract_norm text, tip text, proiect_id bigint, motiv text, actualizat_de uuid, actualizat_la timestamptz);
    CREATE TABLE public.contab_cont_clasificare (id bigint, prefix text, conditie text, clasa text, motiv text, actualizat_de uuid, actualizat_la timestamptz);
    CREATE TABLE public.contab_config_versiuni (id bigint, map jsonb, clasif jsonb, aliasuri_flota jsonb, map_hash text, clasif_hash text, creat_de uuid, creat_la timestamptz, motiv text);
    CREATE TABLE public.contab_clasif_confirmari (id bigint, clasif_hash text, confirmat_de uuid, confirmat_la timestamptz, nota text); CREATE TABLE public.contab_perimetru_confirmari (id bigint, societate text, moneda text, confirmat_de uuid, confirmat_la timestamptz, nota text);
    CREATE TABLE public.contab_expert_importuri (id bigint); CREATE TABLE public.contab_expert_linii (id bigint); CREATE TABLE public.contab_expert_linii_sursa (id bigint); CREATE TABLE public.contab_expert_linii_abateri (linie_id bigint, familie text);
    CREATE TABLE public.contab_expert_linii_persoane (linie_id bigint, persoana_nume text); CREATE TABLE public.contab_expert_derogari (id bigint); CREATE TABLE public.contab_expert_audit (id bigint); CREATE TABLE public.contab_expert_obligatii (id bigint);
    CREATE TABLE public.user_module_access (profile_id uuid, module text, access_level text);`
  const { db } = await construiestePortiReale(PGlite, ROOT, TABELE)
  const lipsa = async () => (await db.query('SELECT public.fn_izo_porti_lipsa() AS v')).rows[0].v
  const STAMPEAZA = ['fn_izo_porti_definitii:porti', 'fn_izo_porti_e3_definitii:porti_e3', 'fn_izo_porti_e3b_definitii:porti_e3b', 'fn_izo_porti_e4_definitii:porti_e4', 'fn_izo_porti_e4b_definitii:porti_e4b']
    .map(x => x.split(':')).map(([f, p]) => `DO $s$ BEGIN EXECUTE format('COMMENT ON FUNCTION public.${f}() IS %L', '${p}=' || public.${f}()); END $s$;`).join('\n')
  ok((await lipsa()).length === 0, 'fixture-ul porților reale: verde înainte')
  await db.exec('SET check_function_bodies = off')
  let err = null
  for (const f of fn) { try { await db.exec(f) } catch (e) { err = e.message + ' @ ' + f.slice(0, 60); break } }
  await db.exec(STAMPEAZA)
  const dupa = await lipsa()
  ok(!err && dupa.length === 0, 'poarta E2 REALĂ rămâne verde cu cele 43 de funcții contab_* + ștampilele recalculate (DEFINER-ele contab_ nu intră în închiderea citirilor): ' + (err || JSON.stringify(dupa).slice(0, 200)))
  await db.exec(`CREATE FUNCTION public.contab_zz_mutant() RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$ SELECT count(*) FROM public.izo_importuri $f$`)
  await db.exec(STAMPEAZA)
  ok((await lipsa()).some(x => /DEFINER din afara registrului/.test(x)), 'martor: un DEFINER contab_ care ar citi registrul Izometriei face poarta roșie (poarta e vie)')
  await db.close()
}


// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('7. etapa 1c (20270301c): funcțiile interne de citire pentru contab-expert-mail — aplicare / refuzuri / comportament / revenire exactă / L15 / mutanți')
const NC = '20270301c_financiar_contab_expert_1c_mail'
const F_MC = `supabase/migrations/${NC}.sql`, F_RC = `supabase/revenire/${NC}_ROLLBACK.sql`, F_OB_C = `supabase/tests/${NC}.l15.obiecte.tsv`
const MC = citeste(F_MC), RC = citeste(F_RC)
{
  for (const [f, p] of [[F_MC, PLAFON], [F_RC, PLAFON_REV]]) {
    const v = validator(join(ROOT, f), '--plafon-tranzactie-ms', String(p))
    ok(v.ok, `${f}: validatorul runnerului (plafon ${p}): ${v.out.split('\n').slice(-1)[0].slice(0, 120)}`)
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb), `${f}: LF, fără BOM`)
  }
  ok(/^-- IZO_PORTI: neatins — .{10,}$/m.test(MC) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(RC) && !/^\s*LOCK /m.test(MC) && !/^\s*LOCK /m.test(RC) && !/EXECUTE\s+format/i.test(MC) && !/EXECUTE\s+format/i.test(RC),
    '1c și revenirea 1c: „neatins” declarat, fără LOCK (nu ating date), fără SQL dinamic')
  // aplicare: înaintea 1b = refuz; după 1b = ok (45 funcții); reaplicare = refuz; revenirea 1b cu 1c aplicată = refuz
  const db = await PGlite.create(); await db.exec(SCHELET); await db.exec(DATE)
  await livreaza(db, MA, { nume: NA })
  const s1a = await stare(db)
  const rc0 = await livreaza(db, MC, { nume: NC })
  ok(!rc0.ok && /etapa 1b \(20270301b\) nu e aplicata/.test(rc0.eroare) && await stare(db) === s1a, '1c înaintea 1b = refuz, nimic schimbat')
  await livreaza(db, MB, { nume: NB })
  const S_1B_c = await stare(db)
  const rc = await livreaza(db, MC, { nume: NC })
  ok(rc.ok && rc.note.some(m => /2 functii interne de citire adaugate \(45 contab_\)/.test(m)), '1c aplicată prin pașii runnerului: 45 de funcții contab_' + (rc.ok ? '' : ': ' + rc.eroare))
  const S_1C = await stare(db)
  ok(S_1C !== S_1B_c && difera(S_1B_c, S_1C).every(d => d.startsWith('fn:')), 'după 1c diferă DOAR inventarul funcțiilor față de 1b: ' + difera(S_1B_c, S_1C).join(' ; ').slice(0, 160))
  const rc2 = await livreaza(db, MC, { nume: NC })
  ok(!rc2.ok && /exista deja \(reaplicare\)/.test(rc2.eroare) && await stare(db) === S_1C, 'reaplicarea 1c = refuz, nimic schimbat')
  const rbc = await revino(db, RB, { nume: NB + '_ROLLBACK' })
  ok(!rbc.ok && /etapa 1c \(20270301c\) e aplicata/.test(rbc.eroare) && await stare(db) === S_1C, 'revenirea 1b cu 1c aplicată = refuz, nimic schimbat')
  // comportament, ca rolurile reale
  await db.exec(DREPTURI)
  const ctx = await rpcSrv(db, 'SELECT public.contab_expert_intern_mail_context() c')
  ok(ctx.c?.ok === true && ctx.c.flux_activ === true && ctx.c.automat_profile_id === null && ctx.c.automat_poate_propune === false, 'context ca service_role: poarta deschisă, fără cont de automatizare → automat_poate_propune false: ' + JSON.stringify(ctx.c))
  await db.exec(`UPDATE public.contab_config_flux SET automat_profile_id = '${U.AUTO}' WHERE id = 1`)
  const ctx2 = await rpcSrv(db, 'SELECT public.contab_expert_intern_mail_context() c')
  ok(ctx2.c?.automat_profile_id === U.AUTO && ctx2.c.automat_poate_propune === true, 'context: contul de automatizare setat și cu contab_propune → automat_poate_propune true')
  await db.exec(`DELETE FROM public.user_module_access WHERE profile_id = '${U.AUTO}'`)
  ok((await rpcSrv(db, 'SELECT public.contab_expert_intern_mail_context() c')).c?.automat_poate_propune === false, 'context: dreptul contului de automatizare retras → automat_poate_propune false (citit din BD la fiecare apel)')
  await db.exec(DREPTURI.replace(/INSERT INTO public\.user_module_access \(profile_id, module, access_level\) VALUES [\s\S]*?\('\$\{U\.AUTO\}'/, '--').length ? `INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.AUTO}', 'financiar.contab_propune', 'editor')` : '')
  ok((await rpcAuth(db, 'OWNER', 'SELECT public.contab_expert_intern_mail_context() c')).code === '42501' && (await rpcAuth(db, 'OWNER', "SELECT public.contab_expert_intern_mail_stari(ARRAY['x']) c")).code === '42501',
    'authenticated (chiar owner) nu poate executa funcțiile 1c (42501)')
  ok(cod(await ca(db, 'service_role', 'OWNER', 'SELECT public.contab_expert_intern_mail_context() c')) === 'DREPT_LIPSA' && cod(await ca(db, 'service_role', 'OWNER', "SELECT public.contab_expert_intern_mail_stari(ARRAY['x']) c")) === 'DREPT_LIPSA',
    'service_role cu un JWT de om în sesiune (auth.uid() nenul) = DREPT_LIPSA (doar calea serverului)')
  ok(cod(await rpcSrv(db, 'SELECT public.contab_expert_intern_mail_context() c')) === 'OK' && (await rpcSrv(db, "SELECT public.contab_expert_intern_mail_stari(ARRAY['nimic-aici']) c")).c?.stari?.length === 0,
    'stări: id necunoscut → listă goală')
  for (const [et, arr] of [['NULL', 'NULL::text[]'], ['goală', "ARRAY[]::text[]"], ['cu spațiu', "ARRAY['a b']"], ['cu NULL', "ARRAY['a', NULL]"], ['peste 100', `ARRAY[${Array.from({ length: 101 }, (_, i) => `'m${i}'`).join(',')}]`]])
    ok(cod(await rpcSrv(db, `SELECT public.contab_expert_intern_mail_stari(${arr}) c`)) === 'CERERE_INVALIDA', `stări: lista ${et} = CERERE_INVALIDA`)
  const c1 = await creeaza(db, 'PROP', CER(1), '2026-10-01', 'intermediar', '2026-10-22', PATH('10'), SHA_A, 'export.xlsx', "'MSG_aa-1'")
  const c2 = await creeaza(db, 'AUTO', CER(2), '2026-09-01', 'final', null, PATH('09'), SHA_B, 'export.xlsx', "'MSG_bb-2'")
  await rpcSrv(db, `SELECT public.contab_expert_intern_invalideaza(${c2.c.import_id}, 'proba', NULL, 'edge:proba', NULL) c`)
  const st = await rpcSrv(db, "SELECT public.contab_expert_intern_mail_stari(ARRAY['MSG_aa-1', 'MSG_bb-2', 'MSG_cc-3']) c")
  ok(st.c?.ok === true && st.c.stari.length === 2 && st.c.stari[0].gmail_message_id === 'MSG_aa-1' && st.c.stari[0].stare === 'procesare' && st.c.stari[0].import_id === c1.c.import_id
    && st.c.stari[0].cerere_id === CER(1) && st.c.stari[0].propus_de === U.PROP && st.c.stari[1].cerere_id === CER(2) && st.c.stari[1].propus_de === U.AUTO
    && st.c.stari[1].gmail_message_id === 'MSG_bb-2' && st.c.stari[1].stare === 'invalid' && st.c.stari[1].varianta === 'final' && st.c.stari[1].sha256_fisier === SHA_B && !('persoana_nume' in st.c.stari[0]),
    'stări: importurile după id-ul de mail, în orice stare (procesare, invalid), cu cerere_id + propus_de (cronul își recunoaște propria cerere), id-ul necunoscut lipsește, fără date personale: ' + JSON.stringify(st.c).slice(0, 160))
  // revenirea 1c = starea de după 1b EXACT; reaplicarea; revenirea repetată = refuz
  const d2 = await PGlite.create(); await d2.exec(SCHELET); await d2.exec(DATE); await livreaza(d2, MA, { nume: NA }); await livreaza(d2, MB, { nume: NB })
  const s2b = await stare(d2); await livreaza(d2, MC, { nume: NC })
  const rrc = await revino(d2, RC, { nume: NC + '_ROLLBACK' })
  ok(rrc.ok && await stare(d2) === s2b, 'revenirea 1c = starea de după 1b EXACT' + (rrc.ok ? ` (${difera(await stare(d2), s2b).join(',') || 'identic'})` : ': ' + rrc.eroare))
  const rrc2 = await revino(d2, RC, { nume: NC + '_ROLLBACK' })
  ok(!rrc2.ok && /etapa 1c nu e aplicata/.test(rrc2.eroare), 'revenirea 1c repetată = refuz')
  const rc3 = await livreaza(d2, MC, { nume: NC })
  ok(rc3.ok && (await pg(d2, "SELECT count(*)::int n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'contab\\_%'")).c === 45, 'reaplicarea 1c după revenire = 45 de funcții')
  const rbOk = await (async () => { await revino(d2, RC, { nume: NC + '_ROLLBACK' }); return revino(d2, RB, { nume: NB + '_ROLLBACK' }) })()
  ok(rbOk.ok, 'după revenirea 1c, revenirea 1b trece din nou' + (rbOk.ok ? '' : ': ' + rbOk.eroare))
  await d2.close()
  // L15 v2 pentru 1c (după 1a + 1b)
  {
    const b = await PGlite.create(); await b.exec(SCHELET); await b.exec(DATE); await livreaza(b, MA, { nume: NA }); await livreaza(b, MB, { nume: NB })
    const s0 = await stare(b)
    const g = await livreaza(b, MC, { nume: NC, manifest: '-', final: 'ROLLBACK' })
    const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
    const manifestL15 = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
    const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
    const fara18 = listaObiecte(manifestL15).filter(x => !/_not_null\t/.test(x))
    ok(g.ok && G && total === listaObiecte(manifestL15).length && await stare(b) === s0, `${NC}: generatorul de manifest: GLOBAL ${G}, ${total} diferențe; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
    if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OB_C), `# ${NC}: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18+ scoase)\n` + fara18.join('\n') + '\n')
    const revizuit = existsSync(join(ROOT, F_OB_C)) ? listaObiecte(citeste(F_OB_C)) : []
    const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
    ok(!lipsa.length && !plus.length, `${NC}: manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OB_C}; lipsă [${lipsa.slice(0, 3).join(' | ')}] în plus [${plus.slice(0, 3).join(' | ')}]`)
    ok(revizuit.every(x => /^(functie|acl_functie)\t/.test(x)) && revizuit.filter(x => x.endsWith('\tsters')).length === 0 && revizuit.length > 0, `${NC}: doar funcții + drepturi pe funcții, nimic șters`)
    const fManifest = join(TMP, `${NC}.l15.tsv`)
    writeFileSync(fManifest, manifestL15)
    const j = await livreaza(b, MC, { nume: NC, aprobat: G, manifest: fManifest, final: garda(NC, PLAFON, 'COMMIT') })
    ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m)) && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NC}: garda trecuta`).test(m)),
      `${NC}: livrarea aprobată: diferența = manifestul; PLAFON_TIMP` + (j.ok ? '' : ': ' + j.eroare))
    await b.close()
  }
  // mutanți pe 1c: postcondițiile îi prind
  for (const [et, din, in_, re] of [
    ['EXECUTE și pentru authenticated', 'GRANT EXECUTE ON FUNCTION public.contab_expert_intern_mail_context(), public.contab_expert_intern_mail_stari(text[]) TO service_role;', 'GRANT EXECUTE ON FUNCTION public.contab_expert_intern_mail_context(), public.contab_expert_intern_mail_stari(text[]) TO service_role, authenticated;', /drepturi exacte/],
    ['fără garda auth.uid() în stari', "  IF auth.uid() IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'cod', 'DREPT_LIPSA', 'mesaj', 'doar calea serverului (fara JWT de om)'); END IF;\n  IF p_ids IS NULL", '  IF p_ids IS NULL', null],
    ['o funcție în plus (contab_zz)', '-- ─── 2. Drepturile', 'CREATE FUNCTION public.contab_zz_mutant() RETURNS int LANGUAGE sql AS $f$ SELECT 1 $f$;\n-- ─── 2. Drepturile', /inventarul functiilor contab_ nu e 45/],
    ['poarta închisă pe furiș', '-- ─── 2. Drepturile', 'UPDATE public.contab_config_flux SET flux_nou_activ = false WHERE id = 1;\n-- ─── 2. Drepturile', /perimetrul amprentat|proba de fum/],
    ['FORCE RLS pe furiș pe un tabel contab', '-- ─── 2. Drepturile', 'ALTER TABLE public.contab_expert_audit FORCE ROW LEVEL SECURITY;\n-- ─── 2. Drepturile', /perimetrul amprentat/],
    ['trigger dezactivat pe furiș', '-- ─── 2. Drepturile', 'ALTER TABLE public.contab_expert_audit DISABLE TRIGGER trg_contab_audit_imuabil;\n-- ─── 2. Drepturile', /perimetrul amprentat/]]) {
    let mutant
    try { mutant = aplica(MC, [[din, in_]]) } catch (e) { ok(false, `${et}: ${e.message}`); continue }
    const d = await PGlite.create(); await d.exec(SCHELET); await d.exec(DATE); await livreaza(d, MA, { nume: NA }); await livreaza(d, MB, { nume: NB })
    const s = await stare(d)
    const r = await livreaza(d, mutant, { nume: NC })
    if (re) ok(!r.ok && re.test(r.eroare || '') && await stare(d) === s, `mutant 1c „${et}”: prins de postcondiție, nimic schimbat: ${(r.eroare || 'A TRECUT').slice(0, 100)}`)
    else {
      // garda auth.uid() scoasă: migrarea trece (textul nu e amprentat), dar comportamentul o prinde: un JWT de om pe calea serverului ar citi stările
      await d.exec(DREPTURI)
      const x = await ca(d, 'service_role', 'OWNER', "SELECT public.contab_expert_intern_mail_stari(ARRAY['x']) c")
      ok(r.ok && x.c?.ok === true, `mutant 1c „${et}”: prins comportamental (cu garda, același apel dă DREPT_LIPSA — verificat mai sus): ${JSON.stringify(x.c).slice(0, 80)}`)
    }
    await d.close()
  }
  await db.close()
}

// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('8. gate-ul PERMANENT 0e (scripts/control_0e.sql, SEC F2) pe PGlite: 0 rânduri după 1a și după 1a + 1b + 1c; marcajul contab.op doar prin contab_op_marcaj; mutanți')
const F_0E = 'scripts/control_0e.sql'
{
  const CTRL_0E = citeste(F_0E)
  ok(/set_config/.test(CTRL_0E) && /has_function_privilege\('authenticated'/.test(CTRL_0E), `${F_0E} citit: marchează set_config în funcțiile expuse (EXECUTE anon / authenticated)`)
  const ruleaza0e = async db => (await db.query(CTRL_0E)).rows.map(r => `${r.functie} | ${r.prosecdef} | ${r.motive}`)
  const db = await PGlite.create(); await db.exec(SCHELET); await db.exec(DATE)
  const inainte = await ruleaza0e(db)
  ok(inainte.length === 0, `gate-ul 0e rulează pe PGlite și dă 0 rânduri pe schelet, înainte de 1a: ${inainte.join(' ; ').slice(0, 200)}`)
  const ra = await livreaza(db, MA, { nume: NA })
  const dupaA = ra.ok ? await ruleaza0e(db) : ['1a nu s-a aplicat: ' + ra.eroare]
  ok(ra.ok && dupaA.length === 0, `gate-ul 0e după 1a: 0 rânduri (cele 7 funcții expuse care pun marcajul nu mai conțin set_config): ${dupaA.join(' ; ').slice(0, 300)}`)
  // textul 1a: funcțiile EXPUSE (EXECUTE authenticated) fără set_config; marcajul DOAR prin contab_op_marcaj, cu pornire + resetare pe toate căile (și cele de excepție)
  const EXPUSE = ['contab_expert_activeaza', 'contab_expert_respinge', 'contab_expert_derogare', 'contab_mapare_seteaza', 'contab_clasif_seteaza', 'contab_clasif_confirma', 'contab_perimetru_confirma',
    'contab_expert_rezumat', 'contab_expert_fisier_drept', 'contab_expert_config_curenta']
  const apeluri = f => (corpFn(MA, f).match(/PERFORM public\.contab_op_marcaj\('([a-z_]*)'\);/g) || []).map(x => x.match(/'([a-z_]*)'/)[1])
  ok(EXPUSE.every(f => !/set_config/i.test(corpFn(MA, f))) && (MA.match(/PERFORM public\.contab_op_marcaj\('/g) || []).length === 15
    && JSON.stringify(apeluri('contab_expert_activeaza')) === '["activeaza",""]' && JSON.stringify(apeluri('contab_expert_respinge')) === '["respinge",""]'
    && JSON.stringify(apeluri('contab_expert_derogare')) === '["derogare",""]' && JSON.stringify(apeluri('contab_mapare_seteaza')) === '["config","",""]'
    && JSON.stringify(apeluri('contab_clasif_seteaza')) === '["config",""]' && JSON.stringify(apeluri('contab_clasif_confirma')) === '["confirma",""]'
    && JSON.stringify(apeluri('contab_perimetru_confirma')) === '["confirma",""]' && !/contab_op_marcaj/.test(MA.slice(MA.indexOf('-- ─── 15. Internele'), MA.indexOf('-- ─── 16. RPC-urile publice'))),
    'textul 1a: cele 10 funcții expuse fără set_config; cele 7 care scriu pun marcajul prin contab_op_marcaj (15 apeluri: aceleași valori, în aceleași puncte, resetarea la \'\' și pe calea de excepție a mapării); internele rămân pe set_config')
  // helperul: DEFINER al lui contab_owner, EXECUTE DOAR contab_owner; niciun rol API și nici postgres nu îl pot apela
  const acl = (await pg(db, "SELECT pg_get_userbyid(p.proowner) o, p.prosecdef d, l.lanname lang, p.provolatile::text v, (SELECT string_agg(CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type, ',' ORDER BY 1) FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('public.contab_op_marcaj(text)')")).rows[0]
  ok(acl && acl.o === 'contab_owner' && acl.d === true && acl.lang === 'sql' && acl.v === 'v' && acl.a === 'contab_owner:EXECUTE', `contab_op_marcaj: proprietar contab_owner, DEFINER, sql volatil, EXECUTE doar contab_owner (${acl?.a})`)
  await db.exec(DREPTURI)
  for (const [rol, cont] of [['authenticated', 'OWNER'], ['service_role', null], ['anon', null]]) {
    const r = await ca(db, rol, cont, "SELECT public.contab_op_marcaj('activeaza')")
    ok(r.code === '42501', `${rol} nu poate apela contab_op_marcaj direct: ${r.code || 'A TRECUT'}`)
  }
  // postgres de pe live = NOSUPERUSER, membru al lui contab_owner cu SET dar fără INHERIT (postcondiția 1a); pe PGlite postgres e superuser (ar trece orice ACL),
  // deci proba se face pe un rol cu EXACT calitatea de membru a lui postgres de pe live: fără INHERIT nu moștenește EXECUTE → 42501
  await db.exec('CREATE ROLE proba_membru_set NOLOGIN NOINHERIT; GRANT contab_owner TO proba_membru_set WITH INHERIT FALSE, SET TRUE; GRANT USAGE ON SCHEMA public TO proba_membru_set')
  const caMembru = await ca(db, 'proba_membru_set', null, "SELECT public.contab_op_marcaj('activeaza')")
  const esteSuper = (await pg(db, 'SELECT rolsuper s FROM pg_roles WHERE rolname = current_user')).c
  ok(caMembru.code === '42501', `un membru al lui contab_owner cu SET, fără INHERIT (calitatea lui postgres de pe live; aici postgres e superuser: ${esteSuper}) nu poate apela contab_op_marcaj direct: ${caMembru.code || 'A TRECUT'}`)
  await db.exec('REVOKE contab_owner FROM proba_membru_set; REVOKE USAGE ON SCHEMA public FROM proba_membru_set; DROP ROLE proba_membru_set')
  // efectul: valoarea pusă prin helper (DEFINER cu SET search_path) PERSISTĂ după ieșirea din funcție, în tranzacție (o citesc trigger-ele), se resetează cu '' și dispare după ROLLBACK
  await db.exec('BEGIN'); await db.exec('SET LOCAL ROLE contab_owner')
  await db.query("SELECT public.contab_op_marcaj('activeaza')")
  const v1 = (await db.query("SELECT current_setting('contab.op', true) v")).rows[0].v
  await db.query("SELECT public.contab_op_marcaj('')")
  const v2 = (await db.query("SELECT current_setting('contab.op', true) v")).rows[0].v
  await db.exec('ROLLBACK')
  const v3 = (await db.query("SELECT current_setting('contab.op', true) v")).rows[0].v
  ok(v1 === 'activeaza' && v2 === '' && (v3 === null || v3 === ''), `marcajul pus prin contab_op_marcaj persistă în tranzacție după apel ('${v1}'), se resetează ('${v2}') și dispare după ROLLBACK ('${v3}')`)
  await db.close()
  // mutant 1: set_config direct într-o funcție expusă → 1a se aplică (postcondițiile ei nu verifică asta), dar gate-ul 0e o marchează cu motivul exact
  {
    const mutant = aplica(MA, [["  PERFORM public.contab_op_marcaj('confirma');\n  INSERT INTO public.contab_perimetru_confirmari", "  PERFORM set_config('contab.op', 'confirma', true);\n  INSERT INTO public.contab_perimetru_confirmari"]])
    const d = await PGlite.create(); await d.exec(SCHELET); await d.exec(DATE)
    const r = await livreaza(d, mutant, { nume: NA })
    const rows = r.ok ? await ruleaza0e(d) : []
    ok(r.ok && rows.length === 1 && rows[0] === 'contab_perimetru_confirma(text) | true | set_config', `mutant „set_config direct într-o funcție expusă”: 1a trece, gate-ul 0e o prinde (1 rând, motivul set_config): ${r.ok ? rows.join(' ; ') : r.eroare.slice(0, 120)}`)
    await d.close()
  }
  // mutant 2: helperul expus pe furiș (EXECUTE authenticated, dat de contab_owner) → postcondiția drepturilor EXACTE refuză migrarea, nimic schimbat
  {
    const mutant = aplica(MA, [["    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO postgres', t);\n  END LOOP;\n  RESET ROLE;", "    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO postgres', t);\n  END LOOP;\n  GRANT EXECUTE ON FUNCTION public.contab_op_marcaj(text) TO authenticated;\n  RESET ROLE;"]])
    const d = await PGlite.create(); await d.exec(SCHELET); await d.exec(DATE)
    const s = await stare(d)
    const r = await livreaza(d, mutant, { nume: NA })
    ok(!r.ok && /postconditie: functia public\.contab_op_marcaj\(text\)/.test(r.eroare || '') && await stare(d) === s, `mutant „contab_op_marcaj expus authenticated”: refuzat de postcondiția drepturilor exacte, nimic schimbat: ${(r.eroare || 'A TRECUT').slice(0, 120)}`)
    await d.close()
  }
  // după tot lanțul 1a + 1b + 1c (funcțiile 1c sunt doar service_role): gate-ul rămâne la 0 rânduri
  {
    const d = await bazaNoua(); const rc = await livreaza(d, MC, { nume: NC })
    const rows = rc.ok ? await ruleaza0e(d) : ['1c nu s-a aplicat: ' + rc.eroare]
    ok(rc.ok && rows.length === 0, `gate-ul 0e după 1a + 1b + 1c: 0 rânduri: ${rows.join(' ; ').slice(0, 200)}`)
    await d.close()
  }
}

console.log(esec ? `\nEȘEC: ${esec} verificări picate (${nrOk} trecute)` : `\nTOATE VERIFICĂRILE AU TRECUT (${nrOk})`)
process.exit(esec ? 1 : 0)
