-- Version 20270303100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   <manifestul .l15.tsv> (ritualul porților Izometrie: PRE + POST + cele 5 ștampile nu încap în plafonul standard; ca 20270229f).
-- 20270303a — Izometrie / avize istorice (A155): regula B acceptă un pachet de lansare APROBAT doar când tronsonul pachetului = tronsonul-țintă
--   al corecturii (decizia owner-ului 19.12.2026). Cazul: pachetul 62 (T12) a fost aprobat pe 18.12 15:42, după extrasul din 14:27; 90 de bucăți
--   din lotul B (T13 → T12) sunt în el. Înainte: la B orice pachet ne-ciornă = abaterea „pachet_aprobat”. Acum: „pachet_aprobat” doar pentru un
--   pachet care nu e ciornă și NU e (aprobat ȘI pe tronsonul-țintă) — deci trimis / lansat / respins / alt status, sau aprobat pe alt tronson
--   (acesta e prins oricum și de „pachet_alt_tronson”). Lotul A neschimbat; restul abaterilor neschimbate. Aceeași regulă în generator
--   (paw-data) și în src/lib/izoAvizeIstorice.js (paritate, L19).
--   CREATE OR REPLACE pe fn_izo_avize_istorice_abateri (folosită de previzualizare, aplicare și țintă): corpul identic cu 20270229f în afara
--   condiției și a comentariului (md5 corp 40cad776… → 7e512a4a…). Porțile Izometrie verzi înainte și după.
-- Revenire: supabase/revenire/20270303a_izometrie_avize_b_pachet_aprobat_ROLLBACK.sql (corpul 20270229f).
-- Tranzacția o deschide runner-ul; fișierul nu are BEGIN / COMMIT.
DO $garda$
DECLARE v_plafon text;
BEGIN
 IF current_user IS DISTINCT FROM 'postgres' OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270303a_izometrie_avize_b_pachet_aprobat:' || txid_current() THEN RAISE EXCEPTION '20270303a: garda start invalida'; END IF;
 IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN RAISE EXCEPTION '20270303a: armare persistenta'; END IF;
 IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270303a: necesita PG17 si READ COMMITTED'; END IF;
 SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
 IF v_plafon IS DISTINCT FROM '15000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN RAISE EXCEPTION '20270303a: plafon invalid'; END IF;
 PERFORM set_config('search_path','public, pg_temp',true);
 IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace=pg_my_temp_schema() AND c.relkind='r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$' AND c.xmin::text=(txid_current()%4294967296)::text AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation=c.oid AND l.pid=pg_backend_pid() AND l.granted)) THEN RAISE EXCEPTION '20270303a: AMPRENTA_GLOBALA_LIPSA'; END IF;
 -- PRE: porțile Izometrie verzi ÎNAINTEA primei schimbări (funcția e în perimetrul registrului)
 IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION '20270303a: porti invalide inainte: %', public.fn_izo_porti_lipsa(); END IF;
END $garda$;

-- starea verificată ÎNAINTEA lock-ului (ca la 20270302d): corp, proprietar, INVOKER, cale, drepturi, amprenta atributelor rescrise de CREATE OR REPLACE;
-- apoi lock-ul pe obiect (ALTER … OWNER TO proprietarul actual, deja verificat = postgres) și reverificarea cu același xmin
DO $pre$ DECLARE v_xmin xid; v_xmin2 xid;
BEGIN
  SELECT p.xmin INTO v_xmin FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_izo_avize_istorice_abateri(uuid,bigint)')
     AND md5(p.prosrc) = '40cad7761497d3b99a68b3303c23c2cf' AND pg_get_userbyid(p.proowner) = 'postgres' AND NOT p.prosecdef
     AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND coalesce(p.proacl::text, '-') = '{postgres=X/postgres}'
     AND md5((SELECT concat_ws('|', l.lanname, p.provolatile::text, p.proisstrict::text, p.proparallel::text, p.procost::text, p.prorows::text, p.proleakproof::text, p.prokind::text, p.proretset::text, p.prorettype::regtype::text, p.proargtypes::regtype[]::text, coalesce(p.proargnames::text, ''), coalesce(p.proargmodes::text, ''), coalesce(pg_get_expr(p.proargdefaults, 0), ''), p.prosupport::text) FROM pg_language l WHERE l.oid = p.prolang)) = '2ea0a38c9f12b479696cc63a2c8e115a';
  IF v_xmin IS NULL THEN
    RAISE EXCEPTION '20270303a: fn_izo_avize_istorice_abateri nu e cea asteptata (md5 %) — nimic schimbat',
      (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.fn_izo_avize_istorice_abateri(uuid,bigint)'));
  END IF;
  ALTER FUNCTION public.fn_izo_avize_istorice_abateri(uuid, bigint) OWNER TO postgres;
  SELECT p.xmin INTO v_xmin2 FROM pg_proc p WHERE p.oid = 'public.fn_izo_avize_istorice_abateri(uuid,bigint)'::regprocedure
     AND md5(p.prosrc) = '40cad7761497d3b99a68b3303c23c2cf' AND pg_get_userbyid(p.proowner) = 'postgres' AND NOT p.prosecdef
     AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND coalesce(p.proacl::text, '-') = '{postgres=X/postgres}'
     AND md5((SELECT concat_ws('|', l.lanname, p.provolatile::text, p.proisstrict::text, p.proparallel::text, p.procost::text, p.prorows::text, p.proleakproof::text, p.prokind::text, p.proretset::text, p.prorettype::regtype::text, p.proargtypes::regtype[]::text, coalesce(p.proargnames::text, ''), coalesce(p.proargmodes::text, ''), coalesce(pg_get_expr(p.proargdefaults, 0), ''), p.prosupport::text) FROM pg_language l WHERE l.oid = p.prolang)) = '2ea0a38c9f12b479696cc63a2c8e115a';
  IF v_xmin2 IS DISTINCT FROM v_xmin THEN
    RAISE EXCEPTION '20270303a: fn_izo_avize_istorice_abateri s-a schimbat intre verificare si lock (xmin % -> %) — nimic schimbat', v_xmin, v_xmin2;
  END IF;
END $pre$;

CREATE OR REPLACE FUNCTION public.fn_izo_avize_istorice_abateri(p_lot uuid, p_bucata bigint DEFAULT NULL) RETURNS TABLE (o_ordine integer, o_bucata_id bigint, o_abatere text)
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
    -- pachetele: exact cele așteptate; toate pe tronsonul țintă (altfel bucata ar rămâne într-un pachet de pe alt tronson); la B: ciorne SAU
    -- pachete APROBATE de pe tronsonul-țintă al corecturii (decizia owner-ului 19.12.2026, 20270303a: pachetul 62 / T12, aprobat 18.12 după
    -- extras); orice alt status (trimis / lansat / respins …) sau un pachet aprobat de pe alt tronson exclude bucata
    v_pach := public.fn_izo_avize_istorice_pachete(v_b.id);
    IF v_pach IS DISTINCT FROM v_r.pachete_asteptate THEN v_ab := v_ab || 'pachete'::text; END IF;
    IF v_pach <> '-' THEN
      IF EXISTS (SELECT 1 FROM unnest(string_to_array(v_pach, ';')) x(p) WHERE split_part(x.p, ':', 2)::bigint IS DISTINCT FROM v_r.tronson_nou) THEN
        v_ab := v_ab || 'pachet_alt_tronson'::text;
      END IF;
      IF v_l.tip = 'B' AND EXISTS (SELECT 1 FROM unnest(string_to_array(v_pach, ';')) x(p)
                                    WHERE split_part(x.p, ':', 3) <> 'draft'
                                      AND NOT (split_part(x.p, ':', 3) = 'aprobat' AND split_part(x.p, ':', 2)::bigint = v_r.tronson_nou)) THEN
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

-- ritualul porților (docs/izometrie/PORTI_REGULA.md): ștampilele CALCULATE după ultima schimbare, toate cinci, apoi POST
DO $stampile$
BEGIN
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
END $stampile$;

DO $post$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_izo_avize_istorice_abateri(uuid,bigint)'::regprocedure
     AND md5(p.prosrc) = '7e512a4a1187ef752e49d882a14d70a5' AND pg_get_userbyid(p.proowner) = 'postgres' AND NOT p.prosecdef
     AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND coalesce(p.proacl::text, '-') = '{postgres=X/postgres}'
     AND md5((SELECT concat_ws('|', l.lanname, p.provolatile::text, p.proisstrict::text, p.proparallel::text, p.procost::text, p.prorows::text, p.proleakproof::text, p.prokind::text, p.proretset::text, p.prorettype::regtype::text, p.proargtypes::regtype[]::text, coalesce(p.proargnames::text, ''), coalesce(p.proargmodes::text, ''), coalesce(pg_get_expr(p.proargdefaults, 0), ''), p.prosupport::text) FROM pg_language l WHERE l.oid = p.prolang)) = '2ea0a38c9f12b479696cc63a2c8e115a') THEN
    RAISE EXCEPTION '20270303a post: fn_izo_avize_istorice_abateri (corp / proprietar / cale / drepturi / atribute)';
  END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270303a post: porti Izometrie invalide: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270303a_izometrie_avize_b_pachet_aprobat:' || txid_current() THEN
    RAISE EXCEPTION '20270303a: garda finala invalida';
  END IF;
END $post$;
