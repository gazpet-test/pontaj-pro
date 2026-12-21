// ═══════════════════════════════════════════════════════════════════════════
// accesModul.js — regulile GENERICE de acces pe module, o singură definiție (L19) pentru rute (App.jsx: hasModuleAccess, DoarIntern)
// și pentru ecranul de telefon /m (AppMobilManageri: ce butoane se arată). Funcții pure, fără citiri: profilul vine din AuthContext
// (profiles + user_module_access: module_access = lista cheilor, module_access_levels = { cheie: nivel }).
// Rutele și serverul decid accesul real; aici e doar regula comună.
// ═══════════════════════════════════════════════════════════════════════════

// Bypass-ul owner-ului în ecranul /m: true = owner-ul vede toate butoanele (ca azi). Schimbat pe false (o linie), owner-ul se comportă în /m
// ca orice cont (vede doar ce are bifat). Se aplică DOAR ecranului /m: rutele (App.jsx) păstrează mereu bypass-ul owner-ului.
export const OWNER_VEDE_TOT = true

// Dreptul pe un modul: owner (dacă bypass-ul e activ) SAU cheia exactă SAU un sub-modul „<cheie>.xxx” (ex. 'pontajpro.pontaj' => 'pontajpro').
// Aceeași expresie ca vechiul hasModuleAccess din App.jsx (paritate testată în src/lib/accesModul.test.js, inclusiv formele greșite).
export function areModul(profil, modul, ownerBypass = true) {
  if (!profil) return false
  if (ownerBypass && profil.is_owner === true) return true
  const ma = profil.module_access || []
  return ma.some(m => m === modul || m.startsWith(modul + '.'))
}

// Nivelul pe cheia EXACTĂ a modulului (sub-modulele NU contează): owner (dacă bypass-ul e activ) SAU module_access_levels[modul] în lista dată.
// Formă lipsă / greșită (null, listă, nivel necunoscut) = false: „necunoscut” nu dă drept (L18).
export function areNivelModul(profil, modul, niveluri, ownerBypass = true) {
  if (!profil) return false
  if (ownerBypass && profil.is_owner === true) return true
  const lv = profil.module_access_levels
  if (!lv || typeof lv !== 'object' || Array.isArray(lv) || !Object.prototype.hasOwnProperty.call(lv, modul)) return false
  return Array.isArray(niveluri) && typeof lv[modul] === 'string' && niveluri.includes(lv[modul])
}

// Cont intern = adresa de logare se termină în @gazpet.ro (regula gărzii DoarIntern pentru /tichete și /consumabile).
// Utilizator necunoscut (null) = nu e intern.
export function esteContIntern(user) {
  return (user?.email || '').toLowerCase().endsWith('@gazpet.ro')
}
