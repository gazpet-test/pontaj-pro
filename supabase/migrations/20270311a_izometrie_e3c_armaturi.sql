-- Version 20270311100000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270311a_izometrie_e3c_armaturi.l15.tsv (manifestul generat pe clonă, docs/LIVRARE_L15_V2.md §5). Plafonul EXTINS, ca 20270229f /
--   20270303a: porțile Izometrie (PRE + POST, ~2,6 s / apel pe producție) + cele 5 ștampile + paritatea hash-urilor nu încap în 5000 ms.
-- 20270311a — Izometrie E3c: documente de intrare pentru armături / fitinguri pe cantitate (docs/izometrie/E3C_ARMATURI_DESIGN.md r4 + limitele
--   R7 / R8 acceptate de owner, 22.12.2026; D1–D4 = a). Materialele beneficiarului de la stațiile de robinete intră prin „Documente de intrare”, pe
--   al treilea șablon, aviz_armaturi:
--   * izo_documente_intrare.sablon: CHECK-ul cu 3 valori;
--   * izo_documente_intrare_randuri: coloanele tip_material_id (FK magazie_tipuri_material) / dn (6–2000) / clasa (≤ 40) / actionare (≤ 60), nule pe
--     șabloanele vechi; izo_doc_rand_o_bucata (cantitate = 1) și NOT NULL pe serie se ÎNLOCUIESC cu garda rândului (fn_izo_doc_rand_garda_sablon, care
--     citește șablonul părintelui sub lock); local rămâne CHECK-ul strict cantitate ≥ 1; INSERT pe coloanele noi pentru izo_doc_editor;
--   * fn_izo_tip_armatura — SINGURA definiție (L19) a tipurilor permise (cheile din design, active) și a celor cu serie obligatorie (D1);
--   * evenimentul intrare_aviz_armaturi (CHECK + ux_magbuc_ev_doc_intrare); harta șablon → eveniment / tip_cod fără ramuri ELSE (R6);
--   * fn_izo_doc_salveaza (E3b) / _blocante / _avertismente (R7) / _bucata_asteptata / _confirma (R1') / _pv (R3'') / _hash + fn_izo_doc_instantaneu
--     (R5: proiecția veche OCTET CU OCTET) / fn_izo_eveniment_asteptat / fn_izo_garda_receptie (E3b) / fn_izo_garda_bucati (R1'');
--   * R4: refuz explicit pe tip alt în scriitorii finali fn_izo_iesire_intern, fn_izo_iesire_cu_aviz, fn_izo_birou_fapt, fn_izo_taiere_fapt
--     (inventarul din catalog: funcțiile care fac UPDATE pe magazie_bucati.stare / locatie_tip) ȘI la intrările care validează bucata înaintea lor
--     (r2, Jakarinos r1): declarația din teren fn_izo_teren_op (montaj / tăiere, prin fn_izo_sync_push), capetele de sudură fn_izo_sudura_decl,
--     simularea aprobării fn_izo_lot_efecte (fn_izo_aproba și previzualizarea fn_izo_aprobare_intern); restul — garda centrală R1'';
--   * ux_magbuc_izo_alt: unicitatea GLOBALĂ (serie canonică + tip) pe bucățile alt cu serie, neanulate; preflight pe date: 0 bucăți alt.
--   fn_izo_miscare_asteptata rămâne neschimbată (mișcarea pe bucata_id, ca azi). Corecturile E3b pe alt: niciuna (R8, fn_izo_coloane_corectabile('alt')
--   rămâne goală). Migrarea NU scrie date. Paritatea R5 (hash-ul și instantaneul fiecărui document existent, calculate ÎNAINTE cu corpurile vechi și
--   DUPĂ cu cele noi, identice) e postcondiție.
-- Revenire: supabase/revenire/20270311a_izometrie_e3c_armaturi_ROLLBACK.sql (refuză cât există documente aviz_armaturi / bucăți alt).
-- Tranzacția o deschide runner-ul; fișierul nu are BEGIN / COMMIT. Ritualul porților (docs/izometrie/PORTI_REGULA.md): PRE verde → schimbarea →
--   cele 5 ștampile calculate → POST verde.
DO $garda$
DECLARE v_plafon text;
BEGIN
 IF current_user IS DISTINCT FROM 'postgres' OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270311a_izometrie_e3c_armaturi:' || txid_current() THEN RAISE EXCEPTION '20270311a: garda start invalida'; END IF;
 IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN RAISE EXCEPTION '20270311a: armare persistenta'; END IF;
 IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270311a: necesita PG17 si READ COMMITTED'; END IF;
 SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
 IF v_plafon IS DISTINCT FROM '15000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN RAISE EXCEPTION '20270311a: plafon invalid'; END IF;
 PERFORM set_config('lock_timeout', '100ms', true);
 PERFORM set_config('search_path', 'public, pg_temp', true);
 IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace=pg_my_temp_schema() AND c.relkind='r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$' AND c.xmin::text=(txid_current()%4294967296)::text AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation=c.oid AND l.pid=pg_backend_pid() AND l.granted)) THEN RAISE EXCEPTION '20270311a: AMPRENTA_GLOBALA_LIPSA'; END IF;
 -- PRE: porțile Izometrie verzi ÎNAINTEA primei schimbări (și înaintea oricărei instrucțiuni care numește registrul)
 IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN RAISE EXCEPTION '20270311a: porti invalide inainte: %', public.fn_izo_porti_lipsa(); END IF;
END $garda$;

-- L14 / L06: lock-urile ÎNAINTEA verificărilor pe date, toate NOWAIT (o recepție / ieșire în curs = refuz, nimic schimbat), în ordinea fixă:
-- documentele (antet → rânduri) → evenimentele → tipurile de material (ținta FK-ului nou) → registrul (SHARE: niciun rând nou între preflight și index)
LOCK TABLE public.izo_documente_intrare, public.izo_documente_intrare_randuri IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.magazie_bucati_evenimente IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.magazie_tipuri_material IN SHARE ROW EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.magazie_bucati IN SHARE MODE NOWAIT;

-- starea verificată ÎNAINTEA schimbării: catalogul exact (cel de pe clonă = producția), datele, rolurile; apoi, pentru FIECARE funcție redefinită,
-- garda ÎNAINTEA lock-ului (corp, proprietar, DEFINER, cale, drepturi, amprenta atributelor), lock-ul (ALTER … OWNER TO proprietarul existent) și
-- recitirea cu același xmin (ca 20270303a); la final fotografia R5 (hash + instantaneu, cu corpurile vechi) într-un GUC al tranzacției
DO $pre$
DECLARE v_f record; v_xmin xid; v_xmin2 xid; v_n bigint;
BEGIN
  -- obiectele noi nu există încă
  IF to_regprocedure('public.fn_izo_tip_armatura(integer)') IS NOT NULL OR to_regprocedure('public.fn_izo_doc_rand_garda_sablon()') IS NOT NULL
     OR to_regclass('public.ux_magbuc_izo_alt') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.izo_documente_intrare_randuri'::regclass AND g.tgname = 'trg_izo_doc_rand_sablon')
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.izo_documente_intrare_randuri'::regclass AND a.attnum > 0 AND NOT a.attisdropped
                 AND a.attname IN ('tip_material_id', 'dn', 'clasa', 'actionare')) THEN
    RAISE EXCEPTION '20270311a: obiectele E3c exista deja';
  END IF;
  -- definițiile EXACTE pe care migrarea le înlocuiește (revenirea le repune identic)
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.izo_documente_intrare'::regclass AND c.conname = 'izo_documente_intrare_sablon_check')
       IS DISTINCT FROM 'CHECK ((sablon = ANY (ARRAY[''aviz_teava''::text, ''lista_ambalare_curbe''::text])))'
     OR (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.izo_documente_intrare_randuri'::regclass AND c.conname = 'izo_doc_rand_o_bucata')
       IS DISTINCT FROM 'CHECK (((cantitate IS NULL) OR (cantitate = 1)))'
     OR (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.izo_documente_intrare_randuri'::regclass AND c.conname = 'izo_documente_intrare_randuri_serie_check')
       IS DISTINCT FROM 'CHECK (((char_length(btrim(serie)) >= 1) AND (char_length(btrim(serie)) <= 60)))'
     OR (SELECT a.attnotnull FROM pg_attribute a WHERE a.attrelid = 'public.izo_documente_intrare_randuri'::regclass AND a.attname = 'serie') IS NOT TRUE
     OR (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.magazie_bucati_evenimente'::regclass AND c.conname = 'magazie_bucati_evenimente_tip_check')
       IS DISTINCT FROM 'CHECK ((tip = ANY (ARRAY[''sold_initial''::text, ''intrare_aviz''::text, ''gasit''::text, ''iesire_tranzit''::text, ''livrare''::text, ''retur_fizic''::text, ''confirmare_primire_depozit''::text, ''mutare_tronson''::text, ''taiere''::text, ''montaj''::text, ''demontaj''::text, ''deseu''::text, ''pierdut''::text, ''inventar_ajustare''::text, ''corectie''::text, ''corectie_radacina''::text, ''storno''::text, ''intrare_lista_ambalare''::text, ''receptie_pv''::text, ''carantina_intrare''::text, ''carantina_iesire''::text, ''storno_partial''::text])))'
     OR (SELECT pg_get_indexdef(i.oid) FROM pg_class i WHERE i.oid = to_regclass('public.ux_magbuc_ev_doc_intrare'))
       IS DISTINCT FROM 'CREATE UNIQUE INDEX ux_magbuc_ev_doc_intrare ON public.magazie_bucati_evenimente USING btree (document_id) WHERE ((document_tip = ''doc_intrare''::text) AND (tip = ANY (ARRAY[''intrare_aviz''::text, ''intrare_lista_ambalare''::text])))' THEN
    RAISE EXCEPTION '20270311a: CHECK-urile / indexul de inlocuit nu sunt cele asteptate (sablon / rand / serie / eveniment / ux_magbuc_ev_doc_intrare) — nimic schimbat';
  END IF;
  -- dependențele citite de funcțiile noi (tipurile de material) și rolurile proprietare (postgres le poate prelua: SET, fără INHERIT; fără CREATE)
  IF EXISTS (SELECT 1 FROM (VALUES ('id','integer'), ('cheie','text'), ('nume','text'), ('um_implicit','text'), ('activ','boolean')) c(col, tip)
             WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'magazie_tipuri_material'
                                 AND i.column_name = c.col AND i.data_type = c.tip))
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['izo_doc_editor', 'izo_receptie_writer', 'izo_montaj_writer', 'izo_teren_editor']) r(n)
                 WHERE NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = r.n::regrole AND m.member = 'postgres'::regrole AND m.set_option AND NOT m.inherit_option)
                    OR has_schema_privilege(r.n, 'public', 'CREATE')) THEN
    RAISE EXCEPTION '20270311a: dependente lipsa (magazie_tipuri_material) sau rolurile proprietare nu sunt cele asteptate';
  END IF;
  -- preflight pe date (sub lock-urile de mai sus): zero bucăți alt (indexul nou și garda R1'' pornesc de la zero), zero documente pe șablonul nou
  SELECT count(*) INTO v_n FROM public.magazie_bucati b WHERE b.tip_cod = 'alt';
  IF v_n > 0 THEN RAISE EXCEPTION '20270311a: % bucati alt exista deja in registru (asteptat 0) — decizie a owner-ului inainte; nimic schimbat', v_n; END IF;
  IF EXISTS (SELECT 1 FROM public.izo_documente_intrare d WHERE d.sablon NOT IN ('aviz_teava', 'lista_ambalare_curbe')) THEN
    RAISE EXCEPTION '20270311a: documente pe un sablon necunoscut — nimic schimbat';
  END IF;
  -- funcțiile redefinite: corp (md5 prosrc), proprietar, DEFINER, cale, drepturi, atribute — verificate înaintea lock-ului, apoi lock + recitire
  FOR v_f IN SELECT * FROM (VALUES
      ('public.fn_izo_doc_salveaza(bigint,bigint,jsonb,jsonb,jsonb)', 'e39904cb5eadfc63c6406b8b470368bf', 'izo_doc_editor', true, '{izo_doc_editor=X/izo_doc_editor,authenticated=X/izo_doc_editor}', 'e6be4d51e76213f92acae2ff795ef530'),
      ('public.fn_izo_doc_blocante(bigint)', 'f6b7e18cb51a2ac9010245ae0a427f88', 'postgres', false, '{postgres=X/postgres,izo_doc_editor=X/postgres,izo_receptie_writer=X/postgres}', '0c342127fc29345448d09998c2ee04f5'),
      ('public.fn_izo_doc_avertismente(bigint)', '451558dd4ac4fb56fc8918918fbd7219', 'postgres', false, '{postgres=X/postgres,izo_doc_editor=X/postgres,izo_receptie_writer=X/postgres}', 'de87b94cfcf072b6da51d63b9638d7d1'),
      ('public.fn_izo_doc_bucata_asteptata(bigint,integer)', '82331113abe59530c43601a929915f60', 'postgres', false, '{postgres=X/postgres,izo_receptie_writer=X/postgres}', 'd1a3269ddd076b5a3d6d19ce64a4f0ca'),
      ('public.fn_izo_doc_confirma(bigint,bigint,text)', 'e6bd8423315ca111be6c2afa99f837ce', 'izo_receptie_writer', true, '{izo_receptie_writer=X/izo_receptie_writer,authenticated=X/izo_receptie_writer}', '2086131a24000d7f8cb83d0917d1c997'),
      ('public.fn_izo_doc_pv(bigint,bigint,text,date)', '948786e9dbc4ce009ec15cb360168c23', 'izo_receptie_writer', true, '{izo_receptie_writer=X/izo_receptie_writer,authenticated=X/izo_receptie_writer}', 'bad4641470075c83618d7143e6edd2b9'),
      ('public.fn_izo_doc_hash(bigint)', '9a63b53de19b7205e62508fea86c1517', 'postgres', false, '{postgres=X/postgres,izo_doc_editor=X/postgres,izo_receptie_writer=X/postgres,izo_cor_editor=X/postgres,izo_corectie_writer=X/postgres}', '9560d98b721c8414dea83c748fe4fe45'),
      ('public.fn_izo_doc_instantaneu(bigint)', 'b68a0221c462246377b612bfe89372b6', 'postgres', false, '{postgres=X/postgres,izo_doc_editor=X/postgres}', 'de87b94cfcf072b6da51d63b9638d7d1'),
      ('public.fn_izo_eveniment_asteptat(text,bigint,bigint,text)', '6e9ae3deacb20d5397b82276c63d9340', 'postgres', false, '{postgres=X/postgres,izo_receptie_writer=X/postgres}', 'bd1fb56e7ae4f9bad69dd20952001f07'),
      ('public.fn_izo_garda_receptie(text,text,jsonb,jsonb)', '7f2b385f0308a7c3ed067f5d662a0724', 'postgres', false, '{postgres=X/postgres,izo_receptie_writer=X/postgres}', '30a9e2855141faedcd608db65a9cb0e8'),
      ('public.fn_izo_garda_bucati()', '79c1a8d38f83ef03eae0cccd44637320', 'postgres', false, '{postgres=X/postgres}', '2418c0460155ffd7f99175b6a1f3852f'),
      ('public.fn_izo_iesire_intern(uuid,integer,bigint,bigint[],text,date)', '5bd014cb48c161784e00989d92ea048c', 'izo_montaj_writer', true, '{izo_montaj_writer=X/izo_montaj_writer}', 'd77cbdb09940107303156797e3e7ae0e'),
      ('public.fn_izo_iesire_cu_aviz(uuid,integer,bigint,bigint[],date,integer,text,boolean,integer,text,jsonb)', '559542328c6b41803cb7b6499ac50ce2', 'postgres', true, '{postgres=X/postgres,authenticated=X/postgres}', '3c6ee2e9c56797c424168a2e2579fc15'),
      ('public.fn_izo_birou_fapt(bigint,text,text,bigint,integer,uuid,text,timestamp with time zone,text)', '4df7cab3a1cc903c92183d72fb352a92', 'izo_montaj_writer', true, '{izo_montaj_writer=X/izo_montaj_writer,postgres=X/izo_montaj_writer}', 'e2f2946475a7227e4205a7fcdaf0bc73'),
      ('public.fn_izo_taiere_fapt(bigint)', '091da1832afd561e23735a5be902f21d', 'izo_montaj_writer', true, '{izo_montaj_writer=X/izo_montaj_writer,postgres=X/izo_montaj_writer}', '7adb9891c83260175fe15d259615d67b'),
      ('public.fn_izo_teren_op(uuid,jsonb,jsonb,bigint,text,public.izo_fronturi)', 'ff42dec2708ff8fd88513829459189c3', 'izo_teren_editor', true, '{izo_teren_editor=X/izo_teren_editor}', '97ec20bcc40d94ba0ecb9c14ec138a83'),
      ('public.fn_izo_sudura_decl(bigint)', 'c155506eccb338458bc4af6fd4264ae3', 'izo_teren_editor', true, '{izo_teren_editor=X/izo_teren_editor}', '78815560831ee17db9ad77e4706b5c2b'),
      ('public.fn_izo_lot_efecte(bigint[])', '0f4c356686f4641f1bff601bed7c2e06', 'izo_montaj_writer', true, '{izo_montaj_writer=X/izo_montaj_writer}', '2f64f79088bff36c94e1f475c19d00b2')
    ) x(sig, corp, owner, definer, acl, atribute) LOOP
    SELECT p.xmin INTO v_xmin FROM pg_proc p WHERE p.oid = to_regprocedure(v_f.sig)
       AND md5(p.prosrc) = v_f.corp AND pg_get_userbyid(p.proowner) = v_f.owner AND p.prosecdef = v_f.definer
       AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND coalesce(p.proacl::text, '-') = v_f.acl
       AND md5((SELECT concat_ws('|', l.lanname, p.provolatile::text, p.proisstrict::text, p.proparallel::text, p.procost::text, p.prorows::text, p.proleakproof::text, p.prokind::text, p.proretset::text, p.prorettype::regtype::text, p.proargtypes::regtype[]::text, coalesce(p.proargnames::text, ''), coalesce(p.proargmodes::text, ''), coalesce(pg_get_expr(p.proargdefaults, 0), ''), p.prosupport::text) FROM pg_language l WHERE l.oid = p.prolang)) = v_f.atribute;
    IF v_xmin IS NULL THEN
      RAISE EXCEPTION '20270311a: % nu e cea asteptata (md5 corp %) — nimic schimbat', v_f.sig, (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_f.sig));
    END IF;
    -- lock-ul pe obiect: ALTER … OWNER TO proprietarul existent (deja verificat) — fără schimbare de rând, doar AccessExclusiveLock pe funcție
    EXECUTE format('ALTER FUNCTION %s OWNER TO %I', v_f.sig::regprocedure, v_f.owner);
    SELECT p.xmin INTO v_xmin2 FROM pg_proc p WHERE p.oid = v_f.sig::regprocedure
       AND md5(p.prosrc) = v_f.corp AND pg_get_userbyid(p.proowner) = v_f.owner AND p.prosecdef = v_f.definer
       AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND coalesce(p.proacl::text, '-') = v_f.acl
       AND md5((SELECT concat_ws('|', l.lanname, p.provolatile::text, p.proisstrict::text, p.proparallel::text, p.procost::text, p.prorows::text, p.proleakproof::text, p.prokind::text, p.proretset::text, p.prorettype::regtype::text, p.proargtypes::regtype[]::text, coalesce(p.proargnames::text, ''), coalesce(p.proargmodes::text, ''), coalesce(pg_get_expr(p.proargdefaults, 0), ''), p.prosupport::text) FROM pg_language l WHERE l.oid = p.prolang)) = v_f.atribute;
    IF v_xmin2 IS DISTINCT FROM v_xmin THEN
      RAISE EXCEPTION '20270311a: % s-a schimbat intre verificare si lock (xmin % -> %) — nimic schimbat', v_f.sig, v_xmin, v_xmin2;
    END IF;
  END LOOP;
  -- R5: fotografia ÎNAINTE (corpurile vechi), pe TOATE documentele, sub lock-ul ACCESS EXCLUSIVE de mai sus: hash, instantaneu, hash-ul persistat
  PERFORM set_config('izo.e3c_paritate', (SELECT count(*)::text || ':' || coalesce(md5(string_agg(d.id::text || '|' || coalesce(public.fn_izo_doc_hash(d.id), '~')
      || '|' || coalesce(md5(public.fn_izo_doc_instantaneu(d.id)::text), '~') || '|' || coalesce(d.hash_confirmat, '~'), chr(10) ORDER BY d.id)), '-')
    FROM public.izo_documente_intrare d), true);
END $pre$;

-- ─────────── 1. schema: șablonul, coloanele rândului, constrângerile condiționate, evenimentul, unicitatea alt ───────────
ALTER TABLE public.izo_documente_intrare DROP CONSTRAINT izo_documente_intrare_sablon_check;
ALTER TABLE public.izo_documente_intrare ADD CONSTRAINT izo_documente_intrare_sablon_check
  CHECK (sablon = ANY (ARRAY['aviz_teava'::text, 'lista_ambalare_curbe'::text, 'aviz_armaturi'::text]));
-- coloanele noi (D4 = a: pe rândul documentului; pe bucată ajung în atribute), nule pe șabloanele vechi (garda rândului)
ALTER TABLE public.izo_documente_intrare_randuri
  ADD COLUMN tip_material_id integer CONSTRAINT izo_doc_rand_tip_material_fkey REFERENCES public.magazie_tipuri_material(id) ON DELETE RESTRICT,
  ADD COLUMN dn integer CONSTRAINT izo_doc_rand_dn_check CHECK (dn IS NULL OR dn BETWEEN 6 AND 2000),
  ADD COLUMN clasa text CONSTRAINT izo_doc_rand_clasa_check CHECK (clasa IS NULL OR (char_length(clasa) <= 40 AND clasa ~ '[^[:space:]]')),
  ADD COLUMN actionare text CONSTRAINT izo_doc_rand_actionare_check CHECK (actionare IS NULL OR (char_length(actionare) <= 60 AND actionare ~ '[^[:space:]]'));
-- R9': „un rând = o bucată” și seria obligatorie devin condiționate de șablon (garda rândului); local rămâne strict ce nu depinde de părinte
ALTER TABLE public.izo_documente_intrare_randuri DROP CONSTRAINT izo_doc_rand_o_bucata;
ALTER TABLE public.izo_documente_intrare_randuri ADD CONSTRAINT izo_doc_rand_cantitate_check CHECK (cantitate IS NULL OR cantitate >= 1);
ALTER TABLE public.izo_documente_intrare_randuri ALTER COLUMN serie DROP NOT NULL;
-- editorul draftului scrie coloanele noi (ca pe celelalte coloane ale rândului: doar INSERT; rândurile se înlocuiesc integral)
GRANT INSERT (tip_material_id, dn, clasa, actionare) ON TABLE public.izo_documente_intrare_randuri TO izo_doc_editor;
-- R6: tipul nou de eveniment (CHECK + indexul unic al intrării documentului)
ALTER TABLE public.magazie_bucati_evenimente DROP CONSTRAINT magazie_bucati_evenimente_tip_check;
ALTER TABLE public.magazie_bucati_evenimente ADD CONSTRAINT magazie_bucati_evenimente_tip_check CHECK (tip = ANY (ARRAY['sold_initial'::text, 'intrare_aviz'::text,
  'gasit'::text, 'iesire_tranzit'::text, 'livrare'::text, 'retur_fizic'::text, 'confirmare_primire_depozit'::text, 'mutare_tronson'::text, 'taiere'::text,
  'montaj'::text, 'demontaj'::text, 'deseu'::text, 'pierdut'::text, 'inventar_ajustare'::text, 'corectie'::text, 'corectie_radacina'::text, 'storno'::text,
  'intrare_lista_ambalare'::text, 'receptie_pv'::text, 'carantina_intrare'::text, 'carantina_iesire'::text, 'storno_partial'::text, 'intrare_aviz_armaturi'::text]));
DROP INDEX public.ux_magbuc_ev_doc_intrare;
CREATE UNIQUE INDEX ux_magbuc_ev_doc_intrare ON public.magazie_bucati_evenimente USING btree (document_id)
  WHERE document_tip = 'doc_intrare'::text AND tip = ANY (ARRAY['intrare_aviz'::text, 'intrare_lista_ambalare'::text, 'intrare_aviz_armaturi'::text]);
-- R7 (cu serie): dubla recepție refuzată GLOBAL — serie canonică (= fn_izo_canon_serie(serie), coloana generată) + tip, pe bucățile alt neanulate
CREATE UNIQUE INDEX ux_magbuc_izo_alt ON public.magazie_bucati USING btree (serie_canon, tip_material_id)
  WHERE provenienta = 'beneficiar'::text AND tip_cod = 'alt'::text AND serie_canon IS NOT NULL AND stare <> 'anulata'::text;

-- ─────────── 2. funcțiile noi: tipurile permise (L19) și garda rândului (R9') ───────────
CREATE FUNCTION public.fn_izo_tip_armatura(p_tip_material integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  -- E3c (20270311a): SINGURA definiție (L19) a tipurilor permise pe aviz_armaturi — tipurile ACTIVE din lista designului (armături / fitinguri; nu țeavă,
  -- curbă sau produs de producție) — și a celor cu serie obligatorie (D1 = a: robinet, îmbinare electroizolantă). NULL = tip nepermis / inactiv /
  -- inexistent. DEFINER: scriitorii E3 nu citesc magazie_tipuri_material (ca fn_izo_tip_cod / fn_izo_tip_material). Cheile sunt oglindite în
  -- src/izoDocumenteLogica.js (TIPURI_ARMATURI / TIPURI_CU_SERIE), cu test de paritate pe textul acestei migrări.
  SELECT jsonb_build_object('id', t.id, 'cheie', t.cheie, 'nume', t.nume, 'um', t.um_implicit,
           'serie_obligatorie', t.cheie IN ('robinet', 'imbinare_electroizolanta'))
    FROM public.magazie_tipuri_material t
   WHERE t.id = p_tip_material AND t.activ IS TRUE
     AND t.cheie IN ('robinet', 'imbinare_electroizolanta', 'teu', 'weldolet', 'flansa', 'flansa_oarba', 'capac_bombat', 'prezoane', 'piulite',
                     'fitinguri', 'consumabil')
$f$;

CREATE FUNCTION public.fn_izo_doc_rand_garda_sablon() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
  -- E3c (20270311a, R9'): garda rândului dependentă de ȘABLONUL PĂRINTELUI, citit sub lock (FOR SHARE). Înlocuiește izo_doc_rand_o_bucata
  -- (cantitate = 1) și NOT NULL pe serie cu variante condiționate; CHECK-urile locale (cantitate ≥ 1, dn, clasa, actionare) rămân pe tabel.
  -- Ordinea lock-urilor (L06): documentul părinte (deja ținut FOR UPDATE de RPC-ul apelant: salveaza / confirma) → rândul curent.
  -- Un șablon neprevăzut = excepție (R6).
  DECLARE v_sablon text;
  BEGIN
    SELECT d.sablon INTO v_sablon FROM public.izo_documente_intrare d WHERE d.id = NEW.document_id FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'izo E3c: rândul % nu are document', NEW.nr_crt USING ERRCODE = '23503'; END IF;
    IF v_sablon IN ('aviz_teava', 'lista_ambalare_curbe') THEN
      IF NEW.serie IS NULL THEN
        RAISE EXCEPTION 'izo E3c: rândul %: seria e obligatorie pe %', NEW.nr_crt, v_sablon USING ERRCODE = '23502';
      END IF;
      IF NEW.cantitate IS NOT NULL AND NEW.cantitate <> 1 THEN
        RAISE EXCEPTION 'izo E3c: rândul %: un rând = o bucată pe % (cantitate 1 sau goală; izo_doc_rand_o_bucata)', NEW.nr_crt, v_sablon USING ERRCODE = '23514';
      END IF;
      IF num_nonnulls(NEW.tip_material_id, NEW.dn, NEW.clasa, NEW.actionare) > 0 THEN
        RAISE EXCEPTION 'izo E3c: rândul %: tipul / DN / clasa / acționarea sunt doar pe avizul de armături', NEW.nr_crt USING ERRCODE = '23514';
      END IF;
    ELSIF v_sablon = 'aviz_armaturi' THEN
      IF NEW.tip_material_id IS NULL THEN
        RAISE EXCEPTION 'izo E3c: rândul %: tipul materialului e obligatoriu pe avizul de armături', NEW.nr_crt USING ERRCODE = '23502';
      END IF;
      IF NEW.cantitate IS NULL THEN
        RAISE EXCEPTION 'izo E3c: rândul %: cantitatea e obligatorie pe avizul de armături', NEW.nr_crt USING ERRCODE = '23502';
      END IF;
      IF NEW.cantitate > 1 AND NEW.serie IS NOT NULL THEN
        RAISE EXCEPTION 'izo E3c: rândul %: un rând cu serie = o bucată (cantitate 1); cantitatea > 1 doar fără serie', NEW.nr_crt USING ERRCODE = '23514';
      END IF;
      IF num_nonnulls(NEW.perete_mm, NEW.lungime_doc_mm, NEW.lungime_masurata_mm, NEW.unghi_doc, NEW.unghi_masurat) > 0 THEN
        RAISE EXCEPTION 'izo E3c: rândul %: fără perete / lungime / unghi pe avizul de armături', NEW.nr_crt USING ERRCODE = '23514';
      END IF;
    ELSE
      RAISE EXCEPTION 'izo E3c: șablon neprevăzut %', v_sablon USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END $f$;
CREATE TRIGGER trg_izo_doc_rand_sablon BEFORE INSERT OR UPDATE ON public.izo_documente_intrare_randuri
  FOR EACH ROW EXECUTE FUNCTION public.fn_izo_doc_rand_garda_sablon();
-- ENABLE ALWAYS, ca celelalte trigger-e ale documentelor: trage și sub session_replication_role = replica
ALTER TABLE public.izo_documente_intrare_randuri ENABLE ALWAYS TRIGGER trg_izo_doc_rand_sablon;
REVOKE ALL ON FUNCTION public.fn_izo_tip_armatura(integer), public.fn_izo_doc_rand_garda_sablon() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_izo_tip_armatura(integer) TO izo_doc_editor, izo_receptie_writer;

-- ─────────── 3. funcțiile E3 / E3b / registru redefinite (proprietar postgres) ───────────
CREATE OR REPLACE FUNCTION public.fn_izo_doc_hash(p_doc bigint) RETURNS text
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
    -- E3c (20270311a, R5): proiecția e3-doc-v1 rămâne OCTET CU OCTET aceeași pe aviz_teava / lista_ambalare_curbe: ramură pe șablon,
    -- fără chei noi în obiectul vechi (|| '{}' lasă jsonb-ul neschimbat). aviz_armaturi are proiecția lui, cu cheile noi pe fiecare rând
    -- (tip_material_id, dn, clasa, actionare; cantitatea, seria și decizia erau deja), deosebită prin antet.sablon. Un șablon neprevăzut → NULL
    -- (fail-closed: confirmarea și garda recepției compară hash-ul).
    SELECT CASE WHEN d.sablon IN ('aviz_teava', 'lista_ambalare_curbe', 'aviz_armaturi') THEN 'e3-doc-v1:' || encode(sha256(convert_to(jsonb_build_object(
      'v', 'e3-doc-v1',
      'antet', jsonb_build_object('proiect_id', d.proiect_id, 'depozit_id', d.depozit_id, 'sablon', d.sablon,
        'furnizor', d.furnizor, 'furnizor_canon', d.furnizor_canon, 'furnizor_cif', d.furnizor_cif, 'nr_document', d.nr_document,
        'nr_document_canon', d.nr_document_canon, 'data_document', d.data_document, 'inlocuieste_document_id', d.inlocuieste_document_id,
        'motiv_inlocuire', d.motiv_inlocuire, 'observatii', d.observatii),
      'aviz', jsonb_build_object('cumparator', d.cumparator, 'transport_nr', d.transport_nr, 'nume_proiect', d.nume_proiect, 'lot', d.lot,
        'loc_livrare', d.loc_livrare, 'data_incarcare', d.data_incarcare, 'data_descarcare', d.data_descarcare, 'nr_camion', d.nr_camion),
      'lista', jsonb_build_object('factura', d.factura, 'importator', d.importator, 'destinatar', d.destinatar,
        'referinta_client', d.referinta_client, 'referinta_furnizor', d.referinta_furnizor, 'placa_camion_container', d.placa_camion_container),
      'totaluri', jsonb_build_object('total_m', round(d.total_m, 3)::text, 'total_kg', round(d.total_kg, 1)::text, 'total_bucati', d.total_bucati,
        'total_pachete', d.total_pachete, 'total_net_kg', round(d.total_net_kg, 1)::text, 'total_brut_kg', round(d.total_brut_kg, 1)::text),
      'randuri', (SELECT coalesce(jsonb_agg(jsonb_build_object(
          'nr_crt', r.nr_crt, 'serie', r.serie, 'sarja', r.sarja, 'lot', r.lot, 'specificatie', r.specificatie, 'dimensiune', r.dimensiune,
          'grad_otel', r.grad_otel, 'standard', r.standard, 'izolatie', r.izolatie, 'diametru_mm', r.diametru_mm,
          'perete_mm', round(r.perete_mm, 1)::text, 'greutate_kg', round(r.greutate_kg, 1)::text,
          'lungime_doc_mm', r.lungime_doc_mm, 'lungime_masurata_mm', r.lungime_masurata_mm, 'cod', r.cod, 'item', r.item,
          'unghi_doc', round(r.unghi_doc, 1)::text, 'unghi_masurat', round(r.unghi_masurat, 1)::text, 'cantitate', r.cantitate,
          'pachet_nr', r.pachet_nr, 'dimensiuni_cm', r.dimensiuni_cm, 'net_kg', round(r.net_kg, 1)::text, 'brut_kg', round(r.brut_kg, 1)::text,
          'decizie', r.decizie, 'motiv', r.motiv, 'observatie', r.observatie)
          || CASE WHEN d.sablon = 'aviz_armaturi' THEN jsonb_build_object('tip_material_id', r.tip_material_id, 'dn', r.dn, 'clasa', r.clasa, 'actionare', r.actionare)
             ELSE '{}'::jsonb END ORDER BY r.nr_crt), '[]'::jsonb)
        FROM public.izo_documente_intrare_randuri r WHERE r.document_id = d.id),
      'scanuri', (SELECT coalesce(jsonb_agg(jsonb_build_object('cale', s.cale, 'sha256_original', s.sha256_original,
          'sha256_pdf', s.sha256_pdf, 'marime', s.marime, 'mime', s.mime) ORDER BY s.cale), '[]'::jsonb)
        FROM public.izo_documente_scanuri s WHERE s.document_id = d.id)
    )::text, 'UTF8')), 'hex') END
    FROM public.izo_documente_intrare d WHERE d.id = p_doc
  $f$;

CREATE OR REPLACE FUNCTION public.fn_izo_doc_instantaneu(p_doc bigint) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
    -- E3c (20270311a, R5): aceeași regulă ca fn_izo_doc_hash — aviz_teava / lista_ambalare_curbe OCTET CU OCTET ca înainte (fără chei noi),
    -- aviz_armaturi cu cheile noi pe rând; un șablon neprevăzut → NULL
    SELECT CASE WHEN d.sablon IN ('aviz_teava', 'lista_ambalare_curbe', 'aviz_armaturi') THEN jsonb_build_object(
      'v', 'e3-doc-v1',
      'antet', jsonb_build_object('proiect_id', d.proiect_id, 'depozit_id', d.depozit_id, 'sablon', d.sablon,
        'furnizor', d.furnizor, 'furnizor_canon', d.furnizor_canon, 'furnizor_cif', d.furnizor_cif, 'nr_document', d.nr_document,
        'nr_document_canon', d.nr_document_canon, 'data_document', d.data_document, 'inlocuieste_document_id', d.inlocuieste_document_id,
        'motiv_inlocuire', d.motiv_inlocuire, 'observatii', d.observatii),
      'aviz', jsonb_build_object('cumparator', d.cumparator, 'transport_nr', d.transport_nr, 'nume_proiect', d.nume_proiect, 'lot', d.lot,
        'loc_livrare', d.loc_livrare, 'data_incarcare', d.data_incarcare, 'data_descarcare', d.data_descarcare, 'nr_camion', d.nr_camion),
      'lista', jsonb_build_object('factura', d.factura, 'importator', d.importator, 'destinatar', d.destinatar,
        'referinta_client', d.referinta_client, 'referinta_furnizor', d.referinta_furnizor, 'placa_camion_container', d.placa_camion_container),
      'totaluri', jsonb_build_object('total_m', round(d.total_m, 3)::text, 'total_kg', round(d.total_kg, 1)::text, 'total_bucati', d.total_bucati,
        'total_pachete', d.total_pachete, 'total_net_kg', round(d.total_net_kg, 1)::text, 'total_brut_kg', round(d.total_brut_kg, 1)::text),
      'randuri', (SELECT coalesce(jsonb_agg(jsonb_build_object(
          'nr_crt', r.nr_crt, 'serie', r.serie, 'sarja', r.sarja, 'lot', r.lot, 'specificatie', r.specificatie, 'dimensiune', r.dimensiune,
          'grad_otel', r.grad_otel, 'standard', r.standard, 'izolatie', r.izolatie, 'diametru_mm', r.diametru_mm,
          'perete_mm', round(r.perete_mm, 1)::text, 'greutate_kg', round(r.greutate_kg, 1)::text,
          'lungime_doc_mm', r.lungime_doc_mm, 'lungime_masurata_mm', r.lungime_masurata_mm, 'cod', r.cod, 'item', r.item,
          'unghi_doc', round(r.unghi_doc, 1)::text, 'unghi_masurat', round(r.unghi_masurat, 1)::text, 'cantitate', r.cantitate,
          'pachet_nr', r.pachet_nr, 'dimensiuni_cm', r.dimensiuni_cm, 'net_kg', round(r.net_kg, 1)::text, 'brut_kg', round(r.brut_kg, 1)::text,
          'decizie', r.decizie, 'motiv', r.motiv, 'observatie', r.observatie)
          || CASE WHEN d.sablon = 'aviz_armaturi' THEN jsonb_build_object('tip_material_id', r.tip_material_id, 'dn', r.dn, 'clasa', r.clasa, 'actionare', r.actionare)
             ELSE '{}'::jsonb END ORDER BY r.nr_crt), '[]'::jsonb)
        FROM public.izo_documente_intrare_randuri r WHERE r.document_id = d.id),
      'scanuri', (SELECT coalesce(jsonb_agg(jsonb_build_object('cale', s.cale, 'sha256_original', s.sha256_original,
          'sha256_pdf', s.sha256_pdf, 'marime', s.marime, 'mime', s.mime) ORDER BY s.cale), '[]'::jsonb)
        FROM public.izo_documente_scanuri s WHERE s.document_id = d.id)
    ) END
    FROM public.izo_documente_intrare d WHERE d.id = p_doc
  $f$;

CREATE OR REPLACE FUNCTION public.fn_izo_doc_blocante(p_doc bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $f$
  DECLARE d public.izo_documente_intrare; b jsonb := '[]'::jsonb; r record; v_t record; v_teava boolean; v_arm jsonb;
  BEGIN
    SELECT * INTO d FROM public.izo_documente_intrare WHERE id = p_doc;
    IF NOT FOUND THEN RETURN jsonb_build_array(jsonb_build_object('nr_crt', NULL, 'cod', 'document_inexistent', 'mesaj', 'documentul nu există')); END IF;
    -- E3c (20270311a, R6): un șablon neprevăzut = excepție (nicio ramură ELSE nu-l acoperă)
    IF d.sablon NOT IN ('aviz_teava', 'lista_ambalare_curbe', 'aviz_armaturi') THEN
      RAISE EXCEPTION 'izo E3c: șablon neprevăzut %', d.sablon USING ERRCODE = '23514';
    END IF;
    v_teava := d.sablon = 'aviz_teava';
    IF NOT EXISTS (SELECT 1 FROM public.izo_documente_intrare_randuri WHERE document_id = p_doc) THEN
      b := b || jsonb_build_object('nr_crt', NULL, 'cod', 'fara_randuri', 'mesaj', 'documentul nu are rânduri');
    END IF;
    IF d.sablon = 'aviz_armaturi' THEN
      -- E3c (20270311a, R9 / R7 / D1 = a / D2 = a): validările avizului de armături, pe fiecare rând (cele structurale le impune și garda rândului)
      FOR r IN SELECT x.*, public.fn_izo_canon_serie(x.serie) AS canon,
                      count(*) OVER (PARTITION BY public.fn_izo_canon_serie(x.serie), x.tip_material_id) AS dubluri
                 FROM public.izo_documente_intrare_randuri x WHERE x.document_id = p_doc ORDER BY x.nr_crt LOOP
        v_arm := public.fn_izo_tip_armatura(r.tip_material_id);
        IF v_arm IS NULL THEN
          b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'tip_nepermis', 'mesaj', 'tipul materialului lipsește sau nu e permis pe avizul de armături (doar armături / fitinguri active)');
        END IF;
        -- R7: o serie care devine goală după canonizare = refuz; dublura în document pe cheia indexului ux_magbuc_izo_alt (serie canonică + tip)
        IF r.serie IS NOT NULL AND coalesce(r.canon, '') = '' THEN
          b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'serie_invalida', 'mesaj', 'seria e goală după canonizare');
        ELSIF r.serie IS NOT NULL AND r.dubluri > 1 THEN
          b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'serie_dublura', 'mesaj', format('seria %s apare de mai multe ori în document pe același tip', r.serie));
        END IF;
        -- D2 = a: cantitatea întreagă ≥ 1; > 1 doar pe rândurile fără serie (un rând cu serie = o bucată)
        IF r.cantitate IS NULL OR r.cantitate < 1 THEN
          b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'cantitate_invalida', 'mesaj', 'cantitatea e obligatorie (număr întreg ≥ 1)');
        ELSIF r.cantitate > 1 AND r.serie IS NOT NULL THEN
          b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'cantitate_cu_serie', 'mesaj', 'un rând cu serie = o bucată (cantitate 1); cantitatea > 1 doar fără serie');
        END IF;
        IF num_nonnulls(r.perete_mm, r.lungime_doc_mm, r.lungime_masurata_mm, r.unghi_doc, r.unghi_masurat) > 0 THEN
          b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'campuri_nepermise', 'mesaj', 'fără perete / lungime / unghi pe avizul de armături');
        END IF;
        IF r.dn IS NOT NULL AND (r.dn < 6 OR r.dn > 2000) THEN
          b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'dn_invalid', 'mesaj', format('DN %s în afara intervalului 6–2000', r.dn));
        END IF;
        IF r.decizie <> 'primit' AND (r.motiv IS NULL OR char_length(btrim(r.motiv)) < 3) THEN
          b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'motiv_lipsa', 'mesaj', 'motivul e obligatoriu la refuz / neconformitate');
        END IF;
        IF r.decizie <> 'refuzat_la_receptie' THEN
          -- D1 = a: seria obligatorie la robinet / îmbinare electroizolantă (pe rândurile care intră în registru)
          IF (v_arm ->> 'serie_obligatorie')::boolean IS TRUE AND r.serie IS NULL THEN
            b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'serie_lipsa', 'mesaj', format('seria e obligatorie la %s', v_arm ->> 'nume'));
          END IF;
          -- R7 (cu serie): dubla recepție refuzată GLOBAL (toate proiectele), pe bucățile alt neanulate, cu EXACT expresia indexului
          -- ux_magbuc_izo_alt (serie_canon = fn_izo_canon_serie(serie), tip_material_id); arbitrul final rămâne indexul
          IF r.serie IS NOT NULL AND coalesce(r.canon, '') <> '' AND EXISTS (SELECT 1 FROM public.magazie_bucati m
               WHERE m.provenienta = 'beneficiar' AND m.tip_cod = 'alt' AND m.serie_canon IS NOT NULL AND m.stare <> 'anulata'
                 AND m.serie_canon = r.canon AND m.tip_material_id = r.tip_material_id) THEN
            b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'serie_in_registru', 'mesaj', format('seria %s există deja în registru pe același tip', r.serie));
          END IF;
        END IF;
      END LOOP;
    ELSE
    -- totalurile, cu rândurile refuzate incluse, pe valorile de DOCUMENT; r5f (#825 NO-GO): bucățile = numărul rândurilor
    -- (1 rând = 1 bucată, izo_doc_rand_o_bucata), același invariant ca nașterea din confirmare
    SELECT round(coalesce(sum(lungime_doc_mm), 0) / 1000.0, 3) AS m, round(coalesce(sum(greutate_kg), 0), 1) AS kg,
           count(*) AS buc, count(DISTINCT pachet_nr) AS pach,
           round(coalesce(sum(net_kg), 0), 1) AS net, round(coalesce(sum(brut_kg), 0), 1) AS brut
      INTO v_t FROM public.izo_documente_intrare_randuri WHERE document_id = p_doc;
    IF v_teava THEN
      IF d.total_m IS NULL OR round(d.total_m, 3) <> v_t.m THEN
        b := b || jsonb_build_object('nr_crt', NULL, 'cod', 'total_m', 'mesaj', format('total m pe document %s ≠ suma rândurilor %s', d.total_m, v_t.m));
      END IF;
      IF d.total_kg IS NOT NULL AND round(d.total_kg, 1) <> v_t.kg THEN
        b := b || jsonb_build_object('nr_crt', NULL, 'cod', 'total_kg', 'mesaj', format('total kg pe document %s ≠ suma rândurilor %s', d.total_kg, v_t.kg));
      END IF;
    ELSE
      IF d.total_bucati IS NULL OR d.total_bucati <> v_t.buc THEN
        b := b || jsonb_build_object('nr_crt', NULL, 'cod', 'total_bucati', 'mesaj', format('total bucăți pe listă %s ≠ numărul rândurilor %s', d.total_bucati, v_t.buc));
      END IF;
      IF d.total_pachete IS NOT NULL AND d.total_pachete <> v_t.pach THEN
        b := b || jsonb_build_object('nr_crt', NULL, 'cod', 'total_pachete', 'mesaj', format('total pachete pe listă %s ≠ pachetele rândurilor %s', d.total_pachete, v_t.pach));
      END IF;
      IF d.total_net_kg IS NOT NULL AND round(d.total_net_kg, 1) <> v_t.net THEN
        b := b || jsonb_build_object('nr_crt', NULL, 'cod', 'total_net_kg', 'mesaj', format('total net pe listă %s ≠ suma rândurilor %s', d.total_net_kg, v_t.net));
      END IF;
      IF d.total_brut_kg IS NOT NULL AND round(d.total_brut_kg, 1) <> v_t.brut THEN
        b := b || jsonb_build_object('nr_crt', NULL, 'cod', 'total_brut_kg', 'mesaj', format('total brut pe listă %s ≠ suma rândurilor %s', d.total_brut_kg, v_t.brut));
      END IF;
    END IF;
    -- r5f (#825 NO-GO): dublura = cheia indexului din registru — țeava pe serie (ux_magbuc_izo_radacina), curba pe serie + șarjă +
    -- unghiul efectiv (măsurat ?? document, cel scris în unghi_curba; ux_magbuc_izo_curba); cod_bucata e mereu 'AB' în E3
    FOR r IN SELECT x.*, public.fn_izo_canon_serie(x.serie) AS canon,
                    count(*) OVER (PARTITION BY public.fn_izo_canon_serie(x.serie), CASE WHEN v_teava THEN NULL ELSE x.sarja END,
                                                CASE WHEN v_teava THEN NULL ELSE coalesce(x.unghi_masurat, x.unghi_doc) END) AS dubluri
               FROM public.izo_documente_intrare_randuri x WHERE x.document_id = p_doc ORDER BY x.nr_crt LOOP
      IF r.canon IS NULL OR r.canon = '' THEN
        b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'serie_invalida', 'mesaj', 'seria e goală după canonizare');
      END IF;
      IF r.dubluri > 1 THEN
        b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'serie_dublura', 'mesaj', CASE WHEN v_teava
               THEN format('seria %s apare de mai multe ori în document', r.serie)
               ELSE format('curba %s / %s la %s° apare de mai multe ori în document', r.serie, r.sarja, coalesce(r.unghi_masurat, r.unghi_doc)) END);
      END IF;
      IF r.decizie <> 'primit' AND (r.motiv IS NULL OR char_length(btrim(r.motiv)) < 3) THEN
        b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'motiv_lipsa', 'mesaj', 'motivul e obligatoriu la refuz / neconformitate');
      END IF;
      IF v_teava AND r.lungime_doc_mm IS NULL THEN
        b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'lungime_lipsa', 'mesaj', 'lungimea de pe document lipsește');
      END IF;
      IF r.decizie <> 'refuzat_la_receptie' THEN
        IF r.perete_mm IS NULL THEN
          b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'perete_lipsa', 'mesaj', 'peretele lipsește');
        END IF;
        IF NOT v_teava AND coalesce(r.unghi_masurat, r.unghi_doc) IS NULL THEN
          b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'unghi_lipsa', 'mesaj', 'unghiul curbei lipsește');
        END IF;
        -- coliziunea cu registrul (aceeași interogare ca R1 c din import); arbitrul final rămâne indexul
        IF v_teava AND EXISTS (SELECT 1 FROM public.magazie_bucati m WHERE m.provenienta = 'beneficiar' AND m.tip_cod = 'teava'
                                AND m.parinte_id IS NULL AND m.stare <> 'anulata' AND m.serie_canon = r.canon AND m.dezambiguare IS NULL) THEN
          b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'serie_in_registru', 'mesaj', format('seria %s există deja ca țeavă în registru', r.serie));
        END IF;
        IF NOT v_teava AND EXISTS (SELECT 1 FROM public.magazie_bucati m WHERE m.provenienta = 'beneficiar' AND m.tip_cod = 'curba'
                                    AND m.stare <> 'anulata' AND m.serie_canon = r.canon AND m.sarja IS NOT DISTINCT FROM r.sarja
                                    AND m.unghi_curba IS NOT DISTINCT FROM coalesce(r.unghi_masurat, r.unghi_doc) AND m.cod_bucata = 'AB') THEN
          b := b || jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'curba_in_registru', 'mesaj', format('curba %s / %s există deja în registru', r.serie, r.sarja));
        END IF;
      END IF;
    END LOOP;
    END IF;
    -- manifestul: obiectele există
    FOR r IN SELECT s.cale FROM public.izo_documente_scanuri s WHERE s.document_id = p_doc AND NOT public.fn_izo_scan_exista(s.cale) LOOP
      b := b || jsonb_build_object('nr_crt', NULL, 'cod', 'scan_lipsa', 'mesaj', format('scanul %s nu mai există în Storage', r.cale));
    END LOOP;
    -- legătura de înlocuire (r5b §12.2)
    IF d.inlocuieste_document_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.izo_documente_intrare t
         WHERE t.id = d.inlocuieste_document_id AND t.stare = 'anulat' AND t.id <> d.id) THEN
      b := b || jsonb_build_object('nr_crt', NULL, 'cod', 'inlocuire_invalida', 'mesaj', 'documentul înlocuit nu există sau nu e anulat');
    END IF;
    RETURN b;
  END $f$;

CREATE OR REPLACE FUNCTION public.fn_izo_doc_avertismente(p_doc bigint) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $f$
    SELECT coalesce(jsonb_agg(a ORDER BY a->>'nr_crt' NULLS FIRST, a->>'cod'), '[]'::jsonb) FROM (
      SELECT jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'toleranta_lungime',
               'mesaj', format('măsurat %s mm față de %s mm pe document (peste ±10 mm)', r.lungime_masurata_mm, r.lungime_doc_mm)) a
        FROM public.izo_documente_intrare_randuri r
       WHERE r.document_id = p_doc AND abs(r.lungime_masurata_mm - r.lungime_doc_mm) > 10
      UNION ALL
      SELECT jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'toleranta_unghi',
               'mesaj', format('măsurat %s° față de %s° pe listă (peste ±0,5°)', r.unghi_masurat, r.unghi_doc))
        FROM public.izo_documente_intrare_randuri r
       WHERE r.document_id = p_doc AND abs(r.unghi_masurat - r.unghi_doc) > 0.5
      UNION ALL
      SELECT jsonb_build_object('nr_crt', NULL, 'cod', 'fara_scan', 'mesaj', 'documentul nu are scan atașat')
       WHERE NOT EXISTS (SELECT 1 FROM public.izo_documente_scanuri s WHERE s.document_id = p_doc)
      UNION ALL
      SELECT jsonb_build_object('nr_crt', NULL, 'cod', 'scan_dublat', 'mesaj', format('același fișier (%s) e atașat de %s ori', s.sha256_original, count(*)))
        FROM public.izo_documente_scanuri s WHERE s.document_id = p_doc GROUP BY s.sha256_original HAVING count(*) > 1
      UNION ALL
      -- E3c (20270311a, R7, limită acceptată de owner): fără serie, baza nu poate deosebi același lot venit pe alt document → AVERTISMENT, nu
      -- refuz, când pe ACELAȘI proiect există deja o bucată alt neanulată cu același tip + DN + clasă (clasa comparată fără spații / majuscule),
      -- venită de pe alt document. Gestionarul confirmă știind.
      SELECT jsonb_build_object('nr_crt', r.nr_crt, 'cod', 'posibila_dubla_receptie',
               'mesaj', format('pe proiect există deja %s înregistrări din același tip, DN și clasă, recepționate pe alt document — verifică să nu fie același lot', x.n))
        FROM public.izo_documente_intrare_randuri r JOIN public.izo_documente_intrare d ON d.id = r.document_id
        CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.magazie_bucati m
                             WHERE m.proiect_id = d.proiect_id AND m.provenienta = 'beneficiar' AND m.tip_cod = 'alt' AND m.stare <> 'anulata'
                               AND m.tip_material_id = r.tip_material_id AND (m.atribute ->> 'dn') IS NOT DISTINCT FROM r.dn::text
                               AND upper(regexp_replace(m.atribute ->> 'clasa', '[[:space:]]+', '', 'g'))
                                   IS NOT DISTINCT FROM upper(regexp_replace(r.clasa, '[[:space:]]+', '', 'g'))
                               AND m.aviz_intrare_id IS DISTINCT FROM d.id) x
       WHERE r.document_id = p_doc AND d.sablon = 'aviz_armaturi' AND r.serie IS NULL AND r.decizie <> 'refuzat_la_receptie' AND x.n > 0
    ) x
  $f$;

CREATE OR REPLACE FUNCTION public.fn_izo_doc_bucata_asteptata(p_doc bigint, p_nr_crt integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $f$
  DECLARE d public.izo_documente_intrare; r public.izo_documente_intrare_randuri; v_tip text; v_teava boolean; v_lmm integer; v_arm jsonb;
  BEGIN
    SELECT * INTO d FROM public.izo_documente_intrare WHERE id = p_doc;
    SELECT * INTO r FROM public.izo_documente_intrare_randuri WHERE document_id = p_doc AND nr_crt = p_nr_crt;
    IF d.id IS NULL OR r.id IS NULL THEN RETURN NULL; END IF;
    -- E3c (20270311a, R3 / R6): harta COMPLETĂ șablon → tip_cod, fără ramură ELSE; un șablon neprevăzut = excepție
    v_tip := CASE d.sablon WHEN 'aviz_teava' THEN 'teava' WHEN 'lista_ambalare_curbe' THEN 'curba' WHEN 'aviz_armaturi' THEN 'alt' END;
    IF v_tip IS NULL THEN RAISE EXCEPTION 'izo E3c: șablon neprevăzut %', d.sablon USING ERRCODE = '23514'; END IF;
    IF v_tip = 'alt' THEN
      -- E3c (design §3, D2 / D4 = a): o bucată de registru pe rând, tip_cod alt; tip_material_id și um din tipul ales (fn_izo_tip_armatura,
      -- singura definiție a tipurilor permise), cantitatea = cea a rândului; perete / lungime / unghi NULL; atribute = cheile E3 de azi +
      -- dn / clasa / actionare (fără coloane noi pe magazie_bucati); cod_bucata AB, capetele ca la curbe; sursa = avizul
      v_arm := public.fn_izo_tip_armatura(r.tip_material_id);
      RETURN to_jsonb(jsonb_populate_record(NULL::public.magazie_bucati,
        jsonb_build_object(
          'proiect_id', d.proiect_id, 'comanda_furnizor_id', NULL, 'tip_material_id', r.tip_material_id,
          'serie', r.serie, 'sarja', r.sarja, 'dimensiune', r.dimensiune, 'grad_otel', r.grad_otel, 'standard', r.standard,
          'lungime_m', NULL, 'lungime_originala_m', NULL, 'greutate_kg', r.greutate_kg, 'unghi_curba', NULL,
          'cantitate', r.cantitate, 'um', v_arm ->> 'um', 'provenienta', 'beneficiar', 'izolatie', r.izolatie,
          'furnizor', d.furnizor, 'producator', NULL, 'sursa_receptie', 'aviz',
          'fara_packing_list', false, 'nr_document', d.nr_document, 'data_receptie', d.data_document, 'mtc_path', NULL)
        || jsonb_build_object(
          'stare', CASE r.decizie WHEN 'primit' THEN 'sosit' ELSE 'carantina' END, 'locatie_tip', 'depozit',
          'locatie_site_id', public.fn_izo_site_proiect(d.proiect_id), 'executie_teava_id', NULL,
          'atribute', jsonb_strip_nulls(jsonb_build_object('sursa', 'e3', 'document_id', d.id, 'cod', r.cod, 'item', r.item,
              'specificatie', r.specificatie, 'pachet_nr', r.pachet_nr, 'dimensiuni_cm', r.dimensiuni_cm, 'net_kg', r.net_kg,
              'brut_kg', r.brut_kg, 'decizie', r.decizie, 'motiv', r.motiv, 'dn', r.dn, 'clasa', r.clasa, 'actionare', r.actionare)),
          'observatii', r.observatie, 'receptionat_de', NULL, 'receptionat_la', NULL, 'created_by', public.fn_izo_uid(),
          'tip_cod', v_tip, 'parinte_id', NULL, 'cod_bucata', 'AB', 'capat_stanga', 'A', 'capat_dreapta', 'B', 'dezambiguare', NULL,
          'lungime_aviz_mm', NULL, 'lungime_masurata_mm', NULL, 'lungime_mm', NULL, 'lungime_calculata', false, 'perete_mm', NULL,
          'diametru_mm', r.diametru_mm, 'lot', r.lot, 'aviz_intrare_id', d.id, 'nr_crt_aviz', r.nr_crt, 'bend_no', NULL, 'capat_marcaj', NULL,
          'depozit_id', d.depozit_id, 'tronson_id', NULL)));
    END IF;
    v_teava := v_tip = 'teava';
    v_lmm := CASE WHEN v_teava THEN coalesce(r.lungime_masurata_mm, r.lungime_doc_mm) END;
    RETURN to_jsonb(jsonb_populate_record(NULL::public.magazie_bucati,
      jsonb_build_object(
        'proiect_id', d.proiect_id, 'comanda_furnizor_id', NULL, 'tip_material_id', public.fn_izo_tip_material(v_tip),
        'serie', r.serie, 'sarja', r.sarja, 'dimensiune', r.dimensiune, 'grad_otel', r.grad_otel, 'standard', r.standard,
        'lungime_m', CASE WHEN v_teava THEN v_lmm / 1000.0 END, 'lungime_originala_m', CASE WHEN v_teava THEN v_lmm / 1000.0 END,
        'greutate_kg', r.greutate_kg, 'unghi_curba', CASE WHEN NOT v_teava THEN coalesce(r.unghi_masurat, r.unghi_doc) END,
        'cantitate', 1, 'um', CASE WHEN v_teava THEN 'm' ELSE 'buc' END, 'provenienta', 'beneficiar', 'izolatie', r.izolatie,
        'furnizor', d.furnizor, 'producator', NULL, 'sursa_receptie', CASE WHEN v_teava THEN 'aviz' ELSE 'packing_list' END,
        'fara_packing_list', false, 'nr_document', d.nr_document, 'data_receptie', d.data_document, 'mtc_path', NULL)
      || jsonb_build_object(
        'stare', CASE r.decizie WHEN 'primit' THEN 'sosit' ELSE 'carantina' END, 'locatie_tip', 'depozit',
        'locatie_site_id', public.fn_izo_site_proiect(d.proiect_id), 'executie_teava_id', NULL,
        'atribute', jsonb_strip_nulls(jsonb_build_object('sursa', 'e3', 'document_id', d.id, 'cod', r.cod, 'item', r.item,
            'specificatie', r.specificatie, 'pachet_nr', r.pachet_nr, 'dimensiuni_cm', r.dimensiuni_cm, 'net_kg', r.net_kg,
            'brut_kg', r.brut_kg, 'unghi_doc', r.unghi_doc, 'unghi_masurat', r.unghi_masurat, 'decizie', r.decizie, 'motiv', r.motiv)),
        'observatii', r.observatie, 'receptionat_de', NULL, 'receptionat_la', NULL, 'created_by', public.fn_izo_uid(),
        'tip_cod', v_tip, 'parinte_id', NULL, 'cod_bucata', 'AB', 'capat_stanga', 'A', 'capat_dreapta', 'B', 'dezambiguare', NULL,
        'lungime_aviz_mm', CASE WHEN v_teava THEN r.lungime_doc_mm END, 'lungime_masurata_mm', CASE WHEN v_teava THEN r.lungime_masurata_mm END,
        'lungime_mm', v_lmm, 'lungime_calculata', false, 'perete_mm', r.perete_mm, 'diametru_mm', r.diametru_mm, 'lot', r.lot,
        'aviz_intrare_id', d.id, 'nr_crt_aviz', r.nr_crt, 'bend_no', NULL, 'capat_marcaj', NULL, 'depozit_id', d.depozit_id,
        'tronson_id', NULL)));
  END $f$;

CREATE OR REPLACE FUNCTION public.fn_izo_eveniment_asteptat(p_op text, p_doc bigint, p_storno_de bigint, p_arg text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $f$
  DECLARE d public.izo_documente_intrare; v_tip text;
  BEGIN
    SELECT * INTO d FROM public.izo_documente_intrare WHERE id = p_doc;
    IF NOT FOUND THEN RETURN NULL; END IF;
    -- E3c (20270311a, R6): tipul evenimentului de intrare pe șablon, fără ramură ELSE (un șablon neprevăzut = excepție)
    v_tip := CASE p_op WHEN 'confirma' THEN CASE d.sablon WHEN 'aviz_teava' THEN 'intrare_aviz' WHEN 'lista_ambalare_curbe' THEN 'intrare_lista_ambalare'
                                                          WHEN 'aviz_armaturi' THEN 'intrare_aviz_armaturi' END
                       WHEN 'pv' THEN 'receptie_pv' WHEN 'anulare' THEN 'storno' END;
    IF p_op = 'confirma' AND v_tip IS NULL THEN RAISE EXCEPTION 'izo E3c: șablon neprevăzut %', d.sablon USING ERRCODE = '23514'; END IF;
    RETURN to_jsonb(jsonb_populate_record(NULL::public.magazie_bucati_evenimente, jsonb_build_object(
      'tip', v_tip,
      'proiect_id', d.proiect_id, 'document_tip', 'doc_intrare', 'document_id', d.id::text, 'import_id', NULL,
      'storno_de_eveniment_id', CASE WHEN p_op = 'anulare' THEN p_storno_de END,
      'motiv', CASE p_op WHEN 'confirma' THEN p_arg
                         WHEN 'pv' THEN 'PV ' || split_part(p_arg, '|', 1) || ' / ' || split_part(p_arg, '|', 2)
                         WHEN 'anulare' THEN p_arg END,
      'declarat_de', NULL, 'aplicat_de', public.fn_izo_uid(), 'aplicat_rol', session_user, 'ora_tableta', NULL, 'dispozitiv_id', NULL)));
  END $f$;

CREATE OR REPLACE FUNCTION public.fn_izo_garda_receptie(p_tabel text, p_op text, p_old jsonb, p_new jsonb) RETURNS boolean
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
  DECLARE
    m text[]; v_op text; v_doc bigint; v_proiect bigint; v_depozit integer; v_ver bigint; v_arg text;
    d public.izo_documente_intrare; v_tip_intrare text; v_ev_intrare bigint; v_ev_pv bigint; v_st_intrare bigint; v_st_pv bigint;
    v_b public.magazie_bucati; v_r public.izo_documente_intrare_randuri; v_exp jsonb; v_storno_de bigint; v_permise text[];
    c_gen_buc constant text[] := ARRAY['serie_canon', 'lungime_cm'];
    c_gen_doc constant text[] := ARRAY['furnizor_canon', 'nr_document_canon'];
  BEGIN
    IF current_user <> 'izo_receptie_writer' THEN
      RAISE EXCEPTION 'izo E3: garda recepției e doar pentru izo_receptie_writer' USING ERRCODE = '42501';
    END IF;
    m := regexp_match(coalesce(current_setting('izo.receptie_ctx', true), ''),
                      '^([0-9]+)\|(confirma|pv|anulare|anulare_draft)\|([0-9]+)\|([0-9]+)\|([0-9]+)\|([0-9]+)\|(.*)$');
    IF m IS NULL OR m[1] <> txid_current()::text THEN
      RAISE EXCEPTION 'izo E3: %.% fără contextul operației (marcaj lipsă sau din altă tranzacție)', p_tabel, p_op USING ERRCODE = '42501';
    END IF;
    v_op := m[2]; v_doc := m[3]::bigint; v_proiect := m[4]::bigint; v_depozit := m[5]::integer; v_ver := m[6]::bigint; v_arg := m[7];
    SELECT * INTO d FROM public.izo_documente_intrare WHERE id = v_doc;
    IF NOT FOUND OR d.proiect_id <> v_proiect OR d.depozit_id <> v_depozit THEN
      RAISE EXCEPTION 'izo E3: documentul contextului nu bate (document / proiect / depozit)' USING ERRCODE = '42501';
    END IF;
    -- E3c (20270311a, R6): tipul evenimentului de intrare pe șablon, fără ramură ELSE (un șablon neprevăzut = excepție)
    v_tip_intrare := CASE d.sablon WHEN 'aviz_teava' THEN 'intrare_aviz' WHEN 'lista_ambalare_curbe' THEN 'intrare_lista_ambalare'
                                   WHEN 'aviz_armaturi' THEN 'intrare_aviz_armaturi' END;
    IF v_tip_intrare IS NULL THEN RAISE EXCEPTION 'izo E3c: șablon neprevăzut %', d.sablon USING ERRCODE = '42501'; END IF;
    -- evenimentele documentului, identificate prin indexurile unice parțiale (nu prin FK-urile antetului, scrise la final)
    SELECT e.id INTO v_ev_intrare FROM public.magazie_bucati_evenimente e
     WHERE e.document_tip = 'doc_intrare' AND e.document_id = v_doc::text AND e.tip = v_tip_intrare AND e.proiect_id = v_proiect;
    SELECT e.id INTO v_ev_pv FROM public.magazie_bucati_evenimente e
     WHERE e.document_tip = 'doc_intrare' AND e.document_id = v_doc::text AND e.tip = 'receptie_pv' AND e.proiect_id = v_proiect;
    IF v_ev_intrare IS NOT NULL THEN
      SELECT e.id INTO v_st_intrare FROM public.magazie_bucati_evenimente e WHERE e.storno_de_eveniment_id = v_ev_intrare;
    END IF;
    IF v_ev_pv IS NOT NULL THEN
      SELECT e.id INTO v_st_pv FROM public.magazie_bucati_evenimente e WHERE e.storno_de_eveniment_id = v_ev_pv;
    END IF;
    -- pe registru și pe rânduri: antetul încă nemodificat (se scrie ultimul), în starea cerută de operație
    IF p_tabel <> 'izo_documente_intrare' THEN
      IF d.versiune <> v_ver
         OR (v_op = 'confirma' AND d.stare <> 'draft')
         OR (v_op = 'pv' AND (d.stare <> 'confirmat' OR d.eveniment_pv_id IS NOT NULL))
         OR (v_op = 'anulare' AND d.stare <> 'confirmat')
         OR v_op = 'anulare_draft' THEN
        RAISE EXCEPTION 'izo E3: %.% nu e permisă în starea documentului (% / v%, context % / v%)', p_tabel, p_op, d.stare, d.versiune, v_op, v_ver
          USING ERRCODE = '42501';
      END IF;
    END IF;

    IF p_tabel = 'magazie_bucati_evenimente' AND p_op = 'INSERT' THEN
      IF v_op = 'confirma' THEN
        IF v_ev_intrare IS NOT NULL OR v_arg IS DISTINCT FROM public.fn_izo_doc_hash(v_doc) THEN
          RAISE EXCEPTION 'izo E3: evenimentul de intrare există deja sau hash-ul nu bate' USING ERRCODE = '42501';
        END IF;
      ELSIF v_op = 'pv' THEN
        IF v_ev_intrare IS NULL OR v_ev_pv IS NOT NULL THEN
          RAISE EXCEPTION 'izo E3: PV fără intrare sau PV deja pus' USING ERRCODE = '42501';
        END IF;
      ELSIF v_op = 'anulare' THEN
        -- ordinea inversării: PV-ul întâi (dacă există și nu e stornat), apoi intrarea
        v_storno_de := CASE WHEN v_ev_pv IS NOT NULL AND v_st_pv IS NULL THEN v_ev_pv
                            WHEN v_ev_intrare IS NOT NULL AND v_st_intrare IS NULL THEN v_ev_intrare END;
        IF v_storno_de IS NULL THEN RAISE EXCEPTION 'izo E3: nimic de stornat pe document' USING ERRCODE = '42501'; END IF;
      END IF;
      v_exp := public.fn_izo_eveniment_asteptat(v_op, v_doc, v_storno_de, v_arg);
      IF v_op='anulare' THEN
        IF split_part(coalesce(current_setting('izo.anulare_cerut_de',true),''),'|',1) IS DISTINCT FROM txid_current()::text
          OR split_part(current_setting('izo.anulare_cerut_de',true),'|',2) IS DISTINCT FROM v_doc::text
          OR nullif(split_part(current_setting('izo.anulare_cerut_de',true),'|',3),'') IS NULL THEN
          RAISE EXCEPTION 'E3b: context cerut_de invalid' USING ERRCODE='42501'; END IF;
        v_exp := jsonb_set(v_exp,'{declarat_de}',to_jsonb(split_part(current_setting('izo.anulare_cerut_de',true),'|',3)::uuid));
      END IF;
      IF public.fn_izo_proiectie(p_new, public.fn_izo_coloane_ev()) IS DISTINCT FROM public.fn_izo_proiectie(v_exp, public.fn_izo_coloane_ev()) THEN
        RAISE EXCEPTION 'izo E3: evenimentul diferă de cel așteptat pentru % pe documentul %', v_op, v_doc USING ERRCODE = '42501';
      END IF;
      RETURN true;
    END IF;

    IF p_tabel = 'magazie_bucati' AND p_op = 'INSERT' THEN
      IF v_op <> 'confirma' THEN RAISE EXCEPTION 'izo E3: bucăți noi doar la confirmare' USING ERRCODE = '42501'; END IF;
      SELECT * INTO v_r FROM public.izo_documente_intrare_randuri WHERE document_id = v_doc AND nr_crt = (p_new ->> 'nr_crt_aviz')::integer;
      IF NOT FOUND OR v_r.decizie NOT IN ('primit', 'primit_neconform') OR v_r.bucata_id IS NOT NULL THEN
        RAISE EXCEPTION 'izo E3: rândul % al documentului % nu primește bucată', p_new ->> 'nr_crt_aviz', v_doc USING ERRCODE = '42501';
      END IF;
      IF (p_new ->> 'radacina_id') IS DISTINCT FROM (p_new ->> 'id') OR (p_new ->> 'uid') IS NULL OR (p_new ->> 'server_ver') IS NULL THEN
        RAISE EXCEPTION 'izo E3: bucata nu e rădăcină completă (radacina_id = id, uid, server_ver)' USING ERRCODE = '42501';
      END IF;
      v_exp := public.fn_izo_doc_bucata_asteptata(v_doc, v_r.nr_crt);
      IF public.fn_izo_proiectie(p_new, public.fn_izo_coloane_c()) IS DISTINCT FROM public.fn_izo_proiectie(v_exp, public.fn_izo_coloane_c()) THEN
        RAISE EXCEPTION 'izo E3: bucata rândului % diferă de documentul confirmat', v_r.nr_crt USING ERRCODE = '42501';
      END IF;
      RETURN true;
    END IF;

    IF p_tabel = 'magazie_bucati' AND p_op = 'UPDATE' THEN
      IF v_op NOT IN ('pv', 'anulare') THEN RAISE EXCEPTION 'izo E3: UPDATE pe bucăți doar la PV / anulare' USING ERRCODE = '42501'; END IF;
      IF NOT EXISTS (SELECT 1 FROM public.izo_documente_intrare_randuri x WHERE x.document_id = v_doc AND x.bucata_id = (p_old ->> 'id')::bigint
                      AND (v_op <> 'pv' OR x.decizie = 'primit'))
         OR (p_new ->> 'proiect_id') IS DISTINCT FROM v_proiect::text
         OR (p_new - c_gen_buc - 'stare' - 'server_ver' - 'updated_at') IS DISTINCT FROM (p_old - c_gen_buc - 'stare' - 'server_ver' - 'updated_at')
         OR (p_new ->> 'server_ver') IS NULL THEN
        RAISE EXCEPTION 'izo E3: UPDATE pe o bucată străină documentului sau pe alte coloane decât starea' USING ERRCODE = '42501';
      END IF;
      IF NOT ((v_op = 'pv' AND p_old ->> 'stare' = 'sosit' AND p_new ->> 'stare' = 'receptionat')
           OR (v_op = 'anulare' AND v_st_pv IS NOT NULL AND v_st_intrare IS NULL AND p_old ->> 'stare' = 'receptionat' AND p_new ->> 'stare' = 'sosit')
           OR (v_op = 'anulare' AND v_st_intrare IS NOT NULL AND p_old ->> 'stare' IN ('sosit', 'receptionat', 'carantina', 'pierduta') AND p_new ->> 'stare' = 'anulata')) THEN
        RAISE EXCEPTION 'izo E3: tranziția % → % nu e permisă la %', p_old ->> 'stare', p_new ->> 'stare', v_op USING ERRCODE = '42501';
      END IF;
      RETURN true;
    END IF;

    IF p_tabel = 'magazie_bucati_miscari' AND p_op = 'INSERT' THEN
      SELECT * INTO v_b FROM public.magazie_bucati WHERE id = (p_new ->> 'bucata_id')::bigint;
      IF NOT FOUND OR v_b.aviz_intrare_id IS DISTINCT FROM v_doc
         OR NOT EXISTS (SELECT 1 FROM public.izo_documente_intrare_randuri x WHERE x.document_id = v_doc AND x.nr_crt = v_b.nr_crt_aviz
                         AND (x.bucata_id IS NULL OR x.bucata_id = v_b.id)) THEN
        RAISE EXCEPTION 'izo E3: mișcarea e pe o bucată străină documentului %', v_doc USING ERRCODE = '42501';
      END IF;
      IF v_op = 'confirma' THEN
        v_exp := public.fn_izo_miscare_asteptata(v_ev_intrare, v_b.id, 'nascut', NULL, v_b.stare,
                   jsonb_build_object('tip', 'depozit', 'depozit_id', v_depozit), v_b.lungime_mm);
      ELSIF v_op = 'pv' THEN
        IF v_b.stare <> 'receptionat' OR NOT EXISTS (SELECT 1 FROM public.izo_documente_intrare_randuri x
             WHERE x.document_id = v_doc AND x.bucata_id = v_b.id AND x.decizie = 'primit') THEN
          RAISE EXCEPTION 'izo E3: mișcarea PV e pe o bucată din afara mulțimii PV' USING ERRCODE = '42501';
        END IF;
        v_exp := public.fn_izo_miscare_asteptata(v_ev_pv, v_b.id, 'stare', 'sosit', 'receptionat', NULL, NULL);
      ELSIF v_op = 'anulare' AND v_st_pv IS NOT NULL AND v_st_intrare IS NULL AND (p_new ->> 'eveniment_id')::bigint = v_st_pv THEN
        IF v_b.stare <> 'receptionat' OR NOT EXISTS (SELECT 1 FROM public.magazie_bucati_miscari m WHERE m.bucata_id=v_b.id AND m.eveniment_id=v_ev_pv) OR EXISTS (SELECT 1 FROM public.magazie_bucati_miscari m WHERE m.bucata_id=v_b.id AND m.eveniment_id=v_st_pv) THEN
          RAISE EXCEPTION 'E3b: miscare storno invalida / repetata' USING ERRCODE='42501'; END IF;
        v_exp := public.fn_izo_miscare_asteptata(v_st_pv, v_b.id, 'stare', 'receptionat', 'sosit', NULL, NULL);
      ELSIF v_op = 'anulare' AND v_st_intrare IS NOT NULL AND (p_new ->> 'eveniment_id')::bigint = v_st_intrare THEN
        IF v_b.stare NOT IN ('sosit','receptionat','carantina','pierduta') OR EXISTS (SELECT 1 FROM public.magazie_bucati_miscari m WHERE m.bucata_id=v_b.id AND m.eveniment_id=v_st_intrare) THEN
          RAISE EXCEPTION 'E3b: miscare storno invalida / repetata' USING ERRCODE='42501'; END IF;
        v_exp := public.fn_izo_miscare_asteptata(v_st_intrare, v_b.id, 'anulat', v_b.stare, 'anulata', NULL, NULL);
      ELSE
        RAISE EXCEPTION 'izo E3: mișcare pe un eveniment care nu e al operației % pe documentul %', v_op, v_doc USING ERRCODE = '42501';
      END IF;
      IF v_exp IS NULL OR public.fn_izo_proiectie(p_new, public.fn_izo_coloane_mis()) IS DISTINCT FROM public.fn_izo_proiectie(v_exp, public.fn_izo_coloane_mis()) THEN
        RAISE EXCEPTION 'izo E3: mișcarea diferă de cea așteptată (%, bucata %)', v_op, v_b.id USING ERRCODE = '42501';
      END IF;
      RETURN true;
    END IF;

    IF p_tabel = 'izo_documente_intrare_randuri' AND p_op = 'UPDATE' THEN
      IF v_op <> 'confirma' OR (p_old ->> 'document_id')::bigint <> v_doc OR (p_old ->> 'bucata_id') IS NOT NULL OR (p_new ->> 'bucata_id') IS NULL
         OR (p_new - 'bucata_id') IS DISTINCT FROM (p_old - 'bucata_id')
         OR NOT EXISTS (SELECT 1 FROM public.magazie_bucati b WHERE b.id = (p_new ->> 'bucata_id')::bigint
                         AND b.aviz_intrare_id = v_doc AND b.nr_crt_aviz = (p_old ->> 'nr_crt')::integer) THEN
        RAISE EXCEPTION 'izo E3: rândul % primește doar bucata lui, la confirmare', p_old ->> 'nr_crt' USING ERRCODE = '42501';
      END IF;
      RETURN true;
    END IF;

    IF p_tabel = 'izo_documente_intrare' AND p_op = 'UPDATE' THEN
      IF (p_old ->> 'id')::bigint <> v_doc OR (p_old ->> 'versiune')::bigint <> v_ver OR (p_new ->> 'versiune')::bigint <> v_ver + 1 THEN
        RAISE EXCEPTION 'izo E3: antetul se scrie doar cu versiunea contextului + 1' USING ERRCODE = '42501';
      END IF;
      IF v_op = 'confirma' THEN
        v_permise := ARRAY['stare', 'versiune', 'updated_at', 'hash_confirmat', 'avertismente', 'confirmat_de', 'confirmat_la', 'eveniment_intrare_id'];
        IF p_old ->> 'stare' <> 'draft' OR p_new ->> 'stare' <> 'confirmat' OR p_new ->> 'hash_confirmat' IS DISTINCT FROM v_arg
           OR v_ev_intrare IS NULL OR (p_new ->> 'eveniment_intrare_id')::bigint IS DISTINCT FROM v_ev_intrare
           OR (p_new ->> 'confirmat_de') IS DISTINCT FROM public.fn_izo_uid()::text OR (p_new ->> 'confirmat_la') IS NULL THEN
          RAISE EXCEPTION 'izo E3: confirmarea antetului nu bate cu contextul / evenimentul de intrare' USING ERRCODE = '42501';
        END IF;
      ELSIF v_op = 'pv' THEN
        v_permise := ARRAY['versiune', 'updated_at', 'pv_nr', 'pv_nr_canon', 'pv_data', 'pv_pus_de', 'pv_pus_la', 'eveniment_pv_id'];
        IF p_old ->> 'stare' <> 'confirmat' OR p_new ->> 'stare' <> 'confirmat' OR (p_old ->> 'eveniment_pv_id') IS NOT NULL
           OR p_new ->> 'pv_nr_canon' IS DISTINCT FROM split_part(v_arg, '|', 1) OR p_new ->> 'pv_data' IS DISTINCT FROM split_part(v_arg, '|', 2)
           OR v_ev_pv IS NULL OR (p_new ->> 'eveniment_pv_id')::bigint IS DISTINCT FROM v_ev_pv
           OR (p_new ->> 'pv_pus_de') IS DISTINCT FROM public.fn_izo_uid()::text OR (p_new ->> 'pv_pus_la') IS NULL THEN
          RAISE EXCEPTION 'izo E3: PV-ul antetului nu bate cu contextul / evenimentul PV' USING ERRCODE = '42501';
        END IF;
      ELSIF v_op = 'anulare' THEN
        v_permise := ARRAY['stare', 'versiune', 'updated_at', 'anulat_de', 'anulat_de_rol', 'anulat_la', 'anulat_motiv', 'eveniment_storno_intrare_id', 'eveniment_storno_pv_id'];
        IF p_old ->> 'stare' <> 'confirmat' OR p_new ->> 'stare' <> 'anulat' OR p_new ->> 'anulat_motiv' IS DISTINCT FROM v_arg
           OR (p_new ->> 'anulat_de') IS DISTINCT FROM public.fn_izo_uid()::text
           OR p_new ->> 'anulat_de_rol' IS DISTINCT FROM session_user::text OR (p_new ->> 'anulat_la') IS NULL
           OR v_st_intrare IS NULL OR (p_new ->> 'eveniment_storno_intrare_id')::bigint IS DISTINCT FROM v_st_intrare
           OR (v_ev_pv IS NOT NULL AND v_st_pv IS NULL)
           OR (p_new ->> 'eveniment_storno_pv_id')::bigint IS DISTINCT FROM v_st_pv THEN
          RAISE EXCEPTION 'izo E3: anularea antetului nu bate cu storno-urile scrise' USING ERRCODE = '42501';
        END IF;
      ELSIF v_op = 'anulare_draft' THEN
        v_permise := ARRAY['stare', 'versiune', 'updated_at', 'anulat_de', 'anulat_de_rol', 'anulat_la', 'anulat_motiv'];
        IF p_old ->> 'stare' <> 'draft' OR p_new ->> 'stare' <> 'anulat' OR p_new ->> 'anulat_motiv' IS DISTINCT FROM v_arg
           OR (p_new ->> 'anulat_de') IS DISTINCT FROM public.fn_izo_uid()::text
           OR p_new ->> 'anulat_de_rol' IS DISTINCT FROM session_user::text OR (p_new ->> 'anulat_la') IS NULL THEN
          RAISE EXCEPTION 'izo E3: anularea draftului nu bate cu contextul' USING ERRCODE = '42501';
        END IF;
      END IF;
      IF (p_new - c_gen_doc - v_permise) IS DISTINCT FROM (p_old - c_gen_doc - v_permise) THEN
        RAISE EXCEPTION 'izo E3: antetul se modifică doar pe coloanele operației %', v_op USING ERRCODE = '42501';
      END IF;
      RETURN true;
    END IF;

    RAISE EXCEPTION 'izo E3: %.% nu e permisă în contextul %', p_tabel, p_op, v_op USING ERRCODE = '42501';
  END $f$;

CREATE OR REPLACE FUNCTION public.fn_izo_garda_bucati() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
  DECLARE
    v_old boolean := false;
    v_new boolean := false;
    v_p bigint;
    v_aut boolean;
    v_ctx text[];
  BEGIN
    -- E3 (20261103b): predicatul de autorizare, calculat o singură dată — scriitorul E2a cu marcaj SAU scriitorul E3 în
    -- contextul operației (true sau excepție); fără RETURN timpuriu: verificările E2a de mai jos se aplică tuturor
    v_aut := public.fn_izo_garda_scriitor();
    IF v_aut IS NOT TRUE AND current_user = 'izo_montaj_writer' THEN
      v_aut := public.fn_izo_garda_montaj(TG_TABLE_NAME, TG_OP,
        CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
        CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
    END IF;
    IF v_aut IS NOT TRUE AND current_user = 'izo_receptie_writer' THEN
      v_aut := public.fn_izo_garda_receptie(TG_TABLE_NAME, TG_OP, CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
                                            CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
    END IF;
    IF v_aut IS NOT TRUE AND current_user = 'izo_corectie_writer' THEN
      v_aut := public.fn_izo_garda_corectie(TG_TABLE_NAME, TG_OP,
        CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END, CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
    END IF;
    -- (1) rândurile registrului sunt protejate PERMANENT: refuz imediat, fără lock (altfel un UPDATE al clientului, care
    --     ține deja rândul, ar aștepta lock-ul advisory al unui storno care așteaptă rândul → blocaj circular)
    IF ((TG_OP <> 'INSERT' AND OLD.tip_cod IS NOT NULL) OR (TG_OP <> 'DELETE' AND NEW.tip_cod IS NOT NULL))
       AND v_aut IS NOT TRUE THEN
      RAISE EXCEPTION 'izo: bucățile beneficiar ale unui proiect cu registru (nivel ≠ off) se scriu doar prin funcțiile registrului'
        USING ERRCODE = '42501';
    END IF;
    -- (2) beneficiar în afara registrului: lock PARTAJAT pe proiectele OLD/NEW (crescător; cere READ COMMITTED — sub
    --     REPEATABLE READ o activare comisă între timp n-ar fi văzută), apoi nivelul, citit cu snapshot nou
    IF (TG_OP <> 'INSERT' AND OLD.provenienta = 'beneficiar') OR (TG_OP <> 'DELETE' AND NEW.provenienta = 'beneficiar') THEN
      IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'izo: scrierile care ating registrul cer READ COMMITTED (acum %)', current_setting('transaction_isolation')
          USING ERRCODE = '25001';
      END IF;
      FOR v_p IN SELECT DISTINCT x FROM unnest(ARRAY[CASE WHEN TG_OP <> 'INSERT' AND OLD.provenienta = 'beneficiar' THEN OLD.proiect_id END,
                                                       CASE WHEN TG_OP <> 'DELETE' AND NEW.provenienta = 'beneficiar' THEN NEW.proiect_id END]) x
                  WHERE x IS NOT NULL ORDER BY 1 LOOP
        PERFORM pg_advisory_xact_lock_shared(73010, v_p::integer);
      END LOOP;
    END IF;
    IF TG_OP <> 'INSERT' AND (OLD.tip_cod IS NOT NULL OR OLD.provenienta = 'beneficiar') THEN
      v_old := OLD.tip_cod IS NOT NULL OR public.fn_izo_nivel(OLD.proiect_id) <> 'off';
    END IF;
    IF TG_OP <> 'DELETE' AND (NEW.tip_cod IS NOT NULL OR NEW.provenienta = 'beneficiar') THEN
      v_new := NEW.tip_cod IS NOT NULL OR public.fn_izo_nivel(NEW.proiect_id) <> 'off';
    END IF;
    IF v_old OR v_new THEN
      IF v_aut IS NOT TRUE THEN
        RAISE EXCEPTION 'izo: bucățile beneficiar ale unui proiect cu registru (nivel ≠ off) se scriu doar prin funcțiile registrului'
          USING ERRCODE = '42501';
      END IF;
      IF TG_OP <> 'DELETE' AND NEW.stare IN ('rezervata','consumata') THEN
        RAISE EXCEPTION 'izo: starea % e interzisă pe bucățile registrului (rezervările stau în izo_rezervari; consumul = montata/taiata)', NEW.stare
          USING ERRCODE = '23514';
      END IF;
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'izo: bucățile registrului nu se șterg (anulare = storno)' USING ERRCODE = '42501';
      END IF;
      -- un rând de registru nu stă niciodată pe un proiect off (nici scris de writer) — review #806 A
      IF TG_OP <> 'DELETE' AND NEW.tip_cod IS NOT NULL AND public.fn_izo_nivel(NEW.proiect_id) = 'off' THEN
        RAISE EXCEPTION 'izo: rândurile registrului cer proiect cu nivel ≠ off (proiectul %)', NEW.proiect_id USING ERRCODE = '42501';
      END IF;
    END IF;
    -- E3c (20270311a, R1'' + R4): bucățile alt (armături / fitinguri, aviz_armaturi). După naștere sunt imuabile identitatea și cantitatea
    -- (cantitate, um, tip_material_id, serie, atribute->dn / clasa / actionare, proiect_id, aviz_intrare_id, nr_crt_aviz) și locul (nicio
    -- ieșire / mutare, R4); o bucată nu devine și nu încetează să fie alt. Tranzițiile de stare, EXHAUSTIV: sosit → receptionat doar din
    -- PV-ul E3 (scriitorul recepției, marcajul 'pv' al tranzacției); sosit / carantina / receptionat → anulata doar din anularea documentului
    -- (marcajul 'anulare'), inclusiv pasul ei intermediar receptionat → sosit (storno-ul PV-ului, ca azi, înaintea storno-ului intrării).
    -- Orice altceva (carantina → altă stare decât anulata, ieșire, tranzit, montaj, tăiere, pierdut / găsit, corecturi) = refuz.
    IF TG_OP = 'UPDATE' AND (OLD.tip_cod = 'alt' OR NEW.tip_cod = 'alt') THEN
      IF OLD.tip_cod IS DISTINCT FROM NEW.tip_cod
         OR (NEW.cantitate, NEW.um, NEW.tip_material_id, NEW.serie, NEW.proiect_id, NEW.aviz_intrare_id, NEW.nr_crt_aviz,
             NEW.atribute -> 'dn', NEW.atribute -> 'clasa', NEW.atribute -> 'actionare')
            IS DISTINCT FROM (OLD.cantitate, OLD.um, OLD.tip_material_id, OLD.serie, OLD.proiect_id, OLD.aviz_intrare_id, OLD.nr_crt_aviz,
             OLD.atribute -> 'dn', OLD.atribute -> 'clasa', OLD.atribute -> 'actionare') THEN
        RAISE EXCEPTION 'izo E3c: identitatea și cantitatea unei armături (tip alt) nu se schimbă după recepție (bucata %)', OLD.id
          USING ERRCODE = '42501';
      END IF;
      IF (NEW.locatie_tip, NEW.depozit_id, NEW.tronson_id, NEW.locatie_site_id) IS DISTINCT FROM (OLD.locatie_tip, OLD.depozit_id, OLD.tronson_id, OLD.locatie_site_id) THEN
        RAISE EXCEPTION 'armatura_fara_iesire: armăturile / fitingurile de pe avizul de armături rămân în depozit; ieșirea, tranzitul și montajul lor nu sunt disponibile încă (bucata %)', OLD.id USING ERRCODE = '42501';
      END IF;
      IF NEW.stare IS DISTINCT FROM OLD.stare THEN
        v_ctx := regexp_match(coalesce(current_setting('izo.receptie_ctx', true), ''), '^([0-9]+)\|(confirma|pv|anulare|anulare_draft)\|');
        IF current_user IS DISTINCT FROM 'izo_receptie_writer' OR v_ctx IS NULL OR v_ctx[1] IS DISTINCT FROM txid_current()::text
           OR NOT ((v_ctx[2] = 'pv' AND OLD.stare = 'sosit' AND NEW.stare = 'receptionat')
                OR (v_ctx[2] = 'anulare' AND OLD.stare = 'receptionat' AND NEW.stare = 'sosit')
                OR (v_ctx[2] = 'anulare' AND OLD.stare IN ('sosit', 'carantina', 'receptionat') AND NEW.stare = 'anulata')) THEN
          RAISE EXCEPTION 'armatura_fara_iesire: tranziția % → % nu e permisă pe o armătură (tip alt; doar PV-ul și anularea documentului) (bucata %)',
            OLD.stare, NEW.stare, OLD.id USING ERRCODE = '42501';
        END IF;
      END IF;
    END IF;
    -- tip_cod e copie controlată de server: trebuie să bată cu tip_material_id
    IF TG_OP <> 'DELETE' AND NEW.tip_cod IS NOT NULL AND NEW.tip_cod IS DISTINCT FROM public.fn_izo_tip_cod(NEW.tip_material_id) THEN
      RAISE EXCEPTION 'izo: tip_cod % nu bate cu tip_material_id %', NEW.tip_cod, NEW.tip_material_id USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END $f$;

CREATE OR REPLACE FUNCTION public.fn_izo_iesire_cu_aviz(p_cheie uuid, p_depozit integer, p_tronson bigint, p_bucati bigint[], p_data date,
  p_sofer_employee integer, p_sofer_extern text, p_sofer_confirmat boolean, p_vehicul integer, p_nr_auto text, p_destinatar jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_uid uuid:=auth.uid(); v_old public.izo_avize_iesire; v_av public.izo_avize_iesire;
 v_ids bigint[]; v_payload jsonb; v_hash text; v_r jsonb; v_pr bigint; v_emp int;
 v_serie text; v_num int; v_nr text; v_auto text; v_extern text; v_dest jsonb; v_tip text;
 v_antet jsonb; v_cont jsonb; v_m numeric; v_kg numeric; v_motiv text; v_proiect jsonb;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION 'fara_drept' USING ERRCODE='42501'; END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'READ COMMITTED' USING ERRCODE='25001'; END IF;
 -- Order: delivery shared -> LIVE exit key (izo.iesire) -> canonical aviz key -> global key -> authorization
 -- SHARE rows -> series row -> LIVE entry/rate row -> LIVE exit key (reentrant) -> locations -> roots/pieces sorted by id.
 -- Manual exit never locks a series or aviz key. The only reverse edge is rate row vs exit key for the SAME author AND the
 -- SAME key used concurrently by a manual exit: PostgreSQL then aborts one side (40P01), nothing is committed wrongly.
 PERFORM pg_advisory_xact_lock_shared(hashtext('gazpet.livrare_migrare'));
 -- Jakarinos r4/r5 P1: ÎNTÂI exact lock-ul căii manuale (fn_izo_iesire_intern, 20261109b), apoi izo.aviz*. Sub el, o ieșire
 -- manuală cu aceeași cheie nu mai poate fi confirmată între verificarea cheii (mai jos) și apelul LIVE; lock-ul e reentrant,
 -- deci LIVE îl reia fără blocare. Calea manuală nu ia niciodată izo.aviz*, deci ordinea e mereu ieșire → aviz.
 PERFORM pg_advisory_xact_lock(hashtextextended('izo.iesire|'||public.fn_izo_uid()::text||'|'||p_cheie::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('izo.aviz|'||public.fn_izo_uid()||'|'||p_cheie,0));
 -- op_cheie is globally UNIQUE; also serialize different authors reusing it.
 PERFORM pg_advisory_xact_lock(hashtextextended('izo.aviz.global|'||p_cheie,0));
 SELECT array_agg(x ORDER BY x) INTO v_ids FROM unnest(p_bucati) x;
 v_extern:=nullif(btrim(p_sofer_extern),'');
 v_auto:=upper(regexp_replace(btrim(p_nr_auto),'[[:space:]]+',' ','g'));
 v_dest:=p_destinatar;
 v_payload:=jsonb_build_object('depozit',p_depozit,'tronson',p_tronson,'bucati',v_ids,'data',p_data,
 'sofer_employee',p_sofer_employee,'sofer_extern',v_extern,'sofer_confirmat',p_sofer_confirmat,
 'vehicul',p_vehicul,'nr_auto',v_auto,'destinatar',v_dest);
 v_hash:=encode(sha256(convert_to(v_payload::text,'UTF8')),'hex');
 SELECT a.* INTO v_old FROM public.izo_avize_iesire a WHERE a.op_cheie=p_cheie;
 IF FOUND THEN
  IF v_old.emis_de IS DISTINCT FROM v_uid OR v_old.hash_cerere IS DISTINCT FROM v_hash THEN RAISE EXCEPTION 'cheie_refolosita'; END IF;
  IF public.fn_izo_citire(v_old.proiect_id) IS NOT TRUE THEN RAISE EXCEPTION 'fara_drept' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('cod','iesit','aviz',to_jsonb(v_old),'eveniment_ids',v_old.eveniment_ids);
 END IF;
 -- Copilot P1-02: o cheie deja jurnalizată în izo_operatii fără aviz (de ex. o ieșire manuală prin fn_izo_iesire_tronson) ar face
 -- ieșirea LIVE să întoarcă răspunsul vechi „iesit”, iar wrapper-ul ar numerota un aviz pentru o ieșire neefectuată acum. Refuz, fără alocare.
 IF EXISTS(SELECT 1 FROM public.izo_operatii o WHERE o.op_id=p_cheie) THEN RAISE EXCEPTION 'cheie_operatie_existenta'; END IF;
 SELECT t.proiect_id INTO v_pr FROM public.executie_tronsoane t WHERE t.id=p_tronson;
 v_emp:=public.fn_izo_birou_autorizat(v_pr,p_depozit,true);
 IF p_cheie IS NULL OR p_depozit IS NULL OR v_pr IS NULL OR p_data IS NULL OR p_data>(now() AT TIME ZONE 'Europe/Bucharest')::date
 OR p_sofer_confirmat IS NULL OR p_bucati IS NULL OR cardinality(v_ids) NOT BETWEEN 1 AND 200
 OR array_position(v_ids,NULL) IS NOT NULL THEN RAISE EXCEPTION 'parametri_invalizi'; END IF;
 IF (p_sofer_employee IS NOT NULL) = (v_extern IS NOT NULL) OR
 (v_extern IS NOT NULL AND (length(v_extern) NOT BETWEEN 3 AND 200 OR v_extern !~ '[^[:space:]]')) THEN RAISE EXCEPTION 'sofer_invalid'; END IF;
 IF p_sofer_employee IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.employees e WHERE e.id=p_sofer_employee AND e.active IS TRUE)
 THEN RAISE EXCEPTION 'sofer_invalid'; END IF;
 IF p_vehicul IS NOT NULL THEN
  SELECT upper(regexp_replace(btrim(a.nr_inmatriculare),'[[:space:]]+',' ','g')) INTO v_auto FROM public.logistica_active a WHERE a.id=p_vehicul;
  IF NOT FOUND THEN RAISE EXCEPTION 'vehicul_invalid'; END IF;
 END IF;
 IF v_auto IS NULL OR length(v_auto) NOT BETWEEN 3 AND 20 THEN RAISE EXCEPTION 'nr_auto_invalid'; END IF;
 IF jsonb_typeof(v_dest) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'destinatar_invalid'; END IF;
 v_tip:=v_dest->>'tip';
 IF v_tip IS NULL OR v_tip NOT IN ('intern','extern') OR
 (v_tip='intern' AND v_dest<>'{"tip":"intern"}'::jsonb) OR
 (v_tip='extern' AND (v_dest-ARRAY['tip','denumire','cui','adresa']<>'{}'::jsonb OR
 jsonb_typeof(v_dest->'denumire') IS DISTINCT FROM 'string' OR jsonb_typeof(v_dest->'cui') IS DISTINCT FROM 'string' OR
 jsonb_typeof(v_dest->'adresa') IS DISTINCT FROM 'string' OR
 length(btrim(v_dest->>'denumire')) NOT BETWEEN 1 AND 200 OR length(btrim(v_dest->>'cui')) NOT BETWEEN 1 AND 50 OR
 length(btrim(v_dest->>'adresa')) NOT BETWEEN 1 AND 500 OR v_dest->>'denumire' !~ '[^[:space:]]' OR
 v_dest->>'cui' !~ '[^[:space:]]' OR v_dest->>'adresa' !~ '[^[:space:]]')) THEN RAISE EXCEPTION 'destinatar_invalid'; END IF;
 -- E3c (20270311a, R4): armăturile / fitingurile (tip alt) nu ies prin aviz — refuz explicit înaintea alocării numărului; doar bucățile
 -- proiectului tronsonului (una a altui proiect e refuzată mai departe, de fn_izo_iesire_intern, fără să-i dezvăluie tipul)
 IF EXISTS(SELECT 1 FROM public.magazie_bucati b WHERE b.id=ANY(v_ids) AND b.proiect_id=v_pr AND b.tip_cod='alt') THEN
  RAISE EXCEPTION 'armatura_fara_iesire: armăturile / fitingurile de pe avizul de armături rămân în depozit; ieșirea, tranzitul și montajul lor nu sunt disponibile încă (bucata %)',(SELECT min(b.id) FROM public.magazie_bucati b WHERE b.id=ANY(v_ids) AND b.proiect_id=v_pr AND b.tip_cod='alt');
 END IF;
 UPDATE public.izo_avize_serii s SET ultim_nr=s.ultim_nr+1,actualizat_la=clock_timestamp()
 WHERE s.depozit_id=p_depozit AND s.activ RETURNING s.serie,s.ultim_nr INTO v_serie,v_num;
 IF NOT FOUND THEN RAISE EXCEPTION 'fara_serie'; END IF;
 v_nr:=v_serie||' '||lpad(v_num::text,greatest(4,length(v_num::text)),'0');
 v_r:=public.fn_izo_aviz_iesire_intern(p_cheie,p_depozit,p_tronson,v_ids,v_nr,p_data);
 IF v_r->>'cod' IS DISTINCT FROM 'iesit' THEN RAISE EXCEPTION 'iesire_refuzata'; END IF;
 -- Garanția e lock-ul izo.iesire de la început (determinist). Verificarea de mai jos e doar o a doua plasă: operația pentru cheie
 -- trebuie să aibă ora_server = now() a acestei tranzacții (fn_izo_birou_jurnal lasă implicitul); nu e folosită ca identitate.
 IF NOT EXISTS(SELECT 1 FROM public.izo_operatii o WHERE o.op_id=p_cheie AND o.autor_profile_id=public.fn_izo_uid()
  AND o.ora_server=now()) THEN RAISE EXCEPTION 'iesire_nu_e_din_aceasta_cerere'; END IF;
 IF EXISTS(SELECT 1 FROM public.magazie_bucati b WHERE b.id=ANY(v_ids) AND
 -- Curbele n-au lungime în registru (325 pe prod la 27.10): lungimea e cerută doar la țeavă (ca magazie_bucati_izo_registru_check); masa e obligatorie.
 (b.greutate_kg IS NULL OR b.greutate_kg<0 OR (b.lungime_mm IS NULL AND b.tip_cod='teava'))) THEN RAISE EXCEPTION 'instantaneu_incomplet'; END IF;
 SELECT jsonb_agg(jsonb_build_object('bucata_id',b.id,'tip_cod',b.tip_cod,'serie',b.serie,'sarja',b.sarja,'diametru_mm',b.diametru_mm,
 'perete_mm',b.perete_mm,'unghi_curba',b.unghi_curba,'lungime_mm',b.lungime_mm,'greutate_kg',b.greutate_kg) ORDER BY b.id),coalesce(sum(b.lungime_mm),0)/1000.0,sum(b.greutate_kg)
 INTO v_cont,v_m,v_kg FROM public.magazie_bucati b WHERE b.id=ANY(v_ids);
 SELECT jsonb_build_object('id',p.id,'nume',p.nume,'cod_intern',to_jsonb(p)->'cod_intern',
 'beneficiar',to_jsonb(p)->'beneficiar','nr_contract',to_jsonb(p)->'nr_contract','data_contract',to_jsonb(p)->'data_contract')
 INTO v_proiect FROM public.executie_proiecte p WHERE p.id=v_pr;
 v_motiv:=CASE WHEN v_tip='extern' THEN 'Livrare către '||btrim(v_dest->>'denumire') ELSE
 'Transfer intern — materiale puse la dispoziție de beneficiar'||coalesce(' '||nullif(btrim(v_proiect->>'beneficiar'),''),'')||
 coalesce(', contract nr. '||nullif(btrim(v_proiect->>'nr_contract'),'')||coalesce(' / '||nullif(btrim(v_proiect->>'data_contract'),''),''),'') END;
 v_antet:=jsonb_build_object('firma',(SELECT jsonb_object_agg(s.key,s.value) FROM public.logistica_setari s WHERE s.key LIKE 'firma\_%'),
 'proiect',v_proiect,'beneficiar',v_proiect->'beneficiar','contract',jsonb_build_object('nr',v_proiect->'nr_contract','data',v_proiect->'data_contract'),
 'depozit',(SELECT jsonb_build_object('id',d.id,'name',d.name,'adresa',d.adresa) FROM public.logistica_depozite d WHERE d.id=p_depozit),
 'tronson',(SELECT jsonb_build_object('id',t.id,'cod',t.cod,'km_start_m',t.km_start_m,'km_end_m',t.km_end_m)
 FROM public.executie_tronsoane t WHERE t.id=p_tronson),'destinatar',v_dest,'motiv',v_motiv,
 'sofer_nume',coalesce(v_extern,(SELECT e.name FROM public.employees e WHERE e.id=p_sofer_employee)),
 'emitent_nume',(SELECT p.name FROM public.profiles p WHERE p.id=v_uid),'nr_auto',v_auto);
 INSERT INTO public.izo_avize_iesire(proiect_id,depozit_id,tronson_id,serie,numar,data_aviz,emis_de,emis_de_employee_id,
 sofer_employee_id,sofer_extern_nume,sofer_confirmat,semnatura_pana_la,destinatar_tip,destinatar_denumire,destinatar_cui,destinatar_adresa,
 motiv,vehicul_activ_id,nr_auto,op_cheie,hash_cerere,eveniment_ids,antet,continut,total_bucati,total_m,total_kg)
 VALUES(v_pr,p_depozit,p_tronson,v_serie,v_num,p_data,v_uid,v_emp,p_sofer_employee,v_extern,p_sofer_confirmat,
 CASE WHEN p_sofer_employee IS NOT NULL AND p_sofer_confirmat THEN now()+interval '10 minutes' END,
 v_tip,v_dest->>'denumire',v_dest->>'cui',v_dest->>'adresa',v_motiv,p_vehicul,v_auto,p_cheie,v_hash,
 ARRAY(SELECT value::bigint FROM jsonb_array_elements_text(v_r->'eveniment_ids')),v_antet,v_cont,cardinality(v_ids),v_m,v_kg)
 RETURNING * INTO v_av;
 RETURN jsonb_build_object('cod','iesit','aviz',to_jsonb(v_av),'eveniment_ids',v_av.eveniment_ids);
END $f$;

-- ─────────── 4. funcțiile cu alt proprietar: redefinite CA proprietarul (CREATE pe schemă doar cât durează, ca E3b / 20270229f) ───────────
DO $editor$
BEGIN
  GRANT CREATE ON SCHEMA public TO izo_doc_editor;
  SET LOCAL ROLE izo_doc_editor;
  CREATE OR REPLACE FUNCTION public.fn_izo_doc_salveaza(p_doc_id bigint, p_versiune bigint, p_antet jsonb, p_randuri jsonb, p_scanuri jsonb) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  DECLARE v_uid uuid; d public.izo_documente_intrare; v_k text; v_x jsonb; v_tp bigint; v_td integer;
    c_antet constant text[] := ARRAY['furnizor', 'furnizor_cif', 'nr_document', 'data_document', 'cumparator', 'transport_nr', 'nume_proiect', 'lot', 'loc_livrare', 'data_incarcare', 'data_descarcare', 'nr_camion', 'factura', 'importator', 'destinatar', 'referinta_client', 'referinta_furnizor', 'placa_camion_container', 'total_m', 'total_kg', 'total_bucati', 'total_pachete', 'total_net_kg', 'total_brut_kg', 'observatii'];
    c_creare constant text[] := ARRAY['proiect_id', 'depozit_id', 'sablon', 'inlocuieste_document_id', 'motiv_inlocuire'];
    c_rand constant text[] := ARRAY['nr_crt', 'serie', 'sarja', 'lot', 'specificatie', 'dimensiune', 'grad_otel', 'standard', 'izolatie', 'diametru_mm', 'perete_mm', 'greutate_kg', 'lungime_doc_mm', 'lungime_masurata_mm', 'cod', 'item', 'unghi_doc', 'unghi_masurat', 'cantitate', 'pachet_nr', 'dimensiuni_cm', 'net_kg', 'brut_kg', 'decizie', 'motiv', 'observatie', 'tip_material_id', 'dn', 'clasa', 'actionare'];
    c_scan constant text[] := ARRAY['cale', 'sha256_original', 'sha256_pdf', 'marime', 'mime'];
  BEGIN
    v_uid := public.fn_izo_doc_api_verifica();
    IF jsonb_typeof(p_antet) IS DISTINCT FROM 'object' OR jsonb_typeof(p_randuri) IS DISTINCT FROM 'array'
       OR (p_scanuri IS NOT NULL AND jsonb_typeof(p_scanuri) IS DISTINCT FROM 'array') THEN
      RAISE EXCEPTION 'izo E3: p_antet trebuie să fie obiect, p_randuri listă, p_scanuri listă sau null' USING ERRCODE = '22023';
    END IF;
    SELECT k INTO v_k FROM jsonb_object_keys(p_antet) k WHERE k <> ALL (c_antet || c_creare) LIMIT 1;
    IF v_k IS NOT NULL THEN RAISE EXCEPTION 'izo E3: cheie necunoscută în antet: %', v_k USING ERRCODE = '22023'; END IF;
    FOR v_x IN SELECT x FROM jsonb_array_elements(p_randuri) x LOOP
      IF jsonb_typeof(v_x) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'izo E3: un rând nu e obiect' USING ERRCODE = '22023'; END IF;
      SELECT k INTO v_k FROM jsonb_object_keys(v_x) k WHERE k <> ALL (c_rand) LIMIT 1;
      IF v_k IS NOT NULL THEN RAISE EXCEPTION 'izo E3: cheie necunoscută în rând: %', v_k USING ERRCODE = '22023'; END IF;
    END LOOP;
    IF p_scanuri IS NOT NULL THEN
      FOR v_x IN SELECT x FROM jsonb_array_elements(p_scanuri) x LOOP
        IF jsonb_typeof(v_x) IS DISTINCT FROM 'object'
           OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(v_x) k) IS DISTINCT FROM (SELECT array_agg(k ORDER BY k) FROM unnest(c_scan) k) THEN
          RAISE EXCEPTION 'izo E3: un scan din manifest are exact cheile cale, sha256_original, sha256_pdf, marime, mime' USING ERRCODE = '22023';
        END IF;
      END LOOP;
    END IF;
    IF p_doc_id IS NULL THEN
      IF p_versiune IS NOT NULL THEN RAISE EXCEPTION 'izo E3: la creare p_versiune e NULL' USING ERRCODE = '22023'; END IF;
      IF NOT public.fn_izo_doc_autorizare_lock((p_antet ->> 'proiect_id')::bigint, (p_antet ->> 'depozit_id')::integer) THEN
        RAISE EXCEPTION 'izo E3: nu ești gestionar pe acest proiect și depozit' USING ERRCODE = '42501';
      END IF;
      IF coalesce(public.fn_izo_nivel((p_antet ->> 'proiect_id')::bigint), 'off') NOT IN ('stoc', 'montaj') THEN
        RAISE EXCEPTION 'izo E3: proiectul nu are registrul de țeavă activ' USING ERRCODE = '42501';
      END IF;
      IF NOT public.fn_izo_loc_valid((p_antet ->> 'proiect_id')::bigint, (p_antet ->> 'depozit_id')::integer, NULL) THEN
        RAISE EXCEPTION 'izo E3: depozitul nu e activ sau nu e pe site-ul proiectului' USING ERRCODE = '23514';
      END IF;
      -- r5f (#825 NO-GO): ținta înlocuirii se verifică și se autorizează ÎNAINTEA INSERT-ului — altfel FK-ul (23503) / UNIQUE-ul
      -- (23505) de pe inlocuieste_document_id ar spune dacă un document inaccesibil există sau e deja înlocuit (oracle între
      -- proiecte). „Nu există” și „există, dar nu e al tău” dau același mesaj; UNIQUE-ul rămâne arbitrul, după autorizare
      IF p_antet ->> 'inlocuieste_document_id' IS NOT NULL THEN
        SELECT t.proiect_id, t.depozit_id INTO v_tp, v_td FROM public.izo_documente_intrare t
         WHERE t.id = (p_antet ->> 'inlocuieste_document_id')::bigint AND t.stare = 'anulat' FOR SHARE;
        IF NOT FOUND OR NOT public.fn_izo_doc_autorizare_lock(v_tp, v_td) THEN
          RAISE EXCEPTION 'izo E3: documentul înlocuit nu există, nu e anulat sau nu ai acces la el' USING ERRCODE = '23514';
        END IF;
      END IF;
      INSERT INTO public.izo_documente_intrare (proiect_id, depozit_id, sablon, inlocuieste_document_id, motiv_inlocuire, creat_de, furnizor, furnizor_cif, nr_document, data_document, cumparator, transport_nr, nume_proiect, lot, loc_livrare, data_incarcare, data_descarcare, nr_camion, factura, importator, destinatar, referinta_client, referinta_furnizor, placa_camion_container, total_m, total_kg, total_bucati, total_pachete, total_net_kg, total_brut_kg, observatii)
      VALUES ((p_antet ->> 'proiect_id')::bigint, (p_antet ->> 'depozit_id')::integer, p_antet ->> 'sablon',
              (p_antet ->> 'inlocuieste_document_id')::bigint, p_antet ->> 'motiv_inlocuire', v_uid, p_antet ->> 'furnizor', p_antet ->> 'furnizor_cif', p_antet ->> 'nr_document', (p_antet ->> 'data_document')::date, p_antet ->> 'cumparator', p_antet ->> 'transport_nr', p_antet ->> 'nume_proiect', p_antet ->> 'lot', p_antet ->> 'loc_livrare', (p_antet ->> 'data_incarcare')::date, (p_antet ->> 'data_descarcare')::date, p_antet ->> 'nr_camion', p_antet ->> 'factura', p_antet ->> 'importator', p_antet ->> 'destinatar', p_antet ->> 'referinta_client', p_antet ->> 'referinta_furnizor', p_antet ->> 'placa_camion_container', (p_antet ->> 'total_m')::numeric, (p_antet ->> 'total_kg')::numeric, (p_antet ->> 'total_bucati')::integer, (p_antet ->> 'total_pachete')::integer, (p_antet ->> 'total_net_kg')::numeric, (p_antet ->> 'total_brut_kg')::numeric, p_antet ->> 'observatii')
      RETURNING * INTO d;
    ELSE
      SELECT * INTO d FROM public.izo_documente_intrare WHERE id = p_doc_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'izo E3: documentul % nu există', p_doc_id USING ERRCODE = '22023'; END IF;
      IF NOT public.fn_izo_doc_autorizare_lock(d.proiect_id, d.depozit_id) THEN
        RAISE EXCEPTION 'izo E3: nu ești gestionar pe proiectul și depozitul documentului' USING ERRCODE = '42501';
      END IF;
      IF d.stare <> 'draft' THEN RAISE EXCEPTION 'izo E3: documentul e %; se editează doar ciornele', d.stare USING ERRCODE = '42501'; END IF;
      IF p_versiune IS DISTINCT FROM d.versiune THEN
        RAISE EXCEPTION 'izo E3: documentul s-a schimbat între timp (versiunea %, trimisă %) — reîncarcă', d.versiune, p_versiune USING ERRCODE = '40001';
      END IF;
      IF (p_antet ? 'proiect_id' AND (p_antet ->> 'proiect_id')::bigint IS DISTINCT FROM d.proiect_id)
         OR (p_antet ? 'depozit_id' AND (p_antet ->> 'depozit_id')::integer IS DISTINCT FROM d.depozit_id)
         OR (p_antet ? 'sablon' AND p_antet ->> 'sablon' IS DISTINCT FROM d.sablon)
         OR (p_antet ? 'inlocuieste_document_id' AND (p_antet ->> 'inlocuieste_document_id')::bigint IS DISTINCT FROM d.inlocuieste_document_id)
         OR (p_antet ? 'motiv_inlocuire' AND p_antet ->> 'motiv_inlocuire' IS DISTINCT FROM d.motiv_inlocuire) THEN
        RAISE EXCEPTION 'izo E3: proiectul / depozitul / șablonul / înlocuirea nu se schimbă după creare (document nou)' USING ERRCODE = '22023';
      END IF;
      UPDATE public.izo_documente_intrare SET
        furnizor = p_antet ->> 'furnizor',
        furnizor_cif = p_antet ->> 'furnizor_cif',
        nr_document = p_antet ->> 'nr_document',
        data_document = (p_antet ->> 'data_document')::date,
        cumparator = p_antet ->> 'cumparator',
        transport_nr = p_antet ->> 'transport_nr',
        nume_proiect = p_antet ->> 'nume_proiect',
        lot = p_antet ->> 'lot',
        loc_livrare = p_antet ->> 'loc_livrare',
        data_incarcare = (p_antet ->> 'data_incarcare')::date,
        data_descarcare = (p_antet ->> 'data_descarcare')::date,
        nr_camion = p_antet ->> 'nr_camion',
        factura = p_antet ->> 'factura',
        importator = p_antet ->> 'importator',
        destinatar = p_antet ->> 'destinatar',
        referinta_client = p_antet ->> 'referinta_client',
        referinta_furnizor = p_antet ->> 'referinta_furnizor',
        placa_camion_container = p_antet ->> 'placa_camion_container',
        total_m = (p_antet ->> 'total_m')::numeric,
        total_kg = (p_antet ->> 'total_kg')::numeric,
        total_bucati = (p_antet ->> 'total_bucati')::integer,
        total_pachete = (p_antet ->> 'total_pachete')::integer,
        total_net_kg = (p_antet ->> 'total_net_kg')::numeric,
        total_brut_kg = (p_antet ->> 'total_brut_kg')::numeric,
        observatii = p_antet ->> 'observatii',
        versiune = versiune + 1, updated_at = now()
       WHERE id = d.id RETURNING * INTO d;
    END IF;
    -- înlocuirea (r5d §13.4 + r5e): ținta există, e anulată (finală), nu e documentul curent, iar utilizatorul e autorizat și pe
    -- proiectul / depozitul ȚINTEI (gestionar acolo sau owner); revalidată sub lock la fiecare salvare. Mesaj generic: nu
    -- dezvăluie dacă ținta există pe un proiect inaccesibil
    IF d.inlocuieste_document_id IS NOT NULL THEN
      SELECT t.proiect_id, t.depozit_id INTO v_tp, v_td FROM public.izo_documente_intrare t
       WHERE t.id = d.inlocuieste_document_id AND t.stare = 'anulat' AND t.id <> d.id FOR SHARE;
      IF NOT FOUND OR NOT public.fn_izo_doc_autorizare_lock(v_tp, v_td) THEN
        RAISE EXCEPTION 'izo E3: documentul înlocuit nu există, nu e anulat sau nu ai acces la el' USING ERRCODE = '23514';
      END IF;
    END IF;
    -- r5f (#825 NO-GO) + E3c (20270311a, R9 / D2 = a): cantitatea, pe șablonul documentului (cunoscut abia după autorizare, sub lock) —
    -- șabloanele vechi: 1 rând = 1 bucată, cantitatea goală (= 1) sau 1, ca înainte (și garda rândului); aviz_armaturi: obligatorie, număr
    -- întreg ≥ 1, iar > 1 doar fără serie (un rând cu serie = o bucată)
    FOR v_x IN SELECT x FROM jsonb_array_elements(p_randuri) x LOOP
      IF d.sablon = 'aviz_armaturi' THEN
        IF v_x ->> 'cantitate' IS NULL OR (v_x ->> 'cantitate')::numeric < 1 OR (v_x ->> 'cantitate')::numeric <> trunc((v_x ->> 'cantitate')::numeric) THEN
          RAISE EXCEPTION 'izo E3c: rândul %: cantitatea e obligatorie pe avizul de armături, număr întreg ≥ 1 (e %)', v_x ->> 'nr_crt',
            coalesce(v_x ->> 'cantitate', 'goală') USING ERRCODE = '23514';
        END IF;
        IF (v_x ->> 'cantitate')::numeric > 1 AND v_x ->> 'serie' IS NOT NULL THEN
          RAISE EXCEPTION 'izo E3c: rândul %: cantitatea % cu serie — un rând cu serie = o bucată; cantitatea > 1 doar pe rândurile fără serie',
            v_x ->> 'nr_crt', v_x ->> 'cantitate' USING ERRCODE = '23514';
        END IF;
      ELSIF v_x ->> 'cantitate' IS NOT NULL AND (v_x ->> 'cantitate')::numeric IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION 'izo E3: rândul %: cantitatea e %; un rând = o bucată (cantitate 1 sau goală) — fiecare bucată pe rândul ei, cu seria ei',
          v_x ->> 'nr_crt', v_x ->> 'cantitate' USING ERRCODE = '23514';
      END IF;
    END LOOP;
    DELETE FROM public.izo_documente_intrare_randuri WHERE document_id = d.id;
    INSERT INTO public.izo_documente_intrare_randuri (document_id, nr_crt, serie, sarja, lot, specificatie, dimensiune, grad_otel, standard, izolatie, diametru_mm, perete_mm, greutate_kg, lungime_doc_mm, lungime_masurata_mm, cod, item, unghi_doc, unghi_masurat, cantitate, pachet_nr, dimensiuni_cm, net_kg, brut_kg, decizie, motiv, observatie, tip_material_id, dn, clasa, actionare)
    SELECT d.id, (x ->> 'nr_crt')::integer, x ->> 'serie', x ->> 'sarja', x ->> 'lot', x ->> 'specificatie', x ->> 'dimensiune', x ->> 'grad_otel', x ->> 'standard', x ->> 'izolatie', (x ->> 'diametru_mm')::integer, (x ->> 'perete_mm')::numeric, (x ->> 'greutate_kg')::numeric, (x ->> 'lungime_doc_mm')::integer, (x ->> 'lungime_masurata_mm')::integer, x ->> 'cod', x ->> 'item', (x ->> 'unghi_doc')::numeric, (x ->> 'unghi_masurat')::numeric, (x ->> 'cantitate')::integer, x ->> 'pachet_nr', x ->> 'dimensiuni_cm', (x ->> 'net_kg')::numeric, (x ->> 'brut_kg')::numeric, coalesce(x ->> 'decizie', 'primit'), x ->> 'motiv', x ->> 'observatie', (x ->> 'tip_material_id')::integer, (x ->> 'dn')::integer, x ->> 'clasa', x ->> 'actionare' FROM jsonb_array_elements(p_randuri) x;
    IF p_scanuri IS NOT NULL THEN
      DELETE FROM public.izo_documente_scanuri WHERE document_id = d.id;
      INSERT INTO public.izo_documente_scanuri (document_id, cale, sha256_original, sha256_pdf, marime, mime)
      SELECT d.id, x ->> 'cale', x ->> 'sha256_original', x ->> 'sha256_pdf', (x ->> 'marime')::bigint, x ->> 'mime' FROM jsonb_array_elements(p_scanuri) x;
      IF EXISTS (SELECT 1 FROM public.izo_documente_scanuri s WHERE s.document_id = d.id AND NOT public.fn_izo_scan_exista(s.cale)) THEN
        RAISE EXCEPTION 'izo E3: un scan din manifest nu există în Storage (încarcă-l întâi)' USING ERRCODE = '23514';
      END IF;
    END IF;
    INSERT INTO public.izo_documente_istoric(document_id,versiune,salvat_de,salvat_rol,continut,hash,diff,baza)
    SELECT d.id,d.versiune,v_uid,session_user,public.fn_izo_doc_instantaneu(d.id),public.fn_izo_doc_hash(d.id),
      public.fn_izo_doc_diff((SELECT ist.continut FROM public.izo_documente_istoric ist WHERE ist.document_id=d.id ORDER BY ist.versiune DESC LIMIT 1),public.fn_izo_doc_instantaneu(d.id)),
      NOT EXISTS(SELECT 1 FROM public.izo_documente_istoric ist WHERE ist.document_id=d.id);
    RETURN jsonb_build_object('istoric_versiune', d.versiune, 'document_id', d.id, 'versiune', d.versiune, 'hash', public.fn_izo_doc_hash(d.id));
  END $f$;
  RESET ROLE;
  REVOKE CREATE ON SCHEMA public FROM izo_doc_editor;
  IF has_schema_privilege('izo_doc_editor', 'public', 'CREATE') OR current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270311a: CREATE ramas la izo_doc_editor sau rolul nerestabilit';
  END IF;
END $editor$;

DO $receptie$
BEGIN
  GRANT CREATE ON SCHEMA public TO izo_receptie_writer;
  SET LOCAL ROLE izo_receptie_writer;
  CREATE OR REPLACE FUNCTION public.fn_izo_doc_confirma(p_doc_id bigint, p_versiune bigint, p_hash text) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  DECLARE d public.izo_documente_intrare; v_bloc jsonb; v_avert jsonb; v_ev bigint; v_id bigint; r record; v_n integer; v_m integer;
    v_bucati bigint[] := '{}'; v_tp bigint; v_td integer; v_tip_ev text; v_q_rand numeric; v_q_buc numeric;
  BEGIN
    PERFORM public.fn_izo_doc_api_verifica();
    IF p_doc_id IS NULL OR p_versiune IS NULL OR p_hash IS NULL THEN
      RAISE EXCEPTION 'izo E3: documentul, versiunea și hash-ul (din verificare) sunt obligatorii' USING ERRCODE = '22023';
    END IF;
    -- 1. documentul
    SELECT * INTO d FROM public.izo_documente_intrare WHERE id = p_doc_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'izo E3: documentul % nu există', p_doc_id USING ERRCODE = '22023'; END IF;
    -- 2. autorizarea, sub lock
    IF NOT public.fn_izo_doc_autorizare_lock(d.proiect_id, d.depozit_id) THEN
      RAISE EXCEPTION 'izo E3: nu ești gestionar pe proiectul și depozitul documentului' USING ERRCODE = '42501';
    END IF;
    IF d.stare = 'confirmat' THEN
      IF d.hash_confirmat = p_hash THEN   -- retry după un răspuns pierdut: același conținut, fără scrieri
        RETURN jsonb_build_object('document_id', d.id, 'eveniment_id', d.eveniment_intrare_id,
          'bucati', (SELECT coalesce(jsonb_agg(x.bucata_id ORDER BY x.nr_crt), '[]'::jsonb) FROM public.izo_documente_intrare_randuri x
                      WHERE x.document_id = d.id AND x.bucata_id IS NOT NULL),
          'avertismente', coalesce(d.avertismente, '[]'::jsonb), 'versiune', d.versiune, 'idempotent', true);
      END IF;
      RAISE EXCEPTION 'izo E3: documentul e deja confirmat cu alt conținut' USING ERRCODE = '23505';
    END IF;
    IF d.stare <> 'draft' THEN RAISE EXCEPTION 'izo E3: documentul e %', d.stare USING ERRCODE = '42501'; END IF;
    -- 3–4. locurile, tabelele, advisory-ul partajat pe proiect (r5f, #825 NO-GO: semnătura explicită VARIADIC bigint[] = cea din
    -- GRANT; un overload scalar fn_izo_lock_partajat(bigint) nu mai poate umbri apelul)
    PERFORM public.fn_izo_blocheaza_locuri(d.proiect_id, ARRAY[d.depozit_id], '{}'::bigint[]);
    PERFORM public.fn_izo_blocheaza_tabele();
    PERFORM public.fn_izo_lock_partajat(VARIADIC ARRAY[d.proiect_id]);
    -- 6. revalidarea pe starea comisă
    IF d.versiune <> p_versiune OR public.fn_izo_doc_hash(d.id) IS DISTINCT FROM p_hash THEN
      RAISE EXCEPTION 'izo E3: documentul s-a schimbat de la verificare (versiunea %, trimisă %) — verifică din nou', d.versiune, p_versiune
        USING ERRCODE = '40001';
    END IF;
    IF coalesce(public.fn_izo_nivel(d.proiect_id), 'off') NOT IN ('stoc', 'montaj') THEN
      RAISE EXCEPTION 'izo E3: proiectul nu are registrul de țeavă activ' USING ERRCODE = '42501';
    END IF;
    IF d.depozit_id IS NULL OR NOT public.fn_izo_loc_valid(d.proiect_id, d.depozit_id, NULL) THEN
      RAISE EXCEPTION 'izo E3: depozitul nu e activ sau nu e pe site-ul proiectului' USING ERRCODE = '23514';
    END IF;
    IF d.inlocuieste_document_id IS NOT NULL THEN
      SELECT t.proiect_id, t.depozit_id INTO v_tp, v_td FROM public.izo_documente_intrare t
       WHERE t.id = d.inlocuieste_document_id AND t.stare = 'anulat' AND t.id <> d.id FOR SHARE;
      IF NOT FOUND OR NOT public.fn_izo_doc_autorizare_lock(v_tp, v_td) THEN
        RAISE EXCEPTION 'izo E3: documentul înlocuit nu există, nu e anulat sau nu ai acces la el' USING ERRCODE = '23514';
      END IF;
    END IF;
    -- 7. blocantele (recalculate: totaluri, motive, valori, serii, coliziuni, scanuri) și avertismentele
    v_bloc := public.fn_izo_doc_blocante(d.id);
    IF jsonb_array_length(v_bloc) > 0 THEN
      RAISE EXCEPTION 'izo E3: documentul are blocante: %', v_bloc USING ERRCODE = '23514';
    END IF;
    v_avert := public.fn_izo_doc_avertismente(d.id);
    -- E3c (20270311a, R6): tipul evenimentului de intrare pe șablon, fără ramură ELSE (un șablon neprevăzut = excepție, înaintea scrierilor)
    v_tip_ev := CASE d.sablon WHEN 'aviz_teava' THEN 'intrare_aviz' WHEN 'lista_ambalare_curbe' THEN 'intrare_lista_ambalare'
                              WHEN 'aviz_armaturi' THEN 'intrare_aviz_armaturi' END;
    IF v_tip_ev IS NULL THEN RAISE EXCEPTION 'izo E3c: șablon neprevăzut %', d.sablon USING ERRCODE = '23514'; END IF;
    -- 8. marcajul (contextul operației), apoi doar DML static
    PERFORM public.fn_izo_receptie_marcheaza('confirma', d.id, d.proiect_id, d.depozit_id, d.versiune, p_hash);
    BEGIN
      INSERT INTO public.magazie_bucati_evenimente (tip, proiect_id, document_tip, document_id, motiv, aplicat_de, server_ver)
      VALUES (v_tip_ev, d.proiect_id, 'doc_intrare',
              d.id::text, p_hash, public.fn_izo_uid(), nextval('public.izo_server_ver_seq'))
      RETURNING id INTO v_ev;
      FOR r IN SELECT x.id, x.nr_crt FROM public.izo_documente_intrare_randuri x
                WHERE x.document_id = d.id AND x.decizie IN ('primit', 'primit_neconform') ORDER BY x.nr_crt LOOP
        v_id := nextval('public.magazie_bucati_id_seq');
        INSERT INTO public.magazie_bucati /*C*/ (id, uid, radacina_id, server_ver, proiect_id, comanda_furnizor_id, tip_material_id, serie, sarja, dimensiune, grad_otel, standard, lungime_m, lungime_originala_m, greutate_kg, unghi_curba, cantitate, um, provenienta, izolatie, furnizor, producator, sursa_receptie, fara_packing_list, nr_document, data_receptie, mtc_path, stare, locatie_tip, locatie_site_id, executie_teava_id, atribute, observatii, receptionat_de, receptionat_la, created_by, tip_cod, parinte_id, cod_bucata, capat_stanga, capat_dreapta, dezambiguare, lungime_aviz_mm, lungime_masurata_mm, lungime_mm, lungime_calculata, perete_mm, diametru_mm, lot, aviz_intrare_id, nr_crt_aviz, bend_no, capat_marcaj, depozit_id, tronson_id)
        SELECT v_id, gen_random_uuid(), v_id, nextval('public.izo_server_ver_seq'), x.proiect_id, x.comanda_furnizor_id, x.tip_material_id, x.serie, x.sarja, x.dimensiune, x.grad_otel, x.standard, x.lungime_m, x.lungime_originala_m, x.greutate_kg, x.unghi_curba, x.cantitate, x.um, x.provenienta, x.izolatie, x.furnizor, x.producator, x.sursa_receptie, x.fara_packing_list, x.nr_document, x.data_receptie, x.mtc_path, x.stare, x.locatie_tip, x.locatie_site_id, x.executie_teava_id, x.atribute, x.observatii, x.receptionat_de, x.receptionat_la, x.created_by, x.tip_cod, x.parinte_id, x.cod_bucata, x.capat_stanga, x.capat_dreapta, x.dezambiguare, x.lungime_aviz_mm, x.lungime_masurata_mm, x.lungime_mm, x.lungime_calculata, x.perete_mm, x.diametru_mm, x.lot, x.aviz_intrare_id, x.nr_crt_aviz, x.bend_no, x.capat_marcaj, x.depozit_id, x.tronson_id
          FROM jsonb_populate_record(NULL::public.magazie_bucati, public.fn_izo_doc_bucata_asteptata(d.id, r.nr_crt)) x;
        INSERT INTO public.magazie_bucati_miscari (eveniment_id, proiect_id, bucata_id, rol, stare_dupa, in_loc, lungime_mm, server_ver)
        SELECT v_ev, d.proiect_id, b.id, 'nascut', b.stare, jsonb_build_object('tip', 'depozit', 'depozit_id', d.depozit_id), b.lungime_mm,
               nextval('public.izo_server_ver_seq')
          FROM public.magazie_bucati b WHERE b.id = v_id;
        UPDATE public.izo_documente_intrare_randuri SET bucata_id = v_id WHERE id = r.id;
        v_bucati := v_bucati || v_id;
      END LOOP;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'izo E3: o serie din document a fost înregistrată între timp de alt document (sau există deja în registru): %', SQLERRM
        USING ERRCODE = '23505';
    END;
    -- reconcilierea, înainte de RETURN
    SELECT count(*) INTO v_n FROM public.magazie_bucati_miscari WHERE eveniment_id = v_ev AND rol = 'nascut';
    SELECT count(*) INTO v_m FROM public.izo_documente_intrare_randuri WHERE document_id = d.id AND decizie IN ('primit', 'primit_neconform');
    -- E3c (20270311a, R1'): două mărimi, separat, pe rândurile primit + primit_neconform (NU pe cele refuzate):
    --   (a) rânduri = bucăți născute = mișcări, pe ACEEAȘI mulțime (fiecare rând are bucata lui, născută pe evenimentul de intrare);
    --   (b) suma(rând.cantitate) = suma(bucată.cantitate). Șabloanele vechi păstrează și regula r5f (#825): suma cantităților (goală = 1) = rândurile
    SELECT coalesce(sum(coalesce(x.cantitate, 1)), 0), coalesce(sum(b.cantitate), 0) INTO v_q_rand, v_q_buc
      FROM public.izo_documente_intrare_randuri x LEFT JOIN public.magazie_bucati b ON b.id = x.bucata_id
     WHERE x.document_id = d.id AND x.decizie IN ('primit', 'primit_neconform');
    IF v_n <> v_m OR cardinality(v_bucati) <> v_m
       OR (d.sablon <> 'aviz_armaturi' AND v_q_rand <> v_m)
       OR v_q_rand IS DISTINCT FROM v_q_buc
       OR (SELECT count(*) FROM public.izo_documente_intrare_randuri WHERE document_id = d.id AND bucata_id IS NOT NULL) <> v_m
       OR EXISTS (SELECT 1 FROM public.izo_documente_intrare_randuri x WHERE x.document_id = d.id AND x.decizie IN ('primit', 'primit_neconform')
                   AND NOT EXISTS (SELECT 1 FROM public.magazie_bucati_miscari m WHERE m.eveniment_id = v_ev AND m.rol = 'nascut' AND m.bucata_id = x.bucata_id)) THEN
      RAISE EXCEPTION 'izo E3: reconcilierea confirmării a eșuat (mișcări %, rânduri primite %, cantitate pe rânduri %, cantitate pe bucăți %)',
        v_n, v_m, v_q_rand, v_q_buc;
    END IF;
    UPDATE public.izo_documente_intrare SET stare = 'confirmat', hash_confirmat = p_hash, avertismente = v_avert,
           confirmat_de = public.fn_izo_uid(), confirmat_la = now(), eveniment_intrare_id = v_ev, versiune = versiune + 1, updated_at = now()
     WHERE id = d.id RETURNING * INTO d;
    RETURN jsonb_build_object('document_id', d.id, 'eveniment_id', v_ev, 'bucati', to_jsonb(v_bucati), 'avertismente', v_avert,
                              'versiune', d.versiune, 'idempotent', false);
  END $f$;
  CREATE OR REPLACE FUNCTION public.fn_izo_doc_pv(p_doc_id bigint, p_versiune bigint, p_pv_nr text, p_pv_data date) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  DECLARE d public.izo_documente_intrare; v_canon text; v_ev bigint; v_set bigint[]; v_upd bigint[]; v_err jsonb; v_tip text; v_nr bigint; v_cant numeric;
  BEGIN
    PERFORM public.fn_izo_doc_api_verifica();
    IF p_doc_id IS NULL OR p_versiune IS NULL OR p_pv_data IS NULL OR p_pv_nr IS NULL OR char_length(btrim(p_pv_nr)) NOT BETWEEN 1 AND 80 THEN
      RAISE EXCEPTION 'izo E3: documentul, versiunea, numărul și data PV-ului sunt obligatorii' USING ERRCODE = '22023';
    END IF;
    v_canon := upper(regexp_replace(btrim(p_pv_nr), '[[:space:]]+', ' ', 'g'));
    IF position('|' IN v_canon) > 0 THEN RAISE EXCEPTION 'izo E3: numărul PV-ului nu poate conține „|”' USING ERRCODE = '22023'; END IF;
    SELECT * INTO d FROM public.izo_documente_intrare WHERE id = p_doc_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'izo E3: documentul % nu există', p_doc_id USING ERRCODE = '22023'; END IF;
    IF NOT public.fn_izo_doc_autorizare_lock(d.proiect_id, d.depozit_id) THEN
      RAISE EXCEPTION 'izo E3: nu ești gestionar pe proiectul și depozitul documentului' USING ERRCODE = '42501';
    END IF;
    IF d.stare <> 'confirmat' THEN RAISE EXCEPTION 'izo E3: PV-ul se pune doar pe un document confirmat (e %)', d.stare USING ERRCODE = '42501'; END IF;
    IF d.eveniment_pv_id IS NOT NULL THEN
      IF d.pv_nr_canon = v_canon AND d.pv_data = p_pv_data THEN
        -- E3c (20270311a, R3''): răspunsul la retry din setul ISTORIC — mișcările evenimentului PV, nu starea curentă a bucăților:
        -- rânduri = mișcările; cantitate = suma cantităților bucăților lor (imuabilă la alt, 1 la țeavă / curbă); bucăți = rânduri (compatibilitate)
        SELECT count(*), coalesce(sum(b.cantitate), 0) INTO v_nr, v_cant
          FROM public.magazie_bucati_miscari m JOIN public.magazie_bucati b ON b.id = m.bucata_id WHERE m.eveniment_id = d.eveniment_pv_id;
        RETURN jsonb_build_object('document_id', d.id, 'eveniment_pv_id', d.eveniment_pv_id,
          'bucati_receptionate', v_nr, 'randuri_receptionate', v_nr, 'cantitate_receptionata', v_cant,
          'avertismente', '[]'::jsonb, 'versiune', d.versiune, 'idempotent', true);
      END IF;
      RAISE EXCEPTION 'izo E3: documentul are deja PV-ul % / %', d.pv_nr, d.pv_data USING ERRCODE = '23505';
    END IF;
    IF d.versiune <> p_versiune THEN
      RAISE EXCEPTION 'izo E3: documentul s-a schimbat între timp (versiunea %, trimisă %)', d.versiune, p_versiune USING ERRCODE = '40001';
    END IF;
    PERFORM public.fn_izo_blocheaza_locuri(d.proiect_id, ARRAY[d.depozit_id], '{}'::bigint[]);
    PERFORM public.fn_izo_blocheaza_tabele();
    PERFORM public.fn_izo_lock_partajat(VARIADIC ARRAY[d.proiect_id]);   -- r5f (#825 NO-GO): semnătura din GRANT, explicit
    PERFORM 1 FROM public.magazie_bucati b
      WHERE b.id IN (SELECT x.bucata_id FROM public.izo_documente_intrare_randuri x WHERE x.document_id = d.id AND x.bucata_id IS NOT NULL)
      ORDER BY b.id FOR UPDATE;
    IF coalesce(public.fn_izo_nivel(d.proiect_id), 'off') NOT IN ('stoc', 'montaj') OR NOT public.fn_izo_loc_valid(d.proiect_id, d.depozit_id, NULL) THEN
      RAISE EXCEPTION 'izo E3: registrul nu e activ pe proiect sau depozitul nu mai e valid' USING ERRCODE = '42501';
    END IF;
    -- E3c (20270311a, R3): harta COMPLETĂ șablon → tip_cod (fără ramură ELSE; un șablon neprevăzut = excepție)
    v_tip := CASE d.sablon WHEN 'aviz_teava' THEN 'teava' WHEN 'lista_ambalare_curbe' THEN 'curba' WHEN 'aviz_armaturi' THEN 'alt' END;
    IF v_tip IS NULL THEN RAISE EXCEPTION 'izo E3c: șablon neprevăzut %', d.sablon USING ERRCODE = '23514'; END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('nr_crt', x.nr_crt, 'bucata_id', x.bucata_id, 'motiv',
             CASE WHEN x.bucata_id IS NULL THEN 'rândul n-are bucată — document corupt'
                  WHEN b.id IS NULL THEN 'bucata nu mai există'
                  WHEN b.aviz_intrare_id IS DISTINCT FROM d.id OR b.nr_crt_aviz IS DISTINCT FROM x.nr_crt OR b.proiect_id IS DISTINCT FROM d.proiect_id
                       OR b.tip_cod IS DISTINCT FROM v_tip THEN 'bucata nu mai aparține rândului / documentului'
                  WHEN b.stare <> 'sosit' THEN 'starea e ' || b.stare
                  ELSE 'nu mai e în depozitul documentului' END) ORDER BY x.nr_crt), '[]'::jsonb)
      INTO v_err
      FROM public.izo_documente_intrare_randuri x LEFT JOIN public.magazie_bucati b ON b.id = x.bucata_id
     WHERE x.document_id = d.id AND x.decizie = 'primit'
       AND (x.bucata_id IS NULL OR b.id IS NULL OR b.aviz_intrare_id IS DISTINCT FROM d.id OR b.nr_crt_aviz IS DISTINCT FROM x.nr_crt
            OR b.proiect_id IS DISTINCT FROM d.proiect_id OR b.tip_cod IS DISTINCT FROM v_tip OR b.stare <> 'sosit'
            OR b.depozit_id IS DISTINCT FROM d.depozit_id OR b.tronson_id IS NOT NULL);
    IF jsonb_array_length(v_err) > 0 THEN
      RAISE EXCEPTION 'izo E3: bucăți ieșite / modificate înainte de PV — decizie: %', v_err USING ERRCODE = '23514';
    END IF;
    SELECT coalesce(array_agg(x.bucata_id ORDER BY x.bucata_id), '{}') INTO v_set
      FROM public.izo_documente_intrare_randuri x WHERE x.document_id = d.id AND x.decizie = 'primit';
    PERFORM public.fn_izo_receptie_marcheaza('pv', d.id, d.proiect_id, d.depozit_id, d.versiune, v_canon || '|' || p_pv_data::text);
    INSERT INTO public.magazie_bucati_evenimente (tip, proiect_id, document_tip, document_id, motiv, aplicat_de, server_ver)
    VALUES ('receptie_pv', d.proiect_id, 'doc_intrare', d.id::text, 'PV ' || v_canon || ' / ' || p_pv_data::text, public.fn_izo_uid(),
            nextval('public.izo_server_ver_seq'))
    RETURNING id INTO v_ev;
    WITH u AS (UPDATE public.magazie_bucati SET stare = 'receptionat', server_ver = nextval('public.izo_server_ver_seq'), updated_at = now()
                WHERE id = ANY (v_set) AND stare = 'sosit' RETURNING id)
    SELECT coalesce(array_agg(id ORDER BY id), '{}') INTO v_upd FROM u;
    IF v_upd IS DISTINCT FROM v_set THEN RAISE EXCEPTION 'izo E3: reconcilierea PV-ului a eșuat (% față de %)', cardinality(v_upd), cardinality(v_set); END IF;
    INSERT INTO public.magazie_bucati_miscari (eveniment_id, proiect_id, bucata_id, rol, stare_inainte, stare_dupa, server_ver)
    SELECT v_ev, d.proiect_id, x, 'stare', 'sosit', 'receptionat', nextval('public.izo_server_ver_seq') FROM unnest(v_upd) x;
    UPDATE public.izo_documente_intrare SET pv_nr = btrim(p_pv_nr), pv_nr_canon = v_canon, pv_data = p_pv_data, pv_pus_de = public.fn_izo_uid(),
           pv_pus_la = now(), eveniment_pv_id = v_ev, versiune = versiune + 1, updated_at = now()
     WHERE id = d.id RETURNING * INTO d;
    -- E3c (20270311a, R3 / R3''): rânduri și cantitate, separat, pe setul efectiv recepționat; bucati_receptionate = rânduri (compatibilitate).
    -- Rândurile primit_neconform (carantina) nu intră în PV (R8')
    SELECT coalesce(sum(b.cantitate), 0) INTO v_cant FROM public.magazie_bucati b WHERE b.id = ANY (v_upd);
    RETURN jsonb_build_object('document_id', d.id, 'eveniment_pv_id', v_ev, 'bucati_receptionate', cardinality(v_upd),
      'randuri_receptionate', cardinality(v_upd), 'cantitate_receptionata', v_cant,
      'avertismente', CASE WHEN cardinality(v_upd) = 0
                           THEN jsonb_build_array(jsonb_build_object('nr_crt', NULL, 'cod', 'pv_fara_bucati', 'mesaj', 'niciun rând primit conform'))
                           ELSE '[]'::jsonb END,
      'versiune', d.versiune, 'idempotent', false);
  END $f$;
  RESET ROLE;
  REVOKE CREATE ON SCHEMA public FROM izo_receptie_writer;
  IF has_schema_privilege('izo_receptie_writer', 'public', 'CREATE') OR current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270311a: CREATE ramas la izo_receptie_writer sau rolul nerestabilit';
  END IF;
END $receptie$;

DO $montaj$
BEGIN
  GRANT CREATE ON SCHEMA public TO izo_montaj_writer;
  SET LOCAL ROLE izo_montaj_writer;
  CREATE OR REPLACE FUNCTION public.fn_izo_iesire_intern(p_cheie uuid, p_depozit integer, p_tronson bigint, p_bucati bigint[], p_nr_aviz text, p_data date) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_pr bigint; v_b public.magazie_bucati; v_payload jsonb; v_hash text; v_old public.izo_operatii;
 v_r jsonb; v_evs bigint[]:='{}'; v_ev bigint; v_ids bigint[]; v_site integer;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'READ COMMITTED' USING ERRCODE='25001'; END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtext('gazpet.livrare_migrare'));
 SELECT proiect_id INTO v_pr FROM public.executie_tronsoane WHERE id=p_tronson;
 PERFORM public.fn_izo_birou_intrare(v_pr,p_depozit,'fn_izo_iesire_intern');
 IF v_pr IS NULL THEN RAISE EXCEPTION 'tronson_lipsa'; END IF;
 IF p_cheie IS NULL OR p_depozit IS NULL OR p_data IS NULL OR p_data>(now() AT TIME ZONE 'Europe/Bucharest')::date
  OR length(btrim(coalesce(p_nr_aviz,''))) NOT BETWEEN 3 AND 100 OR cardinality(p_bucati) NOT BETWEEN 1 AND 200
  OR p_bucati IS NULL OR array_position(p_bucati,NULL) IS NOT NULL THEN RAISE EXCEPTION 'parametri_invalizi'; END IF;
 SELECT array_agg(x ORDER BY x) INTO v_ids FROM unnest(p_bucati) x;
 IF cardinality(v_ids)<>(SELECT count(DISTINCT x) FROM unnest(v_ids) x) THEN RAISE EXCEPTION 'bucati_duplicate'; END IF;
 -- Serialize a depot key without taking root locks before authorization/locations.
 PERFORM pg_advisory_xact_lock(hashtextextended('izo.iesire|'||public.fn_izo_uid()::text||'|'||p_cheie::text,0));
 v_payload:=jsonb_build_object('depozit',p_depozit,'tronson',p_tronson,'bucati',to_jsonb(v_ids),'nr_aviz',btrim(p_nr_aviz),'data',p_data);
 v_hash:=encode(sha256(convert_to(v_payload::text,'UTF8')),'hex');
 SELECT * INTO v_old FROM public.izo_operatii WHERE autor_profile_id=public.fn_izo_uid() AND op_id=p_cheie;
 PERFORM public.fn_izo_birou_autorizat(v_pr,p_depozit,true);
 IF v_old.id IS NOT NULL THEN
  IF v_old.canal<>'depozit' OR v_old.tip_op<>'iesire' OR v_old.hash_cerere<>v_hash THEN RAISE EXCEPTION 'cheie_refolosita'; END IF;
  RETURN v_old.raspuns;
 END IF;
 PERFORM public.fn_izo_blocheaza_locuri(v_pr,ARRAY[p_depozit],ARRAY[p_tronson]);
 PERFORM public.fn_izo_blocheaza_tabele(); PERFORM public.fn_izo_lock_partajat(v_pr);
 IF coalesce(public.fn_izo_nivel(v_pr),'off') NOT IN ('stoc','montaj') OR NOT EXISTS
  (SELECT 1 FROM public.izo_tronson_config WHERE tronson_id=p_tronson AND flux_montaj) THEN RAISE EXCEPTION 'flux_inactiv'; END IF;
 SELECT site_id INTO v_site FROM public.executie_proiecte WHERE id=v_pr;
 IF NOT EXISTS(SELECT 1 FROM public.logistica_depozite WHERE id=p_depozit AND activ AND site_id=v_site) THEN RAISE EXCEPTION 'depozit_invalid'; END IF;
 PERFORM 1 FROM public.magazie_bucati WHERE id IN (SELECT coalesce(radacina_id,id) FROM public.magazie_bucati WHERE id=ANY(v_ids)) ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.magazie_bucati WHERE id=ANY(v_ids) ORDER BY id FOR UPDATE;
 IF (SELECT count(*) FROM public.magazie_bucati WHERE id=ANY(v_ids))<>cardinality(v_ids) THEN RAISE EXCEPTION 'bucata_lipsa'; END IF;
 FOR v_b IN SELECT * FROM public.magazie_bucati WHERE id=ANY(v_ids) ORDER BY id LOOP
  -- E3c (20270311a, R4): armăturile / fitingurile (tip alt) rămân în depozit — refuz explicit, cu mesaj clar (și garda centrală R1'');
  -- doar pe bucățile proiectului (una a altui proiect e refuzată pe rândul următor, fără să-i dezvăluie tipul)
  IF v_b.proiect_id=v_pr AND v_b.tip_cod='alt' THEN RAISE EXCEPTION 'armatura_fara_iesire: armăturile / fitingurile de pe avizul de armături rămân în depozit; ieșirea, tranzitul și montajul lor nu sunt disponibile încă (bucata %)',v_b.id; END IF;
  IF v_b.proiect_id IS DISTINCT FROM v_pr OR v_b.tip_cod IS NULL OR v_b.provenienta<>'beneficiar'
   OR v_b.stare NOT IN ('sosit','receptionat','retur') OR v_b.depozit_id IS DISTINCT FROM p_depozit
   OR v_b.executie_teava_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.magazie_bucati WHERE parinte_id=v_b.id AND stare<>'anulata') THEN RAISE EXCEPTION 'stare'; END IF;
  IF cardinality(public.fn_izo_pv_lipsa(ARRAY[coalesce(v_b.radacina_id,v_b.id)]))>0 THEN RAISE EXCEPTION 'fara_pv'; END IF;
  -- A reservation on this tronson is regularized; one on another tronson is not.
  IF EXISTS(SELECT 1 FROM public.izo_rezervari WHERE bucata_id=v_b.id AND activa
    AND (expira_dupa IS NULL OR expira_dupa>now()) AND tronson_id<>p_tronson) THEN RAISE EXCEPTION 'rezervata_alt_tronson'; END IF;
 END LOOP;
 FOR v_b IN SELECT * FROM public.magazie_bucati WHERE id=ANY(v_ids) ORDER BY id LOOP
  v_ev:=public.fn_izo_birou_fapt(v_b.id,'iesire',p_cheie::text,p_tronson,p_depozit,public.fn_izo_uid(),NULL,
   p_data::timestamp AT TIME ZONE 'Europe/Bucharest','Aviz '||btrim(p_nr_aviz));
  v_evs:=array_append(v_evs,v_ev);
 END LOOP;
 v_r:=jsonb_build_object('cod','iesit','eveniment_ids',to_jsonb(v_evs));
 PERFORM public.fn_izo_birou_jurnal(p_cheie,'depozit','iesire',v_pr,p_tronson,v_payload,v_hash,v_r);
 RETURN v_r;
END $f$;
  CREATE OR REPLACE FUNCTION public.fn_izo_birou_fapt(p_bucata bigint, p_op text, p_ref text, p_tronson bigint, p_depozit integer, p_autor uuid,
    p_dispozitiv text, p_ora timestamp with time zone, p_motiv text) RETURNS bigint
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_b public.magazie_bucati; v_dupa public.magazie_bucati; v_ev public.magazie_bucati_evenimente;
 v_m public.magazie_bucati_miscari; v_ctx text; v_n bigint; v_now timestamptz:=clock_timestamp();
BEGIN
 IF current_user<>'izo_montaj_writer' OR p_op IS NULL OR p_op NOT IN ('aproba','iesire') THEN RAISE EXCEPTION 'scriitor_invalid' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT v_b FROM public.magazie_bucati WHERE id=p_bucata FOR UPDATE;
 -- E3c (20270311a, R4): armăturile (tip alt) nu ies din depozit și nu se montează — refuz explicit (și garda centrală R1'')
 IF v_b.tip_cod='alt' THEN RAISE EXCEPTION 'armatura_fara_iesire: armăturile / fitingurile de pe avizul de armături rămân în depozit; ieșirea, tranzitul și montajul lor nu sunt disponibile încă (bucata %)',v_b.id; END IF;
 v_dupa:=v_b; v_dupa.updated_at:=v_now; v_dupa.server_ver:=nextval('public.izo_server_ver_seq');
 IF p_op='aproba' THEN
  IF v_b.stare<>'pe_tronson' OR v_b.tronson_id IS DISTINCT FROM p_tronson THEN RAISE EXCEPTION 'stare'; END IF;
  v_dupa.stare:='montata';
 ELSE
  IF v_b.stare NOT IN ('sosit','receptionat','retur') OR v_b.depozit_id IS DISTINCT FROM p_depozit THEN RAISE EXCEPTION 'stare'; END IF;
  v_dupa.stare:='pe_tronson'; v_dupa.locatie_tip:='tronson'; v_dupa.tronson_id:=p_tronson; v_dupa.depozit_id:=NULL;
  v_dupa.atribute:=coalesce(v_b.atribute,'{}'::jsonb)||jsonb_build_object('depozit_origine_id',p_depozit);
 END IF;
 v_ctx:=concat_ws('|',txid_current()::text,p_op,p_ref,v_b.proiect_id,p_tronson,v_dupa.server_ver,v_b.id);
 PERFORM public.fn_izo_montaj_marcheaza(v_ctx,to_jsonb(v_b),to_jsonb(v_dupa),NULL);
 UPDATE public.magazie_bucati SET stare=v_dupa.stare,locatie_tip=v_dupa.locatie_tip,depozit_id=v_dupa.depozit_id,
  tronson_id=v_dupa.tronson_id,atribute=v_dupa.atribute,server_ver=v_dupa.server_ver,updated_at=v_now WHERE id=v_b.id;
 GET DIAGNOSTICS v_n=ROW_COUNT;
 IF v_n<>1 THEN RAISE EXCEPTION 'bucata_schimbata'; END IF;
 IF to_jsonb(v_dupa) IS DISTINCT FROM (SELECT to_jsonb(b) FROM public.magazie_bucati b WHERE b.id=v_b.id) THEN RAISE EXCEPTION 'reconciliere_bucata'; END IF;
 v_ev:=jsonb_populate_record(NULL::public.magazie_bucati_evenimente,jsonb_build_object(
  'tip',CASE WHEN p_op='aproba' THEN 'montaj' ELSE 'livrare' END,'proiect_id',v_b.proiect_id,
  'document_tip',CASE WHEN p_op='aproba' THEN 'izo_declaratie' ELSE 'izo_iesire' END,'document_id',p_ref,
  'motiv',p_motiv,'declarat_de',p_autor,'aplicat_de',public.fn_izo_uid(),'aplicat_rol','izo_montaj_writer',
  'ora_server',v_now,'ora_tableta',p_ora,'dispozitiv_id',p_dispozitiv,'server_ver',nextval('public.izo_server_ver_seq')));
 PERFORM public.fn_izo_montaj_marcheaza(v_ctx,NULL,NULL,jsonb_build_object('tabel','magazie_bucati_evenimente','rand',to_jsonb(v_ev)-'id'));
 INSERT INTO public.magazie_bucati_evenimente(tip,proiect_id,document_tip,document_id,import_id,storno_de_eveniment_id,motiv,
  declarat_de,aplicat_de,aplicat_rol,ora_server,ora_tableta,dispozitiv_id,server_ver)
 VALUES(v_ev.tip,v_ev.proiect_id,v_ev.document_tip,v_ev.document_id,v_ev.import_id,v_ev.storno_de_eveniment_id,v_ev.motiv,
  v_ev.declarat_de,v_ev.aplicat_de,v_ev.aplicat_rol,v_ev.ora_server,v_ev.ora_tableta,v_ev.dispozitiv_id,v_ev.server_ver) RETURNING id INTO v_ev.id;
 v_m:=jsonb_populate_record(NULL::public.magazie_bucati_miscari,jsonb_build_object('eveniment_id',v_ev.id,'proiect_id',v_b.proiect_id,
  'bucata_id',v_b.id,'rol',CASE WHEN p_op='aproba' THEN 'montat' ELSE 'mutat' END,'stare_inainte',v_b.stare,'stare_dupa',v_dupa.stare,
  'din_loc',jsonb_build_object('depozit_id',v_b.depozit_id,'tronson_id',v_b.tronson_id),
  'in_loc',jsonb_build_object('depozit_id',v_dupa.depozit_id,'tronson_id',v_dupa.tronson_id),
  'lungime_mm',v_b.lungime_mm,'inainte',to_jsonb(v_b),'dupa',to_jsonb(v_dupa),'server_ver',nextval('public.izo_server_ver_seq')));
 PERFORM public.fn_izo_montaj_marcheaza(v_ctx,NULL,NULL,jsonb_build_object('tabel','magazie_bucati_miscari','rand',to_jsonb(v_m)-'id'));
 INSERT INTO public.magazie_bucati_miscari(eveniment_id,proiect_id,bucata_id,rol,stare_inainte,stare_dupa,din_loc,in_loc,lungime_mm,inainte,dupa,server_ver)
 VALUES(v_m.eveniment_id,v_m.proiect_id,v_m.bucata_id,v_m.rol,v_m.stare_inainte,v_m.stare_dupa,v_m.din_loc,v_m.in_loc,
  v_m.lungime_mm,v_m.inainte,v_m.dupa,v_m.server_ver);
 PERFORM public.fn_izo_montaj_marcheaza(NULL,NULL,NULL,NULL);
 RETURN v_ev.id;
END $f$;
  CREATE OR REPLACE FUNCTION public.fn_izo_taiere_fapt(p_decl bigint) RETURNS bigint
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_d public.izo_declaratii; v_b public.magazie_bucati; v_after public.magazie_bucati;
 v_child public.magazie_bucati; v_c public.izo_bucati_declarate; v_r public.izo_rezervari;
 v_ev public.magazie_bucati_evenimente; v_m public.magazie_bucati_miscari; v_ctx text; v_n bigint; v_expected jsonb;
BEGIN
 IF current_user<>'izo_montaj_writer' THEN RAISE EXCEPTION 'scriitor_invalid'; END IF;
 SELECT * INTO STRICT v_d FROM public.izo_declaratii WHERE id=p_decl;
 SELECT * INTO STRICT v_b FROM public.magazie_bucati WHERE id=v_d.sursa_bucata_id OR uid=v_d.sursa_decl_uid;
 -- E3c (20270311a, R4): armăturile (tip alt) nu se taie / montează — refuz explicit (și garda centrală R1'')
 IF v_b.tip_cod='alt' THEN RAISE EXCEPTION 'armatura_fara_iesire: armăturile / fitingurile de pe avizul de armături rămân în depozit; ieșirea, tranzitul și montajul lor nu sunt disponibile încă (bucata %)',v_b.id; END IF;
 IF v_b.stare NOT IN ('pe_tronson','montata') OR v_b.executie_teava_id IS NOT NULL THEN RAISE EXCEPTION 'stare'; END IF;
 v_after:=v_b; v_after.stare:='taiata'; v_after.server_ver:=nextval('public.izo_server_ver_seq'); v_after.updated_at:=clock_timestamp();
 v_ctx:=concat_ws('|',txid_current()::text,'taiere',p_decl,v_b.proiect_id,v_d.tronson_id,v_after.server_ver,v_b.id);
 PERFORM public.fn_izo_montaj_marcheaza(v_ctx,to_jsonb(v_b),to_jsonb(v_after),NULL);
 UPDATE public.magazie_bucati SET stare=v_after.stare,server_ver=v_after.server_ver,updated_at=v_after.updated_at WHERE id=v_b.id;
 GET DIAGNOSTICS v_n=ROW_COUNT; IF v_n<>1 THEN RAISE EXCEPTION 'bucata_schimbata'; END IF;
 IF to_jsonb(v_after) IS DISTINCT FROM (SELECT to_jsonb(b) FROM public.magazie_bucati b WHERE b.id=v_b.id) THEN RAISE EXCEPTION 'reconciliere_bucata'; END IF;
 v_ev:=jsonb_populate_record(NULL::public.magazie_bucati_evenimente,jsonb_build_object('tip','taiere','proiect_id',v_d.proiect_id,
  'document_tip','izo_declaratie','document_id',p_decl::text,'declarat_de',v_d.declarat_de,'aplicat_de',public.fn_izo_uid(),
  'aplicat_rol','izo_montaj_writer','ora_server',clock_timestamp(),'dispozitiv_id',v_d.dispozitiv_id::text,'server_ver',nextval('public.izo_server_ver_seq')));
 PERFORM public.fn_izo_montaj_marcheaza(v_ctx,NULL,NULL,jsonb_build_object('tabel','magazie_bucati_evenimente','rand',to_jsonb(v_ev)-'id'));
 INSERT INTO public.magazie_bucati_evenimente(tip,proiect_id,document_tip,document_id,declarat_de,aplicat_de,aplicat_rol,ora_server,dispozitiv_id,server_ver)
 VALUES(v_ev.tip,v_ev.proiect_id,v_ev.document_tip,v_ev.document_id,v_ev.declarat_de,v_ev.aplicat_de,v_ev.aplicat_rol,v_ev.ora_server,v_ev.dispozitiv_id,v_ev.server_ver) RETURNING id INTO v_ev.id;
 PERFORM public.fn_izo_taiere_miscare(v_ctx,v_ev.id,'consumat',to_jsonb(v_b),to_jsonb(v_after));
 FOR v_c IN SELECT * FROM public.izo_bucati_declarate WHERE declaratie_id=v_d.id AND stare='declarata' ORDER BY cod_bucata LOOP
  v_child:=v_b; v_child.id:=nextval('public.magazie_bucati_id_seq'); v_child.uid:=v_c.uid; v_child.parinte_id:=v_b.id;
  v_child.cod_bucata:=v_c.cod_bucata; v_child.capat_stanga:=v_c.capat_stanga; v_child.capat_dreapta:=v_c.capat_dreapta;
  v_child.lungime_mm:=v_c.lungime_mm; v_child.lungime_m:=v_c.lungime_mm/1000.0; v_child.lungime_originala_m:=v_child.lungime_m;
  v_child.lungime_calculata:=v_c.lungime_calculata; v_child.lungime_aviz_mm:=NULL; v_child.lungime_masurata_mm:=NULL;
  v_child.aviz_intrare_id:=NULL; v_child.nr_crt_aviz:=NULL; v_child.executie_teava_id:=NULL;
  v_child.server_ver:=nextval('public.izo_server_ver_seq'); v_child.created_at:=now(); v_child.updated_at:=now();
  v_child.stare:=CASE WHEN v_c.destinatie='montaj' THEN 'pe_tronson' WHEN v_c.destinatie='ramane_montat' THEN 'montata' ELSE 'in_tranzit' END;
  -- In transit remains on the tronson; destination is metadata until depot receipt.
  v_child.atribute:=coalesce(v_b.atribute,'{}');
  IF v_c.destinatie='depozit' THEN
   v_child.atribute:=v_child.atribute||jsonb_build_object('destinatie_depozit_id',coalesce(v_c.depozit_destinatie_id,(v_b.atribute->>'depozit_origine_id')::integer));
  END IF;
  v_child.serie_canon:=NULL; v_child.lungime_cm:=NULL;
  v_expected:=to_jsonb(v_child)-ARRAY['serie_canon','lungime_cm'];
  PERFORM public.fn_izo_montaj_marcheaza(v_ctx,NULL,NULL,jsonb_build_object('tabel','magazie_bucati','rand',to_jsonb(v_child)));
  INSERT INTO public.magazie_bucati(proiect_id,comanda_furnizor_id,tip_material_id,serie,sarja,dimensiune,grad_otel,standard,lungime_m,lungime_originala_m,greutate_kg,unghi_curba,cantitate,um,provenienta,izolatie,furnizor,producator,sursa_receptie,fara_packing_list,nr_document,data_receptie,mtc_path,stare,locatie_tip,locatie_site_id,executie_teava_id,atribute,observatii,receptionat_de,receptionat_la,created_by,tip_cod,parinte_id,cod_bucata,capat_stanga,capat_dreapta,dezambiguare,lungime_aviz_mm,lungime_masurata_mm,lungime_mm,lungime_calculata,perete_mm,diametru_mm,lot,aviz_intrare_id,nr_crt_aviz,bend_no,capat_marcaj,depozit_id,tronson_id,id,uid,radacina_id,server_ver,created_at,updated_at) VALUES(v_child.proiect_id,v_child.comanda_furnizor_id,v_child.tip_material_id,v_child.serie,v_child.sarja,v_child.dimensiune,v_child.grad_otel,v_child.standard,v_child.lungime_m,v_child.lungime_originala_m,v_child.greutate_kg,v_child.unghi_curba,v_child.cantitate,v_child.um,v_child.provenienta,v_child.izolatie,v_child.furnizor,v_child.producator,v_child.sursa_receptie,v_child.fara_packing_list,v_child.nr_document,v_child.data_receptie,v_child.mtc_path,v_child.stare,v_child.locatie_tip,v_child.locatie_site_id,v_child.executie_teava_id,v_child.atribute,v_child.observatii,v_child.receptionat_de,v_child.receptionat_la,v_child.created_by,v_child.tip_cod,v_child.parinte_id,v_child.cod_bucata,v_child.capat_stanga,v_child.capat_dreapta,v_child.dezambiguare,v_child.lungime_aviz_mm,v_child.lungime_masurata_mm,v_child.lungime_mm,v_child.lungime_calculata,v_child.perete_mm,v_child.diametru_mm,v_child.lot,v_child.aviz_intrare_id,v_child.nr_crt_aviz,v_child.bend_no,v_child.capat_marcaj,v_child.depozit_id,v_child.tronson_id,v_child.id,v_child.uid,v_child.radacina_id,v_child.server_ver,v_child.created_at,v_child.updated_at);
  SELECT * INTO STRICT v_child FROM public.magazie_bucati WHERE id=v_child.id;
  IF (to_jsonb(v_child)-ARRAY['serie_canon','lungime_cm']) IS DISTINCT FROM v_expected THEN RAISE EXCEPTION 'reconciliere_copil'; END IF;
  PERFORM public.fn_izo_taiere_miscare(v_ctx,v_ev.id,'nascut',NULL,to_jsonb(v_child));
  IF v_c.destinatie='ramane_montat' THEN
   PERFORM public.fn_izo_capete_muta(v_b.id,v_child.id,v_ev.id);
  END IF;
  UPDATE public.izo_bucati_declarate SET stare='aprobata',bucata_id=v_child.id,server_ver=nextval('public.izo_server_ver_seq') WHERE uid=v_c.uid;
  FOR v_r IN SELECT * FROM public.izo_rezervari WHERE bucata_decl_uid=v_c.uid AND activa ORDER BY id LOOP
   IF v_c.destinatie='ramane_montat' AND v_r.declaratie_id=v_d.id THEN
    UPDATE public.izo_rezervari SET activa=false,eliberata_la=clock_timestamp(),motiv_eliberare='consumata',eveniment_id=v_ev.id,
     server_ver=nextval('public.izo_server_ver_seq') WHERE id=v_r.id;
    CONTINUE;
   END IF;
   UPDATE public.izo_rezervari SET activa=false,eliberata_la=clock_timestamp(),motiv_eliberare='transferata',eveniment_id=v_ev.id,
    server_ver=nextval('public.izo_server_ver_seq') WHERE id=v_r.id;
   INSERT INTO public.izo_rezervari(proiect_id,tronson_id,declaratie_id,declaratie_versiune,autor_profile_id,bucata_id,din_depozit,expira_dupa,transfer_din_id)
   VALUES(v_r.proiect_id,v_r.tronson_id,v_r.declaratie_id,v_r.declaratie_versiune,v_r.autor_profile_id,v_child.id,false,v_r.expira_dupa,v_r.id);
  END LOOP;
 END LOOP;
 PERFORM public.fn_izo_montaj_marcheaza(NULL,NULL,NULL,NULL);
 RETURN v_ev.id;
END $f$;
  -- r2: simularea aprobării (și a previzualizării ei) refuză explicit armăturile, înaintea verificării generice a stării
  CREATE OR REPLACE FUNCTION public.fn_izo_lot_efecte(p_ids bigint[]) RETURNS jsonb
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_left bigint[]:=p_ids; v_done bigint[]:='{}'; v_order bigint[]:='{}';
 v_state jsonb:='{}'; v_d public.izo_declaratii; v_p public.izo_declaratii;
 v_b jsonb; v_c public.izo_bucati_declarate; v_uid uuid; v_root bigint;
 v_caps jsonb; v_cap record; v_cb jsonb; v_s public.izo_suduri; v_wait boolean; v_nc integer; v_target uuid;
 v_mm integer;
 v_progress boolean; v_sum bigint; v_count integer; v_dep bigint; v_res public.izo_rezervari; v_prev text;
BEGIN
 SELECT coalesce(jsonb_object_agg(c.id,to_jsonb(c)||jsonb_build_object('uid',coalesce(b.uid,c.bucata_decl_uid),'stare_sudura',s.stare)),'{}')
 INTO v_caps FROM public.izo_suduri_capete c JOIN public.izo_suduri s ON s.id=c.sudura_id
 LEFT JOIN public.magazie_bucati b ON b.id=c.bucata_id WHERE c.activ AND s.stare<>'anulata' AND s.proiect_id IN (SELECT d.proiect_id FROM public.izo_declaratii d WHERE d.id=ANY(p_ids));
 WHILE cardinality(v_left)>0 LOOP
  v_progress:=false;
  FOR v_d IN SELECT * FROM public.izo_declaratii WHERE id=ANY(v_left) ORDER BY id LOOP
   IF v_d.stare<>'trimisa' OR v_d.conflict_cod IS NOT NULL THEN RAISE EXCEPTION 'cas'; END IF;
   IF v_d.tip NOT IN ('taiere','montaj','cuplare') THEN RAISE EXCEPTION 'tip'; END IF;
   v_dep:=NULL;
   IF v_d.depinde_de_uid IS NOT NULL THEN
    SELECT * INTO v_p FROM public.izo_declaratii WHERE uid=v_d.depinde_de_uid;
    IF NOT FOUND OR v_p.versiune IS DISTINCT FROM v_d.depinde_de_versiune
     OR v_p.proiect_id<>v_d.proiect_id OR v_p.tronson_id<>v_d.tronson_id THEN RAISE EXCEPTION 'dependenta'; END IF;
    v_dep:=v_p.id;
    IF v_p.stare<>'aprobata' AND NOT v_p.id=ANY(v_done) THEN
     IF NOT v_p.id=ANY(p_ids) THEN RAISE EXCEPTION 'dependenta_lipsa'; END IF;
     CONTINUE;
    END IF;
   END IF;
   -- A weld waits for every endpoint's mount, including another session in this lot.
   SELECT * INTO v_s FROM public.izo_suduri WHERE declaratie_id=v_d.id AND stare='declarata';
   IF FOUND THEN
    v_wait:=false; v_nc:=0; v_target:=NULL;
    FOR v_cap IN SELECT key,value FROM jsonb_each(v_caps) WHERE (value->>'sudura_id')::bigint=v_s.id LOOP
     v_nc:=v_nc+1;
     IF v_target=(v_cap.value->>'uid')::uuid THEN RAISE EXCEPTION 'r4'; END IF;
     v_target:=(v_cap.value->>'uid')::uuid;
     v_cb:=v_state->(v_cap.value->>'uid');
     IF v_cb IS NULL THEN SELECT to_jsonb(b) INTO v_cb FROM public.magazie_bucati b WHERE b.uid=v_target; END IF;
     -- E3c (20270311a, R4): un capăt de sudură pe o armătură (tip alt) = montaj — refuz explicit (doar pe bucățile proiectului declarației)
     IF (v_cb->>'proiect_id')::bigint=v_d.proiect_id AND v_cb->>'tip_cod'='alt' THEN RAISE EXCEPTION 'armatura_fara_iesire: armăturile / fitingurile de pe avizul de armături rămân în depozit; ieșirea, tranzitul și montajul lor nu sunt disponibile încă (bucata %)',v_cb->>'id'; END IF;
     IF v_d.tip='montaj' AND (v_cb->>'id')::bigint=v_d.bucata_id OR v_d.tip='montaj' AND v_target=v_d.bucata_decl_uid THEN
      v_cb:=v_cb||'{"stare":"montata"}'::jsonb;
     END IF;
     IF v_cb IS NULL OR v_cb->>'stare'<>'montata' THEN
      IF EXISTS(SELECT 1 FROM public.izo_declaratii d LEFT JOIN public.magazie_bucati b ON b.id=d.bucata_id
       WHERE d.id=ANY(v_left) AND d.id<>v_d.id AND d.tip='montaj' AND coalesce(b.uid,d.bucata_decl_uid)=v_target) THEN
       v_wait:=true;
      ELSE RAISE EXCEPTION 'r4'; END IF;
     END IF;
     IF v_cb IS NOT NULL AND ((v_cb->>'proiect_id')::bigint IS DISTINCT FROM v_d.proiect_id
      OR (v_cb->>'tronson_id')::bigint IS DISTINCT FROM v_d.tronson_id
      OR v_cap.value->>'capat_litera' NOT IN (v_cb->>'capat_stanga',v_cb->>'capat_dreapta')) THEN RAISE EXCEPTION 'r4'; END IF;
    END LOOP;
    IF v_nc<>2 THEN RAISE EXCEPTION 'r4'; END IF;
    IF v_wait THEN CONTINUE; END IF;
   ELSIF v_d.payload ? 'sudura' OR v_d.tip='cuplare' THEN RAISE EXCEPTION 'r4'; END IF;
   IF v_d.tip<>'cuplare' THEN
   IF v_d.tip='montaj' AND v_d.identificare='nerezolvata' THEN RAISE EXCEPTION 'stare'; END IF;
   SELECT b.uid INTO v_uid FROM public.magazie_bucati b
    WHERE b.id=CASE WHEN v_d.tip='taiere' THEN v_d.sursa_bucata_id ELSE v_d.bucata_id END;
   v_uid:=coalesce(v_uid,CASE WHEN v_d.tip='taiere' THEN v_d.sursa_decl_uid ELSE v_d.bucata_decl_uid END);
   IF v_uid IS NULL THEN RAISE EXCEPTION 'stare'; END IF;
   v_b:=v_state->v_uid::text;
   IF v_b IS NULL THEN SELECT to_jsonb(b) INTO v_b FROM public.magazie_bucati b WHERE b.uid=v_uid; END IF;
   -- E3c (20270311a, R4): armăturile (tip alt) nu se montează / taie — refuz explicit înaintea simulării stării (doar pe bucățile proiectului
   -- declarației); se vede și în previzualizarea aprobării (fn_izo_aprobare_intern pune mesajul în simulare.refuz)
   IF (v_b->>'proiect_id')::bigint=v_d.proiect_id AND v_b->>'tip_cod'='alt' THEN RAISE EXCEPTION 'armatura_fara_iesire: armăturile / fitingurile de pe avizul de armături rămân în depozit; ieșirea, tranzitul și montajul lor nu sunt disponibile încă (bucata %)',v_b->>'id'; END IF;
   IF v_b IS NULL OR v_b->>'stare' NOT IN ('pe_tronson','montata') OR v_b->>'stare'='montata' AND v_d.tip<>'taiere' OR (v_b->>'tronson_id')::bigint IS DISTINCT FROM v_d.tronson_id
    OR (v_b->>'proiect_id')::bigint IS DISTINCT FROM v_d.proiect_id OR v_b->>'tip_cod' IS NULL
    THEN RAISE EXCEPTION 'stare'; END IF;
   IF v_b->>'executie_teava_id' IS NOT NULL THEN RAISE EXCEPTION 'bucata_in_pachet'; END IF;
   IF coalesce(v_d.sursa_decl_uid,v_d.bucata_decl_uid) IS NOT NULL THEN
    SELECT * INTO v_c FROM public.izo_bucati_declarate WHERE uid=v_uid;
    IF NOT FOUND OR v_c.declaratie_id IS DISTINCT FROM v_dep OR v_c.destinatie<>'montaj'
     OR v_c.stare NOT IN ('declarata','aprobata') THEN RAISE EXCEPTION 'dependenta'; END IF;
   END IF;
   v_root:=(v_b->>'radacina_id')::bigint;
   IF cardinality(public.fn_izo_pv_lipsa(ARRAY[v_root]))>0 THEN RAISE EXCEPTION 'fara_pv'; END IF;
   SELECT * INTO v_res FROM public.izo_rezervari r WHERE r.declaratie_id=v_d.id AND r.declaratie_versiune=v_d.versiune
    AND r.activa AND r.expira_dupa IS NULL AND (r.bucata_id=(v_b->>'id')::bigint OR r.bucata_decl_uid=v_uid);
   IF NOT FOUND THEN RAISE EXCEPTION 'rezervare_pierduta'; END IF;
   IF coalesce(v_d.payload#>>'{confirmare,mod}','') NOT IN ('marcaj','taiata','masurat','marcaj_diferit') THEN
    RAISE EXCEPTION 'lungime_neconfirmata'; END IF;
   IF v_d.payload#>>'{confirmare,mod}'='marcaj' AND (v_d.payload#>>'{confirmare,cm}')::integer
    IS DISTINCT FROM round((v_b->>'lungime_mm')::numeric/10)::integer%100 THEN RAISE EXCEPTION 'marcaj'; END IF;
   v_mm:=public.fn_izo_corectie_mm(v_d.id);
   IF v_mm IS NOT NULL THEN
    IF EXISTS(SELECT 1 FROM public.magazie_bucati b WHERE b.proiect_id=v_d.proiect_id AND b.uid<>v_uid
     AND b.stare NOT IN ('taiata','anulata') AND b.serie_canon=v_b->>'serie_canon' AND b.sarja IS NOT DISTINCT FROM v_b->>'sarja'
     AND b.lungime_cm=round(v_mm::numeric/10)::integer) THEN RAISE EXCEPTION 'r1d'; END IF;
    v_b:=v_b||jsonb_build_object('lungime_mm',v_mm);
   END IF;
   IF v_d.tip='montaj' THEN
    IF (v_d.payload->>'lungime_montata_mm')::integer IS DISTINCT FROM (v_b->>'lungime_mm')::integer THEN RAISE EXCEPTION 'stare'; END IF;
    v_state:=jsonb_set(v_state,ARRAY[v_uid::text],v_b||'{"stare":"montata"}');
   ELSE
    IF v_b->>'executie_teava_id' IS NOT NULL THEN RAISE EXCEPTION 'bucata_in_pachet'; END IF;
    IF v_b->>'stare'='montata' THEN
     SELECT count(*) INTO v_nc FROM jsonb_each(v_caps) x WHERE x.value->>'uid'=v_uid::text AND x.value->>'stare_sudura'='aprobata';
     IF v_nc NOT IN (1,2) THEN RAISE EXCEPTION 'ramura_neacoperita'; END IF;
     IF (SELECT count(*) FROM public.izo_bucati_declarate c WHERE c.declaratie_id=v_d.id AND c.stare='declarata')<>v_nc+1
      OR (SELECT count(*) FROM public.izo_bucati_declarate c WHERE c.declaratie_id=v_d.id AND c.stare='declarata' AND c.destinatie='ramane_montat')<>v_nc
      OR (SELECT count(*) FROM public.izo_bucati_declarate c WHERE c.declaratie_id=v_d.id AND c.stare='declarata' AND c.destinatie='depozit')<>1 THEN RAISE EXCEPTION 'ramura_gresita'; END IF;
    END IF;
    IF v_b->>'tip_cod'<>'teava' THEN RAISE EXCEPTION 'tip_taiere'; END IF;
    IF (v_d.payload->>'baza_mm')::integer IS DISTINCT FROM (v_b->>'lungime_mm')::integer THEN
     RAISE EXCEPTION 'necesita_corectie'; END IF;
    SELECT sum(c.lungime_mm),count(*) INTO v_sum,v_count FROM public.izo_bucati_declarate c
     WHERE c.declaratie_id=v_d.id AND c.declaratie_versiune=v_d.versiune AND c.stare='declarata';
    IF v_count NOT BETWEEN 2 AND 3 OR v_sum IS DISTINCT FROM (v_b->>'lungime_mm')::bigint THEN RAISE EXCEPTION 'r3'; END IF;
    v_state:=jsonb_set(v_state,ARRAY[v_uid::text],v_b||'{"stare":"taiata"}');
    v_prev:=v_b->>'capat_stanga';
    FOR v_c IN SELECT * FROM public.izo_bucati_declarate WHERE declaratie_id=v_d.id AND stare='declarata' ORDER BY cod_bucata LOOP
     IF v_c.declaratie_versiune<>v_d.versiune OR v_c.radacina_id<>v_root OR v_c.capat_stanga IS DISTINCT FROM v_prev
      OR v_c.cod_bucata IS DISTINCT FROM v_c.capat_stanga||v_c.capat_dreapta THEN RAISE EXCEPTION 'geometrie'; END IF;
     v_prev:=v_c.capat_dreapta;
     IF v_c.destinatie NOT IN ('montaj','ramane_montat','depozit') OR v_c.destinatie='ramane_montat' AND v_b->>'stare'<>'montata' THEN RAISE EXCEPTION 'ramura_neacoperita'; END IF;
     IF v_c.destinatie='depozit' AND NOT EXISTS(SELECT 1 FROM public.logistica_depozite dep
      JOIN public.executie_proiecte pr ON pr.site_id=dep.site_id WHERE pr.id=v_d.proiect_id AND dep.activ
       AND dep.id=coalesce(v_c.depozit_destinatie_id,(v_b#>>'{atribute,depozit_origine_id}')::integer)) THEN RAISE EXCEPTION 'depozit_invalid'; END IF;
     IF EXISTS(SELECT 1 FROM public.magazie_bucati b WHERE b.proiect_id=v_d.proiect_id AND b.uid<>v_uid
      AND coalesce(v_state->b.uid::text->>'stare',b.stare) NOT IN ('taiata','anulata')
      AND b.serie_canon=v_b->>'serie_canon' AND b.sarja IS NOT DISTINCT FROM v_b->>'sarja'
      AND b.lungime_cm=round(v_c.lungime_mm::numeric/10)::integer)
      OR EXISTS(SELECT 1 FROM jsonb_each(v_state) x WHERE x.key<>v_uid::text AND x.value->>'stare' NOT IN ('taiata','anulata')
       AND x.value->>'serie_canon'=v_b->>'serie_canon' AND x.value->>'sarja' IS NOT DISTINCT FROM v_b->>'sarja'
       AND round((x.value->>'lungime_mm')::numeric/10)=round(v_c.lungime_mm::numeric/10))
      OR EXISTS(SELECT 1 FROM public.izo_bucati_declarate c JOIN public.magazie_bucati root ON root.id=c.radacina_id
       WHERE c.stare='declarata' AND c.declaratie_id<>v_d.id AND c.uid<>v_uid
        AND root.serie_canon=v_b->>'serie_canon' AND root.sarja IS NOT DISTINCT FROM v_b->>'sarja'
        AND round(c.lungime_mm::numeric/10)=round(v_c.lungime_mm::numeric/10)) THEN RAISE EXCEPTION 'r1d'; END IF;
     v_state:=jsonb_set(v_state,ARRAY[v_c.uid::text],v_b||jsonb_build_object('id',NULL,'uid',v_c.uid,
      'capat_stanga',v_c.capat_stanga,'capat_dreapta',v_c.capat_dreapta,'cod_bucata',v_c.cod_bucata,
      'lungime_mm',v_c.lungime_mm,'stare',CASE WHEN v_c.destinatie='montaj' THEN 'pe_tronson' WHEN v_c.destinatie='ramane_montat' THEN 'montata' ELSE 'in_tranzit' END));
    END LOOP;
    IF v_b->>'stare'='montata' THEN
     FOR v_cap IN SELECT key,value FROM jsonb_each(v_caps) WHERE value->>'uid'=v_uid::text LOOP
      SELECT c.uid INTO v_target FROM public.izo_bucati_declarate c WHERE c.declaratie_id=v_d.id AND c.stare='declarata'
       AND c.destinatie='ramane_montat' AND v_cap.value->>'capat_litera' IN (c.capat_stanga,c.capat_dreapta);
      IF NOT FOUND THEN RAISE EXCEPTION 'ramura_gresita'; END IF;
      v_caps:=jsonb_set(v_caps,ARRAY[v_cap.key],v_cap.value||jsonb_build_object('uid',v_target));
     END LOOP;
     IF EXISTS(SELECT 1 FROM public.izo_bucati_declarate c WHERE c.declaratie_id=v_d.id AND c.stare='declarata'
      AND c.destinatie='ramane_montat' AND NOT EXISTS(SELECT 1 FROM jsonb_each(v_caps) x WHERE x.value->>'uid'=c.uid::text)) THEN RAISE EXCEPTION 'ramura_gresita'; END IF;
     IF EXISTS(SELECT 1 FROM public.izo_bucati_declarate c WHERE c.declaratie_id=v_d.id AND c.stare='declarata'
      AND c.destinatie='ramane_montat' AND NOT EXISTS(SELECT 1 FROM public.izo_rezervari r WHERE r.bucata_decl_uid=c.uid
       AND r.declaratie_id=v_d.id AND r.declaratie_versiune=v_d.versiune AND r.activa AND r.expira_dupa IS NULL)) THEN RAISE EXCEPTION 'rezervare_pierduta'; END IF;
    END IF;
    IF v_prev IS DISTINCT FROM v_b->>'capat_dreapta' THEN RAISE EXCEPTION 'geometrie'; END IF;
   END IF;
   END IF; -- non-coupling
   IF v_s.id IS NOT NULL THEN
    FOR v_cap IN SELECT key,value FROM jsonb_each(v_caps) WHERE (value->>'sudura_id')::bigint=v_s.id LOOP
     v_caps:=jsonb_set(v_caps,ARRAY[v_cap.key],v_cap.value||'{"stare_sudura":"aprobata"}'::jsonb);
    END LOOP;
   END IF;
   v_done:=array_append(v_done,v_d.id); v_order:=array_append(v_order,v_d.id);
   v_left:=array_remove(v_left,v_d.id); v_progress:=true;
  END LOOP;
  IF NOT v_progress THEN RAISE EXCEPTION 'ciclu'; END IF;
 END LOOP;
 RETURN jsonb_build_object('ordine',to_jsonb(v_order),'bucati',v_state,'capete',v_caps);
END $f$;
  RESET ROLE;
  REVOKE CREATE ON SCHEMA public FROM izo_montaj_writer;
  IF has_schema_privilege('izo_montaj_writer', 'public', 'CREATE') OR current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270311a: CREATE ramas la izo_montaj_writer sau rolul nerestabilit';
  END IF;
END $montaj$;

-- r2 (Jakarinos r1 P1): declarația din teren (montaj / tăiere) și capetele de sudură refuză explicit armăturile, înaintea erorilor generice
-- („lungime”, „r4”); funcțiile sunt ale lui izo_teren_editor → redefinite CA el (CREATE pe schemă doar cât durează)
DO $teren$
BEGIN
  GRANT CREATE ON SCHEMA public TO izo_teren_editor;
  SET LOCAL ROLE izo_teren_editor;
  CREATE OR REPLACE FUNCTION public.fn_izo_teren_op(p_dispozitiv uuid, p_op jsonb, p_payload jsonb, p_emp bigint, p_hash text, p_front public.izo_fronturi) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_s public.izo_preverificari; v_d public.izo_declaratii; v_b public.magazie_bucati;
 v_c public.izo_bucati_declarate; v_cfg public.izo_proiect_config;
 v_uid uuid:=public.fn_izo_uid(); v_type text:=p_op->>'tip_op'; v_id uuid:=(p_op->>'op_id')::uuid;
 v_p jsonb:=p_payload; v_ref jsonb; v_child jsonb; v_source bigint; v_decl uuid; v_root bigint;
 v_len integer; v_base integer; v_sum integer; v_n integer; v_i integer; v_letter integer; v_points integer[];
 v_code text; v_left text; v_right text; v_prev text; v_state text:='ciorna'; v_ident text;
 v_conflict text; v_date date; v_json jsonb; v_response jsonb; v_gps jsonb; v_affected bigint;
BEGIN
 IF (p_op->>'versiune_format')::integer IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'versiune_format' USING ERRCODE='IZ001'; END IF;
 IF v_type='sesiune_deschide' THEN
  SELECT * INTO v_s FROM public.izo_preverificari WHERE uid=(v_p->>'uid')::uuid;
  IF FOUND THEN
   IF v_s.autor_profile_id<>v_uid OR v_s.proiect_id<>p_front.proiect_id OR v_s.tronson_id<>p_front.tronson_id THEN
    RAISE EXCEPTION 'ref_alt_autor' USING ERRCODE='IZ001'; END IF;
   IF v_s.dispozitiv_id IS DISTINCT FROM p_dispozitiv OR v_s.zi IS DISTINCT FROM (v_p->>'zi')::date
    OR v_s.stare<>'deschisa' THEN RAISE EXCEPTION 'sesiune_stare' USING ERRCODE='IZ002'; END IF;
   RETURN jsonb_build_object('cod','acceptat','sesiune_id',v_s.id,'versiune',v_s.versiune);
  END IF;
  IF (v_p->>'zi')::date IS DISTINCT FROM (now() AT TIME ZONE 'Europe/Bucharest')::date THEN RAISE EXCEPTION 'zi' USING ERRCODE='IZ001'; END IF;
  INSERT INTO public.izo_preverificari(uid,proiect_id,tronson_id,autor_profile_id,dispozitiv_id)
   VALUES((v_p->>'uid')::uuid,p_front.proiect_id,p_front.tronson_id,v_uid,p_dispozitiv) RETURNING * INTO v_s;
  RETURN jsonb_build_object('cod','acceptat','sesiune_id',v_s.id,'versiune',v_s.versiune);
 END IF;
 SELECT * INTO v_s FROM public.izo_preverificari WHERE uid=(v_p->>'preverificare_uid')::uuid;
 IF NOT FOUND OR v_s.autor_profile_id<>v_uid OR v_s.proiect_id<>p_front.proiect_id OR v_s.tronson_id<>p_front.tronson_id THEN
  RAISE EXCEPTION 'ref_alt_autor' USING ERRCODE='IZ001'; END IF;
 IF v_s.stare<>'deschisa' AND NOT (v_s.stare='trimisa' AND v_type='decl_salveaza') THEN RAISE EXCEPTION 'sesiune_stare' USING ERRCODE='IZ002'; END IF;
 IF v_type='sesiune_trimite' THEN
  IF EXISTS(SELECT 1 FROM public.izo_suduri w JOIN public.izo_declaratii d ON d.id=w.declaratie_id
   WHERE d.preverificare_id=v_s.id AND w.stare='declarata'
    AND (SELECT count(*) FROM public.izo_suduri_capete c WHERE c.sudura_id=w.id AND c.activ)<>2) THEN
   RAISE EXCEPTION 'r4' USING ERRCODE='IZ002'; END IF;
  IF EXISTS(SELECT 1 FROM public.izo_declaratii WHERE preverificare_id=v_s.id AND stare IN ('conflict','blocata','revizie_ceruta')) THEN
   RAISE EXCEPTION 'rand_blocant' USING ERRCODE='IZ002'; END IF;
  IF (SELECT coalesce(jsonb_agg(jsonb_build_object('uid',uid,'versiune',versiune) ORDER BY uid),'[]'::jsonb)
    FROM public.izo_declaratii WHERE preverificare_id=v_s.id AND stare='ciorna') IS DISTINCT FROM
   (SELECT coalesce(jsonb_agg(x ORDER BY x->>'uid'),'[]'::jsonb) FROM jsonb_array_elements(v_p->'randuri') x) THEN
   RAISE EXCEPTION 'cas' USING ERRCODE='IZ002'; END IF;
  IF EXISTS(SELECT 1 FROM public.izo_declaratii d WHERE preverificare_id=v_s.id AND stare='ciorna' AND tip<>'cuplare' AND identificare IS DISTINCT FROM 'nerezolvata'
   AND NOT EXISTS(SELECT 1 FROM public.izo_rezervari r WHERE r.declaratie_id=d.id AND r.activa AND (r.expira_dupa IS NULL OR r.expira_dupa>now()))) THEN
   RAISE EXCEPTION 'rezervare_pierduta' USING ERRCODE='IZ002'; END IF;
  UPDATE public.izo_declaratii SET stare=CASE WHEN identificare='nerezolvata' THEN 'in_verificare' ELSE 'trimisa' END,
   server_ver=nextval('public.izo_server_ver_seq') WHERE preverificare_id=v_s.id AND stare='ciorna';
  UPDATE public.izo_rezervari SET expira_dupa=NULL,server_ver=nextval('public.izo_server_ver_seq') WHERE activa
   AND declaratie_id IN (SELECT id FROM public.izo_declaratii WHERE preverificare_id=v_s.id);
  UPDATE public.izo_preverificari SET stare='trimisa',trimisa_la=now(),trimisa_op_id=v_id,versiune=versiune+1,
   server_ver=nextval('public.izo_server_ver_seq') WHERE id=v_s.id;
  RETURN jsonb_build_object('cod','acceptat','sesiune_id',v_s.id);
 END IF;
 IF v_type NOT IN ('decl_salveaza','decl_sterge') THEN RAISE EXCEPTION 'tip_op' USING ERRCODE='IZ001'; END IF;
 SELECT * INTO v_d FROM public.izo_declaratii WHERE uid=(v_p->>'uid')::uuid;
 IF v_s.stare='trimisa' AND (v_d.id IS NULL OR v_d.stare NOT IN ('revizie_ceruta','conflict','blocata')) THEN
  RAISE EXCEPTION 'sesiune_stare' USING ERRCODE='IZ002'; END IF;
 IF FOUND THEN
  IF v_d.declarat_de<>v_uid OR v_d.preverificare_id<>v_s.id THEN RAISE EXCEPTION 'ref_alt_autor' USING ERRCODE='IZ001'; END IF;
  IF v_d.versiune IS DISTINCT FROM (v_p->>'versiune_baza')::integer OR v_d.stare NOT IN ('ciorna','conflict','blocata','revizie_ceruta') THEN
   RAISE EXCEPTION 'cas' USING ERRCODE='IZ002'; END IF;
 ELSE
  IF (v_p->>'versiune_baza')::integer IS DISTINCT FROM 0 OR v_type='decl_sterge' THEN RAISE EXCEPTION 'cas' USING ERRCODE='IZ002'; END IF;
 END IF;
 IF v_d.id IS NOT NULL THEN
  -- Entire author/project declaration closure was locked before any root lock.
  WITH RECURSIVE deps AS (SELECT uid FROM public.izo_declaratii WHERE depinde_de_uid=v_d.uid
   UNION SELECT d.uid FROM public.izo_declaratii d JOIN deps x ON d.depinde_de_uid=x.uid)
  UPDATE public.izo_declaratii SET stare_inainte_blocare=stare,stare='blocata',blocata_motiv=CASE WHEN v_type='decl_sterge' THEN 'dependenta_anulata' ELSE 'dependenta_in_revizie' END,server_ver=nextval('public.izo_server_ver_seq')
   WHERE uid IN (SELECT uid FROM deps) AND stare IN ('ciorna','conflict','trimisa','in_verificare','revizie_ceruta');
  UPDATE public.izo_rezervari SET activa=false,eliberata_la=now(),motiv_eliberare=CASE WHEN v_type='decl_sterge' THEN 'stearsa' ELSE 'versiune_noua' END,
   server_ver=nextval('public.izo_server_ver_seq') WHERE declaratie_id=v_d.id AND activa;
  PERFORM public.fn_izo_suduri_invalideaza(ARRAY[v_d.id]);
  UPDATE public.izo_bucati_declarate SET stare='anulata',server_ver=nextval('public.izo_server_ver_seq') WHERE declaratie_id=v_d.id AND stare='declarata';
 END IF;
 IF v_type='decl_sterge' THEN
  UPDATE public.izo_declaratii SET stare='stearsa',stare_inainte_blocare=NULL,blocata_motiv=NULL,versiune=versiune+1,ultimul_op_id=v_id,
   server_ver=nextval('public.izo_server_ver_seq') WHERE id=v_d.id RETURNING * INTO v_d;
  INSERT INTO public.izo_declaratii_versiuni(declaratie_id,versiune,payload,hash_cerere,op_id) VALUES(v_d.id,v_d.versiune,v_p,p_hash,v_id);
  RETURN jsonb_build_object('cod','acceptat','uid',v_d.uid,'versiune',v_d.versiune,'stare',v_d.stare);
 END IF;
 IF v_p->>'tip' NOT IN ('montaj','taiere','cuplare') OR v_p->>'tip' IS NULL THEN
  RAISE EXCEPTION 'necesita_suduri_capete_E4b2' USING ERRCODE='IZ001'; END IF;
 IF v_p ? 'depinde_de_uid' THEN
  IF NOT EXISTS(SELECT 1 FROM public.izo_declaratii WHERE uid=(v_p->>'depinde_de_uid')::uuid AND declarat_de=v_uid
   AND proiect_id=p_front.proiect_id AND tronson_id=p_front.tronson_id AND versiune=(v_p->>'depinde_de_versiune')::integer
   AND stare IN ('ciorna','trimisa','aprobata')) THEN RAISE EXCEPTION 'dependenta' USING ERRCODE='IZ003'; END IF;
  IF (v_p->>'depinde_de_uid')::uuid=(v_p->>'uid')::uuid THEN RAISE EXCEPTION 'ciclu' USING ERRCODE='IZ001'; END IF;
  IF EXISTS(WITH RECURSIVE parinti AS (
   SELECT uid,depinde_de_uid FROM public.izo_declaratii WHERE uid=(v_p->>'depinde_de_uid')::uuid
   UNION SELECT d.uid,d.depinde_de_uid FROM public.izo_declaratii d JOIN parinti p ON d.uid=p.depinde_de_uid)
   SELECT 1 FROM parinti WHERE uid=(v_p->>'uid')::uuid) THEN RAISE EXCEPTION 'ciclu' USING ERRCODE='IZ001'; END IF;
 END IF;
 v_date:=coalesce((v_p->>'data_montaj')::date,(now() AT TIME ZONE 'Europe/Bucharest')::date);
 IF v_date>(now() AT TIME ZONE 'Europe/Bucharest')::date THEN RAISE EXCEPTION 'data_viitoare' USING ERRCODE='IZ001'; END IF;
 SELECT * INTO STRICT v_cfg FROM public.fn_izo_proiect_config_citeste(p_front.proiect_id);
 IF v_p->>'tip'<>'cuplare' THEN
 v_ref:=CASE WHEN v_p->>'tip'='taiere' THEN v_p->'sursa' ELSE v_p->'bucata' END;
 v_source:=(v_ref->>'bucata_id')::bigint; v_decl:=(v_ref->>'decl_uid')::uuid;
 IF num_nonnulls(v_source,v_decl)>1 THEN RAISE EXCEPTION 'resursa' USING ERRCODE='IZ001'; END IF;
 IF v_decl IS NOT NULL THEN
  SELECT * INTO v_c FROM public.izo_bucati_declarate WHERE uid=v_decl;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.izo_declaratii WHERE id=v_c.declaratie_id AND declarat_de=v_uid
   AND proiect_id=p_front.proiect_id AND tronson_id=p_front.tronson_id AND uid=(v_p->>'depinde_de_uid')::uuid
   AND versiune=(v_p->>'depinde_de_versiune')::integer AND stare IN ('ciorna','trimisa','aprobata')) THEN
   RAISE EXCEPTION 'ref_alt_autor' USING ERRCODE='IZ001'; END IF;
  SELECT id INTO v_source FROM public.magazie_bucati WHERE uid=v_decl;
  IF v_source IS NOT NULL THEN v_decl:=NULL;
  ELSIF v_c.stare<>'declarata' OR v_c.destinatie<>'montaj' THEN RAISE EXCEPTION 'copil_indisponibil' USING ERRCODE='IZ002'; END IF;
 END IF;
 IF v_source IS NOT NULL THEN
  SELECT * INTO v_b FROM public.magazie_bucati WHERE id=v_source;
  IF NOT FOUND OR v_b.proiect_id<>p_front.proiect_id OR v_b.tip_cod IS NULL THEN RAISE EXCEPTION 'bucata' USING ERRCODE='IZ001'; END IF;
  -- E3c (20270311a, R4): armăturile / fitingurile (tip alt) nu se montează și nu se taie din teren — refuz explicit, după verificarea proiectului
  -- (o bucată a altui proiect rămâne „bucata”, fără să-i dezvăluie tipul); IZ001 = operația respinsă definitiv, cu motivul în răspunsul lotului
  IF v_b.tip_cod='alt' THEN RAISE EXCEPTION 'armatura_fara_iesire: armăturile / fitingurile de pe avizul de armături rămân în depozit; ieșirea, tranzitul și montajul lor nu sunt disponibile încă (bucata %)',v_b.id USING ERRCODE='IZ001'; END IF;
  IF v_b.stare='carantina' THEN RAISE EXCEPTION 'carantina' USING ERRCODE='IZ001'; END IF;
  IF NOT (v_b.stare IN ('pe_tronson','montata') AND (v_b.stare<>'montata' OR v_p->>'tip'='taiere') AND v_b.tronson_id=p_front.tronson_id OR v_b.stare IN ('sosit','receptionat','retur') AND v_b.depozit_id IS NOT NULL) THEN
   RAISE EXCEPTION 'stare_bucata' USING ERRCODE='IZ002'; END IF;
  v_root:=coalesce(v_b.radacina_id,v_b.id); v_len:=v_b.lungime_mm;
  IF cardinality(public.fn_izo_pv_lipsa(ARRAY[v_root]))>0 THEN RAISE EXCEPTION 'fara_pv' USING ERRCODE='IZ001'; END IF;
  IF v_b.stare='pe_tronson' AND EXISTS(SELECT 1 FROM public.magazie_bucati_miscari m JOIN public.magazie_bucati_evenimente e ON e.id=m.eveniment_id
   WHERE m.bucata_id=v_source AND e.tip='livrare' AND (e.ora_server AT TIME ZONE 'Europe/Bucharest')::date>v_date) THEN
   RAISE EXCEPTION 'data_inainte_iesire' USING ERRCODE='IZ001'; END IF;
 ELSE
  v_root:=v_c.radacina_id; v_len:=v_c.lungime_mm;
  IF v_root IS NOT NULL THEN SELECT * INTO v_b FROM public.magazie_bucati WHERE id=v_root; END IF;
 END IF;
 IF v_source IS NULL AND v_decl IS NULL THEN
  IF v_p->>'tip'<>'montaj' OR length(coalesce(v_p->>'serie_bruta',''))=0 OR (v_p->>'lungime_masurata_mm')::integer IS NULL THEN
   RAISE EXCEPTION 'identificare' USING ERRCODE='IZ001'; END IF;
  v_ident:='nerezolvata'; v_len:=(v_p->>'lungime_masurata_mm')::integer;
 ELSE v_ident:=CASE WHEN v_decl IS NULL THEN 'bucata' ELSE 'bucata_decl' END; END IF;
 -- O serie nerezolvata se lamureste exclusiv prin MP, inclusiv dupa o revizie.
 IF v_d.identificare='nerezolvata' AND v_ident IS DISTINCT FROM 'nerezolvata' THEN
  RAISE EXCEPTION 'serie_context' USING ERRCODE='IZ001'; END IF;
 IF v_len IS NULL OR v_len<=0 OR v_len>v_cfg.lungime_max_mm THEN RAISE EXCEPTION 'lungime' USING ERRCODE='IZ001'; END IF;
 IF coalesce(v_p#>>'{confirmare,mod}','') NOT IN ('marcaj','marcaj_diferit','masurat','taiata') THEN RAISE EXCEPTION 'lungime_neconfirmata' USING ERRCODE='IZ001'; END IF;
 IF v_p#>>'{confirmare,mod}'='marcaj' AND (v_p#>>'{confirmare,cm}')::integer IS DISTINCT FROM (round(v_len::numeric/10)::integer % 100) THEN
  RAISE EXCEPTION 'confirmare_cm' USING ERRCODE='IZ001'; END IF;
 IF v_p->>'tip'='montaj' THEN
  IF v_p#>>'{confirmare,mod}' IN ('masurat','marcaj_diferit') AND abs(coalesce((v_p#>>'{confirmare,masurata_mm}')::integer,(v_p->>'lungime_masurata_mm')::integer,v_len)-v_len)>v_cfg.toleranta_mm
   AND (v_source IS DISTINCT FROM v_root OR EXISTS(SELECT 1 FROM public.magazie_bucati b WHERE b.parinte_id=v_source)
    OR EXISTS(SELECT 1 FROM public.izo_bucati_declarate c WHERE c.radacina_id=v_root AND c.declaratie_id IS DISTINCT FROM v_d.id AND c.stare<>'anulata')) THEN
   v_state:='conflict'; v_conflict:='corectie_in_arbore'; END IF;
  -- Sudura si cele doua capete se valideaza dupa identitatea declaratiei.
  IF (v_p->>'lungime_montata_mm')::integer IS NULL OR (v_p->>'lungime_montata_mm')::integer<>(CASE WHEN v_p#>>'{confirmare,mod}' ='marcaj_diferit' OR v_p#>>'{confirmare,mod}'='masurat' AND abs(coalesce((v_p#>>'{confirmare,masurata_mm}')::integer,(v_p->>'lungime_masurata_mm')::integer,v_len)-v_len)>v_cfg.toleranta_mm THEN coalesce((v_p#>>'{confirmare,masurata_mm}')::integer,(v_p->>'lungime_masurata_mm')::integer) ELSE v_len END) THEN RAISE EXCEPTION 'montaj_lungime' USING ERRCODE='IZ001'; END IF;
 ELSE
  v_base:=(v_p->>'baza_mm')::integer;
  IF v_base IS NULL OR v_base<=0 OR v_base>v_cfg.lungime_max_mm THEN RAISE EXCEPTION 'baza' USING ERRCODE='IZ001'; END IF;
  IF abs(v_base-v_len)>v_cfg.toleranta_mm AND (v_source IS DISTINCT FROM v_root OR EXISTS
   (SELECT 1 FROM public.magazie_bucati WHERE radacina_id=v_root AND id<>v_root AND stare<>'anulata') OR EXISTS
   (SELECT 1 FROM public.izo_bucati_declarate WHERE radacina_id=v_root AND declaratie_id IS DISTINCT FROM v_d.id AND stare<>'anulata')) THEN
   v_state:='conflict'; v_conflict:='corectie_in_arbore'; END IF;
  SELECT array_agg(value::integer ORDER BY ordinality) INTO v_points FROM jsonb_array_elements_text(v_p->'puncte_mm') WITH ORDINALITY;
  v_n:=jsonb_array_length(v_p->'copii');
  IF cardinality(v_points) NOT BETWEEN 1 AND 2 OR v_n IS DISTINCT FROM cardinality(v_points)+1 OR v_points[1]<=0
   OR v_points[cardinality(v_points)]>=v_base OR (cardinality(v_points)=2 AND v_points[1]>=v_points[2]) THEN RAISE EXCEPTION 'puncte' USING ERRCODE='IZ001'; END IF;
  v_sum:=0; v_i:=0;
  FOR v_child IN SELECT value FROM jsonb_array_elements(v_p->'copii') LOOP
   v_i:=v_i+1;
   v_len:=(v_child->>'lungime_mm')::integer;
   IF v_len IS NULL OR v_len<=0 OR v_len IS DISTINCT FROM
    (CASE WHEN v_i=v_n THEN v_base ELSE v_points[v_i] END)-(CASE WHEN v_i=1 THEN 0 ELSE v_points[v_i-1] END) THEN RAISE EXCEPTION 'r3' USING ERRCODE='IZ001'; END IF;
   v_sum:=v_sum+v_len;
   IF v_child->>'destinatie' NOT IN ('montaj','ramane_montat','depozit') OR v_child->>'destinatie' IS NULL THEN RAISE EXCEPTION 'destinatie' USING ERRCODE='IZ001'; END IF;
   IF EXISTS(SELECT 1 FROM public.magazie_bucati WHERE uid=(v_child->>'uid')::uuid) OR EXISTS
    (SELECT 1 FROM public.izo_bucati_declarate WHERE uid=(v_child->>'uid')::uuid AND
     (declaratie_id IS DISTINCT FROM v_d.id OR radacina_id IS DISTINCT FROM v_root OR parinte_bucata_id IS DISTINCT FROM v_source OR parinte_decl_uid IS DISTINCT FROM v_decl)) THEN RAISE EXCEPTION 'uid_alt_arbore' USING ERRCODE='IZ002'; END IF;
   IF EXISTS(SELECT 1 FROM public.magazie_bucati b WHERE b.proiect_id=p_front.proiect_id AND b.id IS DISTINCT FROM v_source AND b.stare NOT IN ('taiata','anulata')
    AND b.serie_canon=v_b.serie_canon AND b.sarja IS NOT DISTINCT FROM v_b.sarja AND b.lungime_cm=round(v_len::numeric/10)::integer) THEN
    v_state:='conflict'; v_conflict:='r1d'; END IF;
   IF (SELECT count(*) FROM jsonb_array_elements(v_p->'copii') c WHERE round((c->>'lungime_mm')::numeric/10)=round(v_len::numeric/10))>1 OR EXISTS
    (SELECT 1 FROM public.izo_bucati_declarate c JOIN public.magazie_bucati b ON b.id=c.radacina_id
     WHERE c.stare='declarata' AND c.declaratie_id IS DISTINCT FROM v_d.id AND c.uid IS DISTINCT FROM v_decl
      AND b.serie_canon=v_b.serie_canon AND b.sarja IS NOT DISTINCT FROM v_b.sarja AND round(c.lungime_mm::numeric/10)=round(v_len::numeric/10)) THEN
    v_state:='conflict'; v_conflict:='r1d'; END IF;
  END LOOP;
  IF v_sum<>v_base THEN RAISE EXCEPTION 'r3' USING ERRCODE='IZ001'; END IF;
 END IF;
 END IF; -- montaj / taiere; cuplarea rezerva capete, nu bucati
 IF v_s.stare='trimisa' AND v_state='ciorna' THEN
  v_state:=CASE WHEN v_ident='nerezolvata' THEN 'in_verificare' ELSE 'trimisa' END;
 END IF;
 -- Stable declaration identity; no facts are written to the registry.
 IF v_d.id IS NULL THEN
  INSERT INTO public.izo_declaratii(uid,preverificare_id,proiect_id,tronson_id,tip,versiune,declarat_de,declarat_de_angajat,dispozitiv_id,ultimul_op_id,
   stare,conflict_cod,identificare,bucata_id,bucata_decl_uid,sursa_bucata_id,sursa_decl_uid,depinde_de_uid,depinde_de_versiune,payload,gps_prezent,data_montaj)
  VALUES((v_p->>'uid')::uuid,v_s.id,p_front.proiect_id,p_front.tronson_id,v_p->>'tip',1,v_uid,p_emp,p_dispozitiv,v_id,v_state,v_conflict,
   CASE WHEN v_p->>'tip'='montaj' THEN v_ident END,CASE WHEN v_p->>'tip'='montaj' THEN v_source END,CASE WHEN v_p->>'tip'='montaj' THEN v_decl END,
   CASE WHEN v_p->>'tip'='taiere' THEN v_source END,CASE WHEN v_p->>'tip'='taiere' THEN v_decl END,
   (v_p->>'depinde_de_uid')::uuid,(v_p->>'depinde_de_versiune')::integer,v_p,(p_op->'payload') ? 'gps',v_date) RETURNING * INTO v_d;
 ELSE
  IF v_d.tip<>v_p->>'tip' THEN RAISE EXCEPTION 'tip_imuabil' USING ERRCODE='IZ001'; END IF;
  UPDATE public.izo_declaratii SET versiune=versiune+1,stare=v_state,conflict_cod=v_conflict,stare_inainte_blocare=NULL,blocata_motiv=NULL,
   identificare=CASE WHEN tip='montaj' THEN v_ident END,bucata_id=CASE WHEN tip='montaj' THEN v_source END,bucata_decl_uid=CASE WHEN tip='montaj' THEN v_decl END,
   sursa_bucata_id=CASE WHEN tip='taiere' THEN v_source END,sursa_decl_uid=CASE WHEN tip='taiere' THEN v_decl END,
   depinde_de_uid=(v_p->>'depinde_de_uid')::uuid,depinde_de_versiune=(v_p->>'depinde_de_versiune')::integer,
   payload=v_p,ultimul_op_id=v_id,gps_prezent=(p_op->'payload') ? 'gps',data_montaj=v_date,
   server_ver=nextval('public.izo_server_ver_seq') WHERE id=v_d.id RETURNING * INTO v_d;
 END IF;
 IF v_source IS NOT NULL OR v_decl IS NOT NULL THEN
  UPDATE public.izo_rezervari SET activa=false,eliberata_la=now(),motiv_eliberare='expirata',server_ver=nextval('public.izo_server_ver_seq')
   WHERE activa AND expira_dupa<now() AND (bucata_id=v_source OR bucata_decl_uid=v_decl);
  INSERT INTO public.izo_rezervari(proiect_id,tronson_id,declaratie_id,declaratie_versiune,autor_profile_id,bucata_id,bucata_decl_uid,din_depozit,expira_dupa)
   VALUES(p_front.proiect_id,p_front.tronson_id,v_d.id,v_d.versiune,v_uid,v_source,v_decl,coalesce(v_b.depozit_id IS NOT NULL,false),
    CASE WHEN v_s.stare='deschisa' THEN p_front.expira_la+interval '24 hours' END);
 END IF;
 IF v_d.tip='taiere' THEN
  -- Never recycle letters, including letters of cancelled declarations.
  SELECT coalesce(max(x.n),0) INTO v_letter FROM (
   SELECT ascii(left(capat_stanga,1))-65 n FROM public.izo_bucati_declarate WHERE radacina_id=v_root
   UNION ALL SELECT ascii(left(capat_dreapta,1))-65 FROM public.izo_bucati_declarate WHERE radacina_id=v_root
   UNION ALL SELECT ascii(left(capat_stanga,1))-65 FROM public.magazie_bucati WHERE radacina_id=v_root
   UNION ALL SELECT ascii(left(capat_dreapta,1))-65 FROM public.magazie_bucati WHERE radacina_id=v_root) x;
  v_prev:=coalesce(v_c.capat_stanga,v_b.capat_stanga,'A'); v_i:=0;
  FOR v_child IN SELECT value FROM jsonb_array_elements(v_p->'copii') LOOP
   v_i:=v_i+1; v_left:=v_prev;
   IF v_i=v_n THEN v_right:=coalesce(v_c.capat_dreapta,v_b.capat_dreapta,'B');
   ELSE v_letter:=v_letter+1; IF v_letter>25 THEN RAISE EXCEPTION 'litere_epuizate' USING ERRCODE='IZ001'; END IF; v_right:=chr(65+v_letter); END IF;
   INSERT INTO public.izo_bucati_declarate(uid,declaratie_id,declaratie_versiune,parinte_bucata_id,parinte_decl_uid,radacina_id,lungime_mm,lungime_calculata,
    capat_stanga,capat_dreapta,cod_bucata,destinatie,depozit_destinatie_id)
   VALUES((v_child->>'uid')::uuid,v_d.id,v_d.versiune,v_source,v_decl,v_root,(v_child->>'lungime_mm')::integer,coalesce((v_child->>'calculata')::boolean,false),
    v_left,v_right,v_left||v_right,v_child->>'destinatie',(v_child->>'depozit_destinatie_id')::integer)
   ON CONFLICT(uid) DO UPDATE SET declaratie_versiune=excluded.declaratie_versiune,lungime_mm=excluded.lungime_mm,
    lungime_calculata=excluded.lungime_calculata,
    capat_stanga=CASE WHEN izo_bucati_declarate.lungime_mm=excluded.lungime_mm THEN izo_bucati_declarate.capat_stanga ELSE excluded.capat_stanga END,
    capat_dreapta=CASE WHEN izo_bucati_declarate.lungime_mm=excluded.lungime_mm THEN izo_bucati_declarate.capat_dreapta ELSE excluded.capat_dreapta END,
    cod_bucata=CASE WHEN izo_bucati_declarate.lungime_mm=excluded.lungime_mm THEN izo_bucati_declarate.cod_bucata ELSE excluded.cod_bucata END,
    destinatie=excluded.destinatie,depozit_destinatie_id=excluded.depozit_destinatie_id,stare='declarata',server_ver=nextval('public.izo_server_ver_seq');
   IF v_child->>'destinatie'='ramane_montat' THEN
    INSERT INTO public.izo_rezervari(proiect_id,tronson_id,declaratie_id,declaratie_versiune,autor_profile_id,bucata_decl_uid,din_depozit,expira_dupa)
    VALUES(p_front.proiect_id,p_front.tronson_id,v_d.id,v_d.versiune,v_uid,(v_child->>'uid')::uuid,false,
     CASE WHEN v_s.stare='deschisa' THEN p_front.expira_la+interval '24 hours' END);
   END IF;
   v_prev:=v_right;
  END LOOP;
 END IF;
 PERFORM public.fn_izo_sudura_decl(v_d.id);
 PERFORM public.fn_izo_taiere_ramura(v_d.id);
 -- A changed/disappeared child cannot keep its old consumer reservation.
 -- Rezervarea proprie a taierii tine copilul ramane_montat, nu consuma
 -- lungimea lui: baza_mm a taierii este lungimea parintelui. Comparam doar
 -- consumatorii distincti; anularea copilului elibereaza orice rezervare.
 UPDATE public.izo_rezervari r SET activa=false,eliberata_la=now(),motiv_eliberare='parinte_anulat',
  server_ver=nextval('public.izo_server_ver_seq') WHERE r.activa AND r.bucata_decl_uid IN
   (SELECT c.uid FROM public.izo_bucati_declarate c WHERE c.declaratie_id=v_d.id AND
    (c.stare='anulata' OR EXISTS(SELECT 1 FROM public.izo_declaratii d WHERE d.id=r.declaratie_id AND d.id<>c.declaratie_id
      AND coalesce((d.payload->>'lungime_montata_mm')::integer,(d.payload->>'baza_mm')::integer) IS DISTINCT FROM c.lungime_mm)));
 -- Keep the severe reason; only unchanged referenced children can restore a row.
 UPDATE public.izo_declaratii d SET blocata_motiv='dependenta_anulata',server_ver=nextval('public.izo_server_ver_seq')
 WHERE d.stare='blocata' AND d.depinde_de_uid=v_d.uid AND EXISTS
  (SELECT 1 FROM public.izo_bucati_declarate c WHERE c.declaratie_id=v_d.id AND c.uid IN (d.bucata_decl_uid,d.sursa_decl_uid)
    AND (c.stare='anulata' OR coalesce((d.payload->>'lungime_montata_mm')::integer,(d.payload->>'baza_mm')::integer) IS DISTINCT FROM c.lungime_mm));
 IF v_d.stare='trimisa' THEN
  -- Iterate in dependency order; a transitive descendant waits for its parent.
  LOOP
   UPDATE public.izo_declaratii d SET stare=d.stare_inainte_blocare,stare_inainte_blocare=NULL,blocata_motiv=NULL,
    depinde_de_versiune=p.versiune,server_ver=nextval('public.izo_server_ver_seq')
   FROM public.izo_declaratii p WHERE d.depinde_de_uid=p.uid AND d.proiect_id=p_front.proiect_id AND d.declarat_de=v_uid
    AND d.id=ANY(public.fn_izo_dependenti(v_d.id))
    AND d.stare='blocata' AND d.blocata_motiv='dependenta_in_revizie' AND p.stare IN ('trimisa','ciorna','conflict')
    AND (coalesce(d.bucata_decl_uid,d.sursa_decl_uid) IS NULL OR EXISTS(SELECT 1 FROM public.izo_bucati_declarate c
     WHERE c.uid=coalesce(d.bucata_decl_uid,d.sursa_decl_uid) AND c.declaratie_id=p.id AND c.stare='declarata'
      AND c.lungime_mm=coalesce((d.payload->>'lungime_montata_mm')::integer,(d.payload->>'baza_mm')::integer)));
   GET DIAGNOSTICS v_affected=ROW_COUNT; EXIT WHEN v_affected=0;
  END LOOP;
 END IF;
 INSERT INTO public.izo_declaratii_versiuni(declaratie_id,versiune,payload,hash_cerere,op_id) VALUES(v_d.id,v_d.versiune,v_p,p_hash,v_id);
 IF (p_op->'payload') ? 'gps' THEN
  v_gps:=p_op#>'{payload,gps}';
  IF jsonb_typeof(v_gps)<>'object' OR v_gps-ARRAY['lat','lon','precizie_m','la']<>'{}'::jsonb THEN RAISE EXCEPTION 'gps' USING ERRCODE='IZ001'; END IF;
  INSERT INTO public.izo_declaratii_gps(declaratie_id,versiune,lat,lon,precizie_m,la)
   VALUES(v_d.id,v_d.versiune,(v_gps->>'lat')::numeric,(v_gps->>'lon')::numeric,(v_gps->>'precizie_m')::numeric,(v_gps->>'la')::timestamptz);
 END IF;
 RETURN jsonb_build_object('cod','acceptat','uid',v_d.uid,'versiune',v_d.versiune,'stare',v_d.stare,'conflict_cod',v_d.conflict_cod);
END $f$;
  CREATE OR REPLACE FUNCTION public.fn_izo_sudura_decl(p_decl bigint) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_d public.izo_declaratii; v_s bigint; v_ref jsonb; v_b public.magazie_bucati;
 v_c public.izo_bucati_declarate; v_part text; v_id bigint; v_uid uuid; v_letter text;
BEGIN
 SELECT * INTO STRICT v_d FROM public.izo_declaratii WHERE id=p_decl;
 IF NOT v_d.payload ? 'sudura' THEN
  IF v_d.tip='cuplare' OR coalesce(v_d.payload#>>'{amonte,tip}','inceput_lant')<>'inceput_lant' THEN
   RAISE EXCEPTION 'r4' USING ERRCODE='IZ002'; END IF;
  RETURN;
 END IF;
 IF v_d.tip NOT IN ('montaj','cuplare') OR (v_d.payload#>>'{sudura,nr}')::integer IS NULL
  OR (v_d.payload#>>'{sudura,nr}')::integer<1 OR (coalesce(v_d.payload#>>'{sudura,sufix}','')<>'' AND NOT EXISTS(SELECT 1 FROM public.fn_izo_proiect_config_citeste(v_d.proiect_id) cfg WHERE cfg.proiect_id=v_d.proiect_id AND upper(v_d.payload#>>'{sudura,sufix}')=ANY(cfg.conventie_sufixe))) THEN
  RAISE EXCEPTION 'sudura_cod' USING ERRCODE='IZ001'; END IF;
 v_s:=public.fn_izo_sudura_ins(v_d.id,(v_d.payload#>>'{sudura,nr}')::integer,upper(coalesce(v_d.payload#>>'{sudura,sufix}','')),
  CASE WHEN v_d.tip='cuplare' THEN 'cuplare' ELSE 'linie' END,v_d.payload->>'executant',v_d.payload->>'poanson',v_d.data_montaj);
 FOREACH v_part IN ARRAY ARRAY['amonte','aval'] LOOP
  v_ref:=CASE WHEN v_d.tip='cuplare' THEN v_d.payload->CASE WHEN v_part='amonte' THEN 'capat1' ELSE 'capat2' END
   WHEN v_part='amonte' THEN v_d.payload->'amonte'
   ELSE jsonb_build_object('bucata_id',v_d.bucata_id,'decl_uid',v_d.bucata_decl_uid,'capat',v_d.payload->>'capat_amonte') END;
  v_id:=(v_ref->>'bucata_id')::bigint; v_uid:=(v_ref->>'decl_uid')::uuid; v_letter:=v_ref->>'capat';
  IF num_nonnulls(v_id,v_uid)<>1 OR v_letter IS NULL THEN RAISE EXCEPTION 'r4' USING ERRCODE='IZ002'; END IF;
  IF v_uid IS NOT NULL THEN
   SELECT * INTO v_c FROM public.izo_bucati_declarate WHERE uid=v_uid;
   IF NOT FOUND OR v_c.stare='anulata' OR NOT EXISTS(SELECT 1 FROM public.izo_declaratii d WHERE d.id=v_c.declaratie_id
    AND d.declarat_de=v_d.declarat_de AND d.proiect_id=v_d.proiect_id AND d.tronson_id=v_d.tronson_id
    AND d.uid=v_d.depinde_de_uid AND d.versiune=v_d.depinde_de_versiune) THEN RAISE EXCEPTION 'dependenta' USING ERRCODE='IZ003'; END IF;
   IF v_letter NOT IN (v_c.capat_stanga,v_c.capat_dreapta) THEN RAISE EXCEPTION 'r4' USING ERRCODE='IZ002'; END IF;
   SELECT id INTO v_id FROM public.magazie_bucati WHERE uid=v_uid;
   IF v_id IS NOT NULL THEN v_uid:=NULL; END IF;
  END IF;
  IF v_id IS NOT NULL THEN
   SELECT * INTO v_b FROM public.magazie_bucati WHERE id=v_id;
   -- E3c (20270311a, R4): o sudură pe o armătură / un fiting (tip alt) ar fi montaj — refuz explicit, doar pe bucățile proiectului declarației
   IF FOUND AND v_b.proiect_id=v_d.proiect_id AND v_b.tip_cod='alt' THEN RAISE EXCEPTION 'armatura_fara_iesire: armăturile / fitingurile de pe avizul de armături rămân în depozit; ieșirea, tranzitul și montajul lor nu sunt disponibile încă (bucata %)',v_b.id USING ERRCODE='IZ001'; END IF;
   IF NOT FOUND OR v_b.proiect_id<>v_d.proiect_id OR v_b.tronson_id IS DISTINCT FROM v_d.tronson_id
    OR v_b.stare NOT IN ('pe_tronson','montata') OR v_letter NOT IN (v_b.capat_stanga,v_b.capat_dreapta) THEN
    RAISE EXCEPTION 'r4' USING ERRCODE='IZ002'; END IF;
  END IF;
  PERFORM public.fn_izo_capat_ins(v_s,v_part,v_id,v_uid,v_letter,NULL);
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.izo_suduri_capete a JOIN public.izo_suduri_capete b ON b.sudura_id=a.sudura_id AND b.parte<>a.parte
  WHERE a.sudura_id=v_s AND (a.bucata_id=b.bucata_id OR a.bucata_decl_uid=b.bucata_decl_uid)) THEN
  RAISE EXCEPTION 'r4' USING ERRCODE='IZ002'; END IF;
END $f$;
  RESET ROLE;
  REVOKE CREATE ON SCHEMA public FROM izo_teren_editor;
  IF has_schema_privilege('izo_teren_editor', 'public', 'CREATE') OR current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION '20270311a: CREATE ramas la izo_teren_editor sau rolul nerestabilit';
  END IF;
END $teren$;

-- ─────────── 5. postcondițiile structurale + paritatea R5, ÎNAINTEA ștampilelor (după ele doar poarta și garda finală) ───────────
DO $verif$
DECLARE v_f record; v_dif text[];
BEGIN
  -- funcțiile redefinite: corpul nou, același proprietar / DEFINER / cale / drepturi / atribute ca înainte
  SELECT array_agg(x.sig ORDER BY x.sig) INTO v_dif FROM (VALUES
      ('public.fn_izo_doc_salveaza(bigint,bigint,jsonb,jsonb,jsonb)', '15fbcc64228040a58ae137e2e235f0d5', 'izo_doc_editor', true, '{izo_doc_editor=X/izo_doc_editor,authenticated=X/izo_doc_editor}', 'e6be4d51e76213f92acae2ff795ef530'),
      ('public.fn_izo_doc_blocante(bigint)', 'fb48ca77c3e32b5d18578b4e25976d02', 'postgres', false, '{postgres=X/postgres,izo_doc_editor=X/postgres,izo_receptie_writer=X/postgres}', '0c342127fc29345448d09998c2ee04f5'),
      ('public.fn_izo_doc_avertismente(bigint)', '791d7da919c9542344457fbf40b74eb0', 'postgres', false, '{postgres=X/postgres,izo_doc_editor=X/postgres,izo_receptie_writer=X/postgres}', 'de87b94cfcf072b6da51d63b9638d7d1'),
      ('public.fn_izo_doc_bucata_asteptata(bigint,integer)', '24b82393f15f53e768981306499435c7', 'postgres', false, '{postgres=X/postgres,izo_receptie_writer=X/postgres}', 'd1a3269ddd076b5a3d6d19ce64a4f0ca'),
      ('public.fn_izo_doc_confirma(bigint,bigint,text)', 'cc10f7c661851d406cb93552559ece25', 'izo_receptie_writer', true, '{izo_receptie_writer=X/izo_receptie_writer,authenticated=X/izo_receptie_writer}', '2086131a24000d7f8cb83d0917d1c997'),
      ('public.fn_izo_doc_pv(bigint,bigint,text,date)', '3cc5460848aaad056f1ceaff94634538', 'izo_receptie_writer', true, '{izo_receptie_writer=X/izo_receptie_writer,authenticated=X/izo_receptie_writer}', 'bad4641470075c83618d7143e6edd2b9'),
      ('public.fn_izo_doc_hash(bigint)', '8c5acd6b19d846813bca44a88b832076', 'postgres', false, '{postgres=X/postgres,izo_doc_editor=X/postgres,izo_receptie_writer=X/postgres,izo_cor_editor=X/postgres,izo_corectie_writer=X/postgres}', '9560d98b721c8414dea83c748fe4fe45'),
      ('public.fn_izo_doc_instantaneu(bigint)', '89fe13bd6e84a41f81cd1c472efc5a61', 'postgres', false, '{postgres=X/postgres,izo_doc_editor=X/postgres}', 'de87b94cfcf072b6da51d63b9638d7d1'),
      ('public.fn_izo_eveniment_asteptat(text,bigint,bigint,text)', '72e0e6f6156b83160d5dfb4f696abc38', 'postgres', false, '{postgres=X/postgres,izo_receptie_writer=X/postgres}', 'bd1fb56e7ae4f9bad69dd20952001f07'),
      ('public.fn_izo_garda_receptie(text,text,jsonb,jsonb)', '1bf05721d2932dc96284302941c11d81', 'postgres', false, '{postgres=X/postgres,izo_receptie_writer=X/postgres}', '30a9e2855141faedcd608db65a9cb0e8'),
      ('public.fn_izo_garda_bucati()', '88a5dd952361fd253dbe475722038e83', 'postgres', false, '{postgres=X/postgres}', '2418c0460155ffd7f99175b6a1f3852f'),
      ('public.fn_izo_iesire_intern(uuid,integer,bigint,bigint[],text,date)', 'b600ee266969c3e418cc66a14e712a10', 'izo_montaj_writer', true, '{izo_montaj_writer=X/izo_montaj_writer}', 'd77cbdb09940107303156797e3e7ae0e'),
      ('public.fn_izo_iesire_cu_aviz(uuid,integer,bigint,bigint[],date,integer,text,boolean,integer,text,jsonb)', '46d9c511c599173a2ea923c287c8f8ba', 'postgres', true, '{postgres=X/postgres,authenticated=X/postgres}', '3c6ee2e9c56797c424168a2e2579fc15'),
      ('public.fn_izo_birou_fapt(bigint,text,text,bigint,integer,uuid,text,timestamp with time zone,text)', 'dacf1c61031898cda823003fd0da1c2b', 'izo_montaj_writer', true, '{izo_montaj_writer=X/izo_montaj_writer,postgres=X/izo_montaj_writer}', 'e2f2946475a7227e4205a7fcdaf0bc73'),
      ('public.fn_izo_taiere_fapt(bigint)', '28965906946a95167f1bd58682b3bd3e', 'izo_montaj_writer', true, '{izo_montaj_writer=X/izo_montaj_writer,postgres=X/izo_montaj_writer}', '7adb9891c83260175fe15d259615d67b'),
      ('public.fn_izo_teren_op(uuid,jsonb,jsonb,bigint,text,public.izo_fronturi)', '247e825964cebab39bb01bcfe66c5b52', 'izo_teren_editor', true, '{izo_teren_editor=X/izo_teren_editor}', '97ec20bcc40d94ba0ecb9c14ec138a83'),
      ('public.fn_izo_sudura_decl(bigint)', '7420417406eeb589f5a14cca1b0c709f', 'izo_teren_editor', true, '{izo_teren_editor=X/izo_teren_editor}', '78815560831ee17db9ad77e4706b5c2b'),
      ('public.fn_izo_lot_efecte(bigint[])', '5f8ca71bef470476e5132880308b2860', 'izo_montaj_writer', true, '{izo_montaj_writer=X/izo_montaj_writer}', '2f64f79088bff36c94e1f475c19d00b2'),
      ('public.fn_izo_tip_armatura(integer)', 'f52323dc6a219e6a15989b6d905c3794', 'postgres', true, '{postgres=X/postgres,izo_doc_editor=X/postgres,izo_receptie_writer=X/postgres}', '03432be60163ff1748b84bf3c1e62e1e'),
      ('public.fn_izo_doc_rand_garda_sablon()', 'ad7a208629781790968ace95948aa682', 'postgres', false, '{postgres=X/postgres}', '2418c0460155ffd7f99175b6a1f3852f')
    ) x(sig, corp, owner, definer, acl, atribute)
   WHERE NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(x.sig)
       AND md5(p.prosrc) = x.corp AND pg_get_userbyid(p.proowner) = x.owner AND p.prosecdef = x.definer
       AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND coalesce(p.proacl::text, '-') = x.acl
       AND md5((SELECT concat_ws('|', l.lanname, p.provolatile::text, p.proisstrict::text, p.proparallel::text, p.procost::text, p.prorows::text, p.proleakproof::text, p.prokind::text, p.proretset::text, p.prorettype::regtype::text, p.proargtypes::regtype[]::text, coalesce(p.proargnames::text, ''), coalesce(p.proargmodes::text, ''), coalesce(pg_get_expr(p.proargdefaults, 0), ''), p.prosupport::text) FROM pg_language l WHERE l.oid = p.prolang)) = x.atribute);
  IF v_dif IS NOT NULL THEN RAISE EXCEPTION '20270311a verif: functii diferite de cele asteptate: %', v_dif; END IF;
  -- constrângerile, indexurile, trigger-ul, coloanele (definiția EXACTĂ, deparsată)
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.izo_documente_intrare'::regclass AND c.conname = 'izo_documente_intrare_sablon_check')
       IS DISTINCT FROM 'CHECK ((sablon = ANY (ARRAY[''aviz_teava''::text, ''lista_ambalare_curbe''::text, ''aviz_armaturi''::text])))'
     OR EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conrelid = 'public.izo_documente_intrare_randuri'::regclass AND c.conname = 'izo_doc_rand_o_bucata')
     OR (SELECT string_agg(c.conname || '=' || pg_get_constraintdef(c.oid), ' | ' ORDER BY c.conname) FROM pg_constraint c
          WHERE c.conrelid = 'public.izo_documente_intrare_randuri'::regclass AND c.conname IN ('izo_doc_rand_cantitate_check', 'izo_doc_rand_dn_check',
                'izo_doc_rand_clasa_check', 'izo_doc_rand_actionare_check', 'izo_doc_rand_tip_material_fkey'))
       IS DISTINCT FROM 'izo_doc_rand_actionare_check=CHECK (((actionare IS NULL) OR ((char_length(actionare) <= 60) AND (actionare ~ ''[^[:space:]]''::text))))'
         || ' | izo_doc_rand_cantitate_check=CHECK (((cantitate IS NULL) OR (cantitate >= 1)))'
         || ' | izo_doc_rand_clasa_check=CHECK (((clasa IS NULL) OR ((char_length(clasa) <= 40) AND (clasa ~ ''[^[:space:]]''::text))))'
         || ' | izo_doc_rand_dn_check=CHECK (((dn IS NULL) OR ((dn >= 6) AND (dn <= 2000))))'
         || ' | izo_doc_rand_tip_material_fkey=FOREIGN KEY (tip_material_id) REFERENCES magazie_tipuri_material(id) ON DELETE RESTRICT'
     OR (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull, ',' ORDER BY a.attnum) FROM pg_attribute a
          WHERE a.attrelid = 'public.izo_documente_intrare_randuri'::regclass AND a.attname IN ('serie', 'tip_material_id', 'dn', 'clasa', 'actionare') AND NOT a.attisdropped)
       IS DISTINCT FROM 'serie:text:false,tip_material_id:integer:false,dn:integer:false,clasa:text:false,actionare:text:false'
     OR (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = 'public.magazie_bucati_evenimente'::regclass AND c.conname = 'magazie_bucati_evenimente_tip_check')
       IS DISTINCT FROM 'CHECK ((tip = ANY (ARRAY[''sold_initial''::text, ''intrare_aviz''::text, ''gasit''::text, ''iesire_tranzit''::text, ''livrare''::text, ''retur_fizic''::text, ''confirmare_primire_depozit''::text, ''mutare_tronson''::text, ''taiere''::text, ''montaj''::text, ''demontaj''::text, ''deseu''::text, ''pierdut''::text, ''inventar_ajustare''::text, ''corectie''::text, ''corectie_radacina''::text, ''storno''::text, ''intrare_lista_ambalare''::text, ''receptie_pv''::text, ''carantina_intrare''::text, ''carantina_iesire''::text, ''storno_partial''::text, ''intrare_aviz_armaturi''::text])))'
     OR (SELECT pg_get_indexdef(i.oid) FROM pg_class i WHERE i.oid = to_regclass('public.ux_magbuc_ev_doc_intrare'))
       IS DISTINCT FROM 'CREATE UNIQUE INDEX ux_magbuc_ev_doc_intrare ON public.magazie_bucati_evenimente USING btree (document_id) WHERE ((document_tip = ''doc_intrare''::text) AND (tip = ANY (ARRAY[''intrare_aviz''::text, ''intrare_lista_ambalare''::text, ''intrare_aviz_armaturi''::text])))'
     OR (SELECT pg_get_indexdef(i.oid) FROM pg_class i WHERE i.oid = to_regclass('public.ux_magbuc_izo_alt'))
       IS DISTINCT FROM 'CREATE UNIQUE INDEX ux_magbuc_izo_alt ON public.magazie_bucati USING btree (serie_canon, tip_material_id) WHERE ((provenienta = ''beneficiar''::text) AND (tip_cod = ''alt''::text) AND (serie_canon IS NOT NULL) AND (stare <> ''anulata''::text))'
     OR (SELECT pg_get_triggerdef(g.oid) || ':' || g.tgenabled::text FROM pg_trigger g WHERE g.tgrelid = 'public.izo_documente_intrare_randuri'::regclass AND g.tgname = 'trg_izo_doc_rand_sablon')
       IS DISTINCT FROM 'CREATE TRIGGER trg_izo_doc_rand_sablon BEFORE INSERT OR UPDATE ON public.izo_documente_intrare_randuri FOR EACH ROW EXECUTE FUNCTION fn_izo_doc_rand_garda_sablon():A' THEN
    RAISE EXCEPTION '20270311a verif: constrangeri / indexuri / trigger / coloane diferite de cele asteptate';
  END IF;
  -- drepturile pe coloanele noi: INSERT doar izo_doc_editor; nimic pentru API (citirea vine din dreptul de tabel, ca la celelalte coloane)
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['tip_material_id', 'dn', 'clasa', 'actionare']) c(n)
              WHERE NOT has_column_privilege('izo_doc_editor', 'public.izo_documente_intrare_randuri', c.n, 'INSERT')
                 OR has_column_privilege('izo_doc_editor', 'public.izo_documente_intrare_randuri', c.n, 'UPDATE')
                 OR EXISTS (SELECT 1 FROM unnest(ARRAY['anon', 'authenticated', 'service_role', 'izo_receptie_writer', 'izo_cor_editor', 'izo_corectie_writer']) r(x),
                                   unnest(ARRAY['INSERT', 'UPDATE']) p(y)
                             WHERE has_column_privilege(r.x, 'public.izo_documente_intrare_randuri', c.n, p.y)))
     OR EXISTS (SELECT 1 FROM unnest(ARRAY['izo_doc_editor', 'izo_receptie_writer', 'izo_montaj_writer', 'izo_teren_editor']) r(n) WHERE has_schema_privilege(r.n, 'public', 'CREATE')) THEN
    RAISE EXCEPTION '20270311a verif: drepturile pe coloanele noi / pe schema nu sunt cele asteptate';
  END IF;
  -- nicio dată scrisă de migrare
  IF EXISTS (SELECT 1 FROM public.magazie_bucati b WHERE b.tip_cod = 'alt') OR EXISTS (SELECT 1 FROM public.izo_documente_intrare d WHERE d.sablon = 'aviz_armaturi')
     OR EXISTS (SELECT 1 FROM public.magazie_bucati_evenimente e WHERE e.tip = 'intrare_aviz_armaturi') THEN
    RAISE EXCEPTION '20270311a verif: date neasteptate';
  END IF;
  -- R5: hash-urile și instantaneele TUTUROR documentelor existente, recalculate cu corpurile noi = fotografia de dinainte (corpurile vechi),
  -- octet cu octet; implicit, hash-urile PERSISTATE (hash_confirmat) se recalculează la fel ca înainte
  IF (SELECT count(*)::text || ':' || coalesce(md5(string_agg(d.id::text || '|' || coalesce(public.fn_izo_doc_hash(d.id), '~')
        || '|' || coalesce(md5(public.fn_izo_doc_instantaneu(d.id)::text), '~') || '|' || coalesce(d.hash_confirmat, '~'), chr(10) ORDER BY d.id)), '-')
        FROM public.izo_documente_intrare d) IS DISTINCT FROM current_setting('izo.e3c_paritate', true)
     OR coalesce(current_setting('izo.e3c_paritate', true), '') !~ '^[0-9]+:' THEN
    RAISE EXCEPTION '20270311a verif: paritatea R5 a picat (hash / instantaneu diferite pe documentele existente sau fotografia lipseste)';
  END IF;
  RAISE NOTICE '20270311a: paritatea R5 pe % documente; tipuri permise pe aviz_armaturi: %', split_part(current_setting('izo.e3c_paritate', true), ':', 1),
    coalesce((SELECT string_agg(t.id || ':' || t.cheie, ', ' ORDER BY t.id) FROM public.magazie_tipuri_material t WHERE public.fn_izo_tip_armatura(t.id) IS NOT NULL), '(niciunul)');
  PERFORM set_config('izo.e3c_paritate', '', true);
END $verif$;

-- ─────────── 6. ritualul porților (docs/izometrie/PORTI_REGULA.md): ștampilele CALCULATE după ultima schimbare, toate cinci, apoi POST ───────────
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
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270311a post: porti Izometrie invalide: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270311a_izometrie_e3c_armaturi:' || txid_current() THEN
    RAISE EXCEPTION '20270311a: garda finala invalida';
  END IF;
END $post$;
