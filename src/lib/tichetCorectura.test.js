import { describe, expect, it } from 'vitest'
import { CAMPURI, citesteCorectura, poateDecide, construiesteDecizie, statusDupaDecizie, amprentaCorectura } from './tichetCorectura.js'

const rand = { pontaj_id: 43912, employee_id: 90, angajat: 'PANTEA CONSTANTIN', data: '2026-11-20', camp: 'ore', inainte: '0', dupa: '8' }
const metadata = () => ({ alta_cheie: 'păstrată', corectura_pontaj: { versiune: 1, generat_la: '2026-12-10T12:00:00Z', randuri: [{ ...rand }], nota: 'Notă' } })
const profil = { id: 'profil-1', name: 'Owner', email: 'owner@example.test', is_owner: true }
const acum = '2026-12-11T12:00:00Z'

describe('citesteCorectura', () => {
  it('acceptă structura validă și lista câmpurilor din contract', () => {
    const date = metadata()
    expect(CAMPURI).toEqual(['ore', 'diurna', 'supliment_hrana', 'zi_stearsa', 'zi_adaugata', 'norma'])
    expect(citesteCorectura(date)).toEqual({ ok: true, corectura: date.corectura_pontaj })
    for (const camp of ['ore', 'diurna', 'supliment_hrana', 'zi_stearsa', 'zi_adaugata', 'norma']) {
      expect(citesteCorectura({ corectura_pontaj: { versiune: 1, randuri: [{ ...rand, camp }] } }).ok).toBe(true)
    }
  })
  it('distinge lipsa de structura invalidă', () => {
    expect(citesteCorectura({})).toEqual({ ok: false, motiv: 'lipsa' })
    expect(citesteCorectura({ corectura_pontaj: null })).toEqual({ ok: false, motiv: 'Corectură invalidă' })
  })
  it.each([
    ['versiune', { versiune: 2 }], ['rânduri goale', { randuri: [] }],
    ['angajat gol', { randuri: [{ ...rand, angajat: '  ' }] }],
    ['dată', { randuri: [{ ...rand, data: '20.11.2026' }] }],
    ['câmp', { randuri: [{ ...rand, camp: 'necunoscut' }] }],
    ['înainte', { randuri: [{ ...rand, inainte: 0 }] }],
    ['după', { randuri: [{ ...rand, dupa: null }] }],
    ['rând invalid', { randuri: [null] }],
  ])('refuză %s', (_caz, modificare) => {
    const date = metadata()
    Object.assign(date.corectura_pontaj, modificare)
    const rezultat = citesteCorectura(date)
    expect(rezultat.ok).toBe(false)
    expect(rezultat.motiv).toEqual(expect.any(String))
    expect(rezultat.motiv).not.toBe('lipsa')
  })
})

describe('poateDecide', () => {
  it('permite numai ownerului în analiză, fără decizie', () => {
    const argumente = { profil, tichet: { status: 'in_analiza' }, corectura: metadata().corectura_pontaj }
    expect(poateDecide(argumente)).toBe(true)
    expect(poateDecide({ ...argumente, profil: { ...profil, is_owner: false } })).toBe(false)
    expect(poateDecide({ ...argumente, tichet: { status: 'atribuit' } })).toBe(false)
    expect(poateDecide({ ...argumente, corectura: { ...argumente.corectura, decizie: {} } })).toBe(false)
    expect(poateDecide({ ...argumente, corectura: null })).toBe(false)
  })
})

describe('construiesteDecizie', () => {
  it('păstrează datele și nu modifică intrarea', () => {
    const date = metadata()
    const copie = structuredClone(date)
    const rezultat = construiesteDecizie({ metadataCurenta: date, valoare: 'aprobat', profil, motiv: '  ', acum })
    expect(date).toEqual(copie)
    expect(rezultat).toEqual({ ok: true, metadata: { alta_cheie: 'păstrată', corectura_pontaj: { versiune: 1, generat_la: '2026-12-10T12:00:00Z', randuri: [{ pontaj_id: 43912, employee_id: 90, angajat: 'PANTEA CONSTANTIN', data: '2026-11-20', camp: 'ore', inainte: '0', dupa: '8' }], nota: 'Notă', decizie: { valoare: 'aprobat', de: 'profil-1', de_nume: 'Owner', la: '2026-12-11T12:00:00Z', motiv: null } } } })
    expect(rezultat.metadata).not.toBe(date)
    expect(rezultat.metadata.corectura_pontaj).not.toBe(date.corectura_pontaj)
  })
  it('cere motiv pentru respingere și îl curăță', () => {
    const argumente = { metadataCurenta: metadata(), valoare: 'respins', profil, acum }
    expect(construiesteDecizie({ ...argumente, motiv: ' ab ' }).ok).toBe(false)
    expect(construiesteDecizie(argumente).ok).toBe(false)
    expect(construiesteDecizie({ ...argumente, motiv: '  greșit  ' }).metadata.corectura_pontaj.decizie).toEqual({ valoare: 'respins', de: 'profil-1', de_nume: 'Owner', la: '2026-12-11T12:00:00Z', motiv: 'greșit' })
  })
  it('refuză o a doua decizie și valori necunoscute', () => {
    const date = metadata()
    date.corectura_pontaj.decizie = { valoare: 'aprobat' }
    expect(construiesteDecizie({ metadataCurenta: date, valoare: 'respins', profil, motiv: 'motiv', acum }).ok).toBe(false)
    expect(construiesteDecizie({ metadataCurenta: metadata(), valoare: 'altceva', profil, acum }).ok).toBe(false)
    expect(construiesteDecizie({ metadataCurenta: {}, valoare: 'aprobat', profil, acum })).toEqual({ ok: false, motiv: 'lipsa' })
  })
  it('folosește emailul sau null când numele lipsește', () => {
    const argumente = { metadataCurenta: metadata(), valoare: 'aprobat', acum }
    expect(construiesteDecizie({ ...argumente, profil: { id: 'x', email: 'a@b.ro' } }).metadata.corectura_pontaj.decizie.de_nume).toBe('a@b.ro')
    expect(construiesteDecizie({ ...argumente, profil: { id: 'x' } }).metadata.corectura_pontaj.decizie.de_nume).toBeNull()
  })
})

it('maparea statusului refuză valori necunoscute', () => {
  expect(statusDupaDecizie('aprobat')).toBe('in_lucru')
  expect(statusDupaDecizie('respins')).toBe('respins')
  expect(() => statusDupaDecizie('altceva')).toThrow()
})

describe('validarea câmpurilor afișate (Jak #1375 r1 P1-2)', () => {
  it.each([
    ['notă obiect', { nota: {} }],
    ['dată inexistentă 30.02', { randuri: [{ ...rand, data: '2026-02-30' }] }],
    ['lună 13', { randuri: [{ ...rand, data: '2026-13-01' }] }],
    ['decizie cu valoare necunoscută', { decizie: { valoare: 'altceva', de: 'x', la: '2026-12-11T10:00:00Z' } }],
    ['decizie fără autor', { decizie: { valoare: 'aprobat', la: '2026-12-11T10:00:00Z' } }],
    ['decizie fără dată', { decizie: { valoare: 'aprobat', de: 'x', la: 'ieri' } }],
    ['decizie cu motiv obiect', { decizie: { valoare: 'respins', de: 'x', la: '2026-12-11T10:00:00Z', motiv: {} } }],
    ['generat_la număr', { generat_la: 5 }],
  ])('refuză %s', (_caz, modificare) => {
    const date = metadata()
    Object.assign(date.corectura_pontaj, modificare)
    expect(citesteCorectura(date).ok).toBe(false)
  })
  it('acceptă 29.02 în an bisect și o decizie completă', () => {
    const date = metadata()
    date.corectura_pontaj.randuri = [{ ...rand, data: '2028-02-29' }]
    date.corectura_pontaj.decizie = { valoare: 'respins', de: 'profil-1', de_nume: 'Owner', la: '2026-12-11T10:00:00Z', motiv: 'greșit' }
    expect(citesteCorectura(date).ok).toBe(true)
  })
})

describe('amprentaCorectura', () => {
  it('aceeași previzualizare → aceeași amprentă; orice rând / notă / generat_la schimbat → alta', () => {
    const a = metadata().corectura_pontaj
    expect(amprentaCorectura(a)).toBe(amprentaCorectura(metadata().corectura_pontaj))
    expect(amprentaCorectura({ ...a, randuri: [{ ...rand, dupa: '9' }] })).not.toBe(amprentaCorectura(a))
    expect(amprentaCorectura({ ...a, nota: 'alta' })).not.toBe(amprentaCorectura(a))
    expect(amprentaCorectura({ ...a, generat_la: '2026-12-11T00:00:00Z' })).not.toBe(amprentaCorectura(a))
  })
  it('decizia nu schimbă amprenta (amprenta e a previzualizării)', () => {
    const a = metadata().corectura_pontaj
    expect(amprentaCorectura({ ...a, decizie: { valoare: 'aprobat' } })).toBe(amprentaCorectura(a))
  })
  it('null → null', () => { expect(amprentaCorectura(null)).toBeNull() })
})
