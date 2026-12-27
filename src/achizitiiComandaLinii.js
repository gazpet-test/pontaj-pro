// Liniile formularului de comandă furnizor (ComandaFormModal): dus-întors între rândurile din bază și câmpurile de pe ecran.
// Review 26.12 r2 (P1, preexistent): o comandă generată din cererea internă are pe fiecare linie `comanda_linie_id` (legătura cu rândul
// cererii — chip-urile „repartizat” și garda „nu se comandă de două ori” din CereriInterneProiect se bazează pe ea). Formularul de editare
// rescrie liniile (ștergere + inserare) și nu o copia: simpla editare a prețului rupea legătura, reperul reapărea nerepartizat și putea fi
// comandat din nou. Aici legătura trece prin formular și se scrie înapoi; rândurile noi (gol / import Excel) o au null.

const sortat = linii => (linii || []).slice().sort((a, b) => (a.display_order || 0) - (b.display_order || 0))

/** Liniile comenzii deschise → liniile formularului (cheia locală o dă apelantul, ca restul rândurilor). */
export function liniiFormularDinComanda(linii, cheie) {
  return sortat(linii).map(l => ({
    _k: cheie(), comanda_linie_id: l.comanda_linie_id ?? null,
    denumire: l.denumire || '', um: l.um || '', cantitate: l.cantitate ?? '', pret_unitar: l.pret_unitar ?? '',
    termen_livrare: l.termen_livrare || '', observatii: l.observatii || '',
  }))
}

/** Liniile valide ale formularului → rândurile de scris în comenzi_furnizor_linii (legătura cu cererea se păstrează). */
export function randuriLiniiDeSalvat(deSalvat, comandaId) {
  return (deSalvat || []).map((l, i) => ({
    comanda_furnizor_id: comandaId,
    comanda_linie_id: l.comanda_linie_id ?? null,
    denumire: l.denumire.trim(),
    um: l.um.trim() || null,
    cantitate: Number(l.cantitate),
    pret_unitar: l.pret_unitar !== '' && l.pret_unitar != null ? Number(l.pret_unitar) : null,
    termen_livrare: l.termen_livrare || null,
    observatii: (l.observatii || '').trim() || null,
    display_order: i,
  }))
}
