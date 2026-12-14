// Teste — generatorul „PVLA pat de pământ mărunțit” (logica pură + macheta HTML). Date sintetice, fără nume / cifre de proiect reale.
import { describe, it, expect } from 'vitest'
import { estePozitiePat, felDin, parseazaLipire, valideazaRanduri, grosimeCm, textePvPat, rezumatPat, CONFIG_PAT, TIP_PAT } from './ctcGenerarePat.js'
import { paginaPvPatHtml, genereazaPdfPat } from './ctcGenerarePatPdf.js'
import { tipGenerare, TIPURI_GENERARE, decizieCiorna } from './ctcGenerareSudura.js'

describe('poziția', () => {
  it('denumirea cu / fără diacritice, pe tronson = tipul nou; săpătura și pozițiile generale nu', () => {
    expect(estePozitiePat('PVLA pat de pământ mărunțit')).toBe(true)
    expect(estePozitiePat('pvla PAT DE PAMANT maruntit')).toBe(true)
    expect(estePozitiePat('PVLA săpătură șanț')).toBe(false)
    expect(tipGenerare({ denumire_document: 'PVLA pat de pământ mărunțit', tronson: 'T4' })).toBe(TIP_PAT)
    expect(tipGenerare({ denumire_document: 'PVLA pat de pământ mărunțit', tronson: null })).toBe(null)
    expect(tipGenerare({ denumire_document: 'PVLA săpătură șanț', tronson: 'T4' })).toBe(null)
    expect(TIPURI_GENERARE[TIP_PAT].fisier).toBe('PVLA_pat_pamant')
  })
  it('nu se scrie peste un fișier pus de om; poziția goală („lipsa”) se poate genera', () => {
    expect(decizieCiorna({ id: 9, status: 'incarcat', sursa: 'upload', fisier_path: 'carte-1/scan_om.pdf', fisier_bucket: 'ctc-documente' }, 1).permis).toBe(false)
    expect(decizieCiorna({ id: 9, status: 'lipsa', sursa: 'upload', fisier_path: null }, 1)).toEqual({ permis: true, inlocuieste: false })
  })
})

describe('lipirea în masă', () => {
  it('TAB și „;”, spații în plus, linie goală sărită, fel gol = fir, fel necunoscut = eroare pe linie', () => {
    const t = '27-29.04.2026\tîntre km 10+000 - km 10+850\tfir\n\n 02.07.2026 ; km 11+100 - 11+140 ; Subtraversare ; tubul de protecție și conducta ; 7 \n03.07.2026;km 12+000;\n04.07.2026;km 13+000;canal'
    const r = parseazaLipire(t)
    expect(r.randuri).toHaveLength(3)
    expect(r.randuri[0]).toEqual({ data: '27-29.04.2026', identificare: 'între km 10+000 - km 10+850', fel: 'fir', obiect: '', numar: '', plansa: '' })
    expect(r.randuri[1]).toEqual({ data: '02.07.2026', identificare: 'km 11+100 - 11+140', fel: 'subtraversare', obiect: 'tubul de protecție și conducta', numar: '7', plansa: '' })
    expect(r.randuri[2].fel).toBe('fir')
    expect(r.erori).toEqual([{ linie: 5, mesaj: expect.stringContaining('canal') }])
  })
  it('prea multe câmpuri = eroare, nu tăiere', () => {
    expect(parseazaLipire('a;b;fir;c;d;e;f').erori[0].mesaj).toMatch(/7 câmpuri/)
    // al 6-lea câmp = planșa rândului (TAB și „;”); câmpurile goale din mijloc se păstrează la locul lor
    expect(parseazaLipire('a;b;subtraversare;tub;;PL-SUB-1').randuri[0]).toEqual({ data: 'a', identificare: 'b', fel: 'subtraversare', obiect: 'tub', numar: '', plansa: 'PL-SUB-1' })
    expect(parseazaLipire('a\tb\tfir\t\t3\tPL-2').randuri[0]).toMatchObject({ numar: '3', plansa: 'PL-2', obiect: '' })
    // liniile cu TAB: „;” din interiorul unui câmp (ex. două planșe) rămâne text, nu separă câmpuri
    const t = parseazaLipire('a\tkm 1+000 ; km 1+050\tsubtraversare\ttub ; conductă\t\tdes. nr. X-01 ; des. nr. X-SM')
    expect(t.erori).toEqual([])
    expect(t.randuri[0]).toEqual({ data: 'a', identificare: 'km 1+000 ; km 1+050', fel: 'subtraversare', obiect: 'tub ; conductă', numar: '', plansa: 'des. nr. X-01 ; des. nr. X-SM' })
    expect(felDin('SUBTRAVERSARE')).toBe('subtraversare')
    expect(felDin('')).toBe('fir')
  })
})

describe('validarea rândurilor', () => {
  it('rând fără dată / fără identificare / subtraversare fără obiect = blocaj cu mesaj pe rând; ordinea se păstrează', () => {
    const v = valideazaRanduri([
      { data: 'd1', identificare: 'i1', fel: 'fir', obiect: 'ignorat', numar: '' },
      { data: '', identificare: 'i2', fel: 'fir' },
      { data: 'd3', identificare: ' ', fel: 'fir' },
      { data: 'd4', identificare: 'i4', fel: 'subtraversare', obiect: '' },
      { data: 'd5', identificare: 'i5', fel: 'subtraversare', obiect: 'tub' },
    ])
    expect(v.ok.map(r => r.index)).toEqual([0, 4])
    expect(v.ok[0].obiect).toBe('')
    expect(valideazaRanduri([{ data: '', identificare: '', fel: 'fir', obiect: '', numar: '' }])).toEqual({ ok: [], erori: [] })   // rândul gol al tabelului
    expect(v.erori.map(e => [e.index, e.mesaj])).toEqual([[1, 'lipsește data'], [2, expect.stringMatching(/identificarea/)], [3, expect.stringMatching(/obiectul/)]])
  })
  it('grosimea: implicit 10; virgulă acceptată; ne-numerică sau <= 0 = eroare', () => {
    expect(grosimeCm('')).toEqual({ ok: true, valoare: 10 })
    expect(grosimeCm('12,5')).toEqual({ ok: true, valoare: 12.5 })
    expect(grosimeCm('abc').ok).toBe(false)
    expect(grosimeCm('0').ok).toBe(false)
    expect(grosimeCm('-3').ok).toBe(false)
  })
})

describe('textele și rezumatul', () => {
  const ctx = { tronsonNr: 4, proiect: 'P-TEST', plansa: 'PL-1', grosime: 10 }
  it('faza la subtraversare conține obiectul, la fir nu; numărul gol = puncte; concluzia cu grosimea', () => {
    const fir = textePvPat({ data: 'd', identificare: 'i', fel: 'fir', obiect: '', numar: '' }, ctx)
    const sub = textePvPat({ data: 'd', identificare: 'i', fel: 'subtraversare', obiect: 'tubul X', numar: '12' }, ctx)
    expect(fir.faza).toBe('execuție pat din pământ mărunțit la șanț conductă - TRONSON 4')
    expect(sub.faza).toBe('execuție pat din pământ mărunțit la șanț conductă pentru montarea tubul X - TRONSON 4')
    expect(fir.numar).toBe(CONFIG_PAT.puncte); expect(sub.numar).toBe('12')
    expect(fir.concluzie).toContain('în grosime de 10 cm')
    expect(textePvPat({ data: 'd', identificare: 'i', fel: 'fir' }, { ...ctx, grosime: 12.5 }).concluzie).toContain('12,5 cm')
  })
  it('planșa rândului are întâietate; gol = cea comună; nici una = puncte', () => {
    const r = (plansa) => textePvPat({ data: 'd', identificare: 'i', fel: 'subtraversare', obiect: 'o', plansa }, { ...ctx, plansa: 'PL-COMUNA' })
    expect(r('PL-SUB').plansa).toBe('PL-SUB')
    expect(r('  ').plansa).toBe('PL-COMUNA')
    expect(textePvPat({ data: 'd', identificare: 'i', fel: 'fir', plansa: '' }, { tronsonNr: 1 }).plansa).toBe(CONFIG_PAT.puncte)
    // avertismentul de planșă: doar pentru PV-urile care nu au nici planșa lor, nici pe cea comună
    const v = valideazaRanduri([{ data: 'd', identificare: 'i', fel: 'fir', plansa: 'PL-1' }, { data: 'd', identificare: 'i', fel: 'fir' }])
    const fara = rezumatPat({ validare: v, proiect: 'P', plansa: '', grosime: grosimeCm('') })
    expect(fara.cuPlansaProprie).toBe(1)
    expect(fara.avertismente.join(' ')).toMatch(/la 1 PV-uri/)
    expect(rezumatPat({ validare: v, proiect: 'P', plansa: 'PL-C', grosime: grosimeCm('') }).avertismente.join(' ')).not.toMatch(/Planșa/)
    expect(valideazaRanduri([{ data: '', identificare: '', fel: 'fir', obiect: '', numar: '', plansa: 'PL' }]).erori[0].mesaj).toBe('lipsește data')   // rând cu planșă scrisă nu e „neatins”
  })
  it('proiect / planșă lipsă = puncte + avertisment, nu blocaj', () => {
    const t = textePvPat({ data: 'd', identificare: 'i', fel: 'fir' }, { tronsonNr: 4 })
    expect(t.proiect).toBe(CONFIG_PAT.puncte); expect(t.plansa).toBe(CONFIG_PAT.puncte)
    const v = valideazaRanduri([{ data: 'd', identificare: 'i', fel: 'fir' }, { data: 'd', identificare: 'i', fel: 'subtraversare', obiect: 'o', numar: '3' }])
    const r = rezumatPat({ validare: v, proiect: '', plansa: ' ', grosime: grosimeCm('') })
    expect(r).toMatchObject({ nrPv: 2, peFir: 1, peSubtraversari: 1, grosime: 10, gol: false })
    expect(r.avertismente.join(' ')).toMatch(/proiectului/)
    expect(r.avertismente.join(' ')).toMatch(/Planșa/)
    expect(r.avertismente.join(' ')).toMatch(/1 PV-uri fără număr/)
    expect(rezumatPat({ validare: valideazaRanduri([]), proiect: 'x', plansa: 'y', grosime: grosimeCm('') }).gol).toBe(true)
  })
})

describe('PDF', () => {
  it('o pagină pe rând, în ordinea din tabel; tronsonul pe fază; fără nume implicite; textul escapat', async () => {
    const randuri = valideazaRanduri([
      { data: 'D1', identificare: 'km A', fel: 'fir' },
      { data: 'D2', identificare: 'km B', fel: 'fir' },
      { data: 'D3', identificare: 'km <C>', fel: 'subtraversare', obiect: 'tub' },
    ]).ok
    let pagini = null
    const r = await genereazaPdfPat({ randuri, tronsonNr: 7, proiect: 'P', plansa: 'PL', grosime: 10, obiectiv: 'Obiectiv test', semnatari: {}, randeaza: async (p) => { pagini = p; return { blob: {}, pagini: p.length } } })
    expect(r.pagini).toBe(3)
    expect(pagini.map(p => p.match(/data-data="1">([^<]*)</)[1])).toEqual(['D1', 'D2', 'D3'])
    expect(pagini[0]).toContain('TRONSON 7')
    expect(pagini[0]).not.toContain('pentru montarea')
    expect(pagini[2]).toContain('pentru montarea tub')
    expect(pagini[2]).toContain('km &lt;C&gt;')
    expect(pagini.map(p => p.match(/data-plansa="1">([^<]*)</)[1])).toEqual(['PL', 'PL', 'PL'])
    for (const p of pagini) expect(p.match(/<div data-nume="1"[^>]*><\/div>/g)).toHaveLength(2)
    expect(pagini[0]).toContain('OBIECTIVUL:</b> „Obiectiv test”')
  })
  it('texte lungi (300 de caractere) ajung întregi în pagină; o pagină care nu încape = eroarea randării, propagată (nu tăiată)', async () => {
    const lung = 'x'.repeat(300)
    const rs = valideazaRanduri([{ data: 'D', identificare: lung, fel: 'subtraversare', obiect: lung }]).ok
    let pag = null
    await genereazaPdfPat({ randuri: rs, tronsonNr: 1, randeaza: async (p) => { pag = p; return { blob: {}, pagini: 1 } } })
    expect(pag[0].split(lung).length - 1).toBe(2)
    await expect(genereazaPdfPat({ randuri: rs, randeaza: async () => { throw new Error('PV-ul 1 nu încape pe o pagină A4.') } })).rejects.toThrow(/nu încape/)
    expect(valideazaRanduri([{ data: '', identificare: '', fel: 'subtraversare', obiect: '', numar: '' }]).erori[0].mesaj).toBe('lipsește data')
  })
  it('fără rânduri = eroare, nu PDF gol', async () => {
    await expect(genereazaPdfPat({ randuri: [] })).rejects.toThrow(/niciun PV/)
    expect(paginaPvPatHtml({ data: 'd', identificare: 'i', fel: 'fir' }, {})).toContain('PROCES - VERBAL PENTRU VERIFICAREA CALITĂȚII LUCRĂRILOR CE DEVIN ASCUNSE')
  })
})

describe('PDF — planșa pe rând', () => {
  it('fiecare PV își arată planșa lui; rândul fără planșă primește planșa comună', async () => {
    const randuri = valideazaRanduri([
      { data: 'D1', identificare: 'km A', fel: 'fir' },
      { data: 'D2', identificare: 'km B', fel: 'subtraversare', obiect: 'tub', plansa: 'PL-SUB-7' },
    ]).ok
    let pagini = null
    await genereazaPdfPat({ randuri, tronsonNr: 6, plansa: 'PL-MONTAJ', randeaza: async (p) => { pagini = p; return { blob: {}, pagini: p.length } } })
    expect(pagini.map(p => p.match(/data-plansa="1">([^<]*)</)[1])).toEqual(['PL-MONTAJ', 'PL-SUB-7'])
  })
})

describe('planșa fără tăiere tăcută (cerere 14.12)', () => {
  it('planșa pe rând de 120 de caractere trece întreagă; peste 300 = eroare vizibilă pe rând', async () => {
    const { LIMITA_PLANSA, eroarePlansa } = await import('./ctcGenerarePat.js')
    const lunga = 'des. nr. 1413-01-08-01 ; des. nr. 1413-01-08-SM ; '.repeat(3).slice(0, 120)
    const v = valideazaRanduri([{ data: 'd', identificare: 'i', fel: 'fir', plansa: lunga }])
    expect(v.erori).toEqual([]); expect(v.ok[0].plansa).toBe(lunga.trim())
    const prea = valideazaRanduri([{ data: 'd', identificare: 'i', fel: 'fir', plansa: 'x'.repeat(LIMITA_PLANSA + 1) }])
    expect(prea.erori[0].mesaj).toMatch(/301 caractere \(cel mult 300\)/)
    expect(eroarePlansa('x'.repeat(LIMITA_PLANSA))).toBe(null)
  })
})
