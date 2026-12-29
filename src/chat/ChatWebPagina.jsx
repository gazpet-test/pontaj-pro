// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: pagina pe tot ecranul (/chat/ și /chat/c/<id>), fără meniurile ERP.
// Așezare ca la WhatsApp Web (obiceiuri, nu aspect copiat; identitatea e Gazpet): stânga lista (350–400 px, căutare, necitite),
// dreapta conversația; sub 760 px o singură coloană (lista SAU conversația, cu ← înapoi).
// Același motor (chatMotor.js) și aceleași componente (ChatComponente.jsx) ca panoul din ERP.
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect, useCallback, useRef } from 'react'
import { useMatch, useNavigate, useLocation, Navigate } from 'react-router-dom'
import { useMotorChat, usePrezenta } from './useMotorChat.js'
import { ListaConversatii, CorpConversatie, AvatarChat, Avatar } from './ChatComponente.jsx'
import { AdminChatModal, NewChatModal, ParticipantiModal, MesajNouModal } from './ChatModale.jsx'
import { useInstalare, PasiInstalare, BandaInstalare, MesajGata } from './chatInstalare.jsx'
import { legaturaErp } from './chatHost.js'
import { Marca } from './chatTema.jsx'
import { useZonaVizibila, stilZona } from './zonaVizibila.js'
import { supabase } from '../lib/supabase.js'
import { STARE as STARE_PUSH, mediu as mediuImplicit, etichetaChat, paginaPoateNotifica } from './chatPush.js'
import { usePushChat, PanouNotificari } from './chatPushPanou.jsx'
import PaginaPartajare from './ChatPartajare.jsx'
import { reiaExpedieri, aboneazaExpirari, textExpirata } from './chatPartajare.js'

export const LATIME_MOBIL = 760
export const TITLU = 'Chat Web Gazpet'

/** titlul filei: necititele în față, ca să se vadă și din bara de file */
export const titluFila = necitite => (necitite > 0 ? `(${necitite > 99 ? '99+' : necitite}) ${TITLU}` : TITLU)

/** id-ul din /c/<id>: doar întreg pozitiv; altfel null (conversație inexistentă) */
export function idDinRuta(v) {
  if (v == null || !/^\d{1,15}$/.test(String(v))) return null
  const n = Number(v)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

function useLatime() {
  const [mobil, setMobil] = useState(() => window.innerWidth < LATIME_MOBIL)
  useEffect(() => {
    const f = () => setMobil(window.innerWidth < LATIME_MOBIL)
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [])
  return mobil
}

function ButonIcon({ T, titlu, onClick, children, activ, href }) {
  const st = { background: activ ? T.selectat : 'transparent', border: 'none', color: activ ? T.accent : T.muted, borderRadius: '50%', width: 38, height: 38,
    fontSize: 18, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', flexShrink: 0, fontFamily: 'inherit' }
  if (href) return <a href={href} title={titlu} aria-label={titlu} style={st}>{children}</a>
  return <button type="button" onClick={onClick} title={titlu} aria-label={titlu} style={st}>{children}</button>
}

export default function ChatWebPagina({ uid, nume, T, tema, comutaTema, onIesire, client = supabase, mediuPush = null }) {
  const { motor, st } = useMotorChat(uid, { client })
  const onlineIds = usePrezenta(uid, client)
  const mobil = useLatime()
  const navigate = useNavigate()
  const potrivire = useMatch('/c/:id')
  const peRadacina = useMatch('/')
  const pePartajare = useMatch('/partajare')     // după „Partajare” din telefon (ChatPartajare.jsx)
  const idRuta = potrivire ? idDinRuta(potrivire.params.id) : null
  const chatActiv = idRuta != null ? st.chats.find(c => c.id === idRuta) || null : null
  // conversația cerută nu există (sau omul nu mai e membru): se spune, nu se deschide nimic
  // (lista necitită / în eroare nu dovedește lipsa: atunci rămâne „Se încarcă…” și eroarea listei se vede în stânga)
  const inexistenta = !!potrivire && (idRuta == null || (st.chatsIncarcat && !st.chatsEroare && !chatActiv))
  const idDeschis = chatActiv ? chatActiv.id : null
  const [mPush] = useState(() => mediuPush || mediuImplicit())
  const push = usePushChat({ uid, client, m: mPush, idDeschis, deschide: id => navigate(`/c/${id}`), necitite: st.totalNecitite })
  const [panouPush, setPanouPush] = useState(false)
  const locatie = useLocation()
  const [admin, setAdmin] = useState(false)
  const [participanti, setParticipanti] = useState(false)
  const inchideParticipanti = useCallback(() => setParticipanti(false), [])
  useEffect(() => { setParticipanti(false) }, [idDeschis])   // altă conversație / înapoi la listă: fereastra se închide
  const [chatNou, setChatNou] = useState(false)
  const [mesajNou, setMesajNou] = useState(false)
  const inchideMesajNou = useCallback(() => setMesajNou(false), [])
  const [pasi, setPasi] = useState(false)
  const instalare = useInstalare()
  const zona = useZonaVizibila(mobil)   // telefon: deasupra tastaturii

  // „Partajare”: expedierile începute (Trimite apăsat) și neconfirmate se reiau cu același cont, în conversația aleasă, cu aceleași chei
  // (la pornire, la revenirea internetului și a ferestrei); la 24 de ore elementele netrimise se retrag, depozitul se șterge și omul vede
  // câte nu au fost confirmate (anunțul vine pe motor, și de la expedierea pornită din pagina de alegere)
  const [partajariExpirate, setPartajariExpirate] = useState([])
  useEffect(() => {
    if (!motor) return undefined
    let viu = true
    const dezab = aboneazaExpirari(motor, x => { if (viu) setPartajariExpirate(l => (l.some(y => y.id === x.id) ? l : [...l, x])) })
    const reia = () => { reiaExpedieri({ motor, uid }).catch(() => {}) }
    reia()
    window.addEventListener('online', reia)
    window.addEventListener('focus', reia)
    return () => { viu = false; dezab(); window.removeEventListener('online', reia); window.removeEventListener('focus', reia) }
  }, [motor, uid])

  // motorul deschide doar o conversație care există în listă (răspunsurile întârziate ale celei părăsite le ignoră motorul)
  useEffect(() => { if (motor) motor.deschideConversatie(idDeschis) }, [motor, idDeschis])
  // „citit” doar cu conversația pe ecran (pe pagină: dacă e deschisă, se vede — pe telefon lista e ascunsă atunci)
  useEffect(() => { motor?.seteazaVizibil(idDeschis != null) }, [motor, idDeschis])

  // titlul filei arată necititele
  useEffect(() => { document.title = titluFila(st.totalNecitite) }, [st.totalNecitite])
  useEffect(() => () => { document.title = TITLU }, [])

  // notificările făcute de pagina deschisă (motorul decide dacă e cazul: „fără sunet”, conversația deja pe ecran). Cu notificările
  // push pornite și confirmate pe acest dispozitiv le face DOAR service worker-ul (fără dublură); aceeași etichetă pe conversație oricum.
  const pushActiv = push.stare === STARE_PUSH.PORNIT && !push.neconfirmat
  // starea push a filei, pentru regula notificărilor paginii (citită în momentul afișării, nu la ultima randare)
  const stareFila = useRef({})
  stareFila.current = { stare: push.stare, neconfirmat: push.neconfirmat }
  useEffect(() => {
    if (!motor) return undefined
    return motor.laEveniment(ev => {
      if (ev.tip !== 'notificare' || !paginaPoateNotifica(mPush, uid, stareFila.current)) return
      const N = mPush.Notif
      if (typeof N !== 'function' || N.permission !== 'granted') return
      if (document.hasFocus() && document.visibilityState === 'visible') return
      try {
        const n = new N(ev.titlu, { body: ev.corp, icon: '/chat/icon-192.png', tag: etichetaChat(ev.chatId) })
        n.onclick = () => { window.focus(); navigate(`/c/${ev.chatId}`); n.close() }
        setTimeout(() => n.close(), 8000)
      } catch { /* notificările nu sunt esențiale */ }
    })
  }, [motor, navigate, mPush, uid])
  const deschidePanouPush = () => { setPanouPush(true); push.deschisa() }
  const inchidePanouPush = useCallback(() => setPanouPush(false), [])
  // legătura din ERP („Pornește notificările în Chat Web”) vine cu ?notificari=1: se deschide fereastra (permisiunea doar la apăsare)
  useEffect(() => {
    if (new URLSearchParams(locatie.search).get('notificari') !== '1') return
    setPanouPush(true); push.deschisa()
    navigate({ pathname: locatie.pathname, search: '' }, { replace: true })
  }, [locatie.search]) // eslint-disable-line react-hooks/exhaustive-deps
  const instaleaza = async () => { if (!(instalare.poate && await instalare.instaleaza())) setPasi(true) }
  const inchidePasi = useCallback(() => setPasi(false), [])
  // instalată (appinstalled / acceptată): pașii nu mai au rost, rămâne doar mesajul „Gata”
  useEffect(() => { if (instalare.gata) setPasi(false) }, [instalare.gata])

  if (!potrivire && !peRadacina && !pePartajare) return <Navigate to="/" replace />
  if (pePartajare) {
    return (
      <div data-test="chat-web" data-tema={tema} style={{ height: '100dvh', display: 'flex', background: T.bg, color: T.text, overflow: 'hidden', ...(mobil ? stilZona(zona) : {}) }}>
        {/* o partajare nouă (alt id) = pagină nouă: o trimitere încă în lucru a celei vechi nu mai schimbă ecranul (L24) */}
        <PaginaPartajare key={locatie.search} motor={motor} st={st} uid={uid} T={T} cautare={locatie.search}
          onDeschide={id => navigate(`/c/${id}`, { replace: true })} onInapoi={() => navigate('/', { replace: true })} />
      </div>
    )
  }

  const membri = st.membriChatId === idDeschis ? st.membri : []
  const inGrup = !!chatActiv && (chatActiv.is_general || (chatActiv.total_members || 0) > 2)
  const arataLista = !mobil || !potrivire
  const arataConv = !mobil || !!potrivire
  const legErp = legaturaErp(window.location)

  return (
    <div data-test="chat-web" data-tema={tema} style={{ height: '100dvh', display: 'flex', background: T.bg, color: T.text, overflow: 'hidden', ...(mobil ? stilZona(zona) : {}) }}>
      {/* ─── stânga: lista ─── */}
      {arataLista && (
        <div data-test="coloana-lista" style={{ width: mobil ? '100%' : 'clamp(350px, 30vw, 400px)', flexShrink: 0, display: 'flex', flexDirection: 'column', background: T.fundalLista,
          borderRight: mobil ? 'none' : `1px solid ${T.border}`, minHeight: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '10px 10px 10px 14px', paddingTop: mobil ? 'calc(10px + env(safe-area-inset-top))' : 10, background: T.antet, borderBottom: `1px solid ${T.border}` }}>
            <div style={{ flex: 1, minWidth: 0 }}><Marca T={T} /></div>
            {/* conversația în doi apare DOAR cu etapa 3 aplicată (fn_chat_directe_mele răspunde); înainte, nimic nou pe ecran */}
            {st.et3 === true && <ButonIcon T={T} titlu="Mesaj nou (conversație în doi)" onClick={() => setMesajNou(true)}>✏️</ButonIcon>}
            <ButonIcon T={T} titlu="Chat nou" onClick={() => setChatNou(true)}>➕</ButonIcon>
            <ButonIcon T={T} titlu={pushActiv ? 'Notificări pornite' : 'Notificări'} onClick={deschidePanouPush} activ={pushActiv}>{pushActiv ? '🔔' : '🔕'}</ButonIcon>
            <ButonIcon T={T} titlu={tema === 'inchisa' ? 'Temă deschisă' : 'Temă închisă'} onClick={comutaTema}>{tema === 'inchisa' ? '☀️' : '🌙'}</ButonIcon>
            {!instalare.instalata && <ButonIcon T={T} titlu="Instalează pe calculator / telefon" onClick={instaleaza}>📲</ButonIcon>}
          </div>
          {partajariExpirate.map(x => (
            <div key={x.id} role="alert" data-test="partajare-expirata" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '8px 12px', fontSize: 12.5, lineHeight: 1.45, color: T.text, background: T.red + '18', borderBottom: `1px solid ${T.border}` }}>
              <div style={{ flex: 1 }}>{textExpirata({ trimis: x.trimis, numeChat: st.chats.find(c => c.id === x.chatId)?.name || '', ramase: x.ramase })}</div>
              <button type="button" onClick={() => setPartajariExpirate(l => l.filter(y => y.id !== x.id))}
                style={{ background: 'transparent', border: `1px solid ${T.border2}`, color: T.text, borderRadius: 6, padding: '2px 10px', cursor: 'pointer', fontFamily: 'inherit' }}>Am înțeles</button>
            </div>
          ))}
          <ListaConversatii st={st} activId={idDeschis} mobil={mobil} T={T} onAlege={id => navigate(`/c/${id}`)}
            subCautare={instalare.arataBanda ? <BandaInstalare T={T} onInstaleaza={instaleaza} onAmana={instalare.amana} /> : null} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', paddingBottom: mobil ? 'calc(8px + env(safe-area-inset-bottom))' : 8, borderTop: `1px solid ${T.border}`, background: T.antet }}>
            <Avatar name={nume || '?'} userId={uid} size={30} T={T} />
            <div style={{ flex: 1, minWidth: 0, fontSize: 13, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nume || 'Contul tău'}</div>
            <a href={legErp} title="Deschide ERP-ul Gazpet" style={{ fontSize: 12.5, color: T.accent, textDecoration: 'none', fontWeight: 700, whiteSpace: 'nowrap' }}>ERP ↗</a>
            <button type="button" onClick={onIesire} title="Ieși din cont" aria-label="Ieși din cont"
              style={{ background: 'transparent', border: `1px solid ${T.border2}`, color: T.muted, borderRadius: 8, padding: '4px 10px', fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' }}>Ieși</button>
          </div>
        </div>
      )}

      {/* ─── dreapta: conversația ─── */}
      {arataConv && (
        <div data-test="coloana-conv" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0, background: T.fundalConv }}>
          {chatActiv ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 14px', paddingTop: mobil ? 'calc(8px + env(safe-area-inset-top))' : 8, background: T.antet, borderBottom: `1px solid ${T.border}`, minHeight: 44 }}>
                {mobil && <ButonIcon T={T} titlu="Înapoi la conversații" onClick={() => navigate('/')}>←</ButonIcon>}
                <button type="button" onClick={() => { setParticipanti(true); motor?.reincarcaMembri() }} title="Vezi participanții" aria-label={`Participanți: ${chatActiv.name}`}
                  style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 12, background: 'transparent', border: 'none', padding: 0, textAlign: 'left', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
                <AvatarChat chat={chatActiv} size={40} T={T} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div data-test="antet-nume" style={{ fontSize: 16, fontWeight: 700, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{chatActiv.name}</div>
                  <div style={{ fontSize: 12.5, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {/* în doi: numele CELUILALT e titlul; dedesubt nu se mai repetă lista de membri */}
                    {chatActiv.direct ? (chatActiv.poate_scrie === false ? 'Cont inactiv · doar citire' : 'Conversație în doi')
                      : membri.length ? membri.map(m => m.name).filter(Boolean).join(', ') : `${chatActiv.total_members || 0} membri`}
                    {membri.some(m => m.user_id !== uid && onlineIds.has(m.user_id)) && <span style={{ color: T.green }}> · ● online</span>}
                  </div>
                </div>
                </button>
                {chatActiv.muted && <span title={st.et3 === true ? 'Fără sunet (te anunță doar mențiunile cu @)' : 'Fără sunet'} style={{ color: T.dim }}>🔕</span>}
                {chatActiv.my_role === 'admin' && <ButonIcon T={T} titlu="Membri și admini" onClick={() => setAdmin(true)}>⚙️</ButonIcon>}
              </div>
              <CorpConversatie motor={motor} st={st} uid={uid} T={T} mobil={mobil} inGrup={inGrup} cuLocatie />
            </>
          ) : inexistenta ? (
            <div role="alert" data-test="conv-inexistenta" style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 30, textAlign: 'center' }}>
              <div style={{ fontSize: 40 }}>🔍</div>
              <div style={{ fontSize: 16, color: T.text, fontWeight: 700 }}>Conversația nu există sau nu mai faci parte din ea.</div>
              <button type="button" onClick={() => navigate('/')} style={{ background: T.accent, color: T.accentText, border: 'none', borderRadius: 10, padding: '9px 18px', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Înapoi la conversații</button>
            </div>
          ) : potrivire && st.chatsEroare ? (
            // lista nu s-a putut citi: pe telefon lista (cu eroarea ei) e ascunsă → eroarea, reîncercarea și ieșirea stau aici
            <div role="alert" data-test="lista-eroare" style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 30, textAlign: 'center' }}>
              <div style={{ fontSize: 15, color: T.red }}>Lista conversațiilor nu s-a putut citi: {st.chatsEroare}</div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button type="button" onClick={() => motor?.incarcaChats()} style={{ background: T.accent, color: T.accentText, border: 'none', borderRadius: 10, padding: '9px 18px', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Reîncearcă</button>
                <button type="button" onClick={() => navigate('/')} style={{ background: 'transparent', color: T.text, border: `1px solid ${T.border2}`, borderRadius: 10, padding: '9px 18px', fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>Înapoi la conversații</button>
              </div>
            </div>
          ) : potrivire ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, color: T.muted }}>
              Se încarcă…
              {mobil && <button type="button" onClick={() => navigate('/')} style={{ background: 'transparent', color: T.accent, border: 'none', fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>← Înapoi la conversații</button>}
            </div>
          ) : (
            <div data-test="bun-venit" style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 30, textAlign: 'center', borderBottom: `6px solid ${T.accent}` }}>
              <Marca T={T} mare />
              <div style={{ fontSize: 14, color: T.muted, maxWidth: 420, lineHeight: 1.5 }}>
                Alege o conversație din stânga. Mesajele trimise de aici apar și în panoul de chat din ERP, și invers.
              </div>
              {!instalare.instalata && (
                <button type="button" onClick={instaleaza} style={{ background: 'transparent', color: T.accent, border: `1px solid ${T.accent}`, borderRadius: 20, padding: '8px 18px', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                  📲 Instalează pe calculator / telefon
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {participanti && chatActiv && (
        <ParticipantiModal chat={chatActiv} membri={membri} eroare={st.membriEroare} uid={uid} onlineIds={onlineIds} T={T} onInchide={inchideParticipanti}
          onReincearca={() => motor?.reincarcaMembri()}
          onModifica={chatActiv.my_role === 'admin' && !chatActiv.direct ? () => { setParticipanti(false); setAdmin(true) } : null}
          faraSunet={motor ? { et3: st.et3, onSchimba: v => motor.seteazaFaraSunet(chatActiv.id, v) } : null} />
      )}
      {mesajNou && st.et3 === true && (
        <MesajNouModal motor={motor} directe={st.directe} T={T} onInchide={inchideMesajNou}
          onDeschis={id => { setMesajNou(false); navigate(`/c/${id}`) }} />
      )}
      {admin && chatActiv && (
        <AdminChatModal chat={chatActiv} members={membri} currentUserId={uid} onClose={() => setAdmin(false)}
          onUpdate={() => { motor?.reincarcaMembri(); motor?.incarcaChats() }} />
      )}
      {chatNou && (
        <NewChatModal motor={motor} onClose={() => setChatNou(false)} onCreated={id => { setChatNou(false); navigate(`/c/${id}`) }} />
      )}
      {panouPush && <PanouNotificari T={T} push={push} m={mPush} onInchide={inchidePanouPush} onInstaleaza={() => { setPanouPush(false); setPasi(true) }} />}
      {pasi && <PasiInstalare T={T} onInchide={inchidePasi} />}
      {instalare.gata && <MesajGata T={T} onInchide={instalare.inchideGata} />}
    </div>
  )
}
