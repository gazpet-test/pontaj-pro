// Teste pentru emiterea facturii din Situații de plată (situatiiPlataFactura.js + citesteCotaTva din facturaCoteTva.js).
// Defectul reparat: `x || 21` transforma cota 0 a reținerilor GBE / CAR în 21, deci TVA-ul facturii ieșea mai mic decât
// TVA-ul pe valoarea brută. Valorile așteptate sunt calculate independent (brut × 21 / 100), nu cu funcțiile testate.
// Toate sumele sunt inventate.
import { describe, it, expect } from 'vitest'
import { citesteCotaTva, analizeazaCoteTva, TVA_IMPLICIT } from './facturaCoteTva.js'
import { liniiDinBD, articoleDinLinii, totaluriArticole, liniiPentruBD, etichetaTva, salveazaLiniiDupaEmitere } from './situatiiPlataFactura.js'

// O situație tip IPC, ca la import (_parseHabauIPC): brut 21% + rețineri negative 0%
const BRUT = 100000, GBE = -5000, CAR = -300
const liniiIPC = (cotaRetinere = 0) => [
  { id: 1, ord: 1, tip: 'lucr_cm', denumire: 'Prestări servicii test', valoare: BRUT, tva_pct: 21 },
  { id: 2, ord: 2, tip: 'retinere', denumire: 'Reținere GBE test', valoare: GBE, tva_pct: cotaRetinere },
  { id: 3, ord: 3, tip: 'retinere', denumire: 'Reținere CAR test', valoare: CAR, tva_pct: cotaRetinere },
]
const totaluriDinLinii = linii => totaluriArticole(articoleDinLinii(linii))

describe('citesteCotaTva: 0 rămâne 0, lipsa / necitibilul dă implicitul', () => {
  it.each([
    [0, 0], ['0', 0], [' 0 ', 0], ['0.0', 0], ['0.00', 0], [-0, 0],
    [21, 21], ['21', 21], [5, 5], ['5', 5], [5.5, 5.5], ['5.5', 5.5], [100, 100],
  ])('cota %j → %j', (v, asteptat) => {
    expect(Object.is(citesteCotaTva(v), asteptat)).toBe(true)
  })
  it.each([
    [undefined], [null], [''], ['   '], ['abc'], ['0abc'], ['5abc'], ['21.'], ['0,5'], ['1e1'], ['-0'], [-1], [101], [NaN], [Infinity], [{}], [[0]], [true], [false],
  ])('cota %j → implicit 21', v => {
    expect(citesteCotaTva(v)).toBe(TVA_IMPLICIT)
  })
  it('implicitul se poate da explicit', () => {
    expect(citesteCotaTva(null, 19)).toBe(19)
    expect(citesteCotaTva(0, 19)).toBe(0)
  })
  // Cu un implicit diferit de 21, respingerea se vede (cu implicitul 21, „21.” ar trece la fel de acceptat sau respins)
  it.each([['21.'], ['21abc'], ['5abc'], [' 21 x'], ['21,0']])('text necitibil %j → implicitul dat (99), nu cifrele de la început', v => {
    expect(citesteCotaTva(v, 99)).toBe(99)
  })
  it.each([['21', 21], [' 21 ', 21], ['5.5', 5.5], ['0', 0]])('text valid %j cu implicit 99 → %j', (v, asteptat) => {
    expect(citesteCotaTva(v, 99)).toBe(asteptat)
  })
})

describe('reținere negativă cu 0%: TVA doar pe brut', () => {
  it('0 numeric', () => {
    const t = totaluriDinLinii(liniiIPC(0))
    expect(t.neta).toBeCloseTo(BRUT + GBE + CAR, 6)
    expect(t.tva).toBeCloseTo(BRUT * 21 / 100, 6)               // 21.000, nu 21% din net
    expect(t.total).toBeCloseTo(BRUT + GBE + CAR + BRUT * 21 / 100, 6)
  })
  it('0 ca text („0” și „0.00”, cum poate veni din API)', () => {
    expect(totaluriDinLinii(liniiIPC('0')).tva).toBeCloseTo(BRUT * 21 / 100, 6)
    expect(totaluriDinLinii(liniiIPC('0.00')).tva).toBeCloseTo(BRUT * 21 / 100, 6)
  })
  it('articolele scrise în factură păstrează 0 pe rețineri', () => {
    expect(articoleDinLinii(liniiIPC(0)).map(a => a.tva_pct)).toEqual([21, 0, 0])
    expect(articoleDinLinii(liniiIPC('0')).map(a => a.tva_pct)).toEqual([21, 0, 0])
  })
  it('TVA-ul salvat = TVA-ul recalculat la redeschiderea facturii în Financiar (aceeași regulă de rând)', () => {
    const art = articoleDinLinii(liniiIPC(0))
    expect(totaluriArticole(art).tva).toBeCloseTo(analizeazaCoteTva(art, 21).tvaAcum, 9)
  })
})

describe('linie fără cotă → implicit', () => {
  it.each([[undefined], [null], ['']])('cota %j se citește 21 la încărcare, în articol și în BD', v => {
    const linii = liniiDinBD([{ id: 9, denumire: 'Poziție test', valoare: '1000', tva_pct: v }])
    expect(linii[0].tva_pct).toBe(21)
    expect(articoleDinLinii(linii)[0].tva_pct).toBe(21)
    expect(liniiPentruBD(linii, 7)[0].tva_pct).toBe(21)
    expect(totaluriArticole(articoleDinLinii(linii)).tva).toBeCloseTo(210, 9)
  })
})

describe('toate rândurile 21% → neschimbat față de codul vechi', () => {
  // Codul vechi, copiat ca referință (doar pentru paritate pe cazurile fără 0)
  const vechi = linii => {
    const neta = linii.reduce((s, l) => s + (parseFloat(l.valoare) || 0), 0)
    const tva = linii.reduce((s, l) => s + (parseFloat(l.valoare) || 0) * (parseFloat(l.tva_pct) || 21) / 100, 0)
    return { neta, tva, total: neta + tva }
  }
  const cazuri = [
    [{ valoare: 12345.67, tva_pct: 21 }],
    [{ valoare: 1000, tva_pct: 21 }, { valoare: 250.5, tva_pct: '21' }, { valoare: 0, tva_pct: 21 }],
    [{ valoare: 1000, tva_pct: 21 }, { valoare: 300, tva_pct: undefined }, { valoare: 77.77, tva_pct: '' }],
    [{ valoare: 1000, tva_pct: 21 }, { valoare: 50, tva_pct: 5 }],
    [{ valoare: '', tva_pct: 21 }, { valoare: 'x', tva_pct: 21 }],
  ]
  it.each(cazuri.map((c, i) => [i, c]))('cazul %i', (_, c) => {
    const nou = totaluriDinLinii(c.map((l, i) => ({ denumire: `R${i}`, ...l })))
    const v = vechi(c)
    expect(nou.neta).toBe(v.neta)
    expect(nou.tva).toBe(v.tva)
    expect(nou.total).toBe(v.total)
  })
  it('valoare așteptată independentă', () => {
    expect(totaluriDinLinii([{ denumire: 'a', valoare: 2000, tva_pct: 21 }]).tva).toBeCloseTo(420, 9)
  })
})

describe('încărcare → salvare → reîncărcare păstrează 0', () => {
  it.each([[0], ['0'], ['0.00']])('cota reținerii venită din BD ca %j', v => {
    const incarcat = liniiDinBD(liniiIPC(v))
    expect(incarcat.map(l => l.tva_pct)).toEqual([21, 0, 0])
    // salvare ca linii noi (fără id), apoi reîncărcarea exact a rândurilor scrise
    const scrise = liniiPentruBD(incarcat.map(({ id, ...l }) => l), 44)
    expect(scrise.map(r => r.tva_pct)).toEqual([21, 0, 0])
    expect(scrise.every(r => r.sl_id === 44 && r.sursa === 'manual')).toBe(true)
    const reincarcat = liniiDinBD(scrise.map((r, i) => ({ ...r, id: 100 + i })))
    expect(reincarcat.map(l => l.tva_pct)).toEqual([21, 0, 0])
    expect(totaluriDinLinii(reincarcat).tva).toBeCloseTo(BRUT * 21 / 100, 6)
  })
})

describe('eticheta TVA din totaluri', () => {
  it('o cotă / cote diferite / fără rânduri cu valoare', () => {
    expect(etichetaTva(articoleDinLinii([{ valoare: 10, tva_pct: 21 }]))).toBe('TVA 21%')
    expect(etichetaTva(articoleDinLinii(liniiIPC(0)))).toBe('TVA (cote diferite)')
    expect(etichetaTva(articoleDinLinii([{ valoare: 10, tva_pct: 0 }]))).toBe('TVA 0%')
    expect(etichetaTva(articoleDinLinii([{ valoare: 10, tva_pct: 5.5 }, { valoare: 0, tva_pct: 21 }]))).toBe('TVA 5,5%')
    expect(etichetaTva([])).toBe('TVA 21%')
  })
})

describe('salveazaLiniiDupaEmitere: rândurile situației după emiterea facturii', () => {
  const client = raspuns => {
    const cereri = []
    return { cereri, from: t => ({ insert: p => { cereri.push({ t, p }); return typeof raspuns === 'function' ? raspuns() : Promise.resolve(raspuns) } }) }
  }
  const RANDURI = [{ sl_id: 31, ord: 1, valoare: 100, tva_pct: 0 }]
  it('reușită → null (fără mesaj), un singur insert pe tabelul rândurilor', async () => {
    const c = client({ data: null, error: null, status: 201 })
    expect(await salveazaLiniiDupaEmitere(c, RANDURI, 'GAZ 1')).toBeNull()
    expect(c.cereri).toEqual([{ t: 'executie_situatii_plata_linii', p: RANDURI }])
  })
  it('eroare întoarsă de server → mesaj „NU s-au salvat”, factura rămâne emisă', async () => {
    const m = await salveazaLiniiDupaEmitere(client({ data: null, error: { message: 'refuzat test' }, status: 403 }), RANDURI, 'GAZ 1')
    expect(m).toBe('Factura GAZ 1 a fost emisă și rămâne emisă, dar rândurile situației de plată NU s-au salvat (refuzat test). Nu emite din nou factura: rândurile sunt în factură, doar situația a rămas fără ele.')
  })
  it.each([[500], [503], [undefined], [0]])('eroare cu starea %j (5xx / fără stare) → „nu știm dacă”, nu „NU s-au salvat”', async status => {
    const m = await salveazaLiniiDupaEmitere(client({ data: null, error: { message: 'eroare test' }, status }), RANDURI, 'GAZ 1')
    expect(m).toBe('Factura GAZ 1 a fost emisă și rămâne emisă, dar nu știm dacă rândurile situației de plată s-au salvat (eroare test). Nu emite din nou factura: redeschide situația și verifică rândurile.')
  })
  it('excepție (răspuns pierdut) → „nu știm dacă”, fără reîncercare', async () => {
    const c = client(() => Promise.reject(new Error('Failed to fetch')))
    const m = await salveazaLiniiDupaEmitere(c, RANDURI, 'GAZ 1')
    expect(m).toContain('nu știm dacă rândurile situației de plată s-au salvat (Failed to fetch)')
    expect(c.cereri).toHaveLength(1)
  })
})
