// Proba locala a migrarii 20270318a (ceasul Marketing porneste si pentru clipuri / incercari intrerupte) pe PGlite - NU atinge nicio baza
// reala si nu face niciun apel HTTP (net.http_post e un inregistrator; secretul din Vault e o valoare de test).
// Rulare: node supabase/tests/pglite/20270318a_marketing_cron_local.mjs [t1|t2|t3|t4|t5 ...]   (fara argumente = toate)
// PGlite: in .tmp/pglite (npm install --prefix .tmp/pglite @electric-sql/pglite@0.4.6; .tmp e ignorat de git) sau PGLITE_DIR=<folder>.
// Baza: aceeasi pornire ca 20270312a (postgres NOSUPERUSER + BYPASSRLS, rolurile API, drepturile implicite Supabase) + un schelet minim:
//   marketing_postari (coloanele citite de ceas, CHECK-ul de stari din 20270315a), vault.decrypted_secrets, net.http_post simulat,
//   apoi functia de AZI exact ca in exportul productiei (corpul din revenire, md5 0554897d...; drepturi postgres + service_role).
//   t1  functia de azi NU porneste pentru clipuri (defectul); migrarea prin runner; aceeasi functie (oid, DEFINER, search_path, ACL);
//       matricea de cazuri (asteptari scrise aici, independent de corp) ca service_role si ca postgres; forma apelului neschimbata
//   t2  anon / authenticated nu o pot rula; revenirea = corpul de azi (comportamentul vechi); a doua revenire refuzata; reaplicare;
//       a doua aplicare, aplicarea fara marcaj, corp de azi diferit (deriva), drepturi diferite -> refuz, nimic schimbat
//   t3  mutanti pe migrare (fiecare slabeste O regula, cu amprenta recalculata ca sa se aplice): matricea trebuie sa pice pe fiecare;
//       un mutant fara amprenta recalculata e refuzat de postconditie
//   t4  proba de clona (supabase/tests/20270318a_marketing_cron_clipuri_clona.sql) pe PGlite: trece dupa migrare, refuza inainte;
//       mutant al corpului instalat -> refuz
//   t5  revenirea refuza un corp schimbat dupa aplicare (deriva) si drepturi largite
// Iesire: linii "OK ..." / "NU ..." si la final "VERDICT ... esec=<n>"; cod 1 la orice esec.
import { createHash } from 'node:crypto'
import { citeste, bazaChat, caRunner } from './20270312a_chat_web_baza.mjs'

process.on('uncaughtException', e => { console.log('EROARE NEASTEPTATA: ' + e.message); process.exit(1) })
process.on('unhandledRejection', e => { console.log('EROARE NEASTEPTATA: ' + (e && e.message)); process.exit(1) })
const alese = process.argv.slice(2)
const ruleaza = t => alese.length === 0 || alese.includes(t)
let esec = 0, n = 0
const ok = (c, m) => { n++; if (c) console.log('OK  ' + m); else { esec++; console.log('NU  ' + m) } }
const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')

const NUME = '20270318a_marketing_cron_clipuri'
const MIG = citeste(`supabase/migrations/${NUME}.sql`), REV = citeste(`supabase/revenire/${NUME}_ROLLBACK.sql`)
const CLONA = citeste(`supabase/tests/${NUME}_clona.sql`)
const aplica = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME + '_ROLLBACK', text, o)
const corpDin = t => { const i = t.indexOf('CREATE OR REPLACE FUNCTION public.marketing_cron_tick()'); const a = t.indexOf('AS $$', i) + 5; return t.slice(a, t.indexOf('$$;', a)) }
const CORP_VECHI = corpDin(REV), CORP_NOU = corpDin(MIG)
const MD5_VECHI = '0554897d02c068007c5a7783b5765004'   // exportul productiei (dump-ul clonei 176), sursa independenta de fisierele PR-ului
const URL_EDGE = 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/meta-publish'

const SCHELET = `
CREATE TABLE public.marketing_postari (
  id bigserial PRIMARY KEY,
  status text NOT NULL DEFAULT 'ciorna',
  programat_la timestamp with time zone,
  publicare_inceput_la timestamp with time zone,
  CONSTRAINT marketing_postari_status_lista CHECK (status IN ('ciorna', 'aprobata', 'in_publicare', 'in_procesare', 'de_verificat', 'publicata', 'eroare', 'anulata')));
CREATE SCHEMA vault;
CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
INSERT INTO vault.decrypted_secrets VALUES ('MARKETING_CRON_SECRET', 'secret-de-test'), ('ALT_SECRET', 'alt');
CREATE SCHEMA net;
CREATE TABLE net.apeluri (id bigserial, url text, body jsonb, headers jsonb, timeout_ms integer);
CREATE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds integer DEFAULT 5000)
  RETURNS bigint LANGUAGE sql AS $f$ INSERT INTO net.apeluri (url, body, headers, timeout_ms) VALUES (url, body, headers, timeout_milliseconds) RETURNING id $f$;
REVOKE ALL ON SCHEMA net, vault FROM PUBLIC;
-- alte functii din public (postconditia migrarii le cere neschimbate)
CREATE FUNCTION public.marketing_cron_secret() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
  AS $f$ SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'MARKETING_CRON_SECRET' LIMIT 1 $f$;
REVOKE ALL ON FUNCTION public.marketing_cron_secret() FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.fn_alta() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;
-- functia de AZI, ca in export (CREATE + REVOKE ALL FROM PUBLIC + GRANT service_role; drepturile implicite ale platformei retrase)
CREATE FUNCTION public.marketing_cron_tick() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$${CORP_VECHI}$$;
REVOKE ALL ON FUNCTION public.marketing_cron_tick() FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON FUNCTION public.marketing_cron_tick() TO service_role;
`
async function baza() { const db = await bazaChat({ schelet: SCHELET }); await db.exec('RESET ROLE'); return db }

// matricea: [nume, status, programat_la relativ, publicare_inceput_la relativ, apeluri asteptate DUPA migrare, apeluri cu functia de azi]
const CAZURI = [
  ['nimic', null, null, null, 0, 0],
  ['aprobata scadenta', 'aprobata', '-1 minute', null, 1, 1],
  ['aprobata viitoare', 'aprobata', '1 hour', null, 0, 0],
  ['aprobata fara ora', 'aprobata', null, null, 0, 0],
  ['in_procesare proaspat', 'in_procesare', null, '-1 minute', 1, 0],
  ['in_procesare 2 h (postarea 10)', 'in_procesare', null, '-2 hours', 1, 0],
  ['in_procesare 24h30', 'in_procesare', null, '-24 hours -30 minutes', 1, 0],
  ['in_procesare fix 25h (plafon)', 'in_procesare', null, '-25 hours', 0, 0],
  ['in_procesare 26h', 'in_procesare', null, '-26 hours', 0, 0],
  ['in_publicare 5 min', 'in_publicare', null, '-5 minutes', 0, 0],
  ['in_publicare fix 15 min (prag)', 'in_publicare', null, '-15 minutes', 0, 0],
  ['in_publicare 16 min', 'in_publicare', null, '-16 minutes', 1, 0],
  ['in_publicare 24h', 'in_publicare', null, '-24 hours', 1, 0],
  ['in_publicare fix 25h', 'in_publicare', null, '-25 hours', 0, 0],
  ['in_publicare 26h', 'in_publicare', null, '-26 hours', 0, 0],
  ['de_verificat proaspat', 'de_verificat', null, '-1 minute', 0, 0],
  ['publicata', 'publicata', '-1 hour', '-1 hour', 0, 0],
  ['eroare', 'eroare', '-1 hour', '-1 hour', 0, 0],
  ['ciorna', 'ciorna', '-1 hour', null, 0, 0],
  ['clip in_procesare 26h + aprobata scadenta', ['in_procesare', 'aprobata'], [null, '-1 minute'], ['-26 hours', null], 1, 1],
]
const lit = v => v == null ? 'NULL' : `now() + interval '${v}'`
// un caz: o tranzactie (now() comun intre INSERT si apel = praguri exacte), apelul ca `rol`, numarul de apeluri + ultimul apel; ROLLBACK
async function cheama(db, c, rol = 'service_role') {
  const [, st, pr, inc] = c
  const randuri = st == null ? [] : (Array.isArray(st) ? st.map((s, i) => [s, pr[i], inc[i]]) : [[st, pr, inc]])
  await db.exec('RESET ROLE')
  await db.exec('BEGIN; DELETE FROM net.apeluri; DELETE FROM public.marketing_postari;')
  try {
    for (const [s, p, i] of randuri) await db.exec(`INSERT INTO public.marketing_postari (status, programat_la, publicare_inceput_la) VALUES ('${s}', ${lit(p)}, ${lit(i)})`)
    await db.exec(`SET LOCAL ROLE ${rol}`)
    await db.exec('SELECT public.marketing_cron_tick()')
    await db.exec('RESET ROLE')
    const r = (await db.query("SELECT count(*)::int AS n, (SELECT row_to_json(a) FROM net.apeluri a ORDER BY id DESC LIMIT 1) AS ultim FROM net.apeluri")).rows[0]
    return r
  } finally { await db.exec('ROLLBACK') }
}
async function matrice(db, coloana, eticheta, rol) {
  let rau = []
  for (const c of CAZURI) {
    const r = await cheama(db, c, rol)
    const astept = c[coloana]
    if (r.n !== astept) rau.push(`${c[0]}: ${r.n} (asteptat ${astept})`)
    if (r.n === 1) {
      const u = r.ultim
      if (u.url !== URL_EDGE || JSON.stringify(u.body) !== '{"actiune":"publica_programate"}' || u.timeout_ms !== 120000
          || u.headers['x-marketing-secret'] !== 'secret-de-test' || u.headers['Content-Type'] !== 'application/json') rau.push(`${c[0]}: forma apelului`)
    }
  }
  if (eticheta) ok(rau.length === 0, `${eticheta}: ${CAZURI.length} cazuri${rau.length ? ' -> ' + rau.join('; ') : ''}`)
  return rau
}
async function fn(db) {
  await db.exec('RESET ROLE')
  return (await db.query(`SELECT p.oid::int AS oid, md5(replace(p.prosrc, chr(13), '')) AS md5, p.prosecdef AS definer, pg_get_userbyid(p.proowner) AS owner,
      p.proconfig::text AS config, p.provolatile AS vol, (SELECT array_agg(x ORDER BY x) FROM (SELECT pg_get_userbyid(a.grantee) || '|' || a.privilege_type AS x
        FROM aclexplode(p.proacl) a) q)::text AS acl
    FROM pg_proc p WHERE p.oid = 'public.marketing_cron_tick()'::regprocedure`)).rows[0]
}
const refuza = async (f, re) => { try { await f(); return 'NU A REFUZAT' } catch (e) { return re.test(e.message) ? true : e.message } }
const cuAmprenta = text => { const c = corpDin(text); return text.replace(/c_nou CONSTANT text := '[0-9a-f]{32}'/, `c_nou CONSTANT text := '${md5(c)}'`) }
const muteaza = (text, din, in_) => { const k = text.split(din).length - 1; if (k !== 1) throw new Error(`mutant: "${din}" apare de ${k} ori`); return text.replace(din, in_) }

if (ruleaza('t1')) {
  const db = await baza()
  const f0 = await fn(db)
  ok(f0.md5 === MD5_VECHI && md5(CORP_VECHI) === MD5_VECHI, `t1 functia de azi = exportul productiei (md5 ${f0.md5})`)
  ok(f0.acl === '{postgres|EXECUTE,service_role|EXECUTE}', `t1 drepturile de azi ${f0.acl}`)
  await matrice(db, 5, 't1 functia de AZI: porneste doar pentru postarile aprobate scadente (clipurile raman fara ceas = defectul)')
  const jurnal = await aplica(db)
  ok(true, 't1 migrarea aplicata prin runner' + (jurnal.length ? ` (${jurnal.length} mesaje)` : ''))
  const f1 = await fn(db)
  ok(f1.oid === f0.oid && f1.owner === 'postgres' && f1.definer === true && f1.config === f0.config && f1.vol === 'v' && f1.acl === f0.acl,
    `t1 aceeasi functie: oid ${f1.oid}, DEFINER, proprietar ${f1.owner}, ${f1.config}, ACL ${f1.acl}`)
  ok(f1.md5 === md5(CORP_NOU), `t1 corpul instalat = cel din migrare (md5 ${f1.md5})`)
  await matrice(db, 4, 't1 DUPA migrare, ca service_role', 'service_role')
  await matrice(db, 4, 't1 DUPA migrare, ca postgres (cron)', 'postgres')
  const urme = (await db.query("SELECT (SELECT count(*)::int FROM net.apeluri) AS a, (SELECT count(*)::int FROM public.marketing_postari) AS p, current_setting('gazpet.mk318_oid', true) AS g")).rows[0]
  ok(urme.a === 0 && urme.p === 0 && (urme.g == null || urme.g === ''), 't1 aplicarea nu a scris date si nu a facut apeluri; marcajele sterse')
}

if (ruleaza('t2')) {
  const db = await baza()
  await aplica(db)
  for (const rol of ['anon', 'authenticated']) {
    const r = await refuza(async () => { await db.exec('BEGIN'); try { await db.exec(`SET LOCAL ROLE ${rol}`); await db.exec('SELECT public.marketing_cron_tick()') } finally { await db.exec('ROLLBACK') } }, /permission denied/)
    ok(r === true, `t2 ${rol} nu poate rula ceasul (${r})`)
  }
  await revino(db)
  let f = await fn(db)
  ok(f.md5 === MD5_VECHI && f.acl === '{postgres|EXECUTE,service_role|EXECUTE}', 't2 revenirea = corpul si drepturile de azi')
  await matrice(db, 5, 't2 dupa revenire: comportamentul de azi')
  let r = await refuza(() => revino(db), /nu e cea livrata de 20270318a/)
  ok(r === true, `t2 a doua revenire refuzata (${r})`)
  await aplica(db)
  f = await fn(db)
  ok(f.md5 === md5(CORP_NOU), 't2 reaplicarea dupa revenire')
  await matrice(db, 4, 't2 dupa reaplicare')
  r = await refuza(() => aplica(db), /nu e in forma de azi/)
  ok(r === true, `t2 a doua aplicare refuzata (${r})`)
  await revino(db)
  r = await refuza(() => aplica(db, MIG, { marcaj: false }), /garda start invalida/)
  ok(r === true && (await fn(db)).md5 === MD5_VECHI, `t2 aplicarea fara marcajul runner-ului refuzata, nimic schimbat (${r})`)
  // deriva: corpul de azi diferit (un spatiu in plus) / drepturi largite / coloana lipsa -> refuz, nimic schimbat
  await db.exec(`CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$${CORP_VECHI} $$`)
  r = await refuza(() => aplica(db), /nu e in forma de azi/)
  ok(r === true, `t2 corpul de azi schimbat (deriva) -> refuz (${r})`)
  await db.exec(`CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$${CORP_VECHI}$$`)
  await db.exec('GRANT EXECUTE ON FUNCTION public.marketing_cron_tick() TO authenticated')
  r = await refuza(() => aplica(db), /drepturile pe marketing_cron_tick nu sunt cele de azi/)
  ok(r === true && (await fn(db)).md5 === MD5_VECHI, `t2 drepturi largite -> refuz, corpul neatins (${r})`)
  await db.exec('REVOKE EXECUTE ON FUNCTION public.marketing_cron_tick() FROM authenticated')
  await db.exec(`CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public', 'pg_temp' AS $$${CORP_VECHI}$$`)
  r = await refuza(() => aplica(db), /nu e in forma de azi/)
  ok(r === true, `t2 functia de azi fara SECURITY DEFINER -> refuz (${r})`)
  await db.exec(`CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$${CORP_VECHI}$$`)
  await db.exec('ALTER TABLE public.marketing_postari RENAME COLUMN publicare_inceput_la TO inceput_vechi')
  r = await refuza(() => aplica(db), /nu are coloanele din 20270315a/)
  ok(r === true, `t2 fara coloana publicare_inceput_la (20270315a neaplicata) -> refuz (${r})`)
  await db.exec('ALTER TABLE public.marketing_postari RENAME COLUMN inceput_vechi TO publicare_inceput_la')
  await aplica(db)
  ok((await fn(db)).md5 === md5(CORP_NOU), 't2 dupa readucerea starii de azi, aplicarea trece')
}

if (ruleaza('t3')) {
  const MUTANTI = [
    ['fara clipurile in_procesare', "     AND NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_procesare' AND publicare_inceput_la > now() - interval '25 hours')\n", ''],
    ['fara incercarile in_publicare', "     AND NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_publicare' AND publicare_inceput_la < now() - interval '15 minutes'\n                       AND publicare_inceput_la > now() - interval '25 hours') THEN RETURN; END IF;", ' THEN RETURN; END IF;'],
    ['clipuri fara plafon', "status = 'in_procesare' AND publicare_inceput_la > now() - interval '25 hours'", "status = 'in_procesare'"],
    ['plafon clipuri 26 h', "status = 'in_procesare' AND publicare_inceput_la > now() - interval '25 hours'", "status = 'in_procesare' AND publicare_inceput_la > now() - interval '26 hours'"],
    ['plafon clipuri inclusiv (>=)', "status = 'in_procesare' AND publicare_inceput_la > now()", "status = 'in_procesare' AND publicare_inceput_la >= now()"],
    ['in_publicare fara plafon', "                       AND publicare_inceput_la > now() - interval '25 hours') THEN", '                       ) THEN'],
    ['prag in_publicare inclusiv (<=)', "publicare_inceput_la < now() - interval '15 minutes'", "publicare_inceput_la <= now() - interval '15 minutes'"],
    ['prag in_publicare 10 min', "interval '15 minutes'", "interval '10 minutes'"],
    ['prag in_publicare 20 min', "interval '15 minutes'", "interval '20 minutes'"],
    ['OR in loc de AND (orice clip)', "     AND NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_procesare'", "     OR NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_procesare'"],
    ['conditia aprobata slabita (fara ora)', "status = 'aprobata' AND programat_la IS NOT NULL AND programat_la <= now())\n     -- 20270318a", "status = 'aprobata')\n     -- 20270318a"],
    ['de_verificat in loc de in_procesare', "status = 'in_procesare' AND", "status = 'de_verificat' AND"],
  ]
  for (const [nume, din, in_] of MUTANTI) {
    const db = await baza()
    let text
    try { text = cuAmprenta(muteaza(MIG, din, in_)) } catch (e) { ok(false, `t3 mutant "${nume}" INVALID: ${e.message}`); continue }
    try { await aplica(db, text) } catch (e) { ok(false, `t3 mutant "${nume}" INVALID (nu se aplica): ${e.message}`); continue }
    const rau = await matrice(db, 4, null)
    ok(rau.length > 0, `t3 mutant "${nume}" prins: ${rau.slice(0, 2).join('; ')}`)
  }
  // un corp schimbat fara amprenta recalculata e refuzat de postconditie (nimic aplicat)
  const db = await baza()
  const r = await refuza(() => aplica(db, muteaza(MIG, "interval '15 minutes'", "interval '10 minutes'")), /nu are corpul \/ atributele livrate/)
  ok(r === true && (await fn(db)).md5 === MD5_VECHI, `t3 corp schimbat cu amprenta veche -> postconditia refuza, functia de azi ramane (${r})`)
  // o migrare care ar atinge si alta functie din public e refuzata de postconditie
  const r2 = await refuza(() => aplica(db, muteaza(MIG, 'DO $post$', 'CREATE OR REPLACE FUNCTION public.fn_alta() RETURNS integer LANGUAGE sql AS $f$ SELECT 2 $f$;\nDO $post$')), /alte functii din public s-au schimbat/)
  ok(r2 === true && (await fn(db)).md5 === MD5_VECHI, `t3 alta functie din public schimbata in aceeasi tranzactie -> refuz (${r2})`)
}

if (ruleaza('t4')) {
  const fara = CLONA.split('\n').filter(l => !l.startsWith('\\')).join('\n')
  const ruleazaClona = async db => { const note = []; await db.exec('RESET ROLE'); try { await db.exec(fara, { onNotice: x => note.push(x.message) }) } catch (e) { try { await db.exec('ROLLBACK') } catch { /* anulata */ } return { eroare: e.message, note } } return { eroare: null, note } }
  const db = await baza()
  let r = await ruleazaClona(db)
  ok(r.eroare && /20270318a nu e aplicata/.test(r.eroare), `t4 proba de clona refuza inainte de migrare (${r.eroare})`)
  await aplica(db)
  r = await ruleazaClona(db)
  const okuri = r.note.filter(x => x.startsWith('OK '))
  ok(r.eroare === null && r.note.includes('PROBA_20270318a_GATA') && okuri.length === 18, `t4 proba de clona trece dupa migrare (${okuri.length} OK)${r.eroare ? ' ' + r.eroare : ''}`)
  const urme = (await db.query("SELECT (SELECT count(*)::int FROM net.apeluri) AS a, (SELECT count(*)::int FROM pg_class WHERE relname LIKE 'mk318%') AS t")).rows[0]
  ok(urme.a === 0 && urme.t === 0, 't4 proba nu a facut apeluri prin net.http_post si nu a lasat obiecte')
  // mutant al corpului instalat (pe langa migrare): proba il refuza pe md5
  await db.exec(`CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$${CORP_NOU.replace("interval '15 minutes'", "interval '10 minutes'")}$$`)
  r = await ruleazaClona(db)
  ok(r.eroare && /nu e aplicata/.test(r.eroare), `t4 corp instalat schimbat -> proba refuza (${r.eroare})`)
  // mutant al probei: asteptarea unui caz schimbata -> proba pica (tabelul de cazuri chiar e verificat)
  const db2 = await baza(); await aplica(db2)
  const mut = fara.replace("('in_procesare 26h',                    'in_procesare',  NULL, interval '-26 hours', 0)", "('in_procesare 26h',                    'in_procesare',  NULL, interval '-26 hours', 1)")
  ok(mut !== fara, 't4 mutantul probei se aplica')
  const note = []; let er = null
  try { await db2.exec(mut, { onNotice: x => note.push(x.message) }) } catch (e) { er = e.message; try { await db2.exec('ROLLBACK') } catch { /* */ } }
  ok(er && /in_procesare 26h/.test(er), `t4 proba cu o asteptare gresita pica (${er})`)
}

if (ruleaza('t5')) {
  const db = await baza()
  await aplica(db)
  await db.exec(`CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$${CORP_NOU} $$`)
  let r = await refuza(() => revino(db), /nu e cea livrata de 20270318a/)
  ok(r === true, `t5 revenirea refuza un corp schimbat dupa aplicare (${r})`)
  await db.exec(`CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$${CORP_NOU}$$`)
  await db.exec('GRANT EXECUTE ON FUNCTION public.marketing_cron_tick() TO anon')
  r = await refuza(() => revino(db), /nu e cea livrata de 20270318a/)
  ok(r === true && (await fn(db)).md5 === md5(CORP_NOU), `t5 revenirea refuza drepturi largite, nimic schimbat (${r})`)
  await db.exec('REVOKE EXECUTE ON FUNCTION public.marketing_cron_tick() FROM anon')
  r = await refuza(() => revino(db, REV, { marcaj: false }), /garda start invalida/)
  ok(r === true, `t5 revenirea fara marcaj refuzata (${r})`)
  await revino(db)
  ok((await fn(db)).md5 === MD5_VECHI, 't5 revenirea trece pe forma livrata')
}

console.log(`VERDICT 20270318a verificari=${n} esec=${esec}`)
process.exit(esec ? 1 : 0)
