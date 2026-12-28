// Proba LOCALA a migrarilor 20270326a (salvarea comenzii furnizor pe server, atomic) si 20270326b (anularea returului pune la loc valoarea in
// lei) pe PGlite 0.4.x (PG 17) - NU atinge nicio baza reala.
// Baza "de azi" = cea din proba 20270325a (supabase/tests/pglite/20270312a_chat_web_baza.mjs + scheletul 320 + migrarea 20270320a prin runner +
// trigger-ul de cost mediu din productie + protectia liniilor 20270110a) + ce cere 20270326a in plus: cererile interne cu coloanele reale
// (scheletul 20270110a = exportul productiei: comenzi, comanda_linii, notifications, functiile si trigger-ele lor, verbatim), drepturile 20270110a
// pe fn_cfl_protectie, un INLOCUITOR pentru fn_next_numar_comanda_furnizor (corpul din productie nu e in repo: constanta c_numar din migrare se
// inlocuieste local cu amprenta inlocuitorului - limita declarata; pe clona se verifica amprenta reala, din 20261209a) + migrarile 20270325a si
// 20270325b aplicate prin runner. Date sintetice: owner, un cont Achizitii, un viewer, comenzile vechi din proba 325a (EUR fara curs, emise).
// Asteptarile vin din review-urile r63 (#1527 r4, #1540 r5, Acces r4 / r5) si din aritmetica, nu din codul testat:
//   8/8/8 -> 7/11/6 pe comanda emisa trece (2.400); 7/11/8 = 2.600 refuz, nimic scris; (15 x 32,80 + 8) x 5 = exact 2.500 pe numeric = refuz;
//   2.499,996 rotunjit la bani = 2.500 = refuz; versiunea veche = conflict fara scriere; reperul legat nu scade sub cerere / nu-si schimba
//   materialul fara desprindere explicita; telefonica -> formala = judecata ca o emitere.
// Sectiuni: t0 preflight (refuzuri fara nicio schimbare), t1 aplicarea, t2 comportamentul (P1 + identitate + legatura + versiune), t3 revenirea,
// t4 mutanti de cod (prinsi comportamental), t5 proba pe clona (supabase/tests) rulata aici + mutantii prinsi de ea, t6 migrarea 20270326b,
// t7 poarta Izometriei REALA (fn_izo_porti_lipsa din 20270229b, scripts/pglite/fixturi/porti_reale_in_baza.mjs) inainte / dupa fiecare pas al
// lantului 325a -> 325b -> 326a -> 326b, al revenirilor si al reaplicarii; forma a4e661a2 = exact cele 2 lipsuri de pe clona (28.12.2026).
// Rulare (din radacina): npm install --prefix .tmp/pglite @electric-sql/pglite@0.4.6 && node scripts/pglite/test_achizitii_comanda_server_local.mjs [t0..t7]
import { randomUUID } from 'node:crypto'
import { citeste, bazaChat, caRunner, ROOT } from '../../supabase/tests/pglite/20270312a_chat_web_baza.mjs'
import { sqlPortiReale, lipsurePorti, lipsuriNoi } from './fixturi/porti_reale_in_baza.mjs'
import { NUME as NUME_325A, F_MIG as F_MIG_325A, F_REV as F_REV_325A, NUME_B as NUME_325B, F_MIG_B as F_MIG_325B, F_REV_B as F_REV_325B,
  F_SCHELET_320, F_MIG_320, F_APLICA_AZI, SIG_APLICA } from '../achizitii/20270325a_corpuri.mjs'
import { md5, NUME, F_MIG, F_REV, F_CLONA, F_CONC, F_MIG_110, F_SCHELET_110, SIG_SALVEAZA, ANTET_SALVEAZA, ATR_SALVEAZA, corpSalveaza,
  SIG_PRAG, ANTET_PRAG_OR, corpPragNou, MD5_PRAG_AZI, DEF_TRG_PRAG, MD5_NEXT_NUMAR, SIG_NEXT_NUMAR, CHECK_RPC_AZI, CHECK_RPC_NOU,
  corpReia, corpInchide, corpDrept, corpDovadaReceptie, corpProtectie, corpTouch, corpAutomatch, corpCflSync, corpCfSync, corpRollup,
  SIG_REIA, SIG_TOUCH, SIG_NEXT_NUMAR as SIG_NUMAR,
  NUME_B, F_MIG_B, F_REV_B, F_CLONA_B, SIG_RETUR, SIG_ANULEAZA, ANTET_RETUR_OR, ANTET_ANULEAZA_OR, corpReturAzi, corpAnuleazaAzi, corpReturNou, corpAnuleazaNou } from '../achizitii/20270326a_corpuri.mjs'

process.on('uncaughtException', e => { console.log('EROARE NEASTEPTATA: ' + e.message); process.exit(1) })
process.on('unhandledRejection', e => { console.log('EROARE NEASTEPTATA: ' + (e && e.message)); process.exit(1) })
const alese = process.argv.slice(2)
const ruleaza = t => alese.length === 0 || alese.includes(t)
let esec = 0, nrOk = 0
const ok = (c, m) => { nrOk++; if (c) console.log('  OK  ' + m); else { esec++; console.log('  NU  ' + m) } }
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const n2 = v => v === null || v === undefined ? 'NULL' : Number(v).toFixed(2)
const n4 = v => v === null || v === undefined ? 'NULL' : Number(v).toFixed(4)
const scurt = (s, n = 110) => (s || 'TRECE').replace(/\s+/g, ' ').slice(0, n)

const MIG = citeste(F_MIG), REV = citeste(F_REV), CLONA = citeste(F_CLONA), CONC = citeste(F_CONC)
const MIG_B = citeste(F_MIG_B), REV_B = citeste(F_REV_B), CLONA_B = citeste(F_CLONA_B)
const MIG_325A = citeste(F_MIG_325A), REV_325A = citeste(F_REV_325A), MIG_325B = citeste(F_MIG_325B), REV_325B = citeste(F_REV_325B)
const SCHELET_320 = citeste(F_SCHELET_320), MIG_320 = citeste(F_MIG_320), APLICA_AZI = citeste(F_APLICA_AZI)
const MIG_110 = citeste(F_MIG_110), SCHELET_110 = citeste(F_SCHELET_110)
const felie = (txt, de, pana) => {
  const a = txt.indexOf(de), b = txt.indexOf(pana, a + de.length)
  if (a < 0 || b < 0) throw new Error('extragere esuata: ' + de)
  return txt.slice(a, b)
}
// prosrc dintr-un text de migrare (ca corpDin, dar pe textul dat - pentru mutanti)
const corpDinText = (txt, antet, delim = '$f$') => {
  const i = txt.indexOf(antet); if (i < 0) throw new Error('antet lipsa: ' + antet.slice(0, 50))
  const a = txt.indexOf('AS ' + delim, i) + ('AS ' + delim).length, b = txt.indexOf(delim + ';', a)
  return txt.slice(a, b)
}
const MD5_SALVEAZA = md5(corpSalveaza()), MD5_PRAG_NOU = md5(corpPragNou())
// plafonul de asteptare al functiei de salvare: forma livrata (SET LOCAL, fara set_config in corp) si forma de pe a4e661a2 (samanta „mutator de
// cale” a portii Izometriei, refuzata pe clona 28.12.2026) - t7
const LOCK_SALVEAZA = "  SET LOCAL lock_timeout = '5000ms';\n"
const LOCK_SALVEAZA_A4E = "  PERFORM set_config('lock_timeout', '5000ms', true);\n"
const MD5_RETUR_NOU = md5(corpReturNou()), MD5_ANULEAZA_NOU = md5(corpAnuleazaNou()), MD5_RETUR_AZI = md5(corpReturAzi()), MD5_ANULEAZA_AZI = md5(corpAnuleazaAzi())
const AMPRENTE_110 = { reia: md5(corpReia()), inchide: md5(corpInchide()), drept: md5(corpDrept()), dovada: md5(corpDovadaReceptie()), protectie: md5(corpProtectie()),
  touch: md5(corpTouch()), automatch: md5(corpAutomatch()), cfl_sync: md5(corpCflSync()), cf_sync: md5(corpCfSync()), rollup: md5(corpRollup()) }
// protectia liniilor (20270110a, verbatim) + drepturile ei din 20270110a (REVOKE ... FROM PUBLIC, anon, authenticated, service_role)
const PROTECTIE_110 = felie(MIG_110, 'CREATE FUNCTION public.fn_cfl_protectie()', '-- trigger: retururile se schimb')
  + 'CREATE TRIGGER trg_cfl_protectie BEFORE INSERT OR UPDATE ON public.comenzi_furnizor_linii FOR EACH ROW EXECUTE FUNCTION public.fn_cfl_protectie();\n'
  + 'REVOKE ALL ON FUNCTION public.fn_cfl_protectie() FROM PUBLIC, anon, authenticated, service_role;\n'
// inlocuitorul numarului de comanda (corpul din productie nu e in repo; amprenta reala b3161b... e verificata doar pe clona)
const CORP_NUMAR = `
BEGIN
  RETURN 'CF-' || coalesce(p_proiect_id::text, '0') || '-' || lpad(nextval('public.proba_cf_numar_seq')::text, 4, '0');
END `
const STUB_NUMAR = `CREATE SEQUENCE public.proba_cf_numar_seq;
CREATE FUNCTION public.fn_next_numar_comanda_furnizor(p_proiect_id bigint) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$${CORP_NUMAR}$f$;
REVOKE ALL ON FUNCTION public.fn_next_numar_comanda_furnizor(bigint) FROM PUBLIC, anon, service_role;`
const MD5_NUMAR_LOCAL = md5(CORP_NUMAR)
// migrarea asa cum ruleaza LOCAL: constanta c_numar = amprenta inlocuitorului (singura diferenta fata de fisierul livrat)
const cuNumarLocal = t => t.split(`'${MD5_NEXT_NUMAR}'`).join(`'${MD5_NUMAR_LOCAL}'`)
const MIG_LOCAL = cuNumarLocal(MIG)
// cererile interne, exact ca in exportul productiei (scheletul 20270110a): coloanele peste stub-urile din scheletul 320, notificarile, functiile
// (DEFINER postgres, verbatim; drepturile doar service_role) si trigger-ele lor
const COMPLETARI_326 = `
ALTER TABLE public.comenzi ADD COLUMN numar_comanda text, ADD COLUMN tip text DEFAULT 'executie' NOT NULL, ADD COLUMN deschis_de uuid,
  ADD COLUMN status text DEFAULT 'deschis' NOT NULL, ADD COLUMN finalizata_la timestamptz, ADD COLUMN created_at timestamptz DEFAULT now() NOT NULL,
  ADD COLUMN updated_at timestamptz DEFAULT now() NOT NULL, ADD COLUMN proiect_id bigint,
  ADD CONSTRAINT comenzi_status_check CHECK ((status = ANY (ARRAY['deschis'::text, 'in_analiza'::text, 'in_lucru'::text, 'comandata'::text, 'in_tranzit'::text, 'ajunsa'::text, 'finalizata'::text, 'anulata'::text, 'respinsa'::text])));
ALTER TABLE public.comanda_linii ADD COLUMN comanda_id bigint NOT NULL REFERENCES public.comenzi(id), ADD COLUMN denumire text NOT NULL, ADD COLUMN um text,
  ADD COLUMN cantitate numeric(15,3) NOT NULL, ADD COLUMN display_order integer DEFAULT 0 NOT NULL, ADD COLUMN created_at timestamptz DEFAULT now() NOT NULL;
${felie(SCHELET_110, 'CREATE TABLE public.notifications (', '-- transferurile')}
${felie(SCHELET_110, 'CREATE FUNCTION public.fn_cfl_sync_cereri()', 'CREATE FUNCTION public.fn_comercial_touch_updated_at()')}
${felie(SCHELET_110, 'CREATE TRIGGER tg_cf_touch', 'CREATE TRIGGER trg_stocuri_aplica_miscare')}
${STUB_NUMAR}
`
// ce are productia si scheletul 320 nu are (ca in proba 325a): lista statusurilor comenzii si CHECK-urile tipurilor de miscare
const COMPLETARI_PROD = `ALTER TABLE public.comenzi_furnizor ADD CONSTRAINT comenzi_furnizor_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'in_aprobare'::text, 'emisa'::text, 'in_tranzit'::text, 'ajunsa'::text, 'receptionata'::text, 'in_stoc'::text, 'anulata'::text, 'respinsa'::text])));
ALTER TABLE public.stocuri_miscari
  ADD CONSTRAINT stocuri_miscari_tip_check CHECK (tip = ANY (ARRAY['intrare_achizitie'::text, 'ajustare_plus'::text, 'ajustare_minus'::text,
    'transfer_out'::text, 'transfer_in'::text, 'consum_proiect'::text, 'corectie_initiala'::text, 'retur_furnizor'::text, 'retur_furnizor_anulare'::text])),
  ADD CONSTRAINT stocuri_miscari_retur_furnizor_check CHECK ((tip <> 'retur_furnizor' OR delta < 0) AND (tip <> 'retur_furnizor_anulare' OR delta > 0)
    AND (tip NOT IN ('retur_furnizor', 'retur_furnizor_anulare') OR ref_tip IS NOT DISTINCT FROM 'comanda_furnizor_retur'));
-- politicile de citire din 20270110a (lipsesc din scheletul 320; proba pe clona 326b citeste retururile ca utilizator logat)
CREATE POLICY cf_retururi_citire ON public.comenzi_furnizor_retururi FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.comenzi_furnizor cf WHERE cf.id = comenzi_furnizor_retururi.comanda_furnizor_id));
CREATE POLICY cf_receptii_citire ON public.comenzi_furnizor_receptii FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.comenzi_furnizor_linii l JOIN public.comenzi_furnizor cf ON cf.id = l.comanda_furnizor_id
                                             WHERE l.id = comenzi_furnizor_receptii.linie_id));`
const U = i => `d0000000-0000-4000-8000-${String(i).padStart(12, '0')}`
const OWN = U(1), ACH = U(2), VIEW = U(3)
const PROIECT = 1, PROIECT2 = 2
const DATE_AZI = `
INSERT INTO auth.users (id, email) SELECT ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'azi' || i || '@example.invalid' FROM generate_series(1, 3) i;
INSERT INTO public.profiles (id, email, name, role, is_owner, can_create_comenzi) VALUES
  ('${OWN}', 'azi1@example.invalid', 'OWNER AZI', 'superadmin', true, false),
  ('${ACH}', 'azi2@example.invalid', 'ACHIZITII AZI', 'manager', false, true),
  ('${VIEW}', 'azi3@example.invalid', 'VIEWER AZI', 'manager', false, false);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${ACH}', 'achizitii', 'editor'), ('${VIEW}', 'achizitii', 'viewer');
INSERT INTO public.executie_proiecte (nume) VALUES ('Proiect azi'), ('Proiect doi');
INSERT INTO public.sites (id, name) VALUES (7, 'Santier azi');
-- doi furnizori (r4: confirmarea juridica la schimbarea furnizorului); r5: numele (coloana din productie) - proba pe clona S12 isi creeaza furnizorii
ALTER TABLE public.logistica_furnizori ADD COLUMN nume text;
INSERT INTO public.logistica_furnizori (id) VALUES (1), (2);
SELECT setval(pg_get_serial_sequence('public.logistica_furnizori', 'id'), 100);
-- comenzile VECHI (dinaintea 20270325a): EUR fara curs, emise / receptionate; RON (ca in proba 325a)
INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status, proiect_id) VALUES
  ('MOSTENIRE_EUR', 'sediu', 'EUR', 'receptionata', NULL), ('MOSTENIRE_EUR_MARE', 'sediu', 'EUR', 'emisa', NULL), ('VECHE_RON', 'sediu', 'RON', 'emisa', NULL);
INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar)
  SELECT c.id, 'MAT_' || c.numar_comanda, 'buc', CASE c.numar_comanda WHEN 'MOSTENIRE_EUR_MARE' THEN 1000 ELSE 10 END, 12.5 FROM public.comenzi_furnizor c ORDER BY c.id;
`
async function bazaFara325() {
  const db = await bazaChat({ schelet: SCHELET_320 })
  await db.exec(COMPLETARI_PROD)
  await caRunner(db, '20270320a_acces_bani_stoc_motorina', MIG_320)
  await db.exec(APLICA_AZI)
  await db.exec(PROTECTIE_110)
  await db.exec(COMPLETARI_326)
  await db.exec(DATE_AZI)
  await db.exec('RESET ROLE')
  return db
}
async function bazaAzi({ cu325b = true } = {}) {
  const db = await bazaFara325()
  await caRunner(db, NUME_325A, MIG_325A)
  if (cu325b) await caRunner(db, NUME_325B, MIG_325B)
  await db.exec('RESET ROLE')
  return db
}
const runner = async (db, nume, text) => { try { await caRunner(db, nume, text); return { ok: true } } catch (e) { return { ok: false, err: e.message, jurnal: e.jurnal || [] } } }
const aplica = (db, t = MIG_LOCAL) => runner(db, NUME, t)
const revino = (db, t = REV) => runner(db, NUME + '_ROLLBACK', t)
const aplicaB = (db, t = MIG_B) => runner(db, NUME_B, t)
const revinoB = (db, t = REV_B) => runner(db, NUME_B + '_ROLLBACK', t)
// apel ca din ecran: conexiunea PostgREST (SET ROLE), JWT-ul utilizatorului; sub = '' inseamna fara JWT
async function caRol(db, rol, sub, sql) {
  await db.exec(`SET ROLE ${rol}; SELECT set_config('request.jwt.claim.sub', '${sub || ''}', false);`)
  try { return { rows: (await db.query(sql)).rows } } catch (e) { return { err: e.message, code: e.code } }
  finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);`) }
}
const uuid = () => randomUUID()
const J = x => `$j$${JSON.stringify(x)}$j$::jsonb`
// salvarea ca din ecran (apel DIRECT, la nivelul de sus - exact stiva unei cereri PostgREST); intoarce { r } sau { err, code, cod }
// r7: formularul (modul salveaza, comanda existenta) trimite starea citita la deschidere; daca apelul nu o da, se pune starea de ACUM (ca un
// ecran deschis chiar inainte); `_fara_status: true` in antet = apel fara stare (refuzul CF_STATUS_CITIT_LIPSA)
async function salv(db, cine, { cheie = uuid(), id = null, ver = null, antet = {}, linii = null, mod = 'salveaza' } = {}) {
  if (mod === 'salveaza' && id !== null && antet && typeof antet === 'object' && !Array.isArray(antet)) {
    if (antet._fara_status) { const { _fara_status, ...rest } = antet; antet = rest }   // eslint-disable-line no-unused-vars
    else if (!Object.hasOwn(antet, 'status_citit')) {
      const st = (await db.query(`SELECT status FROM public.comenzi_furnizor WHERE id = ${Number(id)}`)).rows[0]?.status ?? 'draft'
      antet = { ...antet, status_citit: st }
    }
  }
  const r = await caRol(db, 'authenticated', cine, `SELECT public.fn_cf_salveaza('${cheie}'::uuid, ${id === null ? 'NULL::bigint' : id}, ${ver === null ? 'NULL::timestamptz' : `'${ver}'::timestamptz`},
    ${antet === null ? 'NULL::jsonb' : J(antet)}, ${linii === null ? 'NULL::jsonb' : J(linii)}, '${mod}') AS r`)
  if (r.err) return { err: r.err, code: r.code, cod: (r.err.match(/^(CF_[A-Z_]+):/) || [])[1] || null }
  return { r: r.rows[0].r }
}
const refuz = (x, cod, sqlstate) => !!x.err && x.cod === cod && (!sqlstate || x.code === sqlstate)
const ver = async (db, id) => (await db.query(`SELECT updated_at::text AS v FROM public.comenzi_furnizor WHERE id = ${id}`)).rows[0]?.v ?? null
const cf = async (db, id) => (await db.query(`SELECT c.id::int AS id, c.numar_comanda, c.status, c.moneda, c.curs_ron::float8 AS curs_ron, c.proiect_id::int AS proiect_id, c.fara_formular, c.este_servicii,
  c.emisa_de::text AS emisa_de, c.data_emitere::text AS data_emitere, c.pdf_comanda_path, c.confirmare_juridica, c.confirmare_juridica_de::text AS confirmare_juridica_de, c.confirmare_juridica_la IS NOT NULL AS cj_la,
  c.livrare_tip, c.livrare_site_id::int AS livrare_site_id, c.observatii, c.persoana_contact FROM public.comenzi_furnizor c WHERE c.id = ${id}`)).rows[0] ?? null
const linii = async (db, id) => (await db.query(`SELECT l.id::int AS id, l.denumire, l.um, l.cantitate::float8 AS cantitate, l.pret_unitar::float8 AS pret_unitar, l.termen_livrare::text AS termen_livrare,
  l.observatii, l.comanda_linie_id::int AS comanda_linie_id, l.display_order FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = ${id} ORDER BY l.id`)).rows
const citit = l => ({ denumire: l.denumire, um: l.um, cantitate: l.cantitate, pret_unitar: l.pret_unitar, termen_livrare: l.termen_livrare, observatii: l.observatii, comanda_linie_id: l.comanda_linie_id })
// reperele asa cum le trimite ecranul (toate cele existente, cu valorile citite); cant[i] = cantitatea noua; extra(l, i) = alte campuri / inlocuiri
const trimise = (rows, cant = [], extra = () => ({})) => rows.map((l, i) => ({ id: l.id, denumire: l.denumire, um: l.um, cantitate: cant[i] ?? l.cantitate, pret_unitar: l.pret_unitar,
  termen_livrare: l.termen_livrare, observatii: l.observatii, display_order: l.display_order, citit: citit(l), ...extra(l, i) }))
const cant = async (db, id) => (await linii(db, id)).map(l => l.cantitate).join('/')
// "nimic scris": statusul, versiunea, reperele (tot randul) si jurnalul intentiilor
const poza = async (db, id) => (await db.query(`SELECT (SELECT c.status || '|' || c.updated_at::text || '|' || coalesce(c.observatii, '-') || '|' || c.moneda || '|' || coalesce(c.curs_ron::text, '-') || '|' || coalesce(c.proiect_id::text, '-') || '|' || c.fara_formular::text || '|' || c.este_servicii::text
  FROM public.comenzi_furnizor c WHERE c.id = ${id}) || '/' || coalesce((SELECT string_agg(row(l.*)::text, ';' ORDER BY l.id) FROM public.comenzi_furnizor_linii l WHERE l.comanda_furnizor_id = ${id}), '') || '/' || (SELECT count(*) FROM public.comenzi_furnizor_intentii) AS p`)).rows[0].p
const inJurnal = async (db, cheie) => (await db.query(`SELECT count(*)::int AS c FROM public.comenzi_furnizor_intentii WHERE cheie = '${cheie}' AND rpc = 'fn_cf_salveaza'`)).rows[0].c === 1
// o comanda noua prin functie, ca utilizatorul dat; intoarce { id, ver, linii } sau { err }
async function comandaNoua(db, cine, antet, linii_, { emite = false, aprobat = false } = {}) {
  const a = await salv(db, cine, { antet, linii: linii_ })
  if (a.err) return a
  const id = a.r.comanda_id
  if (aprobat) await db.exec(`INSERT INTO public.comenzi_furnizor_aprobari (comanda_furnizor_id, profile_id, status, decis_la) VALUES (${id}, '${OWN}', 'aprobat', now())`)
  if (emite) {
    const e = await salv(db, cine, { id, ver: await ver(db, id), antet: { pdf_comanda_path: `${id}/comanda.pdf` }, linii: null, mod: 'emite' })
    if (e.err) return { err: 'emitere: ' + e.err }
  }
  return { id, ver: await ver(db, id), linii: await linii(db, id), r: a.r }
}
const L = (den, c, p, extra = {}) => ({ denumire: den, um: 'buc', cantitate: c, pret_unitar: p, ...extra })
const RON = { livrare_tip: 'sediu', moneda: 'RON' }
// starea comparata (revenirea trebuie sa o lase identica): functiile public, coloanele / CHECK-urile / trigger-ele / politicile / drepturile
// comenzii si liniilor, CHECK-urile jurnalului; datele comenzii / liniilor / jurnalului
async function stare(db) {
  await db.exec('RESET ROLE')
  return (await db.query(`SELECT
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':' || coalesce(p.proconfig::text, '-') || ':'
        || coalesce(p.proacl::text, '-') || ':' || pg_get_userbyid(p.proowner) || ':' || concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows)
        || ':' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C") FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace) AS fn,
    (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'), ',' ORDER BY a.attrelid, a.attnum)
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid IN ('public.comenzi_furnizor'::regclass, 'public.comenzi_furnizor_linii'::regclass, 'public.comenzi_furnizor_intentii'::regclass) AND a.attnum > 0 AND NOT a.attisdropped) AS col,
    (SELECT string_agg(k.conrelid::regclass::text || '.' || k.conname || ':' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conrelid, k.conname) FROM pg_constraint k WHERE k.conrelid IN ('public.comenzi_furnizor'::regclass, 'public.comenzi_furnizor_linii'::regclass, 'public.comenzi_furnizor_intentii'::regclass)) AS con,
    (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, ',' ORDER BY t.tgrelid, t.tgname) FROM pg_trigger t WHERE t.tgrelid IN ('public.comenzi_furnizor'::regclass, 'public.comenzi_furnizor_linii'::regclass, 'public.comenzi_furnizor_intentii'::regclass) AND NOT t.tgisinternal) AS trg,
    (SELECT string_agg(po.polrelid::regclass::text || '.' || po.polname || ':' || po.polcmd::text || ':' || coalesce(pg_get_expr(po.polqual, po.polrelid), '-') || ':' || coalesce(pg_get_expr(po.polwithcheck, po.polrelid), '-'), ',' ORDER BY po.polrelid, po.polname) FROM pg_policy po WHERE po.polrelid IN ('public.comenzi_furnizor'::regclass, 'public.comenzi_furnizor_linii'::regclass, 'public.comenzi_furnizor_intentii'::regclass)) AS pol,
    (SELECT string_agg(c.oid::regclass::text || ':' || coalesce(c.relacl::text, '-') || ':' || c.relrowsecurity::text, ',' ORDER BY c.oid) FROM pg_class c WHERE c.oid IN ('public.comenzi_furnizor'::regclass, 'public.comenzi_furnizor_linii'::regclass, 'public.comenzi_furnizor_intentii'::regclass)) AS acl,
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(x.*)::text, chr(30) ORDER BY row(x.*)::text), '')) FROM public.comenzi_furnizor x) || '|' ||
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(x.*)::text, chr(30) ORDER BY row(x.*)::text), '')) FROM public.comenzi_furnizor_linii x) || '|' ||
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(x.*)::text, chr(30) ORDER BY row(x.*)::text), '')) FROM public.comenzi_furnizor_intentii x) AS date`)).rows[0]
}
const difera = (a, b) => Object.keys(a).filter(k => a[k] !== b[k]).join(', ') || 'nimic'
const functie = async (db, sig) => (await db.query(`SELECT p.oid::text AS oid, md5(replace(p.prosrc, chr(13), '')) AS m, p.prosecdef AS d, p.provolatile AS v,
  p.proconfig::text AS cfg, pg_get_userbyid(p.proowner) AS owner, position(chr(34) IN p.prosrc) AS ghilimele, obj_description(p.oid, 'pg_proc') AS com,
  concat_ws('|', pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), p.proisstrict, p.proparallel, p.proleakproof, p.procost, p.prorows) AS atr,
  (SELECT array_agg(x ORDER BY x COLLATE "C") FROM (SELECT (CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END) || '|' || a.privilege_type AS x
     FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) q) AS acl
  FROM pg_proc p WHERE p.oid = to_regprocedure('${sig}')`)).rows[0] ?? null
const checkJurnal = async db => (await db.query("SELECT pg_get_constraintdef(k.oid) AS d FROM pg_constraint k WHERE k.conrelid = 'public.comenzi_furnizor_intentii'::regclass AND k.conname = 'comenzi_furnizor_intentii_rpc_check'")).rows[0]?.d ?? null
// mutant: textul migrarii cu inlocuirea data, reamprentat (c_salveaza / c_prag_nou = md5 ale corpurilor mutate), ca postconditiile sa nu-l prinda
function reamprenteaza(txt) {
  const ms = md5(corpDinText(txt, ANTET_SALVEAZA)), mp = md5(corpDinText(txt, ANTET_PRAG_OR))
  return txt.split(`'${MD5_SALVEAZA}'`).join(`'${ms}'`).split(`'${MD5_PRAG_NOU}'`).join(`'${mp}'`)
}
const mutant = (de, la, t = MIG_LOCAL) => { if (t.split(de).length !== 2) throw new Error('mutantul nu apare exact o data: ' + de.slice(0, 60)); return reamprenteaza(t.replace(de, () => la)) }
// proba pe clona rulata aici (textul fara \\set; NOTICE-urile adunate; rezultatul final); la eroare, ROLLBACK
async function ruleazaClona(db, txt) {
  const note = []; let fin = null, err = null
  try { const rez = await db.exec(txt.replace(/^\\set .*$/m, ''), { onNotice: n => note.push(n.message) }); fin = rez.map(x => x.rows?.[0]?.rezultat).filter(Boolean)[0] ?? null }
  catch (e) { err = e.message; await db.exec('ROLLBACK').catch(() => {}) }
  return { note, fin, err }
}
// cererea interna (proiectul dat) cu o linie; intoarce id-urile
async function cerere(db, { proiect = PROIECT, den, c = 10, um = 'buc', status = 'in_lucru', deschis_de = null }) {
  const ci = (await db.query(`INSERT INTO public.comenzi (numar_comanda, status, proiect_id, deschis_de) VALUES ('CI_${den}', '${status}', ${proiect}, ${deschis_de ? `'${deschis_de}'` : 'NULL'}) RETURNING id::int AS id`)).rows[0].id
  const cl = (await db.query(`INSERT INTO public.comanda_linii (comanda_id, denumire, um, cantitate) VALUES (${ci}, '${den}', '${um}', ${c}) RETURNING id::int AS id`)).rows[0].id
  return { ci, cl }
}
const statusCerere = async (db, ci) => (await db.query(`SELECT status FROM public.comenzi WHERE id = ${ci}`)).rows[0].status

// =============================================================================================================================================
if (ruleaza('t0')) {
  console.log('t0 constantele, baza "de azi", runner + preflight (refuzuri fara nicio schimbare)')
  ok(MIG.includes(`'${MD5_SALVEAZA}'`) && REV.includes(`'${MD5_SALVEAZA}'`) && CLONA.includes(MD5_SALVEAZA), `c_salveaza (MIG / REV / clona) = md5 al corpului fn_cf_salveaza (${MD5_SALVEAZA})`)
  ok(MIG.includes(`'${MD5_PRAG_NOU}'`) && REV.includes(`'${MD5_PRAG_NOU}'`) && CLONA.includes(MD5_PRAG_NOU) && MIG.includes(`'${MD5_PRAG_AZI}'`) && REV.includes(`'${MD5_PRAG_AZI}'`),
    `c_prag_nou / c_prag_azi (MIG / REV / clona) = md5 ale corpurilor (${MD5_PRAG_NOU} / ${MD5_PRAG_AZI})`)
  ok(Object.values(AMPRENTE_110).every(m => MIG.includes(`'${m}'`)) && MIG.includes(`'${MD5_NEXT_NUMAR}'`), 'c_reia / c_inchide / c_drept / c_dovada / c_protectie / c_touch / c_automatch / c_cfl_sync / c_cf_sync / c_rollup / c_numar = md5 din surse')
  ok(MIG_B.includes(`'${MD5_RETUR_NOU}'`) && MIG_B.includes(`'${MD5_ANULEAZA_NOU}'`) && MIG_B.includes(`'${MD5_RETUR_AZI}'`) && MIG_B.includes(`'${MD5_ANULEAZA_AZI}'`)
    && REV_B.includes(`'${MD5_RETUR_NOU}'`) && REV_B.includes(`'${MD5_ANULEAZA_NOU}'`) && CLONA_B.includes(MD5_RETUR_NOU) && CLONA_B.includes(MD5_ANULEAZA_NOU),
    `326b: c_retur_azi / c_retur / c_anuleaza_azi / c_anuleaza (MIG / REV / clona) = md5 din surse (${MD5_RETUR_NOU} / ${MD5_ANULEAZA_NOU})`)
  ok(md5(corpDinText(MIG, ANTET_SALVEAZA)) === MD5_SALVEAZA && md5(corpDinText(MIG, ANTET_PRAG_OR)) === MD5_PRAG_NOU, 'extragerea locala a corpurilor = cea din scripts/achizitii (reamprentarea mutantilor e valida)')
  ok(!/"/.test(corpSalveaza()), 'corpul fn_cf_salveaza nu contine ghilimele duble (cadrul din stiva se inchide exact la ghilimeaua instructiunii)')
  ok(MIG_LOCAL !== MIG && MIG_LOCAL.includes(`'${MD5_NUMAR_LOCAL}'`), `local: c_numar = amprenta inlocuitorului fn_next_numar_comanda_furnizor (${MD5_NUMAR_LOCAL}; limita declarata)`)
  const db = await bazaAzi()
  const f = {}
  for (const [k, sig] of [['reia', SIG_REIA], ['touch', SIG_TOUCH], ['numar', SIG_NUMAR], ['prag', SIG_PRAG]]) f[k] = await functie(db, sig)
  ok(f.reia.m === AMPRENTE_110.reia && egal(f.reia.acl, ['postgres|EXECUTE']) && f.touch.m === AMPRENTE_110.touch && f.touch.d && f.numar.m === MD5_NUMAR_LOCAL && f.prag.m === MD5_PRAG_AZI,
    'baza "de azi": jurnalul intentiilor 20270110a (corp exact, fara drept pentru clienti), functiile cererilor (export), inlocuitorul numarului, pragul 20270325a')
  ok((await functie(db, SIG_APLICA)).m === '3a3e3e5fc7fb9feefea0b0b50e0a257a' && (await checkJurnal(db)) === CHECK_RPC_AZI, 'baza "de azi": 20270325b aplicata, CHECK-ul jurnalului = textul 20270110a')
  ok((await db.query("SELECT count(*)::int AS c FROM pg_trigger WHERE tgname IN ('tg_cf_touch', 'trg_cf_sync_cereri', 'trg_cfl_automatch', 'trg_cfl_sync_cereri', 'trg_cfl_protectie', 'trg_cfl_prag_aprobare') AND tgenabled = 'O'")).rows[0].c === 6, 'baza "de azi": trigger-ele cererilor / protectiei / pragului, active')
  const s1 = await stare(db)
  ok(!(await runner(db, 'alt_nume', MIG_LOCAL)).ok && egal(await stare(db), s1), 'fara marcajul corect = refuz, nimic schimbat (garda)')
  const REFUZURI = [
    ['fn_cfl_prag_aprobare cu alt corp (20270325a nu e exact)', `CREATE OR REPLACE FUNCTION public.fn_cfl_prag_aprobare() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$${corpDinText(MIG_325A, 'CREATE FUNCTION public.fn_cfl_prag_aprobare() RETURNS trigger').replace('RETURN NULL;\nEND ', 'RETURN NULL; END ')}$f$`, /necesita 20270325a aplicata \(fn_cfl_prag_aprobare/],
    ['trigger-ul pragului dezactivat', 'ALTER TABLE public.comenzi_furnizor_linii DISABLE TRIGGER trg_cfl_prag_aprobare', /trigger-ele 20270325a .* nu sunt cele livrate sau nu sunt active/],
    ['pragul folosit si de alt trigger', 'CREATE TRIGGER trg_alt ON public.comenzi_furnizor_linii AFTER DELETE FOR EACH ROW EXECUTE FUNCTION public.fn_cfl_prag_aprobare()'.replace('ON public.comenzi_furnizor_linii AFTER DELETE', 'AFTER DELETE ON public.comenzi_furnizor_linii'), /trigger-ele 20270325a .* nu sunt cele livrate/],
    ['jurnalul intentiilor executabil de clienti (reia)', `GRANT EXECUTE ON FUNCTION ${SIG_REIA} TO authenticated`, /necesita 20270110a/],
    ['protectia liniilor cu alt corp', PROTECTIE_110.replace('CREATE FUNCTION public.fn_cfl_protectie()', 'CREATE OR REPLACE FUNCTION public.fn_cfl_protectie()').replace('RETURN NEW;\nEND $f$;', 'RETURN NEW; END $f$;').replace(/CREATE TRIGGER[^\n]*\n/, '').replace(/REVOKE[^\n]*\n/, ''), /necesita 20270110a/],
    ['fn_cf_touch_updated cu alt corp', "CREATE OR REPLACE FUNCTION public.fn_cf_touch_updated() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$ BEGIN NEW.updated_at := clock_timestamp(); RETURN NEW; END $$", /functiile cererilor interne \/ numarul comenzii nu sunt cele din productie/],
    ['fn_next_numar_comanda_furnizor INVOKER', `ALTER FUNCTION ${SIG_NUMAR} SECURITY INVOKER`, /functiile cererilor interne \/ numarul comenzii/],
    ['tg_cf_touch dezactivat (versiunea nu s-ar mai misca)', 'ALTER TABLE public.comenzi_furnizor DISABLE TRIGGER tg_cf_touch', /trigger-ele tg_cf_touch .* nu sunt cele din productie sau nu sunt active/],
    ['trg_cfl_automatch lipsa', 'DROP TRIGGER trg_cfl_automatch ON public.comenzi_furnizor_linii', /trigger-ele tg_cf_touch/],
    ['CHECK-ul jurnalului schimbat', "ALTER TABLE public.comenzi_furnizor_intentii DROP CONSTRAINT comenzi_furnizor_intentii_rpc_check; ALTER TABLE public.comenzi_furnizor_intentii ADD CONSTRAINT comenzi_furnizor_intentii_rpc_check CHECK (rpc IN ('fn_cf_receptie_adauga', 'fn_cf_intra_stoc', 'fn_cf_retur_inregistreaza', 'fn_cf_retur_anuleaza', 'fn_cf_retur_inchide_fara_inlocuire', 'fn_cf_reconciliaza_linie', 'altceva'))", /jurnalul intentiilor .* nu e cel din 20270110a/],
    ['coloana cantitate a liniei cererii cu alt tip', 'ALTER TABLE public.comanda_linii ALTER COLUMN cantitate TYPE numeric', /coloanele comenzi_furnizor \/ linii \/ aprobari \/ retururi \/ comenzi \/ comanda_linii nu sunt cele asteptate/],
    // r5: minimul cantitatii dupa receptie partiala citeste retururile care asteapta inlocuirea
    ['coloana cantitate_renuntata a returului nullable (r5)', 'ALTER TABLE public.comenzi_furnizor_retururi ALTER COLUMN cantitate_renuntata DROP NOT NULL', /coloanele comenzi_furnizor .* retururi/],
    // r5: conditia de instalare pe date (0 retururi, 0 drafturi in valuta), verificata de preflight sub lock (randuri ca
    // cele lasate de ecranul vechi / RPC-urile 20270110a)
    ['un retur la furnizor existent (conditia de instalare, r5)', "INSERT INTO public.comenzi_furnizor_retururi (comanda_furnizor_id, linie_id, tip, cantitate, din_stoc, motiv, denumire, locatie_tip, cheie, payload_hash, creat_de) SELECT l.comanda_furnizor_id, l.id, 'retur', 1, 0, 'proba retur', l.denumire, 'sediu', gen_random_uuid(), md5('r'), gen_random_uuid() FROM public.comenzi_furnizor_linii l ORDER BY l.id LIMIT 1", /exista retururi la furnizor \(conditia de instalare: 0\)/],
    ['o comanda draft in EUR (conditia de instalare, r5)', "INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status) VALUES ('DRAFT_EUR', 'sediu', 'EUR', 'draft')", /exista comenzi draft in valuta \(conditia de instalare: 0\)/],
    ['o comanda draft in moneda goala (conditia de instalare, r5)', "INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status) VALUES ('DRAFT_X', 'sediu', ' ', 'draft')", /exista comenzi draft in valuta/],
    ['coloana updated_at nullable', 'ALTER TABLE public.comenzi_furnizor ALTER COLUMN updated_at DROP NOT NULL', /coloanele comenzi_furnizor/],
    ['lista statusurilor schimbata', "ALTER TABLE public.comenzi_furnizor DROP CONSTRAINT comenzi_furnizor_status_check; ALTER TABLE public.comenzi_furnizor ADD CONSTRAINT comenzi_furnizor_status_check CHECK (status IN ('draft', 'in_aprobare', 'emisa', 'in_tranzit', 'ajunsa', 'receptionata', 'in_stoc', 'anulata', 'respinsa', 'noua'))", /lista statusurilor comenzii/],
    ['o functie fn_cf_salveaza exista deja (alta semnatura)', 'CREATE FUNCTION public.fn_cf_salveaza(x int) RETURNS int LANGUAGE sql AS $q$ SELECT 1 $q$', /o functie fn_cf_salveaza exista deja/],
    ['coloana cursului lipsa (20270325a incompleta)', 'ALTER TABLE public.comenzi_furnizor DROP COLUMN curs_inghetat_la', /necesita 20270325a aplicata/],
  ]
  for (const [nume, sql, re] of REFUZURI) {
    const d = await bazaAzi(); await d.exec(sql)
    const inainte = await stare(d)
    const r = await aplica(d)
    ok(!r.ok && re.test(r.err) && egal(await stare(d), inainte), `${nume}: refuz, nimic schimbat (${scurt(r.err)})`)
  }
  { const d = await bazaFara325(); const inainte = await stare(d); const r = await aplica(d)
    ok(!r.ok && /necesita 20270325a aplicata \(fn_cfl_prag_aprobare lipseste\)/.test(r.err) && egal(await stare(d), inainte), `fara 20270325a: refuz (${scurt(r.err, 90)})`) }
  { const d = await bazaAzi(); await d.exec("INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status) VALUES ('DRAFT_LEI', 'sediu', 'lei', 'draft'), ('DRAFT_RON', 'sediu', 'RON', 'draft')")
    const r = await aplica(d)
    ok(r.ok, `r5: drafturile in lei / RON si comenzile EUR emise / receptionate nu opresc instalarea (${r.err || 'ok'})`) }
  { const d = await bazaAzi({ cu325b: false }); const r = await aplica(d)
    ok(r.ok, `20270326a nu depinde de 20270325b (aplicare fara ea: ${r.err || 'ok'})`) }
  ok(egal(await stare(db), s1), 'dupa refuzuri: baza principala neschimbata')
}

// =============================================================================================================================================
if (ruleaza('t1')) {
  console.log('t1 aplicarea prin runner')
  const db = await bazaAzi()
  const alte0 = (await db.query(`SELECT md5(string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text, '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")) AS a
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid <> to_regprocedure('${SIG_PRAG}')`)).rows[0].a
  const prag0 = await functie(db, SIG_PRAG)
  const r = await aplica(db)
  ok(r.ok, `aplicare (${r.err || 'ok'})`)
  const s = await functie(db, SIG_SALVEAZA)
  ok(s && s.m === MD5_SALVEAZA && s.d && s.v === 'v' && s.owner === 'postgres' && s.cfg === '{"search_path=public, pg_temp"}' && s.atr === ATR_SALVEAZA && Number(s.ghilimele) === 0
    && egal(s.acl, ['authenticated|EXECUTE', 'postgres|EXECUTE']) && /^20270326a: salvarea comenzii furnizor/.test(s.com || ''),
    `fn_cf_salveaza: corpul livrat, DEFINER, VOLATILE, postgres, search_path, atributele, EXECUTE doar authenticated + proprietar, comentata (${JSON.stringify(s?.acl)})`)
  const prag1 = await functie(db, SIG_PRAG)
  ok(prag1.m === MD5_PRAG_NOU && prag1.oid === prag0.oid && egal(prag1.acl, prag0.acl) && prag1.atr === prag0.atr && prag1.d && prag1.cfg === prag0.cfg, 'fn_cfl_prag_aprobare: acelasi oid, corpul nou, drepturile / atributele de dinainte')
  const def = (await db.query("SELECT regexp_replace(pg_get_triggerdef(t.oid), 'public\\.', '', 'g') AS d, t.tgenabled AS e FROM pg_trigger t WHERE t.tgrelid = 'public.comenzi_furnizor_linii'::regclass AND t.tgname = 'trg_cfl_prag_aprobare'")).rows[0]
  ok(def && def.d === DEF_TRG_PRAG && def.e === 'O', 'trigger-ul pragului neschimbat, activ')
  ok((await checkJurnal(db)) === CHECK_RPC_NOU, `CHECK-ul jurnalului intentiilor primeste fn_cf_salveaza (${await checkJurnal(db)})`)
  const alte1 = (await db.query(`SELECT md5(string_agg(p.oid::regprocedure::text || md5(p.prosrc) || coalesce(p.proacl::text, '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")) AS a
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.oid NOT IN (to_regprocedure('${SIG_PRAG}'), to_regprocedure('${SIG_SALVEAZA}'))`)).rows[0].a
  ok(alte0 === alte1, 'restul functiilor din public neschimbate')
  ok((await db.query('SELECT count(*)::int AS c FROM public.comenzi_furnizor_intentii')).rows[0].c === 0, 'aplicarea nu scrie date')
  const a2 = await aplica(db)
  ok(!a2.ok && /necesita 20270325a aplicata \(fn_cfl_prag_aprobare/.test(a2.err), `a doua aplicare = refuz (${scurt(a2.err, 80)})`)
}

// =============================================================================================================================================
if (ruleaza('t2')) {
  console.log('t2 comportamentul: identitate, creare / reluare, emitere + prag, repere pe comanda emisa, versiune, legatura cu cererea, telefonica, curs')
  const db = await bazaAzi(); ok((await aplica(db)).ok, 'migrarea aplicata')
  const L3 = [L('MAT_A', 8, 100), L('MAT_B', 8, 100), L('MAT_C', 8, 100)]
  // identitatea (L08): fara JWT 42501; viewer-ul pe modul 42501; serverul fara JWT 42501; nimic scris
  const n0 = (await db.query('SELECT count(*)::int AS c FROM public.comenzi_furnizor')).rows[0].c
  const i1 = await salv(db, '', { antet: RON, linii: L3 })
  ok(refuz(i1, 'CF_DREPT', '42501'), `fara JWT = CF_DREPT 42501 (${i1.err})`)
  const i2 = await salv(db, VIEW, { antet: RON, linii: L3 })
  ok(refuz(i2, 'CF_DREPT', '42501'), `viewer pe modul = CF_DREPT 42501 (${i2.err})`)
  const i3 = await salv(db, U(9), { antet: RON, linii: L3 })
  ok(refuz(i3, 'CF_DREPT', '42501'), 'cont necunoscut = 42501')
  await db.exec('RESET ROLE')
  let srv = null; try { await db.query(`SELECT public.fn_cf_salveaza('${uuid()}', NULL, NULL, ${J(RON)}, ${J(L3)}, 'salveaza')`) } catch (e) { srv = e.message }
  ok(!!srv && srv.startsWith('CF_DREPT:'), `serverul (postgres) fara JWT = tot CF_DREPT: identitatea vine doar din JWT (${srv})`)
  ok((await db.query('SELECT count(*)::int AS c FROM public.comenzi_furnizor')).rows[0].c === n0, 'refuzurile de drept nu scriu nimic')
  // crearea (draft, 3 x 8 x 100 = 2400) intr-un apel; reluarea; alta incarcatura; alt autor
  const k1 = uuid()
  const c1 = await salv(db, ACH, { cheie: k1, antet: { ...RON, persoana_contact: '  Ion  ', observatii: '' }, linii: L3 })
  ok(!c1.err && c1.r.ok === true && c1.r.status === 'draft' && Number(c1.r.total_lei) === 2400 && c1.r.linii.length === 3 && c1.r.reluat === false && /^CF-0-/.test(c1.r.numar_comanda),
    `creare draft 3 x (8 x 100) = 2400 lei intr-un apel: ${c1.err || JSON.stringify({ nr: c1.r.numar_comanda, total: c1.r.total_lei, linii: c1.r.linii.length })}`)
  const ID1 = c1.r.comanda_id
  const h1 = await cf(db, ID1)
  ok(h1.persoana_contact === 'Ion' && h1.observatii === null && h1.livrare_site_id === null && h1.moneda === 'RON' && h1.status === 'draft' && (await linii(db, ID1)).map(l => l.display_order).join(',') === '0,1,2',
    'antetul curatat (btrim, gol = NULL, livrare sediu fara santier), reperele in ordinea trimisa')
  ok(c1.r.versiune === new Date(await ver(db, ID1)).toISOString().replace('Z', '+00:00') || (await db.query(`SELECT ('${c1.r.versiune}'::timestamptz = updated_at) AS e FROM public.comenzi_furnizor WHERE id = ${ID1}`)).rows[0].e === true, 'versiunea din raspuns = updated_at din baza')
  const c1b = await salv(db, ACH, { cheie: k1, antet: { ...RON, persoana_contact: '  Ion  ', observatii: '' }, linii: L3 })
  ok(!c1b.err && c1b.r.reluat === true && c1b.r.comanda_id === ID1 && (await db.query('SELECT count(*)::int AS c FROM public.comenzi_furnizor')).rows[0].c === n0 + 1, 'aceeasi cheie = acelasi raspuns (reluat), fara a doua comanda')
  const c1c = await salv(db, ACH, { cheie: k1, antet: { ...RON, persoana_contact: 'Ion' }, linii: L3 })
  ok(refuz(c1c, 'CF_CHEIE_ALTI_PARAMETRI'), `aceeasi cheie cu alta incarcatura = CF_CHEIE_ALTI_PARAMETRI (${scurt(c1c.err, 60)})`)
  const c1d = await salv(db, OWN, { cheie: k1, antet: { ...RON, persoana_contact: '  Ion  ', observatii: '' }, linii: L3 })
  ok(refuz(c1d, 'CF_CHEIE_ALT_AUTOR'), 'aceeasi cheie de la alt utilizator = CF_CHEIE_ALT_AUTOR')
  // forma incarcaturii (refuzuri inaintea oricarui lock / scrieri)
  const V1 = await ver(db, ID1), R1 = await linii(db, ID1)
  for (const [nume, arg, cod] of [
    ['creare fara repere', { antet: RON, linii: [] }, 'CF_FARA_LINII'],
    ['creare cu reperele lipsa (NULL)', { antet: RON, linii: null }, 'CF_FARA_LINII'],
    ['mod necunoscut', { id: ID1, ver: V1, mod: 'altceva' }, 'CF_MOD_INVALID'],
    ['identitatea din incarcatura (emisa_de)', { id: ID1, ver: V1, antet: { emisa_de: OWN } }, 'CF_ANTET_INVALID'],
    ['camp strain (status)', { id: ID1, ver: V1, antet: { status: 'emisa' } }, 'CF_ANTET_INVALID'],
    ['antetul nu e obiect', { id: ID1, ver: V1, antet: [1] }, 'CF_ANTET_INVALID'],
    ['reperele nu sunt lista', { id: ID1, ver: V1, linii: { a: 1 } }, 'CF_LINII_INVALIDE'],
    ['versiunea lipsa pe comanda existenta', { id: ID1, ver: null, linii: trimise(R1) }, 'CF_VERSIUNE_LIPSA'],
    ['comanda inexistenta', { id: 999999, ver: V1, linii: [] }, 'CF_COMANDA_INEXISTENTA'],
    ['reper fara valorile citite', { id: ID1, ver: V1, linii: trimise(R1).map(l => { const { citit: _c, ...rest } = l; return rest }) }, 'CF_LINIE_CITIT_LIPSA'],
    ['reper nou fara cantitate', { id: ID1, ver: V1, linii: [...trimise(R1), { denumire: 'X', um: 'buc', pret_unitar: 1 }] }, 'CF_LINIE_INVALIDA'],
    ['reper nou cu cantitatea 0', { id: ID1, ver: V1, linii: [...trimise(R1), L('X', 0, 1)] }, 'CF_LINIE_INVALIDA'],
    ['reper cu pretul negativ', { id: ID1, ver: V1, linii: [...trimise(R1), L('X', 1, -1)] }, 'CF_LINIE_INVALIDA'],
    ['reper cu denumirea goala', { id: ID1, ver: V1, linii: [...trimise(R1), L('  ', 1, 1)] }, 'CF_LINIE_INVALIDA'],
    ['reper nou in modul linii', { id: ID1, ver: V1, mod: 'linii', linii: [...trimise(R1), L('X', 1, 1)] }, 'CF_LINII_INVALIDE'],
    ['reper trimis de doua ori', { id: ID1, ver: V1, linii: [...trimise(R1), trimise(R1)[0]] }, 'CF_LINII_INVALIDE'],
    ['emitere cu repere', { id: ID1, ver: V1, mod: 'emite', antet: { pdf_comanda_path: `${ID1}/c.pdf` }, linii: trimise(R1) }, 'CF_LINII_INVALIDE'],
    ['antetul modului linii cu alt camp', { id: ID1, ver: V1, mod: 'linii', antet: { moneda: 'EUR' }, linii: trimise(R1) }, 'CF_ANTET_INVALID'],
  ]) {
    const p0 = await poza(db, ID1); const x = await salv(db, ACH, arg)
    ok(refuz(x, cod, 'P0001') && (await poza(db, ID1)) === p0, `${nume} = ${cod} P0001, nimic scris (${scurt(x.err, 70)})`)
  }
  // emiterea: PDF strain, versiune, identitatea, prag, a doua emitere, in_aprobare incompleta
  const e1 = await salv(db, ACH, { id: ID1, ver: V1, antet: { pdf_comanda_path: '777/comanda.pdf' }, mod: 'emite' })
  ok(refuz(e1, 'CF_PDF_INVALID') && (await cf(db, ID1)).status === 'draft', 'emitere cu PDF-ul altei comenzi = CF_PDF_INVALID, ramane draft')
  const e1b = await salv(db, ACH, { id: ID1, ver: V1, antet: { pdf_comanda_path: `${ID1}/../x.pdf` }, mod: 'emite' })
  ok(refuz(e1b, 'CF_PDF_INVALID'), 'PDF cu ".." = CF_PDF_INVALID')
  const kE = uuid()
  const e2 = await salv(db, ACH, { cheie: kE, id: ID1, ver: V1, antet: { data_emitere: '2026-12-28', pdf_comanda_path: `${ID1}/comanda.pdf` }, mod: 'emite' })
  const h2 = await cf(db, ID1)
  ok(!e2.err && e2.r.ok === true && e2.r.status === 'emisa' && h2.status === 'emisa' && h2.emisa_de === ACH && h2.data_emitere === '2026-12-28' && h2.pdf_comanda_path === `${ID1}/comanda.pdf` && (await ver(db, ID1)) !== V1,
    `emiterea cu versiunea citita: emisa, emisa_de = cel logat, PDF, data; versiunea s-a miscat (${e2.err || 'ok'})`)
  const e2b = await salv(db, ACH, { cheie: kE, id: ID1, ver: V1, antet: { data_emitere: '2026-12-28', pdf_comanda_path: `${ID1}/comanda.pdf` }, mod: 'emite' })
  ok(!e2b.err && e2b.r.reluat === true && e2b.r.status === 'emisa', 'emiterea reluata cu aceeasi cheie (raspuns pierdut) = acelasi raspuns, nicio a doua scriere')
  const e3 = await salv(db, ACH, { id: ID1, ver: V1, antet: { pdf_comanda_path: `${ID1}/comanda.pdf` }, mod: 'emite' })
  ok(refuz(e3, 'CF_COMANDA_INVALIDA'), `a doua emitere (versiune veche, deja emisa) = CF_COMANDA_INVALIDA, nu conflict (${scurt(e3.err, 80)})`)
  const e4 = await salv(db, ACH, { id: ID1, ver: await ver(db, ID1), antet: { pdf_comanda_path: `${ID1}/comanda.pdf` }, mod: 'emite' })
  ok(refuz(e4, 'CF_COMANDA_INVALIDA'), 'emiterea unei comenzi emise (versiune curenta) = CF_COMANDA_INVALIDA')
  // 2600 lei: emiterea fara aprobare = refuz, nimic scris; cu aprobarea completa = emisa; in_aprobare fara aprobare = CF_APROBARE_INCOMPLETA
  const c2 = await comandaNoua(db, ACH, RON, [L('MAT_26', 26, 100)])
  const p2 = await poza(db, c2.id)
  const e5 = await salv(db, ACH, { id: c2.id, ver: c2.ver, antet: { pdf_comanda_path: `${c2.id}/comanda.pdf` }, mod: 'emite' })
  ok(refuz(e5, 'CF_PRAG_APROBARE') && /ajunge la 2600 lei, la \/ peste pragul/.test(e5.err) && (await poza(db, c2.id)) === p2, `emiterea comenzii de 2600 lei fara aprobare = CF_PRAG_APROBARE, nimic scris (${scurt(e5.err, 90)})`)
  await db.exec(`UPDATE public.comenzi_furnizor SET status = 'in_aprobare' WHERE id = ${c2.id}`)
  await db.exec(`INSERT INTO public.comenzi_furnizor_aprobari (comanda_furnizor_id, profile_id, status) VALUES (${c2.id}, '${OWN}', 'in_asteptare')`)
  const e6 = await salv(db, ACH, { id: c2.id, ver: await ver(db, c2.id), antet: { pdf_comanda_path: `${c2.id}/comanda.pdf` }, mod: 'emite' })
  ok(refuz(e6, 'CF_APROBARE_INCOMPLETA'), `in_aprobare cu aprobatorul in asteptare = CF_APROBARE_INCOMPLETA (${scurt(e6.err, 70)})`)
  await db.exec(`UPDATE public.comenzi_furnizor_aprobari SET status = 'aprobat', decis_la = now() WHERE comanda_furnizor_id = ${c2.id}`)
  const e7 = await salv(db, ACH, { id: c2.id, ver: await ver(db, c2.id), antet: { pdf_comanda_path: `${c2.id}/comanda.pdf` }, mod: 'emite' })
  ok(!e7.err && e7.r.status === 'emisa' && Number(e7.r.total_lei) === 2600, `cu aprobarea completa: emisa (2600 lei) (${e7.err || 'ok'})`)
  // comanda fara repere nu se emite (reperul sters direct, ca un client vechi: antetul nu se misca)
  const c3 = await comandaNoua(db, ACH, RON, [L('MAT_SOLO', 1, 1)])
  await db.exec(`DELETE FROM public.comenzi_furnizor_linii WHERE comanda_furnizor_id = ${c3.id}`)
  const e8 = await salv(db, ACH, { id: c3.id, ver: c3.ver, antet: { pdf_comanda_path: `${c3.id}/comanda.pdf` }, mod: 'emite' })
  ok(refuz(e8, 'CF_FARA_LINII'), 'emiterea unei comenzi ramase fara repere = CF_FARA_LINII')
  // "Modifica repere" pe comanda EMISA (ID1, 8/8/8 = 2400): 7/11/6 trece; 7/11/8 = 2600 refuz fara scriere; 2499.996 = refuz (rotunjit la bani); scaderea trece
  let R = await linii(db, ID1)
  const m1 = await salv(db, ACH, { id: ID1, ver: await ver(db, ID1), antet: {}, linii: trimise(R, [7, 11, 6]), mod: 'linii' })
  ok(!m1.err && m1.r.ok === true && Number(m1.r.total_lei) === 2400 && (await cant(db, ID1)) === '7/11/6', `8/8/8 -> 7/11/6 pe comanda emisa TRECE (totalul final 2400; starea intermediara 7/11/8 nu conteaza) (${m1.err || 'ok'})`)
  R = await linii(db, ID1); const V2 = await ver(db, ID1); const p3 = await poza(db, ID1)
  const m2 = await salv(db, ACH, { id: ID1, ver: V2, antet: {}, linii: trimise(R, [7, 11, 8]), mod: 'linii' })
  ok(refuz(m2, 'CF_PRAG_APROBARE', 'P0001') && /ajunge la 2600 lei, la \/ peste pragul/.test(m2.err) && (await poza(db, ID1)) === p3, `7/11/6 -> 7/11/8 (2600) = CF_PRAG_APROBARE din FUNCTIE (nu "prin repere"), nimic scris, nici versiunea (${scurt(m2.err, 60)})`)
  const m3 = await salv(db, ACH, { id: ID1, ver: V2, antet: {}, linii: trimise(R, [7, 11, 6], (l, i) => i === 2 ? { pret_unitar: 116.666 } : {}), mod: 'linii' })
  ok(refuz(m3, 'CF_PRAG_APROBARE') && /ajunge la 2500 lei, la \/ peste pragul/.test(m3.err) && (await poza(db, ID1)) === p3, `2499.996 lei, rotunjit la bani = 2500 -> CF_PRAG_APROBARE (plasa pe linii, nerotunjita, l-ar fi lasat) (${scurt(m3.err, 50)})`)
  const m3b = await salv(db, ACH, { id: ID1, ver: V2, antet: {}, linii: trimise(R, [7, 11, 6], (l, i) => i === 2 ? { pret_unitar: 116.665 } : {}), mod: 'linii' })
  ok(!m3b.err && m3b.r.total_lei === 2499.99, `2499.99 lei (6 x 116.665) trece; total_lei rotunjit la bani in raspuns = ${m3b.err || m3b.r.total_lei}`)
  R = await linii(db, ID1)
  const m4 = await salv(db, ACH, { id: ID1, ver: await ver(db, ID1), antet: {}, linii: trimise(R, [7, 11, 5], (l, i) => i === 2 ? { pret_unitar: 100 } : {}), mod: 'linii' })
  ok(!m4.err && (await cant(db, ID1)) === '7/11/5', 'scaderea 7/11/5 trece')
  // modul linii: termenul general + termen / observatii pe reper; stergerea unui reper (sterge = true); conflict pe reper disparut direct
  R = await linii(db, ID1)
  const m5 = await salv(db, ACH, { id: ID1, ver: await ver(db, ID1), antet: { data_livrare_estimata: '2027-01-15' }, mod: 'linii',
    linii: trimise(R, [], (l, i) => i === 0 ? { termen_livrare: '2027-01-10', observatii: 'urgent' } : i === 2 ? { sterge: true } : {}) })
  const R5 = await linii(db, ID1)
  ok(!m5.err && R5.length === 2 && R5[0].termen_livrare === '2027-01-10' && R5[0].observatii === 'urgent' && m5.r.linii.length === 2
    && (await db.query(`SELECT data_livrare_estimata::text AS d FROM public.comenzi_furnizor WHERE id = ${ID1}`)).rows[0].d === '2027-01-15', `modul linii: termenul general, termen + observatii pe reper, stergerea unui reper (${m5.err || R5.length + ' repere'})`)
  // VERSIUNEA: scrierea directa pe antet (client vechi) misca versiunea -> conflict fara scriere, intentia deschisa; apoi aceeasi cheie cu versiunea noua trece
  const V3 = await ver(db, ID1)
  const dir = await caRol(db, 'authenticated', ACH, `UPDATE public.comenzi_furnizor SET observatii = 'altcineva' WHERE id = ${ID1} RETURNING id`)
  ok(!dir.err && dir.rows.length === 1 && (await ver(db, ID1)) !== V3, 'scrierea directa pe antet (client vechi) misca versiunea (tg_cf_touch)')
  R = await linii(db, ID1); const p4 = await poza(db, ID1); const kV = uuid()
  const v1 = await salv(db, ACH, { cheie: kV, id: ID1, ver: V3, antet: {}, linii: trimise(R, [6, 11]), mod: 'linii' })
  ok(!v1.err && v1.r.ok === false && v1.r.conflict === true && v1.r.reluat === false && v1.r.linii.length === 2 && v1.r.status === 'emisa' && 'cantitate' in v1.r.linii[0]
    && (await db.query(`SELECT ('${v1.r.versiune}'::timestamptz = updated_at) AS e FROM public.comenzi_furnizor WHERE id = ${ID1}`)).rows[0].e === true
    && (await poza(db, ID1)) === p4 && !(await inJurnal(db, kV)), `versiunea veche = raspuns conflict cu starea curenta (versiune + repere intregi), nimic scris, intentia deschisa (${v1.err || 'ok'})`)
  // r2 (jak r1 P1): raspunsul de conflict aduce si ANTETUL curent (schimbarea colegului), ca ecranul sa nu retrimita antetul vechi peste el
  ok(!v1.err && v1.r.antet?.observatii === 'altcineva' && v1.r.antet?.id === ID1 && v1.r.antet?.updated_at !== undefined,
    `conflictul aduce antetul curent (observatii = ${v1.r?.antet?.observatii ?? 'lipsa'})`)
  const v2 = await salv(db, ACH, { cheie: kV, id: ID1, ver: await ver(db, ID1), antet: {}, linii: trimise(R, [6, 11]), mod: 'linii' })
  ok(!v2.err && v2.r.ok === true && (await cant(db, ID1)) === '6/11' && (await inJurnal(db, kV)), 'aceeasi cheie cu versiunea noua: trece si inchide intentia')
  R = await linii(db, ID1); const p5 = await poza(db, ID1)
  const v3 = await salv(db, ACH, { id: ID1, ver: await ver(db, ID1), antet: {}, linii: trimise(R, [], (l, i) => i === 0 ? { citit: { ...citit(l), cantitate: 99 } } : {}), mod: 'linii' })
  ok(!v3.err && v3.r.conflict === true && (await poza(db, ID1)) === p5, 'valorile citite pe reper diferite de baza = conflict, nimic scris')
  const v4 = await salv(db, ACH, { id: ID1, ver: await ver(db, ID1), antet: {}, linii: trimise(R).slice(1), mod: 'linii' })
  ok(!v4.err && v4.r.conflict === true && (await poza(db, ID1)) === p5, 'un reper lipsa din lista (necunoscut ecranului) = conflict')
  const v5 = await salv(db, ACH, { id: ID1, ver: await ver(db, ID1), antet: {}, linii: [...trimise(R), { ...trimise(R)[0], id: 999999 }], mod: 'linii' })
  ok(!v5.err && v5.r.conflict === true, 'un reper cu id strain / disparut = conflict')
  // reper sters DIRECT (client vechi): antetul nu se misca, dar lipseste din multime -> conflict (nu e nevoie de trigger pe linii care sa bata antetul)
  const c4 = await comandaNoua(db, ACH, RON, [L('MAT_D1', 1, 1), L('MAT_D2', 1, 1)])
  await db.exec(`DELETE FROM public.comenzi_furnizor_linii WHERE id = ${c4.linii[1].id}`)
  const v6 = await salv(db, ACH, { id: c4.id, ver: c4.ver, antet: {}, linii: trimise(c4.linii, [2, 2]) })
  ok(!v6.err && v6.r.conflict === true && v6.r.linii.length === 1 && (await cant(db, c4.id)) === '1', 'reper sters direct de altcineva (antetul nemiscat) = conflict, lista curenta, nimic scris')
  // salvarea formularului: antet + stergere + adaugare in acelasi apel; identitatea confirmarii juridice; livrarea la santier
  const c5 = await comandaNoua(db, ACH, { ...RON, confirmare_juridica: true }, [L('MAT_E1', 1, 10), L('MAT_E2', 2, 10)])
  const h5 = await cf(db, c5.id)
  ok(h5.confirmare_juridica === true && h5.confirmare_juridica_de === ACH && h5.cj_la === true, 'confirmarea juridica: cine si cand le pune serverul (cel logat)')
  const f1 = await salv(db, ACH, { id: c5.id, ver: c5.ver, antet: { confirmare_juridica: false, livrare_tip: 'santier', livrare_site_id: 7, proiect_id: PROIECT, observatii: ' nota ' },
    linii: [...trimise(c5.linii, [], (l, i) => i === 0 ? { sterge: true } : { cantitate: 3 }), L('MAT_E3', 4, 10, { display_order: 5 })] })
  const h6 = await cf(db, c5.id), R6 = await linii(db, c5.id)
  ok(!f1.err && h6.confirmare_juridica === false && h6.confirmare_juridica_de === null && h6.livrare_tip === 'santier' && h6.livrare_site_id === 7 && h6.proiect_id === PROIECT && h6.observatii === 'nota'
    && R6.length === 2 && R6[0].denumire === 'MAT_E2' && R6[0].cantitate === 3 && R6[1].denumire === 'MAT_E3' && R6[1].display_order === 5 && f1.r.linii.length === 2 && f1.r.linii[1].id === R6[1].id,
    `formularul: antet + un reper sters + unul schimbat + unul nou intr-un apel; raspunsul da id-urile noi (${f1.err || 'ok'})`)
  const f2 = await salv(db, ACH, { id: c5.id, ver: await ver(db, c5.id), antet: { livrare_tip: 'sediu' }, linii: trimise(R6) })
  ok(!f2.err && (await cf(db, c5.id)).livrare_site_id === null, 'livrarea la sediu goleste santierul')
  // comanda receptionata / anulata nu se mai modifica
  await db.exec(`UPDATE public.comenzi_furnizor SET status = 'receptionata' WHERE id = ${c2.id}`)
  const s1 = await salv(db, ACH, { id: c2.id, ver: await ver(db, c2.id), antet: {}, linii: trimise(await linii(db, c2.id)), mod: 'linii' })
  ok(refuz(s1, 'CF_COMANDA_INVALIDA'), `comanda receptionata: modificarea reperelor = CF_COMANDA_INVALIDA (${scurt(s1.err, 70)})`)
  await db.exec(`UPDATE public.comenzi_furnizor SET status = 'anulata' WHERE id = ${c3.id}`)
  const s2 = await salv(db, ACH, { id: c3.id, ver: await ver(db, c3.id), antet: { observatii: 'x' }, linii: trimise(await linii(db, c3.id)) })
  ok(refuz(s2, 'CF_COMANDA_INVALIDA'), 'comanda anulata = CF_COMANDA_INVALIDA')
  // reper cu dovada de receptie: nu se sterge, nu-si schimba materialul / cantitatea; observatiile da
  const c6 = await comandaNoua(db, ACH, RON, [L('MAT_R1', 5, 10), L('MAT_R2', 5, 10)], { emite: true })
  const rec = await caRol(db, 'authenticated', ACH, `SELECT public.fn_cf_receptie_adauga('${uuid()}', ${c6.linii[0].id}, 2, NULL) AS r`)
  ok(!rec.err, `receptia partiala a primului reper prin RPC-ul 20270110a (${rec.err || 'ok'})`)
  let R7 = await linii(db, c6.id)
  const d1 = await salv(db, ACH, { id: c6.id, ver: await ver(db, c6.id), antet: {}, linii: trimise(R7, [], (l, i) => i === 0 ? { sterge: true } : {}), mod: 'linii' })
  ok(refuz(d1, 'CF_LINIE_RECEPTIONATA'), `stergerea reperului receptionat = CF_LINIE_RECEPTIONATA (${scurt(d1.err, 60)})`)
  // r5: cantitatea reperului primit partial se corecteaza (vezi blocul r5), dar nu sub cea primita; materialul nu se schimba
  const p7 = await poza(db, c6.id)
  const d2 = await salv(db, ACH, { id: c6.id, ver: await ver(db, c6.id), antet: {}, linii: trimise(R7, [1, 5]), mod: 'linii' })
  ok(refuz(d2, 'CF_CANTITATE_SUB_PRIMIT', 'P0001') && (await poza(db, c6.id)) === p7, `cantitatea reperului receptionat sub cea primita (1 < 2) = CF_CANTITATE_SUB_PRIMIT, nimic scris (${scurt(d2.err, 60)})`)
  const d2m = await salv(db, ACH, { id: c6.id, ver: await ver(db, c6.id), antet: {}, linii: trimise(R7, [], (l, i) => i === 0 ? { denumire: 'MAT_R1_ALT' } : {}), mod: 'linii' })
  ok(refuz(d2m, 'CF_MATERIAL_RECEPTIONAT') && (await poza(db, c6.id)) === p7, 'materialul reperului receptionat = CF_MATERIAL_RECEPTIONAT')
  const d3 = await salv(db, ACH, { id: c6.id, ver: await ver(db, c6.id), antet: {}, linii: trimise(R7, [], (l, i) => i === 0 ? { observatii: 'ok' } : { cantitate: 6 }), mod: 'linii' })
  R7 = await linii(db, c6.id)
  ok(!d3.err && R7[0].observatii === 'ok' && R7[1].cantitate === 6, 'observatiile reperului receptionat si cantitatea celuilalt se schimba')
  // LEGATURA cu cererea interna (proiectul 1)
  const { ci, cl } = await cerere(db, { den: 'MAT_LEG', c: 10, deschis_de: OWN })
  const g0 = await salv(db, ACH, { antet: { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, linii: [L('MAT_LEG', 10, 1, { comanda_linie_id: 0 })] })
  ok(refuz(g0, 'CF_LEGATURA_INVALIDA'), `legarea de o linie de cerere inexistenta = CF_LEGATURA_INVALIDA (${scurt(g0.err, 60)})`)
  const g0b = await salv(db, ACH, { antet: { ...RON, proiect_id: PROIECT2, livrare_tip: 'santier' }, linii: [L('MAT_LEG', 10, 1, { comanda_linie_id: cl })] })
  ok(refuz(g0b, 'CF_LEGATURA_INVALIDA'), 'legarea de cererea altui proiect = CF_LEGATURA_INVALIDA')
  const g0c = await salv(db, ACH, { antet: { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, linii: [L('MAT_LEG', 9, 1, { comanda_linie_id: cl })] })
  ok(refuz(g0c, 'CF_LEGATURA_CANTITATE'), 'legarea cu cantitatea sub cea ceruta = CF_LEGATURA_CANTITATE')
  const g0d = await salv(db, ACH, { antet: { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, linii: [L('ALT_MAT', 10, 1, { comanda_linie_id: cl })] })
  ok(refuz(g0d, 'CF_LEGATURA_MATERIAL'), 'legarea cu alt material = CF_LEGATURA_MATERIAL')
  const g1 = await comandaNoua(db, ACH, { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, [L('MAT_LEG', 10, 1, { comanda_linie_id: cl })])
  ok(!g1.err && g1.linii[0].comanda_linie_id === cl && g1.r.linii[0].comanda_linie_id === cl, `crearea cu reperul legat explicit (${g1.err || 'ok'})`)
  const pg = await poza(db, g1.id)
  for (const [nume, arg, cod] of [
    ['cantitatea sub cea ceruta (5 < 10) pe reper legat', { linii: trimise(g1.linii, [5]) }, 'CF_LEGATURA_CANTITATE'],
    ['alt material pe reper legat', { linii: trimise(g1.linii, [], () => ({ denumire: 'MAT_LEG_ALT' })) }, 'CF_LEGATURA_MATERIAL'],
    ['alt UM pe reper legat', { linii: trimise(g1.linii, [], () => ({ um: 'kg' })) }, 'CF_LEGATURA_MATERIAL'],
    ['comanda mutata de pe proiect (NULL)', { antet: { proiect_id: null }, linii: trimise(g1.linii) }, 'CF_LEGATURA_PROIECT'],
    ['comanda mutata pe alt proiect', { antet: { proiect_id: PROIECT2 }, linii: trimise(g1.linii) }, 'CF_LEGATURA_PROIECT'],
    ['felul schimbat (servicii) cu reper legat', { antet: { este_servicii: true }, linii: trimise(g1.linii) }, 'CF_LEGATURA_SERVICII'],
    ['legatura rupta fara desprindere explicita (comanda_linie_id null)', { linii: trimise(g1.linii, [], () => ({ comanda_linie_id: null })) }, 'CF_LEGATURA_DESPRINDERE'],
    ['legatura mutata pe alta linie fara desprindere', { linii: trimise(g1.linii, [], () => ({ comanda_linie_id: cl + 1 })) }, 'CF_LEGATURA_DESPRINDERE'],
  ]) {
    const x = await salv(db, ACH, { id: g1.id, ver: await ver(db, g1.id), antet: {}, ...arg })
    ok(refuz(x, cod, 'P0001') && (await poza(db, g1.id)) === pg, `${nume} = ${cod}, nimic scris (${scurt(x.err, 60)})`)
  }
  const g2 = await salv(db, ACH, { id: g1.id, ver: await ver(db, g1.id), antet: {}, linii: trimise(g1.linii, [5], () => ({ desprinde: true })) })
  let RG = await linii(db, g1.id)
  ok(!g2.err && RG[0].comanda_linie_id === null && RG[0].cantitate === 5 && g2.r.linii[0].comanda_linie_id === null, 'desprinderea explicita + cantitatea 5 trece (legatura NULL)')
  const g3 = await salv(db, ACH, { id: g1.id, ver: await ver(db, g1.id), antet: {}, linii: trimise(RG, [10], () => ({ comanda_linie_id: cl })) })
  RG = await linii(db, g1.id)
  ok(!g3.err && RG[0].comanda_linie_id === cl, 'legarea explicita la loc (cantitatea 10) trece')
  // potrivirea automata (trg_cfl_automatch, productie) ramane pe reperele noi fara legatura: acelasi material + aceeasi cantitate pe proiect
  const { cl: cl2 } = await cerere(db, { den: 'MAT_AUTO', c: 3 })
  const g4 = await salv(db, ACH, { id: g1.id, ver: await ver(db, g1.id), antet: {}, linii: [...trimise(RG), L('MAT_AUTO', 3, 2)] })
  RG = await linii(db, g1.id)
  ok(!g4.err && RG[1].comanda_linie_id === cl2 && g4.r.linii[1].comanda_linie_id === cl2, 'reperul nou fara legatura e potrivit automat de trigger-ul din productie; raspunsul il arata')
  // r2 (jak r1 P1): comanda FARA legaturi mutata de pe proiectul 1 pe 2 + un reper nou care se potriveste cu o cerere a proiectului 1:
  // potrivirea automata vede proiectul FINAL (2) -> reperul NU se leaga de cererea proiectului 1; cu o cerere potrivita pe proiectul 2 se leaga de ea
  { const { cl: clA } = await cerere(db, { den: 'MAT_MUT', c: 4 })
    const m = await comandaNoua(db, ACH, { ...RON, proiect_id: PROIECT }, [L('MAT_FARA', 1, 1)])
    const x = await salv(db, ACH, { id: m.id, ver: m.ver, antet: { proiect_id: PROIECT2 }, linii: [...trimise(m.linii), L('MAT_MUT', 4, 1)] })
    const RM = await linii(db, m.id)
    ok(!x.err && (await cf(db, m.id)).proiect_id === PROIECT2 && RM.length === 2 && RM[1].comanda_linie_id === null && !RM.some(l => l.comanda_linie_id === clA),
      `mutata pe proiectul 2 + reper nou ca cererea proiectului 1: reperul NU se leaga de proiectul vechi (${x.err || 'legatura ' + RM[1]?.comanda_linie_id})`)
    const { cl: clB } = await cerere(db, { proiect: PROIECT2, den: 'MAT_MUT2', c: 5 })
    await cerere(db, { den: 'MAT_MUT2', c: 5 })
    const m2 = await comandaNoua(db, ACH, { ...RON, proiect_id: PROIECT }, [L('MAT_FARA2', 1, 1)])
    const y = await salv(db, ACH, { id: m2.id, ver: m2.ver, antet: { proiect_id: PROIECT2 }, linii: [...trimise(m2.linii), L('MAT_MUT2', 5, 1)] })
    const RM2 = await linii(db, m2.id)
    ok(!y.err && RM2[1].comanda_linie_id === clB && y.r.linii[1].comanda_linie_id === clB,
      `mutata pe proiectul 2 + reper nou ca cererea ambelor proiecte: se leaga de cererea proiectului 2 (${y.err || 'legatura ' + RM2[1]?.comanda_linie_id + ' / asteptat ' + clB})`) }
  // r2 (jak r1 P2): salvarea formularului pe o comanda existenta fara lista reperelor = refuz (proiectul nu se muta ocolind judecata legaturilor)
  { const pz = await poza(db, g1.id)
    const x = await salv(db, ACH, { id: g1.id, ver: await ver(db, g1.id), antet: { proiect_id: PROIECT2 }, linii: null })
    ok(refuz(x, 'CF_LINII_INVALIDE', 'P0001') && (await poza(db, g1.id)) === pz && (await cf(db, g1.id)).proiect_id === PROIECT,
      `formularul fara lista reperelor (p_linii NULL) pe comanda legata = CF_LINII_INVALIDE, proiectul ramane (${scurt(x.err, 60)})`) }
  // emiterea comenzii legate: rollup-ul cererii (trg_cf_sync_cereri) -> comandata + notificare celui care a deschis cererea
  const g5 = await salv(db, ACH, { id: g1.id, ver: await ver(db, g1.id), antet: { pdf_comanda_path: `${g1.id}/comanda.pdf` }, mod: 'emite' })
  ok(!g5.err && (await statusCerere(db, ci)) === 'comandata' && (await db.query(`SELECT count(*)::int AS c FROM public.notifications WHERE profile_id = '${OWN}' AND type = 'cerere_status'`)).rows[0].c === 1,
    `emiterea comenzii legate: cererea trece in "comandata", o notificare celui care a deschis-o (${g5.err || 'ok'})`)
  // stergerea unui reper legat e permisa (rollup-ul vede): cererea revine in lucru
  RG = await linii(db, g1.id)
  const g6 = await salv(db, ACH, { id: g1.id, ver: await ver(db, g1.id), antet: {}, linii: trimise(RG, [], (l, i) => i === 0 ? { sterge: true } : {}), mod: 'linii' })
  ok(!g6.err && (await linii(db, g1.id)).length === 1 && (await statusCerere(db, ci)) === 'in_lucru', 'stergerea reperului legat e permisa; rollup-ul readuce cererea in lucru')
  // cerere anulata: legarea = refuz
  await db.exec(`UPDATE public.comenzi SET status = 'anulata' WHERE id = ${ci}`)
  const g7 = await salv(db, ACH, { antet: { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, linii: [L('MAT_LEG', 10, 1, { comanda_linie_id: cl })] })
  ok(refuz(g7, 'CF_LEGATURA_INVALIDA'), 'legarea de o cerere anulata = CF_LEGATURA_INVALIDA')
  // TELEFONICA (fara formular): se naste emisa fara judecata (3000 lei); trecerea in formala = judecata ca o emitere; EUR fara curs = CF_CURS_LIPSA
  const t1 = await salv(db, ACH, { antet: { ...RON, fara_formular: true }, linii: [L('MAT_TEL', 30, 100)] })
  const ht = t1.err ? null : await cf(db, t1.r.comanda_id)
  ok(!t1.err && t1.r.status === 'emisa' && Number(t1.r.total_lei) === 3000 && ht.emisa_de === ACH && ht.data_emitere !== null && ht.fara_formular === true, `telefonica de 3000 lei: emisa fara judecata, emisa_de = cel logat, data pusa (${t1.err || 'ok'})`)
  const pt = await poza(db, t1.r.comanda_id)
  const t2 = await salv(db, ACH, { id: t1.r.comanda_id, ver: await ver(db, t1.r.comanda_id), antet: { fara_formular: false }, linii: trimise(await linii(db, t1.r.comanda_id)) })
  ok(refuz(t2, 'CF_PRAG_APROBARE') && (await poza(db, t1.r.comanda_id)) === pt, `telefonica -> formala la 3000 lei = CF_PRAG_APROBARE, nimic scris (${scurt(t2.err, 60)})`)
  const t3 = await salv(db, ACH, { id: t1.r.comanda_id, ver: await ver(db, t1.r.comanda_id), antet: {}, linii: trimise(await linii(db, t1.r.comanda_id), [40]) })
  ok(!t3.err && Number(t3.r.total_lei) === 4000, 'telefonica: cresterea reperelor nu se judeca (4000 lei trece)')
  const t4 = await salv(db, ACH, { antet: { livrare_tip: 'sediu', moneda: 'EUR', fara_formular: true }, linii: [L('MAT_TEL_EUR', 1, 1)] })
  ok(refuz(t4, 'CF_CURS_LIPSA'), `telefonica in EUR fara curs = CF_CURS_LIPSA (trigger-ul antetului 20270325a) (${scurt(t4.err, 60)})`)
  // CURSUL: emiterea in EUR fara curs = CF_CURS_LIPSA; (15 x 32.80 + 8) x 5 = exact 2500 pe numeric = refuz; 32.79 = 2499.25 trece
  const u1 = await comandaNoua(db, ACH, { livrare_tip: 'sediu', moneda: 'EUR' }, [L('MAT_EUR', 1, 1)])
  const u2 = await salv(db, ACH, { id: u1.id, ver: u1.ver, antet: { pdf_comanda_path: `${u1.id}/comanda.pdf` }, mod: 'emite' })
  ok(refuz(u2, 'CF_CURS_LIPSA'), `emiterea in EUR fara curs = CF_CURS_LIPSA (${scurt(u2.err, 60)})`)
  const u3 = await comandaNoua(db, ACH, { livrare_tip: 'sediu', moneda: 'EUR', curs_ron: 5 }, [L('MAT_32', 15, 32.80), L('MAT_8', 1, 8)])
  ok(!u3.err && Number(u3.r.total_lei) === 2500, `(15 x 32.80 + 8) x 5 = exact 2500 pe numeric (total_lei ${u3.r?.total_lei})`)
  const u4 = await salv(db, ACH, { id: u3.id, ver: u3.ver, antet: { pdf_comanda_path: `${u3.id}/comanda.pdf` }, mod: 'emite' })
  ok(refuz(u4, 'CF_PRAG_APROBARE') && /ajunge la 2500 lei/.test(u4.err), `emiterea la exact 2500 lei = CF_PRAG_APROBARE (pe float ar fi 2499.99...) (${scurt(u4.err, 50)})`)
  const u5 = await salv(db, ACH, { id: u3.id, ver: u3.ver, antet: {}, linii: trimise(u3.linii, [], (l, i) => i === 0 ? { pret_unitar: 32.79 } : {}) })
  ok(!u5.err && u5.r.total_lei === 2499.25, `32.79 -> 2499.25 lei trece (${u5.err || u5.r.total_lei})`)
  const u6 = await salv(db, ACH, { id: u3.id, ver: await ver(db, u3.id), antet: { pdf_comanda_path: `${u3.id}/comanda.pdf` }, mod: 'emite' })
  ok(!u6.err && u6.r.status === 'emisa', 'emiterea la 2499.25 lei trece')
  // comanda emisa in EUR: cursul corectat + cantitatea marita in ACEEASI salvare = judecata pe antetul si reperele FINALE (calea functiei)
  const w1 = await comandaNoua(db, ACH, { livrare_tip: 'sediu', moneda: 'EUR', curs_ron: 5 }, [L('MAT_W', 4, 100)], { emite: true })
  const w2 = await salv(db, ACH, { id: w1.id, ver: w1.ver, antet: { curs_ron: 4.9 }, linii: trimise(w1.linii, [5]) })
  ok(!w2.err && w2.r.total_lei === 2450 && (await cf(db, w1.id)).curs_ron === 4.9 && (await cant(db, w1.id)) === '5', `curs 5 -> 4.9 si 4 -> 5 buc deodata: 2450 lei, trece (plasa pe linii ar fi vazut 5 x 100 x 5 = 2500) (${w2.err || 'ok'})`)
  const w3 = await salv(db, ACH, { id: w1.id, ver: await ver(db, w1.id), antet: { curs_ron: 5.1 }, linii: trimise(await linii(db, w1.id)) })
  ok(refuz(w3, 'CF_PRAG_APROBARE') && /ajunge la 2550 lei/.test(w3.err), `cursul marit la 5.1 (2550 lei) pe comanda emisa = CF_PRAG_APROBARE (${scurt(w3.err, 50)})`)
  // mostenirea: comanda emisa in EUR FARA curs (dinaintea 20270325a): completarea cursului + cresterea in aceeasi salvare se judeca in lei, pe final
  const idM = (await db.query("SELECT id::int AS id FROM public.comenzi_furnizor WHERE numar_comanda = 'MOSTENIRE_EUR_MARE'")).rows[0].id
  const RM = await linii(db, idM)
  const y1 = await salv(db, ACH, { id: idM, ver: await ver(db, idM), antet: {}, linii: trimise(RM, [1001]) })
  ok(refuz(y1, 'CF_CURS_LIPSA'), `mostenire EUR fara curs: cresterea reperelor fara curs = CF_CURS_LIPSA (${scurt(y1.err, 60)})`)
  const y2 = await salv(db, ACH, { id: idM, ver: await ver(db, idM), antet: { curs_ron: 0.1 }, linii: trimise(RM, [1001]) })
  ok(!y2.err && y2.r.total_lei === 1251.25 && (await cant(db, idM)) === '1001', `mostenire: cursul 0.1 completat + 1001 buc deodata = 1251.25 lei, trece (${y2.err || 'ok'})`)
  // plasa pe linii ramane pentru scrierile DIRECTE (client vechi): 6/11 pe ID1 (1700) -> L2 = 19 (2500) = CF_PRAG_APROBARE "prin repere"
  R = await linii(db, ID1); const p6 = await poza(db, ID1)
  const z1 = await caRol(db, 'authenticated', ACH, `UPDATE public.comenzi_furnizor_linii SET cantitate = 19 WHERE id = ${R[1].id} RETURNING id`)
  ok(!!z1.err && /^CF_PRAG_APROBARE:.*prin repere/.test(z1.err) && (await poza(db, ID1)) === p6, `scrierea directa pe reper peste prag = plasa pe linii (CF_PRAG_APROBARE prin repere), nimic scris (${scurt(z1.err, 50)})`)
  // ancora e stricta: aceeasi salvare printr-o functie intermediara nu mai e "calea functiei" -> plasa pe linii judeca starea de dupa repere
  await db.exec(`CREATE FUNCTION public.proba_wrap(p_id bigint, p_ver timestamptz, p_antet jsonb, p_linii jsonb) RETURNS jsonb LANGUAGE plpgsql AS $w$ BEGIN RETURN public.fn_cf_salveaza(gen_random_uuid(), p_id, p_ver, p_antet, p_linii, 'salveaza'); END $w$`)
  const w4 = await comandaNoua(db, ACH, { livrare_tip: 'sediu', moneda: 'EUR', curs_ron: 5 }, [L('MAT_W2', 4, 100)], { emite: true })
  const w5 = await caRol(db, 'authenticated', ACH, `SELECT public.proba_wrap(${w4.id}, '${w4.ver}'::timestamptz, '{"curs_ron": 4.9, "status_citit": "emisa"}'::jsonb, ${J(trimise(w4.linii, [5]))}) AS r`)
  ok(!!w5.err && /^CF_PRAG_APROBARE:.*prin repere/.test(w5.err) && (await cant(db, w4.id)) === '4', `printr-o functie intermediara (stiva diferita de PostgREST) plasa pe linii ramane activa: CF_PRAG_APROBARE prin repere (${scurt(w5.err, 50)})`)
  // jurnalul: fiecare salvare reusita a lasat o intentie fn_cf_salveaza, autorul = cel logat
  const jr = (await db.query(`SELECT count(*)::int AS c, count(*) FILTER (WHERE autor = '${ACH}')::int AS a FROM public.comenzi_furnizor_intentii WHERE rpc = 'fn_cf_salveaza'`)).rows[0]
  ok(jr.c > 10 && jr.a === jr.c, `jurnalul intentiilor: ${jr.c} salvari, toate cu autorul cel logat`)

  // r4 (review r63 #1541) ------------------------------------------------------------------------------------------------------------------------
  // (3) doua file: o lista care ar goli comanda nu sterge reperele; doar modul linii cu goleste_confirmat = true (stergerea ultimului reper, confirmata)
  { const c = await comandaNoua(db, ACH, RON, [L('MAT_G1', 1, 1), L('MAT_G2', 1, 1)]); const p0 = await poza(db, c.id)
    const toate = trimise(c.linii, [], () => ({ sterge: true }))
    const a = await salv(db, ACH, { id: c.id, ver: c.ver, antet: {}, linii: toate })
    const b = await salv(db, ACH, { id: c.id, ver: c.ver, antet: {}, linii: toate, mod: 'linii' })
    const t = await salv(db, ACH, { id: c.id, ver: c.ver, antet: { goleste_confirmat: 'true' }, linii: toate, mod: 'linii' })
    const g = await salv(db, ACH, { id: c.id, ver: c.ver, antet: {}, linii: [] })
    ok(refuz(a, 'CF_FARA_LINII') && refuz(b, 'CF_FARA_LINII') && refuz(t, 'CF_FARA_LINII') && !g.err && g.r.conflict === true && (await poza(db, c.id)) === p0,
      `r4: golirea fara confirmare (formular / linii / confirmare text) = CF_FARA_LINII, lista goala = conflict, nimic scris (${a.cod} / ${b.cod} / ${t.cod} / ${g.err || 'conflict ' + g.r.conflict})`)
    const d = await salv(db, ACH, { id: c.id, ver: c.ver, antet: { goleste_confirmat: true }, linii: toate, mod: 'linii' })
    ok(!d.err && d.r.ok === true && (await linii(db, c.id)).length === 0, `r4: stergerea confirmata a ultimelor repere (linii + goleste_confirmat) trece (${d.err || 'ok'})`) }
  // (4) ultimul aprobator fara dreptul general emite comanda aprobata (emite_aprobare); fara randul lui de aprobare = 42501 inaintea oricarei alte judecati
  { const c = await comandaNoua(db, ACH, RON, [L('MAT_AP', 26, 100)]); const c2 = await comandaNoua(db, ACH, RON, [L('MAT_AP2', 26, 100)])
    await db.exec(`UPDATE public.comenzi_furnizor SET status = 'in_aprobare' WHERE id IN (${c.id}, ${c2.id});
      INSERT INTO public.comenzi_furnizor_aprobari (comanda_furnizor_id, profile_id, status, decis_la) VALUES (${c.id}, '${VIEW}', 'aprobat', now()), (${c.id}, '${OWN}', 'in_asteptare', NULL), (${c2.id}, '${OWN}', 'aprobat', now())`)
    const v = await ver(db, c.id)
    const inc = await salv(db, VIEW, { id: c.id, ver: v, antet: { pdf_comanda_path: `${c.id}/c.pdf` }, mod: 'emite_aprobare' })
    await db.exec(`UPDATE public.comenzi_furnizor_aprobari SET status = 'aprobat', decis_la = now() WHERE comanda_furnizor_id = ${c.id} AND profile_id = '${OWN}'`)
    const v2 = await ver(db, c.id)
    const em = await salv(db, VIEW, { id: c.id, ver: v2, antet: { pdf_comanda_path: `${c.id}/c.pdf` }, mod: 'emite' })
    const sv = await salv(db, VIEW, { id: c.id, ver: v2, antet: {}, linii: trimise(c.linii) })
    const alta = await salv(db, VIEW, { id: c2.id, ver: await ver(db, c2.id), antet: { pdf_comanda_path: '999/c.pdf' }, mod: 'emite_aprobare' })
    ok(refuz(inc, 'CF_APROBARE_INCOMPLETA') && refuz(em, 'CF_DREPT', '42501') && refuz(sv, 'CF_DREPT', '42501') && refuz(alta, 'CF_DREPT', '42501') && (await cf(db, c2.id)).status === 'in_aprobare',
      `r4: aprobatorul fara drept: incompleta / alt mod / alta comanda (fara randul lui; 42501 inaintea PDF-ului) = refuz (${inc.cod} / ${em.code} / ${sv.code} / ${alta.code} ${alta.cod})`)
    const k = uuid()
    const ap = await salv(db, VIEW, { cheie: k, id: c.id, ver: v2, antet: { pdf_comanda_path: `${c.id}/c.pdf` }, mod: 'emite_aprobare' })
    const h = await cf(db, c.id)
    const jv = (await db.query(`SELECT autor::text AS a FROM public.comenzi_furnizor_intentii WHERE cheie = '${k}'`)).rows[0]?.a
    const re = await salv(db, VIEW, { cheie: k, id: c.id, ver: v2, antet: { pdf_comanda_path: `${c.id}/c.pdf` }, mod: 'emite_aprobare' })
    ok(!ap.err && ap.r.status === 'emisa' && h.status === 'emisa' && h.emisa_de === VIEW && jv === VIEW && !re.err && re.r.reluat === true,
      `r4: ultimul aprobator emite comanda aprobata (emisa_de = el, intentia lui, reluarea = acelasi raspuns) (${ap.err || h.status + ' ' + (h.emisa_de === VIEW)})`)
    const dr = await comandaNoua(db, ACH, RON, [L('MAT_AP3', 1, 1)])
    const x = await salv(db, ACH, { id: dr.id, ver: dr.ver, antet: { pdf_comanda_path: `${dr.id}/c.pdf` }, mod: 'emite_aprobare' })
    ok(refuz(x, 'CF_COMANDA_INVALIDA'), `r4: emite_aprobare din draft = CF_COMANDA_INVALIDA (${x.cod})`) }
  // (5) confirmarea juridica: identitatea si data din sesiune la reconfirmare si la orice schimbare de furnizor
  { const c = await comandaNoua(db, ACH, { ...RON, furnizor_id: 1, confirmare_juridica: true }, [L('MAT_J1', 1, 1)])
    const vechi = `UPDATE public.comenzi_furnizor SET confirmare_juridica_de = '${OWN}', confirmare_juridica_la = now() - interval '10 days' WHERE id = ${c.id}`
    const cj = async () => (await db.query(`SELECT confirmare_juridica AS c, confirmare_juridica_de::text AS de, confirmare_juridica_la > now() - interval '1 day' AS azi, furnizor_id::int AS f FROM public.comenzi_furnizor WHERE id = ${c.id}`)).rows[0]
    const pas = async antet => { const r = await salv(db, ACH, { id: c.id, ver: await ver(db, c.id), antet, linii: trimise(await linii(db, c.id)) }); return { err: r.err, ...(await cj()) } }
    await db.exec(vechi)
    const a = await pas({ confirmare_juridica: true, observatii: 'pastrata' })
    const b = await pas({ confirmare_juridica: true, confirmare_juridica_reconfirmata: true })
    await db.exec(vechi)
    const d = await pas({ furnizor_id: 2, confirmare_juridica: true })
    const e = await pas({ furnizor_id: 1 })
    ok(!a.err && a.de === OWN && a.azi === false, `r4: bifa pastrata fara reconfirmare = confirmarea veche ramane (${a.err || a.de})`)
    ok(!b.err && b.de === ACH && b.azi === true, `r4: reconfirmarea = contul si data sesiunii (${b.err || b.de})`)
    ok(!d.err && d.f === 2 && d.de === ACH && d.azi === true, `r4: furnizorul schimbat + bifa = confirmarea sesiunii, nu a celui vechi (${d.err || d.de})`)
    ok(!e.err && e.f === 1 && e.c === false && e.de === null, `r4: furnizorul schimbat fara bifa = confirmarea cade (${e.err || e.c})`) }
  // (6) legatura veche care azi nu respecta regulile (UM / cantitate / proiectul cererii): termenul si observatiile se schimba; UM / scadere = refuz
  { const { ci, cl } = await cerere(db, { den: 'MAT_VECHE', c: 10 })
    const c = await comandaNoua(db, ACH, { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, [L('MAT_VECHE', 10, 1, { comanda_linie_id: cl })])
    await db.exec(`UPDATE public.comanda_linii SET um = 'm', cantitate = 12 WHERE id = ${cl}`)
    const pas = async (rand, mod = 'salveaza', cant = []) => salv(db, ACH, { id: c.id, ver: await ver(db, c.id), antet: {}, linii: trimise(await linii(db, c.id), cant, () => rand), mod })
    const t1 = await pas({ termen_livrare: '2027-02-01', observatii: 'termen nou' }, 'linii')
    const t2 = await pas({ termen_livrare: '2027-02-03' })
    const l1 = (await linii(db, c.id))[0]
    ok(!t1.err && !t2.err && l1.termen_livrare === '2027-02-03' && l1.observatii === 'termen nou' && l1.comanda_linie_id === cl,
      `r4: termenul / observatiile pe reperul cu legatura veche (UM m vs buc, cerere 12 > 10) trec, legatura pastrata (${t1.err || t2.err || 'ok'})`)
    const um = await pas({ um: 'kg' }); const sc = await pas({}, 'linii', [9]); const cr = await pas({}, 'linii', [11])
    ok(refuz(um, 'CF_LEGATURA_MATERIAL') && refuz(sc, 'CF_LEGATURA_CANTITATE') && !cr.err, `r4: pe legatura veche UM schimbat / cantitate scazuta = refuz, crescuta trece (${um.cod} / ${sc.cod} / ${cr.err || 'ok'})`)
    await db.exec(`UPDATE public.comenzi SET proiect_id = ${PROIECT2} WHERE id = ${ci}`)
    const pr = await pas({ observatii: 'cererea e pe alt proiect' }, 'linii')
    const mt = await salv(db, ACH, { id: c.id, ver: await ver(db, c.id), antet: { proiect_id: null }, linii: trimise(await linii(db, c.id)) })
    ok(!pr.err && refuz(mt, 'CF_LEGATURA_PROIECT'), `r4: cererea mutata pe alt proiect (legatura veche): observatiile trec; mutarea comenzii = CF_LEGATURA_PROIECT (${pr.err || 'ok'} / ${mt.cod})`) }

  // r5 (review r63 #1541 r4) ------------------------------------------------------------------------------------------------------------------------
  // (1) reducerea dupa receptie partiala (P1): 10 comandate, 4 primite -> 8 trece, ca pe main; sub cea primita = refuz; cu un retur deschis care
  //     asteapta inlocuirea minimul = primit + de inlocuit
  { const c = await comandaNoua(db, ACH, RON, [L('MAT_P1', 10, 10)], { emite: true })
    const lid = c.linii[0].id
    const rec = await caRol(db, 'authenticated', ACH, `SELECT public.fn_cf_receptie_adauga('${uuid()}', ${lid}, 4, NULL) AS r`)
    const pas = async (n, mod = 'linii') => salv(db, ACH, { id: c.id, ver: await ver(db, c.id), antet: {}, linii: trimise(await linii(db, c.id), [n]), mod })
    const a = await pas(8)
    ok(!rec.err && !a.err && (await cant(db, c.id)) === '8', `r5: 10 comandate, 4 primite -> 8 trece (${rec.err || a.err || 'ok'})`)
    const p0 = await poza(db, c.id)
    const b = await pas(3)
    ok(refuz(b, 'CF_CANTITATE_SUB_PRIMIT', 'P0001') && /are 4 primite/.test(b.err) && (await poza(db, c.id)) === p0, `r5: 3 < 4 primite = CF_CANTITATE_SUB_PRIMIT, nimic scris (${scurt(b.err, 70)})`)
    const e = await pas(4); const f = await pas(9, 'salveaza')
    ok(!e.err && !f.err && (await cant(db, c.id)) === '9', `r5: exact cea primita (4) trece; cresterea din formular (9) trece (${e.err || f.err || 'ok'})`)
    const rt = await caRol(db, 'authenticated', ACH, `SELECT public.fn_cf_retur_inregistreaza('${uuid()}', ${lid}, 2, 0, 'sediu', NULL, 'Proba 326a r5: retur', NULL, true) AS r`)
    const p1 = await poza(db, c.id)
    const g = await pas(3); const h = await pas(4)
    ok(!rt.err && refuz(g, 'CF_CANTITATE_SUB_PRIMIT') && /are 4 primite/.test(g.err) && !h.err && (await cant(db, c.id)) === '4' && p1 !== null,
      `r5: retur de 2 care asteapta inlocuirea: minimul ramane 2 primite + 2 de inlocuit = 4 (3 refuz, 4 trece) (${rt.err || g.cod + ' / ' + (h.err || 'ok')})`) }
  // (2) comanda telefonica dubla (P1): o legatura NOUA cu o linie de cerere deja pe alta comanda activa = CF_LEGATURA_REPARTIZATA cu numarul ei
  { const { cl } = await cerere(db, { den: 'MAT_DUBLA', c: 5 })
    const tel = { ...RON, proiect_id: PROIECT, livrare_tip: 'santier', fara_formular: true }
    const nrCf = async () => (await db.query('SELECT count(*)::int AS c FROM public.comenzi_furnizor')).rows[0].c
    const a = await salv(db, ACH, { antet: { ...tel, furnizor_id: 1 }, linii: [L('MAT_DUBLA', 5, 10, { comanda_linie_id: cl })] })
    const n0 = await nrCf()
    const b = await salv(db, ACH, { antet: { ...tel, furnizor_id: 2 }, linii: [L('MAT_DUBLA', 5, 10, { comanda_linie_id: cl })] })
    const d = await salv(db, ACH, { antet: { ...RON, proiect_id: PROIECT, livrare_tip: 'santier', furnizor_id: 2 }, linii: [L('MAT_DUBLA', 5, 10, { comanda_linie_id: cl })] })
    ok(!a.err && a.r.status === 'emisa' && refuz(b, 'CF_LEGATURA_REPARTIZATA', 'P0001') && b.err.includes(a.r.numar_comanda) && refuz(d, 'CF_LEGATURA_REPARTIZATA') && (await nrCf()) === n0,
      `r5: a doua comanda (telefonica / draft) pe linia de cerere deja repartizata = CF_LEGATURA_REPARTIZATA cu numarul ${a.r?.numar_comanda}, nimic scris (${scurt(b.err, 80)})`)
    // pe o comanda existenta: legarea unui reper la linia tinuta de alta comanda = refuz; relegarea pe ACEEASI comanda (dupa desprindere) trece
    const m = await comandaNoua(db, ACH, { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, [L('MAT_DUBLA_X', 1, 1)])
    const pm = await poza(db, m.id)
    const x = await salv(db, ACH, { id: m.id, ver: m.ver, antet: {}, linii: [...trimise(m.linii), L('MAT_DUBLA', 5, 10, { comanda_linie_id: cl })] })
    ok(refuz(x, 'CF_LEGATURA_REPARTIZATA') && (await poza(db, m.id)) === pm, `r5: reper nou pe comanda existenta legat de linia altei comenzi = CF_LEGATURA_REPARTIZATA (${x.cod})`)
    // de doua ori in aceeasi salvare / peste un reper pastrat al aceleiasi comenzi
    const { cl: cl3 } = await cerere(db, { den: 'MAT_DUBLA3', c: 1 })
    const dd = await salv(db, ACH, { antet: { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, linii: [L('MAT_DUBLA3', 1, 1, { comanda_linie_id: cl3 }), L('MAT_DUBLA3', 1, 1, { comanda_linie_id: cl3 })] })
    const k = await comandaNoua(db, ACH, { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, [L('MAT_DUBLA3', 1, 1, { comanda_linie_id: cl3 })])
    const kk = await salv(db, ACH, { id: k.id, ver: k.ver, antet: {}, linii: [...trimise(k.linii), L('MAT_DUBLA3', 1, 1, { comanda_linie_id: cl3 })] })
    ok(refuz(dd, 'CF_LEGATURA_REPARTIZATA') && !k.err && refuz(kk, 'CF_LEGATURA_REPARTIZATA'), `r5: aceeasi linie de cerere de doua ori in aceeasi comanda = CF_LEGATURA_REPARTIZATA (${dd.cod} / ${k.err || 'ok'} / ${kk.cod})`)
    // r7 (review r63 #1541 r6, P1 comenzi legitime blocate): EMITEREA nu mai judeca legaturile existente (potrivirea automata ignora
    // specificatiile). Ciorna D1 (DN50) legata de cl4; aceeasi linie ajunge pe ciorna D2 (DN80) pe o cale directa (potrivirea automata / fila
    // veche): ambele se emit. Doua repere ale aceleiasi comenzi pe aceeasi linie (scriere directa): se emite si ea.
    { const { cl: cl4 } = await cerere(db, { den: 'MAT_EMITERE', c: 2 })
      const ant = { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }
      const d1 = await comandaNoua(db, ACH, ant, [L('MAT_EMITERE', 2, 10, { comanda_linie_id: cl4, observatii: 'DN50' })])
      const d2 = await comandaNoua(db, ACH, ant, [L('MAT_EMITERE', 2, 10, { observatii: 'DN80' })])
      await db.exec(`UPDATE public.comenzi_furnizor_linii SET comanda_linie_id = ${cl4} WHERE comanda_furnizor_id = ${d2.id}`)
      const emite = async id => salv(db, ACH, { id, ver: await ver(db, id), antet: { pdf_comanda_path: `${id}/comanda.pdf` }, linii: null, mod: 'emite' })
      const e1 = await emite(d1.id), e2 = await emite(d2.id)
      ok(!e1.err && e1.r.status === 'emisa' && !e2.err && e2.r.status === 'emisa',
        `r7: doua ciorne legitime pe aceeasi linie de cerere (DN50 / DN80): ambele se emit (${e1.err || 'ok'} / ${e2.err || 'ok'})`)
      const { cl: cl5 } = await cerere(db, { den: 'MAT_EMITERE2', c: 1 })
      const d3 = await comandaNoua(db, ACH, ant, [L('MAT_EMITERE2', 1, 1, { comanda_linie_id: cl5 }), L('MAT_EMITERE2', 1, 1)])
      await db.exec(`UPDATE public.comenzi_furnizor_linii SET comanda_linie_id = ${cl5} WHERE comanda_furnizor_id = ${d3.id}`)
      const e3 = await emite(d3.id)
      ok(!e3.err && e3.r.status === 'emisa', `r7: doua repere ale aceleiasi comenzi pe aceeasi linie de cerere (scriere directa): emiterea nu refuza (${e3.err || 'ok'})`) }
    // comanda anulata elibereaza linia: o comanda noua pe ea trece
    await db.exec(`UPDATE public.comenzi_furnizor SET status = 'anulata' WHERE id = ${a.r.comanda_id}`)
    const y = await salv(db, ACH, { antet: { ...tel, furnizor_id: 2 }, linii: [L('MAT_DUBLA', 5, 10, { comanda_linie_id: cl })] })
    ok(!y.err && y.r.status === 'emisa', `r5: dupa anularea comenzii care o tinea, linia cererii se poate comanda din nou (${y.err || 'ok'})`) }

  // r6 (review r63 #1541 r5) ------------------------------------------------------------------------------------------------------------------------
  // (1) supracomandare (P1): cerere 10 buc, comanda EMISA legata, primite 4, furnizorul livreaza maximum 8 -> reducerea la 8 PASTREAZA legatura
  //     (ca pe main), fara desprindere; o noua telefonica pe aceeasi linie de cerere = refuz (nu 18 pentru un necesar de 10). Pe ciorna regula ramane.
  { const { cl } = await cerere(db, { den: 'MAT_SUPRA', c: 10 })
    const ant = { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }
    const c = await comandaNoua(db, ACH, ant, [L('MAT_SUPRA', 10, 10, { comanda_linie_id: cl })], { emite: true })
    const rec = await caRol(db, 'authenticated', ACH, `SELECT public.fn_cf_receptie_adauga('${uuid()}', ${c.linii[0].id}, 4, NULL) AS r`)
    const r8 = await salv(db, ACH, { id: c.id, ver: await ver(db, c.id), antet: {}, linii: trimise(await linii(db, c.id), [8]), mod: 'linii' })
    const l8 = (await linii(db, c.id))[0]
    ok(!c.err && !rec.err && !r8.err && l8.cantitate === 8 && l8.comanda_linie_id === cl,
      `r6: comanda emisa, 10 -> 8 dupa 4 primite: trece si legatura ramane (${c.err || rec.err || r8.err || 'legatura ' + l8.comanda_linie_id})`)
    const tel = await salv(db, ACH, { antet: { ...ant, furnizor_id: 2, fara_formular: true }, linii: [L('MAT_SUPRA', 10, 10, { comanda_linie_id: cl })] })
    ok(refuz(tel, 'CF_LEGATURA_REPARTIZATA'), `r6: dupa reducere, o noua telefonica pe aceeasi linie de cerere = CF_LEGATURA_REPARTIZATA (${tel.cod || 'TRECE'})`)
    const fr = await salv(db, ACH, { id: c.id, ver: await ver(db, c.id), antet: {}, linii: trimise(await linii(db, c.id), [7]) })
    ok(!fr.err && (await linii(db, c.id))[0].comanda_linie_id === cl, `r6: si din formular (comanda emisa, 8 -> 7) legatura ramane (${fr.err || 'ok'})`)
    const { cl: cld } = await cerere(db, { den: 'MAT_SUPRA_D', c: 10 })
    const d = await comandaNoua(db, ACH, ant, [L('MAT_SUPRA_D', 10, 1, { comanda_linie_id: cld })])
    const pd = await poza(db, d.id)
    const rd = await salv(db, ACH, { id: d.id, ver: d.ver, antet: {}, linii: trimise(d.linii, [8]), mod: 'linii' })
    ok(refuz(rd, 'CF_LEGATURA_CANTITATE') && (await poza(db, d.id)) === pd, `r6: pe ciorna reducerea sub cerere ramane refuzata (${rd.cod || 'TRECE'})`) }
  // (2) comenzi legitime (P1): cererea 10 m; doua comenzi independente cu aceeasi denumire, 10 m si 10 buc, legate AMANDOUA de potrivirea
  //     automata: ambele se emit (r7: emiterea nu mai judeca legaturile existente); legatura NOUA explicita pe linia repartizata ramane
  //     refuzata (r5, mai sus).
  { const { cl } = await cerere(db, { den: 'MAT_UM', c: 10, um: 'm' })
    const ant = { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }
    const m = await comandaNoua(db, ACH, ant, [L('MAT_UM', 10, 1, { um: 'm' })])
    const b = await comandaNoua(db, ACH, ant, [L('MAT_UM', 10, 1)])
    const legM = (await linii(db, m.id))[0]?.comanda_linie_id, legB = (await linii(db, b.id))[0]?.comanda_linie_id
    const emite = async id => salv(db, ACH, { id, ver: await ver(db, id), antet: { pdf_comanda_path: `${id}/comanda.pdf` }, linii: null, mod: 'emite' })
    const eb = await emite(b.id)
    const em = await emite(m.id)
    ok(legM === cl && legB === cl && !eb.err && eb.r.status === 'emisa' && !em.err && em.r.status === 'emisa',
      `r6: 10 m si 10 buc legate automat de aceeasi cerere (10 m): ambele se emit (${legM}/${legB}; ${eb.err || 'ok'} / ${em.err || 'ok'})`) }

  // r7 (review r63 #1541 r6) ------------------------------------------------------------------------------------------------------------------------
  // Formularul deschis pe CIORNA (versiunea v0, starea draft); intre timp B emite si receptioneaza 4 (tranzactii separate: versiunea se misca).
  // A salveaza: cu v0 = CF_EMISA_INTRE_TIMP (nu conflict); dupa reconciliere (versiunea si reperele de acum, ca ecranul dupa conflict) = tot
  // refuz, nimic scris. (a) pretul 100 -> 150 pe marfa receptionata; (b) desprinderea reperului legat + 8 (supracomandare).
  { const ant = { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }
    const emite = async id => salv(db, ACH, { id, ver: await ver(db, id), antet: { pdf_comanda_path: `${id}/comanda.pdf` }, linii: null, mod: 'emite' })
    const primeste4 = lid => caRol(db, 'authenticated', ACH, `SELECT public.fn_cf_receptie_adauga('${uuid()}', ${lid}, 4, NULL) AS r`)
    const pret150 = rows => trimise(rows, [], () => ({ pret_unitar: 150 }))
    // (a)
    const a = await comandaNoua(db, ACH, RON, [L('MAT_R7_PRET', 10, 100)])
    const fara = await salv(db, ACH, { id: a.id, ver: a.ver, antet: { _fara_status: true }, linii: pret150(a.linii) })
    ok(refuz(fara, 'CF_STATUS_CITIT_LIPSA', 'P0001'), `r7: formularul fara starea citita = CF_STATUS_CITIT_LIPSA (${fara.cod || 'TRECE'})`)
    const ea = await emite(a.id), ra = await primeste4(a.linii[0].id)
    const pa = await poza(db, a.id), va = await ver(db, a.id)
    const x1 = await salv(db, ACH, { id: a.id, ver: a.ver, antet: { status_citit: 'draft' }, linii: pret150(a.linii) })
    const x2 = await salv(db, ACH, { id: a.id, ver: va, antet: { status_citit: 'draft' }, linii: pret150(await linii(db, a.id)) })
    ok(!ea.err && !ra.err && va !== a.ver && refuz(x1, 'CF_EMISA_INTRE_TIMP', 'P0001') && refuz(x2, 'CF_EMISA_INTRE_TIMP', 'P0001')
       && (await poza(db, a.id)) === pa && (await linii(db, a.id))[0].pret_unitar === 100,
      `r7: ciorna emisa + receptionata intre timp: pretul 150 din formularul vechi = CF_EMISA_INTRE_TIMP cu versiunea veche si dupa reluare, pretul ramane 100 (${x1.cod || 'TRECE'} / ${x2.cod || 'TRECE'})`)
    // (b)
    const { cl } = await cerere(db, { den: 'MAT_R7_LEG', c: 10 })
    const b = await comandaNoua(db, ACH, ant, [L('MAT_R7_LEG', 10, 10, { comanda_linie_id: cl })])
    const desp = rows => trimise(rows, [8], () => ({ desprinde: true }))
    const eb = await emite(b.id), rb = await primeste4(b.linii[0].id)
    const pb = await poza(db, b.id)
    const y1 = await salv(db, ACH, { id: b.id, ver: b.ver, antet: { status_citit: 'draft' }, linii: desp(b.linii) })
    const y2 = await salv(db, ACH, { id: b.id, ver: await ver(db, b.id), antet: { status_citit: 'draft' }, linii: desp(await linii(db, b.id)) })
    const lb = (await linii(db, b.id))[0]
    ok(!eb.err && !rb.err && refuz(y1, 'CF_EMISA_INTRE_TIMP') && refuz(y2, 'CF_EMISA_INTRE_TIMP') && (await poza(db, b.id)) === pb && lb.comanda_linie_id === cl && lb.cantitate === 10,
      `r7: desprinderea + 8 din formularul ciornei, pe comanda emisa intre timp = CF_EMISA_INTRE_TIMP (si dupa reluare), legatura si 10 pastrate (${y1.cod || 'TRECE'} / ${y2.cod || 'TRECE'})`)
    // control: ciorna ramasa ciorna, schimbata de altcineva = conflictul obisnuit; reluarea pe versiunea noua trece (regula nu blocheaza ciorna)
    const c = await comandaNoua(db, ACH, RON, [L('MAT_R7_CTL', 1, 1)])
    const altul = await salv(db, ACH, { id: c.id, ver: c.ver, antet: { observatii: 'B' }, linii: trimise(c.linii) })
    const z1 = await salv(db, ACH, { id: c.id, ver: c.ver, antet: { status_citit: 'draft' }, linii: trimise(c.linii, [2]) })
    const z2 = await salv(db, ACH, { id: c.id, ver: z1.r?.versiune ?? null, antet: { status_citit: 'draft' }, linii: trimise(await linii(db, c.id), [2]) })
    ok(!altul.err && !z1.err && z1.r.conflict === true && z1.r.status === 'draft' && !z2.err && z2.r.ok === true && (await cant(db, c.id)) === '2',
      `r7: pe ciorna ramasa ciorna conflictul ramane cel obisnuit, iar reluarea pe versiunea noua trece (${altul.err || z1.err || z2.err || 'ok'})`)
    const w = await salv(db, ACH, { antet: { ...RON, status_citit: 'draft' }, linii: [L('MAT_R7_W', 1, 1)] })
    ok(refuz(w, 'CF_ANTET_INVALID'), `r7: la creare starea citita = CF_ANTET_INVALID (${w.cod || 'TRECE'})`) }
}

// =============================================================================================================================================
if (ruleaza('t3')) {
  console.log('t3 revenirea: starea exacta de dinainte; refuzuri la deriva; ordinea fata de 20270325a / 20270325b')
  const db = await bazaAzi()
  const s0 = await stare(db)
  ok((await aplica(db)).ok, 'aplicare')
  const rv = await revino(db)
  ok(rv.ok, `revenire (${rv.err || 'ok'})`)
  const s1 = await stare(db)
  ok(egal(s1, s0), `dupa revenire: functiile (oid / corp / drepturi / comentarii), coloanele, constrangerile, trigger-ele, politicile, datele = exact ca inainte (difera: ${difera(s0, s1)})`)
  ok((await functie(db, SIG_SALVEAZA)) === null && (await functie(db, SIG_PRAG)).m === MD5_PRAG_AZI && (await checkJurnal(db)) === CHECK_RPC_AZI, 'functia a plecat, pragul = corpul 20270325a, CHECK-ul = textul 20270110a')
  ok(!(await revino(db)).ok, 'a doua revenire = refuz')
  ok((await aplica(db)).ok, 'reaplicare dupa revenire')
  // cu jurnal folosit: functia pleaca, CHECK-ul ramane extins (randurile sunt istoric), NOTICE
  { const d = await bazaAzi(); await aplica(d)
    const c = await comandaNoua(d, ACH, RON, [L('MAT_J', 1, 1)]); ok(!c.err, 'o salvare prin functie (rand in jurnal)')
    const r = await revino(d)
    ok(r.ok && (await functie(d, SIG_SALVEAZA)) === null && (await checkJurnal(d)) === CHECK_RPC_NOU && (await d.query("SELECT count(*)::int AS c FROM public.comenzi_furnizor_intentii WHERE rpc = 'fn_cf_salveaza'")).rows[0].c === 1,
      `revenirea cu jurnal folosit: functia pleaca, CHECK-ul ramane extins, randurile raman (${r.err || 'ok'})`)
    // r2 (jak r1 P2): ciclul revenire -> reaplicare merge si cu jurnalul folosit; istoricul ramane, aceeasi cheie = acelasi rezultat jurnalizat
    const ra = await aplica(d)
    const cheieVeche = (await d.query("SELECT cheie::text AS k FROM public.comenzi_furnizor_intentii WHERE rpc = 'fn_cf_salveaza'")).rows[0]?.k
    ok(ra.ok && (await checkJurnal(d)) === CHECK_RPC_NOU && (await functie(d, SIG_SALVEAZA)) !== null
      && (await d.query("SELECT count(*)::int AS c FROM public.comenzi_furnizor_intentii WHERE rpc = 'fn_cf_salveaza'")).rows[0].c === 1,
      `reaplicarea dupa revenirea cu jurnal folosit trece; CHECK-ul extins, istoricul pastrat (${ra.err || 'ok'})`)
    const rr = await salv(d, ACH, { cheie: cheieVeche, antet: RON, linii: [L('MAT_J', 1, 1)] })
    ok(!rr.err && rr.r.reluat === true && rr.r.comanda_id === c.id, `dupa reaplicare, cheia veche intoarce rezultatul jurnalizat, fara a doua comanda (${rr.err || 'reluat ' + rr.r.reluat})`)
    const rv2 = await revino(d)
    ok(rv2.ok && (await functie(d, SIG_SALVEAZA)) === null, `a doua revenire (tot cu jurnal) trece (${rv2.err || 'ok'})`)
    // CHECK-ul jurnalului altfel decat cele doua forme cunoscute = refuz la aplicare
    { const e = await bazaAzi(); await e.exec("ALTER TABLE public.comenzi_furnizor_intentii DROP CONSTRAINT comenzi_furnizor_intentii_rpc_check; ALTER TABLE public.comenzi_furnizor_intentii ADD CONSTRAINT comenzi_furnizor_intentii_rpc_check CHECK (rpc IS NOT NULL)")
      const s = await stare(e); const x = await aplica(e)
      ok(!x.ok && /jurnalul intentiilor/.test(x.err || '') && egal(await stare(e), s), `CHECK-ul jurnalului necunoscut = aplicarea refuza, nimic schimbat (${scurt(x.err, 70)})`) } }
  // deriva: revenirea refuza daca obiectele nu sunt exact cele livrate
  for (const [nume, sql, re] of [
    ['fn_cf_salveaza STRICT', `ALTER FUNCTION ${SIG_SALVEAZA} STRICT`, /fn_cf_salveaza nu e cea livrata/],
    ['fn_cf_salveaza cu drept pentru service_role', `GRANT EXECUTE ON FUNCTION ${SIG_SALVEAZA} TO service_role`, /fn_cf_salveaza nu e cea livrata/],
    ['fn_cf_salveaza cu dependenti (o vedere)', `CREATE VIEW public.proba_v AS SELECT public.fn_cf_salveaza(NULL, NULL, NULL, NULL, NULL, 'salveaza') AS r`, /fn_cf_salveaza nu e cea livrata .* sau are dependenti/],
    ['pragul cu alt corp', `CREATE OR REPLACE FUNCTION public.fn_cfl_prag_aprobare() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$${corpDinText(MIG, ANTET_PRAG_OR).replace('RETURN NULL;\nEND ', 'RETURN NULL; END ')}$f$`, /fn_cfl_prag_aprobare nu e cea livrata/],
    ['trigger-ul pragului dezactivat', 'ALTER TABLE public.comenzi_furnizor_linii DISABLE TRIGGER trg_cfl_prag_aprobare', /fn_cfl_prag_aprobare nu e cea livrata/],
    ['CHECK-ul jurnalului schimbat', "ALTER TABLE public.comenzi_furnizor_intentii DROP CONSTRAINT comenzi_furnizor_intentii_rpc_check; ALTER TABLE public.comenzi_furnizor_intentii ADD CONSTRAINT comenzi_furnizor_intentii_rpc_check CHECK (rpc IS NOT NULL)", /CHECK-ul jurnalului intentiilor nu e cel livrat/],
  ]) {
    const d = await bazaAzi(); await aplica(d); await d.exec(sql); const s = await stare(d); const r = await revino(d)
    ok(!r.ok && re.test(r.err) && egal(await stare(d), s), `deriva (${nume}) = revenirea refuza, nimic schimbat (${scurt(r.err, 80)})`)
  }
  // ordinea: revenirea 20270325a REFUZA cat timp 20270326a e aplicata (corpul pragului difera); 326a -> 325b -> 325a trece, apoi reaplicarea in ordine
  { const d = await bazaAzi(); await aplica(d); const s = await stare(d)
    const r325 = await runner(d, NUME_325A + '_ROLLBACK', REV_325A)
    ok(!r325.ok && egal(await stare(d), s), `revenirea 20270325a cu 20270326a aplicata = refuz, nimic schimbat (${scurt(r325.err, 90)})`)
    const a = await revino(d), b = await runner(d, NUME_325B + '_ROLLBACK', REV_325B), c = await runner(d, NUME_325A + '_ROLLBACK', REV_325A)
    ok(a.ok && b.ok && c.ok, `revenirile in ordine 326a, 325b, 325a trec (${a.err || b.err || c.err || 'ok'})`)
    ok((await runner(d, NUME_325A, MIG_325A)).ok && (await runner(d, NUME_325B, MIG_325B)).ok && (await aplica(d)).ok, 'reaplicarea in ordine (325a, 325b, 326a) trece') }
}

// =============================================================================================================================================
if (ruleaza('t4')) {
  console.log('t4 mutanti ai corpurilor livrate (reamprentati): prinsi comportamental')
  // r2: ordinea veche a scrierilor (INSERT-ul reperelor noi inaintea antetului), optional fara plasa legaturilor de dupa INSERT
  const BLOC_INS = felie(MIG_LOCAL, '  IF jsonb_array_length(v_ins) > 0 THEN\n    INSERT INTO public.comenzi_furnizor_linii', '  -- legaturile scrise (inclusiv')
  const PLASA = felie(MIG_LOCAL, '  -- legaturile scrise (inclusiv', '  -- ce a ramas in baza = exact totalul judecat')
  const ordineVeche = (t, faraPlasa = false) => {
    let x = t.split(BLOC_INS); if (x.length !== 2) throw new Error('blocul INSERT nu apare exact o data'); x = x.join('')
    const ancora = '  IF NOT v_creare THEN\n    -- antetul: MEREU scris'
    if (x.split(ancora).length !== 2) throw new Error('ancora antetului nu apare exact o data')
    x = x.replace(ancora, () => BLOC_INS + ancora)
    if (faraPlasa) { if (x.split(PLASA).length !== 2) throw new Error('plasa nu apare exact o data'); x = x.replace(PLASA, '') }
    return reamprenteaza(x)
  }
  // comanda fara legaturi mutata de pe proiectul 1 pe 2 + reper nou potrivit cu cererea proiectului 1: corect = salvata, reperul nelegat
  const mutareProiect = async d => {
    await cerere(d, { den: 'MAT_MUT', c: 4 })
    const c = await comandaNoua(d, ACH, { ...RON, proiect_id: PROIECT }, [L('MAT_FARA', 1, 1)])
    const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: { proiect_id: PROIECT2 }, linii: [...trimise(c.linii), L('MAT_MUT', 4, 1)] })
    if (e.err) return null
    const leg = (await linii(d, c.id))[1]?.comanda_linie_id
    return leg === null ? 'salvata pe proiectul 2, reperul nou nelegat' : null
  }
  // fiecare: [nume, textul mutat, verificare(db) -> comportamentul corect gasit (text) sau null; mutantul e prins cand pe el da null]
  const MUTANTI = [
    ['pragul nu se mai judeca in functie', mutant('      IF round(v_lei_total, 2) >= 2500 AND NOT v_aprobata THEN\n', '      IF false THEN\n'),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 26, 100)]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: { pdf_comanda_path: `${c.id}/c.pdf` }, mod: 'emite' }); return refuz(e, 'CF_PRAG_APROBARE') && /la \/ peste pragul/.test(e.err) ? 'emiterea la 2600 refuzata de functie' : null }],
    ['pragul fara rotunjire la bani', mutant('      IF round(v_lei_total, 2) >= 2500 AND NOT v_aprobata THEN\n', '      IF v_lei_total >= 2500 AND NOT v_aprobata THEN\n'),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 6, 116.666), L('N', 18, 100)]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: { pdf_comanda_path: `${c.id}/c.pdf` }, mod: 'emite' }); return refuz(e, 'CF_PRAG_APROBARE') ? '2499.996 refuzat (rotunjit 2500)' : null }],
    ['pragul cu > in loc de >=', mutant('      IF round(v_lei_total, 2) >= 2500 AND NOT v_aprobata THEN\n', '      IF round(v_lei_total, 2) > 2500 AND NOT v_aprobata THEN\n'),
      async d => { const c = await comandaNoua(d, ACH, { livrare_tip: 'sediu', moneda: 'EUR', curs_ron: 5 }, [L('M', 15, 32.80), L('N', 1, 8)]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: { pdf_comanda_path: `${c.id}/c.pdf` }, mod: 'emite' }); return refuz(e, 'CF_PRAG_APROBARE') && /la \/ peste pragul/.test(e.err) ? 'exact 2500 refuzat de functie' : null }],
    ['versiunea antetului ignorata', mutant('  v_conflict := v_cf.updated_at IS DISTINCT FROM p_versiune;\n', '  v_conflict := false;\n'),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 1, 1)]); await d.exec(`UPDATE public.comenzi_furnizor SET observatii = 'x' WHERE id = ${c.id}`); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: trimise(c.linii, [2]) }); return !e.err && e.r.conflict === true ? 'versiunea veche = conflict' : null }],
    ['multimea reperelor neverificata (reper lipsa din lista)', mutant('    IF NOT (v_ids_azi <@ v_ids_trimise) THEN v_conflict := true; END IF;\n', ''),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 1, 1), L('N', 1, 1)]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: trimise(c.linii).slice(0, 1) }); return !e.err && e.r.conflict === true ? 'reperul lipsa = conflict' : null }],
    ['valorile citite pe reper neverificate', mutant("        IF (v_citit ->> 'denumire') IS DISTINCT FROM v_l.denumire OR (v_citit ->> 'um') IS DISTINCT FROM v_l.um\n", "        IF false OR (v_citit ->> 'um') IS DISTINCT FROM v_l.um\n").replace(/(.)/, '$1'),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 1, 1)]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: trimise(c.linii, [], l => ({ citit: { ...citit(l), denumire: 'ALT' } })) }); return !e.err && e.r.conflict === true ? 'citit diferit = conflict' : null }],
    ['cantitatea sub cerere pe reper legat permisa', mutant("    IF (v_cl.nou OR (v_cl.scade AND v_cf.status = 'draft')) AND v_cl.cant < v_cl.cl_cant THEN\n", '    IF false THEN\n'),
      async d => { const { cl } = await cerere(d, { den: 'MAT_LEG' }); const c = await comandaNoua(d, ACH, { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, [L('MAT_LEG', 10, 1, { comanda_linie_id: cl })]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: trimise(c.linii, [5]) }); return refuz(e, 'CF_LEGATURA_CANTITATE') ? 'CF_LEGATURA_CANTITATE' : null }],
    // r6: pe comanda emisa reducerea sub cerere pastreaza legatura (forma 144658af o refuza)
    ['r6: reducerea pe comanda emisa refuzata (regula ciornei peste tot)', mutant("    IF (v_cl.nou OR (v_cl.scade AND v_cf.status = 'draft')) AND v_cl.cant < v_cl.cl_cant THEN\n", '    IF (v_cl.nou OR v_cl.scade) AND v_cl.cant < v_cl.cl_cant THEN\n'),
      async d => { const { cl } = await cerere(d, { den: 'MAT_LEG' }); const c = await comandaNoua(d, ACH, { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, [L('MAT_LEG', 10, 1, { comanda_linie_id: cl })], { emite: true }); const e = await salv(d, ACH, { id: c.id, ver: await ver(d, c.id), antet: {}, linii: trimise(await linii(d, c.id), [8]), mod: 'linii' }); return !e.err && (await linii(d, c.id))[0].comanda_linie_id === cl ? 'emisa 10 -> 8, legatura pastrata' : null }],
    // r7: formularul deschis pe ciorna nu mai scrie peste comanda emisa intre timp (forma a4191944: dupa conflict, reluarea pe versiunea noua trecea)
    ['r7: starea citita ignorata', mutant("    IF v_mod = 'salveaza' AND (v_antet ->> 'status_citit') IS DISTINCT FROM v_cf.status THEN\n", '    IF false THEN\n'),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 10, 100)], { emite: true }); const e = await salv(d, ACH, { id: c.id, ver: await ver(d, c.id), antet: { status_citit: 'draft' }, linii: trimise(await linii(d, c.id), [], () => ({ pret_unitar: 150 })) }); return refuz(e, 'CF_EMISA_INTRE_TIMP') ? 'ciorna emisa intre timp = refuz si pe versiunea noua' : null }],
    ['r7: starea citita neobligatorie', mutant("  IF v_mod = 'salveaza' AND NOT v_creare AND jsonb_typeof(v_antet -> 'status_citit') IS DISTINCT FROM 'string' THEN\n", '  IF false THEN\n'),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 1, 1)]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: { _fara_status: true }, linii: trimise(c.linii, [2]) }); return refuz(e, 'CF_STATUS_CITIT_LIPSA') ? 'fara starea citita = refuz' : null }],
    ['desprinderea nu mai e explicita (legatura schimbata direct)', mutant("        IF v_leg IS NOT NULL AND v_leg_noua IS DISTINCT FROM v_leg THEN\n          RAISE EXCEPTION 'CF_LEGATURA_DESPRINDERE", "        IF false THEN\n          RAISE EXCEPTION 'CF_LEGATURA_DESPRINDERE"),
      async d => { const { cl } = await cerere(d, { den: 'MAT_LEG' }); const c = await comandaNoua(d, ACH, { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, [L('MAT_LEG', 10, 1, { comanda_linie_id: cl })]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: trimise(c.linii, [], () => ({ comanda_linie_id: null })) }); return refuz(e, 'CF_LEGATURA_DESPRINDERE') ? 'CF_LEGATURA_DESPRINDERE' : null }],
    ['bifa desprinde ignorata (reperul ramane legat)', mutant('      IF v_desprinde THEN\n        v_leg_noua := NULL;\n', '      IF false THEN\n        v_leg_noua := NULL;\n'),
      async d => { const { cl } = await cerere(d, { den: 'MAT_LEG' }); const c = await comandaNoua(d, ACH, { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, [L('MAT_LEG', 10, 1, { comanda_linie_id: cl })]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: trimise(c.linii, [5], () => ({ desprinde: true })) }); return !e.err && (await linii(d, c.id))[0].comanda_linie_id === null ? 'desprins (legatura NULL)' : null }],
    ['mutarea pe alt proiect cu repere legate permisa', mutant("      RAISE EXCEPTION 'CF_LEGATURA_PROIECT: comanda are repere legate", "      RAISE NOTICE 'CF_LEGATURA_PROIECT: comanda are repere legate"),
      async d => { const { cl } = await cerere(d, { den: 'MAT_LEG' }); const c = await comandaNoua(d, ACH, { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, [L('MAT_LEG', 10, 1, { comanda_linie_id: cl })]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: { proiect_id: PROIECT2 }, linii: trimise(c.linii) }); return refuz(e, 'CF_LEGATURA_PROIECT') ? 'CF_LEGATURA_PROIECT' : null }],
    ['telefonica -> formala nu mai e judecata', mutant('  v_formalizare := NOT v_creare AND coalesce(v_cf.fara_formular, false) AND NOT coalesce(v_n.fara_formular, false);\n', '  v_formalizare := false;\n'),
      async d => { const t = await salv(d, ACH, { antet: { ...RON, fara_formular: true }, linii: [L('M', 30, 100)] }); const e = await salv(d, ACH, { id: t.r.comanda_id, ver: await ver(d, t.r.comanda_id), antet: { fara_formular: false }, linii: trimise(await linii(d, t.r.comanda_id)) }); return refuz(e, 'CF_PRAG_APROBARE') && /la \/ peste pragul/.test(e.err) ? 'CF_PRAG_APROBARE la formalizare, din functie' : null }],
    ['dreptul pe modul neverificat', mutant("  IF NOT v_drept AND v_mod <> 'emite_aprobare' THEN\n", '  IF false THEN\n'),
      // r2: dreptul e reverificat si la inchiderea intentiei (20270110a); fara verificarea din functie, viewer-ul cu versiunea veche primeste
      // raspunsul de conflict (starea comenzii) in loc de 42501
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 1, 1)]); await d.exec(`UPDATE public.comenzi_furnizor SET observatii = 'x' WHERE id = ${c.id}`)
        const e = await salv(d, VIEW, { id: c.id, ver: c.ver, antet: {}, linii: trimise(c.linii) }); return refuz(e, 'CF_DREPT', '42501') ? 'viewer 42501 inaintea raspunsului de conflict' : null }],
    ['identitatea emitentului din incarcatura (emisa_de permis in antet)', mutant("    ELSE ARRAY['data_emitere', 'pdf_comanda_path'] END;\n", "    ELSE ARRAY['data_emitere', 'pdf_comanda_path', 'emisa_de'] END;\n"),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 1, 1)]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: { pdf_comanda_path: `${c.id}/c.pdf`, emisa_de: OWN }, mod: 'emite' }); return refuz(e, 'CF_ANTET_INVALID') ? 'CF_ANTET_INVALID' : null }],
    ['statusul neverificat la emitere (emisa se re-emite)', mutant("      IF v_cf.status NOT IN ('draft', 'in_aprobare') OR (v_mod = 'emite_aprobare' AND v_cf.status <> 'in_aprobare') THEN\n", '      IF false THEN\n'),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 1, 1)], { emite: true }); const e = await salv(d, ACH, { id: c.id, ver: await ver(d, c.id), antet: { pdf_comanda_path: `${c.id}/c.pdf` }, mod: 'emite' }); return refuz(e, 'CF_COMANDA_INVALIDA') ? 'CF_COMANDA_INVALIDA' : null }],
    ['PDF-ul altei comenzi acceptat', mutant("    IF v_n.pdf_comanda_path IS NULL OR v_n.pdf_comanda_path NOT LIKE v_cf.id::text || '/%' OR position('..' IN v_n.pdf_comanda_path) > 0 THEN\n", '    IF v_n.pdf_comanda_path IS NULL THEN\n'),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 1, 1)]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: { pdf_comanda_path: '777/c.pdf' }, mod: 'emite' }); return refuz(e, 'CF_PDF_INVALID') ? 'CF_PDF_INVALID' : null }],
    ['reperul receptionat se sterge', mutant("          IF v_dovada THEN RAISE EXCEPTION 'CF_LINIE_RECEPTIONATA", "          IF false THEN RAISE EXCEPTION 'CF_LINIE_RECEPTIONATA"),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 5, 10), L('N', 5, 10)], { emite: true }); await caRol(d, 'authenticated', ACH, `SELECT public.fn_cf_receptie_adauga('${uuid()}', ${c.linii[0].id}, 2, NULL)`); const e = await salv(d, ACH, { id: c.id, ver: await ver(d, c.id), antet: {}, linii: trimise(await linii(d, c.id), [], (l, i) => i === 0 ? { sterge: true } : {}), mod: 'linii' }); return refuz(e, 'CF_LINIE_RECEPTIONATA') && /are receptie sau intrare in stoc/.test(e.err) ? 'CF_LINIE_RECEPTIONATA din functie (nu din trigger-ul de plasa)' : null }],
    ['repere noi in modul linii', mutant("      IF v_lid IS NULL AND v_mod = 'linii' THEN RAISE EXCEPTION", '      IF false THEN RAISE EXCEPTION'),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 1, 1)]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: [...trimise(c.linii), L('N', 1, 1)], mod: 'linii' }); return refuz(e, 'CF_LINII_INVALIDE') ? 'CF_LINII_INVALIDE' : null }],
    ['comanda noua se naste emisa si cu formular', mutant('  IF v_creare AND coalesce(v_n.fara_formular, false) THEN\n', '  IF v_creare THEN\n'),
      async d => { const c = await salv(d, ACH, { antet: RON, linii: [L('M', 1, 1)] }); return !c.err && c.r.status === 'draft' ? 'draft' : null }],
    ['cresterea pe comanda emisa nu se judeca', mutant('    IF v_emitere OR v_formalizare OR v_crestere THEN\n', '    IF v_emitere OR v_formalizare THEN\n'),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 8, 100), L('N', 8, 100), L('O', 8, 100)], { emite: true }); const e = await salv(d, ACH, { id: c.id, ver: await ver(d, c.id), antet: {}, linii: trimise(c.linii, [7, 11, 8]), mod: 'linii' }); return refuz(e, 'CF_PRAG_APROBARE') ? 'CF_PRAG_APROBARE 2600' : null }],
    ['plasa pe linii nu mai iese pe calea functiei (ancora scoasa)', mutant('    RETURN NULL;\n  END IF;\n  -- cat adauga ACEST rand', '    NULL;\n  END IF;\n  -- cat adauga ACEST rand'),
      async d => { const w = await comandaNoua(d, ACH, { livrare_tip: 'sediu', moneda: 'EUR', curs_ron: 5 }, [L('M', 4, 100)], { emite: true }); const e = await salv(d, ACH, { id: w.id, ver: w.ver, antet: { curs_ron: 4.9 }, linii: trimise(w.linii, [5]) }); return !e.err && e.r.total_lei === 2450 ? 'curs 4.9 + 5 buc = 2450 trece' : null }],
    ['ancora fara capatul de sus (orice apelant al functiei)', mutant(" line [0-9]+ at SQL statement$')) IS TRUE THEN\n", " line [0-9]+ at SQL statement')) IS TRUE THEN\n"),
      async d => { await d.exec(`CREATE FUNCTION public.proba_wrap(p_id bigint, p_ver timestamptz, p_antet jsonb, p_linii jsonb) RETURNS jsonb LANGUAGE plpgsql AS $w$ BEGIN RETURN public.fn_cf_salveaza(gen_random_uuid(), p_id, p_ver, p_antet, p_linii, 'salveaza'); END $w$`)
        const w = await comandaNoua(d, ACH, { livrare_tip: 'sediu', moneda: 'EUR', curs_ron: 5 }, [L('M', 4, 100)], { emite: true })
        const e = await caRol(d, 'authenticated', ACH, `SELECT public.proba_wrap(${w.id}, '${w.ver}'::timestamptz, '{"curs_ron": 4.9, "status_citit": "emisa"}'::jsonb, ${J(trimise(w.linii, [5]))}) AS r`)
        return !!e.err && /prin repere/.test(e.err) ? 'printr-o functie intermediara plasa a judecat' : null }],
    // r2 (jak r1): ordinea scrierilor (reperele noi dupa antet), plasa legaturilor pe proiectul final, lista obligatorie, antetul in conflict
    ['reperele noi inaintea antetului (ordinea veche); plasa legaturilor ramane', ordineVeche(MIG_LOCAL), mutareProiect],
    ['ordinea veche si fara plasa legaturilor', ordineVeche(MIG_LOCAL, true), mutareProiect],
    ['formularul fara lista reperelor acceptat', mutant("  IF v_mod = 'salveaza' AND p_linii IS NULL THEN\n", '  IF false THEN\n'),
      async d => { const c = await comandaNoua(d, ACH, { ...RON, proiect_id: PROIECT }, [L('M', 1, 1)]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: { proiect_id: PROIECT2 }, linii: null })
        return refuz(e, 'CF_LINII_INVALIDE') ? 'p_linii NULL = CF_LINII_INVALIDE' : null }],
    ['conflictul fara antetul curent', mutant("'versiune', v_cf.updated_at, 'antet', to_jsonb(v_cf), 'linii', v_linii_rez", "'versiune', v_cf.updated_at, 'linii', v_linii_rez"),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 1, 1)]); await d.exec(`UPDATE public.comenzi_furnizor SET observatii = 'coleg' WHERE id = ${c.id}`)
        const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: { observatii: 'eu' }, linii: trimise(c.linii) })
        return !e.err && e.r.conflict === true && e.r.antet?.observatii === 'coleg' ? 'conflictul aduce antetul colegului' : null }],
    // r4 (review r63 #1541)
    ['golirea comenzii fara confirmare', mutant("     AND NOT (v_mod = 'linii' AND coalesce(v_antet -> 'goleste_confirmat' = 'true'::jsonb, false)) THEN\n", '     AND false THEN\n'),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 1, 1), L('N', 1, 1)]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: trimise(c.linii, [], () => ({ sterge: true })), mod: 'linii' })
        return refuz(e, 'CF_FARA_LINII') && (await linii(d, c.id)).length === 2 ? 'golirea fara confirmare = CF_FARA_LINII' : null }],
    // r4: confirmarea ca logica cu trei valori (fara coalesce, cheia lipsa = NULL = refuzul nu se mai da in modul linii; bug prins aici in r4)
    ['confirmarea golirii fara coalesce (NULL)', mutant("     AND NOT (v_mod = 'linii' AND coalesce(v_antet -> 'goleste_confirmat' = 'true'::jsonb, false)) THEN\n", "     AND NOT (v_mod = 'linii' AND v_antet -> 'goleste_confirmat' = 'true'::jsonb) THEN\n"),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 1, 1), L('N', 1, 1)]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: trimise(c.linii, [], () => ({ sterge: true })), mod: 'linii' })
        return refuz(e, 'CF_FARA_LINII') && (await linii(d, c.id)).length === 2 ? 'linii fara cheie = CF_FARA_LINII' : null }],
    ['randul aprobatorului neverificat (emite_aprobare)', mutant("      v_aprobator := EXISTS (SELECT 1 FROM public.comenzi_furnizor_aprobari a WHERE a.comanda_furnizor_id = v_cf.id AND a.profile_id = v_uid AND a.status = 'aprobat');\n", '      v_aprobator := true;\n'),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 26, 100)]); await d.exec(`UPDATE public.comenzi_furnizor SET status = 'in_aprobare' WHERE id = ${c.id}; INSERT INTO public.comenzi_furnizor_aprobari (comanda_furnizor_id, profile_id, status, decis_la) VALUES (${c.id}, '${OWN}', 'aprobat', now())`)
        const e = await salv(d, VIEW, { id: c.id, ver: await ver(d, c.id), antet: { pdf_comanda_path: '999/c.pdf' }, mod: 'emite_aprobare' }); return refuz(e, 'CF_DREPT', '42501') ? 'fara randul lui = 42501 inaintea PDF-ului' : null }],
    ['emite_aprobare din draft', mutant("      IF v_cf.status NOT IN ('draft', 'in_aprobare') OR (v_mod = 'emite_aprobare' AND v_cf.status <> 'in_aprobare') THEN\n", "      IF v_cf.status NOT IN ('draft', 'in_aprobare') THEN\n"),
      async d => { const c = await comandaNoua(d, ACH, RON, [L('M', 1, 1)]); const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: { pdf_comanda_path: `${c.id}/c.pdf` }, mod: 'emite_aprobare' }); return refuz(e, 'CF_COMANDA_INVALIDA') ? 'CF_COMANDA_INVALIDA' : null }],
    ['confirmarea juridica pastrata la schimbarea furnizorului (cu bifa)', mutant('      IF v_creare OR NOT coalesce(v_cf.confirmare_juridica, false) OR v_furnizor_schimbat\n', '      IF v_creare OR NOT coalesce(v_cf.confirmare_juridica, false)\n'),
      async d => { const c = await comandaNoua(d, ACH, { ...RON, furnizor_id: 1, confirmare_juridica: true }, [L('M', 1, 1)]); await d.exec(`UPDATE public.comenzi_furnizor SET confirmare_juridica_de = '${OWN}' WHERE id = ${c.id}`)
        const e = await salv(d, ACH, { id: c.id, ver: await ver(d, c.id), antet: { furnizor_id: 2, confirmare_juridica: true }, linii: trimise(c.linii) }); return !e.err && (await cf(d, c.id)).confirmare_juridica_de === ACH ? 'confirmarea sesiunii' : null }],
    ['reconfirmarea explicita ignorata', mutant("         OR coalesce((v_antet ->> 'confirmare_juridica_reconfirmata')::boolean, false) THEN\n", '         THEN\n'),
      async d => { const c = await comandaNoua(d, ACH, { ...RON, confirmare_juridica: true }, [L('M', 1, 1)]); await d.exec(`UPDATE public.comenzi_furnizor SET confirmare_juridica_de = '${OWN}' WHERE id = ${c.id}`)
        const e = await salv(d, ACH, { id: c.id, ver: await ver(d, c.id), antet: { confirmare_juridica: true, confirmare_juridica_reconfirmata: true }, linii: trimise(c.linii) }); return !e.err && (await cf(d, c.id)).confirmare_juridica_de === ACH ? 'reconfirmarea = sesiunea' : null }],
    ['furnizorul schimbat fara bifa pastreaza confirmarea', mutant('  ELSIF v_furnizor_schimbat THEN\n', '  ELSIF false THEN\n'),
      async d => { const c = await comandaNoua(d, ACH, { ...RON, furnizor_id: 1, confirmare_juridica: true }, [L('M', 1, 1)])
        const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: { furnizor_id: 2 }, linii: trimise(c.linii) }); const h = await cf(d, c.id); return !e.err && h.confirmare_juridica === false && h.confirmare_juridica_de === null ? 'confirmarea cade' : null }],
    ['materialul judecat si cand nu se schimba (termen pe legatura veche)', mutant('    IF (v_cl.nou OR v_cl.schimba_mat)\n', '    IF true\n'),
      async d => { const { cl } = await cerere(d, { den: 'MAT_V' }); const c = await comandaNoua(d, ACH, { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, [L('MAT_V', 10, 1, { comanda_linie_id: cl })]); await d.exec(`UPDATE public.comanda_linii SET um = 'm' WHERE id = ${cl}`)
        const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: trimise(c.linii, [], () => ({ termen_livrare: '2027-02-01' })), mod: 'linii' }); return !e.err && e.r.ok ? 'termenul trece' : null }],
    ['cantitatea judecata si cand creste (legatura veche)', mutant("    IF (v_cl.nou OR (v_cl.scade AND v_cf.status = 'draft')) AND v_cl.cant < v_cl.cl_cant THEN\n", '    IF v_cl.cant < v_cl.cl_cant THEN\n'),
      async d => { const { cl } = await cerere(d, { den: 'MAT_V' }); const c = await comandaNoua(d, ACH, { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, [L('MAT_V', 10, 1, { comanda_linie_id: cl })]); await d.exec(`UPDATE public.comanda_linii SET cantitate = 12 WHERE id = ${cl}`)
        const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: trimise(c.linii, [11]), mod: 'linii' }); return !e.err && e.r.ok ? 'cresterea trece' : null }],
    ['proiectul judecat pe legaturile pastrate', mutant('    IF (v_cl.nou OR v_mutata) AND (v_cl.cl_id IS NULL', '    IF true AND (v_cl.cl_id IS NULL'),
      async d => { const { ci, cl } = await cerere(d, { den: 'MAT_V' }); const c = await comandaNoua(d, ACH, { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, [L('MAT_V', 10, 1, { comanda_linie_id: cl })]); await d.exec(`UPDATE public.comenzi SET proiect_id = ${PROIECT2} WHERE id = ${ci}`)
        const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: trimise(c.linii, [], () => ({ observatii: 'x' })), mod: 'linii' }); return !e.err && e.r.ok ? 'observatiile trec' : null }],
    ['plasa legaturilor judeca si legaturile pastrate', mutant('                                         AND (v_mutata OR NOT (l.id = ANY (v_pastrate_leg)))) THEN\n', '                                         ) THEN\n'),
      async d => { const { ci, cl } = await cerere(d, { den: 'MAT_V' }); const c = await comandaNoua(d, ACH, { ...RON, proiect_id: PROIECT, livrare_tip: 'santier' }, [L('MAT_V', 10, 1, { comanda_linie_id: cl })]); await d.exec(`UPDATE public.comenzi SET proiect_id = ${PROIECT2} WHERE id = ${ci}`)
        const e = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: trimise(c.linii, [], () => ({ observatii: 'x' })), mod: 'linii' }); return !e.err && e.r.ok ? 'observatiile trec' : null }],
  ]
  // r2: verificarea intoarce comportamentul CORECT (text) sau null; pe migrarea livrata trebuie sa-l gaseasca, pe mutant NU (= prins).
  // (pana la r2 bucla aplica migrarea livrata in loc de mutant, deci "prins" era doar verificarea pe original - reparat aici)
  for (const [nume, txt, verif] of MUTANTI) {
    const d0 = await bazaAzi(); const a0 = await aplica(d0); const corect = a0.ok ? await verif(d0) : null
    const d = await bazaAzi(); const a = await aplica(d, txt)
    const peMutant = a.ok ? await verif(d) : 'aplicare refuzata: ' + scurt(a.err, 60)
    ok(corect !== null && a.ok && peMutant === null, `mutant "${nume}": prins (livrata: ${corect}; mutant: ${peMutant === null ? 'comportamentul corect lipseste' : peMutant})`)
  }
}

// =============================================================================================================================================
if (ruleaza('t5')) {
  console.log('t5 proba pe clona (supabase/tests/..._clona.sql) rulata aici + mutantii prinsi de ea')
  const db = await bazaAzi(); ok((await aplica(db)).ok, 'migrarea aplicata')
  const s0 = await stare(db)
  const c = await ruleazaClona(db, CLONA)
  const S = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12', 'S13', 'S14', 'S15', 'S16', 'S17']
  ok(!c.err && c.fin === 'PROBA_20270326a_GATA neacoperite=0' && S.every(s => c.note.some(n => n.startsWith(`OK ${s}:`))) && egal(await stare(db), s0),
    `clona 326a: S1..S17 trec, GATA neacoperite=0, nicio urma (${c.err || c.fin} | ${c.note.filter(n => /^(OK|NEACOPERIT) S/.test(n)).map(n => n.slice(0, 7)).join(' ')})`)
  if (c.err) console.log('      ' + c.note.slice(-3).join(' | '))
  // r5: S12 isi creeaza furnizorii si contul (nu cade pe datele existente cand crearea merge)
  ok(!c.note.some(n => /^S12: (furnizorii|contul) probei nu s-au? putut crea/.test(n)), 'clona 326a r5: S12 si-a creat singura furnizorii si al doilea cont')
  { const d = await bazaAzi(); await aplica(d); await d.exec('DELETE FROM public.executie_proiecte'); const x = await ruleazaClona(d, CLONA)
    ok(!x.err && x.fin === 'PROBA_20270326a_GATA neacoperite=5' && ['S6', 'S13', 'S15', 'S16', 'S17'].every(s => x.note.some(n => n.startsWith(`NEACOPERIT ${s}:`))),
      `clona fara proiecte: S6, S13, S15, S16 si S17 (b) NEACOPERIT declarate, neacoperite=5 (${x.err || x.fin})`) }
  { const d = await bazaAzi(); await aplica(d); await d.exec('UPDATE public.comenzi_furnizor SET furnizor_id = NULL; DELETE FROM public.logistica_furnizori; DELETE FROM public.user_module_access WHERE profile_id <> \'' + OWN + '\'; DELETE FROM public.profiles WHERE id <> \'' + OWN + '\''); const x = await ruleazaClona(d, CLONA)
    ok(!x.err && x.note.some(n => /^OK S12:/.test(n)) && !x.note.some(n => /^NEACOPERIT S12:/.test(n)),
      `r5: clona fara furnizori si cu un singur cont: S12 isi creeaza furnizorii si contul si trece (${x.err || x.fin})`) }
  { const d = await bazaAzi(); await aplica(d)
    await d.exec("UPDATE public.comenzi_furnizor SET furnizor_id = NULL; DELETE FROM public.logistica_furnizori; ALTER TABLE public.logistica_furnizori ADD CONSTRAINT proba_fara_furnizori_noi CHECK (false) NOT VALID")
    const x = await ruleazaClona(d, CLONA)
    ok(!x.err && x.note.some(n => /^S12: furnizorii probei nu s-au putut crea/.test(n)) && x.note.some(n => /^NEACOPERIT S12:/.test(n)) && /neacoperite=[1-9]/.test(x.fin || ''),
      `r5: clona unde furnizorii nu se pot crea si nu exista: S12 spune de ce si e NEACOPERIT (${x.err || x.fin})`) }
  { const d = await bazaAzi(); const x = await ruleazaClona(d, CLONA)
    ok(/nu e aplicata/.test(x.err || ''), `clona fara migrare = oprire cu mesaj clar (${scurt(x.err, 80)})`) }
  { const d = await bazaAzi(); await aplica(d); await d.exec("INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, persoana_contact) VALUES ('REST', 'sediu', 'RON', 'Proba 20270326a')"); const x = await ruleazaClona(d, CLONA)
    ok(/au ramas comenzi de proba/.test(x.err || ''), 'clona cu resturi de la o rulare anterioara = oprire') }
  // mutanti prinsi de proba pe clona (migrarea si clona reamprentate la fel)
  for (const [nume, de, la, re] of [
    ['pragul nu se judeca in functie', '      IF round(v_lei_total, 2) >= 2500 AND NOT v_aprobata THEN\n', '      IF false THEN\n', /^PROBA S2: emiterea comenzii de 2600 lei fara aprobare trebuia CF_PRAG_APROBARE/],
    ['pragul fara rotunjire', '      IF round(v_lei_total, 2) >= 2500 AND NOT v_aprobata THEN\n', '      IF v_lei_total >= 2500 AND NOT v_aprobata THEN\n', /^PROBA S3: 2499.996 lei/],
    ['versiunea ignorata', '  v_conflict := v_cf.updated_at IS DISTINCT FROM p_versiune;\n', '  v_conflict := false;\n', /^PROBA S5: versiunea veche trebuia raspuns conflict/],
    ['cantitatea sub cerere permisa', "    IF (v_cl.nou OR (v_cl.scade AND v_cf.status = 'draft')) AND v_cl.cant < v_cl.cl_cant THEN\n", '    IF false THEN\n', /^PROBA S6: cantitatea sub cea ceruta/],
    // r6
    ['reducerea pe comanda emisa refuzata (forma 144658af)', "    IF (v_cl.nou OR (v_cl.scade AND v_cf.status = 'draft')) AND v_cl.cant < v_cl.cl_cant THEN\n", '    IF (v_cl.nou OR v_cl.scade) AND v_cl.cant < v_cl.cl_cant THEN\n', /^PROBA S16: comanda emisa 10 -> 8/],
    // r7: starea citita la deschiderea formularului
    ['starea citita ignorata (forma a4191944)', "    IF v_mod = 'salveaza' AND (v_antet ->> 'status_citit') IS DISTINCT FROM v_cf.status THEN\n", '    IF false THEN\n', /^PROBA S17: formularul ciornei, cu versiunea veche/],
    ['starea citita neobligatorie', "  IF v_mod = 'salveaza' AND NOT v_creare AND jsonb_typeof(v_antet -> 'status_citit') IS DISTINCT FROM 'string' THEN\n", '  IF false THEN\n', /^PROBA S17: formularul fara starea citita/],
    // r4
    ['golirea fara confirmare', "     AND NOT (v_mod = 'linii' AND coalesce(v_antet -> 'goleste_confirmat' = 'true'::jsonb, false)) THEN\n", '     AND false THEN\n', /^PROBA S10: formularul care ar goli comanda/],
    ['confirmarea golirii fara coalesce (NULL)', "     AND NOT (v_mod = 'linii' AND coalesce(v_antet -> 'goleste_confirmat' = 'true'::jsonb, false)) THEN\n", "     AND NOT (v_mod = 'linii' AND v_antet -> 'goleste_confirmat' = 'true'::jsonb) THEN\n", /^PROBA S10: modul linii fara confirmare/],
    ['aprobatorul nu poate emite (doar dreptul general)', "  IF NOT v_drept AND v_mod <> 'emite_aprobare' THEN\n", '  IF NOT v_drept THEN\n', /^PROBA S11: aprobarea incompleta trebuia/],
    ['reconfirmarea ignorata', "         OR coalesce((v_antet ->> 'confirmare_juridica_reconfirmata')::boolean, false) THEN\n", '         THEN\n', /^PROBA S12: reconfirmarea trebuia/],
    ['termenul pe legatura veche judecat ca o legatura noua', '    IF (v_cl.nou OR v_cl.schimba_mat)\n', '    IF true\n', /^PROBA S13: termenul pe reperul legat/],
    ['formalizarea nejudecata', '  v_formalizare := NOT v_creare AND coalesce(v_cf.fara_formular, false) AND NOT coalesce(v_n.fara_formular, false);\n', '  v_formalizare := false;\n', /^PROBA S8: trecerea telefonica -> formala/],
    // S9 cheama functia direct, la nivelul de sus (nu intr-un DO cu EXCEPTION): refuzul plasei iese ca eroare bruta a probei
    ['ancora scoasa (plasa judeca si pe calea functiei)', '    RETURN NULL;\n  END IF;\n  -- cat adauga ACEST rand', '    NULL;\n  END IF;\n  -- cat adauga ACEST rand', /^CF_PRAG_APROBARE: comanda .* ajunge la 2500 lei prin repere/],
    ['identitatea din incarcatura', "                               'data_livrare_estimata', 'data_emitere', 'status_citit']\n", "                               'data_livrare_estimata', 'data_emitere', 'status_citit', 'emisa_de']\n", /^PROBA S1: identitatea din incarcatura/],
    // r5
    ['reducerea dupa receptie partiala refuzata (forma e620e1f4)', '          IF v_l.cantitate_primita IS NULL THEN\n', '          IF true THEN\n', /^PROBA S14: 10 comandate, 4 primite -> 8 trebuia sa treaca/],
    ['cantitatea sub cea primita permisa', '          IF v_cant < v_minim THEN\n', '          IF false THEN\n', /^PROBA S14: 3 sub cele 4 primite/],
    ['repartizarea altei comenzi nejudecata', "      IF FOUND THEN\n        RAISE EXCEPTION 'CF_LEGATURA_REPARTIZATA: reperul % al cererii interne e deja pe comanda", "      IF false THEN\n        RAISE EXCEPTION 'CF_LEGATURA_REPARTIZATA: reperul % al cererii interne e deja pe comanda", /^PROBA S15: a doua comanda telefonica pe linia repartizata/],
  ]) {
    const tm = mutant(de, la), cm = CLONA.split(MD5_SALVEAZA).join(md5(corpDinText(tm, ANTET_SALVEAZA))).split(MD5_PRAG_NOU).join(md5(corpDinText(tm, ANTET_PRAG_OR)))
    const d = await bazaAzi(); const a = await aplica(d, tm); const x = a.ok ? await ruleazaClona(d, cm) : { err: 'aplicare refuzata: ' + a.err }
    ok(a.ok && !!x.err && re.test(x.err), `clona prinde mutantul "${nume}" (${scurt(x.err, 90)})`)
  }
  // scriptul de concurenta: forma (rulat doar pe clona, de coordonatoare)
  ok(/^#!\/usr\/bin\/env bash/.test(CONC) && /set -euo pipefail/.test(CONC) && /PROBA_326_CLONA_SCRIE/.test(CONC) && /PROBA_CONCURENTA_GATA/.test(CONC) && /55P03/.test(CONC) && /"conflict": true/.test(CONC) && !/\r/.test(CONC),
    'scriptul de concurenta: bash strict, poarta de mediu, asteapta 55P03 (lock_timeout) si conflict, linia finala PROBA_CONCURENTA_GATA, fara CR')
  // r2 (jak r1 P2): SQL-ul reperelor din script (functia bash linii) ruleaza pe PG real si da cantitatile pe pozitie (inainte: functie fereastra
  // in argumentul lui jsonb_agg = eroare); C6 (asteptare -> COMMIT -> conflict) e in script
  { const m = CONC.match(/^linii\(\) \{\n  printf "(.*)" "\$1" "\$CF"\n\}$/m)
    const d = await bazaAzi(); await aplica(d)
    const c = await comandaNoua(d, ACH, RON, [L('C1', 8, 100), L('C2', 8, 100), L('C3', 8, 100)])
    let rez = null, err = null
    if (m) { const sql = m[1].replace('%s', '7, 11, 6').replace('%s', String(c.id)); try { rez = (await d.query(`SELECT ${sql} AS r`)).rows[0].r } catch (e) { err = e.message } }
    const ex = c.linii.map((l, i) => [l.id, [7, 11, 6][i]])
    ok(!!m && !err && Array.isArray(rez) && egal(rez.map(x => [x.id, Number(x.cantitate)]), ex) && rez.every((x, i) => Number(x.citit.cantitate) === 8 && x.citit.denumire === c.linii[i].denumire),
      `scriptul de concurenta: SQL-ul reperelor ruleaza si pune 7/11/6 pe reperele in ordinea id-urilor (${err || (m ? 'ok' : 'functia linii negasita')})`)
    const s = await salv(d, ACH, { id: c.id, ver: c.ver, antet: {}, linii: rez || [], mod: 'linii' })
    ok(!s.err && s.r.ok === true && (await cant(d, c.id)) === '7/11/6', `incarcatura scriptului e acceptata de functie (${s.err || 'ok'})`)
    ok(/^# C6 \(r2, jak r1 P2\)/m.test(CONC) && /asteapta_s_blocata C6 "\$PIDH"\npas_h 20 'COMMIT;'/.test(CONC), 'scriptul de concurenta are C6: S blocata (pg_locks pe pid-ul lui H), apoi COMMIT-ul lui H, apoi conflictul') }
  // r3 (jak r2 P2): C6 - dovada "S nu a scris" se ia in tranzactia lui S, inaintea ROLLBACK-ului; observarea nu depinde de pg_stat_activity;
  // \gset nu mai urmeaza dupa ";" (ar retrimite instructiunea de proba: doua apeluri)
  { const fundal = (CONC.match(/^sesiune_s_fundal\(\) \{\n[\s\S]*?\n\}$/m) || [''])[0]
    const s = (CONC.match(/^sesiune_s\(\) \{\n[\s\S]*?\n\}$/m) || [''])[0]
    const oRollback = fundal.indexOf('ROLLBACK;'), oAmp = fundal.indexOf('%s AS "REZ_A" \\\\gset'), oJur = fundal.indexOf('FROM public.comenzi_furnizor_intentii \\\\gset')
    ok(!!fundal && oAmp > 0 && oJur > oAmp && oRollback > oJur && /\\\\set S_COD :SQLSTATE\\nRESET ROLE;/.test(fundal) && /"\$AMPRENTA"/.test(fundal),
      'C6: amprenta si jurnalul se citesc in tranzactia lui S, dupa apel (SQLSTATE-ul apelului pastrat), inaintea ROLLBACK-ului')
    ok(/\[ "\$S_AMP" = "emisa:RON:C6\//.test(CONC) && /\[ "\$S_JUR" = "\$JURNAL0" \]/.test(CONC), 'C6: amprenta din tranzactia lui S = cea lasata de H, jurnalul neschimbat')
    ok(!/pg_stat_activity/.test(CONC.replace(/^#.*$/gm, '')) && /pg_blocking_pids\(w\.pid\)/.test(CONC), 'C6: observarea prin pg_locks / pg_blocking_pids, nu prin pg_stat_activity')
    ok(!!s && !/\\n\\\\gset/.test(s + fundal) && /%s \\\\gset/.test(s) && /^stmt_s\(\) \{ local q=\$\{1\/ AS r;\/ AS \\"REZ_R\\";\}; printf '%s' "\$\{q%;\}"; \}$/m.test(CONC),
      'S: instructiunea de proba pleaca fara ";" cu \\gset pe aceeasi linie (o singura trimitere)')
    // SQL-ul observatorului ruleaza pe PG real: fara nicio sesiune blocata, iese cu exceptia lui (bucla scurtata la 2 sondaje)
    const d = await bazaAzi(); await aplica(d)
    const c = await comandaNoua(d, ACH, RON, [L('C1', 8, 100)])
    const m2 = CONC.match(/-c "(DO 'BEGIN FOR i IN 1\.\.300 LOOP[^"]*)"/)
    let e2 = null
    if (m2) { try { await d.exec(m2[1].replace('1..300', '1..2').replace('$2', '-1')) } catch (e) { e2 = e.message } }
    ok(!!m2 && /S nu asteapta/.test(e2 || ''), `observatorul C6 ruleaza (pg_locks + pg_blocking_pids) si refuza cand nimeni nu asteapta (${e2 || (m2 ? 'fara eroare' : 'negasit')})`)
    // amprenta + jurnalul din tranzactia lui S ruleaza (forma lor SQL)
    const amp = (CONC.match(/^AMPRENTA="([\s\S]*?)"$/m) || [])[1]
    let e3 = null, r3 = null
    if (amp) { try { r3 = (await d.query(amp.split('$CF').join(String(c.id)) + ' AS rez_a')).rows[0].rez_a; await d.query('SELECT count(*) AS rez_j FROM public.comenzi_furnizor_intentii') } catch (e) { e3 = e.message } }
    ok(!!amp && !e3 && typeof r3 === 'string' && /^[a-z_]+:RON:-\/\d+=8(\.0+)?x100(\.0+)?\/0$/.test(r3), `amprenta din tranzactia lui S ruleaza (${e3 || r3})`) }
}

// =============================================================================================================================================
if (ruleaza('t6')) {
  console.log('t6 migrarea 20270326b: anularea returului pune la loc valoarea in lei a marfii returnate (P1.4)')
  // o comanda emisa cu o linie, receptionata si intrata in stoc la sediu, prin RPC-urile reale (ca pg_temp.p_intra din proba pe clona)
  async function intra(db, cine, { nr, moneda, curs = null, reper, c, pret }) {
    const r = await caRol(db, 'authenticated', cine, `INSERT INTO public.comenzi_furnizor (numar_comanda, livrare_tip, moneda, status, curs_ron) VALUES ('${nr}', 'sediu', '${moneda}', 'emisa', ${curs === null ? 'NULL' : curs}) RETURNING id::int AS id`)
    if (r.err) return { err: 'comanda: ' + r.err }
    const id = r.rows[0].id
    const l = await caRol(db, 'authenticated', cine, `INSERT INTO public.comenzi_furnizor_linii (comanda_furnizor_id, denumire, um, cantitate, pret_unitar) VALUES (${id}, '${reper}', 'buc', ${c}, ${pret}) RETURNING id::int AS id`)
    if (l.err) return { err: 'linie: ' + l.err }
    const lid = l.rows[0].id
    const a = await caRol(db, 'authenticated', cine, `SELECT public.fn_cf_receptie_adauga('${uuid()}', ${lid}, ${c}, NULL) AS r`); if (a.err) return { err: 'receptie: ' + a.err }
    const u = await caRol(db, 'authenticated', cine, `UPDATE public.comenzi_furnizor SET status = 'receptionata' WHERE id = ${id} RETURNING id`); if (u.err) return { err: 'status: ' + u.err }
    const s = await caRol(db, 'authenticated', cine, `SELECT public.fn_cf_intra_stoc('${uuid()}', ${lid}, ${c}, false) AS r`); if (s.err) return { err: 'intrare: ' + s.err }
    return { id, lid }
  }
  const stoc = async (db, reper) => (await db.query(`SELECT cantitate::float8 AS cantitate, cost_mediu::float8 AS cost_mediu, round(cantitate * cost_mediu, 2)::float8 AS valoare FROM public.stocuri WHERE locatie_tip = 'sediu' AND locatie_id IS NULL AND material_denumire = '${reper}'`)).rows[0] ?? null
  const pretMiscare = async (db, retur) => (await db.query(`SELECT m.pret_unitar::float8 AS p, m.tip FROM public.comenzi_furnizor_retururi t JOIN public.stocuri_miscari m ON m.id = t.stoc_miscare_id WHERE t.id = ${retur}`)).rows[0] ?? null
  const retur = (db, cine, lid, c) => caRol(db, 'authenticated', cine, `SELECT public.fn_cf_retur_inregistreaza('${uuid()}', ${lid}, ${c}, ${c}, 'sediu', NULL, 'Proba 326b: retur', NULL, false) AS r`)
  const anuleaza = (db, cine, ret) => caRol(db, 'authenticated', cine, `SELECT public.fn_cf_retur_anuleaza('${uuid()}', ${ret}, 'Proba 326b: anulare') AS r`)
  // ordinea: 326b fara 325b = refuz, nimic schimbat
  { const d = await bazaAzi({ cu325b: false }); const s = await stare(d); const r = await aplicaB(d)
    ok(!r.ok && /necesita 20270325a si 20270325b aplicate/.test(r.err) && egal(await stare(d), s), `326b fara 325b = refuz, nimic schimbat (${scurt(r.err, 90)})`) }
  const db = await bazaAzi()
  // BUG REPRODUS cu corpurile de azi: retur integral 100 x 10, intrare 1 x 10 EUR la curs 5, anulare -> 101 buc la costul 50 (5050 lei)
  const b1 = await intra(db, ACH, { nr: 'B_A', moneda: 'RON', reper: 'MAT_BUG', c: 100, pret: 10 }); ok(!b1.err, `intrarea 100 x 10 lei prin RPC-urile reale (${b1.err || 'ok'})`)
  const br = await retur(db, ACH, b1.lid, 100); ok(!br.err, `returul integral (${br.err || 'ok'})`)
  const b2 = await intra(db, ACH, { nr: 'B_B', moneda: 'EUR', curs: 5, reper: 'MAT_BUG', c: 1, pret: 10 }); ok(!b2.err, 'intrarea 1 x 10 EUR la curs 5')
  const ba = await anuleaza(db, ACH, br.rows?.[0]?.r?.retur_id)
  const sb = await stoc(db, 'MAT_BUG')
  ok(!ba.err && sb.cantitate === 101 && sb.cost_mediu === 50 && sb.valoare === 5050, `BUG REPRODUS (corpurile de azi): anularea pune 100 buc la costul de acum (50) -> 5050 lei in loc de 1050 (${ba.err || JSON.stringify(sb)})`)
  const sB0 = await stare(db)
  const f0r = await functie(db, SIG_RETUR), f0a = await functie(db, SIG_ANULEAZA)
  ok(f0r.m === MD5_RETUR_AZI && f0a.m === MD5_ANULEAZA_AZI && egal(f0r.acl, ['authenticated|EXECUTE', 'postgres|EXECUTE']), 'inainte: corpurile 20270110a, drepturile authenticated + proprietar')
  const rb = await aplicaB(db)
  ok(rb.ok, `aplicarea 326b (${rb.err || 'ok'})`)
  const f1r = await functie(db, SIG_RETUR), f1a = await functie(db, SIG_ANULEAZA)
  ok(f1r.m === MD5_RETUR_NOU && f1r.oid === f0r.oid && egal(f1r.acl, f0r.acl) && f1r.atr === f0r.atr && f1r.d && f1a.m === MD5_ANULEAZA_NOU && f1a.oid === f0a.oid && egal(f1a.acl, f0a.acl) && f1a.atr === f0a.atr && f1a.d && Number(f1r.ghilimele) === 0 && Number(f1a.ghilimele) === 0,
    'dupa: corpurile livrate, aceleasi oid-uri / drepturi / atribute, fara ghilimele duble')
  ok(!(await aplicaB(db)).ok, 'a doua aplicare 326b = refuz')
  // S1 (cazul din review): 100 x 10 -> retur integral (miscarea poarta 10) -> 1 x 10 EUR la curs 5 -> anulare -> 101 buc, 1050 lei, 10.3960
  const s1 = await intra(db, ACH, { nr: 'S1_A', moneda: 'RON', reper: 'MAT_S1', c: 100, pret: 10 })
  const s1r = await retur(db, ACH, s1.lid, 100); const ret1 = s1r.rows?.[0]?.r?.retur_id
  const st1 = await stoc(db, 'MAT_S1'), pm1 = await pretMiscare(db, ret1)
  ok(!s1r.err && st1.cantitate === 0 && st1.cost_mediu === 10 && pm1.tip === 'retur_furnizor' && pm1.p === 10, `S1: returul integral lasa 0 buc / cost 10; miscarea returului poarta pretul 10 (${s1r.err || JSON.stringify(pm1)})`)
  await intra(db, ACH, { nr: 'S1_B', moneda: 'EUR', curs: 5, reper: 'MAT_S1', c: 1, pret: 10 })
  const s1a = await anuleaza(db, ACH, ret1); const anul1 = s1a.rows?.[0]?.r?.anulare_id
  const st2 = await stoc(db, 'MAT_S1'), pm2 = await pretMiscare(db, anul1)
  ok(!s1a.err && st2.cantitate === 101 && st2.valoare === 1050 && n4(st2.cost_mediu) === '10.3960' && pm2.tip === 'retur_furnizor_anulare' && pm2.p === 10,
    `S1: anularea -> 101 buc, 1050.00 lei (50 + 100 x 10), cost 10.3960; miscarea anularii poarta 10 (${s1a.err || JSON.stringify(st2)})`)
  // S2: pozitie cu cost necunoscut; EUR curs 5, 2 x 10 EUR; retur fara pret pe miscare; anularea -> pretul liniei in lei (50); costul ramane necunoscut
  await db.exec("INSERT INTO public.stocuri (locatie_tip, locatie_id, material_denumire, um, cantitate, cost_mediu) VALUES ('sediu', NULL, 'MAT_S2', 'buc', 100, NULL), ('sediu', NULL, 'MAT_S3', 'buc', 50, NULL)")
  const s2 = await intra(db, ACH, { nr: 'S2_C', moneda: 'EUR', curs: 5, reper: 'MAT_S2', c: 2, pret: 10 })
  const s2r = await retur(db, ACH, s2.lid, 2); const ret2 = s2r.rows?.[0]?.r?.retur_id
  ok(!s2r.err && (await pretMiscare(db, ret2)).p === null, 'S2: returul dintr-o pozitie cu cost necunoscut nu scrie pret pe miscare')
  const s2a = await anuleaza(db, ACH, ret2); const st3 = await stoc(db, 'MAT_S2')
  // r4 (review r63): fara cost memorat pe retur, anularea intra FARA pret (ca azi), nu cu pretul liniei (retururile vechi nu se reevalueaza)
  ok(!s2a.err && (await pretMiscare(db, s2a.rows[0].r.anulare_id)).p === null && st3.cantitate === 102 && st3.cost_mediu === null, `S2: anularea fara cost memorat intra fara pret (ca azi); 102 buc, costul ramane necunoscut (${s2a.err || JSON.stringify(st3)})`)
  const s3 = await intra(db, ACH, { nr: 'S3_D', moneda: 'RON', reper: 'MAT_S3', c: 3, pret: 7 })
  const s3r = await retur(db, ACH, s3.lid, 3); const s3a = await anuleaza(db, ACH, s3r.rows[0].r.retur_id)
  ok(!s3a.err && (await pretMiscare(db, s3a.rows[0].r.anulare_id)).p === null, 'S3: comanda RON, retur fara pret pe miscare -> anularea intra fara pret (ca azi, nu pretul liniei 7)')
  // retur partial din pozitie cu cost cunoscut: miscarea poarta costul mediu la plecare, anularea il pune la loc (media ponderata reala)
  const s4 = await intra(db, ACH, { nr: 'S4_E', moneda: 'RON', reper: 'MAT_S4', c: 10, pret: 20 })
  await intra(db, ACH, { nr: 'S4_F', moneda: 'RON', reper: 'MAT_S4', c: 10, pret: 40 })   // 20 buc la 30
  const s4r = await retur(db, ACH, s4.lid, 5); const ret4 = s4r.rows?.[0]?.r?.retur_id
  ok(!s4r.err && (await pretMiscare(db, ret4)).p === 30 && (await stoc(db, 'MAT_S4')).cantitate === 15, 'S4: returul a 5 buc dintr-o pozitie 20 x 30 poarta 30; raman 15 la 30')
  await intra(db, ACH, { nr: 'S4_G', moneda: 'RON', reper: 'MAT_S4', c: 15, pret: 10 })   // 30 buc la 20
  const s4a = await anuleaza(db, ACH, ret4); const st4 = await stoc(db, 'MAT_S4')
  ok(!s4a.err && st4.cantitate === 35 && n4(st4.cost_mediu) === n4((30 * 20 + 5 * 30) / 35), `S4: anularea pune 5 buc la 30 pe 30 x 20 -> 35 buc la ${n4((30 * 20 + 5 * 30) / 35)} (valoarea reala) (${s4a.err || n4(st4.cost_mediu)})`)
  // proba pe clona 326b, rulata aici (ROLLBACK, nicio urma)
  const sB = await stare(db)
  const cb = await ruleazaClona(db, CLONA_B)
  ok(!cb.err && cb.fin === 'PROBA_20270326b_GATA neacoperite=0' && ['S1', 'S2', 'S3'].every(s => cb.note.some(n => n.startsWith(`OK ${s}:`))) && egal(await stare(db), sB), `clona 326b: S1..S3 trec, GATA, nicio urma (${cb.err || cb.fin})`)
  { const d = await bazaAzi(); const x = await ruleazaClona(d, CLONA_B); ok(/nu e aplicata/.test(x.err || ''), `clona 326b fara migrare = oprire (${scurt(x.err, 70)})`) }
  // mutanti 326b (reamprentati): prinsi de proba pe clona
  const corpB = (t, antet) => corpDinText(t, antet)
  for (const [nume, de, la, re] of [
    ['anularea nu mai poarta pretul', "            'Anulare retur la furnizor, comanda ' || v_numar || ': ' || btrim(p_motiv), 'comanda_furnizor_retur', v_id, v_uid, v_pret_lei)\n", "            'Anulare retur la furnizor, comanda ' || v_numar || ': ' || btrim(p_motiv), 'comanda_furnizor_retur', v_id, v_uid, NULL)\n", /^PROBA S1: dupa anulare valoarea stocului e 5050/],
    ['returul nu mai poarta costul', "            'comanda_furnizor_retur', v_id, v_uid, v_cost)\n", "            'comanda_furnizor_retur', v_id, v_uid, NULL)\n", /^PROBA S1: miscarea returului poarta pretul NULL/],
    // r4 (review r63): rezerva "pretul liniei" pentru retururile fara cost memorat (reevalueaza un retur dinaintea migrarii: 550 in loc de 600)
    ['pretul liniei ca rezerva (retur vechi reevaluat)', '  SELECT m.pret_unitar INTO v_pret_lei FROM public.stocuri_miscari m WHERE m.id = v_t.stoc_miscare_id;\n',
      '  SELECT coalesce(m.pret_unitar, (SELECT l.pret_unitar FROM public.comenzi_furnizor_linii l WHERE l.id = v_t.linie_id)) INTO v_pret_lei FROM public.stocuri_miscari m WHERE m.id = v_t.stoc_miscare_id;\n',
      /^PROBA S2: miscarea anularii poarta pretul/],
  ]) {
    let tm = MIG_B.replace(de, () => la); if (tm === MIG_B) { ok(false, `mutant 326b ${nume}: inlocuirea nu s-a aplicat`); continue }
    const mr = md5(corpB(tm, ANTET_RETUR_OR)), ma = md5(corpB(tm, ANTET_ANULEAZA_OR))
    tm = tm.split(`'${MD5_RETUR_NOU}'`).join(`'${mr}'`).split(`'${MD5_ANULEAZA_NOU}'`).join(`'${ma}'`)
    const cm = CLONA_B.split(MD5_RETUR_NOU).join(mr).split(MD5_ANULEAZA_NOU).join(ma)
    const d = await bazaAzi(); const a = await aplicaB(d, tm); const x = a.ok ? await ruleazaClona(d, cm) : { err: 'aplicare refuzata: ' + a.err }
    ok(a.ok && !!x.err && re.test(x.err), `clona 326b prinde mutantul "${nume}" (${scurt(x.err, 90)})`)
  }
  // revenirea: corpurile de azi, aceleasi oid-uri / drepturi; refuz la deriva; reaplicare; independenta de 326a
  const rv = await revinoB(db)
  ok(rv.ok, `revenirea 326b (${rv.err || 'ok'})`)
  const sRev = await stare(db)
  ok(sRev.fn === sB0.fn && sRev.trg === sB0.trg && sRev.pol === sB0.pol && sRev.acl === sB0.acl, `dupa revenire: functiile / trigger-ele / politicile = exact cele de dinainte (difera: ${difera({ ...sB0, date: 0, col: 0, con: 0 }, { ...sRev, date: 0, col: 0, con: 0 })})`)
  ok(!(await revinoB(db)).ok, 'a doua revenire = refuz')
  ok((await aplicaB(db)).ok, 'reaplicare dupa revenire')
  { const d = await bazaAzi(); await aplicaB(d); await d.exec(`ALTER FUNCTION ${SIG_ANULEAZA} STRICT`); const s = await stare(d); const r = await revinoB(d)
    ok(!r.ok && egal(await stare(d), s), `deriva (functia STRICT) = revenirea refuza, nimic schimbat (${scurt(r.err, 80)})`) }
  { const d = await bazaAzi(); await aplica(d); const a = await aplicaB(d); const b = await revino(d); const c = await revinoB(d)
    ok(a.ok && b.ok && c.ok, `326a si 326b sunt independente: aplicare 326a, 326b; revenire 326a, apoi 326b (${a.err || b.err || c.err || 'ok'})`) }
  for (const [nume, sql, re] of [
    ['fn_cf_retur_anuleaza cu alt corp', `CREATE OR REPLACE FUNCTION public.fn_cf_retur_anuleaza(p_cheie uuid, p_retur_id bigint, p_motiv text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$${corpAnuleazaAzi().replace('RETURN v_rez;\nEND ', 'RETURN v_rez; END ')}$f$`, /fn_cf_retur_anuleaza nu e in forma din 20270110a/],
    ['fn_cf_retur_inregistreaza cu drept pentru service_role', `GRANT EXECUTE ON FUNCTION ${SIG_RETUR} TO service_role`, /fn_cf_retur_inregistreaza nu e in forma din 20270110a/],
    ['trigger-ul costului mediu dezactivat', 'ALTER TABLE public.stocuri_miscari DISABLE TRIGGER trg_stocuri_aplica_miscare', /necesita 20270325a si 20270325b aplicate/],
    ['coloana din_stoc cu alt tip', 'ALTER TABLE public.comenzi_furnizor_retururi ALTER COLUMN din_stoc TYPE numeric(15,3)', /coloanele stocuri \/ miscari \/ linii \/ comenzi \/ retururi nu sunt cele asteptate/],
  ]) {
    const d = await bazaAzi(); await d.exec(sql); const s = await stare(d); const r = await aplicaB(d)
    ok(!r.ok && re.test(r.err) && egal(await stare(d), s), `326b preflight (${nume}): refuz, nimic schimbat (${scurt(r.err, 80)})`)
  }
}

// =============================================================================================================================================
if (ruleaza('t7')) {
  console.log('t7 poarta Izometriei REALA (fn_izo_porti_lipsa, corpul 20270229b) inainte / dupa fiecare migrare din lant (325a, 325b, 326a, 326b) si dupa fiecare revenire')
  // Clona (28.12.2026, varful a4e661a2): 326a refuzata de garda runner-ului cu PORTI_ROSII_NOI - fn_cf_salveaza avea set_config('lock_timeout')
  // in corp (samanta „mutator de cale”), fn_cfl_prag_aprobare o numeste (calea functiei de salvare, PG_CONTEXT), fn_cf_curs_regula_intern
  // numeste fn_cfl_prag_aprobare (comentariu), fn_cf_curs_valuta numeste regula -> cele doua trigger-e = invocari implicite neanalizate.
  // Aici: aceeasi semantica a gardei (lipsa NOUA dupa fata de inainte = refuz), cu poarta reala, pe baza locala a probei.
  const ASTEPTAT_A4E = [
    'invocare implicită neanalizată: trigger trg_cf_curs_valuta on table comenzi_furnizor → fn_cf_curs_valuta() (obiect din catalog care cheamă un mutator de cale) (citire nerevizuită)',
    'invocare implicită neanalizată: trigger trg_cfl_prag_aprobare on table comenzi_furnizor_linii → fn_cfl_prag_aprobare() (obiect din catalog care cheamă un mutator de cale) (citire nerevizuită)']
  const cuPoarta = async (baza) => { const d = await baza(); await d.exec(sqlPortiReale(ROOT)); await d.exec('RESET ROLE'); return d }
  const db = await cuPoarta(bazaFara325)
  const L0 = await lipsurePorti(db)
  ok(egal(L0, []), `poarta verde pe baza de azi, inaintea lantului (${JSON.stringify(L0).slice(0, 200)})`)
  const pas = async (eticheta, f) => {
    const ina = await lipsurePorti(db), r = await f(), dupa = await lipsurePorti(db), noi = lipsuriNoi(ina, dupa)
    ok(r.ok, `${eticheta}: trece (${r.err ? scurt(r.err, 120) : 'ok'})`)
    ok(egal(ina, []) && egal(dupa, []) && noi.length === 0, `${eticheta}: poarta verde inainte si dupa, nicio lipsa noua (${noi.length ? noi.join(' | ').slice(0, 400) : 'ok'})`)
  }
  await pas('325a', () => runner(db, NUME_325A, MIG_325A))
  await pas('325b', () => runner(db, NUME_325B, MIG_325B))
  await pas('326a', () => aplica(db))
  await pas('326b', () => aplicaB(db))
  await pas('revenirea 326b', () => revinoB(db))
  await pas('revenirea 326a', () => revino(db))
  await pas('revenirea 325b', () => runner(db, NUME_325B + '_ROLLBACK', REV_325B))
  await pas('revenirea 325a', () => runner(db, NUME_325A + '_ROLLBACK', REV_325A))
  await pas('reaplicarea 325a', () => runner(db, NUME_325A, MIG_325A))
  await pas('reaplicarea 325b', () => runner(db, NUME_325B, MIG_325B))
  await pas('reaplicarea 326a', () => aplica(db))
  await pas('reaplicarea 326b', () => aplicaB(db))
  // regresia: corpul de pe a4e661a2 (set_config in fn_cf_salveaza) da EXACT cele doua lipsuri de pe clona, doar la 326a
  { const d = await cuPoarta(bazaAzi); const ina = await lipsurePorti(d)
    const t = mutant(LOCK_SALVEAZA, LOCK_SALVEAZA_A4E)
    const r = await aplica(d, t), dupa = await lipsurePorti(d), noi = lipsuriNoi(ina, dupa)
    ok(egal(ina, []) && r.ok && egal(noi, ASTEPTAT_A4E), `corpul a4e661a2 (set_config('lock_timeout') in fn_cf_salveaza) = exact cele 2 lipsuri noi de pe clona (${noi.join(' | ').slice(0, 300) || 'niciuna'})`) }
  // mutant: un mutator de cale real (set_config('search_path')) in corpul trigger-ului = poarta il vede, cu numele obiectului
  { const d = await cuPoarta(bazaAzi); const ina = await lipsurePorti(d)
    const t = mutant(LOCK_SALVEAZA, `${LOCK_SALVEAZA}  PERFORM set_config('search_path', 'public, pg_temp', true);\n`)
    const r = await aplica(d, t), noi = lipsuriNoi(ina, await lipsurePorti(d))
    ok(r.ok && egal(noi, ASTEPTAT_A4E), `mutant: set_config('search_path') in fn_cf_salveaza = aceleasi 2 lipsuri (${noi.join(' | ').slice(0, 200) || 'niciuna'})`) }
}

console.log(`\n${nrOk} OK, ${esec} NU`)
process.exit(esec ? 1 : 0)
