// Citirea TUTUROR rândurilor unui tabel peste plafonul serverului (1.000 de rânduri pe cerere): keyset pe id, până la
// pagina goală (paginareKeyset existent). Eroarea se aruncă — apelantul o arată, nu o transformă într-o listă scurtă.
import { paginareKeyset } from './hrDeciziiUtil.js'

/** filtre(q) primește interogarea și întoarce interogarea cu filtrele aplicate (ex. q => q.eq('activ', true)). */
export function citesteToate(supabase, tabel, coloane, filtre = q => q) {
  const cuId = /(^|,)\s*id\s*(,|$)/.test(coloane) || coloane.trim() === '*' ? coloane : 'id, ' + coloane
  return paginareKeyset((dupa, pas) => {
    let q = filtre(supabase.from(tabel).select(cuId)).order('id', { ascending: true }).limit(pas)
    if (dupa != null) q = q.gt('id', dupa)
    return q
  })
}
