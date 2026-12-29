// Financiar → analiza WinMentor Expert: venit / cheltuieli / rezultat pe șantier dintr-o lună importată.
// Audit 26.12: ecranul citea liniile într-o singură cerere, iar serverul dă cel mult 1.000 de rânduri → luna cu 1.684 de
// documente se aduna din ~60% din ele, fără niciun semn. Acum: toate liniile (keyset pe id), comparate cu numărul din import.
import { paginareKeyset } from './hrDeciziiUtil.js'

/** Toate liniile unui import, pe pagini (keyset pe id până la pagina goală). Eroarea se aruncă (nu devine „0 lei”). */
export function liniiExpertToate(supabase, importId) {
  return paginareKeyset((dupa, pas) => {
    let q = supabase.from('contab_expert_linii')
      .select('id, proiect_id, santier_text, venit, cheltuiala, proiect:executie_proiecte(nume, cod_intern)')
      .eq('import_id', importId).order('id', { ascending: true }).limit(pas)
    if (dupa != null) q = q.gt('id', dupa)
    return q
  })
}

/** Sumele pe șantier / proiect, ordonate după rezultat (cel mai bun primul). */
export function sumarExpert(linii) {
  const agg = new Map()
  for (const l of linii || []) {
    const cheie = l.proiect_id ? `p${l.proiect_id}` : `t:${l.santier_text || '(gol)'}`
    const nume = l.proiect?.cod_intern || l.proiect?.nume || l.santier_text || '(fără șantier)'
    if (!agg.has(cheie)) agg.set(cheie, { cheie, nume, mapat: !!l.proiect_id, venit: 0, chelt: 0, doc: 0 })
    const a = agg.get(cheie)
    a.venit += Number(l.venit) || 0; a.chelt += Number(l.cheltuiala) || 0; a.doc++
  }
  return [...agg.values()].sort((a, b) => (b.venit - b.chelt) - (a.venit - a.chelt))
}

/**
 * Câte linii am citit față de câte a scris importul (nr_linii).
 * → { stare: 'complet' | 'partial' | 'necunoscut' | 'peste', mesaj }
 * 'partial': lipsesc linii — fie liniile salariale (vizibile doar cu drept de salarii), fie un import incomplet; sumele se
 * afișează marcate „parțial”, niciodată ca total complet.
 */
export function completitudineExpert(nrCitite, nrLinii) {
  const n = Number(nrLinii)
  if (nrLinii == null || !Number.isInteger(n) || n < 0) {
    return { stare: 'necunoscut', mesaj: `Am citit ${nrCitite} documente, dar importul nu spune câte are: nu pot confirma că sumele sunt complete.` }
  }
  if (nrCitite === n) return { stare: 'complet', mesaj: '' }
  if (nrCitite > n) return { stare: 'peste', mesaj: `Am citit ${nrCitite} documente, importul declară ${n}: datele lunii nu se potrivesc, sumele nu sunt sigure.` }
  return {
    stare: 'partial',
    mesaj: `Sumele sunt PARȚIALE: văd ${nrCitite} din ${n} documente (lipsesc ${n - nrCitite} — linii salariale, vizibile doar cu drept de salarii, sau import incomplet).`,
  }
}

export const PLAFON_DETALIU = 300
