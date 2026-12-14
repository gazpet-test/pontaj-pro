// ════════════════════════════════════════════════════════════════
// graficMotor/excelMSProject.js — foaia Excel pentru importul în MS Project (Import Wizard), din pozițiile calculate
// de calculeazaGrafic (cerere Contracte, 14.12.2026). Completează exportul .xml (mspdi.js), care rămâne varianta exactă.
// PUR: întoarce rândurile (array-of-arrays) celor două foi; cartea .xlsx o face UI-ul (xlsx-js-style).
// Ordinea și numerotarea = cele din genereazaMSPDI: ordinea de schiță (părinte, apoi copiii lui, în ordinea din listă),
// ID = UID-ul din .xml. Antetul e în engleză (numele câmpurilor MS Project), ca maparea din Import Wizard să fie automată.
// Runda 2 (r1 Jak): data de start = cea a CALCULULUI (snapshot.data_start), calendarul versiunii cu excepțiile lui scrise
// în foaia „Instrucțiuni” (aceeași listă ca în .xml), separatorul ales în ecran, rândurile orfane pe primul nivel.
// ════════════════════════════════════════════════════════════════

import { creeazaCalendar, creeazaAxa, dinIso } from './calendar.js'
import { exceptiiCalendar, intervalExceptii } from './mspdi.js'

export const ANTET_MS_PROJECT = ['ID', 'Name', 'Duration', 'Start', 'Finish', 'Predecessors', 'Resource Names', 'Outline Level', 'WBS',
  'Milestone', 'Critical', 'Total Slack', 'Executant', 'Subcontractant']
const TIPURI = new Set(['FS', 'SS', 'FF', 'SF'])
const RE_ZI = /^\d{4}-\d{2}-\d{2}$/
const RE_MOMENT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/
const txt = (v) => String(v ?? '').trim()

// Versiunea salvată are calculul motorului? (workerul pune ieșirea brută a generatorului când motorul n-a putut calcula: fără start/final/durata)
export function areCalculMotor(activitati) {
  return Array.isArray(activitati) && activitati.length > 0 && activitati.every(p => p && typeof p === 'object'
    && txt(p.cod) !== '' && RE_ZI.test(String(p.start ?? '')) && RE_ZI.test(String(p.final ?? '')) && Number.isInteger(p.durata) && p.durata >= 0)
}

// „AAAA-LL-ZZTHH:MM[:SS]” → Date local (fără fus orar: Excel nu are fus, ora din grafic e ora de lucru)
export function dataLocala(moment) {
  const m = RE_MOMENT.exec(String(moment ?? ''))
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0))
  // 2027-02-30 ar trece în martie: o dată imposibilă = lipsă, nu altă zi
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null
}

// Numărul de serie Excel (zile de la 30.12.1899, ora = fracțiune) din componentele LOCALE ale datei — aceeași zi și oră pe orice fus.
export function serialExcel(d) {
  return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - Date.UTC(1899, 11, 30)) / 86400000
}

const zile = (n) => `${n}d`
const decalaj = (lag) => (lag === 0 ? '' : `${lag > 0 ? '+' : '-'}${Math.abs(lag)}d`)
const doua = (n) => String(n).padStart(2, '0')
const isoLocal = (d) => `${d.getFullYear()}-${doua(d.getMonth() + 1)}-${doua(d.getDate())}`
const fmtIso = (iso) => (RE_ZI.test(String(iso ?? '')) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '—')
const ziValida = (iso) => { if (!RE_ZI.test(String(iso ?? ''))) return false; try { dinIso(iso); return true } catch { return false } }

// Calendarul versiunii (grafic_versiuni.snapshot.parametri.calendar): null / lipsă = necunoscut; altă formă decât obiect = refuz (nu ghicim excepțiile)
function calendarVersiune(calendar) {
  if (calendar != null && (typeof calendar !== 'object' || Array.isArray(calendar))) throw new Error('calendarul versiunii are o formă necunoscută — nu se exportă')
  return creeazaCalendar(calendar || {})
}

// pozitii = grafic_versiuni.activitati (pozițiile motorului). Opțiuni:
//   dataStart — snapshot.data_start (data de start a CALCULULUI); lipsă / invalidă = cea mai devreme dată de început din grafic + avertisment
//   calendar  — snapshot.parametri.calendar ({} = calendarul implicit); null / lipsă = necunoscut → calendarul implicit + avertisment
//   separator — „;” sau „,” (ales în ecran, după setarea Windows a calculatorului cu MS Project)
export function foaieMSProject(pozitii, { propriu = 'Gazpet', separator = ';', dataStart = null, calendar } = {}) {
  if (!Array.isArray(pozitii)) throw new Error('pozițiile lipsesc — nu se exportă')
  if (separator !== ';' && separator !== ',') throw new Error(`separator necunoscut: ${JSON.stringify(separator)} (; sau ,)`)
  const cal = calendarVersiune(calendar)
  const avertismente = []
  const numeProprii = txt(propriu).toLowerCase()
  if (calendar == null) avertismente.push('Calendarul cu care s-a calculat versiunea nu e cunoscut — foaia presupune calendarul implicit (luni–vineri, cu sărbătorile legale); verifică datele în MS Project față de coloanele Start / Finish.')
  if (cal.faraSarbatori) avertismente.push('Versiunea e calculată FĂRĂ sărbătorile legale (setare doar pentru diagnoză) — graficul nu e de depus, iar excepțiile de calendar de mai sus nu conțin sărbătorile.')

  // ordinea de schiță, ca în mspdi.js; nivelul (Outline Level) = adâncimea în structura exportată, nu valoarea salvată
  const coduri = new Set(pozitii.map(p => p.cod))
  const copii = new Map()
  for (const p of pozitii) { const k = p.parinte || ''; if (!copii.has(k)) copii.set(k, []); copii.get(k).push(p) }
  const ordine = [], vazut = new Set(), nivelExport = new Map()
  const parcurge = (k, nivel) => (copii.get(k) || []).forEach(p => { if (vazut.has(p)) return; vazut.add(p); ordine.push(p); nivelExport.set(p, nivel); parcurge(p.cod, nivel + 1) })
  parcurge('', 1)
  const dinRadacina = ordine.length
  // rândul fără părinte valid: la final, pe primul nivel (Outline Level 1); descendenții lui rămân sub el, cu ierarhia relativă (r1 Jak P2)
  const laFinal = (p, motiv) => {
    const n0 = ordine.length
    vazut.add(p); ordine.push(p); nivelExport.set(p, 1); parcurge(p.cod, 2)
    const n = ordine.length - n0 - 1
    avertismente.push(`${p.cod}: ${motiv} — rândul e pus la final, pe primul nivel (Outline Level 1)${n ? `, cu ${n} ${n === 1 ? 'rând' : 'rânduri'} sub el (ierarhia lor păstrată)` : ''}`)
  }
  for (const p of pozitii) if (!vazut.has(p) && !coduri.has(p.parinte)) laFinal(p, `părintele „${p.parinte}” nu e în grafic`)
  for (const p of pozitii) if (!vazut.has(p)) laFinal(p, `ierarhie circulară (părintele „${p.parinte}”)`)
  ordine.slice(0, dinRadacina).forEach(p => {
    if (Number.isInteger(p.nivel) && p.nivel + 1 !== nivelExport.get(p)) avertismente.push(`${p.cod}: nivelul salvat (${p.nivel + 1}) diferă de cel din structură (${nivelExport.get(p)}) — s-a folosit structura`)
  })
  const id = new Map()
  ordine.forEach((p, i) => { if (id.has(p.cod)) avertismente.push(`${p.cod}: cod dublat în grafic — legăturile spre el merg la primul rând`); else id.set(p.cod, i + 1) })

  const randuri = [ANTET_MS_PROJECT.slice()]
  const limitate = []
  ordine.forEach((p, i) => {
    const jalon = !p.rezumat && (p.jalon === true || p.durata === 0)
    // jalonul stă la sfârșitul zilei ES−1 (08:00 la ES = 0) — aceeași convenție ca start_moment din calculeazaGrafic
    const start = dataLocala(p.start_moment) || dataLocala(`${p.start}T${jalon && p.es > 0 ? '17:00' : '08:00'}`)
    const final = jalon ? start : (dataLocala(p.final_moment) || dataLocala(`${p.final}T17:00`))
    if (!start || !final) avertismente.push(`${p.cod}: data de început / sfârșit lipsește sau e invalidă`)

    const preds = []
    if (p.rezumat && (p.predecesori || []).length) avertismente.push(`${p.cod}: rezumatul are legături — nu se exportă (în MS Project legăturile stau pe activități)`)
    if (!p.rezumat) {
      for (const q of p.predecesori || []) {
        const n = id.get(q?.de)
        const tip = String(q?.tip ?? 'FS').toUpperCase()
        const lag = q?.lag == null ? 0 : Number(q.lag)
        if (n == null) { avertismente.push(`${p.cod}: predecesorul „${q?.de}” nu e în grafic — legătura lipsește din export`); continue }
        if (!TIPURI.has(tip)) { avertismente.push(`${p.cod}: legătura de la ${q.de} are tipul necunoscut „${q?.tip}” — lipsește din export`); continue }
        if (!Number.isFinite(lag)) { avertismente.push(`${p.cod}: legătura de la ${q.de} are decalajul invalid „${q?.lag}” — lipsește din export`); continue }
        preds.push(tip === 'FS' && lag === 0 ? `${n}` : `${n}${tip}${decalaj(lag)}`)
      }
    }
    if (p.limitat_la_start && !p.rezumat) limitate.push(p.cod)

    const ex = p.rezumat ? '' : txt(p.executant)
    // MS Project nu acceptă în numele resursei parantezele drepte și separatorul de listă: se înlocuiesc doar în „Resource Names”
    const resursa = ex.replace(/\[/g, '(').replace(/\]/g, ')').replace(/\s*[;,]\s*/g, ' - ')
    if (resursa !== ex) avertismente.push(`${p.cod}: executantul „${ex}” are caractere nepermise în numele resursei MS Project — în „Resource Names” apare „${resursa}”`)
    const sub = ex && ex.toLowerCase() !== numeProprii ? ex : ''
    const durata = jalon ? 0 : p.durata
    randuri.push([i + 1, txt(p.denumire) || txt(p.cod), zile(durata), start, final, preds.join(separator), resursa,
      nivelExport.get(p), txt(p.cod), jalon ? 'Yes' : 'No', p.critic ? 'Yes' : 'No', zile(Number(p.marja) || 0), ex, sub])
  })
  if (limitate.length) avertismente.push(`Încep la data de start doar prin constrângere (o legătură le-ar fi tras mai devreme): ${limitate.join(', ')} — în MS Project pune-le „Start No Earlier Than” la data de start a proiectului`)

  // Data de start a proiectului (r1 Jak P1) = prima zi lucrătoare de la data de start a CALCULULUI, pe calendarul versiunii — nu primul rând.
  const linii = randuri.slice(1)
  const extrem = (k, semn) => linii.map(l => l[k]).filter(d => d instanceof Date).reduce((a, d) => (a == null || semn * (d - a) < 0 ? d : a), null)
  const celMaiDevreme = extrem(3, 1), celMaiTarziu = extrem(4, -1)
  let primaZi = null, bazaInterval = null
  if (ziValida(dataStart)) {
    primaZi = creeazaAxa(cal, dataStart).start
    bazaInterval = dataStart // ca în .xml: anul datei de start CERUTE (rez.data_start)
    const t0 = dataLocala(`${primaZi}T08:00`)
    const inainte = linii.filter(l => l[3] instanceof Date && l[3] < t0).map(l => l[8])
    if (inainte.length) avertismente.push(`Încep înaintea datei de start a calculului (${fmtIso(primaZi)}): ${inainte.join(', ')} — versiunea nu e coerentă, verific-o înainte de import`)
  } else {
    primaZi = celMaiDevreme ? isoLocal(celMaiDevreme) : null
    bazaInterval = primaZi
    avertismente.push(`${dataStart == null || dataStart === '' ? 'Data de start a calculului lipsește din versiune' : `Data de start a calculului („${dataStart}”) e invalidă`} — la „Start date” e cea mai devreme dată de început din grafic (${fmtIso(primaZi)}); verific-o.`)
  }
  // excepțiile calendarului: același calendar și același interval ca în exportul .xml (intervalExceptii), deci aceeași listă
  const dataFinal = celMaiTarziu ? isoLocal(celMaiTarziu) : null
  const interval = bazaInterval && dataFinal ? intervalExceptii(bazaInterval, dataFinal > bazaInterval ? dataFinal : bazaInterval) : null
  const exceptii = interval ? exceptiiCalendar(cal, interval.de, interval.pana) : []

  return {
    randuri, avertismente, primaZi, exceptii, interval,
    instructiuni: instructiuniMSProject({ separator, avertismente, primaZi, dataStart: ziValida(dataStart) ? dataStart : null, exceptii, interval }),
  }
}

// Rezultatul cerut de genereazaMSPDI, refăcut din versiunea salvată (pozițiile motorului + din snapshot: data de start, calendarul,
// executanții). Orice abatere care ar face .xml-ul să difere de calcul (structură, legături, momente, date lipsă) = refuz (aruncă), nu ghicit.
export function rezultatPentruMSPDI(pozitii, { dataStart, calendar, propriu, subcontractanti } = {}) {
  if (!areCalculMotor(pozitii)) throw new Error('versiunea nu are calculul motorului')
  if (!ziValida(dataStart)) throw new Error('data de start a calculului lipsește din versiune')
  if (calendar == null) throw new Error('calendarul versiunii lipsește')
  const cal = calendarVersiune(calendar)
  const dupaCod = new Map()
  for (const p of pozitii) { if (dupaCod.has(p.cod)) throw new Error(`${p.cod}: cod dublat`); dupaCod.set(p.cod, p) }
  for (const p of pozitii) {
    let k = 0, q = p
    while (q.parinte) {
      q = dupaCod.get(q.parinte)
      if (!q || ++k > pozitii.length) throw new Error(`${p.cod}: ierarhie invalidă (părinte lipsă sau circular)`)
    }
    if (p.nivel !== k) throw new Error(`${p.cod}: nivelul salvat nu corespunde structurii`)
    if (!dataLocala(p.start_moment) || !dataLocala(p.final_moment)) throw new Error(`${p.cod}: momentele de început / sfârșit lipsesc`)
    const leg = p.predecesori || []
    if (p.rezumat && leg.length) throw new Error(`${p.cod}: rezumatul are legături`)
    for (const l of leg) if (!dupaCod.has(l?.de) || !TIPURI.has(l?.tip) || typeof l?.lag !== 'number' || !Number.isFinite(l.lag)) throw new Error(`${p.cod}: legătură invalidă`)
  }
  const dataFinal = pozitii.map(p => p.final).sort().at(-1)
  return {
    calculat: true, pozitii, data_start: dataStart, prima_zi_lucratoare: creeazaAxa(cal, dataStart).start, data_final: dataFinal,
    calendar: { parametri: calendar, fara_sarbatori_legale: cal.faraSarbatori, abateri: cal.abateri },
    export: { executant_propriu: txt(propriu) || 'Gazpet', subcontractanti: Array.isArray(subcontractanti) ? subcontractanti.map(s => txt(s)) : [] },
  }
}

// Cartea .xlsx din rezultatul foaieMSProject. Modulul XLSX (xlsx-js-style) vine de la apelant (UI-ul îl încarcă la nevoie),
// ca fișierul să rămână fără dependențe. Datele = numere de serie Excel cu format dată + oră; restul = text / număr, fără formule.
export const FORMAT_DATA_EXCEL = 'dd.mm.yyyy hh:mm'
export function carteMSProject(XLSX, { randuri, instructiuni }) {
  const ANTET = { font: { bold: true }, fill: { fgColor: { rgb: 'DDEBF7' } }, alignment: { vertical: 'center' } }
  const foaie = XLSX.utils.aoa_to_sheet(randuri.map(l => l.map(v => (v instanceof Date ? serialExcel(v) : v))))
  randuri.forEach((l, r) => l.forEach((v, c) => {
    const cel = foaie[XLSX.utils.encode_cell({ r, c })]
    if (!cel) return
    if (r === 0) cel.s = ANTET
    else if (v instanceof Date) { cel.t = 'n'; cel.z = FORMAT_DATA_EXCEL; cel.s = { numFmt: FORMAT_DATA_EXCEL } }
  }))
  foaie['!cols'] = [6, 60, 10, 17, 17, 22, 26, 13, 12, 10, 9, 12, 26, 26].map(wch => ({ wch }))
  foaie['!views'] = [{ state: 'frozen', ySplit: 1 }]
  const instr = XLSX.utils.aoa_to_sheet(instructiuni)
  if (instr.A1) instr.A1.s = { font: { bold: true, sz: 13 } }
  instr['!cols'] = [{ wch: 150 }]
  const carte = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(carte, foaie, 'Grafic')
  XLSX.utils.book_append_sheet(carte, instr, 'Instrucțiuni')
  return carte
}

const intervalText = (e) => (e.de === e.pana ? fmtIso(e.de) : `${fmtIso(e.de)} – ${fmtIso(e.pana)}`)

export function instructiuniMSProject({ separator = ';', avertismente = [], primaZi = null, dataStart = null, exceptii = [], interval = null } = {}) {
  const deLaStart = !dataStart ? ' (cea mai devreme dată din grafic: data de start a calculului lipsește, vezi atenționările)'
    : dataStart !== primaZi ? ` (prima zi lucrătoare de la data de start a calculului, ${fmtIso(dataStart)})` : ' (data de start a calculului)'
  const r = [
    ['Import în MS Project — pașii'],
    [''],
    ['1. MS Project → File (Fișier) → Open (Deschidere) → tipul fișierului „Excel Workbook” → alegi acest fișier.'],
    ['2. Import Wizard → Next → „New map” → „As a new project” → bifezi „Tasks” și „Import includes headers” → foaia „Grafic”.'],
    ['3. Maparea coloanelor (se potrivește singură după antet). Importă: Name, Duration, Predecessors, Resource Names, Outline Level, WBS.'],
    ['   Coloanele Start / Finish NU le importa (pune „(not mapped)”): MS Project ar pune pe fiecare activitate constrângerea „Start No Earlier Than”'],
    ['   și n-ar mai recalcula graficul când schimbi o durată. Datele rămân în foaie pentru verificare.'],
    ['   Critical / Total Slack / Milestone le calculează MS Project singur — sunt aici doar ca să compari după import.'],
    ['   Executant / Subcontractant: le poți mapa pe Text1 / Text2 dacă vrei să le vezi în MS Project.'],
    [`4. Project → Project Information → Start date = ${fmtIso(primaZi)}${primaZi ? deLaStart : ''}.`],
    ['5. Calendarul (Project → Change Working Time, calendarul „Standard”): luni–vineri, 08:00–12:00 și 13:00–17:00 = 8 ore pe zi, 40 pe săptămână'],
    ['   (File → Options → Schedule: „Hours per day” = 8, „Hours per week” = 40; „d” din foaie = o zi lucrătoare de 8 ore).'],
    [interval
      ? `   La „Exceptions” adaugi EXACT zilele de mai jos (${interval.de.slice(0, 4)}–${interval.pana.slice(0, 4)}, aceeași listă ca în fișierul .xml); fără ele MS Project mută datele față de grafic:`
      : '   Excepțiile calendarului nu se pot lista (graficul nu are date).'],
  ]
  if (interval && !exceptii.length) r.push(['      (nicio excepție față de luni–vineri)'])
  for (const e of exceptii) r.push([`      • ${intervalText(e)} · ${e.lucratoare ? 'LUCRĂTOARE 08:00–12:00 și 13:00–17:00' : 'nelucrătoare'} · ${e.nume}`])
  r.push(
    ['6. Pentru exactitate folosește fișierul .xml (MSPDI) al aceleiași versiuni (butonul „🗓 MS Project .xml” de lângă butonul Excel): are deja calendarul'],
    ['   cu toate excepțiile, legăturile și resursele, fără pași manuali. Foaia Excel e pentru cine vrea să pornească din tabel.'],
    [''],
    ['Separatorul din coloana Predecessors'],
    [`   Exportul folosește „${separator}”. Îl alegi în ERP înainte de export („separator predecesori: ; / ,”, lângă butoanele MS Project).`],
    ['   Alege-l după setarea Windows a calculatorului cu MS Project: Control Panel → Region → Additional settings → „List separator”'],
    ['   (în română de obicei „;”, în engleză „,”). Verificare după import: o activitate cu doi predecesori trebuie să aibă două legături;'],
    ['   dacă apare una singură sau un mesaj de eroare, refă exportul cu celălalt separator.'],
    ['Durate: „d” = zile lucrătoare (ex. „5d”, decalaj „3FS+2d”). Dacă MS Project e în altă limbă și nu le recunoaște, setează unitatea zilelor în engleză.'],
  )
  if (avertismente.length) {
    r.push([''], ['Atenționări la export'])
    for (const a of avertismente) r.push([`   • ${a}`])
  }
  return r
}
