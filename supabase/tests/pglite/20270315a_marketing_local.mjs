// Proba locala a migrarii 20270315a (Marketing: drepturi + postari libere + clip) pe PGlite - NU atinge nicio baza reala.
// Rulare: node supabase/tests/pglite/20270315a_marketing_local.mjs [t1|t2|t3 ...]   (fara argumente = toate)
// PGlite: in .tmp/pglite (npm install --prefix .tmp/pglite @electric-sql/pglite@0.4.6; .tmp e ignorat de git) sau PGLITE_DIR=<folder>.
// Baza: aceeasi pornire ca 20270312a (postgres NOSUPERUSER + BYPASSRLS, rolurile API, auth.uid() din claim) + scheletul
// supabase/tests/20270315a_marketing_schelet.sql (forma productiei din export) + date sintetice "de azi", apoi 20270315a prin runner.
//   t1  aplicarea + testul supabase/tests/20270315a_marketing.test.sql (esec=0); testul nu lasa nimic; datele de azi neatinse
//   t2  revenirea = starea de dinainte; a doua revenire refuzata; reaplicare + test; a doua aplicare / fara marcaj refuzate; revenirea refuza
//       cu date noi (postare libera, fisier in bucket, stare noua) si la deriva; PRE-ul refuza (politica / drept / coloana / trigger
//       diferite de export, postare fara santier, stare necunoscuta, porti rosii)
//   t3  mutanti peste starea migrata (fiecare slabeste O regula); testul SQL trebuie sa pice pe fiecare; mutant care nu se aplica = INVALID
// Iesire: linii "OK ..." / "NU ..." si la final "VERDICT ... esec=<n>"; cod 1 la orice esec.
import { citeste, bazaChat, caRunner } from './20270312a_chat_web_baza.mjs'

process.on('uncaughtException', e => { console.log('EROARE NEASTEPTATA: ' + e.message); process.exit(1) })
process.on('unhandledRejection', e => { console.log('EROARE NEASTEPTATA: ' + (e && e.message)); process.exit(1) })
const alese = process.argv.slice(2)
const ruleaza = t => alese.length === 0 || alese.includes(t)
let esec = 0, n = 0
const ok = (c, m) => { n++; if (c) console.log('OK  ' + m); else { esec++; console.log('NU  ' + m) } }

const NUME = '20270315a_marketing_drepturi_media'
const MIG = citeste(`supabase/migrations/${NUME}.sql`), REV = citeste(`supabase/revenire/${NUME}_ROLLBACK.sql`)
const TEST = citeste('supabase/tests/20270315a_marketing.test.sql'), SCHELET = citeste('supabase/tests/20270315a_marketing_schelet.sql')
const aplica = (db, text = MIG, o) => caRunner(db, NUME, text, o)
const revino = (db, text = REV, o) => caRunner(db, NUME + '_ROLLBACK', text, o)

// date "de azi" (sintetice, NU reale): un owner, un editor, un santier postabil, 3 postari (publicata, ciorna, aprobata programata)
const DATE_AZI = `
INSERT INTO auth.users (id, email) SELECT ('d0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'azi' || i || '@example.invalid' FROM generate_series(1, 3) i;
INSERT INTO public.profiles (id, email, name, is_owner) SELECT id, email, 'AZI ' || right(id::text, 2), right(id::text, 2) = '01' FROM auth.users WHERE id::text LIKE 'd0000000-%';
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('d0000000-0000-4000-8000-000000000002', 'marketing', 'editor');
INSERT INTO public.marketing_aprobatori (profile_id) VALUES ('d0000000-0000-4000-8000-000000000003');
INSERT INTO public.sites (name) VALUES ('Santier azi 1'), ('Santier azi 2');
INSERT INTO public.marketing_santiere (site_id, postabil, descriere_publica) VALUES (1, true, 'retea'), (2, false, NULL);
INSERT INTO public.marketing_postari (site_id, poze, text_postare, status, creat_de, aprobat_de, publicat_la, fb_post_id) VALUES
  (1, '{2026/a.jpg}', 'publicat', 'publicata', 'd0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001', '2026-11-01', '1_2'),
  (1, '{2026/b.jpg}', '', 'ciorna', 'd0000000-0000-4000-8000-000000000002', NULL, NULL, NULL);
INSERT INTO public.marketing_postari (site_id, poze, text_postare, status, aprobat_de, programat_la) VALUES (1, '{2026/c.jpg}', 'programat', 'aprobata', 'd0000000-0000-4000-8000-000000000001', '2027-01-05');
INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('rapoarte-zilnice', '2026/a.jpg', 'd0000000-0000-4000-8000-000000000002');
`
async function bazaAzi() { const db = await bazaChat({ schelet: SCHELET }); await db.exec(DATE_AZI); await db.exec('RESET ROLE'); return db }

// starea comparata: politicile, bucket-urile, functiile public, tabelele public (cu drepturi), trigger-ele, coloanele marketing, comentariile,
// datele marketing si obiectele Storage
async function stare(db) {
  await db.exec('RESET ROLE')
  return (await db.query(`SELECT
    (SELECT string_agg(polrelid::regclass::text || '.' || polname || ':' || polcmd::text || ':' || polpermissive::text || ':' || array_to_string(polroles, '+') || ':' || coalesce(pg_get_expr(polqual, polrelid), '-') || ':' || coalesce(pg_get_expr(polwithcheck, polrelid), '-'), ' | ' ORDER BY polrelid::regclass::text, polname)
       FROM pg_policy) AS pol,
    (SELECT string_agg(row(b.id, b.name, b.public, b.file_size_limit, b.allowed_mime_types)::text, ' | ' ORDER BY b.id) FROM storage.buckets b) AS bk,
    (SELECT string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':' || coalesce(p.proacl::text, '-'), ',' ORDER BY p.oid::regprocedure::text COLLATE "C")
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f') AS fn,
    (SELECT string_agg(c.relname || ':' || c.relkind::text || ':' || (SELECT coalesce(string_agg(x, ',' ORDER BY x), '-') FROM (SELECT pg_get_userbyid(a.grantee) || '=' || a.privilege_type AS x FROM aclexplode(c.relacl) a) q), ',' ORDER BY c.relname)
       FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace) AS tab,
    (SELECT string_agg(t.tgrelid::regclass::text || '.' || t.tgname, ',' ORDER BY t.tgrelid::regclass::text, t.tgname) FROM pg_trigger t WHERE NOT t.tgisinternal) AS trg,
    (SELECT string_agg(a.attrelid::regclass::text || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' ORDER BY a.attrelid::regclass::text, a.attnum)
       FROM pg_attribute a WHERE a.attrelid IN ('public.marketing_postari'::regclass, 'public.marketing_santiere'::regclass) AND a.attnum > 0 AND NOT a.attisdropped) AS col,
    (SELECT string_agg(conname || ':' || pg_get_constraintdef(oid), ',' ORDER BY conname) FROM pg_constraint WHERE conrelid = 'public.marketing_postari'::regclass) AS con,
    (SELECT string_agg(p.proname || '=' || coalesce(obj_description(p.oid, 'pg_proc'), '-'), ' | ' ORDER BY p.proname) FROM pg_proc p WHERE p.proname LIKE 'fn_izo_porti%') AS com,
    obj_description('public.marketing_postari'::regclass, 'pg_class') AS comtab,
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(concat_ws('|', m.id, m.site_id, m.poze, m.text_postare, m.status, m.creat_de, m.aprobat_de, m.programat_la, m.fb_post_id, m.updated_at), chr(30) ORDER BY m.id), '')) FROM public.marketing_postari m) AS post,
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(s.*)::text, chr(30) ORDER BY s.site_id), '')) FROM public.marketing_santiere s) AS sant,
    (SELECT count(*)::text || ':' || md5(coalesce(string_agg(row(o.bucket_id, o.name, o.owner_id, o.metadata)::text, chr(30) ORDER BY o.bucket_id, o.name), '')) FROM storage.objects o) AS obj,
    public.fn_izo_porti_lipsa()::text AS lipsa`)).rows[0]
}
const egalStare = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const difera = (a, b) => Object.keys(a).filter(k => a[k] !== b[k]).join(', ')

async function testSql(db) {
  const note = []
  let eroare = null
  try {
    await db.exec('RESET ROLE'); await db.exec("SET clona.da = 'da'")
    await db.exec(TEST, { onNotice: x => note.push(x.message) })
  } catch (e) { eroare = e.message; try { await db.exec('ROLLBACK') } catch { /* anulata */ } }
  await db.exec('RESET ROLE'); await db.exec('RESET clona.da')
  const v = note.find(x => x.startsWith('TEST 20270315a: verificari=')) || ''
  const m = v.match(/verificari=(\d+) esec=(\d+)/)
  return { note, eroare, verificari: m ? +m[1] : 0, esecuri: m ? +m[2] : -1, nu: note.filter(x => x.startsWith('NU  ')) }
}
const asteaptaRefuz = async (p, re, m) => { try { await p; ok(false, m + ' (a trecut)') } catch (e) { ok(re.test(e.message), m + ' -> ' + e.message.slice(0, 140)) } }

if (ruleaza('t1')) {
  console.log('--- t1: aplicare + test SQL')
  const db = await bazaAzi()
  const inainte = await stare(db)
  const jurnal = await aplica(db)
  ok(true, 't1 migrarea s-a aplicat (NOTICE: ' + jurnal.length + ')')
  const dupa = await stare(db)
  for (const k of ['sant', 'obj']) ok(dupa[k] === inainte[k], `t1 datele de azi neatinse (${k})`)
  ok(dupa.post === inainte.post, 't1 postarile de azi neatinse (inclusiv cea aprobata + programata)')
  ok(dupa.lipsa === '{}', 't1 portile Izometrie verzi dupa')
  const r = await testSql(db)
  for (const x of r.nu) console.log('    ' + x)
  if (r.eroare) console.log('    eroare: ' + r.eroare)
  ok(!r.eroare && r.esecuri === 0 && r.verificari >= 120, `t1 testul SQL: verificari=${r.verificari} esec=${r.esecuri}`)
  ok(egalStare(await stare(db), dupa), 't1 testul nu lasa nimic (ROLLBACK)')
  await db.close()
}

if (ruleaza('t2')) {
  console.log('--- t2: revenire, refuzuri, reaplicare')
  {
    const db = await bazaAzi()
    const inainte = await stare(db)
    await aplica(db)
    const dupa = await stare(db)
    await revino(db)
    const rev = await stare(db)
    ok(egalStare(rev, inainte), 't2 dupa revenire = starea de dinainte' + (egalStare(rev, inainte) ? '' : ' (difera: ' + difera(rev, inainte) + ')'))
    await asteaptaRefuz(revino(db), /20270315a revenire/, 't2 a doua revenire refuzata')
    ok(egalStare(await stare(db), rev), 't2 a doua revenire n-a schimbat nimic')
    await aplica(db)
    const dupa2 = await stare(db)
    ok(egalStare({ ...dupa2, post: '' }, { ...dupa, post: '' }), 't2 reaplicarea = prima aplicare' + (egalStare({ ...dupa2, post: '' }, { ...dupa, post: '' }) ? '' : ' (difera: ' + difera(dupa2, dupa) + ')'))
    const r = await testSql(db)
    for (const x of r.nu) console.log('    ' + x)
    ok(!r.eroare && r.esecuri === 0, `t2 testul dupa reaplicare: verificari=${r.verificari} esec=${r.esecuri}`)
    await asteaptaRefuz(aplica(db), /20270315a: /, 't2 a doua aplicare refuzata')
    await asteaptaRefuz(revino(db, REV, { marcaj: false }), /garda start/, 't2 revenirea fara marcaj refuzata')
    for (const [nume, sql, undo, re] of [
      ['fisier in bucket', `INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ('marketing-media', '1/e0000000-0000-4000-8000-000000000001.jpg', 'x')`,
        `SELECT set_config('storage.allow_delete_query', 'true', false); DELETE FROM storage.objects WHERE bucket_id = 'marketing-media'; SELECT set_config('storage.allow_delete_query', 'false', false)`, /fisiere in bucket/],
      ['postare libera', `INSERT INTO public.marketing_postari (tip, titlu) VALUES ('libera', 'Craciun')`, `DELETE FROM public.marketing_postari WHERE tip = 'libera'`, /date noi/],
      ['stare noua', `UPDATE public.marketing_postari SET status = 'de_verificat', publicare_incercare = gen_random_uuid(), publicare_inceput_la = now() WHERE id = 3`,
        `UPDATE public.marketing_postari SET status = 'aprobata', publicare_incercare = NULL, publicare_inceput_la = NULL WHERE id = 3`, /date noi/],
      // r1 Jakarinos P2-6: fiecare coloana noua singura (CHECK-urile le permit pe o postare de santier in ciorna)
      ['doar ora incercarii', `UPDATE public.marketing_postari SET publicare_inceput_la = now() WHERE id = 3`,
        `UPDATE public.marketing_postari SET publicare_inceput_la = NULL WHERE id = 3`, /date noi/],
      ['doar titlul pe santier', `UPDATE public.marketing_postari SET titlu = 'x' WHERE id = 3`,
        `UPDATE public.marketing_postari SET titlu = NULL WHERE id = 3`, /date noi/],
      ['politica scoasa', 'DROP POLICY marketing_media_r_citire ON storage.objects',
        `CREATE POLICY marketing_media_r_citire ON storage.objects AS RESTRICTIVE FOR SELECT TO anon, authenticated USING ((bucket_id IS DISTINCT FROM 'marketing-media'::text) OR public.fn_marketing_media_permis(name, 'select'))`, /deriva/],
      ['drept dat lui anon', 'GRANT SELECT ON public.marketing_postari TO anon', 'REVOKE SELECT ON public.marketing_postari FROM anon', /deriva/],
      ['trigger oprit', 'ALTER TABLE public.marketing_postari DISABLE TRIGGER trg_marketing_postari_reguli', 'ALTER TABLE public.marketing_postari ENABLE TRIGGER trg_marketing_postari_reguli', /deriva/],
      ['antet schimbat (COST)', 'ALTER FUNCTION public.fn_marketing_poate_aproba(uuid) COST 5', 'ALTER FUNCTION public.fn_marketing_poate_aproba(uuid) COST 100', /deriva/],
      ['bucket largit', `UPDATE storage.buckets SET file_size_limit = 524288000 WHERE id = 'marketing-media'`, `UPDATE storage.buckets SET file_size_limit = 209715200 WHERE id = 'marketing-media'`, /deriva/],
      ['comentariul sters', 'COMMENT ON TABLE public.marketing_postari IS NULL', null, /comentariul/]]) {
      const comentariu = (await db.query(`SELECT obj_description('public.marketing_postari'::regclass, 'pg_class') AS c`)).rows[0].c
      const s0 = await stare(db)
      await db.exec(sql)
      const s1 = await stare(db)
      await asteaptaRefuz(revino(db), re, `t2 revenirea refuza (${nume})`)
      ok(egalStare(await stare(db), s1), `t2 refuzul (${nume}) n-a schimbat nimic`)
      await db.exec(undo || `COMMENT ON TABLE public.marketing_postari IS '${comentariu.replace(/'/g, "''")}'`)
      const s2 = await stare(db)
      ok(egalStare({ ...s2, post: '' }, { ...s0, post: '' }), `t2 (${nume}): starea refacuta pentru pasul urmator` + (egalStare({ ...s2, post: '' }, { ...s0, post: '' }) ? '' : ' (difera: ' + difera(s2, s0) + ')'))
    }
    await revino(db)
    const fin = await stare(db)
    ok(egalStare({ ...fin, post: '' }, { ...inainte, post: '' }), 't2 revenirea finala = starea de dinainte' + (egalStare({ ...fin, post: '' }, { ...inainte, post: '' }) ? '' : ' (difera: ' + difera(fin, inainte) + ')'))
    await db.close()
  }
  {
    const db = await bazaAzi()
    const s0 = await stare(db)
    await asteaptaRefuz(aplica(db, MIG, { marcaj: false }), /garda start/, 't2 aplicarea fara marcaj refuzata')
    await asteaptaRefuz(caRunner(db, 'alt_nume', MIG), /garda start/, 't2 aplicarea cu marcajul altei migrari refuzata')
    ok(egalStare(await stare(db), s0), 't2 refuzurile garzii n-au schimbat nimic')
    await db.close()
  }
  for (const [nume, sql, re] of [
    ['o politica in plus pe postari', `CREATE POLICY strain ON public.marketing_postari FOR SELECT TO anon USING (true)`, /politicile tabelelor/],
    ['politica de azi schimbata', `DROP POLICY mk_post_sel ON public.marketing_postari; CREATE POLICY mk_post_sel ON public.marketing_postari FOR SELECT USING (true)`, /politicile tabelelor/],
    ['drept in plus (TRUNCATE lui anon)', 'GRANT TRUNCATE ON public.marketing_postari TO anon', /drepturile clientilor/],
    ['coloana in plus', 'ALTER TABLE public.marketing_postari ADD COLUMN tip text', /coloanele/],
    ['trigger existent', `CREATE FUNCTION public.t_x() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END'; CREATE TRIGGER t_x BEFORE UPDATE ON public.marketing_santiere FOR EACH ROW EXECUTE FUNCTION public.t_x()`, /trigger/],
    ['postare fara santier', `INSERT INTO public.marketing_postari (site_id, text_postare) VALUES (NULL, 'veche')`, /fara santier/],
    ['stare necunoscuta', `UPDATE public.marketing_postari SET status = 'programata' WHERE id = 2`, /stare necunoscuta/],
    ['acelasi id Facebook pe doua randuri', `UPDATE public.marketing_postari SET fb_post_id = 'dublu' WHERE id IN (1, 2)`, /legata de mai multe/],
    ['bucket-ul exista deja', `INSERT INTO storage.buckets (id, name, public) VALUES ('marketing-media', 'marketing-media', true)`, /exista deja/],
    ['o functie fn_marketing_ exista', `CREATE FUNCTION public.fn_marketing_x() RETURNS int LANGUAGE sql AS 'SELECT 1'`, /exista deja/],
    ['RLS oprit pe postari', 'ALTER TABLE public.marketing_postari DISABLE ROW LEVEL SECURITY', /RLS/],
    ['portile Izometrie rosii', `COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS 'porti=x'`, /portile Izometrie/]]) {
    const db = await bazaAzi()
    await db.exec(sql)
    const s1 = await stare(db)
    await asteaptaRefuz(aplica(db), re, `t2 PRE: ${nume} -> aplicarea refuzata`)
    ok(egalStare(await stare(db), s1), `t2 PRE: ${nume} -> nimic schimbat`)
    await db.close()
  }
}

// mutantii: fiecare slabeste O regula peste starea migrata; testul SQL trebuie sa pice
const fn = nume => {
  const a = MIG.indexOf(`CREATE FUNCTION public.${nume}(`); if (a < 0) throw new Error('functie lipsa ' + nume)
  const b = MIG.indexOf('$fn$;', a); return MIG.slice(a, b + 5).replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
}
const inloc = (t, vechi, nou) => { const k = t.split(vechi).length - 1; if (k !== 1) throw new Error(`mutant: "${vechi.slice(0, 60)}" apare de ${k} ori`); return t.replace(vechi, () => nou) }
const REG = () => fn('fn_marketing_postari_reguli')
const MUTANTI = [
  ['anon cu SELECT / INSERT pe postari', () => 'GRANT SELECT, INSERT ON public.marketing_postari TO anon; GRANT USAGE ON SEQUENCE public.marketing_postari_id_seq TO anon'],
  ['citirea pentru orice autentificat (politica veche)', () => 'DROP POLICY marketing_postari_citire ON public.marketing_postari; CREATE POLICY marketing_postari_citire ON public.marketing_postari FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL)'],
  ['scrierea pentru orice autentificat', () => 'DROP POLICY marketing_postari_modificare ON public.marketing_postari; CREATE POLICY marketing_postari_modificare ON public.marketing_postari FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL)'],
  ['serverul schimba continutul in afara ciornei (r1 P1-3)', () => inloc(REG(), "IF OLD.status NOT IN ('ciorna', 'eroare', 'aprobata') OR NEW.status NOT IN ('ciorna', 'eroare', 'aprobata') THEN", 'IF false THEN')],
  ['fb_post_id fara unicitate', () => 'DROP INDEX public.marketing_postari_fb_post_id_unic'],
  ['fb_video_id fara unicitate', () => 'DROP INDEX public.marketing_postari_fb_video_id_unic'],
  ['clientii pot sterge postari', () => 'GRANT DELETE ON public.marketing_postari TO authenticated; CREATE POLICY d ON public.marketing_postari FOR DELETE TO authenticated USING (true)'],
  ['viewer = editor', () => inloc(fn('fn_marketing_poate_edita'), "IN ('owner', 'admin', 'editor')", "IN ('owner', 'admin', 'editor', 'viewer')")],
  ['aprobator fara drept de editare', () => inloc(fn('fn_marketing_poate_aproba'), 'SELECT public.fn_marketing_poate_edita(p_uid)\n     AND', 'SELECT')],
  ['admin = aprobator', () => inloc(fn('fn_marketing_poate_aproba'), "fn_marketing_nivel(p_uid) = 'owner'", "fn_marketing_nivel(p_uid) IN ('owner', 'admin')")],
  ['aprobat_de din client', () => inloc(REG(), 'NEW.aprobat_de := v_uid; NEW.aprobat_la := now(); NEW.eroare := NULL;', 'NEW.eroare := NULL;')],
  ['creat_de din client', () => inloc(REG(), 'NEW.creat_de := v_uid; ', '')],
  ['programat_de din client', () => inloc(REG(), '      NEW.programat_de := v_uid;\n    END IF;', '    END IF;')],
  ['aprobarea fara drept de aprobator', () => inloc(REG(), "IF v_trecere IN ('ciorna>aprobata', 'eroare>aprobata') THEN\n      IF NOT public.fn_marketing_poate_aproba(v_uid) THEN", "IF v_trecere IN ('ciorna>aprobata', 'eroare>aprobata') THEN\n      IF false THEN")],
  ['programarea de catre orice editor', () => inloc(REG(), "ELSIF NEW.programat_la IS DISTINCT FROM OLD.programat_la OR NEW.programat_de IS DISTINCT FROM OLD.programat_de THEN\n      IF NOT public.fn_marketing_poate_aproba(v_uid) THEN", "ELSIF NEW.programat_la IS DISTINCT FROM OLD.programat_la OR NEW.programat_de IS DISTINCT FROM OLD.programat_de THEN\n      IF false THEN")],
  ['continutul schimbat nu anuleaza aprobarea', () => inloc(REG(), "IF OLD.status = 'aprobata' OR NEW.status = 'aprobata' THEN", 'IF false THEN')],
  ['pozele nu fac parte din continut', () => inloc(REG(), 'OR NEW.poze IS DISTINCT FROM OLD.poze OR NEW.clip IS DISTINCT FROM OLD.clip\n', 'OR NEW.clip IS DISTINCT FROM OLD.clip\n')],
  ['client scrie campurile Facebook', () => inloc(REG(), 'OR NEW.fb_post_id IS DISTINCT FROM OLD.fb_post_id ', '')],
  ['client scrie mesajul de eroare', () => inloc(REG(), '\n     OR (NEW.eroare IS DISTINCT FROM OLD.eroare AND NEW.eroare IS NOT NULL) THEN', ' THEN')],
  ['client marcheaza publicata', () => inloc(REG(), "'aprobata>ciorna', 'ciorna>anulata'", "'aprobata>ciorna', 'ciorna>publicata', 'ciorna>anulata'")],
  ['client creeaza direct aprobata', () => inloc(REG(), "IF NEW.status IS DISTINCT FROM 'ciorna' THEN\n      RAISE EXCEPTION 'MARKETING_TRECERE_NEPERMISA'", "IF false THEN\n      RAISE EXCEPTION 'MARKETING_TRECERE_NEPERMISA'")],
  ['postarea in publicare se poate edita', () => inloc(REG(), "IF OLD.status NOT IN ('ciorna', 'eroare', 'aprobata') AND", "IF OLD.status NOT IN ('ciorna', 'eroare', 'aprobata', 'in_publicare', 'publicata', 'anulata') AND")],
  ['"nu a aparut" de catre orice editor', () => inloc(REG(), "ELSIF v_trecere = 'de_verificat>eroare' THEN\n      -- omul a verificat pagina: postarea NU a aparut; abia acum se poate reaproba (o noua incercare)\n      IF NOT public.fn_marketing_poate_aproba(v_uid) THEN", "ELSIF v_trecere = 'de_verificat>eroare' THEN\n      IF false THEN")],
  ['santier nepostabil la creare', () => inloc(REG(), "IF NEW.tip = 'santier' AND public.fn_marketing_santier_postabil(NEW.site_id) IS NOT TRUE THEN\n      RAISE EXCEPTION 'MARKETING_SANTIER_NEPOSTABIL' USING ERRCODE = 'PT400';\n    END IF;\n    IF v_media THEN", 'IF v_media THEN')],
  ['text gol se aproba', () => inloc(REG(), "IF NEW.text_postare !~ '[^[:space:]]' THEN", 'IF false THEN')],
  ['libera fara fisiere se aproba', () => inloc(REG(), "CASE WHEN cardinality(NEW.poze) = 0 AND NEW.clip IS NULL THEN 'MARKETING_MEDIA_GOL' END", 'NULL')],
  ['fisierele nu se verifica la atasare', () => inloc(REG(), "  IF v_media AND NEW.tip = 'libera' THEN\n    v_motiv := public.fn_marketing_media_lipsa(NEW.id, NEW.poze, NEW.clip);\n    IF v_motiv IS NOT NULL THEN RAISE EXCEPTION '%', v_motiv USING ERRCODE = 'PT400'; END IF;\n  END IF;\n\n  -- trecerile", '  -- trecerile')],
  ['tipul fisierului nu se verifica', () => inloc(fn('fn_marketing_media_lipsa'), "IF (v_meta ->> 'mimetype') IS DISTINCT FROM", 'IF false AND (v_meta ->> \'mimetype\') IS DISTINCT FROM')],
  ['poza fara plafon de 15 MB', () => inloc(fn('fn_marketing_media_lipsa'), 'ELSE 15728640 END', 'ELSE 209715200 END')],
  ['clip si poze impreuna', () => inloc(fn('fn_marketing_media_forma'), '     AND NOT (p_clip IS NOT NULL AND coalesce(cardinality(p_poze), 0) > 0)\n', '')],
  ['poza duplicata', () => inloc(fn('fn_marketing_media_forma'), "     AND (SELECT count(DISTINCT x) FROM unnest(p_poze) x) = coalesce(cardinality(p_poze), 0)\n", '\n')],
  ['Storage incarcare pentru viewer', () => inloc(fn('fn_marketing_media_permis'), "RETURN public.fn_marketing_poate_edita(v_uid)\n       AND EXISTS (SELECT 1 FROM public.marketing_postari p WHERE p.id = v_id AND p.tip = 'libera' AND p.status IN ('ciorna', 'eroare'));",
    "RETURN public.fn_marketing_poate_vedea(v_uid)\n       AND EXISTS (SELECT 1 FROM public.marketing_postari p WHERE p.id = v_id AND p.tip = 'libera' AND p.status IN ('ciorna', 'eroare'));")],
  ['Storage incarcare si dupa aprobare', () => inloc(fn('fn_marketing_media_permis'), "AND p.status IN ('ciorna', 'eroare'));", ');')],
  ['Storage cale fara uuid', () => inloc(fn('fn_marketing_media_permis'), "/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|png|mp4)$'", "/[A-Za-z0-9_-]{1,100}[.](jpg|png|mp4)$'")],
  ['Storage accepta mov', () => inloc(fn('fn_marketing_media_permis'), '[.](jpg|png|mp4)$', '[.](jpg|png|mp4|mov)$')],
  ['Storage citire pentru orice autentificat', () => inloc(fn('fn_marketing_media_permis'), "RETURN public.fn_marketing_poate_vedea(v_uid)\n       AND", 'RETURN')],
  ['Storage fara stratul restrictiv de citire', () => 'DROP POLICY marketing_media_r_citire ON storage.objects'],
  ['Storage fara stratul restrictiv de incarcare', () => 'DROP POLICY marketing_media_r_incarcare ON storage.objects'],
  ['Storage fara stratul restrictiv de modificare', () => 'DROP POLICY marketing_media_r_modificare ON storage.objects'],
  ['Storage fara stratul restrictiv de stergere', () => 'DROP POLICY marketing_media_r_stergere ON storage.objects'],
  ['santiere: postabil pentru orice editor', () => inloc(fn('fn_marketing_santiere_reguli'), "AND public.fn_marketing_nivel(v_uid) IS DISTINCT FROM 'owner' THEN", 'AND false THEN')],
  ['santiere: updated_by din client', () => inloc(fn('fn_marketing_santiere_reguli'), 'NEW.updated_by := v_uid; ', '')],
  ['santiere: citire pentru orice autentificat', () => 'DROP POLICY marketing_santiere_citire ON public.marketing_santiere; CREATE POLICY marketing_santiere_citire ON public.marketing_santiere FOR SELECT TO authenticated USING (true)'],
  ['aprobatori: clientii ii scriu', () => 'GRANT INSERT ON public.marketing_aprobatori TO authenticated; CREATE POLICY i ON public.marketing_aprobatori FOR INSERT TO authenticated WITH CHECK (true)'],
  ['libera fara titlu', () => 'ALTER TABLE public.marketing_postari DROP CONSTRAINT marketing_postari_tip_forma'],
  ['stari fara lista alba', () => 'ALTER TABLE public.marketing_postari DROP CONSTRAINT marketing_postari_status_lista'],
  ['in_publicare fara id de incercare', () => 'ALTER TABLE public.marketing_postari DROP CONSTRAINT marketing_postari_incercare_forma'],
  ['trigger-ul serverului nu verifica fisierele', () => inloc(REG(), "  IF NOT v_client THEN\n    -- server (service_role = meta-publish, postgres = migrari / cron): fisierele postarii libere tot trebuie sa existe\n    IF v_media AND NEW.tip = 'libera' THEN", "  IF NOT v_client THEN\n    IF false THEN")],
]

if (ruleaza('t3')) {
  console.log('--- t3: mutanti peste starea migrata (' + MUTANTI.length + ')')
  const db = await bazaAzi()
  await aplica(db)
  const s0 = await stare(db)
  for (const [nume, f] of MUTANTI) {
    let sql
    try { sql = f() } catch (e) { ok(false, `t3 mutant INVALID (${nume}): ${e.message}`); continue }
    try { await db.exec('BEGIN'); await db.exec(sql) } catch (e) { try { await db.exec('ROLLBACK') } catch { /* */ } ok(false, `t3 mutant INVALID (${nume}): nu se aplica: ${e.message.slice(0, 120)}`); continue }
    const r = await testSql(db)
    try { await db.exec('ROLLBACK') } catch { /* deja anulata */ }
    ok(r.esecuri > 0 || !!r.eroare, `t3 prins: ${nume} -> ` + (r.nu.length ? r.nu.slice(0, 2).map(x => x.slice(4, 80)).join(' ; ') : (r.eroare || 'NIMIC').slice(0, 100)))
    if (!egalStare(await stare(db), s0)) { ok(false, `t3 starea nu s-a refacut dupa mutantul ${nume}`); break }
  }
  await db.exec('BEGIN')
  const r = await testSql(db)
  try { await db.exec('ROLLBACK') } catch { /* */ }
  ok(!r.eroare && r.esecuri === 0, `t3 control (fara mutant, aceeasi forma): verificari=${r.verificari} esec=${r.esecuri}`)
  await db.close()
}

console.log(`VERDICT ${NUME} local: verificari=${n} esec=${esec}`)
process.exit(esec ? 1 : 0)
