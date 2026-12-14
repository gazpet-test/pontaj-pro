// ════════════════════════════════════════════════════════════════
// ctcGenerarePatPdf.js — PDF A4 portret pentru „PVLA pat de pământ mărunțit”: un PV de lucrări ce devin ascunse pe pagină (un rând din fereastră = o pagină,
// în ordinea tabelului). Antetul comun al generatoarelor (firma, codul formularului, obiectivul), rubricile de semnătură cu numele din fereastră (fără
// valori implicite), nesemnat. Randarea și verificarea „nu încape pe A4” = randeazaPagini (comună, ctcGenerareIzolatiePdf.js).
// ════════════════════════════════════════════════════════════════
import { esc, blocSemnaturi, randeazaPagini } from './ctcGenerareIzolatiePdf.js'
import { textePvPat, CONFIG_PAT } from './ctcGenerarePat.js'

const FMT = { latime: 794, inaltime: 1123 }
const rand = (eticheta, valoare) => `<div style="margin:0 0 16px"><b>${esc(eticheta)}</b> ${valoare}</div>`

// ctx = { tronsonNr, proiect, plansa, grosime, obiectiv, semnatari }
export function paginaPvPatHtml(r, ctx, cfg = CONFIG_PAT) {
  return paginaPvlaHtml(textePvPat(r, ctx, cfg), ctx, cfg)
}

// Macheta COMUNĂ a PV-urilor de lucrări ce devin ascunse (pat de pământ și PVLA cu texte pe rând, ctcGenerarePvlaLiberPdf.js — o singură machetă, L19).
// t = { titlu, numar, data, faza, identificare, proiect, plansa, concluzie, seTrece? } — „Se poate trece la” apare DOAR când t.seTrece e completat.
export function paginaPvlaHtml(t, ctx, cfg) {
  return `<div data-pagina="1" style="width:${FMT.latime}px;height:${FMT.inaltime}px;padding:70px 72px 60px;box-sizing:border-box;background:#fff;color:#000;font-family:'Times New Roman',Times,serif;font-size:15px;line-height:1.4;position:relative;overflow:hidden;overflow-wrap:anywhere;word-break:break-word">
    <div style="font-size:12px;border-bottom:1px solid #000;padding-bottom:6px;margin-bottom:40px">
      <div style="display:flex;justify-content:space-between;font-weight:700"><span>S.C GAZPET INSTAL SRL PLOIEȘTI</span><span>${esc(cfg.codFormular)}</span></div>
      <div style="margin-top:4px"><b>OBIECTIVUL:</b> ${ctx?.obiectiv ? `„${esc(ctx.obiectiv)}”` : ''}${t.tronson ? ` &nbsp;·&nbsp; <b>TRONSON</b> <span data-tronson="1">${esc(t.tronson)}</span>` : ''}</div>
    </div>
    <div data-titlu="1" style="text-align:center;font-size:17px;font-weight:700;margin-bottom:14px">${esc(t.titlu)}</div>
    <div style="text-align:center;font-size:15px;margin-bottom:36px">Nr. <b data-numar="1">${esc(t.numar)}</b> &nbsp;&nbsp; Data <b data-data="1">${esc(t.data)}</b></div>
    ${rand('Faza din lucrare supusă verificării:', `<span data-faza="1">${esc(t.faza)}</span>`)}
    ${rand('Elemente de identificare (sector, porțiune, ax, cotă etc.):', `<span data-identificare="1">${esc(t.identificare)}</span>`)}
    <div style="margin:0 0 16px">Verificările s-au făcut pe baza prevederilor proiectului nr. <b data-proiect="1">${esc(t.proiect)}</b> și a planșelor nr.: <b data-plansa="1">${esc(t.plansa)}</b>
      sau a dispoziției de șantier nr. .......... din data ..........</div>
    <div style="margin:26px 0 0"><b>Concluzii:</b> <span data-concluzie="1">${esc(t.concluzie)}</span></div>
    ${t.seTrece ? `<div style="margin:16px 0 0"><b>Se poate trece la:</b> <span data-se-trece="1">${esc(t.seTrece)}</span></div>` : ''}
    ${blocSemnaturi(cfg.semnatari, ctx?.semnatari)}
  </div>`
}

/** → { blob, pagini }: un PV pe rând, în ordinea `randuri` (= valideazaRanduri(...).ok). */
export async function genereazaPdfPat({ randuri, tronsonNr, proiect, plansa, grosime, obiectiv, semnatari, cfg = CONFIG_PAT, randeaza = randeazaPagini }) {
  if (!Array.isArray(randuri) || !randuri.length) throw new Error('Nu e niciun PV de generat.')
  return randeaza(randuri.map(r => paginaPvPatHtml(r, { tronsonNr, proiect, plansa, grosime, obiectiv, semnatari }, cfg)))
}
