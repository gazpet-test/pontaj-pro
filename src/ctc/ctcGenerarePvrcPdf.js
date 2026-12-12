// ════════════════════════════════════════════════════════════════
// ctcGenerarePvrcPdf.js — pagina A4 portret a „PVRC materiale” (proces-verbal de recepție calitativă), pe LOT: antetul firmei + cod formular +
// obiectivul (ca la PV-urile de izolație), nr. / data recepției (puncte dacă lipsește), liniile de material numerotate, documentele de bază,
// constatarea, concluzia, mențiunile, rubricile de semnătură cu numele din fereastră (semnătura goală). Randarea = randeazaPagini (comună).
// ════════════════════════════════════════════════════════════════
import { esc, randeazaPagini, numeSemnatari, ROLURI_SEMNATURA_IZOLATIE } from './ctcGenerareIzolatiePdf.js'
import { CONFIG_PVRC, dataReceptie } from './ctcGenerarePvrc.js'

const FMT = { latime: 794, inaltime: 1123 }
const sectiune = (titlu, continut) => `<div style="margin:16px 0 4px;font-weight:700">${esc(titlu)}</div><div style="margin-left:18px">${continut}</div>`

// pv = construiestePvrc(...); ctx = { obiectiv, proiectNr, plansa, dataIso, documente:[text], semnatari }
export function paginaPvrcHtml(pv, ctx = {}, cfg = CONFIG_PVRC) {
  const docs = [ctx.proiectNr ? `Proiect nr: ${ctx.proiectNr}${ctx.plansa ? '  ' + ctx.plansa : ''}` : 'Proiect nr: ..................', ...(ctx.documente || []), ...(pv.documente || [])]
    .map(x => String(x ?? '').trim()).filter(Boolean)
  const nume = numeSemnatari(ctx)
  return `<div data-pagina="1" style="width:${FMT.latime}px;height:${FMT.inaltime}px;padding:70px 72px 60px;box-sizing:border-box;background:#fff;color:#000;font-family:'Times New Roman',Times,serif;font-size:14.5px;line-height:1.35;position:relative;overflow:hidden">
    <div style="font-size:12px;border-bottom:1px solid #000;padding-bottom:6px;margin-bottom:34px">
      <div style="display:flex;justify-content:space-between;font-weight:700"><span>S.C GAZPET INSTAL SRL PLOIEȘTI</span><span>${esc(cfg.codFormular)}</span></div>
      <div style="margin-top:4px"><b>OBIECTIVUL:</b> ${ctx.obiectiv ? `„${esc(ctx.obiectiv)}”` : ''}</div>
    </div>
    <div style="text-align:center;font-size:18px;font-weight:700;margin-bottom:6px">${esc(cfg.titlu)}</div>
    <div style="text-align:center;margin-bottom:24px">Nr. ........../data: ${esc(dataReceptie(ctx.dataIso))}</div>
    ${sectiune('Cu ocazia verificării efectuate la:', pv.linii.map((l, i) => `<div data-linie="1" style="margin:0 0 6px;overflow-wrap:anywhere">${i + 1}. ${esc(l)}</div>`).join(''))}
    ${sectiune('Au stat la baza verificărilor următoarele documente:', docs.map(d => `<div style="margin:0 0 4px;overflow-wrap:anywhere">${esc(d)}</div>`).join(''))}
    ${sectiune('Din verificările efectuate pe teren și examinarea documentelor au rezultat următoarele:', esc(pv.constatare))}
    ${sectiune('Au fost stabilite următoarele măsuri (concluzii):', esc(pv.concluzie))}
    ${sectiune('Mențiuni speciale:', esc(cfg.mentiuni))}
    <div data-semnaturi="1" style="display:flex;justify-content:space-between;margin-top:56px;font-weight:700">
      ${ROLURI_SEMNATURA_IZOLATIE.map((r, i) => `<div style="width:40%"><div>${esc(r)}</div><div data-nume="1" style="height:60px;overflow:hidden;font-weight:400;overflow-wrap:anywhere;word-break:break-word">${esc(nume[i])}</div></div>`).join('')}
    </div>
  </div>`
}

/** → { blob, pagini } (o pagină; un PVRC care nu încape = eroare, nu tăiere) */
export async function genereazaPdfPvrc({ pv, ctx, cfg = CONFIG_PVRC }) {
  if (!pv || pv.gol) throw new Error('PVRC-ul nu are nicio linie de material.')
  return randeazaPagini([paginaPvrcHtml(pv, ctx, cfg)])
}
