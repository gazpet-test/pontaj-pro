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

// Lungimea în milimetri, exact (executie_tevi.lungime_m e numeric(8,3)): din text, fără aritmetică în virgulă mobilă
// (Jakarinos r2: 1200 + 5 × 0,1 în JS = 1200,4999… → 1200, serverul 1200,5 → 1201). Peste 3 zecimale: rotunjire la mm din cifre.
export function lungimeMm(v) {
  if (v == null || v === '') return 0
  const t = String(v).trim().replace(',', '.')
  const m = /^(\d+)(?:\.(\d+))?$/.exec(t)
  if (!m) { const n = Number(t); return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) : 0 }
  const fr = m[2] || ''
  if (fr.length <= 3) return Number(m[1]) * 1000 + Number(fr.padEnd(3, '0'))
  // rotunjirea la mm din cifre (ca numeric(8,3): jumătatea în sus pe pozitive), fără virgulă mobilă — Jakarinos r3: '0.5005' → 501
  return Number(m[1]) * 1000 + Number(fr.slice(0, 3)) + (Number(fr[3]) >= 5 ? 1 : 0)
}

// Aceeași regulă ca fn_executie_recalc_poz_km (20270219a): km start NULL = toate NULL; ancora manuală pe rândurile ne-separator;
// cumulatul exact în mm (întregi), valoarea afișată rotunjită la metru ca pe server (ROUND numeric, jumătatea în sus pe pozitive).
export function calculeazaPozKm(tevi, kmStart) {
  if (kmStart == null || kmStart === '' || !Number.isFinite(Number(kmStart))) return tevi.map(t => ({ ...t, _poz_km: null }))
  let mm = Math.round(Number(kmStart)) * 1000
  const laMetru = x => Math.floor((x + 500) / 1000)
  return tevi.map((t, i) => {
    if (t.tip_rand !== 'separator' && t.poz_km_manual_m != null) mm = Number(t.poz_km_manual_m) * 1000
    else if (i > 0 && (t.tip_rand === 'teava' || t.tip_rand === 'curba') && t.lungime_m) mm += lungimeMm(t.lungime_m)
    return { ...t, _poz_km: t.tip_rand === 'separator' ? null : laMetru(mm) }
  })
}
