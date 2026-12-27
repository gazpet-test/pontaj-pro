// Test de ecran (jsdom + react-dom) pentru HR → Documente personale → Import în masă: componenta REALĂ, clasificatorul REAL
// (api/_hr_clasificare.js), clientul Supabase FALS (lista anti-dublură din memorie, INSERT numărat, Storage care „urcă” fără rețea).
// Review #1530 Astra 6.3 P1: două exemplare ale aceluiași fișier cu angajat INCERT + un document bun → „Import 1 fișiere”; omul șterge primul
// exemplar → pe codul vechi geamănul rămas devenea „✓ Ready” (din employeeId && tipId) și intrau DOUĂ documente, inclusiv cel „de verificat”.
// Acum rândul revine la baza lui („⚠ Verifică”), butonul rămâne „Import 1” și se inserează EXACT un rând: cel bun.
// Fără jsdom suita PICĂ explicit (domObligatoriu), ca restul testelor de ecran.
import React from 'react'
import { afterEach, it, expect, vi } from 'vitest'

const st = vi.hoisted(() => ({ tabele: {}, cereri: [], erori: {}, inserturi: [] }))
vi.mock('./lib/supabase.js', async () => {
  const { creeazaClientFals } = await import('./lib/supabaseFalsPlafon.js')
  const baza = creeazaClientFals(st)
  return { supabase: {
    from: t => {
      const q = baza.from(t)
      q.insert = p => { st.inserturi.push({ tabel: t, ...p }); return { then: (ok, ko) => Promise.resolve({ data: null, error: null }).then(ok, ko) } }
      return q
    },
    auth: { getUser: async () => ({ data: { user: { id: 'u-test' } } }) },
    storage: { from: () => ({ upload: async () => ({ error: null }), remove: async () => ({ error: null }) }) },
  } }
})
import DocumenteBulkImportModal from './DocumenteBulkImportModal.jsx'
import { domObligatoriu, monteaza, curataTot } from './restDecontat/restDecontat.testutil.jsx'

afterEach(() => { curataTot(); st.tabele = {}; st.cereri = []; st.erori = {}; st.inserturi = [] })

// un angajat cu nume lung: fișierul „POPESCU ION CAZIER JUDICIAR SCAN.pdf” potrivește doar 2 din 5 cuvinte → încredere 40 % (< 50 → „⚠ Verifică”);
// „POPESCU ION VASILE GHEORGHE MIHAI CAZIER.pdf” potrivește tot numele → 100 % („✓ Ready”). Tipul „cazier” are prioritate 95 (≥ 70).
const employees = [{ id: 7, name: 'POPESCU ION VASILE GHEORGHE MIHAI', active: true }]
const tipuri = [{ id: 2, cod: 'cazier_judiciar', denumire: 'Cazier judiciar', activ: true, categorie: 'juridic', are_expirare: false }]
const fisier = nume => ({ name: nume, size: 12345, type: 'application/pdf' })
const INCERT = 'POPESCU ION CAZIER JUDICIAR SCAN.pdf', BUN = 'POPESCU ION VASILE GHEORGHE MIHAI CAZIER.pdf'
const toasturi = () => { const t = []; return { t, f: (m, k) => t.push([k, m]) } }

domObligatoriu('HR > Documente personale > Import în masă (jsdom + react-dom)', () => {
  it('geamănul incert rămas după ștergere NU devine „Ready”: butonul rămâne „Import 1” și se inserează doar documentul bun', async () => {
    const tt = toasturi()
    const u = await monteaza(<DocumenteBulkImportModal employees={employees} tipuri={tipuri} onClose={() => {}} onImported={() => {}} showToast={tt.f} />)
    await u.pana(() => u.text().includes('anti-dublură activă'))
    // alegerea fișierelor: X, X (același fișier de două ori), Y
    const input = u.d.querySelector('input[type="file"]')
    Object.defineProperty(input, 'files', { value: [fisier(INCERT), fisier(INCERT), fisier(BUN)], configurable: true })
    await u.act(async () => { input.dispatchEvent(new u.j.window.Event('change', { bubbles: true })) })
    await u.asteapta(6)
    expect(u.text()).toContain('3 fișiere selectate')
    expect(u.buton('Import').textContent).toBe('📥 Import 1 fișiere')
    expect(u.text()).toContain('De verificat: 1')
    expect(u.text()).toContain('Duplicate: 1')
    // omul șterge primul exemplar al fișierului incert
    const cosuri = u.butoane().filter(b => b.textContent.includes('🗑'))
    expect(cosuri.length).toBe(3)
    await u.apasa(cosuri[0])
    expect(u.text()).toContain('2 fișiere selectate')
    expect(u.text()).toContain('De verificat: 1')          // geamănul rămas: tot „⚠ Verifică” (codul vechi: „✓ Ready”)
    expect(u.text()).not.toContain('Duplicate: 1')
    expect(u.buton('Import').textContent).toBe('📥 Import 1 fișiere')
    // importul: exact un INSERT, pe documentul bun
    await u.apasa(u.buton('Import'))
    await u.pana(() => st.inserturi.length >= 1 && tt.t.length >= 1)
    expect(st.inserturi.map(i => i.fisier_nume)).toEqual([BUN])
    expect(st.inserturi[0]).toMatchObject({ tabel: 'hr_documente_personale', employee_id: 7, tip_id: 2 })
    expect(tt.t.at(-1)[1]).toContain('Importat cu succes 1/1')
    expect(u.buton('Import').textContent).toBe('📥 Import 0 fișiere')   // cel importat nu se mai numără
  })

  it('al doilea exemplar al unui fișier BUN e dublură în lot; după ștergerea primului redevine „Ready” (review r3 P2) — baza lui era „ready”', async () => {
    const u = await monteaza(<DocumenteBulkImportModal employees={employees} tipuri={tipuri} onClose={() => {}} onImported={() => {}} showToast={() => {}} />)
    await u.pana(() => u.text().includes('anti-dublură activă'))
    const input = u.d.querySelector('input[type="file"]')
    Object.defineProperty(input, 'files', { value: [fisier(BUN), fisier(BUN)], configurable: true })
    await u.act(async () => { input.dispatchEvent(new u.j.window.Event('change', { bubbles: true })) })
    await u.asteapta(6)
    expect(u.buton('Import').textContent).toBe('📥 Import 1 fișiere')
    expect(u.text()).toContain('Duplicate: 1')
    await u.apasa(u.butoane().filter(b => b.textContent.includes('🗑'))[0])
    expect(u.buton('Import').textContent).toBe('📥 Import 1 fișiere')
    expect(u.text()).not.toContain('Duplicate')
    expect(u.text()).toContain('Ready: 1')
  })
})
