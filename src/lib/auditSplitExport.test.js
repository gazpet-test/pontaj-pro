// Exportul ANAF split (Logistică), construit cu librăria REALĂ xlsx-js-style — review Jakarinos #1530 r63 P2: pe codul vechi foaia Detaliu
// pica la `forEach` (după `ws2['!cols'] = [...]` urma o linie care începea cu `[`, lipite de JavaScript fără separator → undefined.forEach),
// deci exportul „cu detalii” dădea „Eroare export” de fiecare dată când existau operațiuni.
import { describe, it, expect } from 'vitest'
import XLSX from 'xlsx-js-style'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { construiesteRegistruAuditSplit, categorieAnaf } from './auditSplitExport.js'

const rows = [
  { luna_label: '2026-11', luna: '2026-11-01', litri_firma: '100', lei_firma: '700.5', nr_op_firma: 2, litri_comodat: 50, lei_comodat: 350, nr_op_comodat: 1, litri_cesiune: 0, lei_cesiune: 0, nr_op_cesiune: 0, litri_total: 150, lei_total: 1050.5, nr_op_total: 3 },
  { luna_label: '2026-10', luna: '2026-10-01', litri_firma: 20, lei_firma: 140, nr_op_firma: 1, litri_comodat: 0, lei_comodat: 0, nr_op_comodat: 0, litri_cesiune: 30, lei_cesiune: 210, nr_op_cesiune: 1, litri_total: 50, lei_total: 350, nr_op_total: 2 },
]
const detail = [
  { data_op: '2026-11-20', sursa_record: 'alimentare', record_id: 2, categorie: 'firma_proprie', statie_combustibil: 'Stația A', vehicul: 'Camion 1', nr_inmatriculare: 'PH 01 TST', cantitate_litri: '60', pret_per_litru: 7, valoare_lei: 420, numar_factura: 'F-1', observatii: 'x'.repeat(150) },
  { data_op: '2026-11-10', sursa_record: 'cesiune', record_id: 1, categorie: 'cesiune', subcontractor_nume: 'Sub SRL', cantitate_litri: 30, pret_per_litru: 7, valoare_lei: 210 },
]

describe('construiesteRegistruAuditSplit (xlsx-js-style real)', () => {
  it('cu operațiuni: registrul are Centralizator + „Detaliu (2 op)”, cu lățimile coloanelor și antetul stilizat (codul vechi: TypeError la forEach)', () => {
    const wb = construiesteRegistruAuditSplit(XLSX, { subTab: 'lunar', rows, detail, operator: 'Test', acum: new Date('2026-12-27T10:00:00Z') })
    expect(wb.SheetNames).toEqual(['Centralizator', 'Detaliu (2 op)'])
    const ws2 = wb.Sheets['Detaliu (2 op)']
    expect(ws2['!cols'].length).toBe(11)
    expect(ws2['A1'].v).toBe('Data'); expect(ws2['A1'].s).toMatchObject({ font: { bold: true } })
    expect(ws2['K1'].s).toMatchObject({ fill: { fgColor: { rgb: '2563EB' } } })
    // rândurile: categoria tradusă, lipsurile cu „—”, numerele ca numere, observațiile tăiate la 100
    expect([ws2['A2'].v, ws2['B2'].v, ws2['C2'].v, ws2['D2'].v, ws2['E2'].v, ws2['F2'].v, ws2['G2'].v, ws2['I2'].v, ws2['J2'].v]).toEqual(['2026-11-20', 'alimentare', 'Firmă proprie', 'Stația A', 'Camion 1', 'PH 01 TST', 60, 420, 'F-1'])
    expect(ws2['K2'].v.length).toBe(100)
    expect([ws2['C3'].v, ws2['D3'].v, ws2['E3'].v, ws2['F3'].v, ws2['J3'].v]).toEqual(['Cesiune subcontractor', '—', 'Sub SRL', '—', '—'])
    // registrul chiar se serializează (fișier .xlsx valid, nu doar obiect)
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
    expect(buf.length).toBeGreaterThan(1000)
    const recitit = XLSX.read(buf, { type: 'buffer' })
    expect(recitit.SheetNames).toEqual(['Centralizator', 'Detaliu (2 op)'])
  })
  it('Centralizator: antetul pe rândul 4, rândurile perioadei și TOTAL-ul însumat corect (textele numerice se convertesc)', () => {
    const wb = construiesteRegistruAuditSplit(XLSX, { subTab: 'lunar', rows, detail: [], operator: null })
    expect(wb.SheetNames).toEqual(['Centralizator'])   // fără operațiuni nu există foaia Detaliu
    const ws1 = wb.Sheets.Centralizator
    expect(ws1['A1'].v).toBe('Audit Split ANAF — Lunar 12 luni')
    expect(ws1['A2'].v).toContain('Operator: N/A')
    expect(ws1['A4'].v).toBe('Luna'); expect(ws1['A4'].s).toMatchObject({ font: { bold: true }, alignment: { horizontal: 'center' } })
    expect([ws1['A5'].v, ws1['B5'].v, ws1['C5'].v, ws1['D5'].v]).toEqual(['2026-11', 100, 700.5, 2])
    expect([ws1['A7'].v, ws1['B7'].v, ws1['C7'].v, ws1['D7'].v, ws1['H7'].v, ws1['K7'].v, ws1['L7'].v, ws1['M7'].v]).toEqual(['TOTAL', 120, 840.5, '—', 30, 200, 1400.5, 5])
    expect(ws1['A7'].s).toMatchObject({ fill: { fgColor: { rgb: 'FEF3C7' } } })
    expect(ws1['!cols'].length).toBe(13)
    expect(construiesteRegistruAuditSplit(XLSX, { subTab: 'trim', rows: [], detail: null }).Sheets.Centralizator['A4'].v).toBe('Trimestru')
    expect(categorieAnaf('comodat')).toBe('Comodat')
  })
  it('Logistica.jsx construiește registrul prin această funcție (nu mai are foile scrise inline)', () => {
    const s = readFileSync(fileURLToPath(new URL('../Logistica.jsx', import.meta.url)), 'utf8')
    expect(s).toMatch(/construiesteRegistruAuditSplit\(XLSX, \{ subTab, rows, detail, operator: profile\?\.name \}\)/)
    expect(s).not.toMatch(/ws2\['!cols'\]/)
  })
})
