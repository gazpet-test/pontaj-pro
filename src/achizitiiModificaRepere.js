// „✏️ Modifică repere” pe o comandă deja emisă (TKT-2026-0176: furnizorul nu mai livrează / livrează mai puțin).
// După emitere comanda e cea aprobată: cantitatea poate doar SCĂDEA (sau 0 / ștergerea reperului), niciodată crește,
// iar prețul nu se atinge deloc din acest formular. Creșterea = comandă nouă (cu aprobarea ei).
// Logică pură: comparația se face cu instantaneul liniilor de la DESCHIDEREA formularului (L24), iar scrierea folosește
// cantitatea din instantaneu ca CAS (dacă între timp s-a schimbat în bază, 0 rânduri = conflict, nu suprascriere).
import { normalizeazaNumar } from './eipIntrareLogica.js'

const fmt = n => String(n).replace('.', ',')

/**
 * planModificareRepere(linii, patchMap)
 *  linii    = instantaneul liniilor de la deschidere ([{ id, denumire, cantitate, observatii }])
 *  patchMap = { [id]: { cantitate: text din câmp, observatii: text } }
 * → { eroare: '' | mesaj, actualizari: [{ id, cantitateVeche, patch: { cantitate, observatii } }] } (doar liniile schimbate)
 */
export function planModificareRepere(linii, patchMap) {
  const dupaId = new Map((linii || []).map(l => [String(l.id), l]))
  const actualizari = []
  for (const [id, p] of Object.entries(patchMap || {})) {
    const l = dupaId.get(String(id))
    if (!l) return { eroare: 'Reperul nu mai e în comandă. Închide formularul și redeschide-l.', actualizari: [] }
    const vechi = Number(l.cantitate)
    if (!Number.isFinite(vechi)) return { eroare: `„${l.denumire}”: cantitatea din comandă nu e citită corect. Reîncarcă pagina.`, actualizari: [] }
    const text = p?.cantitate == null ? '' : String(p.cantitate).trim()
    const nou = text === '' ? 0 : normalizeazaNumar(text)
    if (!Number.isFinite(nou) || nou < 0) return { eroare: `„${l.denumire}”: cantitatea „${text}” nu e un număr valid.`, actualizari: [] }
    if (nou > vechi) {
      return {
        eroare: `„${l.denumire}”: după emitere cantitatea nu poate crește (${fmt(vechi)} → ${fmt(nou)}). Pentru o cantitate mai mare fă o comandă nouă.`,
        actualizari: [],
      }
    }
    const obs = p?.observatii?.trim() || null
    if (nou === vechi && obs === (l.observatii?.trim() || null)) continue
    // DOAR aceste două câmpuri: prețul, denumirea, UM-ul nu pleacă niciodată din acest formular
    actualizari.push({ id: l.id, cantitateVeche: l.cantitate, patch: { cantitate: nou, observatii: obs } })
  }
  return { eroare: '', actualizari }
}

/**
 * Scrierea planului, linie cu linie, cu CAS pe cantitatea văzută la deschidere (L01/L03): 0 rânduri = s-a schimbat între timp →
 * oprire (nimic suprascris după acel punct). → { scrise, conflict, error }
 */
export async function scrieModificariRepere(supabase, actualizari) {
  let scrise = 0
  for (const a of actualizari || []) {
    const { data, error } = await supabase.from('comenzi_furnizor_linii')
      .update(a.patch)
      .eq('id', a.id).eq('cantitate', a.cantitateVeche)
      .select('id')
    if (error) return { scrise, conflict: false, error }
    if (!Array.isArray(data) || data.length !== 1) return { scrise, conflict: true, error: null }
    scrise++
  }
  return { scrise, conflict: false, error: null }
}
