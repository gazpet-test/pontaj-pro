// echipeVizibilitate.js — O SINGURĂ regulă pentru cine vede fila „👥 Echipe” din Execuție (bara de file + ecranul).
// Azi: DOAR owner-ul (is_owner). Pentru șefi de șantier / manageri de proiect se schimbă AICI, într-un singur loc, după decizia owner-ului:
// ECHIPE_PENTRU_CEI_CU_ACCES = true → fila apare oricui deschide proiectul în Execuție, iar ce poate face fiecare decide serverul
// (citirea și scrierea planului: fn_executie_nod_drept pe proiect, prin fn_executie_plan_citeste / fn_executie_plan_salveaza_lot; `poate_scrie`).
// NEACTIVAT: rămâne false până la „da”-ul owner-ului.
export const ECHIPE_PENTRU_CEI_CU_ACCES = false

export const vedeFilaEchipe = ({ isOwner = false, areAccesProiect = false } = {}, pentruToti = ECHIPE_PENTRU_CEI_CU_ACCES) =>
  isOwner === true || (pentruToti === true && areAccesProiect === true)
