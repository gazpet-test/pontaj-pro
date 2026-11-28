// Baza PGlite pentru proba migrării 20270118a (TKT-2026-0349): schema falsă supabase/tests/20270118a_probe_oferta_tronsoane_schelet.sql + obiectele
// REALE, extrase textual din migrările lor (nu rescrise de mână, L25): fn_are_acces_ofertare() din 20260912, politicile probe_oferte din 20261004b,
// probe_teren_drept / probe_teren_referinta_exista / probe_teren_oferta_guard (+ trigger-ul pe probe_oferte) / probe_teren_protejeaza (+ triggerele pe
// probe_calcule și, r4, pe probe_log_executie), cele 5 politici probe_calc_teren_* și blocul de drepturi $pt_acl_20261114a$ din 20261114a. Folosit de
// scripts/pglite/test_probe_oferta_tronsoane_local.mjs (și de nimic altceva). NU atinge nicio bază reală.
import { readFileSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const citeste = rel => readFileSync(join(ROOT, rel), 'utf8').replace(/\r/g, '')

// [început, sfârșit] — textul de la `inceput` până la (inclusiv) `sfarsit`, căutat după el; exact o apariție a începutului
function felie(text, inceput, sfarsit) {
  const i = text.indexOf(inceput)
  if (i < 0 || text.indexOf(inceput, i + 1) >= 0) throw new Error('extragere: începutul nu e unic: ' + inceput.slice(0, 80))
  const j = text.indexOf(sfarsit, i)
  if (j < 0) throw new Error('extragere: lipsește sfârșitul după ' + inceput.slice(0, 80))
  return text.slice(i, j + sfarsit.length)
}
const linie = (text, inceput) => {
  const l = text.split('\n').filter(x => x.startsWith(inceput))
  if (l.length !== 1) throw new Error('extragere: linia nu e unică: ' + inceput)
  return l[0]
}

export function obiecteReale() {
  const m0912 = citeste('supabase/migrations/20260912_ofertare_acces_fara_parametru.sql')
  const m1004 = citeste('supabase/migrations/20261004b_rls_ofertare_preturi_oferte.sql')
  const m1114 = citeste('supabase/migrations/20261114a_probe_teren.sql')
  const acces = felie(m0912, 'CREATE OR REPLACE FUNCTION public.fn_are_acces_ofertare()', '$fn$;') + '\n'
    + ['REVOKE EXECUTE ON FUNCTION public.fn_are_acces_ofertare() FROM PUBLIC;', 'REVOKE EXECUTE ON FUNCTION public.fn_are_acces_ofertare() FROM anon;',
      'GRANT EXECUTE ON FUNCTION public.fn_are_acces_ofertare() TO authenticated, service_role;'].map(l => linie(m0912, l)).join('\n')
  const politiciOferte = ['sel', 'ins', 'upd', 'del'].map(s => {
    const l = linie(m1004, `  EXECUTE 'CREATE POLICY probe_oferte_rls_${s} ON public.probe_oferte `).trim()
    return l.slice("EXECUTE '".length, -"';".length) + ';'
  }).join('\n')
  const teren = [
    felie(m1114, 'CREATE FUNCTION public.probe_teren_drept(', '$pt_drept_20261114a$;'),
    felie(m1114, 'CREATE FUNCTION public.probe_teren_referinta_exista(', '$pt_oferta_20261114a$;'),
    felie(m1114, 'CREATE FUNCTION public.probe_teren_oferta_guard()', 'END $pt_oferta_guard_20261114a$;'),
    felie(m1114, 'CREATE TRIGGER probe_oferte_teren_guard ', 'EXECUTE FUNCTION public.probe_teren_oferta_guard();'),
    felie(m1114, 'CREATE FUNCTION public.probe_teren_protejeaza()', 'END $pt_protejeaza_20261114a$;'),
    linie(m1114, 'CREATE TRIGGER probe_calc_teren_guard '),
    // (r4) garda jurnalului (append-only, doar ca proprietarul lui probe_teren_scrie = postgres): cascada din funcția DEFINER ar trece de ea
    linie(m1114, 'CREATE TRIGGER probe_log_teren_guard '),
    ...['citire', 'filtru', 'insert', 'update', 'delete'].map(s => linie(m1114, `CREATE POLICY probe_calc_teren_${s} ON public.probe_calcule `)),
    felie(m1114, 'DO $pt_acl_20261114a$', 'END $pt_acl_20261114a$;'),
  ].join('\n')
  return { acces, politiciOferte, teren }
}

export const SCHELET = () => citeste('supabase/tests/20270118a_probe_oferta_tronsoane_schelet.sql')

// conturile probei
export const U = {
  OWNER: '00000000-0000-0000-0000-0000000000a1', OF: '00000000-0000-0000-0000-0000000000a2', OF2: '00000000-0000-0000-0000-0000000000a3',
  TEREN: '00000000-0000-0000-0000-0000000000a4', STRAIN: '00000000-0000-0000-0000-0000000000a5',
}
// datele: diametre (10″ / 12″), configurații (LMF100 = referința, un ansamblu cu spor, una pe apă), calcule și oferte VECHI (cu un singur calc_id),
// o ofertă fără calcul, un calcul de proiect (Execuție) pornit în teren
export const DATE = `
INSERT INTO public.profiles (id, name, is_owner) VALUES ('${U.OWNER}', 'OWNER', true), ('${U.OF}', 'OFERTARE', false), ('${U.OF2}', 'OFERTARE 2', false),
  ('${U.TEREN}', 'TEREN', false), ('${U.STRAIN}', 'STRAIN', false);
INSERT INTO public.user_module_access (profile_id, module, access_level) VALUES ('${U.OF}', 'ofertare', 'editor'), ('${U.OF2}', 'ofertare', 'admin'),
  ('${U.TEREN}', 'probe_teren', 'editor'), ('${U.STRAIN}', 'executie', 'admin');
INSERT INTO public.executie_proiecte (id, nume, cod_intern) VALUES (1, 'PROIECT TEST', 'TEST-1');
INSERT INTO public.probe_diametre (id, dn_label, diametru_extern_mm, ordine) VALUES (1, 'DN250', 273.1, 1), (2, 'DN300', 323.9, 2), (3, 'DN100', 114.3, 3);
INSERT INTO public.probe_configuratii (id, cod, denumire, tip_fluid, presiune_max_bar, debit_mc_min, consum_motorina_l_h, tarif_lei_h, tarif_lei_mc, spor_pct, categorie_transport) VALUES
  (1, 'LMF100', 'LMF 100', 'aer', 50, 7, 20, 750, NULL, 0, 'V1'),
  (2, 'C2B15', '2 compresoare + B15', 'aer', 100, 14, 40, 1500, NULL, 10, 'V2'),
  (3, 'APA1', 'Pompa apa', 'apa', 200, NULL, 10, NULL, 12, 0, 'V1');
INSERT INTO public.probe_calcule (id, proiect_id, tip_fluid, dn_id, lungime_m, presiune_bar, config_id, v_conducta_mc, durata_total_h, status) VALUES
  (101, NULL, 'aer', 1, 1000, 6, 1, 58.58, 3, 'planificata'),
  (102, NULL, 'apa', 3, 500, 40, 3, 5.13, 1, 'planificata'),
  (103, NULL, 'aer', 2, 800, 36, 1, 65.92, 6, 'planificata'),
  (201, 1, 'aer', 1, 2000, 10, 1, 117.15, 5, 'planificata');
SELECT setval(pg_get_serial_sequence('public.probe_calcule', 'id'), 1000);
INSERT INTO public.probe_oferte (id, calc_id, nr_oferta, data_oferta, client, proba_lei, transport_lei, status) VALUES
  (1, 101, 'PP-2026-001', DATE '2026-11-01', 'Client A', 7000, 300, 'draft'),
  (2, 102, 'PP-2026-002', DATE '2026-11-02', 'Client B', 61.56, 0, 'trimisa'),
  (3, NULL, 'PP-2026-003', DATE '2026-11-03', 'Client C', 0, 0, 'draft');
SELECT setval(pg_get_serial_sequence('public.probe_oferte', 'id'), 100);`

// schema falsă + obiectele reale (+ datele, la cerere) pe o bază PGlite nouă
export async function construiesteBaza(PGlite, { date = true } = {}) {
  const db = await PGlite.create()
  const o = obiecteReale()
  await db.exec(SCHELET())
  await db.exec(o.acces)
  await db.exec(o.politiciOferte)
  await db.exec(o.teren)
  if (date) await db.exec(DATE)
  return db
}
