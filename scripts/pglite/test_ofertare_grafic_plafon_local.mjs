// Proba LOCALĂ a migrării 20270215a (Ofertare: graficul automat — plafoanele de cost coborâte în BD: cererea implicit / cel mult 5 $, apelul cel mult 2 $)
//   pe PGlite 0.4.x (PostgreSQL 17) — NU atinge nicio bază reală.
// Baza = starea livrată de 20270214a: scheletul ei (supabase/tests/20270214a_ofertare_grafic_coada_schelet.sql) + datele de probă + migrarea 20270214a livrată
//   ca runnerul (plafonul 5000 + marcajele prologului + pasul „înainte” L15 v2 real, scripts/livrare_amprenta_gen.sh). Peste ea, 20270215a la fel; revenirea cu
//   plafonul 2000, fără amprenta globală. Rolul de livrare ca pe producție (L25): postgres NOSUPERUSER, proprietarul obiectelor; conturile rulează ca
//   authenticated / anon cu JWT-ul pus ca PostgREST (tiparul scripts/pglite/test_ofertare_grafic_coada_local.mjs).
// 0. Forma: validatorul runnerului (migrarea 5000, revenirea 2000), LF fără BOM, IZO_PORTI, LOCK-urile statice înaintea verificărilor de stare, corpurile =
//    cele din 20270214a cu EXACT înlocuirile de plafon (migrarea) / octet cu octet (revenirea), amprentele (corpuri pe text, definiții pe catalog), blocul
//    VECINI identic de 4 ori, constantele workerului (cost.mjs) = plafoanele din BD, cuvintele interzise de poarta 0e în corpuri.
// 1. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită (--scrie-obiecte); GLOBAL greșit / manifest incomplet = refuzul RUNNERULUI; livrarea
//    aprobată + garda finală; poarta 0e după livrare = 0 rânduri.
// 2. Comportamentul (valorile așteptate scrise de mână): implicitul 5; 5,01 refuzat la inserare; owner cu 6 refuzat / cu 5 acceptat; plafon explicit de la
//    non-owner refuzat ca înainte; rezervarea 2,01 refuzată / 2 acceptată; plafonul cererii de 5 $ oprește a treia rezervare; workerul (limitaCerere) vede 5.
// 3. Refuzurile migrării (nimic schimbat): fără plafon / amprentă globală / marcaj, reaplicare, 20270214a neaplicată, derivă în corpuri / drepturi /
//    constrângeri / implicit, rânduri peste plafoanele noi. 4. Revenirea: ciclu (starea 20270214a EXACT, reaplicare = aceeași stare) + refuzuri. 5. MUTANȚI.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_ofertare_grafic_plafon_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite 0.4.x>, implicit .tmp/pglite; --scrie-obiecte rescrie lista revizuită L15;
//    --arata-amprente tipărește amprentele calculate pe catalog)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, createHash, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { limitaCerere } from '../../worker/grafic-automat/worker.mjs'
import { PLAFON_CERERE_USD, MAX_APEL_USD } from '../../worker/grafic-automat/cost.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 'grafic_plafon_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270215a_ofertare_grafic_plafon', NUME_REV = NUME + '_ROLLBACK', NUME_214 = '20270214a_ofertare_grafic_coada'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`
const F_TEST = 'scripts/pglite/test_ofertare_grafic_plafon_local.mjs', F_MIG_214 = `supabase/migrations/${NUME_214}.sql`, F_SCHELET_214 = `supabase/tests/${NUME_214}_schelet.sql`
const MIG = citeste(F_MIG), REV = citeste(F_REV), MIG_214 = citeste(F_MIG_214), SCHELET_214 = citeste(F_SCHELET_214)
const SECRET = randomBytes(32).toString('hex')
const MODEL = 'claude-opus-5-5'

// rolul de livrare ca în producție (L25): oid 10 = supabase_admin (superuser); postgres = rol obișnuit NOSUPERUSER, proprietarul obiectelor
const BOOT_NOSUPER = ['CREATE ROLE cp_boot SUPERUSER', 'SET SESSION AUTHORIZATION cp_boot', 'ALTER ROLE postgres RENAME TO supabase_admin',
  'SET SESSION AUTHORIZATION supabase_admin', 'DROP ROLE cp_boot', 'CREATE ROLE postgres LOGIN NOSUPERUSER INHERIT CREATEROLE CREATEDB BYPASSRLS',
  "DO $g$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $g$", 'GRANT ALL ON SCHEMA public TO postgres',
  'CREATE ROLE anon NOLOGIN NOINHERIT', 'CREATE ROLE authenticated NOLOGIN NOINHERIT', 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS',
  'GRANT anon, authenticated, service_role TO postgres']
async function pgliteNou() {
  const db = await PGlite.create()
  for (const s of BOOT_NOSUPER) await db.exec(s)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r = (await db.query("SELECT current_user::text AS cu, session_user::text AS su, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s, (SELECT rolname::text FROM pg_roles WHERE oid = 10) AS boot")).rows[0]
  if (r.cu !== 'postgres' || r.su !== 'postgres' || r.s !== false || r.boot !== 'supabase_admin') throw new Error('pgliteNou: rolul de livrare nu e postgres NOSUPERUSER: ' + JSON.stringify(r))
  return db
}

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const aplica = (text, lista) => {
  let t = text
  for (const [din, in_] of lista) {
    const n = t.split(din).length - 1
    if (n !== 1) throw new Error(`înlocuirea găsește textul de ${n} ori (cerut 1): ` + din.slice(0, 120))
    t = t.split(din).join(in_)
  }
  return t
}
// corpul (prosrc) al unei funcții din text: între „AS $tag$” și „$tag$;” (antetul dat); antetul = de la „CREATE” până la „AS $tag$”
const corpTxt = (t, antet) => { const i = t.indexOf(antet); if (i < 0) return null; const m = /AS (\$[A-Za-z_]*\$)/.exec(t.slice(i)); const a = i + m.index + m[0].length; return t.slice(a, t.indexOf(m[1] + ';', a)) }
const antetTxt = (t, antet) => { const i = t.indexOf(antet); if (i < 0) return null; return t.slice(i, i + /AS \$[A-Za-z_]*\$/.exec(t.slice(i)).index) }
const bloc = (t, n) => t.split(`-- >>> ${n}`).slice(1).map(b => b.slice(b.indexOf('\n') + 1, b.indexOf(`-- <<< ${n}`)))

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
const PLAFON_REVENIRE = 2000
const garda = (n, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), n, String(plafon), final], { encoding: 'utf8' })
async function livreaza(db, text, { nume: n = NUME, plafon = PLAFON_STANDARD, marcajPlafon = plafon, ag = true, marcaj = true, aprobat = '-', manifest = null, final = 'COMMIT' } = {}) {
  await db.exec(plafon === null ? 'RESET transaction_timeout' : `SET transaction_timeout = ${plafon}`)
  const T = randomBytes(8).toString('hex')
  const prolog = [marcaj ? `SELECT set_config('gazpet.livrare_migrare', '${n}:' || txid_current(), true);` : '',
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
const revino = (db, text = REV, o = {}) => livreaza(db, text, { nume: NUME_REV, plafon: PLAFON_REVENIRE, ag: false, ...o })

// ── conturile (sintetice) și datele (aceleași ca proba 20270214a) ──
const U = {
  OWNER: '00000000-0000-4000-8000-0000000000a1', OF: '00000000-0000-4000-8000-0000000000a2', ADM: '00000000-0000-4000-8000-0000000000a3',
  RESP: '00000000-0000-4000-8000-0000000000a4', RESP2: '00000000-0000-4000-8000-0000000000a5', AUTO: '00000000-0000-4000-8000-0000000000a6',
  RFM: '00000000-0000-4000-8000-0000000000a7', NOMOD: '00000000-0000-4000-8000-0000000000a8',
}
const LIC = 910001, LIC2 = 910002, LIC3 = 910003, LIC4 = 910004
const DATE = `
INSERT INTO vault.decrypted_secrets (name, decrypted_secret) VALUES ('GRAFIC_WORKER_SECRET', '${SECRET}');
INSERT INTO public.profiles (id, name, is_owner) VALUES ${Object.entries(U).map(([k, u]) => `('${u}', '${k}', ${k === 'OWNER'})`).join(', ')};
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.OF}', 'ofertare', 'editor'), ('${U.ADM}', 'ofertare', 'admin'),
  ('${U.RESP}', 'ofertare', 'editor'), ('${U.RESP2}', 'ofertare', 'editor'), ('${U.AUTO}', 'ofertare', 'editor');
INSERT INTO public.ofertare_licitatii (id, nr_anunt, autoritate, obiect, responsabil_id, responsabil_setat_de, responsabil_numitor_autorizat,
                                       responsabil2_id, responsabil2_setat_de, responsabil2_numitor_autorizat) VALUES
  (${LIC}, 'T-1', 'AUTORITATE TEST', 'conducta de test', '${U.RESP}', NULL, NULL, '${U.RESP2}', '${U.OWNER}', true),
  (${LIC2}, 'T-2', 'AUTORITATE TEST', 'fara modul', '${U.RFM}', '${U.OWNER}', true, NULL, NULL, NULL),
  (${LIC3}, 'T-3', 'AUTORITATE TEST', 'autonumit', '${U.AUTO}', '${U.AUTO}', false, NULL, NULL, NULL),
  (${LIC4}, 'T-4', 'AUTORITATE TEST', 'fara responsabili', NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.grafic_versiuni (licitatie_id, versiune, mod, durata_zile) VALUES (${LIC}, 1, 'oferta', 40);`
// baza = starea 20270214a (schelet + date + 20270214a livrată ca runnerul); fără 20270214a doar la cerere (refuzul „neaplicată”)
async function baza214({ cuMigrare214 = true } = {}) {
  const db = await pgliteNou()
  await db.exec(SCHELET_214)
  await db.exec(DATE)
  if (cuMigrare214) {
    const r = await livreaza(db, MIG_214, { nume: NUME_214 })
    if (!r.ok) throw new Error('20270214a nu se aplică pe baza de probă: ' + r.eroare)
  }
  return db
}
async function bazaCuMigrare(text = MIG) {
  const db = await baza214()
  const r = await livreaza(db, text)
  if (!r.ok) { await db.close(); return { db: null, eroare: r.eroare } }
  return { db }
}

// ── rularea ca un cont (JWT-ul ca PostgREST, AMBELE surse; identitatea verificată) ──
const jwt = (uid, rol) => uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true); SELECT set_config('request.jwt.claims', '{"sub": "${uid}", "role": "${rol}"}', true);`
  : `SELECT set_config('request.jwt.claim.sub', '', true); SELECT set_config('request.jwt.claims', '{"role": "${rol}"}', true);`
async function ca(db, cont, sql, params = [], { rol = 'authenticated' } = {}) {
  const uid = cont ? U[cont] : null
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; ${jwt(uid, rol)}`)
  try {
    const id = (await db.query(`SELECT current_user AS u, auth.uid()::text AS uid, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass`)).rows[0]
    if (id.u !== rol || (uid ? id.uid !== uid : id.uid !== null) || id.bypass !== (rol === 'service_role')) throw new Error('identitate greșită: ' + JSON.stringify(id))
    const r = await db.query(sql, params)
    await db.exec('COMMIT'); return { rows: r.rows }
  } catch (e) { await db.exec('ROLLBACK'); return { code: e.code ?? 'JS', message: e.message } }
}
const rpc = async (db, cont, fn, args, o = {}) => {
  const r = await ca(db, cont, `SELECT public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) AS d`, args, o)
  return r.code ? r : { data: r.rows[0].d }
}
const w = (db, fn, args) => rpc(db, null, `ofertare_grafic_w_${fn}`, [SECRET, ...args], { rol: 'anon' })
// o instrucțiune ca postgres (proprietarul, BYPASSRLS): { ok } sau { code, message }
const caPostgres = async (db, sql) => { try { const r = await db.query(sql); return { ok: true, rows: r.rows } } catch (e) { return { code: e.code ?? 'JS', message: e.message } } }
const cerere = async (db, id) => (await db.query('SELECT * FROM public.ofertare_grafic_coada WHERE id = $1', [id])).rows[0]
const golire = db => db.exec('DELETE FROM public.ofertare_grafic_coada; DELETE FROM public.ai_usage_log;')

// Scenariul comportamental: verificări NUMITE; proba reală le cere pe toate adevărate, fiecare mutant pe a LUI falsă (excepția nu e „prindere”)
async function scenariu(db) {
  const v = new Map()
  const pas = async (nume, fn) => {
    if (v.has(nume)) throw new Error('verificare dublă: ' + nume)
    try { const [cond, det] = await fn(); v.set(nume, { ok: !!cond, detaliu: det ?? '' }) } catch (e) { v.set(nume, { ok: false, exceptie: true, detaliu: 'EXCEPTIE ' + e.message }) }
  }
  const cod = r => r?.code ?? 'OK'
  await golire(db)
  // ═══ A. tabela: implicitul 5, 5,01 refuzat, 5 acceptat (ca postgres: constrângerea, nu RPC-ul) ═══
  await pas('tabel_implicit_5', async () => {
    const r = await caPostgres(db, `INSERT INTO public.ofertare_grafic_coada (licitatie_id, cerut_de, mod) VALUES (${LIC3}, '${U.OWNER}', 'lucru') RETURNING plafon_usd::text AS p`)
    await golire(db)
    return [r.ok && r.rows[0].p === '5.00', JSON.stringify(r.rows ?? r)]
  })
  await pas('tabel_5_01_refuzat', async () => {
    const r = await caPostgres(db, `INSERT INTO public.ofertare_grafic_coada (licitatie_id, cerut_de, mod, plafon_usd) VALUES (${LIC3}, '${U.OWNER}', 'lucru', 5.01)`)
    const r5 = await caPostgres(db, `INSERT INTO public.ofertare_grafic_coada (licitatie_id, cerut_de, mod, plafon_usd) VALUES (${LIC3}, '${U.OWNER}', 'lucru', 5) RETURNING id`)
    await golire(db)
    return [r.code === '23514' && /ofertare_grafic_coada_plafon_ck/.test(r.message) && r5.ok, JSON.stringify({ r: cod(r), r5: cod(r5) })]
  })
  await pas('apel_direct_2_01_refuzat', async () => {
    const c = await caPostgres(db, `INSERT INTO public.ofertare_grafic_coada (licitatie_id, cerut_de, mod) VALUES (${LIC3}, '${U.OWNER}', 'lucru') RETURNING id`)
    const id = c.rows?.[0]?.id
    const a = await caPostgres(db, `INSERT INTO public.ofertare_grafic_apeluri (coada_id, cheie, preluare_id, iteratie, model, rezervat_usd) VALUES (${id}, gen_random_uuid(), gen_random_uuid(), 1, 'm-x', 2.01)`)
    const a2 = await caPostgres(db, `INSERT INTO public.ofertare_grafic_apeluri (coada_id, cheie, preluare_id, iteratie, model, rezervat_usd) VALUES (${id}, gen_random_uuid(), gen_random_uuid(), 1, 'm-x', 2)`)
    await golire(db)
    return [c.ok && a.code === '23514' && /ofertare_grafic_apeluri_rezervat_ck/.test(a.message) && a2.ok, JSON.stringify({ a: cod(a), a2: cod(a2) })]
  })
  // ═══ B. pornirea: implicitul 5; owner 6 refuzat / 5 acceptat; plafon explicit de la non-owner refuzat ca înainte ═══
  await pas('porneste_implicit_5', async () => {
    const p = await rpc(db, 'RESP', 'ofertare_grafic_porneste', [LIC, 'depunere', null])
    const c = p.data ? await cerere(db, p.data.id) : null
    return [p.data?.existent === false && c?.plafon_usd === '5.00' && c?.cerut_de === U.RESP, JSON.stringify(p.data ?? p) + ' ' + c?.plafon_usd]
  })
  await pas('owner_6_refuzat', async () => {
    const r = await rpc(db, 'OWNER', 'ofertare_grafic_porneste', [LIC4, 'lucru', 6])
    const r12 = await rpc(db, 'OWNER', 'ofertare_grafic_porneste', [LIC4, 'lucru', 12.5])
    return [r.code === '22023' && /între 0,01 și 5 \$/.test(r.message) && r12.code === '22023', JSON.stringify({ r: cod(r), m: r.message, r12: cod(r12) })]
  })
  await pas('owner_5_ok', async () => {
    const r = await rpc(db, 'OWNER', 'ofertare_grafic_porneste', [LIC4, 'lucru', 5])
    const c = r.data ? await cerere(db, r.data.id) : null
    return [r.data?.existent === false && c?.plafon_usd === '5.00' && c?.cerut_de === U.OWNER, JSON.stringify(r.data ?? r)]
  })
  await pas('neowner_plafon_refuzat', async () => {
    await golire(db)
    const r = await rpc(db, 'RESP2', 'ofertare_grafic_porneste', [LIC, 'depunere', 3])
    return [r.code === '42501' && /doar ownerul/.test(r.message), cod(r) + ' ' + (r.message ?? '')]
  })
  // ═══ C. workerul: plafonul apelului (2 $) și al cererii (5 $) ═══
  await golire(db)
  const p0 = await rpc(db, 'RESP', 'ofertare_grafic_porneste', [LIC, 'depunere', null])
  const id = p0.data?.id
  const p = await w(db, 'preia', ['lucr-plafon'])
  const prel = p.data?.preluare
  await pas('worker_vede_5', async () => {
    const l = p.data ? limitaCerere(p.data) : null
    return [p.data?.id === id && Number(p.data?.plafon_usd) === 5 && l?.plafon === 5, JSON.stringify(p.data ?? p)]
  })
  await pas('rezerva_2_01_refuzat', async () => {
    const r = await w(db, 'rezerva', [id, prel, randomUUID(), 2.01, MODEL])
    return [r.code === '22023' && /între 0 și 2 \$/.test(r.message) && (await cerere(db, id))?.stare === 'genereaza', cod(r) + ' ' + (r.message ?? '')]
  })
  const K1 = randomUUID(), K2 = randomUUID()
  await pas('rezerva_2_ok', async () => {
    const r = await w(db, 'rezerva', [id, prel, K1, 2, MODEL])
    const d = await w(db, 'deconteaza', [id, K1, 'decontat', 2, 10, 10])
    const r2 = await w(db, 'rezerva', [id, prel, K2, 2, MODEL])
    const d2 = await w(db, 'deconteaza', [id, K2, 'decontat', 2, 10, 10])
    const c = await cerere(db, id)
    return [r.data?.ok === true && d.data?.ok === true && r2.data?.ok === true && d2.data?.ok === true && Number(c?.cost_usd) === 4 && Number(c?.rezervat_usd) === 0,
      JSON.stringify({ r: r.data ?? cod(r), d: d.data ?? cod(d), r2: r2.data ?? cod(r2), cost: c?.cost_usd })]
  })
  await pas('plafon_cerere_5_opreste', async () => {
    const r = await w(db, 'rezerva', [id, prel, randomUUID(), 1.01, MODEL])
    const c = await cerere(db, id)
    return [r.data?.ok === false && r.data?.motiv === 'plafon' && c?.stare === 'oprit' && /\(5\.00 \$\)/.test(c?.nota ?? ''), JSON.stringify({ r: r.data ?? cod(r), stare: c?.stare, nota: c?.nota })]
  })
  await golire(db)
  return v
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// starea obiectelor atinse (pentru „nimic schimbat” / „starea 20270214a EXACT” după revenire): relații, funcții (corp, definiție, DEFINER, cale, proprietar,
// drepturi, comentariu), triggere, politici, drepturi pe tabele, constrângeri, implicite, datele cozii / apelurilor
const Q_STARE = `SELECT
  (SELECT string_agg(c.relname || ':' || c.relkind::text, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace) AS relatii,
  (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || md5(pg_get_functiondef(p.oid)) || ':' || p.prosecdef::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-')
                     || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(p.proacl::text, '-') || ':' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.oid::regprocedure::text)
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) AS functii,
  (SELECT string_agg(c.relname || '.' || t.tgname || ':' || t.tgenabled::text, ',' ORDER BY c.relname, t.tgname) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal) AS triggere,
  (SELECT string_agg(c.relname || '.' || p.polname || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), ',' ORDER BY c.relname, p.polname) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid) AS politici,
  (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r') AS acl,
  (SELECT string_agg(c.relname || '.' || k.conname || ':' || pg_get_constraintdef(k.oid) || ':' || k.convalidated::text, ',' ORDER BY c.relname, k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relnamespace = 'public'::regnamespace) AS constrangeri,
  (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY c.relname, a.attnum)
     FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped) AS coloane,
  (SELECT md5(coalesce(string_agg(to_jsonb(q)::text, '|' ORDER BY q.id), '')) FROM public.ofertare_grafic_coada q) AS cereri,
  (SELECT md5(coalesce(string_agg(to_jsonb(a)::text, '|' ORDER BY a.id), '')) FROM public.ofertare_grafic_apeluri a) AS apeluri,
  (SELECT count(*) FROM public.ai_usage_log) AS usage`
const Q_STARE_FARA_214 = Q_STARE.replace(/,\n  \(SELECT md5\(coalesce\(string_agg\(to_jsonb\(q\).*?AS apeluri/s, '')
const stare = async db => JSON.stringify((await db.query(await areCoada(db) ? Q_STARE : Q_STARE_FARA_214)).rows[0])
const areCoada = async db => (await db.query("SELECT to_regclass('public.ofertare_grafic_coada') IS NOT NULL AS e")).rows[0].e
const dif = (x, y) => { const X = JSON.parse(x), Y = JSON.parse(y); return Object.keys({ ...X, ...Y }).filter(k => X[k] !== Y[k]).join(', ') || '-' }
const CONTROL_0E = citeste('scripts/control_0e.sql')
const poarta0e = async db => (await db.query(CONTROL_0E.replace(/;\s*$/, ''))).rows
const Q_AMPRENTE = `SELECT p.oid::regprocedure::text AS f, md5(replace(p.prosrc, chr(13), '')) AS corp, md5(replace(pg_get_functiondef(p.oid), chr(13), '')) AS def
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('ofertare_grafic_porneste', 'ofertare_grafic_w_rezerva') ORDER BY 1`
const amprenteCatalog = async db => Object.fromEntries((await db.query(Q_AMPRENTE)).rows.map(r => ['public.' + r.f, [r.corp, r.def]]))

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('0. forma: validatorul runnerului, fișierele, LOCK-urile statice, corpurile față de 20270214a, amprentele, blocul VECINI, constantele workerului')
const FN = {
  'public.ofertare_grafic_porneste(bigint,text,numeric)': {
    antet214: 'CREATE FUNCTION public.ofertare_grafic_porneste(', antet: 'CREATE OR REPLACE FUNCTION public.ofertare_grafic_porneste(',
    inlocuiri: [['p_plafon_usd <= 100 AND', 'p_plafon_usd <= 5 AND'], ['între 0,01 și 100 $', 'între 0,01 și 5 $'], ['coalesce(p_plafon_usd, 25)', 'coalesce(p_plafon_usd, 5)']],
  },
  'public.ofertare_grafic_w_rezerva(text,bigint,uuid,uuid,numeric,text)': {
    antet214: 'CREATE FUNCTION public.ofertare_grafic_w_rezerva(', antet: 'CREATE OR REPLACE FUNCTION public.ofertare_grafic_w_rezerva(',
    inlocuiri: [['p_suma <= 5 AND', 'p_suma <= 2 AND'], ['sumă între 0 și 5 $', 'sumă între 0 și 2 $']],
  },
}
// forma LOCK-urilor (funcție de text, ca s-o poată încerca și mutanții): exact cele 2 statice, coloana 0, după $pre$, înaintea $stare$ și a primului ALTER
const LOCK_MIG = ['LOCK TABLE public.ofertare_grafic_coada IN ACCESS EXCLUSIVE MODE NOWAIT;', 'LOCK TABLE public.ofertare_grafic_apeluri IN ACCESS EXCLUSIVE MODE NOWAIT;']
const formaLock = t => {
  const l = t.split('\n').filter(x => /^\s*LOCK /.test(x))
  return JSON.stringify(l) === JSON.stringify(LOCK_MIG) && t.indexOf(l[0]) > t.indexOf('\nEND $pre$;') && t.indexOf(l[1]) < t.indexOf('\nDO $stare$')
    && t.indexOf('\nDO $stare$') < t.indexOf('\nALTER TABLE ') && t.indexOf('\nEND $stare$;') < t.indexOf('\nALTER TABLE ')
}
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_STANDARD))
  ok(PLAFON_STANDARD === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_STANDARD} (standard): ${vm.out}`)
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  for (const f of [F_MIG, F_REV, F_OBIECTE, F_TEST].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control (tab doar în .tsv)`)
  }
  ok(/^-- IZO_PORTI: neatins — .{10,}$/m.test(MIG) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(REV), 'migrarea și revenirea declară „IZO_PORTI: neatins”')
  ok(/^-- Version 20270215120000\. NEAPLICAT\./.test(MIG) && /--versiune 20270215120001 /.test(REV) && /NEAPLICAT/.test(REV.split('\n')[0]), 'antetul: Version 20270215120000 / revenirea 20270215120001, NEAPLICAT')
  ok(formaLock(MIG), 'migrarea: 2 LOCK-uri statice NOWAIT (cererea, apoi apelurile), coloana 0, după $pre$, ÎNAINTEA stării și a ALTER-urilor')
  ok(formaLock(REV) && REV.indexOf('\nEND $stare$;') < REV.indexOf('\nCREATE OR REPLACE FUNCTION '), 'revenirea: aceleași 2 LOCK-uri statice, ÎNAINTEA verificărilor de stare și a schimbărilor')
  // corpurile: migrarea = 20270214a + EXACT înlocuirile de plafon (nimic altceva); revenirea = 20270214a octet cu octet; antetele identice
  for (const [f, d] of Object.entries(FN)) {
    const c214 = corpTxt(MIG_214, d.antet214), cMig = corpTxt(MIG, d.antet), cRev = corpTxt(REV, d.antet)
    let asteptat = null; try { asteptat = aplica(c214, d.inlocuiri) } catch (e) { asteptat = 'EROARE ' + e.message }
    const a214 = antetTxt(MIG_214, d.antet214).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
    ok(cMig === asteptat && antetTxt(MIG, d.antet) === a214 && MIG.split(d.antet).length === 2, `migrarea: ${f} = corpul 20270214a cu ${d.inlocuiri.length} înlocuiri de plafon, antetul identic`)
    ok(cRev === c214 && antetTxt(REV, d.antet) === a214 && REV.split(d.antet).length === 2, `revenirea: ${f} = corpul 20270214a octet cu octet, antetul identic`)
  }
  ok(MIG.split('CREATE OR REPLACE FUNCTION ').length === 3 && !/\nCREATE FUNCTION |\nDROP FUNCTION |\nGRANT |\nREVOKE |\nCOMMENT /.test(MIG)
    && REV.split('CREATE OR REPLACE FUNCTION ').length === 3 && !/\nCREATE FUNCTION |\nDROP FUNCTION |\nGRANT |\nREVOKE |\nCOMMENT /.test(REV),
    'migrarea / revenirea: doar cele 2 CREATE OR REPLACE (fără CREATE / DROP FUNCTION, GRANT / REVOKE, COMMENT — drepturile și comentariile rămân)')
  const ddl = t => t.split('\n').filter(l => /^ALTER TABLE /.test(l))
  ok(JSON.stringify(ddl(MIG)) === JSON.stringify([
    'ALTER TABLE public.ofertare_grafic_coada ALTER COLUMN plafon_usd SET DEFAULT 5;',
    'ALTER TABLE public.ofertare_grafic_coada DROP CONSTRAINT ofertare_grafic_coada_plafon_ck;',
    'ALTER TABLE public.ofertare_grafic_coada ADD CONSTRAINT ofertare_grafic_coada_plafon_ck CHECK (plafon_usd > 0 AND plafon_usd <= 5);',
    'ALTER TABLE public.ofertare_grafic_apeluri DROP CONSTRAINT ofertare_grafic_apeluri_rezervat_ck;',
    'ALTER TABLE public.ofertare_grafic_apeluri ADD CONSTRAINT ofertare_grafic_apeluri_rezervat_ck CHECK (rezervat_usd > 0 AND rezervat_usd <= 2);'])
    && JSON.stringify(ddl(REV)) === JSON.stringify([
    'ALTER TABLE public.ofertare_grafic_coada ALTER COLUMN plafon_usd SET DEFAULT 25;',
    'ALTER TABLE public.ofertare_grafic_coada DROP CONSTRAINT ofertare_grafic_coada_plafon_ck;',
    'ALTER TABLE public.ofertare_grafic_coada ADD CONSTRAINT ofertare_grafic_coada_plafon_ck CHECK (plafon_usd > 0 AND plafon_usd <= 100);',
    'ALTER TABLE public.ofertare_grafic_apeluri DROP CONSTRAINT ofertare_grafic_apeluri_rezervat_ck;',
    'ALTER TABLE public.ofertare_grafic_apeluri ADD CONSTRAINT ofertare_grafic_apeluri_rezervat_ck CHECK (rezervat_usd > 0 AND rezervat_usd <= 5);'])
    && MIG_214.includes('plafon_usd numeric(8,2) NOT NULL DEFAULT 25 CONSTRAINT ofertare_grafic_coada_plafon_ck CHECK (plafon_usd > 0 AND plafon_usd <= 100),')
    && MIG_214.includes('CONSTRAINT ofertare_grafic_apeluri_rezervat_ck CHECK (rezervat_usd > 0 AND rezervat_usd <= 5),'),
    'DDL-ul: migrarea coboară (implicit 5, ≤ 5, ≤ 2), revenirea readuce EXACT textul din 20270214a (implicit 25, ≤ 100, ≤ 5)')
  // amprentele pe TEXT: dependențele (starea 20270214a) = md5 al corpurilor din 20270214a; AMPRENTE (starea 20270215a) = md5 al corpurilor de aici
  const lin = b => [...(b || '').matchAll(/\('(public\.[^']+)', (?:'[a-z_]+', )?'([0-9a-f]{32})', '([0-9a-f]{32})',\s*'([^']+)'\)/g)].map(m => ({ f: m[1], corp: m[2], def: m[3], acl: m[4] }))
  const dep = [...bloc(MIG, 'DEPENDENTE 20270215a'), ...bloc(REV, 'DEPENDENTE 20270215a')], amp = [...bloc(MIG, 'AMPRENTE 20270215a'), ...bloc(REV, 'AMPRENTE 20270215a')]
  const ld = lin(dep[0]), la = lin(amp[0])
  ok(dep.length === 2 && dep[0] === dep[1] && ld.length === 2 && Object.entries(FN).every(([f, d]) => ld.some(l => l.f === f && l.corp === md5(corpTxt(MIG_214, d.antet214)))),
    'DEPENDENTE (în $pre$ al migrării și în $post$ al revenirii, același text): corpurile = md5 al textului din 20270214a')
  ok(amp.length === 2 && la.length === 2 && Object.entries(FN).every(([f, d]) => la.some(l => l.f === f && l.corp === md5(corpTxt(MIG, d.antet))))
    && lin(amp[0]).map(x => x.f + x.corp + x.def + x.acl).join() === lin(amp[1]).map(x => x.f + x.corp + x.def + x.acl).join(),
    'AMPRENTE (în $post$ al migrării și în $pre$ al revenirii, aceleași valori): corpurile = md5 al textului de aici')
  const reapl = MIG.slice(MIG.indexOf('-- reaplicare:'), MIG.indexOf('-- dependența:'))
  ok(Object.values(FN).every(d => reapl.includes(`'${md5(corpTxt(MIG, d.antet))}'`)), 'refuzul de reaplicare: md5-urile = corpurile de aici')
  ok(ld.every(l => l.acl === (l.f.includes('porneste') ? 'authenticated:EXECUTE,postgres:EXECUTE' : 'anon:EXECUTE,postgres:EXECUTE')) && la.every(l => l.acl === ld.find(x => x.f === l.f).acl)
    && MIG_214.includes("('public.ofertare_grafic_porneste(bigint,text,numeric)', true, 'authenticated:EXECUTE,postgres:EXECUTE')")
    && MIG_214.includes("('public.ofertare_grafic_w_rezerva(text,bigint,uuid,uuid,numeric,text)', true, 'anon:EXECUTE,postgres:EXECUTE')"),
    'drepturile cerute înainte și după = cele din postcondițiile 20270214a')
  globalThis.AMP_TEXT = { dep: ld, amp: la }
  const vec = [...bloc(MIG, 'VECINI 20270215a'), ...bloc(REV, 'VECINI 20270215a')]
  ok(vec.length === 4 && vec.every(b => b === vec[0]) && /NOT IN \('ofertare_grafic_porneste', 'ofertare_grafic_w_rezerva'\)/.test(vec[0]),
    `blocul VECINI: același text de 4 ori (migrare $stare$ / $post$, revenire $stare$ / $post$) (${vec.length})`)
  const rele = Object.values(FN).flatMap(d => [corpTxt(MIG, d.antet), corpTxt(REV, d.antet)]).filter(c => !c || /(\bexecute\b|set_config|search_path|request\.jwt|session.authorization|\bu&)/i.test(c))
  ok(!rele.length, 'corpurile nu conțin SQL dinamic, set_config, search_path, request.jwt sau U& (poarta 0e)')
  // constantele workerului = plafoanele din BD (apărare în adâncime: aceeași valoare în cod și în bază)
  ok(PLAFON_CERERE_USD === 5 && MAX_APEL_USD === 2 && MIG.includes(`plafon_usd <= ${PLAFON_CERERE_USD});`) && MIG.includes(`rezervat_usd <= ${MAX_APEL_USD});`)
    && MIG.includes(`SET DEFAULT ${PLAFON_CERERE_USD};`), `constantele workerului (PLAFON_CERERE_USD ${PLAFON_CERERE_USD}, MAX_APEL_USD ${MAX_APEL_USD}) = plafoanele din migrare`)
  // ce NU se schimbă: w_deconteaza (p_cost > 100 = limita de sănătate a costului raportat) rămâne în 20270214a
  ok(!MIG.includes('ofertare_grafic_w_deconteaza(') && corpTxt(MIG_214, 'CREATE FUNCTION public.ofertare_grafic_w_deconteaza(').includes('p_cost > 100'),
    'w_deconteaza neatinsă (p_cost ≤ 100 = limita de sănătate, nu plafon)')
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('1. livrarea L15 v2: manifestul (ROLLBACK) = lista revizuită; GLOBAL greșit / manifest incomplet = refuzul runnerului; livrarea aprobată; poarta 0e')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
{
  const b = await baza214()
  const s0 = await stare(b)
  const a214 = await amprenteCatalog(b)
  const t = globalThis.AMP_TEXT
  if (process.argv.includes('--arata-amprente')) for (const [f, [c, d]] of Object.entries(a214)) console.log(`      20270214a ${f} corp ${c} def ${d}`)
  ok(t.dep.every(l => a214[l.f]?.[0] === l.corp && a214[l.f]?.[1] === l.def), 'DEPENDENTE = catalogul după 20270214a (corp + pg_get_functiondef)')
  ok((await poarta0e(b)).length === 0, 'poarta 0e pe baza 20270214a: 0 rânduri')
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && await stare(b) === s0,
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270215a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18+ scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(revizuit.length > 0 && !lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier — doar cele 2 funcții, cele 2 constrângeri și coloana plafon_usd; nimic creat / șters în afara lor
  const atinse = revizuit.map(x => x.split('\t')[1]).join('\n')
  ok(revizuit.length > 0 && revizuit.every(x => /ofertare_grafic_porneste|ofertare_grafic_w_rezerva|ofertare_grafic_coada_plafon_ck|ofertare_grafic_apeluri_rezervat_ck|ofertare_grafic_coada\.plafon_usd/.test(x.split('\t')[1]))
    && /ofertare_grafic_porneste/.test(atinse) && /ofertare_grafic_w_rezerva/.test(atinse) && /ofertare_grafic_coada_plafon_ck/.test(atinse) && /ofertare_grafic_apeluri_rezervat_ck/.test(atinse)
    && revizuit.filter(x => /^functie\t/.test(x)).every(x => x.endsWith('\tschimbat')) && !revizuit.some(x => /^(acl|acl_implicit|rol|membru|schema|politica|trigger)\t/.test(x)),
    `lista revizuită: doar porneste / w_rezerva (schimbat), cele 2 constrângeri, plafon_usd; fără drepturi / politici / triggere (${revizuit.length} rânduri): ${revizuit.map(x => x.split('\t')[1] + ' ' + x.split('\t')[2]).join('; ')}`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_STANDARD, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && await stare(b) === s0, 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !/ofertare_grafic_w_rezerva/.test(l)).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_STANDARD, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && await stare(b) === s0, 'manifest fără w_rezerva = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_STANDARD, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_STANDARD} ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
    `livrarea aprobată: diferența = manifestul; PLAFON_TIMP (${PLAFON_STANDARD}); LOCK_TINUT declarat` + (j.ok ? '' : ': ' + j.eroare))
  const a215 = await amprenteCatalog(b)
  if (process.argv.includes('--arata-amprente')) for (const [f, [c, d]] of Object.entries(a215)) console.log(`      20270215a ${f} corp ${c} def ${d}`)
  ok(t.amp.every(l => a215[l.f]?.[0] === l.corp && a215[l.f]?.[1] === l.def), 'AMPRENTE = catalogul după 20270215a (corp + pg_get_functiondef)')
  const z1 = await poarta0e(b)
  ok(z1.length === 0, 'poarta 0e după livrare: 0 rânduri ' + JSON.stringify(z1).slice(0, 200))
  await b.close()
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('2. comportamentul (conturile scenariului, valorile scrise de mână)')
const NR_VERIFICARI = 11
{
  const { db, eroare } = await bazaCuMigrare()
  if (!db) ok(false, 'migrarea se aplică pe baza 20270214a: ' + eroare)
  else {
    const v = await scenariu(db)
    for (const [nume, r] of v) ok(r.ok, `${nume}` + (r.ok ? '' : ': ' + r.detaliu))
    ok(v.size === NR_VERIFICARI, `scenariul are toate cele ${NR_VERIFICARI} verificări (${v.size})`)
    await db.close()
  }
  // contraproba: același scenariu pe starea 20270214a (fără 20270215a) pică exact pe verificările de plafon (scenariul chiar deosebește cele două stări);
  //   rezerva_2_ok pică și ea acolo: rezervarea de 2,01 $ e acceptată sub 20270214a și rămâne deschisă (rezervat_usd ≠ 0)
  const d214 = await baza214()
  const v214 = await scenariu(d214)
  const picate = [...v214].filter(([, r]) => !r.ok).map(([k]) => k).sort().join(',')
  ok(picate === 'apel_direct_2_01_refuzat,owner_6_refuzat,owner_5_ok,plafon_cerere_5_opreste,porneste_implicit_5,rezerva_2_01_refuzat,rezerva_2_ok,tabel_5_01_refuzat,tabel_implicit_5,worker_vede_5'
    .split(',').sort().join(','), 'contraproba pe 20270214a: pică exact verificările de plafon, restul trec: ' + picate)
  await d214.close()
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('3. refuzurile migrării (nimic schimbat)')
const DERIVA_PORNESTE = aplica(MIG_214.slice(MIG_214.indexOf('CREATE FUNCTION public.ofertare_grafic_porneste('), MIG_214.indexOf('END $f$;', MIG_214.indexOf('CREATE FUNCTION public.ofertare_grafic_porneste(')) + 8),
  [['CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'], ["'Graficul automat: licitația nu există'", "'Graficul automat: licitatia nu exista'"]])
const CERERE_25 = `INSERT INTO public.ofertare_grafic_coada (licitatie_id, cerut_de, mod) VALUES (${LIC}, '${U.RESP}', 'depunere')`
const APEL_3 = `INSERT INTO public.ofertare_grafic_coada (id, licitatie_id, cerut_de, mod, plafon_usd) OVERRIDING SYSTEM VALUE VALUES (77, ${LIC}, '${U.RESP}', 'depunere', 5);
  INSERT INTO public.ofertare_grafic_apeluri (coada_id, cheie, preluare_id, iteratie, model, rezervat_usd) VALUES (77, gen_random_uuid(), gen_random_uuid(), 1, 'm-x', 3)`
const REFUZURI = [
  ['fără plafon', { plafon: null, marcajPlafon: null }, null, /PLAFON_TRANZACTIE lipsa/],
  ['fără amprenta globală (pasul „înainte”)', { ag: false }, null, /AMPRENTA_GLOBALA_LIPSA/],
  ['fără marcajul runnerului', { marcaj: false }, null, /garda start invalida/],
  ['reaplicare', {}, 'REAPLICA', /plafoanele sunt deja coborate \(reaplicare\)/],
  ['20270214a neaplicată', {}, 'FARA_214', /20270214a nu e aplicata/],
  ['derivă: corpul porneste schimbat', {}, DERIVA_PORNESTE, /ofertare_grafic_porneste\(bigint,text,numeric\) nu e cea din 20270214a/],
  ['derivă: drept în plus pe porneste', {}, 'GRANT EXECUTE ON FUNCTION public.ofertare_grafic_porneste(bigint, text, numeric) TO anon', /ofertare_grafic_porneste\(bigint,text,numeric\) nu e cea din 20270214a/],
  ['derivă: w_rezerva fără DEFINER', {}, 'ALTER FUNCTION public.ofertare_grafic_w_rezerva(text, bigint, uuid, uuid, numeric, text) SECURITY INVOKER', /ofertare_grafic_w_rezerva\(text,bigint,uuid,uuid,numeric,text\) nu e cea din 20270214a/],
  ['derivă: constrângerea de plafon schimbată', {}, 'ALTER TABLE public.ofertare_grafic_coada DROP CONSTRAINT ofertare_grafic_coada_plafon_ck; ALTER TABLE public.ofertare_grafic_coada ADD CONSTRAINT ofertare_grafic_coada_plafon_ck CHECK (plafon_usd > 0 AND plafon_usd <= 50)', /constrangerile de plafon nu sunt cele din 20270214a/],
  ['derivă: implicitul schimbat', {}, 'ALTER TABLE public.ofertare_grafic_coada ALTER COLUMN plafon_usd SET DEFAULT 20', /implicitul plafon_usd nu e cel din 20270214a/],
  ['o cerere cu plafonul 25 (implicitul vechi)', {}, CERERE_25, /cereri cu plafon_usd peste 5 \$/],
  ['un apel cu rezervarea 3 $', {}, APEL_3, /apeluri cu rezervat_usd peste 2 \$/],
]
async function refuz(text, [nume, opt, inainte, motiv]) {
  const db = inainte === 'FARA_214' ? await baza214({ cuMigrare214: false }) : await baza214()
  try {
    if (inainte === 'REAPLICA') { const a = await livreaza(db, MIG); if (!a.ok) return { prins: false, det: 'prima aplicare: ' + a.eroare } }
    else if (inainte && inainte !== 'FARA_214') await db.exec(inainte)
    const s0 = await stare(db)
    const r = await livreaza(db, text, opt)
    return { prins: !r.ok && motiv.test(r.eroare) && await stare(db) === s0, det: (r.eroare || 'APLICATA').slice(0, 130) }
  } finally { await db.close() }
}
for (const c of REFUZURI) { const r = await refuz(MIG, c); ok(r.prins, `${c[0]}: refuz, nimic schimbat (${r.det})`) }

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('4. revenirea: ciclu (starea 20270214a EXACT, reaplicare) + rânduri compatibile + refuzurile')
async function ciclu(rev = REV) {
  const db = await baza214()
  try {
    const s0 = await stare(db)
    const a = await livreaza(db, MIG)
    const s1 = await stare(db)
    const r = await revino(db, rev)
    const s2 = await stare(db)
    const a214 = await amprenteCatalog(db)
    const a2 = await livreaza(db, MIG)
    const s3 = await stare(db)
    return { ok: a.ok && s1 !== s0 && r.ok && s2 === s0 && a2.ok && s3 === s1, a214,
      det: (r.ok ? '' : 'revenire: ' + r.eroare) + (a2.ok ? '' : ' reaplicare: ' + a2.eroare) + ` (diferă după revenire: ${dif(s0, s2)}; după reaplicare: ${dif(s1, s3)})` }
  } finally { await db.close() }
}
{
  const c = await ciclu()
  ok(c.ok && globalThis.AMP_TEXT.dep.every(l => c.a214[l.f]?.[0] === l.corp && c.a214[l.f]?.[1] === l.def),
    'aplicare → revenire → starea 20270214a EXACT (corpuri, pg_get_functiondef, DEFINER, cale, proprietar, drepturi, comentarii, constrângeri, implicite, date) → reaplicare = aceeași stare ' + c.det)
  // rânduri scrise sub 20270215a (plafon 5, rezervare 2) încap în limitele vechi: revenirea nu refuză și nu le atinge
  const { db } = await bazaCuMigrare()
  await db.exec(`INSERT INTO public.ofertare_grafic_coada (id, licitatie_id, cerut_de, mod) OVERRIDING SYSTEM VALUE VALUES (88, ${LIC}, '${U.RESP}', 'depunere');
    INSERT INTO public.ofertare_grafic_apeluri (coada_id, cheie, preluare_id, iteratie, model, rezervat_usd) VALUES (88, gen_random_uuid(), gen_random_uuid(), 1, 'm-x', 2)`)
  const date0 = JSON.stringify((await db.query('SELECT (SELECT md5(string_agg(to_jsonb(q)::text, \'|\' ORDER BY q.id)) FROM public.ofertare_grafic_coada q) AS c, (SELECT md5(string_agg(to_jsonb(a)::text, \'|\' ORDER BY a.id)) FROM public.ofertare_grafic_apeluri a) AS a')).rows[0])
  const r = await revino(db)
  const date1 = JSON.stringify((await db.query('SELECT (SELECT md5(string_agg(to_jsonb(q)::text, \'|\' ORDER BY q.id)) FROM public.ofertare_grafic_coada q) AS c, (SELECT md5(string_agg(to_jsonb(a)::text, \'|\' ORDER BY a.id)) FROM public.ofertare_grafic_apeluri a) AS a')).rows[0])
  const dflt = (await db.query("SELECT plafon_usd::text AS p FROM public.ofertare_grafic_coada WHERE id = 88")).rows[0]?.p
  ok(r.ok && date0 === date1 && dflt === '5.00', 'revenirea cu rânduri (plafon 5, rezervare 2): trece, datele neatinse' + (r.ok ? '' : ': ' + r.eroare))
  const rFara = await revino(db, REV, { plafon: null, marcajPlafon: null })
  ok(!rFara.ok && /PLAFON_TRANZACTIE lipsa/.test(rFara.eroare), 'revenirea fără plafon = refuz')
  await db.close()
}
const REFUZURI_REV = [
  ['20270215a neaplicată (starea 20270214a)', false, null, /nu e cea livrata de 20270215a/],
  ['derivă: corpul w_rezerva schimbat după 20270215a', true, "CREATE OR REPLACE FUNCTION public.ofertare_grafic_w_rezerva(p_secret text, p_coada_id bigint, p_preluare uuid, p_cheie uuid, p_suma numeric, p_model text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $x$ SELECT '{}'::jsonb $x$", /ofertare_grafic_w_rezerva\(text,bigint,uuid,uuid,numeric,text\) nu e cea livrata/],
  ['derivă: constrângerea apelului schimbată', true, 'ALTER TABLE public.ofertare_grafic_apeluri DROP CONSTRAINT ofertare_grafic_apeluri_rezervat_ck; ALTER TABLE public.ofertare_grafic_apeluri ADD CONSTRAINT ofertare_grafic_apeluri_rezervat_ck CHECK (rezervat_usd > 0 AND rezervat_usd <= 1)', /constrangerile de plafon nu sunt cele livrate de 20270215a/],
  ['derivă: implicitul schimbat', true, 'ALTER TABLE public.ofertare_grafic_coada ALTER COLUMN plafon_usd SET DEFAULT 4', /implicitul plafon_usd nu e cel livrat de 20270215a/],
]
async function refuzRev(text, [nume, cu215, pregatire, motiv]) {
  const d = cu215 ? (await bazaCuMigrare()).db : await baza214()
  try {
    if (pregatire) await d.exec(pregatire)
    const sx = await stare(d)
    const rr = await revino(d, text)
    return { prins: !rr.ok && motiv.test(rr.eroare) && await stare(d) === sx, det: (rr.eroare || 'REVENITA').slice(0, 130) }
  } finally { await d.close() }
}
for (const c of REFUZURI_REV) { const r = await refuzRev(REV, c); ok(r.prins, `revenirea refuză: ${c[0]} (${r.det})`) }

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('5. MUTANȚI: fiecare prins de verificarea LUI')
{
  // (a) postcondițiile: linia-cheie schimbată → migrarea mutată refuză în $post$ cu mesajul ei
  const POST = [
    ['implicitul neschimbat', [['ALTER TABLE public.ofertare_grafic_coada ALTER COLUMN plafon_usd SET DEFAULT 5;\n', '']], /postconditie implicitul plafon_usd \(5\)/],
    ['plafonul cererii lăsat la 100', [['CHECK (plafon_usd > 0 AND plafon_usd <= 5);', 'CHECK (plafon_usd > 0 AND plafon_usd <= 100);']], /postconditie constrangeri de plafon/],
    ['plafonul apelului lăsat la 5', [['CHECK (rezervat_usd > 0 AND rezervat_usd <= 2);', 'CHECK (rezervat_usd > 0 AND rezervat_usd <= 5);']], /postconditie constrangeri de plafon/],
    ['porneste: implicitul 25', [['VALUES (p_licitatie_id, v_uid, p_mod, coalesce(p_plafon_usd, 5))', 'VALUES (p_licitatie_id, v_uid, p_mod, coalesce(p_plafon_usd, 25))']], /postconditie functie public\.ofertare_grafic_porneste/],
    ['w_rezerva: apelul până la 5 $', [['NOT (p_suma > 0 AND p_suma <= 2 AND', 'NOT (p_suma > 0 AND p_suma <= 5 AND']], /postconditie functie public\.ofertare_grafic_w_rezerva/],
    ['porneste: drept în plus (GRANT strecurat)', [['-- ─── 5. Postcondiții', 'GRANT EXECUTE ON FUNCTION public.ofertare_grafic_porneste(bigint, text, numeric) TO anon;\n-- ─── 5. Postcondiții']], /postconditie functie public\.ofertare_grafic_porneste/],
    ['altă constrângere atinsă', [['-- ─── 5. Postcondiții', 'ALTER TABLE public.ofertare_grafic_coada DROP CONSTRAINT ofertare_grafic_coada_cost_ck;\n-- ─── 5. Postcondiții']], /postconditie vecini/],
  ]
  for (const [nume, inl, motiv] of POST) {
    let text; try { text = aplica(MIG, inl) } catch (e) { ok(false, `mutant „${nume}”: ${e.message}`); continue }
    const d = await baza214(); const s0 = await stare(d)
    const r = await livreaza(d, text)
    ok(!r.ok && motiv.test(r.eroare) && await stare(d) === s0, `mutant „${nume}” prins de postcondiție (${(r.eroare || 'APLICAT').slice(0, 100)})`)
    await d.close()
  }
  // (b) comportament: linia-cheie schimbată ȘI postcondiția ei neutralizată → migrarea se aplică; verificarea LUI din scenariu pică
  const FARA_POST_CONSTR = ["  IF (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ofertare_grafic_coada'::regclass AND k.conname = 'ofertare_grafic_coada_plafon_ck'\n        AND k.contype = 'c' AND k.convalidated\n        AND pg_get_constraintdef(k.oid) = 'CHECK (((plafon_usd > (0)::numeric) AND (plafon_usd <= (5)::numeric)))') <> 1",
    "  IF false AND (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ofertare_grafic_coada'::regclass AND k.conname = 'ofertare_grafic_coada_plafon_ck'\n        AND k.contype = 'c' AND k.convalidated\n        AND pg_get_constraintdef(k.oid) = 'CHECK (((plafon_usd > (0)::numeric) AND (plafon_usd <= (5)::numeric)))') <> 1"]
  const FARA_POST_FN = ['    IF to_regprocedure(r.f) IS NULL\n       OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.f) AND md5(replace(p.prosrc, chr(13), \'\')) = r.corp_md5\n                        AND md5(replace(pg_get_functiondef(p.oid), chr(13), \'\')) = r.def_md5 AND p.prosecdef\n                        AND p.proconfig = ARRAY[\'search_path=public, pg_temp\'] AND pg_get_userbyid(p.proowner) = \'postgres\'\n                        AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault(\'f\', p.proowner))) a WHERE a.grantee = 0)\n                        AND (SELECT string_agg(pg_get_userbyid(e.grantee) || \':\' || e.privilege_type || CASE WHEN e.is_grantable THEN \'*\' ELSE \'\' END, \',\'\n                                               ORDER BY pg_get_userbyid(e.grantee) COLLATE "C")\n                               FROM aclexplode(coalesce(p.proacl, acldefault(\'f\', p.proowner))) e WHERE e.grantee <> 0) = r.acl) THEN\n      RAISE EXCEPTION \'20270215a: postconditie functie',
    "    IF false THEN\n      RAISE EXCEPTION '20270215a: postconditie functie"]
  const COMP = [
    ['implicitul neschimbat', [['ALTER TABLE public.ofertare_grafic_coada ALTER COLUMN plafon_usd SET DEFAULT 5;\n', ''],
      ["       WHERE d.adrelid = 'public.ofertare_grafic_coada'::regclass AND a.attname = 'plafon_usd') IS DISTINCT FROM '5' THEN\n    RAISE EXCEPTION '20270215a: postconditie", "       WHERE d.adrelid = 'public.ofertare_grafic_coada'::regclass AND a.attname = 'plafon_usd') IS DISTINCT FROM '25' THEN\n    RAISE EXCEPTION '20270215a: postconditie"]], 'tabel_implicit_5'],
    ['plafonul cererii lăsat la 100', [['CHECK (plafon_usd > 0 AND plafon_usd <= 5);', 'CHECK (plafon_usd > 0 AND plafon_usd <= 100);'], FARA_POST_CONSTR], 'tabel_5_01_refuzat'],
    ['plafonul apelului lăsat la 5', [['CHECK (rezervat_usd > 0 AND rezervat_usd <= 2);', 'CHECK (rezervat_usd > 0 AND rezervat_usd <= 5);'],
      ["AND pg_get_constraintdef(k.oid) = 'CHECK (((rezervat_usd > (0)::numeric) AND (rezervat_usd <= (2)::numeric)))') <> 1 THEN\n    RAISE EXCEPTION '20270215a: postconditie", "AND pg_get_constraintdef(k.oid) = 'CHECK (((rezervat_usd > (0)::numeric) AND (rezervat_usd <= (5)::numeric)))') <> 1 THEN\n    RAISE EXCEPTION '20270215a: postconditie"]], 'apel_direct_2_01_refuzat'],
    ['porneste: implicitul 25', [['VALUES (p_licitatie_id, v_uid, p_mod, coalesce(p_plafon_usd, 5))', 'VALUES (p_licitatie_id, v_uid, p_mod, coalesce(p_plafon_usd, 25))'], FARA_POST_FN], 'porneste_implicit_5'],
    ['porneste: owner până la 100', [['IF NOT (p_plafon_usd > 0 AND p_plafon_usd <= 5 AND', 'IF NOT (p_plafon_usd > 0 AND p_plafon_usd <= 100 AND'], FARA_POST_FN], 'owner_6_refuzat'],
    ['porneste: owner cel mult 4', [['IF NOT (p_plafon_usd > 0 AND p_plafon_usd <= 5 AND', 'IF NOT (p_plafon_usd > 0 AND p_plafon_usd <= 4 AND'], FARA_POST_FN], 'owner_5_ok'],
    ['porneste: plafon explicit pentru oricine', [['    IF coalesce((SELECT pr.is_owner FROM public.profiles pr WHERE pr.id = v_uid), false) IS NOT TRUE THEN', '    IF false THEN'], FARA_POST_FN], 'neowner_plafon_refuzat'],
    ['w_rezerva: apelul până la 5 $', [['NOT (p_suma > 0 AND p_suma <= 2 AND', 'NOT (p_suma > 0 AND p_suma <= 5 AND'], FARA_POST_FN], 'rezerva_2_01_refuzat'],
    ['w_rezerva: apelul cel mult 1,99 $', [['NOT (p_suma > 0 AND p_suma <= 2 AND', 'NOT (p_suma > 0 AND p_suma < 2 AND'], FARA_POST_FN], 'rezerva_2_ok'],
    ['w_rezerva: fără plafonul cererii', [['  IF c.cost_usd + c.rezervat_usd + p_suma > c.plafon_usd THEN', '  IF false THEN'], FARA_POST_FN], 'plafon_cerere_5_opreste'],
  ]
  for (const [nume, inl, verificare] of COMP) {
    let text; try { text = aplica(MIG, inl) } catch (e) { ok(false, `mutant „${nume}”: ${e.message}`); continue }
    const { db, eroare } = await bazaCuMigrare(text)
    if (!db) { ok(false, `mutant „${nume}”: INVALID — migrarea mutată nu se aplică (${(eroare || '').slice(0, 140)})`); continue }
    let v
    try { v = await scenariu(db) } catch (e) { ok(false, `mutant „${nume}”: scenariul a picat (${e.message.slice(0, 140)})`); await db.close(); continue }
    const r = v.get(verificare)
    ok(r && r.ok === false && !r.exceptie, `mutant „${nume}” prins de „${verificare}”` + (!r ? ' — verificare inexistentă' : r.exceptie ? ` — INVALID (excepție: ${r.detaliu.slice(0, 120)})` : r.ok ? ' — NEPRINS' : ''))
    await db.close()
  }
  // (c) gărzile de stare: garda scoasă → refuzul LUI din secțiunea 3 nu mai apare (aplicată în tăcere sau alt mesaj)
  const taie = (inceput, sfarsit) => { const i = MIG.indexOf(inceput); const j = MIG.indexOf(sfarsit, i) + sfarsit.length; if (i < 0 || j < sfarsit.length) throw new Error('garda negăsită: ' + inceput.slice(0, 60)); return [[MIG.slice(i, j), '']] }
  const GARZI = [
    ['fără refuzul de reaplicare', taie('  -- reaplicare: corpurile sunt deja cele de aici', "(reaplicare); nimic schimbat';\n  END IF;\n"), 'reaplicare'],
    ['fără amprentele dependențelor (derivă suprascrisă)', [["       OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nume) <> 1 THEN\n      RAISE EXCEPTION '20270215a: functia % nu e cea din 20270214a", "       AND false THEN\n      RAISE EXCEPTION '20270215a: functia % nu e cea din 20270214a"]], 'derivă: corpul porneste schimbat'],
    ['fără verificarea constrângerilor vechi', [["    RAISE EXCEPTION '20270215a: constrangerile de plafon nu sunt cele din 20270214a (plafon_usd <= 100, rezervat_usd <= 5); nimic schimbat';", "    NULL;"]], 'derivă: constrângerea de plafon schimbată'],
    ['fără verificarea implicitului vechi', [["    RAISE EXCEPTION '20270215a: implicitul plafon_usd nu e cel din 20270214a (25); nimic schimbat';", '    NULL;']], 'derivă: implicitul schimbat'],
    ['fără refuzul pe cereri peste 5 $', [['  IF EXISTS (SELECT 1 FROM public.ofertare_grafic_coada q WHERE q.plafon_usd > 5) THEN', '  IF false THEN']], 'o cerere cu plafonul 25 (implicitul vechi)'],
    ['fără refuzul pe apeluri peste 2 $', [['  IF EXISTS (SELECT 1 FROM public.ofertare_grafic_apeluri a WHERE a.rezervat_usd > 2) THEN', '  IF false THEN']], 'un apel cu rezervarea 3 $'],
  ]
  for (const [nume, inl, caz] of GARZI) {
    let text; try { text = aplica(MIG, inl) } catch (e) { ok(false, `mutant „${nume}”: ${e.message}`); continue }
    const c = REFUZURI.find(x => x[0] === caz)
    const r = await refuz(text, c)
    ok(c && !r.prins, `mutant „${nume}” prins de refuzul „${caz}” (mutantul: ${r.det})`)
  }
  // (d) forma: un LOCK scos / mutat după starea de sub lock → verificarea formei pică
  const FORMA = [
    ['fără lock pe apeluri', [['LOCK TABLE public.ofertare_grafic_apeluri IN ACCESS EXCLUSIVE MODE NOWAIT;\n', '']]],
    ['lock-ul cererii după $stare$', [['LOCK TABLE public.ofertare_grafic_coada IN ACCESS EXCLUSIVE MODE NOWAIT;\n', ''], ['-- ─── 2. Plafonul pe cerere', 'LOCK TABLE public.ofertare_grafic_coada IN ACCESS EXCLUSIVE MODE NOWAIT;\n-- ─── 2. Plafonul pe cerere']]],
    ['lock dinamic (indentat, în bloc)', [['LOCK TABLE public.ofertare_grafic_apeluri IN ACCESS EXCLUSIVE MODE NOWAIT;\n', 'DO $l$ BEGIN\n  LOCK TABLE public.ofertare_grafic_apeluri IN ACCESS EXCLUSIVE MODE NOWAIT;\nEND $l$;\n']]],
  ]
  for (const [nume, inl] of FORMA) { let t; try { t = aplica(MIG, inl) } catch (e) { ok(false, `mutant „${nume}”: ${e.message}`); continue } ok(formaLock(MIG) && !formaLock(t), `mutant „${nume}” prins de forma LOCK-urilor`) }
  // (e) revenirea: corpul readus greșit → postcondiția ei; cu postcondiția neutralizată → ciclul (starea 20270214a EXACT) pică
  const REV_POST = ["       OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = r.nume) <> 1 THEN\n      RAISE EXCEPTION '20270215a revenire: postconditie functie", "       AND false THEN\n      RAISE EXCEPTION '20270215a revenire: postconditie functie"]
  const REVM = [
    ['revenirea readuce porneste cu implicitul 5', [['  VALUES (p_licitatie_id, v_uid, p_mod, coalesce(p_plafon_usd, 25))', '  VALUES (p_licitatie_id, v_uid, p_mod, coalesce(p_plafon_usd, 5))']]],
    ['revenirea readuce w_rezerva cu apelul la 2 $', [['NOT (p_suma > 0 AND p_suma <= 5 AND', 'NOT (p_suma > 0 AND p_suma <= 2 AND']]],
  ]
  for (const [nume, inl] of REVM) {
    let t1, t2; try { t1 = aplica(REV, inl); t2 = aplica(REV, [...inl, REV_POST]) } catch (e) { ok(false, `mutant „${nume}”: ${e.message}`); continue }
    const d = (await bazaCuMigrare()).db; const sx = await stare(d)
    const r = await revino(d, t1)
    ok(!r.ok && /revenire: postconditie functie/.test(r.eroare) && await stare(d) === sx, `mutant „${nume}” prins de postcondiția revenirii (${(r.eroare || 'REVENITA').slice(0, 90)})`)
    await d.close()
    const c = await ciclu(t2)
    ok(!c.ok, `mutant „${nume}” (postcondiția neutralizată) prins de ciclul „starea 20270214a EXACT” (${c.det.slice(0, 120)})`)
  }
  const REV_IMPL = [['ALTER TABLE public.ofertare_grafic_coada ALTER COLUMN plafon_usd SET DEFAULT 25;', 'ALTER TABLE public.ofertare_grafic_coada ALTER COLUMN plafon_usd SET DEFAULT 5;']]
  {
    const d = (await bazaCuMigrare()).db; const sx = await stare(d)
    const r = await revino(d, aplica(REV, REV_IMPL))
    ok(!r.ok && /postconditie implicitul plafon_usd \(25\)/.test(r.eroare) && await stare(d) === sx, `mutant „revenirea lasă implicitul 5” prins de postcondiția revenirii (${(r.eroare || 'REVENITA').slice(0, 90)})`)
    await d.close()
  }
}

console.log(`\n${esec ? 'ESEC' : 'TOTUL OK'}: ${nrOk} verificări trecute, ${esec} picate`)
process.exitCode = esec ? 1 : 0
