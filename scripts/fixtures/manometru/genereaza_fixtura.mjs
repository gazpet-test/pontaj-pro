// Fixtura testelor diagramei din Excel-ul manometrului (src/ctc/ctcManometru.test.js): copia celulă cu celulă (tip + valoare + formatul numeric) a
// exportului real din teren, scrisă din nou ca .xls (BIFF8) FĂRĂ metadatele fișierului original (autorul / firma nu intră în repo-ul public).
// Rulare (originalul NU e în repo):  node scripts/fixtures/manometru/genereaza_fixtura.mjs <exportul_original.xls>
// Testul „fixtura = originalul” rulează doar unde originalul există (MANOMETRU_ORIGINAL sau calea implicită din test).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import XLSX from 'xlsx-js-style'

const [sursa] = process.argv.slice(2)
if (!sursa) { console.error('Folosire: node genereaza_fixtura.mjs <exportul_original.xls>'); process.exit(2) }
const wb = XLSX.read(fs.readFileSync(sursa), { type: 'buffer', cellFormula: true, sheetStubs: true, cellNF: true })
const nou = XLSX.utils.book_new()
for (const nume of wb.SheetNames) {
  const ws = wb.Sheets[nume], copie = {}
  for (const k of Object.keys(ws)) {
    if (k[0] === '!') continue
    const c = ws[k]
    copie[k] = { t: c.t, v: c.v, ...(c.z ? { z: c.z } : {}), ...(c.f ? { f: c.f } : {}) }
  }
  copie['!ref'] = ws['!ref']
  XLSX.utils.book_append_sheet(nou, copie, nume)
}
const tinta = path.join(path.dirname(fileURLToPath(import.meta.url)), 'manometru_grafico.xls')
fs.writeFileSync(tinta, XLSX.write(nou, { type: 'buffer', bookType: 'biff8' }))
const verif = XLSX.read(fs.readFileSync(tinta), { type: 'buffer', bookProps: true })
console.log('scris', tinta, 'metadate:', JSON.stringify(verif.Props || {}))
