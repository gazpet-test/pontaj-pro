// ════════════════════════════════════════════════════════════════
// graficMotor/excelMSProject.js — foaia Excel pentru importul în MS Project (Import Wizard), din pozițiile calculate
// de calculeazaGrafic (cerere Contracte, 14.12.2026). Completează exportul .xml (mspdi.js), care rămâne varianta exactă.
// PUR: întoarce rândurile (array-of-arrays) celor două foi; cartea .xlsx o face UI-ul (xlsx-js-style).
// Ordinea și numerotarea = cele din genereazaMSPDI: ordinea de schiță (părinte, apoi copiii lui, în ordinea din listă),
// ID = UID-ul din .xml. Antetul e în engleză (numele câmpurilor MS Project), ca maparea din Import Wizard să fie automată.
// ════════════════════════════════════════════════════════════════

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

export function foaieMSProject(pozitii, { propriu = 'Gazpet', separator = ';' } = {}) {
  if (!Array.isArray(pozitii)) throw new Error('pozițiile lipsesc — nu se exportă')
  if (separator !== ';' && separator !== ',') throw new Error(`separator necunoscut: ${JSON.stringify(separator)} (; sau ,)`)
  const avertismente = []
  const numeProprii = txt(propriu).toLowerCase()

  // ordinea de schiță, ca în mspdi.js; ce n-a fost atins din rădăcină (părinte lipsă) se pune la final, cu avertisment (nu dispare)
  const copii = new Map()
  for (const p of pozitii) { const k = p.parinte || ''; if (!copii.has(k)) copii.set(k, []); copii.get(k).push(p) }
  const ordine = [], vazut = new Set()
  const parcurge = (k) => (copii.get(k) || []).forEach(p => { if (vazut.has(p)) return; vazut.add(p); ordine.push(p); parcurge(p.cod) })
  parcurge('')
  for (const p of pozitii) if (!vazut.has(p)) { avertismente.push(`${p.cod}: părintele „${p.parinte}” nu e în grafic — rândul e pus la final, fără ierarhie`); vazut.add(p); ordine.push(p) }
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
      (Number(p.nivel) || 0) + 1, txt(p.cod), jalon ? 'Yes' : 'No', p.critic ? 'Yes' : 'No', zile(Number(p.marja) || 0), ex, sub])
  })
  if (limitate.length) avertismente.push(`Încep la data de start doar prin constrângere (o legătură le-ar fi tras mai devreme): ${limitate.join(', ')} — în MS Project pune-le „Start No Earlier Than” la data de start a proiectului`)

  return { randuri, instructiuni: instructiuniMSProject({ separator, avertismente, primaZi: randuri[1]?.[3] }), avertismente }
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

const fmtZi = (d) => (d instanceof Date ? `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}` : '—')

export function instructiuniMSProject({ separator = ';', avertismente = [], primaZi = null } = {}) {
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
    [`4. Project → Project Information → Start date = ${fmtZi(primaZi)} (prima zi a graficului).`],
    ['5. Calendarul: luni–vineri, 08:00–12:00 și 13:00–17:00, cu sărbătorile legale din România (Change Working Time → Exceptions).'],
    ['   Fișierul .xml (MSPDI) exportat din același grafic are deja sărbătorile în calendar și rămâne varianta exactă.'],
    [''],
    ['Separatorul din coloana Predecessors'],
    [`   Exportul folosește „${separator}”. MS Project citește separatorul de listă din setările regionale Windows: în română e „;”, în engleză „,”.`],
    ['   Dacă predecesorii nu apar sau apar greșit, refă exportul cu celălalt separator.'],
    ['Durate: „d” = zile lucrătoare (ex. „5d”, decalaj „3FS+2d”). Dacă MS Project e în altă limbă și nu le recunoaște, setează unitatea zilelor în engleză.'],
  ]
  if (avertismente.length) {
    r.push([''], ['Atenționări la export'])
    for (const a of avertismente) r.push([`   • ${a}`])
  }
  return r
}
