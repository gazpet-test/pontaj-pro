// Numai PGlite in memorie. Toate fisierele temporare raman in worktree (.tmp).
// Baza: migrarile 14a / 15b / 16a / 20a / 21a aplicate integral; corpurile de clase
// si politicile nu au redefiniri ulterioare. Portile sunt stuburile declarate ale scheletului.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { bazaNoua, livreaza, ca, q, PA, TA12, populeazaRubrica, nivelVechi, stare, citeste } from './fixtura_clase_ctc.mjs'

const N = '20270203a_izometrie_clase_drept_ctc'
const MIG = citeste(`supabase/migrations/${N}.sql`), REV = citeste(`supabase/revenire/${N}_ROLLBACK.sql`)
const DRY = citeste(`supabase/tests/${N}_dryrun.sql`)
const run = (db, text = MIG, o = {}) => livreaza(db, text, { nume: N, ...o })
const rollback = (db, text = REV, o = {}) => livreaza(db, text, { nume: N + '_ROLLBACK', plafon: 2000, ag: false, ...o })
const must = r => { assert.equal(r.ok, true, r.eroare); return r }
const fail = (r, msg) => { assert.equal(r.ok, false, msg); if (msg) assert.match(r.eroare, msg) }
const md5 = s => createHash('md5').update(s).digest('hex')
const fn = (s, n) => s.match(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION public\\.${n}\\(.*?\\$f\\$;`, 's'))[0]
const body = s => s.split('AS $f$')[1].split('$f$;')[0]
const list = s => s.split('\n').filter(l => l && !l.startsWith('#')).map(l => l.split('\t').slice(0, 3).join('\t')).sort()
let checks = 0
const ok = msg => { checks++; console.log('OK ' + msg) }

// Independenta fata de generator: textele 20270116a sunt contractul, exact doua schimbari admise.
for (const n of ['fn_sud_clase_incarca','fn_sud_clase_confirma','fn_sud_clase_anuleaza']) {
  const original = fn(citeste('supabase/migrations/20270116a_izometrie_coordonate_clase_subcontr.sql'), n)
  const expected = original.replace('CREATE FUNCTION','CREATE OR REPLACE FUNCTION')
    .replace(/public.fn_sud_drept\((.*), 'scriere'\)/, 'public.fn_sud_drept_clase($1)')
    .replace("'sud: doar managerul de proiect'", "'sud: doar managerul de proiect sau responsabilul CTC'")
  assert.equal(fn(MIG, n), expected)
  assert.equal(body(fn(REV,n)), body(original))
  assert.ok(MIG.includes(md5(body(original))))
  assert.ok(MIG.includes(md5(body(expected))))
  ok(n + ': verbatim / md5 / revenire')
}
for (const [file, text] of [[`supabase/migrations/${N}.sql`, MIG],[`supabase/revenire/${N}_ROLLBACK.sql`,REV],[`supabase/tests/${N}_dryrun.sql`,DRY]]) {
  assert.equal(readFileSync(file).includes(13), false, file + ' LF')
  assert.equal(readFileSync(file).subarray(0,3).equals(Buffer.from([239,187,191])),false)
  assert.ok(text.length > 100)
}

const db = await bazaNoua()
try {
  must(await livreaza(db,citeste('supabase/migrations/20270121a_izometrie_ndt_drept_ctc.sql')))
  // Aceleasi CHECK/FK/NOT NULL/roluri ca dry-run-ul NDT de productie.
  await db.exec(citeste('scripts/pglite/fixturi/executie_constrangeri_productie.sql'))
  // Fixture-ul adauga uniq_profiles_employee_id, inclus in poarta-schelet E4.
  await db.exec(`DO $s$ BEGIN EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii()); END $s$;`)
  const before = await stare(db), rights = await nivelVechi(db)
  const probe = must(await run(db,MIG,{ manifest: '-', final: 'ROLLBACK' }))
  const manifest = probe.note.filter(x=>x.startsWith('L15_DIF ')).map(x=>x.slice(8)).join('\n') + '\n'
  assert.deepEqual(list(manifest),list(citeste(`supabase/tests/${N}.l15.obiecte.tsv`)))
  assert.deepEqual(await stare(db),before)
  const global = probe.note.map(x=>x.match(/^AMPRENTA_GLOBALA_CITITA inainte: ([0-9a-f]{32})/)).find(Boolean)[1]
  writeFileSync('.tmp/clase_ctc_manifest.tsv',manifest)
  fail(await run(db,MIG,{aprobat:'0'.repeat(32)}),/AMPRENTA_GLOBALA/)
  must(await run(db,MIG,{aprobat:global,manifest:'.tmp/clase_ctc_manifest.tsv'}))
  assert.equal(await nivelVechi(db),rights)
  ok('global L15 real / manifest exact / refuz global gresit / drepturile vechi identice')
  await db.exec(DRY)
  assert.equal(await nivelVechi(db),rights)
  ok('dry-run: CTC activ / MP / owner; refuz retras, viitor, fara citire, non-CTC; coordonate 42501 + storage; CAS')

  // ACL efectiv, nu executie ca proprietarul bazei.
  for (const rol of ['anon','service_role']) {
    const r = await ca(db,null,'SELECT public.fn_sud_drept_clase($1)',[PA],{rol})
    assert.equal(r.code,'42501',JSON.stringify(r))
  }
  assert.equal((await ca(db,null,'SELECT public.fn_sud_drept_clase($1) AS b',[PA])).rows[0].b,false)
  ok('anon / service_role fara EXECUTE; authenticated fara identitate = fals')
  must(await rollback(db))
  assert.deepEqual(await stare(db),before)
  must(await run(db))
  await db.exec(DRY)
  ok('apply -> rollback (stare identica) -> re-apply + dry-run repetat')

  // Fiecare garda functionala / de politica: falsificare de catalog + refuz exact,
  // apoi acelasi scenariu cu IF-ul garzii eliminat (mutant) trebuie sa treaca.
  // SAVEPOINT nu este suficient pentru marcajele txid: probele ruleaza in aceeasi tranzactie ca garda.
  async function guardProbe(text, mutation, message) {
    const guard = text.match(new RegExp(`  IF EXISTS \\(SELECT 1 FROM \\(VALUES[\\s\\S]*?RAISE EXCEPTION '${message.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}'[\\s\\S]*?  END IF;`))
    assert.ok(guard, message)
    // Cele doua IF-uri VALUES sunt consecutive; selectam numai blocul care contine mesajul.
    const block = guard[0].slice(guard[0].lastIndexOf('  IF EXISTS (SELECT 1 FROM (VALUES'))
    async function check(t) {
      await db.exec('BEGIN')
      try { await db.exec(mutation); await db.exec(`DO $probe$ BEGIN\n${t}\nEND $probe$;`); await db.exec('ROLLBACK'); return null }
      catch(e) { await db.exec('ROLLBACK'); if (e.message !== message) writeFileSync('.tmp/clase_guard_debug.sql', mutation + ';\nDO $probe$ BEGIN\n' + t + '\nEND $probe$;'); return e.message }
    }
    assert.equal(await check(block),'20270203a ' + message.split('20270203a ')[1])
    assert.equal(await check(block.replace(/  IF EXISTS [\s\S]* THEN\n/, '  IF false THEN\n')),null)
    checks++
  }
  const signatures = [
    'fn_sud_clase_incarca(bigint,text,text,text,jsonb)', 'fn_sud_clase_confirma(bigint,integer,jsonb)',
    'fn_sud_clase_anuleaza(bigint,integer,text)', 'fn_sud_drept_buletine(bigint)',
    'fn_sud_doc_fisier_ok(bigint,bigint,text)', 'fn_sud_drept_clase(bigint)',
  ]
  for (const sig of signatures) {
    const original = (await q(db,'SELECT prosrc,prosecdef,pg_get_functiondef(oid) AS definitie FROM pg_proc WHERE oid=$1::regprocedure',['public.'+sig]))[0]
    const mutations = [
      original.definitie.replace(original.prosrc,()=>original.prosrc + '\n-- mutant\n'),
      `ALTER FUNCTION public.${sig} OWNER TO authenticated`,
      `ALTER FUNCTION public.${sig} ${original.prosecdef?'SECURITY INVOKER':'SECURITY DEFINER'}`,
      `ALTER FUNCTION public.${sig} SET search_path=public`,
      `GRANT EXECUTE ON FUNCTION public.${sig} TO anon`,
      `GRANT EXECUTE ON FUNCTION public.${sig} TO PUBLIC`,
      `GRANT EXECUTE ON FUNCTION public.${sig} TO service_role`,
      sig.startsWith('fn_sud_doc_') ? `GRANT EXECUTE ON FUNCTION public.${sig} TO authenticated` : `REVOKE EXECUTE ON FUNCTION public.${sig} FROM authenticated`,
    ]
    for (const mutation of mutations) await guardProbe(MIG,mutation,'20270203a post: functii corp / owner / DEFINER / cale / ACL')
  }
  for (const name of ['sud_doc_incarcare','sud_doc_r_ins']) for (const mutation of [
    `ALTER POLICY ${name} ON storage.objects WITH CHECK (true)`,
    `ALTER POLICY ${name} ON storage.objects TO PUBLIC`,
    `DROP POLICY ${name} ON storage.objects`,
  ]) await guardProbe(MIG,mutation,'20270203a post: politici Storage text / rol / comanda')
  ok('mutanti POST: corp / owner / DEFINER / search_path / ACL pe fiecare functie; text / rol / lipsa pe fiecare politica')

  // Mutantii comportamentali trebuie sa cada chiar fara POST (nu doar md5-ul ii prinde).
  const noPost = t => t.slice(0,t.indexOf('DO $post$'))
  for (const [what,mutate] of [
    ['CTC scos din drept', t=>t.replace('SELECT coalesce(public.fn_sud_drept_buletine(p_proiect), false)',"SELECT coalesce(public.fn_sud_drept(p_proiect, 'scriere'), false)")],
    ['CTC prea larg', t=>t.replace('SELECT coalesce(public.fn_sud_drept_buletine(p_proiect), false)','SELECT true')],
    ['regex fara punct literal',t=>t.replaceAll('\\\\.txt$','.txt$')],
    ['regex fara ancora finala',t=>t.replaceAll('\\\\.txt$','\\\\.txt')],
  ]) {
    must(await rollback(db))
    must(await run(db,mutate(noPost(MIG))))
    let caught = false
    try { await db.exec(DRY) } catch { caught=true; await db.exec('ROLLBACK') }
    assert.equal(caught,true,what)
    // Restaurarea e strict in fixture; revenirea reala refuza corect un corp mutant.
    const clean = MIG.slice(MIG.indexOf('CREATE FUNCTION public.fn_sud_drept_clase'),MIG.indexOf('DO $post$')).replace('CREATE FUNCTION public.fn_sud_drept_clase','CREATE OR REPLACE FUNCTION public.fn_sud_drept_clase')
    await db.exec(clean)
    ok('mutant comportamental prins: '+what)
  }

  must(await rollback(db))
  // PRE, protocoale runner si revenire: sunt refuzate inaintea oricarei schimbari.
  for (const [opts,pattern] of [[{marcaj:false},/garda start/],[{marcajPlafon:null},/PLAFON/],[{plafon:5000},/PLAFON/],[{ag:false},/AMPRENTA_GLOBALA/]]) {
    fail(await run(db,MIG,opts),pattern)
    assert.deepEqual(await stare(db),before)
    ok('PRE runner '+pattern)
  }
  const blocks = t => [...t.matchAll(/^  IF\b[\s\S]*?END IF;/gm)].map(x=>x[0])
  for (const [label,opts,prefix,error] of [
    ['marker',{marcaj:false},'', 'garda start invalida'],
    ['armare persistenta',{},"ALTER ROLE postgres SET gazpet.livrare_migrare='mutant';\n", 'armare persistenta refuzata'],
    ['izolare',{izol:'REPEATABLE READ'},'', 'necesita READ COMMITTED'],
    ['plafon',{plafon:5000},'', 'PLAFON_TRANZACTIE lipsa'],
    ['global',{ag:false},'', 'AMPRENTA_GLOBALA_LIPSA'],
    ['porti',{},"COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS 'mutant';\n",'portile Izometrie nu sunt verzi'],
  ]) {
    const block = blocks(MIG.slice(0,MIG.indexOf('END $pre$'))).find(x=>x.includes(error))
    assert.ok(block,error)
    fail(await run(db,prefix+MIG,{...opts,final:'ROLLBACK'}),new RegExp(error))
    must(await run(db,prefix+noPost(MIG.replace(block,'')),{...opts,final:'ROLLBACK'}))
    ok('mutant garda PRE prins: '+label)
  }
  const finalBlock = blocks(MIG).find(x=>x.includes('garda final invalida'))
  const changedMarker = MIG.replace('DO $post$',"SELECT set_config('gazpet.livrare_migrare','mutant',true);\nDO $post$")
  fail(await run(db,changedMarker,{final:'ROLLBACK'}),/garda final invalida/)
  must(await run(db,changedMarker.replace(finalBlock,''),{final:'ROLLBACK'}))
  ok('mutant garda finala prins')
  for (const sig of signatures.slice(0,-1)) {
    await guardProbe(MIG,`GRANT EXECUTE ON FUNCTION public.${sig} TO anon`,'20270203a pre: functii corp / owner / DEFINER / cale / ACL')
  }
  for (const name of ['sud_doc_incarcare','sud_doc_r_ins']) {
    await guardProbe(MIG,`ALTER POLICY ${name} ON storage.objects WITH CHECK (true)`,'20270203a pre: politici Storage text / rol / comanda')
  }
  must(await run(db))
  fail(await run(db),/exista deja/)
  for (const [opts,pattern] of [[{marcaj:false},/garda start/],[{plafon:15000},/PLAFON/],[{marcajPlafon:null},/PLAFON/]]) fail(await rollback(db,REV,opts),pattern)
  await guardProbe(REV,'GRANT EXECUTE ON FUNCTION public.fn_sud_drept_clase(bigint) TO PUBLIC','20270203a revenire pre: functii corp / owner / DEFINER / cale / ACL')
  await guardProbe(REV,'ALTER POLICY sud_doc_r_ins ON storage.objects WITH CHECK (true)','20270203a revenire pre: politici Storage text / rol / comanda')
  must(await rollback(db))
  assert.deepEqual(await stare(db),before)
  // Date scrise efectiv de CTC raman valide la revenire; nu doar dry-run golit prin ROLLBACK.
  must(await run(db))
  assert.deepEqual((await populeazaRubrica(db)).ab,[])
  const cale = `${PA}/${TA12}/clase-00000000-0000-4000-8000-000000000099.txt`
  const uploaded = await ca(db,'CTC',`INSERT INTO storage.objects(bucket_id,name,owner,owner_id) VALUES ('izo-sud-doc',$1,auth.uid(),auth.uid()::text)`,[cale],{commit:true})
  assert.equal(uploaded.code,undefined,JSON.stringify(uploaded))
  const loaded = await ca(db,'CTC',`SELECT public.fn_sud_clase_incarca($1,$2,'clase.txt',$3,NULL) AS id`,[TA12,cale,'c'.repeat(64)],{commit:true})
  assert.equal(loaded.code,undefined,JSON.stringify(loaded))
  const id = loaded.rows[0].id
  const confirmed = await ca(db,'CTC',`SELECT public.fn_sud_clase_confirma($1,1,'[{"km_de":0,"km_pana":100,"clasa":"2"}]')`,[id],{commit:true})
  assert.equal(confirmed.code,undefined,JSON.stringify(confirmed))
  const data = async () => ({s:await q(db,'SELECT * FROM public.sud_clase_surse ORDER BY id'),i:await q(db,'SELECT * FROM public.sud_clase_interval ORDER BY id'),r:await q(db,'SELECT * FROM public.ctc_responsabili ORDER BY id')})
  const snapshot = await data()
  must(await rollback(db))
  assert.deepEqual(await data(),snapshot)
  must(await run(db))
  const cancelled = await ca(db,'CTC',`SELECT public.fn_sud_clase_anuleaza($1,2,'corectie dupa reaplicare')`,[id],{commit:true})
  assert.equal(cancelled.code,undefined,JSON.stringify(cancelled))
  ok('date CTC confirmate pastrate la rollback; anulare dupa re-apply')
  console.log(`${checks} verificari / mutanti OK`)
} finally { await db.close() }
