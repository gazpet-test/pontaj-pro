// ctcRegistruControler.js — controlerul filei „🔢 Registru” (CTC S0b), FĂRĂ React, ca tranzițiile L05 / L24 să fie probate automat
// (ctcRegistruControler.test.js, cu promisiuni controlabile) și folosite EFECTIV de componentă (CtcRegistru.jsx îi redă fotografia).
// Jakarinos ecran r1–r3: o intenție = O cheie, pentru totdeauna, iar URMA ei durabilă (registrul local) e sursa de adevăr:
//   * cheia se generează o singură dată pe formular (la prima trimitere), se scrie în registrul local ÎNAINTE de apel și se refolosește la orice
//     retrimitere; înaintea FIECĂREI încercări se scrie durabil momentul ei (expirarea curge de la ultima încercare, nu de la prima);
//   * ATOMICITATE ÎNTRE TABURI (r3 F2): orice citire-modificare a unei intrări (eligibilitate + marcajul încercării + apelul RPC + ștergerea /
//     marcajul după rezultat; „Renunță”; ștergerile din reconciliere) rulează sub un lacăt EXCLUSIV pe cheie (Web Locks, `blocheaza`), comun
//     tuturor taburilor aceleiași origini. Fără lacăt disponibil nu se trimite și nu se modifică nimic (fail-closed);
//   * după un rezultat necunoscut / un conflict de cheie formularul se ÎNGHEAȚĂ („lămurire”); după un refuz DOVEDIT formularul se deblochează și o
//     corectură primește cheie nouă; un rezultat definitiv BLOCHEAZĂ cheia în memorie pe viața controlerului (r3 F1), apoi o scoate din storage;
//     dacă nici ștergerea, nici marcajul „terminală” nu se pot scrie, blocarea din memorie rămâne, iar fiecare recitire reîncearcă persistarea
//     (ștergere, altfel „terminală”) — retrimiterea e refuzată oricum; mesajul spune explicit „nu retrimite”;
//   * o singură acțiune în zbor (gardă sincronă); epoca (demontarea) se verifică după FIECARE așteptare, înaintea marcajului și a apelului (r3 F3);
//     contul sesiunii de acum trebuie să fie cel al controlerului (altfel nu trimite);
//   * intențiile sunt PE CONT și pe carte (registrul local verifică proprietarul la orice modificare); „Renunță” NU șterge urma: o marchează
//     abandonată (și invalidează citirile în zbor); iese după 24 h de la ultima încercare / abandon, sau când apare în jurnalul serverului;
//   * reconcilierea combină jurnalul cu starea locală CITITĂ DUPĂ răspuns (alt tab / „Renunță” între timp nu se pierd).
// L18: neactivat ≠ fără drept ≠ eroare; recitirea eșuată păstrează datele vechi cu avertisment.
import { decizieIntentie, reconciliazaIntentii, abandonExpirat, argumenteEmitere, argumenteAnulare, mesajRefuzRegistru, PREFIX_INTENTIE } from './ctcRegistru.js'
import { clasificaEroare } from './ctcSchelet.js'

export const ABANDON_EXPIRA_MS = 24 * 3600 * 1000
export const MESAJ_NEACTIV = 'Registrul comun nu e încă activ în baza de date (se activează odată cu migrarea 20270123a). Nu se scrie nimic până atunci.'
export const MESAJ_FARA_DREPT = 'Contul nu are dreptul de citire pe registrul cărții (modulul CTC).'
export const MESAJ_NECUNOSCUT = 'Rezultatul e necunoscut (rețea / server): acțiunea rămâne „de lămurit” cu ACEEAȘI cheie; registrul se recitește. Nu o repeta cu altă cerere.'
export const MESAJ_CONFLICT = 'Cheia acestei acțiuni există deja pe server pentru altă cerere: nimic executat acum; acțiunea rămâne „de lămurit” până se vede în registru.'
export const MESAJ_STORAGE = ' Atenție: urma locală a acțiunii nu s-a putut șterge (storage); rămâne doar pentru reconciliere, fără retrimitere.'
export const MESAJ_STORAGE_GRAV = ' Atenție: urma locală a acțiunii nu s-a putut nici șterge, nici marca (storage). NU o retrimite; se reîncearcă la recitire.'
export const MESAJ_ALT_CONT = 'Sesiunea s-a schimbat (alt cont): acțiunea nu s-a trimis. Reîncarcă pagina.'
export const MESAJ_FARA_LACAT = 'Browserul nu poate coordona acțiunile între taburi (Web Locks): nu se trimite nimic. Folosește un browser actualizat.'
export const MESAJ_LAMURITA = 'Acțiunea a fost între timp lămurită sau abandonată (alt tab): nu se mai trimite.'

// rpc(nume, argumente) → Promise<{ data, error, status }> · citeste(carteId, chei) → Promise<{ optiuni, poateScrie, documente, semnaturi, jurnal, ... }>
// registru = creeazaRegistruIntentii(storage) · cont = contul sesiunii la crearea controlerului · contCurent() → Promise<contul sesiunii de acum>
// blocheaza(nume, fn) → Promise<rezultatul lui fn>, rulat EXCLUSIV pe nume între taburi (navigator.locks.request); lipsă / eroare = nu se scrie nimic
// cheieNoua() → UUID (aruncă dacă lipsește generatorul)
export function creeazaControlerRegistru({ carteId, cont, registru, rpc, citeste, cheieNoua, contCurent = null, blocheaza = null,
  peToast = () => {}, peSchimbare = () => {}, acum = () => Date.now() }) {
  const st = { stare: 'incarc', mesaj: '', avertisment: '', date: null, modal: null, deLamurit: [], ocupat: false }
  const proprietar = { cont, carte: carteId }
  const blocate = new Set()   // chei cu rezultat DEFINITIV aflat de acest controler: niciodată retrimise, chiar dacă storage-ul nu le poate marca
  let epoca = 0, sesiune = 0, genIncarcare = 0, inZbor = false
  const fotografie = () => ({ ...st, deLamurit: st.deLamurit.map(i => ({ ...i })), modal: st.modal ? { ...st.modal } : null })
  const emite = () => peSchimbare(fotografie())
  const iso = () => new Date(acum()).toISOString()
  const locale = () => { try { return registru && cont ? registru.pentruCarte(carteId, cont) : [] } catch (_) { return [] } }
  const scoate = (cheie) => { try { return registru.scoate(cheie) } catch (_) { return false } }
  const terminala = (cheie) => { try { return registru.marcheazaTerminala(cheie, proprietar) } catch (_) { return false } }
  const citesteDurabil = (cheie) => { try { return registru.citeste(cheie) } catch (_) { return null } }
  // lacătul pe cheie; fără blocheaza = eroare (fail-closed)
  const subLacat = (cheie, fn) => {
    if (typeof blocheaza !== 'function') return Promise.reject(new Error('fara_lacat'))
    return Promise.resolve().then(() => blocheaza(PREFIX_INTENTIE + cheie, fn))
  }
  // intrarea DURABILĂ a unei chei, dacă se mai poate trimite (a contului și a cărții, nu abandonată, nu terminală, nu blocată aici)
  const durabila = (cheie) => {
    if (blocate.has(cheie)) return null
    const i = citesteDurabil(cheie)
    return i && i.cont === cont && Number(i.carte) === Number(carteId) && !i.abandonata && !i.terminala ? i : null
  }
  // persistarea unui rezultat definitiv (sub lacăt): ștergere, altfel „terminală”; '' = ștearsă, MESAJ_STORAGE = terminală, MESAJ_STORAGE_GRAV = nimic scris
  const persistaDefinitiv = (cheie) => (scoate(cheie) ? '' : terminala(cheie) ? MESAJ_STORAGE : MESAJ_STORAGE_GRAV)

  async function incarca() {
    const t = ++genIncarcare, ep = epoca
    if (!st.date) { st.stare = 'incarc'; emite() }
    const cerute = locale().map(i => i.cheie)
    let d
    try {
      d = await citeste(carteId, cerute)
    } catch (e) {
      if (ep !== epoca || t !== genIncarcare) return 'depasit'
      const c = clasificaEroare(e)
      if (st.date && c.tip === 'eroare') { st.avertisment = 'Recitirea registrului a eșuat (' + (e?.message || 'eroare') + '): datele afișate pot fi vechi.'; emite(); return 'recitire_esuata' }
      st.date = null; st.deLamurit = []
      st.stare = c.tip
      st.mesaj = c.tip === 'neactivat' ? MESAJ_NEACTIV : c.tip === 'fara_drept' ? MESAJ_FARA_DREPT : 'Registrul nu a putut fi încărcat: ' + (e?.message || 'eroare necunoscută')
      emite(); return c.tip
    }
    if (ep !== epoca || t !== genIncarcare) return 'depasit'
    // starea locală se recitește DUPĂ răspuns: jurnalul decide doar pentru cheile cerute; ștergerile se fac sub lacăt, cu intrarea recitită
    const jurnal = (d.jurnal || []).filter(j => cerute.includes(j.cheie))
    const anunturi = []
    for (const i of reconciliazaIntentii(locale(), jurnal)) {
      const eraBlocata = blocate.has(i.cheie)
      // candidați la ștergere: blocate aici, găsite în jurnal, „terminale” rămase dintr-o sesiune anterioară (Jakarinos r4 P2), abandonate expirate
      if (!eraBlocata && !i.terminala && i.rezultat !== 'inregistrata' && !abandonExpirat(i, acum(), ABANDON_EXPIRA_MS)) continue
      if (i.rezultat === 'inregistrata') blocate.add(i.cheie)          // rezultat dovedit de server: blocată în memorie chiar fără lacăt / storage
      try {
        await subLacat(i.cheie, () => {
          const x = citesteDurabil(i.cheie)
          if (!x || x.cont !== cont || Number(x.carte) !== Number(carteId)) return
          if (blocate.has(i.cheie)) {
            const r = persistaDefinitiv(i.cheie)                         // reîncercare la fiecare recitire până se poate scrie
            if (i.rezultat === 'inregistrata' && !eraBlocata && !x.terminala)
              anunturi.push(`O acțiune trimisă mai devreme (${i.operatie === 'emite' ? 'emitere' : 'anulare'}) e înregistrată pe server (#${i.rezultat_id}).` + r)
          } else if (x.terminala || abandonExpirat(x, acum(), ABANDON_EXPIRA_MS)) scoate(i.cheie)   // terminală = rezultat deja aflat; doar ștergerea rămăsese
        })
      } catch (_) { /* fără lacăt: nu se modifică nimic; intrarea rămâne afișată */ }
    }
    if (ep !== epoca || t !== genIncarcare) return 'depasit'
    // lista afișată = starea locală de ACUM (după ștergerile de mai sus); cheile blocate apar „terminale”, fără retrimitere
    const dupaCheie = new Map(jurnal.map(j => [j.cheie, j]))
    st.deLamurit = locale().map(i => ({ ...i, rezultat: dupaCheie.get(i.cheie)?.rezultat_id != null ? 'inregistrata' : 'neconfirmata',
      ...(blocate.has(i.cheie) ? { terminala: true } : {}) }))
    if (st.modal?.intentie && blocate.has(st.modal.intentie.cheie)) { st.modal = null; sesiune++ }
    st.date = d; st.stare = 'gata'; st.mesaj = ''; st.avertisment = ''
    for (const a of anunturi) peToast(a, 'warn')
    emite(); return 'gata'
  }

  // ── formularele: o sesiune pe deschidere; intenția (cheia) se leagă de formular la prima trimitere ──
  const deschide = (m) => { st.modal = { ...m, sesiune: ++sesiune, faza: 'editare', intentie: null }; emite() }
  const deschideEmitere = () => deschide({ tip: 'emite' })
  const deschideAnulare = (doc) => deschide({ tip: 'anuleaza', doc })
  const inchideModal = () => { st.modal = null; sesiune++; emite() }

  // noua = intenția încă nescrisă (prima trimitere a formularului): se scrie în registrul local SUB lacăt, după verificarea contului (Jakarinos r4 P2);
  // orice oprire înainte de scriere lasă storage-ul neatins și formularul fără cheie
  async function executa(intentie, { retrimitere, sesiuneModal, noua = false }) {
    const ep = epoca
    inZbor = true; st.ocupat = true
    if (sesiuneModal != null && st.modal?.sesiune === sesiuneModal) st.modal.faza = 'trimitere'
    emite()
    let scrisa = !noua
    const opreste = (efect, mesaj, tip = 'error') => {
      inZbor = false
      if (ep !== epoca) return { efect: 'ignorat' }
      st.ocupat = false
      if (sesiuneModal != null && st.modal?.sesiune === sesiuneModal) {
        st.modal.faza = retrimitere ? 'lamurire' : 'editare'
        if (!scrisa) st.modal.intentie = null               // nimic scris: următoarea trimitere = intenție nouă (cheie nouă)
      }
      peToast(mesaj, tip); emite(); return { efect }
    }
    let r
    try {
      // TOT drumul (contul sesiunii, eligibilitatea, marcajul încercării, apelul, persistarea rezultatului) sub lacătul cheii
      r = await subLacat(intentie.cheie, async () => {
        if (ep !== epoca) return { stop: 'ignorat' }
        if (contCurent) {
          let c = null
          try { c = await contCurent() } catch (_) { c = null }
          if (ep !== epoca) return { stop: 'ignorat' }
          if (c !== cont) return { stop: 'alt_cont' }
        }
        if (noua) {
          try { registru.adauga(intentie) } catch (e) { return { stop: 'adauga', mesaj: e?.message || 'storage' } }
          scrisa = true
        }
        if (!durabila(intentie.cheie)) return { stop: 'fara_intentie' }
        let marcat = false
        try { marcat = registru.marcheazaIncercare(intentie.cheie, proprietar, iso()) } catch (_) { marcat = false }
        if (!marcat) return { stop: durabila(intentie.cheie) ? 'storage' : 'fara_intentie' }
        if (ep !== epoca) return { stop: 'ignorat' }
        let res
        try {
          res = intentie.operatie === 'emite' ? await rpc('fn_ctc_registru_emite', argumenteEmitere(intentie)) : await rpc('fn_ctc_registru_anuleaza', argumenteAnulare(intentie))
        } catch (e) { res = { error: { message: e?.message || 'rețea' } } }
        const err = res?.error ? { ...res.error, status: res.status } : null
        const dec = decizieIntentie(err, { trimisaAnterior: retrimitere })
        let avert = ''
        if (dec.actiune === 'scoate') { blocate.add(intentie.cheie); avert = persistaDefinitiv(intentie.cheie) }
        return { res, err, dec, avert }
      })
    } catch (_) { return opreste('fara_lacat', MESAJ_FARA_LACAT) }
    if (r.stop === 'ignorat' || ep !== epoca) { inZbor = false; return { efect: 'ignorat' } }   // demontat: nimic pe ecran (registrul local e deja la zi)
    if (r.stop === 'alt_cont') return opreste('alt_cont', MESAJ_ALT_CONT)
    if (r.stop === 'adauga') return opreste('storage', r.mesaj)
    if (r.stop === 'fara_intentie') {
      const o = opreste('fara_intentie', MESAJ_LAMURITA, 'warn')
      if (sesiuneModal != null && st.modal?.sesiune === sesiuneModal) { st.modal = null; sesiune++; emite() }
      return o
    }
    if (r.stop === 'storage') return opreste('storage', 'Registrul local al intențiilor nu se poate scrie: nu trimit (rezultatul n-ar mai putea fi lămurit).')
    const { res, err, dec, avert } = r
    inZbor = false; st.ocupat = false
    if (dec.actiune === 'scoate') st.deLamurit = avert ? st.deLamurit.map(i => (i.cheie === intentie.cheie ? { ...i, terminala: true } : i)) : st.deLamurit.filter(i => i.cheie !== intentie.cheie)
    else if (!st.deLamurit.some(i => i.cheie === intentie.cheie)) st.deLamurit = [...st.deLamurit, { ...intentie, rezultat: 'neconfirmata' }]
    const acelasi = sesiuneModal != null && st.modal?.sesiune === sesiuneModal
    const tipAvert = avert ? 'warn' : undefined
    if (!err) {
      if (acelasi) { st.modal = null; sesiune++ }           // formularul trimis e consumat ÎNAINTEA recitirii (fără fereastră de retrimitere)
      peToast(mesajSucces(intentie, res.data) + avert, tipAvert)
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

  // trimiterea din formular: gardă sincronă (o acțiune în zbor), cheia o singură dată pe formular, intenția scrisă ÎNAINTE de apel
  function trimite(payload) {
    if (inZbor) return Promise.resolve({ efect: 'ocupat' })
    const m = st.modal
    if (!m || m.faza === 'trimitere') return Promise.resolve({ efect: 'fara_formular' })
    let intentie = m.intentie
    if (intentie) {
      // formular înghețat: se retrimite DOAR intrarea durabilă (dacă între timp a fost lămurită / abandonată în alt tab, nimic); verificată din nou sub lacăt
      const d = durabila(intentie.cheie)
      if (!d) { st.modal = null; sesiune++; emite(); return Promise.resolve({ efect: 'fara_intentie' }) }
      intentie = d
    } else {
      if (!cont) { peToast('Sesiunea nu are un cont logat: nu trimit.', 'error'); return Promise.resolve({ efect: 'fara_cont' }) }
      let cheie
      try { cheie = cheieNoua() } catch (e) { peToast(e.message, 'error'); return Promise.resolve({ efect: 'fara_cheie' }) }
      intentie = { cheie, operatie: m.tip, carte: carteId, cont, la: iso(),
        payload: m.tip === 'emite' ? payload : { document: m.doc.id, motiv: payload.motiv } }
      m.intentie = intentie                                  // legată de formular acum; scrisă în storage sub lacăt (executa)
      return executa(intentie, { retrimitere: false, sesiuneModal: m.sesiune, noua: true })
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
  // „Renunță”: fără retrimitere, dar URMA rămâne (abandonată) și reconcilierea o caută în jurnal; sub lacătul cheii (o trimitere în alt tab o termină întâi);
  // citirile în zbor se invalidează
  async function renunta(cheie) {
    if (inZbor) return false
    const ep = epoca
    genIncarcare++
    let ok = false
    try { ok = await subLacat(cheie, () => { try { return registru.marcheazaAbandonata(cheie, proprietar, iso()) } catch (_) { return false } }) } catch (_) { ok = false }
    if (ep !== epoca) return false
    if (!ok) { peToast('Intenția nu s-a putut marca (nu e a ta pe această carte, storage sau browser fără Web Locks).', 'error'); return false }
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

// lacătul real între taburi (Web Locks API); fără el = eroare (controlerul nu trimite nimic)
export function lacatBrowser(nume, fn) {
  const l = globalThis.navigator?.locks
  if (!l || typeof l.request !== 'function') return Promise.reject(new Error('fara_lacat'))
  return l.request(nume, { mode: 'exclusive' }, fn)
}
