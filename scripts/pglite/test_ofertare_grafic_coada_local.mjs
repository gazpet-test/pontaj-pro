// Proba LOCALĂ a migrării 20270214a (Ofertare: graficul automat, etapa 2 — coada, întrebările, apelurile plătite, garda pe grafic_versiuni, RPC-urile pentru
//   oameni și pentru worker) pe PGlite 0.4.x (PostgreSQL 17) — NU atinge nicio bază reală.
// Rolul de livrare ca pe producție (L25): superuser-ul bootstrap (oid 10) e redenumit supabase_admin, iar postgres e un rol obișnuit NOSUPERUSER CREATEROLE
//   BYPASSRLS, proprietarul obiectelor (tiparul scripts/pglite/test_logistica_pin_qr_local.mjs → pgliteNou). Conturile rulează ca rolul authenticated / anon
//   cu JWT-ul pus ca PostgREST (AMBELE surse), verificate la fiecare pas (auth.uid(), current_user, fără BYPASSRLS).
// Baza: supabase/tests/20270214a_ofertare_grafic_coada_schelet.sql (tabelele / funcțiile existente, cu corpurile EXACTE). Migrarea rulează ca runnerul: plafonul
//   5000 (sesiune) + marcajele prologului + PAȘII REALI L15 v2 (scripts/livrare_amprenta_gen.sh) + garda finală reală (lm_fin din scripts/livrare_mesaj.sh);
//   revenirea cu plafonul 2000, fără amprenta globală.
// 0. Forma: validatorul runnerului, fișiere LF fără BOM, LOCK-urile statice înaintea verificărilor de stare, amprentele dependențelor = corpurile din schelet /
//    din fișierele sursă, amprentele din revenire = corpurile din migrare, blocul VECINI identic de 4 ori, cuvintele interzise de poarta 0e în corpuri.
// 1. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită (--scrie-obiecte); GLOBAL greșit / manifest incomplet = refuzul RUNNERULUI; livrarea
//    aprobată + garda finală; poarta 0e după livrare = 0 rânduri.
// 2. Comportamentul (valorile așteptate scrise de mână, L25): pornirea (poarta pe cheltuială pe fiecare cont), a doua pornire, plafonul, scrierile directe
//    refuzate, garda pe grafic_versiuni, workerul (secretul, preluarea, intrările, documentul altei licitații, semnalul, rezervarea / decontarea idempotente,
//    plafonul, poarta pierdută între / în timpul iterațiilor, preluări expirate cu / fără apel în zbor, rezultatele: întrebări → răspunsuri tipizate → reluare,
//    3 întoarceri structurale + a 4-a = întrebare, versiunea calculată, idempotența rezultatului), oprirea.
// 3. Refuzurile migrării (nimic schimbat). 4. Revenirea: ciclu (starea inițială EXACT, reaplicare) + refuzurile pe date / derivă. 5. MUTANȚI.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_ofertare_grafic_coada_local.mjs
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite 0.4.x>, implicit .tmp/pglite; --scrie-obiecte rescrie lista revizuită L15)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, createHash, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { limitaCerere } from '../../worker/grafic-automat/worker.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 'grafic2_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270214a_ofertare_grafic_coada', NUME_REV = NUME + '_ROLLBACK'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`, F_SCHELET = `supabase/tests/${NUME}_schelet.sql`
const F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`, F_CONC = `supabase/tests/${NUME}_concurenta.sh`, F_TEST = 'scripts/pglite/test_ofertare_grafic_coada_local.mjs'
const MIG = citeste(F_MIG), REV = citeste(F_REV), SCHELET = citeste(F_SCHELET)
const SECRET = randomBytes(32).toString('hex')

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
    if (n !== 1) throw new Error(`mutantul găsește textul de ${n} ori (cerut 1): ` + din.slice(0, 120))
    t = t.split(din).join(in_)
  }
  return t
}
// corpul (prosrc) al unei funcții din text: între „AS $tag$” și „$tag$;” (antetul dat)
const corpTxt = (t, antet) => { const i = t.indexOf(antet); if (i < 0) return null; const m = /AS (\$[A-Za-z_]*\$)/.exec(t.slice(i)); const a = i + m.index + m[0].length; return t.slice(a, t.indexOf(m[1] + ';', a)) }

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
let INAINTE_CACHE = null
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

// ── conturile (sintetice) și datele ──
const U = {
  OWNER: '00000000-0000-4000-8000-0000000000a1', OF: '00000000-0000-4000-8000-0000000000a2', ADM: '00000000-0000-4000-8000-0000000000a3',
  RESP: '00000000-0000-4000-8000-0000000000a4', RESP2: '00000000-0000-4000-8000-0000000000a5', AUTO: '00000000-0000-4000-8000-0000000000a6',
  RFM: '00000000-0000-4000-8000-0000000000a7', NOMOD: '00000000-0000-4000-8000-0000000000a8',
}
const LIC = 910001, LIC2 = 910002, LIC3 = 910003, LIC4 = 910004
const DATE = `
INSERT INTO vault.decrypted_secrets (name, decrypted_secret) VALUES ('GRAFIC_WORKER_SECRET', '${SECRET}'), ('ALT_SECRET', '${'b'.repeat(64)}'),
  ('GRAFIC_WORKER_SECRET_VECHI', '${'d'.repeat(64)}');
INSERT INTO public.profiles (id, name, is_owner) VALUES ${Object.entries(U).map(([k, u]) => `('${u}', '${k}', ${k === 'OWNER'})`).join(', ')};
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.OF}', 'ofertare', 'editor'), ('${U.ADM}', 'ofertare', 'admin'),
  ('${U.RESP}', 'ofertare', 'editor'), ('${U.RESP2}', 'ofertare', 'editor'), ('${U.AUTO}', 'ofertare', 'editor');
-- LIC: responsabil 1 = RESP (numire veche, regula A), responsabil 2 = RESP2 numit de owner (dovada 2A); LIC2: RFM numit de owner, FĂRĂ modulul Ofertare;
-- LIC3: AUTO numit de el însuși (dovada false); LIC4: fără responsabili (doar ownerul)
INSERT INTO public.ofertare_licitatii (id, nr_anunt, autoritate, obiect, responsabil_id, responsabil_setat_de, responsabil_numitor_autorizat,
                                       responsabil2_id, responsabil2_setat_de, responsabil2_numitor_autorizat) VALUES
  (${LIC}, 'T-1', 'AUTORITATE TEST', 'conducta de test', '${U.RESP}', NULL, NULL, '${U.RESP2}', '${U.OWNER}', true),
  (${LIC2}, 'T-2', 'AUTORITATE TEST', 'fara modul', '${U.RFM}', '${U.OWNER}', true, NULL, NULL, NULL),
  (${LIC3}, 'T-3', 'AUTORITATE TEST', 'autonumit', '${U.AUTO}', '${U.AUTO}', false, NULL, NULL, NULL),
  (${LIC4}, 'T-4', 'AUTORITATE TEST', 'fara responsabili', NULL, NULL, NULL, NULL, NULL, NULL);
INSERT INTO public.ofertare_cerinte (id, licitatie_id, text_cerinta, tip, stare, inlocuita_de, duplicat_al, sursa_document_id, sursa_pagina) VALUES
  (501, ${LIC}, 'Graficul Gantt pe articole de deviz, in zile lucratoare', 'forma', 'rezolvata', NULL, NULL, 601, 3),
  (502, ${LIC}, 'cerinta inlocuita', 'forma', 'rezolvata', 503, NULL, NULL, NULL),
  (503, ${LIC}, 'Termen de executie 3 luni', 'contractuala', 'de_analizat', NULL, NULL, 601, 5),
  (504, ${LIC}, 'cerinta duplicat', 'forma', 'rezolvata', NULL, 501, NULL, NULL),
  (505, ${LIC}, 'cerinta care nu se aplica', 'forma', 'nu_se_aplica', NULL, NULL, NULL, NULL),
  (506, ${LIC2}, 'cerinta altei licitatii', 'forma', 'rezolvata', NULL, NULL, NULL, NULL);
INSERT INTO public.ofertare_documente_atribuire (id, licitatie_id, nume_original, tip, text_extras) VALUES
  (601, ${LIC}, 'fisa de date.pdf', 'fisa_date', 'Termenul de executie: 3 luni.'), (602, ${LIC}, 'plansa.pdf', 'plansa', NULL),
  (603, ${LIC2}, 'document strain.pdf', 'cs_volum', 'text strain');
INSERT INTO public.ofertare_cantitati (id, licitatie_id, denumire, um, cantitate, status, cod_articol, ordine, obiect) VALUES
  (701, ${LIC}, 'sapatura', 'mc', 100, 'validat', 'TSD01', 1, 'ob1'), (702, ${LIC}, 'sapatura ob2', 'mc', 50, 'validat', 'tsd01 ', 2, 'ob2'),
  (703, ${LIC}, 'conducta', 'm', 300, 'validat', 'TSC17', 3, 'ob1'), (704, ${LIC}, 'fara cod', 'buc', 2, 'validat', '  ', 4, 'ob1'),
  (705, ${LIC}, 'neconfirmat', 'm', 9, 'extras', 'XX01', 5, 'ob1'), (706, ${LIC2}, 'strain', 'm', 1, 'validat', 'ZZ01', 1, 'ob1');
INSERT INTO public.ofertare_norme_productivitate (cod, activitate, tip_lucrare, um, echipa, productie_zi, sursa, incredere) VALUES
  ('N-SUD', 'sudura', 'otel', 'imbinari', 'sudori', 6, 'istoric', 'validat'), ('N-PROP', 'propusa', 'otel', 'm', 'montaj', 50, 'ai', 'propus');
INSERT INTO public.grafic_parametri (licitatie_id, parametri) VALUES (${LIC}, '{"data_oi": "2027-03-01", "echipe": {"sudori": 2}}');
INSERT INTO public.grafic_versiuni (licitatie_id, versiune, mod, durata_zile) VALUES (${LIC}, 1, 'oferta', 40);`
async function bazaNoua({ cuDate = true } = {}) {
  const db = await pgliteNou()
  await db.exec(SCHELET)
  if (cuDate) await db.exec(DATE)
  return db
}

// ── rularea ca un cont (ROLLBACK la final, dacă nu se cere „pastreaza”): JWT-ul ca PostgREST, AMBELE surse; identitatea verificată ──
const jwt = (uid, rol) => uid ? `SELECT set_config('request.jwt.claim.sub', '${uid}', true); SELECT set_config('request.jwt.claims', '{"sub": "${uid}", "role": "${rol}"}', true);`
  : `SELECT set_config('request.jwt.claim.sub', '', true); SELECT set_config('request.jwt.claims', '{"role": "${rol}"}', true);`
async function ca(db, cont, sql, params = [], { rol = 'authenticated', pastreaza = true } = {}) {
  const uid = cont ? U[cont] : null
  await db.exec(`BEGIN; SET LOCAL ROLE ${rol}; ${jwt(uid, rol)}`)
  try {
    const id = (await db.query(`SELECT current_user AS u, auth.uid()::text AS uid, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass`)).rows[0]
    if (id.u !== rol || (uid ? id.uid !== uid : id.uid !== null) || id.bypass !== (rol === 'service_role')) throw new Error('identitate greșită: ' + JSON.stringify(id))
    const r = await db.query(sql, params)
    await db.exec(pastreaza ? 'COMMIT' : 'ROLLBACK'); return { rows: r.rows, afectate: r.affectedRows ?? null }
  } catch (e) { await db.exec('ROLLBACK'); return { code: e.code ?? 'JS', message: e.message } }
}
// un RPC ca un cont: { data } sau { code, message }
const rpc = async (db, cont, fn, args, o = {}) => {
  const r = await ca(db, cont, `SELECT public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) AS d`, args, o)
  return r.code ? r : { data: r.rows[0].d }
}
// workerul: rolul anon, fără sub, cu secretul
const w = (db, fn, args, secret = SECRET) => rpc(db, null, `ofertare_grafic_w_${fn}`, [secret, ...args], { rol: 'anon' })
// rezultatul workerului cu amprenta intrărilor citite pe ACEA preluare (o singură citire pe preluare, ca workerul real; preluare străină = amprentă fictivă)
const AMPRENTE = new Map()
const rez = async (db, id, prel, payload) => {
  if (payload.tip === 'eroare' || payload.amprenta_intrari !== undefined) return w(db, 'rezultat', [id, prel, payload])
  if (!AMPRENTE.has(prel)) AMPRENTE.set(prel, (await w(db, 'intrari', [id, prel])).data?.amprenta ?? '0'.repeat(32))
  return w(db, 'rezultat', [id, prel, { ...payload, amprenta_intrari: AMPRENTE.get(prel) }])
}
const cerere = async (db, id) => (await db.query('SELECT * FROM public.ofertare_grafic_coada WHERE id = $1', [id])).rows[0]
const numar = async (db, sql) => Number((await db.query(sql)).rows[0].n)

// ieșiri „de manual” pentru rezultat (nu vin din motor: forma e verificată de RPC; motorul are testele lui)
const VERSIUNE_OK = { activitati: [{ cod: 'A1', durata: 5 }, { cod: 'J1', jalon: true, durata: 0 }], poarta: { trece_verificarile: true, probleme: [] },
  snapshot: { versiune_motor: 'graficMotor/1' }, durata_zile: 5, nota: 'proba' }
const VERSIUNE_RESPINSA = { ...VERSIUNE_OK, poarta: { trece_verificarile: false, probleme: [{ cod: 'TERMEN_DEPASIT', mesaj: 'termen depasit cu 3 zile' }] } }
const PROBLEME = [{ cod: 'TERMEN_DEPASIT', gravitate: 'eroare', mesaj: 'termen depasit cu 3 zile' }]
const INTREBARI = [
  { cheie: 'norma-sudura-914', ce_lipseste: 'Productivitatea la sudura tubului 914', de_ce: 'fara norma nu exista durata', tip_raspuns: 'numar', unitate: 'imbinari/zi',
    unde_se_salveaza: 'norma', activitati: ['A1'], pe_drum_critic: true, blocanta: true },
  { cheie: 'data-oi', ce_lipseste: 'Data OI presupusa', de_ce: 'startul calendarului', tip_raspuns: 'data', unde_se_salveaza: 'parametru', blocanta: true },
  { cheie: 'regim-iarna', ce_lipseste: 'Se lucreaza iarna?', de_ce: 'sudura sub +5 C', tip_raspuns: 'alegere', optiuni: ['da', 'nu'], unde_se_salveaza: 'parametru', blocanta: true },
  { cheie: 'nota-libera', ce_lipseste: 'Observatii', de_ce: 'informativ', tip_raspuns: 'text', unde_se_salveaza: 'grafic', blocanta: false },
]

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// starea canonică a cozii (ca postgres, fără RPC-uri): golește cererile / versiunile 'ai' / jurnalul de cost, readuce responsabilii licitațiilor și pune
// cererile date (id fix, OVERRIDING SYSTEM VALUE); sub-scenariile pornesc de aici, ca un mutant să nu strice în lanț verificările altora
const C101 = { id: 101, lic: LIC, cont: 'RESP', mod: 'depunere', plafon: 25, la: '2026-12-01 10:00+00' }
const C104 = { id: 104, lic: LIC4, cont: 'OWNER', mod: 'lucru', plafon: 12.5, la: '2026-12-01 11:00+00' }
async function reset(db, cereri = []) {
  await db.exec(`DELETE FROM public.ofertare_grafic_coada; DELETE FROM public.grafic_versiuni WHERE mod = 'ai'; DELETE FROM public.ai_usage_log;
    UPDATE public.ofertare_licitatii SET responsabil_id = '${U.RESP}', responsabil_setat_de = NULL, responsabil_numitor_autorizat = NULL WHERE id = ${LIC};`)
  for (const c of cereri) await db.exec(`INSERT INTO public.ofertare_grafic_coada (id, licitatie_id, cerut_de, mod, plafon_usd, cerut_la) OVERRIDING SYSTEM VALUE
    VALUES (${c.id}, ${c.lic}, '${U[c.cont]}', '${c.mod}', ${c.plafon}, '${c.la}')`)
}
// expirarea unei preluări (ca postgres): doar pe o cerere care chiar e preluată
const expira = (db, id) => db.exec(`UPDATE public.ofertare_grafic_coada SET lease_pana = now() - interval '1 minute' WHERE id = ${id} AND preluare_id IS NOT NULL`)

// Scenariul comportamental: verificări NUMITE (nume → { ok, detaliu, exceptie }); proba reală le cere pe toate adevărate, fiecare mutant pe a LUI falsă
// (o excepție în pas nu e „prindere”: mutantul e atunci invalid).
async function scenariu(db) {
  const v = new Map()
  const pas = async (nume, fn) => {
    if (v.has(nume)) throw new Error('verificare dublă: ' + nume)
    try { const [cond, det] = await fn(); v.set(nume, { ok: !!cond, detaliu: det ?? '' }) } catch (e) { v.set(nume, { ok: false, exceptie: true, detaliu: 'EXCEPTIE ' + e.message }) }
  }
  const cod = r => r?.code ?? 'OK'
  const coduri = o => JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, r]) => [k, cod(r)])))
  // ═══ A. pornirea: poarta pe cheltuială pe fiecare cont; a doua pornire; plafonul ═══
  await pas('porneste_fara_drept_refuzat', async () => {
    const p = {}
    for (const cont of ['OF', 'ADM', 'AUTO', 'NOMOD']) p[cont] = await rpc(db, cont, 'ofertare_grafic_porneste', [LIC, 'depunere', null])
    p.RFM = await rpc(db, 'RFM', 'ofertare_grafic_porneste', [LIC2, 'depunere', null])
    p.AUTO3 = await rpc(db, 'AUTO', 'ofertare_grafic_porneste', [LIC3, 'depunere', null])
    p.ANON = await rpc(db, null, 'ofertare_grafic_porneste', [LIC, 'depunere', null], { rol: 'anon' })
    return [Object.values(p).every(r => r.code === '42501') && await numar(db, 'SELECT count(*) AS n FROM public.ofertare_grafic_coada') === 0, coduri(p)]
  })
  await pas('plafon_doar_owner', async () => { const r = await rpc(db, 'RESP2', 'ofertare_grafic_porneste', [LIC, 'depunere', 30]); return [r.code === '42501' && /doar ownerul/.test(r.message), cod(r)] })
  await pas('mod_invalid', async () => { const r = await rpc(db, 'RESP', 'ofertare_grafic_porneste', [LIC, 'altceva', null]); return [r.code === '22023', cod(r)] })
  await pas('licitatie_inexistenta', async () => { const r = await rpc(db, 'OWNER', 'ofertare_grafic_porneste', [999999, 'depunere', null]); return [r.code === 'PT404', cod(r)] })
  await reset(db)
  await pas('porneste_resp_ok', async () => {
    const p1 = await rpc(db, 'RESP', 'ofertare_grafic_porneste', [LIC, 'depunere', null])
    const c1 = p1.data ? await cerere(db, p1.data.id) : null
    const p2 = await rpc(db, 'RESP2', 'ofertare_grafic_porneste', [LIC, 'schita', null])
    return [p1.data?.existent === false && c1?.cerut_de === U.RESP && c1?.stare === 'in_coada' && Number(c1?.plafon_usd) === 25 && c1?.mod === 'depunere'
      && p2.data?.existent === true && p2.data?.id === p1.data?.id && p2.data?.mod === 'depunere'
      && await numar(db, `SELECT count(*) AS n FROM public.ofertare_grafic_coada WHERE licitatie_id = ${LIC}`) === 1, JSON.stringify({ p1, p2 })]
  })
  await pas('owner_plafon_propriu', async () => {
    const r = await rpc(db, 'OWNER', 'ofertare_grafic_porneste', [LIC4, 'lucru', 12.5])
    return [r.data?.existent === false && Number((await cerere(db, r.data?.id))?.plafon_usd) === 12.5 && (await cerere(db, r.data?.id))?.cerut_de === U.OWNER, JSON.stringify(r)]
  })
  // ═══ scrierile directe refuzate; citirea doar cu acces Ofertare; garda pe grafic_versiuni ═══
  await reset(db, [C101, C104])
  await pas('scrieri_directe_refuzate', async () => {
    const d = {
      ins: await ca(db, 'OWNER', `INSERT INTO public.ofertare_grafic_coada (licitatie_id, cerut_de, mod) VALUES (${LIC3}, '${U.OWNER}', 'lucru')`),
      upd: await ca(db, 'OWNER', 'UPDATE public.ofertare_grafic_coada SET plafon_usd = 100 WHERE id = 101'),
      del: await ca(db, 'OWNER', 'DELETE FROM public.ofertare_grafic_coada WHERE id = 101'),
      qins: await ca(db, 'OWNER', `INSERT INTO public.ofertare_grafic_intrebari (coada_id, licitatie_id, iteratie, cheie, origine, ce_lipseste, de_ce, tip_raspuns, unde_se_salveaza) VALUES (101, ${LIC}, 1, 'abc', 'generator', 'x', 'y', 'text', 'grafic')`),
      asel: await ca(db, 'OWNER', 'SELECT count(*) FROM public.ofertare_grafic_apeluri'),
      srv: await ca(db, null, 'UPDATE public.ofertare_grafic_coada SET plafon_usd = 100 WHERE id = 101', [], { rol: 'service_role' }),
      srvins: await ca(db, null, `INSERT INTO public.ofertare_grafic_apeluri (coada_id, cheie, preluare_id, iteratie, model, rezervat_usd) VALUES (101, gen_random_uuid(), gen_random_uuid(), 1, 'm-x', 1)`, [], { rol: 'service_role' }),
    }
    return [Object.values(d).every(r => r.code === '42501') && Number((await cerere(db, 101)).plafon_usd) === 25, coduri(d)]
  })
  await pas('citire_doar_cu_ofertare', async () => {
    const x = {}
    for (const cont of ['OF', 'NOMOD', 'RFM']) x[cont] = (await ca(db, cont, 'SELECT count(*)::int AS n FROM public.ofertare_grafic_coada')).rows?.[0].n
    x.SRV = (await ca(db, null, 'SELECT count(*)::int AS n FROM public.ofertare_grafic_apeluri', [], { rol: 'service_role' })).rows?.[0].n
    return [x.OF === 2 && x.NOMOD === 0 && x.RFM === 0 && x.SRV === 0, JSON.stringify(x)]
  })
  await pas('garda_versiuni_ai', async () => {
    const g = {
      ai: await ca(db, 'OF', `INSERT INTO public.grafic_versiuni (licitatie_id, versiune, mod) VALUES (${LIC}, 90, 'ai')`),
      AI: await ca(db, 'OF', `INSERT INTO public.grafic_versiuni (licitatie_id, versiune, mod) VALUES (${LIC}, 91, ' AI ')`),
      srv: await ca(db, null, `INSERT INTO public.grafic_versiuni (licitatie_id, versiune, mod) VALUES (${LIC}, 92, 'ai')`, [], { rol: 'service_role' }),
      srvupd: await ca(db, null, `UPDATE public.grafic_versiuni SET mod = 'ai' WHERE licitatie_id = ${LIC} AND versiune = 1`, [], { rol: 'service_role' }),
    }
    const mesaj = Object.values(g).every(r => r.code === '42501' && /le scrie doar coada graficului automat/.test(r.message))
    const bun = await ca(db, 'OF', `INSERT INTO public.grafic_versiuni (licitatie_id, versiune, mod) VALUES (${LIC}, 2, 'oferta')`)
    return [mesaj && !bun.code && await numar(db, "SELECT count(*) AS n FROM public.grafic_versiuni WHERE mod = 'oferta'") === 2, coduri({ ...g, oferta: bun })]
  })
  // ═══ B. workerul: fluxul principal pe cererile canonice 101 (LIC, RESP) și 104 (LIC4, OWNER, plafon 12,5 $) ═══
  await reset(db, [C101, C104])
  const B = {}
  await pas('worker_secret', async () => {
    const s = {
      gresit: await w(db, 'preia', ['l1'], 'c'.repeat(64)), alt: await w(db, 'preia', ['l1'], 'b'.repeat(64)), gol: await w(db, 'preia', ['l1'], ''),
      vechi: await w(db, 'preia', ['l1'], 'd'.repeat(64)), nul: await w(db, 'preia', ['l1'], null), auth: await rpc(db, 'OWNER', 'ofertare_grafic_w_preia', [SECRET, 'l1']),
      srv: await rpc(db, null, 'ofertare_grafic_w_preia', [SECRET, 'l1'], { rol: 'service_role' }),
    }
    return [Object.values(s).every(r => r.code === '42501') && (await cerere(db, 101)).stare === 'in_coada', coduri(s)]
  })
  await pas('preluare_unica', async () => {
    const w1 = await w(db, 'preia', ['lucr-1']), w2 = await w(db, 'preia', ['lucr-2']), w3 = await w(db, 'preia', ['lucr-3'])
    B.P1 = w1.data?.preluare; B.P4 = w2.data?.preluare
    const k = await cerere(db, 101)
    return [w1.data?.id === 101 && w2.data?.id === 104 && w3.data === null && B.P1 && B.P4 && B.P1 !== B.P4
      && k.stare === 'genereaza' && k.preluare_id === B.P1 && k.lucrator === 'lucr-1' && k.iteratie === 1 && k.preluari === 1,
      JSON.stringify({ w1: w1.data, w2: w2.data?.id, w3: w3.data ?? w3.code })]
  })
  await pas('intrari_licitatie', async () => {
    const d = (await w(db, 'intrari', [101, B.P1])).data || {}
    return [d.licitatie?.id === LIC && JSON.stringify(d.cerinte?.map(c => [c.id, c.stare])) === JSON.stringify([[501, 'rezolvata'], [503, 'de_analizat']])
      && JSON.stringify(d.articole?.map(a => a.cod)) === JSON.stringify(['ART-701', 'ART-702', 'ART-703', 'ART-704'])
      && JSON.stringify(d.articole?.map(a => a.cod_articol)) === JSON.stringify(['TSD01', 'tsd01 ', 'TSC17', '  ']) && /^[0-9a-f]{32}$/.test(d.amprenta ?? '')
      && JSON.stringify(d.norme?.map(n => n.cod)) === JSON.stringify(['N-SUD']) && d.parametri?.data_oi === '2027-03-01'
      && JSON.stringify(d.documente?.map(x => [x.id, x.lungime])) === JSON.stringify([[601, 29], [602, 0]])
      && d.documente?.[0].sha256 === createHash('sha256').update('Termenul de executie: 3 luni.').digest('hex') && d.cerere?.iteratie === 1, JSON.stringify(d).slice(0, 600)]
  })
  await pas('document_doar_al_licitatiei', async () => {
    const ok1 = await w(db, 'document', [101, B.P1, 601]), strain = await w(db, 'document', [101, B.P1, 603]), vechi = await w(db, 'document', [101, randomUUID(), 601])
    return [ok1.data?.text === 'Termenul de executie: 3 luni.' && strain.code === '42501' && vechi.code === 'PT409', coduri({ ok1, strain, vechi })]
  })
  B.K1 = randomUUID()
  await pas('rezerva_idempotenta', async () => {
    const r1 = await w(db, 'rezerva', [101, B.P1, B.K1, 2.5, 'claude-opus-5-5'])
    const r1b = await w(db, 'rezerva', [101, B.P1, B.K1, 2.5, 'claude-opus-5-5'])
    const r1c = await w(db, 'rezerva', [101, B.P1, B.K1, 3, 'claude-opus-5-5'])
    const alt = await w(db, 'rezerva', [101, randomUUID(), randomUUID(), 1, 'claude-opus-5-5'])
    const zec = await w(db, 'rezerva', [101, B.P1, randomUUID(), 0.0000001, 'claude-opus-5-5'])
    return [r1.data?.ok === true && r1b.data?.deja === true && r1c.code === '22023' && alt.code === 'PT409' && zec.code === '22023'
      && Number((await cerere(db, 101)).rezervat_usd) === 2.5, JSON.stringify({ r1: r1.data, r1b: r1b.data, r1c: cod(r1c), alt: cod(alt), zec: cod(zec) })]
  })
  await pas('rezultat_cu_apel_deschis_refuzat', async () => { const r = await rez(db, 101, B.P1, { tip: 'eroare', nota: 'x' }); return [r.code === 'PT409', cod(r)] })
  await pas('deconteaza_o_data', async () => {
    const dc = await w(db, 'deconteaza', [101, B.K1, 'decontat', 1.234567, 1000, 200])
    const dc2 = await w(db, 'deconteaza', [101, B.K1, 'decontat', 1.234567, 1000, 200])
    const dc3 = await w(db, 'deconteaza', [101, B.K1, 'decontat', 1.5, 1000, 200])
    const k = await cerere(db, 101)
    const log = (await db.query('SELECT function_name, model, tokens_in, tokens_out, cost_usd::text AS c, ref_table, ref_id FROM public.ai_usage_log ORDER BY id')).rows
    return [dc.data?.ok && dc2.data?.deja === true && dc3.code === 'PT409' && Number(k.cost_usd) === 1.234567 && Number(k.rezervat_usd) === 0
      && log.length === 1 && log[0].function_name === 'ofertare_grafic_generator' && log[0].c === '1.234567' && Number(log[0].ref_id) === 101 && log[0].model === 'claude-opus-5-5',
      JSON.stringify({ dc: dc.data, dc2: dc2.data, dc3: cod(dc3), cost: k.cost_usd, log })]
  })
  await pas('semnal_etapa', async () => {
    const s1 = await w(db, 'semnal', [101, B.P1, 'calculeaza']), s2 = await w(db, 'semnal', [101, B.P1, 'genereaza']), s3 = await w(db, 'semnal', [101, randomUUID(), 'calculeaza'])
    const rz = await w(db, 'rezerva', [101, B.P1, randomUUID(), 0.5, 'claude-opus-5-5'])
    return [s1.data?.ok && s2.code === 'PT409' && s3.code === 'PT409' && (await cerere(db, 101)).stare === 'calculeaza' && rz.code === 'PT409', coduri({ s1, s2, s3, rz })]
  })
  await pas('rezultat_intrebari', async () => {
    const strain = await rez(db, 101, randomUUID(), { tip: 'intrebari', intrebari: INTREBARI })
    const rq = await rez(db, 101, B.P1, { tip: 'intrebari', intrebari: INTREBARI })
    const rq2 = await rez(db, 101, B.P1, { tip: 'intrebari', intrebari: INTREBARI })
    const rq3 = await rez(db, 101, B.P1, { tip: 'eroare', nota: 'alt rezultat' })
    const rq4 = await rez(db, 101, B.P1, { tip: 'intrebari', intrebari: INTREBARI.slice(0, 2) })   // același tip, alt conținut = refuz (L04)
    const k = await cerere(db, 101)
    const qs = (await db.query('SELECT id, cheie, stare, blocanta, iteratie, origine FROM public.ofertare_grafic_intrebari WHERE coada_id = 101 ORDER BY id')).rows
    B.Q = Object.fromEntries(qs.map(q => [q.cheie, Number(q.id)]))
    return [strain.code === 'PT409' && rq.data?.stare === 'asteapta_date' && rq2.data?.deja === true && rq3.code === '22023' && rq4.code === '22023' && k.stare === 'asteapta_date' && k.preluare_id === null
      && k.preluare_incheiata === B.P1 && qs.length === 4 && qs.every(q => q.stare === 'deschisa' && q.iteratie === 1 && q.origine === 'generator'),
      JSON.stringify({ strain: cod(strain), rq: rq.data, rq2: rq2.data, rq3: cod(rq3), stare: k.stare, qs })]
  })
  await pas('raspuns_poarta_si_tip', async () => {
    const Q = B.Q
    const ra = {
      of: await rpc(db, 'OF', 'ofertare_grafic_raspunde', [Q['norma-sudura-914'], { valoare: 6 }]),
      auto: await rpc(db, 'AUTO', 'ofertare_grafic_raspunde', [Q['norma-sudura-914'], { valoare: 6 }]),
      textLaNumar: await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [Q['norma-sudura-914'], { valoare: '6' }]),
      dataRea: await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [Q['data-oi'], { valoare: '2027-02-30' }]),
      dataForma: await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [Q['data-oi'], { valoare: '01.03.2027' }]),
      optiune: await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [Q['regim-iarna'], { valoare: 'poate' }]),
      cheieIn: await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [Q['regim-iarna'], { valoare: 'da', alta: 1 }]),
      nuObiect: await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [Q['regim-iarna'], ['da']]),
      textGol: await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [Q['nota-libera'], { valoare: '   ' }]),
      notaRea: await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [Q['nota-libera'], { valoare: 'ok', nota: 5 }]),
    }
    return [ra.of.code === '42501' && ra.auto.code === '42501' && ['textLaNumar', 'dataRea', 'dataForma', 'optiune', 'cheieIn', 'nuObiect', 'textGol', 'notaRea'].every(k => ra[k].code === '22023')
      && await numar(db, "SELECT count(*) AS n FROM public.ofertare_grafic_intrebari WHERE coada_id = 101 AND stare = 'raspunsa'") === 0, coduri(ra)]
  })
  await pas('raspunsuri_ok', async () => {
    const Q = B.Q
    const a1 = await rpc(db, 'RESP2', 'ofertare_grafic_raspunde', [Q['norma-sudura-914'], { valoare: 6, nota: 'din istoric' }])
    const devreme = await rpc(db, 'RESP', 'ofertare_grafic_reia', [101])
    const a2 = await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [Q['data-oi'], { valoare: '2027-03-01' }])
    const a3 = await rpc(db, 'OWNER', 'ofertare_grafic_raspunde', [Q['regim-iarna'], { valoare: 'nu' }])
    const x = (await db.query(`SELECT raspuns, raspuns_de FROM public.ofertare_grafic_intrebari WHERE id = ${Q['norma-sudura-914']}`)).rows[0]
    return [a1.data?.blocante_ramase === 2 && a2.data?.blocante_ramase === 1 && a3.data?.blocante_ramase === 0 && devreme.code === 'P0001' && /mai sunt 2/.test(devreme.message)
      && JSON.stringify(x.raspuns) === JSON.stringify({ nota: 'din istoric', valoare: 6 }) && x.raspuns_de === U.RESP2,
      JSON.stringify({ a1: a1.data, a2: a2.data, a3: a3.data, devreme: cod(devreme), x })]
  })
  await pas('reia', async () => {
    const of = await rpc(db, 'OF', 'ofertare_grafic_reia', [101])
    const re = await rpc(db, 'RESP2', 'ofertare_grafic_reia', [101])
    const k = await cerere(db, 101)
    return [of.code === '42501' && re.data?.stare === 'in_coada' && k.stare === 'in_coada' && k.cerut_de === U.RESP2 && Number(k.cost_usd) === 1.234567,
      JSON.stringify({ of: cod(of), re: re.data, cerut_de: k.cerut_de })]
  })
  await pas('raspuns_doar_in_pauza', async () => { const r = await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [B.Q['nota-libera'], { valoare: 'tarziu' }]); return [r.code === 'P0001', cod(r)] })
  B.baza = await numar(db, `SELECT coalesce(max(versiune), 0) AS n FROM public.grafic_versiuni WHERE licitatie_id = ${LIC}`)
  await pas('intoarceri_structurale', async () => {
    const st = []
    for (let k = 0; k < 4; k++) {
      const pk = await w(db, 'preia', ['lucr-s'])
      const rs = await rez(db, 101, pk.data?.preluare, { tip: 'structural', versiune: VERSIUNE_RESPINSA, probleme: PROBLEME })
      st.push([pk.data?.id, rs.data?.stare ?? cod(rs), rs.data?.versiune])
    }
    const k = await cerere(db, 101)
    const lim = (await db.query("SELECT id, cheie, blocanta, ce_lipseste FROM public.ofertare_grafic_intrebari WHERE coada_id = 101 AND origine = 'limita'")).rows
    const vers = (await db.query(`SELECT versiune, generat_de, snapshot->>'coada_id' AS cid FROM public.grafic_versiuni WHERE licitatie_id = ${LIC} AND mod = 'ai' ORDER BY versiune`)).rows
    B.LIM = lim[0] ? Number(lim[0].id) : null
    const b = B.baza
    return [JSON.stringify(st) === JSON.stringify([[101, 'in_coada', b + 1], [101, 'in_coada', b + 2], [101, 'in_coada', b + 3], [101, 'asteapta_date', b + 4]])
      && k.stare === 'asteapta_date' && k.intoarceri_structurale === 4 && k.iteratie === 5 && lim.length === 1 && lim[0].cheie === 'limita-motor-5' && lim[0].blocanta
      && /termen depasit cu 3 zile/.test(lim[0].ce_lipseste) && vers.length === 4 && vers.every(x => x.generat_de === U.RESP2 && Number(x.cid) === 101),
      JSON.stringify({ st, stare: k.stare, intoarceri: k.intoarceri_structurale, lim, vers })]
  })
  await pas('reia_reseteaza_contoarele', async () => {
    const a = await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [B.LIM, { valoare: 'reluati cu termenul din fisa de date' }])
    const r = await rpc(db, 'RESP', 'ofertare_grafic_reia', [101])
    const k = await cerere(db, 101)
    return [a.data?.ok && r.data?.ok && k.intoarceri_structurale === 0 && k.verificari_paw === 0 && k.cerut_de === U.RESP, JSON.stringify({ a: a.data, r: r.data })]
  })
  await pas('versiune_calculata', async () => {
    const pc = await w(db, 'preia', ['lucr-c'])
    const rau = await rez(db, 101, pc.data?.preluare, { tip: 'calculat', versiune: VERSIUNE_RESPINSA })
    const forma = await rez(db, 101, pc.data?.preluare, { tip: 'calculat', versiune: { ...VERSIUNE_OK, activitati: 'nu e lista' } })
    const durata = await rez(db, 101, pc.data?.preluare, { tip: 'calculat', versiune: { ...VERSIUNE_OK, durata_zile: 2.5 } })
    const rc = await rez(db, 101, pc.data?.preluare, { tip: 'calculat', versiune: VERSIUNE_OK })
    const k = await cerere(db, 101)
    return [rau.code === '22023' && forma.code === '22023' && durata.code === '22023' && rc.data?.stare === 'verifica' && rc.data?.versiune === B.baza + 5 && k.stare === 'verifica'
      && Number(k.ultima_versiune_id) === Number(rc.data?.versiune_id) && k.intoarceri_structurale === 0 && k.probleme === null,
      JSON.stringify({ rau: cod(rau), forma: cod(forma), durata: cod(durata), rc: rc.data, stare: k.stare })]
  })
  // ═══ C. sub-scenarii independente, fiecare din starea canonică ═══
  // runda 1 / P1-4: versiunile 'ai' le citește doar cine are acces Ofertare; rândurile vechi (oferta) le vede ca azi orice cont logat
  await pas('versiuni_ai_doar_ofertare', async () => {
    const n = {}
    for (const cont of ['OF', 'NOMOD', 'RFM']) n[cont] = (await ca(db, cont, `SELECT count(*) FILTER (WHERE mod = 'ai')::int AS ai, count(*) FILTER (WHERE mod = 'oferta')::int AS ofe FROM public.grafic_versiuni WHERE licitatie_id = ${LIC}`)).rows?.[0]
    n.ANON = (await ca(db, null, `SELECT count(*)::int AS tot FROM public.grafic_versiuni`, [], { rol: 'anon' })).rows?.[0]
    return [n.OF?.ai === 5 && n.OF?.ofe === 2 && n.NOMOD?.ai === 0 && n.NOMOD?.ofe === 2 && n.RFM?.ai === 0 && n.RFM?.ofe === 2 && n.ANON?.tot === 0, JSON.stringify(n)]
  })
  await reset(db, [C104])
  await pas('plafon_oprire', async () => {
    const p = await w(db, 'preia', ['lucr-z'])
    B.P4 = p.data?.preluare
    const z1 = await w(db, 'rezerva', [104, B.P4, randomUUID(), 5, 'claude-opus-5-5'])
    const z2 = await w(db, 'rezerva', [104, B.P4, randomUUID(), 5, 'claude-opus-5-5'])
    const z3 = await w(db, 'rezerva', [104, B.P4, randomUUID(), 5, 'claude-opus-5-5'])
    const k = await cerere(db, 104)
    return [p.data?.id === 104 && z1.data?.ok && z2.data?.ok && z3.data?.ok === false && z3.data?.motiv === 'plafon' && k.stare === 'oprit' && Number(k.rezervat_usd) === 10
      && k.preluare_id === null && /plafonul de cost/.test(k.nota), JSON.stringify({ z1: z1.data, z2: z2.data, z3: z3.data, stare: k.stare, rez: k.rezervat_usd })]
  })
  await pas('decontare_dupa_oprire', async () => {
    const ap = (await db.query('SELECT cheie FROM public.ofertare_grafic_apeluri WHERE coada_id = 104 ORDER BY id')).rows.map(r => r.cheie)
    const d1 = await w(db, 'deconteaza', [104, ap[0], 'decontat', 4, 10, 10])
    const d2 = await w(db, 'deconteaza', [104, ap[1], 'necunoscut', null, null, null])
    const k = await cerere(db, 104)
    return [ap.length === 2 && d1.data?.ok && d2.data?.ok && k.stare === 'oprit' && Number(k.cost_usd) === 9 && Number(k.rezervat_usd) === 0 && k.cost_necunoscut === true,
      JSON.stringify({ d1: d1.data, d2: d2.data, cost: k.cost_usd, nec: k.cost_necunoscut })]
  })
  await reset(db, [C101])
  await pas('opreste', async () => {
    const nimic = await rpc(db, 'NOMOD', 'ofertare_grafic_opreste', [101])
    const s = await rpc(db, 'OF', 'ofertare_grafic_opreste', [101])
    const s2 = await rpc(db, 'OF', 'ofertare_grafic_opreste', [101])
    const k = await cerere(db, 101)
    return [nimic.code === '42501' && s.data?.oprite === 1 && s2.data?.oprite === 0 && k.stare === 'oprit' && k.oprit_de === U.OF, JSON.stringify({ nimic: cod(nimic), s: s.data, s2: s2.data })]
  })
  await reset(db)
  await pas('poarta_pierduta_intre_iteratii', async () => {
    const n1 = await rpc(db, 'RESP', 'ofertare_grafic_porneste', [LIC, 'depunere', null])
    await db.exec(`UPDATE public.ofertare_licitatii SET responsabil_id = '${U.OF}', responsabil_setat_de = '${U.OF}', responsabil_numitor_autorizat = false WHERE id = ${LIC}`)
    const pg = await w(db, 'preia', ['lucr-p'])
    const k = await cerere(db, n1.data?.id)
    return [n1.data?.existent === false && pg.data === null && k.stare === 'oprit' && /poarta pe cheltuial/.test(k.nota) && k.oprit_de === null,
      JSON.stringify({ n1: n1.data, pg: pg.data ?? cod(pg), stare: k.stare })]
  })
  await reset(db, [C101])
  await pas('poarta_pierduta_in_iteratie', async () => {
    const pq = await w(db, 'preia', ['lucr-q'])
    await db.exec(`UPDATE public.ofertare_licitatii SET responsabil_id = NULL WHERE id = ${LIC}`)
    const r = await w(db, 'rezerva', [101, pq.data?.preluare, randomUUID(), 1, 'claude-opus-5-5'])
    return [pq.data?.id === 101 && r.data?.ok === false && r.data?.motiv === 'poarta' && (await cerere(db, 101)).stare === 'oprit'
      && await numar(db, 'SELECT count(*) AS n FROM public.ofertare_grafic_apeluri WHERE coada_id = 101') === 0, JSON.stringify({ pq: pq.data?.id, r: r.data ?? cod(r) })]
  })
  await reset(db, [C101])
  await pas('expirare_cu_apel_in_zbor', async () => {
    const pe = await w(db, 'preia', ['lucr-e'])
    const rz = await w(db, 'rezerva', [101, pe.data?.preluare, randomUUID(), 0.75, 'claude-opus-5-5'])
    await expira(db, 101)
    const pe2 = await w(db, 'preia', ['lucr-e2'])
    const k = await cerere(db, 101)
    const logN = (await db.query("SELECT cost_usd::text AS c FROM public.ai_usage_log WHERE function_name = 'ofertare_grafic_generator_necunoscut' AND ref_id = 101")).rows
    return [rz.data?.ok && pe2.data === null && k.stare === 'eroare' && k.cost_necunoscut && Number(k.cost_usd) === 0.75 && Number(k.rezervat_usd) === 0
      && logN.length === 1 && Number(logN[0].c) === 0.75, JSON.stringify({ pe2: pe2.data, stare: k.stare, cost: k.cost_usd, logN })]
  })
  // PR #1334 (decizia owner-ului 09.12.2026, varianta A): plafonul cererii ținut de worker (limitaCerere = codul REAL al workerului) pe valorile REALE din
  // w_preia, peste o preluare expirată fără apel în zbor (decontat → înapoi în coadă, preluare nouă) și peste curățarea unei rezervări deschise
  await reset(db, [C101])
  await pas('plafon_program_peste_preluari_si_curatare', async () => {
    const rezerva = async (l, prel, suma) => { l.verifica(suma); const K = randomUUID(); const r = await w(db, 'rezerva', [101, prel, K, suma, 'claude-opus-5-5']); if (r.data?.ok) l.rezervat(K, suma); return { K, r } }
    const p1 = await w(db, 'preia', ['lucr-pl'])
    const l1 = limitaCerere(p1.data)
    const a = await rezerva(l1, p1.data?.preluare, 2)
    const d = await w(db, 'deconteaza', [101, a.K, 'decontat', 1.5, 10, 10]); if (d.data?.ok) l1.decontat(a.K, 'decontat', 1.5)
    await expira(db, 101)                                                   // fără apel în zbor: înapoi în coadă, costul rămâne 1,5 $
    const p2 = await w(db, 'preia', ['lucr-pl2'])
    const l2 = limitaCerere(p2.data)                                        // valorile din BD (numeric → text / număr), nu fabricate
    let peste = null; try { l2.verifica(3.51) } catch (e) { peste = e.motiv }
    let exact = 'ok'; try { l2.verifica(3.5) } catch (e) { exact = e.motiv }
    const b = await rezerva(l2, p2.data?.preluare, 1)                       // rezervare deschisă, apoi preluarea expiră: curățarea o mută în cost necunoscut
    await expira(db, 101)
    const p3 = await w(db, 'preia', ['lucr-pl3'])
    const k = await cerere(db, 101)
    const l3 = limitaCerere(k)                                             // chiar dacă cererea s-ar relua, costul curățat intră în total
    let dupa = 'ok'; try { l3.verifica(2.51) } catch (e) { dupa = e.motiv }
    return [l1.plafon === 5 && a.r.data?.ok && d.data?.ok && p2.data?.id === 101 && Number(p2.data?.cost_usd) === 1.5 && Number(p2.data?.rezervat_usd) === 0
      && Number(p2.data?.plafon_usd) === 25 && l2.plafon === 5 && peste === 'plafon_cerere' && exact === 'ok' && b.r.data?.ok
      && p3.data === null && k.stare === 'eroare' && k.cost_necunoscut === true && Number(k.cost_usd) === 2.5 && Number(k.rezervat_usd) === 0 && dupa === 'plafon_cerere',
      JSON.stringify({ p2: p2.data && { cost: p2.data.cost_usd, rez: p2.data.rezervat_usd, plafon: p2.data.plafon_usd }, peste, exact, p3: p3.data, stare: k.stare, cost: k.cost_usd, dupa })]
  })
  await reset(db, [C101])
  await pas('expirare_fara_apel', async () => {
    const tr = []
    for (let k = 0; k < 3; k++) { const pp = await w(db, 'preia', ['lucr-x']); tr.push(pp.data?.id === 101 ? 'preluat' : 'nimic'); await expira(db, 101) }
    const fin = await w(db, 'preia', ['lucr-x'])
    const k = await cerere(db, 101)
    return [JSON.stringify(tr) === JSON.stringify(['preluat', 'preluat', 'preluat']) && fin.data === null && k.stare === 'eroare' && /de 3 ori/.test(k.nota) && k.cost_necunoscut === false,
      JSON.stringify({ tr, fin: fin.data, stare: k.stare, nota: k.nota })]
  })
  await reset(db, [C101])
  await pas('intrebari_neblocante_sau_forma_rea', async () => {
    const p = await w(db, 'preia', ['lucr-r'])
    B.P5 = p.data?.preluare
    const r1 = await rez(db, 101, B.P5, { tip: 'intrebari', intrebari: [INTREBARI[3]] })
    const rf = await rez(db, 101, B.P5, { tip: 'intrebari', intrebari: [{ ...INTREBARI[0], cheie: 'alta-cheie', activitati: 'A1' }] })
    const rk = await rez(db, 101, B.P5, { tip: 'intrebari', intrebari: [{ ...INTREBARI[0], cheie: 'Cheie Rea' }] })
    const rx = await rez(db, 101, B.P5, { tip: 'intrebari', intrebari: [{ ...INTREBARI[0], in_plus: 1 }] })
    const ro = await rez(db, 101, B.P5, { tip: 'intrebari', origine: 'om', intrebari: [INTREBARI[0]] })
    return [r1.code === '22023' && rf.code === '22023' && rk.code === '23514' && rx.code === '22023' && ro.code === '22023' && (await cerere(db, 101)).stare === 'genereaza'
      && await numar(db, 'SELECT count(*) AS n FROM public.ofertare_grafic_intrebari WHERE coada_id = 101') === 0, coduri({ r1, rf, rk, rx, ro })]
  })
  await pas('rezultat_eroare', async () => {
    const r = await rez(db, 101, B.P5, { tip: 'eroare', nota: 'raspunsul generatorului nu respecta schema' })
    return [r.data?.stare === 'eroare' && (await cerere(db, 101)).nota === 'raspunsul generatorului nu respecta schema', JSON.stringify(r)]
  })
  await reset(db, [C101])
  await pas('intrebari_origine_worker', async () => {
    const p = await w(db, 'preia', ['lucr-o'])
    const r = await rez(db, 101, p.data?.preluare, { tip: 'intrebari', origine: 'worker', intrebari: [INTREBARI[1]] })
    const q = (await db.query('SELECT cheie, origine FROM public.ofertare_grafic_intrebari WHERE coada_id = 101')).rows
    return [r.data?.stare === 'asteapta_date' && JSON.stringify(q) === JSON.stringify([{ cheie: 'data-oi', origine: 'worker' }]), JSON.stringify({ r: r.data ?? cod(r), q })]
  })
  // runda 1 / P1-3: o sursă schimbată între citire și salvare = nimic salvat (nici întrebări, nici versiune), cererea înapoi în coadă; reluarea aceluiași
  // rezultat = același răspuns; fără amprentă = refuz de formă
  await reset(db, [C101])
  await pas('surse_schimbate', async () => {
    const p = await w(db, 'preia', ['lucr-s'])
    const fara = await w(db, 'rezultat', [101, p.data?.preluare, { tip: 'structural', versiune: VERSIUNE_RESPINSA, probleme: PROBLEME }])
    const amp = (await w(db, 'intrari', [101, p.data?.preluare])).data?.amprenta
    await db.exec(`UPDATE public.ofertare_cantitati SET cantitate = 101 WHERE id = 701`)
    const amp2 = (await w(db, 'intrari', [101, p.data?.preluare])).data?.amprenta
    const plata = { tip: 'calculat', amprenta_intrari: amp, versiune: VERSIUNE_OK }
    const r = await w(db, 'rezultat', [101, p.data?.preluare, plata])
    const r2 = await w(db, 'rezultat', [101, p.data?.preluare, plata])
    const k = await cerere(db, 101)
    await db.exec(`UPDATE public.ofertare_cantitati SET cantitate = 100 WHERE id = 701`)
    return [fara.code === '22023' && amp && amp2 && amp !== amp2 && r.data?.ok === false && r.data?.motiv === 'surse_schimbate' && r2.data?.deja === true && k.stare === 'in_coada'
      && k.preluare_id === null && k.ultima_versiune_id === null && await numar(db, "SELECT count(*) AS n FROM public.grafic_versiuni WHERE mod = 'ai'") === 0,
      JSON.stringify({ fara: cod(fara), r: r.data ?? cod(r), r2: r2.data ?? cod(r2), stare: k.stare })]
  })
  // runda 1 / P1-5: reluarea aceleiași rezervări după oprirea cererii NU mai dă voie la apel
  await reset(db, [C101])
  await pas('rezerva_reluata_dupa_oprire', async () => {
    const p = await w(db, 'preia', ['lucr-r2'])
    const K = randomUUID()
    const r1 = await w(db, 'rezerva', [101, p.data?.preluare, K, 1, 'claude-opus-5-5'])
    const s = await rpc(db, 'OF', 'ofertare_grafic_opreste', [101])
    const r2 = await w(db, 'rezerva', [101, p.data?.preluare, K, 1, 'claude-opus-5-5'])
    const d = await w(db, 'deconteaza', [101, K, 'decontat', 0, 0, 0])
    const k = await cerere(db, 101)
    // runda 2 / P1-3: și cu preluarea vie, reluarea cere poarta pe cheltuială ACUM (aici pierdută) → refuz + cererea oprită
    await reset(db, [C101])
    const q = await w(db, 'preia', ['lucr-r3'])
    const K2 = randomUUID()
    const q1 = await w(db, 'rezerva', [101, q.data?.preluare, K2, 1, 'claude-opus-5-5'])
    await db.exec(`UPDATE public.ofertare_licitatii SET responsabil_id = NULL WHERE id = ${LIC}`)
    const q2 = await w(db, 'rezerva', [101, q.data?.preluare, K2, 1, 'claude-opus-5-5'])
    const k2 = await cerere(db, 101)
    return [r1.data?.ok === true && s.data?.oprite === 1 && r2.data?.ok === false && r2.data?.deja === true && r2.data?.motiv === 'preluare' && d.data?.ok
      && Number(k.rezervat_usd) === 0 && Number(k.cost_usd) === 0 && q1.data?.ok === true && q2.data?.ok === false && q2.data?.motiv === 'poarta' && k2.stare === 'oprit',
      JSON.stringify({ r1: r1.data, r2: r2.data ?? cod(r2), d: d.data ?? cod(d), q2: q2.data ?? cod(q2), stare2: k2.stare })]
  })
  // runda 3: ștergerea unei licitații cu cerere, apeluri, întrebări și versiune „ai” merge prin CASCADE (FK-ul ultimei versiuni nu o blochează)
  await reset(db, [C104])
  await pas('stergere_licitatie_cascada', async () => {
    const p = await w(db, 'preia', ['lucr-d'])
    const K = randomUUID()
    await w(db, 'rezerva', [104, p.data?.preluare, K, 1, 'claude-opus-5-5'])
    await w(db, 'deconteaza', [104, K, 'decontat', 0.5, 10, 10])
    const rc = await rez(db, 104, p.data?.preluare, { tip: 'calculat', versiune: VERSIUNE_OK })
    let eroare = null
    try { await db.exec(`DELETE FROM public.ofertare_licitatii WHERE id = ${LIC4}`) } catch (e) { eroare = e.message }
    const n = await numar(db, `SELECT (SELECT count(*) FROM public.ofertare_grafic_coada) + (SELECT count(*) FROM public.ofertare_grafic_apeluri)
      + (SELECT count(*) FROM public.grafic_versiuni WHERE licitatie_id = ${LIC4}) AS n`)
    return [rc.data?.stare === 'verifica' && eroare === null && n === 0, JSON.stringify({ rc: rc.data ?? cod(rc), eroare, n })]
  })
  await db.exec(`INSERT INTO public.ofertare_licitatii (id, nr_anunt, autoritate, obiect) VALUES (${LIC4}, 'T-4', 'AUTORITATE TEST', 'fara responsabili')`)
  // runda 2 / P1-2: salvarea ține SHARE pe tabelele surselor + FOR SHARE pe licitație până la COMMIT (o scriere concurentă așteaptă; vezi și proba .sh)
  await reset(db, [C101])
  await pas('surse_blocate_la_salvare', async () => {
    const p = await w(db, 'preia', ['lucr-l'])
    const amp = (await w(db, 'intrari', [101, p.data?.preluare])).data?.amprenta
    await db.exec(`BEGIN; SET LOCAL ROLE anon; ${jwt(null, 'anon')}`)
    let tinute
    try {
      await db.query('SELECT public.ofertare_grafic_w_rezultat($1, 101, $2, $3) AS d', [SECRET, p.data?.preluare, { tip: 'intrebari', amprenta_intrari: amp, intrebari: [INTREBARI[0]] }])
      tinute = (await db.query(`SELECT string_agg(c.relname || ':' || l.mode, ',' ORDER BY c.relname) AS s FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
        WHERE l.pid = pg_backend_pid() AND l.granted AND l.mode = 'ShareLock' AND c.relnamespace = 'public'::regnamespace`)).rows[0].s
    } finally { await db.exec('ROLLBACK') }
    return [tinute === 'grafic_parametri:ShareLock,ofertare_cantitati:ShareLock,ofertare_cerinte:ShareLock,ofertare_documente_atribuire:ShareLock,ofertare_norme_productivitate:ShareLock',
      String(tinute)]
  })
  // runda 1 / P2-10: contractul cheilor citite de worker — în rezultat (tipul) și în răspuns (întreg 0–1000)
  await reset(db, [C101])
  await pas('contract_parametri', async () => {
    const p = await w(db, 'preia', ['lucr-c2'])
    const Q = { cheie: 'parametru.echipe.sudori', ce_lipseste: 'echipe sudori', de_ce: 'capacitate', unde_se_salveaza: 'parametru', blocanta: true }
    const text = await rez(db, 101, p.data?.preluare, { tip: 'intrebari', intrebari: [{ ...Q, tip_raspuns: 'text' }] })
    const dataNr = await rez(db, 101, p.data?.preluare, { tip: 'intrebari', intrebari: [{ ...Q, cheie: 'parametru.data_oi', tip_raspuns: 'numar', unitate: 'zile' }] })
    // runda 2 / P2-4: gramatica — sub-segmente sau sufixe în familia rezervată = refuz
    const sub = await rez(db, 101, p.data?.preluare, { tip: 'intrebari', intrebari: [{ ...Q, cheie: 'parametru.echipe.sudori.pehd', tip_raspuns: 'numar', unitate: 'echipe' }] })
    const suf = await rez(db, 101, p.data?.preluare, { tip: 'intrebari', intrebari: [{ ...Q, cheie: 'parametru.data_oi.vechi', tip_raspuns: 'data' }] })
    if (sub.code !== '22023' || suf.code !== '22023') return [false, JSON.stringify({ sub: cod(sub), suf: cod(suf) })]
    const ok1 = await rez(db, 101, p.data?.preluare, { tip: 'intrebari', intrebari: [{ ...Q, tip_raspuns: 'numar', unitate: 'echipe' }] })
    const id = Number((await db.query("SELECT id FROM public.ofertare_grafic_intrebari WHERE coada_id = 101")).rows[0]?.id)
    const z = await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [id, { valoare: 1.5 }])
    const m = await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [id, { valoare: 1001 }])
    const n = await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [id, { valoare: -1 }])
    const b = await rpc(db, 'RESP', 'ofertare_grafic_raspunde', [id, { valoare: 2 }])
    return [text.code === '22023' && dataNr.code === '22023' && ok1.data?.stare === 'asteapta_date' && z.code === '22023' && m.code === '22023' && n.code === '22023'
      && b.data?.ok === true, JSON.stringify({ text: cod(text), dataNr: cod(dataNr), ok1: ok1.data ?? cod(ok1), z: cod(z), m: cod(m), n: cod(n), b: b.data ?? cod(b) })]
  })
  return v
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// starea obiectelor atinse (pentru „nimic schimbat” / „starea veche EXACT” după revenire)
const Q_STARE = `SELECT
  (SELECT string_agg(c.relname || ':' || c.relkind::text, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace) AS relatii,
  (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-'), ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) AS functii,
  (SELECT string_agg(c.relname || '.' || t.tgname || ':' || t.tgenabled::text, ',' ORDER BY c.relname, t.tgname) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal) AS triggere,
  -- triggerele interne ale FK-urilor au în nume OID-ul (se schimbă la reaplicare): doar numărul lor, pe tabel
  (SELECT string_agg(c.relname || '=' || n, ',' ORDER BY c.relname) FROM (SELECT t.tgrelid, count(*) AS n FROM pg_trigger t WHERE t.tgisinternal GROUP BY t.tgrelid) x JOIN pg_class c ON c.oid = x.tgrelid WHERE c.relnamespace = 'public'::regnamespace) AS triggere_interne,
  (SELECT string_agg(c.relname || '.' || p.polname || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), ',' ORDER BY c.relname, p.polname) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid) AS politici,
  (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r') AS acl,
  (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relnamespace = 'public'::regnamespace) AS constrangeri,
  (SELECT md5(string_agg(to_jsonb(g)::text, '|' ORDER BY g.id)) FROM public.grafic_versiuni g) AS versiuni,
  (SELECT count(*) FROM public.ai_usage_log) AS usage`
const stare = async db => JSON.stringify((await db.query(Q_STARE)).rows[0])
const CONTROL_0E = citeste('scripts/control_0e.sql')
const poarta0e = async db => (await db.query(CONTROL_0E.replace(/;\s*$/, ''))).rows

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('0. forma: validatorul runnerului, fișierele, LOCK-urile statice, amprentele dependențelor / din revenire, blocul VECINI, poarta 0e pe text')
const ANTETE = {
  'public.fn_grafic_versiuni_ai_garda()': 'CREATE FUNCTION public.fn_grafic_versiuni_ai_garda()',
  'public.fn_ofertare_grafic_worker_ok(text)': 'CREATE FUNCTION public.fn_ofertare_grafic_worker_ok(',
  'public.fn_ofertare_grafic_date_intrari(bigint,bigint)': 'CREATE FUNCTION public.fn_ofertare_grafic_date_intrari(',
  'public.ofertare_grafic_porneste(bigint,text,numeric)': 'CREATE FUNCTION public.ofertare_grafic_porneste(',
  'public.ofertare_grafic_opreste(bigint)': 'CREATE FUNCTION public.ofertare_grafic_opreste(',
  'public.ofertare_grafic_raspunde(bigint,jsonb)': 'CREATE FUNCTION public.ofertare_grafic_raspunde(',
  'public.ofertare_grafic_reia(bigint)': 'CREATE FUNCTION public.ofertare_grafic_reia(',
  'public.ofertare_grafic_w_preia(text,text)': 'CREATE FUNCTION public.ofertare_grafic_w_preia(',
  'public.ofertare_grafic_w_intrari(text,bigint,uuid)': 'CREATE FUNCTION public.ofertare_grafic_w_intrari(',
  'public.ofertare_grafic_w_document(text,bigint,uuid,bigint)': 'CREATE FUNCTION public.ofertare_grafic_w_document(',
  'public.ofertare_grafic_w_semnal(text,bigint,uuid,text)': 'CREATE FUNCTION public.ofertare_grafic_w_semnal(',
  'public.ofertare_grafic_w_rezerva(text,bigint,uuid,uuid,numeric,text)': 'CREATE FUNCTION public.ofertare_grafic_w_rezerva(',
  'public.ofertare_grafic_w_deconteaza(text,bigint,uuid,text,numeric,integer,integer)': 'CREATE FUNCTION public.ofertare_grafic_w_deconteaza(',
  'public.ofertare_grafic_w_rezultat(text,bigint,uuid,jsonb)': 'CREATE FUNCTION public.ofertare_grafic_w_rezultat(',
}
const CORPURI = Object.fromEntries(Object.entries(ANTETE).map(([f, a]) => [f, corpTxt(MIG, a)]))
const valideazaJsonConc = t => { try { const j = JSON.parse(t.match(/^REZ_JSON='(\{.*\})'$/m)[1]); return j.tip === 'intrebari' && j.intrebari.length === 1 && j.intrebari[0].blocanta === true } catch { return false } }
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_STANDARD))
  ok(PLAFON_STANDARD === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_STANDARD} (standard): ${vm.out}`)
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  for (const f of [F_MIG, F_REV, F_SCHELET, F_OBIECTE, F_CONC, F_TEST].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control (tab doar în .tsv)`)
  }
  ok(/^-- IZO_PORTI: neatins — .{10,}$/m.test(MIG) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(REV), 'migrarea și revenirea declară „IZO_PORTI: neatins”')
  // LOCK-urile migrării = cele de la nivelul de sus (coloana 0); singurul LOCK indentat e în corpul w_rezultat (lock-ul surselor la salvare, nu al migrării)
  const lockMig = MIG.split('\n').filter(l => /^LOCK /.test(l)), lockRev = REV.split('\n').filter(l => /^\s*LOCK /.test(l))
  // runda 3 (L06): în w_rezultat licitația se blochează ÎNAINTEA cererii (ordinea ștergerii licitației cu ON DELETE CASCADE)
  const cRez = corpTxt(MIG, 'CREATE FUNCTION public.ofertare_grafic_w_rezultat(')
  const iLic = cRez.indexOf('FROM public.ofertare_licitatii l WHERE l.id = v_lic FOR SHARE'), iCer = cRez.indexOf('FROM public.ofertare_grafic_coada WHERE id = p_coada_id FOR UPDATE')
  ok(iLic > 0 && iCer > iLic && cRez.split('FOR SHARE').length === 2 && cRez.split('FOR UPDATE').length === 2,
    'w_rezultat: licitația FOR SHARE înaintea cererii FOR UPDATE (o singură dată fiecare)')
  const lockCorp = MIG.split('\n').filter(l => /^\s+LOCK /.test(l))
  ok(lockCorp.length === 1 && corpTxt(MIG, 'CREATE FUNCTION public.ofertare_grafic_w_rezultat(').includes(lockCorp[0])
    && /IN SHARE MODE;/.test(MIG.slice(MIG.indexOf(lockCorp[0]), MIG.indexOf(lockCorp[0]) + 300)), 'singurul LOCK indentat e în corpul w_rezultat (SHARE pe surse)')
  ok(JSON.stringify(lockMig) === JSON.stringify(['LOCK TABLE public.ofertare_licitatii IN SHARE ROW EXCLUSIVE MODE NOWAIT;', 'LOCK TABLE public.grafic_versiuni IN ACCESS EXCLUSIVE MODE NOWAIT;'])
    && MIG.indexOf(lockMig[0]) > MIG.indexOf('\nEND $pre$;') && MIG.indexOf(lockMig[1]) < MIG.indexOf('\nDO $stare$') && MIG.indexOf('\nDO $stare$') < MIG.indexOf('\nCREATE TABLE '),
    'migrarea: 2 LOCK-uri statice (licitații, apoi versiuni), după $pre$, ÎNAINTEA stării și a DDL-ului')
  ok(lockRev.length === 3 && REV.indexOf(lockRev[0]) > REV.indexOf('\nEND $pre$;') && REV.indexOf(lockRev[2]) < REV.indexOf('\nDO $stare$')
    && REV.indexOf('\nDO $stare$') < REV.indexOf('\nDROP TRIGGER ')
    && /ofertare_grafic_apeluri, public\.ofertare_grafic_intrebari, public\.ofertare_grafic_coada IN ACCESS EXCLUSIVE MODE NOWAIT/.test(lockRev[0]),
    'revenirea: 3 LOCK-uri statice NOWAIT (copiii întâi), ÎNAINTEA verificărilor de date și a DROP-urilor')
  // amprentele dependențelor din $pre$ = corpurile din schelet (copiate din sursă) = corpurile din fișierele sursă
  const S1124 = citeste('supabase/migrations/20261124a_ofertare_poarta_cheltuiala.sql')
  const S0112 = citeste('supabase/tests/20270112a_ofertare_cantitati_masuratori_schelet.sql')
  const cAcces = corpTxt(SCHELET, 'CREATE OR REPLACE FUNCTION public.fn_are_acces_ofertare()'), cChelt = corpTxt(SCHELET, 'CREATE FUNCTION public.fn_ofertare_poate_cheltui(')
  ok(md5(cAcces) === '429d28e2a61fb24c8009d67050c16c85' && md5(cChelt) === '07fba9e2e4249481fa9184fc48abc58d'
    && cChelt === corpTxt(S1124, 'CREATE FUNCTION public.fn_ofertare_poate_cheltui(') && cAcces === corpTxt(S0112, 'CREATE OR REPLACE FUNCTION public.fn_are_acces_ofertare()')
    && MIG.includes("'429d28e2a61fb24c8009d67050c16c85'") && MIG.includes("'07fba9e2e4249481fa9184fc48abc58d'") && !MIG.includes('fn_verifica_secret(') && /vault\.decrypted_secrets/.test(corpTxt(MIG, 'CREATE FUNCTION public.fn_ofertare_grafic_worker_ok(')),
    `amprentele dependențelor: acces ${md5(cAcces)}, cheltuială ${md5(cChelt)} (= 20261124a) — aceleași în $pre$; secretul workerului verificat direct în Vault (fără fn_verifica_secret, care acceptă și _VECHI)`)
  // amprentele din revenire = md5 al corpurilor din migrare (sursă independentă: textul, nu catalogul)
  const bloc = (t, n) => t.split(`-- >>> ${n}`).slice(1).map(b => b.slice(b.indexOf('\n') + 1, b.indexOf(`-- <<< ${n}`)))
  const amp = bloc(REV, 'AMPRENTE 20270214a')[0] || ''
  const linii = [...amp.matchAll(/\('([^']+)', '([0-9a-fDE_CALUT]+)', (true|false), '([^']+)'\)/g)].map(m => [m[1], m[2], m[3], m[4]])
  const asteptate = Object.entries(CORPURI).map(([f, c]) => [f, c ? md5(c) : 'LIPSA'])
  if (process.argv.includes('--arata-amprente')) for (const [f, h] of asteptate) console.log(`      ${f} ${h}`)
  ok(linii.length === 14 && asteptate.every(([f, h]) => linii.some(l => l[0] === f && l[1] === h)),
    'revenirea: amprentele celor 14 funcții = md5 al corpurilor din migrare' + (linii.every(l => l[1] !== 'DE_CALCULAT') ? '' : ' (DE_CALCULAT necompletate; --arata-amprente)'))
  const vec = [...bloc(MIG, 'VECINI 20270214a'), ...bloc(REV, 'VECINI 20270214a')]
  ok(vec.length === 4 && vec.every(b => b === vec[0]) && /tgname <> 'trg_grafic_versiuni_ai_garda'/.test(vec[0]), `blocul VECINI: același text de 4 ori (migrare $stare$ / $post$, revenire $stare$ / $post$) (${vec.length})`)
  // poarta 0e și detectorul de SQL dinamic: corpurile expuse nu conțin cuvintele interzise (și în comentarii)
  const rele = Object.entries(CORPURI).filter(([, c]) => !c || /(\bexecute\b|set_config|search_path|request\.jwt|session.authorization|\bu&)/i.test(c)).map(([k]) => k)
  ok(!rele.length, 'corpurile noi nu conțin SQL dinamic, set_config, search_path, request.jwt sau U& (poarta 0e): ' + (rele.join(', ') || '-'))
  // scriptul de concurență (clonă): sintaxa bash + extragerea lui Python rulată pe fișierele reale; SQL-ul extras (schelet → migrarea de la LOCK, cu marcaj
  // → revenirea de la LOCK) se aplică pe PGlite ca postgres NOSUPERUSER
  const CONC = citeste(F_CONC)
  let sint
  try { execFileSync('bash', ['-n', join(ROOT, F_CONC)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); sint = '' } catch (e) { sint = String(e.stderr || e.message) }
  ok(sint === '', 'concurența: bash -n trece ' + sint.slice(0, 160))
  const py = CONC.slice(CONC.indexOf("<<'PY'\n") + 7, CONC.indexOf('\nPY\n'))
  const dc = mkdtempSync(join(TMP, 'conc_'))
  writeFileSync(join(dc, 'extrage.py'), py)
  let ext
  try {
    ext = execFileSync('bash', ['-c', 'exec python3 -X utf8 "$@"', '_', join(dc, 'extrage.py'), join(ROOT, F_MIG), join(dc, 'mig.sql'), join(ROOT, F_REV), join(dc, 'rev.sql')],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) { ext = 'EROARE ' + (e.stderr || e.message) }
  ok(/^ +extras: migrarea \d+, revenirea \d+ caractere/.test(ext), 'concurența: extragerea Python pe fișierele reale ' + ext.trim().slice(0, 140))
  if (/^ +extras/.test(ext)) {
    const db = await bazaNoua()
    const f = n => readFileSync(join(dc, n), 'utf8')
    let pas = 'migrarea'
    try {
      await db.exec(`BEGIN;\nSELECT set_config('gazpet.livrare_migrare', '${NUME}:' || txid_current(), true);\n` + f('mig.sql') + '\nCOMMIT;')
      const dupa = await numar(db, "SELECT count(*) AS n FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'ofertare\\_grafic\\_%' AND relkind = 'r'")
      pas = 'revenirea'
      await db.exec(`BEGIN;\nSELECT set_config('gazpet.livrare_migrare', '${NUME_REV}:' || txid_current(), true);\n` + f('rev.sql') + '\nCOMMIT;')
      const rev = await numar(db, "SELECT count(*) AS n FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname LIKE 'ofertare\\_grafic\\_%' AND relkind = 'r'")
      ok(dupa === 3 && rev === 0, `concurența: SQL-ul extras se aplică pe PGlite NOSUPERUSER (schelet → 20270214a → revenirea): ${dupa} tabele, apoi ${rev}`)
    } catch (e) { try { await db.exec('ROLLBACK') } catch { /* închisă */ } ok(false, `concurența: SQL-ul extras pică la ${pas}: ${e.message}`) } finally { await db.close() }
  }
  ok(/^REZ_JSON='(\{.*\})'$/m.test(CONC) && valideazaJsonConc(CONC), 'concurența: rezultatul trimis de sesiunea B e un JSON valid cu forma cerută de w_rezultat')
  // identitatea doar din auth.uid() (L08): niciun parametru p_uid / p_user în RPC-urile pentru oameni; current_user doar în garda INVOKER
  ok(!/p_uid|p_user|p_cerut_de/.test(MIG.replace(/fn_ofertare_poate_cheltui\(bigint, uuid\)[^\n]*/g, ''))
    && Object.entries(CORPURI).filter(([, c]) => /current_user/.test(c)).map(([k]) => k).join() === 'public.fn_grafic_versiuni_ai_garda()',
    'identitatea: fără parametri de utilizator; current_user doar în garda SECURITY INVOKER')
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('1. livrarea L15 v2: manifestul (ROLLBACK) = lista revizuită; GLOBAL greșit / manifest incomplet = refuzul runnerului; livrarea aprobată; poarta 0e')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
let STARE_INAINTE = null
{
  const b = await bazaNoua()
  const s0 = await stare(b)
  STARE_INAINTE = s0
  ok((await poarta0e(b)).length === 0, 'poarta 0e pe baza de dinainte: 0 rânduri')
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && await stare(b) === s0,
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270214a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18+ scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(revizuit.length > 0 && !lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier — 14 funcții create, 3 tabele, triggerul de gardă, politica restrictivă; nimic șters; nimic schimbat în afara triggerelor interne ale FK-urilor
  const fn = revizuit.filter(x => x.startsWith('functie\t')).map(x => x.split('\t')[1].replace('functie ', ''))
  const asteptFn = Object.keys(ANTETE).map(f => f.replace(/,/g, ',')).sort()
  ok(JSON.stringify(fn.sort()) === JSON.stringify(asteptFn) && revizuit.filter(x => x.startsWith('functie\t')).every(x => x.endsWith('\tcreat'))
    && ['ofertare_grafic_coada', 'ofertare_grafic_intrebari', 'ofertare_grafic_apeluri'].every(t => revizuit.includes(`relatie\trelatie public.${t}\tcreat`))
    && revizuit.includes('trigger\ttrigger public.grafic_versiuni.trg_grafic_versiuni_ai_garda\tcreat')
    && revizuit.includes('politica\tpolitica public.grafic_versiuni.grafic_ver_ai_doar_ofertare\tcreat') && !revizuit.some(x => /\tsters$/.test(x))
    && revizuit.filter(x => /\tschimbat$/.test(x)).every(x => /^(trigger|tip)\t/.test(x)) && !revizuit.some(x => /^(acl_implicit|rol|membru|schema)\t/.test(x)),
    `lista revizuită: 14 funcții create, 3 tabele, triggerul de gardă, politica restrictivă; nimic șters; schimbat doar triggere interne / tipuri (${revizuit.length} rânduri)`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const gr = await livreaza(b, MIG, { aprobat: 'f'.repeat(32), manifest: fManifest, final: garda(NUME, PLAFON_STANDARD, 'COMMIT') })
  ok(!gr.ok && /AMPRENTA_GLOBALA_INAINTE/.test(gr.eroare) && await stare(b) === s0, 'GLOBAL aprobat greșit = refuz AMPRENTA_GLOBALA_INAINTE, nimic schimbat')
  const fIncomplet = join(TMP, 'incomplet', `${NUME}.l15.tsv`)
  mkdirSync(dirname(fIncomplet), { recursive: true })
  writeFileSync(fIncomplet, manifest.split('\n').filter(l => !/trg_grafic_versiuni_ai_garda/.test(l)).join('\n'))
  const gi = await livreaza(b, MIG, { aprobat: G, manifest: fIncomplet, final: garda(NUME, PLAFON_STANDARD, 'COMMIT') })
  ok(!gi.ok && /AMPRENTA_GLOBALA_DUPA/.test(gi.eroare) && await stare(b) === s0, 'manifest fără triggerul de gardă = refuz AMPRENTA_GLOBALA_DUPA, nimic schimbat')
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_STANDARD, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_STANDARD} ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
    `livrarea aprobată: diferența = manifestul; PLAFON_TIMP (${PLAFON_STANDARD}); LOCK_TINUT declarat` + (j.ok ? '' : ': ' + j.eroare))
  const z1 = await poarta0e(b)
  ok(z1.length === 0, 'poarta 0e după livrare: 0 rânduri (RPC-urile expuse nu scriu GUC-uri de identitate, fără SQL dinamic) ' + JSON.stringify(z1).slice(0, 200))
  await b.close()
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('2. comportamentul (conturile reale ale scenariului, valorile scrise de mână)')
async function bazaCuMigrare(text = MIG) {
  const db = await bazaNoua()
  const r = await livreaza(db, text)
  if (!r.ok) { await db.close(); return { db: null, eroare: r.eroare } }
  return { db }
}
{
  const { db, eroare } = await bazaCuMigrare()
  if (!db) ok(false, 'migrarea se aplică pe baza de probă: ' + eroare)
  else {
    const v = await scenariu(db)
    for (const [nume, r] of v) ok(r.ok, `${nume}` + (r.ok ? '' : ': ' + r.detaliu))
    ok(v.size === 42, `scenariul are toate cele 42 de verificări (${v.size})`)
    await db.close()
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('3. refuzurile migrării (nimic schimbat)')
{
  const cazuri = [
    ['fără plafon', { plafon: null, marcajPlafon: null }, null, /PLAFON_TRANZACTIE lipsa/],
    ['fără amprenta globală (pasul „înainte”)', { ag: false }, null, /AMPRENTA_GLOBALA_LIPSA/],
    ['fără marcajul runnerului', { marcaj: false }, null, /garda start invalida/],
    ['poarta pe cheltuială schimbată', {}, "CREATE OR REPLACE FUNCTION public.fn_ofertare_poate_cheltui(p_licitatie_id bigint, p_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $x$ SELECT true $x$", /fn_ofertare_poate_cheltui\(bigint, uuid\) nu e cea din 20261124a/],
    ['Vault fără coloana decrypted_secret', {}, 'ALTER TABLE vault.decrypted_secrets RENAME COLUMN decrypted_secret TO valoare', /vault\.decrypted_secrets lipseste/],
    ['grafic_versiuni fără unicitatea versiunii', {}, 'ALTER TABLE public.grafic_versiuni DROP CONSTRAINT grafic_versiuni_licitatie_id_versiune_key', /unicitatea \(licitatie_id, versiune\)/],
    ['coloană lipsă (ofertare_cantitati.status)', {}, 'ALTER TABLE public.ofertare_cantitati RENAME COLUMN status TO stare_veche', /ofertare_cantitati\.status lipseste/],
    ['obiect existent (reaplicare)', {}, 'CREATE TABLE public.ofertare_grafic_coada (id int)', /obiectele exista deja/],
  ]
  for (const [nume, opt, inainte, motiv] of cazuri) {
    const db = await bazaNoua()
    if (inainte) await db.exec(inainte)
    const s0 = await stare(db)
    const r = await livreaza(db, MIG, opt)
    ok(!r.ok && motiv.test(r.eroare) && await stare(db) === s0, `${nume}: refuz, nimic schimbat (${(r.eroare || 'APLICATA').slice(0, 110)})`)
    await db.close()
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('4. revenirea: ciclu (starea inițială EXACT, reaplicare) + refuzurile pe date / derivă')
{
  const db = await bazaNoua()
  const s0 = await stare(db)
  const a = await livreaza(db, MIG)
  const s1 = await stare(db)
  const r = await revino(db)
  const s2 = await stare(db)
  const a2 = await livreaza(db, MIG)
  const s3 = await stare(db)
  const dif = (x, y) => { const X = JSON.parse(x), Y = JSON.parse(y); return Object.keys(X).filter(k => X[k] !== Y[k]).join(', ') || '-' }
  ok(a.ok && s1 !== s0 && r.ok && s2 === s0 && a2.ok && s3 === s1, 'aplicare → revenire → starea inițială EXACT → reaplicare = aceeași stare'
    + (r.ok ? '' : ': ' + r.eroare) + (a2.ok ? '' : ': ' + a2.eroare) + ` (diferă după revenire: ${dif(s0, s2)}; după reaplicare: ${dif(s1, s3)})`)
  const rFara = await revino(db, REV, { plafon: null, marcajPlafon: null })
  ok(!rFara.ok && /PLAFON_TRANZACTIE lipsa/.test(rFara.eroare), 'revenirea fără plafon = refuz')
  await db.close()
  const refuzuri = [
    ['o cerere în coadă', async d => { await rpc(d, 'OWNER', 'ofertare_grafic_porneste', [LIC4, 'lucru', null]) }, /randuri in tabelele ofertare_grafic_/],
    ['o versiune ai (cerere ștearsă după)', async d => { await d.exec(`INSERT INTO public.grafic_versiuni (licitatie_id, versiune, mod) VALUES (${LIC4}, 5, 'ai')`) }, /versiuni ai/],
    ['funcție schimbată (derivă)', async d => { await d.exec("CREATE OR REPLACE FUNCTION public.ofertare_grafic_opreste(p_coada_id bigint) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $x$ SELECT '{}'::jsonb $x$") }, /ofertare_grafic_opreste\(bigint\) nu e cea livrata/],
    ['drept în plus pe o funcție', async d => { await d.exec('GRANT EXECUTE ON FUNCTION public.ofertare_grafic_reia(bigint) TO anon') }, /ofertare_grafic_reia\(bigint\) nu e cea livrata/],
    ['trigger dezactivat', async d => { await d.exec('ALTER TABLE public.grafic_versiuni DISABLE TRIGGER trg_grafic_versiuni_ai_garda') }, /triggerul de garda nu e cel livrat/],
    ['obiect dependent (vedere)', async d => { await d.exec('CREATE VIEW public.v_grafic_x AS SELECT id FROM public.ofertare_grafic_coada') }, /alte obiecte depind/],
    ['funcție în plus cu prefixul', async d => { await d.exec("CREATE FUNCTION public.ofertare_grafic_extra() RETURNS int LANGUAGE sql SET search_path = public, pg_temp AS $x$ SELECT 1 $x$") }, /inventarul functiilor/],
  ]
  for (const [nume, pregateste, motiv] of refuzuri) {
    const d = await bazaNoua()
    const ap = await livreaza(d, MIG)
    await pregateste(d)
    const sx = await stare(d)
    const rr = await revino(d)
    ok(ap.ok && !rr.ok && motiv.test(rr.eroare) && await stare(d) === sx, `revenirea refuză: ${nume} (${(rr.eroare || 'REVENITA').slice(0, 110)})`)
    await d.close()
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('5. MUTANȚI: fiecare prins de verificarea LUI (migrarea mutată se aplică; altfel mutantul e invalid)')
{
  const M = [
    ['porneste fără poarta pe cheltuială', [["  IF public.fn_ofertare_poate_cheltui(p_licitatie_id, v_uid) IS NOT TRUE THEN\n    RAISE EXCEPTION 'Graficul automat costă", "  IF false THEN\n    RAISE EXCEPTION 'Graficul automat costă"]], 'porneste_fara_drept_refuzat'],
    ['porneste fără acces Ofertare (doar poarta)', [["  IF public.fn_are_acces_ofertare() IS NOT TRUE THEN RAISE EXCEPTION 'Graficul automat: fără acces la Ofertare' USING ERRCODE = '42501'; END IF;\n  IF NOT EXISTS", "  IF false THEN RAISE EXCEPTION 'x'; END IF;\n  IF NOT EXISTS"]], 'porneste_fara_drept_refuzat'],
    ['plafon propriu pentru oricine', [["    IF coalesce((SELECT pr.is_owner FROM public.profiles pr WHERE pr.id = v_uid), false) IS NOT TRUE THEN", "    IF false THEN"]], 'plafon_doar_owner'],
    ['secretul workerului neverificat (orice 64 hex)', [["                              AND sha256(convert_to(s.decrypted_secret, 'UTF8')) = sha256(convert_to(p_secret, 'UTF8')))", "                              )"]], 'worker_secret'],
    ['secretul altei integrări acceptat', [["WHERE s.name = 'GRAFIC_WORKER_SECRET' AND", "WHERE s.name IN ('GRAFIC_WORKER_SECRET', 'ALT_SECRET') AND"]], 'worker_secret'],
    ['secretul _VECHI acceptat (ca fn_verifica_secret)', [["WHERE s.name = 'GRAFIC_WORKER_SECRET' AND", "WHERE s.name IN ('GRAFIC_WORKER_SECRET', 'GRAFIC_WORKER_SECRET_VECHI') AND"]], 'worker_secret'],
    ['rezultat fără amprenta surselor (salvează pe date vechi)', [["    IF v_amp_intrari IS DISTINCT FROM p_rezultat ->> 'amprenta_intrari' THEN", "    IF false THEN"]], 'surse_schimbate'],
    ['idempotența rezultatului doar pe tip', [["    IF c.rezultat_incheiat ->> 'amprenta_rezultat' = v_amp_rez THEN", "    IF c.rezultat_incheiat ->> 'tip' = v_tip THEN"]], 'rezultat_intrebari'],
    ['reluarea rezervării dă voie și după oprire', [["      IF a.stare IS DISTINCT FROM 'deschis' OR c.preluare_id IS DISTINCT FROM p_preluare OR c.stare IS DISTINCT FROM 'genereaza' THEN", "      IF false THEN"]], 'rezerva_reluata_dupa_oprire'],
    ['versiunile ai citibile de orice cont', [["  USING (lower(btrim(coalesce(mod, ''))) <> 'ai' OR (SELECT public.fn_are_acces_ofertare()));", "  USING (true);"], ["  IF (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'public.grafic_versiuni'::regclass AND p.polname = 'grafic_ver_ai_doar_ofertare'", "  IF false AND (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'public.grafic_versiuni'::regclass AND p.polname = 'grafic_ver_ai_doar_ofertare'"]], 'versiuni_ai_doar_ofertare'],
    ['echipe cu zecimale acceptate în răspuns', [["    IF q.cheie ~ '^parametru[.](echipe|utilaje)[.]' AND (v_val::text) !~ '^[0-9]{1,4}$' THEN", "    IF false THEN"]], 'contract_parametri'],
    ['cheia de parametru cu orice tip / formă în rezultat', [["      IF ((x ->> 'cheie') ~ '^parametru[.]data_oi' AND", "      IF false AND ((x ->> 'cheie') ~ '^parametru[.]data_oi' AND"]], 'contract_parametri'],
    ['gramatica echipelor fără capăt (sub-segmente acceptate)', [["(x ->> 'cheie') !~ '^parametru[.](echipe|utilaje)[.][a-z0-9_-]{1,60}" + '$' + "'", "(x ->> 'cheie') !~ '^parametru[.](echipe|utilaje)[.][a-z0-9_.-]{1,60}" + '$' + "'"]], 'contract_parametri'],
    ['salvarea fără lock pe surse', [["    LOCK TABLE public.grafic_parametri, public.ofertare_cantitati, public.ofertare_cerinte, public.ofertare_documente_atribuire,\n               public.ofertare_norme_productivitate IN SHARE MODE;\n", ""]], 'surse_blocate_la_salvare'],
    ['reluarea rezervării fără poarta pe cheltuială', [["      -- runda 2 P1-3: și reluarea dă voie la apel doar cu poarta pe cheltuială trecută ACUM (aceeași regulă ca o rezervare nouă)\n      IF public.fn_ofertare_poate_cheltui(c.licitatie_id, c.cerut_de) IS NOT TRUE THEN", "      IF false THEN"]], 'rezerva_reluata_dupa_oprire'],
    ['preluare fără SKIP LOCKED / pe orice stare vie (preluare dublă)', [["WHERE q.stare = 'in_coada' ORDER BY q.cerut_la, q.id LIMIT 1 FOR UPDATE SKIP LOCKED", "WHERE q.stare IN ('in_coada', 'genereaza') ORDER BY q.cerut_la, q.id LIMIT 1 FOR UPDATE"]], 'preluare_unica'],
    ['preluare fără poarta pe cerut_de', [["    IF public.fn_ofertare_poate_cheltui(c.licitatie_id, c.cerut_de) IS NOT TRUE THEN\n      UPDATE public.ofertare_grafic_coada SET stare = 'oprit', oprit_la = now(), actualizat_la = now(),", "    IF false THEN\n      UPDATE public.ofertare_grafic_coada SET stare = 'oprit', oprit_la = now(), actualizat_la = now(),"]], 'poarta_pierduta_intre_iteratii'],
    ['rezervare fără poarta pe cerut_de', [["  IF public.fn_ofertare_poate_cheltui(c.licitatie_id, c.cerut_de) IS NOT TRUE THEN\n    UPDATE public.ofertare_grafic_coada\n       SET stare = 'oprit', oprit_la = now(), preluare_id = NULL", "  IF false THEN\n    UPDATE public.ofertare_grafic_coada\n       SET stare = 'oprit', oprit_la = now(), preluare_id = NULL"]], 'poarta_pierduta_in_iteratie'],
    ['rezervare fără plafon', [["  IF c.cost_usd + c.rezervat_usd + p_suma > c.plafon_usd THEN", "  IF false THEN"]], 'plafon_oprire'],
    ['rezervare cu cheie refolosită pentru alt apel', [["    RAISE EXCEPTION 'Graficul automat: cheia apelului e deja folosită pentru alt apel' USING ERRCODE = '22023';", "    RETURN jsonb_build_object('ok', true, 'deja', true, 'apel_id', a.id, 'stare', a.stare);"]], 'rezerva_idempotenta'],
    ['rezultat fără CAS pe preluare', [["  IF c.preluare_id IS DISTINCT FROM p_preluare OR c.stare NOT IN ('genereaza', 'calculeaza') THEN\n    RAISE EXCEPTION 'Graficul automat: preluarea nu mai e valabilă' USING ERRCODE = 'PT409';\n  END IF;\n  IF EXISTS (SELECT 1 FROM public.ofertare_grafic_apeluri", "  IF c.stare NOT IN ('genereaza', 'calculeaza', 'asteapta_date') THEN\n    RAISE EXCEPTION 'Graficul automat: preluarea nu mai e valabilă' USING ERRCODE = 'PT409';\n  END IF;\n  IF EXISTS (SELECT 1 FROM public.ofertare_grafic_apeluri"]], 'rezultat_intrebari'],
    ['rezultat cu apeluri nedecontate', [["  IF EXISTS (SELECT 1 FROM public.ofertare_grafic_apeluri a WHERE a.coada_id = c.id AND a.stare = 'deschis') THEN", "  IF false THEN"]], 'rezultat_cu_apel_deschis_refuzat'],
    ['decontare de două ori', [["  IF a.stare <> 'deschis' THEN\n    IF a.stare = p_rezultat", "  IF false THEN\n    IF a.stare = p_rezultat"]], 'deconteaza_o_data'],
    ['documentul altei licitații', [["FROM public.ofertare_documente_atribuire x WHERE x.id = p_document_id AND x.licitatie_id = c.licitatie_id;", "FROM public.ofertare_documente_atribuire x WHERE x.id = p_document_id;"]], 'document_doar_al_licitatiei'],
    ['intrări cu cantitățile nevalidate', [["FROM public.ofertare_cantitati q WHERE q.licitatie_id = p_licitatie_id AND q.status = 'validat'", "FROM public.ofertare_cantitati q WHERE q.licitatie_id = p_licitatie_id"]], 'intrari_licitatie'],
    ['răspuns fără poarta licitației', [["  IF public.fn_ofertare_poate_cheltui(c.licitatie_id, v_uid) IS NOT TRUE THEN\n    RAISE EXCEPTION 'Graficul automat: la întrebări", "  IF false THEN\n    RAISE EXCEPTION 'Graficul automat: la întrebări"]], 'raspuns_poarta_si_tip'],
    ['reluare fără poarta', [["  IF public.fn_ofertare_poate_cheltui(c.licitatie_id, v_uid) IS NOT TRUE THEN\n    RAISE EXCEPTION 'Graficul automat: reluarea costă", "  IF false THEN\n    RAISE EXCEPTION 'Graficul automat: reluarea costă"]], 'reia'],
    ['reluare cu întrebări blocante deschise', [["  IF v_n > 0 THEN\n    RAISE EXCEPTION 'Graficul automat: mai sunt % întrebări blocante", "  IF false THEN\n    RAISE EXCEPTION 'Graficul automat: mai sunt % întrebări blocante"]], 'raspunsuri_ok'],
    ['garda pe grafic_versiuni fără service_role', [["  IF current_user IN ('anon', 'authenticated', 'service_role')", "  IF current_user IN ('anon', 'authenticated')"]], 'garda_versiuni_ai'],
    ['garda pe grafic_versiuni fără normalizare', [["lower(btrim(coalesce(NEW.mod, ''))) = 'ai'", "NEW.mod = 'ai'"]], 'garda_versiuni_ai'],
    ['scriere directă pentru authenticated', [["GRANT SELECT ON TABLE public.ofertare_grafic_coada, public.ofertare_grafic_intrebari TO authenticated;", "GRANT SELECT, UPDATE ON TABLE public.ofertare_grafic_coada, public.ofertare_grafic_intrebari TO authenticated;\nCREATE POLICY m_upd ON public.ofertare_grafic_coada FOR UPDATE TO authenticated USING (true);"],
      ["        v_asteptat := v_drept = 'SELECT' AND v_rol = ANY (string_to_array(r.cititori, ','));", "        v_asteptat := (v_drept = 'SELECT' AND v_rol = ANY (string_to_array(r.cititori, ','))) OR (v_drept = 'UPDATE' AND v_rol = 'authenticated' AND r.t <> 'ofertare_grafic_apeluri');"],
      ["IF (SELECT string_agg(c.relname || '.' || p.polname", "IF false AND (SELECT string_agg(c.relname || '.' || p.polname"]], 'scrieri_directe_refuzate'],
    ['întoarceri structurale fără limită', [["      IF v_intoarceri > 3 THEN\n        v_stare := 'asteapta_date';", "      IF false THEN\n        v_stare := 'asteapta_date';"]], 'intoarceri_structurale'],
    ['expirarea cu apel în zbor = reluare (fără cost necunoscut)', [["    IF v_n > 0 THEN\n      UPDATE public.ofertare_grafic_coada\n         SET stare = 'eroare', cost_usd = cost_usd + v_sum", "    IF false THEN\n      UPDATE public.ofertare_grafic_coada\n         SET stare = 'eroare', cost_usd = cost_usd + v_sum"]], 'expirare_cu_apel_in_zbor'],
    ['tipul rezultatului nepotrivit cu motorul', [["    IF (v_tip = 'calculat') <> ((v_ver #>> '{poarta,trece_verificarile}') = 'true') THEN", "    IF false THEN"]], 'versiune_calculata'],
  ]
  for (const [nume, inlocuiri, verificare] of M) {
    let text
    try { text = aplica(MIG, inlocuiri) } catch (e) { ok(false, `mutant „${nume}”: ${e.message}`); continue }
    const { db, eroare } = await bazaCuMigrare(text)
    if (!db) { ok(false, `mutant „${nume}”: INVALID — migrarea mutată nu se aplică (${(eroare || '').slice(0, 140)})`); continue }
    let v
    try { v = await scenariu(db) } catch (e) { ok(false, `mutant „${nume}”: scenariul a picat (${e.message.slice(0, 140)})`); await db.close(); continue }
    const r = v.get(verificare)
    ok(r && r.ok === false && !r.exceptie, `mutant „${nume}” prins de „${verificare}”` + (!r ? ' — verificare inexistentă' : r.exceptie ? ` — INVALID (excepție: ${r.detaliu.slice(0, 120)})` : r.ok ? ' — NEPRINS' : ''))
    await db.close()
  }
}

console.log(`\n${esec ? 'ESEC' : 'TOTUL OK'}: ${nrOk} verificări trecute, ${esec} picate`)
process.exitCode = esec ? 1 : 0
