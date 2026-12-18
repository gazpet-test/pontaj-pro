// Registrul containerelor de șantier (birou / vestiar / magazie / sanitar / pază) — active în Logistică, categoria „Container”
// (cerința din 12.12.2026, grupul Raportare LOT1-Lot4: „să le dăm un nr. scurt și să trecem seria de pe ele … Container 1 – SN…, nr. vizibil,
// cu vopsea”; inventarul până la 31.12.2026). Numărul scurt stă în cod_intern („C1”, „C2” …), seria de pe plăcuță în serie_sasiu.
// O singură definiție (L19), folosită de formularul activului, eticheta QR și deschiderea fișei din link.

export const TIP_CONTAINER = 'Container'
export const esteContainer = tip => tip === TIP_CONTAINER

const RE_NR = /^C([1-9][0-9]{0,3})$/
// „c 12”, „C12”, „ c12 ” → „C12”; altceva rămâne cum e (și e refuzat de nrContainerValid)
export const normNrContainer = s => String(s ?? '').toUpperCase().replace(/\s+/g, '')
export const nrContainerValid = s => RE_NR.test(normNrContainer(s))

const tipActiv = a => a?.logistica_categorii?.tip ?? null
const nrDin = a => { const m = normNrContainer(a?.cod_intern).match(RE_NR); return m ? Number(m[1]) : null }

// Următorul număr liber: maximul folosit + 1 (numerele nu se refolosesc, chiar dacă un container a fost vândut)
export function urmatorulNrContainer(active) {
  let max = 0
  for (const a of active || []) if (esteContainer(tipActiv(a))) { const n = nrDin(a); if (n && n > max) max = n }
  return `C${max + 1}`
}

// true dacă alt container (inclusiv unul vândut) are deja numărul
export function nrContainerOcupat(cod, active, idCurent = null) {
  const c = normNrContainer(cod)
  return (active || []).some(a => esteContainer(tipActiv(a)) && String(a.id) !== String(idCurent ?? '') && normNrContainer(a.cod_intern) === c)
}

// Fișa activului în ERP (cere cont; drepturile modulului Logistică se aplică normal)
export const urlFisaActiv = (origin, id) => `${String(origin || '').replace(/\/+$/, '')}/logistica?tab=lista&activ_id=${encodeURIComponent(id)}`

// ?activ_id=… din link → id pozitiv sau null (orice altă formă e ignorată)
export function activIdDinUrl(search) {
  const v = new URLSearchParams(search || '').get('activ_id')
  return v && /^[1-9][0-9]{0,9}$/.test(v) ? Number(v) : null
}
