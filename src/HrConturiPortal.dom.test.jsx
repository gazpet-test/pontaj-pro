// Test de ecran (jsdom + react-dom) pentru HR > „Conturi portal” (F1c): componenta REALĂ, clientul Supabase FALS (doar rpc), traseul clic -> RPC.
// Fără jsdom suita PICĂ explicit (domObligatoriu), ca restul testelor de ecran.
import { afterEach, it, expect, vi } from 'vitest'
import HrConturiPortal from './HrConturiPortal.jsx'

// clientul aplicatiei nu se foloseste (se injecteaza cel fals); orice apel pe el ar arunca
vi.mock('./lib/supabase.js', () => ({ supabase: null }))
import { domObligatoriu, monteaza, curataTot } from './restDecontat/restDecontat.testutil.jsx'

afterEach(() => { curataTot() })
const ok = data => ({ data, error: null, status: 200 })
// raspunsurile edge-ului la sonda (cum le intoarce supabase.functions.invoke: Response-ul in error.context)
const raspunsEdge = (status, corp) => ({ data: null, error: { name: 'FunctionsHttpError', context: { status, json: async () => corp } } })
const SONDA_OPRIT = raspunsEdge(503, { ok: false, eroare: 'inactiv' })
const SONDA_ACTIV = raspunsEdge(400, { ok: false, eroare: 'cerere' })
// invoke cu sonda: { body: { sonda: true } } = starea comutatorului; altfel crearea propriu-zisa
const cuSonda = (creare, sonda = () => SONDA_ACTIV) => async (fn, o) => (o?.body?.sonda ? sonda() : creare(fn, o))
const rand = o => ({ employee_id: 1, nume: 'POPESCU ION', activ: true, eligibil: true, cont_erp: false, cont_stare: null, provisioning_stare: null,
  propunere_id: null, propunere_sursa: null, propunere_versiune: null, propunere_la: null, telefon_stare: 'neconfirmat', telefon_final: '123',
  pin_setat: false, pin_blocat_pana_la: null, cod_blocat_pana_la: null, cod_activ_tip: null, cod_activ_expira_la: null, dispozitive: [], ...o })
function client(randuri, rpc = {}) {
  const apeluri = []
  return { apeluri, c: {
    rpc: async (f, a) => {
      apeluri.push([f, a])
      if (f === 'fn_portal_conturi_lista') return a.p_dupa_id == null ? ok(randuri) : ok([])
      const r = rpc[f]; return typeof r === 'function' ? r(a) : (r || { data: null, error: { message: 'x' }, status: 500 })
    },
    functions: { invoke: cuSonda(async () => { apeluri.push(['EDGE']); return { data: null, error: { context: { status: 503 } } } },
      () => { apeluri.push(['SONDA']); return SONDA_OPRIT }) }
  } }
}
const toasturi = () => { const t = []; return { t, f: (m, k) => t.push([k, m]) } }

domObligatoriu('HR > Conturi portal (jsdom + react-dom)', () => {
  it('lista pe pagini; codul pe hartie apare O SINGURA DATA si dispare la inchidere; telefonul nu apare intreg', async () => {
    const f = client([rand({ employee_id: 5, nume: 'ACTIV CONT', cont_stare: 'activ', telefon_stare: 'confirmat', telefon_final: '150' })],
      { fn_portal_activare_emite: a => ok({ ok: true, tip: a.p_tip, cod: 'AB2CD-EF3GH', expira_la: new Date(Date.now() + 7 * 864e5).toISOString() }) })
    const u = await monteaza(<HrConturiPortal client={f.c} showToast={() => {}} />)
    await u.apasa(u.buton('Toate'))
    await u.pana(() => u.text().includes('ACTIV CONT'))
    expect(f.apeluri.filter(a => a[0] === 'fn_portal_conturi_lista').map(a => a[1].p_dupa_id)).toEqual([null, 5])
    expect(u.text()).toContain('…150')
    await u.apasa(u.buton('Cod pe hârtie'))
    await u.pana(() => u.text().includes('AB2CD-EF3GH'))
    expect(f.apeluri.find(a => a[0] === 'fn_portal_activare_emite')[1]).toEqual({ p_employee_id: 5, p_tip: 'hartie' })
    await u.apasa(u.buton('Am dat codul, închide'))
    expect(u.text()).not.toContain('AB2CD-EF3GH')
  })

  it('confirmarea telefonului: gol = nimic trimis; numarul tastat ajunge la RPC; numar diferit = mesajul serverului', async () => {
    const tt = toasturi()
    const f = client([rand({ employee_id: 7, nume: 'TEL NOU' })],
      { fn_portal_telefon_confirma: a => (a.p_telefon === '0722 000 007' ? ok({ ok: true, confirmat: true }) : { data: null, error: { message: 'PORTAL_TELEFON_DIFERIT' }, status: 409 }) })
    const u = await monteaza(<HrConturiPortal client={f.c} showToast={tt.f} />)
    await u.apasa(u.buton('Toate'))
    await u.pana(() => u.text().includes('TEL NOU'))
    await u.apasa(u.buton('Confirmă telefonul'))
    await u.apasa(u.buton('Confirmă'))
    expect(f.apeluri.filter(a => a[0] === 'fn_portal_telefon_confirma').length).toBe(0)
    await u.scrie(u.d.querySelector('input'), '0722 999 999')
    await u.apasa(u.buton('Confirmă'))
    expect(tt.t.at(-1)[1]).toMatch(/nu e cel din fișă/)
    await u.scrie(u.d.querySelector('input'), '0722 000 007')
    await u.apasa(u.buton('Confirmă'))
    expect(f.apeluri.filter(a => a[0] === 'fn_portal_telefon_confirma').at(-1)[1]).toEqual({ p_employee_id: 7, p_telefon: '0722 000 007' })
    await u.pana(() => !u.d.querySelector('input'))
  })

  it('crearea (activata doar in test): raspuns pierdut -> 401 la reluare -> cheia RAMANE -> continuare cu ACEEASI cheie -> stearsa doar la cont finalizat', async () => {
    const m = new Map(), stocare = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }
    let pas = 0, stare = 'fara'
    const chei = []
    const randuri = () => [rand({ employee_id: 21, nume: 'NOU CREAT', propunere_id: 4, propunere_sursa: 'angajat_nou', propunere_versiune: 1,
      provisioning_stare: stare === 'rezervat' ? 'rezervat' : null, cont_stare: stare === 'final' ? 'activ' : null })]
    const apeluri = []
    const c = {
      rpc: async (f, a) => {
        apeluri.push([f, a])
        if (f === 'fn_portal_conturi_lista') return a.p_dupa_id == null ? ok(randuri()) : ok([])
        if (f === 'fn_portal_cont_pregateste') {
          chei.push(a.p_cheie); pas++
          if (pas === 1) { stare = 'rezervat'; return { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 } }   // rezervat in BD, raspuns pierdut
          if (pas === 2) return { data: null, error: { message: 'JWT expired' }, status: 401 }                                          // sesiune expirata
          return ok({ provisioning_id: '00000000-0000-4000-8000-0000000000aa', email: 'creat.nou@teren.gazpet.ro', stare: 'rezervat' })
        }
        if (f === 'fn_portal_propunere_inchide') return ok({ ok: true })
        return { data: null, error: { message: 'x' }, status: 500 }
      },
      functions: { invoke: cuSonda(async () => { stare = 'final'; return { data: { ok: true, stare: 'finalizat', auth_user_id: 'U' }, error: null } }) }
    }
    const u = await monteaza(<HrConturiPortal client={c} stocare={stocare} showToast={() => {}} />)
    await u.pana(() => u.text().includes('NOU CREAT'))
    await u.apasa(u.buton('Creează cont'))
    await u.pana(() => u.text().includes('Continuă crearea'))
    const k1 = JSON.parse(m.get('portal_cont_creare_chei_v1'))['21']
    expect(k1).toMatch(/^[0-9a-f-]{36}$/)
    await u.apasa(u.buton('Continuă crearea'))
    await u.pana(() => pas === 2)
    expect(JSON.parse(m.get('portal_cont_creare_chei_v1'))['21']).toBe(k1)
    await u.pana(() => u.text().includes('Continuă crearea'))
    await u.apasa(u.buton('Continuă crearea'))
    await u.pana(() => stare === 'final' && !u.text().includes('Continuă crearea'))
    expect(chei).toEqual([k1, k1, k1])
    expect(JSON.parse(m.get('portal_cont_creare_chei_v1'))['21']).toBeUndefined()
    expect(apeluri.find(a => a[0] === 'fn_portal_propunere_inchide')[1]).toEqual({ p_id: 4, p_stare: 'rezolvat', p_motiv: null, p_versiune_asteptata: 1 })
  })

  it('Auth creat -> finalizarea indisponibila (503) -> reincarcare (cont in_creare) -> cheia RAMANE -> continuare -> stearsa doar la cont activ', async () => {
    const m = new Map(), stocare = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }
    let stare = 'fara', edge = 0
    const chei = []
    const randuri = () => [rand({ employee_id: 22, nume: 'NOU INTERMEDIAR', propunere_id: 5, propunere_sursa: 'angajat_nou', propunere_versiune: 1,
      provisioning_stare: stare === 'creat' ? 'creat' : null, cont_stare: stare === 'creat' ? 'in_creare' : stare === 'final' ? 'activ' : null })]
    const c = {
      rpc: async (f, a) => {
        if (f === 'fn_portal_conturi_lista') return a.p_dupa_id == null ? ok(randuri()) : ok([])
        if (f === 'fn_portal_cont_pregateste') { chei.push(a.p_cheie); return ok({ provisioning_id: '00000000-0000-4000-8000-0000000000bb', stare: stare === 'creat' ? 'creat' : 'rezervat' }) }
        return { data: null, error: { message: 'x' }, status: 500 }
      },
      functions: { invoke: cuSonda(async () => {
        edge++
        if (edge === 1) { stare = 'creat'; return { data: null, error: { context: { status: 503 } } } }   // contul Auth creat, finalizarea nu
        stare = 'final'; return { data: { ok: true, stare: 'finalizat', auth_user_id: 'U' }, error: null }
      }) }
    }
    const u = await monteaza(<HrConturiPortal client={c} stocare={stocare} showToast={() => {}} />)
    await u.pana(() => u.text().includes('NOU INTERMEDIAR'))
    await u.apasa(u.buton('Creează cont'))
    await u.pana(() => u.text().includes('Continuă crearea'))
    const k1 = JSON.parse(m.get('portal_cont_creare_chei_v1'))['22']
    expect(k1).toMatch(/^[0-9a-f-]{36}$/)
    await u.apasa(u.buton('↻ Reîncarcă'))
    await u.pana(() => u.text().includes('Continuă crearea'))
    expect(JSON.parse(m.get('portal_cont_creare_chei_v1'))['22']).toBe(k1)
    await u.apasa(u.buton('Continuă crearea'))
    await u.pana(() => stare === 'final' && !u.text().includes('Continuă crearea'))
    expect(chei).toEqual([k1, k1])
    expect(JSON.parse(m.get('portal_cont_creare_chei_v1'))['22']).toBeUndefined()
  })

  for (const caz of ['raspunsul finalizarii pierdut', 'inchiderea propunerii esuata']) {
    it(`propunerea ramasa deschisa dupa crearea contului (${caz}) -> „Marchează rezolvat” o inchide, cu rezultat verificat`, async () => {
      const m = new Map(), stocare = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }
      let cont = null, propusa = true, inchideri = 0
      const tt = toasturi()
      const randuri = () => [rand({ employee_id: 23, nume: 'NOU RAMAS', propunere_id: propusa ? 6 : null, propunere_sursa: propusa ? 'angajat_nou' : null,
        propunere_versiune: propusa ? 1 : null, cont_stare: cont })]
      const c = {
        rpc: async (f, a) => {
          if (f === 'fn_portal_conturi_lista') return a.p_dupa_id == null ? ok(randuri()) : ok([])
          if (f === 'fn_portal_cont_pregateste') return ok({ provisioning_id: '00000000-0000-4000-8000-0000000000cc', stare: 'rezervat' })
          if (f === 'fn_portal_propunere_inchide') {
            inchideri++
            if (caz === 'inchiderea propunerii esuata' && inchideri === 1) return { data: null, error: { message: 'Failed to fetch' }, status: 0 }
            expect(a).toEqual({ p_id: 6, p_stare: 'rezolvat', p_motiv: null, p_versiune_asteptata: 1 })
            propusa = false; return ok({ ok: true, stare: 'rezolvat', versiune: 2 })
          }
          return { data: null, error: { message: 'x' }, status: 500 }
        },
        functions: { invoke: cuSonda(async () => {
          cont = 'activ'
          return caz === 'raspunsul finalizarii pierdut' ? { data: null, error: { context: { status: 504 } } } : { data: { ok: true, stare: 'finalizat' }, error: null }
        }) }
      }
      const u = await monteaza(<HrConturiPortal client={c} stocare={stocare} showToast={tt.f} />)
      await u.pana(() => u.text().includes('NOU RAMAS'))
      await u.apasa(u.buton('Creează cont'))
      await u.pana(() => u.text().includes('Marchează rezolvat'))
      expect(JSON.parse(m.get('portal_cont_creare_chei_v1') || '{}')['23']).toBeUndefined()   // contul activ vazut de server: cheia nu mai trebuie
      if (caz === 'inchiderea propunerii esuata') expect(tt.t.some(x => /propunerea nu s-a închis/.test(x[1]))).toBe(true)
      await u.apasa(u.buton('Marchează rezolvat'))
      await u.pana(() => !u.text().includes('Marchează rezolvat'))
      expect(propusa).toBe(false)
    })
  }

  it('resetarea cere motiv; „Creează” e dezactivat si nu cheama nimic; eroarea listei se vede (nu lista goala)', async () => {
    const f = client([rand({ employee_id: 9, nume: 'RES ET', cont_stare: 'activ', pin_setat: true, dispozitive: [{ id: 'd1', creat_prin: 'qr', creat_la: null }] }),
      rand({ employee_id: 10, nume: 'PROP NOU', propunere_id: 3, propunere_sursa: 'angajat_nou', propunere_versiune: 1 })],
    { fn_portal_acces_reseteaza: ok({ ok: true }) })
    const u = await monteaza(<HrConturiPortal client={f.c} showToast={() => {}} />)
    await u.apasa(u.buton('Toate'))
    await u.pana(() => u.text().includes('RES ET'))
    await u.apasa(u.buton('Resetează accesul'))
    await u.apasa(u.buton('Confirmă'))
    expect(f.apeluri.filter(a => a[0] === 'fn_portal_acces_reseteaza').length).toBe(0)
    await u.scrie(u.d.querySelector('textarea'), 'PIN uitat')
    await u.apasa(u.buton('Confirmă'))
    expect(f.apeluri.find(a => a[0] === 'fn_portal_acces_reseteaza')[1]).toEqual({ p_employee_id: 9, p_motiv: 'PIN uitat' })
    const creeaza = u.buton('Creează cont')
    expect(creeaza.disabled).toBe(true)
    await u.apasa(creeaza)
    expect(f.apeluri.some(a => a[0] === 'fn_portal_cont_pregateste' || a[0] === 'EDGE')).toBe(false)
    expect(u.text()).toContain('Crearea conturilor noi e oprită')
    curataTot()
    const e = { rpc: async () => ({ data: null, error: { message: 'PORTAL_ACCESS_DENIED' }, status: 403 }), functions: { invoke: async () => SONDA_OPRIT } }
    const u2 = await monteaza(<HrConturiPortal client={e} showToast={() => {}} />)
    await u2.pana(() => u2.text().includes('Lista nu s-a putut încărca'))
    expect(u2.text()).not.toContain('Nimic de afișat')
  })

  it('comutatorul oprit intre deschidere si clic: sonda reluata INAINTEA rezervarii -> nimic rezervat, nicio cheie; „Verifică din nou” reia sonda', async () => {
    const m = new Map(), stocare = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }
    const apeluri = [], tt = toasturi()
    let sonda = SONDA_ACTIV
    const c = {
      rpc: async (f, a) => { apeluri.push([f, a]); return f === 'fn_portal_conturi_lista' ? ok(a.p_dupa_id == null ? [rand({ employee_id: 31, nume: 'PROBA OPRIT', propunere_id: 8, propunere_versiune: 1 })] : []) : { data: null, error: { message: 'x' }, status: 500 } },
      functions: { invoke: cuSonda(async () => { apeluri.push(['EDGE']); return { data: null, error: { context: { status: 500 } } } }, () => { apeluri.push(['SONDA']); return sonda }) }
    }
    const u = await monteaza(<HrConturiPortal client={c} stocare={stocare} showToast={tt.f} />)
    await u.pana(() => u.text().includes('PROBA OPRIT'))
    expect(u.buton('Creează cont').disabled).toBe(false)
    sonda = SONDA_OPRIT
    await u.apasa(u.buton('Creează cont'))
    await u.pana(() => tt.t.length > 0)
    expect(tt.t.at(-1)[1]).toMatch(/oprită.*Nu s-a rezervat nimic/)
    expect(apeluri.filter(a => a[0] === 'SONDA').length).toBe(2)
    expect(apeluri.some(a => a[0] === 'fn_portal_cont_pregateste' || a[0] === 'EDGE')).toBe(false)
    expect(m.get('portal_cont_creare_chei_v1')).toBeUndefined()
    expect(u.buton('Creează cont').disabled).toBe(true)
    expect(u.text()).toContain('Crearea conturilor noi e oprită')
    // necunoscut (retea) = tot oprit, cu motivul; „Verifică din nou” reia sonda si porneste butonul cand edge-ul raspunde „activ”
    sonda = { data: null, error: { name: 'FunctionsFetchError', context: {} } }
    await u.apasa(u.buton('Verifică din nou'))
    await u.pana(() => u.text().includes('Nu s-a putut verifica'))
    expect(u.buton('Creează cont').disabled).toBe(true)
    sonda = SONDA_ACTIV
    await u.apasa(u.buton('Verifică din nou'))
    await u.pana(() => !u.buton('Creează cont').disabled)
    expect(apeluri.some(a => a[0] === 'fn_portal_cont_pregateste')).toBe(false)
  })
})
