// Proba locala a migrarii 20270318a (ceasul Marketing porneste si pentru clipuri / incercari intrerupte; inchiderea locala a incercarilor
// 'in_publicare' la 25 h; clipurile 'in_procesare' raman si se verifica rar dupa 24 h) pe PGlite - NU atinge nicio baza reala si nu face
// niciun apel HTTP (net.http_post e un inregistrator; secretul din Vault e o valoare de test).
// Rulare: node supabase/tests/pglite/20270318a_marketing_cron_local.mjs [t1|t2|t3|t4|t5|t6|t7 ...]   (fara argumente = toate)
// PGlite: in .tmp/pglite (npm install --prefix .tmp/pglite @electric-sql/pglite@0.4.6; .tmp e ignorat de git) sau PGLITE_DIR=<folder>.
// Baza: stiva REALA a modulului - pornirea 20270312a (postgres NOSUPERUSER + BYPASSRLS, rolurile API, drepturile implicite Supabase) +
//   scheletul exportului (supabase/tests/20270315a_marketing_schelet.sql) + migrarea 20270315a prin runner (trigger-ul de reguli, CHECK-urile
//   de stare / incercare / clip, politicile), plus vault.decrypted_secrets, net.http_post simulat si functia de AZI exact ca in exportul
//   productiei (corpul din revenire, md5 0554897d...; drepturi postgres + service_role). Randurile de proba trec prin trigger si CHECK-uri.
//   t1  functia de azi NU porneste pentru clipuri (defectul); migrarea prin runner; aceeasi functie (oid, DEFINER, search_path, ACL);
//       matricea de cazuri (apeluri + starea fiecarui rand dupa tick; asteptari scrise aici, independent de corp) ca service_role si postgres;
//       aceeasi matrice cu inchiderea refuzata de o regula de proba: tick-ul nu pica (WARNING), limita din conditie opreste apelurile
//   t2  anon / authenticated nu o pot rula; revenirea = corpul de azi (comportamentul vechi); a doua revenire refuzata; reaplicare;
//       a doua aplicare, aplicarea fara marcaj, corp de azi diferit (deriva), drepturi diferite, coloana lipsa, RLS FORCE -> refuz
//   t3  mutanti pe migrare (fiecare slabeste O regula, cu amprenta recalculata ca sa se aplice): matricea (obisnuita sau cu inchiderea
//       refuzata) trebuie sa pice pe fiecare; un mutant fara amprenta recalculata e refuzat de postconditie.
//       (FOR UPDATE SKIP LOCKED nu se poate proba pe o singura conexiune: supabase/tests/20270318a_marketing_cron_clipuri_concurenta.sh)
//   t4  proba de clona (supabase/tests/20270318a_marketing_cron_clipuri_clona.sql) pe PGlite: trece dupa migrare, refuza inainte;
//       mutant al corpului instalat / al asteptarilor probei -> refuz
//   t5  revenirea refuza un corp schimbat dupa aplicare (deriva) si drepturi largite
//   t6  lotul mare, ceasul simulat la 10 min pana la 48 h: 200 de clipuri santier + 1 clip liber (fisierul sters intre timp) + 30 de
//       incercari 'in_publicare', toate pornite deodata; meta-publish simulat partial (20 de clipuri / apel, rotatie pe updated_at,
//       Facebook spune mereu "se prelucreaza") si stricat (nu raspunde): niciun clip nu ajunge la om, pana la 25 h apel la fiecare tick
//       (clipurile din prima zi, apoi incercarile in_publicare), apoi rar (primul abia la 6 h de la ultima verificare); incercarile
//       'in_publicare' sunt inchise local la 25 h; mutantii fara verificarea rara / cu verificarea deasa la nesfarsit sunt prinsi
//   t7  recuperarea la esec, tick cu tick (tranzactia lui, ca pg_cron): (a) un rand refuzat de o regula -> restul lotului la om, publicarea
//       programata pleaca: fixtura 9100 e o postare pe care functia chiar o publica (r5 P2-05: aprobator sintetic cu drept de aprobare,
//       text, santier postabil - aceleasi verificari ca publicaPost, prin aceleasi functii SQL), rezervarea functiei (aceeasi conditie ca
//       meta-publish) o ia, apoi scrierea finala a functiei (service_role, prin trigger) o duce in 'publicata'; aceeasi fixtura trece prin
//       handlerul REAL in supabase/functions/meta-publish/p1_clip_test.ts (P2-05); WARNING cu id-ul la fiecare tick; (b) coada pg_net pica
//       -> inchiderile din acelasi tick raman scrise (WARNING), iar fara inchideri eroarea merge mai departe ca azi; 6 mutanti ai
//       blocurilor de exceptie / relansarii prinsi
//   t8  (r5 Jakarinos P1) garda din baza pentru codul clipului cunoscut (trigger-ul nou trg_marketing_postari_clip_cunoscut): inainte de
//       migrare "nu a aparut" din client (aprobator cu drept, JWT) trece pe clipul cu cod (defectul); dupa: refuz PT409
//       MARKETING_CLIP_CUNOSCUT (nimic scris), permis fara cod, serverul (service_role) trece si cu cod, in_procesare ramane blocat
//       (regula 20270315a, neschimbata); migrarea refuza daca trigger-ul exista deja; revenirea scoate trigger-ul (comportamentul vechi);
//       mutanti ai trigger-ului / ai migrarii prinsi (de proba sau de postconditie)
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
// corpul functiei trigger (r5): intre "AS $tg$" si "$tg$;"
const corpTgDin = t => { const i = t.indexOf('CREATE FUNCTION public.fn_marketing_postari_clip_cunoscut() RETURNS trigger'); const a = t.indexOf('AS $tg$', i) + 7; return t.slice(a, t.indexOf('$tg$;', a)) }
const CORP_TG = corpTgDin(MIG)
const ANTET_TG = 'CREATE OR REPLACE FUNCTION public.fn_marketing_postari_clip_cunoscut() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $tg$'
const MD5_VECHI = '0554897d02c068007c5a7783b5765004'   // exportul productiei (dump-ul clonei 176), sursa independenta de fisierele PR-ului
const URL_EDGE = 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/meta-publish'
const APROBATOR = '00000000-0000-4000-8000-000000000318'   // aprobat_de nu are FK (scheletul 20270315a): un uuid fix ajunge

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

// matricea: [nume, status, programat_la relativ, publicare_inceput_la relativ, updated_at relativ (ultima verificare; null = '2000-01-01',
//            "niciodata"), apeluri DUPA migrare, apeluri cu functia de azi, randurile inchise local DUPA migrare (true / false, sau lista)]
// r2: clipurile 'in_procesare' NU se inchid niciodata; in prima zi pornesc ceasul la fiecare tick, apoi doar daca ultima verificare e mai
// veche de 6 h; doar incercarile 'in_publicare' de 25 h+ se inchid local
const CAZURI = [
  ['nimic', null, null, null, null, 0, 0, false],
  ['aprobata scadenta', 'aprobata', '-1 minute', null, null, 1, 1, false],
  ['aprobata viitoare', 'aprobata', '1 hour', null, null, 0, 0, false],
  ['aprobata fara ora', 'aprobata', null, null, null, 0, 0, false],
  ['in_procesare proaspat', 'in_procesare', null, '-1 minute', '-1 minute', 1, 0, false],
  ['in_procesare 2 h (postarea 10), verificat acum 10 min', 'in_procesare', null, '-2 hours', '-10 minutes', 1, 0, false],
  ['in_procesare 24h - 1s, verificat acum', 'in_procesare', null, '-23 hours -59 minutes -59 seconds', '-1 minute', 1, 0, false],
  ['in_procesare fix 24h, verificat acum', 'in_procesare', null, '-24 hours', '-1 minute', 0, 0, false],
  ['in_procesare 26h, verificat acum 1h', 'in_procesare', null, '-26 hours', '-1 hour', 0, 0, false],
  ['in_procesare 26h, verificat fix 6h', 'in_procesare', null, '-26 hours', '-6 hours', 0, 0, false],
  ['in_procesare 26h, verificat acum 6h1s', 'in_procesare', null, '-26 hours', '-6 hours -1 second', 1, 0, false],
  ['in_procesare 26h, niciodata verificat', 'in_procesare', null, '-26 hours', null, 1, 0, false],
  ['in_procesare 30 de zile, verificat acum 1h', 'in_procesare', null, '-30 days', '-1 hour', 0, 0, false],
  ['in_procesare 30 de zile, verificat acum 7h', 'in_procesare', null, '-30 days', '-7 hours', 1, 0, false],
  ['in_publicare 5 min', 'in_publicare', null, '-5 minutes', null, 0, 0, false],
  ['in_publicare fix 15 min (prag)', 'in_publicare', null, '-15 minutes', null, 0, 0, false],
  ['in_publicare 16 min', 'in_publicare', null, '-16 minutes', null, 1, 0, false],
  ['in_publicare 24h', 'in_publicare', null, '-24 hours', null, 1, 0, false],
  ['in_publicare 25h - 1s', 'in_publicare', null, '-24 hours -59 minutes -59 seconds', null, 1, 0, false],
  ['in_publicare fix 25h (inchidere)', 'in_publicare', null, '-25 hours', null, 0, 0, true],
  ['in_publicare 26h', 'in_publicare', null, '-26 hours', null, 0, 0, true],
  ['de_verificat proaspat', 'de_verificat', null, '-1 minute', null, 0, 0, false],
  ['de_verificat 26h (neatins)', 'de_verificat', null, '-26 hours', null, 0, 0, false],
  ['publicata 26h (neatinsa)', 'publicata', '-26 hours', '-26 hours', null, 0, 0, false],
  ['eroare 26h (neatinsa)', 'eroare', '-26 hours', '-26 hours', null, 0, 0, false],
  ['ciorna', 'ciorna', '-1 hour', null, null, 0, 0, false],
  ['in_publicare 26h + aprobata scadenta', ['in_publicare', 'aprobata'], [null, '-1 minute'], ['-26 hours', null], [null, null], 1, 1, [true, false]],
  ['in_publicare 26h + clip proaspat', ['in_publicare', 'in_procesare'], [null, null], ['-26 hours', '-1 minute'], [null, '-1 minute'], 1, 0, [true, false]],
  ['clip vechi verificat de curand + in_publicare 26h', ['in_procesare', 'in_publicare'], [null, null], ['-26 hours', '-26 hours'], ['-1 hour', null], 0, 0, [false, true]],
]
const lit = v => v == null ? 'NULL' : `now() + interval '${v}'`
// semnatura asteptata a unui rand dupa tick: stare / mesaj (v = cel vechi, p = inchis publicare) / codul clipului / updated_at (u1 = scris acum) / incercare
const semn = (st, inchis) => inchis
  ? 'de_verificat/p/-/u1/i'
  : `${st}/v/${st === 'in_procesare' ? 'f' : '-'}/u0/${['in_publicare', 'in_procesare', 'de_verificat'].includes(st) ? 'i' : '-'}`
const SEMN_SQL = `string_agg(status || '/' || CASE WHEN eroare = 'vechi' THEN 'v'
    WHEN eroare LIKE 'Publicarea s-a intrerupt%NU se retrimite singura%' THEN 'p' ELSE '?' END || '/' || CASE WHEN fb_video_id IS NULL THEN '-' ELSE 'f' END || '/'
    || CASE WHEN updated_at = now() THEN 'u1' ELSE 'u0' END || '/' || CASE WHEN publicare_incercare IS NULL THEN '-' ELSE 'i' END, ',' ORDER BY id)`
// un rand de proba prin trigger-ul si CHECK-urile reale (ca server): santier 1, incercare + cod de clip unde forma o cere
const insereaza = (st, p, i, u) => `INSERT INTO public.marketing_postari (site_id, status, programat_la, publicare_inceput_la, publicare_incercare, fb_video_id, eroare, updated_at)
  VALUES (1, '${st}', ${lit(p)}, ${lit(i)}, ${['in_publicare', 'in_procesare', 'de_verificat'].includes(st) ? 'gen_random_uuid()' : 'NULL'},
          ${st === 'in_procesare' ? 'gen_random_uuid()::text' : 'NULL'}, 'vechi', ${u == null ? "'2000-01-01'" : lit(u)})`
// un caz: o tranzactie (now() comun intre INSERT si apel = praguri exacte), apelul ca `rol`, apelurile + starea randurilor; ROLLBACK
async function cheama(db, c, rol = 'service_role') {
  const [, st, pr, inc, upd] = c
  const randuri = st == null ? [] : (Array.isArray(st) ? st.map((s, i) => [s, pr[i], inc[i], upd[i]]) : [[st, pr, inc, upd]])
  await db.exec('RESET ROLE')
  await db.exec('BEGIN; DELETE FROM net.apeluri; DELETE FROM public.marketing_postari;')
  try {
    for (const [s, p, i, u] of randuri) await db.exec(insereaza(s, p, i, u))
    await db.exec(`SET LOCAL ROLE ${rol}`)
    const note = []
    await db.exec('SELECT public.marketing_cron_tick()', { onNotice: x => note.push(x.message) })
    await db.exec('RESET ROLE')
    return { ...(await db.query(`SELECT (SELECT count(*)::int FROM net.apeluri) AS n, (SELECT row_to_json(a) FROM net.apeluri a ORDER BY id DESC LIMIT 1) AS ultim,
      (SELECT ${SEMN_SQL} FROM public.marketing_postari) AS semn`)).rows[0], note }
  } finally { await db.exec('ROLLBACK') }
}
// o regula noua (trigger de proba) care refuza trecerea in de_verificat: inchiderea locala esueaza -> ceasul trebuie sa mearga mai departe
// (WARNING), iar limita din conditie tine incercarile expirate in afara apelurilor
const REFUZ_ON = `CREATE FUNCTION public.zz_proba_refuz() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'refuz de proba'; END $f$;
CREATE TRIGGER zz_proba_refuz BEFORE UPDATE ON public.marketing_postari FOR EACH ROW WHEN (NEW.status = 'de_verificat' AND OLD.status <> 'de_verificat')
  EXECUTE FUNCTION public.zz_proba_refuz();`
const REFUZ_OFF = 'DROP TRIGGER zz_proba_refuz ON public.marketing_postari; DROP FUNCTION public.zz_proba_refuz();'
// coloana 5 = dupa migrare (cu inchiderea locala), 6 = functia de azi (nimic nu se inchide); refuz = inchiderea refuzata de o regula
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
    const inch = coloana === 5 && !refuz ? (Array.isArray(c[7]) ? c[7] : [c[7]]) : sts.map(() => false)
    const asteptat = sts.map((s, i) => semn(s, inch[i])).join(',')
    if (r.semn !== asteptat) rau.push(`${c[0]}: randuri ${r.semn} (asteptat ${asteptat})`)
    // inchiderea refuzata se vede in jurnal (WARNING), doar cand era ceva de inchis
    const deInchis = coloana === 5 && (Array.isArray(c[7]) ? c[7] : [c[7]]).some(Boolean)
    const avert = r.note.some(x => /^20270318a marketing_cron_tick: [1-9][0-9]* incercari expirate NU au putut fi date omului \(id:( [0-9]+)+\), 0 inchise$/.test(x))
    if (refuz && avert !== deInchis) rau.push(`${c[0]}: WARNING ${avert} (asteptat ${deInchis})`)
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
// amprentele recalculate pe textul (mutat): ceasul (c_nou) si, in migrare, functia trigger (c_tg_nou)
const cuAmprenta = text => {
  let t = text.replace(/c_nou CONSTANT text := '[0-9a-f]{32}'/, `c_nou CONSTANT text := '${md5(corpDin(text))}'`)
  if (t.includes('c_tg_nou CONSTANT')) t = t.replace(/c_tg_nou CONSTANT text := '[0-9a-f]{32}'/, `c_tg_nou CONSTANT text := '${md5(corpTgDin(t))}'`)
  return t
}
// starea gardei din baza (r5): functia trigger + trigger-ul + toate trigger-ele tabelului (null = lipsa)
async function tg(db) {
  await db.exec('RESET ROLE')
  return (await db.query(`SELECT (SELECT md5(replace(p.prosrc, chr(13), '')) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_marketing_postari_clip_cunoscut()')) AS md5,
      (SELECT NOT p.prosecdef FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_marketing_postari_clip_cunoscut()')) AS invoker,
      (SELECT (SELECT string_agg(pg_get_userbyid(a.grantee) || '|' || a.privilege_type, ',' ORDER BY 1) FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a)
         FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_marketing_postari_clip_cunoscut()')) AS acl,
      (SELECT t.tgtype::int || ':' || t.tgenabled::text || ':' || (t.tgqual IS NULL)::text || ':' || t.tgnargs FROM pg_trigger t
        WHERE t.tgrelid = 'public.marketing_postari'::regclass AND t.tgname = 'trg_marketing_postari_clip_cunoscut') AS trigger,
      (SELECT string_agg(t.tgname, ',' ORDER BY t.tgname COLLATE "C") FROM pg_trigger t WHERE t.tgrelid = 'public.marketing_postari'::regclass AND NOT t.tgisinternal) AS toate`)).rows[0]
}
// o scriere ca un rol (authenticated cu JWT in ambele locuri, service_role, postgres), intr-o tranzactie ANULATA: intoarce { st: 'SQLSTATE
// mesaj' sau '00000 <randuri>', dupa: sonda citita ca postgres inainte de ROLLBACK }
async function scrieCa(db, rol, uid, sql, sonda) {
  await db.exec('RESET ROLE')
  const note = []
  let dupa = null
  await db.exec('BEGIN')
  try {
    if (uid) await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid}', true), set_config('request.jwt.claims', '${JSON.stringify({ sub: uid, role: rol })}', true)`)
    if (rol !== 'postgres') await db.exec(`SET LOCAL ROLE ${rol}`)
    await db.exec(`DO $d$ DECLARE n integer; BEGIN ${sql}; GET DIAGNOSTICS n = ROW_COUNT; RAISE NOTICE 'ST 00000 %', n; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'ST % %', SQLSTATE, SQLERRM; END $d$`,
      { onNotice: x => note.push(x.message) })
    await db.exec('RESET ROLE')
    if (sonda) dupa = (await db.query(sonda)).rows[0]?.v ?? null
  } finally { await db.exec('ROLLBACK') }
  return { st: (note.find(x => x.startsWith('ST ')) || 'ST ?').slice(3), dupa }
}
// contul sintetic al probelor t7 / t8: aprobator cu drept de editare (profil + modul + lista aprobatorilor), ca in realitate
const cont = (uid, nume) => `INSERT INTO auth.users (id, email) VALUES ('${uid}', '${nume}@example.invalid');
INSERT INTO public.profiles (id, email, name, is_owner) VALUES ('${uid}', '${nume}@example.invalid', 'TEST ${nume}', false);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${uid}', 'marketing', 'editor');
INSERT INTO public.marketing_aprobatori (profile_id) VALUES ('${uid}');`
const muteaza = (text, din, in_, aparitii = 1) => { const k = text.split(din).length - 1; if (k !== aparitii) throw new Error(`mutant: "${din}" apare de ${k} ori (asteptat ${aparitii})`); return text.split(din).join(in_) }
// textele exacte din corp pe care le ating mutantii si probele (daca s-ar schimba, mutantii ies INVALID, nu trec pe tacute)
const EXPIRAT = "status = 'in_publicare' AND publicare_inceput_la <= now() - interval '25 hours'"
const SELECTIE = `              WHERE ${EXPIRAT} ORDER BY id FOR UPDATE SKIP LOCKED LOOP`
const COND_CLIP = "     AND NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_procesare'\n                       AND (publicare_inceput_la > now() - interval '24 hours' OR updated_at < now() - interval '6 hours'))\n"
const BLOC_EXC_RAND = "    EXCEPTION WHEN OTHERS THEN\n      v_refuzate := v_refuzate + 1;\n      IF v_refuzate <= 20 THEN v_ids := v_ids || ' ' || v_r.id; END IF;\n"
const RAISE_REFUZ = "    RAISE WARNING '20270318a marketing_cron_tick: % incercari expirate NU au putut fi date omului (id:%), % inchise', v_refuzate, v_ids, v_inchise;"
const RELANSARE = '    IF v_inchise = 0 THEN RAISE; END IF;\n'
const BLOC_EXC_APEL = "  EXCEPTION WHEN OTHERS THEN\n" + RELANSARE + "    RAISE WARNING '20270318a marketing_cron_tick: apelul nu a putut fi pus in coada (%); cele % inchideri locale raman', SQLSTATE, v_inchise;\n"

if (ruleaza('t1')) {
  const db = await baza()
  const f0 = await fn(db)
  ok(f0.md5 === MD5_VECHI && md5(CORP_VECHI) === MD5_VECHI, `t1 functia de azi = exportul productiei (md5 ${f0.md5})`)
  ok(f0.acl === '{postgres|EXECUTE,service_role|EXECUTE}', `t1 drepturile de azi ${f0.acl}`)
  await matrice(db, 6, 't1 functia de AZI: porneste doar pentru postarile aprobate scadente (clipurile raman fara ceas = defectul)')
  const jurnal = await aplica(db)
  ok(true, 't1 migrarea aplicata prin runner (peste 20270315a)' + (jurnal.length ? ` (${jurnal.length} mesaje)` : ''))
  const f1 = await fn(db)
  ok(f1.oid === f0.oid && f1.owner === 'postgres' && f1.definer === true && f1.config === f0.config && f1.vol === 'v' && f1.acl === f0.acl,
    `t1 aceeasi functie: oid ${f1.oid}, DEFINER, proprietar ${f1.owner}, ${f1.config}, ACL ${f1.acl}`)
  ok(f1.md5 === md5(CORP_NOU), `t1 corpul instalat = cel din migrare (md5 ${f1.md5})`)
  const g1 = await tg(db)
  ok(g1.md5 === md5(CORP_TG) && g1.invoker === true && g1.acl === 'postgres|EXECUTE' && g1.trigger === '19:O:true:0' && g1.toate === 'trg_marketing_postari_clip_cunoscut,trg_marketing_postari_reguli',
    `t1 garda din baza instalata: functia trigger (md5 ${g1.md5}) INVOKER, EXECUTE doar postgres; trigger BEFORE UPDATE pe rand (${g1.trigger}), inaintea regulilor 20270315a (${g1.toate})`)
  await matrice(db, 5, 't1 DUPA migrare, ca service_role (apeluri + inchiderea locala prin trigger-ul / CHECK-urile reale)', 'service_role')
  await matrice(db, 5, 't1 DUPA migrare, ca postgres (cron)', 'postgres')
  await matrice(db, 5, 't1 DUPA migrare, inchiderea refuzata de o regula: tick-ul nu pica (WARNING), limita din conditie opreste apelurile', 'postgres', { refuz: true })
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
  let g = await tg(db)
  ok(g.md5 === null && g.trigger === null && g.toate === 'trg_marketing_postari_reguli', `t2 revenirea scoate trigger-ul si functia gardei (raman: ${g.toate})`)
  await matrice(db, 6, 't2 dupa revenire: comportamentul de azi (nicio inchidere)')
  let r = await refuza(() => revino(db), /nu e cea livrata de 20270318a/)
  ok(r === true, `t2 a doua revenire refuzata (${r})`)
  await aplica(db)
  f = await fn(db)
  g = await tg(db)
  ok(f.md5 === md5(CORP_NOU) && g.md5 === md5(CORP_TG) && g.trigger === '19:O:true:0', 't2 reaplicarea dupa revenire (ceasul + garda)')
  await matrice(db, 5, 't2 dupa reaplicare')
  r = await refuza(() => aplica(db), /nu e in forma de azi/)
  ok(r === true, `t2 a doua aplicare refuzata (${r})`)
  await revino(db)
  r = await refuza(() => aplica(db, MIG, { marcaj: false }), /garda start invalida/)
  ok(r === true && (await fn(db)).md5 === MD5_VECHI, `t2 aplicarea fara marcajul runner-ului refuzata, nimic schimbat (${r})`)
  // garda deja prezenta (alt trigger cu acelasi nume / functia deja definita) -> refuz, nimic schimbat
  await db.exec(`CREATE FUNCTION public.zz_tg() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$;
    CREATE TRIGGER trg_marketing_postari_clip_cunoscut BEFORE UPDATE ON public.marketing_postari FOR EACH ROW EXECUTE FUNCTION public.zz_tg();`)
  r = await refuza(() => aplica(db), /exista deja/)
  ok(r === true && (await fn(db)).md5 === MD5_VECHI, `t2 un trigger cu numele gardei exista deja -> refuz, ceasul neatins (${r})`)
  await db.exec('DROP TRIGGER trg_marketing_postari_clip_cunoscut ON public.marketing_postari; DROP FUNCTION public.zz_tg();')
  await db.exec(`CREATE FUNCTION public.fn_marketing_postari_clip_cunoscut() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NEW; END $f$`)
  r = await refuza(() => aplica(db), /exista deja/)
  ok(r === true && (await fn(db)).md5 === MD5_VECHI, `t2 functia gardei exista deja -> refuz (${r})`)
  await db.exec('DROP FUNCTION public.fn_marketing_postari_clip_cunoscut()')
  // trigger-ul regulilor 20270315a lipsa / dezactivat -> refuz (garda noua le completeaza, nu le inlocuieste)
  await db.exec('ALTER TABLE public.marketing_postari DISABLE TRIGGER trg_marketing_postari_reguli')
  r = await refuza(() => aplica(db), /trg_marketing_postari_reguli \(20270315a\) nu e in forma de azi/)
  ok(r === true, `t2 trigger-ul regulilor 20270315a dezactivat -> refuz (${r})`)
  await db.exec('ALTER TABLE public.marketing_postari ENABLE TRIGGER trg_marketing_postari_reguli')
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
    ['fara clipurile in_procesare', COND_CLIP, ''],
    ['fara incercarile in_publicare', "     AND NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_publicare' AND publicare_inceput_la < now() - interval '15 minutes'\n                       AND publicare_inceput_la > now() - interval '25 hours') THEN RETURN; END IF;", ' THEN RETURN; END IF;'],
    ['clipuri mereu (fara pragul des si fara verificarea rara)', "(publicare_inceput_la > now() - interval '24 hours' OR updated_at < now() - interval '6 hours')", 'true'],
    ['clipuri fara verificarea rara (dupa 24 h niciodata)', " OR updated_at < now() - interval '6 hours')", ')'],
    ['pragul des 25 h', "publicare_inceput_la > now() - interval '24 hours'", "publicare_inceput_la > now() - interval '25 hours'"],
    ['pragul des 23 h', "publicare_inceput_la > now() - interval '24 hours'", "publicare_inceput_la > now() - interval '23 hours'"],
    ['pragul des inclusiv (>=)', "publicare_inceput_la > now() - interval '24 hours'", "publicare_inceput_la >= now() - interval '24 hours'"],
    ['verificarea rara la 5 h', "updated_at < now() - interval '6 hours'", "updated_at < now() - interval '5 hours'"],
    ['verificarea rara la 7 h', "updated_at < now() - interval '6 hours'", "updated_at < now() - interval '7 hours'"],
    ['verificarea rara inclusiv (<=)', "updated_at < now() - interval '6 hours'", "updated_at <= now() - interval '6 hours'"],
    ['in_publicare fara limita', "                       AND publicare_inceput_la > now() - interval '25 hours') THEN", '                       ) THEN'],
    ['prag in_publicare inclusiv (<=)', "publicare_inceput_la < now() - interval '15 minutes'", "publicare_inceput_la <= now() - interval '15 minutes'"],
    ['prag in_publicare 10 min', "interval '15 minutes'", "interval '10 minutes'"],
    ['prag in_publicare 20 min', "interval '15 minutes'", "interval '20 minutes'"],
    ['OR in loc de AND (orice clip)', "     AND NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_procesare'", "     OR NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE status = 'in_procesare'"],
    ['conditia aprobata slabita (fara ora)', "status = 'aprobata' AND programat_la IS NOT NULL AND programat_la <= now())\n     -- 20270318a", "status = 'aprobata')\n     -- 20270318a"],
    ['de_verificat in loc de in_procesare (ceas)', "WHERE status = 'in_procesare'\n", "WHERE status = 'de_verificat'\n"],
    // inchiderea locala (selectia rand cu rand + UPDATE-ul pe rand); [nume, din, in, aparitii] - aparitii 2 = ambele locuri deodata
    ['fara inchiderea locala', SELECTIE, '              WHERE false ORDER BY id FOR UPDATE SKIP LOCKED LOOP'],
    ['selectia strict (<)', SELECTIE, SELECTIE.replace('<=', '<')],
    ['UPDATE-ul strict (<)', `       WHERE id = v_r.id AND ${EXPIRAT};`, `       WHERE id = v_r.id AND ${EXPIRAT.replace('<=', '<')};`],
    ['inchiderea la 24 h', "publicare_inceput_la <= now() - interval '25 hours'", "publicare_inceput_la <= now() - interval '24 hours'", 2],
    ['inchiderea la 26 h', "publicare_inceput_la <= now() - interval '25 hours'", "publicare_inceput_la <= now() - interval '26 hours'", 2],
    ['inchiderea fara filtrul de stare', `${EXPIRAT}`, "publicare_inceput_la <= now() - interval '25 hours'", 2],
    ['inchiderea si pentru clipuri (in_procesare la om = cale de republicare)', `${EXPIRAT}`, EXPIRAT.replace("status = 'in_publicare'", "status IN ('in_procesare', 'in_publicare')"), 2],
    ['inchiderea fara updated_at', "         SET status = 'de_verificat', updated_at = now(),", "         SET status = 'de_verificat',"],
    ['inchiderea in eroare (reaprobabila)', "         SET status = 'de_verificat', updated_at = now(),", "         SET status = 'eroare', updated_at = now(),"],
    ['mesajul fara "NU se retrimite"', 'Postarea NU se retrimite singura.', 'Postarea se retrimite.'],
    ['fara blocul de exceptie pe rand (un refuz opreste ceasul)', BLOC_EXC_RAND, ''],
    ['refuzurile fara WARNING', RAISE_REFUZ, '    NULL;'],
  ]
  for (const [nume, din, in_, aparitii] of MUTANTI) {
    const db = await baza()
    let text
    try { text = cuAmprenta(muteaza(MIG, din, in_, aparitii)) } catch (e) { ok(false, `t3 mutant "${nume}" INVALID: ${e.message}`); continue }
    try { await aplica(db, text) } catch (e) { ok(false, `t3 mutant "${nume}" INVALID (nu se aplica): ${e.message}`); continue }
    // prins de matricea obisnuita SAU de cea cu inchiderea refuzata (plasa din conditie)
    const rau = [...await matrice(db, 5, null), ...await matrice(db, 5, null, 'postgres', { refuz: true })]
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
  ok(r.eroare === null && r.note.includes('PROBA_20270318a_GATA') && okuri.length === 32, `t4 proba de clona trece dupa migrare (${okuri.length} OK)${r.eroare ? ' ' + r.eroare : ''}`)
  const urme = (await db.query("SELECT (SELECT count(*)::int FROM net.apeluri) AS a, (SELECT count(*)::int FROM pg_class WHERE relname LIKE 'mk318%') AS t, (SELECT count(*)::int FROM public.marketing_postari) AS p, (SELECT count(*)::int FROM auth.users WHERE id::text LIKE 'c318a000-%') AS u")).rows[0]
  ok(urme.a === 0 && urme.t === 0 && urme.p === 0 && urme.u === 0, 't4 proba nu a facut apeluri prin net.http_post, nu a lasat randuri in marketing_postari, conturi sintetice sau obiecte')
  // mutantii probei: asteptarea unui caz / a lotului schimbata -> proba pica (tabelul de cazuri si lotul chiar sunt verificate)
  for (const [nume, din, in_, re] of [
    ['apelurile unui caz (clip vechi verificat de curand)', "('in_procesare 26h, verificat acum 1h', 'in_procesare',  NULL, interval '-26 hours', interval '-1 hour', 0, 'in_procesare')", "('in_procesare 26h, verificat acum 1h', 'in_procesare',  NULL, interval '-26 hours', interval '-1 hour', 1, 'in_procesare')", /in_procesare 26h, verificat acum 1h/],
    ['apelurile unui caz (clip vechi neverificat)', "interval '-30 days', interval '-7 hours', 1, 'in_procesare')", "interval '-30 days', interval '-7 hours', 0, 'in_procesare')", /verificat acum 7h/],
    ['starea unui caz', "('in_publicare 26h',                    'in_publicare',  NULL, interval '-26 hours', NULL, 0, 'de_verificat')", "('in_publicare 26h',                    'in_publicare',  NULL, interval '-26 hours', NULL, 0, 'in_publicare')", /in_publicare 26h/],
    ['lotul', "updated_at = now()) <> 230", "updated_at = now()) <> 229", /lotul de 230/],
    ['randul refuzat', "eroare LIKE '%NU se retrimite%') <> 49", "eroare LIKE '%NU se retrimite%') <> 50", /un rand refuzat a blocat lotul/],
    ['rezervarea postarii programate (fara aprobat_de)', "'vechi', '2000-01-01', c_aprobator);\n  PERFORM pg_temp.mk318_tick();\n  IF (SELECT count(*) FROM pg_temp.mk318_postari WHERE status = 'de_verificat' AND eroare LIKE '%NU se retrimite%') <> 49", "'vechi', '2000-01-01', NULL);\n  PERFORM pg_temp.mk318_tick();\n  IF (SELECT count(*) FROM pg_temp.mk318_postari WHERE status = 'de_verificat' AND eroare LIKE '%NU se retrimite%') <> 49", /nu trece de rezervarea functiei/],
    ['coada picata', "eroare LIKE '%NU se retrimite%') <> 10", "eroare LIKE '%NU se retrimite%') <> 9", /coada picata a anulat/],
    ['garda din baza (refuzul asteptat pe clipul cu cod)', "IF v_st IS DISTINCT FROM 'PT409 MARKETING_CLIP_CUNOSCUT' THEN", "IF v_st IS DISTINCT FROM '00000 scris' THEN", /din client pe clipul cu cod cunoscut/],
    ['garda din baza (serverul)', "IF v_st IS DISTINCT FROM '00000 scris' OR NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE id = c_rand AND status = 'eroare'", "IF v_st IS DISTINCT FROM '00000 niciun rand' OR NOT EXISTS (SELECT 1 FROM public.marketing_postari WHERE id = c_rand AND status = 'eroare'", /serverul nu a putut scrie/],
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
  await db.exec(`CREATE OR REPLACE FUNCTION public.marketing_cron_tick() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$${CORP_NOU}$$`)
  // garda din baza schimbata / scoasa dupa aplicare: proba refuza
  await db.exec(`${ANTET_TG}${CORP_TG} $tg$`)
  r = await ruleazaClona(db)
  ok(r.eroare && /trg_marketing_postari_clip_cunoscut \/ functia lui nu sunt cele livrate/.test(r.eroare), `t4 functia gardei schimbata -> proba refuza (${r.eroare})`)
  await db.exec(`${ANTET_TG}${CORP_TG}$tg$`)
  await db.exec('ALTER TABLE public.marketing_postari DISABLE TRIGGER trg_marketing_postari_clip_cunoscut')
  r = await ruleazaClona(db)
  ok(r.eroare && /nu sunt cele livrate/.test(r.eroare), `t4 trigger-ul gardei dezactivat -> proba refuza (${r.eroare})`)
  await db.exec('ALTER TABLE public.marketing_postari ENABLE TRIGGER trg_marketing_postari_clip_cunoscut')
  r = await ruleazaClona(db)
  ok(r.eroare === null, 't4 dupa readucerea gardei proba trece iar')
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
  // garda din baza schimbata / dezactivata / scoasa dupa aplicare -> revenirea refuza, nimic schimbat
  await db.exec(`${ANTET_TG}${CORP_TG} $tg$`)
  r = await refuza(() => revino(db), /nu sunt cele livrate de 20270318a/)
  ok(r === true && (await fn(db)).md5 === md5(CORP_NOU), `t5 functia gardei schimbata -> revenirea refuza (${r})`)
  await db.exec(`${ANTET_TG}${CORP_TG}$tg$`)
  await db.exec('ALTER TABLE public.marketing_postari DISABLE TRIGGER trg_marketing_postari_clip_cunoscut')
  r = await refuza(() => revino(db), /nu sunt cele livrate de 20270318a/)
  ok(r === true, `t5 trigger-ul gardei dezactivat -> revenirea refuza (${r})`)
  await db.exec('ALTER TABLE public.marketing_postari ENABLE TRIGGER trg_marketing_postari_clip_cunoscut')
  await db.exec('GRANT EXECUTE ON FUNCTION public.fn_marketing_postari_clip_cunoscut() TO authenticated')
  r = await refuza(() => revino(db), /nu sunt cele livrate de 20270318a/)
  ok(r === true, `t5 drepturi largite pe functia gardei -> revenirea refuza (${r})`)
  await db.exec('REVOKE EXECUTE ON FUNCTION public.fn_marketing_postari_clip_cunoscut() FROM authenticated')
  await db.exec('DROP TRIGGER trg_marketing_postari_clip_cunoscut ON public.marketing_postari')
  r = await refuza(() => revino(db), /nu sunt cele livrate de 20270318a/)
  ok(r === true && (await fn(db)).md5 === md5(CORP_NOU), `t5 trigger-ul gardei lipsa -> revenirea refuza, ceasul neatins (${r})`)
  await db.exec('CREATE TRIGGER trg_marketing_postari_clip_cunoscut BEFORE UPDATE ON public.marketing_postari FOR EACH ROW EXECUTE FUNCTION public.fn_marketing_postari_clip_cunoscut()')
  await revino(db)
  const g = await tg(db)
  ok((await fn(db)).md5 === MD5_VECHI && g.md5 === null && g.trigger === null, 't5 revenirea trece pe forma livrata (ceasul de azi, garda scoasa)')
}

if (ruleaza('t6')) {
  const N = 200, NP = 30, TICKURI = 288   // 48 h simulate in pasi de 10 min
  const CLIP_LIBER = '9001/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.mp4'
  // lotul pornit "acum" (varsta 0): 200 de clipuri santier (updated_at in urma cu g secunde), un clip liber al carui fisier a fost sters
  // din bucket intre timp (verificarea nu cere fisierele), 30 de incercari in_publicare (functia nu le va atinge: le inchide ceasul la
  // 25 h), o postare publicata veche, martor (nu se atinge)
  const pregatesteLot = async db => {
    await db.exec('RESET ROLE')
    await db.exec(`INSERT INTO public.marketing_postari (site_id, status, publicare_inceput_la, publicare_incercare, fb_video_id, eroare, updated_at)
      SELECT 1, 'in_procesare', now(), gen_random_uuid(), (100000 + g)::text, NULL, now() - g * interval '1 second' FROM generate_series(1, ${N}) g`)
    await db.exec(`INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('marketing-media', '${CLIP_LIBER}', '{"size": 1000, "mimetype": "video/mp4"}')`)
    await db.exec(`INSERT INTO public.marketing_postari (id, tip, titlu, text_postare, clip, status, publicare_inceput_la, publicare_incercare, fb_video_id, updated_at)
      VALUES (9001, 'libera', 'Clip', 'Sarbatori fericite!', '${CLIP_LIBER}', 'in_procesare', now(), gen_random_uuid(), '999001', now() - interval '1 second')`)
    await db.exec("SET storage.allow_delete_query = 'true'; DELETE FROM storage.objects WHERE bucket_id = 'marketing-media'; RESET storage.allow_delete_query")
    await db.exec(`INSERT INTO public.marketing_postari (id, site_id, status, publicare_inceput_la, publicare_incercare, eroare, updated_at)
      SELECT 8000 + g, 1, 'in_publicare', now(), gen_random_uuid(), NULL, now() FROM generate_series(1, ${NP}) g`)
    await db.exec(`INSERT INTO public.marketing_postari (id, site_id, status, publicat_la, fb_post_id, eroare, updated_at) VALUES (9002, 1, 'publicata', now() - interval '40 hours', '1_9', 'martor', '2000-01-01')`)
    return (await db.query("SELECT md5(string_agg(id || ':' || publicare_incercare || ':' || fb_video_id, ',' ORDER BY id)) AS m FROM public.marketing_postari WHERE status = 'in_procesare'")).rows[0].m
  }
  // meta-publish simulat (ca service_role, prin trigger): 'stricat' = nu face nimic; 'partial' = cel mult 20 de clipuri / apel, cu ACEEASI
  // selectie ca functia (prima zi sau ultima verificare > 6 h), cele mai demult verificate intai; Facebook spune mereu "se prelucreaza" ->
  // doar updated_at (rotatia), nimic nu trece la om. Incercarile in_publicare nu le atinge (functia stricata pentru ele).
  const edge = async (db, mod) => {
    if (mod === 'stricat') return
    await db.exec('BEGIN; SET LOCAL ROLE service_role;')
    await db.exec(`WITH lot AS (SELECT id FROM public.marketing_postari WHERE status = 'in_procesare'
        AND (publicare_inceput_la > now() - interval '24 hours' OR updated_at < now() - interval '6 hours') ORDER BY updated_at, id LIMIT 20)
      UPDATE public.marketing_postari p SET updated_at = clock_timestamp() FROM lot l WHERE p.id = l.id AND p.status = 'in_procesare'`)
    await db.exec('COMMIT')
  }
  // ceasul simulat: la fiecare pas timpul trece cu 10 min (publicare_inceput_la si updated_at mutate inapoi), apoi tick-ul (ca pg_cron),
  // apoi functia daca a fost chemata
  const simuleaza = async (db, mod) => {
    const pasi = []
    for (let k = 1; k <= TICKURI; k++) {
      await db.exec("RESET ROLE; UPDATE public.marketing_postari SET publicare_inceput_la = publicare_inceput_la - interval '10 minutes', updated_at = updated_at - interval '10 minutes' WHERE id <> 9002; DELETE FROM net.apeluri;")
      await db.exec('SELECT public.marketing_cron_tick()')
      const apeluri = (await db.query('SELECT count(*)::int AS n FROM net.apeluri')).rows[0].n
      if (apeluri) await edge(db, mod)
      const st = (await db.query("SELECT count(*) FILTER (WHERE status = 'in_procesare')::int AS clipuri, count(*) FILTER (WHERE status = 'in_publicare')::int AS incercari, count(*) FILTER (WHERE status = 'de_verificat' AND eroare LIKE 'Publicarea s-a intrerupt%')::int AS inchise FROM public.marketing_postari")).rows[0]
      pasi.push({ k, varstaMin: 10 * k, apeluri, ...st })
    }
    return pasi
  }
  const verifica = async (db, mod, pasi, amprenta) => {
    const ultim = pasi[pasi.length - 1]
    // clipurile: niciodata la om, toate raman in prelucrare, cu codul si incercarea lor; martorul neatins
    ok(pasi.every(p => p.clipuri === N + 1), `t6 ${mod}: niciun clip nu trece la om in ${TICKURI} tick-uri (toate ${N + 1} raman in prelucrare)`)
    const randuri = (await db.query(`SELECT md5(string_agg(id || ':' || publicare_incercare || ':' || fb_video_id, ',' ORDER BY id)) AS m,
      (SELECT count(*)::int FROM public.marketing_postari WHERE fb_video_id IS NOT NULL AND status <> 'in_procesare') AS altele,
      (SELECT row(status, eroare, updated_at = '2000-01-01')::text FROM public.marketing_postari WHERE id = 9002) AS martor FROM public.marketing_postari WHERE status = 'in_procesare'`)).rows[0]
    ok(randuri.m === amprenta && randuri.altele === 0 && randuri.martor === '(publicata,martor,t)', `t6 ${mod}: codul clipului si incercarea raman pe fiecare rand; martorul publicat neatins (${randuri.martor})`)
    // incercarile in_publicare: ceasul le cheama de la 16 min, functia (stricata pentru ele) nu le atinge, la 25 h le inchide local
    ok(pasi.filter(p => p.varstaMin < 25 * 60).every(p => p.incercari === NP && p.inchise === 0) && pasi.filter(p => p.varstaMin >= 25 * 60).every(p => p.incercari === 0 && p.inchise === NP),
      `t6 ${mod}: cele ${NP} incercari in_publicare raman pana la 25 h, apoi sunt toate inchise local (la om)`)
    // pana la 25 h: apel la fiecare tick (clipurile in prima zi, apoi incercarile in_publicare inca urmarite, pana le inchide ceasul)
    const pana25 = pasi.filter(p => p.varstaMin < 25 * 60)
    ok(pana25.every(p => p.apeluri === 1), `t6 ${mod}: pana la 25 h ceasul cheama functia la fiecare tick (${pana25.length} tick-uri: clipurile din prima zi, apoi incercarile in_publicare)`)
    return ultim
  }
  {
    // functia partiala: dupa 24 h clipurile sunt verificate rar. Ultimele verificari (20 / apel, 201 clipuri = 11 apeluri pe rotatie) sunt
    // la tick-urile 133..143; de la 144 clipurile nu mai sunt "din prima zi", iar functia (acelasi filtru) nu mai bumpa nimic. Pana la 149
    // ceasul mai e tinut de incercarile in_publicare (sub 25 h); la 150 le inchide. Grupul verificat la 133 implineste 6 h la tick-ul 169
    // (+ secundele reale ale simularii), deci primul apel rar e la 169 / 170, apoi cate un apel pe grup (rafale de ~11 la fiecare 6 h).
    const db = await baza(); await aplica(db)
    const a = await pregatesteLot(db)
    const pasi = await simuleaza(db, 'partial')
    await verifica(db, 'functia partiala (20 / apel)', pasi, a)
    const liniste = pasi.filter(p => p.k >= 150 && p.k <= 167)
    ok(liniste.every(p => p.apeluri === 0), `t6 partiala: dupa inchiderea incercarilor, pana la 6 h de la ultima verificare a clipurilor, niciun apel (tick-urile 150..167: ${liniste.map(p => p.apeluri).join('')})`)
    const rare = pasi.filter(p => p.k >= 150 && p.apeluri === 1).map(p => p.k)
    ok(rare[0] >= 168 && rare[0] <= 171 && rare.length >= 11 && rare.length <= 60,
      `t6 partiala: verificarea rara - primul apel la tick-ul ${rare[0]} (6 h de la ultima verificare), ${rare.length} apeluri in tick-urile 150..288 (fata de unul la fiecare tick in prima zi)`)
  }
  {
    // functia stricata (nu muta updated_at): clipurile raman in prelucrare, iar ceasul cheama la fiecare tick (nu exista cale la om; se vede
    // in jurnalul pg_net si in ecran, "de peste o zi")
    const db = await baza(); await aplica(db)
    const a = await pregatesteLot(db)
    const pasi = await simuleaza(db, 'stricat')
    await verifica(db, 'functia stricata', pasi, a)
    ok(pasi.every(p => p.apeluri === 1), 't6 stricata: fara nicio verificare consemnata, ceasul cheama la fiecare tick (si dupa prima zi)')
  }
  // mutantii (amprenta recalculata): fara verificarea rara -> dupa prima zi niciun apel, niciodata; clipuri mereu -> niciun tick de liniste
  for (const [nume, din, in_, prins] of [
    ['fara verificarea rara (dupa 24 h clipul nu mai e verificat niciodata)', " OR updated_at < now() - interval '6 hours')", ')', pasi => pasi.filter(p => p.k >= 150).every(p => p.apeluri === 0)],
    ['clipuri mereu (verificare deasa la nesfarsit)', "(publicare_inceput_la > now() - interval '24 hours' OR updated_at < now() - interval '6 hours')", 'true', pasi => pasi.filter(p => p.k >= 150).every(p => p.apeluri === 1)],
  ]) {
    const db = await baza()
    await aplica(db, cuAmprenta(muteaza(MIG, din, in_)))
    await pregatesteLot(db)
    const pasi = await simuleaza(db, 'partial')
    ok(prins(pasi), `t6 mutant "${nume}" prins`)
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
  const stari = async db => (await db.query(`SELECT count(*) FILTER (WHERE status = 'de_verificat' AND eroare LIKE 'Publicarea s-a intrerupt%')::int AS inchise,
      string_agg(id::text, ',' ORDER BY id) FILTER (WHERE status = 'in_publicare' AND id < 9000) AS ramase, (SELECT count(*)::int FROM net.apeluri) AS apeluri,
      (SELECT status FROM public.marketing_postari WHERE id = 9100) AS programata
    FROM public.marketing_postari`)).rows[0]
  // lotul: n incercari in_publicare expirate (26 h) + postarea programata scadenta 9100, pe care functia CHIAR o poate publica (r5 Jakarinos
  // P2-05): aprobator sintetic cu drept de aprobare (profil + modul + lista aprobatorilor), santier postabil, text nenul, o poza - aceleasi
  // verificari ca publicaPost (fn_marketing_poate_aproba / fn_marketing_santier_postabil / text). Aceeasi fixtura (FIXTURA_9100) trece prin
  // handlerul real in supabase/functions/meta-publish/p1_clip_test.ts
  const lot = async (db, n) => {
    await db.exec('RESET ROLE')
    await db.exec(cont(APROBATOR, '318apr'))
    await db.exec('INSERT INTO public.marketing_santiere (site_id, postabil) VALUES (1, true)')
    await db.exec(`INSERT INTO public.marketing_postari (id, site_id, status, publicare_inceput_la, publicare_incercare)
      SELECT g, 1, 'in_publicare', now() - interval '26 hours', gen_random_uuid() FROM generate_series(1, ${n}) g`)
    await db.exec(`INSERT INTO public.marketing_postari (id, tip, site_id, status, text_postare, poze, programat_la, programat_de, aprobat_de, aprobat_la)
      VALUES (9100, 'santier', 1, 'aprobata', 'Postare programata (proba)', '{r/1.jpg}', now() - interval '1 minute', '${APROBATOR}', '${APROBATOR}', now() - interval '1 hour')`)
    const v = (await db.query(`SELECT public.fn_marketing_poate_aproba('${APROBATOR}') AS apr, public.fn_marketing_santier_postabil(1) AS post,
      (SELECT text_postare ~ '[^[:space:]]' AND cardinality(poze) = 1 AND status = 'aprobata' AND aprobat_de IS NOT NULL AND programat_la <= now() FROM public.marketing_postari WHERE id = 9100) AS gata`)).rows[0]
    if (v.apr !== true || v.post !== true || v.gata !== true) throw new Error(`fixtura 9100 nu e publicabila: ${JSON.stringify(v)}`)
  }
  // rezervarea functiei (meta-publish publicaPost, aceeasi conditie: aprobata, aprobat_de nenul, programat_la trecut), ca service_role prin
  // trigger-ul real; intoarce cate randuri a luat si incercarea
  const rezerva = async db => {
    await db.exec('BEGIN; SET LOCAL ROLE service_role;')
    const r = await db.query(`UPDATE public.marketing_postari SET status = 'in_publicare', publicare_incercare = gen_random_uuid(), publicare_inceput_la = now(),
        programat_la = NULL, eroare = NULL, updated_at = now()
      WHERE id = 9100 AND status = 'aprobata' AND aprobat_de IS NOT NULL AND programat_la IS NOT NULL AND programat_la <= now() RETURNING id, publicare_incercare`)
    await db.exec('COMMIT')
    return r.rows
  }
  // scrierea finala a functiei dupa raspunsul Facebook (publicaPost: CAS pe in_publicare + incercarea rezervata), ca service_role prin trigger
  const publica = async (db, inc) => {
    await db.exec('BEGIN; SET LOCAL ROLE service_role;')
    const r = await db.query(`UPDATE public.marketing_postari SET status = 'publicata', fb_post_id = '1_9100', fb_permalink = 'https://www.facebook.com/1_9100', fb_photo_ids = '{9100_1}',
        fb_video_id = NULL, publicat_de = aprobat_de, publicat_la = now(), eroare = NULL, updated_at = now()
      WHERE id = 9100 AND status = 'in_publicare' AND publicare_incercare = '${inc}' RETURNING id`)
    await db.exec('COMMIT')
    return r.rows.length
  }
  // (a) id 7 refuzat de o regula de proba; restul lotului de 50 + publicarea programata (pleaca la tick-ul 1: apel + rezervarea o ia;
  //     la tick-ul 2 nu mai e nimic de chemat - 7 e peste limita de 25 h - dar refuzul e tot in jurnal)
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
      if (s.inchise !== 49 || s.ramase !== '7' || s.apeluri !== (pas === 1 ? 1 : 0)) rau.push(`tick ${pas}: inchise ${s.inchise}, ramase ${s.ramase}, apeluri ${s.apeluri}`)
      const asteptat = `20270318a marketing_cron_tick: 1 incercari expirate NU au putut fi date omului (id: 7), ${pas === 1 ? 49 : 0} inchise`
      if (!t.note.includes(asteptat)) rau.push(`tick ${pas}: WARNING lipsa / altul (${t.note.join(' | ')})`)
      if (pas === 1) {
        if (s.programata !== 'aprobata') rau.push(`tick 1: postarea programata e ${s.programata} (ceasul nu o atinge)`)
        const luate = await rezerva(db)
        if (luate.length !== 1 || (await stari(db)).programata !== 'in_publicare') rau.push(`rezervarea functiei a luat ${luate.length} randuri (asteptat 1: publicarea programata pleaca)`)
        else {
          const scrise = await publica(db, luate[0].publicare_incercare)
          const p = (await db.query("SELECT status, fb_post_id, publicat_de::text AS de, publicat_la IS NOT NULL AS la FROM public.marketing_postari WHERE id = 9100")).rows[0]
          if (scrise !== 1 || p.status !== 'publicata' || p.fb_post_id !== '1_9100' || p.de !== APROBATOR || !p.la) rau.push(`publicarea programata nu a ajuns 'publicata' (${JSON.stringify(p)})`)
        }
      }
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
    ok(rau.length === 0, `t7 ${eticheta}: ${rau.length ? rau.join('; ') : 'restul lotului la om, inchiderile raman scrise, publicarea programata e luata de rezervare si ajunge publicata, semnal in jurnal'}`)
  }
  // fixtura veche (fara aprobat_de): rezervarea NU o ia (aceeasi conditie ca in functie) - fixtura buna chiar conteaza
  {
    const db = await baza(); await aplica(db)
    await lot(db, 0)
    await db.exec('UPDATE public.marketing_postari SET aprobat_de = NULL WHERE id = 9100')
    const luate = await rezerva(db)
    ok(luate.length === 0 && (await stari(db)).programata === 'aprobata', `t7 fixtura fara aprobat_de: rezervarea nu o ia (${luate.length} randuri), ramane aprobata`)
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

if (ruleaza('t8')) {
  // r5 Jakarinos P1: codul clipului cunoscut nu se poate "pierde" din client. Scrierile sunt cele ale ecranului (PATCH status = 'eroare' pe o
  // postare de_verificat, ca aprobator cu drept, cu JWT) si ale serverului (service_role, meta-publish cu raspunsul lui Facebook), fiecare in
  // tranzactia ei anulata; se citeste SQLSTATE-ul si randul de dupa.
  const CONT = 'c318a000-0000-4000-8000-000000000001'
  const fixtura = async db => {
    await db.exec('RESET ROLE')
    await db.exec(cont(CONT, '318t8'))
    await db.exec(`INSERT INTO public.marketing_postari (id, tip, site_id, titlu, text_postare, poze, status, publicare_incercare, publicare_inceput_la, fb_video_id, eroare)
      VALUES (318001, 'libera', NULL, 'clip', 'proba', '{}', 'de_verificat', gen_random_uuid(), now() - interval '1 hour', '4004', 'neclar'),
             (318002, 'libera', NULL, 'poze', 'proba', '{}', 'de_verificat', gen_random_uuid(), now() - interval '1 hour', NULL, 'neclar'),
             (318003, 'libera', NULL, 'clip 2', 'proba', '{}', 'in_procesare', gen_random_uuid(), now() - interval '1 hour', '4005', NULL)`)
    const v = (await db.query(`SELECT public.fn_marketing_poate_aproba('${CONT}') AS apr`)).rows[0]
    if (v.apr !== true) throw new Error('contul sintetic nu e aprobator cu drept')
  }
  const UPD = id => `UPDATE public.marketing_postari SET status = 'eroare', updated_at = now() WHERE id = ${id} AND status = 'de_verificat'`
  const sonda = id => `SELECT status || '/' || coalesce(fb_video_id, '-') || '/' || coalesce(eroare, '-') AS v FROM public.marketing_postari WHERE id = ${id}`
  const garda = async db => ({
    a: await scrieCa(db, 'authenticated', CONT, UPD(318001), sonda(318001)),   // "nu a aparut" din client pe clipul cu cod
    b: await scrieCa(db, 'authenticated', CONT, UPD(318002), sonda(318002)),   // la fel, pe postarea fara cod (permis)
    c: await scrieCa(db, 'service_role', null, `UPDATE public.marketing_postari SET status = 'eroare', eroare = 'Facebook nu a putut prelucra clipul (proba)', updated_at = now()
         WHERE id = 318001 AND status = 'de_verificat' AND fb_video_id = '4004'`, sonda(318001)),   // serverul, cu raspunsul lui Facebook
    d: await scrieCa(db, 'authenticated', CONT, `UPDATE public.marketing_postari SET status = 'eroare', updated_at = now() WHERE id = 318003`, sonda(318003)),   // in_procesare: regula 20270315a
    e: await scrieCa(db, 'authenticated', CONT, `UPDATE public.marketing_postari SET status = 'eroare', fb_video_id = NULL, updated_at = now() WHERE id = 318001`, sonda(318001)),   // codul golit in aceeasi scriere
    f: await scrieCa(db, 'authenticated', CONT, `UPDATE public.marketing_postari SET status = 'ciorna', updated_at = now() WHERE id = 318001`, sonda(318001)),   // alta trecere din de_verificat (blocata oricum de 20270315a)
  })
  const PERMIS_B = g => g.b.st === '00000 1' && g.b.dupa === 'eroare/-/Verificat de om: postarea nu a aparut pe pagina.'
  const SERVER_C = g => g.c.st === '00000 1' && g.c.dupa === 'eroare/4004/Facebook nu a putut prelucra clipul (proba)'
  // regulile 20270315a raman: clipul in prelucrare e blocat, iar din de_verificat singura trecere a clientului e cea in eroare (restul =
  // postare blocata); codul golit in aceeasi scriere e oprit (de regulile 20270315a azi - camp al serverului; de garda noua dupa migrare,
  // care se uita la OLD si ruleaza prima) - nimic scris nicaieri
  const REGULI_315 = g => g.d.st === 'PT409 MARKETING_POSTARE_BLOCATA' && g.d.dupa === 'in_procesare/4005/-'
    && g.f.st === 'PT409 MARKETING_POSTARE_BLOCATA' && g.f.dupa === 'de_verificat/4004/neclar' && g.e.dupa === 'de_verificat/4004/neclar'
  const REFUZ_A = g => g.a.st === 'PT409 MARKETING_CLIP_CUNOSCUT' && g.a.dupa === 'de_verificat/4004/neclar'
  const AZI = g => g.a.st === '00000 1' && g.a.dupa === 'eroare/4004/Verificat de om: postarea nu a aparut pe pagina.' && g.e.st === '42501 MARKETING_CAMP_SERVER'
    && PERMIS_B(g) && SERVER_C(g) && REGULI_315(g)
  const dupaMigrare = g => REFUZ_A(g) && g.e.st === 'PT409 MARKETING_CLIP_CUNOSCUT' && PERMIS_B(g) && SERVER_C(g) && REGULI_315(g)
  const scurt = g => Object.entries(g).map(([k, v]) => `${k}=${v.st}`).join(' ')
  {
    const db = await baza(); await fixtura(db)
    let g = await garda(db)
    ok(AZI(g), `t8 INAINTE de migrare: "nu a aparut" din client TRECE pe clipul cu cod (defectul: reaprobarea ar retrimite clipul) (${scurt(g)})`)
    await aplica(db)
    g = await garda(db)
    ok(dupaMigrare(g), `t8 DUPA migrare: refuz PT409 MARKETING_CLIP_CUNOSCUT pe clipul cu cod, nimic scris; permis fara cod; serverul trece; regulile 20270315a neschimbate (${scurt(g)})`)
    // ecranul traduce codul (mesajul exact nu conteaza aici, doar ca exista o traducere a codului nou)
    const st = citeste('src/marketing/marketingStari.js')
    ok(st.includes("['MARKETING_CLIP_CUNOSCUT', '"), 't8 ecranul are traducerea codului MARKETING_CLIP_CUNOSCUT (src/marketing/marketingStari.js)')
    await revino(db)
    g = await garda(db)
    ok(AZI(g), `t8 dupa revenire: comportamentul de azi (trece iar) (${scurt(g)})`)
    await aplica(db)
    g = await garda(db)
    ok(dupaMigrare(g), `t8 dupa reaplicare: garda din nou (${scurt(g)})`)
  }
  // mutantii migrarii: slabiri ale conditiei (prinse de proba) sau ale instalarii (prinse de postconditie)
  for (const [nume, din, in_, aparitii, prins, re] of [
    ['fara conditia pe codul clipului (refuza si postarea fara cod)', ' AND OLD.fb_video_id IS NOT NULL', '', 1, g => !PERMIS_B(g)],
    ['fara conditia pe rolul clientului (refuza si serverul)', "current_user IN ('authenticated', 'anon') AND ", '', 1, g => !SERVER_C(g)],
    ['doar pe OLD.status, nu si pe trecerea in eroare (orice scriere a clientului pe clipul de_verificat ar fi refuzata cu codul nou)', " AND NEW.status = 'eroare'", '', 1, g => g.f.st !== 'PT409 MARKETING_POSTARE_BLOCATA'],
    ['alt cod de eroare (42501 in loc de PT409)', "RAISE EXCEPTION 'MARKETING_CLIP_CUNOSCUT' USING ERRCODE = 'PT409';", "RAISE EXCEPTION 'MARKETING_CLIP_CUNOSCUT' USING ERRCODE = '42501';", 1, g => !REFUZ_A(g)],
    ['trigger-ul dezactivat la instalare', '  FOR EACH ROW EXECUTE FUNCTION public.fn_marketing_postari_clip_cunoscut();', '  FOR EACH ROW EXECUTE FUNCTION public.fn_marketing_postari_clip_cunoscut();\nALTER TABLE public.marketing_postari DISABLE TRIGGER trg_marketing_postari_clip_cunoscut;', 1, 'refuz', /nu are forma livrata/],
    ['fara CREATE TRIGGER (functia exista, nu e legata)', 'CREATE TRIGGER trg_marketing_postari_clip_cunoscut BEFORE UPDATE ON public.marketing_postari\n  FOR EACH ROW EXECUTE FUNCTION public.fn_marketing_postari_clip_cunoscut();\n', '', 1, 'refuz', /nu are forma livrata/],
    ['BEFORE INSERT in loc de BEFORE UPDATE', 'trg_marketing_postari_clip_cunoscut BEFORE UPDATE ON', 'trg_marketing_postari_clip_cunoscut BEFORE INSERT ON', 1, 'refuz', /nu are forma livrata/],
    ['pe instructiune, nu pe rand', '  FOR EACH ROW EXECUTE FUNCTION public.fn_marketing_postari_clip_cunoscut();', '  FOR EACH STATEMENT EXECUTE FUNCTION public.fn_marketing_postari_clip_cunoscut();', 1, 'refuz', /nu are forma livrata/],
    ['nume dupa regulile 20270315a (ar rula dupa ele)', 'trg_marketing_postari_clip_cunoscut', 'trg_marketing_postari_zz_clip', 'toate', 'refuz', /nu are forma livrata/],
    ['SECURITY DEFINER pe functia trigger', 'RETURNS trigger\nLANGUAGE plpgsql SECURITY INVOKER SET search_path', 'RETURNS trigger\nLANGUAGE plpgsql SECURITY DEFINER SET search_path', 1, 'refuz', /nu are corpul \/ atributele livrate/],
    ['EXECUTE lasat la authenticated', 'REVOKE ALL ON FUNCTION public.fn_marketing_postari_clip_cunoscut() FROM PUBLIC, anon, authenticated, service_role;', 'REVOKE ALL ON FUNCTION public.fn_marketing_postari_clip_cunoscut() FROM PUBLIC, anon, service_role;', 1, 'refuz', /drepturile pe fn_marketing_postari_clip_cunoscut/],
  ]) {
    const db = await baza(); await fixtura(db)
    let text
    try {
      text = aparitii === 'toate' ? MIG.split(din).join(in_) : muteaza(MIG, din, in_, aparitii)
      text = cuAmprenta(text)
    } catch (e) { ok(false, `t8 mutant "${nume}" INVALID: ${e.message}`); continue }
    if (prins === 'refuz') {
      // postconditia migrarii refuza instalarea; nimic schimbat (ceasul de azi, fara trigger / functie noua)
      const r = await refuza(() => aplica(db, text), re)
      const g = await tg(db)
      ok(r === true && (await fn(db)).md5 === MD5_VECHI && g.md5 === null && g.trigger === null, `t8 mutant "${nume}" refuzat de postconditie, nimic schimbat (${r})`)
    } else {
      try { await aplica(db, text) } catch (e) { ok(false, `t8 mutant "${nume}" INVALID (migrarea mutata nu se aplica): ${e.message}`); continue }
      const g = await garda(db)
      ok(prins(g), `t8 mutant "${nume}" prins de proba (${scurt(g)})`)
    }
  }
}

console.log(`VERDICT 20270318a verificari=${n} esec=${esec}`)
process.exit(esec ? 1 : 0)
