import { describe, it, expect } from 'vitest'
import {
  adunaZile, oameniDinPersonal, alimentariPeUtilaj, stareUtilaje, combinaCuVechi, citesteTot, mesajOameniZero,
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
  it('fără rând = 0 oameni (rândul lipsă nu e eroare) și „nimeni pontat (încă)”', () => {
    expect(oameniDinPersonal(null)).toEqual({ total: 0, pe: [], faraRand: true })
    expect(mesajOameniZero(oameniDinPersonal(null))).toBe('Nimeni pontat azi (încă).')
  })
  it('rând cu zerouri (toți pontați absenți) ≠ lipsa rândului (proba inversă: textele diferă)', () => {
    const z = oameniDinPersonal({ sudori: 0, lacatusi: 0, operatori: 0, soferi: 0, necalificati: 0, tesa: 0, altii: 0 })
    expect(z).toEqual({ total: 0, pe: [], faraRand: false })
    expect(mesajOameniZero(z)).toBe('Nimeni prezent azi pe șantier (toți pontați absenți).')
    expect(mesajOameniZero(z)).not.toBe(mesajOameniZero(oameniDinPersonal(null)))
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

// Client fals comun (tvClientFals.testutil.js): răspunde pe tabel; înregistrează filtrele, ce s-a cerut și numărările (head).
import { clientFals } from './tvClientFals.testutil.js'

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
    // regula din 31.12: revizia depășită stă pe slide-ul „Alerte” (grupată), NU pe tot ecranul
    expect(alerteCareIntrerup(d.alerte.date.urgente)).toHaveLength(0)
    expect(d.alerte.date.grupuri.map(g => [g.titlu, g.nr])).toEqual([['Revizie depășită', 1]])
    expect(d.alerte.date).toMatchObject({ nrUrgente: 0, nrTotal: 1 })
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
    expect(d.alerte).toEqual({ ok: true, date: { urgente: [], grupuri: [], nrUrgente: 0, nrTotal: 0 } })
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
import { stareUtilaje as stareU, faraPlafon, toateKeyset, inBucati, slideuriPicate, PLAFON_SERVER } from './tvDate.js'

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

// ---- 31.12.2026: progres din sudurile reale, comenzi, cereri, alerte grupate ----
describe('citesteTot: dashboard pe lucrare', () => {
  const acum = new Date('2026-12-31T10:00:00Z')
  const proiect = { id: 25, site_id: 40, data_termen: '2027-06-30' }
  const tronsoane = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, cod: `T${i + 1}`, status: 'neinceput', lungime_planificata_km: 1, nr_suduri_plan: 0, nr_suduri_exec: 0, ordine: i }))
  const baza = () => ({
    v_pontaj_personal_santier: { sudori: 1 }, meteo_cache: { alerte: [] },
    rapoarte_zilnice: st => st.filtre.some(f => f[0] === 'lte') ? { data: '2026-12-30', utilaje_snapshot: [{ active_id: 5, stare: 'functional' }] } : null,
    logistica_alimentari: [], logistica_active: [{ id: 5, stare: 'Functional', nr_inmatriculare: 'TST-05' }],
    executie_tronsoane: tronsoane, izo_documente_intrare: [], v_logistica_alerte_globale: [], logistica_documente: [], logistica_tipuri_documente: [],
    comenzi_furnizor: [], comenzi: [], logistica_furnizori: [],
  })
  const fin = (st, k) => st.filtre.find(f => f[1] === k)

  it('4.500 de suduri: numărate pe server (head), niciun rând citit, linie + cuplare, declarată + aprobată, pe fiecare tronson', async () => {
    const peTronson = st => { const t = fin(st, 'tronson_id'); return t ? 375 : 4500 }
    const c = clientFals({ ...baza(), 'izo_suduri#count': peTronson })
    const d = await citesteTot(c, proiect, acum)
    const sud = c.apeluri.filter(a => a.tabel === 'izo_suduri')
    expect(sud.length).toBe(13)                                             // 1 total + 12 tronsoane
    expect(sud.every(a => a.optiuni?.head === true && a.optiuni?.count === 'exact')).toBe(true)
    for (const a of sud) {
      expect(fin(a, 'proiect_id')).toEqual(['eq', 'proiect_id', 25])
      expect(fin(a, 'tip_sudura')).toEqual(['in', 'tip_sudura', ['linie', 'cuplare']])
      expect(fin(a, 'stare')).toEqual(['in', 'stare', ['declarata', 'aprobata']])
    }
    expect(d.tronsoane.date.suduri).toMatchObject({ sursa: 'izo', inregistrate: 4500, faraTronson: 0 })
    expect(d.tronsoane.date.tronsoane.every(t => t.text === '375 suduri înregistrate')).toBe(true)   // nimic „neînceput”
    expect(d.tronsoane.date.km).toMatchObject({ pct: null, finalizareNecompletata: true })
  })
  it('fără suduri pe proiect: o singură numărare (nu câte una pe tronson); textul nu spune „0”', async () => {
    const c = clientFals({ ...baza(), 'izo_suduri#count': 0 })
    const d = await citesteTot(c, proiect, acum)
    expect(c.apeluri.filter(a => a.tabel === 'izo_suduri')).toHaveLength(1)
    expect(d.tronsoane.date.suduri.sursa).toBe('nimic')
  })
  it('o numărare eșuată (sau fără număr) = cardul de progres e eroare, nu „0 suduri”; celelalte carduri merg', async () => {
    const c = clientFals({ ...baza(), 'izo_suduri#count': st => fin(st, 'tronson_id')?.[2] === 7 ? { error: { code: '57014' } } : 100 })
    const d = await citesteTot(c, proiect, acum)
    expect(d.tronsoane).toEqual({ ok: false, eroare: 'cod 57014' })
    expect(d.oameni.ok).toBe(true); expect(d.comenzi.ok).toBe(true)
    const c2 = clientFals({ ...baza(), 'izo_suduri#count': null })
    expect((await citesteTot(c2, proiect, acum)).tronsoane.ok).toBe(false)
  })
  it('comenzi + cereri: doar stările pe listă albă, fără coloane de bani / note; furnizorii doar id + nume', async () => {
    const c = clientFals({ ...baza(),
      comenzi_furnizor: [{ id: 3, numar_comanda: 'CF-3', furnizor_id: 7, status: 'in_tranzit', data_emitere: '2026-12-20', data_livrare_estimata: '2026-12-28' }],
      'comenzi_furnizor#count': 2, logistica_furnizori: [{ id: 7, nume: 'Furnizor Test' }],
      comenzi: [{ id: 9, numar_comanda: 'CI-9', status: 'in_lucru', created_at: '2026-12-01T08:00:00Z' }], 'comenzi#count': 4 })
    const d = await citesteTot(c, proiect, acum)
    expect(d.comenzi.date.lista[0]).toMatchObject({ numar: 'CF-3', furnizor: 'Furnizor Test', stadiu: 'pe drum', intarziata: true, zileIntarziere: 3 })
    expect(d.comenzi.date.sumar.receptionate30).toBe(2)
    expect(d.cereri.date).toMatchObject({ finalizate30: 4 }); expect(d.cereri.date.deschise[0].stadiu).toBe('în lucru la achiziții')
    const cols = c.apeluri.filter(a => ['comenzi_furnizor', 'comenzi', 'logistica_furnizori'].includes(a.tabel)).map(a => a.coloane).join(',')
    expect(cols).not.toMatch(/pret|valoare|suma|moneda|valuta|nota|note|contact|telefon|email/)
    expect(c.apeluri.find(a => a.tabel === 'logistica_furnizori').coloane).toBe('id,nume')
    const cf = c.apeluri.filter(a => a.tabel === 'comenzi_furnizor')
    const cfLista = cf.filter(a => !a.optiuni?.head), cfNr = cf.filter(a => a.optiuni?.head)
    expect(cfLista.length).toBeGreaterThan(0); expect(cfNr).toHaveLength(1)
    for (const a of cfLista) expect(fin(a, 'status')).toEqual(['in', 'status', ['in_aprobare', 'emisa', 'in_tranzit', 'ajunsa']])
    expect(fin(cfNr[0], 'status')).toEqual(['in', 'status', ['receptionata', 'in_stoc']])
    expect(fin(cfNr[0], 'data_emitere')).toEqual(['gte', 'data_emitere', '2026-12-01T00:00:00+02:00'])   // 30 de zile, ziua României
    const cer = c.apeluri.filter(a => a.tabel === 'comenzi')
    for (const a of cer) expect(fin(a, 'tip')).toEqual(['eq', 'tip', 'executie'])
    expect(fin(cer.find(a => a.optiuni?.head), 'status')).toEqual(['eq', 'status', 'finalizata'])
    expect(c.apeluri.map(a => a.tabel)).not.toContain('necesar_linii')
  })
  it('eroare doar la comenzi: doar cardul comenzilor e eroare', async () => {
    const d = await citesteTot(clientFals({ ...baza(), comenzi_furnizor: { error: { code: '42501' } } }), proiect, acum)
    expect(d.comenzi).toEqual({ ok: false, eroare: 'cod 42501' })
    expect(slideuriPicate(d)).toEqual(['comenzile'])
    expect(d.cereri.ok && d.tronsoane.ok && d.alerte.ok).toBe(true)
  })
  it('utilajele: vechimea raportului din care vine lista', async () => {
    const d = await citesteTot(clientFals({ ...baza(), rapoarte_zilnice: st => st.filtre.some(f => f[0] === 'lte') ? { data: '2026-12-24', utilaje_snapshot: [] } : null }), proiect, acum)
    expect(d.utilaje.date).toMatchObject({ dinData: '2026-12-24', vechimeZile: 7 })
  })
  it('ITP expirat la un utilaj trecut nefuncțional în raport și nealimentat azi: nu e urgent; alimentat azi: e urgent', async () => {
    const r = (alim) => clientFals({ ...baza(),
      rapoarte_zilnice: st => st.filtre.some(f => f[0] === 'lte') ? { data: '2026-12-30', utilaje_snapshot: [{ active_id: 5, stare: 'nefunctional' }] } : null,
      logistica_alimentari: alim ? [{ id: 1, active_id: 5, cantitate_litri: 10 }] : [],
      logistica_documente: [{ id: 1, active_id: 5, entitate_tip: 'activ', tip_id: 1, data_expirare: '2026-12-01' }], logistica_tipuri_documente: [{ id: 1, nume: 'ITP' }] })
    expect((await citesteTot(r(false), proiect, acum)).alerte.date.nrUrgente).toBe(0)
    expect((await citesteTot(r(true), proiect, acum)).alerte.date.urgente.map(u => u.titlu)).toEqual(['ITP expirat la 1 utilaj'])
  })
})

describe('citirile independente pornesc împreună (31.12.2026)', () => {
  it('blochez toate răspunsurile: cele 10 citiri independente sunt deja pornite, nu așteaptă una după alta', async () => {
    let elibereaza; const poarta = new Promise(r => { elibereaza = r })
    const c = clientFals({}, { intarziere: () => poarta })
    const p = citesteTot(c, { id: 7, site_id: 3 }, new Date('2026-12-11T08:00:00Z'))
    await new Promise(r => setTimeout(r, 0))
    const t = c.apeluri.map(a => a.tabel)
    // + urgențele de șantier (20270401a), doar pe televizor
    expect(t).toHaveLength(10)
    expect(new Set(t)).toEqual(new Set(['v_pontaj_personal_santier', 'meteo_cache', 'rapoarte_zilnice', 'logistica_alimentari',
      'executie_tronsoane', 'comenzi_furnizor', 'comenzi', 'izo_documente_intrare', 'executie_tichete']))
    elibereaza(); const d = await p
    expect(d.oameni.ok && d.comenzi.ok && d.alerte.ok).toBe(true)
  })
})
