import { describe, it, expect } from 'vitest'
import {
  adunaZile, oameniDinPersonal, alimentariPeUtilaj, progresTronsoane, stareUtilaje, alerteDinLogistica,
  alerteDinDocumente, alerteDinMeteo, sorteazaAlerteTv, combinaCuVechi, citesteTot,
} from './tvDate.js'
import { alerteCareIntrerup } from './tvRotatie.js'

describe('zile calendaristice', () => {
  it('trecerea de lună / an / zi bisectă', () => {
    expect(adunaZile('2027-01-01', -1)).toBe('2026-12-31')
    expect(adunaZile('2028-02-28', 1)).toBe('2028-02-29')
    expect(adunaZile('2026-03-29', -14)).toBe('2026-03-15')
    expect(adunaZile('nu', 1)).toBe(null)
  })
})

describe('oameni azi (doar numere, fără nume)', () => {
  it('suma pe meserii, meseriile cu 0 nu apar', () => {
    const r = oameniDinPersonal({ sudori: 4, lacatusi: '3', operatori: 0, soferi: 2, necalificati: 5, tesa: null, altii: 1 })
    expect(r.total).toBe(15)
    expect(r.pe.map(x => x.eticheta)).toEqual(['Sudori', 'Lăcătuși', 'Șoferi', 'Necalificați', 'Alții'])
  })
  it('fără rând = 0 oameni (rândul lipsă nu e eroare)', () => {
    expect(oameniDinPersonal(null)).toEqual({ total: 0, pe: [] })
  })
})

describe('alimentări azi', () => {
  it('grupate pe utilaj, descrescător după litri, fără prețuri', () => {
    const active = new Map([['7', { id: 7, cod_intern: 'EX-01', marca: 'CAT' }], ['9', { id: 9, nr_inmatriculare: 'PH-01-GAZ' }]])
    const r = alimentariPeUtilaj([
      { active_id: 7, cantitate_litri: 100, pret_total: 999 }, { active_id: 9, cantitate_litri: 150 }, { active_id: 7, cantitate_litri: '80.5' },
    ], active)
    expect(r.totalLitri).toBe(330.5)
    expect(r.lista.map(x => [x.nume, x.litri, x.nr])).toEqual([['EX-01 · CAT', 180.5, 2], ['PH-01-GAZ', 150, 1]])
    expect(JSON.stringify(r)).not.toContain('999')
  })
})

describe('progres pe tronsoane', () => {
  it('lungimea finalizată / totală și suduri executate / plan', () => {
    const r = progresTronsoane([
      { cod: 'T1', status: 'finalizat', lungime_planificata_km: 2, nr_suduri_plan: 100, nr_suduri_exec: 100 },
      { cod: 'T2', status: 'in_lucru', lungime_planificata_km: 3, nr_suduri_plan: 200, nr_suduri_exec: 50 },
    ])
    expect(r.km).toEqual({ total: 5, finalizat: 2, pct: 40 })
    expect(r.suduri).toEqual({ plan: 300, exec: 150, pct: 50 })
    expect(r.inLucru).toEqual([{ cod: 'T2', status: 'in lucru', pct: 25 }])
  })
  it('fără plan nu inventează procente', () => {
    expect(progresTronsoane([{ status: 'nou' }]).km.pct).toBe(null)
    expect(progresTronsoane([]).suduri.pct).toBe(null)
  })
})

describe('utilaje', () => {
  it('defect din raport, service / deep sleep din Logistică', () => {
    const active = new Map([['1', { id: 1, cod_intern: 'A1', stare: 'Functional' }], ['2', { id: 2, cod_intern: 'A2', stare: 'In service' }], ['3', { id: 3, cod_intern: 'A3', deep_sleep: true }]])
    const r = stareUtilaje([
      { active_id: 1, stare: 'nefunctional', motiv: 'pompă' }, { active_id: 2, stare: 'functional' }, { active_id: 3 }, { cod: 'manual', stare: 'functional' },
    ], active)
    expect([r.total, r.functional, r.defect, r.service, r.deep_sleep]).toEqual([4, 1, 1, 1, 1])
    expect(r.probleme[0]).toMatchObject({ nume: 'A1', stare: 'defect', motiv: 'pompă' })
  })
})

describe('alerte', () => {
  it('Logistică: doar utilajele șantierului; „critic” întrerupe rotația', () => {
    const r = alerteDinLogistica([
      { tip: 'revizie_km', nivel: 'critic', asset_id: 5, nr_inmatriculare: 'PH-05', mesaj: 'revizie depășită' },
      { tip: 'revizie_data', nivel: 'urgent', asset_id: 5, mesaj: 'revizie în 5 zile' },
      { tip: 'revizie_km', nivel: 'critic', asset_id: 99, mesaj: 'alt șantier' },
    ], ['5'])
    expect(r.map(a => a.prioritate)).toEqual(['critical', 'week'])
    expect(alerteCareIntrerup(r)).toHaveLength(1)
  })
  it('documente: ITP expirat = roșu; expiră în 20 de zile = nu întrerupe', () => {
    const active = [{ id: 5, nr_inmatriculare: 'PH-05' }]
    const tipuri = [{ id: 1, nume: 'ITP' }, { id: 2, nume: 'RCA' }]
    const docs = [
      { id: 1, active_id: 5, tip_id: 1, data_expirare: '2026-12-01' },
      { id: 2, active_id: 5, tip_id: 2, data_expirare: '2026-12-31' },
    ]
    const r = alerteDinDocumente(docs, active, tipuri, '2026-12-11')
    expect(r.map(a => [a.titlu, a.prioritate])).toEqual([['ITP · PH-05', 'critical'], ['RCA · PH-05', 'attention']])
    // D12: RCA reînnoit (document nou pe același activ + tip) → doar ultimul document contează, cel vechi nu mai strigă
    const reinnoit = alerteDinDocumente([...docs, { id: 3, active_id: 5, tip_id: 2, data_expirare: '2027-06-01' }], active, tipuri, '2026-12-11')
    expect(reinnoit.map(a => [a.titlu, a.prioritate])).toEqual([['ITP · PH-05', 'critical']])
  })
  it('meteo: avertizarea apare, dar nu întrerupe rotația', () => {
    const r = alerteDinMeteo({ alerte: [{ titlu: 'Cod galben vânt' }] })
    expect(r[0].titlu).toBe('Vreme: Cod galben vânt')
    expect(alerteCareIntrerup(r)).toEqual([])
  })
  it('sortare: roșu, galben, restul', () => {
    expect(sorteazaAlerteTv([{ titlu: 'b', prioritate: 'attention' }, { titlu: 'a', prioritate: 'critical' }, { titlu: 'c', prioritate: 'week' }]).map(a => a.titlu)).toEqual(['a', 'c', 'b'])
  })
})

describe('date vechi la eroare (L18)', () => {
  it('slide-ul cu eroare păstrează ultimele date bune, marcate vechi', () => {
    const vechi = { oameni: { ok: true, date: { total: 12, pe: [] } }, meteo: { ok: true, date: {} } }
    const nou = { oameni: { ok: false, eroare: 'cod 500' }, meteo: { ok: true, date: { curent: {} } } }
    const r = combinaCuVechi(nou, vechi)
    expect(r.oameni).toEqual({ ok: true, date: { total: 12, pe: [] }, vechi: true, eroare: 'cod 500' })
    expect(r.meteo).toBe(nou.meteo)
  })
  it('alertele nu se păstrează vechi: o listă veche (chiar goală) nu acoperă o citire eșuată', () => {
    const r = combinaCuVechi({ alerte: { ok: false, eroare: 'dependență' } }, { alerte: { ok: true, date: [] } })
    expect(r.alerte).toEqual({ ok: false, eroare: 'dependență' })
  })
  it('fără date anterioare, eroarea rămâne eroare (nu devine 0)', () => {
    const nou = { oameni: { ok: false, eroare: 'x' } }
    expect(combinaCuVechi(nou, null).oameni.ok).toBe(false)
  })
})

// Client fals: răspunde pe tabel; înregistrează filtrele și ce s-a cerut, ca să verificăm că nu se scrie nimic.
function clientFals(raspunsuri) {
  const apeluri = []
  return {
    apeluri,
    from(tabel) {
      const st = { tabel, metoda: null, filtre: [] }
      apeluri.push(st)
      const b = {
        select(c) { st.metoda = 'select'; st.coloane = c; return b },
        eq(k, v) { st.filtre.push(['eq', k, v]); return b }, lte(k, v) { st.filtre.push(['lte', k, v]); return b },
        gte(k, v) { st.filtre.push(['gte', k, v]); return b }, in(k, v) { st.filtre.push(['in', k, v]); return b },
        gt(k, v) { st.gt = [k, v]; return b },   // cursorul keyset (nu un filtru de date): ținut separat
        order() { return b }, limit(n) { st.limit = n; return b },
        maybeSingle() { st.single = true; return b },
        then(res, rej) {
          const r = raspunsuri[tabel]
          let out = typeof r === 'function' ? r(st) : r
          if (Array.isArray(out) && !st.single) {   // paginare: gt pe id + limit, ca serverul
            if (st.gt) out = out.filter(x => x[st.gt[0]] > st.gt[1])
            if (st.limit != null) out = out.slice(0, st.limit)
          }
          const v = out?.error ? { data: null, error: out.error } : { data: st.single ? (Array.isArray(out) ? out[0] ?? null : out ?? null) : (out ?? []), error: null }
          return Promise.resolve(v).then(res, rej)
        },
      }
      return b
    },
  }
}

describe('citesteTot (client fals)', () => {
  const acum = new Date('2026-12-11T10:00:00Z')
  const proiect = { id: 25, site_id: 40, data_termen: '2026-12-31' }
  it('citește doar (select), pe șantierul / proiectul cerut, cu ziua din România', async () => {
    const c = clientFals({
      v_pontaj_personal_santier: { sudori: 3, altii: 1 },
      meteo_cache: { curent: { temp: 2 }, alerte: [] },
      rapoarte_zilnice: st => st.filtre.some(f => f[0] === 'lte') ? { data: '2026-12-10', utilaje_snapshot: [{ active_id: 5, stare: 'functional' }] } : { lucrari_efectuate: 'sudură T2' },
      logistica_alimentari: [{ id: 1, active_id: 5, cantitate_litri: 60 }],
      logistica_active: [{ id: 5, cod_intern: 'EX-05', stare: 'Functional' }],
      executie_tronsoane: [],
      izo_documente_intrare: [],
      v_logistica_alerte_globale: [{ tip: 'revizie_km', nivel: 'critic', asset_id: 5, mesaj: 'revizie' }],
      logistica_documente: [], logistica_tipuri_documente: [],
    })
    const d = await citesteTot(c, proiect, acum)
    expect(d.azi).toBe('2026-12-11'); expect(d.ieri).toBe('2026-12-10')
    expect(d.termen).toEqual({ data: '2026-12-31', zile: 20 })
    expect(d.oameni.date.total).toBe(4)
    expect(d.alimentari.date.totalLitri).toBe(60)
    expect(d.utilaje.date.functional).toBe(1)
    expect(d.raport.date.lucrari_efectuate).toBe('sudură T2')
    expect(alerteCareIntrerup(d.alerte.date)).toHaveLength(1)
    expect(c.apeluri.every(a => a.metoda === 'select')).toBe(true)
    const f = t => c.apeluri.find(a => a.tabel === t).filtre
    expect(f('v_pontaj_personal_santier')).toEqual([['eq', 'site_id', 40], ['eq', 'data', '2026-12-11']])
    expect(f('executie_tronsoane')).toEqual([['eq', 'proiect_id', 25]])
    // fără coloane de bani pe ecran
    expect(c.apeluri.map(a => a.coloane).join(',')).not.toMatch(/pret|valoare|suma/)
  })
  it('o eroare pe un slide nu golește celelalte și nu devine „0”', async () => {
    const c = clientFals({
      v_pontaj_personal_santier: { error: { code: '42501' } },
      meteo_cache: null, rapoarte_zilnice: null, logistica_alimentari: [], executie_tronsoane: [], izo_documente_intrare: [],
    })
    const d = await citesteTot(c, proiect, acum)
    expect(d.oameni).toEqual({ ok: false, eroare: 'cod 42501' })
    expect(d.alimentari.ok).toBe(true)
    expect(d.alerte).toEqual({ ok: true, date: [] })
  })
  it('proiect fără șantier legat: slide-urile pe șantier spun asta, cele pe proiect merg', async () => {
    const c = clientFals({ executie_tronsoane: [{ id: 1, status: 'finalizat', lungime_planificata_km: 1 }], izo_documente_intrare: [] })
    const d = await citesteTot(c, { id: 25, site_id: null }, acum)
    expect(d.oameni.ok).toBe(false)
    expect(d.tronsoane.date.km.pct).toBe(100)
    expect(c.apeluri.map(a => a.tabel)).not.toContain('v_pontaj_personal_santier')
  })
})

// ---- Runda 2 (review Jakarinos #1379) ----
import { stareUtilaje as stareU, faraPlafon, toateKeyset, inBucati, slideuriPicate, progresTronsoane as progresT, PLAFON_SERVER } from './tvDate.js'

describe('L18: starea necunoscută a utilajului nu devine „funcțional”', () => {
  const act = new Map([['1', { id: 1, stare: 'Functional' }], ['2', { id: 2, stare: 'CevaNou' }]])
  it('activ lipsă din răspuns / stare nerecunoscută (raport sau Logistică) = necunoscut; funcțional doar dovedit', () => {
    const r = stareU([{ active_id: 1, stare: 'functional' }, { active_id: 9, stare: 'functional' }, { active_id: 1, stare: 'altceva' }, { active_id: 2, stare: 'functional' }, { cod: 'X', stare: 'functional' }], act)
    expect(r.functional).toBe(2)          // activul 1 + rândul fără activ, cu stare „functional” recunoscută
    expect(r.necunoscut).toBe(3)
    expect(r.probleme.filter(u => u.stare === 'necunoscut')).toHaveLength(3)
  })
})

describe('L23: nicio listă tăiată în tăcere', () => {
  const pager = (rows, plafon) => {
    const apeluri = []
    const fa = (dupa) => { const st = { dupa }; apeluri.push(st); const b = { order: () => b, limit: (n) => { st.n = n; return b },
      then: (res) => Promise.resolve({ data: rows.filter(r => dupa == null || r.id > dupa).slice(0, Math.min(st.n, plafon)), error: null }).then(res) }; return b }
    return { fa, apeluri }
  }
  it('toateKeyset citește toate rândurile chiar dacă serverul dă pagini mai mici decât cererea', async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => ({ id: i + 1 }))
    const p = pager(rows, 300)
    expect(await toateKeyset(p.fa, 't')).toHaveLength(1200)
    expect(p.apeluri.length).toBeGreaterThanOrEqual(5)
  })
  it('faraPlafon: o listă care atinge plafonul = eroare; inBucati: id-urile pe bucăți de 100, fără tăiere', async () => {
    expect(() => faraPlafon(Array(PLAFON_SERVER).fill({}), 'x')).toThrow(/listă tăiată/)
    const buc = []
    const r = await inBucati(Array.from({ length: 250 }, (_, i) => i), b => { buc.push(b.length); return Promise.resolve({ data: b.map(id => ({ id })), error: null }) }, 'x')
    expect(buc).toEqual([100, 100, 50]); expect(r).toHaveLength(250)
  })
  it('progres: tronsoanele în lucru peste cele afișate se numără (inLucruRest)', () => {
    const t = Array.from({ length: 8 }, (_, i) => ({ id: i, status: 'in_lucru' }))
    expect(progresT(t).inLucruRest).toBe(3)
  })
})

describe('dependențele: o citire eșuată nu dă „zero” / subset prezentat ca proaspăt', () => {
  const acum = new Date('2026-12-11T10:00:00Z')
  const proiect = { id: 25, site_id: 40, data_termen: '2026-12-31' }
  const baza = () => ({
    v_pontaj_personal_santier: { sudori: 1 }, meteo_cache: { alerte: [] },
    rapoarte_zilnice: st => st.filtre.some(f => f[0] === 'lte') ? { data: '2026-12-10', utilaje_snapshot: [{ active_id: 5, stare: 'functional' }] } : null,
    logistica_alimentari: [{ id: 1, active_id: 5, cantitate_litri: 10 }], logistica_active: [{ id: 5, stare: 'Functional' }],
    executie_tronsoane: [], izo_documente_intrare: [], v_logistica_alerte_globale: [], logistica_documente: [], logistica_tipuri_documente: [],
  })
  it('utilajele (logistica_active) picate: alimentările, utilajele și alertele = eroare, nu zero; slideuriPicate le numește', async () => {
    const d = await citesteTot(clientFals({ ...baza(), logistica_active: { error: { code: '500' } } }), proiect, acum)
    expect(d.alimentari.ok).toBe(false); expect(d.utilaje.ok).toBe(false); expect(d.alerte.ok).toBe(false)
    expect(slideuriPicate(d)).toEqual(expect.arrayContaining(['alimentări', 'utilaje', 'alerte']))
  })
  it('vremea picată: alertele = eroare (nu o listă fără avertizările meteo)', async () => {
    const d = await citesteTot(clientFals({ ...baza(), meteo_cache: { error: { code: '500' } } }), proiect, acum)
    expect(d.alerte).toEqual({ ok: false, eroare: 'incomplete: vremea necitite' })
  })
  it('totul citit: nicio problemă; proiect fără șantier: nu e „citire eșuată”', async () => {
    expect(slideuriPicate(await citesteTot(clientFals(baza()), proiect, acum))).toEqual([])
    expect(slideuriPicate(await citesteTot(clientFals({ executie_tronsoane: [], izo_documente_intrare: [] }), { id: 25, site_id: null }, acum))).toEqual([])
  })
  it('magazia: a 7-a recepție nu se afișează, dar se spune că există (maiMulte)', async () => {
    const rec = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, data_document: '2026-12-10' }))
    const d = await citesteTot(clientFals({ ...baza(), izo_documente_intrare: rec }), proiect, acum)
    expect(d.magazie.date).toHaveLength(6); expect(d.magazie.date.maiMulte).toBe(true)
  })
  it('400 de utilaje pe șantier: niciunul tăiat (citiri pe bucăți)', async () => {
    const snap = Array.from({ length: 400 }, (_, i) => ({ active_id: i + 1, stare: 'functional' }))
    const act = Array.from({ length: 400 }, (_, i) => ({ id: i + 1, stare: 'Functional' }))
    const c = clientFals({ ...baza(), rapoarte_zilnice: st => st.filtre.some(f => f[0] === 'lte') ? { data: '2026-12-10', utilaje_snapshot: snap } : null,
      logistica_alimentari: [], logistica_active: st => act.filter(a => st.filtre.find(f => f[0] === 'in')[2].includes(String(a.id))) })
    const d = await citesteTot(c, proiect, acum)
    expect(d.utilaje.date.total).toBe(400); expect(d.utilaje.date.functional).toBe(400)
  })
})
