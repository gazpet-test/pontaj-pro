// ════════════════════════════════════════════════════════════════
// ctcGenerareIzolatiePdf.js — PDF A4 portret pentru „PV verificare izolație”: câte un proces-verbal pe pagină (toate PV-urile tronsonului, în ordinea
// imparteInPv). Macheta după modelul CTC; FĂRĂ dată, rubricile de semnătură (șef șantier / controlor) GOALE: se semnează pe hârtie (decizia owner-ului
// 07.12.2026). Nimic din document nu spune cum a fost produs. html2canvas + jsPDF încărcate DINAMIC; 2× requestAnimationFrame înainte de captură.
// ════════════════════════════════════════════════════════════════
import { textePv, CONFIG_IZOLATIE } from './ctcGenerareIzolatie.js'

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
export const ROLURI_SEMNATURA_IZOLATIE = ['ȘEF ȘANTIER,', 'CONTROLOR,']
const FMT = { latime: 794, inaltime: 1123, mm: [210, 297] }

const rand = (eticheta, valoare) => `<div style="margin:0 0 14px"><span>${esc(eticheta)}</span> ${valoare}</div>`
const b = (v) => `<b>${esc(v)}</b>`

// Numele tipărite sub rubrici (Andruț, 12.12.2026: doar numele, semnătura rămâne goală), în ordinea ROLURI_SEMNATURA_IZOLATIE.
// Vin DOAR din fereastră (completate de om): nicio valoare implicită în cod; gol = rubrică fără nume. Numele stă în ACELAȘI spațiu de 60px de sub rubrică
// (geometria paginii e identică cu sau fără nume); un nume lung se rupe pe rânduri, iar unul care nu încape (overflow tăiat) = eroare la generare.
export const numeSemnatari = (ctx) => [ctx?.semnatari?.sefSantier, ctx?.semnatari?.controlor].map(v => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim()))

// Rubricile de semnătură configurabile pe tipul de document: [{ cheie, eticheta }]; numele vin din ctx.semnatari[cheie] (completate în fereastră, fără valori
// implicite în cod). Fiecare rubrică are același bloc fix de 60px sub etichetă (geometria nu depinde de nume); coloanele se împart egal.
export const ROLURI_IZOLATIE = Object.freeze([{ cheie: 'sefSantier', eticheta: 'ȘEF ȘANTIER,' }, { cheie: 'controlor', eticheta: 'CONTROLOR,' }])
const curat = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim())
export function blocSemnaturi(roluri, semnatari, marginSus = 80) {
  const l = roluri || []
  const lat = l.length > 2 ? Math.floor(96 / l.length) : 40
  return `<div data-semnaturi="1" style="display:flex;justify-content:space-between;gap:8px;margin-top:${marginSus}px;font-weight:700">
      ${l.map(r => `<div style="width:${lat}%;min-width:0"><div>${esc(r.eticheta)}</div><div data-nume="1" style="height:60px;overflow:hidden;font-weight:400;overflow-wrap:anywhere;word-break:break-word">${esc(curat(semnatari?.[r.cheie]))}</div></div>`).join('')}
    </div>`
}

// O pagină = un PV. `ctx` = { tronsonNr, aparat, obiectiv, semnatari: { sefSantier, controlor } } (obiectivul = denumirea din cartea CTC; lipsă = rubrică goală).
export function paginaPvHtml(pv, ctx, cfg = CONFIG_IZOLATIE) {
  return paginaDinTexte(textePv(pv, ctx, cfg), ctx, cfg)
}
// Macheta comună (izolație / protecție mecanică): `t` = textele PV-ului (titlu, subtitlu, dimensiuni, lungime, tipIzolatie, uniformitate, aspect, aparat, serie,
// tensiuneKv, norme, concluzie); `cfg.codFormular` în antet.
export function paginaDinTexte(t, ctx, cfg) {
  return `<div data-pagina="1" style="width:${FMT.latime}px;height:${FMT.inaltime}px;padding:70px 72px 60px;box-sizing:border-box;background:#fff;color:#000;font-family:'Times New Roman',Times,serif;font-size:15px;line-height:1.35;position:relative;overflow:hidden">
    <div style="font-size:12px;border-bottom:1px solid #000;padding-bottom:6px;margin-bottom:40px">
      <div style="display:flex;justify-content:space-between;font-weight:700"><span>S.C GAZPET INSTAL SRL PLOIEȘTI</span><span>${esc(cfg.codFormular)}</span></div>
      <div style="margin-top:4px"><b>OBIECTIVUL:</b> ${ctx.obiectiv ? `„${esc(ctx.obiectiv)}”` : ''}</div>
    </div>
    <div style="text-align:center;font-size:18px;font-weight:700;margin-bottom:6px">${esc(t.titlu)}</div>
    <div style="text-align:center;font-size:16px;font-weight:700;margin-bottom:40px">${esc(t.subtitlu)}</div>
    <div style="font-weight:700;text-decoration:underline;margin-bottom:18px">Valori efective ale principalilor parametri:</div>
    ${rand('Dimensiunile țevii :', b(t.dimensiuni))}
    ${rand('Lungime traseu verificat :', b(t.lungime))}
    ${rand('Tip izolație :', b(t.tipIzolatie))}
    ${rand('Uniformitate:', b(t.uniformitate))}
    ${rand('Aspect:', b(t.aspect))}
    ${rand('Aparat utilizat :', `${b(t.aparat)} , seria : ${b(t.serie)}`)}
    ${rand('Tensiunea de încercare a continuității cu  defectoscopul cu scântei', `......${b(t.tensiuneKv)}...... (KV)`)}
    ${rand('Verificarea s-a efectuat în conformitate cu :', b(t.norme))}
    <div style="margin:26px 0 0"><span style="font-weight:700">În concluzie :</span> ${esc(t.concluzie)}</div>
    ${blocSemnaturi(cfg?.semnatari || ROLURI_IZOLATIE, ctx?.semnatari)}
  </div>`
}

// Depășirea paginii: pagina are overflow:hidden, deci tot conținutul (inclusiv un text lung care iese din propriul bloc) se vede în scrollHeight /
// scrollWidth ale paginii și ale fiecărui descendent; oricare peste dimensiunea lui vizibilă = conținut tăiat.
export function depasestePagina(el) {
  if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) return true
  for (const c of el.querySelectorAll('*')) {
    if (getComputedStyle(c).overflow === 'visible') continue
    if (c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 1) return true   // bloc tăiat pe oricare axă (ex. un nume prea lung sub rubrică)
  }
  return false
}

/** → { blob, pagini }: un PV pe pagină. `pv` = imparteInPv(...).pv. */
export async function genereazaPdfIzolatie({ pv, tronsonNr, aparat, obiectiv, semnatari, cfg = CONFIG_IZOLATIE }) {
  if (!Array.isArray(pv) || !pv.length) throw new Error('Nu e niciun PV de generat.')
  return randeazaPagini(pv.map(p => paginaPvHtml(p, { tronsonNr, aparat, obiectiv, semnatari }, cfg)))
}

/** Paginile HTML (câte un PV) → { blob, pagini }, A4 portret; o pagină care nu încape = eroare (L12). */
export async function randeazaPagini(pagini) {
  if (!Array.isArray(pagini) || !pagini.length) throw new Error('Nu e niciun PV de generat.')
  const [{ default: jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')])
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-20000px;top:0'
  host.innerHTML = pagini.join('')
  document.body.appendChild(host)
  try {
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })
    for (let i = 0; i < host.children.length; i++) {
      const el = host.children[i]
      // o pagină al cărei conținut depășește A4 s-ar tăia: eroare explicită (L12)
      if (depasestePagina(el)) throw new Error(`PV-ul ${i + 1} nu încape pe o pagină A4.`)
      const canvas = await html2canvas(el, { scale: 2, backgroundColor: '#fff' })
      if (i > 0) pdf.addPage('a4', 'portrait')
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, FMT.mm[0], FMT.mm[1])
    }
    return { blob: pdf.output('blob'), pagini: host.children.length }
  } finally { document.body.removeChild(host) }
}
