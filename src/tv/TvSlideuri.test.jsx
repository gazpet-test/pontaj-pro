// Slide-urile TV randate static (react-dom/server, fără jsdom — rulează mereu): ce scrie efectiv pe ecran. Date sintetice.
import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
vi.mock('../lib/supabase.js', () => ({ supabase: { from: () => { throw new Error('fără rețea în test') } } }))
import { construiesteSlideuri } from './TvSantier.jsx'
import { progresLucrare } from './tvProgres.js'
import { sumarComenziFurnizor, sumarCereri } from './tvComenzi.js'
import { calculeazaAlerte } from './tvAlerte.js'
import { oameniDinPersonal } from './tvDate.js'

const AZI = '2026-12-31'
const ok = date => ({ ok: true, date })
const baza = (x = {}) => ({
  azi: AZI, ieri: '2026-12-30', termen: { data: null, zile: null },
  oameni: ok(oameniDinPersonal(null)), meteo: ok(null), raport: ok(null), alimentari: ok({ totalLitri: 0, lista: [] }),
  utilaje: ok({ total: 0, functional: 0, defect: 0, service: 0, deep_sleep: 0, necunoscut: 0, probleme: [], dinData: null, vechimeZile: null }),
  tronsoane: ok(progresLucrare([], { total: 0 })), comenzi: ok(sumarComenziFurnizor([], 0, new Map(), AZI)), cereri: ok(sumarCereri([], 0, AZI)),
  magazie: ok([]), alerte: ok(calculeazaAlerte({ azi: AZI })), ...x,
})
const text = (date, id) => { const s = construiesteSlideuri(date).find(x => x.id === id); return renderToStaticMarkup(s.inCurand ? <div>{s.elemente.join('|')}</div> : s.render()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') }

describe('slide-urile noi și cele reparate', () => {
  it('progres: 12 tronsoane cu suduri → primele 4 + „încă 8”; nimic „neînceput”; fără „0%”', () => {
    const t = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, cod: `T${i + 1}`, status: 'neinceput', lungime_planificata_km: 1 }))
    const s = text(baza({ tronsoane: ok(progresLucrare(t, { total: 1200, peTronson: new Map(t.map(r => [String(r.id), 100])) })) }), 'tronsoane')
    expect(s).toContain('100 suduri înregistrate'); expect(s).toContain('și încă 8 tronsoane nefinalizate')
    expect(s).not.toContain('neînceput'); expect(s).not.toContain('0%')
    expect(s).toContain('finalizarea tronsoanelor nu e completată în fișă')
  })
  it('progres fără nicio sudură înregistrată: „Suduri neînregistrate în ERP”, nu „0”', () => {
    const s = text(baza({ tronsoane: ok(progresLucrare([{ id: 1, cod: 'T1', status: 'in_lucru', lungime_planificata_km: 2, nr_suduri_plan: 50 }], { total: 0 })) }), 'tronsoane')
    expect(s).toContain('Suduri neînregistrate în ERP'); expect(s).not.toMatch(/\b0 suduri|0%/)
  })
  it('comenzi: stadiul în cuvinte, întârzierea, „fără termen de livrare”', () => {
    const c = sumarComenziFurnizor([
      { id: 1, numar_comanda: 'CF-1', furnizor_id: 7, status: 'emisa', data_emitere: '2026-12-01', data_livrare_estimata: '2026-12-28' },
      { id: 2, numar_comanda: 'CF-2', furnizor_id: 7, status: 'in_tranzit', data_emitere: '2026-12-05' },
    ], 3, new Map([['7', 'Furnizor Test']]), AZI)
    const s = text(baza({ comenzi: ok(c) }), 'comenzi')
    expect(s).toContain('CF-1 · Furnizor Test'); expect(s).toContain('întârziată 3 z'); expect(s).toContain('pe drum · fără termen de livrare')
  })
  it('cereri: goală = „Nicio cerere deschisă”', () => {
    expect(text(baza(), 'cereri')).toContain('Nicio cerere deschisă.')
  })
  it('alerte: grupate pe tip, cu număr (nu câte un rând pe alertă)', () => {
    const log = Array.from({ length: 9 }, (_, i) => ({ tip: 'revizie_km', nivel: 'critic', asset_id: i + 1 }))
    const a = calculeazaAlerte({ logistica: log, active: log.map(r => ({ id: r.asset_id, nr_inmatriculare: `TST-${r.asset_id}` })), idsSantier: log.map(r => r.asset_id), azi: AZI })
    const s = text(baza({ alerte: ok(a) }), 'alerte')
    expect(s).toContain('Revizie depășită 9'); expect(s).not.toContain('TST-1')
  })
  it('utilaje: lista mai veche de 3 zile e semnalată cu data raportului', () => {
    const u = { total: 1, functional: 1, defect: 0, service: 0, deep_sleep: 0, necunoscut: 0, probleme: [], dinData: '2026-12-20', vechimeZile: 11 }
    expect(text(baza({ utilaje: ok(u) }), 'utilaje')).toContain('Lista e din raportul din 20.12')
    expect(text(baza({ utilaje: ok({ ...u, dinData: '2026-12-29', vechimeZile: 2 }) }), 'utilaje')).not.toContain('Lista e din raportul')
  })
  it('„În curând” nu mai conține comenzile / cererile (au devenit slide-uri reale)', () => {
    const s = text(baza(), 'in_curand')
    expect(s).not.toMatch(/Comenzi|cereri/i)
    expect(construiesteSlideuri(baza()).map(x => x.id)).toEqual(expect.arrayContaining(['comenzi', 'cereri']))
  })
})
