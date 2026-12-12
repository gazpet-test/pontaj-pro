-- Version 20270226120000. NEAPLICAT. Runner: scripts/livrare_migrare.sh --plafon-tranzactie-ms 5000 --amprenta-globala <GLOBAL> --diferente-globale
--   (manifestul .l15.tsv îl generează pregătitorul pe clonă, docs/LIVRARE_L15_V2.md §5; garda de livrare e în $pre$, ca la 20270225a).
-- 20270226a_instruiri_trimitere_nas — Instruiri zilnice, E4: baza de date pentru trimiterea PDF-ului pe mail (Resend) + alertele de dimineață + coada NAS.
--   Planul, fișa de securitate a–e și ordinea de livrare: docs/executie/INSTRUIRI_E4.md. Edge-ul „instruiri-trimite” se publică separat, de coordonator, după „da” Răzvan; cronul vine în 20270226b.
-- Ce face (o tranzacție):
--   1. public.instruiri_zi: + trimitere_stare ('netrimis' → 'in_curs' → 'trimis' / 'esuat' / 'necunoscut'), trimitere_pornita_la, trimitere_eroare, trimitere_id_extern (id Resend);
--        CHECK: trimitere_stare = 'trimis' <=> status = 'trimis'. Revendicarea (netrimis → in_curs) e UN singur UPDATE condiționat: două execuții paralele nu trimit de două ori.
--   2. public.instruiri_proiect_setari: + folder_nas (numele folderului proiectului în Proiecte_in_Executie; NULL = proiectul nu se copiază pe NAS), format validat (fără separatori de cale / „..”).
--   3. public.instruiri_alerte — alertele de 08:30 / 08:50 către MP (o singură dată pe proiect / zi / tip: UNIQUE + revendicare atomică).
--   3b. public.instruiri_zi: + nas_incercari / nas_ultima_incercare / nas_eroare (coada NAS rotește: un dosar eșuat / sărit nu mai blochează dosarele de după el).
--      TRIMITEREA AUTOMATĂ pornește doar pentru dosare confirmate de MP-ul, șeful de șantier sau owner-ul proiectului (confirmat_de); orice alt scriitor poate confirma dosarul (regula din E3), dar trimiterea rămâne manuală („Trimite acum”).
--   4. RPC-uri SECURITY DEFINER (proprietar postgres, search_path fix):
--        service_role (edge-ul automat și workerul NAS): fn_instruiri_trimitere_de_facut / _revendica / _rezultat / _expira, fn_instruiri_alerte_de_facut / fn_instruiri_alerta_revendica / _rezultat,
--          fn_instruiri_nas_de_facut / fn_instruiri_nas_marcheaza. REGULILE DE TIMP stau AICI (nu în client): trimitere automată doar în ziua dosarului, ≥ 5 minute după confirmare și ÎNAINTE de 09:00
--          ora României; alerte 08:30–08:50 și 08:50–09:00, luni–sâmbătă, doar pe proiectele pornite fără dosar confirmat.
--        authenticated (butonul „Trimite acum”): fn_instruiri_trimite_manual_revendica — drept de scriere pe proiect, dosar confirmat, nu „in_curs” / „trimis”; după 09:00 cere confirmare explicită.
--        Calea PDF-ului trebuie să fie EXACT „<proiect>/instruiri/<data>/instruiri_<data>_<sufix>.pdf” (verificată în SQL și, la consumator, încă o dată): altfel nu se atașează și nu se copiază.
--   (Cronul pg_cron „instruiri_trimite” se programează într-o migrare SEPARATĂ, 20270226b, DUPĂ publicarea edge-ului „instruiri-trimite”: ordinea din docs/executie/INSTRUIRI_E4.md.)
-- Ce NU face: nu trimite nimic, nu scrie date de proiect, nu atinge executie_proiecte / pontaj / bucketuri; nu creează secrete.
-- Revenire: supabase/revenire/20270226a_instruiri_trimitere_nas_ROLLBACK.sql (refuză dacă există alerte, trimiteri începute sau folder_nas setat).
DO $pre$
DECLARE v_plafon text;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR current_setting('gazpet.livrare_migrare', true) IS DISTINCT FROM '20270226a_instruiri_trimitere_nas:' || txid_current() THEN
    RAISE EXCEPTION '20270226a: garda start invalida (fara marcajul runnerului din aceasta tranzactie)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_db_role_setting s, unnest(s.setconfig) c WHERE lower(c) LIKE 'gazpet.livrare_migrare=%') THEN
    RAISE EXCEPTION '20270226a: armare persistenta refuzata';
  END IF;
  IF current_setting('transaction_isolation') IS DISTINCT FROM 'read committed' OR current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION '20270226a: necesita PG17 si READ COMMITTED';
  END IF;
  SELECT setting || '/' || source INTO v_plafon FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout';
  IF v_plafon IS DISTINCT FROM '5000/session' OR current_setting('gazpet.plafon_tranzactie', true) IS DISTINCT FROM '5000:' || txid_current() THEN
    RAISE EXCEPTION '20270226a: PLAFON_TRANZACTIE lipsa: % (cerut 5000/session pus de runner)', coalesce(v_plafon, 'lipsa');
  END IF;
  PERFORM set_config('lock_timeout', '100ms', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = pg_my_temp_schema() AND c.relkind = 'r' AND c.relname ~ '^ag_ina_[0-9a-f]{16}$'
                   AND c.xmin::text = (txid_current() % 4294967296)::text
                   AND EXISTS (SELECT 1 FROM pg_locks l WHERE l.relation = c.oid AND l.pid = pg_backend_pid() AND l.granted)) THEN
    RAISE EXCEPTION '20270226a: AMPRENTA_GLOBALA_LIPSA (pasul inainte al runnerului lipseste)';
  END IF;
END $pre$;

-- Lock-urile, ÎNAINTEA verificărilor de stare (L14); statice, câte unul pe linie
LOCK TABLE public.instruiri_zi IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.instruiri_proiect_setari IN ACCESS EXCLUSIVE MODE NOWAIT;
LOCK TABLE public.executie_proiecte IN SHARE ROW EXCLUSIVE MODE NOWAIT;

DO $stare$
BEGIN
  IF to_regclass('public.instruiri_zi') IS NULL OR to_regclass('public.instruiri_proiect_setari') IS NULL OR to_regclass('public.executie_proiecte') IS NULL OR to_regclass('public.profiles') IS NULL
     OR to_regprocedure('public.fn_instruiri_confirma_zi(bigint,text,text)') IS NULL
     OR to_regprocedure('public.fn_executie_acces_nerestrans()') IS NULL OR to_regprocedure('public.fn_executie_acces_proprii_scriere()') IS NULL THEN
    RAISE EXCEPTION '20270226a: lipsesc obiectele din 20270223a / 20270224a / 20270225a';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.instruiri_zi'::regclass AND attname IN ('trimitere_stare', 'trimitere_pornita_la', 'trimitere_eroare', 'trimitere_id_extern') AND NOT attisdropped)
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.instruiri_proiect_setari'::regclass AND attname = 'folder_nas' AND NOT attisdropped)
     OR to_regclass('public.instruiri_alerte') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^fn_instruiri_(trimitere|trimite_manual|alert|nas|cale_pdf|destinatari)') THEN
    RAISE EXCEPTION '20270226a: obiectele exista deja (aplicata?)';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') <> 16 THEN
    RAISE EXCEPTION '20270226a: asteptate exact cele 16 functii fn_instruiri_* din 20270223a + 20270224a';
  END IF;
  IF EXISTS (SELECT 1 FROM public.instruiri_zi WHERE status = 'trimis') THEN
    RAISE EXCEPTION '20270226a: exista dosare deja „trimis” (inainte de coloanele de trimitere): de reconciliat manual';
  END IF;
END $stare$;

-- 1. starea trimiterii pe dosar
ALTER TABLE public.instruiri_zi
  ADD COLUMN trimitere_stare text NOT NULL DEFAULT 'netrimis',
  ADD COLUMN trimitere_pornita_la timestamptz,
  ADD COLUMN trimitere_eroare text,
  ADD COLUMN trimitere_id_extern text,
  ADD CONSTRAINT instruiri_zi_trimitere_stare_ck CHECK (trimitere_stare IN ('netrimis', 'in_curs', 'trimis', 'esuat', 'necunoscut')),
  ADD CONSTRAINT instruiri_zi_trimitere_coerent_ck CHECK ((trimitere_stare = 'trimis') = (status = 'trimis')),
  ADD CONSTRAINT instruiri_zi_trimitere_curs_ck CHECK (trimitere_stare <> 'in_curs' OR trimitere_pornita_la IS NOT NULL);
CREATE INDEX instruiri_zi_trimitere_ix ON public.instruiri_zi (confirmat_la) WHERE status = 'confirmat' AND trimitere_stare IN ('netrimis', 'in_curs');
ALTER TABLE public.instruiri_zi ADD COLUMN nas_incercari integer NOT NULL DEFAULT 0, ADD COLUMN nas_ultima_incercare timestamptz, ADD COLUMN nas_eroare text;
COMMENT ON COLUMN public.instruiri_zi.trimitere_stare IS 'Trimiterea PDF-ului pe mail: netrimis -> in_curs (revendicat) -> trimis / esuat / necunoscut (necunoscut NU se retrimite orbeste); 20270226a';

-- 2. folderul NAS al proiectului (în Proiecte_in_Executie); NULL = fără copiere pe NAS
ALTER TABLE public.instruiri_proiect_setari
  ADD COLUMN folder_nas text,
  ADD CONSTRAINT instruiri_setari_folder_nas_ck CHECK (folder_nas IS NULL OR (length(folder_nas) BETWEEN 1 AND 120 AND folder_nas = btrim(folder_nas)
    AND folder_nas ~ '^[A-Za-z0-9ĂÂÎȘȚăâîșț][A-Za-z0-9ĂÂÎȘȚăâîșț ._()+&,-]*$' AND folder_nas !~ '[.][.]'));
COMMENT ON COLUMN public.instruiri_proiect_setari.folder_nas IS 'Numele folderului proiectului in Proiecte_in_Executie (un singur nivel; „instruiri zilnice” se adauga de worker); NULL = nu se copiaza pe NAS; 20270226a';
GRANT INSERT (folder_nas), UPDATE (folder_nas) ON public.instruiri_proiect_setari TO authenticated;

-- 3. alertele de dimineață către MP (o singură dată pe proiect / zi / tip)
CREATE TABLE public.instruiri_alerte (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proiect_id bigint NOT NULL REFERENCES public.executie_proiecte(id),
  data date NOT NULL,
  tip text NOT NULL,
  stare text NOT NULL DEFAULT 'in_curs',
  creat_la timestamptz NOT NULL DEFAULT now(),
  trimis_la timestamptz,
  catre text[],
  eroare text,
  CONSTRAINT instruiri_alerte_uk UNIQUE (proiect_id, data, tip),
  CONSTRAINT instruiri_alerte_tip_ck CHECK (tip IN ('0830', '0850')),
  CONSTRAINT instruiri_alerte_stare_ck CHECK (stare IN ('in_curs', 'trimis', 'esuat', 'necunoscut')),
  CONSTRAINT instruiri_alerte_trimis_ck CHECK ((stare = 'trimis') = (trimis_la IS NOT NULL))
);
ALTER TABLE public.instruiri_alerte ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.instruiri_alerte FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.instruiri_alerte TO service_role;

-- 4. funcții interne (fără EXECUTE pentru clienți): forma căii PDF-ului și destinatarii (profilurile MP / șef de șantier ale proiectului)
CREATE FUNCTION public.fn_instruiri_cale_pdf_ok(p_proiect bigint, p_data date, p_cale text) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT coalesce(p_cale ~ ('^' || p_proiect::text || '/instruiri/' || to_char(p_data, 'YYYY-MM-DD') || '/instruiri_' || to_char(p_data, 'YYYY-MM-DD') || '_[a-z0-9]+[.]pdf$'), false)
$fn$;

CREATE FUNCTION public.fn_instruiri_destinatari(p_proiect bigint, p_doar_mp boolean) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT coalesce((SELECT array_agg(DISTINCT lower(btrim(pr.email)) ORDER BY lower(btrim(pr.email)))
                     FROM public.profiles pr JOIN public.executie_proiecte p ON p.id = p_proiect
                    WHERE pr.employee_id IS NOT NULL
                      AND (pr.employee_id = p.mp_employee_id OR (NOT p_doar_mp AND pr.employee_id = p.sef_santier_employee_id))
                      AND length(btrim(pr.email)) <= 254 AND btrim(pr.email) ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'), ARRAY[]::text[])
$fn$;

-- rolurile (MP / șef de șantier) fără profil cu email valid SAU nesetate pe proiect: dacă lista nu e goală, trimiterea nu pleacă (se cer AMBII destinatari; aceeași persoană pe ambele roluri = o singură adresă)
CREATE FUNCTION public.fn_instruiri_destinatari_lipsa(p_proiect bigint, p_doar_mp boolean) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT coalesce(array_remove(ARRAY[
    CASE WHEN p.mp_employee_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.employee_id = p.mp_employee_id AND length(btrim(pr.email)) <= 254 AND btrim(pr.email) ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$') THEN 'MP' END,
    CASE WHEN NOT p_doar_mp AND (p.sef_santier_employee_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.employee_id = p.sef_santier_employee_id AND length(btrim(pr.email)) <= 254 AND btrim(pr.email) ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$')) THEN 'sef de santier' END
  ], NULL), ARRAY[]::text[])
    FROM public.executie_proiecte p WHERE p.id = p_proiect
$fn$;

-- 5. trimiterea PDF-ului: ce e de făcut ACUM (regulile de timp stau aici: ziua dosarului, >= 5 minute după confirmare, înainte de 09:00 ora României)
CREATE FUNCTION public.fn_instruiri_trimitere_de_facut(p_acum timestamptz)
RETURNS TABLE (zi_id bigint, proiect_id bigint, data date, pdf_path text, cale_ok boolean, proiect_nume text, destinatari text[], lipsa text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT z.id, z.proiect_id, z.data, z.pdf_path, public.fn_instruiri_cale_pdf_ok(z.proiect_id, z.data, z.pdf_path), p.nume, public.fn_instruiri_destinatari(z.proiect_id, false), public.fn_instruiri_destinatari_lipsa(z.proiect_id, false)
    FROM public.instruiri_zi z JOIN public.executie_proiecte p ON p.id = z.proiect_id
   WHERE z.status = 'confirmat' AND z.trimitere_stare = 'netrimis' AND z.pdf_path IS NOT NULL
     AND z.data = (p_acum AT TIME ZONE 'Europe/Bucharest')::date
     AND (p_acum AT TIME ZONE 'Europe/Bucharest')::time < time '09:00'
     AND z.confirmat_la <= p_acum
     AND (z.confirmat_la <= p_acum - interval '5 minutes'   -- de regula: cel putin 5 minute dupa confirmare
          OR ((z.confirmat_la AT TIME ZONE 'Europe/Bucharest')::date = z.data AND (z.confirmat_la AT TIME ZONE 'Europe/Bucharest')::time >= time '08:54' AND (z.confirmat_la AT TIME ZONE 'Europe/Bucharest')::time < time '08:59'))   -- planul beneficiarului: confirmare tarzie (08:54 <= confirmare < 08:59, in ziua dosarului) => trimitere la prima rulare (cronul ruleaza la minute intregi: nu exista altfel o rulare cu 5 minute dupa si inainte de 09:00)
     AND EXISTS (SELECT 1 FROM public.profiles c WHERE c.id = z.confirmat_de AND (c.is_owner OR (c.employee_id IS NOT NULL AND c.employee_id IN (p.mp_employee_id, p.sef_santier_employee_id))))
   ORDER BY z.id
$fn$;

-- revendicarea: UN singur UPDATE condiționat (aceleași reguli de timp) — doi executanți în paralel: unul singur primește rândul; rândul întors are datele CITITE DUPĂ revendicare
-- (calea PDF, proiect, destinatari), ca trimiterea să folosească exact ce a validat revendicarea, nu lista veche; zero rânduri = nu a revendicat
CREATE FUNCTION public.fn_instruiri_trimitere_revendica(p_zi bigint, p_acum timestamptz)
RETURNS TABLE (zi_id bigint, proiect_id bigint, data date, pdf_path text, cale_ok boolean, proiect_nume text, destinatari text[], lipsa text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_p bigint; v_d date; v_pdf text; v_nume text;
BEGIN
  UPDATE public.instruiri_zi z SET trimitere_stare = 'in_curs', trimitere_pornita_la = now(), trimitere_eroare = NULL, updated_at = now()
   WHERE z.id = p_zi AND z.status = 'confirmat' AND z.trimitere_stare = 'netrimis' AND z.pdf_path IS NOT NULL
     AND z.data = (p_acum AT TIME ZONE 'Europe/Bucharest')::date
     AND (p_acum AT TIME ZONE 'Europe/Bucharest')::time < time '09:00'
     AND z.confirmat_la <= p_acum
     AND (z.confirmat_la <= p_acum - interval '5 minutes'   -- de regula: cel putin 5 minute dupa confirmare
          OR ((z.confirmat_la AT TIME ZONE 'Europe/Bucharest')::date = z.data AND (z.confirmat_la AT TIME ZONE 'Europe/Bucharest')::time >= time '08:54' AND (z.confirmat_la AT TIME ZONE 'Europe/Bucharest')::time < time '08:59'))   -- planul beneficiarului: confirmare tarzie (08:54 <= confirmare < 08:59, in ziua dosarului) => trimitere la prima rulare (cronul ruleaza la minute intregi: nu exista altfel o rulare cu 5 minute dupa si inainte de 09:00)
     AND EXISTS (SELECT 1 FROM public.profiles c JOIN public.executie_proiecte p ON p.id = z.proiect_id WHERE c.id = z.confirmat_de AND (c.is_owner OR (c.employee_id IS NOT NULL AND c.employee_id IN (p.mp_employee_id, p.sef_santier_employee_id))))
  RETURNING z.proiect_id, z.data, z.pdf_path INTO v_p, v_d, v_pdf;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT p.nume INTO v_nume FROM public.executie_proiecte p WHERE p.id = v_p;
  RETURN QUERY SELECT p_zi, v_p, v_d, v_pdf, public.fn_instruiri_cale_pdf_ok(v_p, v_d, v_pdf), v_nume, public.fn_instruiri_destinatari(v_p, false), public.fn_instruiri_destinatari_lipsa(v_p, false);
END $fn$;

-- rezultatul (întoarce starea efectiv scrisă, NULL dacă a fost refuzat): doar dintr-o trimitere „in_curs”; „trimis” trece dosarul în status „trimis”; dacă dosarul nu mai e „confirmat” (anulat între timp) rezultatul e „necunoscut” (mailul poate fi plecat)
CREATE FUNCTION public.fn_instruiri_trimitere_rezultat(p_zi bigint, p_stare text, p_catre text[], p_id_extern text, p_eroare text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_status text; v_t text; v_rez text;
BEGIN
  IF p_stare IS NULL OR p_stare NOT IN ('trimis', 'esuat', 'necunoscut') THEN
    RAISE EXCEPTION 'stare invalida' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT z.status, z.trimitere_stare INTO v_status, v_t FROM public.instruiri_zi z WHERE z.id = p_zi FOR UPDATE;
  IF NOT FOUND OR v_t <> 'in_curs' THEN RETURN NULL; END IF;
  v_rez := p_stare;
  IF p_stare = 'trimis' AND v_status = 'confirmat' AND p_catre IS NOT NULL AND cardinality(p_catre) > 0 THEN
    UPDATE public.instruiri_zi SET status = 'trimis', trimis_la = now(), trimis_catre = p_catre, trimitere_stare = 'trimis', trimitere_id_extern = left(p_id_extern, 200), trimitere_eroare = NULL, updated_at = now() WHERE id = p_zi;
  ELSIF p_stare = 'trimis' THEN
    v_rez := 'necunoscut';
    UPDATE public.instruiri_zi SET trimitere_stare = 'necunoscut', trimitere_id_extern = left(p_id_extern, 200), trimitere_eroare = 'mail plecat, dar dosarul nu mai e confirmat sau lista de destinatari e goala: verifica in Resend', updated_at = now() WHERE id = p_zi;
  ELSE
    UPDATE public.instruiri_zi SET trimitere_stare = p_stare, trimitere_eroare = left(coalesce(p_eroare, 'fara detalii'), 500), trimitere_id_extern = left(p_id_extern, 200), updated_at = now() WHERE id = p_zi;
  END IF;
  RETURN v_rez;   -- starea EFECTIV înregistrată (poate fi „necunoscut” deși apelantul a cerut „trimis”); NULL = refuzat
END $fn$;

-- „in_curs” fără răspuns > 15 minute (funcție căzută la mijloc) → „necunoscut”: NU se retrimite orbește, omul verifică în Resend / Trimise
CREATE FUNCTION public.fn_instruiri_trimitere_expira(p_acum timestamptz) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE n1 integer; n2 integer;
BEGIN
  UPDATE public.instruiri_zi SET trimitere_stare = 'necunoscut', trimitere_eroare = 'fara raspuns in 15 minute: mailul poate fi plecat, verifica in Resend', updated_at = now()
   WHERE trimitere_stare = 'in_curs' AND trimitere_pornita_la < p_acum - interval '15 minutes';
  GET DIAGNOSTICS n1 = ROW_COUNT;
  UPDATE public.instruiri_alerte SET stare = 'necunoscut', eroare = 'fara raspuns in 15 minute' WHERE stare = 'in_curs' AND creat_la < p_acum - interval '15 minutes';
  GET DIAGNOSTICS n2 = ROW_COUNT;
  RETURN n1 + n2;
END $fn$;

-- 6. alertele: proiectele pornite, fără dosar confirmat / trimis în ziua de azi, în ferestrele 08:30–08:50 (tip 0830) și 08:50–09:00 (tip 0850), luni–sâmbătă; către MP
CREATE FUNCTION public.fn_instruiri_alerte_de_facut(p_acum timestamptz)
RETURNS TABLE (proiect_id bigint, proiect_nume text, data date, tip text, destinatari text[], lipsa text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT p.id, p.nume, l.zi, t.tip, public.fn_instruiri_destinatari(p.id, true), public.fn_instruiri_destinatari_lipsa(p.id, true)
    FROM public.executie_proiecte p
    JOIN public.instruiri_proiect_setari s ON s.proiect_id = p.id AND s.instruiri_active
   CROSS JOIN LATERAL (SELECT (p_acum AT TIME ZONE 'Europe/Bucharest') AS loc, (p_acum AT TIME ZONE 'Europe/Bucharest')::date AS zi) l
   CROSS JOIN (VALUES ('0830'::text, time '08:30', time '08:50'), ('0850'::text, time '08:50', time '09:00')) AS t (tip, de_la, pana_la)
   WHERE extract(isodow FROM l.zi) BETWEEN 1 AND 6 AND l.loc::time >= t.de_la AND l.loc::time < t.pana_la
     AND p.mp_employee_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.instruiri_zi z WHERE z.proiect_id = p.id AND z.data = l.zi AND z.status IN ('confirmat', 'trimis'))
     AND NOT EXISTS (SELECT 1 FROM public.instruiri_alerte a WHERE a.proiect_id = p.id AND a.data = l.zi AND a.tip = t.tip)
   ORDER BY p.id, t.tip
$fn$;

-- revendicarea alertei: întoarce rândul (id alertă + destinatari / roluri lipsă) CITIT DUPĂ revendicare, ca edge-ul să trimită către MP-ul de ACUM, nu către cel din lista veche; zero rânduri = nu a revendicat
CREATE FUNCTION public.fn_instruiri_alerta_revendica(p_proiect bigint, p_data date, p_tip text, p_acum timestamptz)
RETURNS TABLE (alerta_id bigint, proiect_id bigint, proiect_nume text, data date, tip text, destinatari text[], lipsa text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_id bigint;
BEGIN
  INSERT INTO public.instruiri_alerte (proiect_id, data, tip)
  SELECT d.proiect_id, d.data, d.tip FROM public.fn_instruiri_alerte_de_facut(p_acum) d WHERE d.proiect_id = p_proiect AND d.data = p_data AND d.tip = p_tip
  ON CONFLICT ON CONSTRAINT instruiri_alerte_uk DO NOTHING
  RETURNING instruiri_alerte.id INTO v_id;
  IF v_id IS NULL THEN RETURN; END IF;
  RETURN QUERY SELECT v_id, p.id, p.nume, p_data, p_tip, public.fn_instruiri_destinatari(p.id, true), public.fn_instruiri_destinatari_lipsa(p.id, true) FROM public.executie_proiecte p WHERE p.id = p_proiect;
END $fn$;

CREATE FUNCTION public.fn_instruiri_alerta_rezultat(p_id bigint, p_stare text, p_catre text[], p_eroare text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_stare IS NULL OR p_stare NOT IN ('trimis', 'esuat', 'necunoscut') THEN
    RAISE EXCEPTION 'stare invalida' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  UPDATE public.instruiri_alerte SET stare = p_stare, trimis_la = CASE WHEN p_stare = 'trimis' THEN now() END, catre = p_catre, eroare = left(p_eroare, 500)
   WHERE id = p_id AND stare = 'in_curs';
  IF NOT FOUND THEN RETURN NULL; END IF;   -- refuzat (ex.: expirat între timp în „necunoscut”): apelantul NU raportează „trimis”
  RETURN p_stare;
END $fn$;

-- 7. coada NAS: dosare confirmate / trimise cu PDF, încă necopiate, ale căror proiecte AU folder_nas (fără folder = nu intră în coadă, deci nu blochează pe nimeni); un dosar încercat în ultimele 10 minute
--    așteaptă (rotație: cele neîncercate / cele mai vechi încercate primele) — un eșec persistent nu mai înfometează dosarele de după el
CREATE FUNCTION public.fn_instruiri_nas_de_facut(p_limit integer)
RETURNS TABLE (zi_id bigint, proiect_id bigint, data date, pdf_path text, cale_ok boolean, folder_nas text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
  SELECT z.id, z.proiect_id, z.data, z.pdf_path, public.fn_instruiri_cale_pdf_ok(z.proiect_id, z.data, z.pdf_path), s.folder_nas
    FROM public.instruiri_zi z JOIN public.instruiri_proiect_setari s ON s.proiect_id = z.proiect_id AND s.folder_nas IS NOT NULL
   WHERE z.pdf_path IS NOT NULL AND NOT z.nas_synced AND z.status IN ('confirmat', 'trimis')
     AND (z.nas_ultima_incercare IS NULL OR z.nas_ultima_incercare < now() - interval '10 minutes')
   ORDER BY coalesce(z.nas_ultima_incercare, '-infinity'::timestamptz), z.id LIMIT greatest(1, least(coalesce(p_limit, 20), 100))
$fn$;

-- marcarea e legată de calea PDF-ului copiat (dacă dosarul ar avea alt PDF, nu se marchează) și întoarce false când nu a marcat nimic
CREATE FUNCTION public.fn_instruiri_nas_marcheaza(p_zi bigint, p_pdf_path text, p_nas_path text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  IF p_nas_path IS NULL OR btrim(p_nas_path) = '' OR length(p_nas_path) > 500 OR p_pdf_path IS NULL OR btrim(p_pdf_path) = '' THEN
    RAISE EXCEPTION 'cale invalida' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  UPDATE public.instruiri_zi SET nas_synced = true, nas_path = p_nas_path, nas_salvat_la = now(), nas_eroare = NULL, updated_at = now()
   WHERE id = p_zi AND pdf_path = p_pdf_path AND NOT nas_synced AND status IN ('confirmat', 'trimis')
     -- destinatia copiata trebuie sa fie CEA CURENTA a proiectului: p_nas_path = <radacina>/<folder_nas>/instruiri zilnice/<fisier>; daca setarea folder_nas s-a schimbat intre listare si marcare, NU se marcheaza (dosarul ramane in coada pentru folderul curent)
     AND EXISTS (SELECT 1 FROM public.instruiri_proiect_setari s WHERE s.proiect_id = instruiri_zi.proiect_id AND s.folder_nas IS NOT NULL AND split_part(p_nas_path, '/', 2) = s.folder_nas AND split_part(p_nas_path, '/', 3) = 'instruiri zilnice');
  RETURN FOUND;
END $fn$;

-- esec / sarire: se notează încercarea (rotația cozii) și motivul, vizibil pe dosar; nu atinge dosarele deja copiate
CREATE FUNCTION public.fn_instruiri_nas_esec(p_zi bigint, p_eroare text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
BEGIN
  UPDATE public.instruiri_zi SET nas_incercari = nas_incercari + 1, nas_ultima_incercare = now(), nas_eroare = left(coalesce(p_eroare, 'fara detalii'), 300)
   WHERE id = p_zi AND NOT nas_synced;
  RETURN FOUND;
END $fn$;

-- 8. butonul „Trimite acum” (utilizator cu drept de scriere pe proiect): dosar confirmat, trimitere netrimisă / eșuată; în afara ferestrei (după 09:00 sau altă zi) cere confirmare explicită
CREATE FUNCTION public.fn_instruiri_trimite_manual_revendica(p_zi bigint, p_confirma_tarziu boolean)
RETURNS TABLE (zi_id bigint, proiect_id bigint, data date, pdf_path text, cale_ok boolean, proiect_nume text, destinatari text[], lipsa text[], tarziu boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE v_proiect bigint; v_data date; v_pdf text; v_tarziu boolean; v_acum timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'identitate lipsa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT z.proiect_id INTO v_proiect FROM public.instruiri_zi z WHERE z.id = p_zi;
  IF v_proiect IS NULL OR NOT (public.fn_executie_acces_nerestrans() OR v_proiect = ANY (public.fn_executie_acces_proprii_scriere()::bigint[])) THEN
    RAISE EXCEPTION 'dosar inexistent sau fara drept' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT z.data, z.pdf_path INTO v_data, v_pdf FROM public.instruiri_zi z
   WHERE z.id = p_zi AND z.status = 'confirmat' AND z.trimitere_stare IN ('netrimis', 'esuat') AND z.pdf_path IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'dosarul nu e confirmat sau trimiterea e deja in curs / facuta / cu rezultat necunoscut' USING ERRCODE = 'check_violation';
  END IF;
  -- ora se citeste DUPA obtinerea lock-ului, cu clock_timestamp() (now() = inceputul tranzactiei: un apel pornit inainte de 09:00 si deblocat dupa 09:00 ar fi considerat „nu tarziu”)
  v_acum := clock_timestamp();
  v_tarziu := NOT (v_data = (v_acum AT TIME ZONE 'Europe/Bucharest')::date AND (v_acum AT TIME ZONE 'Europe/Bucharest')::time < time '09:00');
  IF v_tarziu AND NOT coalesce(p_confirma_tarziu, false) THEN
    RAISE EXCEPTION 'trimitere dupa 09:00 (sau in alta zi): cere confirmare explicita' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE public.instruiri_zi z SET trimitere_stare = 'in_curs', trimitere_pornita_la = v_acum, trimitere_eroare = NULL, updated_at = now() WHERE z.id = p_zi;
  RETURN QUERY SELECT p_zi, v_proiect, v_data, v_pdf, public.fn_instruiri_cale_pdf_ok(v_proiect, v_data, v_pdf),
                      (SELECT p.nume FROM public.executie_proiecte p WHERE p.id = v_proiect), public.fn_instruiri_destinatari(v_proiect, false), public.fn_instruiri_destinatari_lipsa(v_proiect, false), v_tarziu;
END $fn$;

REVOKE ALL ON FUNCTION public.fn_instruiri_cale_pdf_ok(bigint, date, text), public.fn_instruiri_destinatari(bigint, boolean), public.fn_instruiri_destinatari_lipsa(bigint, boolean) FROM PUBLIC, anon, authenticated, service_role;   -- interne: doar funcțiile DEFINER de mai jos le chemă
REVOKE ALL ON FUNCTION public.fn_instruiri_trimitere_de_facut(timestamptz), public.fn_instruiri_trimitere_revendica(bigint, timestamptz), public.fn_instruiri_trimitere_rezultat(bigint, text, text[], text, text),
  public.fn_instruiri_trimitere_expira(timestamptz), public.fn_instruiri_alerte_de_facut(timestamptz), public.fn_instruiri_alerta_revendica(bigint, date, text, timestamptz),
  public.fn_instruiri_alerta_rezultat(bigint, text, text[], text), public.fn_instruiri_nas_de_facut(integer), public.fn_instruiri_nas_marcheaza(bigint, text, text), public.fn_instruiri_nas_esec(bigint, text),
  public.fn_instruiri_trimite_manual_revendica(bigint, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_instruiri_trimitere_de_facut(timestamptz), public.fn_instruiri_trimitere_revendica(bigint, timestamptz), public.fn_instruiri_trimitere_rezultat(bigint, text, text[], text, text),
  public.fn_instruiri_trimitere_expira(timestamptz), public.fn_instruiri_alerte_de_facut(timestamptz), public.fn_instruiri_alerta_revendica(bigint, date, text, timestamptz),
  public.fn_instruiri_alerta_rezultat(bigint, text, text[], text), public.fn_instruiri_nas_de_facut(integer), public.fn_instruiri_nas_marcheaza(bigint, text, text), public.fn_instruiri_nas_esec(bigint, text),
  public.fn_instruiri_trimite_manual_revendica(bigint, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.fn_instruiri_trimite_manual_revendica(bigint, boolean) TO authenticated;

DO $post$
DECLARE
  v_srv regprocedure[] := ARRAY['public.fn_instruiri_trimitere_de_facut(timestamptz)'::regprocedure, 'public.fn_instruiri_trimitere_revendica(bigint,timestamptz)'::regprocedure,
    'public.fn_instruiri_trimitere_rezultat(bigint,text,text[],text,text)'::regprocedure, 'public.fn_instruiri_trimitere_expira(timestamptz)'::regprocedure,
    'public.fn_instruiri_alerte_de_facut(timestamptz)'::regprocedure, 'public.fn_instruiri_alerta_revendica(bigint,date,text,timestamptz)'::regprocedure,
    'public.fn_instruiri_alerta_rezultat(bigint,text,text[],text)'::regprocedure, 'public.fn_instruiri_nas_de_facut(integer)'::regprocedure, 'public.fn_instruiri_nas_marcheaza(bigint,text,text)'::regprocedure,
    'public.fn_instruiri_nas_esec(bigint,text)'::regprocedure];
  v_int regprocedure[] := ARRAY['public.fn_instruiri_cale_pdf_ok(bigint,date,text)'::regprocedure, 'public.fn_instruiri_destinatari(bigint,boolean)'::regprocedure, 'public.fn_instruiri_destinatari_lipsa(bigint,boolean)'::regprocedure];
  v_usr regprocedure := 'public.fn_instruiri_trimite_manual_revendica(bigint,boolean)'::regprocedure;
  v_p regprocedure;
BEGIN
  FOREACH v_p IN ARRAY v_srv || v_int || v_usr LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_p AND p.prosecdef AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=public, pg_temp'])
       OR has_function_privilege('anon', v_p, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_p AND a.grantee = 0) THEN
      RAISE EXCEPTION '20270226a: postconditie functie % (DEFINER / owner / cale / anon / PUBLIC)', v_p;
    END IF;
  END LOOP;
  FOREACH v_p IN ARRAY v_srv LOOP
    IF NOT has_function_privilege('service_role', v_p, 'EXECUTE') OR has_function_privilege('authenticated', v_p, 'EXECUTE') THEN
      RAISE EXCEPTION '20270226a: functia % trebuie sa fie chemabila DOAR de service_role', v_p;
    END IF;
  END LOOP;
  FOREACH v_p IN ARRAY v_int LOOP
    IF has_function_privilege('authenticated', v_p, 'EXECUTE') OR has_function_privilege('service_role', v_p, 'EXECUTE') THEN
      RAISE EXCEPTION '20270226a: functia interna % nu trebuie sa fie chemabila de clienti', v_p;
    END IF;
  END LOOP;
  IF NOT has_function_privilege('authenticated', v_usr, 'EXECUTE') OR NOT has_function_privilege('service_role', v_usr, 'EXECUTE') THEN
    RAISE EXCEPTION '20270226a: butonul „Trimite acum” trebuie sa fie chemabil de authenticated';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'fn\_instruiri\_%') <> 30 THEN
    RAISE EXCEPTION '20270226a: postconditie: 30 functii fn_instruiri_*';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.instruiri_alerte'::regclass) OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'instruiri_alerte')
     OR has_table_privilege('anon', 'public.instruiri_alerte', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
     OR has_table_privilege('authenticated', 'public.instruiri_alerte', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') OR NOT has_table_privilege('service_role', 'public.instruiri_alerte', 'SELECT, INSERT, UPDATE') THEN
    RAISE EXCEPTION '20270226a: postconditie instruiri_alerte (RLS fara politici, doar service_role)';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.instruiri_proiect_setari', 'folder_nas', 'INSERT, UPDATE')
     OR has_column_privilege('authenticated', 'public.instruiri_zi', 'trimitere_stare', 'UPDATE') OR has_column_privilege('authenticated', 'public.instruiri_zi', 'nas_synced', 'UPDATE')
     OR has_column_privilege('anon', 'public.instruiri_proiect_setari', 'folder_nas', 'INSERT, UPDATE') THEN
    RAISE EXCEPTION '20270226a: postconditie drepturi pe coloane';
  END IF;
END $post$;
