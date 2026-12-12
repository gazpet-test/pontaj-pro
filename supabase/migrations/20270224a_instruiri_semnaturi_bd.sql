-- Version 20270224120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <GLOBAL> --diferente-globale
--   (manifestul .l15.tsv îl generează coordonatorul / pregătitorul pe clonă, docs/LIVRARE_L15_V2.md §5; garda de livrare e în $pre$, ca la 20270223a).
-- 20270224a_instruiri_semnaturi_bd — Instruiri zilnice, E3b / S1: baza de date pentru semnăturile electronice (link pe telefon / tabletă) + „ajutat de” pe permis.
--   Planul și fișa de securitate a–e: docs/executie/INSTRUIRI_SEMNATURI.md (PR #1398). Nu atinge executie_proiecte, storage.objects, pontaj, hr_semnaturi_electronice (structura)
--   sau vreo funcție / trigger existent. REFĂCUT după review (Jakarinos r1, 4 × P1): proveniența NU se mai deduce din text; consumul tokenului e legat atomic de depunere;
--   confirmarea e legată de rândul exact previzualizat; limita de rată e atomică și mărginită.
-- Ce face (o tranzacție):
--   1. public.instruiri_proiect_setari: coloana ajutor_permis_employee_id (FK employees) = „ajutat de” pe permisul de lucru cu foc (decizia beneficiarului 12.12.2026:
--        „domnului” = supraveghetorul proiectului, „ajutat de” = această setare); drept pe coloană pentru authenticated ca la celelalte câmpuri de configurare.
--   2. public.instruiri_semnatura_asteptare — semnăturile venite prin link, în starea lor (asteptare → confirmata / respinsa / inlocuita), legate de invitația consumată.
--        ESTE singura sursă a „în așteptare” (nu text în hr_semnaturi_electronice); nimeni din clienți nu o citește sau scrie direct. Doar la CONFIRMARE se creează rândul
--        activ în hr_semnaturi_electronice (aceeași cale de fișier), iar cel vechi se dezactivează.
--   3. public.instruiri_semnatura_incercari — jurnalul încercărilor pe linkul public (hash de IP / de token, rezultat) + baza limitei de rată; doar service_role / funcțiile.
--   4. RPC-uri SECURITY DEFINER (proprietar postgres, search_path fix, drept verificat în cod; ordine unică de lock-uri: rând angajat → rând semnătură în așteptare):
--        UTILIZATORI (authenticated): fn_instruiri_invitatie_creeaza (token din 2 × gen_random_uuid(), în BD doar sha256, 48 h, max 5 active pe om),
--          fn_instruiri_semnatura_status (booleeni + id-ul rândului în așteptare), fn_instruiri_semnatura_confirma(id_asteptare) și fn_instruiri_semnatura_respinge(id_asteptare)
--          — se confirmă EXACT rândul previzualizat (dacă între timp a venit alta, rândul e „inlocuita” și confirmarea refuză);
--        FUNCȚIA EDGE PUBLICĂ (EXECUTE doar service_role): fn_instruiri_semnatura_admite (admitere atomică sub limită: 8 / token, 30 / IP, 300 global în 10 minute; sub un lock global unic;
--          peste limită NU se mai scrie nimic → jurnal mărginit), fn_instruiri_semnatura_rezultat (rezultatul încercării), fn_instruiri_invitatie_valideaza (doar citire: angajatul tokenului
--          sau NULL), fn_instruiri_semnatura_depune (UN SINGUR pas atomic: consumă tokenul — o singură folosire — și înregistrează rândul în așteptare; fără „eliberare”);
--        intern (fără EXECUTE pentru clienți): fn_instruiri_poate_semnatura (regula de drept, într-un singur loc).
-- Dreptul (creare / confirmare / respingere): owner, HR cu date personale, superadmin, manager_santier SAU scriitor pe un proiect în ale cărui prezențe din ultimele 30 de zile
--   apare omul (cont nerestrâns = ca peste tot în Execuție).
-- Ce NU face: nu creează bucket / politici de Storage, nu scrie date, nu trimite nimic, nu atinge pontaj_records / executie_proiecte.
-- Revenire: supabase/revenire/20270224a_instruiri_semnaturi_bd_ROLLBACK.sql (refuză dacă există semnături în așteptare / istoric sau jurnal, sau „ajutat de” setat).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270224a_instruiri_semnaturi_bd:' || txid_current() THEN
    RAISE EXCEPTION '20270224a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270224a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270224a: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270224a: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                   AND c.xmin::text = (txid_current() % 4294967296)::text
                   AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted)) THEN
    RAISE EXCEPTION '20270224a: AMPRENTA_GLOBALA_LIPSA (pasul inainte al runnerului lipseste)';
  END IF;
END $pre$;

-- Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie
LOCK TABLE public.instruiri_proiect_setari IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.employees IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF to_regclass('public.instruiri_proiect_setari') IS NULL OR to_regclass('public.instruiri_prezenta') IS NULL OR to_regclass('public.instruiri_zi') IS NULL
     OR to_regclass('public.instruiri_semnatura_invitatii') IS NULL OR to_regclass('public.hr_semnaturi_electronice') IS NULL OR to_regclass('public.profiles') IS NULL
     OR to_regprocedure('public.fn_executie_acces_nerestrans()') IS NULL OR to_regprocedure('public.fn_executie_acces_proprii_scriere()') IS NULL THEN
    RAISE EXCEPTION '20270224a: lipsesc obiectele din 20270223a / HR / Executie';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.instruiri_proiect_setari'::regclass AND attname = 'ajutor_permis_employee_id' AND NOT attisdropped)
     OR to_regclass('public.instruiri_semnatura_incercari') IS NOT NULL OR to_regclass('public.instruiri_semnatura_asteptare') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^fn_instruiri_(invitatie|semnatura|poate_semnatura)') THEN
    RAISE EXCEPTION '20270224a: obiectele exista deja (aplicata?)';
  END IF;
  -- RPC-urile din 20270223a (7) sunt la locul lor
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') <> 7 THEN
    RAISE EXCEPTION '20270224a: asteptate exact cele 7 functii fn_instruiri_* din 20270223a';
  END IF;
END $stare$;

-- 1. „ajutat de” pe permis
ALTER TABLE public.instruiri_proiect_setari ADD COLUMN ajutor_permis_employee_id integer REFERENCES public.employees(id);
COMMENT ON COLUMN public.instruiri_proiect_setari.ajutor_permis_employee_id IS 'Permis de lucru cu foc: persoana de la „ajutat de” (domnului = supraveghetor_employee_id); NULL = rubrica ramane cu linie; 20270224a';
GRANT INSERT (ajutor_permis_employee_id), UPDATE (ajutor_permis_employee_id) ON public.instruiri_proiect_setari TO authenticated;

-- 2. semnăturile venite prin link, în starea lor (proveniență explicită, nu text)
CREATE TABLE public.instruiri_semnatura_asteptare (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_id integer NOT NULL REFERENCES public.employees(id),
  invitatie_id bigint NOT NULL UNIQUE REFERENCES public.instruiri_semnatura_invitatii(id),
  fisier_path text NOT NULL,
  fisier_size_bytes integer NOT NULL,
  width_px integer NOT NULL,
  height_px integer NOT NULL,
  stare text NOT NULL DEFAULT 'asteptare',
  creat_la timestamptz NOT NULL DEFAULT now(),
  decis_de uuid,
  decis_la timestamptz,
  CONSTRAINT instruiri_sem_ast_stare_ck CHECK (stare IN ('asteptare', 'confirmata', 'respinsa', 'inlocuita')),
  CONSTRAINT instruiri_sem_ast_cale_ck CHECK (fisier_path ~ ('^' || employee_id::text || '/[0-9]{4}-[0-9]{2}-[0-9]{2}_[a-f0-9]{8,32}[.]png$')),
  CONSTRAINT instruiri_sem_ast_dim_ck CHECK (fisier_size_bytes BETWEEN 100 AND 307200 AND width_px BETWEEN 200 AND 2000 AND height_px BETWEEN 60 AND 800),
  CONSTRAINT instruiri_sem_ast_decizie_ck CHECK ((stare = 'asteptare') = (decis_la IS NULL))
);
CREATE UNIQUE INDEX instruiri_sem_ast_una_uk ON public.instruiri_semnatura_asteptare (employee_id) WHERE stare = 'asteptare';
ALTER TABLE public.instruiri_semnatura_asteptare ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.instruiri_semnatura_asteptare FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.instruiri_semnatura_asteptare TO service_role;

-- 3. jurnalul încercărilor (baza limitei de rată); „incercare” = admisă, încă fără rezultat
CREATE TABLE public.instruiri_semnatura_incercari (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  la timestamptz NOT NULL DEFAULT now(),
  ip_hash text NOT NULL,
  token_hash text,
  motiv text NOT NULL DEFAULT 'incercare',
  CONSTRAINT instruiri_sem_inc_motiv_ck CHECK (motiv IN ('incercare', 'ok', 'token', 'imagine', 'alta')),
  CONSTRAINT instruiri_sem_inc_ip_ck CHECK (ip_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT instruiri_sem_inc_token_ck CHECK (token_hash IS NULL OR token_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX instruiri_sem_inc_la_ix ON public.instruiri_semnatura_incercari (la);
CREATE INDEX instruiri_sem_inc_ip_ix ON public.instruiri_semnatura_incercari (ip_hash, la);
CREATE INDEX instruiri_sem_inc_token_ix ON public.instruiri_semnatura_incercari (token_hash, la) WHERE token_hash IS NOT NULL;
ALTER TABLE public.instruiri_semnatura_incercari ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.instruiri_semnatura_incercari FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.instruiri_semnatura_incercari TO service_role;

-- 4. RPC-uri
-- regula de drept, într-un singur loc (INTERNĂ: fără EXECUTE pentru clienți; o cheamă celelalte funcții DEFINER)
CREATE FUNCTION public.fn_instruiri_poate_semnatura(p_employee_id integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF auth.uid() IS NULL OR p_employee_id IS NULL THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND (p.is_owner OR p.can_access_personal_data OR p.role = ANY (ARRAY['superadmin', 'manager_santier']))) THEN
    RETURN true;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.instruiri_prezenta pr
                  WHERE pr.employee_id = p_employee_id AND pr.data BETWEEN current_date - 30 AND current_date + 1
                    AND (public.fn_executie_acces_nerestrans() OR pr.proiect_id = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])));
END $fn$;

-- invitația: tokenul se întoarce O SINGURĂ DATĂ; în BD rămâne doar sha256 (2 × uuid v4 = 244 de biți aleatori din generatorul criptografic al serverului)
CREATE FUNCTION public.fn_instruiri_invitatie_creeaza(p_employee_id integer, p_canal text DEFAULT 'telefon') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_token text; v_exp timestamptz := now() + interval '48 hours';
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_canal IS NULL OR p_canal NOT IN ('telefon', 'tableta') THEN
    RAISE EXCEPTION 'canal invalid' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT public.fn_instruiri_poate_semnatura(p_employee_id) THEN
    RAISE EXCEPTION 'fara drept pentru acest angajat' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.employees e WHERE e.id = p_employee_id AND e.active FOR UPDATE;   -- serializează cererile pentru același om (limita de 5)
  IF NOT FOUND THEN
    RAISE EXCEPTION 'angajat inexistent sau inactiv' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF (SELECT count(*) FROM public.instruiri_semnatura_invitatii i WHERE i.employee_id = p_employee_id AND i.folosit_la IS NULL AND i.expira_la > now()) >= 5 THEN
    RAISE EXCEPTION 'prea multe invitatii active pentru acest angajat' USING ERRCODE = 'check_violation';
  END IF;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  INSERT INTO public.instruiri_semnatura_invitatii (employee_id, token_hash, canal, creat_de, expira_la)
  VALUES (p_employee_id, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), p_canal, auth.uid(), v_exp);
  RETURN jsonb_build_object('token', v_token, 'expira_la', v_exp);
END $fn$;

-- starea semnăturilor persoanelor PREZENTE din dosar (booleeni + id-ul rândului în așteptare; fără căi, fără imagini)
CREATE FUNCTION public.fn_instruiri_semnatura_status(p_zi bigint) RETURNS TABLE (employee_id integer, are_activa boolean, asteptare_id bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_proiect bigint; v_data date;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT z.proiect_id, z.data INTO v_proiect, v_data FROM public.instruiri_zi z WHERE z.id = p_zi;
  IF v_proiect IS NULL OR NOT (public.fn_executie_acces_nerestrans() OR v_proiect = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])) THEN
    RAISE EXCEPTION 'dosar inexistent sau fara drept' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
    SELECT pr.employee_id,
           EXISTS (SELECT 1 FROM public.hr_semnaturi_electronice h WHERE h.employee_id = pr.employee_id AND h.activ AND h.deleted_at IS NULL),
           (SELECT a.id FROM public.instruiri_semnatura_asteptare a WHERE a.employee_id = pr.employee_id AND a.stare = 'asteptare')
      FROM public.instruiri_prezenta pr WHERE pr.proiect_id = v_proiect AND pr.data = v_data AND pr.prezent ORDER BY pr.employee_id;
END $fn$;

-- confirmarea umană, legată de rândul EXACT previzualizat: sub lock se verifică că rândul e încă „asteptare”; cel vechi activ se dezactivează, cel nou devine activ
CREATE FUNCTION public.fn_instruiri_semnatura_confirma(p_asteptare_id bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_emp integer; a public.instruiri_semnatura_asteptare%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT x.employee_id INTO v_emp FROM public.instruiri_semnatura_asteptare x WHERE x.id = p_asteptare_id;
  IF v_emp IS NULL OR NOT public.fn_instruiri_poate_semnatura(v_emp) THEN
    RAISE EXCEPTION 'fara drept sau semnatura inexistenta' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.employees e WHERE e.id = v_emp FOR UPDATE;
  SELECT * INTO a FROM public.instruiri_semnatura_asteptare x WHERE x.id = p_asteptare_id FOR UPDATE;
  IF a.stare <> 'asteptare' THEN
    RAISE EXCEPTION 'semnatura nu mai e in asteptare (stare: %); reincarca si verifica din nou', a.stare USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.hr_semnaturi_electronice SET activ = false, modificat_la = now(), observatii = coalesce(observatii, '') || ' | inlocuita prin instruiri-link #' || a.id::text
   WHERE employee_id = a.employee_id AND activ AND deleted_at IS NULL;
  INSERT INTO public.hr_semnaturi_electronice (employee_id, fisier_path, fisier_nume, fisier_size_bytes, fisier_mime, width_px, height_px, activ, observatii, uploadat_de)
  VALUES (a.employee_id, a.fisier_path, substring(a.fisier_path from '[^/]+$'), a.fisier_size_bytes, 'image/png', a.width_px, a.height_px, true,
          'instruiri-link #' || a.id::text || ': confirmata de ' || auth.uid()::text || ' la ' || to_char(now(), 'YYYY-MM-DD HH24:MI'), auth.uid());
  UPDATE public.instruiri_semnatura_asteptare SET stare = 'confirmata', decis_de = auth.uid(), decis_la = now() WHERE id = a.id;
END $fn$;

CREATE FUNCTION public.fn_instruiri_semnatura_respinge(p_asteptare_id bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_emp integer; v_stare text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT x.employee_id INTO v_emp FROM public.instruiri_semnatura_asteptare x WHERE x.id = p_asteptare_id;
  IF v_emp IS NULL OR NOT public.fn_instruiri_poate_semnatura(v_emp) THEN
    RAISE EXCEPTION 'fara drept sau semnatura inexistenta' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.employees e WHERE e.id = v_emp FOR UPDATE;
  SELECT x.stare INTO v_stare FROM public.instruiri_semnatura_asteptare x WHERE x.id = p_asteptare_id FOR UPDATE;
  IF v_stare <> 'asteptare' THEN
    RAISE EXCEPTION 'semnatura nu mai e in asteptare (stare: %)', v_stare USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.instruiri_semnatura_asteptare SET stare = 'respinsa', decis_de = auth.uid(), decis_la = now() WHERE id = p_asteptare_id;
END $fn$;

-- ── pentru funcția edge publică (EXECUTE doar service_role) ──
-- admitere ATOMICĂ sub limită: lock global unic, numărătoare, inserare — în aceeași tranzacție. Peste limită nu se scrie nimic (jurnal mărginit).
-- Întoarce id-ul încercării sau NULL = refuz. Limite în 10 minute: 8 / token, 30 / IP, 300 global. Curățarea > 30 de zile (pe indexul „la”) se face rar (1%).
CREATE FUNCTION public.fn_instruiri_semnatura_admite(p_ip_hash text, p_token_hash text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_id bigint;
BEGIN
  IF p_ip_hash IS NULL OR p_ip_hash !~ '^[0-9a-f]{64}$' OR (p_token_hash IS NOT NULL AND p_token_hash !~ '^[0-9a-f]{64}$') THEN
    RETURN NULL;
  END IF;
  -- UN SINGUR lock (global) serializează numărătoarea și inserarea pentru TOATE cheile: limitele pe IP / token / global sunt exacte; secțiunea e scurtă (3 numărători pe index + 1 inserare)
  PERFORM pg_advisory_xact_lock(hashtextextended('instruiri-semn-admite', 0));
  IF (SELECT count(*) FROM public.instruiri_semnatura_incercari i WHERE i.ip_hash = p_ip_hash AND i.la > now() - interval '10 minutes') >= 30 THEN
    RETURN NULL;
  END IF;
  IF p_token_hash IS NOT NULL AND (SELECT count(*) FROM public.instruiri_semnatura_incercari i WHERE i.token_hash = p_token_hash AND i.la > now() - interval '10 minutes') >= 8 THEN
    RETURN NULL;
  END IF;
  IF (SELECT count(*) FROM public.instruiri_semnatura_incercari i WHERE i.la > now() - interval '10 minutes') >= 300 THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.instruiri_semnatura_incercari (ip_hash, token_hash) VALUES (p_ip_hash, p_token_hash) RETURNING id INTO v_id;
  IF random() < 0.01 THEN
    DELETE FROM public.instruiri_semnatura_incercari WHERE la < now() - interval '30 days';
  END IF;
  RETURN v_id;
END $fn$;

CREATE FUNCTION public.fn_instruiri_semnatura_rezultat(p_id bigint, p_motiv text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_motiv IS NULL OR p_motiv NOT IN ('ok', 'token', 'imagine', 'alta') THEN
    RAISE EXCEPTION 'motiv invalid' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  UPDATE public.instruiri_semnatura_incercari SET motiv = p_motiv WHERE id = p_id AND motiv = 'incercare';
END $fn$;

-- doar CITIRE: angajatul legat de un token valid (necunoscut / expirat / folosit = NULL, același răspuns); fără nicio schimbare de stare
CREATE FUNCTION public.fn_instruiri_invitatie_valideaza(p_token_hash text) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN NULL;
  END IF;
  RETURN (SELECT i.employee_id FROM public.instruiri_semnatura_invitatii i WHERE i.token_hash = p_token_hash AND i.folosit_la IS NULL AND i.expira_la > now());
END $fn$;

-- UN SINGUR pas atomic: consumă tokenul (o singură folosire) ȘI înregistrează rândul în așteptare, legat de invitație; cele în așteptare mai vechi ale omului devin „inlocuita”.
-- NULL = token invalid / expirat / deja folosit (fișierul urcat în prealabil de funcția edge se șterge de ea). Calea trebuie să înceapă cu id-ul angajatului tokenului.
CREATE FUNCTION public.fn_instruiri_semnatura_depune(p_token_hash text, p_cale text, p_marime integer, p_w integer, p_h integer) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_inv bigint; v_emp integer; v_id bigint;
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN NULL;
  END IF;
  SELECT i.id, i.employee_id INTO v_inv, v_emp FROM public.instruiri_semnatura_invitatii i WHERE i.token_hash = p_token_hash;
  IF v_inv IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM public.employees e WHERE e.id = v_emp FOR UPDATE;
  UPDATE public.instruiri_semnatura_invitatii SET folosit_la = now() WHERE id = v_inv AND folosit_la IS NULL AND expira_la > now();
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF p_cale IS NULL OR p_cale !~ ('^' || v_emp::text || '/[0-9]{4}-[0-9]{2}-[0-9]{2}_[a-f0-9]{8,32}[.]png$') OR p_marime IS NULL OR p_marime NOT BETWEEN 100 AND 307200
     OR p_w IS NULL OR p_w NOT BETWEEN 200 AND 2000 OR p_h IS NULL OR p_h NOT BETWEEN 60 AND 800 THEN
    RAISE EXCEPTION 'cale sau dimensiuni invalide' USING ERRCODE = 'invalid_parameter_value';   -- tranzacția se anulează: tokenul NU rămâne consumat
  END IF;
  UPDATE public.instruiri_semnatura_asteptare SET stare = 'inlocuita', decis_la = now() WHERE employee_id = v_emp AND stare = 'asteptare';
  INSERT INTO public.instruiri_semnatura_asteptare (employee_id, invitatie_id, fisier_path, fisier_size_bytes, width_px, height_px)
  VALUES (v_emp, v_inv, p_cale, p_marime, p_w, p_h) RETURNING id INTO v_id;
  RETURN v_id;
END $fn$;

REVOKE ALL ON FUNCTION public.fn_instruiri_poate_semnatura(integer), public.fn_instruiri_invitatie_creeaza(integer, text), public.fn_instruiri_semnatura_status(bigint),
  public.fn_instruiri_semnatura_confirma(bigint), public.fn_instruiri_semnatura_respinge(bigint), public.fn_instruiri_semnatura_admite(text, text),
  public.fn_instruiri_semnatura_rezultat(bigint, text), public.fn_instruiri_invitatie_valideaza(text), public.fn_instruiri_semnatura_depune(text, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_instruiri_invitatie_creeaza(integer, text), public.fn_instruiri_semnatura_status(bigint), public.fn_instruiri_semnatura_confirma(bigint),
  public.fn_instruiri_semnatura_respinge(bigint) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_instruiri_semnatura_admite(text, text), public.fn_instruiri_semnatura_rezultat(bigint, text), public.fn_instruiri_invitatie_valideaza(text),
  public.fn_instruiri_semnatura_depune(text, text, integer, integer, integer) TO service_role;

DO $post$
DECLARE
  v_user regprocedure[] := ARRAY['public.fn_instruiri_invitatie_creeaza(integer,text)'::regprocedure, 'public.fn_instruiri_semnatura_status(bigint)'::regprocedure,
    'public.fn_instruiri_semnatura_confirma(bigint)'::regprocedure, 'public.fn_instruiri_semnatura_respinge(bigint)'::regprocedure];
  v_srv regprocedure[] := ARRAY['public.fn_instruiri_semnatura_admite(text,text)'::regprocedure, 'public.fn_instruiri_semnatura_rezultat(bigint,text)'::regprocedure,
    'public.fn_instruiri_invitatie_valideaza(text)'::regprocedure, 'public.fn_instruiri_semnatura_depune(text,text,integer,integer,integer)'::regprocedure];
  v_int regprocedure := 'public.fn_instruiri_poate_semnatura(integer)'::regprocedure;
  v_p regprocedure;
BEGIN
  FOREACH v_p IN ARRAY v_user || v_srv || v_int LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
       OR has_function_privilege('anon', v_p, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_p AND a.grantee = 0) THEN
      RAISE EXCEPTION '20270224a: postconditie functie % (DEFINER / owner / cale / anon / PUBLIC)', v_p;
    END IF;
  END LOOP;
  FOREACH v_p IN ARRAY v_user LOOP
    IF NOT has_function_privilege('authenticated', v_p, 'EXECUTE') OR NOT has_function_privilege('service_role', v_p, 'EXECUTE') THEN
      RAISE EXCEPTION '20270224a: postconditie drepturi utilizator %', v_p;
    END IF;
  END LOOP;
  FOREACH v_p IN ARRAY v_srv || v_int LOOP
    IF has_function_privilege('authenticated', v_p, 'EXECUTE') THEN
      RAISE EXCEPTION '20270224a: functia % nu trebuie sa fie chemabila de clienti', v_p;
    END IF;
  END LOOP;
  FOREACH v_p IN ARRAY v_srv LOOP
    IF NOT has_function_privilege('service_role', v_p, 'EXECUTE') THEN
      RAISE EXCEPTION '20270224a: functia % trebuie sa fie chemabila de service_role', v_p;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') <> 16 THEN
    RAISE EXCEPTION '20270224a: postconditie: 16 functii fn_instruiri_*';
  END IF;
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname IN ('instruiri_semnatura_incercari', 'instruiri_semnatura_asteptare') AND c.relrowsecurity) <> 2
     OR EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename IN ('instruiri_semnatura_incercari', 'instruiri_semnatura_asteptare'))
     OR has_table_privilege('anon', 'public.instruiri_semnatura_incercari', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
     OR has_table_privilege('authenticated', 'public.instruiri_semnatura_incercari', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
     OR has_table_privilege('anon', 'public.instruiri_semnatura_asteptare', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
     OR has_table_privilege('authenticated', 'public.instruiri_semnatura_asteptare', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') THEN
    RAISE EXCEPTION '20270224a: postconditie tabele noi (RLS fara politici, fara drepturi pentru clienti)';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.instruiri_proiect_setari', 'ajutor_permis_employee_id', 'INSERT, UPDATE')
     OR has_column_privilege('authenticated', 'public.instruiri_proiect_setari', 'nr_permis', 'INSERT, UPDATE')
     OR has_column_privilege('authenticated', 'public.instruiri_proiect_setari', 'nr_pv', 'INSERT, UPDATE') THEN
    RAISE EXCEPTION '20270224a: postconditie drepturi pe coloane la setari';
  END IF;
END $post$;
