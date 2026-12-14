// ════════════════════════════════════════════════════════════════
// ctcFisaTaierePdf.js — PDF A4 portret „FIȘĂ EVIDENȚĂ TĂIERE ȚEAVĂ”: o pagină pe fișă (o țeavă), după modelul de șantier: antetul (proiectul, DATA goală),
// I) ȚEAVA INIȚIALĂ, II) TĂIETURI (capătul gol — decizia 5), TOTAL, rubricile antreprenor / beneficiar GOALE (fără nume / funcții — decizia 6).
// Celulele lipsă rămân goale (niciodată „DE COMPLETAT”); textul escapat. Randarea / verificarea „nu încape” = randeazaPagini (comună).
// ════════════════════════════════════════════════════════════════
import { esc, randeazaPagini } from './ctcGenerareIzolatiePdf.js'
import { metriText, randuriTaieturi } from './ctcFisaTaiere.js'

const FMT = { latime: 794, inaltime: 1123 }
const td = (v, extra = '') => `<td style="border:1px solid #000;padding:4px 6px;${extra}">${esc(v)}</td>`
const th = (v, extra = '') => `<th style="border:1px solid #000;padding:4px 6px;font-weight:700;${extra}">${esc(v)}</th>`
// desenul schematic al țevii (capetele A / B; la tăieturi A–D–D–B)
const desen = (etichete) => `<div style="display:flex;align-items:center;gap:6px;margin:6px 0 0 30px;font-size:13px;font-weight:700">
    ${etichete.map((e, i) => `<span>${esc(e)}</span>${i < etichete.length - 1 ? '<span style="flex:0 0 120px;border-top:6px solid #000;height:0"></span>' : ''}`).join('')}</div>`

// ctx = { numarLucrare, obiectiv }
export function paginaFisaHtml(f, ctx = {}) {
  const tai = randuriTaieturi(f)
  const proiect = [ctx.numarLucrare ? `PROIECT ${ctx.numarLucrare}` : 'PROIECT', ctx.obiectiv || ''].filter(Boolean).join(' - ')
  return `<div data-pagina="1" style="width:${FMT.latime}px;height:${FMT.inaltime}px;padding:60px 64px 50px;box-sizing:border-box;background:#fff;color:#000;font-family:'Times New Roman',Times,serif;font-size:14px;line-height:1.35;position:relative;overflow:hidden;overflow-wrap:anywhere;word-break:break-word">
    <div style="text-align:center;font-size:18px;font-weight:700;margin-bottom:14px">FIȘĂ EVIDENȚĂ TĂIERE ȚEAVĂ</div>
    <div data-proiect="1" style="text-align:center;font-weight:700;margin-bottom:14px">${esc(proiect)}</div>
    <div style="margin-bottom:18px"><b>DATA :</b> <span data-data="1"></span></div>
    <div style="font-weight:700;margin-bottom:6px">I) ȚEAVA INIȚIALĂ</div>
    <table style="border-collapse:collapse;width:60%;margin-left:30px"><thead><tr>${th('')}${th('SERIE')}${th('L')}</tr></thead>
      <tbody><tr data-initiala="1">${td('1.', 'width:30px')}${td(f.serieAfisata)}${td(metriText(f.L?.mm), 'width:90px;text-align:right')}</tr></tbody></table>
    ${desen(['A', 'B'])}
    <div style="font-weight:700;margin:22px 0 6px">II) TĂIETURI</div>
    <table style="border-collapse:collapse;width:100%"><thead><tr>${th('')}${th('SERIE')}${th('')}${th('L')}${th('TRONSON')}${th('SUDURI')}</tr></thead>
      <tbody>${tai.map((r, i) => `<tr data-taietura="${i + 1}">${td(`${i + 1}.`, 'width:30px')}${td(r.serie)}${td(r.capat, 'width:40px;text-align:center')}${td(r.l, 'width:70px;text-align:right')}${td(r.destinatie)}${td(r.suduri)}</tr>`).join('')}
      <tr>${td('', 'border:none')}${td('TOTAL :', 'border:none;text-align:right;font-weight:700')}${td('', 'border:none')}<td data-total="1" style="border:1px solid #000;padding:4px 6px;text-align:right;font-weight:700">${esc(metriText(f.totalMm))}</td>${td('', 'border:none')}${td('', 'border:none')}</tr></tbody></table>
    ${desen(['A', 'D', 'D', 'B'])}
    <div data-semnaturi="1" style="display:flex;justify-content:space-between;gap:24px;margin-top:40px;font-weight:700;font-size:13px">
      ${['ANTREPRENOR,', 'BENEFICIAR,'].map(e => `<div style="width:45%"><div>${e}</div><div style="margin-top:14px">NUME ȘI PRENUME</div><div style="height:26px"></div><div>FUNCȚIA</div><div style="height:26px"></div><div>DATA</div></div>`).join('')}
    </div>
  </div>`
}

/** → { blob, pagini }: o pagină pe fișă, în ordinea primită. */
export async function genereazaPdfFise({ fise, numarLucrare, obiectiv, randeaza = randeazaPagini }) {
  if (!Array.isArray(fise) || !fise.length) throw new Error('Nu e nicio fișă de generat.')
  return randeaza(fise.map(f => paginaFisaHtml(f, { numarLucrare, obiectiv })))
}
