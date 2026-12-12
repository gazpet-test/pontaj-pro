// instruiriDocs.js — cele 3 documente zilnice de șantier (permis de lucru cu foc, listă echipamente, PV de instruire SSM)
// ca HTML de pagină A4 (738px util, ca în ctcExport.js: html2canvas → jsPDF). Funcții PURE, fără DOM și fără BD:
// datele vin gata pregătite din ecranul MP-ului (E3). Textul fix (cele 15 măsuri PSI, antetele, rubricile cu „…”) e preluat
// din modelele Word ale firmei, NESCHIMBAT; rubricile cu puncte rămân necompletate (nimic de completat de mână în ERP).
// Specificația: docs/executie/INSTRUIRI_ZILNICE.md.

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

export const ORDINE_DOCUMENTE = ['permis_foc', 'utilaje', 'pv_instruire']   // ordinea în PDF-ul unic
export const RANDURI_PV_PE_PAGINA = 24
export const EXECUTANTI_PERMIS_PE_PAGINA = 7
export const RANDURI_UTILAJE_PE_PAGINA = 26
export const FIRMA = 'SC GAZPET INSTAL SRL PLOIESTI'

const MESERII_FOC = new Set(['sudor', 'lacatus', 'lacatus_mecanic', 'izolator', 'muncitor_izolator'])   // folosesc arzător (decizia owner-ului 12.12.2026); potrivire EXACTĂ
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[\s-]+/g, '_')

// meseria (cheia din executie_alocari_personal sau textul funcției) lucrează cu foc? Potrivire exactă pe chei cunoscute, nu pe prefix.
export function lucreazaCuFoc(meserie) { return MESERII_FOC.has(norm(meserie)) }

// Contractul datei: șir „YYYY-MM-DD” (data civilă, validată strict) SAU Date = un INSTANT, citit în Europe/Bucharest (aceeași zi pe orice dispozitiv).
const FMT_RO = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' })
export function dataCivila(d) {
  let y, m, z
  if (d instanceof Date) {
    if (Number.isNaN(d.getTime())) throw new Error('Data invalidă')
    ;[y, m, z] = FMT_RO.format(d).split('-').map(Number)
  } else {
    const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof d === 'string' ? d : '')
    if (!t) throw new Error(`Data invalidă: ${d}`)
    ;[y, m, z] = [Number(t[1]), Number(t[2]), Number(t[3])]
    const c = new Date(Date.UTC(y, m - 1, z))
    if (c.getUTCFullYear() !== y || c.getUTCMonth() !== m - 1 || c.getUTCDate() !== z) throw new Error(`Data invalidă: ${d}`)
  }
  return { y, m, z }
}
export function formatData(d) {
  const { y, m, z } = dataCivila(d)
  return `${String(z).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y}`
}
// luni–sâmbătă se instruiește; duminica nu (sâmbăta ca vinerea)
export function esteZiLucratoare(d) {
  const { y, m, z } = dataCivila(d)
  return new Date(Date.UTC(y, m - 1, z)).getUTCDay() !== 0
}

// semnătura = DOAR data-URL de imagine (png / jpeg / webp, base64): nicio cerere externă, fără CORS; altceva = ignorat (rubrica rămâne liberă de semnat)
const RE_IMG = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
export const imagineSigura = s => (typeof s === 'string' && RE_IMG.test(s) ? s : '')

// cheia de loc: „T1”, „T1 A” (tronson + echipă); „OS” = organizare de șantier
export function etichetaLoc(tronson, echipa) { return [tronson, echipa].filter(Boolean).join(' ') }
// numărul PV cu litera echipei (ex. 85 + C → „85C”); permisul: doar numărul
export function numarText(tip, numar, echipa) {
  if (numar == null || numar === '') return ''
  return String(numar) + (tip === 'pv_instruire' ? (echipa || '') : '')
}

// lista de echipamente: pe tipuri și bucăți, în ordinea din model (apoi restul alfabetic)
const ORDINE_TIPURI = ['excavator', 'buldoexcavator', 'lansator', 'macara', 'autocamion', 'grup sudura', 'buldozer', 'autoturism', 'autospeciala',
  'generator curent', 'compresor', 'vola', 'compactor', 'tig', 'pwt', 'unimog', 'trailer', 'corturi sudura', 'tractor forestier', 'ap de sudura', 'camion']
export function grupeazaUtilaje(randuri) {
  const m = new Map()
  for (const r of randuri || []) {
    const tip = String(r.tip ?? '').trim()
    if (!tip) continue
    // un rând fără „buc” = un echipament (rândurile din registrul de active); o cantitate dată trebuie să fie întreg ≥ 1, altfel EROARE (nu se ghicește)
    const buc = r.buc == null ? 1 : r.buc
    if (!Number.isInteger(buc) || buc < 1) throw new Error(`Cantitate invalidă pentru „${tip}”: ${JSON.stringify(r.buc)}`)
    const k = tip.toLowerCase()
    m.set(k, { tip: m.get(k)?.tip || tip, buc: (m.get(k)?.buc || 0) + buc })
  }
  const poz = t => { const n = norm(t).replace(/_/g, ' '); const i = ORDINE_TIPURI.findIndex(o => n.startsWith(o)); return i < 0 ? 999 : i }
  return [...m.values()].sort((a, b) => poz(a.tip) - poz(b.tip) || a.tip.localeCompare(b.tip, 'ro'))
}

const PAGINA = 'width:738px;height:1044px;overflow:hidden;box-sizing:border-box;padding:6px 4px 0;position:relative;background:#fff;color:#000;font-family:Arial,Helvetica,sans-serif'
const LINIE_GOALA = '____________________'   // rubrica fără persoană rămâne cu linie (nimic de completat în ERP: se scrie de mână)
const subsol = cod => `<div style="position:absolute;left:0;right:8px;bottom:6px;text-align:right;font-size:10px;color:#222">${esc(cod || '')}</div>`

// ── PERMIS DE LUCRU CU FOC ────────────────────────────────────────────────────────────────────────────────────
// ctx: { cod, data, loc (ex. „T1”), eliberatLa, ajutatDe, emitent, sefSector, supraveghetor, controlMasuri, isu, executanti:[{nume}], numarText, oraInceput, oraSfarsit }
// Textele măsurilor: ca în modelul „Permis de lucru cu foc” (fără diacritice, cu rubricile cu puncte necompletate).
export function masuriPermis(c) {
  return [
    'Indepartarea sau protejarea materialelor combustibile din zona de executie a lucrarilor si din apropierea acesteia, pe o raza de 10 metri, astfel  …………………-……………………………………………….',
    'Golirea, izolarea, spalarea, aerisirea conductelor, utilajelor sau instalatiilor, prin ……-…….',
    'Ventilarea spatiilor in care se executa lucrarile se realizeaza astfel ………………………………………….',
    'Verificarea zonei de lucru si a vecinatatilor acesteia, inlaturarea surselor de aprindere si a conditiilor care favorizeaza producerea incendiilor si a exploziilor, protejarea antifoc a materialelor din zona.',
    'Inceperea lucrarilor cu foc s-a facut in baza  buletinului de analiza nr………. din …………………….. eliberat de …………………………-…………………………….. ( acolo unde este cazul )',
    'Respectarea normelor de aparare impotriva incendiilor, specifice tehnologiei  de lucru ……………Conform Cerintelor Legale.',
    'In zona de lucru se asigura urmatoarele mijloace de stingere a incendiilor : ……………………………<br>…………Stingatoare P6-6bc..-',
    'Lucrarile cu foc deschis nu se executa daca sunt conditii de vant ……………………-………………………',
    `Pe timpul lucrarilor se asigura supravegherea acestora de catre dl. ${esc(c.supraveghetor || '')}.`,
    'Seful serviciului public voluntar / privat pentru situatii de urgenta este anuntat despre inceperea, intreruperea si incheierea  lucrarii ……………………………………………………………',
    `Controlul masurilor de aparare impotriva incendiilor se asigura de catre dl ${esc(c.controlMasuri || '')}.`,
    `Suprevegherea lucrarilor cu foc se asigura de catre dl. ${esc(c.supraveghetor || '')}.`,
    `Incendiul sau orice alt eveniment se anunta la ${esc(c.isu || '')}.<br>……………………………………………………………. prin  APEL 112.`,
    'Alte masuri specifice de aparare contra incendiului …………………………………………………………..',
    'Personalul de executie, control si supraveghere a fost instruit asupra masurilor de aparare impotriva incendiului …………………………………………………………………………………..',
  ]
}
// măsurile 1,2,3,5,6,7,8,10,14,15 au text fix cu puncte (HTML-ul lor e deja sigur: literale din cod); 9, 11–13 poartă nume (escapate mai sus)
export function paginiPermis(c) {
  const ex = (c.executanti || [])
  const grupuri = []
  for (let i = 0; i < Math.max(ex.length, 1); i += EXECUTANTI_PERMIS_PE_PAGINA) grupuri.push(ex.slice(i, i + EXECUTANTI_PERMIS_PE_PAGINA))
  return grupuri.map((g, gi) => {
    const rows = Array.from({ length: EXECUTANTI_PERMIS_PE_PAGINA }, (_, i) => {
      const e = g[i]
      return `<tr><td style="padding:3px 0">${i === 0 ? 'Executantii lucrarilor cu foc :' : ''}</td><td style="padding:3px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${gi * EXECUTANTI_PERMIS_PE_PAGINA + i + 1}. ${esc(e?.nume || '')}</td><td style="width:30%;border-bottom:1px solid #444">${imagineSigura(e?.semnatura) ? `<img src="${esc(imagineSigura(e.semnatura))}" style="height:22px"/>` : ''}</td></tr>`
    }).join('')
    const prima = gi === 0
    return `<div data-doc="permis_foc" style="${PAGINA}">
  <div style="font-weight:bold;font-size:13px">${esc(FIRMA)}</div>
  <div style="text-align:center;font-weight:bold;font-size:17px;margin:6px 0 8px">PERMIS DE LUCRU CU FOC</div>
  <div style="font-size:12px;margin-bottom:6px">Nr. <b>${esc(c.numarText || '')}</b> din <b>${esc(formatData(c.data))}</b></div>
  <div style="font-size:12px;line-height:1.5">Se elibereaza prezentul permis de lucru cu foc domnului: <b>${esc(c.eliberatLa || '') || LINIE_GOALA}</b><br>
  ajutat de <b>${esc(c.ajutatDe || '') || LINIE_GOALA}</b><br>
  care urmeaza sa execute SUDURA/POLIZARE  folosind APARAT DE SUDURA/POLIZOR<br>
  la <b>${esc(c.loc || '')}</b><br>
  Lucrarile incep la data de <b>${esc(formatData(c.data))}</b> ora <b>${esc(c.oraInceput ?? 8)}</b> si se incheie la data de <b>${esc(formatData(c.data))}</b> ora <b>${esc(c.oraSfarsit ?? 17)}</b>.<br>
  Premergator, pe timpul si la terminarea lucrarilor cu foc, se vor lua urmatoarele masuri :</div>
  ${prima ? `<ol style="font-size:11px;line-height:1.35;margin:6px 0 8px;padding-left:20px">${masuriPermis(c).map(m => `<li>${m}</li>`).join('')}</ol>` : '<div style="font-size:11px;margin:4px 0">(continuare — masurile sunt pe prima pagina a permisului)</div>'}
  <table style="width:100%;border-collapse:collapse;font-size:12px;table-layout:fixed">
    <colgroup><col style="width:40%"><col style="width:30%"><col style="width:30%"></colgroup>
    <thead><tr><th style="text-align:left">Responsabili</th><th style="text-align:left">Nume si prenume</th><th style="text-align:left">Semnatura</th></tr></thead>
    <tbody>
      ${prima ? `<tr><td style="padding:3px 0">Emitent :</td><td>${esc(c.emitent || '')}</td><td style="border-bottom:1px solid #444"></td></tr>
      <tr><td style="padding:3px 0">Seful sectorului unde se executa lucrarea :</td><td>${esc(c.sefSector || '')}</td><td style="border-bottom:1px solid #444"></td></tr>` : ''}
      ${rows}
    </tbody>
  </table>
  ${subsol(c.cod)}
</div>`
  })
}

// ── LISTĂ ECHIPAMENTE ─────────────────────────────────────────────────────────────────────────────────────────
// ctx: { cod, data, titluProiect (ex. „COTG Prunișor- Jupa”), responsabil, utilaje:[{tip,buc}] }
export function paginiUtilaje(c) {
  const g = grupeazaUtilaje(c.utilaje)
  const grupuri = []
  for (let i = 0; i < Math.max(g.length, 1); i += RANDURI_UTILAJE_PE_PAGINA) grupuri.push(g.slice(i, i + RANDURI_UTILAJE_PE_PAGINA))
  return grupuri.map((chunk, gi) => {
    const rows = chunk.map((u, i) => `<tr><td style="border:1px solid #444;padding:4px;text-align:center">${gi * RANDURI_UTILAJE_PE_PAGINA + i + 1}</td><td style="border:1px solid #444;padding:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(u.tip)}</td><td style="border:1px solid #444;padding:4px;text-align:center">${u.buc}</td></tr>`).join('')
    const ultima = gi === grupuri.length - 1
    return `<div data-doc="utilaje" style="${PAGINA}">
  <div style="text-align:center;font-weight:bold;font-size:15px;margin:6px 0 10px">Listă echipamente utilizate Proiect ${esc(c.titluProiect || '')}</div>
  <div style="font-size:12px;line-height:1.6">Constructor /Executant   <b>${esc(FIRMA)}</b><br>Data <b>${esc(formatData(c.data))}</b></div>
  <table style="width:100%;border-collapse:collapse;font-size:12px;margin:10px 0;table-layout:fixed">
    <colgroup><col style="width:8%"><col style="width:72%"><col style="width:20%"></colgroup>
    <thead><tr style="background:#eee"><th style="border:1px solid #444;padding:4px"></th><th style="border:1px solid #444;padding:4px">Echipament</th><th style="border:1px solid #444;padding:4px">Buc.</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  ${ultima ? `<div style="font-size:12px;margin-top:18px">Responsabil șantier, Nume Prenume <b>${esc(c.responsabil || '')}</b><br><br>Semnătura_____________</div>` : ''}
  ${subsol(c.cod)}
</div>`
  })
}

// ── PV INSTRUIRE ZILNICĂ SSM ──────────────────────────────────────────────────────────────────────────────────
// ctx: { cod, data, titluProiect, numarText, lot, tronson, echipa, os, instructor, persoane:[{nume, functie, semnatura?}] }
const LINIE = '______________________________________________________________________________________'
export function paginiPv(c) {
  const p = c.persoane || []
  const grupuri = []
  for (let i = 0; i < Math.max(p.length, 1); i += RANDURI_PV_PE_PAGINA) grupuri.push(p.slice(i, i + RANDURI_PV_PE_PAGINA))
  const loc = etichetaLoc(c.tronson, c.echipa)
  return grupuri.map((g, gi) => {
    const rows = Array.from({ length: RANDURI_PV_PE_PAGINA }, (_, i) => {
      const x = g[i]
      return `<tr style="height:22px"><td style="border:1px solid #444;text-align:center">${gi * RANDURI_PV_PE_PAGINA + i + 1}</td><td style="border:1px solid #444;padding:0 3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x?.nume || '')}</td><td style="border:1px solid #444;padding:0 3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x?.functie || '')}</td><td style="border:1px solid #444;text-align:center">${imagineSigura(x?.semnatura) ? `<img src="${esc(imagineSigura(x.semnatura))}" style="height:18px"/>` : ''}</td><td style="border:1px solid #444;text-align:center">${x ? 'ADMIS' : ''}</td><td style="border:1px solid #444;text-align:center">${x ? esc(loc) : ''}</td></tr>`
    }).join('')
    return `<div data-doc="pv_instruire" style="${PAGINA}">
  <div style="text-align:center;font-weight:bold;font-size:13px">Proces Verbal de instruire zilnică în domeniul SSM, ${esc(c.titluProiect || '')}</div>
  <div style="text-align:center;font-size:12px;margin:4px 0">nr. <b>${esc(c.numarText || '')}</b> / <b>${esc(formatData(c.data))}</b></div>
  <div style="font-size:12px;line-height:1.5">SC <b>${esc(FIRMA.replace(/^SC /, ''))}</b><br>
  LOT <b>${esc(c.lot || '')}</b> / Tronson <b>${esc(c.tronson || '')}</b> / OS <b>${esc(c.os || '-')}</b> / DT -<br>
  Încheiat azi cu ocazia efectuării instruirii zilnice a personalului din tabelul de mai jos pentru efectuarea lucrărilor:<br>${LINIE}<br>
  Tematică:<br>
  MASURI GENERALE ${LINIE.slice(0, 60)}<br>MASURI SPECIFICE ${LINIE.slice(0, 60)}<br>MIJLOACE DE PROTECTIE SPECIFICE ${LINIE.slice(0, 40)}<br>REGULI DE ACCES IN SANTIER ${LINIE.slice(0, 50)}</div>
  <table style="width:100%;border-collapse:collapse;font-size:11px;table-layout:fixed;margin-top:8px">
    <colgroup><col style="width:6%"><col style="width:28%"><col style="width:20%"><col style="width:16%"><col style="width:15%"><col style="width:15%"></colgroup>
    <thead><tr style="background:#eee"><th style="border:1px solid #444">Nr. Crt.</th><th style="border:1px solid #444">Nume prenume</th><th style="border:1px solid #444">Functia/meseria</th><th style="border:1px solid #444">Semnătura</th><th style="border:1px solid #444">Rezultatul evaluării</th><th style="border:1px solid #444">Locația unde își desfășoară activitatea</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div style="font-size:11px;margin-top:8px;line-height:1.6">Evaluarea instruirii s-a efectuat oral.<br>Numele și prenumele persoanei care a efectuat instruirea: <b>${esc(c.instructor || '')}</b><br>Semnătura: _______________________________</div>
  ${subsol(c.cod)}
</div>`
  })
}

// Toate paginile zilei, în ordinea PDF-ului unic: permisele (pe tronson) → utilajele → PV-urile (pe tronson / echipă).
// ctx: { permise:[…ctx permis], utilaje:ctx utilaje, pv:[…ctx pv] } — permisele lipsesc unde nu sunt sudori / lăcătuși / izolatori.
export function paginiZi(ctx) {
  return [
    ...(ctx.permise || []).flatMap(paginiPermis),
    ...(ctx.utilaje ? paginiUtilaje(ctx.utilaje) : []),
    ...(ctx.pv || []).flatMap(paginiPv),
  ]
}
