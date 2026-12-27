// Proba LOCALA a migrarii 20270325a (cursul comenzilor in alta moneda; intrarea in stoc in lei) pe PGlite 0.4.x (PG 17) - NU atinge nicio baza reala.
// Baza "de azi": pornirea din supabase/tests/pglite/20270312a_chat_web_baza.mjs (postgres NOSUPERUSER + BYPASSRLS, rolurile API, auth.uid()
// din claim) + scheletul 20270320a (supabase/tests/fixtures/20270325a_schelet_320.sql: cele 18 tabele din exportul productiei, politicile,
// predicatele, functiile 20270110a verbatim, fn_cf_intra_stoc din export) + migrarea 20270320a (fixtura verbatim, sha256 = cea instalata pe
// productie 27.12.2026) aplicata prin runner + corpul EXACT din productie al trigger-ului de cost mediu (fn_stocuri_aplica_miscare) +
// protectia liniilor din 20270110a (fn_cfl_protectie, verbatim). Date sintetice: owner, un cont Achizitii (bifa + modul), un viewer pe modul,
// comenzi vechi in EUR fara curs (mostenirea), o comanda veche in RON.
// Asteptarile vin din aritmetica si din decizia owner-ului (27.12.2026), nu din codul testat: 100 x 10 EUR la curs 5 = 5.000 lei; + 1 x 200 RON
// = 5.200 lei (nu 20.200); + 100 gratuite = tot 5.200 lei; 3.3333 EUR x 4.9871 = 16.6235 lei (o singura rotunjire, 4 zecimale).
// Sectiuni: t0 preflight (refuzuri fara nicio schimbare), t1 aplicarea, t2 comportamentul (regula serverului + intrarea in stoc), t3 revenirea
// (starea exacta de dinainte; refuzuri la deriva si la date), t4 mutanti de cod (prinsi comportamental sau de postconditii), t5 proba pe clona
// (supabase/tests) rulata aici + mutantii prinsi de ea, t6 previzualizarea doar-citire.
// Rulare (din radacina): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4.6 && node scripts/pglite/test_achizitii_curs_valuta_local.mjs [t0..t6]
import { citeste, bazaChat, caRunner } from '../../supabase/tests/pglite/20270312a_chat_web_baza.mjs'
import { md5, corpStocNou, corpStocAzi, MD5_STOC_AZI, NUME, F_MIG, F_REV, F_CLONA, F_PREV, F_SCHELET_320, F_MIG_320, SIG_STOC, SIG_DOVADA, SIG_REGULA, SIG_TRIGGER,
  ANTET_STOC_OR, ANTET_DOVADA, ANTET_REGULA, ANTET_TRIGGER, corpDovada, corpRegula, corpTrigger, DEF_TRG_CURS,
  SIG_PROTEJATA, ANTET_PROTEJATA, corpProtejata, DEF_TRG_PROTEJATA } from '../achizitii/20270325a_corpuri.mjs'

process.on('uncaughtException', e => { console.log('EROARE NEASTEPTATA: ' + e.message); process.exit(1) })
process.on('unhandledRejection', e => { console.log('EROARE NEASTEPTATA: ' + (e && e.message)); process.exit(1) })
const alese = process.argv.slice(2)
const ruleaza = t => alese.length === 0 || alese.includes(t)
let esec = 0, nrOk = 0
const ok = (c, m) => { nrOk++; if (c) console.log('  OK  ' + m); else { esec++; console.log('  NU  ' + m) } }
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const n4 = v => v === null || v === undefined ? 'NULL' : Number(v).toFixed(4)
const n2 = v => v === null || v === undefined ? 'NULL' : Number(v).toFixed(2)

const MIG = citeste(F_MIG), REV = citeste(F_REV), CLONA = citeste(F_CLONA), PREV = citeste(F_PREV)
const SCHELET_320 = citeste(F_SCHELET_320), MIG_320 = citeste(F_MIG_320)
const APLICA_AZI = citeste('supabase/tests/fixtures/20270325a_fn_stocuri_aplica_miscare_azi.sql')
const MIG_110 = citeste('supabase/migrations/20270110a_achizitii_retur_furnizor.sql')
const felie = (txt, de, pana) => {
  const a = txt.indexOf(de), b = txt.indexOf(pana, a + de.length)
  if (a < 0 || b < 0) throw new Error('extragere esuata: ' + de)
  return txt.slice(a, b)
}
// protectia liniilor (20270110a, verbatim): cantitatile se scriu doar prin RPC; marcajul mostenirii il pune serverul
const PROTECTIE_110 = felie(MIG_110, 'CREATE FUNCTION public.fn_cfl_protectie()', '-- trigger: retururile se schimb')
  + 'CREATE TRIGGER trg_cfl_protectie BEFORE INSERT OR UPDATE ON public.comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION public.fn_cfl_protectie();\n'
const MD5_STOC_NOU = md5(corpStocNou()), MD5_DOVADA = md5(corpDovada()), MD5_REGULA = md5(corpRegula()), MD5_TRIGGER = md5(corpTrigger()), MD5_PROTEJATA = md5(corpProtejata())
const SIG_TRANSFER_INTERN = 'public.fn_transfer_executa_intern(text, bigint, text, bigint, text, jsonb)'

const U = i => `d0000000-0000-4000-8000-${String(i).padStart(12, '0')}`
const OWN = U(1), ACH = U(2), VIEW = U(3)
const PROIECT = 1
const DATE_AZI = `
INSERT INTO auth.users (id, email) SELECT ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'azi' || i || '@example.invalid' FROM generate_series(1, 3) i;
INSERT INTO public.profiles (id, email, name, role, is_owner, can_create_comenzi) VALUES
  ('${OWN}', 'azi1@example.invalid', 'OWNER AZI', 'superadmin', true, false),
  ('${ACH}', 'azi2@example.invalid', 'ACHIZITII AZI', 'manager', false, true),
  ('${VIEW}', 'azi3@example.invalid', 'VIEWER AZI', 'manager', false, false);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${ACH}', 'achizitii', 'editor'), ('${VIEW}', 'achizitii', 'viewer');
INSERT INTO public.executie_proiecte (nume) VALUES ('Proiect azi');
-- comenzile VECHI (dinaintea migrarii): EUR fara curs (cu / fara dovada de receptie; una cu linia la pret 0, una cu linia fara pret), RON;
-- fiecare cu o linie 10 buc x 12.5 (MOSTENIRE_EUR_0: x 0; MOSTENIRE_EUR_NULL: fara pret)
INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status, proiect_id) VALUES
  ('MOSTENIRE_EUR', 'sediu', 'EUR', 'receptionata', NULL), ('MOSTENIRE_EUR_2', 'sediu', 'EUR', 'in_tranzit', NULL), ('MOSTENIRE_EUR_3', 'sediu', 'EUR', 'receptionata', NULL),
  ('MOSTENIRE_EUR_0', 'sediu', 'EUR', 'receptionata', NULL), ('MOSTENIRE_EUR_NULL', 'sediu', 'EUR', 'receptionata', NULL),
  ('VECHE_RON', 'sediu', 'RON', 'emisa', NULL);
INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar)
  SELECT c.id, 'MAT_' || c.numar_comanda, 'buc', 10, CASE c.numar_comanda WHEN 'MOSTENIRE_EUR_0' THEN 0 WHEN 'MOSTENIRE_EUR_NULL' THEN NULL ELSE 12.5 END
    FROM public.comenzi_furnizor c ORDER BY c.id;
`
// ce are productia si scheletul 320 nu are (din exportul structurii reale, 27.12.2026): lista statusurilor comenzii, pe care migrarea o cere exact
const COMPLETARI_PROD = `ALTER TABLE public.comenzi_furnizor ADD CONSTRAINT comenzi_furnizor_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'in_aprobare'::text, 'emisa'::text, 'in_tranzit'::text, 'ajunsa'::text, 'receptionata'::text, 'in_stoc'::text, 'anulata'::text, 'respinsa'::text])));`
async function bazaAzi() {
  const db = await bazaChat({ schelet: SCHELET_320 })
  await db.exec(COMPLETARI_PROD)
  await caRunner(db, '20270320a_acces_bani_stoc_motorina', MIG_320)
  await db.exec(APLICA_AZI)
  await db.exec(PROTECTIE_110)
  await db.exec(DATE_AZI)
  await db.exec('RESET ROLE')
  return db
}
const runner = async (db, nume, text) => {
  try { await caRunner(db, nume, text); return { ok: true } } catch (e) { return { ok: false, err: e.message } }
}
const aplica = (db, t = MIG) => runner(db, NUME, t)
const revino = (db, t = REV) => runner(db, NUME + '_ROLLBACK', t)
// apel ca din ecran: conexiunea PostgREST (SET ROLE), JWT-ul utilizatorului; sub = '' inseamna fara JWT
async function caRol(db, rol, sub, sql) {
  await db.exec(`SET ROLE ${rol}; SELECT set_config('request.jwt.claim.sub', '${sub || ''}', false);`)
  try { return { rows: (await db.query(sql)).rows } } catch (e) { return { err: e.message, code: e.code } }
  finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`) }
}
const refuz = (r, cod, sqlstate) => !!r.err && r.err.startsWith(cod + ':') && (!sqlstate || r.code === sqlstate)
// starea comparata (revenirea trebuie sa o lase identica): functiile public (corp, atribute, drepturi, comentarii), coloanele / CHECK-urile /
// trigger-ele / politicile / drepturile comenzii, comentariile coloanelor; datele celor doua tabele de comenzi si ale stocului
async function stare(db) {
  await db.exec('RESET ROLE')
  return (await db.query(`SELECT
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || coalesce(p.proconfig::text, '-') || ':'
        || coalesce(p.proacl::text, '-') || ':' || pg_get_userbyid(p.proowner) || ':' || concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows)
        || ':' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C") FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) AS fn,
    (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-') || ':' || coalesce(col_description(a.attrelid, a.attnum), '-'), ',' ORDER BY a.attnum)
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = 'public.comenzi_furnizor'::regclass AND a.attnum > 0 AND NOT a.attisdropped) AS col,
    (SELECT string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname) FROM pg_constraint k WHERE k.conrelid = 'public.comenzi_furnizor'::regclass) AS con,
    (SELECT string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = 'public.comenzi_furnizor'::regclass AND NOT t.tgisinternal) AS trg,
    (SELECT string_agg(t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = 'public.comenzi_furnizor_linii'::regclass AND NOT t.tgisinternal) AS trgl,
    (SELECT string_agg(po.polname || ':' || po.polcmd::text || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ',' ORDER BY po.polname) FROM pg_policy po WHERE po.polrelid = 'public.comenzi_furnizor'::regclass) AS pol,
    (SELECT coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text FROM pg_class c WHERE c.oid = 'public.comenzi_furnizor'::regclass) AS acl,
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(x.*)::text, chr(30) ORDER BY row(x.*)::text), '')) FROM public.comenzi_furnizor_linii x) || '|' ||
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(x.*)::text, chr(30) ORDER BY row(x.*)::text), '')) FROM public.stocuri x) || '|' ||
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(x.*)::text, chr(30) ORDER BY row(x.*)::text), '')) FROM public.stocuri_miscari x) AS date`)).rows[0]
}
const difera = (a, b) => Object.keys(a).filter(k => a[k] !== b[k]).join(', ') || 'nimic'
const functie = async (db, sig = SIG_STOC) => (await db.query(`SELECT p.oid::text AS oid, md5(replace(p.prosrc, chr(13), '')) AS m, p.prosecdef AS d, p.provolatile AS v,
  p.proconfig::text AS cfg, pg_get_userbyid(p.proowner) AS owner,
  concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) AS atr,
  (SELECT array_agg(x ORDER BY x COLLATE "C") FROM (SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
     FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) q) AS acl
  FROM pg_proc p WHERE p.oid = to_regprocedure('${sig}')`)).rows[0] ?? null
const ACL_STOC = ['authenticated|EXECUTE', 'postgres|EXECUTE']
const ATR_STOC = 'p_cheie uuid, p_linie_id bigint, p_cantitate numeric, p_transfer_proiect boolean DEFAULT false|jsonb|f|u|f|100|0'

// --- ajutoare pe date -------------------------------------------------------------------------------------------------------------------------
const idComanda = async (db, nr) => (await db.query(`SELECT id FROM public.comenzi_furnizor WHERE numar_comanda = '${nr}'`)).rows[0]?.id ?? null
const idLinie = async (db, nr) => (await db.query(`SELECT l.id FROM public.comenzi_furnizor_linii l JOIN public.comenzi_furnizor c ON c.id = l.comanda_furnizor_id WHERE c.numar_comanda = '${nr}' ORDER BY l.id LIMIT 1`)).rows[0]?.id ?? null
const comanda = async (db, nr) => (await db.query(`SELECT c.id, c.status, c.moneda, c.curs_ron, c.persoana_contact FROM public.comenzi_furnizor c WHERE c.numar_comanda = '${nr}'`)).rows[0] ?? null
// o comanda noua ca din ecran (ca utilizatorul dat), cu o linie; intoarce id-ul sau eroarea
async function comandaNoua(db, cine, { nr, moneda, status = 'draft', curs = null, livrare = 'sediu', proiect = null, cant = 10, pret = 12.5, reper = null }) {
  const r = await caRol(db, 'authenticated', cine, `INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status, curs_ron, proiect_id)
    VALUES ('${nr}', '${livrare}', '${moneda}', '${status}', ${curs === null ? 'NULL' : curs}, ${proiect === null ? 'NULL' : proiect}) RETURNING id`)
  if (r.err) return r
  const id = r.rows[0].id
  const l = await caRol(db, 'authenticated', cine, `INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar)
    VALUES (${id}, '${reper || 'MAT_' + nr}', 'buc', ${cant}, ${pret === null ? 'NULL' : pret}) RETURNING id`)
  if (l.err) return l
  return { id, linie: l.rows[0].id }
}
const upd = (db, cine, id, set) => caRol(db, 'authenticated', cine, `UPDATE public.comenzi_furnizor SET ${set} WHERE id = ${id} RETURNING id`)
// intrarea in stoc ca utilizatorul dat; intoarce miscarea si pozitia de stoc a reperului
async function intraStoc(db, cine, linieId, cant, transfer = false) {
  const r = await caRol(db, 'authenticated', cine, `SELECT public.fn_cf_intra_stoc(gen_random_uuid(), ${linieId}, ${cant}, ${transfer}) AS r`)
  if (r.err) return { err: r.err, code: r.code }
  const m = (await db.query(`SELECT pret_unitar, motiv, material_denumire FROM public.stocuri_miscari WHERE id = ${r.rows[0].r.miscare_id}`)).rows[0]
  const s = (await db.query(`SELECT cantitate, cost_mediu, round(cantitate * cost_mediu, 2) AS valoare FROM public.stocuri WHERE material_denumire = '${m.material_denumire}' AND locatie_tip = 'sediu' AND locatie_id IS NULL`)).rows[0]
  return { pret: m.pret_unitar, motiv: m.motiv, cantitate: s?.cantitate ?? null, cost_mediu: s?.cost_mediu ?? null, valoare: s?.valoare ?? null, transfer_id: r.rows[0].r.transfer_id }
}
const poza = async db => (await db.query(`SELECT (SELECT count(*) FROM public.stocuri_miscari)::text || '|' || (SELECT count(*) FROM public.stocuri)::text || '|' ||
  (SELECT md5(coalesce(string_agg(row(l.*)::text, chr(30) ORDER BY l.id), '')) FROM public.comenzi_furnizor_linii l) AS p`)).rows[0].p
// scenariul 5.200 lei pe acelasi reper nou (ca Achizitii): EUR curs 5 (100 x 10) -> RON (1 x 200) -> EUR gratuit (100 x 0)
async function scenariul5200(db, cine, sufix = '') {
  const reper = 'MAT_5200' + sufix, rez = {}
  for (const [pas, moneda, curs, cant, pret] of [['EUR', 'EUR', 5, 100, 10], ['RON', 'RON', null, 1, 200], ['ZERO', 'EUR', 5, 100, 0]]) {
    const c = await comandaNoua(db, cine, { nr: `S5200_${pas}${sufix}`, moneda, status: 'emisa', curs, cant, pret, reper })
    if (c.err) return { err: `${pas}: ${c.err}` }
    const u = await upd(db, cine, c.id, "status = 'receptionata'")
    if (u.err) return { err: `${pas} receptionata: ${u.err}` }
    rez[pas] = await intraStoc(db, cine, c.linie, cant)
    if (rez[pas].err) return { err: `${pas} intrare: ${rez[pas].err}` }
  }
  return rez
}
// asteptarile scenariului = aritmetica: 100 x 50 lei = 5.000; + 1 x 200 = 5.200 pe 101 buc (51.4851); + 100 x 0 = 5.200 pe 201 buc (25.8706)
const corect5200 = z => !z.err && n4(z.EUR.pret) === '50.0000' && n4(z.EUR.cantitate) === '100.0000' && n4(z.EUR.cost_mediu) === '50.0000' && n2(z.EUR.valoare) === '5000.00'
  && /^Predare în stoc S5200_EUR\S* - 10 EUR x curs 5 = 50 lei$/.test(z.EUR.motiv)
  && n4(z.RON.pret) === '200.0000' && n4(z.RON.cantitate) === '101.0000' && n4(z.RON.cost_mediu) === '51.4851' && n2(z.RON.valoare) === '5200.00' && !/x curs/.test(z.RON.motiv)
  && n4(z.ZERO.pret) === '0.0000' && n4(z.ZERO.cantitate) === '201.0000' && n4(z.ZERO.cost_mediu) === '25.8706' && n2(z.ZERO.valoare) === '5200.00' && !/x curs/.test(z.ZERO.motiv)
const text5200 = z => z.err ? z.err : `EUR ${z.EUR.pret} lei -> ${z.EUR.cantitate} buc / ${n4(z.EUR.cost_mediu)} / ${z.EUR.valoare}; RON ${z.RON.pret} -> ${z.RON.cantitate} / ${n4(z.RON.cost_mediu)} / ${z.RON.valoare}; ZERO ${z.ZERO.pret} -> ${z.ZERO.cantitate} / ${n4(z.ZERO.cost_mediu)} / ${z.ZERO.valoare}`

if (ruleaza('t0')) {
  console.log('t0 runner + preflight (refuzuri fara nicio schimbare)')
  ok(MIG.includes(`'${MD5_STOC_NOU}'`) && REV.includes(`'${MD5_STOC_NOU}'`) && CLONA.includes(MD5_STOC_NOU), `constanta c_stoc_nou = md5 al corpului nou (${MD5_STOC_NOU})`)
  ok(MIG.includes(`'${MD5_REGULA}'`) && REV.includes(`'${MD5_REGULA}'`) && MIG.includes(`'${MD5_TRIGGER}'`) && REV.includes(`'${MD5_TRIGGER}'`)
    && MIG.includes(`'${MD5_DOVADA}'`) && REV.includes(`'${MD5_DOVADA}'`) && MIG.includes(`'${MD5_PROTEJATA}'`) && REV.includes(`'${MD5_PROTEJATA}'`),
  'constantele c_dovada_nou / c_regula / c_trigger / c_protejata = md5 ale corpurilor din migrare')
  const db = await bazaAzi()
  const s0 = await functie(db)
  ok(s0.m === MD5_STOC_AZI && s0.d && s0.owner === 'postgres' && egal(s0.acl, ACL_STOC) && s0.atr === ATR_STOC, `baza "de azi": fn_cf_intra_stoc = corpul 20270320a (${s0.m}), DEFINER, postgres, ACL {postgres, authenticated}, atributele de azi`)
  ok((await functie(db, SIG_TRANSFER_INTERN)) !== null && (await functie(db, 'public.fn_acces_identitate_proprie()')) !== null, 'baza "de azi": 20270320a aplicata (fn_transfer_executa_intern, fn_acces_identitate_proprie)')
  ok((await functie(db, 'public.fn_stocuri_aplica_miscare()')).m === 'b56c13c686ad49f4c641eb461be371b5', 'baza "de azi": fn_stocuri_aplica_miscare = corpul din productie (b56c13c6...)')
  // inainte de migrare: pretul in EUR al unei comenzi vechi intra ca lei (bug-ul reprodus pe baza de azi)
  const st0 = await stare(db)
  const bug = await intraStoc(db, ACH, await idLinie(db, 'MOSTENIRE_EUR'), 1)
  ok(!bug.err && bug.pret === '12.5' && bug.cost_mediu === '12.5', `BUG REPRODUS (corpul de azi): 12.5 EUR intra ca 12.5 lei (${bug.err || bug.pret})`)
  const db1 = await bazaAzi()
  const s1 = await stare(db1)
  ok(!(await runner(db1, 'alt_nume', MIG)).ok && egal(await stare(db1), s1), 'fara marcajul corect = refuz, nimic schimbat (garda)')
  const REFUZURI = [
    ['fn_cf_intra_stoc cu alt corp', MIG_320.slice(MIG_320.indexOf(ANTET_STOC_OR), MIG_320.indexOf('-- --- 4. Drepturile tabelelor')).replace("'Predare în stoc '", "'Predare in stoc '"), /fn_cf_intra_stoc nu e in forma din 20270320a/],
    ['fn_cf_intra_stoc STRICT (corp identic)', `ALTER FUNCTION ${SIG_STOC} STRICT`, /fn_cf_intra_stoc nu e in forma din 20270320a/],
    ['fn_cf_intra_stoc cu drept pentru service_role', `GRANT EXECUTE ON FUNCTION ${SIG_STOC} TO service_role`, /drepturile pe fn_cf_intra_stoc nu sunt cele din 20270320a/],
    ['coloana curs_ron exista deja', 'ALTER TABLE public.comenzi_furnizor ADD COLUMN curs_ron numeric', /un obiect al migrarii exista deja/],
    ['o functie fn_cf_curs_valuta exista deja (alta semnatura)', 'CREATE FUNCTION public.fn_cf_curs_valuta(x int) RETURNS int LANGUAGE sql AS $q$ SELECT 1 $q$', /un obiect al migrarii exista deja/],
    ['lista statusurilor schimbata', "ALTER TABLE public.comenzi_furnizor DROP CONSTRAINT comenzi_furnizor_status_check; ALTER TABLE public.comenzi_furnizor ADD CONSTRAINT comenzi_furnizor_status_check CHECK (status IN ('draft', 'in_aprobare', 'emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc', 'anulata', 'respinsa', 'noua'))", /lista statusurilor comenzii/],
    ['trigger-ul costului mediu cu alt corp', APLICA_AZI.replace('RETURN NEW;\nEND $function$', 'RETURN NEW; END $function$'), /lantul .* nu e cel asteptat/],
    ['fn_cf_drept_achizitii_intern cu alt corp', "CREATE OR REPLACE FUNCTION public.fn_cf_drept_achizitii_intern(p_uid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $q$ SELECT true $q$", /lantul .* nu e cel asteptat/],
    ['coloana moneda nullable', 'ALTER TABLE public.comenzi_furnizor ALTER COLUMN moneda DROP NOT NULL', /coloanele comenzi \/ linii \/ receptii \/ stoc nu sunt cele asteptate/],
    ['trigger-ul de identitate (20270320a) lipseste', 'DROP TRIGGER trg_acces_identitate ON public.comenzi_furnizor', /necesita 20270320a aplicata \(trigger-ul trg_acces_identitate/],
    ['trigger-ul de identitate (20270320a) dezactivat', 'ALTER TABLE public.comenzi_furnizor DISABLE TRIGGER trg_acces_identitate', /necesita 20270320a aplicata \(trigger-ul trg_acces_identitate/],
    ['politica cf_modificare (20270320a) slabita', "DROP POLICY cf_modificare ON public.comenzi_furnizor; CREATE POLICY cf_modificare ON public.comenzi_furnizor FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL)", /necesita 20270320a aplicata \(trigger-ul trg_acces_identitate si politicile/],
    ['o politica in plus pe comanda', 'CREATE POLICY cf_test ON public.comenzi_furnizor FOR UPDATE TO anon USING (true)', /necesita 20270320a aplicata \(trigger-ul trg_acces_identitate si politicile/],
    ['predicatul fn_acces_achizitii_scriere cu alt corp', 'CREATE OR REPLACE FUNCTION public.fn_acces_achizitii_scriere() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $q$ SELECT auth.uid() IS NOT NULL $q$', /necesita 20270320a aplicata \(fn_acces_achizitii_/],
    ['fn_acces_identitate_proprie cu drept pentru authenticated', 'GRANT EXECUTE ON FUNCTION public.fn_acces_identitate_proprie() TO authenticated', /necesita 20270320a aplicata \(fn_acces_achizitii_/],
    ['fn_transfer_executa_intern executabila de clienti', `GRANT EXECUTE ON FUNCTION ${SIG_TRANSFER_INTERN} TO authenticated`, /necesita 20270320a aplicata \(fn_acces_achizitii_/],
    ['fn_transfer_executa_intern INVOKER', `ALTER FUNCTION ${SIG_TRANSFER_INTERN} SECURITY INVOKER`, /necesita 20270320a aplicata \(fn_acces_achizitii_/],
    ['coloana marcajului exista deja', 'ALTER TABLE public.comenzi_furnizor ADD COLUMN curs_inghetat_la timestamptz', /un obiect al migrarii exista deja/],
    // jak r2 P2: politicile exacte nu inseamna nimic cu RLS dezactivat
    ['RLS dezactivat pe comanda (politicile neschimbate)', 'ALTER TABLE public.comenzi_furnizor DISABLE ROW LEVEL SECURITY', /necesita 20270320a aplicata \(trigger-ul trg_acces_identitate si politicile comenzii, exact, cu RLS activ\)/],
    ['o functie fn_cfl_receptionata_protejata exista deja', 'CREATE FUNCTION public.fn_cfl_receptionata_protejata() RETURNS trigger LANGUAGE plpgsql AS $x$ BEGIN RETURN OLD; END $x$', /un obiect al migrarii exista deja/],
    ['un trigger trg_cfl_receptionata_protejata exista deja pe linii', 'CREATE TRIGGER trg_cfl_receptionata_protejata BEFORE DELETE ON public.comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION public.fn_cfl_protectie()', /un obiect al migrarii exista deja/],
  ]
  for (const [nume, sql, re] of REFUZURI) {
    const d = await bazaAzi(); await d.exec(sql)
    const inainte = await stare(d)
    const r = await aplica(d)
    ok(!r.ok && re.test(r.err) && egal(await stare(d), inainte), `${nume}: refuz, nimic schimbat (${(r.err || 'TRECE').slice(0, 100)})`)
  }
  // fara 20270320a: scheletul singur (functiile de stoc fara poarta, politica cf_write)
  { const d = await bazaChat({ schelet: SCHELET_320 }); await d.exec(COMPLETARI_PROD); await d.exec(APLICA_AZI); const inainte = await stare(d); const r = await aplica(d)
    ok(!r.ok && /necesita 20270320a aplicata/.test(r.err) && egal(await stare(d), inainte), `baza fara 20270320a: refuz (${(r.err || 'TRECE').slice(0, 90)})`) }
  ok(egal(await stare(db1), s1), 'dupa toate refuzurile de pe baza principala: nimic schimbat')
  void st0
}

if (ruleaza('t1')) {
  console.log('t1 aplicarea prin runner')
  const db = await bazaAzi()
  const alte0 = (await db.query(`SELECT md5(string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text, '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")) AS a
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> to_regprocedure('${SIG_STOC}')`)).rows[0].a
  const r = await aplica(db)
  ok(r.ok, `aplicare (${r.err || 'ok'})`)
  const s = await functie(db)
  ok(s.m === MD5_STOC_NOU && egal(s.acl, ACL_STOC) && s.atr === ATR_STOC && s.d, 'fn_cf_intra_stoc: corpul livrat, drepturile si atributele neschimbate')
  const dov = await functie(db, SIG_DOVADA), reg = await functie(db, SIG_REGULA), trg = await functie(db, SIG_TRIGGER)
  ok(dov && dov.m === MD5_DOVADA && dov.d && dov.v === 's' && egal(dov.acl, ['authenticated|EXECUTE', 'postgres|EXECUTE', 'service_role|EXECUTE']), `dovada: DEFINER, STABLE, EXECUTE authenticated + service_role (${JSON.stringify(dov?.acl)})`)
  ok(reg && reg.m === MD5_REGULA && reg.d && reg.v === 's' && egal(reg.acl, ['authenticated|EXECUTE', 'postgres|EXECUTE', 'service_role|EXECUTE']), `regula: DEFINER, STABLE, EXECUTE authenticated + service_role (${JSON.stringify(reg?.acl)})`)
  ok(trg && trg.m === MD5_TRIGGER && !trg.d && egal(trg.acl, ['postgres|EXECUTE']), `trigger-ul: INVOKER, EXECUTE doar postgres (${JSON.stringify(trg?.acl)})`)
  const def = (await db.query("SELECT regexp_replace(pg_get_triggerdef(t.oid), 'public\\.', '', 'g') AS d, t.tgenabled AS e FROM pg_trigger t WHERE t.tgrelid = 'public.comenzi_furnizor'::regclass AND t.tgname = 'trg_cf_curs_valuta'")).rows[0]
  ok(def && def.d === DEF_TRG_CURS && def.e === 'O', `trigger-ul pe TOATE coloanele (BEFORE INSERT OR UPDATE), activ (${def?.d})`)
  // review r3: protectia liniilor receptionate (DEFINER, doar postgres o executa; BEFORE DELETE pe linii, activa)
  const prot = await functie(db, SIG_PROTEJATA)
  ok(prot && prot.m === MD5_PROTEJATA && prot.d && prot.v === 'v' && egal(prot.acl, ['postgres|EXECUTE']), `protectia liniilor: DEFINER, EXECUTE doar postgres (${JSON.stringify(prot?.acl)})`)
  const defP = (await db.query("SELECT regexp_replace(pg_get_triggerdef(t.oid), 'public\\.', '', 'g') AS d, t.tgenabled AS e FROM pg_trigger t WHERE t.tgrelid = 'public.comenzi_furnizor_linii'::regclass AND t.tgname = 'trg_cfl_receptionata_protejata'")).rows[0]
  ok(defP && defP.d === DEF_TRG_PROTEJATA && defP.e === 'O', `trigger-ul protectiei: BEFORE DELETE pe linii, activ (${defP?.d})`)
  const alte1 = (await db.query(`SELECT md5(string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text, '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")) AS a
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (to_regprocedure('${SIG_STOC}'), to_regprocedure('${SIG_DOVADA}'), to_regprocedure('${SIG_REGULA}'), to_regprocedure('${SIG_TRIGGER}'), to_regprocedure('${SIG_PROTEJATA}'))`)).rows[0].a
  ok(alte0 === alte1, 'restul functiilor din public neschimbate')
  const col = (await db.query("SELECT format_type(a.atttypid, a.atttypmod) AS t, a.attnotnull AS nn, col_description(a.attrelid, a.attnum) AS c FROM pg_attribute a WHERE a.attrelid = 'public.comenzi_furnizor'::regclass AND a.attname = 'curs_ron'")).rows[0]
  ok(col && col.t === 'numeric' && col.nn === false && /^20270325a: cursul comenzii/.test(col.c || ''), 'coloana curs_ron numeric, nullable, comentata')
  const colM = (await db.query("SELECT format_type(a.atttypid, a.atttypmod) AS t, a.attnotnull AS nn, col_description(a.attrelid, a.attnum) AS c FROM pg_attribute a WHERE a.attrelid = 'public.comenzi_furnizor'::regclass AND a.attname = 'curs_inghetat_la'")).rows[0]
  ok(colM && colM.t === 'timestamp with time zone' && colM.nn === false && /^20270325a: momentul primei dovezi/.test(colM.c || ''), 'coloana curs_inghetat_la timestamptz, nullable, comentata')
  ok((await db.query("SELECT count(*)::int AS c FROM public.comenzi_furnizor WHERE curs_inghetat_la IS NOT NULL OR curs_ron IS NOT NULL")).rows[0].c === 0, 'aplicarea nu scrie nicio data (curs / marcaj pe comenzile vechi)')
  const a2 = await aplica(db)
  ok(!a2.ok && /nu e in forma din 20270320a|exista deja/.test(a2.err), `a doua aplicare = refuz (${(a2.err || 'TRECE').slice(0, 80)})`)
}

if (ruleaza('t2')) {
  console.log('t2 comportamentul: regula serverului pe comenzi + intrarea in stoc in lei')
  const db = await bazaAzi(); ok((await aplica(db)).ok, 'migrarea aplicata')
  // emiterea in alta moneda cere cursul; serverul refuza pe toate caile (INSERT emisa, UPDATE draft -> emisa)
  const a1 = await comandaNoua(db, ACH, { nr: 'E_FARA_CURS', moneda: 'EUR', status: 'emisa' })
  ok(refuz(a1, 'CF_CURS_LIPSA', 'P0001'), `INSERT emisa in EUR fara curs = CF_CURS_LIPSA P0001 (${a1.err})`)
  const a2 = await comandaNoua(db, ACH, { nr: 'E_DRAFT', moneda: 'EUR' })
  ok(!a2.err, `draft in EUR fara curs = permis (${a2.err || 'ok'})`)
  const a3 = await upd(db, ACH, a2.id, "status = 'emisa'")
  ok(refuz(a3, 'CF_CURS_LIPSA', 'P0001'), `draft -> emisa fara curs = CF_CURS_LIPSA (${a3.err})`)
  const a3b = await upd(db, ACH, a2.id, "status = 'in_aprobare'")
  ok(!a3b.err, 'draft -> in_aprobare fara curs = permis (cursul se cere la emitere)')
  const a4 = await upd(db, ACH, a2.id, "curs_ron = 5, status = 'emisa'")
  ok(!a4.err && (await comanda(db, 'E_DRAFT')).curs_ron === '5', `cu curs 5 -> emisa = permis (${a4.err || 'ok'})`)
  const a5 = await upd(db, ACH, a2.id, 'curs_ron = NULL')
  ok(refuz(a5, 'CF_CURS_LIPSA'), `stergerea cursului pe o comanda emisa in EUR = CF_CURS_LIPSA (${a5.err})`)
  const a6 = await comandaNoua(db, ACH, { nr: 'R_CU_CURS', moneda: 'RON', curs: 5 })
  ok(refuz(a6, 'CF_CURS_INUTIL', 'P0001'), `RON cu curs = CF_CURS_INUTIL (${a6.err})`)
  const a7 = await comandaNoua(db, ACH, { nr: 'R_EMISA', moneda: 'RON', status: 'emisa' })
  ok(!a7.err, 'RON emisa fara curs = permis')
  const a8 = await comandaNoua(db, ACH, { nr: 'E_CURS_RAU', moneda: 'EUR', status: 'emisa', curs: 5.12345 })
  ok(!!a8.err && /comenzi_furnizor_curs_ron_check/.test(a8.err), `curs cu 5 zecimale = CHECK (${(a8.err || 'TRECE').slice(0, 70)})`)
  const a9 = await comandaNoua(db, ACH, { nr: 'E_CURS_ZERO', moneda: 'EUR', status: 'emisa', curs: 0 })
  ok(!!a9.err && /comenzi_furnizor_curs_ron_check/.test(a9.err), 'curs 0 = CHECK')
  // dreptul: viewer-ul pe modul poate modifica comanda (politica 20270320a), dar nu cursul; fara JWT nimic
  const v1 = await upd(db, VIEW, a2.id, "persoana_contact = 'viewer'")
  ok(!v1.err && v1.rows.length === 1, `viewer: modificarea altor campuri trece prin politica (${v1.err || v1.rows.length + ' rand'})`)
  const v2 = await upd(db, VIEW, a2.id, 'curs_ron = 4.5')
  ok(refuz(v2, 'CF_DREPT', '42501') && (await comanda(db, 'E_DRAFT')).curs_ron === '5', `viewer: schimbarea cursului = CF_DREPT 42501, cursul ramane 5 (${v2.err})`)
  const v3 = await upd(db, '', a2.id, 'curs_ron = 4.5')
  ok(!v3.err && v3.rows.length === 0 && (await comanda(db, 'E_DRAFT')).curs_ron === '5', 'fara JWT: 0 randuri (politica), cursul ramane')
  // serverul (postgres): scutit doar de drept; regulile de date raman
  await db.exec('RESET ROLE')
  let srv = null; try { await db.exec(`UPDATE public.comenzi_furnizor SET curs_ron = 5 WHERE id = ${a7.id}`) } catch (e) { srv = e.message }
  ok(!!srv && srv.startsWith('CF_CURS_INUTIL:'), `postgres: RON cu curs = tot CF_CURS_INUTIL (${srv})`)
  srv = null; try { await db.exec(`UPDATE public.comenzi_furnizor SET curs_ron = 4.8 WHERE id = ${a2.id}`) } catch (e) { srv = e.message }
  ok(!srv && (await comanda(db, 'E_DRAFT')).curs_ron === '4.8', `postgres: schimba cursul fara JWT (fara dreptul clientului) (${srv || 'ok'})`)
  // inghetarea dupa prima dovada de receptie (status / campuri / linii / jurnal); completarea unui curs lipsa ramane permisa
  const f1 = await upd(db, ACH, a2.id, "status = 'receptionata'")
  ok(!f1.err, 'comanda cu curs -> receptionata')
  const f2 = await upd(db, ACH, a2.id, 'curs_ron = 6')
  ok(refuz(f2, 'CF_CURS_INGHETAT', 'P0001') && (await comanda(db, 'E_DRAFT')).curs_ron === '4.8', `dupa receptie: schimbarea cursului = CF_CURS_INGHETAT (${f2.err})`)
  const f3 = await upd(db, ACH, a2.id, "moneda = 'RON', curs_ron = NULL")
  ok(refuz(f3, 'CF_CURS_INGHETAT'), `dupa receptie: schimbarea monedei = CF_CURS_INGHETAT (${f3.err})`)
  const f4 = await upd(db, ACH, a2.id, "persoana_contact = 'alt contact'")
  ok(!f4.err && f4.rows.length === 1, 'dupa receptie: alte campuri se modifica in continuare')
  // inghetarea e PERMANENTA (jak r1 P1): marcajul curs_inghetat_la e pus la receptie si ramane daca statusul se intoarce la emisa
  const marcaj = async id => (await db.query(`SELECT curs_inghetat_la IS NOT NULL AS m FROM public.comenzi_furnizor WHERE id = ${id}`)).rows[0].m
  ok(await marcaj(a2.id), 'receptia a pus marcajul inghetarii (curs_inghetat_la)')
  const f5 = await upd(db, ACH, a2.id, "status = 'emisa'")
  ok(!f5.err && f5.rows.length === 1 && await marcaj(a2.id), 'statusul se intoarce la emisa (nu e treaba regulii cursului), marcajul ramane')
  const f6 = await upd(db, ACH, a2.id, 'curs_ron = 6')
  ok(refuz(f6, 'CF_CURS_INGHETAT') && (await comanda(db, 'E_DRAFT')).curs_ron === '4.8', `dupa intoarcerea statusului: schimbarea cursului = tot CF_CURS_INGHETAT (${f6.err})`)
  const f7 = await upd(db, ACH, a2.id, "moneda = 'USD'")
  ok(refuz(f7, 'CF_CURS_INGHETAT'), `dupa intoarcerea statusului: schimbarea monedei = tot CF_CURS_INGHETAT (${f7.err})`)
  const f8 = await upd(db, ACH, a2.id, 'curs_inghetat_la = NULL')
  ok(refuz(f8, 'CF_CURS_INGHETAT') && await marcaj(a2.id), `marcajul nu se sterge de mana (client): CF_CURS_INGHETAT (${f8.err})`)
  const f9 = await upd(db, ACH, a2.id, "curs_inghetat_la = now() - interval '1 day'")
  ok(refuz(f9, 'CF_CURS_INGHETAT'), 'marcajul nu se muta de mana')
  await db.exec('RESET ROLE')
  srv = null; try { await db.exec(`UPDATE public.comenzi_furnizor SET curs_inghetat_la = NULL WHERE id = ${a2.id}`) } catch (e) { srv = e.message }
  ok(!!srv && srv.startsWith('CF_CURS_INGHETAT:') && await marcaj(a2.id), `marcajul nu se sterge nici de server (postgres): ${srv}`)
  const f10 = await comandaNoua(db, ACH, { nr: 'E_MARCAJ_INSERT', moneda: 'EUR', status: 'emisa', curs: 5 })
  const f10b = await caRol(db, 'authenticated', ACH, `UPDATE public.comenzi_furnizor SET curs_inghetat_la = now() WHERE id = ${f10.id} RETURNING id`)
  ok(refuz(f10b, 'CF_CURS_INGHETAT') && !(await marcaj(f10.id)), 'marcajul nu se pune de mana pe o comanda fara dovada')
  const f10c = await caRol(db, 'authenticated', ACH, `INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status, curs_ron, curs_inghetat_la) VALUES ('E_MARCAJ_INS2', 'sediu', 'EUR', 'draft', 5, now()) RETURNING id`)
  ok(refuz(f10c, 'CF_CURS_INGHETAT'), 'marcajul nu se pune de mana la INSERT')
  // dovada din campurile de receptie (fara status): marcajul se pune la scrierea campului si ramane dupa golirea lui
  const c1 = await comandaNoua(db, ACH, { nr: 'E_CAMP', moneda: 'EUR', status: 'emisa', curs: 5 })
  const c2 = await upd(db, ACH, c1.id, 'receptie_mp_la = now()')
  ok(!c2.err && await marcaj(c1.id), 'campul de receptie scris (status inca emisa): marcajul inghetarii pus')
  const c3 = await upd(db, ACH, c1.id, 'receptie_mp_la = NULL')
  const c4 = await upd(db, ACH, c1.id, 'curs_ron = 6')
  ok(!c3.err && refuz(c4, 'CF_CURS_INGHETAT'), `campul de receptie golit: cursul ramane inghetat (${c4.err})`)
  // receptia si schimbarea cursului in ACEEASI scriere: dovada pe randul nou = refuz
  const s1 = await comandaNoua(db, ACH, { nr: 'E_SIMULTAN', moneda: 'EUR', status: 'emisa', curs: 5 })
  const s2 = await upd(db, ACH, s1.id, "status = 'receptionata', curs_ron = 6")
  ok(refuz(s2, 'CF_CURS_INGHETAT') && (await comanda(db, 'E_SIMULTAN')).status === 'emisa', `receptie + alt curs in aceeasi scriere = CF_CURS_INGHETAT, nimic scris (${s2.err})`)
  const s3 = await upd(db, ACH, s1.id, "status = 'receptionata', receptie_achizitii_la = now()")
  ok(!s3.err && await marcaj(s1.id), 'receptia singura trece si pune marcajul')
  const m1 = await idComanda(db, 'MOSTENIRE_EUR')
  const g1 = await upd(db, ACH, m1, "status = 'in_stoc'")
  ok(!g1.err, 'comanda veche (EUR, fara curs, receptionata): statusul merge mai departe fara curs (mostenirea)')
  const g2 = await upd(db, ACH, m1, 'curs_ron = 5')
  ok(!g2.err && (await comanda(db, 'MOSTENIRE_EUR')).curs_ron === '5', 'comanda veche: completarea cursului lipsa e permisa si dupa receptie')
  const g3 = await upd(db, ACH, m1, 'curs_ron = 6')
  ok(refuz(g3, 'CF_CURS_INGHETAT'), `comanda veche cu curs completat: schimbarea = CF_CURS_INGHETAT (${g3.err})`)
  const m2 = await idComanda(db, 'MOSTENIRE_EUR_2')
  const h1 = await upd(db, ACH, m2, "status = 'ajunsa'")
  ok(!h1.err, 'comanda veche fara dovada: in_tranzit -> ajunsa fara curs = permis')
  // mostenirea tine DOAR cu aceeasi moneda (jak r1 P2): EUR -> USD fara curs pe o comanda veche emisa = CF_CURS_LIPSA
  const h1b = await upd(db, ACH, m2, "moneda = 'USD'")
  ok(refuz(h1b, 'CF_CURS_LIPSA') && (await comanda(db, 'MOSTENIRE_EUR_2')).moneda === 'EUR', `comanda veche fara curs: EUR -> USD = CF_CURS_LIPSA, moneda ramane (${h1b.err})`)
  const h1c = await upd(db, ACH, m2, "moneda = 'USD', curs_ron = 4.2")
  ok(!h1c.err && (await comanda(db, 'MOSTENIRE_EUR_2')).moneda === 'USD', 'comanda veche fara dovada: moneda se schimba daca vine cu curs')
  const h1d = await upd(db, ACH, m2, "moneda = 'EUR', curs_ron = NULL")
  ok(refuz(h1d, 'CF_CURS_LIPSA'), `inapoi la EUR fara curs = CF_CURS_LIPSA (mostenirea s-a consumat) (${h1d.err})`)
  await upd(db, ACH, m2, "moneda = 'EUR', curs_ron = 5")
  const h1e = await upd(db, ACH, await idComanda(db, 'MOSTENIRE_EUR'), "moneda = 'USD'")
  ok(refuz(h1e, 'CF_CURS_INGHETAT'), `comanda veche cu dovada: schimbarea monedei = CF_CURS_INGHETAT (${h1e.err})`)
  const h2 = await upd(db, ACH, m2, 'curs_ron = 5'); const h3 = await upd(db, ACH, m2, 'curs_ron = 5.5')
  ok(!h2.err && !h3.err && (await comanda(db, 'MOSTENIRE_EUR_2')).curs_ron === '5.5', 'comanda veche fara dovada: cursul se completeaza si se schimba')
  // dovada din jurnalul receptiilor (fara status / campuri): inghetare
  const j = await comandaNoua(db, ACH, { nr: 'E_JURNAL', moneda: 'EUR', status: 'emisa', curs: 5 })
  await db.exec(`INSERT INTO public.comenzi_furnizor_receptii (linie_id, tip, cantitate, cheie, moment, creat_de) VALUES (${j.linie}, 'receptie', 1, gen_random_uuid(), now(), '${ACH}')`)
  const j2 = await upd(db, ACH, j.id, 'curs_ron = 5.1')
  ok(refuz(j2, 'CF_CURS_INGHETAT'), `dovada din jurnalul receptiilor (status inca emisa): CF_CURS_INGHETAT (${j2.err})`)
  // review r3: linia cu dovada de receptie pe ea (jurnal) nu se sterge - nici de client, nici de server; o linie fara receptie se sterge ca azi
  const dl1 = await caRol(db, 'authenticated', ACH, `DELETE FROM public.comenzi_furnizor_linii WHERE id = ${j.linie} RETURNING id`)
  ok(refuz(dl1, 'CF_LINIE_RECEPTIONATA', 'P0001') && (await db.query(`SELECT count(*)::int AS c FROM public.comenzi_furnizor_linii WHERE id = ${j.linie}`)).rows[0].c === 1, `stergerea unei linii cu receptie in jurnal (client Achizitii) = CF_LINIE_RECEPTIONATA, linia ramane (${dl1.err})`)
  srv = null; try { await db.exec(`DELETE FROM public.comenzi_furnizor_linii WHERE id = ${j.linie}`) } catch (e) { srv = e.message }
  ok(!!srv && srv.startsWith('CF_LINIE_RECEPTIONATA:'), `stergerea unei linii cu receptie de catre postgres = tot refuz (${srv})`)
  const dd = await comandaNoua(db, ACH, { nr: 'D_STERGE', moneda: 'EUR' })
  const dl3 = await caRol(db, 'authenticated', ACH, `DELETE FROM public.comenzi_furnizor_linii WHERE id = ${dd.linie} RETURNING id`)
  ok(!dl3.err && dl3.rows.length === 1, `linia unei ciorne fara receptie se sterge ca azi (${dl3.err || 'ok'})`)
  const h4 = await upd(db, ACH, m2, "moneda = 'RON', curs_ron = NULL")
  ok(!h4.err && (await comanda(db, 'MOSTENIRE_EUR_2')).moneda === 'RON', 'fara dovada: moneda se poate corecta (EUR -> RON, fara curs)')
  // intrarea in stoc: scenariul 5.200 lei
  const z = await scenariul5200(db, ACH)
  ok(corect5200(z), `scenariul 5.200: ${text5200(z)}`)
  // comanda veche fara curs NU intra in stoc; cu cursul completat intra la pretul convertit
  const l1 = await intraStoc(db, ACH, await idLinie(db, 'MOSTENIRE_EUR'), 1)
  ok(!l1.err && n4(l1.pret) === '62.5000' && /- 12.5 EUR x curs 5 = 62.5 lei$/.test(l1.motiv), `comanda veche cu cursul completat: 12.5 EUR x 5 = 62.5 lei pe miscare (${l1.err || l1.pret + ' / ' + l1.motiv})`)
  // MOSTENIRE_EUR_2 e acum in RON: intoarcerea la EUR fara curs pe o comanda emisa = refuz (nu se mai poate face o comanda "veche" dupa migrare)
  const h5 = await upd(db, ACH, m2, "moneda = 'EUR'")
  ok(refuz(h5, 'CF_CURS_LIPSA') && (await comanda(db, 'MOSTENIRE_EUR_2')).moneda === 'RON', `RON -> EUR fara curs pe o comanda emisa = CF_CURS_LIPSA (${h5.err})`)
  // comanda veche receptionata, EUR, fara curs (MOSTENIRE_EUR_3, nascuta inaintea migrarii): nu intra in stoc, nimic scris
  const p0 = await poza(db)
  const l2 = await intraStoc(db, ACH, await idLinie(db, 'MOSTENIRE_EUR_3'), 1)
  ok(refuz(l2, 'CF_CURS_LIPSA', 'P0001') && (await poza(db)) === p0, `comanda veche fara curs: intrarea in stoc = CF_CURS_LIPSA, nimic scris (miscari / stoc / linii) (${l2.err})`)
  // (jak r1 P1) nici cu pretul liniei 0 sau NULL comanda veche fara curs nu intra in stoc
  const l3 = await intraStoc(db, ACH, await idLinie(db, 'MOSTENIRE_EUR_0'), 1)
  ok(refuz(l3, 'CF_CURS_LIPSA', 'P0001') && (await poza(db)) === p0, `comanda veche fara curs, linie la pret 0: CF_CURS_LIPSA, nimic scris (${l3.err})`)
  const l4 = await intraStoc(db, ACH, await idLinie(db, 'MOSTENIRE_EUR_NULL'), 1)
  ok(refuz(l4, 'CF_CURS_LIPSA', 'P0001') && (await poza(db)) === p0, `comanda veche fara curs, linie fara pret: CF_CURS_LIPSA, nimic scris (${l4.err})`)
  // cu cursul completat intra: 0 ramane 0 (fara marcaj), fara pret ramane fara pret
  await upd(db, ACH, await idComanda(db, 'MOSTENIRE_EUR_0'), 'curs_ron = 5'); await upd(db, ACH, await idComanda(db, 'MOSTENIRE_EUR_NULL'), 'curs_ron = 5')
  const l5 = await intraStoc(db, ACH, await idLinie(db, 'MOSTENIRE_EUR_0'), 1), l6 = await intraStoc(db, ACH, await idLinie(db, 'MOSTENIRE_EUR_NULL'), 1)
  ok(!l5.err && n4(l5.pret) === '0.0000' && l5.motiv === 'Predare în stoc MOSTENIRE_EUR_0' && !l6.err && l6.pret === null && l6.motiv === 'Predare în stoc MOSTENIRE_EUR_NULL',
    `cu cursul completat: pretul 0 intra ca 0 fara marcaj, fara pret intra fara pret (${l5.err || l5.pret + ' / ' + l5.motiv} | ${l6.err || l6.pret + ' / ' + l6.motiv})`)
  // rotunjirea: o singura data, 4 zecimale, pe pretul miscarii; costul mediu il preia
  const r1 = await comandaNoua(db, ACH, { nr: 'E_ROTUNJIRE', moneda: 'EUR', status: 'emisa', curs: 4.9871, cant: 3, pret: 3.3333, reper: 'MAT_ROT' })
  await upd(db, ACH, r1.id, "status = 'receptionata'")
  const r2 = await intraStoc(db, ACH, r1.linie, 3)
  ok(!r2.err && r2.pret === '16.6235' && r2.cost_mediu === '16.6235' && /- 3.3333 EUR x curs 4.9871 = 16.6235 lei$/.test(r2.motiv), `3.3333 EUR x 4.9871 = 16.62349... -> 16.6235 pe miscare si pe costul mediu (${r2.err || r2.pret + ' / ' + r2.cost_mediu})`)
  // review r3: linia intrata in stoc (cantitate_intrata_stoc > 0) nu se sterge - protectia o prinde inaintea FK-urilor
  const dl2 = await caRol(db, 'authenticated', ACH, `DELETE FROM public.comenzi_furnizor_linii WHERE id = ${r1.linie} RETURNING id`)
  ok(refuz(dl2, 'CF_LINIE_RECEPTIONATA', 'P0001'), `linia intrata in stoc nu se sterge: CF_LINIE_RECEPTIONATA (${(dl2.err || 'A TRECUT').slice(0, 70)})`)
  // fara pret pe linie: fara cost, costul mediu neschimbat
  const n1 = await comandaNoua(db, ACH, { nr: 'E_FARA_PRET', moneda: 'EUR', status: 'emisa', curs: 5, cant: 2, pret: null, reper: 'MAT_ROT' })
  await upd(db, ACH, n1.id, "status = 'receptionata'")
  const n2r = await intraStoc(db, ACH, n1.linie, 2)
  ok(!n2r.err && n2r.pret === null && n2r.motiv === 'Predare în stoc E_FARA_PRET' && n2r.cost_mediu === '16.6235' && n2r.cantitate === '5', `linie fara pret in EUR cu curs: pret NULL, motiv simplu, costul mediu ramane (${n2r.err || n2r.pret + ' / ' + n2r.cost_mediu})`)
  // transportul direct la santier (fn_transfer_executa_intern, 20270320a) merge cu pretul convertit
  const t1 = await comandaNoua(db, ACH, { nr: 'E_TRANSPORT', moneda: 'EUR', status: 'emisa', curs: 5, livrare: 'santier', proiect: PROIECT, cant: 4, pret: 10, reper: 'MAT_TR' })
  await upd(db, ACH, t1.id, "status = 'receptionata'")
  const t2 = await intraStoc(db, ACH, t1.linie, 4, true)
  const tp = (await db.query(`SELECT cantitate, cost_mediu FROM public.stocuri WHERE material_denumire = 'MAT_TR' AND locatie_tip = 'proiect' AND locatie_id = ${PROIECT}`)).rows[0]
  ok(!t2.err && n4(t2.pret) === '50.0000' && t2.transfer_id != null && tp && n4(tp.cantitate) === '4.0000' && n4(tp.cost_mediu) === '50.0000', `transport direct: intrare 50 lei la sediu + transfer, proiectul are 4 buc la 50 (${t2.err || JSON.stringify(tp)})`)
  // viewer-ul nu intra in stoc (dreptul din corp, ca azi) - pe o comanda receptionata cu curs (E_DRAFT e intoarsa la emisa mai sus)
  const vv = await intraStoc(db, VIEW, r1.linie, 1)
  ok(refuz(vv, 'CF_DREPT', '42501'), `viewer: intrarea in stoc = CF_DREPT (${vv.err})`)
  // jak r2 P1: comanda veche receptionata INAINTEA migrarii (fara marcaj, dovada doar din status): prima scriere care ii intoarce statusul
  // trebuie sa puna marcajul din dovada randului VECHI; altfel cursul s-ar putea completa si apoi schimba la nesfarsit
  const m3 = await idComanda(db, 'MOSTENIRE_EUR_3')
  ok(!(await marcaj(m3)), 'comanda veche receptionata: fara marcaj pana la prima scriere de dupa migrare')
  const w1 = await upd(db, ACH, m3, "status = 'emisa'")
  ok(!w1.err && w1.rows.length === 1 && await marcaj(m3), `comanda veche receptionata, statusul intors la emisa: marcajul se pune din dovada randului vechi (${w1.err || 'ok'})`)
  const w2 = await upd(db, ACH, m3, 'curs_ron = 5')
  ok(!w2.err && (await comanda(db, 'MOSTENIRE_EUR_3')).curs_ron === '5', `cursul LIPSA se completeaza si pe comanda veche inghetata (${w2.err || 'ok'})`)
  const w3 = await upd(db, ACH, m3, 'curs_ron = 6'), w4 = await upd(db, ACH, m3, "moneda = 'USD'")
  ok(refuz(w3, 'CF_CURS_INGHETAT') && refuz(w4, 'CF_CURS_INGHETAT') && (await comanda(db, 'MOSTENIRE_EUR_3')).curs_ron === '5', `apoi cursul / moneda nu se mai schimba, desi statusul e emisa (${w3.err} | ${w4.err})`)
  // comanda veche cu cursul completat (marcajul pus la completare): statusul intors + campurile golite nu scot marcajul
  const m0 = await idComanda(db, 'MOSTENIRE_EUR_0')
  const w5 = await upd(db, ACH, m0, "status = 'emisa', receptie_mp_la = NULL, receptie_achizitii_la = NULL")
  ok(!w5.err && await marcaj(m0), `comanda veche cu cursul completat: statusul intors + campurile golite nu scot marcajul (${w5.err || 'ok'})`)
}

if (ruleaza('t3')) {
  console.log('t3 revenirea: starea exacta de dinainte; refuzuri la deriva si la date')
  const d = await bazaAzi()
  const s0 = await stare(d)
  ok((await aplica(d)).ok, 'aplicare')
  const r = await revino(d)
  ok(r.ok, `revenire (${r.err || 'ok'})`)
  const s1 = await stare(d)
  ok(egal(s1, s0), `starea = EXACT cea de dinainte (functii cu oid / corp / drepturi, coloane, CHECK-uri, trigger-e, politici, date) (difera: ${difera(s0, s1)})`)
  ok((await functie(d)).m === MD5_STOC_AZI, 'martor: corpul 20270320a e la loc')
  const e = await intraStoc(d, ACH, await idLinie(d, 'MOSTENIRE_EUR'), 1)
  ok(e.pret === '12.5', 'martor: corpul de azi scrie din nou pretul EUR ca lei')
  ok(!(await revino(d)).ok, 'a doua revenire = refuz')
  ok((await aplica(d)).ok, 'reaplicare dupa revenire')
  // revenirea refuza daca s-a scris vreun curs
  { const x = await bazaAzi(); await aplica(x); await upd(x, ACH, await idComanda(x, 'MOSTENIRE_EUR'), 'curs_ron = 5'); const inainte = await stare(x); const rr = await revino(x)
    ok(!rr.ok && /1 comenzi au deja cursul scris/.test(rr.err) && egal(await stare(x), inainte), `curs scris pe o comanda = revenirea refuza, nimic schimbat (${(rr.err || 'TRECE').slice(0, 90)})`) }
  // marcajul inghetarii fara curs scris (comanda veche atinsa dupa migrare) nu opreste revenirea: e derivat, pleaca odata cu coloana
  { const x = await bazaAzi(); const s = await stare(x); await aplica(x); const u = await upd(x, ACH, await idComanda(x, 'MOSTENIRE_EUR'), "status = 'in_stoc'")
    const m = (await x.query("SELECT curs_inghetat_la IS NOT NULL AS m FROM public.comenzi_furnizor WHERE numar_comanda = 'MOSTENIRE_EUR'")).rows[0].m
    const rr = await revino(x)
    ok(!u.err && m && rr.ok && egal(await stare(x), s), `marcaj pus, fara curs = revenirea trece, starea de dinainte (${rr.err || 'ok'})`) }
  const DERIVE = [
    ['corpul intrarii in stoc schimbat dupa aplicare', MIG.slice(MIG.indexOf(ANTET_STOC_OR), MIG.indexOf('-- --- Postconditii')).replace("' = ' || trim_scale(v_pret_lei)::text || ' lei'", "' = ' || trim_scale(v_pret_lei)::text"), /fn_cf_intra_stoc nu e cea livrata/],
    ['drept in plus pe intrarea in stoc', `GRANT EXECUTE ON FUNCTION ${SIG_STOC} TO service_role`, /fn_cf_intra_stoc nu e cea livrata/],
    ['valoarea implicita p_transfer_proiect schimbata (corp identic)', MIG.slice(MIG.indexOf(ANTET_STOC_OR), MIG.indexOf('-- --- Postconditii')).replace('p_transfer_proiect boolean DEFAULT false', 'p_transfer_proiect boolean DEFAULT true'), /fn_cf_intra_stoc nu e cea livrata/],
    ['regula cu alt corp', MIG.slice(MIG.indexOf(ANTET_REGULA), MIG.indexOf('-- trigger INVOKER')).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION').replace("'CF_CURS_INUTIL: o comanda in lei nu are curs'", "'CF_CURS_INUTIL: fara curs pe lei'"), /functiile \/ trigger-ele cursului si protectia liniilor nu sunt cele livrate/],
    ['dovada cu alt corp', MIG.slice(MIG.indexOf(ANTET_DOVADA), MIG.indexOf('-- regula cursului')).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION').replace("p_cf.status IN ('receptionata', 'in_stoc')", "p_cf.status IN ('in_stoc')"), /functiile \/ trigger-ele cursului si protectia liniilor nu sunt cele livrate/],
    ['regula cu drept in plus (anon)', `GRANT EXECUTE ON FUNCTION ${SIG_REGULA} TO anon`, /functiile \/ trigger-ele cursului si protectia liniilor nu sunt cele livrate/],
    ['trigger-ul dezactivat', 'ALTER TABLE public.comenzi_furnizor DISABLE TRIGGER trg_cf_curs_valuta', /functiile \/ trigger-ele cursului si protectia liniilor nu sunt cele livrate/],
    ['trigger-ul refacut doar pe coloanele cursului', 'DROP TRIGGER trg_cf_curs_valuta ON public.comenzi_furnizor; CREATE TRIGGER trg_cf_curs_valuta BEFORE INSERT OR UPDATE OF curs_ron, moneda, status ON public.comenzi_furnizor FOR EACH ROW EXECUTE FUNCTION public.fn_cf_curs_valuta()', /functiile \/ trigger-ele cursului si protectia liniilor nu sunt cele livrate/],
    ['functia trigger folosita si pe alt tabel', 'CREATE TRIGGER trg_alt BEFORE UPDATE ON public.comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION public.fn_cf_curs_valuta()', /functiile \/ trigger-ele cursului si protectia liniilor nu sunt cele livrate/],
    ['coloana cu valoare implicita', 'ALTER TABLE public.comenzi_furnizor ALTER COLUMN curs_ron SET DEFAULT 5', /coloanele curs_ron \/ curs_inghetat_la nu sunt cele livrate/],
    ['CHECK-ul schimbat', 'ALTER TABLE public.comenzi_furnizor DROP CONSTRAINT comenzi_furnizor_curs_ron_check; ALTER TABLE public.comenzi_furnizor ADD CONSTRAINT comenzi_furnizor_curs_ron_check CHECK (curs_ron IS NULL OR curs_ron > 0)', /coloanele curs_ron \/ curs_inghetat_la nu sunt cele livrate/],
    ['o vedere depinde de coloana', 'CREATE VIEW public.v_curs_test AS SELECT id, curs_ron FROM public.comenzi_furnizor', /coloanele curs_ron \/ curs_inghetat_la nu sunt cele livrate sau au alti dependenti/],
    ['un index pe coloana', 'CREATE INDEX idx_curs_test ON public.comenzi_furnizor (curs_ron)', /coloanele curs_ron \/ curs_inghetat_la nu sunt cele livrate sau au alti dependenti/],
    ['marcajul cu valoare implicita', 'ALTER TABLE public.comenzi_furnizor ALTER COLUMN curs_inghetat_la SET DEFAULT now()', /coloanele curs_ron \/ curs_inghetat_la nu sunt cele livrate/],
    ['un index pe marcaj', 'CREATE INDEX idx_marcaj_test ON public.comenzi_furnizor (curs_inghetat_la)', /coloanele curs_ron \/ curs_inghetat_la nu sunt cele livrate sau au alti dependenti/],
    ['o vedere depinde de marcaj', 'CREATE VIEW public.v_marcaj_test AS SELECT id, curs_inghetat_la FROM public.comenzi_furnizor', /coloanele curs_ron \/ curs_inghetat_la nu sunt cele livrate sau au alti dependenti/],
    // review r3: protectia liniilor
    ['protectia liniilor dezactivata', 'ALTER TABLE public.comenzi_furnizor_linii DISABLE TRIGGER trg_cfl_receptionata_protejata', /functiile \/ trigger-ele cursului si protectia liniilor nu sunt cele livrate/],
    ['protectia liniilor cu alt corp', MIG.slice(MIG.indexOf(ANTET_PROTEJATA), MIG.indexOf('REVOKE ALL ON FUNCTION public.fn_cfl_receptionata_protejata')).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION').replace('OLD.cantitate_intrata_stoc > 0', 'OLD.cantitate_intrata_stoc > 1'), /functiile \/ trigger-ele cursului si protectia liniilor nu sunt cele livrate/],
    ['functia protectiei folosita si pe alt tabel', 'CREATE TRIGGER trg_alt2 BEFORE DELETE ON public.comenzi_furnizor_receptii FOR EACH ROW EXECUTE FUNCTION public.fn_cfl_receptionata_protejata()', /functiile \/ trigger-ele cursului si protectia liniilor nu sunt cele livrate/],
  ]
  for (const [nume, sql, re] of DERIVE) {
    const x = await bazaAzi(); await aplica(x); await x.exec(sql)
    const inainte = await stare(x)
    const rr = await revino(x)
    ok(!rr.ok && re.test(rr.err) && egal(await stare(x), inainte), `deriva (${nume}) = revenirea refuza, nimic schimbat (${(rr.err || 'TRECE').slice(0, 90)})`)
  }
}

// amprentele corpurilor dintr-un text de migrare (mutant); reamprenteaza(t, sursa) le scrie in textul t (migrarea insasi sau proba pe clona)
const corpDinText = (t, antet, pana) => { const s = t.slice(t.indexOf(antet), t.indexOf(pana, t.indexOf(antet))); return s.slice(s.indexOf('AS $f$') + 6, s.indexOf('$f$;')) }
const amprente = sursa => ({
  stoc: md5(corpDinText(sursa, ANTET_STOC_OR, '-- --- Postconditii')),
  dovada: md5(corpDinText(sursa, ANTET_DOVADA, '-- regula cursului')),
  regula: md5(corpDinText(sursa, ANTET_REGULA, '-- trigger INVOKER')),
  trigger: md5(corpDinText(sursa, ANTET_TRIGGER, 'REVOKE ALL ON FUNCTION public.fn_cf_curs_dovada_intern')),
  protejata: md5(corpDinText(sursa, ANTET_PROTEJATA, 'REVOKE ALL ON FUNCTION public.fn_cfl_receptionata_protejata')),
})
const reamprenteaza = (t, sursa = t) => { const a = amprente(sursa); return t.split(`'${MD5_STOC_NOU}'`).join(`'${a.stoc}'`).split(`'${MD5_DOVADA}'`).join(`'${a.dovada}'`).split(`'${MD5_REGULA}'`).join(`'${a.regula}'`).split(`'${MD5_TRIGGER}'`).join(`'${a.trigger}'`).split(`'${MD5_PROTEJATA}'`).join(`'${a.protejata}'`) }
const MUTANTI = [
  ['EUR trece pretul ca lei', s => s.replace("  IF upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI') THEN\n    v_pret_lei := v_l.pret_unitar;", "  IF upper(btrim(coalesce(v_cf.moneda, ''))) IN ('RON', 'LEI', 'EUR') THEN\n    v_pret_lei := v_l.pret_unitar;")],
  ['rotunjire la 2 zecimale', s => s.replace('v_pret_lei := round(v_l.pret_unitar * v_cf.curs_ron, 4);', 'v_pret_lei := round(v_l.pret_unitar * v_cf.curs_ron, 2);')],
  ['fara rotunjire', s => s.replace('v_pret_lei := round(v_l.pret_unitar * v_cf.curs_ron, 4);', 'v_pret_lei := v_l.pret_unitar * v_cf.curs_ron;')],
  ['comanda fara curs intra in stoc cu pretul in valuta', s => s.replace(/  ELSIF v_cf\.curs_ron IS NULL THEN\n    RAISE EXCEPTION 'CF_CURS_LIPSA[^\n]*\n[^\n]*\n/, '  ELSIF v_cf.curs_ron IS NULL THEN\n    v_pret_lei := v_l.pret_unitar;\n')],
  ['pretul 0 convertit cu marcaj', s => s.replace('  ELSIF v_l.pret_unitar = 0 THEN\n    v_pret_lei := 0;\n  ELSE\n', '  ELSE\n')],
  // jak r1 P1: ramurile 0 / NULL inaintea verificarii cursului = comanda veche fara curs intra tacit in stoc cu pretul 0 / fara pret
  ['comanda veche fara curs intra in stoc cu pretul 0 sau NULL', s => s.replace(/  ELSIF v_cf\.curs_ron IS NULL THEN\n(    RAISE EXCEPTION 'CF_CURS_LIPSA[^\n]*\n[^\n]*\n)  ELSIF v_l\.pret_unitar IS NULL THEN\n    v_pret_lei := NULL;\n  ELSIF v_l\.pret_unitar = 0 THEN\n    v_pret_lei := 0;\n/,
    '  ELSIF v_l.pret_unitar IS NULL THEN\n    v_pret_lei := NULL;\n  ELSIF v_l.pret_unitar = 0 THEN\n    v_pret_lei := 0;\n  ELSIF v_cf.curs_ron IS NULL THEN\n$1')],
  ['mostenirea prea larga (si cursul sters)', s => s.replace("AND upper(btrim(coalesce(p_old.moneda, ''))) NOT IN ('RON', 'LEI') AND p_old.curs_ron IS NULL;", "AND upper(btrim(coalesce(p_old.moneda, ''))) NOT IN ('RON', 'LEI');")],
  // jak r1 P2: mostenirea fara conditia "aceeasi moneda" lasa EUR -> USD fara curs
  ['mostenirea permite schimbarea monedei', s => s.replace('v_mostenire := v_update AND NOT v_moneda_schimbata AND p_old.status IN', 'v_mostenire := v_update AND p_old.status IN')],
  ['fara inghetare dupa receptie', s => s.replace('    IF coalesce(v_dovada, true) THEN\n      RETURN', '    IF false THEN\n      RETURN')],
  ['dovada doar din campurile comenzii (fara linii / jurnal)', s => s.replace('  RETURN EXISTS (SELECT 1 FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = p_cf.id AND public.fn_cf_dovada_receptie_intern(l, p_cf));', '  RETURN false;')],
  // jak r1 P1: inghetarea fara marcaj permanent = statusul intors la emisa dezgheata cursul
  ['inghetarea nu e permanenta (marcajul ignorat)', s => s.replace('    v_dovada := p_old.curs_inghetat_la IS NOT NULL OR public.fn_cf_curs_dovada_intern(p_old) OR public.fn_cf_curs_dovada_intern(p_new);', '    v_dovada := public.fn_cf_curs_dovada_intern(p_old);')],
  ['marcajul nu se scrie', s => s.replace("  IF NEW.curs_inghetat_la IS NULL AND (public.fn_cf_curs_dovada_intern(NEW) OR (TG_OP = 'UPDATE' AND public.fn_cf_curs_dovada_intern(OLD))) THEN\n    NEW.curs_inghetat_la := now();\n  END IF;\n", '')],
  // jak r2 P1: marcajul doar din randul nou = comanda veche receptionata isi pierde dovada la prima scriere care ii intoarce statusul
  ['marcajul doar din randul nou', s => s.replace(" OR (TG_OP = 'UPDATE' AND public.fn_cf_curs_dovada_intern(OLD))) THEN\n    NEW.curs_inghetat_la := now();", ") THEN\n    NEW.curs_inghetat_la := now();")],
  ['marcajul se poate sterge de mana', s => s.replace('  IF (CASE WHEN v_update THEN p_new.curs_inghetat_la IS DISTINCT FROM p_old.curs_inghetat_la ELSE p_new.curs_inghetat_la IS NOT NULL END) THEN', '  IF false THEN')],
  ['dovada doar pe randul vechi (receptie + alt curs in aceeasi scriere)', s => s.replace(' OR public.fn_cf_curs_dovada_intern(p_new);', ';')],
  ['dreptul cursului neverificat', s => s.replace('  IF p_client AND v_curs_schimbat AND NOT coalesce(public.fn_cf_drept_achizitii_intern(p_uid), false) THEN', '  IF false THEN')],
  ['RON cu curs acceptat', s => s.replace("  IF v_lei AND p_new.curs_ron IS NOT NULL THEN\n    RETURN 'CF_CURS_INUTIL", "  IF false THEN\n    RETURN 'CF_CURS_INUTIL")],
  ['emiterea fara curs acceptata', s => s.replace('  IF v_emisa AND NOT v_lei AND p_new.curs_ron IS NULL AND NOT v_mostenire THEN', '  IF false THEN')],
  // review r3: fara protectie, stergerea unei linii cu receptie (DELETE, in afara trigger-ului comenzii) ar scoate ultima dovada a receptiei
  ['linia receptionata se poate sterge', s => s.replace('  IF OLD.cantitate_primita IS NOT NULL OR OLD.cantitate_intrata_stoc > 0\n     OR EXISTS (SELECT 1 FROM public.comenzi_furnizor_receptii r WHERE r.linie_id = OLD.id) THEN', '  IF false THEN')],
  ['trigger-ul doar pe coloanele cursului', s => s.replace('CREATE TRIGGER trg_cf_curs_valuta BEFORE INSERT OR UPDATE ON public.comenzi_furnizor', 'CREATE TRIGGER trg_cf_curs_valuta BEFORE INSERT OR UPDATE OF curs_ron, moneda, status ON public.comenzi_furnizor')],
  ['drept in plus dat de migrare (functia trigger pentru authenticated)', s => s.replace('CREATE TRIGGER trg_cf_curs_valuta', 'GRANT EXECUTE ON FUNCTION public.fn_cf_curs_valuta() TO authenticated;\nCREATE TRIGGER trg_cf_curs_valuta')],
  ['CHECK-ul coloanei fara limita de zecimale', s => s.replace('CHECK (curs_ron IS NULL OR (curs_ron > 0 AND curs_ron < 1000 AND curs_ron = round(curs_ron, 4)))', 'CHECK (curs_ron IS NULL OR (curs_ron > 0 AND curs_ron < 1000))')],
]
// scenariile comportamentale care trebuie sa prinda fiecare mutant (intoarce null daca totul e "corect", altfel ce a picat)
async function scenariiPrind(t) {
  const d = await bazaAzi()
  const a = await aplica(d, t)
  if (!a.ok) return 'aplicare refuzata'
  const z = await scenariul5200(d, ACH); if (!corect5200(z)) return `5200: ${text5200(z)}`
  const r1 = await comandaNoua(d, ACH, { nr: 'E_ROT', moneda: 'EUR', status: 'emisa', curs: 4.9871, cant: 3, pret: 3.3333, reper: 'MAT_ROT' })
  await upd(d, ACH, r1.id, "status = 'receptionata'")
  const r2 = await intraStoc(d, ACH, r1.linie, 3); if (r2.err || r2.pret !== '16.6235') return `rotunjire: ${r2.err || r2.pret}`
  const l2 = await intraStoc(d, ACH, await idLinie(d, 'MOSTENIRE_EUR_3'), 1); if (!refuz(l2, 'CF_CURS_LIPSA')) return `veche fara curs: ${l2.err || 'a intrat cu ' + l2.pret}`
  // jak r2 P1: comanda veche receptionata, statusul intors la emisa la prima scriere -> cursul completat apoi nu se mai schimba
  const m3 = await idComanda(d, 'MOSTENIRE_EUR_3')
  const g1 = await upd(d, ACH, m3, "status = 'emisa'"); if (g1.err) return `veche receptionata, status intors: ${g1.err}`
  const g2 = await upd(d, ACH, m3, 'curs_ron = 5'); if (g2.err) return `veche receptionata, curs completat: ${g2.err}`
  const g3 = await upd(d, ACH, m3, 'curs_ron = 6'); if (!refuz(g3, 'CF_CURS_INGHETAT')) return `veche receptionata, statusul intors: cursul se schimba (${g3.err || 'a trecut'})`
  const a1 = await comandaNoua(d, ACH, { nr: 'E_FARA_CURS', moneda: 'EUR', status: 'emisa' }); if (!refuz(a1, 'CF_CURS_LIPSA')) return `emitere fara curs: ${a1.err || 'a trecut'}`
  const a2 = await comandaNoua(d, ACH, { nr: 'E_OK', moneda: 'EUR', status: 'emisa', curs: 5 }); if (a2.err) return `emitere cu curs: ${a2.err}`
  const a5 = await upd(d, ACH, a2.id, 'curs_ron = NULL'); if (!refuz(a5, 'CF_CURS_LIPSA')) return `stergerea cursului: ${a5.err || 'a trecut'}`
  const a6 = await comandaNoua(d, ACH, { nr: 'R_CU_CURS', moneda: 'RON', curs: 5 }); if (!refuz(a6, 'CF_CURS_INUTIL')) return `RON cu curs: ${a6.err || 'a trecut'}`
  const v2 = await upd(d, VIEW, a2.id, 'curs_ron = 4.5'); if (!refuz(v2, 'CF_DREPT', '42501')) return `viewer schimba cursul: ${v2.err || 'a trecut'}`
  const a8 = await comandaNoua(d, ACH, { nr: 'E_CURS_RAU', moneda: 'EUR', status: 'emisa', curs: 5.12345 }); if (!a8.err) return 'curs cu 5 zecimale acceptat'
  const j = await comandaNoua(d, ACH, { nr: 'E_JURNAL', moneda: 'EUR', status: 'emisa', curs: 5 })
  await d.exec(`INSERT INTO public.comenzi_furnizor_receptii (linie_id, tip, cantitate, cheie, moment, creat_de) VALUES (${j.linie}, 'receptie', 1, gen_random_uuid(), now(), '${ACH}')`)
  const j2 = await upd(d, ACH, j.id, 'curs_ron = 5.1'); if (!refuz(j2, 'CF_CURS_INGHETAT')) return `inghetare din jurnal: ${j2.err || 'a trecut'}`
  const dl1 = await caRol(d, 'authenticated', ACH, `DELETE FROM public.comenzi_furnizor_linii WHERE id = ${j.linie} RETURNING id`); if (!refuz(dl1, 'CF_LINIE_RECEPTIONATA')) return `stergerea liniei cu receptie: ${dl1.err || 'a trecut'}`
  const f1 = await upd(d, ACH, a2.id, "status = 'receptionata'"); if (f1.err) return `receptionata: ${f1.err}`
  const f2 = await upd(d, ACH, a2.id, 'curs_ron = 6'); if (!refuz(f2, 'CF_CURS_INGHETAT')) return `inghetare dupa receptie: ${f2.err || 'a trecut'}`
  // jak r1: inghetarea permanenta (statusul intors), marcajul de mana, moneda pe comanda veche, pretul 0 fara curs, receptie + curs in aceeasi scriere
  const f5 = await upd(d, ACH, a2.id, "status = 'emisa'"); if (f5.err) return `intoarcerea statusului: ${f5.err}`
  const f6 = await upd(d, ACH, a2.id, 'curs_ron = 6'); if (!refuz(f6, 'CF_CURS_INGHETAT')) return `inghetare dupa intoarcerea statusului: ${f6.err || 'a trecut'}`
  const f8 = await upd(d, ACH, a2.id, 'curs_inghetat_la = NULL'); if (!refuz(f8, 'CF_CURS_INGHETAT')) return `marcajul sters de mana: ${f8.err || 'a trecut'}`
  const h1b = await upd(d, ACH, await idComanda(d, 'MOSTENIRE_EUR_2'), "moneda = 'USD'"); if (!refuz(h1b, 'CF_CURS_LIPSA')) return `comanda veche EUR -> USD fara curs: ${h1b.err || 'a trecut'}`
  const l3 = await intraStoc(d, ACH, await idLinie(d, 'MOSTENIRE_EUR_0'), 1); if (!refuz(l3, 'CF_CURS_LIPSA')) return `veche fara curs, pret 0: ${l3.err || 'a intrat cu ' + l3.pret}`
  const l4 = await intraStoc(d, ACH, await idLinie(d, 'MOSTENIRE_EUR_NULL'), 1); if (!refuz(l4, 'CF_CURS_LIPSA')) return `veche fara curs, fara pret: ${l4.err || 'a intrat cu ' + l4.pret}`
  const s1 = await comandaNoua(d, ACH, { nr: 'E_SIM', moneda: 'EUR', status: 'emisa', curs: 5 })
  const s2 = await upd(d, ACH, s1.id, "status = 'receptionata', curs_ron = 6"); if (!refuz(s2, 'CF_CURS_INGHETAT')) return `receptie + alt curs in aceeasi scriere: ${s2.err || 'a trecut'}`
  return null
}
if (ruleaza('t4')) {
  console.log('t4 mutanti de cod (fiecare trebuie prins comportamental sau de postconditiile migrarii)')
  for (const [nume, f] of MUTANTI) {
    const t0 = f(MIG)
    if (t0 === MIG) { ok(false, `mutant ${nume}: inlocuirea nu s-a aplicat`); continue }
    const prins = await scenariiPrind(reamprenteaza(t0))
    // mutantii din afara corpurilor (trigger-ul, GRANT, CHECK) ii prind postconditiile (aplicare refuzata); restul trebuie prinsi COMPORTAMENTAL
    const structural = /trigger-ul doar pe coloanele|drept in plus|CHECK-ul coloanei/.test(nume)
    ok(structural ? prins === 'aplicare refuzata' : (prins !== null && prins !== 'aplicare refuzata'), `mutant ${nume}: prins (${prins})`)
  }
  const martor = await scenariiPrind(MIG)
  ok(martor === null, `migrarea nemodificata trece toate scenariile (martor) (${martor || 'ok'})`)
}

if (ruleaza('t5')) {
  console.log('t5 proba pe clona (supabase/tests) rulata aici, dupa aplicare; mutantii prinsi de ea')
  const BRUT = citeste(F_CLONA)
  ok(/^[\x09\x0a\x20-\x7e]*$/.test(BRUT), 'scriptul de clona: ASCII, fara CR')
  const text = CLONA.replace(/^\\set .*$/m, '')
  const ruleazaClona = async (d, txt = text) => {
    const note = []
    try { const rez = await d.exec(txt, { onNotice: n => note.push(n.message) }); const fin = rez.map(x => x.rows?.[0]?.rezultat).filter(Boolean)[0]; return { note, fin } }
    catch (e) { await d.exec('ROLLBACK').catch(() => {}); return { err: e.message, note } }
  }
  const d = await bazaAzi(); await aplica(d)
  const s0 = await stare(d)
  const r = await ruleazaClona(d)
  const gata = (x, neacoperite) => !x.err && x.note.some(n => /^OK A:/.test(n)) && ['EUR', 'RON', 'ZERO'].every(p => x.note.some(n => n.startsWith(`OK B ${p}:`)))
    && x.fin === `PROBA_20270325a_GATA neacoperite=${neacoperite}`
  ok(gata(r, 0) && r.note.some(n => /^OK C: comanda veche MOSTENIRE_EUR(_3)? \(EUR\): fara curs refuz CF_CURS_LIPSA; moneda nu se schimba fara curs; curs completat; CF_CURS_INGHETAT la schimbare; pretul miscarii 62\.5(000)? = 12\.5 x 5$/.test(n))
    && r.note.some(n => /^OK A: .*inghetarea ramane si cu statusul intors la emisa; marcajul nu se sterge de mana$/.test(n)),
    `clona: A (cu A5 / A6), B (EUR / RON / ZERO), C pe comanda veche cu dovada trec, neacoperite=0 (${r.err || r.note.filter(n => /^(OK|NEACOPERIT)/.test(n)).map(n => n.slice(0, 60)).join(' | ')} | ${r.fin})`)
  ok(egal(await stare(d), s0), 'clona: ROLLBACK, nicio urma (functii, comanda, linii, stoc, miscari)')
  // fara comenzi vechi: C = NEACOPERIT, spus in linia finala (nu "GATA" curat)
  { const x = await bazaAzi(); await aplica(x); await x.exec("DELETE FROM public.comenzi_furnizor_linii WHERE comanda_furnizor_id IN (SELECT id FROM public.comenzi_furnizor WHERE numar_comanda LIKE 'MOSTENIRE%'); DELETE FROM public.comenzi_furnizor WHERE numar_comanda LIKE 'MOSTENIRE%'")
    const rx = await ruleazaClona(x)
    ok(gata(rx, 1) && rx.note.some(n => /^NEACOPERIT C:/.test(n)), `clona fara comenzi vechi: A si B trec, C NEACOPERIT, linia finala spune neacoperite=1 (${rx.err || rx.fin})`) }
  { const c = await bazaAzi(); ok(/nu e aplicata/.test((await ruleazaClona(c)).err || ''), 'clona fara migrare = oprire cu mesaj clar') }
  // mutantii: proba primeste amprenta MUTANTULUI (altfel ar cadea la "nu e aplicata") si trebuie sa pice pe scenariul COMPORTAMENTAL al lui
  const PRINDE = [['EUR trece pretul ca lei', /^PROBA B EUR: pretul miscarii 10(\.0000)? \(asteptat 50\)/],
    ['comanda fara curs intra in stoc cu pretul in valuta', /^PROBA C1: intrarea in stoc fara curs a trecut/], ['fara inghetare dupa receptie', /^PROBA A4: schimbarea cursului dupa receptie a trecut/],
    ['emiterea fara curs acceptata', /^PROBA A1: emiterea in EUR fara curs a trecut/], ['RON cu curs acceptat', /^PROBA A3: comanda in RON cu curs a trecut/],
    ['pretul 0 convertit cu marcaj', /^PROBA B ZERO: motivul are marcaj de conversie/],
    ['inghetarea nu e permanenta (marcajul ignorat)', /^PROBA A5: schimbarea cursului dupa intoarcerea statusului la emisa a trecut/],
    ['marcajul nu se scrie', /^PROBA A4: marcajul inghetarii \(curs_inghetat_la\) lipseste dupa receptie/],
    ['marcajul se poate sterge de mana', /^PROBA A6: stergerea marcajului inghetarii a trecut/],
    ['marcajul doar din randul nou', /^PROBA C1c: comanda veche .* statusul intors si campurile de receptie golite, marcajul inghetarii lipseste/]]
  for (const [nume, re] of PRINDE) {
    const tm = reamprenteaza(MUTANTI.find(m => m[0] === nume)[1](MIG))
    const x = await bazaAzi(); const ax = await aplica(x, tm)
    const rx = ax.ok ? await ruleazaClona(x, reamprenteaza(text, tm)) : { err: 'aplicare refuzata' }
    ok(ax.ok && !!rx.err && !/nu e aplicata/.test(rx.err) && re.test(rx.err), `clona prinde mutantul ${nume} pe scenariul lui (${(rx.err || 'TRECE').slice(0, 90)})`)
  }
  // "rotunjire la 2 zecimale" nu schimba scenariul 5.200 (preturi rotunde): clona il prinde doar daca comanda veche are pret cu zecimale;
  // 12.5 x 5 = 62.5 e exact si la 2 zecimale -> mutantul e prins de proba LOCALA (t4), iar aici se spune explicit ca proba pe clona NU il prinde
  { const tm = reamprenteaza(MUTANTI.find(m => m[0] === 'rotunjire la 2 zecimale')[1](MIG)); const x = await bazaAzi(); await aplica(x, tm)
    const rx = await ruleazaClona(x, reamprenteaza(text, tm))
    ok(!rx.err, 'limita declarata: proba pe clona NU prinde "rotunjire la 2 zecimale" pe datele ei (preturi fara zecimale); il prinde t4') }
  // limite declarate: C alege comanda veche CU dovada (acolo moneda e oricum inghetata) si doar linii cu pret <> 0 -> cei doi mutanti ii prinde t4
  for (const nume of ['mostenirea permite schimbarea monedei', 'comanda veche fara curs intra in stoc cu pretul 0 sau NULL', 'linia receptionata se poate sterge']) {
    const tm = reamprenteaza(MUTANTI.find(m => m[0] === nume)[1](MIG)); const x = await bazaAzi(); await aplica(x, tm)
    const rx = await ruleazaClona(x, reamprenteaza(text, tm))
    ok(!rx.err, `limita declarata: proba pe clona NU prinde "${nume}" pe datele ei; il prinde t4`)
  }
  // martor: cu amprenta adaptata, o migrare NEmutanta trece proba (adaptarea in sine nu produce esecul)
  { const x = await bazaAzi(); await aplica(x); ok(gata(await ruleazaClona(x, reamprenteaza(text, MIG)), 0), 'martor: proba cu amprenta recalculata din migrarea nemodificata trece') }
  // predicatele probei: miscarea absenta / NULL in verificari = esec, nu OK
  { const x = await bazaAzi(); await aplica(x)
    const rx = await ruleazaClona(x, text.replace("SELECT sm.pret_unitar, sm.motiv INTO v_m FROM public.stocuri_miscari sm WHERE sm.id = (v_r ->> 'miscare_id')::bigint;\n    IF NOT FOUND THEN RAISE EXCEPTION 'PROBA B %", "SELECT sm.pret_unitar, sm.motiv INTO v_m FROM public.stocuri_miscari sm WHERE sm.id = -1;\n    IF NOT FOUND THEN RAISE EXCEPTION 'PROBA B %"))
    ok(!!rx.err && /PROBA B EUR: miscarea .* nu exista/.test(rx.err), `clona B: miscarea absenta = esec, nu OK (${(rx.err || 'TRECE').slice(0, 70)})`) }
  { const x = await bazaAzi(); await aplica(x)
    const rx = await ruleazaClona(x, text.replace("SELECT s.cantitate, s.cost_mediu, round(s.cantitate * s.cost_mediu, 2) AS valoare INTO v_st", "SELECT s.cantitate, NULL::numeric AS cost_mediu, round(s.cantitate * s.cost_mediu, 2) AS valoare INTO v_st"))
    ok(!!rx.err && /PROBA B EUR: stoc 100 buc, cost NULL/.test(rx.err), `clona B: cost NULL = esec, nu OK (${(rx.err || 'TRECE').slice(0, 70)})`) }
}

if (ruleaza('t6')) {
  console.log('t6 previzualizarea (doar citire): istoricul gresit separat de miscarile convertite; comenzile de completat')
  const d = await bazaAzi()
  const vechi = await intraStoc(d, ACH, await idLinie(d, 'MOSTENIRE_EUR'), 1)   // corpul de azi: 12.5 EUR scris ca lei (istoric gresit)
  ok(vechi.pret === '12.5', 'istoric: o miscare EUR scrisa ca lei inainte de migrare')
  let rez0 = null, err0 = null
  try { rez0 = await d.exec(PREV.replace(/^\\set .*$/m, '')) } catch (e) { err0 = e.message }
  ok(!err0 && (rez0 || []).some(x => x.rows?.length && 'pret_scris_ca_lei' in x.rows[0]), `previzualizarea merge si INAINTE de migrare (sectiunile 1-2; 3 sarita) (${err0 || 'ok'})`)
  await aplica(d)
  await upd(d, ACH, await idComanda(d, 'MOSTENIRE_EUR_2'), 'curs_ron = 5')
  const z = await scenariul5200(d, ACH)   // dupa migrare: miscari convertite (marcaj) si o miscare RON
  ok(corect5200(z), 'scenariul 5.200 scris dupa migrare')
  const m0 = (await d.query('SELECT count(*)::int AS c FROM public.stocuri_miscari')).rows[0].c
  let rez = null, err = null
  try { rez = await d.exec(PREV.replace(/^\\set .*$/m, '')) } catch (e) { err = e.message }
  ok(!err, `previzualizarea ruleaza fara eroare (${err || 'ok'})`)
  const tabele = (rez || []).map(x => x.rows || [])
  const detaliu = tabele.filter(r => r.length && 'pret_scris_ca_lei' in r[0])[0] || []
  ok(detaliu.length === 1 && detaliu[0].numar_comanda === 'MOSTENIRE_EUR' && detaliu[0].pret_scris_ca_lei === '12.5', `detaliul listeaza exact miscarea veche EUR scrisa ca lei, nu pe cele convertite / RON / 0 (${detaliu.length} randuri)`)
  const sumar = tabele.filter(r => r.length && 'cu_pret_gresit' in r[0])[0] || []
  const s = Object.fromEntries(sumar.map(r => [r.moneda, r]))
  ok(!!s.EUR && Number(s.EUR.miscari) === 3 && Number(s.EUR.cu_pret_gresit) === 1 && Number(s.EUR.convertite_cu_curs) === 1 && Number(s.EUR.cu_pret_zero) === 1 && Number(s.EUR.valoare_scrisa_gresit_ca_lei) === 12.5,
    `sumarul EUR: 3 miscari = 1 gresita (12.5) + 1 convertita + 1 pret 0 (${JSON.stringify(s.EUR)})`)
  const comenzi = tabele.filter(r => r.length && 'stare_curs' in r[0])[0] || []
  const c = Object.fromEntries(comenzi.map(r => [r.numar_comanda, r]))
  ok(c.MOSTENIRE_EUR?.stare_curs === 'de completat cursul' && c.MOSTENIRE_EUR.valoare_la_curs === null && c.MOSTENIRE_EUR.valoare_in_moneda === '125.00'
    && c.MOSTENIRE_EUR_2?.stare_curs === 'curs completat' && c.MOSTENIRE_EUR_2.valoare_la_curs === '625.00' && !c.VECHE_RON && !c.S5200_RON && c.S5200_EUR?.valoare_la_curs === '5000.00',
    `comenzile in alta moneda: de completat / completat, valoarea la curs doar cu curs; RON nu apare (${JSON.stringify(c.MOSTENIRE_EUR)} / ${JSON.stringify(c.MOSTENIRE_EUR_2)})`)
  ok((await d.query('SELECT count(*)::int AS c FROM public.stocuri_miscari')).rows[0].c === m0, 'nimic scris')
}

console.log(`\n${nrOk} OK, ${esec} NU`)
process.exit(esec ? 1 : 0)
