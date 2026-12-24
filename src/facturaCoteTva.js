// Facturi emise: verificarea cotelor de TVA pe rânduri, înainte de salvare / PDF (logică pură, fără React, fără BD).
// Cazul care a cerut-o: o factură cu mai multe rânduri a plecat cu TVA 0 pe un rând și 21 pe celelalte, fără niciun semn în ecran.
// Regula: dacă rândurile CU VALOARE au cote diferite SAU un rând are 0 cât cota facturii e > 0 → confirmare
// („Continui așa” / „Mă întorc să corectez”). Nu schimbă nicio valoare și nu blochează: există facturi corecte cu cote
// diferite (rețineri GBE/CAR fără TVA, poziții neimpozabile, taxare inversă).

export const TVA_IMPLICIT = 21

// Citirea cotei unui rând când lipsa ei înseamnă cota implicită (emiterea din Situații de plată).
// 0 (număr sau text „0”) RĂMÂNE 0 — reținerile GBE / CAR au intenționat TVA 0, iar `x || 21` le transforma în 21.
// Lipsă / gol / necitibil (text care nu e un număr zecimal simplu, NaN, negativ, peste 100) → cota implicită.
// Diferența față de cotaRand (mai jos): acolo o cotă completată dar necitibilă dă 0 (regula totalurilor din FacturaModal);
// aici dă implicitul. Față de vechiul `parseFloat(x) || 21` al acestui flux: un text doar început cu cifre („5abc”) nu mai
// trece drept 5, ci dă implicitul. Pentru 0 și cotele valide cele două funcții coincid.
export function citesteCotaTva(v, implicit = TVA_IMPLICIT) {
  let n = NaN
  if (typeof v === 'number') n = v
  else if (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim())) n = Number(v.trim())
  if (!Number.isFinite(n) || n < 0 || n > 100) return implicit
  return n === 0 ? 0 : n   // -0 → 0
}

// Cota generală a facturii (facturi_emise.tva_pct) — la deschidere, salvare, PDF și totaluri, prin citesteCotaTva:
// 0 (număr sau „0”) RĂMÂNE 0; lipsă / necitibil → 21. Înainte era `parseFloat(x) || 21`, care făcea din 0 un 21.
export const cotaFactura = tvaFactura => citesteCotaTva(tvaFactura)

// Cota efectivă a unui rând — ACEEAȘI regulă în totaluri, ecran, confirmare, salvare și PDF (o singură definiție, L19):
// cota rândului dacă e citibilă (0 rămâne 0), altfel (lipsă / gol / necitibil) cota moștenită de la factură.
// Schimbare față de #1504: o cotă de rând necitibilă („abc”) nu mai dă 0 în totaluri, ci cota facturii; cota facturii 0
// nu mai devine 21 pentru rândurile fără cotă.
export function cotaRand(a, tvaFactura) {
  return citesteCotaTva(a ? a.tva_pct : undefined, cotaFactura(tvaFactura))
}

// Valoarea netă a unui rând, ca în totaluri (parseFloat, necitibil → 0)
export const valoareRand = a => parseFloat(a && a.valoare) || 0

// Cota afișată în eticheta totalurilor (ecran + PDF): cota comună a rândurilor CU VALOARE; null = cote diferite.
// Fără niciun rând cu valoare → cota facturii.
export function cotaComunaRanduri(articole, tvaFactura) {
  const lista = Array.isArray(articole) ? articole : []
  const cote = [...new Set(lista.filter(a => valoareRand(a) !== 0).map(a => cotaRand(a, tvaFactura)))]
  if (cote.length === 0) return cotaFactura(tvaFactura)
  return cote.length === 1 ? cote[0] : null
}

// Cota generală SALVATĂ (facturi_emise.tva_pct): emailul de server o afișează lângă totalul TVA („TVA X%”), deci trebuie să
// fie aceeași cu eticheta din ecran și PDF. Toate rândurile cu valoare au aceeași cotă → acea cotă (0 rămâne 0);
// cote diferite → cota facturii, neschimbată (emailul nu are formă pentru „cote diferite”; limită a funcției de email).
// Nu schimbă nicio cotă de rând și niciun total: după articoleCuCota fiecare rând are cota lui explicită.
export function cotaFacturaDeSalvat(articole, tvaFactura) {
  const c = cotaComunaRanduri(articole, tvaFactura)
  return c === null ? cotaFactura(tvaFactura) : c
}

// Articolele așa cum se salvează: fiecare rând primește explicit cota cu care a fost calculat (cotaRand), ca factura
// salvată, PDF-ul și emailul (care citește cota rândului din BD) să arate aceeași cotă. Cotele valide puse de om rămân
// neschimbate (inclusiv 0); se completează doar rândurile fără cotă / cu cotă necitibilă, cu cota folosită deja în totaluri.
export const articoleCuCota = (articole, tvaFactura) =>
  (Array.isArray(articole) ? articole : []).map(a => ({ ...a, tva_pct: cotaRand(a, tvaFactura) }))

const rot2 = v => Math.round(v * 100) / 100

// articole: liniile din formular; tvaFactura: form.tva_pct.
// Întoarce { necesitaConfirmare, motive[], cotaFactura, randuri[], tvaAcum, tvaCuCotaFacturii, semnatura }.
// randuri = DOAR rândurile cu valoare (≠ 0), cu poziția lor în factură (nr = index + 1).
export function analizeazaCoteTva(articole, tvaFactura) {
  const lista = Array.isArray(articole) ? articole : []
  const cf = cotaFactura(tvaFactura)
  const toate = lista.map((a, i) => {
    const valoare = valoareRand(a)
    const cota = cotaRand(a, tvaFactura)
    return { nr: i + 1, denumire: String((a && a.denumire) || '').trim(), valoare, cota,
      tvaAcum: valoare * cota / 100, tvaCuCotaFacturii: valoare * cf / 100 }
  })
  const randuri = toate.filter(r => r.valoare !== 0)
  const cote = [...new Set(randuri.map(r => r.cota))]
  const motive = []
  if (cote.length > 1) motive.push('cote_diferite')
  if (cf > 0 && randuri.some(r => r.cota === 0)) motive.push('rand_zero')
  // Sumele pe TOATE rândurile (cele cu valoare 0 adaugă 0) — exact ca totalurile din ecran
  const tvaAcum = toate.reduce((s, r) => s + r.tvaAcum, 0)
  const tvaCuCotaFacturii = toate.reduce((s, r) => s + r.tvaCuCotaFacturii, 0)
  // Semnătura a ceea ce a văzut omul: confirmarea e valabilă doar pentru aceleași rânduri, cote și cota facturii
  const semnatura = JSON.stringify([cf, toate.map(r => [r.nr, rot2(r.valoare), r.cota])])
  return { necesitaConfirmare: motive.length > 0, motive, cotaFactura: cf, randuri, tvaAcum, tvaCuCotaFacturii, semnatura }
}

const fmtNr = new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true })
export const fmtLeiTva = v => `${fmtNr.format(rot2(v) || 0)} lei`
export const fmtCota = c => `${String(c).replace('.', ',')}%`
const scurt = (s, n = 70) => (s.length > n ? s.slice(0, n - 1) + '…' : s) || '(fără denumire)'

// Textul confirmării (română, fără termeni tehnici). Întoarce { titlu, explicatie, randuri[], tvaAcum, tvaCuCota, diferenta, intrebare }.
export function textConfirmareTva(an) {
  const cf = fmtCota(an.cotaFactura)
  const explicatie = []
  if (an.motive.includes('cote_diferite')) explicatie.push('Rândurile cu valoare au cote de TVA diferite.')
  if (an.motive.includes('rand_zero')) explicatie.push(`Cel puțin un rând are TVA 0%, deși cota facturii este ${cf}.`)
  const randuri = an.randuri.map(r => {
    const dif = r.cota !== an.cotaFactura ? ` (cu ${cf}: ${fmtLeiTva(r.tvaCuCotaFacturii)})` : ''
    return {
      nr: r.nr, diferitDeFactura: r.cota !== an.cotaFactura,
      text: `Rândul ${r.nr} · ${scurt(r.denumire)} · valoare ${fmtLeiTva(r.valoare)} · TVA ${fmtCota(r.cota)} = ${fmtLeiTva(r.tvaAcum)}${dif}`,
    }
  })
  return {
    titlu: 'Verifică cotele de TVA înainte să continui',
    explicatie: explicatie.join(' '),
    randuri,
    tvaAcum: `TVA calculat acum: ${fmtLeiTva(an.tvaAcum)}`,
    tvaCuCota: `TVA dacă toate rândurile ar avea ${cf}: ${fmtLeiTva(an.tvaCuCotaFacturii)}`,
    diferenta: `Diferență: ${fmtLeiTva(an.tvaCuCotaFacturii - an.tvaAcum)}`,
    intrebare: 'Unele facturi sunt corecte așa (rețineri fără TVA, poziții neimpozabile, taxare inversă). Nu se schimbă nimic automat: alegi tu.',
  }
}
