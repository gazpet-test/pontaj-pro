// TKT-2026-0349 — Oferte probe de presiune pe mai multe tronsoane: calculul, regula de preț 1, pragul pe total, oferta veche = azi, exportul.
// Valorile așteptate vin din surse INDEPENDENTE de codul testat (L25): formula fizică scrisă de mână (π·r²·L, V·P·tarif/debit/60), formulele
// de azi copiate literal de pe origin/main (prefillFromCalc / prefillFromInline) și exportul de pe main înghețat în
// test-fixtures/probe_oferta/export_main.json (generat o dată pe Ofertare.jsx nemodificat; sha256 al sursei în fișier).
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'

vi.mock('./lib/supabase.js', () => ({ supabase: {} }))
vi.mock('./OfertareLicitatii.jsx', () => ({ default: () => null }))
vi.mock('./OfertareBiblioteca.jsx', () => ({ default: () => null }))
const prins = {}
vi.mock('xlsx-js-style', () => ({
  utils: { aoa_to_sheet: rows => { prins.rows = rows; return {} }, book_new: () => ({}), book_append_sheet: (wb, ws) => { prins.ws = ws } },
  writeFile: (wb, nume) => { prins.nume = nume },
}))

import { calcProbe, pretPropusProba, PRAG_MINIM_PROBA_LEI } from './utils/probeCalc.js'
import { pretTronson, agregaTronsoane, defalcareProba, tronsoaneLaDeschidere, lipsaMigrareTronsoane, rezultatNecunoscut,
  tronsoanePentruRpc, antetOferta, MAX_TRONSOANE, ETICHETA_MAX, conflictVersiune, MESAJ_CONFLICT, versiuneCitita, mesajEroareSalvare } from './probeOfertaTronsoane.js'
import { generateOfertaExcel, buildOfertaProbaHtml, taieturiPagini } from './Ofertare.jsx'
import { CAZURI_VECHI } from '../test-fixtures/probe_oferta/cazuri_vechi.js'

const MIG = readFileSync(new URL('../supabase/migrations/20270118a_probe_oferta_tronsoane.sql', import.meta.url), 'utf8').replace(/\r/g, '')
const FIX = JSON.parse(readFileSync(new URL('../test-fixtures/probe_oferta/export_main.json', import.meta.url), 'utf8'))

// catalogul probei: LMF 100 = referința (7 mc/min, 750 lei/h, max 50 bar), un ansamblu cu spor +10%, o pompă de apă
const LMF = { id: 1, cod: 'LMF100', tip_fluid: 'aer', debit_mc_min: 7, tarif_lei_h: 750, presiune_max_bar: 50, consum_motorina_l_h: 20, spor_pct: 0, categorie_transport: 'V1' }
const C2 = { id: 2, cod: 'C2B15', tip_fluid: 'aer', debit_mc_min: 14, tarif_lei_h: 1500, presiune_max_bar: 100, consum_motorina_l_h: 40, spor_pct: 10, categorie_transport: 'V2' }
const APA = { id: 3, tip_fluid: 'apa', debit_l_min: 50, tarif_lei_mc: 12, presiune_max_bar: 200, consum_motorina_l_h: 10, categorie_transport: 'V1' }
const TARIFE = { V1: 42 * 5 * 2, V2: 42 * 8 * 2 }   // 42 km × (5 / 8 lei/km) × 2 dus-întors = 420 / 672 lei
const transport = cat => TARIFE[cat] || 0
// intrarea prețului unui tronson calculat în fereastră (ca `deriva` din Ofertare.jsx)
const tronson = (dExtMm, L, P, cfg) => {
  const r = calcProbe({ dn: { diametru_extern_mm: dExtMm }, lungime_m: L, presiune_bar: P, cfg })
  return { tip_fluid: cfg.tip_fluid, v_conducta_mc: r.v_conducta_mc, presiune_bar: P, durata_proba_h: r.durata_proba_h, durata_pistonare_h: r.durata_pistonare_h,
    tarif_lei_h: cfg.tarif_lei_h, tarif_lei_mc: cfg.tarif_lei_mc, spor_pct: cfg.spor_pct, categorie_transport: cfg.categorie_transport }
}

describe('exemplul din tichet: 10″ la 36 bar + 12″ la 48 bar', () => {
  // de mână: V = π·(Ø/2)²·L; proba LMF = V·P·(750/7)/60; pistonarea = V·3/(debit·60)·tarif
  const t1 = tronson(273.1, 1000, 36, LMF), t2 = tronson(323.9, 800, 48, C2)
  it('volumul și prețul fiecărui tronson (formula fizică, independent de cod)', () => {
    expect(t1.v_conducta_mc).toBeCloseTo(58.5778303, 6)
    expect(t2.v_conducta_mc).toBeCloseTo(65.9176573, 6)
    expect(pretTronson(t1, LMF)).toMatchObject({ ramura: 'referinta', proba_lei: 3765.72, pistonare_lei: 313.81 })
    expect(pretTronson(t2, LMF)).toMatchObject({ ramura: 'referinta', proba_lei: 6215.09, pistonare_lei: 353.13 })   // +10% spor pe referință
  })
  it('regula 1: probele se adună; transportul și pistonarea / uscarea / calibrarea o dată (cea mai mare)', () => {
    const a = agregaTronsoane([t1, t2], { refLMF: LMF, transportPeCategorie: transport })
    expect(a.suma_probe).toBe(9980.81)
    expect(a.proba_lei).toBe(9980.81)
    expect(a.prag_aplicat).toBe(false)
    expect(a.pistonare_lei).toBe(353.13)                      // NU 313,81 + 353,13
    expect([a.uscare_lei, a.calibrare_lei]).toEqual([353.13, 353.13])
    expect(a.transport_lei).toBe(672)                          // V2 (672) > V1 (420), o singură dată
    expect(a.categorie_transport).toBe('V2')
  })
})

describe('pragul minim: o dată, pe totalul probelor', () => {
  const mic = (L, P = 6) => tronson(114.3, L, P, LMF)   // DN100: ~33 / ~55 lei, mult sub prag
  it('două probe mici → totalul ridicat o singură dată la prag (nu 2 × prag)', () => {
    const a = agregaTronsoane([mic(300), mic(500)], { refLMF: LMF })
    expect(a.randuri.map(r => r.proba_lei)).toEqual([32.98, 54.97])
    expect(a.suma_probe).toBe(87.95)
    expect(a.proba_lei).toBe(PRAG_MINIM_PROBA_LEI)
    expect(a.prag_aplicat).toBe(true)
    expect(defalcareProba(a, 7000)).toEqual({ randuri: [32.98, 54.97], ajustare_prag: 6912.05 })
  })
  it('totalul peste prag → fără prag, chiar dacă un tronson singur ar fi sub', () => {
    const mare = tronson(323.9, 1000, 48, C2)   // de mână: 82,397 mc × 48 × 750/7 / 60 × 1,10 = 7768,87
    const a = agregaTronsoane([mic(300), mare], { refLMF: LMF })
    expect(a.randuri[1].proba_lei).toBe(7768.87)
    expect(a.prag_aplicat).toBe(false)
    expect(a.proba_lei).toBe(7801.85)
  })
  // r2 (review TKT-2026-0349 P1): la MAI MULTE tronsoane pragul se aplică pe total ORICARE ar fi ramura, cu sau fără referința LMF.
  //   Valorile: cazurile din review, socotite de mână (5 mc × 12 lei/mc = 60 lei; 1 h × 750 lei/h = 750 lei).
  it('2 tronsoane pe APĂ (60 + 60 = 120 lei) → totalul ridicat la prag', () => {
    const apa = { tip_fluid: 'apa', v_conducta_mc: 5, tarif_lei_mc: 12 }
    for (const refLMF of [LMF, null]) {
      const a = agregaTronsoane([apa, apa], { refLMF })
      expect(a.randuri.map(r => [r.ramura, r.proba_lei])).toEqual([['apa_mc', 60], ['apa_mc', 60]])
      expect([a.suma_probe, a.prag_aplicat, a.proba_lei, a.are_referinta]).toEqual([120, true, PRAG_MINIM_PROBA_LEI, false])
      expect(defalcareProba(a, PRAG_MINIM_PROBA_LEI)).toEqual({ randuri: [60, 60], ajustare_prag: PRAG_MINIM_PROBA_LEI - 120 })
    }
  })
  it('2 tronsoane PNEUMATICE peste limita LMF (60 bar > 50, durata × tarif: 750 + 750) → totalul ridicat la prag', () => {
    const aer = { tip_fluid: 'aer', v_conducta_mc: 5, presiune_bar: 60, durata_proba_h: 1, tarif_lei_h: 750 }
    expect(pretTronson(aer, LMF).ramura).toBe('durata_tarif')
    for (const refLMF of [LMF, null]) {
      const a = agregaTronsoane([aer, aer], { refLMF })
      expect([a.suma_probe, a.prag_aplicat, a.proba_lei, a.are_referinta]).toEqual([1500, true, PRAG_MINIM_PROBA_LEI, false])
    }
  })
  it('amestec apă + durata × tarif, fără referință (catalogul fără LMF100) → tot pragul pe total', () => {
    const apa = tronson(114.3, 300, 40, APA)
    const peste = tronson(114.3, 300, 60, C2)   // 60 bar > 50 (max LMF): referința nu se aplică → durata × tariful orar
    const a = agregaTronsoane([apa, peste], { refLMF: null })
    expect(a.suma_probe).toBeLessThan(PRAG_MINIM_PROBA_LEI)
    expect([a.prag_aplicat, a.proba_lei]).toEqual([true, PRAG_MINIM_PROBA_LEI])
  })
  it('UN singur tronson pe apă / durata × tarif → fără prag, exact ca azi (pragul ține de referință)', () => {
    for (const t of [{ tip_fluid: 'apa', v_conducta_mc: 5, tarif_lei_mc: 12 }, { tip_fluid: 'aer', v_conducta_mc: 5, presiune_bar: 60, durata_proba_h: 1, tarif_lei_h: 750 }]) {
      const a = agregaTronsoane([t], { refLMF: LMF })
      expect(a.prag_aplicat).toBe(false)
      expect(a.proba_lei).toBe(t.tip_fluid === 'apa' ? 60 : 750)
    }
  })
  it('2 tronsoane cu totalul peste prag (apă) → fără prag', () => {
    const apa = { tip_fluid: 'apa', v_conducta_mc: 400, tarif_lei_mc: 12 }   // 4800 + 4800 = 9600 lei
    const a = agregaTronsoane([apa, apa], { refLMF: LMF })
    expect([a.suma_probe, a.prag_aplicat, a.proba_lei]).toEqual([9600, false, 9600])
  })
  it('defalcarea: doar când se adună la ban cu proba din ofertă; altfel un singur rând (null)', () => {
    const a = agregaTronsoane([tronson(273.1, 1000, 36, LMF), tronson(323.9, 800, 48, C2)], { refLMF: LMF })
    expect(defalcareProba(a, 9980.81)).toEqual({ randuri: [3765.72, 6215.09], ajustare_prag: 0 })
    expect(defalcareProba(a, '9980.81')).toEqual({ randuri: [3765.72, 6215.09], ajustare_prag: 0 })
    expect(defalcareProba(a, 9500)).toBe(null)        // prețul modificat de mână
    expect(defalcareProba(null, 9500)).toBe(null)
  })
})

// Formulele de AZI, copiate literal de pe origin/main (src/Ofertare.jsx, prefillFromCalc / prefillFromInline), pe intrarea unui tronson
function prefillAzi(c, refLMF, transp) {
  if (c.tip_fluid === 'aer') {
    const tarif = parseFloat(c.tarif_lei_h || 0)
    const pist = parseFloat(c.durata_pistonare_h||0) * tarif
    const pp = pretPropusProba({ v_conducta_mc: c.v_conducta_mc, presiune_bar: c.presiune_bar, ref: refLMF, spor_pct: c.spor_pct })
    const proba = pp.aplicabil ? pp.pret_final : parseFloat(c.durata_proba_h||0) * tarif
    return { transport_lei:+transp.toFixed(2), pistonare_lei:+pist.toFixed(2), uscare_lei:+pist.toFixed(2), calibrare_lei:+pist.toFixed(2), proba_lei:+proba.toFixed(2) }
  }
  const pu = parseFloat(c.tarif_lei_mc || 0)
  const vMc = parseFloat(c.v_conducta_mc||0)
  return { transport_lei:+transp.toFixed(2), proba_lei:+(vMc*pu).toFixed(2), pistonare_lei:0, uscare_lei:0, calibrare_lei:0 }
}

describe('o ofertă cu UN tronson = exact valorile de azi', () => {
  it('2000 de cazuri aleatoare (aer / apă, referință aplicabilă sau nu, sub / peste prag, fără referință, valori lipsă)', () => {
    let s = 20261128
    const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 }
    const alege = l => l[Math.floor(rnd() * l.length)]
    const ab = []
    for (let i = 0; i < 2000; i++) {
      const cfg = alege([LMF, C2, APA, { ...C2, tarif_lei_h: null }, { ...LMF, spor_pct: 12.5 }])
      const t = {
        tip_fluid: cfg.tip_fluid, v_conducta_mc: alege([rnd() * 300, rnd() * 5, 0, '17.333', null]), presiune_bar: alege([rnd() * 60, 50, 50.0001, 6, '36']),
        durata_proba_h: alege([rnd() * 30, null, '2.5']), durata_pistonare_h: alege([rnd() * 3, 0, null]),
        tarif_lei_h: cfg.tarif_lei_h, tarif_lei_mc: alege([cfg.tarif_lei_mc, '12.75', null]), spor_pct: cfg.spor_pct, categorie_transport: alege([cfg.categorie_transport, 'V9', undefined]),
      }
      const ref = alege([LMF, LMF, null, { ...LMF, presiune_max_bar: 40 }])
      const transp = transport(t.categorie_transport)
      const azi = prefillAzi(t, ref, transp)
      const a = agregaTronsoane([t], { refLMF: ref, transportPeCategorie: transport })
      const nou = { transport_lei: a.transport_lei, pistonare_lei: a.pistonare_lei, uscare_lei: a.uscare_lei, calibrare_lei: a.calibrare_lei, proba_lei: a.proba_lei }
      const canon = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k]]))
      if (canon(nou) !== canon(azi)) ab.push(`${JSON.stringify(t)} ref=${ref?.presiune_max_bar}: ${JSON.stringify(nou)} ≠ ${JSON.stringify(azi)}`)
    }
    expect(ab.slice(0, 3)).toEqual([])
  })
})

describe('exportul unei oferte vechi (un tronson) = exportul de pe main, octet cu octet', () => {
  const normal = h => h.replace(/Generat [^<]*</, 'Generat <DATA><')
  for (const [nume, d] of Object.entries(CAZURI_VECHI)) {
    for (const [forma, date] of [['forma veche (fără tronsoane)', d], ['un tronson, cu etichetă', { ...d, tronsoane: [{ calc: d.calc, eticheta: 'ignorata' }], defalcare: null }]]) {
      it(`${nume} — ${forma}: PDF (HTML) și Excel identice cu main`, async () => {
        expect(normal(buildOfertaProbaHtml(date))).toBe(FIX.cazuri[nume].html)
        await generateOfertaExcel(date)
        expect(JSON.parse(JSON.stringify({ rows: prins.rows, merges: prins.ws['!merges'], cols: prins.ws['!cols'], nume: prins.nume })))
          .toEqual(FIX.cazuri[nume].excel)
      })
    }
  }
  it('fixture-ul e cel generat pe main (sursa și amprenta notate)', () => {
    expect(FIX.sursa).toMatch(/origin\/main e80e43e0/)
    expect(FIX.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(Object.keys(FIX.cazuri).sort()).toEqual(Object.keys(CAZURI_VECHI).sort())
  })
})

describe('exportul pe mai multe tronsoane: rânduri + total', () => {
  const t1 = tronson(273.1, 1000, 36, LMF), t2 = tronson(323.9, 800, 48, C2)
  const a = agregaTronsoane([t1, t2], { refLMF: LMF, transportPeCategorie: transport })
  const calc = (L, P, dn, cfg, h) => ({ tip_fluid: 'aer', lungime_m: L, presiune_bar: P, durata_total_h: h, probe_diametre: { dn_label: dn }, probe_configuratii: { denumire: cfg } })
  const baza = {
    ...CAZURI_VECHI.aer_complet, transport_lei: 672, pistonare_lei: 353.13, uscare_lei: 353.13, calibrare_lei: 353.13, proba_lei: 9980.81,
    discount_pct: 0, discountProba: 0, totalFaraTva: 12000, tva: 2520, totalCuTva: 14520,
    calc: calc(1000, 36, 'DN250', 'LMF 100', 7.25),
    tronsoane: [{ calc: calc(1000, 36, 'DN250', 'LMF 100', 7.25), eticheta: '10″ <b>Domnești</b>' }, { calc: calc(800, 48, 'DN300', '2 compresoare + B15', 4.5), eticheta: '' }],
    defalcare: defalcareProba(a, 9980.81),
  }
  it('Excel: tabelul tronsoanelor (rânduri + total), costurile o dată pe ofertă, proba pe tronsoane', async () => {
    await generateOfertaExcel(baza)
    const r = prins.rows, et = r.map(x => x[0]?.v)
    const iT = et.indexOf('TRONSOANE (2)')
    expect(iT).toBeGreaterThan(0)
    expect(r[iT + 1].map(c => c.v)).toEqual(['Nr', 'Tronson', 'Tip fluid', 'Diametru', 'Lungime (m)', 'Presiune (bar)', 'Durată (h)', 'Configurație'])
    expect(r[iT + 2].map(c => c.v)).toEqual([1, '10″ <b>Domnești</b>', 'Pneumatic (aer)', 'DN250', 1000, 36, 7.25, 'LMF 100'])
    expect(r[iT + 3].map(c => c.v)).toEqual([2, 'Tronson 2', 'Pneumatic (aer)', 'DN300', 800, 48, 4.5, '2 compresoare + B15'])
    expect(r[iT + 4][0].v).toBe('Total')
    expect(r[iT + 4][4].v).toBe(1800)
    expect(r[iT + 4][6].v).toBe(11.75)
    const cost = Object.fromEntries(r.filter(x => x.length === 2 && typeof x[1]?.v === 'number').map(x => [x[0].v, x[1].v]))
    expect(cost['Transport (o dată pe ofertă)']).toBe(672)
    expect(cost['Pistonare (o dată pe ofertă)']).toBe(353.13)
    expect(cost['Stat dispoziție (o dată pe ofertă)']).toBe(1500)
    expect(cost['Probă presiune — Tronson 1 — 10″ <b>Domnești</b>']).toBe(3765.72)
    expect(cost['Probă presiune — Tronson 2']).toBe(6215.09)
    expect(et).not.toContain('PARAMETRI TEHNICI')
    expect(prins.ws['!merges']).toEqual([{ s: { r: iT, c: 0 }, e: { r: iT, c: 7 } }])
  })
  it('Excel: proba modificată de mână → un singur rând „Probă presiune (2 tronsoane)”; prag → rândul de ajustare', async () => {
    await generateOfertaExcel({ ...baza, proba_lei: 9500, defalcare: null })
    const et = prins.rows.map(x => x[0]?.v)
    expect(et).toContain('Probă presiune (2 tronsoane)')
    expect(et.some(v => /Tronson 1 —/.test(v || ''))).toBe(false)
    expect(prins.rows.find(x => x[0]?.v === 'Probă presiune (2 tronsoane)')[1].v).toBe(9500)
    await generateOfertaExcel({ ...baza, proba_lei: 7000, defalcare: { randuri: [32.98, 54.97], ajustare_prag: 6912.05 } })
    const aj = prins.rows.find(x => x[0]?.v === 'Ajustare la prag minim probă (pe total)')
    expect(aj?.[1].v).toBe(6912.05)
  })
  it('PDF: tabelul tronsoanelor, etichetele scăpate HTML, costurile o dată, proba pe tronsoane, locuri de tăiere', () => {
    const h = buildOfertaProbaHtml(baza)
    expect(h).toContain('Parametri tehnici — 2 tronsoane')
    expect(h).toContain('10″ &lt;b&gt;Domnești&lt;/b&gt;')
    expect(h).not.toContain('<b>Domnești</b>')
    expect(h).toContain('Probă presiune — Tronson 2')
    expect(h).toContain(`${new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(6215.09)} lei`)
    expect((h.match(/o dată pe ofertă/g) || []).length).toBe(5)   // transport, pistonare, uscare, calibrare, stat dispoziție
    expect((h.match(/data-taie/g) || []).length).toBeGreaterThan(10)
    expect(h).not.toMatch(/undefined|NaN/)
  })
  it('20 de tronsoane cu etichete lungi: toate rândurile, nimic tăiat din text', () => {
    const tr = Array.from({ length: MAX_TRONSOANE }, (_, i) => ({ calc: calc(100 + i, 10 + i, 'DN' + (100 + i), 'cfg', 1), eticheta: 'X'.repeat(ETICHETA_MAX - 3) + String(i).padStart(3, '0') }))
    const h = buildOfertaProbaHtml({ ...baza, tronsoane: tr, defalcare: null })
    for (let i = 0; i < MAX_TRONSOANE; i++) expect(h).toContain('X'.repeat(ETICHETA_MAX - 3) + String(i).padStart(3, '0'))
    expect(h).toContain(`Parametri tehnici — ${MAX_TRONSOANE} tronsoane`)
  })
})

describe('paginarea PDF (A4) între rânduri', () => {
  it('taie la cel mai jos rând care încape; fără rând, la înălțimea paginii; o pagină dacă încape', () => {
    expect(taieturiPagini(1000, 400, [100, 350, 390, 600, 790, 900])).toEqual([[0, 390], [390, 790], [790, 1000]])
    expect(taieturiPagini(1000, 400, [])).toEqual([[0, 400], [400, 800], [800, 1000]])
    expect(taieturiPagini(300, 400, [100])).toEqual([[0, 300]])
    // locurile din afara paginii (0, ≥ înălțime) se ignoră; 450 e singurul loc pe pagina a doua → tăietura acolo
    expect(taieturiPagini(900, 400, [0, 900, 1200, 450.4])).toEqual([[0, 400], [400, 450], [450, 850], [850, 900]])
  })
})

describe('redeschiderea unei oferte', () => {
  const calc = { id: 5 }
  it('fără rânduri de tronson (ecranul vechi / înainte de migrare) = un tronson, calc_id-ul ofertei', () => {
    expect(tronsoaneLaDeschidere({ calc_id: 101 }, [])).toEqual({ tronsoane: [{ calc_id: 101, eticheta: '', calc: null }], problema: null, vechi: true })
    expect(tronsoaneLaDeschidere({ calc_id: null }, null).tronsoane).toEqual([])
  })
  it('rândurile în ordinea lor (chiar dacă vin amestecate)', () => {
    const r = tronsoaneLaDeschidere({ calc_id: 7 }, [{ ordine: 2, calc_id: 9, eticheta: 'b', probe_calcule: calc }, { ordine: 1, calc_id: 7, eticheta: null, probe_calcule: calc }])
    expect(r.problema).toBe(null)
    expect(r.tronsoane.map(t => [t.calc_id, t.eticheta])).toEqual([[7, ''], [9, 'b']])
  })
  it('neconcordanțele NU se ascund (L18): poziție lipsă, primul tronson ≠ calculul ofertei, calcul invizibil', () => {
    expect(tronsoaneLaDeschidere({ calc_id: 7 }, [{ ordine: 1, calc_id: 7, probe_calcule: calc }, { ordine: 3, calc_id: 9, probe_calcule: calc }]).problema).toMatch(/numerotare/)
    expect(tronsoaneLaDeschidere({ calc_id: 8 }, [{ ordine: 1, calc_id: 7, probe_calcule: calc }]).problema).toMatch(/Primul tronson/)
    expect(tronsoaneLaDeschidere({ calc_id: 7 }, [{ ordine: 1, calc_id: 7, probe_calcule: calc }, { ordine: 2, calc_id: 9, probe_calcule: null }]).problema).toMatch(/nu se poate citi/)
  })
})

describe('erorile: migrare lipsă vs rezultat necunoscut', () => {
  it('migrarea 20270118a neaplicată = doar erorile care numesc obiectele noastre', () => {
    expect(lipsaMigrareTronsoane({ code: 'PGRST202', message: 'Could not find the function public.fn_probe_oferta_salveaza(p_oferta, p_oferta_id, p_tronsoane, p_versiune) in the schema cache' })).toBe(true)
    expect(lipsaMigrareTronsoane({ code: 'PGRST205', message: "Could not find the table 'public.probe_oferta_tronsoane' in the schema cache" })).toBe(true)
    expect(lipsaMigrareTronsoane({ code: '42P01', message: 'relation "public.probe_oferta_tronsoane" does not exist' })).toBe(true)
    expect(lipsaMigrareTronsoane({ code: 'PGRST202', message: 'Could not find the function public.alta_functie' })).toBe(false)
    expect(lipsaMigrareTronsoane({ code: '42501', message: 'probe_oferta_tronsoane' })).toBe(false)
    expect(lipsaMigrareTronsoane(null)).toBe(false)
  })
  it('rețea / fără cod = necunoscut (L05); orice cod PostgreSQL / PostgREST = eșec cert (tranzacția s-a anulat)', () => {
    expect(rezultatNecunoscut({ code: '', message: 'TypeError: Failed to fetch' })).toBe(true)
    expect(rezultatNecunoscut({ message: 'timeout' })).toBe(true)
    for (const code of ['40001', '42501', '22023', '57014', 'PGRST301', '23505']) expect(rezultatNecunoscut({ code })).toBe(false)
  })
  it('(r2) 40001 = conflict de versiune (mesaj clar, nimic salvat); 55P03 = calcul ocupat; versiunea citită doar întreg ≥ 1', () => {
    expect(conflictVersiune({ code: '40001' })).toBe(true)
    for (const e of [{ code: '42501' }, { code: '' }, null]) expect(conflictVersiune(e)).toBe(false)
    expect(mesajEroareSalvare({ code: '40001' })).toBe(MESAJ_CONFLICT)
    expect(MESAJ_CONFLICT).toMatch(/NU s-au salvat/)
    expect(MESAJ_CONFLICT).toMatch(/Reîncarcă oferta/)
    expect(mesajEroareSalvare({ code: '55P03' })).toMatch(/NU s-a salvat/)
    expect(versiuneCitita({ id: 5, versiune: 3 })).toBe(3)
    for (const o of [{ id: 5 }, { id: 5, versiune: null }, { id: 5, versiune: '3' }, { id: 5, versiune: 0 }, { id: 5, versiune: 1.5 }]) expect(versiuneCitita(o)).toBe(null)
    expect(versiuneCitita({ versiune: 3 })).toBe(null)   // ofertă nouă: fără versiune
  })
})

describe('(r2) paritatea parametrilor RPC: ecranul trimite exact semnătura din 20270118a', () => {
  it('fn_probe_oferta_salveaza(p_oferta_id, p_versiune, p_oferta, p_tronsoane)', () => {
    const m = /CREATE FUNCTION public\.fn_probe_oferta_salveaza\(([^)]*)\)/.exec(MIG)
    expect(m[1].split(',').map(x => x.trim().split(' ')[0])).toEqual(['p_oferta_id', 'p_versiune', 'p_oferta', 'p_tronsoane'])
    const JSX = readFileSync(new URL('./Ofertare.jsx', import.meta.url), 'utf8')
    const apel = JSX.slice(JSX.indexOf('supabase.rpc(RPC_SALVEAZA, {'), JSX.indexOf('})', JSX.indexOf('supabase.rpc(RPC_SALVEAZA, {')))
    expect([...apel.matchAll(/\b(p_[a-z_]+):/g)].map(x => x[1]).sort()).toEqual(['p_oferta', 'p_oferta_id', 'p_tronsoane', 'p_versiune'])
  })
})

describe('paritatea ecran ↔ RPC (L19): aceleași câmpuri ca lista albă din 20270118a', () => {
  const lista = nume => { const m = new RegExp(`${nume} constant text\\[\\] := ARRAY\\[([^\\]]*)\\]`).exec(MIG); return m[1].match(/'([a-z_]+)'/g).map(x => x.slice(1, -1)) }
  const f = { data_oferta: '2026-11-28', client: ' C ', localitate: '', distanta_km: '', transport_lei: '1', pistonare_lei: 0, uscare_lei: 0, calibrare_lei: 0, proba_lei: 0,
    stat_dispozitie_lei: 0, extra_lei: 0, discount_pct: 0, inc_pistonare: true, inc_uscare: false, inc_calibrare: true, status: 'draft', observatii: ' ',
    client_contact_nume: 'Ion', client_contact_telefon: '', client_contact_email: '' }
  it('antetul fără contact = v_antet; cu contact = v_antet + v_contact', () => {
    expect(Object.keys(antetOferta(f, 'PP-1', 'nu')).sort()).toEqual(lista('v_antet').sort())
    expect(Object.keys(antetOferta(f, 'PP-1', 'da')).sort()).toEqual([...lista('v_antet'), ...lista('v_contact')].sort())
    expect(antetOferta(f, 'PP-1', 'nu')).toMatchObject({ client: 'C', localitate: null, distanta_km: null, transport_lei: 1, observatii: null })
  })
  it('calculul nou trimis = cheile permise (v_calc_chei), cu toate cele obligatorii; calcul existent = calc_id', () => {
    const r = calcProbe({ dn: { diametru_extern_mm: 273.1 }, lungime_m: 1000, presiune_bar: 36, cfg: LMF })
    const [nou, vechi] = tronsoanePentruRpc([{ rez: r, ci: { tipFluid: 'aer', dnId: '1', lungime: '1000', presiune: '36', configId: '1' }, eticheta: '  10″  ' }, { calc_id: '101', eticheta: '' }])
    expect(Object.keys(nou).sort()).toEqual(['calc_nou', 'eticheta'])
    expect(nou.eticheta).toBe('10″')
    for (const k of Object.keys(nou.calc_nou)) expect(lista('v_calc_chei')).toContain(k)
    for (const k of lista('v_calc_obligatorii')) expect(nou.calc_nou[k]).not.toBeNull()
    expect(nou.calc_nou).toMatchObject({ tip_fluid: 'aer', dn_id: 1, lungime_m: 1000, presiune_bar: 36, config_id: 1 })
    expect(vechi).toEqual({ calc_id: 101, eticheta: null })
  })
  it('limitele din ecran = CHECK-urile / RPC-ul', () => {
    expect(MIG).toContain(`CHECK (ordine BETWEEN 1 AND ${MAX_TRONSOANE})`)
    expect(MIG).toContain(`IF v_n < 1 OR v_n > ${MAX_TRONSOANE} THEN`)
    expect(MIG).toContain(`length(eticheta) <= ${ETICHETA_MAX}`)
    expect(MIG).toContain(`IF length(v_et) > ${ETICHETA_MAX} THEN`)
  })
})
