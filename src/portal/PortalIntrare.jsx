// ═══════════════════════════════════════════════════════════════════════════
// PortalIntrare.jsx — ecranul angajatului pentru ACTIVARE (prima dată pe telefon) și INTRARE (la fiecare deschidere) în portal (F1d).
// Cheamă DOAR edge-ul `portal-acces` (prin `trimite`: activare / login / sms) și funcțiile de sesiune ale rolului teren
// (fn_portal_sesiune_porneste / _stare / _inchide); după intrare arată PortalAngajat (Concediu + Observații) cu clientul portalului.
//   * cheia de dispozitiv (32 de octeți din crypto.getRandomValues) + dispozitiv_id stau în localStorage (portalIntrareLogica.js);
//     PIN-ul, tichetul și sesiunea NU se păstrează nicăieri (sesiunea e doar în memoria clientului portalului, portalClient.js);
//   * fiecare intrare folosește un client NOU (creeazaClient); la ieșire / expirare / refuz clientul autentificat e ABANDONAT imediat
//     (nu se mai folosește), iar revocarea în BD + signOut rulează în fundal, cu durată limitată (Jakarinos r1 P1-1 / P1-2): ștergerea
//     locală nu depinde de rețea;
//   * refuzurile serverului sunt uniforme ({ ok:false }) și se afișează generic; pin_slab / dispozitive_maxim au mesajul lor;
//     „temporar” / rețea = necunoscut („încearcă din nou”), nu refuz (L05);
//   * sesiunea de date: 15 minute de la trimiterea PIN-ului, pe DOUĂ ceasuri (al telefonului și cel monoton: corectarea ceasului înapoi nu
//     prelungește nimic) + verificarea serverului (fn_portal_sesiune_stare) la fiecare minut și la revenirea în pagină;
//   * nimic nu se scrie în consolă (fără PIN / cheie / tichet / nume în loguri sau telemetrie).
// ═══════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { G, S } from './portalStil.js'
import PortalAngajat from './PortalAngajat.jsx'
import { fmtZi, ziBucuresti } from './portalLogica.js'
import {
  MESAJE, SMS_ACTIV, PRAG_INCERCARI, VERIFICARE_SESIUNE_MS, citesteDispozitive, salveazaDispozitiv, scoateDispozitiv, stocareDisponibila, locLiber,
  numeValid, telefonE164, problemaCod, formateazaCod, problemaPin, cheieNoua, amprentaActivare, corpActivare, corpLogin, corpSms, activareValida,
  sesiuneValida, eroareSesiune, termeneSesiune, sesiuneExpirata, minuteRamaseSesiune, ceasMonoton, uitaCodul,
} from './portalIntrareLogica.js'

const T = {
  titlu: { fontSize: 24, fontWeight: 800, color: G.text, textAlign: 'center', margin: '8px 0 6px' },
  sub: { fontSize: 16, color: G.muted, textAlign: 'center', marginBottom: 18, lineHeight: 1.4 },
  label: { fontSize: 16, color: G.text, marginBottom: 6, display: 'block', fontWeight: 700 },
  input: { ...S.input, fontSize: 20, padding: '14px 16px', borderRadius: 12 },
  pin: { ...S.input, fontSize: 28, padding: '12px 16px', borderRadius: 12, letterSpacing: 10, textAlign: 'center' },
  btn: { ...S.btnP, fontSize: 19, minHeight: 58, borderRadius: 14 },
  btn2: { ...S.btnS, fontSize: 16, minHeight: 50, width: '100%', borderRadius: 12, color: G.text },
  link: { background: 'transparent', border: 'none', color: G.blue, fontSize: 16, cursor: 'pointer', fontFamily: 'inherit', padding: '12px 4px', textDecoration: 'underline' },
  camp: { marginBottom: 16 },
  eroare: { ...S.eroare, fontSize: 16 },
  info: { ...S.info, fontSize: 16 },
  nume: { background: G.surface, border: `1px solid ${G.border2}`, borderLeft: `4px solid ${G.blue}`, borderRadius: 14, padding: '18px 16px', minHeight: 64,
    width: '100%', textAlign: 'left', color: G.text, fontSize: 20, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer', marginBottom: 12 },
}
const doarCifre = v => String(v || '').replace(/[^0-9]/g, '').slice(0, 6)
const rpcSigur = async (client, f, args) => { try { return await client.rpc(f, args) } catch { return { data: null, error: { message: 'retea', code: '' }, status: 0 } } }

// Revocarea unei sesiuni ABANDONATE (best-effort, în fundal): fn_portal_sesiune_inchide (opțional) + signOut local, fiecare cu durată limitată.
// Nimeni nu așteaptă rezultatul: ecranul a renunțat deja la client; o eroare / un 503 / o cerere agățată nu mai pot ține nimic deschis.
const cuTermen = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise(r => setTimeout(r, ms))])
async function revoca(c, cuInchide, ms) {
  if (!c) return
  if (cuInchide) await cuTermen(rpcSigur(c, 'fn_portal_sesiune_inchide'), ms)
  await cuTermen((async () => { try { await c.auth.signOut({ scope: 'local' }) } catch { /* clientul e oricum abandonat */ } })(), ms)
}

/**
 * props: creeazaClient (() => client nou al portalului: auth.setSession / auth.signOut / rpc), trimite(corp) -> { tip, date } (edge-ul),
 * storage (localStorage), cripto (crypto), acum (() => ms, ceasul telefonului), monoton (() => ms, ceasul monoton), codInitial (din adresa QR),
 * laActivat (după o activare reușită, ex. -> /m), smsActiv (calea B; implicit SMS_ACTIV = false), termenRevocareMs (revocarea în fundal).
 */
// ecranul potrivit pentru numele păstrate pe telefon: niciunul -> activare; unul -> PIN-ul lui; mai multe -> lista (telefon comun)
const ecranPentru = lista => (!lista.length ? { ecran: 'activare', disp: null }
  : lista.length === 1 ? { ecran: 'pin', disp: lista[0].dispozitiv_id } : { ecran: 'lista', disp: null })

export default function PortalIntrare({ creeazaClient, trimite, storage, cripto = globalThis.crypto, acum = () => Date.now(), monoton = ceasMonoton,
  codInitial = null, laActivat = null, smsActiv = SMS_ACTIV, infoInitial = null, termenRevocareMs = 5000 }) {
  const [stare, setStare] = useState(() => (codInitial ? { ecran: 'activare', disp: null } : ecranPentru(citesteDispozitive(storage).lista)))
  const [dispozitive, setDispozitive] = useState(() => citesteDispozitive(storage))
  const [busy, setBusy] = useState(false)
  const [eroare, setEroare] = useState(null)
  const [info, setInfo] = useState(infoInitial)
  // formularul de activare
  const [nume, setNume] = useState('')
  const [cod, setCod] = useState(codInitial ? formateazaCod(codInitial) : '')
  const [pinNou, setPinNou] = useState('')
  const [pinNou2, setPinNou2] = useState('')
  const [modB, setModB] = useState(false)          // calea B (SMS): nume + telefon -> cod de 6 cifre
  const [telefon, setTelefon] = useState('')
  const [smsCerut, setSmsCerut] = useState(false)
  // intrarea
  const [pin, setPin] = useState('')
  // { uid, client, termen, termenMonoton, dispozitiv_id, nume } — doar în memorie; client = instanța autentificată a ACESTEI intrări
  const [sesiune, setSesiune] = useState(null)
  const [, setTic] = useState(0)

  const genRef = useRef(0)            // generația acțiunii curente (L24): un rezultat vechi nu se mai aplică
  const viuRef = useRef(true)
  const cheieRef = useRef(null)       // { cheie, amprenta }: ACEEAȘI cheie la reîncercarea aceleiași activări (L05); intenție nouă = cheie nouă
  const incercariRef = useRef(new Map())   // refuzuri la rând pe dispozitiv (doar pentru mesaj; blocarea o face serverul)
  const sesiuneRef = useRef(null)     // oglinda sincronă a sesiunii (scrisă odată cu starea, nu la randare)
  const incercareRef = useRef(null)   // clientul intrării în curs (încă neajuns în sesiune): abandonat la demontare

  const reciteste = () => { const d = citesteDispozitive(storage); setDispozitive(d); return d }
  const dispCurent = dispozitive.lista.find(x => x.dispozitiv_id === stare.disp) || null
  const mergiLa = (ecran, disp = null) => { setStare({ ecran, disp }); setEroare(null); setPin('') }
  const puneSesiune = s => { sesiuneRef.current = s; setSesiune(s) }
  // un client care nu (mai) e al ecranului: nu se mai folosește; revocarea rulează în fundal
  const abandoneaza = (c, cuInchide) => { if (incercareRef.current === c) incercareRef.current = null; void revoca(c, cuInchide, termenRevocareMs) }

  // ── ieșirea / expirarea: portalul dispare IMEDIAT (înaintea oricărei cereri), clientul autentificat e abandonat; o singură închidere ──
  const inchide = (mesaj) => {
    const s = sesiuneRef.current
    if (!s) return
    genRef.current++
    puneSesiune(null)
    setBusy(false)
    const d = reciteste()
    setStare(d.lista.some(x => x.dispozitiv_id === s.dispozitiv_id) ? { ecran: 'pin', disp: s.dispozitiv_id } : ecranPentru(d.lista))
    setPin('')
    setEroare(null)
    setInfo(mesaj)
    abandoneaza(s.client, true)
  }
  const inchideRef = useRef(inchide)
  inchideRef.current = inchide

  // ── monitorul sesiunii de 15 minute ──
  useEffect(() => {
    if (!sesiune) return undefined
    const aceeasi = () => viuRef.current && sesiuneRef.current === sesiune
    const verificaLocal = () => { if (aceeasi() && sesiuneExpirata(sesiune, acum(), monoton())) inchideRef.current(MESAJE.EXPIRAT) }
    // doar un refuz cert închide sesiunea; rețeaua căzută = necunoscut (datele oricum nu se încarcă fără server)
    const verificaServer = async () => {
      const r = await rpcSigur(sesiune.client, 'fn_portal_sesiune_stare')
      if (aceeasi() && eroareSesiune(r) === 'invalida') inchideRef.current(MESAJE.EXPIRAT)
    }
    // termenul pe ceasul monoton (timerul nu depinde de ora telefonului): la declanșare sesiunea se închide necondiționat
    const tExp = setTimeout(() => { if (aceeasi()) inchideRef.current(MESAJE.EXPIRAT) }, Math.max(0, sesiune.termenMonoton - monoton()))
    const tTic = setInterval(() => { setTic(x => x + 1); verificaLocal() }, 30000)
    const tSrv = setInterval(verificaServer, VERIFICARE_SESIUNE_MS)
    const vis = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      verificaLocal()
      if (aceeasi()) verificaServer()
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', vis)
    return () => { clearTimeout(tExp); clearInterval(tTic); clearInterval(tSrv); if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', vis) }
  }, [sesiune]) // eslint-disable-line react-hooks/exhaustive-deps

  // la demontare: rezultatele în zbor nu se mai aplică; sesiunea și intrarea în curs se abandonează (revocare în fundal)
  useEffect(() => {
    viuRef.current = true
    return () => {
      viuRef.current = false
      genRef.current++
      const s = sesiuneRef.current, c = incercareRef.current
      sesiuneRef.current = null; incercareRef.current = null
      if (s) void revoca(s.client, true, termenRevocareMs)
      if (c) void revoca(c, true, termenRevocareMs)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── ACTIVAREA ──
  const activeaza = async () => {
    if (busy) return
    setInfo(null)
    if (!numeValid(nume)) return setEroare(MESAJE.NUME_INVALID)
    if (modB && !telefonE164(telefon)) return setEroare(MESAJE.TELEFON_INVALID)
    const pc = problemaCod(cod)
    if (pc) return setEroare(MESAJE[pc])
    if (modB && doarCifre(cod).length !== 6) return setEroare(MESAJE.COD_LUNGIME)
    const pp = problemaPin(pinNou, pinNou2)
    if (pp) return setEroare(MESAJE[pp])
    // telefonul trebuie să poată păstra cheia ÎNAINTE de trimitere (altfel activarea s-ar pierde): nimic trimis
    if (!stocareDisponibila(storage)) return setEroare(MESAJE.STOCARE)
    // plafonul de nume de pe telefon se verifică ÎNAINTE de consumarea codului (nimic nu se elimină implicit după)
    if (!locLiber(storage)) return setEroare(MESAJE.PREA_MULTE_NUME)
    // cheia: aceeași pentru reîncercarea ACELEIAȘI activări (nume + cod + telefon), nouă pentru orice altă intenție (ex. cod nou de la HR)
    const amprenta = amprentaActivare({ nume, cod, telefon: modB ? telefon : null })
    let cheie = cheieRef.current?.amprenta === amprenta ? cheieRef.current.cheie : null
    if (!cheie) { try { cheie = cheieNoua(cripto) } catch { return setEroare(MESAJE.CRIPTO) } cheieRef.current = { cheie, amprenta } }
    const gen = ++genRef.current
    setBusy(true); setEroare(null)
    const numeTrimis = nume.trim()
    const r = await trimite(corpActivare({ nume: numeTrimis, telefon: modB ? telefon : null, cod, cheie, pin: pinNou }))
    if (!viuRef.current || gen !== genRef.current) return
    setBusy(false)
    if (r?.tip === 'ok' && activareValida(r.date)) {
      if (!salveazaDispozitiv(storage, { dispozitiv_id: r.date.dispozitiv_id, cheie, nume: numeTrimis, activat_la: ziBucuresti() })) return setEroare(MESAJE.STOCARE_DUPA)
      cheieRef.current = null
      uitaCodul()
      setPinNou(''); setPinNou2(''); setCod(''); setNume(''); setTelefon(''); setSmsCerut(false); setModB(false)
      reciteste()
      setStare({ ecran: 'pin', disp: String(r.date.dispozitiv_id).toLowerCase() })
      setPin('')
      setInfo(MESAJE.ACTIVAT)
      if (laActivat) laActivat()
      return
    }
    if (r?.tip === 'pin_slab') { setPinNou(''); setPinNou2(''); return setEroare(MESAJE.ACTIVARE_PIN_SLAB) }
    if (r?.tip === 'dispozitive_maxim') return setEroare(MESAJE.ACTIVARE_MAXIM)
    if (r?.tip === 'refuz') return setEroare(MESAJE.ACTIVARE_REFUZ)
    if (r?.tip === 'indisponibil') return setEroare(MESAJE.INDISPONIBIL)
    return setEroare(MESAJE.ACTIVARE_NECUNOSCUT)
  }

  // calea B: cererea codului prin SMS (răspunsul e mereu același; doar rețeaua / edge-ul oprit se spun)
  const cereSms = async () => {
    if (busy) return
    if (!numeValid(nume)) return setEroare(MESAJE.NUME_INVALID)
    if (!telefonE164(telefon)) return setEroare(MESAJE.TELEFON_INVALID)
    const gen = ++genRef.current
    setBusy(true); setEroare(null); setInfo(null)
    const r = await trimite(corpSms({ nume, telefon }))
    if (!viuRef.current || gen !== genRef.current) return
    setBusy(false)
    if (r?.tip === 'ok') { setSmsCerut(true); return setInfo(MESAJE.SMS_TRIMIS) }
    return setEroare(r?.tip === 'indisponibil' ? MESAJE.INDISPONIBIL : MESAJE.TEMPORAR)
  }

  // ── INTRAREA (nume + PIN + cheia dispozitivului) -> sesiune -> tichet -> portal ──
  const intra = async () => {
    if (busy || !dispCurent) return
    setInfo(null)
    if (!/^[0-9]{6}$/.test(pin)) return setEroare(MESAJE.PIN_FORMA)
    const d = dispCurent
    const gen = ++genRef.current
    const actual = () => viuRef.current && gen === genRef.current
    setBusy(true); setEroare(null)
    const tPerete = acum(), tMonoton = monoton()
    const r = await trimite(corpLogin({ dispozitiv_id: d.dispozitiv_id, cheie: d.cheie, nume: d.nume, pin }))
    if (!actual()) return
    setPin('')
    if (r?.tip === 'refuz') {
      const n = (incercariRef.current.get(d.dispozitiv_id) || 0) + 1
      incercariRef.current.set(d.dispozitiv_id, n)
      setBusy(false)
      return setEroare(n >= PRAG_INCERCARI ? MESAJE.LOGIN_BLOCAT : MESAJE.LOGIN_REFUZ)
    }
    if (r?.tip !== 'ok' || !sesiuneValida(r.date)) { setBusy(false); return setEroare(r?.tip === 'indisponibil' ? MESAJE.INDISPONIBIL : MESAJE.TEMPORAR) }
    // sesiunea GoTrue a contului, DOAR în memoria unui client NOU (niciun client nu e refolosit între intrări)
    const c = creeazaClient()
    incercareRef.current = c
    const esec = () => { abandoneaza(c, true); if (actual()) { setBusy(false); setEroare(MESAJE.TEMPORAR) } }
    let s
    try { s = await c.auth.setSession({ access_token: r.date.access_token, refresh_token: r.date.refresh_token }) } catch { s = { error: { message: 'retea' } } }
    if (!actual()) { abandoneaza(c, true); return }
    const uid = s?.data?.session?.user?.id || null
    if (s?.error || !uid) return esec()
    // tichetul leagă sesiunea de portal (o singură dată); rezultatul necunoscut se lămurește întrebând serverul (L05), nu se repetă orb
    const p = await rpcSigur(c, 'fn_portal_sesiune_porneste', { p_tichet: r.date.tichet })
    if (!actual()) { abandoneaza(c, true); return }
    let e = eroareSesiune(p)
    if (e === null && p?.data?.ok !== true) e = 'necunoscut'
    if (e === 'necunoscut') {
      const st = await rpcSigur(c, 'fn_portal_sesiune_stare')
      if (!actual()) { abandoneaza(c, true); return }
      const e2 = eroareSesiune(st)
      e = e2 === null && st?.data?.ok === true ? null : (e2 === 'invalida' ? 'invalida' : 'necunoscut')
    }
    if (e !== null) return esec()
    incercareRef.current = null
    incercariRef.current.delete(d.dispozitiv_id)
    setBusy(false)
    puneSesiune({ uid, client: c, ...termeneSesiune(tPerete, tMonoton), dispozitiv_id: d.dispozitiv_id, nume: d.nume })
    setStare({ ecran: 'portal', disp: d.dispozitiv_id })
  }

  const scoateNume = () => {
    if (!dispCurent || busy) return
    const ok = typeof window !== 'undefined' && typeof window.confirm === 'function'
      ? window.confirm(`Scoți numele „${dispCurent.nume}” de pe acest telefon? Pentru a intra din nou pe acest telefon va trebui un cod nou de la HR.`) : false
    if (!ok) return
    if (!scoateDispozitiv(storage, dispCurent.dispozitiv_id)) return setEroare(MESAJE.STOCARE)
    const d = reciteste()
    setInfo(null)
    const e = ecranPentru(d.lista)
    mergiLa(e.ecran, e.disp)
  }

  // ── ecranele ──
  const mesaje = (
    <>
      {eroare && <div role="alert" style={T.eroare}>{eroare}</div>}
      {info && <div role="status" style={T.info}>{info}</div>}
    </>
  )

  if (stare.ecran === 'portal' && sesiune) {
    const min = minuteRamaseSesiune(sesiune, acum(), monoton())
    return (
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6, color: G.muted, fontSize: 14 }}>
          <span>{sesiune.nume}</span>
          <span>{`Mai ai ${min} ${min === 1 ? 'minut' : 'minute'}`}</span>
        </div>
        <PortalAngajat key={sesiune.uid + sesiune.termenMonoton} client={sesiune.client} uid={sesiune.uid} onIesire={() => inchide(MESAJE.IESIT)} />
      </div>
    )
  }

  if (stare.ecran === 'lista') {
    return (
      <div>
        <div style={T.titlu}>Cine intră?</div>
        <div style={T.sub}>Alege-ți numele, apoi scrie PIN-ul.</div>
        {mesaje}
        {dispozitive.lista.map(x => (
          <button key={x.dispozitiv_id} style={T.nume} onClick={() => { setInfo(null); mergiLa('pin', x.dispozitiv_id) }}>
            👤 {x.nume}{x.activat_la && <span style={{ display: 'block', fontSize: 13, fontWeight: 400, color: G.muted, marginTop: 4 }}>activat pe {fmtZi(x.activat_la)}</span>}
          </button>
        ))}
        {dispozitive.stricate > 0 && <div style={{ color: G.dim, fontSize: 13, margin: '4px 0 12px' }}>{dispozitive.stricate} {dispozitive.stricate === 1 ? 'intrare veche nu a putut fi citită' : 'intrări vechi nu au putut fi citite'} pe acest telefon.</div>}
        <button style={T.btn2} onClick={() => { setInfo(null); mergiLa('activare') }}>➕ Activează alt angajat pe acest telefon</button>
      </div>
    )
  }

  if (stare.ecran === 'pin' && dispCurent) {
    return (
      <div>
        <div style={T.titlu}>Intră în portal</div>
        <div style={{ ...T.sub, color: G.text, fontSize: 20, fontWeight: 700 }}>{dispCurent.nume}</div>
        {mesaje}
        <div style={T.camp}>
          <label style={T.label} htmlFor="portal-pin">PIN-ul tău (6 cifre)</label>
          <input id="portal-pin" aria-label="PIN-ul tău" type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} disabled={busy}
            onChange={e => setPin(doarCifre(e.target.value))} onKeyDown={e => { if (e.key === 'Enter') intra() }} style={T.pin} />
        </div>
        <button style={{ ...T.btn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={intra}>{busy ? 'Se verifică…' : 'Intră'}</button>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 18, alignItems: 'center' }}>
          {dispozitive.lista.length > 1 && <button style={T.link} disabled={busy} onClick={() => { setInfo(null); mergiLa('lista') }}>Nu ești tu? Alege alt nume</button>}
          <button style={T.link} disabled={busy} onClick={() => { setInfo(null); mergiLa('activare') }}>Activează alt angajat pe acest telefon</button>
          <button style={{ ...T.link, color: G.dim, fontSize: 14 }} disabled={busy} onClick={scoateNume}>Scoate numele meu de pe acest telefon</button>
        </div>
      </div>
    )
  }

  // activare (implicit)
  const areNume = dispozitive.lista.length > 0
  return (
    <div>
      <div style={T.titlu}>Activează portalul</div>
      <div style={T.sub}>{modB ? 'Primești un cod prin SMS pe numărul tău.' : 'Ai nevoie de codul primit de la HR (pe hârtie sau cod QR).'}</div>
      {mesaje}
      <div style={T.camp}>
        <label style={T.label} htmlFor="portal-nume">Numele tău (nume și prenume)</label>
        <input id="portal-nume" aria-label="Numele" autoComplete="off" autoCapitalize="words" spellCheck={false} value={nume} disabled={busy}
          onChange={e => setNume(e.target.value.slice(0, 200))} style={T.input} />
      </div>
      {modB && (
        <div style={T.camp}>
          <label style={T.label} htmlFor="portal-telefon">Numărul tău de mobil</label>
          <input id="portal-telefon" aria-label="Telefon" type="tel" inputMode="tel" autoComplete="off" value={telefon} disabled={busy || smsCerut}
            onChange={e => setTelefon(e.target.value.slice(0, 40))} style={T.input} placeholder="07xx xxx xxx" />
          {!smsCerut && <button style={{ ...T.btn2, marginTop: 10 }} disabled={busy} onClick={cereSms}>Trimite-mi codul prin SMS</button>}
        </div>
      )}
      {(!modB || smsCerut) && (
        <>
          <div style={T.camp}>
            <label style={T.label} htmlFor="portal-cod">{modB ? 'Codul din SMS (6 cifre)' : 'Codul de la HR'}</label>
            <input id="portal-cod" aria-label="Codul" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={cod} disabled={busy}
              inputMode={modB ? 'numeric' : 'text'} onChange={e => setCod(modB ? doarCifre(e.target.value) : formateazaCod(e.target.value))}
              style={{ ...T.input, fontFamily: 'monospace', letterSpacing: 2, fontSize: cod.length > 12 ? 15 : 22 }} placeholder={modB ? '123456' : 'ABCDE-23456'} />
            {codInitial && !modB && <div style={{ color: G.green, fontSize: 14, marginTop: 6 }}>Codul din QR a fost preluat.</div>}
          </div>
          <div style={T.camp}>
            <label style={T.label} htmlFor="portal-pin-nou">Alege un PIN de 6 cifre</label>
            <input id="portal-pin-nou" aria-label="PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pinNou} disabled={busy}
              onChange={e => setPinNou(doarCifre(e.target.value))} style={T.pin} />
          </div>
          <div style={T.camp}>
            <label style={T.label} htmlFor="portal-pin-nou2">Scrie PIN-ul încă o dată</label>
            <input id="portal-pin-nou2" aria-label="PIN din nou" type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pinNou2} disabled={busy}
              onChange={e => setPinNou2(doarCifre(e.target.value))} onKeyDown={e => { if (e.key === 'Enter') activeaza() }} style={T.pin} />
            <div style={{ color: G.muted, fontSize: 14, marginTop: 8, lineHeight: 1.4 }}>Nu folosi data nașterii, cifre la rând sau numărul de telefon. Nu spune PIN-ul nimănui.</div>
          </div>
          <button style={{ ...T.btn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={activeaza}>{busy ? 'Se verifică…' : 'Activează'}</button>
        </>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 18, alignItems: 'center' }}>
        {smsActiv && <button style={T.link} disabled={busy} onClick={() => { setModB(!modB); setSmsCerut(false); setCod(''); setEroare(null); setInfo(null) }}>
          {modB ? 'Am un cod de la HR (hârtie / QR)' : 'Nu ai cod? Primește-l prin SMS'}</button>}
        {areNume && <button style={T.link} disabled={busy} onClick={() => { setInfo(null); const e = ecranPentru(dispozitive.lista); mergiLa(e.ecran, e.disp) }}>
          Am deja PIN pe acest telefon</button>}
      </div>
    </div>
  )
}
