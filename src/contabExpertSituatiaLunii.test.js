// F2 WinMentor — „Situația lunii” + controalele de integritate (src/contabExpertLogica.js; docs/FINANCIAR/WINMENTOR_IMPORT.md §3, §4, §5).
// Fixturi SINTETICE (fără date reale). Așteptările sunt scrise de mână din spec (§3 / §4) și din condițiile SQL ale activării (1a, contab_expert_activeaza pas 8),
// nu derivate din codul testat (L25).
import { describe, it, test, expect } from 'vitest'
import { pozitieImport, relatieVariante, situatiaLunii, controaleIntegritate, controlSumaPeAxa, zecimalScalat, controaleAmanateF4, cereriActivare, categorii, POZITII, STARI_TERMINALE } from './contabExpertLogica.js'

const SHA_A = 'a'.repeat(64), SHA_B = 'b'.repeat(64), SHA_C = 'c'.repeat(64)
const imp = (id, x) => ({ id, luna: '2026-10-01', stare: 'propus', varianta: 'intermediar', perioada_de: '2026-10-01', perioada_pana: '2026-10-20', sha256_fisier: SHA_B, precedent_id: null, ...x })
const ACTIV_INT = imp(10, { stare: 'activ', varianta: 'intermediar', perioada_pana: '2026-10-20', sha256_fisier: SHA_A })
const ACTIV_FIN = imp(11, { stare: 'activ', varianta: 'final', perioada_pana: '2026-10-31', sha256_fisier: SHA_A })
const ACTIV_LEG = imp(12, { stare: 'activ', varianta: 'legacy', perioada_pana: '2026-10-31', sha256_fisier: null, sursa: 'legacy' })

describe('eticheta de poziție (o singură funcție, §3)', () => {
  it('fiecare etichetă, cu cererile de la activare ca în SQL', () => {
    expect(pozitieImport(imp(20, {}), null)).toMatchObject({ cod: 'PRIMA', regresie: false, motivRevizie: false, ierarhie: false })
    expect(pozitieImport(ACTIV_INT, ACTIV_INT)).toMatchObject({ cod: 'ACTIV' })
    expect(pozitieImport(imp(20, { perioada_pana: '2026-10-25' }), ACTIV_INT)).toMatchObject({ cod: 'EXTINDERE', regresie: false })
    expect(pozitieImport(imp(20, { perioada_pana: '2026-10-20' }), ACTIV_INT)).toMatchObject({ cod: 'ACEEASI_PERIOADA', regresie: false })   // SQL: doar „mai mică” cere confirmare
    const reg = pozitieImport(imp(20, { perioada_pana: '2026-10-15' }), ACTIV_INT)
    expect(reg).toMatchObject({ cod: 'REGRESIE', regresie: true }); expect(reg.text).toMatch(/confirmarea regresiei/)
    expect(pozitieImport(imp(20, { varianta: 'final', perioada_pana: '2026-10-31' }), ACTIV_INT)).toMatchObject({ cod: 'FINALIZARE', motivRevizie: false, ierarhie: false })
    const rev = pozitieImport(imp(20, { varianta: 'final', perioada_pana: '2026-10-31' }), ACTIV_FIN)
    expect(rev).toMatchObject({ cod: 'REVIZIE', motivRevizie: true, amprentaNecomparabila: false }); expect(rev.text).toMatch(/motivul reviziei/)
    const ier = pozitieImport(imp(20, { varianta: 'intermediar' }), ACTIV_FIN)
    expect(ier).toMatchObject({ cod: 'IERARHIE', ierarhie: true }); expect(ier.text).toMatch(/refuză/)
  })
  it('DUPLICAT = același sha ca activul; reluarea din „Revizie din fișierul activ” (precedent = activul) = REVIZIE DIN FIȘIER', () => {
    const dup = pozitieImport(imp(20, { sha256_fisier: SHA_A }), ACTIV_INT)
    expect(dup.cod).toBe('DUPLICAT'); expect(dup.text).toMatch(/#10/)
    expect(pozitieImport(imp(20, { varianta: 'final', perioada_pana: '2026-10-31', sha256_fisier: SHA_A }), ACTIV_INT).cod).toBe('DUPLICAT')   // același fișier și ca altă variantă
    const rel = pozitieImport(imp(21, { varianta: 'final', perioada_pana: '2026-10-31', sha256_fisier: SHA_A, precedent_id: 11, stare: 'procesare' }), ACTIV_FIN)
    expect(rel).toMatchObject({ cod: 'RELUARE', motivRevizie: true }); expect(rel.text).toMatch(/motivul reviziei/)
    expect(pozitieImport(imp(22, { sha256_fisier: SHA_A, precedent_id: 99 }), ACTIV_INT).cod).toBe('DUPLICAT')                                  // precedentul nu e activul
  })
  it('amprentă lipsă sau nevalidă: duplicatul NU se presupune exclus (L18); două amprente „egale” dar nevalide nu fac DUPLICAT', () => {
    const p = pozitieImport(imp(20, { varianta: 'final', perioada_pana: '2026-10-31' }), ACTIV_LEG)
    expect(p).toMatchObject({ cod: 'REVIZIE', motivRevizie: true, amprentaNecomparabila: true }); expect(p.text).toMatch(/duplicatul nu se poate verifica/)
    expect(pozitieImport(imp(20, { sha256_fisier: 'abc' }), { ...ACTIV_INT, sha256_fisier: 'abc' })).toMatchObject({ cod: 'ACEEASI_PERIOADA', amprentaNecomparabila: true })
    expect(pozitieImport(imp(20, { sha256_fisier: null }), ACTIV_INT).amprentaNecomparabila).toBe(true)
    expect(pozitieImport(imp(20, { varianta: 'intermediar', sha256_fisier: SHA_C }), ACTIV_LEG).cod).toBe('IERARHIE')                           // legacy = final pentru activare
  })
  it('căile negative: stări terminale = fără etichetă; stare / variantă / perioadă necunoscută = „nu se poate stabili”, fără cereri', () => {
    for (const st of STARI_TERMINALE) expect(pozitieImport(imp(20, { stare: st }), ACTIV_INT)).toBeNull()
    expect(pozitieImport(null, ACTIV_INT)).toMatchObject({ cod: 'NECUNOSCUT' })
    expect(pozitieImport(imp(20, { stare: 'ciudat' }), ACTIV_INT)).toMatchObject({ cod: 'NECUNOSCUT', text: 'stare necunoscută (ciudat)' })
    expect(pozitieImport(imp(20, { varianta: null }), ACTIV_INT)).toMatchObject({ cod: 'NECUNOSCUT', regresie: false, motivRevizie: false, ierarhie: false })
    expect(pozitieImport(imp(20, { perioada_pana: null }), ACTIV_INT)).toMatchObject({ cod: 'NECUNOSCUT', regresie: false })
    expect(pozitieImport(imp(20, { perioada_pana: '' }), ACTIV_INT).regresie).toBe(false)                                                    // '' < '2026-…' NU e regresie
    expect(pozitieImport(imp(20, {}), { ...ACTIV_INT, varianta: 'altceva' })).toMatchObject({ cod: 'NECUNOSCUT' })
    expect(pozitieImport(ACTIV_INT, ACTIV_FIN)).toMatchObject({ cod: 'NECUNOSCUT' })                                                         // „activ” care nu e activul lunii
    expect(pozitieImport(imp(20, {}), ACTIV_INT, { activNeunic: true })).toMatchObject({ cod: 'NECUNOSCUT' })
    for (const p of [pozitieImport(imp(20, {}), null), pozitieImport(imp(20, { stare: 'ciudat' }), null)]) expect(POZITII[p.cod]).toBeDefined()
  })
  it('paritate cu SQL-ul activării (L19): tabel de cazuri scris din condițiile 1a, aplicat și pe cereriActivare', () => {
    // [varianta candidat, perioada candidat, varianta activ, perioada activ] → [ierarhie, motivRevizie, regresie] (1a: IERARHIE / MOTIV_REVIZIE_LIPSA / REGRESIE_NECONFIRMATA)
    const T = [
      [['intermediar', '2026-10-10', 'final', '2026-10-31'], [true, false, false]], [['intermediar', '2026-10-10', 'legacy', '2026-10-31'], [true, false, false]],
      [['final', '2026-10-31', 'final', '2026-10-31'], [false, true, false]], [['final', '2026-10-31', 'legacy', '2026-10-31'], [false, true, false]],
      [['final', '2026-10-31', 'intermediar', '2026-10-20'], [false, false, false]], [['intermediar', '2026-10-15', 'intermediar', '2026-10-20'], [false, false, true]],
      [['intermediar', '2026-10-20', 'intermediar', '2026-10-20'], [false, false, false]], [['intermediar', '2026-10-25', 'intermediar', '2026-10-20'], [false, false, false]],
    ]
    for (const [[cv, cp, av, ap], [ie, mr, rg]] of T) {
      expect(relatieVariante({ varianta: cv, perioada_pana: cp }, { varianta: av, perioada_pana: ap })).toMatchObject({ ierarhie: ie, motivRevizie: mr, regresie: rg })
      expect(cereriActivare({ varianta: cv, perioada_pana: cp, diff: { activ_varianta: av, activ_perioada_pana: ap } })).toEqual({ regresie: rg, motivRevizie: mr, ierarhie: ie })
    }
    expect(cereriActivare({ varianta: 'intermediar', perioada_pana: '2026-10-01', diff: null })).toEqual({ regresie: false, motivRevizie: false, ierarhie: false })
  })
})

describe('situația lunii', () => {
  it('grupare pe lună (desc), variante cu stări, activul, pozițiile', () => {
    const L = [ACTIV_INT, imp(20, { perioada_pana: '2026-10-25' }), imp(21, { varianta: 'final', perioada_pana: '2026-10-31', stare: 'procesare', sha256_fisier: SHA_C }),
      imp(8, { stare: 'inlocuit', perioada_pana: '2026-10-10' }), imp(30, { luna: '2026-11-01', varianta: 'intermediar', perioada_pana: '2026-11-15', perioada_de: '2026-11-01' })]
    const s = situatiaLunii(L)
    expect(s.map(x => x.luna)).toEqual(['2026-11-01', '2026-10-01'])
    const oct = s[1]
    expect(oct.activ.id).toBe(10); expect(oct.nrActive).toBe(1); expect(oct.alerta).toBeNull()
    expect(oct.variante).toEqual({ intermediar: { nr: 3, stari: { activ: 1, propus: 1, inlocuit: 1 } }, final: { nr: 1, stari: { procesare: 1 } } })
    expect(oct.randuri.map(r => [r.id, r.pozitie?.cod ?? null])).toEqual([[21, 'FINALIZARE'], [20, 'EXTINDERE'], [10, 'ACTIV'], [8, null]])
    expect(s[0]).toMatchObject({ activ: null, nrActive: 0 }); expect(s[0].randuri[0].pozitie.cod).toBe('PRIMA')
  })
  it('lipsa datelor nu dispare tacit: lună nevalidă → „necunoscuta” (la final); variantă lipsă → „—”; două active → alertă, poziții nestabilite', () => {
    const s = situatiaLunii([imp(1, { luna: null }), imp(2, { varianta: null }), { ...ACTIV_INT, id: 3 }, { ...ACTIV_INT, id: 4 }])
    expect(s.map(x => x.luna)).toEqual(['2026-10-01', 'necunoscuta'])
    expect(s[0].variante['—']).toEqual({ nr: 1, stari: { propus: 1 } })
    expect(s[0].activ).toBeNull(); expect(s[0].nrActive).toBe(2); expect(s[0].alerta).toMatch(/2 importuri active/)
    expect(s[0].randuri.every(r => r.pozitie.cod === 'NECUNOSCUT')).toBe(true)
    expect(situatiaLunii([])).toEqual([]); expect(situatiaLunii(null)).toEqual([])
  })
})

// rezumat sigilat sintetic: 3 categorii (2 proiecte + exclus), 5 linii; manifestul cu total general tipărit
const REZ = { ok: true, sigilat: true, nr_linii: 5, total_venit: '100.0000', total_cheltuiala: '1500.2500',
  totaluri: [{ categorie: 'exclus', venit: '100.0000', cheltuiala: '200.0000', nr: 2 }, { categorie: 'proiect:1', venit: '0.0000', cheltuiala: '1000.5000', nr: 2 }, { categorie: 'proiect:7', venit: '0.0000', cheltuiala: '299.7500', nr: 1 }] }
const MAN = { nr_linii: 5, suma_venit: '100', suma_chelt: '1500.25', total_general: { venit: '100.00', chelt: '1500.2500' } }
const st = (lista, cod) => lista.find(c => c.cod === cod).stare

describe('controalele de integritate (§4): bate / nu bate / indisponibil', () => {
  it('import coerent: toate „bate”, contul „indisponibil” (rezumatul nu are axa pe cont)', () => {
    const c = controaleIntegritate(REZ, MAN)
    expect(Object.fromEntries(c.map(x => [x.cod, x.stare]))).toEqual({ linii_categorii: 'bate', linii_manifest: 'bate', cat_chelt: 'bate', cat_venit: 'bate', proiecte: 'bate', manifest_sume: 'bate', extern: 'bate', cont: 'indisponibil' })
    expect(c.find(x => x.cod === 'proiecte').detaliu).toMatch(/^2 proiecte: cheltuieli 1300\.2500 \+ restul 200\.0000 = total 1500\.2500/)
  })
  it('fiecare control „nu bate” pe propria abatere', () => {
    expect(st(controaleIntegritate({ ...REZ, nr_linii: 6 }, { ...MAN, nr_linii: 6 }), 'linii_categorii')).toBe('nu_bate')
    expect(st(controaleIntegritate(REZ, { ...MAN, nr_linii: 4 }), 'linii_manifest')).toBe('nu_bate')
    // Jak F2 P2 (L12): două zerouri nu sunt „bate” (un import sigilat real are ≥ 1 linie; aici cazul degenerat e „indisponibil”)
    expect(st(controaleIntegritate({ ...REZ, nr_linii: 0, totaluri: [] }, { ...MAN, nr_linii: 0 }), 'linii_manifest')).toBe('indisponibil')
    const ch = controaleIntegritate({ ...REZ, total_cheltuiala: '1500.2600' }, MAN)
    expect(st(ch, 'cat_chelt')).toBe('nu_bate'); expect(ch.find(x => x.cod === 'cat_chelt').detaliu).toMatch(/diferență -0\.0100/)
    expect(st(controaleIntegritate({ ...REZ, total_venit: '100.0001' }, MAN), 'cat_venit')).toBe('nu_bate')
    expect(st(controaleIntegritate({ ...REZ, totaluri: [...REZ.totaluri.slice(0, 2), { ...REZ.totaluri[2], categorie: 'proiect:x' }] }, MAN), 'proiecte')).toBe('nu_bate')
    expect(st(controaleIntegritate({ ...REZ, totaluri: [...REZ.totaluri.slice(0, 2), { ...REZ.totaluri[2], categorie: 'proiect:1' }] }, MAN), 'proiecte')).toBe('nu_bate')   // categorie repetată
    expect(st(controaleIntegritate(REZ, { ...MAN, suma_chelt: '1500.24' }), 'manifest_sume')).toBe('nu_bate')
    expect(st(controaleIntegritate(REZ, { ...MAN, total_general: { venit: '100', chelt: '1499.25' } }), 'extern')).toBe('nu_bate')
    expect(st(controaleIntegritate({ ...REZ, totaluri: [] }, MAN), 'cat_chelt')).toBe('nu_bate')            // axa goală, total nenul
    expect(st(controaleIntegritate({ ...REZ, totaluri: [] }, MAN), 'linii_categorii')).toBe('nu_bate')
  })
  it('lipsa datelor = „indisponibil”, niciodată „bate” (L12 / L18)', () => {
    for (const r of [null, { ok: false, cod: 'DREPT_LIPSA' }, { ok: true, legacy: true, sigilat: false }, { ...REZ, sigilat: undefined }]) {
      expect(controaleIntegritate(r, MAN).every(c => c.stare === 'indisponibil')).toBe(true)
    }
    const faraMan = controaleIntegritate(REZ, null)
    expect([st(faraMan, 'linii_manifest'), st(faraMan, 'manifest_sume'), st(faraMan, 'extern')]).toEqual(['indisponibil', 'indisponibil', 'indisponibil'])
    expect(st(controaleIntegritate(REZ, { ...MAN, total_general: null }), 'extern')).toBe('indisponibil')
    expect(controaleIntegritate(REZ, { ...MAN, total_general: null }).find(c => c.cod === 'extern').detaliu).toMatch(/control extern lipsă/)
    expect(st(controaleIntegritate(REZ, { nr_linii: 5 }), 'extern')).toBe('indisponibil')                    // manifest fără câmpul total_general
    // câte un câmp lipsă / nevalid → controlul care depinde de el NU iese „bate”
    const cazuri = [
      [{ ...REZ, nr_linii: undefined }, MAN, ['linii_categorii', 'linii_manifest']], [{ ...REZ, totaluri: undefined }, MAN, ['linii_categorii', 'cat_chelt', 'cat_venit', 'proiecte']],
      [{ ...REZ, total_cheltuiala: null }, MAN, ['cat_chelt', 'proiecte', 'manifest_sume', 'extern']], [{ ...REZ, total_venit: 100 }, MAN, ['cat_venit', 'proiecte', 'manifest_sume', 'extern']],
      [{ ...REZ, totaluri: [{ ...REZ.totaluri[0], cheltuiala: 200 }, ...REZ.totaluri.slice(1)] }, MAN, ['cat_chelt', 'proiecte']],             // număr JS, nu text exact
      [{ ...REZ, totaluri: [{ ...REZ.totaluri[0], venit: '1,5' }, ...REZ.totaluri.slice(1)] }, MAN, ['cat_venit', 'proiecte']],
      [{ ...REZ, totaluri: [{ ...REZ.totaluri[0], nr: null }, ...REZ.totaluri.slice(1)] }, MAN, ['linii_categorii']],
      [{ ...REZ, totaluri: [{ ...REZ.totaluri[0], categorie: null }, ...REZ.totaluri.slice(1)] }, MAN, ['proiecte']],
      [REZ, { ...MAN, nr_linii: '5' }, ['linii_manifest']], [REZ, { ...MAN, suma_venit: undefined }, ['manifest_sume']], [REZ, { ...MAN, total_general: { venit: '100' } }, ['extern']],
      [REZ, [], ['linii_manifest', 'manifest_sume', 'extern']],
    ]
    for (const [r, m, coduri] of cazuri) { const c = controaleIntegritate(r, m); for (const k of coduri) expect([k, st(c, k)]).toEqual([k, 'indisponibil']) }
    expect(controlSumaPeAxa([], 'cheltuiala', '0.0000').stare).toBe('indisponibil')                        // nimic de verificat ≠ „bate”
  })
  it('zecimal exact: text cu ≤ 4 zecimale; restul = null (fără 0 implicit)', () => {
    expect(zecimalScalat('1.5')).toBe(15000n); expect(zecimalScalat('-0.0001')).toBe(-1n); expect(zecimalScalat('12')).toBe(120000n)
    for (const v of [1.5, '1,5', '1.12345', '', ' 1', null, undefined, '1e3']) expect(zecimalScalat(v)).toBeNull()
  })
  it('identitatea din caseta de control folosește ACELAȘI control (L19): bate → true, nu bate → false, indisponibil → null', () => {
    expect(categorii(REZ).identitateExacta).toBe(true)
    expect(categorii({ ...REZ, total_cheltuiala: '1500.2600' }).identitateExacta).toBe(false)
    expect(categorii({ ...REZ, total_cheltuiala: undefined }).identitateExacta).toBeNull()
    const rau = categorii({ ...REZ, totaluri: [{ ...REZ.totaluri[0], cheltuiala: 'x' }, ...REZ.totaluri.slice(1)] })   // înainte: excepție BigInt (ecranul cădea)
    expect(rau.identitateExacta).toBeNull(); expect(rau.totalChelt).toBeNull(); expect(rau.totalVenit).toBe('100.0000'); expect(rau.rotunjireAfisare).toBe(0)
  })
})

describe('controalele amânate (F4) — depind de decizii neluate', () => {
  it('până la decizii nu se afișează nimic', () => { expect(controaleAmanateF4()).toEqual([]) })
  test.skip('D-A: Σ pe departamente (+ „nealocat” cu nr. linii și sume pe sens) = total — nomenclatorul de departamente lipsește (WINMENTOR_IMPORT.md §2, §7)', () => {})
  test.skip('D-B: pragul / tratamentul „nealocat” pe final (avertisment sau blocant derogabil) — decizia lipsește', () => {})
  test.skip('D-C / D-D: balanța de verificare vs analiză (ce rapoarte; informativ sau blocant) — deciziile lipsesc', () => {})
})
