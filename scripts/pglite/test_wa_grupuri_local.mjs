// Proba LOCALĂ a migrării 20270216a (WhatsApp: grupurile în colector + urmărirea din ERP prin rolul wa_cititor) pe PGlite 0.4.x (PostgreSQL 17) — NU atinge
//   nicio bază reală.
// Baza = starea livrată de 20270209a: scheletul ei (supabase/tests/20270209a_wa_continuitate_schelet.sql) + datele sintetice + migrarea 20270209a livrată ca
//   runnerul (plafonul extins 15000 + marcajele prologului + pasul „înainte” L15 v2 real, scripts/livrare_amprenta_gen.sh). Peste ea, 20270216a cu plafonul
//   standard 5000; revenirea cu 2000, fără amprenta globală. Rolul de livrare ca pe producție (L25): postgres NOSUPERUSER CREATEROLE, proprietarul obiectelor;
//   rolurile de server rulează ca la LOGIN (SET LOCAL SESSION AUTHORIZATION wa_colector / wa_cititor), conturile ca authenticated / anon cu JWT-ul pus ca PostgREST.
// 0. Forma: validatorul runnerului (5000 / 2000), LF fără BOM, IZO_PORTI, detectorul porților, LOCK-urile statice înaintea stării, corpurile înlocuite = cele din
//    20270209a cu EXACT înlocuirile declarate (migrarea) / octet cu octet (revenirea), DEPENDENTE / AMPRENTE pe text, blocurile VECINI / STRUCTURA identice.
// 1. Livrarea L15 v2: manifestul generat (ROLLBACK) = lista revizuită (--scrie-obiecte); livrarea aprobată + garda finală; amprentele și structura pe catalog
//    (--scrie-structura le scrie în .tmp/gen/structura.json pentru generator); poarta 0e = 0 rânduri.
// 2. Comportamentul (valorile așteptate scrise de mână): persoanele ca înainte; grupurile (forma, imuabilitatea, unicitatea); lista veche doar persoane, lista nouă
//    cu grupuri și secundele de la colectare; scrierea cu autor doar pe mesajele primite ale unui grup (lotul invalid = nimic scris); „diferite” pe autor;
//    trimiterea spre grup refuzată; rolul wa_cititor: doar cit_* (fereastra, paginarea, contextul), nimic pe tabele / srv_*; wa_colector fără cit_*.
// 3. Refuzurile migrării (nimic schimbat). 4. Revenirea: ciclu (starea 20270209a EXACT → reaplicare) + refuzurile (grup / autor salvat, derivă). 5. MUTANȚI.
// Rulare (din rădăcina repo-ului; cere bash + python3 în PATH): node scripts/pglite/test_wa_grupuri_local.mjs [--scrie-obiecte] [--scrie-structura]
//   (PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite 0.4.x>, implicit .tmp/pglite)
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, createHash, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : (existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT)
const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const TMP = mkdtempSync(join(tmpdir(), 'wa_grupuri_'))
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
const NUME = '20270216a_wa_grupuri', NUME_REV = NUME + '_ROLLBACK', NUME_09 = '20270209a_wa_continuitate'
const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`, F_OBIECTE = `supabase/tests/${NUME}.l15.obiecte.tsv`
const F_TEST = 'scripts/pglite/test_wa_grupuri_local.mjs', F_MIG_09 = `supabase/migrations/${NUME_09}.sql`, F_SCHELET_09 = 'supabase/tests/20270209a_wa_continuitate_schelet.sql'
const MIG = citeste(F_MIG), REV = citeste(F_REV), MIG_09 = citeste(F_MIG_09), SCHELET_09 = citeste(F_SCHELET_09)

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
const corpTxt = (t, antet) => { const i = t.indexOf(antet); if (i < 0) return null; const m = /AS (\$[A-Za-z_]*\$)/.exec(t.slice(i)); const a = i + m.index + m[0].length; return t.slice(a, t.indexOf(m[1] + ';', a)) }
const bloc = (t, n) => t.split(`-- >>> ${n}`).slice(1).map(b => b.slice(b.indexOf('\n') + 1, b.indexOf(`-- <<< ${n}`)))

// ── uneltele runnerului (aceleași funcții ca livrare_migrare.sh) ──
const gen = (...a) => execFileSync('bash', [join(ROOT, 'scripts/livrare_amprenta_gen.sh'), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const validator = (fisier, ...opt) => {
  try {
    const o = execFileSync('bash', ['-c', 'exec python3 "$@"', '_', join(ROOT, 'scripts/livrare_validator.py'), fisier, 'reg_0123456789abcdef', ...opt], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: true, out: o.trim() }
  } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } }
}
const PLAFON_STANDARD = Number(execFileSync('bash', ['-c', '. "$1"; printf %s "$AG_PLAFON_MS"', '_', join(ROOT, 'scripts/livrare_amprenta.sh')], { encoding: 'utf8' }))
const PLAFON_09 = 15000, PLAFON_REVENIRE = 2000
const garda = (n, plafon, final) => execFileSync('bash', ['-c', '. "$1"; lm_fin "$2" "$3" "$4" lock', '_', join(ROOT, 'scripts/livrare_mesaj.sh'), n, String(plafon), final], { encoding: 'utf8' })
const ziRelatii = fisier => { try { return { ok: true, out: execFileSync('bash', ['-c', '. "$1"; ag_zi_relatii "$2" - ""', '_', join(ROOT, 'scripts/livrare_amprenta.sh'), fisier], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() } } catch (e) { return { ok: false, out: String(e.stderr || e.message).trim() } } }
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
    return { ok: false, eroare: String(e.message) + (e.where ? ' @ ' + String(e.where).slice(0, 160) : ''), note }
  } finally { await db.exec('RESET transaction_timeout') }
}
const revino = (db, text = REV, o = {}) => livreaza(db, text, { nume: NUME_REV, plafon: PLAFON_REVENIRE, ag: false, ...o })

// ── baza: rolurile ca pe producție (tiparul scripts/pglite/test_wa_continuitate_local.mjs), scheletul 20270209a, datele sintetice ──
const ROLURI_PROD = `CREATE ROLE boot_tmp SUPERUSER; SET SESSION AUTHORIZATION boot_tmp; ALTER ROLE postgres RENAME TO supabase_admin;
CREATE ROLE postgres LOGIN NOSUPERUSER CREATEROLE CREATEDB INHERIT; SET SESSION AUTHORIZATION supabase_admin; DROP ROLE boot_tmp;
DO $x$ BEGIN EXECUTE format('ALTER DATABASE %I OWNER TO postgres', current_database()); END $x$;`
const SCHELET_POSTGRES = `DO $x$ DECLARE r record; BEGIN
  FOR r IN SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' LOOP EXECUTE format('ALTER TABLE public.%I OWNER TO postgres', r.relname); END LOOP;
END $x$;
ALTER SCHEMA supabase_migrations OWNER TO postgres; ALTER TABLE supabase_migrations.schema_migrations OWNER TO postgres;
GRANT USAGE ON SCHEMA auth TO postgres;
GRANT ALL ON TABLE auth.users TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
GRANT anon, authenticated, service_role TO postgres;`
const U = { OWNER: '00000000-0000-4000-8000-0000000216a1', NIMIC: '00000000-0000-4000-8000-0000000216a2' }
const DATE = `
INSERT INTO auth.users (id) VALUES ('${U.OWNER}'), ('${U.NIMIC}');
INSERT INTO public.profiles (id, name, role, is_owner) VALUES ('${U.OWNER}', 'OWNER', 'teren', true), ('${U.NIMIC}', 'NIMIC', 'teren', false);
INSERT INTO public.employees (name, department, active) VALUES ('ANGAJAT UNU', 'Executie', true), ('ANGAJAT DOI', 'Logistica', true);`
async function baza09({ cuMigrare09 = true } = {}) {
  const db = await PGlite.create()
  await db.exec(ROLURI_PROD); await db.exec(SCHELET_09); await db.exec(SCHELET_POSTGRES); await db.exec(DATE)
  await db.exec('SET SESSION AUTHORIZATION postgres')
  const r0 = (await db.query("SELECT current_user::text AS cu, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS s")).rows[0]
  if (r0.cu !== 'postgres' || r0.s !== false) throw new Error('rolul de livrare nu e postgres NOSUPERUSER: ' + JSON.stringify(r0))
  if (cuMigrare09) {
    const r = await livreaza(db, MIG_09, { nume: NUME_09, plafon: PLAFON_09 })
    if (!r.ok) throw new Error('20270209a nu se aplică pe baza de probă: ' + r.eroare)
  }
  return db
}
async function bazaCuMigrare(text = MIG) {
  const db = await baza09()
  const r = await livreaza(db, text)
  if (!r.ok) { await db.close(); return { db: null, eroare: r.eroare } }
  return { db }
}
const baza16 = async () => { const r = await bazaCuMigrare(); if (!r.db) throw new Error('20270216a nu se aplică pe baza de probă: ' + r.eroare); return r.db }

// ── rularea ca un rol: serverul ca la LOGIN (SET LOCAL SESSION AUTHORIZATION), conturile ca PostgREST (SET LOCAL ROLE + JWT pe ambele surse) ──
async function ca(db, rol, cont, sql, params = []) {
  const jwt = cont ? `SELECT set_config('request.jwt.claim.sub', '${U[cont]}', true); SELECT set_config('request.jwt.claims', '{"sub": "${U[cont]}", "role": "${rol}"}', true);` : ''
  const srvRol = rol === 'wa_colector' || rol === 'wa_cititor'
  await db.exec(`BEGIN; ${srvRol ? `SET LOCAL SESSION AUTHORIZATION ${rol}` : `SET LOCAL ROLE ${rol}`}; ${jwt}`)
  try {
    const id = (await db.query('SELECT current_user::text AS u, session_user::text AS s')).rows[0]
    if (id.u !== rol || (srvRol && id.s !== rol)) throw new Error('identitate greșită: ' + JSON.stringify(id))
    const r = await db.query(sql, params)
    await db.exec('COMMIT')
    return { rows: r.rows, c: r.rows[0]?.[Object.keys(r.rows[0] || {})[0]] }
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* închisă */ } return { code: e.code ?? 'JS', message: e.message } }
}
const srv = (db, sql, p) => ca(db, 'wa_colector', null, sql, p)
const cit = (db, sql, p) => ca(db, 'wa_cititor', null, sql, p)
const own = (db, sql, p, cont = 'OWNER') => ca(db, 'authenticated', cont, sql, p)
const caPostgres = async (db, sql) => { try { const r = await db.query(sql); return { ok: true, rows: r.rows } } catch (e) { return { code: e.code ?? 'JS', message: e.message } } }
// mai multe instrucțiuni ca postgres, într-o tranzacție (eroare = ROLLBACK)
const pgTx = async (db, sql) => { try { await db.exec(`BEGIN; ${sql}; COMMIT`); return { ok: true } } catch (e) { try { await db.exec('ROLLBACK') } catch { /* închisă */ } return { code: e.code ?? 'JS', message: e.message } } }
// PGlite are O SINGURĂ sesiune: apelurile ca(...) (BEGIN … COMMIT) se fac pe rând, niciodată în paralel
const peRand = async fns => { const out = []; for (const f of fns) out.push(await f()); return out }
const cod = r => r?.c?.cod ?? r?.code ?? (r?.c?.ok === true ? 'OK' : JSON.stringify(r).slice(0, 80))
const J = o => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`
const JID = '120363000000000001@g.us', JID2 = '40710000009-1600000000@g.us'
const HEX = n => (n.toString(16).toUpperCase() + 'A'.repeat(20)).slice(0, 20)
const mesaj = (n, extra = {}) => ({ cheie_sursa: HEX(1000 + n), directie: 'primit', ora_mesaj: `2026-12-10T08:${String(n % 60).padStart(2, '0')}:00+02:00`, tip: 'text', text: 'mesaj de proba ' + n, ...extra })
const scrie = (db, contact, lot) => srv(db, `SELECT wa.srv_mesaje_scrie(${contact}, 'asistent', ${J(lot)}) AS r`)

// contactele / firele sintetice (owner, prin RLS): o persoană (c1) și un grup (g1), fiecare cu un fir pe contul asistentului
async function fixturi(db) {
  const c1 = (await own(db, `INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa) VALUES (1, '+40 710 000 001', 'Contact  Unu') RETURNING id`)).c
  const g1 = (await own(db, `INSERT INTO public.wa_contacte (tip, grup_jid, eticheta_wa) VALUES ('grup', '  ${JID.toUpperCase()} ', '  Grup  de  proba - Lot1 ') RETURNING id`)).c
  const f1 = (await own(db, `INSERT INTO public.wa_fire (contact_id, cont, tema) VALUES (${c1}, 'asistent', 'Tema persoanei') RETURNING id`)).c
  const fg = (await own(db, `INSERT INTO public.wa_fire (contact_id, cont, tema) VALUES (${g1}, 'asistent', 'Grupul de proba') RETURNING id`)).c
  return { c1, g1, f1, fg }
}

// Scenariul comportamental: verificări NUMITE; proba reală le cere pe toate adevărate, fiecare mutant pe a LUI falsă (excepția nu e „prindere”)
async function scenariu(db) {
  const v = new Map()
  const pas = async (nume, fn) => {
    if (v.has(nume)) throw new Error('verificare dublă: ' + nume)
    try { const [cond, det] = await fn(); v.set(nume, { ok: !!cond, detaliu: det ?? '' }) } catch (e) { v.set(nume, { ok: false, exceptie: true, detaliu: 'EXCEPTIE ' + e.message }) }
  }
  const { c1, g1, fg } = await fixturi(db)
  const contact = async id => (await db.query('SELECT * FROM public.wa_contacte WHERE id = $1', [id])).rows[0]
  const nrMesaje = async () => Number((await db.query('SELECT count(*) AS n FROM public.wa_mesaje')).rows[0].n)
  // ═══ A. contactele: persoanele ca în 20270209a, grupurile cu forma lor ═══
  await pas('persoana_ca_inainte', async () => {
    const c = await contact(c1)
    const r = await own(db, `INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa) VALUES (2, '12345', 'Numar Rau')`)
    const r2 = await own(db, `INSERT INTO public.wa_contacte (numar, eticheta_wa) VALUES ('0710000002', 'Fara Angajat')`)
    return [c?.tip === 'persoana' && c?.numar === '40710000001' && c?.eticheta_wa === 'Contact Unu' && c?.grup_jid === null && r.code === '22023' && r2.code === '23514',
      JSON.stringify({ tip: c?.tip, numar: c?.numar, et: c?.eticheta_wa, r: cod(r), r2: cod(r2) })]
  })
  await pas('grup_forma', async () => {
    const g = await contact(g1)
    return [g?.tip === 'grup' && g?.grup_jid === JID && g?.eticheta_wa === 'Grup  de  proba - Lot1' && g?.numar === null && g?.employee_id === null && g?.creat_de === U.OWNER,
      JSON.stringify({ jid: g?.grup_jid, et: g?.eticheta_wa, numar: g?.numar })]
  })
  await pas('grup_refuzuri_forma', async () => {
    const r = await peRand([
      () => own(db, `INSERT INTO public.wa_contacte (tip, grup_jid, eticheta_wa, numar) VALUES ('grup', '${JID2}', 'G cu numar', '0710000003')`),
      () => own(db, `INSERT INTO public.wa_contacte (tip, eticheta_wa) VALUES ('grup', 'G fara jid')`),
      () => own(db, `INSERT INTO public.wa_contacte (tip, grup_jid, eticheta_wa) VALUES ('grup', '1203@g.us', 'G jid scurt')`),
      () => own(db, `INSERT INTO public.wa_contacte (tip, grup_jid, eticheta_wa) VALUES ('grup', '120363000000000002@c.us', 'G jid persoana')`),
      () => own(db, `INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa, grup_jid) VALUES (2, '0710000004', 'Persoana cu jid', '${JID2}')`),
      () => own(db, `INSERT INTO public.wa_contacte (tip, grup_jid, eticheta_wa) VALUES ('canal', '${JID2}', 'Alt tip')`),
      () => own(db, `INSERT INTO public.wa_contacte (tip, grup_jid, eticheta_wa, employee_id) VALUES ('grup', '${JID2}', 'G cu angajat', 2)`)])
    return [r.every(x => x.code === '22023'), r.map(cod).join(',')]
  })
  await pas('grup_jid_unic', async () => {
    const r = await own(db, `INSERT INTO public.wa_contacte (tip, grup_jid, eticheta_wa) VALUES ('grup', '${JID}', 'Alt titlu')`)
    return [r.code === '23505' && /wa_contacte_grup_jid_uq/.test(r.message), cod(r) + ' ' + (r.message ?? '')]
  })
  await pas('tip_si_jid_imuabile', async () => {
    const r1 = await own(db, `UPDATE public.wa_contacte SET tip = 'persoana', numar = '0710000005', employee_id = 2, grup_jid = NULL WHERE id = ${g1}`)
    const r2 = await own(db, `UPDATE public.wa_contacte SET grup_jid = '${JID2}' WHERE id = ${g1}`)
    const r3 = await own(db, `UPDATE public.wa_contacte SET eticheta_wa = 'Grup  redenumit ' WHERE id = ${g1} RETURNING eticheta_wa`)
    const r4 = await own(db, `UPDATE public.wa_contacte SET employee_id = 2 WHERE id = ${c1}`)
    return [r1.code === '23514' && r2.code === '23514' && r3.c === 'Grup  redenumit' && r4.code === '23514', [r1, r2, r3, r4].map(x => x.c ?? cod(x)).join(',')]
  })
  await own(db, `UPDATE public.wa_contacte SET eticheta_wa = 'Grup  de  proba - Lot1' WHERE id = ${g1}`)
  // ═══ B. listele colectorului ═══
  await pas('lista_veche_doar_persoane', async () => {
    const r = await srv(db, `SELECT coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) AS r FROM wa.srv_lista_alba() l`)
    return [Array.isArray(r.c) && r.c.length === 1 && Number(r.c[0].contact_id) === c1 && r.c[0].numar === '40710000001', JSON.stringify(r.c ?? r).slice(0, 200)]
  })
  await pas('lista_noua_grupuri_intai', async () => {
    const r = await srv(db, `SELECT coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) AS r FROM wa.srv_lista_colectare() l`)
    const l = r.c || []
    return [l.length === 2 && Number(l[0].contact_id) === g1 && l[0].tip === 'grup' && l[0].grup_jid === JID && l[0].numar === null && l[0].eticheta_wa === 'Grup  de  proba - Lot1'
      && l[0].secunde_de_la_colectare === null && Number(l[1].contact_id) === c1 && l[1].tip === 'persoana' && l[1].grup_jid === null, JSON.stringify(l).slice(0, 300)]
  })
  await pas('lista_noua_secunde', async () => {
    const s = await srv(db, `SELECT wa.srv_colectare_stare(${c1}, 'asistent', NULL, true, false, 'proba') AS r`)
    // ultima colectare mutată cu 30 de minute în urmă (ca postgres; garda pune now() la orice scriere, deci se mută cu garda oprită în aceeași tranzacție)
    const m = await pgTx(db, `ALTER TABLE public.wa_colectari DISABLE TRIGGER trg_wa_colectari_garda; UPDATE public.wa_colectari SET ultima_colectare_la = now() - interval '30 minutes' WHERE contact_id = ${c1}; ALTER TABLE public.wa_colectari ENABLE TRIGGER trg_wa_colectari_garda`)
    if (s.c?.ok !== true || !m.ok) throw new Error('pregătirea: ' + JSON.stringify([s.c ?? s, m]))
    const r = await srv(db, `SELECT coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) AS r FROM wa.srv_lista_colectare() l`)
    const p = (r.c || []).find(x => Number(x.contact_id) === c1)
    return [p && Number(p.secunde_de_la_colectare) >= 1799 && Number(p.secunde_de_la_colectare) <= 1810, JSON.stringify(p)]
  })
  await pas('lista_colector_doar_executie', async () => {
    const r = await own(db, `SELECT count(*) FROM wa.srv_lista_colectare()`)
    const r2 = await cit(db, `SELECT count(*) FROM wa.srv_lista_colectare()`)
    return [r.code === '42501' && r2.code === '42501', cod(r) + ',' + cod(r2)]
  })
  // ═══ C. scrierea cu autor ═══
  await pas('grup_cu_autor', async () => {
    const lot = [mesaj(1, { autor_nume: '  Ion  Popescu ', autor_numar: '40710000011' }), mesaj(2, { autor_numar: '40710000012' }), mesaj(3, { directie: 'trimis' }), mesaj(4)]
    const r = await scrie(db, g1, lot)
    const m = (await db.query(`SELECT cheie_sursa, autor_nume, autor_numar, directie FROM public.wa_mesaje WHERE contact_id = ${g1} ORDER BY cheie_sursa`)).rows
    return [r.c?.ok === true && r.c.inserate === 4 && m.length === 4 && m[0].autor_nume === 'Ion  Popescu' && m[0].autor_numar === '40710000011' && m[1].autor_nume === null
      && m[1].autor_numar === '40710000012' && m[2].autor_nume === null && m[3].autor_numar === null, JSON.stringify({ r: r.c ?? cod(r), m })]
  })
  await pas('autor_refuzat_pe_persoana', async () => {
    const n0 = await nrMesaje()
    const r = await scrie(db, c1, [mesaj(10), mesaj(11, { autor_nume: 'Cineva' })])
    return [r.c?.ok === false && r.c?.cod === 'MESAJ_INVALID' && r.c?.pozitie === 2 && await nrMesaje() === n0, JSON.stringify(r.c ?? cod(r))]
  })
  await pas('autor_refuzat_pe_trimis', async () => {
    const n0 = await nrMesaje()
    const r = await scrie(db, g1, [mesaj(12, { directie: 'trimis', autor_nume: 'Eu' })])
    return [r.c?.ok === false && r.c?.cod === 'MESAJ_INVALID' && await nrMesaje() === n0, JSON.stringify(r.c ?? cod(r))]
  })
  await pas('autor_forma_refuzata', async () => {
    const n0 = await nrMesaje()
    const r = await peRand([
      () => scrie(db, g1, [mesaj(13, { autor_numar: '0712345678' })]),
      () => scrie(db, g1, [mesaj(14, { autor_nume: 'x'.repeat(101) })]),
      () => scrie(db, g1, [mesaj(15, { autor_nume: 'a' + String.fromCharCode(7) + 'b' })]),
      () => scrie(db, g1, [mesaj(16, { autor_nume: 7 })]),
      () => scrie(db, g1, [mesaj(17, { autor_numar: 40710000011 })])])
    return [r.every(x => x.c?.ok === false && x.c?.cod === 'MESAJ_INVALID') && await nrMesaje() === n0, r.map(x => x.c?.cod ?? cod(x)).join(',')]
  })
  await pas('autor_100_acceptat', async () => {
    const r = await scrie(db, g1, [mesaj(18, { autor_nume: 'y'.repeat(100), autor_numar: null }), mesaj(19, { autor_nume: null })])
    return [r.c?.ok === true && r.c.inserate === 2, JSON.stringify(r.c ?? cod(r))]
  })
  await pas('diferite_pe_autor', async () => {
    const r = await scrie(db, g1, [mesaj(1, { autor_nume: 'Alt Autor', autor_numar: '40710000011' }), mesaj(2, { autor_numar: '40710000012' })])
    const a = (await db.query(`SELECT autor_nume FROM public.wa_mesaje WHERE cheie_sursa = '${HEX(1001)}'`)).rows[0]?.autor_nume
    return [r.c?.ok === true && r.c.inserate === 0 && r.c.existente === 2 && JSON.stringify(r.c.diferite) === JSON.stringify([HEX(1001)]) && a === 'Ion  Popescu', JSON.stringify(r.c ?? cod(r))]
  })
  await pas('autor_imuabil', async () => {
    const id = (await db.query(`SELECT id FROM public.wa_mesaje WHERE cheie_sursa = '${HEX(1001)}'`)).rows[0].id
    const r = await pgTx(db, `SELECT set_config('wa.op', 'prelucrare', true); UPDATE public.wa_mesaje SET autor_nume = 'Altcineva' WHERE id = ${id}`)
    const p = await own(db, `SELECT public.wa_owner_mesaj_prelucrat(${id}, ${fg}) AS r`)
    const dupa = (await db.query(`SELECT autor_nume, prelucrat_la IS NOT NULL AS p, fir_id FROM public.wa_mesaje WHERE id = ${id}`)).rows[0]
    return [r.code === '23514' && /autorul mesajului e imuabil/.test(r.message) && p.c?.ok === true && dupa.autor_nume === 'Ion  Popescu' && dupa.p && Number(dupa.fir_id) === fg,
      JSON.stringify({ r: cod(r), p: p.c ?? cod(p), dupa })]
  })
  await pas('autor_direct_refuzat', async () => {
    const r = await pgTx(db, `SELECT set_config('wa.op', 'colectare', true); INSERT INTO public.wa_mesaje (contact_id, cont, directie, ora_mesaj, cheie_sursa, colectat_de, autor_nume) VALUES (${c1}, 'asistent', 'primit', now(), 'ABCDEF0123456789', 'colector', 'X')`)
    const r2 = await pgTx(db, `SELECT set_config('wa.op', 'trimitere', true); INSERT INTO public.wa_mesaje (contact_id, cont, directie, ora_mesaj, cheie_sursa, colectat_de, autor_nume) VALUES (${g1}, 'asistent', 'trimis', now(), 'ABCDEF0123456780', 'trimitere', 'X')`)
    return [r.code === '23514' && r2.code === '23514' && /doar pe mesajele primite ale unui grup/.test(r.message + r2.message), cod(r) + ',' + cod(r2)]
  })
  await pas('trimitere_spre_grup_refuzata', async () => {
    const r = await srv(db, `SELECT wa.srv_trimitere_pune('${randomUUID()}', 'asistent', ${g1}, NULL, 'salut grup') AS r`)
    const r2 = await srv(db, `SELECT wa.srv_trimitere_pune('${randomUUID()}', 'asistent', ${c1}, NULL, 'salut') AS r`)
    const r3 = await own(db, `SELECT public.wa_owner_trimitere_pune('${randomUUID()}', 'asistent', ${g1}, NULL, 'salut grup') AS r`)
    return [r.code === '23514' && /doar spre persoane/.test(r.message) && r2.c?.ok === true && r3.code === '23514', [cod(r), cod(r2), cod(r3)].join(',')]
  })
  // ═══ D. urmărirea: rolul wa_cititor ═══
  await pas('cititor_mesaje_noi', async () => {
    const r = await cit(db, `SELECT wa.cit_mesaje_noi(now() - interval '1 hour', 0, 500) AS r`)
    const m = r.c?.mesaje || []
    const g = m.find(x => x.cheie_sursa === undefined && x.autor_nume === 'Ion  Popescu')
    return [r.c?.ok === true && r.c.mai_multe === false && m.length === 5 && m.every(x => x.tip_contact === 'grup' && Number(x.contact_id) === g1) && !!g && g.eticheta_wa === 'Grup  de  proba - Lot1'
      && g.autor_numar === '40710000011' && g.text === 'mesaj de proba 1' && m.every((x, i) => i === 0 || Number(x.id) > Number(m[i - 1].id)) && !m.some(x => x.text === 'mesaj de proba 3'),
      JSON.stringify(r.c ?? cod(r)).slice(0, 300)]
  })
  await pas('cititor_paginare', async () => {
    const p1 = await cit(db, `SELECT wa.cit_mesaje_noi(now() - interval '1 hour', 0, 2) AS r`)
    const u = Number(p1.c?.mesaje?.[1]?.id)
    const p2 = await cit(db, `SELECT wa.cit_mesaje_noi(now() - interval '1 hour', ${u}, 500) AS r`)
    const p3 = await cit(db, `SELECT wa.cit_mesaje_noi(now() + interval '1 minute', 0, 500) AS r`)
    return [p1.c?.numar === 2 && p1.c?.mai_multe === true && p2.c?.numar === 3 && p2.c?.mai_multe === false && p3.c?.numar === 0 && p3.c?.mai_multe === false,
      JSON.stringify({ p1: p1.c?.numar, m1: p1.c?.mai_multe, p2: p2.c?.numar, p3: p3.c?.numar })]
  })
  await pas('cititor_refuzuri_cerere', async () => {
    const r = await peRand([
      () => cit(db, `SELECT wa.cit_mesaje_noi(now() - interval '49 hours', 0, 10) AS r`), () => cit(db, `SELECT wa.cit_mesaje_noi(NULL, 0, 10) AS r`),
      () => cit(db, `SELECT wa.cit_mesaje_noi(now(), -1, 10) AS r`), () => cit(db, `SELECT wa.cit_mesaje_noi(now(), 0, 501) AS r`), () => cit(db, `SELECT wa.cit_mesaje_noi(now(), 0, 0) AS r`),
      () => cit(db, `SELECT wa.cit_mesaje_noi(now() + interval '10 minutes', 0, 10) AS r`),
      () => cit(db, `SELECT wa.cit_context(${g1}, 'altul', 4) AS r`), () => cit(db, `SELECT wa.cit_context(${g1}, 'asistent', 11) AS r`)])
    return [r.every(x => x.c?.ok === false && x.c?.cod === 'CERERE_INVALIDA'), r.map(x => x.c?.cod ?? cod(x)).join(',')]
  })
  await pas('cititor_context', async () => {
    const r = await cit(db, `SELECT wa.cit_context(${g1}, 'asistent', 3) AS r`)
    const m = r.c?.mesaje || []
    const lung = await scrie(db, g1, [mesaj(40, { text: 'z'.repeat(400), ora_mesaj: '2026-12-10T09:59:00+02:00' })])
    const r2 = await cit(db, `SELECT wa.cit_context(${g1}, 'asistent', 1) AS r`)
    return [r.c?.ok === true && m.length === 3 && m.every((x, i) => i === 0 || x.ora_mesaj >= m[i - 1].ora_mesaj) && m.some(x => x.directie === 'trimis') === false
      && lung.c?.ok === true && r2.c?.mesaje?.[0]?.text?.length === 300, JSON.stringify(m.map(x => [x.directie, x.ora_mesaj])) + ' ' + r2.c?.mesaje?.[0]?.text?.length]
  })
  await pas('cititor_fara_tabele_si_srv', async () => {
    const r = await peRand([() => cit(db, 'SELECT count(*) FROM public.wa_mesaje'), () => cit(db, 'SELECT count(*) FROM public.wa_contacte'), () => cit(db, 'SELECT count(*) FROM public.v_wa_fire_rezumat'),
      () => cit(db, `SELECT wa.srv_mesaje_scrie(${g1}, 'asistent', '[]'::jsonb)`), () => cit(db, 'SELECT count(*) FROM wa.srv_lista_alba()'), () => cit(db, `SELECT wa.srv_lacate_expirate(NULL)`)])
    return [r.every(x => x.code === '42501'), r.map(cod).join(',')]
  })
  await pas('cit_doar_cititor', async () => {
    const r = await peRand([() => srv(db, `SELECT wa.cit_mesaje_noi(now(), 0, 1)`), () => srv(db, `SELECT wa.cit_context(${g1}, 'asistent', 1)`),
      () => own(db, `SELECT wa.cit_mesaje_noi(now(), 0, 1)`), () => ca(db, 'anon', null, `SELECT wa.cit_mesaje_noi(now(), 0, 1)`), () => ca(db, 'service_role', null, `SELECT wa.cit_context(1, 'asistent', 1)`)])
    return [r.every(x => x.code === '42501'), r.map(cod).join(',')]
  })
  await pas('owner_vede_autorul', async () => {
    const r = await own(db, `SELECT count(*)::int AS n FROM public.wa_mesaje WHERE autor_nume IS NOT NULL`)
    const r2 = await own(db, `SELECT count(*)::int AS n FROM public.wa_mesaje`, [], 'NIMIC')
    const r3 = await own(db, `SELECT count(*)::int AS n FROM public.wa_contacte WHERE tip = 'grup'`)
    return [r.c === 2 && r2.c === 0 && r3.c === 1, JSON.stringify([r.c ?? cod(r), r2.c ?? cod(r2), r3.c ?? cod(r3)])]
  })
  // ═══ E. retenția (90 de zile; Jakarinos #1357 r1 P2, varianta B): golește textul ȘI autorul în același UPDATE; altă schimbare a autorului = refuz ═══
  const legat = Number((await db.query(`SELECT id FROM public.wa_mesaje WHERE cheie_sursa = '${HEX(1001)}'`)).rows[0]?.id)    // legat de firul (deschis) al grupului
  const randLegat = async () => (await db.query(`SELECT autor_nume, autor_numar, sters_la, text FROM public.wa_mesaje WHERE id = ${legat}`)).rows[0]
  await pas('retentie_goleste_autorul', async () => {
    const inainte = (await db.query(`SELECT count(*)::int AS n FROM public.wa_mesaje WHERE fir_id IS NULL AND (autor_nume IS NOT NULL OR autor_numar IS NOT NULL)`)).rows[0].n
    const r = await srv(db, `SELECT wa.srv_curatare_retentie(now() + interval '91 days') AS r`)
    const s = (await db.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE autor_nume IS NOT NULL OR autor_numar IS NOT NULL OR text IS NOT NULL)::int AS cu,
                                      count(*) FILTER (WHERE contact_id = ${g1})::int AS g FROM public.wa_mesaje WHERE sters_la IS NOT NULL`)).rows[0]
    const l = await randLegat()
    // ștersele (fără fir, 90 de zile) = fără text și fără autor; mesajul legat de un fir deschis rămâne neatins, cu autorul lui
    return [r.c?.ok === true && inainte === 2 && s.g >= inainte && s.cu === 0 && l?.autor_nume === 'Ion  Popescu' && l?.autor_numar === '40710000011' && l?.sters_la === null
      && l?.text === 'mesaj de proba 1', JSON.stringify({ r: r.c ?? cod(r), inainte, s, l })]
  })
  await pas('retentie_doar_golire', async () => {
    const r = await pgTx(db, `SELECT set_config('wa.op', 'retentie', true); UPDATE public.wa_mesaje SET text = NULL, atasament_ref = NULL, sters_la = now(), autor_nume = 'Altcineva' WHERE id = ${legat}`)
    const r2 = await pgTx(db, `SELECT set_config('wa.op', 'retentie', true); UPDATE public.wa_mesaje SET text = NULL, atasament_ref = NULL, sters_la = now(), autor_numar = '40710000099' WHERE id = ${legat}`)
    const sters = Number((await db.query(`SELECT id FROM public.wa_mesaje WHERE sters_la IS NOT NULL AND contact_id = ${g1} ORDER BY id LIMIT 1`)).rows[0]?.id)
    const r3 = await pgTx(db, `SELECT set_config('wa.op', 'prelucrare', true); UPDATE public.wa_mesaje SET autor_nume = 'Revine' WHERE id = ${sters}`)
    const l = await randLegat()
    return [r.code === '23514' && /retentia doar il goleste/.test(r.message) && r2.code === '23514' && /retentia doar il goleste/.test(r2.message)
      && r3.code === '23514' && /autorul mesajului e imuabil$/.test(r3.message) && l?.autor_nume === 'Ion  Popescu' && l?.sters_la === null,
      JSON.stringify({ r: [cod(r), r.message], r2: cod(r2), r3: [cod(r3), r3.message], l })]
  })
  await pas('check_sters_fara_autor', async () => {
    // garda grupurilor oprită (doar în această tranzacție, anulată): constrângerea singură refuză un rând șters cu autor
    const r = await pgTx(db, `ALTER TABLE public.wa_mesaje DISABLE TRIGGER trg_wa_mesaje_grup; SELECT set_config('wa.op', 'retentie', true); UPDATE public.wa_mesaje SET text = NULL, atasament_ref = NULL, sters_la = now() WHERE id = ${legat}`)
    const l = await randLegat()
    const tg = (await db.query(`SELECT tgenabled::text AS e FROM pg_trigger WHERE tgname = 'trg_wa_mesaje_grup'`)).rows[0]?.e
    return [r.code === '23514' && /wa_mesaje_autor_sters_ck/.test(r.message) && l?.sters_la === null && l?.autor_nume === 'Ion  Popescu' && tg === 'O', JSON.stringify({ r: [cod(r), r.message], l, tg })]
  })
  return v
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// starea obiectelor (pentru „nimic schimbat” / „starea 20270209a EXACT” după revenire): relații, coloane, constrângeri, indexuri, funcții (corp, DEFINER,
// cale, proprietar, drepturi, comentariu), trigger-e, politici, drepturi, rolurile wa, schema wa, vederea, datele tabelelor wa_*
const Q_STARE = `SELECT
  (SELECT string_agg(c.relname || ':' || c.relkind::text, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace) AS relatii,
  (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || md5(pg_get_functiondef(p.oid)) || ':' || p.prosecdef::text || ':' || coalesce(array_to_string(p.proconfig, ';'), '-')
                     || ':' || pg_get_userbyid(p.proowner) || ':' || coalesce(p.proacl::text, '-') || ':' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.oid::regprocedure::text)
     FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace, to_regnamespace('wa'))) AS functii,
  (SELECT string_agg(c.relname || '.' || t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), ',' ORDER BY c.relname, t.tgname) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal) AS triggere,
  (SELECT string_agg(c.relname || '.' || p.polname || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), ',' ORDER BY c.relname, p.polname) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid) AS politici,
  (SELECT string_agg(c.relname || '=' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.relname) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'S')) AS acl,
  (SELECT string_agg(c.relname || '.' || k.conname || ':' || pg_get_constraintdef(k.oid) || ':' || k.convalidated::text, ',' ORDER BY c.relname, k.conname) FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE c.relnamespace = 'public'::regnamespace) AS constrangeri,
  (SELECT string_agg(c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(col_description(c.oid, a.attnum), '-'), ',' ORDER BY c.relname, a.attnum)
     FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v') AND a.attnum > 0 AND NOT a.attisdropped) AS coloane,
  (SELECT string_agg(i.indexname || ':' || i.indexdef, ',' ORDER BY i.indexname) FROM pg_indexes i WHERE i.schemaname = 'public') AS indexuri,
  (SELECT string_agg(r.rolname || ':' || r.rolcanlogin::text || r.rolinherit::text || r.rolbypassrls::text || r.rolconnlimit || ':' || coalesce(array_to_string(r.rolconfig, ';'), '-'), ';' ORDER BY r.rolname) FROM pg_roles r WHERE r.rolname LIKE 'wa\\_%') AS roluri,
  (SELECT string_agg(m.roleid::regrole::text || '<-' || m.member::regrole::text, ',' ORDER BY 1) FROM pg_auth_members m WHERE m.roleid::regrole::text LIKE 'wa\\_%' OR m.member::regrole::text LIKE 'wa\\_%') AS membri,
  (SELECT n.nspname || ':' || pg_get_userbyid(n.nspowner) || ':' || coalesce(n.nspacl::text, '-') FROM pg_namespace n WHERE n.nspname = 'wa') AS schema_wa,
  (SELECT md5(pg_get_viewdef('public.v_wa_fire_rezumat'::regclass))) AS vedere,
  (SELECT md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.wa_contacte x) AS d_contacte,
  (SELECT md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.wa_mesaje x) AS d_mesaje,
  (SELECT md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.wa_fire x) AS d_fire,
  (SELECT md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.id), '')) FROM public.wa_trimiteri x) AS d_trimiteri,
  (SELECT md5(coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY x.contact_id, x.cont), '')) FROM public.wa_colectari x) AS d_colectari`
const stare = async db => JSON.stringify((await db.query(Q_STARE)).rows[0])
const dif = (x, y) => { const X = JSON.parse(x), Y = JSON.parse(y); return Object.keys({ ...X, ...Y }).filter(k => X[k] !== Y[k]).join(', ') || '-' }
const CONTROL_0E = citeste('scripts/control_0e.sql')
const poarta0e = async db => (await db.query(CONTROL_0E.replace(/;\s*$/, ''))).rows
const Q_AMPRENTE = `SELECT p.oid::regprocedure::text AS f, md5(replace(p.prosrc, chr(13), '')) AS corp FROM pg_proc p
  WHERE p.oid IN (to_regprocedure('public.wa_contacte_garda()'), to_regprocedure('public.wa_grupuri_garda()'), to_regprocedure('wa.srv_mesaje_scrie(bigint,text,jsonb)'),
                  to_regprocedure('wa.srv_lista_alba()'), to_regprocedure('wa.srv_lista_colectare()'), to_regprocedure('wa.cit_mesaje_noi(timestamptz,bigint,integer)'),
                  to_regprocedure('wa.cit_context(bigint,text,integer)'))`
const amprenteCatalog = async db => Object.fromEntries((await db.query(Q_AMPRENTE)).rows.map(r => [r.f, r.corp]))
const STRUCTURA_SQL = (bloc(MIG, 'STRUCTURA 20270216a')[0] || '').replace(/\n *$/, '')
const structura = async db => (await db.query(STRUCTURA_SQL.trim() + ' AS s')).rows[0].s

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('0. forma: validatorul runnerului, fișierele, LOCK-urile statice, corpurile față de 20270209a, amprentele, blocurile')
// înlocuirile DECLARATE ale corpurilor din 20270209a (scrise aici independent de generator; orice altă diferență pică)
const INL = {
  'wa.srv_mesaje_scrie': [
    ['m record; i integer := 0;\nBEGIN', 'm record; i integer := 0;\n  v_grup boolean; v_an text; v_anr text;\nBEGIN'],
    ["    RETURN wa.refuz_json('CONTACT_INVALID', 'contactul nu exista sau nu e activ');\n  END IF;\n  -- validarea formei pe TOT lotul",
      "    RETURN wa.refuz_json('CONTACT_INVALID', 'contactul nu exista sau nu e activ');\n  END IF;\n  -- 20270216a: tipul contactului, citit pe randul deja tinut FOR NO KEY UPDATE (autorul e permis doar pe mesajele primite ale unui grup)\n  v_grup := (SELECT c.tip = 'grup' FROM public.wa_contacte c WHERE c.id = p_contact_id);\n  -- validarea formei pe TOT lotul"],
    ["OR coalesce(e ->> 'atasament_ref', '') ~ '[[:cntrl:]]') IS NOT FALSE THEN",
      "OR coalesce(e ->> 'atasament_ref', '') ~ '[[:cntrl:]]'\n       -- 20270216a: autorul (numele afisat / numarul) doar pe mesajele PRIMITE ale unui GRUP; forma = cea a coloanelor\n"
      + "       OR (e ? 'autor_nume' AND jsonb_typeof(e -> 'autor_nume') NOT IN ('string', 'null')) OR (e ? 'autor_numar' AND jsonb_typeof(e -> 'autor_numar') NOT IN ('string', 'null'))\n"
      + "       OR length(btrim(coalesce(e ->> 'autor_nume', ''))) > 100 OR coalesce(e ->> 'autor_nume', '') ~ '[[:cntrl:]]' OR coalesce(e ->> 'autor_numar', '') !~ '^([1-9][0-9]{7,14})?$'\n"
      + "       OR ((nullif(btrim(coalesce(e ->> 'autor_nume', '')), '') IS NOT NULL OR nullif(e ->> 'autor_numar', '') IS NOT NULL)\n"
      + "           AND (v_grup IS NOT TRUE OR (e ->> 'directie') <> 'primit'))) IS NOT FALSE THEN"],
    ["    v_ora := (e ->> 'ora_mesaj')::timestamptz;\n    INSERT INTO public.wa_mesaje (contact_id, cont, directie, tip, ora_mesaj, text, atasament_ref, cheie_sursa, colectat_de)\n    VALUES (p_contact_id, p_cont, v_dir, v_tip, v_ora, v_text, v_at, v_cheie, 'colector')",
      "    v_ora := (e ->> 'ora_mesaj')::timestamptz; v_an := nullif(btrim(coalesce(e ->> 'autor_nume', '')), ''); v_anr := nullif(e ->> 'autor_numar', '');\n    INSERT INTO public.wa_mesaje (contact_id, cont, directie, tip, ora_mesaj, text, atasament_ref, cheie_sursa, colectat_de, autor_nume, autor_numar)\n    VALUES (p_contact_id, p_cont, v_dir, v_tip, v_ora, v_text, v_at, v_cheie, 'colector', v_an, v_anr)"],
    ['SELECT x.contact_id, x.directie, x.tip, x.ora_mesaj, x.text, x.atasament_ref, x.sters_la INTO m', 'SELECT x.contact_id, x.directie, x.tip, x.ora_mesaj, x.text, x.atasament_ref, x.sters_la, x.autor_nume, x.autor_numar INTO m'],
    ['OR m.tip <> v_tip OR m.ora_mesaj <> v_ora) THEN', 'OR m.tip <> v_tip OR m.ora_mesaj <> v_ora\n         OR m.autor_nume IS DISTINCT FROM v_an OR m.autor_numar IS DISTINCT FROM v_anr) THEN'],
  ],
  'wa.srv_lista_alba': [["    JOIN public.wa_contacte c ON c.id = f.contact_id AND c.activ\n", "    JOIN public.wa_contacte c ON c.id = f.contact_id AND c.activ AND c.tip = 'persoana'\n"]],
}
const LOCK_MIG = ['LOCK TABLE public.wa_contacte IN ACCESS EXCLUSIVE MODE NOWAIT;', 'LOCK TABLE public.wa_trimiteri IN SHARE ROW EXCLUSIVE MODE NOWAIT;', 'LOCK TABLE public.wa_mesaje IN ACCESS EXCLUSIVE MODE NOWAIT;']
const formaLock = t => {
  const l = t.split('\n').filter(x => /^\s*LOCK /.test(x))
  const primaSchimbare = Math.min(...['\nALTER TABLE ', '\nCREATE ', '\nDROP '].map(s => t.indexOf(s)).filter(i => i >= 0))
  return JSON.stringify(l) === JSON.stringify(LOCK_MIG) && t.indexOf(l[0]) > t.indexOf('\nEND $pre$;') && t.indexOf(l[2]) < t.indexOf('\nDO $stare$')
    && t.indexOf('\nEND $stare$;') < primaSchimbare
}
{
  const vm = validator(join(ROOT, F_MIG), '--plafon-tranzactie-ms', String(PLAFON_STANDARD))
  ok(PLAFON_STANDARD === 5000 && vm.ok && /^OK \d+ /.test(vm.out), `migrarea trece validatorul cu ${PLAFON_STANDARD} (standard): ${vm.out}`)
  const vr = validator(join(ROOT, F_REV), '--plafon-tranzactie-ms', String(PLAFON_REVENIRE))
  ok(vr.ok && /^OK \d+ /.test(vr.out), 'revenirea trece validatorul cu 2000: ' + vr.out)
  const vf = validator(join(ROOT, F_MIG), '--fara-plafon')
  ok(!vf.ok && /PLAFON_LIPSA/.test(vf.out), 'migrarea fără plafon = refuz PLAFON_LIPSA')
  for (const f of [F_MIG, F_REV, F_OBIECTE, F_TEST].filter(f => existsSync(join(ROOT, f)))) {
    const b = readFileSync(join(ROOT, f))
    ok(!b.includes(13) && !(b[0] === 0xef && b[1] === 0xbb) && ![...b].some(x => x < 32 && x !== 10 && !(x === 9 && f.endsWith('.tsv'))), `${f}: LF, fără BOM, fără caractere de control (tab doar în .tsv)`)
  }
  let det
  try { det = { ok: true, out: execFileSync('node', [join(ROOT, 'scripts/izometrie/porti_regula.mjs')], { encoding: 'utf8', cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }) } }
  catch (e) { det = { ok: false, out: String(e.stdout || '') + String(e.stderr || e.message) } }
  ok(det.ok, 'detectorul porților Izometrie trece pe tot depozitul: ' + det.out.trim().split('\n').slice(-1)[0].slice(0, 160))
  ok(/^-- IZO_PORTI: neatins — .{10,}$/m.test(MIG) && /^-- IZO_PORTI: neatins — .{10,}$/m.test(REV) && !/GRANT[^;]*ON SCHEMA public/i.test(MIG), 'migrarea și revenirea declară „IZO_PORTI: neatins”; niciun drept pe schema public')
  ok(/^-- Version 20270216120000\. NEAPLICAT\./.test(MIG) && /--versiune 20270216120001 /.test(REV) && /NEAPLICAT/.test(REV.split('\n')[0]), 'antetul: Version 20270216120000 / revenirea 20270216120001, NEAPLICAT')
  ok(formaLock(MIG), 'migrarea: cele 3 LOCK-uri statice NOWAIT (contacte, trimiteri, mesaje), coloana 0, după $pre$, ÎNAINTEA stării și a oricărei schimbări')
  ok(formaLock(REV), 'revenirea: aceleași 3 LOCK-uri statice, ÎNAINTEA verificărilor de stare și a schimbărilor')
  const z = [F_MIG, F_REV].map(f => ziRelatii(join(ROOT, f)))
  ok(z.every(x => x.ok) && z.every(x => x.out.split('\n').sort().join(',') === 'public.wa_contacte,public.wa_mesaje,public.wa_trimiteri'),
    `verificarea de zi a runnerului citește setul din text: ${z.map(x => x.out.replace(/\n/g, ', ')).join(' / ')}`)
  // corpurile: migrarea = 20270209a + EXACT înlocuirile declarate; revenirea = 20270209a octet cu octet
  for (const [f, inl] of Object.entries(INL)) {
    const c09 = corpTxt(MIG_09, `CREATE FUNCTION ${f}(`), cMig = corpTxt(MIG, `CREATE OR REPLACE FUNCTION ${f}(`), cRev = corpTxt(REV, `CREATE OR REPLACE FUNCTION ${f}(`)
    let asteptat = null; try { asteptat = aplica(c09, inl) } catch (e) { asteptat = 'EROARE ' + e.message }
    ok(cMig === asteptat && MIG.split(`CREATE OR REPLACE FUNCTION ${f}(`).length === 2, `migrarea: ${f} = corpul 20270209a cu ${inl.length} înlocuiri declarate`)
    ok(cRev === c09 && REV.split(`CREATE OR REPLACE FUNCTION ${f}(`).length === 2, `revenirea: ${f} = corpul 20270209a octet cu octet`)
  }
  const g09 = corpTxt(MIG_09, 'CREATE FUNCTION public.wa_contacte_garda('), gRev = corpTxt(REV, 'CREATE OR REPLACE FUNCTION public.wa_contacte_garda(')
  ok(gRev === g09, 'revenirea: public.wa_contacte_garda = corpul 20270209a octet cu octet')
  // antetele CREATE OR REPLACE = antetele din 20270209a (semnătura, tipul întors, limbajul, DEFINER, calea)
  const antet = (t, a) => { const i = t.indexOf(a); return i < 0 ? null : t.slice(i + a.length, t.indexOf('AS $f$', i)) }
  ok(['public.wa_contacte_garda(', 'wa.srv_mesaje_scrie(', 'wa.srv_lista_alba('].every(f => antet(MIG, 'CREATE OR REPLACE FUNCTION ' + f) === antet(MIG_09, 'CREATE FUNCTION ' + f)
    && antet(REV, 'CREATE OR REPLACE FUNCTION ' + f) === antet(MIG_09, 'CREATE FUNCTION ' + f)), 'antetele celor 3 funcții înlocuite = cele din 20270209a (migrare și revenire)')
  // amprentele pe TEXT
  const lin = b => [...(b || '').matchAll(/\('((?:public|wa)\.[^']+)', '[a-z_]+', '[a-z_]+', '([0-9a-f]{32})'/g)].map(m => ({ f: m[1], corp: m[2] }))
  const dep = [...bloc(MIG, 'DEPENDENTE 20270216a'), ...bloc(REV, 'DEPENDENTE 20270216a')], amp = [...bloc(MIG, 'AMPRENTE 20270216a'), ...bloc(REV, 'AMPRENTE 20270216a')]
  const ld = lin(dep[0]), la = [...(amp[0] || '').matchAll(/\('((?:public|wa)\.[^']+)', 'plpgsql', '([0-9a-f]{32})'/g)].map(m => ({ f: m[1], corp: m[2] }))
  const md09 = { 'public.wa_contacte_garda()': md5(g09), 'wa.srv_mesaje_scrie(bigint,text,jsonb)': md5(corpTxt(MIG_09, 'CREATE FUNCTION wa.srv_mesaje_scrie(')),
    'wa.srv_lista_alba()': md5(corpTxt(MIG_09, 'CREATE FUNCTION wa.srv_lista_alba(')) }
  ok(dep.length === 2 && dep[0] === dep[1] && ld.length === 3 && ld.every(l => md09[l.f] === l.corp), 'DEPENDENTE ($pre$ migrare = $post$ revenire): corpurile = md5 al textului din 20270209a')
  const antMig = { 'public.wa_contacte_garda()': 'CREATE OR REPLACE FUNCTION public.wa_contacte_garda(', 'public.wa_grupuri_garda()': 'CREATE FUNCTION public.wa_grupuri_garda(',
    'wa.srv_mesaje_scrie(bigint,text,jsonb)': 'CREATE OR REPLACE FUNCTION wa.srv_mesaje_scrie(', 'wa.srv_lista_alba()': 'CREATE OR REPLACE FUNCTION wa.srv_lista_alba(',
    'wa.srv_lista_colectare()': 'CREATE FUNCTION wa.srv_lista_colectare(', 'wa.cit_mesaje_noi(timestamptz,bigint,integer)': 'CREATE FUNCTION wa.cit_mesaje_noi(',
    'wa.cit_context(bigint,text,integer)': 'CREATE FUNCTION wa.cit_context(' }
  ok(amp.length === 2 && amp[0] === amp[1] && la.length === 7 && la.every(l => antMig[l.f] && md5(corpTxt(MIG, antMig[l.f])) === l.corp),
    'AMPRENTE ($post$ migrare = $pre$ revenire, același text): cele 7 corpuri = md5 al textului de aici')
  globalThis.AMP_TEXT = { dep: ld, amp: la }
  const vec = [...bloc(MIG, 'VECINI 20270216a'), ...bloc(REV, 'VECINI 20270216a')]
  ok(vec.length === 4 && vec.every(b => b === vec[0]), `blocul VECINI: același text de 4 ori (migrare $stare$ / $post$, revenire $stare$ / $post$) (${vec.length})`)
  ok(STRUCTURA_SQL.length > 100 && (MIG + REV).split(STRUCTURA_SQL).length - 1 === 4, `blocul STRUCTURA: același text de 4 ori (${(MIG + REV).split(STRUCTURA_SQL).length - 1})`)
  const noi = ['CREATE FUNCTION public.wa_grupuri_garda(', 'CREATE FUNCTION wa.srv_lista_colectare(', 'CREATE FUNCTION wa.cit_mesaje_noi(', 'CREATE FUNCTION wa.cit_context(', 'CREATE OR REPLACE FUNCTION public.wa_contacte_garda(']
  const rele = noi.map(a => corpTxt(MIG, a)).filter(c => !c || /(\bexecute\b|set_config|search_path|request\.jwt|session.authorization|\bu&|\bLOCK\b|FOR UPDATE|FOR SHARE)/i.test(c))
  ok(!rele.length, 'corpurile noi nu conțin SQL dinamic, set_config, search_path, request.jwt, U&, LOCK sau FOR UPDATE / SHARE (doar citesc / validează)')
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('1. livrarea L15 v2: manifestul (ROLLBACK) = lista revizuită; livrarea aprobată; amprentele / structura pe catalog; poarta 0e')
const listaObiecte = text => text.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
if (process.argv.includes('--scrie-structura')) {
  // structura după 20270216a se calculează aplicând migrarea cu postcondiția STRUCTURII neutralizată (doar aici; proba de mai jos o cere pe cea reală)
  const b = await baza09()
  const st09 = await structura(b)
  const r = await livreaza(b, aplica(MIG, [["    RAISE EXCEPTION '20270216a: postconditie: structura wa_contacte / wa_mesaje (constrangeri / coloane / indexuri)';", '    NULL;']]))
  if (!r.ok) throw new Error('--scrie-structura: migrarea nu se aplică nici fără postcondiția structurii: ' + r.eroare)
  const st16 = await structura(b)
  mkdirSync(join(ROOT, '.tmp/gen'), { recursive: true })
  writeFileSync(join(ROOT, '.tmp/gen/structura.json'), JSON.stringify({ '09a': st09, '16a': st16 }) + '\n')
  console.log(`      structura 20270209a ${st09} / 20270216a ${st16} (scrisă în .tmp/gen/structura.json; regenerează migrarea și reia proba)`)
  await b.close()
  process.exit(0)
}
{
  const b = await baza09()
  const s0 = await stare(b)
  const st09 = await structura(b)
  ok((await poarta0e(b)).length === 0, 'poarta 0e pe baza 20270209a: 0 rânduri')
  const g = await livreaza(b, MIG, { manifest: '-', final: 'ROLLBACK' })
  const G = (g.note.map(m => m.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean) || [])[1]
  const manifest = g.note.filter(m => m.startsWith('L15_DIF ')).map(m => m.slice('L15_DIF '.length)).join('\n') + '\n'
  const total = Number((g.note.map(m => m.match(/^L15_DIF_TOTAL (\d+) /)).find(Boolean) || [])[1])
  const fara18 = listaObiecte(manifest).filter(x => !/_not_null\t/.test(x))
  ok(g.ok && G && total === listaObiecte(manifest).length && await stare(b) === s0,
    `generatorul de manifest: GLOBAL ${G}, ${total} diferențe anunțate = rândurile tipărite; ROLLBACK, starea neschimbată` + (g.ok ? '' : ': ' + g.eroare))
  if (process.argv.includes('--scrie-obiecte')) writeFileSync(join(ROOT, F_OBIECTE),
    `# 20270216a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18+ scoase)\n` + fara18.join('\n') + '\n')
  const revizuit = existsSync(join(ROOT, F_OBIECTE)) ? listaObiecte(citeste(F_OBIECTE)) : []
  const lipsa = revizuit.filter(x => !fara18.includes(x)), plus = fara18.filter(x => !revizuit.includes(x))
  ok(revizuit.length > 0 && !lipsa.length && !plus.length, `manifestul generat (${fara18.length} obiecte) = lista revizuită ${F_OBIECTE}; lipsă [${lipsa.slice(0, 5).join(' | ')}] în plus [${plus.slice(0, 5).join(' | ')}]`)
  // L25: forma așteptată, independent de fișier — doar obiectele wa (rolul nou, schema wa, tabelele / coloanele / constrângerile / funcțiile / trigger-ele wa)
  const ASTEPTAT = [
    'coloana public.wa_contacte.employee_id schimbat', 'coloana public.wa_contacte.grup_jid creat', 'coloana public.wa_contacte.numar schimbat', 'coloana public.wa_contacte.tip creat',
    'coloana public.wa_mesaje.autor_numar creat', 'coloana public.wa_mesaje.autor_nume creat',
    'constrangere tabel public.wa_contacte.wa_contacte_grup_jid_ck creat', 'constrangere tabel public.wa_contacte.wa_contacte_grup_jid_uq creat',
    'constrangere tabel public.wa_contacte.wa_contacte_tip_ck creat', 'constrangere tabel public.wa_contacte.wa_contacte_tip_forma_ck creat',
    'constrangere tabel public.wa_mesaje.wa_mesaje_autor_numar_ck creat', 'constrangere tabel public.wa_mesaje.wa_mesaje_autor_nume_ck creat',
    'constrangere tabel public.wa_mesaje.wa_mesaje_autor_sters_ck creat',
    'functie public.wa_contacte_garda() schimbat', 'functie public.wa_grupuri_garda() creat', 'functie wa.cit_context(bigint,text,integer) creat',
    'functie wa.cit_mesaje_noi(timestamp with time zone,bigint,integer) creat', 'functie wa.srv_lista_alba() schimbat', 'functie wa.srv_lista_colectare() creat',
    'functie wa.srv_mesaje_scrie(bigint,text,jsonb) schimbat', 'membru wa_cititor <- postgres de supabase_admin creat', 'relatie public.wa_contacte_grup_jid_uq creat',
    'rol wa_cititor creat', 'schema wa schimbat', 'setare_rol * wa_cititor creat', 'trigger public.wa_mesaje.trg_wa_mesaje_grup creat', 'trigger public.wa_trimiteri.trg_wa_trimiteri_grup creat']
  const gasit = revizuit.map(x => x.split('\t').slice(1).join(' ')).sort()
  ok(JSON.stringify(gasit) === JSON.stringify([...ASTEPTAT].sort()),
    `lista revizuită = lista scrisă aici (L25): doar obiectele wa atinse, nimic pe employees / profiles / wa_fire / wa_colectari / vedere (${revizuit.length} rânduri)`)
  const fManifest = join(TMP, `${NUME}.l15.tsv`)
  writeFileSync(fManifest, manifest)
  const j = await livreaza(b, MIG, { aprobat: G, manifest: fManifest, final: garda(NUME, PLAFON_STANDARD, 'COMMIT') })
  ok(j.ok && j.note.some(m => /^AMPRENTA_GLOBALA dupa: \d+ diferente = manifestul/.test(m))
    && j.note.some(m => new RegExp(`^PLAFON_TIMP ${NUME}: garda trecuta la \\d+ ms de la BEGIN \\(plafon ${PLAFON_STANDARD} ms\\)`).test(m))
    && j.note.some(m => new RegExp(`^LOCK_TINUT ${NUME}: `).test(m) && !/nedeclarat/.test(m)),
    `livrarea aprobată: diferența = manifestul; PLAFON_TIMP (${PLAFON_STANDARD}); LOCK_TINUT declarat` + (j.ok ? '' : ': ' + j.eroare))
  const st16 = await structura(b)
  const a16 = await amprenteCatalog(b)
  ok(globalThis.AMP_TEXT.amp.every(l => a16[l.f.replace(/^public\./, '').replace('timestamptz', 'timestamp with time zone')] === l.corp) && Object.keys(a16).length === 7,
    'AMPRENTE = catalogul după 20270216a (cele 7 corpuri)')
  ok(MIG.includes(`IS DISTINCT FROM '${st09}' THEN`) && MIG.includes(`IS DISTINCT FROM '${st16}' THEN`) && REV.includes(`IS DISTINCT FROM '${st16}' THEN`) && REV.includes(`IS DISTINCT FROM '${st09}' THEN`),
    `STRUCTURA din text = catalogul (20270209a ${st09}, 20270216a ${st16})`)
  const z1 = await poarta0e(b)
  ok(z1.length === 0, 'poarta 0e după livrare: 0 rânduri ' + JSON.stringify(z1).slice(0, 200))
  await b.close()
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('2. comportamentul (conturile scenariului, valorile scrise de mână)')
const NR_VERIFICARI = 28
{
  const { db, eroare } = await bazaCuMigrare()
  if (!db) ok(false, 'migrarea se aplică pe baza 20270209a: ' + eroare)
  else {
    const v = await scenariu(db)
    for (const [nume, r] of v) ok(r.ok, `${nume}` + (r.ok ? '' : ': ' + r.detaliu))
    ok(v.size === NR_VERIFICARI, `scenariul are toate cele ${NR_VERIFICARI} verificări (${v.size})`)
    await db.close()
  }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('3. refuzurile migrării (nimic schimbat)')
const DERIVA_SCRIE = aplica(MIG_09.slice(MIG_09.indexOf('CREATE FUNCTION wa.srv_mesaje_scrie('), MIG_09.indexOf('END $f$;', MIG_09.indexOf('CREATE FUNCTION wa.srv_mesaje_scrie(')) + 8),
  [['CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION'], ["'lotul e o lista de 1..500 mesaje'", "'lotul e o lista de 1..500 de mesaje'"]])
const REFUZURI = [
  ['fără plafon', { plafon: null, marcajPlafon: null }, null, /PLAFON_TRANZACTIE lipsa/],
  ['fără amprenta globală (pasul „înainte”)', { ag: false }, null, /AMPRENTA_GLOBALA_LIPSA/],
  ['fără marcajul runnerului', { marcaj: false }, null, /garda start invalida/],
  ['reaplicare', {}, 'REAPLICA', /obiectele grupurilor exista deja \(reaplicare\)/],
  ['20270209a neaplicată', {}, 'FARA_09', /20270209a nu e aplicata/],
  ['derivă: corpul srv_mesaje_scrie schimbat', {}, DERIVA_SCRIE, /functia wa\.srv_mesaje_scrie\(bigint,text,jsonb\) nu e cea din 20270209a/],
  ['derivă: drept în plus pe srv_lista_alba', {}, 'GRANT EXECUTE ON FUNCTION wa.srv_lista_alba() TO authenticated', /functia wa\.srv_lista_alba\(\) nu e cea din 20270209a/],
  ['derivă: o funcție wa în plus', {}, "CREATE FUNCTION wa.x_proba() RETURNS int LANGUAGE sql AS 'SELECT 1'", /inventarul 20270209a/],
  ['derivă: un trigger în plus pe wa_fire', {}, 'CREATE TRIGGER trg_proba BEFORE UPDATE ON public.wa_fire FOR EACH ROW EXECUTE FUNCTION public.wa_refuz()', /inventarul 20270209a/],
  ['derivă: o coloană în plus pe wa_mesaje', {}, 'ALTER TABLE public.wa_mesaje ADD COLUMN proba text', /structura wa_contacte \/ wa_mesaje \(constrangeri \/ coloane \/ indexuri\) nu e cea din 20270209a/],
  ['derivă: o constrângere schimbată pe wa_contacte', {}, "ALTER TABLE public.wa_contacte DROP CONSTRAINT wa_contacte_nota_ck; ALTER TABLE public.wa_contacte ADD CONSTRAINT wa_contacte_nota_ck CHECK (nota IS NULL OR length(nota) <= 600)", /structura wa_contacte \/ wa_mesaje \(constrangeri \/ coloane \/ indexuri\) nu e cea din 20270209a/],
  ['derivă: drept pe schema wa', {}, 'GRANT USAGE ON SCHEMA wa TO authenticated', /inventarul 20270209a/],
  ['rolul wa_cititor există deja', {}, 'CREATE ROLE wa_cititor NOLOGIN', /obiectele grupurilor exista deja/],
]
async function refuz(text, [nume, opt, inainte, motiv]) {
  const db = inainte === 'FARA_09' ? await baza09({ cuMigrare09: false }) : await baza09()
  try {
    if (inainte === 'REAPLICA') { const a = await livreaza(db, MIG); if (!a.ok) return { prins: false, det: 'prima aplicare: ' + a.eroare } }
    else if (inainte && inainte !== 'FARA_09') await db.exec(inainte)
    const s0 = inainte === 'FARA_09' ? null : await stare(db)
    const r = await livreaza(db, text, opt)
    return { prins: !r.ok && motiv.test(r.eroare) && (s0 === null || await stare(db) === s0), det: (r.eroare || 'APLICATA').slice(0, 130) }
  } finally { await db.close() }
}
for (const c of REFUZURI) { const r = await refuz(MIG, c); ok(r.prins, `${c[0]}: refuz, nimic schimbat (${r.det})`) }

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('4. revenirea: ciclu (starea 20270209a EXACT, reaplicare) + refuzurile')
async function ciclu(rev = REV, { cuPersoane = true } = {}) {
  const db = await baza09()
  try {
    if (cuPersoane) {
      // date existente sub 20270209a (o persoană, un fir, un mesaj): migrarea și revenirea nu le ating
      const c = (await own(db, `INSERT INTO public.wa_contacte (employee_id, numar, eticheta_wa) VALUES (1, '0710000001', 'Contact Unu') RETURNING id`)).c
      await own(db, `INSERT INTO public.wa_fire (contact_id, cont, tema) VALUES (${c}, 'asistent', 'Tema')`)
      await srv(db, `SELECT wa.srv_mesaje_scrie(${c}, 'asistent', ${J([mesaj(1)])})`)
    }
    const s0 = await stare(db)
    const a = await livreaza(db, MIG)
    const s1 = await stare(db)
    const r = await revino(db, rev)
    const s2 = await stare(db)
    const a2 = await livreaza(db, MIG)
    const s3 = await stare(db)
    return { ok: a.ok && s1 !== s0 && r.ok && s2 === s0 && a2.ok && s3 === s1,
      det: (a.ok ? '' : 'aplicare: ' + a.eroare) + (r.ok ? '' : ' revenire: ' + r.eroare) + (a2.ok ? '' : ' reaplicare: ' + a2.eroare) + ` (diferă după revenire: ${dif(s0, s2)}; după reaplicare: ${dif(s1, s3)})` }
  } finally { await db.close() }
}
{
  const c = await ciclu()
  ok(c.ok, 'aplicare → revenire → starea 20270209a EXACT (funcții, trigger-e, coloane, constrângeri, indexuri, drepturi, roluri, schema wa, date) → reaplicare = aceeași stare ' + c.det)
  const { db, eroare } = await bazaCuMigrare()
  if (!db) ok(false, 'baza cu 20270216a: ' + eroare)
  else {
    const rFara = await revino(db, REV, { plafon: null, marcajPlafon: null })
    ok(!rFara.ok && /PLAFON_TRANZACTIE lipsa/.test(rFara.eroare), 'revenirea fără plafon = refuz')
    await db.close()
  }
}
const REFUZURI_REV = [
  ['20270216a neaplicată (starea 20270209a)', false, null, /20270216a nu e aplicata/],
  ['un grup salvat', true, "INSERT INTO public.wa_contacte (tip, grup_jid, eticheta_wa) VALUES ('grup', '120363000000000001@g.us', 'Grup')", /exista grupuri in wa_contacte/],
  ['un autor salvat', true, 'AUTOR', /exista mesaje cu autor/],
  ['derivă: corpul cit_context schimbat după 20270216a', true, "CREATE OR REPLACE FUNCTION wa.cit_context(p_contact_id bigint, p_cont text, p_n integer) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $x$ SELECT '{}'::jsonb $x$", /wa\.cit_context\(bigint,text,integer\) nu e cea livrata/],
  ['derivă: o coloană în plus pe wa_contacte', true, 'ALTER TABLE public.wa_contacte ADD COLUMN proba text', /structura wa_contacte \/ wa_mesaje nu e cea livrata/],
  ['derivă: o funcție wa în plus', true, "CREATE FUNCTION wa.x_proba() RETURNS int LANGUAGE sql AS 'SELECT 1'", /inventarul functiilor wa/],
  // rolul wa_cititor schimbat după 20270216a (L14, Jakarinos #1357 r1 P2): refuz, nu ștergere
  ['derivă: o setare în plus pe rolul wa_cititor (ALTER ROLE … SET)', true, "ALTER ROLE wa_cititor SET work_mem = '8MB'", /rolul wa_cititor nu e cel creat de 20270216a/],
  ['derivă: o setare a rolului wa_cititor pe baza postgres', true, "ALTER ROLE wa_cititor IN DATABASE postgres SET statement_timeout = '5s'", /rolul wa_cititor nu e cel creat de 20270216a/],
  ['derivă: setarea statement_timeout schimbată', true, "ALTER ROLE wa_cititor SET statement_timeout = '60s'", /rolul wa_cititor nu e cel creat de 20270216a/],
  ['derivă: limita de conexiuni a rolului schimbată', true, 'ALTER ROLE wa_cititor CONNECTION LIMIT 5', /rolul wa_cititor nu e cel creat de 20270216a/],
  ['derivă: rolul wa_cititor membru în wa_colector', true, 'GRANT wa_colector TO wa_cititor', /rolul wa_cititor nu e cel creat de 20270216a/],
  ['derivă: rolul wa_cititor membru într-un rol nou', true, 'CREATE ROLE proba_grup NOLOGIN; GRANT proba_grup TO wa_cititor', /rolul wa_cititor nu e cel creat de 20270216a/],
]
// pentru mutantul (f): derivele pe care DOAR comparația rolului le prinde (apartenența la wa_colector e refuzată și de VECINI, care numără apartenențele lui)
const ROL_REV = REFUZURI_REV.filter(c => /rolul wa_cititor nu e cel creat/.test(String(c[3])) && !/wa_colector/.test(c[0]))
async function refuzRev(text, [nume, cu16, pregatire, motiv]) {
  const d = cu16 ? (await baza16()) : await baza09()
  try {
    if (pregatire === 'AUTOR') {
      const g = (await caPostgres(d, `INSERT INTO public.wa_contacte (tip, grup_jid, eticheta_wa) VALUES ('grup', '120363000000000001@g.us', 'Grup') RETURNING id`)).rows[0].id
      await caPostgres(d, `INSERT INTO public.wa_fire (contact_id, cont, tema) VALUES (${g}, 'asistent', 'T')`)
      const w = await srv(d, `SELECT wa.srv_mesaje_scrie(${g}, 'asistent', ${J([mesaj(1, { autor_nume: 'A' })])}) AS r`)
      if (w.c?.ok !== true) throw new Error('pregătirea autorului: ' + JSON.stringify(w))
    } else if (pregatire) await d.exec(pregatire)
    const sx = await stare(d)
    const rr = await revino(d, text)
    return { prins: !rr.ok && motiv.test(rr.eroare) && await stare(d) === sx, det: (rr.eroare || 'REVENITA').slice(0, 130) }
  } finally { await d.close() }
}
for (const c of REFUZURI_REV) {
  if (c[2] === 'AUTOR') {
    // un autor nu poate exista fără un grup (garda), deci revenirea refuză deja pe grup; refuzul pe autor se probează cu garda grupului scoasă din $stare$
    const t = aplica(REV, [["  IF EXISTS (SELECT 1 FROM public.wa_contacte c WHERE c.tip IS DISTINCT FROM 'persoana' OR c.grup_jid IS NOT NULL) THEN", '  IF false THEN']])
    const r = await refuzRev(t, c); ok(r.prins, `revenirea refuză: ${c[0]} (${r.det})`)
    const r2 = await refuzRev(REV, [c[0], true, 'AUTOR', /exista grupuri in wa_contacte/]); ok(r2.prins, `revenirea refuză: ${c[0]} (întâi pe grup: ${r2.det})`)
    continue
  }
  const r = await refuzRev(REV, c); ok(r.prins, `revenirea refuză: ${c[0]} (${r.det})`)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('5. MUTANȚI: fiecare prins de verificarea LUI')
{
  // (a) postcondițiile: linia-cheie schimbată → migrarea mutată refuză în $post$ cu mesajul ei
  const POST = [
    ['wa_cititor cu SELECT pe wa_mesaje', [['GRANT USAGE ON SCHEMA wa TO wa_cititor;', 'GRANT USAGE ON SCHEMA wa TO wa_cititor;\nGRANT SELECT ON public.wa_mesaje TO wa_cititor;']], /postconditie: schema wa \(ACL\) sau drepturi ale rolului wa_cititor/],
    ['wa_cititor cu EXECUTE pe srv_mesaje_scrie', [['GRANT EXECUTE ON FUNCTION wa.srv_lista_colectare() TO wa_colector;', 'GRANT EXECUTE ON FUNCTION wa.srv_lista_colectare() TO wa_colector;\nGRANT EXECUTE ON FUNCTION wa.srv_mesaje_scrie(bigint, text, jsonb) TO wa_cititor;']], /postconditie functie wa\.srv_mesaje_scrie/],
    ['wa_colector cu EXECUTE pe cit_mesaje_noi', [['GRANT EXECUTE ON FUNCTION wa.cit_mesaje_noi(timestamptz, bigint, integer), wa.cit_context(bigint, text, integer) TO wa_cititor;', 'GRANT EXECUTE ON FUNCTION wa.cit_mesaje_noi(timestamptz, bigint, integer), wa.cit_context(bigint, text, integer) TO wa_cititor, wa_colector;']], /postconditie functie wa\.cit_/],
    ['rolul cu INHERIT', [['CREATE ROLE wa_cititor LOGIN NOINHERIT', 'CREATE ROLE wa_cititor LOGIN INHERIT']], /rolul wa_cititor/],
    ['rolul cu limita 3', [['NOBYPASSRLS CONNECTION LIMIT 2 PASSWORD NULL', 'NOBYPASSRLS CONNECTION LIMIT 3 PASSWORD NULL']], /rolul wa_cititor/],
    ['rolul fără statement_timeout', [["ALTER ROLE wa_cititor SET statement_timeout = '20s';\n", '']], /rolul wa_cititor/],
    ['garda trimiterilor lipsă', [['CREATE TRIGGER trg_wa_trimiteri_grup BEFORE INSERT ON public.wa_trimiteri FOR EACH ROW EXECUTE FUNCTION public.wa_grupuri_garda();\n', '']], /trigger-ele wa_\* nu sunt exact cele 17/],
    ['constrângerea formei lipsă', [["ALTER TABLE public.wa_contacte ADD CONSTRAINT wa_contacte_tip_forma_ck CHECK ((tip = 'persoana' AND employee_id IS NOT NULL AND numar IS NOT NULL AND grup_jid IS NULL) OR (tip = 'grup' AND employee_id IS NULL AND numar IS NULL AND grup_jid IS NOT NULL));\n", '']], /postconditie: structura/],
    ['unicitatea jid-ului lipsă', [['ALTER TABLE public.wa_contacte ADD CONSTRAINT wa_contacte_grup_jid_uq UNIQUE (grup_jid);\n', '']], /postconditie: structura/],
    ['constrângerea „șters ⇒ fără autor” lipsă', [['ALTER TABLE public.wa_mesaje ADD CONSTRAINT wa_mesaje_autor_sters_ck CHECK (sters_la IS NULL OR (autor_nume IS NULL AND autor_numar IS NULL));\n', '']], /postconditie: structura/],
    ['garda: retenția nu golește autorul', [['      NEW.autor_nume := NULL; NEW.autor_numar := NULL;\n', '']], /postconditie functie public\.wa_grupuri_garda/],
    ['corpul cit_context schimbat', [['     LIMIT p_n) x;', '     LIMIT p_n + 1) x;']], /postconditie functie wa\.cit_context/],
    ['o politică în plus pe wa_fire', [['-- ─── 9. Postcondiții', "CREATE POLICY proba ON public.wa_fire FOR SELECT TO authenticated USING (true);\n-- ─── 9. Postcondiții"]], /vecinii s-au schimbat/],
    ['un rând scris', [['-- ─── 9. Postcondiții', "UPDATE public.employees SET name = name;\nINSERT INTO public.employees (name, department, active) VALUES ('X', 'Y', true);\n-- ─── 9. Postcondiții"]], /vecinii s-au schimbat/],
  ]
  for (const [nume, inl, motiv] of POST) {
    let text; try { text = aplica(MIG, inl) } catch (e) { ok(false, `mutant „${nume}”: ${e.message}`); continue }
    const d = await baza09(); const s0 = await stare(d)
    const r = await livreaza(d, text)
    ok(!r.ok && motiv.test(r.eroare) && await stare(d) === s0, `mutant „${nume}” prins de postcondiție (${(r.eroare || 'APLICAT').slice(0, 110)})`)
    await d.close()
  }
  // (b) comportament: linia-cheie schimbată ȘI postcondițiile neutralizate → migrarea se aplică; verificarea LUI din scenariu pică
  const FARA_POST_FN = ["      RAISE EXCEPTION '20270216a: postconditie functie % (corp / limbaj / DEFINER / volatilitate / cale / proprietar / drepturi exacte)', r.f;", '      NULL;']
  const FARA_POST_STR = ["    RAISE EXCEPTION '20270216a: postconditie: structura wa_contacte / wa_mesaje (constrangeri / coloane / indexuri)';", '    NULL;']
  const FARA_POST_TRG = ["    RAISE EXCEPTION '20270216a: postconditie: trigger-ele wa_* nu sunt exact cele 17';", '    NULL;']
  const COMP = [
    ['garda: grupul cu număr acceptat', [["IF NEW.numar IS NOT NULL OR NEW.employee_id IS NOT NULL THEN RAISE EXCEPTION 'wa: un grup nu are numar", "IF false THEN RAISE EXCEPTION 'wa: un grup nu are numar"], FARA_POST_FN,
      ["ALTER TABLE public.wa_contacte ADD CONSTRAINT wa_contacte_tip_forma_ck CHECK ((tip = 'persoana' AND employee_id IS NOT NULL AND numar IS NOT NULL AND grup_jid IS NULL) OR (tip = 'grup' AND employee_id IS NULL AND numar IS NULL AND grup_jid IS NOT NULL));\n", ''], FARA_POST_STR], 'grup_refuzuri_forma'],
    ['garda: titlul grupului cu spațiile strânse', [["    NEW.eticheta_wa := nullif(btrim(coalesce(NEW.eticheta_wa, '')), '');\n  END IF;", "    NEW.eticheta_wa := nullif(btrim(regexp_replace(coalesce(NEW.eticheta_wa, ''), '[[:space:]]+', ' ', 'g')), '');\n  END IF;"], FARA_POST_FN], 'grup_forma'],
    ['garda: tipul mutabil', [['  IF NEW.tip IS DISTINCT FROM OLD.tip OR NEW.employee_id IS DISTINCT FROM OLD.employee_id OR NEW.grup_jid IS DISTINCT FROM OLD.grup_jid\n', '  IF NEW.employee_id IS DISTINCT FROM OLD.employee_id\n'], FARA_POST_FN], 'tip_si_jid_imuabile'],
    ['fără unicitatea jid-ului', [['ALTER TABLE public.wa_contacte ADD CONSTRAINT wa_contacte_grup_jid_uq UNIQUE (grup_jid);\n', ''], FARA_POST_STR], 'grup_jid_unic'],
    ['lista veche cu grupuri', [["c.activ AND c.tip = 'persoana'\n", 'c.activ\n'], FARA_POST_FN], 'lista_veche_doar_persoane'],
    ['lista nouă: persoanele întâi', [["   ORDER BY f.cont, (c.tip = 'persoana'), c.id;", "   ORDER BY f.cont, (c.tip = 'grup'), c.id;"], FARA_POST_FN], 'lista_noua_grupuri_intai'],
    ['lista nouă: secundele în minute', [['floor(extract(epoch FROM (now() - k.ultima_colectare_la))))::bigint', 'floor(extract(epoch FROM (now() - k.ultima_colectare_la)) / 60))::bigint'], FARA_POST_FN], 'lista_noua_secunde'],
    ['scrie: autorul pe persoană', [["           AND (v_grup IS NOT TRUE OR (e ->> 'directie') <> 'primit'))) IS NOT FALSE THEN", "           AND ((e ->> 'directie') <> 'primit'))) IS NOT FALSE THEN"], FARA_POST_FN,
      ["    v_grup := (SELECT c.tip = 'grup' FROM public.wa_contacte c WHERE c.id = NEW.contact_id);\n    IF (v_grup AND NEW.directie = 'primit' AND NEW.colectat_de = 'colector') IS NOT TRUE THEN", "    v_grup := true;\n    IF (v_grup AND NEW.directie = 'primit' AND NEW.colectat_de = 'colector') IS NOT TRUE THEN"]], 'autor_refuzat_pe_persoana'],
    ['scrie: autorul pe trimis', [["           AND (v_grup IS NOT TRUE OR (e ->> 'directie') <> 'primit'))) IS NOT FALSE THEN", "           AND (v_grup IS NOT TRUE))) IS NOT FALSE THEN"], FARA_POST_FN,
      ["    IF (v_grup AND NEW.directie = 'primit' AND NEW.colectat_de = 'colector') IS NOT TRUE THEN", "    IF (v_grup AND NEW.colectat_de IN ('colector', 'trimitere')) IS NOT TRUE THEN"]], 'autor_refuzat_pe_trimis'],
    ['scrie: numărul autorului nevalidat', [["OR coalesce(e ->> 'autor_numar', '') !~ '^([1-9][0-9]{7,14})?$'\n", '\n'], FARA_POST_FN], 'autor_forma_refuzata'],
    ['scrie: autorul nesalvat', [["v_cheie, 'colector', v_an, v_anr)", "v_cheie, 'colector', NULL, NULL)"], FARA_POST_FN], 'grup_cu_autor'],
    ['scrie: autorul necomparat la diferite', [['\n         OR m.autor_nume IS DISTINCT FROM v_an OR m.autor_numar IS DISTINCT FROM v_anr) THEN', ') THEN'], FARA_POST_FN], 'diferite_pe_autor'],
    ['garda: autorul mutabil', [["    IF NEW.autor_nume IS DISTINCT FROM OLD.autor_nume OR NEW.autor_numar IS DISTINCT FROM OLD.autor_numar THEN", '    IF false THEN'], FARA_POST_FN], 'autor_imuabil'],
    ['garda: autorul direct pe persoană', [["    IF (v_grup AND NEW.directie = 'primit' AND NEW.colectat_de = 'colector') IS NOT TRUE THEN", '    IF false THEN'], FARA_POST_FN], 'autor_direct_refuzat'],
    // retenția (Jakarinos #1357 r1 P2, varianta B)
    ['garda: retenția nu golește autorul', [['      NEW.autor_nume := NULL; NEW.autor_numar := NULL;\n', ''], FARA_POST_FN], 'retentie_goleste_autorul'],
    ['garda: retenția acceptă alt autor', [["        RAISE EXCEPTION 'wa: autorul mesajului e imuabil (retentia doar il goleste)' USING ERRCODE = '23514';", '        NULL;'], FARA_POST_FN], 'retentie_doar_golire'],
    ['garda: retenția golește doar numele', [['      NEW.autor_nume := NULL; NEW.autor_numar := NULL;\n', '      NEW.autor_nume := NULL;\n'], FARA_POST_FN], 'retentie_goleste_autorul'],
    ['fără constrângerea „șters ⇒ fără autor”', [['ALTER TABLE public.wa_mesaje ADD CONSTRAINT wa_mesaje_autor_sters_ck CHECK (sters_la IS NULL OR (autor_nume IS NULL AND autor_numar IS NULL));\n', ''], FARA_POST_STR], 'check_sters_fara_autor'],
    ['garda: trimitere spre grup', [["    IF (SELECT c.tip FROM public.wa_contacte c WHERE c.id = NEW.contact_id) IS DISTINCT FROM 'persoana' THEN", '    IF false THEN'], FARA_POST_FN], 'trimitere_spre_grup_refuzata'],
    ['cit: și mesajele trimise', [["     WHERE m.directie = 'primit' AND m.colectat_la >= p_din AND m.id > p_dupa_id", '     WHERE m.colectat_la >= p_din AND m.id > p_dupa_id'], FARA_POST_FN], 'cititor_mesaje_noi'],
    ['cit: mai_multe mereu fals', [["    'mai_multe', v_ultim IS NOT NULL AND EXISTS", "    'mai_multe', false AND EXISTS"], FARA_POST_FN], 'cititor_paginare'],
    ['cit: fereastra nelimitată', [["p_din < now() - interval '48 hours' OR ", ''], FARA_POST_FN], 'cititor_refuzuri_cerere'],
    ['cit: contextul netăiat', [['left(m.text, 300) AS text', 'm.text'], FARA_POST_FN], 'cititor_context'],
    ['cit: wa_cititor pe srv_lista_alba', [['GRANT EXECUTE ON FUNCTION wa.srv_lista_colectare() TO wa_colector;', 'GRANT EXECUTE ON FUNCTION wa.srv_lista_colectare() TO wa_colector;\nGRANT EXECUTE ON FUNCTION wa.srv_lista_alba() TO wa_cititor;'],
      ["    RAISE EXCEPTION '20270216a: postconditie: vecinii s-au schimbat (tabele / functii / politici / drepturi / vedere / rol / randuri)';", '    NULL;'],
      ["    RAISE EXCEPTION '20270216a: postconditie: wa_cititor executa altceva decat cit_* (sau wa_colector le executa)';", '    NULL;'], FARA_POST_FN], 'cititor_fara_tabele_si_srv'],
    ['cit: anon pe cit_mesaje_noi', [['GRANT EXECUTE ON FUNCTION wa.cit_mesaje_noi(timestamptz, bigint, integer), wa.cit_context(bigint, text, integer) TO wa_cititor;', 'GRANT EXECUTE ON FUNCTION wa.cit_mesaje_noi(timestamptz, bigint, integer), wa.cit_context(bigint, text, integer) TO wa_cititor, anon;\nGRANT USAGE ON SCHEMA wa TO anon;'],
      ["    RAISE EXCEPTION '20270216a: postconditie: schema wa (ACL) sau drepturi ale rolului wa_cititor pe public / auth / tabele';", '    NULL;'], FARA_POST_FN], 'cit_doar_cititor'],
  ]
  for (const [nume, inl, verificare] of COMP) {
    let text; try { text = aplica(MIG, inl) } catch (e) { ok(false, `mutant „${nume}”: ${e.message}`); continue }
    const { db, eroare } = await bazaCuMigrare(text)
    if (!db) { ok(false, `mutant „${nume}”: INVALID — migrarea mutată nu se aplică (${(eroare || '').slice(0, 160)})`); continue }
    let v
    try { v = await scenariu(db) } catch (e) { ok(false, `mutant „${nume}”: scenariul a picat (${e.message.slice(0, 140)})`); await db.close(); continue }
    const r = v.get(verificare)
    ok(r && r.ok === false && !r.exceptie, `mutant „${nume}” prins de „${verificare}”` + (!r ? ' — verificare inexistentă' : r.exceptie ? ` — INVALID (excepție: ${r.detaliu.slice(0, 120)})` : r.ok ? ' — NEPRINS' : ''))
    await db.close()
  }
  // (c) gărzile de stare: garda scoasă → refuzul LUI din secțiunea 3 nu mai apare
  const GARZI = [
    ['fără refuzul de reaplicare', [["    RAISE EXCEPTION '20270216a: obiectele grupurilor exista deja (reaplicare); nimic schimbat';", '    NULL;']], 'reaplicare'],
    ['fără amprentele dependențelor', [["      RAISE EXCEPTION '20270216a: functia % nu e cea din 20270209a (corp / DEFINER / volatilitate / cale / proprietar / drepturi); nimic schimbat', r.f;", '      NULL;']], 'derivă: corpul srv_mesaje_scrie schimbat'],
    ['fără inventarul 20270209a', [["    RAISE EXCEPTION '20270216a: inventarul 20270209a (functii wa / trigger-e / schema wa) nu e cel livrat; nimic schimbat';", '    NULL;']], 'derivă: un trigger în plus pe wa_fire'],
    ['fără structura 20270209a', [["    RAISE EXCEPTION '20270216a: structura wa_contacte / wa_mesaje (constrangeri / coloane / indexuri) nu e cea din 20270209a; nimic schimbat';", '    NULL;']], 'derivă: o constrângere schimbată pe wa_contacte'],
  ]
  for (const [nume, inl, caz] of GARZI) {
    let text; try { text = aplica(MIG, inl) } catch (e) { ok(false, `mutant „${nume}”: ${e.message}`); continue }
    const c = REFUZURI.find(x => x[0] === caz)
    const r = await refuz(text, c)
    ok(c && !r.prins, `mutant „${nume}” prins de refuzul „${caz}” (mutantul: ${r.det})`)
  }
  // (d) forma: un LOCK scos / mutat după starea de sub lock
  const FORMA = [
    ['fără lock pe trimiteri', [['LOCK TABLE public.wa_trimiteri IN SHARE ROW EXCLUSIVE MODE NOWAIT;\n', '']]],
    ['lock-ul mesajelor după $stare$', [['LOCK TABLE public.wa_mesaje IN ACCESS EXCLUSIVE MODE NOWAIT;\n', ''], ['-- ─── 2. Contactele', 'LOCK TABLE public.wa_mesaje IN ACCESS EXCLUSIVE MODE NOWAIT;\n-- ─── 2. Contactele']]],
    ['lock dinamic (în bloc)', [['LOCK TABLE public.wa_contacte IN ACCESS EXCLUSIVE MODE NOWAIT;\n', 'DO $l$ BEGIN\n  LOCK TABLE public.wa_contacte IN ACCESS EXCLUSIVE MODE NOWAIT;\nEND $l$;\n']]],
  ]
  for (const [nume, inl] of FORMA) { let t; try { t = aplica(MIG, inl) } catch (e) { ok(false, `mutant „${nume}”: ${e.message}`); continue } ok(formaLock(MIG) && !formaLock(t), `mutant „${nume}” prins de forma LOCK-urilor`) }
  // (e) revenirea: un corp readus greșit → postcondiția ei; cu postcondiția neutralizată → ciclul (starea 20270209a EXACT) pică
  const REV_POST = ["      RAISE EXCEPTION '20270216a revenire: postconditie functie % (corpul din 20270209a / DEFINER / volatilitate / cale / proprietar / drepturi)', r.f;", '      NULL;']
  const REVM = [
    ['revenirea readuce lista veche cu un filtru în plus', [["c.activ\n    LEFT JOIN", "c.activ AND c.id > 0\n    LEFT JOIN"]]],
    ['revenirea readuce garda contactelor fără spațiile strânse', [["  NEW.eticheta_wa := nullif(btrim(regexp_replace(coalesce(NEW.eticheta_wa, ''), '[[:space:]]+', ' ', 'g')), '');\n  IF NEW.eticheta_wa IS NULL", "  NEW.eticheta_wa := nullif(btrim(coalesce(NEW.eticheta_wa, '')), '');\n  IF NEW.eticheta_wa IS NULL"]]],
  ]
  for (const [nume, inl] of REVM) {
    let t1, t2; try { t1 = aplica(REV, inl); t2 = aplica(t1, [REV_POST]) } catch (e) { ok(false, `mutant „${nume}”: ${e.message}`); continue }
    const d = (await baza16()); const sx = await stare(d)
    const r = await revino(d, t1)
    ok(!r.ok && /revenire: postconditie functie/.test(r.eroare) && await stare(d) === sx, `mutant „${nume}” prins de postcondiția revenirii (${(r.eroare || 'REVENITA').slice(0, 90)})`)
    await d.close()
    const c = await ciclu(t2)
    ok(!c.ok, `mutant „${nume}” (postcondiția neutralizată) prins de ciclul „starea 20270209a EXACT” (${c.det.slice(0, 120)})`)
  }
  {
    const t = aplica(REV, [['ALTER TABLE public.wa_contacte ALTER COLUMN numar SET NOT NULL;\n', '']])
    const d = (await baza16()); const sx = await stare(d)
    const r = await revino(d, t)
    ok(!r.ok && /revenire: postconditie: structura/.test(r.eroare) && await stare(d) === sx, `mutant „revenirea lasă numar NULL-abil” prins de postcondiția structurii (${(r.eroare || 'REVENITA').slice(0, 90)})`)
    await d.close()
  }
  {
    // (f) revenirea fără comparația rolului (Jakarinos #1357 r1 P2): fiecare derivă a rolului ar fi ștearsă în tăcere → refuzul ei nu mai apare
    const t = aplica(REV, [["    RAISE EXCEPTION '20270216a revenire: rolul wa_cititor nu e cel creat de 20270216a (atribute / setari / apartenente); nimic schimbat';", '    NULL;']])
    for (const c of ROL_REV) { const r = await refuzRev(t, c); ok(!r.prins && r.det === 'REVENITA', `mutant „revenirea fără comparația rolului” prins de „${c[0]}” (mutantul: ${r.det})`) }
  }
  {
    const t = aplica(REV, [['DROP ROLE wa_cititor;\n', '']])
    const d = (await baza16()); const sx = await stare(d)
    const r = await revino(d, t)
    ok(!r.ok && /rolul wa_cititor a ramas/.test(r.eroare) && await stare(d) === sx, `mutant „revenirea lasă rolul” prins (${(r.eroare || 'REVENITA').slice(0, 90)})`)
    await d.close()
  }
}

console.log(`\n${esec ? 'ESEC' : 'TOTUL OK'}: ${nrOk} verificări trecute, ${esec} picate`)
process.exitCode = esec ? 1 : 0
