// Pagina QR „Rezervor șantier”: cheia cererii (o dată pe intenție), citirea răspunsului (necunoscut ≠ refuz), butonul pe șantier.
import { describe, it, expect } from 'vitest'
import { uuidNou, semnaturaCerere, cheiaCererii, incepeTrimiterea, terminaTrimiterea, rezultatNevazut, marcheazaVazuta, clasificaRaspuns, butonRezervor } from './qrCerere.js'

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('uuidNou', () => {
  it('randomUUID când există', () => expect(uuidNou({ randomUUID: () => 'x' })).toBe('x'))
  it('getRandomValues pe browsere vechi → UUID v4 valid', () => {
    const c = { getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = (i * 37 + 11) & 255; return a } }
    expect(uuidNou(c)).toMatch(RE_UUID)
  })
  it('fără crypto = eroare (nu o cheie slabă din Math.random)', () => expect(() => uuidNou({})).toThrow())
})

describe('cheiaCererii', () => {
  let n = 0
  const gen = () => `k${++n}`
  const s1 = semnaturaCerere({ activeId: 101, siteId: 4, litri: 100, ore: 1234, km: null, foto: null })
  it('prima trimitere → cheie nouă; retrimiterea cu aceleași date → aceeași cheie', () => {
    const a = cheiaCererii(null, s1, gen)
    const b = cheiaCererii(a.stare, s1, gen)
    expect(a.cheie).toBe('k1')
    expect(b.cheie).toBe('k1')
  })
  it('orice schimbare (litri, ore, km, șantier, utilaj, poză) → cheie nouă', () => {
    const baza = { activeId: 101, siteId: 4, litri: 100, ore: 1234, km: null, foto: null }
    const st = cheiaCererii(null, semnaturaCerere(baza), gen).stare
    for (const alt of [{ litri: 101 }, { ore: 1235 }, { km: 5 }, { siteId: 6 }, { activeId: 102 }, { foto: 'data:image/jpeg;base64,AA' }]) {
      const r = cheiaCererii(st, semnaturaCerere({ ...baza, ...alt }), gen)
      expect(r.cheie).not.toBe(st.cheie)
    }
  })
})

describe('cheia după un rezultat necunoscut (r3)', () => {
  let n = 100
  const gen = () => `n${++n}`
  const sem = litri => semnaturaCerere({ activeId: 101, siteId: 4, litri, ore: 1100, km: null, foto: null })
  const trimite = (stare, s) => { const c = cheiaCererii(stare, s, gen); return { cheie: c.cheie, stare: incepeTrimiterea(c.stare) } }
  it('necunoscut → orice trimitere nouă pentru utilaj (chiar cu alte date) folosește aceeași cheie', () => {
    const a = trimite(null, sem(100))
    const st = terminaTrimiterea(a.stare, a.cheie, 'necunoscut')
    expect(st.nesigur).toBe(true)
    expect(cheiaCererii(st, sem(90), gen).cheie).toBe(a.cheie)
  })
  it('r4: cererea ÎN ZBOR ține cheia — revenirea cu alte date, înaintea oricărui răspuns, folosește aceeași cheie', () => {
    const a = trimite(null, sem(100))
    expect(a.stare.inZbor).toBe(1)
    const b = trimite(a.stare, sem(90))
    expect(b.cheie).toBe(a.cheie)
    expect(b.stare.inZbor).toBe(2)
  })
  it('r4: succes întârziat cu o retrimitere încă în zbor, apoi 500 la retrimitere → cheia rămâne încheiată (succesul), nu se pierde', () => {
    const a = trimite(null, sem(100))
    const b = trimite(a.stare, sem(100))                       // retrimiterea, aceeași cheie
    const dupaSucces = terminaTrimiterea(b.stare, a.cheie, 'ok', undefined, { success: true, alimentare_id: 5 })
    expect(dupaSucces.incheiata).toBe(true)
    const dupa500 = terminaTrimiterea(dupaSucces, a.cheie, 'necunoscut')
    expect(dupa500.incheiata).toBe(true)
    expect(dupa500.rezultat).toEqual({ success: true, alimentare_id: 5 })
    expect(dupa500.inZbor).toBe(0)
    // r5: succesul nevăzut ține cheia; abia după ce e văzut, o intenție NOUĂ = cheie nouă
    expect(rezultatNevazut(dupa500)).toEqual({ rezultat: { success: true, alimentare_id: 5 }, mesaj: null })
    expect(cheiaCererii(dupa500, sem(100), gen).cheie).toBe(a.cheie)
    const vazuta = marcheazaVazuta(dupa500)
    expect(rezultatNevazut(vazuta)).toBe(null)
    expect(cheiaCererii(vazuta, sem(100), gen).cheie).not.toBe(a.cheie)
  })
  it('r5: 500 la retrimitere ÎNTÂI, apoi succesul întârziat → rezultatul nevăzut, cheia ține până e văzut', () => {
    const a = trimite(null, sem(100))
    const b = trimite(a.stare, sem(100))
    const dupa500 = terminaTrimiterea(b.stare, a.cheie, 'necunoscut')
    const dupaSucces = terminaTrimiterea(dupa500, a.cheie, 'ok', undefined, { success: true, alimentare_id: 9 })
    expect(rezultatNevazut(dupaSucces)?.rezultat).toEqual({ success: true, alimentare_id: 9 })
    expect(cheiaCererii(dupaSucces, sem(100), gen).cheie).toBe(a.cheie)
    const alta = terminaTrimiterea(trimite(null, sem(1)).stare, null, 'ok')   // stare fără legătură: neatinsă
    expect(alta.incheiata).toBe(false)
  })
  it('r5: CERERE_ALTA în fundal → nevăzută, cu mesajul serverului', () => {
    const a = trimite(null, sem(100))
    const st = terminaTrimiterea(a.stare, a.cheie, 'refuz', 'CERERE_ALTA', { error: 'MSG_ALTA' })
    expect(rezultatNevazut(st)).toEqual({ rezultat: null, mesaj: 'MSG_ALTA' })
    expect(cheiaCererii(st, sem(5), gen).cheie).toBe(a.cheie)
  })
  it('CERERE_ALTA → încheiată; un refuz (cu sau fără cod) după un necunoscut NU ridică „nesigur”', () => {
    const a = trimite(null, sem(100))
    const st = terminaTrimiterea(a.stare, a.cheie, 'necunoscut')
    expect(terminaTrimiterea(st, a.cheie, 'refuz', 'CERERE_ALTA').incheiata).toBe(true)
    const b = trimite(st, sem(40))
    expect(b.cheie).toBe(a.cheie)
    const dupaStoc = terminaTrimiterea(b.stare, a.cheie, 'refuz', 'STOC_INSUFICIENT')
    expect(dupaStoc.nesigur).toBe(true)
    expect(cheiaCererii(dupaStoc, sem(30), gen).cheie).toBe(a.cheie)
    expect(terminaTrimiterea(dupaStoc, a.cheie, 'refuz', undefined).nesigur).toBe(true)
  })
  it('fără nimic nesigur: aceleași date = aceeași cheie, alte date = cheie nouă; răspunsul unei chei înlocuite nu schimbă starea', () => {
    const a = trimite(null, sem(100))
    const st = terminaTrimiterea(a.stare, a.cheie, 'refuz', 'STOC_INSUFICIENT')
    expect(cheiaCererii(st, sem(100), gen).cheie).toBe(a.cheie)
    const nou = cheiaCererii(st, sem(40), gen)
    expect(nou.cheie).not.toBe(a.cheie)
    expect(terminaTrimiterea(nou.stare, a.cheie, 'necunoscut')).toBe(nou.stare)
  })
})

describe('clasificaRaspuns', () => {
  it('200 cu succes și id = ok', () => expect(clasificaRaspuns({ status: 200, corp: { success: true, alimentare_id: 5 } })).toBe('ok'))
  it('200 fără id / fără succes = necunoscut (nu „salvat”)', () => {
    expect(clasificaRaspuns({ status: 200, corp: { success: true } })).toBe('necunoscut')
    for (const id of [null, '', '5', 0, -1, 1.5, NaN]) expect(clasificaRaspuns({ status: 200, corp: { success: true, alimentare_id: id } })).toBe('necunoscut')
    expect(clasificaRaspuns({ status: 200, corp: null })).toBe('necunoscut')
  })
  it('4xx = refuz sigur', () => { for (const s of [400, 401, 403, 404, 409, 429]) expect(clasificaRaspuns({ status: s, corp: { error: 'x' } })).toBe('refuz') })
  it('5xx / rețea / status lipsă = necunoscut', () => {
    for (const s of [500, 502, 503, 504]) expect(clasificaRaspuns({ status: s, corp: { error: 'x' } })).toBe('necunoscut')
    expect(clasificaRaspuns({ eroareRetea: true })).toBe('necunoscut')
    expect(clasificaRaspuns({ status: undefined })).toBe('necunoscut')
  })
})

describe('butonRezervor', () => {
  it('un rezervor → buton cu numele', () => expect(butonRezervor({ rezervor_qr: { stare: 'unul', id: 1, nume: ' REZ 1 ' } })).toEqual({ arata: true, nume: 'REZ 1' }))
  it('niciunul / server vechi (fără câmp) → fără buton, fără mesaj', () => {
    expect(butonRezervor({ rezervor_qr: { stare: 'niciunul' } })).toEqual({ arata: false })
    expect(butonRezervor({ id: 4 })).toEqual({ arata: false })
    expect(butonRezervor(undefined)).toEqual({ arata: false })
  })
  it('mai multe → fără buton, mesaj clar', () => {
    const b = butonRezervor({ rezervor_qr: { stare: 'mai_multe', numar: 2 } })
    expect(b.arata).toBe(false); expect(b.mesaj).toMatch(/are 2 rezervoare active/)
  })
  it('lista picată (necunoscut) → fără buton, mesaj „nu s-a putut verifica”', () => {
    const b = butonRezervor({ rezervor_qr: { stare: 'necunoscut' } })
    expect(b.arata).toBe(false); expect(b.mesaj).toMatch(/Nu s-a putut verifica/)
  })
  it('„unul” fără nume = fără buton (nu ghicim)', () => expect(butonRezervor({ rezervor_qr: { stare: 'unul', nume: '' } }).arata).toBe(false))
})
