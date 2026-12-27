// Bug hunt 09.12.2026 #13: finalizarea lotului doar cu cantitatea SALVATĂ.
import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { verificaFinalizare, esecSigur, clasificaFinalizare, migrareLipsa, vedereLipsa, registruIntentie, cheieNoua, finalizeazaCuIntentie, rotunjesteLei, costTotalLot } from './productieLot.js'

// r6 (auditul de noapte 26.12.2026, P1-1): un singur număr rotunjit la bani, PE CIFRELE ZECIMALE, pentru listă / confirmare / RPC
describe('rotunjesteLei / costTotalLot (r6, P1-1)', () => {
  const fmt = n => Number(n).toLocaleString('ro-RO', { maximumFractionDigits: 2 })   // afișarea din MagazieProductie.jsx
  it('cazul din audit: 1,3 × 10,45 = 13.584999999999999 → afișat „13,58” și trimis 13.58 (Math.round pe float trimitea 13.59)', () => {
    const v = 1.3 * 10.45
    assert.equal(v, 13.584999999999999)
    assert.equal(rotunjesteLei(v), 13.58)
    assert.equal(fmt(v), '13,58'); assert.equal(fmt(rotunjesteLei(v)), '13,58')
    assert.equal(Math.round(v * 100) / 100, 13.59, 'vechea rotunjire pe float dădea 13,59 ≠ afișat')
    assert.equal(costTotalLot([{ valoare_lei: v }]), 13.58)
    assert.equal(costTotalLot([{ valoare_lei: 10.005 }, { valoare_lei: 3.58 }, { valoare_lei: null }, {}]), rotunjesteLei(10.005 + 3.58))
  })
  it('rotunjește pe zecimale ca afișarea (jumătatea pe modul în sus): 1.005 → 1.01, 2.675 → 2.68, 0.285 → 0.29, 99.995 → 100, -1.005 → -1.01', () => {
    for (const [x, r] of [[1.005, 1.01], [2.675, 2.68], [0.285, 0.29], [8.325, 8.33], [13.585, 13.59], [99.995, 100], [0.5, 0.5], [0.005, 0.01], [0.004, 0], [1e-7, 0], [-1.005, -1.01], [1234567.891, 1234567.89], [0, 0], [150.5, 150.5], [20, 20]]) {
      assert.equal(rotunjesteLei(x), r, String(x))
      assert.equal(fmt(rotunjesteLei(x)), fmt(x), 'afișat = trimis pentru ' + x)
    }
    for (const x of ['abc', NaN, Infinity, undefined, null]) assert.ok(Number.isNaN(rotunjesteLei(x)) || x === null, String(x))
    assert.equal(rotunjesteLei('13,58'.replace(',', '.')), 13.58); assert.equal(rotunjesteLei(null), 0)
  })
  it('afișat = trimis pe 20.000 de sume aleatoare (regula afișării ro-RO, maximumFractionDigits 2)', () => {
    let seed = 12345
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
    for (let i = 0; i < 20000; i++) {
      const x = Math.round(rnd() * 1e7) / 1000 * (rnd() < .5 ? 1 : 1.03) + rnd() * 1e-9
      const r = rotunjesteLei(x)
      assert.equal(fmt(r), fmt(x), String(x))
      assert.equal(r, Number(r.toFixed(2)), 'cel mult 2 zecimale pentru ' + x)   // serverul refuză COST_PRECIZIE peste 2 zecimale
      assert.ok(Math.abs(r - x) <= 0.005 + 1e-9, 'diferența ≤ jumătate de ban pentru ' + x)
    }
  })
  it('suma a 200 de componente cu 15 zecimale (fixtura PGlite, lotul 13): suma float 19.905000000000065 → 19.91; suma zecimală exactă 19.904999999999999 → sub un ban', () => {
    const comp = [...Array.from({ length: 199 }, () => ({ valoare_lei: 0.100000000000001 })), { valoare_lei: 0.0049999999998 }]
    const sumaFloat = comp.reduce((s, c) => s + Number(c.valoare_lei || 0), 0)
    assert.equal(sumaFloat, 19.905000000000065)
    assert.equal(costTotalLot(comp), 19.91); assert.equal(fmt(sumaFloat), '19,91')
    // suma zecimală EXACTĂ (ca numeric în Postgres), cu BigInt pe 15 zecimale
    const exact = comp.reduce((s, c) => s + BigInt(Math.round(c.valoare_lei * 1e15)), 0n)
    assert.equal(exact, 19904999999999999n)
    const dif = 19910000000000000n - exact   // 19,91 trimis − suma exactă, pe 15 zecimale (peste 2^53: doar în BigInt)
    assert.equal(dif, 5000000000001n, 'diferența = 0,005000000000001 lei')
    assert.ok(dif > 5000000000000n && dif < 10000000000000n, 'peste vechea toleranță (0,005), sub un ban (0,01)')
  })
})

// r6 (P2): accesul la localStorage poate arunca SecurityError (stocare blocată) — registrul nu mai lasă excepția să iasă
describe('registruIntentie cu stocare care aruncă la ACCES (SecurityError)', () => {
  it('citește = null, scrie = false, șterge = false; nimic nu iese ca excepție; finalizeazaCuIntentie → fara_registru, nimic trimis', async () => {
    const g = globalThis
    const avea = Object.getOwnPropertyDescriptor(g, 'localStorage')
    Object.defineProperty(g, 'localStorage', { configurable: true, get() { const e = new Error('Failed to read the \'localStorage\' property from \'Window\': Access is denied for this document.'); e.name = 'SecurityError'; throw e } })
    try {
      const reg = registruIntentie()
      assert.equal(reg.citeste(1), null)
      assert.equal(reg.scrie(1, cheieNoua(), 1, 0), false)
      assert.equal(reg.sterge(1, cheieNoua()), false)
      let trimis = 0
      const locks = { request: (n, o, cb) => cb() }
      const r = await finalizeazaCuIntentie({ lotId: 1, pending: null, cant: 1, cost: 0, reg, locks, trimite: async () => { trimis++; return { data: { ok: true } } } })
      assert.equal(r.fel, 'fara_registru'); assert.equal(trimis, 0)
    } finally {
      if (avea) Object.defineProperty(g, 'localStorage', avea); else delete g.localStorage
    }
    // stocarea dată explicit, chiar undefined, rămâne „fără registru” (nu cade pe globalThis)
    assert.equal(registruIntentie(undefined).citeste(1), null)
    assert.equal(registruIntentie(undefined).scrie(1, cheieNoua(), 1, 0), false)
  })
})

describe('verificaFinalizare (#13)', () => {
  it('cazul din constatare: 10 buc salvate, formularul arată 12 → refuz (salvează întâi)', () => {
    const r = verificaFinalizare({ id: 1, cantitate: 10, status: 'in_lucru' }, '12')
    assert.equal(r.ok, false)
    assert.match(r.eroare, /12/)
    assert.match(r.eroare, /10 buc/)
  })

  it('formular = BD → se finalizează cantitatea din BD', () => {
    assert.deepEqual(verificaFinalizare({ id: 1, cantitate: 10, status: 'in_lucru' }, 10), { ok: true, cant: 10 })
    assert.deepEqual(verificaFinalizare({ id: 1, cantitate: '10', status: null }, ' 10 '), { ok: true, cant: 10 })
  })

  it('lot deja finalizat (dublu-click / alt tab) → refuz', () => {
    assert.equal(verificaFinalizare({ id: 1, cantitate: 10, status: 'finalizat' }, '10').ok, false)
  })

  it('cantitate salvată invalidă (zecimală, 0, lipsă) → refuz; lot inexistent → refuz', () => {
    for (const cantitate of [2.5, 0, null, '']) assert.equal(verificaFinalizare({ id: 1, cantitate, status: 'in_lucru' }, String(cantitate ?? '')).ok, false)
    assert.equal(verificaFinalizare(null, '10').ok, false)
  })

  it('formular gol → refuz', () => {
    assert.equal(verificaFinalizare({ id: 1, cantitate: 10, status: 'in_lucru' }, '').ok, false)
  })
})

describe('esecSigur (L05)', () => {
  it('doar 4xx e eșec sigur; rețea (0), 5xx sau fără status = necunoscut', () => {
    assert.equal(esecSigur({ status: 400 }), true)
    assert.equal(esecSigur({ status: 403 }), true)
    assert.equal(esecSigur({ status: 0 }), false)
    assert.equal(esecSigur({ status: 504 }), false)
    assert.equal(esecSigur({}), false)
  })
})

// 20270322a (N1): finalizarea prin RPC — clasificarea răspunsului și registrul intenției
describe('clasificaFinalizare (RPC fn_productie_lot_finalizeaza)', () => {
  it('ok / deja din răspunsul jsonb', () => {
    assert.equal(clasificaFinalizare({ data: { ok: true, deja: false, serii: ['GZP-FM8-2026-0001'] }, error: null, status: 200 }).fel, 'ok')
    assert.equal(clasificaFinalizare({ data: { ok: true, deja: true, serii: [] }, error: null, status: 200 }).fel, 'deja')
    assert.equal(clasificaFinalizare({ data: null, error: null, status: 200 }).fel, 'necunoscut')
  })
  it('migrarea neaplicată (PGRST202 / 42883): mesaj clar, nu cale veche', () => {
    for (const error of [{ code: 'PGRST202', message: 'Could not find the function public.fn_productie_lot_finalizeaza(...) in the schema cache' }, { code: '42883', message: 'function public.fn_productie_lot_finalizeaza(uuid, bigint, integer, numeric) does not exist' }]) {
      const c = clasificaFinalizare({ data: null, error, status: 404 })
      assert.equal(c.fel, 'lipsa_migrare')
      assert.match(c.text, /20270322a/)
      assert.match(c.text, /nimic nu a fost scris/)
      assert.equal(migrareLipsa(error), true)
    }
    assert.equal(migrareLipsa({ code: 'PT409', message: 'LOT_FINALIZAT' }), false)
  })
  it('refuzurile 4xx ale RPC-ului (PTxxx → status HTTP) = eșec sigur, cu textul pe cod', () => {
    const c = clasificaFinalizare({ data: null, error: { code: 'PT409', message: 'LOT_FINALIZAT', details: 'Lotul e deja finalizat' }, status: 409 })
    assert.equal(c.fel, 'refuz'); assert.match(c.text, /deja finalizat/)
    for (const cod of ['LOT_STARE', 'LOT_INEXISTENT', 'CANTITATE_SCHIMBATA', 'COST_SCHIMBAT', 'COD_SERIE_LIPSA', 'CHEIE_FOLOSITA', 'CHEIE_ALT_CONTINUT', 'LOT_INCHIS', 'NEAUTENTIFICAT', 'CANTITATE_INVALIDA', 'PRODUS_INEXISTENT', 'LOT_SCHIMBAT', 'PARAMETRI', 'COST_PRECIZIE']) {
      const r = clasificaFinalizare({ data: null, error: { code: 'PT409', message: cod }, status: 409 })
      assert.equal(r.fel, 'refuz', cod); assert.ok(!/Finalizarea a fost refuzată \(/.test(r.text), 'text dedicat pentru ' + cod)
    }
    const g = clasificaFinalizare({ data: null, error: { code: '42501', message: 'permission denied for function fn_productie_lot_finalizeaza' }, status: 403 })
    assert.equal(g.fel, 'refuz'); assert.match(g.text, /nimic nu a fost scris/)
  })
  it('rețea / 5xx / fără status = necunoscut: cheia rămâne, retrimitere identică', () => {
    for (const r of [{ data: null, error: { message: 'Failed to fetch' } }, { data: null, error: { code: 'XX000', message: 'server' }, status: 500 }]) {
      const c = clasificaFinalizare(r)
      assert.equal(c.fel, 'necunoscut'); assert.match(c.text, /aceeași încercare/)
    }
  })
  it('view-ul loturilor incomplete lipsește (migrarea neaplicată)', () => {
    assert.equal(vedereLipsa({ code: '42P01', message: 'relation "public.v_productie_loturi_incomplete" does not exist' }), true)
    assert.equal(vedereLipsa({ code: 'PGRST205', message: "Could not find the table 'public.v_productie_loturi_incomplete' in the schema cache" }), true)
    assert.equal(vedereLipsa({ code: '42501', message: 'permission denied' }), false)
    assert.equal(vedereLipsa(null), false)
  })
})

describe('registruIntentie (L05, o intrare pe lot în localStorage)', () => {
  const fals = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }
  it('scrie + recitește identic înainte de trimitere; citește doar chei uuid valide; șterge', () => {
    const st = fals(), reg = registruIntentie(st), cheie = cheieNoua()
    assert.match(cheie, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
    assert.equal(reg.citeste(7), null)
    assert.equal(reg.scrie(7, cheie, 3, 150.5), true)
    assert.deepEqual([reg.citeste(7).cheie, reg.citeste(7).cantitate, reg.citeste(7).cost], [cheie, 3, 150.5])
    assert.equal(reg.citeste(8), null, 'alt lot = altă intrare')
    st.setItem('productie_lot_finalizare:9', JSON.stringify({ cheie: 'nu-e-uuid' }))
    assert.equal(reg.citeste(9), null, 'cheie coruptă = nimic')
    assert.equal(reg.sterge(7, cheieNoua()), false, 'altă cheie nu șterge intrarea (dovada altei file rămâne)')
    assert.equal(reg.citeste(7).cheie, cheie)
    assert.equal(reg.sterge(7), false, 'fără cheie nu se șterge nimic')
    assert.equal(reg.sterge(7, cheie), true); assert.equal(reg.citeste(7), null)
  })
  it('stocare blocată (setItem aruncă / nu persistă) → scrie() = false (nu se trimite)', () => {
    assert.equal(registruIntentie({ getItem: () => null, setItem: () => { throw new Error('QuotaExceeded') }, removeItem: () => {} }).scrie(1, cheieNoua(), 1, 0), false)
    assert.equal(registruIntentie({ getItem: () => null, setItem: () => {}, removeItem: () => {} }).scrie(1, cheieNoua(), 1, 0), false)
    assert.equal(registruIntentie(undefined).citeste(1), null)
  })
})

// r3 (Jakarinos P1): două file pe același lot — trimiterea sub lacătul între file, încercarea altei file nu se suprascrie, ștergerea doar cu cheia proprie
describe('finalizeazaCuIntentie (lacăt între file + registru comun)', () => {
  const stocare = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
  // Web Locks fals: un singur lanț pe nume (exclusiv), ca în browser; numără câte cereri au așteptat
  const lacate = () => {
    const cozi = new Map(); const jurnal = []
    return { jurnal, request(nume, opts, cb) {
      assert.equal(opts.mode, 'exclusive')
      const inainte = cozi.get(nume) || Promise.resolve()
      const acum = inainte.then(() => { jurnal.push('intra ' + nume); return cb() }).finally(() => jurnal.push('iese ' + nume))
      cozi.set(nume, acum.catch(() => {}))
      return acum
    } }
  }
  const OK = (serii, deja = false) => ({ data: { ok: true, deja, serii, cantitate: 3 }, error: null, status: 200 })
  const PIERDUT = { data: null, error: { message: 'Failed to fetch' } }
  const REFUZ = cod => ({ data: null, error: { code: 'PT409', message: cod }, status: 409 })

  it('fila A: răspunsul se pierde → cheia rămâne; fila B (a citit „nimic” înainte de lacăt) găsește încercarea lui A sub lacăt și NU trimite, nu suprascrie; B retrimite apoi cheia lui A → „deja”', async () => {
    const st = stocare(), reg = registruIntentie(st), locks = lacate(), trimise = []
    const trimite = r => async p => { trimise.push(p); return typeof r === 'function' ? r(p) : r }
    // ambele file au citit registrul gol înainte de confirmare (pending = null)
    const pA = finalizeazaCuIntentie({ lotId: 5, pending: null, cant: 3, cost: 150.5, reg, locks, trimite: trimite(PIERDUT) })
    const pB = finalizeazaCuIntentie({ lotId: 5, pending: null, cant: 3, cost: 150.5, reg, locks, trimite: trimite(OK(['x'])) })
    const [a, b] = await Promise.all([pA, pB])
    assert.equal(a.fel, 'necunoscut'); assert.equal(trimise.length, 1, 'doar A a trimis')
    assert.equal(reg.citeste(5)?.cheie, a.cheie, 'cheia lui A rămâne (dovada)')
    assert.equal(b.fel, 'alta_fila'); assert.equal(b.pending.cheie, a.cheie)
    assert.deepEqual(locks.jurnal, ['intra productie_lot_finalizare:5', 'iese productie_lot_finalizare:5', 'intra productie_lot_finalizare:5', 'iese productie_lot_finalizare:5'], 'serializate pe lot')
    // B reîncarcă: pending = încercarea lui A, serverul a scris-o atunci → deja; cheia (a lui A) e ștearsă pentru că e cea retrimisă
    const b2 = await finalizeazaCuIntentie({ lotId: 5, pending: reg.citeste(5), cant: 3, cost: 150.5, reg, locks, trimite: trimite(p => OK(['x'], true)) })
    assert.equal(b2.fel, 'deja'); assert.equal(trimise[1].p_cheie, a.cheie, 'aceeași cheie retrimisă'); assert.deepEqual([trimise[1].p_cantitate, trimise[1].p_cost_total], [3, 150.5])
    assert.equal(reg.citeste(5), null)
  })
  it('refuzul altei chei nu șterge dovada: pending-ul lui A a fost lămurit între timp (lamurita) sau altă filă a scris (alta_fila) → nimic trimis', async () => {
    const st = stocare(), reg = registruIntentie(st), locks = lacate(), trimise = []
    const trimite = r => async p => { trimise.push(p); return r }
    const kA = cheieNoua(); reg.scrie(5, kA, 3, 150.5)
    const pendingVechi = { cheie: cheieNoua(), cantitate: 3, cost: 150.5 }   // fila B ține o încercare care nu mai e în registru (altă filă a scris kA peste... nu: registrul are kA)
    const r1 = await finalizeazaCuIntentie({ lotId: 5, pending: pendingVechi, cant: 3, cost: 150.5, reg, locks, trimite: trimite(REFUZ('LOT_FINALIZAT')) })
    assert.equal(r1.fel, 'alta_fila'); assert.equal(trimise.length, 0); assert.equal(reg.citeste(5).cheie, kA, 'kA neatinsă')
    reg.sterge(5, kA)
    const r2 = await finalizeazaCuIntentie({ lotId: 5, pending: pendingVechi, cant: 3, cost: 150.5, reg, locks, trimite: trimite(REFUZ('LOT_FINALIZAT')) })
    assert.equal(r2.fel, 'lamurita'); assert.equal(trimise.length, 0)
  })
  it('refuz sigur / ok: cheia proprie se șterge; rezultat necunoscut: rămâne; fără Web Locks sau fără registru: nimic trimis', async () => {
    const st = stocare(), reg = registruIntentie(st), locks = lacate(), trimise = []
    const trimite = r => async p => { trimise.push(p); return r }
    const r1 = await finalizeazaCuIntentie({ lotId: 6, pending: null, cant: 2, cost: 20, reg, locks, trimite: trimite(REFUZ('COST_SCHIMBAT')) })
    assert.equal(r1.fel, 'refuz'); assert.match(r1.text, /Componentele de cost/); assert.equal(reg.citeste(6), null)
    const r2 = await finalizeazaCuIntentie({ lotId: 6, pending: null, cant: 2, cost: 20, reg, locks, trimite: trimite(OK(['s1', 's2'])) })
    assert.equal(r2.fel, 'ok'); assert.equal(reg.citeste(6), null); assert.deepEqual(trimise[1], { p_cheie: r2.cheie, p_lot_id: 6, p_cantitate: 2, p_cost_total: 20 })
    const r3 = await finalizeazaCuIntentie({ lotId: 7, pending: null, cant: 1, cost: 0, reg, locks, trimite: trimite(PIERDUT) })
    assert.equal(r3.fel, 'necunoscut'); assert.equal(reg.citeste(7).cheie, r3.cheie)
    const r4 = await finalizeazaCuIntentie({ lotId: 8, pending: null, cant: 1, cost: 0, reg, locks: null, trimite: trimite(OK([])) })   // null = browser fără Web Locks (undefined ar lua navigator.locks)
    assert.equal(r4.fel, 'fara_lacat'); assert.match(r4.text, /nimic nu a fost trimis/); assert.equal(trimise.length, 3)
    const blocat = registruIntentie({ getItem: () => null, setItem: () => {}, removeItem: () => {} })
    const r5 = await finalizeazaCuIntentie({ lotId: 8, pending: null, cant: 1, cost: 0, reg: blocat, locks, trimite: trimite(OK([])) })
    assert.equal(r5.fel, 'fara_registru'); assert.equal(trimise.length, 3)
  })
  // r4 (Jakarinos P1): un refuz la REÎNCERCARE dovedește ceva doar despre apelul curent — intenția rămâne, mai puțin când refuzul spune că lotul
  // nu e finalizat cu cheia noastră (sau că e, cu CHEIE_ALT_CONTINUT)
  it('răspuns pierdut, apoi reîncercarea primește 401 (sesiune expirată) / RPC indisponibil / 42501 / COST_PRECIZIE → cheia RĂMÂNE, mesajul spune că încercarea e notată', async () => {
    const st = stocare(), reg = registruIntentie(st), locks = lacate()
    const a = await finalizeazaCuIntentie({ lotId: 9, pending: null, cant: 2, cost: 20, reg, locks, trimite: async () => PIERDUT })
    assert.equal(a.fel, 'necunoscut'); const pending = reg.citeste(9); assert.equal(pending.cheie, a.cheie)
    for (const r of [
      { data: null, error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 },
      { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fn_productie_lot_finalizeaza in the schema cache' }, status: 404 },
      { data: null, error: { code: '42501', message: 'NEAUTENTIFICAT' }, status: 403 },
      { data: null, error: { code: '22023', message: 'COST_PRECIZIE' }, status: 400 },
      { data: null, error: { code: 'PT404', message: 'LOT_INEXISTENT' }, status: 404 },
    ]) {
      const b = await finalizeazaCuIntentie({ lotId: 9, pending, cant: 2, cost: 20, reg, locks, trimite: async () => r })
      assert.ok(b.fel === 'refuz' || b.fel === 'lipsa_migrare', r.error.message); assert.equal(b.dovedit, false, r.error.message)
      assert.equal(reg.citeste(9)?.cheie, a.cheie, 'cheia rămâne pentru ' + r.error.message)
      assert.match(b.text, /rămâne notată în browser/)
    }
  })
  it('răspuns pierdut, apoi reîncercarea primește un refuz care spune că lotul NU e finalizat cu cheia noastră (LOT_FINALIZAT cu altă cheie, COST_SCHIMBAT…) sau că E (CHEIE_ALT_CONTINUT) → lămurit, cheia se șterge', async () => {
    for (const cod of ['LOT_FINALIZAT', 'LOT_STARE', 'CANTITATE_SCHIMBATA', 'COST_SCHIMBAT', 'LOT_SCHIMBAT', 'CHEIE_FOLOSITA', 'CHEIE_ALT_CONTINUT']) {
      const st = stocare(), reg = registruIntentie(st), locks = lacate()
      const a = await finalizeazaCuIntentie({ lotId: 9, pending: null, cant: 2, cost: 20, reg, locks, trimite: async () => PIERDUT })
      const b = await finalizeazaCuIntentie({ lotId: 9, pending: reg.citeste(9), cant: 2, cost: 20, reg, locks, trimite: async () => REFUZ(cod) })
      assert.equal(b.fel, 'refuz', cod); assert.equal(b.dovedit, true, cod); assert.equal(reg.citeste(9), null, 'cheia ștearsă pentru ' + cod)
      assert.ok(!/rămâne notată/.test(b.text), cod); assert.equal(a.cheie.length, 36)
    }
  })
  it('prima trimitere (cheie nouă, un singur apel): orice refuz 4xx / RPC lipsă șterge cheia (nimic de lămurit)', async () => {
    for (const r of [{ data: null, error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 }, { data: null, error: { code: 'PGRST202', message: 'schema cache' }, status: 404 }]) {
      const st = stocare(), reg = registruIntentie(st), locks = lacate()
      const a = await finalizeazaCuIntentie({ lotId: 9, pending: null, cant: 2, cost: 20, reg, locks, trimite: async () => r })
      assert.equal(a.dovedit, true); assert.equal(reg.citeste(9), null)
    }
  })
})
