// #11 (bug hunt 09.12.2026): importul Rompetrol nu mai dublează alimentările (carduri și plăcuțe) la reimport / reîncercare.
// BD-ul e simulat ca listă de rânduri; scrierile simulate sunt cele pe care le face modalul (aceleași câmpuri).
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import {
  cheiePlacuta, cheieCard, creeazaConsumator, randuriNoi, potrivireDejaLegata, esteLegatDeImport,
  citesteAlimentariInterval, ziPlus,
} from './rompetrolDedup.js'

const NEALOCAT = 999
// Liniile unui fișier Rompetrol (rand = rândul din Excel): cardul GAZPET3 cu DOUĂ alimentări identice în aceeași zi
// + una diferită, și vehiculul 7 (plăcuță) cu o alimentare.
const FISIER = [
  { rand: 10, tip: 'card', card: 'GAZPET3', data_alimentare: '2026-12-01', cantitate_litri: 50, pret_total: 350.5 },
  { rand: 11, tip: 'card', card: 'GAZPET3', data_alimentare: '2026-12-01', cantitate_litri: 50, pret_total: 350.5 },
  { rand: 12, tip: 'card', card: 'GAZPET3', data_alimentare: '2026-12-02', cantitate_litri: 61.25, pret_total: 430 },
  { rand: 20, tip: 'placuta', activeId: 7, data_alimentare: '2026-12-01', cantitate_litri: 80, pret_total: 560 },
]
const candidati = linii => linii.map(l => ({
  rand: l.rand,
  cheie: l.tip === 'card' ? cheieCard(l.card, l.data_alimentare, l.cantitate_litri) : cheiePlacuta(l.activeId, l.data_alimentare, l.cantitate_litri),
}))
let urmId = 1000
// Ce scrie modalul pentru o linie nouă (card → NEALOCAT + card_combustibil + real_fara_qr; plăcuță → vehiculul, fără card)
const randScris = l => l.tip === 'card'
  ? { id: ++urmId, active_id: NEALOCAT, card_combustibil: l.card, data_alimentare: l.data_alimentare, cantitate_litri: String(l.cantitate_litri), pret_total: l.pret_total, qr_status: 'real_fara_qr', qr_sursa: 'rompetrol', bon_comun_id: null }
  : { id: ++urmId, active_id: l.activeId, card_combustibil: null, data_alimentare: l.data_alimentare, cantitate_litri: String(l.cantitate_litri), pret_total: l.pret_total, qr_status: null, qr_sursa: null, bon_comun_id: null }

describe('import Rompetrol: același fișier de două ori (#11)', () => {
  it('primul import: totul e nou (inclusiv cele două alimentări identice de pe card)', () => {
    assert.deepEqual([...randuriNoi(candidati(FISIER), [], {})].sort(), [10, 11, 12, 20])
  })

  it('al doilea import al aceluiași fișier: nimic nou, nici pe card, nici pe plăcuță', () => {
    const bd = FISIER.map(randScris)
    assert.equal(randuriNoi(candidati(FISIER), bd, {}).size, 0)
  })

  it('cardul se recunoaște și după ce alimentarea a fost atribuită unui vehicul / a ieșit din „fără QR”', () => {
    const bd = FISIER.map(randScris).map(r => r.card_combustibil ? { ...r, active_id: 42, qr_status: 'matched' } : r)
    assert.equal(randuriNoi(candidati(FISIER), bd, {}).size, 0)
  })

  it('reîncercare după un import parțial (primul lot scris, al doilea eșuat): se scriu doar cele rămase', () => {
    const bd = [randScris(FISIER[0]), randScris(FISIER[3])]
    assert.deepEqual([...randuriNoi(candidati(FISIER), bd, {})].sort(), [11, 12])
  })

  it('mulțimi cu repetiție: 2 linii identice în fișier, 1 în BD → exact una nouă (ultima)', () => {
    const bd = [randScris(FISIER[0])]
    const noi = randuriNoi(candidati(FISIER.slice(0, 2)), bd, {})
    assert.deepEqual([...noi], [11])
  })

  it('un rând din BD acoperă o singură linie (nu și pe cea de card, și pe cea de plăcuță)', () => {
    // rândul are atât vehiculul 7, cât și cardul GAZPET3, aceeași zi și aceiași litri
    const comun = { id: 1, active_id: 7, card_combustibil: 'gazpet3 ', data_alimentare: '2026-12-01', cantitate_litri: '80.00' }
    const linii = [
      { rand: 1, cheie: cheieCard('GAZPET3', '2026-12-01', 80) },
      { rand: 2, cheie: cheiePlacuta(7, '2026-12-01', 80) },
    ]
    assert.deepEqual([...randuriNoi(linii, [comun], {})], [2])
  })

  it('rândurile legate în planul curent (QR rezervat, bon comun potrivit) nu se numără ca duplicate', () => {
    const qr = { id: 5, active_id: 7, card_combustibil: null, data_alimentare: '2026-12-01', cantitate_litri: 80 }
    const bon = { id: 6, active_id: 7, card_combustibil: null, data_alimentare: '2026-12-01', cantitate_litri: 80, bon_comun_id: 77 }
    const linii = [{ rand: 20, cheie: cheiePlacuta(7, '2026-12-01', 80) }]
    assert.equal(randuriNoi(linii, [qr], {}).size, 0)
    assert.deepEqual([...randuriNoi(linii, [qr], { ids: [5] })], [20])
    assert.deepEqual([...randuriNoi(linii, [bon], { bonuri: [77] })], [20])
  })

  it('cheile: litri pe 2 zecimale (text din BD = număr din fișier), card fără diferență de litere, plăcuță ≠ card', () => {
    assert.equal(cheiePlacuta(7, '2026-12-01', '80.00'), cheiePlacuta(7, '2026-12-01', 80))
    assert.equal(cheieCard(' gazpet3', '2026-12-01', 50), cheieCard('GAZPET3', '2026-12-01', 50.004))
    assert.notEqual(cheieCard('GAZPET3', '2026-12-01', 50), cheieCard('GAZPET3', '2026-12-01', 50.01))
    assert.equal(cheieCard('B123ABC', '2026-12-01', 50), null)
    assert.equal(cheiePlacuta(null, '2026-12-01', 50), null)
    assert.throws(() => creeazaConsumator([], {})(null))
  })
})

describe('linie legată de QR la un import anterior (#11)', () => {
  // La primul import linia (card GAZPET3, 01.12, 50 L, 350,50 lei) s-a legat de QR-ul șoferului (30.11, 50,3 L) pe vehiculul 42:
  // rândul QR are acum prețul din fișier și cardul, dar data / litrii rămân ai QR-ului.
  const qrLegat = { id: 300, active_id: 42, card_combustibil: 'GAZPET3', data_alimentare: '2026-11-30', cantitate_litri: '50.30', pret_total: '350.50', qr_status: 'matched', qr_sursa: 'rompetrol' }
  const linie = { data_alimentare: '2026-12-01', cantitate_litri: 50, pret_total: 350.5 }

  it('reimportul o recunoaște (card, ±0,5 L, ±2 zile, aceeași valoare) și consumă rândul o singură dată', () => {
    const folosite = new Set()
    assert.equal(esteLegatDeImport(qrLegat), true)
    assert.equal(potrivireDejaLegata([qrLegat], folosite, linie, { card: 'GAZPET3' })?.id, 300)
    assert.equal(potrivireDejaLegata([qrLegat], folosite, linie, { card: 'GAZPET3' }), null)
  })

  it('fără valoare egală, pe alt card / vehicul sau în afara toleranțelor nu se potrivește', () => {
    const p = (l, t) => potrivireDejaLegata([qrLegat], new Set(), l, t)
    assert.equal(p({ ...linie, pret_total: 351 }, { card: 'GAZPET3' }), null)
    assert.equal(p({ ...linie, pret_total: null }, { card: 'GAZPET3' }), null)
    assert.equal(p(linie, { card: 'GAZPET4' }), null)
    assert.equal(p({ ...linie, cantitate_litri: 49.7 }, { card: 'GAZPET3' }), null)
    assert.equal(p({ ...linie, data_alimentare: '2026-12-03' }, { card: 'GAZPET3' }), null)
    assert.equal(p(linie, { activeId: 42 })?.id, 300)
    assert.equal(p(linie, { activeId: 43 }), null)
    assert.throws(() => p(linie, {}))
  })

  it('alege cea mai apropiată potrivire (litri, apoi zile)', () => {
    const departe = { ...qrLegat, id: 301, cantitate_litri: '50.40' }
    assert.equal(potrivireDejaLegata([departe, qrLegat], new Set(), linie, { card: 'GAZPET3' })?.id, 300)
  })
})

describe('citirea BD pentru comparare (#11, L23 / L18)', () => {
  const fakeDb = (randuri, { cap = 1000, eroare = null } = {}) => {
    const cereri = []
    return {
      cereri,
      from(tabel) {
        const st = { tabel, f: [] }
        const q = {
          select(c) { st.select = c; return q },
          gte(c, v) { st.f.push(r => r[c] >= v); return q },
          lte(c, v) { st.f.push(r => r[c] <= v); return q },
          gt(c, v) { st.f.push(r => r[c] > v); return q },
          order() { return q },
          limit(n) { st.limit = n; return q },
          then(res, rej) {
            cereri.push(st)
            if (eroare) return Promise.resolve({ data: null, error: eroare }).then(res, rej)
            const data = randuri.filter(r => st.f.every(f => f(r))).sort((a, b) => a.id - b.id).slice(0, Math.min(st.limit, cap))
            return Promise.resolve({ data, error: null }).then(res, rej)
          },
        }
        return q
      },
    }
  }

  it('citește toate rândurile peste plafonul serverului (keyset până la pagina goală)', async () => {
    const randuri = Array.from({ length: 2345 }, (_, i) => ({ id: i + 1, data_alimentare: '2026-12-01' }))
    randuri.push({ id: 9999, data_alimentare: '2026-12-09' })
    const db = fakeDb(randuri, { cap: 1000 })
    const tot = await citesteAlimentariInterval(db, '2026-11-29', '2026-12-04')
    assert.equal(tot.length, 2345)
    assert.equal(db.cereri[0].tabel, 'logistica_alimentari')
    assert.match(db.cereri[0].select, /card_combustibil/)
  })

  it('eroarea de citire oprește (nu devine „nimic în BD” = totul nou)', async () => {
    await assert.rejects(citesteAlimentariInterval(fakeDb([], { eroare: { message: 'timeout' } }), '2026-12-01', '2026-12-02'))
    await assert.rejects(citesteAlimentariInterval(fakeDb([]), null, '2026-12-02'))
  })

  it('fereastra ±2 zile pe calendar, peste lună și an', () => {
    assert.equal(ziPlus('2026-12-01', -2), '2026-11-29')
    assert.equal(ziPlus('2026-12-31', 2), '2027-01-02')
    assert.equal(ziPlus('2027-03-01', -2), '2027-02-27')
  })
})
