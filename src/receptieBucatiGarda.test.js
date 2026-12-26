import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { verificaSerii, rezultatInsert, bucatiPeComanda, cheieSerie } from './receptieBucatiGarda.js'

describe('recepția de bucăți nu se salvează de două ori', () => {
  it('seriile deja recepționate pe comandă sunt refuzate (cu spații / litere mici)', () => {
    const r = verificaSerii([{ serie: ' ab 123 ' }, { serie: 'X9' }], [{ serie: 'AB123' }])
    expect(r.eroare).toMatch(/AB123/)
    expect(r.eroare).toMatch(/deja recepționate/)
  })
  it('seria repetată în același formular e refuzată', () => {
    expect(verificaSerii([{ serie: 'S1' }, { serie: 's1' }], []).eroare).toMatch(/de două ori/)
  })
  it('serii noi / fără serie trec', () => {
    expect(verificaSerii([{ serie: 'S1' }, { serie: '' }, { serie: null }, { serie: 'S2' }], [{ serie: 'S3' }, { serie: null }]).eroare).toBe('')
    expect(cheieSerie('  ')).toBeNull()
  })

  it('rezultatul INSERT: 4xx = eșec sigur, rețea / 5xx / fără status = necunoscut (nu se reîncearcă orbește)', () => {
    expect(rezultatInsert({ error: null, status: 201 })).toBe('ok')
    expect(rezultatInsert({ error: { code: '23505' }, status: 409 })).toBe('esec')
    expect(rezultatInsert({ error: { message: 'Failed to fetch' }, status: 0 })).toBe('necunoscut')
    expect(rezultatInsert({ error: { message: 'x' }, status: 503 })).toBe('necunoscut')
    expect(rezultatInsert({ error: { message: 'x' } })).toBe('necunoscut')
  })

  it('bucățile existente se citesc TOATE (keyset pe id, peste plafonul de 1.000)', async () => {
    const toate = Array.from({ length: 2345 }, (_, i) => ({ id: i + 1, serie: 'S' + (i + 1), created_at: '2026-12-01' }))
    const cereri = []
    const fals = {
      from: () => {
        const st = { gt: null, lim: null, eq: null }
        const q = {
          select: () => q, eq: (c, v) => { st.eq = [c, v]; return q }, order: () => q,
          limit: n => { st.lim = Math.min(n, 1000); return q }, gt: (c, v) => { st.gt = v; return q },
          then: (ok, ko) => { cereri.push({ ...st }); const d = toate.filter(r => st.gt == null || r.id > st.gt).slice(0, st.lim); return Promise.resolve({ data: d, error: null }).then(ok, ko) },
        }
        return q
      },
    }
    const r = await bucatiPeComanda(fals, 77)
    expect(r).toHaveLength(2345)
    expect(cereri.every(c => c.eq[0] === 'comanda_furnizor_id' && c.eq[1] === 77)).toBe(true)
  })

  it('ecranul: blocare din primul click, după succes și după rezultat necunoscut', () => {
    const src = readFileSync(new URL('./ReceptieBucatiModal.jsx', import.meta.url), 'utf8')
    const save = src.slice(src.indexOf('const handleSave = async'), src.indexOf('if (!open) return null'))
    expect(save).toMatch(/if \(inZbor\.current \|\| salvat \|\| necunoscut\) return/)
    expect(save).toMatch(/inZbor\.current = true/)
    expect(save).toMatch(/verificaSerii\(linii, deja\)/)
    expect(save).toMatch(/setSalvat\(true\)/)
    expect(src).toMatch(/disabled=\{blocat\}/)
  })
})
