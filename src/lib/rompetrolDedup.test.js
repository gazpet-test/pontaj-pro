// #11 (bug hunt 09.12.2026): importul Rompetrol nu mai dublează alimentările (carduri și plăcuțe) la reimport / reîncercare.
// BD-ul e simulat ca listă de rânduri; scrierile simulate sunt cele pe care le face modalul (aceleași câmpuri).
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import {
  cheiePlacuta, cheieCard, cheieRand, candidat, clasificaLinii, deScris, veciniLegati, esteLegatDeImport,
  citesteAlimentariInterval, citesteToate, ziPlus,
} from './rompetrolDedup.js'

const NEALOCAT = 999
// Liniile unui fișier Rompetrol (rand = rândul din Excel): cardul GAZPET3 cu DOUĂ alimentări identice în aceeași zi
// + una diferită, și vehiculul 7 (plăcuță) cu o alimentare.
const FISIER = [
  { rand: 10, card: 'GAZPET3', data_alimentare: '2026-12-01', cantitate_litri: 50, pret_total: 350.5 },
  { rand: 11, card: 'GAZPET3', data_alimentare: '2026-12-01', cantitate_litri: 50, pret_total: 350.5 },
  { rand: 12, card: 'GAZPET3', data_alimentare: '2026-12-02', cantitate_litri: 61.25, pret_total: 430 },
  { rand: 20, activeId: 7, data_alimentare: '2026-12-01', cantitate_litri: 80, pret_total: 560 },
]
const cand = l => candidat(l.rand, l, l.card ? { card: l.card } : { activeId: l.activeId })
const candidati = linii => linii.map(cand)
let urmId = 1000
// Ce scrie modalul pentru o linie nouă (card → NEALOCAT + card_combustibil + real_fara_qr; plăcuță → vehiculul, fără card)
const randScris = l => l.card
  ? { id: ++urmId, active_id: NEALOCAT, card_combustibil: l.card, data_alimentare: l.data_alimentare, cantitate_litri: String(l.cantitate_litri), pret_total: l.pret_total, qr_status: 'real_fara_qr', qr_sursa: 'rompetrol', bon_comun_id: null }
  : { id: ++urmId, active_id: l.activeId, card_combustibil: null, data_alimentare: l.data_alimentare, cantitate_litri: String(l.cantitate_litri), pret_total: l.pret_total, qr_status: null, qr_sursa: null, bon_comun_id: null }
const sortat = s => [...s].sort((a, b) => a - b)

describe('import Rompetrol: același fișier de două ori (#11)', () => {
  it('primul import: totul e nou (inclusiv cele două alimentări identice de pe card)', () => {
    const c = clasificaLinii(candidati(FISIER), [], {})
    assert.deepEqual(sortat(c.noi), [10, 11, 12, 20])
    assert.equal(c.incerte.size, 0)
  })

  it('al doilea import al aceluiași fișier: nimic nou, nici pe card, nici pe plăcuță', () => {
    const c = clasificaLinii(candidati(FISIER), FISIER.map(randScris), {})
    assert.equal(c.noi.size, 0)
    assert.deepEqual(sortat(c.duplicate), [10, 11, 12, 20])
  })

  it('cardul se recunoaște și după ce alimentarea a fost atribuită unui vehicul / a ieșit din „fără QR”', () => {
    const bd = FISIER.map(randScris).map(r => r.card_combustibil ? { ...r, active_id: 42, qr_status: 'matched' } : r)
    assert.equal(clasificaLinii(candidati(FISIER), bd, {}).noi.size, 0)
  })

  it('reîncercare după un import parțial (primul lot scris, al doilea eșuat): se scriu doar cele rămase', () => {
    const bd = [randScris(FISIER[0]), randScris(FISIER[3])]
    assert.deepEqual(sortat(clasificaLinii(candidati(FISIER), bd, {}).noi), [11, 12])
  })

  it('mulțimi cu repetiție: 2 linii identice în fișier, 1 în BD → exact una nouă', () => {
    const c = clasificaLinii(candidati(FISIER.slice(0, 2)), [randScris(FISIER[0])], {})
    assert.equal(c.noi.size, 1)
    assert.equal(c.duplicate.size, 1)
  })

  it('r2 (contraexemplul Jakarinos): rândul cu vehicul ȘI card acoperă linia de card, indiferent de ordinea din fișier', () => {
    // id=1: vehicul 7 + GAZPET3 (tranzacție de card atribuită vehiculului); id=2: doar vehicul 7. Ambele există → nimic nou.
    const bd = [
      { id: 1, active_id: 7, card_combustibil: 'GAZPET3', data_alimentare: '2026-12-01', cantitate_litri: 50 },
      { id: 2, active_id: 7, card_combustibil: null, data_alimentare: '2026-12-01', cantitate_litri: 50 },
    ]
    const placuta = { rand: 10, activeId: 7, data_alimentare: '2026-12-01', cantitate_litri: 50 }
    const card = { rand: 20, card: 'GAZPET3', data_alimentare: '2026-12-01', cantitate_litri: 50 }
    for (const ordine of [[placuta, card], [card, placuta]]) {
      const c = clasificaLinii(ordine.map(cand), bd, {})
      assert.equal(c.noi.size, 0, JSON.stringify(ordine.map(o => o.rand)))
      assert.deepEqual(sortat(c.duplicate), [10, 20])
    }
    // și la reîncercare: dacă doar unul există, cel lipsă e nou, pe ținta corectă
    assert.deepEqual([...clasificaLinii([placuta, card].map(cand), [bd[0]], {}).noi], [10])
    assert.deepEqual([...clasificaLinii([placuta, card].map(cand), [bd[1]], {}).noi], [20])
  })

  it('cheia unică a rândului: cardul GAZPETx are prioritate; alt card / fără card = vehiculul', () => {
    assert.equal(cheieRand({ active_id: 7, card_combustibil: ' gazpet3', data_alimentare: '2026-12-01', cantitate_litri: '50.00' }), cheieCard('GAZPET3', '2026-12-01', 50))
    assert.equal(cheieRand({ active_id: 7, card_combustibil: '7824-XXXX', data_alimentare: '2026-12-01', cantitate_litri: 50 }), cheiePlacuta(7, '2026-12-01', 50))
    assert.equal(cheieRand({ active_id: 7, card_combustibil: null, data_alimentare: '2026-12-01', cantitate_litri: 50 }), cheiePlacuta(7, '2026-12-01', 50))
  })

  it('rândurile legate în planul curent (QR rezervat, bon comun potrivit) nu se numără ca duplicate', () => {
    const qr = { id: 5, active_id: 7, card_combustibil: null, data_alimentare: '2026-12-01', cantitate_litri: 80 }
    const bon = { id: 6, active_id: 7, card_combustibil: null, data_alimentare: '2026-12-01', cantitate_litri: 80, bon_comun_id: 77 }
    const linii = [cand({ rand: 20, activeId: 7, data_alimentare: '2026-12-01', cantitate_litri: 80 })]
    assert.equal(clasificaLinii(linii, [qr], {}).noi.size, 0)
    assert.deepEqual([...clasificaLinii(linii, [qr], { ids: [5] }).noi], [20])
    assert.deepEqual([...clasificaLinii(linii, [bon], { bonuri: [77] }).noi], [20])
  })

  it('cheile: litri pe 2 zecimale (text din BD = număr din fișier), card fără diferență de litere; linie fără cheie = eroare', () => {
    assert.equal(cheiePlacuta(7, '2026-12-01', '80.00'), cheiePlacuta(7, '2026-12-01', 80))
    assert.equal(cheieCard(' gazpet3', '2026-12-01', 50), cheieCard('GAZPET3', '2026-12-01', 50.004))
    assert.notEqual(cheieCard('GAZPET3', '2026-12-01', 50), cheieCard('GAZPET3', '2026-12-01', 50.01))
    assert.equal(cheieCard('B123ABC', '2026-12-01', 50), null)
    assert.throws(() => clasificaLinii([{ rand: 1, cheie: null }], [], {}))
    assert.throws(() => candidat(1, FISIER[0], {}))
  })
})

describe('linie apropiată de un QR legat la un import anterior = „de verificat” (#11 r2)', () => {
  // La primul import linia (GAZPET3, 01.12, 50 L, 350,50 lei) s-a legat de QR-ul șoferului (30.11, 50,3 L) pe vehiculul 42:
  // rândul QR are acum prețul din fișier și cardul, dar data / litrii rămân ai QR-ului → nu există potrivire exactă.
  const qrLegat = { id: 300, active_id: 42, card_combustibil: 'GAZPET3', data_alimentare: '2026-11-30', cantitate_litri: '50.30', pret_total: '350.50', qr_status: 'matched', qr_sursa: 'rompetrol' }
  const linie = { rand: 10, card: 'GAZPET3', data_alimentare: '2026-12-01', cantitate_litri: 50, pret_total: 350.5 }

  it('reimportul NU o mai declară nouă și NU o sare automat: e de verificat, cu rândul vecin', () => {
    const c = clasificaLinii([cand(linie)], [qrLegat], {})
    assert.equal(esteLegatDeImport(qrLegat), true)
    assert.equal(c.noi.size, 0)
    assert.equal(c.duplicate.size, 0)
    assert.deepEqual(c.incerte.get(10).map(r => r.id), [300])
  })

  it('r2 (contraexemplul Jakarinos): tranzacție distinctă a doua zi, aceeași valoare → de verificat, NU duplicat sărit', () => {
    const qr = { ...qrLegat, data_alimentare: '2026-12-01', cantitate_litri: 50, pret_total: 350 }
    const c = clasificaLinii([cand({ rand: 11, card: 'GAZPET3', data_alimentare: '2026-12-02', cantitate_litri: 50, pret_total: 350 })], [qr], {})
    assert.equal(c.duplicate.size, 0)
    assert.ok(c.incerte.has(11))
  })

  it('fără preț în fișier, cu preț diferit sau cu QR fără preț: tot de verificat (nu „nou” automat)', () => {
    for (const l of [{ ...linie, pret_total: null }, { ...linie, pret_total: 351 }]) {
      assert.ok(clasificaLinii([cand(l)], [qrLegat], {}).incerte.has(10))
    }
    assert.ok(clasificaLinii([cand(linie)], [{ ...qrLegat, pret_total: null }], {}).incerte.has(10))
  })

  it('în afara toleranțelor, pe alt card / vehicul sau rând care nu e legat de import → nouă', () => {
    const noua = (l, bd) => clasificaLinii([cand(l)], bd, {}).noi.has(l.rand)
    assert.equal(noua({ ...linie, cantitate_litri: 49.7 }, [qrLegat]), true)
    assert.equal(noua({ ...linie, data_alimentare: '2026-12-03' }, [qrLegat]), true)
    assert.equal(noua({ ...linie, card: 'GAZPET4' }, [qrLegat]), true)
    assert.equal(noua({ ...linie, card: 'GAZPET3' }, [{ ...qrLegat, qr_status: 'pending_match' }]), true)
    assert.equal(noua({ rand: 10, activeId: 43, data_alimentare: '2026-12-01', cantitate_litri: 50 }, [qrLegat]), true)
    assert.equal(noua({ rand: 10, activeId: 42, data_alimentare: '2026-12-01', cantitate_litri: 50 }, [qrLegat]), false)
  })

  it('rândul folosit de o potrivire exactă nu mai face și alte linii „de verificat”', () => {
    const exact = { ...qrLegat, data_alimentare: '2026-12-01', cantitate_litri: '50.00' }
    const c = clasificaLinii([cand(linie), cand({ ...linie, rand: 11, cantitate_litri: 50.2 })], [exact], {})
    assert.deepEqual([...c.duplicate], [10])
    assert.deepEqual([...c.noi], [11])
  })

  it('decizia de scriere: nouă acum, sau de verificat acum ȘI bifată; după scriere, reîncercarea o sare', () => {
    const l = cand(linie)
    const inainte = clasificaLinii([l], [qrLegat], {})
    assert.equal(deScris(inainte, new Set())(10), false)
    assert.equal(deScris(inainte, new Set([10]))(10), true)
    // omul a bifat-o, s-a scris (rând real_fara_qr cu valorile din fișier); reîncercarea o vede duplicat
    const dupa = clasificaLinii([l], [qrLegat, randScris(linie)], {})
    assert.equal(deScris(dupa, new Set([10]))(10), false)
    assert.deepEqual([...dupa.duplicate], [10])
  })

  it('veciniLegati: nu modifică nimic și întoarce toate rândurile din toleranță', () => {
    const al2lea = { ...qrLegat, id: 301, cantitate_litri: '49.60' }
    const c = cand(linie)
    assert.deepEqual(veciniLegati([qrLegat, al2lea], c).map(r => r.id), [300, 301])
    assert.deepEqual(veciniLegati([qrLegat, al2lea], c).map(r => r.id), [300, 301])
  })
})

describe('citirile BD pentru comparare (#11, L23 / L18)', () => {
  const fakeDb = (randuri, { cap = 1000, eroare = null } = {}) => {
    const cereri = []
    return {
      cereri,
      from(tabel) {
        const st = { tabel, f: [] }
        const q = {
          select(c) { st.select = c; return q },
          eq(c, v) { st.f.push(r => r[c] === v); return q },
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

  it('citesteToate (QR în așteptare, bonuri comune): peste 1000 fără trunchiere, cu filtrele apelantului', async () => {
    const randuri = Array.from({ length: 1500 }, (_, i) => ({ id: i + 1, qr_status: i % 2 ? 'pending_match' : 'matched' }))
    const db = fakeDb(randuri, { cap: 1000 })
    const tot = await citesteToate(() => db.from('logistica_alimentari').select('id').eq('qr_status', 'pending_match'))
    assert.equal(tot.length, 750)
  })

  it('eroarea de citire oprește (nu devine „nimic în BD” = totul nou)', async () => {
    await assert.rejects(citesteAlimentariInterval(fakeDb([], { eroare: { message: 'timeout' } }), '2026-12-01', '2026-12-02'))
    await assert.rejects(citesteToate(() => fakeDb([], { eroare: { message: 'timeout' } }).from('x').select('id')))
    await assert.rejects(citesteAlimentariInterval(fakeDb([]), null, '2026-12-02'))
  })

  it('fereastra ±2 zile pe calendar, peste lună și an', () => {
    assert.equal(ziPlus('2026-12-01', -2), '2026-11-29')
    assert.equal(ziPlus('2026-12-31', 2), '2027-01-02')
    assert.equal(ziPlus('2027-03-01', -2), '2027-02-27')
  })
})
