// Liniile formularului de comandă furnizor (ComandaFormModal): dus-întors între rândurile din bază și câmpurile de pe ecran.
// Review 26.12 r2 (P1, preexistent): o comandă generată din cererea internă are pe fiecare linie `comanda_linie_id` (legătura cu rândul
// cererii — chip-urile „repartizat” și garda „nu se comandă de două ori” din CereriInterneProiect se bazează pe ea). Formularul de editare
// rescrie liniile (ștergere + inserare) și nu o copia: simpla editare a prețului rupea legătura, reperul reapărea nerepartizat și putea fi
// comandat din nou. Aici legătura trece prin formular și se scrie înapoi; rândurile noi (gol / import Excel) o au null.
// Review r3 (P1, regresie): legătura se PĂSTREAZĂ doar cât timp comanda rămâne pe același proiect și linia e același material (denumirea,
// LOWER(TRIM), exact identitatea după care potrivirea automată din bază — fn_cfl_automatch, BEFORE INSERT pe liniile cu comanda_linie_id NULL:
// proiect + denumire + cantitate — leagă un rând de cerere; UM-ul nu face parte din ea). Altfel comanda mutată pe proiectul B ar fi „satisfăcut”
// în continuare cererea proiectului A (status „comandată” / „finalizată” fără materialul cerut, prin fn_cerere_rollup_status). În acele cazuri
// linia se desprinde (comanda_linie_id null) și omul e anunțat; în cerere reperul reapare nerepartizat, iar potrivirea automată nu-l mai poate
// lega de rândul vechi (alt proiect sau altă denumire). Review r4 (jak r9 / r10, P1): schimbarea felului comenzii (materiale ↔ servicii) și a
// UM-ului unei linii legate NU se pot desprinde din ecran — potrivirea automată ar reface imediat legătura (același proiect, aceeași denumire,
// aceeași cantitate), iar legătura păstrată ar fi greșită (100 m ceruți ≠ 100 buc) → salvarea e refuzată (refuzSalvareLegatura); comandă nouă.

const sortat = linii => (linii || []).slice().sort((a, b) => (a.display_order || 0) - (b.display_order || 0))
const cheieMaterial = den => String(den || '').trim().toLowerCase()

/** Liniile comenzii deschise → liniile formularului (cheia locală o dă apelantul, ca restul rândurilor). `_cerere` = materialul legat de cerere la deschidere. */
export function liniiFormularDinComanda(linii, cheie) {
  return sortat(linii).map(l => ({
    _k: cheie(), comanda_linie_id: l.comanda_linie_id ?? null,
    _cerere: l.comanda_linie_id != null ? { denumire: l.denumire || '', um: l.um || '' } : null,
    denumire: l.denumire || '', um: l.um || '', cantitate: l.cantitate ?? '', pret_unitar: l.pret_unitar ?? '',
    termen_livrare: l.termen_livrare || '', observatii: l.observatii || '',
  }))
}

/** Ce decide păstrarea legăturii: proiectul și felul comenzii, la deschidere (comanda din bază) și acum (formularul). */
export const contextLegatura = (comanda, form) => ({
  proiectVechi: comanda?.proiect_id ?? null, proiectNou: form?.proiect_id || null,
  serviciiVechi: !!comanda?.este_servicii, serviciiNoi: !!form?.este_servicii,
})

/** '' = legătura rămâne; altfel motivul desprinderii (linie fără legătură → ''). */
export function motivDesprindere(l, ctx) {
  if (l.comanda_linie_id == null) return ''
  if (String(ctx?.proiectVechi ?? '') !== String(ctx?.proiectNou ?? '')) return 'proiectul comenzii s-a schimbat'
  if (!l._cerere || cheieMaterial(l.denumire) !== cheieMaterial(l._cerere.denumire)) return 'materialul s-a schimbat'
  return ''
}

/**
 * '' = se poate salva; altfel motivul refuzului. Două cazuri pe care desprinderea din ecran NU le poate rezolva (potrivirea automată din bază
 * ar reface legătura: același proiect, aceeași denumire, aceeași cantitate), dar în care legătura păstrată ar fi semantic greșită:
 *  - felul comenzii (materiale / servicii) schimbat cât timp are linii legate de cerere → comandă nouă;
 *  - UM-ul unei linii legate schimbat față de deschidere (jak r10: cererea cere 100 m de țeavă, comanda ar livra 100 buc, iar cererea ar ajunge
 *    „finalizată” prin recepția unor bucăți) → UM-ul rămâne cel al cererii; pentru alt UM se face o comandă nouă.
 */
export function refuzSalvareLegatura(linii, ctx) {
  const legate = (linii || []).filter(l => l.comanda_linie_id != null)
  if (!legate.length) return ''
  const nume = l => `„${String(l.denumire || '').trim()}”`
  if (!!ctx?.serviciiVechi !== !!ctx?.serviciiNoi) {
    return `Comanda are repere din cererea internă (${legate.map(nume).join(', ')}) și nu poate ${ctx.serviciiNoi ? 'deveni de servicii' : 'trece de la servicii la materiale'}: legătura cu cererea ar rămâne greșită. Pentru ${ctx.serviciiNoi ? 'servicii' : 'materiale'} fă o comandă nouă. Nimic salvat.`
  }
  const umSchimbat = legate.filter(l => !l._cerere || String(l.um || '').trim().toLowerCase() !== String(l._cerere.um || '').trim().toLowerCase())
  if (umSchimbat.length) {
    return `UM-ul reperelor din cererea internă nu se schimbă în comandă: ${umSchimbat.map(l => `${nume(l)} (cererea: ${l._cerere?.um?.trim() || '—'}, scris: ${String(l.um || '').trim() || '—'})`).join(', ')}. Pune UM-ul cererii înapoi sau fă o comandă nouă pentru alt UM. Nimic salvat.`
  }
  return ''
}

/**
 * Liniile valide ale formularului → { rows: rândurile de scris în comenzi_furnizor_linii, desprinse: [{ denumire, motiv }] }.
 * Legătura cu cererea se păstrează doar când motivDesprindere e gol; altfel rândul pleacă cu comanda_linie_id null și apare în `desprinse`.
 */
export function randuriLiniiDeSalvat(deSalvat, comandaId, ctx) {
  const desprinse = []
  const rows = (deSalvat || []).map((l, i) => {
    const motiv = motivDesprindere(l, ctx)
    if (motiv) desprinse.push({ denumire: l.denumire.trim(), motiv })
    return {
      comanda_furnizor_id: comandaId,
      comanda_linie_id: motiv ? null : (l.comanda_linie_id ?? null),
      denumire: l.denumire.trim(),
      um: l.um.trim() || null,
      cantitate: Number(l.cantitate),
      pret_unitar: l.pret_unitar !== '' && l.pret_unitar != null ? Number(l.pret_unitar) : null,
      termen_livrare: l.termen_livrare || null,
      observatii: (l.observatii || '').trim() || null,
      display_order: i,
    }
  })
  return { rows, desprinse }
}

/** Textul pentru om (confirmare înainte de salvare / nota de după): '' dacă nu se desprinde nimic. */
export function mesajDesprindere(desprinse) {
  if (!desprinse?.length) return ''
  const motive = [...new Set(desprinse.map(d => d.motiv))].join('; ')
  return `Legătura cu cererea internă se desprinde pentru ${desprinse.length === 1 ? 'reperul' : `${desprinse.length} repere`} ${desprinse.map(d => `„${d.denumire}”`).join(', ')} (${motive}). În cererea veche ${desprinse.length === 1 ? 'reapare nerepartizat' : 'reapar nerepartizate'} și se pot comanda din nou; dacă proiectul nou are o cerere cu același reper și aceeași cantitate, comanda se leagă de ea.`
}
