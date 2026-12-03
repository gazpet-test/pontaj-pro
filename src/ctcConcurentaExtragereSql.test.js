// Probele de concurență CTC (supabase/tests/*_concurenta.sh) extrag secțiuni din migrări cu un bloc Python (heredoc <<'PY').
// 03.12.2026: proba 20270130b s-a oprit pe clusterul dispensabil — marcajul „\n-- ─── 2. Corpurile noi” e doar PREFIXUL rândului de titlu,
// iar restul rândului („ (generate): corpul aplicat …”, fără „--”) ajungea în SQL → eroare de sintaxă, migrarea neaplicată, 17 abateri în cascadă.
// Testul rulează blocul Python REAL al fiecărei probe pe fișierele din repo și verifică: (1) extragerea iese 0, (2) niciun rând de titlu
// („─── ”) nu apare în SQL-ul extras fără „--” în față, (3) mutantul cu vechea funcție `sectiune` (fără saltul la capăt de rând) e prins.
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const RADACINA = fileURLToPath(new URL('..', import.meta.url))
const PROBE = ['20270130b_ctc_acces_proiect_carte_concurenta.sh']

const pythonDisponibil = ['python3', 'python'].find((p) => {
  const r = spawnSync(p, ['--version'], { encoding: 'utf8' })
  return r.status === 0 && /^Python 3\./.test(`${r.stdout}${r.stderr}`.trim())
})

const SALT = "    if not inc.endswith('\\n'): i = t.index('\\n', i) + 1\n"

function pregateste(numeProba) {
  const sh = readFileSync(join(RADACINA, 'supabase/tests', numeProba), 'utf8')
  expect(sh.includes('\r')).toBe(false)
  const bloc = sh.split("<<'PY'\n")[1].split('\nPY\n')[0]
  const linie = sh.split('\n').find((l) => l.startsWith('python3 - '))
  expect(linie, 'apelul python3 din probă').toBeTruthy()
  const variabile = {}
  for (const m of sh.matchAll(/^([A-Z_]+)="\$RADACINA\/([^"]+)"$/gm)) variabile[m[1]] = join(RADACINA, m[2])
  const argumente = [...linie.matchAll(/"\$([A-Z_]+)"/g)].map((m) => m[1])
  expect(argumente.at(-1)).toBe('D')
  const cai = argumente.slice(0, -1).map((v) => {
    expect(variabile[v], `variabila ${v} din apel`).toBeTruthy()
    return variabile[v]
  })
  return { bloc, cai }
}

function extrage(bloc, cai) {
  const d = mkdtempSync(join(tmpdir(), 'ctc_conc_extr_'))
  try {
    const fisierPy = join(d, 'extrage.py')
    writeFileSync(fisierPy, bloc, 'utf8')
    const r = spawnSync(pythonDisponibil, ['-X', 'utf8', fisierPy, ...cai, d], { encoding: 'utf8' })
    const sql = {}
    for (const f of readdirSync(d)) if (f.endsWith('.sql')) sql[f] = readFileSync(join(d, f), 'utf8')
    return { cod: r.status, iesire: `${r.stdout}${r.stderr}`, sql }
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
}

// rândurile de titlu („-- ─── N. … ──────”) rupte: conțin linia de titlu „──” dar nu încep cu „--” (după spații)
const titluriRupte = (sql) => Object.entries(sql).flatMap(([f, t]) =>
  t.split('\n').filter((l) => l.includes('──') && !/^\s*--/.test(l)).map((l) => `${f}: ${l.slice(0, 80)}`))

describe.skipIf(!pythonDisponibil)('probele de concurență CTC: extragerea SQL-ului din migrări', () => {
  for (const proba of PROBE) {
    it(`${proba}: extragerea iese 0 și nu lasă resturi de titlu în SQL`, () => {
      const { bloc, cai } = pregateste(proba)
      expect(bloc.includes(SALT), 'funcția sectiune sare la capătul rândului de titlu').toBe(true)
      const r = extrage(bloc, cai)
      expect(r.cod, r.iesire).toBe(0)
      expect(Object.keys(r.sql).length).toBeGreaterThan(0)
      expect(titluriRupte(r.sql)).toEqual([])
    }, 60000)

    it(`${proba}: mutantul cu vechea funcție sectiune (fără salt) e prins`, () => {
      const { bloc, cai } = pregateste(proba)
      const mutant = bloc.replace(SALT, '')
      expect(mutant).not.toBe(bloc)
      const r = extrage(mutant, cai)
      expect(r.cod, r.iesire).toBe(0)
      expect(titluriRupte(r.sql).some((l) => l.startsWith('mig_f.sql:  (generate)') || / \(generate\): corpul aplicat/.test(l))).toBe(true)
    }, 60000)
  }
})
