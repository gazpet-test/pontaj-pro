// Dashboard pe lucrare — COMENZILE către furnizori (comenzi_furnizor) și CERERILE de pe șantier (comenzi, tip „executie”), logica pură.
// Fără prețuri, sume, valute sau note interne (ecranul îl vede oricine intră în container).
// Zilele (întârziere, termen depășit) se calculează pe ziua României (ziBucuresti), nu pe ora calculatorului (L17).
// Stările sunt pe LISTĂ ALBĂ (L18): o stare necunoscută nu e numărată în tăcere la altă categorie.
import { ziBucuresti, zileRamase } from '../adminAlerte.js'
import { citesteToate } from '../lib/citireCompleta.js'

// ---- comenzi către furnizori ----
export const CF_DESCHISE = ['emisa', 'in_tranzit', 'ajunsa']                   // lista „deschise”
export const CF_CITITE = ['in_aprobare', ...CF_DESCHISE]                      // citite pentru sumar + listă
export const CF_RECEPTIONATE = ['receptionata', 'in_stoc']                    // doar numărate (ultimele 30 de zile)
export const STADIU_CF = {
  in_aprobare: 'în aprobare', emisa: 'comandată, în așteptare', in_tranzit: 'pe drum', ajunsa: 'ajunsă, nerecepționată',
  receptionata: 'recepționată', in_stoc: 'în stoc',
}
export const ZILE_RECENTE = 30

// 'YYYY-MM-DD' dintr-o dată sau un moment (timestamp): ziua din România; altceva = null
export function ziDin(v) {
  if (v == null || v === '') return null
  const s = String(v)
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const t = Date.parse(s)
  return Number.isFinite(t) ? ziBucuresti(new Date(t)) : null
}
// Începutul zilei `zi` în România, ca moment ISO cu decalajul corect (iarnă +02:00, vară +03:00) — pentru filtre pe created_at
export function inceputZiBucuresti(zi) {
  const t0 = Date.parse(`${zi}T00:00:00Z`)
  if (!Number.isFinite(t0)) return null
  for (const ore of [2, 3]) {
    const t = t0 - ore * 3600000
    if (ziBucuresti(new Date(t)) === zi && ziBucuresti(new Date(t - 1)) !== zi) return `${zi}T00:00:00+0${ore}:00`
  }
  return null
}
export const fmtZiScurt = zi => zi ? `${zi.slice(8, 10)}.${zi.slice(5, 7)}` : '—'

/**
 * @param {Array} randuri comenzile citite (stările din CF_CITITE)
 * @param {number} receptionate30 câte comenzi recepționate / în stoc au fost emise în ultimele 30 de zile (numărare pe server)
 * @param {Map<string,string>} furnizori id → nume
 * @param {string} azi 'YYYY-MM-DD'
 */
export function sumarComenziFurnizor(randuri, receptionate30, furnizori, azi) {
  const r = (Array.isArray(randuri) ? randuri : []).filter(x => CF_CITITE.includes(x?.status))
  const numar = s => r.filter(x => x.status === s).length
  const lista = r.filter(x => CF_DESCHISE.includes(x.status)).map(x => {
    const emisa = ziDin(x.data_emitere)
    const livrare = ziDin(x.data_livrare_estimata)
    const zile = livrare ? zileRamase(livrare, azi) : null
    const intarziata = x.status !== 'ajunsa' && zile != null && zile < 0
    return {
      id: x.id, numar: x.numar_comanda || `#${x.id}`,
      furnizor: (x.furnizor_id != null && furnizori?.get(String(x.furnizor_id))) || 'furnizor necompletat',
      data: emisa, stadiu: STADIU_CF[x.status], servicii: x.este_servicii === true,
      livrare, intarziata, zileIntarziere: intarziata ? -zile : 0,
    }
  }).sort((a, b) => (a.data || '9999').localeCompare(b.data || '9999') || Number(a.id) - Number(b.id))   // cele mai vechi întâi; fără dată la final
  return {
    sumar: { in_aprobare: numar('in_aprobare'), emisa: numar('emisa'), in_tranzit: numar('in_tranzit'), ajunsa: numar('ajunsa'), receptionate30: receptionate30 },
    lista,
    intarziate: lista.filter(x => x.intarziata).length,
  }
}

// ---- materialele unei comenzi deschise (comenzi_furnizor_linii) — DOAR în fila din Execuție, citite când omul deschide comanda ----
// Fără prețuri: se citesc doar denumire, UM, cantitate comandată / primită, termenul de livrare pe reper.
export const COLOANE_MATERIALE = 'id,comanda_furnizor_id,denumire,um,cantitate,cantitate_primita,termen_livrare,display_order'
export const MESAJ_FARA_TERMEN = 'fără termen de livrare'
// cantitate: număr finit sau null (necunoscut ≠ 0, L18)
const cant = v => (typeof v === 'number' ? (Number.isFinite(v) ? v : null) : typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : null)
/**
 * @param {Array} linii rândurile comenzi_furnizor_linii citite pentru comandă
 * @param {number|string} comandaId comanda deschisă (rândurile altei comenzi sunt ignorate)
 * @param {string} azi 'YYYY-MM-DD' (ziua României)
 * primit = cantitate_primita (NULL = nicio recepție înregistrată pe reper, NU „0”); depășit = termenul a trecut și nu s-a primit tot
 */
export function materialeComanda(linii, comandaId, azi) {
  const lista = (Array.isArray(linii) ? linii : []).filter(l => l && String(l.comanda_furnizor_id) === String(comandaId)).map(l => {
    const comandat = cant(l.cantitate), primit = cant(l.cantitate_primita)
    const termen = ziDin(l.termen_livrare)
    const complet = comandat != null && primit != null && primit >= comandat
    const zile = termen ? zileRamase(termen, azi) : null
    return {
      id: l.id, denumire: String(l.denumire ?? '').replace(/\s+/g, ' ').trim() || 'reper fără denumire', um: String(l.um ?? '').trim(),
      comandat, primit, complet, termen, faraTermen: !termen, depasit: !complet && zile != null && zile < 0, ordine: Number.isFinite(Number(l.display_order)) ? Number(l.display_order) : 1e9,
    }
  }).sort((a, b) => a.ordine - b.ordine || Number(a.id) - Number(b.id))
  return { lista, faraTermen: lista.filter(x => x.faraTermen).length, complete: lista.filter(x => x.complet).length }
}
// toate reperele comenzii, pe pagini până la pagina goală (plafonul de 1000 de rânduri al serverului nu taie lista, L23); eroarea se aruncă (L18)
export async function citesteMaterialeComanda(client, comandaId) {
  return citesteToate(() => client.from('comenzi_furnizor_linii').select(COLOANE_MATERIALE).eq('comanda_furnizor_id', comandaId))
}

// ---- cererile de pe șantier (comenzi, tip = 'executie') ----
export const CERERI_DESCHISE = ['deschis', 'in_analiza', 'in_lucru', 'comandata', 'in_tranzit', 'ajunsa']
export const STADIU_CERERE = {
  deschis: 'trimisă, neanalizată', in_analiza: 'în analiză', in_lucru: 'în lucru la achiziții', comandata: 'comandată',
  in_tranzit: 'pe drum', ajunsa: 'ajunsă',
}
export function sumarCereri(randuri, finalizate30, azi) {
  const deschise = (Array.isArray(randuri) ? randuri : []).filter(x => CERERI_DESCHISE.includes(x?.status)).map(x => {
    const termen = ziDin(x.data_termen_estimat)
    const zile = termen ? zileRamase(termen, azi) : null
    const depasit = x.status !== 'ajunsa' && zile != null && zile < 0
    return { id: x.id, numar: x.numar_comanda || `#${x.id}`, stadiu: STADIU_CERERE[x.status], creata: ziDin(x.created_at), termen, depasit, zileDepasire: depasit ? -zile : 0 }
  }).sort((a, b) => (a.creata || '9999').localeCompare(b.creata || '9999') || Number(a.id) - Number(b.id))
  return { deschise, finalizate30, depasite: deschise.filter(x => x.depasit).length }
}
