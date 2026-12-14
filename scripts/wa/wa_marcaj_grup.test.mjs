// Legatura cu `npx vitest run`: porneste proba Node a marcajului de grup (test_wa_marcaj_grup.mjs: tabelul comun cu Python + comparatia directa) si cere
// codul 0. Proba ramane rulabila si singura (node scripts/wa/test_wa_marcaj_grup.mjs), iar mutantii o pornesc tot asa (mutanti_wa_colector.py).
import { test, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

test('marcajul de grup: aceeasi regula in Python si in browser (test_wa_marcaj_grup.mjs)', () => {
  const r = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'test_wa_marcaj_grup.mjs')], { encoding: 'utf8', maxBuffer: 1 << 24 })
  const iesire = (r.stdout || '') + (r.stderr || '')
  if (r.status !== 0) console.log(iesire)
  else console.log(iesire.split(String.fromCharCode(10)).filter((l) => /^(SARIT:|toate cele)/.test(l)).join(String.fromCharCode(10)))
  expect(r.status).toBe(0)
})
