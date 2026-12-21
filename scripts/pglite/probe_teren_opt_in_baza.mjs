// Baza comuna a probelor locale pentru 20270307b (Probe teren: deschiderea opt-in pentru rolul teren): PGlite 0.4.x (PostgreSQL 17.5), NU
// atinge nicio baza reala. Porneste de la baza caii ERP (scripts/pglite/portal_erp_baza.mjs: postgres NOSUPERUSER, rolurile Supabase,
// securizarea reala, F1a + F1c prin runner) + 20270307a prin runner, apoi:
//   * functiile de acces REALE, extrase textual din migrari (L25: nu rescrise de mana): Executie (20261209a: fn_executie_acces_nerestrans_cont,
//     fn_executie_acces_lista_cont, fn_executie_acces_nerestrans; 20261213a: fn_executie_acces_proprii_citire), Ofertare (20260912:
//     fn_are_acces_ofertare), cu drepturile lor;
//   * scheletul supabase/tests/20270307b_probe_teren_opt_in_schelet.sql (tabelele Probe de dinaintea E1, politicile de productie);
//   * migrarile Probe REALE prin runner: 20261114a (E1) si 20261115a (E2a); apoi partea 2 a scheletului (politicile 20270118a).
import { ROOT, citeste, caRunner, bazaF1c, aplicaMig as aplicaErp, fixturaPG as fixturaErp } from './portal_erp_baza.mjs'

export { ROOT, citeste, caRunner }
export const NUME = '20270307b_probe_teren_opt_in_teren', NUME_REV = NUME + '_ROLLBACK'
export const F_MIG = `supabase/migrations/${NUME}.sql`, F_REV = `supabase/revenire/${NUME_REV}.sql`
export const MIG = citeste(F_MIG), REV = citeste(F_REV)
export const SCHELET = citeste('supabase/tests/20270307b_probe_teren_opt_in_schelet.sql')
export const M1114 = citeste('supabase/migrations/20261114a_probe_teren.sql'), M1115 = citeste('supabase/migrations/20261115a_probe_teren_faze.sql')
const parti = SCHELET.split(/^-- === PARTEA (?:1B|2) ===.*$/m)
if (parti.length !== 3) throw new Error('scheletul 20270307b: marcajele PARTEA 1B / PARTEA 2 lipsesc')
export const [S1, S1B, S2] = parti

// [inceput, sfarsit] — textul de la `inceput` pana la (inclusiv) `sfarsit`; inceputul exact o data
export function felie(text, inceput, sfarsit) {
  const i = text.indexOf(inceput)
  if (i < 0 || text.indexOf(inceput, i + 1) >= 0) throw new Error('extragere: inceputul nu e unic: ' + inceput.slice(0, 80))
  const j = text.indexOf(sfarsit, i)
  if (j < 0) throw new Error('extragere: lipseste sfarsitul dupa ' + inceput.slice(0, 80))
  return text.slice(i, j + sfarsit.length)
}
export const linie = (text, inceput) => {
  const l = text.split('\n').filter(x => x.startsWith(inceput))
  if (l.length !== 1) throw new Error('extragere: linia nu e unica: ' + inceput)
  return l[0]
}
const M1209 = citeste('supabase/migrations/20261209a_executie_acces_proiect.sql')
const M1213 = citeste('supabase/migrations/20261213a_executie_acces_proiect_perf.sql')
const M0912 = citeste('supabase/migrations/20260912_ofertare_acces_fara_parametru.sql')
export const FUNCTII_ACCES = [
  felie(M1209, 'CREATE FUNCTION public.fn_executie_acces_nerestrans_cont(p_profile uuid)', '$f$;'),
  felie(M1209, 'CREATE FUNCTION public.fn_executie_acces_lista_cont(p_profile uuid, p_scriere boolean)', '$f$;'),
  felie(M1209, 'CREATE FUNCTION public.fn_executie_acces_nerestrans() RETURNS boolean', '$f$;'),
  linie(M1209, 'REVOKE ALL ON FUNCTION public.fn_executie_acces_nerestrans() FROM'),
  linie(M1209, 'REVOKE ALL ON FUNCTION public.fn_executie_acces_nerestrans_cont(uuid) FROM'),
  linie(M1209, 'REVOKE ALL ON FUNCTION public.fn_executie_acces_lista_cont(uuid, boolean) FROM'),
  linie(M1209, 'GRANT EXECUTE ON FUNCTION public.fn_executie_acces_nerestrans() TO'),
  felie(M1213, 'CREATE FUNCTION public.fn_executie_acces_proprii_citire() RETURNS bigint[]', '$f$;'),
  linie(M1213, 'REVOKE ALL ON FUNCTION public.fn_executie_acces_proprii_citire() FROM'),
  linie(M1213, 'GRANT EXECUTE ON FUNCTION public.fn_executie_acces_proprii_citire() TO'),
  felie(M0912, 'CREATE OR REPLACE FUNCTION public.fn_are_acces_ofertare()', '$fn$;'),
  linie(M0912, 'REVOKE EXECUTE ON FUNCTION public.fn_are_acces_ofertare() FROM PUBLIC;'),
  linie(M0912, 'REVOKE EXECUTE ON FUNCTION public.fn_are_acces_ofertare() FROM anon;'),
  linie(M0912, 'GRANT EXECUTE ON FUNCTION public.fn_are_acces_ofertare() TO authenticated, service_role;'),
].join('\n')

// baza: ERP (F1a + F1c + 20270307a) + functiile de acces + scheletul + 20261114a + 20261115a (+ datele probei, fara 20270307b)
export async function bazaProbe(dateIdentitati = '', dateProbe = '') {
  const db = await bazaF1c(dateIdentitati)
  await aplicaErp(db)
  await db.exec('RESET ROLE')
  await db.exec(S1)
  await db.exec('SET search_path = public, pg_temp')
  await db.exec(FUNCTII_ACCES)
  await db.exec('RESET search_path')
  await db.exec(S1B)
  await caRunner(db, '20261114a_probe_teren', M1114)
  await caRunner(db, '20261115a_probe_teren_faze', M1115)
  await db.exec('RESET ROLE')
  await db.exec(S2)
  if (dateProbe) await db.exec(dateProbe)
  return db
}
export const aplicaMig = (db, text = MIG, o) => caRunner(db, NUME, text, o)
export const revino = (db, text = REV, o) => caRunner(db, NUME_REV, text, o)
// migrarea fara postconditii (pentru mutanti: comportamentul, nu poarta)
export const faraPost = text => text.slice(0, text.indexOf('-- --- 6. Postconditii'))

// Fixture pentru un cluster PostgreSQL 17 REAL si EFEMER (scripts/portal/test_probe_concurenta_pg17.sh), rulat ca superuser: aceleasi obiecte
// si date ca proba PGlite, livrate ca runnerul (tranzactie READ COMMITTED, marcaj legat de txid).
const runner = (nume, text) => ['BEGIN ISOLATION LEVEL READ COMMITTED;', `SELECT set_config('gazpet.livrare_migrare', '${nume}:' || txid_current(), true);`,
  text, 'COMMIT;'].join('\n')
export function fixturaPG(dateIdentitati, dateProbe, mig = MIG) {
  return [fixturaErp(dateIdentitati), S1, 'SET search_path = public, pg_temp;', FUNCTII_ACCES, 'RESET search_path;', S1B,
    runner('20261114a_probe_teren', M1114), runner('20261115a_probe_teren_faze', M1115), S2, dateProbe, runner(NUME, mig)].join('\n')
}
