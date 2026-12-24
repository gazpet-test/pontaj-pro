// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: componentele de AFIȘARE comune (panoul din ERP și pagina /chat/). Nu fac cereri: citesc starea motorului
// (chatMotor.js) și cheamă acțiunile lui. Stil inline, paleta primită ca T (aceleași chei ca G din ERP).
// ════════════════════════════════════════════════════════════════════════════
import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { mesajeAfisate } from './chatLogica.js'

export const PALETA_INCHISA = {
  bg: '#0D1117', surface: '#161B22', border: '#21262D', border2: '#30363D',
  text: '#E6EDF3', muted: '#8B949E', dim: '#6E7681',
  blue: '#58A6FF', green: '#3FB950', red: '#F85149', yellow: '#D29922',
  purple: '#BC8CFF', orange: '#F0883E', primary: '#1F6FEB',
}

// ─── formatare ──────────────────────────────────────────────────────────────
export function formatTime(d) {
  if (!d) return ''
  const date = new Date(d), now = new Date()
  const ora = date.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })
  if (date.toDateString() === now.toDateString()) return ora
  const yest = new Date(now); yest.setDate(yest.getDate() - 1)
  if (date.toDateString() === yest.toDateString()) return 'ieri ' + ora
  return date.toLocaleDateString('ro-RO', { day: '2-digit', month: 'short' }) + ' ' + ora
}
// ora pentru lista de conversații (ca WhatsApp): azi → HH:MM, ieri → „ieri”, altfel data
export function oraLista(d) {
  if (!d) return ''
  const date = new Date(d), now = new Date()
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })
  const y = new Date(now); y.setDate(y.getDate() - 1)
  if (date.toDateString() === y.toDateString()) return 'ieri'
  return date.toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit' })
}
// eticheta separatorului de zi din conversație
export function etichetaZi(d) {
  const date = new Date(d), now = new Date()
  if (date.toDateString() === now.toDateString()) return 'Azi'
  const y = new Date(now); y.setDate(y.getDate() - 1)
  if (date.toDateString() === y.toDateString()) return 'Ieri'
  return date.toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', year: 'numeric' })
}
export function getInitials(name) {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0][0].toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}
const CULORI = ['#1F6FEB', '#BC8CFF', '#F0883E', '#3FB950', '#EC6CB9', '#3FB6E2', '#A371F7', '#D29922']
export function colorFromId(id) {
  if (!id) return '#8B949E'
  let hash = 0
  const s = String(id)
  for (let i = 0; i < s.length; i++) { hash = ((hash << 5) - hash) + s.charCodeAt(i); hash = hash & hash }
  return CULORI[Math.abs(hash) % CULORI.length]
}

export function Avatar({ name, userId, size = 36, online, T = PALETA_INCHISA }) {
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <div style={{ width: size, height: size, borderRadius: '50%', background: colorFromId(userId), display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: '#fff', fontSize: Math.max(11, Math.round(size * 0.4)), fontWeight: 800 }}>{getInitials(name)}</div>
      {online && <span title="Online acum" style={{ position: 'absolute', bottom: -1, right: -1, width: Math.max(10, Math.round(size * 0.28)), height: Math.max(10, Math.round(size * 0.28)),
        borderRadius: '50%', background: T.green, border: `2px solid ${T.surface}` }} />}
    </div>
  )
}

// ─── lista conversațiilor (căutare + Toate / Necitite) ───────────────────────
export function ListaConversatii({ st, activId, onAlege, mobil, T = PALETA_INCHISA }) {
  const [cautare, setCautare] = useState('')
  const [filtru, setFiltru] = useState('toate')
  const q = cautare.trim().toLowerCase()
  const vizibile = st.chats
    .filter(c => !q || (c.name || '').toLowerCase().includes(q))
    .filter(c => filtru !== 'necitite' || (c.unread_count || 0) > 0)
    .sort((a, b) => new Date(b.last_message_at || b.created_at || 0) - new Date(a.last_message_at || a.created_at || 0))
  return (
    <>
      <div style={{ padding: '8px 10px 6px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <input value={cautare} onChange={e => setCautare(e.target.value)} placeholder="🔍 Caută o conversație..." aria-label="Caută o conversație"
          style={{ width: '100%', boxSizing: 'border-box', background: T.surface, border: `1px solid ${T.border2}`, color: T.text, borderRadius: 18, padding: '9px 14px', fontSize: 14, fontFamily: 'inherit', outline: 'none' }} />
        <div style={{ display: 'flex', gap: 6 }}>
          {[['toate', 'Toate'], ['necitite', `Necitite${st.totalNecitite ? ` ${st.totalNecitite}` : ''}`]].map(([k, t]) => (
            <button key={k} onClick={() => setFiltru(k)} style={{ background: filtru === k ? T.green + '26' : 'transparent', border: `1px solid ${filtru === k ? T.green : T.border2}`,
              color: filtru === k ? T.green : T.muted, borderRadius: 16, padding: '4px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>{t}</button>
          ))}
        </div>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', position: 'relative' }}>
        {st.chatsEroare && (
          <div role="alert" style={{ margin: 10, padding: '8px 10px', borderRadius: 8, border: `1px solid ${T.red}55`, background: T.red + '14', color: T.red, fontSize: 12.5 }}>
            Lista conversațiilor nu s-a putut citi: {st.chatsEroare}
          </div>
        )}
        {!vizibile.length ? (
          <div style={{ padding: 20, color: T.muted, fontSize: 13, textAlign: 'center' }}>
            {!st.chatsIncarcat ? (st.chatsEroare ? '' : 'Se încarcă…') : st.chats.length === 0 ? 'Niciun chat încă.' : filtru === 'necitite' ? 'Nimic necitit. 🎉' : 'Nicio conversație nu se potrivește.'}
          </div>
        ) : vizibile.map(c => {
          const activ = !mobil && activId === c.id
          return (
            <button key={c.id} onClick={() => onAlege(c.id)} data-chat-id={c.id}
              style={{ width: '100%', background: activ ? T.primary + '22' : 'transparent', border: 'none', borderLeft: activ ? `3px solid ${T.primary}` : '3px solid transparent',
                color: T.text, textAlign: 'left', padding: mobil ? '14px 14px' : '13px 14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 12,
                borderBottom: `1px solid ${T.border}44`, fontFamily: 'inherit' }}>
              <div style={{ width: 46, height: 46, borderRadius: '50%', background: c.is_general ? T.primary : T.purple + '44', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, flexShrink: 0 }}>{c.avatar_emoji || '💬'}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ flex: 1, fontSize: 15.5, fontWeight: 700, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.name}{c.my_role === 'admin' && <span style={{ fontSize: 11, color: T.yellow, marginLeft: 5 }}>👑</span>}{c.muted && <span title="Fără sunet" style={{ fontSize: 11, marginLeft: 5 }}>🔕</span>}
                  </span>
                  <span style={{ fontSize: 12, color: c.unread_count > 0 ? T.green : T.dim, fontWeight: c.unread_count > 0 ? 700 : 400, flexShrink: 0 }}>{oraLista(c.last_message_at)}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3 }}>
                  <span style={{ flex: 1, fontSize: 13, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.last_message || (c.last_message_at ? '🖼️ Poză' : 'Niciun mesaj încă')}
                  </span>
                  {c.unread_count > 0 && (
                    <span style={{ background: c.muted ? T.dim : T.green, color: '#0D1117', borderRadius: 11, padding: '1px 7px', fontSize: 12, fontWeight: 800, minWidth: 21, textAlign: 'center', flexShrink: 0 }}>
                      {c.unread_count > 99 ? '99+' : c.unread_count}
                    </span>
                  )}
                </div>
              </div>
            </button>
          )
        })}
      </div>
    </>
  )
}

// ─── bula unui mesaj ────────────────────────────────────────────────────────
function StareMesaj({ m, propriu, T }) {
  if (!propriu) return null
  if (m.local && m.stare === 'esuat') return <span title="Netrimis" style={{ color: T.red, marginLeft: 4 }}>❗</span>
  if (m.local && m.stare === 'necunoscut') return <span title="Nu știm dacă a ajuns" style={{ color: T.yellow, marginLeft: 4 }}>⚠️</span>
  if (m.local) return <span title="În așteptare" style={{ marginLeft: 4 }}>🕓</span>
  return <span title="Trimis" style={{ marginLeft: 4 }}>✓</span>
}

/** mesajul nu a plecat sigur: eșuat (refuz), necunoscut (fără confirmare: decide omul), sau în așteptarea altei ferestre */
export function ActiuniMesaj({ m, strain, motor, T }) {
  if (!m.local) return null
  let text = null, culoare = T.red, trimite = 'Reîncearcă'
  if (m.stare === 'esuat') text = `Netrimis${m.motiv ? `: ${m.motiv}` : ''}`
  else if (m.stare === 'necunoscut') { text = 'Nu știm dacă a ajuns (serverul n-a confirmat). Verifică mai sus: dacă nu apare, trimite-l din nou.'; culoare = T.yellow; trimite = 'Trimite din nou' }
  else if (strain) { text = 'Așteaptă să plece din altă fereastră.'; culoare = T.muted; trimite = 'Trimite de aici' }
  if (!text) return null
  const btn = c => ({ background: 'transparent', border: `1px solid ${c}88`, color: c, borderRadius: 6, padding: '2px 8px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' })
  return (
    <div role="alert" style={{ fontSize: 12, color: culoare, marginTop: 3, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      <span>{text}</span>
      <button onClick={() => motor?.reincearca(m.client_id)} style={btn(culoare)}>{trimite}</button>
      {m.stare !== 'asteptare' && <button onClick={() => motor?.renunta(m.client_id)} style={btn(T.muted)}>Șterge</button>}
    </div>
  )
}

function Bula({ m, propriu, numeExpeditor, aratExpeditor, url, motor, strain, T }) {
  const sursaPoza = m.local ? m.previzualizare : url
  return (
    <div style={{ maxWidth: '70%', display: 'flex', flexDirection: 'column', alignItems: propriu ? 'flex-end' : 'flex-start' }}>
      {aratExpeditor && !propriu && <div style={{ fontSize: 13, color: T.muted, marginBottom: 4, marginLeft: 4, fontWeight: 600 }}>{numeExpeditor}</div>}
      <div data-mesaj={m.local ? 'local' : 'server'} style={{ padding: '8px 13px', borderRadius: 12, background: propriu ? T.primary : T.bg, color: propriu ? '#fff' : T.text,
        border: propriu ? 'none' : `1px solid ${T.border}`, fontSize: 18, lineHeight: 1.45, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
        opacity: m.local && m.stare === 'asteptare' ? 0.75 : 1 }}>
        {m.imagine_path || m.imagine ? (
          sursaPoza ? (
            <img src={sursaPoza} alt="imagine" onClick={() => { if (url) window.open(url, '_blank', 'noopener') }}
              onError={() => { if (!m.local && m.imagine_path) motor?.reinnoiesteUrl(m.imagine_path) }}
              style={{ maxWidth: 'min(300px, 100%)', maxHeight: 280, borderRadius: 8, cursor: url ? 'pointer' : 'default', display: 'block', margin: m.content ? '2px 0 8px' : '2px 0' }} />
          ) : <div style={{ fontSize: 13, color: propriu ? '#ffffffaa' : T.dim, padding: '14px 22px' }}>🖼️ se încarcă…</div>
        ) : null}
        {m.content}
      </div>
      <div style={{ fontSize: 11, color: T.dim, marginTop: 3, padding: '0 4px' }}>
        {formatTime(m.created_at)}
        {m.edited_at && <span style={{ marginLeft: 4 }}>· editat</span>}
        <StareMesaj m={m} propriu={propriu} T={T} />
      </div>
      <ActiuniMesaj m={m} strain={strain} motor={motor} T={T} />
    </div>
  )
}

// ─── mesajele conversației (paginare în sus, derulare care nu sare) ─────────
export function MesajeConversatie({ motor, st, uid, onlineIds, T = PALETA_INCHISA }) {
  const ref = useRef(null)
  const prev = useRef({ chatId: null, primul: null, ultim: null, inaltime: 0, sus: 0, jos: true })
  const conv = st.conv
  const afisate = mesajeAfisate(conv.mesaje, [...st.coada, ...st.imagini], conv.chatId)
  const membri = new Map(st.membri.map(m => [m.user_id, m]))
  const primul = afisate[0]?.id ?? null, ultim = afisate[afisate.length - 1]?.id ?? null

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const p = prev.current
    const ultimMsg = afisate[afisate.length - 1]
    if (p.chatId !== conv.chatId) el.scrollTop = el.scrollHeight
    else if (primul !== p.primul && ultim === p.ultim && p.inaltime) el.scrollTop = el.scrollHeight - p.inaltime + p.sus     // mai vechi, adăugate sus
    else if (ultim !== p.ultim && (p.jos || ultimMsg?.local || ultimMsg?.sender_id === uid)) el.scrollTop = el.scrollHeight
    prev.current = { chatId: conv.chatId, primul, ultim, inaltime: el.scrollHeight, sus: el.scrollTop, jos: el.scrollHeight - el.scrollTop - el.clientHeight < 80 }
  })
  const laDerulare = () => {
    const el = ref.current
    if (!el) return
    prev.current = { ...prev.current, inaltime: el.scrollHeight, sus: el.scrollTop, jos: el.scrollHeight - el.scrollTop - el.clientHeight < 80 }
    if (el.scrollTop < 40 && conv.areMaiVechi && !conv.incarcaVechi) motor?.incarcaMaiVechi()
  }

  return (
    <div ref={ref} onScroll={laDerulare} data-test="mesaje" style={{ flex: 1, overflowY: 'auto', padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      {conv.eroare ? (
        <div role="alert" style={{ textAlign: 'center', color: T.red, fontSize: 14, marginTop: 40 }}>
          Mesajele nu s-au putut încărca: {conv.eroare}
          <div><button onClick={() => motor?.deschideConversatie(conv.chatId, { fortat: true })} style={{ marginTop: 10, background: 'transparent', border: `1px solid ${T.border2}`, color: T.text, borderRadius: 8, padding: '6px 14px', cursor: 'pointer', fontFamily: 'inherit' }}>Reîncearcă</button></div>
        </div>
      ) : !conv.incarcat && !afisate.length ? (
        <div style={{ textAlign: 'center', color: T.muted, fontSize: 15, marginTop: 50 }}>Se încarcă…</div>
      ) : (
        <>
          {conv.areMaiVechi && (
            <div style={{ textAlign: 'center' }}>
              <button onClick={() => motor?.incarcaMaiVechi()} disabled={conv.incarcaVechi}
                style={{ background: T.surface, border: `1px solid ${T.border2}`, color: T.muted, borderRadius: 14, padding: '5px 14px', fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' }}>
                {conv.incarcaVechi ? 'Se încarcă…' : '⬆ Mesaje mai vechi'}
              </button>
              {conv.eroareVechi && <div role="alert" style={{ color: T.red, fontSize: 12, marginTop: 4 }}>Nu s-au putut încărca: {conv.eroareVechi}</div>}
            </div>
          )}
          {afisate.length === 0 && <div style={{ textAlign: 'center', color: T.muted, fontSize: 17, marginTop: 50 }}>Niciun mesaj încă. Începe conversația! 👋</div>}
          {afisate.map((m, idx) => {
            const propriu = !!m.local || m.sender_id === uid
            const precedent = afisate[idx - 1]
            const aratExpeditor = !precedent || precedent.sender_id !== m.sender_id || !!precedent.local !== !!m.local
            const ziNoua = !precedent || new Date(precedent.created_at).toDateString() !== new Date(m.created_at).toDateString()
            const nume = membri.get(m.sender_id)?.name || 'Necunoscut'
            return (
              <div key={m.id}>
                {ziNoua && (
                  <div style={{ textAlign: 'center', margin: '10px 0 8px' }}>
                    <span style={{ background: T.surface, border: `1px solid ${T.border}`, color: T.muted, fontSize: 11.5, fontWeight: 700, padding: '3px 12px', borderRadius: 12 }}>{etichetaZi(m.created_at)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', flexDirection: propriu ? 'row-reverse' : 'row', alignItems: 'flex-start', gap: 8, marginTop: aratExpeditor ? 4 : 0 }}>
                  <div style={{ width: 38, flexShrink: 0 }}>
                    {aratExpeditor && !m.local && <Avatar name={nume} userId={m.sender_id} size={38} online={onlineIds?.has(m.sender_id)} T={T} />}
                  </div>
                  <Bula m={m} propriu={propriu} numeExpeditor={nume} aratExpeditor={aratExpeditor} url={m.imagine_path ? st.urlImagini[m.imagine_path]?.url : null} motor={motor}
                    strain={!!(m.local && !m.imagine && st.preluareManuala && m.stare === 'asteptare' && m.tab !== st.tabId)} T={T} />
                </div>
              </div>
            )
          })}
        </>
      )}
    </div>
  )
}

// ─── compozitorul (ciornă pe conversație, Enter trimite, Shift+Enter rând nou, Ctrl+V poză) ──
export function Compozitor({ motor, chatId, mobil, T = PALETA_INCHISA, autoFocus = true }) {
  const [text, setText] = useState(() => (motor ? motor.ciorna(chatId) : ''))
  const [eroare, setEroare] = useState(null)
  const inputRef = useRef(null)
  const fisierRef = useRef(null)
  useEffect(() => {
    setText(motor ? motor.ciorna(chatId) : '')
    setEroare(null)
    if (autoFocus) setTimeout(() => inputRef.current?.focus(), 50)
  }, [motor, chatId, autoFocus])
  const schimba = v => { setText(v); setEroare(null); motor?.scrieCiorna(chatId, v) }
  const trimite = () => {
    if (!motor || chatId == null) return
    const r = motor.trimiteText(chatId, text)
    if (r.ok) { setText(''); motor.scrieCiorna(chatId, '') } else if (r.motiv !== 'gol') setEroare(r.motiv)
    inputRef.current?.focus()
  }
  const trimitePoza = fisier => {
    if (!motor || chatId == null || !fisier) return
    const r = motor.trimiteImagine(chatId, fisier, text)
    if (!r.ok) { setEroare(r.motiv); return }
    if (text) { setText(''); motor.scrieCiorna(chatId, '') }
  }
  const poateTrimite = !!text.trim()
  return (
    <div style={{ padding: '10px 14px', paddingBottom: mobil ? 'calc(10px + env(safe-area-inset-bottom))' : 10, borderTop: `1px solid ${T.border}`, background: T.bg }}>
      {eroare && <div role="alert" style={{ color: T.red, fontSize: 12.5, marginBottom: 6 }}>{eroare}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <input ref={fisierRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) trimitePoza(f); e.target.value = '' }} />
        <button onClick={() => fisierRef.current?.click()} title="Trimite o poză (sau lipește cu Ctrl+V direct în mesaj)"
          style={{ background: T.surface, border: `1px solid ${T.border2}`, color: T.muted, borderRadius: 8, minHeight: 48, padding: '0 13px', fontSize: 20, cursor: 'pointer' }}>🖼️</button>
        <textarea ref={inputRef} value={text} aria-label="Mesaj"
          onChange={e => schimba(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) { e.preventDefault(); trimite() } }}
          onPaste={e => {
            const item = [...(e.clipboardData?.items || [])].find(i => i.type?.startsWith('image/'))
            if (item) { e.preventDefault(); const f = item.getAsFile(); if (f) trimitePoza(f) }
          }}
          placeholder="Scrie un mesaj..." rows={1}
          style={{ flex: 1, background: T.surface, border: `1px solid ${T.border2}`, color: T.text, borderRadius: 8, padding: '12px 16px', fontSize: 18, fontFamily: 'inherit',
            resize: 'none', minHeight: 48, maxHeight: 120, outline: 'none', lineHeight: 1.4, boxSizing: 'border-box' }} />
        <button onClick={trimite} disabled={!poateTrimite} aria-label="Trimite"
          style={{ background: poateTrimite ? T.primary : T.border2, color: '#fff', border: 'none', borderRadius: 8, padding: '12px 20px', fontSize: 19, fontWeight: 800,
            cursor: poateTrimite ? 'pointer' : 'default', whiteSpace: 'nowrap', minHeight: 48 }}>➤</button>
      </div>
      <div style={{ fontSize: 11, color: T.dim, marginTop: 6, textAlign: 'center' }}>Enter = trimite · Shift+Enter = linie nouă</div>
    </div>
  )
}

// ─── bandă de stare: fără internet, coadă doar în memorie, citit eșuat ──────
export function BandaStare({ st, T = PALETA_INCHISA }) {
  const inAsteptare = st.coada.filter(x => x.stare === 'asteptare').length + st.imagini.filter(x => x.stare === 'asteptare').length
  const randuri = []
  if (!st.online) randuri.push(`Fără internet${inAsteptare ? `: ${inAsteptare} ${inAsteptare === 1 ? 'mesaj pleacă' : 'mesaje pleacă'} singure când revine` : ''}.`)
  const necunoscute = st.coada.filter(x => x.stare === 'necunoscut').length
  if (necunoscute) randuri.push(`${necunoscute === 1 ? 'Un mesaj nu a fost confirmat' : `${necunoscute} mesaje nu au fost confirmate`} de server: verifică-le în conversație.`)
  if (st.coadaDoarInMemorie) randuri.push('Mesajele netrimise nu se pot păstra pe acest dispozitiv: nu închide fereastra până nu pleacă.')
  if (st.eroareCitit) randuri.push(`Conversația nu s-a putut marca citită: ${st.eroareCitit}`)
  if (!randuri.length) return null
  return (
    <div role="status" style={{ padding: '6px 12px', background: T.yellow + '1f', borderBottom: `1px solid ${T.yellow}55`, color: T.yellow, fontSize: 12.5 }}>
      {randuri.map((r, i) => <div key={i}>{r}</div>)}
    </div>
  )
}
