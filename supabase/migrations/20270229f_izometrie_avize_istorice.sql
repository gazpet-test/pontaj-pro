-- Version 20270229170000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270229f_izometrie_avize_istorice.l15.tsv (manifestul îl generează pregătitorul pe clonă, docs/LIVRARE_L15_V2.md §5).
--   Plafonul EXTINS, ca 20270219a / 20270229b: porțile Izometrie (PRE + POST, ~2,6 s / apel pe producție) + cele 5 ștampile nu încap în 5000 ms.
-- 20270229f_izometrie_avize_istorice — Izometrie (aprobarea A155): MAȘINĂRIA GENERICĂ pentru avizele de ieșire scrise pe hârtie
--   (docs/izometrie/AVIZE_ISTORICE.md). Migrarea NU conține date și NU schimbă nimic în registru: creează doar
--   * staging-ul (izo_avize_istorice_loturi / _contoare / _randuri): RLS activ, fără politici, fără niciun drept pentru rolurile API;
--     îl încarcă o sesiune postgres directă din fișierul generatorului (în afara depozitului), cu sha256-ul lotului;
--   * funcțiile (toate fn_izo_*, deci sub ștampila E2a; niciuna executabilă din API):
--       fn_izo_avize_istorice_canonic / _eticheta / _pachete / _legaturi — forma canonică a lotului (sha256), eticheta „SERIE 0007”, pachetele
--         și amprenta legăturilor unei bucăți;
--       fn_izo_avize_istorice_abateri       — SINGURA definiție a „rândul e exact în starea așteptată” (L19), folosită de previzualizare, aplicare și țintă;
--       fn_izo_avize_istorice_previzualizare — doar citire: abaterile, contoarele, starea live a fiecărei bucăți;
--       fn_izo_avize_istorice_aplica(lot, sha) / fn_izo_avize_istorice_revino(lot, sha, motiv) — SECURITY DEFINER, owner postgres, doar sesiune
--         postgres directă (session_user); tot sau nimic; lock-uri NOWAIT înaintea verificărilor (L01 / L06);
--       fn_izo_avize_istorice_tinta(lot, bucată, op) — SECURITY DEFINER, owner postgres: ținta unei scrieri, derivată doar din lotul verificat,
--         în contextul aplicării / revenirii (marcajul tranzacției + lock-ul proiectului); o cheamă doar scriitorul;
--       fn_izo_avize_istorice_scrie(lot, bucată, op) — SECURITY DEFINER, owner izo_registru_writer (scriitorul registrului, cu marcajul
--         izo.registru_tx, ca importul soldului inițial); EXECUTE doar pentru postgres; fără JSON liber: o bucată = un UPDATE + un eveniment +
--         o mișcare cu imaginile înainte / după.
--   Lucrarea A (ieșiri lipsă): bucata din depozit → pe tronson, eticheta avizului de hârtie (atribute.aviz_iesire = {nr, data}, forma importului
--     soldului inițial), FĂRĂ izo_tronson_config / flux_montaj (nu se citește, nu se scrie), FĂRĂ antet izo_avize_iesire; contorul seriei avansează la
--     numărul cel mai mare importat (numerele consecutive, după contorul așteptat = îngheț).
--   Lucrarea B (corecții): bucata pe tronson → alt tronson și / sau altă etichetă, fiecare rând cu valorile lui (nimic scris în cod).
-- Revenirea codului: supabase/revenire/20270229f_izometrie_avize_istorice_ROLLBACK.sql (refuză cât există loturi sau evenimente „izo_aviz_istoric”).
-- Tranzacția o deschide runner-ul; fișierul nu are BEGIN / COMMIT. Ritualul porților (docs/izometrie/PORTI_REGULA.md): PRE verde → schimbarea →
--   cele 5 ștampile calculate → POST verde.
DO $pre$
DECLARE v_plafon text;
BEGIN
 IF current_user IS DISTINCT FROM 'postgres' OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229f_izometrie_avize_istorice:' || txid_current() THEN RAISE EXCEPTION '20270229f: garda start invalida'; END IF;
 IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN RAISE EXCEPTION '20270229f: armare persistenta'; END IF;
 IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270229f: necesita PG17 si READ COMMITTED'; END IF;
 SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
 IF v_plafon IS DISTINCT FROM '15000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN RAISE EXCEPTION '20270229f: plafon invalid'; END IF;
 PERFORM set_config('lock_timeout','100ms',true);
 PERFORM set_config('search_path','public, pg_temp',true);
 IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace=pg_my_temp_schema() AND c.relkind='r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$' AND c.xmin::text=(txid_current()%4294967296)::text AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation=c.oid AND l.pid=pg_backend_pid() AND l.granted)) THEN RAISE EXCEPTION '20270229f: AMPRENTA_GLOBALA_LIPSA'; END IF;
 -- PRE: porțile verzi ÎNAINTEA primei schimbări (și înaintea oricărei instrucțiuni care numește registrul)
 IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION '20270229f: porti invalide inainte: %', public.fn_izo_porti_lipsa(); END IF;
 -- obiectele noi nu există încă (o reluare parțială nu are cum să existe: o tranzacție)
 IF to_regclass('public.izo_avize_istorice_loturi') IS NOT NULL OR to_regclass('public.izo_avize_istorice_contoare') IS NOT NULL
    OR to_regclass('public.izo_avize_istorice_randuri') IS NOT NULL
    OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_izo\_avize\_istorice\_%') THEN
  RAISE EXCEPTION '20270229f: obiectele exista deja';
 END IF;
 -- dependențele citite / scrise de funcții (tabele, coloane cu tipul lor, funcții, rolul scriitor)
 IF EXISTS (SELECT 1 FROM (VALUES ('magazie_bucati','id','bigint'), ('magazie_bucati','proiect_id','bigint'), ('magazie_bucati','tip_cod','text'),
                                  ('magazie_bucati','serie','text'), ('magazie_bucati','serie_canon','text'), ('magazie_bucati','stare','text'),
                                  ('magazie_bucati','locatie_tip','text'), ('magazie_bucati','depozit_id','integer'), ('magazie_bucati','tronson_id','bigint'),
                                  ('magazie_bucati','atribute','jsonb'), ('magazie_bucati','provenienta','text'), ('magazie_bucati','executie_teava_id','bigint'),
                                  ('magazie_bucati','parinte_id','bigint'), ('magazie_bucati','radacina_id','bigint'), ('magazie_bucati','greutate_kg','numeric'),
                                  ('magazie_bucati','lungime_mm','integer'), ('magazie_bucati','server_ver','bigint'), ('magazie_bucati','updated_at','timestamp with time zone'),
                                  ('magazie_bucati_evenimente','document_tip','text'), ('magazie_bucati_evenimente','document_id','text'),
                                  ('magazie_bucati_evenimente','storno_de_eveniment_id','bigint'), ('magazie_bucati_evenimente','ora_tableta','timestamp with time zone'),
                                  ('magazie_bucati_miscari','inainte','jsonb'), ('magazie_bucati_miscari','dupa','jsonb'),
                                  ('izo_avize_serii','serie','text'), ('izo_avize_serii','depozit_id','integer'), ('izo_avize_serii','ultim_nr','integer'),
                                  ('izo_avize_serii','activ','boolean'), ('izo_avize_serii','actualizat_la','timestamp with time zone'),
                                  ('izo_avize_iesire','serie','text'), ('izo_avize_iesire','numar','integer'), ('izo_avize_iesire','continut','jsonb'),
                                  ('izo_rezervari','bucata_id','bigint'), ('izo_rezervari','activa','boolean'), ('izo_rezervari','tronson_id','bigint'),
                                  ('izo_rezervari','expira_dupa','timestamp with time zone'), ('izo_declaratii','bucata_id','bigint'),
                                  ('izo_declaratii','sursa_bucata_id','bigint'), ('izo_declaratii','stare','text'), ('izo_bucati_declarate','bucata_id','bigint'),
                                  ('izo_bucati_declarate','parinte_bucata_id','bigint'), ('izo_bucati_declarate','stare','text'),
                                  ('izo_suduri_capete','bucata_id','bigint'), ('izo_suduri_capete','activ','boolean'),
                                  ('executie_tevi','pachet_id','bigint'), ('executie_tevi','tip_rand','text'), ('executie_tevi','serie_unica','text'),
                                  ('executie_pachete_lansare','tronson_id','bigint'), ('executie_pachete_lansare','status','text'),
                                  ('executie_tronsoane','proiect_id','bigint'), ('executie_proiecte','site_id','integer'),
                                  ('logistica_depozite','site_id','integer'), ('logistica_depozite','activ','boolean')) c(t, col, tip)
             WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = c.t AND i.column_name = c.col AND i.data_type = c.tip))
    OR to_regprocedure('public.fn_izo_pv_lipsa(bigint[])') IS NULL OR to_regprocedure('public.fn_izo_nivel(bigint)') IS NULL
    OR to_regprocedure('public.fn_izo_garda_scriitor()') IS NULL OR to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN
  RAISE EXCEPTION '20270229f: dependente lipsa sau cu alt tip (registru, avize, rezervari, declaratii, suduri, pachete, functiile fn_izo_)';
 END IF;
 -- scriitorul registrului: are exact drepturile din care scrie (poarta E2a le verifică și ea) și postgres îl poate prelua (SET, fără INHERIT)
 IF NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = 'izo_registru_writer'::regrole AND m.member = 'postgres'::regrole AND m.set_option AND NOT m.inherit_option)
    OR NOT has_table_privilege('izo_registru_writer', 'public.magazie_bucati', 'UPDATE')
    OR NOT has_table_privilege('izo_registru_writer', 'public.magazie_bucati_evenimente', 'INSERT')
    OR NOT has_table_privilege('izo_registru_writer', 'public.magazie_bucati_miscari', 'INSERT')
    OR NOT has_schema_privilege('izo_registru_writer', 'public', 'USAGE') OR has_schema_privilege('izo_registru_writer', 'public', 'CREATE') THEN
  RAISE EXCEPTION '20270229f: rolul izo_registru_writer nu e cel asteptat (membru postgres SET fara INHERIT, drepturi pe registru, fara CREATE)';
 END IF;
END $pre$;

-- ─────────── 1. staging (fără FK spre registru: existența și starea se verifică la aplicare, sub lock) ───────────
-- Caracterele „|”, „~” și cele de control (CR, LF, TAB …) sunt interzise în câmpurile text: forma canonică (sha256) le folosește ca separatori / NULL.
CREATE TABLE public.izo_avize_istorice_loturi (
  id          uuid PRIMARY KEY,
  tip         text NOT NULL CHECK (tip IN ('A','B')),
  proiect_id  bigint NOT NULL CHECK (proiect_id > 0),
  sha256      text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  motiv       text NOT NULL CHECK (char_length(motiv) BETWEEN 3 AND 500 AND motiv ~ '[^[:space:]]' AND motiv !~ '[|~[:cntrl:]]'),
  stare       text NOT NULL DEFAULT 'incarcat' CHECK (stare IN ('incarcat','aplicat','revenit')),
  rezultat    jsonb,
  aplicat_la  timestamptz,
  revenit_la  timestamptz,
  revenire_motiv text CHECK (revenire_motiv IS NULL OR char_length(revenire_motiv) BETWEEN 3 AND 500),
  -- motivul unei reveniri în curs (pus și golit de fn_izo_avize_istorice_revino în aceeași tranzacție; ținta storno-ului îl citește de aici)
  revenire_motiv_cerut text CHECK (revenire_motiv_cerut IS NULL OR char_length(revenire_motiv_cerut) BETWEEN 3 AND 500),
  creat_la    timestamptz NOT NULL DEFAULT now(),
  CHECK ((stare = 'incarcat') = (aplicat_la IS NULL)),
  CHECK ((stare = 'revenit') = (revenit_la IS NOT NULL AND revenire_motiv IS NOT NULL)),
  CHECK ((stare = 'incarcat') = (rezultat IS NULL))
);
-- contoarele așteptate (doar lotul A): ultimul număr emis pe serie la momentul extrasului; aplicarea cere EXACT această valoare
CREATE TABLE public.izo_avize_istorice_contoare (
  lot_id            uuid NOT NULL REFERENCES public.izo_avize_istorice_loturi(id) ON DELETE RESTRICT,
  serie             text NOT NULL CHECK (serie ~ '^[A-Z][A-Z0-9-]{0,19}$'),
  depozit_id        integer NOT NULL CHECK (depozit_id > 0),
  ultim_nr_asteptat integer NOT NULL CHECK (ultim_nr_asteptat >= 0),
  PRIMARY KEY (lot_id, serie)
);
-- un rând = o bucată: identitatea, starea așteptată (exact cea din extrasul revizuit) și ținta (valorile de pe hârtie)
CREATE TABLE public.izo_avize_istorice_randuri (
  lot_id            uuid NOT NULL REFERENCES public.izo_avize_istorice_loturi(id) ON DELETE RESTRICT,
  ordine            integer NOT NULL CHECK (ordine > 0),
  bucata_id         bigint NOT NULL CHECK (bucata_id > 0),
  tip_cod           text NOT NULL CHECK (tip_cod IN ('teava','curba')),
  serie             text NOT NULL CHECK (char_length(serie) BETWEEN 1 AND 60 AND serie ~ '[^[:space:]]' AND serie !~ '[|~[:cntrl:]]'),
  stare_asteptata   text NOT NULL CHECK (stare_asteptata IN ('sosit','receptionat','retur','pe_tronson')),
  depozit_asteptat  integer CHECK (depozit_asteptat > 0),
  tronson_asteptat  bigint CHECK (tronson_asteptat > 0),
  aviz_asteptat     text CHECK (aviz_asteptat ~ '^[A-Z][A-Z0-9-]{0,19} [0-9]{4,9}$'),
  pachete_asteptate text NOT NULL CHECK (pachete_asteptate ~ '^(-|[0-9]+:[0-9]+:[a-z_]+(;[0-9]+:[0-9]+:[a-z_]+)*)$'),
  tronson_nou       bigint NOT NULL CHECK (tronson_nou > 0),
  aviz_serie        text NOT NULL CHECK (aviz_serie ~ '^[A-Z][A-Z0-9-]{0,19}$'),
  aviz_numar        integer NOT NULL CHECK (aviz_numar BETWEEN 1 AND 999999999),
  aviz_data         date NOT NULL,
  schimba           text NOT NULL CHECK (schimba IN ('iesire','tronson','aviz','tronson_aviz')),
  motiv             text NOT NULL CHECK (char_length(motiv) BETWEEN 3 AND 500 AND motiv ~ '[^[:space:]]' AND motiv !~ '[|~[:cntrl:]]'),
  PRIMARY KEY (lot_id, bucata_id),
  UNIQUE (lot_id, ordine),
  -- A: din depozit, fără etichetă; B: pe tronson, cu eticheta de azi
  CHECK ((schimba = 'iesire') = (stare_asteptata <> 'pe_tronson')),
  CHECK (stare_asteptata = 'pe_tronson' OR (depozit_asteptat IS NOT NULL AND tronson_asteptat IS NULL AND aviz_asteptat IS NULL)),
  CHECK (stare_asteptata <> 'pe_tronson' OR (depozit_asteptat IS NULL AND tronson_asteptat IS NOT NULL AND aviz_asteptat IS NOT NULL)),
  -- B: ce se schimbă e exact ce spune „schimba” (tronsonul, eticheta sau amândouă; nimic = rând respins)
  CHECK (schimba = 'iesire' OR ((tronson_nou <> tronson_asteptat) = (schimba IN ('tronson','tronson_aviz')))),
  CHECK (schimba = 'iesire' OR ((aviz_asteptat <> (aviz_serie || ' ' || lpad(aviz_numar::text, greatest(4, length(aviz_numar::text)), '0')))
                                 = (schimba IN ('aviz','tronson_aviz'))))
);
ALTER TABLE public.izo_avize_istorice_loturi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.izo_avize_istorice_contoare ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.izo_avize_istorice_randuri ENABLE ROW LEVEL SECURITY;
-- fără politici: doar owner-ul (postgres, sesiune directă) le citește / scrie; niciun rol API (nici service_role)
REVOKE ALL ON TABLE public.izo_avize_istorice_loturi, public.izo_avize_istorice_contoare, public.izo_avize_istorice_randuri
  FROM PUBLIC, anon, authenticated, service_role;

-- ─────────── 2. funcțiile ajutătoare (INVOKER, doar postgres) ───────────
-- eticheta avizului, aceeași formulă ca izo_avize_iesire.nr_complet (20261120a): „SERIE 0007”, numerele > 9999 întregi
CREATE FUNCTION public.fn_izo_avize_istorice_eticheta(p_serie text, p_numar integer) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT p_serie || ' ' || lpad(p_numar::text, greatest(4, length(p_numar::text)), '0')
$f$;

-- pachetele în care apare bucata (rândurile executie_tevi cu aceeași serie canonică și același tip), forma „pachet:tronson:status;…”
-- în ordinea id-ului pachetului; „-” = niciunul. Aceeași formă ca pachete_asteptate (generatorul o scrie la fel).
CREATE FUNCTION public.fn_izo_avize_istorice_pachete(p_bucata bigint) RETURNS text
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
  SELECT coalesce(string_agg(p.id::text || ':' || p.tronson_id::text || ':' || p.status, ';' ORDER BY p.id), '-')
    FROM public.executie_pachete_lansare p
   WHERE EXISTS (SELECT 1 FROM public.executie_tevi t JOIN public.magazie_bucati b ON b.id = p_bucata
                  WHERE t.pachet_id = p.id AND t.tip_rand = b.tip_cod
                    AND upper(regexp_replace(t.serie_unica, '[[:space:]._/-]', '', 'g')) = b.serie_canon)
$f$;

-- forma canonică a lotului (sha256 = encode(sha256(convert_to(<text>, 'UTF8')), 'hex')), definită O SINGURĂ DATĂ; generatorul Python și
-- src/lib/izoAvizeIstorice.js o reproduc identic (paritate pe supabase/tests/20270229f_izometrie_avize_istorice.cazuri.json):
--   A155v1|<lot>|<tip>|<proiect>|<motiv>
--   C|<serie>|<depozit>|<ultim_nr_asteptat>                (ordinea seriei, octeți)
--   R|<ordine>|<bucata>|<tip_cod>|<serie>|<stare>|<depozit|~>|<tronson|~>|<aviz|~>|<pachete>|<tronson_nou>|<aviz_serie>|<aviz_numar>|<AAAA-LL-ZZ>|<schimba>|<motiv>
-- liniile unite cu LF, fără LF final; NULL = „~”.
CREATE FUNCTION public.fn_izo_avize_istorice_canonic(p_lot uuid) RETURNS text
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
  SELECT concat_ws(chr(10),
    (SELECT concat_ws('|', 'A155v1', l.id::text, l.tip, l.proiect_id::text, l.motiv) FROM public.izo_avize_istorice_loturi l WHERE l.id = p_lot),
    (SELECT string_agg(concat_ws('|', 'C', c.serie, c.depozit_id::text, c.ultim_nr_asteptat::text), chr(10) ORDER BY c.serie COLLATE "C")
       FROM public.izo_avize_istorice_contoare c WHERE c.lot_id = p_lot),
    (SELECT string_agg(concat_ws('|', 'R', r.ordine::text, r.bucata_id::text, r.tip_cod, r.serie, r.stare_asteptata,
                                 coalesce(r.depozit_asteptat::text, '~'), coalesce(r.tronson_asteptat::text, '~'), coalesce(r.aviz_asteptat, '~'),
                                 r.pachete_asteptate, r.tronson_nou::text, r.aviz_serie, r.aviz_numar::text, to_char(r.aviz_data, 'YYYY-MM-DD'),
                                 r.schimba, r.motiv), chr(10) ORDER BY r.ordine)
       FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot))
$f$;

-- legăturile unei bucăți cu restul registrului, ca amprentă (rândurile ÎNTREGI): rezervări, declarații, bucăți declarate, capete de sudură,
-- descendenți, avize ERP, pachete, fișa. Aplicarea o ține minte pe fiecare bucată; revenirea refuză dacă s-a schimbat (Jakarinos r1 P1-3).
CREATE FUNCTION public.fn_izo_avize_istorice_legaturi(p_bucata bigint) RETURNS text
LANGUAGE sql STABLE SET search_path = public, pg_temp SET "TimeZone" TO 'UTC' AS $f$
  SELECT md5(concat_ws(chr(10),
    'rez:' || coalesce((SELECT string_agg(to_jsonb(z)::text, ',' ORDER BY z.id) FROM public.izo_rezervari z WHERE z.bucata_id = p_bucata), ''),
    'dec:' || coalesce((SELECT string_agg(to_jsonb(d)::text, ',' ORDER BY d.id) FROM public.izo_declaratii d WHERE d.bucata_id = p_bucata OR d.sursa_bucata_id = p_bucata), ''),
    'bd:' || coalesce((SELECT string_agg(to_jsonb(x)::text, ',' ORDER BY x.uid) FROM public.izo_bucati_declarate x WHERE x.bucata_id = p_bucata OR x.parinte_bucata_id = p_bucata), ''),
    'sud:' || coalesce((SELECT string_agg(to_jsonb(k)::text, ',' ORDER BY k.id) FROM public.izo_suduri_capete k WHERE k.bucata_id = p_bucata), ''),
    'copii:' || coalesce((SELECT string_agg(c.id::text || '/' || c.stare, ',' ORDER BY c.id) FROM public.magazie_bucati c WHERE c.parinte_id = p_bucata), ''),
    'avize:' || coalesce((SELECT string_agg(a.id::text || '/' || a.serie || '/' || a.numar, ',' ORDER BY a.id) FROM public.izo_avize_iesire a
                          WHERE a.continut @> jsonb_build_array(jsonb_build_object('bucata_id', p_bucata))), ''),
    'pachete:' || public.fn_izo_avize_istorice_pachete(p_bucata),
    -- Jakarinos r2 P1: rândurile ÎNTREGI din fișă cu seria / tipul bucății, rândul legat (executie_teava_id) și antetele ÎNTREGI ale pachetelor
    -- lor — o schimbare de lungime / poziție / antet după import oprește revenirea (conservator: și recalculările automate ale pachetului)
    'tevi:' || coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY t.id) FROM public.executie_tevi t JOIN public.magazie_bucati b ON b.id = p_bucata
                          WHERE t.id = b.executie_teava_id
                             OR (t.tip_rand = b.tip_cod AND upper(regexp_replace(t.serie_unica, '[[:space:]._/-]', '', 'g')) = b.serie_canon)), ''),
    'antete:' || coalesce((SELECT string_agg(to_jsonb(p)::text, ',' ORDER BY p.id) FROM public.executie_pachete_lansare p
                            WHERE p.id IN (SELECT t.pachet_id FROM public.executie_tevi t JOIN public.magazie_bucati b ON b.id = p_bucata
                                            WHERE t.id = b.executie_teava_id
                                               OR (t.tip_rand = b.tip_cod AND upper(regexp_replace(t.serie_unica, '[[:space:]._/-]', '', 'g')) = b.serie_canon))), ''),
    'fisa:' || coalesce((SELECT b.executie_teava_id::text FROM public.magazie_bucati b WHERE b.id = p_bucata), '-')))
$f$;

-- L19: SINGURA definiție a „lotul se poate aplica”: o linie pe fiecare abatere (ordine 0 = la nivel de lot). Zero linii = exact starea
-- așteptată. Previzualizarea o cheamă fără lock-uri (informativ); aplicarea o cheamă DUPĂ lock-uri (decizia); ținta unei scrieri o cheamă pe
-- o singură bucată (p_bucata: verificările de lot + doar rândul ei).
CREATE FUNCTION public.fn_izo_avize_istorice_abateri(p_lot uuid, p_bucata bigint DEFAULT NULL) RETURNS TABLE (o_ordine integer, o_bucata_id bigint, o_abatere text)
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $f$
DECLARE
  v_l public.izo_avize_istorice_loturi; v_r public.izo_avize_istorice_randuri; v_c public.izo_avize_istorice_contoare;
  v_b public.magazie_bucati; v_s public.izo_avize_serii; v_ab text[]; v_x text; v_pach text; v_et text; v_site integer;
  v_n integer; v_min integer; v_max integer; v_azi date := (now() AT TIME ZONE 'Europe/Bucharest')::date;
BEGIN
  SELECT l.* INTO v_l FROM public.izo_avize_istorice_loturi l WHERE l.id = p_lot;
  IF NOT FOUND THEN o_ordine := 0; o_bucata_id := NULL; o_abatere := 'lot_lipsa'; RETURN NEXT; RETURN; END IF;
  v_ab := '{}'::text[];
  IF NOT EXISTS (SELECT 1 FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot) THEN v_ab := v_ab || 'lot_gol'::text; END IF;
  IF public.fn_izo_nivel(v_l.proiect_id) NOT IN ('stoc','montaj') THEN v_ab := v_ab || 'proiect_nivel'::text; END IF;
  SELECT p.site_id INTO v_site FROM public.executie_proiecte p WHERE p.id = v_l.proiect_id;
  IF v_site IS NULL THEN v_ab := v_ab || 'proiect_site'::text; END IF;
  IF EXISTS (SELECT 1 FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot AND (r.schimba = 'iesire') IS DISTINCT FROM (v_l.tip = 'A')) THEN
    v_ab := v_ab || 'rand_alt_tip'::text;
  END IF;
  IF v_l.tip = 'B' AND EXISTS (SELECT 1 FROM public.izo_avize_istorice_contoare c WHERE c.lot_id = p_lot) THEN v_ab := v_ab || 'contoare_in_lot_b'::text; END IF;
  IF v_l.tip = 'A' THEN
    IF EXISTS (SELECT 1 FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot
                AND NOT EXISTS (SELECT 1 FROM public.izo_avize_istorice_contoare c WHERE c.lot_id = p_lot AND c.serie = r.aviz_serie))
       OR EXISTS (SELECT 1 FROM public.izo_avize_istorice_contoare c WHERE c.lot_id = p_lot
                   AND NOT EXISTS (SELECT 1 FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot AND r.aviz_serie = c.serie)) THEN
      v_ab := v_ab || 'contoare_serii'::text;
    END IF;
    FOR v_c IN SELECT c.* FROM public.izo_avize_istorice_contoare c WHERE c.lot_id = p_lot ORDER BY c.serie COLLATE "C" LOOP
      SELECT s.* INTO v_s FROM public.izo_avize_serii s WHERE s.serie = v_c.serie;
      IF NOT FOUND OR v_s.depozit_id IS DISTINCT FROM v_c.depozit_id OR v_s.activ IS NOT TRUE THEN v_ab := v_ab || ('serie:' || v_c.serie); CONTINUE; END IF;
      -- îngheț: nimeni n-a consumat numere de la extras (contorul EXACT cel așteptat, niciun aviz ERP peste el)
      IF v_s.ultim_nr IS DISTINCT FROM v_c.ultim_nr_asteptat THEN v_ab := v_ab || ('contor_schimbat:' || v_c.serie); END IF;
      IF EXISTS (SELECT 1 FROM public.izo_avize_iesire a WHERE a.serie = v_c.serie AND a.numar > v_c.ultim_nr_asteptat) THEN
        v_ab := v_ab || ('numar_emis_erp:' || v_c.serie);
      END IF;
      -- numerele importate = exact asteptat+1 … max, fără goluri (un gol = un aviz lipsă din lot, nu se ghicește)
      SELECT count(DISTINCT r.aviz_numar), min(r.aviz_numar), max(r.aviz_numar) INTO v_n, v_min, v_max
        FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot AND r.aviz_serie = v_c.serie;
      IF v_n > 0 AND (v_min IS DISTINCT FROM v_c.ultim_nr_asteptat + 1 OR v_max - v_min + 1 IS DISTINCT FROM v_n) THEN
        v_ab := v_ab || ('numere_neconsecutive:' || v_c.serie);
      END IF;
    END LOOP;
    -- un aviz = o singură dată și un singur tronson de destinație
    IF EXISTS (SELECT 1 FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot GROUP BY r.aviz_serie, r.aviz_numar
                HAVING count(DISTINCT r.aviz_data) > 1 OR count(DISTINCT r.tronson_nou) > 1) THEN
      v_ab := v_ab || 'aviz_incoerent'::text;
    END IF;
  END IF;
  o_ordine := 0; o_bucata_id := NULL;
  FOREACH v_x IN ARRAY v_ab LOOP o_abatere := v_x; RETURN NEXT; END LOOP;

  IF p_bucata IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot AND r.bucata_id = p_bucata) THEN
    o_bucata_id := p_bucata; o_abatere := 'bucata_in_afara_lotului'; RETURN NEXT;
  END IF;
  FOR v_r IN SELECT r.* FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot AND (p_bucata IS NULL OR r.bucata_id = p_bucata) ORDER BY r.ordine LOOP
    v_ab := '{}'::text[]; o_ordine := v_r.ordine; o_bucata_id := v_r.bucata_id;
    SELECT b.* INTO v_b FROM public.magazie_bucati b WHERE b.id = v_r.bucata_id;
    IF NOT FOUND THEN o_abatere := 'bucata_lipsa'; RETURN NEXT; CONTINUE; END IF;
    -- identitatea și starea așteptată, câmp cu câmp
    IF v_b.proiect_id IS DISTINCT FROM v_l.proiect_id THEN v_ab := v_ab || 'proiect'::text; END IF;
    IF v_b.provenienta IS DISTINCT FROM 'beneficiar' OR v_b.tip_cod IS DISTINCT FROM v_r.tip_cod THEN v_ab := v_ab || 'tip'::text; END IF;
    IF v_b.serie_canon IS DISTINCT FROM upper(regexp_replace(v_r.serie, '[[:space:]._/-]', '', 'g')) THEN v_ab := v_ab || 'serie'::text; END IF;
    IF v_b.stare IS DISTINCT FROM v_r.stare_asteptata THEN v_ab := v_ab || 'stare'::text; END IF;
    IF v_b.depozit_id IS DISTINCT FROM v_r.depozit_asteptat THEN v_ab := v_ab || 'depozit'::text; END IF;
    IF v_b.tronson_id IS DISTINCT FROM v_r.tronson_asteptat THEN v_ab := v_ab || 'tronson'::text; END IF;
    IF v_b.locatie_tip IS DISTINCT FROM (CASE WHEN v_r.stare_asteptata = 'pe_tronson' THEN 'tronson' ELSE 'depozit' END) THEN v_ab := v_ab || 'locatie'::text; END IF;
    IF v_r.stare_asteptata = 'pe_tronson' THEN
      IF jsonb_typeof(v_b.atribute -> 'aviz_iesire') IS DISTINCT FROM 'object' OR (v_b.atribute -> 'aviz_iesire' ->> 'nr') IS DISTINCT FROM v_r.aviz_asteptat THEN
        v_ab := v_ab || 'aviz'::text;
      END IF;
    ELSIF coalesce(v_b.atribute, '{}'::jsonb) ? 'aviz_iesire' THEN v_ab := v_ab || 'aviz'::text;
    END IF;
    -- nemontată, neintrată în fișă / declarație / sudură, fără descendenți, nerezervată, în niciun aviz ERP
    IF v_b.executie_teava_id IS NOT NULL THEN v_ab := v_ab || 'legata_in_fisa'::text; END IF;
    IF EXISTS (SELECT 1 FROM public.magazie_bucati c WHERE c.parinte_id = v_b.id AND c.stare <> 'anulata') THEN v_ab := v_ab || 'descendenti'::text; END IF;
    IF EXISTS (SELECT 1 FROM public.izo_suduri_capete k WHERE k.bucata_id = v_b.id AND k.activ) THEN v_ab := v_ab || 'sudura'::text; END IF;
    IF EXISTS (SELECT 1 FROM public.izo_declaratii d WHERE (d.bucata_id = v_b.id OR d.sursa_bucata_id = v_b.id) AND d.stare NOT IN ('respinsa','stearsa'))
       OR EXISTS (SELECT 1 FROM public.izo_bucati_declarate x WHERE (x.bucata_id = v_b.id OR x.parinte_bucata_id = v_b.id) AND x.stare <> 'anulata') THEN
      v_ab := v_ab || 'declaratie'::text;
    END IF;
    IF EXISTS (SELECT 1 FROM public.izo_rezervari z WHERE z.bucata_id = v_b.id AND z.activa AND (z.expira_dupa IS NULL OR z.expira_dupa > now())
                AND (v_l.tip = 'B' OR z.tronson_id IS DISTINCT FROM v_r.tronson_nou)) THEN
      v_ab := v_ab || 'rezervata'::text;
    END IF;
    IF EXISTS (SELECT 1 FROM public.izo_avize_iesire a WHERE a.continut @> jsonb_build_array(jsonb_build_object('bucata_id', v_b.id))) THEN
      v_ab := v_ab || 'aviz_erp'::text;
    END IF;
    IF (SELECT t.proiect_id FROM public.executie_tronsoane t WHERE t.id = v_r.tronson_nou) IS DISTINCT FROM v_l.proiect_id THEN v_ab := v_ab || 'tronson_nou'::text; END IF;
    -- pachetele: exact cele așteptate; toate pe tronsonul țintă (altfel bucata ar rămâne într-un pachet de pe alt tronson); la B doar ciorne
    -- (orice pachet trimis / aprobat / lansat exclude bucata până la decizia owner-ului)
    v_pach := public.fn_izo_avize_istorice_pachete(v_b.id);
    IF v_pach IS DISTINCT FROM v_r.pachete_asteptate THEN v_ab := v_ab || 'pachete'::text; END IF;
    IF v_pach <> '-' THEN
      IF EXISTS (SELECT 1 FROM unnest(string_to_array(v_pach, ';')) x(p) WHERE split_part(x.p, ':', 2)::bigint IS DISTINCT FROM v_r.tronson_nou) THEN
        v_ab := v_ab || 'pachet_alt_tronson'::text;
      END IF;
      IF v_l.tip = 'B' AND EXISTS (SELECT 1 FROM unnest(string_to_array(v_pach, ';')) x(p) WHERE split_part(x.p, ':', 3) <> 'draft') THEN
        v_ab := v_ab || 'pachet_aprobat'::text;
      END IF;
    END IF;
    -- avizul de pe hârtie
    v_et := public.fn_izo_avize_istorice_eticheta(v_r.aviz_serie, v_r.aviz_numar);
    IF v_r.aviz_data > v_azi THEN v_ab := v_ab || 'data_viitoare'::text; END IF;
    SELECT s.* INTO v_s FROM public.izo_avize_serii s WHERE s.serie = v_r.aviz_serie;
    IF NOT FOUND THEN
      v_ab := v_ab || 'serie_aviz'::text;
    ELSIF v_l.tip = 'A' THEN
      IF v_s.depozit_id IS DISTINCT FROM v_r.depozit_asteptat THEN v_ab := v_ab || 'serie_depozit'::text; END IF;
      -- eticheta folosită de o bucată din AFARA lotului (bucățile lotului scrise deja în aceeași aplicare o poartă legitim)
      IF EXISTS (SELECT 1 FROM public.magazie_bucati x WHERE x.atribute -> 'aviz_iesire' ->> 'nr' = v_et
                  AND NOT EXISTS (SELECT 1 FROM public.izo_avize_istorice_randuri r2 WHERE r2.lot_id = p_lot AND r2.bucata_id = x.id))
         OR EXISTS (SELECT 1 FROM public.izo_avize_iesire a WHERE a.serie = v_r.aviz_serie AND a.numar = v_r.aviz_numar) THEN
        v_ab := v_ab || 'aviz_folosit'::text;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.logistica_depozite d WHERE d.id = v_r.depozit_asteptat AND d.activ AND d.site_id = v_site) THEN
        v_ab := v_ab || 'depozit_invalid'::text;
      END IF;
      -- garanțiile ieșirii din ecran (fn_izo_iesire_intern / fn_izo_iesire_cu_aviz), fără flux_montaj: PV la rădăcină, masa / lungimea instantaneului
      IF cardinality(public.fn_izo_pv_lipsa(ARRAY[coalesce(v_b.radacina_id, v_b.id)])) > 0 THEN v_ab := v_ab || 'fara_pv'::text; END IF;
      IF v_b.greutate_kg IS NULL OR v_b.greutate_kg < 0 OR (v_b.tip_cod = 'teava' AND v_b.lungime_mm IS NULL) THEN v_ab := v_ab || 'instantaneu_incomplet'::text; END IF;
    ELSE
      -- B corectează eticheta spre un număr deja emis (≤ contor), în aceeași serie; contorul nu se atinge
      IF v_r.aviz_numar > v_s.ultim_nr THEN v_ab := v_ab || 'aviz_peste_contor'::text; END IF;
      IF split_part(v_r.aviz_asteptat, ' ', 1) IS DISTINCT FROM v_r.aviz_serie THEN v_ab := v_ab || 'serie_schimbata'::text; END IF;
    END IF;
    FOREACH v_x IN ARRAY v_ab LOOP o_abatere := v_x; RETURN NEXT; END LOOP;
  END LOOP;
END $f$;

-- previzualizarea: DOAR citire, fără lock-uri; ce ar face aplicarea și de ce ar refuza
CREATE FUNCTION public.fn_izo_avize_istorice_previzualizare(p_lot uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp SET "TimeZone" TO 'UTC' AS $f$
  SELECT jsonb_build_object(
    'lot', (SELECT to_jsonb(l) FROM public.izo_avize_istorice_loturi l WHERE l.id = p_lot),
    'sha256_calculat', encode(sha256(convert_to(public.fn_izo_avize_istorice_canonic(p_lot), 'UTF8')), 'hex'),
    'randuri', (SELECT count(*) FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot),
    'schimba', (SELECT coalesce(jsonb_object_agg(x.schimba, x.n), '{}'::jsonb) FROM (SELECT r.schimba, count(*) AS n FROM public.izo_avize_istorice_randuri r
                 WHERE r.lot_id = p_lot GROUP BY r.schimba) x),
    'abateri', (SELECT coalesce(jsonb_agg(jsonb_build_object('ordine', a.o_ordine, 'bucata_id', a.o_bucata_id, 'abatere', a.o_abatere)
                                          ORDER BY a.o_ordine, a.o_abatere), '[]'::jsonb) FROM public.fn_izo_avize_istorice_abateri(p_lot) a),
    'contoare', (SELECT coalesce(jsonb_agg(jsonb_build_object('serie', c.serie, 'depozit_id', c.depozit_id, 'asteptat', c.ultim_nr_asteptat,
                                   'live', (SELECT s.ultim_nr FROM public.izo_avize_serii s WHERE s.serie = c.serie),
                                   'dupa', (SELECT max(r.aviz_numar) FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot AND r.aviz_serie = c.serie))
                                 ORDER BY c.serie COLLATE "C"), '[]'::jsonb) FROM public.izo_avize_istorice_contoare c WHERE c.lot_id = p_lot),
    'bucati', (SELECT coalesce(jsonb_agg(jsonb_build_object('ordine', r.ordine, 'bucata_id', r.bucata_id,
                                 'live', jsonb_build_object('stare', b.stare, 'depozit_id', b.depozit_id, 'tronson_id', b.tronson_id,
                                                            'aviz', b.atribute -> 'aviz_iesire' ->> 'nr', 'pachete', public.fn_izo_avize_istorice_pachete(r.bucata_id),
                                                            'server_ver', b.server_ver),
                                 'tinta', jsonb_build_object('tronson_id', r.tronson_nou, 'aviz', public.fn_izo_avize_istorice_eticheta(r.aviz_serie, r.aviz_numar),
                                                             'data', r.aviz_data, 'schimba', r.schimba)) ORDER BY r.ordine), '[]'::jsonb)
                 FROM public.izo_avize_istorice_randuri r LEFT JOIN public.magazie_bucati b ON b.id = r.bucata_id WHERE r.lot_id = p_lot))
$f$;

-- ─────────── 3. ținta unei scrieri, derivată DOAR din lotul verificat (owner postgres) ───────────
-- Jakarinos r1 P1-2: scriitorul nu primește JSON liber. Pentru (lot, bucată, operație) ținta se calculează aici, din staging și din registru,
-- după aceleași verificări ca aplicarea / revenirea: sha256 lotului recalculat, starea lotului, bucata în lot, abaterile ei (aceeași funcție,
-- L19) sau, la revenire, efectul lotului nestornat, rândul neschimbat și legăturile neschimbate de la import. În plus, contextul: marcajul
-- tranzacției pus de aplica / revino ȘI lock-ul exclusiv (73010, proiect) ținut de această sesiune (dovada că lock-urile protocolului s-au luat).
CREATE FUNCTION public.fn_izo_avize_istorice_tinta(p_lot uuid, p_bucata bigint, p_op text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp SET "TimeZone" TO 'UTC' AS $f$
DECLARE
  v_l public.izo_avize_istorice_loturi; v_r public.izo_avize_istorice_randuri; v_b public.magazie_bucati; v_m public.magazie_bucati_miscari;
  v_ab text; v_n integer; v_et text; v_atr jsonb;
BEGIN
  IF session_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'fara_drept' USING ERRCODE = '42501'; END IF;
  IF p_lot IS NULL OR p_bucata IS NULL OR p_op IS NULL OR p_op NOT IN ('aplica','revino') THEN RAISE EXCEPTION 'parametri_invalizi'; END IF;
  IF current_setting('izo.avize_istorice_ctx', true) IS DISTINCT FROM txid_current()::text || '|' || p_lot::text || '|' || p_op THEN
    RAISE EXCEPTION 'context_lipsa (scrierea se face doar din fn_izo_avize_istorice_%)', p_op USING ERRCODE = '42501';
  END IF;
  SELECT l.* INTO v_l FROM public.izo_avize_istorice_loturi l WHERE l.id = p_lot;
  IF NOT FOUND THEN RAISE EXCEPTION 'lot_lipsa'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_locks k WHERE k.locktype = 'advisory' AND k.pid = pg_backend_pid() AND k.granted AND k.mode = 'ExclusiveLock'
                  AND k.classid = 73010 AND k.objid = v_l.proiect_id::integer::oid AND k.objsubid = 2) THEN
    RAISE EXCEPTION 'context_lipsa (lock-ul proiectului)' USING ERRCODE = '42501';
  END IF;
  IF encode(sha256(convert_to(public.fn_izo_avize_istorice_canonic(p_lot), 'UTF8')), 'hex') IS DISTINCT FROM v_l.sha256 THEN RAISE EXCEPTION 'sha_diferit'; END IF;
  SELECT r.* INTO v_r FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot AND r.bucata_id = p_bucata;
  IF NOT FOUND THEN RAISE EXCEPTION 'bucata_in_afara_lotului'; END IF;
  SELECT b.* INTO v_b FROM public.magazie_bucati b WHERE b.id = p_bucata;
  IF NOT FOUND THEN RAISE EXCEPTION 'bucata_lipsa'; END IF;
  IF p_op = 'aplica' THEN
    IF v_l.stare IS DISTINCT FROM 'incarcat' THEN RAISE EXCEPTION 'lot_%', v_l.stare; END IF;
    SELECT count(*), string_agg(a.o_abatere, ', ' ORDER BY a.o_abatere) INTO v_n, v_ab FROM public.fn_izo_avize_istorice_abateri(p_lot, p_bucata) a;
    IF v_n > 0 THEN RAISE EXCEPTION 'abateri: %', v_ab; END IF;
    v_et := public.fn_izo_avize_istorice_eticheta(v_r.aviz_serie, v_r.aviz_numar);
    IF v_l.tip = 'A' THEN
      v_atr := coalesce(v_b.atribute, '{}'::jsonb) || jsonb_build_object('depozit_origine_id', v_b.depozit_id,
                                                                         'aviz_iesire', jsonb_build_object('nr', v_et, 'data', to_char(v_r.aviz_data, 'YYYY-MM-DD')));
    ELSIF v_r.schimba IN ('aviz','tronson_aviz') THEN
      v_atr := jsonb_set(v_b.atribute, '{aviz_iesire}', (v_b.atribute -> 'aviz_iesire') || jsonb_build_object('nr', v_et, 'data', to_char(v_r.aviz_data, 'YYYY-MM-DD')));
    ELSE
      v_atr := v_b.atribute;
    END IF;
    RETURN jsonb_build_object('inainte', to_jsonb(v_b),
      'dupa', jsonb_build_object('stare', 'pe_tronson', 'locatie_tip', 'tronson', 'depozit_id', NULL, 'tronson_id', v_r.tronson_nou, 'atribute', v_atr),
      'ev', jsonb_build_object('tip', CASE WHEN v_l.tip = 'A' THEN 'livrare' ELSE 'corectie' END, 'document_id', p_lot::text, 'motiv', v_r.motiv,
                               'ora_tableta', (v_r.aviz_data::timestamp AT TIME ZONE 'Europe/Bucharest'), 'storno_de', NULL));
  END IF;
  -- revino: efectul lotului pe bucată, exact unul, nestornat; rândul = imaginea „dupa”; nicio mișcare ulterioară; legăturile neschimbate de la import
  IF v_l.stare IS DISTINCT FROM 'aplicat' THEN RAISE EXCEPTION 'lot_%', v_l.stare; END IF;
  SELECT count(*) INTO v_n FROM public.magazie_bucati_miscari m JOIN public.magazie_bucati_evenimente e ON e.id = m.eveniment_id
   WHERE m.bucata_id = p_bucata AND e.document_tip = 'izo_aviz_istoric' AND e.document_id = p_lot::text AND e.tip IN ('livrare','corectie');
  IF v_n <> 1 THEN RAISE EXCEPTION 'efect_lipsa'; END IF;
  SELECT m.* INTO v_m FROM public.magazie_bucati_miscari m JOIN public.magazie_bucati_evenimente e ON e.id = m.eveniment_id
   WHERE m.bucata_id = p_bucata AND e.document_tip = 'izo_aviz_istoric' AND e.document_id = p_lot::text AND e.tip IN ('livrare','corectie');
  IF EXISTS (SELECT 1 FROM public.magazie_bucati_evenimente s WHERE s.storno_de_eveniment_id = v_m.eveniment_id) THEN RAISE EXCEPTION 'deja_stornat'; END IF;
  IF to_jsonb(v_b) IS DISTINCT FROM v_m.dupa OR EXISTS (SELECT 1 FROM public.magazie_bucati_miscari m2 WHERE m2.bucata_id = p_bucata AND m2.id > v_m.id) THEN
    RAISE EXCEPTION 'schimbata_dupa_import';
  END IF;
  IF public.fn_izo_avize_istorice_legaturi(p_bucata) IS DISTINCT FROM (v_l.rezultat -> 'legaturi' ->> p_bucata::text) THEN
    RAISE EXCEPTION 'legaturi_schimbate_dupa_import';
  END IF;
  RETURN jsonb_build_object('inainte', to_jsonb(v_b),
    'dupa', jsonb_build_object('stare', v_m.inainte -> 'stare', 'locatie_tip', v_m.inainte -> 'locatie_tip', 'depozit_id', v_m.inainte -> 'depozit_id',
                               'tronson_id', v_m.inainte -> 'tronson_id', 'atribute', v_m.inainte -> 'atribute'),
    'ev', jsonb_build_object('tip', 'storno', 'document_id', p_lot::text, 'motiv', v_l.revenire_motiv_cerut, 'ora_tableta', NULL, 'storno_de', v_m.eveniment_id));
END $f$;

-- ─────────── 4. scrierea unei bucăți: scriitorul registrului (owner izo_registru_writer) ───────────
-- Primește DOAR (lot, bucată, operație); ținta o calculează fn_izo_avize_istorice_tinta (mai sus). A doua plasă: CAS pe imaginea completă a
-- rândului, tranzițiile permise. Fiecare apel: un UPDATE pe bucată + un eveniment (document_tip 'izo_aviz_istoric', document_id = lotul) + o
-- mișcare cu imaginile înainte / după. Marcajul scriitorului (izo.registru_tx) e pus și golit aici.
CREATE FUNCTION public.fn_izo_avize_istorice_scrie(p_lot uuid, p_bucata bigint, p_op text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET "TimeZone" TO 'UTC' SET lock_timeout TO '1s' AS $f$
DECLARE
  v_t jsonb; v_dupa_in jsonb; v_ev_in jsonb; v_b public.magazie_bucati; v_dupa jsonb; v_ev bigint; v_mis bigint; v_n integer; v_tip text;
  v_atr jsonb; v_atr_nou jsonb;
BEGIN
  -- cale administrativă: doar o sesiune postgres directă (session_user; current_user e aici scriitorul, owner-ul funcției)
  IF session_user IS DISTINCT FROM 'postgres' OR current_user IS DISTINCT FROM 'izo_registru_writer' THEN
    RAISE EXCEPTION 'fara_drept' USING ERRCODE = '42501';
  END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE EXCEPTION 'READ COMMITTED' USING ERRCODE = '25001'; END IF;
  v_t := public.fn_izo_avize_istorice_tinta(p_lot, p_bucata, p_op);
  v_dupa_in := v_t -> 'dupa'; v_ev_in := v_t -> 'ev'; v_tip := v_ev_in ->> 'tip';
  -- marcajul scriitorului (fn_izo_garda_scriitor), legat de tranzacție; se golește la final
  PERFORM set_config('izo.registru_tx', txid_current()::text, true);
  SELECT b.* INTO v_b FROM public.magazie_bucati b WHERE b.id = p_bucata FOR UPDATE NOWAIT;
  IF NOT FOUND OR to_jsonb(v_b) IS DISTINCT FROM v_t -> 'inainte' THEN RAISE EXCEPTION 'bucata_schimbata'; END IF;
  v_atr := coalesce(v_b.atribute, '{}'::jsonb);
  v_atr_nou := CASE WHEN jsonb_typeof(v_dupa_in -> 'atribute') = 'object' THEN v_dupa_in -> 'atribute' END;
  -- tranzițiile permise (a doua plasă, independentă de calculul țintei)
  IF v_tip = 'livrare' THEN
    IF v_b.stare NOT IN ('sosit','receptionat','retur') OR v_b.locatie_tip IS DISTINCT FROM 'depozit' OR v_b.depozit_id IS NULL OR v_b.tronson_id IS NOT NULL
       OR v_dupa_in ->> 'stare' IS DISTINCT FROM 'pe_tronson' OR v_dupa_in ->> 'locatie_tip' IS DISTINCT FROM 'tronson'
       OR v_dupa_in -> 'depozit_id' IS DISTINCT FROM 'null'::jsonb OR jsonb_typeof(v_dupa_in -> 'tronson_id') IS DISTINCT FROM 'number'
       OR v_atr_nou IS NULL OR v_atr ? 'aviz_iesire'
       OR (v_atr_nou - ARRAY['aviz_iesire','depozit_origine_id']) IS DISTINCT FROM (v_atr - ARRAY['aviz_iesire','depozit_origine_id'])
       OR v_atr_nou -> 'depozit_origine_id' IS DISTINCT FROM to_jsonb(v_b.depozit_id)
       OR jsonb_typeof(v_atr_nou -> 'aviz_iesire' -> 'nr') IS DISTINCT FROM 'string' OR jsonb_typeof(v_atr_nou -> 'aviz_iesire' -> 'data') IS DISTINCT FROM 'string'
       OR (v_atr_nou -> 'aviz_iesire') - ARRAY['nr','data'] IS DISTINCT FROM '{}'::jsonb THEN
      RAISE EXCEPTION 'tranzitie_invalida';
    END IF;
  ELSIF v_tip = 'corectie' THEN
    IF v_b.stare IS DISTINCT FROM 'pe_tronson' OR v_b.locatie_tip IS DISTINCT FROM 'tronson' OR v_b.depozit_id IS NOT NULL
       OR v_dupa_in ->> 'stare' IS DISTINCT FROM 'pe_tronson' OR v_dupa_in ->> 'locatie_tip' IS DISTINCT FROM 'tronson'
       OR v_dupa_in -> 'depozit_id' IS DISTINCT FROM 'null'::jsonb OR jsonb_typeof(v_dupa_in -> 'tronson_id') IS DISTINCT FROM 'number'
       OR v_atr_nou IS NULL OR jsonb_typeof(v_atr -> 'aviz_iesire') IS DISTINCT FROM 'object' OR jsonb_typeof(v_atr_nou -> 'aviz_iesire') IS DISTINCT FROM 'object'
       OR jsonb_typeof(v_atr_nou -> 'aviz_iesire' -> 'nr') IS DISTINCT FROM 'string'
       OR (v_atr_nou - 'aviz_iesire') IS DISTINCT FROM (v_atr - 'aviz_iesire')
       OR ((v_atr_nou -> 'aviz_iesire') - ARRAY['nr','data']) IS DISTINCT FROM ((v_atr -> 'aviz_iesire') - ARRAY['nr','data'])
       OR (v_dupa_in -> 'tronson_id' = to_jsonb(v_b.tronson_id) AND v_atr_nou = v_atr) THEN
      RAISE EXCEPTION 'tranzitie_invalida';
    END IF;
  ELSIF v_tip IS DISTINCT FROM 'storno' THEN
    RAISE EXCEPTION 'tranzitie_invalida';
  END IF;
  UPDATE public.magazie_bucati b
     SET stare = v_dupa_in ->> 'stare', locatie_tip = v_dupa_in ->> 'locatie_tip', depozit_id = (v_dupa_in ->> 'depozit_id')::integer,
         tronson_id = (v_dupa_in ->> 'tronson_id')::bigint, atribute = CASE WHEN jsonb_typeof(v_dupa_in -> 'atribute') = 'null' THEN NULL ELSE v_dupa_in -> 'atribute' END,
         server_ver = nextval('public.izo_server_ver_seq'), updated_at = clock_timestamp()
   WHERE b.id = p_bucata AND b.server_ver = v_b.server_ver;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'bucata_schimbata'; END IF;
  SELECT to_jsonb(b) INTO v_dupa FROM public.magazie_bucati b WHERE b.id = p_bucata;
  INSERT INTO public.magazie_bucati_evenimente (tip, proiect_id, document_tip, document_id, storno_de_eveniment_id, motiv, aplicat_rol, ora_server, ora_tableta, server_ver)
  VALUES (v_tip, v_b.proiect_id, 'izo_aviz_istoric', p_lot::text, (v_ev_in ->> 'storno_de')::bigint, btrim(v_ev_in ->> 'motiv'), 'izo_registru_writer',
          clock_timestamp(), (v_ev_in ->> 'ora_tableta')::timestamptz, nextval('public.izo_server_ver_seq'))
  RETURNING id INTO v_ev;
  INSERT INTO public.magazie_bucati_miscari (eveniment_id, proiect_id, bucata_id, rol, stare_inainte, stare_dupa, din_loc, in_loc, lungime_mm, inainte, dupa, server_ver)
  VALUES (v_ev, v_b.proiect_id, p_bucata, CASE WHEN v_tip = 'livrare' THEN 'mutat' ELSE 'corectat' END, v_b.stare, v_dupa ->> 'stare',
          jsonb_build_object('depozit_id', v_b.depozit_id, 'tronson_id', v_b.tronson_id),
          jsonb_build_object('depozit_id', v_dupa -> 'depozit_id', 'tronson_id', v_dupa -> 'tronson_id'),
          v_b.lungime_mm, to_jsonb(v_b), v_dupa, nextval('public.izo_server_ver_seq'))
  RETURNING id INTO v_mis;
  PERFORM set_config('izo.registru_tx', '', true);
  RETURN jsonb_build_object('eveniment_id', v_ev, 'miscare_id', v_mis, 'dupa', v_dupa);
END $f$;

-- ─────────── 5. aplicarea și revenirea unui lot (owner postgres, doar sesiune postgres directă) ───────────
-- Ordinea lock-urilor (L01 / L06), aceeași în aplicare și în revenire, TOATE fără așteptare (NOWAIT / try): lotul nu așteaptă niciodată, deci nu
--   poate intra într-un ciclu cu căile existente; ocupat = 55P03, nimic schimbat (se reîncearcă mai târziu). Jakarinos r1 P1-1: fiecare tabel se
--   blochează DIN PRIMA în modul cel mai puternic de care are nevoie tranzacția (fără upgrade ulterior care ar putea aștepta):
--   (1) livrarea migrărilor, partajat (try) → porțile verzi (nu se pot schimba fără o livrare, exclusă de lock-ul de la 1);
--   (2) staging SHARE ROW EXCLUSIVE (două loturi nu se suprapun; rândurile nu se schimbă; UPDATE-ul lotului nu mai așteaptă) → rândul lotului FOR UPDATE;
--   (3) tabelele scrise: magazie_bucati și izo_avize_serii SHARE ROW EXCLUSIVE (îngheață scrierile altora ȘI acoperă propriul UPDATE: niciun SHARE
--       străin nu poate coexista), magazie_bucati_evenimente / _miscari ROW EXCLUSIVE (INSERT-urile); mulțimile care decid, doar citite, SHARE:
--       avizele ERP, rezervările, declarațiile, bucățile declarate, capetele de sudură, pachetele și rândurile lor; tabelele citite prin FK /
--       FOR SHARE (proiecte, tronsoane, depozite, configurația proiectului, documentele de intrare) ROW SHARE (lock-ul de tabel al SELECT … FOR SHARE);
--   (4) proiectul: lock-ul consultativ EXCLUSIV (73010, proiect) al funcțiilor registrului (try) → rândul proiectului FOR SHARE;
--   (5) tronsoanele (așteptate + țintă) și depozitele FOR SHARE, ORDER BY id → seriile FOR UPDATE → bucățile FOR UPDATE, ORDER BY id;
--       la revenire și evenimentele lotului FOR SHARE (FK-ul storno-ului).
--   Lock-urile implicite ale scrierii (FK spre proiect / tronson / bucată / eveniment, garda pe bucăți cu lock-ul 73010 partajat) cad pe obiecte
--   deja ținute; plasa: lock_timeout = 1 s pe funcții (o așteptare neprevăzută devine 55P03, nu blocaj).
CREATE FUNCTION public.fn_izo_avize_istorice_aplica(p_lot uuid, p_sha text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET "TimeZone" TO 'UTC' SET lock_timeout TO '1s' AS $f$
DECLARE
  v_l public.izo_avize_istorice_loturi; v_r public.izo_avize_istorice_randuri; v_c public.izo_avize_istorice_contoare;
  v_sha text; v_ab text; v_nab integer; v_lipsa text[]; v_res jsonb; v_evs jsonb := '[]'::jsonb; v_leg jsonb := '{}'::jsonb;
  v_cont jsonb := '[]'::jsonb; v_max integer; v_s public.izo_avize_serii; v_n integer;
BEGIN
  IF session_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'fara_drept' USING ERRCODE = '42501'; END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE EXCEPTION 'READ COMMITTED' USING ERRCODE = '25001'; END IF;
  IF p_lot IS NULL OR p_sha IS NULL OR p_sha !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'parametri_invalizi'; END IF;
  IF coalesce(current_setting('izo.montaj_ctx', true), '') <> '' OR coalesce(current_setting('izo.receptie_ctx', true), '') <> ''
     OR coalesce(current_setting('izo.registru_tx', true), '') <> '' OR coalesce(current_setting('izo.corectie_ctx', true), '') <> ''
     OR coalesce(current_setting('izo.avize_istorice_ctx', true), '') <> '' THEN
    RAISE EXCEPTION 'context_ocupat' USING ERRCODE = '42501';
  END IF;
  -- (1)
  IF NOT pg_try_advisory_xact_lock_shared(hashtext('gazpet.livrare_migrare')) THEN RAISE EXCEPTION 'livrare_in_curs' USING ERRCODE = '55P03'; END IF;
  v_lipsa := public.fn_izo_porti_lipsa();
  IF v_lipsa IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'porti: %', v_lipsa; END IF;
  -- (2)
  LOCK TABLE public.izo_avize_istorice_loturi, public.izo_avize_istorice_contoare, public.izo_avize_istorice_randuri IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  SELECT l.* INTO v_l FROM public.izo_avize_istorice_loturi l WHERE l.id = p_lot FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'lot_lipsa'; END IF;
  v_sha := encode(sha256(convert_to(public.fn_izo_avize_istorice_canonic(p_lot), 'UTF8')), 'hex');
  -- idempotență (L04): aceeași cheie (lotul) + același hash = rezultatul anterior; alt hash = refuz
  IF v_sha IS DISTINCT FROM p_sha OR v_sha IS DISTINCT FROM v_l.sha256 THEN RAISE EXCEPTION 'sha_diferit (calculat %, declarat %, primit %)', v_sha, v_l.sha256, p_sha; END IF;
  IF v_l.stare = 'aplicat' THEN RETURN v_l.rezultat || jsonb_build_object('duplicat', true); END IF;
  IF v_l.stare <> 'incarcat' THEN RAISE EXCEPTION 'lot_%', v_l.stare; END IF;
  -- (3)
  LOCK TABLE public.magazie_bucati, public.izo_avize_serii IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.magazie_bucati_evenimente, public.magazie_bucati_miscari IN ROW EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.izo_avize_iesire, public.izo_rezervari, public.izo_declaratii, public.izo_bucati_declarate, public.izo_suduri_capete,
             public.executie_pachete_lansare, public.executie_tevi IN SHARE MODE NOWAIT;
  LOCK TABLE public.executie_proiecte, public.executie_tronsoane, public.logistica_depozite, public.izo_proiect_config, public.izo_documente_intrare
    IN ROW SHARE MODE NOWAIT;
  -- (4)
  IF NOT pg_try_advisory_xact_lock(73010, v_l.proiect_id::integer) THEN RAISE EXCEPTION 'proiect_ocupat' USING ERRCODE = '55P03'; END IF;
  PERFORM 1 FROM public.executie_proiecte p WHERE p.id = v_l.proiect_id FOR SHARE NOWAIT;
  -- (5)
  PERFORM 1 FROM public.executie_tronsoane t WHERE t.id IN (SELECT r.tronson_nou FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot
                                                           UNION SELECT r.tronson_asteptat FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot)
    ORDER BY t.id FOR SHARE NOWAIT;
  PERFORM 1 FROM public.logistica_depozite d WHERE d.id IN (SELECT r.depozit_asteptat FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot)
    ORDER BY d.id FOR SHARE NOWAIT;
  PERFORM 1 FROM public.izo_avize_serii s WHERE s.serie IN (SELECT r.aviz_serie FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot)
    ORDER BY s.depozit_id FOR UPDATE NOWAIT;
  PERFORM 1 FROM public.magazie_bucati b WHERE b.id IN (SELECT r.bucata_id FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot)
    ORDER BY b.id FOR UPDATE NOWAIT;
  -- preflight complet, după lock-uri (L01): orice abatere = refuz, nimic schimbat
  SELECT count(*), string_agg(a.o_ordine || ':' || coalesce(a.o_bucata_id::text, '-') || ':' || a.o_abatere, ', ' ORDER BY a.o_ordine, a.o_abatere)
    INTO v_nab, v_ab FROM (SELECT * FROM public.fn_izo_avize_istorice_abateri(p_lot) LIMIT 200) a;
  IF v_nab > 0 THEN RAISE EXCEPTION 'abateri (% , primele 200): %', v_nab, v_ab; END IF;
  -- scrierile, în ordinea rândurilor; o bucată = un eveniment; ținta o calculează scriitorul din lot (contextul de mai jos + lock-ul proiectului)
  PERFORM set_config('izo.avize_istorice_ctx', txid_current()::text || '|' || p_lot::text || '|aplica', true);
  FOR v_r IN SELECT r.* FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot ORDER BY r.ordine LOOP
    v_res := public.fn_izo_avize_istorice_scrie(p_lot, v_r.bucata_id, 'aplica');
    v_evs := v_evs || jsonb_build_array(jsonb_build_object('ordine', v_r.ordine, 'bucata_id', v_r.bucata_id, 'eveniment_id', v_res -> 'eveniment_id'));
  END LOOP;
  PERFORM set_config('izo.avize_istorice_ctx', '', true);
  -- contoarele (doar A): exact asteptat → max importat (CAS pe valoarea așteptată; niciodată în jos)
  FOR v_c IN SELECT c.* FROM public.izo_avize_istorice_contoare c WHERE c.lot_id = p_lot ORDER BY c.serie COLLATE "C" LOOP
    SELECT max(r.aviz_numar) INTO v_max FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot AND r.aviz_serie = v_c.serie;
    UPDATE public.izo_avize_serii s SET ultim_nr = v_max, actualizat_la = clock_timestamp()
     WHERE s.serie = v_c.serie AND s.depozit_id = v_c.depozit_id AND s.ultim_nr = v_c.ultim_nr_asteptat AND v_max > s.ultim_nr
    RETURNING s.* INTO v_s;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN RAISE EXCEPTION 'contor_schimbat:%', v_c.serie; END IF;
    v_cont := v_cont || jsonb_build_array(jsonb_build_object('serie', v_c.serie, 'inainte', v_c.ultim_nr_asteptat, 'dupa', v_s.ultim_nr, 'actualizat_la', v_s.actualizat_la));
  END LOOP;
  -- postcondiții: fiecare bucată exact la țintă, un eveniment + o mișcare pe bucată
  IF EXISTS (SELECT 1 FROM public.izo_avize_istorice_randuri r JOIN public.magazie_bucati b ON b.id = r.bucata_id WHERE r.lot_id = p_lot
              -- eticheta țintă = cea de pe hârtie (la „tronson” e chiar eticheta de azi: CHECK-ul rândului)
              AND (b.stare IS DISTINCT FROM 'pe_tronson' OR b.locatie_tip IS DISTINCT FROM 'tronson' OR b.depozit_id IS NOT NULL OR b.tronson_id IS DISTINCT FROM r.tronson_nou
                   OR (b.atribute -> 'aviz_iesire' ->> 'nr') IS DISTINCT FROM public.fn_izo_avize_istorice_eticheta(r.aviz_serie, r.aviz_numar)))
     OR (SELECT count(*) FROM public.magazie_bucati_evenimente e WHERE e.document_tip = 'izo_aviz_istoric' AND e.document_id = p_lot::text AND e.tip <> 'storno')
        IS DISTINCT FROM (SELECT count(*) FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot)
     OR EXISTS (SELECT 1 FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot AND (SELECT count(*) FROM public.magazie_bucati_miscari m
                 JOIN public.magazie_bucati_evenimente e ON e.id = m.eveniment_id WHERE m.bucata_id = r.bucata_id AND e.document_tip = 'izo_aviz_istoric'
                 AND e.document_id = p_lot::text) <> 1) THEN
    RAISE EXCEPTION 'postconditie';
  END IF;
  -- Jakarinos r1 P1-3: legăturile fiecărei bucăți la import (rezervări, declarații, suduri, descendenți, pachete, avize ERP, fișa); revenirea
  -- refuză dacă s-au schimbat (o declarație / rezervare făcută după import n-ar lăsa urmă în imaginea rândului)
  SELECT coalesce(jsonb_object_agg(r.bucata_id::text, public.fn_izo_avize_istorice_legaturi(r.bucata_id)), '{}'::jsonb) INTO v_leg
    FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot;
  v_res := jsonb_build_object('lot', p_lot, 'tip', v_l.tip, 'sha256', v_sha, 'bucati', jsonb_array_length(v_evs), 'evenimente', v_evs,
                              'contoare', v_cont, 'legaturi', v_leg, 'aplicat_la', clock_timestamp());
  UPDATE public.izo_avize_istorice_loturi l SET stare = 'aplicat', aplicat_la = clock_timestamp(), rezultat = v_res WHERE l.id = p_lot AND l.stare = 'incarcat';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'lot_schimbat'; END IF;
  RETURN v_res || jsonb_build_object('duplicat', false);
END $f$;

-- revenirea DATELOR unui lot aplicat: evenimente „storno” inverse, cu valorile EXACTE de dinainte (imaginea „inainte” a mișcării); refuză dacă
-- vreo bucată s-a schimbat după import (rândul ≠ imaginea „dupa”, o mișcare ulterioară sau legăturile ei schimbate). Contoarele NU coboară:
-- numerele de pe hârtie rămân consumate (un aviz ERP nou nu le poate reemite).
CREATE FUNCTION public.fn_izo_avize_istorice_revino(p_lot uuid, p_sha text, p_motiv text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp SET "TimeZone" TO 'UTC' SET lock_timeout TO '1s' AS $f$
DECLARE
  v_l public.izo_avize_istorice_loturi; v_r public.izo_avize_istorice_randuri; v_b public.magazie_bucati; v_m public.magazie_bucati_miscari;
  v_sha text; v_lipsa text[]; v_ab text[] := '{}'::text[]; v_res jsonb; v_evs jsonb := '[]'::jsonb; v_n integer;
  v_motiv text := btrim(p_motiv);
BEGIN
  IF session_user IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'fara_drept' USING ERRCODE = '42501'; END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE EXCEPTION 'READ COMMITTED' USING ERRCODE = '25001'; END IF;
  IF p_lot IS NULL OR p_sha IS NULL OR p_sha !~ '^[0-9a-f]{64}$' OR v_motiv IS NULL OR char_length(v_motiv) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'parametri_invalizi';
  END IF;
  IF coalesce(current_setting('izo.montaj_ctx', true), '') <> '' OR coalesce(current_setting('izo.receptie_ctx', true), '') <> ''
     OR coalesce(current_setting('izo.registru_tx', true), '') <> '' OR coalesce(current_setting('izo.corectie_ctx', true), '') <> ''
     OR coalesce(current_setting('izo.avize_istorice_ctx', true), '') <> '' THEN
    RAISE EXCEPTION 'context_ocupat' USING ERRCODE = '42501';
  END IF;
  -- aceeași ordine de lock-uri ca aplicarea (vezi comentariul de deasupra lui fn_izo_avize_istorice_aplica), toate NOWAIT / try
  IF NOT pg_try_advisory_xact_lock_shared(hashtext('gazpet.livrare_migrare')) THEN RAISE EXCEPTION 'livrare_in_curs' USING ERRCODE = '55P03'; END IF;
  v_lipsa := public.fn_izo_porti_lipsa();
  IF v_lipsa IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION 'porti: %', v_lipsa; END IF;
  LOCK TABLE public.izo_avize_istorice_loturi, public.izo_avize_istorice_contoare, public.izo_avize_istorice_randuri IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  SELECT l.* INTO v_l FROM public.izo_avize_istorice_loturi l WHERE l.id = p_lot FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'lot_lipsa'; END IF;
  v_sha := encode(sha256(convert_to(public.fn_izo_avize_istorice_canonic(p_lot), 'UTF8')), 'hex');
  IF v_sha IS DISTINCT FROM p_sha OR v_sha IS DISTINCT FROM v_l.sha256 THEN RAISE EXCEPTION 'sha_diferit (calculat %, declarat %, primit %)', v_sha, v_l.sha256, p_sha; END IF;
  IF v_l.stare = 'revenit' THEN
    IF v_l.revenire_motiv IS DISTINCT FROM v_motiv THEN RAISE EXCEPTION 'lot_revenit_cu_alt_motiv'; END IF;
    RETURN (v_l.rezultat -> 'revenire') || jsonb_build_object('duplicat', true);
  END IF;
  IF v_l.stare <> 'aplicat' THEN RAISE EXCEPTION 'lot_neaplicat'; END IF;
  LOCK TABLE public.magazie_bucati, public.izo_avize_serii IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.magazie_bucati_evenimente, public.magazie_bucati_miscari IN ROW EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.izo_avize_iesire, public.izo_rezervari, public.izo_declaratii, public.izo_bucati_declarate, public.izo_suduri_capete,
             public.executie_pachete_lansare, public.executie_tevi IN SHARE MODE NOWAIT;
  LOCK TABLE public.executie_proiecte, public.executie_tronsoane, public.logistica_depozite, public.izo_proiect_config, public.izo_documente_intrare
    IN ROW SHARE MODE NOWAIT;
  IF NOT pg_try_advisory_xact_lock(73010, v_l.proiect_id::integer) THEN RAISE EXCEPTION 'proiect_ocupat' USING ERRCODE = '55P03'; END IF;
  PERFORM 1 FROM public.executie_proiecte p WHERE p.id = v_l.proiect_id FOR SHARE NOWAIT;
  PERFORM 1 FROM public.executie_tronsoane t WHERE t.id IN (SELECT r.tronson_nou FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot
                                                           UNION SELECT r.tronson_asteptat FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot)
    ORDER BY t.id FOR SHARE NOWAIT;
  PERFORM 1 FROM public.logistica_depozite d WHERE d.id IN (SELECT r.depozit_asteptat FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot)
    ORDER BY d.id FOR SHARE NOWAIT;
  PERFORM 1 FROM public.magazie_bucati b WHERE b.id IN (SELECT r.bucata_id FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot)
    ORDER BY b.id FOR UPDATE NOWAIT;
  PERFORM 1 FROM public.magazie_bucati_evenimente e WHERE e.document_tip = 'izo_aviz_istoric' AND e.document_id = p_lot::text ORDER BY e.id FOR SHARE NOWAIT;
  -- verificarea completă ÎNAINTEA primei scrieri (tot sau nimic): fiecare bucată are exact un efect al lotului, nestornat, e neschimbată de atunci
  -- și are aceleași legături ca la import (Jakarinos r1 P1-3)
  FOR v_r IN SELECT r.* FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot ORDER BY r.ordine LOOP
    SELECT count(*) INTO v_n FROM public.magazie_bucati_miscari m JOIN public.magazie_bucati_evenimente e ON e.id = m.eveniment_id
     WHERE m.bucata_id = v_r.bucata_id AND e.document_tip = 'izo_aviz_istoric' AND e.document_id = p_lot::text AND e.tip IN ('livrare','corectie');
    IF v_n <> 1 THEN v_ab := v_ab || (v_r.ordine || ':efect_lipsa'); CONTINUE; END IF;
    SELECT m.* INTO v_m FROM public.magazie_bucati_miscari m JOIN public.magazie_bucati_evenimente e ON e.id = m.eveniment_id
     WHERE m.bucata_id = v_r.bucata_id AND e.document_tip = 'izo_aviz_istoric' AND e.document_id = p_lot::text AND e.tip IN ('livrare','corectie');
    SELECT b.* INTO v_b FROM public.magazie_bucati b WHERE b.id = v_r.bucata_id;
    IF EXISTS (SELECT 1 FROM public.magazie_bucati_evenimente s WHERE s.storno_de_eveniment_id = v_m.eveniment_id) THEN v_ab := v_ab || (v_r.ordine || ':deja_stornat'); END IF;
    IF to_jsonb(v_b) IS DISTINCT FROM v_m.dupa OR EXISTS (SELECT 1 FROM public.magazie_bucati_miscari m2 WHERE m2.bucata_id = v_r.bucata_id AND m2.id > v_m.id) THEN
      v_ab := v_ab || (v_r.ordine || ':schimbata_dupa_import');
    END IF;
    IF public.fn_izo_avize_istorice_legaturi(v_r.bucata_id) IS DISTINCT FROM (v_l.rezultat -> 'legaturi' ->> v_r.bucata_id::text) THEN
      v_ab := v_ab || (v_r.ordine || ':legaturi_schimbate_dupa_import');
    END IF;
  END LOOP;
  IF cardinality(v_ab) > 0 THEN RAISE EXCEPTION 'revenire refuzata (%): %', cardinality(v_ab), array_to_string(v_ab[1:200], ', '); END IF;
  -- motivul revenirii e scris pe lot ÎNAINTEA scrierilor (ținta storno-ului îl citește de acolo), în aceeași tranzacție
  UPDATE public.izo_avize_istorice_loturi l SET revenire_motiv_cerut = v_motiv WHERE l.id = p_lot AND l.stare = 'aplicat';
  PERFORM set_config('izo.avize_istorice_ctx', txid_current()::text || '|' || p_lot::text || '|revino', true);
  FOR v_r IN SELECT r.* FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot ORDER BY r.ordine LOOP
    v_res := public.fn_izo_avize_istorice_scrie(p_lot, v_r.bucata_id, 'revino');
    v_evs := v_evs || jsonb_build_array(jsonb_build_object('ordine', v_r.ordine, 'bucata_id', v_r.bucata_id, 'eveniment_id', v_res -> 'eveniment_id'));
  END LOOP;
  PERFORM set_config('izo.avize_istorice_ctx', '', true);
  -- postcondiții: fiecare bucată are exact câmpurile de dinainte de import (stare, loc, tronson, depozit, atribute)
  IF EXISTS (SELECT 1 FROM public.izo_avize_istorice_randuri r JOIN public.magazie_bucati b ON b.id = r.bucata_id
               JOIN public.magazie_bucati_miscari m ON m.bucata_id = r.bucata_id JOIN public.magazie_bucati_evenimente e ON e.id = m.eveniment_id
              WHERE r.lot_id = p_lot AND e.document_tip = 'izo_aviz_istoric' AND e.document_id = p_lot::text AND e.tip IN ('livrare','corectie')
                AND (to_jsonb(b) -> 'stare', to_jsonb(b) -> 'locatie_tip', to_jsonb(b) -> 'depozit_id', to_jsonb(b) -> 'tronson_id', to_jsonb(b) -> 'atribute')
                    IS DISTINCT FROM (m.inainte -> 'stare', m.inainte -> 'locatie_tip', m.inainte -> 'depozit_id', m.inainte -> 'tronson_id', m.inainte -> 'atribute'))
     OR (SELECT count(*) FROM public.magazie_bucati_evenimente e WHERE e.document_tip = 'izo_aviz_istoric' AND e.document_id = p_lot::text AND e.tip = 'storno')
        IS DISTINCT FROM (SELECT count(*) FROM public.izo_avize_istorice_randuri r WHERE r.lot_id = p_lot) THEN
    RAISE EXCEPTION 'postconditie';
  END IF;
  v_res := jsonb_build_object('lot', p_lot, 'bucati', jsonb_array_length(v_evs), 'evenimente', v_evs, 'revenit_la', clock_timestamp(),
                              'contoare', 'neschimbate (numerele de pe hartie raman consumate)');
  UPDATE public.izo_avize_istorice_loturi l SET stare = 'revenit', revenit_la = clock_timestamp(), revenire_motiv = v_motiv, revenire_motiv_cerut = NULL,
         rezultat = l.rezultat || jsonb_build_object('revenire', v_res)
   WHERE l.id = p_lot AND l.stare = 'aplicat';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'lot_schimbat'; END IF;
  RETURN v_res || jsonb_build_object('duplicat', false);
END $f$;

-- ─────────── 6. drepturi: nimic pentru PUBLIC / API; scrierea bucății = scriitorul registrului, executată doar de postgres ───────────
REVOKE ALL ON FUNCTION public.fn_izo_avize_istorice_eticheta(text, integer), public.fn_izo_avize_istorice_pachete(bigint),
  public.fn_izo_avize_istorice_legaturi(bigint), public.fn_izo_avize_istorice_canonic(uuid), public.fn_izo_avize_istorice_abateri(uuid, bigint),
  public.fn_izo_avize_istorice_previzualizare(uuid), public.fn_izo_avize_istorice_tinta(uuid, bigint, text),
  public.fn_izo_avize_istorice_scrie(uuid, bigint, text), public.fn_izo_avize_istorice_aplica(uuid, text),
  public.fn_izo_avize_istorice_revino(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
-- ținta (owner postgres) o cheamă scriitorul: singurul drept nou al scriitorului
GRANT EXECUTE ON FUNCTION public.fn_izo_avize_istorice_tinta(uuid, bigint, text) TO izo_registru_writer;
DO $proprietar$
BEGIN
  -- ca 20261120a (puntea privată a avizului): CREATE pe schemă doar cât durează schimbarea owner-ului; EXECUTE îl dă owner-ul nou, doar lui postgres
  GRANT CREATE ON SCHEMA public TO izo_registru_writer;
  ALTER FUNCTION public.fn_izo_avize_istorice_scrie(uuid, bigint, text) OWNER TO izo_registru_writer;
  REVOKE CREATE ON SCHEMA public FROM izo_registru_writer;
  SET LOCAL ROLE izo_registru_writer;
  GRANT EXECUTE ON FUNCTION public.fn_izo_avize_istorice_scrie(uuid, bigint, text) TO postgres;
  RESET ROLE;
  IF has_schema_privilege('izo_registru_writer', 'public', 'CREATE') OR current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270229f: CREATE ramas la writer sau rolul nerestabilit';
  END IF;
END $proprietar$;

-- ─────────── 7. ștampilele porților, calculate după ultima schimbare ───────────
DO $stampile$
BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $stampile$;

DO $post$
BEGIN
  -- tabelele: RLS activ, fără politici, niciun drept în afara owner-ului postgres
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.oid IN ('public.izo_avize_istorice_loturi'::regclass, 'public.izo_avize_istorice_contoare'::regclass,
                                                      'public.izo_avize_istorice_randuri'::regclass)
              AND (NOT c.relrowsecurity OR pg_get_userbyid(c.relowner) IS DISTINCT FROM 'postgres'
                   OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)
                   OR EXISTS (SELECT 1 FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a WHERE a.grantee = 0 OR pg_get_userbyid(a.grantee) <> 'postgres'))) THEN
    RAISE EXCEPTION '20270229f post: staging cu RLS / drepturi / politici neasteptate';
  END IF;
  -- funcțiile: 10, cale fixă, owner-ul și DEFINER-ul cerute, EXECUTE doar postgres (+ scriitorul: owner la scrie, apelant la tinta)
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_izo\_avize\_istorice\_%') <> 10
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_izo\_avize\_istorice\_%'
                 AND (NOT ('search_path=public, pg_temp' = ANY (p.proconfig))
                      OR pg_get_userbyid(p.proowner) IS DISTINCT FROM CASE WHEN p.proname = 'fn_izo_avize_istorice_scrie' THEN 'izo_registru_writer' ELSE 'postgres' END
                      OR p.prosecdef IS DISTINCT FROM (p.proname IN ('fn_izo_avize_istorice_tinta','fn_izo_avize_istorice_scrie','fn_izo_avize_istorice_aplica','fn_izo_avize_istorice_revino'))
                      OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                                  WHERE a.grantee = 0 OR (pg_get_userbyid(a.grantee) NOT IN ('postgres', pg_get_userbyid(p.proowner))
                                                          AND NOT (p.proname = 'fn_izo_avize_istorice_tinta' AND pg_get_userbyid(a.grantee) = 'izo_registru_writer')))
                      OR (p.proname = 'fn_izo_avize_istorice_tinta' AND NOT has_function_privilege('izo_registru_writer', p.oid, 'EXECUTE'))
                      OR NOT has_function_privilege('postgres', p.oid, 'EXECUTE')
                      OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
                      OR has_function_privilege('service_role', p.oid, 'EXECUTE'))) THEN
    RAISE EXCEPTION '20270229f post: functiile nu sunt cum trebuie (owner / DEFINER / cale / EXECUTE)';
  END IF;
  -- nicio dată scrisă de migrare
  IF EXISTS (SELECT 1 FROM public.izo_avize_istorice_loturi) OR EXISTS (SELECT 1 FROM public.magazie_bucati_evenimente e WHERE e.document_tip = 'izo_aviz_istoric') THEN
    RAISE EXCEPTION '20270229f post: date neasteptate';
  END IF;
  -- POST: porțile verzi după ștampile
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION '20270229f: porti invalide dupa migrare: %', public.fn_izo_porti_lipsa(); END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270229f_izometrie_avize_istorice:' || txid_current() THEN RAISE EXCEPTION '20270229f: garda finala invalida'; END IF;
END $post$;
