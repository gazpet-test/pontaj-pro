// Test de ecran (jsdom + react-dom) pentru formularele portalului angajatului, pe traseul REAL clic -> componentă -> registru -> RPC
// (Jakarinos r2 P1-1: un clic nu e o confirmare). Clientul e fals (doar rpc), registrul = un localStorage în memorie, lacătul = o coadă
// FIFO cu semantica Web Locks. Fără jsdom suita PICĂ explicit (domObligatoriu), ca restul testelor de ecran.
import { afterEach, it, expect, vi } from 'vitest'
import PortalObservatii from './PortalObservatii.jsx'
import PortalConcediu from './PortalConcediu.jsx'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'
import { citesteRegistru, trimiteIntentie, intentiePastrata } from './portalLogica.js'

afterEach(() => { curataTot() })

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m } }
const lacate = () => { let coada = Promise.resolve(); return { request: (_n, _o, fn) => { const p = coada.then(() => fn()); coada = p.catch(() => {}); return p } } }
// clientul fals: răspunsurile RPC pe nume de funcție; apelurile se rețin
function clientFals(raspunsuri) {
  const apeluri = []
  return { apeluri, client: { rpc: async (f, args) => { apeluri.push([f, args]); const r = raspunsuri[f]; return typeof r === 'function' ? r(args) : (r || { data: null, error: { message: 'necunoscut' }, status: 404 }) } } }
}
const ok = data => ({ data, error: null, status: 200 })

domObligatoriu('Portal angajat - formularele (jsdom + react-dom)', () => {
  it('Observații: clicul trimite o dată; o a doua observație IDENTICĂ (alt tab) pleacă doar după confirmarea explicită', async () => {
    const storage = mem(), locks = lacate()
    let id = 0
    const f = clientFals({ fn_portal_observatie_lista: ok([]), fn_portal_observatie_depune: () => ok({ id: ++id, stare: 'trimisa', deja: false }) })
    const deschide = async () => {
      const u = await monteaza(<PortalObservatii client={f.client} uid="u-test" storage={storage} locks={locks} onBack={() => {}} />)
      const sel = u.d.querySelector('select'), txt = u.d.querySelector('textarea')
      await u.scrie(sel, 'zi_nepontata'); await u.scrie(txt, 'Ieri am lucrat pana seara')
      return u
    }
    const depuneri = () => f.apeluri.filter(a => a[0] === 'fn_portal_observatie_depune')
    let u = await deschide()
    await u.apasa(u.buton('Trimite la HR'))
    await u.pana(() => u.text().includes('Observația a fost trimisă la HR.'))
    expect(depuneri().length).toBe(1)
    expect(depuneri()[0][1]).toMatchObject({ p_tip: 'zi_nepontata', p_text: 'Ieri am lucrat pana seara', p_poza: null })
    // „tabul B”: aceeași observație completată din nou; clicul NU e confirmare
    curataTot()
    u = await deschide()
    const confirma = vi.fn(() => false)
    u.j.window.confirm = confirma
    await u.apasa(u.buton('Trimite la HR'))
    expect(confirma).toHaveBeenCalledTimes(1)
    expect(confirma.mock.calls[0][0]).toMatch(/exact această observație/)
    expect(depuneri().length).toBe(1)
    // omul confirmă explicit: abia acum a doua observație, cu cheie nouă
    confirma.mockImplementation(() => true)
    await u.apasa(u.buton('Trimite la HR'))
    await u.pana(() => depuneri().length === 2)
    expect(depuneri()[1][1].p_cheie).not.toBe(depuneri()[0][1].p_cheie)
    expect(citesteRegistru(storage, 'u-test', 'observatie').finalizate.length).toBe(2)
  })

  it('Observații: rezultat necunoscut -> „Retrimite” trimite ACEEAȘI cheie, fără confirmare', async () => {
    const storage = mem(), locks = lacate()
    let pas = 0
    const f = clientFals({ fn_portal_observatie_lista: ok([]),
      fn_portal_observatie_depune: () => (++pas === 1 ? { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 } : ok({ id: 7, stare: 'trimisa', deja: true })) })
    const u = await monteaza(<PortalObservatii client={f.client} uid="u-test" storage={storage} locks={locks} onBack={() => {}} />)
    await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'x')
    await u.apasa(u.buton('Trimite la HR'))
    await u.pana(() => u.text().includes('Nu știm dacă observația a ajuns'))
    const confirma = vi.fn(() => true); u.j.window.confirm = confirma
    await u.apasa(u.buton('Retrimite aceeași observație'))
    await u.pana(() => u.text().includes('ajunsese deja; nu s-a dublat'))
    const d = f.apeluri.filter(a => a[0] === 'fn_portal_observatie_depune')
    expect(d.length).toBe(2)
    expect(d[1][1].p_cheie).toBe(d[0][1].p_cheie)
    expect(confirma).not.toHaveBeenCalled()
  })

  // r3 P2: un localStorage care poate refuza scrierile la comandă (ex. QuotaExceededError)
  const memBlocabil = () => { const st = mem(), set = st.setItem; st.blocat = false; st.setItem = (k, v) => { if (st.blocat) throw new Error('QuotaExceededError'); set(k, v) }; return st }
  const RETEA = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }

  it('Observații: renunțarea care nu se poate salva NU deblochează formularul (intenția rămâne, mesaj clar)', async () => {
    const storage = memBlocabil(), locks = lacate()
    const f = clientFals({ fn_portal_observatie_lista: ok([]), fn_portal_observatie_depune: RETEA })
    const u = await monteaza(<PortalObservatii client={f.client} uid="u-test" storage={storage} locks={locks} onBack={() => {}} />)
    await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'x')
    await u.apasa(u.buton('Trimite la HR'))
    await u.pana(() => u.text().includes('Nu știm dacă observația a ajuns'))
    storage.blocat = true
    u.j.window.confirm = vi.fn(() => true)
    await u.apasa(u.buton('Renunț la această observație'))
    await u.pana(() => u.text().includes('Renunțarea nu s-a putut salva'))
    expect(u.text()).toContain('Retrimite aceeași observație')
    expect(u.text()).toContain('Renunț la această observație')
    expect(u.d.querySelector('textarea').disabled).toBe(true)
    expect(citesteRegistru(storage, 'u-test', 'observatie').in_zbor).not.toBe(null)
  })

  it('Concediu: renunțarea care nu se poate salva NU deblochează formularul (intenția rămâne, mesaj clar)', async () => {
    const storage = memBlocabil(), locks = lacate()
    const f = clientFals({
      fn_portal_concediu_sold: ok([{ an: 2026, drept_zile: 21, zile_luate: 3, zile_in_curs: 0, zile_ramase: 18 }]),
      fn_portal_concediu_lista: ok([]), fn_portal_concediu_depune: RETEA,
    })
    const u = await monteaza(<PortalConcediu client={f.client} uid="u-test" storage={storage} locks={locks} onBack={() => {}} />)
    await u.apasa(u.buton('Cerere nouă de concediu'))
    const zi = n => u.butoane().find(b => b.textContent === String(n) && !b.disabled)
    await u.apasa(zi(10)); await u.apasa(zi(12))
    await u.apasa(u.buton('Trimite cererea'))
    await u.pana(() => u.text().includes('Nu știm dacă cererea a ajuns'))
    storage.blocat = true
    u.j.window.confirm = vi.fn(() => true)
    await u.apasa(u.buton('Renunț la această cerere'))
    await u.pana(() => u.text().includes('Renunțarea nu s-a putut salva'))
    expect(u.text()).toContain('Retrimite aceeași cerere')
    expect(citesteRegistru(storage, 'u-test', 'concediu').in_zbor).not.toBe(null)
  })

  it('Observații (r6 P1): „Renunț” după pierderea registrului păstrează evidența; aceeași observație cere apoi confirmare', async () => {
    const storage = mem(), locks = lacate()
    let pas = 0
    const f = clientFals({ fn_portal_observatie_lista: ok([]),
      fn_portal_observatie_depune: () => (++pas === 1 ? RETEA : ok({ id: 5, stare: 'trimisa', deja: false })) })
    const u = await monteaza(<PortalObservatii client={f.client} uid="u-test" storage={storage} locks={locks} onBack={() => {}} />)
    await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'x')
    await u.apasa(u.buton('Trimite la HR'))
    await u.pana(() => u.text().includes('Nu știm dacă observația a ajuns'))
    const k1 = f.apeluri.find(a => a[0] === 'fn_portal_observatie_depune')[1].p_cheie
    storage.m.clear()                                                    // registrul se pierde; ecranul ține intenția în memorie
    const confirma = vi.fn(() => true); u.j.window.confirm = confirma
    await u.apasa(u.buton('Renunț la această observație'))
    await u.pana(() => !u.text().includes('Renunț la această observație'))
    expect(citesteRegistru(storage, 'u-test', 'observatie').recuperate.map(x => x.cheie)).toEqual([k1])
    // aceeași observație din nou: confirmarea e cerută; refuzul nu trimite nimic
    confirma.mockReset(); confirma.mockImplementation(() => false)
    await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'x')
    await u.apasa(u.buton('Trimite la HR'))
    expect(confirma).toHaveBeenCalledTimes(1)
    expect(f.apeluri.filter(a => a[0] === 'fn_portal_observatie_depune').length).toBe(1)
  })

  it('Observații (r7 P1-2): serverul primește, dar evidența locală nu se poate salva -> intenția rămâne, mesaj distinct, Retrimite cu aceeași cheie', async () => {
    const storage = memBlocabil(), locks = lacate()
    let pas = 0
    const f = clientFals({ fn_portal_observatie_lista: ok([]),
      fn_portal_observatie_depune: () => { if (++pas === 1) storage.blocat = true; return ok({ id: 4, stare: 'trimisa', deja: pas > 1 }) } })
    const u = await monteaza(<PortalObservatii client={f.client} uid="u-test" storage={storage} locks={locks} onBack={() => {}} />)
    await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'x')
    await u.apasa(u.buton('Trimite la HR'))
    await u.pana(() => u.text().includes('a ajuns, dar telefonul nu a putut salva'))
    expect(u.text()).toContain('Retrimite aceeași observație')
    // r8 P1: „Înapoi” (formularul demontat) și redeschidere: intenția nesalvată revine din depozitul paginii
    curataTot()
    const u2 = await monteaza(<PortalObservatii client={f.client} uid="u-test" storage={storage} locks={locks} onBack={() => {}} />)
    expect(u2.text()).toContain('Retrimite aceeași observație')
    expect(u2.text()).toContain('a ajuns, dar telefonul nu a putut salva')
    // r8 P2: rezultatul era deja dovedit -> „Retrimite” doar salvează local, fără al doilea apel la server
    storage.blocat = false
    await u2.apasa(u2.buton('Retrimite aceeași observație'))
    await u2.pana(() => u2.text().includes('Observația a fost trimisă la HR.'))
    const d = f.apeluri.filter(a => a[0] === 'fn_portal_observatie_depune')
    expect(d.length).toBe(1)
    expect(citesteRegistru(storage, 'u-test', 'observatie').finalizate.map(x => x.cheie)).toEqual([d[0][1].p_cheie])
    // după salvare, o nouă deschidere nu mai arată intenția
    curataTot()
    const u3 = await monteaza(<PortalObservatii client={f.client} uid="u-test" storage={storage} locks={locks} onBack={() => {}} />)
    expect(u3.text()).not.toContain('Retrimite aceeași observație')
  })

  // r9 P1: pagina redeschisă recuperează intenția din registru; registrul se deteriorează, renunțarea nu se poate salva, „Înapoi” + redeschidere
  // -> intenția e tot pe ecran (ambele formulare)
  async function recuperataDupaRenuntareNesalvata(formular, Componenta, raspunsuri, deschide, butonRenunt, butonRetrimite) {
    const baza = mem()
    await trimiteIntentie({ storage: baza, uid: 'u-test', formular, locks: lacate(), apel: async () => RETEA,
      continut: formular === 'observatie' ? { data: '2026-12-19', tip: 'alta', text: 'x' } : { start: '2027-03-08', sfarsit: '2027-03-12' } })
    const pagina = { blocat: false, getItem: k => baza.getItem(k), removeItem: k => baza.removeItem(k), setItem(k, v) { if (this.blocat) throw new Error('QuotaExceededError'); baza.setItem(k, v) } }
    const f = clientFals(raspunsuri)
    const u = await monteaza(<Componenta client={f.client} uid="u-test" storage={pagina} locks={lacate()} onBack={() => {}} />)
    await deschide(u)
    expect(u.text()).toContain(butonRetrimite)
    baza.setItem('gazpet.portal.intentie.u-test.' + formular, '{deteriorat')
    pagina.blocat = true
    u.j.window.confirm = vi.fn(() => true)
    await u.apasa(u.buton(butonRenunt))
    await u.pana(() => u.text().includes('Renunțarea nu s-a putut salva'))
    curataTot()                                                                     // „Înapoi”
    const u2 = await monteaza(<Componenta client={f.client} uid="u-test" storage={pagina} locks={lacate()} onBack={() => {}} />)
    await deschide(u2)
    expect(u2.text()).toContain(butonRetrimite)
    expect(f.apeluri.filter(a => /_depune$/.test(a[0])).length).toBe(0)
  }
  it('Observații (r9 P1): intenția recuperată rămâne pe ecran după renunțarea nesalvată și „Înapoi”', async () => {
    await recuperataDupaRenuntareNesalvata('observatie', PortalObservatii, { fn_portal_observatie_lista: ok([]) }, async () => {},
      'Renunț la această observație', 'Retrimite aceeași observație')
  })
  it('Concediu (r9 P1): intenția recuperată rămâne pe ecran după renunțarea nesalvată și „Înapoi”', async () => {
    await recuperataDupaRenuntareNesalvata('concediu', PortalConcediu,
      { fn_portal_concediu_sold: ok([{ an: 2026, drept_zile: 21, zile_luate: 3, zile_in_curs: 0, zile_ramase: 18 }]), fn_portal_concediu_lista: ok([]) },
      async u => { await u.pana(() => u.text().includes('Retrimite aceeași cerere')) }, 'Renunț la această cerere', 'Retrimite aceeași cerere')
  })

  // r10 P2: recuperarea doar la inițializare; o rerandare nu bagă în depozitul paginii intenția altui tab; „blocat” aduce intenția pe ecran
  const altTab = baza => ({ getItem: k => baza.getItem(k), setItem: (k, v) => baza.setItem(k, v), removeItem: k => baza.removeItem(k) })
  it('Observații (r10 P2): intenția pornită în alt tab DUPĂ deschidere nu blochează formularul după ce acel tab o lămurește', async () => {
    const baza = mem(), locks = lacate()
    let id = 0
    const f = clientFals({ fn_portal_observatie_lista: ok([]), fn_portal_observatie_depune: () => ok({ id: ++id, stare: 'trimisa', deja: false }) })
    const paginaB = altTab(baza)
    const u = await monteaza(<PortalObservatii client={f.client} uid="u-test" storage={paginaB} locks={locks} onBack={() => {}} />)
    // tabul A pornește K1 (rezultat necunoscut) după ce B s-a deschis
    const tabA = altTab(baza)
    const a = await trimiteIntentie({ storage: tabA, uid: 'u-test', formular: 'observatie', locks, apel: async () => RETEA, continut: { data: '2026-12-19', tip: 'alta', text: 'k1' } })
    // B rerandează (editări): nimic nu intră în depozitul lui B
    await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'y')
    // A lămurește K1
    expect((await trimiteIntentie({ storage: tabA, uid: 'u-test', formular: 'observatie', locks, peEcran: a.intentie, apel: async () => ok({ id: 99, deja: true }) })).stare).toBe('gata')
    // B trimite Y: pleacă (nu e blocat de o intenție deja lămurită)
    await u.apasa(u.buton('Trimite la HR'))
    await u.pana(() => u.text().includes('Observația a fost trimisă la HR.'))
    expect(f.apeluri.filter(x => x[0] === 'fn_portal_observatie_depune').map(x => x[1].p_text)).toEqual(['y'])
  })
  it('Observații (r10 P2): blocat de intenția în zbor a altui tab -> intenția vine pe ecran cu Retrimite / Renunț', async () => {
    const baza = mem(), locks = lacate()
    const f = clientFals({ fn_portal_observatie_lista: ok([]), fn_portal_observatie_depune: () => ok({ id: 7, stare: 'trimisa', deja: true }) })
    const u = await monteaza(<PortalObservatii client={f.client} uid="u-test" storage={altTab(baza)} locks={locks} onBack={() => {}} />)
    await trimiteIntentie({ storage: altTab(baza), uid: 'u-test', formular: 'observatie', locks, apel: async () => RETEA, continut: { data: '2026-12-19', tip: 'alta', text: 'k1' } })
    await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'y')
    await u.apasa(u.buton('Trimite la HR'))
    await u.pana(() => u.text().includes('Retrimite aceeași observație'))
    expect(u.text()).toContain('Renunț la această observație')
    expect(u.d.querySelector('textarea').value).toBe('k1')
    expect(f.apeluri.filter(x => x[0] === 'fn_portal_observatie_depune').length).toBe(0)
  })
  it('Concediu (r10 P2): blocat de intenția în zbor a altui tab -> intenția vine pe ecran cu Retrimite / Renunț', async () => {
    const baza = mem(), locks = lacate()
    const f = clientFals({ fn_portal_concediu_sold: ok([{ an: 2026, drept_zile: 21, zile_luate: 3, zile_in_curs: 0, zile_ramase: 18 }]), fn_portal_concediu_lista: ok([]) })
    const u = await monteaza(<PortalConcediu client={f.client} uid="u-test" storage={altTab(baza)} locks={locks} onBack={() => {}} />)
    await u.apasa(u.buton('Cerere nouă de concediu'))
    await trimiteIntentie({ storage: altTab(baza), uid: 'u-test', formular: 'concediu', locks, apel: async () => RETEA, continut: { start: '2027-03-08', sfarsit: '2027-03-12' } })
    const zi = n => u.butoane().find(b => b.textContent === String(n) && !b.disabled)
    await u.apasa(zi(10)); await u.apasa(zi(12))
    await u.apasa(u.buton('Trimite cererea'))
    await u.pana(() => u.text().includes('Retrimite aceeași cerere'))
    expect(u.text()).toContain('Renunț la această cerere')
    expect(u.text()).toContain('08.03.2027')
    expect(f.apeluri.filter(x => x[0] === 'fn_portal_concediu_depune').length).toBe(0)
  })

  // r11 P1: intenția adoptată după „blocat” e reținută de pagină: registrul pierdut + „Înapoi” + redeschidere -> aceeași cheie
  async function blocatApoiPierdut(formular, Componenta, raspunsuri, pregateste, trimiteNou, butonRetrimite, fnDepune) {
    const baza = mem(), locks = lacate()
    const pagina = altTab(baza)
    const f = clientFals(raspunsuri)
    const u = await monteaza(<Componenta client={f.client} uid="u-test" storage={pagina} locks={locks} onBack={() => {}} />)
    await pregateste(u)
    const a = await trimiteIntentie({ storage: altTab(baza), uid: 'u-test', formular, locks, apel: async () => RETEA,
      continut: formular === 'observatie' ? { data: '2026-12-19', tip: 'alta', text: 'k1' } : { start: '2027-03-08', sfarsit: '2027-03-12' } })
    await trimiteNou(u)
    await u.pana(() => u.text().includes(butonRetrimite))
    baza.m.clear()                                                                    // registrul se pierde cât B afișează K1
    curataTot()                                                                       // „Înapoi”
    const u2 = await monteaza(<Componenta client={f.client} uid="u-test" storage={pagina} locks={locks} onBack={() => {}} />)
    await u2.pana(() => u2.text().includes(butonRetrimite))
    await u2.apasa(u2.buton(butonRetrimite))
    await u2.pana(() => f.apeluri.some(x => x[0] === fnDepune))
    const d = f.apeluri.filter(x => x[0] === fnDepune)
    expect(d.length).toBe(1); expect(d[0][1].p_cheie).toBe(a.intentie.cheie)
  }
  it('Observații (r11 P1): blocat -> registru pierdut -> Înapoi -> redeschidere -> aceeași cheie', async () => {
    await blocatApoiPierdut('observatie', PortalObservatii,
      { fn_portal_observatie_lista: ok([]), fn_portal_observatie_depune: () => ok({ id: 7, stare: 'trimisa', deja: true }) },
      async () => {},
      async u => { await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'y'); await u.apasa(u.buton('Trimite la HR')) },
      'Retrimite aceeași observație', 'fn_portal_observatie_depune')
  })
  it('Concediu (r11 P1): blocat -> registru pierdut -> Înapoi -> redeschidere -> aceeași cheie', async () => {
    await blocatApoiPierdut('concediu', PortalConcediu,
      { fn_portal_concediu_sold: ok([{ an: 2026, drept_zile: 21, zile_luate: 3, zile_in_curs: 0, zile_ramase: 18 }]), fn_portal_concediu_lista: ok([]),
        fn_portal_concediu_depune: a => ok({ id: 3, stare: 'depusa', versiune: 1, data_start: a.p_data_start, data_sfarsit: a.p_data_sfarsit, nr_zile_lucratoare: 5,
          destinatar_rol: 'hr', destinatar_nume: null, zile_ramase: 13, depasire: false, deja: true }) },
      async u => { await u.apasa(u.buton('Cerere nouă de concediu')) },
      async u => { const zi = n => u.butoane().find(b => b.textContent === String(n) && !b.disabled); await u.apasa(zi(10)); await u.apasa(zi(12)); await u.apasa(u.buton('Trimite cererea')) },
      'Retrimite aceeași cerere', 'fn_portal_concediu_depune')
  })

  // r12 P1: ecranul ține K1 (necunoscut); registrul se pierde; alt tab pornește K2; „Retrimite” K1 -> blocat de K2: K1 RĂMÂNE (ecran + depozit)
  async function blocatCuIntentiePeEcran(formular, Componenta, raspunsuri, pornesteK1, butonRetrimite, textK1) {
    const baza = mem(), locks = lacate()
    const pagina = altTab(baza)
    const f = clientFals(raspunsuri)
    const u = await monteaza(<Componenta client={f.client} uid="u-test" storage={pagina} locks={locks} onBack={() => {}} />)
    await pornesteK1(u)
    await u.pana(() => u.text().includes(butonRetrimite))
    const k1 = f.apeluri.filter(x => /_depune$/.test(x[0]))[0][1].p_cheie
    baza.m.clear()
    await trimiteIntentie({ storage: altTab(baza), uid: 'u-test', formular, locks, apel: async () => RETEA,
      continut: formular === 'observatie' ? { data: '2026-12-18', tip: 'alta', text: 'k2' } : { start: '2027-05-03', sfarsit: '2027-05-04' } })
    await u.apasa(u.buton(butonRetrimite))
    await u.pana(() => u.text().includes('altă fereastră'))
    expect(u.text()).toContain(textK1)
    expect(u.text()).not.toMatch(/k2|03.05.2027/)
    expect(intentiePastrata(pagina, 'u-test', formular).intentie.cheie).toBe(k1)
    curataTot()                                                                       // „Înapoi”
    const u2 = await monteaza(<Componenta client={f.client} uid="u-test" storage={pagina} locks={locks} onBack={() => {}} />)
    await u2.pana(() => u2.text().includes(butonRetrimite))
    expect(u2.text()).toContain(textK1)
  }
  it('Observații (r12 P1): blocarea de K2 nu înlocuiește K1 de pe ecran', async () => {
    await blocatCuIntentiePeEcran('observatie', PortalObservatii, { fn_portal_observatie_lista: ok([]), fn_portal_observatie_depune: RETEA },
      async u => { await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'mesaj K1'); await u.apasa(u.buton('Trimite la HR')) },
      'Retrimite aceeași observație', 'mesaj K1')
  })
  it('Concediu (r12 P1): blocarea de K2 nu înlocuiește K1 de pe ecran', async () => {
    await blocatCuIntentiePeEcran('concediu', PortalConcediu,
      { fn_portal_concediu_sold: ok([{ an: 2026, drept_zile: 21, zile_luate: 3, zile_in_curs: 0, zile_ramase: 18 }]), fn_portal_concediu_lista: ok([]), fn_portal_concediu_depune: RETEA },
      async u => { await u.apasa(u.buton('Cerere nouă de concediu')); const zi = n => u.butoane().find(b => b.textContent === String(n) && !b.disabled); await u.apasa(zi(10)); await u.apasa(zi(12)); await u.apasa(u.buton('Trimite cererea')) },
      'Retrimite aceeași cerere', `${String(10).padStart(2, '0')}.`)
  })

  // r4 P2: registrul deteriorat care nu se poate șterge -> formularul rămâne blocat cu mesaj, în ambele formulare
  const memCorupt = () => { const st = mem(); st.setItem('gazpet.portal.intentie.u-test.observatie', '{x'); st.setItem('gazpet.portal.intentie.u-test.concediu', '{x'); st.removeItem = () => { throw new Error('SecurityError') }; return st }
  it('Observații: registrul deteriorat care nu se poate șterge NU e prezentat ca rezolvat', async () => {
    const storage = memCorupt()
    const f = clientFals({ fn_portal_observatie_lista: ok([]) })
    const u = await monteaza(<PortalObservatii client={f.client} uid="u-test" storage={storage} locks={lacate()} onBack={() => {}} />)
    expect(u.text()).toContain('Registrul local al observației e deteriorat')
    u.j.window.confirm = vi.fn(() => true)
    await u.apasa(u.buton('Renunț la această observație'))
    await u.pana(() => u.text().includes('Renunțarea nu s-a putut salva'))
    expect(u.text()).toContain('Renunț la această observație')
    expect(f.apeluri.some(a => a[0] === 'fn_portal_observatie_depune')).toBe(false)
  })
  it('Concediu: registrul deteriorat care nu se poate șterge NU e prezentat ca rezolvat', async () => {
    const storage = memCorupt()
    const f = clientFals({ fn_portal_concediu_sold: ok([{ an: 2026, drept_zile: 21, zile_luate: 3, zile_in_curs: 0, zile_ramase: 18 }]), fn_portal_concediu_lista: ok([]) })
    const u = await monteaza(<PortalConcediu client={f.client} uid="u-test" storage={storage} locks={lacate()} onBack={() => {}} />)
    await u.pana(() => u.text().includes('Registrul local al cererii e deteriorat'))
    u.j.window.confirm = vi.fn(() => true)
    await u.apasa(u.buton('Renunț la această cerere'))
    await u.pana(() => u.text().includes('Renunțarea nu s-a putut salva'))
    expect(u.text()).toContain('Renunț la această cerere')
    expect(f.apeluri.some(a => a[0] === 'fn_portal_concediu_depune')).toBe(false)
  })

  it('Concediu: clicul trimite o dată; aceeași perioadă din nou (alt tab) cere confirmarea, refuzul ei nu trimite nimic', async () => {
    const storage = mem(), locks = lacate()
    let id = 0
    const f = clientFals({
      fn_portal_concediu_sold: ok([{ an: 2026, drept_zile: 21, zile_luate: 3, zile_in_curs: 0, zile_ramase: 18 }]),
      fn_portal_concediu_lista: ok([]),
      fn_portal_concediu_depune: a => ok({ id: ++id, stare: 'depusa', versiune: 1, data_start: a.p_data_start, data_sfarsit: a.p_data_sfarsit, nr_zile_lucratoare: 3,
        destinatar_rol: 'manager_proiect', destinatar_nume: 'MP TEST', zile_ramase: 15, depasire: false, deja: false }),
    })
    const depuneri = () => f.apeluri.filter(a => a[0] === 'fn_portal_concediu_depune')
    const alegePerioada = async u => {
      await u.apasa(u.buton('Cerere nouă de concediu'))
      const zi = n => u.butoane().find(b => b.textContent === String(n) && !b.disabled)
      await u.apasa(zi(10)); await u.apasa(zi(12))
    }
    let u = await monteaza(<PortalConcediu client={f.client} uid="u-test" storage={storage} locks={locks} onBack={() => {}} />)
    await alegePerioada(u)
    await u.apasa(u.buton('Trimite cererea'))
    await u.pana(() => u.text().includes('Cerere trimisă'))
    expect(depuneri().length).toBe(1)
    curataTot()
    u = await monteaza(<PortalConcediu client={f.client} uid="u-test" storage={storage} locks={locks} onBack={() => {}} />)
    await alegePerioada(u)
    const confirma = vi.fn(() => false); u.j.window.confirm = confirma
    await u.apasa(u.buton('Trimite cererea'))
    expect(confirma).toHaveBeenCalledTimes(1)
    expect(confirma.mock.calls[0][0]).toMatch(/exact aceste zile/)
    expect(depuneri().length).toBe(1)
  })
})
