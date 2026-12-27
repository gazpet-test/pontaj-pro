// „✏️ Modifică repere” pe o comandă deja emisă (TKT-2026-0176: furnizorul nu mai livrează / livrează mai puțin).
// După emitere comanda e cea aprobată: cantitatea poate doar SCĂDEA (sau 0 / ștergerea reperului), niciodată crește,
// iar prețul nu se atinge deloc din acest formular. Creșterea = comandă nouă (cu aprobarea ei).
// Nu poate coborî nici sub ce s-a PRIMIT deja (recepție pe repere): marfa primită ar intra în stoc deși comanda ar spune 0 — pentru
// marfa primită în plus se folosește returul. Cel mult 3 zecimale (ca predarea / transportul direct), altfel RPC-urile refuză mai târziu.
// Logică pură: comparația se face cu instantaneul liniilor de la DESCHIDEREA formularului (L24), iar scrierea folosește cantitatea
// ȘI observațiile din instantaneu ca CAS (dacă între timp s-a schimbat oricare în bază, 0 rânduri = conflict, nu suprascriere).
import { normalizeazaNumar } from './eipIntrareLogica.js'

const fmt = n => String(n).replace('.', ',')
// pe reprezentarea zecimală, nu pe înmulțire în virgulă mobilă (1.001 * 1000 = 1000.9999999999999 ar fi refuzat 1,001)
const areCelMult3Zecimale = n => Number(n.toFixed(3)) === n

// CAS pe TOATE câmpurile din care s-a luat decizia (L01/L03): cantitatea, observațiile ȘI recepția (primită / intrată în stoc) văzute la
// deschidere. O recepție făcută de un coleg între deschidere și salvare schimbă decizia (comandat 0 cu 4 primite) → 0 rânduri, nu scriere.
const cuCasReceptie = (q, l) => {
  q = l.cantitate_primita == null ? q.is('cantitate_primita', null) : q.eq('cantitate_primita', l.cantitate_primita)
  q = l.cantitate_intrata_stoc == null ? q.is('cantitate_intrata_stoc', null) : q.eq('cantitate_intrata_stoc', l.cantitate_intrata_stoc)
  return q
}

/** Instantaneul unei linii, luat la deschiderea formularului (doar câmpurile de care depind planul și CAS-ul). */
export const instantaneuReper = l => ({
  id: l.id, denumire: l.denumire, cantitate: l.cantitate, observatii: l.observatii ?? null,
  cantitate_primita: l.cantitate_primita ?? null, cantitate_intrata_stoc: l.cantitate_intrata_stoc ?? null,
})

/**
 * planModificareRepere(linii, patchMap)
 *  linii    = instantaneul liniilor de la deschidere (instantaneuReper)
 *  patchMap = { [id]: { cantitate: text din câmp, observatii: text } }
 * → { eroare: '' | mesaj, actualizari: [{ id, cantitateVeche, observatiiVechi, patch: { cantitate, observatii } }] } (doar liniile schimbate)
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
    const obs = p?.observatii?.trim() || null
    const aceeasiCantitate = nou === vechi
    if (aceeasiCantitate && obs === (l.observatii?.trim() || null)) continue
    // gărzile de mai jos privesc DOAR o cantitate schimbată: o linie neatinsă sau doar cu observații noi trece oricum (review r5: un reper
    // primit în surplus — primita 12 la comanda 10, permis de recepție — nu trebuie să blocheze restul formularului)
    if (!aceeasiCantitate) {
      if (!areCelMult3Zecimale(nou)) return { eroare: `„${l.denumire}”: cantitatea „${text}” are mai mult de 3 zecimale (atât acceptă stocul).`, actualizari: [] }
      if (nou > vechi) {
        return {
          eroare: `„${l.denumire}”: după emitere cantitatea nu poate crește (${fmt(vechi)} → ${fmt(nou)}). Pentru o cantitate mai mare fă o comandă nouă.`,
          actualizari: [],
        }
      }
      const primita = l.cantitate_primita == null ? null : Number(l.cantitate_primita)
      if (primita != null && Number.isFinite(primita) && nou < primita) {
        return {
          eroare: `„${l.denumire}”: s-au primit deja ${fmt(primita)}; cantitatea comandată nu poate coborî sub ce s-a primit (${fmt(nou)}). Pentru marfa primită în plus folosește „↩️ Retur”.`,
          actualizari: [],
        }
      }
    }
    // DOAR aceste două câmpuri: prețul, denumirea, UM-ul nu pleacă niciodată din acest formular
    actualizari.push({
      id: l.id, cantitateVeche: l.cantitate, observatiiVechi: l.observatii ?? null,
      primitaVeche: l.cantitate_primita ?? null, intrataVeche: l.cantitate_intrata_stoc ?? null,
      patch: { cantitate: nou, observatii: obs },
    })
  }
  return { eroare: '', actualizari }
}

/**
 * Scrierea planului, linie cu linie, cu CAS pe cantitatea, observațiile ȘI recepția văzute la deschidere (L01/L03): 0 rânduri = s-a
 * schimbat între timp → oprire (nimic suprascris după acel punct). → { scrise, conflict, error }
 */
export async function scrieModificariRepere(supabase, actualizari) {
  let scrise = 0
  for (const a of actualizari || []) {
    let q = supabase.from('comenzi_furnizor_linii').update(a.patch).eq('id', a.id).eq('cantitate', a.cantitateVeche)
    q = a.observatiiVechi == null ? q.is('observatii', null) : q.eq('observatii', a.observatiiVechi)
    q = cuCasReceptie(q, { cantitate_primita: a.primitaVeche, cantitate_intrata_stoc: a.intrataVeche })
    const { data, error } = await q.select('id')
    if (error) return { scrise, conflict: false, error }
    if (!Array.isArray(data) || data.length !== 1) return { scrise, conflict: true, error: null }
    scrise++
  }
  return { scrise, conflict: false, error: null }
}

/**
 * După ștergerea unui reper din panoul „Modifică repere”: iese ȘI din valorile locale ȘI din instantaneu (review r2, P1: rămânea în
 * amândouă → planul îl mai vedea, scrierea lui dădea un conflict artificial, iar formularul se închidea cu restul modificărilor nescrise).
 * → { repereLocal, bazaRepere } (obiecte noi; intrările celorlalte repere rămân neatinse)
 */
export function faraReper(repereLocal, bazaRepere, id) {
  const local = { ...(repereLocal || {}) }
  delete local[id]
  return { repereLocal: local, bazaRepere: (bazaRepere || []).filter(b => String(b.id) !== String(id)) }
}

/**
 * Ștergerea unui reper (furnizorul a anulat livrarea): refuzată dacă s-a primit / a intrat ceva în stoc pe el (marfa nu dispare cu rândul);
 * altfel DELETE cu CAS pe cantitatea, observațiile ȘI recepția văzute (o recepție / o specificație schimbată între timp = conflict, rândul rămâne).
 * → { eroare } | { sters: true } | { conflict: true } | { error }
 */
export function motivNestergere(l) {
  if (Number(l.cantitate_intrata_stoc) > 0) return `„${l.denumire}”: are ${fmt(Number(l.cantitate_intrata_stoc))} intrate în stoc; nu se șterge. Pentru marfă folosește „↩️ Retur”.`
  if (Number(l.cantitate_primita) > 0) return `„${l.denumire}”: are ${fmt(Number(l.cantitate_primita))} primite; nu se șterge. Pentru marfă folosește „↩️ Retur”.`
  return ''
}
export async function stergeReper(supabase, l) {
  const refuz = motivNestergere(l)
  if (refuz) return { eroare: refuz }
  let q = supabase.from('comenzi_furnizor_linii').delete().eq('id', l.id).eq('cantitate', l.cantitate)
  q = l.observatii == null ? q.is('observatii', null) : q.eq('observatii', l.observatii)   // r2 (P2): specificația schimbată de un coleg = conflict, nu ștergere
  const { data, error } = await cuCasReceptie(q, l).select('id')
  if (error) return { error }
  if (!Array.isArray(data) || data.length !== 1) return { conflict: true }
  return { sters: true }
}
