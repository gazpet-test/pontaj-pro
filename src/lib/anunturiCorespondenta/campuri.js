// Validarea câmpurilor (spec §4-F3 și §9.3). Ieșirea modelului e doar o PROPUNERE: în v1 din ea trec DOAR valori din
// liste închise (tip, emitent, ce se cere). Termenul și suma NU intră în anunț în v1 (vezi termenSuma.js): omul le
// citește în document. Numele proiectului, contractul și data primirii vin din ERP, nu din document.
import { esteDataIso } from './normalizare.js'
import { TIPURI } from './reguli.js'

export const EMITENTI = ['beneficiar', 'diriginte', 'proiectant', 'autoritate', 'subcontractor', 'alt_emitent']
export const CERERI = ['transmitere_documente', 'prezenta', 'plata', 'remediere', 'raspuns', 'luare_la_cunostinta']

export const NUME_PROIECT = /^[\p{L}\p{N}][\p{L}\p{N} -]{0,39}$/u
export const NR_CONTRACT = /^[\p{L}\p{N}/.-]{1,20}$/u

/**
 * @param {unknown} brut ieșirea modelului (obiect oarecare)
 * @param {{nume:string, nrContract?:string|null, dataPrimirii:string}} proiect date din ERP (nu din document)
 * @returns {{campuri: object|null, scoase: string[]}} `campuri: null` → apelantul dă `neclar`
 */
export function valideazaCampuri(brut, proiect) {
  const scoase = []
  const refuz = motiv => ({ campuri: null, scoase: [...scoase, motiv] })
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return refuz('iesire_invalida')
  if (typeof brut.tip !== 'string' || !TIPURI.includes(brut.tip)) return refuz('tip_in_afara_listei')

  const nume = String(proiect?.nume ?? '').replace(/-/g, ' ').replace(/ +/g, ' ').trim()
  if (!NUME_PROIECT.test(nume)) return refuz('proiect_invalid')
  if (!esteDataIso(proiect?.dataPrimirii)) return refuz('data_primirii_invalida')
  let contract = null
  if (proiect.nrContract != null && String(proiect.nrContract).trim() !== '') {
    const c = String(proiect.nrContract).trim()
    if (NR_CONTRACT.test(c)) contract = c; else scoase.push('contract_invalid')
  }

  const campuri = { tip: brut.tip, proiect: nume, contract, dataPrimirii: proiect.dataPrimirii, emitent: null, ceCere: null }

  if (typeof brut.emitent === 'string' && EMITENTI.includes(brut.emitent)) campuri.emitent = brut.emitent
  else { campuri.emitent = 'alt_emitent'; if (brut.emitent != null) scoase.push('emitent_in_afara_listei') }

  if (typeof brut.ce_cere === 'string' && CERERI.includes(brut.ce_cere)) campuri.ceCere = brut.ce_cere
  else if (brut.ce_cere != null) scoase.push('ce_cere_in_afara_listei')

  // v1: termenul și suma propuse de model se ignoră cu totul (nici nu se citesc), dar se notează.
  if (brut.termen != null) scoase.push('termen_neconectat_v1')
  if (brut.suma != null || brut.moneda != null) scoase.push('suma_neconectata_v1')

  // Câmpuri pe care modelul nu are voie să le adauge: se ignoră, dar se notează.
  const admise = ['tip', 'emitent', 'ce_cere', 'termen', 'suma', 'moneda']
  if (Object.keys(brut).some(k => !admise.includes(k))) scoase.push('campuri_in_plus')
  return { campuri, scoase }
}
