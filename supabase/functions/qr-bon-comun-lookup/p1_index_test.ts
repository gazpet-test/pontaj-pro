// F05 (audit edge 09.12.2026): entrypoint-ul REAL qr-bon-comun-lookup (public) cu baza simulată.
// r1: lista pe șantier fără codurile bonurilor și fără creator; căutarea după cod fără creator; ziua din România; eroare ≠ listă goală.
// r2 (jak r1 P1): lista și căutarea cer PIN-ul șoferului, verificat pe server ÎNAINTEA oricărei citiri de bonuri, cu limita pe PIN-uri
// greșite (jurnalul comun cu trimiterea) verificată ÎNAINTEA PIN-ului; doar POST (PIN-ul nu stă în URL).
import { strict as assert } from 'node:assert'
import { cerere, cuSursaModificata, incarcaEntrypoint, pregateste, tabele, type Stare } from '../_test/edgeHarness.ts'
import type {} from './index.ts'

const ENTRY = new URL('./index.ts', import.meta.url)
const h = await incarcaEntrypoint(ENTRY)

const PIN_BUN = '2468'
const aziRO = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest' }).format(new Date())   // scris aici, nu importat (L25)
const bon = (o: Record<string, unknown>) => ({
  status: 'deschis', data_bon: aziRO, site_id: 4, qr_sursa: 'rompetrol', total_litri_bon: 500, litri_distribuiti: 100, litri_ramasi: 400,
  nr_utilaje: 1, creat_de_nume: 'POPESCU ION', status_distributie: 'partial', creat_la: '2026-12-09T06:00:00+00:00', ...o,
})
const acumMinus = (min: number) => new Date(Date.now() - min * 60 * 1000).toISOString()
const esec = (o: Record<string, unknown>) => ({ rezultat: 'pin_invalid', error_msg: 'no match', created_at: acumMinus(1), ...o })
const baza = (o: Partial<Stare> = {}): Stare => ({
  tabele: {
    v_bonuri_comune_status: [bon({ id: 77, cod_bon: '4321' }), bon({ id: 78, cod_bon: '8765', site_id: 5 }), bon({ id: 79, cod_bon: '1111', data_bon: '2020-01-01' })],
    logistica_active: [{ id: 101, deep_sleep: false, vandut: false, non_motor: false }, { id: 102, deep_sleep: false, vandut: true, non_motor: false }],
    logistica_qr_submit_log: [],
  },
  rpc: { fn_qr_lookup_pin: (a: { p_pin: string }) => {
    // r2b: în momentul verificării PIN-ului, încercarea e DEJA numărată în jurnal (rezervarea) — se notează pentru teste
    rezervariLaVerificare.push(tabele().logistica_qr_submit_log.filter((r) => r.rezultat === 'pin_invalid' && r.error_msg === 'no match').length)
    return a.p_pin === PIN_BUN ? [{ employee_id: 9, nume: 'SOFER TEST' }] : []
  } },
  ...o,
})
let rezervariLaVerificare: number[] = []
const numarate = () => tabele().logistica_qr_submit_log.filter((r) => r.rezultat === 'pin_invalid' && r.error_msg === 'no match').length
const post = (corp: unknown, ip = '10.0.0.1') => h(cerere(corp, { 'x-forwarded-for': `${ip}, 172.16.0.1`, 'user-agent': 'telefon-test' }))
const citiriBonuri = (j: ReturnType<typeof pregateste>) => j.citiri.filter((c) => c.tabel === 'v_bonuri_comune_status')

Deno.test('lista pe șantier cu PIN bun: doar bonurile de azi ale șantierului, FĂRĂ cod și FĂRĂ creator (calea permisă, răspuns minim)', async () => {
  const j = pregateste(baza())
  const r = await post({ active_id: 101, pin: PIN_BUN, site_id: 4 })
  const b = await r.json()
  assert.equal(r.status, 200)
  assert.deepEqual(b.bonuri, [{ id: 77, qr_sursa: 'rompetrol', total_litri: 500, litri_distribuiti: 100, litri_ramasi: 400, nr_utilaje: 1 }])
  const text = JSON.stringify(b)
  for (const interzis of ['4321', 'cod_bon', 'POPESCU', 'creat_de']) assert.ok(!text.includes(interzis), interzis)
  assert.equal(new URL(citiriBonuri(j)[0].url).searchParams.get('data_bon'), `eq.${aziRO}`)   // ziua = cea din România
  // ordinea: utilaj → limita (jurnal) → rezervarea (POST) → PIN → eliberarea (PATCH) → bonuri
  assert.deepEqual(j.citiri.map((c) => c.tabel), ['logistica_active', 'logistica_qr_submit_log', 'logistica_qr_submit_log', 'v_bonuri_comune_status'])
  assert.deepEqual(j.rpc.map((x) => x.nume), ['fn_qr_lookup_pin'])
  assert.deepEqual(rezervariLaVerificare.splice(0), [1])   // la verificarea PIN-ului încercarea era deja numărată
  assert.deepEqual(j.scrieri.map((s) => `${s.metoda} ${s.tabel}`), ['POST logistica_qr_submit_log', 'PATCH logistica_qr_submit_log'])
  // PIN bun: rezervarea eliberată (nu mai e numărată), fără PIN în jurnal
  const log = tabele().logistica_qr_submit_log
  assert.equal(log.length, 1); assert.equal(numarate(), 0)
  assert.deepEqual({ r: log[0].rezultat, e: log[0].error_msg, p: log[0].pin_provided }, { r: 'pin_invalid', e: 'pin ok (rezervare)', p: null })
  assert.ok(!JSON.stringify(log).includes(PIN_BUN))
})

Deno.test('căutarea după cod cu PIN bun: codul trimis se întoarce, creatorul nu; cod greșit = 404', async () => {
  pregateste(baza())
  let r = await post({ active_id: 101, pin: PIN_BUN, cod: '4321' })
  const b = await r.json()
  assert.equal(r.status, 200)
  assert.deepEqual(b.bon, { id: 77, qr_sursa: 'rompetrol', total_litri: 500, litri_distribuiti: 100, litri_ramasi: 400, nr_utilaje: 1, cod_bon: '4321' })
  assert.ok(!JSON.stringify(b).includes('POPESCU'))
  r = await post({ active_id: 101, pin: PIN_BUN, cod: '9999' }); await r.body?.cancel(); assert.equal(r.status, 404)
})

Deno.test('PIN greșit → 401, NICIO citire de bonuri, încercarea intră în jurnal fără PIN (rezultat pin_invalid / no match)', async () => {
  for (const corp of [{ active_id: 101, pin: '1357', site_id: 4 }, { active_id: 101, pin: '1357', cod: '4321' }]) {
    const j = pregateste(baza())
    rezervariLaVerificare = []
    const r = await post(corp)
    const b = await r.json()
    assert.equal(r.status, 401, JSON.stringify(corp))
    assert.equal(b.bonuri, undefined); assert.equal(b.bon, undefined)
    assert.equal(citiriBonuri(j).length, 0)
    assert.deepEqual(rezervariLaVerificare, [1])   // numărată ÎNAINTEA verificării, nu după
    assert.deepEqual(j.scrieri.map((s) => s.metoda), ['POST'])   // nicio eliberare pe PIN greșit
    const log = tabele().logistica_qr_submit_log
    assert.equal(log.length, 1)
    assert.deepEqual({ a: log[0].active_id, r: log[0].rezultat, e: log[0].error_msg, p: log[0].pin_provided, ip: log[0].ip_address },
      { a: 101, r: 'pin_invalid', e: 'no match', p: null, ip: '10.0.0.1' })
    assert.ok(!JSON.stringify(log[0]).includes('1357'))
  }
})

Deno.test('limita: 10 PIN-uri greșite pe utilaj SAU pe IP în 15 min → 429 ÎNAINTEA PIN-ului (nici PIN-ul bun nu trece), nimic citit', async () => {
  const peUtilaj = Array.from({ length: 10 }, (_, i) => esec({ id: i + 1, active_id: 101, ip_address: `10.9.9.${i}` }))
  const peIp = Array.from({ length: 10 }, (_, i) => esec({ id: i + 1, active_id: 500 + i, ip_address: '10.0.0.1' }))
  for (const log of [peUtilaj, peIp]) {
    const s = baza(); s.tabele.logistica_qr_submit_log = log
    const j = pregateste(s)
    const r = await post({ active_id: 101, pin: PIN_BUN, site_id: 4 })
    const b = await r.json()
    assert.equal(r.status, 429); assert.equal(b.cod, 'PIN_BLOCAT')
    assert.equal(j.rpc.length, 0); assert.equal(citiriBonuri(j).length, 0)
  }
})

Deno.test('limita: 9 eșecuri, eșecurile vechi (> 15 min), formele invalide și alte rezultate NU blochează', async () => {
  const s = baza()
  s.tabele.logistica_qr_submit_log = [
    ...Array.from({ length: 9 }, (_, i) => esec({ id: i + 1, active_id: 101, ip_address: '10.0.0.1' })),
    ...Array.from({ length: 5 }, (_, i) => esec({ id: 20 + i, active_id: 101, ip_address: '10.0.0.1', created_at: acumMinus(16) })),
    esec({ id: 30, active_id: 101, ip_address: '10.0.0.1', error_msg: 'format invalid' }),
    esec({ id: 31, active_id: 101, ip_address: '10.0.0.1', rezultat: 'success', error_msg: null }),
  ]
  pregateste(s)
  const r = await post({ active_id: 101, pin: PIN_BUN, site_id: 4 }); await r.body?.cancel()
  assert.equal(r.status, 200)
})

Deno.test('a 10-a încercare greșită se numără: după ea, și PIN-ul bun e blocat (bugetul comun)', async () => {
  const s = baza(); s.tabele.logistica_qr_submit_log = Array.from({ length: 9 }, (_, i) => esec({ id: i + 1, active_id: 101, ip_address: '10.7.7.7' }))
  pregateste(s)
  let r = await post({ active_id: 101, pin: '1111', site_id: 4 }, '10.7.7.7'); await r.body?.cancel(); assert.equal(r.status, 401)
  // created_at îl pune BD (DEFAULT now()); bancul nu are valori implicite → îl punem aici rândului nou
  const s2 = baza(); s2.tabele.logistica_qr_submit_log = tabele().logistica_qr_submit_log.map((x) => ({ created_at: new Date().toISOString(), ...x }))
  assert.equal(s2.tabele.logistica_qr_submit_log.length, 10)
  pregateste(s2)
  r = await post({ active_id: 101, pin: PIN_BUN, site_id: 4 }, '10.8.8.8'); await r.body?.cancel(); assert.equal(r.status, 429)
})

Deno.test('căderi: jurnalul nu se poate citi / PIN-ul nu se poate verifica / utilajul nu se poate citi → 503, NU 401 / listă goală, nimic numărat', async () => {
  // limita indisponibilă
  let s = baza(); s.eroriTabel = { logistica_qr_submit_log: 'cădere' }
  let j = pregateste(s)
  let r = await post({ active_id: 101, pin: PIN_BUN, site_id: 4 }); let b = await r.json()
  assert.equal(r.status, 503); assert.equal(b.cod, 'LIMITA_INDISPONIBILA'); assert.equal(j.rpc.length, 0); assert.equal(citiriBonuri(j).length, 0)
  // verificarea PIN-ului a picat: nu e „PIN greșit” → rezervarea se eliberează (nu consumă bugetul), 503
  for (const rpcRau of [() => ({ __eroare: 'x' }), () => null, () => ({ employee_id: 9 })]) {
    s = baza({ rpc: { fn_qr_lookup_pin: rpcRau } })
    j = pregateste(s)
    r = await post({ active_id: 101, pin: PIN_BUN, site_id: 4 }); b = await r.json()
    assert.equal(r.status, 503); assert.equal(b.cod, 'PIN_INDISPONIBIL'); assert.equal(citiriBonuri(j).length, 0)
    assert.equal(numarate(), 0)
    assert.equal(tabele().logistica_qr_submit_log[0].error_msg, 'pin: verificarea a picat (rezervare)')
  }
  // utilajul nu se poate citi
  s = baza(); s.eroriTabel = { logistica_active: 'cădere' }
  j = pregateste(s)
  r = await post({ active_id: 101, pin: PIN_BUN, site_id: 4 }); await r.body?.cancel()
  assert.equal(r.status, 503); assert.equal(j.rpc.length, 0)
})

// jurnalul se citește (cele 2 numărători ale limitei), dar scrierea lui pică: bancul consultă eroriTabel la fiecare cerere →
// un getter care lasă să treacă primele `n` accesări pe jurnal și le face pe următoarele să pice
const jurnalCadeDupa = (n: number) => {
  let k = 0
  const erori = {} as Record<string, string>
  Object.defineProperty(erori, 'logistica_qr_submit_log', { enumerable: true, get: () => (++k > n ? 'cădere la scriere' : undefined) })
  return erori
}

Deno.test('jurnalul nu se poate scrie → 503 și PIN-ul NU se verifică (bun sau greșit: același răspuns, nicio diferență observabilă)', async () => {
  const raspunsuri: string[] = []
  for (const pin of ['1357', PIN_BUN]) {
    const s = baza(); s.eroriTabel = jurnalCadeDupa(2)
    const j = pregateste(s)
    const r = await post({ active_id: 101, pin, site_id: 4 })
    const text = await r.text()
    assert.equal(r.status, 503, pin)
    raspunsuri.push(`${r.status} ${text}`)
    assert.equal(j.citiri.filter((c) => c.tabel === 'logistica_qr_submit_log').length, 2)   // limita s-a citit; rezervarea a picat
    assert.equal(j.rpc.length, 0, 'PIN-ul nu se verifică fără încercare numărată'); assert.equal(citiriBonuri(j).length, 0)
  }
  assert.equal(raspunsuri[0], raspunsuri[1])
})

Deno.test('PIN bun, dar eliberarea rezervării pică → lista se dă, rândul rămâne numărat (conservator)', async () => {
  const s = baza(); s.eroriTabel = jurnalCadeDupa(3)   // 2 citiri + rezervarea trec; PATCH-ul (eliberarea) pică
  pregateste(s)
  const r = await post({ active_id: 101, pin: PIN_BUN, site_id: 4 }); const b = await r.json()
  assert.equal(r.status, 200); assert.equal(b.bonuri.length, 1)
  assert.equal(numarate(), 1)
})

Deno.test('utilaj inexistent (404) / inactiv (403): fără limită, fără PIN, fără bonuri', async () => {
  for (const [id, st] of [[999, 404], [102, 403]] as const) {
    const j = pregateste(baza())
    const r = await post({ active_id: id, pin: PIN_BUN, site_id: 4 }); await r.body?.cancel()
    assert.equal(r.status, st)
    assert.equal(j.rpc.length, 0); assert.equal(citiriBonuri(j).length, 0)
    assert.deepEqual(j.citiri.map((c) => c.tabel), ['logistica_active'])
  }
})

Deno.test('forma: GET (pagina veche) = 410 fără nicio citire; corp invalid / PIN lipsă / ambele sau niciunul dintre site_id și cod = 400', async () => {
  let j = pregateste(baza())
  for (const q of ['site_id=4', 'cod=4321', '']) {
    const r = await h(new Request(`http://edge.test/?${q}`, { method: 'GET' })); const b = await r.json()
    assert.equal(r.status, 410, q); assert.equal(b.cod, 'PAGINA_VECHE')
  }
  assert.equal(j.citiri.length + j.rpc.length, 0)
  const rele: unknown[] = [
    'nu-e-json', [], null,
    { pin: PIN_BUN, site_id: 4 }, { active_id: '101', pin: PIN_BUN, site_id: 4 }, { active_id: 1.5, pin: PIN_BUN, site_id: 4 }, { active_id: -1, pin: PIN_BUN, site_id: 4 },
    { active_id: 101, site_id: 4 }, { active_id: 101, pin: 2468, site_id: 4 }, { active_id: 101, pin: '12', site_id: 4 }, { active_id: 101, pin: '12a4', site_id: 4 },
    { active_id: 101, pin: PIN_BUN }, { active_id: 101, pin: PIN_BUN, site_id: 4, cod: '4321' },
    { active_id: 101, pin: PIN_BUN, site_id: '4' }, { active_id: 101, pin: PIN_BUN, site_id: 0 }, { active_id: 101, pin: PIN_BUN, site_id: 4.5 },
    { active_id: 101, pin: PIN_BUN, cod: 4321 }, { active_id: 101, pin: PIN_BUN, cod: '12' }, { active_id: 101, pin: PIN_BUN, cod: '1234567' }, { active_id: 101, pin: PIN_BUN, cod: '12a4' },
  ]
  j = pregateste(baza())
  for (const c of rele) { const r = await post(c); await r.body?.cancel(); assert.equal(r.status, 400, JSON.stringify(c)) }
  assert.equal(j.citiri.length + j.rpc.length + j.scrieri.length, 0)
})

Deno.test('eroare la citirea bonurilor (după PIN bun) → 500 (nu listă goală / „bon inexistent”)', async () => {
  const s = baza(); s.eroriTabel = { v_bonuri_comune_status: 'cădere' }
  pregateste(s)
  let r = await post({ active_id: 101, pin: PIN_BUN, site_id: 4 }); await r.body?.cancel(); assert.equal(r.status, 500)
  r = await post({ active_id: 101, pin: PIN_BUN, cod: '4321' }); await r.body?.cancel(); assert.equal(r.status, 500)
})

// r1 P2 (jak): ziua din România pe momente FIXE, la granița dintre miezul nopții RO și miezul nopții UTC, iarna (UTC+2) și vara (UTC+3).
// Valorile așteptate sunt scrise de mână; varianta veche (toISOString().split('T')[0]) ar da ziua precedentă pe fiecare caz de mai jos.
Deno.test('aziRomania: momente fixe între 00:00 RO și 00:00 UTC (iarnă / vară) → ziua din România, nu cea UTC', async () => {
  const { aziRomania } = await import(ENTRY.href) as { aziRomania: (d?: Date) => string }   // același modul deja încărcat (fără alt Deno.serve)
  const cazuri: [string, string, string][] = [
    ['2026-12-09T22:30:00Z', '2026-12-10', '2026-12-09'],   // iarnă: 00:30 RO
    ['2026-12-31T22:00:00Z', '2027-01-01', '2026-12-31'],   // iarnă, schimbarea anului: 00:00 RO
    ['2026-07-14T21:15:00Z', '2026-07-15', '2026-07-14'],   // vară: 00:15 RO
    ['2026-07-14T23:59:00Z', '2026-07-15', '2026-07-14'],   // vară: 02:59 RO
    ['2026-07-15T08:00:00Z', '2026-07-15', '2026-07-15'],   // mijlocul zilei: la fel ca UTC
  ]
  for (const [moment, ro, utc] of cazuri) {
    assert.equal(aziRomania(new Date(moment)), ro, moment)
    assert.equal(new Date(moment).toISOString().split('T')[0], utc, `varianta veche: ${moment}`)
  }
})

Deno.test('mutant: maparea veche (cu cod și creator) → lista expune codurile (testul răspunsului minim ar pica)', async () => {
  await cuSursaModificata(ENTRY, [['  nr_utilaje: bon.nr_utilaje,\n});', '  nr_utilaje: bon.nr_utilaje,\n  cod_bon: bon.cod_bon,\n  creat_de: bon.creat_de_nume,\n});']], async (u) => {
    const hm = await incarcaEntrypoint(u)
    pregateste(baza())
    const b = await (await hm(cerere({ active_id: 101, pin: PIN_BUN, site_id: 4 }))).json()
    assert.equal(b.bonuri[0].cod_bon, '4321')
  })
})

Deno.test('mutant: fără verificarea PIN-ului → PIN-ul greșit primește lista (testul 401 ar pica)', async () => {
  await cuSursaModificata(ENTRY, [['  if (soferi.length === 0) return', '  if (soferi.length < 0) return']], async (u) => {
    const hm = await incarcaEntrypoint(u)
    pregateste(baza())
    const r = await hm(cerere({ active_id: 101, pin: '1357', site_id: 4 }))
    assert.equal(r.status, 200)
    assert.equal((await r.json()).bonuri.length, 1)
  })
})

Deno.test('mutant: limita mutată DUPĂ PIN → PIN-ul e verificat și când utilajul e blocat (testul de limită ar pica)', async () => {
  await cuSursaModificata(ENTRY, [
    ['  const lp = await limitaEsecuriPin(supabase, active_id, ip);\n', ''],
    ['  // ─── MODE 1:', '  const lp = await limitaEsecuriPin(supabase, active_id, ip);\n  if (!lp.ok) return json({ error: "x", cod: "PIN_BLOCAT" }, 429);\n  // ─── MODE 1:'],
    ['  if (lp.eroare) return json({ error: MESAJ_INDISPONIBIL, cod: "LIMITA_INDISPONIBILA" }, 503);\n  if (!lp.ok) return json({ error: `Prea multe PIN-uri greșite. Așteaptă ${FEREASTRA_PIN_MIN} minute sau contactează biroul.`, cod: "PIN_BLOCAT" }, 429);\n', ''],
  ], async (u) => {
    const hm = await incarcaEntrypoint(u)
    const s = baza(); s.tabele.logistica_qr_submit_log = Array.from({ length: 10 }, (_, i) => esec({ id: i + 1, active_id: 101, ip_address: '10.9.9.9' }))
    const j = pregateste(s)
    const r = await hm(cerere({ active_id: 101, pin: PIN_BUN, site_id: 4 })); await r.body?.cancel()
    assert.equal(r.status, 429)
    assert.equal(j.rpc.length, 1)   // PIN-ul a fost verificat înaintea limitei — exact ce testul de limită interzice
  })
})

Deno.test('mutant: rezervarea eșuată nu oprește verificarea → cu jurnalul nescriibil, PIN-ul greșit primește 401 nenumărat (testul 503 ar pica)', async () => {
  await cuSursaModificata(ENTRY, [['  if (rezervare === null) return json({ error: MESAJ_INDISPONIBIL, cod: "PIN_INDISPONIBIL" }, 503);\n', '']], async (u) => {
    const hm = await incarcaEntrypoint(u)
    const s = baza(); s.eroriTabel = jurnalCadeDupa(2)
    const j = pregateste(s)
    const r = await hm(cerere({ active_id: 101, pin: '1111', site_id: 4 })); await r.body?.cancel()
    assert.equal(r.status, 401)
    assert.equal(j.rpc.length, 1)
  })
})

Deno.test('mutant: rezervarea DUPĂ verificare → la verificarea PIN-ului încercarea nu e încă numărată (testul ordinii ar pica)', async () => {
  await cuSursaModificata(ENTRY, [
    ['  const rezervare = await rezervaIncercarePin(supabase, { active_id, ip, ua });\n  if (rezervare === null) return json({ error: MESAJ_INDISPONIBIL, cod: "PIN_INDISPONIBIL" }, 503);\n', ''],
    ['  const { data: soferi, error: pinErr } = await supabase.rpc("fn_qr_lookup_pin", { p_pin: pin });\n',
      '  const { data: soferi, error: pinErr } = await supabase.rpc("fn_qr_lookup_pin", { p_pin: pin });\n  const rezervare = await rezervaIncercarePin(supabase, { active_id, ip, ua });\n  if (rezervare === null) return json({ error: MESAJ_INDISPONIBIL, cod: "PIN_INDISPONIBIL" }, 503);\n'],
  ], async (u) => {
    const hm = await incarcaEntrypoint(u)
    pregateste(baza())
    rezervariLaVerificare = []
    const r = await hm(cerere({ active_id: 101, pin: '1111', site_id: 4 })); await r.body?.cancel()
    assert.equal(r.status, 401)
    assert.deepEqual(rezervariLaVerificare, [0])
  })
})
