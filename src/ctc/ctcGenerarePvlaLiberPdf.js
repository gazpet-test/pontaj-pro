// ════════════════════════════════════════════════════════════════
// ctcGenerarePvlaLiberPdf.js — PDF A4 portret pentru PVLA cu texte pe rând („montaj fir conductă”, „tragere în gaura forată”): o pagină pe rând, în ordinea
// tabelului, pe macheta comună a PV-urilor de lucrări ce devin ascunse (paginaPvlaHtml din ctcGenerarePatPdf.js). Randarea și verificarea „nu încape pe A4”
// = randeazaPagini (comună): un text care nu încape = eroare explicită, nu tăiere.
// ════════════════════════════════════════════════════════════════
import { randeazaPagini, depasestePagina } from './ctcGenerareIzolatiePdf.js'
import { paginaPvlaHtml } from './ctcGenerarePatPdf.js'
import { textePvLiber, CONFIG_PVLA_LIBER } from './ctcGenerarePvlaLiber.js'

// ctx = { proiect, plansa, tronsonNr, obiectiv, semnatari }
export const paginaPvLiberHtml = (r, ctx, cfg = CONFIG_PVLA_LIBER) => paginaPvlaHtml(textePvLiber(r, ctx, cfg), ctx, cfg)

// MĂSURAREA reală, înaintea generării (review #1420): paginile se așază în afara ecranului, cu aceeași machetă și aceeași verificare ca la randare
// (depasestePagina); → numerele (1-based) ale paginilor care nu încap. O estimare după numărul de caractere nu ține cont de lățimea lor — măsurarea da.
export async function paginiCareNuIncap(pagini) {
  if (typeof document === 'undefined' || !Array.isArray(pagini) || !pagini.length) return []
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-20000px;top:0;visibility:hidden'
  host.innerHTML = pagini.join('')
  document.body.appendChild(host)
  try {
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    return [...host.children].map((el, i) => (depasestePagina(el) ? i + 1 : 0)).filter(Boolean)
  } finally { document.body.removeChild(host) }
}

/** → { blob, pagini }: un PV pe rând, în ordinea `randuri` (= valideazaRanduriLiber(...).ok). */
export async function genereazaPdfLiber({ randuri, tronsonNr, proiect, plansa, obiectiv, semnatari, cfg = CONFIG_PVLA_LIBER, randeaza = randeazaPagini }) {
  if (!Array.isArray(randuri) || !randuri.length) throw new Error('Nu e niciun PV de generat.')
  return randeaza(randuri.map(r => paginaPvLiberHtml(r, { tronsonNr, proiect, plansa, obiectiv, semnatari }, cfg)))
}
