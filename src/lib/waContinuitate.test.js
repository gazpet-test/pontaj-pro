import { describe, expect, it } from 'vitest'
import { cereAtentie, golActiv, filtreazaFire, grupeazaPePersoana, metrici, valideazaRezolvare, clasificaRezolvare, rezolvaTrimitere, creeazaControlerRezolvari, lipsaMigrare, COLOANE_CONTACTE, COLOANE_FIRE } from './waContinuitate.js'

// date sintetice (fără persoane / numere reale)
const f = (id, extra = {}) => ({ id, contact_id: 1, employee_id: 10, eticheta_wa: 'Contact Unu', cont: 'asistent', tema: `Tema ${id}`, stare: 'deschis', termen_depasit: false,
  asteapta_de_mult: false, trimiteri_incerte: 0, trimiteri_in_curs: 0, trimiteri_lacat_expirat: 0, mesaje_neprelucrate: 0, colectare_reusita_la: null, colectare_gol_la: null, ...extra })

describe('WhatsApp › logica paginii', () => {
  it('golul la colectare e activ doar dacă e după ultima reușită', () => {
    expect(golActiv(f(1))).toBe(false)
    expect(golActiv(f(1, { colectare_gol_la: '2026-12-07T10:00:00Z' }))).toBe(true)
    expect(golActiv(f(1, { colectare_gol_la: '2026-12-07T10:00:00Z', colectare_reusita_la: '2026-12-07T09:00:00Z' }))).toBe(true)
    expect(golActiv(f(1, { colectare_gol_la: '2026-12-07T10:00:00Z', colectare_reusita_la: '2026-12-07T11:00:00Z' }))).toBe(false)
  })
  it('„cere atenție” = steagurile vederii (nu recalculate) + golul', () => {
    expect(cereAtentie(f(1))).toBe(false)
    expect(cereAtentie(f(1, { termen_depasit: true }))).toBe(true)
    expect(cereAtentie(f(1, { asteapta_de_mult: true }))).toBe(true)
    expect(cereAtentie(f(1, { trimiteri_incerte: '2' }))).toBe(true)      // bigint poate veni ca text
    expect(cereAtentie(f(1, { trimiteri_lacat_expirat: 1 }))).toBe(true)
    expect(cereAtentie(f(1, { termen_depasit: 'true' }))).toBe(false)     // doar booleanul adevărat, nu un text
    expect(cereAtentie(f(1, { termen_revenire: '2000-01-01T00:00:00Z' }))).toBe(false)   // termenul NU se recalculează în client (L19)
  })
  it('filtrează după cont, atenție, închise și text', () => {
    const fire = [f(1), f(2, { cont: 'owner' }), f(3, { stare: 'inchis' }), f(4, { termen_depasit: true, tema: 'Avizul DTAC' })]
    expect(filtreazaFire(fire).map(x => x.id)).toEqual([1, 2, 4])
    expect(filtreazaFire(fire, { inchise: true }).map(x => x.id)).toEqual([1, 2, 3, 4])
    expect(filtreazaFire(fire, { cont: 'owner' }).map(x => x.id)).toEqual([2])
    expect(filtreazaFire(fire, { doarAtentie: true }).map(x => x.id)).toEqual([4])
    expect(filtreazaFire(fire, { cauta: '  dtac ' }).map(x => x.id)).toEqual([4])
    expect(filtreazaFire(fire, { cauta: 'popescu' }, { 10: 'POPESCU ION' }).map(x => x.id)).toEqual([1, 2, 4])
    expect(filtreazaFire(null)).toEqual([])
  })
  it('grupează pe persoană; persoana cu ceva de urmărit prima; firele cu atenție primele', () => {
    const fire = [f(1, { employee_id: 10 }), f(2, { employee_id: 11, eticheta_wa: 'Contact Doi' }), f(3, { employee_id: 11, eticheta_wa: 'Contact Doi', termen_depasit: true })]
    const g = grupeazaPePersoana(fire, { 10: 'ALBU ANA', 11: 'ZAMFIR DAN' })
    expect(g.map(p => p.nume)).toEqual(['ZAMFIR DAN', 'ALBU ANA'])
    expect(g[0].fire.map(x => x.id)).toEqual([3, 2])
    expect(g[0].etichete).toEqual(['Contact Doi'])
    expect(grupeazaPePersoana([f(5, { employee_id: 99 })])[0].nume).toBe('Angajat #99')
  })
  it('metricile numără doar firele vii; golurile pe conversație (contact + cont)', () => {
    const fire = [f(1, { stare: 'asteapta', termen_depasit: true, colectare_gol_la: '2026-12-07T10:00:00Z' }), f(2, { colectare_gol_la: '2026-12-07T10:00:00Z' }), f(3, { stare: 'inchis', termen_depasit: true })]
    expect(metrici(fire, [{ id: 1 }, { id: 2 }])).toEqual({ deschise: 2, asteapta: 1, termene: 1, incerte: 2, goluri: 1 })
  })
  it('pagina nu cere numere de telefon', () => {
    expect(COLOANE_CONTACTE.split(',')).not.toContain('numar')
    expect(COLOANE_FIRE.split(',')).not.toContain('numar')
  })
})

describe('WhatsApp › rezolvarea unei trimiteri incerte', () => {
  it('validarea locală = regula RPC-ului', () => {
    expect(valideazaRezolvare({ stare: '', nota: 'x' })).toMatch(/Alege/)
    expect(valideazaRezolvare({ stare: 'incert', nota: 'x' })).toMatch(/Alege/)
    expect(valideazaRezolvare({ stare: 'sent', nota: '   ' })).toMatch(/obligatorie/)
    expect(valideazaRezolvare({ stare: 'failed', nota: 'x'.repeat(501) })).toMatch(/500/)
    expect(valideazaRezolvare({ stare: 'sent', nota: 'am văzut bifa dublă' })).toBe(null)
  })
  it('clasificarea răspunsului: doar ok cu starea cerută / refuz explicit sunt certe; rețeaua și răspunsul fără formă = necunoscut', () => {
    expect(clasificaRezolvare({ data: { ok: true, stare: 'sent' } }, 'sent').tip).toBe('ok')
    expect(clasificaRezolvare({ data: { ok: true, stare: 'failed' } }, 'failed').mesaj).toMatch(/netrimisă/)
    // succes incomplet / cu altă stare = NU e confirmare (r1 P2)
    expect(clasificaRezolvare({ data: { ok: true } }, 'failed').tip).toBe('necunoscut')
    expect(clasificaRezolvare({ data: { ok: true, stare: 'incert' } }, 'failed').tip).toBe('necunoscut')
    expect(clasificaRezolvare({ data: { ok: true, stare: 'sent' } }, 'failed').tip).toBe('necunoscut')
    expect(clasificaRezolvare({ data: { ok: true, stare: 'sent' } }).tip).toBe('necunoscut')
    expect(clasificaRezolvare({ data: { ok: false, cod: 'STARE_INVALIDA', stare: 'sent' } }).tip).toBe('deja')
    expect(clasificaRezolvare({ data: { ok: false, cod: 'STARE_INVALIDA', stare: '<b>x</b>' } }).mesaj).toMatch(/acum: \?/)
    expect(clasificaRezolvare({ data: { ok: false, cod: 'JURNAL_INCOMPATIBIL', mesaj: 'detaliu intern' } })).toEqual({ tip: 'refuz', mesaj: expect.stringMatching(/incompatibil/) })
    expect(clasificaRezolvare({ data: { ok: false, cod: 'ALTCEVA', mesaj: 'detaliu intern' } }).mesaj).not.toMatch(/detaliu intern/)   // textul serverului nu ajunge în UI
    expect(clasificaRezolvare({ error: { code: '42501', message: 'doar owner' } }).tip).toBe('drept')
    expect(clasificaRezolvare({ error: { message: 'Failed to fetch' } }).tip).toBe('necunoscut')
    expect(clasificaRezolvare({ error: { code: '57014', message: 'timeout' } }).tip).toBe('necunoscut')
    expect(clasificaRezolvare({ data: null }).tip).toBe('necunoscut')
    expect(clasificaRezolvare({ data: { ok: 'true' } }).tip).toBe('necunoscut')
    expect(clasificaRezolvare().tip).toBe('necunoscut')
  })
  it('apelul: validare înaintea rețelei, parametrii exacți, excepția clientului = necunoscut', async () => {
    const apeluri = []
    const client = { rpc: async (fn, p) => { apeluri.push([fn, p]); return { data: { ok: true, stare: p.p_stare }, error: null } } }
    expect((await rezolvaTrimitere(client, { id: 7, stare: 'sent', nota: '' })).tip).toBe('invalid')
    expect(apeluri).toEqual([])
    expect((await rezolvaTrimitere(client, { id: 7, stare: 'failed', nota: '  nu apare în conversație  ' })).tip).toBe('ok')
    expect(apeluri).toEqual([['wa_owner_trimitere_rezolva', { p_id: 7, p_stare: 'failed', p_nota: 'nu apare în conversație' }]])
    const rau = { rpc: async () => { throw new TypeError('Failed to fetch') } }
    expect((await rezolvaTrimitere(rau, { id: 7, stare: 'sent', nota: 'x' })).tip).toBe('necunoscut')
  })
  it('controlerul: rezultatul ajunge la părinte chiar dacă lista s-a reîncărcat între timp; două acțiuni concurente; dublu-click ignorat (r1 P1)', async () => {
    const rpc = []   // promisiuni controlate: fiecare apel RPC așteaptă până îl rezolvă testul
    const client = { rpc: (fn, p) => new Promise(res => rpc.push({ p, res })) }
    const rezultate = [], schimbari = []
    const c = creeazaControlerRezolvari({ client, laRezultat: r => rezultate.push(r), laSchimbare: s => schimbari.push([...s]) })
    const a = c.rezolva({ id: 1, eticheta: 'A', stare: 'sent', nota: 'bifa dubla' })
    const b = c.rezolva({ id: 2, eticheta: 'B', stare: 'failed', nota: 'nu apare' })
    expect(await c.rezolva({ id: 1, eticheta: 'A', stare: 'sent', nota: 'din nou' })).toBe(null)     // a doua apăsare cât prima rulează: ignorată
    await Promise.resolve()
    expect(rpc.length).toBe(2); expect([...c.inCurs()].sort()).toEqual([1, 2])
    // „reîncărcarea” paginii nu atinge controlerul (trăiește în părinte); B termină primul, apoi A
    rpc[1].res({ data: { ok: true, stare: 'failed' }, error: null }); await b
    expect(rezultate.map(r => [r.id, r.tip])).toEqual([[2, 'ok']])
    rpc[0].res({ data: { ok: true, stare: 'sent' }, error: null }); await a
    expect(rezultate.map(r => [r.id, r.tip, r.eticheta])).toEqual([[2, 'ok', 'B'], [1, 'ok', 'A']])   // rezultatul lui A NU s-a pierdut
    expect([...c.inCurs()]).toEqual([]); expect(schimbari.at(-1)).toEqual([])
    // rezultat necunoscut (excepție de rețea) tot ajunge la părinte (→ recitire)
    const c2 = creeazaControlerRezolvari({ client: { rpc: async () => { throw new TypeError('Failed to fetch') } }, laRezultat: r => rezultate.push(r) })
    expect((await c2.rezolva({ id: 3, eticheta: 'C', stare: 'sent', nota: 'x' })).tip).toBe('necunoscut')
    // după ieșirea din pagină: rezultatele întârziate sunt ignorate
    const rpc3 = []; const vazute = []
    const c3 = creeazaControlerRezolvari({ client: { rpc: () => new Promise(res => rpc3.push(res)) }, laRezultat: r => vazute.push(r) })
    const p3 = c3.rezolva({ id: 4, eticheta: 'D', stare: 'sent', nota: 'x' }); await Promise.resolve()
    c3.inchide(); rpc3[0]({ data: { ok: true, stare: 'sent' } }); expect(await p3).toBe(null); expect(vazute).toEqual([])
    // validarea locală eșuată: rezultat „invalid”, fără RPC
    const c4 = creeazaControlerRezolvari({ client: { rpc: () => { throw new Error('nu trebuie chemat') } }, laRezultat: r => vazute.push(r) })
    expect((await c4.rezolva({ id: 5, eticheta: 'E', stare: '', nota: '' })).tip).toBe('invalid')
  })
  it('migrarea lipsă se recunoaște distinct de o eroare de citire', () => {
    expect(lipsaMigrare({ code: '42P01', message: 'relation "public.v_wa_fire_rezumat" does not exist' })).toBe(true)
    expect(lipsaMigrare({ code: 'PGRST205', message: "Could not find the table 'public.wa_trimiteri' in the schema cache" })).toBe(true)
    expect(lipsaMigrare({ code: '42501', message: 'permission denied for table wa_fire' })).toBe(false)
    expect(lipsaMigrare({ message: 'Failed to fetch' })).toBe(false)
  })
})
