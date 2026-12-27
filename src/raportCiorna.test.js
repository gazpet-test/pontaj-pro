// Regulile ciornei raportului zilnic de pe telefon (src/raportCiorna.js), fără DOM: valorile așteptate sunt scrise de mână (L25).
import { describe, it, expect } from 'vitest'
import { cheiaCiorna, citesteCiorna, scrieCiorna, stergeCiorna, curataCiorneVechi, continutCiorna, egalCiorna, deciziaCiorna, etichetaMoment, PREFIX_CIORNA } from './raportCiorna.js'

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
const BAZA = { lucrari: '', masini: '', probleme: '', subcontractori: '', aprovizionare: '', planMaine: '', blocuri: [{ unitateId: 5, valori: {}, toate: false }] }
const T0 = Date.parse('2026-12-26T16:42:00Z')   // 18:42 ora României (iarnă, UTC+2)

describe('ciorna raportului zilnic (/m)', () => {
  it('cheia = cont + lucrare + zi (textul unei lucrări nu ajunge pe alta — T10)', () => {
    expect(cheiaCiorna(UID, 7, '2026-12-26')).toBe(`${PREFIX_CIORNA}${UID}|7|2026-12-26`)
    expect(cheiaCiorna(UID, 8, '2026-12-26')).not.toBe(cheiaCiorna(UID, 7, '2026-12-26'))
    expect(cheiaCiorna(UID, 7, '2026-12-25')).not.toBe(cheiaCiorna(UID, 7, '2026-12-26'))
  })

  it('se scrie necondiționat, cu versiunea raportului; se citește înapoi în forma canonică, cu momentul și versiunea', () => {
    const st = storageFals(), k = cheiaCiorna(UID, 7, '2026-12-26')
    const scris = { ...BAZA, lucrari: 'săpătură 120 m', personal: { sudori: 9 }, blocuri: [{ unitateId: '5', valori: { 12: '30', 13: '' }, toate: false }] }
    expect(scrieCiorna(st, k, scris, 3, T0)).toBe('scris')
    // personalul NU intră în ciornă (vine mereu din pontaj / raportul salvat)
    expect(citesteCiorna(st, k)).toEqual({ la: T0, versiune: 3, continut: { ...BAZA, lucrari: 'săpătură 120 m', blocuri: [{ unitateId: 5, valori: { 12: '30' }, toate: false }] } })
    // egal cu ce e pe server se scrie TOT (ecranul decide dacă o face; ștergerea e doar a omului / la recitire identică / la salvare confirmată)
    expect(scrieCiorna(st, k, BAZA, 3, T0 + 1)).toBe('scris')
    expect(citesteCiorna(st, k)).toEqual({ la: T0 + 1, versiune: 3, continut: BAZA })
    expect(stergeCiorna(st, k)).toBe(true)
    expect(st.length).toBe(0)
    // fără versiune validă nu se scrie (ciorna ar fi de neverificat la redeschidere)
    expect(scrieCiorna(st, k, scris, null, T0)).toBe('fara'); expect(scrieCiorna(st, k, scris, -1, T0)).toBe('fara'); expect(scrieCiorna(st, k, scris, 1.5, T0)).toBe('fara')
    expect(st.length).toBe(0)
  })

  it('decizia la deschidere: fără ciornă = nimic; identică cu serverul = nimic de aplicat (rămâne); aceeași versiune = se aplică; altă versiune = omul alege', () => {
    const c = (lucrari, versiune) => ({ la: T0, versiune, continut: continutCiorna({ ...BAZA, lucrari }) })
    expect(deciziaCiorna(null, BAZA, 3)).toBe('nimic')
    expect(deciziaCiorna(c('', 3), BAZA, 3)).toBe('identica')                     // recitit identic de pe server: nu se aplică, dar nici nu se șterge
    expect(deciziaCiorna(c('', 1), BAZA, 3)).toBe('identica')                     // identic → la fel indiferent de versiune
    expect(deciziaCiorna(c('TEXT A', 3), BAZA, 3)).toBe('aplica')
    expect(deciziaCiorna(c('TEXT A', 3), BAZA, 4)).toBe('veche')                  // colegul a salvat versiunea 4 între timp (P1)
    expect(deciziaCiorna(c('TEXT A', 0), BAZA, 1)).toBe('veche')                  // raport nou făcut între timp de pe alt telefon
    expect(deciziaCiorna(c('TEXT A', 4), BAZA, 3)).toBe('veche')                  // nici „mai nouă” nu se aplică singură
  })

  it('egalitatea nu depinde de valorile goale din cantități, nici de câmpurile care nu intră în ciornă', () => {
    expect(egalCiorna({ ...BAZA, blocuri: [{ unitateId: 5, valori: { 9: '' }, toate: false }] }, BAZA)).toBe(true)
    expect(egalCiorna({ ...BAZA, blocuri: [{ unitateId: 5, valori: { 9: '1' }, toate: false }] }, BAZA)).toBe(false)
    expect(egalCiorna({ ...BAZA, personal: { sudori: 3 } }, BAZA)).toBe(true)
    expect(egalCiorna({ ...BAZA, lucrari: 'x' }, BAZA)).toBe(false)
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
    expect(scrieCiorna(null, k, { ...BAZA, lucrari: 'a' }, 3, T0)).toBe('fara')
    expect(stergeCiorna(null, k)).toBe(false)
  })

  it('storage plin (setItem aruncă) = „fara”, fără excepție spre ecran', () => {
    const st = storageFals({ plin: true })
    expect(scrieCiorna(st, cheiaCiorna(UID, 7, '2026-12-26'), { ...BAZA, lucrari: 'a' }, 3, T0)).toBe('fara')
  })

  it('continutCiorna: tipuri sigure (textul non-string = gol, blocuri invalide aruncate, personalul lipsește)', () => {
    expect(continutCiorna({ lucrari: 42, personal: { sudori: 2 }, blocuri: [null, { unitateId: '', valori: null }] }))
      .toEqual({ lucrari: '', masini: '', probleme: '', subcontractori: '', aprovizionare: '', planMaine: '', blocuri: [{ unitateId: null, valori: {}, toate: false }] })
    expect('personal' in continutCiorna(null)).toBe(false)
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
