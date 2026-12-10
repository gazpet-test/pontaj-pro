// Intrarea reprezintă metri sau km+metri; nu acceptăm separatori de mii.
export function parseazaKmManual(text) {
  const intrare = text.trim()
  if (!intrare) return { valoare: null }
  const potrivire = /^(\d+)(?:[ \t]*\+[ \t]*(\d{1,3})(?:[,.](\d+))?|([,.]\d+))?$/.exec(intrare)
  if (!potrivire) return { eroare: 'Km invalid. Folosiți metri sau formatul km+metri, fără valori negative.' }
  let metri
  if (potrivire[2] != null) {
    const rest = Number(potrivire[2] + (potrivire[3] ? '.' + potrivire[3] : ''))
    if (rest >= 1000) return { eroare: 'Metrii după + trebuie să fie sub 1000.' }
    metri = Number(potrivire[1]) * 1000 + rest
  } else {
    metri = Number(potrivire[1] + (potrivire[4] || '').replace(',', '.'))
  }
  if (!Number.isFinite(metri) || metri > 10000000) return { eroare: 'Km depășește limita de 10 000 000 metri.' }
  return { valoare: Math.round(metri) }
}

// Aceeași regulă ca fn_executie_recalc_poz_km (20270219a): km start NULL = toate NULL; ancora manuală pe rândurile ne-separator;
// cumulatul rămâne exact, valoarea afișată e rotunjită la metru ca pe server (ROUND numeric; pozitiv, deci = Math.round).
export function calculeazaPozKm(tevi, kmStart) {
  if (kmStart == null || kmStart === '' || !Number.isFinite(Number(kmStart))) return tevi.map(t => ({ ...t, _poz_km: null }))
  let cumulat = Number(kmStart)
  return tevi.map((t, i) => {
    if (t.tip_rand !== 'separator' && t.poz_km_manual_m != null) cumulat = Number(t.poz_km_manual_m)
    else if (i > 0 && (t.tip_rand === 'teava' || t.tip_rand === 'curba') && t.lungime_m) cumulat += Number(t.lungime_m)
    return { ...t, _poz_km: t.tip_rand === 'separator' ? null : Math.round(cumulat) }
  })
}
