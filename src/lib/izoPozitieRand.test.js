import { describe, it, expect } from 'vitest'
import { pozitieMaxima, pozitieRandNou } from './izoPozitieRand.js'

// supabase minimal: înregistrează filtrele și întoarce răspunsul dat
function fals(raspuns) {
  const apeluri = []
  const q = {
    from(t) { apeluri.push(['from', t]); return q },
    select(c) { apeluri.push(['select', c]); return q },
    eq(c, v) { apeluri.push(['eq', c, v]); return q },
    order(c, o) { apeluri.push(['order', c, o]); return q },
    limit(n) { apeluri.push(['limit', n]); return Promise.resolve(raspuns) },
  }
  return { q, apeluri }
}

describe('pozitieMaxima', () => {
  it('ia maximul, nu numărul de rânduri (pozițiile au goluri)', () => {
    expect(pozitieMaxima([{ poz_in_pachet: 1 }, { poz_in_pachet: 346 }, { poz_in_pachet: 7 }])).toBe(346)
  })
  it('ignoră null / nenumerice; listă goală = 0', () => {
    expect(pozitieMaxima([{ poz_in_pachet: null }, { poz_in_pachet: 'x' }, {}])).toBe(0)
    expect(pozitieMaxima([])).toBe(0)
    expect(pozitieMaxima(null)).toBe(0)
  })
})

describe('pozitieRandNou', () => {
  it('pachetul 54 (315 rânduri, max 346) → 347, nu 316', async () => {
    const locale = Array.from({ length: 315 }, (_, i) => ({ poz_in_pachet: i < 314 ? i + 1 : 346 }))
    const { q, apeluri } = fals({ data: [{ poz_in_pachet: 346 }], error: null })
    expect(await pozitieRandNou(q, 54, locale)).toEqual({ ok: true, poz: 347 })
    expect(apeluri).toContainEqual(['eq', 'pachet_id', 54])
    expect(apeluri).toContainEqual(['order', 'poz_in_pachet', { ascending: false }])
  })
  it('BD are un rând adăugat de altcineva, mai mare decât lista din ecran → BD câștigă', async () => {
    const { q } = fals({ data: [{ poz_in_pachet: 20 }], error: null })
    expect(await pozitieRandNou(q, 1, [{ poz_in_pachet: 12 }])).toEqual({ ok: true, poz: 21 })
  })
  it('pachet gol → 1', async () => {
    const { q } = fals({ data: [], error: null })
    expect(await pozitieRandNou(q, 1, [])).toEqual({ ok: true, poz: 1 })
  })
  it('eroare la citire → nu ghicește o poziție', async () => {
    const { q } = fals({ data: null, error: { message: 'retea' } })
    expect(await pozitieRandNou(q, 1, [{ poz_in_pachet: 3 }])).toEqual({ ok: false, eroare: 'retea' })
  })
})
