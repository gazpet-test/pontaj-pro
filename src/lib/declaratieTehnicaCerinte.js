// Cerințele declarației tehnice pe clasa vehiculului (logica pură, fără Supabase — testabilă). Sursa de adevăr pe server: v_declaratie_tehnica_status.
// Vehiculele peste 3,5 t după categorie (nu după masa_maxima_kg, completată incomplet): taxa de drum pe km, fără rovinietă.
export const TIPURI_FARA_ROVINIETA = Object.freeze(['Camion', 'Cap tractor'])
export const faraRovinieta = catTip => TIPURI_FARA_ROVINIETA.includes(catTip)

export function cerinteAplicabile(st) {
  if (!st) return []
  const arr = []
  const add = (key, label, ok, exp) => arr.push({ key, label, ok: !!ok, exp: exp || null })
  if (st.clasa === 'auto') {
    add('service', 'Service la zi', st.service_ok)
    add('itp', 'ITP', st.itp_ok, st.itp_exp)
    add('rca', 'Asigurare RCA', st.rca_ok, st.rca_exp)
    if (!faraRovinieta(st.cat_tip)) add('rovinieta', 'Rovinietă', st.rovinieta_ok, st.rovinieta_exp)
  } else if (st.clasa === 'tractat') {
    add('itp', 'ITP', st.itp_ok, st.itp_exp)
    add('rca', 'Asigurare RCA', st.rca_ok, st.rca_exp)
  } else if (st.clasa === 'utilaj') {
    add('service', 'Service la zi', st.service_ok)
    if (st.necesita_iscir) add('iscir', 'Autorizație ISCIR', st.iscir_ok, st.iscir_exp)
  }
  return arr
}
