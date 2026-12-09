// Bug hunt 09.12.2026, #7 — editarea unui echipament (Magazie → Echipamente → ✏️) trimitea TOT rândul, inclusiv totalul și
// observațiile citite la deschiderea formularului. Scenariu: A deschide echipamentul cu total 10; B înregistrează „+ Intrare” de 5
// (total 15, linie nouă în observații); A schimbă doar denumirea și salvează → totalul revenea la 10 și linia lui B dispărea.
// Acum: se trimit DOAR câmpurile schimbate față de rândul văzut, iar UPDATE-ul e condiționat (CAS) pe valorile văzute ale
// fiecărui câmp schimbat; 0 rânduri = conflict (cineva a modificat între timp) → mesaj + reîncărcare, fără suprascriere.

export const CAMPURI_ECHIPAMENT = ['denumire', 'categorie', 'este_eip', 'um', 'serie', 'cantitate_total', 'stare', 'observatii']

// Valorile de salvat, normalizate exact ca formularul de dinainte (saveEchip).
export function payloadEchipament(form) {
  return {
    denumire: String(form.denumire ?? '').trim(),
    categorie: form.categorie,
    este_eip: form.categorie === 'eip' ? true : !!form.este_eip,
    um: String(form.um ?? '').trim() || 'buc',
    serie: String(form.serie ?? '').trim() || null,
    cantitate_total: Number(form.cantitate_total),
    stare: form.stare,
    observatii: String(form.observatii ?? '').trim() || null,
  }
}

const egal = (camp, vechi, nou) => {
  if (camp === 'cantitate_total') return vechi != null && String(vechi).trim() !== '' && Number(vechi) === nou
  if (camp === 'este_eip') return vechi != null && !!vechi === nou
  return (vechi ?? null) === nou
}

// inainte = rândul echipamentului așa cum l-a văzut omul (din listă, NEnormalizat); form = formularul.
// Întoarce { schimbate: { câmp: valoare nouă }, conditii: [[câmp, valoare văzută]] } — conditii = CAS pe câmpurile schimbate.
export function modificariEchipament(inainte, form) {
  const nou = payloadEchipament(form)
  const schimbate = {}, conditii = []
  for (const c of CAMPURI_ECHIPAMENT) {
    if (egal(c, inainte?.[c], nou[c])) continue
    schimbate[c] = nou[c]
    conditii.push([c, inainte?.[c] ?? null])
  }
  return { schimbate, conditii }
}

// Aplică CAS-ul pe o interogare UPDATE PostgREST: null → .is(câmp, null), altfel .eq(câmp, valoare).
export function cuConditii(q, conditii) {
  for (const [c, v] of conditii) q = v == null ? q.is(c, null) : q.eq(c, v)
  return q
}

export const MESAJ_CONFLICT_ECHIPAMENT = 'Echipamentul a fost modificat de altcineva între timp (ex. o intrare nouă în stoc) sau nu mai există. Nu am suprascris nimic: am reîncărcat lista — verifică și reia modificarea.'
