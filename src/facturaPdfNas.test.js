// Teste pentru legarea PDF-ului (re)generat de factură (facturaPdfNas.js): nas_synced:false + verificarea rezultatului.
import { describe, it, expect } from 'vitest'
import { legaPdfDeFactura } from './facturaPdfNas.js'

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
  it('pune pdf_path, status și nas_synced:false (nu atinge nas_path), pe id-ul facturii, cu select pentru numărul de rânduri', async () => {
    const cl = client({ data: [{ id: 42 }], error: null, status: 200 })
    expect(await legaPdfDeFactura(cl, 42, '2026/Factura_TEST.pdf')).toEqual({ ok: true })
    expect(cl.cereri).toHaveLength(1)
    expect(cl.cereri[0]).toEqual({ tabel: 'facturi_emise', update: { pdf_path: '2026/Factura_TEST.pdf', status: 'emisa', nas_synced: false }, filtre: { id: 42 }, select: 'id' })
    expect('nas_path' in cl.cereri[0].update).toBe(false)
  })

  it('eroare 4xx = refuz sigur (nu „necunoscut”), mesaj fără „PDF generat”', async () => {
    const rez = await legaPdfDeFactura(client({ data: null, error: { message: 'permission denied' }, status: 403 }), 42, '2026/a.pdf')
    expect(rez.ok).toBe(false)
    expect(rez.necunoscut).toBe(false)
    expect(rez.mesaj).toContain('NU a fost actualizată')
    expect(rez.mesaj).toContain('Emailul NU a fost trimis')
    expect(rez.mesaj).not.toContain('PDF generat')
  })

  it('eroare 5xx / fără status = necunoscut', async () => {
    for (const status of [500, 503, undefined, 0]) {
      const rez = await legaPdfDeFactura(client({ data: null, error: { message: 'timeout' }, status }), 42, '2026/a.pdf')
      expect(rez).toMatchObject({ ok: false, necunoscut: true })
      expect(rez.mesaj).toContain('nu știm dacă')
    }
  })

  it('excepție de rețea = necunoscut', async () => {
    const rez = await legaPdfDeFactura(client(() => Promise.reject(new Error('Failed to fetch'))), 42, '2026/a.pdf')
    expect(rez).toMatchObject({ ok: false, necunoscut: true })
    expect(rez.mesaj).toContain('Failed to fetch')
  })

  it('0 rânduri actualizate (ștearsă / fără drept) = eșec', async () => {
    for (const data of [[], null, undefined, [{ id: 42 }, { id: 43 }]]) {
      const rez = await legaPdfDeFactura(client({ data, error: null, status: 200 }), 42, '2026/a.pdf')
      expect(rez).toMatchObject({ ok: false, necunoscut: false })
    }
  })

  it('fără id nu trimite nimic', async () => {
    const cl = client({ data: [{ id: 1 }], error: null, status: 200 })
    expect((await legaPdfDeFactura(cl, null, '2026/a.pdf')).ok).toBe(false)
    expect(cl.cereri).toHaveLength(0)
  })
})
