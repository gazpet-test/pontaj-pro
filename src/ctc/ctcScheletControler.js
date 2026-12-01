// ctcScheletControler.js — controlerul ecranului „🧱 Schelet carte” (CTC S0a), FĂRĂ React, ca tranzițiile cerute de review (Jakarinos
// ecran r2, L24 / L05) să fie probate automat și folosite EFECTIV de componentă (CtcScheletCarte.jsx îl creează o dată și îi redă starea).
// Ce ține: cartea aleasă, datele scheletului, starea încărcării, modalul deschis + SESIUNEA lui, DRAFTURILE formularelor, starea reconcilierii.
//   L24: fiecare acțiune (salvare / retragere / confirmare) capturează la pornire tokenul de generație, cartea ȘI sesiunea modalului.
//        Un răspuns întârziat: altă carte → fără efect; același modal → efectul normal; modalul s-a închis / s-a înlocuit între timp →
//        datele se recitesc în fundal, dar modalul CURENT și draftul lui rămân neatinse (nu se închide formularul altcuiva).
//   L05: refuz determinist (4xx fără 408, altul decât 23505 / 23514) → mesaj, draftul rămâne. 23505 / 23514 (alt tab) sau rezultat NECUNOSCUT
//        (rețea / 5xx / fără status) → recitirea stării cu draftul deschis. Dacă recitirea EȘUEAZĂ, datele vechi și draftul rămân, iar
//        reconcilierea e declarată 'esuata' cu buton de reîncercare; „recitit” se spune DOAR după o citire reușită ('recitita').
// Draftul unui formular stă AICI (pe cheia modalului), nu în starea componentei: demontarea / remontarea modalului nu-l pierde.
import { generatii, clasificaEroare, clasificaRefuz } from './ctcSchelet.js'

export const MESAJ_FARA_DREPT_SCHELET = 'Contul vede cartea, dar nu are dreptul pe scheletul ei: cere modulul CTC (viewer / editor) în loc de steagul vechi de acces.'
export const MESAJ_SALVARE_VECHE = 'O salvare pornită mai devreme s-a încheiat; datele cărții s-au recitit (formularul deschis acum a rămas neatins).'
export const MESAJ_RECITIT = 'Starea cărții s-a recitit: verifică ce s-a schimbat înainte să repeți.'

// reconciliere: null | { stare: 'in_curs' } | { stare: 'esuata', mesaj } | { stare: 'recitita' } (citire reușită după o stare incertă; se șterge
// la următoarea deschidere / închidere de modal, la succes sau la schimbarea cărții)
// citesteCarti(): Promise<rânduri ctc_carti> · citesteSchelet(carteId): Promise<datele scheletului (incarcaSchelet)> ·
// peToast(mesaj, tip) · peSchimbare(fotografie) — apelat la ORICE schimbare de stare (componenta face setState cu fotografia)
export function creeazaControlerSchelet({ citesteCarti, citesteSchelet, peToast = () => {}, peSchimbare = () => {}, carteInitiala = null }) {
  const st = { carti: [], carteId: carteInitiala, date: null, stareInc: 'incarc', mesaj: '', modal: null, sesiune: 0, reconciliere: null, drafturi: {} }
  const gen = generatii(), genAct = generatii()
  const fotografie = () => ({ ...st, drafturi: { ...st.drafturi } })
  const emite = () => peSchimbare(fotografie())
  const sesiuneNoua = () => { st.sesiune++; if (st.reconciliere?.stare === 'recitita') st.reconciliere = null }

  async function incarca({ pastreazaModal = false } = {}) {
    const t = gen.nou()
    if (!pastreazaModal) { st.stareInc = 'incarc'; st.mesaj = ''; emite() }
    try {
      const lista = [...(await citesteCarti() || [])]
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
      if (d.carte && !d.view) { st.date = null; st.stareInc = 'fara_drept'; st.mesaj = MESAJ_FARA_DREPT_SCHELET; st.modal = null; sesiuneNoua(); st.drafturi = {}; st.reconciliere = null; emite(); return 'fara_drept' }
      st.date = d; st.stareInc = 'gata'; st.mesaj = ''
      if (st.reconciliere) {
        // citirea reușită de după o stare incertă: ABIA acum se spune „recitit”; toastul doar când utilizatorul a reîncercat după un eșec
        if (st.reconciliere.stare === 'esuata' || st.reconciliere.reincercata) peToast(MESAJ_RECITIT, 'warn')
        st.reconciliere = { stare: 'recitita' }
      }
      emite(); return 'gata'
    } catch (e) {
      if (!gen.eCurent(t)) return 'depasit'
      const c = clasificaEroare(e)
      if (pastreazaModal && st.date) {
        // recitirea de după un rezultat incert a picat: datele vechi, modalul și draftul RĂMÂN; reconcilierea e eșuată, cu reîncercare
        st.reconciliere = { stare: 'esuata', mesaj: c.mesaj }; emite(); return 'reconciliere_esuata'
      }
      st.date = null; st.stareInc = c.tip; st.mesaj = c.mesaj; st.modal = null; sesiuneNoua(); st.reconciliere = null; emite(); return c.tip
    }
  }

  // schimbarea cărții închide orice modal, aruncă drafturile ei și invalidează acțiunile în curs
  function alegeCarte(id) {
    const nou = id == null ? null : Number(id)
    if (nou === st.carteId && st.stareInc !== 'incarc') { return incarca() }
    st.carteId = nou; st.modal = null; sesiuneNoua(); st.drafturi = {}; st.reconciliere = null; genAct.invalideaza(); emite()
    return incarca()
  }

  // modalul: descriptor { tip, cheie, ... }; deschiderea / înlocuirea / închiderea = sesiune nouă (acțiunile pornite înainte nu-l mai ating)
  const deschideModal = (m) => { st.modal = m; sesiuneNoua(); emite() }
  const inchideModal = ({ pastreazaDraft = false } = {}) => {
    if (st.modal?.cheie && !pastreazaDraft) delete st.drafturi[st.modal.cheie]   // Anulează / ✕ / fundal = draftul se aruncă
    st.modal = null; sesiuneNoua(); emite()
  }
  const draft = (cheie, initial) => (Object.prototype.hasOwnProperty.call(st.drafturi, cheie) ? st.drafturi[cheie] : initial)
  const setDraft = (cheie, valoare) => { st.drafturi[cheie] = typeof valoare === 'function' ? valoare(st.drafturi[cheie]) : valoare; emite() }

  // O acțiune: fn() = apelul RPC (aruncă la eroare, cu .code / .status); succes = mesajul; cheieDraft = draftul care se șterge la succes
  async function ruleaza(fn, succes, { cheieDraft = null } = {}) {
    const t = genAct.nou(), carte = st.carteId, ses = st.sesiune
    let eroare = null
    try { await fn() } catch (e) { eroare = e }
    if (!genAct.eCurent(t) || carte !== st.carteId) return { efect: 'ignorat' }   // altă carte / demontat: nimic pe ecran
    if (eroare) {
      const c = clasificaRefuz(eroare)
      if (ses !== st.sesiune) {
        // formularul care a trimis nu mai e deschis: fără mesaj de refuz peste draftul altcuiva; dacă starea e incertă, se recitește în fundal
        if (c.reconciliaza) { st.reconciliere = { stare: 'in_curs' }; emite(); await incarca({ pastreazaModal: true }) }
        return { efect: 'sesiune_schimbata', clasificare: c.tip }
      }
      peToast(c.mesaj, c.tip === 'necunoscut' ? 'warn' : 'error')
      if (c.reconciliaza) { st.reconciliere = { stare: 'in_curs' }; emite(); await incarca({ pastreazaModal: true }) }
      return { efect: c.tip }
    }
    if (ses !== st.sesiune) {
      // scrierea a REUȘIT, dar formularul ei s-a închis / a fost înlocuit: datele se recitesc, modalul curent și draftul lui rămân
      if (cheieDraft) delete st.drafturi[cheieDraft]
      peToast(MESAJ_SALVARE_VECHE, 'warn')
      st.reconciliere = { stare: 'in_curs' }; emite()
      await incarca({ pastreazaModal: true })
      return { efect: 'succes_sesiune_schimbata' }
    }
    if (cheieDraft) delete st.drafturi[cheieDraft]
    peToast(succes)
    st.modal = null; sesiuneNoua(); st.reconciliere = null; emite()
    await incarca()
    return { efect: 'succes' }
  }

  return {
    stare: fotografie, incarca, alegeCarte, deschideModal, inchideModal, draft, setDraft, ruleaza,
    reincearcaRecitirea: () => { st.reconciliere = { stare: 'in_curs', reincercata: true }; emite(); return incarca({ pastreazaModal: true }) },
    demonteaza: () => { gen.invalideaza(); genAct.invalideaza() },
  }
}
