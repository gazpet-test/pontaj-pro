// Testele helper-ului PIN-uri QR (src/lib/pinQrDrept.js): regula de cont, lista prin RPC (keyset până la pagina goală), scrierea și clasificarea
// răspunsurilor (L05 / L18), textele. Așteptatul e scris de mână din cerere (L25); clientul e un fals tip PostgREST care înregistrează cererile.
// Paritatea regulii cu BD (fn_pin_qr_drept) și a formatului PIN-ului cu regex-ul din BD: scripts/pglite/test_logistica_pin_qr_local.mjs, secțiunea 3.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dreptPinQr, incarcaPinuri, scriePin, clasificaEroare, mesajScriere, stareSectiunePin, PIN_NOU, CHEIE_PIN_QR, RPC_LISTA, RPC_SCRIE, COLOANE_LISTA } from './pinQrDrept.js'

// client fals: rpc(nume, args) → constructor cu select / order / limit / gt, rezolvat la await cu răspunsul dat de `raspunde(cerere)`;
// from(tabel) → select / eq / maybeSingle, rezolvat cu `raspundeTabel(cerere)` (implicit: nicio intrare)
function clientFals(raspunde, raspundeTabel = () => ({ data: null, error: null })) {
  const cereri = [], citiri = []
  return {
    cereri, citiri,
    from(tabel) {
      const c = { tabel, select: null, eq: [], single: false }
      citiri.push(c)
      const b = {
        select(s) { c.select = s; return b },
        eq(col, v) { c.eq.push([col, v]); return b },
        maybeSingle() { c.single = true; return b },
        then(ok, rau) { return Promise.resolve().then(() => raspundeTabel(c)).then(ok, rau) },
      }
      return b
    },
    rpc(nume, args) {
      const c = { nume, args, select: null, order: null, limit: null, gt: null }
      cereri.push(c)
      const b = {
        select(s) { c.select = s; return b },
        order(o) { c.order = o; return b },
        limit(n) { c.limit = n; return b },
        gt(col, v) { c.gt = [col, v]; return b },
        then(ok, rau) { return Promise.resolve().then(() => raspunde(c)).then(ok, rau) },
      }
      return b
    },
  }
}
const rand = (id, extra = {}) => ({ id, name: 'SOFER ' + id, functie: 'Sofer', activ: true, qr_pin: null, qr_pin_active: false, qr_pin_creat_la: null, ...extra })

describe('dreptPinQr — regula de cont (aceeași cu fn_pin_qr_drept)', () => {
  it('owner și date personale: citire + scriere; cheia exactă: viewer = citire, editor / admin = și scriere; restul nimic', () => {
    expect(CHEIE_PIN_QR).toBe('pin_qr_soferi')
    expect(dreptPinQr({ is_owner: true })).toEqual({ citire: true, scriere: true })
    expect(dreptPinQr({ can_access_personal_data: true })).toEqual({ citire: true, scriere: true })
    expect(dreptPinQr({ module_access_levels: { pin_qr_soferi: 'editor' } })).toEqual({ citire: true, scriere: true })
    expect(dreptPinQr({ module_access_levels: { pin_qr_soferi: 'admin' } })).toEqual({ citire: true, scriere: true })
    expect(dreptPinQr({ module_access_levels: { pin_qr_soferi: 'viewer' } })).toEqual({ citire: true, scriere: false })
    expect(dreptPinQr({ module_access_levels: { logistica: 'admin', 'logistica.alimentari': 'admin' } })).toEqual({ citire: false, scriere: false })
    expect(dreptPinQr({ can_modify_employees: true })).toEqual({ citire: false, scriere: false })
    expect(dreptPinQr({ is_owner: 'true', can_access_personal_data: 1 })).toEqual({ citire: false, scriere: false })
    expect(dreptPinQr(null)).toEqual({ citire: false, scriere: false })
    expect(dreptPinQr({ module_access_levels: { pin_qr_soferi: 'altceva' } })).toEqual({ citire: false, scriere: false })
  })
  it('PIN_NOU: exact 6 cifre ASCII', () => {
    for (const p of ['123456', '000000']) expect(PIN_NOU.test(p)).toBe(true)
    for (const p of ['12345', '1234567', '12a456', ' 123456', '123456 ', '123456\n', '１２３４５６', '']) expect(PIN_NOU.test(p)).toBe(false)
  })
})

describe('incarcaPinuri — lista prin RPC, keyset pe id până la pagina goală (L23)', () => {
  it('citește toate paginile (și când serverul taie sub pagina cerută) și se oprește la pagina goală', async () => {
    const toate = Array.from({ length: 7 }, (_, i) => rand(i + 1))
    // serverul dă cel mult 3 rânduri, oricât s-ar cere (plafonul max-rows)
    const c = clientFals(q => ({ data: toate.filter(r => q.gt === null || r.id > q.gt[1]).slice(0, Math.min(3, q.limit)), error: null }))
    const r = await incarcaPinuri(c, { pagina: 5 })
    expect(r.tip).toBe('ok')
    expect(r.randuri.map(x => x.id)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(c.cereri.map(q => q.gt?.[1] ?? null)).toEqual([null, 3, 6, 7])
    expect(c.cereri.every(q => q.nume === RPC_LISTA && q.select === COLOANE_LISTA && q.order === 'id' && q.limit === 5 && q.args === undefined)).toBe(true)
  })
  it('coloanele cerute = DOAR cele PIN + id / nume / funcție / fișa activă', () => {
    expect(COLOANE_LISTA.split(',')).toEqual(['id', 'name', 'functie', 'activ', 'qr_pin', 'qr_pin_active', 'qr_pin_creat_la'])
  })
  it('eroarea nu devine listă goală (L18): refuz / indisponibil / eroare / necunoscut, chiar și pe a doua pagină', async () => {
    expect(await incarcaPinuri(clientFals(() => ({ data: null, error: { code: '42501', message: 'nu' } })))).toMatchObject({ tip: 'refuz' })
    expect(await incarcaPinuri(clientFals(() => ({ data: null, error: { code: 'PGRST202', message: 'lipsa' } })))).toEqual({ tip: 'indisponibil' })
    expect(await incarcaPinuri(clientFals(() => ({ data: null, error: { code: '42883', message: 'lipsa' } })))).toEqual({ tip: 'indisponibil' })
    expect(await incarcaPinuri(clientFals(() => ({ data: null, error: { code: '57014', message: 'timeout' } })))).toMatchObject({ tip: 'eroare' })
    expect(await incarcaPinuri(clientFals(() => ({ data: null, error: { message: 'Failed to fetch' } })))).toMatchObject({ tip: 'necunoscut' })
    expect(await incarcaPinuri(clientFals(() => { throw new Error('rețea') }))).toMatchObject({ tip: 'necunoscut' })
    expect(await incarcaPinuri(clientFals(() => ({ data: { nu: 'lista' }, error: null })))).toMatchObject({ tip: 'necunoscut' })
    let n = 0
    const a2 = await incarcaPinuri(clientFals(() => (++n === 1 ? { data: [rand(1)], error: null } : { data: null, error: { message: 'Failed to fetch' } })))
    expect(a2.tip).toBe('necunoscut')
  })
  it('paginare invalidă (id care nu crește / nenumeric) = necunoscut, nu listă trunchiată', async () => {
    let n = 0
    expect(await incarcaPinuri(clientFals(() => ({ data: ++n === 1 ? [rand(5)] : [rand(5)], error: null })))).toMatchObject({ tip: 'necunoscut' })
    expect(await incarcaPinuri(clientFals(() => ({ data: [{ ...rand(1), id: 'x' }], error: null })))).toMatchObject({ tip: 'necunoscut' })
  })
  it('lista goală = zero rânduri, cu tipul ok', async () => {
    expect(await incarcaPinuri(clientFals(() => ({ data: [], error: null })))).toEqual({ tip: 'ok', randuri: [] })
  })
})

describe('scriePin — RPC-ul de scriere, CAS pe valorile citite', () => {
  it('trimite exact parametrii RPC-ului; PIN-ul doar la setare', async () => {
    const c = clientFals(() => ({ data: { id: 7, schimbat: true }, error: null }))
    expect(await scriePin(c, { id: 7, actiune: 'seteaza', pin: '123456', pinCitit: null, activCitit: false })).toEqual({ tip: 'ok', schimbat: true })
    expect(await scriePin(c, { id: 7, actiune: 'dezactiveaza', pin: '999999', pinCitit: '123456', activCitit: true })).toEqual({ tip: 'ok', schimbat: true })
    expect(c.cereri.map(q => [q.nume, q.args])).toEqual([
      [RPC_SCRIE, { p_employee_id: 7, p_actiune: 'seteaza', p_pin: '123456', p_pin_citit: null, p_activ_citit: false }],
      [RPC_SCRIE, { p_employee_id: 7, p_actiune: 'dezactiveaza', p_pin: null, p_pin_citit: '123456', p_activ_citit: true }],
    ])
  })
  it('validarea locală nu trimite nimic (aceeași regulă ca BD-ul)', async () => {
    const c = clientFals(() => { throw new Error('nu trebuia trimis') })
    for (const pin of ['12345', '1234567', 'abcdef', '', null, ' 123456']) expect((await scriePin(c, { id: 1, actiune: 'seteaza', pin, pinCitit: null, activCitit: false })).tip).toBe('eroare')
    expect((await scriePin(c, { id: 1, actiune: 'sterge', pinCitit: null, activCitit: false })).tip).toBe('eroare')
    expect(c.cereri.length).toBe(0)
  })
  it('clasificarea: conflict (PT409), duplicat (23505), refuz (42501), indisponibil, eroare determinată, necunoscut', async () => {
    const cu = e => clientFals(() => ({ data: null, error: e }))
    const arg = { id: 1, actiune: 'activeaza', pinCitit: '123456', activCitit: false }
    expect((await scriePin(cu({ code: 'PT409', message: 'x' }), arg)).tip).toBe('conflict')
    expect((await scriePin(cu({ code: '23505', message: 'x' }), arg)).tip).toBe('duplicat')
    expect((await scriePin(cu({ code: '42501', message: 'x' }), arg)).tip).toBe('refuz')
    expect((await scriePin(cu({ code: 'PGRST202', message: 'x' }), arg)).tip).toBe('indisponibil')
    expect((await scriePin(cu({ code: '22023', message: 'fișa e inactivă' }), arg))).toEqual({ tip: 'eroare', mesaj: 'fișa e inactivă' })
    expect((await scriePin(cu({ code: 'P0002', message: 'nu există' }), arg)).tip).toBe('eroare')
    expect((await scriePin(cu({ message: 'Failed to fetch' }), arg)).tip).toBe('necunoscut')
    expect((await scriePin(cu({ code: '', message: '502 Bad Gateway' }), arg)).tip).toBe('necunoscut')
    expect((await scriePin(clientFals(() => { throw new Error('rețea') }), arg)).tip).toBe('necunoscut')
  })
  it('răspuns fără confirmare (alt id / fără „schimbat”) = necunoscut, nu succes', async () => {
    const arg = { id: 1, actiune: 'activeaza', pinCitit: '123456', activCitit: false }
    expect((await scriePin(clientFals(() => ({ data: { id: 2, schimbat: true }, error: null })), arg)).tip).toBe('necunoscut')
    expect((await scriePin(clientFals(() => ({ data: { id: 1 }, error: null })), arg)).tip).toBe('necunoscut')
    expect((await scriePin(clientFals(() => ({ data: null, error: null })), arg)).tip).toBe('necunoscut')
  })
  it('clasificaEroare: un cod SQLSTATE / PGRST = determinat; fără cod = necunoscut', () => {
    expect(clasificaEroare({ code: 'PGRST301' }).tip).toBe('eroare')
    expect(clasificaEroare({ code: '40001' }).tip).toBe('eroare')
    expect(clasificaEroare({}).tip).toBe('necunoscut')
    expect(clasificaEroare(null).tip).toBe('necunoscut')
  })
})

describe('mesajScriere — textul pentru om', () => {
  it('ok doar la confirmare; fără termeni tehnici; necunoscut cere verificare', () => {
    expect(mesajScriere({ tip: 'ok', schimbat: true }, 'seteaza')).toEqual({ ok: true, text: 'PIN setat ✓' })
    expect(mesajScriere({ tip: 'ok', schimbat: false }, 'dezactiveaza')).toEqual({ ok: true, text: 'PIN dezactivat (era deja așa)' })
    for (const t of ['conflict', 'duplicat', 'refuz', 'indisponibil', 'eroare', 'necunoscut']) {
      const m = mesajScriere({ tip: t, mesaj: 'm' }, 'seteaza')
      expect(m.ok).toBe(false)
      expect(m.text).not.toMatch(/RPC|SQL|PGRST|42501|23505|PT409|AI|Claude/)
    }
    expect(mesajScriere({ tip: 'necunoscut', mesaj: 'fără răspuns' }, 'seteaza').text).toMatch(/Nu se știe/)
  })
})

describe('stareSectiunePin — ce vede secțiunea din ecran', () => {
  const vechi = (randuri) => { const f = async () => { f.apeluri++; return randuri }; f.apeluri = 0; return f }
  // profilul EXACT cum îl încarcă ecranul Logistica (profiles.select('*')): fără module_access_levels (review #1307 r2)
  const PROF = { id: 'u-pin', is_owner: false, can_access_personal_data: false, can_modify_employees: false, role: 'admin_logistica' }
  const nivel = n => q => (q.tabel === 'user_module_access' ? { data: n ? { access_level: n } : null, error: null } : { data: null, error: { code: 'XX000', message: 'tabel neașteptat' } })
  const T = { citire: true, scriere: true }, V = { citire: true, scriere: false }, F = { citire: false, scriere: false }
  it('nivelul pin_qr_soferi se citește pentru contul profilului (cheia exactă, rândul propriu), nu din profilul ecranului', async () => {
    const c = clientFals(q => ({ data: q.gt ? [] : [rand(1)], error: null }), nivel('editor'))
    const s = await stareSectiunePin(c, PROF, vechi([]))
    expect(s).toEqual({ stare: 'ok', randuri: [rand(1)], cale: 'rpc', mesaj: '', drept: T })
    expect(c.citiri).toEqual([{ tabel: 'user_module_access', select: 'access_level', eq: [['profile_id', 'u-pin'], ['module', CHEIE_PIN_QR]], single: true }])
    expect((await stareSectiunePin(clientFals(q => ({ data: q.gt ? [] : [rand(1)], error: null }), nivel('admin')), PROF, vechi([]))).drept).toEqual(T)
    expect((await stareSectiunePin(clientFals(q => ({ data: q.gt ? [] : [rand(1)], error: null }), nivel('viewer')), PROF, vechi([]))).drept).toEqual(V)
  })
  it('fără niciun drept (fără rândul cheii): „fara_drept”, fără cererea listei', async () => {
    const c = clientFals(() => { throw new Error('nu trebuia') }, nivel(null))
    const v = vechi([])
    expect(await stareSectiunePin(c, PROF, v)).toEqual({ stare: 'fara_drept', randuri: [], cale: 'rpc', mesaj: '', drept: F })
    expect(c.cereri.length).toBe(0)
    expect(v.apeluri).toBe(0)
    expect((await stareSectiunePin(clientFals(() => { throw new Error('nu') }), null, v)).stare).toBe('fara_drept')
  })
  it('citirea nivelului eșuată = eroare (nu „fără drept”), fără cererea listei (L18)', async () => {
    for (const r of [{ data: null, error: { code: '57014', message: 'timeout' } }, { data: null, error: { message: 'Failed to fetch' } }, { data: { access_level: 7 }, error: null }]) {
      const c = clientFals(() => { throw new Error('nu') }, () => r)
      const s = await stareSectiunePin(c, PROF, vechi([]))
      expect(s.stare).toBe('eroare')
      expect(s.mesaj).toMatch(/Dreptul PIN nu s-a putut verifica/)
      expect(s.drept).toEqual(F)
      expect(c.cereri.length).toBe(0)
    }
  })
  it('owner / date personale: fără citirea nivelului (dreptul din profil)', async () => {
    const c = clientFals(q => ({ data: q.gt ? [] : [rand(1)], error: null }), () => { throw new Error('nu trebuia') })
    expect((await stareSectiunePin(c, { ...PROF, is_owner: true }, vechi([]))).drept).toEqual(T)
    expect((await stareSectiunePin(c, { ...PROF, can_access_personal_data: true }, vechi([]))).drept).toEqual(T)
    expect(c.citiri.length).toBe(0)
  })
  it('RPC-ul refuză (dreptul retras între timp): „fara_drept”', async () => {
    expect((await stareSectiunePin(clientFals(() => ({ data: null, error: { code: '42501', message: 'nu' } }), nivel('viewer')), PROF, vechi([]))).stare).toBe('fara_drept')
  })
  it('migrarea neaplicată: owner / date personale → calea de azi (cale „vechi”); doar cheia nouă → „indisponibil”', async () => {
    const lipsa = (t) => clientFals(() => ({ data: null, error: { code: 'PGRST202', message: 'lipsa' } }), t)
    const v = vechi([{ id: 1, name: 'A', functie: null, qr_pin: '1234', qr_pin_active: true, qr_pin_creat_la: null }])
    expect(await stareSectiunePin(lipsa(), { ...PROF, is_owner: true }, v)).toEqual({ stare: 'ok', randuri: [{ id: 1, name: 'A', functie: null, qr_pin: '1234', qr_pin_active: true, qr_pin_creat_la: null, activ: true }], cale: 'vechi', mesaj: '', drept: T })
    expect(v.apeluri).toBe(1)
    expect((await stareSectiunePin(lipsa(), { ...PROF, can_access_personal_data: true }, vechi([]))).cale).toBe('vechi')
    const v2 = vechi([])
    expect(await stareSectiunePin(lipsa(nivel('editor')), PROF, v2)).toEqual({ stare: 'indisponibil', randuri: [], cale: 'rpc', mesaj: '', drept: T })
    expect(v2.apeluri).toBe(0)
  })
  it('calea veche eșuată = eroare, nu listă goală (L18)', async () => {
    const lipsa = clientFals(() => ({ data: null, error: { code: '42883', message: 'lipsa' } }))
    const s = await stareSectiunePin(lipsa, { is_owner: true }, async () => { throw new Error('rețea') })
    expect(s.stare).toBe('eroare')
    expect(s.cale).toBe('vechi')
    expect((await stareSectiunePin(lipsa, { is_owner: true }, async () => null)).stare).toBe('eroare')
  })
  it('alte erori ale RPC-ului = eroare cu mesaj (nu „fără drept”, nu listă goală); calea veche NU se încearcă', async () => {
    const v = vechi([])
    const s1 = await stareSectiunePin(clientFals(() => ({ data: null, error: { code: '57014', message: 'timeout' } })), { is_owner: true }, v)
    const s2 = await stareSectiunePin(clientFals(() => ({ data: null, error: { message: 'Failed to fetch' } })), { is_owner: true }, v)
    expect([s1.stare, s2.stare]).toEqual(['eroare', 'eroare'])
    expect(s1.mesaj).toMatch(/timeout/)
    expect(s2.mesaj).toMatch(/fără răspuns/)
    expect(v.apeluri).toBe(0)
  })
})

describe('ecranul Logistica → PIN-uri șoferi (sursa)', () => {
  const L = readFileSync(new URL('../Logistica.jsx', import.meta.url), 'utf8').replace(/\r/g, '')
  const i = L.indexOf('function QrReconciliereTab('), j = L.indexOf('\nfunction ', i + 10)
  const tab = L.slice(i, j > 0 ? j : undefined)
  it('mesajul vechi „PIN - doar owner/HR” a dispărut; contul fără drept primește mesajul clar', () => {
    expect(L).not.toMatch(/PIN - doar owner\/HR/)
    expect(tab).toMatch(/Nu ai dreptul să vezi PIN-urile QR ale șoferilor\. Dreptul „PIN-uri QR șoferi” îl acordă owner-ul\./)
  })
  it('încărcarea = stareSectiunePin (RPC, cu calea veche doar ca rezervă) și token de generație (L24)', () => {
    expect(tab).toMatch(/stareSectiunePin\(supabase, profile,/)
    expect(tab).toMatch(/const gen = \+\+pinsGenRef\.current/)
    expect(tab).toMatch(/return \(\) => \{ pinsGenRef\.current\+\+ \}/)
    expect(tab).toMatch(/\}, \[pinsReload, pinDreptCheie\]\)/)
    // dreptul efectiv = cel întors de stareSectiunePin (nivelul citit), nu calculat din profilul ecranului (fără niveluri pe module)
    expect(tab).not.toMatch(/dreptPinQr\(profile\)/)
    expect(tab).toMatch(/\.then\(s => fixeaza\(s\.stare, s\.randuri, s\.cale, s\.mesaj, s\.drept\)\)/)
    expect(tab).toMatch(/setPinDrept\(drept\)/)
  })
  it('scrierea = DOAR scriePin (RPC, CAS în BD) cu valorile citite; niciun UPDATE direct pe employees în tab; după orice acțiune lista se reîncarcă', () => {
    expect(tab).toMatch(/scriePin\(supabase, \{ id: s\.id, actiune, pin, pinCitit: s\.qr_pin \?\? null, activCitit: s\.qr_pin_active === true \}\)/)
    expect(tab).not.toMatch(/from\('employees'\)\.update\(/)
    expect(tab).not.toMatch(/\.update\(\s*\{[^}]*qr_pin/)
    expect(tab).toMatch(/if \(pinBusyRef\.current \|\| !pinDrept\.scriere \|\| pinsCale !== 'rpc'\) return/)
    expect(tab).toMatch(/finally \{\n\s+pinBusyRef\.current = false\n\s+setPinBusy\(null\)\n\s+setPinsReload\(k => k \+ 1\)/)
  })
  it('butoanele doar pentru scriere și doar pe calea RPC (calea veche = doar citire); fișa inactivă = doar dezactivare; PIN nou = exact 6 cifre', () => {
    expect(tab).toMatch(/!pinDrept\.scriere \|\| pinsCale !== 'rpc' \? <span/)
    expect(tab).toMatch(/setarea PIN-urilor revine după actualizarea bazei de date/)
    expect(tab).toMatch(/\{s\.activ !== false && \(\n\s+<button onClick=\{\(\) => actiunePin\(s, 'seteaza'\)\}/)
    expect(tab).toMatch(/\{s\.qr_pin && \(s\.activ !== false \|\| s\.qr_pin_active\) && \(/)
    expect(tab).toMatch(/if \(!PIN_NOU\.test\(pin\)\) \{ showToast\?\.\('PIN-ul are exact 6 cifre', 'error'\); return \}/)
    expect(tab).not.toMatch(/\{4,6\}/)
  })
  it('regula PIN = telefonul NU e în cod (convenție de birou)', () => {
    expect(tab).not.toMatch(/telefon/)
  })
})

describe('sursa helper-ului', () => {
  it('fără UPDATE direct pe employees și fără coloane personale în afara celor PIN', () => {
    const s = readFileSync(new URL('./pinQrDrept.js', import.meta.url), 'utf8')
    expect(s).not.toMatch(/from\(\s*'employees'\s*\)/)
    expect(s).not.toMatch(/\b(cnp|iban|telefon|adresa|observatii_hr|data_nasterii)\b/)
  })
})
