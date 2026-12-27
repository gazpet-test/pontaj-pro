// Bug hunt 09.12.2026 #13: finalizarea lotului doar cu cantitatea SALVATĂ.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { verificaFinalizare, esecSigur, clasificaFinalizare, migrareLipsa, vedereLipsa, registruIntentie, cheieNoua } from './productieLot.js'

describe('verificaFinalizare (#13)', () => {
  it('cazul din constatare: 10 buc salvate, formularul arată 12 → refuz (salvează întâi)', () => {
    const r = verificaFinalizare({ id: 1, cantitate: 10, status: 'in_lucru' }, '12')
    assert.equal(r.ok, false)
    assert.match(r.eroare, /12/)
    assert.match(r.eroare, /10 buc/)
  })

  it('formular = BD → se finalizează cantitatea din BD', () => {
    assert.deepEqual(verificaFinalizare({ id: 1, cantitate: 10, status: 'in_lucru' }, 10), { ok: true, cant: 10 })
    assert.deepEqual(verificaFinalizare({ id: 1, cantitate: '10', status: null }, ' 10 '), { ok: true, cant: 10 })
  })

  it('lot deja finalizat (dublu-click / alt tab) → refuz', () => {
    assert.equal(verificaFinalizare({ id: 1, cantitate: 10, status: 'finalizat' }, '10').ok, false)
  })

  it('cantitate salvată invalidă (zecimală, 0, lipsă) → refuz; lot inexistent → refuz', () => {
    for (const cantitate of [2.5, 0, null, '']) assert.equal(verificaFinalizare({ id: 1, cantitate, status: 'in_lucru' }, String(cantitate ?? '')).ok, false)
    assert.equal(verificaFinalizare(null, '10').ok, false)
  })

  it('formular gol → refuz', () => {
    assert.equal(verificaFinalizare({ id: 1, cantitate: 10, status: 'in_lucru' }, '').ok, false)
  })
})

describe('esecSigur (L05)', () => {
  it('doar 4xx e eșec sigur; rețea (0), 5xx sau fără status = necunoscut', () => {
    assert.equal(esecSigur({ status: 400 }), true)
    assert.equal(esecSigur({ status: 403 }), true)
    assert.equal(esecSigur({ status: 0 }), false)
    assert.equal(esecSigur({ status: 504 }), false)
    assert.equal(esecSigur({}), false)
  })
})

// 20270322a (N1): finalizarea prin RPC — clasificarea răspunsului și registrul intenției
describe('clasificaFinalizare (RPC fn_productie_lot_finalizeaza)', () => {
  it('ok / deja din răspunsul jsonb', () => {
    assert.equal(clasificaFinalizare({ data: { ok: true, deja: false, serii: ['GZP-FM8-2026-0001'] }, error: null, status: 200 }).fel, 'ok')
    assert.equal(clasificaFinalizare({ data: { ok: true, deja: true, serii: [] }, error: null, status: 200 }).fel, 'deja')
    assert.equal(clasificaFinalizare({ data: null, error: null, status: 200 }).fel, 'necunoscut')
  })
  it('migrarea neaplicată (PGRST202 / 42883): mesaj clar, nu cale veche', () => {
    for (const error of [{ code: 'PGRST202', message: 'Could not find the function public.fn_productie_lot_finalizeaza(...) in the schema cache' }, { code: '42883', message: 'function public.fn_productie_lot_finalizeaza(uuid, bigint, integer, numeric) does not exist' }]) {
      const c = clasificaFinalizare({ data: null, error, status: 404 })
      assert.equal(c.fel, 'lipsa_migrare')
      assert.match(c.text, /20270322a/)
      assert.match(c.text, /nimic nu a fost scris/)
      assert.equal(migrareLipsa(error), true)
    }
    assert.equal(migrareLipsa({ code: 'PT409', message: 'LOT_FINALIZAT' }), false)
  })
  it('refuzurile 4xx ale RPC-ului (PTxxx → status HTTP) = eșec sigur, cu textul pe cod', () => {
    const c = clasificaFinalizare({ data: null, error: { code: 'PT409', message: 'LOT_FINALIZAT', details: 'Lotul e deja finalizat' }, status: 409 })
    assert.equal(c.fel, 'refuz'); assert.match(c.text, /deja finalizat/)
    for (const cod of ['LOT_STARE', 'LOT_INEXISTENT', 'CANTITATE_SCHIMBATA', 'COST_SCHIMBAT', 'COD_SERIE_LIPSA', 'CHEIE_FOLOSITA', 'CHEIE_ALT_CONTINUT', 'LOT_INCHIS', 'NEAUTENTIFICAT', 'CANTITATE_INVALIDA', 'PRODUS_INEXISTENT', 'LOT_SCHIMBAT', 'PARAMETRI']) {
      const r = clasificaFinalizare({ data: null, error: { code: 'PT409', message: cod }, status: 409 })
      assert.equal(r.fel, 'refuz', cod); assert.ok(!/Finalizarea a fost refuzată \(/.test(r.text), 'text dedicat pentru ' + cod)
    }
    const g = clasificaFinalizare({ data: null, error: { code: '42501', message: 'permission denied for function fn_productie_lot_finalizeaza' }, status: 403 })
    assert.equal(g.fel, 'refuz'); assert.match(g.text, /nimic nu a fost scris/)
  })
  it('rețea / 5xx / fără status = necunoscut: cheia rămâne, retrimitere identică', () => {
    for (const r of [{ data: null, error: { message: 'Failed to fetch' } }, { data: null, error: { code: 'XX000', message: 'server' }, status: 500 }]) {
      const c = clasificaFinalizare(r)
      assert.equal(c.fel, 'necunoscut'); assert.match(c.text, /aceeași încercare/)
    }
  })
  it('view-ul loturilor incomplete lipsește (migrarea neaplicată)', () => {
    assert.equal(vedereLipsa({ code: '42P01', message: 'relation "public.v_productie_loturi_incomplete" does not exist' }), true)
    assert.equal(vedereLipsa({ code: 'PGRST205', message: "Could not find the table 'public.v_productie_loturi_incomplete' in the schema cache" }), true)
    assert.equal(vedereLipsa({ code: '42501', message: 'permission denied' }), false)
    assert.equal(vedereLipsa(null), false)
  })
})

describe('registruIntentie (L05, o intrare pe lot în localStorage)', () => {
  const fals = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }
  it('scrie + recitește identic înainte de trimitere; citește doar chei uuid valide; șterge', () => {
    const st = fals(), reg = registruIntentie(st), cheie = cheieNoua()
    assert.match(cheie, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    assert.equal(reg.citeste(7), null)
    assert.equal(reg.scrie(7, cheie, 3, 150.5), true)
    assert.deepEqual([reg.citeste(7).cheie, reg.citeste(7).cantitate, reg.citeste(7).cost], [cheie, 3, 150.5])
    assert.equal(reg.citeste(8), null, 'alt lot = altă intrare')
    st.setItem('productie_lot_finalizare:9', JSON.stringify({ cheie: 'nu-e-uuid' }))
    assert.equal(reg.citeste(9), null, 'cheie coruptă = nimic')
    reg.sterge(7); assert.equal(reg.citeste(7), null)
  })
  it('stocare blocată (setItem aruncă / nu persistă) → scrie() = false (nu se trimite)', () => {
    assert.equal(registruIntentie({ getItem: () => null, setItem: () => { throw new Error('QuotaExceeded') }, removeItem: () => {} }).scrie(1, cheieNoua(), 1, 0), false)
    assert.equal(registruIntentie({ getItem: () => null, setItem: () => {}, removeItem: () => {} }).scrie(1, cheieNoua(), 1, 0), false)
    assert.equal(registruIntentie(undefined).citeste(1), null)
  })
})
