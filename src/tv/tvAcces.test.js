// Garda rutei /tv/ (review Jakarinos #1379): owner sau intrarea EXACTĂ; un sub-modul nu ajunge; rolul nu contează.
import { describe, it, expect } from 'vitest'
import { areModulExact } from './tvAcces.js'

describe('areModulExact', () => {
  it('owner: da; cheia exactă: da; doar un sub-modul „executie.x”: NU; rol fără bifă: NU; fără profil: NU', () => {
    expect(areModulExact({ is_owner: true, module_access: [] }, 'executie')).toBe(true)
    expect(areModulExact({ module_access: ['executie'] }, 'executie')).toBe(true)
    expect(areModulExact({ module_access: ['executie.costuri'] }, 'executie')).toBe(false)
    expect(areModulExact({ role: 'manager', module_access: [] }, 'executie')).toBe(false)
    expect(areModulExact({ module_access: ['logistica'] }, 'executie')).toBe(false)
    expect(areModulExact(null, 'executie')).toBe(false)
    expect(areModulExact({ module_access: 'executie' }, 'executie')).toBe(false)   // formă greșită = refuz
  })
})
