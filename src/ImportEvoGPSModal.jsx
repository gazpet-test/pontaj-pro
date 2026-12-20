// ETAPA 8.5: Modal import telemetrie EvoGPS
// Drag&drop XLSX raport „Foaie de activitate zilnica" → parse → match cu logistica_active → bulk INSERT
// Componentă standalone, integrabilă în Logistica.jsx sau Admin Settings.
import { useState, useEffect, useRef, useMemo } from 'react'
import * as XLSX from 'xlsx-js-style'
import { pregatesteImport, legaturaPentru, esteTabelLipsa, continutZi, CAMPURI_ZI } from './lib/evogpsLegare.js'
import { paginareKeyset } from './hrDeciziiUtil.js'

// 20270306c (legarea EXACTĂ a trackerelor): după aplicarea migrării, utilajul unui rând EvoGPS = utilajul LEGĂTURII trackerului în ziua
// rândului (logistica_evogps_legaturi), impus de BD; nimic nu se mai potrivește după nume. Trackerul nelegat = zilele lui rămân „de legat”
// (Logistică → 🔗 Trackere EvoGPS). Până la aplicare (tabelul legăturilor lipsește), ecranul merge exact ca înainte (modul „vechi”).
const citesteLegaturi = (supabase) => paginareKeyset((ultim, pas) => {
  let q = supabase.from('logistica_evogps_legaturi')
    .select('id, asset_id, valabil_de_la, valabil_pana_la, anulata_la, tracker:logistica_evogps_trackere(nume)')
    .is('anulata_la', null).order('id').limit(pas)
  if (ultim != null) q = q.gt('id', ultim)
  return q
})

// Helper coloane fixe în raportul EvoGPS „Foaie de activitate zilnica" (0-indexed)
const COL = {
  DATA: 5, ORA_INC: 24, ORA_SF: 39,
  TIMP_MISCARE: 57, TIMP_STAT: 77, TIMP_TOTAL: 99,
  DISTANTA: 118, KILOMETRAJ: 138,
  VITEZA: 159, CONSUM: 173, ORE_MOTOR: 176,
}

// Regex pentru extragere nr înmatriculare din nume EvoGPS (suportă majoritatea județelor RO)
// 2 versiuni separate ca să evităm bug-ul lastIndex la regex global cu .test()
const _NR_PATTERN = '\\b((?:PH|MS|B|CT|CJ|BV|IF|SB|TM|GL|AG|BC|BR|DB|GJ|MM|HD|HG|VL|VN|VS|AB|BH|BN|BT|BZ|CL|CS|CV|DJ|GR|HR|IL|IS|MH|NT|OT|PR|SJ|SM|SV|TL|TR|JR)\\s?[\\-\\s]?\\d{1,6}\\s?[\\-\\s]?[A-Z]{0,4})\\b'
const NR_REGEX_TEST = new RegExp(_NR_PATTERN, 'i')   // pentru .test() / .match() (fără side-effects)
const NR_REGEX_ALL = new RegExp(_NR_PATTERN, 'gi')   // pentru matchAll() (extracție all matches)

const normalizeNr = (s) => {
  if (!s) return ''
  return String(s).replace(/[\-\/\s]+/g, ' ').toUpperCase().trim()
}

const extractNrFromEvoName = (name) => {
  if (!name) return null
  // Iau TOATE match-urile, prefer ULTIMUL (nr e mereu la finalul numelui)
  // Ex: „Nissan NT400 Cabstar PH 2" → match1=NT400, match2=PH 2 → iau PH 2
  const matches = [...String(name).matchAll(NR_REGEX_ALL)]
  if (matches.length === 0) return null
  const lastMatch = matches[matches.length - 1][1]
  return normalizeNr(lastMatch)
}

// Helpers fuzzy match pentru utilaje fără plăcuță (DAILYACTIVITY)
const normalizeForFuzzy = (s) => {
  if (!s) return ''
  return String(s).toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ').trim()
}
const fuzzyTokenize = (s) => normalizeForFuzzy(s).split(' ').filter(t => t.length >= 2)
const fuzzyMatchAsset = (evoName, assets) => {
  if (!evoName) return { asset: null, score: 0 }
  const evoTokens = new Set(fuzzyTokenize(evoName))
  if (evoTokens.size === 0) return { asset: null, score: 0 }
  let best = null
  let bestScore = 0
  for (const a of assets) {
    if (a.deep_sleep || a.vandut) continue
    const target = [a.marca, a.model, a.cod_intern, a.nr_inmatriculare].filter(Boolean).join(' ')
    const targetTokens = new Set(fuzzyTokenize(target))
    if (targetTokens.size === 0) continue
    let common = 0
    for (const t of evoTokens) if (targetTokens.has(t)) common++
    const score = common / Math.min(evoTokens.size, targetTokens.size)
    if (score > bestScore && (common >= 2 || score >= 0.6)) {
      bestScore = score
      best = a
    }
  }
  return { asset: best, score: bestScore }
}

// „12.05.2026" sau Date obj → '2026-05-12' (ISO)
const parseDataRO = (val) => {
  if (!val) return null
  if (val instanceof Date) {
    const y = val.getFullYear(), m = String(val.getMonth() + 1).padStart(2, '0'), d = String(val.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  const s = String(val).trim()
  const m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/)
  if (!m) return null
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
}

// „01h 38m 39s" → 5919 secunde; „00s" → 0; „1z 17h 11m 32s" → secunde (1 zi)
const parseTimpEvo = (val) => {
  if (val == null || val === '-' || val === '') return null
  const s = String(val).trim()
  let total = 0
  const matchZi = s.match(/(\d+)z/i)
  const matchH = s.match(/(\d+)h/i)
  const matchM = s.match(/(\d+)m/i)
  const matchS = s.match(/(\d+)s/i)
  if (matchZi) total += Number(matchZi[1]) * 86400
  if (matchH) total += Number(matchH[1]) * 3600
  if (matchM) total += Number(matchM[1]) * 60
  if (matchS) total += Number(matchS[1])
  return total > 0 ? total : 0
}

// „07:01:32" → '07:01:32' (PostgreSQL TIME); date obj timp Excel → '07:01:32'
const parseOraEvo = (val) => {
  if (val == null || val === '-' || val === '') return null
  if (val instanceof Date) {
    const h = String(val.getHours()).padStart(2, '0'), m = String(val.getMinutes()).padStart(2, '0'), s = String(val.getSeconds()).padStart(2, '0')
    return `${h}:${m}:${s}`
  }
  const m = String(val).match(/^(\d{1,2}):(\d{2}):(\d{2})/)
  if (!m) return null
  return `${m[1].padStart(2, '0')}:${m[2]}:${m[3]}`
}

const parseNumber = (val) => {
  if (val == null || val === '-' || val === '') return null
  if (typeof val === 'number') return val
  const s = String(val).replace(/\s/g, '').replace(',', '.')
  const n = Number(s)
  return isNaN(n) ? null : n
}

// PARSER PRINCIPAL: XLSX → array vehicule cu zile
// 20270306c (r2 P1-2): evogps_name = textul EXACT al celulei (fără trim): e cheia trackerului în legături („TRK A ” ≠ „TRK A”); testele de
// recunoaștere a celulei se fac pe textul curățat, dar numele păstrat e cel original. Exportat pentru testul pe un fișier Excel real.
export const parseEvoGPSWorkbook = (arrayBuffer) => {
  const wb = XLSX.read(arrayBuffer, { type: 'array', cellDates: true })
  const sheetName = wb.SheetNames[0]
  const ws = wb.Sheets[sheetName]
  if (!ws || !ws['!ref']) throw new Error('Sheet gol sau invalid')

  const range = XLSX.utils.decode_range(ws['!ref'])
  const maxRow = range.e.r
  const maxCol = range.e.c

  // 1. Caut toate header-urile „Kilometraj" → început tabel vehicul
  const headerRows = []
  for (let r = 0; r <= maxRow; r++) {
    for (let c = 0; c <= Math.min(maxCol, 200); c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })]
      if (cell && cell.v === 'Kilometraj') {
        headerRows.push(r)
        break
      }
    }
  }

  // 2. Pentru fiecare header, găsesc numele vehiculului 
  //    Scan ÎN SUS cu protecție: nu trec peste header-ul precedent
  //    Spacing offset variază (5 zile→12, 16 zile→24, 30 zile→37) deci scan range mărit
  const vehicles = []
  for (let i = 0; i < headerRows.length; i++) {
    const headerRow = headerRows[i]
    const prevHeaderRow = i > 0 ? headerRows[i - 1] : -1
    const scanStart = Math.max(prevHeaderRow + 3, headerRow - 60) // max 60 sus, dar nu peste prev header
    
    let vehicleName = null
    let hasPlate = false
    // Pas 1: caut PRIORITAR un nume cu plăcuță (vehicule rutiere)
    for (let r = headerRow - 1; r >= scanStart; r--) {
      for (let c = 0; c <= 35; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })]
        const v = cell?.v
        if (typeof v === 'string' && v.trim() && NR_REGEX_TEST.test(v)) {
          vehicleName = String(v)
          hasPlate = true
          break
        }
      }
      if (vehicleName) break
    }
    // Pas 2 (DAILYACTIVITY - utilaje fără plăcuță): caut orice string non-tehnic
    if (!vehicleName) {
      const HEADER_SKIP = ['data', 'oră', 'ora', 'total', 'timp', 'distanță', 'distanta', 'kilometraj', 'viteză', 'viteza', 'consum', 'funcţionare', 'functionare', 'motor', 'grafic', 'individual', 'general', 'foaie', 'activitate', 'versiune', 'tipărire', 'tiparire']
      for (let r = headerRow - 1; r >= scanStart; r--) {
        for (let c = 0; c <= 35; c++) {
          const cell = ws[XLSX.utils.encode_cell({ r, c })]
          const v = cell?.v
          if (typeof v === 'string' && v.trim() && v.trim().length >= 3) {
            const vLow = v.trim().toLowerCase()
            // Skip headers de tabel + valori scurte (numere, ore)
            if (HEADER_SKIP.some(h => vLow.includes(h))) continue
            if (/^\d+[\.,\d]*$/.test(v.trim())) continue  // doar număr
            if (/^\d{1,2}[\.\:]\d{2}/.test(v.trim())) continue  // oră / dată
            vehicleName = String(v)
            hasPlate = false
            break
          }
        }
        if (vehicleName) break
      }
    }

    // 3. Citesc zilele după header. Max 50 zile (acoperă luni complete + tampon).
    //    Stop la „Total" sau celulă goală.
    const days = []
    for (let r = headerRow + 1; r <= Math.min(headerRow + 50, maxRow); r++) {
      const dataCell = ws[XLSX.utils.encode_cell({ r, c: COL.DATA })]
      const v = dataCell?.v
      if (v == null || v === '') break
      if (typeof v === 'string' && v.toLowerCase().includes('total')) break

      const dataISO = parseDataRO(v)
      if (!dataISO) continue

      const get = (col) => ws[XLSX.utils.encode_cell({ r, c: col })]?.v
      const distanta = parseNumber(get(COL.DISTANTA))
      const kilometraj = parseNumber(get(COL.KILOMETRAJ))
      const timpTotalSec = parseTimpEvo(get(COL.TIMP_TOTAL))

      // Zi fără activitate → skip dacă TOATE sunt goale/„-" (distanță, kilometraj, timp total)
      // La utilaje staționare distanța poate fi 0 dar timp_total > 0 (motor pornit, n-a mers)
      if (distanta == null && kilometraj == null && (timpTotalSec == null || timpTotalSec === 0)) continue

      days.push({
        data: dataISO,
        ora_inceput: parseOraEvo(get(COL.ORA_INC)),
        ora_sfarsit: parseOraEvo(get(COL.ORA_SF)),
        timp_miscare_secunde: parseTimpEvo(get(COL.TIMP_MISCARE)),
        timp_stationare_secunde: parseTimpEvo(get(COL.TIMP_STAT)),
        timp_total_secunde: timpTotalSec,
        total_km_zi: distanta,
        km_sfarsit_zi: kilometraj,
        viteza_maxima_kmh: parseNumber(get(COL.VITEZA)),
        consum_total_normat_l: parseNumber(get(COL.CONSUM)),
        ore_motor_secunde: parseTimpEvo(get(COL.ORE_MOTOR)),
      })
    }

    if (!vehicleName) continue
    const nr_extracted = hasPlate ? extractNrFromEvoName(vehicleName) : null
    vehicles.push({
      evogps_name: vehicleName,
      nr_extracted,
      has_plate: hasPlate,
      days,
      total_days: days.length,
    })
  }

  return vehicles
}

// MAIN COMPONENT
export default function ImportEvoGPSModal({ open, onClose, supabase, profile, onSuccess, G, S, expectedType }) {
  // G = global colors, S = styles (le pasăm din App.jsx ca să avem coerență)
  // expectedType: 'masini' | 'utilaje' | null - tipul așteptat (afișaj + validare)
  const fileRef = useRef(null)
  const [file, setFile] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const [parsing, setParsing] = useState(false)
  const [parsedVehicles, setParsedVehicles] = useState([]) // raw parse
  const [assetsBD, setAssetsBD] = useState([]) // logistica_active toate
  const [existingTelem, setExistingTelem] = useState(new Set()) // chei „assetId_data" deja în BD (pentru dedup)
  const [assignments, setAssignments] = useState({}) // evogps_name → asset_id (manual override)
  const [importing, setImporting] = useState(false)
  const [toast, setToast] = useState(null)
  const [tab, setTab] = useState('matched')
  const [step, setStep] = useState('upload') // 'upload' | 'preview' | 'done'
  const [diferenteOre, setDiferenteOre] = useState([]) // ETAPA 2: discrepanțe ore bord vs EvoGPS după import
  // 20270306c: 'incarca' | 'legare' (legături exacte) | 'vechi' (migrarea neaplicată) | 'eroare' (legăturile nu s-au putut citi: nu se importă, L18)
  const [modLegare, setModLegare] = useState('incarca')
  const [legaturi, setLegaturi] = useState([])
  const genIncarcare = useRef(0)
  const legare = modLegare === 'legare'

  // Load assets BD la deschidere modal
  useEffect(() => {
    if (!open) return
    const g = ++genIncarcare.current   // L24: doar ultima încărcare își aplică rezultatul
    setStep('upload'); setFile(null); setParsedVehicles([]); setAssignments({}); setToast(null); setDiferenteOre([])
    setModLegare('incarca'); setLegaturi([]); setExistingTelem(new Set())
    ;(async () => {
      try {
        const { data, error } = await supabase
          .from('logistica_active')
          .select('id, nr_inmatriculare, marca, model, cod_intern, km_actuali, ore_functionare_actuale, ore_actuale_evogps, vandut, deep_sleep, stare')
          .order('nr_inmatriculare')
        if (error) throw error
        if (g !== genIncarcare.current) return
        setAssetsBD(data || [])
      } catch (e) {
        if (g !== genIncarcare.current) return
        setToast({ type: 'error', msg: 'Eroare load logistica_active: ' + e.message })
      }
      try {
        const rows = await citesteLegaturi(supabase)
        if (g !== genIncarcare.current) return
        setLegaturi(rows.map(l => ({ ...l, tracker_nume: l.tracker?.nume ?? null })))
        setModLegare('legare')
      } catch (e) {
        if (g !== genIncarcare.current) return
        if (esteTabelLipsa(e)) { setModLegare('vechi'); return }
        setModLegare('eroare')
        setToast({ type: 'error', msg: 'Legăturile trackerelor EvoGPS nu s-au putut citi — importul e oprit (reîncearcă): ' + (e.message || e) })
      }
    })()
  }, [open, supabase])

  // Reverse-lookup map: nr_normalized → asset row
  const assetsByNr = useMemo(() => {
    const m = new Map()
    for (const a of assetsBD) {
      if (!a.nr_inmatriculare) continue
      const nrm = normalizeNr(a.nr_inmatriculare)
      if (nrm) m.set(nrm, a)
    }
    return m
  }, [assetsBD])

  // ETAPA 8.5 FIX: detectează conflict de marcă între nume EvoGPS și asset BD
  // Pentru PREFIX match (nume trunchiat), verifică compatibilitatea brand-ului
  // ca să evităm false positives ca „Mercedes AXOR PH 22" → „PH 22 CZZ VOLKSWAGEN"
  const marcaCompatibila = (evogpsName, assetMarca) => {
    if (!evogpsName || !assetMarca) return true // benefit of the doubt când lipsește info
    
    // Primul cuvânt din numele EvoGPS = de obicei marca (Mercedes-Benz / Nissan / Volkswagen)
    const evoFirstWord = String(evogpsName).split(/\s+/)[0].toLowerCase()
      .replace(/-/g, '')  // „mercedes-benz" → „mercedesbenz"
    const bdMarca = String(assetMarca).toLowerCase().replace(/-/g, '').trim()
    
    if (!evoFirstWord || !bdMarca) return true
    
    // Direct match: unul conține pe celălalt
    if (bdMarca.includes(evoFirstWord) || evoFirstWord.includes(bdMarca)) return true
    
    // Sinonime / abrevieri comune ale producătorilor
    const sinonime = {
      mercedesbenz: ['mercedes', 'mb'],
      volkswagen: ['vw', 'volkswagen'],
      man: ['man'],
      iveco: ['iveco'],
      mitsubishi: ['mitsubishi'],
      nissan: ['nissan'],
      renault: ['renault'],
      dacia: ['dacia'],
      ford: ['ford'],
      toyota: ['toyota'],
      skoda: ['skoda', 'škoda'],
      subaru: ['subaru'],
      maserati: ['maserati'],
      bmw: ['bmw'],
      audi: ['audi'],
      opel: ['opel'],
      peugeot: ['peugeot'],
      citroen: ['citroen', 'citroën'],
      hyundai: ['hyundai'],
      kia: ['kia'],
      fiat: ['fiat'],
      caterpillar: ['cat', 'caterpillar'],
      komatsu: ['komatsu'],
      liebherr: ['liebherr'],
      atlascopco: ['atlas', 'atlascopco'],
      pramac: ['pramac'],
      sunward: ['sunward'],
      cummins: ['cummins'],
      jcb: ['jcb'],
      bobcat: ['bobcat'],
    }
    for (const [canonical, vals] of Object.entries(sinonime)) {
      const matchEvo = evoFirstWord === canonical || vals.some(v => evoFirstWord.includes(v) || v.includes(evoFirstWord))
      const matchBd = bdMarca === canonical || vals.some(v => bdMarca.includes(v) || v.includes(bdMarca))
      if (matchEvo && matchBd) return true
    }
    return false
  }

  // Auto-match: pentru fiecare vehicul EvoGPS, găsește asset_id (folosește helperii fuzzy din modul)
  
  // 20270306c: pregătirea importului pe legături (aceleași reguli ca poarta din BD; src/lib/evogpsLegare.js)
  const pregatit = useMemo(() => legare ? pregatesteImport(parsedVehicles, legaturi) : null, [legare, parsedVehicles, legaturi])

  const matchedVehicles = useMemo(() => {
    if (legare && pregatit) {
      const rez = new Map(pregatit.rezumat.map(r => [r.nume, r]))
      return parsedVehicles.map(v => {
        const r = rez.get(v.evogps_name)
        // pe ZI, ca BD (r4 P2): o zi cu mai multe conținute = „nume dublu” (nu se pune pe niciun utilaj); celelalte zile ale numelui normal
        const daysWithStatus = v.days.map(d => {
          const dubla = pregatit.zileDuble.has(`${v.evogps_name}|${d.data}`)
          const l = dubla ? null : legaturaPentru(legaturi, v.evogps_name, d.data)
          return { ...d, nume_dublu: dubla, asset_id_legat: l ? l.asset_id : null,
            is_duplicate: !!l && existingTelem.has(`${l.asset_id}_${d.data}_${v.evogps_name}_${continutZi(d)}`) }
        })
        const ultimLegat = [...daysWithStatus].reverse().find(d => d.asset_id_legat != null)
        const asset = ultimLegat ? (assetsBD.find(a => a.id === ultimLegat.asset_id_legat) || { id: ultimLegat.asset_id_legat }) : null
        return { ...v, asset, matchType: asset ? 'legat' : 'none', conflict: !!r?.numeComun, fuzzy_score: null, daysWithStatus }
      })
    }
    return parsedVehicles.map(v => {
      let asset = null
      let matchType = 'none' // 'exact' | 'prefix' | 'manual' | 'fuzzy' | 'none'
      let conflict = false   // true dacă PREFIX match dar marca incompatibilă
      let fuzzy_score = null
      // Manual override
      if (assignments[v.evogps_name]) {
        asset = assetsBD.find(a => a.id === assignments[v.evogps_name])
        if (asset) matchType = 'manual'
      } else if (v.nr_extracted) {
        // Exact match
        asset = assetsByNr.get(v.nr_extracted)
        if (asset) matchType = 'exact'
        else {
          // Prefix match (pentru nume trunchiate „PH 39 G" → găsește „PH 39 GAZ")
          for (const [nrm, a] of assetsByNr) {
            if (nrm.startsWith(v.nr_extracted)) { asset = a; matchType = 'prefix'; break }
          }
        }
      } else if (!v.has_plate) {
        // Utilaj fără plăcuță (DAILYACTIVITY): fuzzy match pe marca+model+cod
        const { asset: fAsset, score } = fuzzyMatchAsset(v.evogps_name, assetsBD)
        if (fAsset) {
          asset = fAsset
          matchType = 'fuzzy'
          fuzzy_score = score
        }
      }
      // NOU: pentru PREFIX match, verifică conflict marcă
      // EXACT match NU verifică (numărul e match perfect deci sigur OK)
      // MANUAL match e responsabilitatea userului
      if (matchType === 'prefix' && asset) {
        if (!marcaCompatibila(v.evogps_name, asset.marca)) {
          conflict = true
        }
      }
      // Check duplicate per zi
      const daysWithStatus = v.days.map(d => ({
        ...d,
        is_duplicate: asset && !conflict ? existingTelem.has(`${asset.id}_${d.data}`) : false,
      }))
      return { ...v, asset, matchType, conflict, fuzzy_score, daysWithStatus }
    })
  }, [legare, pregatit, legaturi, parsedVehicles, assignments, assetsBD, assetsByNr, existingTelem])

  // „deja în BD”: același tracker, aceeași zi, același conținut (după rotunjirea coloanelor) pe utilajul legăturii
  const dejaInBD = r => existingTelem.has(`${r.asset_id}_${r.data}_${r.raw_data.evogps_name}_${continutZi(r)}`)

  const stats = useMemo(() => {
    const s = { matched: 0, unmatched: 0, conflict: 0, duplicate_days: 0, total_days: 0, new_days: 0, de_legat_days: 0, dublu_days: 0 }
    if (legare && pregatit) {
      // r5 P2: contoarele operației vin din rezultatul DEDUPLICAT al pregătirii (exact ce se trimite); aparițiile din fișier = total_days
      for (const v of matchedVehicles) {
        if (v.conflict) s.conflict++
        if (v.asset) s.matched++
        else if (!v.conflict) s.unmatched++
        s.total_days += v.daysWithStatus.length
      }
      const noi = pregatit.legate.filter(r => !dejaInBD(r)).length
      s.new_days = noi
      s.duplicate_days = pregatit.legate.length - noi
      s.de_legat_days = pregatit.deLegat.length
      s.dublu_days = pregatit.zileDuble.size
      return s
    }
    for (const v of matchedVehicles) {
      if (v.conflict) s.conflict++
      else if (v.asset) s.matched++
      else s.unmatched++
      for (const d of v.daysWithStatus) {
        s.total_days++
        if (d.is_duplicate) s.duplicate_days++
        else if (v.asset && !v.conflict) s.new_days++
      }
    }
    return s
  }, [matchedVehicles, legare, pregatit, existingTelem])

  const handleFileSelect = async (f) => {
    if (!f) return
    if (!/\.xlsx?$/i.test(f.name)) {
      setToast({ type: 'error', msg: 'Numai fișiere .xlsx sau .xls acceptate' })
      return
    }
    if (modLegare === 'incarca' || modLegare === 'eroare') {
      setToast({ type: 'error', msg: modLegare === 'incarca' ? 'Se încarcă legăturile trackerelor EvoGPS — încearcă din nou peste câteva secunde.'
        : 'Legăturile trackerelor EvoGPS nu s-au putut citi — închide și redeschide fereastra.' })
      return
    }
    setFile(f); setParsing(true); setToast(null)
    try {
      const buf = await f.arrayBuffer()
      const vehicles = parseEvoGPSWorkbook(buf)
      if (vehicles.length === 0) throw new Error('Niciun vehicul găsit în fișier. Verifică formatul.')
      setParsedVehicles(vehicles)
      if (legare) {
        // zilele deja în BD pentru ACELAȘI tracker pe utilajul legăturii (un rând vechi al altui tracker pe același utilaj nu oprește ziua: se
        // suprascrie, ca la orice import). Paginat (L23): activ × zile poate depăși 1.000 de rânduri.
        const ids = new Set(), zile = new Set()
        for (const v of vehicles) for (const d of v.days) {
          const l = legaturaPentru(legaturi, v.evogps_name, d.data)
          if (l) { ids.add(l.asset_id); zile.add(d.data) }
        }
        const set = new Set()
        if (ids.size > 0) {
          const existente = await paginareKeyset((ultim, pas) => {
            let q = supabase.from('logistica_telemetrie_zilnica').select('id, asset_id, data, nume:raw_data->>evogps_name, ' + CAMPURI_ZI.join(', '))
              .in('asset_id', [...ids]).in('data', [...zile]).eq('sursa', 'evogps').order('id').limit(pas)
            if (ultim != null) q = q.gt('id', ultim)
            return q
          })
          // „deja în BD” = același tracker, aceeași zi, ACELAȘI conținut; o versiune corectată a zilei se trimite (r1 P2-7)
          existente.forEach(e => set.add(`${e.asset_id}_${e.data}_${e.nume}_${continutZi(e)}`))
        }
        setExistingTelem(set)
        setStep('preview'); setTab('matched')
        return
      }
      // Check existing telemetry pentru aceste asset+date (ETAPA 2: include și utilaje fuzzy matched)
      const assetIds = new Set()
      const dates = new Set()
      for (const v of vehicles) {
        let a = null
        if (v.nr_extracted) {
          a = assetsByNr.get(v.nr_extracted) || [...assetsByNr.values()].find(x => normalizeNr(x.nr_inmatriculare).startsWith(v.nr_extracted))
        } else if (!v.has_plate) {
          // Utilaj fără plăcuță - fuzzy match pe marca+model
          const { asset: fAsset } = fuzzyMatchAsset(v.evogps_name, assetsBD)
          if (fAsset) a = fAsset
        }
        if (a) assetIds.add(a.id)
        for (const d of v.days) dates.add(d.data)
      }
      if (assetIds.size > 0 && dates.size > 0) {
        const { data: existing } = await supabase
          .from('logistica_telemetrie_zilnica')
          .select('asset_id, data')
          .in('asset_id', [...assetIds])
          .in('data', [...dates])
          .eq('sursa', 'evogps')
        const set = new Set()
        ;(existing || []).forEach(e => set.add(`${e.asset_id}_${e.data}`))
        setExistingTelem(set)
      }
      setStep('preview'); setTab('matched')
    } catch (e) {
      console.error('Parse EvoGPS err:', e)
      setToast({ type: 'error', msg: 'Eroare parsing: ' + e.message })
    } finally {
      setParsing(false)
    }
  }

  const onDrop = (e) => {
    e.preventDefault(); setDragOver(false)
    const f = e.dataTransfer?.files?.[0]
    if (f) handleFileSelect(f)
  }

  const executeImport = async () => {
    if (!profile?.is_owner && !['superadmin', 'admin_logistica'].includes(profile?.role)) {
      setToast({ type: 'error', msg: 'Acces interzis - doar admin logistică sau owner pot importa.' })
      return
    }
    if (importing) return   // o singură trimitere odată (dublu click)
    if (legare && pregatit) {
      // 20270306c: utilajul fiecărui rând = legătura zilei; zilele nelegate se trimit fără utilaj (BD le păstrează „de legat”); numele comune
      // într-o singură cerere (BD le vede în aceeași tranzacție și marchează ziua „nume dublu”). Ordinea: activ crescător (lock-urile ca la FleetLink).
      const acum = new Date().toISOString()
      const fix = r => ({ ...r, raw_data: { evogps_name: r.raw_data.evogps_name, file: file?.name || null, imported_at: acum } })
      const legate = pregatit.legate.filter(r => !dejaInBD(r)).map(fix)
      const deLegat = pregatit.deLegat.map(fix)
      const dubluri = pregatit.dubluri.map(fix)
      if (legate.length + deLegat.length + dubluri.length === 0) {
        setToast({ type: 'warn', msg: 'Nimic de importat - zilele trackerelor legate sunt deja în BD.' })
        return
      }
      setImporting(true)
      let trimise = 0, scrise = 0
      const assetScrise = new Set()
      try {
        const ord = (a, b) => ((a.asset_id ?? Infinity) - (b.asset_id ?? Infinity)) || String(a.data).localeCompare(String(b.data))
        const toate = [...legate, ...deLegat].sort(ord)
        for (let i = 0; i < toate.length; i += 500) {
          // BD întoarce DOAR rândurile scrise pe un utilaj (cele fără legătură în ziua lor rămân „de legat” și nu se întorc): rezultatul real,
          // nu estimarea din previzualizare (o legătură se poate închide între timp) (r1 P2-7)
          const { data: scr, error } = await supabase.from('logistica_telemetrie_zilnica')
            .upsert(toate.slice(i, i + 500), { onConflict: 'asset_id,data,sursa', ignoreDuplicates: false }).select('id, asset_id')
          if (error) throw error
          trimise += Math.min(500, toate.length - i)
          scrise += (scr || []).length; (scr || []).forEach(x => assetScrise.add(x.asset_id))
        }
        if (dubluri.length) {
          const { data: scr, error } = await supabase.from('logistica_telemetrie_zilnica')
            .upsert(dubluri, { onConflict: 'asset_id,data,sursa', ignoreDuplicates: false }).select('id, asset_id')
          if (error) throw error
          trimise += dubluri.length
          scrise += (scr || []).length; (scr || []).forEach(x => assetScrise.add(x.asset_id))
        }
        setToast({ type: 'success', msg: `✓ ${trimise} zile trimise: ${scrise} scrise pe utilaje (după legăturile trackerelor), ${trimise - scrise} păstrate „de legat” / nume comun.`
          + ' Trackerele nelegate: Logistică → 🔗 Trackere EvoGPS.' })
        try {
          const assetIds = [...assetScrise]
          const dates = legate.map(r => r.data).sort()
          if (assetIds.length > 0) {
            const { data: diferente, error: difErr } = await supabase.rpc('fn_check_diferenta_ore_bord_evogps', {
              p_asset_ids: assetIds, p_data_from: dates[0], p_data_to: dates[dates.length - 1], p_prag_ore: 20 })
            if (!difErr && diferente && diferente.length > 0) setDiferenteOre(diferente)
          }
        } catch (difCheckErr) {
          console.warn('[ImportEvoGPS] Verificare diferențe ore eșuată (non-critică):', difCheckErr)
        }
        setStep('done')
        onSuccess && onSuccess(scrise)
      } catch (e) {
        console.error('Import err:', e)
        // L05: o parte poate fi deja salvată; retrimiterea aceluiași fișier e sigură (aceeași zi = aceeași primire, upsert pe utilaj + zi)
        setToast({ type: 'error', msg: `Eroare la import (${trimise} rânduri trimise înainte de eroare; retrimiterea aceluiași fișier e sigură): ` + e.message })
      } finally {
        setImporting(false)
      }
      return
    }
    const rows = []
    for (const v of matchedVehicles) {
      if (!v.asset) continue
      if (v.conflict) continue   // ETAPA 8.5 FIX: skip match-uri cu conflict de marcă (PREFIX dubios)
      for (const d of v.daysWithStatus) {
        if (d.is_duplicate) continue
        rows.push({
          asset_id: v.asset.id,
          data: d.data,
          ora_inceput: d.ora_inceput,
          ora_sfarsit: d.ora_sfarsit,
          timp_miscare_secunde: d.timp_miscare_secunde,
          timp_stationare_secunde: d.timp_stationare_secunde,
          timp_total_secunde: d.timp_total_secunde,
          total_km_zi: d.total_km_zi,
          km_sfarsit_zi: d.km_sfarsit_zi,
          viteza_maxima_kmh: d.viteza_maxima_kmh,
          consum_total_normat_l: d.consum_total_normat_l,
          ore_motor_secunde: d.ore_motor_secunde,
          sursa: 'evogps',
          raw_data: { evogps_name: v.evogps_name, file: file?.name, imported_at: new Date().toISOString() },
        })
      }
    }
    if (rows.length === 0) {
      setToast({ type: 'warn', msg: 'Nimic de importat - toate datele sunt deja în BD sau nu au match.' })
      return
    }
    setImporting(true)
    try {
      // ETAPA 8.5 FIX: dedup în memorie pe (asset_id, data, sursa) - păstrez ultima ocurență
      // Asta protejează contra XLSX cu același vehicul detectat de 2x pentru aceeași zi
      const dedupMap = new Map()
      for (const r of rows) {
        const key = `${r.asset_id}|${r.data}|${r.sursa || 'evogps'}`
        dedupMap.set(key, r)  // ultima ocurență câștigă
      }
      // 18.12.2026 (FleetLink #1443): ordinea crescătoare după activ (apoi zi) = ordinea în care trigger-ul de ore blochează activele;
      // sincronizarea FleetLink le blochează la fel (id crescător), deci cele două nu se pot bloca reciproc (deadlock)
      const dedupedRows = Array.from(dedupMap.values())
        .sort((a, b) => (Number(a.asset_id) - Number(b.asset_id)) || String(a.data).localeCompare(String(b.data)))
      const dupCount = rows.length - dedupedRows.length
      if (dupCount > 0) {
        console.warn(`[ImportEvoGPS] ${dupCount} duplicate eliminate din ${rows.length} rânduri`)
      }
      
      // Upsert în chunks de 500 (limite Supabase) - ON CONFLICT face UPDATE in loc de eroare
      const chunkSize = 500
      let inserted = 0
      for (let i = 0; i < dedupedRows.length; i += chunkSize) {
        const chunk = dedupedRows.slice(i, i + chunkSize)
        const { error } = await supabase
          .from('logistica_telemetrie_zilnica')
          .upsert(chunk, { onConflict: 'asset_id,data,sursa', ignoreDuplicates: false })
        if (error) throw error
        inserted += chunk.length
      }
      const msgSuffix = dupCount > 0 ? ` (${dupCount} duplicate eliminate)` : ''
      setToast({ type: 'success', msg: `✓ Importate ${inserted} înregistrări telemetrie din ${stats.matched} vehicule${msgSuffix}. km_actuali actualizat automat prin trigger.` })
      
      // ETAPA 2 (22.05.2026): după import, verific diferențele ore bord vs EvoGPS
      // Apel RPC SECURITY DEFINER care creează notificări automat + returnează lista
      try {
        const assetIds = [...new Set(dedupedRows.map(r => r.asset_id))]
        const dates = dedupedRows.map(r => r.data).sort()
        const dataFrom = dates[0]
        const dataTo = dates[dates.length - 1]
        if (assetIds.length > 0 && dataFrom && dataTo) {
          const { data: diferente, error: difErr } = await supabase
            .rpc('fn_check_diferenta_ore_bord_evogps', { 
              p_asset_ids: assetIds, 
              p_data_from: dataFrom, 
              p_data_to: dataTo, 
              p_prag_ore: 20 
            })
          if (!difErr && diferente && diferente.length > 0) {
            setDiferenteOre(diferente)
            console.warn(`[ImportEvoGPS] ${diferente.length} utilaje cu diferență ore > 20h — notificări create automat.`)
          }
        }
      } catch (difCheckErr) {
        console.warn('[ImportEvoGPS] Verificare diferențe ore eșuată (non-critică):', difCheckErr)
      }
      
      setStep('done')
      onSuccess && onSuccess(inserted)
    } catch (e) {
      console.error('Import err:', e)
      setToast({ type: 'error', msg: 'Eroare la import: ' + e.message })
    } finally {
      setImporting(false)
    }
  }

  if (!open) return null

  // Fallback theme dacă App.jsx nu pasează G/S
  const colors = G || { card: '#161B22', text: '#E6EDF3', muted: '#8B949E', border: '#30363D', green: '#3FB950', red: '#F85149', blue: '#58A6FF', orange: '#FF9F40' }
  const card = { background: colors.card, color: colors.text, borderRadius: 8, border: `1px solid ${colors.border}` }
  const btnP = { background: colors.blue, color: '#fff', border: 'none', borderRadius: 6, padding: '8px 14px', cursor: 'pointer', fontSize: 13, fontWeight: 700 }
  const btnS = { background: 'transparent', color: colors.muted, border: `1px solid ${colors.border}`, borderRadius: 6, padding: '8px 14px', cursor: 'pointer', fontSize: 13 }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.85)', zIndex: 250, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ ...card, width: '95vw', maxWidth: 1100, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        {/* Header */}
        <div style={{ padding: '14px 20px', borderBottom: `1px solid ${colors.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800, color: colors.text }}>
              {expectedType === 'masini' ? '🚗 Import KM mașini' : expectedType === 'utilaje' ? '🏗️ Import ore utilaje' : '🛰️ Import telemetrie EvoGPS'}
            </div>
            <div style={{ fontSize: 11, color: colors.muted, marginTop: 2 }}>
              {expectedType === 'masini' 
                ? 'Pentru autoturisme, autoutilitare, camioane — raport „Foaie de activitate zilnică" (cu plăcuțe înmatriculare)'
                : expectedType === 'utilaje'
                ? 'Pentru excavatoare, buldozere, generatoare — raport „DAILYACTIVITY" (cu nume utilaj, fără plăcuțe)'
                : 'Descarcă raportul din EvoGPS Rapoarte și importă aici (XLSX)'}
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: colors.muted, cursor: 'pointer', fontSize: 22 }}>✕</button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 20 }}>
          {toast && (
            <div style={{
              padding: 12, borderRadius: 6, marginBottom: 14, fontSize: 13,
              background: toast.type === 'error' ? '#3D1A1A' : toast.type === 'success' ? '#1A3D1A' : '#3D3A1A',
              border: `1px solid ${toast.type === 'error' ? colors.red : toast.type === 'success' ? colors.green : colors.orange}66`,
              color: toast.type === 'error' ? colors.red : toast.type === 'success' ? colors.green : colors.orange,
            }}>
              {toast.msg}
            </div>
          )}

          {/* STEP UPLOAD */}
          {step === 'upload' && (
            <div>
              <div
                onDragOver={e => { e.preventDefault(); setDragOver(true) }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onDrop}
                onClick={() => fileRef.current?.click()}
                style={{
                  border: `2px dashed ${dragOver ? colors.blue : colors.border}`,
                  borderRadius: 12, padding: 60, textAlign: 'center', cursor: 'pointer',
                  background: dragOver ? colors.blue + '11' : 'transparent', transition: 'all .2s',
                }}>
                <div style={{ fontSize: 48, marginBottom: 12 }}>📂</div>
                <div style={{ fontSize: 15, color: colors.text, fontWeight: 600, marginBottom: 6 }}>
                  {parsing ? '⏳ Procesare...' : 'Drag&drop XLSX EvoGPS aici sau click pentru selectare'}
                </div>
                <div style={{ fontSize: 12, color: colors.muted }}>
                  Raport „Foaie de activitate zilnica" exportat din EvoGPS Rapoarte → Excel
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.xls"
                  style={{ display: 'none' }}
                  onChange={e => handleFileSelect(e.target.files?.[0])}
                />
              </div>
              <div style={{ marginTop: 18, fontSize: 12, color: colors.muted, lineHeight: 1.6 }}>
                <strong style={{ color: colors.text }}>💡 Cum obții fișierul:</strong>
                <ol style={{ marginTop: 6, paddingLeft: 20 }}>
                  <li>EvoGPS → Rapoarte → <strong style={{ color: colors.text }}>Foaie de activitate zilnica</strong></li>
                  <li>Selectează perioada dorită + grup vehicule</li>
                  <li>Click <strong style={{ color: colors.text }}>View Report</strong></li>
                  <li>Click iconul Export → <strong style={{ color: colors.text }}>Excel</strong></li>
                  <li>Drag fișierul aici sau click pentru selectare</li>
                </ol>
              </div>
            </div>
          )}

          {/* STEP PREVIEW */}
          {step === 'preview' && (
            <div>
              {/* Stats - 5 carduri (am adăugat Conflict marcă) */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10, marginBottom: 16 }}>
                <StatBox title={legare ? '🔗 Legate' : '✓ Match auto'} value={stats.matched} sub={legare ? 'trackere cu legătură' : 'vehicule'} color={colors.green} colors={colors} />
                <StatBox title={legare ? '🚨 Nume comun' : '🚨 Conflict marcă'} value={stats.conflict} sub={legare ? 'mai multe trackere, același nume' : 'dubios — nu se importă'} color={colors.red} colors={colors} />
                <StatBox title={legare ? '⚠ De legat' : '⚠ Nematche'} value={stats.unmatched} sub={legare ? `trackere · ${stats.de_legat_days} zile păstrate` : 'vehicule'} color={colors.orange} colors={colors} />
                <StatBox title="📅 Total zile" value={stats.total_days} sub={`${stats.new_days} noi · ${stats.duplicate_days} duplicate`} color={colors.blue} colors={colors} />
                <StatBox title="📁 Fișier" value={file?.name?.slice(0, 14) || '-'} sub={`${(file?.size / 1024).toFixed(0)} KB`} color={colors.muted} colors={colors} />
              </div>

              {legare && (
                <div style={{ padding: '10px 14px', borderRadius: 6, marginBottom: 12, background: colors.blue + '15', border: `1px solid ${colors.blue}55`, color: colors.text, fontSize: 12, lineHeight: 1.5 }}>
                  🔗 Utilajul fiecărei zile vine din <strong>legătura trackerului</strong> (Logistică → 🔗 Trackere EvoGPS), nu din numele din fișier.
                  Zilele trackerelor nelegate <strong>nu se pun pe niciun utilaj</strong>: se păstrează „de legat” și intră pe utilaj când trackerul e legat (cu dovadă).
                </div>
              )}
              {/* Alertă vizibilă dacă există conflicte */}
              {legare && stats.conflict > 0 && (
                <div style={{ padding: '10px 14px', borderRadius: 6, marginBottom: 12, background: colors.red + '15', border: `1px solid ${colors.red}55`, color: colors.red, fontSize: 12, lineHeight: 1.5 }}>
                  🚨 <strong>{stats.conflict} nume de tracker apar pe mai multe tabele cu date diferite în aceeași zi</strong> (mai multe trackere cu același nume).
                  Zilele lor se marchează „nume dublu” și <strong>nu se pun pe niciun utilaj</strong>. Soluție: în EvoGPS dați fiecărui tracker un nume unic (ex. cu numărul de inventar).
                </div>
              )}
              {!legare && stats.conflict > 0 && (
                <div style={{
                  padding: '10px 14px', borderRadius: 6, marginBottom: 12,
                  background: colors.red + '15', border: `1px solid ${colors.red}55`,
                  color: colors.red, fontSize: 12, lineHeight: 1.5,
                }}>
                  🚨 <strong>{stats.conflict} vehicule au match dubios</strong> — numele EvoGPS e trunchiat (ex: „PH 22") și parser-ul l-a asociat cu PRIMA placă din BD care începe cu acel pattern, dar <strong>marca nu coincide</strong>. <strong>Aceste vehicule NU se vor importa</strong>. Recomandare: în EvoGPS modifică numele complet (ex: „Mercedes AXOR PH 22 ABC"), apoi re-export și re-import.
                </div>
              )}

              {/* Warning dacă tipul detectat NU corespunde celui așteptat (ETAPA 2 — 22.05.2026) */}
              {expectedType && (() => {
                const withPlate = parsedVehicles.filter(v => v.has_plate).length
                const withoutPlate = parsedVehicles.filter(v => !v.has_plate).length
                const total = withPlate + withoutPlate
                if (total === 0) return null
                const isMostlyMasini = withPlate > withoutPlate
                const isMostlyUtilaje = withoutPlate > withPlate
                const mismatch = (expectedType === 'masini' && isMostlyUtilaje) || (expectedType === 'utilaje' && isMostlyMasini)
                if (mismatch) {
                  return (
                    <div style={{
                      padding: '10px 14px', borderRadius: 6, marginBottom: 12,
                      background: colors.orange + '15', border: `1px solid ${colors.orange}88`,
                      color: colors.orange, fontSize: 12, lineHeight: 1.5,
                    }}>
                      ⚠️ <strong>Atenție — raport posibil greșit:</strong> ai apăsat butonul <strong>{expectedType === 'masini' ? '🚗 Import KM mașini' : '🏗️ Import ore utilaje'}</strong>, dar fișierul conține majoritar {isMostlyUtilaje ? `${withoutPlate} utilaje (fără plăcuțe) și doar ${withPlate} mașini` : `${withPlate} mașini (cu plăcuțe) și doar ${withoutPlate} utilaje`}. Verifică să fie raportul corect din portalul EvoGPS. Importul va merge oricum (parserul tratează ambele tipuri), dar e mai bine să eviți confuzia.
                    </div>
                  )
                }
                return null
              })()}

              {/* Tabs - 4 acum (am adăugat conflict) */}
              <div style={{ display: 'flex', gap: 0, borderBottom: `1px solid ${colors.border}`, marginBottom: 12, flexWrap: 'wrap' }}>
                {['matched', 'conflict', 'unmatched', 'duplicate'].map(t => {
                  const labels = legare ? { matched: '🔗 Legate', conflict: '🚨 Nume comun', unmatched: '⚠ De legat', duplicate: '🔁 Duplicate' }
                    : { matched: '✓ Matched', conflict: '🚨 Conflict marcă', unmatched: '⚠ Nematche', duplicate: '🔁 Duplicate' }
                  const counts = { matched: stats.matched, conflict: stats.conflict, unmatched: stats.unmatched, duplicate: stats.duplicate_days }
                  const tabColor = { matched: colors.green, conflict: colors.red, unmatched: colors.orange, duplicate: colors.muted }
                  return (
                    <button key={t} onClick={() => setTab(t)} style={{
                      background: 'none', border: 'none', padding: '10px 16px', cursor: 'pointer',
                      color: tab === t ? colors.text : (counts[t] > 0 ? tabColor[t] : colors.muted), 
                      fontWeight: tab === t ? 700 : 400,
                      borderBottom: `2px solid ${tab === t ? colors.blue : 'transparent'}`, fontSize: 13,
                    }}>
                      {labels[t]} ({counts[t]})
                    </button>
                  )
                })}
              </div>

              {/* Tab content */}
              {tab === 'matched' && (
                <VehiclesTable
                  vehicles={matchedVehicles.filter(v => v.asset && (legare || !v.conflict))}
                  colors={colors}
                  showDays
                />
              )}
              {tab === 'conflict' && (legare
                ? <ListaFaraUtilaj vehicles={matchedVehicles.filter(v => v.conflict)} colors={colors}
                    text="Aceste nume apar pe mai multe tabele din fișier cu date diferite în ACEEAȘI zi: sunt mai multe trackere cu același nume. Doar zilele cu date diferite se marchează „nume dublu” și nu se pun pe niciun utilaj; celelalte zile ale numelui se tratează normal (vezi fila Legate / De legat). În EvoGPS dați fiecărui tracker un nume unic." />
                : <ConflictTable
                  vehicles={matchedVehicles.filter(v => v.conflict)}
                  assets={assetsBD}
                  assignments={assignments}
                  setAssignments={setAssignments}
                  colors={colors}
                />
              )}
              {tab === 'unmatched' && (legare
                ? <ListaFaraUtilaj vehicles={matchedVehicles.filter(v => !v.asset && !v.conflict)} colors={colors}
                    text="Aceste trackere nu sunt legate de niciun utilaj în zilele din fișier. Zilele lor se păstrează „de legat” (nu se pun pe niciun utilaj și nu se ghicește după nume) și intră pe utilaj când trackerul e legat, cu dovadă, din Logistică → 🔗 Trackere EvoGPS." />
                : <UnmatchedTable
                  vehicles={matchedVehicles.filter(v => !v.asset)}
                  assets={assetsBD}
                  assignments={assignments}
                  setAssignments={setAssignments}
                  colors={colors}
                />
              )}
              {tab === 'duplicate' && (
                <DuplicatesTable
                  vehicles={matchedVehicles.filter(v => v.asset && !v.conflict && v.daysWithStatus.some(d => d.is_duplicate))}
                  colors={colors}
                />
              )}
            </div>
          )}

          {/* STEP DONE - cu raport vehicule fără GPS */}
          {step === 'done' && (
            <DoneReport 
              matchedVehicles={matchedVehicles}
              assetsBD={assetsBD}
              colors={colors}
              fileSize={file?.size}
              diferenteOre={diferenteOre}
              legare={legare}
            />
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: '12px 20px', borderTop: `1px solid ${colors.border}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: 11, color: colors.muted }}>
            {step === 'preview' && `${stats.new_days} înregistrări noi vor fi adăugate` + (legare && stats.de_legat_days > 0 ? ` · ${stats.de_legat_days} zile se păstrează „de legat”` : '') + (legare && stats.dublu_days > 0 ? ` · ${stats.dublu_days} zile cu nume dublu (nu se pun pe utilaje)` : '')}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {step === 'preview' && (
              <button onClick={() => { setStep('upload'); setFile(null); setParsedVehicles([]) }} style={btnS}>← Înapoi</button>
            )}
            <button onClick={onClose} style={btnS}>{step === 'done' ? 'Închide' : 'Anulează'}</button>
            {step === 'preview' && (stats.new_days > 0 || (legare && stats.de_legat_days + stats.dublu_days > 0)) && (
              <button onClick={executeImport} disabled={importing} style={{ ...btnP, background: colors.green, opacity: importing ? .5 : 1 }}>
                {importing ? '⏳ Import...' : legare ? `📥 Importă ${stats.new_days} zile (+ ${stats.de_legat_days + stats.dublu_days} păstrate în jurnal)` : `📥 Importă ${stats.new_days} înregistrări`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// === SUB-COMPONENTE ===

function StatBox({ title, value, sub, color, colors }) {
  return (
    <div style={{ background: '#1C2128', padding: 12, borderRadius: 8, border: `1px solid ${colors.border}` }}>
      <div style={{ fontSize: 10, color: colors.muted, marginBottom: 4 }}>{title}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color }}>{value}</div>
      <div style={{ fontSize: 10, color: colors.muted, marginTop: 2 }}>{sub}</div>
    </div>
  )
}

function VehiclesTable({ vehicles, colors, showDays }) {
  const [expanded, setExpanded] = useState(new Set())
  if (vehicles.length === 0) return <div style={{ color: colors.muted, fontSize: 13, padding: 20, textAlign: 'center' }}>Niciun vehicul aici.</div>
  return (
    <div style={{ maxHeight: '50vh', overflowY: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <thead style={{ position: 'sticky', top: 0, background: '#1C2128', zIndex: 1 }}>
          <tr style={{ borderBottom: `1px solid ${colors.border}` }}>
            <th style={{ padding: 8, textAlign: 'left', color: colors.muted, fontSize: 11 }}>EvoGPS</th>
            <th style={{ padding: 8, textAlign: 'left', color: colors.muted, fontSize: 11 }}>→ Match BD</th>
            <th style={{ padding: 8, textAlign: 'left', color: colors.muted, fontSize: 11 }}>Tip</th>
            <th style={{ padding: 8, textAlign: 'center', color: colors.muted, fontSize: 11 }}>Zile noi</th>
            <th style={{ padding: 8, textAlign: 'center', color: colors.muted, fontSize: 11 }}>Total km</th>
            <th style={{ padding: 8, textAlign: 'center', color: colors.muted, fontSize: 11 }}>Ultim km</th>
            <th style={{ padding: 8, color: colors.muted, fontSize: 11 }}></th>
          </tr>
        </thead>
        <tbody>
          {vehicles.map((v, i) => {
            const newDays = v.daysWithStatus.filter(d => !d.is_duplicate)
            const totalKm = newDays.reduce((s, d) => s + (d.total_km_zi || 0), 0)
            const lastKm = Math.max(...v.daysWithStatus.map(d => d.km_sfarsit_zi || 0))
            const isExp = expanded.has(v.evogps_name)
            return (
              <>
                <tr key={i} style={{ borderBottom: `1px solid ${colors.border}33` }}>
                  <td style={{ padding: 8, color: colors.text }}>{v.evogps_name}</td>
                  <td style={{ padding: 8, color: colors.green }}>{v.asset?.nr_inmatriculare} <span style={{ color: colors.muted, fontSize: 10 }}>· {v.asset?.marca}</span></td>
                  <td style={{ padding: 8, fontSize: 10 }}>
                    <span style={{
                      padding: '2px 6px', borderRadius: 4,
                      background: v.matchType === 'exact' ? colors.green + '22' : v.matchType === 'prefix' ? colors.orange + '22' : colors.blue + '22',
                      color: v.matchType === 'exact' ? colors.green : v.matchType === 'prefix' ? colors.orange : colors.blue,
                    }}>
                      {v.matchType === 'legat' ? 'LEGAT' : v.matchType === 'exact' ? 'EXACT' : v.matchType === 'prefix' ? 'PREFIX' : 'MANUAL'}
                    </span>
                  </td>
                  <td style={{ padding: 8, textAlign: 'center', color: colors.text, fontWeight: 700 }}>{newDays.length}</td>
                  <td style={{ padding: 8, textAlign: 'center', color: colors.text }}>{totalKm.toFixed(1)}</td>
                  <td style={{ padding: 8, textAlign: 'center', color: colors.blue, fontWeight: 700 }}>{lastKm > 0 ? lastKm.toFixed(0) : '-'}</td>
                  <td style={{ padding: 8 }}>
                    <button onClick={() => {
                      const ns = new Set(expanded)
                      if (isExp) ns.delete(v.evogps_name); else ns.add(v.evogps_name)
                      setExpanded(ns)
                    }} style={{ background: 'none', border: `1px solid ${colors.border}`, color: colors.muted, padding: '3px 8px', borderRadius: 4, cursor: 'pointer', fontSize: 11 }}>
                      {isExp ? '▲' : '▼'}
                    </button>
                  </td>
                </tr>
                {isExp && (
                  <tr>
                    <td colSpan={7} style={{ padding: 0, background: '#0D1117' }}>
                      <div style={{ padding: 10 }}>
                        <table style={{ width: '100%', fontSize: 11 }}>
                          <thead>
                            <tr style={{ color: colors.muted }}>
                              <th style={{ padding: 4, textAlign: 'left' }}>Data</th>
                              <th style={{ padding: 4, textAlign: 'left' }}>Pornire</th>
                              <th style={{ padding: 4, textAlign: 'left' }}>Oprire</th>
                              <th style={{ padding: 4, textAlign: 'right' }}>Km zi</th>
                              <th style={{ padding: 4, textAlign: 'right' }}>Kilometraj</th>
                              <th style={{ padding: 4, textAlign: 'right' }}>Vit max</th>
                              <th style={{ padding: 4, textAlign: 'right' }}>Consum</th>
                              <th style={{ padding: 4 }}>Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {v.daysWithStatus.map((d, j) => (
                              <tr key={j} style={{ opacity: d.is_duplicate ? .5 : 1 }}>
                                <td style={{ padding: 4, color: colors.text }}>{d.data}</td>
                                <td style={{ padding: 4, color: colors.muted }}>{d.ora_inceput || '-'}</td>
                                <td style={{ padding: 4, color: colors.muted }}>{d.ora_sfarsit || '-'}</td>
                                <td style={{ padding: 4, textAlign: 'right', color: colors.text }}>{d.total_km_zi?.toFixed(1) || '-'}</td>
                                <td style={{ padding: 4, textAlign: 'right', color: colors.blue }}>{d.km_sfarsit_zi?.toFixed(0) || '-'}</td>
                                <td style={{ padding: 4, textAlign: 'right', color: colors.muted }}>{d.viteza_maxima_kmh || '-'}</td>
                                <td style={{ padding: 4, textAlign: 'right', color: colors.muted }}>{d.consum_total_normat_l?.toFixed(2) || '-'}L</td>
                                <td style={{ padding: 4, fontSize: 10, color: d.is_duplicate ? colors.muted : colors.green }}>
                                  {d.nume_dublu ? '🚨 NUME DUBLU' : d.is_duplicate ? '🔁 DUP' : d.asset_id_legat === null ? '⏸ DE LEGAT' : '✓ NEW'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </td>
                  </tr>
                )}
              </>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function UnmatchedTable({ vehicles, assets, assignments, setAssignments, colors }) {
  if (vehicles.length === 0) return <div style={{ color: colors.green, fontSize: 13, padding: 20, textAlign: 'center' }}>✓ Toate vehiculele au match automat.</div>
  return (
    <div style={{ maxHeight: '50vh', overflowY: 'auto' }}>
      <div style={{ fontSize: 12, color: colors.muted, marginBottom: 10, lineHeight: 1.5 }}>
        Vehiculele de mai jos nu au putut fi identificate automat (numele EvoGPS poate fi trunchiat sau format necunoscut). Selectează manual din BD:
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <thead style={{ position: 'sticky', top: 0, background: '#1C2128' }}>
          <tr style={{ borderBottom: `1px solid ${colors.border}` }}>
            <th style={{ padding: 8, textAlign: 'left', color: colors.muted }}>Nume EvoGPS</th>
            <th style={{ padding: 8, textAlign: 'left', color: colors.muted }}>Nr extras</th>
            <th style={{ padding: 8, textAlign: 'left', color: colors.muted }}>Asignează din BD</th>
            <th style={{ padding: 8, textAlign: 'center', color: colors.muted }}>Zile</th>
          </tr>
        </thead>
        <tbody>
          {vehicles.map((v, i) => (
            <tr key={i} style={{ borderBottom: `1px solid ${colors.border}33` }}>
              <td style={{ padding: 8, color: colors.text }}>{v.evogps_name}</td>
              <td style={{ padding: 8, color: colors.orange, fontFamily: 'monospace' }}>{v.nr_extracted || '(necunoscut)'}</td>
              <td style={{ padding: 8 }}>
                <select
                  value={assignments[v.evogps_name] || ''}
                  onChange={e => setAssignments({ ...assignments, [v.evogps_name]: Number(e.target.value) || null })}
                  style={{ background: '#0D1117', color: colors.text, border: `1px solid ${colors.border}`, padding: '4px 8px', borderRadius: 4, fontSize: 12, minWidth: 280 }}
                >
                  <option value="">— Selectează vehicul —</option>
                  {assets.filter(a => !a.vandut).map(a => (
                    <option key={a.id} value={a.id}>{a.nr_inmatriculare} · {a.marca} {a.model?.slice(0, 30)}</option>
                  ))}
                </select>
              </td>
              <td style={{ padding: 8, textAlign: 'center', color: colors.text, fontWeight: 700 }}>{v.total_days}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// 20270306c: trackerele fără utilaj în import (de legat / nume comun) — doar listă, fără alegere de utilaj aici (legarea cere dovadă și se
// face din Logistică → 🔗 Trackere EvoGPS)
function ListaFaraUtilaj({ vehicles, colors, text }) {
  return (
    <div style={{ maxHeight: '50vh', overflowY: 'auto' }}>
      <div style={{ fontSize: 12, color: colors.muted, marginBottom: 10, lineHeight: 1.5 }}>{text}</div>
      {vehicles.length === 0
        ? <div style={{ color: colors.green, fontSize: 13, padding: 20, textAlign: 'center' }}>✓ Niciunul.</div>
        : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead style={{ position: 'sticky', top: 0, background: '#1C2128' }}>
              <tr style={{ borderBottom: `1px solid ${colors.border}` }}>
                <th style={{ padding: 8, textAlign: 'left', color: colors.muted }}>Nume tracker (exact, din fișier)</th>
                <th style={{ padding: 8, textAlign: 'center', color: colors.muted }}>Zile</th>
              </tr>
            </thead>
            <tbody>
              {vehicles.map((v, i) => (
                <tr key={i} style={{ borderBottom: `1px solid ${colors.border}33` }}>
                  <td style={{ padding: 8, color: colors.text, fontFamily: 'monospace', whiteSpace: 'pre' }}>{v.evogps_name}</td>
                  <td style={{ padding: 8, textAlign: 'center', color: colors.text, fontWeight: 700 }}>{v.total_days}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </div>
  )
}

function DuplicatesTable({ vehicles, colors }) {
  if (vehicles.length === 0) return <div style={{ color: colors.muted, fontSize: 13, padding: 20, textAlign: 'center' }}>Niciun duplicat — toate zilele vor fi inserate.</div>
  return (
    <div style={{ maxHeight: '50vh', overflowY: 'auto' }}>
      <div style={{ fontSize: 12, color: colors.muted, marginBottom: 10, lineHeight: 1.5 }}>
        Aceste zile sunt deja în BD pentru aceste vehicule (sursa: evogps). Vor fi <strong>SĂRITE</strong> la import:
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <thead><tr style={{ borderBottom: `1px solid ${colors.border}` }}>
          <th style={{ padding: 8, textAlign: 'left', color: colors.muted }}>Vehicul</th>
          <th style={{ padding: 8, textAlign: 'left', color: colors.muted }}>Zile duplicate</th>
        </tr></thead>
        <tbody>
          {vehicles.map((v, i) => {
            const dups = v.daysWithStatus.filter(d => d.is_duplicate)
            return (
              <tr key={i} style={{ borderBottom: `1px solid ${colors.border}33` }}>
                <td style={{ padding: 8, color: colors.text }}>{v.asset?.nr_inmatriculare} · <span style={{ color: colors.muted }}>{v.evogps_name}</span></td>
                <td style={{ padding: 8, color: colors.muted }}>{dups.map(d => d.data).join(', ')}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function ConflictTable({ vehicles, assets, assignments, setAssignments, colors }) {
  if (vehicles.length === 0) return <div style={{ color: colors.green, fontSize: 13, padding: 20, textAlign: 'center' }}>✓ Niciun conflict de marcă — toate match-urile sunt sigure.</div>
  return (
    <div style={{ maxHeight: '50vh', overflowY: 'auto' }}>
      <div style={{ fontSize: 12, color: colors.muted, marginBottom: 10, lineHeight: 1.5, padding: 10, background: colors.red + '11', borderRadius: 6, border: `1px solid ${colors.red}33` }}>
        🚨 Aceste vehicule au numele EvoGPS <strong>trunchiat</strong> (ex: „Mercedes AXOR PH 22"). Parser-ul a găsit un vehicul în BD care începe cu acel pattern (ex: „PH 22 CZZ"), dar <strong>marca diferă</strong>. <strong>NU se vor importa</strong>. Soluție: în EvoGPS modifică numele vehiculului să fie complet (ex: „Mercedes AXOR PH 22 ABC"), apoi re-export și re-import. Sau asignează manual aici dacă match-ul e totuși corect.
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <thead style={{ position: 'sticky', top: 0, background: '#1C2128' }}>
          <tr style={{ borderBottom: `1px solid ${colors.border}` }}>
            <th style={{ padding: 8, textAlign: 'left', color: colors.muted }}>Nume EvoGPS</th>
            <th style={{ padding: 8, textAlign: 'left', color: colors.muted }}>Nr extras</th>
            <th style={{ padding: 8, textAlign: 'left', color: colors.muted }}>Match dubios BD</th>
            <th style={{ padding: 8, textAlign: 'left', color: colors.muted }}>Corectare manuală</th>
            <th style={{ padding: 8, textAlign: 'center', color: colors.muted }}>Zile</th>
          </tr>
        </thead>
        <tbody>
          {vehicles.map((v, i) => (
            <tr key={i} style={{ borderBottom: `1px solid ${colors.border}33` }}>
              <td style={{ padding: 8, color: colors.text, fontWeight: 600 }}>{v.evogps_name}</td>
              <td style={{ padding: 8, color: colors.orange, fontFamily: 'monospace' }}>{v.nr_extracted}</td>
              <td style={{ padding: 8 }}>
                <div style={{ fontSize: 11 }}>
                  <span style={{ color: colors.red, fontFamily: 'monospace', fontWeight: 700 }}>{v.asset?.nr_inmatriculare}</span>
                  <span style={{ color: colors.muted, marginLeft: 4 }}>· {v.asset?.marca}</span>
                </div>
                <div style={{ fontSize: 10, color: colors.red, marginTop: 2 }}>⚠ marca diferă</div>
              </td>
              <td style={{ padding: 8 }}>
                <select
                  value={assignments[v.evogps_name] || ''}
                  onChange={e => setAssignments({ ...assignments, [v.evogps_name]: Number(e.target.value) || null })}
                  style={{ background: '#0D1117', color: colors.text, border: `1px solid ${colors.border}`, padding: '4px 8px', borderRadius: 4, fontSize: 12, minWidth: 280 }}
                >
                  <option value="">— Confirm manual / sau lasă neimportat —</option>
                  {assets.filter(a => !a.vandut).map(a => (
                    <option key={a.id} value={a.id}>{a.nr_inmatriculare} · {a.marca} {a.model?.slice(0, 30)}</option>
                  ))}
                </select>
              </td>
              <td style={{ padding: 8, textAlign: 'center', color: colors.text, fontWeight: 700 }}>{v.total_days}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DoneReport({ matchedVehicles, assetsBD, colors, fileSize, diferenteOre = [], legare = false }) {
  // Calculez RAPOARTE după import:
  // 1. Vehicule fără GPS (în BD dar nu au fost importate niciodată via EvoGPS - inclusiv acest import)
  // 2. Vehicule cu match dubios care n-au fost importate (conflict marcă)
  // 3. Vehicule nematchete (parser nu a identificat)
  
  const reports = useMemo(() => {
    // Asset IDs care AU primit import în această sesiune
    const importateNow = new Set()
    for (const v of matchedVehicles) {
      if (v.asset && !v.conflict) importateNow.add(v.asset.id)
    }
    
    // Vehicule active din BD care NU au fost importate
    const faraGPS = assetsBD.filter(a => 
      !a.vandut && 
      !importateNow.has(a.id) &&
      a.stare !== 'casata' &&
      a.stare !== 'inactiv'
    )
    
    // Conflict-uri (PREFIX match cu marca incompatibilă)
    const conflicte = matchedVehicles.filter(v => v.conflict)
    
    // Nematched (nu am găsit nimic în BD)
    const nematched = matchedVehicles.filter(v => !v.asset)
    
    return { faraGPS, conflicte, nematched, importateNow }
  }, [matchedVehicles, assetsBD])
  
  return (
    <div style={{ padding: 20 }}>
      {/* Header success */}
      <div style={{ textAlign: 'center', marginBottom: 30 }}>
        <div style={{ fontSize: 60, marginBottom: 10 }}>✅</div>
        <div style={{ fontSize: 20, fontWeight: 800, color: colors.green, marginBottom: 6 }}>Import finalizat cu succes!</div>
        <div style={{ fontSize: 13, color: colors.muted }}>
          {reports.importateNow.size} vehicule importate · km_actuali actualizat automat prin trigger
        </div>
      </div>
      
      {/* Raport 1: Vehicule fără GPS */}
      {reports.faraGPS.length > 0 && (
        <div style={{ marginBottom: 20, background: colors.orange + '11', border: `1px solid ${colors.orange}55`, borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: colors.orange, marginBottom: 8 }}>
            🛰️ {reports.faraGPS.length} vehicule active fără GPS montat
          </div>
          <div style={{ fontSize: 12, color: colors.muted, marginBottom: 10, lineHeight: 1.5 }}>
            Aceste vehicule sunt active în BD dar <strong>nu apar niciodată în raportul EvoGPS</strong>. Probabil <strong>nu au GPS montat</strong> sau e dezactivat. Verifică și instalează dispozitive GPS unde lipsesc.
          </div>
          <div style={{ maxHeight: 200, overflowY: 'auto', fontSize: 11 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead style={{ position: 'sticky', top: 0, background: '#1C2128' }}>
                <tr style={{ borderBottom: `1px solid ${colors.border}` }}>
                  <th style={{ padding: 6, textAlign: 'left', color: colors.muted }}>Nr înmatric.</th>
                  <th style={{ padding: 6, textAlign: 'left', color: colors.muted }}>Marcă · Model</th>
                  <th style={{ padding: 6, textAlign: 'left', color: colors.muted }}>Stare</th>
                </tr>
              </thead>
              <tbody>
                {reports.faraGPS.slice(0, 100).map(a => (
                  <tr key={a.id} style={{ borderBottom: `1px solid ${colors.border}22` }}>
                    <td style={{ padding: 6, color: colors.text, fontFamily: 'monospace', fontWeight: 600 }}>{a.nr_inmatriculare || '-'}</td>
                    <td style={{ padding: 6, color: colors.text }}>{a.marca} {a.model}</td>
                    <td style={{ padding: 6, color: colors.muted, fontSize: 10 }}>{a.stare || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {reports.faraGPS.length > 100 && (
              <div style={{ padding: 8, textAlign: 'center', color: colors.muted, fontStyle: 'italic' }}>... și încă {reports.faraGPS.length - 100} vehicule</div>
            )}
          </div>
        </div>
      )}
      
      {/* Raport 2: Conflicte marcă */}
      {reports.conflicte.length > 0 && (
        <div style={{ marginBottom: 20, background: colors.red + '11', border: `1px solid ${colors.red}55`, borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: colors.red, marginBottom: 8 }}>
            🚨 {reports.conflicte.length} vehicule cu nume EvoGPS trunchiat — NU s-au importat
          </div>
          <div style={{ fontSize: 12, color: colors.muted, marginBottom: 10, lineHeight: 1.5 }}>
            <strong>În EvoGPS modifică numele vehiculului</strong> ca să fie complet (cu plăcuța întreagă). Apoi re-exportă raportul și re-importă aici.
          </div>
          <div style={{ maxHeight: 160, overflowY: 'auto', fontSize: 11 }}>
            {reports.conflicte.map((v, i) => (
              <div key={i} style={{ padding: '4px 8px', borderBottom: `1px solid ${colors.border}22` }}>
                <span style={{ color: colors.text, fontWeight: 600 }}>{v.evogps_name}</span>
                <span style={{ color: colors.muted, marginLeft: 8 }}>→ ar trebui completat cu plăcuța întreagă</span>
              </div>
            ))}
          </div>
        </div>
      )}
      
      {/* Raport 3: Nematched */}
      {reports.nematched.length > 0 && (
        <div style={{ marginBottom: 20, background: colors.orange + '11', border: `1px solid ${colors.orange}55`, borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: colors.orange, marginBottom: 8 }}>
            ⚠ {reports.nematched.length} {legare ? 'trackere EvoGPS fără legătură (zilele lor sunt „de legat”)' : 'vehicule din EvoGPS nematchete în BD'}
          </div>
          <div style={{ fontSize: 12, color: colors.muted, marginBottom: 10, lineHeight: 1.5 }}>
            {legare
              ? <>Zilele acestor trackere <strong>nu s-au pus pe niciun utilaj</strong>. Legați-le, cu dovadă, din Logistică → 🔗 Trackere EvoGPS: zilele păstrate intră atunci pe utilaj.</>
              : <>Plăcuțele de înmatriculare din EvoGPS <strong>nu au fost găsite în BD</strong>. Probabil sunt: (1) vehicule închiriate pe care nu le ai în flotă, (2) format de nume neașteptat, (3) plăcuțe cu typo.</>}
          </div>
          <div style={{ maxHeight: 160, overflowY: 'auto', fontSize: 11 }}>
            {reports.nematched.map((v, i) => (
              <div key={i} style={{ padding: '4px 8px', borderBottom: `1px solid ${colors.border}22` }}>
                <span style={{ color: colors.text }}>{v.evogps_name}</span>
                {v.nr_extracted && <span style={{ color: colors.orange, marginLeft: 8, fontFamily: 'monospace' }}>({v.nr_extracted})</span>}
              </div>
            ))}
          </div>
        </div>
      )}
      
      {/* Raport 4 (ETAPA 2): Diferențe ore bord vs EvoGPS */}
      {diferenteOre.length > 0 && (
        <div style={{ marginBottom: 20, background: colors.red + '11', border: `2px solid ${colors.red}`, borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: colors.red, marginBottom: 8 }}>
            ⚠️ {diferenteOre.length} {diferenteOre.length === 1 ? 'utilaj cu' : 'utilaje cu'} diferență mare ore bord vs EvoGPS
          </div>
          <div style={{ fontSize: 12, color: colors.muted, marginBottom: 10, lineHeight: 1.5 }}>
            EvoGPS raportează ore lucrate DIFERIT față de contorul de bord (citit la alimentare). Diferență &gt; 20h pe perioada importată.
            <strong style={{ color: colors.text }}> Notificări trimise automat</strong> către Razvan + Marilena + admin_logistica. Verifică starea tracker-ului sau corectitudinea citirilor.
          </div>
          <div style={{ maxHeight: 200, overflowY: 'auto', fontSize: 11 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead style={{ position: 'sticky', top: 0, background: '#1C2128' }}>
                <tr style={{ borderBottom: `1px solid ${colors.border}` }}>
                  <th style={{ padding: 6, textAlign: 'left', color: colors.muted }}>Utilaj</th>
                  <th style={{ padding: 6, textAlign: 'right', color: colors.muted }}>EvoGPS</th>
                  <th style={{ padding: 6, textAlign: 'right', color: colors.muted }}>Bord</th>
                  <th style={{ padding: 6, textAlign: 'right', color: colors.muted }}>Diferență</th>
                </tr>
              </thead>
              <tbody>
                {diferenteOre.map((d, i) => (
                  <tr key={i} style={{ borderBottom: `1px solid ${colors.border}22` }}>
                    <td style={{ padding: 6, color: colors.text, fontWeight: 600 }}>{d.r_asset_nume}</td>
                    <td style={{ padding: 6, textAlign: 'right', color: colors.blue, fontFamily: 'monospace' }}>{Number(d.r_evogps_delta_ore).toFixed(1)} h</td>
                    <td style={{ padding: 6, textAlign: 'right', color: colors.orange, fontFamily: 'monospace' }}>{Number(d.r_bord_delta_ore).toFixed(1)} h</td>
                    <td style={{ padding: 6, textAlign: 'right', color: colors.red, fontFamily: 'monospace', fontWeight: 700 }}>{Number(d.r_diferenta_ore).toFixed(1)} h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      
      {/* Summary final */}
      <div style={{ marginTop: 20, padding: 14, background: '#0D1117', borderRadius: 8, fontSize: 12, color: colors.muted, lineHeight: 1.6 }}>
        💡 <strong style={{ color: colors.text }}>Sumar audit GPS flotă:</strong>
        <ul style={{ marginTop: 6, paddingLeft: 20 }}>
          <li><strong style={{ color: colors.green }}>{reports.importateNow.size}</strong> vehicule au GPS funcțional + date noi importate</li>
          {reports.faraGPS.length > 0 && <li><strong style={{ color: colors.orange }}>{reports.faraGPS.length}</strong> vehicule din BD <strong>fără GPS</strong> sau GPS dezactivat — verifică</li>}
          {reports.conflicte.length > 0 && <li><strong style={{ color: colors.red }}>{reports.conflicte.length}</strong> conflicte nume EvoGPS — corectează în portal</li>}
          {reports.nematched.length > 0 && <li><strong style={{ color: colors.orange }}>{reports.nematched.length}</strong> vehicule din EvoGPS care nu sunt în BD-ul Gazpet</li>}
          {diferenteOre.length > 0 && <li><strong style={{ color: colors.red }}>{diferenteOre.length}</strong> utilaje cu <strong>diferență ore bord vs EvoGPS &gt; 20h</strong> — notificări trimise</li>}
        </ul>
      </div>
    </div>
  )
}
