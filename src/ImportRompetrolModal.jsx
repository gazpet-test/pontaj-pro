// ===========================================================================
// ImportRompetrolModal.jsx — Import alimentări din Excel Rompetrol
// v1 — 24.05.2026
// Format Excel: secțiuni „Vehicul: XYZ" cu tabel Data/Cantitate/Valoare/Km
// Match: nr_inmatriculare normalizat (fără spații)
// Carduri GAZPET1-21 = SKIP (atribuire ulterioară prin QR)
// ===========================================================================
import { identitateBonComun } from './lib/logisticaPrB.js'
import { confirmaCitiriAlimentari } from './lib/citiriBord.js'
import { candidat, clasificaLinii, planScriere, intentieImport, citesteAlimentariInterval, citesteToate, ziPlus } from './lib/rompetrolDedup.js'
import { useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase.js'
import * as XLSX from 'xlsx-js-style'

const G = {
  bg:'#0D1117', surface:'#161B22', text:'#E6EDF3', muted:'#8B949E',
  border:'#30363D',
  blue:'#1F6FEB', green:'#2EA043', yellow:'#D29922', orange:'#F0883E', red:'#F85149', purple:'#A371F7',
}

const ROMPETROL_ICON = '🟢' // Rompetrol logo green-ish
const REZULTATE_GOALE = { matched: [], carduri: [], nematched: [], duplicate: [], qrMatched: [], carduriFaraQR: [], incerte: [] }

// Normalizare nr înmatriculare: ELIMIN spații, upper case
function normalizeNrInmat(s) {
  if (!s) return ''
  return String(s).toUpperCase().replace(/\s+/g, '').trim()
}

// Detecție card brand (GAZPET1, GAZPET2, etc.)
function isCardBrand(s) {
  if (!s) return false
  return /^GAZPET\d+$/i.test(String(s).trim())
}

// Parse data din Excel — Rompetrol format „2026-05-01 08:17:39" sau Date object
function parseDataAlim(val) {
  if (!val) return null
  if (val instanceof Date && !isNaN(val.getTime())) return val.toISOString().slice(0, 10)
  const s = String(val).trim()
  // Format „2026-05-01 08:17:39" sau „2026-05-01"
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  // Format „01.05.2026 08:17:39" sau „01.05.2026"
  const m2 = s.match(/^(\d{2})\.(\d{2})\.(\d{4})/)
  if (m2) return `${m2[3]}-${m2[2]}-${m2[1]}`
  return null
}

// Extrage ora HH:MM din string data+ora Rompetrol (ex: "05.06.2026 12:21:29")
function parseOraAlim(val) {
  if (!val) return null
  const s = String(val).trim()
  // Format "DD.MM.YYYY HH:MM:SS" sau "YYYY-MM-DD HH:MM:SS"
  const m = s.match(/(\d{2}):(\d{2})(?::\d{2})?/)
  if (m) return parseInt(m[1]) * 60 + parseInt(m[2])  // minute față de miezul nopții
  return null
}

// Helper: ia valoarea din primă coloană non-null dintr-un range
function firstNonNull(row, indices) {
  for (const i of indices) {
    const v = row[i]
    if (v !== null && v !== undefined && v !== '') return v
  }
  return null
}

// Helper: parse număr (acceptă „1,234.56" sau „1234,56" sau Number direct)
function parseNum(v) {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number') return isNaN(v) ? null : v
  const s = String(v).replace(/\s/g, '').replace(/[^\d.,-]/g, '')
  // Heuristic: dacă are atât . cât și , presupun comma=mii, dot=zecimal
  let normalized = s
  if (s.includes(',') && s.includes('.')) {
    normalized = s.replace(/,/g, '')
  } else if (s.includes(',') && !s.includes('.')) {
    normalized = s.replace(',', '.')
  }
  const n = parseFloat(normalized)
  return isNaN(n) ? null : n
}

// Parser principal Excel Rompetrol
// Layout Excel Rompetrol (descoperit empiric):
//   Col 2  = label „Vehicul:" / „Total Vehicul:" / „Data" / data alimentare
//   Col 7  = nume vehicul (după „Vehicul:")
//   Col 11 = Cantitate (litri)
//   Col 14 = Valoare (RON)
//   Col 17 = Km la bord
//   Col 28 = Ore func motor
function parseRompetrolExcel(workbook) {
  const sheet = workbook.Sheets[workbook.SheetNames[0]]
  // raw: true ca să avem Date objects + Numbers (nu stringuri formatate)
  const raw = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null })
  
  const sections = []
  let curentSection = null
  let inDataRows = false
  
  for (let i = 0; i < raw.length; i++) {
    const row = raw[i] || []
    
    // Cell-uri cheie din layout-ul Rompetrol
    const labelCell = row[2] // poate fi „Vehicul:" / „Total Vehicul:" / „Data" / data alimentare
    const labelStr = (labelCell != null) ? String(labelCell).trim() : ''
    
    // Detecție header secțiune „Vehicul:" (NU „Total Vehicul:" care-i row total final)
    if (labelStr === 'Vehicul:') {
      // Salvez secțiunea anterioară dacă există
      if (curentSection && curentSection.alimentari.length > 0) {
        const existing = sections.find(s => s.vehicul === curentSection.vehicul)
        if (!existing) sections.push(curentSection)
      }
      // Numele vehiculului în Col 7
      const vehiculRaw = row[7]
      const vehicul = vehiculRaw != null ? String(vehiculRaw).trim() : ''
      if (vehicul) {
        curentSection = { vehicul, alimentari: [] }
      } else {
        curentSection = null
      }
      inDataRows = false
      continue
    }
    
    // „Total Vehicul:" = sfârșit secțiune, NU bagaj ca secțiune nouă
    if (labelStr === 'Total Vehicul:') {
      inDataRows = false
      continue
    }
    
    // Detecție header tabel „Data" + „Cantitate" (Col 2 + Col 11)
    if (labelStr === 'Data' && String(row[11] || '').trim() === 'Cantitate') {
      inDataRows = true
      continue
    }
    
    // Detecție rânduri date (data în Col 2 + cantitate în Col 11)
    if (inDataRows && curentSection && labelCell != null) {
      const dataAlim = parseDataAlim(labelCell)
      if (!dataAlim) {
        // Nu-i data validă → posibil end of section
        continue
      }
      const cantitate = parseNum(row[11])
      const valoare = parseNum(row[14])
      const km = parseNum(row[17])
      const ore = parseNum(row[28])
      
      if (cantitate != null && cantitate > 0) {
        curentSection.alimentari.push({
          data_alimentare: dataAlim,
          ora_alimentare: parseOraAlim(labelCell),  // minute față de miezul nopții (pentru match timp)
          cantitate_litri: Number(cantitate.toFixed(2)),
          pret_total: valoare != null && valoare > 0 ? Number(valoare.toFixed(2)) : null,
          km_la_alimentare: km != null && km > 100 ? Math.round(km) : null, // ignor km mici/invalizi
          ore_la_alimentare: ore != null && ore > 0 ? Math.round(ore) : null,
          raw_row: i + 1, // pentru debug
        })
      }
    }
  }
  
  // Salvez ultima secțiune
  if (curentSection && curentSection.alimentari.length > 0) {
    const existing = sections.find(s => s.vehicul === curentSection.vehicul)
    if (!existing) sections.push(curentSection)
  }
  
  return sections
}

// ─────────────────────────────────────────────────────────────────────────
// MATCH QR ↔ linie listă: litri (±0.5L) + dată (±2 zile) [+ plăcuța dacă strictActiveId]
// Întoarce QR-ul cel mai potrivit nelegat, sau null
// ─────────────────────────────────────────────────────────────────────────
function findQrMatch(qrList, reserved, litri, data, strictActiveId, oraRompetrol) {
  const dLista = new Date(data + 'T00:00:00').getTime()
  let best = null, bestScore = -1
  for (const qr of qrList) {
    if (reserved.has(qr.id)) continue
    if (strictActiveId != null && qr.active_id !== strictActiveId) continue
    const dLitri = Math.abs(Number(qr.cantitate_litri) - litri)
    if (dLitri > 0.5) continue
    const dQr = new Date(qr.data_alimentare + 'T00:00:00').getTime()
    const dZile = Math.abs((dQr - dLista) / 86400000)
    if (dZile > 2) continue
    // scor: litri exact (max 5) + dată apropiată (max 4)
    let score = (0.5 - dLitri) * 10 + (2 - dZile) * 2
    // BONUS timp: dacă avem ora Rompetrol + qr_submit_la → comparăm
    if (oraRompetrol != null && qr.qr_submit_la) {
      const qrDate = new Date(qr.qr_submit_la)
      const qrMin = qrDate.getHours() * 60 + qrDate.getMinutes()
      // diferența în minute între ora Rompetrol și ora QR submit
      const dMin = Math.abs(oraRompetrol - qrMin)
      const dMinAjustat = Math.min(dMin, 1440 - dMin) // wrap midnight
      if (dMinAjustat <= 120) score += (120 - dMinAjustat) / 24  // max +5 puncte la 0 min diferență
    }
    if (score > bestScore) { bestScore = score; best = qr }
  }
  return best
}

// Match bon comun: cauta un bon comun cu total_litri_bon ±0.5L și data ±2 zile
function findBonComunMatch(bonList, bonReserved, litri, data, activId, card) {
  const dLista = new Date(data + 'T00:00:00').getTime()
  let best = null, bestScore = -1
  for (const bc of bonList) {
    if (bonReserved.has(bc.bon_comun_id)) continue
    // 04.10.2026 J11: identitatea disponibilă trebuie să corespundă.
    if (identitateBonComun(bc, activId, card) === 'exclus') continue
    const dLitri = Math.abs(bc.total_litri_bon - litri)
    if (dLitri > 0.5) continue
    const dBc = new Date(bc.data_min + 'T00:00:00').getTime()
    const dZile = Math.abs((dBc - dLista) / 86400000)
    if (dZile > 2) continue
    const score = (0.5 - dLitri) * 10 + (2 - dZile) * 2
    if (score > bestScore) { bestScore = score; best = bc }
  }
  return best
}

// ─────────────────────────────────────────────────────────────────────────
// COMPONENT MODAL
// ─────────────────────────────────────────────────────────────────────────
export default function ImportRompetrolModal({ active, profile, showToast, onClose, onSaved }) {
  const [file, setFile] = useState(null)
  const [parsing, setParsing] = useState(false)
  const [sections, setSections] = useState([])
  const [matchResults, setMatchResults] = useState(REZULTATE_GOALE)
  // #11 r2: liniile „de verificat” (posibil deja importate prin QR) se scriu doar dacă omul le bifează aici (Set de rânduri Excel)
  const [incerteAprobate, setIncerteAprobate] = useState(() => new Set())
  const parseGen = useRef(0)  // L24: rezultatul unei analize vechi (fișier înlocuit între timp) nu se mai afișează
  // #11 r4: intenția (bifele) se îngheață înaintea primei scrieri; după o încercare parțială / necunoscută bifele rămân
  // blocate și reîncercarea folosește EXACT aceeași intenție (altfel planScriere ar atribui scrierile altor linii)
  const intentieFixata = useRef(null)
  const [bifeBlocate, setBifeBlocate] = useState(false)
  const [importing, setImporting] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef(null)
  
  // ─── Drag & drop ────────────────────────────────────────────────────────
  const onFileSelect = (f) => {
    if (!f) return
    if (importing) return   // r5: fără fișier nou cât rulează un import (intenția lui e legată de analiza curentă)
    if (!/\.(xls|xlsx)$/i.test(f.name)) {
      showToast?.('Format invalid. Acceptă doar .xls sau .xlsx', 'error')
      return
    }
    setFile(f)
    parseFile(f)
  }
  
  const onDrop = (e) => {
    e.preventDefault()
    setDragOver(false)
    const f = e.dataTransfer?.files?.[0]
    onFileSelect(f)
  }
  
  // ─── Parse + match ──────────────────────────────────────────────────────
  const parseFile = async (f) => {
    const gen = ++parseGen.current
    setParsing(true)
    // #11: un plan vechi (alt fișier / citire eșuată) nu rămâne importabil
    setMatchResults(REZULTATE_GOALE)
    setIncerteAprobate(new Set())
    intentieFixata.current = null; setBifeBlocate(false)
    try {
      const buf = await f.arrayBuffer()
      const wb = XLSX.read(buf, { type: 'array', cellDates: true })
      const secs = parseRompetrolExcel(wb)
      if (gen !== parseGen.current) return
      setSections(secs)
      
      if (secs.length === 0) {
        showToast?.('⚠️ Excel-ul nu pare să fie un raport Rompetrol valid. Nu am găsit nicio secțiune „Vehicul:".', 'warning')
        setParsing(false)
        return
      }
      
      // Match per secțiune
      const matched = [], carduri = [], nematched = [], duplicate = []
      const qrMatched = [], carduriFaraQR = []
      
      // Pre-fetch BD: alimentări existente per active_id în interval (pentru detectare duplicate)
      const allDates = secs.flatMap(s => s.alimentari.map(a => a.data_alimentare)).filter(Boolean)
      const minDate = allDates.length ? allDates.sort()[0] : null
      const maxDate = allDates.length ? allDates.sort()[allDates.length - 1] : null
      // Fereastra ±2 zile pe calendar (#11, L17: înainte, miezul nopții local trecut prin UTC tăia o zi din capătul de sus)
      const fereastraDeLa = minDate ? ziPlus(minDate, -2) : null
      const fereastraPanaLa = maxDate ? ziPlus(maxDate, 2) : null
      // #11 (09.12.2026): lista COMPLETĂ (keyset, peste plafonul de 1000) pe toată fereastra; eroarea oprește analiza
      // (fără ea nu știm ce e duplicat). Clasificarea nou / duplicat / de verificat: clasificaLinii (src/lib/rompetrolDedup.js).
      let existingAlim = []
      if (minDate && maxDate) existingAlim = await citesteAlimentariInterval(supabase, fereastraDeLa, fereastraPanaLa)

      // Pre-fetch QR pending_match (rompetrol) în interval extins ±2 zile — pentru match
      let qrPending = []
      let bonuriComune = []  // bon comun rompetrol cu total litri — pentru match agregat
      if (minDate && maxDate) {
        // #11: citire completă (keyset) — eroarea oprește: „niciun QR în așteptare” ar face ca totul să intre ca alimentare nouă
        qrPending = await citesteToate(() => supabase.from('logistica_alimentari')
          .select('id, active_id, data_alimentare, cantitate_litri, qr_submit_la, logistica_active(nr_inmatriculare, marca, model)')
          .eq('qr_status', 'pending_match')
          .eq('qr_sursa', 'rompetrol')
          .gte('data_alimentare', fereastraDeLa)
          .lte('data_alimentare', fereastraPanaLa))

        // Bonuri comune rompetrol: grupez alimentarile cu bon_comun_id pe total
        const bcRows = await citesteToate(() => supabase.from('logistica_alimentari')
          .select('id, bon_comun_id, active_id, data_alimentare, cantitate_litri, logistica_bonuri_comune!inner(id, cod_bon, total_litri_bon, qr_sursa, card_combustibil)')
          .eq('logistica_bonuri_comune.qr_sursa', 'rompetrol')
          .not('bon_comun_id', 'is', null)
          .gte('data_alimentare', fereastraDeLa)
          .lte('data_alimentare', fereastraPanaLa))
        // Grupez pe bon_comun_id → total litri + data minima
        const bcMap = {}
        for (const r of (bcRows || [])) {
          const bid = r.bon_comun_id
          if (!bcMap[bid]) bcMap[bid] = {
            bon_comun_id: bid,
            active_ids: [],
            card_combustibil: r.logistica_bonuri_comune?.card_combustibil,
            cod_bon: r.logistica_bonuri_comune?.cod_bon,
            total_litri_bon: Number(r.logistica_bonuri_comune?.total_litri_bon || 0),
            data_min: r.data_alimentare,
          }
          if (r.active_id != null && !bcMap[bid].active_ids.includes(r.active_id)) bcMap[bid].active_ids.push(r.active_id)
          if (r.data_alimentare < bcMap[bid].data_min) bcMap[bid].data_min = r.data_alimentare
        }
        bonuriComune = Object.values(bcMap)
      }
      const reserved = new Set()       // QR-uri individuale deja rezervate
      const bonComunReserved = new Set() // bon_comun_id-uri deja rezervate
      const candidati = []  // #11: { rand, cheie } pentru fiecare linie fără QR / bon, în ordinea din fișier
      const sectiuni = []

      for (const sec of secs) {
        const vehKey = normalizeNrInmat(sec.vehicul)
        const esteCard = isCardBrand(sec.vehicul)
        
        // Caut activ cu nr_inmatriculare match (doar pentru secțiuni pe plăcuță)
        const activ = esteCard ? null : (active || []).find(a => 
          a.nr_inmatriculare && normalizeNrInmat(a.nr_inmatriculare) === vehKey
        )
        
        // ── Secțiune pe PLĂCUȚĂ fără match BD → nematched
        if (!esteCard && !activ) {
          nematched.push({
            ...sec,
            motiv: `Nicio mașină în BD cu nr înmatriculare „${sec.vehicul}"`,
            total_litri: sec.alimentari.reduce((a, b) => a + (b.cantitate_litri || 0), 0),
          })
          continue
        }
        
        // ── Procesez fiecare alimentare: QR match → duplicat → insert nou
        // #11: liniile fără QR / bon comun; nouă / deja în BD / de verificat se decide DUPĂ buclă, cu toate legăturile cunoscute
        const faraQr = []

        for (const a of sec.alimentari) {
          const pretL = a.pret_total && a.cantitate_litri
            ? Number((a.pret_total / a.cantitate_litri).toFixed(4)) : null
          
          // 1) Caut QR pending potrivit (plăcuța strict pe vehicul; cardul pe orice vehicul)
          const qr = findQrMatch(qrPending, reserved, a.cantitate_litri, a.data_alimentare, activ ? activ.id : null, a.ora_alimentare ?? null)
          if (qr) {
            reserved.add(qr.id)
            qrMatched.push({
              qr_id: qr.id,
              vehicul_qr: qr.logistica_active
                ? `${qr.logistica_active.marca || ''} ${qr.logistica_active.model || ''} (${qr.logistica_active.nr_inmatriculare || '—'})`.trim()
                : `#${qr.active_id}`,
              sursa_linie: sec.vehicul,
              card: esteCard ? sec.vehicul : null,
              data: a.data_alimentare,
              litri: a.cantitate_litri,
              pret_total: a.pret_total,
              pret_per_litru: pretL,
            })
            continue
          }

          // 1b) Caut BON COMUN potrivit: total ±0.5L + data ±2 zile
          const bc = findBonComunMatch(bonuriComune, bonComunReserved, a.cantitate_litri, a.data_alimentare, activ?.id, esteCard ? sec.vehicul : null)
          if (bc) {
            bonComunReserved.add(bc.bon_comun_id)
            qrMatched.push({
              qr_id: null,
              bon_comun_id: bc.bon_comun_id,
              cod_bon: bc.cod_bon,
              vehicul_qr: `Bon comun ${bc.cod_bon} (${bc.total_litri_bon}L total)`,
              sursa_linie: sec.vehicul,
              card: esteCard ? sec.vehicul : null,
              data: a.data_alimentare,
              litri: a.cantitate_litri,
              pret_total: a.pret_total,
              pret_per_litru: pretL,
              is_bon_comun: true,
              necesita_confirmare: identitateBonComun(bc, activ?.id, esteCard ? sec.vehicul : null) === 'confirmare',
            })
            continue
          }
          
          // 2) Fără QR: plăcuța → alimentare nouă pe vehicul; cardul GAZPETx → alimentare „fără QR” (real_fara_qr).
          //    Ambele trec prin aceeași verificare de duplicat (#11: înainte, cardurile nu se verificau deloc).
          faraQr.push(activ ? a : { ...a, pret_per_litru: pretL, card: sec.vehicul })
          candidati.push(candidat(a.raw_row, a, activ ? { activeId: activ.id } : { card: sec.vehicul }))
        }
        sectiuni.push({ sec, activ, esteCard, faraQr })
      }

      // #11: nou / duplicat (potrivire exactă, unu-la-unu) / de verificat (vecin al unui QR legat la un import anterior);
      // QR-urile și bonurile comune legate acum sunt scoase din numărătoare
      const excluse = { ids: [...reserved], bonuri: [...bonComunReserved] }
      const clasa = clasificaLinii(candidati, existingAlim, excluse)
      const incerte = []
      for (const { sec, activ, esteCard, faraQr } of sectiuni) {
        const newAlim = faraQr.filter(a => clasa.noi.has(a.raw_row))
        const dupAlim = faraQr.filter(a => clasa.duplicate.has(a.raw_row))
        for (const a of faraQr.filter(x => clasa.incerte.has(x.raw_row))) {
          incerte.push({ rand: a.raw_row, tip: activ ? 'placuta' : 'card', vehicul: sec.vehicul, activ: activ || null, linie: a, vecini: clasa.incerte.get(a.raw_row) })
        }
        // Agregare rezultate per secțiune
        if (activ) {
          if (newAlim.length > 0) {
            matched.push({
              ...sec, activ,
              alimentari_noi: newAlim,
              alimentari_duplicate: dupAlim,
              total_litri: newAlim.reduce((a, b) => a + (b.cantitate_litri || 0), 0),
              total_valoare: newAlim.reduce((a, b) => a + (b.pret_total || 0), 0),
            })
          }
          if (dupAlim.length > 0 && newAlim.length === 0) {
            duplicate.push({ ...sec, activ, alimentari_duplicate: dupAlim })
          }
        } else if (esteCard) {
          // Secțiune card: ce-a rămas fără QR și NU e deja în BD (#11)
          if (newAlim.length > 0) {
            carduriFaraQR.push({
              vehicul: sec.vehicul,
              alimentari: newAlim,
              total_litri: newAlim.reduce((a, b) => a + (b.cantitate_litri || 0), 0),
              total_valoare: newAlim.reduce((a, b) => a + (b.pret_total || 0), 0),
            })
          }
          // info card (pentru afișaj — câte au mers pe QR, câte sunt deja în BD, câte sunt de verificat)
          const nrQr = sec.alimentari.length - faraQr.length
          const nrIncerte = faraQr.length - newAlim.length - dupAlim.length
          carduri.push({
            ...sec,
            motiv: [
              nrQr > 0 ? `${nrQr} legate la QR` : null,
              `${newAlim.length} fără QR`,
              dupAlim.length > 0 ? `${dupAlim.length} deja în BD (sărite)` : null,
              nrIncerte > 0 ? `${nrIncerte} de verificat` : null,
            ].filter(Boolean).join(' · ') + (nrQr === 0 && newAlim.length > 0 ? ' — atribuire ulterioară' : ''),
            total_litri: sec.alimentari.reduce((a, b) => a + (b.cantitate_litri || 0), 0),
            total_valoare: sec.alimentari.reduce((a, b) => a + (b.pret_total || 0), 0),
            nr_qr: nrQr,
            nr_fara_qr: newAlim.length,
            nr_duplicate: dupAlim.length,
          })
        }
      }

      // plan = ce trebuie reverificat pe BD recitit la „Importă” (#11, L05)
      // analiza = fotografia cu care „Importă” compară BD recitit (dovezi exacte pe cheie + rândurile legate de QR)
      const plan = { deLa: fereastraDeLa, panaLa: fereastraPanaLa, candidati, excluse, analiza: { baza: clasa.baza, legateIds: clasa.legateIds } }
      if (gen !== parseGen.current) return
      setMatchResults({ matched, carduri, nematched, duplicate, qrMatched, carduriFaraQR, incerte, plan })
    } catch (e) {
      if (gen === parseGen.current) showToast?.('Eroare la analiza fișierului: ' + (e.message || e) + '. Nimic nu a fost scris.', 'error')
    } finally {
      if (gen === parseGen.current) setParsing(false)
    }
  }
  
  // ─── Import în BD ──────────────────────────────────────────────────────
  const handleImport = async () => {
    const { qrMatched, plan } = matchResults
    if (!plan) { showToast?.('Analiza fișierului lipsește. Încarcă din nou fișierul.', 'error'); return }
    // #11 r2: liniile „de verificat” intră doar cu bifa explicită a omului. r4: la reîncercarea după o scriere parțială se
    // folosește intenția înghețată la prima încercare (intentieFixata), nu bifele curente — intentieImport (rompetrolDedup.js).
    const { aprobate, placute: placuteDeScris, carduri: carduriDeScris, intentie } =
      intentieImport(matchResults, plan.candidati, incerteAprobate, intentieFixata.current, parseGen.current)
    // r5 (L24): generația analizei pe care se bazează acest import; dacă se schimbă (fișier înlocuit) înaintea primei scrieri,
    // importul se oprește fără să scrie și fără să înghețe nimic
    const genImport = parseGen.current
    const aceeasiAnaliza = () => genImport === parseGen.current
    if (!qrMatched.length && !intentie.length) {
      showToast?.('Nimic de importat', 'warning')
      return
    }
    // 04.10.2026 J11: nicio scriere înaintea confirmării asocierilor fără identitate.
    for (const q of qrMatched.filter(q => q.is_bon_comun && q.necesita_confirmare)) {
      if (!window.confirm(`Asociere neconfirmată prin vehicul/card: ${q.sursa_linie}, ${q.data}, ${q.litri} L → bon ${q.cod_bon}. Potrivirea este doar pe litri și dată; stația exactă nu există în lista importată. Confirmi explicit că este același bon?`)) return
    }
    setImporting(true)
    // TKT-2026-0380: km / ore citite la pompă pe alimentările legate de vehicul (plăcuță) trec prin
    // aceeași verificare anti-typo ca fișele de service; o singură confirmare cu lista, înaintea oricărei scrieri.
    // (Cardurile fără QR merg pe activul tehnic NEALOCAT: acolo nu există istoric cu care să compar.)
    const deVerificat = placuteDeScris.map(({ a, activ }) => ({
      active_id: activ.id, data_alimentare: a.data_alimentare,
      km_la_alimentare: a.km_la_alimentare, ore_la_alimentare: a.ore_la_alimentare,
      eticheta: `${a.data_alimentare} · ${activ.nr_inmatriculare || activ.cod_intern || ''}`,
    }))
    const date = deVerificat.map(r => r.data_alimentare).filter(Boolean).sort()
    const deLa = date.length ? new Date(Date.UTC(Number(date[0].slice(0, 4)) - 1, Number(date[0].slice(5, 7)) - 1, Number(date[0].slice(8, 10)))).toISOString().slice(0, 10) : null
    if (!(await confirmaCitiriAlimentari(supabase, deVerificat, { deLa }))) {
      setImporting(false)
      showToast?.('Import anulat: nimic scris. Verifică citirile semnalate în raportul Rompetrol.', 'info')
      return
    }
    let incepute = false  // după prima scriere, o eroare poate lăsa importul parțial
    try {
      const azi = new Date().toLocaleDateString('ro-RO')
      let totalInsert = 0, totalQr = 0, totalFaraQr = 0

      // #11 (09.12.2026, L05): înaintea oricărei scrieri, BD se recitește complet și se compară cu fotografia analizei
      // (planScriere): pe fiecare cheie se sare exact cât a ajuns deja în BD din această intenție (import parțial,
      // răspuns pierdut, reîncercare); orice altă schimbare oprește importul fără scriere și cere reanaliza fișierului.
      const MESAJ_GEN = 'Fișierul s-a schimbat în timpul importului'
      if (!aceeasiAnaliza()) throw new Error(MESAJ_GEN)
      const ps = planScriere(intentie, plan.analiza,
        plan.deLa && plan.panaLa ? await citesteAlimentariInterval(supabase, plan.deLa, plan.panaLa) : [], plan.excluse)
      if (!aceeasiAnaliza()) throw new Error(MESAJ_GEN)
      if (!ps.ok) {
        ++parseGen.current
        intentieFixata.current = null; setBifeBlocate(false)
        setFile(null); setSections([]); setMatchResults(REZULTATE_GOALE); setIncerteAprobate(new Set())
        throw new Error(ps.motiv + ' Încarcă din nou fișierul pentru o analiză nouă')
      }
      const sarite = ps.dejaScrise
      const filtreaza = rand => ps.deScris.has(rand)

      // Activul tehnic NEALOCAT (pentru cardurile fără QR) se caută tot înaintea scrierilor: lipsa lui oprește importul.
      let nealocatId = null
      if (carduriDeScris.length > 0) {
        const { data: na, error: naErr } = await supabase.from('logistica_active')
          .select('id').eq('cod_intern', 'NEALOCAT').maybeSingle()
        if (naErr) throw naErr
        if (!na?.id) throw new Error('Activul tehnic NEALOCAT lipsește; alimentările pe card fără QR nu au unde să intre. Nimic nu a fost scris.')
        nealocatId = na.id
      }

      // 1) Alimentări noi pe PLĂCUȚĂ (fără QR) — insert normal
      // r4: intenția se îngheață ÎNAINTEA primei scrieri (bifele de acum); orice reîncercare o refolosește.
      // r5: doar dacă analiza e tot cea de la începutul importului; intenția poartă generația ei.
      if (!aceeasiAnaliza()) throw new Error(MESAJ_GEN)
      intentieFixata.current = { generatie: genImport, aprobate: [...aprobate] }
      setBifeBlocate(true)
      incepute = true
      const inserts = []
      for (const { a, activ } of placuteDeScris) {
          if (!filtreaza(a.raw_row)) continue
          inserts.push({
            active_id: activ.id,
            data_alimentare: a.data_alimentare,
            cantitate_litri: a.cantitate_litri,
            km_la_alimentare: a.km_la_alimentare,
            ore_la_alimentare: a.ore_la_alimentare,
            pret_total: a.pret_total,
            pret_per_litru: a.pret_total && a.cantitate_litri
              ? Number((a.pret_total / a.cantitate_litri).toFixed(4)) : null,
            statie_combustibil: 'Rompetrol',
            card_combustibil: null,
            observatii: `[Import Rompetrol Excel ${azi}]`,
            created_by: profile?.id || null,
          })
      }
      const CHUNK = 500
      for (let i = 0; i < inserts.length; i += CHUNK) {
        const chunk = inserts.slice(i, i + CHUNK)
        const { error } = await supabase.from('logistica_alimentari').insert(chunk)
        if (error) throw error
        totalInsert += chunk.length
      }

      // 2) QR-uri pending → completez cu preț (+card) și marchez matched
      for (const q of qrMatched) {
        if (q.is_bon_comun) {
          // Bon comun: actualizez TOATE alimentarile cu bon_comun_id + pret per litru
          // 03.10.2026 (audit V6): înainte, pret_total se golea pe tot bonul și apoi se rescria rând cu rând fără
          // verificarea erorilor (SELECT sau UPDATE eșuat = totaluri lipsă, dar import raportat ca reușit).
          // Acum: citesc rândurile întâi și scriu prețul complet (per litru + total) într-un singur UPDATE per rând.
          const pretL = q.pret_per_litru
          const { data: bonRows, error: selErr } = await supabase.from('logistica_alimentari')
            .select('id, cantitate_litri').eq('bon_comun_id', q.bon_comun_id)
          if (selErr) throw selErr
          for (const br of (bonRows || [])) {
            const ptRow = pretL ? Number((Number(br.cantitate_litri) * pretL).toFixed(2)) : null
            const { error: updErr } = await supabase.from('logistica_alimentari').update({
              pret_per_litru: pretL,
              pret_total: ptRow,
              statie_combustibil: 'Rompetrol',
              card_combustibil: q.card || null,
            }).eq('id', br.id)
            if (updErr) throw updErr
          }
          totalQr++
          continue
        }
        const upd = {
          qr_status: 'matched',
          pret_total: q.pret_total,
          pret_per_litru: q.pret_per_litru,
          statie_combustibil: 'Rompetrol',
        }
        if (q.card) upd.card_combustibil = q.card
        const { error } = await supabase.from('logistica_alimentari').update(upd).eq('id', q.qr_id)
        if (error) throw error
        totalQr++
      }

      // 3) Carduri GAZPETx fără QR → alimentări „fără QR" (real_fara_qr)
      const insFaraQr = []
      for (const { a, card } of carduriDeScris) {
          const c = { vehicul: card }
          if (!filtreaza(a.raw_row)) continue
          insFaraQr.push({
            active_id: nealocatId,
            data_alimentare: a.data_alimentare,
            cantitate_litri: a.cantitate_litri,
            km_la_alimentare: a.km_la_alimentare,
            ore_la_alimentare: a.ore_la_alimentare,
            pret_total: a.pret_total,
            pret_per_litru: a.pret_per_litru,
            statie_combustibil: 'Rompetrol',
            card_combustibil: c.vehicul,
            qr_sursa: 'rompetrol',
            qr_status: 'real_fara_qr',
            observatii: `[Import Rompetrol ${azi}] card ${c.vehicul} — fără QR (atribuie vehicul/șantier)`,
            created_by: profile?.id || null,
          })
      }
      for (let i = 0; i < insFaraQr.length; i += CHUNK) {
        const chunk = insFaraQr.slice(i, i + CHUNK)
        const { error } = await supabase.from('logistica_alimentari').insert(chunk)
        if (error) throw error
        totalFaraQr += chunk.length
      }

      // 4) Re-match server-side (prinde QR-uri apărute între timp ↔ real_fara_qr)
      let rematchMsg = ''
      try {
        const { data: rm, error: rmErr } = await supabase.rpc('fn_match_qr_rompetrol')
        if (rmErr) rematchMsg = ' · re-match automat eșuat (' + (rmErr.message || 'eroare') + '), se reia la următorul import'
        else if (rm && rm.matched > 0) rematchMsg = ` · ${rm.matched} re-match automat`
      } catch (_) { rematchMsg = ' · re-match automat: rezultat necunoscut' /* nu blocăm importul */ }

      showToast?.(
        `✓ Import Rompetrol: ${totalInsert} pe plăcuță · ${totalQr} legate la QR · ${totalFaraQr} fără QR`
          + (sarite ? ` · ${sarite} sărite (scrise deja la încercarea anterioară)` : '') + rematchMsg,
        'success'
      )
      if (onSaved) onSaved()
      onClose()
    } catch (e) {
      // #11: o reîncercare cu „Importă” recitește BD și sare ce a ajuns deja (fără dubluri)
      showToast?.('Eroare import: ' + (e.message || e) + (incepute
        ? '. O parte poate fi deja scrisă; „Procesează” din nou scrie doar ce lipsește (sau cere reanaliza, dacă datele s-au schimbat).'
        : '. Nimic nu a fost scris.'), 'error')
    }
    setImporting(false)
  }
  const totalLitriDeImportat = matchResults.matched.reduce((s, m) => s + m.total_litri, 0)
  const totalValoareDeImportat = matchResults.matched.reduce((s, m) => s + (m.total_valoare || 0), 0)
  const totalAlimDeImportat = matchResults.matched.reduce((s, m) => s + m.alimentari_noi.length, 0)
  const incerte = matchResults.incerte || []
  const nrIncerteBifate = incerte.filter(i => incerteAprobate.has(i.rand)).length
  const nimicDeImportat = matchResults.matched.length === 0 && matchResults.qrMatched.length === 0
    && matchResults.carduriFaraQR.length === 0 && nrIncerteBifate === 0
  const comutaIncerta = rand => {
    if (bifeBlocate || importing || intentieFixata.current?.generatie === parseGen.current) return   // r4: după prima scriere bifele nu se mai schimbă
    setIncerteAprobate(s => { const n = new Set(s); if (n.has(rand)) n.delete(rand); else n.add(rand); return n })
  }

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 1000, padding: 16,
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background: G.surface, border: `1px solid ${G.border}`,
        borderRadius: 14, maxWidth: 900, width: '100%', maxHeight: '90vh',
        overflowY: 'auto', padding: 24,
      }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800, color: G.text, display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 28 }}>{ROMPETROL_ICON}</span> Import Alimentări Rompetrol
            </div>
            <div style={{ fontSize: 11, color: G.muted, marginTop: 4 }}>
              Upload raport Excel „Refilling" → match automat pe nr înmatriculare
            </div>
          </div>
          <button onClick={onClose} style={{
            background: 'transparent', border: 'none', color: G.muted,
            cursor: 'pointer', fontSize: 22, padding: '0 8px',
          }}>✕</button>
        </div>
        
        {/* Drag & drop area */}
        {!file && (
          <div
            onDragOver={e => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            onClick={() => fileInputRef.current?.click()}
            style={{
              border: `2px dashed ${dragOver ? G.green : G.border}`,
              background: dragOver ? G.green + '11' : G.bg,
              borderRadius: 10,
              padding: 40,
              textAlign: 'center',
              cursor: 'pointer',
              transition: 'all 0.15s',
            }}>
            <div style={{ fontSize: 48, marginBottom: 10 }}>📥</div>
            <div style={{ fontSize: 14, fontWeight: 600, color: G.text, marginBottom: 4 }}>
              Trage aici fișierul Excel Rompetrol
            </div>
            <div style={{ fontSize: 11, color: G.muted }}>
              sau click pentru selectare · acceptă .xls și .xlsx
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xls,.xlsx"
              style={{ display: 'none' }}
              onChange={e => onFileSelect(e.target.files?.[0])}
            />
          </div>
        )}
        
        {/* File loaded */}
        {file && (
          <div style={{
            background: G.bg, border: `1px solid ${G.border}`, borderRadius: 8,
            padding: 12, marginBottom: 14, display: 'flex',
            justifyContent: 'space-between', alignItems: 'center',
          }}>
            <div style={{ fontSize: 12, color: G.text }}>
              <strong>📄 {file.name}</strong> · {(file.size / 1024).toFixed(1)} KB
            </div>
            <button
              disabled={importing}
              onClick={() => { if (importing) return; ++parseGen.current; intentieFixata.current = null; setBifeBlocate(false); setParsing(false); setFile(null); setSections([]); setMatchResults(REZULTATE_GOALE); setIncerteAprobate(new Set()) }}
              style={{
                padding: '4px 10px', background: 'transparent',
                color: G.muted, border: `1px solid ${G.border}`,
                borderRadius: 5, fontSize: 11, cursor: 'pointer',
              }}>
              Înlocuiește
            </button>
          </div>
        )}
        
        {parsing && (
          <div style={{ padding: 30, textAlign: 'center', color: G.muted }}>
            ⏳ Parsez Excel-ul...
          </div>
        )}
        
        {/* Rezultate match */}
        {!parsing && sections.length > 0 && (
          <>
            {/* Summary KPIs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 10 }}>
              <KPI label="Legate la QR" value={matchResults.qrMatched.length} color={G.blue} icon="🔗" />
              <KPI label="Pe plăcuță (nou)" value={totalAlimDeImportat} color={G.green} icon="✓" />
              <KPI label="Fără QR (ANAF)" value={matchResults.carduriFaraQR.reduce((s, c) => s + c.alimentari.length, 0)} color={G.orange} icon="📋" />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 16 }}>
              <KPI label="Carduri GAZPET" value={matchResults.carduri.length} color={G.purple} icon="🎫" />
              <KPI label="Fără match BD" value={matchResults.nematched.length} color={G.red} icon="?" />
              <KPI label="Doar duplicate" value={matchResults.duplicate.length} color={G.muted} icon="↺" />
            </div>
            
            {/* Total de importat */}
            {matchResults.matched.length > 0 && (
              <div style={{
                background: G.green + '11', border: `1px solid ${G.green}33`,
                borderRadius: 8, padding: 14, marginBottom: 14,
              }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: G.green, marginBottom: 6 }}>
                  ✓ Va importa {totalAlimDeImportat} alimentări pentru {matchResults.matched.length} mașini
                </div>
                <div style={{ fontSize: 11, color: G.muted }}>
                  Total: <strong style={{ color: G.text }}>{totalLitriDeImportat.toFixed(2)} L</strong>
                  {' '}·{' '}
                  Valoare: <strong style={{ color: G.text }}>{totalValoareDeImportat.toFixed(2)} RON</strong>
                </div>
              </div>
            )}
            
            {/* #11 r2: de verificat — posibil deja importate (legate de un QR la un import anterior); intră doar bifate */}
            {incerte.length > 0 && (
              <div style={{
                background: G.yellow + '11', border: `1px solid ${G.yellow}55`, borderLeft: `3px solid ${G.yellow}`,
                borderRadius: 8, padding: 12, marginBottom: 14,
              }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: G.yellow, marginBottom: 4 }}>
                  ⚠ De verificat — {incerte.length} alimentări posibil deja importate
                </div>
                <div style={{ fontSize: 11, color: G.muted, marginBottom: 8 }}>
                  Fiecare are în BD o alimentare legată de QR la un import anterior, pe același vehicul / card, cu litri ±0,5 L și dată ±2 zile.
                  Nu se importă decât dacă bifezi „E alimentare nouă” (după ce ai verificat că nu e aceeași).
                  {bifeBlocate && <><br /><strong style={{ color: G.orange }}>Bifele sunt blocate: importul a început cu ele. Reîncercarea folosește aceleași bife; pentru altă alegere încarcă din nou fișierul.</strong></>}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {incerte.map(i => (
                    <label key={i.rand} style={{
                      display: 'flex', alignItems: 'flex-start', gap: 8, padding: '6px 10px',
                      background: G.surface, borderRadius: 4, fontSize: 11, color: G.text, cursor: 'pointer',
                    }}>
                      <input type="checkbox" checked={incerteAprobate.has(i.rand)} onChange={() => comutaIncerta(i.rand)} disabled={importing || bifeBlocate} />
                      <span style={{ flex: 1 }}>
                        <strong>{i.vehicul}</strong> · {i.linie.data_alimentare} · {Number(i.linie.cantitate_litri).toFixed(2)} L
                        {i.linie.pret_total != null ? ` · ${Number(i.linie.pret_total).toFixed(2)} RON` : ''}
                        <span style={{ color: G.muted }}>
                          {' '}— în BD: {i.vecini.map(v => `${v.data_alimentare} · ${Number(v.cantitate_litri).toFixed(2)} L${v.pret_total != null ? ` · ${Number(v.pret_total).toFixed(2)} RON` : ''}`).join('; ')}
                        </span>
                      </span>
                      <span style={{ color: incerteAprobate.has(i.rand) ? G.green : G.muted, fontWeight: 700 }}>
                        {incerteAprobate.has(i.rand) ? 'E alimentare nouă' : 'nu se importă'}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Lista QR legate */}
            {matchResults.qrMatched.length > 0 && (
              <SectionList
                titlu={`🔗 Legate la QR — ${matchResults.qrMatched.length} alimentări (vehicul din QR + preț din listă)`}
                color={G.blue}
                items={matchResults.qrMatched.map(q => ({
                  vehicul: q.vehicul_qr,
                  activ: `${q.data} · ${q.card ? `card ${q.card}` : 'plăcuță'} → completez preț`,
                  alim_count: 1,
                  total_litri: q.litri,
                  total_valoare: q.pret_total,
                }))}
              />
            )}
            
            {/* Lista fără QR (real_fara_qr) */}
            {matchResults.carduriFaraQR.length > 0 && (
              <SectionList
                titlu={`📋 Fără QR — ${matchResults.carduriFaraQR.reduce((s, c) => s + c.alimentari.length, 0)} alimentări pe ${matchResults.carduriFaraQR.length} carduri (pentru ANAF, atribui vehicul ulterior)`}
                color={G.orange}
                items={matchResults.carduriFaraQR.map(c => ({
                  vehicul: c.vehicul,
                  activ: 'card fără QR — vizibil în reconciliere pentru alocare manuală',
                  alim_count: c.alimentari.length,
                  total_litri: c.total_litri,
                  total_valoare: c.total_valoare,
                }))}
              />
            )}
            
            {/* Lista matched */}
            {matchResults.matched.length > 0 && (
              <SectionList
                titlu={`✓ Matched — ${matchResults.matched.length} mașini, ${totalAlimDeImportat} alimentări noi`}
                color={G.green}
                items={matchResults.matched.map(m => ({
                  vehicul: m.vehicul,
                  activ: `${m.activ.marca || ''} ${m.activ.model || ''} (${m.activ.nr_inmatriculare})`,
                  alim_count: m.alimentari_noi.length,
                  dup_count: m.alimentari_duplicate?.length || 0,
                  total_litri: m.total_litri,
                  total_valoare: m.total_valoare,
                }))}
              />
            )}
            
            {/* Lista carduri GAZPET */}
            {matchResults.carduri.length > 0 && (
              <SectionList
                titlu={`🎫 Carduri brand — ${matchResults.carduri.length} carduri (atribuire ulterioară prin QR)`}
                color={G.purple}
                items={matchResults.carduri.map(c => ({
                  vehicul: c.vehicul,
                  activ: '(card brand, va fi atribuit ulterior prin QR)',
                  alim_count: c.alimentari.length,
                  total_litri: c.total_litri,
                  total_valoare: c.total_valoare,
                }))}
              />
            )}
            
            {/* Lista nematched */}
            {matchResults.nematched.length > 0 && (
              <SectionList
                titlu={`? Fără match BD — ${matchResults.nematched.length} mașini`}
                color={G.orange}
                items={matchResults.nematched.map(n => ({
                  vehicul: n.vehicul,
                  activ: n.motiv,
                  alim_count: n.alimentari.length,
                  total_litri: n.total_litri,
                }))}
              />
            )}
            
            {/* Lista duplicate */}
            {matchResults.duplicate.length > 0 && (
              <SectionList
                titlu={`↺ Doar duplicate — ${matchResults.duplicate.length} mașini (deja importate)`}
                color={G.muted}
                items={matchResults.duplicate.map(d => ({
                  vehicul: d.vehicul,
                  activ: `${d.activ.marca || ''} ${d.activ.model || ''}`,
                  alim_count: d.alimentari_duplicate.length,
                }))}
              />
            )}
            
            {/* Footer butoane */}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
              <button
                onClick={onClose}
                disabled={importing}
                style={{
                  padding: '10px 18px', background: 'transparent',
                  color: G.muted, border: `1px solid ${G.border}`,
                  borderRadius: 8, fontSize: 13, cursor: 'pointer',
                }}>
                Anulează
              </button>
              <button
                onClick={handleImport}
                disabled={importing || nimicDeImportat}
                style={{
                  padding: '10px 22px',
                  background: importing ? G.muted : G.green,
                  color: '#fff', border: 'none',
                  borderRadius: 8, fontSize: 13, fontWeight: 700,
                  cursor: (importing || nimicDeImportat) ? 'not-allowed' : 'pointer',
                  opacity: nimicDeImportat ? 0.5 : 1,
                }}>
                {importing ? '⏳ Import...' : `✓ Procesează (${totalAlimDeImportat + matchResults.qrMatched.length + matchResults.carduriFaraQR.reduce((s, c) => s + c.alimentari.length, 0) + nrIncerteBifate} alim)`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────
function KPI({ label, value, color, icon }) {
  return (
    <div style={{
      background: G.bg, border: `1px solid ${G.border}`,
      borderLeft: `3px solid ${color}`,
      borderRadius: 6, padding: 10,
    }}>
      <div style={{ fontSize: 10, color: G.muted, marginBottom: 2, display: 'flex', alignItems: 'center', gap: 4 }}>
        <span>{icon}</span> {label}
      </div>
      <div style={{ fontSize: 22, fontWeight: 800, color }}>{value}</div>
    </div>
  )
}

function SectionList({ titlu, color, items }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <div style={{
      background: G.bg, border: `1px solid ${G.border}`,
      borderLeft: `3px solid ${color}`,
      borderRadius: 8, padding: 12, marginBottom: 10,
    }}>
      <div
        onClick={() => setExpanded(!expanded)}
        style={{
          fontSize: 12, fontWeight: 700, color, cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
        <span>{titlu}</span>
        <span style={{ fontSize: 11, color: G.muted }}>{expanded ? '▴ ascunde' : '▾ vezi'}</span>
      </div>
      {expanded && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {items.map((it, i) => (
            <div key={i} style={{
              padding: '6px 10px', background: G.surface,
              borderRadius: 4, fontSize: 11, color: G.muted,
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8,
            }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ color: G.text, fontWeight: 600, marginBottom: 2 }}>{it.vehicul}</div>
                <div style={{ fontSize: 10, color: G.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {it.activ}
                </div>
              </div>
              <div style={{ textAlign: 'right', fontSize: 10, whiteSpace: 'nowrap' }}>
                <div style={{ color: G.text }}>{it.alim_count} alim</div>
                {it.dup_count > 0 && <div style={{ color: G.muted }}>+{it.dup_count} dup</div>}
                {it.total_litri != null && <div style={{ color: G.muted }}>{it.total_litri.toFixed(0)}L</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
