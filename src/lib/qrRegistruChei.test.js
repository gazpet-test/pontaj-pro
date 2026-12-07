// Registrul cheilor pe telefon (r9, Jakarinos r8): starea cheii supraviețuiește reîncărcării / remontării (o instanță nouă a registrului pe
// aceeași stocare), fără PIN / nume / poză în localStorage; stocare nefolosibilă / coruptă / plină = memoria paginii, fără excepții;
// expirare 12 ore pe momentul exact. Valorile așteptate sunt scrise de mână (L25).
import { describe, it, expect } from 'vitest'
import { semnaturaCerere, cheiaCererii, incepeTrimiterea, terminaTrimiterea, rezultatIncheiat, eliberaCheia } from './qrCerere.js'
import { creeazaRegistruChei, stocareLocala, citesteIntrarea, rezultatPastrat, PREFIX_CHEIE, EXPIRARE_MS, MAX_INTRARI } from './qrRegistruChei.js'

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const T0 = 1_800_000_000_000
const K1 = '11111111-1111-4111-8111-111111111111'
const FOTO = 'data:image/jpeg;base64,QUFBQUZPVE9fVA=='
const sem = (litri, pin = 'PIN_T1') => semnaturaCerere({ activeId: 101, siteId: 4, litri, ore: 1100, km: null, foto: FOTO, pin })
const SUCCES = { success: true, alimentare_id: 901, sofer_nume: 'POPESCU_T ION_T', utilaj: 'MARCA_T EXCAVATOR_T (UT_T_101)', cantitate_litri: 100,
  sursa: 'oscar', status: 'matched_oscar', deja: false, statie: 'REZ_T_1', bon_comun_cod: null, bon_mode: 'individual',
  message: '✅ Alimentare 100L din REZ_T_1. Mulțumim, POPESCU_T ION_T!' }

function stocareFalsa() {
  const m = new Map()
  const s = {
    m, stricaScrierea: false, stricaStergerea: false,
    get length() { return m.size },
    key: i => [...m.keys()][i] ?? null,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (s.stricaScrierea) throw new Error('QuotaExceededError'); m.set(k, String(v)) },
    removeItem: k => { if (s.stricaStergerea) throw new Error('blocat'); m.delete(k) },
  }
  return s
}
// „reîncărcarea paginii” = o instanță nouă a registrului (memorie goală) pe aceeași stocare
const registru = (stocare, ceas = { t: T0 }) => creeazaRegistruChei({ stocare, acum: () => ceas.t })
// o trimitere a paginii: cheia + „în zbor” în registru (ca doSubmit)
function trimite(reg, s, litri) {
  const c = cheiaCererii(reg.get(101), s)
  reg.set(101, incepeTrimiterea(c.stare, { semnatura: s, litri }))
  return c.cheie
}

describe('registrul cheilor pe telefon (r9)', () => {
  it('răspuns pierdut → reîncărcare → aceleași date: ACEEAȘI cheie; și alte date: tot aceeași (serverul decide)', () => {
    const st = stocareFalsa()
    const k = trimite(registru(st), sem(100), 100)            // pagina moare înainte de răspuns
    const dupa = registru(st)
    expect(cheiaCererii(dupa.get(101), sem(100)).cheie).toBe(k)
    expect(cheiaCererii(dupa.get(101), sem(90)).cheie).toBe(k)
    // la fel după un răspuns necunoscut (500 / rețea) primit înainte de reîncărcare
    const st2 = stocareFalsa(), r = registru(st2)
    const k2 = trimite(r, sem(100), 100)
    r.set(101, terminaTrimiterea(r.get(101), k2, 'necunoscut', undefined, null, sem(100)))
    expect(cheiaCererii(registru(st2).get(101), sem(100)).cheie).toBe(k2)
  })

  it('succes → reîncărcare: cheia rămâne încheiată (nimic nou de trimis) până la eliberarea explicită', () => {
    const st = stocareFalsa(), r = registru(st)
    const k = trimite(r, sem(100), 100)
    r.set(101, terminaTrimiterea(r.get(101), k, 'ok', undefined, SUCCES, sem(100)))
    const dupa = registru(st)
    const inch = rezultatIncheiat(dupa.get(101))
    expect(inch).toMatchObject({ posibile: [100], sigur: 100 })
    expect(inch.rezultat).toEqual({ success: true, alimentare_id: 901, utilaj: 'MARCA_T EXCAVATOR_T (UT_T_101)', cantitate_litri: 100,
      sursa: 'oscar', deja: false, statie: 'REZ_T_1', bon_mode: 'individual' })
    for (const l of [100, 60]) expect(cheiaCererii(dupa.get(101), sem(l)).cheie).toBe(k)
    // „+ Altă alimentare”: eliberaCheia → delete → și o a treia instanță vede cheia uitată
    const nou = eliberaCheia(dupa.get(101))
    expect(nou).toBe(null)
    dupa.delete(101)
    expect(st.m.size).toBe(0)
    expect(registru(st).get(101)).toBe(null)
    expect(cheiaCererii(registru(st).get(101), sem(100)).cheie).not.toBe(k)
  })

  it('în localStorage NU ajung PIN-ul, poza, numele șoferului sau mesajul serverului; semnăturile = jetoane aleatoare', () => {
    const st = stocareFalsa(), r = registru(st)
    const k = trimite(r, sem(100), 100)
    trimite(r, sem(90, 'PIN_T2'), 90)
    r.set(101, terminaTrimiterea(r.get(101), k, 'ok', undefined, SUCCES, sem(100)))
    const brut = st.m.get(PREFIX_CHEIE + '101')
    for (const interzis of ['PIN_T', 'QUFBQUZPVE9fVA', 'POPESCU_T', 'Mulțumim', '"pin"', '"foto"', '"ore"', 'REZ_T_1. ']) expect(brut).not.toContain(interzis)
    const o = JSON.parse(brut)
    expect(Object.keys(o).sort()).toEqual(['alte', 'cheie', 'creat', 'inZbor', 'incheiata', 'mesaj', 'nesigur', 'ora', 'rezultat', 'semnatura', 'sursa', 'trimise', 'utilaj', 'v'])
    expect(o).toMatchObject({ v: 1, utilaj: '101', sursa: 'oscar', cheie: k, inZbor: 1, nesigur: false, incheiata: true, ora: T0, creat: T0 })
    expect(Object.values(o.trimise)).toEqual([100, 90])
    for (const j of [...Object.keys(o.trimise), o.semnatura]) expect(j).toMatch(RE_UUID)
  })

  it('aceeași instanță păstrează răspunsul întreg (mesajul serverului); instanța nouă doar lista albă', () => {
    const st = stocareFalsa(), r = registru(st)
    const k = trimite(r, sem(100), 100)
    r.set(101, terminaTrimiterea(r.get(101), k, 'ok', undefined, SUCCES, sem(100)))
    expect(r.get(101).rezultat.message).toBe(SUCCES.message)
    expect(registru(st).get(101).rezultat.message).toBe(undefined)
    expect(rezultatPastrat({ success: true, alimentare_id: 0 })).toBe(null)
    expect(rezultatPastrat({ success: 'true', alimentare_id: 5 })).toBe(null)
  })

  it('jetoanele altei instanțe nu se potrivesc cu semnăturile noi → doar mai prudent („cel mai probabil” poate dispărea, „sigur” nu apare fals)', () => {
    const st = stocareFalsa(), r = registru(st)
    const k = trimite(r, sem(90), 90)                         // #0 90 L (salvat; răspuns pierdut, pagina reîncărcată)
    const r2 = registru(st)
    expect(trimite(r2, sem(100), 100)).toBe(k)                // #1 100 L, tot K1
    r2.set(101, terminaTrimiterea(r2.get(101), k, 'refuz', 'CERERE_ALTA', { error: 'A', cod: 'CERERE_ALTA' }, sem(100)))
    expect(rezultatIncheiat(registru(st).get(101))).toMatchObject({ posibile: [90, 100], sigur: null, probabil: 90 })
    // aceeași semnătură ca #0 retrimisă după reîncărcare și refuzată: jetonul vechi nu e exclus → fără „cel mai probabil” (nu un indiciu greșit)
    const st3 = stocareFalsa(), a = registru(st3)
    const k3 = trimite(a, sem(90), 90)
    a.set(101, terminaTrimiterea(a.get(101), k3, 'necunoscut', undefined, null, sem(90)))
    const b = registru(st3)
    trimite(b, sem(100), 100)
    trimite(b, sem(90), 90)
    b.set(101, terminaTrimiterea(b.get(101), k3, 'refuz', 'CERERE_ALTA', { error: 'A' }, sem(90)))
    expect(rezultatIncheiat(registru(st3).get(101))).toMatchObject({ posibile: [90, 100], sigur: null, probabil: null })
  })

  it('o instanță veche (cerere pornită înainte de remontare) scrie rezultatul în stocare → instanța nouă îl vede', () => {
    const st = stocareFalsa(), vechi = registru(st)
    const k = trimite(vechi, sem(100), 100)
    const nou = registru(st)
    expect(cheiaCererii(nou.get(101), sem(100)).cheie).toBe(k)
    vechi.set(101, terminaTrimiterea(vechi.get(101), k, 'ok', undefined, SUCCES, sem(100)))   // răspunsul ajunge la instanța veche
    expect(rezultatIncheiat(nou.get(101))?.rezultat?.alimentare_id).toBe(901)
  })

  it('expirare: exact 12 ore = încă valabilă; +1 ms = expirată (cheie nouă, intrarea scoasă); ora din viitor peste fereastră = expirată', () => {
    const st = stocareFalsa(), ceas = { t: T0 }, r = registru(st, ceas)
    const k = trimite(r, sem(100), 100)
    r.set(101, terminaTrimiterea(r.get(101), k, 'ok', undefined, SUCCES, sem(100)))
    ceas.t = T0 + EXPIRARE_MS
    expect(registru(st, ceas).get(101)?.cheie).toBe(k)
    ceas.t = T0 + EXPIRARE_MS + 1
    expect(registru(st, ceas).get(101)).toBe(null)
    expect(st.m.size).toBe(0)
    expect(citesteIntrarea(JSON.stringify({ v: 1, utilaj: '101', sursa: 'oscar', cheie: K1, semnatura: null, inZbor: 0, nesigur: true, incheiata: false,
      rezultat: null, mesaj: null, trimise: {}, alte: [], creat: T0, ora: T0 }), 101, T0 - EXPIRARE_MS - 1)).toBe('expirat')
  })

  it('intrare coruptă (JSON stricat, câmp de alt tip, câmp în plus în rezultat, rezultat pe cheie neîncheiată) → ignorată și scoasă, fără excepții', () => {
    const bun = { v: 1, utilaj: '101', sursa: 'oscar', cheie: K1, semnatura: null, inZbor: 0, nesigur: true, incheiata: false,
      rezultat: null, mesaj: null, trimise: {}, alte: [], creat: T0, ora: T0 }
    expect(citesteIntrarea(JSON.stringify(bun), 101, T0)).toMatchObject({ stare: { cheie: K1, nesigur: true } })
    const stricate = ['{nu e json', 'null', '[]', JSON.stringify({ ...bun, v: 2 }), JSON.stringify({ ...bun, utilaj: '102' }),
      JSON.stringify({ ...bun, cheie: 'K1' }), JSON.stringify({ ...bun, inZbor: -1 }), JSON.stringify({ ...bun, nesigur: 'da' }),
      JSON.stringify({ ...bun, trimise: { '[101,4,100]': 100 } }), JSON.stringify({ ...bun, trimise: { [K1]: '100' } }),
      JSON.stringify({ ...bun, alte: ['x'] }), JSON.stringify({ ...bun, rezultat: { success: true, alimentare_id: 5 } }),
      JSON.stringify({ ...bun, incheiata: true, rezultat: { success: true, alimentare_id: 5, sofer_nume: 'X' } }),
      JSON.stringify({ ...bun, ora: 'acum' })]
    for (const s of stricate) {
      expect(citesteIntrarea(s, 101, T0)).toBe('corupt')
      const st = stocareFalsa(); st.m.set(PREFIX_CHEIE + '101', s)
      const r = registru(st)
      expect(r.get(101)).toBe(null)                           // ca azi: nicio stare → la trimitere cheie nouă
      expect(st.m.has(PREFIX_CHEIE + '101')).toBe(false)
    }
    // coruptă după o scriere a acestei instanțe → rămâne memoria paginii (comportamentul de dinainte)
    const st = stocareFalsa(), r = registru(st)
    const k = trimite(r, sem(100), 100)
    st.m.set(PREFIX_CHEIE + '101', '{stricat')
    expect(r.get(101)?.cheie).toBe(k)
  })

  it('localStorage indisponibil / plin / ștergere blocată → memoria paginii, fără excepții', () => {
    expect(stocareLocala(undefined)).toBe(null)
    expect(stocareLocala({ get localStorage() { throw new Error('SecurityError') } })).toBe(null)
    const plina = stocareFalsa(); plina.stricaScrierea = true
    expect(stocareLocala({ localStorage: plina })).toBe(null)
    // fără stocare: Map-ul de dinainte
    const fara = creeazaRegistruChei({ stocare: null })
    const k = trimite(fara, sem(100), 100)
    expect(cheiaCererii(fara.get(101), sem(90)).cheie).toBe(k)
    fara.delete(101)
    expect(fara.get(101)).toBe(null)
    // scrierea pică după o intrare bună: memoria devine sursa; starea ține cheia → intrarea veche (aceeași cheie, ținută) RĂMÂNE pentru
    // celelalte instanțe (r9b); o stare care nu mai ține nimic → intrarea veche se scoate
    const st = stocareFalsa(), r = registru(st)
    const k2 = trimite(r, sem(100), 100)
    st.stricaScrierea = true
    expect(() => r.set(101, terminaTrimiterea(r.get(101), k2, 'ok', undefined, SUCCES, sem(100)))).not.toThrow()
    expect(st.m.size).toBe(1)
    expect(rezultatIncheiat(r.get(101))?.rezultat?.alimentare_id).toBe(901)
    expect(cheiaCererii(registru(st).get(101), sem(100)).cheie).toBe(k2)
    const st4 = stocareFalsa(), r4 = registru(st4)
    const k4 = trimite(r4, sem(100), 100)
    st4.stricaScrierea = true
    r4.set(101, terminaTrimiterea(r4.get(101), k4, 'refuz', 'STOC_INSUFICIENT', { error: 'x' }, sem(100)))   // refuz sigur: nu mai ține
    expect(st4.m.size).toBe(0)
    // ștergerea pică: în această instanță cheia e totuși uitată (decizia omului), fără excepții
    const st2 = stocareFalsa(), r2 = registru(st2)
    const k3 = trimite(r2, sem(100), 100)
    r2.set(101, terminaTrimiterea(r2.get(101), k3, 'ok', undefined, SUCCES, sem(100)))
    st2.stricaStergerea = true
    expect(() => r2.delete(101)).not.toThrow()
    expect(r2.get(101)).toBe(null)
  })

  it(`curățare: expirate / corupte se scot; peste ${MAX_INTRARI} utilaje se scot doar cele mai vechi care NU mai țin o cheie`, () => {
    const st = stocareFalsa(), ceas = { t: T0 }
    st.m.set(PREFIX_CHEIE + '7', '{stricat')
    st.m.set('alt.modul', 'neatins')
    // stări care nu mai țin nimic (doar refuzuri sigure): după reîncărcare dau oricum cheie nouă
    for (let i = 0; i < MAX_INTRARI + 5; i++) {
      ceas.t = T0 + i
      registru(st, ceas).set(1000 + i, cheiaCererii(null, sem(i + 1)).stare)
    }
    const ale = [...st.m.keys()].filter(k => k.startsWith(PREFIX_CHEIE))
    expect(ale).toHaveLength(MAX_INTRARI)
    expect(ale).not.toContain(PREFIX_CHEIE + '7')
    expect(ale).not.toContain(PREFIX_CHEIE + '1000')
    expect(ale).toContain(PREFIX_CHEIE + String(1000 + MAX_INTRARI + 4))
    expect(st.m.get('alt.modul')).toBe('neatins')
    ceas.t = T0 + EXPIRARE_MS + 10_000
    registru(st, ceas).set(5, cheiaCererii(null, sem(1)).stare)
    expect([...st.m.keys()].filter(k => k.startsWith(PREFIX_CHEIE))).toEqual([PREFIX_CHEIE + '5'])
  })

  it('r9b (Jakarinos r9 #1): succes pe 101, apoi scrieri pe alte 60 de utilaje (în zbor) → 101 tot încheiată, retrimiterea NU dă K2', () => {
    const st = stocareFalsa(), ceas = { t: T0 }, r = registru(st, ceas)
    const k = trimite(r, sem(100), 100)
    r.set(101, terminaTrimiterea(r.get(101), k, 'ok', undefined, SUCCES, sem(100)))
    for (let i = 0; i < 60; i++) {
      ceas.t = T0 + 1 + i
      const alt = registru(st, ceas)
      const c = cheiaCererii(null, sem(i + 1))
      alt.set(2000 + i, incepeTrimiterea(c.stare, { semnatura: sem(i + 1), litri: i + 1 }))
    }
    expect(st.m.has(PREFIX_CHEIE + '101')).toBe(true)
    expect(cheiaCererii(r.get(101), sem(100)).cheie).toBe(k)
    expect(cheiaCererii(registru(st, ceas).get(101), sem(100)).cheie).toBe(k)
    expect(rezultatIncheiat(r.get(101))).not.toBe(null)
  })

  it('r9b (Jakarinos r9 #2): răspuns pierdut → intrarea se corupe → ORICÂTE citiri în aceeași instanță dau tot K1', () => {
    const st = stocareFalsa(), r = registru(st)
    const k = trimite(r, sem(100), 100)
    r.set(101, terminaTrimiterea(r.get(101), k, 'necunoscut', undefined, null, sem(100)))
    st.m.set(PREFIX_CHEIE + '101', '{stricat')
    for (let i = 0; i < 3; i++) expect(cheiaCererii(r.get(101), sem(100)).cheie).toBe(k)
    // retrimiterea (ca doSubmit: get → set → get după răspuns) rămâne pe K1 și repune intrarea pe telefon
    expect(trimite(r, sem(100), 100)).toBe(k)
    expect(cheiaCererii(r.get(101), sem(90)).cheie).toBe(k)
    expect(cheiaCererii(registru(st).get(101), sem(100)).cheie).toBe(k)
  })

  it('r9b (Jakarinos r9 #3): 300 de reîncărcări + retrimiteri ale aceleiași alimentări → tot K1; lista de pe telefon nu crește', () => {
    const st = stocareFalsa()
    const r0 = registru(st)
    const k = trimite(r0, sem(100), 100)
    r0.set(101, terminaTrimiterea(r0.get(101), k, 'necunoscut', undefined, null, sem(100)))
    for (let i = 0; i < 300; i++) {
      const r = registru(st)                                    // pagină nouă: jeton nou pentru aceeași semnătură
      expect(trimite(r, sem(i % 2 ? 100 : 90), i % 2 ? 100 : 90)).toBe(k)
      r.set(101, terminaTrimiterea(r.get(101), k, 'necunoscut', undefined, null, sem(i % 2 ? 100 : 90)))
    }
    const o = JSON.parse(st.m.get(PREFIX_CHEIE + '101'))
    expect(o.cheie).toBe(k)
    expect(Object.keys(o.trimise).length).toBeLessThanOrEqual(4)
    expect([...new Set(Object.values(o.trimise))].sort((a, b) => a - b)).toEqual([90, 100])
    // un CERERE_ALTA după toate acestea: „posibile” complete, nimic pierdut
    const r = registru(st)
    trimite(r, sem(100), 100)
    r.set(101, terminaTrimiterea(r.get(101), k, 'refuz', 'CERERE_ALTA', { error: 'A', cod: 'CERERE_ALTA' }, sem(100)))
    expect(rezultatIncheiat(registru(st).get(101))).toMatchObject({ sigur: null })
    expect([...rezultatIncheiat(registru(st).get(101)).posibile].sort((a, b) => a - b)).toEqual([90, 100])
  })

  it('r9b: comasarea jetoanelor străine păstrează exact „posibile” / „sigur” / „probabil”', () => {
    const J = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    const st = stocareFalsa()
    const stare = { cheie: K1, semnatura: J(1), inZbor: 0, nesigur: false, incheiata: true, rezultat: null, mesaj: 'A',
      trimise: { [J(1)]: 100, [J(2)]: 100, [J(3)]: 90, [J(4)]: 90, [J(5)]: 80 }, alte: [J(3), J(4), J(5)] }
    const inainte = rezultatIncheiat(stare)
    registru(st).set(101, stare)
    const o = JSON.parse(st.m.get(PREFIX_CHEIE + '101'))
    expect(Object.keys(o.trimise)).toHaveLength(3)
    const dupa = rezultatIncheiat(registru(st).get(101))
    expect(dupa).toMatchObject({ posibile: inainte.posibile, sigur: inainte.sigur, probabil: inainte.probabil })
    expect(inainte).toMatchObject({ posibile: [100, 90, 80], sigur: null, probabil: 100 })
  })
})
