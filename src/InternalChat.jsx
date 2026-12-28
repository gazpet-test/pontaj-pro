// ════════════════════════════════════════════════════════════════════════════
// CHAT INTERN GAZPET ERP — panoul lateral (butonul 💬 din bara de sus, App.jsx)
// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet, PR 1 (mesaje sigure): logica e separată de afișare.
//   - src/chat/chatLogica.js   logica pură (ordine, combinare, cursoare, erori, coadă / ciorne locale) — testată separat
//   - src/chat/chatMotor.js    motorul: lista, conversația (ultimele 50 + „mai vechi”), coada de trimitere cu client_id, Realtime +
//                              reconciliere, citit doar când e vizibil, notificări (fără „fără sunet”), legăturile pozelor reînnoite
//   - src/chat/useMotorChat.js legătura React; src/chat/ChatComponente.jsx + ChatModale.jsx afișarea (comună cu pagina /chat/)
// Acest fișier e doar cadrul panoului: deschis / închis, lista ↔ conversația pe telefon, notificările browserului.
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect, useCallback } from 'react'
import { useMotorChat, usePrezenta } from './chat/useMotorChat.js'
import { ListaConversatii, CorpConversatie, PALETA_INCHISA } from './chat/ChatComponente.jsx'
import { AdminChatModal, NewChatModal, ParticipantiModal } from './chat/ChatModale.jsx'
import { legaturaChat } from './chat/chatHost.js'
import { useZonaVizibila, stilZona } from './chat/zonaVizibila.js'

const G = PALETA_INCHISA

export default function InternalChat({ profile }) {
  const currentUserId = profile?.id
  const { motor, st } = useMotorChat(currentUserId)
  const onlineIds = usePrezenta(currentUserId)
  const [open, setOpen] = useState(false)
  const [activeChatId, setActiveChatId] = useState(null)
  // notificările paginii ERP deschise (ca până acum, dacă browserul le-a permis deja); cele cu aplicația închisă se pornesc din Chat Web
  const [notifyEnabled] = useState(() => typeof Notification !== 'undefined' && Notification.permission === 'granted')
  // Mobil: chat pe tot ecranul ca WhatsApp — listă → conversație cu ← înapoi
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 720)
  const [mobilePane, setMobilePane] = useState('list')  // 'list' | 'conv'
  const zona = useZonaVizibila(open && isMobile)   // telefon: panoul stă deasupra tastaturii
  const [showAdminModal, setShowAdminModal] = useState(false)
  const [participanti, setParticipanti] = useState(false)
  const inchideParticipanti = useCallback(() => setParticipanti(false), [])
  useEffect(() => { setParticipanti(false) }, [open, activeChatId, mobilePane])   // panou închis / altă conversație / înapoi la listă: fereastra se închide
  const [showNewChatModal, setShowNewChatModal] = useState(false)

  // pe calculator se alege singur primul chat (ca până acum); pe telefon rămâne lista
  useEffect(() => {
    if (activeChatId == null && st.chats.length) setActiveChatId(st.chats[0].id)
  }, [st.chats, activeChatId])

  // conversația se încarcă doar cu panoul deschis
  useEffect(() => {
    if (motor && open && activeChatId != null) motor.deschideConversatie(activeChatId)
  }, [motor, open, activeChatId])

  // „citit” doar când conversația e chiar pe ecran (panoul deschis și, pe telefon, ecranul conversației — nu lista)
  const conversatieVizibila = open && activeChatId != null && (!isMobile || mobilePane === 'conv')
  useEffect(() => { motor?.seteazaVizibil(conversatieVizibila) }, [motor, conversatieVizibila])

  // notificările browserului (doar cât pagina e deschisă); motorul decide dacă e cazul („fără sunet”, conversația deja pe ecran)
  useEffect(() => {
    if (!motor) return undefined
    return motor.laEveniment(ev => {
      if (ev.tip !== 'notificare' || !notifyEnabled || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
      if (document.hasFocus()) return
      try {
        const n = new Notification(ev.titlu, { body: ev.corp, icon: '/icon-192.png', tag: 'gazpet-chat-' + ev.mesajId, silent: false })
        n.onclick = () => { window.focus(); setOpen(true); setActiveChatId(ev.chatId); setMobilePane('conv'); n.close() }
        setTimeout(() => n.close(), 8000)
      } catch (e) { console.warn('Notification error:', e) }
    })
  }, [motor, notifyEnabled])

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 720)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  useEffect(() => { if (open && isMobile) setMobilePane('list') }, [open, isMobile])

  // butonul din bara de sus (App.jsx) comunică prin evenimente
  useEffect(() => {
    const toggleHandler = (e) => {
      if (e.detail && typeof e.detail.open === 'boolean') setOpen(e.detail.open)
      else setOpen(o => !o)
    }
    window.addEventListener('gazpet:chat-toggle', toggleHandler)
    return () => window.removeEventListener('gazpet:chat-toggle', toggleHandler)
  }, [])
  useEffect(() => {
    window.dispatchEvent(new window.CustomEvent('gazpet:chat-unread', { detail: { count: st.totalNecitite } }))
  }, [st.totalNecitite])

  const activeChat = st.chats.find(c => c.id === activeChatId)
  const members = st.membriChatId === activeChatId ? st.membri : []

  if (!currentUserId) return null

  return (
    <>
      {open && (
        <div data-test="panou-chat" style={isMobile ? {
          position: 'fixed', inset: 0, width: '100%', height: '100dvh', background: G.surface, display: 'flex', zIndex: 10001, overflow: 'hidden', ...stilZona(zona),
        } : {
          position: 'fixed', top: 64, right: 12, width: 'min(820px, calc(100vw - 24px))',
          // -180: lasă liber colțul din dreapta-jos (Nenicu + butonul Tichet)
          height: 'calc(100vh - 180px)', background: G.surface, border: `1px solid ${G.border2}`, borderRadius: 14,
          boxShadow: '0 20px 60px rgba(0,0,0,.6)', display: 'flex', zIndex: 9995, overflow: 'hidden',
        }}>
          {/* LISTA — pe mobil e „ecranul listă”, ascuns când e conversația deschisă */}
          <div style={{ width: isMobile ? '100%' : 270, background: G.bg, borderRight: isMobile ? 'none' : `1px solid ${G.border}`,
            display: isMobile && mobilePane !== 'list' ? 'none' : 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '12px 14px', borderBottom: `1px solid ${G.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontSize: 17, fontWeight: 800, color: G.text }}>Chat-uri</div>
              <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                <a href={legaturaChat(window.location)} target="_blank" rel="noopener" title="Deschide Chat Web Gazpet (pe tot ecranul, se poate instala ca aplicație)"
                  style={{ color: G.blue, fontSize: 12, fontWeight: 700, textDecoration: 'none', border: `1px solid ${G.border}`, borderRadius: 6, padding: '4px 7px', whiteSpace: 'nowrap' }}>Chat Web ↗</a>
                {isMobile &&<button onClick={() => setOpen(false)} title="Închide" style={{ background: 'transparent', border: 'none', color: G.muted, fontSize: 24, cursor: 'pointer', lineHeight: 1, padding: '0 4px', order: 9 }}>×</button>}
                <button onClick={() => setShowNewChatModal(true)} title="Chat nou"
                  style={{ background: G.primary + '22', border: `1px solid ${G.primary}55`, color: G.blue, borderRadius: 6, padding: '4px 9px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>➕</button>
                {/* notificările cu aplicația închisă se pornesc DOAR din Chat Web (un singur abonament pe dispozitiv, nu două) */}
                <a href={legaturaChat(window.location) + '?notificari=1'} target="_blank" rel="noopener" data-test="legatura-notificari"
                  title="Pornește notificările în Chat Web (primești mesajele și cu aplicația închisă)" aria-label="Pornește notificările în Chat Web"
                  style={{ color: G.muted, fontSize: 12, textDecoration: 'none', border: `1px solid ${G.border}`, borderRadius: 6, padding: '4px 7px', whiteSpace: 'nowrap' }}>🔔</a>
              </div>
            </div>
            <ListaConversatii st={st} activId={activeChatId} mobil={isMobile} T={G}
              onAlege={id => { setActiveChatId(id); if (isMobile) setMobilePane('conv') }} />
            {isMobile && (
              <button onClick={() => setShowNewChatModal(true)} title="Chat nou"
                style={{ position: 'fixed', right: 18, bottom: 'calc(24px + env(safe-area-inset-bottom))', width: 56, height: 56, borderRadius: 16, border: 'none', cursor: 'pointer',
                  background: G.green, color: '#0D1117', fontSize: 26, fontWeight: 800, boxShadow: '0 6px 20px rgba(0,0,0,.45)', zIndex: 10002 }}>➕</button>
            )}
            <div style={{ padding: 10, borderTop: `1px solid ${G.border}`, fontSize: 12, color: G.dim, textAlign: 'center' }}>
              {st.chats.length} chat-uri · Tu: <span style={{ color: G.text, fontWeight: 600 }}>{profile.name?.split(' ').slice(-1)[0] || 'User'}</span>
            </div>
          </div>

          {/* CONVERSAȚIA — pe mobil e „ecranul conversație”, ascuns când e lista */}
          <div style={{ flex: 1, display: isMobile && mobilePane !== 'conv' ? 'none' : 'flex', flexDirection: 'column', minWidth: 0 }}>
            {activeChat ? (
              <>
                <div style={{ padding: isMobile ? '10px 12px' : '12px 18px', borderBottom: `1px solid ${G.border}`, display: 'flex', alignItems: 'center', gap: 12, background: `linear-gradient(135deg, ${G.primary}10, ${G.purple}10)` }}>
                  {isMobile && <button onClick={() => setMobilePane('list')} title="Înapoi la conversații" style={{ background: 'transparent', border: 'none', color: G.text, fontSize: 24, cursor: 'pointer', lineHeight: 1, padding: '0 4px', flexShrink: 0 }}>←</button>}
                  <button type="button" onClick={() => { setParticipanti(true); motor?.reincarcaMembri() }} title="Vezi participanții" aria-label={`Participanți: ${activeChat.name}`}
                    style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 12, background: 'transparent', border: 'none', padding: 0, textAlign: 'left', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
                  <div style={{ width: 46, height: 46, borderRadius: '50%', background: activeChat.is_general ? G.primary : G.purple + '44', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, flexShrink: 0 }}>{activeChat.avatar_emoji || '💬'}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 19, fontWeight: 800, color: G.text }}>{activeChat.name}</div>
                    <div style={{ fontSize: 13, color: G.muted, marginTop: 2 }}>
                      {activeChat.total_members} membri · {members.filter(m => m.member_role === 'admin').length} admini
                      <span style={{ color: G.green, marginLeft: 6 }}>· ● {members.filter(m => onlineIds.has(m.user_id)).length} online</span>
                      {activeChat.my_role === 'admin' && <span style={{ color: G.yellow, marginLeft: 6 }}>· Tu ești ADMIN 👑</span>}
                    </div>
                  </div>
                  </button>
                  {activeChat.my_role === 'admin' && (
                    <button title="Setări membri & admini" onClick={() => setShowAdminModal(true)}
                      style={{ background: 'transparent', border: `1px solid ${G.border}`, color: G.muted, borderRadius: 6, padding: '6px 9px', fontSize: 14, cursor: 'pointer' }}>⚙️</button>
                  )}
                  <button onClick={() => setOpen(false)} title="Închide" style={{ background: 'transparent', border: 'none', color: G.muted, fontSize: 26, cursor: 'pointer', lineHeight: 1, padding: 0, width: 30 }}>×</button>
                </div>
                <CorpConversatie motor={motor} st={st} uid={currentUserId} T={G} mobil={isMobile}
                  inGrup={!!activeChat.is_general || (activeChat.total_members || 0) > 2} />
              </>
            ) : (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: G.muted, fontSize: 14, padding: 40, textAlign: 'center' }}>
                Selectează un chat din stânga
              </div>
            )}
          </div>
        </div>
      )}

      {participanti && open && activeChat && (
        <ParticipantiModal chat={activeChat} membri={members} eroare={st.membriEroare} uid={currentUserId} onlineIds={onlineIds} onInchide={inchideParticipanti}
          onReincearca={() => motor?.reincarcaMembri()}
          onModifica={activeChat.my_role === 'admin' ? () => { setParticipanti(false); setShowAdminModal(true) } : null} />
      )}
      {showAdminModal && activeChat && (
        <AdminChatModal chat={activeChat} members={members} currentUserId={currentUserId}
          onClose={() => setShowAdminModal(false)}
          onUpdate={() => { motor?.reincarcaMembri(); motor?.incarcaChats() }} />
      )}
      {showNewChatModal && (
        <NewChatModal motor={motor} onClose={() => setShowNewChatModal(false)}
          onCreated={(newChatId) => { setShowNewChatModal(false); setActiveChatId(newChatId); if (isMobile) setMobilePane('conv') }} />
      )}
    </>
  )
}
