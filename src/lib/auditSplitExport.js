// Registrul Excel al auditului split ANAF (Logistică → Split ANAF → Export), funcție pură peste XLSX (xlsx-js-style, dat de apelant).
// Scos din Logistica.jsx (review Jakarinos #1530 r63 P2): foaia „Detaliu” pica la `forEach` pentru că după `ws2['!cols'] = [...]` urma o
// linie care începea cu `[` — fără separator, JavaScript le lipea într-o indexare (`[...]['A','B',…]` → undefined.forEach). Aici nicio
// instrucțiune nu începe cu `[` (buclele `for … of` pe listele de coloane), iar testul construiește registrul cu librăria reală.
const COL_CENTRALIZATOR = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M']
const COL_DETALIU = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K']
const ANTET_STIL = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '2563EB' } } }
const nr = v => Number(v) || 0

export const TITLU_PERIOADA = { lunar: 'Lunar 12 luni', trim: 'Trimestrial', anual: 'Anual' }
export const categorieAnaf = c => c === 'firma_proprie' ? 'Firmă proprie' : c === 'comodat' ? 'Comodat' : 'Cesiune subcontractor'

/**
 * Construiește registrul: foaia „Centralizator” (rândurile perioadei + TOTAL) și, dacă există operațiuni, foaia „Detaliu (N op)”.
 * XLSX = modulul xlsx-js-style; subTab ∈ lunar | trim | anual; rows = rândurile vederii centralizatoare; detail = operațiunile (deja ordonate);
 * operator = numele din antet; acum = data generării.
 */
export function construiesteRegistruAuditSplit(XLSX, { subTab, rows, detail, operator, acum = new Date() }) {
  const wb = XLSX.utils.book_new()
  const headerRow = subTab === 'lunar' ? 'Luna' : subTab === 'trim' ? 'Trimestru' : 'An'
  const centralizator = [
    [`Audit Split ANAF — ${TITLU_PERIOADA[subTab] || subTab}`],
    [`Generat: ${acum.toLocaleString('ro-RO')} | Operator: ${operator || 'N/A'}`],
    [],
    [headerRow, 'Firmă proprie L', 'Firmă proprie Lei', 'Op firmă',
      'Comodat L', 'Comodat Lei', 'Op comodat',
      'Cesiune L', 'Cesiune Lei', 'Op cesiune',
      'TOTAL L', 'TOTAL Lei', 'TOTAL Op'],
  ]
  let sumL = 0, sumLei = 0, sumOp = 0, sumFirL = 0, sumFirLei = 0, sumComL = 0, sumComLei = 0, sumCesL = 0, sumCesLei = 0
  for (const r of rows || []) {
    const label = subTab === 'lunar' ? r.luna_label : subTab === 'trim' ? r.trim_label : r.year_num
    centralizator.push([
      label,
      nr(r.litri_firma), nr(r.lei_firma), r.nr_op_firma,
      nr(r.litri_comodat), nr(r.lei_comodat), r.nr_op_comodat,
      nr(r.litri_cesiune), nr(r.lei_cesiune), r.nr_op_cesiune,
      nr(r.litri_total), nr(r.lei_total), r.nr_op_total,
    ])
    sumFirL += nr(r.litri_firma); sumFirLei += nr(r.lei_firma)
    sumComL += nr(r.litri_comodat); sumComLei += nr(r.lei_comodat)
    sumCesL += nr(r.litri_cesiune); sumCesLei += nr(r.lei_cesiune)
    sumL += nr(r.litri_total); sumLei += nr(r.lei_total); sumOp += r.nr_op_total || 0
  }
  centralizator.push(['TOTAL', sumFirL, sumFirLei, '—', sumComL, sumComLei, '—', sumCesL, sumCesLei, '—', sumL, sumLei, sumOp])

  const ws1 = XLSX.utils.aoa_to_sheet(centralizator)
  ws1['!cols'] = [{ wch: 20 }, { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 10 }]
  if (ws1['A1']) ws1['A1'].s = { font: { bold: true, sz: 14 }, alignment: { horizontal: 'left' } }
  if (ws1['A2']) ws1['A2'].s = { font: { italic: true, sz: 10, color: { rgb: '666666' } } }
  // antetul tabelului (rândul 4) și rândul TOTAL
  for (const col of COL_CENTRALIZATOR) {
    const cell = ws1[`${col}4`]
    if (cell) cell.s = { ...ANTET_STIL, alignment: { horizontal: 'center' } }
  }
  const lastRow = centralizator.length
  for (const col of COL_CENTRALIZATOR) {
    const cell = ws1[`${col}${lastRow}`]
    if (cell) cell.s = { font: { bold: true }, fill: { fgColor: { rgb: 'FEF3C7' } } }
  }
  XLSX.utils.book_append_sheet(wb, ws1, 'Centralizator')

  if (detail && detail.length > 0) {
    const detailRows = [
      ['Data', 'Sursa', 'Categorie ANAF', 'Stație', 'Vehicul/Subcontractor', 'Nr înmatr', 'Litri', 'Preț/L', 'Valoare Lei', 'Nr factură', 'Observații'],
    ]
    for (const d of detail) {
      detailRows.push([
        d.data_op, d.sursa_record, categorieAnaf(d.categorie),
        d.statie_combustibil || '—',
        d.vehicul || d.subcontractor_nume || '—',
        d.nr_inmatriculare || '—',
        nr(d.cantitate_litri), nr(d.pret_per_litru), nr(d.valoare_lei),
        d.numar_factura || '—',
        (d.observatii || '').slice(0, 100),
      ])
    }
    const ws2 = XLSX.utils.aoa_to_sheet(detailRows)
    ws2['!cols'] = [{ wch: 12 }, { wch: 12 }, { wch: 20 }, { wch: 25 }, { wch: 30 }, { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 16 }, { wch: 40 }]
    for (const col of COL_DETALIU) {
      const cell = ws2[`${col}1`]
      if (cell) cell.s = ANTET_STIL
    }
    XLSX.utils.book_append_sheet(wb, ws2, `Detaliu (${detail.length} op)`)
  }
  return wb
}
