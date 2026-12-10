-- Revenire pentru 20270218a_ofertare_grafic_plafon_10: plafonul maxim pe cerere 10 $ → 5 $ (starea din 20270215a).
-- Refuză (nimic schimbat) dacă există o cerere cu plafon_usd > 5: întâi se coboară plafonul acelor cereri, cu acordul owner-ului.
-- IZO_PORTI: neatins — doar tabela ofertare_grafic_coada.
BEGIN;
SET LOCAL lock_timeout = '100ms';
SET LOCAL statement_timeout = '5000ms';
LOCK TABLE public.ofertare_grafic_coada IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $pre$
BEGIN
  IF (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ofertare_grafic_coada'::regclass
        AND k.conname = 'ofertare_grafic_coada_plafon_ck' AND k.convalidated
        AND pg_get_constraintdef(k.oid) = 'CHECK (((plafon_usd > (0)::numeric) AND (plafon_usd <= (10)::numeric)))') <> 1 THEN
    RAISE EXCEPTION '20270218a revenire: constrangerea de plafon nu e cea din 20270218a (plafon_usd <= 10, validata); nimic schimbat';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ofertare_grafic_coada WHERE plafon_usd > 5) THEN
    RAISE EXCEPTION '20270218a revenire: exista cereri cu plafon_usd peste 5 $; nimic schimbat';
  END IF;
END $pre$;
ALTER TABLE public.ofertare_grafic_coada DROP CONSTRAINT ofertare_grafic_coada_plafon_ck;
ALTER TABLE public.ofertare_grafic_coada ADD CONSTRAINT ofertare_grafic_coada_plafon_ck CHECK (plafon_usd > 0 AND plafon_usd <= 5);
COMMIT;
