// Cine vede fila „👥 Echipe”: o singură regulă (echipeVizibilitate.js), deschisă din 30.12.2026 celor cu acces la proiect (decizia owner-ului).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { vedeFilaEchipe, ECHIPE_PENTRU_CEI_CU_ACCES } from './echipeVizibilitate.js'

describe('vizibilitatea filei „Echipe”', () => {
  it('azi: cei cu acces la proiect și owner-ul (comutatorul e PORNIT); fără acces la proiect, nu', () => {
    expect(ECHIPE_PENTRU_CEI_CU_ACCES).toBe(true)
    expect(vedeFilaEchipe({ isOwner: true, areAccesProiect: true })).toBe(true)
    expect(vedeFilaEchipe({ isOwner: false, areAccesProiect: true })).toBe(true)
    expect(vedeFilaEchipe({ isOwner: false, areAccesProiect: false })).toBe(false)
    expect(vedeFilaEchipe({ isOwner: 'true', areAccesProiect: false })).toBe(false)
    expect(vedeFilaEchipe()).toBe(false)
  })
  it('comutatorul oprit (revenire): doar owner-ul', () => {
    expect(vedeFilaEchipe({ isOwner: false, areAccesProiect: true }, false)).toBe(false)
    expect(vedeFilaEchipe({ isOwner: true }, false)).toBe(true)
  })
  it('Execuție folosește regula în AMBELE locuri (bara de file și ecranul), fără altă condiție pe owner pentru fila Echipe', () => {
    const src = readFileSync(new URL('../Executie.jsx', import.meta.url), 'utf8')
    expect(src.match(/vedeFilaEchipe\(/g)?.length).toBe(2)
    expect(src).toMatch(/fileContext\(filaVizibila\(dreptRest\), vedeFilaEchipe\(/)
    expect(src).toMatch(/<EchipeTab [^>]*vede=\{vedeFilaEchipe\(/)
  })
})
