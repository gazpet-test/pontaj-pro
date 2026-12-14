// Exclusiv PostgreSQL WASM în memorie. Fără conexiuni, secrete sau bază externă.
// Porțile: fixture E2 reală; E3/E3b/E4 verifică ștampilele, nu schema completă de producție.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { construiestePortiReale } from './fixturi/porti_reale_e2.mjs'
const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1')
const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8').replace(/\r/g, '')
const NAME = '20270204a_izometrie_inventar_tronson'
const MIG = read(`supabase/migrations/${NAME}.sql`), REV = read(`supabase/revenire/${NAME}_ROLLBACK.sql`)
const m14 = read('supabase/migrations/20270114a_izometrie_buletine_ndt.sql')
const m15 = read('supabase/migrations/20270115b_izometrie_ndt_citiri.sql')
const m16 = read('supabase/migrations/20270116a_izometrie_coordonate_clase_subcontr.sql')
function fn(t, n) {
  const start = t.search(new RegExp('CREATE (?:OR REPLACE )?FUNCTION public\\.' + n + '\\('))
  assert(start >= 0, n)
  return t.slice(start, t.indexOf('$f$;', t.indexOf('AS $f$', start)) + 5)
}
const scalar = async (db, q) => Object.values((await db.query(q)).rows[0])[0]
const setup = `
  ALTER TABLE public.profiles ADD COLUMN is_owner boolean, ADD COLUMN employee_id bigint;
  ALTER TABLE public.executie_proiecte ADD COLUMN mp_employee_id bigint;
  ALTER TABLE public.executie_tronsoane ADD COLUMN cod text;
  ALTER TABLE public.executie_pachete_lansare ADD COLUMN tronson_id bigint, ADD COLUMN updated_at timestamptz,
    ADD COLUMN km_start_m numeric, ADD COLUMN revizie integer, ADD COLUMN cod_document_full text;
  ALTER TABLE public.executie_tevi ADD COLUMN poz_in_pachet integer, ADD COLUMN tip_rand text, ADD COLUMN serie_unica text,
    ADD COLUMN sudura_cod text, ADD COLUMN sudura_refacuta boolean, ADD COLUMN lungime_m numeric, ADD COLUMN tip text,
    ADD COLUMN dimensiune text, ADD COLUMN sarja text, ADD COLUMN unghi_curba numeric, ADD COLUMN lot text,
    ADD COLUMN observatii text, ADD COLUMN pm_cod text, ADD COLUMN pa_ut_cod text, ADD COLUMN ut_cod text;
  CREATE TABLE auth.test_actor (id uuid);
  INSERT INTO auth.test_actor VALUES ('00000000-0000-4000-8000-000000000001');
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = auth,pg_temp AS $$ SELECT id FROM auth.test_actor $$;
  GRANT USAGE ON SCHEMA auth TO authenticated;
  CREATE FUNCTION public.fn_executie_proiect_permis(bigint, boolean) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT $1 = 1 $$;
  CREATE FUNCTION public.fn_executie_pachete_acces(boolean) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
  CREATE TABLE public.sud_buletine (id bigint PRIMARY KEY, versiune integer, proiect_id bigint, tronson_id bigint, stare text);
  CREATE TABLE public.sud_suduri_eliminate (id bigint PRIMARY KEY, tronson_id bigint, cheie text, activ boolean);
  CREATE TABLE public.sud_metode_proiect (proiect_id bigint PRIMARY KEY, metode text[]);
  CREATE TABLE public.sud_coordonate (id bigint PRIMARY KEY, proiect_id bigint, tronson_id bigint, stare text);
  CREATE TABLE public.sud_clase_surse (id bigint PRIMARY KEY, versiune integer, proiect_id bigint, tronson_id bigint, stare text);
  ${m14.slice(m14.indexOf('CREATE TABLE public.sud_export_deblocari'), m14.indexOf('-- ─', m14.indexOf('CREATE INDEX sud_exporturi_pachet_ix')))}
  ${fn(m14, 'fn_sud_drept')}
  ${fn(m14, 'fn_sud_export_deblocheaza')}
  ${fn(m15, 'fn_sud_amprenta_pachet')}
  ${fn(m16, 'fn_sud_export_inregistreaza')}
  ALTER TABLE public.sud_exporturi ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.sud_export_deblocari ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.sud_exporturi, public.sud_export_deblocari FROM PUBLIC, anon, authenticated;
  GRANT SELECT ON public.sud_exporturi, public.sud_export_deblocari TO authenticated;
  CREATE POLICY sud_exporturi_citire ON public.sud_exporturi FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND public.fn_sud_drept(proiect_id, 'citire'));
  CREATE POLICY sud_export_deblocari_citire ON public.sud_export_deblocari FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND public.fn_sud_drept(proiect_id, 'citire'));
  INSERT INTO public.profiles(id,is_owner,employee_id) VALUES ('00000000-0000-4000-8000-000000000001',false,7);
  INSERT INTO public.executie_proiecte(id,mp_employee_id) VALUES (1,7),(2,8);
  INSERT INTO public.executie_tronsoane VALUES (5,1,'T10'),(6,2,'T11');
  INSERT INTO public.executie_pachete_lansare(id,proiect_id,tronson_id,revizie,updated_at,km_start_m,cod_document_full)
    VALUES (21,1,5,0,'2026-12-01',0,'DOC-A'),(22,1,5,0,'2026-12-01',100,'DOC-B'),(23,2,6,0,'2026-12-01',0,'ALT');
  INSERT INTO public.sud_buletine VALUES(3,1,1,5,'confirmat');
  INSERT INTO public.sud_coordonate VALUES(9,1,5,'activ');
  INSERT INTO public.sud_clase_surse VALUES(7,2,1,5,'confirmat');
`
const { db } = await construiestePortiReale(PGlite, ROOT, setup)
const cat=read('scripts/amprenta_globala_v2.sql').split('-- >>> AG_CATALOG v2\n')[1].split('-- <<< AG_CATALOG v2')[0]
await db.exec(`CREATE FUNCTION pg_temp.inventar_catalog() RETURNS TABLE(familie text, eticheta text, amprenta text, detaliu text)
 LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp SET TimeZone = 'UTC' SET DateStyle = 'ISO, YMD'
 SET IntervalStyle = 'postgres' SET extra_float_digits = 1 SET bytea_output = 'hex' SET quote_all_identifiers = off
 SET standard_conforming_strings = on SET lc_monetary = 'C' AS $ag$ ${cat} $ag$;`)
const global = async () => (await db.query('SELECT familie, eticheta, amprenta FROM pg_temp.inventar_catalog() ORDER BY familie,eticheta')).rows
function differences(a,b) {
  const key=r=>r.familie+'\t'+r.eticheta, before=new Map(a.map(r=>[key(r),r.amprenta])),after=new Map(b.map(r=>[key(r),r.amprenta]))
  return [...new Set([...before.keys(),...after.keys()])].filter(k=>before.get(k)!==after.get(k))
    .map(k=>k+'\t'+(before.has(k)?after.has(k)?'schimbat':'sters':'creat')).filter(l=>!l.includes('_not_null')).sort()
}
const baseline = await global()
let checks = 0
const check = (v, msg) => { assert(v, msg); checks++; console.log('ok ' + msg) }
async function runner(text, { rollback = false, marker = true, global = true } = {}) {
  const limit = rollback ? 2000 : 15000
  await db.exec(`SET transaction_timeout = ${limit}; BEGIN`)
  try {
    if (marker) await db.query(`SELECT set_config('gazpet.livrare_migrare', '${NAME}${rollback ? '_ROLLBACK' : ''}:' || txid_current(), true)`)
    await db.query(`SELECT set_config('gazpet.plafon_tranzactie', '${limit}:' || txid_current(), true)`)
    if (global && !rollback) await db.exec('CREATE TEMP TABLE ag_ina_0123456789abcdef (familie text) ON COMMIT DROP; SELECT count(*) FROM ag_ina_0123456789abcdef;')
    await db.exec(text)
    await db.exec('COMMIT')
  } catch (e) { await db.exec('ROLLBACK'); throw e }
  finally { await db.exec('RESET transaction_timeout') }
}
const photo = async () => ({ tip: 'inventar_tronson', tronson: { id: 5, proiect_id: 1, cod: 'T10' },
  buletine: [{ id: 3, versiune: 1 }], eliminate: [], metode: [], lipsuri_blocante: [], avertismente: [], coordonate: [9], clase: { id: 7, versiune: 2 },
  pachete: await Promise.all([21,22].map(async id => ({ id, amprenta: await scalar(db, `SELECT public.fn_sud_amprenta_pachet(${id})`) }))) })
async function asUser(sql, args = []) {
  await db.exec('BEGIN; SET LOCAL ROLE authenticated')
  try { const r = await db.query(sql, args); await db.exec('COMMIT'); return r }
  catch(e) { await db.exec('ROLLBACK'); throw e }
}
const reg = (f, unlock = null, path = '21/test.xlsx') => asUser('SELECT public.fn_sud_export_tronson_inregistreaza(5,$1::jsonb,$2::bigint,$3)', [JSON.stringify(f),unlock,path])
const refuse = async (f, code) => { await assert.rejects(f, e => e.code === code); checks++ }
try {
  await assert.rejects(runner(MIG, { marker: false }), /garda start/); checks++
  await assert.rejects(runner(MIG, { global: false }), /AMPRENTA_GLOBALA_LIPSA/); checks++
  await runner(MIG)
  const delta=differences(baseline,await global())
  if (process.argv.includes('--inspecteaza-manifest')) writeFileSync(new URL('../../.tmp/inventar-l15.tsv',import.meta.url),delta.join('\n')+'\n')
  else assert.deepEqual(delta,read(`supabase/tests/${NAME}.l15.obiecte.tsv`).split('\n').filter(l=>l&&!l.startsWith('#')).sort())
  await db.exec(read(`supabase/tests/${NAME}_dryrun.sql`)); checks++
  check((await scalar(db, 'SELECT public.fn_izo_porti_lipsa()')).length === 0, 'porți verzi POST')
  check(!await scalar(db, "SELECT has_function_privilege('anon','public.fn_sud_export_tronson_inregistreaza(bigint,jsonb,bigint,text)','EXECUTE')"), 'anon fără EXECUTE')
  check(!await scalar(db, "SELECT has_function_privilege('service_role','public.fn_sud_export_tronson_deblocheaza(bigint,text,jsonb)','EXECUTE')"), 'service_role fără EXECUTE')
  check(await scalar(db, "SELECT has_function_privilege('authenticated','public.fn_sud_export_tronson_inregistreaza(bigint,jsonb,bigint,text)','EXECUTE')"), 'authenticated are EXECUTE')
  const f = await photo()
  await db.exec('GRANT EXECUTE ON FUNCTION public.fn_sud_export_tronson_inregistreaza(bigint,jsonb,bigint,text) TO anon')
  await assert.rejects(runner(REV,{rollback:true}), /functie sau ACL schimbata/); checks++
  await db.exec('REVOKE EXECUTE ON FUNCTION public.fn_sud_export_tronson_inregistreaza(bigint,jsonb,bigint,text) FROM anon')
  await refuse(() => asUser("INSERT INTO public.sud_exporturi(proiect_id,tronson_id,tip,fotografie,incomplet,creat_de) VALUES(1,5,'inventar_tronson','{}',false,auth.uid())"), '42501')
  for (const [k,v] of [['buletine',[]], ['eliminate',['T10S1']], ['metode',['UT']], ['coordonate',[]], ['clase',null], ['pachete', f.pachete.slice(0,1)]]) {
    await refuse(() => reg({ ...f, [k]: v }), '40001')
  }
  await refuse(() => reg({ ...f, pachete: [...f.pachete, f.pachete[0]] }), '40001')
  await refuse(() => reg({ ...f, coordonate: [9,9] }), '40001')
  await refuse(() => reg(f, null, '23/alt.xlsx'), '22023')
  await refuse(() => reg({ ...f, tronson: { ...f.tronson, id: 6 } }), '22023')
  await refuse(() => reg({ ...f, pachete: null }), '22023')
  await db.exec("UPDATE auth.test_actor SET id='00000000-0000-4000-8000-000000000002'")
  // Non-MP pe proiectul 1 are export în fixture; proiectul 2 este interzis de predicatul de proiect.
  await refuse(() => asUser("SELECT public.fn_sud_export_tronson_deblocheaza(5,'motiv valid','[{}]')"), '42501')
  await refuse(() => asUser("SELECT public.fn_sud_export_tronson_deblocheaza(6,'motiv valid','[{}]')"), '42501')
  await db.exec("UPDATE auth.test_actor SET id=NULL")
  await refuse(() => reg(f), '42501')
  await db.exec("UPDATE auth.test_actor SET id='00000000-0000-4000-8000-000000000001'")
  const missing=[{cod:'fara_coordonate',rand:null,mesaj:'T10S4 fără coordonate'}]
  const deblocare=Object.values((await asUser('SELECT public.fn_sud_export_tronson_deblocheaza(5,$1,$2::jsonb)',['Motiv valid',JSON.stringify(missing)])).rows[0])[0]
  await assert.rejects(runner(REV,{rollback:true}), /revenire refuzata/); checks++
  await refuse(() => reg({ ...f, lipsuri_blocante: missing, buletine: [] },deblocare), '40001')
  check(await scalar(db,`SELECT folosit_la IS NULL FROM public.sud_export_deblocari WHERE id=${deblocare}`), 'surse schimbate nu consumă deblocarea')
  await refuse(() => reg({ ...f, lipsuri_blocante: [{cod:'alta'}] },deblocare), '42501')
  await db.query("UPDATE public.sud_export_deblocari SET creat_la=now()-interval '2 hours' WHERE id=$1",[deblocare])
  await refuse(() => reg({ ...f, lipsuri_blocante: missing },deblocare), '42501')
  await db.query('UPDATE public.sud_export_deblocari SET creat_la=now() WHERE id=$1',[deblocare])
  await reg({ ...f,lipsuri_blocante:missing },deblocare,'22/incomplet.xlsx')
  check(await scalar(db,`SELECT folosit_la IS NOT NULL FROM public.sud_export_deblocari WHERE id=${deblocare}`), 'export incomplet consumă atomic deblocarea')
  await refuse(() => reg({ ...f,lipsuri_blocante:missing },deblocare,'22/reutilizat.xlsx'), '42501')
  await db.exec("DELETE FROM public.sud_exporturi WHERE tip='inventar_tronson' RETURNING id; DELETE FROM public.sud_export_deblocari WHERE tip='inventar_tronson' RETURNING id;")
  // Probe de mutanți: aceeași aserțiune de refuz trebuie să pice dacă scoatem comparația de sursă.
  for (const [source,field,value] of [['buletine','buletine',[]], ['pachete','pachete',f.pachete.slice(0,1)], ['coordonate','coordonate',[]], ['clase','clase',null]]) {
    const real = fn(MIG,'fn_sud_export_tronson_inregistreaza')
    // Cele trei ramuri au aceeași gardă; mutanții individuali se construiesc pe segmentul sursei.
    const a=real.indexOf(`SELECT '${source}'`), b=real.indexOf('UNION ALL',a)
    const segment=real.slice(a,b<0?real.indexOf('  ) z;',a):b)
    const targeted=segment.replace('WHERE ', 'WHERE false AND ')
    assert.notEqual(segment,targeted)
    await db.exec('BEGIN')
    try { await db.exec(real.replace(segment,targeted)); await db.exec('SET LOCAL ROLE authenticated');
      await db.query('SELECT public.fn_sud_export_tronson_inregistreaza(5,$1::jsonb,NULL,$2)', [JSON.stringify({ ...f,[field]:value }),`21/mutant-${source}.xlsx`]); checks++
    } finally { await db.exec('ROLLBACK') }
  }
  // Ordinea se verifică în corpul care rulează; PGlite nu dovedește concurența a două sesiuni.
  const body=fn(MIG,'fn_sud_export_tronson_inregistreaza')
  const lockOrder = sql => sql.indexOf('executie_tronsoane WHERE id = p_tronson FOR UPDATE') >= 0
    && sql.indexOf('executie_tronsoane WHERE id = p_tronson FOR UPDATE') < sql.indexOf('sud_export_deblocari WHERE id = p_deblocare_id FOR UPDATE')
  check(lockOrder(body), 'L06 tronson înainte de deblocare')
  check(!lockOrder(body.replace('WHERE id = p_tronson FOR UPDATE','WHERE id = p_tronson')), 'mutant fără lock pe tronson respins')
  check(REV.indexOf('LOCK TABLE') < REV.indexOf("IF EXISTS (SELECT 1 FROM public.sud_exporturi WHERE tip = 'inventar_tronson'"), 'rollback blochează înainte de verificarea datelor')
  await runner(REV, { rollback: true })
  assert.deepEqual(differences(baseline,await global()),[], 'rollback reface catalogul inițial complet')
  check(!await scalar(db, "SELECT to_regprocedure('public.fn_sud_export_tronson_inregistreaza(bigint,jsonb,bigint,text)') IS NOT NULL"), 'rollback elimină RPC nou')
  await runner(MIG)
  await reg(await photo())
  check(await scalar(db, "SELECT count(*) FROM public.sud_exporturi WHERE tip='inventar_tronson' AND pachet_id IS NULL AND tronson_id=5") === 1, 're-apply și export complet')
  await assert.rejects(runner(REV,{rollback:true}), /revenire refuzata/); checks++
  console.log(`PASS ${checks} verificări; exclusiv PGlite. Concurența reală și API PostgREST nu sunt certificate.`)
} finally { await db.close() }
