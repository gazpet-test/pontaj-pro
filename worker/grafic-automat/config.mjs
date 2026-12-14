// Configurația workerului: DOAR variabile de mediu (numele de mai jos; valorile nu stau în repo, în jurnale sau în mesaje de eroare).
//   GRAFIC_SUPABASE_URL        https://<proiect>.supabase.co
//   GRAFIC_SUPABASE_ANON_KEY   cheia PUBLICĂ anon (trece doar gateway-ul PostgREST)
//   GRAFIC_WORKER_SECRET       secretul propriu al workerului = valoarea din Vault GRAFIC_WORKER_SECRET (64 hex; L10: secret per integrare)
//   GRAFIC_ANTHROPIC_API_KEY   cheia API Anthropic DEDICATĂ graficului (decizia owner-ului, spec §12), cu plafon lunar în consolă
//   GRAFIC_MODEL               opțional; implicit claude-opus-5-5; doar modele cu tarif cunoscut (cost.mjs)
//   GRAFIC_PAUZA_S             opțional; pauza dintre interogările cozii goale (implicit 60 s, între 15 și 3600)
//   GRAFIC_FISIER_OPRIT        opțional; calea ABSOLUTĂ a fișierului de oprire de urgență (lansatorul o dă: RADACINA\OPRIT). Dacă fișierul apare,
//                              workerul nu mai preia și nu mai rezervă niciun apel AI (review adversarial P1-4, 09.12.2026)
import { hostname } from 'node:os'
import { isAbsolute, win32 } from 'node:path'
import { PRETURI, MODEL_IMPLICIT } from './cost.mjs'

export const VARIABILE = ['GRAFIC_SUPABASE_URL', 'GRAFIC_SUPABASE_ANON_KEY', 'GRAFIC_WORKER_SECRET', 'GRAFIC_ANTHROPIC_API_KEY']

export function citesteConfig(env = process.env) {
  const lipsa = VARIABILE.filter(k => !env[k] || !String(env[k]).trim())
  if (lipsa.length) throw new Error('lipsesc variabilele de mediu: ' + lipsa.join(', '))
  const secret = String(env.GRAFIC_WORKER_SECRET).trim()
  if (!/^[0-9a-f]{64}$/.test(secret)) throw new Error('GRAFIC_WORKER_SECRET trebuie să aibă 64 de caractere hex (valoarea nu se afișează)')
  const model = env.GRAFIC_MODEL ? String(env.GRAFIC_MODEL).trim() : MODEL_IMPLICIT
  if (!PRETURI[model]) throw new Error(`GRAFIC_MODEL fără tarif cunoscut (${Object.keys(PRETURI).join(', ')})`)
  const pauza = env.GRAFIC_PAUZA_S === undefined || String(env.GRAFIC_PAUZA_S).trim() === '' ? 60 : Number(env.GRAFIC_PAUZA_S)
  if (!(Number.isInteger(pauza) && pauza >= 15 && pauza <= 3600)) throw new Error('GRAFIC_PAUZA_S: întreg între 15 și 3600')
  const fo = env.GRAFIC_FISIER_OPRIT === undefined ? '' : String(env.GRAFIC_FISIER_OPRIT).trim()
  if (fo && !isAbsolute(fo) && !win32.isAbsolute(fo)) throw new Error('GRAFIC_FISIER_OPRIT: cale absolută')
  const lucrator = `grafic-${hostname().toLowerCase().replace(/[^a-z0-9_.-]/g, '-').slice(0, 60)}-${process.pid}`
  return { url: String(env.GRAFIC_SUPABASE_URL).trim().replace(/\/+$/, ''), cheieAnon: String(env.GRAFIC_SUPABASE_ANON_KEY).trim(), secret,
    apiKey: String(env.GRAFIC_ANTHROPIC_API_KEY).trim(), model, pauzaMs: pauza * 1000, lucrator, fisierOprit: fo || null }
}
