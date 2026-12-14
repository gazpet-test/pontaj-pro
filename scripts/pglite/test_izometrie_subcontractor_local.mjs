// PR6 (20270207a): proba LOCALĂ a migrării, exclusiv PGlite în memorie (fără sockets / credențiale / BD reală).
//   node scripts/pglite/test_izometrie_subcontractor_local.mjs        (PGlite >= 0.6, PG 18; --scrie-obiecte regenerează lista L15)
// Corpuri REALE, extrase din migrări (fără copii): fn_sud_drept, fn_sud_doc_fisier_ok, fn_sud_subcontr_marcheaza / _retrage, fn_izo_lock_partajat,
// garda de flux E4a (fn_izo_flux_garda / fn_izo_flux_pachet_dupa) și triggerul de numerotare din dumpul clonei
// (scripts/pglite/fixturi/fn_executie_assign_numar_document_clona.sql, aceeași sursă ca amprenta din PRE).
// Limite declarate: o singură sesiune (fără probă de concurență reală / lock NOWAIT al revenirii), fără PostgREST, garda 2c și triggerele de
// serie / sudură unică ale producției nu sunt în schelet (le exercită dry-run-ul pe clonă).
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { construiestePortiReale } from './fixturi/porti_reale_e2.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = p => readFileSync(resolve(ROOT, p), 'utf8').replace(/\r/g, '')
const NAME = '20270207a_izometrie_subcontractor_pachet'
const SIG = 'public.fn_sud_subcontr_pachet_creeaza(bigint,text,integer,text,text,text,text,text,text,text,jsonb,uuid)'
const MIG = read(`supabase/migrations/${NAME}.sql`), REV = read(`supabase/revenire/${NAME}_ROLLBACK.sql`)
const CONTRACT = read('supabase/tests/20270207a_contract.sql')
const SQL16 = read('supabase/migrations/20270116a_izometrie_coordonate_clase_subcontr.sql')
const TRIGGER = read('scripts/pglite/fixturi/fn_executie_assign_numar_document_clona.sql')
assert(MIG.includes(CONTRACT), 'paritate: contractul revizuit e copiat integral în migrarea generată')
const fn = (s, name) => {
  const start = s.search(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION public\\.${name}\\(`))
  assert(start >= 0, name)
  const rest = s.slice(start), tag = /AS (\$[a-z_]*\$)/i.exec(rest)
  return rest.slice(0, rest.indexOf(tag[1], tag.index + tag[0].length) + tag[1].length + 1)
}
const md5 = s => createHash('md5').update(s).digest('hex')
const USER = '00000000-0000-4000-8000-000000000001', OTHER = '00000000-0000-4000-8000-000000000002', NO = '00000000-0000-4000-8000-000000000003'
const KEY = '00000000-0000-4000-8000-000000000011'
const sha = 'a'.repeat(64), excelSha = 'b'.repeat(64)
const row = { tip_rand: 'teava', lot: null, serie_unica: 'SERIE', tip: 'L360', dimensiune: '610x8', sarja: 'SARJA', lungime_m: 12,
  sudura_cod: 'T1S1', sudura_refacuta: false, sudura_sant_pending: false, pm_cod: null, pa_ut_cod: null, ut_cod: null, observatii: null, unghi_curba: null, import_metadata: null }
const COD = '30_GAZ_CTG1_DWG_00027'
// Definiția indexului din producție (pg_get_indexdef, aceeași în dumpul schemei clonei 176): sursa independentă a fixturii.
const UQ_DOC = 'CREATE UNIQUE INDEX uq_pachete_lansare_doc ON public.executie_pachete_lansare USING btree (proiect_id, numar_document, revizie)'
// Garda r6 (pg_constraint, contype = 'u'), păstrată ca martor: trebuie să PICE pe forma reală (index), cum a picat pe clonă.
const GARDA_R6 = `DO $g$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.executie_pachete_lansare'::regclass AND contype = 'u'
          AND conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = conrelid AND attname = 'proiect_id'),
                             (SELECT attnum FROM pg_attribute WHERE attrelid = conrelid AND attname = 'numar_document'),
                             (SELECT attnum FROM pg_attribute WHERE attrelid = conrelid AND attname = 'revizie')]::smallint[]) THEN
    RAISE EXCEPTION '20270207a: numerotarea / unicitatea pachetelor lipsesc sau difera';
  END IF;
END $g$;`
const args = (rows = [row], key = KEY, code = COD + '_rev_2', rev = 2) =>
  [10, code, rev, 'Firma test', '1/10/pdf.pdf', 'pdf.pdf', sha, '1/10/excel.xlsx', 'excel.xlsx', excelSha, JSON.stringify(rows), key]
const call = (db, a = args()) => db.query(`SELECT public.fn_sud_subcontr_pachet_creeaza($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::uuid) AS r`, a)
const scalar = async (db, sql) => Object.values((await db.query(sql)).rows[0])[0]
let n = 0
const ok = (b, msg) => { assert(b, msg); console.log('ok ' + (++n) + ' ' + msg) }

const db = await PGlite.create()
await db.exec(read('supabase/tests/20270114a_izometrie_buletine_ndt_schelet.sql'))
await db.exec('GRANT authenticated TO authenticator;')
await db.exec(read('supabase/tests/20270115b_izometrie_ndt_citiri_schelet.sql'))
// Schelet aliniat la producție (dumpul schemei clonei) DOAR pe coloanele / constrângerile folosite de RPC și de triggerele încărcate.
await db.exec(`
ALTER TABLE public.employees ADD COLUMN department text;
ALTER TABLE public.profiles ADD COLUMN role text;
ALTER TABLE public.executie_proiecte ADD COLUMN prefix_cod_document text NOT NULL DEFAULT '30_GAZ_CTG1_DWG_',
  ADD COLUMN urmator_numar_document integer NOT NULL DEFAULT 1;
ALTER TABLE public.executie_pachete_lansare ADD COLUMN numar_document integer,
  ADD COLUMN status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','trimis_aprobare','aprobat','respins','lansat','finalizat')),
  ADD COLUMN nr_tevi integer NOT NULL DEFAULT 0, ADD COLUMN total_lungime_m numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN nr_pending_sant integer NOT NULL DEFAULT 0;
-- forma REALĂ din producție / dumpul clonei: INDEX unic (nu constrângere în pg_constraint) — r7: proba pe clona 176 a picat pe garda veche
${UQ_DOC};
ALTER TABLE public.executie_pachete_lansare ALTER COLUMN revizie SET DEFAULT 0, ALTER COLUMN revizie SET NOT NULL;
ALTER TABLE public.executie_tevi ADD COLUMN sudura_sant_pending boolean NOT NULL DEFAULT false, ADD COLUMN import_metadata jsonb,
  ALTER COLUMN unghi_curba TYPE text, ALTER COLUMN lungime_m TYPE numeric(8,3),
  ADD CONSTRAINT executie_tevi_tip_rand_check CHECK (tip_rand IN ('teava','legare','separator','curba'));
${TRIGGER}
CREATE TRIGGER tg_pachete_lansare_assign_numar BEFORE INSERT ON public.executie_pachete_lansare FOR EACH ROW EXECUTE FUNCTION public.fn_executie_assign_numar_document();
CREATE TABLE public.izo_tronson_config(tronson_id bigint PRIMARY KEY REFERENCES public.executie_tronsoane(id), flux_montaj boolean NOT NULL DEFAULT false);
${SQL16.slice(SQL16.indexOf('CREATE TABLE public.sud_pachete_subcontractor'), SQL16.indexOf('-- ─────────── ajutătoare'))}
${fn(read('supabase/migrations/20270114a_izometrie_buletine_ndt.sql'), 'fn_sud_drept')}
${fn(SQL16, 'fn_sud_doc_fisier_ok')}
${fn(SQL16, 'fn_sud_subcontr_marcheaza')}
${fn(SQL16, 'fn_sud_subcontr_retrage')}
${fn(read('supabase/migrations/20261102a_izometrie_e2a_registru.sql'), 'fn_izo_lock_partajat')}
${fn(read('supabase/migrations/20261109a_izometrie_e4a_flux.sql'), 'fn_izo_flux_garda')}
${fn(read('supabase/migrations/20261109a_izometrie_e4a_flux.sql'), 'fn_izo_flux_pachet_dupa')}
CREATE TRIGGER a0_izo_flux_pachete BEFORE INSERT OR UPDATE OR DELETE ON public.executie_pachete_lansare FOR EACH ROW EXECUTE FUNCTION public.fn_izo_flux_garda();
CREATE TRIGGER a0_izo_flux_pachete_dupa AFTER INSERT ON public.executie_pachete_lansare FOR EACH ROW EXECUTE FUNCTION public.fn_izo_flux_pachet_dupa();
CREATE TRIGGER a0_izo_flux_tevi BEFORE INSERT OR UPDATE OR DELETE ON public.executie_tevi FOR EACH ROW EXECUTE FUNCTION public.fn_izo_flux_garda();
REVOKE ALL ON FUNCTION public.fn_sud_drept(bigint,text), public.fn_sud_doc_fisier_ok(bigint,bigint,text),
 public.fn_sud_subcontr_marcheaza(bigint,text,integer,text,text,text,text,text,text,text,text), public.fn_sud_subcontr_retrage(bigint,integer,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.fn_sud_drept(bigint,text), public.fn_sud_subcontr_retrage(bigint,integer,text) TO authenticated;
ALTER TABLE public.sud_pachete_subcontractor ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sud_pachete_subcontractor FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.sud_pachete_subcontractor TO authenticated;
CREATE POLICY subcontr_read ON public.sud_pachete_subcontractor FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND public.fn_sud_drept(proiect_id,'citire'));
INSERT INTO public.employees(id,name) VALUES (1,'MP UNU'),(2,'MP DOI');
INSERT INTO public.profiles(id,name,is_owner,employee_id) VALUES ('${USER}','MP',false,1),('${OTHER}','MP2',false,2),('${NO}','FARA',false,NULL);
INSERT INTO public.executie_proiecte(id,cod_intern,nume,mp_employee_id,prefix_cod_document) VALUES (1,'P1','P1',1,'30_GAZ_CTG1_DWG_'),(2,'P2','P2',2,'P2_');
INSERT INTO public.executie_tronsoane(id,proiect_id,cod) VALUES (10,1,'T1'),(20,2,'T2');
SELECT setval(pg_get_serial_sequence('public.executie_proiecte','id'), 100), setval(pg_get_serial_sequence('public.executie_tronsoane','id'), 100);
INSERT INTO public.izo_tronson_config VALUES (10,false),(20,false);
-- un pachet existent pe P1: numărul 3, revizia 0 (numerotat de trigger)
INSERT INTO public.executie_pachete_lansare(proiect_id,tronson_id,numar_document,revizie) VALUES (1,10,3,0);
INSERT INTO storage.buckets(id,name,public) VALUES ('izo-sud-doc','izo-sud-doc',false);
INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES ('izo-sud-doc','1/10/pdf.pdf','${USER}'),('izo-sud-doc','1/10/excel.xlsx','${USER}');
`)
// Fixtura = corpul verbatim din dump: amprenta ei e cea cerută de PRE (aceeași funcție de extragere ca generatorul)
const corpTrigger = TRIGGER.slice(TRIGGER.indexOf('AS $$') + 5, TRIGGER.lastIndexOf('$$;'))
assert.equal(await scalar(db, "SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.fn_executie_assign_numar_document()'::regprocedure"), md5(corpTrigger))
assert(MIG.includes(`('public.fn_executie_assign_numar_document()','${md5(corpTrigger)}',true)`), 'amprenta triggerului în PRE')
assert.equal(await scalar(db, 'SELECT cod_document_full FROM public.executie_pachete_lansare WHERE numar_document = 3'), '30_GAZ_CTG1_DWG_00003')
ok(true, 'schelet: triggerul real de numerotare (dump) = amprenta din PRE; codul = prefix + 5 cifre')

// r7: unicitatea antetului în fixtură are forma producției — index unic, fără constrângere — și garda veche (pg_constraint) pică pe ea
assert.equal(await scalar(db, "SELECT pg_get_indexdef('public.uq_pachete_lansare_doc'::regclass)"), UQ_DOC)
assert.equal(Number(await scalar(db, "SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.executie_pachete_lansare'::regclass AND contype = 'u'")), 0)
assert.deepEqual((await db.query(`SELECT tgtype, tgenabled, tgqual IS NULL AS fara_when, tgnargs FROM pg_trigger
  WHERE tgrelid = 'public.executie_pachete_lansare'::regclass AND tgname = 'tg_pachete_lansare_assign_numar'`)).rows, [{ tgtype: 7, tgenabled: 'O', fara_when: true, tgnargs: 0 }])
const gardaR7 = (() => {
  const a = MIG.indexOf('  -- numerotarea: triggerul exact'), b = MIG.indexOf("lipsesc sau difera';\n  END IF;", a)
  assert(a > 0 && b > a, 'garda numerotării în PRE')
  return 'DO $g$ BEGIN\n' + MIG.slice(a, b + "lipsesc sau difera';\n  END IF;".length) + '\nEND $g$;'
})()
await assert.rejects(db.exec(GARDA_R6), /numerotarea \/ unicitatea/)
await db.exec(gardaR7)
ok(true, 'r7: fixtura = indexul unic al producției (pg_get_indexdef identic, 0 constrângeri UNIQUE, trigger tgtype 7 / O); garda r6 pică, garda r7 trece')

const stampSql = ['', '_e3', '_e3b', '_e4', '_e4b'].map(s => `DO $s$ BEGIN EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti${s}_definitii() IS %L','porti${s}='||public.fn_izo_porti${s}_definitii()); END $s$;`).join('\n')
await db.exec(stampSql)
// L15 v2 real: aceeași definiție de catalog ca runnerul (scripts/amprenta_globala_v2.sql), fără înlocuire prin regex SQL.
const cat = read('scripts/amprenta_globala_v2.sql').split('-- >>> AG_CATALOG v2\n')[1].split('-- <<< AG_CATALOG v2')[0]
await db.exec(`CREATE FUNCTION pg_temp.pr6_catalog() RETURNS TABLE(familie text,eticheta text,amprenta text,detaliu text)
 LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp SET TimeZone='UTC' SET DateStyle='ISO, YMD'
 SET IntervalStyle='postgres' SET extra_float_digits=1 SET bytea_output='hex' SET quote_all_identifiers=off
 SET standard_conforming_strings=on SET lc_monetary='C' AS $ag$ ${cat} $ag$;`)
const global = async () => (await db.query('SELECT familie,eticheta,amprenta FROM pg_temp.pr6_catalog() ORDER BY 1,2')).rows
// vocabularul manifestului runnerului: creat / schimbat / sters
function diferente(a, b) {
  const key = r => r.familie + '\t' + r.eticheta
  const x = new Map(a.map(r => [key(r), r.amprenta])), y = new Map(b.map(r => [key(r), r.amprenta]))
  return [...new Set([...x.keys(), ...y.keys()])].filter(k => x.get(k) !== y.get(k))
    .map(k => k + '\t' + (!x.has(k) ? 'creat' : !y.has(k) ? 'sters' : 'schimbat')).sort()
}
async function runner(text, { rollback = false, marker = true, limit = true, ag = true, final = 'COMMIT', setup = '' } = {}) {
  const ms = rollback ? 2000 : 15000
  await db.exec(`SET transaction_timeout=${ms}; BEGIN;`)
  try {
    if (marker) await db.query(`SELECT set_config('gazpet.livrare_migrare',$1||':'||txid_current(),true)`, [NAME + (rollback ? '_ROLLBACK' : '')])
    if (limit) await db.query(`SELECT set_config('gazpet.plafon_tranzactie',$1||':'||txid_current(),true)`, [String(ms)])
    if (ag && !rollback) await db.exec('CREATE TEMP TABLE ag_ina_0123456789abcdef(x text) ON COMMIT DROP; SELECT count(*) FROM ag_ina_0123456789abcdef;')
    if (setup) await db.exec(setup)
    const before = await global()
    await db.exec(text)
    const diff = diferente(before, await global())
    await db.exec(final)
    return { diff }
  } catch (error) { await db.exec('ROLLBACK'); return { error } }
  finally { await db.exec('RESET transaction_timeout') }
}
const absent = async () => assert.equal(await scalar(db, "SELECT to_regclass('public.sud_subcontr_intentii')"), null)

// ── PRE: protocolul runnerului, porțile, dependențele, numerotarea, coloanele = refuz fără obiecte create ──
for (const [opt, motiv] of [
  [{ marker: false }, /garda start/], [{ limit: false }, /PLAFON_TRANZACTIE/], [{ ag: false }, /AMPRENTA_GLOBALA_LIPSA/],
  [{ setup: `COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS 'alterat';` }, /portile Izometrie/],
  [{ setup: `CREATE OR REPLACE FUNCTION public.fn_sud_doc_fisier_ok(p_proiect bigint, p_tronson bigint, p_path text) RETURNS boolean LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$ SELECT true $f$;` }, /dependente modificate/],
  [{ setup: `ALTER TABLE public.executie_pachete_lansare DISABLE TRIGGER tg_pachete_lansare_assign_numar;` }, /numerotarea/],
  // r7: indexul unic — lipsă sau oricare abatere de la forma producției = refuz
  ...[
    '',
    ' WHERE revizie >= 0',
    ' INCLUDE (tronson_id)',
  ].map(sufix => [{ setup: `DROP INDEX public.uq_pachete_lansare_doc;` + (sufix ? ` ${UQ_DOC}${sufix};` : '') }, /numerotarea/]),
  ...[
    'CREATE INDEX x ON public.executie_pachete_lansare (proiect_id, numar_document, revizie)',
    'CREATE UNIQUE INDEX x ON public.executie_pachete_lansare (proiect_id, revizie, numar_document)',
    'CREATE UNIQUE INDEX x ON public.executie_pachete_lansare (proiect_id, numar_document)',
    // 3 coloane în pg_index, dar revizie doar INCLUDE (indnkeyatts = 2): unicitate pe (proiect, număr), nu pe revizie
    'CREATE UNIQUE INDEX x ON public.executie_pachete_lansare (proiect_id, numar_document) INCLUDE (revizie)',
    'CREATE UNIQUE INDEX x ON public.executie_pachete_lansare (proiect_id, tronson_id, revizie)',
    'CREATE UNIQUE INDEX x ON public.executie_pachete_lansare (proiect_id, numar_document, tronson_id)',
    'CREATE UNIQUE INDEX x ON public.executie_pachete_lansare (tronson_id, numar_document, revizie)',
    'CREATE UNIQUE INDEX x ON public.executie_pachete_lansare (proiect_id, numar_document, revizie, tronson_id)',
    'CREATE UNIQUE INDEX x ON public.executie_pachete_lansare (proiect_id, numar_document, (revizie + 0))',
    'CREATE UNIQUE INDEX x ON public.executie_pachete_lansare (proiect_id, numar_document DESC, revizie)',
    'ALTER TABLE public.executie_pachete_lansare ADD CONSTRAINT x UNIQUE (proiect_id, numar_document, revizie) DEFERRABLE',
  ].map(alt => [{ setup: `DROP INDEX public.uq_pachete_lansare_doc; ${alt};` }, /numerotarea/]),
  [{ setup: `UPDATE pg_index SET indisvalid = false WHERE indexrelid = 'public.uq_pachete_lansare_doc'::regclass;` }, /numerotarea/],
  [{ setup: `ALTER TABLE public.executie_tevi DROP COLUMN import_metadata;` }, /coloane lipsa/],
  [{ setup: `ALTER FUNCTION public.fn_executie_assign_numar_document() SECURITY INVOKER;` }, /dependente modificate/],
]) {
  const r = await runner(MIG, opt)
  assert(r.error && motiv.test(r.error.message), JSON.stringify(opt) + ' → ' + r.error?.message); await absent()
}
ok(true, 'PRE refuză: fără marcaj / plafon / amprentă globală, porți alterate, callee / trigger / unicitate / coloană schimbate; nimic creat')
ok(true, 'r7: indexul unic lipsă / parțial / INCLUDE (și revizia doar INCLUDE) / neunic / altă ordine / altă coloană pe fiecare poziție / 2 sau 4 coloane / expresie / DESC / DEFERRABLE / invalid = refuz')
// forma alternativă: constrângere UNIQUE imediată pe aceleași coloane (are același index în pg_index) e acceptată
const rc = await runner(MIG, { final: 'ROLLBACK', setup: `DROP INDEX public.uq_pachete_lansare_doc;
  ALTER TABLE public.executie_pachete_lansare ADD CONSTRAINT executie_pachete_lansare_doc_key UNIQUE (proiect_id, numar_document, revizie);` })
assert.ifError(rc.error); await absent()
assert.equal(await scalar(db, "SELECT pg_get_indexdef('public.uq_pachete_lansare_doc'::regclass)"), UQ_DOC)
ok(true, 'r7: constrângerea UNIQUE echivalentă e acceptată; după ROLLBACK fixtura are din nou indexul producției')

let r = await runner(MIG, { final: 'ROLLBACK' }); assert.ifError(r.error); await absent()
ok(true, 'aplicare urmată de ROLLBACK nu lasă obiecte')
r = await runner(MIG); assert.ifError(r.error)
const LISTA = `supabase/tests/${NAME}.l15.obiecte.tsv`
// Lista de livrare e pentru PG17. PG18 (PGlite 0.6) are în plus constrângerile NOT NULL în pg_constraint: diferența de catalog e explicită.
const pg18 = Number(await scalar(db, 'SHOW server_version_num')) >= 180000
const extraNotNull = pg18 ? ['cheie', 'creat_de', 'creat_la', 'payload_sha256', 'proiect_id', 'tronson_id']
  .map(c => `constrangere\tconstrangere tabel public.sud_subcontr_intentii.sud_subcontr_intentii_${c}_not_null\tcreat`) : []
if (process.argv.includes('--scrie-obiecte')) writeFileSync(resolve(ROOT, LISTA), '# 20270207a: obiectele din manifestul L15 v2 (familie TAB eticheta TAB operatie), fara amprente; PG17 (constrangerile NOT NULL ale PG18 scoase); nicio schimbare pe executie_* / storage\n' +
  r.diff.filter(l => !extraNotNull.includes(l)).join('\n') + '\n')
const lista = read(LISTA).split('\n').filter(l => l && !l.startsWith('#'))
assert.deepEqual(r.diff, [...lista, ...extraNotNull].sort())
assert(lista.every(l => /\t(creat|schimbat|sters)$/.test(l)) && lista.every(l => !/executie_|storage\.|fn_izo_/.test(l)))
ok(true, 'manifest L15 = lista exactă (vocabular creat / schimbat / sters; PG18 NOT NULL explicit); nimic pe executie_* / storage / fn_izo_*')
assert.deepEqual(await scalar(db, 'SELECT public.fn_izo_porti_lipsa()'), [])
r = await runner(REV, { rollback: true, ag: false }); assert.ifError(r.error); await absent()
assert.deepEqual(r.diff, lista.map(l => l.replace(/\tcreat$/, '\tsters')).concat(extraNotNull.map(l => l.replace(/\tcreat$/, '\tsters'))).sort())
ok(true, 'revenire cu plafon 2000, fără amprentă globală: exact obiectele create dispar')
assert.ifError((await runner(MIG)).error); ok(true, 're-aplicare după revenire')
assert((await runner(MIG)).error?.message.includes('coliziune')); ok(true, 'a doua aplicare refuzată (coliziune)')
for (const opt of [{ rollback: true, ag: false, marker: false }, { rollback: true, ag: false, limit: false }]) assert((await runner(REV, opt)).error)
ok(true, 'revenirea cere marcajul ROLLBACK și plafonul 2000')

// ── apelurile, ca authenticated (ambele surse JWT) ──
async function asUser(user, work) {
  await db.exec('SET SESSION AUTHORIZATION authenticator; SET ROLE authenticated;')
  await db.query(`SELECT set_config('request.jwt.claims',$1,false), set_config('request.jwt.claim.sub',$2,false)`, [JSON.stringify({ sub: user, role: 'authenticated' }), user ?? ''])
  try { return await work() }
  finally {
    // în probele dintr-o tranzacție explicită (mutanții), un refuz o abandonează: revenim la savepoint-ul pus după pregătire
    try { await db.exec('SET SESSION AUTHORIZATION postgres; SET ROLE postgres;') }
    catch (e) { if (e.code !== '25P02') throw e; await db.exec('ROLLBACK TO SAVEPOINT pr6_m; SET SESSION AUTHORIZATION postgres; SET ROLE postgres;') }
  }
}
const counts = () => scalar(db, `SELECT jsonb_build_array((SELECT count(*) FROM public.executie_pachete_lansare),(SELECT count(*) FROM public.sud_pachete_subcontractor),
  (SELECT count(*) FROM public.executie_tevi),(SELECT count(*) FROM public.sud_subcontr_intentii),(SELECT urmator_numar_document FROM public.executie_proiecte WHERE id=1))`)
async function refuses(a, code, regex = /./, user = USER) {
  const before = await counts()
  await assert.rejects(asUser(user, () => call(db, a)), e => { assert.equal(e.code, code, e.message); assert.match(e.message, regex); return true })
  assert.deepEqual(await counts(), before); n++
}
await refuses(args(), '42501', /drept/, OTHER); await refuses(args(), '42501', /drept/, NO); await refuses(args(), '42501', /neautentificat/, null)
await db.exec(`INSERT INTO public.executie_acces_proiect(profile_id,proiect_id,nivel) VALUES ('${USER}',2,'viewer')`)
const a2 = args(); a2[0] = 20; await refuses(a2, '42501', /drept/)
await db.exec(`DELETE FROM public.executie_acces_proiect WHERE profile_id='${USER}' AND proiect_id=2`)
const a404 = args(); a404[0] = 999; await refuses(a404, '42501', /tronson/)
ok(true, 'alt MP / fără drept / auth NULL / viewer pe alt proiect / tronson inexistent = 42501, nimic scris')
for (const key of ['pachet_id', 'poz_in_pachet', 'proiect_id', 'id']) await refuses(args([{ ...row, [key]: 1 }]), '22023', /chei/)
const { sudura_cod, ...faraCheie } = row; await refuses(args([faraCheie]), '22023', /chei/)
await refuses(args([row, { ...row, serie_unica: 'S2', lungime_m: -1 }]), '22023', /lungimea/)
await refuses(args([row, { ...row, serie_unica: 'S2', lungime_m: 12.0005 }]), '22023', /3 zecimale/)
await refuses(args([row, { ...row, serie_unica: 'S2', lungime_m: 10000.5 }]), '22023', /lungimea/)
await refuses(args([row, null]), '22023', /obiect/)
await refuses(args([]), '22023', /5000/); await refuses(args(Array(5001).fill(row)), '22023', /5000/)
await refuses(args([{ ...row, sudura_refacuta: 'false' }]), '22023', /tipuri/)
await refuses(args([{ ...row, tip_rand: 'TEAVA' }]), '22023', /tipuri/)
await refuses(args([{ ...row, serie_unica: 12 }]), '22023', /serie_unica/)
await refuses(args([{ ...row, unghi_curba: 45 }]), '22023', /unghi_curba/)
await refuses(args([{ ...row, import_metadata: [1] }]), '22023', /tipuri/)
{ const a = args(); a[10] = JSON.stringify({ x: 1 }); await refuses(a, '22023', /lista/) }
ok(true, 'forma rândurilor: chei în plus / lipsă, tipuri, lungime (≤ 0, > 10000, > 3 zecimale), limite 1–5000, rând rău după rând bun → nimic scris')
for (const [idx, v, re] of [[4, '2/20/pdf.pdf', /PDF/], [6, 'F'.repeat(64), /PDF/], [7, '1/10/pdf.pdf', /Excel/], [9, sha, /Excel/],
  [7, null, /obligatorii/], [8, null, /obligatorii/], [4, null, /obligatorii/], [2, 1000, /revizie/], [3, '  ', /subcontractor/], [1, '', /cod/]]) {
  const a = args(); a[idx] = v; await refuses(a, '22023', re)
}
await db.exec(`UPDATE storage.objects SET created_at=now()-interval '61 minutes' WHERE name='1/10/pdf.pdf'`)
await refuses(args(), '22023', /PDF/)
await db.exec(`UPDATE storage.objects SET created_at=now() WHERE name='1/10/pdf.pdf'; UPDATE storage.objects SET owner_id='${OTHER}' WHERE name='1/10/excel.xlsx'`)
await refuses(args(), '22023', /Excel/)
await db.exec(`UPDATE storage.objects SET owner_id='${USER}' WHERE name='1/10/excel.xlsx'`)
ok(true, 'fișiere: căi / SHA / distincte / ale apelantului / sub o oră / ambele obligatorii (validările marcajului existent, aceeași tranzacție)')
for (const [code, rev] of [['EXTERN_00027', 2], ['30_GAZ_CTG1_DWG_0027', 0], ['30_GAZ_CTG1_DWG_000027', 0], ['30_GAZ_CTG1_DWG_00000', 0],
  [COD + '_rev_3', 2], [COD + '_rev_0', 0], [COD + '_rev_2', 0], ['30-GAZ-CTG1-DWG-00027', 0], ['P2_00027', 0]]) {
  await refuses(args([row], KEY, code, rev), '22023', /forma numerotarii/)
}
await refuses(args([row], KEY, '30_GAZ_CTG1_DWG_00003', 0), '23505', /exista deja/)
ok(true, 'identitate: doar prefixul proiectului + 5 cifre [+ _rev_<revizia declarată>]; pachet existent = 23505 explicit; contorul neatins')
await db.exec('UPDATE public.izo_tronson_config SET flux_montaj=true WHERE tronson_id=10')
await refuses(args(), '42501', /flux montaj/)
await db.exec('UPDATE public.izo_tronson_config SET flux_montaj=false WHERE tronson_id=10')
ok(true, 'tronson cu flux montaj activ = 42501, nimic scris')

// ── mutanți comportamentali, fiecare într-o tranzacție anulată ──
const corpNou = fn(CONTRACT, 'fn_sud_subcontr_pachet_creeaza').replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
async function mutant(nume, inlocuiri, asteptare, pregatire = '') {
  let text = corpNou
  for (const [a, b] of inlocuiri) { assert(text.includes(a), nume + ': ancora lipsă'); text = text.replace(a, b) }
  await db.exec('BEGIN;' + pregatire); await db.exec(text); await db.exec('SAVEPOINT pr6_m;')
  try { await asteptare() } finally { await db.exec('ROLLBACK') }
  ok(true, 'mutant ' + nume)
}
await mutant('fără garda de flux: triggerul real E4a refuză oricum rândurile din DEFINER',
  [["IF EXISTS (SELECT 1 FROM public.izo_tronson_config WHERE tronson_id = p_tronson AND flux_montaj) THEN", 'IF false THEN']],
  () => assert.rejects(asUser(USER, () => call(db)), e => e.code === '42501' && /E4a flux/.test(e.message)),
  'UPDATE public.izo_tronson_config SET flux_montaj=true WHERE tronson_id=10;')
await mutant('fără verificarea prefixului: un cod străin ar fi rescris de trigger → prins de verificarea de după INSERT',
  [['OR upper(regexp_replace(v_prefix, \'\\s+\', \'\', \'g\')) || v_cifre IS DISTINCT FROM v_baza THEN', 'THEN']],
  () => assert.rejects(asUser(USER, () => call(db, args([row], KEY, 'EXTERN_00027', 0))), e => e.code === '22023' && /alt cod/.test(e.message)))
await mutant('fără verificarea „exista deja”: UNIQUE din BD rămâne plasa',
  [['IF EXISTS (SELECT 1 FROM public.executie_pachete_lansare WHERE proiect_id = v_proiect AND numar_document = v_numar AND revizie = p_revizie) THEN', 'IF false THEN']],
  () => assert.rejects(asUser(USER, () => call(db, args([row], KEY, '30_GAZ_CTG1_DWG_00003', 0))), e => e.code === '23505'))
await mutant('fără verificarea zecimalelor: numeric(8,3) ar rotunji în tăcere (mutantul trece = garda e necesară)',
  [['OR v_lung <> round(v_lung, 3) THEN', 'THEN']],
  async () => { const x = (await asUser(USER, () => call(db, args([{ ...row, lungime_m: 12.0005 }])))).rows[0].r
    assert.equal(await scalar(db, `SELECT lungime_m::text FROM public.executie_tevi WHERE pachet_id = ${x.pachet_id}`), '12.001') })
await mutant('fără compararea hash-ului: alt conținut cu aceeași cheie ar primi rezultatul vechi (mutantul trece = garda e necesară)',
  [[' OR i.payload_sha256 IS DISTINCT FROM v_hash', '']],
  async () => { const x = (await asUser(USER, () => call(db))).rows[0].r
    assert.deepEqual((await asUser(USER, () => call(db, args([{ ...row, observatii: 'alt' }])))).rows[0].r, x) })
// trigger târziu care rescrie identitatea antetului după rânduri → postcondiția RPC-ului anulează tot
await db.exec(`BEGIN;
 CREATE FUNCTION public.pr6_identitate_corupta() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN
  UPDATE public.executie_pachete_lansare SET cod_document_full='CORUPT' WHERE id=NEW.pachet_id; RETURN NEW; END $f$;
 CREATE TRIGGER pr6_corupt AFTER INSERT ON public.executie_tevi FOR EACH ROW EXECUTE FUNCTION public.pr6_identitate_corupta(); SAVEPOINT pr6_m;`)
await assert.rejects(asUser(USER, () => call(db)), e => e.code === '22023' && /postconditia/.test(e.message))
await db.exec('ROLLBACK'); ok(true, 'identitate rescrisă de un trigger târziu: postcondiția anulează întregul import')
// trigger de numerotare schimbat (alt format) → verificarea de după INSERT refuză, nimic scris
await db.exec(`BEGIN; CREATE OR REPLACE FUNCTION public.fn_executie_assign_numar_document() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN
  NEW.cod_document_full := 'ALT_' || NEW.numar_document; RETURN NEW; END $f$; SAVEPOINT pr6_m;`)
await assert.rejects(asUser(USER, () => call(db)), e => e.code === '22023' && /alt cod/.test(e.message))
await db.exec('ROLLBACK'); ok(true, 'numerotare schimbată pe server: refuz explicit, nu cod inventat')

// ── drepturile directe: claim-ul nu se scrie din client, anon / service_role fără EXECUTE ──
for (const role of ['anon', 'service_role']) {
  await db.exec(`SET ROLE ${role}`)
  await assert.rejects(call(db), e => e.code === '42501')
  await db.exec('RESET ROLE')
}
await assert.rejects(asUser(USER, () => db.exec(`INSERT INTO public.sud_subcontr_intentii(cheie,proiect_id,tronson_id,creat_de,payload_sha256) VALUES ('${KEY}',1,10,'${USER}','${sha}')`)), e => e.code === '42501')
ok(true, 'anon / service_role fără EXECUTE; INSERT direct în intenții refuzat')

// ── succes + idempotență (L04 / L05) ──
const first = (await asUser(USER, () => call(db))).rows[0].r
assert.equal(first.nr_randuri, 1); assert.equal(first.cheie, KEY); assert.equal(first.cod_document, COD + '_rev_2')
assert.deepEqual(await scalar(db, `SELECT jsonb_build_array(numar_document, revizie, cod_document_full, status) FROM public.executie_pachete_lansare WHERE id=${first.pachet_id}`),
  [27, 2, COD + '_rev_2', 'draft'])
assert.equal(await scalar(db, 'SELECT urmator_numar_document FROM public.executie_proiecte WHERE id=1'), 28)
assert.deepEqual(await scalar(db, `SELECT jsonb_build_array(cod_document, cod_document_cheie, revizie, subcontractor, sursa_randuri, activ, creat_de::text) FROM public.sud_pachete_subcontractor WHERE id=${first.marcaj_id}`),
  [COD + '_rev_2', (COD + '_rev_2').toUpperCase(), 2, 'Firma test', 'excel', true, USER])
assert.equal(await scalar(db, `SELECT string_agg(poz_in_pachet||':'||serie_unica, ',') FROM public.executie_tevi WHERE pachet_id=${first.pachet_id}`), '1:SERIE')
ok(true, 'succes: antet cu codul real (numărul 27, _rev_2, draft), contorul = 28, marcaj „excel” activ al apelantului, rândurile în ordine')
const before = await counts()
assert.deepEqual((await asUser(USER, () => call(db))).rows[0].r, first); assert.deepEqual(await counts(), before)
await refuses(args([{ ...row, observatii: 'diferit' }]), '22023', /alt continut/)
for (const [idx, value] of [[1, COD.toLowerCase() + '_REV_2'], [3, 'Alta firma'], [5, 'alt.pdf'], [6, 'c'.repeat(64)], [8, 'alt.xlsx'], [9, 'd'.repeat(64)]]) {
  const a = args(); a[idx] = value; await refuses(a, '22023', /alt continut/)
}
{ const a = args(); a[0] = 20; await refuses(a, '42501', /drept/) }
await refuses(args(), '42501', /drept/, OTHER)
// Jak r1: alt apelant CARE ARE drept pe proiect (owner) reia cheia altcuiva cu ACELAȘI conținut → refuz pe cheie, nu rezultatul celuilalt
await db.exec(`UPDATE public.profiles SET is_owner = true WHERE id = '${NO}'`)
await refuses(args(), '22023', /alt continut/, NO)
await db.exec(`UPDATE public.profiles SET is_owner = false WHERE id = '${NO}'`)
await db.exec(`UPDATE storage.objects SET created_at=now()-interval '2 hours' WHERE bucket_id='izo-sud-doc'; UPDATE public.izo_tronson_config SET flux_montaj=true WHERE tronson_id=10`)
assert.deepEqual((await asUser(USER, () => call(db))).rows[0].r, first)
await db.exec('UPDATE public.izo_tronson_config SET flux_montaj=false WHERE tronson_id=10')
await asUser(USER, () => db.query('SELECT public.fn_sud_subcontr_retrage($1,1,$2)', [first.marcaj_id, 'Test retragere']))
assert.deepEqual((await asUser(USER, () => call(db))).rows[0].r, first)
const dupaRetragere = await counts(); assert.deepEqual(dupaRetragere, before)
ok(true, 'reluare identică = același rezultat fără scrieri (și cu fișiere vechi / flux activ / marcaj retras); alt conținut / alt apelant refuzat')
// a doua intenție (altă cheie) pentru alt pachet; cod scris cu minuscule și spații, normalizat ca marcajul
await db.exec(`INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES ('izo-sud-doc','1/10/pdf2.pdf','${USER}'),('izo-sud-doc','1/10/excel2.xlsx','${USER}')`)
const a3 = args([row, { ...row, tip_rand: 'separator', serie_unica: null, tip: null, dimensiune: null, sarja: null, lungime_m: null, sudura_cod: null },
  { ...row, serie_unica: 'S3', sudura_cod: 'T1S3', lungime_m: 11.755 }], '00000000-0000-4000-8000-000000000012', ' 30_gaz_ctg1_dwg_00031 ', 0)
a3[4] = '1/10/pdf2.pdf'; a3[6] = 'e'.repeat(64); a3[7] = '1/10/excel2.xlsx'; a3[9] = 'f'.repeat(64)
const second = (await asUser(USER, () => call(db, a3))).rows[0].r
assert.equal(second.nr_randuri, 3); assert.equal(second.cod_document, '30_GAZ_CTG1_DWG_00031')
assert.equal(await scalar(db, `SELECT string_agg(poz_in_pachet||':'||tip_rand||':'||coalesce(lungime_m::text,'-'), ',' ORDER BY poz_in_pachet) FROM public.executie_tevi WHERE pachet_id=${second.pachet_id}`),
  '1:teava:12.000,2:separator:-,3:teava:11.755')
ok(true, 'a doua intenție: cod normalizat (spații / minuscule), 3 rânduri în ordinea Excel, inclusiv separatorul trimis')
const intentii = await asUser(USER, () => db.query('SELECT cheie FROM public.sud_subcontr_intentii ORDER BY cheie'))
assert.equal(intentii.rows.length, 2)
assert.equal((await asUser(OTHER, () => db.query('SELECT cheie FROM public.sud_subcontr_intentii'))).rows.length, 0)
ok(true, 'RLS: apelantul își vede intențiile, alt MP nu le vede')

// ── r8 (L19): lock-ul partajat luat direct = EXACT lock-ul funcției revizuite a registrului (pg_locks), iar REPEATABLE READ e refuzat ──
const advisory = `SELECT locktype, classid::text, objid::text, objsubid::text, mode, granted FROM pg_locks
  WHERE locktype = 'advisory' AND pid = pg_backend_pid() ORDER BY classid, objid, objsubid, mode`
await db.exec('BEGIN')
await db.query('SELECT public.fn_izo_lock_partajat(1)')
const lockRegistru = (await db.query(advisory)).rows
await db.exec('ROLLBACK')
assert.deepEqual(lockRegistru, [{ locktype: 'advisory', classid: '73010', objid: '1', objsubid: '2', mode: 'ShareLock', granted: true }])
await db.exec(`INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES ('izo-sud-doc','1/10/pdf3.pdf','${USER}'),('izo-sud-doc','1/10/excel3.xlsx','${USER}')`)
const a4 = args([{ ...row, serie_unica: 'S4', sudura_cod: 'T1S4' }], '00000000-0000-4000-8000-000000000013', '30_GAZ_CTG1_DWG_00041', 0)
a4[4] = '1/10/pdf3.pdf'; a4[6] = '1'.repeat(64); a4[7] = '1/10/excel3.xlsx'; a4[9] = '2'.repeat(64)
const inainteLock = await counts()
await db.exec('BEGIN; SAVEPOINT pr6_m;')
try {
  await asUser(USER, () => call(db, a4))
  assert.deepEqual((await db.query(advisory)).rows, lockRegistru)
} finally { await db.exec('ROLLBACK') }
assert.deepEqual(await counts(), inainteLock)
ok(true, 'r8: RPC-ul ține exact lock-ul registrului (advisory 73010 / proiect, ShareLock, singurul advisory), fără să numească funcția')
await db.exec('BEGIN ISOLATION LEVEL REPEATABLE READ; SAVEPOINT pr6_m;')
try {
  await assert.rejects(asUser(USER, () => call(db, a4)), e => e.code === '25001' && /sud: importul cere READ COMMITTED/.test(e.message))
} finally { await db.exec('ROLLBACK') }
assert.deepEqual(await counts(), inainteLock)
ok(true, 'r8: sub REPEATABLE READ RPC-ul refuză (25001) înaintea dreptului / scrierilor, ca protocolul registrului')

r = await runner(REV, { rollback: true, ag: false })
assert(r.error?.message.includes('exista intentii')); assert.notEqual(await scalar(db, "SELECT to_regclass('public.sud_subcontr_intentii')::text"), null)
ok(true, 'revenirea refuză când există intenții (inclusiv cu marcajul retras); obiectele rămân')
// Jak r1 P2: revenirea verifică structura exactă înaintea DROP-ului (abaterile apărute după aplicare = refuz, nimic șters)
await db.exec('CREATE ROLE pr6_alt NOLOGIN')
for (const [nume, setup] of [
  ['index în plus', 'CREATE INDEX pr6_ix ON public.sud_subcontr_intentii (creat_la);'],
  ['coloană în plus', 'ALTER TABLE public.sud_subcontr_intentii ADD COLUMN pr6 integer;'],
  ['CHECK în plus', 'ALTER TABLE public.sud_subcontr_intentii ADD CONSTRAINT pr6_ck CHECK (creat_la IS NOT NULL);'],
  ['implicit schimbat', "ALTER TABLE public.sud_subcontr_intentii ALTER COLUMN creat_la SET DEFAULT '2027-01-01';"],
  ['trigger', 'CREATE FUNCTION pg_temp.pr6_t() RETURNS trigger LANGUAGE plpgsql AS $t$ BEGIN RETURN NEW; END $t$; CREATE TRIGGER pr6_t BEFORE INSERT ON public.sud_subcontr_intentii FOR EACH ROW EXECUTE FUNCTION pg_temp.pr6_t();'],
  ['vedere dependentă', 'CREATE VIEW public.pr6_v AS SELECT cheie FROM public.sud_subcontr_intentii;'],
  ['FK spre tabel', 'CREATE TABLE public.pr6_fk (c uuid REFERENCES public.sud_subcontr_intentii(cheie));'],
  ['drept pe coloană', 'GRANT SELECT (cheie) ON public.sud_subcontr_intentii TO pr6_alt;'],
  ['drept pe tabel unui alt rol', 'GRANT SELECT ON public.sud_subcontr_intentii TO pr6_alt;'],
  ['EXECUTE unui alt rol', `GRANT EXECUTE ON FUNCTION ${SIG} TO pr6_alt;`],
  ['SELECT cu opțiunea de delegare (Jak r2 P2)', 'GRANT SELECT ON public.sud_subcontr_intentii TO authenticated WITH GRANT OPTION;'],
  ['EXECUTE cu opțiunea de delegare (Jak r2 P2)', `GRANT EXECUTE ON FUNCTION ${SIG} TO authenticated WITH GRANT OPTION;`],
  ['drept retras proprietarului', 'REVOKE TRUNCATE ON public.sud_subcontr_intentii FROM postgres;'],
  ['supraîncărcare', 'CREATE FUNCTION public.fn_sud_subcontr_pachet_creeaza(x int) RETURNS int LANGUAGE sql AS $s$ SELECT 1 $s$;'],
]) {
  const x = await runner(REV, { rollback: true, ag: false, setup, final: 'ROLLBACK' })
  assert(x.error && /structura tabelului/.test(x.error.message), 'revenirea nu a prins: ' + nume + ' → ' + x.error?.message)
  // același bloc e și în POST-ul migrării: aplicarea cu abaterea introdusă între CREATE și POST e refuzată
}
assert.notEqual(await scalar(db, "SELECT to_regclass('public.sud_subcontr_intentii')::text"), null)
ok(true, 'revenire: index / coloană / CHECK / implicit / trigger / vedere / FK / drepturi în plus / supraîncărcare = refuz înaintea DROP-ului')

// ── mutanți pe POST-ul migrării (corp / RLS / ACL / politică) și pe revenire ──
for (const [nume, mutatie] of [
  ['corp', MIG.replace("ON CONFLICT (cheie) DO NOTHING RETURNING cheie INTO v_claim;", "ON CONFLICT (cheie) DO NOTHING RETURNING cheie INTO v_claim; -- m")],
  ['RLS', MIG.replace('ALTER TABLE public.sud_subcontr_intentii ENABLE ROW LEVEL SECURITY;', 'ALTER TABLE public.sud_subcontr_intentii DISABLE ROW LEVEL SECURITY;')],
  ['FORCE', MIG.replace('ALTER TABLE public.sud_subcontr_intentii ENABLE ROW LEVEL SECURITY;', 'ALTER TABLE public.sud_subcontr_intentii ENABLE ROW LEVEL SECURITY; ALTER TABLE public.sud_subcontr_intentii FORCE ROW LEVEL SECURITY;')],
  ['ACL anon', MIG.replace('jsonb, uuid) TO authenticated;', 'jsonb, uuid) TO authenticated, anon;')],
  ['ACL tabel', MIG.replace('GRANT SELECT ON public.sud_subcontr_intentii TO authenticated;', 'GRANT SELECT, UPDATE ON public.sud_subcontr_intentii TO authenticated;')],
  ['index în plus', MIG.replace('ALTER TABLE public.sud_subcontr_intentii ENABLE ROW LEVEL SECURITY;', 'ALTER TABLE public.sud_subcontr_intentii ENABLE ROW LEVEL SECURITY; CREATE INDEX pr6m ON public.sud_subcontr_intentii (creat_la);')],
  ['drept pe coloană', MIG.replace('GRANT SELECT ON public.sud_subcontr_intentii TO authenticated;', 'GRANT SELECT ON public.sud_subcontr_intentii TO authenticated; GRANT SELECT (cheie) ON public.sud_subcontr_intentii TO anon;')],
  ['SELECT cu delegare', MIG.replace('GRANT SELECT ON public.sud_subcontr_intentii TO authenticated;', 'GRANT SELECT ON public.sud_subcontr_intentii TO authenticated WITH GRANT OPTION;')],
  ['EXECUTE cu delegare', MIG.replace('jsonb, uuid) TO authenticated;', 'jsonb, uuid) TO authenticated WITH GRANT OPTION;')],
  ['politica', MIG.replace("USING (auth.uid() IS NOT NULL AND creat_de = auth.uid() AND public.fn_sud_drept(proiect_id, 'scriere'));", "USING (auth.uid() IS NOT NULL);")],
]) {
  assert.notEqual(mutatie, MIG, 'mutant absent ' + nume)
  // coliziunea e scoasă doar în proba izolată (obiectele existente se scot în setup); DDL + date revin la ROLLBACK
  const cut = mutatie.replace(/  IF to_regclass\('public.sud_subcontr_intentii'\) IS NOT NULL[\s\S]*?  END IF;\n/, '')
  const x = await runner(cut, { setup: `DROP FUNCTION ${SIG}; DROP TABLE public.sud_subcontr_intentii;`, final: 'ROLLBACK' })
  assert(x.error && /contract \/ RLS \/ ACL/.test(x.error.message), 'POST nu a prins mutantul ' + nume + ': ' + x.error?.message)
}
ok(true, 'mutanți POST (corp / RLS / FORCE / ACL funcție / ACL tabel / politică) prinși, nimic rămas')
for (const [nume, mutatie, setup] of [
  ['fără verificarea datelor', REV.replace('IF EXISTS (SELECT 1 FROM public.sud_subcontr_intentii) THEN', 'IF false THEN'), ''],
  ['corp schimbat înainte', REV, `CREATE OR REPLACE ${fn(CONTRACT, 'fn_sud_subcontr_pachet_creeaza').slice('CREATE '.length).replace("'sud: neautentificat'", "'sud: neautentificat!'")}`],
]) {
  const x = await runner(mutatie, { rollback: true, ag: false, setup, final: 'ROLLBACK' })
  if (nume === 'fără verificarea datelor') assert(!x.error, 'mutantul revenirii fără garda de date ar șterge istoricul (se vede că garda e cea care oprește)')
  else assert(x.error && /contract/.test(x.error.message), nume + ': ' + x.error?.message)
}
assert.notEqual(await scalar(db, "SELECT to_regclass('public.sud_subcontr_intentii')::text"), null)
ok(true, 'revenire: garda de date e singura care oprește ștergerea; corpul schimbat față de migrare = refuz')

// ── dry-run-ul versionat (forma pentru clonă), pe scheletul cu datele de mai sus: trece și nu lasă urme ──
const inainteDry = await counts()
const notices = []
await db.exec(read(`supabase/tests/${NAME}_dryrun.sql`), { onNotice: x => notices.push(x.message) })
assert.deepEqual(await counts(), inainteDry)
for (const b of ['t_migrare', 'fixturi', 't_refuz', 't_creare', 't_creare_stare', 't_reluare', 't_urme']) assert(notices.some(m => m.startsWith(`DRY 20270207a ${b} ok`)), 'bloc dry-run ' + b)
ok(true, 'dry-run versionat: toate blocurile ok, ROLLBACK fără urme')
await db.close()

// ── porțile reale: poarta E2 cu corpul de AZI din producție (20261230a) + funcțiile fn_izo_* pe care producția le are (cel puțin cea pe
//    care o numea varianta r7) — sub ștampile; cele cinci definiții reale rămân neschimbate, iar poarta rămâne verde cu noul contract ──
// r8: proba pe clona 176 a picat cu „o funcție DEFINER din afara registrului poate citi registrul”: corpul r7 (d38faff3) chema
// public.fn_izo_lock_partajat — în 20261230a (r5g) toate public.fn_izo_* sunt ȚINTE ale închiderii citirilor. Fixtura veche (corpul 20261109b,
// fără fn_izo_lock_partajat în schemă) nu putea vedea asta.
const real = await construiestePortiReale(PGlite, ROOT, fn(read('supabase/migrations/20261102a_izometrie_e2a_registru.sql'), 'fn_izo_lock_partajat'), { productie: true })
await real.db.exec(fn(read('supabase/migrations/20270202a_izometrie_porti_ordine_stabila.sql'), 'fn_izo_porti_definitii') + '\n' + stampSql)
// corpul porții din fixtură = corpul de după 20261230a (md5-ul din POST-ul ei, sursa independentă: producția după reconciliere)
assert.equal(await scalar(real.db, "SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.fn_izo_porti_lipsa()'::regprocedure"), '23da4c3c9e4639f3600197f3d7b88977')
assert(read('supabase/migrations/20261230a_izometrie_porti_reconciliere.sql').includes('corpul nou (md5 23da4c3c9e4639f3600197f3d7b88977)'))
assert.notEqual(await scalar(real.db, "SELECT to_regprocedure('public.fn_izo_lock_partajat(bigint[])')::text"), null)
assert.deepEqual(await scalar(real.db, 'SELECT public.fn_izo_porti_lipsa()'), [])
const inainte = await scalar(real.db, "SELECT string_agg(public.fn_izo_porti_definitii() || public.fn_izo_porti_e4_definitii() || public.fn_izo_porti_e4b_definitii(), '')")
const DEP_REAL = `SET check_function_bodies=off;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
 ${fn(read('supabase/migrations/20270114a_izometrie_buletine_ndt.sql'), 'fn_sud_drept')}
 ${SQL16.slice(SQL16.indexOf('CREATE TABLE public.sud_pachete_subcontractor'), SQL16.indexOf('-- ─────────── ajutătoare'))}
 ${fn(SQL16, 'fn_sud_doc_fisier_ok')}
 ${fn(SQL16, 'fn_sud_subcontr_marcheaza')}
 RESET check_function_bodies;`
await real.db.exec(DEP_REAL)
assert.deepEqual(await scalar(real.db, 'SELECT public.fn_izo_porti_lipsa()'), [])
ok(true, 'porți reale (corpul E2 de producție 23da4c3c…, fn_izo_lock_partajat în schemă): verzi cu dependențele existente ale RPC-ului')
// martorul: forma r7 a corpului (apelul public.fn_izo_lock_partajat în locul lock-ului direct) — poarta reală o refuză, ca pe clonă
const LOCK_R8 = `  -- advisory partajat pe proiect, protocolul registrului: sub REPEATABLE READ o activare comisă între timp n-ar fi văzută
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'sud: importul cere READ COMMITTED (acum %)', current_setting('transaction_isolation') USING ERRCODE = '25001';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock_shared(73010, v_proiect::integer);\n`
assert(CONTRACT.includes(LOCK_R8), 'lock-ul direct în contract')
const MESAJ_E2 = 'o funcție DEFINER din afara registrului poate citi registrul — direct, prin view sau tranzitiv (citire nerevizuită)'
for (const [nume, text] of [
  ['r7 (d38faff3): PERFORM public.fn_izo_lock_partajat(v_proiect)', CONTRACT.replace(LOCK_R8, '  PERFORM public.fn_izo_lock_partajat(v_proiect);\n')],
  ['numele unei fn_izo_* doar într-un comentariu din corp', CONTRACT.replace(LOCK_R8, LOCK_R8 + '  -- vezi fn_izo_lock_partajat\n')],
]) {
  assert.notEqual(text, CONTRACT)
  await real.db.exec(`BEGIN; SET LOCAL check_function_bodies=off; ${text}`)
  try { assert.deepEqual(await scalar(real.db, 'SELECT public.fn_izo_porti_lipsa()'), [MESAJ_E2], nume) } finally { await real.db.exec('ROLLBACK') }
  ok(true, 'martor porți reale: ' + nume + ' → poarta E2 roșie cu mesajul clonei')
}
await real.db.exec(`SET check_function_bodies=off; ${CONTRACT} RESET check_function_bodies;`)
assert.equal(await scalar(real.db, "SELECT string_agg(public.fn_izo_porti_definitii() || public.fn_izo_porti_e4_definitii() || public.fn_izo_porti_e4b_definitii(), '')"), inainte)
assert.deepEqual(await scalar(real.db, 'SELECT public.fn_izo_porti_lipsa()'), [])
ok(true, 'porți reale: contractul r8 (lock direct, fără nume fn_izo_*) lasă poarta E2 de producție verde; definițiile E2 / E4 / E4b neschimbate')
await real.db.close()
console.log(`PR6 20270207a: ${n} verificări trecute.`)
