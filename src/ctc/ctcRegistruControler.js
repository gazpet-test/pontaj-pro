// ctcRegistruControler.js — controlerul filei „🔢 Registru” (CTC S0b), FĂRĂ React, ca tranzițiile L05 / L24 să fie probate automat
// (ctcRegistruControler.test.js, cu promisiuni controlabile) și folosite EFECTIV de componentă (CtcRegistru.jsx îi redă fotografia).
// Jakarinos ecran r1 + r2: o intenție = O cheie, pentru totdeauna, iar URMA ei durabilă (registrul local) e sursa de adevăr:
//   * cheia se generează o singură dată pe formular (la prima trimitere), se scrie în registrul local ÎNAINTE de apel și se refolosește la orice
//     retrimitere; înaintea FIECĂREI încercări se scrie durabil momentul ei (expirarea curge de la ultima încercare, nu de la prima);
//   * după un rezultat necunoscut / un conflict de cheie formularul se ÎNGHEAȚĂ („lămurire”); după un refuz DOVEDIT formularul se deblochează și o
//     corectură primește cheie nouă; un rezultat definitiv scoate intenția din listă ÎNAINTEA recitirii (ștergerea eșuată = „terminală”, fără
//     retrimitere); retrimiterea citește intrarea DURABILĂ (există, e a contului și a cărții, nu e abandonată / terminală) — nu lista din memorie;
//   * o singură acțiune în zbor (gardă sincronă); succesul închide formularul care a trimis IMEDIAT și doar dacă e încă același (sesiunea lui);
//     demontarea = epocă nouă; înaintea fiecărui apel contul sesiunii trebuie să fie încă cel al controlerului (altfel nu trimite);
//   * intențiile sunt PE CONT și pe carte (registrul local verifică proprietarul la orice modificare); „Renunță” NU șterge urma: o marchează
//     abandonată (și invalidează citirile în zbor), iar reconcilierea o caută în continuare în jurnal; iese după 24 h de la ultima încercare / abandon;
//   * reconcilierea combină jurnalul cu starea locală CITITĂ DUPĂ răspuns (alt tab / „Renunță” între timp nu se pierd).
// L18: neactivat ≠ fără drept ≠ eroare; recitirea eșuată păstrează datele vechi cu avertisment.
import { decizieIntentie, reconciliazaIntentii, abandonExpirat, argumenteEmitere, argumenteAnulare, mesajRefuzRegistru } from './ctcRegistru.js'
import { clasificaEroare } from './ctcSchelet.js'

export const ABANDON_EXPIRA_MS = 24 * 3600 * 1000
export const MESAJ_NEACTIV = 'Registrul comun nu e încă activ în baza de date (se activează odată cu migrarea 20270123a). Nu se scrie nimic până atunci.'
export const MESAJ_FARA_DREPT = 'Contul nu are dreptul de citire pe registrul cărții (modulul CTC).'
export const MESAJ_NECUNOSCUT = 'Rezultatul e necunoscut (rețea / server): acțiunea rămâne „de lămurit” cu ACEEAȘI cheie; registrul se recitește. Nu o repeta cu altă cerere.'
export const MESAJ_CONFLICT = 'Cheia acestei acțiuni există deja pe server pentru altă cerere: nimic executat acum; acțiunea rămâne „de lămurit” până se vede în registru.'
export const MESAJ_STORAGE = ' Atenție: urma locală a acțiunii nu s-a putut șterge (storage); rămâne doar pentru reconciliere, fără retrimitere.'
export const MESAJ_ALT_CONT = 'Sesiunea s-a schimbat (alt cont): acțiunea nu s-a trimis. Reîncarcă pagina.'

// rpc(nume, argumente) → Promise<{ data, error, status }> · citeste(carteId, chei) → Promise<{ optiuni, poateScrie, documente, semnaturi, jurnal, ... }>
// registru = creeazaRegistruIntentii(storage) · cont = id-ul contului sesiunii la crearea controlerului · contCurent() → Promise<id-ul sesiunii de acum>
// cheieNoua() → UUID (aruncă dacă lipsește generatorul)
export function creeazaControlerRegistru({ carteId, cont, registru, rpc, citeste, cheieNoua, contCurent = null, peToast = () => {}, peSchimbare = () => {}, acum = () => Date.now() }) {
  const st = { stare: 'incarc', mesaj: '', avertisment: '', date: null, modal: null, deLamurit: [], ocupat: false }
  const proprietar = { cont, carte: carteId }
  let epoca = 0, sesiune = 0, genIncarcare = 0, inZbor = false
  const fotografie = () => ({ ...st, deLamurit: st.deLamurit.map(i => ({ ...i })), modal: st.modal ? { ...st.modal } : null })
  const emite = () => peSchimbare(fotografie())
  const iso = () => new Date(acum()).toISOString()
  const locale = () => { try { return registru && cont ? registru.pentruCarte(carteId, cont) : [] } catch (_) { return [] } }
  const scoate = (cheie) => { try { return registru.scoate(cheie) } catch (_) { return false } }
  const terminala = (cheie) => { try { return registru.marcheazaTerminala(cheie, proprietar) } catch (_) { return false } }

  async function incarca() {
    const t = ++genIncarcare, ep = epoca
    if (!st.date) { st.stare = 'incarc'; emite() }
    const cerute = locale().map(i => i.cheie)
    try {
      const d = await citeste(carteId, cerute)
      if (ep !== epoca || t !== genIncarcare) return 'depasit'
      // starea locală se recitește DUPĂ răspuns: jurnalul decide doar pentru cheile cerute; restul rămân „neconfirmate”
      const jurnal = (d.jurnal || []).filter(j => cerute.includes(j.cheie))
      const ramase = []
      for (const i of reconciliazaIntentii(locale(), jurnal)) {
        if (i.rezultat === 'inregistrata') {
          const ok = scoate(i.cheie)
          // o intrare deja „terminală” a fost anunțată când s-a aflat rezultatul: nu se repetă mesajul la fiecare recitire
          if (!i.terminala) peToast(`O acțiune trimisă mai devreme (${i.operatie === 'emite' ? 'emitere' : 'anulare'}) e înregistrată pe server (#${i.rezultat_id}).` + (ok ? '' : MESAJ_STORAGE), 'warn')
          if (st.modal?.intentie?.cheie === i.cheie) { st.modal = null; sesiune++ }
          if (!ok) { terminala(i.cheie); ramase.push({ ...i, terminala: true }) }
        } else if (abandonExpirat(i, acum(), ABANDON_EXPIRA_MS)) {
          if (!scoate(i.cheie)) ramase.push({ ...i, terminala: true })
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
    const renunta = (efect, mesaj, tip = 'error') => {
      if (ep !== epoca) return { efect: 'ignorat' }
      inZbor = false; st.ocupat = false
      if (sesiuneModal != null && st.modal?.sesiune === sesiuneModal) st.modal.faza = retrimitere ? 'lamurire' : 'editare'
      peToast(mesaj, tip); emite(); return { efect }
    }
    // contul sesiunii de ACUM trebuie să fie al controlerului (Jakarinos ecran r2 P1: altfel intenția lui A ar pleca cu sesiunea lui B)
    if (contCurent) {
      let c = null
      try { c = await contCurent() } catch (_) { c = null }
      if (c !== cont) return renunta('alt_cont', MESAJ_ALT_CONT)
    }
    // momentul încercării, durabil, ÎNAINTEA apelului (expirarea abandonului curge de aici)
    let marcat = false
    try { marcat = registru.marcheazaIncercare(intentie.cheie, proprietar, iso()) } catch (_) { marcat = false }
    if (!marcat) {
      // intrarea a dispărut / a fost abandonată între timp (alt tab) = nu se mai trimite; altfel storage-ul nu scrie
      if (!durabila(intentie.cheie)) return renunta('fara_intentie', 'Acțiunea a fost între timp lămurită sau abandonată (alt tab): nu se mai trimite.', 'warn')
      return renunta('storage', 'Registrul local al intențiilor nu se poate scrie: nu trimit (rezultatul n-ar mai putea fi lămurit).')
    }
    let res
    try {
      res = intentie.operatie === 'emite' ? await rpc('fn_ctc_registru_emite', argumenteEmitere(intentie)) : await rpc('fn_ctc_registru_anuleaza', argumenteAnulare(intentie))
    } catch (e) { res = { error: { message: e?.message || 'rețea' } } }
    const err = res?.error ? { ...res.error, status: res.status } : null
    const dec = decizieIntentie(err, { trimisaAnterior: retrimitere })
    let avert = ''
    if (dec.actiune === 'scoate') {
      // rezultat DEFINITIV: intenția iese din starea retransmisibilă ÎNAINTEA recitirii; ștergerea eșuată = terminală (doar reconciliere)
      if (!scoate(intentie.cheie)) { terminala(intentie.cheie); avert = MESAJ_STORAGE }
    }
    if (ep !== epoca) return { efect: 'ignorat' }          // demontat: nimic pe ecran (registrul local a fost deja actualizat)
    inZbor = false; st.ocupat = false
    if (dec.actiune === 'scoate') st.deLamurit = avert ? st.deLamurit.map(i => (i.cheie === intentie.cheie ? { ...i, terminala: true } : i)) : st.deLamurit.filter(i => i.cheie !== intentie.cheie)
    else if (!st.deLamurit.some(i => i.cheie === intentie.cheie)) st.deLamurit = [...st.deLamurit, { ...intentie, rezultat: 'neconfirmata' }]
    const acelasi = sesiuneModal != null && st.modal?.sesiune === sesiuneModal
    if (!err) {
      if (acelasi) { st.modal = null; sesiune++ }           // formularul trimis e consumat ÎNAINTEA recitirii (fără fereastră de retrimitere)
      peToast(mesajSucces(intentie, res.data) + avert, avert ? 'warn' : undefined)
      emite(); await incarca(); return { efect: 'succes' }
    }
    if (dec.tip === 'refuz') {
      if (acelasi) { st.modal.intentie = null; st.modal.faza = 'editare' }   // refuz dovedit: nimic revendicat; o corectură = cerere nouă (cheie nouă)
      peToast(mesajRefuzRegistru(err) + avert, 'error')
      emite(); await incarca(); return { efect: 'refuz' }
    }
    if (acelasi) st.modal.faza = 'lamurire'                // necunoscut / conflict: formularul înghețat, intenția rămâne
    peToast(dec.tip === 'conflict' ? MESAJ_CONFLICT : MESAJ_NECUNOSCUT, 'warn')
    emite(); await incarca(); return { efect: dec.tip }
  }

  // intrarea DURABILĂ a unei chei, dacă se mai poate trimite (a contului și a cărții, nu abandonată, nu terminală)
  const durabila = (cheie) => {
    let i = null
    try { i = registru.citeste(cheie) } catch (_) { i = null }
    return i && i.cont === cont && Number(i.carte) === Number(carteId) && !i.abandonata && !i.terminala ? i : null
  }

  // trimiterea din formular: gardă sincronă (o acțiune în zbor), cheia o singură dată pe formular, intenția scrisă ÎNAINTE de apel
  function trimite(payload) {
    if (inZbor) return Promise.resolve({ efect: 'ocupat' })
    const m = st.modal
    if (!m || m.faza === 'trimitere') return Promise.resolve({ efect: 'fara_formular' })
    let intentie = m.intentie
    if (intentie) {
      // formular înghețat: se retrimite DOAR intrarea durabilă (dacă între timp a fost lămurită / abandonată în alt tab, nimic)
      const d = durabila(intentie.cheie)
      if (!d) { st.modal = null; sesiune++; emite(); return Promise.resolve({ efect: 'fara_intentie' }) }
      intentie = d
    } else {
      if (!cont) { peToast('Sesiunea nu are un cont logat: nu trimit.', 'error'); return Promise.resolve({ efect: 'fara_cont' }) }
      let cheie
      try { cheie = cheieNoua() } catch (e) { peToast(e.message, 'error'); return Promise.resolve({ efect: 'fara_cheie' }) }
      intentie = { cheie, operatie: m.tip, carte: carteId, cont, la: iso(),
        payload: m.tip === 'emite' ? payload : { document: m.doc.id, motiv: payload.motiv } }
      try { registru.adauga(intentie) } catch (e) { peToast(e.message, 'error'); return Promise.resolve({ efect: 'storage' }) }
      m.intentie = intentie
    }
    return executa(intentie, { retrimitere: m.faza === 'lamurire', sesiuneModal: m.sesiune })
  }
  // retrimiterea IDENTICĂ a unei intenții din lista „de lămurit”: intrarea DURABILĂ (aceeași cheie, aceleași argumente)
  function retrimite(cheie) {
    if (inZbor) return Promise.resolve({ efect: 'ocupat' })
    const i = durabila(cheie)
    if (!i) return Promise.resolve({ efect: 'fara_intentie' })
    const sesiuneModal = st.modal?.intentie?.cheie === cheie ? st.modal.sesiune : null
    return executa(i, { retrimitere: true, sesiuneModal })
  }
  // „Renunță”: fără retrimitere, dar URMA rămâne (abandonată) și reconcilierea o caută în jurnal; citirile în zbor se invalidează
  function renunta(cheie) {
    if (inZbor) return false
    let ok = false
    try { ok = registru.marcheazaAbandonata(cheie, proprietar, iso()) } catch (_) { ok = false }
    if (!ok) { peToast('Intenția nu s-a putut marca (nu e a ta pe această carte sau storage).', 'error'); return false }
    genIncarcare++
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
