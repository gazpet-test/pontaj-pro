// Test de ecran pentru Administrator › 💬 WhatsApp: componenta REALĂ în jsdom, cu clientul Supabase FALS din restDecontat.testutil.jsx și RPC-uri cu
// promisiuni CONTROLATE (review #1306 r1 P1): rezultatul unei rezolvări nu se pierde când lista se reîncarcă între timp (rândul e demontat), iar două
// rezolvări concurente își primesc fiecare mesajul și recitirea. Date sintetice. Fără jsdom suita PICĂ explicit (domObligatoriu).
import { afterEach, it, expect, vi } from 'vitest'
const ref = vi.hoisted(() => ({ client: null }))
vi.mock('./lib/supabase.js', () => ({ supabase: { from: (...a) => ref.client.from(...a), rpc: (...a) => ref.client.rpc(...a) } }))
import AdministratorWhatsApp from './AdministratorWhatsApp.jsx'
import { clientFals, domObligatoriu, monteaza, curataTot, amana } from './restDecontat/restDecontat.testutil.jsx'

afterEach(() => { curataTot(); ref.client = null })

const FIR = { id: 1, contact_id: 1, employee_id: 10, eticheta_wa: 'Contact Unu', contact_activ: true, cont: 'asistent', tema: 'Avizul de test', stare: 'asteapta',
  intrebare_deschisa: 'Ai primit avizul?', intrebare_la: '2026-12-01T08:00:00Z', termen_revenire: '2026-12-05T08:00:00Z', termen_depasit: true, asteapta_de_mult: true,
  trimiteri_incerte: 2, trimiteri_in_curs: 0, trimiteri_lacat_expirat: 0, mesaje_neprelucrate: 0, colectare_reusita_la: null, colectare_gol_la: null }
const T = (id, extra = {}) => ({ id, cont: 'asistent', contact_id: 1, fir_id: 1, stare: 'incert', rezultat: 'SENT_PENDING', text: `mesajul ${id}`, lacat_de: null,
  creat_la: '2026-12-06T08:00:00Z', actualizat_la: '2026-12-06T08:05:00Z', ...extra })

function scena(trimiteri) {
  const tabele = { v_wa_fire_rezumat: [FIR], wa_trimiteri: trimiteri, wa_contacte: [{ id: 1, employee_id: 10, eticheta_wa: 'Contact Unu', activ: true }], employees: [{ id: 10, name: 'TEST ANGAJAT' }] }
  const asteptari = []
  const f = clientFals({ tabele, rpc: (fn, args) => { const a = amana(); asteptari.push({ fn, args, ...a }); return a.p } })
  // clientul fals nu are abortSignal: îl adăugăm (no-op) pe lanțul de interogare
  const from = f.client.from
  f.client.from = t => { const q = from(t); const sel = q.select; q.select = (...a) => { sel(...a); return q }; q.abortSignal = () => q; return q }
  ref.client = f.client
  return { tabele, asteptari, f }
}

async function alegeSiSalveaza(u, idx, stare, nota) {
  const deschide = u.butoane().filter(b => b.textContent.includes('Am verificat conversația'))[idx]
  await u.apasa(deschide)
  const radio = [...u.d.querySelectorAll(`input[type=radio][value=${stare}]`)].at(-1)
  await u.bifa(radio)
  await u.scrie([...u.d.querySelectorAll('textarea[aria-label="Ce ai verificat"]')].at(-1), nota)
  await u.apasa(u.buton('Salvează rezolvarea'))
}

domObligatoriu('Administrator › 💬 WhatsApp (jsdom + react-dom)', () => {
  it('rezultatul rezolvării ajunge pe ecran și declanșează recitirea, deși lista s-a reîncărcat între timp (rândul demontat)', async () => {
    const s = scena([T(7)])
    const u = await monteaza(<AdministratorWhatsApp profile={{ id: 'o', is_owner: true }} />)
    await u.pana(() => u.text().includes('mesajul 7'))
    await alegeSiSalveaza(u, 0, 'sent', 'am văzut bifa dublă')
    expect(s.asteptari.length).toBe(1)
    expect(s.asteptari[0].args).toEqual({ p_id: 7, p_stare: 'sent', p_nota: 'am văzut bifa dublă' })
    expect(u.buton('Se salvează…').disabled).toBe(true)
    // owner-ul apasă „Reîmprospătează” cât RPC-ul e în curs: lista se recitește (trimiterea e încă incertă), rândul se remontează
    const cereriInainte = s.f.st.cereri.filter(c => c.tabel === 'wa_trimiteri').length
    await u.apasa(u.buton('Reîmprospătează'))
    await u.pana(() => s.f.st.cereri.filter(c => c.tabel === 'wa_trimiteri').length > cereriInainte)
    // serverul confirmă abia acum; în BD trimiterea devine sent
    s.tabele.wa_trimiteri = [T(7, { stare: 'sent' })]
    const cereriDupaReincarcare = s.f.st.cereri.filter(c => c.tabel === 'wa_trimiteri').length
    await u.act(async () => { s.asteptari[0].res({ data: { ok: true, id: 7, stare: 'sent' }, error: null }) })
    await u.pana(() => u.text().includes('Marcată ca trimisă'))
    await u.pana(() => s.f.st.cereri.filter(c => c.tabel === 'wa_trimiteri').length > cereriDupaReincarcare)   // recitirea DUPĂ rezultat
    await u.pana(() => !u.text().includes('mesajul 7'))
    expect(u.text()).toContain('Contact Unu')
  })

  it('două rezolvări concurente: a doua termină prima, reîncarcă lista; prima își păstrează rezultatul și recitirea', async () => {
    const s = scena([T(7), T(8)])
    const u = await monteaza(<AdministratorWhatsApp profile={{ id: 'o', is_owner: true }} />)
    await u.pana(() => u.text().includes('mesajul 8'))
    await alegeSiSalveaza(u, 0, 'sent', 'bifa la 7')
    await alegeSiSalveaza(u, 0, 'failed', 'nu apare 8')   // primul buton „Am verificat” rămas e al lui 8
    expect(s.asteptari.map(a => a.args.p_id)).toEqual([7, 8])
    s.tabele.wa_trimiteri = [T(7)]
    await u.act(async () => { s.asteptari[1].res({ data: { ok: true, id: 8, stare: 'failed' }, error: null }) })
    await u.pana(() => u.text().includes('Marcată ca netrimisă') && !u.text().includes('mesajul 8'))
    s.tabele.wa_trimiteri = []
    await u.act(async () => { s.asteptari[0].res({ data: { ok: true, id: 7, stare: 'sent' }, error: null }) })
    await u.pana(() => u.text().includes('Marcată ca trimisă') && !u.text().includes('mesajul 7'))
  })

  it('răspuns de rețea necunoscut: mesaj „necunoscut” + recitire, fără reîncercare automată', async () => {
    const s = scena([T(7)])
    const u = await monteaza(<AdministratorWhatsApp profile={{ id: 'o', is_owner: true }} />)
    await u.pana(() => u.text().includes('mesajul 7'))
    await alegeSiSalveaza(u, 0, 'failed', 'verificat')
    const n = s.f.st.cereri.filter(c => c.tabel === 'wa_trimiteri').length
    await u.act(async () => { s.asteptari[0].res({ data: null, error: { message: 'Failed to fetch' } }) })
    await u.pana(() => u.text().includes('Rezultat necunoscut'))
    await u.pana(() => s.f.st.cereri.filter(c => c.tabel === 'wa_trimiteri').length > n)
    expect(s.asteptari.length).toBe(1)
  })

  it('două rezultate sosite în ACELAȘI act (necunoscut + succes): ambele mesaje rămân pe ecran, închise individual (r2 P1)', async () => {
    const s = scena([T(7), T(8)])
    const u = await monteaza(<AdministratorWhatsApp profile={{ id: 'o', is_owner: true }} />)
    await u.pana(() => u.text().includes('mesajul 8'))
    await alegeSiSalveaza(u, 0, 'sent', 'bifa la 7')
    await alegeSiSalveaza(u, 0, 'failed', 'nu apare 8')
    await u.act(async () => {
      s.asteptari[0].res({ data: null, error: { message: 'Failed to fetch' } })
      s.asteptari[1].res({ data: { ok: true, id: 8, stare: 'failed' }, error: null })
    })
    await u.pana(() => u.text().includes('Rezultat necunoscut') && u.text().includes('Marcată ca netrimisă'))
    const mesaje = () => [...u.d.querySelectorAll('[role=status]')].map(e => e.textContent)
    expect(mesaje().filter(m => /Rezultat necunoscut|Marcată ca netrimisă/.test(m)).length).toBe(2)
    await u.apasa([...u.d.querySelectorAll('button[aria-label="Închide mesajul"]')][1])
    expect(u.text()).toContain('Rezultat necunoscut'); expect(u.text()).not.toContain('Marcată ca netrimisă')
  })

  it('rezultat necunoscut urmat de eroare la recitire: nicio afirmație că starea a fost recitită (r2 P2)', async () => {
    const s = scena([T(7)])
    const u = await monteaza(<AdministratorWhatsApp profile={{ id: 'o', is_owner: true }} />)
    await u.pana(() => u.text().includes('mesajul 7'))
    await alegeSiSalveaza(u, 0, 'failed', 'verificat')
    // recitirea de după rezultat pică
    const orig = s.f.client.from
    s.f.client.from = t => { const q = orig(t); if (t === 'wa_trimiteri') { q.then = (res, rej) => Promise.resolve({ data: null, error: { message: 'Failed to fetch' } }).then(res, rej) } return q }
    await u.act(async () => { s.asteptari[0].res({ data: null, error: { message: 'Failed to fetch' } }) })
    await u.pana(() => u.text().includes('nu a putut fi încărcată') && u.text().includes('Rezultat necunoscut'))
    expect(u.text()).not.toMatch(/[Aa]m recitit/)
    expect(u.text()).toContain('Verifică starea după reîncărcarea listei')
  })

  it('eroare de citire: mesaj controlat (nu textul serverului), nimic afișat ca actual', async () => {
    const s = scena([T(7)])
    s.f.client.from = (orig => t => { const q = orig(t); if (t === 'wa_trimiteri') { q.then = (res, rej) => Promise.resolve({ data: null, error: { code: 'XX000', message: 'detaliu intern al serverului' } }).then(res, rej) } return q })(s.f.client.from)
    const u = await monteaza(<AdministratorWhatsApp profile={{ id: 'o', is_owner: true }} />)
    await u.pana(() => u.text().includes('nu a putut fi încărcată'))
    expect(u.text()).not.toContain('detaliu intern'); expect(u.text()).not.toContain('mesajul 7'); expect(u.text()).not.toContain('Avizul de test')
  })
})
