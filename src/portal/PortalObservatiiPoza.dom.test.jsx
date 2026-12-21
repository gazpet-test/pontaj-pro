// Test de ecran (jsdom + react-dom): poza observației din portal se poate lua cu CAMERA („Fă poza”, input cu capture) sau DIN GALERIE
// („Din galerie”, input FĂRĂ capture; bug T1 21.12.2026: pe Android capture forțează camera). Ambele intrări duc în ACELAȘI flux
// (comprima -> incarcaPoza), o singură dată pe alegere. Ajutorul pozelor e înlocuit cu funcții-spion (fără canvas / rețea); fluxul lor real
// e acoperit în src/pozeUpload.dom.test.jsx și src/lib/pozeIncarcareComprima.test.js.
import { afterEach, beforeEach, it, expect, vi } from 'vitest'
import { domObligatoriu, monteaza, curataTot } from '../restDecontat/restDecontat.testutil.jsx'

const sp = vi.hoisted(() => ({ comprima: null, incarcaPoza: null }))
vi.mock('../lib/pozeIncarcare.js', async orig => ({ ...(await orig()), comprima: (...a) => sp.comprima(...a), incarcaPoza: (...a) => sp.incarcaPoza(...a) }))
import PortalObservatii from './PortalObservatii.jsx'

const P = '0f4c2a8e-1b2c-4d3e-8f90-123456789abc'
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const CAM = 'Poza observației', GAL = 'Poza observației din galerie'
const ok = data => ({ data, error: null, status: 200 })
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
const lacate = () => { let coada = Promise.resolve(); return { request: (_n, _o, fn) => { const p = coada.then(() => fn()); coada = p.catch(() => {}); return p } } }
function clientFals(rpc) {
  const apeluri = []
  return { apeluri, client: { rpc: async (f, a) => { apeluri.push([f, a]); const r = rpc[f]; return typeof r === 'function' ? r(a) : (r ?? { data: null, error: { message: 'necunoscut' }, status: 404 }) } } }
}
const BLOB = new Blob([new Uint8Array(64)], { type: 'image/jpeg' })
const fisier = (nume, tip = 'image/jpeg') => new File([new Uint8Array(10)], nume, { type: tip })
const deschide = async (rpc = {}) => {
  const f = clientFals({ fn_portal_observatie_lista: ok([]), ...rpc })
  const u = await monteaza(<PortalObservatii client={f.client} uid="u-t" storage={mem()} locks={lacate()} onBack={() => {}} />)
  return { u, f }
}
// starea comună a celor două intrări + a celor două butoane
const stare = u => ({
  cam: u.camp(CAM), gal: u.camp(GAL),
  bCam: u.butoane().find(b => b.textContent.includes('Fă poza')) || null,
  bGal: u.butoane().find(b => b.textContent.includes('Din galerie')) || null,
})

beforeEach(() => {
  sp.comprima = vi.fn(async () => BLOB)
  sp.incarcaPoza = vi.fn(async () => ({ stare: 'ok', poza_id: P, cale: `observatii/520/${P}.jpg` }))
})
afterEach(() => { curataTot() })

domObligatoriu('Portal observații - poza din cameră SAU din galerie (jsdom)', () => {
  it('două intrări de fișier: camera cu capture="environment", galeria FĂRĂ capture; ambele image/*; butoanele le deschid pe fiecare', async () => {
    const { u } = await deschide()
    const s = stare(u)
    expect(u.d.querySelectorAll('input[type="file"]').length).toBe(2)
    expect(s.cam.getAttribute('capture')).toBe('environment')
    expect(s.cam.getAttribute('accept')).toBe('image/*')
    expect(s.gal.hasAttribute('capture')).toBe(false)
    expect(s.gal.getAttribute('accept')).toBe('image/*')
    expect(s.bCam.textContent).toBe('📷 Fă poza')
    expect(s.bGal.textContent).toBe('🖼️ Din galerie')
    expect(s.bCam.type).toBe('button'); expect(s.bGal.type).toBe('button')
    // fiecare buton deschide intrarea lui (și numai pe ea)
    s.cam.click = vi.fn(); s.gal.click = vi.fn()
    await u.apasa(s.bCam)
    expect(s.cam.click).toHaveBeenCalledTimes(1); expect(s.gal.click).not.toHaveBeenCalled()
    await u.apasa(s.bGal)
    expect(s.gal.click).toHaveBeenCalledTimes(1); expect(s.cam.click).toHaveBeenCalledTimes(1)
  })

  for (const [nume, eticheta] of [['camera', CAM], ['galeria', GAL]]) {
    it(`alegerea din ${nume}: ACELAȘI flux (comprima -> incarcaPoza) o singură dată, poza atașată, id-ul ei trimis ca p_poza`, async () => {
      const { u, f } = await deschide({ fn_portal_observatie_depune: () => ok({ id: 1, stare: 'trimisa', deja: false }) })
      const fis = fisier(`${nume}.jpg`)
      await u.alegeFisier(u.camp(eticheta), fis)
      await u.pana(() => u.text().includes('Poză atașată'))
      expect(sp.comprima).toHaveBeenCalledTimes(1)
      expect(sp.comprima.mock.calls[0][0]).toBe(fis)                       // exact fișierul ales
      expect(sp.incarcaPoza).toHaveBeenCalledTimes(1)
      const [cl, tinta, cheie, blob] = sp.incarcaPoza.mock.calls[0]
      expect(cl).toBe(f.client); expect(tinta).toEqual({ tip: 'observatie' }); expect(cheie).toMatch(RE_UUID); expect(blob).toBe(BLOB)
      // cu poza atașată nu mai există nicio intrare / niciun buton de alegere
      const s = stare(u)
      expect([s.cam, s.gal, s.bCam, s.bGal]).toEqual([null, null, null, null])
      await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'din ' + nume)
      await u.apasa(u.buton('Trimite la HR'))
      await u.pana(() => u.text().includes('Observația a fost trimisă la HR.'))
      const dep = f.apeluri.filter(a => a[0] === 'fn_portal_observatie_depune')
      expect(dep.length).toBe(1)
      expect(dep[0][1]).toMatchObject({ p_tip: 'alta', p_text: 'din ' + nume, p_poza: P })
      expect(sp.incarcaPoza).toHaveBeenCalledTimes(1)                     // trimiterea nu mai urcă nimic
    })
  }

  it('„Scoate poza” revine la cele două butoane (active), iar o alegere nouă din cealaltă sursă urcă din nou', async () => {
    const { u } = await deschide()
    await u.alegeFisier(u.camp(CAM), fisier('a.jpg'))
    await u.pana(() => u.text().includes('Poză atașată'))
    await u.apasa(u.buton('Scoate poza'))
    expect(u.text()).not.toContain('Poză atașată')
    const s = stare(u)
    for (const el of [s.cam, s.gal, s.bCam, s.bGal]) { expect(el).not.toBe(null); expect(el.disabled).toBe(false) }
    await u.alegeFisier(s.gal, fisier('b.jpg'))
    await u.pana(() => u.text().includes('Poză atașată'))
    expect(sp.incarcaPoza).toHaveBeenCalledTimes(2)
    expect(sp.incarcaPoza.mock.calls[1][2]).not.toBe(sp.incarcaPoza.mock.calls[0][2])   // altă poză = altă cheie
  })

  it('cât se urcă poza: AMBELE butoane și AMBELE intrări sunt oprite; o a doua alegere nu pornește a doua urcare', async () => {
    let gata
    sp.incarcaPoza = vi.fn(() => new Promise(r => { gata = r }))
    const { u } = await deschide()
    await u.alegeFisier(u.camp(CAM), fisier('a.jpg'))
    await u.pana(() => u.text().includes('Se urcă poza'))
    const s = stare(u)
    for (const el of [s.cam, s.gal, s.bCam, s.bGal]) expect(el.disabled).toBe(true)
    await u.alegeFisier(s.gal, fisier('b.jpg'))                            // evenimentul forțat pe intrarea oprită: garda din urcaPoza
    expect(sp.incarcaPoza).toHaveBeenCalledTimes(1)
    expect(sp.comprima).toHaveBeenCalledTimes(1)
    gata({ stare: 'ok', poza_id: P, cale: `observatii/520/${P}.jpg` })
    await u.pana(() => u.text().includes('Poză atașată'))
  })

  it('trimitere în curs (busy) și observație pornită cu rezultat necunoscut (blocat): AMBELE surse oprite', async () => {
    let raspunde
    const { u } = await deschide({ fn_portal_observatie_depune: () => new Promise(r => { raspunde = r }) })
    await u.scrie(u.d.querySelector('select'), 'alta'); await u.scrie(u.d.querySelector('textarea'), 'fara poza')
    await u.apasa(u.buton('Trimite la HR'))
    await u.pana(() => u.text().includes('Se trimite'))
    let s = stare(u)
    for (const el of [s.cam, s.gal, s.bCam, s.bGal]) expect(el.disabled).toBe(true)
    // rezultat necunoscut (rețea) -> observația rămâne pornită, blocată pe aceeași cheie: poza nu se mai poate alege din nicio sursă
    raspunde({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 })
    await u.pana(() => u.text().includes('Nu știm dacă observația a ajuns'))
    s = stare(u)
    for (const el of [s.cam, s.gal, s.bCam, s.bGal]) expect(el.disabled).toBe(true)
    await u.alegeFisier(s.gal, fisier('c.jpg'))
    await u.alegeFisier(s.cam, fisier('d.jpg'))
    expect(sp.comprima).not.toHaveBeenCalled()
    expect(sp.incarcaPoza).not.toHaveBeenCalled()
  })

  it('imagine care nu poate fi citită (ex. HEIC pe un browser fără suport): mesajul existent, nicio urcare, se poate alege alta', async () => {
    sp.comprima = vi.fn(async f => { if (f.name === 'x.heic') throw new Error('Imaginea nu poate fi citita. Alege JPEG.'); return BLOB })
    const { u } = await deschide()
    await u.alegeFisier(u.camp(GAL), fisier('x.heic', 'image/heic'))
    await u.pana(() => u.text().includes('Imaginea nu poate fi citita. Alege JPEG.'))
    expect(sp.incarcaPoza).not.toHaveBeenCalled()
    expect(u.text()).not.toContain('Poză atașată')
    const s = stare(u)
    for (const el of [s.cam, s.gal, s.bCam, s.bGal]) expect(el.disabled).toBe(false)
    await u.alegeFisier(s.gal, fisier('bun.jpg'))
    await u.pana(() => u.text().includes('Poză atașată'))
    expect(sp.incarcaPoza).toHaveBeenCalledTimes(1)
    expect(u.text()).not.toContain('Imaginea nu poate fi citita')
  })
})
