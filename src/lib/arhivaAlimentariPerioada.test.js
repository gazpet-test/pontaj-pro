// #16 (bug hunt 09.12.2026): filtrul de perioadă din arhiva de alimentări, pe zile din Europe/Bucharest.
// Valorile așteptate sunt scrise de mână din calendar (L25), nu calculate cu codul testat.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { intervalPerioada } from './arhivaAlimentari.js'
import { ziBucuresti } from '../adminAlerte.js'

describe('intervalPerioada (#16)', () => {
  it('1 decembrie, 00:30 la București (30.11 22:30 UTC): luna începe pe 01.12, nu pe 30.11', () => {
    const azi = ziBucuresti(new Date('2026-11-30T22:30:00Z'))
    assert.equal(azi, '2026-12-01')
    assert.deepEqual(intervalPerioada('luna', azi), { startDate: '2026-12-01', endDate: '2026-12-01' })
    assert.deepEqual(intervalPerioada('an', azi), { startDate: '2026-01-01', endDate: '2026-12-01' })
    assert.deepEqual(intervalPerioada('azi', azi), { startDate: '2026-12-01', endDate: '2026-12-01' })
    assert.deepEqual(intervalPerioada('ieri', azi), { startDate: '2026-11-30', endDate: '2026-11-30' })
  })

  it('1 ianuarie, 00:30 la București (31.12 22:30 UTC): anul și luna încep pe 01.01.2027', () => {
    const azi = ziBucuresti(new Date('2026-12-31T22:30:00Z'))
    assert.equal(azi, '2027-01-01')
    assert.deepEqual(intervalPerioada('an', azi), { startDate: '2027-01-01', endDate: '2027-01-01' })
    assert.deepEqual(intervalPerioada('luna', azi), { startDate: '2027-01-01', endDate: '2027-01-01' })
    assert.deepEqual(intervalPerioada('ieri', azi), { startDate: '2026-12-31', endDate: '2026-12-31' })
    assert.deepEqual(intervalPerioada('sapt', azi), { startDate: '2026-12-25', endDate: '2027-01-01' })
    assert.deepEqual(intervalPerioada('3luni', azi), { startDate: '2026-10-01', endDate: '2027-01-01' })
  })

  it('ora de vară (UTC+3): 29.03.2027 00:30 la București = 28.03 21:30 UTC', () => {
    const azi = ziBucuresti(new Date('2027-03-28T21:30:00Z'))
    assert.equal(azi, '2027-03-29')
    assert.deepEqual(intervalPerioada('luna', azi), { startDate: '2027-03-01', endDate: '2027-03-29' })
  })

  it('3 luni: ziua inexistentă în luna țintă se revarsă ca la vechiul setMonth (31.05 → 03.03)', () => {
    assert.deepEqual(intervalPerioada('3luni', '2026-05-31'), { startDate: '2026-03-03', endDate: '2026-05-31' })
    assert.deepEqual(intervalPerioada('3luni', '2026-12-15'), { startDate: '2026-09-15', endDate: '2026-12-15' })
  })

  it('perioadele fără interval fix (toate / custom / necunoscută) întorc null-uri', () => {
    for (const p of ['toate', 'custom', 'altceva', undefined]) {
      assert.deepEqual(intervalPerioada(p, '2026-12-09'), { startDate: null, endDate: null })
    }
  })

  it('ziua curentă lipsă sau invalidă = eroare, nu interval tăcut greșit', () => {
    assert.throws(() => intervalPerioada('luna', null))
    assert.throws(() => intervalPerioada('luna', '09.12.2026'))
    assert.throws(() => intervalPerioada('luna', '2026-02-30'))
  })
})
