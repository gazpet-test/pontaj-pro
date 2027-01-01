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

// r2 (P2): slide-ul Vremea folosește același helper ca fila și banda de ploaie: următoarele 3 zile DUPĂ DATĂ pe ceasul ecranului,
// probabilitate lipsă = „—”, nu 0%. Calendar scris de mână: 31.12.2026 joi, 01.01 vineri, 02.01 sâmbătă, 03.01 duminică.
describe('slide-ul Vremea (r2)', () => {
  const textLa = (date, acumMs) => renderToStaticMarkup(construiesteSlideuri(date, acumMs).find(x => x.id === 'vremea').render()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  const z = (data, prob, precip_mm) => ({ data, prob, precip_mm, min: -1, max: 4, icon: 'cloudy.png', vreme: 'Cloudy', rafale_kph: 20 })
  const meteo = prognoza => ok({ site_id: 40, curent: { temp: 2, icon: 'cloudy.png', vreme: 'Cloudy', vant_kph: 8 }, alerte: [], actualizat_la: '2026-12-31T09:30:00+02:00', prognoza })
  const JOI_10 = Date.parse('2026-12-31T10:00:00+02:00')
  it('prognoza de IERI: mâine, poimâine, răspoimâine după dată (nu azi), ziua lipsă spusă, „—” la probabilitatea lipsă, data prognozei fără oră', () => {
    const s = textLa(baza({ meteo: meteo([z('2026-12-30', 10, 0), z('2026-12-31', 10, 0), z('2027-01-01', null, 0), z('2027-01-02', 20, 0)]) }), JOI_10)
    expect(s).toMatch(/vineri .*sâmbătă .*duminică/)
    expect(s).not.toContain('joi')                                              // azi nu e „următoarea zi”
    expect(s).toContain('lipsește din prognoză')                                // duminica nu e în prognoza de ieri
    expect(s).toContain('ploaie —')
    expect(s).not.toMatch(/ploaie 0%/)
    expect(s).toContain('Prognoza e veche (din 30.12.2026): nu se poate spune dacă plouă.')
    expect(s).toContain('prognoza din 30.12.2026')
    expect(s).not.toMatch(/fără ploaie/i)
  })
  it('aceeași prognoză pe ceasul de acum: la 01:00 în ziua următoare zilele se mută (ceasul ecranului, nu al citirii)', () => {
    const d = baza({ meteo: meteo([z('2026-12-31', 10, 0), z('2027-01-01', 10, 0), z('2027-01-02', 90, 8), z('2027-01-03', 10, 0), z('2027-01-04', 10, 0)]) })
    const joi = textLa(d, JOI_10)
    expect(joi).toMatch(/vineri .*sâmbătă .*duminică/)
    expect(joi).toContain('Ploaie sâmbătă: pregătiți lucrări în atelier / interior.')
    const vineri = textLa(d, Date.parse('2027-01-01T01:00:00+02:00'))          // prognoza de ieri, acceptată până la 02:00
    expect(vineri).toMatch(/sâmbătă .*duminică .*luni/)
    expect(vineri).not.toContain('vineri')
  })
})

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
  it('urgențe de șantier (20270401a, #1569 r1): numărul + tip / tronson / termen, FĂRĂ titlu / descriere / nume; tabel lipsă = slide ascuns; citire picată = eroare, nu „0”', () => {
    // chiar dacă datele ar conține titlul / descrierea / responsabilul (ex. un client vechi), slide-ul nu le afișează
    const u = i => ({ tip: 'drum_blocat', tronson: `T${i + 1}`, termen: '2027-01-01', titlu: `Ion Popescu ${i}`, descriere: 'Vasile', responsabil_nume: 'IONESCU ANA' })
    const t = ok({ instalat: true, nr: 8, urgente: Array.from({ length: 8 }, (_, i) => u(i)) })
    const s = renderToStaticMarkup(construiesteSlideuri(baza({ tichete: t }), Date.parse('2026-12-31T10:00:00+02:00')).find(x => x.id === 'tichete').render())
      .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
    expect(s).toContain('8 urgențe deschise'); expect(s).toContain('Drum blocat / inundat - T1 - până mâine'); expect(s).toContain('Drum blocat / inundat - T6 - până mâine')
    expect(s).not.toContain('T7'); expect(s).toContain('și încă 2')
    expect(s).not.toMatch(/Popescu|Vasile|IONESCU/)
    expect(text(baza({ tichete: ok({ instalat: true, nr: 0, urgente: [] }) }), 'tichete')).toContain('Nicio urgență de șantier deschisă.')
    expect(construiesteSlideuri(baza({ tichete: ok({ instalat: false, nr: 0, urgente: [] }) })).map(x => x.id)).not.toContain('tichete')
    expect(construiesteSlideuri(baza()).map(x => x.id)).not.toContain('tichete')
    const e = text(baza({ tichete: { ok: false, eroare: 'cod 57014' } }), 'tichete')
    expect(e).toContain('nu s-au putut citi'); expect(e).not.toMatch(/\b0\b/)
  })
  it('„În curând” nu mai conține comenzile / cererile (au devenit slide-uri reale)', () => {
    const s = text(baza(), 'in_curand')
    expect(s).not.toMatch(/Comenzi|cereri/i)
    expect(construiesteSlideuri(baza()).map(x => x.id)).toEqual(expect.arrayContaining(['comenzi', 'cereri']))
  })
})
