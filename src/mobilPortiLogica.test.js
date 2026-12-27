// Porțile de afișare ale lansatorului /m (src/mobilPortiLogica.js) — logica pură, în AMBELE valori ale bypass-ului owner-ului. Date SINTETICE.
// Așteptările vin din regulile rutelor / serverului (brief „porți /m”, 21.12.2026): /pontaj = pontajpro (cu sub-module), /logistica =
// logistica, /tichete = cont @gazpet.ro, uscarea = 'executie' EXACT editor / admin (fn_executie_nod_drept), raportul = cel puțin o lucrare.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { vizibilitateButoane, profilVerificat } from './mobilPortiLogica.js'
import { OWNER_VEDE_TOT } from './lib/accesModul.js'

const UID = '00000000-0000-4000-8000-000000000500', ALT = '00000000-0000-4000-8000-000000000501'
const USER = { id: UID, email: 'mp@gazpet.ro' }
const SITE = [{ id: 1, name: 'Lucrare test' }]
const prof = (extra = {}) => ({ id: UID, is_owner: false, module_access: [], module_access_levels: {}, ...extra })
const cuModul = (modul, nivel = 'editor', extra = {}) => prof({ module_access: [modul], module_access_levels: { [modul]: nivel }, ...extra })
const ctx = (extra = {}) => ({ authProfile: prof(), authGata: true, uidIncarcat: UID, uidSesiune: UID, user: USER, sites: SITE, sitesStare: 'ok', profilStare: 'ok', ...extra })
const vizibile = v => Object.keys(v).filter(k => v[k] === true).sort()

describe('vizibilitateButoane: matricea de conturi', () => {
  for (const bypass of [true, false]) {
    describe(`bypass owner = ${bypass}`, () => {
      const v = c => vizibile(vizibilitateButoane(ctx(c), bypass))
      it('owner fără nicio bifă', () => {
        expect(v({ authProfile: prof({ is_owner: true }) })).toEqual(bypass ? ['pontaj', 'raport', 'tichet', 'transport', 'uscare'] : ['raport', 'tichet'])
        // owner fără lucrări: cu bypass raportul rămâne (ca azi), fără bypass e ca orice cont
        expect(v({ authProfile: prof({ is_owner: true }), sites: [] })).toEqual(bypass ? ['pontaj', 'raport', 'tichet', 'transport', 'uscare'] : ['tichet'])
      })
      it('owner cu bife explicite: le vede oricum', () => {
        expect(v({ authProfile: prof({ is_owner: true, module_access: ['pontajpro', 'logistica', 'executie'], module_access_levels: { pontajpro: 'viewer', logistica: 'viewer', executie: 'admin' } }) }))
          .toEqual(['pontaj', 'raport', 'tichet', 'transport', 'uscare'])
      })
      it('manager doar pontajpro / doar sub-modulul pontajpro.pontaj', () => {
        expect(v({ authProfile: cuModul('pontajpro') })).toEqual(['pontaj', 'raport', 'tichet'])
        expect(v({ authProfile: cuModul('pontajpro.pontaj') })).toEqual(['pontaj', 'raport', 'tichet'])
      })
      it('manager doar logistica', () => {
        expect(v({ authProfile: cuModul('logistica', 'viewer') })).toEqual(['raport', 'tichet', 'transport'])
      })
      it('execuție: viewer nu, editor / admin da, sub-modulul executie.* nu', () => {
        expect(v({ authProfile: cuModul('executie', 'viewer') })).toEqual(['raport', 'tichet'])
        expect(v({ authProfile: cuModul('executie', 'editor') })).toEqual(['raport', 'tichet', 'uscare'])
        expect(v({ authProfile: cuModul('executie', 'admin') })).toEqual(['raport', 'tichet', 'uscare'])
        expect(v({ authProfile: cuModul('executie.izometrie', 'admin') })).toEqual(['raport', 'tichet'])
      })
      it('angajat cu cont ERP fără module și fără lucrări: doar „Raportare problemă”', () => {
        expect(v({ sites: [] })).toEqual(['tichet'])
      })
      it('cont extern (nu @gazpet.ro): fără „Raportare problemă”', () => {
        expect(v({ user: { id: UID, email: 'x@extern.ro' }, authProfile: cuModul('logistica') })).toEqual(['raport', 'transport'])
      })
      it('profil necunoscut (null / negata / al altui cont / sesiune schimbată): doar ce nu depinde de el', () => {
        const plin = prof({ is_owner: true, module_access: ['pontajpro', 'logistica', 'executie'], module_access_levels: { executie: 'admin' } })
        expect(v({ authProfile: null })).toEqual(['raport', 'tichet'])
        expect(v({ authProfile: plin, authGata: false })).toEqual(['raport', 'tichet'])
        expect(v({ authProfile: plin, authGata: 'true' })).toEqual(['raport', 'tichet'])
        expect(v({ authProfile: { ...plin, id: ALT } })).toEqual(['raport', 'tichet'])
        // sesiunea a trecut pe alt cont: tot ce s-a încărcat e al contului vechi -> nimic
        expect(v({ authProfile: plin, uidSesiune: ALT })).toEqual([])
        expect(v({ authProfile: plin, uidSesiune: null })).toEqual([])
        expect(v({ authProfile: plin, uidIncarcat: null })).toEqual([])
      })
      it('lucrările: 0 = fără raport; eroare / încă se încarcă / formă greșită = fără raport (L18)', () => {
        expect(v({ sites: [] })).not.toContain('raport')
        expect(v({ sitesStare: 'eroare', sites: SITE })).not.toContain('raport')
        expect(v({ sitesStare: null })).not.toContain('raport')
        expect(v({ sites: null })).not.toContain('raport')
        expect(v({ sites: { length: 3 } })).not.toContain('raport')
      })
      it('profilul local necitit (eroare / încă se încarcă / lipsă): fără raport — și pentru owner (review r7 P1: identitatea cererilor și ciorna vin din el)', () => {
        expect(v({ profilStare: 'eroare' })).not.toContain('raport')
        expect(v({ profilStare: null })).not.toContain('raport')
        expect(v({ profilStare: undefined })).not.toContain('raport')
        expect(v({ profilStare: true })).not.toContain('raport')
        expect(v({ profilStare: 'eroare', authProfile: prof({ is_owner: true }) })).not.toContain('raport')
        // celelalte butoane nu depind de profilul local
        expect(v({ profilStare: 'eroare', authProfile: cuModul('pontajpro') })).toEqual(['pontaj', 'tichet'])
      })
    })
  }
  it('implicit se folosește OWNER_VEDE_TOT', () => {
    const c = ctx({ authProfile: prof({ is_owner: true }), sites: [] })
    expect(vizibilitateButoane(c)).toEqual(vizibilitateButoane(c, OWNER_VEDE_TOT))
  })
  it('nicio intrare = nimic vizibil', () => {
    expect(vizibile(vizibilitateButoane({}))).toEqual([])
    expect(vizibile(vizibilitateButoane({}, true))).toEqual([])
  })
})

describe('profilVerificat', () => {
  it('doar gata (true strict), obiect, al contului încărcat, sesiune neschimbată', () => {
    const p = prof()
    expect(profilVerificat({ authProfile: p, authGata: true, uidIncarcat: UID, uidSesiune: UID })).toBe(p)
    expect(profilVerificat({ authProfile: p, authGata: 1, uidIncarcat: UID, uidSesiune: UID })).toBe(null)
    expect(profilVerificat({ authProfile: 'x', authGata: true, uidIncarcat: UID, uidSesiune: UID })).toBe(null)
    expect(profilVerificat({ authProfile: { ...p, id: undefined }, authGata: true, uidIncarcat: UID, uidSesiune: UID })).toBe(null)
    expect(profilVerificat({ authProfile: p, authGata: true, uidIncarcat: null, uidSesiune: null })).toBe(null)
  })
})

// ── static: lansatorul nu mai are niciun buton fix (fiecare are `vizibil`), iar lista se filtrează pe vizibil === true ──
describe('static: AppMobilManageri, lista de butoane', () => {
  const cod = readFileSync(new URL('./AppMobilManageri.jsx', import.meta.url), 'utf8').replace(/\r/g, '')
  const i0 = cod.indexOf('  const butoane = contSchimbat ? [] : [\n'), i1 = cod.indexOf('  ].filter(b => b.vizibil === true)\n')
  const lista = cod.slice(i0, i1)
  const intrari = lista.split('\n').filter(l => l.trim().startsWith('{ icon:'))
  it('fiecare element din listă are câmpul vizibil, calculat (nu literal true), și nimic nu e adăugat pe altă cale', () => {
    expect(i0).toBeGreaterThan(0); expect(i1).toBeGreaterThan(i0)
    expect(intrari.length).toBe(7)
    for (const l of intrari) {
      expect(l, l).toMatch(/, vizibil: [^,}]+ \},?$/)
      expect(l, l).not.toMatch(/vizibil: true\b/)
    }
    // toate rândurile non-goale din listă sunt intrări (fără spread-uri condiționate sau alte forme)
    expect(lista.split('\n').slice(1).filter(l => l.trim()).length).toBe(intrari.length)
    expect(lista).not.toMatch(/\.\.\./)
    // lista e folosită o singură dată, în randare, după filtru
    expect([...cod.matchAll(/\bbutoane\.map\(/g)].length).toBe(1)
  })
  it('cele 5 porți noi vin din vizibilitateButoane; Concedii / Portal neschimbate (răspunsul serverului)', () => {
    for (const [eticheta, cond] of [['Raport\\nlucrare', 'viz.raport'], ['Pontaj\\nechipă', 'viz.pontaj'], ['Raportare\\nproblemă', 'viz.tichet'],
      ['Cerere\\ntransport', 'viz.transport'], ['Uscare\\nconductă', 'viz.uscare'], ['Concedii\\nde aprobat', 'aprobatorMp === true'], ['Portalul meu\\n(concediu, observații)', '!!portalErp']]) {
      const l = intrari.find(x => x.includes(`label: '${eticheta}'`))
      expect(l, eticheta).toBeTruthy()
      expect(l.endsWith(`vizibil: ${cond} },`) || l.endsWith(`vizibil: ${cond} }`), l).toBe(true)
    }
    expect(cod).toMatch(/const viz = vizibilitateButoane\(\{ authProfile, authGata, uidIncarcat: userErp\?\.id \|\| null, uidSesiune, user: userErp, sites, sitesStare, profilStare \}\)/)
  })
  it('lansatorul are doar 4 feluri de <button: „Reîncearcă” (profil / lucrări necitite), lista filtrată, „Probe presiune” sub probeWrite și „Înapoi la aplicația completă”', () => {
    const lans = cod.slice(cod.indexOf('  // ── Launcher ──'), cod.indexOf('// ── Ecran Raport zilnic ──'))
    const b = [...lans.matchAll(/<button\b/g)].map(m => lans.slice(Math.max(0, m.index - 50), m.index + 60))
    expect(b.length).toBe(4)
    expect(b[0]).toMatch(/<button onClick=\{reincearcaDate\}/)
    expect(lans).toMatch(/\{!contSchimbat && \(profilStare === 'eroare' \|\| sitesStare === 'eroare'\) && \(/)
    expect(b[1]).toMatch(/butoane\.map\(b => \(\n\s*<button key=\{b\.label\} onClick=\{b\.onClick\}/)
    expect(b[2]).toMatch(/\{probeWrite && !contSchimbat && <button onClick=\{\(\) => setView\('probe'\)\}/)
    // contul schimbat (Jakarinos r1 P1) = nicio intrare din listă
    expect(cod).toMatch(/const contSchimbat = incarcareOprita \|\| \(!!userErp && uidSesiune !== userErp\.id\)\n/)
    expect(b[3]).toMatch(/<button onClick=\{\(\) => nav\('\/'\)\}/)
  })
  it('/m nu mai citește user_module_access și nu importă din App.jsx (profilul vine ca prop)', () => {
    expect(cod).not.toMatch(/from\('user_module_access'\)/)
    expect(cod).not.toMatch(/from '\.\/App(\.jsx)?'/)
    expect(cod).toMatch(/export default function AppMobilManageri\(\{ authProfile = null, authGata = false \} = \{\}\)/)
  })
  it('RutaMobil trimite profilul din AuthContext și profileReady', () => {
    const app = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8').replace(/\r/g, '')
    const rm = app.slice(app.indexOf('function RutaMobil()'), app.indexOf('function RutaPortal()'))
    expect(rm).toMatch(/const \{ session, profile, profileReady \} = useAuth\(\)/)
    expect(rm).toMatch(/return <ProtectedRoute><AppMobilManageri authProfile=\{profile\} authGata=\{profileReady\}\/><\/ProtectedRoute>/)
  })
})
