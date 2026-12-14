// ════════════════════════════════════════════════════════════════
// ctcFisaTaiereDb.js — CITIREA pentru „Fișă evidență tăiere țeavă” (doar SELECT, cu drepturile de azi; fără RPC / migrare; specificația §Citirea).
// Paginarea (aceeași pentru pachete, rânduri și magazie): pagini de PAGINA rânduri cerute explicit, keyset pe `id`, până la pagina GOALĂ; o pagină plină e
// normală. Eroare (nicio fișă, L18 / L23): eroare de interogare, pagină cu mai multe rânduri decât s-au cerut, pagină care nu avansează, peste MAX_PAGINI.
// Citirile nu formează un instantaneu atomic (limită declarată în fereastră: ora citirii + „Recitește”).
// ════════════════════════════════════════════════════════════════
import { serieCanon } from '../izoDocumenteLogica.js'

export const PAGINA = 500
export const LOT = 100
export const MAX_PAGINI = 10000

// citește toate rândurile unei interogări (construita = () => query nou, cu filtrele) pe pagini keyset pe `id`
export async function toatePaginile(construita, { pagina = PAGINA, maxPagini = MAX_PAGINI } = {}) {
  const out = []
  let dupa = null
  for (let n = 0; ; n++) {
    if (n >= maxPagini) throw new Error('Citirea are prea multe pagini (oprită, ca să nu fie o listă tăiată).')
    let q = construita().order('id', { ascending: true }).limit(pagina)
    if (dupa != null) q = q.gt('id', dupa)
    const { data, error } = await q
    if (error) throw new Error(error.message || 'eroare de citire')
    const d = data || []
    if (d.length > pagina) throw new Error('Serverul a întors mai multe rânduri decât s-au cerut: citire refuzată.')
    if (!d.length) return out
    const ultim = d[d.length - 1].id
    if (dupa != null && !(ultim > dupa)) throw new Error('Paginarea nu avansează: citire refuzată.')
    out.push(...d)
    dupa = ultim
  }
}

const inLoturi = (lista, n = LOT) => { const r = []; for (let i = 0; i < lista.length; i += n) r.push(lista.slice(i, i + n)); return r }

// → { pachete, tronsoane, randuri, magazie: Map(serieCanon → [rădăcini]), cititLa }
export async function citesteDateTaiere(sb, proiectId, opt = {}) {
  if (proiectId == null) throw new Error('Cartea nu e legată de un proiect din Execuție.')
  // dreptul se întreabă EXPLICIT întâi (review #1422 cod P1): RLS-ul Izometriei / registrului (fn_izo_citire pe proiect) FILTREAZĂ rândurile fără eroare,
  // deci un SELECT gol nu dovedește „nicio bucată”. Fals = fără drept (nicio fișă), eroare = eroare, adevărat = abia atunci se citește (ca CtcSubtraversari.jsx).
  const d = await sb.rpc('fn_izo_citire', { p_proiect: proiectId })
  if (d.error) throw new Error(d.error.code === '42501' ? 'Fără drept de citire în Izometrie pe acest proiect.' : `Dreptul de citire în Izometrie nu s-a putut verifica: ${d.error.message || 'eroare'}`)
  if (d.data !== true) throw new Error('Fără drept de citire în Izometrie pe acest proiect: fișele nu se pot face din ERP.')
  const tronsoane = await toatePaginile(() => sb.from('executie_tronsoane').select('id, cod, ordine').eq('proiect_id', proiectId), opt)
  const pachete = await toatePaginile(() => sb.from('executie_pachete_lansare').select('id, cod_document_full, status, tronson_id').eq('proiect_id', proiectId), opt)
  const randuri = []
  for (const lot of inLoturi(pachete.map(p => p.id))) {
    randuri.push(...await toatePaginile(() => sb.from('executie_tevi').select('id, pachet_id, poz_in_pachet, tip_rand, serie_unica, lungime_m, sudura_cod').in('pachet_id', lot), opt))
  }
  const serii = [...new Set(randuri.filter(r => r.tip_rand === 'teava').map(r => serieCanon(r.serie_unica)).filter(Boolean))]
  const magazie = new Map()
  for (const lot of inLoturi(serii)) {
    // eligibilitatea pe server: rădăcini, proiectul cărții, „teava”, neanulate (stare goală = eligibilă); numărarea DOAR după toate paginile lotului
    const rs = await toatePaginile(() => sb.from('magazie_bucati').select('id, serie_canon, lungime_mm, lungime_m, stare')
      .eq('proiect_id', proiectId).eq('tip_cod', 'teava').is('parinte_id', null).or('stare.is.null,stare.neq.anulata').in('serie_canon', lot), opt)
    for (const r of rs) { if (!magazie.has(r.serie_canon)) magazie.set(r.serie_canon, []); magazie.get(r.serie_canon).push(r) }
  }
  return { tronsoane, pachete, randuri, magazie, cititLa: Date.now() }
}
