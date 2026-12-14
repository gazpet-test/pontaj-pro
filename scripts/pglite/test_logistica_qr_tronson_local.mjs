// Proba LOCALĂ a migrării 20270213a (Logistică / QR: tronsonul la alimentare) pe PGlite — NU atinge nicio bază reală.
// Baza: scheletul rezervorului (supabase/tests/20270210b_logistica_rezervor_santier_schelet.sql) + suplimentul 20270213a (proiectele, tronsoanele
//   în forma din dump, politica restrictivă a contului restrâns) + 20270210b APLICATĂ ca runnerul.
//   NOTĂ: pe main migrarea rezervorului a fost redenumită 20270210a → 20270210b (același corp al RPC-ului, aceeași amprentă a obiectelor);
//   textul migrării 20270213a (comentarii + mesajul de refuz) o numește încă „20270210a_logistica_rezervor_santier” (păstrată octet cu octet). Apoi 20270213a ca runnerul: marcaj + plafon 5000 +
//   pașii L15 v2 generați (manifestul = lista revizuită) + garda finală reală. Revenirea cu 2000.
// TOTUL rulează ca rolul de livrare din producție (L25): postgres NOSUPERUSER (CREATEROLE, CREATEDB, BYPASSRLS), membru al rolurilor API; superuser-ul
//   bootstrap (oid 10) e redenumit supabase_admin, ca pe Supabase. PGlite 0.4.x (PostgreSQL 17, ca producția): PGLITE_DIR, implicit .tmp/pglite.
// Datele: sintetice. Proiectele: P11 cu 3 tronsoane (1001 T1, 1002 T2, 1003 T3), P12 cu UN tronson (1004 U1), P13 cu 2 (1005 A, 1006 B).
//   Șantierele (din 20270210a): 4 → P11 (rezervorul R1), 6 → P12 (R2), 7 → P13 (fără rezervor), 8 → P13 (inactiv), 9 → fără proiect.
// Secțiuni (--sectiune t0,t1,…; implicit toate):
//   t0  forma (validatorul runnerului, LF fără BOM, generatorul la zi, blocul AMPRENTA identic), refuzurile migrării, livrarea L15 v2, reaplicarea
//   t1  drepturile (fiecare obiect pe fiecare rol API)
//   t2  definițiile: tronsoanele unui șantier (>= 2, contul restrâns), lista QR cu „ultimul tronson”
//   t3  garda pe căile directe (ecran / import ca authenticated, edge Rompetrol ca service_role): INSERT / UPDATE, mutarea șantierului, CHECK-ul
//   t4  RPC-ul QR: tronsonul scris, idempotența cu tronsonul în cheie, refuzurile fără scriere, apelul funcției edge vechi (12 parametri numiți)
//   t5  raportul lunar (așteptatul calculat independent în JS), contul restrâns, fusul sesiunii
//   t6  GATE 0e (scripts/control_0e.sql, verbatim) + porțile Izometrie (scripts/izometrie/porti_regula.mjs)
//   t7  revenirea: refuzuri, aplicare → revenire (= starea de dinainte EXACT, RPC-ul din 20270210a merge) → reaplicare
//   t8  MUTANȚI ai migrării (fiecare TREBUIE prins de comportament; cu postcondițiile întregi, refuzat la aplicare)
// Concurența (două sesiuni) nu se poate în PGlite: supabase/tests/20270213a_logistica_qr_tronson_concurenta.sh (pe clonă, coordonatorul).
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_logistica_qr_tronson_local.mjs
//   (--scrie-obiecte rescrie lista revizuită L15; --scrie-constante pune AMPRENTA / TRIGGERE din catalog în migrare + revenire)
import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { randomBytes, randomUUID } from 'node:crypto'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 'qrtr_'))
const citesteBrut = rel => readFileSync(join(ROOT, rel), 'utf8')
const citeste = rel => citesteBrut(rel).replace(/\r/g, '')
const NUME = '20270213a_logistica_qr_tronson', NUME_210 = '20270210b_logistica_rezervor_santier'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME}_ROLLBACK.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`
const F_SCH = `supabase/tests/${NUME}_schelet.sql`
// scheletul lui 20270210a a fost scris pentru superuser: ca postgres NOSUPERUSER, proprietarul lui auth.uid() (supabase_auth_admin) cere CREATE pe
// schema auth (pe Supabase schema auth e a lui supabase_admin); singura adaptare, verificată unică
const SCHELET = (() => {
  const s = citeste(`supabase/tests/${NUME_210}_schelet.sql`), a = 'CREATE SCHEMA auth;\n'
  if (s.split(a).length !== 2) throw new Error('scheletul 20270210b: CREATE SCHEMA auth nu apare o dată')
  return s.replace(a, a + 'GRANT CREATE ON SCHEMA auth TO supabase_auth_admin;\n') + '\n' + citeste(F_SCH)
})()
let MIG = citeste(F_MIG), REV = citeste(F_REV)
const MIG_210 = citeste(`supabase/migrations/${NUME_210}.sql`), REV_210 = citeste(`supabase/revenire/${NUME_210}_ROLLBACK.sql`)
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }
const SECTIUNI = (arg('--sectiune') || 't0,t1,t2,t3,t4,t5,t6,t7,t8').split(',')
const ruleaza = s => SECTIUNI.includes(s)
const gen = (...a) => execFileSync('bash', [join(ROOT, 'scripts/livrare_amprenta_gen.sh'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const validator = (fisier, ...opt) => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const PLAFON_LIVRARE = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_REVENIRE = 2000
const garda = (nume, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), nume, String(plafon), final], { encoding: 'utf8' })

// ── rolul de livrare ca în producție (L25): oid 10 = supabase_admin (superuser); postgres = rol obișnuit NOSUPERUSER, proprietarul obiectelor ──
const BOOT_NOSUPER = ['CREATE ROLE cp_boot SUPERUSER', 'SET SESSION AUTHORIZATION cp_boot', 'ALTER ROLE postgres RENAME TO supabase_admin',
  'SET SESSION AUTHORIZATION supabase_admin', 'DROP ROLE cp_boot', 'CREATE ROLE postgres LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB BYPASSRLS',
  "DO $g$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $g$", 'GRANT ALL ON SCHEMA public TO postgres',
  // rolurile API și supabase_auth_admin (proprietarul lui auth.uid(), ca pe Supabase) le face superuser-ul; postgres e membru al lor
  'CREATE ROLE anon NOLOGIN NOINHERIT', 'CREATE ROLE authenticated NOLOGIN NOINHERIT', 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS',
  'CREATE ROLE supabase_auth_admin NOLOGIN', 'GRANT anon, authenticated, service_role, supabase_auth_admin TO postgres']
async function pgliteNou() {
  const db = await PGlite.create()
  for (const s of BOOT_NOSUPER) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, session_user::text AS su, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s, (SELECT rolname::text FROM pg_roles WHERE oid = 10) AS boot")).rows[0]
  if (r.cu !== 'postgres' || r.su !== 'postgres' || r.s !== false || r.boot !== 'supabase_admin') throw new Error('pgliteNou: rolul de livrare nu e postgres NOSUPERUSER: ' + JSON.stringify(r))
  return db
}

async function caRunner(db, nume, text, { plafon = PLAFON_LIVRARE, marcajPlafon = true, marcaj = true, l15 = 'inainte', aprobat = '-', manifest = '-', final = 'COMMIT' } = {}) {
  const pre = plafon ? `SET transaction_timeout = ${plafon};` : 'SET transaction_timeout = 0;'
  const mp = marcajPlafon ? `SELECT set_config('gazpet.plafon_tranzactie', '${plafon}:' || txid_current(), true);` : ''
  const mk = marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);` : ''
  const T = randomBytes(8).toString('hex')
  const ina = l15 === 'nimic' ? '' : gen('inainte', T, aprobat)
  const dupa = l15 === 'livrare' ? gen('dupa', T, aprobat, manifest) : ''
  const jurnal = []
  try {
    await db.exec('RESET ROLE; ' + pre)
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; ${mk} ${mp}`)
    await db.exec(ina + '\n' + text + '\n;\n' + dupa, { onNotice: n => jurnal.push(n.message) })
    await db.exec(final, { onNotice: n => jurnal.push(n.message) })
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja anulată */ } e.jurnal = jurnal; throw e } finally { await db.exec('SET transaction_timeout = 0;') }
  return jurnal
}
const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME + '_ROLLBACK', text, { l15: 'nimic', plafon: PLAFON_REVENIRE, ...o })
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
const eroare = async p => { try { await p; return null } catch (e) { return e.message } }
const q1 = async (db, sql, p) => (await db.query(sql, p)).rows[0]
const val = async (db, sql, p) => { const r = await q1(db, sql, p); return r ? Object.values(r)[0] : undefined }
function aplica(text, lista) {
  let t = text
  for (const [din, in_] of lista || []) {
    const n = t.split(din).length - 1
    if (n !== 1) throw new Error(`mutantul găsește textul de ${n} ori (cerut 1): ` + din.slice(0, 90))
    t = t.split(din).join(in_)
  }
  return t
}

// ── datele sintetice ──
const uid = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0')
const U = { LOG: uid(1), RESTRANS: uid(2) }
const DATE = `
INSERT INTO public.sites (id, name, active) VALUES (4, 'SANT_T_LOT1', true), (6, 'SANT_T_LOT2', true), (7, 'SANT_T_FARA', true), (8, 'SANT_T_INCHIS', false), (9, 'SANT_T_DOUA', true);
INSERT INTO public.logistica_rezervoare (id, nume, tip, activ, stoc_curent_litri) VALUES
  (1, 'REZ_T_1', 'rezervor_propriu', true, 1000), (2, 'REZ_T_2', 'rezervor_propriu', true, 500), (3, 'STATIE_T_EXT', 'statie_externa', true, 0);
SELECT setval('public.logistica_rezervoare_id_seq', 100);
INSERT INTO public.logistica_active (id, cod_intern, marca, model, nr_inmatriculare, km_actuali, ore_functionare_actuale) VALUES
  (101, 'UT_T_101', 'MARCA_T', 'EXCAVATOR_T', NULL, NULL, 1000), (102, 'UT_T_102', 'MARCA_T', 'AUTO_T', 'PH01TST', 50000, NULL);
INSERT INTO public.employees (id, name) VALUES (500, 'SOFER_T UNU'), (501, 'SOFER_T DOI');
INSERT INTO auth.users (id) VALUES ('${U.LOG}'), ('${U.RESTRANS}');
INSERT INTO public.profiles (id, name) VALUES ('${U.LOG}', 'LOG_T'), ('${U.RESTRANS}', 'RESTRANS_T');
INSERT INTO public.executie_proiecte (id, nume, cod_intern) VALUES (11, 'PROIECT_T_11', 'P_T_11'), (12, 'PROIECT_T_12', 'P_T_12'), (13, 'PROIECT_T_13', 'P_T_13');
INSERT INTO public.executie_tronsoane (id, proiect_id, cod, denumire, ordine) VALUES
  (1003, 11, 'T3', 'Tronson trei', 3), (1001, 11, 'T1', 'Tronson unu', 1), (1002, 11, 'T2', NULL, 2),
  (1004, 12, 'U1', 'Singurul', 1), (1005, 13, 'A', 'Alfa', 0), (1006, 13, 'B', 'Beta', 0);
UPDATE public.sites SET proiect_id = v.p FROM (VALUES (4, 11), (6, 12), (7, 13), (8, 13)) v(s, p) WHERE id = v.s;
INSERT INTO public.t_cont_restrans (profile_id, proiect_id) VALUES ('${U.RESTRANS}', 13);`
const LEGATURI_210 = `UPDATE public.logistica_rezervoare SET site_id = v.s FROM (VALUES (1, 4), (2, 6)) v(r, s) WHERE id = v.r;`
async function bazaInainte() {
  const db = await pgliteNou()
  await db.exec(SCHELET)
  await db.exec(DATE)
  await caRunner(db, NUME_210, MIG_210)     // 20270210a aplicată ca runnerul (dependența)
  await db.exec(LEGATURI_210)
  return db
}

// ── apelurile ca rolurile aplicației (SET LOCAL ROLE + claim-ul sub, ca PostgREST) ──
async function caRol(db, rol, sql, params, { tz, sub } = {}) {
  await db.exec(`RESET ROLE; BEGIN; SET LOCAL ROLE ${rol};${tz ? ` SET LOCAL timezone = '${tz}';` : ''}${sub ? ` SELECT set_config('request.jwt.claim.sub', '${sub}', true);` : ''}`)
  try { const r = await db.query(sql, params); await db.exec('COMMIT'); return { rows: r.rows } }
  catch (e) { await db.exec('ROLLBACK'); return { err: e.code || 'X', msg: e.message } }
}
const SEMN = 'public.fn_qr_alimentare_oscar(p_cerere => $1::uuid, p_active_id => $2::integer, p_site_id => $3::integer, p_cantitate => $4::numeric, p_sofer_id => $5::integer, p_ore => $6::integer, p_km => $7::integer, p_geo_lat => $8::numeric, p_geo_lng => $9::numeric, p_foto_pompa => $10::text, p_user_agent => $11::text, p_observatii => $12::text'
// apelul RPC-ului ca funcția edge (service_role, parametri numiți ca PostgREST); vechi = edge-ul de dinainte (fără parametrii tronsonului)
async function RPC(db, p, o = {}) {
  const a = [p.cerere ?? null, p.activ ?? 101, p.santier ?? 4, p.litri ?? 10, p.sofer ?? 500, p.ore ?? 1100, p.km ?? null, 44.9, 26.0, null, 'UA_T', '[QR] Șofer: SOFER_T UNU']
  const sql = o.vechi ? `SELECT ${SEMN}) AS r` : `SELECT ${SEMN}, p_tronson_id => $13::bigint, p_tronson_nu_stiu => $14::boolean) AS r`
  if (!o.vechi) a.push(p.tronson ?? null, p.nuStiu ?? false)
  const r = await caRol(db, o.rol || 'service_role', sql, a, o)
  return r.err ? r : r.rows[0].r
}
const nrAlim = async db => Number(await val(db, 'SELECT count(*)::int AS n FROM public.logistica_alimentari'))
const stoc = async (db, id) => Number(await val(db, 'SELECT stoc_curent_litri::text AS s FROM public.logistica_rezervoare WHERE id = $1', [id]))
// INSERT direct (ecranul / importul ca authenticated; funcția edge Rompetrol ca service_role)
const insDirect = (db, rol, { activ = 101, santier = 4, tronson = null, nuStiu = false, data = null, litri = 5, sursa = null } = {}) => caRol(db, rol,
  `INSERT INTO public.logistica_alimentari (active_id, data_alimentare, cantitate_litri, site_id, tronson_id, tronson_nu_stiu, qr_sursa, statie_combustibil)
   VALUES ($1, coalesce($2::date, DATE '2026-11-15'), $3, $4, $5, $6, $7, 'STATIE_T_LIBERA') RETURNING id`, [activ, data, litri, santier, tronson, nuStiu, sursa], { sub: U.LOG })
const updDirect = (db, rol, id, set, params = []) => caRol(db, rol, `UPDATE public.logistica_alimentari SET ${set} WHERE id = $1 RETURNING id`, [id, ...params], { sub: U.LOG })

// comportamentul (grupuri, ca mutanții să poată ținti); întoarce lista abaterilor
async function verifica(db, { doar } = {}) {
  const ab = []
  const vrea = g => !doar || doar.includes(g)
  const cere = (c, m) => { if (!c) ab.push(m) }
  // r6 (Jakarinos r5 P2): o citire picată NU devine listă goală: eroarea rămâne în abateri, marcată AUXILIAR (proba devine invalidă)
  const rd = (r, ce) => { if (!r || r.err || !Array.isArray(r.rows)) { ab.push(`AUXILIAR ${ce} → ${r?.err ?? 'fara rezultat'} ${r?.msg ?? ''}`); return [] } return r.rows }
  if (vrea('drepturi')) {
    for (const rol of ['anon', 'authenticated']) {
      const a = await RPC(db, { cerere: randomUUID() }, { rol, sub: U.LOG })
      cere(a.err === '42501', `drepturi: ${rol} cheamă fn_qr_alimentare_oscar → ${a.err || JSON.stringify(a)}`)
      const b = await caRol(db, rol, 'SELECT * FROM public.fn_qr_tronsoane(101)', [], { sub: U.LOG })
      cere(b.err === '42501', `drepturi: ${rol} cheamă fn_qr_tronsoane → ${b.err || 'TRECE'}`)
      for (const f of ['public.fn_alimentari_tronson_valid(4, 1001::bigint)', 'public.fn_alimentari_tronson_garda()']) {
        const c = await caRol(db, rol, `SELECT ${f}`, [], { sub: U.LOG })
        cere(c.err === '42501', `drepturi: ${rol} cheamă ${f} → ${c.err || 'TRECE'}`)
      }
    }
    const c = await caRol(db, 'service_role', 'SELECT public.fn_alimentari_tronson_valid(4, 1001::bigint)')
    cere(c.err === '42501', `drepturi: service_role cheamă fn_alimentari_tronson_valid → ${c.err || 'TRECE'}`)
    const d = await caRol(db, 'anon', 'SELECT * FROM public.fn_tronsoane_santier(NULL)')
    cere(d.err === '42501', `drepturi: anon cheamă fn_tronsoane_santier → ${d.err || 'TRECE'}`)
    const e = await caRol(db, 'anon', 'SELECT * FROM public.v_logistica_litri_tronson_luna')
    cere(e.err === '42501', `drepturi: anon citește raportul → ${e.err || 'TRECE'}`)
    // (refuzul de mai sus vine și din funcția din WHERE: dreptul pe view se verifică separat, ca un drept dat din greșeală să nu fie mascat)
    const e2 = await val(db, `SELECT has_table_privilege('anon', 'public.v_logistica_litri_tronson_luna', 'SELECT') OR has_table_privilege('anon', 'public.v_logistica_litri_tronson_luna', 'INSERT') AS x`)
    cere(e2 === false, `drepturi: anon nu are niciun drept pe view-ul raportului (${e2})`)
    const f = await caRol(db, 'authenticated', 'SELECT count(*)::int AS n FROM public.v_logistica_litri_tronson_luna', [], { sub: U.LOG })
    cere(!f.err, `drepturi: authenticated citește raportul → ${f.err || 'ok'}`)
    const g = await caRol(db, 'authenticated', 'SELECT count(*)::int AS n FROM public.fn_tronsoane_santier(NULL)', [], { sub: U.LOG })
    cere(!g.err, `drepturi: authenticated cheamă fn_tronsoane_santier → ${g.err || 'ok'}`)
  }
  if (vrea('definitie')) {
    const r = rd(await caRol(db, 'authenticated', 'SELECT site_id, tronson_id FROM public.fn_tronsoane_santier(NULL)', [], { sub: U.LOG }), 'definitie: lista')
    // așteptatul scris de mână: șantierul 4 (P11, 3 tronsoane, ordinea 1-2-3), 7 și 8 (P13, 2 tronsoane, ordine 0 → după cod A, B); 6 (P12, un tronson) și 9 (fără proiect) NU
    cere(JSON.stringify(r.map(x => [x.site_id, Number(x.tronson_id)])) === JSON.stringify([[4, 1001], [4, 1002], [4, 1003], [7, 1005], [7, 1006], [8, 1005], [8, 1006]]),
      `definitie: tronsoanele șantierelor ${JSON.stringify(r)}`)
    const r4 = rd(await caRol(db, 'service_role', 'SELECT tronson_id, cod, denumire FROM public.fn_tronsoane_santier(4)'), 'definitie: santierul 4')
    cere(r4.length === 3 && r4[1].cod === 'T2' && r4[1].denumire === null, `definitie: șantierul 4 ca service_role ${JSON.stringify(r4)}`)
    const r6 = rd(await caRol(db, 'service_role', 'SELECT * FROM public.fn_tronsoane_santier(6)'), 'definitie: santierul 6')
    cere(r6.length === 0, `definitie: șantierul 6 (proiect cu UN tronson) → nimic: ${JSON.stringify(r6)}`)
    const rr = rd(await caRol(db, 'authenticated', 'SELECT DISTINCT site_id FROM public.fn_tronsoane_santier(NULL) ORDER BY 1', [], { sub: U.RESTRANS }), 'definitie: contul restrans')
    cere(JSON.stringify(rr.map(x => x.site_id)) === '[7,8]', `definitie: contul restrâns la P13 vede doar șantierele 7, 8: ${JSON.stringify(rr)}`)
  }
  if (vrea('ultim')) {
    // utilajul 101: pe șantierul 4 a folosit T1 (01.11), apoi T3 (10.11), apoi „nu știu” (12.11) → ultimul TRONSON = T3; utilajul 102: T2 pe 4
    const ids = []
    for (const [activ, tronson, nuStiu, data] of [[101, 1001, false, '2026-11-01'], [101, 1003, false, '2026-11-10'], [101, null, true, '2026-11-12'], [102, 1002, false, '2026-11-05']]) {
      const r = await insDirect(db, 'service_role', { activ, tronson, nuStiu, data })
      ids.push(rd(r, 'ultim: pregatirea (INSERT)')[0]?.id)
    }
    const u = rd(await caRol(db, 'service_role', 'SELECT site_id, tronson_id, ultim FROM public.fn_qr_tronsoane(101) WHERE ultim'), 'ultim: utilajul 101')
    cere(JSON.stringify(u.map(x => [x.site_id, Number(x.tronson_id)])) === '[[4,1003]]', `ultim: utilajul 101 → T3 pe șantierul 4: ${JSON.stringify(u)}`)
    const u2 = rd(await caRol(db, 'service_role', 'SELECT site_id, tronson_id FROM public.fn_qr_tronsoane(102) WHERE ultim'), 'ultim: utilajul 102')
    cere(JSON.stringify(u2.map(x => [x.site_id, Number(x.tronson_id)])) === '[[4,1002]]', `ultim: utilajul 102 → T2: ${JSON.stringify(u2)}`)
    const tot = rd(await caRol(db, 'service_role', 'SELECT count(*)::int AS n FROM public.fn_qr_tronsoane(101)'), 'ultim: numarul din lista QR')[0]?.n
    cere(tot === 7, `ultim: lista QR = tronsoanele tuturor șantierelor (7): ${tot}`)
    await db.query('DELETE FROM public.logistica_alimentari WHERE id = ANY($1)', [ids.filter(Boolean)])
  }
  if (vrea('garda')) {
    const n0 = await nrAlim(db), idMax0 = Number(await val(db, 'SELECT coalesce(max(id), 0)::int AS m FROM public.logistica_alimentari'))
    for (const rol of ['authenticated', 'service_role']) {
      const a = await insDirect(db, rol, { tronson: 1001 })
      cere(a.rows?.length === 1, `garda: ${rol} INSERT cu tronsonul proiectului (T1 pe 4) → ${a.err || 'ok'} ${a.msg || ''}`)
      const b = await insDirect(db, rol, { tronson: 1005 })
      cere(b.err === '23514' && /^TRONSON_INVALID/.test(b.msg), `garda: ${rol} INSERT cu tronson străin (A pe 4) → ${b.err} ${b.msg}`)
      const c = await insDirect(db, rol, { tronson: 1001, santier: null })
      cere(c.err === '23514', `garda: ${rol} INSERT cu tronson fără șantier → ${c.err || 'TRECE'}`)
      const d = await insDirect(db, rol, { tronson: 1001, santier: 9 })
      cere(d.err === '23514', `garda: ${rol} INSERT pe șantier fără proiect → ${d.err || 'TRECE'}`)
      const e = await insDirect(db, rol, { tronson: 999999 })
      cere(e.err === '23514', `garda: ${rol} INSERT cu tronson inexistent → ${e.err || 'TRECE'}`)
      const e2 = await insDirect(db, rol, { tronson: 1004, santier: 6 })
      cere(e2.err === '23514', `garda: ${rol} INSERT cu tronsonul unic al proiectului (nu e în listă) → ${e2.err || 'TRECE'}`)
      const f = await insDirect(db, rol, { tronson: 1001, nuStiu: true })
      cere(f.err === '23514' && /tronson_nu_stiu_ck|TRONSON_INVALID/.test(f.msg), `garda: ${rol} tronson + „nu știu” = CHECK → ${f.err} ${f.msg}`)
      const g = await insDirect(db, rol, { nuStiu: true })
      cere(g.rows?.length === 1, `garda: ${rol} „nu știu” fără tronson → ${g.err || 'ok'}`)
      // UPDATE: tronsonul schimbat pe unul străin = refuz; pe unul al proiectului = ok; mutarea pe alt șantier cu tronsonul vechi = refuz
      const id = a.rows?.[0]?.id ?? -1
      const h = await updDirect(db, rol, id, 'tronson_id = $2', [1005])
      cere(h.err === '23514', `garda: ${rol} UPDATE pe tronson străin → ${h.err || 'TRECE'}`)
      const i = await updDirect(db, rol, id, 'tronson_id = $2', [1002])
      cere(i.rows?.length === 1, `garda: ${rol} UPDATE pe alt tronson al proiectului → ${i.err || 'ok'} ${i.msg || ''}`)
      const j = await updDirect(db, rol, id, 'site_id = $2', [7])
      cere(j.err === '23514', `garda: ${rol} mutarea pe alt șantier (alt proiect) cu tronsonul vechi → ${j.err || 'TRECE'}`)
      const k = await updDirect(db, rol, id, 'site_id = $2, tronson_id = $3', [7, 1006])
      cere(k.rows?.length === 1, `garda: ${rol} mutarea pe alt șantier cu tronsonul lui → ${k.err || 'ok'} ${k.msg || ''}`)
    }
    // rândul vechi rămas cu un tronson care nu mai e al proiectului (șantierul mutat în alt proiect): o corectură fără tronson / șantier trece
    const r = await insDirect(db, 'service_role', { tronson: 1001 })
    await db.query('UPDATE public.sites SET proiect_id = 12 WHERE id = 4')
    const s = await updDirect(db, 'authenticated', r.rows?.[0]?.id ?? -1, 'cantitate_litri = 6')
    cere(s.rows?.length === 1, `garda: corectura de cantitate pe rândul vechi → ${s.err || 'ok'} ${s.msg || ''}`)
    const t = await updDirect(db, 'authenticated', r.rows?.[0]?.id ?? -1, 'tronson_id = tronson_id')
    cere(t.rows?.length === 1, `garda: tronsonul „rescris” cu aceeași valoare (formular întreg) pe rândul vechi → ${t.err || 'ok'}`)
    await db.query('UPDATE public.sites SET proiect_id = 11 WHERE id = 4')
    cere(await nrAlim(db) === n0 + 5, `garda: rândurile scrise = doar cele permise (${await nrAlim(db) - n0}, așteptat 5)`)
    await db.query('DELETE FROM public.logistica_alimentari WHERE id > $1', [idMax0])
  }
  if (vrea('rpc')) {
    const n0 = await nrAlim(db), s0 = await stoc(db, 1)
    const k = randomUUID()
    const r = await RPC(db, { cerere: k, tronson: 1002 })
    const a = r.ok ? await q1(db, 'SELECT tronson_id, tronson_nu_stiu, site_id, qr_cerere_id::text AS k FROM public.logistica_alimentari WHERE id = $1', [r.alimentare_id]) : null
    cere(r.ok === true && r.deja === false && a && Number(a.tronson_id) === 1002 && a.tronson_nu_stiu === false && a.k === k, `rpc: alimentarea cu T2 → ${JSON.stringify(r)} ${JSON.stringify(a)}`)
    const r2 = await RPC(db, { cerere: k, tronson: 1002 })
    cere(r2.ok === true && r2.deja === true && r2.alimentare_id === r.alimentare_id, `rpc: retrimiterea cu același tronson = deja: ${JSON.stringify(r2)}`)
    for (const [et, alt] of [['alt tronson', { tronson: 1001 }], ['fără tronson', {}], ['„nu știu”', { nuStiu: true }]]) {
      const r3 = await RPC(db, { cerere: k, ...alt })
      cere(r3.ok === false && r3.cod === 'CERERE_ALTA', `rpc: aceeași cheie, ${et} → ${JSON.stringify(r3)}`)
    }
    const k2 = randomUUID()
    const r4 = await RPC(db, { cerere: k2, nuStiu: true })
    const r5 = await RPC(db, { cerere: k2, nuStiu: true })
    const b = r4.ok ? await q1(db, 'SELECT tronson_id, tronson_nu_stiu FROM public.logistica_alimentari WHERE id = $1', [r4.alimentare_id]) : null
    cere(r4.ok && b && b.tronson_id === null && b.tronson_nu_stiu === true && r5.deja === true, `rpc: „nu știu” scris și retrimis → ${JSON.stringify(r4)} ${JSON.stringify(b)} ${JSON.stringify(r5)}`)
    const r6 = await RPC(db, { cerere: k2 })
    cere(r6.cod === 'CERERE_ALTA', `rpc: „nu știu” apoi fără nimic, aceeași cheie → ${JSON.stringify(r6)}`)
    // funcția edge VECHE (12 parametri numiți): merge, fără tronson
    const r7 = await RPC(db, { cerere: randomUUID() }, { vechi: true })
    const c = r7.ok ? await q1(db, 'SELECT tronson_id, tronson_nu_stiu FROM public.logistica_alimentari WHERE id = $1', [r7.alimentare_id]) : null
    cere(r7.ok === true && c && c.tronson_id === null && c.tronson_nu_stiu === false, `rpc: apelul edge-ului vechi (12 parametri) → ${JSON.stringify(r7)} ${JSON.stringify(c)}`)
    cere(await nrAlim(db) === n0 + 3 && await stoc(db, 1) === s0 - 30, `rpc: 3 rânduri, stocul R1 −30 (${await nrAlim(db) - n0}, ${s0 - await stoc(db, 1)})`)
    // refuzurile tronsonului: nimic scris, stocul neatins
    const n1 = await nrAlim(db), s1 = await stoc(db, 1)
    for (const [et, p] of [['tronson străin', { tronson: 1005 }], ['tronson inexistent', { tronson: 999999 }], ['tronson + „nu știu”', { tronson: 1001, nuStiu: true }],
      ['tronson negativ', { tronson: -1 }], ['tronsonul proiectului cu UN tronson pe alt șantier', { tronson: 1004 }],
      ['tronsonul unic al propriului șantier (proiect cu UN tronson: câmpul nu apare)', { santier: 6, tronson: 1004 }]]) {
      const x = await RPC(db, { cerere: randomUUID(), ...p })
      cere(x.ok === false && x.cod === 'TRONSON_INVALID', `rpc: ${et} → ${JSON.stringify(x)}`)
    }
    // refuzurile vechi rămân (regresie 20270210a)
    for (const [et, p, cod] of [['fără rezervor', { santier: 7, tronson: 1005 }, 'FARA_REZERVOR'], ['șantier inactiv', { santier: 8, tronson: 1005 }, 'SANTIER_INACTIV'],
      ['ore zero', { ore: 0 }, 'CITIRE_BORD_INVALIDA'], ['stoc insuficient', { santier: 6, litri: 600 }, 'STOC_INSUFICIENT']]) {
      const x = await RPC(db, { cerere: randomUUID(), ...p })
      cere(x.ok === false && x.cod === cod, `rpc: regresie ${et} → ${JSON.stringify(x)}`)
    }
    cere(await nrAlim(db) === n1 && await stoc(db, 1) === s1, 'rpc: refuzurile nu scriu nimic (rânduri, stoc)')
    // pe șantierul 6 (proiect cu UN tronson): câmpul nu apare, alimentarea fără tronson merge
    const r8 = await RPC(db, { cerere: randomUUID(), santier: 6 })
    cere(r8.ok === true, `rpc: șantier fără tronsoane, fără tronson → ${JSON.stringify(r8)}`)
  }
  if (vrea('raport')) {
    // date proprii, în noiembrie 2025 (nimic altceva în luna aceea): așteptatul calculat în JS din aceeași listă (L25)
    const randuri = [
      // [utilaj, santier, tronson, nu_stiu, data, litri]
      [101, 4, 1001, false, '2025-11-01', 10], [101, 4, 1001, false, '2025-11-30', 15.5], [102, 4, 1002, false, '2025-11-15', 7],
      [101, 4, null, true, '2025-11-20', 3], [101, 4, null, false, '2025-11-21', 4], [101, 4, null, false, '2025-11-22', 6],
      [101, 7, 1005, false, '2025-11-02', 8], [101, 6, null, false, '2025-11-03', 100], [101, 7, null, false, '2025-11-04', 1.25],
      [101, 9, null, false, '2025-11-05', 50], [101, 6, null, true, '2025-11-06', 2], [101, 4, 1001, false, '2025-12-01', 99], [101, 4, 1001, false, '2025-10-31', 77]]
    const ids = []
    for (const [activ, santier, tronson, nuStiu, data, litri] of randuri) ids.push(rd(await insDirect(db, 'service_role', { activ, santier, tronson, nuStiu, data, litri }), 'raport: pregatirea (INSERT)')[0]?.id)
    const tron2 = new Set([4, 7, 8])   // șantierele cu >= 2 tronsoane (scris de mână din DATE)
    const astept = new Map()
    for (const [, santier, tronson, nuStiu, data, litri] of randuri) {
      if (!data.startsWith('2025-11')) continue
      if (!(tronson != null || nuStiu || tron2.has(santier))) continue
      const stare = tronson != null ? 'tronson' : nuStiu ? 'nu_stiu' : 'necompletat'
      const k = `${santier}|${tronson ?? '-'}|${stare}`
      const v = astept.get(k) || { litri: 0, nr: 0 }
      astept.set(k, { litri: v.litri + litri, nr: v.nr + 1 })
    }
    for (const tz of ['Europe/Bucharest', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      const r = rd(await caRol(db, 'authenticated', `SELECT luna::text AS l, site_id, tronson_id, stare, litri::text AS litri, nr_alimentari FROM public.v_logistica_litri_tronson_luna
        WHERE luna = DATE '2025-11-01'`, [], { sub: U.LOG, tz }), `raport: noiembrie (${tz})`)
      const gasit = new Map(r.map(x => [`${x.site_id}|${x.tronson_id ?? '-'}|${x.stare}`, { litri: Number(x.litri), nr: x.nr_alimentari }]))
      const dif = [...new Set([...astept.keys(), ...gasit.keys()])].filter(k => JSON.stringify(astept.get(k)) !== JSON.stringify(gasit.get(k)))
      cere(dif.length === 0 && r.every(x => x.l === '2025-11-01'), `raport (${tz}): noiembrie 2025 = așteptatul din JS ${dif.map(k => `${k}: ${JSON.stringify(gasit.get(k))} ≠ ${JSON.stringify(astept.get(k))}`).join(' | ')}`)
    }
    const dec = rd(await caRol(db, 'authenticated', `SELECT litri::text AS litri FROM public.v_logistica_litri_tronson_luna WHERE luna = DATE '2025-12-01' AND tronson_id = 1001`, [], { sub: U.LOG }), 'raport: decembrie')
    cere(dec.length === 1 && Number(dec[0].litri) === 99, `raport: 1 decembrie în decembrie ${JSON.stringify(dec)}`)
    await db.query('DELETE FROM public.logistica_alimentari WHERE id = ANY($1)', [ids.filter(Boolean)])
  }
  return ab
}

// ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// constantele din catalog (după aplicarea cu postcondițiile scoase) — doar cu --scrie-constante
if (process.argv.includes('--scrie-constante')) {
  const db = await bazaInainte()
  const POST = '-- ─── 9. Postcondiții'
  await aplicaMig(db, MIG.slice(0, MIG.indexOf(POST)))
  const bloc = MIG.slice(MIG.indexOf('  -- AMPRENTA_20270213a_INCEPUT\n'), MIG.indexOf('  -- AMPRENTA_20270213a_SFARSIT\n'))
  await db.exec(`DO $x$ DECLARE v_amp text; BEGIN\n${bloc}\nPERFORM set_config('t.amp', md5(coalesce(v_amp, '')), false); END $x$`)
  const A = await val(db, `SELECT current_setting('t.amp') AS a`)
  const T = await val(db, `SELECT md5(coalesce(string_agg(t.tgname || ':' || p.proname || ':' || t.tgtype || ':' || t.tgenabled::text || ':' || (t.tgqual IS NULL)::text || ':' || t.tgnargs
                    || ':' || md5(replace(p.prosrc, chr(13), '')), ',' ORDER BY t.tgname COLLATE "C"), '')) AS t
    FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgrelid = 'public.logistica_alimentari'::regclass AND NOT t.tgisinternal`)
  for (const f of [F_MIG, F_REV]) {
    let t = citesteBrut(f)
    t = t.replace(/(IS DISTINCT FROM ')(AMPRENTA_20270213A|[0-9a-f]{32})(' THEN\n    RAISE NOTICE 'AMPRENTA_20270213a_TEXT)/g, `$1${A}$3`)
      .replace(/\(asteptat (AMPRENTA_20270213A|[0-9a-f]{32})\)/g, `(asteptat ${A})`)
      .replace(/(IS DISTINCT FROM ')(TRIGGERE_20270213A|[0-9a-f]{32})(' THEN\n    RAISE NOTICE '20270213a: TRIGGERE_ALIMENTARI_DUPA)/g, `$1${T}$3`)
    writeFileSync(join(ROOT, f), t)
  }
  console.log(`constante: AMPRENTA ${A}, TRIGGERE ${T}`)
  MIG = citeste(F_MIG); REV = citeste(F_REV)
  await db.close()
}

if (ruleaza('t0')) {
  console.log('t0. forma, refuzurile migrării, livrarea L15 v2')
  {
    const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_LIVRARE))
    ok(vm.ok && /^OK \d+ /.test(vm.out), 'migrarea trece validatorul cu 5000: ' + vm.out)
    const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
    ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
    for (const f of [F_MIG, F_REV, F_SCH]) {
      const b = readFileSync(join(ROOT, f))
      ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb), `${f}: LF, fără BOM`)
    }
    let gv = true
    try { execFileSync('node', [join(ROOT, 'scripts/pglite/genereaza_20270213a.mjs'), '--verifica'], { stdio: 'pipe' }) } catch { gv = false }
    ok(gv, 'generatorul (RPC-ul 20270210a verbatim + blocul AMPRENTA în revenire + md5 corpului) e la zi')
    const bl = t => t.slice(t.indexOf('  -- AMPRENTA_20270213a_INCEPUT'), t.indexOf('  -- AMPRENTA_20270213a_SFARSIT'))
    ok(bl(MIG).length > 1000 && bl(MIG) === bl(REV), 'blocul AMPRENTA identic în migrare și revenire')
    ok(!/AMPRENTA_20270213A|TRIGGERE_20270213A|MD5_OSCAR/.test(MIG + REV), 'constantele completate (nicio rezervare rămasă)')
    ok(!/EXECUTE\s+(format|'|\$|v_)/i.test(MIG.replace(/GRANT EXECUTE|REVOKE ALL|EXECUTE FUNCTION/g, '')), 'fără SQL dinamic în migrare')
    // r4 (Jakarinos r3 P2): țintele mutanților din scriptul de concurență există EXACT o dată în migrare (altfel mutantul nu s-ar construi)
    const SH = citeste('supabase/tests/20270213a_logistica_qr_tronson_concurenta.sh')
    const tinte = [...SH.matchAll(/^mutant (\d+) "[^"]*" "[^"]*" \\\n  '([^']*)'/gm)].map(m => [m[1], m[2]])
    const rele = tinte.filter(([, x]) => MIG.split(x).length !== 2).map(([n]) => 'M' + n)
    ok(tinte.length === 4 && !rele.length, `scriptul .sh: ${tinte.length} mutanți, fiecare țintă exact o dată în migrare ${rele.join(', ')}`)
  }
  const db = await bazaInainte()
  ok(/garda start invalida/.test(await eroare(aplicaMig(db, MIG, { marcaj: false })) || ''), 'fără marcajul runnerului = refuz')
  ok(/AMPRENTA_GLOBALA_LIPSA/.test(await eroare(aplicaMig(db, MIG, { l15: 'nimic' })) || ''), 'fără pasul L15 „înainte” al runnerului = refuz')
  ok(/PLAFON_TRANZACTIE lipsa/.test(await eroare(aplicaMig(db, MIG, { plafon: 2000 })) || ''), 'plafonul 2000 în loc de 5000 = refuz')
  await db.exec(`CREATE TRIGGER t_strain BEFORE UPDATE ON public.logistica_alimentari FOR EACH ROW EXECUTE FUNCTION public.fn_alimentari_auto_rezervor()`)
  ok(/trigger-ele lui logistica_alimentari nu sunt cele revizuite/.test(await eroare(aplicaMig(db)) || ''), 'un trigger în plus pe logistica_alimentari = refuz')
  await db.exec(`DROP TRIGGER t_strain ON public.logistica_alimentari`)
  // RPC-ul lui 20270210a schimbat (alt corp) = refuz: nu înlocuim o funcție necunoscută
  const corp = await val(db, `SELECT prosrc FROM pg_proc WHERE proname = 'fn_qr_alimentare_oscar'`)
  const antet = `CREATE OR REPLACE FUNCTION public.fn_qr_alimentare_oscar(p_cerere uuid, p_active_id integer, p_site_id integer, p_cantitate numeric, p_sofer_id integer,
    p_ore integer, p_km integer, p_geo_lat numeric, p_geo_lng numeric, p_foto_pompa text, p_user_agent text, p_observatii text) RETURNS jsonb
    LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $x$`
  await db.exec(antet + corp.replace('CERERE_LIPSA', 'CERERE_LIPSA_ALTA') + '$x$')
  ok(/20270210a_logistica_rezervor_santier nu e aplicata sau RPC-ul ei nu e cel revizuit/.test(await eroare(aplicaMig(db)) || ''), 'RPC-ul din 20270210a cu alt corp = refuz')
  await db.exec(antet + corp + '$x$')
  ok(Number(await val(db, `SELECT count(*)::int FROM pg_proc WHERE proname IN ('fn_tronsoane_santier', 'fn_qr_tronsoane', 'fn_alimentari_tronson_valid', 'fn_alimentari_tronson_garda')`)) === 0
    && Number(await val(db, `SELECT count(*)::int FROM pg_attribute WHERE attrelid = 'public.logistica_alimentari'::regclass AND attname LIKE 'tronson%' AND NOT attisdropped`)) === 0,
    'după refuzuri: nimic creat')
  await db.close()
  // fără 20270210a = refuz
  const db0 = await pgliteNou(); await db0.exec(SCHELET); await db0.exec(DATE)
  ok(/20270210a_logistica_rezervor_santier nu e aplicata/.test(await eroare(aplicaMig(db0)) || ''), 'fără 20270210a aplicată = refuz')
  await db0.close()
}

// baza principală (aplicată ca la livrare)
const STARE = async db => (await q1(db, `SELECT jsonb_build_object(
  'col', (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || coalesce(a.attacl::text, '-'), ',' ORDER BY c.relname, a.attnum)
          FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v') AND a.attnum > 0 AND NOT a.attisdropped),
  'con', (SELECT string_agg(k.conname || ' ' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relnamespace = 'public'::regnamespace AND k.contype <> 'n'),
  'idx', (SELECT string_agg(pg_get_indexdef(i.indexrelid), ',' ORDER BY 1) FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid WHERE c.relnamespace = 'public'::regnamespace),
  'trg', (SELECT string_agg(t.tgname || ':' || t.tgfoid::regproc::text, ',' ORDER BY t.tgname) FROM pg_trigger t WHERE NOT t.tgisinternal),
  'pol', (SELECT string_agg(p.polname, ',' ORDER BY p.polname) FROM pg_policy p),
  'acl', (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-'), ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace),
  'fn', (SELECT string_agg(p.proname || '(' || pg_get_function_arguments(p.oid) || '):' || md5(p.prosrc) || ':' || p.prosecdef || ':' || coalesce(array_to_string(p.proconfig, ';'), '-') || ':' || coalesce(p.proacl::text, '-') || ':' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
  'rel', (SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace)) AS s`)).s

async function aplicaLivrare(db, text = MIG) {
  let jg = []
  try { jg = await caRunner(db, NUME, text, { l15: 'livrare', final: 'ROLLBACK' }) } catch (e) { jg = e.jurnal || []; console.log('     ' + e.message) }
  const G = (jg.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = jg.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270213a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase)\n`
    + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(G && fara18.length > 0 && !lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită; lipsă [${lipsa.join(' | ')}] în plus [${plus.join(' | ')}]`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const j = await caRunner(db, NUME, text, { l15: 'livrare', aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_LIVRARE, 'COMMIT') })
  ok(j.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m)) && j.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon 5000 ms\\)`).test(m))
    && j.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)), 'livrarea aprobată: diferența = manifestul; PLAFON_TIMP (5000); LOCK_TINUT declarat')
  return j
}

const DB = await bazaInainte()
const S_INAINTE = await STARE(DB)
{
  let j = []
  try { j = ruleaza('t0') ? await aplicaLivrare(DB) : await aplicaMig(DB) } catch (e) { console.log('     ' + e.message); (e.jurnal || []).filter(m => /AMPRENTA_20270213a_TEXT|TRIGGERE_ALIMENTARI/.test(m)).forEach(m => console.log('     ' + m)) }
  if (ruleaza('t0')) {
    ok(j.some(m => /^20270213a: lock la \d+ ms de la BEGIN/.test(m)), 'NOTICE: lock-ul de aplicare')
    ok(/QR_TRONSON_DEJA_APLICATA/.test(await eroare(aplicaMig(DB)) || ''), 'a doua aplicare = QR_TRONSON_DEJA_APLICATA')
  }
}

for (const [s, titlu, grupuri] of [['t1', 'drepturile', ['drepturi']], ['t2', 'definițiile + ultimul tronson', ['definitie', 'ultim']], ['t3', 'garda pe căile directe', ['garda']],
  ['t4', 'RPC-ul QR', ['rpc']], ['t5', 'raportul lunar', ['raport']]]) {
  if (!ruleaza(s)) continue
  console.log(`${s}. ${titlu}`)
  const ab = await verifica(DB, { doar: grupuri })
  ok(ab.length === 0, `toate verificările (${grupuri.join(', ')})` + (ab.length ? ':\n       - ' + ab.join('\n       - ') : ''))
}

if (ruleaza('t6')) {
  console.log('t6. GATE 0e (scripts/control_0e.sql, verbatim) + porțile Izometrie')
  const C0E = citeste('scripts/control_0e.sql')
  const g0e = async db => (await db.query(C0E)).rows.map(x => `${x.functie} | ${x.motive}`)
  const dbB = await bazaInainte(); const inainte = await g0e(dbB); await dbB.close()
  const dupa = await g0e(DB)
  ok(JSON.stringify(dupa) === JSON.stringify(inainte) && !dupa.some(x => /tronson/.test(x)), `GATE 0e: ${inainte.length} → ${dupa.length} rânduri, niciunul al migrării`)
  for (const f of [F_MIG, F_REV]) {
    let o = '', cod = 0
    try { o = execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs'), f], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } catch (e) { cod = e.status; o = String(e.stdout || '') + String(e.stderr || '') }
    ok(cod === 0, `porțile Izometrie pe ${f}: cod ${cod} ${o.trim().split('\n').slice(-1)[0] || ''}`)
  }
}

if (ruleaza('t7')) {
  console.log('t7. revenirea')
  ok(/garda invalida/.test(await eroare(revino(DB, REV, { marcaj: false })) || ''), 'revenirea fără marcaj = refuz')
  { const b = await bazaInainte(); ok(/starea nu e cea din 20270213a/.test(await eroare(revino(b)) || ''), 'revenirea pe o bază fără migrare = refuz'); await b.close() }
  const db = await bazaInainte()
  const s0 = await STARE(db)
  await aplicaMig(db)
  const a = await insDirect(db, 'service_role', { tronson: 1001 })
  const e1 = await eroare(revino(db))
  ok(/ISTORIC_NOU: 1 alimentari cu tronson/.test(e1 || ''), `alimentare cu tronson = refuz: ${(e1 || 'TRECE').slice(0, 140)}`)
  await db.query('UPDATE public.logistica_alimentari SET tronson_id = NULL, tronson_nu_stiu = true WHERE id = $1', [a.rows?.[0]?.id ?? -1])
  const e2 = await eroare(revino(db))
  ok(/ISTORIC_NOU: 1 alimentari/.test(e2 || ''), `alimentare cu „nu știu” = refuz: ${(e2 || 'TRECE').slice(0, 140)}`)
  await db.query('DELETE FROM public.logistica_alimentari WHERE id = $1', [a.rows?.[0]?.id ?? -1])
  await db.exec('GRANT EXECUTE ON FUNCTION public.fn_tronsoane_santier(integer) TO anon')
  ok(/AMPRENTA obiectelor migrarii/.test(await eroare(revino(db)) || ''), 'drepturile unei funcții schimbate = refuz al revenirii')
  await db.exec('REVOKE EXECUTE ON FUNCTION public.fn_tronsoane_santier(integer) FROM anon')
  const jr = await revino(db)
  const s1 = await STARE(db)
  ok(Array.isArray(jr) && JSON.stringify(s1) === JSON.stringify(s0),
    'revenirea: schema identică cu starea de dinainte (coloane, constrângeri, indexuri, trigger-e, politici, ACL, funcții cu corp / drepturi / comentariu, relații)')
  // RPC-ul din 20270210a merge din nou (12 parametri), apoi revenirea lui 20270210a însăși trece (ordinea documentată)
  const r = await RPC(db, { cerere: randomUUID() }, { vechi: true })
  ok(r.ok === true, `după revenire: RPC-ul din 20270210a → ${JSON.stringify(r)}`)
  await db.query('UPDATE public.logistica_alimentari SET qr_cerere_id = NULL')
  await db.exec('UPDATE public.logistica_rezervoare SET site_id = NULL')
  let r210 = null
  try { await caRunner(db, NUME_210 + '_ROLLBACK', REV_210, { l15: 'nimic', plafon: PLAFON_REVENIRE }); r210 = 'ok' } catch (e) { r210 = e.message }
  ok(r210 === 'ok', `după revenire: revenirea lui 20270210a trece → ${r210}`)
  await caRunner(db, NUME_210, MIG_210); await db.exec(LEGATURI_210)
  await aplicaMig(db)
  const ab = await verifica(db, { doar: ['drepturi', 'definitie', 'garda', 'rpc'] })
  ok(ab.length === 0, 'reaplicarea după revenire: comportamentul' + (ab.length ? ': ' + ab.join(' | ') : ''))
  ok(JSON.stringify(S_INAINTE) === JSON.stringify(s0), 'starea de dinainte e aceeași pe două baze noi (determinism)')
  await db.close()
}

if (ruleaza('t8')) {
  console.log('t8. MUTANȚI ai migrării (comportament: postcondițiile scoase; apoi refuzul postcondițiilor)')
  const POST = '-- ─── 9. Postcondiții'
  const MUTANTI = [
    ['garda fără verificarea apartenenței', [['  IF public.fn_alimentari_tronson_valid(NEW.site_id, NEW.tronson_id) IS NOT TRUE THEN', '  IF false THEN']], ['garda']],
    ['garda: scurtătura UPDATE fără șantier', [['NEW.tronson_id IS NOT DISTINCT FROM OLD.tronson_id AND NEW.site_id IS NOT DISTINCT FROM OLD.site_id THEN RETURN NEW;', 'NEW.tronson_id IS NOT DISTINCT FROM OLD.tronson_id THEN RETURN NEW;']], ['garda']],
    ['trigger-ul doar la INSERT', [['BEFORE INSERT OR UPDATE OF tronson_id, site_id ON', 'BEFORE INSERT ON']], ['garda']],
    // (linia de lock pe tronson — proiectul și „NOT FOUND” — e redundantă ca REZULTAT cu lista: mutanții ei sunt echivalenți aici; lock-ul îl
    //  probează scriptul de concurență pe clonă, supabase/tests/20270213a_logistica_qr_tronson_concurenta.sh)
    // (r3: pragul pe rândurile blocate și lista sunt, pentru definiția de azi, două dovezi ale aceluiași fapt — fiecare singură e un mutant
    //  echivalent ca rezultat; scoase AMÂNDOUĂ, proiectul cu UN tronson trece. Intercalarea „tronson nou comis între scanarea cu lock și listă” nu se poate opri
    //  determinist între două instrucțiuni ale aceleiași funcții: dovada e structurală — decizia folosește doar v_blocate, scris DIN scanarea cu lock)
    ['regula fără prag și fără listă (proiect cu UN tronson acceptat)', [['  IF NOT (p_tronson_id = ANY (v_blocate)) OR cardinality(v_blocate) < 2 THEN RETURN false; END IF;', '  IF NOT (p_tronson_id = ANY (v_blocate)) THEN RETURN false; END IF;'],
      ['  RETURN EXISTS (SELECT 1 FROM public.fn_tronsoane_santier(p_site_id) q WHERE q.tronson_id = p_tronson_id);', '  RETURN true;']], ['garda', 'rpc']],
    ['regula fără tronsonul ales printre cele blocate', [['  IF NOT (p_tronson_id = ANY (v_blocate)) OR cardinality(v_blocate) < 2 THEN RETURN false; END IF;', '  IF cardinality(v_blocate) < 2 THEN RETURN false; END IF;'],
      ['  RETURN EXISTS (SELECT 1 FROM public.fn_tronsoane_santier(p_site_id) q WHERE q.tronson_id = p_tronson_id);', '  RETURN true;']], ['garda', 'rpc']],
    ['definiția cu >= 1 în loc de >= 2', [['WHERE t2.proiect_id = s.proiect_id) >= 2', 'WHERE t2.proiect_id = s.proiect_id) >= 1']], ['definitie']],
    ['definiția SECURITY DEFINER (ocolește contul restrâns)', [["RETURNS TABLE (site_id integer, tronson_id bigint, cod text, denumire text, ordine integer)\nLANGUAGE sql STABLE SECURITY INVOKER", "RETURNS TABLE (site_id integer, tronson_id bigint, cod text, denumire text, ordine integer)\nLANGUAGE sql STABLE SECURITY DEFINER"]], ['definitie']],
    ['„ultimul” = cel mai vechi', [['ORDER BY a.site_id, a.data_alimentare DESC, a.id DESC)', 'ORDER BY a.site_id, a.data_alimentare ASC, a.id ASC)']], ['ultim']],
    ['cheia cererii fără tronson', [['       AND v_ex.tronson_id IS NOT DISTINCT FROM p_tronson_id AND v_ex.tronson_nu_stiu IS NOT DISTINCT FROM v_nu_stiu THEN', '       THEN']], ['rpc']],
    ['RPC-ul fără refuzul tronsonului (trigger-ul aruncă)', [["  IF public.fn_alimentari_tronson_valid(p_site_id, p_tronson_id) IS NOT TRUE THEN\n    RETURN jsonb_build_object('ok', false, 'cod', 'TRONSON_INVALID');\n  END IF;\n", '']], ['rpc']],
    ['RPC-ul fără validarea de formă (tronson + „nu știu”)', [["  IF (v_nu_stiu AND p_tronson_id IS NOT NULL) OR p_tronson_id <= 0 THEN RETURN jsonb_build_object('ok', false, 'cod', 'TRONSON_INVALID'); END IF;\n", '']], ['rpc']],
    ['RPC-ul nu scrie tronsonul', [['      p_tronson_id, v_nu_stiu)\n    RETURNING id INTO v_id;', '      NULL, false)\n    RETURNING id INTO v_id;']], ['rpc']],
    ['fără CHECK-ul „nu știu” + tronson', [['ALTER TABLE public.logistica_alimentari ADD CONSTRAINT logistica_alimentari_tronson_nu_stiu_ck CHECK (NOT (tronson_nu_stiu AND tronson_id IS NOT NULL));\n', '']], ['garda']],
    ['raportul fără „nu știu” (contat la necompletat)', [["WHEN a.tronson_nu_stiu THEN 'nu_stiu' ELSE 'necompletat' END AS stare", "ELSE 'necompletat' END AS stare"]], ['raport']],
    ['raportul doar pe șantierele cu tronsoane', [['   WHERE a.tronson_id IS NOT NULL OR a.tronson_nu_stiu\n      OR a.site_id IN', '   WHERE a.site_id IN']], ['raport']],
    ['raportul fără filtru (toate șantierele)', [['      OR a.site_id IN (SELECT q.site_id FROM public.fn_tronsoane_santier(NULL) q)\n', '      OR true\n']], ['raport']],
    ['definiția lăsată la anon', [['REVOKE ALL ON FUNCTION public.fn_tronsoane_santier(integer) FROM PUBLIC, anon, authenticated, service_role;', 'REVOKE ALL ON FUNCTION public.fn_tronsoane_santier(integer) FROM PUBLIC, authenticated, service_role;']], ['drepturi']],
    ['regula expusă (fără REVOKE)', [['REVOKE ALL ON FUNCTION public.fn_alimentari_tronson_valid(integer, bigint) FROM PUBLIC, anon, authenticated, service_role;\n', '']], ['drepturi']],
    ['lista QR pentru authenticated', [['GRANT EXECUTE ON FUNCTION public.fn_qr_tronsoane(integer) TO service_role;', 'GRANT EXECUTE ON FUNCTION public.fn_qr_tronsoane(integer) TO authenticated, service_role;']], ['drepturi']],
    ['raportul pentru anon', [['REVOKE ALL ON public.v_logistica_litri_tronson_luna FROM PUBLIC, anon, authenticated, service_role;', 'REVOKE ALL ON public.v_logistica_litri_tronson_luna FROM PUBLIC, authenticated, service_role;\nGRANT SELECT ON public.v_logistica_litri_tronson_luna TO anon;']], ['drepturi']],
  ]
  // r5 (Jakarinos r4 P2): fiecare mutant cere PROPRIA abatere funcțională (prefixul exact al aserțiunii lui); o eroare SQL auxiliară într-o
  // aserțiune (funcție / tabel / coloană lipsă, eroare internă, timeout, conexiune) = probă INVALIDĂ, nu „prins”
  const ABATEREA = {
    'garda fără verificarea apartenenței': /^garda: \S+ INSERT cu tronson străin/,
    'garda: scurtătura UPDATE fără șantier': /^garda: \S+ mutarea pe alt șantier \(alt proiect\) cu tronsonul vechi/,
    'trigger-ul doar la INSERT': /^garda: \S+ UPDATE pe tronson străin/,
    'regula fără prag și fără listă (proiect cu UN tronson acceptat)': /^(garda: \S+ INSERT cu tronsonul unic al proiectului|rpc: tronsonul unic al propriului șantier)/,
    'regula fără tronsonul ales printre cele blocate': /^(garda: \S+ INSERT cu tronson străin|rpc: tronson străin)/,
    'definiția cu >= 1 în loc de >= 2': /^definitie: (tronsoanele șantierelor|șantierul 6)/,
    'definiția SECURITY DEFINER (ocolește contul restrâns)': /^definitie: contul restrâns/,
    '„ultimul” = cel mai vechi': /^ultim: utilajul 101/,
    'cheia cererii fără tronson': /^rpc: aceeași cheie, (alt tronson|fără tronson|„nu știu”)/,
    'RPC-ul fără refuzul tronsonului (trigger-ul aruncă)': /^rpc: tronson străin → \{"err":"23514"/,
    'RPC-ul fără validarea de formă (tronson + „nu știu”)': /^rpc: (tronson \+ „nu știu”|tronson negativ)/,
    'RPC-ul nu scrie tronsonul': /^rpc: (alimentarea cu T2|„nu știu” scris)/,
    'fără CHECK-ul „nu știu” + tronson': /^garda: \S+ tronson \+ „nu știu” = CHECK/,
    'raportul fără „nu știu” (contat la necompletat)': /^raport \(/,
    'raportul doar pe șantierele cu tronsoane': /^raport \(/,
    'raportul fără filtru (toate șantierele)': /^raport \(/,
    'definiția lăsată la anon': /^drepturi: anon cheamă fn_tronsoane_santier/,
    'regula expusă (fără REVOKE)': /^drepturi: (authenticated|anon) cheamă public\.fn_alimentari_tronson_valid/,
    'lista QR pentru authenticated': /^drepturi: authenticated cheamă fn_qr_tronsoane/,
    'raportul pentru anon': /^drepturi: anon nu are niciun drept pe view/,
    // proba NEGATIVĂ: o eroare auxiliară injectată (funcție inexistentă în regulă) TREBUIE raportată INVALIDĂ, nu „prins”
    'PROBA NEGATIVĂ: eroare auxiliară injectată': null,
    'PROBA NEGATIVĂ (r6): citirea definiției picată': null,
    'PROBA NEGATIVĂ (r6): citirea listei QR picată': null,
    'PROBA NEGATIVĂ (r6): citirea raportului picată': null,
  }
  const AUXILIAR = /^AUXILIAR |\b(42883|42P01|42703|XX000|57014|08\d{3}|58\w{3})\b|aplicarea|a aruncat/
  MUTANTI.push(['PROBA NEGATIVĂ: eroare auxiliară injectată', [['  RETURN EXISTS (SELECT 1 FROM public.fn_tronsoane_santier(p_site_id) q WHERE q.tronson_id = p_tronson_id);',
    '  RETURN EXISTS (SELECT 1 FROM public.fn_nu_exista_t(p_site_id) q WHERE q.tronson_id = p_tronson_id);']], ['garda']])
  // r6 (Jakarinos r5 P2): o eroare de CITIRE la rulare (împărțire la zero în definiție, 22012) în grupurile care citesc liste — înainte devenea []
  const CITIRE_PICATA = [['WHERE t2.proiect_id = s.proiect_id) >= 2\n', 'WHERE t2.proiect_id = s.proiect_id) >= 2 / (SELECT 0)\n']]
  MUTANTI.push(['PROBA NEGATIVĂ (r6): citirea definiției picată', CITIRE_PICATA, ['definitie']])
  MUTANTI.push(['PROBA NEGATIVĂ (r6): citirea listei QR picată', CITIRE_PICATA, ['ultim']])
  MUTANTI.push(['PROBA NEGATIVĂ (r6): citirea raportului picată', CITIRE_PICATA, ['raport']])
  for (const [nume, lista, grupuri] of MUTANTI) {
    let text
    try { text = aplica(MIG, lista) } catch (e) { ok(false, `mutantul „${nume}”: ${e.message}`); continue }
    const db = await bazaInainte()
    // r4 (Jakarinos r3 P2): aplicarea picată sau o excepție în verificare = probă INVALIDĂ (fără credit), nu „prins de comportament”
    let ab = null, invalid = null
    try { await aplicaMig(db, text.slice(0, text.indexOf(POST))) } catch (e) { invalid = 'aplicarea mutantului a picat: ' + e.message }
    if (!invalid) { try { ab = await verifica(db, { doar: grupuri }) } catch (e) { invalid = 'verificarea a aruncat: ' + e.message } }
    if (!invalid && ab.some(m => AUXILIAR.test(m))) invalid = 'eroare auxiliară într-o aserțiune: ' + ab.filter(m => AUXILIAR.test(m)).join(' | ')
    const re = ABATEREA[nume]
    if (re === null) {   // proba negativă: clasificatorul TREBUIE să spună „invalidă”
      ok(!!invalid, `${nume}: clasificată INVALIDĂ (nu „prins”): ${(invalid || 'NU — creditată').slice(0, 160)}`)
      await db.close(); continue
    }
    if (invalid) ok(false, `mutantul „${nume}”: proba INVALIDĂ (${invalid.slice(0, 160)})`)
    else if (!re) ok(false, `mutantul „${nume}”: fără abaterea așteptată declarată`)
    else ok(ab.some(m => re.test(m)), `mutantul „${nume}” e prins de PROPRIA abatere (${re}): ${ab.join(' | ').slice(0, 160) || 'NIMIC'}`)
    await db.close()
    const db2 = await bazaInainte()
    const err = await eroare(aplicaMig(db2, text))
    ok(/20270213a post:/.test(err || ''), `mutantul „${nume}” e refuzat la aplicare de postcondiții (${(err || 'TRECE').slice(0, 100)})`)
    await db2.close()
  }
}

await DB.close()
console.log(esec ? `\nESEC: ${esec} verificari picate (${nrOk} trecute)` : `\nTOTUL OK (${nrOk} verificari)`)
process.exit(esec ? 1 : 0)
