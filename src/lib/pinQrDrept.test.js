// Testele helper-ului PIN-uri QR (src/lib/pinQrDrept.js): regula de cont, lista prin RPC (keyset până la pagina goală), scrierea și clasificarea
// răspunsurilor (L05 / L18), textele. Așteptatul e scris de mână din cerere (L25); clientul e un fals tip PostgREST care înregistrează cererile.
// Paritatea regulii cu BD (fn_pin_qr_drept) și a formatului PIN-ului cu regex-ul din BD: scripts/pglite/test_logistica_pin_qr_local.mjs, secțiunea 3.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dreptPinQr, incarcaPinuri, scriePin, clasificaEroare, mesajScriere, PIN_NOU, CHEIE_PIN_QR, RPC_LISTA, RPC_SCRIE, COLOANE_LISTA } from './pinQrDrept.js'

// client fals: rpc(nume, args) → constructor cu select / order / limit / gt, rezolvat la await cu răspunsul dat de `raspunde(cerere)`
function clientFals(raspunde) {
  const cereri = []
  return {
    cereri,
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

describe('sursa helper-ului', () => {
  it('fără UPDATE direct pe employees și fără coloane personale în afara celor PIN', () => {
    const s = readFileSync(new URL('./pinQrDrept.js', import.meta.url), 'utf8')
    expect(s).not.toMatch(/from\(\s*'employees'\s*\)/)
    expect(s).not.toMatch(/\b(cnp|iban|telefon|adresa|observatii_hr|data_nasterii)\b/)
  })
})
