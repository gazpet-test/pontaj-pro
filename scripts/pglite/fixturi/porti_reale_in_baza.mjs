// Fixture: poarta E2 REALA a Izometriei (fn_izo_porti_lipsa, corpul de AZI de pe productie = ultima forma din depozit, 20270229b) instalata
// PESTE o baza locala existenta (PGlite), nu intr-o baza separata: probele unui modul (ex. Achizitii, PR #1541) aplica migrarile lor pe baza
// lor si citesc poarta inainte / dupa fiecare pas, ca garda portilor din runner (scripts/livrare_porti.sh: „nou” = lipsa de dupa, absenta
// inainte => PORTI_ROSII_NOI).
// Ce pune (aditiv; tabelele care exista deja in baza raman cum sunt): rolurile izo_*, tabelele registrului si ale executiei citite de poarta
// (ca in schema falsa supabase/tests/20261230a_izometrie_porti_reconciliere_schelet.sql), RLS, politicile RESTRICTIVE, trigger-ele ENABLE
// ALWAYS, drepturile scriitorului, drepturile clientului retrase pe registru (baza are drepturile implicite Supabase pe obiectele noi), apoi
// functiile portilor extrase EXACT din migrari: fn_izo_porti_lipsa din 20270229b, definitiile E2a / E3 / E3b / E4 / E4b si
// fn_izo_porti_e4b_lipsa din migrarile lor; portile E3 / E3b / E4 = verificarea stampilei (ca in proba reconcilierii); stampilele calculate.
// Partea care conteaza pentru modulele din afara Izometriei e INCHIDEREA citirilor si propagarea MUTATORILOR de cale (corp cu set_config /
// search_path, propagat la cine il numeste) + invocarile implicite din catalog (trigger -> functie din inchidere / mutator) — corpul real.
// Limita (declarata): obiectele de productie care nu sunt in baza locala (corpuri neexportate, functiile platformei) nu intra in analiza;
// adevarul ramane poarta pe clona.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export function sqlPortiReale(ROOT) {
  const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')
  const instructiune = (rel, marcaj) => {
    const t = citeste(rel)
    const i = t.indexOf(marcaj)
    if (i < 0 || t.indexOf(marcaj, i + 1) >= 0) throw new Error(`marcajul nu apare exact o data in ${rel}: ${marcaj}`)
    const m = /AS\s+(\$[A-Za-z_]*\$)/.exec(t.slice(i))
    const a = i + m.index + m[0].length
    const b = t.indexOf(m[1], a)
    if (t[b + m[1].length] !== ';') throw new Error(`inchidere neasteptata in ${rel}: ${marcaj}`)
    return t.slice(i, b + m[1].length + 1)
  }
  const FN = {
    lipsa: instructiune('supabase/migrations/20270229b_izometrie_porti_supabase_cale.sql', 'CREATE OR REPLACE FUNCTION public.fn_izo_porti_lipsa()\n RETURNS text[]'),
    def: instructiune('supabase/migrations/20261102a_izometrie_e2a_registru.sql', 'CREATE FUNCTION public.fn_izo_porti_definitii() RETURNS text'),
    e3: instructiune('supabase/migrations/20261103b_izometrie_e3_documente.sql', 'CREATE FUNCTION public.fn_izo_porti_e3_definitii() RETURNS text'),
    e3b: instructiune('supabase/migrations/20261106a_izometrie_e3b_corectii.sql', 'CREATE FUNCTION public.fn_izo_porti_e3b_definitii() RETURNS text'),
    e4: instructiune('supabase/migrations/20261109a_izometrie_e4a_flux.sql', 'CREATE FUNCTION public.fn_izo_porti_e4_definitii() RETURNS text'),
    e4b: instructiune('supabase/migrations/20261120a_izometrie_aviz_iesire.sql', 'CREATE OR REPLACE FUNCTION public.fn_izo_porti_e4b_definitii() RETURNS text'),
    e4b_lipsa: instructiune('supabase/migrations/20261109b_izometrie_e4b_teren.sql', 'CREATE FUNCTION public.fn_izo_porti_e4b_lipsa() RETURNS text[]'),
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
  const REGISTRU = ['magazie_bucati', 'izo_proiect_config', 'izo_atribuiri', 'izo_importuri', 'magazie_bucati_evenimente', 'magazie_bucati_miscari']
  const SCHEMA = `
CREATE ROLE izo_registru_writer NOLOGIN NOINHERIT; CREATE ROLE izo_doc_editor NOLOGIN NOINHERIT; CREATE ROLE izo_receptie_writer NOLOGIN NOINHERIT;
CREATE ROLE izo_cor_editor NOLOGIN NOINHERIT; CREATE ROLE izo_corectie_writer NOLOGIN NOINHERIT; CREATE ROLE izo_teren_editor NOLOGIN NOINHERIT;
CREATE ROLE izo_montaj_writer NOLOGIN NOINHERIT;
GRANT izo_registru_writer TO postgres WITH INHERIT FALSE, SET TRUE;
CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE IF NOT EXISTS storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE IF NOT EXISTS storage.objects (id uuid PRIMARY KEY, bucket_id text, name text, owner_id text, metadata jsonb);
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY; ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE SEQUENCE public.izo_server_ver_seq; CREATE SEQUENCE public.magazie_bucati_id_seq; CREATE SEQUENCE public.magazie_bucati_evenimente_id_seq;
CREATE SEQUENCE public.magazie_bucati_miscari_id_seq; CREATE SEQUENCE public.izo_importuri_id_seq; CREATE SEQUENCE public.izo_atribuiri_id_seq;
CREATE TABLE IF NOT EXISTS public.executie_tronsoane (id bigint PRIMARY KEY, proiect_id bigint);
CREATE TABLE IF NOT EXISTS public.executie_pachete_lansare (id bigint PRIMARY KEY, proiect_id bigint);
CREATE TABLE IF NOT EXISTS public.executie_pachete_documente (id bigint PRIMARY KEY, pachet_id bigint);
CREATE TABLE IF NOT EXISTS public.executie_tevi (id bigint PRIMARY KEY, pachet_id bigint);
CREATE TABLE IF NOT EXISTS public.executie_bonuri_consum_linii (id bigint PRIMARY KEY);
CREATE TABLE IF NOT EXISTS public.logistica_depozite (id integer PRIMARY KEY, site_id integer);
CREATE TABLE public.izo_tronson_config (tronson_id bigint PRIMARY KEY);
CREATE TABLE public.magazie_bucati (id bigint PRIMARY KEY DEFAULT nextval('public.magazie_bucati_id_seq'), stare text);
CREATE TABLE public.magazie_bucati_evenimente (id bigint PRIMARY KEY DEFAULT nextval('public.magazie_bucati_evenimente_id_seq'));
CREATE TABLE public.magazie_bucati_miscari (id bigint PRIMARY KEY DEFAULT nextval('public.magazie_bucati_miscari_id_seq'));
CREATE TABLE public.izo_importuri (id bigint PRIMARY KEY DEFAULT nextval('public.izo_importuri_id_seq'));
CREATE TABLE public.izo_atribuiri (id bigint PRIMARY KEY DEFAULT nextval('public.izo_atribuiri_id_seq'));
CREATE TABLE public.izo_proiect_config (proiect_id bigint PRIMARY KEY);
CREATE TABLE public.izo_documente_intrare (id bigint PRIMARY KEY); CREATE TABLE public.izo_documente_intrare_randuri (id bigint PRIMARY KEY);
CREATE TABLE public.izo_documente_scanuri (id bigint PRIMARY KEY); CREATE TABLE public.izo_documente_istoric (id bigint PRIMARY KEY);
CREATE TABLE public.izo_corectii (id bigint PRIMARY KEY); CREATE TABLE public.izo_corectii_bucati (id bigint PRIMARY KEY);
CREATE TABLE IF NOT EXISTS public.portal_provisioning (id uuid PRIMARY KEY, employee_id integer, stare text);
DO $rls$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['magazie_bucati','izo_proiect_config','izo_atribuiri','izo_importuri','magazie_bucati_evenimente','magazie_bucati_miscari',
                           'izo_documente_intrare','izo_documente_intrare_randuri','izo_documente_scanuri'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $rls$;
-- drepturile implicite ale bazei (Supabase: ALL pentru rolurile API pe obiectele noi) retrase pe registru, ca pe productie
REVOKE ALL ON ${REGISTRU.map(t => 'public.' + t).join(', ')} FROM anon, authenticated, service_role;
CREATE POLICY magbuc_izo_client_sel ON public.magazie_bucati AS RESTRICTIVE FOR SELECT TO authenticated USING (true);
CREATE POLICY magbuc_izo_client_ins ON public.magazie_bucati AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY magbuc_izo_client_upd ON public.magazie_bucati AS RESTRICTIVE FOR UPDATE TO authenticated USING (true);
CREATE POLICY magbuc_izo_client_del ON public.magazie_bucati AS RESTRICTIVE FOR DELETE TO authenticated USING (true);
CREATE FUNCTION public.fn_izo_fixture_garda() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RETURN NULL; END $f$;
DO $trg$ DECLARE r record; BEGIN
  FOR r IN SELECT * FROM (VALUES ('magazie_bucati','trg_magbuc_izo_garda'), ('magazie_bucati','trg_magbuc_izo_truncate'),
      ('magazie_bucati_evenimente','trg_izo_ev_garda'), ('magazie_bucati_evenimente','trg_izo_ev_truncate'),
      ('magazie_bucati_miscari','trg_izo_mis_garda'), ('magazie_bucati_miscari','trg_izo_mis_truncate'),
      ('izo_importuri','trg_izo_imp_garda'), ('izo_importuri','trg_izo_imp_truncate'),
      ('izo_proiect_config','trg_izo_cfg_garda'), ('izo_proiect_config','trg_izo_cfg_truncate'),
      ('izo_atribuiri','trg_izo_atr_garda'), ('izo_atribuiri','trg_izo_atr_truncate'),
      ('executie_tevi','trg_executie_tevi_izo_delete'), ('executie_tevi','trg_executie_tevi_izo_mutare'),
      ('executie_pachete_lansare','trg_pachete_izo_delete'), ('executie_pachete_lansare','trg_pachete_izo_mutare'),
      ('executie_tronsoane','trg_tronsoane_izo_mutare'), ('logistica_depozite','trg_depozite_izo_mutare'),
      ('executie_proiecte','trg_proiecte_izo_site'),
      ('executie_tevi','trg_executie_tevi_izo_truncate'), ('executie_pachete_lansare','trg_pachete_izo_truncate'),
      ('executie_bonuri_consum_linii','trg_bon_linii_izo_bucata')) v(t, g) LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.fn_izo_fixture_garda()', r.g, r.t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER %I', r.t, r.g);
  END LOOP;
END $trg$;
GRANT SELECT, INSERT, UPDATE ON public.magazie_bucati TO izo_registru_writer;
GRANT SELECT, INSERT ON public.magazie_bucati_evenimente, public.magazie_bucati_miscari TO izo_registru_writer;
GRANT SELECT, INSERT, UPDATE ON public.izo_importuri, public.izo_proiect_config TO izo_registru_writer;
GRANT SELECT ON public.izo_atribuiri TO izo_registru_writer;
GRANT USAGE ON SEQUENCE public.izo_server_ver_seq, public.magazie_bucati_id_seq, public.magazie_bucati_evenimente_id_seq,
  public.magazie_bucati_miscari_id_seq, public.izo_importuri_id_seq TO izo_registru_writer;
`
  const ACL_E2 = `REVOKE ALL ON FUNCTION public.fn_izo_porti_lipsa() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_izo_porti_lipsa() TO izo_registru_writer, izo_doc_editor, izo_receptie_writer, izo_cor_editor, izo_corectie_writer;`
  return [SCHEMA, 'SET check_function_bodies = off;', FN.def, FN.e3, FN.e3b, FN.e4, FN.e4b, stub('e3', 'porti_e3'), stub('e3b', 'porti_e3b'), stub('e4', 'porti_e4'),
    FN.e4b_lipsa, FN.lipsa, ACL_E2, 'RESET check_function_bodies;', STAMPEAZA].join('\n')
}

// lipsurile portii, sortate (C); eroarea portii = { eroare } (nu e verde)
export async function lipsurePorti(db) {
  await db.exec('RESET ROLE')
  try {
    return (await db.query('SELECT coalesce(array_agg(x ORDER BY x COLLATE "C"), \'{}\') AS l FROM unnest(public.fn_izo_porti_lipsa()) x')).rows[0].l
  } catch (e) { return { eroare: e.message } }
}
// ce e NOU dupa fata de inainte (semantica gardei din runner: element absent inainte)
export const lipsuriNoi = (inainte, dupa) => Array.isArray(inainte) && Array.isArray(dupa) ? dupa.filter(x => !inainte.includes(x)) : ['poarta a dat eroare']
