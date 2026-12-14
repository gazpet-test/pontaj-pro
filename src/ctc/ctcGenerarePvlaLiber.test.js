// Teste — generatoarele PVLA cu texte pe rând („montaj fir conductă”, „tragere în gaura forată”): logica pură + macheta. Date sintetice.
import { describe, it, expect } from 'vitest'
import { tipPvlaLiber, TIPURI_PVLA_LIBER, parseazaLipireLiber, valideazaRanduriLiber, textePvLiber, rezumatLiber, CONFIG_PVLA_LIBER, liniiEstimate } from './ctcGenerarePvlaLiber.js'
import { genereazaPdfLiber, paginaPvLiberHtml } from './ctcGenerarePvlaLiberPdf.js'
import { paginaPvPatHtml } from './ctcGenerarePatPdf.js'
import { tipGenerare, TIPURI_GENERARE, decizieCiorna } from './ctcGenerareSudura.js'
import { TIP_PAT } from './ctcGenerarePat.js'

const T = '\t'
const linie = (...c) => c.join(T)

describe('potrivirea poziției', () => {
  it('denumirile din carte (cu / fără diacritice, cu paranteza) → tipul lor; pat rămâne pat; alte poziții PVLA sau „foraj” fără buton', () => {
    expect(tipPvlaLiber('PVLA montaj fir conductă (sudare pe rampă / în șanț)')).toBe('pvla_montaj_fir')
    expect(tipPvlaLiber('pvla MONTAJ FIR CONDUCTA')).toBe('pvla_montaj_fir')
    expect(tipPvlaLiber('PVLA tragere în gaura forată (FOD)')).toBe('pvla_tragere_foraj')
    expect(tipPvlaLiber('PVLA tragere in gaura forata')).toBe('pvla_tragere_foraj')
    expect(tipPvlaLiber('Protocol / raport traseu foraj dirijat (FOD)')).toBe(null)
    expect(tipGenerare({ denumire_document: 'PVLA montaj fir conductă (sudare pe rampă / în șanț)', tronson: 'T5' })).toBe('pvla_montaj_fir')
    expect(tipGenerare({ denumire_document: 'PVLA tragere în gaura forată (FOD)', tronson: 'T3' })).toBe('pvla_tragere_foraj')
    expect(tipGenerare({ denumire_document: 'PVLA tragere în gaura forată (FOD)', tronson: null })).toBe(null)
    expect(tipGenerare({ denumire_document: 'PVLA pat de pământ mărunțit', tronson: 'T4' })).toBe(TIP_PAT)
    expect(tipGenerare({ denumire_document: 'PVLA astupare șanț', tronson: 'T4' })).toBe(null)
    expect(tipGenerare({ denumire_document: 'Protocol / raport traseu foraj dirijat (FOD)', tronson: 'T4' })).toBe(null)
    for (const k of Object.keys(TIPURI_PVLA_LIBER)) expect(TIPURI_GENERARE[k].fisier).toBe(TIPURI_PVLA_LIBER[k].fisier)
  })
  it('nu se scrie peste un fișier pus de om', () => {
    expect(decizieCiorna({ id: 9, status: 'incarcat', sursa: 'upload', fisier_path: 'carte-1/scan.pdf', fisier_bucket: 'ctc-documente' }, 1).permis).toBe(false)
  })
})

describe('lipirea (7 câmpuri, TAB)', () => {
  it('„;” și „,” în texte; câmpuri opționale goale; linie goală sărită', () => {
    const t = [
      linie('24.07.2026', 'lansare țeavă Dn600, L= 260m; TRONSON 10', 'între km40+000 ÷ km45+000', 'des. A ; des. B', 'Lansarea s-a realizat; cu macarale, conform proiectului.', 'astuparea șanțului.', '12'),
      '',
      linie('25.07.2026', 'faza 2', 'km 2', '', 'concluzie 2', '', ''),
    ].join('\n')
    const r = parseazaLipireLiber(t)
    expect(r.erori).toEqual([])
    expect(r.randuri).toEqual([
      { data: '24.07.2026', faza: 'lansare țeavă Dn600, L= 260m; TRONSON 10', identificare: 'între km40+000 ÷ km45+000', plansa: 'des. A ; des. B', concluzii: 'Lansarea s-a realizat; cu macarale, conform proiectului.', seTrece: 'astuparea șanțului.', numar: '12' },
      { data: '25.07.2026', faza: 'faza 2', identificare: 'km 2', plansa: '', concluzii: 'concluzie 2', seTrece: '', numar: '' },
    ])
  })
  it('faza / identificare / concluzii goale, linie fără TAB, prea multe câmpuri → eroare pe linie', () => {
    const r = parseazaLipireLiber([
      linie('d', '', 'i', '', 'c'),
      linie('d', 'f', '', '', ''),
      'd;f;i;p;c',
      linie('d', 'f', 'i', 'p', 'c', 's', 'n', ''),
      linie('d', 'f', 'i', 'p', 'c'),
    ].join('\n'))
    expect(r.randuri).toHaveLength(1)
    expect(r.erori.map(e => e.linie)).toEqual([1, 2, 3, 4])
    expect(r.erori[0].mesaj).toBe('lipsește faza')
    expect(r.erori[1].mesaj).toBe('lipsește identificarea, concluziile')
    expect(r.erori[2].mesaj).toMatch(/nu are TAB/)
    expect(r.erori[3].mesaj).toMatch(/8 coloane/)   // o coloană în plus, chiar goală, e respinsă
  })
})

describe('validare, texte, rezumat', () => {
  it('rândul neatins se sare; cel incomplet = blocaj pe rând', () => {
    const v = valideazaRanduriLiber([{ data: '', faza: '', identificare: '', plansa: '', concluzii: '', seTrece: '', numar: '' }, { data: 'd', faza: 'f', identificare: '', concluzii: 'c', plansa: 'P' }])
    expect(v.ok).toEqual([])
    expect(v.erori).toEqual([{ index: 1, mesaj: 'lipsește identificarea' }])
  })
  it('planșa pe rând vs comună; număr gol = puncte; „se poate trece la” păstrat', () => {
    const [a, b] = valideazaRanduriLiber([
      { data: 'd1', faza: 'f1', identificare: 'i1', concluzii: 'c1', plansa: 'PL-R', seTrece: 'astupare', numar: '' },
      { data: 'd2', faza: 'f2', identificare: 'i2', concluzii: 'c2' },
    ]).ok
    const ta = textePvLiber(a, { proiect: 'P', plansa: 'PL-C' }), tb = textePvLiber(b, { proiect: '', plansa: 'PL-C' })
    expect([ta.plansa, tb.plansa]).toEqual(['PL-R', 'PL-C'])
    expect(ta.numar).toBe(CONFIG_PVLA_LIBER.puncte)
    expect(tb.proiect).toBe(CONFIG_PVLA_LIBER.puncte)
    expect([ta.seTrece, tb.seTrece]).toEqual(['astupare', ''])
    const rz = rezumatLiber({ validare: valideazaRanduriLiber([a, b]), proiect: '', plansa: '' })
    expect(rz).toMatchObject({ nrPv: 2, cuPlansaProprie: 1, cuSeTrece: 1, gol: false })
    expect(rz.avertismente.join(' ')).toMatch(/proiectului/)
    expect(rz.avertismente.join(' ')).toMatch(/la 1 PV-uri/)
    expect(rz.avertismente.join(' ')).toMatch(/2 PV-uri fără număr/)
  })
  it('text foarte lung → avertisment cu numărul rândului; 600 de caractere la concluzii nu dau avertisment', () => {
    const rs = valideazaRanduriLiber([
      { data: 'd', faza: 'f'.repeat(200), identificare: 'i', concluzii: 'cuvânt '.repeat(86), plansa: 'p' },
      { data: 'd', faza: 'f '.repeat(600), identificare: 'i '.repeat(300), concluzii: 'c '.repeat(900), seTrece: 's '.repeat(300), plansa: 'p' },
    ])
    const rz = rezumatLiber({ validare: rs, proiect: 'P', plansa: 'p' })
    expect(rz.avertismente.find(x => /prea lung/.test(x))).toMatch(/rândurile 2:/)
    expect(liniiEstimate(textePvLiber(rs.ok[0], { proiect: 'P' }))).toBeLessThanOrEqual(CONFIG_PVLA_LIBER.liniiDisponibile)
    // obiectivul lung din antet intră în estimare: același rând, cu un obiectiv foarte lung, trece pragul
    const scurt = valideazaRanduriLiber([{ data: 'd', faza: 'f '.repeat(150), identificare: 'i', concluzii: 'c '.repeat(700), plansa: 'p' }])
    expect(rezumatLiber({ validare: scurt, proiect: 'P', plansa: 'p', obiectiv: '' }).avertismente.some(x => /prea lung/.test(x))).toBe(false)
    expect(rezumatLiber({ validare: scurt, proiect: 'P', plansa: 'p', obiectiv: 'O '.repeat(600) }).avertismente.some(x => /prea lung/.test(x))).toBe(true)
  })
})

describe('PDF', () => {
  it('o pagină pe rând, în ordine; „Se poate trece la” doar când e completat; planșa pe rând; textul escapat; fără nume implicite', async () => {
    const rs = valideazaRanduriLiber([
      { data: 'D1', faza: 'faza <1>', identificare: 'i1', concluzii: 'c1', seTrece: 'astuparea șanțului.' },
      { data: 'D2', faza: 'faza 2', identificare: 'i2', concluzii: 'c2', plansa: 'PL-R' },
    ]).ok
    let pagini = null
    const r = await genereazaPdfLiber({ randuri: rs, tronsonNr: '8', proiect: 'P', plansa: 'PL-C', obiectiv: 'Obiectiv test', semnatari: {}, randeaza: async (p) => { pagini = p; return { blob: {}, pagini: p.length } } })
    for (const p of pagini) expect(p.match(/data-tronson="1">([^<]*)</)[1]).toBe('8')
    expect(r.pagini).toBe(2)
    expect(pagini.map(p => p.match(/data-data="1">([^<]*)</)[1])).toEqual(['D1', 'D2'])
    expect(pagini[0]).toContain('faza &lt;1&gt;')
    expect(pagini[0]).toContain('<b>Se poate trece la:</b> <span data-se-trece="1">astuparea șanțului.</span>')
    expect(pagini[1]).not.toContain('Se poate trece la')
    expect(pagini.map(p => p.match(/data-plansa="1">([^<]*)</)[1])).toEqual(['PL-C', 'PL-R'])
    for (const p of pagini) expect(p.match(/<div data-nume="1"[^>]*><\/div>/g)).toHaveLength(2)
    expect(pagini[0]).toContain('PROCES - VERBAL PENTRU VERIFICAREA CALITĂȚII LUCRĂRILOR CE DEVIN ASCUNSE')
  })
  it('o pagină care nu încape = eroarea randării, propagată; fără rânduri = eroare', async () => {
    const rs = valideazaRanduriLiber([{ data: 'd', faza: 'f', identificare: 'i', concluzii: 'c' }]).ok
    await expect(genereazaPdfLiber({ randuri: rs, randeaza: async () => { throw new Error('PV-ul 1 nu încape pe o pagină A4.') } })).rejects.toThrow(/nu încape/)
    await expect(genereazaPdfLiber({ randuri: [] })).rejects.toThrow(/niciun PV/)
  })
  it('macheta comună: pagina de pat nu are rândul „Se poate trece la” și nici tronsonul în antet (îl are în fază)', () => {
    const pat = paginaPvPatHtml({ data: 'd', identificare: 'i', fel: 'fir' }, { tronsonNr: 1 })
    expect(pat).not.toContain('Se poate trece la')
    expect(pat).not.toContain('data-tronson')
    expect(pat).toContain('- TRONSON 1')
    expect(paginaPvLiberHtml({ data: 'd', faza: 'f', identificare: 'i', concluzii: 'c', seTrece: '' }, {})).not.toContain('Se poate trece la')
  })
})
