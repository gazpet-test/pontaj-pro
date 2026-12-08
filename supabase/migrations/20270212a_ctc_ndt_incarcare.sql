-- Version 20270212120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale
--   supabase/migrations/20270212a_ctc_ndt_incarcare.l15.tsv (DOAR cu plafon ȘI cu amprenta globală L15 v2: fără pasul „înainte” al runnerului
--   în aceeași tranzacție, migrarea refuză în $pre$ — AMPRENTA_GLOBALA_LIPSA). Manifestul .l15.tsv îl generează coordonatorul pe clonă
--   (scripts/livrare_l15_manifest.sh --iesire, docs/LIVRARE_L15_V2.md §5); lista OBIECTELOR revizuită (generată pe PGlite cu pașii reali ai
--   runnerului): supabase/tests/20270212a_ctc_ndt_incarcare.l15.obiecte.tsv. Dry-run pe clonă după aplicare (ROLLBACK):
--   supabase/tests/20270212a_ctc_ndt_incarcare_dryrun.sql.
-- 20270212a_ctc_ndt_incarcare — CTC → „Firme de control nedistructiv”: încărcarea autorizațiilor NDT DIRECT din CTC (decizia owner-ului
--   07.12.2026), FĂRĂ acces la Ofertare. Specificația: docs/ctc/AUTORIZATII_CARTE_TEHNICA.md, secțiunea „Încărcarea din CTC”.
-- Cale ÎNGUSTĂ: RLS-ul Ofertării, fn_are_acces_ofertare și bucket-ul ofertare rămân neschimbate. Scrierea trece DOAR prin RPC-urile de mai
--   jos (SECURITY DEFINER, search_path fix, EXECUTE doar authenticated) și prin funcția edge ctc-ndt-incarca (urcă fișierul cu service_role,
--   DOAR pe calea rezervată aici, după ce RPC-ul a verificat dreptul cu JWT-ul utilizatorului).
-- Dreptul de SCRIERE = fn_ctc_drept(true) (20270122a, neschimbată, definiția unică L19): owner sau modulul ctc / ctc.* cu nivel editor / admin;
--   viewer-ul și contul fără CTC = 42501 (și contul cu Ofertare fără CTC). Identitatea = auth.uid() (L08), niciodată din parametri.
-- Ce face:
--   1. public.ndt_aut_jurnal — jurnalul încărcărilor din CTC (cine / când / ce, L08: coloanele le scrie DOAR serverul) și registrul cheilor
--      de intenție (L04: o cheie UUID per intenție; aceeași cheie + altă cerere = refuz; reluarea cu aceeași cheie = același rezultat). RLS
--      activ, FĂRĂ politici și fără drepturi pentru clienți: se citește doar prin RPC-uri. Coloană nouă pe tabelele Ofertării: niciuna (jurnalul
--      stă separat, ca să nu schimbe tabelul / triggerele Ofertării; creat_de / created_at / updated_at existente rămân sursa pentru rândurile
--      scrise din Ofertare).
--   2. Interne (fără EXECUTE pentru clienți): fn_ndt_aut_date_valide (forma câmpurilor, aceeași regulă ca ecranul, tabelul comun de cazuri),
--      fn_ndt_aut_cui_valid (CUI cu cifra de control), fn_ndt_aut_versiune (amprenta rândului pentru CAS).
--   3. RPC-uri (authenticated): fn_ndt_aut_firme (firmele din care se alege, și cele fără NDT; r2), fn_ndt_aut_firma_noua (firmă nouă doar cu
--      nume + CUI valid; dubluri pe nume / CUI = refuz), fn_ndt_aut_detalii
--      (datele unui document NDT + versiunea + jurnalul), fn_ndt_aut_corecteaza (corectarea datelor, CAS pe versiune), fn_ndt_aut_rezerva /
--      fn_ndt_aut_confirma (r3: DOAR service_role — edge-ul confirmă conținutul verificat pe SHA-256; fără ea finalizarea refuză) /
--      fn_ndt_aut_finalizeaza (încărcare nouă sau înlocuirea fișierului: rezervarea căii parteneri/<firmă>/ndt/<cheie>.pdf, apoi — după ce edge-ul
--      a urcat fișierul — rândul scris atomic, cu verificarea obiectului din stocare), fn_ndt_aut_abandoneaza (renunțarea atomică la o
--      încărcare proprie neterminată), fn_ndt_aut_intentie (starea unei chei proprii, pentru reconcilierea ecranului după un rezultat
--      necunoscut, L05).
--   Categoria e FORȚATĂ 'autorizatie_ndt' (nu e parametru). Pe un document existent se poate schimba DOAR: numărul, emitentul, metoda, datele
--   și fișierul; nu firma, categoria, denumirea sau observațiile. Un document de altă categorie = refuz generic (PT404). NU există ștergere
--   din CTC: nici rândul, nici fișierul (fișierul înlocuit rămâne în stocare, calea lui în jurnal; ștergerea rămâne la Ofertare).
-- Ce NU face: nu schimbă fn_are_acces_ofertare, politicile Ofertării, bucket-ul ofertare, tabelele Ofertării (structură / triggere / drepturi),
--   20270111a sau fn_ctc_drept; nu atinge date.
-- Coduri de eroare (HTTP prin PostgREST): 42501 fără drept (403), 22023 date invalide (400), PT404 inexistent / nu e NDT (404), PT409 cheie
--   folosită pentru altă cerere / firmă existentă / document modificat între timp (409), PT412 fișierul nu e în stocare (412).
-- Lock-uri (L06), aceeași ordine pe toate căile: lock consultativ pe cheia intenției → (firma nouă: ofertare_parteneri SHARE ROW EXCLUSIVE) →
--   rândul din jurnal → firma (FOR KEY SHARE) → documentul (FOR UPDATE). Migrarea însăși nu blochează tabelele existente (doar CREATE).
-- GĂRZILE DE TIMP: plafonul tranzacției = 5000 ms pus de runner înainte de BEGIN (verificat în $pre$), lock_timeout 100 ms, garda finală a
--   runnerului (PLAFON_TIMP).
-- Ordinea livrării: (1) această migrare, (2) deploy ctc-ndt-incarca (verify_jwt = true), (3) merge (ecranul). Ecranul înaintea BD-ului:
--   butonul nu apare (dreptul de scriere se citește prin fn_ctc_drept; RPC-urile lipsă = „încă neactivă”); înaintea edge-ului: încărcarea
--   răspunde „încă neactivă” (404 de la platformă), corectarea datelor merge.
-- Revenire: supabase/revenire/20270212a_ctc_ndt_incarcare_ROLLBACK.sql (ordinea: UI → edge → BD; refuză cât timp jurnalul are rânduri).
-- Probe: scripts/pglite/test_ctc_ndt_incarcare_local.mjs (pe 20260924 + 20261222b + 20270111a reale, fn_ctc_drept verbatim din 20270122a;
--   pașii L15 v2 reali; refuzuri, concurență, revenire, mutanți).
DO $pre$
DECLARE v_plafon text; r record; v_tip text; v_rau text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270212a_ctc_ndt_incarcare:' || txid_current() THEN
    RAISE EXCEPTION '20270212a: garda start invalida';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270212a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' THEN
    RAISE EXCEPTION '20270212a: necesita READ COMMITTED (acum %)', current_setting('transaction_isolation');
  END IF;
  IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION '20270212a: cere PostgreSQL 17 (plafonul tranzactiei)'; END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session'
     OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270212a: PLAFON_TRANZACTIE lipsa: % marcaj % (cerut 5000/session pus de runner inainte de BEGIN + marcajul prologului: livrare_migrare.sh --plafon-tranzactie-ms 5000)',
      coalesce(v_plafon, 'lipsa'), coalesce(nullif(current_setting('gazpet.plafon_tranzactie', true), ''), 'lipsa');
  END IF;
  -- L15 v2: pasul „înainte” al runnerului a rulat în ACEASTĂ tranzacție (tiparul 20270111a)
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                    AND c.xmin::text = (txid_current() % 4294967296)::text
                    AND (SELECT count(*) FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted) > 0) THEN
    RAISE EXCEPTION '20270212a: AMPRENTA_GLOBALA_LIPSA: livrarea cere amprenta globala L15 v2 a runnerului (--amprenta-globala + --diferente-globale); nimic schimbat';
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF to_regclass('public.ofertare_parteneri_documente') IS NULL OR to_regclass('public.ofertare_parteneri') IS NULL
     OR to_regclass('storage.objects') IS NULL OR to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION '20270212a: lipseste ofertare_parteneri / ofertare_parteneri_documente / storage.objects / profiles';
  END IF;
  IF to_regclass('public.ndt_aut_jurnal') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'fn\_ndt\_aut\_%')
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ndt\_aut\_%') THEN
    RAISE EXCEPTION '20270212a: obiectele exista deja (reaplicare)';
  END IF;
  -- coloanele citite / scrise, cu tipurile acceptate (ofertare_parteneri e creat direct în producție: se verifică aici, nu se presupune)
  FOR r IN SELECT * FROM (VALUES
      ('public', 'ofertare_parteneri_documente', 'id', 'bigint'), ('public', 'ofertare_parteneri_documente', 'partener_id', 'bigint'),
      ('public', 'ofertare_parteneri_documente', 'categorie', 'text'), ('public', 'ofertare_parteneri_documente', 'denumire', 'text'),
      ('public', 'ofertare_parteneri_documente', 'numar_document', 'text'), ('public', 'ofertare_parteneri_documente', 'emitent', 'text'),
      ('public', 'ofertare_parteneri_documente', 'data_emitere', 'date'), ('public', 'ofertare_parteneri_documente', 'data_valabilitate', 'date'),
      ('public', 'ofertare_parteneri_documente', 'fara_expirare', 'boolean'), ('public', 'ofertare_parteneri_documente', 'domeniu', 'text'),
      ('public', 'ofertare_parteneri_documente', 'fisier_path', 'text'), ('public', 'ofertare_parteneri_documente', 'observatii', 'text'),
      ('public', 'ofertare_parteneri_documente', 'creat_de', 'uuid'), ('public', 'ofertare_parteneri_documente', 'created_at', 'timestamp with time zone'),
      ('public', 'ofertare_parteneri_documente', 'updated_at', 'timestamp with time zone'),
      ('public', 'ofertare_parteneri', 'id', 'bigint'), ('public', 'ofertare_parteneri', 'nume', 'text'), ('public', 'ofertare_parteneri', 'cui', 'text'),
      ('public', 'ofertare_parteneri', 'tip_relatie', 'text'), ('public', 'ofertare_parteneri', 'activ', 'boolean'),
      ('public', 'ofertare_parteneri', 'abandonat', 'boolean'),
      ('storage', 'objects', 'bucket_id', 'text'), ('storage', 'objects', 'name', 'text'), ('storage', 'objects', 'metadata', 'jsonb'),
      ('public', 'profiles', 'id', 'uuid'), ('public', 'profiles', 'name', 'text|character varying')
    ) v(s, t, c, tipuri) LOOP
    SELECT data_type INTO v_tip FROM information_schema.columns WHERE table_schema = r.s AND table_name = r.t AND column_name = r.c;
    IF v_tip IS NULL OR NOT (v_tip = ANY (string_to_array(r.tipuri, '|'))) THEN
      RAISE EXCEPTION '20270212a: coloana %.%.% lipseste sau are alt tip (%; asteptat %)', r.s, r.t, r.c, coalesce(v_tip, 'lipsa'), r.tipuri;
    END IF;
  END LOOP;
  -- coloanele OBLIGATORII fără valoare implicită (ce trebuie să dea un INSERT): exact cele pe care le dau RPC-urile
  FOR r IN SELECT * FROM (VALUES ('ofertare_parteneri', 'nume'), ('ofertare_parteneri_documente', 'categorie,denumire,partener_id')) v(t, cols) LOOP
    SELECT string_agg(a.attname::text, ',' ORDER BY a.attname::text) INTO v_rau FROM pg_attribute a
     WHERE a.attrelid = ('public.' || r.t)::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attnotnull AND NOT a.atthasdef
       AND a.attidentity = '' AND a.attgenerated = '';
    IF v_rau IS DISTINCT FROM r.cols THEN
      RAISE EXCEPTION '20270212a: coloanele obligatorii fara valoare implicita din % difera: % (asteptat %)', r.t, coalesce(v_rau, '(niciuna)'), r.cols;
    END IF;
  END LOOP;
  -- ofertare_parteneri: CHECK-urile EXACTE (tip_relatie 'furnizor_servicii' acceptat) și fără triggere (INSERT-ul firmei noi nu declanșează nimic)
  SELECT string_agg(conname || ' ' || pg_get_constraintdef(oid), ' | ' ORDER BY conname) INTO v_rau FROM pg_constraint
   WHERE conrelid = 'public.ofertare_parteneri'::regclass AND contype = 'c';
  IF v_rau IS DISTINCT FROM 'ofertare_parteneri_tip_relatie_check CHECK ((tip_relatie = ANY (ARRAY[''subcontractant''::text, ''furnizor_servicii''::text, ''asociat''::text, ''tert_sustinator''::text])))' THEN
    RAISE EXCEPTION '20270212a: CHECK-urile ofertare_parteneri difera de productie (dump 176): %', coalesce(v_rau, '(niciunul)');
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.ofertare_parteneri'::regclass AND NOT tgisinternal) THEN
    RAISE EXCEPTION '20270212a: ofertare_parteneri are triggere (neasteptat)';
  END IF;
  -- 20270111a aplicată EXACT: CHECK-ul de categorie, trigger-ul gărzii de cale (funcția, momentul, evenimentele, coloanele, starea), indexul unic
  IF (SELECT string_agg(conname || ' ' || pg_get_constraintdef(oid), ' | ' ORDER BY conname) FROM pg_constraint
       WHERE conrelid = 'public.ofertare_parteneri_documente'::regclass AND contype = 'c')
     IS DISTINCT FROM 'ofertare_parteneri_documente_categorie_check CHECK ((categorie = ANY (ARRAY[''autorizatie_isc''::text, ''iso''::text, ''certificat_legal''::text, ''atestat''::text, ''etalonare''::text, ''alta''::text, ''autorizatie_ndt''::text])))'
     OR NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = 'public.ofertare_parteneri_documente'::regclass AND tg.tgname = 'trg_ofertare_doc_cale_garda'
                      AND NOT tg.tgisinternal AND tg.tgfoid = to_regprocedure('public.fn_ofertare_doc_cale_garda()') AND tg.tgtype = 23
                      AND tg.tgenabled = 'O' AND tg.tgqual IS NULL AND tg.tgnargs = 0
                      AND (SELECT string_agg(a.attname::text, ',' ORDER BY a.attname::text) FROM unnest(tg.tgattr::int2[]) k(n)
                             JOIN pg_attribute a ON a.attrelid = tg.tgrelid AND a.attnum = k.n) = 'categorie,fisier_path,partener_id')
     OR (SELECT string_agg(tgname::text, ', ' ORDER BY tgname::text) FROM pg_trigger
          WHERE tgrelid = 'public.ofertare_parteneri_documente'::regclass AND NOT tgisinternal)
        IS DISTINCT FROM 'trg_ofertare_doc_cale_garda, trg_ofertare_parteneri_documente_touch'
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ofertare_doc_cale_garda()')
                      AND md5(replace(p.prosrc, chr(13), '')) = '5c68115afc38f1ce2c688699bfa3e415' AND NOT p.prosecdef)
     OR NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = to_regclass('public.ofertare_parteneri_documente_fisier_path_uq')
                      AND i.indisunique AND i.indisvalid
                      AND pg_get_indexdef(i.indexrelid) = 'CREATE UNIQUE INDEX ofertare_parteneri_documente_fisier_path_uq ON public.ofertare_parteneri_documente USING btree (fisier_path) WHERE (fisier_path IS NOT NULL)') THEN
    RAISE EXCEPTION '20270212a: 20270111a nu e aplicata exact (CHECK de categorie / trigger-ul gărzii de cale / funcția gărzii / indexul unic)';
  END IF;
  -- dependența: dreptul CTC din 20270122a, neschimbat (corp fără CR, limbaj, DEFINER, volatil, search_path, proprietar, ACL exact)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang WHERE p.oid = to_regprocedure('public.fn_ctc_drept(boolean)')
                   AND md5(replace(p.prosrc, chr(13), '')) = '124242759e54cc879530f250ad86f561' AND l.lanname = 'sql'
                   AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                          SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                 || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                            FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = 'authenticated:EXECUTE, postgres:EXECUTE') THEN
    RAISE EXCEPTION '20270212a: fn_ctc_drept nu e cea din 20270122a (corp, proprietati sau drepturi)';
  END IF;
END $pre$;

-- ─── 1. Jurnalul încărcărilor din CTC + registrul cheilor de intenție (L04, L08) ─────────────────────────────────────────────────────────
-- Fără FK spre tabelele Ofertării (istoricul rămâne când Ofertarea șterge un document / o firmă; nicio interacțiune de lock cu ștergerile lor).
CREATE TABLE public.ndt_aut_jurnal (
  cheie        uuid PRIMARY KEY,
  actiune      text NOT NULL,
  stare        text NOT NULL,
  creat_de     uuid NOT NULL,
  creat_la     timestamptz NOT NULL DEFAULT now(),
  finalizat_la timestamptz,
  partener_id  bigint NOT NULL,
  document_id  bigint,
  versiune     text,
  hash         text NOT NULL,
  cerere       jsonb NOT NULL,
  inainte      jsonb,
  cale         text,
  cale_veche   text,
  sha256       text,
  marime       bigint,
  motiv        text,
  verificat_la timestamptz,
  CONSTRAINT ndt_aut_jurnal_actiune_ck CHECK (actiune IN ('firma_noua', 'incarca_nou', 'inlocuieste_fisier', 'corecteaza')),
  CONSTRAINT ndt_aut_jurnal_stare_ck CHECK (stare IN ('rezervat', 'aplicat', 'abandonat')),
  CONSTRAINT ndt_aut_jurnal_hash_ck CHECK (hash ~ '^[0-9a-f]{32}$'),
  CONSTRAINT ndt_aut_jurnal_final_ck CHECK ((stare = 'rezervat') = (finalizat_la IS NULL)),
  -- firma nouă și corectarea se scriu dintr-o bucată (aplicat); doar încărcările de fișier trec prin rezervat
  CONSTRAINT ndt_aut_jurnal_imediat_ck CHECK (actiune IN ('incarca_nou', 'inlocuieste_fisier') OR stare = 'aplicat'),
  -- (fără CASE: deparsarea pe un rând, aceeași în PG17 / PG18; toate operanzii sunt NOT NULL sau sub IS [NOT] NULL — fără UNKNOWN)
  CONSTRAINT ndt_aut_jurnal_document_ck CHECK ((actiune <> 'firma_noua' OR document_id IS NULL)
                                               AND (actiune <> 'incarca_nou' OR (stare = 'aplicat') = (document_id IS NOT NULL))
                                               AND (actiune NOT IN ('inlocuieste_fisier', 'corecteaza') OR document_id IS NOT NULL)),
  CONSTRAINT ndt_aut_jurnal_fisier_ck CHECK ((actiune NOT IN ('incarca_nou', 'inlocuieste_fisier')
                                              OR (cale IS NOT NULL AND sha256 IS NOT NULL AND marime IS NOT NULL
                                                  AND sha256 ~ '^[0-9a-f]{64}$' AND marime BETWEEN 1 AND 20971520
                                                  AND cale = 'parteneri/' || partener_id::text || '/ndt/' || cheie::text || '.pdf'))
                                             AND (actiune IN ('incarca_nou', 'inlocuieste_fisier') OR (cale IS NULL AND sha256 IS NULL AND marime IS NULL))),
  CONSTRAINT ndt_aut_jurnal_cale_veche_ck CHECK (cale_veche IS NULL OR (actiune = 'inlocuieste_fisier' AND stare = 'aplicat')),
  CONSTRAINT ndt_aut_jurnal_versiune_ck CHECK ((actiune IN ('inlocuieste_fisier', 'corecteaza')) = (versiune IS NOT NULL)),
  CONSTRAINT ndt_aut_jurnal_motiv_ck CHECK ((stare = 'abandonat') = (motiv IS NOT NULL)),
  -- (r3) un fișier se leagă doar după confirmarea edge-ului (conținutul verificat pe SHA-256); doar acțiunile de fișier au confirmare
  CONSTRAINT ndt_aut_jurnal_verificat_ck CHECK ((NOT (actiune IN ('incarca_nou', 'inlocuieste_fisier') AND stare = 'aplicat') OR verificat_la IS NOT NULL)
                                               AND (actiune IN ('incarca_nou', 'inlocuieste_fisier') OR verificat_la IS NULL))
);
CREATE INDEX ndt_aut_jurnal_document_ix ON public.ndt_aut_jurnal (document_id, creat_la);
ALTER TABLE public.ndt_aut_jurnal ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ndt_aut_jurnal FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE public.ndt_aut_jurnal IS 'CTC: jurnalul încărcărilor / corecturilor autorizațiilor NDT făcute din CTC (cine, când, ce, valorile de dinainte, calea fișierului înlocuit) și registrul cheilor de intenție. Scris și citit DOAR prin RPC-urile fn_ndt_aut_* (RLS fără politici, fără drepturi pentru clienți). 20270212a.';

-- ─── 2. Interne: forma datelor, CUI-ul, versiunea rândului (fără EXECUTE pentru clienți; le cheamă RPC-urile, ca proprietar) ─────────────
-- Datele unui document NDT: EXACT cheile numar_document, emitent, metoda, data_emitere, data_valabilitate, fara_expirare (altceva = refuz,
--   deci nici `categorie`, nici `partener_id`, nici `fisier_path`). Textele: spațiile de la capete scoase, gol = lipsă; număr și metodă
--   obligatorii (≤ 100), emitent opțional (≤ 200); fără caractere de control (U+0001–U+001F, U+007F–U+009F, lista explicită a gărzii de cale).
--   Datele: 'AAAA-LL-ZZ' exact, zi existentă, 1990–2100; fără expirare ⇒ fără dată de valabilitate, altfel valabilitatea e obligatorie;
--   emiterea ≤ valabilitatea. Aceeași regulă în ecran (src/ctc/ctcNdtIncarcareUtil.js), tabelul comun
--   supabase/tests/20270212a_ctc_ndt_incarcare_cazuri.json (L19).
CREATE FUNCTION public.fn_ndt_aut_date_valide(p_date jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v_chei text[]; r record; v_rez jsonb := '{}'::jsonb; v_s text; v_d date; v_em date; v_val date;
  v_ctrl constant text := '[' || chr(1) || '-' || chr(31) || chr(127) || '-' || chr(159) || ']';
BEGIN
  IF p_date IS NULL OR jsonb_typeof(p_date) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'ndt: datele autorizației lipsesc' USING ERRCODE = '22023';
  END IF;
  SELECT array_agg(k ORDER BY k COLLATE "C") INTO v_chei FROM jsonb_object_keys(p_date) k;
  IF v_chei IS DISTINCT FROM ARRAY['data_emitere', 'data_valabilitate', 'emitent', 'fara_expirare', 'metoda', 'numar_document'] THEN
    RAISE EXCEPTION 'ndt: câmpurile cererii nu sunt cele așteptate' USING ERRCODE = '22023';
  END IF;
  FOR r IN SELECT * FROM (VALUES ('numar_document', 100, true), ('metoda', 100, true), ('emitent', 200, false)) v(k, maxim, oblig) LOOP
    IF jsonb_typeof(p_date -> r.k) = 'null' THEN
      v_s := NULL;
    ELSIF jsonb_typeof(p_date -> r.k) = 'string' THEN
      v_s := nullif(btrim(p_date ->> r.k, ' '), '');
    ELSE
      RAISE EXCEPTION 'ndt: câmpul % trebuie să fie text', r.k USING ERRCODE = '22023';
    END IF;
    IF v_s IS NULL AND r.oblig THEN
      RAISE EXCEPTION 'ndt: câmpul % e obligatoriu', r.k USING ERRCODE = '22023';
    END IF;
    IF v_s IS NOT NULL AND (char_length(v_s) > r.maxim OR v_s ~ v_ctrl) THEN
      RAISE EXCEPTION 'ndt: câmpul % e prea lung sau are caractere nepermise', r.k USING ERRCODE = '22023';
    END IF;
    v_rez := v_rez || jsonb_build_object(r.k, v_s);
  END LOOP;
  FOR r IN SELECT * FROM (VALUES ('data_emitere'), ('data_valabilitate')) v(k) LOOP
    v_d := NULL;
    IF jsonb_typeof(p_date -> r.k) IS DISTINCT FROM 'null' THEN
      IF jsonb_typeof(p_date -> r.k) IS DISTINCT FROM 'string' OR (p_date ->> r.k) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        RAISE EXCEPTION 'ndt: % trebuie să fie o dată AAAA-LL-ZZ', r.k USING ERRCODE = '22023';
      END IF;
      BEGIN
        v_d := (p_date ->> r.k)::date;
      EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
        RAISE EXCEPTION 'ndt: % nu e o zi existentă', r.k USING ERRCODE = '22023';
      END;
      IF to_char(v_d, 'YYYY-MM-DD') IS DISTINCT FROM (p_date ->> r.k) OR v_d < DATE '1990-01-01' OR v_d > DATE '2100-12-31' THEN
        RAISE EXCEPTION 'ndt: % nu e o zi existentă între 1990 și 2100', r.k USING ERRCODE = '22023';
      END IF;
    END IF;
    IF r.k = 'data_emitere' THEN v_em := v_d; ELSE v_val := v_d; END IF;
  END LOOP;
  IF jsonb_typeof(p_date -> 'fara_expirare') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'ndt: fara_expirare trebuie să fie da / nu' USING ERRCODE = '22023';
  END IF;
  IF (p_date -> 'fara_expirare') = 'true'::jsonb AND v_val IS NOT NULL THEN
    RAISE EXCEPTION 'ndt: o autorizație fără expirare nu are dată de valabilitate' USING ERRCODE = '22023';
  END IF;
  IF (p_date -> 'fara_expirare') = 'false'::jsonb AND v_val IS NULL THEN
    RAISE EXCEPTION 'ndt: data de valabilitate e obligatorie (sau bifează „fără expirare”)' USING ERRCODE = '22023';
  END IF;
  IF v_em IS NOT NULL AND v_val IS NOT NULL AND v_em > v_val THEN
    RAISE EXCEPTION 'ndt: data emiterii e după data de valabilitate' USING ERRCODE = '22023';
  END IF;
  RETURN v_rez || jsonb_build_object('data_emitere', to_char(v_em, 'YYYY-MM-DD'), 'data_valabilitate', to_char(v_val, 'YYYY-MM-DD'),
                                     'fara_expirare', (p_date -> 'fara_expirare') = 'true'::jsonb);
END $f$;
REVOKE ALL ON FUNCTION public.fn_ndt_aut_date_valide(jsonb) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ndt_aut_date_valide(jsonb) IS 'CTC (intern): forma datelor unei autorizații NDT încărcate din CTC; întoarce datele normalizate sau 22023. Aceeași regulă ca ecranul (tabelul comun de cazuri). 20270212a.';

-- CUI-ul firmei noi: „RO” opțional (litere mari / mici), spațiile ignorate, 2–10 cifre fără 0 în față, cifra de control (cheia 753217532).
--   Întoarce cifrele (fără RO) sau NULL. Aceeași regulă în ecran, tabelul comun de cazuri.
CREATE FUNCTION public.fn_ndt_aut_cui_valid(p_cui text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$
DECLARE v text; v_corp text; v_s integer := 0; v_cheie constant integer[] := ARRAY[7, 5, 3, 2, 1, 7, 5, 3, 2]; i integer;
BEGIN
  IF p_cui IS NULL THEN RETURN NULL; END IF;
  v := upper(replace(p_cui, ' ', ''));
  IF left(v, 2) = 'RO' THEN v := substr(v, 3); END IF;
  IF v !~ '^[1-9][0-9]{1,9}$' THEN RETURN NULL; END IF;
  v_corp := lpad(left(v, char_length(v) - 1), 9, '0');
  FOR i IN 1..9 LOOP
    v_s := v_s + substr(v_corp, i, 1)::integer * v_cheie[i];
  END LOOP;
  v_s := (v_s * 10) % 11;
  IF v_s = 10 THEN v_s := 0; END IF;
  RETURN CASE WHEN v_s = right(v, 1)::integer THEN v END;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ndt_aut_cui_valid(text) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ndt_aut_cui_valid(text) IS 'CTC (intern): CUI românesc valid (RO opțional, 2–10 cifre, cifra de control 753217532) → cifrele; altfel NULL. 20270212a.';

-- Versiunea unui document (CAS, L01 / L03): md5 pe TOATE câmpurile rândului, în formă independentă de setările sesiunii (date ISO prin jsonb,
--   momentele ca epocă). Orice scriere (din CTC sau din Ofertare) o schimbă; un rând identic = aceeași stare, deci CAS-ul e corect și la ABA.
CREATE FUNCTION public.fn_ndt_aut_versiune(p_document_id bigint) RETURNS text
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$
  SELECT md5(jsonb_build_array(d.id, d.partener_id, d.categorie, d.denumire, d.numar_document, d.emitent, d.data_emitere, d.data_valabilitate,
                               d.fara_expirare, d.domeniu, d.fisier_path, d.observatii, d.creat_de,
                               extract(epoch FROM d.created_at), extract(epoch FROM d.updated_at))::text)
    FROM public.ofertare_parteneri_documente d WHERE d.id = p_document_id
$f$;
REVOKE ALL ON FUNCTION public.fn_ndt_aut_versiune(bigint) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ndt_aut_versiune(bigint) IS 'CTC (intern): versiunea unui document de partener (md5 pe toate câmpurile, independent de sesiune), pentru CAS. 20270212a.';

-- (ecran r2) Cheia unei intenții NOI = UUID versiunea 7 (primii 48 de biți = momentul creării, ms Unix), acceptată DOAR în fereastra
--   [acum − 10 min, acum + 2 min] (ceasul serverului). O cheie deja în jurnal se poate relua oricând (idempotent). Deci o cheie mai veche de
--   10 minute, absentă din jurnal, NU mai poate fi acceptată niciodată → fn_ndt_aut_intentie o declară „expirată”, iar ecranul o poate scoate
--   din registru cu dovadă (L05), nu pe baza propriului ceas. fn_ndt_aut_cheie_ms = momentul din cheie sau NULL (altă versiune / formă).
CREATE FUNCTION public.fn_ndt_aut_cheie_ms(p_cheie uuid) RETURNS bigint
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = public, pg_temp AS $f$
  SELECT CASE WHEN p_cheie::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
              THEN ('x' || substr(replace(p_cheie::text, '-', ''), 1, 12))::bit(48)::bigint END
$f$;
REVOKE ALL ON FUNCTION public.fn_ndt_aut_cheie_ms(uuid) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.fn_ndt_aut_cheie_ms(uuid) IS 'CTC (intern): momentul creării (ms Unix) dintr-o cheie UUID v7; NULL pentru altă versiune. Fereastra cheilor noi: [acum − 10 min, acum + 2 min]. 20270212a.';

-- ─── 3. Firma nouă: doar nume + CUI valid; dubluri (nume sau CUI deja în listă) = refuz cu numele firmei existente ──────────────────────
CREATE FUNCTION public.fn_ndt_aut_firma_noua(p_cheie uuid, p_nume text, p_cui text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_uid uuid := auth.uid(); v_nume text; v_cifre text; v_cui text; v_hash text; j public.ndt_aut_jurnal; v_id bigint; v_alt text;
BEGIN
  IF public.fn_ctc_drept(true) IS NOT TRUE THEN
    RAISE EXCEPTION 'ndt: încărcarea autorizațiilor NDT din CTC cere drept de scriere în CTC' USING ERRCODE = '42501';
  END IF;
  v_nume := btrim(coalesce(p_nume, ''), ' ');
  IF p_cheie IS NULL OR v_nume = '' OR char_length(v_nume) > 200 OR v_nume ~ ('[' || chr(1) || '-' || chr(31) || chr(127) || '-' || chr(159) || ']') THEN
    RAISE EXCEPTION 'ndt: numele firmei lipsește, e prea lung sau are caractere nepermise' USING ERRCODE = '22023';
  END IF;
  v_cifre := public.fn_ndt_aut_cui_valid(p_cui);
  IF v_cifre IS NULL THEN
    RAISE EXCEPTION 'ndt: CUI invalid (verifică cifrele și cifra de control)' USING ERRCODE = '22023';
  END IF;
  v_cui := CASE WHEN left(upper(replace(p_cui, ' ', '')), 2) = 'RO' THEN 'RO' || v_cifre ELSE v_cifre END;
  v_hash := md5(jsonb_build_array('firma_noua', v_nume, v_cui)::text);
  -- L06: cheia (consultativ) → tabelul firmelor (SHARE ROW EXCLUSIVE: nicio altă scriere de firmă între verificarea dublurilor și inserare, L01)
  PERFORM pg_advisory_xact_lock(hashtextextended('ndt_aut_jurnal:' || p_cheie::text, 0));
  SELECT * INTO j FROM public.ndt_aut_jurnal WHERE cheie = p_cheie;
  IF FOUND THEN
    IF j.creat_de = v_uid AND j.actiune = 'firma_noua' AND j.hash = v_hash THEN
      RETURN jsonb_build_object('stare', j.stare, 'partener_id', j.partener_id, 'repetat', true);
    END IF;
    RAISE EXCEPTION 'ndt: cheia cererii a fost folosită pentru altă cerere' USING ERRCODE = 'PT409';
  END IF;
  -- (ecran r2) cheie NOUĂ doar în fereastra ei: UUID v7, [acum − 10 min, acum + 2 min], ceasul de DUPĂ lock-ul cheii (clock_timestamp)
  IF public.fn_ndt_aut_cheie_ms(p_cheie) IS NULL
     OR public.fn_ndt_aut_cheie_ms(p_cheie) < (extract(epoch FROM clock_timestamp()) * 1000)::bigint - 600000
     OR public.fn_ndt_aut_cheie_ms(p_cheie) > (extract(epoch FROM clock_timestamp()) * 1000)::bigint + 120000 THEN
    RAISE EXCEPTION 'ndt: cheia cererii a expirat sau nu e validă; reia cererea' USING ERRCODE = '22023';
  END IF;
  LOCK TABLE public.ofertare_parteneri IN SHARE ROW EXCLUSIVE MODE;
  SELECT p.nume INTO v_alt FROM public.ofertare_parteneri p
   WHERE lower(btrim(p.nume)) = lower(v_nume) OR regexp_replace(upper(coalesce(p.cui, '')), '[^0-9]', '', 'g') = v_cifre
   ORDER BY p.id LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'ndt: firma există deja în listă (%): alege-o de acolo', v_alt USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.ofertare_parteneri (nume, cui, tip_relatie) VALUES (v_nume, v_cui, 'furnizor_servicii') RETURNING id INTO v_id;
  INSERT INTO public.ndt_aut_jurnal (cheie, actiune, stare, creat_de, finalizat_la, partener_id, hash, cerere)
  VALUES (p_cheie, 'firma_noua', 'aplicat', v_uid, now(), v_id, v_hash, jsonb_build_object('nume', v_nume, 'cui', v_cui));
  RETURN jsonb_build_object('stare', 'aplicat', 'partener_id', v_id, 'repetat', false);
END $f$;
REVOKE ALL ON FUNCTION public.fn_ndt_aut_firma_noua(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_firma_noua(uuid, text, text) TO authenticated;
COMMENT ON FUNCTION public.fn_ndt_aut_firma_noua(uuid, text, text) IS 'CTC: firmă NDT nouă în ofertare_parteneri (doar nume + CUI valid, tip furnizor_servicii), pentru contul cu scriere CTC; dubluri pe nume / CUI = PT409; idempotent pe cheie. 20270212a.';

-- ─── 3b. (r2) Firmele din care se alege la încărcare: TOATE firmele (și cele fără autorizații NDT), doar id / nume / CUI / activ / abandonat,
--     pentru contul cu scriere CTC. Contract propriu (nu depinde de politica de citire a Ofertării pe ofertare_parteneri; nu întoarce contactul
--     sau observațiile). Paginarea: ecranul face keyset pe id (L23).
CREATE FUNCTION public.fn_ndt_aut_firme()
RETURNS TABLE (id bigint, nume text, cui text, activ boolean, abandonat boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
BEGIN
  IF public.fn_ctc_drept(true) IS NOT TRUE THEN
    RAISE EXCEPTION 'ndt: încărcarea autorizațiilor NDT din CTC cere drept de scriere în CTC' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT p.id::bigint, p.nume::text, p.cui::text, p.activ IS NOT FALSE, p.abandonat IS TRUE FROM public.ofertare_parteneri p;
END $f$;
REVOKE ALL ON FUNCTION public.fn_ndt_aut_firme() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_firme() TO authenticated;
COMMENT ON FUNCTION public.fn_ndt_aut_firme() IS 'CTC: firmele (id, nume, CUI, activ, abandonat) din care se alege la încărcarea unei autorizații NDT, inclusiv cele fără documente NDT; pentru contul cu scriere CTC, altfel 42501. 20270212a.';

-- ─── 4. Detaliile unui document NDT pentru corectare: câmpurile editabile, versiunea, cine l-a încărcat și jurnalul din CTC ───────────────
--   NULL pentru inexistent / altă categorie (fără oracol). Nu întoarce calea fișierului, observațiile sau denumirea internă.
CREATE FUNCTION public.fn_ndt_aut_detalii(p_document_id bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE d record;
BEGIN
  IF public.fn_ctc_drept(true) IS NOT TRUE THEN
    RAISE EXCEPTION 'ndt: încărcarea autorizațiilor NDT din CTC cere drept de scriere în CTC' USING ERRCODE = '42501';
  END IF;
  SELECT x.id, x.partener_id, p.nume AS firma, p.cui, x.numar_document, x.emitent, x.domeniu, x.data_emitere, x.data_valabilitate,
         x.fara_expirare, x.fisier_path, x.creat_de, x.created_at, x.updated_at
    INTO d
    FROM public.ofertare_parteneri_documente x JOIN public.ofertare_parteneri p ON p.id = x.partener_id
   WHERE x.id = p_document_id AND x.categorie = 'autorizatie_ndt';
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'id', d.id, 'partener_id', d.partener_id, 'firma', d.firma, 'cui', d.cui,
    'numar_document', d.numar_document, 'emitent', d.emitent, 'metoda', d.domeniu,
    'data_emitere', to_char(d.data_emitere, 'YYYY-MM-DD'), 'data_valabilitate', to_char(d.data_valabilitate, 'YYYY-MM-DD'),
    'fara_expirare', d.fara_expirare IS TRUE,
    'are_fisier', (d.fisier_path IS NOT NULL AND d.fisier_path ~ ('[^' || chr(9) || '-' || chr(13) || chr(32) || ']')),
    'versiune', public.fn_ndt_aut_versiune(d.id),
    'creat_de', (SELECT pr.name FROM public.profiles pr WHERE pr.id = d.creat_de),
    'creat_la', d.created_at, 'modificat_la', d.updated_at,
    'jurnal_total', (SELECT count(*) FROM public.ndt_aut_jurnal WHERE document_id = d.id),
    'jurnal', coalesce((SELECT jsonb_agg(jsonb_build_object('actiune', j.actiune, 'stare', j.stare, 'la', coalesce(j.finalizat_la, j.creat_la),
                                                            'autor', (SELECT pr.name FROM public.profiles pr WHERE pr.id = j.creat_de), 'motiv', j.motiv)
                                         ORDER BY j.creat_la DESC, j.cheie)
                          FROM (SELECT * FROM public.ndt_aut_jurnal WHERE document_id = d.id ORDER BY creat_la DESC, cheie LIMIT 50) j), '[]'::jsonb));
END $f$;
REVOKE ALL ON FUNCTION public.fn_ndt_aut_detalii(bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_detalii(bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ndt_aut_detalii(bigint) IS 'CTC: datele editabile ale unui document autorizatie_ndt + versiunea (CAS) + cine l-a încărcat + jurnalul din CTC (ultimele 50), pentru contul cu scriere CTC; altfel NULL. 20270212a.';

-- ─── 5. Corectarea datelor (fără fișier): CAS pe versiune, idempotentă pe cheie, valorile de dinainte în jurnal ──────────────────────────
CREATE FUNCTION public.fn_ndt_aut_corecteaza(p_cheie uuid, p_document_id bigint, p_versiune text, p_date jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_uid uuid := auth.uid(); v_date jsonb; v_hash text; j public.ndt_aut_jurnal; d record; v_n integer;
BEGIN
  IF public.fn_ctc_drept(true) IS NOT TRUE THEN
    RAISE EXCEPTION 'ndt: încărcarea autorizațiilor NDT din CTC cere drept de scriere în CTC' USING ERRCODE = '42501';
  END IF;
  IF p_cheie IS NULL OR p_document_id IS NULL OR p_versiune IS NULL OR p_versiune !~ '^[0-9a-f]{32}$' THEN
    RAISE EXCEPTION 'ndt: cererea de corectare e incompletă' USING ERRCODE = '22023';
  END IF;
  v_date := public.fn_ndt_aut_date_valide(p_date);
  v_hash := md5(jsonb_build_array('corecteaza', p_document_id, p_versiune, v_date)::text);
  -- L06: cheia (consultativ) → rândul din jurnal → documentul (FOR UPDATE)
  PERFORM pg_advisory_xact_lock(hashtextextended('ndt_aut_jurnal:' || p_cheie::text, 0));
  SELECT * INTO j FROM public.ndt_aut_jurnal WHERE cheie = p_cheie;
  IF FOUND THEN
    IF j.creat_de = v_uid AND j.actiune = 'corecteaza' AND j.hash = v_hash THEN
      RETURN jsonb_build_object('stare', j.stare, 'document_id', j.document_id, 'repetat', true);
    END IF;
    RAISE EXCEPTION 'ndt: cheia cererii a fost folosită pentru altă cerere' USING ERRCODE = 'PT409';
  END IF;
  -- (ecran r2) cheie NOUĂ doar în fereastra ei: UUID v7, [acum − 10 min, acum + 2 min], ceasul de DUPĂ lock-ul cheii (clock_timestamp)
  IF public.fn_ndt_aut_cheie_ms(p_cheie) IS NULL
     OR public.fn_ndt_aut_cheie_ms(p_cheie) < (extract(epoch FROM clock_timestamp()) * 1000)::bigint - 600000
     OR public.fn_ndt_aut_cheie_ms(p_cheie) > (extract(epoch FROM clock_timestamp()) * 1000)::bigint + 120000 THEN
    RAISE EXCEPTION 'ndt: cheia cererii a expirat sau nu e validă; reia cererea' USING ERRCODE = '22023';
  END IF;
  SELECT x.id, x.partener_id, x.numar_document, x.emitent, x.domeniu, x.data_emitere, x.data_valabilitate, x.fara_expirare INTO d
    FROM public.ofertare_parteneri_documente x WHERE x.id = p_document_id AND x.categorie = 'autorizatie_ndt' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ndt: autorizația NDT nu există' USING ERRCODE = 'PT404';
  END IF;
  IF public.fn_ndt_aut_versiune(p_document_id) IS DISTINCT FROM p_versiune THEN
    RAISE EXCEPTION 'ndt: autorizația a fost modificată între timp; redeschide-o și reia corectura' USING ERRCODE = 'PT409';
  END IF;
  UPDATE public.ofertare_parteneri_documente
     SET numar_document = v_date ->> 'numar_document', emitent = v_date ->> 'emitent', domeniu = v_date ->> 'metoda',
         data_emitere = (v_date ->> 'data_emitere')::date, data_valabilitate = (v_date ->> 'data_valabilitate')::date,
         fara_expirare = (v_date -> 'fara_expirare') = 'true'::jsonb
   WHERE id = p_document_id AND categorie = 'autorizatie_ndt';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'ndt: corectura nu s-a scris (% rânduri)', v_n;
  END IF;
  INSERT INTO public.ndt_aut_jurnal (cheie, actiune, stare, creat_de, finalizat_la, partener_id, document_id, versiune, hash, cerere, inainte)
  VALUES (p_cheie, 'corecteaza', 'aplicat', v_uid, now(), d.partener_id, p_document_id, p_versiune, v_hash, jsonb_build_object('date', v_date),
          jsonb_build_object('numar_document', d.numar_document, 'emitent', d.emitent, 'metoda', d.domeniu,
                             'data_emitere', to_char(d.data_emitere, 'YYYY-MM-DD'), 'data_valabilitate', to_char(d.data_valabilitate, 'YYYY-MM-DD'),
                             'fara_expirare', d.fara_expirare));
  RETURN jsonb_build_object('stare', 'aplicat', 'document_id', p_document_id, 'repetat', false);
END $f$;
REVOKE ALL ON FUNCTION public.fn_ndt_aut_corecteaza(uuid, bigint, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_corecteaza(uuid, bigint, text, jsonb) TO authenticated;
COMMENT ON FUNCTION public.fn_ndt_aut_corecteaza(uuid, bigint, text, jsonb) IS 'CTC: corectează numărul / emitentul / metoda / datele unui document autorizatie_ndt (CAS pe versiune, idempotent pe cheie, valorile vechi în jurnal), pentru contul cu scriere CTC. 20270212a.';

-- ─── 6. Încărcarea unui fișier, pasul 1: rezervarea căii (înainte ca edge-ul să urce ceva cu service_role, L09) ────────────────────────────
--   Document nou: p_partener_id + p_date (p_document_id, p_versiune NULL). Fișier înlocuit: p_document_id + p_versiune (p_partener_id, p_date
--   NULL). p_sha256 / p_marime = ale fișierului primit de edge (PDF, 1 B–20 MiB). Calea = parteneri/<firma>/ndt/<cheie>.pdf (unică pe cheie,
--   acceptată de garda 20270111a). Reluarea cu aceeași cheie și aceeași cerere întoarce starea existentă (rezervat / aplicat / abandonat).
CREATE FUNCTION public.fn_ndt_aut_rezerva(p_cheie uuid, p_partener_id bigint, p_document_id bigint, p_versiune text, p_date jsonb,
                                          p_sha256 text, p_marime bigint) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_uid uuid := auth.uid(); v_act text; v_date jsonb; v_hash text; j public.ndt_aut_jurnal; v_pid bigint; v_cale text;
BEGIN
  IF public.fn_ctc_drept(true) IS NOT TRUE THEN
    RAISE EXCEPTION 'ndt: încărcarea autorizațiilor NDT din CTC cere drept de scriere în CTC' USING ERRCODE = '42501';
  END IF;
  IF p_cheie IS NULL OR (p_partener_id IS NULL) = (p_document_id IS NULL)
     OR p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' OR p_marime IS NULL OR p_marime NOT BETWEEN 1 AND 20971520 THEN
    RAISE EXCEPTION 'ndt: cererea de încărcare e incompletă' USING ERRCODE = '22023';
  END IF;
  IF p_partener_id IS NOT NULL THEN
    IF p_versiune IS NOT NULL THEN RAISE EXCEPTION 'ndt: cererea de încărcare e incompletă' USING ERRCODE = '22023'; END IF;
    v_act := 'incarca_nou';
    v_date := public.fn_ndt_aut_date_valide(p_date);
  ELSE
    IF p_date IS NOT NULL OR p_versiune IS NULL OR p_versiune !~ '^[0-9a-f]{32}$' THEN
      RAISE EXCEPTION 'ndt: cererea de încărcare e incompletă' USING ERRCODE = '22023';
    END IF;
    v_act := 'inlocuieste_fisier';
  END IF;
  v_hash := md5(jsonb_build_array(v_act, p_partener_id, p_document_id, p_versiune, v_date, p_sha256, p_marime)::text);
  -- L06: cheia (consultativ) → rândul din jurnal
  PERFORM pg_advisory_xact_lock(hashtextextended('ndt_aut_jurnal:' || p_cheie::text, 0));
  SELECT * INTO j FROM public.ndt_aut_jurnal WHERE cheie = p_cheie;
  IF FOUND THEN
    IF j.creat_de = v_uid AND j.actiune = v_act AND j.hash = v_hash THEN
      RETURN jsonb_build_object('stare', j.stare, 'cale', j.cale, 'document_id', j.document_id, 'motiv', j.motiv, 'repetat', true);
    END IF;
    RAISE EXCEPTION 'ndt: cheia cererii a fost folosită pentru altă cerere' USING ERRCODE = 'PT409';
  END IF;
  -- (ecran r2) cheie NOUĂ doar în fereastra ei: UUID v7, [acum − 10 min, acum + 2 min], ceasul de DUPĂ lock-ul cheii (clock_timestamp)
  IF public.fn_ndt_aut_cheie_ms(p_cheie) IS NULL
     OR public.fn_ndt_aut_cheie_ms(p_cheie) < (extract(epoch FROM clock_timestamp()) * 1000)::bigint - 600000
     OR public.fn_ndt_aut_cheie_ms(p_cheie) > (extract(epoch FROM clock_timestamp()) * 1000)::bigint + 120000 THEN
    RAISE EXCEPTION 'ndt: cheia cererii a expirat sau nu e validă; reia cererea' USING ERRCODE = '22023';
  END IF;
  IF v_act = 'incarca_nou' THEN
    SELECT p.id INTO v_pid FROM public.ofertare_parteneri p WHERE p.id = p_partener_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'ndt: firma nu există' USING ERRCODE = 'PT404'; END IF;
  ELSE
    SELECT x.partener_id INTO v_pid FROM public.ofertare_parteneri_documente x WHERE x.id = p_document_id AND x.categorie = 'autorizatie_ndt';
    IF NOT FOUND THEN RAISE EXCEPTION 'ndt: autorizația NDT nu există' USING ERRCODE = 'PT404'; END IF;
    IF public.fn_ndt_aut_versiune(p_document_id) IS DISTINCT FROM p_versiune THEN
      RAISE EXCEPTION 'ndt: autorizația a fost modificată între timp; redeschide-o și reia încărcarea' USING ERRCODE = 'PT409';
    END IF;
  END IF;
  v_cale := 'parteneri/' || v_pid::text || '/ndt/' || p_cheie::text || '.pdf';
  -- (r2) calea trebuie să fie LIBERĂ: niciun obiect în stocare și niciun document pe ea (unicitatea cheii în jurnal nu dovedește că obiectul
  --   din stocare e al intenției). Edge-ul urcă apoi FĂRĂ suprascriere; la reluare acceptă obiectul existent doar cu același SHA-256.
  IF EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'ofertare' AND o.name = v_cale)
     OR EXISTS (SELECT 1 FROM public.ofertare_parteneri_documente x WHERE x.fisier_path = v_cale) THEN
    RAISE EXCEPTION 'ndt: calea acestei cereri e deja ocupată; reia încărcarea (cerere nouă)' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.ndt_aut_jurnal (cheie, actiune, stare, creat_de, partener_id, document_id, versiune, hash, cerere, cale, sha256, marime)
  VALUES (p_cheie, v_act, 'rezervat', v_uid, v_pid, p_document_id, p_versiune, v_hash, jsonb_build_object('date', v_date), v_cale, p_sha256, p_marime);
  RETURN jsonb_build_object('stare', 'rezervat', 'cale', v_cale, 'document_id', p_document_id, 'motiv', NULL, 'repetat', false);
END $f$;
REVOKE ALL ON FUNCTION public.fn_ndt_aut_rezerva(uuid, bigint, bigint, text, jsonb, text, bigint) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_rezerva(uuid, bigint, bigint, text, jsonb, text, bigint) TO authenticated;
COMMENT ON FUNCTION public.fn_ndt_aut_rezerva(uuid, bigint, bigint, text, jsonb, text, bigint) IS 'CTC: pasul 1 al încărcării unei autorizații NDT (document nou sau fișier înlocuit): dreptul de scriere CTC, datele, ținta, apoi rezervarea căii parteneri/<firmă>/ndt/<cheie>.pdf în jurnal; idempotent pe cheie. Chemat de edge ctc-ndt-incarca cu JWT-ul utilizatorului. 20270212a.';

-- ─── 6b. (r3) Confirmarea conținutului: DOAR componenta de încredere (edge-ul ctc-ndt-incarca, cu service_role) o emite, după ce a verificat că
--     obiectul de pe calea rezervată are EXACT octeții cererii (urcat chiar de ea fără suprascriere, sau descărcat și comparat pe SHA-256).
--     EXECUTE doar pentru service_role (nu pentru authenticated / anon): autorul rezervării NU o poate emite singur, deci nu poate lega prin
--     fn_ndt_aut_finalizeaza un alt obiect apărut pe cale (de aceeași mărime). Nu scrie documente; doar marchează rezervarea.
CREATE FUNCTION public.fn_ndt_aut_confirma(p_cheie uuid, p_sha256 text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE j public.ndt_aut_jurnal;
BEGIN
  IF p_cheie IS NULL OR p_sha256 IS NULL OR p_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'ndt: confirmarea e incompletă' USING ERRCODE = '22023';
  END IF;
  -- L06: cheia (consultativ) → rândul din jurnal
  PERFORM pg_advisory_xact_lock(hashtextextended('ndt_aut_jurnal:' || p_cheie::text, 0));
  SELECT * INTO j FROM public.ndt_aut_jurnal WHERE cheie = p_cheie AND actiune IN ('incarca_nou', 'inlocuieste_fisier') FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ndt: încărcarea nu există' USING ERRCODE = 'PT404';
  END IF;
  IF j.sha256 IS DISTINCT FROM p_sha256 THEN
    RAISE EXCEPTION 'ndt: fișierul verificat nu e cel rezervat' USING ERRCODE = 'PT409';
  END IF;
  IF j.stare = 'rezervat' AND j.verificat_la IS NULL THEN
    UPDATE public.ndt_aut_jurnal SET verificat_la = clock_timestamp() WHERE cheie = p_cheie;
  END IF;
  RETURN jsonb_build_object('stare', j.stare, 'verificat', true);
END $f$;
REVOKE ALL ON FUNCTION public.fn_ndt_aut_confirma(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_confirma(uuid, text) TO service_role;
COMMENT ON FUNCTION public.fn_ndt_aut_confirma(uuid, text) IS 'CTC (doar edge ctc-ndt-incarca, service_role): confirmă că obiectul de pe calea rezervată are SHA-256-ul rezervării; fără ea fn_ndt_aut_finalizeaza refuză (PT412). 20270212a.';

-- ─── 7. Încărcarea, pasul 2: după ce edge-ul a urcat fișierul — rândul scris ATOMIC (L02), doar dacă obiectul există în stocare, e PDF și are
--     exact mărimea rezervată. Refuzurile definitive (fișier diferit, firmă ștearsă, document schimbat / mutat / altă categorie, conflict de
--     versiune) trec rezervarea în „abandonat” cu motivul (scris + întors, nu excepție: reluarea vede același rezultat); fișierul lipsă = PT412
--     (reluarea îl poate aduce). Nimic nu se șterge: fișierul înlocuit rămâne în stocare, calea lui în jurnal. ───────────────────────────────
CREATE FUNCTION public.fn_ndt_aut_finalizeaza(p_cheie uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE v_uid uuid := auth.uid(); j public.ndt_aut_jurnal; v_meta jsonb; v_motiv text; d record; v_doc bigint; v_n integer;
BEGIN
  IF public.fn_ctc_drept(true) IS NOT TRUE THEN
    RAISE EXCEPTION 'ndt: încărcarea autorizațiilor NDT din CTC cere drept de scriere în CTC' USING ERRCODE = '42501';
  END IF;
  IF p_cheie IS NULL THEN RAISE EXCEPTION 'ndt: cererea e incompletă' USING ERRCODE = '22023'; END IF;
  -- L06: cheia (consultativ) → rândul din jurnal (FOR UPDATE) → firma (FOR KEY SHARE) → documentul (FOR UPDATE)
  PERFORM pg_advisory_xact_lock(hashtextextended('ndt_aut_jurnal:' || p_cheie::text, 0));
  SELECT * INTO j FROM public.ndt_aut_jurnal
   WHERE cheie = p_cheie AND creat_de = v_uid AND actiune IN ('incarca_nou', 'inlocuieste_fisier') FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ndt: încărcarea nu există' USING ERRCODE = 'PT404';
  END IF;
  IF j.stare <> 'rezervat' THEN
    RETURN jsonb_build_object('stare', j.stare, 'document_id', j.document_id, 'motiv', j.motiv, 'repetat', true);
  END IF;
  -- (r3) conținutul confirmat de edge (SHA-256); un apel direct al autorului fără confirmare nu leagă nimic
  IF j.verificat_la IS NULL THEN
    RAISE EXCEPTION 'ndt: fișierul nu a fost verificat de serverul de încărcare; reîncearcă încărcarea' USING ERRCODE = 'PT412';
  END IF;
  SELECT o.metadata INTO v_meta FROM storage.objects o WHERE o.bucket_id = 'ofertare' AND o.name = j.cale;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ndt: fișierul nu a ajuns în stocare; reîncearcă încărcarea' USING ERRCODE = 'PT412';
  END IF;
  IF v_meta ->> 'mimetype' IS DISTINCT FROM 'application/pdf' OR jsonb_typeof(v_meta -> 'size') IS DISTINCT FROM 'number'
     OR (v_meta ->> 'size')::numeric IS DISTINCT FROM j.marime::numeric THEN
    v_motiv := 'fisier_diferit';
  END IF;
  IF v_motiv IS NULL THEN
    PERFORM 1 FROM public.ofertare_parteneri p WHERE p.id = j.partener_id FOR KEY SHARE;
    IF NOT FOUND THEN v_motiv := 'firma_stearsa'; END IF;
  END IF;
  IF v_motiv IS NULL AND j.actiune = 'inlocuieste_fisier' THEN
    SELECT x.id, x.partener_id, x.categorie, x.fisier_path INTO d FROM public.ofertare_parteneri_documente x WHERE x.id = j.document_id FOR UPDATE;
    IF NOT FOUND OR d.categorie IS DISTINCT FROM 'autorizatie_ndt' OR d.partener_id IS DISTINCT FROM j.partener_id THEN
      v_motiv := 'document_schimbat';
    ELSIF public.fn_ndt_aut_versiune(j.document_id) IS DISTINCT FROM j.versiune THEN
      v_motiv := 'conflict';
    END IF;
  END IF;
  IF v_motiv IS NOT NULL THEN
    UPDATE public.ndt_aut_jurnal SET stare = 'abandonat', finalizat_la = now(), motiv = v_motiv WHERE cheie = p_cheie;
    RETURN jsonb_build_object('stare', 'abandonat', 'document_id', j.document_id, 'motiv', v_motiv, 'repetat', false);
  END IF;
  IF j.actiune = 'incarca_nou' THEN
    INSERT INTO public.ofertare_parteneri_documente (partener_id, categorie, denumire, numar_document, emitent, data_emitere, data_valabilitate,
                                                     fara_expirare, domeniu, fisier_path, creat_de)
    VALUES (j.partener_id, 'autorizatie_ndt',
            'Autorizație NDT ' || (j.cerere -> 'date' ->> 'metoda') || ' nr. ' || (j.cerere -> 'date' ->> 'numar_document'),
            j.cerere -> 'date' ->> 'numar_document', j.cerere -> 'date' ->> 'emitent',
            (j.cerere -> 'date' ->> 'data_emitere')::date, (j.cerere -> 'date' ->> 'data_valabilitate')::date,
            (j.cerere -> 'date' -> 'fara_expirare') = 'true'::jsonb, j.cerere -> 'date' ->> 'metoda', j.cale, v_uid)
    RETURNING id INTO v_doc;
    UPDATE public.ndt_aut_jurnal SET stare = 'aplicat', finalizat_la = now(), document_id = v_doc WHERE cheie = p_cheie;
  ELSE
    UPDATE public.ofertare_parteneri_documente SET fisier_path = j.cale WHERE id = j.document_id AND categorie = 'autorizatie_ndt';
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'ndt: fișierul nu s-a legat (% rânduri)', v_n;
    END IF;
    v_doc := j.document_id;
    UPDATE public.ndt_aut_jurnal SET stare = 'aplicat', finalizat_la = now(), cale_veche = d.fisier_path,
                                     inainte = jsonb_build_object('fisier_path', d.fisier_path)
     WHERE cheie = p_cheie;
  END IF;
  RETURN jsonb_build_object('stare', 'aplicat', 'document_id', v_doc, 'motiv', NULL, 'repetat', false);
END $f$;
REVOKE ALL ON FUNCTION public.fn_ndt_aut_finalizeaza(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_finalizeaza(uuid) TO authenticated;
COMMENT ON FUNCTION public.fn_ndt_aut_finalizeaza(uuid) IS 'CTC: pasul 2 al încărcării unei autorizații NDT: verifică obiectul din stocare (PDF, mărimea rezervată) și scrie atomic documentul nou / fișierul înlocuit (categoria forțată autorizatie_ndt); refuzurile definitive = abandonat cu motiv. Doar autorul rezervării, cu scriere CTC. 20270212a.';

-- ─── 8. Starea unei chei proprii (reconcilierea ecranului după un rezultat necunoscut, L05); NULL = necunoscută / a altui cont ─────────────
CREATE FUNCTION public.fn_ndt_aut_intentie(p_cheie uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE j public.ndt_aut_jurnal;
BEGIN
  IF public.fn_ctc_drept(true) IS NOT TRUE THEN
    RAISE EXCEPTION 'ndt: încărcarea autorizațiilor NDT din CTC cere drept de scriere în CTC' USING ERRCODE = '42501';
  END IF;
  IF p_cheie IS NULL THEN RAISE EXCEPTION 'ndt: cererea e incompletă' USING ERRCODE = '22023'; END IF;
  -- (ecran r2) același lock consultativ ca rezervarea / corectura / firma nouă: o cerere în zbor pe aceeași cheie fie s-a comis (rândul se
  --   vede: funcția e VOLATILE, instantaneu nou după lock), fie, dacă vine după, verifică fereastra pe un ceas cel puțin egal cu al nostru
  PERFORM pg_advisory_xact_lock(hashtextextended('ndt_aut_jurnal:' || p_cheie::text, 0));
  SELECT * INTO j FROM public.ndt_aut_jurnal WHERE cheie = p_cheie AND creat_de = auth.uid();
  IF NOT FOUND THEN
    -- necunoscută (sau a altui cont: același răspuns, fără oracol); „expirata” = nu mai poate fi acceptată NICIODATĂ ca cheie nouă
    RETURN jsonb_build_object('stare', 'necunoscuta', 'expirata',
      coalesce(public.fn_ndt_aut_cheie_ms(p_cheie) < (extract(epoch FROM clock_timestamp()) * 1000)::bigint - 600000, true));
  END IF;
  RETURN jsonb_build_object('stare', j.stare, 'actiune', j.actiune, 'document_id', j.document_id, 'partener_id', j.partener_id, 'motiv', j.motiv);
END $f$;
REVOKE ALL ON FUNCTION public.fn_ndt_aut_intentie(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_intentie(uuid) TO authenticated;
COMMENT ON FUNCTION public.fn_ndt_aut_intentie(uuid) IS 'CTC: starea unei cereri proprii de încărcare / corectare (rezervat / aplicat / abandonat), pentru reconcilierea ecranului; NULL pentru o cheie necunoscută sau a altui cont. 20270212a.';

-- ─── 8b. (ecran r1) Renunțarea la o încărcare proprie NETERMINATĂ, atomic: rezervat → abandonat ('renuntat'), sub lock-ul cheii și FOR UPDATE
--     pe rând (aceeași ordine ca finalizarea, L06), deci o finalizare concurentă fie a avut loc înainte (întoarce 'aplicat', nimic schimbat), fie
--     vede 'abandonat' după (nu leagă nimic). Ecranul scoate cheia din registru doar după acest rezultat dovedit (L05). Doar autorul, cu scriere
--     CTC; NULL pentru o cheie necunoscută / a altui cont / care nu e o încărcare de fișier (fără oracol). Nu șterge nimic.
CREATE FUNCTION public.fn_ndt_aut_abandoneaza(p_cheie uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
DECLARE j public.ndt_aut_jurnal;
BEGIN
  IF public.fn_ctc_drept(true) IS NOT TRUE THEN
    RAISE EXCEPTION 'ndt: încărcarea autorizațiilor NDT din CTC cere drept de scriere în CTC' USING ERRCODE = '42501';
  END IF;
  IF p_cheie IS NULL THEN RAISE EXCEPTION 'ndt: cererea e incompletă' USING ERRCODE = '22023'; END IF;
  -- L06: cheia (consultativ) → rândul din jurnal (FOR UPDATE)
  PERFORM pg_advisory_xact_lock(hashtextextended('ndt_aut_jurnal:' || p_cheie::text, 0));
  SELECT * INTO j FROM public.ndt_aut_jurnal
   WHERE cheie = p_cheie AND creat_de = auth.uid() AND actiune IN ('incarca_nou', 'inlocuieste_fisier') FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF j.stare = 'rezervat' THEN
    UPDATE public.ndt_aut_jurnal SET stare = 'abandonat', finalizat_la = now(), motiv = 'renuntat' WHERE cheie = p_cheie;
    RETURN jsonb_build_object('stare', 'abandonat', 'motiv', 'renuntat', 'document_id', j.document_id, 'repetat', false);
  END IF;
  RETURN jsonb_build_object('stare', j.stare, 'motiv', j.motiv, 'document_id', j.document_id, 'repetat', true);
END $f$;
REVOKE ALL ON FUNCTION public.fn_ndt_aut_abandoneaza(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ndt_aut_abandoneaza(uuid) TO authenticated;
COMMENT ON FUNCTION public.fn_ndt_aut_abandoneaza(uuid) IS 'CTC: renunțarea atomică la o încărcare proprie neterminată (rezervat → abandonat renuntat); o încărcare deja aplicată / abandonată rămâne așa. Doar autorul, cu scriere CTC; altfel NULL / 42501. 20270212a.';

-- ─── 9. Postcondiții ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
DO $post$
DECLARE r record; v_rau text; v_alt text;
BEGIN
  -- tabelul: coloanele EXACTE (nume, tip, NOT NULL, implicit), constrângerile EXACTE, indexurile, RLS fără politici, drepturi doar postgres
  SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || CASE WHEN a.attnotnull THEN ':nn' ELSE '' END
                    || coalesce(':' || pg_get_expr(ad.adbin, ad.adrelid), ''), ', ' ORDER BY a.attnum) INTO v_rau
    FROM pg_attribute a LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
   WHERE a.attrelid = 'public.ndt_aut_jurnal'::regclass AND a.attnum > 0 AND NOT a.attisdropped;
  IF v_rau IS DISTINCT FROM 'cheie:uuid:nn, actiune:text:nn, stare:text:nn, creat_de:uuid:nn, creat_la:timestamp with time zone:nn:now(), finalizat_la:timestamp with time zone, partener_id:bigint:nn, document_id:bigint, versiune:text, hash:text:nn, cerere:jsonb:nn, inainte:jsonb, cale:text, cale_veche:text, sha256:text, marime:bigint, motiv:text, verificat_la:timestamp with time zone' THEN
    RAISE EXCEPTION '20270212a: postconditie: coloanele ndt_aut_jurnal: %', v_rau;
  END IF;
  -- constrângerile (în afara NOT NULL-urilor PG18), deparsate, EXACT; validate
  SELECT string_agg(coalesce(a.conname, '+' || c.conname), ', ' ORDER BY coalesce(a.conname, c.conname)) INTO v_rau
    FROM (VALUES
      -- >>> CONSTRANGERI 20270212a
      ('ndt_aut_jurnal_actiune_ck', 'CHECK ((actiune = ANY (ARRAY[''firma_noua''::text, ''incarca_nou''::text, ''inlocuieste_fisier''::text, ''corecteaza''::text])))'),
      ('ndt_aut_jurnal_cale_veche_ck', 'CHECK (((cale_veche IS NULL) OR ((actiune = ''inlocuieste_fisier''::text) AND (stare = ''aplicat''::text))))'),
      ('ndt_aut_jurnal_document_ck', 'CHECK ((((actiune <> ''firma_noua''::text) OR (document_id IS NULL)) AND ((actiune <> ''incarca_nou''::text) OR ((stare = ''aplicat''::text) = (document_id IS NOT NULL))) AND ((actiune <> ALL (ARRAY[''inlocuieste_fisier''::text, ''corecteaza''::text])) OR (document_id IS NOT NULL))))'),
      ('ndt_aut_jurnal_final_ck', 'CHECK (((stare = ''rezervat''::text) = (finalizat_la IS NULL)))'),
      ('ndt_aut_jurnal_fisier_ck', 'CHECK ((((actiune <> ALL (ARRAY[''incarca_nou''::text, ''inlocuieste_fisier''::text])) OR ((cale IS NOT NULL) AND (sha256 IS NOT NULL) AND (marime IS NOT NULL) AND (sha256 ~ ''^[0-9a-f]{64}$''::text) AND ((marime >= 1) AND (marime <= 20971520)) AND (cale = ((((''parteneri/''::text || (partener_id)::text) || ''/ndt/''::text) || (cheie)::text) || ''.pdf''::text)))) AND ((actiune = ANY (ARRAY[''incarca_nou''::text, ''inlocuieste_fisier''::text])) OR ((cale IS NULL) AND (sha256 IS NULL) AND (marime IS NULL)))))'),
      ('ndt_aut_jurnal_hash_ck', 'CHECK ((hash ~ ''^[0-9a-f]{32}$''::text))'),
      ('ndt_aut_jurnal_imediat_ck', 'CHECK (((actiune = ANY (ARRAY[''incarca_nou''::text, ''inlocuieste_fisier''::text])) OR (stare = ''aplicat''::text)))'),
      ('ndt_aut_jurnal_motiv_ck', 'CHECK (((stare = ''abandonat''::text) = (motiv IS NOT NULL)))'),
      ('ndt_aut_jurnal_pkey', 'PRIMARY KEY (cheie)'),
      ('ndt_aut_jurnal_stare_ck', 'CHECK ((stare = ANY (ARRAY[''rezervat''::text, ''aplicat''::text, ''abandonat''::text])))'),
      ('ndt_aut_jurnal_verificat_ck', 'CHECK ((((NOT ((actiune = ANY (ARRAY[''incarca_nou''::text, ''inlocuieste_fisier''::text])) AND (stare = ''aplicat''::text))) OR (verificat_la IS NOT NULL)) AND ((actiune = ANY (ARRAY[''incarca_nou''::text, ''inlocuieste_fisier''::text])) OR (verificat_la IS NULL))))'),
      ('ndt_aut_jurnal_versiune_ck', 'CHECK (((actiune = ANY (ARRAY[''inlocuieste_fisier''::text, ''corecteaza''::text])) = (versiune IS NOT NULL)))')
      -- <<< CONSTRANGERI 20270212a
    ) a(conname, def)
    FULL JOIN (SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
                WHERE conrelid = 'public.ndt_aut_jurnal'::regclass AND contype <> 'n' AND convalidated) c ON c.conname = a.conname
   WHERE a.conname IS NULL OR c.conname IS NULL OR a.def IS DISTINCT FROM c.def;
  IF v_rau IS NOT NULL THEN
    RAISE EXCEPTION '20270212a: postconditie: constrangerile ndt_aut_jurnal: %', v_rau;
  END IF;
  IF (SELECT string_agg(pg_get_indexdef(i.indexrelid), ' | ' ORDER BY pg_get_indexdef(i.indexrelid)) FROM pg_index i WHERE i.indrelid = 'public.ndt_aut_jurnal'::regclass)
     IS DISTINCT FROM 'CREATE INDEX ndt_aut_jurnal_document_ix ON public.ndt_aut_jurnal USING btree (document_id, creat_la) | CREATE UNIQUE INDEX ndt_aut_jurnal_pkey ON public.ndt_aut_jurnal USING btree (cheie)'
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.ndt_aut_jurnal'::regclass)
     OR (SELECT relforcerowsecurity FROM pg_class WHERE oid = 'public.ndt_aut_jurnal'::regclass)
     OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.ndt_aut_jurnal'::regclass)
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.ndt_aut_jurnal'::regclass AND NOT tgisinternal)
     OR pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid = 'public.ndt_aut_jurnal'::regclass)) <> 'postgres'
     OR EXISTS (SELECT 1 FROM aclexplode(coalesce((SELECT relacl FROM pg_class WHERE oid = 'public.ndt_aut_jurnal'::regclass), acldefault('r', 10))) e
                 WHERE pg_get_userbyid(e.grantee) <> 'postgres' OR e.grantee = 0)
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ndt_aut_jurnal'::regclass AND a.attacl IS NOT NULL) THEN
    RAISE EXCEPTION '20270212a: postconditie: ndt_aut_jurnal (indexuri / RLS / politici / triggere / proprietar / drepturi)';
  END IF;
  -- funcțiile noi: limbaj / definer / volatil / strict / leakproof / search_path / proprietar / drepturi EXACTE
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_ndt_aut_date_valide(jsonb)', 'plpgsql', false, 's', 'postgres:EXECUTE'),
      ('public.fn_ndt_aut_cui_valid(text)', 'plpgsql', false, 'i', 'postgres:EXECUTE'),
      ('public.fn_ndt_aut_versiune(bigint)', 'sql', false, 's', 'postgres:EXECUTE'),
      ('public.fn_ndt_aut_cheie_ms(uuid)', 'sql', false, 'i', 'postgres:EXECUTE'),
      ('public.fn_ndt_aut_firma_noua(uuid, text, text)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ndt_aut_firme()', 'plpgsql', true, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ndt_aut_detalii(bigint)', 'plpgsql', true, 's', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ndt_aut_corecteaza(uuid, bigint, text, jsonb)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ndt_aut_rezerva(uuid, bigint, bigint, text, jsonb, text, bigint)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ndt_aut_confirma(uuid, text)', 'plpgsql', true, 'v', 'postgres:EXECUTE, service_role:EXECUTE'),
      ('public.fn_ndt_aut_finalizeaza(uuid)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ndt_aut_intentie(uuid)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE'),
      ('public.fn_ndt_aut_abandoneaza(uuid)', 'plpgsql', true, 'v', 'authenticated:EXECUTE, postgres:EXECUTE')
    ) v(fn, limbaj, definer, volatil, acl) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
                    WHERE p.oid = to_regprocedure(r.fn) AND l.lanname = r.limbaj AND p.prosecdef = r.definer AND p.provolatile = r.volatil
                      AND p.prokind = 'f' AND NOT p.proisstrict AND NOT p.proleakproof
                      AND p.proconfig IS NOT DISTINCT FROM ARRAY['search_path=public, pg_temp'] AND pg_get_userbyid(p.proowner) = 'postgres'
                      AND (SELECT string_agg(a.d, ', ' ORDER BY a.d COLLATE "C") FROM (
                             SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee) END || ':' || e.privilege_type
                                    || CASE WHEN e.is_grantable THEN '*' ELSE '' END AS d
                               FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) e) a) = r.acl) THEN
      RAISE EXCEPTION '20270212a: postconditie: functia % (limbaj / definer / volatil / strict / leakproof / search_path / owner / drepturi exacte)', r.fn;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ndt\_aut\_%') <> 13 THEN
    RAISE EXCEPTION '20270212a: postconditie: alte functii fn_ndt_aut_ (supraincarcari)';
  END IF;
  -- funcțiile noi cheamă (în afara pg_catalog) DOAR: auth.uid(), fn_ctc_drept(boolean) și pe ele însele; nimic dinamic
  SELECT string_agg(DISTINCT p2.oid::regprocedure::text, ', ') INTO v_alt
    FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc, '([[:alpha:]_][[:alnum:]_$]*)"?[[:space:]]*[(]', 'g') w
    JOIN pg_proc p2 ON lower(p2.proname) = lower(w[1]) AND p2.oid <> p.oid
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ndt\_aut\_%'
     AND p2.pronamespace NOT IN ('pg_catalog'::regnamespace, 'information_schema'::regnamespace)
     AND p2.oid IS DISTINCT FROM to_regprocedure('public.fn_ctc_drept(boolean)')
     AND p2.oid IS DISTINCT FROM to_regprocedure('auth.uid()')
     AND NOT (p2.pronamespace = 'public'::regnamespace AND p2.proname LIKE 'fn\_ndt\_aut\_%');
  IF v_alt IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_ndt\_aut\_%'
                  AND regexp_replace(p.prosrc, '''execute''', '', 'gi') ~* '[[:<:]]execute[[:>:]]') THEN
    RAISE EXCEPTION '20270212a: postconditie: functiile noi cheama in afara listei permise: %', coalesce(v_alt, 'cod dinamic');
  END IF;
  -- dependențele, încă neschimbate: dreptul CTC și garda de cale din 20270111a
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ctc_drept(boolean)')
                   AND md5(replace(p.prosrc, chr(13), '')) = '124242759e54cc879530f250ad86f561')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_ofertare_doc_cale_garda()')
                      AND md5(replace(p.prosrc, chr(13), '')) = '5c68115afc38f1ce2c688699bfa3e415') THEN
    RAISE EXCEPTION '20270212a: postconditie: fn_ctc_drept / garda de cale schimbate';
  END IF;
  IF current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270212a_ctc_ndt_incarcare:' || txid_current() THEN
    RAISE EXCEPTION '20270212a: garda final invalida';
  END IF;
  RAISE NOTICE '20270212a: sfarsit la % ms de la BEGIN', round(extract(epoch FROM clock_timestamp() - now()) * 1000);
END $post$;
