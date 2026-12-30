// Teste pe legătura cu baza de date a filei „👥 Echipe” (echipePlanServer.js). Date SINTETICE.
// Sursele independente (L25): contractul (docs/executie/ECHIPE_BD.md, tabelul §5), forma cererii din migrare (20270328a) și serverul FALS
// (echipeServerFals.testutil.js), care aplică diferențele direct pe rânduri, fără logica ecranului.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  functieLipsa, citestePlanServer, planDinServer, propunereNoua, planGol, cerereSalvare, cheieNoua, clasificaRaspuns, salveazaPlanServer,
  aceeasiPlanificare, TEXTE_REFUZ, RPC_CITESTE, RPC_SALVEAZA, NECUNOSCUT, NECUNOSCUT_FARA_DREPT, resurseDinStare, lamuresteConflict,
  DUPA_NECUNOSCUT, NECUNOSCUT_OCUPAT, NECUNOSCUT_REFUZ, decalajZiServer, ziCuDecalaj,
} from './echipePlanServer.js'
import { creeazaPlan, diferente, muta, echipaNoua, redenumeste, marcheazaCompleta, seteazaSarcina, dizolva, prng, sarcinaZi, ziPlanificata, editeazaEchipa } from './echipePlanLogica.js'
import { intrareDinPlan, pregatesteExport } from './echipePlanExport.js'
import { serverFals } from './echipeServerFals.testutil.js'

const LUNI = '2027-03-22', AZI = '2027-03-24'
const RESURSE = [
  ...[101, 102, 103, 104, 105].map(id => ({ cheie: 'o:' + id, eticheta: 'Om ' + id })),
  { cheie: 'u:201', eticheta: 'Utilaj 201' }, { cheie: 'm:203', eticheta: 'Mașina 203' },
]
const zile = l => Array.from({ length: 7 }, (_, k) => { const d = new Date(l + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10) })
// săptămâna 15–21.03 salvată: echipele 11 / 12; 101, 102 în 11, 103 în 12, utilajul 203 în 11; duminică 102 „doar ziua” în 12 (baza rămâne 11)
function salvata15() {
  const alocari = []
  zile('2027-03-15').forEach((z, k) => {
    alocari.push({ data: z, employee_id: 101, ordine: 0, echipa_id: 11, echipa_baza_id: 11 })
    alocari.push({ data: z, employee_id: 102, ordine: 1, echipa_id: k === 6 ? 12 : 11, echipa_baza_id: 11 })
    alocari.push({ data: z, employee_id: 103, ordine: 2, echipa_id: 12, echipa_baza_id: 12 })
    alocari.push({ data: z, active_id: 203, ordine: 3, echipa_id: 11, echipa_baza_id: 11 })
  })
  return { '2027-03-15': { versiune: 4, echipe: [{ id: 11, nume: 'Sudură', sarcina: { tip: 'tronson', valoare: 'T3' }, completa: true }, { id: 12, nume: 'Izolații', sarcina: null, completa: false }], alocari } }
}
// clientul fals: doar cele două RPC-uri + citirile din conflict
function client(s, extra = {}) {
  return {
    rpc: (n, a) => (n === RPC_CITESTE ? s.citeste(a) : n === RPC_SALVEAZA ? s.salveaza(a) : Promise.reject(new Error('rpc necunoscut ' + n))),
    from: t => {
      const q = { f: [], select: () => q, eq: (c, v) => { q.f.push([c, v]); return q }, maybeSingle: () => q,
        then: (a, b) => {
          const rows = t === 'executie_plan_saptamani' ? Object.values(s.saptamani).map(w => ({ id: w.saptamana_id, modificat_de: w.modificat_de, modificat_la: w.modificat_la }))
            : t === 'profiles' ? (extra.profiles || []) : []
          return Promise.resolve({ data: rows.find(r => q.f.every(([c, v]) => r[c] === v)) || null, error: null }).then(a, b)
        } }
      return q
    },
  }
}

describe('citirea: funcția lipsă = modul de azi; orice altă eroare = vizibilă', () => {
  it('doar PGRST202 („funcția nu există”) înseamnă „lipsă”', () => {
    expect(functieLipsa({ code: 'PGRST202' })).toBe(true)
    for (const e of [null, undefined, { code: '42883' }, { code: 'PGRST301' }, { code: '' }, { message: 'Failed to fetch' }]) expect(functieLipsa(e)).toBe(false)
  })
  it('lipsă → { disponibil: false }; 500 / rețea / fără drept → excepție cu text pentru om; răspunsul altui proiect → excepție', async () => {
    const c = r => ({ rpc: () => Promise.resolve(r) })
    expect(await citestePlanServer(c({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 }), { proiectId: 7, luni: LUNI })).toEqual({ disponibil: false })
    await expect(citestePlanServer(c({ data: null, error: { code: 'XX000', message: 'eroare internă' }, status: 500 }), { proiectId: 7, luni: LUNI })).rejects.toThrow('eroare internă')
    await expect(citestePlanServer(c({ data: null, error: { code: '42501', hint: 'PLAN_FARA_DREPT', message: 'x' }, status: 403 }), { proiectId: 7, luni: LUNI })).rejects.toThrow(/Nu ai drept să vezi/)
    await expect(citestePlanServer({ rpc: () => Promise.reject(new TypeError('Failed to fetch')) }, { proiectId: 7, luni: LUNI })).rejects.toThrow()
    const s = serverFals({ azi: AZI })
    const r = await citestePlanServer(client(s), { proiectId: 7, luni: LUNI })
    expect(r.disponibil).toBe(true); expect(s.apeluriCitire).toEqual([{ p_proiect: 7, p_luni: LUNI, p_resurse: null }])
    await expect(citestePlanServer(client(s), { proiectId: 8, luni: LUNI })).rejects.toThrow(/răspuns neașteptat/)
    const rau = { ...r.raspuns, poate_scrie: 'da' }
    await expect(citestePlanServer(c({ data: rau, error: null, status: 200 }), { proiectId: 7, luni: LUNI })).rejects.toThrow(/poate_scrie/)
  })
})

describe('planul din răspunsul serverului', () => {
  it('săptămâna preluată: echipele cu id-urile SURSEI (șiruri), membrii din baza duminicii în toate zilele (excepția nu trece), bifa nu', async () => {
    const s = serverFals({ azi: AZI, saptamani: salvata15() })
    const { raspuns } = await citestePlanServer(client(s), { proiectId: 7, luni: LUNI })
    expect(raspuns.stare.sursa).toEqual({ zi: '2027-03-21', versiune: 4 })
    expect(resurseDinStare(raspuns.stare)).toEqual({ employeeIds: [101, 102, 103], activeIds: [203] })
    const { plan, corectii } = planDinServer({ stare: raspuns.stare, resurse: RESURSE })
    expect(corectii).toEqual([])
    expect(plan.echipe.map(e => [e.id, e.nume, e.completa])).toEqual([['11', 'Sudură', false], ['12', 'Izolații', false]])
    expect(plan.alocare['o:102']).toEqual(Array(7).fill('11'))   // baza, nu excepția de duminică
    expect(plan.alocare['m:203']).toEqual(Array(7).fill('11'))   // utilajul își ia tipul (mașină) din lista ecranului
    expect(plan.alocare['o:104']).toEqual(Array(7).fill(null))
    expect(plan.ordine.slice(0, 3)).toEqual(['o:101', 'o:102', 'o:103']); expect(plan.preluatDin).toBe('2027-03-21'); expect(plan.sursaPreluare).toBe('plan')
  })
  it('săptămâna salvată: excepția „doar ziua” rămâne (vede ≠ bază); resursa necunoscută = corecție vizibilă; nume nenormalizat / echipă necunoscută = excepție', async () => {
    const s = serverFals({ azi: AZI, saptamani: salvata15() })
    const st = (await citestePlanServer(client(s), { proiectId: 7, luni: '2027-03-15' })).raspuns.stare
    const { plan, corectii } = planDinServer({ stare: st, resurse: RESURSE.filter(r => r.cheie !== 'o:103') })
    expect(plan.alocare['o:102'][6]).toBe('12'); expect(plan.baza['o:102'][6]).toBe('11'); expect(plan.sursaPreluare).toBe('salvat')
    expect(plan.echipe[0].completa).toBe(true)
    expect(corectii.length).toBe(7); expect(corectii[0]).toMatchObject({ cheie: 'o:103', tip: 'resursa_lipsa' })
    expect(() => planDinServer({ stare: { ...st, echipe: [{ ...st.echipe[0], nume: 'Sudură  dublu' }, st.echipe[1]] }, resurse: RESURSE })).toThrow(/numele sau sarcina/)
    expect(() => planDinServer({ stare: { ...st, alocari: [{ ...st.alocari[0], echipa_id: 99 }] }, resurse: RESURSE })).toThrow(/echipă necunoscută/)
    expect(() => planDinServer({ stare: { ...st, alocari: [st.alocari[0], st.alocari[0]] }, resurse: RESURSE })).toThrow(/de două ori/)
  })
  it('propunerea din pontaj (fără nimic în server): echipe NOI n1, n2…, zilele trecute goale, fără bifă; planul gol are aceleași resurse', () => {
    const { plan } = creeazaPlan({ saptamana: LUNI, resurse: RESURSE, echipe: [{ id: 'p:A', nume: 'Echipa A', completa: true }, { id: 'p:B', nume: 'Echipa B' }],
      alocare: { 'o:101': Array(7).fill('p:A'), 'o:103': Array(7).fill('p:B') } })
    const p = propunereNoua(plan, AZI)
    expect(p.echipe.map(e => [e.id, e.nume, e.completa])).toEqual([['n1', 'Echipa A', false], ['n2', 'Echipa B', false]])
    expect(p.alocare['o:101']).toEqual([null, null, 'n1', 'n1', 'n1', 'n1', 'n1']); expect(p.baza['o:103']).toEqual([null, null, 'n2', 'n2', 'n2', 'n2', 'n2'])
    const g = planGol(plan)
    expect(g.echipe).toEqual([]); expect(g.ordine).toEqual(plan.ordine)
    const d = diferente(g, p)
    expect(d.echipeNoi.map(e => e.id)).toEqual(['n1', 'n2']); expect(d.mutari.every(m => m.zi >= AZI)).toBe(true); expect(d.mutari.length).toBe(10)
  })
})

describe('cererea de salvare și cheia', () => {
  it('cheile cererii = EXACT cele cerute de migrare (sursa independentă: fn_executie_plan_valideaza)', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20270328a_executie_plan_echipe.sql', import.meta.url), 'utf8')
    const m = /fn_executie_plan_chei\(p\) IS DISTINCT FROM ARRAY\[([^\]]+)\]/.exec(sql)
    const asteptate = m[1].split(',').map(x => x.trim().replace(/'/g, ''))
    const c = cerereSalvare({ proiectId: '7', luni: LUNI, versiune: 0, sursa: undefined, diferente: { gol: true }, cheie: 'x' })
    expect(Object.keys(c).sort()).toEqual(asteptate)
    expect(c.proiect_id).toBe(7); expect(c.sursa).toBeNull()
  })
  it('cheia = UUID v4 cu litere mici (și fără randomUUID)', () => {
    const re = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    expect(cheieNoua()).toMatch(re)
    expect(cheieNoua({ randomUUID: () => 'ABCDEF01-2345-4789-8BCD-EF0123456789' })).toBe('abcdef01-2345-4789-8bcd-ef0123456789')
    const k = cheieNoua({ getRandomValues: b => { for (let i = 0; i < b.length; i++) b[i] = 255 - i; return b } })
    expect(k).toMatch(re)
    expect(cheieNoua()).not.toBe(cheieNoua())
  })
})

describe('clasificarea rezultatului (L05: doar refuzul serverului = „nimic scris”)', () => {
  const ctx = { proiectId: 7, luni: LUNI }
  it('refuz cu cod cunoscut / 4xx = refuz; rețea, 5xx, fără status, răspuns de neînțeles = necunoscut', async () => {
    const r = clasificaRaspuns({ data: null, error: { code: 'PT409', hint: 'PLAN_VERSIUNE', message: 'x', details: '{"versiune_curenta":3}' }, status: 409 }, ctx)
    expect(r).toMatchObject({ rez: 'refuz', cod: 'PLAN_VERSIUNE', actiune: 'conflict', detalii: { versiune_curenta: 3 } })
    expect(clasificaRaspuns({ data: null, error: { code: 'PGRST100', message: 'x' }, status: 400 }, ctx)).toMatchObject({ rez: 'refuz', actiune: 'program' })
    for (const x of [
      { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 },
      { data: null, error: { message: 'Bad gateway', code: '' }, status: 502 },
      { data: null, error: { message: 'x', code: 'XX000' }, status: 500 },
      { data: null, error: { message: 'x', code: 'PT409' } },                       // fără status și fără cod cunoscut
      { data: { ok: true }, error: null, status: 200 },                              // răspuns incomplet
      { data: null, error: null, status: 200 },
    ]) expect(clasificaRaspuns(x, ctx)).toEqual({ rez: 'necunoscut', text: NECUNOSCUT })
  })
  it('salveazaPlanServer: excepția clientului / timpul depășit = necunoscut; cheia lipsă = eroare de program', async () => {
    const cer = { proiect_id: 7, luni: LUNI, versiune: 0, cheie: cheieNoua(), sursa: null, diferente: {} }
    expect(await salveazaPlanServer({ rpc: () => { throw new TypeError('Failed to fetch') } }, cer)).toEqual({ rez: 'necunoscut', text: NECUNOSCUT })
    expect(await salveazaPlanServer({ rpc: () => new Promise(() => {}) }, cer, { timpMs: 20 })).toEqual({ rez: 'necunoscut', text: NECUNOSCUT })
    await expect(salveazaPlanServer({ rpc: () => Promise.resolve({}) }, { ...cer, cheie: 'ABC' })).rejects.toThrow(/cheia/)
  })
  it('retrimiterea după un rezultat necunoscut: refuzul de cont / drept NU dovedește nimic (serverul îl verifică înaintea cheii) → tot necunoscut', async () => {
    const cer = { proiect_id: 7, luni: LUNI, versiune: 0, cheie: cheieNoua(), sursa: null, diferente: {} }
    const fd = { rpc: () => Promise.resolve({ data: null, error: { code: '42501', hint: 'PLAN_FARA_DREPT', message: 'x' }, status: 403 }) }
    expect(await salveazaPlanServer(fd, cer)).toMatchObject({ rez: 'refuz', actiune: 'fara_drept' })
    expect(await salveazaPlanServer(fd, cer, { dupaNecunoscut: true })).toEqual({ rez: 'necunoscut', text: NECUNOSCUT_FARA_DREPT, cod: 'PLAN_FARA_DREPT' })
    // „ocupat” la o cerere PROASPĂTĂ = refuz curat (nimic scris, reîncearcă); după un necunoscut NU dovedește nimic (jak r1 P1): poate chiar
    // prima cerere ține lacătul și va comite
    const ocupat = { rpc: () => Promise.resolve({ data: null, error: { code: 'PT409', hint: 'PLAN_OCUPAT', message: 'x' }, status: 409 }) }
    expect(await salveazaPlanServer(ocupat, cer)).toMatchObject({ rez: 'refuz', actiune: 'reincearca' })
    expect(await salveazaPlanServer(ocupat, cer, { dupaNecunoscut: true })).toEqual({ rez: 'necunoscut', text: NECUNOSCUT_OCUPAT, cod: 'PLAN_OCUPAT' })
  })
  // jak r1 P1: clasificarea EXPLICITĂ, cod cu cod, a refuzurilor primite la retrimiterea unei cereri nelămurite. Sursa independentă: tabelul §5
  // din contract (codurile) + regula din brief: doar PLAN_VERSIUNE dovedește (cheia e căutată înaintea versiunii), restul păstrează „necunoscut”.
  describe('retrimiterea după un necunoscut: fiecare cod din contract', () => {
    const doc = readFileSync(new URL('../../docs/executie/ECHIPE_BD.md', import.meta.url), 'utf8')
    const sectiune = doc.slice(doc.indexOf('## 5. Refuzurile'), doc.indexOf('## 6.'))
    const randuri = [...sectiune.matchAll(/^\| `(PLAN_[A-Z_]+)` \| ([0-9A-Z]+) \(?([0-9/ A-Z]*)\)?/gm)].map(m => ({ cod: m[1], sqlstate: m[2] }))
    const cer = { proiect_id: 7, luni: LUNI, versiune: 3, cheie: cheieNoua(), sursa: null, diferente: {} }
    const cu = (hint, code, status) => ({ rpc: () => Promise.resolve({ data: null, error: { code, hint, message: 'Mesaj sintetic.', details: null }, status }) })
    it('tabelul §5 citit; fiecare cod are o clasă (dovedește / nu dovedește), doar PLAN_VERSIUNE dovedește', () => {
      expect(randuri.length).toBeGreaterThanOrEqual(24)
      expect(Object.keys(DUPA_NECUNOSCUT).sort()).toEqual(randuri.map(r => r.cod).sort())
      expect(Object.entries(DUPA_NECUNOSCUT).filter(([, v]) => v === 'dovedeste').map(([k]) => k)).toEqual(['PLAN_VERSIUNE'])
      expect(new Set(Object.values(DUPA_NECUNOSCUT))).toEqual(new Set(['dovedeste', 'nu_dovedeste']))
    })
    it('fiecare cod: după un necunoscut doar PLAN_VERSIUNE iese din „necunoscut”; textul nu spune niciodată „nimic nu s-a salvat”', async () => {
      for (const { cod, sqlstate } of randuri) {
        const status = { PT400: 400, PT409: 409, PT422: 422, 42501: 403 }[sqlstate] || 400
        const r = await salveazaPlanServer(cu(cod, sqlstate, status), cer, { dupaNecunoscut: true })
        if (cod === 'PLAN_VERSIUNE') { expect(r, cod).toMatchObject({ rez: 'refuz', cod, actiune: 'conflict' }); continue }
        expect(r.rez, cod).toBe('necunoscut')
        expect(r.cod, cod).toBe(cod)
        expect(r.text, cod).not.toMatch(/nimic nu s-a salvat/i)
        expect([NECUNOSCUT_FARA_DREPT, NECUNOSCUT_OCUPAT, NECUNOSCUT_REFUZ], cod).toContain(r.text)
        // aceeași cerere PROASPĂTĂ (fără necunoscut înainte) = refuzul obișnuit din contract
        expect((await salveazaPlanServer(cu(cod, sqlstate, status), cer)).rez, cod).toBe('refuz')
      }
    })
    it('4xx fără cod cunoscut, 401 / 403 fără cod, 42501 fără cod: după un necunoscut rămân necunoscute', async () => {
      for (const [code, status, text] of [['PGRST116', 406, NECUNOSCUT_REFUZ], ['', 400, NECUNOSCUT_REFUZ], ['PGRST301', 401, NECUNOSCUT_FARA_DREPT],
        ['', 403, NECUNOSCUT_FARA_DREPT], ['42501', 400, NECUNOSCUT_FARA_DREPT]]) {
        const r = await salveazaPlanServer(cu('', code, status), cer, { dupaNecunoscut: true })
        expect(r, code + status).toMatchObject({ rez: 'necunoscut', text })
        expect((await salveazaPlanServer(cu('', code, status), cer)).rez).toBe('refuz')
      }
    })
    it('răspunsul „deja” la retrimitere = dovada că prima a ajuns (ok)', async () => {
      const s = serverFals({ azi: AZI })
      s.comportament.push({ timpDupaCommit: true })
      const cl = { rpc: (n, a) => (n === RPC_SALVEAZA ? s.salveaza(a) : s.citeste(a)) }
      const st = (await citestePlanServer(cl, { proiectId: 7, luni: LUNI })).raspuns.stare
      const baza = planDinServer({ stare: st, resurse: RESURSE }).plan
      const c = cerereSalvare({ proiectId: 7, luni: LUNI, versiune: 0, sursa: null, diferente: diferente(baza, echipaNoua(baza, 'Nouă', null, { azi: AZI }).plan), cheie: cheieNoua() })
      expect((await salveazaPlanServer(cl, c, { timpMs: 20 })).rez).toBe('necunoscut')
      const r = await salveazaPlanServer(cl, c, { dupaNecunoscut: true })
      expect(r).toMatchObject({ rez: 'ok' }); expect(r.raspuns.deja).toBe(true)
    })
  })
})

describe('fiecare cod din contract are un text pentru om (fără termeni tehnici)', () => {
  const doc = readFileSync(new URL('../../docs/executie/ECHIPE_BD.md', import.meta.url), 'utf8')
  const sectiune = doc.slice(doc.indexOf('## 5. Refuzurile'), doc.indexOf('## 6.'))
  const coduri = [...sectiune.matchAll(/^\| `(PLAN_[A-Z_]+)` \|/gm)].map(m => m[1])
  it('tabelul §5 citit (altfel testul nu dovedește nimic); exact aceleași coduri', () => {
    expect(coduri.length).toBeGreaterThanOrEqual(24)
    expect(Object.keys(TEXTE_REFUZ).sort()).toEqual([...coduri].sort())
  })
  it('textele: cu majusculă, cu punct, fără coduri / SQL / JSON / „RPC” / „versiune” / „cheie”; spun dacă s-a salvat ceva', () => {
    for (const [cod, { text, actiune }] of Object.entries(TEXTE_REFUZ)) {
      expect(text, cod).toMatch(/^[A-ZĂÂÎȘȚ].*\.$/)
      expect(text, cod).not.toMatch(/PLAN_|SQL|JSON|RPC|PT\d|HTTP|\bnull\b|undefined|versiun|\bcheia\b|tranzac|server/i)
      expect(['relogare', 'fara_drept', 'reincearca', 'conflict', 'reincarca', 'corecteaza', 'program']).toContain(actiune)
      if (cod !== 'PLAN_VERSIUNE') expect(text, cod).toMatch(/Nimic nu s-a salvat|nimic nu s-a salvat/)
    }
    expect(NECUNOSCUT).not.toMatch(/PLAN_|HTTP|RPC|null/)
  })
})

describe('dus-întors prin serverul FALS (aplicare independentă de logica ecranului)', () => {
  // planul ecranului + operații aleatoare → diferente() → salvare → recitire → același plan (după numele echipelor)
  it('secvențe aleatoare de mutări / echipe noi / redenumiri / sarcini / bife / dizolvări, pe săptămâna preluată și apoi salvată', async () => {
    for (const samanta of [1, 2, 3, 4, 5, 6]) {
      const s = serverFals({ azi: AZI, saptamani: salvata15() })
      const c = client(s)
      let st = (await citestePlanServer(c, { proiectId: 7, luni: LUNI })).raspuns.stare
      for (let runda = 0; runda < 3; runda++) {
        const baza = planDinServer({ stare: st, resurse: RESURSE }).plan
        let p = baza
        const rnd = prng(samanta * 10 + runda)
        for (let k = 0; k < 12; k++) {
          const x = rnd(), ech = p.echipe
          let r
          if (x < 0.55) r = muta(p, [RESURSE[Math.floor(rnd() * RESURSE.length)].cheie], rnd() < 0.2 || !ech.length ? null : ech[Math.floor(rnd() * ech.length)].id, { mod: ['de_la', 'zi', 'saptamana'][Math.floor(rnd() * 3)], zi: p.zile[2 + Math.floor(rnd() * 5)], azi: AZI })
          else if (x < 0.65) r = echipaNoua(p, 'Nouă ' + samanta + runda + k, null, { azi: AZI })
          else if (x < 0.75 && ech.length) r = redenumeste(p, ech[0].id, 'Redenumită ' + k, { azi: AZI })
          else if (x < 0.82 && ech.length) r = seteazaSarcina(p, ech[ech.length - 1].id, { tip: 'text', valoare: 'S' + k }, { azi: AZI })
          else if (x < 0.95 && ech.length) { const e = ech[Math.floor(rnd() * ech.length)]; r = marcheazaCompleta(p, e.id, !e.completa, { azi: AZI }) }
          else if (ech.length) r = dizolva(p, ech[ech.length - 1].id, { azi: AZI })
          if (r?.ok) p = r.plan
        }
        const d = diferente(baza, p)
        const cer = cerereSalvare({ proiectId: 7, luni: LUNI, versiune: st.versiune, sursa: st.sursa, diferente: d, cheie: cheieNoua() })
        const rez = await salveazaPlanServer(c, cer)
        // o echipă dizolvată care mai are pe cineva în zilele trecute rămâne în plan; aici zilele trecute nu se ating, deci totul trebuie să treacă
        expect(rez.rez, JSON.stringify(rez)).toBe('ok')
        st = (await citestePlanServer(c, { proiectId: 7, luni: LUNI })).raspuns.stare
        const recitit = planDinServer({ stare: st, resurse: RESURSE }).plan
        expect(aceeasiPlanificare(recitit, p), `sămânța ${samanta}, runda ${runda}`).toBe(true)
        expect(st.versiune).toBe(runda + 1)
      }
    }
  })
  it('aceeași cheie + același conținut = rezultatul primei salvări (`deja`), o singură aplicare; aceeași cheie + alt conținut = refuz', async () => {
    const s = serverFals({ azi: AZI, saptamani: salvata15() })
    const c = client(s)
    const st = (await citestePlanServer(c, { proiectId: 7, luni: LUNI })).raspuns.stare
    const baza = planDinServer({ stare: st, resurse: RESURSE }).plan
    const p = muta(baza, ['o:104'], '12', { mod: 'de_la', zi: AZI, azi: AZI }).plan
    const cer = cerereSalvare({ proiectId: 7, luni: LUNI, versiune: 0, sursa: st.sursa, diferente: diferente(baza, p), cheie: cheieNoua() })
    s.comportament.push({ pierdut: true })
    expect((await salveazaPlanServer(c, cer)).rez).toBe('necunoscut')
    const r2 = await salveazaPlanServer(c, JSON.parse(JSON.stringify(cer)), { dupaNecunoscut: true })
    expect(r2.rez).toBe('ok'); expect(r2.raspuns.deja).toBe(true); expect(s.saptamani[LUNI].versiune).toBe(1)
    const r3 = await salveazaPlanServer(c, { ...cer, diferente: diferente(baza, baza) })
    expect(r3).toMatchObject({ rez: 'refuz', cod: 'PLAN_CHEIE_ALT_CONTINUT' })
  })
  it('conflictul: cine / când a salvat (citit din antet + profil), dacă planul salvat e deja identic; nimic scris', async () => {
    const s = serverFals({ azi: AZI, saptamani: salvata15() })
    const c = client(s, { profiles: [{ id: 'uid-alt', name: 'Șef  Sintetic' }] })
    s.salveazaAltcineva('2027-03-15', () => {})
    const st = (await citestePlanServer(c, { proiectId: 7, luni: '2027-03-15' })).raspuns.stare
    const curent = planDinServer({ stare: st, resurse: RESURSE }).plan
    const l = await lamuresteConflict(c, { proiectId: 7, luni: '2027-03-15', resurse: RESURSE, curent })
    expect(l).toMatchObject({ versiune: 5, cine: 'Șef Sintetic', identic: true, la: '2027-03-24T08:55:00Z' })
    const altul = muta(curent, ['o:104'], '11', { mod: 'saptamana', azi: null }).plan
    expect((await lamuresteConflict(c, { proiectId: 7, luni: '2027-03-15', resurse: RESURSE, curent: altul })).identic).toBe(false)
    expect(s.apeluriSalvare).toEqual([])
  })
})

// ── jak r1 P2: sarcina EFECTIVĂ a zilei (`echipe[].zile`) păstrată din server și folosită în afișare / export / ziua planificată ─────────────
// Sursa independentă: serverul fals fixează sarcina veche pe zilele trecute la o schimbare de sarcină (contractul §4.3), pe rânduri.
function saptamana22() {
  const alocari = zile('2027-03-22').flatMap(z => [{ data: z, employee_id: 101, ordine: 0, echipa_id: 21, echipa_baza_id: 21 }, { data: z, employee_id: 103, ordine: 1, echipa_id: 22, echipa_baza_id: 22 }])
  return { [LUNI]: { versiune: 2, echipe: [{ id: 21, nume: 'Sudură', sarcina: { tip: 'tronson', valoare: 'T3' } }, { id: 22, nume: 'Izolații', sarcina: null }], alocari } }
}
const T3 = { tip: 'tronson', valoare: 'T3' }, T4 = { tip: 'tronson', valoare: 'T4' }
async function cuSarcinaSchimbata() {
  const s = serverFals({ azi: AZI, saptamani: saptamana22() }); const c = client(s)
  const st = (await citestePlanServer(c, { proiectId: 7, luni: LUNI })).raspuns.stare
  const baza = planDinServer({ stare: st, resurse: RESURSE }).plan
  const nou = seteazaSarcina(baza, '21', T4, { azi: AZI }).plan
  const r = await salveazaPlanServer(c, cerereSalvare({ proiectId: 7, luni: LUNI, versiune: 2, sursa: null, diferente: diferente(baza, nou), cheie: cheieNoua() }))
  expect(r.rez).toBe('ok')
  const st2 = (await citestePlanServer(c, { proiectId: 7, luni: LUNI })).raspuns.stare
  return { s, c, baza, nou, st2, plan: planDinServer({ stare: st2, resurse: RESURSE }).plan }
}
describe('P2 (jak r1): sarcina zilelor trecute', () => {
  it('serverul fals întoarce `zile` nevide (luni + marți = T3), sarcina săptămânii T4', async () => {
    const { st2 } = await cuSarcinaSchimbata()
    const e = st2.echipe.find(x => x.id === 21)
    expect(e.sarcina).toEqual(T4); expect(e.zile).toEqual([{ data: '2027-03-22', sarcina: T3 }, { data: '2027-03-23', sarcina: T3 }])
  })
  it('planDinServer păstrează sarcina fiecărei zile; sarcinaZi = cea fixată pe zilele trecute, a săptămânii în rest', async () => {
    const { plan } = await cuSarcinaSchimbata()
    expect([0, 1, 2, 3, 4, 5, 6].map(i => sarcinaZi(plan, '21', i))).toEqual([T3, T3, T4, T4, T4, T4, T4])
    expect([0, 1, 2, 3, 4, 5, 6].map(i => sarcinaZi(plan, '22', i))).toEqual(Array(7).fill(null))
  })
  it('diferente() nu inventează schimbări din sarcinile zilelor; ele trec neatinse prin mutări / bife / editări', async () => {
    const { plan } = await cuSarcinaSchimbata()
    expect(diferente(plan, plan).gol).toBe(true)
    const m = muta(plan, ['o:104'], '21', { mod: 'de_la', zi: '2027-03-25', azi: AZI }).plan
    const d = diferente(plan, m)
    expect(d.sarcini).toEqual([]); expect(d.redenumite).toEqual([]); expect(d.mutari.length).toBe(4)
    expect(m.sarciniZi).toBe(plan.sarciniZi)
    const b = marcheazaCompleta(redenumeste(m, '21', 'Sudură Nord', { azi: AZI }).plan, '22', true, { azi: AZI }).plan
    expect(sarcinaZi(b, '21', 0)).toEqual(T3); expect(diferente(plan, b).sarcini).toEqual([])
  })
  it('ecranul fixează local trecutul ca serverul: planul de dinainte de salvare = planul recitit (aceeasiPlanificare cu sarcinile zilelor)', async () => {
    const { nou, plan } = await cuSarcinaSchimbata()
    expect([0, 1, 2].map(i => sarcinaZi(nou, '21', i))).toEqual([T3, T3, T4])
    expect(aceeasiPlanificare(nou, plan)).toBe(true)
    // o zi trecută cu altă sarcină = alt plan (comparația o vede)
    const altul = { ...plan, sarciniZi: { ...plan.sarciniZi, 21: { '2027-03-22': T4, '2027-03-23': T3 } } }
    expect(aceeasiPlanificare(altul, plan)).toBe(false)
    // echipa nouă a ecranului începe azi: nimic de fixat; o echipă cu prima zi marți: doar de la ea
    const n = echipaNoua(plan, 'Nouă', T3, { azi: AZI }); const n2 = seteazaSarcina(n.plan, n.id, T4, { azi: AZI }).plan
    expect(sarcinaZi(n2, n.id, 0)).toEqual(T4)
    const pz = creeazaPlan({ saptamana: LUNI, resurse: RESURSE, echipe: [{ id: '30', nume: 'Mijloc', sarcina: T3 }], primaZi: { 30: '2027-03-23' } }).plan
    const pz2 = seteazaSarcina(pz, '30', T4, { azi: AZI }).plan
    expect([0, 1, 2].map(i => sarcinaZi(pz2, '30', i))).toEqual([T4, T3, T4])
    // a doua schimbare nu rescrie zilele fixate deja
    const X = { tip: 'text', valoare: 'X' }
    const de2 = seteazaSarcina(seteazaSarcina(plan, '21', X, { azi: '2027-03-25' }).plan, '21', T4, { azi: '2027-03-26' }).plan
    expect([0, 1, 2, 3, 4].map(i => sarcinaZi(de2, '21', i))).toEqual([T3, T3, T4, X, T4])
  })
  it('exportul: pe o zi = sarcina zilei; pe săptămână = intervale; ziua planificată = sarcina zilei, duminica = sarcina săptămânii (preluarea din contract)', async () => {
    const { plan, c } = await cuSarcinaSchimbata()
    const intr = intrareDinPlan(plan, { proiect: 'P', generatLa: 'x' })
    expect(intr.echipe[0].sarcinaZile).toEqual(['Tronson: T3', 'Tronson: T3', 'Tronson: T4', 'Tronson: T4', 'Tronson: T4', 'Tronson: T4', 'Tronson: T4'])
    expect(pregatesteExport(intr, { zi: 0 }).echipe[0].sarcina).toBe('Tronson: T3')
    expect(pregatesteExport(intr, { zi: 3 }).echipe[0].sarcina).toBe('Tronson: T4')
    expect(pregatesteExport(intr).echipe[0].sarcina).toBe('Lu–Ma: Tronson: T3 · Mi–Du: Tronson: T4')
    expect(pregatesteExport(intr).echipe[1].sarcina).toBe('')
    expect(ziPlanificata(plan, 1).echipe.find(e => e.id === '21').sarcina).toEqual(T3)
    expect(ziPlanificata(plan, 6).echipe.find(e => e.id === '21').sarcina).toEqual(T4)
    // săptămâna următoare, citită de la server (preluată): sarcina săptămânii, fără sarcini fixate
    const urm = (await citestePlanServer(c, { proiectId: 7, luni: '2027-03-29' })).raspuns.stare
    expect(urm.echipe.find(e => e.nume === 'Sudură')).toMatchObject({ sarcina: T4, zile: [] })
    const pu = planDinServer({ stare: urm, resurse: RESURSE }).plan
    expect([0, 6].map(i => sarcinaZi(pu, '21', i))).toEqual([T4, T4])
  })
  it('forma `zile` / `prima_zi` din răspuns e verificată (altfel excepție, nu ocolire)', async () => {
    const { st2 } = await cuSarcinaSchimbata()
    const cu = f => ({ ...st2, echipe: st2.echipe.map(e => (e.id === 21 ? f(e) : e)) })
    const fara = (e, k) => Object.fromEntries(Object.entries(e).filter(([x]) => x !== k))
    for (const [m, st] of [
      ['zile lipsă', cu(e => fara(e, 'zile'))],
      ['cheie în plus', cu(e => ({ ...e, zile: [{ ...e.zile[0], x: 1 }] }))],
      ['zi în afara săptămânii', cu(e => ({ ...e, zile: [{ data: '2027-03-21', sarcina: T3 }] }))],
      ['zi dublată', cu(e => ({ ...e, zile: [e.zile[0], e.zile[0]] }))],
      ['înaintea primei zile', cu(e => ({ ...e, prima_zi: '2027-03-23' }))],
      ['sarcină stricată', cu(e => ({ ...e, zile: [{ data: '2027-03-22', sarcina: { tip: 'tronson' } }] }))],
      ['sarcină care nu e exactă', cu(e => ({ ...e, zile: [{ data: '2027-03-22', sarcina: { tip: 'tronson', valoare: ' T3 ' } }] }))],
      ['prima zi lipsă', cu(e => fara(e, 'prima_zi'))],
    ]) expect(() => planDinServer({ stare: st, resurse: RESURSE }), m).toThrow(/răspuns neașteptat/)
  })
})

// ── jak r1 P3: ziua serverului = ceasul local + decalajul cel mai mic care îl aduce în ziua serverului ───────────────────────────────────────
describe('P3 (jak r1): decalajZiServer / ziCuDecalaj', () => {
  const t = s => new Date(s).getTime()
  it('aceeași zi = decalaj 0; ceasul local rămas în urmă = împins la începutul zilei serverului; înainte = tras la sfârșitul ei', () => {
    expect(decalajZiServer('2027-03-24', t('2027-03-24T09:00:00Z'))).toBe(0)
    const d1 = decalajZiServer('2027-03-25', t('2027-03-24T21:50:00Z'))   // 23:50 miercuri local, serverul joi
    expect(d1).toBe(10 * 60e3)
    expect(ziCuDecalaj(new Date('2027-03-24T21:50:00Z'), d1)).toBe('2027-03-25')
    expect(ziCuDecalaj(new Date('2027-03-24T22:05:00Z'), d1)).toBe('2027-03-25')   // 00:05 joi local: tot joi, nu vineri
    expect(ziCuDecalaj(new Date('2027-03-25T21:55:00Z'), d1)).toBe('2027-03-26')   // a doua zi: vineri
    const d2 = decalajZiServer('2027-03-24', t('2027-03-24T22:01:00Z'))   // 00:01 joi local, serverul încă miercuri
    expect(ziCuDecalaj(new Date('2027-03-24T22:01:00Z'), d2)).toBe('2027-03-24')
    expect(d2).toBe(-(60e3 + 1))
    const d3 = decalajZiServer('2027-03-25', t('2027-03-24T08:00:00Z'))   // ceasul cu o zi în urmă (10:00 miercuri local)
    expect(ziCuDecalaj(new Date('2027-03-24T08:00:00Z'), d3)).toBe('2027-03-25')
  })
  it('schimbarea orei: începutul zilei în ora României (iarnă +2, vară +3)', () => {
    expect(decalajZiServer('2027-03-29', t('2027-03-28T20:50:00Z'))).toBe(10 * 60e3)   // după trecerea la ora de vară: miezul nopții = 21:00Z
    expect(decalajZiServer('2027-03-24', t('2027-03-23T21:50:00Z'))).toBe(10 * 60e3)   // iarnă: miezul nopții = 22:00Z
    expect(decalajZiServer('2027-11-01', t('2027-10-31T21:50:00Z'))).toBe(10 * 60e3)   // după trecerea la ora de iarnă
  })
  it('ziua serverului lipsă / greșită = excepție (nu ziua locală pe tăcute)', () => {
    for (const z of [null, '', '2027-02-30', '25.03.2027']) expect(() => decalajZiServer(z, Date.now())).toThrow()
  })
})
