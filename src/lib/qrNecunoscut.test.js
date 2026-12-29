// Regula „rezultat necunoscut” la sursele QR fără cheie de cerere (src/lib/qrNecunoscut.js, review #1550 r1 P1). Valorile așteptate sunt scrise
// de mână din regula de business (L25): refuz sigur = 4xx cu mesajul funcției; orice altceva necert = necunoscut; marcajul pe utilaj ține 48 h.
import { describe, it, expect } from 'vitest'
import { felRaspunsFaraCheie, citesteNecunoscut, scrieNecunoscut, stergeNecunoscut, cheiaNecunoscut, oraTrimiterii, ORE_PASTRARE,
  cuCheieStatie, amprentaStatie, decizieTrimitere, ridicaMarcajCheie, eCerereAlta } from './qrNecunoscut.js'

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
    expect(citesteNecunoscut(s, 101, T0 + 60000)).toEqual({ la: T0, sursa: 'rompetrol', litri: 40, cheie: null, amprenta: null, nesigur: false, token: null, cerereAlta: false })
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
    expect(a).toBe('["v1",101,"rompetrol",4,40,1100,null,null,false,"individual",null,null]')
    for (const [c, v] of [['activeId', 102], ['sursa', 'benzinarie'], ['siteId', 6], ['litri', 41], ['ore', 1101], ['km', 5], ['tronsonId', 11],
      ['tronsonNuStiu', true], ['bonMode', 'leaga_bon'], ['bonId', 77], ['bonCod', '4321']]) expect(amprentaStatie({ ...BAZA, [c]: v }), c).not.toBe(a)
    expect(amprentaStatie({ ...BAZA, pin: '1234' })).toBe(a)
    expect(amprentaStatie({ ...BAZA, litri: NaN })).toBe('["v1",101,"rompetrol",4,null,1100,null,null,false,"individual",null,null]')
  })
  it('marcajul cu cheie: scris → citit cu cheia și amprenta; cheie stricată sau CERERE_ALTA = marcaj fără cheie (blocat)', () => {
    const s = storageFals()
    const a = amprentaStatie(BAZA)
    scrieNecunoscut(s, 101, { sursa: 'rompetrol', litri: 40, la: T0, cheie: K, amprenta: a, nesigur: true, token: 't1' })
    expect(citesteNecunoscut(s, 101, T0)).toEqual({ la: T0, sursa: 'rompetrol', litri: 40, cheie: K, amprenta: a, nesigur: true, token: 't1', cerereAlta: false })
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
