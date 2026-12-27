// Regulile ciornei raportului zilnic de pe telefon (src/raportCiorna.js), fără DOM: valorile așteptate sunt scrise de mână (L25).
// Review r7 (Jakarinos, P1 cantitățile): ciorna e PARȚIALĂ — doar câmpurile atinse (diferite de server), aplicată PESTE ce e pe server;
// cantitățile PE CELULĂ (obiect × activitate; r7 r1: o activitate nouă pe server nu dispare); marcajul „cantități necitite” păstrează
// cantitățile din ciorna veche neatinse.
import { describe, it, expect } from 'vitest'
import { cheiaCiorna, citesteCiorna, scrieCiorna, stergeCiorna, curataCiorneVechi, continutCiorna, continutComplet, diferentaCiorna, aplicaPeste, cuprinsaIn,
  areContinut, egalCiorna, deciziaCiorna, etichetaMoment, celuleCantitati, blocuriDinCantitati, cheiaCelula, PREFIX_CIORNA } from './raportCiorna.js'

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
// ce e pe server: raport cu 120 m pe activitatea 12, obiectul 5 (forma ecranului = blocuri; forma canonică = celule)
const B120 = [{ unitateId: 5, valori: { 12: '120' }, toate: false }]
const B160 = [{ unitateId: 5, valori: { 12: '160' }, toate: false }]
const C120 = { '5:12': '120' }, C160 = { '5:12': '160' }
const SERVER = { lucrari: 'săpătură', masini: '', probleme: '', subcontractori: '', aprovizionare: '', planMaine: '', blocuri: B120 }
const SERVER_C = { ...SERVER, blocuri: undefined, cantitati: C120 }
const T0 = Date.parse('2026-12-26T16:42:00Z')   // 18:42 ora României (iarnă, UTC+2)

describe('ciorna raportului zilnic (/m)', () => {
  it('cheia = cont + lucrare + zi (textul unei lucrări nu ajunge pe alta — T10)', () => {
    expect(cheiaCiorna(UID, 7, '2026-12-26')).toBe(`${PREFIX_CIORNA}${UID}|7|2026-12-26`)
    expect(cheiaCiorna(UID, 8, '2026-12-26')).not.toBe(cheiaCiorna(UID, 7, '2026-12-26'))
    expect(cheiaCiorna(UID, 7, '2026-12-25')).not.toBe(cheiaCiorna(UID, 7, '2026-12-26'))
  })

  it('celulele: cheie „obiect:activitate” („-” fără obiect), doar valorile nevide; înapoi în blocuri, un bloc pe obiect', () => {
    expect(cheiaCelula(null, 12)).toBe('-:12'); expect(cheiaCelula('5', '12')).toBe('5:12'); expect(cheiaCelula('', 12)).toBe('-:12')
    expect(celuleCantitati([null, { unitateId: '', valori: null }, { unitateId: '5', valori: { 12: 30, 13: '' } }, { unitateId: null, valori: { 12: '7' } }])).toEqual({ '5:12': '30', '-:12': '7' })
    expect(blocuriDinCantitati({ '5:12': '30', '5:13': '2', '-:12': '7', '5:14': '' })).toEqual([{ unitateId: 5, valori: { 12: '30', 13: '2' }, toate: false }, { unitateId: null, valori: { 12: '7' }, toate: false }])
    expect(blocuriDinCantitati({ 'x:1': '3', '5': '3' })).toEqual([])   // chei stricate = ignorate
  })

  it('forma parțială: doar câmpurile prezente, cu tipuri sigure; personalul lipsește; marcajul doar dacă e true', () => {
    expect(continutCiorna({ lucrari: 'x', personal: { sudori: 2 } })).toEqual({ lucrari: 'x' })
    expect(continutCiorna({ lucrari: 42, blocuri: [null, { unitateId: '', valori: null }, { unitateId: '5', valori: { 12: 30, 13: '' }, toate: 'da' }] }))
      .toEqual({ lucrari: '', cantitati: { '5:12': '30' } })
    expect(continutCiorna({ cantitati: { '5:12': '30', '-:9': '', 'rau': '1' } })).toEqual({ cantitati: { '5:12': '30', '-:9': '' } })   // „” = golită de om, rămâne
    expect(continutCiorna({ cantitatiNecitite: true, planMaine: 'p' })).toEqual({ planMaine: 'p', cantitatiNecitite: true })
    expect(continutCiorna({ cantitatiNecitite: 'true' })).toEqual({})
    expect(continutCiorna(null)).toEqual({})
    expect(areContinut({})).toBe(false); expect(areContinut({ cantitatiNecitite: true })).toBe(false); expect(areContinut({ masini: '' })).toBe(true)
    expect(areContinut({ cantitati: {} })).toBe(true)
    // forma completă: toate câmpurile, lipsă = gol; celulele golite nu apar
    expect(continutComplet({ lucrari: 'x' })).toEqual({ lucrari: 'x', masini: '', probleme: '', subcontractori: '', aprovizionare: '', planMaine: '', cantitati: {} })
    expect(continutComplet({ cantitati: { '5:12': '1', '5:13': '' } }).cantitati).toEqual({ '5:12': '1' })
  })

  it('diferența față de server = doar ce a atins omul, cantitățile pe celulă; readus la valoarea serverului = iese din ciornă; golit = „”', () => {
    expect(diferentaCiorna(SERVER, SERVER)).toEqual({})
    expect(diferentaCiorna({ ...SERVER, probleme: 'ploaie' }, SERVER)).toEqual({ probleme: 'ploaie' })
    expect(diferentaCiorna({ ...SERVER, lucrari: '' }, SERVER)).toEqual({ lucrari: '' })                 // golirea unui text salvat E o atingere
    expect(diferentaCiorna({ ...SERVER, blocuri: B160 }, SERVER)).toEqual({ cantitati: C160 })
    // valorile goale din cantități nu contează; o celulă nouă = doar ea; celula ștearsă de om = „”
    expect(diferentaCiorna({ ...SERVER, blocuri: [{ unitateId: 5, valori: { 12: '120', 13: '' }, toate: false }] }, SERVER)).toEqual({})
    expect(diferentaCiorna({ ...SERVER, blocuri: [{ unitateId: 5, valori: { 12: '120', 13: '4' }, toate: false }] }, SERVER)).toEqual({ cantitati: { '5:13': '4' } })
    expect(diferentaCiorna({ ...SERVER, blocuri: [] }, SERVER)).toEqual({ cantitati: { '5:12': '' } })
    expect(diferentaCiorna(SERVER_C, SERVER)).toEqual({})                                                  // aceeași formă canonică din blocuri sau celule
  })

  it('cantități necitite: celulele curente NU intră (ecranul nu le are), cele din ciorna veche se păstrează, marcajul se pune', () => {
    // ecranul fără cantități (bloc gol) + text modificat: NU acoperă cei 120 m de pe server
    const d = diferentaCiorna({ ...SERVER, probleme: 'ploaie', blocuri: [{ unitateId: null, valori: {}, toate: false }] }, { ...SERVER, blocuri: [] }, { cantitatiNecitite: true })
    expect(d).toEqual({ probleme: 'ploaie', cantitatiNecitite: true })
    // ciorna veche avea 160 m: rămân în ciornă neatinse
    expect(diferentaCiorna({ ...SERVER, blocuri: [] }, { ...SERVER, blocuri: [] }, { cantitatiNecitite: true, cantitatiPastrate: C160 })).toEqual({ cantitati: C160, cantitatiNecitite: true })
    // fără marcaj, aceeași situație ar fi scris ștergerea celulei (asta era P1)
    expect(diferentaCiorna({ ...SERVER, blocuri: [] }, SERVER)).toEqual({ cantitati: { '5:12': '' } })
  })

  it('reperul „trimis” (T3): după apăsare, un câmp readus la valoarea de pe server dar diferit de ce a plecat rămâne în ciornă; egal cu ce a plecat = nu', () => {
    const trimis = { ...SERVER, lucrari: 'TEXT NOU' }
    expect(diferentaCiorna(SERVER, SERVER, { trimis })).toEqual({ lucrari: 'săpătură' })               // revenirea la textul vechi, cât TEXT NOU e pe drum
    expect(diferentaCiorna(trimis, SERVER, { trimis })).toEqual({ lucrari: 'TEXT NOU' })               // diferit de server → tot în ciornă
    expect(diferentaCiorna(SERVER, SERVER, { trimis: SERVER })).toEqual({})                             // trimis = server = curent → nimic
    // și pe celule: a trimis 160, s-a întors la 120 (= server) → celula rămâne cu 120
    expect(diferentaCiorna(SERVER, SERVER, { trimis: { ...SERVER, blocuri: B160 } })).toEqual({ cantitati: C120 })
    expect(diferentaCiorna({ ...SERVER, blocuri: [] }, { ...SERVER, blocuri: [] }, { trimis: { ...SERVER, blocuri: B160 } })).toEqual({ cantitati: { '5:12': '' } })
  })

  it('reperul „existenta” (review r4 P1): câmpurile ciornei de pe telefon pe care formularul le arată neschimbate rămân, chiar egale cu serverul; cele contrazise ies', () => {
    expect(diferentaCiorna(SERVER, SERVER, { existenta: { lucrari: 'săpătură' } })).toEqual({ lucrari: 'săpătură' })   // ciorna „identică” redeschisă nu e aruncată
    expect(diferentaCiorna(SERVER, SERVER, { existenta: { lucrari: 'TEXT X' } })).toEqual({})                           // formularul arată serverul, ciorna avea X → X iese
    expect(diferentaCiorna({ ...SERVER, probleme: 'p' }, SERVER, { existenta: { lucrari: 'săpătură', cantitati: C120 } })).toEqual({ probleme: 'p', lucrari: 'săpătură', cantitati: C120 })
    expect(diferentaCiorna({ ...SERVER, blocuri: [] }, { ...SERVER, blocuri: [] }, { existenta: { cantitati: { '5:12': '' } } })).toEqual({ cantitati: { '5:12': '' } })   // golirea omului, tot acolo
    expect(diferentaCiorna(SERVER, SERVER, { existenta: { cantitati: C160 } })).toEqual({})                             // 160 contrazis de 120 → iese
  })

  it('aplicată peste server: ce nu e în ciornă rămâne ce e salvat (120 m), ce e în ciornă trece deasupra; PE CELULĂ (r7 r1): activitatea nouă de pe server rămâne', () => {
    expect(aplicaPeste(SERVER, { probleme: 'ploaie', cantitatiNecitite: true })).toEqual({ ...SERVER_C, probleme: 'ploaie' })
    expect(aplicaPeste(SERVER, { cantitati: C160 })).toEqual({ ...SERVER_C, cantitati: C160 })
    expect(aplicaPeste(SERVER, {})).toEqual(SERVER_C)
    expect(aplicaPeste({ lucrari: 'a' }, { lucrari: '' })).toEqual({ ...continutComplet({}), lucrari: '' })
    // P1 r7 r1: ciorna „A = 160”, serverul are acum „A = 120, B = 50” → „A = 160, B = 50” (B nu dispare, nu e șters la salvare)
    const serverAB = { ...SERVER, blocuri: [{ unitateId: 5, valori: { 12: '120', 13: '50' }, toate: false }] }
    expect(aplicaPeste(serverAB, { cantitati: C160 }).cantitati).toEqual({ '5:12': '160', '5:13': '50' })
    expect(blocuriDinCantitati(aplicaPeste(serverAB, { cantitati: C160 }).cantitati)).toEqual([{ unitateId: 5, valori: { 12: '160', 13: '50' }, toate: false }])
    // celula golită de om („”) scoate valoarea de pe server; un obiect nou din ciornă se adaugă
    expect(aplicaPeste(serverAB, { cantitati: { '5:12': '', '7:13': '9' } }).cantitati).toEqual({ '5:13': '50', '7:13': '9' })
  })

  it('cuprinsă în ce s-a trimis: fiecare câmp / celulă a ciornei = valoarea trimisă (ștergerea după salvare se face doar atunci)', () => {
    const trimis = { ...SERVER, probleme: 'ploaie', blocuri: B160 }
    expect(cuprinsaIn({ probleme: 'ploaie' }, trimis)).toBe(true)
    expect(cuprinsaIn({ probleme: 'ploaie', cantitati: C160 }, trimis)).toBe(true)
    expect(cuprinsaIn({ cantitati: C120 }, trimis)).toBe(false)                   // cantitatea din ciornă nu e cea trimisă
    expect(cuprinsaIn({ cantitati: C160 }, { ...trimis, blocuri: [] })).toBe(false)   // trimis fără cantități (p_linii null) ≠ ciorna cu 160 → rămâne
    expect(cuprinsaIn({ cantitati: { '5:12': '' } }, { ...trimis, blocuri: [] })).toBe(true)   // golirea trimisă (celula lipsă) = cuprinsă
    expect(cuprinsaIn({ probleme: 'ploaie torențială' }, trimis)).toBe(false)
    expect(cuprinsaIn({}, trimis)).toBe(true)
    // r7 r2 (Jakarinos P1): cantitățile NU au plecat (p_linii null) → o ciornă cu celule, inclusiv golirea „”, nu e cuprinsă (golirea n-a ajuns pe server)
    const faraCant = { cantitatiTrimise: false }
    expect(cuprinsaIn({ cantitati: { '5:12': '' } }, { ...trimis, blocuri: [] }, faraCant)).toBe(false)
    expect(cuprinsaIn({ cantitati: C160 }, trimis, faraCant)).toBe(false)
    expect(cuprinsaIn({ probleme: 'ploaie' }, trimis, faraCant)).toBe(true)                 // doar text → judecata obișnuită
    expect(cuprinsaIn({ probleme: 'ploaie', cantitati: {} }, trimis, faraCant)).toBe(true)  // „atinse, nicio celulă” = nimic de pierdut
    expect(cuprinsaIn({ probleme: 'ploaie', cantitatiNecitite: true }, trimis, faraCant)).toBe(true)
  })

  it('se scrie necondiționat, cu versiunea raportului; se citește înapoi în forma parțială, cu momentul și versiunea', () => {
    const st = storageFals(), k = cheiaCiorna(UID, 7, '2026-12-26')
    expect(scrieCiorna(st, k, { lucrari: 'săpătură 120 m', personal: { sudori: 9 }, blocuri: [{ unitateId: '5', valori: { 12: '30', 13: '' }, toate: false }] }, 3, T0)).toBe('scris')
    expect(citesteCiorna(st, k)).toEqual({ la: T0, versiune: 3, continut: { lucrari: 'săpătură 120 m', cantitati: { '5:12': '30' } } })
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
    expect(deciziaCiorna(c({ cantitati: C160 }, 3), SERVER, 3)).toBe('aplica')
    expect(deciziaCiorna(c({ cantitati: C120 }, 3), SERVER, 3)).toBe('identica')               // 120 m = ce e pe server
    expect(deciziaCiorna(c({ lucrari: 'TEXT A' }, 3), SERVER, 4)).toBe('veche')                  // colegul a salvat versiunea 4 între timp (P1)
    expect(deciziaCiorna(c({ lucrari: 'TEXT A' }, 0), SERVER, 1)).toBe('veche')                  // raport nou făcut între timp de pe alt telefon
    expect(deciziaCiorna(c({ lucrari: 'TEXT A' }, 4), SERVER, 3)).toBe('veche')                  // nici „mai nouă” nu se aplică singură
  })

  it('egalitatea a două ciorne: aceleași câmpuri și valori (celulele indiferent de ordine); valorile goale din blocuri și câmpurile străine nu contează; marcajul contează', () => {
    expect(egalCiorna({ blocuri: [{ unitateId: 5, valori: { 9: '' }, toate: false }] }, { blocuri: [{ unitateId: 5, valori: {}, toate: false }] })).toBe(true)
    expect(egalCiorna({ blocuri: [{ unitateId: 5, valori: { 9: '1' }, toate: false }] }, { blocuri: [{ unitateId: 5, valori: {}, toate: false }] })).toBe(false)
    expect(egalCiorna({ cantitati: { '5:9': '1', '5:8': '2' } }, { cantitati: { '5:8': '2', '5:9': '1' } })).toBe(true)
    expect(egalCiorna({ cantitati: { '5:9': '' } }, { cantitati: {} })).toBe(false)              // „golită de om” ≠ „nimic atins”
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
