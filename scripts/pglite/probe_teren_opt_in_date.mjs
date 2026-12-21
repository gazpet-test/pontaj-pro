// Datele probei 20270307b (identitati sintetice, fara date personale reale), comune probei PGlite, depanarii si fixture-ului PG17.
// ---- identitati sintetice (fara date personale reale) ----
export const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const P = { O1: u(500), E1: u(501), V1: u(502), R1: u(503), OF: u(504), N1: u(505), H1: u(506),
  T1: u(520), T2: u(521), TI: u(522), TB: u(523), TV: u(524), TR: u(525), TA: u(526) }
// [cheie, fisa, nume fisa, rol profil, owner, conturi_tip, cont teren?]
export const CONTURI = [
  ['O1', 500, 'PROP UNU', 'superadmin', true, 'erp', false], ['E1', 501, 'ERP EDITOR', 'manager', false, 'erp', false],
  ['V1', 502, 'ERP VIEWER', 'manager', false, 'erp', false], ['R1', 503, 'ERP RESTRANS', 'manager', false, 'erp', false],
  ['OF', 504, 'ERP OFERTARE', 'manager', false, 'erp', false], ['N1', 505, 'ERP FARA MODUL', 'manager', false, 'erp', false],
  ['H1', 506, 'HR UNU', 'hr', false, 'erp', false],
  ['T1', 520, 'TEREN ACTIV', 'teren', false, 'teren', true], ['T2', 521, 'TEREN FARA MODUL', 'teren', false, 'teren', true],
  ['TI', 522, 'TEREN INCETAT', 'teren', false, 'teren', true], ['TB', 523, 'TEREN BANAT', 'teren', false, 'teren', true],
  ['TV', 524, 'TEREN VIEWER', 'teren', false, 'teren', true], ['TR', 525, 'TEREN RESTRANS', 'teren', false, 'teren', true],
  ['TA', 526, 'TEREN AUTENTIFICAT', 'teren', false, 'teren', true]]
export const MODUL = { E1: 'editor', V1: 'viewer', R1: 'editor', OF: 'editor', T1: 'editor', TI: 'editor', TB: 'editor', TV: 'viewer', TR: 'admin', TA: 'editor' }
export const DATE_IDENTITATI = `
INSERT INTO public.employees (id, name, active, termination_date, telefon, data_nasterii, cnp) VALUES
  ${CONTURI.map(([, e, n]) => `(${e}, '${n}', true, NULL, NULL, NULL, NULL)`).join(',\n  ')};
INSERT INTO auth.users (id, email, banned_until) SELECT x, 'u' || right(x::text, 4) || '@proba.local', NULL FROM unnest(ARRAY[
  ${Object.values(P).map(x => `'${x}'`).join(',')}]::uuid[]) x;
INSERT INTO public.profiles (id, name, role, is_owner, employee_id, tip_cont) VALUES
  ${CONTURI.map(([k, e, , r, o]) => `('${P[k]}', '${k}', '${r}', ${o}, ${e}, NULL)`).join(',\n  ')};
INSERT INTO public.conturi_tip (auth_user_id, tip) VALUES ${CONTURI.map(([k, , , , , t]) => `('${P[k]}', '${t}')`).join(', ')};
INSERT INTO public.conturi_teren (auth_user_id, employee_id, stare) VALUES
  ${CONTURI.filter(c => c[6]).map(([k, e]) => `('${P[k]}', ${e}, 'activ')`).join(', ')};
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${P.H1}', 'hr', 'editor'), ('${P.OF}', 'ofertare', 'editor'),
  ${Object.entries(MODUL).map(([k, n]) => `('${P[k]}', 'probe_teren', '${n}')`).join(', ')};
INSERT INTO public.executie_proiecte (id, nume, cod_intern, activ) VALUES (50, 'LUCRARE A', 'LA', true), (51, 'LUCRARE B', 'LB', true),
  (52, 'LUCRARE C INCHISA', 'LC', false), (53, 'LUCRARE D', 'LD', true);`
export const DATE_PROBE = `
INSERT INTO public.executie_acces_proiect (profile_id, proiect_id, nivel) VALUES ('${P.R1}', 50, 'editor'), ('${P.TR}', 50, 'citire');
INSERT INTO public.executie_tronsoane (id, proiect_id, cod, denumire, ordine) VALUES (60, 50, 'T2', 'TRONSON DOI', 2), (61, 50, 'T1', 'TRONSON UNU', 1),
  (62, 51, 'T1', 'TRONSON UNIC', 1), (63, 53, 'T1', 'TRONSON D', NULL);
INSERT INTO public.logistica_active (id, cod_intern, nr_inmatriculare, marca, model, norma_consum, ore_functionare_actuale) VALUES
  (70, 'C-02', NULL, 'Atlas', 'XAS', 12, 1000), (71, 'C-01', NULL, 'Kaeser', 'M50', 10, 500), (72, NULL, 'PH-01-ABC', NULL, NULL, NULL, NULL);
INSERT INTO public.contracte_terti (id, numar_contract, denumire, partener_text) VALUES (80, 'CT-1', 'CONTRACT UNU', 'PARTENER A'), (81, NULL, 'CONTRACT DOI', NULL);
INSERT INTO public.probe_calcule (id, proiect_id, tronson_id, tip_fluid, dn_id, lungime_m, presiune_bar, config_id, status, beneficiar_tip, created_by) VALUES
  (90, 50, 61, 'aer', 1, 100, 6, 1, 'planificata', 'gazpet', '${P.O1}'),
  (91, 51, 62, 'apa', 1, 100, 6, 1, 'planificata', 'gazpet', '${P.O1}'),
  (92, 50, 60, 'aer', 1, 100, 6, 1, 'finalizata', 'gazpet', '${P.O1}'),
  (93, 53, NULL, 'apa', 1, 100, 6, 1, 'planificata', NULL, '${P.O1}');
UPDATE public.probe_calcule SET beneficiar_tip = NULL WHERE id = 93;
SELECT setval(pg_get_serial_sequence('public.probe_calcule', 'id'), 1000);
INSERT INTO public.probe_oferte (id, calc_id, nr_oferta, client) VALUES (85, 93, 'PP-1', 'CLIENT A'), (86, NULL, 'PP-2', NULL);
INSERT INTO public.probe_log_executie (calc_id, ora_citire, presiune_citita_bar) VALUES (92, now() - interval '3 hours', 6.1), (92, now() - interval '1 hours', 6.0);
-- (Jakarinos r1 P1) o proba pneumatica in executie cu citiri de utilaje la limitele fazelor: raportul pe faze citeste probe_log_utilaje
INSERT INTO public.probe_calcule (id, proiect_id, tronson_id, tip_fluid, dn_id, lungime_m, presiune_bar, config_id, status, beneficiar_tip, created_by,
  ora_start, faza_curenta) VALUES (94, 51, 62, 'aer', 1, 100, 6, 1, 'in_executie', 'gazpet', '${P.O1}', now() - interval '5 hours', 'uscare');
INSERT INTO public.probe_exec_utilaje (calc_id, active_id, rol, ora_start, ore_bord_start, poza_start_path, ora_stop, ore_bord_stop, poza_stop_path,
  motiv_oprire, creat_de, faza_start, faza_stop) VALUES
  (94, 70, 'compresor', now() - interval '5 hours', 1000, 'teren/94/a.jpg', NULL, NULL, NULL, NULL, '${P.O1}', 'pistonare', NULL),
  (94, 71, 'booster', now() - interval '5 hours', 500, 'teren/94/b.jpg', now() - interval '3 hours', 502, 'teren/94/c.jpg', 'terminat', '${P.O1}', 'pistonare', 'pistonare');
INSERT INTO public.probe_log_executie (calc_id, ora_citire, presiune_citita_bar, faza, limita_faza) VALUES
  (94, now() - interval '5 hours', 1.0, 'pistonare', true), (94, now() - interval '3 hours', 2.0, 'uscare', true);
INSERT INTO public.probe_log_utilaje (log_id, active_id, ore_bord, poza_path)
  SELECT l.id, 70, CASE WHEN l.faza = 'pistonare' THEN 1000 ELSE 1002.5 END, 'teren/94/l' || l.id || '.jpg' FROM public.probe_log_executie l WHERE l.calc_id = 94;`

