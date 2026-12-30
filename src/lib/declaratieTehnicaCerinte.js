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
  // 20270321a (D11): service_ok NULL = scadența nu se poate calcula (utilaj pe trepte fără ore cunoscute) — „nu se știe”, nu „la zi”
  if (st.service_ok === null) {
    const s = arr.find(c => c.key === 'service')
    if (s) { s.label = 'Service: ore necunoscute (de verificat)'; s.necunoscut = true }
  }
  return arr
}

// A152 (decizia owner-ului 18.12.2026, varianta B): rovinieta veche (expirată / pe cale să expire) a unui Camion / Cap tractor nu mai e alertă —
// vehiculul plătește taxa de drum pe km. Documentul rămâne în istoric, cu o etichetă neutră. Doar când AMBELE sunt cunoscute: tipul documentului
// e „Rovinietă” și categoria vehiculului e Camion / Cap tractor; o categorie necunoscută lasă alerta (nu ascundem ce nu putem verifica, L18).
const normTipDoc = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
export function rovinietaNeaplicabila(tipDocNume, activ) {
  if (normTipDoc(tipDocNume) !== 'rovinieta') return false
  return faraRovinieta(activ?.logistica_categorii?.tip ?? activ?.cat_tip ?? null)
}
