import { describe, it, expect } from 'vitest'
import { inPerioada, construiesteRanduri, numeFisierCesiuni } from './cesiuniExport.js'

describe('export cesiuni', () => {
  it('include capetele și acceptă limite goale', () => {
    expect(inPerioada('2026-03-01', '2026-03-01', '2026-03-31')).toBe(true)
    expect(inPerioada('2026-03-31', '2026-03-01', '2026-03-31')).toBe(true)
    expect(inPerioada('2026-04-01', '', '2026-03-31')).toBe(false)
    expect(inPerioada('2026-02-28', '2026-03-01', '')).toBe(false)
    expect(inPerioada(null, '', '')).toBe(true)
    expect(inPerioada(null, '2026-03-01', '')).toBe(false)
  })
  it('construiește rânduri numerice și totaluri, păstrând necunoscutele', () => {
    const result = construiesteRanduri([{ data_cesiune: '2026-03-01', cantitate_litri: '12.5', pret_total: '100', pret_per_litru: '8', status_compensare: 'altul' }, { cantitate_litri: 2, pret_total: 20, status_compensare: 'partial' }, {}])
    expect(result.litri).toBe(14.5)
    expect(result.valoare).toBe(120)
    expect(result.randuri[0]).toEqual(['01.03.2026', '', '', '', 12.5, 8, 100, '', '', 'altul', ''])
    expect(result.randuri[1][9]).toBe('Parțial')
    expect(result.randuri[2][4]).toBeNull()
    expect(result.randuri[2][6]).toBeNull()
    expect(result.randuri[2][9]).toBe('Necunoscut')
  })
  it('sanitizează numele fișierului', () => {
    expect(numeFisierCesiuni('Șantier / Țevi', '2026-01-01', '')).toBe('Cesiuni_motorina_Santier_Tevi_2026-01-01_toate.xlsx')
  })
})
