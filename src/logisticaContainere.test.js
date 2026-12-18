// Registrul containerelor (18.12.2026): nr. scurt C1, C2 … (unic între containere, nefolosit din nou), seria de pe plăcuță,
// linkul fișei din QR și deschiderea lui. Valorile așteptate sunt scrise de mână (L25).
import { describe, it, expect } from 'vitest'
import { esteContainer, normNrContainer, nrContainerValid, urmatorulNrContainer, nrContainerOcupat, urlFisaActiv, activIdDinUrl } from './lib/logisticaContainere.js'

const c = (id, cod, extra = {}) => ({ id, cod_intern: cod, logistica_categorii: { tip: 'Container', subcategorie: 'Birou' }, ...extra })
const u = (id, cod) => ({ id, cod_intern: cod, logistica_categorii: { tip: 'Utilaj' } })

describe('nr. scurt al containerului', () => {
  it('forma C<n>, fără zero în față; spațiile și literele mici se normalizează', () => {
    expect(['C1', 'c 12', ' C999 ', 'C1234'].map(nrContainerValid)).toEqual([true, true, true, true])
    expect(['C0', 'C01', 'C12345', 'CONT1', '1', '', null, 'TST094'].map(nrContainerValid)).toEqual([false, false, false, false, false, false, false, false])
    expect(normNrContainer(' c 7 ')).toBe('C7')
  })
  it('următorul liber = maximul folosit + 1, doar dintre containere (inclusiv cele vândute); fără niciunul → C1', () => {
    expect(urmatorulNrContainer([])).toBe('C1')
    expect(urmatorulNrContainer([c(1, 'C1'), c(2, 'C5', { vandut: true }), u(3, 'C99'), c(4, 'TST1')])).toBe('C6')
  })
  it('unicitatea: alt container cu același nr. = ocupat; același container (editare) sau un utilaj cu cod „C3” nu', () => {
    const lista = [c(1, 'C1'), c(2, 'C2'), u(3, 'C3')]
    expect(nrContainerOcupat('c2', lista, null)).toBe(true)
    expect(nrContainerOcupat('C2', lista, 2)).toBe(false)
    expect(nrContainerOcupat('C3', lista, null)).toBe(false)
  })
  it('esteContainer doar pe categoria exactă', () => {
    expect([esteContainer('Container'), esteContainer('container'), esteContainer('Utilaj'), esteContainer(null)]).toEqual([true, false, false, false])
  })
})

describe('linkul fișei (QR) și citirea lui', () => {
  it('urlFisaActiv duce la Logistică → Active, cu activ_id', () => {
    expect(urlFisaActiv('https://erp.exemplu.ro/', 42)).toBe('https://erp.exemplu.ro/logistica?tab=lista&activ_id=42')
  })
  it('activIdDinUrl: doar un id pozitiv; altceva = null', () => {
    expect(activIdDinUrl('?tab=lista&activ_id=42')).toBe(42)
    expect(['?activ_id=0', '?activ_id=-3', '?activ_id=4a', '?activ_id=', '?tab=lista', '', null].map(activIdDinUrl)).toEqual([null, null, null, null, null, null, null])
  })
})

import { citesteToateKeyset, cereriUltimaCastiga } from './lib/logisticaContainere.js'
describe('citirea completă a containerelor (keyset, L23 / L18)', () => {
  const sursa = (ids, limitaServer = Infinity) => async (dupa, pas) => ({ data: ids.filter(i => i > dupa).slice(0, Math.min(pas, limitaServer)).map(id => ({ id })), error: null })
  it('citește TOT, și când serverul taie paginile sub pas (limita 3 < pas 1000)', async () => {
    const ids = Array.from({ length: 10 }, (_, k) => k + 1)
    expect((await citesteToateKeyset(sursa(ids, 3))).map(r => r.id)).toEqual(ids)
  })
  it('se oprește doar la pagina goală; lista goală e listă goală', async () => {
    expect(await citesteToateKeyset(sursa([]))).toEqual([])
  })
  it('eroare, răspuns null (≠ listă goală) și ordine incoerentă = aruncă', async () => {
    await expect(citesteToateKeyset(async () => ({ data: null, error: { message: 'x' } }))).rejects.toThrow('x')
    await expect(citesteToateKeyset(async () => ({ data: null, error: null }))).rejects.toThrow(/fără listă/)
    await expect(citesteToateKeyset(async () => ({ data: [{ id: 5 }, { id: 3 }], error: null }))).rejects.toThrow(/ordine/)
  })
})
describe('cererea linkului (L24)', () => {
  it('doar ultima cerere e validă; invalidarea (adresa schimbată / pagina închisă) o anulează', () => {
    const c = cereriUltimaCastiga()
    const a = c.noua(), b = c.noua()
    expect([c.valida(a), c.valida(b)]).toEqual([false, true])
    c.invalideaza(b)
    expect(c.valida(b)).toBe(false)
    const d = c.noua(); c.invalideaza(a)   // invalidarea unei cereri vechi nu o atinge pe cea curentă
    expect(c.valida(d)).toBe(true)
  })
})
