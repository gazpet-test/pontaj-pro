// Teste pe logica filei „👥 Echipe” (echipePlanLogica.js). Datele sunt SINTETICE (fără persoane, firme, numere reale).
// Așteptările vin dintr-un MODEL independent scris aici (o hartă mutabilă cheie → [7 echipe]), nu din funcțiile testate (L25).
import { describe, it, expect } from 'vitest'
import {
  ziRoAzi, adaugaZile, luniaSaptamanii, zileSaptamana, creeazaPlan, muta, echipaNoua, redenumeste, seteazaSarcina, editeazaEchipa, dizolva,
  coloaneZi, verificaInvariante, istoricNou, aplica, anuleaza, reface, diferente, avertismenteResursa, calculeazaAvertismente,
  rezumatAvertismente, graveDeConfirmat, numaratori, potrivesteFiltru, prng, genereazaSintetic, ruleazaMutariAleatoare, eSudor, indiciZile,
  MODURI, MOD_IMPLICIT, preiaPlan, ziPlanificata, ultimaZiPlanificata, eExceptie, ziTrecuta, aplicaDiferente, schimbaTrecutul, marcheazaCompleta,
} from './echipePlanLogica.js'

const LUNI = '2027-03-22'   // săptămâna cu trecerea la ora de vară (duminică 28.03.2027)
function planMic() {
  return creeazaPlan({
    saptamana: LUNI,
    resurse: [
      { cheie: 'o:1', eticheta: 'Om A', functie: 'sudor', meserie: 'sudor' }, { cheie: 'o:2', eticheta: 'Om B', functie: 'muncitor' },
      { cheie: 'u:10', eticheta: 'Utilaj X', detaliu: 'Excavator' }, { cheie: 'm:11', eticheta: 'Mașină Y', detaliu: 'Autoturism' },
    ],
    echipe: [{ id: 'a', nume: 'Echipa A' }, { id: 'b', nume: 'Echipa B', sarcina: { tip: 'tronson', valoare: ' T1 ' } }],
    alocare: { 'o:1': ['a', 'a', 'a', 'a', 'a', null, null], 'o:2': ['b', 'b', 'b', 'b', 'b', 'b', 'b'] },
  }).plan
}

describe('zile (Europe/Bucharest, săptămâna de luni)', () => {
  it('ziua de azi e în ora României, inclusiv la miezul nopții și la schimbarea orei', () => {
    expect(ziRoAzi(new Date('2026-10-24T22:30:00Z'))).toBe('2026-10-25')   // 01:30 ora României (încă vară, UTC+3)
    expect(ziRoAzi(new Date('2026-12-31T22:30:00Z'))).toBe('2027-01-01')   // 00:30 iarna (UTC+2)
    expect(ziRoAzi(new Date('2026-12-31T21:59:00Z'))).toBe('2026-12-31')
    expect(ziRoAzi(new Date('2027-03-27T22:30:00Z'))).toBe('2027-03-28')   // noaptea trecerii la ora de vară
  })
  it('lunea săptămânii; 7 zile consecutive și peste schimbarea orei', () => {
    expect(luniaSaptamanii('2027-03-28')).toBe('2027-03-22')   // duminică → lunea dinainte
    expect(luniaSaptamanii('2027-03-22')).toBe('2027-03-22')
    expect(luniaSaptamanii('2026-10-27')).toBe('2026-10-26')
    expect(zileSaptamana('2027-03-22')).toEqual(['2027-03-22', '2027-03-23', '2027-03-24', '2027-03-25', '2027-03-26', '2027-03-27', '2027-03-28'])
    expect(zileSaptamana('2026-10-19')[6]).toBe('2026-10-25')
    expect(adaugaZile('2027-03-28', 1)).toBe('2027-03-29')
    expect(adaugaZile('2026-12-28', 7)).toBe('2027-01-04')
    expect(() => luniaSaptamanii('2027-02-30')).toThrow()
    expect(() => creeazaPlan({ saptamana: '2027-03-23' })).toThrow(/luni/)
  })
})

describe('planul: creare, mutări, echipe', () => {
  it('creare: lipsurile și echipele necunoscute ajung în Nealocați și se raportează', () => {
    const { plan, corectii } = creeazaPlan({ saptamana: LUNI, resurse: [{ cheie: 'o:1' }, { cheie: 'u:2' }], echipe: [{ id: 'a', nume: 'A' }], alocare: { 'o:1': ['a', 'zz'] } })
    expect(plan.alocare['o:1']).toEqual(['a', null, null, null, null, null, null])
    expect(plan.alocare['u:2']).toEqual([null, null, null, null, null, null, null])
    expect(corectii).toEqual([{ cheie: 'o:1', zi: '2027-03-23', echipa: 'zz' }])
    expect(() => creeazaPlan({ saptamana: LUNI, resurse: [{ cheie: 'o:1' }, { cheie: 'o:1' }] })).toThrow()
    expect(() => creeazaPlan({ saptamana: LUNI, echipe: [{ id: 'a', nume: 'X' }, { id: 'b', nume: ' x ' }] })).toThrow()
    expect(plan.resurse['u:2'].tip).toBe('utilaj')
  })
  it('mutare: toată săptămâna / doar ziua / de la ziua asta încolo; implicit = „de la ziua asta încolo”', () => {
    expect(MOD_IMPLICIT).toBe('de_la'); expect(Object.keys(MODURI)[0]).toBe('de_la')
    const p = planMic()
    const s = muta(p, ['o:2'], 'a', { mod: 'saptamana' })
    expect(s.ok).toBe(true); expect(s.plan.alocare['o:2']).toEqual(Array(7).fill('a')); expect(s.plan.baza['o:2']).toEqual(Array(7).fill('a'))
    const impl = muta(p, ['o:2'], 'a', { zi: '2027-03-25' })   // fără mod = de la joi încolo
    expect(impl.plan.alocare['o:2']).toEqual(['b', 'b', 'b', 'a', 'a', 'a', 'a'])
    const z = muta(p, ['o:2'], null, { mod: 'zi', zi: '2027-03-24' })
    expect(z.plan.alocare['o:2']).toEqual(['b', 'b', null, 'b', 'b', 'b', 'b'])
    expect(z.plan.baza['o:2']).toEqual(Array(7).fill('b'))   // excepția de o zi nu atinge baza
    expect(eExceptie(z.plan, 'o:2', 2)).toBe(true); expect(eExceptie(z.plan, 'o:2', 3)).toBe(false)
    const d = muta(p, ['o:1', 'u:10'], 'b', { mod: 'de_la', zi: '2027-03-26' })
    expect(d.plan.alocare['o:1']).toEqual(['a', 'a', 'a', 'a', 'b', 'b', 'b'])
    expect(d.plan.alocare['u:10']).toEqual([null, null, null, null, 'b', 'b', 'b'])
    expect(d.plan.alocare['o:2']).toBe(p.alocare['o:2'])   // neatinsă = același obiect (partajat)
    expect(p.alocare['o:1']).toEqual(['a', 'a', 'a', 'a', 'a', null, null])   // originalul neschimbat
  })
  it('mutare refuzată: planul întors e EXACT cel primit', () => {
    const p = planMic()
    for (const [chei, t, o] of [[[], 'a'], [['o:1', 'o:1'], 'a'], [['o:9'], 'a'], [['o:1'], 'zz'], [['o:1'], 'a', { mod: 'zi', zi: '2027-04-01' }],
      [['o:1'], 'a', { mod: 'ciudat' }], [['o:2'], 'b'], [['o:1'], 'a', { mod: 'zi', zi: LUNI }]]) {
      const r = muta(p, chei, t, o)
      expect(r.ok).toBe(false); expect(r.plan).toBe(p); expect(r.motiv).toBeTruthy()
    }
  })
  it('echipă nouă / redenumire / sarcină / dizolvare (membrii merg în Nealocați)', () => {
    const p = planMic()
    const n = echipaNoua(p, '  Echipa   C ', { tip: 'activitate', valoare: 'Lansare' })
    expect(n.ok).toBe(true); expect(n.plan.echipe.at(-1)).toEqual({ id: n.id, nume: 'Echipa C', sarcina: { tip: 'activitate', valoare: 'Lansare' }, completa: false })
    for (const nume of ['', '   ', 'echipa a', 'ECHIPA Ă', 'Nealocati', 'x'.repeat(61)]) expect(echipaNoua(p, nume).plan).toBe(p)
    expect(redenumeste(p, 'a', 'Echipa B').ok).toBe(false)
    expect(redenumeste(p, 'a', 'Echipa A').ok).toBe(false)
    expect(redenumeste(p, 'a', 'Sudură').plan.echipe[0].nume).toBe('Sudură')
    expect(redenumeste(p, 'zz', 'Q').plan).toBe(p)
    expect(p.echipe[1].sarcina).toEqual({ tip: 'tronson', valoare: 'T1' })
    expect(seteazaSarcina(p, 'a', { tip: 'text', valoare: 'Subtraversare' }).plan.echipe[0].sarcina).toEqual({ tip: 'text', valoare: 'Subtraversare' })
    expect(seteazaSarcina(p, 'b', null).plan.echipe[1].sarcina).toBe(null)
    expect(seteazaSarcina(p, 'a', { tip: 'altceva', valoare: 'x' }).plan).toBe(p)
    expect(seteazaSarcina(p, 'a', { tip: 'text', valoare: 'x'.repeat(201) }).plan).toBe(p)
    const d = dizolva(p, 'b')
    expect(d.plan.echipe.map(e => e.id)).toEqual(['a']); expect(d.plan.alocare['o:2']).toEqual(Array(7).fill(null))
    expect(verificaInvariante(d.plan)).toEqual({ pierduti: 0, dublati: 0 })
    expect(dizolva(p, 'zz').plan).toBe(p)
  })
  it('zilele trecute nu se schimbă: „de la” / „săptămâna” se aplică de azi; „doar ziua” pe o zi trecută = refuz; dizolvarea păstrează trecutul', () => {
    const p = planMic(), AZI = '2027-03-24'   // miercuri
    const d = muta(p, ['o:2'], 'a', { mod: 'de_la', zi: LUNI, azi: AZI })
    expect(d.plan.alocare['o:2']).toEqual(['b', 'b', 'a', 'a', 'a', 'a', 'a']); expect(d.plan.baza['o:2']).toEqual(['b', 'b', 'a', 'a', 'a', 'a', 'a'])
    expect(muta(p, ['o:2'], 'a', { mod: 'saptamana', azi: AZI }).plan.alocare['o:2']).toEqual(['b', 'b', 'a', 'a', 'a', 'a', 'a'])
    const z = muta(p, ['o:2'], 'a', { mod: 'zi', zi: '2027-03-23', azi: AZI })
    expect(z.ok).toBe(false); expect(z.plan).toBe(p); expect(z.motiv).toMatch(/trecute/)
    expect(ziTrecuta(p, 1, AZI)).toBe(true); expect(ziTrecuta(p, 2, AZI)).toBe(false); expect(ziTrecuta(p, 1, null)).toBe(false)
    // săptămână trecută în întregime: nicio mutare, nicio dizolvare
    expect(muta(p, ['o:2'], 'a', { mod: 'saptamana', azi: '2027-04-01' }).ok).toBe(false)
    expect(dizolva(p, 'b', { azi: '2027-04-01' }).ok).toBe(false)
    // dizolvarea cu membri în zilele trecute: echipa rămâne (goală de azi), trecutul neschimbat
    const x = dizolva(p, 'b', { azi: AZI })
    expect(x.ok).toBe(true); expect(x.ramane).toBe(true); expect(x.plan.echipe.map(e => e.id)).toEqual(['a', 'b'])
    expect(x.plan.alocare['o:2']).toEqual(['b', 'b', null, null, null, null, null]); expect(verificaInvariante(x.plan)).toEqual({ pierduti: 0, dublati: 0 })
    expect(dizolva(x.plan, 'b', { azi: AZI }).ok).toBe(false)   // nimic de schimbat de azi încolo
    // fără membri în trecut: echipa dispare
    const y = dizolva(muta(p, ['o:2'], null, { mod: 'saptamana' }).plan, 'b', { azi: AZI })
    expect(y.ramane).toBe(false); expect(y.plan.echipe.map(e => e.id)).toEqual(['a'])
  })
  it('coloanele zilei și numărătorile', () => {
    const p = planMic()
    expect(coloaneZi(p, 0)).toEqual({ null: ['u:10', 'm:11'], a: ['o:1'], b: ['o:2'] })
    expect(coloaneZi(p, 6)).toEqual({ null: ['o:1', 'u:10', 'm:11'], a: [], b: ['o:2'] })
    expect(numaratori(p, ['o:1', 'o:2', 'u:10', 'm:11'])).toEqual({ oameni: 2, sudori: 1, utilaje: 1, masini: 1 })
    expect(eSudor({ tip: 'om', functie: 'Sudor autorizat' })).toBe(true)
    expect(eSudor({ tip: 'om', functie: 'Ajutor', meserie: 'muncitor' })).toBe(false)
    expect(potrivesteFiltru(p.resurse['m:11'], { text: 'masina' })).toBe(true)
    expect(potrivesteFiltru(p.resurse['m:11'], { tipuri: { om: true, utilaj: true, masina: false } })).toBe(false)
    expect(indiciZile(p, 'de_la', '2027-03-27')).toEqual([5, 6])
  })
  it('verificaInvariante prinde o resursă pierdută (spre o echipă inexistentă)', () => {
    const p = planMic()
    const stricat = { ...p, alocare: { ...p.alocare, 'o:1': ['zz', 'a', 'a', 'a', 'a', null, null] } }
    expect(verificaInvariante(stricat)).toEqual({ pierduti: 1, dublati: 0 })
  })
})

describe('anulare / refacere și diferența față de planul inițial', () => {
  it('anularea readuce exact starea; refacerea reaplică; o operație nouă șterge viitorul; refuzul nu intră în istoric', () => {
    const p0 = planMic()
    const S = { mod: 'saptamana' }
    let ist = istoricNou(p0)
    ist = aplica(ist, muta(p0, ['o:1'], 'b', S))
    const p1 = ist.prezent
    ist = aplica(ist, muta(p1, ['u:10'], 'a', { mod: 'zi', zi: LUNI }))
    const p2 = ist.prezent
    expect(aplica(ist, muta(p2, ['o:9'], 'a', S))).toBe(ist)
    ist = anuleaza(ist); expect(ist.prezent).toBe(p1)
    ist = anuleaza(ist); expect(ist.prezent).toBe(p0)
    expect(anuleaza(ist)).toBe(ist)
    ist = reface(ist); expect(ist.prezent).toBe(p1)
    ist = aplica(ist, dizolva(p1, 'a'))
    expect(ist.viitor).toEqual([]); expect(reface(ist)).toBe(ist)
    const lim = aplica(aplica(aplica(istoricNou(p0), muta(p0, ['o:1'], 'b', S)), muta(p1, ['o:2'], 'a', S), { limita: 1 }), muta(p0, ['u:10'], 'a', S), { limita: 1 })
    expect(lim.trecut.length).toBe(1)
  })
  it('diferența: echipe noi / dizolvate / redenumite / sarcini / mutări pe zi', () => {
    const p0 = planMic()
    let p = muta(p0, ['o:2'], 'a', { mod: 'zi', zi: '2027-03-23' }).plan
    const n = echipaNoua(p, 'Echipa C'); p = n.plan
    p = muta(p, ['u:10'], n.id, { mod: 'de_la', zi: '2027-03-27' }).plan
    p = redenumeste(p, 'a', 'Echipa Sudură').plan
    p = seteazaSarcina(p, 'b', { tip: 'text', valoare: 'Probe' }).plan
    const d = diferente(p0, p)
    expect(d.gol).toBe(false)
    expect(d.echipeNoi).toEqual([{ id: n.id, nume: 'Echipa C', sarcina: null }])
    expect(d.redenumite).toEqual([{ id: 'a', de: 'Echipa A', la: 'Echipa Sudură' }])
    expect(d.sarcini).toEqual([{ id: 'b', de: { tip: 'tronson', valoare: 'T1' }, la: { tip: 'text', valoare: 'Probe' } }])
    expect(d.mutari).toEqual([
      { cheie: 'o:2', zi: '2027-03-23', de: 'b', la: 'a', deBaza: 'b', laBaza: 'b', exceptie: true },
      { cheie: 'u:10', zi: '2027-03-27', de: null, la: n.id, deBaza: null, laBaza: n.id, exceptie: false },
      { cheie: 'u:10', zi: '2027-03-28', de: null, la: n.id, deBaza: null, laBaza: n.id, exceptie: false },
    ])
    const dz = diferente(p0, dizolva(p0, 'a').plan)
    expect(dz.echipeDizolvate).toEqual([{ id: 'a', nume: 'Echipa A' }]); expect(dz.mutari.length).toBe(5)
    expect(diferente(p0, p0).gol).toBe(true)
    // schimbare doar a bazei (excepția de miercuri devine regula de marți încolo): ce se vede miercuri e același, dar baza s-a schimbat
    const e1 = muta(p0, ['o:2'], 'a', { mod: 'zi', zi: '2027-03-24' }).plan
    const e2 = muta(e1, ['o:2'], 'a', { mod: 'de_la', zi: '2027-03-23' }).plan
    expect(diferente(e1, e2).mutari.map(m => m.zi)).toEqual(['2027-03-23', '2027-03-24', '2027-03-25', '2027-03-26', '2027-03-27', '2027-03-28'])
    expect(diferente(e1, e2).mutari[1]).toEqual({ cheie: 'o:2', zi: '2027-03-24', de: 'a', la: 'a', deBaza: 'b', laBaza: 'a', exceptie: false })
  })
  it('diferența poartă și BAZA: două secvențe care arată la fel duminică (dar preiau altceva) dau payload diferit; aplicarea reface exact planul', () => {
    // din A: (1) duminică „doar ziua” → C (baza rămâne A); (2) duminică „de la” → B, apoi „doar ziua” → C (baza devine B)
    const p0 = creeazaPlan({ saptamana: LUNI, resurse: [{ cheie: 'o:1' }], echipe: [{ id: 'A', nume: 'A' }, { id: 'B', nume: 'B' }, { id: 'C', nume: 'C' }],
      alocare: { 'o:1': Array(7).fill('A') } }).plan
    const DU = '2027-03-28'
    const s1 = muta(p0, ['o:1'], 'C', { mod: 'zi', zi: DU }).plan
    const s2 = muta(muta(p0, ['o:1'], 'B', { mod: 'de_la', zi: DU }).plan, ['o:1'], 'C', { mod: 'zi', zi: DU }).plan
    expect(s1.alocare['o:1']).toEqual(s2.alocare['o:1']); expect(s1.baza['o:1'][6]).toBe('A'); expect(s2.baza['o:1'][6]).toBe('B')
    const d1 = diferente(p0, s1), d2 = diferente(p0, s2)
    expect(JSON.stringify(d1)).not.toBe(JSON.stringify(d2))
    expect(d1.mutari).toEqual([{ cheie: 'o:1', zi: DU, de: 'A', la: 'C', deBaza: 'A', laBaza: 'A', exceptie: true }])
    expect(d2.mutari).toEqual([{ cheie: 'o:1', zi: DU, de: 'A', la: 'C', deBaza: 'A', laBaza: 'B', exceptie: true }])
    for (const [d, s] of [[d1, s1], [d2, s2]]) {
      const r = aplicaDiferente(p0, d)
      expect(r.alocare).toEqual(s.alocare); expect(r.baza).toEqual(s.baza)
      // săptămâna următoare preia ce trebuie: A după (1), B după (2)
      expect(preiaPlan({ sursa: ziPlanificata(r, 6), saptamana: '2027-03-29', resurse: [{ cheie: 'o:1' }] }).plan.alocare['o:1']).toEqual(Array(7).fill(s.baza['o:1'][6]))
    }
    // payload contradictoriu sau care nu pornește din planul inițial = refuz (nu se aplică pe jumătate)
    expect(() => aplicaDiferente(p0, { ...d2, mutari: [{ ...d2.mutari[0], exceptie: false }] })).toThrow(/exceptie/)
    expect(() => aplicaDiferente(s1, d2)).toThrow(/nu pornește/)
    expect(() => aplicaDiferente(p0, { ...d2, mutari: [{ ...d2.mutari[0], laBaza: 'Z' }] })).toThrow(/echipă/)
  })
  it('dizolvare cu mutări lipsă (total sau parțial) = refuz, nu golire pe tăcute; payload-ul complet se aplică', () => {
    const p0 = creeazaPlan({ saptamana: LUNI, resurse: [{ cheie: 'o:1' }], echipe: [{ id: 'a', nume: 'A' }], alocare: { 'o:1': Array(7).fill('a') } }).plan
    const d = diferente(p0, dizolva(p0, 'a').plan)
    expect(d.mutari).toHaveLength(7)
    expect(() => aplicaDiferente(p0, { ...d, mutari: [] })).toThrow(/mutări lipsă/)
    expect(() => aplicaDiferente(p0, { ...d, mutari: d.mutari.slice(1) })).toThrow(/mutări lipsă/)
    expect(aplicaDiferente(p0, d).alocare['o:1']).toEqual(Array(7).fill(null))
  })
  it('editorul echipei: nume + sarcină = o singură operație; un câmp refuzat = nimic aplicat', () => {
    const p0 = planMic(), T3 = { tip: 'tronson', valoare: 'T3' }
    for (const v of [{ nume: 'Echipa B', sarcina: T3 }, { nume: ' ', sarcina: T3 }, { nume: 'Alt nume', sarcina: { tip: 'tronson', valoare: 'x'.repeat(201) } }]) {
      const r = editeazaEchipa(p0, 'a', v)
      expect(r.ok).toBe(false); expect(r.plan).toBe(p0)
    }
    const r = editeazaEchipa(p0, 'a', { nume: 'Alt nume', sarcina: T3 })
    expect(r.ok).toBe(true); expect(r.plan.echipe.find(e => e.id === 'a')).toEqual({ id: 'a', nume: 'Alt nume', sarcina: T3, completa: false })
    expect(editeazaEchipa(p0, 'a', { nume: ' Echipa A ' }).motiv).toBe('nimic de schimbat')
    expect(editeazaEchipa(p0, 'a', { nume: 'Alt nume' }, { azi: '2027-03-29' }).ok).toBe(false)
  })
  it('aplicarea diferenței reface planul după operații ALEATOARE (mutări, echipe noi, dizolvări, redenumiri, sarcini)', () => {
    const { plan: p0 } = genereazaSintetic({ oameni: 40, utilaje: 15, masini: 5, echipe: 5, samanta: 11, saptamana: LUNI })
    const rnd = prng(404), rndB = prng(405), pick = a => a[Math.floor(rnd() * a.length)]
    let p = p0, verificate = 0, exceptii = 0, bife = 0
    for (let k = 0; k < 1500; k++) {
      const x = rnd()
      const r = x < 0.75 ? muta(p, [...new Set([pick(p.ordine), pick(p.ordine)])], rnd() < 0.15 ? null : pick(p.echipe.length ? p.echipe : [{ id: null }]).id, { mod: pick(['de_la', 'zi', 'zi', 'saptamana']), zi: pick(p.zile), azi: '2027-03-24' })
        : x < 0.82 ? echipaNoua(p, 'Echipa nouă ' + k)
          : x < 0.88 && p.echipe.length ? dizolva(p, pick(p.echipe).id, { azi: '2027-03-24' })
            : x < 0.94 && p.echipe.length ? redenumeste(p, pick(p.echipe).id, 'Redenumită ' + k)
              : p.echipe.length ? seteazaSarcina(p, pick(p.echipe).id, rnd() < 0.3 ? null : { tip: pick(['tronson', 'text']), valoare: 'S' + k }) : { ok: false, plan: p }
      if (r.ok) p = r.plan
      // bifa „completă” (alt șir aleator, ca restul secvenței să rămână același): pusă / scoasă explicit
      if (p.echipe.length && rndB() < 0.2) { const m = marcheazaCompleta(p, pick(p.echipe).id, rndB() < 0.7, { azi: '2027-03-24' }); if (m.ok) { p = m.plan; bife++ } }
      if (k % 50 === 49 || k === 1499) {
        const d = diferente(p0, p), q = aplicaDiferente(p0, d)
        expect(q.alocare).toEqual(p.alocare); expect(q.baza).toEqual(p.baza)
        expect(q.echipe.map(e => [e.id, e.nume, e.sarcina, e.completa])).toEqual(p.echipe.map(e => [e.id, e.nume, e.sarcina, e.completa]))
        verificate++
      }
    }
    for (const c of p.ordine) for (let i = 0; i < 7; i++) if (p.alocare[c][i] !== p.baza[c][i]) exceptii++
    expect(verificate).toBe(30); expect(exceptii).toBeGreaterThan(10); expect(bife).toBeGreaterThan(100)
  })
  it('schimbaTrecutul: anularea / refacerea care atinge o zi devenită trecută se vede', () => {
    const p0 = planMic()
    const p1 = muta(p0, ['o:2'], 'a', { mod: 'de_la', zi: '2027-03-23' }).plan   // de marți încolo
    expect(schimbaTrecutul(p1, p0, '2027-03-23')).toBe(false)   // azi marți: marțea încă se schimbă
    expect(schimbaTrecutul(p1, p0, '2027-03-24')).toBe(true)    // după miezul nopții marțea a trecut
    expect(schimbaTrecutul(p0, p1, '2027-03-24')).toBe(true)
    const p2 = muta(p0, ['o:2'], 'a', { mod: 'zi', zi: '2027-03-26' }).plan
    expect(schimbaTrecutul(p2, p0, '2027-03-24')).toBe(false)
    // pas care schimbă DOAR baza unei zile trecute: excepția de miercuri devine regula de miercuri încolo (ce se vede miercuri e același)
    const e1 = muta(p0, ['o:2'], 'a', { mod: 'zi', zi: '2027-03-24' }).plan, e2 = muta(e1, ['o:2'], 'a', { mod: 'de_la', zi: '2027-03-24' }).plan
    expect(e2.alocare['o:2'][2]).toBe(e1.alocare['o:2'][2]); expect(e2.baza['o:2'][2]).not.toBe(e1.baza['o:2'][2])
    expect(schimbaTrecutul(e2, e1, '2027-03-25')).toBe(true); expect(schimbaTrecutul(e2, e1, '2027-03-24')).toBe(false)
    // săptămâna întreagă trecută: nici numele / sarcina echipelor nu se mai schimbă
    const r = redenumeste(p0, 'a', 'Alt nume').plan
    expect(schimbaTrecutul(r, p0, '2027-03-28')).toBe(false); expect(schimbaTrecutul(r, p0, '2027-03-29')).toBe(true)
    expect(redenumeste(p0, 'a', 'Alt nume', { azi: '2027-03-29' }).ok).toBe(false)
    expect(seteazaSarcina(p0, 'a', { tip: 'text', valoare: 'x' }, { azi: '2027-03-29' }).ok).toBe(false)
    expect(echipaNoua(p0, 'Nouă', null, { azi: '2027-03-29' }).ok).toBe(false)
    expect(echipaNoua(p0, 'Nouă', null, { azi: '2027-03-28' }).ok).toBe(true)
  })
})

// ── Preluarea de pe o zi pe alta (decizia owner-ului 30.12.2026) ───────────────────────────────────────────────────────────────
describe('preluarea: echipele rămân de pe o zi pe alta', () => {
  const resurse = p => p.ordine.map(c => p.resurse[c])
  it('săptămâna următoare pornește din BAZA duminicii: echipe, membri, sarcini, ordine; excepția „doar ziua” nu trece', () => {
    let p = planMic()
    p = muta(p, ['u:10'], 'a', { mod: 'de_la', zi: '2027-03-26' }).plan          // de vineri încolo: se preia
    p = muta(p, ['o:2'], 'a', { mod: 'zi', zi: '2027-03-28' }).plan              // doar duminică: NU se preia
    p = seteazaSarcina(p, 'a', { tip: 'activitate', valoare: 'Probe' }).plan
    const zi = ziPlanificata(p, 6)
    expect(zi).toEqual({ zi: '2027-03-28', echipe: [{ id: 'a', nume: 'Echipa A', sarcina: { tip: 'activitate', valoare: 'Probe' } }, { id: 'b', nume: 'Echipa B', sarcina: { tip: 'tronson', valoare: 'T1' } }],
      baza: { 'o:2': 'b', 'u:10': 'a' }, exceptii: { 'o:2': 'a' }, ordine: ['o:2', 'u:10'] })
    const { plan: u, corectii } = preiaPlan({ sursa: zi, saptamana: '2027-03-29', resurse: resurse(p) })
    expect(corectii).toEqual([])
    expect(u.preluatDin).toBe('2027-03-28'); expect(u.sursaPreluare).toBe('plan')
    expect(u.echipe).toEqual(p.echipe)
    expect(u.alocare['o:2']).toEqual(Array(7).fill('b'))   // baza, nu excepția de duminică
    expect(u.alocare['u:10']).toEqual(Array(7).fill('a')); expect(u.alocare['o:1']).toEqual(Array(7).fill(null))   // o:1 era în Nealocați duminică
    expect(u.ordine).toEqual(p.ordine); expect(verificaInvariante(u)).toEqual({ pierduti: 0, dublati: 0 })
    // în aceeași săptămână, excepția de miercuri nu se întinde în joi
    const w = muta(planMic(), ['o:2'], null, { mod: 'zi', zi: '2027-03-24' }).plan
    expect(w.alocare['o:2'][3]).toBe('b')
  })
  it('ordinea membrilor în echipe se preia din ziua sursă, chiar dacă lista nouă de resurse vine în altă ordine (ex. alt pontaj)', () => {
    // 8 resurse, 2 echipe a câte 3 (în ordini care NU urmează lista), 2 nealocați
    const rs = Array.from({ length: 8 }, (_, k) => ({ cheie: 'o:' + (k + 1), eticheta: 'Om ' + (k + 1), functie: 'muncitor' }))
    const p = creeazaPlan({ saptamana: LUNI, resurse: [rs[5], rs[1], rs[7], rs[0], rs[3], rs[6], rs[2], rs[4]], echipe: [{ id: 'a', nume: 'A' }, { id: 'b', nume: 'B' }],
      alocare: Object.fromEntries([['o:6', 'a'], ['o:2', 'b'], ['o:8', 'a'], ['o:1', 'b'], ['o:7', 'a'], ['o:3', 'b']].map(([c, e]) => [c, Array(7).fill(e)])) }).plan
    const membriSursa = Object.fromEntries(p.echipe.map(e => [e.id, coloaneZi(p, 6)[e.id]]))
    expect(membriSursa).toEqual({ a: ['o:6', 'o:8', 'o:7'], b: ['o:2', 'o:1', 'o:3'] })
    const invers = [...resurse(p)].reverse()
    const { plan: u } = preiaPlan({ sursa: ziPlanificata(p, 6), saptamana: '2027-03-29', resurse: invers })
    for (const e of p.echipe) for (let i = 0; i < 7; i++) expect(coloaneZi(u, i)[e.id]).toEqual(membriSursa[e.id])
    // nealocații își păstrează ordinea din lista nouă
    const nea = invers.map(r => r.cheie).filter(c => !(c in ziPlanificata(p, 6).baza))
    expect(coloaneZi(u, 0).null).toEqual(nea)
    // forma salvată fără `ordine` (doar baza) → ordinea cheilor din baza
    const { ordine, ...faraOrdine } = ziPlanificata(p, 6)
    expect(ordine.length).toBeGreaterThan(1)
    const { plan: v } = preiaPlan({ sursa: faraOrdine, saptamana: '2027-03-29', resurse: invers })
    for (const e of p.echipe) expect(coloaneZi(v, 0)[e.id]).toEqual(membriSursa[e.id])
  })
  it('peste weekend, sărbători și săptămâni fără plan: se ia ULTIMA zi planificată dinaintea săptămânii; săptămânile de după nu contează', () => {
    const p = planMic()
    const q = muta(p, ['o:1'], 'b', { mod: 'saptamana' }).plan
    const viitor = { ...p, saptamana: '2027-04-12', zile: zileSaptamana('2027-04-12') }
    const anterior = { ...p, saptamana: '2027-03-15', zile: zileSaptamana('2027-03-15') }
    const planificate = { '2027-03-22': q, '2027-03-15': anterior, '2027-04-12': viitor, '2027-03-29': p }   // ultima: cheie ≠ săptămâna planului = ignorată
    expect(ultimaZiPlanificata(planificate, '2027-04-05').zi).toBe('2027-03-28')      // o săptămână fără plan între ele (ex. Paște)
    expect(ultimaZiPlanificata(planificate, '2027-04-05').baza['o:1']).toBe('b')
    expect(ultimaZiPlanificata(planificate, '2027-03-22').zi).toBe('2027-03-21')      // săptămâna însăși nu se preia din ea
    expect(ultimaZiPlanificata(planificate, '2027-03-08')).toBe(null)
    expect(ultimaZiPlanificata({}, '2027-03-08')).toBe(null)
    // trecerea anului
    const { plan: an } = creeazaPlan({ saptamana: '2026-12-28', resurse: resurse(p), echipe: p.echipe, alocare: { 'o:1': Array(7).fill('a') } })
    const r = preiaPlan({ sursa: ultimaZiPlanificata({ '2026-12-28': an }, '2027-01-11'), saptamana: '2027-01-11', resurse: resurse(p) })
    expect(r.plan.preluatDin).toBe('2027-01-03'); expect(r.plan.alocare['o:1']).toEqual(Array(7).fill('a'))
  })
  it('bifa „echipă completă” și alte câmpuri ale echipei NU se preiau; resursele dispărute se raportează, cele noi pornesc din Nealocați', () => {
    const sursa = { zi: '2027-03-21', echipe: [{ id: 'n3', nume: 'Echipa X', sarcina: null, completa: true, completaDe: 'cineva' }], baza: { 'o:1': 'n3', 'o:77': 'n3', 'u:10': 'zz' } }
    const { plan, corectii } = preiaPlan({ sursa, saptamana: LUNI, resurse: resurse(planMic()) })
    expect(plan.echipe).toEqual([{ id: 'n3', nume: 'Echipa X', sarcina: null, completa: false }]); expect('completaDe' in plan.echipe[0]).toBe(false)   // săptămâna preluată pornește NEBIFAT
    expect(plan.alocare['o:1']).toEqual(Array(7).fill('n3')); expect(plan.alocare['o:2']).toEqual(Array(7).fill(null))
    expect(corectii.map(c => c.cheie + ':' + (c.tip || ''))).toEqual(['o:77:resursa_lipsa', 'u:10:', 'u:10:', 'u:10:', 'u:10:', 'u:10:', 'u:10:', 'u:10:'])
    expect(echipaNoua(plan, 'Echipa Y').id).toBe('n4')   // id-urile echipelor noi nu se ciocnesc cu cele preluate
    expect(() => preiaPlan({ sursa: { ...sursa, zi: LUNI }, saptamana: LUNI, resurse: [] })).toThrow(/anterioară/)
    expect(() => preiaPlan({ sursa: null, saptamana: LUNI, resurse: [] })).toThrow()
  })
  it('modificarea săptămânii noi nu schimbă săptămâna din care s-a preluat (planurile sunt imuabile)', () => {
    const p = planMic(), copie = JSON.stringify(p)
    const { plan: u } = preiaPlan({ sursa: ziPlanificata(p, 6), saptamana: '2027-03-29', resurse: resurse(p) })
    muta(u, ['o:2'], 'a', { mod: 'saptamana' }); dizolva(u, 'b')
    expect(JSON.stringify(p)).toBe(copie)
  })
})

describe('avertismente (nu blochează; „neverificat” nu e niciodată „în regulă”)', () => {
  const Z = '2027-03-24'
  const om = { cheie: 'o:1', tip: 'om', eticheta: 'Om A', functie: 'sudor', meserie: 'sudor' }
  const ut = { cheie: 'u:10', tip: 'utilaj', eticheta: 'U' }
  const ms = { cheie: 'm:11', tip: 'masina', eticheta: 'M' }
  const ctxOk = { concedii: { stare: 'ok', perOm: {} }, autorizatii: { stare: 'ok', perOm: { 'o:1': [{ data_expirare: '2028-01-01' }] } }, externeStare: { stare: 'ok' },
    utilaje: { stare: 'ok', per: { 'u:10': { stare: 'Functional', vazutInStare: true, clasa: 'utilaj', service_ok: true }, 'm:11': { stare: 'Functional', vazutInStare: true, clasa: 'auto', itp_ok: true, itp_exp: '2027-03-25', service_ok: true } } } }
  const coduri = (r, i, z, c) => avertismenteResursa(r, i, z, c).map(a => a.cod + ':' + a.nivel)
  it('totul în regulă = nimic', () => {
    expect(coduri(om, 2, Z, ctxOk)).toEqual([]); expect(coduri(ut, 2, Z, ctxOk)).toEqual([]); expect(coduri(ms, 2, Z, ctxOk)).toEqual([])
  })
  it('date lipsă / necitite = „neverificat” pe fiecare categorie', () => {
    expect(coduri(om, 2, Z, {})).toEqual(['extern_neverificat:neverificat', 'concediu_neverificat:neverificat', 'autorizatie_neverificata:neverificat'])
    expect(coduri(om, 2, Z, { ...ctxOk, concedii: { stare: 'eroare', motiv: 'x' } })).toEqual(['concediu_neverificat:neverificat'])
    expect(coduri(ut, 2, Z, {})).toEqual(['extern_neverificat:neverificat', 'utilaj_neverificat:neverificat'])
    expect(coduri(ut, 2, Z, { ...ctxOk, utilaje: { stare: 'ok', per: { 'u:10': { stare: 'Functional', vazutInStare: false } } } })).toEqual(['itp_neverificat:neverificat'])
    expect(coduri(ut, 2, Z, { ...ctxOk, utilaje: { stare: 'ok', per: { 'u:10': { stare: null, vazutInStare: true, clasa: 'utilaj' } } } })).toEqual(['utilaj_stare:neverificat'])
  })
  it('citirea dublurilor eșuată = „neverificat” pe cartonașele tipului afectat (oameni / utilaje+mașini), nu doar în rezumat', () => {
    const doarUtilaje = { ...ctxOk, externeStare: { stare: 'eroare', motiv: 't', peTip: { om: { stare: 'ok' }, utilaj: { stare: 'eroare', motiv: 't' } } } }
    expect(coduri(om, 2, Z, doarUtilaje)).toEqual([])
    expect(coduri(ut, 2, Z, doarUtilaje)).toEqual(['extern_neverificat:neverificat']); expect(coduri(ms, 2, Z, doarUtilaje)).toEqual(['extern_neverificat:neverificat'])
    const doarOameni = { ...ctxOk, externeStare: { stare: 'eroare', motiv: 't', peTip: { om: { stare: 'eroare', motiv: 't' }, utilaj: { stare: 'ok' } } } }
    expect(coduri(om, 2, Z, doarOameni)).toEqual(['extern_neverificat:neverificat']); expect(coduri(ut, 2, Z, doarOameni)).toEqual([])
    const p = planMic(), h = calculeazaAvertismente(p, doarOameni)
    expect(rezumatAvertismente(p, h, 0).total.neverificat).toBeGreaterThan(0)
  })
  it('concediu aprobat = grav (doar în zilele lui); cerere în curs = atenție; stare necunoscută = neverificat; respinsă = nimic', () => {
    const c = s => ({ ...ctxOk, concedii: { stare: 'ok', perOm: { 'o:1': [{ de: '2027-03-23', pana: '2027-03-24', status: s }] } } })
    expect(coduri(om, 2, Z, c('aprobata'))).toEqual(['concediu:grav'])
    expect(coduri(om, 3, '2027-03-25', c('aprobata'))).toEqual([])
    expect(coduri(om, 2, Z, c('depusa'))).toEqual(['concediu_cerere:atentie'])
    expect(coduri(om, 2, Z, c('ceva_nou'))).toEqual(['concediu_stare:neverificat'])
    expect(coduri(om, 2, Z, c('respinsa'))).toEqual([])
  })
  it('sudor: fără autorizație / expirată (la ziua planificată) / fără dată / înlocuită; nesudorul nu se verifică', () => {
    const a = l => ({ ...ctxOk, autorizatii: { stare: 'ok', perOm: { 'o:1': l } } })
    expect(coduri(om, 2, Z, a([]))).toEqual(['autorizatie_lipsa:grav'])
    expect(coduri(om, 2, Z, a([{ data_expirare: '2027-03-23' }]))).toEqual(['autorizatie_expirata:grav'])
    expect(coduri(om, 1, '2027-03-23', a([{ data_expirare: '2027-03-23' }]))).toEqual([])   // valabilă inclusiv în ziua expirării
    expect(coduri(om, 2, Z, a([{ data_expirare: null }]))).toEqual(['autorizatie_fara_data:neverificat'])
    expect(coduri(om, 2, Z, a([{ fara_expirare: true }]))).toEqual([])
    expect(coduri(om, 2, Z, a([{ data_expirare: '2028-01-01', inlocuita: true }]))).toEqual(['autorizatie_lipsa:grav'])
    expect(coduri({ ...om, functie: 'muncitor', meserie: 'muncitor_izolator' }, 2, Z, a([]))).toEqual([])
  })
  it('utilaj nefuncțional / în service / revizie; mașină fără ITP sau cu ITP expirat înaintea zilei', () => {
    const u = (k, x) => ({ ...ctxOk, utilaje: { stare: 'ok', per: { ...ctxOk.utilaje.per, [k]: { ...ctxOk.utilaje.per[k], ...x } } } })
    expect(coduri(ut, 2, Z, u('u:10', { stare: 'Nefunctional' }))).toEqual(['utilaj_nefunctional:grav'])
    expect(coduri(ut, 2, Z, u('u:10', { stare: 'In service' }))).toEqual(['utilaj_service:grav'])
    expect(coduri(ut, 2, Z, u('u:10', { service_ok: false }))).toEqual(['revizie:atentie'])
    expect(coduri(ms, 2, Z, u('m:11', { itp_ok: false }))).toEqual(['itp_lipsa:grav'])
    expect(coduri(ms, 3, '2027-03-25', ctxOk)).toEqual([])
    expect(coduri(ms, 4, '2027-03-26', ctxOk)).toEqual(['itp_expirat:grav'])
  })
  it('dubluri (alt proiect / în datele citite) și zile fără alocare', () => {
    const c = { ...ctxOk, externe: { 'o:1': [[], [], ['proiectul P2'], [], [], [], []] }, dubluriImport: { 'o:1': [[], [], ['E1', 'E2'], [], [], [], []] }, prezenta: { 'u:10': [true, true, false, true, true, true, true] } }
    expect(coduri(om, 2, Z, c)).toEqual(['dublura_extern:grav', 'dublura_import:grav'])
    expect(coduri(om, 1, '2027-03-23', c)).toEqual([])
    expect(coduri(ut, 2, Z, c)).toEqual(['in_afara_alocarii:nota'])   // fără alocare oficială = doar notă discretă
    const p = planMic(), h = calculeazaAvertismente(p, { ...ctxOk, prezenta: { 'o:1': Array(7).fill(false) } })
    expect(h['o:1'][0].map(a => a.nivel)).toEqual(['nota'])
    expect(rezumatAvertismente(p, h, 0).total).toEqual({ grav: 0, atentie: 0, neverificat: 0 })   // nota nu se numără
    expect(graveDeConfirmat(p, h, ['o:1'], 'b', { mod: 'saptamana' })).toEqual([])
  })
  it('rezumatul numără doar resursele din echipe; confirmarea cere doar gravele, doar pentru echipe', () => {
    const p = planMic()
    const c = { ...ctxOk, concedii: { stare: 'ok', perOm: { 'o:2': [{ de: LUNI, pana: LUNI, status: 'aprobata' }] } }, utilaje: { stare: 'ok', per: { ...ctxOk.utilaje.per, 'u:10': { stare: 'Nefunctional', vazutInStare: true, clasa: 'utilaj' } } } }
    const h = calculeazaAvertismente(p, c)
    expect(rezumatAvertismente(p, h, 0)).toEqual({ total: { grav: 1, atentie: 0, neverificat: 0 }, peEchipa: { b: { grav: 1, atentie: 0, neverificat: 0 } } })
    expect(graveDeConfirmat(p, h, ['u:10'], 'a', { mod: 'zi', zi: LUNI }).map(x => x.text)).toEqual(['Nefuncțional'])
    expect(graveDeConfirmat(p, h, ['u:10'], null)).toEqual([])
    expect(graveDeConfirmat(p, h, ['u:10'], 'a', { mod: 'saptamana' }).length).toBe(7)
    expect(graveDeConfirmat(p, h, ['u:10'], 'a', { mod: 'saptamana', azi: '2027-03-26' }).length).toBe(3)   // zilele trecute nu se mută
  })
})

// ── Model independent + 5.000 de mutări aleatoare ───────────────────────────────────────────────────────────────────────────────
describe('5.000 de mutări aleatoare pe 150 de oameni / 80 de utilaje / 12 echipe (sămânță fixă)', () => {
  it('după FIECARE mutare: planul = modelul independent (vizibil + bază), fiecare resursă exact o dată pe zi, trecutul neatins; apoi anulare până la starea inițială', () => {
    const { plan: p0 } = genereazaSintetic({ oameni: 150, utilaje: 80, masini: 0, echipe: 12, samanta: 42, saptamana: LUNI })
    expect(p0.ordine.length).toBe(230); expect(p0.echipe.length).toBe(12)
    const AZI = '2027-03-24', TRECUT = [0, 1]   // miercuri: luni și marți nu se mai schimbă
    const snapshot = JSON.stringify(p0)
    const model = new Map(p0.ordine.map(c => [c, [...p0.alocare[c]]])), modelB = new Map(p0.ordine.map(c => [c, [...p0.baza[c]]]))
    const echipe = new Set(p0.echipe.map(e => e.id))
    const rnd = prng(2027)
    const pick = a => a[Math.floor(rnd() * a.length)]
    let ist = istoricNou(p0), aplicate = 0, refuzate = 0, exceptii = 0, refuzTrecut = 0
    for (let k = 0; k < 5000; k++) {
      const p = ist.prezent
      const sel = [...new Set(Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => pick(p0.ordine)))]
      const x = rnd()
      const tinta = x < 0.15 ? null : x < 0.2 ? 'nu-exista' : pick([...echipe])
      const mod = pick(['saptamana', 'zi', 'de_la', 'de_la', 'gresit']); const ziIdx = Math.floor(rnd() * 8)   // indicele 7 = zi din afara săptămânii
      const zi = ziIdx < 7 ? p.zile[ziIdx] : '2030-01-01'
      // modelul: ce ar trebui să se întâmple (zilele trecute scoase din mutare)
      const valid = (tinta === null || echipe.has(tinta)) && mod !== 'gresit' && (mod === 'saptamana' || ziIdx < 7)
      const idx = (mod === 'saptamana' ? [0, 1, 2, 3, 4, 5, 6] : mod === 'zi' ? [ziIdx] : [0, 1, 2, 3, 4, 5, 6].filter(i => i >= ziIdx)).filter(i => !TRECUT.includes(i))
      const schimba = valid && idx.length > 0 && sel.some(c => idx.some(i => model.get(c)[i] !== tinta || (mod !== 'zi' && modelB.get(c)[i] !== tinta)))
      const r = muta(p, sel, tinta, { mod, zi, azi: AZI })
      expect(r.ok).toBe(schimba)
      if (!r.ok) { expect(r.plan).toBe(p); refuzate++; if (valid && !idx.length) refuzTrecut++ } else {
        aplicate++
        for (const c of sel) for (const i of idx) { model.get(c)[i] = tinta; if (mod !== 'zi') modelB.get(c)[i] = tinta }
      }
      ist = aplica(ist, r)
      // invariantele, numărate independent pe ce ARATĂ ecranul (coloaneZi) + egalitatea cu modelul (vizibil și bază) + trecutul neatins
      let abateri = 0, lipsa = 0, dubluri = 0, trecut = 0
      for (let i = 0; i < 7; i++) {
        const col = coloaneZi(ist.prezent, i)
        const vazut = new Map()
        for (const [e, lista] of Object.entries(col)) for (const c of lista) { vazut.set(c, (vazut.get(c) || 0) + 1); if ((e === 'null' ? null : e) !== model.get(c)[i]) abateri++ }
        lipsa += 230 - vazut.size
        for (const n of vazut.values()) if (n !== 1) dubluri++
      }
      for (const c of sel) {
        for (let i = 0; i < 7; i++) if (ist.prezent.baza[c][i] !== modelB.get(c)[i]) abateri++
        for (const i of TRECUT) if (ist.prezent.alocare[c][i] !== p0.alocare[c][i] || ist.prezent.baza[c][i] !== p0.baza[c][i]) trecut++
      }
      if (abateri || lipsa || dubluri || trecut) expect({ mutarea: k, abateri, lipsa, dubluri, trecut }).toEqual({ mutarea: k, abateri: 0, lipsa: 0, dubluri: 0, trecut: 0 })
      // diferența față de planul inițial (payload-ul salvării) reface EXACT ce se vede și baza, la fiecare 250 de mutări
      if (k % 250 === 249) {
        const q = aplicaDiferente(p0, diferente(p0, ist.prezent))
        for (const c of p0.ordine) { expect(q.alocare[c]).toEqual(model.get(c)); expect(q.baza[c]).toEqual(modelB.get(c)) }
      }
    }
    for (const c of p0.ordine) for (let i = 0; i < 7; i++) if (model.get(c)[i] !== modelB.get(c)[i]) exceptii++
    expect(aplicate).toBeGreaterThan(2500); expect(refuzate).toBeGreaterThan(300); expect(refuzTrecut).toBeGreaterThan(50); expect(exceptii).toBeGreaterThan(50)
    // preluarea în săptămâna următoare, din starea finală: exact baza duminicii din model
    const fin = ist.prezent
    const urm = preiaPlan({ sursa: ziPlanificata(fin, 6), saptamana: '2027-03-29', resurse: fin.ordine.map(c => fin.resurse[c]) }).plan
    for (const c of p0.ordine) expect(urm.alocare[c]).toEqual(Array(7).fill(modelB.get(c)[6]))
    expect(ist.trecut.length).toBe(aplicate)
    let pasi = 0
    while (ist.trecut.length) { ist = anuleaza(ist); pasi++ }
    expect(pasi).toBe(aplicate)
    expect(ist.prezent).toBe(p0)
    expect(JSON.stringify(ist.prezent)).toBe(snapshot)
  })
  it('generatorul e determinist și raportul simulării: 0 pierduți, 0 dublați, anulare completă', () => {
    const a = genereazaSintetic({ samanta: 5, saptamana: LUNI }), b = genereazaSintetic({ samanta: 5, saptamana: LUNI })
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    expect(a.plan.ordine.length).toBe(250); expect(a.plan.preluatDin).toBe('2027-03-19'); expect(a.plan.sursaPreluare).toBe('sintetic')
    expect(a.pontaj.length).toBeGreaterThan(1000); expect(a.alimentari.length).toBeGreaterThan(100)
    expect(a.alimentari.some(x => x.site_id === null)).toBe(true); expect(a.active.filter(x => x.faraAlimentare).length).toBe(10)
    expect(a.pontaj.filter(r => new Date(r.date + 'T12:00:00Z').getUTCDay() === 0)).toEqual([])   // duminicile fără pontaj
    expect(JSON.stringify(genereazaSintetic({ samanta: 6, saptamana: LUNI }).plan)).not.toBe(JSON.stringify(a.plan))
    const h = calculeazaAvertismente(a.plan, a.ctx)
    let t = 100
    const rap = ruleazaMutariAleatoare(a.plan, h, { n: 2000, samanta: 9, ceas: () => (t += 5), azi: '2027-03-24' })
    expect(rap).toMatchObject({ pierduti: 0, dublati: 0, refuzuriCuSchimbare: 0, trecutSchimbat: 0, preluareCorecta: true, diferentaCorecta: true, anulareCompleta: true })
    expect(rap.mutari + rap.refuzate).toBe(2000); expect(rap.mutari).toBeGreaterThan(1500); expect(rap.avertismenteGrave).toBeGreaterThan(0)
    expect(rap.timpMs).toBe(5)
    expect(ruleazaMutariAleatoare(a.plan, h, { n: 300, samanta: 9 }).mutari).toBe(ruleazaMutariAleatoare(a.plan, h, { n: 300, samanta: 9 }).mutari)
  })
})
