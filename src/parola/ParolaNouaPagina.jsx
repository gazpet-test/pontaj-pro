// ════════════════════════════════════════════════════════════════════════════
// /parola-noua: pagina din linkul „Am uitat parola” (aceeași pentru ERP și Chat Web Gazpet). Fără cont ERP, fără Layout.
//   1. linkul (preluat din adresă de parolaPreluareTimpurie.js, înaintea clienților Supabase și a Sentry) se verifică DOAR la „Continuă”;
//   2. sesiunea de recuperare stă în memoria paginii (clientRecuperare.js): nu deschide ERP-ul sau chat-ul (reîncărcare, altă filă, înapoi);
//   3. parola nouă de 2 ori, minim 8 (regulile „Schimbă parola”); după salvare: ieșire de pe toate dispozitivele și înapoi la intrare.
// Conturile de portal (PIN) nu primesc parolă de aici; conturile dezactivate rămân dezactivate (le refuză serverul la verificare).
// Tema: deschisă / închisă, ca în Chat Web (aceeași alegere păstrată pe dispozitiv).
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef } from 'react'
import { useTema } from '../chat/chatTema.jsx'
import AmUitatParola from './AmUitatParola.jsx'
import { creeazaClientRecuperare } from './clientRecuperare.js'
import {
  MESAJE, recuperarePreluata, cerereDinChat, uitaRecuperarea, clasificaVerificare, mesajVerificare,
  valideazaParolaNoua, clasificaSalvare, esteContTeren, adresaIntrareDupa,
  scoateNotificarile,
} from './parolaLogica.js'

const navigheazaImplicit = url => { window.location.replace(url) }

export default function ParolaNouaPagina({ client = null, clientPrincipal = null, preluare = recuperarePreluata(), dinChat = cerereDinChat(), navigheaza = navigheazaImplicit }) {
  const { tema, T, comuta } = useTema()
  const [etapa, setEtapa] = useState(() => (!preluare ? 'fara_link' : preluare.tip === 'eroare' ? 'eroare_link' : 'confirma'))
  const [mesaj, setMesaj] = useState(() => (!preluare ? MESAJE.FARA_LINK : preluare.tip === 'eroare' ? MESAJE.LINK_EXPIRAT : ''))
  const [lucreaza, setLucreaza] = useState(false)
  const [email, setEmail] = useState('')
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const [arata, setArata] = useState(false)
  const [eroare, setEroare] = useState('')
  const clientRef = useRef(client)
  const sesiuneRef = useRef(null)        // utilizatorul recuperat (doar în memorie)
  const salvatRef = useRef(false)
  // operația în curs pe clientul recuperării ('verificare' | 'salvare' | null). Jakarinos r1 P1-3: „Renunță” / plecarea de pe pagină NU pot
  // închide sesiunea cât o salvare e în zbor (ieșirea locală ar consuma sesiunea înaintea ieșirii globale, care atunci nu mai pleacă)
  const operatieRef = useRef(null)
  const necunoscutaRef = useRef(null)    // parola unei încercări fără răspuns (L05)
  const viu = useRef(true)
  const linkRef = useRef(preluare)
  const rc = () => { if (!clientRef.current) clientRef.current = creeazaClientRecuperare(); return clientRef.current }

  useEffect(() => {
    viu.current = true
    return () => {
      viu.current = false
      // pagina părăsită cu sesiunea de recuperare încă deschisă (fără parolă salvată): o închidem (doar ea, doar aici)
      if (sesiuneRef.current && !salvatRef.current && operatieRef.current !== 'salvare') { try { Promise.resolve(rc().auth.signOut({ scope: 'local' })).catch(() => {}) } catch { /* nimic */ } }
    }
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  const laIntrare = () => navigheaza(dinChat ? '/chat/' : '/login')

  const continua = async () => {
    const link = linkRef.current
    if (operatieRef.current || !link || link.tip === 'eroare') return
    operatieRef.current = 'verificare'
    setLucreaza(true); setMesaj('')
    let r = null, ex = null
    try {
      r = link.tip === 'cod'
        ? await rc().auth.verifyOtp({ token_hash: link.tokenHash, type: 'recovery' })
        : await rc().auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken })
    } catch (x) { ex = x || new Error('necunoscut') }
    operatieRef.current = null
    if (!viu.current) {
      // pagina a fost părăsită în timpul verificării: o sesiune apărută între timp se închide (doar ea)
      if (r?.data?.session) { try { Promise.resolve(rc().auth.signOut({ scope: 'local' })).catch(() => {}) } catch { /* nimic */ } }
      return
    }
    setLucreaza(false)
    const c = clasificaVerificare(r?.error, ex)
    const user = r?.data?.user || r?.data?.session?.user || null
    if (c === 'retea') { setMesaj(MESAJE.VERIFICARE_RETEA); return }   // linkul rămâne în memorie: se poate reîncerca
    linkRef.current = null; uitaRecuperarea()
    if (c || !user || !r?.data?.session) { setEtapa(c === 'inactiv' ? 'blocat' : 'eroare_link'); setMesaj(mesajVerificare(c || 'altul')); return }
    sesiuneRef.current = user
    if (esteContTeren(user)) {
      try { await rc().auth.signOut({ scope: 'local' }) } catch { /* sesiunea din memorie dispare oricum la plecare */ }
      sesiuneRef.current = null
      if (viu.current) { setEtapa('blocat'); setMesaj(MESAJE.CONT_PIN) }
      return
    }
    setEmail(user.email || '')
    setEtapa('parola')
  }

  const salveaza = async e => {
    e?.preventDefault?.()
    if (operatieRef.current || salvatRef.current) return
    const v = valideazaParolaNoua(p1, p2)
    if (v) { setEroare(v); return }
    operatieRef.current = 'salvare'
    const parola = p1, uidCont = sesiuneRef.current?.id
    setEroare(''); setLucreaza(true)
    let r = null, ex = null
    try { r = await rc().auth.updateUser({ password: parola }) } catch (x) { ex = x || new Error('necunoscut') }
    const s = clasificaSalvare(r, ex, { parolaNecunoscuta: necunoscutaRef.current, parola })
    if (s.stare !== 'ok') {
      // rezultat necunoscut = parola poate fi schimbată deja: notificările se scot și acum, indiferent dacă omul mai încearcă sau renunță
      if (s.stare === 'necunoscut') { necunoscutaRef.current = parola; await scoateNotificarile(rc(), uidCont) }
      operatieRef.current = null
      if (!viu.current) {
        // pagina a fost părăsită cât se salva: curățarea amânată de la demontare se face acum (Jakarinos r2 P2-3).
        // Refuz / link expirat = parola NU s-a schimbat → închidem doar sesiunea de recuperare.
        // Rezultat necunoscut = parola poate fi schimbată și nu mai există ecran pentru reîncercare → ieșire globală (ca la succes),
        // iar dacă nici ea nu are răspuns, măcar cea locală.
        sesiuneRef.current = null
        if (s.stare === 'necunoscut') {
          let iesit = false
          try { const o = await rc().auth.signOut({ scope: 'global' }); iesit = !o?.error } catch { iesit = false }
          if (!iesit) { try { await rc().auth.signOut({ scope: 'local' }) } catch { /* nimic */ } }
        } else {
          try { await rc().auth.signOut({ scope: 'local' }) } catch { /* nimic */ }
        }
        return
      }
      if (s.stare === 'expirat') { sesiuneRef.current = null; setEtapa('eroare_link'); setMesaj(s.mesaj) } else setEroare(s.mesaj)
      setLucreaza(false)
      return
    }
    // parola e schimbată: ies toate dispozitivele (inclusiv sesiunea de recuperare); o reîncercare dacă prima nu are răspuns.
    // Se face și dacă pagina a fost între timp demontată (operatieRef rămâne 'salvare': nimic nu mai poate închide sesiunea înainte).
    salvatRef.current = true
    await scoateNotificarile(rc(), uidCont)   // cât sesiunea de recuperare mai e valabilă
    let iesireGlobala = false
    for (let i = 0; i < 2 && !iesireGlobala; i++) {
      try { const o = await rc().auth.signOut({ scope: 'global' }); iesireGlobala = !o?.error } catch { iesireGlobala = false }
    }
    // pe acest dispozitiv, dacă ERP-ul / chat-ul era deschis pe ACELAȘI cont, iese și el (sesiunea lui a fost oricum închisă de server)
    try {
      if (clientPrincipal) {
        const { data } = await clientPrincipal.auth.getSession()
        if (data?.session?.user?.id && data.session.user.id === sesiuneRef.current?.id) await clientPrincipal.auth.signOut({ scope: 'local' })
      }
    } catch { /* contul de aici iese oricum când expiră tokenul */ }
    sesiuneRef.current = null
    if (viu.current) navigheaza(adresaIntrareDupa({ dinChat, iesireGlobala }))
  }

  const renunta = async () => {
    if (operatieRef.current || salvatRef.current) return   // salvare / verificare în zbor: „Renunță” e și dezactivat
    if (sesiuneRef.current) { try { await rc().auth.signOut({ scope: 'local' }) } catch { /* nimic */ } sesiuneRef.current = null }
    laIntrare()
  }

  const C = T
  const camp = { width: '100%', boxSizing: 'border-box', background: T.caseta, border: `1px solid ${T.border2}`, color: T.text, borderRadius: 10, padding: '11px 14px', fontSize: 15, fontFamily: 'inherit', outline: 'none' }
  const btnP = { width: '100%', background: T.accent, color: T.accentText, border: 'none', borderRadius: 10, padding: '11px 14px', fontSize: 15, fontWeight: 700, cursor: lucreaza ? 'default' : 'pointer', opacity: lucreaza ? 0.6 : 1, fontFamily: 'inherit' }
  const btnText = { display: 'block', margin: '14px auto 0', background: 'transparent', border: 'none', color: T.accent, fontSize: 13.5, cursor: 'pointer', fontFamily: 'inherit', padding: 6 }
  const lbl = { display: 'block', fontSize: 12.5, color: T.muted, marginBottom: 5 }

  return (
    <div data-test="parola-noua" data-tema={tema} style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: T.bg, padding: 16, boxSizing: 'border-box', fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" }}>
      <div style={{ background: T.surface, border: `1px solid ${T.border}`, borderRadius: 14, padding: '26px 22px', width: '100%', maxWidth: 400, boxSizing: 'border-box', boxShadow: '0 10px 40px rgba(0,0,0,.18)', position: 'relative' }}>
        <button type="button" onClick={comuta} aria-label={tema === 'inchisa' ? 'Temă deschisă' : 'Temă închisă'} title={tema === 'inchisa' ? 'Temă deschisă' : 'Temă închisă'}
          style={{ position: 'absolute', top: 10, right: 10, background: 'transparent', border: 'none', fontSize: 18, cursor: 'pointer', padding: 6, color: T.muted }}>{tema === 'inchisa' ? '☀️' : '🌙'}</button>
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: '3px', color: T.text }}><span style={{ color: T.accent }}>GAZPET</span><span style={{ color: T.muted, fontWeight: 300, margin: '0 6px' }}>|</span>INSTAL</div>
          <div style={{ fontSize: 12.5, color: T.muted, marginTop: 6 }}>Parolă nouă</div>
        </div>

        {etapa === 'confirma' && (
          <div data-test="etapa-confirma">
            <div style={{ fontSize: 17, fontWeight: 800, color: T.text, marginBottom: 6 }}>Alege o parolă nouă</div>
            <div style={{ fontSize: 13.5, color: T.muted, marginBottom: 16, lineHeight: 1.45 }}>Apasă „Continuă” ca să alegi parola nouă a contului tău.</div>
            {mesaj && <div role="alert" style={{ color: T.red, fontSize: 13, marginBottom: 12, lineHeight: 1.45 }}>⚠ {mesaj}</div>}
            <button type="button" onClick={continua} disabled={lucreaza} data-test="continua" style={btnP}>{lucreaza ? 'Se verifică…' : 'Continuă'}</button>
            <button type="button" onClick={() => { if (!operatieRef.current) laIntrare() }} disabled={lucreaza} style={{ ...btnText, opacity: lucreaza ? 0.5 : 1 }}>← Înapoi la intrare</button>
          </div>
        )}

        {etapa === 'parola' && (
          <form onSubmit={salveaza} data-test="etapa-parola" noValidate>
            <div style={{ fontSize: 17, fontWeight: 800, color: T.text, marginBottom: 6 }}>Parola nouă</div>
            {email && <div style={{ fontSize: 13, color: T.muted, marginBottom: 14, wordBreak: 'break-all' }}>Contul: <b style={{ color: T.text }}>{email}</b></div>}
            <input type="email" autoComplete="username" value={email} readOnly tabIndex={-1} aria-hidden="true" style={{ display: 'none' }} />
            <label htmlFor="parola-noua-1" style={lbl}>Parola nouă (minim 8 caractere)</label>
            <input id="parola-noua-1" type={arata ? 'text' : 'password'} autoComplete="new-password" value={p1} onChange={e => setP1(e.target.value)} autoFocus style={{ ...camp, marginBottom: 12 }} />
            <label htmlFor="parola-noua-2" style={lbl}>Scrie din nou parola nouă</label>
            <input id="parola-noua-2" type={arata ? 'text' : 'password'} autoComplete="new-password" value={p2} onChange={e => setP2(e.target.value)} style={{ ...camp, marginBottom: 10 }} />
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: T.muted, marginBottom: 14, cursor: 'pointer' }}>
              <input type="checkbox" checked={arata} onChange={e => setArata(e.target.checked)} data-test="arata-parola" style={{ width: 18, height: 18 }} /> Arată parola
            </label>
            {eroare && <div role="alert" data-test="eroare-parola" style={{ color: T.red, fontSize: 13, marginBottom: 12, lineHeight: 1.45 }}>⚠ {eroare}</div>}
            <button type="submit" disabled={lucreaza} data-test="salveaza" style={btnP}>{lucreaza ? 'Se salvează…' : 'Salvează parola'}</button>
            <button type="button" onClick={renunta} disabled={lucreaza} data-test="renunta" style={{ ...btnText, opacity: lucreaza ? 0.5 : 1, cursor: lucreaza ? 'default' : 'pointer' }}>Renunță</button>
          </form>
        )}

        {(etapa === 'fara_link' || etapa === 'eroare_link') && (
          <div data-test={`etapa-${etapa}`}>
            <div role={etapa === 'eroare_link' ? 'alert' : 'status'} style={{ fontSize: 13.5, color: etapa === 'eroare_link' ? T.red : T.text, marginBottom: 18, lineHeight: 1.45 }}>{etapa === 'eroare_link' ? '⚠ ' : ''}{mesaj}</div>
            <AmUitatParola culori={C} client={client} dinChat={dinChat} onInapoi={laIntrare} titlu="Trimite alt link" />
          </div>
        )}

        {etapa === 'blocat' && (
          <div data-test="etapa-blocat">
            <div role="alert" style={{ fontSize: 13.5, color: T.red, marginBottom: 16, lineHeight: 1.45 }}>⚠ {mesaj}</div>
            <button type="button" onClick={laIntrare} style={btnP}>Înapoi la intrare</button>
          </div>
        )}
      </div>
    </div>
  )
}
