// 18.12.2026 (decizia owner-ului): Camion / Cap tractor (peste 3,5 t, taxa pe km TollRo) nu mai cer rovinietă la declarația tehnică;
// autoturismele / autoutilitarele o cer în continuare. Aceeași regulă în view (20270229d, poate_emite_declaratie).
import { describe, it, expect } from 'vitest'
import { cerinteAplicabile, faraRovinieta } from './lib/declaratieTehnicaCerinte.js'

const st = cat_tip => ({ clasa: 'auto', cat_tip, service_ok: true, itp_ok: true, itp_exp: '2027-01-01', rca_ok: true, rca_exp: '2027-01-01', rovinieta_ok: false, rovinieta_exp: null })

describe('rovinieta la declarația tehnică', () => {
  it('Camion / Cap tractor: fără rovinietă în cerințe', () => {
    for (const t of ['Camion', 'Cap tractor']) expect(cerinteAplicabile(st(t)).map(c => c.key)).toEqual(['service', 'itp', 'rca'])
  })
  it('Autoturism / Autoutilitară: rovinieta rămâne cerută', () => {
    for (const t of ['Autoturism', 'Autoutilitară']) expect(cerinteAplicabile(st(t)).map(c => c.key)).toEqual(['service', 'itp', 'rca', 'rovinieta'])
  })
  it('remorcile și utilajele: neschimbate', () => {
    expect(cerinteAplicabile({ ...st('Remorcă'), clasa: 'tractat' }).map(c => c.key)).toEqual(['itp', 'rca'])
    expect(cerinteAplicabile({ clasa: 'utilaj', service_ok: true, necesita_iscir: false }).map(c => c.key)).toEqual(['service'])
  })
  it('20270321a (D11): service_ok NULL = „nu se știe” (ore necunoscute), nu „la zi”', () => {
    const u = cerinteAplicabile({ clasa: 'utilaj', service_ok: null, necesita_iscir: false })
    expect(u).toEqual([{ key: 'service', label: 'Service: ore necunoscute (de verificat)', ok: false, exp: null, necunoscut: true }])
    const a = cerinteAplicabile({ ...st('Autoturism'), service_ok: null })
    expect(a.find(c => c.key === 'service')).toMatchObject({ ok: false, necunoscut: true })
    expect(cerinteAplicabile({ clasa: 'utilaj', service_ok: false, necesita_iscir: false })[0]).toEqual({ key: 'service', label: 'Service la zi', ok: false, exp: null })
    expect(cerinteAplicabile({ clasa: 'utilaj', service_ok: true, necesita_iscir: false })[0]).toEqual({ key: 'service', label: 'Service la zi', ok: true, exp: null })
  })
  it('faraRovinieta doar pe categorie, exact', () => {
    expect([faraRovinieta('Camion'), faraRovinieta('Cap tractor'), faraRovinieta('camion'), faraRovinieta('Autoutilitară'), faraRovinieta(null)]).toEqual([true, true, false, false, false])
  })
})

// L19: aceeași listă în SQL (migrarea 20270229d, condiția din poate_emite_declaratie) și în JS (TIPURI_FARA_ROVINIETA)
import { readFileSync } from 'node:fs'
import { TIPURI_FARA_ROVINIETA } from './lib/declaratieTehnicaCerinte.js'
describe('paritatea SQL ↔ JS a regulii', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20270229d_logistica_rovinieta_peste_3_5t.sql', import.meta.url), 'utf8')
  it('condiția din view folosește exact lista din ecran', () => {
    const m = sql.match(/AND \(dv\.exp IS NOT NULL OR \(cat\.cat_tip = ANY \(ARRAY\[([^\]]+)\]\)\)\)/)
    expect(m).not.toBeNull()
    expect(m[1].split(',').map(x => x.trim().replace(/^'|'::text$/g, ''))).toEqual([...TIPURI_FARA_ROVINIETA])
  })
  it('tipurile fără rovinietă sunt în clasa „auto” a view-ului (altfel regula n-ar avea efect)', () => {
    const auto = sql.match(/WHEN c\.tip = ANY \(ARRAY\[([^\]]+)\]\) THEN 'auto'::text/)
    const lista = auto[1].split(',').map(x => x.trim().replace(/^'|'::text$/g, ''))
    for (const t of TIPURI_FARA_ROVINIETA) expect(lista).toContain(t)
  })
})

// A152: rovinieta veche la Camion / Cap tractor nu mai e alertă (documente flotă, Administrator → Alerte, TV)
import { rovinietaNeaplicabila } from './lib/declaratieTehnicaCerinte.js'
import { alerteFlota } from './adminAlerte.js'
describe('A152 — rovinieta veche la vehiculele peste 3,5 t', () => {
  it('doar documentul „Rovinietă” al unui Camion / Cap tractor; categoria necunoscută lasă alerta', () => {
    expect(rovinietaNeaplicabila('Rovinietă', { logistica_categorii: { tip: 'Camion' } })).toBe(true)
    expect(rovinietaNeaplicabila('Rovinieta', { cat_tip: 'Cap tractor' })).toBe(true)
    expect(rovinietaNeaplicabila('ITP', { logistica_categorii: { tip: 'Camion' } })).toBe(false)
    expect(rovinietaNeaplicabila('Rovinietă', { logistica_categorii: { tip: 'Autoutilitară' } })).toBe(false)
    expect(rovinietaNeaplicabila('Rovinietă', { id: 1 })).toBe(false)
    expect(rovinietaNeaplicabila('Rovinietă', null)).toBe(false)
  })
  it('Administrator → Alerte (flotă): rovinieta expirată a camionului dispare, ITP-ul lui și rovinieta autoutilitarei rămân', () => {
    const assets = [{ id: 1, nr_inmatriculare: 'CAMION', stare: 'Functional', logistica_categorii: { tip: 'Camion' } },
      { id: 2, nr_inmatriculare: 'DUBA', stare: 'Functional', logistica_categorii: { tip: 'Autoutilitară' } }]
    const types = [{ id: 10, nume: 'Rovinietă' }, { id: 11, nume: 'ITP' }]
    const docs = [{ id: 100, active_id: 1, entitate_tip: 'activ', tip_id: 10, data_expirare: '2026-05-18' },
      { id: 101, active_id: 1, entitate_tip: 'activ', tip_id: 11, data_expirare: '2026-05-18' },
      { id: 102, active_id: 2, entitate_tip: 'activ', tip_id: 10, data_expirare: '2026-05-18' }]
    const ids = alerteFlota(docs, assets, types, '2026-12-18').map(a => String(a.id))
    expect(ids.some(x => x.includes('100'))).toBe(false)
    expect(ids.some(x => x.includes('101'))).toBe(true)
    expect(ids.some(x => x.includes('102'))).toBe(true)
  })
})
