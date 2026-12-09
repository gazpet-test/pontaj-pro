// Pagina QR — câmpul TRONSON: când apare, ce se propune, ce se trimite, refuzul serverului. Valori așteptate scrise de mână (L25).
import { describe, it, expect } from 'vitest'
import { NU_STIU, campTronson, propunereTronson, valoriTronson, etichetaTronsonQr, eRefuzTronson, MESAJ_TRONSOANE_NECUNOSCUT, tronsonPentruCerere } from './qrTronson.js'
import { semnaturaCerere } from './qrCerere.js'

const L = [{ id: 11, cod: 'T1', denumire: 'Prunișor' }, { id: 12, cod: 'T2', denumire: 'Jupa' }]
const S = (tronsoane) => ({ id: 4, name: 'S', tronsoane })

describe('campTronson', () => {
  const cazuri = [
    ['server vechi (fără câmp)', S(undefined), false, null],
    ['șantier fără tronsoane', S({ stare: 'fara' }), false, null],
    ['listă cu 2 tronsoane', S({ stare: 'lista', lista: L, ultim: 12 }), true, null],
    ['listă cu UN tronson (formă neașteptată)', S({ stare: 'lista', lista: [L[0]], ultim: 11 }), false, null],
    ['necunoscut (citirea a picat)', S({ stare: 'necunoscut' }), false, MESAJ_TRONSOANE_NECUNOSCUT],
    ['stare necunoscută', S({ stare: 'altceva' }), false, null],
    ['elemente fără id valid ignorate (rămâne 1)', S({ stare: 'lista', lista: [L[0], { id: 0, cod: 'X' }, { id: '12', cod: 'Y' }] }), false, null],
    ['dubluri ignorate (rămâne 1)', S({ stare: 'lista', lista: [L[0], L[0]] }), false, null],
  ]
  for (const [nume, s, arata, nota] of cazuri) it(nume, () => {
    const c = campTronson(s)
    expect(c.arata).toBe(arata)
    expect(c.nota).toBe(nota)
  })
})

describe('propunereTronson', () => {
  it('ultimul tronson din listă', () => expect(propunereTronson(S({ stare: 'lista', lista: L, ultim: 12 }))).toBe('12'))
  it('ultim null → nimic propus (omul alege)', () => expect(propunereTronson(S({ stare: 'lista', lista: L, ultim: null }))).toBe(''))
  it('ultim care nu e în listă → nimic', () => expect(propunereTronson(S({ stare: 'lista', lista: L, ultim: 99 }))).toBe(''))
  it('fără câmp → nimic', () => expect(propunereTronson(S({ stare: 'fara' }))).toBe(''))
})

describe('valoriTronson', () => {
  const s = S({ stare: 'lista', lista: L, ultim: 11 })
  const cazuri = [
    ['tronson din listă', s, '12', { ok: true, tronson_id: 12, tronson_nu_stiu: false }],
    ['nu știu', s, NU_STIU, { ok: true, tronson_id: null, tronson_nu_stiu: true }],
    ['neales', s, '', { ok: false, tronson_id: null, tronson_nu_stiu: false }],
    ['id din afara listei', s, '13', { ok: false, tronson_id: null, tronson_nu_stiu: false }],
    ['id cu zecimale / spații / zero în față', s, ' 12', { ok: false, tronson_id: null, tronson_nu_stiu: false }],
    ['id 012', s, '012', { ok: false, tronson_id: null, tronson_nu_stiu: false }],
    ['șantier fără tronsoane: nimic trimis, chiar dacă alegerea veche rămâne', S({ stare: 'fara' }), '12', { ok: true, tronson_id: null, tronson_nu_stiu: false }],
    ['lista necunoscută: nimic trimis', S({ stare: 'necunoscut' }), '', { ok: true, tronson_id: null, tronson_nu_stiu: false }],
    ['fără șantier', undefined, '', { ok: true, tronson_id: null, tronson_nu_stiu: false }],
  ]
  for (const [nume, sant, ales, astept] of cazuri) it(nume, () => expect(valoriTronson(sant, ales)).toEqual(astept))
})

describe('etichete și refuz', () => {
  it('eticheta: cod — denumire / doar cod / doar denumire / id', () => {
    expect(etichetaTronsonQr({ id: 1, cod: 'T1', denumire: 'Prunișor' })).toBe('T1 — Prunișor')
    expect(etichetaTronsonQr({ id: 1, cod: 'T1', denumire: '' })).toBe('T1')
    expect(etichetaTronsonQr({ id: 1, cod: '', denumire: 'Jupa' })).toBe('Jupa')
    expect(etichetaTronsonQr({ id: 7, cod: '', denumire: '' })).toBe('Tronson #7')
  })
  it('TRONSON_INVALID doar pe 4xx; 5xx / alt cod = nu', () => {
    expect(eRefuzTronson(409, { cod: 'TRONSON_INVALID' })).toBe(true)
    expect(eRefuzTronson(400, { cod: 'TRONSON_INVALID' })).toBe(true)
    expect(eRefuzTronson(500, { cod: 'TRONSON_INVALID' })).toBe(false)
    expect(eRefuzTronson(409, { cod: 'STOC_INSUFICIENT' })).toBe(false)
    expect(eRefuzTronson(undefined, null)).toBe(false)
  })
})

describe('semnătura cererii conține tronsonul (serverul îl compară la aceeași cheie)', () => {
  const baza = { activeId: 101, siteId: 4, litri: 100, ore: 1100, km: null, foto: null, pin: '1234' }
  it('alt tronson / „nu știu” = altă semnătură; același = aceeași', () => {
    const a = semnaturaCerere({ ...baza, tronsonId: 11 })
    expect(semnaturaCerere({ ...baza, tronsonId: 11 })).toBe(a)
    expect(semnaturaCerere({ ...baza, tronsonId: 12 })).not.toBe(a)
    expect(semnaturaCerere({ ...baza, tronsonNuStiu: true })).not.toBe(semnaturaCerere(baza))
  })
  it('pozițiile vechi neschimbate (litrii pe poziția 2)', () => expect(JSON.parse(semnaturaCerere({ ...baza, tronsonId: 11 }))[2]).toBe(100))
})

describe('tronsonPentruCerere (varianta B, owner 08.12.2026)', () => {
  const cu = S({ stare: 'lista', lista: L, ultim: 12 })
  it('bon comun nou: niciun câmp de tronson în cerere, oricare ar fi alegerea (inclusiv goală)', () => {
    for (const ales of ['12', NU_STIU, '', '999']) {
      expect(tronsonPentruCerere(cu, ales, 'creeaza_bon')).toEqual({ ok: true, omis: true, campuri: {} })
    }
  })
  it('celelalte moduri: câmpurile de dinainte', () => {
    for (const mod of ['individual', 'leaga_bon', undefined]) {
      expect(tronsonPentruCerere(cu, '12', mod)).toEqual({ ok: true, omis: false, campuri: { tronson_id: 12, tronson_nu_stiu: false } })
      expect(tronsonPentruCerere(cu, NU_STIU, mod)).toEqual({ ok: true, omis: false, campuri: { tronson_id: null, tronson_nu_stiu: true } })
      expect(tronsonPentruCerere(cu, '', mod).ok).toBe(false)
    }
    expect(tronsonPentruCerere(S({ stare: 'fara' }), '', 'individual')).toEqual({ ok: true, omis: false, campuri: { tronson_id: null, tronson_nu_stiu: false } })
  })
})
