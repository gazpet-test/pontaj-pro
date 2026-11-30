-- Version 20270117120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale
--   PLAFONUL EXTINS (15000 ms, doar în fereastra 21:00–06:00 Europe/Bucharest, docs/LIVRARE_L15_V2.md §9): aceeași clasă de migrare ca
--   20270114a (Izometrie, amprenta globală ~1,2 s pe producție); coordonatorul măsoară pe clonă și decide dacă ajunge plafonul standard.
--   supabase/migrations/20270117a_izometrie_suduri_dosar.l15.tsv (manifestul îl generează coordonatorul pe clonă, docs/LIVRARE_L15_V2.md §5).
-- 20270117a_izometrie_suduri_dosar — CTC S1: importul retrospectiv al sudurilor „din dosar” (schema izometrică la zi) în izo_suduri
--   (docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md §1 D1 / D10, §4 rândul S1, §5 validările 1, 6, 7; contractul: docs/ctc/S1_IMPORT_SUDURI_DOSAR.md).
--   Comun tuturor profilurilor de beneficiar: nimic specific Transgaz în tabele.
-- Ce face:
--   * izo_suduri primește PROVENIENȚA retrospectivă: sursa ('dosar'; NULL = fluxul de teren de azi), dosar_import_id (→ izo_dosar_importuri).
--     declaratie_id și data_sudura devin NULL-abile DOAR pentru sursa 'dosar' (CHECK izo_suduri_dosar_ck); fluxul de teren rămâne neschimbat
--     (declarație + dată obligatorii).
--   * UN SINGUR km pe sudură (decizia owner-ului 28.11.2026, r2): poziția e executie_tevi.poz_km_m (întreg, metri, din pachetele de lansare) a țevii
--     legate. Km-ul citit din schemă / POZ. KM (payload km_m, 2 zecimale) NU se stochează (nici pe izo_suduri, nici în izo_dosar_suduri): planul îl
--     compară cu poz_km_m al țevii legate (legatura = 'teava') cu toleranța ±1 m (c_km_toleranta_m: 1,00 m = ok, 1,01 m = avertismentul
--     'km_diferit_pachet', care rămâne în rezultatul importului); fără țeavă legată sau fără poz_km_m pe țeavă = fără comparație.
--     DE CE NULL și nu DEFAULT 'teren' (L18 declarat): garda E4b fn_izo_suduri_garda compară IMAGINEA EXACTĂ a rândului (to_jsonb(NEW) - id)
--     cu marcajul pus de RPC-ul de teren fn_izo_sudura_ins, care construiește rândul cu jsonb_populate_record FĂRĂ coloanele noi (NULL).
--     Un DEFAULT nenul pe o coloană nouă ar face NEW ≠ marcaj și TOATE inserările de teren ar fi refuzate cu 42501 (proba PGlite o arată
--     pe mutantul M1). Cele două funcții E4b (garda, marcajul) au proprietar dedicat (izo_montaj_writer) și NU se rescriu aici.
--     Citirea „teren / dosar” = O definiție: fn_izo_sudura_sursa(sursa) (coalesce(sursa, 'teren')), folosită de CHECK, gardă și clienți.
--   * Tabele NOI: izo_dosar_importuri (un rând pe import aplicat: proiect, tronson, cheia de idempotență, fișier + foaie + sha256 al sursei,
--     sha256 al payload-ului, motivul, rezultatul), izo_dosar_suduri (1:1 cu sudura dosar: rândul din fișier, indicativul brut, seria,
--     șarja, lungimea, poansonul, legătura cu țeava din executie_tevi / bucata din magazie_bucati sau 'nerezolvata' / 'fara_serie' /
--     'ambigua'), izo_dosar_istoric (append-only: adaugata / modificata / disparuta cu imaginea înainte / după și motivul).
--   * Dreptul (O SINGURĂ definiție, aceeași cu buletinele NDT 20270114a): fn_sud_drept(proiect, 'scriere') = owner sau managerul proiectului
--     cu fn_executie_proiect_permis(proiect, true). (Importul de stoc Izometrie fn_izo_import_sold_initial rulează DOAR dintr-o sesiune postgres
--     directă — nu e o poartă de UI; brief-ul cere ecran + „Aplică”, deci poarta MP-ului.) Citirea tabelelor noi = fn_izo_citire(proiect), ca
--     izo_suduri (owner sau atribuire activă pe proiect).
--   * RPC-uri: fn_izo_dosar_plan (previzualizare, FĂRĂ scriere: validări, reconciliere, diff; DEFINER owner postgres; întoarce și AMPRENTA
--     stării previzualizate = sha256(planul + (id, server_ver) ale tuturor sudurilor tronsonului)) și fn_izo_dosar_aplica (aplicare, totul-sau-nimic;
--     DEFINER cu proprietar izo_montaj_writer — rolul E4b fără LOGIN și fără membri cu INHERIT, singurul care poate trece de garda E4b la UPDATE și
--     căruia i se dă aici INSERT pe izo_suduri, cu politica RLS WITH CHECK (sursa = 'dosar')). Clienții (anon / authenticated / service_role) nu au
--     nicio scriere directă pe izo_suduri; rolul scriitor însuși ar putea scrie cu marcajul E4b dintr-o sesiune administrativă (SET ROLE), ca și azi —
--     izolarea lui e premisa, nu obiectul acestei migrări (review Jakarinos r1).
--     CONFIRMAREA VECHE (Jakarinos r1 P1): aplicarea recalculează planul sub lock și îl compară cu amprenta primită de la client (cea afișată și
--     confirmată): orice import / scriere de teren pe tronson între previzualizare și aplicare = 40001, nimic scris, previzualizare nouă.
--     IDENTITATEA CERERII (r1 P2): aceeași cheie (proiect, import_id) = aceeași cerere DOAR dacă tronsonul, sha256(payload), motivul și amprenta
--     coincid (duplicat: true, rezultatul anterior); orice altceva pe aceeași cheie = 23505. Lock consultativ pe cheie înaintea lock-urilor de rânduri:
--     două cereri concurente cu aceeași cheie se serializează, a doua primește duplicat, nu 23505 pe UNIQUE.
--   * SECVENȚELE identity ale tabelelor noi (izo_dosar_*_id_seq) rămân FĂRĂ drepturi pentru oricine în afara proprietarului — nici USAGE pentru
--     izo_montaj_writer: o coloană GENERATED ALWAYS AS IDENTITY își ia valoarea intern (nextval fără verificarea dreptului), deci INSERT-ul scriitorului
--     nu cere USAGE (ca izo_suduri_id_seq, pe care scriitorul nu l-a avut niciodată). Iar poarta E4 „ACL schema/secvente” (fn_izo_porti_e4_lipsa,
--     20261111a, amprentată în 20261230a) ține lista EXACTĂ a secvențelor din public pe care izo_montaj_writer are USAGE: un GRANT USAGE pe o secvență
--     nouă o face roșie (proba pe clonă, 30.11.2026: r8 a picat în postcondiție cu {"E4 ACL schema/secvente"}). Lista porții nu se lărgește aici (ar fi
--     o rescriere a porții = altă migrare, altă analiză); postcondiția cere lipsa dreptului, proba PGlite reproduce regula porții (nu doar stub-ul).
--   * Garda proprie a1_izo_suduri_dosar (fn_izo_dosar_garda, owner postgres, după a0_izo_suduri_proiectie): un rând 'dosar' se inserează doar
--     ca izo_montaj_writer, un rând de teren doar ca izo_teren_editor și fără coloanele dosar; sursa nu se schimbă niciodată; un rând 'dosar'
--     se modifică doar ca izo_montaj_writer. Rândurile dosar au stare 'aprobata' (fapt documentat), deci RPC-urile de teren (care cer
--     'declarata') nu le pot atinge. Fixturile administrative (session_user = postgres) trec, ca la garda E4b.
--   * Reimport: aceeași sursă (sha256 al fișierului + foaia, pe proiect) de două ori = refuz 23505 (altă foaie a aceluiași registru = altă sursă);
--     sursă nouă pe același tronson = diff (adaugate / modificate / neschimbate / disparute → stare 'anulata'), aplicat cu istoric și motiv,
--     niciodată suprascriere / ștergere. Istoricul păstrează imaginea COMPLETĂ înainte / după: {sudura: rândul izo_suduri, dosar: rândul
--     izo_dosar_suduri} (CHECK pe formă), deci și schimbările doar de proveniență (serie / șarjă / lungime / refacere / legătură) au perechea întreagă.
--   * Capetele: NU se creează rânduri în izo_suduri_capete (parte amonte / aval și litera capătului nu există în dosar — bucăți fictive
--     interzise); legătura sudură → țeavă / bucată stă în izo_dosar_suduri, capetele nerezolvate rămân pe listă (legatura = 'nerezolvata').
--   * Data necunoscută rămâne NULL (data_sudura IS NULL pe un rând dosar = marcaj), nu se inventează. Poansonul = text pe sudură (S9a leagă).
--   * Normalizatorul indicativului = fn_sud_cod_normalizeaza (20270114a; aceeași regulă legacy ca fn_izo_sudura_normalizeaza / src/lib/izoSudura.js:
--     R final = remediere, scos din cheie, D1); refacerea se păstrează în izo_dosar_suduri.refacuta; tip_sudura = 'linie'.
--   * REMEDIEREA NUMEROTATĂ (spec v1.3 D1, 30.11.2026: R, R2, R3… = remedieri succesive ale ACELEIAȘI suduri, cu numărul păstrat; coerent cu S2 #1237 și cu
--     20270120a #1239): izo_dosar_suduri.remediere smallint (0 = originală, 1 = „R”, 2..9 = „R2”..„R9”; CHECK refacuta = (remediere > 0), ca
--     sud_buletin_randuri.remediere din 20270120a). Numărul vine DOAR din normalizator (o singură definiție, L19): cheia 'remediere' a lui
--     fn_sud_cod_normalizeaza există din 20270120a; cu normalizatorul de azi (20270114a, fără cheia 'remediere') „T9S438R2” ar fi ALTĂ sudură
--     (sufix „R2”, identitate fantomă) → planul REFUZĂ rândul cu blocantul 'remediere_numerotata' (vizibil în ecran) până la aplicarea 20270120a;
--     după ea aceleași rânduri intră ca remedieri (cheia T9S438, refacuta, remediere = 2), fără alt deploy. Preflight-ul acceptă ORICARE dintre cele
--     două corpuri revizuite ale normalizatorului (v1 20270114a = producție azi; v2 20270120a #1239 head c03e0154), deci ordinea 20270117a ↔ 20270120a
--     nu e impusă de această migrare (20270120a are propriile precondiții). „R” simplu rămâne remediere = 1 în ambele versiuni.
-- Concurență / lock-uri (L01, L06), în fn_izo_dosar_aplica, ÎNAINTEA oricărei verificări: pg_advisory_xact_lock_shared('gazpet.livrare_migrare')
--   (ca intrările E4b) → lock consultativ exclusiv pe cheia (proiect, import_id) → executie_proiecte FOR SHARE → executie_tronsoane FOR UPDATE
--   (un import pe tronson la un moment dat) → izo_suduri ale tronsonului ORDER BY id FOR UPDATE → planul recalculat + amprenta → scrieri.
--   Aceeași ordine ca intrările E4b / importul de stoc (fn_izo_blocheaza_locuri, 20261102a: executie_proiecte FOR SHARE → depozite FOR SHARE →
--   executie_tronsoane FOR SHARE; apoi izo_fronturi / declarații / izo_suduri FOR UPDATE, respectiv advisory exclusiv pe proiect → bucăți), iar
--   INSERT-ul unei suduri de teren ține KEY SHARE pe tronson prin FK: tronsonul FOR UPDATE al importului se exclude cu FOR SHARE / KEY SHARE, deci
--   importul și orice scriere E4b / de stoc pe tronson se SERIALIZEAZĂ pe rândul tronsonului, în aceeași ordine (proiect → tronson → rânduri), fără
--   ciclu: importul nu ia advisory pe proiect, nici lock-uri pe bucăți / fronturi / declarații. Cine ajunge al doilea vede starea comisă a primului:
--   importul prin amprentă (40001 → previzualizare nouă, unde o sudură de teren nouă apare ca 'exista_din_teren'), E4b prin propriile verificări.
--   Nicio blocare pe magazie_bucati / executie_tevi (doar citite). fn_izo_dosar_plan nu blochează nimic. Proba cu două sesiuni reale (import / import,
--   aceeași cheie, confirmare veche, import / anulare de teren, declarare de teren / import, fn_izo_blocheaza_locuri / import în ambele ordini):
--   supabase/tests/20270117a_izometrie_suduri_dosar_concurenta.sh (pe clonă / cluster dispensabil). RPC-urile publice E4b complete (declarare /
--   aprobare) nu sunt în schelet — intrarea lor în lock-uri (fn_izo_blocheaza_locuri) este; proba pe clona cu datele reale o face coordonatorul.
-- Conținut extern: payload-ul vine dintr-un Excel citit în browser; serverul îl tratează ca DATE (tipuri, lungimi, plafon 5000 rânduri), nu rulează nimic din el.
-- Revenire: supabase/revenire/20270117a_izometrie_suduri_dosar_ROLLBACK.sql (refuză dacă există rânduri 'dosar' sau importuri).
-- Probe: scripts/pglite/test_izometrie_suduri_dosar_local.mjs (+ supabase/tests/20270117a_izometrie_suduri_dosar_{schelet,dryrun}.sql).
DO $pre$
DECLARE v_plafon text; v_n bigint; v_norm text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270117a_izometrie_suduri_dosar:' || txid_current() THEN
    RAISE EXCEPTION '20270117a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270117a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270117a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270117a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '15000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '15000:' || txid_current() THEN
    RAISE EXCEPTION '20270117a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 15000/session pus de runner inainte de BEGIN: livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270117a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  -- porțile Izometrie verzi ÎNAINTEA oricărei verificări care numește obiecte izo (docs/izometrie/PORTI_REGULA.md, PRE)
  IF to_regprocedure('public.fn_izo_porti_lipsa()') IS NULL THEN RAISE EXCEPTION '20270117a: dependente lipsa (portile Izometrie fn_izo_porti_lipsa)'; END IF;
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270117a: portile Izometrie nu sunt verzi inainte: %', public.fn_izo_porti_lipsa();
  END IF;
  -- reaplicare / coliziune de nume (înaintea verificărilor de coloane: după aplicare declaratie_id e NULL-abilă)
  IF EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'izo_suduri' AND i.column_name IN ('sursa', 'dosar_import_id'))
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'izo\_dosar\_%')
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_izo\_dosar\_%' OR p.proname = 'fn_izo_sudura_sursa'))
     OR EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgname = 'a1_izo_suduri_dosar')
     OR EXISTS (SELECT 1 FROM pg_policy p WHERE p.polname LIKE 'izo\_dosar\_%' OR p.polname = 'izo_montaj_suduri_ins') THEN
    RAISE EXCEPTION '20270117a: coloanele / obiectele izo_dosar_ exista deja (reaplicare)';
  END IF;
  -- dependențele (obiecte, funcții, roluri)
  IF to_regclass('public.izo_suduri') IS NULL OR to_regclass('public.izo_suduri_capete') IS NULL OR to_regclass('public.izo_declaratii') IS NULL
     OR to_regclass('public.executie_tevi') IS NULL OR to_regclass('public.executie_pachete_lansare') IS NULL
     OR to_regclass('public.executie_tronsoane') IS NULL OR to_regclass('public.executie_proiecte') IS NULL
     OR to_regclass('public.magazie_bucati') IS NULL OR to_regclass('public.profiles') IS NULL OR to_regclass('public.izo_server_ver_seq') IS NULL
     OR to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('public.fn_izo_citire(bigint)') IS NULL OR to_regprocedure('public.fn_izo_uid()') IS NULL
     OR to_regprocedure('public.fn_sud_drept(bigint, text)') IS NULL OR to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)') IS NULL
     OR to_regprocedure('public.fn_sud_tronson_nr(text)') IS NULL OR to_regprocedure('public.fn_izo_suduri_marcheaza(text, jsonb, jsonb)') IS NULL
     OR to_regprocedure('public.fn_izo_suduri_garda()') IS NULL THEN
    RAISE EXCEPTION '20270117a: dependente lipsa (izo_suduri, izo_declaratii, executie_*, magazie_bucati, izo_server_ver_seq, auth.uid, fn_izo_citire / fn_izo_uid, fn_sud_* 20270114a, garda E4b)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'izo_montaj_writer' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolbypassrls)
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'izo_teren_editor' AND NOT rolcanlogin AND NOT rolinherit AND NOT rolsuper AND NOT rolbypassrls)
     OR NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = to_regrole('izo_montaj_writer') AND m.member = to_regrole('postgres') AND m.set_option) THEN
    RAISE EXCEPTION '20270117a: rolurile E4b (izo_montaj_writer / izo_teren_editor, NOLOGIN NOINHERIT NOBYPASSRLS; postgres membru cu SET) lipsesc sau difera';
  END IF;
  -- coloanele citite / modificate, cu tipurile din producție (citite de chat pe 28.11.2026, brief ctx_ctc_s1)
  IF EXISTS (SELECT 1 FROM (VALUES
          ('izo_suduri', 'id', 'bigint', 'NO'), ('izo_suduri', 'proiect_id', 'bigint', 'NO'), ('izo_suduri', 'tronson_id', 'bigint', 'NO'),
          ('izo_suduri', 'nr', 'integer', 'NO'), ('izo_suduri', 'sufix', 'text', 'NO'), ('izo_suduri', 'tip_sudura', 'text', 'NO'), ('izo_suduri', 'stare', 'text', 'NO'),
          ('izo_suduri', 'declaratie_id', 'bigint', 'NO'), ('izo_suduri', 'executant', 'text', 'YES'), ('izo_suduri', 'poanson', 'text', 'YES'),
          ('izo_suduri', 'data_sudura', 'date', 'NO'), ('izo_suduri', 'tranzitie_perete', 'boolean', 'NO'), ('izo_suduri', 'tranzitie_confirmata_de', 'uuid', 'YES'),
          ('izo_suduri', 'tranzitie_confirmata_la', 'timestamp with time zone', 'YES'), ('izo_suduri', 'tranzitie_confirmata_motiv', 'text', 'YES'),
          ('izo_suduri', 'server_ver', 'bigint', 'NO'),
          ('executie_tevi', 'id', 'bigint', 'NO'), ('executie_tevi', 'pachet_id', 'bigint', 'NO'), ('executie_tevi', 'serie_unica', 'text', 'YES'),
          ('executie_tevi', 'sarja', 'text', 'YES'), ('executie_tevi', 'sudura_cod', 'text', 'YES'), ('executie_tevi', 'tip_rand', 'text', 'NO'),
          ('executie_tevi', 'poz_km_m', 'integer', 'YES'),
          ('executie_pachete_lansare', 'id', 'bigint', 'NO'), ('executie_pachete_lansare', 'proiect_id', 'bigint', 'NO'), ('executie_pachete_lansare', 'tronson_id', 'bigint', 'NO'),
          ('executie_tronsoane', 'id', 'bigint', 'NO'), ('executie_tronsoane', 'proiect_id', 'bigint', 'NO'), ('executie_tronsoane', 'cod', 'text', 'NO'),
          ('executie_tronsoane', 'km_start_m', 'integer', 'YES'), ('executie_tronsoane', 'km_end_m', 'integer', 'YES'),
          ('executie_proiecte', 'id', 'bigint', 'NO'),
          -- magazie_bucati: doar tipurile (nulabilitatea nu e în brief): id, proiect_id, serie_canon (generată, 20261102a), tip_cod, stare, parinte_id
          ('magazie_bucati', 'id', 'bigint', NULL), ('magazie_bucati', 'proiect_id', 'bigint', NULL), ('magazie_bucati', 'serie_canon', 'text', NULL),
          ('magazie_bucati', 'tip_cod', 'text', NULL), ('magazie_bucati', 'stare', 'text', NULL), ('magazie_bucati', 'parinte_id', 'bigint', NULL),
          ('profiles', 'id', 'uuid', 'NO')) c(t, col, tip, nul)
        WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = c.t
                            AND i.column_name = c.col AND i.data_type = c.tip AND (c.nul IS NULL OR i.is_nullable = c.nul))) THEN
    RAISE EXCEPTION '20270117a: coloanele citite / modificate nu au tipurile sau NOT NULL-urile asteptate';
  END IF;
  -- funcțiile pe care se sprijină migrarea = corpurile revizuite (md5 pe prosrc fără CR), cu proprietarul, DEFINER-ul și calea lor
  -- (fn_sud_*: și fără EXECUTE pentru anon; la cele două E4b ACL-ul nu e în brief și nu se verifică aici — stă sub ștampila E4b)
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_sud_drept(bigint, text)', 'b95f48de906c9d0047579ca69e961349', 'postgres', true, 'sql', true),
          ('public.fn_sud_tronson_nr(text)', '98b53b0b9a5285bf189e7f4dec9c0d5e', 'postgres', false, 'sql', true),
          ('public.fn_izo_suduri_garda()', '550de127621b88860387016a2637171f', 'izo_montaj_writer', false, 'plpgsql', false),
          ('public.fn_izo_suduri_marcheaza(text, jsonb, jsonb)', '1f65a4ab50b69db60c8da4d4e893f37b', 'izo_montaj_writer', false, 'plpgsql', false)) a(semnatura, amprenta, proprietar, definer, limbaj, fara_anon)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura) LEFT JOIN pg_language l ON l.oid = p.prolang
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM a.proprietar OR p.prosecdef IS DISTINCT FROM a.definer
           OR l.lanname IS DISTINCT FROM a.limbaj OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR (a.fara_anon AND has_function_privilege('anon', p.oid, 'EXECUTE'))) THEN
    RAISE EXCEPTION '20270117a: fn_sud_drept / fn_sud_tronson_nr (20270114a) sau garda E4b (fn_izo_suduri_garda / fn_izo_suduri_marcheaza, 20261109b) lipsesc sau nu sunt cele revizuite';
  END IF;
  -- normalizatorul: ORICARE dintre cele două corpuri revizuite (v1 = 20270114a, producție azi; v2 = 20270120a #1239, cu cheia 'remediere'), cu aceleași
  -- atribute (owner postgres, INVOKER, IMMUTABLE, plpgsql, calea, fără EXECUTE pentru anon); orice alt corp = refuz. Versiunea găsită se anunță.
  SELECT CASE md5(replace(p.prosrc, chr(13), '')) WHEN '32a362818c35312d99338496073003bb' THEN 'v1 (20270114a: remedierile numerotate R2..R9 sunt BLOCATE in plan pana la 20270120a)'
                                                     WHEN '0e6d9be4ce3ad2a7be23c0860e5d3e3d' THEN 'v2 (20270120a: remedierile numerotate intra cu numarul lor)' END
    INTO v_norm
    FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
   WHERE p.oid = to_regprocedure('public.fn_sud_cod_normalizeaza(text, integer)')
     AND pg_get_userbyid(p.proowner) = 'postgres' AND NOT p.prosecdef AND p.provolatile = 'i' AND l.lanname = 'plpgsql'
     AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND NOT has_function_privilege('anon', p.oid, 'EXECUTE');
  IF v_norm IS NULL THEN
    RAISE EXCEPTION '20270117a: fn_sud_cod_normalizeaza nu e niciunul dintre corpurile revizuite (20270114a / 20270120a) sau are alte atribute';
  END IF;
  RAISE NOTICE '20270117a: normalizatorul fn_sud_cod_normalizeaza = %', v_norm;
  -- lanțul TRANZITIV al dreptului (L15; Jakarinos r2): fn_sud_drept cheamă fn_executie_proiect_permis → callee-urile 20261209a și fn_executie_pachete_acces
  -- (20261029a); aceleași constante ca 20270114a (aplicată pe producție): corp, limbaj sql, DEFINER, cale, STABLE, tipul întors, proprietar, EXECUTE
  IF EXISTS (SELECT 1 FROM (VALUES
          ('public.fn_executie_proiect_permis(bigint, boolean)', 'bd4320f76e9f36f492c7186c0a982155', true, true, 'boolean'),
          ('public.fn_executie_acces_nerestrans()', 'b863c5324684dbf4eb9af81474fbc4e1', true, true, 'boolean'),
          ('public.fn_executie_acces_nerestrans_cont(uuid)', '9a07e0089139e54ba5c6a0cfaaf093cc', false, false, 'boolean'),
          ('public.fn_executie_acces_lista(boolean)', 'd9e123a46b83530a7203d4a24da5cf9b', true, false, 'bigint[]'),
          ('public.fn_executie_acces_lista_cont(uuid, boolean)', 'e7cf9b852002a1c1cbe781772c33bf0c', false, false, 'bigint[]'),
          ('public.fn_executie_pachete_acces(boolean)', 'c7ea33f39d888cb40d065ff4d02dd7b1', true, true, 'boolean')) a(semnatura, amprenta, definer, cu_auth, tip)
        LEFT JOIN pg_proc p ON p.oid = to_regprocedure(a.semnatura)
        WHERE p.oid IS NULL OR md5(replace(p.prosrc, chr(13), '')) IS DISTINCT FROM a.amprenta
           OR p.prolang IS DISTINCT FROM (SELECT l.oid FROM pg_language l WHERE l.lanname = 'sql')
           OR p.prosecdef IS DISTINCT FROM a.definer OR p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
           OR p.provolatile IS DISTINCT FROM 's' OR p.prorettype IS DISTINCT FROM to_regtype(a.tip)::oid
           OR pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres'
           OR has_function_privilege('anon', p.oid, 'EXECUTE')
           OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM a.cu_auth) THEN
    RAISE EXCEPTION '20270117a: lantul de drept (fn_executie_proiect_permis + callee 20261209a, fn_executie_pachete_acces 20261029a) lipseste sau nu e cel revizuit (20270114a)';
  END IF;
  -- garda E4b stă pe izo_suduri exact ca în 20261109b (BEFORE INSERT OR UPDATE, FOR EACH ROW, ENABLE ALWAYS) și indexul identității e cel cunoscut
  IF NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.izo_suduri'::regclass AND g.tgname = 'a0_izo_suduri_proiectie' AND NOT g.tgisinternal
                   AND g.tgfoid = to_regprocedure('public.fn_izo_suduri_garda()') AND g.tgenabled = 'A' AND g.tgtype = 23 AND g.tgnargs = 0 AND g.tgqual IS NULL)
     OR coalesce((SELECT pg_get_indexdef(to_regclass('public.ux_izo_sudura_cod'))), '') NOT IN (
          'CREATE UNIQUE INDEX ux_izo_sudura_cod ON public.izo_suduri USING btree (proiect_id, tronson_id, nr, sufix) WHERE (stare <> ''anulata''::text)',
          'CREATE UNIQUE INDEX ux_izo_sudura_cod ON izo_suduri USING btree (proiect_id, tronson_id, nr, sufix) WHERE (stare <> ''anulata''::text)') THEN
    RAISE EXCEPTION '20270117a: trigger-ul a0_izo_suduri_proiectie sau indexul ux_izo_sudura_cod nu sunt cele din 20261109b';
  END IF;
  -- fn_izo_dosar_plan (owner postgres) citește tabelele de mai jos ca proprietar: RLS-ul nu trebuie să fie FORȚAT (altfel ar vedea 0 rânduri)
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relforcerowsecurity
               AND c.relname IN ('izo_suduri', 'executie_tevi', 'executie_pachete_lansare', 'executie_tronsoane', 'executie_proiecte', 'magazie_bucati'))
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND pg_get_userbyid(c.relowner) <> 'postgres'
               AND c.relname IN ('izo_suduri', 'executie_tevi', 'executie_pachete_lansare', 'executie_tronsoane', 'executie_proiecte', 'magazie_bucati')) THEN
    RAISE EXCEPTION '20270117a: tabelele citite de fn_izo_dosar_plan au FORCE ROW LEVEL SECURITY sau alt proprietar decat postgres';
  END IF;
  SELECT count(*) INTO v_n FROM public.izo_suduri;
  RAISE NOTICE '20270117a: izo_suduri are % randuri inainte (toate de teren; CHECK-ul conditionat le lasa neschimbate)', v_n;
END $pre$;

-- ─────────── O singură definiție a sursei (L19): NULL = fluxul de teren (coloana nu e atinsă de RPC-urile E4b), 'dosar' = import retrospectiv ───────────
CREATE FUNCTION public.fn_izo_sudura_sursa(p_sursa text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $f$
  SELECT coalesce(p_sursa, 'teren')
$f$;

-- ─────────── tabelele noi ───────────
CREATE TABLE public.izo_dosar_importuri (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  tronson_id bigint NOT NULL REFERENCES public.executie_tronsoane(id),
  import_id text NOT NULL CONSTRAINT izo_dosar_importuri_import_id_ck CHECK (import_id ~ '^[A-Za-z0-9_.:-]{3,80}$'),
  format text NOT NULL CONSTRAINT izo_dosar_importuri_format_ck CHECK (format IN ('centralizator_intern', 'centralizator_dwg')),
  fisier text NOT NULL CONSTRAINT izo_dosar_importuri_fisier_ck CHECK (btrim(fisier) <> '' AND length(fisier) <= 300),
  foaie text NOT NULL CONSTRAINT izo_dosar_importuri_foaie_ck CHECK (btrim(foaie) <> '' AND length(foaie) <= 200),
  fisier_sha256 text NOT NULL CONSTRAINT izo_dosar_importuri_fisier_sha256_ck CHECK (fisier_sha256 ~ '^[0-9a-f]{64}$'),
  payload_sha256 text NOT NULL CONSTRAINT izo_dosar_importuri_payload_sha256_ck CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  -- amprenta stării previzualizate și confirmate (fn_izo_dosar_plan → 'amprenta'), parte din identitatea cererii
  amprenta_plan text NOT NULL CONSTRAINT izo_dosar_importuri_amprenta_ck CHECK (amprenta_plan ~ '^[0-9a-f]{64}$'),
  motiv text NOT NULL CONSTRAINT izo_dosar_importuri_motiv_ck CHECK (length(btrim(motiv)) BETWEEN 3 AND 500),
  n_randuri integer NOT NULL CONSTRAINT izo_dosar_importuri_n_randuri_ck CHECK (n_randuri BETWEEN 1 AND 5000),
  rezultat jsonb CONSTRAINT izo_dosar_importuri_rezultat_ck CHECK (rezultat IS NULL OR jsonb_typeof(rezultat) = 'object'),
  stare text NOT NULL DEFAULT 'aplicat' CONSTRAINT izo_dosar_importuri_stare_ck CHECK (stare IN ('aplicat')),
  creat_de uuid NOT NULL,
  creat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT izo_dosar_importuri_cheie_uq UNIQUE (proiect_id, import_id)
);
-- sursa = fișierul (sha256) + foaia: aceeași foaie a aceluiași fișier nu se aplică de două ori pe proiect; altă foaie a aceluiași registru = altă sursă
CREATE UNIQUE INDEX izo_dosar_importuri_sursa_uq ON public.izo_dosar_importuri (proiect_id, fisier_sha256, foaie) WHERE stare = 'aplicat';
CREATE INDEX izo_dosar_importuri_tronson_ix ON public.izo_dosar_importuri (tronson_id, creat_la DESC);

-- izo_suduri: proveniența retrospectivă (coloane NULL pe teren — vezi antetul)
ALTER TABLE public.izo_suduri
  ADD COLUMN sursa text CONSTRAINT izo_suduri_sursa_ck CHECK (sursa IS NULL OR sursa = 'dosar'),
  ADD COLUMN dosar_import_id bigint CONSTRAINT izo_suduri_dosar_import_fk REFERENCES public.izo_dosar_importuri(id);
ALTER TABLE public.izo_suduri ALTER COLUMN declaratie_id DROP NOT NULL;
ALTER TABLE public.izo_suduri ALTER COLUMN data_sudura DROP NOT NULL;
-- toate ramurile fără UNKNOWN (fn_izo_sudura_sursa dă mereu text nenul)
ALTER TABLE public.izo_suduri ADD CONSTRAINT izo_suduri_dosar_ck CHECK (
  (public.fn_izo_sudura_sursa(sursa) = 'dosar') = (dosar_import_id IS NOT NULL)
  AND (public.fn_izo_sudura_sursa(sursa) = 'dosar' OR (declaratie_id IS NOT NULL AND data_sudura IS NOT NULL))
  AND (public.fn_izo_sudura_sursa(sursa) = 'teren' OR declaratie_id IS NULL));
CREATE INDEX izo_suduri_dosar_import_ix ON public.izo_suduri (dosar_import_id) WHERE dosar_import_id IS NOT NULL;

CREATE TABLE public.izo_dosar_suduri (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sudura_id bigint NOT NULL REFERENCES public.izo_suduri(id),
  import_id bigint NOT NULL REFERENCES public.izo_dosar_importuri(id),
  rand integer NOT NULL CONSTRAINT izo_dosar_suduri_rand_ck CHECK (rand BETWEEN 1 AND 1000000),
  indicativ_brut text NOT NULL CONSTRAINT izo_dosar_suduri_indicativ_ck CHECK (btrim(indicativ_brut) <> '' AND length(indicativ_brut) <= 80),
  refacuta boolean NOT NULL DEFAULT false,
  -- numărul remedierii (spec v1.3 D1): 0 = originală, 1 = „R”, 2..9 = „R2”..„R9”; refacuta e derivatul lui (CHECK mai jos, ca sud_buletin_randuri 20270120a)
  remediere smallint NOT NULL DEFAULT 0,
  serie_teava text CONSTRAINT izo_dosar_suduri_serie_ck CHECK (serie_teava IS NULL OR (btrim(serie_teava) <> '' AND length(serie_teava) <= 60)),
  sarja text CONSTRAINT izo_dosar_suduri_sarja_ck CHECK (sarja IS NULL OR length(sarja) <= 60),
  lungime_m numeric(8,2) CONSTRAINT izo_dosar_suduri_lungime_ck CHECK (lungime_m IS NULL OR lungime_m BETWEEN 0 AND 100),
  poanson text CONSTRAINT izo_dosar_suduri_poanson_ck CHECK (poanson IS NULL OR length(poanson) <= 200),
  -- (fără km: poziția sudurii e executie_tevi.poz_km_m a țevii legate; km-ul din fișier se compară în plan și nu se stochează — r2)
  legatura text NOT NULL CONSTRAINT izo_dosar_suduri_legatura_ck CHECK (legatura IN ('teava', 'bucata', 'nerezolvata', 'ambigua', 'fara_serie')),
  -- referințe LA MOMENTUL importului, fără FK: un rând din executie_tevi se poate șterge / reimporta din editorul pachetului, iar o FK ar
  -- bloca acel flux; legătura se recalculează la următorul import (diff 'legatura'), iar cititorii verifică existența (L09: FK ≠ drept)
  teava_id bigint,
  bucata_id bigint,
  cod_pachet text CONSTRAINT izo_dosar_suduri_cod_pachet_ck CHECK (cod_pachet IS NULL OR length(cod_pachet) <= 80),
  actualizat_la timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT izo_dosar_suduri_sudura_uq UNIQUE (sudura_id),
  CONSTRAINT izo_dosar_suduri_remediere_ck CHECK (remediere >= 0 AND remediere <= 9 AND refacuta = (remediere > 0)),
  CONSTRAINT izo_dosar_suduri_coerenta_ck CHECK (
    (legatura = 'teava') = (teava_id IS NOT NULL)
    AND (legatura <> 'bucata' OR bucata_id IS NOT NULL)
    AND (legatura NOT IN ('nerezolvata', 'ambigua', 'fara_serie') OR (teava_id IS NULL AND bucata_id IS NULL))
    AND (legatura <> 'fara_serie' OR serie_teava IS NULL)
    AND (legatura = 'fara_serie' OR serie_teava IS NOT NULL))
);
CREATE INDEX izo_dosar_suduri_import_ix ON public.izo_dosar_suduri (import_id);
CREATE INDEX izo_dosar_suduri_teava_ix ON public.izo_dosar_suduri (teava_id) WHERE teava_id IS NOT NULL;

CREATE TABLE public.izo_dosar_istoric (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  import_id bigint NOT NULL REFERENCES public.izo_dosar_importuri(id),
  sudura_id bigint NOT NULL REFERENCES public.izo_suduri(id),
  operatie text NOT NULL CONSTRAINT izo_dosar_istoric_operatie_ck CHECK (operatie IN ('adaugata', 'modificata', 'disparuta')),
  inainte jsonb CONSTRAINT izo_dosar_istoric_inainte_ck CHECK (inainte IS NULL OR jsonb_typeof(inainte) = 'object'),
  dupa jsonb NOT NULL CONSTRAINT izo_dosar_istoric_dupa_ck CHECK (jsonb_typeof(dupa) = 'object'),
  motiv text NOT NULL CONSTRAINT izo_dosar_istoric_motiv_ck CHECK (length(btrim(motiv)) BETWEEN 3 AND 500),
  creat_la timestamptz NOT NULL DEFAULT now(),
  -- imaginile sunt COMPLETE: {sudura: rândul izo_suduri, dosar: rândul izo_dosar_suduri} înainte (lipsă doar la adăugare) și după
  -- (coalesce: o cheie lipsă dă jsonb_typeof NULL, iar un CHECK cu UNKNOWN ar trece — L18)
  CONSTRAINT izo_dosar_istoric_imagine_ck CHECK ((operatie = 'adaugata') = (inainte IS NULL)
    AND (inainte IS NULL OR (coalesce(jsonb_typeof(inainte->'sudura'), 'lipsa') = 'object' AND coalesce(jsonb_typeof(inainte->'dosar'), 'lipsa') = 'object'))
    AND coalesce(jsonb_typeof(dupa->'sudura'), 'lipsa') = 'object' AND coalesce(jsonb_typeof(dupa->'dosar'), 'lipsa') = 'object')
);
CREATE INDEX izo_dosar_istoric_sudura_ix ON public.izo_dosar_istoric (sudura_id, id);

-- ─────────── gărzile (owner postgres, INVOKER; fără EXECUTE pentru clienți) ───────────
-- jurnalul și importurile nu se șterg / nu se trunchiază; istoricul nu se modifică
CREATE FUNCTION public.fn_izo_dosar_imuabil() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
BEGIN
  RAISE EXCEPTION 'izo_dosar: % pe % este interzis (istoricul importurilor e imuabil)', TG_OP, TG_TABLE_NAME USING ERRCODE = '42501';
END $f$;
-- garda provenienței pe izo_suduri (după a0_izo_suduri_proiectie, care verifică imaginea exactă pusă de scriitor):
--   INSERT 'dosar' doar ca izo_montaj_writer (fn_izo_dosar_aplica); INSERT de teren doar ca izo_teren_editor, fără coloanele dosar;
--   sursa nu se schimbă; un rând 'dosar' se modifică doar ca izo_montaj_writer. Fixturile administrative (postgres direct) trec, ca la E4b.
CREATE FUNCTION public.fn_izo_dosar_garda() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $f$
BEGIN
  IF current_user = 'postgres' AND session_user = 'postgres' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF public.fn_izo_sudura_sursa(NEW.sursa) = 'dosar' THEN
      IF current_user <> 'izo_montaj_writer' THEN RAISE EXCEPTION 'izo_dosar: sudura din dosar se scrie doar prin importul din dosar' USING ERRCODE = '42501'; END IF;
    ELSE
      IF current_user <> 'izo_teren_editor' OR NEW.dosar_import_id IS NOT NULL THEN
        RAISE EXCEPTION 'izo_dosar: sudura de teren se scrie doar prin fluxul de teren, fara coloanele dosar' USING ERRCODE = '42501';
      END IF;
    END IF;
  ELSE
    IF public.fn_izo_sudura_sursa(NEW.sursa) IS DISTINCT FROM public.fn_izo_sudura_sursa(OLD.sursa) THEN
      RAISE EXCEPTION 'izo_dosar: sursa unei suduri nu se schimba' USING ERRCODE = '42501';
    END IF;
    IF public.fn_izo_sudura_sursa(OLD.sursa) = 'dosar' AND current_user <> 'izo_montaj_writer' THEN
      RAISE EXCEPTION 'izo_dosar: sudura din dosar se modifica doar prin importul din dosar' USING ERRCODE = '42501';
    END IF;
    IF public.fn_izo_sudura_sursa(OLD.sursa) = 'teren' AND NEW.dosar_import_id IS NOT NULL THEN
      RAISE EXCEPTION 'izo_dosar: coloanele dosar nu se pun pe o sudura de teren' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $f$;
CREATE TRIGGER a1_izo_suduri_dosar BEFORE INSERT OR UPDATE ON public.izo_suduri FOR EACH ROW EXECUTE FUNCTION public.fn_izo_dosar_garda();
ALTER TABLE public.izo_suduri ENABLE ALWAYS TRIGGER a1_izo_suduri_dosar;
CREATE TRIGGER a0_izo_dosar_imuabil BEFORE DELETE ON public.izo_dosar_importuri FOR EACH ROW EXECUTE FUNCTION public.fn_izo_dosar_imuabil();
CREATE TRIGGER a0_izo_dosar_truncate BEFORE TRUNCATE ON public.izo_dosar_importuri FOR EACH STATEMENT EXECUTE FUNCTION public.fn_izo_dosar_imuabil();
CREATE TRIGGER a0_izo_dosar_imuabil BEFORE DELETE ON public.izo_dosar_suduri FOR EACH ROW EXECUTE FUNCTION public.fn_izo_dosar_imuabil();
CREATE TRIGGER a0_izo_dosar_truncate BEFORE TRUNCATE ON public.izo_dosar_suduri FOR EACH STATEMENT EXECUTE FUNCTION public.fn_izo_dosar_imuabil();
CREATE TRIGGER a0_izo_dosar_imuabil BEFORE UPDATE OR DELETE ON public.izo_dosar_istoric FOR EACH ROW EXECUTE FUNCTION public.fn_izo_dosar_imuabil();
CREATE TRIGGER a0_izo_dosar_truncate BEFORE TRUNCATE ON public.izo_dosar_istoric FOR EACH STATEMENT EXECUTE FUNCTION public.fn_izo_dosar_imuabil();
ALTER TABLE public.izo_dosar_importuri ENABLE ALWAYS TRIGGER a0_izo_dosar_imuabil;
ALTER TABLE public.izo_dosar_importuri ENABLE ALWAYS TRIGGER a0_izo_dosar_truncate;
ALTER TABLE public.izo_dosar_suduri ENABLE ALWAYS TRIGGER a0_izo_dosar_imuabil;
ALTER TABLE public.izo_dosar_suduri ENABLE ALWAYS TRIGGER a0_izo_dosar_truncate;
ALTER TABLE public.izo_dosar_istoric ENABLE ALWAYS TRIGGER a0_izo_dosar_imuabil;
ALTER TABLE public.izo_dosar_istoric ENABLE ALWAYS TRIGGER a0_izo_dosar_truncate;

-- ─────────── previzualizarea (DEFINER owner postgres; citește ca proprietar, nu scrie nimic) ───────────
-- p_payload: {format, fisier, foaie, fisier_sha256, tronson_text, randuri: [{rand, indicativ, serie, sarja, lungime_m, poanson, km_m, data_sudura}]}
-- Întoarce: {aplicabil, tronson_nr, blocante: [{cod, detaliu}], avertismente: [{cod, detaliu, rand}], numar: {...}, randuri: [...], disparute: [...]}.
-- Valorile sunt DATE din Excel: tip, lungime, plafon (5000 rânduri), fără coerciție tăcută; peste limită = refuz (22023), nu tăiere.
-- km_m (din schemă / POZ. KM) rămâne doar în plan: se compară cu executie_tevi.poz_km_m al țevii legate (±c_km_toleranta_m) → 'km_diferit_pachet'.
CREATE FUNCTION public.fn_izo_dosar_plan(p_proiect bigint, p_tronson bigint, p_payload jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  -- toleranța km schemă ↔ pachet (metri): poz_km_m e întreg, documentele au centimetri; 1,00 m = ok, 1,01 m = avertisment
  c_km_toleranta_m CONSTANT numeric := 1.00;
  v_tnr integer; v_tcod text; v_ttext integer; v_bloc jsonb := '[]'; v_avert jsonb := '[]'; v_rand jsonb := '[]';
  r jsonb; v_i integer := 0; v_n jsonb; v_cheie text; v_nr integer; v_suf text; v_ref boolean; v_rem integer; v_rac integer := 0;
  v_serie text; v_canon text; v_teava bigint; v_tn integer; v_tcod_pachet text; v_poz_km integer; v_bucata bigint; v_bn integer; v_leg text;
  v_km numeric; v_lung numeric; v_data date; v_poanson text; v_sarja text; v_cod_pachet text;
  v_existent record; v_op text; v_schimbari text[]; v_dup text;
  v_chei text[] := '{}'; v_disp jsonb := '[]'; v_ad integer := 0; v_mod integer := 0; v_nes integer := 0; v_ner integer := 0;
  v_rez jsonb; v_stare jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'izo_dosar: neautentificat' USING ERRCODE = '42501'; END IF;
  SELECT t.cod INTO v_tcod FROM public.executie_tronsoane t WHERE t.id = p_tronson AND t.proiect_id = p_proiect;
  IF v_tcod IS NULL THEN RAISE EXCEPTION 'izo_dosar: tronsonul nu e al proiectului sau nu exista' USING ERRCODE = '22023'; END IF;
  IF public.fn_sud_drept(p_proiect, 'scriere') IS NOT TRUE THEN RAISE EXCEPTION 'izo_dosar: doar managerul de proiect importa suduri din dosar' USING ERRCODE = '42501'; END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' OR octet_length(p_payload::text) > 4000000
     OR jsonb_typeof(p_payload->'format') IS DISTINCT FROM 'string' OR p_payload->>'format' NOT IN ('centralizator_intern', 'centralizator_dwg')
     OR jsonb_typeof(p_payload->'fisier') IS DISTINCT FROM 'string' OR btrim(p_payload->>'fisier') = '' OR length(p_payload->>'fisier') > 300
     OR jsonb_typeof(p_payload->'foaie') IS DISTINCT FROM 'string' OR btrim(p_payload->>'foaie') = '' OR length(p_payload->>'foaie') > 200
     OR jsonb_typeof(p_payload->'fisier_sha256') IS DISTINCT FROM 'string' OR (p_payload->>'fisier_sha256') !~ '^[0-9a-f]{64}$'
     OR coalesce(jsonb_typeof(p_payload->'tronson_text'), 'null') NOT IN ('string', 'null') OR length(p_payload->>'tronson_text') > 40
     OR jsonb_typeof(p_payload->'randuri') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload->'randuri') NOT BETWEEN 1 AND 5000 THEN
    RAISE EXCEPTION 'izo_dosar: payload invalid (format, fisier, foaie, fisier_sha256 hex, tronson_text, randuri 1..5000)' USING ERRCODE = '22023';
  END IF;
  v_tnr := public.fn_sud_tronson_nr(v_tcod);
  IF v_tnr IS NULL THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'tronson_fara_numar', 'detaliu', 'codul tronsonului din ERP nu are numar: ' || v_tcod);
  END IF;
  -- validarea 1 (spec §5): tronsonul scris în fișier = tronsonul ales (prinde foaia copiată de la alt tronson)
  v_ttext := public.fn_sud_tronson_nr(p_payload->>'tronson_text');
  IF v_ttext IS NULL THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'tronson_fisier_lipsa', 'detaliu', 'fisierul nu spune carui tronson ii apartine');
  ELSIF v_tnr IS NOT NULL AND v_ttext <> v_tnr THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'tronson_fisier_diferit', 'detaliu', format('fisierul este al tronsonului %s, ales %s', v_ttext, v_tnr));
  END IF;
  FOR r IN SELECT x FROM jsonb_array_elements(p_payload->'randuri') x LOOP
    v_i := v_i + 1;
    -- rand: întreg 1..1000000 (același interval ca CHECK-ul izo_dosar_suduri_rand_ck; refuz aici, nu la scriere)
    IF jsonb_typeof(r) <> 'object' OR jsonb_typeof(r->'rand') IS DISTINCT FROM 'number' OR (r->>'rand') !~ '^([1-9][0-9]{0,5}|1000000)$'
       OR jsonb_typeof(r->'indicativ') IS DISTINCT FROM 'string' OR btrim(r->>'indicativ') = '' OR length(r->>'indicativ') > 80
       OR coalesce(jsonb_typeof(r->'serie'), 'null') NOT IN ('string', 'null') OR length(r->>'serie') > 60
       OR coalesce(jsonb_typeof(r->'sarja'), 'null') NOT IN ('string', 'null') OR length(r->>'sarja') > 60
       OR coalesce(jsonb_typeof(r->'lungime_m'), 'null') NOT IN ('number', 'null')
       OR coalesce(jsonb_typeof(r->'poanson'), 'null') NOT IN ('string', 'null') OR length(r->>'poanson') > 200
       OR coalesce(jsonb_typeof(r->'km_m'), 'null') NOT IN ('number', 'null')
       OR coalesce(jsonb_typeof(r->'data_sudura'), 'null') NOT IN ('string', 'null')
       OR (jsonb_typeof(r->'data_sudura') = 'string' AND (r->>'data_sudura') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') THEN
      RAISE EXCEPTION 'izo_dosar: randul % are campuri de alt tip sau prea lungi (rand intreg 1..1000000, indicativ text <= 80, serie / sarja <= 60, lungime_m / km_m numere, poanson <= 200, data AAAA-LL-ZZ)', v_i
        USING ERRCODE = '22023';
    END IF;
    v_km := (r->>'km_m')::numeric; v_lung := (r->>'lungime_m')::numeric;
    IF v_km IS NOT NULL AND (v_km < 0 OR v_km > 10000000 OR v_km <> round(v_km, 2)) THEN
      RAISE EXCEPTION 'izo_dosar: randul %: km_m nereprezentabil (0..10000000, cel mult 2 zecimale)', v_i USING ERRCODE = '22023';
    END IF;
    IF v_lung IS NOT NULL AND (v_lung < 0 OR v_lung > 100 OR v_lung <> round(v_lung, 2)) THEN
      RAISE EXCEPTION 'izo_dosar: randul %: lungime_m nereprezentabila (0..100 m, cel mult 2 zecimale)', v_i USING ERRCODE = '22023';
    END IF;
    v_data := (r->>'data_sudura')::date;
    -- „azi” în fusul șantierului (Europe/Bucharest), nu al serverului (UTC): o sudură datată azi după ora 02:00 nu e „în viitor”
    IF v_data IS NOT NULL AND (v_data > (now() AT TIME ZONE 'Europe/Bucharest')::date + 1 OR v_data < date '2000-01-01') THEN
      RAISE EXCEPTION 'izo_dosar: randul %: data sudurii in afara perioadei', v_i USING ERRCODE = '22023';
    END IF;
    v_n := public.fn_sud_cod_normalizeaza(r->>'indicativ', v_tnr);
    IF v_n->>'stare' <> 'ok' THEN
      IF v_n->>'motiv' = 'alt_tronson' THEN
        -- racordul dintre tronsoane aparține tronsonului următor (spec §5.7): se raportează și se sare; mai mult de 2 = foaia altui tronson
        v_rac := v_rac + 1;
        v_avert := v_avert || jsonb_build_object('cod', 'racord_alt_tronson', 'rand', (r->>'rand')::integer, 'detaliu', r->>'indicativ');
        CONTINUE;
      END IF;
      v_bloc := v_bloc || jsonb_build_object('cod', 'indicativ_necitit', 'rand', (r->>'rand')::integer, 'detaliu', r->>'indicativ' || ' (' || coalesce(v_n->>'motiv', '?') || ')');
      CONTINUE;
    END IF;
    v_nr := (v_n->>'nr')::integer; v_suf := coalesce(v_n->>'sufix', ''); v_ref := coalesce((v_n->>'refacuta')::boolean, false); v_cheie := v_n->>'cheie';
    -- remedierea numerotată (spec v1.3 D1): numărul vine DOAR din normalizator (cheia 'remediere', din 20270120a). Cu normalizatorul vechi (fără cheie)
    -- un sufix terminat în „R<cifră>” ar fi o identitate fantomă („T9S438R2” ≠ T9S438) → blocant vizibil, nu sudură nouă (ca S2 în #1237)
    IF NOT (v_n ? 'remediere') AND v_suf ~ 'R[0-9]$' THEN
      v_bloc := v_bloc || jsonb_build_object('cod', 'remediere_numerotata', 'rand', (r->>'rand')::integer,
        'detaliu', r->>'indicativ' || ': remediere numerotata (R2, R3...); serverul nu cunoaste inca regula „a n-a remediere a aceleiasi suduri” si ar inregistra codul ca alta sudura; se importa dupa migrarea normalizatorului (20270120a)');
      CONTINUE;
    END IF;
    v_rem := CASE WHEN v_n ? 'remediere' THEN (v_n->>'remediere')::integer ELSE CASE WHEN v_ref THEN 1 ELSE 0 END END;
    IF v_cheie = ANY (v_chei) THEN
      v_bloc := v_bloc || jsonb_build_object('cod', 'indicativ_dublat', 'rand', (r->>'rand')::integer, 'detaliu', v_cheie);
      CONTINUE;
    END IF;
    v_chei := v_chei || v_cheie;
    -- identitatea e deja ocupată de o sudură de TEREN activă = conflict (dosarul nu suprascrie terenul)
    IF EXISTS (SELECT 1 FROM public.izo_suduri s WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson AND s.nr = v_nr AND s.sufix = v_suf
                 AND s.stare <> 'anulata' AND public.fn_izo_sudura_sursa(s.sursa) = 'teren') THEN
      v_bloc := v_bloc || jsonb_build_object('cod', 'exista_din_teren', 'rand', (r->>'rand')::integer, 'detaliu', v_cheie);
      CONTINUE;
    END IF;
    -- reconcilierea cu executie_tevi (serie în pachetele proiectului; același tronson are prioritate) și cu magazie_bucati (rădăcini active)
    v_serie := nullif(btrim(coalesce(r->>'serie', '')), ''); v_sarja := nullif(btrim(coalesce(r->>'sarja', '')), '');
    v_poanson := nullif(btrim(coalesce(r->>'poanson', '')), '');
    v_teava := NULL; v_bucata := NULL; v_tcod_pachet := NULL; v_cod_pachet := NULL; v_poz_km := NULL;
    IF v_serie IS NULL THEN
      v_leg := 'fara_serie';
    ELSE
      v_canon := upper(regexp_replace(v_serie, '[[:space:]._/-]', '', 'g'));
      SELECT count(*), min(t.id), min(t.sudura_cod), min(t.poz_km_m) INTO v_tn, v_teava, v_tcod_pachet, v_poz_km
        FROM public.executie_tevi t JOIN public.executie_pachete_lansare k ON k.id = t.pachet_id
       WHERE k.proiect_id = p_proiect AND t.serie_unica IS NOT NULL AND upper(regexp_replace(t.serie_unica, '[[:space:]._/-]', '', 'g')) = v_canon
         AND (k.tronson_id = p_tronson OR NOT EXISTS (SELECT 1 FROM public.executie_tevi t2 JOIN public.executie_pachete_lansare k2 ON k2.id = t2.pachet_id
                                                        WHERE k2.proiect_id = p_proiect AND k2.tronson_id = p_tronson AND t2.serie_unica IS NOT NULL
                                                          AND upper(regexp_replace(t2.serie_unica, '[[:space:]._/-]', '', 'g')) = v_canon));
      SELECT count(*), min(b.id) INTO v_bn, v_bucata FROM public.magazie_bucati b
       WHERE b.proiect_id = p_proiect AND b.serie_canon = v_canon AND b.tip_cod IN ('teava', 'curba') AND b.parinte_id IS NULL AND b.stare <> 'anulata';
      IF v_tn = 1 THEN
        v_leg := 'teava';
        IF v_bn <> 1 THEN v_bucata := NULL; END IF;
        v_cod_pachet := v_tcod_pachet;
        -- validarea 7: codul sudurii din pachetul de lansare ≠ indicativul din schemă = raport (schema la zi câștigă, D12)
        IF v_tcod_pachet IS NOT NULL AND coalesce(public.fn_sud_cod_normalizeaza(v_tcod_pachet, v_tnr)->>'cheie', '') IS DISTINCT FROM v_cheie THEN
          v_avert := v_avert || jsonb_build_object('cod', 'cod_diferit_pachet', 'rand', (r->>'rand')::integer, 'detaliu', v_cheie || ' / pachet: ' || v_tcod_pachet);
        END IF;
        -- un singur km pe sudură (poz_km_m al țevii): km-ul din schemă se compară cu toleranța c_km_toleranta_m, nu se stochează; fără poz_km_m = fără comparație
        IF v_km IS NOT NULL AND v_poz_km IS NOT NULL AND abs(v_km - v_poz_km) > c_km_toleranta_m THEN
          v_avert := v_avert || jsonb_build_object('cod', 'km_diferit_pachet', 'rand', (r->>'rand')::integer,
            'detaliu', format('%s: km schema %s m / pachet %s m (toleranta %s m)', v_cheie, v_km, v_poz_km, c_km_toleranta_m));
        END IF;
      ELSIF v_tn > 1 THEN
        v_leg := 'ambigua'; v_teava := NULL; v_bucata := NULL; v_poz_km := NULL;
        v_avert := v_avert || jsonb_build_object('cod', 'serie_ambigua_pachete', 'rand', (r->>'rand')::integer, 'detaliu', v_serie);
      ELSIF v_bn = 1 THEN
        v_leg := 'bucata'; v_teava := NULL;
      ELSE
        v_leg := 'nerezolvata'; v_teava := NULL; v_bucata := NULL;
        IF v_bn > 1 THEN v_avert := v_avert || jsonb_build_object('cod', 'serie_ambigua_stoc', 'rand', (r->>'rand')::integer, 'detaliu', v_serie); END IF;
      END IF;
    END IF;
    IF v_leg IN ('nerezolvata', 'ambigua', 'fara_serie') THEN v_ner := v_ner + 1; END IF;
    -- diff față de sudura dosar existentă (același tronson, aceeași identitate)
    SELECT s.id, s.poanson, s.data_sudura, d.serie_teava, d.sarja, d.lungime_m, d.refacuta, d.remediere, d.legatura, d.teava_id, d.bucata_id, d.cod_pachet
      INTO v_existent
      FROM public.izo_suduri s LEFT JOIN public.izo_dosar_suduri d ON d.sudura_id = s.id
     WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson AND s.nr = v_nr AND s.sufix = v_suf AND s.stare <> 'anulata'
       AND public.fn_izo_sudura_sursa(s.sursa) = 'dosar';
    IF v_existent.id IS NULL THEN
      v_op := 'adaugata'; v_ad := v_ad + 1; v_schimbari := '{}';
    ELSE
      v_schimbari := ARRAY(SELECT c FROM unnest(ARRAY[
        CASE WHEN v_existent.poanson IS DISTINCT FROM v_poanson THEN 'poanson' END,
        -- (km-ul din schemă nu e stocat, deci nu intră în diff: diferența față de pachet e avertisment la fiecare previzualizare)
        CASE WHEN v_existent.data_sudura IS DISTINCT FROM v_data THEN 'data_sudura' END,
        CASE WHEN v_existent.serie_teava IS DISTINCT FROM v_serie THEN 'serie' END,
        CASE WHEN v_existent.sarja IS DISTINCT FROM v_sarja THEN 'sarja' END,
        CASE WHEN v_existent.lungime_m IS DISTINCT FROM v_lung THEN 'lungime_m' END,
        CASE WHEN v_existent.refacuta IS DISTINCT FROM v_ref THEN 'refacuta' END,
        -- numărul remedierii (R → R2 pe aceeași sudură = execuție nouă, cu numărul schimbat; refacuta rămâne true)
        CASE WHEN v_existent.remediere IS DISTINCT FROM v_rem THEN 'remediere' END,
        CASE WHEN v_existent.legatura IS DISTINCT FROM v_leg OR v_existent.teava_id IS DISTINCT FROM v_teava OR v_existent.bucata_id IS DISTINCT FROM v_bucata THEN 'legatura' END,
        -- reconcilierea persistată = cea afișată: și codul sudurii din pachet (executie_tevi.sudura_cod corectat între importuri) intră în diff (Jakarinos r2)
        CASE WHEN v_existent.cod_pachet IS DISTINCT FROM v_cod_pachet THEN 'cod_pachet' END]) c WHERE c IS NOT NULL);
      IF cardinality(v_schimbari) = 0 THEN v_op := 'neschimbata'; v_nes := v_nes + 1; ELSE v_op := 'modificata'; v_mod := v_mod + 1; END IF;
    END IF;
    v_rand := v_rand || jsonb_build_object('rand', (r->>'rand')::integer, 'indicativ', r->>'indicativ', 'cheie', v_cheie, 'nr', v_nr, 'sufix', v_suf,
      'refacuta', v_ref, 'remediere', v_rem, 'serie', v_serie, 'sarja', v_sarja, 'lungime_m', v_lung, 'poanson', v_poanson, 'km_m', v_km, 'poz_km_m', v_poz_km, 'data_sudura', v_data,
      'legatura', v_leg, 'teava_id', v_teava, 'bucata_id', v_bucata, 'cod_pachet', v_cod_pachet, 'operatie', v_op, 'sudura_id', v_existent.id,
      'schimbari', to_jsonb(v_schimbari));
  END LOOP;
  IF v_rac > 2 THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'foaie_alt_tronson', 'detaliu', format('%s indicative ale altui tronson (cel mult 2 racorduri)', v_rac));
  END IF;
  IF jsonb_array_length(v_rand) = 0 AND jsonb_array_length(v_bloc) = 0 THEN
    v_bloc := v_bloc || jsonb_build_object('cod', 'fara_randuri', 'detaliu', 'niciun indicativ al tronsonului');
  END IF;
  -- dispărute: sudurile dosar active ale tronsonului care nu mai sunt în sursa nouă
  SELECT coalesce(jsonb_agg(jsonb_build_object('sudura_id', s.id, 'cheie', 'T' || v_tnr || 'S' || s.nr || s.sufix, 'nr', s.nr, 'sufix', s.sufix) ORDER BY s.nr, s.sufix), '[]')
    INTO v_disp
    FROM public.izo_suduri s
   WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson AND s.stare <> 'anulata' AND public.fn_izo_sudura_sursa(s.sursa) = 'dosar'
     AND NOT (('T' || v_tnr || 'S' || s.nr || s.sufix) = ANY (v_chei));
  v_rez := jsonb_build_object(
    'aplicabil', jsonb_array_length(v_bloc) = 0, 'tronson_nr', v_tnr, 'blocante', v_bloc, 'avertismente', v_avert,
    'numar', jsonb_build_object('total', jsonb_array_length(v_rand), 'adaugate', v_ad, 'modificate', v_mod, 'neschimbate', v_nes,
                                'disparute', jsonb_array_length(v_disp), 'nerezolvate', v_ner, 'racorduri', v_rac, 'blocante', jsonb_array_length(v_bloc)),
    'randuri', v_rand, 'disparute', v_disp);
  -- amprenta stării previzualizate: planul + (id, server_ver) ale TUTUROR sudurilor tronsonului (teren și dosar, anulate inclusiv; orice scriere
  -- E4b / import schimbă server_ver). fn_izo_dosar_aplica o recalculează sub lock și o compară cu cea confirmată de utilizator (40001 la diferență).
  SELECT coalesce(jsonb_agg(jsonb_build_array(s.id, s.server_ver) ORDER BY s.id), '[]'::jsonb) INTO v_stare
    FROM public.izo_suduri s WHERE s.proiect_id = p_proiect AND s.tronson_id = p_tronson;
  RETURN v_rez || jsonb_build_object('amprenta', encode(sha256(convert_to(v_rez::text || '|' || v_stare::text, 'UTF8')), 'hex'));
END $f$;

-- lock-urile aplicării (owner postgres, chemată DOAR de fn_izo_dosar_aplica): proiect FOR SHARE → tronson FOR UPDATE → sudurile tronsonului FOR UPDATE
CREATE FUNCTION public.fn_izo_dosar_blocheaza(p_proiect bigint, p_tronson bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  PERFORM 1 FROM public.executie_proiecte WHERE id = p_proiect FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'izo_dosar: proiect inexistent' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.executie_tronsoane WHERE id = p_tronson AND proiect_id = p_proiect FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'izo_dosar: tronsonul nu e al proiectului sau nu exista' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.izo_suduri WHERE tronson_id = p_tronson ORDER BY id FOR UPDATE;
END $f$;

-- ─────────── aplicarea (DEFINER; proprietarul devine izo_montaj_writer mai jos) ───────────
-- Totul-sau-nimic (o tranzacție). p_amprenta = amprenta planului previzualizat și confirmat (fn_izo_dosar_plan → 'amprenta').
-- Ordinea: lock-uri → planul recalculat sub lock → IDENTITATEA cererii pe (proiect, import_id): tronson + sha256(payload) + motiv + amprenta identice =
-- rezultatul anterior (duplicat = true), altfel 23505 → amprenta recalculată ≠ cea confirmată = 40001 (starea s-a schimbat: previzualizare nouă) →
-- blocante = 22023 → aceeași sursă (fisier_sha256 + foaie) aplicată deja pe proiect = 23505 → scrieri. Nimic scris la vreun refuz.
-- Fiecare scriere pe izo_suduri trece prin marcajul E4b (fn_izo_suduri_marcheaza: imaginea exactă înainte / după), ca RPC-urile de teren.
-- Istoricul primește imaginile COMPLETE {sudura, dosar} înainte / după (rândurile citite înapoi din tabele, nu planul).
CREATE FUNCTION public.fn_izo_dosar_aplica(p_proiect bigint, p_tronson bigint, p_import_id text, p_payload jsonb, p_motiv text, p_amprenta text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE
  v_plan jsonb; v_sha text; v_imp bigint; v_exist record; r jsonb; v_s public.izo_suduri; v_n public.izo_suduri; v_id bigint;
  v_d public.izo_dosar_suduri; v_d2 public.izo_dosar_suduri;
  v_ad integer := 0; v_mod integer := 0; v_disp integer := 0; v_nes integer := 0; v_rez jsonb; v_uid uuid;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE EXCEPTION 'izo_dosar: cere READ COMMITTED' USING ERRCODE = '25001'; END IF;
  PERFORM pg_advisory_xact_lock_shared(hashtext('gazpet.livrare_migrare'));
  v_uid := public.fn_izo_uid();
  IF v_uid IS NULL THEN RAISE EXCEPTION 'izo_dosar: neautentificat' USING ERRCODE = '42501'; END IF;
  IF p_import_id IS NULL OR p_import_id !~ '^[A-Za-z0-9_.:-]{3,80}$' THEN RAISE EXCEPTION 'izo_dosar: import_id invalid' USING ERRCODE = '22023'; END IF;
  IF length(btrim(coalesce(p_motiv, ''))) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'izo_dosar: motivul importului e obligatoriu (3..500)' USING ERRCODE = '22023'; END IF;
  IF p_amprenta IS NULL OR p_amprenta !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'izo_dosar: amprenta previzualizarii lipseste (fn_izo_dosar_plan -> amprenta)' USING ERRCODE = '22023'; END IF;
  -- lock-urile ÎNAINTEA verificărilor (L01): cheia cererii (două cereri cu aceeași cheie se serializează: a doua vede importul primei) → proiect → tronson → suduri
  PERFORM pg_advisory_xact_lock(hashtext('izo_dosar_import'), hashtext(p_proiect::text || ':' || p_import_id));
  PERFORM public.fn_izo_dosar_blocheaza(p_proiect, p_tronson);
  -- planul verifică identitatea, dreptul (fn_sud_drept 'scriere'), payload-ul, reconcilierea și diff-ul, sub lock
  v_plan := public.fn_izo_dosar_plan(p_proiect, p_tronson, p_payload);
  v_sha := encode(sha256(convert_to(p_payload::text, 'UTF8')), 'hex');
  -- idempotența (L04): cheia per intenție = aceeași cerere DOAR cu toate argumentele identice (tronson, conținut, motiv, amprenta confirmată)
  SELECT i.id, i.tronson_id, i.payload_sha256, i.motiv, i.amprenta_plan, i.rezultat INTO v_exist
    FROM public.izo_dosar_importuri i WHERE i.proiect_id = p_proiect AND i.import_id = p_import_id;
  IF v_exist.id IS NOT NULL THEN
    IF v_exist.tronson_id = p_tronson AND v_exist.payload_sha256 = v_sha AND v_exist.motiv = btrim(p_motiv) AND v_exist.amprenta_plan = p_amprenta THEN
      RETURN coalesce(v_exist.rezultat, '{}'::jsonb) || jsonb_build_object('import_id', v_exist.id, 'duplicat', true);
    END IF;
    RAISE EXCEPTION 'izo_dosar: import_id % exista deja cu alt continut (tronson, fisier, motiv sau previzualizare)', p_import_id USING ERRCODE = '23505';
  END IF;
  -- confirmarea veche (L03): starea tronsonului (suduri dosar / teren, reconciliere) s-a schimbat de la previzualizare = nimic scris, previzualizare nouă
  IF v_plan->>'amprenta' IS DISTINCT FROM p_amprenta THEN
    RAISE EXCEPTION 'izo_dosar: starea tronsonului s-a schimbat de la previzualizare (alt import sau scriere de teren); previzualizeaza si confirma din nou' USING ERRCODE = '40001';
  END IF;
  IF (v_plan->>'aplicabil')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'izo_dosar: previzualizarea are % blocante; nimic scris (%)', jsonb_array_length(v_plan->'blocante'), left((v_plan->'blocante')::text, 400) USING ERRCODE = '22023';
  END IF;
  SELECT i.id INTO v_id FROM public.izo_dosar_importuri i
   WHERE i.proiect_id = p_proiect AND i.fisier_sha256 = p_payload->>'fisier_sha256' AND i.foaie = btrim(p_payload->>'foaie') AND i.stare = 'aplicat';
  IF v_id IS NOT NULL THEN RAISE EXCEPTION 'izo_dosar: sursa_deja_importata:%', v_id USING ERRCODE = '23505'; END IF;
  INSERT INTO public.izo_dosar_importuri (proiect_id, tronson_id, import_id, format, fisier, foaie, fisier_sha256, payload_sha256, amprenta_plan, motiv, n_randuri, creat_de)
  VALUES (p_proiect, p_tronson, p_import_id, p_payload->>'format', btrim(p_payload->>'fisier'), btrim(p_payload->>'foaie'), p_payload->>'fisier_sha256', v_sha,
          p_amprenta, btrim(p_motiv), jsonb_array_length(p_payload->'randuri'), v_uid)
  RETURNING id INTO v_imp;
  FOR r IN SELECT x FROM jsonb_array_elements(v_plan->'randuri') x LOOP
    IF r->>'operatie' = 'adaugata' THEN
      v_s := jsonb_populate_record(NULL::public.izo_suduri, jsonb_build_object('proiect_id', p_proiect, 'tronson_id', p_tronson,
        'nr', (r->>'nr')::integer, 'sufix', r->>'sufix', 'tip_sudura', 'linie', 'stare', 'aprobata', 'declaratie_id', NULL, 'executant', NULL,
        'poanson', r->>'poanson', 'data_sudura', (r->>'data_sudura')::date, 'tranzitie_perete', false, 'server_ver', nextval('public.izo_server_ver_seq'),
        'sursa', 'dosar', 'dosar_import_id', v_imp));
      PERFORM public.fn_izo_suduri_marcheaza('izo_suduri', NULL, to_jsonb(v_s) - 'id');
      INSERT INTO public.izo_suduri (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, declaratie_id, executant, poanson, data_sudura, tranzitie_perete,
                                     tranzitie_confirmata_de, tranzitie_confirmata_la, tranzitie_confirmata_motiv, server_ver, sursa, dosar_import_id)
      VALUES (v_s.proiect_id, v_s.tronson_id, v_s.nr, v_s.sufix, v_s.tip_sudura, v_s.stare, v_s.declaratie_id, v_s.executant, v_s.poanson, v_s.data_sudura,
              v_s.tranzitie_perete, v_s.tranzitie_confirmata_de, v_s.tranzitie_confirmata_la, v_s.tranzitie_confirmata_motiv, v_s.server_ver, v_s.sursa,
              v_s.dosar_import_id)
      RETURNING * INTO STRICT v_n;
      PERFORM public.fn_izo_suduri_marcheaza(NULL, NULL, NULL);
      INSERT INTO public.izo_dosar_suduri (sudura_id, import_id, rand, indicativ_brut, refacuta, remediere, serie_teava, sarja, lungime_m, poanson, legatura, teava_id, bucata_id, cod_pachet)
      VALUES (v_n.id, v_imp, (r->>'rand')::integer, r->>'indicativ', (r->>'refacuta')::boolean, (r->>'remediere')::smallint, r->>'serie', r->>'sarja', (r->>'lungime_m')::numeric, r->>'poanson',
              r->>'legatura', (r->>'teava_id')::bigint, (r->>'bucata_id')::bigint, r->>'cod_pachet')
      RETURNING * INTO STRICT v_d2;
      INSERT INTO public.izo_dosar_istoric (import_id, sudura_id, operatie, inainte, dupa, motiv)
      VALUES (v_imp, v_n.id, 'adaugata', NULL, jsonb_build_object('sudura', to_jsonb(v_n), 'dosar', to_jsonb(v_d2)), btrim(p_motiv));
      v_ad := v_ad + 1;
    ELSIF r->>'operatie' = 'modificata' THEN
      SELECT * INTO STRICT v_s FROM public.izo_suduri WHERE id = (r->>'sudura_id')::bigint;
      IF v_s.tronson_id <> p_tronson OR v_s.stare = 'anulata' OR public.fn_izo_sudura_sursa(v_s.sursa) <> 'dosar' THEN
        RAISE EXCEPTION 'izo_dosar: sudura % s-a schimbat intre previzualizare si aplicare', v_s.id USING ERRCODE = '40001';
      END IF;
      SELECT * INTO v_d FROM public.izo_dosar_suduri WHERE sudura_id = v_s.id;
      IF v_d.id IS NULL THEN RAISE EXCEPTION 'izo_dosar: proveniența sudurii % lipseste', v_s.id USING ERRCODE = '40001'; END IF;
      v_n := v_s; v_n.poanson := r->>'poanson'; v_n.data_sudura := (r->>'data_sudura')::date;
      v_n.dosar_import_id := v_imp; v_n.server_ver := nextval('public.izo_server_ver_seq');
      PERFORM public.fn_izo_suduri_marcheaza('izo_suduri', to_jsonb(v_s), to_jsonb(v_n));
      UPDATE public.izo_suduri SET poanson = v_n.poanson, data_sudura = v_n.data_sudura, dosar_import_id = v_n.dosar_import_id, server_ver = v_n.server_ver
       WHERE id = v_s.id RETURNING * INTO STRICT v_n;
      PERFORM public.fn_izo_suduri_marcheaza(NULL, NULL, NULL);
      UPDATE public.izo_dosar_suduri SET import_id = v_imp, rand = (r->>'rand')::integer, indicativ_brut = r->>'indicativ', refacuta = (r->>'refacuta')::boolean,
             remediere = (r->>'remediere')::smallint, serie_teava = r->>'serie', sarja = r->>'sarja', lungime_m = (r->>'lungime_m')::numeric, poanson = r->>'poanson',
             legatura = r->>'legatura', teava_id = (r->>'teava_id')::bigint, bucata_id = (r->>'bucata_id')::bigint, cod_pachet = r->>'cod_pachet', actualizat_la = now()
       WHERE id = v_d.id RETURNING * INTO STRICT v_d2;
      INSERT INTO public.izo_dosar_istoric (import_id, sudura_id, operatie, inainte, dupa, motiv)
      VALUES (v_imp, v_s.id, 'modificata', jsonb_build_object('sudura', to_jsonb(v_s), 'dosar', to_jsonb(v_d)), jsonb_build_object('sudura', to_jsonb(v_n), 'dosar', to_jsonb(v_d2)), btrim(p_motiv));
      v_mod := v_mod + 1;
    ELSE
      v_nes := v_nes + 1;
    END IF;
  END LOOP;
  FOR r IN SELECT x FROM jsonb_array_elements(v_plan->'disparute') x LOOP
    SELECT * INTO STRICT v_s FROM public.izo_suduri WHERE id = (r->>'sudura_id')::bigint;
    IF v_s.tronson_id <> p_tronson OR v_s.stare = 'anulata' OR public.fn_izo_sudura_sursa(v_s.sursa) <> 'dosar' THEN
      RAISE EXCEPTION 'izo_dosar: sudura % s-a schimbat intre previzualizare si aplicare', v_s.id USING ERRCODE = '40001';
    END IF;
    SELECT * INTO v_d FROM public.izo_dosar_suduri WHERE sudura_id = v_s.id;
    IF v_d.id IS NULL THEN RAISE EXCEPTION 'izo_dosar: proveniența sudurii % lipseste', v_s.id USING ERRCODE = '40001'; END IF;
    v_n := v_s; v_n.stare := 'anulata'; v_n.dosar_import_id := v_imp; v_n.server_ver := nextval('public.izo_server_ver_seq');
    PERFORM public.fn_izo_suduri_marcheaza('izo_suduri', to_jsonb(v_s), to_jsonb(v_n));
    UPDATE public.izo_suduri SET stare = v_n.stare, dosar_import_id = v_n.dosar_import_id, server_ver = v_n.server_ver WHERE id = v_s.id RETURNING * INTO STRICT v_n;
    PERFORM public.fn_izo_suduri_marcheaza(NULL, NULL, NULL);
    UPDATE public.izo_dosar_suduri SET import_id = v_imp, actualizat_la = now() WHERE id = v_d.id RETURNING * INTO STRICT v_d2;
    INSERT INTO public.izo_dosar_istoric (import_id, sudura_id, operatie, inainte, dupa, motiv)
    VALUES (v_imp, v_s.id, 'disparuta', jsonb_build_object('sudura', to_jsonb(v_s), 'dosar', to_jsonb(v_d)), jsonb_build_object('sudura', to_jsonb(v_n), 'dosar', to_jsonb(v_d2)), btrim(p_motiv));
    v_disp := v_disp + 1;
  END LOOP;
  v_rez := jsonb_build_object('import_id', v_imp, 'duplicat', false, 'numar', jsonb_build_object('total', jsonb_array_length(v_plan->'randuri'),
             'adaugate', v_ad, 'modificate', v_mod, 'neschimbate', v_nes, 'disparute', v_disp, 'nerezolvate', (v_plan->'numar'->>'nerezolvate')::integer,
             'racorduri', (v_plan->'numar'->>'racorduri')::integer), 'avertismente', v_plan->'avertismente');
  UPDATE public.izo_dosar_importuri SET rezultat = v_rez WHERE id = v_imp;
  RETURN v_rez;
END $f$;

-- ─────────── drepturi pe obiecte ───────────
ALTER TABLE public.izo_dosar_importuri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.izo_dosar_suduri ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.izo_dosar_istoric ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.izo_dosar_importuri, public.izo_dosar_suduri, public.izo_dosar_istoric FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.izo_dosar_importuri_id_seq, public.izo_dosar_suduri_id_seq, public.izo_dosar_istoric_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.izo_dosar_importuri, public.izo_dosar_suduri, public.izo_dosar_istoric TO authenticated;
-- citirea = ca izo_suduri (owner sau atribuire activă pe proiect)
CREATE POLICY izo_dosar_importuri_api_sel ON public.izo_dosar_importuri FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL AND public.fn_izo_citire(proiect_id));
CREATE POLICY izo_dosar_suduri_api_sel ON public.izo_dosar_suduri FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.izo_dosar_importuri i WHERE i.id = izo_dosar_suduri.import_id AND public.fn_izo_citire(i.proiect_id)));
CREATE POLICY izo_dosar_istoric_api_sel ON public.izo_dosar_istoric FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.izo_dosar_importuri i WHERE i.id = izo_dosar_istoric.import_id AND public.fn_izo_citire(i.proiect_id)));
-- scriitorul (izo_montaj_writer): tabelele noi + INSERT / UPDATE pe coloanele dosar din izo_suduri
GRANT SELECT, INSERT, UPDATE (rezultat) ON public.izo_dosar_importuri TO izo_montaj_writer;
GRANT SELECT, INSERT, UPDATE (import_id, rand, indicativ_brut, refacuta, remediere, serie_teava, sarja, lungime_m, poanson, legatura, teava_id, bucata_id, cod_pachet, actualizat_la)
  ON public.izo_dosar_suduri TO izo_montaj_writer;
GRANT SELECT, INSERT ON public.izo_dosar_istoric TO izo_montaj_writer;
-- FĂRĂ GRANT USAGE pe izo_dosar_*_id_seq (nici pentru izo_montaj_writer): identity = nextval intern, fără verificarea dreptului; poarta E4 ține lista
-- exactă a secvențelor cu USAGE pentru scriitor (vezi antetul; r8 a picat pe clonă exact aici)
CREATE POLICY izo_dosar_importuri_writer_sel ON public.izo_dosar_importuri FOR SELECT TO izo_montaj_writer USING (proiect_id IS NOT NULL);
CREATE POLICY izo_dosar_importuri_writer_ins ON public.izo_dosar_importuri FOR INSERT TO izo_montaj_writer WITH CHECK (proiect_id IS NOT NULL);
CREATE POLICY izo_dosar_importuri_writer_upd ON public.izo_dosar_importuri FOR UPDATE TO izo_montaj_writer USING (proiect_id IS NOT NULL) WITH CHECK (proiect_id IS NOT NULL);
CREATE POLICY izo_dosar_suduri_writer_sel ON public.izo_dosar_suduri FOR SELECT TO izo_montaj_writer USING (sudura_id IS NOT NULL);
CREATE POLICY izo_dosar_suduri_writer_ins ON public.izo_dosar_suduri FOR INSERT TO izo_montaj_writer WITH CHECK (sudura_id IS NOT NULL);
CREATE POLICY izo_dosar_suduri_writer_upd ON public.izo_dosar_suduri FOR UPDATE TO izo_montaj_writer USING (sudura_id IS NOT NULL) WITH CHECK (sudura_id IS NOT NULL);
CREATE POLICY izo_dosar_istoric_writer_sel ON public.izo_dosar_istoric FOR SELECT TO izo_montaj_writer USING (sudura_id IS NOT NULL);
CREATE POLICY izo_dosar_istoric_writer_ins ON public.izo_dosar_istoric FOR INSERT TO izo_montaj_writer WITH CHECK (sudura_id IS NOT NULL);
GRANT INSERT (proiect_id, tronson_id, nr, sufix, tip_sudura, stare, declaratie_id, executant, poanson, data_sudura, tranzitie_perete, tranzitie_confirmata_de,
              tranzitie_confirmata_la, tranzitie_confirmata_motiv, server_ver, sursa, dosar_import_id) ON public.izo_suduri TO izo_montaj_writer;
GRANT UPDATE (poanson, data_sudura, dosar_import_id) ON public.izo_suduri TO izo_montaj_writer;
CREATE POLICY izo_montaj_suduri_ins ON public.izo_suduri FOR INSERT TO izo_montaj_writer WITH CHECK (proiect_id IS NOT NULL AND public.fn_izo_sudura_sursa(sursa) = 'dosar');

REVOKE ALL ON FUNCTION public.fn_izo_sudura_sursa(text), public.fn_izo_dosar_imuabil(), public.fn_izo_dosar_garda(), public.fn_izo_dosar_blocheaza(bigint, bigint),
  public.fn_izo_dosar_plan(bigint, bigint, jsonb), public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_izo_sudura_sursa(text) TO authenticated, izo_montaj_writer, izo_teren_editor;
GRANT EXECUTE ON FUNCTION public.fn_izo_dosar_plan(bigint, bigint, jsonb) TO authenticated, izo_montaj_writer;
GRANT EXECUTE ON FUNCTION public.fn_izo_dosar_blocheaza(bigint, bigint) TO izo_montaj_writer;
GRANT EXECUTE ON FUNCTION public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text) TO authenticated;
-- proprietarul aplicării = izo_montaj_writer (tiparul 20261111a / 20261120a): GRANT-ul pentru authenticated e dat ÎNAINTE (la schimbarea
-- proprietarului intrările ACL ale lui postgres trec pe noul proprietar), iar CREATE pe schemă e dat doar cât durează schimbarea
GRANT CREATE ON SCHEMA public TO izo_montaj_writer;
ALTER FUNCTION public.fn_izo_dosar_aplica(bigint, bigint, text, jsonb, text, text) OWNER TO izo_montaj_writer;
REVOKE CREATE ON SCHEMA public FROM izo_montaj_writer;

COMMENT ON COLUMN public.izo_suduri.sursa IS 'Proveniența (20270117a): NULL = fluxul de teren (E4b), dosar = import retrospectiv din schema izometrică. Citire: fn_izo_sudura_sursa(sursa).';
COMMENT ON COLUMN public.izo_suduri.dosar_import_id IS 'Importul din dosar care a scris / modificat ultima dată rândul (izo_dosar_importuri); NULL pe teren. 20270117a.';
COMMENT ON TABLE public.izo_dosar_importuri IS 'CTC S1 (20270117a): importurile sudurilor din dosar, un rând pe aplicare (identitatea cererii = import_id + tronson + sha256 payload + motiv + amprenta planului; sursa = fisier_sha256 + foaie).';
COMMENT ON TABLE public.izo_dosar_suduri IS 'CTC S1 (20270117a): proveniența și reconcilierea fiecărei suduri din dosar (rândul din fișier, țeava / bucata legată sau nerezolvată; remediere = numărul remedierii, D1 v1.3).';
COMMENT ON TABLE public.izo_dosar_istoric IS 'CTC S1 (20270117a): istoricul append-only al schimbărilor aduse de importurile din dosar (adăugată / modificată / dispărută).';

-- ─────────── postcondiții ───────────
DO $post$
DECLARE v_rau text; v_n integer;
BEGIN
  -- izo_suduri: coloanele noi, NOT NULL-urile relaxate, CHECK-urile, FK-ul, indexul, trigger-ul nou (după a0), politica scriitorului
  IF (SELECT count(*) FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'izo_suduri'
        AND ((i.column_name = 'sursa' AND i.data_type = 'text' AND i.is_nullable = 'YES' AND i.column_default IS NULL)
          OR (i.column_name = 'dosar_import_id' AND i.data_type = 'bigint' AND i.is_nullable = 'YES' AND i.column_default IS NULL)
          OR (i.column_name = 'declaratie_id' AND i.is_nullable = 'YES') OR (i.column_name = 'data_sudura' AND i.is_nullable = 'YES'))) <> 4
     OR EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name IN ('izo_suduri', 'izo_dosar_suduri') AND i.column_name = 'km_m')
     OR (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.izo_suduri'::regclass AND k.convalidated
           AND k.conname IN ('izo_suduri_sursa_ck', 'izo_suduri_dosar_import_fk', 'izo_suduri_dosar_ck')) <> 3
     OR NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.izo_suduri'::regclass AND g.tgname = 'a1_izo_suduri_dosar' AND g.tgenabled = 'A'
                      AND g.tgfoid = to_regprocedure('public.fn_izo_dosar_garda()') AND g.tgtype = 23 AND g.tgqual IS NULL)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = 'public.izo_suduri'::regclass AND g.tgname = 'a0_izo_suduri_proiectie' AND g.tgenabled = 'A')
     OR (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'public.izo_suduri'::regclass AND p.polname = 'izo_montaj_suduri_ins' AND p.polcmd = 'a'
           AND p.polroles = ARRAY['izo_montaj_writer'::regrole::oid]) <> 1 THEN
    RAISE EXCEPTION '20270117a post: izo_suduri (coloane / constrangeri / trigger / politica scriitorului)';
  END IF;
  -- CHECK-ul condiționat refuză ce trebuie și acceptă formele legitime (verificat pe expresia constrângerii, fără rânduri scrise)
  IF (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = 'public.izo_suduri'::regclass AND k.conname = 'izo_suduri_dosar_ck') !~ 'fn_izo_sudura_sursa'
     OR public.fn_izo_sudura_sursa(NULL) IS DISTINCT FROM 'teren' OR public.fn_izo_sudura_sursa('dosar') IS DISTINCT FROM 'dosar' THEN
    RAISE EXCEPTION '20270117a post: fn_izo_sudura_sursa / izo_suduri_dosar_ck';
  END IF;
  -- tabelele noi: RLS activ, nefortat; drepturi EXACTE: authenticated SELECT; izo_montaj_writer ce i s-a dat; nimic pentru anon / service_role / PUBLIC
  SELECT string_agg(c.relname || ':' || coalesce(a.d, '-'), '; ') INTO v_rau
    FROM pg_class c LEFT JOIN LATERAL (
      SELECT string_agg(x.d, ',' ORDER BY x.d) d FROM (
        SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || '=' || e.privilege_type AS d
          FROM aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) e WHERE e.grantee <> c.relowner) x) a ON true
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'izo\_dosar\_%'
     AND (NOT c.relrowsecurity OR c.relforcerowsecurity OR pg_get_userbyid(c.relowner) <> 'postgres'
          OR a.d IS DISTINCT FROM CASE c.relname
               WHEN 'izo_dosar_importuri' THEN 'authenticated=SELECT,izo_montaj_writer=INSERT,izo_montaj_writer=SELECT'
               WHEN 'izo_dosar_suduri' THEN 'authenticated=SELECT,izo_montaj_writer=INSERT,izo_montaj_writer=SELECT'
               WHEN 'izo_dosar_istoric' THEN 'authenticated=SELECT,izo_montaj_writer=INSERT,izo_montaj_writer=SELECT' END);
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270117a post: drepturile tabelelor izo_dosar_: %', v_rau; END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'izo\_dosar\_%') <> 3 THEN
    RAISE EXCEPTION '20270117a post: numarul tabelelor izo_dosar_';
  END IF;
  -- numărul remedierii: coloana (smallint NOT NULL, implicit 0) și CHECK-ul EXACT (0..9, refacuta derivat), ca sud_buletin_randuri.remediere (20270120a).
  -- Definiția deparsată se compară cu PARANTEZELE păstrate (doar spațiile scoase): fără ele, „(a AND b AND refacuta) = (remediere > 0)” ar da același
  -- text ca expresia corectă și ar accepta remediere = -1 (Jakarinos r7 P2)
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'izo_dosar_suduri' AND i.column_name = 'remediere'
                   AND i.data_type = 'smallint' AND i.is_nullable = 'NO' AND i.column_default = '0')
     OR (SELECT regexp_replace(pg_get_constraintdef(k.oid), '[[:space:]]', '', 'g') FROM pg_constraint k
          WHERE k.conrelid = 'public.izo_dosar_suduri'::regclass AND k.conname = 'izo_dosar_suduri_remediere_ck' AND k.contype = 'c' AND k.convalidated)
        IS DISTINCT FROM 'CHECK(((remediere>=0)AND(remediere<=9)AND(refacuta=(remediere>0))))' THEN
    RAISE EXCEPTION '20270117a post: izo_dosar_suduri.remediere (coloana / CHECK-ul izo_dosar_suduri_remediere_ck)';
  END IF;
  -- drepturile pe coloane: UPDATE doar pe listele date (izo_dosar_importuri.rezultat; izo_dosar_suduri fără id / sudura_id); pe izo_suduri scriitorul
  -- primește UPDATE pe cele 3 coloane dosar (peste cele din 20261109b) și INSERT pe exact cele 17 coloane (toate în afară de id);
  -- clienții (anon / authenticated / service_role / PUBLIC) nu au nicio scriere pe izo_suduri
  IF (SELECT string_agg(g.column_name::text, ',' ORDER BY g.column_name::text COLLATE "C") FROM information_schema.column_privileges g
       WHERE g.table_schema = 'public' AND g.table_name = 'izo_dosar_importuri' AND g.grantee = 'izo_montaj_writer' AND g.privilege_type = 'UPDATE') IS DISTINCT FROM 'rezultat'
     OR (SELECT string_agg(g.column_name::text, ',' ORDER BY g.column_name::text COLLATE "C") FROM information_schema.column_privileges g
       WHERE g.table_schema = 'public' AND g.table_name = 'izo_dosar_suduri' AND g.grantee = 'izo_montaj_writer' AND g.privilege_type = 'UPDATE')
        IS DISTINCT FROM 'actualizat_la,bucata_id,cod_pachet,import_id,indicativ_brut,legatura,lungime_m,poanson,rand,refacuta,remediere,sarja,serie_teava,teava_id'
     OR (SELECT count(*) FROM information_schema.column_privileges g WHERE g.table_schema = 'public' AND g.table_name = 'izo_suduri'
           AND g.grantee = 'izo_montaj_writer' AND g.privilege_type = 'UPDATE' AND g.column_name IN ('poanson', 'data_sudura', 'dosar_import_id')) <> 3
     OR (SELECT count(*) FROM information_schema.column_privileges g WHERE g.table_schema = 'public' AND g.table_name = 'izo_suduri'
           AND g.grantee = 'izo_montaj_writer' AND g.privilege_type = 'INSERT') <> 17
     -- fără drept pe tot tabelul (doar pe coloane) și fără ștergere
     OR has_table_privilege('izo_montaj_writer', 'public.izo_suduri', 'INSERT') OR has_table_privilege('izo_montaj_writer', 'public.izo_suduri', 'UPDATE')
     OR has_table_privilege('izo_montaj_writer', 'public.izo_suduri', 'DELETE') OR has_table_privilege('izo_montaj_writer', 'public.izo_suduri', 'TRUNCATE')
     OR EXISTS (SELECT 1 FROM information_schema.column_privileges g WHERE g.table_schema = 'public' AND g.table_name = 'izo_suduri'
           AND g.grantee IN ('anon', 'authenticated', 'service_role', 'PUBLIC') AND g.privilege_type IN ('INSERT', 'UPDATE', 'DELETE')) THEN
    RAISE EXCEPTION '20270117a post: drepturile pe coloane ale scriitorului';
  END IF;
  -- secvențele izo_dosar_: exact 3, ale lui postgres, FĂRĂ niciun drept în afara proprietarului (nici USAGE pentru scriitor — identity nu-l cere) și
  -- regula porții E4 „ACL schema/secvente” (fn_izo_porti_e4_lipsa, 20261111a) pe ele: izo_montaj_writer NU are USAGE (nu sunt în lista exactă a porții)
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO v_rau FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S' AND c.relname LIKE 'izo\_dosar\_%'
     AND (pg_get_userbyid(c.relowner) <> 'postgres'
          OR EXISTS (SELECT 1 FROM aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) e WHERE e.grantee <> c.relowner)
          OR has_sequence_privilege('izo_montaj_writer', c.oid, 'USAGE') OR has_sequence_privilege('izo_teren_editor', c.oid, 'USAGE'));
  IF v_rau IS NOT NULL
     OR (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'S' AND c.relname LIKE 'izo\_dosar\_%') <> 3 THEN
    RAISE EXCEPTION '20270117a post: secventele izo_dosar_ (numar sau drepturi): %', coalesce(v_rau, 'numar');
  END IF;
  -- funcțiile: proprietar, DEFINER, cale, EXECUTE exact pe liste
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO v_rau FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'fn\_izo\_dosar\_%' OR p.proname = 'fn_izo_sudura_sursa')
     AND (p.proconfig IS DISTINCT FROM ARRAY['search_path=public, pg_temp']
          OR pg_get_userbyid(p.proowner) IS DISTINCT FROM CASE WHEN p.proname = 'fn_izo_dosar_aplica' THEN 'izo_montaj_writer' ELSE 'postgres' END
          OR p.prosecdef IS DISTINCT FROM (p.proname IN ('fn_izo_dosar_plan', 'fn_izo_dosar_blocheaza', 'fn_izo_dosar_aplica'))
          OR has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('service_role', p.oid, 'EXECUTE')
          OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e WHERE e.grantee = 0)
          OR has_function_privilege('authenticated', p.oid, 'EXECUTE') IS DISTINCT FROM (p.proname IN ('fn_izo_dosar_plan', 'fn_izo_dosar_aplica', 'fn_izo_sudura_sursa'))
          OR has_function_privilege('izo_montaj_writer', p.oid, 'EXECUTE') IS DISTINCT FROM (p.proname IN ('fn_izo_dosar_plan', 'fn_izo_dosar_blocheaza', 'fn_izo_dosar_aplica', 'fn_izo_sudura_sursa'))
          OR has_function_privilege('izo_teren_editor', p.oid, 'EXECUTE') IS DISTINCT FROM (p.proname = 'fn_izo_sudura_sursa'));
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270117a post: functiile fn_izo_dosar_ / fn_izo_sudura_sursa: %', v_rau; END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_izo\_dosar\_%') <> 5 THEN
    RAISE EXCEPTION '20270117a post: numarul functiilor fn_izo_dosar_';
  END IF;
  IF has_schema_privilege('izo_montaj_writer', 'public', 'CREATE') THEN RAISE EXCEPTION '20270117a post: CREATE pe schema public a ramas la izo_montaj_writer'; END IF;
  -- trigger-ele de imuabilitate: 6, active mereu
  IF (SELECT count(*) FROM pg_trigger g WHERE g.tgname IN ('a0_izo_dosar_imuabil', 'a0_izo_dosar_truncate') AND g.tgenabled = 'A'
        AND g.tgfoid = to_regprocedure('public.fn_izo_dosar_imuabil()')
        AND g.tgrelid IN ('public.izo_dosar_importuri'::regclass, 'public.izo_dosar_suduri'::regclass, 'public.izo_dosar_istoric'::regclass)) <> 6 THEN
    RAISE EXCEPTION '20270117a post: trigger-ele de imuabilitate';
  END IF;
  -- politicile: EXACT cele 12 (11 izo_dosar_ + izo_montaj_suduri_ins), permisive, cu rolul, comanda și EXPRESIILE așteptate (deparsate, fără spații /
  -- paranteze / „public.”, ca 20261012a) — o condiție lărgită („OR true”) sau un rol în plus pică aici, nu doar în manifestul L15 (review Jakarinos r1 P2)
  SELECT string_agg(coalesce(a.rel || '.' || a.nume, '?') || ' <> ' || coalesce(e.rel || '.' || e.nume, '?'), '; ' ORDER BY coalesce(a.nume, e.nume)) INTO v_rau
    FROM (SELECT replace(p.polrelid::regclass::text, 'public.', '') AS rel, p.polname::text AS nume, p.polcmd::text AS cmd, p.polpermissive AS perm,
                 (SELECT string_agg(pg_get_userbyid(r), ',' ORDER BY pg_get_userbyid(r)) FROM unnest(p.polroles) r) AS roluri,
                 replace(regexp_replace(coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), '[[:space:]()]', '', 'g'), 'public.', '') AS q,
                 replace(regexp_replace(coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'), '[[:space:]()]', '', 'g'), 'public.', '') AS w
            FROM pg_policy p WHERE p.polname LIKE 'izo\_dosar\_%' OR (p.polrelid = 'public.izo_suduri'::regclass AND p.polname = 'izo_montaj_suduri_ins')) a
    FULL JOIN (VALUES
      ('izo_dosar_importuri', 'izo_dosar_importuri_api_sel', 'r', true, 'authenticated', 'auth.uidISNOTNULLANDfn_izo_citireproiect_id', '-'),
      ('izo_dosar_suduri', 'izo_dosar_suduri_api_sel', 'r', true, 'authenticated', 'auth.uidISNOTNULLANDEXISTSSELECT1FROMizo_dosar_importuriiWHEREi.id=izo_dosar_suduri.import_idANDfn_izo_citirei.proiect_id', '-'),
      ('izo_dosar_istoric', 'izo_dosar_istoric_api_sel', 'r', true, 'authenticated', 'auth.uidISNOTNULLANDEXISTSSELECT1FROMizo_dosar_importuriiWHEREi.id=izo_dosar_istoric.import_idANDfn_izo_citirei.proiect_id', '-'),
      ('izo_dosar_importuri', 'izo_dosar_importuri_writer_sel', 'r', true, 'izo_montaj_writer', 'proiect_idISNOTNULL', '-'),
      ('izo_dosar_importuri', 'izo_dosar_importuri_writer_ins', 'a', true, 'izo_montaj_writer', '-', 'proiect_idISNOTNULL'),
      ('izo_dosar_importuri', 'izo_dosar_importuri_writer_upd', 'w', true, 'izo_montaj_writer', 'proiect_idISNOTNULL', 'proiect_idISNOTNULL'),
      ('izo_dosar_suduri', 'izo_dosar_suduri_writer_sel', 'r', true, 'izo_montaj_writer', 'sudura_idISNOTNULL', '-'),
      ('izo_dosar_suduri', 'izo_dosar_suduri_writer_ins', 'a', true, 'izo_montaj_writer', '-', 'sudura_idISNOTNULL'),
      ('izo_dosar_suduri', 'izo_dosar_suduri_writer_upd', 'w', true, 'izo_montaj_writer', 'sudura_idISNOTNULL', 'sudura_idISNOTNULL'),
      ('izo_dosar_istoric', 'izo_dosar_istoric_writer_sel', 'r', true, 'izo_montaj_writer', 'sudura_idISNOTNULL', '-'),
      ('izo_dosar_istoric', 'izo_dosar_istoric_writer_ins', 'a', true, 'izo_montaj_writer', '-', 'sudura_idISNOTNULL'),
      ('izo_suduri', 'izo_montaj_suduri_ins', 'a', true, 'izo_montaj_writer', '-', 'proiect_idISNOTNULLANDfn_izo_sudura_sursasursa=''dosar''::text')
      ) e(rel, nume, cmd, perm, roluri, q, w)
      ON a.rel = e.rel AND a.nume = e.nume AND a.cmd = e.cmd AND a.perm = e.perm AND a.roluri = e.roluri AND a.q = e.q AND a.w = e.w
   WHERE a.nume IS NULL OR e.nume IS NULL;
  IF v_rau IS NOT NULL THEN RAISE EXCEPTION '20270117a post: politicile izo_dosar_ / izo_montaj_suduri_ins nu sunt exact cele asteptate: %', v_rau; END IF;
  -- sursa = (proiect, fisier_sha256, foaie) pe importurile aplicate
  IF coalesce((SELECT pg_get_indexdef(to_regclass('public.izo_dosar_importuri_sursa_uq'))), '') !~ '^CREATE UNIQUE INDEX izo_dosar_importuri_sursa_uq ON (public\.)?izo_dosar_importuri USING btree \(proiect_id, fisier_sha256, foaie\) WHERE \(stare = ''aplicat''::text\)$' THEN
    RAISE EXCEPTION '20270117a post: indexul sursei importului';
  END IF;
  -- garda E4b a rămas neatinsă (corp, proprietar, trigger)
  IF (SELECT md5(replace(p.prosrc, chr(13), '')) || '|' || pg_get_userbyid(p.proowner) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_izo_suduri_garda()'))
       IS DISTINCT FROM '550de127621b88860387016a2637171f|izo_montaj_writer'
     OR (SELECT md5(replace(p.prosrc, chr(13), '')) || '|' || pg_get_userbyid(p.proowner) FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_izo_suduri_marcheaza(text, jsonb, jsonb)'))
       IS DISTINCT FROM '1f65a4ab50b69db60c8da4d4e893f37b|izo_montaj_writer' THEN
    RAISE EXCEPTION '20270117a post: garda E4b s-a schimbat';
  END IF;
  -- ștampilele porților Izometrie, CALCULATE după ultima schimbare (docs/izometrie/PORTI_REGULA.md)
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_definitii() IS %L', 'porti=' || public.fn_izo_porti_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3_definitii() IS %L', 'porti_e3=' || public.fn_izo_porti_e3_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e3b_definitii() IS %L', 'porti_e3b=' || public.fn_izo_porti_e3b_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4_definitii() IS %L', 'porti_e4=' || public.fn_izo_porti_e4_definitii());
  EXECUTE format('COMMENT ON FUNCTION public.fn_izo_porti_e4b_definitii() IS %L', 'porti_e4b=' || public.fn_izo_porti_e4b_definitii());
  -- IZO POST
  IF public.fn_izo_porti_lipsa() IS DISTINCT FROM '{}'::text[] THEN
    RAISE EXCEPTION '20270117a post: portile Izometrie nu sunt verzi dupa: %', public.fn_izo_porti_lipsa();
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270117a_izometrie_suduri_dosar:' || txid_current() THEN
    RAISE EXCEPTION '20270117a: garda final invalida';
  END IF;
  RAISE NOTICE '20270117a: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
