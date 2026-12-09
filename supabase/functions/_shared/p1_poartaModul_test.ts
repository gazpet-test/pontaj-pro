// F02 (audit edge 09.12.2026): familiaModulului / poartaModulFamilii — cheie exactă sau sub-modul, plus chei doar exacte.
import { strict as assert } from 'node:assert'
import { familiaModulului, poartaModulFamilii } from './poartaModul.ts'

Deno.test('familiaModulului: exact + sub-module, fără prefixe false; cheile „exacte” nu acoperă sub-module', () => {
  const F = ['administrativ', 'consumabile'], E = ['achizitii']
  assert.equal(familiaModulului('administrativ', F, E), 'administrativ')
  assert.equal(familiaModulului('administrativ.cladire', F, E), 'administrativ')
  assert.equal(familiaModulului('consumabile.sediu', F, E), 'consumabile')
  assert.equal(familiaModulului('achizitii', F, E), 'achizitii')
  for (const m of ['administrativx', 'administrativ_', 'achizitii.comenzi', 'consum', '', 'logistica']) assert.equal(familiaModulului(m, F, E), null, m)
})

const fals = (o: { user?: string; owner?: boolean; module?: string[]; eroare?: boolean }) => ({
  auth: { getUser: async (jwt: string) => (jwt === 'bun' && o.user ? { data: { user: { id: o.user } }, error: null } : { data: { user: null }, error: { message: 'x' } }) },
  from: (t: string) => ({ select: () => ({ eq: () => {
    const p = Promise.resolve(o.eroare ? { data: null, error: { message: 'x' } } : { data: (o.module || []).map((module) => ({ module })), error: null })
    return Object.assign(p, { maybeSingle: async () => ({ data: t === 'profiles' ? { is_owner: !!o.owner } : null, error: null }) })
  } }) }),
})
const req = (t?: string) => new Request('http://x', { headers: t ? { Authorization: `Bearer ${t}` } : {} })
const st = (d: { ok: boolean; status?: number }) => (d.ok ? 200 : d.status)

Deno.test('poartaModulFamilii: 401 fără utilizator, owner trece, sub-modul trece, cheie exactă fără sub-module, eroare = 403', async () => {
  const F = ['administrativ'], E = ['achizitii']
  assert.equal(st(await poartaModulFamilii(req(), fals({ user: 'u' }), F, E)), 401)
  assert.equal(st(await poartaModulFamilii(req('rau'), fals({ user: 'u', owner: true }), F, E)), 401)
  assert.equal(st(await poartaModulFamilii(req('bun'), fals({ user: 'u', owner: true }), F, E)), 200)
  assert.equal(st(await poartaModulFamilii(req('bun'), fals({ user: 'u', module: ['administrativ.cladire'] }), F, E)), 200)
  assert.equal(st(await poartaModulFamilii(req('bun'), fals({ user: 'u', module: ['achizitii'] }), F, E)), 200)
  assert.equal(st(await poartaModulFamilii(req('bun'), fals({ user: 'u', module: ['achizitii.x', 'administrativx'] }), F, E)), 403)
  assert.equal(st(await poartaModulFamilii(req('bun'), fals({ user: 'u', module: ['administrativ'], eroare: true }), F, E)), 403)
})
