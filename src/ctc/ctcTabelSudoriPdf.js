// ════════════════════════════════════════════════════════════════
// ctcTabelSudoriPdf.js — paginile A4 portret ale „Tabel sudori autorizați”: antetul firmei + OBIECTIVUL (ca la celelalte generatoare), titlul,
// tabelul cu 4 coloane (Nr. crt. | Nume și prenume | Autorizație | Poanson), capul de tabel repetat pe fiecare pagină; sub tabel, pe ultima
// pagină, la stânga: „RTS” + numele din fereastră (opțional; rubrica de semnătură rămâne goală). Randarea = randeazaPagini (comună: o pagină
// care nu încape = eroare, nu tăiere).
// ════════════════════════════════════════════════════════════════
import { esc, randeazaPagini } from './ctcGenerareIzolatiePdf.js'
import { CONFIG_SUDORI, impartePagini } from './ctcTabelSudori.js'

const FMT = { latime: 794, inaltime: 1123 }
const curat = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim())
const TD = 'border:1px solid #000;padding:4px 6px;vertical-align:top;overflow-wrap:anywhere;word-break:break-word'

function capTabel(cfg) {
  return `<tr>${cfg.coloane.map((c, i) => `<th style="${TD};font-weight:700;text-align:center;background:#f2f2f2;width:${['10%', '38%', '34%', '18%'][i]}">${esc(c)}</th>`).join('')}</tr>`
}

// ctx = { obiectiv, rts }; pagina = rândurile ei; prima / ultima = ce se pune în plus pe ele
export function paginaTabelHtml(randuri, ctx = {}, { prima = true, ultima = true, nrPagina = 1, totalPagini = 1 } = {}, cfg = CONFIG_SUDORI) {
  return `<div data-pagina="1" style="width:${FMT.latime}px;height:${FMT.inaltime}px;padding:60px 64px 50px;box-sizing:border-box;background:#fff;color:#000;font-family:'Times New Roman',Times,serif;font-size:13.5px;line-height:1.3;position:relative;overflow:hidden">
    <div style="font-size:12px;border-bottom:1px solid #000;padding-bottom:6px;margin-bottom:${prima ? 26 : 14}px">
      <div style="display:flex;justify-content:space-between;font-weight:700"><span>S.C GAZPET INSTAL SRL PLOIEȘTI</span><span>${totalPagini > 1 ? `pag. ${nrPagina} / ${totalPagini}` : ''}</span></div>
      <div style="margin-top:4px"><b>OBIECTIVUL:</b> ${ctx.obiectiv ? `„${esc(ctx.obiectiv)}”` : ''}</div>
    </div>
    ${prima ? `<div style="text-align:center;font-size:17px;font-weight:700;margin-bottom:18px">${esc(cfg.titlu)}</div>` : ''}
    <table data-tabel="1" style="width:100%;border-collapse:collapse;table-layout:fixed">
      <thead>${capTabel(cfg)}</thead>
      <tbody>${randuri.map(r => `<tr data-rand="${r.nr}"><td style="${TD};text-align:center">${r.nr}</td><td style="${TD}">${esc(r.nume)}</td><td style="${TD}">${esc(r.autorizatie)}</td><td style="${TD};text-align:center">${esc(r.poanson)}</td></tr>`).join('')}</tbody>
    </table>
    ${ultima ? `<div data-rts="1" style="margin-top:36px;width:40%;font-weight:700"><div>RTS</div><div data-nume="1" style="height:50px;font-weight:400;overflow-wrap:anywhere">${esc(curat(ctx.rts))}</div></div>` : ''}
  </div>`
}

export function paginiTabelHtml(tabel, ctx = {}, cfg = CONFIG_SUDORI) {
  const pag = impartePagini(tabel.randuri, cfg)
  return pag.map((r, i) => paginaTabelHtml(r, ctx, { prima: i === 0, ultima: i === pag.length - 1, nrPagina: i + 1, totalPagini: pag.length }, cfg))
}

/** → { blob, pagini } */
export async function genereazaPdfTabelSudori({ tabel, ctx, cfg = CONFIG_SUDORI }) {
  if (!tabel || tabel.gol) throw new Error('Tabelul nu are niciun sudor ales.')
  return randeazaPagini(paginiTabelHtml(tabel, ctx, cfg))
}
