// Fixture: poarta E2 REALĂ a Izometriei (fn_izo_porti_lipsa) pe PGlite, verde — starea de la 20261120a din proba reconcilierii
// (scripts/pglite/test_izometrie_porti_reconciliere_local.mjs, „STAREA_20A”): schema falsă supabase/tests/20261230a_izometrie_porti_reconciliere_schelet.sql +
// funcțiile porților extrase EXACT din migrări (fn_izo_porti_lipsa din 20261109b — mecanismul închiderii citirilor e același în 20261230a, care schimbă doar
// două liste revizuite —, fn_izo_porti_definitii / e3 / e3b / e4 / e4b, fn_izo_porti_e4b_lipsa, handle_new_user + trigger-ul on_auth_user_created), porțile
// E3 / E3b / E4 înlocuite cu verificarea ștampilei (ca în proba reconcilierii), ștampilele calculate. Folosit de probele care trebuie să arate că o funcție
// nouă din afara Izometriei NU intră în închiderea porții E2 (și că un DEFINER care citește registrul / cheamă fn_izo_* o face roșie).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// inainteDeStampile = SQL rulat înaintea ștampilelor (obiectele pe care producția le are deja, sub ștampilele ei)
// { productie: true } (PR6 r8): poarta E2 cu corpul de AZI din producție — 20261230a (r5g: toate public.fn_izo_* sunt ȚINTE ale închiderii
// citirilor, deci un DEFINER din afara lor care numește una e refuzat) + corpul handle_new_user din 20261119a (amprenta din lista revizuită a
// lui 20261230a). Implicit rămâne starea 20261120a (corpul din 20261109b), pentru probele existente.
export async function construiestePortiReale(PGlite, ROOT, inainteDeStampile = '', { productie = false } = {}) {
  const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
  const instructiune = (rel, marcaj) => {
    const t = citeste(rel)
    const i = t.indexOf(marcaj)
    if (i < 0) throw new Error(`lipsește în ${rel}: ${marcaj}`)
    const m = /AS\s+(\$[A-Za-z_]*\$)/.exec(t.slice(i))
    const a = i + m.index + m[0].length
    const b = t.indexOf(m[1], a)
    if (t[b + m[1].length] !== ';') throw new Error(`închidere neașteptată în ${rel}: ${marcaj}`)
    return t.slice(i, b + m[1].length + 1)
  }
  const FN = {
    lipsa: productie
      ? instructiune('supabase/migrations/20261230a_izometrie_porti_reconciliere.sql', 'CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[]')
      : instructiune('supabase/migrations/20261109b_izometrie_e4b_teren.sql', 'CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[]'),
    def: instructiune('supabase/migrations/20261102a_izometrie_e2a_registru.sql', 'CREATE FUNCTION public.fn_izo_porti_definitii() RETURNS text'),
    e3: instructiune('supabase/migrations/20261103b_izometrie_e3_documente.sql', 'CREATE FUNCTION public.fn_izo_porti_e3_definitii() RETURNS text'),
    e3b: instructiune('supabase/migrations/20261106a_izometrie_e3b_corectii.sql', 'CREATE FUNCTION public.fn_izo_porti_e3b_definitii() RETURNS text'),
    e4: instructiune('supabase/migrations/20261109a_izometrie_e4a_flux.sql', 'CREATE FUNCTION public.fn_izo_porti_e4_definitii() RETURNS text'),
    e4b: instructiune('supabase/migrations/20261120a_izometrie_aviz_iesire.sql', 'CREATE OR REPLACE FUNCTION public.fn_izo_porti_e4b_definitii() RETURNS text'),
    e4b_lipsa: instructiune('supabase/migrations/20261109b_izometrie_e4b_teren.sql', 'CREATE FUNCTION public.fn_izo_porti_e4b_lipsa() RETURNS text[]'),
    hnu_vechi: productie
      ? instructiune('supabase/migrations/20261119a_portal_teren_provisioning.sql', 'CREATE OR REPLACE FUNCTION public.handle_new_user()')
      : instructiune('supabase/migrations/20260929c_conturi_legare_automata.sql', 'CREATE OR REPLACE FUNCTION public.handle_new_user()'),
  }
  const stub = (n, pref) => `CREATE FUNCTION public.fn_izo_porti_${n}_lipsa() RETURNS text[]
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
 BEGIN
  IF public.fn_izo_porti_${n}_definitii() IS DISTINCT FROM substring(obj_description('public.fn_izo_porti_${n}_definitii()'::regprocedure,'pg_proc') FROM '^${pref}=([0-9a-f]{32})$') THEN RETURN ARRAY['${n.toUpperCase()} definitii diferite (fixture)']; END IF;
  RETURN '{}'::text[];
 END $f$;`
  const STAMPEAZA = [['fn_izo_porti_definitii', 'porti'], ['fn_izo_porti_e3_definitii', 'porti_e3'], ['fn_izo_porti_e3b_definitii', 'porti_e3b'],
    ['fn_izo_porti_e4_definitii', 'porti_e4'], ['fn_izo_porti_e4b_definitii', 'porti_e4b']]
    .map(([f, p]) => `DO $s$ BEGIN EXECUTE format('COMMENT ON FUNCTION public.${f}() IS %L', '${p}=' || public.${f}()); END $s$;`).join('\n')
  const ACL_E2 = `REVOKE ALL ON FUNCTION public.fn_izo_porti_lipsa() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_izo_porti_lipsa() TO izo_registru_writer;
GRANT EXECUTE ON FUNCTION public.fn_izo_porti_lipsa() TO izo_doc_editor;
GRANT EXECUTE ON FUNCTION public.fn_izo_porti_lipsa() TO izo_receptie_writer;
GRANT EXECUTE ON FUNCTION public.fn_izo_porti_lipsa() TO izo_cor_editor;
GRANT EXECUTE ON FUNCTION public.fn_izo_porti_lipsa() TO izo_corectie_writer;`
  const STAREA = [citeste('supabase/tests/20261230a_izometrie_porti_reconciliere_schelet.sql'), 'SET check_function_bodies = off;', FN.def, FN.e3, FN.e3b, FN.e4, FN.e4b,
    stub('e3', 'porti_e3'), stub('e3b', 'porti_e3b'), stub('e4', 'porti_e4'), FN.e4b_lipsa, FN.lipsa, ACL_E2, FN.hnu_vechi,
    'CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();',
    'RESET check_function_bodies;', inainteDeStampile, STAMPEAZA].join('\n')
  const db = await PGlite.create()
  await db.exec(STAREA)
  return { db }
}
