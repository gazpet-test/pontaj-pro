// Bug hunt 09.12.2026, #14 (comanda către furnizor) + aceeași regulă la cererea internă (#10, L12):
// la salvare NICIUN rând început nu dispare tacit. Înainte, `filter(denumire && cantitate > 0)` scotea rândul incomplet,
// iar la editare liniile vechi se ștergeau și se păstra doar subsetul valid.
// Regula: rândul complet gol se ignoră; rândul început (orice câmp completat de om) trebuie să fie valid, altfel
// salvarea se refuză cu numărul rândului (așa cum apare în formular, de la 1).

const gol = v => v == null || String(v).trim() === ''
// Număr din câmpul formularului: input type=number dă text cu punct; din BD vine număr. Altceva (ex. „1,5”) = invalid,
// nu ghicit (L17: fără reparsare proprie a separatorilor).
const numar = v => typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v.trim()) : NaN)

// campuri: câmpurile completate de om care fac rândul „început”; um contează doar dacă e altceva decât implicitul.
export function randInceput(l, { campuri, umImplicit = 'buc' }) {
  if (campuri.some(c => !gol(l?.[c]))) return true
  return !gol(l?.um) && String(l.um).trim() !== umImplicit
}

// Întoarce { ok:true, valide:[{ linie, nr }] } sau { ok:false, nr, eroare }.
// optiuni: { campuri, umImplicit, cuPret } — cuPret = linia are preț unitar opțional (validat dacă e completat).
export function valideazaRepere(linii, { campuri, umImplicit = 'buc', cuPret = false, eticheta = 'Rândul' }) {
  const valide = []
  for (let i = 0; i < (linii || []).length; i++) {
    const l = linii[i], nr = i + 1
    if (!randInceput(l, { campuri, umImplicit })) continue
    if (gol(l.denumire)) return { ok: false, nr, eroare: `${eticheta} ${nr}: completează denumirea (sau golește rândul / șterge-l).` }
    const cant = numar(l.cantitate)
    if (!Number.isFinite(cant) || cant <= 0) return { ok: false, nr, eroare: `${eticheta} ${nr} („${String(l.denumire).trim()}”): cantitatea trebuie să fie un număr mai mare ca 0.` }
    if (cuPret && !gol(l.pret_unitar)) {
      const pret = numar(l.pret_unitar)
      if (!Number.isFinite(pret) || pret < 0) return { ok: false, nr, eroare: `${eticheta} ${nr} („${String(l.denumire).trim()}”): prețul unitar nu e un număr valid.` }
    }
    valide.push({ linie: l, nr })
  }
  if (!valide.length) return { ok: false, nr: null, eroare: 'Adaugă cel puțin un rând cu denumire + cantitate.' }
  return { ok: true, valide }
}

// Câmpurile fiecărui formular
export const REPERE_COMANDA = { campuri: ['denumire', 'cantitate', 'pret_unitar', 'termen_livrare', 'observatii'], umImplicit: 'buc', cuPret: true, eticheta: 'Reperul nr.' }
export const LINII_CERERE = { campuri: ['denumire', 'cantitate', 'observatii'], umImplicit: 'buc', cuPret: false, eticheta: 'Rândul' }
