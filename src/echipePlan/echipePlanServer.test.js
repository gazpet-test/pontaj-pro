// Teste pe legătura cu baza de date a filei „👥 Echipe” (echipePlanServer.js). Date SINTETICE.
// Sursele independente (L25): contractul (docs/executie/ECHIPE_BD.md, tabelul §5), forma cererii din migrare (20270328a) și serverul FALS
// (echipeServerFals.testutil.js), care aplică diferențele direct pe rânduri, fără logica ecranului.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  functieLipsa, citestePlanServer, planDinServer, propunereNoua, planGol, cerereSalvare, cheieNoua, clasificaRaspuns, salveazaPlanServer,
  aceeasiPlanificare, TEXTE_REFUZ, RPC_CITESTE, RPC_SALVEAZA, NECUNOSCUT, NECUNOSCUT_FARA_DREPT, resurseDinStare, lamuresteConflict,
} from './echipePlanServer.js'
import { creeazaPlan, diferente, muta, echipaNoua, redenumeste, marcheazaCompleta, seteazaSarcina, dizolva, prng } from './echipePlanLogica.js'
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
    const ocupat = { rpc: () => Promise.resolve({ data: null, error: { code: 'PT409', hint: 'PLAN_OCUPAT', message: 'x' }, status: 409 }) }
    expect(await salveazaPlanServer(ocupat, cer, { dupaNecunoscut: true })).toMatchObject({ rez: 'refuz', actiune: 'reincearca' })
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
