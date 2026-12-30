// Teste pe ordinea listelor filei „👥 Echipe” (echipePlanListe.js). Date SINTETICE. Așteptările sunt scrise de mână din regulile owner-ului (30.12.2026),
// nu calculate cu funcțiile testate (L25). Pornit din testele colegului (livrare_echipe/echipePlanListe.test.js), extins.
import { describe, it, expect } from 'vitest'
import { pontajPeZile, ziReferinta, verdictPontaj, samantaDinPontaj, ordineUtilaje, etichetaAlimentare, sectiuniNealocati, marcajeZi, literePeOm, ultimaZiCuEchipe } from './echipePlanListe.js'
import { creeazaPlan, preiaPlan, muta } from './echipePlanLogica.js'

let idP = 0
// rând de pontaj: om, zi, normă (null = prezent), ora înregistrării (pentru ordinea pontării)
const p = (employee_id, date, norma = null, ora = '07:00', site_id = 1, extra = {}) => ({ id: ++idP, employee_id, date, norma, site_id, created_at: `${date}T${ora}:00Z`, ...extra })
const ids = pz => zi => pz.zile.get(zi)?.prezenti

describe('pontajul pe zile și ziua de referință', () => {
  it('prezent = norma goală, absent = cod; ordinea pontării = created_at, apoi id; alt șantier și rânduri stricate nu intră', () => {
    const pz = pontajPeZile([p(3, '2026-12-22', null, '07:30'), p(1, '2026-12-22', null, '07:10'), p(2, '2026-12-22', 'CO'), p(9, '2026-12-22', null, '06:00', 2),
      { id: 99, employee_id: 4, date: '2026-12-22', norma: null, site_id: 1, created_at: '2026-12-22T07:10:00.000+00:00' },   // același moment ca 1, id mai mare
      null, p(5, '2026-02-30'), p(6, '2026-12-22', 7)], 1)
    expect(ids(pz)('2026-12-22')).toEqual([1, 4, 3]); expect([...pz.zile.get('2026-12-22').absenti]).toEqual([2])
    expect(pz.ignorate.length).toBe(3)
    expect(verdictPontaj(pz, 1, '2026-12-22')).toBe('prezent'); expect(verdictPontaj(pz, 2, '2026-12-22')).toBe('absent')
    expect(verdictPontaj(pz, 7, '2026-12-22')).toBe('nepontat'); expect(verdictPontaj(pz, 1, '2026-12-23')).toBe(null)
  })
  it('luni după weekend → vinerea; după Crăciun → ultima zi cu PREZENȚI (zilele cu doar absențe se sar); aceeași zi nu se ia', () => {
    const pz = pontajPeZile([p(1, '2026-12-23'), p(2, '2026-12-23'), p(1, '2026-12-24'), p(1, '2026-12-25', 'LL'), p(2, '2026-12-25', 'LL'), p(2, '2026-12-28', 'CO'), p(1, '2026-12-28')], 1)
    expect(pz.cuPrezenti).toEqual(['2026-12-23', '2026-12-24', '2026-12-28'])
    expect(ziReferinta(pz, '2026-12-28')).toBe('2026-12-24')   // vineri 25 = doar absențe (sărbătoare) → joi 24
    expect(ziReferinta(pz, '2026-12-29')).toBe('2026-12-28')   // pontajul de azi contează pentru mâine
    expect(ziReferinta(pz, '2026-12-23')).toBe(null)
    // numai absențe în trecut = nicio zi de referință
    expect(ziReferinta(pontajPeZile([p(1, '2026-12-20', 'CO'), p(2, '2026-12-21', 'BO')], 1), '2026-12-28')).toBe(null)
  })
  it('pontaj introdus târziu: rândul adăugat după celelalte ajunge la finalul zilei lui, fără să mute ziua de referință; un om și prezent și absent = prezent, raportat', () => {
    const pz = pontajPeZile([p(1, '2026-12-24', null, '07:00'), p(2, '2026-12-24', null, '07:05'), p(3, '2026-12-24', null, '07:00', 1, { created_at: '2026-12-27T19:00:00Z' }),
      p(4, '2026-12-24', 'CO'), p(4, '2026-12-24', null, '08:00')], 1)
    expect(ids(pz)('2026-12-24')).toEqual([1, 2, 4, 3]); expect(pz.neclari).toEqual([{ zi: '2026-12-24', employee_id: 4 }])
  })
})

describe('sămânța din pontaj (când nu există nicio zi planificată)', () => {
  it('prezenții din ultima zi anterioară, grupați după echipa din instruiri (A, B…), fără echipă = grup separat, primii; ordinea pontării în grup', () => {
    const pz = pontajPeZile([p(5, '2026-12-24', null, '06:50'), p(1, '2026-12-24', null, '07:00'), p(2, '2026-12-24', null, '07:01'), p(3, '2026-12-24', null, '07:02'), p(4, '2026-12-24', null, '07:03'), p(6, '2026-12-24', 'CO')], 1)
    const s = samantaDinPontaj({ pz, luni: '2026-12-28', echipaInstruiri: new Map([[1, 'B'], [2, 'A'], [4, 'B'], [6, 'A'], [3, 'x']]) })
    expect(s.zi).toBe('2026-12-24')
    expect(s.echipe).toEqual([{ id: 'p:A', nume: 'Echipa A' }, { id: 'p:B', nume: 'Echipa B' }])
    expect(s.baza).toEqual({ 'o:1': 'p:B', 'o:2': 'p:A', 'o:4': 'p:B' })   // 6 absent nu intră; 3 cu literă invalidă = fără echipă
    expect(s.faraEchipa).toEqual([5, 3]); expect(s.ordineOameni).toEqual([5, 3, 2, 1, 4])
    expect(samantaDinPontaj({ pz, luni: '2026-12-24' }).zi).toBe(null)
  })
})

// planul de test: 6 oameni, echipele A / B preluate din joi 24.12; săptămâna 28.12 – 03.01
function planTest() {
  const resurse = [1, 2, 3, 4, 5, 6].map(e => ({ cheie: 'o:' + e, eticheta: 'Om ' + e })).concat([{ cheie: 'u:10', eticheta: 'Utilaj 10' }, { cheie: 'm:11', eticheta: 'Mașină 11' }, { cheie: 'u:12', eticheta: 'Remorcă 12' }])
  return preiaPlan({ sursa: { zi: '2026-12-24', echipe: [{ id: 'p:A', nume: 'Echipa A' }, { id: 'p:B', nume: 'Echipa B' }], baza: { 'o:1': 'p:A', 'o:2': 'p:A', 'o:3': 'p:B' } }, saptamana: '2026-12-28', resurse, sursaPreluare: 'pontaj' }).plan
}
const toate = sect => sect.flatMap(s => s.chei)

describe('„Nealocați” pe secțiuni + marcajele zilei (pontaj făcut / lipsă / parțial / citire eșuată)', () => {
  const pontajVechi = [p(4, '2026-12-24', null, '06:00'), p(1, '2026-12-24', null, '07:00'), p(2, '2026-12-24', null, '07:01'), p(5, '2026-12-24', null, '07:02')]
  const echipaLaZi = (c, z) => (z === '2026-12-24' ? ({ 'o:1': 'p:A', 'o:2': 'p:A', 'o:5': 'p:B' })[c] ?? null : null)
  it('pontajul zilei LIPSĂ (luni dimineață): pontații din ultima zi (fără echipă întâi, apoi pe echipe), alții pliați; nimeni dispărut', () => {
    const plan = planTest(), pz = pontajPeZile(pontajVechi, 1)
    const s = sectiuniNealocati({ plan, i: 0, pz, echipaLaZi })
    expect(s.map(x => [x.id, x.chei, x.pliat])).toEqual([['pontati', ['o:4', 'o:5'], false], ['alti', ['o:6'], true], ['alte_active', ['m:11', 'u:12', 'u:10'], true]])
    expect(s[0].titlu).toBe('Pontați 24.12')
    expect(toate(s).sort()).toEqual(['m:11', 'o:4', 'o:5', 'o:6', 'u:10', 'u:12'])   // exact Nealocații, o singură dată
    const m = marcajeZi({ plan, i: 0, pz })
    expect(m['o:3']).toEqual([{ text: 'nepontat 24.12', ton: 'nepontat' }])   // în echipă, dar nu era la ultimul pontaj: rămâne în echipă
    expect(m['o:1']).toBeUndefined(); expect(m['o:4']).toBeUndefined()
    expect(plan.alocare['o:3'][0]).toBe('p:B')
  })
  it('pontajul zilei FĂCUT: nou pontat = sus cu „nou”; absent rămâne în echipă marcat „absent”; nepontatul din echipă = „nepontat <zi>”', () => {
    const plan = planTest(), pz = pontajPeZile([...pontajVechi, p(6, '2026-12-28', null, '06:30'), p(1, '2026-12-28', 'CO'), p(4, '2026-12-28'), p(2, '2026-12-28')], 1)
    const s = sectiuniNealocati({ plan, i: 0, pz, echipaLaZi })
    expect(s.map(x => [x.id, x.chei])).toEqual([['noi', ['o:6']], ['pontati', ['o:4', 'o:5']], ['alte_active', ['m:11', 'u:12', 'u:10']]])
    const m = marcajeZi({ plan, i: 0, pz })
    expect(m['o:6']).toEqual([{ text: 'nou', ton: 'nou' }]); expect(m['o:1']).toEqual([{ text: 'absent', ton: 'absent' }]); expect(plan.alocare['o:1'][0]).toBe('p:A')
    expect(m['o:3']).toEqual([{ text: 'nepontat 28.12', ton: 'nepontat' }]); expect(m['o:2']).toBeUndefined()
    expect(m['o:4']).toBeUndefined()   // era și joi: nu e „nou”
  })
  it('pontaj PARȚIAL (doar câțiva pontați până acum) și introdus TÂRZIU: cei nepontați încă nu dispar, cei noi urcă sus', () => {
    const plan = planTest()
    const pz1 = pontajPeZile([...pontajVechi, p(2, '2026-12-28')], 1)
    expect(sectiuniNealocati({ plan, i: 0, pz: pz1, echipaLaZi }).map(x => x.id)).toEqual(['pontati', 'alti', 'alte_active'])
    const pz2 = pontajPeZile([...pontajVechi, p(2, '2026-12-28'), p(6, '2026-12-28', null, '07:00', 1, { created_at: '2026-12-28T16:40:00Z' })], 1)
    expect(sectiuniNealocati({ plan, i: 0, pz: pz2, echipaLaZi })[0]).toMatchObject({ id: 'noi', chei: ['o:6'] })
    expect(plan.ordine.every(c => toate(sectiuniNealocati({ plan, i: 0, pz: pz2, echipaLaZi })).includes(c) || plan.alocare[c][0] !== null)).toBe(true)
  })
  it('ziua a doua din săptămână folosește pontajul zilei dinainte (din plan: echipa din ziua aceea)', () => {
    const plan = muta(planTest(), ['o:2'], null, { mod: 'de_la', zi: '2026-12-29' }).plan
    const pz = pontajPeZile([...pontajVechi, p(5, '2026-12-28', null, '06:00'), p(2, '2026-12-28', null, '06:10'), p(1, '2026-12-28', null, '06:20')], 1)
    const eLa = (c, z) => { const k = plan.zile.indexOf(z); return k >= 0 ? plan.alocare[c][k] : null }
    const s = sectiuniNealocati({ plan, i: 1, pz, echipaLaZi: eLa })
    expect(s[0]).toMatchObject({ id: 'pontati', titlu: 'Pontați 28.12', chei: ['o:5', 'o:2'] })   // 5 fără echipă luni → primul; 2 era în A luni
  })
  it('citirea pontajului EȘUATĂ: echipele preluate rămân, oamenii nealocați într-o secțiune vizibil marcată (nu listă goală)', () => {
    const plan = planTest()
    const s = sectiuniNealocati({ plan, i: 0, pz: null })
    expect(s[0]).toMatchObject({ id: 'alti', titlu: 'Angajați (pontajul nu s-a putut citi)', chei: ['o:4', 'o:5', 'o:6'] })
    expect(plan.alocare['o:1'][0]).toBe('p:A')
    expect(marcajeZi({ plan, i: 0, pz: null })).toEqual({})
  })
})

const ut = extra => ordineUtilaje({ zi: '2026-12-28', siteId: 1, active: [], alimentari: [], alocateLogistica: [], ...extra })
describe('utilajele în ordinea alimentărilor pe șantier', () => {
  it('ultimele 3 zile CU alimentări (nu calendaristice), cea mai recentă sus, la aceeași dată id descrescător; viitorul nu contează', () => {
    const active = [1, 2, 3, 4, 5, 6, 7].map(id => ({ id }))
    const alimentari = [{ id: 1, active_id: 1, data_alimentare: '2026-12-18', site_id: 1 }, { id: 2, active_id: 2, data_alimentare: '2026-12-22', site_id: 1 },
      { id: 3, active_id: 3, data_alimentare: '2026-12-23', site_id: 1 }, { id: 4, active_id: 4, data_alimentare: '2026-12-23', site_id: 1 },
      { id: 5, active_id: 5, data_alimentare: '2026-12-24', site_id: 1 }, { id: 6, active_id: 6, data_alimentare: '2026-12-29', site_id: 1 }]
    const r = ut({ active, alimentari })
    // luni 28 după Crăciun: zilele cu alimentări = 24, 23, 22 (nu 26–28 calendaristic, care ar da o listă goală)
    expect(r.recente.map(x => x.id)).toEqual([5, 4, 3, 2]); expect(r.faraRecenta.map(x => x.id)).toEqual([1, 6, 7])
    expect(r.info.get('5').eticheta).toBe('alimentat acum 4 zile'); expect(r.info.get('1').eticheta).toBe('alimentat 18.12.2026')
    expect(r.info.get('6').ultimaLocal).toBe(null)   // alimentarea din 29 e după ziua planificată
  })
  it('etichete: azi / ieri / acum N zile / data; aceeași zi = „alimentat azi”', () => {
    expect(etichetaAlimentare('2026-12-28', '2026-12-28')).toBe('alimentat azi'); expect(etichetaAlimentare('2026-12-27', '2026-12-28')).toBe('alimentat ieri')
    expect(etichetaAlimentare('2026-12-26', '2026-12-28')).toBe('alimentat acum 2 zile'); expect(etichetaAlimentare('2026-12-01', '2026-12-28')).toBe('alimentat 01.12.2026')
    expect(etichetaAlimentare('2026-12-29', '2026-12-28')).toBe(null)
  })
  it('a doua secțiune: întâi cele alimentate cândva pe șantier (după dată), apoi cele din alocarea logistică, apoi restul; utilajul NOU nealimentat e acolo', () => {
    const active = [{ id: 30 }, { id: 31 }, { id: 32 }, { id: 33 }, { id: 99 }, { id: 40 }, { id: 41 }]
    const alimentari = [{ id: 1, active_id: 31, data_alimentare: '2026-11-02', site_id: 1 }, { id: 2, active_id: 32, data_alimentare: '2026-11-20', site_id: 1 },
      { id: 3, active_id: 30, data_alimentare: '2026-12-27', site_id: 1 }, { id: 4, active_id: 40, data_alimentare: '2026-12-26', site_id: 1 }, { id: 5, active_id: 41, data_alimentare: '2026-12-22', site_id: 1 }]
    const r = ut({ active, alimentari, alocateLogistica: [33] })
    expect(r.recente.map(x => x.id)).toEqual([30, 40, 41]); expect(r.faraRecenta.map(x => x.id)).toEqual([32, 31, 33, 99])
    // șantier cu alimentări rare: „ultimele 3 zile cu alimentări” pot fi vechi de săptămâni (regula e pe zile cu alimentări, nu calendaristice)
    expect(ut({ active, alimentari: alimentari.slice(0, 3) }).recente.map(x => x.id)).toEqual([30, 32, 31])
  })
  it('CORECTURI față de modulul livrat: marcat „fără alimentare” dar alimentat recent = la „recente”; alimentarea fără șantier = „în altă parte”', () => {
    const active = [{ id: 1, faraAlimentare: true }, { id: 2, faraAlimentare: true }, { id: 3 }, { id: 4 }]
    const alimentari = [{ id: 1, active_id: 1, data_alimentare: '2026-12-27', site_id: 1 }, { id: 2, active_id: 3, data_alimentare: '2026-12-20', site_id: 1 },
      { id: 3, active_id: 3, data_alimentare: '2026-12-26', site_id: null }, { id: 4, active_id: 4, data_alimentare: '2026-12-27', site_id: 2 }]
    const r = ut({ active, alimentari })
    expect(r.recente.map(x => x.id)).toEqual([1, 3]); expect(r.faraAlimentare.map(x => x.id)).toEqual([2]); expect(r.faraRecenta.map(x => x.id)).toEqual([4])
    expect(r.ignorate).toEqual([])   // rândul cu site_id NULL NU e ignorat
    expect(r.info.get('3').altSantier).toBe(true)   // alimentat după aceea fără șantier
    expect(r.info.get('4').altSantier).toBe(true); expect(r.info.get('1').altSantier).toBe(false)
  })
  it('alimentat pe ALT șantier mai recent = avertisment; mai vechi pe alt șantier = nimic', () => {
    const r = ut({ active: [{ id: 1 }, { id: 2 }], alimentari: [{ id: 1, active_id: 1, data_alimentare: '2026-12-20', site_id: 1 }, { id: 2, active_id: 1, data_alimentare: '2026-12-24', site_id: 7 },
      { id: 3, active_id: 2, data_alimentare: '2026-12-24', site_id: 1 }, { id: 4, active_id: 2, data_alimentare: '2026-12-10', site_id: 7 }] })
    expect(r.info.get('1').altSantier).toBe(true); expect(r.info.get('2').altSantier).toBe(false)
  })
  it('200 de utilaje și 5.000 de alimentări (peste plafonul de 1000): fiecare utilaj o singură dată, rezultat identic la ordine inversată', () => {
    const active = Array.from({ length: 200 }, (_, i) => ({ id: i + 1 }))
    const alimentari = Array.from({ length: 5000 }, (_, i) => ({ id: i + 1, active_id: i % 200 + 1, site_id: i % 7 ? 1 : (i % 2 ? 2 : null), data_alimentare: `2026-12-${String(i % 28 + 1).padStart(2, '0')}` }))
    const a = ut({ active, alimentari }), b = ut({ active: [...active].reverse(), alimentari: [...alimentari].reverse() })
    expect(a.recente).toEqual(b.recente); expect(a.faraRecenta).toEqual(b.faraRecenta)
    const tot = [...a.recente, ...a.faraRecenta, ...a.faraAlimentare].map(x => x.id)
    expect(tot).toHaveLength(200); expect(new Set(tot).size).toBe(200)
  })
  it('vândute înaintea zilei = scoase; rânduri stricate raportate, nu ascunse', () => {
    const r = ut({ active: [{ id: 1, vandut: true, data_vanzare: '2026-12-01' }, { id: 2, vandut: true, data_vanzare: '2027-01-15' }, { id: 3 }, null], alimentari: [null, { id: 5, active_id: 3, site_id: 1, data_alimentare: '2026-13-01' }] })
    expect(r.faraRecenta.map(x => x.id)).toEqual([2, 3]); expect(r.ignorate).toHaveLength(3)
  })
  it('secțiunile utilajelor din Nealocați: deschisă „alimentate recent”, pliate celelalte; cele din echipe rămân în echipe; marcajele', () => {
    const plan = muta(planTest(), ['u:10'], 'p:A', { mod: 'saptamana' }).plan
    const u = ordineUtilaje({ zi: '2026-12-28', siteId: 1, active: [{ id: 10 }, { id: 11 }, { id: 12, faraAlimentare: true }],
      alimentari: [{ id: 1, active_id: 11, site_id: 1, data_alimentare: '2026-12-24' }, { id: 2, active_id: 10, site_id: 1, data_alimentare: '2026-12-27' }, { id: 3, active_id: 10, site_id: 3, data_alimentare: '2026-12-28' }] })
    const s = sectiuniNealocati({ plan, i: 0, pz: pontajPeZile([], 1), utilaje: u })
    expect(s.filter(x => x.tip === 'activ').map(x => [x.id, x.chei, x.pliat])).toEqual([['recente', ['m:11'], false], ['fara_alimentare', ['u:12'], true]])
    const m = marcajeZi({ plan, i: 0, pz: null, utilaje: u })
    expect(m['u:10']).toEqual([{ text: 'alimentat ieri', ton: 'alimentare' }, { text: 'ultima alimentare pe alt șantier', ton: 'alt_santier' }])
    expect(m['m:11']).toEqual([{ text: 'alimentat acum 4 zile', ton: 'alimentare' }])
    // alimentările necitite: o singură secțiune, marcată, fără ordine inventată
    expect(sectiuniNealocati({ plan, i: 0, pz: null, utilaje: null }).at(-1)).toMatchObject({ id: 'alte_active', titlu: 'Utilaje și mașini (alimentările nu s-au putut citi)', chei: ['m:11', 'u:12'] })
  })
})

describe('regula secțiunilor: fiecare cheie din Nealocați apare EXACT o dată, pe planuri aleatoare', () => {
  it('300 de zile de pontaj aleator × mutări aleatoare', () => {
    let s = 11
    const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648)
    const resurse = Array.from({ length: 60 }, (_, i) => ({ cheie: 'o:' + (i + 1), eticheta: 'Om ' + (i + 1) })).concat(Array.from({ length: 30 }, (_, i) => ({ cheie: (i % 4 ? 'u:' : 'm:') + (100 + i), eticheta: 'A ' + i })))
    let plan = creeazaPlan({ saptamana: '2026-12-28', resurse, echipe: [{ id: 'a', nume: 'A' }, { id: 'b', nume: 'B' }] }).plan
    for (let k = 0; k < 300; k++) {
      const rows = []
      for (let d = 20; d <= 31; d++) for (let e = 1; e <= 60; e++) if (rnd() < 0.5) rows.push(p(e, `2026-12-${d}`, rnd() < 0.1 ? 'CO' : null, `0${Math.floor(rnd() * 9)}:00`))
      const pz = pontajPeZile(rows, 1)
      const alim = Array.from({ length: 40 }, (_, j) => ({ id: j + 1, active_id: 100 + Math.floor(rnd() * 30), site_id: rnd() < 0.8 ? 1 : null, data_alimentare: `2026-12-${String(15 + Math.floor(rnd() * 16)).padStart(2, '0')}` }))
      const i = Math.floor(rnd() * 7)
      const u = ordineUtilaje({ zi: plan.zile[i], siteId: 1, alimentari: alim, active: Array.from({ length: 30 }, (_, j) => ({ id: 100 + j, faraAlimentare: j % 9 === 0 })) })
      plan = muta(plan, [resurse[Math.floor(rnd() * 90)].cheie], rnd() < 0.3 ? null : rnd() < 0.5 ? 'a' : 'b', { mod: ['zi', 'de_la', 'saptamana'][Math.floor(rnd() * 3)], zi: plan.zile[i] }).plan
      const nea = plan.ordine.filter(c => plan.alocare[c][i] === null)
      const tot = toate(sectiuniNealocati({ plan, i, pz, utilaje: u, echipaLaZi: () => null }))
      expect(tot.length).toBe(nea.length); expect(new Set(tot)).toEqual(new Set(nea))
    }
  })
})

describe('instruirile: echipa pe om și ultima zi cu echipe (runda 2, varianta B)', () => {
  const r = (id, data, employee_id, echipa, prezent = true) => ({ id, data, employee_id, echipa, prezent })
  it('doar literele A–Z ale celor prezenți; absenții, literele invalide și id-urile stricate nu intră', () => {
    const m = literePeOm([r(1, '2027-03-12', 5, 'A'), r(2, '2027-03-12', 6, 'b'), r(3, '2027-03-12', 7, 'AB'), r(4, '2027-03-12', 8, 'C', false), r(5, '2027-03-12', 'x', 'D'), r(6, '2027-03-12', 9, null)])
    expect([...m.entries()]).toEqual([[5, 'A']])
  })
  it('ultima zi = cea mai recentă cu cel puțin un om prezent cu literă validă; nimic valid = null', () => {
    expect(ultimaZiCuEchipe([r(1, '2027-03-10', 5, 'A'), r(2, '2027-03-12', 6, 'B'), r(3, '2027-03-15', 7, 'C', false), r(4, '2027-03-16', 8, '?'), r(5, '2027-13-01', 9, 'A')])).toBe('2027-03-12')
    expect(ultimaZiCuEchipe([r(1, '2027-03-15', 7, 'C', false), r(2, '2027-03-16', 8, null)])).toBeNull()
    expect(ultimaZiCuEchipe([])).toBeNull(); expect(ultimaZiCuEchipe(null)).toBeNull()
  })
})

// n oameni prezenți în ziua dată
const zi = (d, n) => Array.from({ length: n }, (_, k) => p(k + 1, d))
describe('ziua de referință = ultima zi NORMALĂ de lucru (decizia owner-ului 30.12.2026, A)', () => {
  it('sărbătorile cu foarte puțini oameni se sar; o zi la jumătate din prezența obișnuită e normală, una sub jumătate nu', () => {
    const sarb = [...zi('2026-12-15', 60), ...zi('2026-12-16', 60), ...zi('2026-12-17', 60), ...zi('2026-12-18', 58), ...zi('2026-12-21', 29), ...zi('2026-12-22', 20), ...zi('2026-12-29', 4)]
    // mediana (4, 20, 29, 58, 60, 60, 60) = 58: pragul 29
    expect(ziReferinta(pontajPeZile(sarb, 1), '2026-12-30')).toBe('2026-12-21')
    const sub = sarb.filter(r => !(r.date === '2026-12-21' && r.employee_id === 29))   // 28 de oameni: sub jumătate
    expect(ziReferinta(pontajPeZile(sub, 1), '2026-12-30')).toBe('2026-12-18')
    // când lucrul reîncepe, ziua nouă e referința
    expect(ziReferinta(pontajPeZile([...sub, ...zi('2027-01-08', 45)], 1), '2027-01-11')).toBe('2027-01-08')
  })
  it('doar zilele dinaintea celei planificate contează (și la mediană); șantier mic: 2–4 oameni = zile normale; o singură zi = ea', () => {
    const pz = pontajPeZile([...zi('2026-12-21', 3), ...zi('2026-12-22', 4), ...zi('2026-12-23', 2), ...zi('2026-12-28', 50), ...zi('2026-12-29', 50)], 1)
    expect(ziReferinta(pz, '2026-12-28')).toBe('2026-12-23')
    expect(ziReferinta(pontajPeZile(zi('2026-12-22', 1), 1), '2026-12-28')).toBe('2026-12-22')
  })
})
