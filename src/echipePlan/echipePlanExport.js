// echipePlanExport.js — EXPORTUL planului de echipe (Excel / PDF), logică fără React și fără client Supabase.
// Pornit din modulul unui coleg (livrare_echipe/echipePlanExport.js): Excelul e baza lui, revizuită; PDF-ul e refăcut pe mecanismul din CTC
// (ctcGenerareIzolatiePdf.randeazaPagini: pagini HTML A4 → html2canvas → jsPDF), pentru că fontul standard jsPDF strică diacriticele.
// Paginarea e controlată aici: înălțimile se măsoară în pagină, rândurile se împart pe pagini fără să fie rupte, capul de tabel se repetă.
//
// Ce intră în fișier = LISTĂ ALBĂ: proiect, perioadă, echipă, sarcină, oamenii cu meseria, utilajele, mașinile, echipa pe zile, data generării.
// NU intră: concedii / motive de absență, date medicale, CNP, telefon, salariu, avertismente (rămân pe ecran). Orice alt câmp primit e ignorat.
// Echipele nebifate poartă „CIORNA - echipa incompleta”; în modul simulare, „SIMULARE” e pe fiecare pagină / foaie.
// Textul din bază rămâne TEXT în Excel (celule de tip șir, format „@”): „=…”, „+…”, „-…”, „@…” nu devin formule.
import { esc, randeazaPagini } from '../ctc/ctcGenerareIzolatiePdf.js'
import { sarcinaZi } from './echipePlanLogica.js'

const text = v => (v == null ? '' : String(v))
// caracterele de control (în afară de tab / rând nou) nu au ce căuta în fișier (XML-ul Excel le refuză)
const curat = v => text(v).replace(/[\p{Cc}]/gu, c => (c === '\t' || c === '\n' ? ' ' : '')).replace(/[ ]{2,}/g, ' ').trim()
const ZILE_SCURT = ['Lu', 'Ma', 'Mi', 'Jo', 'Vi', 'Sâ', 'Du']
const ZILE_LUNG = ['luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă', 'duminică']
const RE_ZI = /^\d{4}-\d{2}-\d{2}$/
const fmtZi = z => (RE_ZI.test(z) ? `${z.slice(8, 10)}.${z.slice(5, 7)}.${z.slice(0, 4)}` : text(z))
export const TEXT_CIORNA = 'CIORNA - echipa incompleta'
export const TEXT_SIMULARE = 'SIMULARE - nu este un plan aprobat'
export const IN_ECHIPA = '✓'
export const LEGENDA = '✓ = în echipă · numele altei echipe = mutat acolo în ziua aceea · – = nealocat'
// aceleași etichete ca exportul personalului din Execuție (TabSantiere); o meserie necunoscută se arată cu spații în loc de „_”
const MESERII = { deservent_utilaje: 'Deservent utilaje', sudor: 'Sudor', lacatus_mecanic: 'Lăcătuș mecanic', muncitor_izolator: 'Muncitor/Izolator', tesa_paza: 'TESA/Pază', sofer: 'Șofer', alt: 'Alt' }
const SARCINI = { tronson: 'Tronson', activitate: 'Activitate' }
export const etichetaMeserie = r => {
  const m = curat(r?.meserie)
  if (m) return MESERII[m] || m.replace(/_/g, ' ')
  return curat(r?.functie)
}
// data generării, la ora României (nu offsetul calculatorului): „30.12.2026, 14:05”
const FMT_GEN = new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
export const fmtGenerat = (acum = new Date()) => FMT_GEN.format(acum)

// ── Din planul filei (echipePlanLogica) în intrarea neutră a exportului ─────────────────────────────────────────────────────────
// Doar câmpurile din lista albă. zile[i] = true (în echipă) | numele altei echipe | null (Nealocați) — „diferențele pe zile”.
// sarcinaZile[i] = sarcina EFECTIVĂ a echipei în ziua i (sarcinaZi: cea fixată pe o zi trecută sau a săptămânii); `sarcina` = a săptămânii.
const textSarcina = s => (s ? (SARCINI[s.tip] ? `${SARCINI[s.tip]}: ${s.valoare}` : s.valoare) : '')
export function intrareDinPlan(plan, { proiect = '', generatLa = '', simulare = false } = {}) {
  const numeE = new Map(plan.echipe.map(e => [e.id, e.nume]))
  return {
    proiect, generatLa, simulare: simulare === true, perioada: { de: plan.zile[0], pana: plan.zile[6] }, zileData: [...plan.zile],
    echipe: plan.echipe.map(e => {
      const membri = plan.ordine.filter(c => plan.alocare[c].includes(e.id)).map(c => plan.resurse[c])
      const zile = r => plan.alocare[r.cheie].map(x => (x === e.id ? true : x === null ? null : numeE.get(x) || null))
      return {
        nume: e.nume, completa: e.completa === true,
        sarcina: textSarcina(e.sarcina), sarcinaZile: plan.zile.map((_, i) => textSarcina(sarcinaZi(plan, e.id, i))),
        oameni: membri.filter(r => r.tip === 'om').map(r => ({ nume: r.eticheta, meserie: etichetaMeserie(r), zile: zile(r) })),
        utilaje: membri.filter(r => r.tip === 'utilaj').map(r => ({ nume: r.eticheta, cod: r.detaliu, zile: zile(r) })),
        masini: membri.filter(r => r.tip === 'masina').map(r => ({ nume: r.eticheta, cod: r.detaliu, zile: zile(r) })),
      }
    }),
  }
}

// ── Datele fișierului (pur) ─────────────────────────────────────────────────────────────────────────────────────────────────────
// echipeAlese = indici în intrare.echipe (null = toate); zi = 0–6 (null = săptămâna). În ziua aleasă intră doar cine e în echipă în ziua aceea;
// pe săptămână, cine e în echipă cel puțin o zi, cu echipa lui în fiecare zi.
export function pregatesteExport(intrare, { echipeAlese = null, zi = null } = {}) {
  if (zi != null && (!Number.isInteger(zi) || zi < 0 || zi > 6)) throw new RangeError('Zi invalidă: se așteaptă un index între 0 și 6')
  const toate = Array.isArray(intrare?.echipe) ? intrare.echipe : []
  if (echipeAlese != null) {
    if (!Array.isArray(echipeAlese)) throw new TypeError('echipeAlese trebuie să fie o listă de indici')
    if (echipeAlese.some(i => !Number.isInteger(i) || i < 0 || i >= toate.length) || new Set(echipeAlese).size !== echipeAlese.length) throw new RangeError('echipeAlese: indici invalizi sau dublați')
  }
  const zileData = Array.isArray(intrare.zileData) && intrare.zileData.length === 7 ? intrare.zileData.map(text) : null
  const indici = zi == null ? [0, 1, 2, 3, 4, 5, 6] : [zi]
  const inEchipa = v => v === true
  // în altă echipă = doar numele ei (o săgeată se desena greșit la ruperea rândului în PDF); legenda din antet o explică
  const celula = v => (v === true ? IN_ECHIPA : typeof v === 'string' && curat(v) ? curat(v) : '–')
  const de = text(intrare.perioada?.de), pana = text(intrare.perioada?.pana)
  return {
    proiect: curat(intrare.proiect), generatLa: curat(intrare.generatLa), simulare: intrare.simulare === true, mod: zi == null ? 'saptamana' : 'zi',
    perioada: zi == null ? { de, pana } : { de: zileData ? zileData[zi] : de, pana: zileData ? zileData[zi] : de },
    perioadaText: zi == null ? `${fmtZi(de)} – ${fmtZi(pana)}` : `${ZILE_LUNG[zi]} ${zileData ? fmtZi(zileData[zi]) : ''}`.trim(),
    // coloanele zilelor: doar pe săptămână (pe o zi, tot ce e în fișier e în echipă în ziua aceea)
    zile: zi == null ? indici.map(i => (zileData ? `${ZILE_SCURT[i]} ${zileData[i].slice(8, 10)}.${zileData[i].slice(5, 7)}` : ZILE_SCURT[i])) : [],
    echipe: toate.flatMap((e, index) => {
      if (echipeAlese != null && !echipeAlese.includes(index)) return []
      const randuri = [], nr = { oameni: 0, utilaje: 0, masini: 0 }
      for (const [categorie, lista, cheieNr, detaliu] of [['Om', e.oameni, 'oameni', 'meserie'], ['Utilaj', e.utilaje, 'utilaje', 'cod'], ['Mașină', e.masini, 'masini', 'cod']]) {
        for (const item of Array.isArray(lista) ? lista : []) {
          const z = Array.isArray(item?.zile) ? item.zile : []
          if (!indici.some(i => inEchipa(z[i]))) continue
          nr[cheieNr]++
          randuri.push({ categorie, nume: curat(item.nume), detaliu: curat(item[detaliu]), zile: zi == null ? indici.map(i => celula(z[i])) : [] })
        }
      }
      return [{ nume: curat(e.nume), sarcina: sarcinaExport(e, zi), completa: e.completa === true, randuri, nr }]
    }),
  }
}
// Sarcina din fișier: pe o zi = sarcina efectivă a zilei; pe săptămână = una singură dacă e aceeași în toate zilele, altfel pe intervale de zile
// („Lu–Ma: Tronson: T3 · Mi–Du: Tronson: T4”; „—” = fără sarcină). Fără `sarcinaZile` (intrare veche) = sarcina săptămânii.
function sarcinaExport(e, zi) {
  const sz = Array.isArray(e.sarcinaZile) && e.sarcinaZile.length === 7 ? e.sarcinaZile.map(curat) : null
  if (!sz) return curat(e.sarcina)
  if (zi != null) return sz[zi]
  if (sz.every(s => s === sz[0])) return sz[0]
  const parti = []
  for (let a = 0; a < 7;) {
    let b = a
    while (b + 1 < 7 && sz[b + 1] === sz[a]) b++
    parti.push(`${ZILE_SCURT[a]}${b > a ? '–' + ZILE_SCURT[b] : ''}: ${sz[a] || '—'}`)
    a = b + 1
  }
  return parti.join(' · ')
}
export const componenta = nr => `${nr.oameni} ${nr.oameni === 1 ? 'om' : 'oameni'} · ${nr.utilaje} ${nr.utilaje === 1 ? 'utilaj' : 'utilaje'} · ${nr.masini} ${nr.masini === 1 ? 'mașină' : 'mașini'}`

// ── Numele fișierului: fără diacritice, spații sau semne interzise; spune dacă e simulare / ciornă ────────────────────────────
const slug = s => text(s).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
export function numeFisier(date, ext) {
  const e = text(ext).replace(/^\./, '').toLowerCase()
  if (!['xlsx', 'pdf'].includes(e)) throw new RangeError('Extensie invalidă')
  const per = date.perioada?.de === date.perioada?.pana ? slug(date.perioada?.de) : `${slug(date.perioada?.de)}_${slug(date.perioada?.pana)}`
  const parti = [date.simulare ? 'SIMULARE' : null, 'Echipe', slug(date.proiect) || 'proiect', per || null, date.echipe?.some(x => !x.completa) ? 'CIORNA' : null]
  return parti.filter(Boolean).join('_') + '.' + e
}

// ── Excel (xlsx-js-style, încărcat la cerere) ──────────────────────────────────────────────────────────────────────────────────
// Numele foilor: cel mult 31 de caractere, fără : \ / ? * [ ], fără apostrof la capete, unice fără deosebire de litere; „History” e rezervat în Excel.
export function numeFoi(nume) {
  const folosite = new Set()
  return nume.map((n, i) => {
    let baza = text(n).replace(/[\\/?*[\]:]/g, ' ').replace(/[\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '').trim()
    if (!baza) baza = `Echipa ${i + 1}`
    baza = [...baza].slice(0, 31).join('').replace(/'+$/g, '').trim() || `Echipa ${i + 1}`
    let cand = baza, k = 2
    while (folosite.has(cand.toLocaleLowerCase('ro-RO')) || cand.toLowerCase() === 'history') {
      const sufix = ` (${k++})`
      cand = [...baza].slice(0, 31 - sufix.length).join('').replace(/'+$/g, '').trimEnd() + sufix
    }
    folosite.add(cand.toLocaleLowerCase('ro-RO'))
    return cand
  })
}
const ST = {
  banda: { font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 12 }, fill: { fgColor: { rgb: 'C0392B' } }, alignment: { vertical: 'center' } },
  ciorna: { font: { bold: true, color: { rgb: '7A4B00' }, sz: 12 }, fill: { fgColor: { rgb: 'FFE08A' } }, alignment: { vertical: 'center' } },
  eticheta: { font: { bold: true }, alignment: { vertical: 'top' } },
  valoare: { alignment: { wrapText: true, vertical: 'top' } },
  cap: { font: { bold: true }, fill: { fgColor: { rgb: 'DDE6F0' } }, alignment: { wrapText: true, vertical: 'center' },
    border: { bottom: { style: 'thin', color: { rgb: '666666' } } } },
  celula: { alignment: { wrapText: true, vertical: 'top' }, border: { bottom: { style: 'hair', color: { rgb: 'BBBBBB' } } } },
  zi: { alignment: { wrapText: true, vertical: 'top', horizontal: 'center' }, border: { bottom: { style: 'hair', color: { rgb: 'BBBBBB' } } } },
}
export async function construiesteExcel(date) {
  const mod = await import('xlsx-js-style')
  const XLSX = mod.default || mod
  const wb = XLSX.utils.book_new()
  const echipe = date.echipe.length ? date.echipe : [{ nume: 'Plan gol', sarcina: '', completa: true, randuri: [], nr: { oameni: 0, utilaje: 0, masini: 0 } }]
  const nume = numeFoi(echipe.map(e => e.nume))
  const nCol = 3 + date.zile.length
  const titluri = []
  echipe.forEach((e, k) => {
    const ws = {}, merges = [], inalt = []
    let r = 0
    // FIECARE celulă e de tip șir (t: 's', format „@”): niciun text din bază nu devine formulă sau număr
    const pune = (c, v, s) => { ws[XLSX.utils.encode_cell({ r, c })] = { t: 's', v: text(v), z: '@', s } }
    const banda = (t, s) => { pune(0, t, s); for (let c = 1; c < nCol; c++) pune(c, '', s); merges.push({ s: { r, c: 0 }, e: { r, c: nCol - 1 } }); inalt[r] = { hpt: 20 }; r++ }
    if (date.simulare) banda(TEXT_SIMULARE, ST.banda)
    if (!e.completa) banda(TEXT_CIORNA, ST.ciorna)
    for (const [et, v] of [['Proiect', date.proiect], ['Perioada', date.perioadaText], ['Echipa', e.nume], ['Sarcina', e.sarcina], ['Componența', componenta(e.nr)], ['Generat la', date.generatLa],
      ...(date.zile.length ? [['Pe zile', LEGENDA]] : [])]) {
      pune(0, et, ST.eticheta); pune(1, v, ST.valoare)
      if (nCol > 2) merges.push({ s: { r, c: 1 }, e: { r, c: nCol - 1 } })
      r++
    }
    r++
    ;['Categorie', 'Nume', 'Meserie / tip', ...date.zile].forEach((t, c) => pune(c, t, ST.cap)); inalt[r] = { hpt: 18 }
    const capRand = r
    r++
    if (!e.randuri.length) { pune(0, 'Nimeni în echipă în perioada aleasă', ST.valoare); merges.push({ s: { r, c: 0 }, e: { r, c: nCol - 1 } }); r++ }
    for (const x of e.randuri) {
      pune(0, x.categorie, ST.celula); pune(1, x.nume, ST.celula); pune(2, x.detaliu, ST.celula)
      x.zile.forEach((v, j) => pune(3 + j, v, ST.zi))
      // înălțimea rândului după textul cel mai lung (textul lung se împarte pe rânduri, nu se taie)
      const linii = Math.max(1, Math.ceil(x.nume.length / 34), Math.ceil(x.detaliu.length / 24), ...x.zile.map(v => Math.ceil(v.length / 11)))
      inalt[r] = { hpt: Math.min(409, 15 * linii + 3) }
      r++
    }
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, r - 1), c: nCol - 1 } })
    ws['!merges'] = merges
    ws['!cols'] = [{ wch: 11 }, { wch: 36 }, { wch: 26 }, ...date.zile.map(() => ({ wch: 13 }))]
    ws['!rows'] = inalt
    XLSX.utils.book_append_sheet(wb, ws, nume[k])
    // la tipărire, capul de tabel se repetă pe fiecare pagină (rândurile de titlu ale foii)
    titluri.push({ Name: '_xlnm.Print_Titles', Sheet: k, Ref: `'${nume[k].replace(/'/g, "''")}'!$${capRand + 1}:$${capRand + 1}` })
  })
  wb.Workbook = { ...(wb.Workbook || {}), Names: titluri }
  return new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }))
}

// ── PDF: pagini HTML A4 cu paginare controlată, randate cu mecanismul din CTC ───────────────────────────────────────────────────
export const PAGINA = Object.freeze({ latime: 794, inaltime: 1123, margine: 30, subsol: 44 })
export const INALTIME_UTILA = PAGINA.inaltime - PAGINA.margine - PAGINA.subsol   // conținutul de deasupra subsolului
const FONT = "Arial,'Segoe UI',Roboto,'Helvetica Neue',sans-serif"
const latimiColoane = date => (date.zile.length ? [9, 24, 17, ...date.zile.map(() => 50 / date.zile.length)] : [14, 48, 38])
const colgroup = date => `<colgroup>${latimiColoane(date).map(w => `<col style="width:${w}%">`).join('')}</colgroup>`
// Paginile se randează în documentul ERP, deci le atinge stilul GLOBAL din App.jsx (th: gri, MAJUSCULE, spațiere, 11px; td: 13px, padding):
// fiecare celulă își fixează inline fiecare proprietate pusă de regula globală (ca în CTC #1558 / uscareRaport.js).
const NEUTRU = 'color:#000;text-transform:none;letter-spacing:normal'
const CEL = `border:1px solid #888;padding:3px 4px;vertical-align:top;overflow-wrap:anywhere;word-break:break-word;font-size:11px;${NEUTRU}`
const TABEL = `width:100%;border-collapse:collapse;table-layout:fixed;font-size:11px;line-height:14px`
const bandaHtml = (t, fond, cul) => `<div style="background:${fond};color:${cul};font-weight:700;font-size:13px;padding:5px 8px;margin-bottom:6px;border-radius:3px">${esc(t)}</div>`
// antetul unei echipe: complet pe prima ei pagină, scurt pe paginile de continuare; SIMULARE și CIORNA pe FIECARE pagină a echipei
export function antetHtml(date, e, continuare) {
  const benzi = (date.simulare ? bandaHtml(TEXT_SIMULARE, '#C0392B', '#fff') : '') + (!e.completa ? bandaHtml(TEXT_CIORNA, '#FFE08A', '#7A4B00') : '')
  if (continuare) {
    return `<div data-antet="cont" style="padding-bottom:8px">${benzi}<div style="font-size:12px;font-weight:700">${esc(e.nume)} (continuare)</div>`
      + `<div style="font-size:10.5px;color:#333">${esc(date.proiect)} · ${esc(date.perioadaText)}</div></div>`
  }
  const linie = (et, v) => `<tr><td style="width:22%;font-weight:700;padding:1px 6px 1px 0;vertical-align:top;font-size:12px;border:none;${NEUTRU}">${esc(et)}</td>`
    + `<td style="padding:1px 0;vertical-align:top;overflow-wrap:anywhere;font-size:12px;border:none;${NEUTRU}">${esc(v)}</td></tr>`
  return `<div data-antet="prima" style="padding-bottom:8px">${benzi}`
    + `<div style="font-size:16px;font-weight:700;margin-bottom:4px">Planul echipelor</div>`
    + `<table style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:12px;line-height:16px">`
    + linie('Proiect', date.proiect) + linie('Perioada', date.perioadaText) + linie('Echipa', e.nume) + linie('Sarcina', e.sarcina || '—') + linie('Componența', componenta(e.nr))
    + (date.zile.length ? linie('Pe zile', LEGENDA) : '')
    + `</table></div>`
}
export const capHtml = date => `<thead><tr>${['Categorie', 'Nume', 'Meserie / tip', ...date.zile].map(t => `<th style="${CEL};background:#DDE6F0;text-align:left;font-weight:700;line-height:14px">${esc(t)}</th>`).join('')}</tr></thead>`
export const randHtml = (date, r) => r
  ? `<tr data-rand="1">${[r.categorie, r.nume, r.detaliu].map(v => `<td style="${CEL}">${esc(v)}</td>`).join('')}${r.zile.map(v => `<td style="${CEL};text-align:center">${esc(v)}</td>`).join('')}</tr>`
  : `<tr data-rand="gol"><td colspan="${3 + date.zile.length}" style="${CEL};color:#555">Nimeni în echipă în perioada aleasă</td></tr>`
// rândurile tabelului unei echipe (o echipă goală are un singur rând „Nimeni…”)
const randuriEchipa = e => (e.randuri.length ? e.randuri : [null])

// tabelul membrilor (singurul ale cărui rânduri se împart pe pagini) e marcat: măsurarea NU ia rândurile tabelului din antet (proiect, perioadă…)
const tabelMembri = date => `<table data-membri="1" style="${TABEL}">${colgroup(date)}${capHtml(date)}`

// Paginarea (PURĂ): blocuri = [{ hAntet, hAntetCont, hCap, randuri: [înălțimi] }] (px) → pagini [{ e, continuare, de, pana }] (rândurile [de, pana)).
// Fiecare echipă începe pe pagină nouă; un rând nu se rupe; capul de tabel se repetă. Un rând care nu încape nici pe o pagină goală = eroare (L12).
// Fiecare pagină are cel puțin un rând (nicio pagină goală); o înălțime care nu e număr finit ≥ 0 = eroare (măsurare stricată), nu o pagină greșită.
export function paginare(blocuri, hUtil = INALTIME_UTILA) {
  const pagini = []
  const ok = v => typeof v === 'number' && Number.isFinite(v) && v >= 0
  blocuri.forEach((b, e) => {
    if (![b.hAntet, b.hAntetCont, b.hCap].every(ok) || !Array.isArray(b.randuri) || !b.randuri.length || !b.randuri.every(ok)) throw new RangeError(`Măsurarea echipei ${e + 1} e invalidă`)
    const n = b.randuri.length
    let i = 0, continuare = false
    do {
      let h = (continuare ? b.hAntetCont : b.hAntet) + b.hCap
      const de = i
      while (i < n && h + b.randuri[i] <= hUtil) { h += b.randuri[i]; i++ }
      // primul rând al echipei care încape doar pe o pagină de continuare: refuz (o pagină doar cu antet = pagină goală, nu se face)
      if (i === de) throw new RangeError(!continuare && b.hAntetCont + b.hCap + b.randuri[i] <= hUtil
        ? `Primul rând al echipei ${e + 1} nu încape pe o pagină A4 sub antetul echipei` : `Un rând al echipei ${e + 1} nu încape pe o pagină A4`)
      pagini.push({ e, continuare, de, pana: i })
      continuare = true
    } while (i < n)
  })
  return pagini
}
export function paginaHtml(date, pag, nr, total) {
  const e = date.echipe[pag.e]
  const randuri = randuriEchipa(e).slice(pag.de, pag.pana)
  const sub = `<div data-subsol="1" style="position:absolute;left:${PAGINA.margine}px;right:${PAGINA.margine}px;bottom:14px;font-size:9.5px;color:#444;display:flex;justify-content:space-between;gap:12px">`
    + `<span>${date.simulare ? '<b>SIMULARE</b> · ' : ''}Generat la ${esc(date.generatLa)}</span><span>Pagina ${nr} / ${total}</span></div>`
  return `<div data-pagina="${nr}" style="width:${PAGINA.latime}px;height:${PAGINA.inaltime}px;padding:${PAGINA.margine}px ${PAGINA.margine}px 0;box-sizing:border-box;background:#fff;color:#000;font-family:${FONT};position:relative;overflow:hidden">`
    + antetHtml(date, e, pag.continuare)
    + `${tabelMembri(date)}<tbody>${randuri.map(r => randHtml(date, r)).join('')}</tbody></table>${sub}</div>`
}
// Măsurătorile trebuie să fie ale ACESTOR echipe: un bloc pe echipă și o înălțime pe fiecare rând al tabelului ei de membri. Altfel (ex. rânduri
// din alt tabel numărate printre membri) indicii paginilor n-ar mai corespunde rândurilor: pagini supraîncărcate sau goale → refuz, nu PDF greșit.
export function paginiHtml(date, blocuri) {
  if (!Array.isArray(blocuri) || blocuri.length !== date.echipe.length) throw new RangeError('Măsurarea nu corespunde echipelor exportate')
  blocuri.forEach((b, k) => { if (b?.randuri?.length !== randuriEchipa(date.echipe[k]).length) throw new RangeError(`Măsurarea echipei ${k + 1} nu corespunde rândurilor ei`) })
  const p = paginare(blocuri)
  return p.map((x, k) => paginaHtml(date, x, k + 1, p.length))
}

// Măsurarea în pagină (browser): aceleași stiluri ca paginile, lățimea utilă a A4; înălțimea fiecărui rând AL TABELULUI DE MEMBRI (marcat
// data-membri, doar rândurile lui directe — nu și pe cele ale tabelului din antet), a antetelor și a capului de tabel.
export function masoaraInDom(date, doc = globalThis.document) {
  const host = doc.createElement('div')
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${PAGINA.latime - 2 * PAGINA.margine}px;font-family:${FONT};color:#000;background:#fff`
  host.innerHTML = date.echipe.map(e => `<div data-m="1"><div>${antetHtml(date, e, false)}</div><div>${antetHtml(date, e, true)}</div>`
    + `${tabelMembri(date)}<tbody>${randuriEchipa(e).map(r => randHtml(date, r)).join('')}</tbody></table></div>`).join('')
  doc.body.appendChild(host)
  try {
    const h = el => el.getBoundingClientRect().height
    // +1 px pe rând (rotunjiri, bordura comună): mai bine o pagină în plus decât un rând tăiat; plasa finală e depasestePagina din randeazaPagini
    return [...host.children].map((m, k) => {
      const t = [...m.children].find(x => x.tagName === 'TABLE' && x.getAttribute('data-membri') === '1')
      const randuri = t && t.tBodies.length === 1 ? [...t.tBodies[0].rows] : []
      if (!t || randuri.length !== randuriEchipa(date.echipe[k]).length) throw new RangeError(`Măsurarea echipei ${k + 1} nu a găsit rândurile membrilor`)
      return { hAntet: h(m.children[0]) + 2, hAntetCont: h(m.children[1]) + 2, hCap: h(t.tHead) + 1, randuri: randuri.map(tr => h(tr) + 1) }
    })
  } finally { doc.body.removeChild(host) }
}

// PDF-ul: măsoară, paginează, randează (randeazaPagini din CTC: 2× requestAnimationFrame, depasestePagina = eroare, html2canvas + jsPDF A4).
export async function construiestePdf(date, { masoara = masoaraInDom, randeaza = randeazaPagini } = {}) {
  const echipe = date.echipe.length ? date : { ...date, echipe: [{ nume: 'Plan gol', sarcina: '', completa: true, randuri: [], nr: { oameni: 0, utilaje: 0, masini: 0 } }] }
  const pagini = paginiHtml(echipe, await masoara(echipe))
  let rez
  try { rez = await randeaza(pagini) } catch (e) { throw new Error('PDF-ul nu s-a putut genera: ' + (/nu încape/.test(e?.message || '') ? 'o pagină depășește A4' : e?.message || e)) }
  const blob = rez?.blob
  const octeti = blob instanceof Uint8Array ? blob : new Uint8Array(await blob.arrayBuffer())
  return { octeti, pagini: pagini.length }
}

// ── Fișierul gata de descărcat / partajat ──────────────────────────────────────────────────────────────────────────────────────
export const MIME = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf' }
export async function construiesteFisier(date, format, optiuni = {}) {
  if (format === 'xlsx') return { octeti: await construiesteExcel(date), nume: numeFisier(date, 'xlsx'), mime: MIME.xlsx, pagini: null }
  if (format === 'pdf') { const r = await construiestePdf(date, optiuni); return { octeti: r.octeti, nume: numeFisier(date, 'pdf'), mime: MIME.pdf, pagini: r.pagini } }
  throw new RangeError('Format necunoscut: ' + format)
}
