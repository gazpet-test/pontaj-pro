// Regula comună de acces pe module (src/lib/accesModul.js) — PARITATE cu implementarea veche a rutelor. Date SINTETICE.
// Sursa independentă (L25): copia LITERALĂ a vechiului hasModuleAccess din App.jsx (origin/main a6e9a309, liniile 143-150) și a expresiei
// din garda DoarIntern; hasModuleAccess-ul NOU e extras din App.jsx-ul curent și rulat pe aceeași matrice (profile x module), inclusiv
// formele greșite (unde vechea implementare arunca, aruncă și cea nouă: semantica rutelor nu se schimbă).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { OWNER_VEDE_TOT, areModul, areNivelModul, esteContIntern } from './accesModul.js'
import { ADMIN_ALERTE_KEY, areAccesAdministrator } from '../adminAlerte.js'

// ── copia veche (NU se modifică) ──
function hasModuleAccessVechi(profile, moduleName) {
  if (!profile) return false
  // Vedere transversală: acord explicit inclusiv pentru owner; fără moștenire de la HR.
  if (moduleName === ADMIN_ALERTE_KEY) return areAccesAdministrator(profile)
  if (profile.is_owner === true) return true
  const ma = profile.module_access || []
  return ma.some(m => m === moduleName || m.startsWith(moduleName + '.'))
}
const doarInternVechi = user => (user?.email || '').toLowerCase().endsWith('@gazpet.ro')

// ── hasModuleAccess NOU, exact cum e în App.jsx (fără să importăm App.jsx, care trage tot ERP-ul) ──
const APP = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8').replace(/\r/g, '')
const srcHas = APP.slice(APP.indexOf('function hasModuleAccess('), APP.indexOf('\nfunction ProtectedRoute('))
// eslint-disable-next-line no-new-func
const hasModuleAccessNou = new Function('areModul', 'ADMIN_ALERTE_KEY', 'areAccesAdministrator', `${srcHas}\nreturn hasModuleAccess`)(areModul, ADMIN_ALERTE_KEY, areAccesAdministrator)

const rez = f => { try { return f() } catch (e) { return `arunca:${e?.constructor?.name}` } }

const PROFILE = [
  null, undefined, {}, { id: 'u1' },
  { is_owner: true }, { id: 'o', is_owner: true, module_access: [] }, { is_owner: 'true' }, { is_owner: 1 }, { is_owner: false, module_access: ['pontajpro'] },
  { module_access: undefined }, { module_access: null }, { module_access: [] },
  { module_access: ['pontajpro'] }, { module_access: ['pontajpro.pontaj'] }, { module_access: ['pontajprox'] }, { module_access: ['pontaj'] },
  { module_access: ['PONTAJPRO'] }, { module_access: ['logistica', 'executie.izometrie'] }, { module_access: ['executie'] },
  { id: 'a', module_access: ['admin_alerte'] }, { module_access: ['admin_alerte'] }, { id: 'o', is_owner: true, module_access: ['admin_alerte'] },
  { id: 'o', is_owner: true },
  // forme greșite: vechea implementare aruncă (sau nu) — cea nouă trebuie să facă exact la fel
  { module_access: 'pontajpro' }, { module_access: [null] }, { module_access: [null, 'pontajpro'] }, { module_access: ['pontajpro', null] }, { module_access: 0 },
]
const MODULE = ['pontajpro', 'logistica', 'executie', 'hr', 'pontaj', '', ADMIN_ALERTE_KEY, 'executie.izometrie']

describe('paritate: hasModuleAccess (rutele) vechi vs nou', () => {
  it('codul nou din App.jsx delegă la areModul cu bypass-ul owner-ului MEREU activ (true), iar cheia ADMIN rămâne înaintea lui', () => {
    expect(srcHas).toMatch(/if \(moduleName === ADMIN_ALERTE_KEY\) return areAccesAdministrator\(profile\)\n {2}return areModul\(profile, moduleName, true\)\n\}/)
    expect(srcHas).not.toMatch(/OWNER_VEDE_TOT/)
  })
  it('matricea profile x module: rezultat identic (inclusiv „aruncă” pe formele greșite)', () => {
    let n = 0
    for (const p of PROFILE) for (const m of MODULE) {
      expect(rez(() => hasModuleAccessNou(p, m)), `${JSON.stringify(p)} / ${m}`).toEqual(rez(() => hasModuleAccessVechi(p, m)))
      n++
    }
    expect(n).toBe(PROFILE.length * MODULE.length)
  })
  it('areModul cu bypass (implicit) = vechiul hasModuleAccess pe orice cheie în afară de ADMIN', () => {
    for (const p of PROFILE) for (const m of MODULE.filter(x => x !== ADMIN_ALERTE_KEY)) {
      expect(rez(() => areModul(p, m)), `${JSON.stringify(p)} / ${m}`).toEqual(rez(() => hasModuleAccessVechi(p, m)))
      expect(rez(() => areModul(p, m, true))).toEqual(rez(() => hasModuleAccessVechi(p, m)))
    }
  })
  it('areModul FĂRĂ bypass: owner-ul = același profil fără is_owner (vede doar ce are bifat)', () => {
    for (const p of PROFILE.filter(x => x && typeof x === 'object')) for (const m of MODULE.filter(x => x !== ADMIN_ALERTE_KEY)) {
      expect(rez(() => areModul(p, m, false)), `${JSON.stringify(p)} / ${m}`).toEqual(rez(() => hasModuleAccessVechi({ ...p, is_owner: false }, m)))
    }
    expect(areModul({ is_owner: true }, 'pontajpro', false)).toBe(false)
    expect(areModul({ is_owner: true, module_access: ['pontajpro.pontaj'] }, 'pontajpro', false)).toBe(true)
  })
  it('cazuri scrise de mână (așteptări din regula rutei, nu din cod)', () => {
    expect(areModul({ module_access: ['pontajpro.pontaj'] }, 'pontajpro')).toBe(true)     // sub-modul => modulul
    expect(areModul({ module_access: ['pontajprox'] }, 'pontajpro')).toBe(false)          // prefix fără punct nu contează
    expect(areModul({ module_access: ['pontajpro'] }, 'pontajpro.pontaj')).toBe(false)    // modulul nu dă automat un sub-modul anume
    expect(areModul({ is_owner: true }, 'orice')).toBe(true)
    expect(areModul({ is_owner: 'true' }, 'orice')).toBe(false)
    expect(areModul(null, 'pontajpro')).toBe(false)
  })
})

describe('areNivelModul (cheia EXACTĂ, nivelul din module_access_levels)', () => {
  const N = ['editor', 'admin']
  it('nivel pe cheia exactă', () => {
    expect(areNivelModul({ module_access_levels: { executie: 'editor' } }, 'executie', N)).toBe(true)
    expect(areNivelModul({ module_access_levels: { executie: 'admin' } }, 'executie', N)).toBe(true)
    expect(areNivelModul({ module_access_levels: { executie: 'viewer' } }, 'executie', N)).toBe(false)
    expect(areNivelModul({ module_access_levels: { 'executie.izometrie': 'editor' } }, 'executie', N)).toBe(false)   // sub-modulul NU dă
    expect(areNivelModul({ module_access_levels: { executie: 'EDITOR' } }, 'executie', N)).toBe(false)
  })
  it('owner: cu bypass da, fără bypass ca orice cont', () => {
    expect(areNivelModul({ is_owner: true }, 'executie', N)).toBe(true)
    expect(areNivelModul({ is_owner: true }, 'executie', N, false)).toBe(false)
    expect(areNivelModul({ is_owner: true, module_access_levels: { executie: 'admin' } }, 'executie', N, false)).toBe(true)
  })
  it('L18: formă lipsă / greșită = false (necunoscutul nu dă drept)', () => {
    for (const p of [null, undefined, {}, { module_access_levels: null }, { module_access_levels: [] }, { module_access_levels: 'executie' },
      { module_access_levels: { executie: null } }, { module_access_levels: { executie: ['editor'] } }, { module_access_levels: Object.create({ executie: 'editor' }) }]) {
      expect(areNivelModul(p, 'executie', N), JSON.stringify(p)).toBe(false)
    }
    expect(areNivelModul({ module_access_levels: { executie: 'editor' } }, 'executie', null)).toBe(false)
  })
})

describe('esteContIntern = garda DoarIntern', () => {
  it('paritate cu expresia veche a gărzii', () => {
    for (const u of [null, undefined, {}, { email: null }, { email: '' }, { email: 'mp@gazpet.ro' }, { email: 'MP@GAZPET.RO' }, { email: 'x@gazpet.ro.alt.com' },
      { email: 'x@notgazpet.ro' }, { email: 'x@adrom.ro' }, { email: 'gazpet.ro' }, { email: '@gazpet.ro' }]) {
      expect(esteContIntern(u), JSON.stringify(u)).toBe(doarInternVechi(u))
    }
    expect(esteContIntern({ email: 'mp@gazpet.ro' })).toBe(true)
    expect(esteContIntern(null)).toBe(false)
  })
  it('DoarIntern din App.jsx folosește aceeași funcție', () => {
    const di = APP.slice(APP.indexOf('function DoarIntern('))
    const corp = di.slice(0, di.indexOf('\n}\n') + 2)
    expect(corp).toMatch(/setOk\(esteContIntern\(user\)\)\)/)
    expect(corp).not.toMatch(/endsWith\(/)
    // (meniul de sus din Layout ascunde Tichete pentru externi după profile.email, altă sursă — neatins aici, notat în raport)
  })
})

describe('OWNER_VEDE_TOT', () => {
  // valoarea o decide owner-ul (azi true); testele trec în AMBELE valori, deci aici doar forma: boolean, nu „truthy”
  it('e boolean (true / false), o singură constantă exportată', () => {
    expect(typeof OWNER_VEDE_TOT).toBe('boolean')
    const src = readFileSync(new URL('./accesModul.js', import.meta.url), 'utf8')
    expect([...src.matchAll(/^export const OWNER_VEDE_TOT = (true|false)\r?$/gm)].length).toBe(1)
  })
})
