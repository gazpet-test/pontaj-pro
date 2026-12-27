import { describe, it, expect } from 'vitest'
import { combinaUtilaje, ziRomania, ziRomaniaInapoi } from './raportUtilaje.js'

// TKT-2026-0081 (Eugen Nica, 24.07.2026): „apar masini in plus care nu mai sunt in acest santier".
// Regula dovedită de ticket: scoaterea de pe șantier ține până apare o alimentare NOUĂ.
describe('combinaUtilaje — scoaterea de pe șantier trebuie să țină', () => {
  const AZI = '2026-08-25'
  const IERI = '2026-08-24'
  const snap = (nume, active_id, o = {}) => ({ nume, active_id, cod: '', stare: 'functional', ...o })
  const alim = (active_id, marca, ultima_alimentare) => ({ active_id, marca, model: '', cod_intern: '',
    nr_inmatriculare: '', tip_categorie: 'utilaj', ore_functionare_actuale: null, km_actuali: null, ultima_alimentare })
  const nume = r => [...r.map.values()].map(u => u.nume).sort()

  it('CAZUL KIPOR: scos ieri, alimentare veche => NU revine azi', () => {
    const r = combinaUtilaje({
      prevSnapshot: [snap('EXCAVATOR', 1)],                 // KIPOR a fost scos, nu mai e în raport
      dataPrev: IERI,
      alimentari: [alim(1, 'EXCAVATOR', '2026-08-20'), alim(9, 'KIPOR KDA 35 SS', '2026-08-14')],
      azi: AZI,
    })
    expect(nume(r)).toEqual(['EXCAVATOR'])
  })
  it('o alimentare NOUĂ (după ultimul raport) îl aduce înapoi — asta e dovada', () => {
    const r = combinaUtilaje({
      prevSnapshot: [snap('EXCAVATOR', 1)], dataPrev: IERI,
      alimentari: [alim(9, 'KIPOR KDA 35 SS', AZI)], azi: AZI,
    })
    expect(nume(r)).toEqual(['EXCAVATOR', 'KIPOR KDA 35 SS'])
    expect([...r.map.values()].find(u => u.active_id === 9).alimentat).toBe(true)
  })
  it('alimentare fix în ziua ultimului raport => nu revine (managerul a văzut-o deja)', () => {
    const r = combinaUtilaje({
      prevSnapshot: [snap('EXCAVATOR', 1)], dataPrev: IERI,
      alimentari: [alim(9, 'KIPOR', IERI)], azi: AZI,
    })
    expect(nume(r)).toEqual(['EXCAVATOR'])
  })
  it('primul raport al lucrării (fără raport anterior) => se pre-completează tot', () => {
    const r = combinaUtilaje({
      prevSnapshot: null, dataPrev: null,
      alimentari: [alim(1, 'EXCAVATOR', '2026-08-14'), alim(9, 'KIPOR', '2026-08-13')], azi: AZI,
    })
    expect(nume(r)).toEqual(['EXCAVATOR', 'KIPOR'])
  })
  it('ce E în raport se îmbogățește din alimentări, oricât de veche e alimentarea', () => {
    const r = combinaUtilaje({
      prevSnapshot: [snap('EXCAVATOR', 1)], dataPrev: IERI,
      alimentari: [{ ...alim(1, 'EXCAVATOR', '2026-08-10'), ore_functionare_actuale: 4321, nr_inmatriculare: 'PH 01 ABC' }],
      azi: AZI,
    })
    const u = r.map.get('a1')
    expect(u.ore).toBe(4321); expect(u.inmatriculare).toBe('PH 01 ABC')
    expect(u.ultima_alimentare).toBe('2026-08-10'); expect(u.alimentat).toBe(false)
  })
  it('starea de defect se moștenește, nu se resetează (regresia din 04.08.2026)', () => {
    const r = combinaUtilaje({
      prevSnapshot: [snap('BULDO', 1, { stare: 'nefunctional', motiv: 'pompă spartă' })],
      dataPrev: IERI, alimentari: [], azi: AZI,
    })
    expect(r.map.get('a1').stare).toBe('nefunctional')
    expect(r.map.get('a1').motiv).toBe('pompă spartă')
  })
  it('utilajul adăugat manual (fără active_id) rămâne prin carry-forward', () => {
    const r = combinaUtilaje({
      prevSnapshot: [{ nume: 'Pompă împrumutată', active_id: null, cod: '' }],
      dataPrev: IERI, alimentari: [], azi: AZI,
    })
    expect(r.map.get('cpompă împrumutată').manual).toBe(true)
  })
  it('dinAlimentariRecente conține tot ce a alimentat, inclusiv ce nu s-a readăugat', () => {
    const r = combinaUtilaje({
      prevSnapshot: [], dataPrev: IERI, alimentari: [alim(9, 'KIPOR', '2026-08-14')], azi: AZI,
    })
    expect(r.dinAlimentariRecente.has(9)).toBe(true)
    expect(r.map.size).toBe(0)
  })
})

describe('ziRomania — ziua din România, nu ziua UTC (review #1532 r1, L17)', () => {
  // așteptările sunt calculate de mână: iarna România = UTC+2, vara UTC+3
  it('27.12.2026 00:30 ora României (26.12 22:30 UTC) este 2026-12-27, nu 26', () => {
    expect(ziRomania(new Date('2026-12-26T22:30:00Z'))).toBe('2026-12-27')
  })
  it('26.12.2026 23:59 ora României (21:59 UTC) este încă 2026-12-26', () => {
    expect(ziRomania(new Date('2026-12-26T21:59:59Z'))).toBe('2026-12-26')
  })
  it('vara: 15.07.2026 21:30 UTC (00:30 ora României) este 2026-07-16', () => {
    expect(ziRomania(new Date('2026-07-15T21:30:00Z'))).toBe('2026-07-16')
  })
  it('forma este AAAA-LL-ZZ, cu zero în față', () => {
    expect(ziRomania(new Date('2026-03-05T10:00:00Z'))).toBe('2026-03-05')
  })
})

describe('ziRomaniaInapoi — zile calendaristice în urmă, peste schimbarea orei (review #1532 r2, L17)', () => {
  // 29.03.2026 e trecerea la ora de vară (03:00 → 04:00); 25.10.2026 revenirea la ora de iarnă (04:00 → 03:00)
  it('30.03.2026 00:30 ora României, 7 zile în urmă = 23.03 (nu 22.03, cum dădea scăderea în milisecunde)', () => {
    expect(ziRomaniaInapoi(7, new Date('2026-03-29T21:30:00Z'))).toBe('2026-03-23')
  })
  it('25.10.2026 23:30 ora României, 7 zile în urmă = 18.10 (nu 19.10)', () => {
    expect(ziRomaniaInapoi(7, new Date('2026-10-25T21:30:00Z'))).toBe('2026-10-18')
  })
  it('trece peste începutul lunii și al anului', () => {
    expect(ziRomaniaInapoi(7, new Date('2026-03-03T10:00:00Z'))).toBe('2026-02-24')
    expect(ziRomaniaInapoi(7, new Date('2027-01-02T10:00:00Z'))).toBe('2026-12-26')
  })
  it('0 zile = azi (România), nu ziua UTC', () => {
    expect(ziRomaniaInapoi(0, new Date('2026-12-26T22:30:00Z'))).toBe('2026-12-27')
  })
})
