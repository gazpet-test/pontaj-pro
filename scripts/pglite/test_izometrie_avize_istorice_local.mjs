// Proba SEMANTICĂ locală (PGlite = PostgreSQL real în proces) pentru 20270229f_izometrie_avize_istorice: migrarea aplicată în forma
// runnerului (marcajul legat de txid, plafonul de sesiune, tabela temporară a amprentei globale), pe un SCHELET al registrului Izometrie
// (gărzile scriitorului, RLS-ul scriitorului, evenimente / mișcări ca pe producție; porțile = stub). Date inventate (proiect 9001, bucăți 9000xx).
// Nu înlocuiește proba pe clonă (scripts/probe/proba_20270229f_avize_istorice.sh): schema e un schelet, porțile reale nu rulează aici.
// Utilizare: PGLITE_DIR=<folder cu node_modules/@electric-sql/pglite> node scripts/pglite/test_izometrie_avize_istorice_local.mjs
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { genereazaLotA, genereazaLotB, canonic, sqlIncarcare } from '../../src/lib/izoAvizeIstorice.js'

const { PGlite } = await import(process.env.PGLITE_DIR ? pathToFileURL(join(process.env.PGLITE_DIR, 'node_modules/@electric-sql/pglite/dist/index.js')).href : '@electric-sql/pglite')
const RAD = new URL('../../', import.meta.url)
const MIG = readFileSync(new URL('supabase/migrations/20270229f_izometrie_avize_istorice.sql', RAD), 'utf8')
const REV = readFileSync(new URL('supabase/revenire/20270229f_izometrie_avize_istorice_ROLLBACK.sql', RAD), 'utf8')
const F = JSON.parse(readFileSync(new URL('supabase/tests/20270229f_izometrie_avize_istorice.cazuri.json', RAD), 'utf8'))
const sha = (t) => createHash('sha256').update(Buffer.from(t, 'utf8')).digest('hex')

let nOk = 0
const ok = (cond, ce) => { if (!cond) { console.error('PICAT: ' + ce); process.exit(1) } nOk++; console.log('ok   ' + ce) }

const SCHELET = String.raw`
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE izo_registru_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT izo_registru_writer TO postgres WITH INHERIT FALSE, SET TRUE;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role, izo_registru_writer;
-- ca pe Supabase: drepturile implicite pe obiectele noi ale lui postgres
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE SEQUENCE public.izo_server_ver_seq AS bigint;
CREATE TABLE public.executie_proiecte (id bigint PRIMARY KEY, site_id integer);
CREATE TABLE public.executie_tronsoane (id bigint PRIMARY KEY, proiect_id bigint REFERENCES public.executie_proiecte(id));
CREATE TABLE public.logistica_depozite (id integer PRIMARY KEY, site_id integer, activ boolean NOT NULL DEFAULT true);
CREATE TABLE public.executie_pachete_lansare (id bigint PRIMARY KEY, proiect_id bigint, tronson_id bigint NOT NULL, status text NOT NULL DEFAULT 'draft', observatii text);
CREATE TABLE public.executie_tevi (id bigint PRIMARY KEY, pachet_id bigint NOT NULL, tip_rand text NOT NULL, serie_unica text, lungime_m numeric);
CREATE TABLE public.izo_proiect_config (proiect_id bigint PRIMARY KEY, nivel_izo text NOT NULL);
CREATE TABLE public.izo_tronson_config (tronson_id bigint PRIMARY KEY, proiect_id bigint, flux_montaj boolean NOT NULL DEFAULT false);
CREATE TABLE public.izo_documente_intrare (id bigint PRIMARY KEY, eveniment_pv_id bigint);
CREATE TABLE public.magazie_bucati (
  id bigint PRIMARY KEY, proiect_id bigint, tip_material_id integer, serie text, sarja text, greutate_kg numeric, stare text NOT NULL,
  locatie_tip text, provenienta text NOT NULL DEFAULT 'gazpet', executie_teava_id bigint, atribute jsonb, updated_at timestamptz NOT NULL DEFAULT now(),
  tip_cod text, parinte_id bigint, radacina_id bigint,
  serie_canon text GENERATED ALWAYS AS (CASE WHEN serie IS NULL THEN NULL ELSE upper(regexp_replace(serie, '[[:space:]._/-]', '', 'g')) END) STORED,
  lungime_mm integer, lungime_cm integer GENERATED ALWAYS AS (CASE WHEN lungime_mm IS NULL THEN NULL ELSE round(lungime_mm / 10.0)::integer END) STORED,
  aviz_intrare_id bigint, depozit_id integer REFERENCES public.logistica_depozite(id), tronson_id bigint REFERENCES public.executie_tronsoane(id), server_ver bigint,
  CONSTRAINT magazie_bucati_izo_loc_check CHECK ((locatie_tip IS DISTINCT FROM 'depozit' OR (depozit_id IS NOT NULL AND tronson_id IS NULL))
    AND (locatie_tip IS DISTINCT FROM 'tronson' OR (tronson_id IS NOT NULL AND depozit_id IS NULL))));
-- evenimente / mișcări: definițiile din 20261102a
CREATE TABLE public.magazie_bucati_evenimente (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tip text NOT NULL CHECK (tip IN ('sold_initial','intrare_aviz','gasit','iesire_tranzit','livrare','retur_fizic','confirmare_primire_depozit','mutare_tronson',
                                   'taiere','montaj','demontaj','deseu','pierdut','inventar_ajustare','corectie','corectie_radacina','storno')),
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id) ON DELETE RESTRICT,
  document_tip text CHECK (document_tip IS NULL OR char_length(document_tip) <= 50),
  document_id text CHECK (document_id IS NULL OR char_length(document_id) <= 200),
  import_id text CHECK (import_id IS NULL OR char_length(import_id) <= 80),
  storno_de_eveniment_id bigint UNIQUE REFERENCES public.magazie_bucati_evenimente(id) ON DELETE RESTRICT,
  motiv text CHECK (motiv IS NULL OR char_length(motiv) BETWEEN 3 AND 1000),
  declarat_de uuid, aplicat_de uuid, aplicat_rol text NOT NULL DEFAULT session_user, ora_server timestamptz NOT NULL DEFAULT now(), ora_tableta timestamptz,
  dispozitiv_id text CHECK (dispozitiv_id IS NULL OR char_length(dispozitiv_id) <= 100), server_ver bigint NOT NULL,
  CHECK ((tip = 'storno') = (storno_de_eveniment_id IS NOT NULL)),
  CHECK (tip NOT IN ('storno','corectie','corectie_radacina','deseu','pierdut','gasit','inventar_ajustare') OR motiv IS NOT NULL));
CREATE TABLE public.magazie_bucati_miscari (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  eveniment_id bigint NOT NULL REFERENCES public.magazie_bucati_evenimente(id) ON DELETE RESTRICT,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id) ON DELETE RESTRICT,
  bucata_id bigint NOT NULL REFERENCES public.magazie_bucati(id) ON DELETE RESTRICT,
  rol text NOT NULL CHECK (rol IN ('nascut','consumat','mutat','montat','demontat','stare','corectat','anulat')),
  stare_inainte text, stare_dupa text, din_loc jsonb, in_loc jsonb, lungime_mm integer, inainte jsonb, dupa jsonb, server_ver bigint NOT NULL);
CREATE TABLE public.izo_avize_serii (depozit_id int PRIMARY KEY REFERENCES public.logistica_depozite(id), serie text NOT NULL UNIQUE,
  ultim_nr int NOT NULL CHECK (ultim_nr >= 0), activ boolean NOT NULL DEFAULT true, actualizat_la timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.izo_avize_iesire (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, serie text NOT NULL, numar int NOT NULL, continut jsonb NOT NULL, UNIQUE (serie, numar));
CREATE TABLE public.izo_rezervari (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, proiect_id bigint, tronson_id bigint NOT NULL, bucata_id bigint,
  activa boolean NOT NULL DEFAULT true, expira_dupa timestamptz);
CREATE TABLE public.izo_declaratii (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, bucata_id bigint, sursa_bucata_id bigint, stare text NOT NULL);
CREATE TABLE public.izo_bucati_declarate (uid uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucata_id bigint, parinte_bucata_id bigint, stare text NOT NULL DEFAULT 'declarata');
CREATE TABLE public.izo_suduri_capete (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, bucata_id bigint, activ boolean NOT NULL DEFAULT true);
-- funcțiile registrului (corpurile de producție, sau stub-uri unde se spune)
CREATE FUNCTION public.fn_izo_nivel(p_proiect bigint) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT coalesce((SELECT c.nivel_izo FROM public.izo_proiect_config c WHERE c.proiect_id = p_proiect), 'off') $f$;
CREATE FUNCTION public.fn_izo_pv_lipsa(p_radacini bigint[]) RETURNS bigint[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
 SELECT coalesce(array_agg(b.id ORDER BY b.id),'{}'::bigint[]) FROM public.magazie_bucati b
 WHERE b.id=ANY(p_radacini) AND b.aviz_intrare_id IS NOT NULL AND NOT EXISTS
 (SELECT 1 FROM public.izo_documente_intrare d WHERE d.id=b.aviz_intrare_id AND d.eveniment_pv_id IS NOT NULL) $f$;
CREATE FUNCTION public.fn_izo_garda_scriitor() RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$
  SELECT current_user = 'izo_registru_writer' AND coalesce(current_setting('izo.registru_tx', true), '') = txid_current()::text $f$;
-- stub-urile porților: verzi, în afară de cazul în care proba le cere roșii (test.porti_rosii)
CREATE FUNCTION public.fn_izo_porti_lipsa() RETURNS text[] LANGUAGE sql STABLE AS $f$
  SELECT CASE WHEN coalesce(current_setting('test.porti_rosii', true), '') = '1' THEN ARRAY['poarta stub rosie'] ELSE '{}'::text[] END $f$;
CREATE FUNCTION public.fn_izo_porti_definitii() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT md5((SELECT count(*) FROM pg_proc WHERE proname LIKE 'fn\_izo\_%')::text) $f$;
CREATE FUNCTION public.fn_izo_porti_e3_definitii() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'e3' $f$;
CREATE FUNCTION public.fn_izo_porti_e3b_definitii() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'e3b' $f$;
CREATE FUNCTION public.fn_izo_porti_e4_definitii() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'e4' $f$;
CREATE FUNCTION public.fn_izo_porti_e4b_definitii() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'e4b' $f$;
-- gărzile (forma E2a: rândurile registrului doar prin scriitor + marcaj; fapte doar-adaug), lock-ul partajat pe proiect
CREATE FUNCTION public.fn_izo_garda_bucati() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF ((TG_OP <> 'INSERT' AND OLD.tip_cod IS NOT NULL) OR (TG_OP <> 'DELETE' AND NEW.tip_cod IS NOT NULL)) AND public.fn_izo_garda_scriitor() IS NOT TRUE THEN
    RAISE EXCEPTION 'izo: bucățile registrului se scriu doar prin funcțiile registrului' USING ERRCODE = '42501';
  END IF;
  IF TG_OP <> 'DELETE' THEN PERFORM pg_advisory_xact_lock_shared(73010, NEW.proiect_id::integer); END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'izo: nu se sterg' USING ERRCODE = '42501'; END IF;
  IF NEW.tip_cod IS NOT NULL AND public.fn_izo_nivel(NEW.proiect_id) = 'off' THEN RAISE EXCEPTION 'izo: proiect off' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END $f$;
CREATE TRIGGER trg_magbuc_izo_garda BEFORE INSERT OR UPDATE OR DELETE ON public.magazie_bucati FOR EACH ROW EXECUTE FUNCTION public.fn_izo_garda_bucati();
CREATE FUNCTION public.fn_izo_garda_fapte() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $f$
BEGIN
  IF TG_OP IN ('DELETE','TRUNCATE','UPDATE') THEN RAISE EXCEPTION 'izo: % refuzat pe %', TG_OP, TG_TABLE_NAME USING ERRCODE = '42501'; END IF;
  IF public.fn_izo_garda_scriitor() IS NOT TRUE THEN RAISE EXCEPTION 'izo: % se scrie doar prin funcțiile registrului', TG_TABLE_NAME USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END $f$;
CREATE TRIGGER trg_izo_ev_garda BEFORE INSERT OR UPDATE OR DELETE ON public.magazie_bucati_evenimente FOR EACH ROW EXECUTE FUNCTION public.fn_izo_garda_fapte();
CREATE TRIGGER trg_izo_mis_garda BEFORE INSERT OR UPDATE OR DELETE ON public.magazie_bucati_miscari FOR EACH ROW EXECUTE FUNCTION public.fn_izo_garda_fapte();
-- drepturile și RLS-ul scriitorului (20261102a)
REVOKE ALL ON TABLE public.magazie_bucati, public.magazie_bucati_evenimente, public.magazie_bucati_miscari FROM anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.magazie_bucati TO izo_registru_writer;
GRANT SELECT, INSERT ON TABLE public.magazie_bucati_evenimente, public.magazie_bucati_miscari TO izo_registru_writer;
GRANT USAGE ON SEQUENCE public.izo_server_ver_seq, public.magazie_bucati_evenimente_id_seq, public.magazie_bucati_miscari_id_seq TO izo_registru_writer;
GRANT EXECUTE ON FUNCTION public.fn_izo_nivel(bigint), public.fn_izo_garda_scriitor() TO izo_registru_writer;
ALTER TABLE public.magazie_bucati ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.magazie_bucati_evenimente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.magazie_bucati_miscari ENABLE ROW LEVEL SECURITY;
CREATE POLICY magbuc_izo_writer_sel ON public.magazie_bucati FOR SELECT TO izo_registru_writer USING (provenienta = 'beneficiar');
CREATE POLICY magbuc_izo_writer_upd ON public.magazie_bucati FOR UPDATE TO izo_registru_writer
  USING (provenienta = 'beneficiar' AND public.fn_izo_nivel(proiect_id) <> 'off') WITH CHECK (provenienta = 'beneficiar' AND public.fn_izo_nivel(proiect_id) <> 'off');
CREATE POLICY izo_ev_writer_sel ON public.magazie_bucati_evenimente FOR SELECT TO izo_registru_writer USING (proiect_id IS NOT NULL);
CREATE POLICY izo_ev_writer_ins ON public.magazie_bucati_evenimente FOR INSERT TO izo_registru_writer WITH CHECK (public.fn_izo_nivel(proiect_id) <> 'off');
CREATE POLICY izo_mis_writer_sel ON public.magazie_bucati_miscari FOR SELECT TO izo_registru_writer USING (proiect_id IS NOT NULL);
CREATE POLICY izo_mis_writer_ins ON public.magazie_bucati_miscari FOR INSERT TO izo_registru_writer WITH CHECK (public.fn_izo_nivel(proiect_id) <> 'off');
`

// datele de probă: lucrarea A (3 bucăți în depozit) + lucrarea B (3 bucăți pe tronson); trigger-ele sărite DOAR la pregătire (replica)
const DATE = String.raw`
SET session_replication_role = replica;
INSERT INTO public.executie_proiecte VALUES (9001, 1), (9002, 2);
INSERT INTO public.executie_tronsoane VALUES (901, 9001), (902, 9001), (909, 9002);
INSERT INTO public.logistica_depozite VALUES (91, 1, true), (92, 1, true);
INSERT INTO public.izo_proiect_config VALUES (9001, 'stoc');
INSERT INTO public.izo_tronson_config VALUES (901, 9001, false);
INSERT INTO public.izo_avize_serii (depozit_id, serie, ultim_nr) VALUES (91, 'TSA', 7), (92, 'TSB', 0);
INSERT INTO public.executie_pachete_lansare VALUES (500, 9001, 901, 'aprobat'), (600, 9001, 901, 'draft');
INSERT INTO public.executie_tevi VALUES (5001, 500, 'teava', 'X-0002'), (6001, 600, 'teava', 'Y0001'), (6002, 600, 'curba', 'Y0002');
INSERT INTO public.magazie_bucati (id, proiect_id, tip_material_id, serie, sarja, greutate_kg, stare, locatie_tip, provenienta, atribute, tip_cod, radacina_id,
  lungime_mm, depozit_id, tronson_id, server_ver) VALUES
 (900001, 9001, 1, 'X0001', 'S1', 1000, 'receptionat', 'depozit', 'beneficiar', '{"sursa":{"rand":1}}', 'teava', 900001, 12000, 91, NULL, nextval('public.izo_server_ver_seq')),
 (900002, 9001, 1, 'X0002', 'S1', 1000, 'sosit', 'depozit', 'beneficiar', NULL, 'teava', 900002, 12010, 91, NULL, nextval('public.izo_server_ver_seq')),
 (900003, 9001, 2, 'C0001', 'S2', 50, 'receptionat', 'depozit', 'beneficiar', '{"depozit_origine_id":92}', 'curba', 900003, NULL, 92, NULL, nextval('public.izo_server_ver_seq')),
 (900011, 9001, 1, 'Y0001', 'S3', 1000, 'pe_tronson', 'tronson', 'beneficiar', '{"aviz_iesire":{"nr":"TSA 0003","data":"2025-12-01","serie":"Y0001"},"depozit_origine_id":91}', 'teava', 900011, 12000, NULL, 902, nextval('public.izo_server_ver_seq')),
 (900012, 9001, 1, 'Y0002', 'S3', 1000, 'pe_tronson', 'tronson', 'beneficiar', '{"aviz_iesire":{"nr":"TSA 0002","data":null,"serie":"Y0002"}}', 'teava', 900012, 12000, NULL, 902, nextval('public.izo_server_ver_seq')),
 (900013, 9001, 1, 'Y0003', 'S3', 1000, 'pe_tronson', 'tronson', 'beneficiar', '{"aviz_iesire":{"nr":"TSA 0006","data":"2025-12-03"}}', 'teava', 900013, 12000, NULL, 901, nextval('public.izo_server_ver_seq')),
 (900099, 9001, 1, 'Z0099', 'S9', 1000, 'pe_tronson', 'tronson', 'beneficiar', '{"aviz_iesire":{"nr":"TSA 0001"}}', 'teava', 900099, 12000, NULL, 901, nextval('public.izo_server_ver_seq'));
SET session_replication_role = origin;
`

async function nou() {
  const db = new PGlite()
  await db.exec(SCHELET)
  await db.exec(DATE)
  await db.exec('SET transaction_timeout = 15000')
  return db
}
// forma runnerului: marcajul + plafonul legate de txid, tabela temporară a amprentei globale ținută de tranzacție
async function livreaza(db, text, nume, { garda = true } = {}) {
  await db.exec('BEGIN')
  try {
    if (garda) {
      await db.exec(`SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true), set_config('gazpet.plafon_tranzactie', '15000:' || txid_current(), true);
        CREATE TEMP TABLE ag_ina_0123456789abcdef (x int) ON COMMIT DROP;`)
    }
    await db.exec(text)
    await db.exec('COMMIT')
    return null
  } catch (e) { await db.exec('ROLLBACK'); return e }
}
const val = async (db, sql, p = []) => (await db.query(sql, p)).rows
const unu = async (db, sql, p = []) => Object.values((await db.query(sql, p)).rows[0] ?? {})[0]
// o tranzacție care trebuie să pice: întoarce eroarea (și lasă baza neschimbată prin ROLLBACK)
async function pica(db, sql) {
  await db.exec('BEGIN')
  try { await db.exec(sql); await db.exec('ROLLBACK'); return null } catch (e) { await db.exec('ROLLBACK'); return e }
}
const amprenta = (db) => unu(db, `SELECT md5(concat_ws('#', (SELECT string_agg(to_jsonb(b)::text, ',' ORDER BY b.id) FROM public.magazie_bucati b),
  (SELECT count(*) FROM public.magazie_bucati_evenimente), (SELECT string_agg(to_jsonb(s)::text, ',' ORDER BY s.depozit_id) FROM public.izo_avize_serii s),
  (SELECT string_agg(to_jsonb(l)::text, ',' ORDER BY l.id) FROM public.izo_avize_istorice_loturi l)))`)
const lotA = genereazaLotA(F.loturi[0].csv, F.loturi[0].cfg).lot, shaA = sha(canonic(lotA))
const lotB = genereazaLotB(F.loturi[1].csv, F.loturi[1].cfg).lot, shaB = sha(canonic(lotB))

// ─── 1. migrarea ───
{
  const db = await nou()
  ok(await unu(db, 'SELECT current_setting(\'server_version_num\')::int >= 170000'), 'PGlite = PostgreSQL ≥ 17')
  const e0 = await livreaza(db, MIG, '20270229f_izometrie_avize_istorice', { garda: false })
  ok(e0 && /garda start invalida/.test(e0.message), 'fără marcajul runnerului: refuz (garda start)')
  const e0b = await (async () => { await db.exec("SELECT set_config('test.porti_rosii', '1', false)"); const e = await livreaza(db, MIG, '20270229f_izometrie_avize_istorice'); await db.exec("SELECT set_config('test.porti_rosii', '', false)"); return e })()
  ok(e0b && /porti invalide inainte/.test(e0b.message), 'porțile roșii înainte: refuz (PRE), nimic creat')
  ok(await unu(db, "SELECT to_regclass('public.izo_avize_istorice_loturi') IS NULL"), '… și staging-ul nu există')
  const e1 = await livreaza(db, MIG, '20270229f_izometrie_avize_istorice')
  ok(e1 === null, 'migrarea se aplică în forma runnerului' + (e1 ? ': ' + e1.message : ''))
  ok(await unu(db, "SELECT count(*)::int FROM pg_proc WHERE proname LIKE 'fn\\_izo\\_avize\\_istorice\\_%'") === 10, '10 funcții')
  ok(await unu(db, "SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE proname = 'fn_izo_avize_istorice_scrie'") === 'izo_registru_writer', 'scrie: owner izo_registru_writer')
  ok(await unu(db, "SELECT proacl::text FROM pg_proc WHERE proname = 'fn_izo_avize_istorice_scrie'") === '{izo_registru_writer=X/izo_registru_writer,postgres=X/izo_registru_writer}', 'scrie: EXECUTE doar owner + postgres')
  ok(await unu(db, "SELECT bool_and(proacl::text = '{postgres=X/postgres}') FROM pg_proc WHERE proname LIKE 'fn\\_izo\\_avize\\_istorice\\_%' AND proname NOT IN ('fn_izo_avize_istorice_scrie', 'fn_izo_avize_istorice_tinta')"), 'celelalte 8: EXECUTE doar postgres (drepturile implicite Supabase retrase)')
  ok(await unu(db, "SELECT proacl::text FROM pg_proc WHERE proname = 'fn_izo_avize_istorice_tinta'") === '{postgres=X/postgres,izo_registru_writer=X/postgres}', 'tinta: EXECUTE postgres + scriitorul')
  ok(await unu(db, "SELECT bool_and(relacl::text ~ '^\\{postgres=[a-zA-Z]+/postgres\\}$' AND relrowsecurity) FROM pg_class WHERE relname LIKE 'izo\\_avize\\_istorice\\_%' AND relkind = 'r'"), 'staging: RLS activ, drepturi doar postgres')
  ok(!(await unu(db, "SELECT has_schema_privilege('izo_registru_writer', 'public', 'CREATE')")), 'CREATE pe schemă retras scriitorului')
  ok(await unu(db, "SELECT obj_description('public.fn_izo_porti_definitii()'::regprocedure, 'pg_proc') = 'porti=' || public.fn_izo_porti_definitii()"), 'ștampila E2a recalculată după schimbări')
  const e2 = await livreaza(db, MIG, '20270229f_izometrie_avize_istorice')
  ok(e2 && /obiectele exista deja/.test(e2.message), 'a doua aplicare: refuz (obiectele există)')
  // API: niciun drept
  for (const rol of ['anon', 'authenticated', 'service_role']) {
    const e = await pica(db, `SET LOCAL ROLE ${rol}; SELECT public.fn_izo_avize_istorice_aplica('${lotA.id}', '${shaA}')`)
    ok(e && e.code === '42501', `${rol}: EXECUTE refuzat pe aplica`)
    const e2r = await pica(db, `SET LOCAL ROLE ${rol}; SELECT count(*) FROM public.izo_avize_istorice_randuri`)
    ok(e2r && e2r.code === '42501', `${rol}: staging necitibil`)
  }

  // ─── 2. încărcarea: sha256 calculat de bază = cel din JS (paritate SQL / JS pe fixtura scrisă de mână) ───
  ok(shaA === sha(F.loturi[0].canonic.join('\n')), 'JS: sha256 lotului A = sha256 fixturii')
  const eRau = await pica(db, sqlIncarcare(lotA, '0'.repeat(64)).replace(/^BEGIN;\n/, '').replace(/COMMIT;\n$/, ''))
  ok(eRau && /sha256 diferit/.test(eRau.message), 'încărcarea cu alt sha256: refuzată de bază' + (eRau ? '' : ' (nu a refuzat)') + (eRau && !/sha256 diferit/.test(eRau.message) ? ': ' + eRau.message : ''))
  ok(await unu(db, 'SELECT count(*)::int FROM public.izo_avize_istorice_loturi') === 0, '… nimic încărcat')
  await db.exec(sqlIncarcare(lotA, shaA))
  ok(await unu(db, `SELECT public.fn_izo_avize_istorice_canonic('${lotA.id}')`) === F.loturi[0].canonic.join('\n'), 'SQL: forma canonică = fixtura (octet cu octet)')
  await db.exec(sqlIncarcare(lotB, shaB))
  ok(await unu(db, `SELECT public.fn_izo_avize_istorice_canonic('${lotB.id}')`) === F.loturi[1].canonic.join('\n'), 'SQL: forma canonică B = fixtura')

  // ─── 3. previzualizarea ───
  const pv = await unu(db, `SELECT public.fn_izo_avize_istorice_previzualizare('${lotA.id}')`)
  ok(pv.sha256_calculat === shaA && pv.abateri.length === 0 && pv.randuri === 3, 'previzualizare A: sha corect, 0 abateri, 3 rânduri')
  ok(JSON.stringify(pv.contoare.map((c) => [c.serie, c.live, c.dupa])) === '[["TSA",7,8],["TSB",0,1]]', 'previzualizare A: contoarele live 7 / 0 → 8 / 1')
  const pvB = await unu(db, `SELECT public.fn_izo_avize_istorice_previzualizare('${lotB.id}')`)
  ok(pvB.abateri.length === 0, 'previzualizare B: 0 abateri' + JSON.stringify(pvB.abateri))

  // ─── 4. mutanți: câte o abatere, aplicarea refuză cu motivul ei, nimic schimbat ───
  const MUT = (sqlStricare) => `SET LOCAL session_replication_role = replica; ${sqlStricare}; SET LOCAL session_replication_role = origin;`
  const mutA = [
    ['stare', "UPDATE magazie_bucati SET stare = 'sosit' WHERE id = 900001"],
    ['depozit', "UPDATE magazie_bucati SET depozit_id = 92 WHERE id = 900001"],
    ['contor_schimbat:TSA', "UPDATE izo_avize_serii SET ultim_nr = 8 WHERE serie = 'TSA'"],
    ['numar_emis_erp:TSB', "INSERT INTO izo_avize_iesire (serie, numar, continut) VALUES ('TSB', 1, '[]')"],
    ['legata_in_fisa', 'UPDATE magazie_bucati SET executie_teava_id = 1 WHERE id = 900001'],
    ['descendenti', "INSERT INTO magazie_bucati (id, proiect_id, serie, stare, provenienta, parinte_id) VALUES (900050, 9001, 'X0001', 'sosit', 'gazpet', 900001)"],
    ['sudura', 'INSERT INTO izo_suduri_capete (bucata_id) VALUES (900002)'],
    ['declaratie', "INSERT INTO izo_declaratii (bucata_id, stare) VALUES (900002, 'trimisa')"],
    ['declaratie', "INSERT INTO izo_bucati_declarate (parinte_bucata_id) VALUES (900003)"],
    ['rezervata', 'INSERT INTO izo_rezervari (proiect_id, tronson_id, bucata_id) VALUES (9001, 902, 900001)'],
    ['aviz_erp', `INSERT INTO izo_avize_iesire (serie, numar, continut) VALUES ('TSA', 3, '[{"bucata_id":900002}]')`],
    ['aviz_folosit', `UPDATE magazie_bucati SET atribute = '{"aviz_iesire":{"nr":"TSA 0008"}}' WHERE id = 900099`],
    ['pachete', "INSERT INTO executie_tevi VALUES (5002, 600, 'teava', 'x 0001')"],
    ['pachet_alt_tronson', "UPDATE executie_pachete_lansare SET tronson_id = 902 WHERE id = 500"],
    ['fara_pv', "INSERT INTO izo_documente_intrare VALUES (77, NULL); UPDATE magazie_bucati SET aviz_intrare_id = 77 WHERE id = 900001"],
    ['instantaneu_incomplet', 'UPDATE magazie_bucati SET greutate_kg = NULL WHERE id = 900003'],
    ['depozit_invalid', 'UPDATE logistica_depozite SET activ = false WHERE id = 92'],
    ['proiect_nivel', "UPDATE izo_proiect_config SET nivel_izo = 'off' WHERE proiect_id = 9001"],
    ['tronson_nou', 'UPDATE executie_tronsoane SET proiect_id = 9002 WHERE id = 902'],
    ['serie_depozit', "INSERT INTO logistica_depozite VALUES (93, 1, true); UPDATE izo_avize_serii SET depozit_id = 93 WHERE serie = 'TSA'"],
    ['aviz', `UPDATE magazie_bucati SET atribute = '{"aviz_iesire":null}' WHERE id = 900002`],
    ['tip', "UPDATE magazie_bucati SET provenienta = 'gazpet' WHERE id = 900002"],
  ]
  // abaterile EXACTE produse de un mutant (nu doar „refuză”): fiecare mutant e prins de abaterea lui, fără să fie mascat de alta
  const abateriDupa = async (s, lot) => {
    await db.exec('BEGIN')
    try {
      await db.exec(MUT(s))
      return (await val(db, `SELECT DISTINCT o_abatere FROM public.fn_izo_avize_istorice_abateri('${lot}') ORDER BY 1`)).map((x) => x.o_abatere).join(',')
    } finally { await db.exec('ROLLBACK') }
  }
  const ASTEPTAT = { 'numar_emis_erp:TSB': 'aviz_folosit,numar_emis_erp:TSB',
    pachet_alt_tronson: 'pachet_alt_tronson,pachete', serie_depozit: 'serie:TSA,serie_depozit', pachet_aprobat: 'pachet_aprobat,pachete' }
  const a0 = await amprenta(db)
  for (const [cod, s] of mutA) {
    const e = await pica(db, MUT(s) + ` SELECT public.fn_izo_avize_istorice_aplica('${lotA.id}', '${shaA}')`)
    ok(e && e.message.includes(cod), `A refuză „${cod}”` + (e ? '' : ' (nu a refuzat!)') + (e && !e.message.includes(cod) ? ': ' + e.message : ''))
    const ab = await abateriDupa(s, lotA.id)
    ok(ab === (ASTEPTAT[cod] ?? cod), `   … abaterile exacte: ${ab}`)
  }
  ok(await amprenta(db) === a0, 'după toți mutanții A: registrul, contoarele și staging-ul neschimbate')
  const mutB = [
    ['pachet_aprobat', "UPDATE executie_pachete_lansare SET status = 'aprobat' WHERE id = 600"],
    ['aviz_peste_contor', "UPDATE izo_avize_serii SET ultim_nr = 4 WHERE serie = 'TSA'"],
    ['rezervata', 'INSERT INTO izo_rezervari (proiect_id, tronson_id, bucata_id) VALUES (9001, 901, 900011)'],
    ['aviz', `UPDATE magazie_bucati SET atribute = jsonb_set(atribute, '{aviz_iesire,nr}', '"TSA 0009"') WHERE id = 900012`],
    ['tronson', 'UPDATE magazie_bucati SET tronson_id = 901 WHERE id = 900012'],
    ['stare', "UPDATE magazie_bucati SET stare = 'montata' WHERE id = 900013"],
  ]
  for (const [cod, s] of mutB) {
    const e = await pica(db, MUT(s) + ` SELECT public.fn_izo_avize_istorice_aplica('${lotB.id}', '${shaB}')`)
    ok(e && e.message.includes(cod), `B refuză „${cod}”` + (e && !e.message.includes(cod) ? ': ' + e.message : ''))
    const ab = await abateriDupa(s, lotB.id)
    ok(ab === (ASTEPTAT[cod] ?? cod), `   … abaterile exacte: ${ab}`)
  }
  ok(await amprenta(db) === a0, 'după toți mutanții B: neschimbat')
  // loturi pe care generatorul nu le-ar produce (plasa din bază, la nivel de lot): încărcate cu sha-ul lor, abaterile exacte
  let k = 0
  for (const [nume, modif, asteptat] of [
    ['gol în numere', (l) => { l.randuri[2].aviz_numar = 2 }, 'numere_neconsecutive:TSB'],
    ['un aviz pe două date', (l) => { l.randuri[1].aviz_data = '2026-01-07' }, 'aviz_incoerent'],
    ['un aviz pe două tronsoane', (l) => { l.randuri[1].tronson_nou = '902' }, 'aviz_incoerent,pachet_alt_tronson'],
    ['data în viitor', (l) => { l.randuri[2].aviz_data = '2099-01-01' }, 'data_viitoare'],
    ['serie fără contor', (l) => { l.contoare = l.contoare.filter((c) => c.serie === 'TSA') }, 'contoare_serii'],
    ['lot gol', (l) => { l.randuri = []; l.contoare = [] }, 'lot_gol'],
    ['contor declarat altul', (l) => { l.contoare.find((c) => c.serie === 'TSA').ultim_nr_asteptat = 6 }, 'contor_schimbat:TSA,numere_neconsecutive:TSA'],
  ]) {
    const l = structuredClone(lotA); l.id = `11111111-2222-4333-8444-00000000000${++k}`; modif(l)
    const s = sha(canonic(l))
    await db.exec(sqlIncarcare(l, s))
    ok(await unu(db, `SELECT public.fn_izo_avize_istorice_canonic('${l.id}')`) === canonic(l), `lot „${nume}”: forma canonică SQL = JS`)
    const ab = (await val(db, `SELECT DISTINCT o_abatere FROM public.fn_izo_avize_istorice_abateri('${l.id}') ORDER BY 1`)).map((x) => x.o_abatere).join(',')
    ok(ab === asteptat, `lot „${nume}”: abaterile exacte ${ab}`)
    const e = await pica(db, `SELECT public.fn_izo_avize_istorice_aplica('${l.id}', '${s}')`)
    ok(e && /abateri/.test(e.message), `lot „${nume}”: aplicarea refuză`)
  }
  // un rând de tip B într-un lot A: CHECK-urile tabelului îl lasă (stare pe tronson), abaterile îl prind
  {
    const l = structuredClone(lotA); l.id = '11111111-2222-4333-8444-000000000099'
    l.randuri.push({ ordine: 4, bucata_id: '900011', tip_cod: 'teava', serie: 'Y0001', stare_asteptata: 'pe_tronson', depozit_asteptat: null, tronson_asteptat: '902',
      aviz_asteptat: 'TSA 0003', pachete_asteptate: '600:901:draft', tronson_nou: '901', aviz_serie: 'TSA', aviz_numar: 3, aviz_data: '2026-01-02', schimba: 'tronson', motiv: 'rand B' })
    const s = sha(canonic(l))
    await db.exec(sqlIncarcare(l, s))
    const ab = (await val(db, `SELECT DISTINCT o_abatere FROM public.fn_izo_avize_istorice_abateri('${l.id}') ORDER BY 1`)).map((x) => x.o_abatere)
    ok(ab.includes('rand_alt_tip'), `rând B în lot A: rand_alt_tip (${ab.join(',')})`)
  }
  // CHECK-urile staging-ului: forma câmpurilor (separatorul, eticheta, „schimba” care minte)
  for (const [nume, sql] of [
    ['motiv cu „|”', `INSERT INTO izo_avize_istorice_loturi (id, tip, proiect_id, sha256, motiv) VALUES (gen_random_uuid(), 'A', 9001, repeat('a', 64), 'a|b')`],
    ['motiv cu LF', `INSERT INTO izo_avize_istorice_loturi (id, tip, proiect_id, sha256, motiv) VALUES (gen_random_uuid(), 'A', 9001, repeat('a', 64), 'ab' || chr(10) || 'c')`],
    ['B fără schimbare reală', `INSERT INTO izo_avize_istorice_randuri VALUES ('${lotB.id}', 99, 900099, 'teava', 'Z', 'pe_tronson', NULL, 901, 'TSA 0001', '-', 901, 'TSA', 1, '2026-01-01', 'aviz', 'abc')`],
    ['B „tronson” cu eticheta schimbată', `INSERT INTO izo_avize_istorice_randuri VALUES ('${lotB.id}', 99, 900099, 'teava', 'Z', 'pe_tronson', NULL, 901, 'TSA 0001', '-', 902, 'TSA', 2, '2026-01-01', 'tronson', 'abc')`],
    ['A cu etichetă așteptată', `INSERT INTO izo_avize_istorice_randuri VALUES ('${lotA.id}', 99, 900099, 'teava', 'Z', 'sosit', 91, NULL, 'TSA 0001', '-', 901, 'TSA', 9, '2026-01-01', 'iesire', 'abc')`],
    ['pachete în altă formă', `INSERT INTO izo_avize_istorice_randuri VALUES ('${lotA.id}', 99, 900099, 'teava', 'Z', 'sosit', 91, NULL, NULL, '500/tr901/draft', 901, 'TSA', 9, '2026-01-01', 'iesire', 'abc')`],
  ]) {
    const e = await pica(db, sql)
    ok(e && e.code === '23514', `CHECK staging: ${nume}`)
  }
  // lot / sha / porți / context
  let e = await pica(db, `SELECT public.fn_izo_avize_istorice_aplica('${lotA.id}', '${shaB}')`)
  ok(e && /sha_diferit/.test(e.message), 'sha256 primit ≠ al lotului: refuz')
  e = await pica(db, `UPDATE izo_avize_istorice_randuri SET motiv = 'alt motiv' WHERE lot_id = '${lotA.id}' AND ordine = 1; SELECT public.fn_izo_avize_istorice_aplica('${lotA.id}', '${shaA}')`)
  ok(e && /sha_diferit/.test(e.message), 'staging schimbat după încărcare: refuz (sha recalculat)')
  e = await pica(db, `SELECT set_config('test.porti_rosii', '1', true); SELECT public.fn_izo_avize_istorice_aplica('${lotA.id}', '${shaA}')`)
  ok(e && /porti/.test(e.message), 'porțile roșii: refuz')
  e = await pica(db, `SELECT set_config('izo.registru_tx', 'x', true); SELECT public.fn_izo_avize_istorice_aplica('${lotA.id}', '${shaA}')`)
  ok(e && /context_ocupat/.test(e.message), 'context de scriitor deja pus: refuz')
  e = await pica(db, `SELECT pg_advisory_xact_lock(73010, 9001); SELECT public.fn_izo_avize_istorice_aplica('${lotA.id}', '${shaA}')`)
  ok(e === null, '(lock-ul proiectului ținut de ACEEAȘI tranzacție nu blochează)')
  e = await pica(db, `SET LOCAL TRANSACTION ISOLATION LEVEL REPEATABLE READ; SELECT public.fn_izo_avize_istorice_aplica('${lotA.id}', '${shaA}')`)
  ok(e && /READ COMMITTED/.test(e.message), 'REPEATABLE READ: refuz')
  // scrie direct (Jakarinos r1 P1-2): fără JSON liber; ținta doar din lotul verificat, doar în contextul aplicării (marcaj + lock-ul proiectului)
  const ctx = (lot, op) => `SELECT set_config('izo.avize_istorice_ctx', txid_current()::text || '|${lot}|${op}', true);`
  e = await pica(db, `SELECT public.fn_izo_avize_istorice_scrie('${lotB.id}', 900011, 'aplica')`)
  ok(e && /context_lipsa/.test(e.message) && e.code === '42501', 'scrie direct, fără contextul aplicării: refuz')
  e = await pica(db, `${ctx(lotB.id, 'aplica')} SELECT public.fn_izo_avize_istorice_scrie('${lotB.id}', 900011, 'aplica')`)
  ok(e && /lock-ul proiectului/.test(e.message), 'scrie cu marcajul falsificat, fără lock-ul proiectului: refuz')
  e = await pica(db, `${ctx(lotB.id, 'aplica')} SELECT pg_advisory_xact_lock(73010, 9001); SELECT public.fn_izo_avize_istorice_scrie('${lotB.id}', 900001, 'aplica')`)
  ok(e && /bucata_in_afara_lotului/.test(e.message), 'scrie: bucată din afara lotului = refuz')
  e = await pica(db, `${ctx(lotB.id, 'aplica')} SELECT pg_advisory_xact_lock(73010, 9001); ${MUT("UPDATE executie_pachete_lansare SET status = 'aprobat' WHERE id = 600")}
       SELECT public.fn_izo_avize_istorice_scrie('${lotB.id}', 900011, 'aplica')`)
  ok(e && /abateri: pachet_aprobat, pachete/.test(e.message), 'scrie: bucata din pachet aprobat = refuzată și pe calea directă (abaterile ei)')
  e = await pica(db, `${ctx(lotB.id, 'revino')} SELECT pg_advisory_xact_lock(73010, 9001); SELECT public.fn_izo_avize_istorice_scrie('${lotB.id}', 900011, 'revino')`)
  ok(e && /lot_incarcat/.test(e.message), 'scrie revino pe un lot neaplicat = refuz')
  e = await pica(db, `${ctx(lotB.id, 'sterge')} SELECT public.fn_izo_avize_istorice_scrie('${lotB.id}', 900011, 'sterge')`)
  ok(e && /parametri_invalizi/.test(e.message), 'scrie: operație necunoscută = refuz')
  // lock-urile ținute de aplicare (Jakarinos r1 P1-1): fiecare tabel direct în modul final, fără upgrade ulterior
  await db.exec('BEGIN')
  await db.exec(`SELECT public.fn_izo_avize_istorice_aplica('${lotA.id}', '${shaA}')`)
  const lk = (await val(db, `SELECT c.relname || ':' || string_agg(l.mode, '+' ORDER BY l.mode) AS m FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
      WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation' AND c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace GROUP BY c.relname ORDER BY c.relname`)).map((x) => x.m)
  await db.exec('ROLLBACK')
  const are = (rel, mod) => lk.some((m) => m.startsWith(rel + ':') && m.split(':')[1].split('+').includes(mod))
  ok(are('magazie_bucati', 'ShareRowExclusiveLock') && are('izo_avize_serii', 'ShareRowExclusiveLock'), 'aplica: magazie_bucati / izo_avize_serii în SHARE ROW EXCLUSIVE')
  ok(are('magazie_bucati_evenimente', 'RowExclusiveLock') && are('magazie_bucati_miscari', 'RowExclusiveLock'), 'aplica: evenimente / mișcări în ROW EXCLUSIVE')
  ok(['izo_rezervari', 'izo_declaratii', 'izo_bucati_declarate', 'izo_suduri_capete', 'izo_avize_iesire', 'executie_pachete_lansare', 'executie_tevi'].every((r) => are(r, 'ShareLock')),
     'aplica: mulțimile citite în SHARE')
  ok(['executie_proiecte', 'executie_tronsoane', 'logistica_depozite', 'izo_proiect_config', 'izo_documente_intrare'].every((r) => are(r, 'RowShareLock')),
     'aplica: tabelele referite în ROW SHARE: ' + lk.join(' '))
  ok(!lk.some((m) => m.startsWith('izo_tronson_config:')), 'aplica: izo_tronson_config nici atins (niciun lock)')
  e = await pica(db, `UPDATE magazie_bucati SET stare = 'sosit' WHERE id = 900011`)
  ok(e && e.code === '42501', 'garda registrului: UPDATE direct refuzat (schelet)')

  // ─── 5. aplicarea A ───
  const inainte = await val(db, "SELECT id, stare, locatie_tip, depozit_id, tronson_id, atribute FROM magazie_bucati WHERE id IN (900001, 900002, 900003) ORDER BY id")
  const cfg0 = await unu(db, 'SELECT md5(string_agg(to_jsonb(c)::text, \',\')) FROM izo_tronson_config c')
  const r = await unu(db, `SELECT public.fn_izo_avize_istorice_aplica('${lotA.id}', '${shaA}')`)
  ok(r.bucati === 3 && r.duplicat === false && r.contoare.length === 2, 'aplicarea A: 3 bucăți')
  const dupa = await val(db, "SELECT id, stare, locatie_tip, depozit_id, tronson_id, atribute FROM magazie_bucati WHERE id IN (900001, 900002, 900003) ORDER BY id")
  ok(dupa.every((b) => b.stare === 'pe_tronson' && b.locatie_tip === 'tronson' && b.depozit_id === null), 'A: toate pe tronson, fără depozit')
  ok(dupa.map((b) => `${b.tronson_id}|${b.atribute.aviz_iesire.nr}|${b.atribute.aviz_iesire.data}|${b.atribute.depozit_origine_id}`).join(',')
     === '901|TSA 0008|2026-01-05|91,901|TSA 0008|2026-01-05|91,902|TSB 0001|2026-01-06|92', 'A: tronsonul, eticheta {nr, data} de pe hârtie, depozitul de origine')
  ok(dupa[0].atribute.sursa.rand === 1, 'A: celelalte atribute păstrate')
  ok(await unu(db, "SELECT string_agg(serie || '=' || ultim_nr, ',' ORDER BY serie) FROM izo_avize_serii") === 'TSA=8,TSB=1', 'A: contoarele la numărul cel mai mare importat')
  ok(await unu(db, `SELECT count(*)::int FROM magazie_bucati_evenimente WHERE document_tip = 'izo_aviz_istoric' AND document_id = '${lotA.id}' AND tip = 'livrare' AND aplicat_rol = 'izo_registru_writer'`) === 3, 'A: un eveniment „livrare” pe bucată')
  ok(await unu(db, `SELECT count(*)::int FROM magazie_bucati_miscari m JOIN magazie_bucati_evenimente e ON e.id = m.eveniment_id
     WHERE e.document_id = '${lotA.id}' AND m.rol = 'mutat' AND m.inainte ->> 'stare' IN ('receptionat','sosit') AND m.dupa ->> 'stare' = 'pe_tronson'`) === 3, 'A: o mișcare pe bucată, cu imaginile înainte / după')
  ok(await unu(db, `SELECT (ora_tableta AT TIME ZONE 'Europe/Bucharest')::date::text FROM magazie_bucati_evenimente WHERE document_id = '${lotA.id}' ORDER BY id LIMIT 1`) === '2026-01-05', 'A: data de pe hârtie în ora_tableta (miezul nopții la București)')
  ok(await unu(db, 'SELECT md5(string_agg(to_jsonb(c)::text, \',\')) FROM izo_tronson_config c') === cfg0, 'A: izo_tronson_config neatins (fără flux_montaj)')
  ok(await unu(db, "SELECT coalesce(current_setting('izo.registru_tx', true), '')") === '', 'marcajul scriitorului nu rămâne în sesiune')
  const r2 = await unu(db, `SELECT public.fn_izo_avize_istorice_aplica('${lotA.id}', '${shaA}')`)
  ok(r2.duplicat === true && r2.bucati === 3, 'a doua aplicare = rezultatul anterior (idempotent), fără scrieri')
  ok(await unu(db, `SELECT count(*)::int FROM magazie_bucati_evenimente WHERE document_id = '${lotA.id}'`) === 3, '… tot 3 evenimente')

  // ─── 6. aplicarea B ───
  const rB = await unu(db, `SELECT public.fn_izo_avize_istorice_aplica('${lotB.id}', '${shaB}')`)
  ok(rB.bucati === 3 && rB.contoare.length === 0, 'aplicarea B: 3 bucăți, contoarele neatinse')
  const b = await val(db, 'SELECT id, tronson_id, atribute FROM magazie_bucati WHERE id IN (900011, 900012, 900013) ORDER BY id')
  ok(b.map((x) => `${x.tronson_id}|${x.atribute.aviz_iesire.nr}`).join(',') === '901|TSA 0003,901|TSA 0004,901|TSA 0005', 'B: tronsonul și / sau eticheta, rând cu rând')
  ok(b[0].atribute.aviz_iesire.data === '2025-12-01' && b[1].atribute.aviz_iesire.data === '2026-01-03' && b[1].atribute.aviz_iesire.serie === 'Y0002', 'B: data schimbată doar unde se schimbă numărul; celelalte chei păstrate')
  ok(await unu(db, "SELECT string_agg(serie || '=' || ultim_nr, ',' ORDER BY serie) FROM izo_avize_serii") === 'TSA=8,TSB=1', 'B: contoarele neschimbate')
  ok(Object.keys(rB.legaturi).length === 3, 'B: legăturile fiecărei bucăți ținute minte la import')
  // Jakarinos r1 P1-3: o legătură făcută DUPĂ import (fără urmă în rândul bucății) oprește revenirea
  for (const [nume, s] of [
    ['rezervare nouă', 'INSERT INTO izo_rezervari (proiect_id, tronson_id, bucata_id) VALUES (9001, 901, 900011)'],
    ['declarație nouă', "INSERT INTO izo_declaratii (bucata_id, stare) VALUES (900012, 'ciorna')"],
    ['sudură nouă', 'INSERT INTO izo_suduri_capete (bucata_id) VALUES (900013)'],
    ['pachet nou', "INSERT INTO executie_tevi VALUES (6003, 600, 'teava', 'Y0003')"],
    ['pachet schimbat', "UPDATE executie_pachete_lansare SET status = 'aprobat' WHERE id = 600"],
    // Jakarinos r2 P1: același pachet / status / serie, doar conținutul rândului din fișă sau antetul pachetului schimbat
    ['rândul din fișă modificat', 'UPDATE executie_tevi SET lungime_m = 12.5 WHERE id = 6001'],
    ['antetul pachetului modificat', "UPDATE executie_pachete_lansare SET observatii = 'modificat dupa import' WHERE id = 600"],
  ]) {
    const e = await pica(db, MUT(s) + ` SELECT public.fn_izo_avize_istorice_revino('${lotB.id}', '${shaB}', 'proba revenire B')`)
    ok(e && /legaturi_schimbate_dupa_import/.test(e.message), `revenirea B refuză după „${nume}”` + (e && !/legaturi/.test(e.message) ? ': ' + e.message : ''))
  }

  // ─── 7. revenirea datelor A ───
  e = await pica(db, `SELECT public.fn_izo_avize_istorice_revino('${lotA.id}', '${shaA}', 'ab')`)
  ok(e && /parametri_invalizi/.test(e.message), 'revenire: motivul obligatoriu')
  e = await pica(db, MUT("UPDATE magazie_bucati SET greutate_kg = 999 WHERE id = 900002") + ` SELECT public.fn_izo_avize_istorice_revino('${lotA.id}', '${shaA}', 'proba revenire')`)
  ok(e && /schimbata_dupa_import/.test(e.message), 'revenire: bucată schimbată după import = refuz')
  const rv = await unu(db, `SELECT public.fn_izo_avize_istorice_revino('${lotA.id}', '${shaA}', 'proba revenire')`)
  ok(rv.bucati === 3 && rv.duplicat === false, 'revenirea A: 3 storno-uri')
  const rev = await val(db, "SELECT id, stare, locatie_tip, depozit_id, tronson_id, atribute FROM magazie_bucati WHERE id IN (900001, 900002, 900003) ORDER BY id")
  ok(JSON.stringify(rev) === JSON.stringify(inainte), 'revenirea A: exact valorile de dinainte (stare, loc, depozit, tronson, atribute)')
  ok(await unu(db, `SELECT count(*)::int FROM magazie_bucati_evenimente e WHERE e.document_id = '${lotA.id}' AND e.tip = 'storno'
     AND e.storno_de_eveniment_id IN (SELECT id FROM magazie_bucati_evenimente WHERE document_id = '${lotA.id}' AND tip = 'livrare')`) === 3, 'revenirea A: storno legat de fiecare eveniment')
  ok(await unu(db, "SELECT string_agg(serie || '=' || ultim_nr, ',' ORDER BY serie) FROM izo_avize_serii") === 'TSA=8,TSB=1', 'revenirea A: contoarele NU coboară')
  const rv2 = await unu(db, `SELECT public.fn_izo_avize_istorice_revino('${lotA.id}', '${shaA}', 'proba revenire')`)
  ok(rv2.duplicat === true, 'a doua revenire = rezultatul anterior')
  e = await pica(db, `SELECT public.fn_izo_avize_istorice_aplica('${lotA.id}', '${shaA}')`)
  ok(e && /lot_revenit/.test(e.message), 'lotul revenit nu se reaplică (lot nou)')
  e = await pica(db, `SELECT public.fn_izo_avize_istorice_revino('${lotA.id}', '${shaA}', 'alt motiv')`)
  ok(e && /alt_motiv/.test(e.message), 'revenirea repetată cu alt motiv = refuz')

  // ─── 8. revenirea codului: refuzată cât există loturi / evenimente ───
  e = await livreaza(db, REV, '20270229f_izometrie_avize_istorice_ROLLBACK')
  ok(e && /revenire refuzata/.test(e.message), 'revenirea codului refuză cu date (loturi + evenimente)')
  ok(await unu(db, "SELECT count(*)::int FROM pg_proc WHERE proname LIKE 'fn\\_izo\\_avize\\_istorice\\_%'") === 10, '… funcțiile rămân')
}

// ─── 9. aplicare → revenire → reaplicare (fără date) ───
{
  const db = await nou()
  ok(await livreaza(db, MIG, '20270229f_izometrie_avize_istorice') === null, 'baza curată: migrarea')
  const e = await livreaza(db, REV, '20270229f_izometrie_avize_istorice_ROLLBACK')
  ok(e === null, 'revenirea codului' + (e ? ': ' + e.message : ''))
  ok(await unu(db, "SELECT count(*)::int FROM pg_proc WHERE proname LIKE 'fn\\_izo\\_avize\\_istorice\\_%'") === 0 && await unu(db, "SELECT to_regclass('public.izo_avize_istorice_loturi') IS NULL"), '… nimic rămas')
  ok(!(await unu(db, "SELECT has_schema_privilege('izo_registru_writer', 'public', 'CREATE')")), '… și scriitorul fără CREATE')
  ok(await livreaza(db, MIG, '20270229f_izometrie_avize_istorice') === null, 'reaplicarea după revenire')
  await db.exec(sqlIncarcare(lotA, shaA))
  const e2 = await livreaza(db, REV, '20270229f_izometrie_avize_istorice_ROLLBACK')
  ok(e2 && /1 loturi/.test(e2.message), 'revenirea codului refuză și doar cu un lot încărcat (neaplicat)')
}
// ─── 10. identitatea: altă sesiune decât postgres, chiar cu EXECUTE acordat = fara_drept (session_user, nu current_user) ───
// (instanță separată: în PGlite SET SESSION AUTHORIZATION nu se anulează la ROLLBACK)
{
  const db = await nou()
  ok(await livreaza(db, MIG, '20270229f_izometrie_avize_istorice') === null, 'baza curată: migrarea')
  await db.exec(sqlIncarcare(lotA, shaA))
  await db.exec(`GRANT EXECUTE ON FUNCTION public.fn_izo_avize_istorice_aplica(uuid, text), public.fn_izo_avize_istorice_revino(uuid, text, text),
    public.fn_izo_avize_istorice_scrie(uuid, bigint, text), public.fn_izo_avize_istorice_tinta(uuid, bigint, text) TO service_role`)
  await db.exec('SET SESSION AUTHORIZATION service_role')
  for (const [fn, apel] of [['aplica', `fn_izo_avize_istorice_aplica('${lotA.id}', '${shaA}')`], ['revino', `fn_izo_avize_istorice_revino('${lotA.id}', '${shaA}', 'proba')`],
                            ['scrie', `fn_izo_avize_istorice_scrie('${lotA.id}', 900001, 'aplica')`], ['tinta', `fn_izo_avize_istorice_tinta('${lotA.id}', 900001, 'aplica')`]]) {
    const e = await pica(db, `SELECT public.${apel}`)
    ok(e && e.code === '42501' && /fara_drept/.test(e.message), `${fn}: sesiunea service_role cu EXECUTE acordat = fara_drept`)
  }
}
console.log(`\nPGLITE_AVIZE_ISTORICE OK: ${nOk} verificări`)
