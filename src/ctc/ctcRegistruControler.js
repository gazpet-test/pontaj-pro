// ctcRegistruControler.js — controlerul filei „🔢 Registru” (CTC S0b), FĂRĂ React, ca tranzițiile L05 / L24 să fie probate automat
// (ctcRegistruControler.test.js, cu promisiuni controlabile) și folosite EFECTIV de componentă (CtcRegistru.jsx îi redă fotografia).
// Jakarinos ecran r1 (NO-GO, 5×P1): o intenție = O cheie, pentru totdeauna:
//   * cheia se generează o singură dată pe formular (la prima trimitere), se scrie în registrul local ÎNAINTE de apel și se refolosește la orice
//     retrimitere; după un rezultat necunoscut / un conflict de cheie formularul se ÎNGHEAȚĂ („lămurire”: doar „Retrimite identic” sau închidere,
//     intenția rămâne în lista „de lămurit”); după un refuz DOVEDIT (cheia nerevendicată) formularul se deblochează și o corectură primește cheie nouă;
//   * o singură acțiune în zbor (gardă în handler, sincronă); succesul închide formularul care a trimis IMEDIAT (înaintea recitirii) și doar dacă e
//     încă același (sesiunea modalului); o acțiune veche nu atinge un formular deschis după ea; demontarea = epocă nouă (nimic nu mai atinge starea);
//   * intențiile sunt pe CONT (alt cont în același browser nu le vede și nu le poate șterge); „Renunță” NU șterge urma: o marchează abandonată
//     (fără retrimitere), iar reconcilierea o caută în continuare în jurnal; o intenție abandonată, negăsită în jurnal după 24 h (nicio tranzacție nu
//     ține atât, plafoanele serverului), iese;
//   * o eroare de storage DUPĂ apel nu blochează procesarea rezultatului: ștergerea neconfirmată lasă intrarea (reconcilierea o reia).
// L18: neactivat ≠ fără drept ≠ eroare; recitirea eșuată păstrează datele vechi cu avertisment.
import { decizieIntentie, reconciliazaIntentii, argumenteEmitere, argumenteAnulare, mesajRefuzRegistru } from './ctcRegistru.js'
import { clasificaEroare } from './ctcSchelet.js'

export const ABANDON_EXPIRA_MS = 24 * 3600 * 1000
export const MESAJ_NEACTIV = 'Registrul comun nu e încă activ în baza de date (se activează odată cu migrarea 20270123a). Nu se scrie nimic până atunci.'
export const MESAJ_FARA_DREPT = 'Contul nu are dreptul de citire pe registrul cărții (modulul CTC).'
export const MESAJ_NECUNOSCUT = 'Rezultatul e necunoscut (rețea / server): acțiunea rămâne „de lămurit” cu ACEEAȘI cheie; registrul se recitește. Nu o repeta cu altă cerere.'
export const MESAJ_CONFLICT = 'Cheia acestei acțiuni există deja pe server pentru altă cerere: nimic executat acum; acțiunea rămâne „de lămurit” până se vede în registru.'

// rpc(nume, argumente) → Promise<{ data, error, status }> · citeste(carteId, chei) → Promise<{ optiuni, poateScrie, documente, semnaturi, jurnal, ... }>
// registru = creeazaRegistruIntentii(storage) · cont = auth.uid() al sesiunii · cheieNoua() → UUID (aruncă dacă lipsește generatorul)
export function creeazaControlerRegistru({ carteId, cont, registru, rpc, citeste, cheieNoua, peToast = () => {}, peSchimbare = () => {}, acum = () => Date.now() }) {
  const st = { stare: 'incarc', mesaj: '', avertisment: '', date: null, modal: null, deLamurit: [], ocupat: false }
  let epoca = 0, sesiune = 0, genIncarcare = 0, inZbor = false
  const fotografie = () => ({ ...st, deLamurit: st.deLamurit.map(i => ({ ...i })), modal: st.modal ? { ...st.modal } : null })
  const emite = () => peSchimbare(fotografie())
  const scoate = (cheie) => { try { return registru.scoate(cheie) } catch (_) { return false } }

  async function incarca() {
    const t = ++genIncarcare, ep = epoca
    if (!st.date) { st.stare = 'incarc'; emite() }
    let locale = []
    try { locale = registru && cont ? registru.pentruCarte(carteId, cont) : [] } catch (_) { locale = [] }
    try {
      const d = await citeste(carteId, locale.map(i => i.cheie))
      if (ep !== epoca || t !== genIncarcare) return 'depasit'
      const ramase = []
      for (const i of reconciliazaIntentii(locale, d.jurnal)) {
        if (i.rezultat === 'inregistrata') {
          const ok = scoate(i.cheie)
          peToast(`O acțiune trimisă mai devreme (${i.operatie === 'emite' ? 'emitere' : 'anulare'}) e înregistrată pe server (#${i.rezultat_id}).`, 'warn')
          if (st.modal?.intentie?.cheie === i.cheie) { st.modal = null; sesiune++ }
          if (!ok) ramase.push({ ...i, stergereEsuata: true })
        } else if (i.abandonata && acum() - Date.parse(i.la) > ABANDON_EXPIRA_MS) {
          if (!scoate(i.cheie)) ramase.push({ ...i, stergereEsuata: true })
        } else ramase.push(i)
      }
      st.deLamurit = ramase; st.date = d; st.stare = 'gata'; st.mesaj = ''; st.avertisment = ''
      emite(); return 'gata'
    } catch (e) {
      if (ep !== epoca || t !== genIncarcare) return 'depasit'
      const c = clasificaEroare(e)
      if (st.date && c.tip === 'eroare') { st.avertisment = 'Recitirea registrului a eșuat (' + (e?.message || 'eroare') + '): datele afișate pot fi vechi.'; emite(); return 'recitire_esuata' }
      st.date = null; st.deLamurit = []
      st.stare = c.tip
      st.mesaj = c.tip === 'neactivat' ? MESAJ_NEACTIV : c.tip === 'fara_drept' ? MESAJ_FARA_DREPT : 'Registrul nu a putut fi încărcat: ' + (e?.message || 'eroare necunoscută')
      emite(); return c.tip
    }
  }

  // ── formularele: o sesiune pe deschidere; intenția (cheia) se leagă de formular la prima trimitere ──
  const deschide = (m) => { st.modal = { ...m, sesiune: ++sesiune, faza: 'editare', intentie: null }; emite() }
  const deschideEmitere = () => deschide({ tip: 'emite' })
  const deschideAnulare = (doc) => deschide({ tip: 'anuleaza', doc })
  const inchideModal = () => { st.modal = null; sesiune++; emite() }

  async function executa(intentie, { retrimitere, sesiuneModal }) {
    const ep = epoca
    inZbor = true; st.ocupat = true
    if (sesiuneModal != null && st.modal?.sesiune === sesiuneModal) st.modal.faza = 'trimitere'
    emite()
    let res
    try {
      res = intentie.operatie === 'emite' ? await rpc('fn_ctc_registru_emite', argumenteEmitere(intentie)) : await rpc('fn_ctc_registru_anuleaza', argumenteAnulare(intentie))
    } catch (e) { res = { error: { message: e?.message || 'rețea' } } }
    const err = res?.error ? { ...res.error, status: res.status } : null
    const dec = decizieIntentie(err, { trimisaAnterior: retrimitere })
    const stearsa = dec.actiune === 'scoate' ? scoate(intentie.cheie) : false
    if (ep !== epoca) return { efect: 'ignorat' }          // demontat: nimic pe ecran (registrul local a fost deja actualizat)
    inZbor = false; st.ocupat = false
    const acelasi = sesiuneModal != null && st.modal?.sesiune === sesiuneModal
    if (dec.actiune === 'scoate' && !stearsa) peToast('Urma locală a acțiunii nu s-a putut șterge (storage); reconcilierea o reia la recitire.', 'warn')
    if (!err) {
      if (acelasi) { st.modal = null; sesiune++ }           // formularul trimis e consumat ÎNAINTEA recitirii (fără fereastră de retrimitere)
      peToast(mesajSucces(intentie, res.data))
      emite(); await incarca(); return { efect: 'succes' }
    }
    if (dec.tip === 'refuz') {
      if (acelasi) { st.modal.intentie = null; st.modal.faza = 'editare' }   // refuz dovedit: nimic revendicat; o corectură = cerere nouă (cheie nouă)
      peToast(mesajRefuzRegistru(err), 'error')
      emite(); await incarca(); return { efect: 'refuz' }
    }
    if (acelasi) st.modal.faza = 'lamurire'                // necunoscut / conflict: formularul înghețat, intenția rămâne
    peToast(dec.tip === 'conflict' ? MESAJ_CONFLICT : MESAJ_NECUNOSCUT, 'warn')
    emite(); await incarca(); return { efect: dec.tip }
  }

  // trimiterea din formular: gardă sincronă (o acțiune în zbor), cheia o singură dată pe formular, intenția scrisă ÎNAINTE de apel
  function trimite(payload) {
    if (inZbor) return Promise.resolve({ efect: 'ocupat' })
    const m = st.modal
    if (!m || m.faza === 'trimitere') return Promise.resolve({ efect: 'fara_formular' })
    let intentie = m.intentie
    if (!intentie) {
      if (!cont) { peToast('Sesiunea nu are un cont logat: nu trimit.', 'error'); return Promise.resolve({ efect: 'fara_cont' }) }
      let cheie
      try { cheie = cheieNoua() } catch (e) { peToast(e.message, 'error'); return Promise.resolve({ efect: 'fara_cheie' }) }
      intentie = { cheie, operatie: m.tip, carte: carteId, cont, la: new Date(acum()).toISOString(),
        payload: m.tip === 'emite' ? payload : { document: m.doc.id, motiv: payload.motiv } }
      try { registru.adauga(intentie) } catch (e) { peToast(e.message, 'error'); return Promise.resolve({ efect: 'storage' }) }
      m.intentie = intentie
    }
    return executa(intentie, { retrimitere: m.faza === 'lamurire', sesiuneModal: m.sesiune })
  }
  // retrimiterea IDENTICĂ a unei intenții din lista „de lămurit” (aceeași cheie, aceleași argumente)
  function retrimite(cheie) {
    if (inZbor) return Promise.resolve({ efect: 'ocupat' })
    const i = st.deLamurit.find(x => x.cheie === cheie)
    if (!i || i.abandonata) return Promise.resolve({ efect: 'fara_intentie' })
    const sesiuneModal = st.modal?.intentie?.cheie === cheie ? st.modal.sesiune : null
    return executa(i, { retrimitere: true, sesiuneModal })
  }
  // „Renunță”: fără retrimitere, dar URMA rămâne (abandonată) și reconcilierea o caută în jurnal
  function renunta(cheie) {
    let ok = false
    try { ok = registru.marcheazaAbandonata(cheie) } catch (_) { ok = false }
    if (!ok) { peToast('Intenția nu s-a putut marca (storage).', 'error'); return false }
    st.deLamurit = st.deLamurit.map(i => (i.cheie === cheie ? { ...i, abandonata: true } : i))
    if (st.modal?.intentie?.cheie === cheie) { st.modal = null; sesiune++ }
    peToast('Nu se mai retrimite. Urma rămâne și se verifică în registru; dispare când apare pe server sau după 24 h fără să apară.', 'warn')
    emite(); return true
  }

  return {
    stare: fotografie, incarca, deschideEmitere, deschideAnulare, inchideModal, trimite, retrimite, renunta,
    demonteaza: () => { epoca++; genIncarcare++ },
  }
}

export function mesajSucces(intentie, d) {
  if (intentie.operatie === 'anuleaza') return '✓ Document anulat (numărul rămâne ocupat, în istoric).'
  return d?.numar != null ? `✓ Document emis: nr. ${d.numar}.` : `✓ Document emis (${d?.stare === 'ciorna' ? 'ciornă' : d?.politica === 'fara_numar' ? 'fără număr' : 'tipărit'}).`
}
