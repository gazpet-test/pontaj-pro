// Pagina publică /s (semnătura pe telefon): tokenul din fragmentul adresei (#<base64url> din SMS sau #t=<hex64> din linkurile MP-ului) se preia
// în MEMORIE și se ȘTERGE din adresă ÎNAINTEA telemetriei — main.jsx cheamă preiaTokenSemnatura înainte de Sentry.init, deci Sentry nu vede niciodată
// adresa cu token (nici în URL-ul evenimentelor, nici în breadcrumb-urile de navigare, nici dacă pagina /s nu se încarcă). Jakarinos r4 P1 (L10).
// Același tipar ca preiaCodDinAdresa (portalul angajatului).
import { tokenDinFragment } from '../supabase/functions/_shared/semnaturaLink.mjs'

let preluat = false
let tokenMemorat = null

// Calea /s EXACT cum o potrivește routerul (react-router 6, ruta „/s”, fără caseSensitive): fiecare segment decodat (cu „/” recodat ca %2F, ca decodePath),
// fără diferență de majuscule, oricâte „/” la final (Jakarinos r5 P1: /S, /s//, /%73 deschid aceeași pagină). Paritatea cu matchRoutes e testată.
const decodeazaCalea = p => p.split('/').map(s => { try { return decodeURIComponent(s).replace(/\//g, '%2F') } catch { return s } }).join('/')
export const esteCaleaSemnatura = pathname => /^\/s\/*$/i.test(decodeazaCalea(String(pathname || '')))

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
