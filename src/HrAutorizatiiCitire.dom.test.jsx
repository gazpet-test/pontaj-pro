// Test de ecran (jsdom + react-dom) pentru HR → Citire autorizații: componenta REALĂ, clientul Supabase FALS (tabele în memorie, erori injectabile,
// apelul AI `functions.invoke` NUMĂRAT — fiecare apel costă bani). Review #1530 Astra 6.3 P1:
//  (1) când reîncărcarea de după o citire pică, pe codul vechi rămâneau listele VECHI (document deja legat între timp = tot „necitit”) și butonul
//      „Citește documentele (N)” activ → recitire pe bani; acum: nimic afișat, nimic de citit, mesaj + „Reîncarcă”;
//  (2) showToast din HR.jsx se recreează la fiecare randare; cu el în dependențele lui `reload`, o eroare persistentă dădea bucla
//      eroare → toast → randare → reload → eroare …; acum o singură citire.
// Fără jsdom suita PICĂ explicit (domObligatoriu), ca restul testelor de ecran.
import React, { useState } from 'react'
import { afterEach, it, expect, vi } from 'vitest'

const st = vi.hoisted(() => ({ tabele: {}, cereri: [], erori: {}, invocari: 0 }))
vi.mock('./lib/supabase.js', async () => {
  const { creeazaClientFals } = await import('./lib/supabaseFalsPlafon.js')
  const baza = creeazaClientFals(st)
  return { supabase: {
    from: t => {
      const q = baza.from(t)
      q.is = (c, v) => { q.filtre.push(r => v === null ? r[c] == null : r[c] === v); return q }
      q.in = (c, vals) => { q.filtre.push(r => vals.includes(r[c])); return q }
      return q
    },
    functions: { invoke: async () => { st.invocari++; return { data: { este_autorizatie: true }, error: null } } },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: 'about:blank' }, error: null }) }) },
  } }
})
import HrAutorizatiiCitire from './HrAutorizatiiCitire.jsx'
import { domObligatoriu, monteaza, curataTot } from './restDecontat/restDecontat.testutil.jsx'

afterEach(() => { curataTot(); st.tabele = {}; st.cereri = []; st.erori = {}; st.invocari = 0 })
const doc = (id, extra = {}) => ({ id, employee_id: 7, observatii: 'Autorizatie ISCIR sudor', fisier_path: `dosar/${id}.pdf`, activ: true, deleted_at: null, tip: { cod: 'alte', denumire: 'Alt document' }, emp: { name: 'POP ION' }, ...extra })
const citiri = tabel => st.cereri.filter(c => c.tabel === tabel && c.op === 'select').length

domObligatoriu('HR > Citire autorizații (jsdom + react-dom)', () => {
  it('reîncărcarea picată după o citire: nimic afișat, butonul de citire inactiv, un singur apel AI; „Reîncarcă” readuce lista', async () => {
    st.tabele = { hr_documente_personale: [doc(1)], hr_autorizatii_propuneri: [], hr_autorizatii: [] }
    const toasturi = []
    const u = await monteaza(<HrAutorizatiiCitire profile={{ id: 'p1' }} canEdit showToast={(m, k) => toasturi.push([k, m])} />)
    await u.pana(() => u.text().includes('Necitite (1)'))
    expect(u.buton('Citește documentele').disabled).toBe(false)
    await u.apasa(u.buton('Necitite'))
    expect(u.d.querySelectorAll('tbody tr').length).toBe(1)
    expect(u.text()).toContain('POP ION')
    // omul citește documentul (confirmă costul); după citire, reîncărcarea legăturilor PICĂ
    u.j.window.confirm = () => true
    st.erori = { hr_autorizatii: { message: 'timeout' } }
    await u.apasa(u.buton('Citește documentele'))
    await u.pana(() => u.text().includes('Reîncarcă'))
    expect(st.invocari).toBe(1)
    expect(u.text()).toContain('Documentele și propunerile nu s-a putut citi complet (timeout)')
    expect(u.text()).toContain('Necitite (0)')                      // lista veche NU rămâne (codul vechi: „Necitite (1)”, document recitibil pe bani)
    expect(u.buton('Citește documentele').disabled).toBe(true)
    expect(u.d.querySelector('[data-eroare-lista]')).not.toBeNull()
    expect(u.d.querySelector('table')).toBeNull()                    // fila „Necitite” rămâne aleasă, dar tabelul nu se arată
    expect(u.text()).not.toContain('POP ION')
    // butonul inactiv: nicio citire plătită în plus
    await u.apasa(u.buton('Citește documentele'))
    expect(st.invocari).toBe(1)
    // Reîncarcă după ce sursa și-a revenit → lista e din nou completă
    st.erori = {}
    await u.apasa(u.buton('Reîncarcă'))
    await u.pana(() => u.text().includes('Necitite (1)'))
    expect(u.d.querySelector('[data-eroare-lista]')).toBeNull()
    expect(u.d.querySelectorAll('tbody tr').length).toBe(1)
    expect(u.buton('Citește documentele').disabled).toBe(false)
  })

  it('showToast recreat la fiecare randare a părintelui (ca în HR.jsx) + eroare persistentă: o SINGURĂ citire, nu o buclă', async () => {
    st.tabele = { hr_documente_personale: [doc(1)], hr_autorizatii_propuneri: [], hr_autorizatii: [] }
    st.erori = { hr_documente_personale: { message: 'cazut' } }
    let randari = 0
    function Parinte() {
      const [toast, setToast] = useState(null)   // ca HR.jsx: showToast schimbă starea părintelui → randare nouă → funcție NOUĂ
      randari++
      const showToast = (msg, type) => setToast({ msg, type })
      return <div><span data-toast>{toast?.msg || ''}</span><HrAutorizatiiCitire profile={{ id: 'p1' }} canEdit showToast={showToast} /></div>
    }
    const u = await monteaza(<Parinte />)
    await u.pana(() => u.text().includes('Reîncarcă'))
    await u.asteapta(10)
    expect(citiri('hr_documente_personale')).toBe(1)                 // codul vechi: reload la fiecare randare → zeci de citiri (buclă)
    expect(randari).toBeGreaterThanOrEqual(2)                         // părintele chiar s-a re-randat după toast (deci funcția s-a schimbat)
    expect(u.d.querySelector('[data-toast]').textContent).toContain('nu s-a putut citi complet')
  })
})
