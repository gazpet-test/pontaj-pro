// Testele logicii pure a filei „🛣️ Subtraversări” (CTC S6). Așteptările sunt scrise de mână din contract (docs/ctc/S6_SUBTRAVERSARI.md §2), nu din cod (L25).
import { describe, it, expect } from 'vitest'
import {
  optiuniSubtraversariValide, normalizeazaCod, categorieCod, fmtKm, parseKm, stareTub, aziBucuresti, payloadSubtraversare, formularDin, payloadAnulare,
  marcajIzometrie, sudurePeTraversare, OPERATII, argumenteOperatie, decizieSubtraversare, mesajRefuzSubtraversare,
  optiuniS6Vechi, etichetaCategorie, normalizeazaPlanse, fmtPlansa, esteIntentieVeche, nrCaractere,
} from './ctcSubtraversari.js'

// = fn_ctc_subtraversari_optiuni() din 20270130a (S6+, scris de mână din contract §8)
const O = {
  categorii: ['TA', 'TD', 'THC', 'TCF'], cod_re: '^(TA|TD|THC|TCF)([1-9][0-9]{0,2})?$', tipuri: ['lest', 'tub_protectie', 'fir_curent', 'necunoscut'],
  categorii_denumiri: { TA: 'Traversare apă', TD: 'Traversare drum', THC: 'Traversare canal hidrografic', TCF: 'Traversare cale ferată' },
  tipuri_cu_tub: ['tub_protectie'], metode: ['sapatura_deschisa', 'foraj_orizontal', 'necunoscut'], executie: ['planificat', 'executat'], lungime_max_m: 100000,
  planse_feluri: ['detaliu_executie', 'plan_situatie', 'altul', 'necunoscut'], planse_max: 20, plansa_max_caractere: 60,
  izometrie_cheie: { TD: '@TD' }, operatii: ['salveaza', 'anuleaza'],
}
// = listele 20270129a (înainte de S6+)
const O_VECHI = { categorii: ['TA', 'TD', 'THC', 'CF'], cod_re: '^(TA|TD|THC|CF)([1-9][0-9]{0,2})?$', tipuri: O.tipuri, tipuri_cu_tub: O.tipuri_cu_tub, metode: O.metode,
  executie: O.executie, lungime_max_m: 100000, izometrie_cheie: { TD: '@TD' }, operatii: ['salveaza', 'anuleaza'] }
const PL1 = [{ numar: 'PL-1', fel: 'detaliu_executie' }]
const F = (x = {}) => ({ carte: 7, cod: 'TA4', denumire: 'Pârâu sintetic', unitate: '', tronson: '', km_start: '14+355', km_end: '14+387', lungime_teava: '32,5', tip: 'lest',
  lungime_tub: '', metoda: 'sapatura_deschisa', planse: PL1, executie: 'executat', data_executie: '2026-05-20', observatii: '', motiv: '', ...x })
const AZI = '2026-12-02'

describe('listele din BD', () => {
  it('forma minimă; altfel ecranul nu inventează', () => {
    expect(optiuniSubtraversariValide(O)).toBe(true)
    expect(optiuniSubtraversariValide({ ...O, tipuri_cu_tub: ['tub'] })).toBe(false)
    expect(optiuniSubtraversariValide({ ...O, cod_re: '(' })).toBe(false)
    expect(optiuniSubtraversariValide({ ...O, metode: ['foraj_orizontal'] })).toBe(false)
    expect(optiuniSubtraversariValide(null)).toBe(false)
    expect(optiuniSubtraversariValide({ ...O, planse_feluri: ['altul'] })).toBe(false)
    expect(optiuniSubtraversariValide({ ...O, planse_max: 0 })).toBe(false)
    expect(optiuniSubtraversariValide({ ...O, categorii_denumiri: { TA: 'x' } })).toBe(false)
  })
  it('listele de dinainte de 20270130a = „vechi” (fila neactivă), nu valide', () => {
    expect(optiuniSubtraversariValide(O_VECHI)).toBe(false)
    expect(optiuniS6Vechi(O_VECHI)).toBe(true)
    expect(optiuniS6Vechi(O)).toBe(false)
  })
  it('denumirile categoriilor vin din BD (THC = Traversare canal hidrografic)', () => {
    expect(etichetaCategorie('THC', O)).toBe('Traversare canal hidrografic')
    expect(etichetaCategorie('TCF', O)).toBe('Traversare cale ferată')
    expect(etichetaCategorie('CF', O)).toBe('CF')
  })
})

describe('codul', () => {
  it('normalizat ca în server (majuscule, fără spații) și categoria = prefixul cel mai lung', () => {
    expect(normalizeazaCod(' td 15 ')).toBe('TD15')
    const cazuri = [['TA4', 'TA'], ['TD14', 'TD'], ['THC', 'THC'], ['THC2', 'THC'], ['TCF1', 'TCF'], ['tcf 2', 'TCF'], ['CF1', null], ['TD999', 'TD'], ['td14', 'TD'],
      ['TD014', null], ['TD0', null], ['TD1000', null], ['TX4', null], ['TD14A', null], ['TCF2B', null], ['T4', null], ['', null]]
    for (const [c, ast] of cazuri) expect([c, categorieCod(c, O)]).toEqual([c, ast])
  })
})

describe('km ca pe planșe', () => {
  it('14+355 ↔ 14355; altă formă = eroare', () => {
    expect(fmtKm(14355)).toBe('14+355'); expect(fmtKm(0)).toBe('0+000'); expect(fmtKm(42130)).toBe('42+130'); expect(fmtKm(null)).toBe('—')
    expect(parseKm('14+355')).toEqual({ valoare: 14355 }); expect(parseKm(' 0+007 ')).toEqual({ valoare: 7 }); expect(parseKm('')).toEqual({ valoare: null })
    for (const t of ['14,355', '14355', '14+35', '14+3550', '-1+000', '14+355.5']) expect(parseKm(t).eroare).toBeTruthy()
  })
})

describe('lungimea tubului: valoare / nu se aplică / necunoscută', () => {
  it('derivat din tip, nu din NULL', () => {
    expect(stareTub({ tip: 'lest', lungime_tub_m: null }, O).text).toBe('nu se aplică')
    expect(stareTub({ tip: 'fir_curent', lungime_tub_m: null }, O).text).toBe('nu se aplică')
    expect(stareTub({ tip: 'tub_protectie', lungime_tub_m: null }, O).text).toBe('necunoscută')
    expect(stareTub({ tip: 'tub_protectie', lungime_tub_m: '70.00' }, O).text).toBe('70 m')
    expect(stareTub({ tip: 'necunoscut', lungime_tub_m: null }, O).text).toMatch(/^necunoscută/)
  })
})

describe('data de azi în Europe/Bucharest', () => {
  it('23:30 UTC pe 31.12 = deja 01.01 la București', () => {
    expect(aziBucuresti(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01')
    expect(aziBucuresti(new Date('2026-07-01T20:59:00Z'))).toBe('2026-07-01')
  })
})

describe('formularul → payload', () => {
  it('creare: forma canonică; lungimea cu virgulă; NULL pentru necunoscut', () => {
    const r = payloadSubtraversare(F(), O, null, AZI)
    expect(r).toEqual({ payload: { carte: 7, cod: 'TA4', denumire: 'Pârâu sintetic', unitate: null, tronson: null, km_start_m: 14355, km_end_m: 14387, lungime_teava_m: 32.5,
      tip: 'lest', lungime_tub_m: null, metoda: 'sapatura_deschisa', planse: [{ numar: 'PL-1', fel: 'detaliu_executie' }], executie: 'executat', data_executie: '2026-05-20', observatii: null,
      subtraversare: null, versiune: null, motiv: null } })
    const p = payloadSubtraversare(F({ cod: 'thc', km_start: '', km_end: '', lungime_teava: '', tip: 'necunoscut', metoda: 'necunoscut', planse: [], executie: 'planificat', data_executie: '' }), O, null, AZI).payload
    expect([p.cod, p.km_start_m, p.km_end_m, p.lungime_teava_m, p.planse, p.data_executie]).toEqual(['THC', null, null, null, [], null])
  })
  it('tub doar la tub_protectie; executat fără dată = necunoscută', () => {
    expect(payloadSubtraversare(F({ tip: 'tub_protectie', lungime_tub: '70' }), O, null, AZI).payload.lungime_tub_m).toBe(70)
    expect(payloadSubtraversare(F({ data_executie: '' }), O, null, AZI).payload.data_executie).toBe(null)
  })
  it('refuzurile (aceleași reguli ca serverul, 22023)', () => {
    const refuz = (x) => payloadSubtraversare(F(x), O, null, AZI).eroare
    expect(refuz({ cod: 'TD014' })).toMatch(/Codul/)
    expect(refuz({ denumire: '   ' })).toMatch(/Denumirea/)
    expect(refuz({ km_end: '' })).toMatch(/ambele/)
    expect(refuz({ km_start: '14+400' })).toMatch(/după/)
    expect(refuz({ km_start: '14,355' })).toMatch(/forma/)
    expect(refuz({ lungime_teava: '12,345' })).toMatch(/zecimale/)
    expect(refuz({ lungime_teava: '0' })).toMatch(/pozitiv/)
    expect(refuz({ lungime_teava: '100000,01' })).toMatch(/100000/)
    expect(refuz({ lungime_tub: '10' })).toMatch(/tub de protecție/)
    expect(refuz({ tip: 'necunoscut', lungime_tub: '10' })).toMatch(/tub de protecție/)
    expect(refuz({ executie: 'planificat' })).toMatch(/executată/)
    expect(refuz({ data_executie: '2026-12-03' })).toMatch(/viitor/)
    expect(refuz({ data_executie: '1999-12-31' })).toMatch(/2000/)
    expect(refuz({ data_executie: '2026-02-30' })).toMatch(/AAAA-LL-ZZ/)
    expect(refuz({ tip: 'teava' })).toMatch(/tipul/)
    expect(refuz({ metoda: '' })).toMatch(/metoda/)
    expect(refuz({ planse: [{ numar: 'x'.repeat(61), fel: 'altul' }] })).toMatch(/60/)
    expect(refuz({ cod: 'CF1' })).toMatch(/TCF/)
  })
  it('lista de planșe: aceleași reguli ca validatorul din BD (§8.2)', () => {
    expect(normalizeazaPlanse([{ numar: ' DE-1 ', fel: 'detaliu_executie' }, { numar: 'PS-1', fel: 'plan_situatie' }], O))
      .toEqual({ valoare: [{ numar: 'DE-1', fel: 'detaliu_executie' }, { numar: 'PS-1', fel: 'plan_situatie' }] })
    expect(normalizeazaPlanse([], O)).toEqual({ valoare: [] })
    expect(normalizeazaPlanse(undefined, O)).toEqual({ valoare: [] })
    expect(normalizeazaPlanse([{ numar: '  ', fel: 'altul' }], O).eroare).toMatch(/nu are număr/)
    expect(normalizeazaPlanse([{ numar: 'PL-1', fel: 'sectiune' }], O).eroare).toMatch(/felul/)
    expect(normalizeazaPlanse([{ numar: 'PL-1', fel: 'altul' }, { numar: 'pl-1 ', fel: 'necunoscut' }], O).eroare).toMatch(/de două ori/)
    expect(normalizeazaPlanse(Array.from({ length: 21 }, (_, i) => ({ numar: 'P' + i, fel: 'altul' })), O).eroare).toMatch(/20/)
    expect(normalizeazaPlanse(Array.from({ length: 20 }, (_, i) => ({ numar: 'P' + i, fel: 'altul' })), O).valoare.length).toBe(20)
    expect(normalizeazaPlanse([{ numar: 'y'.repeat(60), fel: 'altul' }], O).valoare.length).toBe(1)
    expect(fmtPlansa({ numar: 'PS-1', fel: 'plan_situatie' })).toBe('PS-1 (plan de situație)')
  })
  it('limitele în CARACTERE ca length(text) din PostgreSQL, nu în unități UTF-16 (review ecran r1 P2)', () => {
    const A = String.fromCodePoint(0x1D400)   // „𝐀”: 1 caracter, 2 unități UTF-16
    expect(nrCaractere(A)).toBe(1)
    expect(normalizeazaPlanse([{ numar: 'A'.repeat(59) + A, fel: 'altul' }], O).valoare.length).toBe(1)
    expect(normalizeazaPlanse([{ numar: 'A'.repeat(60) + A, fel: 'altul' }], O).eroare).toMatch(/60/)
    expect(payloadSubtraversare(F({ denumire: 'D'.repeat(199) + A }), O, null, AZI).payload.denumire.length).toBe(201)
    expect(payloadSubtraversare(F({ denumire: 'D'.repeat(200) + A }), O, null, AZI).eroare).toMatch(/200/)
    expect(payloadSubtraversare(F({ observatii: 'o'.repeat(499) + A }), O, null, AZI).eroare).toBeUndefined()
    expect(payloadAnulare({ id: 41, versiune: 2 }, 'm'.repeat(499) + A).payload.motiv).toBeTruthy()
    expect(payloadAnulare({ id: 41, versiune: 2 }, 'm'.repeat(500) + A).eroare).toMatch(/500/)
  })
  it('intenția ecranului vechi (payload cu planșa unică) se recunoaște; cele noi și anulările nu', () => {
    expect(esteIntentieVeche({ operatie: 'salveaza', payload: { cod: 'TA4', plansa: 'PL-1' } })).toBe(true)
    expect(esteIntentieVeche({ operatie: 'salveaza', payload: { cod: 'TA4', plansa: null } })).toBe(true)
    expect(esteIntentieVeche({ operatie: 'salveaza', payload: { cod: 'TA4', planse: [] } })).toBe(false)
    expect(esteIntentieVeche({ operatie: 'anuleaza', payload: { subtraversare: 41, versiune: 2, motiv: 'm' } })).toBe(false)
  })
  it('modificare: CAS pe id + versiune citite, motiv obligatoriu', () => {
    const ex = { id: 41, versiune: 3 }
    expect(payloadSubtraversare(F(), O, ex, AZI).eroare).toMatch(/motiv/)
    const p = payloadSubtraversare(F({ motiv: ' tubul măsurat ' }), O, ex, AZI).payload
    expect([p.subtraversare, p.versiune, p.motiv]).toEqual([41, 3, 'tubul măsurat'])
  })
  it('formularul pornit dintr-un rând citit reproduce valorile (dus-întors)', () => {
    const s = { id: 41, versiune: 3, cod: 'TD14', denumire: 'Drum', unitate_id: 9, tronson_id: 30, km_start_m: 42055, km_end_m: 42130, lungime_teava_m: '75.00', tip: 'tub_protectie',
      lungime_tub_m: '72.50', metoda: 'foraj_orizontal', planse: [{ fel: 'plan_situatie', numar: 'PS-14' }, { fel: 'necunoscut', numar: 'X-2' }], executie: 'executat', data_executie: '2026-06-02', observatii: null }
    const p = payloadSubtraversare({ ...formularDin(s, 7), motiv: 'm' }, O, s, AZI).payload
    expect(p).toEqual({ carte: 7, cod: 'TD14', denumire: 'Drum', unitate: 9, tronson: 30, km_start_m: 42055, km_end_m: 42130, lungime_teava_m: 75, tip: 'tub_protectie',
      lungime_tub_m: 72.5, metoda: 'foraj_orizontal', planse: [{ numar: 'PS-14', fel: 'plan_situatie' }, { numar: 'X-2', fel: 'necunoscut' }], executie: 'executat', data_executie: '2026-06-02', observatii: null, subtraversare: 41, versiune: 3, motiv: 'm' })
  })
  it('anularea cere motivul', () => {
    expect(payloadAnulare({ id: 41, versiune: 2 }, '  ').eroare).toBeTruthy()
    expect(payloadAnulare({ id: 41, versiune: 2 }, ' dublură ')).toEqual({ payload: { subtraversare: 41, versiune: 2, motiv: 'dublură' } })
  })
})

describe('legătura cu sudurile Izometriei (doar citire)', () => {
  const S = [{ id: 1, sufix: '#SW@TD14' }, { id: 2, sufix: '@TD14A' }, { id: 3, sufix: '#SW@TD140' }, { id: 4, sufix: '#SW' }, { id: 5, sufix: '@TD1' }, { id: 6, sufix: null },
    { id: 7, sufix: '@TD14/A1' }]
  it('doar TD are cheie; potrivirea e exactă pe număr', () => {
    expect(marcajIzometrie('TD14', O)).toBe('@TD14')
    expect(marcajIzometrie('TA4', O)).toBe(null)
    expect(marcajIzometrie('THC', O)).toBe(null)
    expect(sudurePeTraversare(S, 'TD14', O).map(s => s.id)).toEqual([1, 2, 7])
    expect(sudurePeTraversare(S, 'TD1', O).map(s => s.id)).toEqual([5])
    expect(sudurePeTraversare(S, 'TA4', O)).toBe(null)
  })
})

describe('L05: argumentele și decizia', () => {
  it('o singură formă a argumentelor (și la retrimitere)', () => {
    const p = payloadSubtraversare(F(), O, null, AZI).payload
    expect(argumenteOperatie({ cheie: 'k1', operatie: 'salveaza', payload: p })).toEqual({ p_cheie: 'k1', p_carte: 7, p_subtraversare: null, p_versiune: null, p_cod: 'TA4',
      p_denumire: 'Pârâu sintetic', p_unitate: null, p_tronson: null, p_km_start_m: 14355, p_km_end_m: 14387, p_lungime_teava_m: 32.5, p_tip: 'lest', p_lungime_tub_m: null,
      p_metoda: 'sapatura_deschisa', p_planse: [{ numar: 'PL-1', fel: 'detaliu_executie' }], p_executie: 'executat', p_data_executie: '2026-05-20', p_observatii: null, p_motiv: null })
    expect(argumenteOperatie({ cheie: 'k2', operatie: 'anuleaza', payload: { subtraversare: 41, versiune: 2, motiv: 'm' } }))
      .toEqual({ p_cheie: 'k2', p_subtraversare: 41, p_versiune: 2, p_motiv: 'm' })
    expect(OPERATII.salveaza.rpc).toBe('fn_ctc_subtraversare_salveaza'); expect(OPERATII.anuleaza.rpc).toBe('fn_ctc_subtraversare_anuleaza')
  })
  it('decizia (tabelul S0b + 40001)', () => {
    expect(decizieSubtraversare(null)).toEqual({ actiune: 'scoate', tip: 'ok' })
    expect(decizieSubtraversare({ code: '23505', status: 409 })).toEqual({ actiune: 'scoate', tip: 'refuz' })
    expect(decizieSubtraversare({ code: '40001', status: 409 })).toEqual({ actiune: 'scoate', tip: 'refuz' })
    expect(decizieSubtraversare({ code: '40001', status: 503 })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(decizieSubtraversare({ code: 'CT409', status: 400 })).toEqual({ actiune: 'pastreaza', tip: 'conflict' })
    expect(decizieSubtraversare({ code: '42501', status: 403 }, { trimisaAnterior: true })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(decizieSubtraversare({ message: 'Failed to fetch' })).toEqual({ actiune: 'pastreaza', tip: 'necunoscut' })
    expect(mesajRefuzSubtraversare({ code: '40001' })).toMatch(/schimbat între timp/)
  })
})
