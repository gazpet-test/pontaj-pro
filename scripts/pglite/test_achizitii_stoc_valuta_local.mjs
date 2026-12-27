// Proba LOCALA a migrarii 20270319a (intrarea in stoc din comenzi in valuta) pe PGlite 0.4.x (PG 17) - NU atinge nicio baza reala.
// Baza: scheletul 20270110a (supabase/tests/20270110a_achizitii_retur_furnizor_schelet.sql: tabelele de achizitii / stoc in forma de pe
// productie, trigger-ul de cost mediu, fn_transfer_executa, auth.uid(), rolurile) + obiectele 20270110a de care depinde fn_cf_intra_stoc
// (tabelele noi si functiile *_intern, VERBATIM din migrarea 20270110a; fara trigger-ele ei de protectie) + fn_cf_intra_stoc VERBATIM (20270110a).
// Asteptarile vin din fapte (pretul EUR al liniei ajunge azi in cost_mediu ca lei; 100 buc x 100 lei + 100 buc gratuite = cost mediu 50), nu
// din codul testat.
// Sectiuni: t0 runner + preflight (refuzuri), t2 intrarea in stoc EUR / RON / pret 0 (bug reprodus, apoi dupa migrare; stoc existent + transfer
// la santier: paritate cu corpul de azi pe pretul 0), t3 revenirea (corpul de azi la loc, refuzuri la deriva), t4 mutanti de cod (prinsi
// comportamental), t5 proba pe clona (supabase/tests) rulata aici + mutantii prinsi de ea, t6 previzualizarea doar-citire.
// Rulare (din radacina): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_achizitii_stoc_valuta_local.mjs
import { existsSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { md5, corpStocNou, ANTET_STOC, ANTET_STOC_OR, F_MIG, F_REV } from '../achizitii/20270319a_corpuri.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIR = existsSync(join(ROOT, '.tmp/pglite/node_modules/@electric-sql/pglite')) ? join(ROOT, '.tmp/pglite') : ROOT
const { PGlite } = await import(pathToFileURL(join(DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const NUME = '20270319a_achizitii_stoc_valuta'
const MIG = citeste(F_MIG)
const REV = citeste(F_REV)
const CLONA = citeste(`supabase/tests/${NUME}_clona.sql`)
const PREV = citeste('supabase/tests/20270319a_previzualizare_stoc_valuta.sql')
const SCHELET_110 = citeste('supabase/tests/20270110a_achizitii_retur_furnizor_schelet.sql')
const MIG_110 = citeste('supabase/migrations/20270110a_achizitii_retur_furnizor.sql')
const felie = (txt, de, pana) => {
  const a = txt.indexOf(de), b = txt.indexOf(pana, a + de.length)
  if (a < 0 || b < 0) throw new Error('extragere esuata: ' + de)
  return txt.slice(a, b)
}
// obiectele 20270110a de care depinde fn_cf_intra_stoc: tabelele noi + functiile *_intern (VERBATIM), apoi fn_cf_intra_stoc VERBATIM
const OBIECTE_110 = felie(MIG_110, 'CREATE TABLE public.comenzi_furnizor_intentii (', '-- trigger: orice ie')
const INTRA_STOC_110 = felie(MIG_110, 'CREATE FUNCTION public.fn_cf_intra_stoc(', '-- 6.3 Returul')

let esec = 0, nrOk = 0
const ok = (cond, msg) => { if (cond) { nrOk++; console.log('  OK  ' + msg) } else { esec++; console.log('  NU  ' + msg) } }
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const OWN = u(1), ACH = u(4)
const PROIECT = 7   // proiectul comenzilor cu transport direct la santier (fara FK in schelet, ca pe productie)
const MD5_STOC_VECHI = 'ff1eb257aab2118afe9a34dfd0250d67', MD5_STOC_NOU = md5(corpStocNou())
const SIG_STOC = 'public.fn_cf_intra_stoc(uuid, bigint, numeric, boolean)'

const SCHELET = `
${SCHELET_110}
ALTER TABLE public.comenzi_furnizor_linii ADD COLUMN intrare_reconciliata boolean NOT NULL DEFAULT false;
${OBIECTE_110}
${INTRA_STOC_110}
REVOKE ALL ON FUNCTION ${SIG_STOC} FROM PUBLIC, anon, service_role;
-- date sintetice: owner, achizitii; comenzi pe monede / preturi (toate 'emisa', fara servicii; CMD_ANULATA_EUR / CMD_SERVICII_EUR = neeligibile)
INSERT INTO public.profiles (id, is_owner, can_process_achizitii, role) VALUES ('${OWN}', true, false, 'superadmin'), ('${ACH}', false, true, 'achizitii');
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${ACH}', 'achizitii', 'editor');
INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status, este_servicii, proiect_id) VALUES
  ('CMD_EUR', 'sediu', 'EUR', 'emisa', false, NULL), ('CMD_RON', 'sediu', 'RON', 'emisa', false, NULL), ('CMD_LEI', 'sediu', ' lei ', 'emisa', false, NULL),
  ('CMD_GOL', 'sediu', ' ', 'emisa', false, NULL), ('CMD_EUR_FARA_PRET', 'sediu', 'EUR', 'emisa', false, NULL),
  ('CMD_eur', 'sediu', ' eur ', 'emisa', false, NULL), ('CMD_ANULATA_EUR', 'sediu', 'EUR', 'anulata', false, NULL), ('CMD_SERVICII_EUR', 'sediu', 'EUR', 'emisa', true, NULL),
  -- acelasi reper MAT_ZERO: 100 buc x 100 lei (RON), apoi 100 buc gratuite (0 EUR) la sediu, apoi 100 buc gratuite (0 EUR) cu transport direct la santier
  ('CMD_ZERO_RON', 'sediu', 'RON', 'emisa', false, NULL), ('CMD_ZERO_EUR', 'sediu', 'EUR', 'emisa', false, NULL), ('CMD_ZERO_EUR_TR', 'santier', 'EUR', 'emisa', false, ${PROIECT});
INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, cantitate_primita, pret_unitar, intrare_reconciliata)
  SELECT c.id, CASE WHEN c.numar_comanda LIKE 'CMD_ZERO%' THEN 'MAT_ZERO' ELSE 'MAT_' || c.numar_comanda END, 'buc',
         CASE WHEN c.numar_comanda LIKE 'CMD_ZERO%' THEN 100 ELSE 10 END, CASE WHEN c.numar_comanda LIKE 'CMD_ZERO%' THEN 100 ELSE 10 END,
         CASE WHEN c.numar_comanda = 'CMD_EUR_FARA_PRET' THEN NULL WHEN c.numar_comanda = 'CMD_ZERO_RON' THEN 100 WHEN c.numar_comanda LIKE 'CMD_ZERO%' THEN 0 ELSE 12.5 END, true
    FROM public.comenzi_furnizor c ORDER BY c.id;
`

const runner = async (db, nume, text) => {
  try {
    await db.exec(`BEGIN ISOLATION LEVEL READ COMMITTED; SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);\n${text}\nCOMMIT;`)
    return { ok: true }
  } catch (e) { try { await db.exec('ROLLBACK') } catch { /* deja inchisa */ } return { ok: false, err: e.message } }
}
const aplica = (db, t = MIG) => runner(db, NUME, t)
const revino = (db, t = REV) => runner(db, NUME + '_ROLLBACK', t)
async function baza() { const db = await PGlite.create(); await db.exec(SCHELET); return db }

// apel ca din ecran: conexiunea PostgREST (SET ROLE), JWT-ul utilizatorului
async function caRol(db, rol, sub, sql) {
  await db.exec(`SET ROLE ${rol}; SELECT set_config('request.jwt.claim.sub', '${sub || ''}', false);`)
  try { return { rows: (await db.query(sql)).rows } } catch (e) { return { err: e.message, code: e.code } }
  finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`) }
}
// atr = atributele din afara corpului pe care CREATE OR REPLACE le rescrie (argumente + valori implicite, tipul intors, STRICT, PARALLEL, LEAKPROOF, COST, ROWS)
const functie = async (db, sig = SIG_STOC) => (await db.query(`SELECT p.oid::text AS oid, md5(replace(p.prosrc, chr(13), '')) AS m, p.prosecdef AS d,
  p.proconfig::text AS cfg, pg_get_userbyid(p.proowner) AS owner,
  concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) AS atr,
  (SELECT array_agg(x ORDER BY x COLLATE "C") FROM (SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
     FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) q) AS acl
  FROM pg_proc p WHERE p.oid = to_regprocedure('${sig}')`)).rows[0]
const alteFunctii = async db => (await db.query(`SELECT 'f' || count(*) || ':' || coalesce(md5(string_agg(concat_ws(':', p.oid::regprocedure::text, md5(p.prosrc), p.prosecdef,
  coalesce(p.proconfig::text, '-'), coalesce(p.proacl::text, '-'), pg_get_userbyid(p.proowner), p.provolatile, p.prokind, p.proisstrict, p.proparallel,
  pg_get_function_arguments(p.oid)), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")), '-') AS a
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> to_regprocedure('${SIG_STOC}')`)).rows[0].a
const ACL_STOC = ['authenticated|EXECUTE', 'postgres|EXECUTE']
const ATR_STOC = 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false|jsonb|f|u|f|100|0'
// intrarea in stoc ca achizitii, pe linia comenzii date; intoarce miscarea scrisa si pozitia de stoc a reperului (la sediu, implicit)
async function intraStoc(db, numarComanda, cant = 1, transfer = false) {
  const l = (await db.query(`SELECT l.id, l.denumire FROM public.comenzi_furnizor_linii l JOIN public.comenzi_furnizor c ON c.id = l.comanda_furnizor_id WHERE c.numar_comanda = '${numarComanda}'`)).rows[0]
  const r = await caRol(db, 'authenticated', ACH, `SELECT public.fn_cf_intra_stoc(gen_random_uuid(), ${l.id}, ${cant}, ${transfer}) AS r`)
  if (r.err) return { err: r.err }
  const m = (await db.query(`SELECT pret_unitar, motiv FROM public.stocuri_miscari WHERE id = ${r.rows[0].r.miscare_id}`)).rows[0]
  const s = (await db.query(`SELECT cost_mediu, cantitate FROM public.stocuri WHERE material_denumire = '${l.denumire}' AND locatie_tip = 'sediu'`)).rows[0]
  return { pret: m.pret_unitar, motiv: m.motiv, cost_mediu: s?.cost_mediu ?? null, cantitate: s?.cantitate ?? null, transfer_id: r.rows[0].r.transfer_id }
}
const stocProiect = async (db, material) => (await db.query(`SELECT cost_mediu, cantitate FROM public.stocuri WHERE material_denumire = '${material}' AND locatie_tip = 'proiect' AND locatie_id = ${PROIECT}`)).rows[0] ?? null
const transferIn = async (db, transferId) => (await db.query(`SELECT pret_unitar FROM public.stocuri_miscari WHERE tip = 'transfer_in' AND ref_tip = 'transfer' AND ref_id = ${transferId}`)).rows[0] ?? null
// scenariul P1 (Astra r63): stoc existent 100 x 100 lei, apoi 100 gratuite (0 EUR) la sediu, apoi 100 gratuite (0 EUR) cu transport direct la santier
async function scenariulZero(db) {
  const a = await intraStoc(db, 'CMD_ZERO_RON', 100)
  const b = await intraStoc(db, 'CMD_ZERO_EUR', 100)
  const c = await intraStoc(db, 'CMD_ZERO_EUR_TR', 100, true)
  const p = await stocProiect(db, 'MAT_ZERO'), t = c.transfer_id ? await transferIn(db, c.transfer_id) : null
  return { a, b, c, p, t }
}
// asteptarile scenariului vin din aritmetica (nu din cod): sediu 100 x 100 -> + 100 x 0 = 200 buc, cost 50 -> + 100 x 0 = 300 buc, cost 33.33...,
// apoi - 100 (transfer) = 200 buc la sediu; proiectul primeste 100 buc la costul sursei (cost 33.33...; transfer_in cu acelasi pret)
// (valorile numerice vin ca text din PGlite; se compara numeric, cu 4 zecimale la costul mediu)
const n4 = v => v === null || v === undefined ? 'NULL' : Number(v).toFixed(4)
const zeroCorect = z => !z.a.err && !z.b.err && !z.c.err && n4(z.a.pret) === '100.0000' && n4(z.a.cost_mediu) === '100.0000' && n4(z.b.pret) === '0.0000' && n4(z.b.cost_mediu) === '50.0000'
  && n4(z.b.cantitate) === '200.0000' && n4(z.c.pret) === '0.0000' && n4(z.c.cost_mediu) === '33.3333' && n4(z.c.cantitate) === '200.0000'
  && !!z.p && n4(z.p.cantitate) === '100.0000' && n4(z.p.cost_mediu) === '33.3333' && !!z.t && n4(z.t.pret_unitar) === '33.3333'
  && !/fara curs/.test(z.b.motiv) && !/fara curs/.test(z.c.motiv)
const zeroText = z => `sediu: ${z.a.cost_mediu} -> ${z.b.cost_mediu} -> ${z.c.cost_mediu} (${z.c.cantitate} buc), proiect: ${z.p?.cantitate} buc la ${z.p?.cost_mediu}, transfer_in ${z.t?.pret_unitar}`

console.log('t0 runner + preflight (refuzuri fara nicio schimbare)')
{
  ok(MIG.includes(`'${MD5_STOC_NOU}'`) && REV.includes(`'${MD5_STOC_NOU}'`) && CLONA.includes(MD5_STOC_NOU), `constanta c_stoc_nou = md5 al corpului nou (${MD5_STOC_NOU})`)
  const db = await baza()
  const s0 = await functie(db)
  ok(s0.m === MD5_STOC_VECHI && s0.d && s0.owner === 'postgres' && egal(s0.acl, ACL_STOC) && s0.atr === ATR_STOC, `catalogul probei: fn_cf_intra_stoc = corpul 20270110a, DEFINER, postgres, ACL {postgres, authenticated}, atributele de azi (${s0.atr})`)
  ok(!(await runner(db, 'alt_nume', MIG)).ok, 'fara marcajul corect = refuz (garda)')
  ok(egal(await functie(db), s0), '... nimic schimbat')
  const REFUZURI = [
    ['intrarea in stoc cu valoarea implicita schimbata (DEFAULT true, corp identic)', INTRA_STOC_110.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION').replace('p_transfer_proiect boolean DEFAULT false', 'p_transfer_proiect boolean DEFAULT true'), /fn_cf_intra_stoc nu e in forma din 20270110a/],
    ['intrarea in stoc STRICT (corp identic)', `ALTER FUNCTION ${SIG_STOC} STRICT`, /fn_cf_intra_stoc nu e in forma din 20270110a/],
    ['intrarea in stoc PARALLEL SAFE (corp identic)', `ALTER FUNCTION ${SIG_STOC} PARALLEL SAFE`, /fn_cf_intra_stoc nu e in forma din 20270110a/],
    ['intrarea in stoc INVOKER', `ALTER FUNCTION ${SIG_STOC} SECURITY INVOKER`, /fn_cf_intra_stoc nu e in forma din 20270110a/],
    ['intrarea in stoc cu alt corp', INTRA_STOC_110.replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION').replace("'Predare în stoc '", "'Predare in stoc '"), /fn_cf_intra_stoc nu e in forma din 20270110a/],
    ['intrarea in stoc cu drept pentru service_role', `GRANT EXECUTE ON FUNCTION ${SIG_STOC} TO service_role`, /drepturile pe fn_cf_intra_stoc nu sunt cele din 20270110a/],
    ['intrarea in stoc fara drept pentru authenticated', `REVOKE EXECUTE ON FUNCTION ${SIG_STOC} FROM authenticated`, /drepturile pe fn_cf_intra_stoc nu sunt cele din 20270110a/],
    ['moneda comenzii nullable', 'ALTER TABLE public.comenzi_furnizor ALTER COLUMN moneda DROP NOT NULL', /coloanele comenzi \/ stoc nu sunt cele asteptate/]
  ]
  for (const [nume, sql, re] of REFUZURI) {
    const d = await baza(); await d.exec(sql)
    const inainte = await functie(d)
    const r = await aplica(d)
    ok(!r.ok && re.test(r.err) && egal(await functie(d), inainte), `${nume}: refuz, nimic schimbat (${(r.err || 'TRECE').slice(0, 90)})`)
  }
  const d2 = await baza()
  const alte0 = await alteFunctii(d2)
  ok((await aplica(d2)).ok, 'aplicare prin runner')
  ok(await alteFunctii(d2) === alte0, '... restul functiilor din public neschimbate')
  const a2 = await aplica(d2)
  ok(!a2.ok && /nu e in forma din 20270110a/.test(a2.err), 'a doua aplicare = refuz (corpul nu mai e cel de azi)')
}

console.log('t2 intrarea in stoc: pretul in valuta nu mai intra ca lei; pretul 0 ramane 0 (stoc existent + transfer)')
{
  const m = await baza()
  const b0 = await intraStoc(m, 'CMD_EUR')
  ok(b0.pret === '12.5' && b0.cost_mediu === '12.5', `BUG REPRODUS (corpul 20270110a): comanda EUR -> pretul 12.5 EUR scris ca lei, cost mediu 12.5 (${b0.err || b0.pret})`)
  // reperul: corpul DE AZI pe scenariul cu pret 0 (stoc existent + transfer) = aritmetica; migrarea trebuie sa dea EXACT la fel (P1, Astra r63)
  const z0 = await scenariulZero(m)
  ok(zeroCorect(z0), `reper (corpul de azi): 100 x 100 lei + 100 x 0 EUR -> cost mediu 50; + 100 x 0 EUR cu transport direct -> 33.33, proiectul la costul sursei (${zeroText(z0)})`)
  ok((await aplica(m)).ok, 'migrarea aplicata')
  const eur = await intraStoc(m, 'CMD_EUR_FARA_PRET')
  ok(!eur.err && eur.pret === null && eur.motiv === 'Predare în stoc CMD_EUR_FARA_PRET', `EUR fara pret pe linie: pret NULL, motivul simplu (${eur.err || eur.motiv})`)
  const e2 = await intraStoc(m, 'CMD_EUR')
  ok(!e2.err && e2.pret === null && e2.motiv === 'Predare în stoc CMD_EUR - pret 12.5 EUR / buc, fara curs: cost necunoscut in lei',
    `EUR cu pret: pretul miscarii NULL, pretul in valuta in motiv (${e2.err || e2.motiv})`)
  ok(e2.cost_mediu === '12.5', '... costul mediu ramane cel vechi (intrarea fara pret nu-l schimba), nu se inventeaza un curs')
  const ron = await intraStoc(m, 'CMD_RON')
  ok(!ron.err && ron.pret === '12.5' && ron.motiv === 'Predare în stoc CMD_RON' && ron.cost_mediu === '12.5', `RON: pretul liniei trece ca azi (${ron.err || ron.pret})`)
  const lei = await intraStoc(m, 'CMD_LEI')
  ok(!lei.err && lei.pret === '12.5' && lei.motiv === 'Predare în stoc CMD_LEI', `" lei " (litere mici, spatii): tot lei (${lei.err || lei.pret})`)
  const gol = await intraStoc(m, 'CMD_GOL')
  ok(!gol.err && gol.pret === null && gol.motiv === 'Predare în stoc CMD_GOL - pret 12.5 moneda necunoscuta / buc, fara curs: cost necunoscut in lei',
    `moneda goala: pret NULL, "moneda necunoscuta" in motiv (${gol.err || gol.motiv})`)
  const s1 = await functie(m)
  ok(s1.m === MD5_STOC_NOU && egal(s1.acl, ACL_STOC) && s1.atr === ATR_STOC, 'fn_cf_intra_stoc: corpul livrat, drepturile si atributele (valoarea implicita p_transfer_proiect = false) neschimbate')
  // P1: pretul 0 pe o baza NOUA, dupa migrare: identic cu reperul de mai sus (stoc existent 100 x 100 lei, gratuit la sediu, gratuit cu transport)
  const m2 = await baza(); ok((await aplica(m2)).ok, 'migrarea aplicata (baza a doua, pentru scenariul cu pret 0)')
  const z1 = await scenariulZero(m2)
  ok(zeroCorect(z1), `P1 dupa migrare: 100 x 100 lei + 100 x 0 EUR -> cost mediu 50 (nu 100); + 100 x 0 EUR cu transport direct -> 33.33; proiectul 100 buc la 33.33 (${zeroText(z1)})`)
  ok(z1.b.motiv === 'Predare în stoc CMD_ZERO_EUR' && z1.c.motiv === 'Predare în stoc CMD_ZERO_EUR_TR', 'pretul 0 in EUR: fara marcajul "fara curs" (nu e un pret necunoscut, e gratuit)')
  ok(egal([z0.b.cost_mediu, z0.c.cost_mediu, z0.p?.cost_mediu, z0.t?.pret_unitar], [z1.b.cost_mediu, z1.c.cost_mediu, z1.p?.cost_mediu, z1.t?.pret_unitar]), 'paritate corp de azi / corp nou pe pretul 0: aceleasi costuri la sediu, proiect si pe transfer_in')
}

console.log('t3 revenirea: corpul de azi la loc (verbatim), refuzuri la deriva')
{
  const d = await baza()
  const s0 = await functie(d), alte0 = await alteFunctii(d)
  ok((await aplica(d)).ok, 'aplicare')
  const r = await revino(d)
  ok(r.ok, `revenire (${r.err || 'ok'})`)
  const s1 = await functie(d)
  ok(egal(s1, s0) && s1.m === MD5_STOC_VECHI && s1.atr === ATR_STOC, 'fn_cf_intra_stoc = EXACT starea de dinainte (oid, corpul 20270110a, DEFINER, search_path, drepturi, valoarea implicita a argumentului)')
  ok(await alteFunctii(d) === alte0, 'restul functiilor din public neschimbate dupa aplicare + revenire')
  const e = await intraStoc(d, 'CMD_EUR')
  ok(e.pret === '12.5', 'martor: corpul de azi scrie din nou pretul EUR ca lei')
  ok(!(await revino(d)).ok, 'a doua revenire = refuz')
  ok((await aplica(d)).ok, 'reaplicare dupa revenire')
  const DERIVE = [
    ['corpul intrarii in stoc schimbat dupa aplicare', MIG.slice(MIG.indexOf(ANTET_STOC_OR), MIG.indexOf('-- --- Postconditii')).replace('fara curs: cost necunoscut in lei', 'fara curs')],
    ['drept in plus pe intrarea in stoc', `GRANT EXECUTE ON FUNCTION ${SIG_STOC} TO service_role`],
    ['intrarea in stoc INVOKER dupa aplicare', `ALTER FUNCTION ${SIG_STOC} SECURITY INVOKER`],
    // schimbari de contract fara schimbarea corpului: revenirea NU le suprascrie (review r2)
    ['valoarea implicita p_transfer_proiect schimbata dupa aplicare (corp identic)', MIG.slice(MIG.indexOf(ANTET_STOC_OR), MIG.indexOf('-- --- Postconditii')).replace('p_transfer_proiect boolean DEFAULT false', 'p_transfer_proiect boolean DEFAULT true')],
    ['intrarea in stoc facuta STRICT dupa aplicare', `ALTER FUNCTION ${SIG_STOC} STRICT`]
  ]
  for (const [nume, sql] of DERIVE) {
    const x = await baza(); await aplica(x); await x.exec(sql)
    const inainte = await functie(x)
    const rr = await revino(x)
    ok(!rr.ok && /nu e cea livrata de 20270319a/.test(rr.err) && egal(await functie(x), inainte),
      `deriva (${nume}) = revenirea refuza, functia ramane (${(rr.err || 'TRECE').slice(0, 80)})`)
  }
}

console.log('t4 mutanti de cod (fiecare trebuie prins comportamental; autorul recalculeaza amprentele)')
const MUTANTI = [
  ['EUR trece pretul ca lei', s => s.replace("IN ('RON', 'LEI') THEN", "IN ('RON', 'LEI', 'EUR') THEN")],
  ['fara marcajul din motiv', s => s.replace("'Predare în stoc ' || v_cf.numar_comanda || v_marcaj,", "'Predare în stoc ' || v_cf.numar_comanda,")],
  ['pretul 0 tratat ca necunoscut (P1 din r63)', s => s.replace('  IF v_l.pret_unitar = 0 THEN\n    v_pret_lei := 0;\n  ELSIF upper', '  IF upper')],
  ['pretul 0 cu marcaj "fara curs" (nu e pret necunoscut)', s => s.replace("    v_pret_lei := 0;\n  ELSIF", "    v_pret_lei := 0; v_marcaj := ' - fara curs: cost necunoscut in lei';\n  ELSIF")],
  ['lei scris cu litere mici nu mai e lei', s => s.replace("upper(btrim(coalesce(v_cf.moneda, '')))", "btrim(coalesce(v_cf.moneda, ''))")],
  ['drept in plus dat de migrare (service_role)', s => s.replace('-- --- Postconditii', `GRANT EXECUTE ON FUNCTION ${SIG_STOC} TO service_role;\n-- --- Postconditii`)]
]
// amprenta corpului dintr-o migrare (mutanta); reamprenteaza(t, sursa) o scrie in textul t (migrarea insasi sau proba pe clona)
const amprenta = sursa => {
  const corpS = sursa.slice(sursa.indexOf(ANTET_STOC_OR), sursa.indexOf('-- --- Postconditii'))
  return md5(corpS.slice(corpS.indexOf('AS $f$') + 6, corpS.indexOf('$f$;')))
}
const reamprenteaza = (t, sursa = t) => t.split(`'${MD5_STOC_NOU}'`).join(`'${amprenta(sursa)}'`)
async function scenariiPrind(t) {
  const d = await baza()
  const a = await aplica(d, t)
  if (!a.ok) return 'aplicare refuzata'
  const e = await intraStoc(d, 'CMD_EUR'); if (e.err || e.pret !== null || !/fara curs: cost necunoscut in lei/.test(e.motiv || '')) return 'EUR: pret / motiv gresit'
  const r = await intraStoc(d, 'CMD_RON'); if (r.err || r.pret !== '12.5') return 'RON: pretul nu trece'
  const l = await intraStoc(d, 'CMD_LEI'); if (l.err || l.pret !== '12.5') return '" lei ": pretul nu trece'
  const z = await scenariulZero(d); if (!zeroCorect(z)) return `pret 0: ${zeroText(z)}`
  return null
}
for (const [nume, f] of MUTANTI) {
  const t0 = f(MIG)
  if (t0 === MIG) { ok(false, `mutant ${nume}: inlocuirea nu s-a aplicat`); continue }
  const prins = await scenariiPrind(reamprenteaza(t0))
  // GRANT-ul e in afara corpului: acolo postconditia migrarii e chiar garda (aplicare refuzata = prins)
  ok(/drept in plus/.test(nume) ? prins === 'aplicare refuzata' : (prins !== null && prins !== 'aplicare refuzata'), `mutant ${nume}: prins (${prins})`)
}
ok((await scenariiPrind(MIG)) === null, 'migrarea nemodificata trece toate scenariile (martor)')

console.log('t5 proba pe clona (supabase/tests) rulata aici, dupa aplicare; mutantii prinsi de ea')
{
  const BRUT = readFileSync(join(ROOT, `supabase/tests/${NUME}_clona.sql`))
  ok(!BRUT.includes(13) && BRUT.every(o => o < 128), 'scriptul de clona: ASCII (fara BOM), fara CR')
  const text = CLONA.replace(/^\\set .*$/m, '')
  const ruleaza = async (d, txt = text) => {
    const note = []
    try { await d.exec(txt, { onNotice: n => note.push(n.message) }); return { note } }
    catch (e) { await d.exec('ROLLBACK').catch(() => {}); return { err: e.message, note } }
  }
  const poza = async d => (await d.query(`SELECT jsonb_build_object('m', (SELECT count(*) FROM public.stocuri_miscari), 's', (SELECT count(*) FROM public.stocuri),
    'l', (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM public.comenzi_furnizor_linii x)) AS p`)).rows[0].p
  const d = await baza(); await aplica(d)
  const p0 = await poza(d)
  const r = await ruleaza(d)
  const gata = x => !x.err && x.note.some(n => /^OK B EUR/.test(n)) && x.note.some(n => /^OK B RON/.test(n)) && x.note.some(n => /^OK B ZERO: pretul miscarii 0 /.test(n))
  ok(gata(r), `clona: B EUR, B RON, B ZERO trec (${r.err || r.note.filter(n => /^(OK|NEACOPERIT)/.test(n)).join(' | ')})`)
  ok(egal(await poza(d), p0), 'clona: ROLLBACK, nicio urma (miscari, stocuri, linii)')
  const c = await baza()
  ok(/nu e aplicata/.test((await ruleaza(c)).err || ''), 'clona fara migrare = oprire cu mesaj clar')
  // mutantii: proba primeste amprenta MUTANTULUI (altfel ar cadea la "nu e aplicata", fara sa dovedeasca nimic) si trebuie sa pice pe
  // scenariul COMPORTAMENTAL al mutantului, nu pe o preconditie (review r2)
  const PRINDE = [['EUR trece pretul ca lei', /^PROBA B EUR: miscarea are pret/], ['pretul 0 tratat ca necunoscut (P1 din r63)', /^PROBA B ZERO: miscarea are pret NULL/],
    ['pretul 0 cu marcaj "fara curs" (nu e pret necunoscut)', /^PROBA B ZERO: miscarea are pret 0/]]
  for (const [nume, re] of PRINDE) {
    const tm = reamprenteaza(MUTANTI.find(m => m[0] === nume)[1](MIG))
    const x = await baza(); const ax = await aplica(x, tm)
    const rx = ax.ok ? await ruleaza(x, reamprenteaza(text, tm)) : { err: 'aplicare refuzata' }
    ok(ax.ok && !!rx.err && !/nu e aplicata/.test(rx.err) && re.test(rx.err), `clona prinde mutantul ${nume} pe scenariul lui (${(rx.err || 'TRECE').slice(0, 80)})`)
  }
  // martor: cu amprenta adaptata, o migrare NEmutanta trece proba (adaptarea in sine nu produce esecul)
  { const x = await baza(); await aplica(x); ok(gata(await ruleaza(x, reamprenteaza(text, MIG))), 'martor: proba cu amprenta recalculata din migrarea nemodificata trece') }
  // B la proba (review r3): comenzile neeligibile (anulata / servicii) nu sunt alese; ordinea inversa alege linia 'CMD_eur' (moneda scrisa
  // cu litere mici, cu spatii) si proba o accepta (moneda din motiv = cea de pe comanda); miscarea absenta sau motivul NULL = esec, nu "OK"
  const SEL = 'ORDER BY l.id LIMIT 1;\n    IF v_l.id IS NULL THEN'
  { const x = await baza(); await aplica(x)
    const rx = await ruleaza(x, text.replace(SEL, 'ORDER BY l.id DESC LIMIT 1;\n    IF v_l.id IS NULL THEN'))
    // CMD_ANULATA_EUR / CMD_SERVICII_EUR au id-uri mai mari decat CMD_eur: in ordine inversa ar fi alese primele daca filtrul de eligibilitate lipsea;
    // CMD_ZERO_EUR* (pret 0) nu pot fi alese pentru cazul EUR (pretul 0 e cazul ZERO)
    ok(gata(rx) && rx.note.some(n => /^OK B EUR: pretul miscarii NULL .* \(comanda CMD_eur\)$/.test(n)), `clona B: selectia inversa sare peste comenzile anulata / servicii / pret 0, alege CMD_eur si accepta moneda ' eur ' (${rx.err || rx.note.filter(n => /^OK B/.test(n)).join(' | ')})`) }
  { const x = await baza(); await aplica(x)
    const rx = await ruleaza(x, text.replace("WHERE sm.id = (v_r ->> 'miscare_id')::bigint;", 'WHERE sm.id = -1;'))
    ok(!!rx.err && /PROBA B EUR: miscarea .* nu exista/.test(rx.err), `clona B: miscarea absenta = esec, nu OK (${(rx.err || 'TRECE').slice(0, 70)})`) }
  { const x = await baza(); await aplica(x)
    const rx = await ruleaza(x, text.replace('SELECT sm.pret_unitar, sm.motiv INTO v_m', 'SELECT sm.pret_unitar, NULL::text AS motiv INTO v_m'))
    ok(!!rx.err && /PROBA B EUR: miscarea are pret NULL \/ motiv "NULL"/.test(rx.err), `clona B: motiv NULL = esec, nu OK (${(rx.err || 'TRECE').slice(0, 70)})`) }
  { const x = await baza(); await aplica(x)
    const rx = await ruleaza(x, text.replace('SELECT sm.pret_unitar, sm.motiv INTO v_m', 'SELECT NULL::numeric AS pret_unitar, sm.motiv INTO v_m'))
    ok(!!rx.err && /PROBA B RON: miscarea are pret NULL/.test(rx.err), `clona B: pret NULL la RON = esec, nu OK (${(rx.err || 'TRECE').slice(0, 70)})`) }
}

console.log('t6 previzualizarea (doar citire) listeaza doar miscarile vechi cu pret efectiv gresit')
{
  const d = await baza()
  await intraStoc(d, 'CMD_EUR'); await intraStoc(d, 'CMD_RON'); await intraStoc(d, 'CMD_ZERO_EUR', 1)   // corpul 20270110a: EUR 12.5 scris ca lei (de corectat); 0 EUR = 0 (corect)
  await aplica(d)
  await intraStoc(d, 'CMD_eur')   // dupa migrare: pret NULL, "cost necunoscut" (nu e istoric gresit)
  const m0 = (await d.query('SELECT count(*)::int AS c FROM public.stocuri_miscari')).rows[0].c
  let rez = null, err = null
  try { rez = await d.exec(PREV.replace(/^\\set .*$/m, '')) } catch (e) { err = e.message }
  ok(!err, `previzualizarea ruleaza fara eroare (${err || 'ok'})`)
  const tabele = (rez || []).map(x => x.rows || [])
  const detaliu = tabele.filter(r => r.length && 'pret_scris_ca_lei' in r[0])[0] || []
  ok(detaliu.length === 1 && detaliu[0].moneda === 'EUR' && detaliu[0].pret_scris_ca_lei === '12.5' && detaliu[0].numar_comanda === 'CMD_EUR',
    `detaliul listeaza exact miscarea EUR scrisa ca lei: nu pe cea RON, nu pretul 0, nu miscarea noua cu pret NULL (${detaliu.length} randuri)`)
  const sumar = tabele.filter(r => r.length && 'cu_pret_gresit' in r[0])[0] || []
  const s = Object.fromEntries(sumar.map(r => [r.moneda, r]))
  const nr = v => v === null || v === undefined ? null : Number(v)
  ok(!!s.EUR && nr(s.EUR.miscari) === 2 && nr(s.EUR.cu_pret_gresit) === 1 && nr(s.EUR.cu_pret_zero) === 1 && nr(s.EUR.fara_pret) === 0 && nr(s.EUR.valoare_scrisa_gresit_ca_lei) === 12.5
    && !!s.eur && nr(s.eur.miscari) === 1 && nr(s.eur.cu_pret_gresit) === 0 && nr(s.eur.fara_pret) === 1 && s.eur.valoare_scrisa_gresit_ca_lei === null,
    `sumarul separa pretul gresit / pretul 0 / fara pret (EUR: ${JSON.stringify(s.EUR)}; eur: ${JSON.stringify(s.eur)})`)
  ok((await d.query('SELECT count(*)::int AS c FROM public.stocuri_miscari')).rows[0].c === m0, 'nimic scris')
}

console.log(`\n${nrOk} OK, ${esec} NU`)
process.exit(esec ? 1 : 0)
