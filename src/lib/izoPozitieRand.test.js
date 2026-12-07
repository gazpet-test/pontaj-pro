import { describe, it, expect } from 'vitest'
import { pozitieMaxima, pozitieRandNou, adaugaRandLaFinal, citesteRandurilePachetului, mesajAdaugare, refuzSigur } from './izoPozitieRand.js'

// BD falsă pentru un pachet: rânduri { id, poz_in_pachet } + triggerul de inserare fn_executie_tevi_renumber
// (poziție ocupată → rândurile de la ea în jos se împing cu +1). hooks.inainteDeInsert simulează un alt utilizator.
function bd(pozitii, { eroareCitire = null, eroareInsert = null, hooks = {} } = {}) {
  const randuri = pozitii.map((p, i) => ({ id: i + 1, poz_in_pachet: p }))
  let nextId = randuri.length + 1, citiri = 0
  const inserate = []
  const insereaza = (payload) => {
    if (randuri.some(r => r.poz_in_pachet === payload.poz_in_pachet))
      for (const r of randuri) if (r.poz_in_pachet >= payload.poz_in_pachet) r.poz_in_pachet++
    const rand = { id: nextId++, ...payload }
    randuri.push(rand); inserate.push(rand)
    return rand
  }
  const supabase = {
    from() {
      const q = { filtre: [] }
      q.select = () => q
      q.eq = (c, v) => { q.filtre.push([c, v]); return q }
      q.order = (c, o) => { q.ord = [c, o]; return q }
      q.limit = async () => {
        citiri++
        if (eroareCitire) return { data: null, error: { message: eroareCitire } }
        const max = randuri.reduce((m, r) => Math.max(m, r.poz_in_pachet), 0)
        return { data: randuri.length ? [{ poz_in_pachet: max }] : [], error: null }
      }
      q.insert = (payload) => ({ select: () => ({ single: async () => {
        hooks.inainteDeInsert && hooks.inainteDeInsert(insereaza)
        if (eroareInsert) { if (eroareInsert.scrie) insereaza(payload); if (eroareInsert.arunca) throw new Error(eroareInsert.message); return { data: null, error: eroareInsert } }
        return { data: { ...insereaza(payload) }, error: null }
      } }) })
      return q
    },
  }
  return { supabase, randuri, inserate, citiri: () => citiri }
}
const payload = { tip_rand: 'teava', tip: 'L360' }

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
    const poz = Array.from({ length: 315 }, (_, i) => (i < 314 ? i + 1 : 346))
    const b = bd(poz)
    expect(await pozitieRandNou(b.supabase, 54, poz.map(p => ({ poz_in_pachet: p })))).toEqual({ ok: true, poz: 347 })
  })
  it('BD mai mare decât ecranul (altcineva a adăugat înainte) → BD câștigă', async () => {
    expect(await pozitieRandNou(bd([1, 20]).supabase, 1, [{ poz_in_pachet: 12 }])).toEqual({ ok: true, poz: 21 })
  })
  it('ecranul mai mare decât BD (citire întârziată) → ecranul câștigă', async () => {
    expect(await pozitieRandNou(bd([1, 5]).supabase, 1, [{ poz_in_pachet: 9 }])).toEqual({ ok: true, poz: 10 })
  })
  it('pachet gol → 1', async () => {
    expect(await pozitieRandNou(bd([]).supabase, 1, [])).toEqual({ ok: true, poz: 1 })
  })
  it('eroare la citire → nu ghicește o poziție', async () => {
    expect(await pozitieRandNou(bd([3], { eroareCitire: 'retea' }).supabase, 1, [{ poz_in_pachet: 3 }])).toEqual({ ok: false, eroare: 'retea' })
  })
})

describe('adaugaRandLaFinal', () => {
  it('pachet cu goluri: rândul nou ajunge ultimul, nimic nu se împinge', async () => {
    const b = bd([1, 2, 5, 9])
    const r = await adaugaRandLaFinal(b.supabase, { pachetId: 54, randuriLocale: [], payload, eValid: () => true })
    expect(r).toMatchObject({ stare: 'adaugat', laFinal: true, ecranValid: true, rand: { poz_in_pachet: 10, pachet_id: 54, tip_rand: 'teava' } })
    expect(b.randuri.map(x => x.poz_in_pachet)).toEqual([1, 2, 5, 9, 10])
  })
  it('vechiul calcul (nr. rânduri + 1 = 5) ar fi băgat rândul la mijloc — regresia din tichet', async () => {
    const b = bd([1, 2, 5, 9])
    await b.supabase.from().insert({ ...payload, pachet_id: 54, poz_in_pachet: 5 }).select().single()
    // triggerul a împins 5 → 6 și 9 → 10: rândul nou stă pe 5, înaintea a două rânduri existente
    expect(b.randuri.map(x => x.poz_in_pachet).sort((a, c) => a - c)).toEqual([1, 2, 5, 6, 10])
  })
  it('ecranul închis / alt pachet cât se citea poziția → nimic scris', async () => {
    const b = bd([1, 2])
    const r = await adaugaRandLaFinal(b.supabase, { pachetId: 1, randuriLocale: [], payload, eValid: () => false })
    expect(r).toEqual({ stare: 'abandonat' })
    expect(b.inserate).toEqual([])
  })
  it('ecranul închis DUPĂ inserare → scris, dar ecranValid=false (nu se aplică pe alt pachet)', async () => {
    const b = bd([1, 2])
    let apeluri = 0
    const r = await adaugaRandLaFinal(b.supabase, { pachetId: 1, randuriLocale: [], payload, eValid: () => ++apeluri === 1 })
    expect(r).toMatchObject({ stare: 'adaugat', ecranValid: false })
    expect(b.inserate).toHaveLength(1)
  })
  it('cursa (Jak P1): altcineva inserează între citire și inserare → detectată, laFinal=false', async () => {
    const b = bd([1, 346], { hooks: { inainteDeInsert: (ins) => { ins({ pachet_id: 1, poz_in_pachet: 347 }); ins({ pachet_id: 1, poz_in_pachet: 348 }) } } })
    const r = await adaugaRandLaFinal(b.supabase, { pachetId: 1, randuriLocale: [], payload, eValid: () => true })
    expect(r.stare).toBe('adaugat')
    expect(r.rand.poz_in_pachet).toBe(347)
    expect(r.laFinal).toBe(false)   // rândurile celuilalt au fost împinse la 348–349
  })
  it('eroare la citire → nimic scris', async () => {
    const b = bd([1], { eroareCitire: 'retea' })
    expect(await adaugaRandLaFinal(b.supabase, { pachetId: 1, randuriLocale: [], payload, eValid: () => true })).toEqual({ stare: 'eroare', eroare: 'retea' })
    expect(b.inserate).toEqual([])
  })
  it('eroare la inserare → eroare, nimic scris', async () => {
    const b = bd([1], { eroareInsert: { message: 'refuzat de garda fluxului', code: 'P0001' } })
    expect(await adaugaRandLaFinal(b.supabase, { pachetId: 1, randuriLocale: [], payload, eValid: () => true })).toEqual({ stare: 'eroare', eroare: 'refuzat de garda fluxului' })
    expect(b.inserate).toEqual([])
  })
})

describe('adaugaRandLaFinal — verificarea ordinii eșuează (Jak r2 #1)', () => {
  it('a doua citire a maximului dă eroare → laFinal=null (necunoscut, nu „la final”)', async () => {
    const b = bd([1, 2])
    let n = 0
    const orig = b.supabase.from
    b.supabase.from = () => { const q = orig(); const lim = q.limit; q.limit = async () => (++n === 2 ? { data: null, error: { message: 'timeout' } } : lim()); return q }
    const r = await adaugaRandLaFinal(b.supabase, { pachetId: 1, randuriLocale: [], payload, eValid: () => true })
    expect(r).toMatchObject({ stare: 'adaugat', laFinal: null })
    expect(b.inserate).toHaveLength(1)
  })
})

describe('mesajAdaugare', () => {
  it('succes doar cu ordine verificată + listă recitită', () => {
    expect(mesajAdaugare({ tip_rand: 'teava', poz: 347, laFinal: true, listaOk: true })).toEqual({ tip: 'succes', text: 'Rând teava adăugat' })
  })
  it('ordine necunoscută (null) → avertisment, nu succes', () => {
    const m = mesajAdaugare({ tip_rand: 'teava', poz: 347, laFinal: null, listaOk: true })
    expect(m.tip).toBe('avertisment'); expect(m.text).toMatch(/nu am putut verifica/)
  })
  it('cursă → avertisment cu poziția', () => {
    const m = mesajAdaugare({ tip_rand: 'curba', poz: 12, laFinal: false, listaOk: true })
    expect(m.tip).toBe('avertisment'); expect(m.text).toMatch(/poziția 12/)
  })
  it('lista nerecitită → avertisment care NU cere re-adăugarea', () => {
    const m = mesajAdaugare({ tip_rand: 'teava', poz: 5, laFinal: true, listaOk: false })
    expect(m.tip).toBe('avertisment'); expect(m.text).toMatch(/NU îl adăuga din nou/)
  })
})

describe('citesteRandurilePachetului', () => {
  const fals = (pagini) => {
    let i = 0
    const q = { select: () => q, eq: () => q, order: () => q, range: async () => pagini[i++] }
    return { from: () => q }
  }
  it('lipește paginile până la count', async () => {
    const r = await citesteRandurilePachetului(fals([{ data: [{ id: 1 }, { id: 2 }], error: null, count: 3 }, { data: [{ id: 3 }], error: null, count: 3 }]), 54)
    expect(r).toEqual({ ok: true, data: [{ id: 1 }, { id: 2 }, { id: 3 }] })
  })
  it('eroare → ok:false cu mesajul', async () => {
    expect(await citesteRandurilePachetului(fals([{ data: null, error: { message: 'retea' }, count: null }]), 54)).toEqual({ ok: false, eroare: 'retea' })
  })
})

describe('rezultat necunoscut la inserare (Jak r3 #3, L05)', () => {
  it('refuzSigur: SQLSTATE / PGRST = sigur; fără cod = necunoscut', () => {
    expect(refuzSigur({ code: '23505' })).toBe(true)
    expect(refuzSigur({ code: 'P0001' })).toBe(true)
    expect(refuzSigur({ code: '42501' })).toBe(true)   // RLS
  })
  it('coduri ambigue = necunoscut, nu refuz (Jak r4)', () => {
    for (const code of ['08007', '40003', '08006', '57014', '40001', 'XX000', 'PGRST116', 'PGRST301', '23', 'P0001X'])
      expect(refuzSigur({ code })).toBe(false)
  })
  it('08007 la inserare → stare necunoscut (se reconciliază)', async () => {
    const b = bd([1], { eroareInsert: { message: 'transaction resolution unknown', code: '08007', scrie: true } })
    expect((await adaugaRandLaFinal(b.supabase, { pachetId: 1, randuriLocale: [], payload, eValid: () => true })).stare).toBe('necunoscut')
    expect(refuzSigur({ message: 'TypeError: Failed to fetch', code: '' })).toBe(false)
    expect(refuzSigur(null)).toBe(false)
  })
  it('serverul a scris, răspunsul s-a pierdut (eroare fără cod) → necunoscut, nu eroare', async () => {
    const b = bd([1, 2], { eroareInsert: { message: 'Failed to fetch', code: '', scrie: true } })
    const r = await adaugaRandLaFinal(b.supabase, { pachetId: 1, randuriLocale: [], payload, eValid: () => true })
    expect(r).toEqual({ stare: 'necunoscut', eroare: 'Failed to fetch' })
    expect(b.inserate).toHaveLength(1)   // de aceea nu se cere repetarea
  })
  it('excepție aruncată de client → necunoscut', async () => {
    const b = bd([1], { eroareInsert: { message: 'socket hang up', arunca: true } })
    expect((await adaugaRandLaFinal(b.supabase, { pachetId: 1, randuriLocale: [], payload, eValid: () => true })).stare).toBe('necunoscut')
  })
  it('mesajul pentru necunoscut cere verificarea listei înainte de re-adăugare', () => {
    const m = mesajAdaugare({ tip_rand: 'teava', poz: undefined, laFinal: undefined, listaOk: true, necunoscut: true })
    expect(m.tip).toBe('avertisment'); expect(m.text).toMatch(/nu știm dacă s-a salvat/); expect(m.text).toMatch(/ÎNAINTE să-l adaugi din nou/)
  })
})

describe('citesteRandurilePachetului — pachetul se schimbă între pagini (Jak r3 #1)', () => {
  const fals = (pagini) => {
    let i = 0
    const q = { select: () => q, eq: () => q, order: () => q, range: async () => pagini[i++] }
    return { from: () => q }
  }
  it('count diferit pe a doua pagină → listă nesigură', async () => {
    const r = await citesteRandurilePachetului(fals([{ data: [{ id: 1 }, { id: 2 }], error: null, count: 3 }, { data: [{ id: 3 }, { id: 4 }], error: null, count: 4 }]), 54, 2)
    expect(r.ok).toBe(false)
  })
  it('id dublat (inserare care a împins rândurile) → listă nesigură, nu „completă”', async () => {
    const r = await citesteRandurilePachetului(fals([{ data: [{ id: 1 }, { id: 2 }], error: null, count: 4 }, { data: [{ id: 2 }, { id: 3 }], error: null, count: 4 }]), 54, 2)
    expect(r.ok).toBe(false)
  })
  it('o singură pagină (≤ pas) = instantaneu', async () => {
    expect(await citesteRandurilePachetului(fals([{ data: [{ id: 1 }, { id: 2 }], error: null, count: 2 }]), 54)).toEqual({ ok: true, data: [{ id: 1 }, { id: 2 }] })
  })
})
