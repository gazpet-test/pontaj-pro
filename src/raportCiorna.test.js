// Regulile ciornei raportului zilnic de pe telefon (src/raportCiorna.js), fără DOM: valorile așteptate sunt scrise de mână (L25).
// Review r7 (Jakarinos, P1 cantitățile): ciorna e PARȚIALĂ — doar câmpurile atinse (diferite de server), aplicată PESTE ce e pe server;
// marcajul „cantități necitite” păstrează cantitățile din ciorna veche neatinse.
import { describe, it, expect } from 'vitest'
import { cheiaCiorna, citesteCiorna, scrieCiorna, stergeCiorna, curataCiorneVechi, continutCiorna, continutComplet, diferentaCiorna, aplicaPeste, cuprinsaIn,
  areContinut, egalCiorna, deciziaCiorna, etichetaMoment, PREFIX_CIORNA } from './raportCiorna.js'

// localStorage fals: aceeași interfață (getItem / setItem / removeItem / key / length); `plin` = setItem aruncă (cota depășită)
function storageFals({ plin = false } = {}) {
  const m = new Map()
  return {
    get length() { return m.size }, key: i => [...m.keys()][i] ?? null,
    getItem: k => (m.has(k) ? m.get(k) : null), removeItem: k => { m.delete(k) },
    setItem: (k, v) => { if (plin) throw new Error('QuotaExceededError'); m.set(k, String(v)) }, _m: m,
  }
}
const UID = '00000000-0000-4000-8000-0000000000aa'
// ce e pe server: raport cu 120 m pe activitatea 12, obiectul 5
const B120 = [{ unitateId: 5, valori: { 12: '120' }, toate: false }]
const B160 = [{ unitateId: 5, valori: { 12: '160' }, toate: false }]
const SERVER = { lucrari: 'săpătură', masini: '', probleme: '', subcontractori: '', aprovizionare: '', planMaine: '', blocuri: B120 }
const T0 = Date.parse('2026-12-26T16:42:00Z')   // 18:42 ora României (iarnă, UTC+2)

describe('ciorna raportului zilnic (/m)', () => {
  it('cheia = cont + lucrare + zi (textul unei lucrări nu ajunge pe alta — T10)', () => {
    expect(cheiaCiorna(UID, 7, '2026-12-26')).toBe(`${PREFIX_CIORNA}${UID}|7|2026-12-26`)
    expect(cheiaCiorna(UID, 8, '2026-12-26')).not.toBe(cheiaCiorna(UID, 7, '2026-12-26'))
    expect(cheiaCiorna(UID, 7, '2026-12-25')).not.toBe(cheiaCiorna(UID, 7, '2026-12-26'))
  })

  it('forma parțială: doar câmpurile prezente, cu tipuri sigure; personalul lipsește; marcajul doar dacă e true', () => {
    expect(continutCiorna({ lucrari: 'x', personal: { sudori: 2 } })).toEqual({ lucrari: 'x' })
    expect(continutCiorna({ lucrari: 42, blocuri: [null, { unitateId: '', valori: null }, { unitateId: '5', valori: { 12: 30, 13: '' }, toate: 'da' }] }))
      .toEqual({ lucrari: '', blocuri: [{ unitateId: null, valori: {}, toate: false }, { unitateId: 5, valori: { 12: '30' }, toate: false }] })
    expect(continutCiorna({ cantitatiNecitite: true, planMaine: 'p' })).toEqual({ planMaine: 'p', cantitatiNecitite: true })
    expect(continutCiorna({ cantitatiNecitite: 'true' })).toEqual({})
    expect(continutCiorna(null)).toEqual({})
    expect(areContinut({})).toBe(false); expect(areContinut({ cantitatiNecitite: true })).toBe(false); expect(areContinut({ masini: '' })).toBe(true)
    // forma completă: toate câmpurile, lipsă = gol
    expect(continutComplet({ lucrari: 'x' })).toEqual({ lucrari: 'x', masini: '', probleme: '', subcontractori: '', aprovizionare: '', planMaine: '', blocuri: [] })
  })

  it('diferența față de server = doar ce a atins omul; readus la valoarea serverului = iese din ciornă', () => {
    expect(diferentaCiorna(SERVER, SERVER)).toEqual({})
    expect(diferentaCiorna({ ...SERVER, probleme: 'ploaie' }, SERVER)).toEqual({ probleme: 'ploaie' })
    expect(diferentaCiorna({ ...SERVER, lucrari: '' }, SERVER)).toEqual({ lucrari: '' })                 // golirea unui text salvat E o atingere
    expect(diferentaCiorna({ ...SERVER, blocuri: B160 }, SERVER)).toEqual({ blocuri: B160 })
    // valorile goale din cantități nu contează
    expect(diferentaCiorna({ ...SERVER, blocuri: [{ unitateId: 5, valori: { 12: '120', 13: '' }, toate: false }] }, SERVER)).toEqual({})
  })

  it('cantități necitite: blocurile curente NU intră (ecranul nu le are), cele din ciorna veche se păstrează, marcajul se pune', () => {
    // ecranul fără cantități (bloc gol) + text modificat: NU acoperă cei 120 m de pe server
    const d = diferentaCiorna({ ...SERVER, probleme: 'ploaie', blocuri: [{ unitateId: null, valori: {}, toate: false }] }, { ...SERVER, blocuri: [] }, { cantitatiNecitite: true })
    expect(d).toEqual({ probleme: 'ploaie', cantitatiNecitite: true })
    // ciorna veche avea 160 m: rămân în ciornă neatinse
    expect(diferentaCiorna({ ...SERVER, blocuri: [] }, { ...SERVER, blocuri: [] }, { cantitatiNecitite: true, blocuriPastrate: B160 })).toEqual({ blocuri: B160, cantitatiNecitite: true })
    // fără marcaj, aceeași situație ar fi scris blocuri goale (asta era P1)
    expect(diferentaCiorna({ ...SERVER, blocuri: [] }, SERVER)).toEqual({ blocuri: [] })
  })

  it('aplicată peste server: ce nu e în ciornă rămâne ce e salvat (120 m), ce e în ciornă trece deasupra', () => {
    expect(aplicaPeste(SERVER, { probleme: 'ploaie', cantitatiNecitite: true })).toEqual({ ...SERVER, probleme: 'ploaie' })
    expect(aplicaPeste(SERVER, { blocuri: B160 })).toEqual({ ...SERVER, blocuri: B160 })
    expect(aplicaPeste(SERVER, {})).toEqual(SERVER)
    expect(aplicaPeste({ lucrari: 'a' }, { lucrari: '' })).toEqual({ ...continutComplet({}), lucrari: '' })
  })

  it('cuprinsă în ce s-a trimis: fiecare câmp al ciornei = valoarea trimisă (ștergerea după salvare se face doar atunci)', () => {
    const trimis = { ...SERVER, probleme: 'ploaie', blocuri: B160 }
    expect(cuprinsaIn({ probleme: 'ploaie' }, trimis)).toBe(true)
    expect(cuprinsaIn({ probleme: 'ploaie', blocuri: B160 }, trimis)).toBe(true)
    expect(cuprinsaIn({ blocuri: B120 }, trimis)).toBe(false)                    // cantitatea din ciornă nu e cea trimisă
    expect(cuprinsaIn({ probleme: 'ploaie torențială' }, trimis)).toBe(false)
    expect(cuprinsaIn({}, trimis)).toBe(true)
  })

  it('se scrie necondiționat, cu versiunea raportului; se citește înapoi în forma parțială, cu momentul și versiunea', () => {
    const st = storageFals(), k = cheiaCiorna(UID, 7, '2026-12-26')
    expect(scrieCiorna(st, k, { lucrari: 'săpătură 120 m', personal: { sudori: 9 }, blocuri: [{ unitateId: '5', valori: { 12: '30', 13: '' }, toate: false }] }, 3, T0)).toBe('scris')
    expect(citesteCiorna(st, k)).toEqual({ la: T0, versiune: 3, continut: { lucrari: 'săpătură 120 m', blocuri: [{ unitateId: 5, valori: { 12: '30' }, toate: false }] } })
    // goală (nimic atins) se scrie TOT (ecranul decide dacă o face; ștergerea e doar a omului / la salvare confirmată)
    expect(scrieCiorna(st, k, {}, 3, T0 + 1)).toBe('scris')
    expect(citesteCiorna(st, k)).toEqual({ la: T0 + 1, versiune: 3, continut: {} })
    expect(stergeCiorna(st, k)).toBe(true)
    expect(st.length).toBe(0)
    // fără versiune validă nu se scrie (ciorna ar fi de neverificat la redeschidere)
    expect(scrieCiorna(st, k, { lucrari: 'a' }, null, T0)).toBe('fara'); expect(scrieCiorna(st, k, { lucrari: 'a' }, -1, T0)).toBe('fara'); expect(scrieCiorna(st, k, { lucrari: 'a' }, 1.5, T0)).toBe('fara')
    expect(st.length).toBe(0)
  })

  it('decizia la deschidere: fără ciornă = nimic; goală sau fără efect peste server = identica (rămâne); aceeași versiune = se aplică; altă versiune = omul alege', () => {
    const c = (continut, versiune) => ({ la: T0, versiune, continut: continutCiorna(continut) })
    expect(deciziaCiorna(null, SERVER, 3)).toBe('nimic')
    expect(deciziaCiorna(c({}, 3), SERVER, 3)).toBe('identica')
    expect(deciziaCiorna(c({ cantitatiNecitite: true }, 1), SERVER, 3)).toBe('identica')
    expect(deciziaCiorna(c({ lucrari: 'săpătură' }, 1), SERVER, 3)).toBe('identica')          // același text ca serverul → la fel indiferent de versiune
    expect(deciziaCiorna(c({ lucrari: 'TEXT A' }, 3), SERVER, 3)).toBe('aplica')
    expect(deciziaCiorna(c({ blocuri: B160 }, 3), SERVER, 3)).toBe('aplica')
    expect(deciziaCiorna(c({ blocuri: B120 }, 3), SERVER, 3)).toBe('identica')                 // 120 m = ce e pe server
    expect(deciziaCiorna(c({ lucrari: 'TEXT A' }, 3), SERVER, 4)).toBe('veche')                  // colegul a salvat versiunea 4 între timp (P1)
    expect(deciziaCiorna(c({ lucrari: 'TEXT A' }, 0), SERVER, 1)).toBe('veche')                  // raport nou făcut între timp de pe alt telefon
    expect(deciziaCiorna(c({ lucrari: 'TEXT A' }, 4), SERVER, 3)).toBe('veche')                  // nici „mai nouă” nu se aplică singură
  })

  it('egalitatea a două ciorne: aceleași câmpuri și valori; valorile goale din cantități și câmpurile străine nu contează; marcajul contează', () => {
    expect(egalCiorna({ blocuri: [{ unitateId: 5, valori: { 9: '' }, toate: false }] }, { blocuri: [{ unitateId: 5, valori: {}, toate: false }] })).toBe(true)
    expect(egalCiorna({ blocuri: [{ unitateId: 5, valori: { 9: '1' }, toate: false }] }, { blocuri: [{ unitateId: 5, valori: {}, toate: false }] })).toBe(false)
    expect(egalCiorna({ lucrari: 'x', personal: { sudori: 3 } }, { lucrari: 'x' })).toBe(true)
    expect(egalCiorna({ lucrari: 'x' }, { lucrari: 'x', masini: '' })).toBe(false)             // „masini atins (golit)” ≠ „masini neatins”
    expect(egalCiorna({ lucrari: 'x', cantitatiNecitite: true }, { lucrari: 'x' })).toBe(false)
  })

  it('ciornă stricată (JSON invalid / fără moment / fără versiune / fără conținut) = lipsă și se șterge; fără storage = lipsă', () => {
    const st = storageFals(), k = cheiaCiorna(UID, 7, '2026-12-26')
    st.setItem(k, '{nu e json')
    expect(citesteCiorna(st, k)).toBeNull(); expect(st.getItem(k)).toBeNull()
    st.setItem(k, JSON.stringify({ continut: { lucrari: 'x' } }))
    expect(citesteCiorna(st, k)).toBeNull(); expect(st.getItem(k)).toBeNull()
    st.setItem(k, JSON.stringify({ la: T0, continut: { lucrari: 'x' } }))          // forma veche, fără versiune: nu se poate judeca → aruncată
    expect(citesteCiorna(st, k)).toBeNull(); expect(st.getItem(k)).toBeNull()
    st.setItem(k, JSON.stringify({ la: T0, versiune: 3, continut: 'text' }))
    expect(citesteCiorna(st, k)).toBeNull()
    expect(citesteCiorna(null, k)).toBeNull()
    expect(scrieCiorna(null, k, { lucrari: 'a' }, 3, T0)).toBe('fara')
    expect(stergeCiorna(null, k)).toBe(false)
  })

  it('storage plin (setItem aruncă) = „fara”, fără excepție spre ecran', () => {
    const st = storageFals({ plin: true })
    expect(scrieCiorna(st, cheiaCiorna(UID, 7, '2026-12-26'), { lucrari: 'a' }, 3, T0)).toBe('fara')
  })

  it('curățenia: ciornele mai vechi de 14 zile și cele fără moment dispar; restul și cheile străine rămân', () => {
    const st = storageFals()
    st.setItem(cheiaCiorna(UID, 1, '2026-12-10'), JSON.stringify({ la: T0 - 15 * 86400000, versiune: 1, continut: { lucrari: 'veche' } }))
    st.setItem(cheiaCiorna(UID, 2, '2026-12-25'), JSON.stringify({ la: T0 - 86400000, versiune: 1, continut: { lucrari: 'nouă' } }))
    st.setItem(cheiaCiorna(UID, 3, '2026-12-25'), 'stricată')
    st.setItem('alt_modul|x', JSON.stringify({ la: 1 }))
    expect(curataCiorneVechi(st, T0)).toBe(2)
    expect([...st._m.keys()].sort()).toEqual([cheiaCiorna(UID, 2, '2026-12-25'), 'alt_modul|x'].sort())
    expect(curataCiorneVechi(null, T0)).toBe(0)
  })

  it('eticheta momentului: ora României; cu ziua când nu e azi', () => {
    expect(etichetaMoment(T0, T0 + 3600000)).toBe('18:42')
    expect(etichetaMoment(T0, T0 + 86400000)).toBe('26.12 18:42')
    // 23:30 UTC = 01:30 a doua zi în România: „azi” se judecă în ora României, nu UTC
    const t1 = Date.parse('2026-12-26T23:30:00Z')
    expect(etichetaMoment(t1, t1 + 60000)).toBe('01:30')
  })
})
