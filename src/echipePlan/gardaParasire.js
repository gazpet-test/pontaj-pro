// gardaParasire.js — „ai modificări nesalvate”: fila Echipe înregistrează o întrebare cât are modificări; Execuție o consultă înainte să schimbe
// fila sau proiectul (aplicația folosește BrowserRouter, fără blocarea navigării din react-router). Închiderea / reîncărcarea paginii: beforeunload.
let garda = null
export const seteazaGarda = fn => { garda = typeof fn === 'function' ? fn : null }
// true = se poate pleca (nimic nesalvat sau omul a confirmat)
export const poatePleca = () => {
  if (!garda) return true
  try { return garda() === true } catch { return false }
}

// Butonul „Înapoi” al browserului: cât există modificări nesalvate, o intrare-SANTINELĂ în istoric (aceeași adresă, aceeași stare a routerului + un
// marcaj) prinde primul „Înapoi”: adresa nu se schimbă, deci routerul nu mută nimic; se întreabă omul. „Rămân” = santinela se pune la loc;
// „Plec” = se merge efectiv un pas înapoi. Dezarmarea cu `scoate` (modificările au dispărut, ex. anulare până la început) scoate santinela din istoric.
// Limita: dacă pagina se părăsește prin butoanele aplicației (după confirmare), santinela rămâne în istoric ca o intrare dublă a filei.
const MARCAJ = '__echipeSantinela'
export function armeazaInapoi(win, intreaba) {
  const h = win?.history
  if (!h?.pushState || !win.addEventListener) return { dezarmeaza: () => {} }
  const eSantinela = () => !!(h.state && h.state[MARCAJ] === true)
  const pune = () => h.pushState({ ...(h.state || {}), [MARCAJ]: true }, '', win.location.href)
  if (!eSantinela()) pune()
  let plecare = false, activ = true
  const laPop = () => {
    if (!activ || plecare || eSantinela()) return
    let pleaca = false
    try { pleaca = intreaba() === true } catch { pleaca = false }
    if (pleaca) { plecare = true; h.back() } else pune()
  }
  win.addEventListener('popstate', laPop)
  return {
    dezarmeaza(scoate = false) {
      if (!activ) return
      activ = false
      win.removeEventListener('popstate', laPop)
      if (scoate && !plecare && eSantinela()) h.back()
    },
  }
}
