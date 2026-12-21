// 20270306c (review Jakarinos r2 P1-2): cheia trackerului = numele EXACT din celula Excel, pe tot traseul fișier → parser → pregătirea importului.
// Fișierul e construit aici, în formatul raportului „Foaie de activitate zilnica” (antetul „Kilometraj”, coloanele fixe ale parserului).
import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx-js-style'
import { parseEvoGPSWorkbook } from './ImportEvoGPSModal.jsx'
import { pregatesteImport } from './lib/evogpsLegare.js'

// un tabel de vehicul: rândul cu numele, rândul antetului (Data … Kilometraj), o zi, un rând gol
function tabel(rows, nume, zi, km) {
  const r0 = rows.length
  rows.push([nume])
  const antet = []; antet[5] = 'Data'; antet[138] = 'Kilometraj'
  rows.push(antet)
  const d = []; d[5] = zi; d[99] = '01h 00m 00s'; d[118] = km; d[138] = 1000 + km
  rows.push(d)
  rows.push([])
  return r0
}
function fisier(...vehicule) {
  const rows = [['Foaie de activitate zilnica'], ['Versiune'], []]   // antetul raportului (parserul caută numele sub el)
  for (const [nume, zi, km] of vehicule) tabel(rows, nume, zi, km)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Foaie')
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
}

describe('parserul EvoGPS păstrează numele EXACT al trackerului', () => {
  it('„TRK A ” (spațiu la final) și „TRK A” rămân două trackere', () => {
    const v = parseEvoGPSWorkbook(fisier(['TRK A ', '12.12.2026', 10], ['TRK A', '12.12.2026', 20]))
    expect(v.map(x => x.evogps_name)).toEqual(['TRK A ', 'TRK A'])
    expect(v.map(x => x.days.length)).toEqual([1, 1])
  })
  it('spațiile duble din interior se păstrează', () => {
    const v = parseEvoGPSWorkbook(fisier(['PWT LIEBHERR  LGP 714', '12.12.2026', 5]))
    expect(v[0].evogps_name).toBe('PWT LIEBHERR  LGP 714')
  })
  it('de la fișier la import: legătura pe „TRK A” NU primește zilele trackerului „TRK A ”', () => {
    const v = parseEvoGPSWorkbook(fisier(['TRK A ', '12.12.2026', 10], ['TRK A', '13.12.2026', 20]))
    const legaturi = [{ id: 1, tracker_nume: 'TRK A', asset_id: 7, valabil_de_la: '2026-12-01', valabil_pana_la: null, anulata_la: null }]
    const r = pregatesteImport(v, legaturi)
    expect(r.legate.map(x => [x.raw_data.evogps_name, x.data, x.asset_id])).toEqual([['TRK A', '2026-12-13', 7]])
    expect(r.deLegat.map(x => [x.raw_data.evogps_name, x.data, x.asset_id])).toEqual([['TRK A ', '2026-12-12', null]])
  })
})
