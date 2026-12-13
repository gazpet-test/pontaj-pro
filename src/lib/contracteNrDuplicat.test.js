import { describe, it, expect } from 'vitest'
import {
  contracteCuAcelasiNumar, mesajDuplicat, MESAJ_VERIFICARE_ESUATA, cautaContracteCuAcelasiNumar, confirmaNrContractNou,
} from './contracteNrDuplicat.js'

// Așteptările de normalizare vin din cerință („fără spații, fără «nr.», fără diacritice”) și din testele existente
// ale lui normNrContract (src/executieContractLegatura.test.js: „Nr. 686 / 2024” → „686/2024”).
const C = (id, numar_contract, status = 'activ', extra = {}) => ({ id, numar_contract, status, denumire: `Contract ${id}`, data_semnare: '2026-03-05', ...extra })

describe('contracteCuAcelasiNumar', () => {
  const lista = [
    C(1, 'Nr. 686 / 2024'),
    C(2, '686/2024', 'reziliat'),
    C(3, '686/2025'),
    C(4, 'nr.12/Ș/2026'),
    C(5, '6862024'),
    C(6, null),
    C(7, '686/2024', 'draft'),
    C(8, 'NUMĂR 686/2024', 'finalizat'),
  ]
  it('găsește contractul activ scris altfel (spații, „nr.”, litere mari, diacritice)', () => {
    expect(contracteCuAcelasiNumar('686/2024', lista).map(c => c.id)).toEqual([1])
    expect(contracteCuAcelasiNumar('  NR 686/ 2024 ', lista).map(c => c.id)).toEqual([1])
    expect(contracteCuAcelasiNumar('12/S/2026', lista).map(c => c.id)).toEqual([4])
    expect(contracteCuAcelasiNumar('număr 12 / ș / 2026', lista).map(c => c.id)).toEqual([4])
  })
  it('ignoră contractele care nu sunt active (draft, reziliat, finalizat)', () => {
    expect(contracteCuAcelasiNumar('686/2024', lista).some(c => [2, 7, 8].includes(c.id))).toBe(false)
  })
  it('nu confundă numere diferite (alt an, fără separator) și nu potrivește numărul gol', () => {
    expect(contracteCuAcelasiNumar('686/2025', lista).map(c => c.id)).toEqual([3])
    expect(contracteCuAcelasiNumar('686', lista)).toEqual([])
    for (const gol of ['', '   ', null, undefined, 'nr.', 'Nr. ']) expect(contracteCuAcelasiNumar(gol, lista)).toEqual([])
  })
  it('mai multe contracte active cu același număr apar toate', () => {
    expect(contracteCuAcelasiNumar('686/2024', [...lista, C(9, '686 / 2024')]).map(c => c.id)).toEqual([1, 9])
  })
})

describe('mesajDuplicat', () => {
  it('arată numărul, denumirea și data (ZZ.LL.AAAA, fără mutare de fus)', () => {
    const t = mesajDuplicat(' 686/2024 ', [C(1, 'Nr. 686 / 2024', 'activ', { denumire: 'Lucrare Ploiești', data_semnare: '2024-01-01' })])
    expect(t).toContain('un contract activ cu numărul „686/2024”')
    expect(t).toContain('• Nr. 686 / 2024 · Lucrare Ploiești · 01.01.2024')
  })
  it('lipsa datei / denumirii e spusă explicit, iar lista lungă e tăiată vizibil', () => {
    const multe = Array.from({ length: 7 }, (_, i) => C(i + 1, '1/2026', 'activ', { data_semnare: null, denumire: i ? `D${i}` : '' }))
    const t = mesajDuplicat('1/2026', multe)
    expect(t).toContain('7 contracte active')
    expect(t).toContain('(fără denumire) · fără dată de semnare')
    expect(t).toContain('… și încă 2')
    expect(t.split('\n').filter(r => r.startsWith('• 1/2026')).length).toBe(5)
  })
})

// Client fals: înregistrează filtrele și servește pagini după id (keyset)
function clientFals(randuri, { eroare = null, faraDate = false } = {}) {
  const apeluri = []
  return {
    apeluri,
    from(tabel) {
      const st = { tabel, filtre: [], gt: null, limit: null }
      const q = {
        select(c) { st.select = c; return q },
        eq(c, v) { st.filtre.push(['eq', c, v]); return q },
        not(c, op, v) { st.filtre.push(['not', c, op, v]); return q },
        gt(c, v) { st.gt = v; return q },
        order() { return q },
        limit(n) {
          st.limit = n; apeluri.push(st)
          if (eroare) return Promise.resolve({ data: null, error: { message: eroare } })
          if (faraDate) return Promise.resolve({ data: null, error: null })
          const data = randuri.filter(r => st.gt == null || r.id > st.gt).sort((a, b) => a.id - b.id).slice(0, n)
          return Promise.resolve({ data, error: null })
        },
      }
      return q
    },
  }
}

describe('cautaContracteCuAcelasiNumar', () => {
  it('citește doar contractele active cu număr, pe pagini, până la pagina goală (peste plafonul de 1000)', async () => {
    const randuri = Array.from({ length: 2500 }, (_, i) => C(i + 1, `${i + 1}/2026`))
    const cl = clientFals(randuri)
    const rez = await cautaContracteCuAcelasiNumar(cl, '2400 / 2026')
    expect(rez.potriviri.map(c => c.id)).toEqual([2400])
    expect(cl.apeluri.length).toBe(4)  // 1000 + 1000 + 500 + pagina goală
    expect(cl.apeluri[0].tabel).toBe('contracte_terti')
    expect(cl.apeluri[0].filtre).toEqual([['eq', 'status', 'activ'], ['not', 'numar_contract', 'is', null]])
  })
  it('număr gol = nicio citire', async () => {
    const cl = clientFals([C(1, '1/2026')])
    expect(await cautaContracteCuAcelasiNumar(cl, '  ')).toEqual({ potriviri: [] })
    expect(cl.apeluri.length).toBe(0)
  })
  it('răspuns fără date și fără eroare = citire eșuată, nu „niciun duplicat”', async () => {
    expect(await cautaContracteCuAcelasiNumar(clientFals([], { faraDate: true }), '1/2026')).toEqual({ eroare: 'răspuns invalid de la server' })
    const intrebari = []
    expect(await confirmaNrContractNou(clientFals([], { faraDate: true }), '1/2026', t => { intrebari.push(t); return false })).toBe(false)
    expect(intrebari).toEqual([MESAJ_VERIFICARE_ESUATA])
  })
  it('citire eșuată = eroare, nu „niciun duplicat”', async () => {
    expect(await cautaContracteCuAcelasiNumar(clientFals([], { eroare: 'timeout' }), '1/2026')).toEqual({ eroare: 'timeout' })
  })
})

describe('confirmaNrContractNou', () => {
  const lista = [C(1, '686/2024', 'activ', { denumire: 'Existent' })]
  it('fără duplicat: salvează fără să întrebe', async () => {
    const intrebari = []
    expect(await confirmaNrContractNou(clientFals(lista), '687/2024', t => { intrebari.push(t); return false })).toBe(true)
    expect(intrebari).toEqual([])
  })
  it('cu duplicat: întreabă o dată; OK = salvează, Cancel = nu salvează', async () => {
    const intrebari = []
    expect(await confirmaNrContractNou(clientFals(lista), 'Nr. 686/2024', t => { intrebari.push(t); return true })).toBe(true)
    expect(await confirmaNrContractNou(clientFals(lista), 'Nr. 686/2024', t => { intrebari.push(t); return false })).toBe(false)
    expect(intrebari.length).toBe(2)
    expect(intrebari[0]).toContain('Existent')
  })
  it('citire eșuată: întreabă cu mesajul de verificare eșuată (nu blochează, nu tace)', async () => {
    const intrebari = []
    expect(await confirmaNrContractNou(clientFals(lista, { eroare: 'x' }), '686/2024', t => { intrebari.push(t); return true })).toBe(true)
    expect(intrebari).toEqual([MESAJ_VERIFICARE_ESUATA])
    expect(await confirmaNrContractNou(clientFals(lista, { eroare: 'x' }), '686/2024', () => false)).toBe(false)
  })
})

describe('formular închis / schimbat în timpul verificării', () => {
  const lista = [C(1, '686/2024', 'activ', { denumire: 'Existent' })]
  it('invalid înainte de citire: nicio citire, nicio întrebare, nu se salvează', async () => {
    const cl = clientFals(lista)
    const intrebari = []
    expect(await confirmaNrContractNou(cl, '686/2024', t => { intrebari.push(t); return true }, () => false)).toBe(false)
    expect(cl.apeluri.length).toBe(0)
    expect(intrebari).toEqual([])
  })
  it('devenit invalid după citire (formular închis): fără întrebare, nu se salvează', async () => {
    let valid = true
    const cl = clientFals(lista)
    const orig = cl.from.bind(cl)
    cl.from = (t) => { const q = orig(t); const lim = q.limit; q.limit = (n) => { const r = lim(n); valid = false; return r }; return q }
    const intrebari = []
    expect(await confirmaNrContractNou(cl, '686/2024', t => { intrebari.push(t); return true }, () => valid)).toBe(false)
    expect(intrebari).toEqual([])
  })
})
