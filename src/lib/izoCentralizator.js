import * as XLSX from 'xlsx-js-style'

// Verifică dacă o valoare e „efectiv goală" (null, '', '0', '·')
const isEmpty = (v) => {
  if (v === null || v === undefined) return true
  const s = String(v).trim()
  return s === '' || s === '0' || s === '·'
}

// Detect tip_rand bazat pe pattern celule
function classifyTipRand(serie, tip, cant, sudura) {
  const has_serie = !isEmpty(serie)
  const has_tip = !isEmpty(tip)
  const has_cant = cant != null && Number(cant) > 0
  const has_sudura = !isEmpty(sudura)

  // Total gol = separator (gap mozaic)
  if (!has_serie && !has_tip && !has_cant && !has_sudura) return 'separator'
  // Doar sudura prezent (serie+tip+cant goale) = legare cap-la-cap
  if (!has_serie && !has_tip && !has_cant && has_sudura) return 'legare'
  // Tip ≠ L* = curbă (CIC, CCC)
  if (has_tip && !String(tip).toUpperCase().startsWith('L')) return 'curba'
  return 'teava'
}

// Parse sudură cu sufix R (T7S96R → cod=T7S96, refacuta=true)
function parseSuduraCell(raw) {
  if (isEmpty(raw)) return { cod: null, refacuta: false }
  const s = String(raw).trim()
  if (s.endsWith('R')) return { cod: s.slice(0, -1).trim(), refacuta: true }
  return { cod: s, refacuta: false }
}

// Extract unghi din DIMENSIUNE (suportă ° U+00B0 și ˚ U+02DA)
function extractUnghi(dim) {
  if (isEmpty(dim)) return null
  const m = String(dim).match(/(\d+)\s*[°˚]/)
  return m ? `${m[1]}°` : null
}

// Normalize POZ KM raw (text) → meters integer
function normalizePozKm(raw) {
  if (isEmpty(raw)) return null
  const s = String(raw).trim()
  const m = s.match(/(\d+)\s*\+\s*([\d.]+)/)
  if (m) {
    const km = parseInt(m[1], 10)
    const rest = parseFloat(m[2])
    if (!isNaN(km) && !isNaN(rest)) return Math.round(km * 1000 + rest)
  }
  // Doar număr — interpretat ca metri
  const n = Number(s)
  if (!isNaN(n) && n > 0) return Math.round(n)
  return null
}

// Parser principal — primește workbook → returnează { rows, summary }
export function parseCentralizator(workbook, { strict = false } = {}) {
  const sheet = workbook.Sheets['CENTRALIZATOR']
  if (!sheet) {
    throw new Error('Excel-ul nu conține sheet-ul "CENTRALIZATOR". Verificați formatul.')
  }

  // Determine range
  const ref = sheet['!ref'] || 'A1:O500'
  const range = XLSX.utils.decode_range(ref)
  if (strict && range.e.r > 5012) throw new Error('Centralizatorul depășește limita de 5000 rânduri')
  // strict (Jak r4 P2): o formulă MATRICEALĂ își ține formula doar în celula de origine (`F` = intervalul); celulele secundare fără rezultat salvat
  // pot lipsi complet la citire → fiecare celulă din fiecare interval matriceal trebuie să existe și să aibă rezultat, altfel refuz
  // (Jak r5 P2: fiecare celulă a matricei poartă același `F` → fiecare interval DISTINCT se verifică o singură dată, liniar în numărul de celule)
  if (strict) {
    const intervale = new Set()
    for (const [adresa, cell] of Object.entries(sheet)) {
      if (adresa.startsWith('!') || !cell || typeof cell.F !== 'string') continue
      intervale.add(cell.F)
    }
    for (const F of intervale) {
      const cell = { F }
      const iv = XLSX.utils.decode_range(F)
      for (let rr = iv.s.r; rr <= iv.e.r; rr++) for (let cc = iv.s.c; cc <= iv.e.c; cc++) {
        const x = sheet[XLSX.utils.encode_cell({ r: rr, c: cc })]
        if (!x || x.t === 'z' || x.v === undefined) {
          throw new Error(`Rândul ${rr + 1}, coloana ${XLSX.utils.encode_col(cc)}: formulă matriceală (${cell.F}) fără rezultat calculat; deschide fișierul în Excel, salvează-l și încarcă-l din nou`)
        }
      }
    }
  }

  // Validare header R12 (rândul 12 1-indexed = row 11 zero-indexed)
  const headerR12C1 = sheet['A12']
  const headerR12C7 = sheet['G12']
  if (!headerR12C1 || !String(headerR12C1.v).toUpperCase().includes('POZ')) {
    throw new Error('Header R12 nu corespunde formatului Transgaz (lipsește "POZ." în A12)')
  }
  if (!headerR12C7 || !String(headerR12C7.v).toUpperCase().includes('CANT')) {
    throw new Error('Header R12 nu corespunde formatului Transgaz (lipsește "CANT." în G12)')
  }

  // Citire rânduri R14 → R(maxRow)
  const rows = []
  let lastRealRow = 13 // 0-indexed, deci R14
  const codCounts = {}
  const tronsonCounts = {}
  const cccCorrections = []
  let separatorsCount = 0
  let teavaCount = 0, curbaCount = 0, legareCount = 0, pendingCount = 0
  let totalLungime = 0

  for (let r = 13; r <= range.e.r; r++) { // r=13 → R14
    const get = (c) => {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })]
      return cell ? cell.v : null
    }
    // strict (Jak r2 P1): `cell.v` al unei celule-eroare e CODUL erorii (#DIV/0! = 7, #N/A = 42 …) și TRUE ar deveni 1 → se verifică TIPUL celulei
    // înaintea extragerii valorilor: o eroare Excel oriunde în rând = refuz; cantitate booleană = refuz (cu rândul din Excel)
    if (strict) {
      for (let c = 0; c < 15; c++) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })]
        if (cell && cell.t === 'e') throw new Error(`Rândul ${r + 1}, coloana ${XLSX.utils.encode_col(c)}: eroare Excel (${cell.w || 'formulă invalidă'}); corectează centralizatorul`)
        // Jak r3 P2: formulă fără rezultat calculat salvat (citită cu sheetStubs + cellFormula: t 'z' / fără v) = valoare necunoscută, nu celulă goală
        if (cell && cell.f != null && (cell.t === 'z' || cell.v === undefined)) {
          throw new Error(`Rândul ${r + 1}, coloana ${XLSX.utils.encode_col(c)}: formulă fără rezultat calculat (${cell.f}); deschide fișierul în Excel, salvează-l și încarcă-l din nou`)
        }
      }
      const cantCell = sheet[XLSX.utils.encode_cell({ r, c: 6 })]
      if (cantCell && cantCell.t === 'b') throw new Error(`Rândul ${r + 1}: cantitatea e o valoare logică (${cantCell.v ? 'TRUE' : 'FALSE'}), nu o lungime`)
    }
    const poz = get(0)
    const lot = get(1)
    const serie = get(2)
    const tipRaw = get(3)
    const dimRaw = get(4)
    const sarja = get(5)
    const cantRaw = get(6)
    const tronsonRaw = get(7)
    const pozKmRaw = get(8)
    const suduraRaw = get(9)
    const pm = get(10)
    const paUt = get(11)
    const ut = get(12)
    const docRaw = get(13)
    const obs = get(14)

    // Verifică dacă rândul are vreo dată reală (orice celulă non-empty)
    const allEmpty = strict
      ? Array.from({length: 15}, (_, c) => get(c)).every(isEmpty)
      : isEmpty(poz) && isEmpty(serie) && isEmpty(tipRaw) && isEmpty(suduraRaw) && isEmpty(obs)

    // Skip rânduri care nu sunt rânduri de date (gap final after R353)
    // Detectăm sfârșit: 5 rânduri consecutive total goale după R14
    if (allEmpty && r > 14) {
      // continuă să citim chiar dacă sunt separator-uri (uneori sunt sute consecutive)
      // dar dacă atingem capătul foii (după rândul 360 nimic), oprim
    }
    if (allEmpty && r > 360) { if (strict) continue; break }

    const tipRand = classifyTipRand(serie, tipRaw, cantRaw, suduraRaw)
    if (strict && tipRand === 'separator' && Array.from({length: 15}, (_, c) => get(c)).some(v => !isEmpty(v))) {
      throw new Error(`Rândul ${r + 1}: date nerecunoscute; verifică centralizatorul`)
    }
    if (strict && cantRaw != null && !['', '·'].includes(String(cantRaw).trim())
        && (!Number.isFinite(Number(cantRaw)) || Number(cantRaw) <= 0
          || (typeof cantRaw === 'string' && !/^[+]?[0-9]+(?:\.[0-9]+)?$/.test(cantRaw.trim())))) {
      throw new Error(`Rândul ${r + 1}: cantitate invalidă / ambiguă`)
    }
    // strict: lungime_m e numeric(8,3) pe server → cantitatea BRUTĂ (înaintea rotunjirii de mai jos) cu > 3 zecimale = refuz, nu rotunjire
    if (strict && cantRaw != null && !['', '·'].includes(String(cantRaw).trim())
        && (typeof cantRaw === 'string' ? /\.[0-9]{4,}$/.test(cantRaw.trim())
          : Math.abs(Number(cantRaw) * 1000 - Math.round(Number(cantRaw) * 1000)) > 1e-6)) {
      throw new Error(`Rândul ${r + 1}: cantitatea ${cantRaw} are mai mult de 3 zecimale`)
    }

    if (tipRand === 'separator') {
      separatorsCount++
      rows.push({
        _row: r + 1,
        tip_rand: 'separator',
        lot: null, serie_unica: null, tip: null, dimensiune: null, sarja: null,
        lungime_m: null, sudura_cod: null, sudura_refacuta: false, sudura_sant_pending: false,
        pm_cod: null, pa_ut_cod: null, ut_cod: null,
        observatii: null, unghi_curba: null, import_metadata: null,
        _raw_poz_km: null,
      })
      continue
    }

    lastRealRow = r

    // Counts pe cod doc + tronson
    if (!isEmpty(docRaw)) {
      const d = String(docRaw).trim()
      codCounts[d] = (codCounts[d] || 0) + 1
    }
    if (!isEmpty(tronsonRaw)) {
      // Normalize TR1 → T1
      const t = String(tronsonRaw).trim().replace(/^TR/i, 'T')
      tronsonCounts[t] = (tronsonCounts[t] || 0) + 1
    }

    // Parse sudură + R suffix
    const sudParsed = parseSuduraCell(suduraRaw)

    // Detect pending șanț: serie + lungime > 0 + sudură empty + obs cu „SANT"
    let pending = false
    if (tipRand === 'teava' && !isEmpty(serie) && cantRaw && Number(cantRaw) > 0 && isEmpty(suduraRaw)) {
      const obsUpper = isEmpty(obs) ? '' : String(obs).toUpperCase()
      if (obsUpper.includes('SANT') || obsUpper.includes('ȘANȚ')) {
        pending = true
        pendingCount++
      }
    }

    // Normalize tip (CCC → CIC + log)
    let tip = isEmpty(tipRaw) ? null : String(tipRaw).trim()
    let importMetadata = null
    if (tip === 'CCC') {
      importMetadata = {
        auto_corrections: [{
          field: 'tip',
          original: 'CCC',
          normalized: 'CIC',
          reason: 'Typo Transgaz CCC normalized to CIC (curbă induction confecționare)',
        }]
      }
      tip = 'CIC'
      cccCorrections.push({ row: r + 1, poz })
    }
    // Default tip pentru teava dacă lipsă
    if (tipRand === 'teava' && !tip) tip = 'L360'

    // Dimensiune + unghi curbă
    let dimensiune = isEmpty(dimRaw) ? null : String(dimRaw).trim()
    let unghi = null
    if (tipRand === 'curba' && dimensiune) {
      unghi = extractUnghi(dimensiune)
      // Normalize ˚ → ° pentru consistency
      dimensiune = dimensiune.replace(/˚/g, '°')
    }

    // Lungime
    const lungime_m = cantRaw && Number(cantRaw) > 0 ? Number(Number(cantRaw).toFixed(4)) : null
    if (lungime_m && tipRand !== 'separator' && tipRand !== 'legare') {
      totalLungime += lungime_m
    }

    // Counts pe tip
    if (tipRand === 'teava') teavaCount++
    else if (tipRand === 'curba') curbaCount++
    else if (tipRand === 'legare') legareCount++

    rows.push({
      _row: r + 1,
      tip_rand: tipRand,
      lot: isEmpty(lot) ? null : String(lot).trim(),
      serie_unica: isEmpty(serie) ? null : String(serie).trim(),
      tip,
      dimensiune,
      sarja: isEmpty(sarja) ? null : String(sarja).trim(),
      lungime_m: tipRand === 'separator' || tipRand === 'legare' ? null : lungime_m,
      sudura_cod: sudParsed.cod,
      sudura_refacuta: sudParsed.refacuta,
      sudura_sant_pending: pending,
      pm_cod: isEmpty(pm) ? null : String(pm).trim(),
      pa_ut_cod: isEmpty(paUt) ? null : String(paUt).trim(),
      ut_cod: isEmpty(ut) ? null : String(ut).trim(),
      observatii: isEmpty(obs) ? null : String(obs).trim(),
      unghi_curba: unghi,
      import_metadata: importMetadata,
      _raw_poz_km: pozKmRaw,
    })
  }

  if (strict && (Object.keys(codCounts).length > 1 || Object.keys(tronsonCounts).length > 1)) {
    throw new Error('Centralizatorul conține mai multe documente / tronsoane; separă pachetul')
  }
  // Majoritary cod + tronson
  const codExcel = Object.entries(codCounts).sort((a,b) => b[1]-a[1])[0]?.[0] || null
  const tronsonExcel = Object.entries(tronsonCounts).sort((a,b) => b[1]-a[1])[0]?.[0] || null

  // Detectează km_start din primul rând real (NON-separator) cu POZ KM
  let detectedKmStart = null
  let detectedKmStartRaw = null
  for (const r of rows) {
    if (r.tip_rand === 'separator') continue
    if (r._raw_poz_km) {
      const norm = normalizePozKm(r._raw_poz_km)
      if (norm != null) {
        detectedKmStart = norm
        detectedKmStartRaw = String(r._raw_poz_km).trim()
        break
      }
    }
  }

  // Cleanup cod (strip „rev.X" suffix pentru match cu cod_document_full)
  let codClean = codExcel
  let revExcel = null
  if (codExcel) {
    const revMatch = codExcel.match(/rev\.?\s*(\d+)/i)
    if (revMatch) revExcel = parseInt(revMatch[1], 10)
    codClean = codExcel.replace(/\s+rev\.?\s*\d+/i, '').trim()
    // Normalize liniuțe vs underscore (30-GAZ-CTG1-DWG-00027 → 30_GAZ_CTG1_DWG_00027)
    codClean = codClean.replace(/-/g, '_')
  }

  return {
    rows,
    summary: {
      total: rows.length,
      teava: teavaCount,
      curba: curbaCount,
      legare: legareCount,
      separator: separatorsCount,
      pendingSant: pendingCount,
      totalLungime,
      cccCorrections,
      codExcel,
      codClean,
      revExcel,
      tronsonExcel,
      lastRealRow: lastRealRow + 1,
      detectedKmStart,
      detectedKmStartRaw,
    }
  }
}


// Aceleași coloane ca importul existent; identitatea / poziția sunt puse de server în PR6.
export const randCentralizator = r => ({
      tip_rand: r.tip_rand,
      lot: r.lot,
      serie_unica: r.serie_unica,
      tip: r.tip,
      dimensiune: r.dimensiune,
      sarja: r.sarja,
      lungime_m: r.lungime_m,
      sudura_cod: r.sudura_cod,
      sudura_refacuta: r.sudura_refacuta,
      sudura_sant_pending: r.sudura_sant_pending,
      pm_cod: r.pm_cod,
      pa_ut_cod: r.pa_ut_cod,
      ut_cod: r.ut_cod,
      observatii: r.observatii,
      unghi_curba: r.unghi_curba,
      import_metadata: r.import_metadata,
    })
