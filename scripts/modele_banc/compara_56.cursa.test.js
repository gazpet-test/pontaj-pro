// Cursa dintre verificarea căii și deschidere (r3, Jakarinos r2 P1 #2): fișierul cumulat e înlocuit cu un HARD LINK spre un
// fișier din „repo” imediat DUPĂ verificarea de dinainte (lstat). Doar verificarea pe handle-ul deschis (fstat + nlink) îl mai
// poate prinde. Fișier separat: înlocuiește lstatSync din node:fs doar aici, ca să declanșeze schimbarea exact după verificare.
import { describe, it, expect, vi, afterAll } from 'vitest'

const cursa = { tinta: null, faSchimbarea: null }
vi.mock('node:fs', async (orig) => {
  const m = await orig()
  return {
    ...m,
    lstatSync: (p, ...rest) => {
      const r = m.lstatSync(p, ...rest)
      if (cursa.tinta && p === cursa.tinta && cursa.faSchimbarea) { const f = cursa.faSchimbarea; cursa.faSchimbarea = null; f() }
      return r
    },
  }
})

const fs = await import('node:fs')
const { tmpdir } = await import('node:os')
const { join } = await import('node:path')
const { destinatie, REGISTRU } = await import('./compara_56.mjs')

const deSters = []
afterAll(() => { for (const d of deSters) fs.rmSync(d, { recursive: true, force: true }) })
const tmp = (p = 'banc56-cursa-') => { const d = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), p))); deSters.push(d); return d }

describe('P1 r3 — cursă: hard link pus între verificare și deschidere', () => {
  for (const [nume, scrie] of [['rezumat.csv', (d) => d.adaugaLa('rezumat.csv', 'rand\n', 'antet\n')], [REGISTRU, (d) => d.adaugaDurabil(REGISTRU, '{}\n')]]) {
    it(`${nume}: refuz pe handle, fișierul din repo rămâne neatins`, () => {
      const rad = tmp(), repo = tmp('banc56-repo-'), d = destinatie(rad)
      const p = join(rad, nume), tintaRepo = join(repo, 'fisier_repo.txt')
      fs.writeFileSync(p, 'vechi\n')
      fs.writeFileSync(tintaRepo, 'original\n')
      cursa.tinta = p
      cursa.faSchimbarea = () => { fs.unlinkSync(p); fs.linkSync(tintaRepo, p) }   // după lstat-ul verificării, înaintea deschiderii
      expect(() => scrie(d)).toThrow(/un singur nume/)
      expect(cursa.faSchimbarea).toBeNull()          // schimbarea chiar a avut loc în fereastră
      expect(fs.readFileSync(tintaRepo, 'utf8')).toBe('original\n')
      cursa.tinta = null
    })
  }
})
