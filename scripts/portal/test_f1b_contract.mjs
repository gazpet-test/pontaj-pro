// Proba de CONTRACT a ecranelor F1b (portal angajat) pe baza F1a: fiecare apel RPC din ecranele noi / modificate (numele funcției + EXACT
// cheile obiectului trimis de supabase-js) e executat cu notatia pe nume (ca PostgREST), cu rolul real al ecranului (teren / authenticated)
// și identitatea din claim-ul sub, pe o bază cu 20270304a + 20270305a + 20270305b aplicate ca runnerul. NU atinge nicio bază reală.
//   node scripts/portal/test_f1b_contract.mjs                  -> PGlite 0.4 (PostgreSQL 17.5), în memorie
//   node scripts/portal/test_f1b_contract.mjs --scrie <dosar>  -> scrie 01_fixture.sql, 02_migrari.sql, 03_test.sql pentru un cluster PG17
//                                                                  real și dispensabil (scripts/portal/test_f1b_contract_pg17.sh)
// Fixture-ul = cel al probei F1a (scripts/pglite/test_portal_f1a_local.mjs --scrie-fixture: identități sintetice, fără date personale).
// Așteptările sunt scrise de mână din spec 4.1 / 4.2 și din migrare (L25). Fiecare pas scrie NOTICE „OK …” / „NU …”; ieșirea 0 = toate OK și
// fiecare apel al ecranelor (funcție + chei + rol) a fost executat cu succes cel puțin o dată.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
const arg = n => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null }

// ---- apelurile din ecrane (aceeași regulă ca src/concediiF1b.test.js) ----
const faraComentarii = s => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1')
const apeluri = cod => [...cod.matchAll(/(?:\.rpc|\bapelRpc)\(\s*'([a-z0-9_]+)'\s*(?:,\s*\{([^}]*)\})?\s*\)/g)]
  .map(m => ({ f: m[1], chei: m[2] == null ? [] : [...m[2].matchAll(/(p_[a-z0-9_]+)\s*:/g)].map(x => x[1]).sort() }))
const MIG_A = citeste('supabase/migrations/20270305a_portal_f1a_concediu_observatii.sql')
const ECRANE = {
  teren: ['src/portal/PortalConcediu.jsx', 'src/portal/PortalObservatii.jsx', 'src/portal/PortalAngajat.jsx'],
  authenticated: ['src/ConcediiDeAprobat.jsx', 'src/HrObservatiiPortal.jsx', 'src/TabConcedii.jsx', 'src/AppMobilManageri.jsx', 'src/App.jsx'],
}
const CERUTE = []
for (const [rol, fisiere] of Object.entries(ECRANE)) for (const f of fisiere)
  for (const a of apeluri(faraComentarii(citeste(f)))) if (MIG_A.includes(`CREATE FUNCTION public.${a.f}(`)) CERUTE.push({ rol, ...a, fisier: f })

// ---- identități (din fixture-ul F1a) ----
const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const P = { A: u(100), B: u(101), MP1: u(200), MP2: u(201), HR1: u(300), X: u(303) }
const K = ['0f8fad5b-d9cb-469f-a165-70867728950e', '7c9e6679-7425-40de-944b-e07fc1f90ae7', '16fd2706-8baf-433b-82eb-8c7fada847da',
  'a3bb189e-8bf9-4888-9912-ace4e6543002']
const g = n => `current_setting('f1b.${n}')`            // valori trecute între pași (id-uri, versiuni) prin GUC-uri de sesiune
const lit = s => `'${String(s).replace(/'/g, "''")}'`

// ---- pașii (rol, identitate, funcție, argumente pe nume = cheile din ecran, așteptare) ----
// tip: 'tab' (RETURNS TABLE -> jsonb array) | 'val' (scalar -> jsonb). ok = expresie SQL pe r (jsonb) | err = [SQLSTATE, mesaj sau null]
// salv = { nume: expresie } (salvat în f1b.<nume> după succes)
const PASI = [
  // angajatul A (teren): sold, depunere (MP1 din pontajul zilei), retrimitere identică, listă
  { e: 'sold propriu', rol: 'teren', uid: P.A, f: 'fn_portal_concediu_sold', a: {}, tip: 'tab', ok: `jsonb_array_length(r) = 1 AND (r->0) ? 'zile_luate' AND NOT (r->0) ? 'employee_id'` },
  { e: 'depunere K1 -> MP1, motiv mp_din_pontaj', rol: 'teren', uid: P.A, f: 'fn_portal_concediu_depune', a: { p_cheie: lit(K[0]) + '::uuid', p_data_start: "DATE '2027-03-08'", p_data_sfarsit: "DATE '2027-03-12'" },
    tip: 'val', ok: `r->>'stare' = 'depusa' AND (r->>'versiune')::int = 1 AND r->>'destinatar_rol' = 'manager_proiect' AND (r->>'deja')::boolean = false AND (r->>'nr_zile_lucratoare')::int = 5`, salv: { k1: `r->>'id'` } },
  { e: 'retrimitere identica K1 = aceeasi cerere (deja), nu se dubleaza', rol: 'teren', uid: P.A, f: 'fn_portal_concediu_depune', a: { p_cheie: lit(K[0]) + '::uuid', p_data_start: "DATE '2027-03-08'", p_data_sfarsit: "DATE '2027-03-12'" },
    tip: 'val', ok: `(r->>'deja')::boolean AND r->>'id' = ${g('k1')}` },
  { e: 'aceeasi cheie K1, alta perioada = PORTAL_CHEIE_FOLOSITA', rol: 'teren', uid: P.A, f: 'fn_portal_concediu_depune', a: { p_cheie: lit(K[0]) + '::uuid', p_data_start: "DATE '2027-03-08'", p_data_sfarsit: "DATE '2027-03-15'" },
    tip: 'val', err: ['PT409', 'PORTAL_CHEIE_FOLOSITA'] },
  { e: 'lista proprie (prima pagina) contine K1 cu versiunea si cui ajunge', rol: 'teren', uid: P.A, f: 'fn_portal_concediu_lista', a: { p_dupa_id: 'NULL', p_limita: '100' }, tip: 'tab',
    ok: `EXISTS (SELECT 1 FROM jsonb_array_elements(r) x WHERE x->>'id' = ${g('k1')} AND (x->>'versiune')::int = 1 AND x->>'destinatar_nume' = 'MP_1 T' AND (x->>'se_poate_anula')::boolean)` },
  { e: 'pagina dupa ultimul id = goala (keyset pana la pagina goala)', rol: 'teren', uid: P.A, f: 'fn_portal_concediu_lista', a: { p_dupa_id: `(${g('k1')})::bigint`, p_limita: '100' }, tip: 'tab', ok: `jsonb_array_length(r) = 0` },
  // managerul de proiect MP1 (authenticated): vizibilitate, listă, decizie cu versiune, conflict pe versiunea veche
  { e: 'MP1 e aprobator desemnat', rol: 'authenticated', uid: P.MP1, f: 'fn_concediu_mp_este_aprobator', a: {}, tip: 'val', ok: `r = 'true'::jsonb` },
  { e: 'X (fara proiect) nu e aprobator', rol: 'authenticated', uid: P.X, f: 'fn_concediu_mp_este_aprobator', a: {}, tip: 'val', ok: `r = 'false'::jsonb` },
  { e: 'MP1 vede K1 in lista lui', rol: 'authenticated', uid: P.MP1, f: 'fn_concediu_mp_lista', a: { p_dupa_id: 'NULL', p_limita: '100' }, tip: 'tab',
    ok: `EXISTS (SELECT 1 FROM jsonb_array_elements(r) x WHERE x->>'id' = ${g('k1')} AND x->>'stare' = 'depusa' AND (x->>'versiune')::int = 1)` },
  { e: 'MP2 nu vede K1', rol: 'authenticated', uid: P.MP2, f: 'fn_concediu_mp_lista', a: { p_dupa_id: 'NULL', p_limita: '100' }, tip: 'tab',
    ok: `NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r) x WHERE x->>'id' = ${g('k1')})` },
  { e: 'MP1 aproba K1 pe versiunea vazuta (1)', rol: 'authenticated', uid: P.MP1, f: 'fn_concediu_mp_decide',
    a: { p_cerere: `(${g('k1')})::bigint`, p_decizie: "'aproba'", p_motiv: 'NULL', p_stare_asteptata: "'depusa'", p_versiune_asteptata: '1' }, tip: 'val', ok: `r->>'stare' = 'aprobata_mp' AND (r->>'versiune')::int = 2` },
  { e: 'a doua decizie pe versiunea veche = CONCEDIU_CONFLICT (ecranul reincarca)', rol: 'authenticated', uid: P.MP1, f: 'fn_concediu_mp_decide',
    a: { p_cerere: `(${g('k1')})::bigint`, p_decizie: "'respinge'", p_motiv: "'x'", p_stare_asteptata: "'depusa'", p_versiune_asteptata: '1' }, tip: 'val', err: ['PT409', 'CONCEDIU_CONFLICT'] },
  { e: 'HR pe calea MP = CONCEDIU_CALEA_HR', rol: 'authenticated', uid: P.HR1, f: 'fn_concediu_mp_decide',
    a: { p_cerere: `(${g('k1')})::bigint`, p_decizie: "'aproba'", p_motiv: 'NULL', p_stare_asteptata: "'depusa'", p_versiune_asteptata: '2' }, tip: 'val', err: ['42501', 'CONCEDIU_CALEA_HR'] },
  // HR (TabConcedii): pasul HR cu versiunea, recitirea randului pentru PDF
  { e: 'HR1 aproba K1 (pas hr, versiunea 2)', rol: 'authenticated', uid: P.HR1, f: 'fn_concediu_hr_decide',
    a: { p_cerere: `(${g('k1')})::bigint`, p_pas: "'hr'", p_motiv: 'NULL', p_stare_asteptata: "'aprobata_mp'", p_versiune_asteptata: '2' }, tip: 'val', ok: `r->>'stare' = 'aprobata' AND (r->>'versiune')::int = 3` },
  { e: 'HR1 reciteste randul (select * dupa id) = aprobata, semnat_hr_de = HR1', rol: 'authenticated', uid: P.HR1,
    sql: `SELECT to_jsonb(c) FROM public.hr_cereri_concediu c WHERE c.id = (${g('k1')})::bigint`, ok: `r->>'status' = 'aprobata' AND r->>'semnat_hr_de' = ${lit(P.HR1)} AND (r->>'versiune')::int = 3` },
  // K2: perioada HR, reasignare la HR, pas MP de HR (cu motiv), respingere
  { e: 'depunere K2', rol: 'teren', uid: P.A, f: 'fn_portal_concediu_depune', a: { p_cheie: lit(K[1]) + '::uuid', p_data_start: "DATE '2027-04-05'", p_data_sfarsit: "DATE '2027-04-09'" },
    tip: 'val', ok: `r->>'stare' = 'depusa'`, salv: { k2: `r->>'id'` } },
  { e: 'HR1 muta perioada K2 (stare + versiune vazute)', rol: 'authenticated', uid: P.HR1, f: 'fn_concediu_hr_perioada',
    a: { p_cerere: `(${g('k2')})::bigint`, p_data_start: "DATE '2027-04-12'", p_data_sfarsit: "DATE '2027-04-13'", p_stare_asteptata: "'depusa'", p_versiune_asteptata: '1' }, tip: 'val',
    ok: `(r->>'nr_zile_lucratoare')::int = 2 AND (r->>'versiune')::int = 2` },
  { e: 'HR1 reasigneaza K2 de la MP1 la HR (aprobator nou NULL), CAS pe aprobatorul vazut', rol: 'authenticated', uid: P.HR1, f: 'fn_concediu_hr_reasigneaza',
    a: { p_cerere: `(${g('k2')})::bigint`, p_aprobator_nou: 'NULL', p_motiv: "'MP in concediu'", p_stare_asteptata: "'depusa'", p_aprobator_anterior_asteptat: `${lit(P.MP1)}::uuid`, p_versiune_asteptata: '2' },
    tip: 'val', ok: `r->'aprobator_id' = 'null'::jsonb AND (r->>'versiune')::int = 3` },
  { e: 'MP1 nu mai vede K2 dupa reasignare', rol: 'authenticated', uid: P.MP1, f: 'fn_concediu_mp_lista', a: { p_dupa_id: 'NULL', p_limita: '100' }, tip: 'tab',
    ok: `NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r) x WHERE x->>'id' = ${g('k2')})` },
  { e: 'reasignare pe aprobatorul vechi (A -> B -> A) = CONCEDIU_CONFLICT', rol: 'authenticated', uid: P.HR1, f: 'fn_concediu_hr_reasigneaza',
    a: { p_cerere: `(${g('k2')})::bigint`, p_aprobator_nou: `${lit(P.MP2)}::uuid`, p_motiv: "'x'", p_stare_asteptata: "'depusa'", p_aprobator_anterior_asteptat: `${lit(P.MP1)}::uuid`, p_versiune_asteptata: '2' },
    tip: 'val', err: ['PT409', 'CONCEDIU_CONFLICT'] },
  { e: 'HR1 pas MP pe o cerere din portal fara motiv = CONCEDIU_MOTIV', rol: 'authenticated', uid: P.HR1, f: 'fn_concediu_hr_decide',
    a: { p_cerere: `(${g('k2')})::bigint`, p_pas: "'mp'", p_motiv: 'NULL', p_stare_asteptata: "'depusa'", p_versiune_asteptata: '3' }, tip: 'val', err: ['PT400', 'CONCEDIU_MOTIV'] },
  { e: 'HR1 pas MP cu motiv (versiunea 3)', rol: 'authenticated', uid: P.HR1, f: 'fn_concediu_hr_decide',
    a: { p_cerere: `(${g('k2')})::bigint`, p_pas: "'mp'", p_motiv: "'MP indisponibil, semnez eu'", p_stare_asteptata: "'depusa'", p_versiune_asteptata: '3' }, tip: 'val', ok: `r->>'stare' = 'aprobata_mp' AND (r->>'versiune')::int = 4` },
  { e: 'HR1 respinge K2 cu motiv (din aprobata_mp)', rol: 'authenticated', uid: P.HR1, f: 'fn_concediu_hr_decide',
    a: { p_cerere: `(${g('k2')})::bigint`, p_pas: "'respinge'", p_motiv: "'suprapunere de lucrari'", p_stare_asteptata: "'aprobata_mp'", p_versiune_asteptata: '4' }, tip: 'val', ok: `r->>'stare' = 'respinsa'` },
  // K3: anularea de catre angajat (CAS pe versiune)
  { e: 'depunere K3', rol: 'teren', uid: P.A, f: 'fn_portal_concediu_depune', a: { p_cheie: lit(K[2]) + '::uuid', p_data_start: "DATE '2027-05-10'", p_data_sfarsit: "DATE '2027-05-11'" },
    tip: 'val', ok: `r->>'stare' = 'depusa'`, salv: { k3: `r->>'id'` } },
  { e: 'anulare K3 pe versiunea gresita = PORTAL_CERERE_CONFLICT', rol: 'teren', uid: P.A, f: 'fn_portal_concediu_anuleaza', a: { p_cerere: `(${g('k3')})::bigint`, p_versiune_asteptata: '7' },
    tip: 'val', err: ['PT409', 'PORTAL_CERERE_CONFLICT'] },
  { e: 'anulare K3 pe versiunea vazuta', rol: 'teren', uid: P.A, f: 'fn_portal_concediu_anuleaza', a: { p_cerere: `(${g('k3')})::bigint`, p_versiune_asteptata: '1' },
    tip: 'val', ok: `r->>'stare' = 'anulata' AND (r->>'versiune')::int = 2` },
  { e: 'B nu poate anula cererea lui A (PT404, nu afla ca exista)', rol: 'teren', uid: P.B, f: 'fn_portal_concediu_anuleaza', a: { p_cerere: `(${g('k1')})::bigint`, p_versiune_asteptata: '3' },
    tip: 'val', err: ['PT404', 'PORTAL_CERERE_NEGASITA'] },
  // observatii: angajat -> HR (preia, raspunde) -> angajat vede raspunsul
  { e: 'observatie K4 (poza NULL)', rol: 'teren', uid: P.A, f: 'fn_portal_observatie_depune',
    a: { p_cheie: lit(K[3]) + '::uuid', p_data: `(now() AT TIME ZONE 'Europe/Bucharest')::date`, p_tip: "'zi_nepontata'", p_text: "' Ieri am lucrat\r\npana seara '", p_poza: 'NULL' },
    tip: 'val', ok: `r->>'stare' = 'trimisa' AND (r->>'deja')::boolean = false`, salv: { o1: `r->>'id'` } },
  { e: 'retrimitere identica K4 = aceeasi observatie (deja)', rol: 'teren', uid: P.A, f: 'fn_portal_observatie_depune',
    a: { p_cheie: lit(K[3]) + '::uuid', p_data: `(now() AT TIME ZONE 'Europe/Bucharest')::date`, p_tip: "'zi_nepontata'", p_text: "' Ieri am lucrat\r\npana seara '", p_poza: 'NULL' },
    tip: 'val', ok: `(r->>'deja')::boolean AND r->>'id' = ${g('o1')}` },
  { e: 'HR1 citeste observatiile cu coloanele ecranului (politica HR)', rol: 'authenticated', uid: P.HR1,
    sql: `SELECT coalesce(jsonb_agg(to_jsonb(o)), '[]') FROM (SELECT ${citesteColoane()} FROM public.portal_observatii WHERE stare = ANY (ARRAY['trimisa','preluata']) ORDER BY id DESC LIMIT 100) o`,
    ok: `EXISTS (SELECT 1 FROM jsonb_array_elements(r) x WHERE x->>'id' = ${g('o1')} AND x->>'mesaj' = E'Ieri am lucrat\\npana seara' AND (x->>'versiune')::int = 1)` },
  { e: 'X (fara HR) nu vede observatiile (0 randuri, RLS)', rol: 'authenticated', uid: P.X,
    sql: `SELECT to_jsonb(count(*)) FROM public.portal_observatii`, ok: `r = '0'::jsonb` },
  { e: 'HR1 preia observatia (versiunea 1)', rol: 'authenticated', uid: P.HR1, f: 'fn_portal_obs_hr_preia', a: { p_id: `(${g('o1')})::bigint`, p_versiune_asteptata: '1' },
    tip: 'val', ok: `r->>'stare' = 'preluata' AND (r->>'versiune')::int = 2` },
  { e: 'HR1 raspunde pe versiunea veche = PORTAL_OBS_CONFLICT', rol: 'authenticated', uid: P.HR1, f: 'fn_portal_obs_hr_raspunde',
    a: { p_id: `(${g('o1')})::bigint`, p_stare: "'rezolvata'", p_raspuns: "'ok'", p_versiune_asteptata: '1' }, tip: 'val', err: ['PT409', 'PORTAL_OBS_CONFLICT'] },
  { e: 'HR1 raspunde (rezolvata, versiunea 2)', rol: 'authenticated', uid: P.HR1, f: 'fn_portal_obs_hr_raspunde',
    a: { p_id: `(${g('o1')})::bigint`, p_stare: "'rezolvata'", p_raspuns: "'Am corectat pontajul.'", p_versiune_asteptata: '2' }, tip: 'val', ok: `r->>'stare' = 'rezolvata'` },
  { e: 'angajatul vede raspunsul HR in lista lui (fara coloane de pontaj)', rol: 'teren', uid: P.A, f: 'fn_portal_observatie_lista', a: { p_dupa_id: 'NULL', p_limita: '100' }, tip: 'tab',
    ok: `EXISTS (SELECT 1 FROM jsonb_array_elements(r) x WHERE x->>'id' = ${g('o1')} AND x->>'raspuns_hr' = 'Am corectat pontajul.' AND x->>'stare' = 'rezolvata')
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r) x, jsonb_object_keys(x) k WHERE k IN ('site_id','check_in','check_out','sef_santier_profile_id','employee_id','poza_path'))` },
  { e: 'B nu vede observatia lui A', rol: 'teren', uid: P.B, f: 'fn_portal_observatie_lista', a: { p_dupa_id: 'NULL', p_limita: '100' }, tip: 'tab',
    ok: `NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r) x WHERE x->>'id' = ${g('o1')})` },
  // dupa 20270305b: RPC-urile vechi fara versiune sunt inchise pentru ecran; teren nu atinge RPC-urile ERP; ERP nu atinge RPC-urile teren
  { e: 'dupa 20270305b: fn_concediu_hr_semneaza refuzat pentru authenticated', rol: 'authenticated', uid: P.HR1, f: 'fn_concediu_hr_semneaza', a: { p_id: `(${g('k1')})::bigint`, p_rol: "'mp'" }, tip: 'val', err: ['42501', null] },
  { e: 'dupa 20270305b: fn_concediu_hr_respinge refuzat', rol: 'authenticated', uid: P.HR1, f: 'fn_concediu_hr_respinge', a: { p_id: `(${g('k1')})::bigint`, p_motiv: "'x'" }, tip: 'val', err: ['42501', null] },
  { e: 'dupa 20270305b: fn_concediu_hr_actualizeaza_perioada refuzat', rol: 'authenticated', uid: P.HR1, f: 'fn_concediu_hr_actualizeaza_perioada',
    a: { p_id: `(${g('k1')})::bigint`, p_data_start: "DATE '2027-03-08'", p_data_sfarsit: "DATE '2027-03-09'", p_nr_zile: '2' }, tip: 'val', err: ['42501', null] },
  { e: 'teren nu poate chema lista MP', rol: 'teren', uid: P.A, f: 'fn_concediu_mp_lista', a: { p_dupa_id: 'NULL', p_limita: '100' }, tip: 'tab', err: ['42501', null] },
  { e: 'un cont ERP nu poate chema soldul portalului', rol: 'authenticated', uid: P.HR1, f: 'fn_portal_concediu_sold', a: {}, tip: 'tab', err: ['42501', null] },
  { e: 'teren nu citeste direct hr_cereri_concediu', rol: 'teren', uid: P.A, sql: `SELECT to_jsonb(count(*)) FROM public.hr_cereri_concediu`, err: ['42501', null] },
]
function citesteColoane() {
  const s = citeste('src/hrObservatiiLogica.js')
  const m = s.match(/export const COLOANE_OBS = '([^']+)'/)
  if (!m) throw new Error('COLOANE_OBS lipseste din src/hrObservatiiLogica.js')
  return m[1]
}

function pasSql(p, i) {
  const et = `P${String(i + 1).padStart(2, '0')} ${p.e}`.replace(/'/g, '')
  const apel = p.sql ? null : `public.${p.f}(${Object.entries(p.a).map(([k, v]) => `${k} => ${v}`).join(', ')})`
  const corp = p.sql ? `SELECT (${p.sql}) INTO r;`
    : p.tip === 'tab' ? `SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) INTO r FROM ${apel} t;` : `r := to_jsonb(${apel});`
  const salv = Object.entries(p.salv || {}).map(([n, ex]) => `PERFORM set_config('f1b.${n}', ${ex}, false);`).join(' ')
  const okExpr = p.ok || 'true'
  const reusit = p.err
    ? `RAISE NOTICE 'NU ${et}: asteptam % / %, a reusit: %', ${lit(p.err[0])}, ${lit(p.err[1] || '*')}, r;`
    : `IF (${okExpr}) IS TRUE THEN ${salv} RAISE NOTICE 'OK ${et}'; ELSE RAISE NOTICE 'NU ${et}: r = %', r; END IF;`
  const esuat = p.err
    ? `IF SQLSTATE = ${lit(p.err[0])} AND (${p.err[1] ? `SQLERRM = ${lit(p.err[1])}` : 'true'}) THEN RAISE NOTICE 'OK ${et} (% %)', SQLSTATE, SQLERRM;
       ELSE RAISE NOTICE 'NU ${et}: asteptam % / %, primit % %', ${lit(p.err[0])}, ${lit(p.err[1] || '*')}, SQLSTATE, SQLERRM; END IF;`
    : `RAISE NOTICE 'NU ${et}: eroare % %', SQLSTATE, SQLERRM;`
  return `BEGIN;
SET LOCAL ROLE ${p.rol};
SELECT set_config('request.jwt.claim.sub', ${lit(p.uid)}, true);
DO $p$ DECLARE r jsonb; BEGIN
  ${corp}
  ${reusit}
EXCEPTION WHEN OTHERS THEN
  ${esuat}
END $p$;
COMMIT;
`
}

// acoperirea: fiecare apel al ecranelor (funcție + chei + rol) are cel puțin un pas cu aceleași chei, același rol, care trebuie să REUȘEASCĂ
function acoperire() {
  const lipsa = []
  for (const c of CERUTE) {
    const gasit = PASI.some(p => !p.sql && !p.err && p.f === c.f && p.rol === c.rol && JSON.stringify(Object.keys(p.a).sort()) === JSON.stringify(c.chei))
    if (!gasit) lipsa.push(`${c.fisier}: ${c.f}(${c.chei.join(', ')}) ca ${c.rol}`)
  }
  return lipsa
}

const RUNNER = (nume, text) => ['BEGIN ISOLATION LEVEL READ COMMITTED;', `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);`, text, 'COMMIT;'].join('\n')
function migrari() {
  return [RUNNER('20270305a_portal_f1a_concediu_observatii', MIG_A),
    RUNNER('20270305b_portal_f1a_retrage_rpc_vechi', citeste('supabase/migrations/20270305b_portal_f1a_retrage_rpc_vechi.sql')),
    // pontajul zilei pentru angajatul 100 pe santierul 1 (proiectul 10, MP = angajatul 200): rutarea -> MP1, motiv mp_din_pontaj
    `INSERT INTO public.pontaj_records (employee_id, date, site_id, check_in, check_out, lunch_break)
     VALUES (100, (now() AT TIME ZONE 'Europe/Bucharest')::date, 1, now() - interval '9 hours', now() - interval '1 hour', true);`].join('\n')
}
const TEST = () => PASI.map(pasSql).join('\n')

async function main() {
  const lipsa = acoperire()
  console.log(`apeluri din ecrane (functiile 20270305a): ${CERUTE.length}; pasi: ${PASI.length}`)
  for (const l of lipsa) console.log('  NU  apel din ecran fara pas reusit: ' + l)
  const dir = mkdtempSync(join(tmpdir(), 'f1b_contract_'))
  try {
    execFileSync(process.execPath, [join(ROOT, 'scripts/pglite/test_portal_f1a_local.mjs'), '--scrie-fixture', join(dir, 'fixture.sql')], { stdio: ['ignore', 'pipe', 'pipe'] })
    const fixture = readFileSync(join(dir, 'fixture.sql'), 'utf8')
    if (arg('--scrie')) {
      const out = resolve(arg('--scrie')); mkdirSync(out, { recursive: true })
      writeFileSync(join(out, '01_fixture.sql'), fixture)
      writeFileSync(join(out, '02_migrari.sql'), migrari())
      writeFileSync(join(out, '03_test.sql'), TEST())
      writeFileSync(join(out, 'acoperire.txt'), lipsa.length ? lipsa.join('\n') + '\n' : 'COMPLETA\n')
      console.log('scris in ' + out)
      process.exit(lipsa.length ? 1 : 0)
    }
    const PGLITE_DIR = process.env.PGLITE_DIR ? resolve(process.env.PGLITE_DIR) : join(ROOT, '.tmp/pglite')
    const { PGlite } = await import(pathToFileURL(join(PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href)
    const db = await PGlite.create()
    await db.exec(fixture)
    await db.exec(migrari())
    const note = []
    await db.exec(TEST(), { onNotice: n => note.push(n.message) })
    for (const n of note) console.log('  ' + n)
    const nu = note.filter(n => n.startsWith('NU ')).length, ok = note.filter(n => n.startsWith('OK ')).length
    console.log(`REZULTAT (PGlite ${(await db.query('SELECT version() AS v')).rows[0].v.split(' ').slice(0, 2).join(' ')}): ${ok} OK, ${nu + lipsa.length} NU`)
    process.exit(nu === 0 && ok === PASI.length && lipsa.length === 0 ? 0 : 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
main().catch(e => { console.error('EROARE: ' + (e.stack || e.message)); process.exit(2) })
