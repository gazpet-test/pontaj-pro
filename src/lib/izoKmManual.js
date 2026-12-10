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

export function calculeazaPozKm(tevi, kmStart) {
  let cumulat = kmStart
  return tevi.map((t, i) => {
    if (t.tip_rand !== 'separator' && t.poz_km_manual_m != null) cumulat = t.poz_km_manual_m
    else if (i > 0 && (t.tip_rand === 'teava' || t.tip_rand === 'curba') && t.lungime_m) cumulat += Number(t.lungime_m)
    return { ...t, _poz_km: t.tip_rand === 'separator' ? null : cumulat }
  })
}