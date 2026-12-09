// Bug hunt 09.12.2026 #10: editarea cererii interne verifică ștergerea liniilor vechi ÎNAINTEA inserării celor noi.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { stergeLiniiCerere, insereazaLiniiNoi, refaLinii, esecCert } from './cereriInterneLinii.js'

// BD simulat pe tabelul comanda_linii. `regula[op](stare, payload, nrApel)` poate înlocui răspunsul serverului.
function fakeDb(linii, regula = {}) {
  const stare = { linii: linii.map(l => ({ ...l })), operatii: [] }
  const db = {
    stare,
    from(tabel) {
      assert.equal(tabel, 'comanda_linii')
      let op = null, payload = null, filtru = () => true
      const q = {
        select() { if (!op) op = 'select'; return q },
        delete() { op = 'delete'; return q },
        insert(rows) { op = 'insert'; payload = rows; return q },
        eq(c, v) { filtru = r => r[c] === v; return q },
        then(res, rej) {
          stare.operatii.push(op)
          const nrApel = stare.operatii.filter(o => o === op).length
          const r = (regula[op] || (() => null))(stare, payload, nrApel)
          if (r) return Promise.resolve(r).then(res, rej)
          if (op === 'select') return Promise.resolve({ data: stare.linii.filter(filtru), error: null, status: 200 }).then(res, rej)
          if (op === 'delete') {
            const sterse = stare.linii.filter(filtru); stare.linii = stare.linii.filter(l => !filtru(l))
            return Promise.resolve({ data: sterse.map(l => ({ id: l.id })), error: null, status: 200 }).then(res, rej)
          }
          stare.linii.push(...payload.map(x => ({ ...x })))
          return Promise.resolve({ data: null, error: null, status: 201 }).then(res, rej)
        },
      }
      return q
    },
  }
  return db
}
const VECHI = [{ id: 1, comanda_id: 9, denumire: 'Flanșă', cantitate: 4 }, { id: 2, comanda_id: 9, denumire: 'Garnitură', cantitate: 8 }]
const RETEA = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }

describe('stergeLiniiCerere (#10)', () => {
  it('ștergere reușită, confirmată prin id-urile din răspunsul DELETE → ok, cu liniile vechi pentru refacere', async () => {
    const db = fakeDb(VECHI)
    const r = await stergeLiniiCerere(db, 9)
    assert.equal(r.ok, true)
    assert.equal(r.vechi.length, 2)
    assert.equal(db.stare.linii.length, 0)
  })

  it('r2: după DELETE confirmat nu mai există recitire — o citire care ar eșua nu mai poate lăsa cererea fără linii', async () => {
    const db = fakeDb(VECHI, { select: (s, p, n) => (n >= 2 ? { data: null, error: { message: 'timeout' }, status: 504 } : null) })
    const r = await stergeLiniiCerere(db, 9)
    assert.equal(r.ok, true)
    assert.deepEqual(db.stare.operatii, ['select', 'delete'])
    assert.equal(await insereazaLiniiNoi(db, [{ comanda_id: 9, denumire: 'NOU', cantitate: 1 }], r.vechi), null)
    assert.deepEqual(db.stare.linii.map(l => l.denumire), ['NOU'])
  })

  it('DELETE refuzat cu eroare (4xx) → oprire, liniile vechi rămân, nicio inserare', async () => {
    const db = fakeDb(VECHI, { delete: () => ({ data: null, error: { message: 'permission denied', code: '42501' }, status: 403 }) })
    const r = await stergeLiniiCerere(db, 9)
    assert.equal(r.ok, false)
    assert.match(r.mesaj, /nu s-au putut șterge/)
    assert.equal(db.stare.linii.length, 2)
    assert.equal(db.stare.operatii.includes('insert'), false)
  })

  it('DELETE „reușit” fără efect (RLS: 0 rânduri) → oprire, nu adăugare peste cele vechi', async () => {
    const db = fakeDb(VECHI, { delete: () => ({ data: [], error: null, status: 200 }) })
    const r = await stergeLiniiCerere(db, 9)
    assert.equal(r.ok, false)
    assert.match(r.mesaj, /2 din 2 linii vechi nu au putut fi șterse/)
    assert.equal(db.stare.linii.length, 2)
    assert.equal(db.stare.operatii.includes('insert'), false)
  })

  it('ștergere parțială → oprire și punerea la loc a celor șterse', async () => {
    const db = fakeDb(VECHI, { delete: s => { s.linii = s.linii.filter(l => l.id !== 1); return { data: [{ id: 1 }], error: null, status: 200 } } })
    const r = await stergeLiniiCerere(db, 9)
    assert.equal(r.ok, false)
    assert.match(r.mesaj, /1 din 2/)
    assert.match(r.mesaj, /puse la loc/)
    assert.deepEqual(db.stare.linii.map(l => l.id).sort(), [1, 2])
  })

  it('eroare de rețea la DELETE = rezultat necunoscut, cu cerere de verificare (nu „neschimbate”)', async () => {
    const db = fakeDb(VECHI, { delete: () => RETEA })
    const r = await stergeLiniiCerere(db, 9)
    assert.equal(r.ok, false)
    assert.match(r.mesaj, /necunoscut/)
    assert.doesNotMatch(r.mesaj, /neschimbate/)
  })

  it('DELETE fără listă de id-uri în răspuns → nu se presupune nimic', async () => {
    const db = fakeDb(VECHI, { delete: () => ({ data: null, error: null, status: 204 }) })
    const r = await stergeLiniiCerere(db, 9)
    assert.equal(r.ok, false)
    assert.equal(db.stare.operatii.includes('insert'), false)
  })

  it('citirea liniilor vechi eșuează → oprire înaintea ștergerii', async () => {
    const db = fakeDb(VECHI, { select: () => ({ data: null, error: { message: 'timeout' }, status: 500 }) })
    const r = await stergeLiniiCerere(db, 9)
    assert.equal(r.ok, false)
    assert.deepEqual(db.stare.operatii, ['select'])
  })
})

describe('insereazaLiniiNoi / refaLinii (#10)', () => {
  const NOU = [{ comanda_id: 9, denumire: 'NOU', cantitate: 1 }]

  it('refuz sigur (4xx) după ștergere → stare „refuz”, liniile vechi puse la loc', async () => {
    const db = fakeDb([], { insert: (s, rows) => (rows[0]?.denumire === 'NOU' ? { data: null, error: { message: 'check violation', code: '23514' }, status: 400 } : null) })
    const m = await insereazaLiniiNoi(db, NOU, VECHI)
    assert.equal(m.stare, 'refuz')
    assert.match(m.mesaj, /puse la loc/)
    assert.deepEqual(db.stare.linii.map(l => l.id), [1, 2])
  })

  it('rezultat necunoscut (rețea / 5xx, scrierea poate fi aplicată) → stare „necunoscut”, fără refacere (ar dubla)', async () => {
    // serverul APLICĂ inserarea, dar răspunsul se pierde
    const db = fakeDb([], { insert: (s, rows) => { s.linii.push(...rows); return { data: null, error: { message: 'gateway timeout' }, status: 504 } } })
    const m = await insereazaLiniiNoi(db, NOU, VECHI)
    assert.equal(m.stare, 'necunoscut')
    assert.match(m.mesaj, /verifică/)
    assert.deepEqual(db.stare.linii.map(l => l.denumire), ['NOU'])
    assert.equal(db.stare.operatii.filter(o => o === 'insert').length, 1)
  })

  it('refacerea cu răspuns pierdut → „necunoscut”, nu „NU au putut fi puse la loc”', async () => {
    const db = fakeDb([], { insert: (s, rows) => { s.linii.push(...rows); return RETEA } })
    const r = await refaLinii(db, VECHI)
    assert.equal(r.stare, 'necunoscut')
    assert.doesNotMatch(r.mesaj, /NU au putut/)
  })

  it('refacerea refuzată sigur → „refuz” cu cerere de refacere manuală', async () => {
    const db = fakeDb([], { insert: () => ({ data: null, error: { message: 'denied' }, status: 403 }) })
    const r = await refaLinii(db, VECHI)
    assert.equal(r.stare, 'refuz')
    assert.match(r.mesaj, /NU au putut/)
  })

  it('succes → null; esecCert doar pe 4xx', async () => {
    assert.equal(await insereazaLiniiNoi(fakeDb([]), NOU, []), null)
    assert.equal(esecCert({ status: 409 }), true)
    assert.equal(esecCert({ status: 0 }), false)
    assert.equal(esecCert({ status: 503 }), false)
    assert.equal(esecCert({}), false)
  })
})
