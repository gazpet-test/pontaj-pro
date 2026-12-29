// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: sesiunea (același cont ca ERP-ul, același client Supabase) și intrarea în cont.
// La ieșire: aceleași reguli ca în ERP (src/chat/chatSesiune.js: coada de netrimise e a contului, omul confirmă; logoutProtejat păstrează
// verificarea cozilor Izometrie de pe același dispozitiv).
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect, useCallback } from 'react'
import { supabase as clientImplicit } from '../lib/supabase.js'
import { logoutProtejat } from '../lib/izoLogoutBrowser.js'
import { laEvenimentAuthChat, confirmaIesireChat } from './chatSesiune.js'
import { dezleaga, dezleagaLocal, mediu as mediuImplicit } from './chatPush.js'
import { useTema, Marca } from './chatTema.jsx'
import ChatWebPagina from './ChatWebPagina.jsx'
import { useLocation, useNavigate } from 'react-router-dom'
import AmUitatParola, { LegaturaAmUitat, MesajParolaSchimbata } from '../parola/AmUitatParola.jsx'
import { mesajDupaSchimbare } from '../parola/parolaLogica.js'
import { marcheazaCont, stergeMarcajCont, stergeToatePartajarile, numaraExpedieri } from './chatPartajare.js'

function Intrare({ T, client, clientRecuperare }) {
  const [email, setEmail] = useState('')
  const [parola, setParola] = useState('')
  const [lucreaza, setLucreaza] = useState(false)
  const [eroare, setEroare] = useState('')
  // „Am uitat parola”: cererea linkului în aceeași casetă (pagina parolei noi e /parola-noua, comună cu ERP-ul; întoarcerea vine aici)
  const [uitat, setUitat] = useState(false)
  const loc = useLocation()
  const nav = useNavigate()
  const [mesajParola] = useState(() => mesajDupaSchimbare(loc.search))
  useEffect(() => { if (mesajParola) nav(loc.pathname, { replace: true }) }, [mesajParola])  // eslint-disable-line react-hooks/exhaustive-deps
  const intra = async e => {
    e.preventDefault()
    setLucreaza(true); setEroare('')
    try {
      const { error } = await client.auth.signInWithPassword({ email, password: parola })
      if (error) setEroare(typeof navigator !== 'undefined' && navigator.onLine === false ? 'Fără internet: încearcă din nou când revine.' : 'Email sau parolă incorectă')
    } catch { setEroare('Conectarea nu a reușit. Încearcă din nou.') }
    setLucreaza(false)
  }
  const camp = { width: '100%', boxSizing: 'border-box', background: T.caseta, border: `1px solid ${T.border2}`, color: T.text, borderRadius: 10, padding: '11px 14px', fontSize: 15, fontFamily: 'inherit', outline: 'none' }
  const caseta = { background: T.surface, border: `1px solid ${T.border}`, borderRadius: 14, padding: 30, width: '100%', maxWidth: 380, boxShadow: '0 10px 40px rgba(0,0,0,.18)' }
  if (uitat) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: T.bg, padding: 16, boxSizing: 'border-box' }}>
        <div style={{ ...caseta, boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 22 }}><Marca T={T} mare /></div>
          <AmUitatParola culori={T} client={clientRecuperare} emailInitial={email} dinChat onInapoi={() => setUitat(false)} />
        </div>
      </div>
    )
  }
  return (
    <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: T.bg, padding: 16, boxSizing: 'border-box' }}>
      <form onSubmit={intra} style={caseta}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 22 }}><Marca T={T} mare /></div>
        <MesajParolaSchimbata culori={T} text={mesajParola} />
        {loc.pathname === '/partajare' && <div role="status" data-test="partajare-intra" style={{ fontSize: 13, color: T.text, background: T.selectat, borderRadius: 8, padding: '8px 10px', marginBottom: 14 }}>Intră în cont ca să trimiți ce ai partajat.</div>}
        <label style={{ display: 'block', fontSize: 12.5, color: T.muted, marginBottom: 5 }} htmlFor="chat-email">Email</label>
        <input id="chat-email" type="email" autoComplete="username" required autoFocus value={email} onChange={e => setEmail(e.target.value)} placeholder="email@gazpet.ro" style={{ ...camp, marginBottom: 12 }} />
        <label style={{ display: 'block', fontSize: 12.5, color: T.muted, marginBottom: 5 }} htmlFor="chat-parola">Parolă</label>
        <input id="chat-parola" type="password" autoComplete="current-password" required value={parola} onChange={e => setParola(e.target.value)} placeholder="••••••••" style={{ ...camp, marginBottom: 16 }} />
        {eroare && <div role="alert" style={{ color: T.red, fontSize: 13, marginBottom: 12 }}>⚠ {eroare}</div>}
        <button type="submit" disabled={lucreaza} style={{ width: '100%', background: T.accent, color: T.accentText, border: 'none', borderRadius: 10, padding: '11px 14px', fontSize: 15, fontWeight: 700, cursor: lucreaza ? 'default' : 'pointer', fontFamily: 'inherit' }}>
          {lucreaza ? 'Se conectează…' : 'Intră în chat'}
        </button>
        <LegaturaAmUitat culori={T} onClick={() => setUitat(true)} />
        <div style={{ textAlign: 'center', marginTop: 14, fontSize: 12, color: T.dim }}>Același cont ca în ERP-ul Gazpet.</div>
      </form>
    </div>
  )
}

export default function ChatWebApp({ client = clientImplicit, mediuPush = null, clientRecuperare = null }) {
  const { tema, T, comuta } = useTema()
  const [session, setSession] = useState(undefined)
  const [nume, setNume] = useState('')
  const [mPush] = useState(() => mediuPush || mediuImplicit())
  useEffect(() => {
    let viu = true
    client.auth.getSession().then(({ data }) => { if (viu) setSession(s => (s === undefined ? data?.session ?? null : s)) }, () => { if (viu) setSession(s => (s === undefined ? null : s)) })
    const { data: { subscription } } = client.auth.onAuthStateChange((ev, s) => {
      laEvenimentAuthChat(ev, s)
      // sesiunea s-a încheiat (și fără butonul „Ieși”: altă filă, sesiune expirată): abonamentul push al browserului se anulează local,
      // iar ce s-a partajat din telefon și n-a fost trimis se șterge (alt cont nu-l vede)
      if (ev === 'SIGNED_OUT') { dezleagaLocal(mPush); stergeToatePartajarile() }
      if (viu) setSession(s ?? null)
    })
    return () => { viu = false; subscription.unsubscribe() }
  }, [client, mPush])
  const uid = session?.user?.id || null
  // „Partajare”: service worker-ul notează în depozit contul logat (marcajul de aici); fără cont logat, marcajul nu rămâne de la altcineva
  useEffect(() => {
    if (uid) marcheazaCont(uid)
    else if (session === null) stergeMarcajCont()
  }, [uid, session])
  // numele omului (doar pentru afișare); lipsa lui nu blochează nimic
  useEffect(() => {
    let viu = true
    setNume('')
    if (!uid) return undefined
    Promise.resolve(client.from('profiles').select('id, name').eq('id', uid).maybeSingle())
      .then(({ data }) => { if (viu && data?.id === uid) setNume(data.name || '') }, () => {})
    return () => { viu = false }
  }, [uid, client])
  const iesire = useCallback(async () => {
    // ce s-a partajat din telefon, cu Trimite apăsat, dar neconfirmat de server se șterge la ieșire: intră în aceeași întrebare
    const partajari = await numaraExpedieri(uid)
    if (!confirmaIesireChat(uid, undefined, undefined, partajari)) return undefined
    // notificările push se dezleagă ÎNAINTEA signOut (ștergerea rândului cere încă sesiunea); fără rețea, abonamentul se anulează local
    return logoutProtejat(uid, async () => { await dezleaga({ client }, mPush); return client.auth.signOut() })
  }, [uid, client, mPush])

  if (session === undefined) return <div style={{ minHeight: '100dvh', background: T.bg, color: T.muted, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Se încarcă…</div>
  if (!uid) return <Intrare T={T} client={client} clientRecuperare={clientRecuperare} />
  return <ChatWebPagina key={uid} uid={uid} nume={nume} T={T} tema={tema} comutaTema={comuta} onIesire={iesire} client={client} mediuPush={mPush} />
}
