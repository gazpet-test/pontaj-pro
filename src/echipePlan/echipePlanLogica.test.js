// Teste pe logica filei „👥 Echipe” (echipePlanLogica.js). Datele sunt SINTETICE (fără persoane, firme, numere reale).
// Așteptările vin dintr-un MODEL independent scris aici (o hartă mutabilă cheie → [7 echipe]), nu din funcțiile testate (L25).
import { describe, it, expect } from 'vitest'
import {
  ziRoAzi, adaugaZile, luniaSaptamanii, zileSaptamana, creeazaPlan, muta, echipaNoua, redenumeste, seteazaSarcina, dizolva, copiazaSaptamana,
  coloaneZi, verificaInvariante, istoricNou, aplica, anuleaza, reface, diferente, avertismenteResursa, calculeazaAvertismente,
  rezumatAvertismente, graveDeConfirmat, numaratori, potrivesteFiltru, prng, genereazaSintetic, ruleazaMutariAleatoare, eSudor, indiciZile,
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
  it('mutare: toată săptămâna / doar ziua / de la ziua asta încolo', () => {
    const p = planMic()
    const s = muta(p, ['o:2'], 'a')
    expect(s.ok).toBe(true); expect(s.plan.alocare['o:2']).toEqual(Array(7).fill('a'))
    const z = muta(p, ['o:2'], null, { mod: 'zi', zi: '2027-03-24' })
    expect(z.plan.alocare['o:2']).toEqual(['b', 'b', null, 'b', 'b', 'b', 'b'])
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
    expect(n.ok).toBe(true); expect(n.plan.echipe.at(-1)).toEqual({ id: n.id, nume: 'Echipa C', sarcina: { tip: 'activitate', valoare: 'Lansare' } })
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
  it('copierea săptămânii trecute: echipele după nume, ziua după poziție; echipele lipsă se creează', () => {
    const p = planMic()
    const { plan: ant } = creeazaPlan({ saptamana: adaugaZile(LUNI, -7), resurse: [{ cheie: 'o:1' }, { cheie: 'o:2' }, { cheie: 'o:99' }],
      echipe: [{ id: 'x', nume: 'echipa b' }, { id: 'y', nume: 'Echipa Nouă', sarcina: { tip: 'tronson', valoare: 'T9' } }],
      alocare: { 'o:1': ['x', 'x', 'y', 'y', null, null, null], 'o:2': Array(7).fill('y') } })
    const r = copiazaSaptamana(p, ant)
    expect(r.ok).toBe(true)
    const nou = r.plan.echipe.find(e => e.nume === 'Echipa Nouă')
    expect(nou.sarcina).toEqual({ tip: 'tronson', valoare: 'T9' })
    expect(r.plan.alocare['o:1']).toEqual(['b', 'b', nou.id, nou.id, null, null, null])
    expect(r.plan.alocare['o:2']).toEqual(Array(7).fill(nou.id))
    expect(r.plan.alocare['u:10']).toBe(p.alocare['u:10'])   // absent săptămâna trecută = neatins
    expect(r.plan.resurse['o:99']).toBeUndefined()
    expect(copiazaSaptamana(p, p).plan).toBe(p)              // nu e săptămâna trecută = refuz
    expect(verificaInvariante(r.plan)).toEqual({ pierduti: 0, dublati: 0 })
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
    let ist = istoricNou(p0)
    ist = aplica(ist, muta(p0, ['o:1'], 'b'))
    const p1 = ist.prezent
    ist = aplica(ist, muta(p1, ['u:10'], 'a', { mod: 'zi', zi: LUNI }))
    const p2 = ist.prezent
    expect(aplica(ist, muta(p2, ['o:9'], 'a'))).toBe(ist)
    ist = anuleaza(ist); expect(ist.prezent).toBe(p1)
    ist = anuleaza(ist); expect(ist.prezent).toBe(p0)
    expect(anuleaza(ist)).toBe(ist)
    ist = reface(ist); expect(ist.prezent).toBe(p1)
    ist = aplica(ist, dizolva(p1, 'a'))
    expect(ist.viitor).toEqual([]); expect(reface(ist)).toBe(ist)
    const lim = aplica(aplica(aplica(istoricNou(p0), muta(p0, ['o:1'], 'b')), muta(p1, ['o:2'], 'a'), { limita: 1 }), muta(p0, ['u:10'], 'a'), { limita: 1 })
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
      { cheie: 'o:2', zi: '2027-03-23', de: 'b', la: 'a' },
      { cheie: 'u:10', zi: '2027-03-27', de: null, la: n.id }, { cheie: 'u:10', zi: '2027-03-28', de: null, la: n.id },
    ])
    const dz = diferente(p0, dizolva(p0, 'a').plan)
    expect(dz.echipeDizolvate).toEqual([{ id: 'a', nume: 'Echipa A' }]); expect(dz.mutari.length).toBe(5)
    expect(diferente(p0, p0).gol).toBe(true)
  })
})

describe('avertismente (nu blochează; „neverificat” nu e niciodată „în regulă”)', () => {
  const Z = '2027-03-24'
  const om = { cheie: 'o:1', tip: 'om', eticheta: 'Om A', functie: 'sudor', meserie: 'sudor' }
  const ut = { cheie: 'u:10', tip: 'utilaj', eticheta: 'U' }
  const ms = { cheie: 'm:11', tip: 'masina', eticheta: 'M' }
  const ctxOk = { concedii: { stare: 'ok', perOm: {} }, autorizatii: { stare: 'ok', perOm: { 'o:1': [{ data_expirare: '2028-01-01' }] } },
    utilaje: { stare: 'ok', per: { 'u:10': { stare: 'Functional', vazutInStare: true, clasa: 'utilaj', service_ok: true }, 'm:11': { stare: 'Functional', vazutInStare: true, clasa: 'auto', itp_ok: true, itp_exp: '2027-03-25', service_ok: true } } } }
  const coduri = (r, i, z, c) => avertismenteResursa(r, i, z, c).map(a => a.cod + ':' + a.nivel)
  it('totul în regulă = nimic', () => {
    expect(coduri(om, 2, Z, ctxOk)).toEqual([]); expect(coduri(ut, 2, Z, ctxOk)).toEqual([]); expect(coduri(ms, 2, Z, ctxOk)).toEqual([])
  })
  it('date lipsă / necitite = „neverificat” pe fiecare categorie', () => {
    expect(coduri(om, 2, Z, {})).toEqual(['concediu_neverificat:neverificat', 'autorizatie_neverificata:neverificat'])
    expect(coduri(om, 2, Z, { ...ctxOk, concedii: { stare: 'eroare', motiv: 'x' } })).toEqual(['concediu_neverificat:neverificat'])
    expect(coduri(ut, 2, Z, {})).toEqual(['utilaj_neverificat:neverificat'])
    expect(coduri(ut, 2, Z, { utilaje: { stare: 'ok', per: { 'u:10': { stare: 'Functional', vazutInStare: false } } } })).toEqual(['itp_neverificat:neverificat'])
    expect(coduri(ut, 2, Z, { utilaje: { stare: 'ok', per: { 'u:10': { stare: null, vazutInStare: true, clasa: 'utilaj' } } } })).toEqual(['utilaj_stare:neverificat'])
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
    expect(coduri(ut, 2, Z, c)).toEqual(['in_afara_alocarii:atentie'])
  })
  it('rezumatul numără doar resursele din echipe; confirmarea cere doar gravele, doar pentru echipe', () => {
    const p = planMic()
    const c = { ...ctxOk, concedii: { stare: 'ok', perOm: { 'o:2': [{ de: LUNI, pana: LUNI, status: 'aprobata' }] } }, utilaje: { stare: 'ok', per: { ...ctxOk.utilaje.per, 'u:10': { stare: 'Nefunctional', vazutInStare: true, clasa: 'utilaj' } } } }
    const h = calculeazaAvertismente(p, c)
    expect(rezumatAvertismente(p, h, 0)).toEqual({ total: { grav: 1, atentie: 0, neverificat: 0 }, peEchipa: { b: { grav: 1, atentie: 0, neverificat: 0 } } })
    expect(graveDeConfirmat(p, h, ['u:10'], 'a', { mod: 'zi', zi: LUNI }).map(x => x.text)).toEqual(['Nefuncțional'])
    expect(graveDeConfirmat(p, h, ['u:10'], null)).toEqual([])
    expect(graveDeConfirmat(p, h, ['u:10'], 'a').length).toBe(7)
  })
})

// ── Model independent + 5.000 de mutări aleatoare ───────────────────────────────────────────────────────────────────────────────
describe('5.000 de mutări aleatoare pe 150 de oameni / 80 de utilaje / 12 echipe (sămânță fixă)', () => {
  it('după FIECARE mutare: planul = modelul independent, fiecare resursă exact o dată pe zi; apoi anulare până la starea inițială', () => {
    const { plan: p0 } = genereazaSintetic({ oameni: 150, utilaje: 80, masini: 0, echipe: 12, samanta: 42, saptamana: LUNI })
    expect(p0.ordine.length).toBe(230); expect(p0.echipe.length).toBe(12)
    const snapshot = JSON.stringify(p0)
    const model = new Map(p0.ordine.map(c => [c, [...p0.alocare[c]]]))
    const echipe = new Set(p0.echipe.map(e => e.id))
    const rnd = prng(2027)
    const pick = a => a[Math.floor(rnd() * a.length)]
    let ist = istoricNou(p0), aplicate = 0, refuzate = 0
    for (let k = 0; k < 5000; k++) {
      const p = ist.prezent
      const sel = [...new Set(Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => pick(p0.ordine)))]
      const x = rnd()
      const tinta = x < 0.15 ? null : x < 0.2 ? 'nu-exista' : pick([...echipe])
      const mod = pick(['saptamana', 'zi', 'de_la', 'gresit']); const ziIdx = Math.floor(rnd() * 8)   // indicele 7 = zi din afara săptămânii
      const zi = ziIdx < 7 ? p.zile[ziIdx] : '2030-01-01'
      // modelul: ce ar trebui să se întâmple
      const valid = (tinta === null || echipe.has(tinta)) && mod !== 'gresit' && (mod === 'saptamana' || ziIdx < 7)
      const idx = mod === 'saptamana' ? [0, 1, 2, 3, 4, 5, 6] : mod === 'zi' ? [ziIdx] : [0, 1, 2, 3, 4, 5, 6].filter(i => i >= ziIdx)
      const schimba = valid && sel.some(c => idx.some(i => model.get(c)[i] !== tinta))
      const r = muta(p, sel, tinta, { mod, zi })
      expect(r.ok).toBe(schimba)
      if (!r.ok) { expect(r.plan).toBe(p); refuzate++ } else { aplicate++; for (const c of sel) for (const i of idx) model.get(c)[i] = tinta }
      ist = aplica(ist, r)
      // invariantele, numărate independent pe ce ARATĂ ecranul (coloaneZi) + egalitatea cu modelul
      let abateri = 0, lipsa = 0, dubluri = 0
      for (let i = 0; i < 7; i++) {
        const col = coloaneZi(ist.prezent, i)
        const vazut = new Map()
        for (const [e, lista] of Object.entries(col)) for (const c of lista) { vazut.set(c, (vazut.get(c) || 0) + 1); if ((e === 'null' ? null : e) !== model.get(c)[i]) abateri++ }
        lipsa += 230 - vazut.size
        for (const n of vazut.values()) if (n !== 1) dubluri++
      }
      if (abateri || lipsa || dubluri) expect({ mutarea: k, abateri, lipsa, dubluri }).toEqual({ mutarea: k, abateri: 0, lipsa: 0, dubluri: 0 })
    }
    expect(aplicate).toBeGreaterThan(3000); expect(refuzate).toBeGreaterThan(300)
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
    expect(a.plan.ordine.length).toBe(250); expect(a.planAnterior.saptamana).toBe('2027-03-15')
    expect(JSON.stringify(genereazaSintetic({ samanta: 6, saptamana: LUNI }).plan)).not.toBe(JSON.stringify(a.plan))
    const h = calculeazaAvertismente(a.plan, a.ctx)
    let t = 100
    const rap = ruleazaMutariAleatoare(a.plan, h, { n: 2000, samanta: 9, ceas: () => (t += 5) })
    expect(rap).toMatchObject({ pierduti: 0, dublati: 0, refuzuriCuSchimbare: 0, anulareCompleta: true })
    expect(rap.mutari + rap.refuzate).toBe(2000); expect(rap.mutari).toBeGreaterThan(1500); expect(rap.avertismenteGrave).toBeGreaterThan(0)
    expect(rap.timpMs).toBe(5)
    expect(ruleazaMutariAleatoare(a.plan, h, { n: 300, samanta: 9 }).mutari).toBe(ruleazaMutariAleatoare(a.plan, h, { n: 300, samanta: 9 }).mutari)
  })
})
