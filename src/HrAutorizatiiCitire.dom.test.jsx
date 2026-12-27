// Test de ecran (jsdom + react-dom) pentru HR → Citire autorizații: componenta REALĂ, clientul Supabase FALS (tabele în memorie, erori injectabile,
// apelul AI `functions.invoke` NUMĂRAT — fiecare apel costă bani). Review #1530 Astra 6.3 P1:
//  (1) când reîncărcarea de după o citire pică, pe codul vechi rămâneau listele VECHI (document deja legat între timp = tot „necitit”) și butonul
//      „Citește documentele (N)” activ → recitire pe bani; acum: nimic afișat, nimic de citit, mesaj + „Reîncarcă”;
//  (2) showToast din HR.jsx se recreează la fiecare randare; cu el în dependențele lui `reload`, o eroare persistentă dădea bucla
//      eroare → toast → randare → reload → eroare …; acum o singură citire.
// Fără jsdom suita PICĂ explicit (domObligatoriu), ca restul testelor de ecran.
import React, { useState } from 'react'
import { afterEach, it, expect, vi } from 'vitest'

const st = vi.hoisted(() => ({ tabele: {}, cereri: [], erori: {}, invocari: 0, asteapta: {}, inZbor: 0 }))
vi.mock('./lib/supabase.js', async () => {
  const { creeazaClientFals } = await import('./lib/supabaseFalsPlafon.js')
  const baza = creeazaClientFals(st)
  return { supabase: {
    from: t => {
      const q = baza.from(t)
      q.is = (c, v) => { q.filtre.push(r => v === null ? r[c] == null : r[c] === v); return q }
      q.in = (c, vals) => { q.filtre.push(r => vals.includes(r[c])); return q }
      // st.asteapta[tabel] = promisiune: răspunsul tabelului e ținut în așteptare până se rezolvă (simulează o reîncărcare lentă)
      const raspunde = q.then
      q.then = (ok, ko) => { const p = st.asteapta[t]; if (!p) return raspunde(ok, ko); st.inZbor++; return p.then(() => raspunde(ok, ko)) }
      return q
    },
    functions: { invoke: async () => { st.invocari++; if (st.asteaptaAI) await st.asteaptaAI; return { data: { este_autorizatie: true }, error: null } } },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: 'about:blank' }, error: null }) }) },
  } }
})
import HrAutorizatiiCitire from './HrAutorizatiiCitire.jsx'
import { domObligatoriu, monteaza, curataTot } from './restDecontat/restDecontat.testutil.jsx'

afterEach(() => { curataTot(); st.tabele = {}; st.cereri = []; st.erori = {}; st.invocari = 0; st.asteapta = {}; st.asteaptaAI = null; st.inZbor = 0 })
const amana = () => { let res; const p = new Promise(r => { res = r }); return { p, res } }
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
    // (r63: verificarea „e deja legat?” de dinaintea apelului citește și ea hr_autorizatii, deci eroarea se injectează abia cât apelul AI e în zbor)
    u.j.window.confirm = () => true
    const ai = amana()
    st.asteaptaAI = ai.p
    await u.apasa(u.buton('Citește documentele'))
    await u.pana(() => st.invocari === 1)
    st.erori = { hr_autorizatii: { message: 'timeout' } }
    ai.res(); st.asteaptaAI = null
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

  it('review Jakarinos r4 P1: cât reîncărcarea de după citire e ÎN CURS, lista veche nu se vede, butonul e inactiv și al doilea clic nu mai plătește nimic', async () => {
    st.tabele = { hr_documente_personale: [doc(1)], hr_autorizatii_propuneri: [], hr_autorizatii: [] }
    const u = await monteaza(<HrAutorizatiiCitire profile={{ id: 'p1' }} canEdit showToast={() => {}} />)
    await u.pana(() => u.text().includes('Necitite (1)'))
    await u.apasa(u.buton('Necitite'))
    expect(u.d.querySelectorAll('tbody tr').length).toBe(1)
    u.j.window.confirm = () => true
    const lent = amana()
    st.asteapta = { hr_documente_personale: lent.p }   // reîncărcarea de după citire rămâne în așteptare
    await u.apasa(u.buton('Citește documentele'))
    await u.pana(() => st.invocari === 1)
    await u.asteapta(4)
    // codul vechi: `setToate(null)` + `await reload()` lăsau docs / legate vechi în stare → „Necitite (1)”, buton activ, al doilea clic = încă un apel AI
    expect(u.text()).toContain('Se încarcă')
    expect(u.text()).toContain('Necitite (0)')
    expect(u.d.querySelector('tbody')).toBeNull()
    expect(u.buton('Citește documentele').disabled).toBe(true)
    await u.apasa(u.buton('Citește documentele'))
    expect(st.invocari).toBe(1)
    // reîncărcarea se termină: lista revine (documentul tot necitit în datele false), butonul se reactivează
    lent.res()
    await u.pana(() => u.d.querySelectorAll('tbody tr').length === 1)
    expect(u.text()).toContain('Necitite (1)')
    expect(u.buton('Citește documentele').disabled).toBe(false)
    expect(citiri('hr_documente_personale')).toBe(4)               // montare + o reîncărcare, fiecare în 2 pagini (a doua goală = sfârșit); nimic în plus
  })

  it('review Jakarinos r5 P2: ecranul PĂRĂSIT în timpul citirii — bucla se oprește după apelul în curs (documentele rămase nu se mai plătesc), fără reîncărcare după demontare', async () => {
    st.tabele = { hr_documente_personale: [doc(1), doc(2), doc(3)], hr_autorizatii_propuneri: [], hr_autorizatii: [] }
    const toasturi = []
    const u = await monteaza(<HrAutorizatiiCitire profile={{ id: 'p1' }} canEdit showToast={(m, k) => toasturi.push([k, m])} />)
    await u.pana(() => u.text().includes('Necitite (3)'))
    u.j.window.confirm = () => true
    const ai = amana()
    st.asteaptaAI = ai.p                                            // primul apel AI rămâne în zbor
    await u.apasa(u.buton('Citește documentele'))
    await u.pana(() => st.invocari === 1)
    const citiriInainte = citiri('hr_documente_personale')
    await u.demonteaza()                                            // omul pleacă din ecran
    ai.res(); st.asteaptaAI = null                                  // primul apel se termină abia acum
    await u.asteapta(8)
    expect(st.invocari).toBe(1)                                     // codul vechi: continua cu documentele 2 și 3 (încă două citiri plătite)
    expect(citiri('hr_documente_personale')).toBe(citiriInainte)    // nicio reîncărcare după demontare
    expect(toasturi.filter(([, m]) => /Citite/.test(m))).toEqual([])
  })

  it('review Jakarinos r6 P2: ecranul părăsit în timpul REÎNCĂRCĂRII — paginarea nu mai cere pagina următoare și, după citire, nu mai apare toast-ul „Citite”', async () => {
    // (a) demontare cât prima pagină e în zbor: pagina a doua (cea goală, de sfârșit) nu se mai cere
    st.tabele = { hr_documente_personale: [doc(1)], hr_autorizatii_propuneri: [], hr_autorizatii: [] }
    const pagina = amana()
    st.asteapta = { hr_documente_personale: pagina.p }
    const u = await monteaza(<HrAutorizatiiCitire profile={{ id: 'p1' }} canEdit showToast={() => {}} />)
    await u.pana(() => st.inZbor === 1)                             // prima pagină e cerută și ținută în zbor
    await u.demonteaza()
    pagina.res(); st.asteapta = {}
    await u.asteapta(8)
    expect(citiri('hr_documente_personale')).toBe(1)                // codul vechi: și pagina 2 (paginarea continua după demontare)
    curataTot()
    // (b) demontare cât reîncărcarea de după citire e în zbor: fără toast de succes
    st.cereri = []; st.invocari = 0
    const toasturi = []
    const u2 = await monteaza(<HrAutorizatiiCitire profile={{ id: 'p1' }} canEdit showToast={(m, k) => toasturi.push([k, m])} />)
    await u2.pana(() => u2.text().includes('Necitite (1)'))
    u2.j.window.confirm = () => true
    const lent = amana()
    st.asteapta = { hr_documente_personale: lent.p }
    await u2.apasa(u2.buton('Citește documentele'))
    await u2.pana(() => st.invocari === 1 && u2.text().includes('Se încarcă'))
    await u2.demonteaza()
    lent.res(); st.asteapta = {}
    await u2.asteapta(8)
    expect(toasturi.filter(([, m]) => /Citite/.test(m))).toEqual([])   // codul vechi: „Citite 1 din 1 …” după ce omul plecase
  })

  it('review Jakarinos r63 P1: documentul B e LEGAT în bază cât se citește A (reîncărcare intercalată) → B nu se mai plătește: înaintea fiecărui apel se verifică în bază', async () => {
    st.tabele = { hr_documente_personale: [doc(1), doc(2)], hr_autorizatii_propuneri: [], hr_autorizatii: [] }
    const toasturi = []
    const u = await monteaza(<HrAutorizatiiCitire profile={{ id: 'p1' }} canEdit showToast={(m, k) => toasturi.push([k, m])} />)
    await u.pana(() => u.text().includes('Necitite (2)'))
    u.j.window.confirm = () => true
    const ai = amana()
    st.asteaptaAI = ai.p                                            // apelul AI pentru A rămâne în zbor
    await u.apasa(u.buton('Citește documentele'))
    await u.pana(() => st.invocari === 1)
    // între timp, altcineva (sau acceptarea unei propuneri din alt tab) leagă documentul B de o autorizație
    st.tabele.hr_autorizatii.push({ id: 50, document_personal_id: 2, deleted_at: null })
    ai.res(); st.asteaptaAI = null
    await u.pana(() => toasturi.some(([, m]) => /Citite/.test(m)))
    expect(st.invocari).toBe(1)                                     // codul vechi: 2 apeluri (bucla ținea lista de la pornire, B se plătea degeaba)
    expect(toasturi.at(-1)[1]).toMatch(/Citite 1 din 2/)
    expect(toasturi.at(-1)[1]).toMatch(/1 sărite \(legate între timp\)/)
    expect(u.text()).toContain('Necitite (1)')                      // după reîncărcare: B e legat (dispare); A rămâne „necitit” doar pentru că AI-ul fals nu scrie propuneri
  })
  it('review r63 P1 (b): verificarea „e deja legat?” PICĂ înaintea documentului → citirea se OPREȘTE (nu se plătește pe încredere), cu mesaj', async () => {
    st.tabele = { hr_documente_personale: [doc(1), doc(2), doc(3)], hr_autorizatii_propuneri: [], hr_autorizatii: [] }
    const toasturi = []
    const u = await monteaza(<HrAutorizatiiCitire profile={{ id: 'p1' }} canEdit showToast={(m, k) => toasturi.push([k, m])} />)
    await u.pana(() => u.text().includes('Necitite (3)'))
    u.j.window.confirm = () => true
    const ai = amana()
    st.asteaptaAI = ai.p
    await u.apasa(u.buton('Citește documentele'))
    await u.pana(() => st.invocari === 1)
    st.erori = { hr_autorizatii: { message: 'cazut' } }            // verificarea pentru documentul 2 va pica
    ai.res(); st.asteaptaAI = null
    await u.pana(() => toasturi.some(([, m]) => /Citite/.test(m)))
    expect(st.invocari).toBe(1)                                     // documentele 2 și 3 nu se plătesc
    expect(toasturi.at(-1)[1]).toMatch(/OPRIT: verificarea „e deja legat\?” a picat \(cazut\)/)
    expect(toasturi.at(-1)[0]).toBe('warn')
  })

  it('Jakarinos r7 P1 (partea de ecran): „Oprește” apăsat CÂT verificarea „e deja legat?” e în zbor → documentul nu se mai plătește; demontarea în timpul verificării → nimic', async () => {
    // (a) Oprește în timpul verificării documentului 2
    st.tabele = { hr_documente_personale: [doc(1), doc(2)], hr_autorizatii_propuneri: [], hr_autorizatii: [] }
    const toasturi = []
    const u = await monteaza(<HrAutorizatiiCitire profile={{ id: 'p1' }} canEdit showToast={(m, k) => toasturi.push([k, m])} />)
    await u.pana(() => u.text().includes('Necitite (2)'))
    u.j.window.confirm = () => true
    const ai = amana()
    st.asteaptaAI = ai.p
    await u.apasa(u.buton('Citește documentele'))
    await u.pana(() => st.invocari === 1)
    const verif = amana()
    st.asteapta = { hr_autorizatii: verif.p }                      // verificarea pentru documentul 2 rămâne în zbor
    ai.res(); st.asteaptaAI = null
    await u.pana(() => st.inZbor >= 1)
    await u.apasa(u.buton('Oprește'))                               // omul oprește cât verificarea e în zbor
    verif.res(); st.asteapta = {}
    await u.pana(() => toasturi.some(([, m]) => /Citite/.test(m)))
    expect(st.invocari).toBe(1)                                     // codul din r7: verificarea „nu e legat” → apelul plătit pornea deși omul oprise
    expect(toasturi.at(-1)[1]).toMatch(/Citite 1 din 2 \(oprit de tine\)/)
    curataTot()
    // (b) demontare în timpul verificării: niciun apel, niciun toast
    st.cereri = []; st.invocari = 0; st.tabele = { hr_documente_personale: [doc(1), doc(2)], hr_autorizatii_propuneri: [], hr_autorizatii: [] }
    const t2 = []
    const u2 = await monteaza(<HrAutorizatiiCitire profile={{ id: 'p1' }} canEdit showToast={(m, k) => t2.push([k, m])} />)
    await u2.pana(() => u2.text().includes('Necitite (2)'))
    u2.j.window.confirm = () => true
    const ai2 = amana()
    st.asteaptaAI = ai2.p
    await u2.apasa(u2.buton('Citește documentele'))
    await u2.pana(() => st.invocari === 1)
    const verif2 = amana()
    st.asteapta = { hr_autorizatii: verif2.p }
    ai2.res(); st.asteaptaAI = null
    await u2.pana(() => st.inZbor >= 1)
    await u2.demonteaza()
    verif2.res(); st.asteapta = {}
    await u2.asteapta(8)
    expect(st.invocari).toBe(1)
    expect(t2.filter(([, m]) => /Citite/.test(m))).toEqual([])
  })

  it('sub React.StrictMode (main.jsx; în dezvoltare montare → curățenie → montare) ecranul se încarcă normal: semnalele de demontare se resetează la remontare', async () => {
    st.tabele = { hr_documente_personale: [doc(1)], hr_autorizatii_propuneri: [], hr_autorizatii: [] }
    const u = await monteaza(<React.StrictMode><HrAutorizatiiCitire profile={{ id: 'p1' }} canEdit showToast={() => {}} /></React.StrictMode>)
    await u.pana(() => u.text().includes('Necitite (1)'))
    expect(u.text()).not.toContain('Se încarcă')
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
