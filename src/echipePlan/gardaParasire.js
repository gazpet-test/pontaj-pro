// gardaParasire.js — „ai modificări nesalvate”: fila Echipe înregistrează o întrebare cât are modificări; Execuție o consultă înainte să schimbe
// fila sau proiectul (aplicația folosește BrowserRouter, fără blocarea navigării din react-router). Închiderea / reîncărcarea paginii: beforeunload.
let garda = null
export const seteazaGarda = fn => { garda = typeof fn === 'function' ? fn : null }
// true = se poate pleca (nimic nesalvat sau omul a confirmat)
export const poatePleca = () => {
  if (!garda) return true
  try { return garda() === true } catch { return false }
}
