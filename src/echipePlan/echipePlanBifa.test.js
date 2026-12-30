// Teste pe bifa „Echipă completă” (echipePlanLogica.js). Date SINTETICE. Așteptările vin dintr-un model independent: componența
// fiecărei echipe pe zile, recalculată aici din alocare (L25) — nu din funcțiile testate.
import { describe, it, expect } from 'vitest'
import {
  creeazaPlan, muta, echipaNoua, redenumeste, seteazaSarcina, dizolva, istoricNou, aplica, anuleaza, reface, diferente, aplicaDiferente, editeazaEchipa,
  marcheazaCompleta, echipeComplete, bifePierdute, avertismenteEchipa, preiaPlan, ziPlanificata, genereazaSintetic, prng, calculeazaAvertismente,
  schimbaTrecutul, ruleazaMutariAleatoare, echipeSchimbate,
} from './echipePlanLogica.js'

const LUNI = '2027-03-22'
function plan3({ complete = true } = {}) {
  return creeazaPlan({
    saptamana: LUNI,
    resurse: [{ cheie: 'o:1', eticheta: 'Om A' }, { cheie: 'o:2', eticheta: 'Om B' }, { cheie: 'o:3', eticheta: 'Om C' }, { cheie: 'u:10', eticheta: 'Utilaj X' }],
    echipe: [{ id: 'a', nume: 'Echipa A', completa: complete }, { id: 'b', nume: 'Echipa B', completa: complete }, { id: 'c', nume: 'Echipa C', completa: complete }],
    alocare: { 'o:1': Array(7).fill('a'), 'o:2': Array(7).fill('b'), 'o:3': Array(7).fill('c'), 'u:10': Array(7).fill(null) },
  }).plan
}
const bife = p => Object.fromEntries(p.echipe.map(e => [e.id, e.completa]))
// modelul: echipa → [zi → membri sortați]
const componenta = (p, id) => p.zile.map((z, i) => p.ordine.filter(c => p.alocare[c][i] === id).sort().join(','))

describe('bifa „Echipă completă”', () => {
  it('intră în plan doar ca `true` explicit; numărătorul „N din M”', () => {
    const p = creeazaPlan({ saptamana: LUNI, echipe: [{ id: 'a', nume: 'A', completa: true }, { id: 'b', nume: 'B', completa: 'da' }, { id: 'c', nume: 'C' }] }).plan
    expect(bife(p)).toEqual({ a: true, b: false, c: false })
    expect(echipeComplete(p)).toEqual({ complete: 1, total: 3 })
    expect(echipeComplete(creeazaPlan({ saptamana: LUNI }).plan)).toEqual({ complete: 0, total: 0 })
  })
  it('marcare / demarcare explicită; refuz = același obiect (echipă necunoscută, deja în starea cerută)', () => {
    const p = plan3({ complete: false })
    const r = marcheazaCompleta(p, 'b', true)
    expect(r.ok).toBe(true); expect(bife(r.plan)).toEqual({ a: false, b: true, c: false })
    expect(r.plan.echipe[0]).toBe(p.echipe[0])                     // celelalte echipe rămân aceleași obiecte
    expect(r.plan.alocare).toBe(p.alocare)                          // bifa nu atinge membrii
    expect(marcheazaCompleta(r.plan, 'b', true)).toMatchObject({ ok: false, plan: r.plan })
    expect(marcheazaCompleta(p, 'zz', true)).toMatchObject({ ok: false, plan: p })
    expect(marcheazaCompleta(p, 'a', false)).toMatchObject({ ok: false, plan: p })
    expect(bife(marcheazaCompleta(r.plan, 'b', false).plan)).toEqual({ a: false, b: false, c: false })
  })
  it('orice mutare în / din echipă scoate bifa DOAR echipelor atinse (sursă + țintă), în orice mod; refuzul păstrează bifa', () => {
    const p = plan3()
    const r1 = muta(p, ['o:1'], 'b', { mod: 'zi', zi: '2027-03-25' })
    expect(bife(r1.plan)).toEqual({ a: false, b: false, c: true }); expect(r1.plan.echipe[2]).toBe(p.echipe[2])
    expect(bifePierdute(p, r1.plan).map(e => e.id)).toEqual(['a', 'b'])
    const r2 = muta(p, ['o:3'], null, { mod: 'de_la', zi: '2027-03-27' })          // spre Nealocați: doar sursa
    expect(bife(r2.plan)).toEqual({ a: true, b: true, c: false })
    const r3 = muta(p, ['u:10'], 'a', { mod: 'saptamana' })                         // din Nealocați: doar ținta
    expect(bife(r3.plan)).toEqual({ a: false, b: true, c: true })
    const r4 = muta(p, ['o:1'], 'a', { mod: 'saptamana' })                          // deja acolo = refuz, nimic pierdut
    expect(r4.ok).toBe(false); expect(r4.plan).toBe(p)
    const r5 = muta(p, ['o:1', 'o:2'], 'c', { mod: 'zi', zi: '2027-03-22', azi: '2027-03-24' })   // zi trecută = refuz
    expect(r5.ok).toBe(false); expect(bife(r5.plan)).toEqual({ a: true, b: true, c: true })
  })
  it('redenumirea, sarcina și dizolvarea (echipa rămâne în zilele trecute) scot bifa; echipa nouă pornește nebifată', () => {
    const p = plan3()
    expect(bife(redenumeste(p, 'a', 'Echipa Sudură').plan).a).toBe(false)
    expect(bife(seteazaSarcina(p, 'b', { tip: 'tronson', valoare: 'T2' }).plan)).toEqual({ a: true, b: false, c: true })
    const d = dizolva(p, 'c', { azi: '2027-03-24' })
    expect(d.ramane).toBe(true); expect(bife(d.plan)).toEqual({ a: true, b: true, c: false })
    const n = echipaNoua(p, 'Echipa D')
    expect(n.plan.echipe.at(-1).completa).toBe(false); expect(echipeComplete(n.plan)).toEqual({ complete: 3, total: 4 })
  })
  it('anularea readuce bifa, refacerea o scoate din nou (bifa e în starea planului)', () => {
    const p = plan3({ complete: false })
    let ist = istoricNou(p)
    ist = aplica(ist, marcheazaCompleta(ist.prezent, 'a', true))
    ist = aplica(ist, muta(ist.prezent, ['o:2'], 'a', { mod: 'saptamana' }))
    expect(ist.prezent.echipe[0].completa).toBe(false)
    ist = anuleaza(ist); expect(ist.prezent.echipe[0].completa).toBe(true)
    ist = reface(ist); expect(ist.prezent.echipe[0].completa).toBe(false)
    ist = anuleaza(anuleaza(ist)); expect(ist.prezent).toBe(p)
  })
  it('săptămâna preluată (copiată) pornește NEBIFATĂ, cu aceleași echipe și membri', () => {
    const p = plan3()
    const urm = preiaPlan({ sursa: ziPlanificata(p, 6), saptamana: '2027-03-29', resurse: p.ordine.map(c => p.resurse[c]) }).plan
    expect(urm.echipe.map(e => e.id)).toEqual(['a', 'b', 'c']); expect(echipeComplete(urm)).toEqual({ complete: 0, total: 3 })
    expect(urm.alocare['o:2']).toEqual(Array(7).fill('b'))
  })
  it('diferențele (salvarea viitoare) conțin schimbările bifei', () => {
    const p = plan3({ complete: false })
    const q = marcheazaCompleta(marcheazaCompleta(p, 'a', true).plan, 'c', true).plan
    expect(diferente(p, q).complete).toEqual([{ id: 'a', de: false, la: true }, { id: 'c', de: false, la: true }])
    expect(diferente(p, q).gol).toBe(false); expect(diferente(p, p).gol).toBe(true)
  })
  it('avertismentele echipei: doar membrii ei, doar zilele în care sunt în echipă și care se mai pot schimba; fără note discrete', () => {
    const p = muta(plan3(), ['o:2'], 'a', { mod: 'zi', zi: '2027-03-26' }).plan   // o:2 în A doar vineri
    const harta = {}
    for (const c of p.ordine) harta[c] = p.zile.map(() => [])
    harta['o:1'][0] = [{ cod: 'x', nivel: 'grav', text: 'grav luni' }]            // luni = trecut (azi miercuri)
    harta['o:1'][3] = [{ cod: 'x', nivel: 'grav', text: 'grav joi' }, { cod: 'n', nivel: 'nota', text: 'notă' }]
    harta['o:2'][4] = [{ cod: 'y', nivel: 'atentie', text: 'atenție vineri' }]
    harta['o:2'][5] = [{ cod: 'y', nivel: 'grav', text: 'grav sâmbătă, dar în B' }]
    harta['o:3'][3] = [{ cod: 'z', nivel: 'neverificat', text: 'alt echipă' }]
    const a = avertismenteEchipa(p, harta, 'a', { azi: '2027-03-24' })
    expect(a).toEqual({ grav: [{ cheie: 'o:1', zi: '2027-03-25', text: 'grav joi' }], atentie: [{ cheie: 'o:2', zi: '2027-03-26', text: 'atenție vineri' }], neverificat: [] })
    expect(avertismenteEchipa(p, harta, 'a').grav.map(g => g.text)).toEqual(['grav luni', 'grav joi'])
  })
  it('5.000 de mutări aleatoare (sămânță fixă, 150 / 80 / 12): după FIECARE, echipa cu componența schimbată pierde bifa, celelalte o păstrează', () => {
    let p = genereazaSintetic({ saptamana: LUNI, samanta: 3 }).plan
    for (const e of p.echipe) p = marcheazaCompleta(p, e.id, true).plan
    const rnd = prng(11), alege = a => a[Math.floor(rnd() * a.length)]
    let aplicate = 0, pierderi = 0, remarcari = 0
    for (let k = 0; k < 5000; k++) {
      const sel = [...new Set(Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => alege(p.ordine)))]
      const tinta = rnd() < 0.15 ? null : alege(p.echipe).id
      const r = muta(p, sel, tinta, { mod: alege(['de_la', 'zi', 'saptamana']), zi: alege(p.zile) })
      if (!r.ok) { expect(r.plan).toBe(p); continue }
      aplicate++
      for (const e of p.echipe) {
        const dupa = r.plan.echipe.find(x => x.id === e.id)
        const schimbata = componenta(p, e.id).join('|') !== componenta(r.plan, e.id).join('|')
        if (schimbata) { expect(dupa.completa).toBe(false); if (e.completa) pierderi++ } else expect(dupa.completa).toBe(e.completa)
      }
      p = r.plan
      // din când în când se remarcă o echipă (bifa revine doar explicit)
      if (rnd() < 0.2) { const e = alege(p.echipe); const m = marcheazaCompleta(p, e.id, true); if (m.ok) { p = m.plan; remarcari++ } }
    }
    expect(aplicate).toBeGreaterThan(4000); expect(pierderi).toBeGreaterThan(500); expect(remarcari).toBeGreaterThan(500)
  })
  it('bifa trece dus-întors prin diferente / aplicaDiferente (și pe echipa nouă); payload-ul care nu pornește din planul inițial e refuzat', () => {
    const p = plan3({ complete: false })
    let q = marcheazaCompleta(p, 'a', true).plan
    const n = echipaNoua(q, 'Echipa D'); q = marcheazaCompleta(n.plan, n.id, true).plan
    q = muta(q, ['u:10'], n.id, { mod: 'saptamana' }).plan                         // D pierde bifa
    q = marcheazaCompleta(q, n.id, true).plan                                       // și o primește din nou
    const d = diferente(p, q)
    expect(d.complete).toEqual([{ id: 'a', de: false, la: true }, { id: n.id, de: false, la: true }])
    const r = aplicaDiferente(p, d)
    expect(bife(r)).toEqual(bife(q))
    // de greșit, valori ne-booleene, dublură, echipă necunoscută / dizolvată
    expect(() => aplicaDiferente(p, { ...d, complete: [{ id: 'a', de: true, la: false }] })).toThrow(/nu pornește/)
    expect(() => aplicaDiferente(p, { ...d, complete: [{ id: 'a', de: 0, la: 1 }] })).toThrow(/invalidă/)
    expect(() => aplicaDiferente(p, { ...d, complete: [{ id: 'a', de: false, la: false }] })).toThrow(/invalidă/)
    expect(() => aplicaDiferente(p, { ...d, complete: [d.complete[0], d.complete[0]] })).toThrow(/dublată/)
    expect(() => aplicaDiferente(p, { ...d, complete: [{ id: 'zz', de: false, la: true }] })).toThrow(/nu pornește/)
    const p2 = plan3()
    const dz = diferente(p2, dizolva(p2, 'c').plan)
    expect(() => aplicaDiferente(p2, { ...dz, complete: [{ id: 'c', de: true, la: false }] })).toThrow(/nu pornește/)
    // debifarea (true → false) trece la fel
    const q2 = marcheazaCompleta(p2, 'b', false).plan
    expect(bife(aplicaDiferente(p2, diferente(p2, q2)))).toEqual({ a: true, b: false, c: true })
  })
  it('contractul bifei (runda 3): echipa SCHIMBATĂ fără intrare în `complete` = serverul îi scoate bifa; rebifată după schimbare = intrare EXPLICITĂ { de: true, la: true }', () => {
    const p = plan3()
    // P2-4 (scenariul din review): echipă bifată la pornire, diferență cu redenumire și FĂRĂ `complete` → bifa se scoate pe server
    const doarNume = { echipeNoi: [], echipeDizolvate: [], redenumite: [{ id: 'a', de: 'Echipa A', la: 'Echipa Sudură' }], sarcini: [], complete: [], mutari: [] }
    expect(bife(aplicaDiferente(p, doarNume))).toEqual({ a: false, b: true, c: true })
    // la fel pentru sarcină și pentru o mutare de membri (ambele echipe, sursa și ținta); echipa neatinsă își păstrează bifa
    expect(bife(aplicaDiferente(p, { ...doarNume, redenumite: [], sarcini: [{ id: 'b', de: null, la: { tip: 'text', valoare: 'X' } }] }))).toEqual({ a: true, b: false, c: true })
    const mutare = diferente(p, muta(p, ['o:1'], 'b', { mod: 'zi', zi: '2027-03-25' }).plan)
    expect(mutare.complete).toEqual([])                                                   // bifa scoasă de schimbare = fără intrare
    expect(bife(aplicaDiferente(p, mutare))).toEqual({ a: false, b: false, c: true })
    // client: redenumire → bifa scoasă; omul o rebifează → intrarea EXPLICITĂ { a, true, true }; serverul o păstrează
    const ren = redenumeste(p, 'a', 'Echipa Sudură').plan
    expect(diferente(p, ren).complete).toEqual([])
    const rebif = marcheazaCompleta(ren, 'a', true).plan
    const d = diferente(p, rebif)
    expect(d.complete).toEqual([{ id: 'a', de: true, la: true }])
    expect(bife(aplicaDiferente(p, d))).toEqual({ a: true, b: true, c: true })
    expect(bife(aplicaDiferente(p, { ...d, complete: [] }))).toEqual({ a: false, b: true, c: true })   // intrarea lipsă = bifa scoasă
    // mutare de membri + rebifare pe ambele echipe
    let q = muta(p, ['o:2'], 'a', { mod: 'saptamana' }).plan
    q = marcheazaCompleta(marcheazaCompleta(q, 'a', true).plan, 'b', true).plan
    expect(diferente(p, q).complete).toEqual([{ id: 'a', de: true, la: true }, { id: 'b', de: true, la: true }])
    expect(bife(aplicaDiferente(p, diferente(p, q)))).toEqual(bife(q))
    // nebifată la pornire, schimbată, apoi bifată: { false, true }
    const p0 = plan3({ complete: false })
    const q0 = marcheazaCompleta(redenumeste(p0, 'c', 'Echipa Z').plan, 'c', true).plan
    expect(diferente(p0, q0).complete).toEqual([{ id: 'c', de: false, la: true }])
    expect(bife(aplicaDiferente(p0, diferente(p0, q0)))).toEqual({ a: false, b: false, c: true })
    // explicit { true, false } pe echipa schimbată: redundant, acceptat; { true, true } pe o echipă NESCHIMBATĂ / { false, false } = refuz
    expect(bife(aplicaDiferente(p, { ...doarNume, complete: [{ id: 'a', de: true, la: false }] }))).toEqual({ a: false, b: true, c: true })
    expect(() => aplicaDiferente(p, { ...doarNume, complete: [{ id: 'b', de: true, la: true }] })).toThrow(/de = la pe o echipă neschimbată/)
    expect(() => aplicaDiferente(p, { ...doarNume, complete: [{ id: 'a', de: false, la: false }] })).toThrow(/invalidă/)
    expect(() => aplicaDiferente(p, { ...doarNume, complete: [{ id: 'a', de: false, la: true }] })).toThrow(/nu pornește/)   // `de` = pornirea, nu starea după regulă
    // o mutare doar pe componenta de bază (ce se vede rămâne) NU schimbă echipa: nici în ecran, nici pe server
    const ex = muta(p, ['o:1'], 'b', { mod: 'zi', zi: '2027-03-28' }).plan                 // duminică: o:1 în B doar ziua (excepție)
    const ex2 = marcheazaCompleta(marcheazaCompleta(ex, 'a', true).plan, 'b', true).plan
    const r = muta(ex2, ['o:1'], 'b', { mod: 'de_la', zi: '2027-03-28' })                  // duminică: se vede tot B, doar baza se mută
    expect(r.ok).toBe(true); expect(bife(r.plan)).toEqual({ a: true, b: true, c: true })
    const dEx = diferente(ex2, r.plan)
    expect(dEx.mutari).toEqual([{ cheie: 'o:1', zi: '2027-03-28', de: 'b', la: 'b', deBaza: 'a', laBaza: 'b', exceptie: false }])
    expect([...echipeSchimbate(dEx)]).toEqual([]); expect(dEx.complete).toEqual([])
    expect(bife(aplicaDiferente(ex2, dEx))).toEqual(bife(r.plan))
  })
  it('editorul echipei (nume + sarcină) scoate bifa O SINGURĂ dată; un singur pas de anulare readuce numele, sarcina și bifa', () => {
    const p = plan3()
    let ist = istoricNou(p)
    const r = editeazaEchipa(p, 'a', { nume: 'Echipa Sudură', sarcina: { tip: 'tronson', valoare: 'T7' } })
    expect(r.ok).toBe(true)
    expect(bifePierdute(p, r.plan).map(e => e.id)).toEqual(['a'])
    expect(bife(r.plan)).toEqual({ a: false, b: true, c: true })
    ist = aplica(ist, r)
    expect(ist.trecut.length).toBe(1)
    ist = anuleaza(ist)
    expect(ist.prezent).toBe(p); expect(bife(ist.prezent)).toEqual({ a: true, b: true, c: true })
    // doar numele / doar sarcina: tot o dată
    expect(bife(editeazaEchipa(p, 'b', { nume: 'Echipa B2', sarcina: null }).plan).b).toBe(false)
    expect(bife(editeazaEchipa(p, 'c', { nume: 'Echipa C', sarcina: { tip: 'text', valoare: 'X' } }).plan).c).toBe(false)
    // nimic de schimbat = bifa rămâne, același plan
    expect(editeazaEchipa(p, 'a', { nume: ' Echipa  A ', sarcina: null })).toMatchObject({ ok: false, plan: p, motiv: 'nimic de schimbat' })
  })
  it('P3: lungimea sarcinii se verifică ÎNAINTEA comparației (sarcina veche de 200 + 1 caracter + redenumire = refuz, nimic aplicat)', () => {
    const s200 = 'x'.repeat(200)
    const p = seteazaSarcina(plan3(), 'a', { tip: 'text', valoare: s200 }).plan
    expect(p.echipe[0].sarcina.valoare.length).toBe(200)
    const r = editeazaEchipa(p, 'a', { nume: 'Alt nume', sarcina: { tip: 'text', valoare: s200 + 'y' } })
    expect(r.ok).toBe(false); expect(r.plan).toBe(p); expect(r.motiv).toMatch(/peste 200/)
    expect(editeazaEchipa(p, 'a', { nume: 'Echipa A', sarcina: { tip: 'text', valoare: s200 + 'y' } })).toMatchObject({ ok: false, plan: p })
    expect(editeazaEchipa(p, 'a', { nume: 'Alt nume', sarcina: { tip: 'altceva', valoare: s200 } })).toMatchObject({ ok: false, plan: p, motiv: 'tip de sarcină necunoscut' })
    // exact 200 + redenumire = doar redenumirea (sarcina e aceeași)
    const ok = editeazaEchipa(p, 'a', { nume: 'Alt nume', sarcina: { tip: 'text', valoare: s200 } })
    expect(ok.ok).toBe(true); expect(ok.plan.echipe[0].nume).toBe('Alt nume'); expect(ok.plan.echipe[0].sarcina).toBe(p.echipe[0].sarcina)
  })
  it('săptămâna trecută nu se bifează / debifează; o zi trecută din săptămâna în curs nu blochează bifa; anularea bifei după ce săptămâna a trecut nu se face', () => {
    const p = plan3({ complete: false })
    expect(marcheazaCompleta(p, 'a', true, { azi: '2027-03-29' })).toMatchObject({ ok: false, plan: p, motiv: 'săptămâna a trecut: nu se mai schimbă' })
    expect(marcheazaCompleta(plan3(), 'a', false, { azi: '2027-04-05' }).ok).toBe(false)
    expect(marcheazaCompleta(p, 'a', true, { azi: '2027-03-28' }).ok).toBe(true)      // duminica săptămânii: încă în curs
    expect(marcheazaCompleta(p, 'a', true, { azi: '2027-03-25' }).ok).toBe(true)
    const q = marcheazaCompleta(p, 'a', true, { azi: '2027-03-25' }).plan
    expect(schimbaTrecutul(q, p, '2027-03-29')).toBe(true)                             // anularea luni după: refuz
    expect(schimbaTrecutul(q, p, '2027-03-28')).toBe(false)
  })
  it('simulare aleatoare (sămânță fixă, 150 / 80 / 12): mutări + bife + editări; la fiecare 10 pași diferența reface EXACT planul (alocare, bază, nume, sarcini, bife), cu regula serverului', () => {
    const p0 = genereazaSintetic({ saptamana: LUNI, samanta: 4 }).plan
    let p = p0
    for (const e of p0.echipe.slice(0, 6)) p = marcheazaCompleta(p, e.id, true).plan
    const start = p
    const rnd = prng(23), alege = a => a[Math.floor(rnd() * a.length)]
    const AZI = '2027-03-24'
    // modelul independent al bifelor: id → bool (bifa se schimbă doar explicit sau când echipa chiar se schimbă)
    const model = new Map(start.echipe.map(e => [e.id, e.completa]))
    const amprenta = q => JSON.stringify(q.echipe.map(e => [e.id, e.nume, e.sarcina, e.completa]))
    let ist = istoricNou(start), bifari = 0, editari = 0, mutari = 0, verificari = 0, rebifari = 0
    for (let k = 0; k < 3000; k++) {
      const cur = ist.prezent
      const x = rnd()
      let r
      if (x < 0.15) {
        const e = alege(cur.echipe); const v = rnd() < 0.7
        r = marcheazaCompleta(cur, e.id, v, { azi: AZI })
        if (r.ok) { model.set(e.id, v); bifari++ }
      } else if (x < 0.2) {
        const e = alege(cur.echipe)
        r = editeazaEchipa(cur, e.id, { nume: rnd() < 0.5 ? e.nume : e.nume + ' ' + k, sarcina: { tip: 'activitate', valoare: 'A' + k } }, { azi: AZI })
        if (r.ok) { model.set(e.id, false); editari++ }
      } else {
        const sel = [...new Set(Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => alege(cur.ordine)))]
        r = muta(cur, sel, rnd() < 0.15 ? null : alege(cur.echipe).id, { mod: alege(['de_la', 'zi', 'saptamana']), zi: alege(cur.zile), azi: AZI })
        if (r.ok) {
          mutari++
          for (const e of cur.echipe) if (componenta(cur, e.id).join('|') !== componenta(r.plan, e.id).join('|')) model.set(e.id, false)
        }
      }
      if (!r.ok) expect(r.plan).toBe(cur)
      ist = aplica(ist, r)
      expect(bife(ist.prezent)).toEqual(Object.fromEntries(model))
      if (k % 10 === 9) {
        const d = diferente(start, ist.prezent)
        const q = aplicaDiferente(start, d)
        expect(amprenta(q)).toBe(amprenta(ist.prezent))
        for (const c of start.ordine) { expect(q.alocare[c]).toEqual([...ist.prezent.alocare[c]]); expect(q.baza[c]).toEqual([...ist.prezent.baza[c]]) }
        // regula serverului, verificată independent de client: fără nicio intrare în `complete`, fiecare echipă schimbată (componență
        // vizibilă din modelul testului, nume, sarcină) iese NEBIFATĂ, iar cele neschimbate rămân cum erau la pornire
        const faraBife = aplicaDiferente(start, { ...d, complete: [] })
        for (const e of faraBife.echipe) {
          const s = start.echipe.find(x => x.id === e.id)
          const cur = ist.prezent.echipe.find(x => x.id === e.id)
          const schimbata = !s || s.nume !== cur.nume || JSON.stringify(s.sarcina) !== JSON.stringify(cur.sarcina) || componenta(start, e.id).join('|') !== componenta(ist.prezent, e.id).join('|')
          expect(e.completa).toBe(schimbata ? false : s.completa)
        }
        // intrările explicite { true, true } apar DOAR pe echipe schimbate și bifate acum
        for (const b of d.complete.filter(x => x.de === x.la)) { expect(b).toMatchObject({ de: true, la: true }); expect(ist.prezent.echipe.find(x => x.id === b.id).completa).toBe(true) }
        rebifari += d.complete.filter(x => x.de && x.la).length
        verificari++
      }
    }
    expect(bifari).toBeGreaterThan(200); expect(editari).toBeGreaterThan(100); expect(mutari).toBeGreaterThan(1500); expect(verificari).toBe(300)
    expect(rebifari).toBeGreaterThan(50)                                                  // rebifarea după schimbare chiar trece prin diferență
    while (ist.trecut.length) ist = anuleaza(ist)
    expect(ist.prezent).toBe(start)
  })
  it('generatorul din modul simulare include bifele și editările în diferența verificată', () => {
    const s = genereazaSintetic({ saptamana: LUNI, samanta: 5 })
    const h = calculeazaAvertismente(s.plan, s.ctx)
    const rap = ruleazaMutariAleatoare(s.plan, h, { n: 1500, samanta: 9, azi: '2027-03-24' })
    expect(rap).toMatchObject({ pierduti: 0, dublati: 0, refuzuriCuSchimbare: 0, trecutSchimbat: 0, diferentaCorecta: true, diferenteGresite: 0, diferenteVerificate: 1501, anulareCompleta: true })
    expect(rap.bife).toBeGreaterThan(50); expect(rap.editari).toBeGreaterThan(10); expect(rap.rebifari).toBeGreaterThan(0)
  })
  it('generatorul sintetic + harta de avertismente: echipele au avertismente grave de confirmat la bifare', () => {
    const s = genereazaSintetic({ saptamana: LUNI, samanta: 1 })
    const h = calculeazaAvertismente(s.plan, s.ctx)
    const cuGrave = s.plan.echipe.filter(e => avertismenteEchipa(s.plan, h, e.id).grav.length)
    expect(cuGrave.length).toBeGreaterThan(0)
  })
})
