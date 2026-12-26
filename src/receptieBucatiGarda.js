// Recepția de bucăți (packing list) pe o comandă: aceeași recepție nu se mai salvează de două ori (audit 26.12).
// Logică pură, testată separat; ecranul (ReceptieBucatiModal) o folosește la deschidere și la salvare.
import { paginareKeyset } from './hrDeciziiUtil.js'

/** Forma de comparație a unei serii: fără spații la capete și între caractere, majuscule. Gol → null. */
export const cheieSerie = s => {
  const t = String(s ?? '').replace(/\s+/g, '').toUpperCase()
  return t || null
}

/**
 * Seriile din formular care se repetă între ele sau există deja pe aceeași comandă.
 * existente = rândurile magazie_bucati ale comenzii ([{ serie }]) → { eroare: '' | mesaj }
 */
export function verificaSerii(linii, existente) {
  const deja = new Set((existente || []).map(r => cheieSerie(r.serie)).filter(Boolean))
  const vazute = new Set()
  const repetate = [], existenteGasite = []
  for (const l of linii || []) {
    const k = cheieSerie(l.serie)
    if (!k) continue
    if (vazute.has(k)) repetate.push(k)
    vazute.add(k)
    if (deja.has(k)) existenteGasite.push(k)
  }
  const lista = a => [...new Set(a)].slice(0, 5).join(', ') + (new Set(a).size > 5 ? ` și încă ${new Set(a).size - 5}` : '')
  if (repetate.length) return { eroare: `Seria apare de două ori în formular: ${lista(repetate)}.` }
  if (existenteGasite.length) return { eroare: `Bucățile cu seria ${lista(existenteGasite)} sunt deja recepționate pe această comandă. Scoate-le din listă.` }
  return { eroare: '' }
}

/**
 * Rezultatul unui INSERT: 'ok' | 'esec' (4xx = sigur nescris, se poate reîncerca) | 'necunoscut' (rețea / 5xx / fără status:
 * poate s-a scris → NU se reîncearcă orbește; se redeschide recepția, care arată ce există deja pe comandă) — L05.
 */
export function rezultatInsert({ error, status } = {}) {
  if (!error) return 'ok'
  return Number.isInteger(status) && status >= 400 && status < 500 ? 'esec' : 'necunoscut'
}

/** Toate bucățile deja legate de comandă (keyset pe id, fără plafonul de 1.000 rânduri). */
export async function bucatiPeComanda(supabase, comandaId) {
  return paginareKeyset((dupa, pas) => {
    let q = supabase.from('magazie_bucati').select('id, serie, created_at')
      .eq('comanda_furnizor_id', comandaId).order('id', { ascending: true }).limit(pas)
    if (dupa != null) q = q.gt('id', dupa)
    return q
  })
}
