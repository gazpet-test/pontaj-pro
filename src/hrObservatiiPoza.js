// ═══════════════════════════════════════════════════════════════════════════
// hrObservatiiPoza.js — HR → „Observații”: butonul „Vezi poza” (22.12.2026; poza urcată din portal stă în bucket-ul privat
// portal-observatii, închis clienților prin politica restrictivă a Storage-ului).
// Calea controlată: funcția edge poze-upload, acțiunea „vezi_observatie” — clientul trimite DOAR id-ul observației; serverul verifică
// rolul (predicatul HR din BD: owner sau 'hr' editor / admin), citește rândul ca utilizatorul (RLS) și întoarce un URL semnat de
// descărcare de 5 minute pe calea pozei din rândul acela. Aici: URL-ul e verificat (forma de semnare pe bucket-ul observațiilor),
// poza descărcată ca blob (fără cookie-uri) și dată ecranului; nimic nu se păstrează.
// Rezultat: { stare: 'ok', blob } | { stare: 'eroare', mesaj }. Citire: o reîncercare nu are efecte (nimic scris pe server).
// ═══════════════════════════════════════════════════════════════════════════
import { FUNCTIE, citesteRaspuns } from './lib/pozeIncarcare.js'

export const ACTIUNE_VEZI = 'vezi_observatie'
export const MESAJE_VEZI = {
  POZE_ACCES_REFUZAT: 'Nu ai drept să vezi poza (sau sesiunea a expirat). Intră din nou.',
  POZE_FARA_SESIUNE: 'Sesiunea a expirat. Intră din nou.',
  POZE_NEGASITA: 'Observația nu mai există sau nu o poți vedea.',
  POZE_FARA_POZA: 'Observația nu are poză.',
  POZE_FISIER_LIPSA: 'Fișierul pozei lipsește din arhivă. Spune-i administratorului.',
  POZE_INACTIV: 'Vizualizarea pozelor nu e încă pornită.',
  POZE_NEACTIVAT: 'Vizualizarea pozelor nu e încă pornită.',
  POZE_CERERE_INVALIDA: 'Cererea pentru poză nu e validă. Reîncarcă lista.',
}
export const MESAJ_RETEA = 'Poza nu a putut fi adusă (legătură slabă sau eroare de server). Încearcă din nou.'
const RE_CALE = /^\/storage\/v1\/object\/sign\/portal-observatii\/observatii\/[1-9][0-9]*\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/

export const MESAJ_CONFIG = 'Poza nu poate fi verificată (adresa serverului lipsește din configurare). Spune-i administratorului.'

// originea proiectului Supabase (VITE_SUPABASE_URL): doar https; altfel null
export function originePoza(baza) {
  try { const b = new URL(String(baza ?? '')); return b.protocol === 'https:' ? b.origin : null } catch { return null }
}

// URL-ul de la server: https, ACEEAȘI origine cu proiectul (obligatorie: fără ea nimic nu e valid), calea de semnare a bucket-ului
// observațiilor, cu token. (Runda 2, 22.12.2026: înainte, fără origine se accepta orice https = fail-open, L18.)
export function urlPozaValid(url, baza) {
  const origine = originePoza(baza)
  if (!origine) return false
  let u
  try { u = new URL(String(url)) } catch { return false }
  if (u.protocol !== 'https:' || u.origin !== origine) return false
  return RE_CALE.test(u.pathname) && !!u.searchParams.get('token') && !u.hash && !u.username && !u.password
}

const apel = async p => { try { return await p } catch (e) { return { data: null, error: e || new Error('RETEA') } } }
const eroare = mesaj => ({ stare: 'eroare', mesaj })

/** client = supabase-js al sesiunii ERP; id = id-ul observației; opt.baza = URL-ul proiectului (OBLIGATORIU; lipsă = eroare, nimic cerut);
 *  opt.fetchFn = pentru teste (implicit fetch-ul global) */
export async function veziPozaObservatie(client, id, { fetchFn = globalThis.fetch, baza = null } = {}) {
  if (!Number.isSafeInteger(id) || id <= 0) return eroare(MESAJE_VEZI.POZE_CERERE_INVALIDA)
  if (!originePoza(baza)) return eroare(MESAJ_CONFIG)
  const r = await citesteRaspuns(await apel(client.functions.invoke(FUNCTIE, { body: { actiune: ACTIUNE_VEZI, id } })))
  if (r.status !== 200) {
    const cod = typeof r.corp?.eroare === 'string' ? r.corp.eroare : null
    return eroare((r.status >= 400 && r.status < 500) || r.status === 503 ?(MESAJE_VEZI[cod] || MESAJ_RETEA) : MESAJ_RETEA)
  }
  if (r.corp?.ok !== true || !urlPozaValid(r.corp.url, baza)) return eroare(MESAJ_RETEA)
  let res
  // redirect: 'error' = un redirect (spre orice origine) e refuzat de browser; plus verificarea adresei finale (Jakarinos r1, P1)
  try { res = await fetchFn(r.corp.url, { cache: 'no-store', credentials: 'omit', redirect: 'error' }) } catch { return eroare(MESAJ_RETEA) }
  if (res?.redirected || (res?.url && !urlPozaValid(res.url, baza))) return eroare(MESAJ_RETEA)
  if (!res?.ok) return eroare(res?.status === 404 ? MESAJE_VEZI.POZE_FISIER_LIPSA : MESAJ_RETEA)
  let blob
  try { blob = await res.blob() } catch { return eroare(MESAJ_RETEA) }
  if (!blob || !(blob.size > 0) || (blob.type && !blob.type.startsWith('image/'))) return eroare(MESAJ_RETEA)
  return { stare: 'ok', blob }
}
