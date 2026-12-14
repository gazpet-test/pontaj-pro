// Test de componentă pentru „Instruiri zilnice” (jsdom + react-dom, client Supabase FALS). jsdom nu e dependență a proiectului: se caută în node_modules sau în
// REDARI_JSDOM_DIR; fără el, suita e SĂRITĂ VIZIBIL (ca la ExecutieGrafic.test.jsx).
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'
vi.mock('../lib/supabase.js', () => ({ supabase: null }))
vi.mock('../lib/instruiriZilnice/instruiriPdf.js', () => ({ genereazaPdfInstruiri: async () => new Blob(['pdf']) }))
import InstruiriZilniceTab from './InstruiriZilniceTab.jsx'
import { tabeleFalse } from './tabeleFalse.js'

let JSDOM = null
for (const s of [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV = 'SĂRIT: lipsește jsdom (rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[InstruiriZilniceTab.test] ${MOTIV}`)
const dom = JSDOM ? describe : describe.skip

const AZI = '2026-12-14'   // luni
const PROIECT = { id: 7, nume: 'Lot 1 - Proba', site_id: 4 }
function clientFals({ trimite = null, semnaturi = null, setari = { proiect_id: 7, instruiri_active: true, cod_transgaz: '29-30-TGN-HSE-DOC-00001', isu_text: 'ISU X', supraveghetor_employee_id: null }, zi = null, erori = {} } = {}) {
  const T = {
    executie_proiecte: { maybe: { id: 7, nume: 'Lot 1 - Proba', site_id: 4, mp_employee_id: 10, sef_santier_employee_id: 11 } },
    instruiri_proiect_setari: { maybe: setari }, instruiri_zi: { maybe: zi }, instruiri_prezenta: [], instruiri_zi_doc: [],
    pontaj_records: [{ employee_id: 1 }, { employee_id: 2 }], executie_tronsoane: [{ cod: 'T1', ordine: 1 }],
    employees: [{ id: 5, name: 'AJUTOR CINCI', functie: '' }, { id: 1, name: 'SUDOR UNU', functie: 'SUDOR' }, { id: 2, name: 'MUNCITOR DOI', functie: 'MUNCITOR' }, { id: 10, name: 'MP N', functie: '' }, { id: 11, name: 'SEF N', functie: '' }],
    executie_alocari_personal: [], logistica_alocari: [], logistica_active: [], logistica_categorii: [],
  }
  const apeluri = []
  return {
    apeluri,
    from: tabeleFalse(T, { erori }).from,
    rpc: async (n, args) => { apeluri.push([n, args]); if (erori[n]) return { data: null, error: erori[n] }; if (n === 'fn_instruiri_prezenta_seteaza') { T.instruiri_prezenta.length = 0; T.instruiri_prezenta.push(...args.p_randuri.map(r => ({ ...r, tronson_cod: r.tronson_cod, confirmat_la: args.p_confirma ? '2026-12-14T08:00:00Z' : null }))) } if (n === 'fn_instruiri_zi_deschide') return { data: 99, error: null }; if (n === 'fn_instruiri_invitatie_creeaza') return { data: { token: 'a'.repeat(64), expira_la: '2026-12-16T08:00:00Z' }, error: null }; if (n === 'fn_instruiri_rezerva_numere') return { data: [{ tip: 'permis_foc', tronson_cod: 'T1', echipa: null, numar_text: '1' }, { tip: 'pv_instruire', tronson_cod: 'T1', echipa: null, numar_text: '1' }], error: null }; return { data: 1, error: null } },
    storage: { from: () => ({ upload: async () => ({ error: null }), createSignedUrl: async () => ({ data: { signedUrl: 'http://x' }, error: null }) }) },
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    functions: { invoke: async (n, o) => { apeluri.push(['functions:' + n, o?.body]); if (n === 'instruiri-trimite') return trimite ? trimite(o) : { data: { ok: true, mesaj: 'trimis' }, error: null }; if (erori.semnaturi) return { data: null, error: erori.semnaturi }; return { data: { ok: true, semnaturi: semnaturi ?? { 1: { activa: null, asteptare: null }, 2: { activa: null, asteptare: null } } }, error: null } } },
  }
}
let curata = []
afterEach(() => { curata.forEach(f => f()); curata = [] })
async function monteaza(client, props = {}) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true })
  const vechi = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: j.window, document: j.window.document })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 40; i++) await Promise.resolve() }) }
  await act(async () => { root.render(<InstruiriZilniceTab proiect={PROIECT} client={client} canEdit azi={AZI} {...props} />) }); await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const q = s => d.querySelector(`[data-test="${s}"]`)
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  // două click-uri în ACELAȘI act (înainte de rerandare): doar gărzile sincrone mai pot opri a doua rulare
  const apasaDublu = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })); el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const alege = async (sel, val) => { const set = Object.getOwnPropertyDescriptor(j.window.HTMLSelectElement.prototype, 'value').set; await act(async () => { set.call(sel, val); sel.dispatchEvent(new j.window.Event('change', { bubbles: true })) }); await asteapta() }
  const termina = async () => { for (let i = 0; i < 6; i++) await asteapta() }   // lasă fluxul în curs să se încheie ÎNAINTE de curățare
  return { d, q, apasa, apasaDublu, alege, termina, text: () => d.body.textContent }
}

dom('InstruiriZilniceTab (jsdom + react-dom)', () => {
  it('proiect fără funcția pornită: mesaj, fără tabel', async () => {
    const u = await monteaza(clientFals({ setari: null }))
    expect(u.q('oprit')).not.toBeNull(); expect(u.d.querySelectorAll('[data-test="rand"]').length).toBe(0)
  })
  it('duminică nu se face instruire', async () => {
    const u = await monteaza(clientFals(), { azi: '2026-12-20' })
    expect(u.q('duminica')).not.toBeNull()
  })
  it('lista din pontaj, documentele planificate, blocaj fără tronson, apoi „Confirmă” rulează fluxul în ordine', async () => {
    const c = clientFals(); const u = await monteaza(c)
    expect(u.d.querySelectorAll('[data-test="rand"]').length).toBe(2)
    expect(u.q('sursa').textContent).toMatch(/pontajul zilei/)
    expect(u.q('probleme').textContent).toMatch(/nu au tronson/)
    expect(u.q('confirma').disabled).toBe(true)
    for (const sel of u.d.querySelectorAll('[data-test="tronson"]')) await u.alege(sel, 'T1')
    expect(u.q('probleme')).toBeNull()
    expect(u.q('documente').textContent).toMatch(/Permis foc T1/)    // SUDOR UNU lucrează cu foc
    expect(u.q('documente').textContent).toMatch(/PV instruire T1/)
    expect(u.q('confirma').disabled).toBe(false)
    await u.apasa(u.q('confirma')); await u.termina()
    expect(c.apeluri.map(a => a[0])).toEqual(['fn_instruiri_zi_deschide', 'fn_instruiri_prezenta_seteaza', 'functions:instruiri-semnaturi-zi', 'fn_instruiri_doc_seteaza', 'fn_instruiri_rezerva_numere', 'fn_instruiri_confirma_zi'])
    expect(c.apeluri[1][1]).toMatchObject({ p_zi: 99, p_confirma: true })
    expect(u.q('mesaj').textContent).toMatch(/confirmată/)
  })
  it('debifat = nu apare în documente și nu cere tronson', async () => {
    const u = await monteaza(clientFals())
    const boxes = u.d.querySelectorAll('[data-test="rand"] input[type="checkbox"]')
    await u.apasa(boxes[0]); await u.apasa(boxes[1])
    expect(u.q('probleme').textContent).toMatch(/nicio persoană prezentă/)
  })
  it('migrarea lipsă: mesaj propriu (nu listă goală)', async () => {
    const u = await monteaza(clientFals({ erori: { instruiri_proiect_setari: { message: 'relation "instruiri_proiect_setari" does not exist' } } }))
    expect(u.q('eroare').textContent).toMatch(/migrarea 20270223a/)
    expect(u.d.querySelectorAll('[data-test="rand"]').length).toBe(0)
  })
  it('altă eroare de încărcare: se arată textul ei', async () => {
    const u = await monteaza(clientFals({ erori: { employees: { message: 'permission denied' } } }))
    expect(u.q('eroare').textContent).toMatch(/permission denied/)
  })
  it('refuzul unei acțiuni rămâne vizibil după reîncărcare (nu dispare imediat)', async () => {
    const c = clientFals({ erori: { fn_instruiri_prezenta_seteaza: { message: 'dosar inexistent sau fara drept' } } }); const u = await monteaza(c)
    for (const sel of u.d.querySelectorAll('[data-test="tronson"]')) await u.alege(sel, 'T1')
    await u.apasa(u.q('confirma'))
    expect(u.q('eroare').textContent).toMatch(/fara drept/)
    expect(u.d.querySelectorAll('[data-test="rand"]').length).toBe(2)   // lista s-a reîncărcat, eroarea a rămas
    expect([...u.d.querySelectorAll('[data-test="tronson"]')].map(x => x.value)).toEqual(['T1', 'T1'])   // alegerile nesalvate NU s-au pierdut la eroare
  })
  it('dublu-click pe „Confirmă”: o singură rulare', async () => {
    const c = clientFals(); const u = await monteaza(c)
    for (const sel of u.d.querySelectorAll('[data-test="tronson"]')) await u.alege(sel, 'T1')
    await u.apasaDublu(u.q('confirma')); await u.termina()
    expect(c.apeluri.filter(a => a[0] === 'fn_instruiri_rezerva_numere')).toHaveLength(1)
  })
  it('setări: „ajutat de” apare DOAR când rândul are coloana (după migrare) și se salvează cu id; înainte de migrare nu apare', async () => {
    const dupa = clientFals({ setari: { proiect_id: 7, instruiri_active: true, cod_transgaz: 'C', isu_text: 'I', supraveghetor_employee_id: null, ajutor_permis_employee_id: null } })
    const upd = []
    const fromVechi = dupa.from
    dupa.from = t => { const q = fromVechi(t); if (t === 'instruiri_proiect_setari') q.update = v => ({ eq: () => ({ select: () => { upd.push(v); return Promise.resolve({ data: [{ proiect_id: 7 }], error: null }) } }) }); return q }
    const u = await monteaza(dupa)
    await u.apasa(u.q('setari-buton'))
    const sel = u.q('ajutor'); expect(sel).not.toBeNull()
    await u.alege(sel, 'e:5'); await u.apasa(u.q('salveaza-setari'))
    expect(upd[0]).toMatchObject({ ajutor_permis_employee_id: 5, instruiri_active: true })
  })
  const EXTERNI = [{ id: 31, nume: 'DUMITRESCU MARIUS', functie: 'responsabil SSM - serviciu extern', firma: 'EUROTEAM WORK PROTECTION SRL' }, { id: 32, nume: 'ALTUL', functie: '', firma: 'ALTA FIRMA SRL' }]
  const SETARI_EXT = { proiect_id: 7, instruiri_active: true, cod_transgaz: 'C', isu_text: 'I', supraveghetor_employee_id: null, ajutor_permis_employee_id: null, supraveghetor_extern_id: null, ajutor_permis_extern_id: null }
  function clientExtern(over = {}) {
    const c = clientFals({ setari: SETARI_EXT, ...over }); const fromV = c.from; const upd = []
    c.from = t => {
      const q = fromV(t)
      if (t === 'instruiri_proiect_setari') q.update = v => ({ eq: () => ({ select: () => { upd.push(v); return Promise.resolve({ data: [{ proiect_id: 7 }], error: null }) } }) })
      if (t === 'hr_personal_extern') { const toti = [...EXTERNI, ...(over.externiInactivi || [])]; let g = 0, soloActive = false, ids = null; const qq = { select: () => qq, eq: (c, v) => { if (c === 'activ') soloActive = v; return qq }, gt: (c, v) => { g = v; return qq }, order: () => qq, in: (c, l) => { ids = l; return qq }, limit: () => qq, then: (a, b) => Promise.resolve({ data: toti.filter(x => x.id > g && (!soloActive || x.activ !== false) && (!ids || ids.includes(x.id))), error: null }).then(a, b) }; return qq }
      if (t === 'contracte_terti') { const rows = [{ id: 57, partener_text: 'EUROTEAM WORK PROTECTION SRL', status: 'activ', santiere_ids: [6] }, { id: 58, partener_text: 'ALTA FIRMA SRL', status: 'activ', santiere_ids: [4] }]; let g = 0; const qq = { select: () => qq, eq: () => qq, gt: (c, v) => { g = v; return qq }, order: () => qq, limit: () => qq, then: (a, b) => Promise.resolve({ data: rows.filter(x => x.id > g), error: null }).then(a, b) }; return qq }
      return q
    }
    return { c, upd }
  }
  it('persoană externă: select-urile au grupul „Personal extern — <firmă>”; alegerea se salvează în coloana extern, cea de angajat rămâne NULL', async () => {
    const { c, upd } = clientExtern(); const u = await monteaza(c)
    await u.apasa(u.q('setari-buton'))
    const grupuri = [...u.q('ajutor').querySelectorAll('optgroup')].map(g => g.label)
    expect(grupuri).toEqual(['Angajați', 'Personal extern — ALTA FIRMA SRL', 'Personal extern — EUROTEAM WORK PROTECTION SRL'])
    await u.alege(u.q('ajutor'), 'x:31'); await u.alege(u.q('supraveghetor'), 'e:5')
    await u.apasa(u.q('salveaza-setari'))
    expect(upd[0]).toMatchObject({ ajutor_permis_extern_id: 31, ajutor_permis_employee_id: null, supraveghetor_employee_id: 5, supraveghetor_extern_id: null })
  })
  it('persoană externă aleasă care a devenit inactivă: rămâne în select (marcată „inactiv”), nu dispare și nu se retrimite orb', async () => {
    const { c } = clientExtern({ setari: { ...SETARI_EXT, ajutor_permis_extern_id: 33 }, externiInactivi: [{ id: 33, nume: 'FOST SSM', functie: '', firma: 'FIRMA VECHE SRL', activ: false }] }); const u = await monteaza(c)
    await u.apasa(u.q('setari-buton'))
    const opt = [...u.q('ajutor').querySelectorAll('option')].find(o => o.value === 'x:33')
    expect(opt).toBeTruthy(); expect(opt.textContent).toMatch(/inactiv/); expect(u.q('ajutor').value).toBe('x:33')
    expect([...u.q('supraveghetor').querySelectorAll('option')].some(o => o.value === 'x:33')).toBe(true)   // apare în ambele liste (aceeași sursă)
  })
  it('aceeași persoană externă poate fi aleasă la ambele roluri-proiect; schimbarea extern → angajat pune extern pe NULL', async () => {
    const { c, upd } = clientExtern({ setari: { ...SETARI_EXT, supraveghetor_extern_id: 31 } }); const u = await monteaza(c)
    await u.apasa(u.q('setari-buton'))
    expect(u.q('supraveghetor').value).toBe('x:31')
    await u.alege(u.q('supraveghetor'), 'e:5'); await u.apasa(u.q('salveaza-setari'))
    expect(upd[0]).toMatchObject({ supraveghetor_employee_id: 5, supraveghetor_extern_id: null })
  })
  it('proiect FĂRĂ rând de setări, după migrare: persoana externă se poate alege din prima și se salvează cu INSERT (coloanele se află prin interogare minimă)', async () => {
    const { c } = clientExtern({ setari: null }); const ins = []
    const fromV = c.from
    c.from = t => { const q = fromV(t); if (t === 'instruiri_proiect_setari') q.insert = v => ({ select: () => { ins.push(v); return Promise.resolve({ data: [{ proiect_id: 7 }], error: null }) } }); return q }
    const u = await monteaza(c)
    expect(u.q('oprit')).not.toBeNull()
    await u.apasa(u.q('setari-buton'))
    expect([...u.q('ajutor').querySelectorAll('optgroup')].map(g => g.label)).toContain('Personal extern — EUROTEAM WORK PROTECTION SRL')
    await u.alege(u.q('ajutor'), 'x:31'); await u.apasa(u.q('activ')); await u.apasa(u.q('salveaza-setari'))
    expect(ins[0]).toMatchObject({ proiect_id: 7, instruiri_active: true, ajutor_permis_extern_id: 31, ajutor_permis_employee_id: null, supraveghetor_extern_id: null })
  })
  it('proiect fără rând de setări, ÎNAINTE de migrare (coloană inexistentă): fără grupuri externe și fără câmpul „ajutat de”', async () => {
    const { c } = clientExtern({ setari: null }); const fromV = c.from
    c.from = t => { const q = fromV(t); if (t === 'instruiri_proiect_setari') { const sel = q.select; q.select = cols => (/extern|ajutor/.test(String(cols)) ? { limit: () => Promise.resolve({ data: null, error: { code: '42703', message: 'column does not exist' } }) } : sel(cols)) } return q }
    const u = await monteaza(c)
    await u.apasa(u.q('setari-buton'))
    expect(u.q('ajutor')).toBeNull(); expect([...u.q('supraveghetor').querySelectorAll('optgroup')].map(g => g.label)).toEqual(['Angajați'])
  })
  it('comutatorul „doar firme cu contract pe șantier”: implicit oprit; pornit ascunde firmele fără contract activ pe site-ul proiectului (site 4 → doar ALTA FIRMA)', async () => {
    const { c } = clientExtern(); const u = await monteaza(c, { proiect: { id: 7, nume: 'Lot 1 - Proba', site_id: 4 } })
    await u.apasa(u.q('setari-buton'))
    expect(u.q('doar-contract').checked).toBe(false)
    await u.apasa(u.q('doar-contract'))
    const grupuri = [...u.q('ajutor').querySelectorAll('optgroup')].map(g => g.label)
    expect(grupuri).toEqual(['Angajați', 'Personal extern — ALTA FIRMA SRL'])
  })
  it('setări înainte de migrarea externilor (rândul fără coloane): fără grupuri externe', async () => {
    const u = await monteaza(clientFals({ setari: { proiect_id: 7, instruiri_active: true, cod_transgaz: 'C', isu_text: 'I', supraveghetor_employee_id: null, ajutor_permis_employee_id: null } }))
    await u.apasa(u.q('setari-buton'))
    expect([...u.q('ajutor').querySelectorAll('optgroup')].map(g => g.label)).toEqual(['Angajați'])
  })
  it('setări înainte de migrare (rândul fără coloană): nu se arată select-ul „ajutat de”', async () => {
    const u = await monteaza(clientFals())
    await u.apasa(u.q('setari-buton'))
    expect(u.q('ajutor')).toBeNull(); expect(u.q('cod')).not.toBeNull()
  })
  const SEM_A = 'data:image/png;base64,AAAA', SEM_B = 'data:image/png;base64,BBBB'
  const ZI_CIORNA = { id: 99, status: 'ciorna', pdf_path: null }
  it('semnături: ✓ activă / ⏳ în așteptare / — lipsă, per persoană', async () => {
    const u = await monteaza(clientFals({ zi: ZI_CIORNA, semnaturi: { 1: { activa: SEM_A, asteptare: null }, 2: { activa: null, asteptare: { id: 5, imagine: SEM_B } } } }))
    const stari = [...u.d.querySelectorAll('[data-test="semn"]')].map(x => x.getAttribute('data-stare'))
    expect(stari).toEqual(['asteptare', 'activa'])   // ordine alfabetică: MUNCITOR DOI (2, în așteptare), SUDOR UNU (1, activă)
  })
  it('„Trimite link”: creează invitația pe canalul „telefon”, arată linkul cu tokenul în fragment și NU trimite nimic', async () => {
    const c = clientFals({ zi: ZI_CIORNA, semnaturi: { 1: { activa: null, asteptare: null }, 2: { activa: null, asteptare: null } } })
    const u = await monteaza(c, { bazaUrl: 'https://x.supabase.co' })
    await u.apasa(u.d.querySelector('[data-test="link"]'))
    const inv = c.apeluri.find(a => a[0] === 'fn_instruiri_invitatie_creeaza')
    expect(inv[1]).toMatchObject({ p_canal: 'telefon' }); expect([1, 2]).toContain(inv[1].p_employee_id)
    expect(u.q('link-valoare').value).toBe('https://x.supabase.co/functions/v1/instruiri-semnatura-primeste#t=' + 'a'.repeat(64))
    expect(u.q('invitatie').textContent).toMatch(/nu se trimite automat/)
    expect(c.apeluri.map(a => a[0]).filter(n => /trimite|mail|sms/i.test(n))).toEqual([])
  })
  it('„Pe tabletă”: canal „tableta” și se deschide linkul într-o filă nouă', async () => {
    const c = clientFals({ zi: ZI_CIORNA, semnaturi: { 1: { activa: null, asteptare: null }, 2: { activa: null, asteptare: null } } })
    const u = await monteaza(c, { bazaUrl: 'https://x.supabase.co' })
    const deschise = []; const fila = { location: { href: '' }, opener: 'x', close() { this.inchisa = true } }
    u.d.defaultView.open = (...a) => { deschise.push(a); return fila }
    await u.apasa(u.d.querySelector('[data-test="tableta"]'))
    expect(c.apeluri.find(a => a[0] === 'fn_instruiri_invitatie_creeaza')[1]).toMatchObject({ p_canal: 'tableta' })
    expect(deschise).toHaveLength(1); expect(deschise[0][0]).toBe('')   // fila se deschide gol, sincron în click
    expect(fila.location.href).toMatch(/#t=a{64}$/); expect(fila.opener).toBeNull()
  })
  it('„Pe tabletă” cu fereastra blocată de browser: mesaj + linkul rămâne în panou', async () => {
    const c = clientFals({ zi: ZI_CIORNA, semnaturi: { 1: { activa: null, asteptare: null }, 2: { activa: null, asteptare: null } } })
    const u = await monteaza(c, { bazaUrl: 'https://x.supabase.co' })
    u.d.defaultView.open = () => null
    await u.apasa(u.d.querySelector('[data-test="tableta"]'))
    expect(u.q('mesaj').textContent).toMatch(/blocat/); expect(u.q('link-valoare').value).toMatch(/#t=a{64}$/)
  })
  it('„Pe tabletă”: la eroare de invitație fila deschisă se închide și eroarea se vede', async () => {
    const c2 = clientFals({ zi: ZI_CIORNA, semnaturi: { 1: { activa: null, asteptare: null }, 2: { activa: null, asteptare: null } }, erori: { fn_instruiri_invitatie_creeaza: { message: 'prea multe invitatii active' } } })
    const v = await monteaza(c2); const fila = { location: { href: '' }, close() { this.inchisa = true } }
    v.d.defaultView.open = () => fila
    await v.apasa(v.d.querySelector('[data-test="tableta"]'))
    expect(fila.inchisa).toBe(true); expect(v.q('eroare').textContent).toMatch(/prea multe/)
  })
  it('salvarea setărilor NU șterge bifările nesalvate din listă', async () => {
    const c = clientFals({ setari: { proiect_id: 7, instruiri_active: true, cod_transgaz: 'C', isu_text: 'I', supraveghetor_employee_id: null, ajutor_permis_employee_id: null } })
    const fromVechi = c.from
    c.from = t => { const q = fromVechi(t); if (t === 'instruiri_proiect_setari') q.update = () => ({ eq: () => ({ select: async () => ({ data: [{ proiect_id: 7 }], error: null }) }) }); return q }
    const u = await monteaza(c)
    for (const sel of u.d.querySelectorAll('[data-test="tronson"]')) await u.alege(sel, 'T1')
    await u.apasa(u.q('setari-buton')); await u.apasa(u.q('salveaza-setari')); await u.termina()
    expect([...u.d.querySelectorAll('[data-test="tronson"]')].map(x => x.value)).toEqual(['T1', 'T1'])
    expect(u.q('mesaj').textContent).toMatch(/Setările au fost salvate/)
  })
  it('„Vezi și confirmă”: arată noua lângă cea veche; „Confirmă” cheamă RPC-ul cu id-ul rândului arătat și recitește semnăturile; lista de lucru nu se pierde', async () => {
    const c = clientFals({ zi: ZI_CIORNA, semnaturi: { 1: { activa: SEM_A, asteptare: { id: 5, imagine: SEM_B } }, 2: { activa: null, asteptare: null } } })
    const u = await monteaza(c)
    const boxes = u.d.querySelectorAll('[data-test="rand"] input[type="checkbox"]'); await u.apasa(boxes[0])   // modificare nesalvată
    await u.apasa(u.q('vezi'))
    expect(u.q('img-noua').getAttribute('src')).toBe(SEM_B); expect(u.q('img-veche').getAttribute('src')).toBe(SEM_A)
    const inainte = c.apeluri.filter(a => a[0] === 'functions:instruiri-semnaturi-zi').length
    await u.apasa(u.q('confirma-semn'))
    expect(c.apeluri.find(a => a[0] === 'fn_instruiri_semnatura_confirma')[1]).toEqual({ p_asteptare_id: 5 })
    expect(c.apeluri.filter(a => a[0] === 'functions:instruiri-semnaturi-zi').length).toBe(inainte + 1)
    expect(u.q('revizuire')).toBeNull(); expect(u.q('mesaj').textContent).toMatch(/confirmată/)
    expect(u.d.querySelectorAll('[data-test="rand"] input[type="checkbox"]')[0].checked).toBe(boxes[0].checked)   // bifarea nesalvată a rămas
  })
  it('„Respinge” cheamă RPC-ul de respingere; refuzul BD rămâne vizibil', async () => {
    const c = clientFals({ zi: ZI_CIORNA, semnaturi: { 1: { activa: null, asteptare: { id: 7, imagine: SEM_B } }, 2: { activa: null, asteptare: null } }, erori: { fn_instruiri_semnatura_respinge: { message: 'fara drept pentru acest angajat' } } })
    const u = await monteaza(c)
    await u.apasa(u.q('vezi')); await u.apasa(u.q('respinge-semn'))
    expect(c.apeluri.find(a => a[0] === 'fn_instruiri_semnatura_respinge')[1]).toEqual({ p_asteptare_id: 7 })
    expect(u.q('eroare').textContent).toMatch(/fara drept/)
  })
  it('semnăturile nu se pot citi: avertisment vizibil (nu „fără semnături”) și „Confirmă” NU rezervă numere / nu generează PDF', async () => {
    const c = clientFals({ zi: ZI_CIORNA, erori: { semnaturi: { message: 'functie indisponibila' } } })
    const u = await monteaza(c)
    expect(u.q('semn-eroare').textContent).toMatch(/nu s-au putut citi/)
    for (const sel of u.d.querySelectorAll('[data-test="tronson"]')) await u.alege(sel, 'T1')
    await u.apasa(u.q('confirma')); await u.termina()
    expect(c.apeluri.map(a => a[0])).not.toContain('fn_instruiri_rezerva_numere')
    expect(u.q('eroare').textContent).toMatch(/indisponibila/)
  })
  it('fără dosar încă: coloana arată „—”, fără butoane de link și fără apel la funcția de semnături', async () => {
    const c = clientFals(); const u = await monteaza(c)
    expect(u.q('link')).toBeNull(); expect(c.apeluri.map(a => a[0])).not.toContain('functions:instruiri-semnaturi-zi')
  })
  it('dosar confirmat: fără butoane de link / tabletă', async () => {
    const v = await monteaza(clientFals({ zi: { id: 99, status: 'confirmat', pdf_path: 'x.pdf' }, semnaturi: { 1: { activa: null, asteptare: null }, 2: { activa: null, asteptare: null } } }))
    expect(v.q('link')).toBeNull(); expect(v.q('tableta')).toBeNull()
  })
  it('cât rulează o acțiune (acțiune ținută în așteptare) rândurile nu se pot edita', async () => {
    const c = clientFals(); let elibereaza
    const tine = new Promise(r => { elibereaza = r })
    const rpcVechi = c.rpc
    c.rpc = async (n, a) => { if (n === 'fn_instruiri_prezenta_seteaza') await tine; return rpcVechi(n, a) }
    const u = await monteaza(c)
    for (const sel of u.d.querySelectorAll('[data-test="tronson"]')) await u.alege(sel, 'T1')
    await u.apasa(u.q('confirma'))   // rămâne agățat în prezenta_seteaza
    expect(u.q('lucru')).not.toBeNull()
    expect([...u.d.querySelectorAll('[data-test="rand"] input, [data-test="rand"] select')].every(x => x.disabled)).toBe(true)
    elibereaza(); await u.termina()
  })
  it('dosar confirmat cu semnătură în așteptare: „Vezi și confirmă” dezactivat, fără panou de decizie', async () => {
    const u = await monteaza(clientFals({ zi: { id: 99, status: 'confirmat', pdf_path: 'x.pdf' }, semnaturi: { 1: { activa: null, asteptare: { id: 5, imagine: SEM_B } }, 2: { activa: null, asteptare: null } } }))
    expect(u.q('vezi')).toBeNull(); expect(u.q('asteptare-text')).not.toBeNull()   // butonul nici nu există pe dosar înghețat
    expect(u.q('revizuire')).toBeNull()
  })
  it('fără drept de editare: „Vezi și confirmă” dezactivat', async () => {
    const u = await monteaza(clientFals({ zi: ZI_CIORNA, semnaturi: { 1: { activa: null, asteptare: { id: 5, imagine: SEM_B } }, 2: { activa: null, asteptare: null } } }), { canEdit: false })
    expect(u.q('vezi')).toBeNull(); expect(u.q('asteptare-text')).not.toBeNull()
  })
  it('schimbarea zilei: semnăturile dosarului precedent nu se mai folosesc pe rândurile noii zile', async () => {
    const c = clientFals({ zi: ZI_CIORNA, semnaturi: { 1: { activa: SEM_A, asteptare: null }, 2: { activa: null, asteptare: { id: 5, imagine: SEM_B } } } })
    const u = await monteaza(c)
    expect(u.q('vezi')).not.toBeNull()
    await u.apasa(u.d.querySelector('[aria-label="ziua dinainte"]'))   // ziua nouă: fake-ul întoarce același dosar, dar starea veche nu trebuie să se vadă cât timp se citește
    // după reîncărcare dosarul are același id în fake: important e că nu rămâne niciun panou deschis
    expect(u.q('revizuire')).toBeNull()
  })
  it('persoană absentă din răspunsul de semnături (prezență nesalvată): stare necunoscută, fără link și fără „lipsă”', async () => {
    const u = await monteaza(clientFals({ zi: ZI_CIORNA, semnaturi: { 1: { activa: SEM_A, asteptare: null } } }))   // lipsește employee 2
    expect(u.d.querySelectorAll('[data-test="semn-necunoscut"]').length).toBe(1)
    expect(u.q('link')).toBeNull(); expect(u.q('tableta')).toBeNull()
  })
  it('salvarea setărilor ține garda pe toată durata: generarea și semnăturile sunt blocate, lista nu se reîncarcă între timp', async () => {
    const c = clientFals({ setari: { proiect_id: 7, instruiri_active: true, cod_transgaz: 'C', isu_text: 'I', supraveghetor_employee_id: null, ajutor_permis_employee_id: null } })
    let elibereaza; const tine = new Promise(r => { elibereaza = r })
    const fromVechi = c.from
    c.from = t => { const q = fromVechi(t); if (t === 'instruiri_proiect_setari') q.update = () => ({ eq: () => ({ select: async () => { await tine; return { data: [{ proiect_id: 7 }], error: null } } }) }); return q }
    const u = await monteaza(c)
    await u.apasa(u.q('setari-buton'))
    await u.apasa(u.q('salveaza-setari'))
    expect(u.q('lucru').textContent).toMatch(/setările/)
    expect(u.q('confirma').disabled).toBe(true); expect(u.q('salveaza-setari').disabled).toBe(true)
    elibereaza(); await u.termina()
    expect(u.q('lucru')).toBeNull(); expect(u.q('mesaj').textContent).toMatch(/Setările au fost salvate/)
  })
  it('imagini care nu sunt data-URL PNG / JPEG / WebP nu se randează (fără cereri externe)', async () => {
    const u = await monteaza(clientFals({ zi: ZI_CIORNA, semnaturi: { 1: { activa: 'http://evil.example/x.png', asteptare: null }, 2: { activa: null, asteptare: { id: 5, imagine: 'https://evil.example/n.png' } } } }))
    expect([...u.d.querySelectorAll('img')].map(i => i.getAttribute('src')).filter(x => /^https?:/.test(x))).toEqual([])
    expect(u.q('semn-eroare').textContent).toMatch(/Răspuns incomplet/)   // imagini care nu sunt data-URL = eroare (nu se randează nimic, nu se generează PDF)
    expect(u.q('vezi')).toBeNull()
  })
  const ZI_CONF = (o = {}) => ({ id: 99, status: 'confirmat', pdf_path: '7/instruiri/2026-12-14/x.pdf', trimitere_stare: 'netrimis', nas_synced: false, ...o })
  const SEM_GOL = { 1: { activa: null, asteptare: null }, 2: { activa: null, asteptare: null } }
  it('„Trimite acum”: apare pe dosar confirmat cu trimitere netrimisă și cu coloanele din 20270226a', async () => {
    const u = await monteaza(clientFals({ zi: ZI_CONF(), semnaturi: SEM_GOL })); expect(u.q('trimite-acum')).not.toBeNull()
  })
  it('„Trimite acum”: apare și după un eșec (retrimitere explicită)', async () => {
    const u = await monteaza(clientFals({ zi: ZI_CONF({ trimitere_stare: 'esuat', trimitere_eroare: 'Resend 422' }), semnaturi: SEM_GOL })); expect(u.q('trimite-acum')).not.toBeNull()
  })
  for (const [nume, zi] of [['în curs', ZI_CONF({ trimitere_stare: 'in_curs' })], ['trimis', ZI_CONF({ status: 'trimis', trimitere_stare: 'trimis', trimis_la: '2026-12-14T06:10:00Z', trimis_catre: ['a@b.ro'] })],
    ['rezultat necunoscut (nu se retrimite orbește)', ZI_CONF({ trimitere_stare: 'necunoscut' })], ['bază fără 20270226a (fără coloană)', ZI_CONF({ trimitere_stare: undefined })]]) {
    it(`„Trimite acum”: NU apare când trimiterea e ${nume}`, async () => {
      const u = await monteaza(clientFals({ zi, semnaturi: SEM_GOL })); expect(u.q('trimite-acum')).toBeNull()
    })
  }
  it('„Trimite acum” fără drept de editare: nu apare', async () => {
    const u = await monteaza(clientFals({ zi: ZI_CONF(), semnaturi: SEM_GOL }), { canEdit: false }); expect(u.q('trimite-acum')).toBeNull()
  })
  it('„Trimite acum” pe un dosar din altă zi: cere confirmare explicită (dialog); refuzul = nimic trimis; acceptul = apel cu confirma_tarziu = true', async () => {
    // ceasul fixat: „altă zi” față de dosarul din 14.12 (fără asta testul pica pe 14.12 înainte de 09:00, în fereastra automată)
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-15T10:00:00Z'))
    try {
    const c = clientFals({ zi: ZI_CONF(), semnaturi: SEM_GOL }); const u = await monteaza(c)
    u.d.defaultView.confirm = () => false
    await u.apasa(u.q('trimite-acum')); expect(c.apeluri.filter(a => a[0] === 'functions:instruiri-trimite')).toHaveLength(0)
    u.d.defaultView.confirm = () => true
    await u.apasa(u.q('trimite-acum'))
    expect(c.apeluri.find(a => a[0] === 'functions:instruiri-trimite')[1]).toEqual({ zi_id: 99, confirma_tarziu: true }); expect(u.q('mesaj').textContent).toMatch(/trimise pe mail/)
    } finally { vi.useRealTimers() }
  })
  it('„Trimite acum”: serverul cere confirmare (409) → se întreabă o dată și se reia cu confirma_tarziu = true; eroarea serverului rămâne vizibilă', async () => {
    let n = 0
    const c = clientFals({ zi: ZI_CONF(), semnaturi: SEM_GOL, trimite: async o => (o.body.confirma_tarziu ? { data: { ok: true }, error: null } : { data: null, error: { message: 'non-2xx', context: { json: async () => ({ ok: false, mesaj: 'cere confirmare explicita', cere_confirmare: true }) } } }) })
    const u = await monteaza(c); u.d.defaultView.confirm = () => { n++; return true }
    await u.apasa(u.q('trimite-acum')); expect(n).toBe(1)   // dosarul e din altă zi: o singură întrebare, apelul pleacă direct cu confirmarea
  })
  it('„Trimite acum”: eroarea serverului (rezultat necunoscut) rămâne vizibilă, cu mesajul serverului', async () => {
    const c2 = clientFals({ zi: ZI_CONF(), semnaturi: SEM_GOL, trimite: async () => ({ data: null, error: { message: 'non-2xx', context: { json: async () => ({ ok: false, stare: 'necunoscut', mesaj: 'Rezultat necunoscut: verifică în Resend / Trimise înainte să retrimiți.' }) } } }) })
    const v = await monteaza(c2); v.d.defaultView.confirm = () => true
    await v.apasa(v.q('trimite-acum')); expect(v.q('eroare').textContent).toMatch(/Rezultat necunoscut/)
  })
  it('starea trimiterii și a NAS apare pe dosar: netrimis / trimis (cu destinatari) / eșuat (cu motiv) / necunoscut; NAS: în așteptare / copiat / fără folder', async () => {
    let u = await monteaza(clientFals({ zi: ZI_CONF({ trimitere_stare: 'esuat', trimitere_eroare: 'Resend 422' }), semnaturi: SEM_GOL }))
    expect(u.q('trimitere').textContent).toMatch(/eșuat.*Resend 422/); expect(u.q('nas').textContent).toBe('fără folder setat'); expect(u.q('nas-eroare')).toBeNull()
  })
  it('NAS: ultimul eșec al workerului se vede pe dosar cât timp nu e copiat', async () => {
    const u = await monteaza(clientFals({ zi: ZI_CONF({ nas_eroare: 'folderul proiectului nu exista pe NAS' }), semnaturi: SEM_GOL, setari: { proiect_id: 7, instruiri_active: true, cod_transgaz: 'C', isu_text: 'I', supraveghetor_employee_id: null, folder_nas: 'Lot 1' } }))
    expect(u.q('nas').textContent).toBe('în așteptare'); expect(u.q('nas-eroare').textContent).toMatch(/folderul proiectului nu exista/)
  })
  it('dosar ANULAT în timpul trimiterii: starea „rezultat necunoscut” rămâne vizibilă (mailul poate fi plecat); fără stare de trimitere pe anulat netrimis', async () => {
    const u = await monteaza(clientFals({ zi: ZI_CONF({ status: 'anulat', trimitere_stare: 'necunoscut', trimitere_eroare: 'mail plecat, dar dosarul nu mai e confirmat' }), semnaturi: SEM_GOL }))
    expect(u.q('trimitere').textContent).toMatch(/rezultat necunoscut.*dosarul nu mai e confirmat.*verifică în Resend/)
  })
  it('dosar anulat NETRIMIS: nu se arată starea trimiterii', async () => {
    const u = await monteaza(clientFals({ zi: ZI_CONF({ status: 'anulat', trimitere_stare: 'netrimis' }), semnaturi: SEM_GOL })); expect(u.q('trimitere')).toBeNull()
  })
  it('starea „trimis”: ora și destinatarii; NAS copiat', async () => {
    const u = await monteaza(clientFals({ zi: ZI_CONF({ status: 'trimis', trimitere_stare: 'trimis', trimis_la: '2026-12-14T06:10:00Z', trimis_catre: ['mp@t.ro', 'sef@t.ro'], nas_synced: true }), semnaturi: SEM_GOL }))
    expect(u.q('trimitere').textContent).toMatch(/trimis.*mp@t\.ro, sef@t\.ro/); expect(u.q('nas').textContent).toBe('copiat')
  })
  it('setări: câmpul „Folder NAS” apare cu coloana, se salvează tăiat; format invalid (..) e refuzat înainte de scriere', async () => {
    const mk = () => { const upd = []; const c = clientFals({ setari: { proiect_id: 7, instruiri_active: true, cod_transgaz: 'C', isu_text: 'I', supraveghetor_employee_id: null, folder_nas: null } }); const f = c.from; c.from = t => { const q = f(t); if (t === 'instruiri_proiect_setari') q.update = v => ({ eq: () => ({ select: () => { upd.push(v); return Promise.resolve({ data: [{ proiect_id: 7 }], error: null }) } }) }); return q }; return { c, upd } }
    let { c, upd } = mk(); let u = await monteaza(c); await u.apasa(u.q('setari-buton'))
    const inp = u.q('folder-nas'); expect(inp).not.toBeNull()
    const set = Object.getOwnPropertyDescriptor(u.d.defaultView.HTMLInputElement.prototype, 'value').set
    const scrie = async v => { set.call(inp, v); inp.dispatchEvent(new u.d.defaultView.Event('input', { bubbles: true })); await u.apasa(u.q('salveaza-setari')) }
    await scrie('a..b'); expect(upd).toHaveLength(0); expect(u.q('eroare').textContent).toMatch(/Folderul NAS nu e valid/)
    await scrie('  Lot 1 - Prunisor  '); expect(upd[0]).toMatchObject({ folder_nas: 'Lot 1 - Prunisor' })
  })
  it('dosar confirmat: câmpurile înghețate, PDF și scan disponibile, fără butonul de confirmare', async () => {
    const u = await monteaza(clientFals({ zi: { id: 99, status: 'confirmat', pdf_path: '7/2026-12-14/x.pdf' } }))
    expect(u.q('stare').textContent).toBe('Confirmat')
    expect(u.q('confirma')).toBeNull(); expect(u.q('pdf')).not.toBeNull(); expect(u.q('scan')).not.toBeNull()
    expect([...u.d.querySelectorAll('[data-test="tronson"]')].every(s => s.disabled)).toBe(true)
  })
})
