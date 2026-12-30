// Cine vede fila „👥 Echipe”: o singură regulă (echipeVizibilitate.js), azi doar owner-ul; pregătită pentru șefi / manageri, NEACTIVATĂ.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { vedeFilaEchipe, ECHIPE_PENTRU_CEI_CU_ACCES } from './echipeVizibilitate.js'

describe('vizibilitatea filei „Echipe”', () => {
  it('azi: doar owner-ul (comutatorul pentru cei cu acces e OPRIT)', () => {
    expect(ECHIPE_PENTRU_CEI_CU_ACCES).toBe(false)
    expect(vedeFilaEchipe({ isOwner: true, areAccesProiect: true })).toBe(true)
    expect(vedeFilaEchipe({ isOwner: false, areAccesProiect: true })).toBe(false)
    expect(vedeFilaEchipe({ isOwner: 'true', areAccesProiect: true })).toBe(false)
    expect(vedeFilaEchipe()).toBe(false)
  })
  it('comutatorul pornit (după decizia owner-ului): oricine are acces la proiect; fără acces, nimeni în afară de owner', () => {
    expect(vedeFilaEchipe({ isOwner: false, areAccesProiect: true }, true)).toBe(true)
    expect(vedeFilaEchipe({ isOwner: false, areAccesProiect: false }, true)).toBe(false)
    expect(vedeFilaEchipe({ isOwner: true }, true)).toBe(true)
  })
  it('Execuție folosește regula în AMBELE locuri (bara de file și ecranul), fără altă condiție pe owner pentru fila Echipe', () => {
    const src = readFileSync(new URL('../Executie.jsx', import.meta.url), 'utf8')
    expect(src.match(/vedeFilaEchipe\(/g)?.length).toBe(2)
    expect(src).toMatch(/fileContext\(filaVizibila\(dreptRest\), vedeFilaEchipe\(/)
    expect(src).toMatch(/<EchipeTab [^>]*vede=\{vedeFilaEchipe\(/)
  })
})
