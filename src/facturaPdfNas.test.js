// Teste pentru legarea PDF-ului (re)generat de factură (facturaPdfNas.js): nas_synced:false, CAS pe versiunea salvată,
// verificarea rezultatului. Client fals; date fictive.
import { describe, it, expect } from 'vitest'
import { legaPdfDeFactura, versiuneSalvata } from './facturaPdfNas.js'

const V = '2026-12-24T09:00:00.123+00:00'

// Client fals: înregistrează cererea și întoarce răspunsul dat de test (sau aruncă)
function client(raspuns) {
  const cereri = []
  return {
    cereri,
    from: tabel => {
      const c = { tabel, filtre: {} }
      const q = {
        update: p => { c.update = p; return q },
        eq: (k, v) => { c.filtre[k] = v; return q },
        select: s => { c.select = s; cereri.push(c); return typeof raspuns === 'function' ? raspuns(c) : Promise.resolve(raspuns) },
      }
      return q
    },
  }
}

describe('legaPdfDeFactura', () => {
  it('pune pdf_path, status și nas_synced:false (nu atinge nas_path), pe id + versiunea salvată, cu select pentru numărul de rânduri', async () => {
    const cl = client({ data: [{ id: 42 }], error: null, status: 200 })
    expect(await legaPdfDeFactura(cl, 42, '2026/Factura_TEST.pdf', V)).toEqual({ ok: true })
    expect(cl.cereri).toHaveLength(1)
    expect(cl.cereri[0]).toEqual({ tabel: 'facturi_emise', update: { pdf_path: '2026/Factura_TEST.pdf', status: 'emisa', nas_synced: false },
      filtre: { id: 42, updated_at: V }, select: 'id' })
    expect('nas_path' in cl.cereri[0].update).toBe(false)
  })

  it('eroare 4xx = refuz sigur (nu „necunoscut”), mesaj fără „PDF generat”', async () => {
    const rez = await legaPdfDeFactura(client({ data: null, error: { message: 'permission denied' }, status: 403 }), 42, '2026/a.pdf', V)
    expect(rez.ok).toBe(false)
    expect(rez.necunoscut).toBe(false)
    expect(rez.mesaj).toContain('NU a fost actualizată')
    expect(rez.mesaj).toContain('Emailul NU a fost trimis')
    expect(rez.mesaj).not.toContain('PDF generat')
  })

  it('eroare 5xx / fără status = necunoscut', async () => {
    for (const status of [500, 503, undefined, 0]) {
      const rez = await legaPdfDeFactura(client({ data: null, error: { message: 'timeout' }, status }), 42, '2026/a.pdf', V)
      expect(rez).toMatchObject({ ok: false, necunoscut: true })
      expect(rez.mesaj).toContain('nu știm dacă')
    }
  })

  it('excepție de rețea = necunoscut', async () => {
    const rez = await legaPdfDeFactura(client(() => Promise.reject(new Error('Failed to fetch'))), 42, '2026/a.pdf', V)
    expect(rez).toMatchObject({ ok: false, necunoscut: true })
    expect(rez.mesaj).toContain('Failed to fetch')
  })

  it('0 rânduri (versiune schimbată între timp / ștearsă / fără drept) = conflict, eșec sigur', async () => {
    for (const data of [[], null, undefined, [{ id: 42 }, { id: 43 }]]) {
      const rez = await legaPdfDeFactura(client({ data, error: null, status: 200 }), 42, '2026/a.pdf', V)
      expect(rez).toMatchObject({ ok: false, necunoscut: false, conflict: true })
      expect(rez.mesaj).toContain('modificată între timp')
    }
  })

  it('fără id sau fără versiune nu trimite nimic', async () => {
    const cl = client({ data: [{ id: 1 }], error: null, status: 200 })
    expect((await legaPdfDeFactura(cl, null, '2026/a.pdf', V)).ok).toBe(false)
    for (const v of [null, undefined, '', 0, {}]) expect((await legaPdfDeFactura(cl, 42, '2026/a.pdf', v)).ok).toBe(false)
    expect(cl.cereri).toHaveLength(0)
  })
})

describe('versiuneSalvata', () => {
  it('ia updated_at întors de server (obiect sau listă cu exact un rând)', () => {
    expect(versiuneSalvata({ id: 1, updated_at: V })).toBe(V)
    expect(versiuneSalvata([{ id: 1, updated_at: V }])).toBe(V)
    expect(versiuneSalvata([])).toBeNull()
    expect(versiuneSalvata([{ updated_at: V }, { updated_at: V }])).toBeNull()
    expect(versiuneSalvata({ id: 1 })).toBeNull()
    expect(versiuneSalvata({ id: 1, updated_at: '' })).toBeNull()
    expect(versiuneSalvata(null)).toBeNull()
  })
})
