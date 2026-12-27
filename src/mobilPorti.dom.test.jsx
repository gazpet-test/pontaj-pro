// Test de ecran (jsdom + react-dom) pentru porțile de afișare din lansatorul /m: ecranul REAL AppMobilManageri, cu profilul AuthContext dat ca
// prop (cum îl trimite RutaMobil). Clientul Supabase e FALS (auth + from + rpc în memorie), fără rețea; portalul ERP e oprit (clientul lui
// aruncă la creare = fără portal, ca la o configurare lipsă). Așteptările vin din regulile rutelor / serverului din brief (L25), nu din cod.
// Bypass-ul owner-ului se testează în AMBELE valori: constanta OWNER_VEDE_TOT e înlocuită prin mock cu un getter comutabil.
// Fără jsdom suita PICĂ explicit (domObligatoriu), ca restul testelor de ecran.
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { domObligatoriu, monteaza, curataTot, amana } from './restDecontat/restDecontat.testutil.jsx'

const ref = { client: null, ownerVedeTot: true }
vi.mock('./lib/supabase.js', () => ({
  supabase: {
    auth: {
      getSession: (...a) => ref.client.auth.getSession(...a), getUser: (...a) => ref.client.auth.getUser(...a),
      onAuthStateChange: (...a) => ref.client.auth.onAuthStateChange(...a),
    },
    from: (...a) => ref.client.from(...a),
    rpc: (...a) => ref.client.rpc(...a),
    storage: { from: () => { throw new Error('lansatorul nu atinge Storage') } },
  },
}))
vi.mock('./portal/portalClient.js', async orig => ({ ...(await orig()), creeazaClientPortalErp: () => { throw new Error('fără portal în acest test') } }))
vi.mock('./lib/accesModul.js', async orig => {
  const m = await orig()
  return { ...m, get OWNER_VEDE_TOT() { return ref.ownerVedeTot } }
})
import AppMobilManageri from './AppMobilManageri.jsx'

const UID = '00000000-0000-4000-8000-000000000600', ALT = '00000000-0000-4000-8000-000000000601'
const RAND_SITE = { site_id: 1, sites: { id: 1, name: 'Lucrare test' } }
// token cu rolul în payload (esteContTeren citește rolul din JWT; semnătura o verifică serverul)
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const token = (uid, rol = 'authenticated') => `${b64u({ alg: 'HS256' })}.${b64u({ sub: uid, role: rol })}.semnatura-test`

// clientul fals: profilul local (id, name, role, is_owner), lucrările (profile_sites / sites pentru owner), RPC-urile serverului
// userAmanat = getUser ține utilizatorul din MOMENTUL cererii și răspunde abia la eliberare (ca o cerere în zbor cât se schimbă contul)
// profilAmanat = citirea profilului local așteaptă eliberarea; rpcCont = { uid: { fn: răspuns } } = răspunsul serverului după contul
// sesiunii din MOMENTUL apelului (ca un server real: tokenul trimis e al sesiunii curente)
// sesiuneAmanata = getSession ține sesiunea din MOMENTUL cererii și răspunde la eliberare; rol = rolul din tokenul sesiunii inițiale
// eroareProfil = citirea profilului local pică (rețea) de atâtea ori câte sunt în listă (true = mereu); eroareLucrari poate fi și un număr de picări
function client({ email = 'mp@gazpet.ro', owner = false, lucrari = [RAND_SITE], eroareLucrari = false, eroareProfil = false, lucrariAmanate = null, userAmanat = null,
  profilAmanat = null, sesiuneAmanata = null, rol = 'authenticated', rpc = {}, rpcCont = null } = {}) {
  let sesiune = { access_token: token(UID, rol), user: { id: UID, email } }
  const tabele = [], ascultatori = new Set(), apeluri = []
  const stare = { lucrariPicate: 0, profilPicat: 0 }
  const pica = (cfg, contor) => cfg === true || (typeof cfg === 'number' && stare[contor] < cfg && ++stare[contor] > 0)
  const lant = tabel => {
    const rezList = () => {
      if ((tabel === 'profile_sites' || tabel === 'sites') && pica(eroareLucrari, 'lucrariPicate')) return { data: null, error: { message: 'Failed to fetch' } }
      if (tabel === 'profile_sites') return { data: lucrari, error: null }
      if (tabel === 'sites') return { data: lucrari.map(r => r.sites), error: null }
      return { data: [], error: null }
    }
    const o = {
      select: () => o, eq: () => o, order: () => o, limit: () => o, gt: () => o,
      maybeSingle: async () => {
        if (tabel === 'profiles' && profilAmanat) await profilAmanat.p
        if (tabel === 'profiles' && pica(eroareProfil, 'profilPicat')) return { data: null, error: { message: 'Failed to fetch' } }
        return { data: tabel === 'profiles' ? { id: UID, name: 'TEST MP', role: 'manager', is_owner: owner } : null, error: null }
      },
      then: (a, b) => (tabel === 'profile_sites' && lucrariAmanate ? lucrariAmanate.p : Promise.resolve()).then(rezList).then(a, b),
    }
    return o
  }
  return {
    tabele, apeluri, stare,
    schimbaCont(uid, mail = email) { sesiune = uid ? { access_token: token(uid), user: { id: uid, email: mail } } : null; for (const f of [...ascultatori]) f(uid ? 'SIGNED_IN' : 'SIGNED_OUT', sesiune) },
    auth: {
      getSession: async () => { const s = sesiune; if (sesiuneAmanata) await sesiuneAmanata.p; return { data: { session: s }, error: null } },
      getUser: async () => { const u = sesiune?.user || null; if (userAmanat) await userAmanat.p; return { data: { user: u }, error: null } },
      onAuthStateChange: f => { ascultatori.add(f); return { data: { subscription: { unsubscribe: () => ascultatori.delete(f) } } } },
    },
    from: t => { tabele.push(t); return lant(t) },
    rpc: fn => {
      apeluri.push(fn)
      const r = rpcCont ? (rpcCont[sesiune?.user?.id] || {}) : rpc
      return Promise.resolve({ data: fn in r ? r[fn] : false, error: null })
    },
  }
}
const prof = (extra = {}) => ({ id: UID, is_owner: false, module_access: [], module_access_levels: {}, ...extra })
const cuModul = (modul, nivel = 'editor') => prof({ module_access: [modul], module_access_levels: { [modul]: nivel } })

const ETICHETE = ['Raport lucrare', 'Pontaj echipă', 'Raportare problemă', 'Cerere transport', 'Uscare conductă', 'Concedii de aprobat', 'Portalul meu', 'Probe presiune']
const vizibile = m => {
  const t = m.butoane().map(b => b.textContent.replace(/\s+/g, ' '))
  return ETICHETE.filter(e => t.some(x => x.includes(e)))
}
const RAPORT = 'Raport lucrare', PONTAJ = 'Pontaj echipă', TICHET = 'Raportare problemă', TRANSPORT = 'Cerere transport', USCARE = 'Uscare conductă'
const ecran = (props) => <MemoryRouter initialEntries={['/m']}><AppMobilManageri {...props} /></MemoryRouter>
const monteazaM = (authProfile, authGata = true) => monteaza(ecran({ authProfile, authGata }))

afterEach(() => { curataTot(); ref.client = null; ref.ownerVedeTot = true })

domObligatoriu('/m: porțile de afișare ale butoanelor', () => {
  for (const bypass of [true, false]) {
    it(`owner fără bife (bypass = ${bypass})`, async () => {
      ref.ownerVedeTot = bypass
      ref.client = client({ owner: true })
      const m = await monteazaM(prof({ is_owner: true }))
      expect(vizibile(m)).toEqual(bypass ? [RAPORT, PONTAJ, TICHET, TRANSPORT, USCARE] : [RAPORT, TICHET])
      expect(ref.client.tabele).not.toContain('user_module_access')         // nicio citire proprie a drepturilor
      expect(ref.client.tabele).toContain('sites')                           // lista owner-ului: toate lucrările active, ca azi
    })
    it(`manageri: doar pontajpro / doar logistica / executie viewer / executie editor (bypass = ${bypass}: nu contează)`, async () => {
      ref.ownerVedeTot = bypass
      for (const [p, asteptat] of [
        [cuModul('pontajpro'), [RAPORT, PONTAJ, TICHET]],
        [cuModul('logistica', 'viewer'), [RAPORT, TICHET, TRANSPORT]],
        [cuModul('executie', 'viewer'), [RAPORT, TICHET]],
        [cuModul('executie', 'editor'), [RAPORT, TICHET, USCARE]],
        [cuModul('executie.izometrie', 'admin'), [RAPORT, TICHET]],
      ]) {
        ref.client = client()
        const m = await monteazaM(p)
        expect(vizibile(m), JSON.stringify(p.module_access)).toEqual(asteptat)
        curataTot()
      }
    })
  }
  it('angajat cu cont ERP fără module și fără lucrări: doar „Raportare problemă”', async () => {
    ref.client = client({ lucrari: [] })
    const m = await monteazaM(prof())
    expect(vizibile(m)).toEqual([TICHET])
    expect(m.text()).toContain('0 lucrări')
  })
  it('fără nicio acțiune (cont extern, fără module, fără lucrări): mesaj, nu ecran gol', async () => {
    ref.client = client({ email: 'x@extern.ro', lucrari: [] })
    const m = await monteazaM(prof())
    expect(vizibile(m)).toEqual([])
    expect(m.text()).toContain('Nu ai încă nicio acțiune disponibilă')
  })
  it('cont extern cu logistica: fără „Raportare problemă” (ruta /tichete e doar pentru @gazpet.ro)', async () => {
    ref.client = client({ email: 'x@extern.ro' })
    const m = await monteazaM(cuModul('logistica'))
    expect(vizibile(m)).toEqual([RAPORT, TRANSPORT])
  })
  it('profil necunoscut (authProfile null, sau negata): ascunse cele care depind de el; apar când profilul e gata (nu „fals” definitiv)', async () => {
    ref.client = client()
    const m = await monteazaM(null, false)
    expect(vizibile(m)).toEqual([RAPORT, TICHET])
    const plin = prof({ module_access: ['pontajpro', 'logistica', 'executie'], module_access_levels: { pontajpro: 'viewer', logistica: 'viewer', executie: 'editor' } })
    await m.rerandeaza(ecran({ authProfile: plin, authGata: false }))
    expect(vizibile(m)).toEqual([RAPORT, TICHET])
    await m.rerandeaza(ecran({ authProfile: plin, authGata: true }))
    expect(vizibile(m)).toEqual([RAPORT, PONTAJ, TICHET, TRANSPORT, USCARE])
    // reîncărcarea profilului (profileReady din nou false): ascunse cât durează, fără să închidă ecranul
    await m.rerandeaza(ecran({ authProfile: plin, authGata: false }))
    expect(vizibile(m)).toEqual([RAPORT, TICHET])
  })
  it('profilul AuthContext e al altui cont: ascunse cele care depind de el', async () => {
    ref.client = client()
    const m = await monteazaM({ ...cuModul('pontajpro'), id: ALT })
    expect(vizibile(m)).toEqual([RAPORT, TICHET])
  })
  it('cont fără lucrări: fără „Raport lucrare”', async () => {
    ref.client = client({ lucrari: [] })
    const m = await monteazaM(cuModul('pontajpro'))
    expect(vizibile(m)).toEqual([PONTAJ, TICHET])
  })
  it('L18: lista lucrărilor nu s-a putut citi -> fără „Raport lucrare” și se spune (nu „0 lucrări”)', async () => {
    ref.client = client({ eroareLucrari: true })
    const m = await monteazaM(cuModul('pontajpro'))
    expect(vizibile(m)).toEqual([PONTAJ, TICHET])
    expect(m.text()).toContain('lista lucrărilor nu s-a putut încărca')
    expect(m.text()).not.toContain('0 lucrări')
  })
  // review r7 P1: profilul local necitit = fără „Raport lucrare” (nu formular fără salvare și fără ciornă) + „Reîncearcă”, care reface citirea
  it('r7 P1: profilul local nu s-a putut citi -> fără „Raport lucrare”, mesaj + „Reîncearcă”; după reîncercarea reușită butonul apare (și pentru owner)', async () => {
    ref.client = client({ eroareProfil: 1, owner: true })
    const m = await monteazaM(prof({ is_owner: true }))
    expect(vizibile(m)).toEqual([PONTAJ, TICHET, TRANSPORT, USCARE])          // raportul lipsește; restul nu depinde de profilul local
    expect(m.text()).toContain('Datele contului tău nu s-au putut citi')
    expect(m.text()).not.toContain('formular')
    const inainte = ref.client.tabele.filter(t => t === 'profiles').length
    await m.apasa(m.buton('Reîncearcă'))
    await m.asteapta()
    expect(ref.client.tabele.filter(t => t === 'profiles').length).toBe(inainte + 1)   // profilul e cerut din nou
    expect(vizibile(m)).toEqual([RAPORT, PONTAJ, TICHET, TRANSPORT, USCARE])
    expect(m.text()).not.toContain('Datele contului tău nu s-au putut citi')
    expect(m.butoane().some(b => b.textContent === 'Reîncearcă')).toBe(false)
  })
  it('r7 P1: „Reîncearcă” pe lista lucrărilor picată -> lista se recitește și „Raport lucrare” apare', async () => {
    ref.client = client({ eroareLucrari: 1 })
    const m = await monteazaM(cuModul('pontajpro'))
    expect(vizibile(m)).toEqual([PONTAJ, TICHET])
    await m.apasa(m.buton('Reîncearcă'))
    await m.asteapta()
    expect(vizibile(m)).toEqual([RAPORT, PONTAJ, TICHET])
    expect(m.text()).toContain('1 lucrare')
  })
  it('cât se încarcă lista lucrărilor: niciun buton (fără să apară și să dispară)', async () => {
    const am = amana()
    ref.client = client({ lucrariAmanate: am })
    const m = await monteazaM(cuModul('pontajpro'))
    expect(vizibile(m)).toEqual([])
    expect(m.text()).toContain('Se încarcă')
    am.res()
    await m.asteapta()
    expect(vizibile(m)).toEqual([RAPORT, PONTAJ, TICHET])
  })
  it('sesiunea trece pe alt cont: butoanele care depind de contul încărcat dispar', async () => {
    ref.client = client()
    const m = await monteazaM(prof({ is_owner: true }))
    expect(vizibile(m)).toEqual([RAPORT, PONTAJ, TICHET, TRANSPORT, USCARE])
    await m.act(async () => { ref.client.schimbaCont(ALT) })
    await m.asteapta()
    expect(vizibile(m)).toEqual([])
  })
  // Jakarinos r1 P1: schimbarea contului ÎN TIMPUL încărcării inițiale nu se pierde (contul extern B nu vede butoanele contului intern A)
  it('r1 P1: contul trece A -> B (extern) cât getUser al lui A e în zbor -> niciun buton, mesaj, nimic cerut pentru A', async () => {
    const am = amana()
    ref.client = client({ userAmanat: am, rpc: { fn_concediu_mp_este_aprobator: true, probe_teren_acces: true } })
    const m = await monteazaM(prof({ is_owner: true }))
    expect(m.text()).toContain('Se încarcă')
    await m.act(async () => { ref.client.schimbaCont(ALT, 'x@extern.ro') })
    am.res()
    await m.asteapta()
    expect(vizibile(m)).toEqual([])
    expect(m.text()).toContain('Contul cu care ești conectat s-a schimbat')
    expect(ref.client.tabele).toEqual([])                                     // nici profilul, nici lucrările contului vechi
    expect(ref.client.apeluri).toEqual([])
  })
  it('r1 P1: contul se schimbă cât se încarcă lucrările -> niciun buton (nici Concedii / Probe ale contului vechi)', async () => {
    const am = amana()
    ref.client = client({ lucrariAmanate: am, rpc: { fn_concediu_mp_este_aprobator: true, probe_teren_acces: true } })
    const m = await monteazaM(prof({ is_owner: true }))
    await m.act(async () => { ref.client.schimbaCont(ALT, 'x@extern.ro') })
    am.res()
    await m.asteapta()
    expect(vizibile(m)).toEqual([])
    expect(m.text()).toContain('Contul cu care ești conectat s-a schimbat')
  })
  // Jakarinos r2 P1: A -> B -> A în timpul încărcării: nimic cerut / primit cu sesiunea B nu rămâne aplicat după revenirea pe A
  it('r2 P1: A -> B cât se citește profilul (B ar avea Probe / Concedii), profilul sosește, apoi revenire pe A -> niciun buton, mesaj', async () => {
    const am = amana()
    ref.client = client({ profilAmanat: am, rpcCont: { [UID]: {}, [ALT]: { probe_teren_acces: true, fn_concediu_mp_este_aprobator: true } } })
    const m = await monteazaM(prof({ is_owner: true }))
    await m.act(async () => { ref.client.schimbaCont(ALT, 'x@extern.ro') })
    am.res()
    await m.asteapta()
    await m.act(async () => { ref.client.schimbaCont(UID) })
    await m.asteapta()
    expect(vizibile(m)).toEqual([])
    expect(m.text()).toContain('Contul cu care ești conectat s-a schimbat')
  })
  it('r2 P1: A -> B -> A înainte ca profilul să sosească -> încărcarea oprită (nicio cerere după profil), niciun buton', async () => {
    const am = amana()
    ref.client = client({ profilAmanat: am, rpcCont: { [UID]: { probe_teren_acces: false }, [ALT]: { probe_teren_acces: true } } })
    const m = await monteazaM(prof({ is_owner: true }))
    await m.act(async () => { ref.client.schimbaCont(ALT, 'x@extern.ro'); ref.client.schimbaCont(UID) })
    const inainte = ref.client.apeluri.length, tabeleInainte = ref.client.tabele.length
    am.res()
    await m.asteapta()
    expect(ref.client.apeluri.length).toBe(inainte)                          // probe_teren_acces nu mai pleacă
    expect(ref.client.tabele.length).toBe(tabeleInainte)                     // nici lucrările
    expect(vizibile(m)).toEqual([])
    expect(m.text()).toContain('Contul cu care ești conectat s-a schimbat')
  })
  it('r2 P1: schimbarea contului cât e în zbor întrebarea probelor -> încărcarea se oprește acolo (lucrările nu se mai cer)', async () => {
    const am = amana()
    ref.client = client({ rpc: {} })
    const rpcVechi = ref.client.rpc
    ref.client.rpc = fn => (fn === 'probe_teren_acces' ? am.p.then(() => ({ data: true, error: null })) : rpcVechi(fn))
    const m = await monteazaM(prof({ is_owner: true }))
    expect(m.text()).toContain('Se încarcă')
    await m.act(async () => { ref.client.schimbaCont(ALT); ref.client.schimbaCont(UID) })
    const tabeleInainte = [...ref.client.tabele]
    am.res()
    await m.asteapta()
    expect(ref.client.tabele).toEqual(tabeleInainte)
    expect(tabeleInainte).not.toContain('sites')
    expect(vizibile(m)).toEqual([])
    expect(m.text()).toContain('Contul cu care ești conectat s-a schimbat')
  })
  // Jakarinos r3 P2 (1): sesiunea „teren” citită înainte de schimbarea contului nu mai deschide portalul teren după schimbare
  for (const [caz, initial] of [['primul eveniment = deja contul nou', false], ['după un eveniment pentru contul vechi (epocă schimbată)', true]]) {
    it(`r3 P2: sesiunea teren veche sosită după schimbarea contului (${caz}) -> nu se aplică, mesaj`, async () => {
      const am = amana()
      ref.client = client({ rol: 'teren', sesiuneAmanata: am })
      const m = await monteazaM(null, false)
      if (initial) await m.act(async () => { ref.client.schimbaCont(UID) })
      await m.act(async () => { ref.client.schimbaCont(ALT, 'mp2@gazpet.ro') })
      am.res()
      await m.asteapta()
      expect(m.text()).toContain('Contul cu care ești conectat s-a schimbat')
      expect(vizibile(m)).toEqual([])
      expect(ref.client.tabele).toEqual([])
      expect(ref.client.apeluri).toEqual([])
    })
  }
  // Jakarinos r3 P2 (2): primul eveniment e deja B, getUser întoarce A -> oprire definitivă, și după revenirea pe A
  it('r3 P2: primul eveniment = B, getUser întoarce A, apoi revenire pe A -> niciun buton (oprirea e definitivă)', async () => {
    const am = amana()
    ref.client = client({ userAmanat: am })
    const m = await monteazaM(prof({ is_owner: true }))
    await m.act(async () => { ref.client.schimbaCont(ALT, 'x@extern.ro') })
    am.res()
    await m.asteapta()
    expect(vizibile(m)).toEqual([])
    await m.act(async () => { ref.client.schimbaCont(UID) })
    await m.asteapta()
    expect(vizibile(m)).toEqual([])
    expect(m.text()).toContain('Contul cu care ești conectat s-a schimbat')
  })
  it('r2: răspunsul „aprobator” sosit după o schimbare de cont nu se aplică (nici după revenire)', async () => {
    const am = amana()
    ref.client = client({ rpc: {} })
    const rpcVechi = ref.client.rpc
    ref.client.rpc = fn => (fn === 'fn_concediu_mp_este_aprobator' ? am.p.then(() => ({ data: true, error: null })) : rpcVechi(fn))
    const m = await monteazaM(prof({ is_owner: true }))
    expect(vizibile(m)).not.toContain('Concedii de aprobat')
    await m.act(async () => { ref.client.schimbaCont(ALT); ref.client.schimbaCont(UID) })
    am.res()
    await m.asteapta()
    expect(vizibile(m)).not.toContain('Concedii de aprobat')
    expect(vizibile(m)).toEqual([RAPORT, PONTAJ, TICHET, TRANSPORT, USCARE])  // datele lui A, încărcate complet înainte, rămân valabile
  })
  it('r1 P1: evenimentul de sesiune pentru ACELAȘI cont în timpul încărcării nu ascunde nimic', async () => {
    const am = amana()
    ref.client = client({ userAmanat: am })
    const m = await monteazaM(prof({ is_owner: true }))
    await m.act(async () => { ref.client.schimbaCont(UID) })
    am.res()
    await m.asteapta()
    expect(vizibile(m)).toEqual([RAPORT, PONTAJ, TICHET, TRANSPORT, USCARE])
  })
  it('Concedii / Portal / Probe: neschimbate (decide răspunsul serverului), independente de porțile noi', async () => {
    ref.client = client({ email: 'x@extern.ro', lucrari: [], rpc: { fn_concediu_mp_este_aprobator: true, probe_teren_acces: true } })
    const m = await monteazaM(null, false)
    expect(vizibile(m)).toEqual(['Concedii de aprobat', 'Probe presiune'])
    ref.client = client({ rpc: { fn_concediu_mp_este_aprobator: 'true', probe_teren_acces: 1 } })
    curataTot()
    const m2 = await monteazaM(prof())
    expect(vizibile(m2)).toEqual([RAPORT, TICHET])
  })
  it('apăsarea „Uscare conductă” deschide ecranul de uscare (verificarea pe proiecte o face el la server)', async () => {
    ref.client = client()
    const m = await monteazaM(cuModul('executie', 'admin'))
    await m.apasa(m.buton('Uscare'))
    expect(vizibile(m)).toEqual([])                                           // lansatorul a plecat: ecranul de uscare
    expect(ref.client.tabele).toEqual(expect.arrayContaining(['executie_proiecte', 'executie_uscari']))
  })
})
