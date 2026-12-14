// Logistică — active scoase temporar din uz (nefuncționale / în service) și alertele lor.
// O singură definiție (L19), folosită de: Documente flotă (listă + KPI + secțiunea Alerte), lista de documente din
// pagina utilajului, butonul / panoul „Alerte” din Logistică și Administrator → Alerte (flotă).
//
// Sursa: coloana existentă logistica_active.stare. CHECK-ul din BD (logistica_active_stare_check) permite
// 'Functional' | 'Nefunctional' | 'In service'; 'In_service' și 'Service' sunt variante vechi pe care ecranul le
// afișează deja ca „În service” și le tratăm la fel. Orice altă valoare (inclusiv lipsă) = activ în uz → alertele rămân.

export const STARI_STATIONAR = new Set(['nefunctional', 'in service', 'in_service', 'service'])   // aceeași listă în SQL: v_kpi_logistica (20270222a), test de paritate

// true doar pentru un activ cunoscut, marcat nefuncțional sau în service
export function activStationar(activ) {
  if (!activ || typeof activ.stare !== 'string') return false
  return STARI_STATIONAR.has(activ.stare.trim().toLowerCase())
}

// Statusul afișat al unui document: la un activ staționar, „expirat / expiră” devine „stationar”
// (etichetă neutră, nu roșu). Un document în regulă rămâne „ok”.
export function statusDocumentActiv(status, activ) {
  if (status === 'ok' || status == null) return status
  return activStationar(activ) ? 'stationar' : status
}

// Alertele din v_logistica_alerte_globale (revizii, telemetrie, scadențe) fără cele ale activelor staționare.
// Alertele fără asset_id sau cu un activ pe care nu-l avem în listă rămân (nu ascundem ce nu putem verifica).
export function filtreazaAlerteActiveStationare(alerte, active) {
  if (!Array.isArray(alerte)) return []
  const stationare = new Set((active || []).filter(activStationar).map(a => String(a.id)))
  if (stationare.size === 0) return alerte
  return alerte.filter(a => a?.asset_id == null || !stationare.has(String(a.asset_id)))
}
