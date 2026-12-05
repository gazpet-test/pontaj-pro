// ctcCarteNouaControler.js — controlerul creării unei cărți tehnice (CtcCarti.jsx, migrarea 20270204b), FĂRĂ React, ca tranzițiile L05 / L24 să fie probate
// automat (ctcCarteNouaControler.test.js) și folosite EFECTIV de componentă. Aceleași reguli ca ctcPvlaControler.js, pe o singură operație (fn_ctc_carte_creeaza):
//   * o intenție = O cheie, pentru totdeauna: generată o dată pe formular, scrisă în registrul local (spațiul PREFIX_CARTE_NOUA, carte = 0 = „încă fără carte”)
//     ÎNAINTE de apel și RECITITĂ (altfel nu se trimite), refolosită la orice retrimitere; înaintea FIECĂREI încercări se scrie momentul ei; tot drumul sub un
//     lacăt EXCLUSIV pe cheie între taburi (Web Locks); fără lacăt nu se trimite nimic (fail-closed);
//   * rezultat necunoscut (rețea / 5xx / 408 / fără status / răspuns 200 FĂRĂ forma așteptată / „RPC lipsă” la o retrimitere) sau CT409 → formularul se
//     ÎNGHEAȚĂ („lamurire”: doar retrimitere identică, aceeași cheie și aceeași cerere) și lista se RECITEȘTE (peRecitire); refuz DOVEDIT (4xx determinist;
//     42501 și PGRST202 doar la prima trimitere) → formularul se deblochează și o corectură primește cheie nouă;
//   * succes (răspuns cu cartea, verificat ÎNAINTE de ștergerea urmei) → cheia se blochează în memorie, urma locală se șterge (verificat), cartea se dă apelantului;
//   * „Renunță” marchează abandonată (urma rămâne 24 h de la ultima încercare sau până apare în jurnalul serverului ctc_carte_intentii);
//   * reconcilierea: la pornire / recitire, cheile locale ale contului se caută în jurnalul serverului (rândurile proprii): găsite cu rezultat = cartea
//     s-a creat mai devreme (anunț + urma ștearsă); negăsite = „de lămurit” (retrimitere identică sau renunțare).
// L24: epoca (demontarea) verificată după fiecare așteptare; contul sesiunii = al controlerului; o singură acțiune în zbor.
import { reconciliazaIntentii, abandonExpirat } from './ctcRegistru.js'
import { PREFIX_CARTE_NOUA, OPERATIE_CREARE, RPC_CREARE, argumenteCreare, decizieCreare, mesajRefuzCreare, descriereRezultat, carteIdValid, esteNeactivat, MESAJ_NEACTIV } from './ctcCarteNoua.js'

export const ABANDON_EXPIRA_MS = 24 * 3600 * 1000
export const MESAJ_NECUNOSCUT = 'Rezultatul creării e necunoscut (rețea / server): cererea rămâne „de lămurit” cu ACEEAȘI cheie; lista cărților se recitește. Nu o repeta cu altă cerere.'
export const MESAJ_FORMA = 'Serverul a răspuns, dar fără forma așteptată (nu se vede cartea creată): cererea rămâne „de lămurit” cu ACEEAȘI cheie; lista cărților se recitește. Nu o repeta cu altă cerere.'
export const MESAJ_CONFLICT = 'Cheia acestei creări există deja pe server pentru altă cerere: nimic executat acum; rămâne „de lămurit” până se vede pe server.'
export const MESAJ_STORAGE = ' Atenție: urma locală a cererii nu s-a putut șterge (storage); rămâne doar pentru reconciliere, fără retrimitere.'
export const MESAJ_STORAGE_GRAV = ' Atenție: urma locală a cererii nu s-a putut nici șterge, nici marca (storage). NU o retrimite; se reîncearcă la recitire.'
export const MESAJ_ALT_CONT = 'Sesiunea s-a schimbat (alt cont): cererea nu s-a trimis. Reîncarcă pagina.'
export const MESAJ_FARA_LACAT = 'Browserul nu poate coordona acțiunile între taburi (Web Locks): nu se trimite nimic. Folosește un browser actualizat.'
export const MESAJ_LAMURITA = 'Cererea a fost între timp lămurită sau abandonată (alt tab): nu se mai trimite.'
export const MESAJ_JURNAL_LIPSA = ' Jurnalul creărilor nu e disponibil pe server (migrarea neaplicată sau tabelul lipsă): cererile de lămurit se arată din urma locală și rămân până se poate verifica.'
export const DOMENIU = 0   // „încă fără carte”: registrul local cere o carte numerică; creările au toate același domeniu

// rpc(nume, argumente) → Promise<{ data, error, status }> · citesteJurnal(chei) → Promise<[{ cheie, rezultat }]> (rândurile proprii din ctc_carte_intentii)
// registru = creeazaRegistruIntentii(storage, PREFIX_CARTE_NOUA) · cont = contul sesiunii · contCurent() → Promise<contul de acum> · blocheaza(nume, fn) → exclusiv între taburi
// peToast(mesaj, tip) · peSchimbare(fotografie) · peCreata(descriere) — după un succes (cartea creată) · peRecitire() — după un rezultat necunoscut / conflict
// (ecranul recitește lista cărților și cheamă apoi reconciliaza(); cheia rămâne până la un rezultat dovedit)
export function creeazaControlerCarteNoua({ cont, registru, rpc, citesteJurnal, cheieNoua, contCurent = null, blocheaza = null,
  peToast = () => {}, peSchimbare = () => {}, peCreata = () => {}, peRecitire = () => {}, acum = () => Date.now() }) {
  const st = { stare: 'gata', mesaj: '', deLamurit: [], ocupat: false, formular: null }
  const proprietar = { cont, carte: DOMENIU }
  const blocate = new Set()
  let epoca = 0, sesiune = 0, inZbor = false
  const fotografie = () => ({ ...st, deLamurit: st.deLamurit.map(i => ({ ...i })), formular: st.formular ? { ...st.formular } : null })
  const emite = () => peSchimbare(fotografie())
  const iso = () => new Date(acum()).toISOString()
  const locale = () => { try { return registru && cont ? registru.pentruCarte(DOMENIU, cont) : [] } catch (_) { return [] } }
  const scoate = (cheie) => { try { return registru.scoate(cheie) } catch (_) { return false } }
  const terminala = (cheie) => { try { return registru.marcheazaTerminala(cheie, proprietar) } catch (_) { return false } }
  const citesteDurabil = (cheie) => { try { return registru.citeste(cheie) } catch (_) { return null } }
  const subLacat = (cheie, fn) => {
    if (typeof blocheaza !== 'function') return Promise.reject(new Error('fara_lacat'))
    return Promise.resolve().then(() => blocheaza(PREFIX_CARTE_NOUA + cheie, fn))
  }
  const durabila = (cheie) => {
    if (blocate.has(cheie)) return null
    const i = citesteDurabil(cheie)
    return i && i.cont === cont && Number(i.carte) === DOMENIU && !i.abandonata && !i.terminala ? i : null
  }
  const persistaDefinitiv = (cheie) => (scoate(cheie) ? '' : terminala(cheie) ? MESAJ_STORAGE : MESAJ_STORAGE_GRAV)

  // reconcilierea cheilor locale cu jurnalul serverului. 'neactivat' = jurnalul lipsește (migrarea neaplicată / tabelul lipsă): NU dovedește că o cerere
  // anterioară nu s-a executat → urmele locale rămân „de lămurit” (vizibile), nicio trimitere NOUĂ; starea se recuperează la prima citire reușită a jurnalului.
  async function reconciliaza() {
    const ep = epoca
    const cerute = locale().map(i => i.cheie)
    let jurnal = []
    if (cerute.length) {
      try {
        // rezultatul din jurnal e luat în seamă doar cu un identificator de carte VALID (aceeași regulă ca la răspunsul RPC-ului)
        jurnal = (await citesteJurnal(cerute) || []).filter(j => cerute.includes(j.cheie)).map(j => ({ cheie: j.cheie, rezultat_id: carteIdValid(j.rezultat?.carte_id) ? Number(j.rezultat.carte_id) : null }))
      } catch (e) {
        if (ep !== epoca) return 'depasit'
        if (esteNeactivat(e)) { st.stare = 'neactivat'; st.mesaj = MESAJ_NEACTIV + MESAJ_JURNAL_LIPSA }
        else st.mesaj = 'Jurnalul creărilor nu s-a putut citi (' + (e?.message || 'eroare') + '): cererile de lămurit se arată din urma locală.'
        jurnal = null
      }
    }
    if (ep !== epoca) return 'depasit'
    const anunturi = []
    if (jurnal) {
      for (const i of reconciliazaIntentii(locale(), jurnal)) {
        const eraBlocata = blocate.has(i.cheie)
        if (!eraBlocata && !i.terminala && i.rezultat !== 'inregistrata' && !abandonExpirat(i, acum(), ABANDON_EXPIRA_MS)) continue
        if (i.rezultat === 'inregistrata') blocate.add(i.cheie)
        try {
          await subLacat(i.cheie, () => {
            const x = citesteDurabil(i.cheie)
            if (!x || x.cont !== cont || Number(x.carte) !== DOMENIU) return
            if (blocate.has(i.cheie)) {
              const r = persistaDefinitiv(i.cheie)
              if (i.rezultat === 'inregistrata' && !eraBlocata && !x.terminala) anunturi.push(`O carte cerută mai devreme e creată pe server (cartea #${i.rezultat_id}).` + r)
            } else if (x.terminala || abandonExpirat(x, acum(), ABANDON_EXPIRA_MS)) scoate(i.cheie)
          })
        } catch (_) { /* fără lacăt: nu se modifică nimic */ }
      }
    }
    if (ep !== epoca) return 'depasit'
    const dupaCheie = new Map((jurnal || []).map(j => [j.cheie, j]))
    st.deLamurit = locale().map(i => ({ ...i, rezultat: dupaCheie.get(i.cheie)?.rezultat_id != null ? 'inregistrata' : 'neconfirmata', ...(blocate.has(i.cheie) ? { terminala: true } : {}) }))
    if (st.formular?.intentie && blocate.has(st.formular.intentie.cheie)) { st.formular = null; sesiune++ }
    // jurnalul CITIT cu succes (au fost chei de verificat) = serverul are migrarea: starea „neactivat” de la o citire / un apel anterior se ridică și
    // mesajele ei dispar; fără citire (nicio cheie locală / eroare), starea rămâne ce era
    const citit = cerute.length > 0 && jurnal !== null
    if (citit) { st.stare = 'gata'; if (st.mesaj === MESAJ_NEACTIV + MESAJ_JURNAL_LIPSA || st.mesaj === MESAJ_NEACTIV || st.mesaj.startsWith('Jurnalul creărilor nu s-a putut citi')) st.mesaj = '' }
    else if (st.stare !== 'neactivat') st.stare = 'gata'
    for (const a of anunturi) peToast(a, 'warn')
    emite(); return st.stare
  }

  const deschide = () => { st.formular = { sesiune: ++sesiune, faza: 'editare', intentie: null }; emite() }
  const inchide = () => { st.formular = null; sesiune++; emite() }

  async function executa(intentie, { retrimitere, sesiuneFormular, noua = false }) {
    const ep = epoca
    inZbor = true; st.ocupat = true
    if (sesiuneFormular != null && st.formular?.sesiune === sesiuneFormular) st.formular.faza = 'trimitere'
    emite()
    let scrisa = !noua
    const opreste = (efect, mesaj, tip = 'error') => {
      inZbor = false
      if (ep !== epoca) return { efect: 'ignorat' }
      st.ocupat = false
      if (sesiuneFormular != null && st.formular?.sesiune === sesiuneFormular) {
        st.formular.faza = retrimitere || (scrisa && durabila(intentie.cheie)) ? 'lamurire' : 'editare'
        if (!scrisa) st.formular.intentie = null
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
          if (noua && scrisa && scoate(intentie.cheie)) { scrisa = false; return { stop: 'storage' } }
          return { stop: durabila(intentie.cheie) ? 'storage' : 'fara_intentie' }
        }
        if (ep !== epoca) return { stop: 'ignorat' }
        let res
        try { res = await rpc(RPC_CREARE, argumenteCreare(intentie)) } catch (e) { res = { error: { message: e?.message || 'rețea' } } }
        const err = res?.error ? { ...res.error, status: res.status } : null
        // succesul se DOVEDEȘTE înaintea ștergerii urmei: un răspuns fără eroare dar fără cartea creată (forma neașteptată) = rezultat NECUNOSCUT, cheia rămâne
        let d = null, dec
        if (!err) { d = descriereRezultat(res?.data); dec = d.ok ? { actiune: 'scoate', tip: 'succes' } : { actiune: 'pastreaza', tip: 'necunoscut', forma: true } }
        else dec = decizieCreare(err, { trimisaAnterior: retrimitere })
        let avert = ''
        if (dec.actiune === 'scoate') { blocate.add(intentie.cheie); avert = persistaDefinitiv(intentie.cheie) }
        return { res, err, dec, d, avert }
      })
    } catch (_) { return opreste('fara_lacat', MESAJ_FARA_LACAT) }
    if (r.stop === 'ignorat' || ep !== epoca) { inZbor = false; return { efect: 'ignorat' } }
    if (r.stop === 'alt_cont') return opreste('alt_cont', MESAJ_ALT_CONT)
    if (r.stop === 'adauga') return opreste('storage', r.mesaj)
    if (r.stop === 'fara_intentie') {
      const o = opreste('fara_intentie', MESAJ_LAMURITA, 'warn')
      if (sesiuneFormular != null && st.formular?.sesiune === sesiuneFormular) { st.formular = null; sesiune++; emite() }
      return o
    }
    if (r.stop === 'storage') return opreste('storage', 'Registrul local al cererilor nu se poate scrie: nu trimit (rezultatul n-ar mai putea fi lămurit).')
    const { err, dec, d, avert } = r
    inZbor = false; st.ocupat = false
    if (dec.actiune === 'scoate') st.deLamurit = avert ? st.deLamurit.map(i => (i.cheie === intentie.cheie ? { ...i, terminala: true } : i)) : st.deLamurit.filter(i => i.cheie !== intentie.cheie)
    else if (!st.deLamurit.some(i => i.cheie === intentie.cheie)) st.deLamurit = [...st.deLamurit, { ...intentie, rezultat: 'neconfirmata' }]
    const acelasi = sesiuneFormular != null && st.formular?.sesiune === sesiuneFormular
    if (dec.tip === 'succes') {
      if (acelasi) { st.formular = null; sesiune++ }
      peToast(d.text + avert, avert ? 'warn' : undefined)
      emite(); peCreata(d); return { efect: 'succes', descriere: d }
    }
    if (dec.tip === 'refuz') {
      // refuz dovedit: formularul rămâne deschis, deblocat, pentru corectură (o corectură e o cerere nouă → cheie nouă); neactivat = formularul se închide
      if (acelasi) { st.formular.intentie = null; st.formular.faza = 'editare' }
      if (esteNeactivat(err)) { st.stare = 'neactivat'; st.mesaj = MESAJ_NEACTIV; if (acelasi) { st.formular = null; sesiune++ } }
      peToast(mesajRefuzCreare(err) + avert, 'error')
      emite(); return { efect: 'refuz' }
    }
    // necunoscut / conflict / formă neașteptată: cheia rămâne, formularul înghețat, lista se recitește (L05: reconcilierea cu serverul, nu cu urma locală)
    if (acelasi) st.formular.faza = 'lamurire'
    peToast(dec.tip === 'conflict' ? MESAJ_CONFLICT : dec.forma ? MESAJ_FORMA : MESAJ_NECUNOSCUT, 'warn')
    emite()
    try { await peRecitire() } catch (_) { /* recitirea e a ecranului; eșecul ei nu schimbă starea cererii */ }
    return { efect: dec.tip }
  }

  // trimiterea din formular: payload = argumentele deja validate (fără p_cheie); cheia o singură dată pe formular; intenția scrisă ÎNAINTE de apel
  function trimite(payload) {
    if (inZbor) return Promise.resolve({ efect: 'ocupat' })
    const m = st.formular
    if (!m || m.faza === 'trimitere') return Promise.resolve({ efect: 'fara_formular' })
    if (st.stare === 'neactivat') { peToast(MESAJ_NEACTIV, 'error'); return Promise.resolve({ efect: 'neactivat' }) }
    let intentie = m.intentie
    if (intentie) {
      const d = durabila(intentie.cheie)
      if (!d) { st.formular = null; sesiune++; emite(); return Promise.resolve({ efect: 'fara_intentie' }) }
      intentie = d
    } else {
      if (!cont) { peToast('Sesiunea nu are un cont logat: nu trimit.', 'error'); return Promise.resolve({ efect: 'fara_cont' }) }
      let cheie
      try { cheie = cheieNoua() } catch (e) { peToast(e.message, 'error'); return Promise.resolve({ efect: 'fara_cheie' }) }
      intentie = { cheie, operatie: OPERATIE_CREARE, carte: DOMENIU, cont, la: iso(), payload }
      m.intentie = intentie
      return executa(intentie, { retrimitere: false, sesiuneFormular: m.sesiune, noua: true })
    }
    return executa(intentie, { retrimitere: m.faza === 'lamurire', sesiuneFormular: m.sesiune })
  }
  function retrimite(cheie) {
    if (inZbor) return Promise.resolve({ efect: 'ocupat' })
    const i = durabila(cheie)
    if (!i) return Promise.resolve({ efect: 'fara_intentie' })
    const sesiuneFormular = st.formular?.intentie?.cheie === cheie ? st.formular.sesiune : null
    return executa(i, { retrimitere: true, sesiuneFormular })
  }
  async function renunta(cheie) {
    if (inZbor) return false
    const ep = epoca
    let ok = false
    try { ok = await subLacat(cheie, () => { try { return registru.marcheazaAbandonata(cheie, proprietar, iso()) } catch (_) { return false } }) } catch (_) { ok = false }
    if (ep !== epoca) return false
    if (!ok) { peToast('Cererea nu s-a putut marca (nu e a ta aici, storage sau browser fără Web Locks).', 'error'); return false }
    st.deLamurit = st.deLamurit.map(i => (i.cheie === cheie ? { ...i, abandonata: true } : i))
    if (st.formular?.intentie?.cheie === cheie) { st.formular = null; sesiune++ }
    peToast('Nu se mai retrimite. Urma rămâne și se verifică pe server; dispare când apare acolo sau după 24 h fără să apară.', 'warn')
    emite(); return true
  }
  return { stare: fotografie, reconciliaza, deschide, inchide, trimite, retrimite, renunta, demonteaza: () => { epoca++ } }
}
