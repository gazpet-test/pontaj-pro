// Chat Web Gazpet: ferestrele de administrare (membri + admini) și „Chat nou”, comune panoului din ERP și paginii /chat/.
// AdminChatModal e mutat neschimbat din InternalChat.jsx; NewChatModal creează grupul printr-un singur apel atomic (fn_chat_creeaza,
// creatorul devine admin) prin motor — fără migrarea chat-ului aplicată, motorul folosește calea de azi (două scrieri).
import { useState, useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase.js'
import { Avatar, PALETA_INCHISA } from './ChatComponente.jsx'
import { potrivesteCautarea } from './chatLogica.js'

const G = PALETA_INCHISA

// ════════════════════════════════════════════════════════════════════════════
// MODAL ADMIN: gestionează membri + admini (max 3 admini)
// ════════════════════════════════════════════════════════════════════════════
export function AdminChatModal({ chat, members, currentUserId, onClose, onUpdate }) {
  const [allUsers, setAllUsers] = useState([])
  const [search, setSearch] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [showAdd, setShowAdd] = useState(false)
  
  const adminCount = members.filter(m => m.member_role === 'admin').length
  const memberIds = new Set(members.map(m => m.user_id))
  
  useEffect(() => {
    if (!showAdd) return
    ;(async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, name, email, role')
          .order('name', { ascending: true })
        if (error) throw error
        setAllUsers(data || [])
      } catch (e) {
        console.error('loadAllUsers error:', e)
      }
    })()
  }, [showAdd])
  
  const addMember = async (userId) => {
    setBusyId(userId)
    try {
      const { error } = await supabase
        .from('chat_members')
        .insert({ chat_id: chat.id, user_id: userId, member_role: 'member' })
      if (error) throw error
      onUpdate()
    } catch (e) {
      alert('Eroare: ' + e.message)
    } finally {
      setBusyId(null)
    }
  }
  
  const removeMember = async (userId) => {
    if (userId === currentUserId) {
      if (!confirm('Vrei să PĂRĂSEȘTI chatul?')) return
    } else {
      if (!confirm('Sigur scoți userul din chat?')) return
    }
    setBusyId(userId)
    try {
      const { error } = await supabase
        .from('chat_members')
        .delete()
        .eq('chat_id', chat.id)
        .eq('user_id', userId)
      if (error) throw error
      onUpdate()
      if (userId === currentUserId) onClose()
    } catch (e) {
      alert('Eroare: ' + e.message)
    } finally {
      setBusyId(null)
    }
  }
  
  const toggleAdmin = async (userId, currentRole) => {
    const newRole = currentRole === 'admin' ? 'member' : 'admin'
    if (newRole === 'admin' && adminCount >= 3) {
      alert('⚠️ Max 3 admini per chat. Retrogradează unul mai întâi.')
      return
    }
    if (newRole === 'member' && adminCount <= 1) {
      alert('⚠️ Trebuie să fie minim 1 admin. Promovează pe altcineva mai întâi.')
      return
    }
    setBusyId(userId)
    try {
      const { error } = await supabase
        .from('chat_members')
        .update({ member_role: newRole })
        .eq('chat_id', chat.id)
        .eq('user_id', userId)
      if (error) throw error
      onUpdate()
    } catch (e) {
      alert('Eroare: ' + e.message)
    } finally {
      setBusyId(null)
    }
  }
  
  const filteredUsers = allUsers.filter(u => 
    !memberIds.has(u.id) && 
    (u.name?.toLowerCase().includes(search.toLowerCase()) || u.email?.toLowerCase().includes(search.toLowerCase()))
  )
  
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 10003,   // peste panoul de pe telefon (10001)
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{
        background: G.surface, border: `1px solid ${G.border2}`, borderRadius: 14,
        width: 'min(560px, calc(100vw - 32px))', maxHeight: '85vh',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
        boxShadow: '0 20px 60px rgba(0,0,0,.7)',
      }}>
        <div style={{ padding: '14px 18px', borderBottom: `1px solid ${G.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 800, color: G.text }}>⚙️ Setări „{chat.name}"</div>
            <div style={{ fontSize: 12, color: G.muted, marginTop: 2 }}>
              {members.length} membri · {adminCount}/3 admini
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: G.muted, fontSize: 26, cursor: 'pointer', lineHeight: 1 }}>×</button>
        </div>
        
        <div style={{ flex: 1, overflowY: 'auto', padding: '12px 18px' }}>
          {!showAdd ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div style={{ fontSize: 13, color: G.muted, fontWeight: 700 }}>MEMBRI</div>
                <button onClick={() => setShowAdd(true)} style={{
                  background: G.primary, color: '#fff', border: 'none', borderRadius: 6,
                  padding: '6px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer',
                }}>+ Adaugă membru</button>
              </div>
              
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {members.map(m => {
                  const isAdmin = m.member_role === 'admin'
                  const isMe = m.user_id === currentUserId
                  return (
                    <div key={m.user_id} style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '10px 12px', background: G.bg, border: `1px solid ${G.border}`,
                      borderRadius: 8,
                    }}>
                      <Avatar name={m.name} userId={m.user_id} size={34} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 700, color: G.text }}>
                          {m.name} {isMe && <span style={{ color: G.muted, fontWeight: 400 }}>(tu)</span>}
                        </div>
                        <div style={{ fontSize: 11, color: G.muted, display: 'flex', gap: 8, alignItems: 'center' }}>
                          {isAdmin && <span style={{ color: G.yellow, fontWeight: 700 }}>👑 ADMIN</span>}
                          {m.role && <span>· {m.role}</span>}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 5 }}>
                        <button
                          onClick={() => toggleAdmin(m.user_id, m.member_role)}
                          disabled={busyId === m.user_id}
                          title={isAdmin ? 'Retrogradează la membru' : 'Promovează la admin'}
                          style={{
                            background: isAdmin ? G.yellow + '22' : 'transparent',
                            color: isAdmin ? G.yellow : G.muted,
                            border: `1px solid ${isAdmin ? G.yellow : G.border}`,
                            borderRadius: 6, padding: '5px 9px', fontSize: 13, cursor: 'pointer', fontWeight: 700,
                          }}>
                          {isAdmin ? '⬇️' : '⬆️'}
                        </button>
                        <button
                          onClick={() => removeMember(m.user_id)}
                          disabled={busyId === m.user_id}
                          title={isMe ? 'Părăsește chat' : 'Scoate din chat'}
                          style={{
                            background: G.red + '22', color: G.red,
                            border: `1px solid ${G.red}55`,
                            borderRadius: 6, padding: '5px 9px', fontSize: 13, cursor: 'pointer', fontWeight: 700,
                          }}>
                          {isMe ? '🚪' : '🗑'}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div style={{ fontSize: 13, color: G.muted, fontWeight: 700 }}>ADAUGĂ MEMBRU</div>
                <button onClick={() => setShowAdd(false)} style={{
                  background: 'transparent', color: G.muted, border: `1px solid ${G.border}`,
                  borderRadius: 6, padding: '5px 12px', fontSize: 12, cursor: 'pointer',
                }}>← Înapoi</button>
              </div>
              
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Caută după nume sau email..."
                autoFocus
                style={{
                  width: '100%', background: G.bg, border: `1px solid ${G.border2}`,
                  color: G.text, borderRadius: 8, padding: '10px 14px', fontSize: 14,
                  marginBottom: 10, outline: 'none', boxSizing: 'border-box',
                }}
              />
              
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 400, overflowY: 'auto' }}>
                {filteredUsers.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: 20, color: G.muted, fontSize: 13 }}>
                    {search ? 'Niciun user găsit' : 'Toți userii sunt deja membri'}
                  </div>
                ) : filteredUsers.map(u => (
                  <button
                    key={u.id}
                    onClick={() => addMember(u.id)}
                    disabled={busyId === u.id}
                    style={{
                      background: G.bg, border: `1px solid ${G.border}`, borderRadius: 8,
                      padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 10,
                      cursor: 'pointer', textAlign: 'left',
                    }}
                    onMouseEnter={e => { e.currentTarget.style.background = G.primary + '22' }}
                    onMouseLeave={e => { e.currentTarget.style.background = G.bg }}
                  >
                    <Avatar name={u.name} userId={u.id} size={30} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: G.text }}>{u.name || u.email}</div>
                      <div style={{ fontSize: 10, color: G.muted }}>{u.role || u.email}</div>
                    </div>
                    <span style={{ color: G.green, fontSize: 18 }}>+</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}


// ════════════════════════════════════════════════════════════════════════════
// PARTICIPANȚII: apăsarea pe antetul conversației (oricine e în ea; doar citire). Administratorul are de aici și „Modifică membrii”.
// ════════════════════════════════════════════════════════════════════════════
// faraSunet (opțional) = { et3, onSchimba(v) → Promise<{ ok, motiv }> }: secțiunea „Notificări” a conversației. Textul spune EXACT ce face
// serverul: cu etapa 3 aplicată (migrarea 20270327a) o mențiune „@” trece de „fără sunet”; înainte de ea, „fără sunet” oprește tot.
export const TEXT_FARA_SUNET_ET3 = 'Fără sunet: primești notificare doar când ești menționat cu @.'
export const TEXT_FARA_SUNET_VECHI = 'Fără sunet: nu primești notificări de la această conversație.'
function SectiuneNotificari({ chat, faraSunet, T }) {
  const [lucreaza, setLucreaza] = useState(false)
  const [mesaj, setMesaj] = useState(null)
  const viu = useRef(true)
  useEffect(() => { viu.current = true; return () => { viu.current = false } }, [])
  const activ = chat.muted === true
  const comuta = async () => {
    if (lucreaza) return
    setLucreaza(true); setMesaj(null)
    let r
    try { r = await faraSunet.onSchimba(!activ) } catch { r = { ok: false, motiv: 'Setarea nu s-a salvat. Încearcă din nou.' } }
    if (!viu.current) return
    setLucreaza(false)
    if (!r?.ok) setMesaj(r?.motiv || 'Setarea nu s-a salvat. Încearcă din nou.')
  }
  return (
    <div data-test="notificari-conversatie" style={{ padding: '12px 18px', borderTop: `1px solid ${T.border}` }}>
      <div style={{ fontSize: 12.5, color: T.muted, fontWeight: 700, marginBottom: 8 }}>NOTIFICĂRI</div>
      <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14.5, cursor: lucreaza ? 'default' : 'pointer' }}>
        <input type="checkbox" data-test="fara-sunet" checked={activ} disabled={lucreaza} onChange={comuta} style={{ marginTop: 3, width: 18, height: 18 }} />
        <span>
          🔕 Fără sunet
          <span data-test="text-fara-sunet" style={{ display: 'block', fontSize: 12.5, color: T.muted, marginTop: 2, lineHeight: 1.45 }}>
            {faraSunet.et3 === true ? TEXT_FARA_SUNET_ET3 : TEXT_FARA_SUNET_VECHI}
          </span>
        </span>
      </label>
      {mesaj && <div role="alert" style={{ color: T.red, fontSize: 12.5, marginTop: 6 }}>{mesaj}</div>}
    </div>
  )
}

export function ParticipantiModal({ chat, membri, eroare, uid, onlineIds, T = G, onInchide, onReincearca, onModifica, faraSunet = null }) {
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onInchide() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onInchide])
  // tastatura rămâne în fereastră cât e deschisă; la închidere revine pe antet
  const cutie = useRef(null)
  useEffect(() => {
    const inainte = document.activeElement
    cutie.current?.querySelector('button')?.focus()
    return () => { if (inainte?.isConnected) inainte.focus?.() }
  }, [])
  const tineFocusul = e => {
    if (e.key !== 'Tab') return
    const b = [...(cutie.current?.querySelectorAll('button, input') || [])]
    if (!b.length) return
    const i = b.indexOf(document.activeElement), ultim = b.length - 1
    if (e.shiftKey ? i <= 0 : i === ultim || i < 0) { e.preventDefault(); b[e.shiftKey ? ultim : 0].focus() }
  }
  const lista = [...membri].sort((a, b) =>
    (b.member_role === 'admin') - (a.member_role === 'admin') || String(a.name).localeCompare(String(b.name), 'ro'))
  const buton = { background: T.primary, color: '#fff', border: 'none', borderRadius: 8, padding: '9px 16px', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }
  return (
    <div role="dialog" aria-modal="true" aria-label="Participanți" onClick={onInchide}
      style={{ position: 'fixed', inset: 0, zIndex: 10003, background: 'rgba(5,10,18,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div data-test="participanti" ref={cutie} onKeyDown={tineFocusul} onClick={e => e.stopPropagation()}
        style={{ background: T.surface, color: T.text, border: `1px solid ${T.border2}`, borderRadius: 14, width: '100%', maxWidth: 440, maxHeight: '85vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 10px 40px rgba(0,0,0,.4)', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: `1px solid ${T.border}` }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 800, overflowWrap: 'anywhere' }}>{chat.name}</div>
            {!chat.direct && chat.description && <div style={{ fontSize: 13, color: T.muted, marginTop: 2, overflowWrap: 'anywhere' }}>{chat.description}</div>}
            {/* în doi: participanții sunt ficși (nimeni nu adaugă, nu scoate, nu redenumește) */}
            <div style={{ fontSize: 13, color: T.muted, marginTop: 4 }}>{chat.direct ? 'Conversație în doi' : `${lista.length || chat.total_members || 0} participanți`}</div>
            {chat.direct && chat.poate_scrie === false && <div data-test="direct-inactiv" style={{ fontSize: 13, color: T.yellow, marginTop: 4 }}>Colegul nu mai are cont activ; conversația rămâne de citit.</div>}
          </div>
          <button type="button" onClick={onInchide} aria-label="Închide" style={{ background: 'transparent', border: 'none', color: T.muted, fontSize: 26, lineHeight: 1, padding: 6, cursor: 'pointer' }}>×</button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '6px 18px' }}>
          {eroare && (
            <div role="alert" style={{ padding: '14px 0', color: T.red, fontSize: 14 }}>
              Lista participanților nu s-a putut citi: {eroare}
              <div style={{ marginTop: 10 }}><button type="button" onClick={onReincearca} style={buton}>Reîncearcă</button></div>
            </div>
          )}
          {!eroare && !lista.length && <div style={{ padding: '18px 0', color: T.muted, fontSize: 14 }}>Se încarcă…</div>}
          {lista.map(m => (
            <div key={m.user_id} data-participant={m.user_id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '9px 0' }}>
              <Avatar name={m.name} userId={m.user_id} size={38} T={T} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 600, overflowWrap: 'anywhere' }}>{m.name}{m.user_id === uid && <span style={{ color: T.muted, fontWeight: 400 }}> (tu)</span>}</div>
                {onlineIds?.has(m.user_id) && <div style={{ fontSize: 12.5, color: T.green }}>● online</div>}
              </div>
              {m.member_role === 'admin' && <span style={{ fontSize: 12.5, color: T.yellow, fontWeight: 700, whiteSpace: 'nowrap' }}>Administrator</span>}
            </div>
          ))}
        </div>
        {faraSunet && <SectiuneNotificari chat={chat} faraSunet={faraSunet} T={T} />}
        {onModifica && !chat.direct && <div style={{ padding: '12px 18px', borderTop: `1px solid ${T.border}` }}><button type="button" onClick={onModifica} style={{ ...buton, width: '100%' }}>Modifică membrii</button></div>}
      </div>
    </div>
  )
}


// ════════════════════════════════════════════════════════════════════════════
// MESAJ NOU: conversație în doi cu un coleg (etapa 3, migrarea 20270327a). Lista = profilurile cu nume (motor.colegi), căutare fără
// diacritice; alegerea → motor.deschideDirect (aceeași conversație la dublu clic / din două file: serverul e idempotent). Colegul care
// are deja o conversație cu mine o deschide direct, fără cerere. L24: un răspuns venit după închidere nu mai schimbă nimic.
// ════════════════════════════════════════════════════════════════════════════
export function MesajNouModal({ motor, directe = {}, T = G, onInchide, onDeschis }) {
  const [colegi, setColegi] = useState(null)        // null = se încarcă
  const [eroareLista, setEroareLista] = useState(null)
  const [cauta, setCauta] = useState('')
  const [lucreaza, setLucreaza] = useState(null)    // id-ul colegului în curs de deschidere
  const [eroare, setEroare] = useState(null)
  const viu = useRef(true)
  const gen = useRef(0)
  useEffect(() => { viu.current = true; return () => { viu.current = false } }, [])
  const incarca = async () => {
    if (!motor) return
    const g = ++gen.current
    setEroareLista(null); setColegi(null)
    const r = await motor.colegi()
    if (!viu.current || g !== gen.current) return
    if (r?.ok) setColegi(r.colegi)
    else setEroareLista(r?.motiv || 'Lista colegilor nu s-a putut citi.')
  }
  useEffect(() => { incarca() }, [motor]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onInchide() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onInchide])
  const existente = new Map(Object.entries(directe || {}).map(([cid, d]) => [d.celalalt, Number(cid)]))
  const alege = async c => {
    if (lucreaza) return
    const exista = existente.get(c.id)
    if (exista) { onDeschis(exista); return }
    setLucreaza(c.id); setEroare(null)
    const r = await motor.deschideDirect(c.id)
    if (!viu.current) return
    setLucreaza(null)
    if (r?.ok) onDeschis(r.id)
    else setEroare(r?.motiv || 'Conversația nu s-a putut deschide.')
  }
  const vizibili = (colegi || []).filter(c => potrivesteCautarea(c.nume, cauta))
  return (
    <div role="dialog" aria-modal="true" aria-label="Mesaj nou" onClick={onInchide}
      style={{ position: 'fixed', inset: 0, zIndex: 10003, background: 'rgba(5,10,18,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div data-test="mesaj-nou" onClick={e => e.stopPropagation()}
        style={{ background: T.surface, color: T.text, border: `1px solid ${T.border2}`, borderRadius: 14, width: '100%', maxWidth: 440, maxHeight: '85vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 10px 40px rgba(0,0,0,.4)', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: `1px solid ${T.border}` }}>
          <div style={{ flex: 1, fontSize: 17, fontWeight: 800 }}>✏️ Mesaj nou</div>
          <button type="button" onClick={onInchide} aria-label="Închide" style={{ background: 'transparent', border: 'none', color: T.muted, fontSize: 26, lineHeight: 1, padding: 6, cursor: 'pointer' }}>×</button>
        </div>
        <div style={{ padding: '10px 18px 6px' }}>
          <input value={cauta} onChange={e => setCauta(e.target.value)} autoFocus placeholder="🔍 Caută un coleg" aria-label="Caută un coleg"
            style={{ width: '100%', boxSizing: 'border-box', background: T.caseta || T.bg, border: `1px solid ${T.border2}`, color: T.text, borderRadius: 10, padding: '9px 14px', fontSize: 14.5, fontFamily: 'inherit', outline: 'none' }} />
          <div style={{ fontSize: 12, color: T.muted, marginTop: 6 }}>Conversația e doar între voi doi; nimeni altcineva nu o vede.</div>
        </div>
        {eroare && <div role="alert" data-test="mesaj-nou-eroare" style={{ margin: '4px 18px', color: T.red, fontSize: 13 }}>{eroare}</div>}
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '4px 10px 12px' }}>
          {eroareLista && (
            <div role="alert" style={{ padding: '10px 8px', color: T.red, fontSize: 13.5 }}>
              {eroareLista}
              <div style={{ marginTop: 8 }}><button type="button" onClick={incarca} style={{ background: T.primary, color: '#fff', border: 'none', borderRadius: 8, padding: '7px 14px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Reîncearcă</button></div>
            </div>
          )}
          {!eroareLista && colegi === null && <div style={{ padding: 14, color: T.muted, fontSize: 13.5 }}>Se încarcă…</div>}
          {!eroareLista && colegi && !vizibili.length && <div style={{ padding: 14, color: T.muted, fontSize: 13.5 }}>{colegi.length ? 'Niciun coleg nu se potrivește.' : 'Niciun coleg în listă.'}</div>}
          {vizibili.map(c => (
            <button key={c.id} type="button" data-coleg={c.id} onClick={() => alege(c)} disabled={!!lucreaza}
              style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, minHeight: 52, padding: '6px 8px', background: lucreaza === c.id ? T.selectat || T.primary + '22' : 'transparent',
                border: 'none', borderRadius: 8, color: T.text, textAlign: 'left', cursor: lucreaza ? 'default' : 'pointer', fontFamily: 'inherit' }}>
              <Avatar name={c.nume} userId={c.id} size={36} T={T} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 15, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.nume}</span>
                {/* doi colegi cu exact același nume: și adresa, ca să nu scrii altcuiva */}
                {c.dublura && c.email && <span data-test="coleg-dublura" style={{ display: 'block', fontSize: 12, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.email}</span>}
              </span>
              {existente.has(c.id) && <span style={{ fontSize: 12, color: T.muted, flexShrink: 0 }}>conversație existentă</span>}
              {lucreaza === c.id && <span style={{ fontSize: 12, color: T.muted, flexShrink: 0 }}>Se deschide…</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

// ════════════════════════════════════════════════════════════════════════════
// MODAL CHAT NOU
// ════════════════════════════════════════════════════════════════════════════
export function NewChatModal({ motor, onClose, onCreated }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [emoji, setEmoji] = useState('💬')
  const [creating, setCreating] = useState(false)
  const [eroare, setEroare] = useState(null)

  const emojiOptions = ['💬', '🏗️', '🚛', '👥', '⚡', '🔧', '📋', '🎯', '🛠️', '🚨', '🎉', '☕']

  const create = async () => {
    if (!name.trim()) { setEroare('Numele chat-ului e obligatoriu'); return }
    if (!motor || creating) return
    setCreating(true); setEroare(null)
    try {
      const r = await motor.creeazaChat({ nume: name, descriere: description, emoji })
      if (r.ok) onCreated(r.id)
      else setEroare('Eroare la creare: ' + r.motiv)
    } finally { setCreating(false) }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 10003, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ background: G.surface, border: `1px solid ${G.border2}`, borderRadius: 14, width: 'min(480px, calc(100vw - 32px))', boxShadow: '0 20px 60px rgba(0,0,0,.7)', overflow: 'hidden' }}>
        <div style={{ padding: '14px 18px', borderBottom: `1px solid ${G.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 17, fontWeight: 800, color: G.text }}>➕ Chat nou</div>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: G.muted, fontSize: 26, cursor: 'pointer', lineHeight: 1 }}>×</button>
        </div>
        <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div style={{ fontSize: 12, color: G.muted, fontWeight: 700, marginBottom: 6, textTransform: 'uppercase' }}>Iconiță</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {emojiOptions.map(e => (
                <button key={e} onClick={() => setEmoji(e)} style={{ width: 38, height: 38, borderRadius: 8, fontSize: 20, background: emoji === e ? G.primary + '33' : G.bg, border: `1.5px solid ${emoji === e ? G.primary : G.border}`, cursor: 'pointer' }}>{e}</button>
              ))}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: G.muted, fontWeight: 700, marginBottom: 6, textTransform: 'uppercase' }}>Nume *</div>
            <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="ex: Șantier, Echipa Tehnică..." autoFocus maxLength={80} aria-label="Numele chat-ului"
              style={{ width: '100%', background: G.bg, border: `1px solid ${G.border2}`, color: G.text, borderRadius: 8, padding: '10px 14px', fontSize: 14, outline: 'none', boxSizing: 'border-box' }} />
          </div>
          <div>
            <div style={{ fontSize: 12, color: G.muted, fontWeight: 700, marginBottom: 6, textTransform: 'uppercase' }}>Descriere (opțional)</div>
            <textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="La ce folosește chatul" rows={2} maxLength={200}
              style={{ width: '100%', background: G.bg, border: `1px solid ${G.border2}`, color: G.text, borderRadius: 8, padding: '10px 14px', fontSize: 13, outline: 'none', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'inherit' }} />
          </div>
          <div style={{ fontSize: 11, color: G.muted, padding: '8px 10px', background: G.primary + '11', borderRadius: 6, border: `1px solid ${G.primary}33` }}>
            ℹ️ Tu vei fi ADMIN. Adaugi membrii din ⚙️ Setări după ce creezi chat-ul (max 3 admini).
          </div>
          {eroare && <div role="alert" style={{ color: G.red, fontSize: 12.5 }}>{eroare}</div>}
        </div>
        <div style={{ padding: '12px 18px', borderTop: `1px solid ${G.border}`, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button onClick={onClose} style={{ background: 'transparent', color: G.muted, border: `1px solid ${G.border}`, borderRadius: 8, padding: '9px 18px', fontSize: 13, cursor: 'pointer' }}>Anulează</button>
          <button onClick={create} disabled={creating || !name.trim()}
            style={{ background: (creating || !name.trim()) ? G.border2 : G.primary, color: '#fff', border: 'none', borderRadius: 8, padding: '9px 18px', fontSize: 14, fontWeight: 700, cursor: (creating || !name.trim()) ? 'default' : 'pointer' }}>
            {creating ? '⏳ Creez...' : '✓ Creează chat'}
          </button>
        </div>
      </div>
    </div>
  )
}
