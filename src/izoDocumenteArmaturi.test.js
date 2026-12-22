// E3c (migrarea 20270311a, docs/izometrie/E3C_ARMATURI_DESIGN.md): avizul de armături / fitinguri pe cantitate — logica ecranului
// „Documente de intrare”, fără jsdom. Validarea rândului / documentului, salvarea, cheile RPC, PV-ul, totalurile, refuzul lipirii / citirii AI și
// paritatea cu textul migrării (L19 / L25: listele așteptate vin din SQL sau din fixture-uri scrise independent, nu din constantele testate).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  SABLOANE, CHEI_ANTET, CHEI_RAND, COLOANE, TIPURI_ARMATURI, TIPURI_CU_SERIE, DN_MIN, DN_MAX, CLASA_MAX, ACTIONARE_MAX,
  MESAJ_FARA_AI_ARMATURI, MESAJ_FARA_EXCEL_ARMATURI, esteArmatura, esteTeava, esteCurba, felSablon, sablonOCR, tipuriArmaturi, cheiRand,
  randGol, randNormalizat, randDinBd, validareRand, validareDocument, totaluriDocument, eroriSalvare, argumenteSalveaza, randPentruRpc,
  normalizeazaPv, titluPv, fmtCantitate, totalListaArmaturi, rezumatRegistru, randuriDinLipire, cheieDubluraRand, campDinAntet,
} from './izoDocumenteLogica.js'

const MIGRARE = readFileSync(new URL('../supabase/migrations/20270311a_izometrie_e3c_armaturi.sql', import.meta.url), 'utf8').replace(/\r\n?/g, '\n')
const JSX = readFileSync(new URL('./IzoDocumenteIntrare.jsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n')

// magazie_tipuri_material ca pe server (seed-ul folosit și de ReceptieBucatiModal: țeavă 1, curbă 3, teu 4, flanșă 6, prezoane 9, piulițe 10,
// robinet 11, fitinguri 12, electroizolantă 13, godevil 14) + un consumabil și produsul de producție; fitingurile sunt aici INACTIVE
const TIPURI_BD = [
  { id: 1, nume: 'Țeavă', cheie: 'teava', um_implicit: 'm', activ: true },
  { id: 3, nume: 'Curbă', cheie: 'curba', um_implicit: 'buc', activ: true },
  { id: 4, nume: 'Teu', cheie: 'teu', um_implicit: 'buc', activ: true },
  { id: 6, nume: 'Flanșă', cheie: 'flansa', um_implicit: 'buc', activ: true },
  { id: 9, nume: 'Prezoane', cheie: 'prezoane', um_implicit: 'buc', activ: true },
  { id: 10, nume: 'Piulițe', cheie: 'piulite', um_implicit: 'buc', activ: true },
  { id: 11, nume: 'Robinet', cheie: 'robinet', um_implicit: 'buc', activ: true },
  { id: 12, nume: 'Fitinguri', cheie: 'fitinguri', um_implicit: 'buc', activ: false },
  { id: 13, nume: 'Îmbinare electroizolantă', cheie: 'imbinare_electroizolanta', um_implicit: 'buc', activ: true },
  { id: 14, nume: 'Godevil', cheie: 'godevil', um_implicit: 'buc', activ: true },
  { id: 15, nume: 'Consumabil', cheie: 'altele', um_implicit: 'kg', activ: true },
  { id: 16, nume: 'Produs finit producție', cheie: 'produs_productie', um_implicit: 'buc', activ: true },
]
const TIPURI = tipuriArmaturi(TIPURI_BD)
const CTX = { tipuri: TIPURI }
const S = 'aviz_armaturi'
// lista cheilor rândului pe aviz_armaturi, scrisă INDEPENDENT din contractul serverului (fn_izo_doc_salveaza + garda rândului din 20270311a):
// comunele fără perete_mm, plus cod, item, cantitate și cele patru coloane noi
const RAND_ARMATURI = ['nr_crt', 'serie', 'sarja', 'lot', 'specificatie', 'dimensiune', 'grad_otel', 'standard', 'izolatie', 'diametru_mm', 'greutate_kg',
  'decizie', 'motiv', 'observatie', 'cod', 'item', 'cantitate', 'tip_material_id', 'dn', 'clasa', 'actionare']

const rand = extra => ({ ...randGol(S, 1), tip_material_id: '4', specificatie: 'Teu egal', dn: '300', clasa: 'PN 100', cantitate: '2', ...extra })
const robinet = extra => rand({ tip_material_id: '11', specificatie: 'Robinet sferic', serie: 'RB-0001', cantitate: '1', actionare: 'reductor manual', ...extra })
const rn = extra => randNormalizat(rand(extra), S)
const niv = v => v.map(x => `${x.nivel}:${x.camp}`)
const numerotat = randuri => randuri.map((r, i) => ({ ...r, nr_crt: String(i + 1) }))
const docArm = (randuri, extra = {}) => ({ sablon: S, proiect_id: 77, depozit_id: 5,
  antet: { furnizor: 'FURNIZOR TEST SRL', nr_document: 'AV-ARM-1', data_document: '2026-12-22' }, randuri, ...extra })
const sortat = l => [...l].sort()
const chei = o => Object.keys(o).sort()

describe('E3c — șablonul aviz_armaturi', () => {
  it('al treilea șablon: eticheta, emoji, fără antet propriu și fără totaluri de document', () => {
    expect(SABLOANE.aviz_armaturi).toEqual({ label: 'Aviz armături / fitinguri', emoji: String.fromCodePoint(0x1F529), antet: [], totaluri: [] })
    expect(CHEI_ANTET.aviz_armaturi).toEqual([])
    expect([esteArmatura(S), esteTeava(S), esteCurba(S)]).toEqual([true, false, false])
    expect(['aviz_teava', 'lista_ambalare_curbe', 'aviz_armaturi'].map(felSablon)).toEqual(['teava', 'curba', 'alt'])
    for (const x of ['aviz', '', null, undefined, '__proto__', 'constructor', 'toString']) expect(() => felSablon(x)).toThrow(/șablon necunoscut/)
  })
  it('coloanele editorului = exact cheile trimise (decizia / motivul / observația au coloanele lor); fără perete / lungimi / unghiuri', () => {
    const campuri = COLOANE.aviz_armaturi.map(([c]) => c)
    expect(sortat(campuri)).toEqual(sortat(RAND_ARMATURI.filter(k => !['decizie', 'motiv', 'observatie'].includes(k))))
    for (const k of ['perete_mm', 'lungime_doc', 'lungime_masurata', 'unghi_doc', 'unghi_masurat', 'pachet_nr', 'net_kg', 'brut_kg']) expect(campuri).not.toContain(k)
    expect(COLOANE.aviz_armaturi.find(([c]) => c === 'tip_material_id')[2]).toBe('tip')
  })
  it('cheiRand: armăturile = cele 21 de chei; șabloanele vechi = exact comunele + ale șablonului (neschimbat)', () => {
    expect(sortat(cheiRand(S))).toEqual(sortat(RAND_ARMATURI))
    for (const s of ['aviz_teava', 'lista_ambalare_curbe']) expect(cheiRand(s)).toEqual([...CHEI_RAND.comune, ...CHEI_RAND[s]])
  })
})

describe('E3c — tipurile permise (tipuriArmaturi)', () => {
  it('doar tipurile ACTIVE din lista armăturilor, în ordinea listei; seria obligatorie la robinet / electroizolantă', () => {
    expect(TIPURI.map(t => [t.id, t.cheie, t.serie_obligatorie])).toEqual([[11, 'robinet', true], [13, 'imbinare_electroizolanta', true], [4, 'teu', false],
      [6, 'flansa', false], [9, 'prezoane', false], [10, 'piulite', false], [15, 'altele', false]])
    expect(TIPURI.find(t => t.id === 15)).toMatchObject({ nume: 'Consumabil', um_implicit: 'kg' })
  })
  it('activ trebuie să fie exact true, id-ul întreg > 0; un răspuns care nu e listă = eroare (nu listă goală)', () => {
    expect(tipuriArmaturi([{ id: 4, cheie: 'teu', nume: 'Teu', activ: 'true' }, { id: 0, cheie: 'teu', activ: true }, { id: 'x', cheie: 'teu', activ: true },
      { id: null, cheie: 'robinet', activ: true }, null, 'teu'])).toEqual([])
    expect(tipuriArmaturi([])).toEqual([])
    for (const x of [null, undefined, {}, 'x']) expect(() => tipuriArmaturi(x)).toThrow(/nu e listă/)
  })
})

describe('E3c — rândul gol și dus-întors BD → editor → RPC', () => {
  it('„+ Rând”: preia tipul / DN / clasa / acționarea (constantele piesei), NU cantitatea, seria, șarja, lotul', () => {
    const r = randGol(S, 2, robinet({ sarja: 'H1', lot: 'L1', diametru_mm: '323' }))
    expect(r).toMatchObject({ nr_crt: '2', tip_material_id: '11', dn: '300', clasa: 'PN 100', actionare: 'reductor manual', diametru_mm: '323',
      specificatie: 'Robinet sferic', cantitate: '', serie: '', sarja: '', lot: '', perete_mm: '', decizie: 'primit' })
    // șabloanele vechi: rândul gol rămâne fără cheile noi
    for (const s of ['aviz_teava', 'lista_ambalare_curbe']) for (const k of ['tip_material_id', 'dn', 'clasa', 'actionare']) expect([s, k, k in randGol(s, 1)]).toEqual([s, k, false])
  })
  it('rândul din BD → editor → p_randuri: aceleași valori pe cele 21 de chei', () => {
    const bd = { nr_crt: 4, serie: 'EI-77', sarja: 'H9', lot: 'L2', specificatie: 'Îmbinare electroizolantă', dimensiune: '323,9 x 8', grad_otel: 'L360NE',
      standard: 'EN 10208-2', izolatie: 'PEHD', diametru_mm: 323, greutate_kg: 41.5, decizie: 'primit_neconform', motiv: 'flanșă lovită', observatie: 'la sosire',
      cod: 'EI-300', item: '7', cantitate: 1, tip_material_id: 13, dn: 300, clasa: 'PN 100', actionare: null, bucata_id: null,
      perete_mm: null, lungime_doc_mm: null, lungime_masurata_mm: null, unghi_doc: null, unghi_masurat: null }
    const r = argumenteSalveaza({ sablon: S, id: 9, versiune: 3, depozit_id: 5, antet: {}, randuri: [randDinBd(bd)] }).p_randuri[0]
    expect(r).toEqual(Object.fromEntries(RAND_ARMATURI.map(k => [k, bd[k]])))
  })
})

describe('E3c — validarea rândului pe aviz_armaturi (oglinda ramurii aviz_armaturi din fn_izo_doc_blocante)', () => {
  it('rândurile corecte: teu fără serie pe cantitate, robinet cu serie (1), refuzat cu motiv → nicio problemă', () => {
    expect(validareRand(rn(), S, CTX)).toEqual([])
    expect(validareRand(randNormalizat(robinet(), S), S, CTX)).toEqual([])
    expect(validareRand(rn({ decizie: 'refuzat_la_receptie', motiv: 'filet deteriorat' }), S, CTX)).toEqual([])
  })
  it('tipul: lipsă / text / nepermis (țeavă, curbă, godevil, produs, inactiv, inexistent) = blocant; tipurile neîncărcate = blocant, nu „permis”', () => {
    expect(niv(validareRand(rn({ tip_material_id: '' }), S, CTX))).toEqual(['blocant:tip_material_id'])
    expect(niv(validareRand(rn({ tip_material_id: 'abc' }), S, CTX))).toEqual(['blocant:tip_material_id'])
    for (const id of ['1', '3', '14', '16', '12', '999']) {
      const v = validareRand(rn({ tip_material_id: id }), S, CTX)
      expect([id, niv(v)]).toEqual([id, ['blocant:tip_material_id']])
      expect(v[0].mesaj).toContain('nu e permis')
    }
    for (const ctx of [{}, { tipuri: null }, undefined]) expect(niv(validareRand(rn(), S, ctx))).toEqual(['blocant:tip_material_id'])
    expect(validareRand(rn(), S, {})[0].mesaj).toContain('nu e încărcată')
  })
  it('seria (D1 = a): obligatorie la robinet / electroizolantă pe rândurile ne-refuzate; opțională la rest; goală după canonizare = blocant', () => {
    expect(niv(validareRand(randNormalizat(robinet({ serie: '' }), S), S, CTX))).toEqual(['blocant:serie'])
    expect(validareRand(randNormalizat(robinet({ serie: ' ' }), S), S, CTX)[0].mesaj).toBe('seria e obligatorie la Robinet')
    expect(niv(validareRand(randNormalizat(robinet({ serie: '', tip_material_id: '13' }), S), S, CTX))).toEqual(['blocant:serie'])
    expect(niv(validareRand(randNormalizat(robinet({ serie: '', decizie: 'primit_neconform', motiv: 'carcasă fisurată' }), S), S, CTX))).toEqual(['blocant:serie'])
    expect(validareRand(randNormalizat(robinet({ serie: '', decizie: 'refuzat_la_receptie', motiv: 'fără marcaj' }), S), S, CTX)).toEqual([])
    expect(validareRand(rn({ serie: '' }), S, CTX)).toEqual([])                                     // teu: seria opțională
    expect(niv(validareRand(rn({ serie: ' -./_ ', cantitate: '1' }), S, CTX))).toEqual(['blocant:serie'])
  })
  it('formatul seriei de țeavă, lungimea, unghiul, peretele și codul curbei NU se aplică pe armături', () => {
    const r = randNormalizat(robinet({ serie: 'xyz-1', cod: '9006-610-8,8-45-6100-9990003-3', perete_mm: '7,1', lungime_doc: '12', unghi_doc: '45' }), S)
    expect([r.perete_mm, r.lungime_doc_mm, r.lungime_masurata_mm, r.unghi_doc, r.unghi_masurat]).toEqual([null, null, null, null, null])
    expect(validareRand(r, S, CTX)).toEqual([])
  })
  it('cantitatea (D2 = a): obligatorie, întreg ≥ 1, scrisă fără separatoare (1.000 e ambiguu); > 1 doar fără serie', () => {
    // r2 (Jakarinos r1 P2): gruparea se validează ÎNAINTE de a scoate spațiile — „1 2” nu devine 12, „12 34” nu devine 1234
    for (const q of ['', '0', '-2', '1,5', '2.5', '1.000', '1,000', 'abc', '1e3', '99999999999', '1 2', '12 34', '1 0000', '1\t000', '1\n000', '1  000', ' 000'])
      expect([q, niv(validareRand(rn({ cantitate: q }), S, CTX))]).toEqual([q, ['blocant:cantitate']])
    expect(validareRand(rn({ cantitate: '' }), S, CTX)[0].mesaj).toBe('lipsește cantitatea')
    expect(rn({ cantitate: '1 000' }).cantitate).toBe(1000)
    expect(rn({ cantitate: '12 345 678' }).cantitate).toBe(12345678)
    expect(rn({ cantitate: '1' + String.fromCharCode(0xa0) + '000' }).cantitate).toBe(1000)
    expect(rn({ cantitate: ' 48 ' }).cantitate).toBe(48)
    expect(validareRand(rn({ cantitate: '1 000' }), S, CTX)).toEqual([])
    expect(validareRand(rn({ cantitate: '250', serie: '' }), S, CTX)).toEqual([])
    expect(niv(validareRand(rn({ cantitate: '2', serie: 'T-01' }), S, CTX))).toEqual(['blocant:cantitate'])
    expect(validareRand(rn({ cantitate: '1', serie: 'T-01' }), S, CTX)).toEqual([])
  })
  it('DN 6–2000 întreg (opțional); clasa ≤ 40 și acționarea ≤ 60 de caractere (caractere, ca char_length)', () => {
    for (const dn of ['', '6', '2000', '300']) expect([dn, validareRand(rn({ dn }), S, CTX)]).toEqual([dn, []])
    for (const dn of ['5', '2001', '6,5', 'DN50', '-10']) expect([dn, niv(validareRand(rn({ dn }), S, CTX))]).toEqual([dn, ['blocant:dn']])
    expect(validareRand(rn({ clasa: 'x'.repeat(40) }), S, CTX)).toEqual([])
    expect(niv(validareRand(rn({ clasa: 'x'.repeat(41) }), S, CTX))).toEqual(['blocant:clasa'])
    expect(validareRand(rn({ clasa: String.fromCodePoint(0x1F529).repeat(40) }), S, CTX)).toEqual([])   // 40 de caractere = 80 de unități UTF-16
    expect(validareRand(rn({ actionare: 'a'.repeat(60) }), S, CTX)).toEqual([])
    expect(niv(validareRand(rn({ actionare: 'a'.repeat(61) }), S, CTX))).toEqual(['blocant:actionare'])
  })
  it('decizia și motivul, ca azi: fără decizie = blocant; refuzul / neconformitatea cer motiv de cel puțin 3 caractere', () => {
    expect(niv(validareRand(rn({ decizie: '' }), S, CTX))).toEqual(['blocant:decizie'])
    expect(niv(validareRand(rn({ decizie: 'refuzat_la_receptie' }), S, CTX))).toEqual(['blocant:motiv'])
    expect(niv(validareRand(rn({ decizie: 'primit_neconform', motiv: ' ab ' }), S, CTX))).toEqual(['blocant:motiv'])
    expect(validareRand(rn({ decizie: 'primit_neconform', motiv: 'abc' }), S, CTX)).toEqual([])
  })
  it('numerele comune: diametrul întreg > 0, greutatea cu cel mult o zecimală, nr. crt. întreg > 0', () => {
    expect(niv(validareRand(rn({ diametru_mm: '323,5' }), S, CTX))).toEqual(['blocant:diametru_mm'])
    expect(niv(validareRand(rn({ diametru_mm: '0' }), S, CTX))).toEqual(['blocant:diametru_mm'])
    expect(niv(validareRand(rn({ greutate_kg: '12,55' }), S, CTX))).toEqual(['blocant:greutate_kg'])
    expect(niv(validareRand(rn({ nr_crt: '1,5' }), S, CTX))).toEqual(['blocant:nr_crt'])
  })
})

describe('E3c — documentul de armături: dubluri, totaluri, fără totaluri de document', () => {
  const doc = () => docArm(numerotat([robinet({ serie: 'RB-0001' }), robinet({ serie: 'RB-0002' }),
    rand({ tip_material_id: '9', specificatie: 'Prezoane M24', dn: '', clasa: '', cantitate: '200' }),
    rand({ tip_material_id: '10', specificatie: 'Piulițe M24', dn: '', clasa: '', cantitate: '400', decizie: 'primit_neconform', motiv: 'filet rupt la o parte din lot' }),
    rand({ cantitate: '3', decizie: 'refuzat_la_receptie', motiv: 'DN greșit față de comandă' })]))
  it('documentul corect: fără blocante; rândurile și cantitatea, separat, pe decizii (refuzatele în sumă); fără comparații cu documentul', () => {
    const v = validareDocument(doc(), CTX)
    expect([v.blocante, v.avertismente, v.document]).toEqual([0, 0, []])
    expect(v.totaluri).toEqual({ randuri: 5, primit: 3, neconform: 1, refuzat: 1, cantitate: 605, cantitate_primit: 202, cantitate_neconform: 400,
      cantitate_refuzat: 3, cantitate_lipsa: 0, comparatii: [] })
  })
  it('un rând fără cantitate validă nu se adună ca 0: e numărat separat (și e blocant)', () => {
    const d = doc(); d.randuri[2].cantitate = ''
    const v = validareDocument(d, CTX)
    expect(v.totaluri).toMatchObject({ cantitate: 405, cantitate_primit: 2, cantitate_lipsa: 1 })
    expect(niv(v.randuri[2])).toEqual(['blocant:cantitate'])
  })
  it('dublura: aceeași serie canonică pe același tip = blocant; alt tip sau rândurile fără serie nu sunt dubluri', () => {
    const d = doc(); d.randuri[1].serie = 'rb 0001'
    expect(validareDocument(d, CTX).randuri[1].filter(x => x.camp === 'serie').map(x => x.mesaj))
      .toEqual(['seria RB0001 apare de două ori în document pe același tip (și pe rândul 1)'])
    const d2 = doc(); d2.randuri[1] = { ...d2.randuri[1], serie: 'RB-0001', tip_material_id: '13' }
    expect(validareDocument(d2, CTX).blocante).toBe(0)
    // același tip + DN + clasă, fără serie: nu e dublură în document (limita R7 — pe server e doar avertisment între documente)
    expect(validareDocument(docArm(numerotat([rand({ cantitate: '5' }), rand({ cantitate: '5' })])), CTX).blocante).toBe(0)
    expect(cheieDubluraRand(rn({ serie: '' }), S)).toBe(null)
    expect(cheieDubluraRand(rn({ serie: 't-1', cantitate: '1' }), S)).toBe(JSON.stringify(['T1', 4]))
  })
  it('antetul: identitatea și depozitul ca la celelalte șabloane; niciun total de document cerut sau comparat', () => {
    const d = doc(); d.antet.furnizor = ''; d.depozit_id = null
    expect(niv(validareDocument(d, CTX).document)).toEqual(['blocant:furnizor', 'blocant:depozit_id'])
    expect(totaluriDocument(S, { total_m: '1', total_bucati: '99' }, doc().randuri.map(r => randNormalizat(r, S))).comparatii).toEqual([])
  })
})

describe('E3c — ce oprește salvarea draftului pe aviz_armaturi', () => {
  it('documentul corect se salvează; seria NU e cerută la salvare (nici la robinet: acolo e blocantă abia la confirmare)', () => {
    expect(eroriSalvare(docArm(numerotat([rand(), robinet()])))).toEqual([])
    expect(eroriSalvare(docArm(numerotat([robinet({ serie: '' }), rand({ serie: '' })])))).toEqual([])
  })
  it('tipul, cantitatea, DN-ul, clasa și acționarea: exact ce ar refuza serverul la salvare (fără mesaj dublu „nu e număr”)', () => {
    const d = docArm(numerotat([rand({ tip_material_id: '' }), rand({ cantitate: '' }), rand({ cantitate: '1,5' }), rand({ cantitate: '3', serie: 'T-9' }),
      rand({ dn: '2001' }), rand({ clasa: 'c'.repeat(41) }), rand({ actionare: 'a'.repeat(61) }), rand({ tip_material_id: 'x' })]))
    expect(eroriSalvare(d)).toEqual([
      'Rândul 1: alege tipul materialului.',
      'Rândul 2: lipsește cantitatea.',
      'Rândul 3: cantitatea se scrie ca număr întreg ≥ 1, fără separatoare sau zecimale (ex. 1000).',
      'Rândul 4: un rând cu serie = o bucată (cantitatea 1); cantitatea mai mare doar pe rândurile fără serie.',
      'Rândul 5: DN-ul e număr întreg între 6 și 2000.',
      'Rândul 6: clasa are peste 40 de caractere.',
      'Rândul 7: acționarea are peste 60 de caractere.',
      'Rândul 8: tipul ales nu e valid.',
    ])
  })
  it('regulile comune rămân: decizia, izolația, precizia, nr. crt. unic', () => {
    const d = docArm(numerotat([rand({ decizie: '' }), rand({ izolatie: 'bitum' }), rand({ diametru_mm: '323,5' })]))
    d.randuri[2].nr_crt = '1'
    expect(eroriSalvare(d)).toEqual(['Rândul 1: alege decizia (primit / neconform / refuzat).', 'Rândul 2: izolația „bitum” nu e recunoscută (neizolată / PEHD / GRP).',
      'Rândul 1: diametrul se scrie în mm întregi.', 'Nr. crt. 1 e folosit de două ori.'])
  })
})

describe('E3c — argumentele fn_izo_doc_salveaza: cheile exacte pe fiecare șablon', () => {
  it('creare aviz_armaturi: antetul = creare + comune (fără chei de antet / totaluri proprii); rândul = cele 21 de chei, tipizate', () => {
    const a = argumenteSalveaza(docArm(numerotat([robinet({ clasa: ' ANSI 300 ' }), rand({ tip_material_id: '9', dn: '', clasa: '', cantitate: '200' })])))
    expect(chei(a)).toEqual(['p_antet', 'p_doc_id', 'p_randuri', 'p_scanuri', 'p_versiune'])
    expect(chei(a.p_antet)).toEqual(sortat(['proiect_id', 'depozit_id', 'sablon', 'furnizor', 'furnizor_cif', 'nr_document', 'data_document', 'observatii']))
    expect(a.p_antet).toMatchObject({ sablon: 'aviz_armaturi', proiect_id: 77, depozit_id: 5 })
    for (const r of a.p_randuri) expect(chei(r)).toEqual(sortat(RAND_ARMATURI))
    expect(a.p_randuri[0]).toMatchObject({ nr_crt: 1, tip_material_id: 11, serie: 'RB-0001', cantitate: 1, dn: 300, clasa: 'ANSI 300', actionare: 'reductor manual', decizie: 'primit' })
    expect(a.p_randuri[1]).toMatchObject({ nr_crt: 2, tip_material_id: 9, serie: null, cantitate: 200, dn: null, clasa: null, actionare: null })
  })
  it('fără perete / lungimi / unghiuri / pachet pe armături, chiar dacă rândul din editor le are completate', () => {
    const r = randPentruRpc(randNormalizat(robinet({ perete_mm: '7,1', lungime_doc: '12', lungime_masurata: '12', unghi_doc: '45', unghi_masurat: '45', pachet_nr: '3', net_kg: '5' }), S), S)
    for (const k of ['perete_mm', 'lungime_doc_mm', 'lungime_masurata_mm', 'unghi_doc', 'unghi_masurat', 'pachet_nr', 'dimensiuni_cm', 'net_kg', 'brut_kg']) expect([k, k in r]).toEqual([k, false])
  })
  it('editare aviz_armaturi: CAS pe versiune, antetul doar cu cheile comune', () => {
    const a = argumenteSalveaza({ ...docArm(numerotat([rand()])), id: 12, versiune: 4 })
    expect([a.p_doc_id, a.p_versiune]).toEqual([12, 4])
    expect(chei(a.p_antet)).toEqual(sortat(['furnizor', 'furnizor_cif', 'nr_document', 'data_document', 'observatii']))
  })
  it('aviz_teava / lista de curbe: payload-ul de azi, FĂRĂ cheile noi (tip / DN / clasă / acționare)', () => {
    const teava = { ...randGol('aviz_teava', 1), serie: '999TS00101', sarja: 'TS00011', lot: '901', lungime_doc: '6.04', greutate_kg: '678', perete_mm: '7,1', diametru_mm: '610', specificatie: 'Tevi' }
    const a = argumenteSalveaza({ sablon: 'aviz_teava', proiect_id: 77, depozit_id: 5, antet: { furnizor: 'F', nr_document: 'N', data_document: '2026-10-22', total_m: '6.04' }, randuri: [teava] })
    expect(a.p_randuri[0]).toEqual({ nr_crt: 1, serie: '999TS00101', sarja: 'TS00011', lot: '901', specificatie: 'Tevi', dimensiune: null, grad_otel: null, standard: null,
      izolatie: null, diametru_mm: 610, perete_mm: 7.1, greutate_kg: 678, decizie: 'primit', motiv: null, observatie: null, lungime_doc_mm: 6040, lungime_masurata_mm: null })
    expect(chei(a.p_antet)).toEqual(sortat(['proiect_id', 'depozit_id', 'sablon', 'furnizor', 'furnizor_cif', 'nr_document', 'data_document', 'observatii', 'cumparator',
      'transport_nr', 'nume_proiect', 'lot', 'loc_livrare', 'data_incarcare', 'data_descarcare', 'nr_camion', 'total_m', 'total_kg']))
    const curba = { ...randGol('lista_ambalare_curbe', 1), serie: '9001', sarja: '9990001', unghi_doc: '5', perete_mm: '8', diametru_mm: '610' }
    expect(chei(argumenteSalveaza({ sablon: 'lista_ambalare_curbe', proiect_id: 77, depozit_id: 5, antet: {}, randuri: [curba] }).p_randuri[0]))
      .toEqual(sortat(['nr_crt', 'serie', 'sarja', 'lot', 'specificatie', 'dimensiune', 'grad_otel', 'standard', 'izolatie', 'diametru_mm', 'perete_mm',
        'greutate_kg', 'decizie', 'motiv', 'observatie', 'cod', 'item', 'unghi_doc', 'unghi_masurat', 'cantitate', 'pachet_nr', 'dimensiuni_cm', 'net_kg', 'brut_kg']))
    // un rând de țeavă care ar avea (din greșeală) cheile noi în editor nu le trimite
    const cuNoi = randPentruRpc(randNormalizat({ ...teava, tip_material_id: '11', dn: '300', clasa: 'PN 100', actionare: 'x' }, 'aviz_teava'), 'aviz_teava')
    for (const k of ['tip_material_id', 'dn', 'clasa', 'actionare']) expect([k, k in cuNoi]).toEqual([k, false])
  })
})

describe("E3c — PV: rândurile și cantitatea, separat (R3 / R3'')", () => {
  const PV = { document_id: 12, eveniment_pv_id: 901, bucati_receptionate: 3, randuri_receptionate: 3, cantitate_receptionata: 202, avertismente: [], versiune: 7, idempotent: false }
  it('cele trei valori validate și întoarse; reapelul (idempotent) dă aceleași trei valori', () => {
    expect(normalizeazaPv(PV, 12, { sablon: S })).toMatchObject({ randuri_receptionate: 3, cantitate_receptionata: 202, bucati_receptionate: 3, idempotent: false })
    const re = normalizeazaPv({ ...PV, idempotent: true }, 12, { sablon: S })
    expect([re.randuri_receptionate, re.cantitate_receptionata, re.bucati_receptionate, re.idempotent]).toEqual([3, 202, 3, true])
    expect(normalizeazaPv([{ ...PV, cantitate_receptionata: '202.000' }], 12, { sablon: S }).cantitate_receptionata).toBe(202)   // numeric primit ca text
    expect(normalizeazaPv({ ...PV, cantitate_receptionata: 12.5 }, 12, { sablon: S }).cantitate_receptionata).toBe(12.5)
    expect(normalizeazaPv({ ...PV, bucati_receptionate: 0, randuri_receptionate: 0, cantitate_receptionata: 0,
      avertismente: [{ nr_crt: null, cod: 'pv_fara_bucati', mesaj: 'niciun rând primit conform' }] }, 12, { sablon: S }))
      .toMatchObject({ randuri_receptionate: 0, cantitate_receptionata: 0, avertismente: [{ cod: 'pv_fara_bucati' }] })
  })
  it('pe armături lipsa lui randuri_receptionate / cantitate_receptionata = eroare de contract (ca bucati_receptionate)', () => {
    const fara = (...k) => { const o = { ...PV }; for (const x of k) delete o[x]; return o }
    expect(() => normalizeazaPv(fara('randuri_receptionate'), 12, { sablon: S })).toThrow(/rândurilor recepționate/)
    expect(() => normalizeazaPv(fara('cantitate_receptionata'), 12, { sablon: S })).toThrow(/cantitatea recepționată/)
    expect(() => normalizeazaPv(fara('bucati_receptionate'), 12, { sablon: S })).toThrow(/bucăților recepționate/)
    expect(() => normalizeazaPv(fara('randuri_receptionate', 'cantitate_receptionata'), 12, { sablon: S })).toThrow(/rândurilor recepționate/)
  })
  it('valori invalide = eroare: rânduri ne-întregi / negative / text / boolean / null; cantitate negativă / text / boolean / gol / NaN; rânduri ≠ bucăți', () => {
    for (const x of [-1, 1.5, 'trei', true, null, '']) expect(() => normalizeazaPv({ ...PV, randuri_receptionate: x }, 12, { sablon: S })).toThrow(/PV-ul/)
    for (const x of [-0.5, 'mult', false, null, '', NaN]) expect(() => normalizeazaPv({ ...PV, cantitate_receptionata: x }, 12, { sablon: S })).toThrow(/PV-ul/)
    expect(() => normalizeazaPv({ ...PV, randuri_receptionate: 4 }, 12, { sablon: S })).toThrow(/diferă/)
    // Jakarinos r2 P2 (L18): tabloul / obiectul nu devin numere (Number([3]) = 3, Number([]) = 0); nici textul cu semn / exponent / spații
    for (const k of ['randuri_receptionate', 'cantitate_receptionata', 'bucati_receptionate'])
      for (const x of [[], [3], [0], {}, { n: 3 }, '-1', '1e2', ' 3', '3 ', '0x3', 'Infinity'])
        expect(() => normalizeazaPv({ ...PV, [k]: x }, 12, { sablon: S })).toThrow(/PV-ul/)
    expect(() => normalizeazaPv({ ...PV, randuri_receptionate: [3], bucati_receptionate: 3, cantitate_receptionata: [] }, 12, { sablon: S })).toThrow(/PV-ul/)
  })
  it('țeava / curbele: răspunsul complet se validează la fel; răspunsul de dinaintea lui 20270311a (doar bucăți) rămâne valid, cu cantitatea necunoscută', () => {
    expect(normalizeazaPv(PV, 12, { sablon: 'aviz_teava' })).toMatchObject({ randuri_receptionate: 3, cantitate_receptionata: 202 })
    const vechi = { document_id: 12, eveniment_pv_id: 901, bucati_receptionate: 14, avertismente: [], versiune: 7, idempotent: true }
    expect(normalizeazaPv(vechi, 12, { sablon: 'aviz_teava' })).toMatchObject({ bucati_receptionate: 14, randuri_receptionate: 14, cantitate_receptionata: null })
    expect(normalizeazaPv(vechi, 12)).toMatchObject({ bucati_receptionate: 14, randuri_receptionate: 14, cantitate_receptionata: null })
    expect(() => normalizeazaPv({ ...vechi, randuri_receptionate: 14 }, 12, { sablon: 'lista_ambalare_curbe' })).toThrow(/cantitatea recepționată/)
    expect(() => normalizeazaPv(vechi, 12, { sablon: S })).toThrow(/rândurilor recepționate/)
  })
  it('titlul după PV: pe armături rândurile ȘI cantitatea; pe țeavă / curbe textul de azi', () => {
    const r = normalizeazaPv(PV, 12, { sablon: S })
    expect(titluPv(S, 'PV 7', r)).toBe('PV PV 7 pus: 3 rânduri (cantitate 202) trecute în „recepționat”.')
    expect(titluPv(S, 'PV 7', { ...r, idempotent: true, cantitate_receptionata: 1000 })).toBe('PV PV 7 pus: 3 rânduri (cantitate 1000) trecute în „recepționat” (era deja pus).')
    expect(titluPv('aviz_teava', 'PV 14', { bucati_receptionate: 14, idempotent: false })).toBe('PV PV 14 pus: 14 bucăți trecute în „recepționat”.')
    expect(titluPv('lista_ambalare_curbe', 'PV 2', { bucati_receptionate: 11, idempotent: true })).toBe('PV PV 2 pus: 11 bucăți trecute în „recepționat” (era deja pus).')
  })
})

describe('E3c — afișarea cantității și totalul din lista documentelor', () => {
  it('cantitatea fără separator de mii (1000, nu „1.000”), zecimalele cu virgulă; lipsă → „—”', () => {
    expect([fmtCantitate(1000), fmtCantitate(12.5), fmtCantitate('7'), fmtCantitate(null), fmtCantitate(''), fmtCantitate('x')]).toEqual(['1000', '12,5', '7', '—', '—', '—'])
  })
  it('coloana de total a unui aviz de armături: rândurile + cantitatea (nu metri); fără statistică → „—”; rândurile fără cantitate se spun', () => {
    expect(totalListaArmaturi({ n: 5, cantitate: 605, cantitate_lipsa: 0 })).toBe('5 rânduri · cantitate 605')
    expect(totalListaArmaturi({ n: 2, cantitate: 10, cantitate_lipsa: 1 })).toBe('2 rânduri · cantitate 10 (+1 fără cantitate)')
    expect(totalListaArmaturi(undefined)).toBe('—')
  })
})

describe('E3c — fără lipire din Excel și fără citire AI pe armături (R9: refuz în cod)', () => {
  it('randuriDinLipire refuză explicit pe aviz_armaturi; pe țeavă merge ca azi', () => {
    expect(() => randuriDinLipire('Tip\tCantitate\nTeu\t5', S)).toThrow(MESAJ_FARA_EXCEL_ARMATURI)
    expect(() => randuriDinLipire('', S)).toThrow(MESAJ_FARA_EXCEL_ARMATURI)
    expect(randuriDinLipire('999TS00101\tTS00011\t901\t6,04\t678', 'aviz_teava').randuri).toHaveLength(1)
  })
  it('sablonOCR: doar țeava / curbele; armăturile și orice alt șablon = eroare', () => {
    expect([sablonOCR('aviz_teava'), sablonOCR('lista_ambalare_curbe')]).toEqual(['aviz_teava', 'lista_curbe'])
    expect(() => sablonOCR(S)).toThrow(MESAJ_FARA_AI_ARMATURI)
    expect(() => sablonOCR('altceva')).toThrow(/șablon necunoscut/)
  })
  it('campDinAntet: coloana „măsurat” nu se ghicește pe armături', () => {
    expect([campDinAntet('L măsurat', 'aviz_teava'), campDinAntet('Unghi măsurat', 'lista_ambalare_curbe'), campDinAntet('L măsurat', S)])
      .toEqual(['lungime_masurata', 'unghi_masurat', null])
  })
})

describe('E3c — rezumatul registrului: armăturile NU se numără ca țeavă', () => {
  it('țeava / curbele rămân în câmpurile lor; armăturile au rezumatul lor (rânduri + cantitate, pe decizii)', () => {
    const teava = { sablon: 'aviz_teava', randuri: [{ ...randGol('aviz_teava', 1), serie: '999TS00101', lungime_doc: '6.04', perete_mm: '7,1' }] }
    const arm = docArm(numerotat([robinet(), rand({ tip_material_id: '9', cantitate: '200', dn: '', clasa: '' }),
      rand({ cantitate: '7', decizie: 'primit_neconform', motiv: 'flanșă lovită' }), rand({ cantitate: '3', decizie: 'refuzat_la_receptie', motiv: 'altă clasă' })]))
    const r = rezumatRegistru([teava, arm])
    expect(r.disponibile).toEqual({ n: 1, teava: 1, curbe: 0, m_doc: 6.04, m_real: 6.04 })
    expect(r.carantina).toEqual({ n: 0, teava: 0, curbe: 0, m: 0 })
    expect(r.refuzate).toBe(0)
    expect(r.armaturi).toEqual({ disponibile: { n: 2, cantitate: 201 }, carantina: { n: 1, cantitate: 7 }, refuzate: 1, cantitate_lipsa: 0 })
  })
  it('un șablon necunoscut = eroare (nu mai e numărat ca țeavă)', () => {
    expect(() => rezumatRegistru([{ sablon: 'aviz_altceva', randuri: [] }])).toThrow(/șablon necunoscut/)
  })
})

// ── paritatea cu textul migrării 20270311a (L19: singura definiție e în SQL; aici doar oglinda, verificată) ──────────────
const corpFunctie = nume => {
  const defs = [...MIGRARE.matchAll(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION public\\.${nume}\\(`, 'g'))]
  expect([nume, defs.length]).toEqual([nume, 1])
  const start = MIGRARE.indexOf('AS $f$', defs[0].index), sfarsit = MIGRARE.indexOf('$f$;', start + 6)
  expect(start).toBeGreaterThan(-1)
  expect(sfarsit).toBeGreaterThan(start)
  return MIGRARE.slice(start + 6, sfarsit).replace(/--[^\n]*/g, '')
}
const listaSql = s => [...s.matchAll(/'([^']*)'/g)].map(m => m[1])

describe('E3c — paritatea cu migrarea 20270311a', () => {
  it('fn_izo_tip_armatura: tipurile permise și cele cu serie obligatorie = TIPURI_ARMATURI / TIPURI_CU_SERIE (aceleași chei, aceeași ordine); doar active', () => {
    const corp = corpFunctie('fn_izo_tip_armatura')
    expect([...corp.matchAll(/t\.cheie\s+IN\s*\(/g)]).toHaveLength(2)
    const serie = /'serie_obligatorie',\s*t\.cheie\s+IN\s*\(([^)]*)\)/.exec(corp)
    const permise = /\bAND\s+t\.cheie\s+IN\s*\(([^)]*)\)/.exec(corp)
    expect(Boolean(serie && permise)).toBe(true)
    expect(listaSql(permise[1])).toEqual(TIPURI_ARMATURI)
    expect(listaSql(serie[1])).toEqual(TIPURI_CU_SERIE)
    expect(corp).toMatch(/\bt\.activ\s+IS\s+TRUE\b/)
  })
  it('limitele coloanelor (CHECK) = DN_MIN / DN_MAX / CLASA_MAX / ACTIONARE_MAX; șabloanele din CHECK = SABLOANE', () => {
    const dn = /CONSTRAINT izo_doc_rand_dn_check CHECK \(dn IS NULL OR dn BETWEEN (\d+) AND (\d+)\)/.exec(MIGRARE)
    expect(dn && [Number(dn[1]), Number(dn[2])]).toEqual([DN_MIN, DN_MAX])
    expect(Number(/char_length\(clasa\) <= (\d+)/.exec(MIGRARE)?.[1])).toBe(CLASA_MAX)
    expect(Number(/char_length\(actionare\) <= (\d+)/.exec(MIGRARE)?.[1])).toBe(ACTIONARE_MAX)
    const sab = /ADD CONSTRAINT izo_documente_intrare_sablon_check\s+CHECK \(sablon = ANY \(ARRAY\[([^\]]*)\]\)\)/.exec(MIGRARE)
    expect(sortat(listaSql(sab[1]))).toEqual(sortat(Object.keys(SABLOANE)))
  })
  it('cheile trimise ⊆ lista ÎNCHISĂ c_rand din fn_izo_doc_salveaza; antetul ⊆ c_antet + c_creare', () => {
    const corp = corpFunctie('fn_izo_doc_salveaza')
    const lista = nume => listaSql(new RegExp(`${nume} constant text\\[\\] := ARRAY\\[([^\\]]*)\\]`).exec(corp)[1])
    const cRand = lista('c_rand'), cAntet = [...lista('c_antet'), ...lista('c_creare')]
    for (const s of Object.keys(SABLOANE)) for (const k of cheiRand(s)) expect([s, k, cRand.includes(k)]).toEqual([s, k, true])
    for (const k of [...CHEI_ANTET.creare, ...CHEI_ANTET.comune, ...Object.keys(SABLOANE).flatMap(s => CHEI_ANTET[s])]) expect([k, cAntet.includes(k)]).toEqual([k, true])
  })
  it('garda rândului: armăturile nu trimit câmpurile refuzate (perete / lungimi / unghiuri); șabloanele vechi nu trimit tip / DN / clasă / acționare', () => {
    const corp = corpFunctie('fn_izo_doc_rand_garda_sablon')
    const i = corp.indexOf("ELSIF v_sablon = 'aviz_armaturi'")
    expect(i).toBeGreaterThan(0)
    const refuzate = parte => [...parte.matchAll(/num_nonnulls\(([^)]*)\)/g)].flatMap(m => [...m[1].matchAll(/NEW\.(\w+)/g)].map(x => x[1]))
    const peVechi = refuzate(corp.slice(0, i)), peArmaturi = refuzate(corp.slice(i))
    expect(sortat(peVechi)).toEqual(['actionare', 'clasa', 'dn', 'tip_material_id'])
    expect(sortat(peArmaturi)).toEqual(['lungime_doc_mm', 'lungime_masurata_mm', 'perete_mm', 'unghi_doc', 'unghi_masurat'])
    for (const k of peArmaturi) expect(cheiRand(S)).not.toContain(k)
    for (const s of ['aviz_teava', 'lista_ambalare_curbe']) for (const k of peVechi) expect(cheiRand(s)).not.toContain(k)
  })
})

describe('E3c — ecranul (sursa IzoDocumenteIntrare.jsx): tipurile, R9, modul telefon, PV', () => {
  const bucata = (de, pana) => { const i = JSX.indexOf(de), j = JSX.indexOf(pana, i + 1); expect(i).toBeGreaterThan(-1); expect(j).toBeGreaterThan(i); return JSX.slice(i, j) }
  it('tipurile se citesc din magazie_tipuri_material cu filtrele pe SERVER (doar active, doar cheile permise), paginat pe cheie; eroarea rămâne eroare și se vede', () => {
    // r2 (Jakarinos r1 P2 / L23): filtrul pe chei pe server + citirea paginată existentă (citestePaginat: keyset până la pagina goală, eroarea aruncată)
    expect(JSX).toMatch(/citestePaginat\(\(\) => supabase\.from\('magazie_tipuri_material'\)\.select\('id, nume, cheie, um_implicit, activ'\)\s*\.eq\('activ', true\)\.in\('cheie', TIPURI_ARMATURI\), 'id'\)/)
    const inc = bucata('const incarcaTipuri', 'useEffect(() => { incarcaTipuri()')
    expect(inc).toMatch(/tipuriArmaturi\(data\)/)
    // L24: la demontare generația avansează (o cerere în zbor nu mai aplică nimic)
    expect(JSX).toMatch(/useEffect\(\(\) => \{ incarcaTipuri\(\); return \(\) => \{ cerereTipuri\.current\+\+ \} \}, \[incarcaTipuri\]\)/)
    expect(inc).toMatch(/catch \(e\) \{[^}]*setTipuri\(\{ lista:null, eroare:eroareBruta\(e\)/)
    expect(JSX).toMatch(/validareDocument\(ed, \{ tipuri:tipuri\.lista \}\)/)
    expect(JSX).toMatch(/Tipurile de material nu s-au putut încărca/)
  })
  it('R9: panoul AI și butonul de lipire sunt ascunse pe armături; fiecare funcție AI / lipire refuză explicit înainte de orice apel', () => {
    expect(JSX).toMatch(/const panouAI = edScrie && !ed\.conflict && !armatura &&/)
    expect(JSX).toMatch(/\{!armatura && <button style=\{S\.btnS\} onClick=\{deschideLipire\}/)
    expect(JSX).toMatch(/\{lipire && !armatura && \(/)
    for (const [fn, ce] of [['const pregatesteAI', 'ai'], ['const refaceImagine', 'ai'], ['const citesteAI', 'ai'], ['const aplicaAI', 'ai'],
      ['const ataseazaCitit', 'ai'], ['const aplicaLipire', 'excel'], ['const deschideLipire', 'excel']]) {
      const i = JSX.indexOf(fn)
      expect([fn, i > -1]).toEqual([fn, true])
      const inceput = JSX.slice(i, JSX.indexOf('\n', JSX.indexOf('\n', i) + 1))   // antetul funcției + prima instrucțiune
      expect([fn, inceput.includes(`refuzaArmaturi('${ce}')`)]).toEqual([fn, true])
    }
    expect(JSX).toMatch(/const sablon = sablonOCR\(ed\.sablon\)/)
    expect(JSX).not.toMatch(/esteCurba\(ed\.sablon\) \? 'lista_curbe' : 'aviz_teava'/)
  })
  it('modul telefon nu e folosit pe armături (fluxul lui e citirea AI); lista arată rândurile + cantitatea pe armături', () => {
    expect(JSX).toMatch(/if \(mobil && edScrie && !armatura\) return <IzoAvizMobil/)
    expect(JSX).toMatch(/\{edScrie && !armatura && <button[^\n]*Mod telefon<\/button>\}/)
    expect(JSX).toMatch(/esteArmatura\(d\.sablon\) \? totalListaArmaturi\(k\)/)
    expect(JSX).toMatch(/select\('id, document_id, decizie, cantitate'\)/)
  })
  it('PV: răspunsul validat pe șablon și titlul cu rândurile + cantitatea', () => {
    const pv = bucata('const punePv', 'const anuleazaCiorna')
    expect(pv).toMatch(/normalizeazaPv\(data, id, \{ sablon \}\)/)
    expect(pv).toMatch(/titluPv\(sablon, nrPv, r\)/)
  })
})
