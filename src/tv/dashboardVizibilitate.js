// dashboardVizibilitate.js — cine vede fila „📈 Dashboard” din Execuție și cine vede butonul „Deschide pe televizor”.
// Fila: aceeași regulă ca filele de context ale proiectului — o vede oricine are proiectul deschis în Execuție (accesul pe proiect îl
// decide deja Execuție + BD-ul; aici nu se dă și nu se schimbă niciun drept). Datele le filtrează oricum serverul (RLS).
// Butonul TV: doar cine trece de garda rutei /tv/ (tvAcces.areModulExact: owner sau cheia EXACTĂ „executie”).
import { areModulExact } from './tvAcces.js'

export const vedeFilaDashboard = ({ isOwner = false, areAccesProiect = false } = {}) => isOwner === true || areAccesProiect === true

export const CHEIE_MODUL_TV = 'executie'
// randuriAcces = rândurile proprii din user_module_access (doar coloana `module`); null = necitite → fără buton (nu se ghicește)
export function poateDeschideTv({ isOwner = false, randuriAcces = null } = {}) {
  if (isOwner === true) return true
  if (!Array.isArray(randuriAcces)) return false
  return areModulExact({ is_owner: false, module_access: randuriAcces.map(r => r?.module) }, CHEIE_MODUL_TV)
}
