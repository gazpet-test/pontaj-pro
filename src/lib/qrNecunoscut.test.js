// Regula „rezultat necunoscut” la sursele QR fără cheie de cerere (src/lib/qrNecunoscut.js, review #1550 r1 P1). Valorile așteptate sunt scrise
// de mână din regula de business (L25): refuz sigur = 4xx cu mesajul funcției; orice altceva necert = necunoscut; marcajul pe utilaj ține 48 h.
import { describe, it, expect } from 'vitest'
import { felRaspunsFaraCheie, citesteNecunoscut, scrieNecunoscut, stergeNecunoscut, cheiaNecunoscut, oraTrimiterii, ORE_PASTRARE,
  cuCheieStatie, amprentaStatie, decizieTrimitere, ridicaMarcajCheie, eCerereAlta,
  valoriCaServerul, actualizeazaMarcajCheie, noteazaConfirmata, urmaConfirmata, subLacat, PREFIX_CONFIRMAT, ORE_URMA_CONFIRMARE } from './qrNecunoscut.js'

function storageFals() {
  const m = new Map()
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, removeItem: k => { m.delete(k) }, _m: m }
}
const T0 = Date.parse('2026-12-29T10:00:00Z')

describe('felRaspunsFaraCheie', () => {
  const cazuri = [
    ['200 cu id', { status: 200, corp: { success: true, alimentare_id: 7 } }, 'ok'],
    ['200 fără id', { status: 200, corp: { success: true } }, 'necunoscut'],
    ['200 cu id 0', { status: 200, corp: { success: true, alimentare_id: 0 } }, 'necunoscut'],
    ['200 fără corp', { status: 200, corp: null }, 'necunoscut'],
    ['400 cu mesaj', { status: 400, corp: { error: 'Cantitate invalidă' } }, 'refuz'],
    ['409 tronson', { status: 409, corp: { error: 'Tronsonul nu mai e al șantierului', cod: 'TRONSON_INVALID' } }, 'refuz'],
    ['429 cu mesaj', { status: 429, corp: { error: 'Prea multe submituri' } }, 'refuz'],
    ['400 fără mesaj', { status: 400, corp: { ok: false } }, 'necunoscut'],
    ['400 cu mesaj gol', { status: 400, corp: { error: '  ' } }, 'necunoscut'],
    ['403 fără JSON (proxy)', { status: 403, corp: null }, 'necunoscut'],
    ['500 cu mesaj', { status: 500, corp: { error: 'Eroare salvare' } }, 'necunoscut'],
    ['502 fără JSON', { status: 502, corp: null }, 'necunoscut'],
    ['rețea', { status: undefined, corp: null, eroareRetea: true }, 'necunoscut'],
    ['301', { status: 301, corp: { error: 'x' } }, 'necunoscut'],
  ]
  for (const [nume, r, fel] of cazuri) it(`${nume} → ${fel}`, () => expect(felRaspunsFaraCheie(r)).toBe(fel))
})

describe('marcajul pe utilaj', () => {
  it('scris → citit (pe cheia utilajului), alt utilaj nu-l vede; șters → nimic', () => {
    const s = storageFals()
    expect(scrieNecunoscut(s, 101, { sursa: 'rompetrol', litri: 40, la: T0 })).toBe('scris')
    expect([...s._m.keys()]).toEqual([cheiaNecunoscut(101)])
    // marcajul vechi (fără cheie): câmpurile cheii goale → tratat ca până acum (blocat)
    expect(citesteNecunoscut(s, 101, T0 + 60000)).toEqual({ la: T0, sursa: 'rompetrol', litri: 40, cheie: null, amprenta: null, nesigur: false, token: null, cerereAlta: false, peBon: false, bonCod: null })
    expect(citesteNecunoscut(s, 102, T0)).toBeNull()
    expect(stergeNecunoscut(s, 101)).toBe(true)
    expect(citesteNecunoscut(s, 101, T0)).toBeNull()
  })
  it(`ține ${ORE_PASTRARE} h; mai vechi sau stricat = aruncat`, () => {
    const s = storageFals()
    scrieNecunoscut(s, 101, { la: T0, litri: 40 })
    expect(citesteNecunoscut(s, 101, T0 + 47 * 3600000)).not.toBeNull()
    expect(citesteNecunoscut(s, 101, T0 + 49 * 3600000)).toBeNull()
    expect(s._m.size).toBe(0)
    s.setItem(cheiaNecunoscut(101), '{stricat')
    expect(citesteNecunoscut(s, 101, T0)).toBeNull()
    expect(s._m.size).toBe(0)
  })
  it('telefon fără storage / plin = „fara” (pagina spune că nu-l poate păstra), fără excepții', () => {
    expect(scrieNecunoscut(null, 101, { la: T0 })).toBe('fara')
    expect(scrieNecunoscut({ setItem: () => { throw new Error('QuotaExceededError') } }, 101, { la: T0 })).toBe('fara')
    expect(citesteNecunoscut({ getItem: () => { throw new Error('SecurityError') } }, 101, T0)).toBeNull()
  })
  it('ora trimiterii în ora României; cu ziua dacă nu e azi', () => {
    expect(oraTrimiterii(Date.parse('2026-12-29T10:05:00Z'), Date.parse('2026-12-29T12:00:00Z'))).toBe('12:05')
    expect(oraTrimiterii(Date.parse('2026-12-28T10:05:00Z'), Date.parse('2026-12-29T12:00:00Z'))).toBe('28.12 12:05')
  })
})

// 29.12.2026: cheia cererii la Rompetrol / Alte stații — valorile scrise de mână (L25)
const K = '9b1d4c2e-6a7f-4b3c-8d2e-0f1a2b3c4d5e'
const BAZA = { activeId: 101, sursa: 'rompetrol', siteId: 4, litri: 40, ore: 1100, km: null, tronsonId: null, tronsonNuStiu: false, bonMode: 'individual', bonId: null, bonCod: null }
describe('cheia cererii la stații', () => {
  it('se aplică exact la Rompetrol / Alte stații, „individual” și „leagă de bon” (nu la bon comun nou, nu la rezervor)', () => {
    expect([cuCheieStatie('rompetrol', 'individual'), cuCheieStatie('benzinarie', 'leaga_bon'), cuCheieStatie('rompetrol', 'creeaza_bon'),
      cuCheieStatie('oscar', 'individual'), cuCheieStatie(null, 'individual')]).toEqual([true, true, false, false, false])
  })
  it('amprenta: fiecare câmp comparat de server o schimbă; fără PIN', () => {
    const a = amprentaStatie(BAZA)
    expect(a).toBe('["v2",101,"rompetrol",4,4000,1100,null,null,false,"individual",null]')
    for (const [c, v] of [['activeId', 102], ['sursa', 'benzinarie'], ['siteId', 6], ['litri', 41], ['ore', 1101], ['km', 5], ['tronsonId', 11],
      ['tronsonNuStiu', true], ['bonMode', 'leaga_bon']]) expect(amprentaStatie({ ...BAZA, [c]: v }), c).not.toBe(a)
    const lb = { ...BAZA, bonMode: 'leaga_bon', bonId: 77, bonCod: '4321' }
    expect(amprentaStatie({ ...lb, bonId: 78 })).not.toBe(amprentaStatie(lb))
    const lc = { ...BAZA, bonMode: 'leaga_bon', bonId: null, bonCod: '4321' }                            // fără id: codul decide
    expect(amprentaStatie({ ...lc, bonCod: '4322' })).not.toBe(amprentaStatie(lc))
    expect(amprentaStatie({ ...BAZA, pin: '1234' })).toBe(a)
    expect(amprentaStatie({ ...BAZA, litri: NaN })).toBe('["v2",101,"rompetrol",4,null,1100,null,null,false,"individual",null]')
  })
  // r2 (jak #1555 r1 P3): amprenta = ce compară SERVERUL (qr-alimentare-submit, comparaCerereStatie); tabelul de paritate, scris de mână din
  // regulile serverului (aceleași cazuri ca în handler_test.ts: „litri la 2 zecimale”, „km (mașină, kilometrajul scris la ore)”, „bonul: id-ul
  // are prioritate”). [nume, date A, date B, aceeași cerere pe server?]
  const PARITATE = [
    ['litri la 2 zecimale (50.004 = 50)', { litri: 50 }, { litri: 50.004 }, true],
    ['litri: 50.006 ≠ 50', { litri: 50 }, { litri: 50.006 }, false],
    ['ore rotunjite la întreg (1100.4 = 1100)', { ore: 1100 }, { ore: 1100.4 }, true],
    ['ore 1100.6 = 1101', { ore: 1101 }, { ore: 1100.6 }, true],
    ['ore 0 / negative = fără ore', { ore: null }, { ore: 0 }, true],
    ['mașina: kilometrajul scris la ore (150000 h → km)', { ore: null, km: 150000, arePlacuta: true }, { ore: 150000, km: null, arePlacuta: true }, true],
    ['fără plăcuță: orele peste plafon se aruncă', { ore: null, km: null }, { ore: 150000, km: null }, true],
    ['fără plăcuță: orele peste plafon NU devin km', { ore: null, km: 150000 }, { ore: 150000, km: null }, false],
    ['km peste plafon = fără km', { km: null }, { km: 2500000 }, true],
    ['șantierul doar întreg', { siteId: null }, { siteId: '4' }, true],
    ['bon: id-ul are prioritate față de cod', { bonMode: 'leaga_bon', bonId: 77, bonCod: '4321' }, { bonMode: 'leaga_bon', bonId: 77, bonCod: null }, true],
    ['bon: același cod, fără id', { bonMode: 'leaga_bon', bonId: null, bonCod: '4321' }, { bonMode: 'leaga_bon', bonId: null, bonCod: '4321' }, true],
    ['bon: id vs doar cod = altă comparație', { bonMode: 'leaga_bon', bonId: 77, bonCod: '4321' }, { bonMode: 'leaga_bon', bonId: null, bonCod: '4321' }, false],
    ['„Doar acest utilaj”: bonul rămas în pagină nu contează (serverul îl ignoră)', { bonMode: 'individual', bonId: 77 }, { bonMode: 'individual', bonId: null }, true],
  ]
  for (const [nume, x, y, egal] of PARITATE) it(`paritate cu serverul: ${nume}`, () => {
    expect(amprentaStatie({ ...BAZA, ...x }) === amprentaStatie({ ...BAZA, ...y })).toBe(egal)
  })
  it('valoriCaServerul: valorile scrise de mână', () => {
    expect(valoriCaServerul({ litri: 40.004, ore: 1100.4, km: null, arePlacuta: false, siteId: 4, bonMode: 'leaga_bon', bonId: 77, bonCod: '4321' }))
      .toEqual({ sutimi: 4000, ore: 1100, km: null, siteId: 4, bon: ['id', 77] })
    expect(valoriCaServerul({ litri: 5, ore: 150000, km: null, arePlacuta: true, siteId: null, bonMode: 'leaga_bon', bonId: null, bonCod: '12' }))
      .toEqual({ sutimi: 500, ore: null, km: 150000, siteId: null, bon: null })
  })
  it('marcajul se actualizează DOAR dacă e încă al trimiterii (cheie + token): lipsă = nu reînvie, altă trimitere = nu se suprascrie', () => {
    const s = storageFals()
    const date = { sursa: 'rompetrol', litri: 40, la: T0, cheie: K, amprenta: 'x', token: 't1', nesigur: true }
    expect(actualizeazaMarcajCheie(s, 101, K, 't1', date)).toBe('neatins')                               // lipsă: nu reînvie
    expect(s._m.size).toBe(0)
    scrieNecunoscut(s, 101, { ...date, token: 't2', nesigur: false })                                     // aceeași cheie, altă filă
    expect(actualizeazaMarcajCheie(s, 101, K, 't1', date)).toBe('neatins')
    expect(citesteNecunoscut(s, 101, T0)).toMatchObject({ token: 't2', nesigur: false })
    const K3 = '00000000-0000-4000-8000-000000000003'
    scrieNecunoscut(s, 101, { ...date, cheie: K3 })                                                     // altă alimentare
    expect(actualizeazaMarcajCheie(s, 101, K, 't1', { ...date, cerereAlta: true })).toBe('neatins')
    expect(citesteNecunoscut(s, 101, T0)).toMatchObject({ cheie: K3, cerereAlta: false })
    scrieNecunoscut(s, 101, { ...date, nesigur: false })                                                  // al ei
    expect(actualizeazaMarcajCheie(s, 101, K, 't1', date)).toBe('scris')
    expect(citesteNecunoscut(s, 101, T0)).toMatchObject({ cheie: K, token: 't1', nesigur: true })
  })
  it(`urma cheilor confirmate: pe utilaj, cu id-ul alimentării, ${ORE_URMA_CONFIRMARE} h, cel mult 10; fără storage = nimic`, () => {
    const s = storageFals()
    expect(urmaConfirmata(s, 101, K, T0)).toBeNull()
    expect(noteazaConfirmata(s, 101, K, 555, T0)).toBe(true)
    expect(urmaConfirmata(s, 101, K, T0 + 60000)).toEqual({ cheie: K, la: T0, alimentare_id: 555, amprenta: null })
    expect(urmaConfirmata(s, 102, K, T0)).toBeNull()
    expect(urmaConfirmata(s, 101, K, T0 + 13 * 3600000)).toBeNull()                                     // expirată
    for (let i = 0; i < 12; i++) noteazaConfirmata(s, 101, `00000000-0000-4000-8000-0000000000${String(i).padStart(2, '0')}`, i + 1, T0 + 1000 + i)
    expect(JSON.parse(s.getItem(`${PREFIX_CONFIRMAT}101`))).toHaveLength(10)
    expect(urmaConfirmata(s, 101, K, T0 + 60000)).toBeNull()                                             // cea mai veche a ieșit
    expect(noteazaConfirmata(null, 101, K)).toBe(false)
    expect(noteazaConfirmata({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') } }, 101, K)).toBe(false)
    s.setItem(`${PREFIX_CONFIRMAT}101`, '{stricat')
    expect(urmaConfirmata(s, 101, K, T0)).toBeNull()
  })
  it('subLacat: sub navigator.locks (numele dat, f rulată O dată, rezultatul ei); fără locks / locks care refuză = direct', async () => {
    const cereri = []
    const nav = { locks: { request: async (nume, cb) => { cereri.push(nume); return cb() } } }
    let n = 0
    expect(await subLacat('qr_alim_cheie|101', () => ({ v: ++n }), nav)).toEqual({ v: 1 })
    expect(cereri).toEqual(['qr_alim_cheie|101'])
    expect(await subLacat('x', () => ++n, {})).toBe(2)
    expect(await subLacat('x', () => ++n, { locks: { request: async () => { throw new Error('SecurityError') } } })).toBe(3)
    // o eroare a lui f (sub lacăt) NU rulează f a doua oară
    let rulari = 0
    await expect(subLacat('x', () => { rulari++; throw new Error('f') }, nav)).rejects.toThrow('f')
    expect(rulari).toBe(1)
  })
  it('marcajul cu cheie: scris → citit cu cheia și amprenta; cheie stricată sau CERERE_ALTA = marcaj fără cheie (blocat)', () => {
    const s = storageFals()
    const a = amprentaStatie(BAZA)
    scrieNecunoscut(s, 101, { sursa: 'rompetrol', litri: 40, la: T0, cheie: K, amprenta: a, nesigur: true, token: 't1' })
    expect(citesteNecunoscut(s, 101, T0)).toEqual({ la: T0, sursa: 'rompetrol', litri: 40, cheie: K, amprenta: a, nesigur: true, token: 't1', cerereAlta: false, peBon: false, bonCod: null })
    // r2: trimiterea pe un bon comun existent ține și codul bonului (avertismentul de la început, după reîncărcare)
    scrieNecunoscut(s, 101, { sursa: 'benzinarie', litri: 20, la: T0, cheie: K, amprenta: a, token: 't1', peBon: true, bonCod: '4321' })
    expect(citesteNecunoscut(s, 101, T0)).toMatchObject({ cheie: K, peBon: true, bonCod: '4321' })
    s.setItem(cheiaNecunoscut(101), JSON.stringify({ la: T0, litri: 40, cheie: 'nu-e-uuid', amprenta: a }))
    expect(citesteNecunoscut(s, 101, T0).cheie).toBeNull()
    scrieNecunoscut(s, 101, { sursa: 'rompetrol', litri: 40, la: T0, cheie: K, amprenta: a, cerereAlta: true })
    expect(citesteNecunoscut(s, 101, T0)).toMatchObject({ cheie: null, amprenta: null, cerereAlta: true })
    expect(JSON.parse(s.getItem(cheiaNecunoscut(101)))).toEqual({ la: T0, sursa: 'rompetrol', litri: 40, cerereAlta: true })
  })
  it('decizia la apăsare: fără marcaj = nou; cheie + aceeași amprentă = retrimite (aceeași cheie); altfel blocat', () => {
    const a = amprentaStatie(BAZA)
    const mk = { la: T0, cheie: K, amprenta: a, nesigur: true, cerereAlta: false }
    expect(decizieTrimitere(null, a)).toEqual({ fel: 'nou' })
    expect(decizieTrimitere(mk, a)).toEqual({ fel: 'retrimite', cheie: K })
    expect(decizieTrimitere(mk, amprentaStatie({ ...BAZA, litri: 41 }))).toEqual({ fel: 'blocat' })
    expect(decizieTrimitere({ la: T0, litri: 40 }, a)).toEqual({ fel: 'blocat' })                       // marcaj vechi
    expect(decizieTrimitere({ ...mk, cerereAlta: true }, a)).toEqual({ fel: 'blocat' })
    expect(decizieTrimitere({ ...mk, amprenta: null }, null)).toEqual({ fel: 'blocat' })
  })
  it('ridicarea marcajului doar dacă e încă al trimiterii (cheie + token)', () => {
    const s = storageFals()
    scrieNecunoscut(s, 101, { la: Date.now(), litri: 40, cheie: K, amprenta: 'x', token: 't1' })
    expect(ridicaMarcajCheie(s, 101, K, 't2')).toBe(false)
    expect(ridicaMarcajCheie(s, 101, '00000000-0000-4000-8000-000000000000')).toBe(false)
    expect(s._m.size).toBe(1)
    expect(ridicaMarcajCheie(s, 101, K, 't1')).toBe(true)
    expect(s._m.size).toBe(0)
    scrieNecunoscut(s, 101, { la: Date.now(), litri: 40 })                                                  // marcaj vechi: nu e al cheii
    expect(ridicaMarcajCheie(s, 101, K)).toBe(false)
  })
  it('CERERE_ALTA = 409 cu codul funcției; alt 409 nu', () => {
    expect([eCerereAlta(409, { cod: 'CERERE_ALTA', error: 'x' }), eCerereAlta(409, { cod: 'TRONSON_INVALID' }), eCerereAlta(400, { cod: 'CERERE_ALTA' }), eCerereAlta(409, null)])
      .toEqual([true, false, false, false])
  })
})
