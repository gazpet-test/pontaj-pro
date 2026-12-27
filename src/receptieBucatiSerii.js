// Recepția de bucăți: aceeași serie nu poate apărea de două ori în același formular (o bucată = o serie). Logică pură, testabilă.
// Ce NU face: nu compară cu bucățile deja recepționate în bază și nu protejează împotriva a două taburi / două browsere — pentru asta
// e nevoie de o regulă în baza de date (unicitate / cheie de intenție), proiectată separat (review #1527, 26.12.2026).

/** → '' dacă seriile completate sunt distincte, altfel mesajul pentru om (rândurile sunt numerotate de la 1). */
export function seriiDuplicate(linii) {
  const vazute = new Map()
  for (const [i, l] of (linii || []).entries()) {
    const s = String(l?.serie ?? '').trim()
    if (!s) continue
    const cheie = s.toUpperCase()
    if (vazute.has(cheie)) {
      const prima = vazute.get(cheie)
      return `Seria „${prima.text}” apare de două ori în formular (rândurile ${prima.rand} și ${i + 1}). O bucată se recepționează o singură dată.`
    }
    vazute.set(cheie, { rand: i + 1, text: s })
  }
  return ''
}
