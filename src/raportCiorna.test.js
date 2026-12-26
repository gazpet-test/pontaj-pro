// Regulile ciornei raportului zilnic de pe telefon (src/raportCiorna.js), fără DOM: valorile așteptate sunt scrise de mână (L25).
import { describe, it, expect } from 'vitest'
import { cheiaCiorna, citesteCiorna, scrieCiorna, stergeCiorna, curataCiorneVechi, continutCiorna, egalCiorna, etichetaMoment, PREFIX_CIORNA, PREFIX_TRIMIS, MINUTE_TRIMIS, cheiaTrimis, scrieTrimis, citesteTrimis, stergeTrimis, marcheazaEsuat } from './raportCiorna.js'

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
const BAZA = { lucrari: '', masini: '', probleme: '', subcontractori: '', aprovizionare: '', planMaine: '', personal: { sudori: 2, lacatusi: 0 }, blocuri: [{ unitateId: 5, valori: {}, toate: false }] }
const T0 = Date.parse('2026-12-26T16:42:00Z')   // 18:42 ora României (iarnă, UTC+2)

describe('ciorna raportului zilnic (/m)', () => {
  it('marcajul „trimis, neconfirmat”: pe cheia ciornei, cu id-ul trimiterii; expiră după 15 minute; se șterge doar de aceeași trimitere; curățat cu ciornele', () => {
    const st = storageFals(), k = cheiaCiorna(UID, 7, '2026-12-26')
    expect(cheiaTrimis(k)).toBe(`${PREFIX_TRIMIS}${UID}|7|2026-12-26`)
    expect(citesteTrimis(st, k, T0)).toBeNull()
    expect(scrieTrimis(st, k, 'cerere-1', { ...BAZA, lucrari: 'A' }, T0)).toBe(true)
    expect(citesteTrimis(st, k, T0 + 60000)).toEqual({ la: T0, id: 'cerere-1', continut: continutCiorna({ ...BAZA, lucrari: 'A' }), expirat: false, esuat: false })
    expect(citesteTrimis(st, k, T0 + MINUTE_TRIMIS * 60000 + 1).expirat).toBe(true)
    expect(stergeTrimis(st, k, 'cerere-2')).toBe(false)                      // altă trimitere (mai nouă, din alt ecran) nu e atinsă
    expect(citesteTrimis(st, k, T0)).not.toBeNull()
    expect(marcheazaEsuat(st, k, 'cerere-2')).toBe(false)                   // la fel, doar trimiterea proprie se poate marca „picată”
    expect(citesteTrimis(st, k, T0).esuat).toBe(false)
    expect(marcheazaEsuat(st, k, 'cerere-1')).toBe(true)
    expect(citesteTrimis(st, k, T0)).toMatchObject({ id: 'cerere-1', esuat: true, continut: continutCiorna({ ...BAZA, lucrari: 'A' }) })
    expect(stergeTrimis(st, k, 'cerere-1')).toBe(true)
    expect(citesteTrimis(st, k, T0)).toBeNull()
    expect(marcheazaEsuat(st, k, 'cerere-1')).toBe(false)                   // nimic de marcat
    st.setItem(cheiaTrimis(k), '{"la":1}')                                  // stricat → aruncat, nu pică
    expect(citesteTrimis(st, k, T0)).toBeNull(); expect(st.length).toBe(0)
    scrieTrimis(st, k, 'x', BAZA, T0 - 15 * 86400000)
    expect(curataCiorneVechi(st, T0)).toBe(1)
    expect(scrieTrimis(storageFals({ plin: true }), k, 'x', BAZA, T0)).toBe(false)
    expect(scrieTrimis(null, k, 'x', BAZA, T0)).toBe(false); expect(citesteTrimis(null, k)).toBeNull(); expect(stergeTrimis(null, k)).toBe(false)
  })

  it('cheia = cont + lucrare + zi (textul unei lucrări nu ajunge pe alta — T10)', () => {
    expect(cheiaCiorna(UID, 7, '2026-12-26')).toBe(`${PREFIX_CIORNA}${UID}|7|2026-12-26`)
    expect(cheiaCiorna(UID, 8, '2026-12-26')).not.toBe(cheiaCiorna(UID, 7, '2026-12-26'))
    expect(cheiaCiorna(UID, 7, '2026-12-25')).not.toBe(cheiaCiorna(UID, 7, '2026-12-26'))
  })

  it('se scrie doar când diferă de bază; egal cu baza = se șterge; se citește înapoi în forma canonică, cu momentul', () => {
    const st = storageFals(), k = cheiaCiorna(UID, 7, '2026-12-26')
    expect(scrieCiorna(st, k, BAZA, BAZA, T0)).toBe('sters')
    expect(citesteCiorna(st, k)).toBeNull()
    const scris = { ...BAZA, lucrari: 'săpătură 120 m', personal: { lacatusi: 0, sudori: 2 }, blocuri: [{ unitateId: '5', valori: { 12: '30', 13: '' }, toate: false }] }
    expect(scrieCiorna(st, k, scris, BAZA, T0)).toBe('scris')
    expect(citesteCiorna(st, k)).toEqual({ la: T0, continut: { ...BAZA, lucrari: 'săpătură 120 m', personal: { lacatusi: 0, sudori: 2 }, blocuri: [{ unitateId: 5, valori: { 12: '30' }, toate: false }] } })
    // omul șterge textul la loc → ciorna dispare
    expect(scrieCiorna(st, k, { ...scris, lucrari: '', blocuri: BAZA.blocuri }, BAZA, T0)).toBe('sters')
    expect(st.length).toBe(0)
  })

  it('egalitatea nu depinde de ordinea cheilor din personal, nici de valorile goale din cantități', () => {
    expect(egalCiorna({ ...BAZA, personal: { lacatusi: 0, sudori: 2 } }, BAZA)).toBe(true)
    expect(egalCiorna({ ...BAZA, blocuri: [{ unitateId: 5, valori: { 9: '' }, toate: false }] }, BAZA)).toBe(true)
    expect(egalCiorna({ ...BAZA, blocuri: [{ unitateId: 5, valori: { 9: '1' }, toate: false }] }, BAZA)).toBe(false)
    expect(egalCiorna({ ...BAZA, personal: { sudori: 3, lacatusi: 0 } }, BAZA)).toBe(false)
  })

  it('ciornă stricată (JSON invalid / fără moment / fără conținut) = lipsă și se șterge; fără storage = lipsă', () => {
    const st = storageFals(), k = cheiaCiorna(UID, 7, '2026-12-26')
    st.setItem(k, '{nu e json')
    expect(citesteCiorna(st, k)).toBeNull(); expect(st.getItem(k)).toBeNull()
    st.setItem(k, JSON.stringify({ continut: { lucrari: 'x' } }))
    expect(citesteCiorna(st, k)).toBeNull(); expect(st.getItem(k)).toBeNull()
    st.setItem(k, JSON.stringify({ la: T0, continut: 'text' }))
    expect(citesteCiorna(st, k)).toBeNull()
    expect(citesteCiorna(null, k)).toBeNull()
    expect(scrieCiorna(null, k, { ...BAZA, lucrari: 'a' }, BAZA, T0)).toBe('fara')
    expect(stergeCiorna(null, k)).toBe(false)
  })

  it('storage plin (setItem aruncă) = „fara”, fără excepție spre ecran', () => {
    const st = storageFals({ plin: true })
    expect(scrieCiorna(st, cheiaCiorna(UID, 7, '2026-12-26'), { ...BAZA, lucrari: 'a' }, BAZA, T0)).toBe('fara')
  })

  it('continutCiorna: tipuri sigure (textul non-string = gol, cifre negative / non-numere = 0, blocuri invalide aruncate)', () => {
    expect(continutCiorna({ lucrari: 42, personal: { sudori: -1, lacatusi: 'x', operatori: 2.5, soferi: '3' }, blocuri: [null, { unitateId: '', valori: null }] }))
      .toEqual({ lucrari: '', masini: '', probleme: '', subcontractori: '', aprovizionare: '', planMaine: '', personal: { lacatusi: 0, operatori: 0, soferi: 3, sudori: 0 }, blocuri: [{ unitateId: null, valori: {}, toate: false }] })
    expect(continutCiorna(null).personal).toBeNull()
  })

  it('curățenia: ciornele mai vechi de 14 zile și cele fără moment dispar; restul și cheile străine rămân', () => {
    const st = storageFals()
    st.setItem(cheiaCiorna(UID, 1, '2026-12-10'), JSON.stringify({ la: T0 - 15 * 86400000, continut: { lucrari: 'veche' } }))
    st.setItem(cheiaCiorna(UID, 2, '2026-12-25'), JSON.stringify({ la: T0 - 86400000, continut: { lucrari: 'nouă' } }))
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
