// Pagina QR „Rezervor șantier”: cheia cererii (o dată pe intenție), citirea răspunsului (necunoscut ≠ refuz), butonul pe șantier.
import { describe, it, expect } from 'vitest'
import { uuidNou, semnaturaCerere, cheiaCererii, incepeTrimiterea, terminaTrimiterea, rezultatIncheiat, eliberaCheia, clasificaRaspuns, butonRezervor } from './qrCerere.js'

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
    for (const alt of [{ litri: 101 }, { ore: 1235 }, { km: 5 }, { siteId: 6 }, { activeId: 102 }, { foto: 'data:image/jpeg;base64,AA' }, { pin: '5678' }]) {
      const r = cheiaCererii(st, semnaturaCerere({ ...baza, ...alt }), gen)
      expect(r.cheie).not.toBe(st.cheie)
    }
  })
  // review r63 (27.12.2026): cheia pe orice sursă → sursa și datele bonului fac parte din semnătură; pozițiile vechi (0–8) neschimbate
  it('sursa, modul bonului, bonul legat, codul, totalul și poza bonului → cheie nouă; pozițiile vechi neschimbate', () => {
    const baza = { activeId: 101, siteId: 4, litri: 100, ore: 1234, km: null, foto: null, pin: '1234', sursa: 'rompetrol', bonMode: 'individual' }
    const st = cheiaCererii(null, semnaturaCerere(baza), gen).stare
    for (const alt of [{ sursa: 'oscar' }, { sursa: 'benzinarie' }, { bonMode: 'leaga_bon', bonComunId: 77 }, { bonMode: 'creeaza_bon', totalBon: 500 },
      { bonCod: '4321' }, { fotoBon: 'data:image/jpeg;base64,BB' }]) {
      expect(cheiaCererii(st, semnaturaCerere({ ...baza, ...alt }), gen).cheie).not.toBe(st.cheie)
    }
    expect(cheiaCererii(st, semnaturaCerere({ ...baza }), gen).cheie).toBe(st.cheie)
    const p = JSON.parse(semnaturaCerere({ ...baza, tronsonId: 11 }))
    expect(p.slice(0, 9)).toEqual([101, 4, 100, 1234, null, null, '1234', 11, false])
    expect(p.slice(9)).toEqual(['rompetrol', 'individual', null, null, null, null])
  })
})

describe('cheia după un rezultat necunoscut (r3)', () => {
  let n = 100
  const gen = () => `n${++n}`
  const sem = litri => semnaturaCerere({ activeId: 101, siteId: 4, litri, ore: 1100, km: null, foto: null })
  const litriDin = s => JSON.parse(s)[2]
  const trimite = (stare, s) => { const c = cheiaCererii(stare, s, gen); return { cheie: c.cheie, stare: incepeTrimiterea(c.stare, { semnatura: s, litri: litriDin(s) }) } }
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
    // r6: cheia încheiată rămâne aceeași (oricâte apăsări, orice date); doar eliberaCheia (butonul explicit) dă o cheie nouă
    expect(rezultatIncheiat(dupa500)).toEqual({ rezultat: { success: true, alimentare_id: 5 }, mesaj: null, posibile: [100], sigur: 100, probabil: null })
    expect(cheiaCererii(dupa500, sem(100), gen).cheie).toBe(a.cheie)
    expect(cheiaCererii(dupa500, sem(70), gen).cheie).toBe(a.cheie)
    expect(eliberaCheia(dupa500)).toBe(null)
    expect(cheiaCererii(eliberaCheia(dupa500), sem(100), gen).cheie).not.toBe(a.cheie)
  })
  it('r5: 500 la retrimitere ÎNTÂI, apoi succesul întârziat → rezultatul încheiat, cheia ține', () => {
    const a = trimite(null, sem(100))
    const b = trimite(a.stare, sem(100))
    const dupa500 = terminaTrimiterea(b.stare, a.cheie, 'necunoscut')
    const dupaSucces = terminaTrimiterea(dupa500, a.cheie, 'ok', undefined, { success: true, alimentare_id: 9 })
    expect(rezultatIncheiat(dupaSucces)?.rezultat).toEqual({ success: true, alimentare_id: 9 })
    expect(cheiaCererii(dupaSucces, sem(100), gen).cheie).toBe(a.cheie)
    const alta = terminaTrimiterea(trimite(null, sem(1)).stare, null, 'ok')   // stare fără legătură: neatinsă
    expect(alta.incheiata).toBe(false)
  })
  it('r6 (scenariul Jakarinos r5): 100 L K1 întârziat → 90 L K1 cu 500 → CERERE_ALTA pentru 100 L → salvat = 90 L, cheia NU se schimbă', () => {
    const a = trimite(null, sem(100))                          // #0: 100 L, în zbor
    const b = trimite(a.stare, sem(90))                        // #1: 90 L, aceeași cheie (în zbor)
    expect(b.cheie).toBe(a.cheie)
    const dupa500 = terminaTrimiterea(b.stare, a.cheie, 'necunoscut', undefined, { error: 'x' }, sem(90))
    const dupaAlta = terminaTrimiterea(dupa500, a.cheie, 'refuz', 'CERERE_ALTA', { error: 'MSG_ALTA', cod: 'CERERE_ALTA' }, sem(100))
    expect(dupaAlta.incheiata).toBe(true)
    // r8: două cantități trimise → nu e „sigur”; 90 L doar „cel mai probabil” (excluderea pe semnătură nu e certitudine)
    expect(rezultatIncheiat(dupaAlta)).toEqual({ rezultat: null, mesaj: 'MSG_ALTA', posibile: [100, 90], sigur: null, probabil: 90 })
    // oricâte „Trimite din nou”, cu aceleași sau cu alte date: aceeași cheie (pagina nici nu trimite — vezi testul de pagină)
    for (const l of [90, 90, 80]) expect(cheiaCererii(dupaAlta, sem(l), gen).cheie).toBe(a.cheie)
    // un succes întârziat pentru 90 L completează rezultatul (acum știm exact ce s-a salvat)
    const dupaOk = terminaTrimiterea(dupaAlta, a.cheie, 'ok', undefined, { success: true, alimentare_id: 31 }, sem(90))
    expect(rezultatIncheiat(dupaOk).rezultat).toEqual({ success: true, alimentare_id: 31 })
    // doar decizia explicită dă o cheie nouă
    expect(cheiaCererii(eliberaCheia(dupaAlta), sem(90), gen).cheie).not.toBe(a.cheie)
  })
  it('r8: „posibile” = toate cantitățile trimise (fără dubluri); „probabil” doar când rămâne una singură fără CERERE_ALTA', () => {
    let st = trimite(null, sem(100)).stare
    const k = st.cheie
    st = trimite(st, sem(90)).stare
    st = trimite(st, sem(80)).stare
    st = trimite(st, sem(90)).stare                            // același set de două ori: o singură valoare
    st = terminaTrimiterea(st, k, 'refuz', 'CERERE_ALTA', { error: 'A' }, sem(100))
    expect(rezultatIncheiat(st)).toMatchObject({ posibile: [100, 90, 80], sigur: null, probabil: null })
    st = terminaTrimiterea(st, k, 'refuz', 'CERERE_ALTA', { error: 'A' }, sem(80))
    expect(rezultatIncheiat(st)).toMatchObject({ posibile: [100, 90, 80], sigur: null, probabil: 90 })
    st = terminaTrimiterea(st, k, 'refuz', 'CERERE_ALTA', { error: 'A' }, sem(90))
    expect(rezultatIncheiat(st)).toMatchObject({ posibile: [100, 90, 80], sigur: null, probabil: null })
  })
  it('r8: toate trimiterile cu aceeași cantitate (alt PIN / alte ore) → cantitatea e SIGURĂ, orice ar fi refuzat serverul', () => {
    const s = (ore, pin) => semnaturaCerere({ activeId: 101, siteId: 4, litri: 90, ore, km: null, foto: null, pin })
    let st = trimite(null, s(1100, '1234')).stare
    const k = st.cheie
    st = trimite(st, s(1101, '5678')).stare
    st = terminaTrimiterea(st, k, 'refuz', 'CERERE_ALTA', { error: 'A' }, s(1100, '1234'))
    expect(rezultatIncheiat(st)).toMatchObject({ posibile: [90], sigur: 90, probabil: null })
  })
  it('r8 (scenariul Jakarinos r7): PIN-ul mutat la alt șofer între trimiteri → aceeași semnătură primește CERERE_ALTA → NU „sigur 90 L”', () => {
    const s = (litri, pin) => semnaturaCerere({ activeId: 101, siteId: 4, litri, ore: 1100, km: null, foto: null, pin })
    const a = trimite(null, s(100, '1234'))                    // #0: șoferul A, salvat pe server, răspunsul se pierde
    let st = terminaTrimiterea(a.stare, a.cheie, 'necunoscut', undefined, null, s(100, '1234'))
    st = trimite(st, s(90, '1234')).stare                      // #1: în zbor
    st = trimite(st, s(100, '1234')).stare                     // #2: același PIN, acum al șoferului B (biroul a mutat PIN-ul)
    st = terminaTrimiterea(st, a.cheie, 'refuz', 'CERERE_ALTA', { error: 'A' }, s(100, '1234'))
    const r = rezultatIncheiat(st)
    expect(r.sigur).toBe(null)                                 // nu se afirmă nimic sigur
    expect(r.posibile).toEqual([100, 90])                      // cei 100 L salvați rămân în listă
  })
  it('r7 (scenariul Jakarinos r6): 100 L salvat (răspuns pierdut) → 90 L în zbor → 100 L cu ALT PIN = CERERE_ALTA → nu „sigur 90 L”', () => {
    const s = (litri, pin) => semnaturaCerere({ activeId: 101, siteId: 4, litri, ore: 1100, km: null, foto: null, pin })
    const a = trimite(null, s(100, '1234'))                    // #0: salvat pe server, răspunsul se pierde
    let st = terminaTrimiterea(a.stare, a.cheie, 'necunoscut', undefined, null, s(100, '1234'))
    st = trimite(st, s(90, '1234')).stare                      // #1: în zbor
    st = trimite(st, s(100, '5678')).stare                     // #2: alt șofer, aceeași cantitate
    expect(s(100, '1234')).not.toBe(s(100, '5678'))
    st = terminaTrimiterea(st, a.cheie, 'refuz', 'CERERE_ALTA', { error: 'A' }, s(100, '5678'))
    // excluderea atinge DOAR trimiterea cu alt șofer: 100 L (PIN 1234) rămâne candidat → „nu știm care”, nu „sigur 90 L”
    expect(rezultatIncheiat(st)).toMatchObject({ posibile: [100, 90], sigur: null, probabil: null })
  })
  it('r6: eliberaCheia pe o cheie NEÎNCHEIATĂ (nesigură / în zbor) nu face nimic', () => {
    const a = trimite(null, sem(100))
    expect(eliberaCheia(a.stare)).toBe(a.stare)
    const st = terminaTrimiterea(a.stare, a.cheie, 'necunoscut')
    expect(eliberaCheia(st)).toBe(st)
    expect(rezultatIncheiat(st)).toBe(null)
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
