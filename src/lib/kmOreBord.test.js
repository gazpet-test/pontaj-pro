import { describe, it, expect } from 'vitest'
import { textSursaKmOre, incarcaKmOreBord, descrieCitireBord } from './kmOreBord.js'

// client fals ca supabase-js: from().select().eq() → { data, error }
const client = (rasp) => {
  const cereri = []
  return {
    cereri,
    from: (t) => ({ select: (s) => ({ eq: async (c, v) => { cereri.push({ t, s, c, v }); return rasp } }) }),
  }
}

describe('textSursaKmOre', () => {
  it('bord + parcurs EvoGPS, cu data în format românesc', () => {
    const t = textSursaKmOre({ bord_val: 225815, bord_data: '2026-12-16', bord_sursa: 'alimentare', bord_sursa_id: 6470, parcurs_evogps: 318.4, randuri_evogps_nesigure: 0, citiri_respinse: 0 }, 'km')
    expect(t).toBe(`bord ${(225815).toLocaleString('ro-RO')} km (alimentarea #6470 din 16.12.2026) + 318 km EvoGPS de după`)
  })
  it('fără parcurs, cu zile EvoGPS neadunate și citiri respinse (ore)', () => {
    const t = textSursaKmOre({ bord_val: 7590, bord_data: '2026-12-17', bord_sursa: 'fleetlink', bord_sursa_id: 9, parcurs_evogps: 0, randuri_evogps_nesigure: 2, citiri_respinse: 1 }, 'ore')
    expect(t).toContain('contorul FleetLink din 17.12.2026')
    expect(t).toContain('(fără parcurs EvoGPS de după)')
    expect(t).toContain('2 zile EvoGPS neadunate')
    expect(t).toContain('1 citire de bord respinsă (de verificat)')
    expect(t).toContain(' h ')
  })
  it('fără ancoră: spune că se folosește maximul surselor doar dacă există citiri respinse', () => {
    expect(textSursaKmOre({ bord_val: null, citiri_respinse: 2 }, 'km')).toMatch(/^nicio citire de bord sigură.*2 citiri de bord respinse/)
    expect(textSursaKmOre({ bord_val: null, citiri_respinse: 0 }, 'km')).toBeNull()
    expect(textSursaKmOre(null, 'km')).toBeNull()
  })
  it('sursele cunoscute și una necunoscută', () => {
    expect(descrieCitireBord('fisa', 4)).toBe('fișa de service #4')
    expect(descrieCitireBord('ajustare', 7)).toBe('ajustarea manuală #7')
    expect(descrieCitireBord('altceva', 1)).toBe('o citire de bord')
  })
})

describe('incarcaKmOreBord', () => {
  it('împarte rândurile pe km / ore și cere doar activul dat', async () => {
    const c = client({ data: [{ tip: 'km', bord_val: 1 }, { tip: 'ore', bord_val: 2 }], error: null })
    const r = await incarcaKmOreBord(c, '182')
    expect(r).toEqual({ km: { tip: 'km', bord_val: 1 }, ore: { tip: 'ore', bord_val: 2 }, lipsa: false, eroare: null })
    expect(c.cereri).toHaveLength(1)
    expect(c.cereri[0]).toMatchObject({ t: 'v_active_km_ore_bord', c: 'activ_id', v: 182 })
  })
  it('view-ul lipsă (înainte de migrare) = fără informație, nu eroare', async () => {
    for (const code of ['PGRST205', '42P01']) {
      const r = await incarcaKmOreBord(client({ data: null, error: { code, message: 'nu exista' } }), 1)
      expect(r).toEqual({ km: null, ore: null, lipsa: true, eroare: null })
    }
  })
  it('PGRST200 (eroare de relație) NU înseamnă view lipsă', async () => {
    const r = await incarcaKmOreBord(client({ data: null, error: { code: 'PGRST200', message: 'relatie' } }), 1)
    expect(r).toEqual({ km: null, ore: null, lipsa: false, eroare: 'relatie' })
  })
  it('altă eroare se întoarce ca eroare (L18), nu ca listă goală', async () => {
    const r = await incarcaKmOreBord(client({ data: null, error: { code: '57014', message: 'timeout' } }), 1)
    expect(r.eroare).toBe('timeout')
    expect(r.lipsa).toBe(false)
  })
  it('id invalid: nicio cerere', async () => {
    const c = client({ data: [], error: null })
    expect(await incarcaKmOreBord(c, 'x')).toEqual({ km: null, ore: null, lipsa: false, eroare: null })
    expect(c.cereri).toHaveLength(0)
  })
})
