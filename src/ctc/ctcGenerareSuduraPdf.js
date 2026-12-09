// ════════════════════════════════════════════════════════════════
// ctcGenerareSuduraPdf.js — PDF A4 pentru „Tabel de execuție a sudurilor” (vedere) și „Buletin de examinare vizuală” (portret).
// html2canvas + jsPDF încărcate DINAMIC (ca ctcExport.js); colgroup în PROCENTE, 2× requestAnimationFrame înainte de captură (CLAUDE.md).
// Rubricile de semnătură sunt GOALE (decizia owner-ului 07.12.2026: se semnează pe hârtie); fără semnături desenate, fără ștampile, fără mențiuni despre
// cum a fost produs documentul. Celulele fără date în ERP rămân goale (nu „—”, nu „necunoscut”): se completează de mână.
// Paginarea se face după ÎNĂLȚIMEA REALĂ a rândurilor (măsurată în pagină): un rând nu se taie și nu dispare; un rând care nu încape singur pe o pagină = eroare.
// ════════════════════════════════════════════════════════════════
import { TIPURI_GENERARE } from './ctcGenerareSudura.js'

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const LINIE = '____________________'
const val = (v) => (v === null || v === undefined || String(v).trim() === '' ? '' : esc(v))
const campAntet = (eticheta, v) => `<div><b>${esc(eticheta)}:</b> ${v ? esc(v) : LINIE}</div>`

export const FORMAT = {
  tabel_sudura: { orientare: 'landscape', latime: 1123, inaltime: 794, mm: [297, 210] },
  buletin_vt: { orientare: 'portrait', latime: 794, inaltime: 1123, mm: [210, 297] },
}

// coloanele tabelului: [eticheta, lățime %, funcția valorii]; suma lățimilor = 100 (test)
export const COLOANE_PDF = {
  tabel_sudura: [
    ['Nr. crt.', 3.5, (r, i) => String(i + 1)],
    ['Indicativ sudură', 8.5, r => val(r.indicativ)],
    ['Serii țevi', 13, r => val(r.serii)],
    ['Diametru / grosime', 8, r => val(r.dimensiune)],
    ['Data execuției', 7, r => val(r.data)],
    ['Sudor', 11, r => val(r.sudori)],
    ['Poanson', 7, r => val(r.poanson)],
    ['Procedura WPS', 8, r => val(r.wps)],
    ['Examinare vizuală (VT)', 8, r => (r.vt ? esc(`${r.vt.buletin ? r.vt.buletin + ': ' : ''}${r.vt.rezultat}`) : '')],
    ['Examinări nedistructive (NDT) / buletin', 15, r => val(r.ndt)],
    ['Remedieri', 6, r => val(r.remedieri)],
    ['Observații', 5, () => ''],
  ],
  buletin_vt: [
    ['Nr. crt.', 6, (r, i) => String(i + 1)],
    ['Indicativ sudură', 18, r => val(r.indicativ)],
    ['Data execuției', 14, r => val(r.data)],
    ['Defecte constatate', 26, () => ''],
    ['Rezultat', 14, r => (r.vt ? esc(r.vt.rezultat) : '')],
    ['Observații', 22, r => (r.vt?.buletin ? esc(`buletin VT ${r.vt.buletin}`) : '')],
  ],
}

const stilCel = 'border:1px solid #777;padding:2px 4px;vertical-align:top;overflow-wrap:anywhere;word-break:break-word'
function tabelHtml(tip, randuri, start) {
  const col = COLOANE_PDF[tip]
  const fs = tip === 'tabel_sudura' ? 8.5 : 10
  return `<table style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:${fs}px;line-height:1.25">
    <colgroup>${col.map(c => `<col style="width:${c[1]}%">`).join('')}</colgroup>
    <thead><tr style="background:#eee">${col.map(c => `<th style="${stilCel};font-weight:700;text-align:center;vertical-align:middle">${esc(c[0])}</th>`).join('')}</tr></thead>
    <tbody>${randuri.map((r, k) => `<tr data-rand="1">${col.map((c, j) => `<td style="${stilCel}${j === 0 ? ';text-align:center' : ''}">${c[2](r, start + k)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table>`
}

function antetHtml(tip, antet, situatie, prima) {
  const t = TIPURI_GENERARE[tip].titlu
  if (!prima) return `<div style="font-size:10px;color:#444;margin-bottom:6px">${esc(t)} — ${antet.obiectiv ? esc(antet.obiectiv) + ' — ' : ''}tronson ${esc(antet.tronson || '')} (continuare)</div>`
  const nrDoc = tip === 'buletin_vt' ? `<div style="text-align:center;font-size:12px;margin-bottom:10px">Nr. ${LINIE} din ${LINIE}</div>` : ''
  const rubriciVt = tip === 'buletin_vt' ? `
      <div><b>Metoda:</b> examinare vizuală (VT)</div>
      <div><b>Standard / criterii de acceptare:</b> ${LINIE}${LINIE}</div>
      <div><b>Mijloace de examinare:</b> ${LINIE}${LINIE}</div>` : ''
  return `
    <div style="font-size:11px;font-weight:700">S.C. GAZPET INSTAL S.R.L. — Ploiești</div>
    <div style="text-align:center;font-size:16px;font-weight:800;margin:10px 0 ${tip === 'buletin_vt' ? 4 : 8}px">${esc(t.toUpperCase())}</div>
    ${nrDoc}
    <div style="font-size:11px;line-height:16px;margin-bottom:8px">
      ${campAntet('Beneficiar', antet.beneficiar)}${campAntet('Obiectiv', antet.obiectiv)}${campAntet('Contract', antet.contract)}
      ${antet.amplasament ? campAntet('Amplasament', antet.amplasament) : ''}${campAntet('Tronson', antet.tronson)}${rubriciVt}
      <div><b>Situația sudurilor la data:</b> ${esc(situatie)}</div>
    </div>`
}

function semnaturaHtml(rol) {
  return `<div style="flex:1;min-width:0"><div style="font-weight:700;margin-bottom:6px">${esc(rol)}</div>
    <div>Nume: ${LINIE}</div><div style="margin-top:8px">Semnătura: ${LINIE}</div><div style="margin-top:8px">Data: ${LINIE}</div></div>`
}
export const ROLURI_SEMNATURA = {
  tabel_sudura: ['Întocmit (CTC)', 'Verificat (RTE)', 'Diriginte de șantier / Reprezentant beneficiar'],
  buletin_vt: ['Examinator VT', 'Responsabil CTC', 'Diriginte de șantier / Reprezentant beneficiar'],
}
function subsolHtml(tip) {
  const concluzie = tip === 'buletin_vt' ? `<div style="margin-bottom:12px"><b>Concluzie:</b> ${LINIE}${LINIE}${LINIE}</div>` : ''
  return `<div data-subsol="1" style="margin-top:14px;font-size:11px">${concluzie}
    <div style="display:flex;gap:24px">${ROLURI_SEMNATURA[tip].map(semnaturaHtml).join('')}</div></div>`
}

// O pagină completă (HTML). `pagina` = { start, end, subsol }, index / total pentru numerotare.
export function paginaHtml({ tip, antet, randuri, situatie, pagina, index, total }) {
  const fmt = FORMAT[tip]
  const numerotare = total ? `<div style="position:absolute;top:8px;right:24px;font-size:9px;color:#555">${esc(TIPURI_GENERARE[tip].titlu)} — tronson ${esc(antet.tronson || '')} — pagina ${index + 1}/${total}</div>` : ''
  return `<div data-pagina="1" style="width:${fmt.latime}px;height:${fmt.inaltime}px;padding:26px 24px 18px;box-sizing:border-box;background:#fff;color:#000;font-family:Arial,Helvetica,sans-serif;position:relative;overflow:hidden">
    ${numerotare}${antetHtml(tip, antet, situatie, index === 0)}
    ${tabelHtml(tip, randuri.slice(pagina.start, pagina.end), pagina.start)}
    ${pagina.subsol ? subsolHtml(tip) : ''}
  </div>`
}

// Paginarea greedy: încape(pagina, prima) → boolean. Rândurile umplu paginile în ordine; subsolul (semnăturile) pe ultima pagină sau pe una nouă.
// Un rând care nu încape singur pe o pagină = eroare explicită (nu se taie, L12).
export function imparteInPagini(n, incape) {
  const pagini = []
  let i = 0
  while (i < n) {
    const prima = pagini.length === 0
    if (!incape({ start: i, end: i + 1, subsol: false }, prima)) throw new Error(`Rândul ${i + 1} nu încape pe o pagină: documentul nu se poate genera fără să-l taie.`)
    let j = i + 1
    while (j < n && incape({ start: i, end: j + 1, subsol: false }, prima)) j++
    pagini.push({ start: i, end: j, subsol: false })
    i = j
  }
  const u = pagini[pagini.length - 1]
  if (u && incape({ ...u, subsol: true }, pagini.length === 1)) u.subsol = true
  else {
    if (!incape({ start: n, end: n, subsol: true }, pagini.length === 0)) throw new Error('Antetul și rubricile de semnătură nu încap pe o pagină.')
    pagini.push({ start: n, end: n, subsol: true })
  }
  return pagini
}

// Măsurătoarea reală în browser: pagina randată în afara ecranului; „încape” = conținutul nu depășește înălțimea paginii.
function masuratorDom(host, { tip, antet, randuri, situatie }) {
  return (pagina, prima) => {
    host.innerHTML = paginaHtml({ tip, antet, randuri, situatie, pagina, index: prima ? 0 : 1, total: 0 })
    const el = host.firstElementChild
    const continut = [...el.children].reduce((h, c) => Math.max(h, c.offsetTop + c.offsetHeight), 0)
    return continut + 18 <= FORMAT[tip].inaltime
  }
}

/**
 * → { blob, pagini } (A4; vedere pentru tabel, portret pentru buletin). `randuri` = construiesteRanduri(...).randuri.
 */
export async function genereazaPdfSudura({ tip, antet, randuri, situatie }) {
  if (!FORMAT[tip]) throw new Error('Tip de document necunoscut: ' + tip)
  const [{ default: jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')])
  const fmt = FORMAT[tip]
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-20000px;top:0'
  document.body.appendChild(host)
  try {
    const masura = document.createElement('div')
    host.appendChild(masura)
    const pagini = imparteInPagini(randuri.length, masuratorDom(masura, { tip, antet, randuri, situatie }))
    host.removeChild(masura)
    host.innerHTML = pagini.map((pagina, index) => paginaHtml({ tip, antet, randuri, situatie, pagina, index, total: pagini.length })).join('')
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: fmt.orientare })
    for (let i = 0; i < host.children.length; i++) {
      const canvas = await html2canvas(host.children[i], { scale: 2, backgroundColor: '#fff' })
      if (i > 0) pdf.addPage('a4', fmt.orientare)
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, fmt.mm[0], fmt.mm[1])
    }
    return { blob: pdf.output('blob'), pagini: pagini.length }
  } finally { document.body.removeChild(host) }
}
