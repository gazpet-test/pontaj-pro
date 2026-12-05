// ctcPvlaControler.js — controlerul acțiunilor din fila „📑 Catalog PVLA” (CTC S4a), FĂRĂ React, ca tranzițiile L05 / L24 să fie probate automat
// (ctcPvlaControler.test.js, cu promisiuni controlabile) și folosite EFECTIV de componentă (CtcCatalogPvla.jsx îi redă fotografia).
// COPIA controlerului S6 (ctcSubtraversariControler.js: importurile, mesajele și prefixul diferă; tranzițiile sunt aceleași — refuzul 40001 ÎNCHIDE
// formularul), pe operațiile S4a (OPERATII din ctcPvla.js):
//   * o intenție = O cheie, pentru totdeauna: generată o dată pe formular, scrisă în registrul local (spațiul PREFIX_PVLA) ÎNAINTE de apel, refolosită la
//     orice retrimitere; înaintea FIECĂREI încercări se scrie momentul ei; tot drumul (contul, eligibilitatea, marcajul, apelul, rezultatul) sub un lacăt
//     EXCLUSIV pe cheie între taburi (Web Locks); fără lacăt nu se trimite nimic (fail-closed);
//   * după un rezultat necunoscut / un conflict de cheie formularul se ÎNGHEAȚĂ („lămurire”: doar retrimitere identică); după un refuz DOVEDIT (inclusiv
//     40001 = datele s-au schimbat, tranzacția anulată) se deblochează și o corectură primește cheie nouă; un rezultat definitiv blochează cheia în memorie;
//   * o singură acțiune în zbor; epoca (demontarea / schimbarea domeniului) verificată după fiecare așteptare; contul sesiunii = al controlerului;
//   * intențiile sunt PE CONT și pe DOMENIU (= cartea: textele, regulile, legăturile și coloanele PCCVI ale ei);
//   * „Renunță” marchează abandonată (urma rămâne 24 h de la ultima încercare sau până apare în jurnalul serverului, ctc_pvla_intentii).
// L18: neactivat ≠ fără drept ≠ eroare; recitirea eșuată păstrează datele vechi cu avertisment.
import { reconciliazaIntentii, abandonExpirat } from './ctcRegistru.js'
import { clasificaEroare } from './ctcSchelet.js'
import { OPERATII, PREFIX_PVLA, argumenteOperatie, deciziePvla, mesajRefuzPvla } from './ctcPvla.js'

export const ABANDON_EXPIRA_MS = 24 * 3600 * 1000
export const MESAJ_NEACTIV = 'Catalogul PVLA nu e încă activ în baza de date (se activează odată cu migrarea 20270131a). Nu se scrie nimic până atunci.'
export const MESAJ_FARA_DREPT = 'Contul nu are dreptul de citire în modulul CTC (sau pe proiectul cărții, în Execuție).'
export const MESAJ_NECUNOSCUT = 'Rezultatul e necunoscut (rețea / server): acțiunea rămâne „de lămurit” cu ACEEAȘI cheie; datele se recitesc. Nu o repeta cu altă cerere.'
export const MESAJ_CONFLICT = 'Cheia acestei acțiuni există deja pe server pentru altă cerere: nimic executat acum; acțiunea rămâne „de lămurit” până se vede pe server.'
export const MESAJ_STORAGE = ' Atenție: urma locală a acțiunii nu s-a putut șterge (storage); rămâne doar pentru reconciliere, fără retrimitere.'
export const MESAJ_STORAGE_GRAV = ' Atenție: urma locală a acțiunii nu s-a putut nici șterge, nici marca (storage). NU o retrimite; se reîncearcă la recitire.'
export const MESAJ_ALT_CONT = 'Sesiunea s-a schimbat (alt cont): acțiunea nu s-a trimis. Reîncarcă pagina.'
export const MESAJ_FARA_LACAT = 'Browserul nu poate coordona acțiunile între taburi (Web Locks): nu se trimite nimic. Folosește un browser actualizat.'
export const MESAJ_LAMURITA = 'Acțiunea a fost între timp lămurită sau abandonată (alt tab): nu se mai trimite.'
export const MESAJ_RECITIRE_ESUATA = 'Ultima recitire a eșuat: drepturile și datele afișate pot fi vechi, deci nu trimit nimic. Apasă „Recitește”; după o recitire reușită acțiunile revin.'
export const MESAJ_INCOMPLET ='Serverul a răspuns fără eroare, dar fără rândul / rezultatul cerut de contract: succesul NU e dovedit. Acțiunea rămâne „de lămurit” cu ACEEAȘI cheie; datele se recitesc.'

// rpc(nume, argumente) → Promise<{ data, error, status }> · citeste(domeniu, chei, { depasit }) → Promise<{ …datele filei…, jurnal }> (depasit() = true când
//   încărcarea nu mai e cea curentă: demontare / recitire nouă → citirile pe pagini se opresc, L24)
// registru = creeazaRegistruIntentii(storage, PREFIX_PVLA) · cont = contul sesiunii la crearea controlerului · contCurent() → Promise<contul de acum>
// blocheaza(nume, fn) → rulat EXCLUSIV pe nume între taburi · cheieNoua() → UUID · domeniu = id-ul cărții
// Operația poate avea valid(data, payload) → boolean: un răspuns FĂRĂ eroare care nu trece validarea (rândul / manifestul cerut de contract lipsește) NU e succes, ci
//   rezultat NECUNOSCUT (L05 / L18): cheia rămâne, formularul se îngheață, retrimiterea e identică. Fără valid, orice răspuns fără eroare = succes (S4a, ca azi).
// S4b (fila „📝 PVLA”, registrul PVLA) refolosește ACELAȘI controler cu tabela ei de operații: operatii (harta rpc / args / succes / eticheta / valid), prefix
// (spațiul registrului local și al lacătelor — separat de al catalogului, ca intențiile să nu se amestece), argumente(intenție), mesajRefuz(eroare),
// mesajNeactiv (migrarea care activează fila). Implicitele = catalogul S4a (nimic schimbat pentru CtcCatalogPvla.jsx).
export function creeazaControlerPvla({ domeniu, cont, registru, rpc, citeste, cheieNoua, contCurent = null, blocheaza = null,
  peToast = () => {}, peSchimbare = () => {}, acum = () => Date.now(),
  operatii = OPERATII, prefix = PREFIX_PVLA, argumente = argumenteOperatie, mesajRefuz = mesajRefuzPvla, mesajNeactiv = MESAJ_NEACTIV }) {
  const st = { stare: 'incarc', mesaj: '', avertisment: '', date: null, modal: null, deLamurit: [], ocupat: false }
  const proprietar = { cont, carte: domeniu }
  const blocate = new Set()
  let epoca = 0, sesiune = 0, genIncarcare = 0, inZbor = false
  const fotografie = () => ({ ...st, deLamurit: st.deLamurit.map(i => ({ ...i })), modal: st.modal ? { ...st.modal } : null })
  const emite = () => peSchimbare(fotografie())
  const iso = () => new Date(acum()).toISOString()
  const locale = () => { try { return registru && cont ? registru.pentruCarte(domeniu, cont) : [] } catch (_) { return [] } }
  const scoate = (cheie) => { try { return registru.scoate(cheie) } catch (_) { return false } }
  const terminala = (cheie) => { try { return registru.marcheazaTerminala(cheie, proprietar) } catch (_) { return false } }
  const citesteDurabil = (cheie) => { try { return registru.citeste(cheie) } catch (_) { return null } }
  const subLacat = (cheie, fn) => {
    if (typeof blocheaza !== 'function') return Promise.reject(new Error('fara_lacat'))
    return Promise.resolve().then(() => blocheaza(prefix + cheie, fn))
  }
  const durabila = (cheie) => {
    if (blocate.has(cheie)) return null
    const i = citesteDurabil(cheie)
    return i && i.cont === cont && Number(i.carte) === Number(domeniu) && !i.abandonata && !i.terminala ? i : null
  }
  const persistaDefinitiv = (cheie) => (scoate(cheie) ? '' : terminala(cheie) ? MESAJ_STORAGE : MESAJ_STORAGE_GRAV)

  async function incarca() {
    const t = ++genIncarcare, ep = epoca
    if (!st.date) { st.stare = 'incarc'; emite() }
    const cerute = locale().map(i => i.cheie)
    let d
    try {
      d = await citeste(domeniu, cerute, { depasit: () => ep !== epoca || t !== genIncarcare })
    } catch (e) {
      if (ep !== epoca || t !== genIncarcare) return 'depasit'
      const c = clasificaEroare(e)
      // recitire eșuată: datele vechi rămân VIZIBILE cu avertisment, dar drepturile / rolurile citite atunci NU mai sunt de încredere (fail-closed, L18):
      // componenta ascunde acțiunile cât st.avertisment e setat; o recitire reușită îl șterge
      if (st.date && c.tip === 'eroare') { st.avertisment = 'Recitirea a eșuat (' + (e?.message || 'eroare') + '): datele afișate pot fi vechi; acțiunile sunt oprite până la o recitire reușită.'; emite(); return 'recitire_esuata' }
      st.date = null; st.deLamurit = []
      st.stare = c.tip
      st.mesaj = c.tip === 'neactivat' ? mesajNeactiv : c.tip === 'fara_drept' ? MESAJ_FARA_DREPT : 'Datele nu au putut fi încărcate: ' + (e?.message || 'eroare necunoscută')
      emite(); return c.tip
    }
    if (ep !== epoca || t !== genIncarcare) return 'depasit'
    const jurnal = (d.jurnal || []).filter(j => cerute.includes(j.cheie))
    const anunturi = []
    for (const i of reconciliazaIntentii(locale(), jurnal)) {
      const eraBlocata = blocate.has(i.cheie)
      if (!eraBlocata && !i.terminala && i.rezultat !== 'inregistrata' && !abandonExpirat(i, acum(), ABANDON_EXPIRA_MS)) continue
      if (i.rezultat === 'inregistrata') blocate.add(i.cheie)
      try {
        await subLacat(i.cheie, () => {
          const x = citesteDurabil(i.cheie)
          if (!x || x.cont !== cont || Number(x.carte) !== Number(domeniu)) return
          if (blocate.has(i.cheie)) {
            const r = persistaDefinitiv(i.cheie)
            if (i.rezultat === 'inregistrata' && !eraBlocata && !x.terminala) anunturi.push(`O acțiune trimisă mai devreme e înregistrată pe server (#${i.rezultat_id}).` + r)
          } else if (x.terminala || abandonExpirat(x, acum(), ABANDON_EXPIRA_MS)) scoate(i.cheie)
        })
      } catch (_) { /* fără lacăt: nu se modifică nimic */ }
    }
    if (ep !== epoca || t !== genIncarcare) return 'depasit'
    const dupaCheie = new Map(jurnal.map(j => [j.cheie, j]))
    st.deLamurit = locale().map(i => ({ ...i, rezultat: dupaCheie.get(i.cheie)?.rezultat_id != null ? 'inregistrata' : 'neconfirmata',
      ...(blocate.has(i.cheie) ? { terminala: true } : {}) }))
    if (st.modal?.intentie && blocate.has(st.modal.intentie.cheie)) { st.modal = null; sesiune++ }
    st.date = d; st.stare = 'gata'; st.mesaj = ''; st.avertisment = ''
    for (const a of anunturi) peToast(a, 'warn')
    emite(); return 'gata'
  }

  // formularul: o sesiune pe deschidere; tip = operația (cheie în OPERATII), context = ce a deschis formularul (rândul citit / nimic)
  const deschide = (tip, context = null) => {
    if (!operatii[tip]) throw new Error('operație necunoscută: ' + tip)
    st.modal = { tip, context, sesiune: ++sesiune, faza: 'editare', intentie: null }; emite()
  }
  const inchideModal = () => { st.modal = null; sesiune++; emite() }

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
        // o intenție deja PERSISTATĂ și încă eligibilă îngheață formularul (doar retrimitere identică): altfel câmpurile s-ar putea schimba, iar
        // următoarea trimitere ar pleca tot cu payload-ul vechi al intenției (review ecran r1)
        st.modal.faza = retrimitere || (scrisa && durabila(intentie.cheie)) ? 'lamurire' : 'editare'
        if (!scrisa) st.modal.intentie = null
      }
      peToast(mesaj, tip); emite(); return { efect }
    }
    let r
    try {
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
        if (!marcat) {
          // intenția NOUĂ, scrisă dar nemarcată (nimic trimis): se retrage sub lacăt; reușit = formularul se deblochează fără intenție, altfel rămâne înghețat
          if (noua && scrisa && scoate(intentie.cheie)) { scrisa = false; return { stop: 'storage' } }
          return { stop: durabila(intentie.cheie) ? 'storage' : 'fara_intentie' }
        }
        if (ep !== epoca) return { stop: 'ignorat' }
        let res
        try { res = await rpc(operatii[intentie.operatie].rpc, argumente(intentie)) } catch (e) { res = { error: { message: e?.message || 'rețea' } } }
        let err = res?.error ? { ...res.error, status: res.status } : null
        // L05 / L18: fără eroare, dar fără forma cerută de contract (rândul / manifestul) = NECUNOSCUT, nu succes; nimic scos din registrul local
        const incomplet = !err && typeof operatii[intentie.operatie].valid === 'function' && !operatii[intentie.operatie].valid(res?.data, intentie.payload)
        if (incomplet) err = { code: 'RASPUNS_INCOMPLET', message: 'răspunsul serverului nu are forma contractului', status: res?.status }
        const dec = incomplet ? { actiune: 'pastreaza', tip: 'necunoscut' } : deciziePvla(err, { trimisaAnterior: retrimitere })
        let avert = ''
        if (dec.actiune === 'scoate') { blocate.add(intentie.cheie); avert = persistaDefinitiv(intentie.cheie) }
        return { res, err, dec, avert, incomplet }
      })
    } catch (_) { return opreste('fara_lacat', MESAJ_FARA_LACAT) }
    if (r.stop === 'ignorat' || ep !== epoca) { inZbor = false; return { efect: 'ignorat' } }
    if (r.stop === 'alt_cont') return opreste('alt_cont', MESAJ_ALT_CONT)
    if (r.stop === 'adauga') return opreste('storage', r.mesaj)
    if (r.stop === 'fara_intentie') {
      const o = opreste('fara_intentie', MESAJ_LAMURITA, 'warn')
      if (sesiuneModal != null && st.modal?.sesiune === sesiuneModal) { st.modal = null; sesiune++; emite() }
      return o
    }
    if (r.stop === 'storage') return opreste('storage', 'Registrul local al intențiilor nu se poate scrie: nu trimit (rezultatul n-ar mai putea fi lămurit).')
    const { res, err, dec, avert, incomplet } = r
    inZbor = false; st.ocupat = false
    if (dec.actiune === 'scoate') st.deLamurit = avert ? st.deLamurit.map(i => (i.cheie === intentie.cheie ? { ...i, terminala: true } : i)) : st.deLamurit.filter(i => i.cheie !== intentie.cheie)
    else if (!st.deLamurit.some(i => i.cheie === intentie.cheie)) st.deLamurit = [...st.deLamurit, { ...intentie, rezultat: 'neconfirmata' }]
    const acelasi = sesiuneModal != null && st.modal?.sesiune === sesiuneModal
    const tipAvert = avert ? 'warn' : undefined
    if (!err) {
      if (acelasi) { st.modal = null; sesiune++ }
      peToast(operatii[intentie.operatie].succes(res.data) + avert, tipAvert)
      emite(); await incarca(); return { efect: 'succes' }
    }
    if (dec.tip === 'refuz') {
      // 40001 = starea / versiunea citită de formular nu mai e cea vie (texte, reguli, coloane): formularul se ÎNCHIDE (nu se poate retrimite pe starea veche și
      // nici nu primește în tăcere starea nouă peste datele vechi); după recitire, utilizatorul îl redeschide și reia deliberat acțiunea.
      // Celelalte refuzuri (22023 / 23505 / 23514 / 42501 la prima trimitere) lasă formularul deschis, deblocat, pentru corectură.
      if (acelasi && String(err.code) === '40001') { st.modal = null; sesiune++ }
      else if (acelasi) { st.modal.intentie = null; st.modal.faza = 'editare' }
      peToast(mesajRefuz(err) + avert, 'error')
      emite(); await incarca(); return { efect: 'refuz' }
    }
    if (acelasi) st.modal.faza = 'lamurire'
    peToast(dec.tip === 'conflict' ? MESAJ_CONFLICT : incomplet ? MESAJ_INCOMPLET : MESAJ_NECUNOSCUT, 'warn')
    emite(); await incarca(); return { efect: dec.tip }
  }

  // trimiterea din formular: gardă sincronă, cheia o singură dată pe formular, intenția scrisă ÎNAINTE de apel; payload = forma deja validată
  // după o recitire eșuată (st.avertisment) drepturile / rolurile citite nu mai sunt de încredere: NICIO trimitere (nici din formular, nici retrimiterea identică)
  // până la o recitire reușită — aceeași gardă pentru toate căile, în controler (L18, fail-closed; valabil și pentru catalogul S4a)
  const recitireEsuata = () => { if (!st.avertisment) return null; peToast(MESAJ_RECITIRE_ESUATA, 'error'); return { efect: 'recitire_esuata' } }
  function trimite(payload) {
    if (inZbor) return Promise.resolve({ efect: 'ocupat' })
    const re = recitireEsuata(); if (re) return Promise.resolve(re)
    const m = st.modal
    if (!m || m.faza === 'trimitere') return Promise.resolve({ efect: 'fara_formular' })
    let intentie = m.intentie
    if (intentie) {
      const d = durabila(intentie.cheie)
      if (!d) { st.modal = null; sesiune++; emite(); return Promise.resolve({ efect: 'fara_intentie' }) }
      intentie = d
    } else {
      if (!cont) { peToast('Sesiunea nu are un cont logat: nu trimit.', 'error'); return Promise.resolve({ efect: 'fara_cont' }) }
      let cheie
      try { cheie = cheieNoua() } catch (e) { peToast(e.message, 'error'); return Promise.resolve({ efect: 'fara_cheie' }) }
      intentie = { cheie, operatie: m.tip, carte: domeniu, cont, la: iso(), payload }
      m.intentie = intentie
      return executa(intentie, { retrimitere: false, sesiuneModal: m.sesiune, noua: true })
    }
    return executa(intentie, { retrimitere: m.faza === 'lamurire', sesiuneModal: m.sesiune })
  }
  function retrimite(cheie) {
    if (inZbor) return Promise.resolve({ efect: 'ocupat' })
    const re = recitireEsuata(); if (re) return Promise.resolve(re)
    const i = durabila(cheie)
    if (!i) return Promise.resolve({ efect: 'fara_intentie' })
    const sesiuneModal = st.modal?.intentie?.cheie === cheie ? st.modal.sesiune : null
    return executa(i, { retrimitere: true, sesiuneModal })
  }
  async function renunta(cheie) {
    if (inZbor) return false
    const ep = epoca
    genIncarcare++
    let ok = false
    try { ok = await subLacat(cheie, () => { try { return registru.marcheazaAbandonata(cheie, proprietar, iso()) } catch (_) { return false } }) } catch (_) { ok = false }
    if (ep !== epoca) return false
    if (!ok) { peToast('Intenția nu s-a putut marca (nu e a ta aici, storage sau browser fără Web Locks).', 'error'); return false }
    genIncarcare++
    st.deLamurit = st.deLamurit.map(i => (i.cheie === cheie ? { ...i, abandonata: true } : i))
    if (st.modal?.intentie?.cheie === cheie) { st.modal = null; sesiune++ }
    peToast('Nu se mai retrimite. Urma rămâne și se verifică pe server; dispare când apare acolo sau după 24 h fără să apară.', 'warn')
    emite(); return true
  }

  return {
    stare: fotografie, incarca, deschide, inchideModal, trimite, retrimite, renunta,
    demonteaza: () => { epoca++; genIncarcare++ },
  }
}

// lacătul real între taburi (Web Locks API); fără el = eroare (controlerul nu trimite nimic)
export function lacatBrowser(nume, fn) {
  const l = globalThis.navigator?.locks
  if (!l || typeof l.request !== 'function') return Promise.reject(new Error('fara_lacat'))
  return l.request(nume, { mode: 'exclusive' }, fn)
}
