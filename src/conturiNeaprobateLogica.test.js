// Administrare → „Conturi de aprobat”: logica pură + verificări statice față de migrări (lista de roluri a RPC-ului, funcția de citire).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROLURI_APROBARE, etichetaRol, rolImplicit, citireLista, PLAFON, textNumar, motivBlocat, textConfirmare, mesajAprobare,
  rezultatAprobare, dupaNecunoscut, MESAJ_DE_APROBAT, ETICHETA_TAB, MOTIVE_LISTA, textAprobat } from './conturiNeaprobateLogica.js'

const ROOT = join(__dirname, '..')
const citeste = f => readFileSync(join(ROOT, f), 'utf8').replace(/\r/g, '')
const M19 = citeste('supabase/migrations/20261119a_portal_teren_provisioning.sql')
const M16 = citeste('supabase/migrations/20270316a_conturi_neaprobate_lista.sql')
const APP = citeste('src/App.jsx')
const ECRAN = citeste('src/AdminConturiNeaprobate.jsx')

const rand = o => ({ auth_user_id: 'u1', nume: 'POPESCU ION', email: 'ion@gazpet.ro', rol: 'manager_santier', creat_la: '2026-12-20T08:00:00Z',
  ultima_intrare: null, suspendat: false, inchis: false, are_profil: true, clasificat: true, aprobabil: true, ...o })

describe('rolurile = exact lista din fn_cont_aproba_erp', () => {
  it('aceeasi lista, aceeasi ordine', () => {
    const corp = M19.slice(M19.indexOf('CREATE FUNCTION public.fn_cont_aproba_erp'), M19.indexOf('CREATE FUNCTION public.fn_portal_revoca_la_plecare'))
    const m = corp.match(/p_rol NOT IN \(([^)]*)\)/)
    const dinRpc = m[1].replace(/\s+/g, '').split(',').map(s => s.replace(/'/g, ''))
    expect(ROLURI_APROBARE.map(r => r[0])).toEqual(dinRpc)
  })
  it('rolul implicit = rolul de azi doar daca e in lista; altfel nimic (owner-ul alege)', () => {
    expect(rolImplicit(rand())).toBe('manager_santier')
    expect(rolImplicit(rand({ rol: 'in_asteptare' }))).toBe('')
    expect(rolImplicit(rand({ rol: null }))).toBe('')
    expect(rolImplicit(rand({ rol: 'teren' }))).toBe('')
    expect(etichetaRol('in_asteptare')).toMatch(/așteptare/)
    expect(etichetaRol(null)).toBe('fără rol')
  })
})

describe('citirea listei: eroare != lista goala (L18)', () => {
  it('ok, gol, eroare, functie lipsa, drept, plafon, forma gresita', () => {
    expect(citireLista({ data: [rand()], error: null })).toEqual({ stare: 'ok', randuri: [rand()] })
    expect(citireLista({ data: [], error: null })).toEqual({ stare: 'ok', randuri: [] })
    expect(citireLista({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }).motiv).toBe('lipsa')
    expect(citireLista({ data: null, error: { code: '42501', message: 'PORTAL_ACCESS_DENIED' } }).motiv).toBe('drept')
    expect(citireLista({ data: null, error: { message: 'Failed to fetch' }, status: 0 }).motiv).toBe('necunoscut')
    expect(citireLista({ data: Array.from({ length: PLAFON }, (_, i) => rand({ auth_user_id: 'u' + i })), error: null }).motiv).toBe('plafon')
    expect(citireLista({ data: { x: 1 }, error: null }).stare).toBe('eroare')
    expect(citireLista({ data: [{ nume: 'fara id' }], error: null }).stare).toBe('eroare')
    expect(citireLista(null).stare).toBe('eroare')
    for (const k of ['lipsa', 'drept', 'plafon', 'necunoscut']) expect(MOTIVE_LISTA[k]).toMatch(/\S/)
  })
  it('numarul de pe tab: doar cand lista e cunoscuta; eroare = (?), nu 0', () => {
    expect(textNumar({ stare: 'ok', randuri: [rand(), rand({ auth_user_id: 'u2' })] })).toBe(' (2)')
    expect(textNumar({ stare: 'ok', randuri: [] })).toBe('')
    expect(textNumar({ stare: 'eroare', randuri: [] })).toBe(' (?)')
    expect(textNumar({ stare: 'incarcare', randuri: [] })).toBe('')
    expect(textNumar({ stare: 'oprit', randuri: [] })).toBe(' (?)')
  })
})

describe('aprobarea', () => {
  it('blocat: fara profil / neaprobabil; altfel nimic', () => {
    expect(motivBlocat(rand())).toBe(null)
    expect(motivBlocat(rand({ are_profil: false, aprobabil: false }))).toMatch(/fișă de utilizator/)
    expect(motivBlocat(rand({ aprobabil: false }))).toMatch(/nu poate fi aprobat/)
    expect(motivBlocat(rand({ aprobabil: null }))).toMatch(/nu poate fi aprobat/)
  })
  it('confirmarea spune numele, mailul, rolul ales si ca rolul de azi se inlocuieste', () => {
    const t = textConfirmare(rand(), 'hr')
    expect(t).toContain('POPESCU ION')
    expect(t).toContain('ion@gazpet.ro')
    expect(t).toContain('„HR”')
    expect(t).toMatch(/Rolul de azi \(„Manager Șantier”\) va fi înlocuit cu „HR”/)
    expect(textConfirmare(rand(), 'manager_santier')).toMatch(/Rolul rămâne cel de azi/)
    expect(textConfirmare(rand({ suspendat: true }), 'hr')).toMatch(/suspendat.*NU îl deblochează/)
    expect(textConfirmare(rand({ inchis: true }), 'hr')).toMatch(/suspendat/)
    // suspendat (ban sau inchidere): nicio promisiune de logare (Jakarinos r1 P2)
    for (const s of [{ suspendat: true }, { inchis: true }]) {
      expect(textConfirmare(rand(s), 'hr')).not.toMatch(/se poate loga în ERP/)
      expect(textAprobat(rand(s), 'hr')).toMatch(/dar e suspendat: nu se poate loga/)
      expect(textAprobat(rand(s), 'hr')).not.toMatch(/Se poate loga acum/)
    }
    expect(textConfirmare(rand(), 'hr')).toMatch(/După aprobare omul se poate loga în ERP/)
    expect(textAprobat(rand(), 'gestionar')).toBe('Contul lui POPESCU ION a fost aprobat cu rolul „Gestionar”. Se poate loga acum.')
    expect(textConfirmare(rand({ nume: null }), 'hr')).toMatch(/contul lui ion@gazpet\.ro cu rolul/)
  })
  it('rezultatul: ok / refuz cert (4xx) / necunoscut (retea, 5xx, 408, 429)', () => {
    expect(rezultatAprobare({ data: null, error: null, status: 204 })).toBe('ok')
    expect(rezultatAprobare({ error: { message: 'PORTAL_TARGET_CLASSIFIED' }, status: 400 })).toBe('refuz')
    expect(rezultatAprobare({ error: { message: 'x' }, status: 0 })).toBe('necunoscut')
    expect(rezultatAprobare({ error: { message: 'x' }, status: 503 })).toBe('necunoscut')
    expect(rezultatAprobare({ error: { message: 'x' }, status: 408 })).toBe('necunoscut')
    expect(rezultatAprobare({ error: { message: 'x' }, status: 429 })).toBe('necunoscut')
    expect(rezultatAprobare({ error: { message: 'x' } })).toBe('necunoscut')
    expect(rezultatAprobare(null)).toBe('necunoscut')
  })
  it('mesajele codurilor RPC-ului (fiecare RAISE din fn_cont_aproba_erp are text)', () => {
    const corp = M19.slice(M19.indexOf('CREATE FUNCTION public.fn_cont_aproba_erp'), M19.indexOf('CREATE FUNCTION public.fn_portal_revoca_la_plecare'))
    const coduri = [...new Set([...corp.matchAll(/RAISE EXCEPTION '([A-Z_]+)'/g)].map(m => m[1]))]
    expect(coduri.length).toBeGreaterThanOrEqual(5)
    for (const c of coduri) expect(mesajAprobare({ message: c })).not.toMatch(/Reîncearcă/)
    expect(mesajAprobare({ message: 'altceva' })).toMatch(/Reîncearcă/)
  })
  it('dupa un raspuns necunoscut: starea recitita decide (nu se retrimite)', () => {
    expect(dupaNecunoscut({ stare: 'ok', randuri: [rand()] }, 'u1')).toBe('neaprobat')
    expect(dupaNecunoscut({ stare: 'ok', randuri: [] }, 'u1')).toBe('aprobat')
    expect(dupaNecunoscut({ stare: 'eroare', randuri: [] }, 'u1')).toBe('necunoscut')
    expect(dupaNecunoscut(null, 'u1')).toBe('necunoscut')
  })
})

describe('legaturile cu restul aplicatiei (static)', () => {
  it('migrarea 20270316a: coloanele citite de ecran exista in RETURNS TABLE', () => {
    const ret = M16.match(/RETURNS TABLE\(([\s\S]*?)\)\nLANGUAGE/)[1]
    for (const c of ['auth_user_id', 'nume', 'email', 'rol', 'creat_la', 'ultima_intrare', 'suspendat', 'inchis', 'are_profil', 'clasificat', 'aprobabil'])
      expect(ret).toMatch(new RegExp(`\\b${c}\\b`))
    expect(ECRAN).toContain("client.rpc('fn_conturi_neaprobate')")
    expect(ECRAN).toContain("client.rpc('fn_cont_aproba_erp', { p_auth_user_id: id, p_rol: d.rol })")
  })
  it('tab-ul e doar al owner-ului (nu e in tabsNonOwner) si randat doar cu isSuperAdmin', () => {
    const non = APP.match(/const tabsNonOwner = ([^\n]*)/)[1]
    expect(non).not.toContain('conturi_noi')
    expect(APP).toContain("{tab==='conturi_noi'&&isSuperAdmin&&(")
    expect(APP).toContain('useConturiNeaprobate(supabase, isSuperAdmin)')
  })
  it('crearea unui cont ERP din Administrare spune ca mai trebuie aprobat (si in mesajul pentru Dashboard)', () => {
    const corp = APP.slice(APP.indexOf('const createManager=async'), APP.indexOf('const addEmployee=async'))
    expect(corp.match(/MESAJ_DE_APROBAT/g).length).toBe(2)
    expect(corp).toContain('neaprobate.reincarca()')
    expect(MESAJ_DE_APROBAT).toContain(ETICHETA_TAB)
    expect(MESAJ_DE_APROBAT).toMatch(/nu se poate loga/)
  })
  it('singurele cai de creare a conturilor de logare din cod: signUp in Administrare si edge-ul portalului (teren)', () => {
    const { readdirSync, statSync } = require('node:fs')
    const gasite = []
    const umbla = d => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== 'node_modules') umbla(p) }
      else if (/\.(jsx?|mjs|ts)$/.test(n) && !/\.test\./.test(n)) { const t = readFileSync(p, 'utf8'); if (/auth\.signUp\(|admin\.createUser\(|inviteUserByEmail\(/.test(t)) gasite.push(p.slice(ROOT.length + 1).replace(/\\/g, '/')) } } }
    umbla(join(ROOT, 'src')); umbla(join(ROOT, 'supabase', 'functions'))
    expect(gasite.sort()).toEqual(['src/App.jsx', 'supabase/functions/_shared/portalContCreare.mjs'])
  })
})
