// Ajutorul comun de citire completă (audit 26.12.2026 D1/D3/D5/D6/D8/D14): până la pagina goală, eroarea se aruncă, niciodată listă parțială tăcută.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { citesteToate, citesteToateCheie, filtruDupaCheie, citesteCalendar, sarbatoriLegale, ordinePontaj, ordineCantitati, mesajCitireIncompleta, mesajListaIncompleta, generatieNoua,
  citesteToateStabil, aceleasiRanduri, MSG_DATE_SCHIMBATE, citesteSetari, tarifDinSetare } from './citireCompleta.js'
import { fileURLToPath } from 'node:url'
const sursa = rel => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')

// review Jakarinos #1530 r63 P1 — (2) pontajul paginat se citește de DOUĂ ori înaintea salvării / exportului; (1) tariful și IBAN-ul vin doar din setări
describe('citesteToateStabil (review r63 P1: bifă mutată între pagini)', () => {
  // 1.200 de înregistrări (2 pagini): o diurnă debifată pe o zi deja citită (id 10) și bifată pe o zi necitită (id 1100), ÎNTRE pagini —
  // angajatul are 10 diurne și înainte, și după, dar prima citire vede 11 (sau 9)
  const pontaj = () => Array.from({ length: 1200 }, (_, i) => ({ id: i + 1, employee_id: 1, date: `2026-11-${String(1 + (i % 28)).padStart(2, '0')}`, diurna: i < 10 }))
  function clientPontaj(randuri, { laCererea = null } = {}) {
    let cereri = 0
    const fabrica = () => {
      const q = { _gt: null, _limit: null }
      q.order = () => q; q.limit = n => { q._limit = n; return q }; q.gt = (_c, v) => { q._gt = v; return q }
      q.then = (ok, ko) => {
        cereri++
        if (laCererea) laCererea(cereri, randuri)
        let r = randuri; if (q._gt != null) r = r.filter(x => x.id > q._gt)
        return Promise.resolve({ data: r.slice(0, Math.min(1000, q._limit ?? Infinity)).map(x => ({ ...x })), error: null }).then(ok, ko)
      }
      return q
    }
    return { fabrica, cereri: () => cereri }
  }
  it('fără modificări: aceleași rânduri ca citesteToate (citite de două ori: 3 + 3 cereri)', async () => {
    const c = clientPontaj(pontaj())
    const r = await citesteToateStabil(c.fabrica)
    expect(r.length).toBe(1200)
    expect(r.filter(x => x.diurna).length).toBe(10)
    expect(c.cereri()).toBe(6)
  })
  it('diurnă mutată ÎNTRE paginile primei citiri: prima citire vede 11 diurne (nicio stare reală) → se ARUNCĂ „datele s-au schimbat”, nimic întors', async () => {
    const date = pontaj()
    const c = clientPontaj(date, { laCererea: (n, rows) => { if (n === 2) { rows[9].diurna = false; rows[1099].diurna = true } } })
    // dovada că prima citire singură ar fi dat 11: pagina 1 (id 1–1000) cu 10 bife, apoi mutarea, pagina 2 cu id 1100 bifat
    await expect(citesteToateStabil(c.fabrica)).rejects.toThrow(MSG_DATE_SCHIMBATE)
    // citirea simplă (codul vechi) ar fi întors lista inconsistentă: 11 diurne din 10 reale
    const c2 = clientPontaj(pontaj(), { laCererea: (n, rows) => { if (n === 2) { rows[9].diurna = false; rows[1099].diurna = true } } })
    expect((await citesteToate(c2.fabrica)).filter(x => x.diurna).length).toBe(11)
  })
  it('modificare DUPĂ prima citire completă (între cele două citiri): tot eroare — a doua citire nu mai e identică', async () => {
    const c = clientPontaj(pontaj(), { laCererea: (n, rows) => { if (n === 4) rows[0].norma = 'CO' } })
    await expect(citesteToateStabil(c.fabrica)).rejects.toThrow(MSG_DATE_SCHIMBATE)
  })
  it('aceleasiRanduri: ordinea cheilor nu contează, valorile da; lungimi diferite = diferit', () => {
    expect(aceleasiRanduri([{ a: 1, b: { x: [1, 2] } }], [{ b: { x: [1, 2] }, a: 1 }])).toBe(true)
    expect(aceleasiRanduri([{ a: 1 }], [{ a: '1' }])).toBe(false)
    expect(aceleasiRanduri([{ a: 1 }], [{ a: 1 }, { a: 2 }])).toBe(false)
    expect(aceleasiRanduri([{ a: null }], [{ a: undefined }])).toBe(true)
  })
  it('mesajul pentru om conține „datele s-au schimbat” și „reia” și spune că nimic nu s-a salvat', () => {
    const m = mesajCitireIncompleta('Pontajul lunii', new Error(MSG_DATE_SCHIMBATE))
    expect(m).toMatch(/datele s-au schimbat/); expect(m).toMatch(/reia/); expect(m).toMatch(/Nimic nu a fost calculat sau salvat/)
  })
})

describe('citesteSetari / tarifDinSetare (review r63 P1: fără tarif sau IBAN implicit tăcut)', () => {
  const client = (randuri, error = null) => ({ from: () => ({ select: () => ({ in: async () => ({ data: error ? null : randuri, error }) }) }) })
  it('citire picată → eroare (codul vechi: tarif 50 și IBAN-ul din sursă, cu mesaj de succes)', async () => {
    await expect(citesteSetari(client(null, { message: 'timeout' }), ['diurna_amount', 'iban_firma'])).rejects.toMatchObject({ message: 'timeout' })
  })
  it('cheie lipsă sau goală → eroare care o numește; toate prezente → valorile', async () => {
    await expect(citesteSetari(client([{ key: 'diurna_amount', value: '40' }]), ['diurna_amount', 'iban_firma'])).rejects.toThrow(/„iban_firma” lipsește/)
    await expect(citesteSetari(client([{ key: 'diurna_amount', value: '40' }, { key: 'iban_firma', value: '  ' }]), ['diurna_amount', 'iban_firma'])).rejects.toThrow(/„iban_firma” lipsește/)
    expect(await citesteSetari(client([{ key: 'diurna_amount', value: '40' }, { key: 'iban_firma', value: 'RO00TEST' }]), ['diurna_amount', 'iban_firma'])).toEqual({ diurna_amount: '40', iban_firma: 'RO00TEST' })
  })
  it('tariful: număr strict pozitiv, altfel eroare', () => {
    expect(tarifDinSetare('40')).toBe(40)
    expect(() => tarifDinSetare('0')).toThrow(/nu e un tarif valid/)
    expect(() => tarifDinSetare('abc')).toThrow(/nu e un tarif valid/)
    expect(() => tarifDinSetare('')).toThrow(/nu e un tarif valid/)
  })
  it('App.jsx: plata, exportul diurnelor și exportul BT citesc tariful din setări ACUM și pontajul STABIL; exportul BT nu mai are tarif / IBAN implicit', () => {
    const app = sursa('../App.jsx')
    expect(app).not.toMatch(/getSetting\('diurna_amount',50\)/)
    expect(app).not.toMatch(/getSetting\('iban_firma'/)
    expect(app).not.toMatch(/RO25BTRLRONCRT0T18017E01'\)/)   // IBAN-ul din sursă rămâne doar ca placeholder în ecranul de Setări
    expect((app.match(/citesteSetari\(supabase,\['diurna_amount'(,'iban_firma')?\]\)/g) || []).length).toBe(3)   // savePayment, exportDiurne, exportBancaDiurne
    expect(app).toMatch(/citesteSetari\(supabase,\['diurna_amount','iban_firma'\]\)/)
    // pontajul: niciun cititor simplu pe pontaj_records în fluxurile cu bani (plată / export diurne / BT / supliment)
    expect((app.match(/citesteToateStabil\(\(\) => supabase\.from\('pontaj_records'\)/g) || []).length).toBe(4)
    expect(app).not.toMatch(/citesteToate\(\(\) => supabase\.from\('pontaj_records'\)\.select\('id,employee_id,date,diurna,norma'\)/)
    // Jakarinos r8 P1 (L18): lista angajaților picată oprește plata / exportul diurnelor / exportul suplimentului (exportul BT arunca deja prin withEmployeePersonal)
    expect((app.match(/const \{data:emps,error:eEmp\}=await eq\r?\n\s*if\(eEmp\)\{ showToast\(mesajCitireIncompleta\('Lista angajaților', eEmp\),'error'\); return \}/g) || []).length).toBe(3)
  })
})

// client fals: un tabel cu `n` rânduri (id 1..n), servit cu plafonul `plafon` pe cerere (ca max-rows din PostgREST), indiferent de limit
function clientFals(randuri, { plafon = 1000, eroareLaPagina = null } = {}) {
  const apeluri = []
  const fabrica = () => {
    const q = { _gt: null, _limit: null, _range: null }
    q.order = () => q
    q.limit = n => { q._limit = n; return q }
    q.gt = (_c, v) => { q._gt = v; return q }
    q.range = (a, b) => { q._range = [a, b]; return q }
    q.then = (ok, ko) => {
      apeluri.push({ gt: q._gt, limit: q._limit, range: q._range })
      if (eroareLaPagina != null && apeluri.length === eroareLaPagina) return Promise.resolve({ data: null, error: { message: 'timeout pagina ' + eroareLaPagina } }).then(ok, ko)
      let r = randuri
      if (q._gt != null) r = r.filter(x => x.id > q._gt)
      if (q._range) r = r.slice(q._range[0], q._range[1] + 1)
      r = r.slice(0, Math.min(plafon, q._limit ?? Infinity, q._range ? q._range[1] - q._range[0] + 1 : Infinity))
      return Promise.resolve({ data: r, error: null }).then(ok, ko)
    }
    return q
  }
  return { fabrica, apeluri }
}
const tabel = n => Array.from({ length: n }, (_, i) => ({ id: i + 1 }))

describe('citesteToate (keyset pe id)', () => {
  it('3523 rânduri cu plafon de 1000 pe cerere: vin TOATE (codul vechi cu .limit(50000) primea 1000)', async () => {
    const { fabrica, apeluri } = clientFals(tabel(3523))
    const r = await citesteToate(fabrica)
    expect(r.length).toBe(3523)
    expect(r[3522].id).toBe(3523)
    expect(apeluri.length).toBe(5)   // 1000 + 1000 + 1000 + 523, apoi pagina goală care oprește (nu „mai puțin de 1000”)
    expect(apeluri.map(a => a.gt)).toEqual([null, 1000, 2000, 3000, 3523])
  })
  it('se oprește la pagina GOALĂ, nu la „mai puțin de 1000” (un plafon mai mic decât pasul nu taie)', async () => {
    const { fabrica, apeluri } = clientFals(tabel(2500), { plafon: 700 })
    expect((await citesteToate(fabrica)).length).toBe(2500)
    expect(apeluri.length).toBe(5)   // 700, 700, 700, 400, apoi pagina goală
  })
  it('o pagină picată ARUNCĂ (codul vechi: `if(!p||p.length===0)break` lua eroarea drept sfârșit de date și continua cu lista parțială)', async () => {
    const { fabrica } = clientFals(tabel(2500), { eroareLaPagina: 2 })
    await expect(citesteToate(fabrica)).rejects.toMatchObject({ message: 'timeout pagina 2' })
  })
})

// client fals pe o VEDERE fără id, cu cheia compusă (sursa_record, record_id) — ca v_audit_split_detail; `.or(filtru)` e interpretat pe sintaxa
// PostgREST pe care o produce filtruDupaCheie (termeni `col.eq.v` / `col.gt.v`, grupuri `and(...)`, texte între ghilimele). `intreCereri(n, randuri)`
// rulează ÎNAINTE de a servi cererea n ≥ 2: simulează pe cineva care scrie în tabel în timpul citirii.
function clientCheie(randuri, { plafon = 1000, intreCereri = null } = {}) {
  const apeluri = []
  const val = s => s.startsWith('"') ? JSON.parse(s) : Number(s)
  const termen = t => { const m = /^(\w+)\.(eq|gt|gte)\.(.+)$/.exec(t); if (!m) throw new Error('termen necunoscut: ' + t); return r => m[2] === 'eq' ? r[m[1]] === val(m[3]) : m[2] === 'gte' ? r[m[1]] >= val(m[3]) : r[m[1]] > val(m[3]) }
  const grupuri = s => { const out = []; let ad = 0, cur = ''; for (const ch of s) { if (ch === '(') ad++; if (ch === ')') ad--; if (ch === ',' && !ad) { out.push(cur); cur = '' } else cur += ch } out.push(cur); return out }
  const or = s => { const alt = grupuri(s).map(g => { const m = /^and\((.*)\)$/.exec(g); const t = (m ? grupuri(m[1]) : [g]).map(termen); return r => t.every(f => f(r)) }); return r => alt.some(f => f(r)) }
  const fabrica = () => {
    const q = { _or: null, _orText: null, _ord: [], _limit: null }
    q.or = s => { q._or = or(s); q._orText = s; return q }
    q.order = (c, o) => { q._ord.push([c, o?.ascending !== false]); return q }
    q.limit = n => { q._limit = n; return q }
    q.then = (ok, ko) => {
      apeluri.push({ or: q._orText, limit: q._limit })
      if (intreCereri && apeluri.length > 1) intreCereri(apeluri.length, randuri)
      let r = randuri.filter(x => !q._or || q._or(x))
      r = [...r].sort((a, b) => { for (const [c, asc] of q._ord) { const d = a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0; if (d) return asc ? d : -d } return 0 })
      r = r.slice(0, Math.min(plafon, q._limit ?? Infinity))
      return Promise.resolve({ data: r.map(x => ({ ...x })), error: null }).then(ok, ko)
    }
    return q
  }
  return { fabrica, apeluri }
}
const CHEI = ['sursa_record', 'record_id']
const cheia = r => `${r.sursa_record}|${r.record_id}`
// 1.500 alimentări + 184 cesiuni = 1.684 de rânduri (ca exportul ANAF al unui an), în ordine „fizică” amestecată
const vedereAudit = () => [
  ...Array.from({ length: 1500 }, (_, i) => ({ sursa_record: 'alimentare', record_id: i + 1, data_op: `2026-${String(1 + (i % 12)).padStart(2, '0')}-10` })),
  ...Array.from({ length: 184 }, (_, i) => ({ sursa_record: 'cesiune', record_id: i + 1, data_op: '2026-06-01' })),
].sort((a, b) => (a.record_id % 7) - (b.record_id % 7))

describe('citesteToateCheie (keyset pe cheie compusă, pentru vederi fără id) — review Astra 6.3 P1', () => {
  it('filtrul „tupla > ultim” în sintaxa PostgREST: textele între ghilimele, numerele ca atare', () => {
    expect(filtruDupaCheie(CHEI, ['alimentare', 17])).toBe('sursa_record.gt."alimentare",and(sursa_record.eq."alimentare",record_id.gt.17)')
    expect(filtruDupaCheie(['a', 'b', 'c'], [1, 2, 3])).toBe('a.gt.1,and(a.eq.1,b.gt.2),and(a.eq.1,b.eq.2,c.gt.3)')
    expect(filtruDupaCheie(['s'], ['cu "ghilimele", virgulă (și) paranteze'])).toBe('s.gt."cu \\"ghilimele\\", virgulă (și) paranteze"')
    // inclusiv (review r4 P1): doar ULTIMA comparație devine >=, ca rândul-cursor să revină
    expect(filtruDupaCheie(CHEI, ['alimentare', 17], true)).toBe('sursa_record.gt."alimentare",and(sursa_record.eq."alimentare",record_id.gte.17)')
    expect(filtruDupaCheie(['a', 'b', 'c'], [1, 2, 3], true)).toBe('a.gt.1,and(a.eq.1,b.gt.2),and(a.eq.1,b.eq.2,c.gte.3)')
  })
  it('1.684 rânduri cu plafon de 1000: vin TOATE, o singură dată, în 3 cereri (ultima doar cu rândul-cursor)', async () => {
    const randuri = vedereAudit()
    const { fabrica, apeluri } = clientCheie(randuri)
    const r = await citesteToateCheie(fabrica, CHEI)
    expect(r.length).toBe(1684)
    expect(new Set(r.map(cheia)).size).toBe(1684)
    expect(new Set(r.map(cheia))).toEqual(new Set(randuri.map(cheia)))
    expect(apeluri.length).toBe(3)
    expect(apeluri[0].or).toBeNull()
    expect(apeluri[1].or).toBe('sursa_record.gt."alimentare",and(sursa_record.eq."alimentare",record_id.gte.1000)')   // cursorul revine și e sărit o dată
  })
  it('review Jakarinos r4 P1: DUBLURA chiar pe limita paginii (rândul 1000 și geamănul lui) = eroare — filtrul strict „> ultim” o excludea tăcut și exportul ieșea cu un rând lipsă', async () => {
    const randuri = vedereAudit()
    randuri.push({ sursa_record: 'alimentare', record_id: 1000, data_op: '2026-12-27' })   // a doua apariție a cheii care închide pagina 1
    await expect(citesteToateCheie(clientCheie(randuri).fabrica, CHEI)).rejects.toThrow(/rând dublu pe cheia \(alimentare, 1000\)/)
    // același dublu oriunde în pagină: tot eroare (nu depinde de poziție)
    const r2 = vedereAudit(); r2.push({ sursa_record: 'alimentare', record_id: 999, data_op: '2026-12-27' })
    await expect(citesteToateCheie(clientCheie(r2).fabrica, CHEI)).rejects.toThrow(/rând dublu/)
  })
  it('rândul-cursor ȘTERS între două pagini: nimic sărit, nimic dublat, fără eroare (pagina începe cu următoarea cheie)', async () => {
    const randuri = vedereAudit()
    const { fabrica } = clientCheie(randuri, { intreCereri: (n, rows) => { if (n === 2) rows.splice(rows.findIndex(x => x.sursa_record === 'alimentare' && x.record_id === 1000), 1) } })
    const r = await citesteToateCheie(fabrica, CHEI)
    expect(r.length).toBe(1684)                                   // rândul 1000 a fost citit pe pagina 1, înainte de ștergere
    expect(new Set(r.map(cheia)).size).toBe(1684)
    await expect(citesteToateCheie(clientCheie([]).fabrica, CHEI, 1)).rejects.toThrow(/cel puțin 2/)   // pas 1 = doar cursorul pe fiecare pagină
  })
  it('o alimentare INSERATĂ între două pagini (înaintea celor deja citite) nu dublează și nu sare niciun rând (paginarea pe poziție dădea 1.201 din 1.200 distincte)', async () => {
    const randuri = vedereAudit()
    const initiale = new Set(randuri.map(cheia))
    const { fabrica } = clientCheie(randuri, { intreCereri: (n, rows) => { if (n === 2) rows.unshift({ sursa_record: 'alimentare', record_id: 0, data_op: '2026-12-27' }) } })
    const r = await citesteToateCheie(fabrica, CHEI)
    const chei = r.map(cheia)
    expect(new Set(chei).size).toBe(chei.length)                 // niciun dublu
    for (const k of initiale) expect(chei).toContain(k)          // niciun rând de la început sărit
    expect(r.length).toBe(1684)                                   // rândul nou, cu cheia înaintea cursorului, rămâne pentru următoarea citire
  })
  it('o cheie văzută de două ori (sursa nu e unică pe cheie) sau o cheie NULL = eroare, nu listă cu dubluri', async () => {
    const dublu = [{ sursa_record: 'alimentare', record_id: 1 }, { sursa_record: 'alimentare', record_id: 1 }]
    await expect(citesteToateCheie(clientCheie(dublu).fabrica, CHEI)).rejects.toThrow(/rând dublu/)
    const nul = [{ sursa_record: 'alimentare', record_id: null }]
    await expect(citesteToateCheie(clientCheie(nul).fabrica, CHEI)).rejects.toThrow(/cheie lipsă/)
    await expect(citesteToateCheie(clientCheie(vedereAudit()).fabrica, CHEI, 100, 500)).rejects.toThrow(/trunchiat/)
  })
  it('exportul ANAF citește pe cheie (nu pe poziție) și ordonează foaia în client', () => {
    const log = readFileSync(new URL('../Logistica.jsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n')
    expect(log).not.toMatch(/citesteToateRange/)
    expect((log.match(/citesteToateCheie\(\(\) => \{?\s*(let q = )?supabase\.from\('v_audit_split_detail'\)/g) || []).length).toBe(2)
    expect(log).toMatch(/\}, CHEIE_AUDIT_SPLIT\)\)\.sort\(ordineDetaliuAudit\)/)
    expect(log).toMatch(/const CHEIE_AUDIT_SPLIT = \['sursa_record', 'record_id'\]/)
  })
})

describe('citesteCalendar — calendarul necitit e eroare, nu „fără sărbători” (review Astra 6.3 P1)', () => {
  const client = raspuns => ({ from: t => ({ select: () => ({ gte: () => ({ lte: () => Promise.resolve(t === 'calendar_days' ? raspuns : { data: null, error: { message: 'tabel greșit' } }) }) }) }) })
  it('eroarea se aruncă (codul vechi: `(calDat||[])` → legalSet gol → plata cu 23 diurne × 50 lei ieșea 1.150 în loc de 1.100, cu mesaj de succes)', async () => {
    await expect(citesteCalendar(client({ data: null, error: { message: 'timeout' } }), '2026-12-01', '2026-12-31')).rejects.toMatchObject({ message: 'timeout' })
    await expect(citesteCalendar(client({ data: null, error: null }), '2026-12-01', '2026-12-31')).rejects.toThrow(/neașteptat/)
  })
  it('rândurile vin ca atare; sarbatoriLegale ia doar type = legal', async () => {
    const randuri = [{ date: '2026-12-01', type: 'legal' }, { date: '2026-12-24', type: 'holiday' }, { date: '2026-12-25', type: 'legal' }]
    expect(await citesteCalendar(client({ data: randuri, error: null }), '2026-12-01', '2026-12-31')).toEqual(randuri)
    expect(sarbatoriLegale(randuri)).toEqual(new Set(['2026-12-01', '2026-12-25']))
  })
  it('fluxurile cu bani din Pontaj (plata diurnelor, ordinul, exportul diurnelor, BT, Brut) și Pontajul Net citesc calendarul așa: eroare = oprire cu mesaj', () => {
    const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n')
    expect((app.match(/showToast\(mesajCitireIncompleta\('Calendarul sărbătorilor', e\),\s*'error'\)/g) || []).length).toBe(5)
    expect(app).toMatch(/try \{ legalSetSave=sarbatoriLegale\(await citesteCalendar\(supabase,monthStart,monthEnd\)\) \}\n\s*catch\(e\)\{ showToast\(mesajCitireIncompleta\('Calendarul sărbătorilor', e\),'error'\); return \}/)
    expect(app).toMatch(/const legalSet = sarbatoriLegale\(await citesteCalendar\(supabase, `\$\{y\}/)   // Pontaj Net: aruncă în try-ul funcției
    // nicio citire veche a calendarului cu eroarea ignorată în fluxurile de plată / export
    expect(app).not.toMatch(/const \{data:calDat\}=await supabase\.from\('calendar_days'\)/)
    expect(app).not.toMatch(/const \{data:calData2?\}=await supabase\.from\('calendar_days'\)\.select\('date,type'\)/)
  })
})

describe('ordini în client (în locul .order() din cererile vechi)', () => {
  it('pontaj: angajat, zi, id', () => {
    const r = [{ id: 3, employee_id: 2, date: '2026-12-02' }, { id: 1, employee_id: 2, date: '2026-12-01' }, { id: 2, employee_id: 1, date: '2026-12-05' }]
    expect([...r].sort(ordinePontaj).map(x => x.id)).toEqual([2, 1, 3])
  })
  it('cantități: ordine crescător, NULL la sfârșit, apoi id', () => {
    const r = [{ id: 1, ordine: null }, { id: 2, ordine: 5 }, { id: 3, ordine: 2 }, { id: 4, ordine: 5 }]
    expect([...r].sort(ordineCantitati).map(x => x.id)).toEqual([3, 2, 4, 1])
  })
  it('mesajul spune ce a picat și că nu s-a salvat nimic', () => {
    expect(mesajCitireIncompleta('Pontajul lunii', { message: 'timeout' })).toBe('Pontajul lunii nu s-a putut citi complet (timeout). Nimic nu a fost calculat sau salvat — reîncearcă.')
  })
  it('mesajul pentru LISTE nu promite „nimic salvat”; după o scriere reușită spune ce s-a scris (review Astra 6.3 P1: la Cantități omul repeta adăugarea)', () => {
    expect(mesajListaIncompleta('Lista de cantități', { message: 'timeout' })).toBe('Lista de cantități nu s-a putut citi complet (timeout): ce vezi poate fi vechi sau incomplet — apasă Reîncarcă.')
    expect(mesajListaIncompleta('Lista de cantități', { message: 'timeout' }, 'Rândul a fost adăugat')).toBe('Rândul a fost adăugat. Lista de cantități nu s-a putut reciti complet (timeout): ce vezi poate fi vechi sau incomplet — apasă Reîncarcă.')
    expect(mesajListaIncompleta('X', { message: 'y' }, 'Z')).not.toMatch(/salvat/)
  })
})

describe('D6 — buclele manuale din Pontaj au dispărut', () => {
  const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n')
  it('nicio buclă `if(!p||p.length===0)break` / `page.length < 1000` pe pontaj_records (o pagină picată = nimic salvat, cu mesaj)', () => {
    expect(app).not.toMatch(/if\s*\(\s*!p\s*\|\|\s*p\.length\s*===\s*0\s*\)\s*break/)
    expect(app).not.toMatch(/if \(!page \|\| page\.length === 0\) break/)
    expect((app.match(/catch\s*\(e\)\s*\{\s*(if\(!actuala\(\)\) return; )?showToast\(mesajCitireIncompleta\('Pontajul/g) || []).length).toBe(6)   // plată, ordine, raport lunar (cu generație), export diurne, BT, suplimente
  })
})

describe('generația încărcării (L24; review #1530 r2 P1/P2): răspunsul vechi nu se aplică peste cel nou', () => {
  // simulează ecranul: `aplica` e ce ar face loadReport după await (setData / eroare / setLoad(false))
  const ecran = () => {
    const ref = { current: 0 }, stare = { date: 'nimic', incarca: false, erori: [] }
    const incarca = async (luna, promisiune) => {
      stare.incarca = true; stare.date = []
      const actuala = generatieNoua(ref)
      try { const d = await promisiune; if (!actuala()) return; stare.date = d; stare.incarca = false }
      catch (e) { if (!actuala()) return; stare.erori.push(`${luna}: ${e.message}`); stare.incarca = false }
    }
    return { stare, incarca }
  }
  const amanat = () => { let ok, nu; const p = new Promise((a, b) => { ok = a; nu = b }); return { p, ok, nu } }
  it('A pornește, B pornește, B pică, A termină → raportul rămâne GOL cu eroarea lui B (codul din r1 lăsa datele lui A exportabile sub filtrele lui B)', async () => {
    const { stare, incarca } = ecran()
    const a = amanat(), b = amanat()
    const pa = incarca('A', a.p), pb = incarca('B', b.p)
    b.nu(new Error('timeout')); await pb
    expect(stare).toMatchObject({ date: [], incarca: false, erori: ['B: timeout'] })
    a.ok(['rânduri A']); await pa
    expect(stare).toMatchObject({ date: [], incarca: false, erori: ['B: timeout'] })   // A nu mai scrie nimic
  })
  it('A pornește, B pornește, A pică, B termină → datele lui B, fără eroarea lui A și fără „se încarcă” blocat', async () => {
    const { stare, incarca } = ecran()
    const a = amanat(), b = amanat()
    const pa = incarca('A', a.p), pb = incarca('B', b.p)
    a.nu(new Error('x')); await pa
    expect(stare).toMatchObject({ date: [], incarca: true, erori: [] })   // A e veche: nu raportează, nu oprește „se încarcă” al lui B
    b.ok(['rânduri B']); await pb
    expect(stare).toMatchObject({ date: ['rânduri B'], incarca: false, erori: [] })
  })
  it('ecranele folosesc garda după FIECARE await: Raport Lunar (App.jsx) și Cantități (licitația curentă + generația)', () => {
    const app = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n')
    expect(app).toMatch(/const actuala=generatieNoua\(genRaport\)/)
    expect((app.match(/if\(!actuala\(\)\) return/g) || []).length).toBe(4)   // eroarea pontajului, pontajul citit, angajații, înainte de setData
    const cant = readFileSync(new URL('../OfertareCantitati.jsx', import.meta.url), 'utf8').replace(/\r\n?/g, '\n')
    expect(cant).toMatch(/const licCurenta = useRef\(licId\)\n\s*useLayoutEffect\(\(\) => \{ licCurenta\.current = licId \}, \[licId\]\)[^\n]*\n\s*useEffect\(\(\) => \(\) => \{ genLoad\.current\+\+ \}, \[\]\)[^\n]*\n(\s*\/\/[^\n]*\n)*\s*const load = async \(dupa = null\) => \{\n\s*const id = licId\n\s*if \(!id \|\| id !== licCurenta\.current\) return\n\s*const gen = generatieNoua\(genLoad\)\n\s*const actuala = \(\) => gen\(\) && id === licCurenta\.current/)
    expect((cant.match(/if \(!actuala\(\)\) return/g) || []).length).toBe(2)   // rezultat + eroare
    expect(cant).toMatch(/useEffect\(\(\) => \{ setCant\(null\); setNrClar\(null\); setEroareLista\(null\); load\(\) \}, \[licId\]\)/)
  })
})
