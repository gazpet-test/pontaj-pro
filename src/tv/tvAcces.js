// Dashboard TV — garda de acces la rută (review Jakarinos #1379): owner SAU intrarea EXACTĂ a cheii în user_module_access.
// Un sub-modul („executie.ceva”) NU ajunge (spre deosebire de hasModuleAccess din App.jsx, care acceptă și sub-modulele).
// Accesul pe PROIECT rămâne la RLS (citirea proiectului); un cont TV fără niciun rând de acces pe proiect e tratat de RLS ca nerestrâns —
// contul TV se configurează explicit pe proiectul lui (precondiție operațională, nu cod).
export function areModulExact(profile, cheie) {
  if (!profile || !cheie) return false
  if (profile.is_owner === true) return true
  return Array.isArray(profile.module_access) && profile.module_access.includes(cheie)
}
