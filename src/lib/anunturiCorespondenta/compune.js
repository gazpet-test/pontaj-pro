// Singura funcție care produce text pentru oameni (spec §4-F4 și §9.5).
// NU primește textul documentului: tot ce scrie vine din texte fixe de aici sau din câmpurile validate.
import { dataRo, esteDataIso } from './normalizare.js'
import { EMITENTI, CERERI, NUME_PROIECT, NR_CONTRACT } from './campuri.js'

export const TEXT_TIP = {
  ordin_incepere: 'un ordin de începere',
  ordin_sistare: 'un ordin de sistare',
  ordin_reluare: 'un ordin de reluare',
  predare_amplasament: 'un proces-verbal de predare a amplasamentului',
  convocare_receptie: 'o convocare la recepție',
  adresa_cu_termen: 'o adresă cu termen',
  notificare_penalitati: 'o notificare de penalități',
  garantie: 'o adresă privind garanția',
  factura: 'o factură',
}
export const TEXT_EMITENT = {
  beneficiar: 'beneficiar',
  diriginte: 'dirigintele de șantier',
  proiectant: 'proiectant',
  autoritate: 'o autoritate',
  subcontractor: 'un subcontractant',
  alt_emitent: 'alt emitent',
}
export const TEXT_CERERE = {
  transmitere_documente: 'transmiterea unor documente',
  prezenta: 'prezența la data anunțată',
  plata: 'o plată',
  remediere: 'remedierea unor lucrări',
  raspuns: 'un răspuns',
  luare_la_cunostinta: 'luare la cunoștință',
}
export const TEXT_FINAL = 'Documentul e în ERP la proiect.'
export const LUNGIME_MAX = 400

/**
 * @param {object} c câmpurile întoarse de valideazaCampuri (nu ieșirea brută a modelului)
 * @returns {string|null} null când tipul nu se anunță sau un câmp nu are forma validată
 */
export function compuneAnunt(c) {
  // Garda proprie: compozitorul nu se bazează pe apelant. Doar șiruri primitive, chei proprii ale mapărilor
  // (nu `constructor` / `toString` din prototip) și forma validată a numelui de proiect și a contractului.
  const sir = v => typeof v === 'string'
  if (!c || typeof c !== 'object' || !sir(c.tip) || !Object.hasOwn(TEXT_TIP, c.tip)) return null
  if (!sir(c.emitent) || !EMITENTI.includes(c.emitent) || !Object.hasOwn(TEXT_EMITENT, c.emitent)) return null
  if (!sir(c.proiect) || !NUME_PROIECT.test(c.proiect) || !esteDataIso(c.dataPrimirii)) return null
  if (c.contract != null && !(sir(c.contract) && NR_CONTRACT.test(c.contract))) return null
  if (c.ceCere != null && !(sir(c.ceCere) && CERERI.includes(c.ceCere) && Object.hasOwn(TEXT_CERERE, c.ceCere))) return null
  if (c.suma != null && !sir(c.suma)) return null
  if (c.termen != null && !esteDataIso(c.termen)) return null
  if (c.suma != null && !(/^\d{1,3}(?:\.\d{3})*(?:,\d{2})?$/.test(c.suma) && (c.moneda === 'lei' || c.moneda === 'EUR'))) return null

  const contract = c.contract ? ` (contract ${c.contract})` : ''
  const randuri = [`📨 ${c.proiect} — a venit ${TEXT_TIP[c.tip]}${contract}, de la ${TEXT_EMITENT[c.emitent]}, primit pe ${dataRo(c.dataPrimirii)}.`]
  const optionale = []
  if (c.termen) optionale.push(`Termen: ${dataRo(c.termen)}.`)
  if (c.ceCere) optionale.push(`Se cere: ${TEXT_CERERE[c.ceCere]}.`)
  if (c.suma) optionale.push(`Sumă: ${c.suma} ${c.moneda}.`)
  if (optionale.length) randuri.push(optionale.join(' '))
  randuri.push(TEXT_FINAL)
  const text = randuri.join('\n')
  return text.length <= LUNGIME_MAX ? text : null
}
