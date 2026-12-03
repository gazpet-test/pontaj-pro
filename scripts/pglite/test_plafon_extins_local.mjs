// Runda 18 a runnerului (22.11.2026, plafonul EXTINS; docs/LIVRARE_L15_V2.md §9): verificarea FERESTREI PE SERVER (fisierul 1a_fereastra.sql,
// generat de scripts/livrare_amprenta.sh: ag_fereastra_sql) pe PGlite (Postgres in WASM, in memorie) — NU atinge nicio baza reala.
// Textul SQL vine EXCLUSIV din biblioteca livrata (L19); testul doar il ruleaza. Expected scris aici, de mana (L25):
//   1. textul real (transaction_timestamp()) ruleaza pe PGlite (fusul Europe/Bucharest e cunoscut serverului) si da verdictul orei REALE:
//      NOTICE PLAFON_EXTINS … in fereastra, sau exceptia PLAFON_EXTINS_FEREASTRA; ora tiparita de server = ora calculata de biblioteca (regula UE)
//      pentru acelasi moment (transaction_timestamp = momentul BEGIN, luat din server);
//   Fereastra = 16:00:00-06:00:00 Europe/Bucharest (decizia proprietarului 03.12.2026: programul in ERP e 08:00-16:00; inainte 21:00:00).
//   2. momente FIXE: transaction_timestamp() inlocuit EXACT o data cu un literal timestamptz => in fereastra: 21:30 EEST (vara), 16:00:00 iarna /
//      vara si 05:59:59 (granite), 20:59:59 / 21:00:00 (vechea granita), 02:59:59 / 04:00:00 in jurul trecerii la ora de vara (29.03.2026 01:00 UTC),
//      03:59:59 / 03:00:00 la trecerea la ora de iarna (25.10.2026), 16:00:00 in zilele trecerilor (2026 + 2027); in afara ferestrei: 14:00 (22.11.2026 12:00 UTC),
//      06:00:00, 15:59:59 iarna / vara / in zilele trecerilor — exceptie cu ora in mesaj; pentru fiecare moment ora serverului (AT TIME ZONE, tzdata
//      PostgreSQL) = ora bibliotecii (regula UE in bash) — doua implementari independente ale aceleiasi reguli;
//   3. nimic nu ramane dupa pas (niciun obiect, nicio setare de sesiune), iar exceptia anuleaza tranzactia (nimic comis dupa ea);
//   4. MUTANTI pe text (fiecare inlocuire exact o data): OR -> AND (21:30 refuzat), >= -> > (16:00:00 refuzat), < -> <= (06:00:00 acceptat),
//      fusul UTC in loc de Europe/Bucharest (21:30 EEST devine 18:30, ramane in fereastra => cazul deosebitor e 17:30 EEST, devine 14:30, refuzat),
//      granita de inceput 15:00:00 (15:59:59 acceptat), granita de inceput 21:00:00 (vechea valoare: 16:00:00 refuzat) — toti prinsi.
//   5. Runda 20 (01.12.2026, ziua cu acordul owner-ului): pasul de ZI (1b_zi_acord.sql, ag_zi_sql) pe PGlite. PGlite are O SINGURA sesiune, deci
//      pg_locks / pg_stat_activity nu pot arata alta sesiune: in text, `pg_catalog.pg_locks` (exact 2 aparitii) si `pg_catalog.pg_stat_activity`
//      (exact 1) se inlocuiesc cu tabele temporare false, cu aceleasi coloane folosite; pg_class / pg_namespace / to_regclass / pg_has_role raman
//      reale. Expected scris de mana, din cerere: liber => NOTICE ZI_CU_ACORD cu referinta, ora, relatiile verificate si cele inexistente; lock tinut
//      de ALT pid pe o relatie din set (orice mod) => ZI_SESIUNI_ACTIVE „tinut”; lock ASTEPTAT (granted = false) => ZI_SESIUNI_ACTIVE „asteptat”; lock
//      al PROPRIULUI pid => ok; lock pe aceeasi relatie in ALTA baza => ok; tranzactie straina de 10 s cu lock pe o relatie a aplicatiei din AFARA
//      setului => ZI_TRANZACTII_VECHI (si „idle in transaction”); aceeasi tranzactie cu lock DOAR pe pg_catalog (observatorul doar-citire) => ok;
//      tranzactie de 2 s => ok (pragul 5); tranzactie veche in alta baza => ok; backend care nu e „client backend” (autovacuum) => ok la pragul vechi;
//      rol fara pg_read_all_stats => ZI_FARA_DREPT_STATS (SET ROLE), rol cu pg_read_all_stats => ok; exceptia anuleaza tranzactia; nimic ramas.
//      MUTANTI pe text (fiecare exact o data): fara excluderea propriului pid; doar lock-urile tinute; pragul inversat; fara excluderea cataloagelor;
//      fara filtrul „client backend”; fara filtrul bazei la sesiuni; fara filtrul bazei la lock-uri; dreptul neverificat; pragul 1 in loc de 5 — toti prinsi.
//      r2 (verdictul Jakarinos r1): exceptia tranzactiilor vechi = DOAR profilul cititorului de cataloage (>= 1 lock de relatie; toate lock-urile
//      virtualxid sau AccessShareLock TINUT pe pg_catalog / pg_toast / information_schema, din baza curenta sau partajate cu database 0) => ok;
//      advisory fara relatii / doar virtualxid (BEGIN deschis) / cataloage + advisory / RowExclusiveLock pe catalog / AccessShareLock asteptat /
//      cataloage + transactionid => ZI_TRANZACTII_VECHI; lock pe DESCENDENTUL (INHERITS) unei relatii din set => ZI_SESIUNI_ACTIVE, NOTICE cu
//      „relatii derivate incluse: 2” (copilul + sursa vederii zi_v; r3: lock pe zi_vb => refuz). Mutanti noi: fara exceptie, fara cataloagele partajate, advisory acceptat, fara cerinta lock-ului de relatie,
//      orice mod, si asteptate, transactionid acceptat, fara descendenti — fiecare legat de cazul care il deosebeste (dupa eticheta).
// Rulare: node scripts/pglite/test_plafon_extins_local.mjs   (cere bash in PATH si @electric-sql/pglite in node_modules)
import { PGlite } from '@electric-sql/pglite'
import { execFileSync } from 'node:child_process'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
let esecuri = 0
const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { esecuri++; console.log('  ESEC ' + m) } }
const LIB = join(ROOT, 'scripts/livrare_amprenta.sh')
const bash = (cmd, ...a) => execFileSync('bash', ['-c', `. "$1"; shift; ${cmd} "$@"`, '_', LIB, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const NUME = '20990101a_plafon_extins'
const SQL = bash('ag_fereastra_sql', NUME)
const PLX = bash('printf %s "$AG_PLAFON_EXTINS_MS"')
ok(PLX === '15000', `AG_PLAFON_EXTINS_MS = ${PLX} (asteptat 15000)`)
ok(SQL.includes('DO $plafon_fereastra$') && SQL.includes(`Livrare ${NUME}: PLAFON_EXTINS_FEREASTRA`), 'textul serverului generat de biblioteca')
const oraBash = (epoch) => bash('ag_ora_bucuresti', String(epoch)).trim()

// ruleaza pasul intr-o tranzactie: {ora, in} din NOTICE / exceptie; dupa pas, incearca o scriere si ROLLBACK (nimic comis)
async function pas(db, text) {
  const jurnal = []
  let eroare = null
  await db.exec('BEGIN')
  try { await db.exec(text, { onNotice: n => jurnal.push(n.message) }) } catch (e) { eroare = e.message }
  let scris = null
  try { await db.exec('CREATE TEMP TABLE t_dupa_pas (x int)'); scris = 'ok' } catch (e) { scris = e.message }
  await db.exec('ROLLBACK')
  const n = jurnal.find(m => m.startsWith(`PLAFON_EXTINS ${NUME}: plafon ${PLX} ms; ora serverului in Europe/Bucharest `))
  // ora serverului e tip time (cu fractiuni de secunda la momentul real); se compara HH:MM:SS
  if (eroare) {
    const m = /PLAFON_EXTINS_FEREASTRA: ora serverului in Europe\/Bucharest \((\d\d:\d\d:\d\d)(?:\.\d+)?\) e in afara ferestrei 16:00:00-06:00:00/.exec(eroare)
    return { in: false, ora: m ? m[1] : null, eroare, scris }
  }
  const m = n ? /Europe\/Bucharest (\d\d:\d\d:\d\d)(?:\.\d+)? in fereastra 16:00:00-06:00:00$/.exec(n) : null
  return { in: true, ora: m ? m[1] : null, notice: n, scris }
}

const db = new PGlite()
// 1. textul real, pe ora reala a serverului (momentul BEGIN, citit din server in aceeasi tranzactie pentru comparatie)
{
  await db.exec('BEGIN')
  const { rows } = await db.query('SELECT floor(extract(epoch from transaction_timestamp()))::bigint::text AS e')
  let eroare = null; const j = []
  try { await db.exec(SQL, { onNotice: n => j.push(n.message) }) } catch (e) { eroare = e.message }
  await db.exec('ROLLBACK')
  const h = oraBash(rows[0].e)
  const inBash = execFileSync('bash', ['-c', '. "$1"; if ag_fereastra_in "$2"; then echo in; else echo afara; fi', '_', LIB, h], { encoding: 'utf8' }).trim()
  const oraServer = eroare ? (/\((\d\d:\d\d:\d\d)(?:\.\d+)?\) e in afara/.exec(eroare) || [])[1] : (/Bucharest (\d\d:\d\d:\d\d)(?:\.\d+)? in fereastra/.exec(j.join('\n')) || [])[1]
  ok((inBash === 'in') === !eroare, `textul real la ora reala: biblioteca spune „${inBash}” (${h}), serverul ${eroare ? 'REFUZA (PLAFON_EXTINS_FEREASTRA)' : 'accepta (NOTICE PLAFON_EXTINS)'}`)
  ok(oraServer === h, `ora serverului (${oraServer}) = ora bibliotecii (${h}) pentru acelasi moment (tzdata PostgreSQL vs regula UE in bash)`)
  ok(!eroare || /PLAFON_EXTINS_FEREASTRA/.test(eroare), 'refuzul (daca e) poarta eticheta PLAFON_EXTINS_FEREASTRA')
}
// 2. momente fixe: transaction_timestamp() inlocuit exact o data
const FIX = [
  ['2026-07-15 18:30:00+00', '21:30:00', true, 'vara (EEST), in fereastra'],
  ['2026-07-15 14:30:00+00', '17:30:00', true, 'vara (EEST), dupa program (in UTC ar fi 14:30, in afara)'],
  ['2026-01-15 14:00:00+00', '16:00:00', true, 'granita de inceput, iarna (EET)'],
  ['2026-01-15 13:59:59+00', '15:59:59', false, 'o secunda inaintea ferestrei, iarna'],
  ['2026-07-15 13:00:00+00', '16:00:00', true, 'granita de inceput, vara (EEST)'],
  ['2026-07-15 12:59:59+00', '15:59:59', false, 'o secunda inaintea ferestrei, vara'],
  ['2026-01-15 19:00:00+00', '21:00:00', true, 'vechea granita (21:00), acum in fereastra'],
  ['2026-01-15 18:59:59+00', '20:59:59', true, 'o secunda inaintea vechii granite, acum in fereastra'],
  ['2026-03-29 12:59:59+00', '15:59:59', false, 'ziua trecerii la ora de vara, inaintea ferestrei'],
  ['2026-03-29 13:00:00+00', '16:00:00', true, 'ziua trecerii la ora de vara, granita de inceput'],
  ['2026-10-25 13:59:59+00', '15:59:59', false, 'ziua trecerii la ora de iarna, inaintea ferestrei'],
  ['2026-10-25 14:00:00+00', '16:00:00', true, 'ziua trecerii la ora de iarna, granita de inceput'],
  ['2027-03-28 12:59:59+00', '15:59:59', false, 'ziua trecerii la ora de vara 2027, inaintea ferestrei'],
  ['2027-03-28 13:00:00+00', '16:00:00', true, 'ziua trecerii la ora de vara 2027, granita de inceput'],
  ['2027-10-31 13:59:59+00', '15:59:59', false, 'ziua trecerii la ora de iarna 2027, inaintea ferestrei'],
  ['2027-10-31 14:00:00+00', '16:00:00', true, 'ziua trecerii la ora de iarna 2027, granita de inceput'],
  ['2026-01-15 03:59:59+00', '05:59:59', true, 'ultima secunda a ferestrei'],
  ['2026-01-15 04:00:00+00', '06:00:00', false, 'granita de sfarsit (exclusa)'],
  ['2026-11-22 12:00:00+00', '14:00:00', false, 'ziua de lucru (masuratoarea din 22.11)'],
  ['2026-03-29 00:59:59+00', '02:59:59', true, 'ultima secunda inaintea trecerii la ora de vara'],
  ['2026-03-29 01:00:00+00', '04:00:00', true, 'prima secunda a orei de vara (02:59:59 -> 04:00:00)'],
  ['2026-10-25 00:59:59+00', '03:59:59', true, 'ultima secunda a orei de vara'],
  ['2026-10-25 01:00:00+00', '03:00:00', true, 'prima secunda a orei de iarna (03:59:59 -> 03:00:00)'],
  ['2027-03-28 01:00:00+00', '04:00:00', true, 'trecerea la ora de vara 2027'],
  ['2027-10-31 00:59:59+00', '03:59:59', true, 'ultima secunda a orei de vara 2027'],
  ['2025-12-31 22:00:00+00', '00:00:00', true, 'miezul noptii (fereastra trece peste el)'],
]
const DIN = 'pg_catalog.transaction_timestamp()'
ok(SQL.split(DIN).length === 2, 'transaction_timestamp() apare exact o data in text (inlocuirea de test e fara ambiguitate)')
const cuMoment = (text, m) => text.replace(DIN, `'${m}'::pg_catalog.timestamptz`)
for (const [m, ora, inF, et] of FIX) {
  const r = await pas(db, cuMoment(SQL, m))
  const e = Math.floor(Date.parse(m.replace(' ', 'T').replace('+00', 'Z')) / 1000)
  const hb = oraBash(e)
  ok(r.ora === ora && r.in === inF, `${m} => server ${r.ora} ${r.in ? 'in' : 'afara'} (asteptat ${ora} ${inF ? 'in' : 'afara'}): ${et}`)
  ok(hb === ora, `  biblioteca (regula UE, bash) pentru acelasi moment: ${hb}`)
  ok(r.scris === (r.in ? 'ok' : r.scris) && (r.in || /current transaction is aborted/.test(r.scris)), `  ${r.in ? 'pasul nu lasa tranzactia anulata' : 'exceptia anuleaza tranzactia (nimic comis dupa ea)'}`)
}
// 3. nimic ramas: niciun obiect in pg_temp / public, nicio setare schimbata
{
  const inainte = (await db.query("SELECT count(*)::int AS n FROM pg_class WHERE relnamespace IN (pg_my_temp_schema(), 'public'::regnamespace)")).rows[0].n
  const tz0 = (await db.query('SHOW TimeZone')).rows[0].TimeZone
  await pas(db, cuMoment(SQL, FIX[0][0]))
  const dupa = (await db.query("SELECT count(*)::int AS n FROM pg_class WHERE relnamespace IN (pg_my_temp_schema(), 'public'::regnamespace)")).rows[0].n
  const tz1 = (await db.query('SHOW TimeZone')).rows[0].TimeZone
  ok(inainte === dupa && tz0 === tz1, `nimic ramas dupa pas (obiecte ${inainte} -> ${dupa}, TimeZone ${tz0} -> ${tz1})`)
}
// 4. mutantii textului (fiecare aplicat exact o data): verdictul se schimba pe cazul care il deosebeste
const MUT = [
  ['OR -> AND (ambele conditii cerute)', '::pg_catalog.time OR v_ora OPERATOR', '::pg_catalog.time AND v_ora OPERATOR', '2026-07-15 18:30:00+00', true],
  ['>= -> > (16:00:00 exclus)', "OPERATOR(pg_catalog.>=) '16:00:00'", "OPERATOR(pg_catalog.>) '16:00:00'", '2026-01-15 14:00:00+00', true],
  ['< -> <= (06:00:00 inclus)', "OPERATOR(pg_catalog.<) '06:00:00'", "OPERATOR(pg_catalog.<=) '06:00:00'", '2026-01-15 04:00:00+00', false],
  ['fusul UTC in loc de Europe/Bucharest', "AT TIME ZONE 'Europe/Bucharest'", "AT TIME ZONE 'UTC'", '2026-07-15 14:30:00+00', true],
  ['granita de inceput 15:00:00', "'16:00:00'::pg_catalog.time", "'15:00:00'::pg_catalog.time", '2026-01-15 13:59:59+00', false],
  ['granita de inceput 21:00:00 (vechea valoare)', "'16:00:00'::pg_catalog.time", "'21:00:00'::pg_catalog.time", '2026-01-15 14:00:00+00', true],
]
for (const [et, din, in_, m, asteptatOriginal] of MUT) {
  if (SQL.split(din).length !== 2) { ok(false, `mutantul „${et}”: textul '${din}' nu apare exact o data`); continue }
  const r0 = await pas(db, cuMoment(SQL, m)), r1 = await pas(db, cuMoment(SQL.replace(din, in_), m))
  ok(r0.in === asteptatOriginal && r1.in !== r0.in, `mutantul „${et}” PRINS la ${m}: original ${r0.in ? 'in' : 'afara'}, mutant ${r1.in ? 'in' : 'afara'}`)
}

// 5. runda 20: pasul de ZI (ag_zi_sql) cu pg_locks / pg_stat_activity false
console.log('--- 5. pasul de zi (ZI_CU_ACORD), pg_locks / pg_stat_activity inlocuite cu tabele false ---')
const bashIn = (cmd, input, ...a) => execFileSync('bash', ['-c', `. "$1"; shift; ${cmd} "$@"`, '_', LIB, ...a], { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] })
const REF = '01.12.2026 Razvan (chat)'
const ZI_SQL = bashIn(`ag_zi_sql 20990101a_zi "${REF}" 5`, 'public.zi_a\npublic.zi_b\npublic.zi_noua\npublic.zi_v\n')
ok(ZI_SQL.includes('DO $zi_cu_acord$') && ZI_SQL.includes(`v_ref pg_catalog.text := '${REF}';`), 'textul pasului de zi generat de biblioteca')
const L_DIN = 'pg_catalog.pg_locks', A_DIN = 'pg_catalog.pg_stat_activity'
ok(ZI_SQL.split(L_DIN).length === 4 && ZI_SQL.split(A_DIN).length === 2, 'pg_locks apare exact de 3 ori, pg_stat_activity exact o data (inlocuirea e fara ambiguitate)')
const cuFalse = t => t.split(L_DIN).join('pg_temp.f_locks').split(A_DIN).join('pg_temp.f_activity')
await db.exec(`CREATE TABLE public.zi_a (id int); CREATE TABLE public.zi_b (id int); CREATE TABLE public.zi_alt (id int); CREATE TABLE public.zi_a_copil () INHERITS (public.zi_a); CREATE TABLE public.zi_text (t text);
  CREATE TABLE public.zi_vb (id int); CREATE VIEW public.zi_v AS SELECT id FROM public.zi_vb;
  CREATE TEMP TABLE f_locks (locktype text, database oid, relation oid, pid int, mode text, granted boolean);
  CREATE TEMP TABLE f_activity (datname name, pid int, backend_type text, xact_start timestamptz, state text, application_name text);
  CREATE ROLE zi_rol_fara NOSUPERUSER; CREATE ROLE zi_rol_stats NOSUPERUSER; GRANT pg_read_all_stats TO zi_rol_stats;
  GRANT SELECT ON pg_temp.f_locks, pg_temp.f_activity TO zi_rol_fara, zi_rol_stats; GRANT USAGE ON SCHEMA public TO zi_rol_fara, zi_rol_stats;`)
const EU = (await db.query('SELECT pg_backend_pid()::int AS p, (SELECT oid FROM pg_database WHERE datname = current_database()) AS db')).rows[0]
const OID = async r => (await db.query(`SELECT '${r}'::regclass::oid AS o`)).rows[0].o
const O = { a: await OID('public.zi_a'), b: await OID('public.zi_b'), alt: await OID('public.zi_alt'), cat: await OID('pg_catalog.pg_authid'),
  cls: await OID('pg_catalog.pg_class'), copil: await OID('public.zi_a_copil'), vb: await OID('public.zi_vb'),
  toast: (await db.query("SELECT reltoastrelid AS o FROM pg_class WHERE oid = 'public.zi_text'::regclass")).rows[0].o }
ok(Number(O.toast) > 0, 'tabela toast a unei relatii a aplicatiei exista (pg_toast)')
const ALT = EU.p + 1, ALT2 = EU.p + 2, ALTA_DB = Number(EU.db) + 1000
// scenariul: randuri in f_locks ([database, relation, pid, mode, granted]) si f_activity ([datname|null = alta baza, pid, backend_type, varsta s, state])
async function pasZi(text, locks, act, rol) {
  await db.exec('TRUNCATE pg_temp.f_locks, pg_temp.f_activity')
  for (const [dbo, rel, pid, mode, granted, tip] of locks)
    await db.query('INSERT INTO pg_temp.f_locks VALUES ($1, $2, $3, $4, $5, $6)', [tip || 'relation', dbo, rel, pid, mode, granted])
  for (const [dn, pid, bt, varsta, state] of act)
    await db.query(`INSERT INTO pg_temp.f_activity VALUES (${dn === null ? "'alta_baza'" : 'current_database()'}, $1, $2, clock_timestamp() - make_interval(secs => $3), $4, 'proba')`, [pid, bt, varsta, state])
  const jurnal = []; let eroare = null
  await db.exec('BEGIN')
  if (rol) await db.exec(`SET LOCAL ROLE ${rol}`)
  try { await db.exec(text, { onNotice: n => jurnal.push(n.message) }) } catch (e) { eroare = e.message }
  let scris = null
  try { await db.exec('CREATE TEMP TABLE t_dupa_zi (x int)'); scris = 'ok' } catch (e) { scris = e.message }
  await db.exec('ROLLBACK')
  const n = jurnal.find(m => m.startsWith('ZI_CU_ACORD '))
  return { in: !eroare, eroare, notice: n || null, scris }
}
const CAZ = [
  ['liber', [], [], null, true, null],
  ['lock tinut de alt pid pe zi_a (ACCESS SHARE)', [[EU.db, O.a, ALT, 'AccessShareLock', true]], [], null, false, /ZI_SESIUNI_ACTIVE: 1 lock-uri .*tinut/],
  ['lock ASTEPTAT de alt pid pe zi_b', [[EU.db, O.b, ALT, 'AccessExclusiveLock', false]], [], null, false, /ZI_SESIUNI_ACTIVE: 1 lock-uri .*asteptat/],
  ['lock al propriului pid pe zi_a', [[EU.db, O.a, EU.p, 'AccessExclusiveLock', true]], [], null, true, null],
  ['lock pe zi_a in ALTA baza', [[ALTA_DB, O.a, ALT, 'AccessShareLock', true]], [], null, true, null],
  ['tranzactie straina de 10 s cu lock pe zi_alt (afara setului)', [[EU.db, O.alt, ALT, 'RowExclusiveLock', true]], [[1, ALT, 'client backend', 10, 'active']], null, false, /ZI_TRANZACTII_VECHI: 1 tranzactii .*mai vechi de 5 s/],
  ['tranzactie straina de 10 s, idle in transaction, lock pe zi_alt', [[EU.db, O.alt, ALT2, 'AccessShareLock', true]], [[1, ALT2, 'client backend', 10, 'idle in transaction']], null, false, /ZI_TRANZACTII_VECHI/],
  // observatorul real: AccessShareLock pe pg_class (baza curenta) si pe pg_authid (catalog PARTAJAT => database 0) + virtualxid-ul propriu
  ['tranzactie straina de 10 s DOAR cu AccessShareLock pe cataloage (observatorul)', [[0, O.cat, ALT, 'AccessShareLock', true], [EU.db, O.cls, ALT, 'AccessShareLock', true], [null, null, ALT, 'ExclusiveLock', true, 'virtualxid']], [[1, ALT, 'client backend', 10, 'active']], null, true, null],
  ['tranzactie straina de 2 s cu lock pe zi_alt (sub prag)', [[EU.db, O.alt, ALT, 'RowExclusiveLock', true]], [[1, ALT, 'client backend', 2, 'active']], null, true, null],
  // sesiunea in ALTA baza (datname), lock-ul ei vazut pe o relatie cu acelasi oid in baza curenta (filtrul bazei la sesiuni e cel care o exclude)
  ['tranzactie veche in ALTA baza', [[EU.db, O.alt, ALT, 'RowExclusiveLock', true]], [[null, ALT, 'client backend', 10, 'active']], null, true, null],
  ['autovacuum worker de 10 s cu lock pe zi_alt', [[EU.db, O.alt, ALT, 'ShareUpdateExclusiveLock', true]], [[1, ALT, 'autovacuum worker', 10, 'active']], null, true, null],
  ['rol fara pg_read_all_stats', [], [], 'zi_rol_fara', false, /ZI_FARA_DREPT_STATS: rolul zi_rol_fara/],
  ['rol cu pg_read_all_stats', [], [], 'zi_rol_stats', true, null],
  // r2 (Jakarinos r1 P1-3): exceptia e DOAR profilul cititorului de cataloage; orice alt lock al unei tranzactii vechi = refuz
  ['tranzactie veche cu advisory lock, fara relatii', [[EU.db, null, ALT, 'ExclusiveLock', true, 'advisory'], [null, null, ALT, 'ExclusiveLock', true, 'virtualxid']], [[1, ALT, 'client backend', 10, 'active']], null, false, /ZI_TRANZACTII_VECHI/],
  ['tranzactie veche doar cu virtualxid (BEGIN lasat deschis)', [[null, null, ALT, 'ExclusiveLock', true, 'virtualxid']], [[1, ALT, 'client backend', 10, 'idle in transaction']], null, false, /ZI_TRANZACTII_VECHI/],
  ['cititor de cataloage + advisory lock', [[EU.db, O.cls, ALT, 'AccessShareLock', true], [EU.db, null, ALT, 'ExclusiveLock', true, 'advisory']], [[1, ALT, 'client backend', 10, 'active']], null, false, /ZI_TRANZACTII_VECHI/],
  ['tranzactie veche cu RowExclusiveLock pe pg_catalog', [[EU.db, O.cls, ALT, 'RowExclusiveLock', true]], [[1, ALT, 'client backend', 10, 'active']], null, false, /ZI_TRANZACTII_VECHI/],
  ['tranzactie veche cu AccessShareLock ASTEPTAT pe pg_catalog', [[EU.db, O.cls, ALT, 'AccessShareLock', false]], [[1, ALT, 'client backend', 10, 'active']], null, false, /ZI_TRANZACTII_VECHI/],
  ['cititor de cataloage care a si scris (transactionid)', [[EU.db, O.cls, ALT, 'AccessShareLock', true], [null, null, ALT, 'ExclusiveLock', true, 'transactionid']], [[1, ALT, 'client backend', 10, 'active']], null, false, /ZI_TRANZACTII_VECHI/],
  ['tranzactie veche cu AccessShareLock pe toast-ul unei relatii a aplicatiei (pg_toast)', [[EU.db, O.toast, ALT, 'AccessShareLock', true]], [[1, ALT, 'client backend', 10, 'active']], null, false, /ZI_TRANZACTII_VECHI/],
  // r2 (P1-2): descendentii relatiilor din set (LOCK TABLE fara ONLY ii blocheaza) - lock pe COPIL, nu pe parinte
  // r3 (Jakarinos r2 P1-3): LOCK pe o vedere blocheaza si relatiile ei sursa
  ['lock tinut de alt pid pe SURSA vederii zi_v (zi_vb)', [[EU.db, O.vb, ALT, 'RowExclusiveLock', true]], [], null, false, /ZI_SESIUNI_ACTIVE: 1 lock-uri .*zi_vb/],
  ['lock tinut de alt pid pe DESCENDENTUL lui zi_a', [[EU.db, O.copil, ALT, 'RowExclusiveLock', true]], [], null, false, /ZI_SESIUNI_ACTIVE: 1 lock-uri .*zi_a_copil/],
]
const caz = et => CAZ.findIndex(c => c[0] === et)
const ZI_F = cuFalse(ZI_SQL)
for (const [et, locks, act, rol, inA, rx] of CAZ) {
  const r = await pasZi(ZI_F, locks, act, rol)
  ok(r.in === inA && (!rx || rx.test(r.eroare || '')), `${et}: ${r.in ? 'ok' : 'REFUZ'} (asteptat ${inA ? 'ok' : 'REFUZ'})${r.eroare ? ' — ' + r.eroare.slice(0, 160) : ''}`)
  if (inA) ok(r.notice && r.notice.startsWith(`ZI_CU_ACORD ${REF} | ora serverului in Europe/Bucharest 20`) && r.notice.includes('| verificare: ok (relatii verificate: public.zi_a, public.zi_b, public.zi_v; relatii derivate incluse (descendenti, surse ale vederilor): 2; inexistente, create de migrare: public.zi_noua;'), `  NOTICE ZI_CU_ACORD cu referinta, ora, relatiile verificate / inexistente`)
  ok(r.in ? r.scris === 'ok' : /current transaction is aborted/.test(r.scris), `  ${r.in ? 'pasul nu lasa tranzactia anulata' : 'exceptia anuleaza tranzactia (nimic comis dupa ea)'}`)
}
{
  const inainte = (await db.query("SELECT count(*)::int AS n FROM pg_class WHERE relnamespace IN (pg_my_temp_schema(), 'public'::regnamespace)")).rows[0].n
  await pasZi(ZI_F, [], [], null)
  const dupa = (await db.query("SELECT count(*)::int AS n FROM pg_class WHERE relnamespace IN (pg_my_temp_schema(), 'public'::regnamespace)")).rows[0].n
  ok(inainte === dupa, `nimic ramas dupa pasul de zi (obiecte ${inainte} -> ${dupa})`)
}
// mutantii pasului de zi: fiecare inlocuire exact o data; verdictul se schimba pe cazul care il deosebeste
const MUT_ZI = [
  ['fara excluderea propriului pid', '\n     AND l.pid IS DISTINCT FROM pg_catalog.pg_backend_pid();', ';', 'lock al propriului pid pe zi_a'],
  ['doar lock-urile tinute', 'AND l.pid IS DISTINCT FROM pg_catalog.pg_backend_pid();', 'AND l.pid IS DISTINCT FROM pg_catalog.pg_backend_pid() AND l.granted;', 'lock ASTEPTAT de alt pid pe zi_b'],
  ['pragul inversat (tranzactiile vechi scapa)', 'a.xact_start OPERATOR(pg_catalog.<) (', 'a.xact_start OPERATOR(pg_catalog.>) (', 'tranzactie straina de 10 s cu lock pe zi_alt (afara setului)'],
  ['fara filtrul client backend', "\n     AND a.backend_type OPERATOR(pg_catalog.=) 'client backend'", '', 'autovacuum worker de 10 s cu lock pe zi_alt'],
  ['fara filtrul bazei la sesiuni', 'a.datname OPERATOR(pg_catalog.=) pg_catalog.current_database() AND ', '', 'tranzactie veche in ALTA baza'],
  ['fara filtrul bazei la lock-uri', 'l.database OPERATOR(pg_catalog.=) v_db AND ', '', 'lock pe zi_a in ALTA baza'],
  ['dreptul neverificat', "pg_catalog.pg_has_role(current_user, 'pg_read_all_stats', 'USAGE')", 'true', 'rol fara pg_read_all_stats'],
  ['pragul 1 in loc de 5', 'v_sec pg_catalog.int4 := 5;', 'v_sec pg_catalog.int4 := 1;', 'tranzactie straina de 2 s cu lock pe zi_alt (sub prag)'],
  // r2: excluderea cititorului de cataloage, piesa cu piesa
  ['fara exceptia cititorului (observatorul refuzat)', "NOT (EXISTS (SELECT 1 FROM pg_catalog.pg_locks k WHERE", "NOT (FALSE AND EXISTS (SELECT 1 FROM pg_catalog.pg_locks k WHERE", 'tranzactie straina de 10 s DOAR cu AccessShareLock pe cataloage (observatorul)'],
  ['cataloagele partajate (database 0) neacceptate', ' OR k.database OPERATOR(pg_catalog.=) 0::pg_catalog.oid', '', 'tranzactie straina de 10 s DOAR cu AccessShareLock pe cataloage (observatorul)'],
  ['advisory acceptat ca virtualxid', "k.locktype OPERATOR(pg_catalog.=) 'virtualxid'", "k.locktype OPERATOR(pg_catalog.=) ANY (ARRAY['virtualxid', 'advisory'])", 'cititor de cataloage + advisory lock'],
  ['fara cerinta unui lock de relatie (BEGIN deschis acceptat)', "k.locktype OPERATOR(pg_catalog.=) 'relation')\n", "k.locktype OPERATOR(pg_catalog.=) 'relation' OR TRUE)\n", 'tranzactie veche doar cu virtualxid (BEGIN lasat deschis)'],
  ['orice mod pe cataloage', "k.mode OPERATOR(pg_catalog.=) 'AccessShareLock' AND ", '', 'tranzactie veche cu RowExclusiveLock pe pg_catalog'],
  ['si lock-urile asteptate pe cataloage', "'AccessShareLock' AND k.granted", "'AccessShareLock'", 'tranzactie veche cu AccessShareLock ASTEPTAT pe pg_catalog'],
  ['orice tip de lock pe cataloage (transactionid)', "OR (k.locktype OPERATOR(pg_catalog.=) 'relation' AND k.mode", "OR k.locktype OPERATOR(pg_catalog.=) 'transactionid' OR (k.locktype OPERATOR(pg_catalog.=) 'relation' AND k.mode", 'cititor de cataloage care a si scris (transactionid)'],
  ['pg_toast in exceptie', "ANY (ARRAY['pg_catalog', 'information_schema']", "ANY (ARRAY['pg_catalog', 'pg_toast', 'information_schema']", 'tranzactie veche cu AccessShareLock pe toast-ul unei relatii a aplicatiei (pg_toast)'],
  ['fara sursele vederilor', 'r.ev_class OPERATOR(pg_catalog.=) d.oid', 'FALSE', 'lock tinut de alt pid pe SURSA vederii zi_v (zi_vb)'],
  ['fara descendenti', 'i.inhparent OPERATOR(pg_catalog.=) d.oid', 'FALSE', 'lock tinut de alt pid pe DESCENDENTUL lui zi_a'],
]
for (const [et, din, in_, ce] of MUT_ZI) {
  if (ZI_SQL.split(din).length !== 2) { ok(false, `mutantul de zi „${et}”: textul '${din}' nu apare exact o data`); continue }
  const k = caz(ce)
  if (k < 0) { ok(false, `mutantul de zi „${et}”: cazul '${ce}' nu exista`); continue }
  const [cet, locks, act, rol, inA] = CAZ[k]
  const r0 = await pasZi(ZI_F, locks, act, rol), r1 = await pasZi(cuFalse(ZI_SQL.replace(din, in_)), locks, act, rol)
  ok(r0.in === inA && r1.in !== r0.in, `mutantul de zi „${et}” PRINS pe „${cet}”: original ${r0.in ? 'ok' : 'REFUZ'}, mutant ${r1.in ? 'ok' : 'REFUZ'}${r1.eroare ? ' — ' + r1.eroare.slice(0, 120) : ''}`)
}
await db.close()
if (esecuri) { console.log(`ESEC: ${esecuri} verificari picate`); process.exit(1) }
console.log('TOTUL OK test_plafon_extins_local')
