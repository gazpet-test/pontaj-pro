// ════════════════════════════════════════════════════════════════
// graficMotor/excelMSProject.js — foaia Excel pentru importul în MS Project (Import Wizard), din pozițiile calculate
// de calculeazaGrafic (cerere Contracte, 14.12.2026). Completează exportul .xml (mspdi.js), care rămâne varianta exactă.
// PUR: întoarce rândurile (array-of-arrays) celor două foi; cartea .xlsx o face UI-ul (xlsx-js-style).
// Ordinea și numerotarea = cele din genereazaMSPDI: ordinea de schiță (părinte, apoi copiii lui, în ordinea din listă),
// ID = UID-ul din .xml. Antetul e în engleză (numele câmpurilor MS Project), ca maparea din Import Wizard să fie automată.
// Runda 2 (r1 Jak): data de start = cea a CALCULULUI (snapshot.data_start), calendarul versiunii cu excepțiile lui scrise
// în foaia „Instrucțiuni” (aceeași listă ca în .xml), separatorul ales în ecran, rândurile orfane pe primul nivel.
// Runda 3 (r2 Jak, 3 × P1) — exportul NU ghicește: calendarul și datele se acceptă doar dacă sunt DOVEDITE coerente cu calculul.
//   contextCalcul: ce a primit motorul, din snapshot (parametri prezent = demonstrat; lipsă = necunoscut, nu „implicit”);
//   campuriInvalide: fiecare câmp de care depinde exportul, validat strict (lipsă ≠ valoare implicită);
//   nepotriviriCalcul: CPM-ul refăcut din rețeaua pozițiilor + datele pe axa reconstruită (aceeași regulă ca motorul, momente.js)
//   trebuie să dea EXACT valorile salvate. Orice abatere: .xml refuzat, Excel cu avertisment vizibil (sus în „Instrucțiuni” + toast).
// Runda 4 (r3 Jak, 2 × P1): legaturiDiferite = predecesorii pozițiilor sunt multisetul legăturilor date motorului (snapshot.legaturi;
//   o legătură redundantă pentru CPM nu se vede la recalculare); campuriInvalide cere și câmpurile pe care motorul le salvează mereu
//   (executant, denumire, categorie, tip_echipa, sursa_durata, articole_deviz, utilaje): proprietate lipsă ≠ null.
// ════════════════════════════════════════════════════════════════

import { creeazaCalendar, creeazaAxa, dinIso } from './calendar.js'
import { valideazaStructura, calculeazaCPM } from './cpm.js'
import { dateDinIndex, dateSiMomente } from './momente.js'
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

const obiect = (v) => v != null && typeof v === 'object' && !Array.isArray(v)

// (r2 Jak P1 nr. 1) Ce a primit EXACT motorul la calculul versiunii, citit din snapshot-ul ei. Workerul (worker/grafic-automat, rezultatMotor)
// scrie snapshot.data_start = data de start dată motorului și snapshot.parametri = parametrii efectivi, din care motorul ia calendar,
// executant_propriu și subcontractanti. Deci:
//   parametri prezent ca obiect → contextul e DEMONSTRAT; o cheie lipsă din el = implicitul motorului, aplicat cu EXACT regula din
//     calculeazaGrafic (calendar: `parametri.calendar || {}`; executant: `|| 'Gazpet'`; subcontractanți: listă sau []);
//   snapshot / parametri lipsă sau de altă formă, data de start lipsă / invalidă, calendar de altă formă / invalid → NECUNOSCUT
//     (motivele în `probleme`): .xml refuzat, Excel cu avertisment. Nu se presupune nimic.
export function contextCalcul(snapshot) {
  const probleme = []
  if (!obiect(snapshot)) probleme.push('snapshot-ul versiunii lipsește')
  else if (!obiect(snapshot.parametri)) probleme.push('parametrii calculului lipsesc din snapshot-ul versiunii')
  const par = probleme.length ? null : snapshot.parametri
  const dataStart = obiect(snapshot) ? snapshot.data_start : undefined
  if (!ziValida(dataStart)) probleme.push(dataStart == null || dataStart === '' ? 'data de start a calculului lipsește din versiune' : `data de start a calculului („${dataStart}”) e invalidă`)
  // (r3 Jak P1 nr. 1) legăturile date motorului: workerul le scrie mereu în snapshot.legaturi (`iesire.legaturi || []`); lipsă = necunoscut
  let legaturi = null
  if (obiect(snapshot)) {
    if (Array.isArray(snapshot.legaturi)) legaturi = snapshot.legaturi
    else probleme.push('legăturile calculului lipsesc din snapshot-ul versiunii')
  }
  let calendar = null, cal = null
  if (par) {
    const c = par.calendar || {}
    if (!obiect(c)) probleme.push('calendarul versiunii are o formă necunoscută')
    else {
      try { cal = creeazaCalendar(c); calendar = c } catch (e) { probleme.push(`calendarul versiunii e invalid (${e?.message || e})`) }
    }
  }
  return {
    cunoscut: probleme.length === 0, probleme, dataStart: ziValida(dataStart) ? dataStart : null, calendar, cal, legaturi,
    propriu: String(par?.executant_propriu || 'Gazpet').trim(),
    subcontractanti: Array.isArray(par?.subcontractanti) ? par.subcontractanti.map(s => String(s).trim()) : [],
  }
}

// (r2 Jak P1 nr. 3) Câmpurile de care depinde exportul, validate strict pe fiecare poziție: lipsă sau alt tip = problemă numită
// (cod + câmp), niciodată înlocuit cu o valoare implicită (`predecesori` lipsă NU e `[]`).
const INTREGI = ['nivel', 'durata', 'es', 'ef', 'ls', 'lf', 'marja']
const BOOLEENE = ['rezumat', 'jalon', 'critic', 'limitat_la_start']
const ZILE = ['start', 'final', 'ls_data', 'lf_data']
const MOMENTE = ['start_moment', 'final_moment']
// (r3 Jak P1 nr. 2) câmpurile pe care calculeazaGrafic le scrie MEREU pe fiecare poziție (index.js), cu null / [] / '' când n-are valoare:
// proprietatea trebuie să EXISTE (lipsa ≠ null: un executant șters ar scoate resursa din export fără urmă). Tipurile = schema generatorului
// (worker/grafic-automat/schema.mjs): denumire text; categorie, executant, tip_echipa, sursa_durata text sau null; articole_deviz, utilaje liste.
const TEXT_SAU_NULL = ['executant', 'categorie', 'tip_echipa', 'sursa_durata']
const LISTE = ['articole_deviz', 'utilaje']
const are = (p, k) => Object.prototype.hasOwnProperty.call(p, k)
export function campuriInvalide(pozitii) {
  if (!Array.isArray(pozitii) || !pozitii.length) return ['pozițiile lipsesc']
  const probleme = [], coduri = new Set()
  pozitii.forEach((p, i) => {
    if (!obiect(p)) { probleme.push(`poziția ${i + 1}: nu e obiect`); return }
    const cod = typeof p.cod === 'string' && p.cod.trim() !== '' ? p.cod : null
    const cine = cod ?? `poziția ${i + 1}`
    const rau = (camp, cum) => probleme.push(`${cine}: „${camp}” ${cum}`)
    if (!cod) rau('cod', 'lipsește sau nu e text')
    else if (coduri.has(cod)) rau('cod', 'e dublat')
    else coduri.add(cod)
    if (!(p.parinte === null || (typeof p.parinte === 'string' && p.parinte.trim() !== ''))) rau('parinte', 'lipsește (trebuie null sau un cod)')
    for (const k of INTREGI) if (!Number.isInteger(p[k])) rau(k, `lipsește sau nu e număr întreg (${JSON.stringify(p[k]) ?? 'lipsă'})`)
    for (const k of BOOLEENE) if (typeof p[k] !== 'boolean') rau(k, `lipsește sau nu e adevărat / fals (${JSON.stringify(p[k]) ?? 'lipsă'})`)
    for (const k of ZILE) if (!ziValida(p[k])) rau(k, 'lipsește sau nu e o dată AAAA-LL-ZZ')
    for (const k of MOMENTE) if (!dataLocala(p[k])) rau(k, 'lipsește sau nu e un moment AAAA-LL-ZZTHH:MM:SS')
    if (!are(p, 'denumire')) rau('denumire', 'lipsește (motorul o salvează mereu)')
    else if (typeof p.denumire !== 'string') rau('denumire', `nu e text (${JSON.stringify(p.denumire)})`)
    for (const k of TEXT_SAU_NULL) {
      if (!are(p, k)) rau(k, 'lipsește (motorul îl salvează mereu, cu null când n-are valoare)')
      else if (!(p[k] === null || typeof p[k] === 'string')) rau(k, `nu e text sau null (${JSON.stringify(p[k])})`)
    }
    for (const k of LISTE) if (!Array.isArray(p[k])) rau(k, `lipsește sau nu e listă (${JSON.stringify(p[k]) ?? 'lipsă'})`)
  })
  // legăturile, după ce toate codurile sunt cunoscute
  pozitii.forEach((p, i) => {
    if (!obiect(p)) return
    const cine = typeof p.cod === 'string' && p.cod.trim() !== '' ? p.cod : `poziția ${i + 1}`
    if (!Array.isArray(p.predecesori)) { probleme.push(`${cine}: „predecesori” lipsește sau nu e listă`); return }
    p.predecesori.forEach((q, j) => {
      const cum = !obiect(q) ? 'nu e obiect'
        : !(typeof q.de === 'string' && coduri.has(q.de)) ? `„de” (${JSON.stringify(q.de) ?? 'lipsă'}) nu e un cod din grafic`
        : !TIPURI.has(q.tip) ? `„tip” (${JSON.stringify(q.tip) ?? 'lipsă'}) nu e FS / SS / FF / SF`
        : !Number.isInteger(q.lag) ? `„lag” (${JSON.stringify(q.lag) ?? 'lipsă'}) nu e număr întreg`
        : null
      if (cum) probleme.push(`${cine}: „predecesori”, legătura ${j + 1}: ${cum}`)
    })
  })
  return probleme
}

// (r2 Jak P1 nr. 2) Pozițiile salvate sunt EXACT calculul motorului pe contextul dat? Refac CPM-ul din rețeaua lor (ierarhie, durate,
// predecesori) cu funcțiile motorului (valideazaStructura + calculeazaCPM), apoi datele și momentele pe axa reconstruită
// (creeazaCalendar(calendar) + creeazaAxa(…, data_start)) cu regula unică din momente.js. Întoarce câte un text pe fiecare poziție
// nepotrivită (cod: câmpurile diferite). Cere câmpuri valide (campuriInvalide gol) și context cunoscut.
const COMPARATE = ['nivel', 'durata', 'es', 'ef', 'ls', 'lf', 'marja', 'critic', 'limitat_la_start', 'start', 'final', 'ls_data', 'lf_data', 'start_moment', 'final_moment']
export function nepotriviriCalcul(pozitii, ctx) {
  if (!ctx?.cunoscut) throw new Error('contextul calculului nu e cunoscut')
  const activitati = pozitii.map(p => ({ cod: p.cod, parinte: p.parinte, rezumat: p.rezumat, jalon: p.jalon, ...(p.rezumat ? {} : { durata_zile_lucratoare: p.durata }) }))
  const legaturi = pozitii.flatMap(p => p.predecesori.map(q => ({ de: q.de, la: p.cod, tip: q.tip, lag_zile: q.lag })))
  const st = valideazaStructura(activitati, legaturi)
  const fatale = st.probleme.filter(x => x.fatal)
  if (fatale.length) return fatale.map(x => `structura nu se poate recalcula: ${x.mesaj}`)
  const cpm = calculeazaCPM(st)
  if (!cpm.ok) return cpm.probleme.map(x => `rețeaua nu se poate recalcula: ${x.mesaj}`)
  const adancime = (cod) => { let k = 0, q = st.dupaCod.get(cod).parinte; while (q) { k++; q = st.dupaCod.get(q).parinte } return k }
  const recalculat = pozitii.map(p => {
    const x = cpm.rezultate.get(p.cod)
    return { cod: p.cod, parinte: p.parinte, rezumat: p.rezumat, jalon: p.jalon, nivel: adancime(p.cod), durata: x.d, es: x.es, ef: x.ef, ls: x.ls, lf: x.lf,
      marja: x.marja, critic: x.critic, limitat_la_start: x.limitat_la_start === true }
  })
  let dm
  try { dm = dateSiMomente(creeazaAxa(ctx.cal, ctx.dataStart), recalculat) } catch (e) { return [`datele nu se pot recalcula: ${e?.message || e}`] }
  const out = []
  pozitii.forEach((p, i) => {
    const asteptat = { ...recalculat[i], ...dm.get(p.cod) }
    const dif = COMPARATE.filter(k => p[k] !== asteptat[k])
    if (dif.length) out.push(`${p.cod}: ${dif.map(k => `${k} ${JSON.stringify(p[k])} ≠ ${JSON.stringify(asteptat[k])}`).join(', ')}`)
  })
  return out
}

// (r3 Jak P1 nr. 1) Legăturile din poziții sunt EXACT cele date motorului? Recalcularea nu le dovedește: o legătură redundantă pentru CPM
// (A și B independente, ambele la 0, plus A→B SS+0) poate lipsi fără nicio dată schimbată. Se compară MULTISETUL (independent de ordine,
// cu multiplicitate: motorul păstrează și legăturile dublate) dintre predecesorii pozițiilor (la = codul poziției) și snapshot.legaturi,
// ambele normalizate ca în valideazaStructura (cpm.js): capete fără spații, tip implicit FS cu litere mari, decalaj = lag_zile ?? 0.
// Întoarce câte un text pe fiecare legătură cu număr diferit de apariții.
const strCpm = (x) => (x == null ? '' : String(x).trim())
const cheieLegatura = (de, la, tip, lag) => JSON.stringify([strCpm(de), strCpm(la), strCpm(tip || 'FS').toUpperCase(), lag])
export function legaturiDiferite(pozitii, legaturiCalcul) {
  if (!Array.isArray(legaturiCalcul)) throw new Error('legăturile calculului lipsesc')
  const numara = (chei) => { const m = new Map(); for (const k of chei) m.set(k, (m.get(k) || 0) + 1); return m }
  const calcul = numara(legaturiCalcul.map(l => cheieLegatura(l?.de, l?.la, l?.tip, l?.lag_zile ?? 0)))
  const salvate = numara(pozitii.flatMap(p => p.predecesori.map(q => cheieLegatura(q.de, p.cod, q.tip, q.lag))))
  const out = []
  for (const k of new Set([...calcul.keys(), ...salvate.keys()])) {
    const a = calcul.get(k) || 0, b = salvate.get(k) || 0
    if (a === b) continue
    const [de, la, tip, lag] = JSON.parse(k)
    out.push(`${de} → ${la} ${tip}${typeof lag === 'number' && lag >= 0 ? '+' : ''}${typeof lag === 'number' ? lag : JSON.stringify(lag)}: în calcul ${a}, în poziții ${b}`)
  }
  return out
}

// Verificarea completă a unei versiuni salvate: context + câmpuri + legături + consistență. `confirmat` = exportul reproduce exact calculul.
export function verificaVersiune(pozitii, snapshot) {
  const ctx = contextCalcul(snapshot)
  const campuri = campuriInvalide(pozitii)
  const verificabil = ctx.cunoscut && !campuri.length
  const legaturi = verificabil ? legaturiDiferite(pozitii, ctx.legaturi) : []
  const nepotriviri = verificabil ? nepotriviriCalcul(pozitii, ctx) : []
  return { ctx, campuri, legaturi, nepotriviri, confirmat: verificabil && !legaturi.length && !nepotriviri.length }
}

const primele = (lista, n = 5) => (lista.length > n ? `${lista.slice(0, n).join('; ')} (și încă ${lista.length - n})` : lista.join('; '))

// pozitii = grafic_versiuni.activitati (pozițiile motorului). Opțiuni:
//   snapshot  — { data_start, parametri } din grafic_versiuni.snapshot (vezi contextCalcul); lipsă / incomplet = necunoscut → avertisment
//   separator — „;” sau „,” (ales în ecran, după setarea Windows a calculatorului cu MS Project)
// Excel-ul se dă și când versiunea nu se poate confirma (omul poate vrea tabelul), dar cu avertisment vizibil SUS în foaia „Instrucțiuni”
// (`neconfirmat`) și în toast; datele din foaie sunt cele salvate, calendarul = cel din snapshot sau, dacă e necunoscut, cel implicit.
export function foaieMSProject(pozitii, { separator = ';', snapshot } = {}) {
  if (!Array.isArray(pozitii)) throw new Error('pozițiile lipsesc — nu se exportă')
  if (separator !== ';' && separator !== ',') throw new Error(`separator necunoscut: ${JSON.stringify(separator)} (; sau ,)`)
  const ver = verificaVersiune(pozitii, snapshot)
  const { ctx } = ver
  const cal = ctx.cal || creeazaCalendar({})
  const dataStart = ctx.dataStart
  const avertismente = [], neconfirmat = []
  const numeProprii = txt(ctx.propriu).toLowerCase()
  if (!ctx.cunoscut) neconfirmat.push(`Calendarul și datele versiunii nu se pot confirma (${ctx.probleme.join('; ')}) — foaia presupune ${ctx.cal ? 'calendarul din versiune' : 'calendarul implicit (luni–vineri, cu sărbătorile legale)'}; verifică excepțiile de calendar în MS Project față de coloanele Start / Finish.`)
  if (ver.campuri.length) neconfirmat.push(`Poziții cu câmpuri lipsă sau greșite (fișierul .xml se refuză): ${primele(ver.campuri)}.`)
  if (ver.legaturi.length) neconfirmat.push(`Legăturile salvate NU sunt cele ale calculului (versiunea a fost modificată după calcul?) — verifică predecesorii în MS Project: ${primele(ver.legaturi)}.`)
  if (ver.nepotriviri.length) neconfirmat.push(`Datele salvate NU corespund calculului pe calendarul versiunii (versiunea a fost modificată după calcul?) — verifică în MS Project: ${primele(ver.nepotriviri)}.`)
  avertismente.push(...neconfirmat)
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
    const brut = obiect(snapshot) ? snapshot.data_start : null
    avertismente.push(`${brut == null || brut === '' ? 'Data de start a calculului lipsește din versiune' : `Data de start a calculului („${brut}”) e invalidă`} — la „Start date” e cea mai devreme dată de început din grafic (${fmtIso(primaZi)}); verific-o.`)
  }
  // excepțiile calendarului: același calendar și același interval ca în exportul .xml (intervalExceptii), deci aceeași listă
  const dataFinal = celMaiTarziu ? isoLocal(celMaiTarziu) : null
  const interval = bazaInterval && dataFinal ? intervalExceptii(bazaInterval, dataFinal > bazaInterval ? dataFinal : bazaInterval) : null
  const exceptii = interval ? exceptiiCalendar(cal, interval.de, interval.pana) : []

  return {
    randuri, avertismente, primaZi, exceptii, interval, confirmat: ver.confirmat, neconfirmat, verificare: ver,
    // neconfirmarea stă sus în foaie; jos, la „Atenționări”, doar restul (fără să se repete)
    instructiuni: instructiuniMSProject({ separator, avertismente: avertismente.slice(neconfirmat.length), neconfirmat, primaZi, dataStart: ziValida(dataStart) ? dataStart : null, exceptii, interval }),
  }
}

// Rezultatul cerut de genereazaMSPDI, refăcut din versiunea salvată (pozițiile motorului + snapshot-ul ei: data de start, calendarul,
// executanții). Se dă DOAR dacă verificaVersiune confirmă că pozițiile sunt exact calculul motorului pe contextul din snapshot;
// altfel aruncă, cu primele motive numite (context necunoscut, câmp lipsă / greșit, poziție nepotrivită) — nu se ghicește nimic.
export function rezultatPentruMSPDI(pozitii, snapshot) {
  if (!areCalculMotor(pozitii)) throw new Error('versiunea nu are calculul motorului')
  const ver = verificaVersiune(pozitii, snapshot)
  if (!ver.ctx.cunoscut) throw new Error(`calendarul / datele versiunii nu se pot confirma: ${ver.ctx.probleme.join('; ')}`)
  if (ver.campuri.length) throw new Error(`câmpuri lipsă sau greșite: ${primele(ver.campuri, 3)}`)
  if (ver.legaturi.length) throw new Error(`legăturile salvate nu sunt cele ale calculului: ${primele(ver.legaturi, 3)}`)
  if (ver.nepotriviri.length) throw new Error(`pozițiile salvate nu corespund calculului pe calendarul versiunii: ${primele(ver.nepotriviri, 3)}`)
  const { ctx } = ver
  const axa = creeazaAxa(ctx.cal, ctx.dataStart)
  // data de final = ca în calculeazaGrafic: ziua de dinaintea sfârșitului proiectului (max EF al activităților), pe aceeași axă
  const T = Math.max(0, ...pozitii.filter(p => !p.rezumat).map(p => p.ef))
  return {
    calculat: true, pozitii, data_start: ctx.dataStart, prima_zi_lucratoare: axa.start, data_final: dateDinIndex(axa, 0, T).final,
    calendar: { parametri: ctx.calendar, fara_sarbatori_legale: ctx.cal.faraSarbatori, abateri: ctx.cal.abateri },
    export: { executant_propriu: ctx.propriu, subcontractanti: ctx.subcontractanti },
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

export function instructiuniMSProject({ separator = ';', avertismente = [], neconfirmat = [], primaZi = null, dataStart = null, exceptii = [], interval = null } = {}) {
  const deLaStart = !dataStart ? ' (cea mai devreme dată din grafic: data de start a calculului lipsește, vezi atenționările)'
    : dataStart !== primaZi ? ` (prima zi lucrătoare de la data de start a calculului, ${fmtIso(dataStart)})` : ' (data de start a calculului)'
  const r = [['Import în MS Project — pașii']]
  // (r2 Jak P1) versiunea neconfirmată: avertismentul stă SUS, înaintea pașilor, nu doar în lista de la final
  if (neconfirmat.length) {
    r.push([''], ['⚠ ATENȚIE — versiunea NU se poate confirma ca fiind exact calculul ERP (fișierul .xml se refuză pentru ea):'])
    for (const a of neconfirmat) r.push([`   • ${a}`])
  }
  r.push(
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
      ? (neconfirmat.length
        ? `   La „Exceptions” adaugi zilele de mai jos (${interval.de.slice(0, 4)}–${interval.pana.slice(0, 4)}) — NECONFIRMATE (vezi ATENȚIE sus): compară datele după import cu coloanele Start / Finish:`
        : `   La „Exceptions” adaugi EXACT zilele de mai jos (${interval.de.slice(0, 4)}–${interval.pana.slice(0, 4)}, aceeași listă ca în fișierul .xml); fără ele MS Project mută datele față de grafic:`)
      : '   Excepțiile calendarului nu se pot lista (graficul nu are date).'],
  )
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
