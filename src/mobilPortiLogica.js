// ═══════════════════════════════════════════════════════════════════════════
// mobilPortiLogica.js — porțile de afișare ale butoanelor din lansatorul de telefon /m (AppMobilManageri). Logica pură.
// Fiecare buton se arată DOAR dacă utilizatorul are dreptul pe care îl cer ruta / serverul unde duce butonul; „fără drept” ȘI
// „necunoscut / eroare / încă se încarcă” = ascuns (fail-closed, L18). Rutele și serverul refuză oricum: aici e doar vizibilitatea.
// Regulile vin din aceleași funcții ca rutele (src/lib/accesModul.js, L19):
//   * Raport lucrare  -> owner SAU cel puțin o lucrare încărcată cu succes (serverul cere dreptul pe șantierul alocat, fn_raport_santier_drept)
//   * Pontaj echipă   -> ruta /pontaj (requireModule="pontajpro"): areModul(profil, 'pontajpro')
//   * Raportare problemă -> ruta /tichete (DoarIntern): esteContIntern(user) (fără bypass de owner, ca garda rutei)
//   * Cerere transport -> ruta /logistica (requireModule="logistica"): areModul(profil, 'logistica')
//   * Uscare conductă -> arataButonUscare (cheia EXACTĂ 'executie' editor / admin, partea de modul din fn_executie_nod_drept(proiect, true))
// Bypass-ul owner-ului: constanta OWNER_VEDE_TOT din accesModul.js (parametrul ownerVedeTot, implicit ea).
// ═══════════════════════════════════════════════════════════════════════════

import { OWNER_VEDE_TOT, areModul, esteContIntern } from './lib/accesModul.js'
import { arataButonUscare } from './uscareMobilLogica.js'

// Profilul din AuthContext e folosit DOAR dacă e gata (profileReady) și e al contului pentru care s-a încărcat ecranul, iar sesiunea nu s-a
// schimbat între timp; altfel = necunoscut (null) -> butoanele care depind de el se ascund (nu „fără drept” definitiv: revin când e gata).
export function profilVerificat({ authProfile, authGata, uidIncarcat, uidSesiune }) {
  if (authGata !== true || !authProfile || typeof authProfile !== 'object') return null
  if (!uidIncarcat || authProfile.id !== uidIncarcat || uidSesiune !== uidIncarcat) return null
  return authProfile
}

// -> { raport, pontaj, tichet, transport, uscare } (boolean); orice intrare lipsă / necunoscută = false
// user = utilizatorul citit de /m (supabase.auth.getUser), sitesStare = 'ok' | 'eroare' | altceva (încă se încarcă),
// profilStare = 'ok' (rândul din profiles citit) | 'eroare' | altceva (încă se încarcă). Raportul zilnic are nevoie de profilul local
// (identitatea cererilor și ciorna sunt legate de id-ul lui): fără el intrarea în formular e ascunsă, nu „formular fără salvare” (review r7 P1)
export function vizibilitateButoane({ authProfile, authGata, uidIncarcat, uidSesiune, user, sites, sitesStare, profilStare }, ownerVedeTot = OWNER_VEDE_TOT) {
  const profil = profilVerificat({ authProfile, authGata, uidIncarcat, uidSesiune })
  const acelasiCont = !!uidIncarcat && uidSesiune === uidIncarcat && user?.id === uidIncarcat
  const lucrari = sitesStare === 'ok' && Array.isArray(sites) && sites.length > 0
  return {
    raport: acelasiCont && profilStare === 'ok' && ((ownerVedeTot === true && profil?.is_owner === true) || lucrari),
    pontaj: areModul(profil, 'pontajpro', ownerVedeTot === true),
    tichet: acelasiCont && esteContIntern(user),
    transport: areModul(profil, 'logistica', ownerVedeTot === true),
    uscare: arataButonUscare(profil, ownerVedeTot === true),
  }
}
