// Generate only inside the worktree. No database or production access.
// node scripts/izometrie/reconciliere/gen_20270202a.mjs [--verifica]
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const NUME = '20270202a_izometrie_porti_ordine_stabila'
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const read = p => readFileSync(join(ROOT, p), 'utf8').replace(/\r/g, '')
export const md5 = s => createHash('md5').update(s, 'utf8').digest('hex')
export const STAMPILE = [
  ['fn_izo_porti_definitii', 'porti'], ['fn_izo_porti_e3_definitii', 'porti_e3'],
  ['fn_izo_porti_e3b_definitii', 'porti_e3b'], ['fn_izo_porti_e4_definitii', 'porti_e4'],
  ['fn_izo_porti_e4b_definitii', 'porti_e4b'],
]
const signature = 'public.fn_izo_porti_definitii()'
const create = `CREATE OR REPLACE FUNCTION ${signature} RETURNS text\n    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$`
export function genereaza() {
  // Latest CREATE, including the original CREATE without OR REPLACE. Refuse an unexpected baseline.
  const defs = readdirSync(join(ROOT, 'supabase/migrations')).filter(f => f.endsWith('.sql') && f < NUME + '.sql')
    .sort().flatMap(f => [...read('supabase/migrations/' + f).matchAll(/CREATE(?: OR REPLACE)? FUNCTION public\.fn_izo_porti_definitii\(\) RETURNS text\s+LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS (\$[\w]*\$)/g)]
      .map(m => { const t = read('supabase/migrations/' + f), start = m.index + m[0].length; return { f, body: t.slice(start, t.indexOf(m[1], start)) } }))
  const last = defs.at(-1)
  if (!last || md5(last.body) !== 'ad3b94b0eb39955db07e6ec1bd5b5e8f') throw Error('Unexpected old body / latest definition')
  const vechi = last.body
  let nou = vechi
  for (const [a, b] of [['ORDER BY g.tgname)', 'ORDER BY g.tgname, g.tgrelid::regclass::text)'],
    ['ORDER BY p.polname)', 'ORDER BY p.polname, p.polrelid::regclass::text)']]) {
    if (nou.split(a).length !== 2) throw Error('Expected exactly one occurrence: ' + a)
    nou = nou.replace(a, b)
  }
  // Same runner / global-fingerprint protocol as 20261230a; never modify that applied migration.
  const ref = read('supabase/migrations/20261230a_izometrie_porti_reconciliere.sql')
  const protocol = ref.slice(ref.indexOf("  IF current_user IS DISTINCT FROM 'postgres'"), ref.indexOf('  -- >>> BASELINE'))
    .replaceAll('20261230a_izometrie_porti_reconciliere', NUME).replaceAll('20261230a', '20270202a')
  const stampValues = STAMPILE.map(([f, p]) => `     ('${f}', '${p}')`).join(',\n')
  const stamps = `  FOR r IN SELECT * FROM (VALUES\n${stampValues}\n    ) v(f, pref) LOOP
    EXECUTE format('SELECT public.%I()', r.f) INTO v_x;
    IF v_x IS NULL OR v_x !~ '^[0-9a-f]{32}$'
       OR obj_description(to_regprocedure('public.' || r.f || '()'), 'pg_proc') IS DISTINCT FROM r.pref || '=' || v_x THEN
      RAISE EXCEPTION '20270202a: stampila %() nu corespunde definitiei curente', r.f;
    END IF;
  END LOOP;
  v_lipsa := public.fn_izo_porti_lipsa();
  IF v_lipsa IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION '20270202a: porti neverzi: %', v_lipsa; END IF;`
  const bodyGuard = m => `  SELECT md5(p.prosrc) INTO v_x FROM pg_proc p WHERE p.oid = to_regprocedure('${signature}');
  IF v_x IS DISTINCT FROM '${m}' THEN RAISE EXCEPTION '20270202a: corp neasteptat: %', v_x; END IF;`
  const meta = `(SELECT to_jsonb(p) - 'prosrc' FROM pg_proc p WHERE p.oid = to_regprocedure('${signature}'))`
  // Full pg_proc rows (including owner, ACL, config, volatility, cost, flags, SQL body) + comments.
  // The runner additionally checks the full L15 catalog against the one-object allow-list.
  const catalog = `SELECT 'functie'::text AS tip, p.oid::text AS cheie, to_jsonb(p)::text AS val
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_'
       AND p.oid IS DISTINCT FROM to_regprocedure('${signature}')
    UNION ALL
    SELECT 'comentariu', format('%s:%s:%s', d.classoid, d.objoid, d.objsubid), d.description
      FROM pg_description d
     WHERE NOT (d.classoid = 'pg_proc'::regclass AND d.objsubid = 0 AND d.objoid IN (
       SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.pronargs = 0
       AND p.proname IN (${STAMPILE.map(([f]) => `'${f}'`).join(', ')})))`
  // revenirea nu cere pasul „inainte” al amprentei globale (runner-ul nu-l accepta cu plafonul 2000): blocul ag_ina_ scos exact
  const faraGlobal = t => {
    const a = t.indexOf('  -- L15 v2: pasul'), b = t.indexOf('  END IF;\n', t.indexOf('AMPRENTA_GLOBALA_LIPSA'))
    if (a < 0 || b < 0) throw Error('blocul amprentei globale nu e in protocol')
    return t.slice(0, a) + t.slice(b + '  END IF;\n'.length)
  }
  const file = rollback => {
    const marker = NUME + (rollback ? '_ROLLBACK' : '')
    const from = rollback ? nou : vechi, to = rollback ? vechi : nou
    // plafonul EXTINS 15000 (fereastra 16:00–06:00): pe producție doar citirea amprentei globale durează ~1,3 s, iar proba cu ROLLBACK a depășit 5000 ms
    // (04.12.2026, nimic comis); revenirea folosește tot amprenta globală, deci același plafon
    const plafon = rollback ? 2000 : 15000   // revenirea: 2000 FARA amprenta globala (regula clasei plafonului extins, ca 20270125a)
    return `-- Version ${rollback ? '20270202120001' : '20270202120000'}. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms ${plafon}${rollback ? ' (fara amprenta globala)' : ' --plafon-extins --amprenta-globala <md5> --diferente-globale'}
-- ${marker}: ordine stabila pentru triggere / politici cu acelasi nume pe tabele diferite.
-- GENERAT: scripts/izometrie/reconciliere/gen_20270202a.mjs; sursa corpului: ${last.f} (LF).
-- Corp inainte ${md5(from)}; dupa ${md5(to)}. DOAR cele doua ORDER BY se schimba; ${rollback ? 'revenirea restaureaza corpul vechi verbatim' : 'celelalte porti nu se modifica'}.
-- O SINGURA TRANZACTIE prin runner (psql --single-transaction); fara BEGIN/COMMIT aici.
-- PRE: protocol runner/plafon/global, corp asteptat, postgres/DEFINER/search_path/STABLE/sql/text,
-- toate stampilele = definitiile curente si fn_izo_porti_lipsa() = '{}'. Refuz = nimic schimbat.
-- POST: corp asteptat, metadate/ACL identice, cele 5 stampile recalculate, porti verzi,
-- restul functiilor si comentariilor identice. Runnerul verifica manifestul global L15:
-- numai functie public.fn_izo_porti_definitii() schimbat (comentariile canonice porti*= sunt tratate de protocol).
-- L06: lock consultativ exclusiv al runnerului inainte de PRE, apoi lock-uri obiect CREATE OR REPLACE / COMMENT.
-- Niciun lock de rand, nicio modificare de date. Nu se ruleaza direct sau pe productie de catre generator/test.
-- Timpul PGlite este orientativ; timerele / concurenta / catalogul real se verifica ulterior pe clona.
-- Revenirea recalculeaza stampilele pentru corpul vechi; nu repara instabilitatea corpului vechi.
DO $pre$
DECLARE v_plafon text; v_x text; v_lipsa text[]; r record;
BEGIN
${(rollback ? faraGlobal(protocol) : protocol).replaceAll(NUME, marker).replaceAll('5000', String(plafon))}  -- Corpul exact inainte de orice CREATE / COMMENT.
${bodyGuard(md5(from))}
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
      WHERE p.oid = to_regprocedure('${signature}') AND pg_get_userbyid(p.proowner) = 'postgres'
        AND p.prosecdef AND p.proconfig = ARRAY['search_path=public, pg_temp']::text[]
        AND p.provolatile = 's' AND l.lanname = 'sql' AND p.prorettype = 'text'::regtype
        AND p.prosqlbody IS NULL AND p.pronargs = 0 AND p.prokind = 'f') THEN
    RAISE EXCEPTION '20270202a: proprietati neasteptate (owner / DEFINER / config / volatilitate / tip)';
  END IF;
${stamps}
  CREATE TEMP TABLE ordine_20270202a_meta ON COMMIT DROP AS SELECT ${meta} AS val;
  CREATE TEMP TABLE ordine_20270202a_inainte ON COMMIT DROP AS ${catalog};
END $pre$;

${create}${to}$f$;

-- Toate stampilele DUPA corp: E2a si E4b includ corpurile fn_izo_* (20270105a).
DO $stampile$
BEGIN
${STAMPILE.map(([f, p]) => `  EXECUTE format('COMMENT ON FUNCTION public.${f}() IS %L', '${p}=' || public.${f}());`).join('\n')}
END $stampile$;

DO $post$
DECLARE v_x text; v_lipsa text[]; r record;
BEGIN
${bodyGuard(md5(to))}
  IF ${meta} IS DISTINCT FROM (SELECT val FROM ordine_20270202a_meta) THEN
    RAISE EXCEPTION '20270202a: metadate / owner / ACL schimbate';
  END IF;
${stamps}
  IF EXISTS (SELECT * FROM ordine_20270202a_inainte EXCEPT (${catalog}))
     OR EXISTS ((${catalog}) EXCEPT SELECT * FROM ordine_20270202a_inainte) THEN
    RAISE EXCEPTION '20270202a: alta functie sau alt comentariu schimbat';
  END IF;
END $post$;
`
  }
  return { migrare: file(false), revenire: file(true), vechi, nou, sursa: last.f, create }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const g = genereaza()
  for (const [rel, t] of [[`supabase/migrations/${NUME}.sql`, g.migrare], [`supabase/revenire/${NUME}_ROLLBACK.sql`, g.revenire]]) {
    if (process.argv.includes('--verifica')) { if (read(rel) !== t) throw Error('Diferit: ' + rel) }
    else writeFileSync(join(ROOT, rel), t)
  }
  console.log(`old=${md5(g.vechi)} new=${md5(g.nou)} source=${g.sursa}`)
}
