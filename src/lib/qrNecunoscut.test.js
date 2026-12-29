// Regula „rezultat necunoscut” la sursele QR fără cheie de cerere (src/lib/qrNecunoscut.js, review #1550 r1 P1). Valorile așteptate sunt scrise
// de mână din regula de business (L25): refuz sigur = 4xx cu mesajul funcției; orice altceva necert = necunoscut; marcajul pe utilaj ține 48 h.
import { describe, it, expect } from 'vitest'
import { felRaspunsFaraCheie, citesteNecunoscut, scrieNecunoscut, stergeNecunoscut, cheiaNecunoscut, oraTrimiterii, ORE_PASTRARE } from './qrNecunoscut.js'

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
    expect(citesteNecunoscut(s, 101, T0 + 60000)).toEqual({ la: T0, sursa: 'rompetrol', litri: 40 })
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
