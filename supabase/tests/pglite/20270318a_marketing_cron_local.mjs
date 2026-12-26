// Proba locala a migrarii 20270318a (ceasul Marketing porneste si pentru clipuri / incercari intrerupte; inchiderea locala la 25 h) pe
// PGlite - NU atinge nicio baza reala si nu face niciun apel HTTP (net.http_post e un inregistrator; secretul din Vault e o valoare de test).
// Rulare: node supabase/tests/pglite/20270318a_marketing_cron_local.mjs [t1|t2|t3|t4|t5|t6 ...]   (fara argumente = toate)
// PGlite: in .tmp/pglite (npm install --prefix .tmp/pglite @electric-sql/pglite@0.4.6; .tmp e ignorat de git) sau PGLITE_DIR=<folder>.
// Baza: stiva REALA a modulului - pornirea 20270312a (postgres NOSUPERUSER + BYPASSRLS, rolurile API, drepturile implicite Supabase) +
//   scheletul exportului (supabase/tests/20270315a_marketing_schelet.sql) + migrarea 20270315a prin runner (trigger-ul de reguli, CHECK-urile
//   de stare / incercare / clip, politicile), plus vault.decrypted_secrets, net.http_post simulat si functia de AZI exact ca in exportul
//   productiei (corpul din revenire, md5 0554897d...; drepturi postgres + service_role). Randurile de proba trec prin trigger si CHECK-uri.
//   t1  functia de azi NU porneste pentru clipuri (defectul); migrarea prin runner; aceeasi functie (oid, DEFINER, search_path, ACL);
//       matricea de cazuri (apeluri + starea fiecarui rand dupa tick; asteptari scrise aici, independent de corp) ca service_role si postgres;
//       aceeasi matrice cu inchiderea refuzata de o regula de proba: tick-ul nu pica (WARNING), plafonul din conditie opreste apelurile
//   t2  anon / authenticated nu o pot rula; revenirea = corpul de azi (comportamentul vechi); a doua revenire refuzata; reaplicare;
//       a doua aplicare, aplicarea fara marcaj, corp de azi diferit (deriva), drepturi diferite, coloana lipsa, RLS FORCE -> refuz
//   t3  mutanti pe migrare (fiecare slabeste O regula, cu amprenta recalculata ca sa se aplice): matricea (obisnuita sau cu inchiderea
//       refuzata) trebuie sa pice pe fiecare;
//       un mutant fara amprenta recalculata e refuzat de postconditie
//   t4  proba de clona (supabase/tests/20270318a_marketing_cron_clipuri_clona.sql) pe PGlite: trece dupa migrare, refuza inainte;
//       mutant al corpului instalat / al asteptarilor probei -> refuz
//   t5  revenirea refuza un corp schimbat dupa aplicare (deriva) si drepturi largite
//   t6  lotul mare (r1 Jakarinos P1): 200 de clipuri santier + 1 clip liber (fisierul sters intre timp) pornite deodata, ceasul simulat la
//       10 min (varsta creste cu 10 min / tick) pana la 26 h; meta-publish simulat stricat (nu raspunde) si partial (20 / apel, rotatie pe
//       updated_at, plafon 24 h): toate ajung la om cel tarziu la tick-ul de 25 h, apoi niciun apel; codul clipului si incercarea raman;
//       mutantul fara inchiderea locala lasa clipuri in_procesare fara ceas
//   t7  recuperarea la esec, tick cu tick (tranzactia lui, ca pg_cron): (a) un rand refuzat de o regula -> restul lotului la om, publicarea
//       programata pleaca, WARNING cu id-ul la fiecare tick; (b) coada pg_net pica -> inchiderile din acelasi tick raman scrise (WARNING),
//       iar fara inchideri eroarea merge mai departe ca azi; 6 mutanti ai blocurilor de exceptie / relansarii prinsi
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
const MIG315 = citeste('supabase/migrations/20270315a_marketing_drepturi_media.sql'), SCHELET315 = citeste('supabase/tests/20270315a_marketing_schelet.sql')
const aplica = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME + '_ROLLBACK', text, o)
const corpDin = t => { const i = t.indexOf('CREATE OR REPLACE FUNCTION public.marketing_cron_tick()'); const a = t.indexOf('AS $$', i) + 5; return t.slice(a, t.indexOf('$$;', a)) }
const CORP_VECHI = corpDin(REV), CORP_NOU = corpDin(MIG)
const MD5_VECHI = '0554897d02c068007c5a7783b5765004'   // exportul productiei (dump-ul clonei 176), sursa independenta de fisierele PR-ului
const URL_EDGE = 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/meta-publish'

// peste scheletul 20270315a (care are deja marketing_cron_secret): Vault, pg_net simulat, o alta functie din public, ceasul de AZI
const EXTRA = `
CREATE SCHEMA vault;
CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
INSERT INTO vault.decrypted_secrets VALUES ('MARKETING_CRON_SECRET', 'secret-de-test'), ('ALT_SECRET', 'alt');
CREATE SCHEMA net;
CREATE TABLE net.apeluri (id bigserial, url text, body jsonb, headers jsonb, timeout_ms integer);
CREATE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds integer DEFAULT 5000)
  RETURNS bigint LANGUAGE sql AS $f$ INSERT INTO net.apeluri (url, body, headers, timeout_ms) VALUES (url, body, headers, timeout_milliseconds) RETURNING id $f$;
REVOKE ALL ON SCHEMA net, vault FROM PUBLIC;
CREATE FUNCTION public.fn_alta() RETURNS integer LANGUAGE sql AS $f$ SELECT 1 $f$;
-- functia de AZI, ca in export (CREATE + REVOKE ALL FROM PUBLIC + GRANT service_role; drepturile implicite ale platformei retrase)
CREATE FUNCTION public.marketing_cron_tick() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$${CORP_VECHI}$$;
REVOKE ALL ON FUNCTION public.marketing_cron_tick() FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON FUNCTION public.marketing_cron_tick() TO service_role;
`
async function baza() {
  const db = await bazaChat({ schelet: SCHELET315 + EXTRA })
  await db.exec('RESET ROLE')
  await db.exec("INSERT INTO public.sites (name) VALUES ('Santier proba')")
  await caRunner(db, '20270315a_marketing_drepturi_media', MIG315)
  await db.exec('RESET ROLE')
  return db
}

// matricea: [nume, status, programat_la relativ, publicare_inceput_la relativ, apeluri DUPA migrare, apeluri cu functia de azi,
//            randurile inchise local DUPA migrare (true / false, sau lista pentru cazurile cu mai multe randuri)]
const CAZURI = [
  ['nimic', null, null, null, 0, 0, false],
  ['aprobata scadenta', 'aprobata', '-1 minute', null, 1, 1, false],
  ['aprobata viitoare', 'aprobata', '1 hour', null, 0, 0, false],
  ['aprobata fara ora', 'aprobata', null, null, 0, 0, false],
  ['in_procesare proaspat', 'in_procesare', null, '-1 minute', 1, 0, false],
  ['in_procesare 2 h (postarea 10)', 'in_procesare', null, '-2 hours', 1, 0, false],
  ['in_procesare 24h30', 'in_procesare', null, '-24 hours -30 minutes', 1, 0, false],
  ['in_procesare 25h - 1s', 'in_procesare', null, '-24 hours -59 minutes -59 seconds', 1, 0, false],
  ['in_procesare fix 25h (plafon)', 'in_procesare', null, '-25 hours', 0, 0, true],
  ['in_procesare 26h', 'in_procesare', null, '-26 hours', 0, 0, true],
  ['in_procesare 30 de zile', 'in_procesare', null, '-30 days', 0, 0, true],
  ['in_publicare 5 min', 'in_publicare', null, '-5 minutes', 0, 0, false],
  ['in_publicare fix 15 min (prag)', 'in_publicare', null, '-15 minutes', 0, 0, false],
  ['in_publicare 16 min', 'in_publicare', null, '-16 minutes', 1, 0, false],
  ['in_publicare 24h', 'in_publicare', null, '-24 hours', 1, 0, false],
  ['in_publicare fix 25h', 'in_publicare', null, '-25 hours', 0, 0, true],
  ['in_publicare 26h', 'in_publicare', null, '-26 hours', 0, 0, true],
  ['de_verificat proaspat', 'de_verificat', null, '-1 minute', 0, 0, false],
  ['de_verificat 26h (neatins)', 'de_verificat', null, '-26 hours', 0, 0, false],
  ['publicata 26h (neatinsa)', 'publicata', '-26 hours', '-26 hours', 0, 0, false],
  ['eroare 26h (neatinsa)', 'eroare', '-26 hours', '-26 hours', 0, 0, false],
  ['ciorna', 'ciorna', '-1 hour', null, 0, 0, false],
  ['clip in_procesare 26h + aprobata scadenta', ['in_procesare', 'aprobata'], [null, '-1 minute'], ['-26 hours', null], 1, 1, [true, false]],
  ['in_publicare 26h + clip proaspat', ['in_publicare', 'in_procesare'], [null, null], ['-26 hours', '-1 minute'], 1, 0, [true, false]],
]
const lit = v => v == null ? 'NULL' : `now() + interval '${v}'`
// semnatura asteptata a unui rand dupa tick: stare / mesaj (v = cel vechi, c = inchis clip, p = inchis publicare) / codul clipului / updated_at
const semn = (st, inchis) => inchis
  ? `de_verificat/${st === 'in_procesare' ? 'c' : 'p'}/${st === 'in_procesare' ? 'f' : '-'}/u1/i`
  : `${st}/v/${st === 'in_procesare' ? 'f' : '-'}/u0/${['in_publicare', 'in_procesare', 'de_verificat'].includes(st) ? 'i' : '-'}`
const SEMN_SQL = `string_agg(status || '/' || CASE WHEN eroare = 'vechi' THEN 'v' WHEN eroare LIKE 'Clipul a fost trimis la Facebook, dar in 24 de ore%NU se retrimite singur%' THEN 'c'
    WHEN eroare LIKE 'Publicarea s-a intrerupt%NU se retrimite singura%' THEN 'p' ELSE '?' END || '/' || CASE WHEN fb_video_id IS NULL THEN '-' ELSE 'f' END || '/'
    || CASE WHEN updated_at = '2000-01-01' THEN 'u0' WHEN updated_at = now() THEN 'u1' ELSE 'u?' END || '/' || CASE WHEN publicare_incercare IS NULL THEN '-' ELSE 'i' END, ',' ORDER BY id)`
// un rand de proba prin trigger-ul si CHECK-urile reale (ca server): santier 1, incercare + cod de clip unde forma o cere
const insereaza = (st, p, i) => `INSERT INTO public.marketing_postari (site_id, status, programat_la, publicare_inceput_la, publicare_incercare, fb_video_id, eroare, updated_at)
  VALUES (1, '${st}', ${lit(p)}, ${lit(i)}, ${['in_publicare', 'in_procesare', 'de_verificat'].includes(st) ? 'gen_random_uuid()' : 'NULL'},
          ${st === 'in_procesare' ? 'gen_random_uuid()::text' : 'NULL'}, 'vechi', '2000-01-01')`
// un caz: o tranzactie (now() comun intre INSERT si apel = praguri exacte), apelul ca `rol`, apelurile + starea randurilor; ROLLBACK
async function cheama(db, c, rol = 'service_role') {
  const [, st, pr, inc] = c
  const randuri = st == null ? [] : (Array.isArray(st) ? st.map((s, i) => [s, pr[i], inc[i]]) : [[st, pr, inc]])
  await db.exec('RESET ROLE')
  await db.exec('BEGIN; DELETE FROM net.apeluri; DELETE FROM public.marketing_postari;')
  try {
    for (const [s, p, i] of randuri) await db.exec(insereaza(s, p, i))
    await db.exec(`SET LOCAL ROLE ${rol}`)
    const note = []
    await db.exec('SELECT public.marketing_cron_tick()', { onNotice: x => note.push(x.message) })
    await db.exec('RESET ROLE')
    return { ...(await db.query(`SELECT (SELECT count(*)::int FROM net.apeluri) AS n, (SELECT row_to_json(a) FROM net.apeluri a ORDER BY id DESC LIMIT 1) AS ultim,
      (SELECT ${SEMN_SQL} FROM public.marketing_postari) AS semn`)).rows[0], note }
  } finally { await db.exec('ROLLBACK') }
}
// o regula noua (trigger de proba) care refuza trecerea in de_verificat: inchiderea locala esueaza -> ceasul trebuie sa mearga mai departe
// (WARNING), iar plafonul din conditie tine incercarile expirate in afara apelurilor
const REFUZ_ON = `CREATE FUNCTION public.zz_proba_refuz() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'refuz de proba'; END $f$;
CREATE TRIGGER zz_proba_refuz BEFORE UPDATE ON public.marketing_postari FOR EACH ROW WHEN (NEW.status = 'de_verificat' AND OLD.status <> 'de_verificat')
  EXECUTE FUNCTION public.zz_proba_refuz();`
const REFUZ_OFF = 'DROP TRIGGER zz_proba_refuz ON public.marketing_postari; DROP FUNCTION public.zz_proba_refuz();'
// coloana 4 = dupa migrare (cu inchiderea locala), 5 = functia de azi (nimic nu se inchide); refuz = inchiderea refuzata de o regula
async function matrice(db, coloana, eticheta, rol, { refuz = false } = {}) {
  const rau = []
  if (refuz) { await db.exec('RESET ROLE'); await db.exec(REFUZ_ON) }
  try {
    for (const c of CAZURI) await cazMatrice(db, c, coloana, rol, refuz, rau)
  } finally { if (refuz) { await db.exec('RESET ROLE'); await db.exec(REFUZ_OFF) } }
  if (eticheta) ok(rau.length === 0, `${eticheta}: ${CAZURI.length} cazuri${rau.length ? ' -> ' + rau.join('; ') : ''}`)
  return rau
}
async function cazMatrice(db, c, coloana, rol, refuz, rau) {
  {
    let r
    try { r = await cheama(db, c, rol) } catch (e) { rau.push(`${c[0]}: tick-ul a picat (${e.message})`); return }
    const astept = c[coloana]
    if (r.n !== astept) rau.push(`${c[0]}: ${r.n} apeluri (asteptat ${astept})`)
    if (r.n === 1) {
      const u = r.ultim
      if (u.url !== URL_EDGE || JSON.stringify(u.body) !== '{"actiune":"publica_programate"}' || u.timeout_ms !== 120000
          || u.headers['x-marketing-secret'] !== 'secret-de-test' || u.headers['Content-Type'] !== 'application/json') rau.push(`${c[0]}: forma apelului`)
    }
    if (c[1] != null) {
      const sts = Array.isArray(c[1]) ? c[1] : [c[1]]
      const inch = coloana === 4 && !refuz ? (Array.isArray(c[6]) ? c[6] : [c[6]]) : sts.map(() => false)
      const asteptat = sts.map((s, i) => semn(s, inch[i])).join(',')
      if (r.semn !== asteptat) rau.push(`${c[0]}: randuri ${r.semn} (asteptat ${asteptat})`)
      // inchiderea refuzata se vede in jurnal (WARNING), doar cand era ceva de inchis
      const deInchis = coloana === 4 && (Array.isArray(c[6]) ? c[6] : [c[6]]).some(Boolean)
      const avert = r.note.some(x => /^20270318a marketing_cron_tick: [1-9][0-9]* incercari expirate NU au putut fi date omului \(id:( [0-9]+)+\), 0 inchise$/.test(x))
      if (refuz && avert !== deInchis) rau.push(`${c[0]}: WARNING ${avert} (asteptat ${deInchis})`)
    }
  }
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
const muteaza = (text, din, in_, aparitii = 1) => { const k = text.split(din).length - 1; if (k !== aparitii) throw new Error(`mutant: "${din}" apare de ${k} ori (asteptat ${aparitii})`); return text.split(din).join(in_) }
// textele exacte din corp pe care le ating mutantii si probele (daca s-ar schimba, mutantii ies INVALID, nu trec pe tacute)
const EXPIRAT = "status IN ('in_procesare', 'in_publicare') AND publicare_inceput_la <= now() - interval '25 hours'"
const BLOC_EXC_RAND = "    EXCEPTION WHEN OTHERS THEN\n      v_refuzate := v_refuzate + 1;\n      IF v_refuzate <= 20 THEN v_ids := v_ids || ' ' || v_r.id; END IF;\n"
const RAISE_REFUZ = "    RAISE WARNING '20270318a marketing_cron_tick: % incercari expirate NU au putut fi date omului (id:%), % inchise', v_refuzate, v_ids, v_inchise;"
const RELANSARE = '    IF v_inchise = 0 THEN RAISE; END IF;\n'
const BLOC_EXC_APEL = "  EXCEPTION WHEN OTHERS THEN\n" + RELANSARE + "    RAISE WARNING '20270318a marketing_cron_tick: apelul nu a putut fi pus in coada (%); cele % inchideri locale raman', SQLSTATE, v_inchise;\n"

if (ruleaza('t1')) {
  const db = await baza()
  const f0 = await fn(db)
  ok(f0.md5 === MD5_VECHI && md5(CORP_VECHI) === MD5_VECHI, `t1 functia de azi = exportul productiei (md5 ${f0.md5})`)
  ok(f0.acl === '{postgres|EXECUTE,service_role|EXECUTE}', `t1 drepturile de azi ${f0.acl}`)
  await matrice(db, 5, 't1 functia de AZI: porneste doar pentru postarile aprobate scadente (clipurile raman fara ceas = defectul)')
  const jurnal = await aplica(db)
  ok(true, 't1 migrarea aplicata prin runner (peste 20270315a)' + (jurnal.length ? ` (${jurnal.length} mesaje)` : ''))
  const f1 = await fn(db)
  ok(f1.oid === f0.oid && f1.owner === 'postgres' && f1.definer === true && f1.config === f0.config && f1.vol === 'v' && f1.acl === f0.acl,
    `t1 aceeasi functie: oid ${f1.oid}, DEFINER, proprietar ${f1.owner}, ${f1.config}, ACL ${f1.acl}`)
  ok(f1.md5 === md5(CORP_NOU), `t1 corpul instalat = cel din migrare (md5 ${f1.md5})`)
  await matrice(db, 4, 't1 DUPA migrare, ca service_role (apeluri + inchiderea locala prin trigger-ul / CHECK-urile reale)', 'service_role')
  await matrice(db, 4, 't1 DUPA migrare, ca postgres (cron)', 'postgres')
  await matrice(db, 4, 't1 DUPA migrare, inchiderea refuzata de o regula: tick-ul nu pica (WARNING), plafonul din conditie opreste apelurile', 'postgres', { refuz: true })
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
  await matrice(db, 5, 't2 dupa revenire: comportamentul de azi (nicio inchidere)')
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
  // deriva: corpul de azi diferit (un spatiu in plus) / drepturi largite / INVOKER / coloana lipsa / RLS FORCE -> refuz, nimic schimbat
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
  await db.exec('ALTER TABLE public.marketing_postari RENAME COLUMN eroare TO eroare_veche')
  r = await refuza(() => aplica(db), /nu are coloanele din 20270315a/)
  ok(r === true, `t2 fara coloana eroare (scrisa de inchidere) -> refuz (${r})`)
  await db.exec('ALTER TABLE public.marketing_postari RENAME COLUMN eroare_veche TO eroare')
  await db.exec('ALTER TABLE public.marketing_postari FORCE ROW LEVEL SECURITY')
  r = await refuza(() => aplica(db), /nu ar vedea toate randurile/)
  ok(r === true && (await fn(db)).md5 === MD5_VECHI, `t2 RLS FORCE pe marketing_postari (inchiderea ar vedea 0 randuri) -> refuz (${r})`)
  await db.exec('ALTER TABLE public.marketing_postari NO FORCE ROW LEVEL SECURITY')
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
    ['de_verificat in loc de in_procesare (ceas)', "status = 'in_procesare' AND publicare_inceput_la >", "status = 'de_verificat' AND publicare_inceput_la >"],
    // inchiderea locala (selectia rand cu rand + UPDATE-ul pe rand); [nume, din, in, aparitii] - aparitii 2 = ambele locuri deodata
    ['fara inchiderea locala', `              WHERE ${EXPIRAT} ORDER BY id LOOP`, '              WHERE false ORDER BY id LOOP'],
    ['selectia strict (<)', `              WHERE ${EXPIRAT} ORDER BY id LOOP`, `              WHERE ${EXPIRAT.replace('<=', '<')} ORDER BY id LOOP`],
    ['UPDATE-ul strict (<)', `       WHERE id = v_r.id AND ${EXPIRAT};`, `       WHERE id = v_r.id AND ${EXPIRAT.replace('<=', '<')};`],
    ['inchiderea la 24 h', "publicare_inceput_la <= now() - interval '25 hours'", "publicare_inceput_la <= now() - interval '24 hours'", 2],
    ['inchiderea la 26 h', "publicare_inceput_la <= now() - interval '25 hours'", "publicare_inceput_la <= now() - interval '26 hours'", 2],
    ['inchiderea fara filtrul de stare', `${EXPIRAT}`, "publicare_inceput_la <= now() - interval '25 hours'", 2],
    ['inchiderea doar pentru clipuri', `${EXPIRAT}`, EXPIRAT.replace(", 'in_publicare'", ''), 2],
    ['inchiderea sterge codul clipului', "         SET status = 'de_verificat', updated_at = now(),", "         SET status = 'de_verificat', updated_at = now(), fb_video_id = NULL,"],
    ['inchiderea fara updated_at', "         SET status = 'de_verificat', updated_at = now(),", "         SET status = 'de_verificat',"],
    ['mesajele inversate', "             eroare = CASE WHEN status = 'in_procesare'", "             eroare = CASE WHEN status = 'in_publicare'"],
    ['inchiderea in eroare (reaprobabila)', "         SET status = 'de_verificat', updated_at = now(),", "         SET status = 'eroare', updated_at = now(),"],
    ['fara blocul de exceptie pe rand (un refuz opreste ceasul)', BLOC_EXC_RAND, ''],
    ['refuzurile fara WARNING', RAISE_REFUZ, '    NULL;'],
  ]
  for (const [nume, din, in_, aparitii] of MUTANTI) {
    const db = await baza()
    let text
    try { text = cuAmprenta(muteaza(MIG, din, in_, aparitii)) } catch (e) { ok(false, `t3 mutant "${nume}" INVALID: ${e.message}`); continue }
    try { await aplica(db, text) } catch (e) { ok(false, `t3 mutant "${nume}" INVALID (nu se aplica): ${e.message}`); continue }
    // prins de matricea obisnuita SAU de cea cu inchiderea refuzata (plasa din conditie)
    const rau = [...await matrice(db, 4, null), ...await matrice(db, 4, null, 'postgres', { refuz: true })]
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
  const ruleazaClona = async (db, text = fara) => { const note = []; await db.exec('RESET ROLE'); try { await db.exec(text, { onNotice: x => note.push(x.message) }) } catch (e) { try { await db.exec('ROLLBACK') } catch { /* anulata */ } return { eroare: e.message, note } } return { eroare: null, note } }
  const db = await baza()
  let r = await ruleazaClona(db)
  ok(r.eroare && /20270318a nu e aplicata/.test(r.eroare), `t4 proba de clona refuza inainte de migrare (${r.eroare})`)
  await aplica(db)
  r = await ruleazaClona(db)
  const okuri = r.note.filter(x => x.startsWith('OK '))
  ok(r.eroare === null && r.note.includes('PROBA_20270318a_GATA') && okuri.length === 25, `t4 proba de clona trece dupa migrare (${okuri.length} OK)${r.eroare ? ' ' + r.eroare : ''}`)
  const urme = (await db.query("SELECT (SELECT count(*)::int FROM net.apeluri) AS a, (SELECT count(*)::int FROM pg_class WHERE relname LIKE 'mk318%') AS t, (SELECT count(*)::int FROM public.marketing_postari) AS p")).rows[0]
  ok(urme.a === 0 && urme.t === 0 && urme.p === 0, 't4 proba nu a facut apeluri prin net.http_post, nu a scris in marketing_postari si nu a lasat obiecte')
  // mutantii probei: asteptarea unui caz / a lotului schimbata -> proba pica (tabelul de cazuri si lotul chiar sunt verificate)
  for (const [nume, din, in_, re] of [
    ['apelurile unui caz', "('in_procesare 26h',                    'in_procesare',  NULL, interval '-26 hours', 0, 'de_verificat')", "('in_procesare 26h',                    'in_procesare',  NULL, interval '-26 hours', 1, 'de_verificat')", /in_procesare 26h/],
    ['starea unui caz', "('in_publicare 26h',                    'in_publicare',  NULL, interval '-26 hours', 0, 'de_verificat')", "('in_publicare 26h',                    'in_publicare',  NULL, interval '-26 hours', 0, 'in_publicare')", /in_publicare 26h/],
    ['lotul', "updated_at = now()) <> 230", "updated_at = now()) <> 229", /lotul de 230/],
    ['randul refuzat', "eroare LIKE '%NU se retrimite%') <> 49", "eroare LIKE '%NU se retrimite%') <> 50", /un rand refuzat a blocat lotul/],
    ['coada picata', "eroare LIKE '%NU se retrimite%') <> 10", "eroare LIKE '%NU se retrimite%') <> 9", /coada picata a anulat/],
  ]) {
    const mut = fara.replace(din, in_)
    if (mut === fara) { ok(false, `t4 mutantul probei "${nume}" nu se aplica`); continue }
    const rm = await ruleazaClona(db, mut)
    ok(rm.eroare && re.test(rm.eroare), `t4 proba cu asteptarea "${nume}" gresita pica (${rm.eroare})`)
  }
  // mutant al corpului instalat (pe langa migrare): proba il refuza pe md5
  await db.exec(`CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$${CORP_NOU.replace("interval '15 minutes'", "interval '10 minutes'")}$$`)
  r = await ruleazaClona(db)
  ok(r.eroare && /nu e aplicata/.test(r.eroare), `t4 corp instalat schimbat -> proba refuza (${r.eroare})`)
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

if (ruleaza('t6')) {
  const N = 200
  const CLIP_LIBER = '9001/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.mp4'
  // lotul pornit "acum" (varsta 0); un clip liber al carui fisier a fost sters din bucket intre timp (inchiderea nu cere fisierele); o
  // postare publicata veche, martor (nu se atinge)
  const pregatesteLot = async db => {
    await db.exec('RESET ROLE')
    await db.exec(`INSERT INTO public.marketing_postari (site_id, status, publicare_inceput_la, publicare_incercare, fb_video_id, eroare, updated_at)
      SELECT 1, 'in_procesare', now(), gen_random_uuid(), (100000 + g)::text, NULL, now() - g * interval '1 second' FROM generate_series(1, ${N}) g`)
    await db.exec(`INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('marketing-media', '${CLIP_LIBER}', '{"size": 1000, "mimetype": "video/mp4"}')`)
    await db.exec(`INSERT INTO public.marketing_postari (id, tip, titlu, text_postare, clip, status, publicare_inceput_la, publicare_incercare, fb_video_id)
      VALUES (9001, 'libera', 'Clip', 'Sarbatori fericite!', '${CLIP_LIBER}', 'in_procesare', now(), gen_random_uuid(), '999001')`)
    await db.exec("SET storage.allow_delete_query = 'true'; DELETE FROM storage.objects WHERE bucket_id = 'marketing-media'; RESET storage.allow_delete_query")
    await db.exec(`INSERT INTO public.marketing_postari (id, site_id, status, publicat_la, fb_post_id, eroare, updated_at) VALUES (9002, 1, 'publicata', now() - interval '40 hours', '1_9', 'martor', '2000-01-01')`)
    return (await db.query("SELECT md5(string_agg(id || ':' || publicare_incercare || ':' || fb_video_id, ',' ORDER BY id)) AS m FROM public.marketing_postari WHERE id <> 9002")).rows[0].m
  }
  // meta-publish simulat (ca service_role, prin trigger): 'stricat' = nu face nimic; 'partial' = cel mult 20 de clipuri / apel, cele mai demult
  // verificate intai (updated_at, id), peste 24 h -> de_verificat, altfel doar updated_at (rotatia)
  const edge = async (db, mod) => {
    if (mod === 'stricat') return
    await db.exec('BEGIN; SET LOCAL ROLE service_role;')
    await db.exec(`WITH lot AS (SELECT id, publicare_inceput_la < now() - interval '24 hours' AS expirat FROM public.marketing_postari
        WHERE status = 'in_procesare' ORDER BY updated_at, id LIMIT 20)
      UPDATE public.marketing_postari p SET status = CASE WHEN l.expirat THEN 'de_verificat' ELSE p.status END,
        eroare = CASE WHEN l.expirat THEN 'functia: plafon 24 h' ELSE p.eroare END, updated_at = clock_timestamp()
        FROM lot l WHERE p.id = l.id AND p.status = 'in_procesare'`)
    await db.exec('COMMIT')
  }
  // ceasul simulat: la fiecare pas varsta incercarilor creste cu 10 min (publicare_inceput_la mutat inapoi), apoi tick-ul (ca pg_cron), apoi functia
  const simuleaza = async (db, mod) => {
    const pasi = []
    for (let k = 1; k <= 157; k++) {
      await db.exec("RESET ROLE; UPDATE public.marketing_postari SET publicare_inceput_la = publicare_inceput_la - interval '10 minutes' WHERE id <> 9002; DELETE FROM net.apeluri;")
      await db.exec('SELECT public.marketing_cron_tick()')
      const apeluri = (await db.query('SELECT count(*)::int AS n FROM net.apeluri')).rows[0].n
      if (apeluri) await edge(db, mod)
      const st = (await db.query("SELECT count(*) FILTER (WHERE status = 'in_procesare')::int AS ramase, count(*) FILTER (WHERE eroare LIKE 'Clipul a fost trimis%')::int AS local, count(*) FILTER (WHERE eroare = 'functia: plafon 24 h')::int AS functia FROM public.marketing_postari")).rows[0]
      pasi.push({ k, varstaMin: 10 * k, apeluri, ...st })
    }
    return pasi
  }
  const verifica = async (db, mod, pasi, amprenta) => {
    const inainte24 = pasi.filter(p => p.varstaMin < 24 * 60)
    const dela25 = pasi.filter(p => p.varstaMin >= 25 * 60)
    const ultim = pasi[pasi.length - 1]
    ok(inainte24.every(p => p.ramase === N + 1 && p.apeluri === 1), `t6 ${mod}: pana la 24 h niciun clip inchis, ceasul cheama functia la fiecare tick (${inainte24.length} tick-uri)`)
    ok(dela25.every(p => p.ramase === 0 && p.apeluri === 0), `t6 ${mod}: de la tick-ul de 25 h niciun clip in prelucrare si niciun apel (${dela25.map(p => p.ramase + '/' + p.apeluri).join(' ')})`)
    ok(ultim.local + ultim.functia === N + 1, `t6 ${mod}: toate ${N + 1} clipurile la om (inchise local ${ultim.local}, de functie ${ultim.functia})`)
    const total = pasi.reduce((s, p) => s + p.apeluri, 0)
    ok(total === 149, `t6 ${mod}: ${total} apeluri in total (asteptat 149: 10 min .. 24 h 50 min)`)
    const randuri = (await db.query(`SELECT md5(string_agg(id || ':' || publicare_incercare || ':' || fb_video_id, ',' ORDER BY id)) AS m,
      (SELECT count(*)::int FROM public.marketing_postari WHERE id <> 9002 AND status <> 'de_verificat') AS altele,
      (SELECT row(status, eroare, updated_at = '2000-01-01')::text FROM public.marketing_postari WHERE id = 9002) AS martor FROM public.marketing_postari WHERE id <> 9002`)).rows[0]
    ok(randuri.m === amprenta && randuri.altele === 0 && randuri.martor === '(publicata,martor,t)', `t6 ${mod}: codul clipului si incercarea raman pe fiecare rand; martorul publicat neatins (${randuri.martor})`)
    return { ultim, total }
  }
  {
    const db = await baza(); await aplica(db)
    const a = await pregatesteLot(db)
    const v = await verifica(db, 'functia stricata', await simuleaza(db, 'stricat'), a)
    ok(v.ultim.local === N + 1, 't6 functia stricata: inchiderea locala le-a dus pe toate la om')
  }
  {
    const db = await baza(); await aplica(db)
    const a = await pregatesteLot(db)
    const v = await verifica(db, 'functia partiala (20 / apel)', await simuleaza(db, 'partial'), a)
    // in ora de rezerva functia vede cel mult 6 tick-uri x 20 = 120 de clipuri; restul lotului (>= 81) il inchide pasul local
    ok(v.ultim.functia > 0 && v.ultim.functia <= 120 && v.ultim.local >= N + 1 - 120, `t6 functia partiala: functia a dus ${v.ultim.functia} la om in ora de rezerva, restul de ${v.ultim.local} l-a inchis pasul local`)
  }
  {
    // mutantul fara inchiderea locala (cu amprenta recalculata): clipurile raman in_procesare peste 25 h, fara ceas (defectul P1)
    const db = await baza()
    await aplica(db, cuAmprenta(muteaza(MIG, `              WHERE ${EXPIRAT} ORDER BY id LOOP`, '              WHERE false ORDER BY id LOOP')))
    await pregatesteLot(db)
    const pasi = await simuleaza(db, 'partial')
    const ultim = pasi[pasi.length - 1]
    ok(ultim.ramase > 0 && ultim.apeluri === 0, `t6 mutant fara inchiderea locala: ${ultim.ramase} clipuri raman in prelucrare fara niciun apel (prins)`)
  }
}

if (ruleaza('t7')) {
  // r2 Jakarinos P1 (doua): (a) un rand refuzat nu anuleaza restul lotului; (b) o eroare SQL la secret / coada pg_net nu anuleaza
  // inchiderile din acelasi tick. Fiecare tick = tranzactia lui (ca pg_cron); se verifica ce a RAMAS scris dupa el.
  const tick = async db => {
    const note = []; let eroare = null
    await db.exec('RESET ROLE')
    try { await db.exec('SELECT public.marketing_cron_tick()', { onNotice: x => note.push(x.message) }) } catch (e) { eroare = e }
    return { note, eroare }
  }
  const stari = async db => (await db.query(`SELECT count(*) FILTER (WHERE status = 'de_verificat' AND eroare LIKE 'Clipul a fost trimis%')::int AS inchise,
      string_agg(id::text, ',' ORDER BY id) FILTER (WHERE status = 'in_procesare') AS ramase, (SELECT count(*)::int FROM net.apeluri) AS apeluri
    FROM public.marketing_postari`)).rows[0]
  const lot = async (db, n) => {
    await db.exec('RESET ROLE')
    await db.exec(`INSERT INTO public.marketing_postari (id, site_id, status, publicare_inceput_la, publicare_incercare, fb_video_id)
      SELECT g, 1, 'in_procesare', now() - interval '26 hours', gen_random_uuid(), (500000 + g)::text FROM generate_series(1, ${n}) g`)
    await db.exec("INSERT INTO public.marketing_postari (id, site_id, status, programat_la) VALUES (9100, 1, 'aprobata', now() - interval '1 minute')")
  }
  // (a) id 7 refuzat de o regula de proba; restul lotului de 50 + publicarea programata
  const probaRefuz = async db => {
    const rau = []
    await lot(db, 50)
    await db.exec(`CREATE FUNCTION public.zz_refuz7() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'refuz de proba'; END $f$;
      CREATE TRIGGER zz_refuz7 BEFORE UPDATE ON public.marketing_postari FOR EACH ROW WHEN (OLD.id = 7 AND NEW.status = 'de_verificat') EXECUTE FUNCTION public.zz_refuz7();`)
    for (const pas of [1, 2]) {
      await db.exec('DELETE FROM net.apeluri')
      const t = await tick(db)
      const s = await stari(db)
      if (t.eroare) { rau.push(`tick ${pas} a picat: ${t.eroare.message}`); break }
      if (s.inchise !== 49 || s.ramase !== '7' || s.apeluri !== 1) rau.push(`tick ${pas}: inchise ${s.inchise}, ramase ${s.ramase}, apeluri ${s.apeluri}`)
      const asteptat = `20270318a marketing_cron_tick: 1 incercari expirate NU au putut fi date omului (id: 7), ${pas === 1 ? 49 : 0} inchise`
      if (!t.note.includes(asteptat)) rau.push(`tick ${pas}: WARNING lipsa / altul (${t.note.join(' | ')})`)
    }
    return rau
  }
  // (b) coada pg_net pica (eroare SQL): cu 10 inchideri in tick -> raman scrise, tick-ul nu pica; tick-ul urmator (nimic de inchis) pica
  const probaCoada = async db => {
    const rau = []
    await lot(db, 10)
    await db.exec(`CREATE OR REPLACE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds integer DEFAULT 5000)
      RETURNS bigint LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'coada pica (proba)' USING ERRCODE = '53100'; END $f$`)
    let t = await tick(db)
    let s = await stari(db)
    if (t.eroare) rau.push(`tick 1 a picat (inchiderile pierdute): ${t.eroare.message}`)
    if (s.inchise !== 10 || s.ramase != null) rau.push(`tick 1: inchise ${s.inchise}, ramase ${s.ramase}`)
    if (!t.note.includes('20270318a marketing_cron_tick: apelul nu a putut fi pus in coada (53100); cele 10 inchideri locale raman')) rau.push(`tick 1: WARNING lipsa (${t.note.join(' | ')})`)
    t = await tick(db)
    if (!t.eroare || !/coada pica/.test(t.eroare.message)) rau.push(`tick 2 (nimic de inchis): eroarea cozii nu a mers mai departe (${t.eroare && t.eroare.message})`)
    s = await stari(db)
    if (s.inchise !== 10) rau.push(`tick 2: inchise ${s.inchise}`)
    return rau
  }
  for (const [eticheta, proba] of [['(a) un rand refuzat', probaRefuz], ['(b) coada pg_net pica', probaCoada]]) {
    const db = await baza(); await aplica(db)
    const rau = await proba(db)
    ok(rau.length === 0, `t7 ${eticheta}: ${rau.length ? rau.join('; ') : 'restul lotului la om, inchiderile raman scrise, semnal in jurnal'}`)
  }
  // mutantii (amprenta recalculata): fiecare trebuie prins de proba lui
  for (const [nume, din, in_, proba] of [
    ['fara blocul de exceptie pe rand', BLOC_EXC_RAND, '', probaRefuz],
    ['refuzurile fara WARNING', RAISE_REFUZ, '    NULL;', probaRefuz],
    ['UPDATE-ul pe tot lotul deodata (fara id-ul randului)', `       WHERE id = v_r.id AND ${EXPIRAT};`, `       WHERE ${EXPIRAT};`, probaRefuz],
    ['apelul fara blocul de exceptie', BLOC_EXC_APEL, '', probaCoada],
    ['exceptia apelului inghitita si fara inchideri', RELANSARE, '', probaCoada],
    ['exceptia apelului relansata mereu', RELANSARE, '    RAISE;\n', probaCoada],
  ]) {
    const db = await baza()
    let text
    try { text = cuAmprenta(muteaza(MIG, din, in_)); await aplica(db, text) } catch (e) { ok(false, `t7 mutant "${nume}" INVALID: ${e.message}`); continue }
    const rau = await proba(db)
    ok(rau.length > 0, `t7 mutant "${nume}" prins: ${rau.slice(0, 1).join('')}`)
  }
}

console.log(`VERDICT 20270318a verificari=${n} esec=${esec}`)
process.exit(esec ? 1 : 0)
