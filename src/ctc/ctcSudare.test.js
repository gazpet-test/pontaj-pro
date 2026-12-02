// Testele logicii pure a filelor S9a („WPS și sudori”, „Semnatari”). Așteptările sunt scrise de mână din contract (docs/ctc/S9A_WPS_SUDORI.md), L25.
import { describe, it, expect } from 'vitest'
import {
  optiuniSudareValide, grupeazaVerificare, rezumatVerificare, criterii, toateTrecute, rezultatEfectiv, etichetaMotiv, etichetaRemediere, numarOptional, payloadProcedura, payloadPoanson,
  payloadDomeniu, payloadExecutie, payloadSudor, OPERATII, argumenteOperatie, decizieSudare, mesajRefuzSudare, codSudura, separatoarePoanson, textSeparatoarePoanson,
} from './ctcSudare.js'

const OPT = { tipuri_procedura: ['wps', 'wpqr'], procedee: ['111', '135', '136', '141'], material_grupe: ['1.2'], pozitii: ['H-L045'], tip_imbinare: ['BW'],
  roluri: ['ctc', 'rte'], roluri_hr: { rte: ['RTE'] }, roluri_rubrica: ['ctc'], roluri_fara_sursa: ['isc'], poanson_re: '^[A-Z0-9][A-Z0-9.-]{0,19}$', remediere_max: 9 }

describe('listele din BD', () => {
  it('forma minimă; lipsă / goală = invalid (nu inventăm valori)', () => {
    expect(optiuniSudareValide(OPT)).toBe(true)
    expect(optiuniSudareValide({ ...OPT, procedee: [] })).toBe(false)
    expect(optiuniSudareValide({ ...OPT, remediere_max: '9' })).toBe(false)
    expect(optiuniSudareValide(null)).toBe(false)
  })
  // valorile cheii poanson_separatori din 20270126a și 20270127a, scrise de mână (decizia owner-ului din 02.12.2026: „;” separă poansoane)
  it('separatoarele poansonului: citite din listele BD, nu inventate (înainte și după 20270127a)', () => {
    expect(separatoarePoanson({ ...OPT, poanson_separatori: '[/,+[:space:]]+' })).toEqual(['„/”', '„,”', '„+”', 'spațiu'])
    expect(separatoarePoanson({ ...OPT, poanson_separatori: '[/,+;[:space:]]+' })).toEqual(['„/”', '„,”', '„+”', '„;”', 'spațiu'])
    expect(textSeparatoarePoanson({ ...OPT, poanson_separatori: '[/,+[:space:]]+' })).toBe('„/”, „,”, „+” și spațiu')
    expect(textSeparatoarePoanson({ ...OPT, poanson_separatori: '[/,+;[:space:]]+' })).toBe('„/”, „,”, „+”, „;” și spațiu')
    expect(textSeparatoarePoanson({ ...OPT, poanson_separatori: '[;]+' })).toBe('„;”')
    // altă formă (lipsă, fără „+”, escape, alte clase POSIX, goală) = null → textul generic, nu o listă ghicită
    for (const re of [undefined, null, 7, '', '[/,+;[:space:]]', '/|;', '[\\s;]+', '[/;[:alpha:]]+', '[]+', '[/,]+x']) {
      expect(separatoarePoanson({ ...OPT, poanson_separatori: re }), String(re)).toBe(null)
      expect(textSeparatoarePoanson({ ...OPT, poanson_separatori: re })).toBe('separatoarele din server')
    }
    expect(textSeparatoarePoanson(null)).toBe('separatoarele din server')
    // listele vechi (fără cheie) rămân valide: cheia nu e cerută de forma minimă
    expect(optiuniSudareValide(OPT)).toBe(true)
  })
})

const TOT_TRECUT = Object.fromEntries(['procedura', 'autorizatie', 'valabilitate', 'proces', 'grosime', 'diametru'].map(k => [k, ['trecut', k + '_ok']]))
describe('verificarea (calculată de server): grupare și rezumat', () => {
  const R = [
    { executie_id: 1, sudura_id: 11, nr: 5, sufix: '', remediere: 0, rezultat: 'trecut', verificari: TOT_TRECUT },
    { executie_id: 1, sudura_id: 11, nr: 5, sufix: '', remediere: 0, rezultat: 'neconcordanta', verificari: { ...TOT_TRECUT, proces: ['neconcordanta', 'proces_neacoperit'] } },
    { executie_id: 2, sudura_id: 12, nr: 6, sufix: 'A', remediere: 1, rezultat: 'necunoscut', verificari: { ...TOT_TRECUT, procedura: ['necunoscut', 'procedura_lipsa'] } },
    { executie_id: 3, sudura_id: 13, nr: 7, sufix: '', remediere: 0, rezultat: 'trecut', verificari: TOT_TRECUT },
  ]
  it('răspuns incomplet (criterii lipsă / fără motiv / rezultat necunoscut) nu apare „trecut” nici pe rând, nici în rezumat (review ecran r2)', () => {
    const inc = [
      { executie_id: 1, rezultat: 'trecut', verificari: { procedura: ['trecut', 'procedura_valabila'] } },
      { executie_id: 2, rezultat: 'trecut', verificari: Object.fromEntries(Object.keys(TOT_TRECUT).map(k => [k, ['trecut']])) },
      { executie_id: 3, rezultat: 'ok', verificari: TOT_TRECUT },
      { executie_id: 4, rezultat: 'trecut', verificari: { ...TOT_TRECUT, grosime: ['neconcordanta', 'grosime_neacoperita'] } },
    ]
    expect(inc.map(rezultatEfectiv)).toEqual(['necunoscut', 'necunoscut', 'necunoscut', 'neconcordanta'])
    const g = grupeazaVerificare(inc)
    expect(g.map(x => [x.executie_id, x.rezultat, x.sudori[0].rezultat, x.sudori[0].rezultat_server])).toEqual([[1, 'necunoscut', 'necunoscut', 'trecut'],
      [2, 'necunoscut', 'necunoscut', 'trecut'], [3, 'necunoscut', 'necunoscut', 'ok'], [4, 'neconcordanta', 'neconcordanta', 'trecut']])
    expect(rezumatVerificare(g)).toEqual({ executii: 4, trecut: 0, neconcordanta: 1, necunoscut: 3 })
    expect(toateTrecute(inc[1].verificari)).toBe(false)
    // motivul gol / lipsă (perechea are 2 elemente) = tot necunoscut
    expect(rezultatEfectiv({ rezultat: 'trecut', verificari: { ...TOT_TRECUT, proces: ['trecut', ' '] } })).toBe('necunoscut')
    expect(rezultatEfectiv({ rezultat: 'trecut', verificari: { ...TOT_TRECUT, grosime: ['trecut', null] } })).toBe('necunoscut')
    expect(rezultatEfectiv({ rezultat: 'trecut', verificari: TOT_TRECUT })).toBe('trecut')
  })
  it('execuția = cel mai rău dintre sudori (neconcordanta > necunoscut > trecut)', () => {
    const g = grupeazaVerificare(R)
    expect(g.map(x => [x.executie_id, x.rezultat, x.sudori.length])).toEqual([[1, 'neconcordanta', 2], [2, 'necunoscut', 1], [3, 'trecut', 1]])
    expect(rezumatVerificare(g)).toEqual({ executii: 3, trecut: 1, neconcordanta: 1, necunoscut: 1 })
  })
  it('criteriile în ordinea fixă; motivele etichetate; un motiv nou apare brut', () => {
    // toate cele șase, în ordinea fixă; un criteriu lipsă / cu altă formă = necunoscut (review ecran r1: nu „toate trecute”)
    expect(criterii({ diametru: ['trecut', 'diametru_acoperit'], procedura: ['necunoscut', 'procedura_lipsa'], proces: ['ok', 'x'] }))
      .toEqual([['procedura', 'necunoscut', 'procedura_lipsa'], ['autorizatie', 'necunoscut', 'criteriu_lipsa'], ['valabilitate', 'necunoscut', 'criteriu_lipsa'],
        ['proces', 'necunoscut', 'criteriu_lipsa'], ['grosime', 'necunoscut', 'criteriu_lipsa'], ['diametru', 'trecut', 'diametru_acoperit']])
    expect(toateTrecute({})).toBe(false)
    expect(toateTrecute({ procedura: ['trecut', 'a'] })).toBe(false)
    expect(toateTrecute(Object.fromEntries(['procedura', 'autorizatie', 'valabilitate', 'proces', 'grosime', 'diametru'].map(k => [k, ['trecut', 'm']])))).toBe(true)
    expect(etichetaMotiv('expirata_la_executie')).toBe('autorizația era expirată')
    expect(etichetaMotiv('motiv_nou_din_server')).toBe('motiv_nou_din_server')
    expect([0, 1, 2].map(etichetaRemediere)).toEqual(['inițială', 'R', 'R2'])
    expect(codSudura({ nr: 12, sufix: 'A' })).toBe('12A')
  })
})

describe('numerele (L17: helper-ul existent, fără rotunjire tăcută)', () => {
  it('gol = NULL; virgula RO; zecimale în plus / zero / text = eroare', () => {
    expect(numarOptional('', 2, 'G')).toEqual({ valoare: null })
    expect(numarOptional('6,3', 2, 'G')).toEqual({ valoare: 6.3 })
    expect(numarOptional('6.35', 2, 'G')).toEqual({ valoare: 6.35 })
    expect(numarOptional('6,305', 2, 'G').eroare).toMatch(/cel mult 2 zecimale/)
    expect(numarOptional('0', 2, 'G').eroare).toMatch(/pozitiv/)
    expect(numarOptional('abc', 1, 'D').eroare).toMatch(/pozitiv/)
  })
})

describe('formularele → payload (serverul verifică oricum)', () => {
  it('procedura: listele normalizate, intervalul inversat refuzat, WPQR doar pe WPS', () => {
    const p = payloadProcedura({ tip: 'wps', numar: ' W-1 ', revizie: 'A', procedee: ['136', '135', '135'], grosime_min: '6,3', grosime_max: '12,5',
      diametru_min: '', diametru_max: '711', wpqr: ['4', '2', '4'], fara_expirare: true }, OPT)
    expect(p.payload).toMatchObject({ tip: 'wps', numar: 'W-1', procedee: ['135', '136'], grosime_min: 6.3, grosime_max: 12.5, diametru_min: null, diametru_max: 711,
      wpqr: [2, 4], material_grupe: null, fara_expirare: true, valabil_pana: null })
    expect(payloadProcedura({ tip: 'wps', numar: 'W', grosime_min: '20', grosime_max: '10' }, OPT).eroare).toMatch(/minimul e peste maxim/)
    expect(payloadProcedura({ tip: 'wpqr', numar: 'Q', wpqr: [1] }, OPT).eroare).toMatch(/Doar un WPS/)
    expect(payloadProcedura({ tip: 'wps', numar: 'W', fara_expirare: true, valabil_pana: '2027-01-01' }, OPT).eroare).toMatch(/exclude/)
    expect(payloadProcedura({ tip: 'x', numar: 'W' }, OPT).eroare).toMatch(/tipul/)
  })
  it('poansonul: codul cu majuscule după forma din BD; titularul angajat SAU extern; perioada ordonată', () => {
    expect(payloadPoanson({ cod: ' ab1 ', titular: 'e:3', de_la: '2025-01-01' }, OPT).payload).toEqual({ cod: 'AB1', employee: 3, extern: null, de_la: '2025-01-01', pana_la: null })
    expect(payloadPoanson({ cod: 'AB1', titular: 'x:9', de_la: '2025-01-01', pana_la: '2025-12-31' }, OPT).payload.extern).toBe(9)
    expect(payloadPoanson({ cod: 'A B', titular: 'e:3', de_la: '2025-01-01' }, OPT).eroare).toMatch(/Codul/)
    expect(payloadPoanson({ cod: 'AB1', titular: '', de_la: '2025-01-01' }, OPT).eroare).toMatch(/titularul/)
    expect(payloadPoanson({ cod: 'AB1', titular: 'e:3', de_la: '2025-02-01', pana_la: '2025-01-01' }, OPT).eroare).toMatch(/înaintea/)
  })
  it('domeniul: prima confirmare fără motiv; corectura cere motivul și poartă versiunea citită', () => {
    expect(payloadDomeniu({ autorizatie: '5', procedee: ['135'], grosime_min: '3', grosime_max: '30' }, null).payload)
      .toMatchObject({ autorizatie: 5, versiune: null, motiv: null, grosime_min: 3, grosime_max: 30 })
    expect(payloadDomeniu({ autorizatie: '5' }, 2).eroare).toMatch(/motivul/)
    expect(payloadDomeniu({ autorizatie: '5', motiv: ' recitit ' }, 2).payload).toMatchObject({ versiune: 2, motiv: 'recitit' })
  })
  it('execuția: remedierea 0..9; data opțională; corectura poartă execuția citită (id) + versiunea + motiv', () => {
    expect(payloadExecutie({ sudura: '11', remediere: '1', data: '' }, OPT, null).payload).toMatchObject({ sudura: 11, remediere: 1, data: null, executie: null, versiune: null, motiv: null })
    expect(payloadExecutie({ sudura: '11', remediere: '10' }, OPT, null).eroare).toMatch(/Remedierea/)
    expect(payloadExecutie({ sudura: '11', remediere: '0' }, OPT, { id: 40, versiune: 3 }).eroare).toMatch(/motivul/)
    expect(payloadExecutie({ sudura: '11', remediere: '0', motiv: 'm', grosime: '9,99' }, OPT, { id: 40, versiune: 3 }).payload).toMatchObject({ executie: 40, versiune: 3, motiv: 'm', grosime: 9.99 })
    expect(payloadExecutie({ sudura: '11', remediere: '0', diametru: '219,15' }, OPT, null).eroare).toMatch(/cel mult 1 zecimale/)
  })
  it('sudorul: titularul obligatoriu; autorizația / poansonul opționale', () => {
    expect(payloadSudor({ executie: '7', titular: 'e:3', autorizatie: '5' }).payload).toEqual({ executie: 7, employee: 3, extern: null, autorizatie: 5, poanson: null })
    expect(payloadSudor({ executie: '7', titular: '' }).eroare).toMatch(/sudorul/)
  })
})

describe('argumentele RPC-urilor: o singură formă pe operație', () => {
  it('fiecare operație are RPC-ul ei și argumentele cu p_cheie', () => {
    expect(Object.keys(OPERATII).sort()).toEqual(['domeniu_confirma', 'executie_retrage', 'executie_salveaza', 'poanson_adauga', 'poanson_inchide', 'poanson_retrage',
      'procedura_adauga', 'procedura_retrage', 'sudor_adauga', 'sudor_retrage'])
    expect(argumenteOperatie({ cheie: 'k', operatie: 'sudor_retrage', payload: { sudor: 4, motiv: 'm' } })).toEqual({ p_cheie: 'k', p_sudor: 4, p_motiv: 'm' })
    // închiderea poansonului poartă sfârșitul CITIT (CAS, review BD r2)
    expect(argumenteOperatie({ cheie: 'k', operatie: 'poanson_inchide', payload: { poanson: 3, pana_la: '2026-03-31', pana_la_citit: null } }))
      .toEqual({ p_cheie: 'k', p_poanson: 3, p_pana_la: '2026-03-31', p_pana_la_citit: null })
    expect(argumenteOperatie({ cheie: 'k', operatie: 'executie_salveaza', payload: { sudura: 1, remediere: 0, data: null, procedura: null, procedee: null, grosime: null,
      diametru: null, observatii: null, executie: 40, versiune: 2, motiv: 'm' } })).toEqual({ p_cheie: 'k', p_sudura: 1, p_remediere: 0, p_data: null, p_procedura: null,
      p_procedee: null, p_grosime: null, p_diametru: null, p_observatii: null, p_executie: 40, p_versiune: 2, p_motiv: 'm' })
  })
})

describe('decizia L05 (registrul S0b + 40001)', () => {
  it('tabelul scris de mână', () => {
    expect(decizieSudare(null)).toEqual({ actiune: 'scoate', tip: 'ok' })
    expect(decizieSudare({ code: '40001', status: 409 })).toEqual({ actiune: 'scoate', tip: 'refuz' })
    expect(decizieSudare({ code: '40001', status: 503 })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(decizieSudare({ code: '40001' })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(decizieSudare({ code: '23505', status: 409 })).toEqual({ actiune: 'scoate', tip: 'refuz' })
    expect(decizieSudare({ code: 'CT409', status: 400 })).toEqual({ actiune: 'pastreaza', tip: 'conflict' })
    expect(decizieSudare({ code: '42501', status: 403 }, { trimisaAnterior: true })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(decizieSudare({ message: 'Failed to fetch' })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(mesajRefuzSudare({ code: '40001' })).toMatch(/s-au schimbat/)
  })
})
