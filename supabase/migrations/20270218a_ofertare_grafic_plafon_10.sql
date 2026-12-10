-- Version 20270218120000. NEAPLICAT. Se aplică într-o singură tranzacție (psql -v ON_ERROR_STOP=1 -f), cu acordul owner-ului.
-- 20270218a_ofertare_grafic_plafon_10 — Ofertare: graficul automat, plafonul MAXIM pe cerere 5 $ → 10 $ (decizia owner-ului 10.12.2026: „Ridicăm plafonul
--   cererii”, după testul Șincai–Balda, cererea 2, oprită la 4,13 $ fără grafic: fiecare rundă de întrebări costă ~1,2 $).
-- Ce face (doar o constrângere, nimic altceva):
--   public.ofertare_grafic_coada: constrângerea ofertare_grafic_coada_plafon_ck (> 0 și ≤ 5) → (> 0 și ≤ 10), același nume (DROP + ADD).
-- Ce NU face: implicitul plafon_usd rămâne 5; ofertare_grafic_porneste rămâne cu limita ≤ 5 la pornire (o cerere nouă are tot 5 $); plafonul pe apel
--   (rezervat_usd ≤ 2) neschimbat; nu scrie date. Ridicarea plafonului unei cereri anume (peste 5) e un UPDATE separat, cu acordul owner-ului.
-- Workerul: worker/grafic-automat/cost.mjs PLAFON_CERERE_USD 5 → 10 (în același PR); limita efectivă = min(plafon_usd al cererii, 10).
-- Refuz (nimic schimbat): constrângerea nu e exact cea din 20270215a (expresie + validată); ocupat = 55P03 (NOWAIT).
-- IZO_PORTI: neatins — doar tabela ofertare_grafic_coada; nimic izo_* / executie_* / storage.
-- Revenire: supabase/revenire/20270218a_ofertare_grafic_plafon_10_ROLLBACK.sql (refuză dacă există o cerere cu plafon_usd > 5).
BEGIN;
SET LOCAL lock_timeout = '100ms';
SET LOCAL statement_timeout = '5000ms';
LOCK TABLE public.ofertare_grafic_coada IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $pre$
BEGIN
  IF (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ofertare_grafic_coada'::regclass
        AND k.conname = 'ofertare_grafic_coada_plafon_ck' AND k.convalidated
        AND pg_get_constraintdef(k.oid) = 'CHECK (((plafon_usd > (0)::numeric) AND (plafon_usd <= (5)::numeric)))') <> 1 THEN
    RAISE EXCEPTION '20270218a: constrangerea de plafon nu e cea din 20270215a (plafon_usd <= 5); nimic schimbat';
  END IF;
END $pre$;
ALTER TABLE public.ofertare_grafic_coada DROP CONSTRAINT ofertare_grafic_coada_plafon_ck;
ALTER TABLE public.ofertare_grafic_coada ADD CONSTRAINT ofertare_grafic_coada_plafon_ck CHECK (plafon_usd > 0 AND plafon_usd <= 10);
DO $post$
BEGIN
  IF (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ofertare_grafic_coada'::regclass
        AND k.conname = 'ofertare_grafic_coada_plafon_ck' AND k.convalidated
        AND pg_get_constraintdef(k.oid) = 'CHECK (((plafon_usd > (0)::numeric) AND (plafon_usd <= (10)::numeric)))') <> 1 THEN
    RAISE EXCEPTION '20270218a: postconditie esuata';
  END IF;
END $post$;
COMMIT;
