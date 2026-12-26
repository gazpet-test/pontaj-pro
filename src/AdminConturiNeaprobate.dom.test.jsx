// Test de ecran (jsdom + react-dom) pentru Administrare → „Conturi de aprobat”: componenta REALĂ + încărcarea reală (useConturiNeaprobate),
// clientul Supabase FALS (doar rpc). Fără jsdom suita PICĂ explicit (domObligatoriu), ca restul testelor de ecran.
import { afterEach, it, expect } from 'vitest'
import AdminConturiNeaprobate, { useConturiNeaprobate } from './AdminConturiNeaprobate.jsx'
import { domObligatoriu, monteaza, curataTot } from './restDecontat/restDecontat.testutil.jsx'

afterEach(() => { curataTot() })
const ok = data => ({ data, error: null, status: 200 })
const rand = o => ({ auth_user_id: 'u-a', nume: 'POPESCU ION', email: 'ion.popescu@gazpet.ro', rol: 'manager_santier', creat_la: '2026-12-20T08:00:00Z',
  ultima_intrare: null, suspendat: false, inchis: false, are_profil: true, clasificat: true, aprobabil: true, ...o })

// ca în pagina Administrare: lista încărcată de hook, componenta primește lista + reincarca
function Pagina({ client, showToast, activ = true, onAprobat }) {
  const { lista, reincarca } = useConturiNeaprobate(client, activ)
  return <AdminConturiNeaprobate client={client} showToast={showToast} lista={lista} reincarca={reincarca} onAprobat={onAprobat} activ={activ} />
}
// baza falsă: lista = conturile neaprobate; aprobarea le scoate din listă (dacă raspuns() o lasă să treacă)
function baza(conturi, raspuns = () => ({ data: null, error: null, status: 204 })) {
  let lista = [...conturi]
  const apeluri = []
  const client = { rpc: async (f, a) => {
    apeluri.push([f, a])
    if (f === 'fn_conturi_neaprobate') return ok(lista.map(x => ({ ...x })))
    if (f === 'fn_cont_aproba_erp') { const r = raspuns(a); if (r.treci !== false && (!r.error || r.aprobatTotusi)) lista = lista.filter(x => x.auth_user_id !== a.p_auth_user_id); return r }
    return { data: null, error: { message: 'x' }, status: 500 }
  } }
  return { client, apeluri, aprobari: () => apeluri.filter(a => a[0] === 'fn_cont_aproba_erp') }
}
const toasturi = () => { const t = []; return { t, f: (m, k) => t.push([k, m]) } }

domObligatoriu('Administrare > Conturi de aprobat (jsdom + react-dom)', () => {
  it('lista: nume, mail, rolul de azi, creat la, ultima intrare, suspendat; rolul implicit = cel de azi; fara profil = motiv, fara buton', async () => {
    const b = baza([rand(), rand({ auth_user_id: 'u-b', nume: 'NOU FARA ROL', email: 'nou@gazpet.ro', rol: 'in_asteptare', ultima_intrare: '2026-12-21T09:30:00Z', suspendat: true }),
      rand({ auth_user_id: 'u-c', nume: null, email: 'fara.profil@gazpet.ro', rol: null, are_profil: false, aprobabil: false })])
    const u = await monteaza(<Pagina client={b.client} showToast={() => {}} />)
    await u.pana(() => u.text().includes('POPESCU ION'))
    const t = u.text()
    expect(t).toContain('ion.popescu@gazpet.ro')
    expect(t).toContain('Rolul de azi: Manager Șantier')
    expect(t).toContain('Creat la: 20.12.2026')
    expect(t).toContain('Ultima intrare: niciodată')
    expect(t).toContain('Ultima intrare: 21.12.2026')
    expect(t).toContain('suspendat')
    expect(t).toContain('fișă de utilizator')
    expect(u.camp('Rol pentru POPESCU ION').value).toBe('manager_santier')
    expect(u.camp('Rol pentru NOU FARA ROL').value).toBe('')
    expect(u.camp('Rol pentru fara.profil@gazpet.ro')).toBe(null)
    const opt = [...u.camp('Rol pentru POPESCU ION').querySelectorAll('option')].map(o => o.value).filter(Boolean)
    expect(opt).toEqual(['superadmin', 'admin_logistica', 'manager_santier', 'sef_echipa', 'contabilitate', 'hr', 'gestionar', 'magazioner'])
    const aproba = u.butoane().filter(x => x.textContent === 'Aprobă')
    expect(aproba.length).toBe(2)
    expect(aproba[1].disabled).toBe(true)          // fara rol ales: nu se poate apasa
    await u.apasa(aproba[1])
    expect(u.d.querySelector('[role="dialog"]')).toBe(null)
    expect(b.aprobari().length).toBe(0)
  })

  it('aprobare: confirmarea spune numele si rolul ALES (si ca il inlocuieste pe cel de azi) -> RPC cu exact acel rol -> contul dispare', async () => {
    const b = baza([rand()]), tt = toasturi()
    let aprobat = 0
    const u = await monteaza(<Pagina client={b.client} showToast={tt.f} onAprobat={() => aprobat++} />)
    await u.pana(() => u.text().includes('POPESCU ION'))
    await u.scrie(u.camp('Rol pentru POPESCU ION'), 'gestionar')
    await u.apasa(u.buton('Aprobă'))
    const dlg = u.d.querySelector('[role="dialog"]').textContent
    expect(dlg).toContain('Aprobi contul lui POPESCU ION (ion.popescu@gazpet.ro) cu rolul „Gestionar”')
    expect(dlg).toContain('Rolul de azi („Manager Șantier”) va fi înlocuit cu „Gestionar”')
    await u.apasa(u.buton('Renunță'))
    expect(b.aprobari().length).toBe(0)
    await u.apasa(u.buton('Aprobă'))
    await u.apasa(u.buton('Da, aprobă'))
    await u.pana(() => u.text().includes('Niciun cont nu așteaptă aprobarea'))
    expect(b.aprobari()).toEqual([['fn_cont_aproba_erp', { p_auth_user_id: 'u-a', p_rol: 'gestionar' }]])
    expect(tt.t.at(-1)).toEqual(['success', 'Contul lui POPESCU ION a fost aprobat cu rolul „Gestionar”. Se poate loga acum.'])
    expect(aprobat).toBe(1)
  })

  it('cont suspendat (ban activ): confirmarea si mesajul de dupa aprobare NU promit logarea', async () => {
    const b = baza([rand({ suspendat: true })]), tt = toasturi()
    const u = await monteaza(<Pagina client={b.client} showToast={tt.f} />)
    await u.pana(() => u.text().includes('POPESCU ION'))
    await u.apasa(u.buton('Aprobă'))
    const dlg = u.d.querySelector('[role="dialog"]').textContent
    expect(dlg).toMatch(/suspendat.*NU îl deblochează/)
    expect(dlg).not.toMatch(/se poate loga în ERP/)
    await u.apasa(u.buton('Da, aprobă'))
    await u.pana(() => tt.t.length > 0)
    expect(b.aprobari()).toEqual([['fn_cont_aproba_erp', { p_auth_user_id: 'u-a', p_rol: 'manager_santier' }]])
    expect(tt.t.at(-1)[0]).toBe('warning')
    expect(tt.t.at(-1)[1]).toMatch(/dar e suspendat: nu se poate loga/)
    expect(tt.t.at(-1)[1]).not.toMatch(/Se poate loga acum/)
  })

  for (const [caz, aprobatTotusi, asteptat] of [['raspuns pierdut, contul inca neaprobat', false, /apare tot neaprobat/], ['raspuns pierdut, aprobarea a trecut', true, /aprobarea a trecut/]]) {
    it(`rezultat necunoscut (${caz}): se reciteste lista, NU se retrimite`, async () => {
      const b = baza([rand()], () => ({ data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0, aprobatTotusi }))
      const tt = toasturi()
      const u = await monteaza(<Pagina client={b.client} showToast={tt.f} />)
      await u.pana(() => u.text().includes('POPESCU ION'))
      const citiriInainte = b.apeluri.filter(a => a[0] === 'fn_conturi_neaprobate').length
      await u.apasa(u.buton('Aprobă'))
      await u.apasa(u.buton('Da, aprobă'))
      await u.pana(() => tt.t.length > 0)
      expect(tt.t.at(-1)[1]).toMatch(asteptat)
      expect(b.aprobari().length).toBe(1)
      expect(b.apeluri.filter(a => a[0] === 'fn_conturi_neaprobate').length).toBe(citiriInainte + 1)
      expect(u.text().includes('POPESCU ION')).toBe(!aprobatTotusi)
    })
  }

  it('refuz cert (deja aprobat) = mesajul serverului + lista recitita; eroarea listei se vede (nu „niciun cont”)', async () => {
    const b = baza([rand()], () => ({ data: null, error: { message: 'PORTAL_TARGET_CLASSIFIED' }, status: 400, treci: false }))
    const tt = toasturi()
    const u = await monteaza(<Pagina client={b.client} showToast={tt.f} />)
    await u.pana(() => u.text().includes('POPESCU ION'))
    await u.apasa(u.buton('Aprobă'))
    await u.apasa(u.buton('Da, aprobă'))
    await u.pana(() => tt.t.length > 0)
    expect(tt.t.at(-1)).toEqual(['error', 'Contul a fost deja aprobat (sau e cont de teren).'])
    curataTot()
    const e = { rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.fn_conturi_neaprobate' }, status: 404 }) }
    const u2 = await monteaza(<Pagina client={e} showToast={() => {}} />)
    await u2.pana(() => u2.text().includes('Lista nu e disponibilă încă'))
    expect(u2.text()).not.toContain('Niciun cont')
  })

  it('ne-owner: nu se cere nimic si nu se afiseaza nimic', async () => {
    const b = baza([rand()])
    const u = await monteaza(<Pagina client={b.client} showToast={() => {}} activ={false} />)
    expect(b.apeluri).toEqual([])
    expect(u.text()).toBe('')
  })

  it('pe telefon (360 px): nicio latime fixa peste 360 px, randurile se impart (flexWrap), fereastra de confirmare incape', async () => {
    const b = baza([rand({ nume: 'NUME FOARTE LUNG DE ANGAJAT CU MULTE PRENUME', email: 'adresa.foarte.lunga.de.mail.pentru.test@gazpet.ro' })])
    const u = await monteaza(<Pagina client={b.client} showToast={() => {}} />)
    u.j.window.innerWidth = 360
    await u.pana(() => u.text().includes('NUME FOARTE LUNG'))
    await u.apasa(u.buton('Aprobă'))
    const prea = [...u.d.querySelectorAll('[style]')].filter(el => ['width', 'minWidth'].some(k => { const v = el.style[k]; return /px$/.test(v) && parseFloat(v) > 360 }))
    expect(prea.map(el => el.outerHTML.slice(0, 80))).toEqual([])
    expect(u.d.querySelector('[role="dialog"]').style.width).toBe('min(420px, 92vw)')
    const randuri = [...u.d.querySelectorAll('[data-cont] > div')].filter(x => x.style.display === 'flex')
    expect(randuri.length).toBeGreaterThan(0)
    for (const r of randuri) expect(r.style.flexWrap).toBe('wrap')
    expect(u.d.querySelector('[data-cont] [style*="break-all"]')).not.toBe(null)
  })
})
