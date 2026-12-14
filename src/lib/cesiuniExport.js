export const STATUS_CESIUNI = { pending: 'În așteptare compensare', compensat: 'Compensat', partial: 'Parțial' }
export const inPerioada = (data, de, pana) => (!de && !pana) || (!!data && (!de || data >= de) && (!pana || data <= pana))
export const dataRomana = data => data ? data.split('-').reverse().join('.') : ''
const numar = v => v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)

export function construiesteRanduri(cesiuni) {
  let litri = 0, valoare = 0
  const randuri = cesiuni.map(c => {
    const l = numar(c.cantitate_litri), v = numar(c.pret_total)
    if (l !== null) litri += l
    if (v !== null) valoare += v
    return [dataRomana(c.data_cesiune), c.logistica_subcontractori?.nume_scurt ?? '', c.logistica_subcontractori?.denumire_legala ?? '', c.sites?.name ?? '', l, numar(c.pret_per_litru), v, c.logistica_rezervoare?.nume ?? '', c.factura_compensare_nr ?? '', STATUS_CESIUNI[c.status_compensare] ?? (c.status_compensare || 'Necunoscut'), c.observatii ?? '']
  })
  return { randuri, litri, valoare }
}

export function numeFisierCesiuni(subcontractor, de, pana) {
  const curata = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9-]+/g, '_').replace(/^_+|_+$/g, '')
  return `Cesiuni_motorina_${curata(subcontractor) || 'Toti'}_${curata(de) || 'toate'}_${curata(pana) || 'toate'}.xlsx`
}
