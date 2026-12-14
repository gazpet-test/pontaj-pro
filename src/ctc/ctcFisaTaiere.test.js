// Teste — „Fișă evidență tăiere țeavă” (logica pură, citirea paginată, macheta). Date SINTETICE (serii / coduri inventate).
import { describe, it, expect } from 'vitest'
import { construiesteFise, rezumatFise, suduriBucata, lungimeDinMagazie, parseazaLungimi, mmPozitiv, metriText, randuriTaieturi } from './ctcFisaTaiere.js'
import { toatePaginile, citesteDateTaiere } from './ctcFisaTaiereDb.js'
import { paginaFisaHtml, genereazaPdfFise } from './ctcFisaTaierePdf.js'

const TR = [{ id: 1, cod: 'T2', ordine: null }, { id: 2, cod: 'T10', ordine: null }]
const PA = [{ id: 10, cod_document_full: 'DWG_A', status: 'aprobat', tronson_id: 1 }, { id: 20, cod_document_full: 'DWG_B', status: 'draft', tronson_id: 2 }]
const rand = (id, pachet_id, poz, serie, l, sudura, tip = 'teava') => ({ id, pachet_id, poz_in_pachet: poz, tip_rand: tip, serie_unica: serie, lungime_m: l, sudura_cod: sudura })
const fise = (randuri, { magazie = new Map(), lScrise = new Map(), serii } = {}) => construiesteFise({ pachete: PA, tronsoane: TR, randuri, magazie, lScrise, serii })

describe('numere și normalizare', () => {
  it('mmPozitiv: virgulă / punct; 0,0004 m = 0 mm = lipsă; nenumeric / negativ = lipsă; metriText cu virgulă', () => {
    expect(mmPozitiv('12,4')).toBe(12400); expect(mmPozitiv('12.4')).toBe(12400); expect(mmPozitiv(12.4)).toBe(12400)
    expect(mmPozitiv('0,0004')).toBe(null); expect(mmPozitiv('abc')).toBe(null); expect(mmPozitiv(-1)).toBe(null); expect(mmPozitiv('')).toBe(null)
    expect(metriText(12400)).toBe('12,40'); expect(metriText(1)).toBe('0,00'); expect(metriText(null)).toBe('')
  })
  it('seriile „ab-12.3 4”, „AB1234”, „ab 12/34” → aceeași fișă; bucata fără serie se numără, fără fișă', () => {
    const r = fise([rand(1, 10, 1, 'ab-12.3 4', '5', 'S1'), rand(2, 20, 1, 'AB1234', '4', 'S2'), rand(3, 20, 2, 'ab 12/34', '3', 'S3'), rand(4, 10, 2, '  ', '6', 'S4')])
    expect(r.fise).toHaveLength(1)
    expect(r.fise[0].bucati).toHaveLength(3)
    expect(r.faraSerie).toBe(1)
  })
})

describe('magazia (lungimea inițială)', () => {
  it('0 / 1 / 2 rădăcini vizibile; lungime_mm vs lungime_m; discrepanță > 1 mm = semnal; lungime invalidă', () => {
    expect(lungimeDinMagazie([])).toEqual({ mm: null, sursa: 'necunoscuta' })
    expect(lungimeDinMagazie([{ id: 1, lungime_mm: 12400 }, { id: 2, lungime_mm: 12000 }])).toEqual({ mm: null, sursa: 'ambigua' })
    expect(lungimeDinMagazie([{ id: 1, lungime_mm: 12400, lungime_m: 12.4 }])).toEqual({ mm: 12400, sursa: 'magazie', id: 1 })
    expect(lungimeDinMagazie([{ id: 1, lungime_mm: null, lungime_m: '12,35' }])).toMatchObject({ mm: 12350, sursa: 'magazie' })
    expect(lungimeDinMagazie([{ id: 1, lungime_mm: 12400, lungime_m: 12.3 }]).semnal).toMatch(/discrepanță/)
    expect(lungimeDinMagazie([{ id: 1, lungime_mm: 0, lungime_m: null }])).toMatchObject({ mm: null, sursa: 'invalida' })
  })
  it('L scris are întâietate față de magazie', () => {
    const r = fise([rand(1, 10, 1, 'S-A', '5', 'S1')], { magazie: new Map([['SA', [{ id: 1, lungime_mm: 12000 }]]]), lScrise: new Map([['SA', 12400]]) })
    expect(r.fise[0].L).toEqual({ mm: 12400, sursa: 'scrisa' })
  })
})

describe('rest DEPOZIT, TOTAL, blocare, semnal', () => {
  const cu = (L, ...l) => fise(l.map((x, i) => rand(i + 1, 10, i + 1, 'SA', x, `S${i + 1}`)), { lScrise: new Map([['SA', L]]) }).fise[0]
  it('+1 mm → DEPOZIT „0,00” (rest sub 5 mm), TOTAL = L; +11 mm → DEPOZIT 0,01', () => {
    const a = cu(10001, '10'); expect(a.depozitMm).toBe(1); expect(a.restMic).toBe(true); expect(a.totalMm).toBe(10001)
    expect(randuriTaieturi(a).at(-1)).toMatchObject({ l: '0,00', destinatie: 'DEPOZIT', capat: '', suduri: '' })
    expect(cu(10011, '10').depozitMm).toBe(11)
  })
  it('0 și −10 mm → fără DEPOZIT, TOTAL = suma bucăților (diferența arătată); −11 mm → blocată', () => {
    const z = cu(10000, '10'); expect(z.depozitMm).toBe(null); expect(z.totalMm).toBe(10000)
    const t = cu(10000, '6', '4,01'); expect(t.depozitMm).toBe(null); expect(t.totalMm).toBe(10010); expect(t.diferentaToleranta).toBe(10); expect(t.stare).not.toBe('blocata')
    const b = cu(10000, '6', '4,011'); expect(b.blocata).toBe(true); expect(b.stare).toBe('blocata'); expect(b.totalMm).toBe(null)
  })
  it('o bucată fără lungime → TOTAL și DEPOZIT goale, cu lipsuri; L necunoscut cu bucăți cunoscute → fără DEPOZIT, TOTAL gol', () => {
    const r = fise([rand(1, 10, 1, 'SA', null, 'S1'), rand(2, 10, 2, 'SA', '4', 'S2')], { lScrise: new Map([['SA', 12000]]) }).fise[0]
    expect([r.depozitMm, r.totalMm, r.stare]).toEqual([null, null, 'cu_lipsuri'])
    const n = fise([rand(1, 10, 1, 'SB', '4', 'S1')]).fise[0]
    expect([n.depozitMm, n.totalMm]).toEqual([null, null]); expect(n.lipsuri).toContain('L inițial')
  })
  it('o singură bucată montată: cu rest → bucata + DEPOZIT; rest în toleranță → doar bucata', () => {
    expect(randuriTaieturi(cu(12400, '1,6')).map(r => r.destinatie)).toEqual(['TRONSON 2', 'DEPOZIT'])
    expect(randuriTaieturi(cu(1600, '1,6')).map(r => r.destinatie)).toEqual(['TRONSON 2'])
  })
  it('semnal: 12.600 nu, 12.601 da; sumă parțială 12.700 cu o bucată lipsă da; 12.000 cu o bucată lipsă nu', () => {
    const s = (...l) => fise(l.map((x, i) => rand(i + 1, 10, i + 1, 'SC', x, `S${i}`))).fise[0].semnale.length
    expect(s('6,3', '6,3')).toBe(0); expect(s('6,3', '6,301')).toBe(1); expect(s('12,7', null)).toBe(1); expect(s('12', null)).toBe(0)
  })
})

describe('sudurile și ordinea', () => {
  const p = [rand(1, 10, 1, 'X', '1', 'S320'), rand(2, 10, 2, 'Y', '1', 'S319'), rand(3, 10, 3, 'Z', '1', null), rand(4, 10, 4, 'W', '1', 'S317'), rand(5, 10, 5, 'V', '1', 'S316'), rand(6, 10, 5, 'U', '1', 'S315'), rand(7, 10, null, 'Q', '1', 'S300')]
  it('anterior existent → „A-B”; prima poziție → doar B; anterior fără cod → doar B; bucata fără cod → doar A', () => {
    expect(suduriBucata(p[1], p).text).toBe('S320-S319')
    expect(suduriBucata(p[0], p).text).toBe('S320')
    expect(suduriBucata(p[3], p).text).toBe('S317')
    expect(suduriBucata(p[2], p).text).toBe('S319')
  })
  it('poziția bucății dublă sau goală → doar B; poziția anterioară dublă → doar B', () => {
    expect(suduriBucata(p[4], p).text).toBe('S316')
    expect(suduriBucata(p[6], p).text).toBe('S300')
    const q = [rand(1, 10, 1, 'A', '1', 'S1'), rand(2, 10, 1, 'B', '1', 'S2'), rand(3, 10, 2, 'C', '1', 'S3')]
    expect(suduriBucata(q[2], q).text).toBe('S3')
  })
  it('modelul de șantier: bucata cu S319 după rândul cu S320 → „S320-S319” în fișă, TRONSON din codul tronsonului', () => {
    const r = fise([rand(8, 10, 208, '1082', '4,45', 'TnS320'), rand(9, 10, 209, 'EK4554', '1,6', 'TnS319')], { serii: new Set(['EK4554']), lScrise: new Map([['EK4554', 12400]]) })
    expect(randuriTaieturi(r.fise[0])).toEqual([
      { serie: 'EK4554', capat: '', l: '1,60', destinatie: 'TRONSON 2', suduri: 'TnS320-TnS319' },
      { serie: 'EK4554', capat: '', l: '10,80', destinatie: 'DEPOZIT', suduri: '' },
    ])
  })
  it('ordinea bucăților: tronsoane fără „ordine”, T2 înainte de T10 (numeric); egalitate → după id', () => {
    const r = fise([rand(5, 20, 1, 'SO', '1', 'a'), rand(3, 10, 1, 'SO', '1', 'b'), rand(4, 10, 1, 'SO', '1', 'c')])
    expect(r.fise[0].bucati.map(b => b.id)).toEqual([3, 4, 5])
    expect(r.fise[0].bucati.at(-1)).toMatchObject({ tronson: 'T10', stare_pachet: 'draft' })
  })
  it('filtrul pe serii (tronsonul / seria aleasă) și rezumatul', () => {
    const r = fise([rand(1, 10, 1, 'S1X', '5', 'a'), rand(2, 20, 1, 'S2X', '5', 'b')], { serii: new Set(['S2X']) })
    expect(r.fise.map(f => f.serie)).toEqual(['S2X'])
    expect(rezumatFise(r)).toMatchObject({ total: 1, cuLipsuri: 1, blocate: 0 })
  })
})

describe('lipirea lungimilor (atomică)', () => {
  it('TAB / „;”; serie dublă, lungime 0 sau „abc”, câmpuri în plus → erori pe linie', () => {
    const ok = parseazaLungimi('ab-1\t12,4\nCD 2;12.35\n')
    expect(ok.erori).toEqual([]); expect([...ok.valori]).toEqual([['AB1', 12400], ['CD2', 12350]])
    const r = parseazaLungimi('AB1\t12\nab-1\t11\nX\t0\nY\tabc\nZ\t1\t2\n\t5')
    expect(r.erori.map(e => e.linie)).toEqual([2, 3, 4, 5, 6])
  })
})

// client fals: tabele cu filtre eq / is / in / gt / or, order + limit; `peste` = câte rânduri în plus întoarce o pagină (simulează trunchierea / abaterea)
const fals = (tabele, { peste = 0, faraAvans = false, eroare = null, drept = true } = {}) => ({
  rpc: async (nume) => (nume !== 'fn_izo_citire' ? { data: null, error: { message: 'neașteptat' } } : drept === 'eroare' ? { data: null, error: { code: '42501', message: 'x' } } : { data: drept, error: null }),
  from: (t) => {
    const f = []; let lim = 1e9
    const q = {
      select: () => q, order: () => q,
      eq: (c, v) => { f.push(r => r[c] === v); return q }, is: (c, v) => { f.push(r => (r[c] ?? null) === v); return q },
      in: (c, v) => { f.push(r => v.includes(r[c])); return q }, gt: (c, v) => { if (!faraAvans) f.push(r => r[c] > v); return q },
      or: () => { f.push(r => r.stare == null || r.stare !== 'anulata'); return q }, limit: (n) => { lim = n; return q },
      then: (a, b) => Promise.resolve(eroare && t === eroare ? { data: null, error: { message: 'refuzat' } }
        : { data: (tabele[t] || []).filter(r => f.every(p => p(r))).sort((x, y) => x.id - y.id).slice(0, lim + peste), error: null }).then(a, b),
    }
    return q
  },
})

describe('citirea paginată', () => {
  it('pagini pline urmate de una cu rânduri, apoi goală → toate rândurile; pagina cu mai multe rânduri decât s-au cerut → eroare; fără avans → eroare', async () => {
    const rows = Array.from({ length: 7 }, (_, i) => ({ id: i + 1 }))
    expect(await toatePaginile(() => fals({ t: rows }).from('t').select(), { pagina: 3 })).toHaveLength(7)
    await expect(toatePaginile(() => fals({ t: rows }, { peste: 1 }).from('t').select(), { pagina: 3 })).rejects.toThrow(/mai multe rânduri/)
    await expect(toatePaginile(() => fals({ t: rows }, { faraAvans: true }).from('t').select(), { pagina: 3 })).rejects.toThrow(/nu avansează/)
  })
  it('magazia: o a doua rădăcină pe pagina a doua a lotului → seria rămâne ambiguă; anulata / curba / copilul / alt proiect ignorate; eroare = fără date', async () => {
    const t = {
      executie_tronsoane: [{ id: 1, cod: 'T1', proiect_id: 5 }],
      executie_pachete_lansare: [{ id: 10, proiect_id: 5, tronson_id: 1, cod_document_full: 'D', status: 'draft' }],
      executie_tevi: [rand(1, 10, 1, 'S-A', '5', 'x'), rand(2, 10, 2, 'SB', '5', 'y')],
      magazie_bucati: [
        { id: 1, proiect_id: 5, tip_cod: 'teava', parinte_id: null, stare: 'receptionat', serie_canon: 'SA', lungime_mm: 12000 },
        { id: 2, proiect_id: 5, tip_cod: 'teava', parinte_id: null, stare: null, serie_canon: 'SA', lungime_mm: 12100 },
        { id: 3, proiect_id: 5, tip_cod: 'teava', parinte_id: null, stare: 'anulata', serie_canon: 'SB', lungime_mm: 12000 },
        { id: 4, proiect_id: 5, tip_cod: 'curba', parinte_id: null, stare: null, serie_canon: 'SB', lungime_mm: 12000 },
        { id: 5, proiect_id: 5, tip_cod: 'teava', parinte_id: 9, stare: null, serie_canon: 'SB', lungime_mm: 12000 },
        { id: 6, proiect_id: 6, tip_cod: 'teava', parinte_id: null, stare: null, serie_canon: 'SB', lungime_mm: 12000 },
      ],
    }
    const d = await citesteDateTaiere(fals(t), 5, { pagina: 1 })
    expect(d.magazie.get('SA')).toHaveLength(2)
    expect(d.magazie.get('SB')).toBe(undefined)
    const r = construiesteFise({ ...d, lScrise: new Map() })
    expect(r.fise.find(f => f.serie === 'SA').L.sursa).toBe('ambigua')
    expect(r.fise.find(f => f.serie === 'SB').L.sursa).toBe('necunoscuta')
    await expect(citesteDateTaiere(fals(t, { eroare: 'magazie_bucati' }), 5)).rejects.toThrow(/refuzat/)
    // dreptul de citire în Izometrie se întreabă explicit: fals = fără drept (nu „nicio bucată”), eroare = eroare
    await expect(citesteDateTaiere(fals(t, { drept: false }), 5)).rejects.toThrow(/Fără drept de citire/)
    await expect(citesteDateTaiere(fals(t, { drept: 'eroare' }), 5)).rejects.toThrow(/nu s-a putut verifica/)
  })
})

describe('PDF', () => {
  it('o pagină pe fișă; DATA, capetele și semnăturile goale; fără „DE COMPLETAT”; TOTAL; textul escapat', async () => {
    const r = fise([rand(1, 10, 1, '<S>', '1,6', 'S2'), rand(2, 10, 2, 'SQ', '2', 'S3')], { lScrise: new Map([['<S>', 12400]]) })
    let pagini = null
    const out = await genereazaPdfFise({ fise: r.fise, numarLucrare: '1413/2020', obiectiv: 'Obiectiv test', randeaza: async (p) => { pagini = p; return { blob: {}, pagini: p.length } } })
    expect(out.pagini).toBe(2)
    const p = pagini[0]
    expect(p).toContain('FIȘĂ EVIDENȚĂ TĂIERE ȚEAVĂ')
    expect(p).toContain('PROIECT 1413/2020 - Obiectiv test')
    expect(p).toMatch(/<span data-data="1"><\/span>/)
    expect(p).toContain('&lt;S&gt;')
    expect(p).toMatch(/data-total="1"[^>]*>12,40</)
    expect(p).not.toMatch(/DE COMPLETAT/i)
    expect(paginaFisaHtml(r.fise[1], {})).toMatch(/data-total="1"[^>]*></)   // L necunoscut → TOTAL gol
    await expect(genereazaPdfFise({ fise: [] })).rejects.toThrow(/nicio fișă/)
  })
})
