// Generator local 20270207a (PR6, pachetul de la subcontractor): migrarea + revenirea din surse versionate, fără acces la BD / Git.
//   node scripts/pglite/genereaza_20270207a.mjs
// Surse: contractul revizuit (supabase/tests/20270207a_contract.sql), prologul runnerului din 20270202a (identic, renumit), ștampilele
// porților din 20270116a, corpurile callee-urilor din migrările lor (amprentă md5 pe textul fără CR) și corpul triggerului de numerotare
// din fixtura scripts/pglite/fixturi/fn_executie_assign_numar_document_clona.sql (dumpul schemei clonei; nu există în migrările din repo).
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const read = p => readFileSync(p, 'utf8').replace(/\r/g, '')
const md5 = s => createHash('md5').update(s).digest('hex')
const NAME = '20270207a_izometrie_subcontractor_pachet'
const SIG = 'public.fn_sud_subcontr_pachet_creeaza(bigint, text, integer, text, text, text, text, text, text, text, jsonb, uuid)'
// corpul unei funcții (textul dintre tag-urile $…$ de după AS), exact ca prosrc
export const corpFunctie = (sql, nume) => {
  const start = sql.search(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION public\\.${nume}\\(`))
  if (start < 0) throw new Error('lipseste ' + nume)
  const tail = sql.slice(start), tag = /AS (\$[a-z_]*\$)/i.exec(tail)
  const a = tag.index + tag[0].length
  return tail.slice(a, tail.indexOf(tag[1], a))
}
const DEP = [
  ['supabase/migrations/20270114a_izometrie_buletine_ndt.sql', 'fn_sud_drept', 'bigint,text', true],
  ['supabase/migrations/20270116a_izometrie_coordonate_clase_subcontr.sql', 'fn_sud_doc_fisier_ok', 'bigint,bigint,text', false],
  ['supabase/migrations/20270116a_izometrie_coordonate_clase_subcontr.sql', 'fn_sud_subcontr_marcheaza', 'bigint,text,integer,text,text,text,text,text,text,text,text', true],
  // r8: nu mai e chemată (poarta E2 refuză un DEFINER din afara fn_izo_* care numește o fn_izo_*); corpul rămâne fixat ca PROTOCOL al lock-ului
  // partajat (73010, proiect) pe care RPC-ul îl reproduce direct — o schimbare a protocolului în producție oprește aplicarea
  ['supabase/migrations/20261102a_izometrie_e2a_registru.sql', 'fn_izo_lock_partajat', 'bigint[]', false],
  ['scripts/pglite/fixturi/fn_executie_assign_numar_document_clona.sql', 'fn_executie_assign_numar_document', '', true],
]
const dependente = DEP.map(([f, fn, args, definer]) => `('public.${fn}(${args})','${md5(corpFunctie(read(f), fn))}',${definer})`).join(',\n    ')
// coloanele folosite de RPC (plpgsql le rezolvă abia la rulare → le cerem în PRE, fail-closed)
const COLOANE = {
  executie_proiecte: ['id', 'prefix_cod_document', 'urmator_numar_document'],
  executie_tronsoane: ['id', 'proiect_id'],
  executie_pachete_lansare: ['id', 'proiect_id', 'tronson_id', 'numar_document', 'cod_document_full', 'revizie'],
  executie_tevi: ['pachet_id', 'poz_in_pachet', 'tip_rand', 'lot', 'serie_unica', 'tip', 'dimensiune', 'sarja', 'lungime_m', 'sudura_cod',
    'sudura_refacuta', 'sudura_sant_pending', 'pm_cod', 'pa_ut_cod', 'ut_cod', 'observatii', 'unghi_curba', 'import_metadata'],
  izo_tronson_config: ['tronson_id', 'flux_montaj'],
  sud_pachete_subcontractor: ['id', 'pachet_id', 'activ'],
}
const coloane = Object.entries(COLOANE).flatMap(([t, cs]) => cs.map(c => `('${t}','${c}')`)).join(',')

const sursa = read('supabase/migrations/20270202a_izometrie_porti_ordine_stabila.sql')
const prolog = sursa.slice(sursa.indexOf('DO $pre$'), sursa.indexOf('  -- Corpul exact inainte'))
  .replaceAll('20270202a_izometrie_porti_ordine_stabila', NAME).replaceAll('20270202a', '20270207a')
if (!prolog.includes("'15000/session'") || !prolog.includes('AMPRENTA_GLOBALA_LIPSA')) throw new Error('prologul 20270202a s-a schimbat')
const s16 = read('supabase/migrations/20270116a_izometrie_coordonate_clase_subcontr.sql').split('  -- ștampilele porților Izometrie, CALCULATE')[1]
const stampile = s16.slice(s16.indexOf("  EXECUTE format('COMMENT"), s16.indexOf('  -- IZO POST'))
if ((stampile.match(/EXECUTE format\('COMMENT ON FUNCTION public\.fn_izo_porti_/g) || []).length !== 5) throw new Error('stampilele 20270116a')
// r8: momentul (înainte / după) în mesaj — proba pe clonă trebuie să arate dacă poarta era deja roșie sau a înroșit-o migrarea
const poarta = (moment) => `  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270207a: portile Izometrie nu sunt verzi ${moment}: %', public.fn_izo_porti_lipsa();
  END IF;\n`
const contract = read('supabase/tests/20270207a_contract.sql')
const corp = contract.split('AS $f$')[1].split('$f$;')[0]
// r8: poarta E2 (închiderea citirilor, 20261230a) pune TOATE public.fn_izo_* ca ținte și caută numele în corpuri, inclusiv în comentarii;
// un DEFINER din afara fn_izo_* care numește una e refuzat. Plasa locală (fără regex pe catalog): textul corpului nu conține „fn_izo_”.
if (/fn_izo_/i.test(corp)) throw new Error('corpul RPC-ului numeste o functie fn_izo_* (poarta E2 il refuza)')
export const MD5_CORP = md5(corp)
// forma deparsată de PostgreSQL a tabelului din contract (aceeași pe PG17 / PG18; constrângerile NOT NULL ale PG18 — contype 'n' — excluse)
const COLOANE_TABEL = 'cheie:uuid:true:,proiect_id:bigint:true:,tronson_id:bigint:true:,creat_de:uuid:true:,payload_sha256:text:true:,' +
  'rezultat:jsonb:false:,creat_la:timestamp with time zone:true:now()'
const CONSTRANGERI_TABEL = "sud_subcontr_intentii_payload_sha256_check:CHECK ((payload_sha256 ~ '^[0-9a-f]{64}$'::text))," +
  'sud_subcontr_intentii_pkey:PRIMARY KEY (cheie),' +
  "sud_subcontr_intentii_rezultat_check:CHECK (((rezultat IS NULL) OR (jsonb_typeof(rezultat) = 'object'::text)))"
const verifica = `  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('${SIG}')
      AND md5(p.prosrc) = '${MD5_CORP}' AND p.prosecdef AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND l.lanname = 'plpgsql'
      AND pg_get_userbyid(p.proowner) = 'postgres' AND p.prorettype = 'jsonb'::regtype AND p.provolatile = 'v'
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0))
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.sud_subcontr_intentii') AND c.relrowsecurity
          AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner) = 'postgres')
     OR (SELECT count(*) FROM pg_policy WHERE polrelid = 'public.sud_subcontr_intentii'::regclass) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.sud_subcontr_intentii'::regclass AND polname = 'sud_subcontr_intentii_citire'
          AND polcmd = 'r' AND polpermissive AND polroles = ARRAY['authenticated'::regrole]::oid[] AND polwithcheck IS NULL
          AND pg_get_expr(polqual, polrelid) = '((auth.uid() IS NOT NULL) AND (creat_de = auth.uid()) AND fn_sud_drept(proiect_id, ''scriere''::text))')
     OR NOT has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'SELECT')
     OR has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'INSERT')
     OR has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'DELETE')
     OR has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'TRUNCATE')
     OR has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'REFERENCES')
     OR has_table_privilege('authenticated', 'public.sud_subcontr_intentii', 'TRIGGER')
     OR has_table_privilege('anon', 'public.sud_subcontr_intentii', 'SELECT')
     OR has_table_privilege('service_role', 'public.sud_subcontr_intentii', 'SELECT') THEN
    RAISE EXCEPTION '20270207a: contract / RLS / ACL neasteptate';
  END IF;
  -- Jak r1 P2: structura EXACTĂ a tabelului (coloane / tipuri / NOT NULL / implicite, constrângeri, un singur index, fără triggere / reguli /
  -- dependenți / FK spre el / moșteniri) și ACL-urile COMPLETE (doar proprietarul + SELECT / EXECUTE pentru authenticated, fără drepturi pe coloane).
  -- Același bloc în POST-ul migrării și în PRE-ul revenirii: revenirea șterge doar ce a creat migrarea, neschimbat.
  IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), ',' ORDER BY a.attnum)
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
       WHERE a.attrelid = to_regclass('public.sud_subcontr_intentii') AND a.attnum > 0 AND NOT a.attisdropped)
       IS DISTINCT FROM '${COLOANE_TABEL}'
     OR (SELECT string_agg(conname || ':' || pg_get_constraintdef(oid), ',' ORDER BY conname) FROM pg_constraint
          WHERE conrelid = to_regclass('public.sud_subcontr_intentii') AND contype <> 'n') IS DISTINCT FROM '${CONSTRANGERI_TABEL.replaceAll("'", "''")}'
     OR (SELECT count(*) FROM pg_index WHERE indrelid = to_regclass('public.sud_subcontr_intentii')) <> 1
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.sud_subcontr_intentii'))
     OR EXISTS (SELECT 1 FROM pg_depend d WHERE d.refobjid = to_regclass('public.sud_subcontr_intentii') AND d.classid = 'pg_rewrite'::regclass)
     OR EXISTS (SELECT 1 FROM pg_constraint WHERE confrelid = to_regclass('public.sud_subcontr_intentii'))
     OR EXISTS (SELECT 1 FROM pg_inherits WHERE inhparent = to_regclass('public.sud_subcontr_intentii') OR inhrelid = to_regclass('public.sud_subcontr_intentii'))
     OR NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.sud_subcontr_intentii') AND c.relkind = 'r' AND c.relpersistence = 'p')
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.sud_subcontr_intentii') AND attacl IS NOT NULL)
     OR EXISTS (SELECT 1 FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a WHERE c.oid = to_regclass('public.sud_subcontr_intentii')
          AND a.grantee <> c.relowner AND NOT (a.grantee = 'authenticated'::regrole AND a.privilege_type = 'SELECT' AND NOT a.is_grantable))
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure('${SIG}')
          AND a.grantee <> p.proowner AND NOT (a.grantee = 'authenticated'::regrole AND a.privilege_type = 'EXECUTE' AND NOT a.is_grantable))
     -- drepturile proprietarului = exact cele implicite (nimic acordat altcuiva prin opțiunea de delegare, nimic retras)
     OR (SELECT array_agg(a.privilege_type || ':' || a.is_grantable ORDER BY a.privilege_type) FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
          WHERE c.oid = to_regclass('public.sud_subcontr_intentii') AND a.grantee = c.relowner)
        IS DISTINCT FROM (SELECT array_agg(a.privilege_type || ':' || a.is_grantable ORDER BY a.privilege_type) FROM pg_class c, aclexplode(acldefault('r', c.relowner)) a
          WHERE c.oid = to_regclass('public.sud_subcontr_intentii'))
     OR (SELECT count(*) FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = to_regclass('public.sud_subcontr_intentii') AND a.grantee = 'authenticated'::regrole) <> 1
     OR (SELECT count(*) FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid = to_regprocedure('${SIG}') AND a.grantee = 'authenticated'::regrole) <> 1
     OR (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'fn_sud_subcontr_pachet_creeaza') <> 1 THEN
    RAISE EXCEPTION '20270207a: contract / RLS / ACL neasteptate (structura tabelului / drepturi in plus)';
  END IF;\n`
const prePropriu = `  IF to_regclass('public.sud_subcontr_intentii') IS NOT NULL OR to_regprocedure('${SIG}') IS NOT NULL THEN
    RAISE EXCEPTION '20270207a: coliziune / reaplicare';
  END IF;
  -- L15: corpurile (md5 pe textul fără CR) și metadatele callee-urilor revizuite, inclusiv triggerul de numerotare; fără regex pe SQL-ul din catalog.
  IF EXISTS (SELECT 1 FROM (VALUES ${dependente}) a(sig, amprenta, definer)
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.sig)
    WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
      OR p.prosecdef IS DISTINCT FROM a.definer OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
      OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres') THEN
    RAISE EXCEPTION '20270207a: dependente modificate fata de sursele revizuite';
  END IF;
  -- numerotarea: triggerul exact (BEFORE INSERT, pe rând, fără WHEN, activ) + unicitatea (proiect_id, numar_document, revizie).
  -- Unicitatea în producție = INDEXUL unic uq_pachete_lansare_doc (CREATE UNIQUE INDEX, nu constrângere în pg_constraint): se verifică
  -- în pg_index forma exactă — unic, btree, fără predicat / expresii / coloane INCLUDE, exact cele 3 coloane în ordinea asta (ASC, opclass
  -- implicite), valid / gata / viu, imediat (nu DEFERRABLE). Numele nu contează; o constrângere UNIQUE cu aceeași formă are și ea indexul aici.
  -- (indexprs IS NULL și opclass-urile implicite sunt plase: o expresie are 0 în indkey, iar integer / bigint n-au alt opclass btree în nucleu.)
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.executie_pachete_lansare'::regclass AND tgname = 'tg_pachete_lansare_assign_numar'
          AND NOT tgisinternal AND tgenabled IN ('O', 'A') AND tgfoid = to_regprocedure('public.fn_executie_assign_numar_document()')
          AND tgtype = 7 AND tgqual IS NULL AND tgnargs = 0)
     OR NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class ic ON ic.oid = i.indexrelid JOIN pg_am am ON am.oid = ic.relam
          WHERE i.indrelid = 'public.executie_pachete_lansare'::regclass AND i.indisunique AND am.amname = 'btree'
            AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnatts = 3 AND i.indnkeyatts = 3
            AND i.indisvalid AND i.indisready AND i.indislive AND i.indimmediate
            -- indkey e int2vector cu indicii de la 0 (castul la int2[] păstrează limita 0 → nu se compară cu ARRAY[...]): pe poziții
            AND i.indkey[0] = (SELECT attnum FROM pg_attribute WHERE attrelid = i.indrelid AND attname = 'proiect_id' AND NOT attisdropped)
            AND i.indkey[1] = (SELECT attnum FROM pg_attribute WHERE attrelid = i.indrelid AND attname = 'numar_document' AND NOT attisdropped)
            AND i.indkey[2] = (SELECT attnum FROM pg_attribute WHERE attrelid = i.indrelid AND attname = 'revizie' AND NOT attisdropped)
            AND NOT EXISTS (SELECT 1 FROM unnest(i.indoption::int2[]) o(v) WHERE o.v <> 0)
            AND NOT EXISTS (SELECT 1 FROM unnest(i.indclass::oid[]) c(opc) JOIN pg_opclass oc ON oc.oid = c.opc WHERE NOT oc.opcdefault)) THEN
    RAISE EXCEPTION '20270207a: numerotarea / unicitatea pachetelor lipsesc sau difera';
  END IF;
  IF EXISTS (SELECT 1 FROM (VALUES ${coloane}) c(t, col)
      WHERE NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.' || c.t) AND a.attname = c.col AND a.attnum > 0 AND NOT a.attisdropped)) THEN
    RAISE EXCEPTION '20270207a: coloane lipsa pentru RPC';
  END IF;
  -- Nicio constrângere existentă nu se scoate sau dezactivează; niciun backfill; nicio scriere de date.
`
const garda = (rev = false) => `  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '${NAME}${rev ? '_ROLLBACK' : ''}:' || txid_current() THEN
    RAISE EXCEPTION '20270207a: garda final invalida';
  END IF;\n`
const antet = `-- 20270207a_izometrie_subcontractor_pachet (PR6, D19, varianta A a owner-ului 04.12.2026): fn_sud_subcontr_pachet_creeaza creează ÎNTR-O
-- tranzacție antetul cu codul real, marcajul subcontractorului și TOATE rândurile centralizatorului; intenția (cheie UUID + hash) în
-- sud_subcontr_intentii. GENERAT: scripts/pglite/genereaza_20270207a.mjs din supabase/tests/20270207a_contract.sql (paritate în test).
-- O SINGURĂ tranzacție prin runner (psql --single-transaction); fără BEGIN/COMMIT aici; fără date modificate la aplicare.
-- PRE: protocolul runnerului (marcaj, plafon 15000 extins, amprenta globală L15 v2), coliziune, callee-uri + trigger de numerotare (md5),
-- coloanele folosite, porțile Izometrie verzi. POST: corp / owner / DEFINER / search_path / ACL / RLS / politica exacte, cele 5 ștampile
-- recalculate (REGULA porților: funcția DEFINER scrie în tabelele E4 și ia lock-ul partajat al registrului), porți verzi.
-- r8: corpul RPC-ului nu numește nicio funcție fn_izo_* (poarta E2: un DEFINER din afara fn_izo_* care numește una e „citire nerevizuită”);
-- lock-ul partajat (73010, proiect) e luat direct, cu protocolul fn_izo_lock_partajat (corpul ei fixat prin md5 mai jos).
-- L15: obiectele din manifest în supabase/tests/${NAME}.l15.obiecte.tsv (PG17).
-- Revenirea: supabase/revenire/${NAME}_ROLLBACK.sql (plafon 2000, fără amprentă globală; refuză dacă există intenții).
`
writeFileSync(`supabase/migrations/${NAME}.sql`,
  `-- Version 20270207120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale\n` +
  antet + prolog + prePropriu + poarta('inainte') + 'END $pre$;\n\n' + contract + '\nDO $post$\nBEGIN\n' + verifica + stampile + poarta('dupa') + garda() + 'END $post$;\n')

const prologRev = prolog.slice(0, prolog.indexOf('  -- L15 v2:')).replace(`'${NAME}:'`, `'${NAME}_ROLLBACK:'`).replaceAll('15000', '2000')
if (!prologRev.includes(`'${NAME}_ROLLBACK:'`) || !prologRev.includes("'2000/session'") || prologRev.includes('15000')) throw new Error('prologul revenirii')
writeFileSync(`supabase/revenire/${NAME}_ROLLBACK.sql`,
  `-- Version 20270207120001. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 2000 (fara amprenta globala)\n` +
  `-- Revenirea 20270207a: scoate RPC-ul și tabelul intențiilor DOAR dacă nu există nicio intenție (niciun pachet creat de RPC, nici retras).\n` +
  `-- PRE: protocolul runnerului (plafon 2000), obiectele exact cele create de migrare, porți verzi, LOCK înaintea verificării „fără date” (L14).\n` +
  `-- POST: obiectele lipsesc, ștampilele recalculate, porți verzi. Pachetele / marcajele / rândurile create rămân date: revenirea nu șterge date.\n` +
  prologRev + verifica + poarta('inainte') +
  `  -- L06 / L14: lock exclusiv înaintea verificării; NOWAIT = un apel în curs (claim neconfirmat) oprește revenirea, nimic schimbat.\n` +
  `  LOCK TABLE public.sud_subcontr_intentii IN ACCESS EXCLUSIVE MODE NOWAIT;\n` +
  `  IF EXISTS (SELECT 1 FROM public.sud_subcontr_intentii) THEN\n` +
  `    RAISE EXCEPTION '20270207a: exista intentii / pachete create de RPC; revenirea nu sterge date';\n  END IF;\n` +
  `END $pre$;\nDROP FUNCTION ${SIG};\nDROP TABLE public.sud_subcontr_intentii;\nDO $post$\nBEGIN\n` +
  `  IF to_regclass('public.sud_subcontr_intentii') IS NOT NULL OR to_regprocedure('${SIG}') IS NOT NULL\n` +
  `     OR to_regtype('public.sud_subcontr_intentii') IS NOT NULL THEN\n    RAISE EXCEPTION '20270207a: obiecte ramase dupa revenire';\n  END IF;\n` +
  stampile + poarta('dupa') + garda(true) + 'END $post$;\n')
console.log('generat', NAME, 'corp', MD5_CORP)
