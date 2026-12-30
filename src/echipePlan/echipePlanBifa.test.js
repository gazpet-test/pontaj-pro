// Teste pe bifa „Echipă completă” (echipePlanLogica.js). Date SINTETICE. Așteptările vin dintr-un model independent: componența
// fiecărei echipe pe zile, recalculată aici din alocare (L25) — nu din funcțiile testate.
import { describe, it, expect } from 'vitest'
import {
  creeazaPlan, muta, echipaNoua, redenumeste, seteazaSarcina, dizolva, istoricNou, aplica, anuleaza, reface, diferente,
  marcheazaCompleta, echipeComplete, bifePierdute, avertismenteEchipa, preiaPlan, ziPlanificata, genereazaSintetic, prng, calculeazaAvertismente,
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
  it('generatorul sintetic + harta de avertismente: echipele au avertismente grave de confirmat la bifare', () => {
    const s = genereazaSintetic({ saptamana: LUNI, samanta: 1 })
    const h = calculeazaAvertismente(s.plan, s.ctx)
    const cuGrave = s.plan.echipe.filter(e => avertismenteEchipa(s.plan, h, e.id).grav.length)
    expect(cuGrave.length).toBeGreaterThan(0)
  })
})
