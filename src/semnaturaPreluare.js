// Pagina publică /s (semnătura pe telefon): tokenul din fragmentul adresei (#<base64url> din SMS sau #t=<hex64> din linkurile MP-ului) se preia
// în MEMORIE și se ȘTERGE din adresă ÎNAINTEA telemetriei — main.jsx cheamă preiaTokenSemnatura înainte de Sentry.init, deci Sentry nu vede niciodată
// adresa cu token (nici în URL-ul evenimentelor, nici în breadcrumb-urile de navigare, nici dacă pagina /s nu se încarcă). Jakarinos r4 P1 (L10).
// Același tipar ca preiaCodDinAdresa (portalul angajatului).
import { tokenDinFragment } from '../supabase/functions/_shared/semnaturaLink.mjs'

let preluat = false
let tokenMemorat = null

export const esteCaleaSemnatura = pathname => /^\/s\/?$/.test(String(pathname || ''))

/** Pe /s: citește tokenul din fragment, îl ține în memorie și curăță adresa (orice fragment / query, chiar invalid). Altă cale = nimic. */
export function preiaTokenSemnatura(loc = globalThis.location, hist = globalThis.history) {
  try {
    if (!loc || !esteCaleaSemnatura(loc.pathname)) return null
    const areCeva = String(loc.hash || '').length > 1 || String(loc.search || '').length > 1
    if (!preluat || areCeva) {
      tokenMemorat = tokenDinFragment(loc.hash)
      preluat = true
    }
    if (areCeva && hist && typeof hist.replaceState === 'function') hist.replaceState(hist.state ?? null, '', loc.pathname)
    return tokenMemorat
  } catch { return null }
}

/** Tokenul preluat (sau null). Pagina îl citește de aici; adresa nu-l mai conține. */
export const tokenSemnaturaPreluat = () => tokenMemorat
export const uitaTokenulSemnaturii = () => { tokenMemorat = null; preluat = false }
