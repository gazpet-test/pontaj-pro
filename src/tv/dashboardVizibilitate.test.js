import { describe, it, expect } from 'vitest'
import { vedeFilaDashboard, poateDeschideTv } from './dashboardVizibilitate.js'

describe('fila „Dashboard”: aceeași regulă ca filele de context (cine are proiectul deschis)', () => {
  it('owner sau acces la proiect = da; altfel nu', () => {
    expect(vedeFilaDashboard({ isOwner: true })).toBe(true)
    expect(vedeFilaDashboard({ areAccesProiect: true })).toBe(true)
    expect(vedeFilaDashboard({})).toBe(false)
    expect(vedeFilaDashboard({ isOwner: 'true', areAccesProiect: 1 })).toBe(false)   // doar adevărat explicit
  })
})

describe('butonul TV: garda rutei /tv/ (owner sau cheia EXACTĂ „executie”)', () => {
  it('owner da; cheia exactă da; sub-modulul, lipsa sau rândurile necitite (null) nu', () => {
    expect(poateDeschideTv({ isOwner: true })).toBe(true)
    expect(poateDeschideTv({ randuriAcces: [{ module: 'executie' }] })).toBe(true)
    expect(poateDeschideTv({ randuriAcces: [{ module: 'executie.echipe' }] })).toBe(false)
    expect(poateDeschideTv({ randuriAcces: [] })).toBe(false)
    expect(poateDeschideTv({ randuriAcces: null })).toBe(false)
  })
})
