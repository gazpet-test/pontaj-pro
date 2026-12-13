BEGIN;
LOCK TABLE public.porti_registru, public.porti_stare, public.porti_jurnal IN ACCESS EXCLUSIVE MODE;
DO $do$ BEGIN
 IF EXISTS (SELECT 1 FROM public.porti_stare) OR EXISTS (SELECT 1 FROM public.porti_jurnal)
 OR (SELECT count(*) FROM public.porti_registru) <> 7
 OR EXISTS (SELECT 1 FROM public.porti_registru WHERE NOT activ OR descriere IS NOT NULL OR (functie, modul) NOT IN (('fn_izo_porti_lipsa','izometrie'), ('fn_izo_porti_e3_lipsa','izometrie'), ('fn_izo_porti_e3b_lipsa','izometrie'), ('fn_izo_porti_e4_lipsa','izometrie'), ('fn_izo_porti_e4b_lipsa','izometrie'), ('fn_portal_porti_lipsa','portal'), ('fn_portal_porti_lipsa_1b','portal'))) THEN RAISE EXCEPTION 'Rollback refuzat: exista stare, istoric sau configuratie modificata'; END IF;
END $do$;
DROP VIEW public.v_porti_alerte;
DROP FUNCTION public.fn_porti_verifica(), public.fn_porti_rosii_toate();
DROP TABLE public.porti_jurnal, public.porti_stare, public.porti_registru;
COMMIT;