// Teste de componentă (CTC S9a): filele „🔥 WPS și sudori” și „✍️ Semnatari” montate cu react-dom în jsdom, cu un client Supabase FALS (fără rețea).
// Scenariile (așteptările din docs/ctc/S9A_WPS_SUDORI.md): fără migrare = „încă neactiv”, fără scrieri; editorul vede acțiunile, cititorul nu; lista
// persoanelor la plafonul serverului = eroare vizibilă (nu listă tăiată); verificarea se citește pe pagini de RÂNDURI cu cursorul (execuție, sudor) până la
// pagina goală, fără rânduri pierdute; corectura unei execuții trimite execuția citită (CAS pe identitate); Semnatari: 42501 afișat, nu listă goală.
// jsdom nu e dependență a proiectului: se caută în node_modules sau în REDARI_JSDOM_DIR. Fără el, suita e SĂRITĂ VIZIBIL.
import React from 'react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import path from 'node:path'

const fals = vi.hoisted(() => ({ cont: 'cont-A', rpc: [], tabele: {}, rpcRaspuns: null, nepermise: [], ascultatori: [] }))
vi.mock('../lib/supabase.js', () => {
  const constructor = (tabel) => {
    const f = []
    let lim = null
    const q = {
      select: () => q, order: () => q,
      eq: (c, v) => { f.push(r => r[c] === v); return q },
      gt: (c, v) => { f.push(r => r[c] > v); return q },
      in: (c, v) => { f.push(r => v.includes(r[c])); return q },
      limit: (n) => { lim = n; return q },
      then: (a, b) => {
        let d = (fals.tabele[tabel] || []).filter(r => f.every(p => p(r)))
        if (lim != null) d = d.slice(0, lim)
        return Promise.resolve({ data: d, error: null }).then(a, b)
      },
    }
    return q
  }
  return { supabase: {
    auth: {
      getSession: async () => ({ data: { session: fals.cont ? { user: { id: fals.cont } } : null }, error: null }),
      onAuthStateChange: (f) => { fals.ascultatori.push(f); return { data: { subscription: { unsubscribe: () => { fals.ascultatori = fals.ascultatori.filter(x => x !== f) } } } } },
    },
    rpc: async (nume, args) => {
      fals.rpc.push([nume, args])
      // accesul pe proiect al Execuției (aceeași regulă ca serverul): proiectele din `nepermise` sunt refuzate contului
      if (nume === 'fn_executie_proiect_permis') return { data: !fals.nepermise.includes(args.p_proiect), error: null, status: 200 }
      return fals.rpcRaspuns(nume, args)
    },
    from: (t) => constructor(t),
  } }
})
import CtcWpsSudori from './CtcWpsSudori.jsx'
import CtcSemnatari from './CtcSemnatari.jsx'

let JSDOM = null
const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
const MOTIV_SARIT = 'SĂRIT: lipsește jsdom (nu e dependență a proiectului; rulează cu REDARI_JSDOM_DIR=<dir cu jsdom instalat>)'
if (!JSDOM) console.warn(`[CtcWpsSudori.test] ${MOTIV_SARIT}`)
const dom = JSDOM ? describe : describe.skip
const numeDom = t => (JSDOM ? t : `${t} — ${MOTIV_SARIT}`)

let curata = []
afterEach(() => { [...curata].reverse().forEach(f => f()); curata = [] })

async function monteaza(element, parte) {
  const j = new JSDOM('<!doctype html><div id="r"></div>', { pretendToBeVisual: true, url: 'https://erp.local/' })
  const vechi = { window: globalThis.window, document: globalThis.document, localStorage: globalThis.localStorage }
  Object.assign(globalThis, { window: j.window, document: j.window.document, localStorage: j.window.localStorage })
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  if (parte) j.window.localStorage.setItem('ctc_s9a_parte', parte)
  const { createRoot } = await import('react-dom/client')
  const act = React.act || (await import('react-dom/test-utils')).act
  const root = createRoot(j.window.document.getElementById('r'))
  const d = j.window.document
  const asteapta = async () => { await act(async () => { for (let i = 0; i < 80; i++) await Promise.resolve() }) }
  await act(async () => { root.render(element) })
  await asteapta()
  curata.push(() => { act(() => root.unmount()); Object.assign(globalThis, vechi) })
  const butoane = text => [...d.querySelectorAll('button')].filter(x => x.textContent.includes(text))
  const apasa = async el => { await act(async () => { el.dispatchEvent(new j.window.MouseEvent('click', { bubbles: true })) }); await asteapta() }
  const alege = async (el, v) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(j.window.HTMLSelectElement.prototype, 'value').set.call(el, v)
      el.dispatchEvent(new j.window.Event('change', { bubbles: true }))
    })
    await asteapta()
  }
  return { j, d, butoane, apasa, alege, asteapta, text: () => d.body.textContent }
}

const OPT = { tipuri_procedura: ['wps', 'wpqr'], procedee: ['111', '135', '136'], material_grupe: ['1.2'], pozitii: ['H-L045'], tip_imbinare: ['BW'],
  roluri: ['ctc', 'rte'], roluri_hr: { rte: ['RTE'] }, roluri_rubrica: ['ctc'], roluri_fara_sursa: ['isc'], poanson_re: '^[A-Z0-9][A-Z0-9.-]{0,19}$', remediere_max: 9 }
const PROC = { id: 1, tip: 'wps', numar: 'WPS-1', revizie: 'A', data_emitere: '2025-01-01', valabil_pana: null, fara_expirare: true, procedee: ['135'], material_grupe: ['1.2'],
  grosime_min_mm: 6.3, grosime_max_mm: 12.5, diametru_min_mm: 219.1, diametru_max_mm: 711, pozitii: ['H-L045'], tip_imbinare: ['BW'], stare: 'activa', fisier_path: null }
// raspunsurile RPC de baza (scriere = drept editor dupa `scriere`)
const baza = ({ scriere = true, persoane = [] } = {}) => (nume, args) => {
  if (nume === 'fn_ctc_sudare_optiuni') return { data: OPT, error: null, status: 200 }
  if (nume === 'fn_ctc_drept') return { data: args.p_scriere ? scriere : true, error: null, status: 200 }
  if (nume === 'fn_ctc_sudori_persoane') return { data: persoane, error: null, status: 200 }
  return { data: null, error: { message: 'Failed to fetch' }, status: 0 }
}
const pregateste = (o) => { fals.cont = 'cont-A'; fals.rpc = []; fals.nepermise = []; fals.ascultatori = []; fals.tabele = { ctc_proceduri_sudare: [PROC], ctc_poansoane: [], ctc_wps_wpqr: [], ctc_sudare_intentii: [] }; fals.rpcRaspuns = baza(o) }

dom('CtcWpsSudori (S9a)', () => {
  it(numeDom('fără migrare: „încă neactiv”, nicio scriere, niciun buton de acțiune'), async () => {
    pregateste()
    fals.rpcRaspuns = () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' }, status: 404 })
    const m = await monteaza(<CtcWpsSudori />, 'proceduri')
    expect(m.text()).toContain('migrarea 20270126a')
    expect(m.butoane('➕').length).toBe(0)
    expect(fals.rpc.every(([n]) => ['fn_ctc_sudare_optiuni', 'fn_ctc_drept'].includes(n))).toBe(true)
  })
  it(numeDom('editorul vede procedurile și acțiunile; cititorul doar citește'), async () => {
    pregateste()
    let m = await monteaza(<CtcWpsSudori />, 'proceduri')
    expect(m.text()).toContain('WPS-1 rev. A')
    expect(m.butoane('➕ Procedură').length).toBe(1)
    expect(m.butoane('Retrage').length).toBe(1)
    curata.forEach(f => f()); curata = []
    pregateste({ scriere: false })
    m = await monteaza(<CtcWpsSudori />, 'proceduri')
    expect(m.text()).toContain('WPS-1 rev. A')
    expect(m.text()).toContain('doar citire')
    expect(m.butoane('➕ Procedură').length).toBe(0)
    expect(m.butoane('Retrage').length).toBe(0)
  })
  it(numeDom('registrul poansoanelor: textul de ajutor spune separatoarele primite de la server (înainte și după 20270127a), nu o listă fixă'), async () => {
    for (const [sep, asteptat] of [['[/,+[:space:]]+', 'se desface după „/”, „,”, „+” și spațiu;'], ['[/,+;[:space:]]+', 'se desface după „/”, „,”, „+”, „;” și spațiu;'],
      [undefined, 'se desface după separatoarele din server;']]) {
      pregateste()
      const b = baza()
      fals.rpcRaspuns = (n, a) => (n === 'fn_ctc_sudare_optiuni' ? { data: { ...OPT, poanson_separatori: sep }, error: null, status: 200 } : b(n, a))
      const m = await monteaza(<CtcWpsSudori />, 'poansoane')
      expect(m.text(), String(sep)).toContain(asteptat)
      curata.forEach(f => f()); curata = []
    }
  })
  it(numeDom('lista persoanelor la plafonul serverului (1000) = eroare vizibilă, nu listă tăiată'), async () => {
    pregateste({ persoane: Array.from({ length: 1000 }, (_, i) => ({ employee_id: i + 1, extern_id: null, nume: 'P' + i, firma: null, autorizatii: [], poansoane: [] })) })
    const m = await monteaza(<CtcWpsSudori />, 'autorizatii')
    expect(m.text()).toContain('plafonul serverului')
    expect(m.text()).not.toContain('P999')
  })
  it(numeDom('suduri pe carte: verificarea pe pagini de RÂNDURI (cursor execuție + sudor) până la pagina goală; corectura trimite execuția citită'), async () => {
    pregateste()
    fals.tabele.ctc_carti = [{ id: 7, proiect_id: 3, denumire_obiectiv: 'Cartea test' }]
    fals.tabele.executie_proiecte = [{ id: 3, cod_intern: 'TEST-S9A', nume: 'Proiect test' }]
    fals.tabele.executie_tronsoane = [{ id: 30, cod: 'T1', proiect_id: 3 }]
    // 300 de execuții × 2 sudori = 600 de rânduri (> o pagină de 500): pagina 1 se rupe în mijlocul execuției 250
    const NE = 300
    const exec = Array.from({ length: NE }, (_, i) => ({ id: i + 1, sudura_id: 1000 + i, proiect_id: 3, tronson_id: 30, remediere: 0, data_executie: '2026-03-10',
      procedura_id: 1, versiune: 1, stare: 'activa' }))
    fals.tabele.ctc_sudura_executii = exec
    const randuri = exec.flatMap(e => [1, 2].map(k => ({ executie_id: e.id, sudura_id: e.sudura_id, tronson_id: 30, nr: e.id, sufix: '', remediere: 0, data_executie: '2026-03-10',
      sudor_id: e.id * 10 + k, cheie_sudor: e.id * 10 + k, employee_id: k, extern_id: null, titular: 'SUDOR ' + k, autorizatie_id: null,
      verificari: Object.fromEntries(['procedura', 'autorizatie', 'valabilitate', 'proces', 'grosime', 'diametru'].map(c => [c, ['trecut', c + '_ok']])), rezultat: 'trecut' })))
    const suduri = exec.map(e => ({ sudura_id: e.sudura_id, tronson_id: 30, nr: e.id, sufix: '', stare_sudura: 'aprobata', data_sudura: null, poanson_brut: null, coduri: null,
      executie_id: e.id, remediere: 0, data_referinta: '2026-03-10', propuneri: [] }))
    const b = baza()
    fals.rpcRaspuns = (nume, a) => {
      if (nume === 'fn_ctc_sudori_verificare') {
        if ((a.p_dupa == null) !== (a.p_dupa_sudor == null)) return { data: null, error: { code: '22023', message: 'cursor' }, status: 400 }
        const d = randuri.filter(r => a.p_dupa == null || r.executie_id > a.p_dupa || (r.executie_id === a.p_dupa && r.cheie_sudor > a.p_dupa_sudor)).slice(0, a.p_limita)
        return { data: d, error: null, status: 200 }
      }
      if (nume === 'fn_ctc_sudori_propune') return { data: suduri.filter(s => a.p_dupa == null || s.sudura_id > a.p_dupa).slice(0, a.p_limita), error: null, status: 200 }
      if (nume === 'fn_ctc_executie_salveaza') return { data: null, error: { message: 'Failed to fetch' }, status: 0 }
      return b(nume, a)
    }
    const m = await monteaza(<CtcWpsSudori />, 'suduri')
    await m.alege(m.d.querySelector('select'), '7')
    expect(m.text()).toContain(`${NE} execuții`)
    expect(m.text()).toContain(`${NE} trecut`)
    const cereri = fals.rpc.filter(([n]) => n === 'fn_ctc_sudori_verificare').map(([, a]) => [a.p_dupa, a.p_dupa_sudor, a.p_limita])
    expect(cereri).toEqual([[null, null, 500], [250, 2502, 500], [300, 3002, 500]])
    // corectura unei execuții: trimite identitatea citită + versiunea (CAS pe identitate, review r1)
    await m.apasa(m.butoane('✎')[0])
    const inputuri = [...m.d.querySelectorAll('input')]
    const motiv = inputuri[inputuri.length - 1]
    await (async () => {
      const { act } = React
      await act(async () => {
        Object.getOwnPropertyDescriptor(m.j.window.HTMLInputElement.prototype, 'value').set.call(motiv, 'data corectată')
        motiv.dispatchEvent(new m.j.window.Event('input', { bubbles: true }))
      })
    })()
    await m.asteapta()
    await m.apasa(m.butoane('Salvează')[0])
    const trimis = fals.rpc.filter(([n]) => n === 'fn_ctc_executie_salveaza').map(([, a]) => a)
    expect(trimis.length).toBe(1)
    expect(trimis[0]).toMatchObject({ p_sudura: 1000, p_remediere: 0, p_executie: 1, p_versiune: 1, p_motiv: 'data corectată' })
  })
})

dom('CtcSemnatari (S9a)', () => {
  it(numeDom('perioadele și bifele; contul fără drept pe proiect vede refuzul, nu o listă goală'), async () => {
    pregateste()
    fals.tabele.ctc_carti = [{ id: 7, proiect_id: 3, denumire_obiectiv: 'Cartea test' }]
    fals.tabele.executie_proiecte = [{ id: 3, cod_intern: 'TEST-S9A', nume: 'Proiect test' }]
    fals.tabele.ctc_registru_documente = [{ id: 50, tip_document: 'pvla', origine: 'emis', politica: 'serie_pe_tip_proiect', numar: 4, stare: 'semnat', versiune: 1 }]
    fals.rpcRaspuns = (nume) => {
      if (nume === 'fn_ctc_semnatari_perioade') return { data: [
        { rol: 'rte', sursa: 'hr_decizie', employee_id: 5, nume: 'POPESCU ION', hr_decizie_id: 9, tip_cod: 'RTE', de_la: '2026-01-01', pana_la: '2026-05-31', perioada_sigura: true },
        { rol: 'isc', sursa: 'fara_sursa', employee_id: null, nume: null, hr_decizie_id: null, tip_cod: null, de_la: null, pana_la: null, perioada_sigura: false }], error: null, status: 200 }
      if (nume === 'fn_ctc_semnatari_verifica') return { data: [{ semnatura_id: 1, document_id: 50, rol: 'rte', employee_id: 5, extern_nume: null, data_semnare: '2026-03-01',
        rezultat: 'trecut', motiv: 'semnatar_titular', titulari: [{ employee_id: 5, hr_decizie_id: 9, de_la: '2026-01-01', pana_la: '2026-05-31', sigura: true }] }], error: null, status: 200 }
      return { data: null, error: { message: 'Failed to fetch' }, status: 0 }
    }
    let m = await monteaza(<CtcSemnatari />)
    await m.alege(m.d.querySelector('select'), '7')
    expect(m.text()).toContain('POPESCU ION')
    expect(m.text()).toContain('pvla nr. 4')
    expect(m.text()).toContain('semnatarul e titularul')
    expect(m.text()).toContain('fără sursă în ERP')
    curata.forEach(f => f()); curata = []
    pregateste()
    fals.tabele.ctc_carti = [{ id: 7, proiect_id: 3, denumire_obiectiv: 'Cartea test' }]
    fals.tabele.executie_proiecte = [{ id: 3, cod_intern: 'TEST-S9A', nume: 'Proiect test' }]
    fals.rpcRaspuns = () => ({ data: null, error: { code: '42501', message: 'ctc: semnatarii cer acces la modulul CTC și la proiect' }, status: 403 })
    m = await monteaza(<CtcSemnatari />)
    await m.alege(m.d.querySelector('select'), '7')
    expect(m.text()).toContain('nu are acces')
    expect(m.text()).not.toContain('Nicio bifă')
  })
})

// ── review ecran r1: proiectele nepermise, propunerea pe execuția potrivită, criteriile lipsă, schimbarea contului ──
const CARTI_DOUA = () => {
  fals.tabele.ctc_carti = [{ id: 7, proiect_id: 3, denumire_obiectiv: 'Cartea permisa' }, { id: 8, proiect_id: 4, denumire_obiectiv: 'Cartea interzisa' }]
  fals.tabele.executie_proiecte = [{ id: 3, cod_intern: 'TEST-S9A', nume: 'Proiect test' }, { id: 4, cod_intern: 'ALT-PR', nume: 'Proiect nepermis' }]
}
const optiuniCarti = (m) => [...m.d.querySelectorAll('select')[0].querySelectorAll('option')].map(o => o.textContent).join(' | ')
// o sudură cu două execuții (inițiala id 1, R id 2); propunerea serverului e la data execuției R (executie_id 2): poansonul → angajatul 2
function suduriDouaExecutii(verificari = { procedura: ['trecut', 'procedura_fara_expirare'] }, rezultatServer = 'necunoscut') {
  fals.tabele.ctc_sudura_executii = [
    { id: 1, sudura_id: 500, proiect_id: 3, tronson_id: 30, remediere: 0, data_executie: '2026-01-10', procedura_id: 1, versiune: 1, stare: 'activa' },
    { id: 2, sudura_id: 500, proiect_id: 3, tronson_id: 30, remediere: 1, data_executie: '2026-06-10', procedura_id: 1, versiune: 1, stare: 'activa' }]
  fals.tabele.executie_tronsoane = [{ id: 30, cod: 'T1', proiect_id: 3 }]
  const b = baza({ persoane: [{ employee_id: 1, extern_id: null, nume: 'SUDOR IAN', firma: null, autorizatii: [], poansoane: [] },
    { employee_id: 2, extern_id: null, nume: 'SUDOR IUN', firma: null, autorizatii: [], poansoane: [] }] })
  fals.rpcRaspuns = (nume, a) => {
    if (nume === 'fn_ctc_sudori_propune') return { data: a.p_dupa == null ? [{ sudura_id: 500, tronson_id: 30, nr: 5, sufix: '', stare_sudura: 'aprobata', data_sudura: null,
      poanson_brut: 'AB1', coduri: ['AB1'], executie_id: 2, remediere: 1, data_referinta: '2026-06-10',
      propuneri: [{ cod: 'AB1', stare: 'gasit', titulari: [{ poanson_id: 9, employee_id: 2, extern_id: null }] }] }] : [], error: null, status: 200 }
    if (nume === 'fn_ctc_sudori_verificare') return { data: a.p_dupa == null ? [1, 2].map(e => ({ executie_id: e, sudura_id: 500, tronson_id: 30, nr: 5, sufix: '', remediere: e - 1,
      data_executie: null, sudor_id: e * 10, cheie_sudor: e * 10, employee_id: 1, extern_id: null, titular: 'SUDOR IAN', autorizatie_id: null, verificari, rezultat: rezultatServer })) : [],
      error: null, status: 200 }
    return b(nume, a)
  }
}

dom('review ecran r1', () => {
  it(numeDom('selectorul de cărți: doar proiectele permise contului în Execuție (fără denumirea sau id-ul celorlalte)'), async () => {
    pregateste(); CARTI_DOUA(); fals.nepermise = [4]
    let m = await monteaza(<CtcWpsSudori />, 'suduri')
    expect(optiuniCarti(m)).toContain('Cartea permisa')
    expect(optiuniCarti(m)).not.toContain('Cartea interzisa')
    expect(optiuniCarti(m)).not.toContain('#4')
    curata.forEach(f => f()); curata = []
    pregateste(); CARTI_DOUA(); fals.nepermise = [4]
    fals.rpcRaspuns = () => ({ data: [], error: null, status: 200 })
    m = await monteaza(<CtcSemnatari />)
    expect(optiuniCarti(m)).toContain('Cartea permisa')
    expect(optiuniCarti(m)).not.toContain('Cartea interzisa')
  })
  it(numeDom('propunerea din poanson se precompletează DOAR pe execuția pentru care a fost calculată'), async () => {
    pregateste(); CARTI_DOUA(); suduriDouaExecutii()
    const m = await monteaza(<CtcWpsSudori />, 'suduri')
    await m.alege(m.d.querySelectorAll('select')[0], '7')
    const sudor = () => [...m.d.querySelectorAll('select')].find(s => [...s.options].some(o => o.textContent.includes('SUDOR IUN')))
    await m.apasa(m.butoane('+ sudor')[0])   // inițiala (ianuarie): fără propunere
    expect(sudor().value).toBe('')
    expect(m.text()).toContain('aici sudorul se alege manual')
    await m.apasa(m.butoane('Renunță')[0])
    await m.apasa(m.butoane('+ sudor')[1])   // R (iunie): propunerea serverului
    expect(sudor().value).toBe('e:2')
  })
  it(numeDom('criteriile lipsă din răspuns = „necunoscut”, nu „toate criteriile trecute”'), async () => {
    pregateste(); CARTI_DOUA(); suduriDouaExecutii({ procedura: ['trecut', 'procedura_fara_expirare'] })
    const m = await monteaza(<CtcWpsSudori />, 'suduri')
    await m.alege(m.d.querySelectorAll('select')[0], '7')
    expect(m.text()).toContain('criteriul lipsește din răspunsul serverului')
    expect(m.text()).not.toContain('toate criteriile trecute')
  })
  it(numeDom('serverul spune „trecut” dar răspunsul e incomplet → insignele și rezumatul arată „necunoscut” (review ecran r2)'), async () => {
    pregateste(); CARTI_DOUA(); suduriDouaExecutii({ procedura: ['trecut', 'procedura_fara_expirare'] }, 'trecut')
    const m = await monteaza(<CtcWpsSudori />, 'suduri')
    await m.alege(m.d.querySelectorAll('select')[0], '7')
    expect(m.text()).toContain('0 trecut')
    expect(m.text()).toContain('2 necunoscut')
    const insigne = [...m.d.querySelectorAll('span')].map(s => s.textContent)
    expect(insigne.filter(t => t === 'trecut').length).toBe(0)
  })
  it(numeDom('Semnatari: contul se schimbă cât o citire a contului vechi e în zbor → datele vechi nu se afișează, lista se reface pentru noul cont'), async () => {
    pregateste(); CARTI_DOUA()
    let elibereaza
    const intarziat = new Promise(r => { elibereaza = r })
    fals.rpcRaspuns = async (nume) => {
      if (nume === 'fn_ctc_semnatari_perioade') { await intarziat; return { data: [{ rol: 'rte', sursa: 'hr_decizie', employee_id: 5, nume: 'POPESCU ION', hr_decizie_id: 9,
        tip_cod: 'RTE', de_la: '2026-01-01', pana_la: null, perioada_sigura: true }], error: null, status: 200 } }
      if (nume === 'fn_ctc_semnatari_verifica') return { data: [], error: null, status: 200 }
      return { data: null, error: { message: 'Failed to fetch' }, status: 0 }
    }
    const m = await monteaza(<CtcSemnatari />)
    await m.alege(m.d.querySelectorAll('select')[0], '7')
    // sesiunea trece pe B (care nu vede proiectul 3), apoi sosește răspunsul cerut de A
    fals.cont = 'cont-B'; fals.nepermise = [3]
    elibereaza()
    await m.asteapta()
    expect(m.text()).not.toContain('POPESCU ION')
    const { act } = React
    await act(async () => { fals.ascultatori.forEach(f => f('SIGNED_IN', { user: { id: 'cont-B' } })) })
    await m.asteapta()
    expect(m.text()).not.toContain('POPESCU ION')
    expect(optiuniCarti(m)).not.toContain('Cartea permisa')
  })
})
