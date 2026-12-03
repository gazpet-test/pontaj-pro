// ctcScheletControler.js — controlerul ecranului „🧱 Schelet carte” (CTC S0a), FĂRĂ React, ca tranzițiile cerute de review (Jakarinos
// ecran r2–r4, L24 / L05) să fie probate automat și folosite EFECTIV de componentă (CtcScheletCarte.jsx îl creează o dată și îi redă starea).
// Ce ține: cartea aleasă, datele scheletului, starea încărcării, modalul deschis + SESIUNEA lui, DRAFTURILE formularelor (cu REVIZIA fiecăruia),
// starea reconcilierii, EPOCA de invalidare (schimbarea cărții / demontarea).
//   L24: fiecare acțiune (salvare / retragere / confirmare) capturează la pornire epoca, cartea, sesiunea modalului ȘI revizia draftului trimis.
//        La răspuns: altă epocă / altă carte → fără efect; modalul s-a închis / s-a înlocuit între timp → datele se recitesc în fundal, modalul
//        CURENT și draftul lui rămân neatinse; același modal → efectul normal. Draftul salvării încheiate se șterge DOAR dacă revizia lui e cea
//        trimisă: ce a tastat utilizatorul în timpul salvării (sau după redeschiderea aceluiași formular) RĂMÂNE, iar formularul rămâne deschis.
//        Acțiunile pe aceeași carte NU se invalidează una pe alta: fiecare succes sau rezultat incert al cărții curente își declanșează recitirea
//        (epoca se schimbă doar la carte / demontare).
//   L05: refuz determinist (4xx fără 408, altul decât 23505 / 23514) → mesaj, draftul rămâne. 23505 / 23514 (alt tab) sau rezultat NECUNOSCUT
//        (rețea / 5xx / fără status) → recitirea stării cu draftul deschis. Dacă recitirea EȘUEAZĂ, datele vechi, modalul și draftul rămân, starea
//        de afișare rămâne 'gata' (ecranul nu se ascunde), iar reconcilierea e 'esuata' cu buton de reîncercare; „recitit” se spune DOAR după o
//        citire reușită ('recitita' + toast când e cazul). Citirile suprapuse: cea mai nouă câștigă (gen), cea veche nu mai atinge starea.
// Draftul unui formular stă AICI (pe cheia modalului), nu în starea componentei: demontarea / remontarea modalului nu-l pierde.
import { generatii, clasificaEroare, clasificaRefuz } from './ctcSchelet.js'

export const MESAJ_FARA_DREPT_SCHELET = 'Contul vede cartea, dar nu are dreptul pe scheletul ei: cere modulul CTC (viewer / editor) în loc de steagul vechi de acces și accesul la proiectul cărții în Execuție.'
// înaintea recitirii: confirmă DOAR salvarea și anunță recitirea în curs (nu „s-au recitit”)
export const MESAJ_SALVARE_VECHE = 'O salvare pornită mai devreme a reușit; starea cărții se recitește acum (formularul deschis rămâne neatins).'
export const MESAJ_RECITIT = 'Starea cărții s-a recitit: verifică ce s-a schimbat înainte să repeți.'
export const MESAJ_EDITAT_IN_TIMPUL_SALVARII = ' Ce ai modificat în timpul salvării a rămas în formular (nesalvat); starea se recitește.'

// reconciliere: null | { stare: 'in_curs', anunta? } | { stare: 'esuata', mesaj } | { stare: 'recitita' } (citire reușită după o stare incertă;
// se șterge la următoarea deschidere / închidere de modal, la succes sau la schimbarea cărții). anunta = la citirea reușită se dă și toast
// (reîncercare explicită, salvare „orfană” încheiată); la conflictul din formularul deschis bannerul ajunge.
// citesteCarti(continua): Promise<rânduri ctc_carti> (continua() = false → încărcarea e depășită, rezultatul se aruncă) · citesteSchelet(carteId): Promise<datele scheletului (incarcaSchelet)> ·
// peToast(mesaj, tip) · peSchimbare(fotografie) — apelat la ORICE schimbare de stare (componenta face setState cu fotografia)
export function creeazaControlerSchelet({ citesteCarti, citesteSchelet, peToast = () => {}, peSchimbare = () => {}, carteInitiala = null }) {
  const st = { carti: [], carteId: carteInitiala, date: null, stareInc: 'incarc', mesaj: '', modal: null, sesiune: 0, epoca: 0, reconciliere: null, drafturi: {} }
  const draftRev = {}       // cheie → revizia draftului (crește la fiecare setDraft); o salvare capturează revizia trimisă
  let revGlobala = 0
  const gen = generatii()   // doar încărcările: o citire mai nouă o face pe cea veche „depasit”
  const fotografie = () => ({ ...st, drafturi: { ...st.drafturi } })
  const emite = () => peSchimbare(fotografie())
  const sesiuneNoua = () => { st.sesiune++; if (st.reconciliere?.stare === 'recitita') st.reconciliere = null }
  const stergeDraft = (cheie) => { delete st.drafturi[cheie]; delete draftRev[cheie] }
  const golesteDrafturi = () => { st.drafturi = {}; for (const k of Object.keys(draftRev)) delete draftRev[k] }

  async function incarca({ pastreazaModal = false } = {}) {
    const t = gen.nou()
    if (!pastreazaModal) { st.stareInc = 'incarc'; st.mesaj = ''; emite() }
    try {
      // continua(): citirea listei se oprește între pași când încărcarea a fost depășită / ecranul demontat (L24)
      const lista = [...(await citesteCarti(() => gen.eCurent(t)) || [])]
      if (!gen.eCurent(t)) return 'depasit'
      lista.sort((a, b) => String(a.denumire_obiectiv || '').localeCompare(String(b.denumire_obiectiv || ''), 'ro') || a.id - b.id)
      st.carti = lista
      const ales = lista.find(c => c.id === st.carteId)?.id ?? lista[0]?.id ?? null
      if (ales !== st.carteId) { emite(); return alegeCarte(ales) }
      if (!ales) { st.date = null; st.stareInc = 'fara_carte'; st.modal = null; sesiuneNoua(); st.reconciliere = null; emite(); return 'fara_carte' }
      const d = await citesteSchelet(ales)
      if (!gen.eCurent(t)) return 'depasit'
      // cartea se vede (politicile vechi, steagul can_access_ctc), dar view-ul scheletului dă rânduri doar cu dreptul de modul ctc:
      // fără rând = fără drept pe schelet (nu „fără configurație”)
      if (d.carte && !d.view) { st.date = null; st.stareInc = 'fara_drept'; st.mesaj = MESAJ_FARA_DREPT_SCHELET; st.modal = null; sesiuneNoua(); golesteDrafturi(); st.reconciliere = null; emite(); return 'fara_drept' }
      st.date = d; st.stareInc = 'gata'; st.mesaj = ''
      if (st.reconciliere) {
        // citirea reușită de după o stare incertă: ABIA acum se spune „recitit”
        if (st.reconciliere.stare === 'esuata' || st.reconciliere.anunta) peToast(MESAJ_RECITIT, 'warn')
        st.reconciliere = { stare: 'recitita' }
      }
      emite(); return 'gata'
    } catch (e) {
      if (!gen.eCurent(t)) return 'depasit'
      const c = clasificaEroare(e)
      if (pastreazaModal && st.date) {
        // recitirea de după un rezultat incert a picat: datele vechi, modalul și draftul RĂMÂN și se VĂD (o încărcare completă începută între timp
        // și depășită de aceasta ar fi lăsat 'incarc'); reconcilierea e eșuată, cu reîncercare
        st.stareInc = 'gata'; st.mesaj = ''
        st.reconciliere = { stare: 'esuata', mesaj: c.mesaj }; emite(); return 'reconciliere_esuata'
      }
      st.date = null; st.stareInc = c.tip; st.mesaj = c.mesaj; st.modal = null; sesiuneNoua(); st.reconciliere = null; emite(); return c.tip
    }
  }

  // schimbarea cărții închide orice modal, aruncă drafturile ei și invalidează acțiunile în curs (epocă nouă)
  function alegeCarte(id) {
    const nou = id == null ? null : Number(id)
    if (nou === st.carteId && st.stareInc !== 'incarc') { return incarca() }
    st.carteId = nou; st.modal = null; sesiuneNoua(); golesteDrafturi(); st.reconciliere = null; st.epoca++; emite()
    return incarca()
  }

  // modalul: descriptor { tip, cheie, ... }; deschiderea / înlocuirea / închiderea = sesiune nouă (acțiunile pornite înainte nu-l mai ating)
  const deschideModal = (m) => { st.modal = m; sesiuneNoua(); emite() }
  const inchideModal = ({ pastreazaDraft = false } = {}) => {
    if (st.modal?.cheie && !pastreazaDraft) stergeDraft(st.modal.cheie)   // Anulează / ✕ / fundal = draftul se aruncă
    st.modal = null; sesiuneNoua(); emite()
  }
  const draft = (cheie, initial) => (Object.prototype.hasOwnProperty.call(st.drafturi, cheie) ? st.drafturi[cheie] : initial)
  const setDraft = (cheie, valoare) => { st.drafturi[cheie] = typeof valoare === 'function' ? valoare(st.drafturi[cheie]) : valoare; draftRev[cheie] = ++revGlobala; emite() }

  // reconcilierea pornită de un rezultat incert / conflict / succes orfan / editare în timpul salvării: recitire cu modalul și draftul păstrate
  const reconciliaza = async (anunta = false) => { st.reconciliere = { stare: 'in_curs', ...(anunta ? { anunta: true } : {}) }; emite(); return incarca({ pastreazaModal: true }) }

  // O acțiune: fn() = apelul RPC (aruncă la eroare, cu .code / .status); succes = mesajul; cheieDraft = draftul trimis (se șterge la succes
  // DOAR dacă revizia lui e încă cea trimisă)
  async function ruleaza(fn, succes, { cheieDraft = null } = {}) {
    const epoca = st.epoca, carte = st.carteId, ses = st.sesiune, revTrimisa = cheieDraft ? draftRev[cheieDraft] : undefined
    let eroare = null
    try { await fn() } catch (e) { eroare = e }
    if (epoca !== st.epoca || carte !== st.carteId) return { efect: 'ignorat' }   // altă carte / demontat: nimic pe ecran
    if (eroare) {
      const c = clasificaRefuz(eroare)
      if (ses !== st.sesiune) {
        // formularul care a trimis nu mai e deschis: fără mesaj de refuz peste draftul altcuiva; dacă starea e incertă, se recitește în fundal
        if (c.reconciliaza) await reconciliaza(false)
        return { efect: 'sesiune_schimbata', clasificare: c.tip }
      }
      peToast(c.mesaj, c.tip === 'necunoscut' ? 'warn' : 'error')
      if (c.reconciliaza) await reconciliaza(false)
      return { efect: c.tip }
    }
    // draftul trimis se șterge doar dacă nu s-a mai tastat în el după trimitere (aceeași cheie, revizia neschimbată)
    const draftNeschimbat = !cheieDraft || draftRev[cheieDraft] === revTrimisa
    if (draftNeschimbat && cheieDraft) stergeDraft(cheieDraft)
    if (ses !== st.sesiune) {
      // scrierea a REUȘIT, dar formularul ei s-a închis / a fost înlocuit: datele se recitesc, modalul curent și draftul lui rămân
      peToast(MESAJ_SALVARE_VECHE, 'warn')
      await reconciliaza(true)
      return { efect: 'succes_sesiune_schimbata' }
    }
    if (!draftNeschimbat) {
      // utilizatorul a tastat în același formular cât salvarea rula: ce a trimis e salvat, ce a tastat după rămâne în formular (deschis), starea se recitește
      peToast(succes + MESAJ_EDITAT_IN_TIMPUL_SALVARII, 'warn')
      await reconciliaza(false)
      return { efect: 'succes_draft_editat' }
    }
    peToast(succes)
    st.modal = null; sesiuneNoua(); st.reconciliere = null; emite()
    await incarca()
    return { efect: 'succes' }
  }

  return {
    stare: fotografie, incarca, alegeCarte, deschideModal, inchideModal, draft, setDraft, ruleaza,
    reincearcaRecitirea: () => reconciliaza(true),
    demonteaza: () => { gen.invalideaza(); st.epoca++ },
  }
}
