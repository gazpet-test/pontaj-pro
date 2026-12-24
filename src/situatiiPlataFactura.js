// Emiterea facturii din Situații de plată (EmiteFacturaModal din TabSituatiiPlata.jsx): logică pură, fără React
// (singurul acces la BD, salveazaLiniiDupaEmitere, primește clientul ca parametru).
// Regula: cota unui rând se citește DOAR cu citesteCotaTva (facturaCoteTva.js) — 0 rămâne 0 (rețineri GBE / CAR),
// lipsa / necitibilul dă cota implicită. Totalurile din ecran și cele scrise în factură vin din ACELEAȘI articole,
// deci TVA-ul afișat = TVA-ul salvat (TVA pe valoarea brută: reținerile negative cu 0% nu micșorează baza de TVA).
import { TVA_IMPLICIT, citesteCotaTva } from './facturaCoteTva.js'

// Liniile salvate (executie_situatii_plata_linii) → liniile editabile din modal
export const liniiDinBD = rows => (rows || []).map(l => ({
  ...l,
  denumire: l.denumire,
  valoare: parseFloat(l.valoare),
  tva_pct: citesteCotaTva(l.tva_pct),
}))

// Liniile din modal → articolele facturii (facturi_emise.articole)
export const articoleDinLinii = linii => (linii || []).map((l, i) => ({
  nr: i + 1,
  denumire: String(l.denumire || '').trim(),
  um: l.um || 'buc',
  cantitate: parseFloat(l.cantitate) || 1,
  pret_unitar: parseFloat(l.valoare),
  valoare: parseFloat(l.valoare),
  tva_pct: citesteCotaTva(l.tva_pct),
}))

// Totalurile pe articole (fără rotunjire, ca până acum): TVA calculat pe fiecare rând cu cota lui
export function totaluriArticole(articole) {
  const neta = (articole || []).reduce((s, a) => s + (parseFloat(a.valoare) || 0), 0)
  const tva = (articole || []).reduce((s, a) => s + (parseFloat(a.valoare) || 0) * citesteCotaTva(a.tva_pct) / 100, 0)
  return { neta, tva, total: neta + tva }
}

// Liniile noi (fără id) → rândurile scrise în executie_situatii_plata_linii la emitere
export const liniiPentruBD = (linii, slId) => (linii || []).map((l, i) => ({
  sl_id: slId, ord: i + 1, tip: l.tip || 'lucr_cm',
  denumire: String(l.denumire || '').trim(), valoare: parseFloat(l.valoare),
  um: l.um || 'buc', cantitate: 1, tva_pct: citesteCotaTva(l.tva_pct),
  sl_ref_nr: l.sl_ref_nr || null, sursa: 'manual',
}))

// Scrierea rândurilor situației DUPĂ ce factura a fost emisă (un singur insert = toate sau nimic).
// Întoarce null la reușită, altfel mesajul pentru om: factura rămâne emisă, rândurile situației nu s-au salvat / nu se știe.
// Refuz cert (răspuns 4xx) = nu s-au salvat; 5xx / fără stare / excepție (rețea, răspuns pierdut) = nu se știe (L05).
// În toate cazurile NU se reîncearcă automat și NU se emite altă factură.
export async function salveazaLiniiDupaEmitere(client, randuri, nrFactura) {
  const fact = `Factura ${nrFactura} a fost emisă și rămâne emisă`
  const nuStim = motiv => `${fact}, dar nu știm dacă rândurile situației de plată s-au salvat (${motiv}). Nu emite din nou factura: redeschide situația și verifică rândurile.`
  try {
    const { error, status } = await client.from('executie_situatii_plata_linii').insert(randuri)
    if (!error) return null
    const motiv = error.message || 'eroare necunoscută'
    if (Number.isInteger(status) && status >= 400 && status < 500) {
      return `${fact}, dar rândurile situației de plată NU s-au salvat (${motiv}). Nu emite din nou factura: rândurile sunt în factură, doar situația a rămas fără ele.`
    }
    return nuStim(motiv)
  } catch (e) {
    return nuStim((e && e.message) || 'conexiune întreruptă')
  }
}

// Eticheta rândului de TVA din totaluri: o singură cotă pe rândurile cu valoare → „TVA 21%”, altfel „TVA (cote diferite)”
export function etichetaTva(articole) {
  const cote = [...new Set((articole || []).filter(a => (parseFloat(a.valoare) || 0) !== 0).map(a => citesteCotaTva(a.tva_pct)))]
  if (cote.length === 0) return `TVA ${TVA_IMPLICIT}%`
  return cote.length === 1 ? `TVA ${String(cote[0]).replace('.', ',')}%` : 'TVA (cote diferite)'
}
