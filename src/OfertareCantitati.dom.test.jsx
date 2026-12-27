// Test de ecran (jsdom + react-dom) pentru Ofertare → Cantități: componenta REALĂ, clientul Supabase FALS (INSERT numărat, erori injectabile
// pe citire). Review #1530 Astra 6.3 P1: „＋ rând” → INSERT reușit → reîncărcarea listei PICĂ → pe codul vechi omul primea „Nimic nu a fost
// calculat sau salvat — reîncearcă” și, reîncercând, insera ÎNCĂ un rând. Acum mesajul spune că rândul a fost adăugat și că lista nu s-a
// putut reciti, lista nu se arată parțial, iar „Reîncarcă” o aduce când sursa își revine. Fără jsdom suita PICĂ explicit (domObligatoriu).
import React from 'react'
import { afterEach, it, expect, vi } from 'vitest'

const st = vi.hoisted(() => ({ tabele: {}, cereri: [], erori: {}, inserturi: [], laInsert: null, respinge: {} }))
vi.mock('./lib/supabase.js', async () => {
  const { creeazaClientFals } = await import('./lib/supabaseFalsPlafon.js')
  const baza = creeazaClientFals(st)
  return { supabase: {
    from: t => {
      const q = baza.from(t)
      q.insert = p => { st.inserturi.push({ tabel: t, ...p }); st.laInsert?.(); return { then: (ok, ko) => Promise.resolve({ data: null, error: null }).then(ok, ko) } }
      // st.respinge[tabel] = mesaj: cererea e RESPINSĂ (ca o eroare de rețea din fetch), nu rezolvată cu { error }
      const raspunde = q.then
      q.then = (ok, ko) => st.respinge[t] ? Promise.reject(new Error(st.respinge[t])).then(ok, ko) : raspunde(ok, ko)
      return q
    },
    functions: { invoke: async () => ({ data: null, error: { message: 'nu în test' } }) },
  } }
})
import CantitatiPanel from './OfertareCantitati.jsx'
import { domObligatoriu, monteaza, curataTot } from './restDecontat/restDecontat.testutil.jsx'

afterEach(() => { curataTot(); st.tabele = {}; st.cereri = []; st.erori = {}; st.inserturi = []; st.laInsert = null; st.respinge = {} })
const licitatii = [{ id: 1, nr_anunt: 'A-1', obiect: 'Conductă de test', status: 'go', termen_depunere: '2027-01-15' }]

domObligatoriu('Ofertare > Cantități (jsdom + react-dom)', () => {
  it('rând adăugat + reîncărcare picată: mesajul spune că rândul E salvat (nu „nimic salvat”), lista nu se arată, „Reîncarcă” o aduce', async () => {
    st.tabele = { ofertare_cantitati: [], ofertare_clarificari: [] }
    const toasturi = []
    const u = await monteaza(<CantitatiPanel licitatii={licitatii} profile={{ id: 'p1' }} showToast={(m, k) => toasturi.push([k, m])} initialLicId={1} />)
    await u.pana(() => u.text().includes('Nicio cantitate încă'))
    // INSERT-ul reușește (rândul intră în BD), dar imediat după, citirea listei pică
    st.laInsert = () => { st.tabele.ofertare_cantitati.push({ id: 101, licitatie_id: 1, denumire: 'Material/articol nou', status: 'extras', ordine: null }); st.erori = { ofertare_cantitati: { message: 'timeout' } } }
    await u.apasa(u.buton('＋ rând'))
    await u.pana(() => toasturi.length >= 1)
    expect(st.inserturi.length).toBe(1)
    const [, mesaj] = toasturi.at(-1)
    expect(mesaj).toContain('Rândul a fost adăugat. Lista de cantități nu s-a putut reciti complet (timeout)')
    expect(mesaj).not.toMatch(/Nimic nu a fost calculat sau salvat/)   // codul vechi: mesaj fals → omul repeta adăugarea → al doilea rând
    expect(u.d.querySelector('[data-eroare-lista]')).not.toBeNull()
    expect(u.text()).not.toContain('Nicio cantitate încă')             // nici „gol”, nici listă parțială
    expect(u.d.querySelectorAll('tbody tr').length).toBe(0)
    // sursa își revine → Reîncarcă aduce rândul adăugat, fără altă inserare
    st.erori = {}
    await u.apasa(u.buton('Reîncarcă'))
    await u.pana(() => u.d.querySelectorAll('tbody tr').length === 1)
    expect(u.d.querySelector('[data-eroare-lista]')).toBeNull()
    expect(st.inserturi.length).toBe(1)
  })

  it('review Jakarinos r63 P2: numărarea clarificărilor PICĂ, cantitățile se citesc complet → lista se ARATĂ (ca pe main), numărul rămâne necunoscut, cu mesaj', async () => {
    st.tabele = { ofertare_cantitati: [{ id: 1, licitatie_id: 1, denumire: 'Țeavă DN100', status: 'extras', ordine: 1 }, { id: 2, licitatie_id: 1, denumire: 'Cot 90°', status: 'extras', ordine: 2 }], ofertare_clarificari: [] }
    st.erori = { ofertare_clarificari: { message: 'cazut' } }
    const toasturi = []
    const u = await monteaza(<CantitatiPanel licitatii={licitatii} profile={{ id: 'p1' }} showToast={(m, k) => toasturi.push([k, m])} initialLicId={1} />)
    await u.pana(() => u.d.querySelectorAll('tbody tr').length === 2)   // codul din r2: eroarea clarificărilor arunca → lista ascunsă, „Reîncarcă”
    expect(u.d.querySelector('[data-eroare-lista]')).toBeNull()
    expect([...u.d.querySelectorAll('tbody input')].some(i => i.value === 'Țeavă DN100')).toBe(true)   // denumirile sunt în câmpuri editabile
    expect(u.text()).toContain('Cantități (2)')
    expect(u.text()).toContain('Clarificările s-au mutat în ecranul lor —')          // fără „(N pe licitația asta)”: numărul nu e 0, e necunoscut
    expect(u.text()).not.toMatch(/\(\d+ pe licitația asta\)/)
    expect(toasturi.some(([, m]) => /Numărul clarificărilor nu s-a putut citi \(cazut\)/.test(m))).toBe(true)
    expect(toasturi.some(([, m]) => /Lista de cantități nu s-a putut/.test(m))).toBe(false)
  })

  it('Jakarinos r7 P2: numărarea clarificărilor e RESPINSĂ (eroare de rețea, nu { error }) → tot lista se arată, numărul necunoscut, cu mesaj', async () => {
    st.tabele = { ofertare_cantitati: [{ id: 1, licitatie_id: 1, denumire: 'Țeavă DN100', status: 'extras', ordine: 1 }], ofertare_clarificari: [] }
    st.respinge = { ofertare_clarificari: 'Failed to fetch' }
    const toasturi = []
    const u = await monteaza(<CantitatiPanel licitatii={licitatii} profile={{ id: 'p1' }} showToast={(m, k) => toasturi.push([k, m])} initialLicId={1} />)
    await u.pana(() => u.d.querySelectorAll('tbody tr').length === 1)   // codul din r7: respingerea cădea în catch-ul întregii liste → lista ascunsă
    expect(u.d.querySelector('[data-eroare-lista]')).toBeNull()
    expect(u.text()).not.toMatch(/\(\d+ pe licitația asta\)/)
    expect(toasturi.some(([, m]) => /Numărul clarificărilor nu s-a putut citi \(Failed to fetch\)/.test(m))).toBe(true)
    expect(toasturi.some(([, m]) => /Lista de cantități nu s-a putut/.test(m))).toBe(false)
  })
})
