// echipeVizibilitate.js — O SINGURĂ regulă pentru cine vede fila „👥 Echipe” din Execuție (bara de file + ecranul).
// Din 30.12.2026 (decizia owner-ului, după proba lui): fila e deschisă celor care au proiectul în Execuție. Regula stă AICI, într-un singur loc:
// ECHIPE_PENTRU_CEI_CU_ACCES = true → fila apare oricui deschide proiectul în Execuție, iar ce poate face fiecare decide serverul
// (citirea și scrierea planului: fn_executie_nod_drept pe proiect, prin fn_executie_plan_citeste / fn_executie_plan_salveaza_lot; `poate_scrie`).
// Oprirea la nevoie: false = o vede din nou doar owner-ul.
export const ECHIPE_PENTRU_CEI_CU_ACCES = true

export const vedeFilaEchipe = ({ isOwner = false, areAccesProiect = false } = {}, pentruToti = ECHIPE_PENTRU_CEI_CU_ACCES) =>
  isOwner === true || (pentruToti === true && areAccesProiect === true)
