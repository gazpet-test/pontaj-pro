// Regula importului fișei gestionarului: utilajele deja alimentate prin QR din același rezervor, în aceeași zi, nu se mai importă.
// Așteptările sunt scrise de mână (L25); paritatea cu trigger-ul fn_alimentari_auto_rezervor e pe un tabel de cazuri.
import { describe, it, expect } from 'vitest'
import { cheieStatie, rezervoarePentruStatie, separaDejaPrinQr, perimetruCitireQr, citesteQrRezervor, citesteRezervoare, mesajImportFisa } from './importFisaQr.js'
import { paginareKeyset } from '../hrDeciziiUtil.js'

const REZ = [
  { id: 1, nume: 'Gazpet - Oscar 1 LOT1', activ: true },
  { id: 2, nume: 'Gazpet - Oscar 2 LOT2', activ: true },
  { id: 3, nume: 'Gazpet - Oscar 3 vechi', activ: false },
  { id: 4, nume: 'Rompetrol Ploiesti', activ: true },
]

describe('paritatea cu trigger-ul fn_alimentari_auto_rezervor (LOWER(TRIM(nume)) = LOWER(TRIM(statie)) AND activ)', () => {
  // [stația din fișă, rezervoarele potrivite] — valori derivate de mână din regula SQL
  const CAZURI = [
    ['Gazpet - Oscar 1 LOT1', [1]],
    ['  gazpet - oscar 1 lot1  ', [1]],            // TRIM scoate spațiile de la capete, LOWER literele mari
    ['GAZPET - OSCAR 2 LOT2', [2]],
    ['Gazpet - Oscar 1 LOT1\t', []],              // TRIM din PostgreSQL NU scoate tab-ul
    ['Gazpet -  Oscar 1 LOT1', []],               // spațiul din interior contează
    ['Gazpet - Oscar 3 vechi', []],               // rezervor inactiv: trigger-ul nu-l pune
    ['Gazpet - Oscar 1', []],                     // nu e subșir
    ['', []], [null, []], [undefined, []],
  ]
  for (const [statie, astept] of CAZURI) {
    it(`„${statie}” → ${JSON.stringify(astept)}`, () => expect(rezervoarePentruStatie(statie, REZ)).toEqual(astept))
  }
  it('nume care diferă doar prin litere mari → ambele', () => {
    expect(rezervoarePentruStatie('oscar x', [{ id: 7, nume: 'Oscar X', activ: true }, { id: 8, nume: 'OSCAR X', activ: true }])).toEqual([7, 8])
  })
  it('cheieStatie', () => { expect(cheieStatie(' A b ')).toBe('a b'); expect(cheieStatie(null)).toBe(null) })
})

describe('separaDejaPrinQr', () => {
  const rand = (active_id, data_alimentare, statie_combustibil, cantitate_litri = 50) => ({ active_id, data_alimentare, statie_combustibil, cantitate_litri })
  const QR = [
    { active_id: 101, data_alimentare: '2026-12-07', rezervor_id: 1 },
    { active_id: 102, data_alimentare: '2026-12-06', rezervor_id: 2 },
  ]
  it('același utilaj + aceeași zi + același rezervor = „deja prin QR”; orice altă combinație se importă', () => {
    const r = [
      rand(101, '2026-12-07', 'Gazpet - Oscar 1 LOT1', 80),   // QR → sare (indiferent de litri)
      rand(101, '2026-12-07', 'gazpet - oscar 1 lot1 ', 20),  // aceeași stație scrisă altfel → sare
      rand(101, '2026-12-08', 'Gazpet - Oscar 1 LOT1'),       // altă zi → se importă
      rand(101, '2026-12-07', 'Gazpet - Oscar 2 LOT2'),       // alt rezervor → se importă
      rand(103, '2026-12-07', 'Gazpet - Oscar 1 LOT1'),       // alt utilaj → se importă
      rand(101, '2026-12-07', 'Rompetrol Ploiesti'),          // stație care e alt „rezervor” (fără QR) → se importă
      rand(101, '2026-12-07', null),                          // fără stație → nu atinge stocul → se importă
      rand(102, '2026-12-06', 'GAZPET - OSCAR 2 LOT2'),       // QR → sare
    ]
    const { deImportat, dejaQr } = separaDejaPrinQr(r, REZ, QR)
    expect(dejaQr).toEqual([r[0], r[1], r[7]])
    expect(deImportat).toEqual([r[2], r[3], r[4], r[5], r[6]])
  })
  it('data din BD cu oră / timestamp → se compară ziua', () => {
    const { dejaQr } = separaDejaPrinQr([rand(101, '2026-12-07', 'Gazpet - Oscar 1 LOT1')], REZ, [{ active_id: 101, data_alimentare: '2026-12-07T00:00:00', rezervor_id: 1 }])
    expect(dejaQr).toHaveLength(1)
  })
  it('stație potrivită cu mai multe rezervoare (trigger-ul ar alege unul oarecare) → „ambigue”: nu se importă, nu se ghicește', () => {
    const rez = [{ id: 7, nume: 'Oscar X', activ: true }, { id: 8, nume: 'OSCAR X', activ: true }]
    const r = [rand(101, '2026-12-07', 'oscar x'), rand(102, '2026-12-07', 'OSCAR X')]
    const s = separaDejaPrinQr(r, rez, [{ active_id: 101, data_alimentare: '2026-12-07', rezervor_id: 8 }])
    expect(s.ambigue).toEqual(r)
    expect(s.dejaQr).toEqual([])
    expect(s.deImportat).toEqual([])
  })
  it('fără QR → totul se importă; QR fără rezervor (ignorat)', () => {
    const r = [rand(101, '2026-12-07', 'Gazpet - Oscar 1 LOT1')]
    expect(separaDejaPrinQr(r, REZ, []).deImportat).toEqual(r)
    expect(separaDejaPrinQr(r, REZ, [{ active_id: 101, data_alimentare: '2026-12-07', rezervor_id: null }]).deImportat).toEqual(r)
  })
})

describe('mesajImportFisa', () => {
  const r = (i) => ({ data_alimentare: '2026-12-07', activ_label: `UT${i}`, cantitate_litri: 10 + i })
  it('importat + duplicate + deja prin QR, fiecare cu lista lui', () => {
    expect(mesajImportFisa({ inserate: 3, cuSantier: 3, sarite: [r(1)], dejaQr: [r(2), r(3)] })).toEqual({ tip: 'success',
      text: '✓ Import reușit: 3 alimentări cu șantier asociat · 1 rânduri sărite ca duplicate (2026-12-07 · UT1 · 11 L) · 2 rânduri sărite: deja trimise prin QR din rezervor (2026-12-07 · UT2 · 12 L; 2026-12-07 · UT3 · 13 L)' })
  })
  it('nimic importat: motivele spuse (duplicate și / sau QR)', () => {
    expect(mesajImportFisa({ inserate: 0, cuSantier: 0, sarite: [r(1), r(2)] }).text).toBe('Nimic de importat: 2 rânduri există deja')
    expect(mesajImportFisa({ inserate: 0, cuSantier: 0, dejaQr: [r(1)] }).text).toBe('Nimic de importat: 1 rânduri deja trimise prin QR din rezervor (2026-12-07 · UT1 · 11 L)')
  })
  it('stațiile ambigue apar separat, ca avertisment', () => {
    const m = mesajImportFisa({ inserate: 1, cuSantier: 1, ambigue: [r(4)] })
    expect(m.tip).toBe('warn')
    expect(m.text).toBe('✓ Import reușit: 1 alimentări cu șantier asociat · 1 rânduri NEimportate: stația se potrivește cu mai multe rezervoare cu același nume — corectați numele rezervoarelor (2026-12-07 · UT4 · 14 L)')
    expect(mesajImportFisa({ inserate: 0, cuSantier: 0, ambigue: [r(4)] }).tip).toBe('warn')
  })
  it('peste 5 → „… +N”; fără șantier numărat separat', () => {
    const t = mesajImportFisa({ inserate: 4, cuSantier: 1, dejaQr: [1, 2, 3, 4, 5, 6, 7].map(r) }).text
    expect(t).toMatch(/^✓ Import reușit: 4 alimentări \(1 cu șantier, 3 fără\) · 7 rânduri sărite: deja trimise prin QR din rezervor \(.*UT5 · 15 L … \+2\)$/)
  })
})

describe('perimetruCitireQr + citesteQrRezervor', () => {
  it('doar rândurile care ating un rezervor intră în citire', () => {
    const r = [
      { active_id: 105, data_alimentare: '2026-12-09', statie_combustibil: 'Gazpet - Oscar 1 LOT1' },
      { active_id: 101, data_alimentare: '2026-12-01', statie_combustibil: 'gazpet - oscar 2 lot2' },
      { active_id: 999, data_alimentare: '2026-11-01', statie_combustibil: 'OMV' },
    ]
    expect(perimetruCitireQr(r, REZ)).toEqual({ deLa: '2026-12-01', panaLa: '2026-12-09', activeIds: [101, 105] })
    expect(perimetruCitireQr([r[2]], REZ)).toBe(null)
  })
  // client fals cu semantica PostgREST: filtrele chiar filtrează, plafonul de 1000 de rânduri pe pagină
  function clientFals(randuri, { eroare } = {}) {
    const cereri = []
    return {
      cereri,
      from: (t) => {
        const f = []; let lim = 1000
        const b = {
          select: () => b, eq: (c, v) => { f.push(r => r[c] === v); return b }, not: (c, op, v) => { f.push(r => r[c] !== null); return b },
          in: (c, v) => { f.push(r => v.includes(r[c])); return b }, gte: (c, v) => { f.push(r => r[c] >= v); return b }, lte: (c, v) => { f.push(r => r[c] <= v); return b },
          gt: (c, v) => { f.push(r => r[c] > v); return b }, order: () => b, limit: (n) => { lim = Math.min(n, 1000); return b },
          then: (ok, er) => { cereri.push(t); return Promise.resolve(eroare ? { data: null, error: eroare } : { data: randuri.filter(r => f.every(x => x(r))).sort((a, b2) => a.id - b2.id).slice(0, lim), error: null }).then(ok, er) },
        }
        return b
      },
    }
  }
  it('citește TOATE paginile (peste 1000 de rânduri) și doar QR din rezervor, în perimetru', async () => {
    const randuri = []
    for (let i = 1; i <= 2500; i++) randuri.push({ id: i, active_id: 101, data_alimentare: '2026-12-07', rezervor_id: 1, qr_sursa: 'oscar' })
    randuri.push({ id: 3001, active_id: 101, data_alimentare: '2026-12-07', rezervor_id: null, qr_sursa: 'oscar' })
    randuri.push({ id: 3002, active_id: 101, data_alimentare: '2026-12-07', rezervor_id: 1, qr_sursa: 'rompetrol' })
    randuri.push({ id: 3003, active_id: 101, data_alimentare: '2026-12-20', rezervor_id: 1, qr_sursa: 'oscar' })
    randuri.push({ id: 3004, active_id: 555, data_alimentare: '2026-12-07', rezervor_id: 1, qr_sursa: 'oscar' })
    const c = clientFals(randuri)
    const r = await citesteQrRezervor(c, { deLa: '2026-12-01', panaLa: '2026-12-09', activeIds: [101] }, paginareKeyset)
    expect(r).toHaveLength(2500)
    expect(c.cereri.length).toBe(4)   // 1000 + 1000 + 500 + pagina goală
  })
  it('eroarea de citire se aruncă (importul se oprește, nu se face orbește)', async () => {
    const c = clientFals([], { eroare: { message: 'conexiune' } })
    await expect(citesteQrRezervor(c, { deLa: '2026-12-01', panaLa: '2026-12-09', activeIds: [101] }, paginareKeyset)).rejects.toBeTruthy()
  })
  it('citesteRezervoare: toate paginile (peste plafonul de 1000), eroarea se aruncă', async () => {
    const rez = Array.from({ length: 1203 }, (_, i) => ({ id: i + 1, nume: `R${i + 1}`, activ: true }))
    const c = clientFals(rez)
    const r = await citesteRezervoare(c, paginareKeyset)
    expect(r).toHaveLength(1203)
    expect(r[1202]).toEqual({ id: 1203, nume: 'R1203', activ: true })
    await expect(citesteRezervoare(clientFals([], { eroare: { message: 'x' } }), paginareKeyset)).rejects.toBeTruthy()
  })
  it('fără perimetru → nicio cerere', async () => {
    const c = clientFals([])
    expect(await citesteQrRezervor(c, null, paginareKeyset)).toEqual([])
    expect(c.cereri.length).toBe(0)
  })
})
