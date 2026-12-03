// Tranzițiile controlerului ecranului „🧱 Schelet carte” (CTC S0a), cerute de review (Jakarinos ecran r2): L24 (sesiunea modalului),
// L05 (draftul supraviețuiește unei recitiri eșuate), schimbarea cărții, refuzurile. Fără React: controlerul e cel folosit EFECTIV de
// CtcScheletCarte.jsx. Așteptările sunt scrise de mână din contract (docs/ctc/S0_SCHELET_CARTE.md §1.5) și din review, nu din cod (L25).
import { describe, it, expect } from 'vitest'
import { creeazaControlerSchelet, MESAJ_SALVARE_VECHE, MESAJ_RECITIT, MESAJ_FARA_DREPT_SCHELET, MESAJ_EDITAT_IN_TIMPUL_SALVARII } from './ctcScheletControler.js'

// promisiune controlată din test
const amanata = () => { let ok, nu; const p = new Promise((a, b) => { ok = a; nu = b }); return { p, ok, nu } }
const eroare = (code, status, message = 'x') => { const e = new Error(message); e.code = code; e.status = status; return e }
const CARTI = [{ id: 7, denumire_obiectiv: 'B', proiect_id: 70 }, { id: 3, denumire_obiectiv: 'A', proiect_id: 30 }]
const schelet = (carteId, v = 1) => ({ carte: { id: carteId, proiect_id: carteId * 10 }, view: { carte_id: carteId, unitati_active: v }, configuratii: [], unitati: [], pccvi: [], profiluri: [], versiuni: [], versiuniAfisate: [], pozitii: [], optiuni: {}, tipuri: ['alta'], tronsoane: [], tronsoaneEroare: null })

function mediu({ carti = CARTI, carteInitiala = 3 } = {}) {
  const toasturi = [], fotografii = [], citiri = []
  let raspunsSchelet = async (id) => schelet(id)
  const ctrl = creeazaControlerSchelet({
    citesteCarti: async () => carti,
    citesteSchelet: (id) => { citiri.push(id); return raspunsSchelet(id) },
    peToast: (m, t = 'success') => toasturi.push({ m, t }),
    peSchimbare: (f) => fotografii.push(f),
    carteInitiala,
  })
  return { ctrl, toasturi, fotografii, citiri, setSchelet: (f) => { raspunsSchelet = f } }
}
const asteapta = () => new Promise(r => setTimeout(r, 0))

describe('încărcarea', () => {
  it('alege cartea din storage dacă există, altfel prima (sortate după denumire); fără cărți = fara_carte', async () => {
    const m = mediu(); await m.ctrl.incarca()
    expect(m.ctrl.stare()).toMatchObject({ carteId: 3, stareInc: 'gata' }); expect(m.ctrl.stare().carti.map(c => c.id)).toEqual([3, 7])
    const m2 = mediu({ carteInitiala: 999 }); await m2.ctrl.incarca()
    expect(m2.ctrl.stare()).toMatchObject({ carteId: 3, stareInc: 'gata' })
    const m3 = mediu({ carti: [] }); await m3.ctrl.incarca()
    expect(m3.ctrl.stare()).toMatchObject({ carteId: null, stareInc: 'fara_carte', date: null })
  })
  it('cartea vizibilă fără rând în view = fără drept pe schelet (explicit), nu „fără configurație”; eroarea de citire e clasificată', async () => {
    const m = mediu(); m.setSchelet(async (id) => ({ ...schelet(id), view: null })); await m.ctrl.incarca()
    expect(m.ctrl.stare()).toMatchObject({ stareInc: 'fara_drept', mesaj: MESAJ_FARA_DREPT_SCHELET, date: null })
    const m2 = mediu(); m2.setSchelet(async () => { throw eroare('42P01', 404) }); await m2.ctrl.incarca()
    expect(m2.ctrl.stare().stareInc).toBe('neactivat')
    const m3 = mediu(); m3.setSchelet(async () => { throw eroare('42501', 403) }); await m3.ctrl.incarca()
    expect(m3.ctrl.stare().stareInc).toBe('fara_drept')
  })
  it('L24: citirea listei primește continua(); devine false la demontare și la o încărcare mai nouă', async () => {
    const pasi = []
    const ctrl = creeazaControlerSchelet({
      citesteCarti: async (continua) => { pasi.push(continua); return new Promise(() => {}) },   // lista „atârnă”
      citesteSchelet: async (id) => schelet(id), carteInitiala: 3,
    })
    ctrl.incarca(); await asteapta()
    expect(typeof pasi[0]).toBe('function'); expect(pasi[0]()).toBe(true)
    ctrl.incarca(); await asteapta()
    expect(pasi[0]()).toBe(false); expect(pasi[1]()).toBe(true)                // încărcarea veche e depășită
    ctrl.demonteaza()
    expect(pasi[1]()).toBe(false)                                               // ecranul demontat: nicio cerere în plus
  })
  it('lista întoarsă null (citire oprită) după o încărcare mai nouă nu suprascrie nimic', async () => {
    const a = amanata(); let n = 0
    const ctrl = creeazaControlerSchelet({
      citesteCarti: async () => (n++ === 0 ? a.p : CARTI),
      citesteSchelet: async (id) => schelet(id), carteInitiala: 3,
    })
    const r1 = ctrl.incarca()
    expect(await ctrl.incarca()).toBe('gata')
    a.ok(null); expect(await r1).toBe('depasit')
    expect(ctrl.stare()).toMatchObject({ carteId: 3, stareInc: 'gata' }); expect(ctrl.stare().carti.map(c => c.id)).toEqual([3, 7])
  })
})

describe('L24 — sesiunea modalului', () => {
  it('răspunsul unei salvări al cărei modal s-a ÎNCHIS (✕ / fundal) nu închide modalul deschis între timp și nu-i atinge draftul; datele se recitesc', async () => {
    const m = mediu(); await m.ctrl.incarca()
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' }); m.ctrl.setDraft('unitate:3', { cod: 'T1' })
    const rpc = amanata()
    const rez = m.ctrl.ruleaza(() => rpc.p, '✓ Unitate adăugată.', { cheieDraft: 'unitate:3' })   // salvarea pornește, răspunsul întârzie
    m.ctrl.inchideModal()                                                                        // utilizatorul închide cu ✕
    m.ctrl.deschideModal({ tip: 'pccvi', cheie: 'pccvi:3:nou' }); m.ctrl.setDraft('pccvi:3:nou', { identificator: '2.4', descriere: 'draft nou' })
    const citiriInainte = m.citiri.length
    rpc.ok({}); expect(await rez).toEqual({ efect: 'succes_sesiune_schimbata' })
    const s = m.ctrl.stare()
    expect(s.modal).toEqual({ tip: 'pccvi', cheie: 'pccvi:3:nou' })                            // modalul NOU a rămas deschis
    expect(s.drafturi['pccvi:3:nou']).toEqual({ identificator: '2.4', descriere: 'draft nou' })   // cu draftul lui neatins
    expect(s.drafturi['unitate:3']).toBeUndefined()                                               // draftul salvării încheiate s-a șters
    expect(m.citiri.length).toBe(citiriInainte + 1)                                               // datele s-au recitit (scrierea a reușit)
    expect(m.toasturi.at(-2)).toEqual({ m: MESAJ_SALVARE_VECHE, t: 'warn' })                       // înaintea recitirii: doar „a reușit; se recitește”
    expect(MESAJ_SALVARE_VECHE).toMatch(/se recitește/); expect(MESAJ_SALVARE_VECHE).not.toMatch(/s-au recitit|s-a recitit/)
    expect(m.toasturi.at(-1)).toEqual({ m: MESAJ_RECITIT, t: 'warn' })                             // „recitit” ABIA după citirea reușită
    expect(s.reconciliere).toEqual({ stare: 'recitita' }); expect(s.stareInc).toBe('gata')
  })
  it('înlocuirea modalului (alt formular deschis direct peste cel care salvează) = aceeași protecție', async () => {
    const m = mediu(); await m.ctrl.incarca()
    m.ctrl.deschideModal({ tip: 'config', cheie: 'config:3' }); m.ctrl.setDraft('config:3', { motiv: 'a' })
    const rpc = amanata(); const rez = m.ctrl.ruleaza(() => rpc.p, 'ok', { cheieDraft: 'config:3' })
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' }); m.ctrl.setDraft('unitate:3', { cod: 'T9' })
    rpc.ok({}); await rez
    expect(m.ctrl.stare().modal).toEqual({ tip: 'unitate', cheie: 'unitate:3' }); expect(m.ctrl.stare().drafturi['unitate:3']).toEqual({ cod: 'T9' })
  })
  it('același modal, aceeași sesiune: succesul închide formularul, șterge draftul, reîncarcă și anunță', async () => {
    const m = mediu(); await m.ctrl.incarca()
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' }); m.ctrl.setDraft('unitate:3', { cod: 'T1' })
    expect(await m.ctrl.ruleaza(async () => ({}), '✓ Unitate adăugată.', { cheieDraft: 'unitate:3' })).toEqual({ efect: 'succes' })
    expect(m.ctrl.stare()).toMatchObject({ modal: null, stareInc: 'gata' }); expect(m.ctrl.stare().drafturi).toEqual({})
    expect(m.toasturi.at(-1)).toEqual({ m: '✓ Unitate adăugată.', t: 'success' })
  })
  it('refuzul unei salvări al cărei modal s-a închis nu afișează mesaj peste alt formular; dacă starea e incertă, recitește în fundal', async () => {
    const m = mediu(); await m.ctrl.incarca()
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' })
    const rpc = amanata(); const rez = m.ctrl.ruleaza(() => rpc.p, 'ok')
    m.ctrl.inchideModal(); m.ctrl.deschideModal({ tip: 'pccvi', cheie: 'pccvi:3:nou' }); m.ctrl.setDraft('pccvi:3:nou', { identificator: '1' })
    const n = m.toasturi.length, c = m.citiri.length
    rpc.nu(eroare('42501', 403)); expect(await rez).toEqual({ efect: 'sesiune_schimbata', clasificare: 'refuz' })
    expect(m.toasturi.length).toBe(n); expect(m.citiri.length).toBe(c)                           // refuz sigur: nimic de recitit, niciun mesaj
    const rpc2 = amanata(); const rez2 = m.ctrl.ruleaza(() => rpc2.p, 'ok')
    m.ctrl.inchideModal(); m.ctrl.deschideModal({ tip: 'config', cheie: 'config:3' })
    rpc2.nu(new Error('rețea')); expect(await rez2).toEqual({ efect: 'sesiune_schimbata', clasificare: 'necunoscut' })
    expect(m.citiri.length).toBe(c + 1); expect(m.ctrl.stare().modal).toEqual({ tip: 'config', cheie: 'config:3' })   // incert: recitit, modalul curent rămâne
  })
  it('schimbarea cărții în timpul unei salvări: răspunsul e ignorat (fără mesaj, fără reîncărcare suplimentară), drafturile cărții vechi dispar', async () => {
    const m = mediu(); await m.ctrl.incarca()
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' }); m.ctrl.setDraft('unitate:3', { cod: 'T1' })
    const rpc = amanata(); const rez = m.ctrl.ruleaza(() => rpc.p, 'ok', { cheieDraft: 'unitate:3' })
    await m.ctrl.alegeCarte(7)
    expect(m.ctrl.stare()).toMatchObject({ carteId: 7, modal: null, drafturi: {} })
    const n = m.toasturi.length, c = m.citiri.length
    rpc.ok({}); expect(await rez).toEqual({ efect: 'ignorat' })
    expect(m.toasturi.length).toBe(n); expect(m.citiri.length).toBe(c)
  })
  it('ACELAȘI formular redeschis (aceeași cheie) și retastat: răspunsul vechi nu-i șterge draftul nou (Jakarinos r3 P2-1)', async () => {
    const m = mediu(); await m.ctrl.incarca()
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' }); m.ctrl.setDraft('unitate:3', { cod: 'T1' })
    const rpc = amanata(); const rez = m.ctrl.ruleaza(() => rpc.p, 'ok', { cheieDraft: 'unitate:3' })
    m.ctrl.inchideModal()                                                                        // ✕ (aruncă draftul T1)
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' }); m.ctrl.setDraft('unitate:3', { cod: 'T2', denumire: 'a doua' })   // aceeași cheie
    rpc.ok({}); expect(await rez).toEqual({ efect: 'succes_sesiune_schimbata' })
    expect(m.ctrl.stare().modal).toEqual({ tip: 'unitate', cheie: 'unitate:3' })
    expect(m.ctrl.stare().drafturi['unitate:3']).toEqual({ cod: 'T2', denumire: 'a doua' })        // T2 rămâne, nu revine la valorile inițiale
    // varianta cu înlocuire directă (fără ✕): draftul sesiunii vechi se șterge, cel retastat în sesiunea nouă rămâne
    const rpc2 = amanata(); const rez2 = m.ctrl.ruleaza(() => rpc2.p, 'ok', { cheieDraft: 'unitate:3' })
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' })                                  // redeschis, încă netastat
    rpc2.ok({}); await rez2
    expect(m.ctrl.stare().drafturi['unitate:3']).toBeUndefined()                                   // draftul salvării încheiate (sesiunea veche) s-a șters
    expect(m.ctrl.stare().modal).toEqual({ tip: 'unitate', cheie: 'unitate:3' })
  })
  it('două scrieri suprapuse pe aceeași carte nu se invalidează una pe alta: succesul / rezultatul incert al primei își face recitirea și după a doua (Jakarinos r3 P2-2)', async () => {
    const m = mediu(); await m.ctrl.incarca()
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' })
    const a = amanata(); const rezA = m.ctrl.ruleaza(() => a.p, 'A ok', { cheieDraft: 'unitate:3' })   // A în așteptare
    m.ctrl.inchideModal(); m.ctrl.deschideModal({ tip: 'pccvi', cheie: 'pccvi:3:nou' })
    expect(await m.ctrl.ruleaza(async () => { throw eroare('42501', 403) }, 'B ok')).toEqual({ efect: 'refuz' })   // B: refuz determinist, fără recitire
    const c = m.citiri.length
    a.ok({}); expect(await rezA).toEqual({ efect: 'succes_sesiune_schimbata' })                   // A NU e „ignorat”
    expect(m.citiri.length).toBe(c + 1)                                                            // recitirea lui A a avut loc
    expect(m.ctrl.stare().modal).toEqual({ tip: 'pccvi', cheie: 'pccvi:3:nou' })
    // și rezultatul INCERT al primei, după a doua: tot recitire
    const a2 = amanata(); const rezA2 = m.ctrl.ruleaza(() => a2.p, 'A2 ok')
    expect(await m.ctrl.ruleaza(async () => ({}), 'B2 ok')).toEqual({ efect: 'succes' })         // B2 reușește (închide modalul, reîncarcă)
    const c2 = m.citiri.length
    a2.nu(new Error('rețea')); expect(await rezA2).toEqual({ efect: 'sesiune_schimbata', clasificare: 'necunoscut' })
    expect(m.citiri.length).toBe(c2 + 1)
  })
  it('succesul orfan + recitirea EȘUATĂ: niciun mesaj nu afirmă „recitit”; reconcilierea e „esuata” cu reîncercare (Jakarinos r3 P2-3)', async () => {
    const m = mediu(); await m.ctrl.incarca()
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' })
    const rpc = amanata(); const rez = m.ctrl.ruleaza(() => rpc.p, 'ok', { cheieDraft: 'unitate:3' })
    m.ctrl.inchideModal(); m.ctrl.deschideModal({ tip: 'pccvi', cheie: 'pccvi:3:nou' }); m.ctrl.setDraft('pccvi:3:nou', { descriere: 'keep' })
    m.setSchelet(async () => { throw new Error('offline') })
    rpc.ok({}); await rez
    const s = m.ctrl.stare()
    expect(s.reconciliere).toMatchObject({ stare: 'esuata' })
    expect(m.toasturi.at(-1)).toEqual({ m: MESAJ_SALVARE_VECHE, t: 'warn' })
    expect(m.toasturi.some(t => /s-au recitit|s-a recitit/.test(t.m))).toBe(false)
    expect(s.modal).toEqual({ tip: 'pccvi', cheie: 'pccvi:3:nou' }); expect(s.drafturi['pccvi:3:nou']).toEqual({ descriere: 'keep' })
    m.setSchelet(async (id) => schelet(id, 5))
    expect(await m.ctrl.reincearcaRecitirea()).toBe('gata')
    expect(m.toasturi.at(-1)).toEqual({ m: MESAJ_RECITIT, t: 'warn' }); expect(m.ctrl.stare().reconciliere).toEqual({ stare: 'recitita' })
  })
  it('CITIRI suprapuse: încărcarea completă a lui B, depășită de reconcilierea lui A care EȘUEAZĂ → ecranul rămâne vizibil („gata”, datele vechi), nu „Se încarcă…” la nesfârșit (Jakarinos r4 P2-1)', async () => {
    const m = mediu(); await m.ctrl.incarca()
    const dateVechi = m.ctrl.stare().date
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' })
    const a = amanata(); const rezA = m.ctrl.ruleaza(() => a.p, 'A ok', { cheieDraft: 'unitate:3' })   // A în așteptare
    m.ctrl.inchideModal(); m.ctrl.deschideModal({ tip: 'pccvi', cheie: 'pccvi:3:nou' })
    // B reușește → încărcare COMPLETĂ (stareInc = 'incarc'), a cărei citire a scheletului rămâne în așteptare
    const citireB = amanata(); let citiriUrmatoare = 0
    m.setSchelet(() => { citiriUrmatoare++; return citiriUrmatoare === 1 ? citireB.p : Promise.reject(new Error('offline')) })
    const rezB = m.ctrl.ruleaza(async () => ({}), 'B ok')
    await asteapta(); expect(m.ctrl.stare().stareInc).toBe('incarc')
    // A reușește → reconciliere (pastreazaModal) care depășește citirea lui B și EȘUEAZĂ
    a.ok({}); expect(await rezA).toEqual({ efect: 'succes_sesiune_schimbata' })
    // citirea lui B se termină abia acum: e depășită, nu mai atinge starea
    citireB.ok(schelet(3, 9)); expect(await rezB).toEqual({ efect: 'succes' })
    await asteapta()
    const s = m.ctrl.stare()
    expect(s.stareInc).toBe('gata'); expect(s.date).toBe(dateVechi)                                 // vizibil, cu datele vechi (nu 'incarc', nu datele depășite)
    expect(s.reconciliere).toMatchObject({ stare: 'esuata' })
    m.setSchelet(async (id) => schelet(id, 4))
    expect(await m.ctrl.reincearcaRecitirea()).toBe('gata'); expect(m.ctrl.stare().date.view.unitati_active).toBe(4)
  })
  it('EDITARE în același formular cât salvarea rulează: ce s-a trimis e salvat, ce s-a tastat după RĂMÂNE în formularul deschis, starea se recitește (Jakarinos r4 P2-2)', async () => {
    const m = mediu(); await m.ctrl.incarca()
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' }); m.ctrl.setDraft('unitate:3', { cod: 'T1' })
    const rpc = amanata(); const rez = m.ctrl.ruleaza(() => rpc.p, '✓ Unitate adăugată.', { cheieDraft: 'unitate:3' })
    m.ctrl.setDraft('unitate:3', f => ({ ...f, cod: 'T2' }))                                        // tastează în timpul salvării (câmpurile sunt editabile)
    const c = m.citiri.length
    rpc.ok({}); expect(await rez).toEqual({ efect: 'succes_draft_editat' })
    const s = m.ctrl.stare()
    expect(s.modal).toEqual({ tip: 'unitate', cheie: 'unitate:3' })                                  // formularul NU se închide
    expect(s.drafturi['unitate:3']).toEqual({ cod: 'T2' })                                           // T2 rămâne
    expect(m.toasturi.at(-1).m).toBe('✓ Unitate adăugată.' + MESAJ_EDITAT_IN_TIMPUL_SALVARII); expect(m.toasturi.at(-1).t).toBe('warn')
    expect(m.citiri.length).toBe(c + 1); expect(s.reconciliere).toEqual({ stare: 'recitita' })      // starea s-a recitit (fără al doilea toast)
    // fără editare în timpul salvării: comportamentul normal (închide, șterge draftul)
    expect(await m.ctrl.ruleaza(async () => ({}), '✓ Unitate adăugată.', { cheieDraft: 'unitate:3' })).toEqual({ efect: 'succes' })
    expect(m.ctrl.stare().modal).toBeNull(); expect(m.ctrl.stare().drafturi).toEqual({})
  })
  it('demontarea invalidează acțiunile în curs', async () => {
    const m = mediu(); await m.ctrl.incarca()
    const rpc = amanata(); const rez = m.ctrl.ruleaza(() => rpc.p, 'ok')
    m.ctrl.demonteaza(); rpc.ok({}); expect(await rez).toEqual({ efect: 'ignorat' }); expect(m.toasturi).toEqual([])
  })
})

describe('L05 — rezultatul incert și reconcilierea', () => {
  it('eroare de scriere incertă → recitire EȘUATĂ → draftul, modalul și datele vechi rămân, reconcilierea e „esuata”; reîncercarea reușită închide reconcilierea fără să atingă draftul', async () => {
    const m = mediu(); await m.ctrl.incarca()
    const dateVechi = m.ctrl.stare().date
    m.ctrl.deschideModal({ tip: 'config', cheie: 'config:3' })
    const draft = { profilVersiuneId: 5, setari: { plansa_pvla: 'plansa_unitatii', numerotare: { pvrc: 'serie_comuna_proiect_volum' }, volume: ['conducta'] }, motiv: 'configurare inițială' }
    m.ctrl.setDraft('config:3', draft)
    m.setSchelet(async () => { throw new Error('Failed to fetch') })                            // și recitirea pică (aceeași rețea)
    expect(await m.ctrl.ruleaza(async () => { throw eroare('FetchError', 0, 'TypeError: Failed to fetch') }, 'ok', { cheieDraft: 'config:3' })).toEqual({ efect: 'necunoscut' })
    let s = m.ctrl.stare()
    expect(m.toasturi.at(-1).t).toBe('warn'); expect(m.toasturi.at(-1).m).toMatch(/necunoscut/)
    expect(s.reconciliere).toMatchObject({ stare: 'esuata' }); expect(s.reconciliere.mesaj).toMatch(/nu a putut fi încărcat/)
    expect(s.date).toBe(dateVechi); expect(s.stareInc).toBe('gata')                                // datele vechi rămân pe ecran, nu null
    expect(s.modal).toEqual({ tip: 'config', cheie: 'config:3' }); expect(s.drafturi['config:3']).toEqual(draft)   // draftul intact, cu toate câmpurile
    expect(m.toasturi.some(t => t.m === MESAJ_RECITIT)).toBe(false)                                 // nu s-a declarat „recitit”
    // reîncercarea: tot eșuată → rămâne 'esuata'
    expect(await m.ctrl.reincearcaRecitirea()).toBe('reconciliere_esuata')
    expect(m.ctrl.stare().reconciliere.stare).toBe('esuata'); expect(m.ctrl.stare().drafturi['config:3']).toEqual(draft)
    // reîncercarea reușită
    m.setSchelet(async (id) => schelet(id, 2))
    expect(await m.ctrl.reincearcaRecitirea()).toBe('gata')
    s = m.ctrl.stare()
    expect(s.reconciliere).toEqual({ stare: 'recitita' }); expect(s.date.view.unitati_active).toBe(2)
    expect(s.modal).toEqual({ tip: 'config', cheie: 'config:3' }); expect(s.drafturi['config:3']).toEqual(draft)
    expect(m.toasturi.at(-1)).toEqual({ m: MESAJ_RECITIT, t: 'warn' })
  })
  it('23505 / 23514 (alt tab) = conflict: mesaj + recitire cu draftul deschis; 42501 / 22023 = refuz determinist: mesaj, fără recitire', async () => {
    const m = mediu(); await m.ctrl.incarca()
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' }); m.ctrl.setDraft('unitate:3', { cod: 'T1' })
    let c = m.citiri.length
    expect(await m.ctrl.ruleaza(async () => { throw eroare('23505', 409, 'ctc: codul T1 e deja activ') }, 'ok')).toEqual({ efect: 'conflict' })
    expect(m.citiri.length).toBe(c + 1); expect(m.ctrl.stare().modal).toEqual({ tip: 'unitate', cheie: 'unitate:3' }); expect(m.ctrl.stare().drafturi['unitate:3']).toEqual({ cod: 'T1' })
    expect(m.toasturi.at(-1).t).toBe('error'); expect(m.toasturi.at(-1).m).toMatch(/T1 e deja activ.*se recitește.*rămâne în formular/)
    expect(m.ctrl.stare().reconciliere).toEqual({ stare: 'recitita' })                              // fără al doilea toast peste mesajul conflictului
    c = m.citiri.length
    expect(await m.ctrl.ruleaza(async () => { throw eroare('42501', 403) }, 'ok')).toEqual({ efect: 'refuz' })
    expect(m.citiri.length).toBe(c); expect(m.toasturi.at(-1)).toMatchObject({ t: 'error' }); expect(m.toasturi.at(-1).m).toMatch(/dreptul de scriere/)
    expect(m.ctrl.stare().drafturi['unitate:3']).toEqual({ cod: 'T1' })
  })
  it('recitirea reușită după un conflict marchează „recitita” (fără al doilea toast); starea încărcării nu trece prin „incarc” (ecranul nu dispare); marcajul se șterge la următoarea deschidere / închidere de modal', async () => {
    const m = mediu(); await m.ctrl.incarca()
    m.ctrl.deschideModal({ tip: 'pccvi', cheie: 'pccvi:3:nou' })
    const inainte = m.fotografii.length
    await m.ctrl.ruleaza(async () => { throw eroare('23514', 400, 'ctc: volumul are unități active') }, 'ok')
    const stari = m.fotografii.slice(inainte).map(f => f.stareInc)
    expect(stari.length).toBeGreaterThan(0); expect(stari.every(s => s === 'gata')).toBe(true)
    expect(m.ctrl.stare().reconciliere).toEqual({ stare: 'recitita' })
    expect(m.toasturi.at(-1).t).toBe('error'); expect(m.toasturi.at(-1).m).toMatch(/volumul are unități active/)
    m.ctrl.inchideModal(); expect(m.ctrl.stare().reconciliere).toBeNull()
  })
})

describe('drafturi și modal', () => {
  it('draftul se citește cu valoarea inițială când lipsește; Anulează / ✕ aruncă draftul modalului; închiderea „cu păstrare” nu', async () => {
    const m = mediu(); await m.ctrl.incarca()
    expect(m.ctrl.draft('unitate:3', { cod: '' })).toEqual({ cod: '' })
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' }); m.ctrl.setDraft('unitate:3', { cod: 'T1' }); m.ctrl.setDraft('unitate:3', f => ({ ...f, denumire: 'x' }))
    expect(m.ctrl.draft('unitate:3', {})).toEqual({ cod: 'T1', denumire: 'x' })
    m.ctrl.inchideModal(); expect(m.ctrl.stare().drafturi).toEqual({}); expect(m.ctrl.stare().modal).toBeNull()
    m.ctrl.deschideModal({ tip: 'unitate', cheie: 'unitate:3' }); m.ctrl.setDraft('unitate:3', { cod: 'T2' }); m.ctrl.inchideModal({ pastreazaDraft: true })
    expect(m.ctrl.stare().drafturi['unitate:3']).toEqual({ cod: 'T2' })
  })
  it('fiecare schimbare de stare e emisă (componenta primește fotografia); sesiunea crește la deschidere / închidere / înlocuire', async () => {
    const m = mediu(); await m.ctrl.incarca()
    const s0 = m.ctrl.stare().sesiune
    m.ctrl.deschideModal({ tip: 'a', cheie: 'a' }); m.ctrl.deschideModal({ tip: 'b', cheie: 'b' }); m.ctrl.inchideModal()
    expect(m.ctrl.stare().sesiune).toBe(s0 + 3)
    expect(m.fotografii.at(-1)).toMatchObject({ modal: null, sesiune: s0 + 3 })
  })
})
