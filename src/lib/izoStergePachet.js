// TKT-2026-0405: „🗑 Șterge pachetul” din editorul pachetului de lansare (Izometrie).
// Până acum ecranul nu avea deloc ștergere de pachet. Baza de date o permite deja, cu gărzile ei (trigger
// fn_izo_refuz_delete_pachet: refuz la nivelul „montaj” și pentru rândurile legate de registrul de țeavă, plus garda de
// acces pe proiect). Rândurile pachetului (executie_tevi) și documentele lui se șterg în CASCADĂ, în aceeași instrucțiune.
//
// Reguli de ecran, în plus față de BD (protecție pentru om, NU graniță de securitate — un DELETE direct le ocolește;
// impunerea lor în BD = trigger nou, propus separat, cere „da”-ul lui Răzvan):
//  · doar pachetele în ciornă (status 'draft'): un pachet aprobat / lansat / finalizat nu se șterge de aici
//  · fără documente atașate (PDF aprobat etc.): altfel fișierele din Storage ar rămâne orfane
//  · fără exporturi IZO, suduri de șanț sau alte pachete care îl referă (FK-urile ar refuza oricum; aici mesajul e clar)
// Ștergerea e condiționată (CAS): DELETE … WHERE id = … AND status = 'draft'. 0 rânduri = pachetul s-a schimbat între
// timp → nimic șters. Eroare fără cod sigur (rețea, timeout) = rezultat NECUNOSCUT → se recitește dacă pachetul mai există.

import { refuzSigur } from './izoPozitieRand.js'

/** Motivul pentru care pachetul NU se poate șterge din ecran, sau null dacă se poate. */
export function motivBlocareStergere({ status, nrDocumente, nrExporturi, nrSuduraSant, nrReferinte }) {
  if (status !== 'draft') return `Se pot șterge doar pachetele în ciornă (acesta e „${status ?? 'necunoscut'}”).`
  const numar = (v) => (Number.isFinite(v) ? v : null)
  for (const [v, text] of [[nrDocumente, 'documente atașate (ex. PDF aprobat) — scoate-le întâi'], [nrExporturi, 'exporturi IZO în istoric'],
    [nrSuduraSant, 'suduri de șanț înregistrate'], [nrReferinte, 'alte pachete care îl referă (revizie / legare)']]) {
    const n = numar(v)
    if (n == null) return 'Nu am putut verifica legăturile pachetului: reîncearcă.'
    if (n > 0) return `Pachetul are ${n} ${text}.`
  }
  return null
}

async function numara(q) {
  const { count, error } = await q
  if (error) return { eroare: error.message || String(error) }
  return { n: Number.isFinite(count) ? count : null }
}

/**
 * Citește starea curentă a pachetului și tot ce ar bloca ștergerea.
 * @returns {Promise<{ ok: true, pachet: {id, cod, status}, nrRanduri: number, nrCompletate: number, motiv: string|null } | { ok: false, eroare: string }>}
 */
export async function verificaStergere(supabase, pachetId) {
  const { data: p, error } = await supabase.from('executie_pachete_lansare')
    .select('id, cod_document_full, status').eq('id', pachetId).maybeSingle()
  if (error) return { ok: false, eroare: error.message || String(error) }
  if (!p) return { ok: false, eroare: 'Pachetul nu mai există (poate a fost șters între timp).' }
  const cap = { count: 'exact', head: true }
  const r = await Promise.all([
    numara(supabase.from('executie_tevi').select('id', cap).eq('pachet_id', pachetId)),
    numara(supabase.from('executie_tevi').select('id', cap).eq('pachet_id', pachetId)
      .or('serie_unica.not.is.null,sudura_cod.not.is.null,lungime_m.not.is.null')),
    numara(supabase.from('executie_pachete_documente').select('id', cap).eq('pachet_id', pachetId)),
    numara(supabase.from('executie_pachete_exports').select('id', cap).eq('pachet_lansare_id', pachetId)),
    numara(supabase.from('executie_pachete_sudura_sant').select('id', cap).eq('pachet_lansare_id', pachetId)),
    numara(supabase.from('executie_pachete_lansare').select('id', cap).or(`parent_pachet_id.eq.${pachetId},legare_de_pachet_id.eq.${pachetId}`)),
  ])
  const err = r.find(x => x.eroare)
  if (err) return { ok: false, eroare: err.eroare }
  const [randuri, completate, docs, exp, sant, refs] = r.map(x => x.n)
  if (randuri == null || completate == null) return { ok: false, eroare: 'serverul nu a raportat numărul de rânduri' }
  return {
    ok: true,
    pachet: { id: p.id, cod: p.cod_document_full, status: p.status },
    nrRanduri: randuri, nrCompletate: completate,
    motiv: motivBlocareStergere({ status: p.status, nrDocumente: docs, nrExporturi: exp, nrSuduraSant: sant, nrReferinte: refs }),
  }
}

/** Ultimul segment al codului (ex. „00054” din „43_GAZ_CTG2_DWG_00054”) — ce scrie omul ca să confirme. */
export function codConfirmare(cod) {
  const s = String(cod ?? '').trim()
  const m = s.match(/([A-Za-z0-9]+)$/)
  return m ? m[1] : s
}

/**
 * Șterge pachetul (cu rândurile și documentele lui, prin cascadă), doar dacă e încă ciornă.
 * @returns {Promise<
 *   { stare: 'sters' } |
 *   { stare: 'conflict' } |                  // nu mai era ciornă / nu mai exista: nimic șters
 *   { stare: 'eroare', eroare: string } |    // refuz sigur (gărzile BD, drept): nimic șters
 *   { stare: 'necunoscut', eroare: string }  // nu se știe; pachetul poate fi șters — se reîncarcă lista
 * >}
 */
export async function stergePachet(supabase, pachetId) {
  let rez
  try {
    rez = await supabase.from('executie_pachete_lansare').delete().eq('id', pachetId).eq('status', 'draft').select('id')
  } catch (e) { rez = { data: null, error: { message: e?.message || String(e) } } }
  const { data, error } = rez
  if (!error) return Array.isArray(data) && data.length === 1 ? { stare: 'sters' } : { stare: 'conflict' }
  if (refuzSigur(error)) return { stare: 'eroare', eroare: error.message || String(error) }
  // L05: răspuns pierdut — reconciliere cu serverul, nu presupunere
  const { data: inca, error: e2 } = await supabase.from('executie_pachete_lansare').select('id').eq('id', pachetId).maybeSingle()
  if (e2) return { stare: 'necunoscut', eroare: error.message || String(error) }
  return inca ? { stare: 'eroare', eroare: error.message || String(error) } : { stare: 'sters' }
}
