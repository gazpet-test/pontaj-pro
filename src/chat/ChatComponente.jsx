// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: componentele de AFIȘARE comune (panoul din ERP și pagina /chat/). Nu fac cereri: citesc starea motorului
// (chatMotor.js) și cheamă acțiunile lui. Stil inline, paleta primită ca T (tema închisă / deschisă, identitatea Gazpet).
// Obiceiuri ca la WhatsApp Web (așezare, nu aspect copiat): bule stânga / dreapta, numele colorat al expeditorului în grup, ora și
// starea în bulă, separator de zi, „N mesaje necitite”, buton de salt jos, Enter trimite / Shift+Enter rând nou, Ctrl+V sau tragerea
// unei poze = previzualizare cu text, poza mare la click.
// ════════════════════════════════════════════════════════════════════════════
import { useState, useRef, useEffect, useLayoutEffect, useId } from 'react'
import { ramaneJos } from './zonaVizibila.js'
import { mesajeAfisate, microsDin, LUNGIME_MAXIMA, potrivesteCautarea, MOTIV_COLEG_INACTIV } from './chatLogica.js'
import { ACCEPT_DOCUMENTE, PREFIX_DOCUMENT, ePoza, imagineCaPoza, formatMarime, iconitaDocument } from './chatDocumente.js'
import { continutVocal, inregistrarePierduta } from './chatVocal.js'
import { CardVocal, InregistrareVocala } from './ChatVocal.jsx'
import { impartePeMentiuni, mentioneaza, interogareActiva, filtreazaMembri, inlocuiesteMentiune } from './chatMentiuni.js'
import { citesteLocatie } from './chatLocatie.js'
import { CardLocatie, FereastraLocatie } from './ChatLocatie.jsx'
import { originalCitat, raspunsPermis, descrieCitat } from './chatRaspuns.js'
import { useGlisareRaspuns, SageataGlisare, ButonRaspunde, CitatInBula, BaraCitat, useEvidentiere, miscareRedusa, useDegetePagina } from './ChatRaspuns.jsx'

// ─── teme ───────────────────────────────────────────────────────────────────
const BAZA_INCHISA = {
  bg: '#0D1117', surface: '#161B22', border: '#21262D', border2: '#30363D',
  text: '#E6EDF3', muted: '#8B949E', dim: '#6E7681',
  blue: '#58A6FF', green: '#3FB950', red: '#F85149', yellow: '#D29922',
  purple: '#BC8CFF', orange: '#F0883E', primary: '#1F6FEB',
}
export const PALETA_INCHISA = {
  ...BAZA_INCHISA, nume: 'inchisa',
  antet: '#161B22', fundalLista: '#0D1117', selectat: '#1F6FEB22', hover: '#1C2128',
  fundalConv: '#0B1016', modelConv: 'radial-gradient(#ffffff0a 1px, transparent 1px)',
  bulaMea: '#173B6C', textBulaMea: '#E6EDF3', bulaAlta: '#1C2430', textBulaAlta: '#E6EDF3', metaBula: '#9FB0C3',
  accent: '#1F6FEB', accentText: '#FFFFFF', badge: '#1F6FEB', badgeText: '#FFFFFF', caseta: '#1C2128',
  umbra: '0 1px 1px rgba(0,0,0,.35)', separator: '#1C2430',
  // mențiunile: textul „@nume” (lizibil pe ambele bule) și bula altcuiva care te menționează („pentru tine”)
  mentiune: '#9CCBFF', mentiuneMea: '#C9E3FF', bulaPentruTine: '#2B2717', margineTine: '#E3B341',
  culoriNume: ['#58A6FF', '#F0883E', '#BC8CFF', '#3FB950', '#EC6CB9', '#3FB6E2', '#E3B341', '#FF7B72', '#7EE787', '#D2A8FF'],
}
export const PALETA_DESCHISA = {
  bg: '#F3F5F8', surface: '#FFFFFF', border: '#E3E7ED', border2: '#CBD3DD',
  text: '#1B2430', muted: '#5B6676', dim: '#8A94A3',
  blue: '#1F6FEB', green: '#1A7F37', red: '#CF222E', yellow: '#9A6700',
  purple: '#8250DF', orange: '#BC4C00', primary: '#1F6FEB', nume: 'deschisa',
  antet: '#F7F8FA', fundalLista: '#FFFFFF', selectat: '#E8F0FE', hover: '#F3F5F8',
  fundalConv: '#EEF2F7', modelConv: 'radial-gradient(#0b1f3a0d 1px, transparent 1px)',
  bulaMea: '#D6E6FF', textBulaMea: '#10233F', bulaAlta: '#FFFFFF', textBulaAlta: '#1B2430', metaBula: '#5B6676',
  accent: '#1F6FEB', accentText: '#FFFFFF', badge: '#1F6FEB', badgeText: '#FFFFFF', caseta: '#FFFFFF',
  umbra: '0 1px 1px rgba(11,31,58,.12)', separator: '#E1E8F2',
  mentiune: '#0A4FB8', mentiuneMea: '#08367D', bulaPentruTine: '#FFF4D1', margineTine: '#9A6700',
  culoriNume: ['#0B5CD5', '#B4470B', '#7A3EC8', '#1A7F37', '#B3246C', '#0A7EA4', '#8A6100', '#C62828', '#2E7D32', '#6A1B9A'],
}

// ─── formatare ──────────────────────────────────────────────────────────────
const zi = d => new Date(d).toDateString()
export function oraScurta(d) { return d ? new Date(d).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' }) : '' }
// ora pentru lista de conversații: azi → HH:MM, ieri → „ieri”, altfel data
export function oraLista(d) {
  if (!d) return ''
  const now = new Date()
  if (zi(d) === now.toDateString()) return oraScurta(d)
  const y = new Date(now); y.setDate(y.getDate() - 1)
  if (zi(d) === y.toDateString()) return 'ieri'
  return new Date(d).toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit', year: '2-digit' })
}
// eticheta separatorului de zi din conversație
export function etichetaZi(d) {
  const now = new Date()
  if (zi(d) === now.toDateString()) return 'Azi'
  const y = new Date(now); y.setDate(y.getDate() - 1)
  if (zi(d) === y.toDateString()) return 'Ieri'
  return new Date(d).toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', year: 'numeric' })
}
export function getInitials(name) {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0][0].toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}
const hashId = id => { let h = 0; const s = String(id || ''); for (let i = 0; i < s.length; i++) { h = ((h << 5) - h) + s.charCodeAt(i); h = h & h } return Math.abs(h) }
const CULORI_AVATAR = ['#1F6FEB', '#8250DF', '#BC4C00', '#1A7F37', '#B3246C', '#0A7EA4', '#8A6100', '#C62828']
export const colorFromId = id => (id ? CULORI_AVATAR[hashId(id) % CULORI_AVATAR.length] : '#8B949E')
/** culoarea numelui expeditorului în grup (stabilă pe om, lizibilă în tema curentă) */
export const culoareNume = (id, T) => T.culoriNume[hashId(id) % T.culoriNume.length]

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
export function AvatarChat({ chat, size = 46, T = PALETA_INCHISA }) {
  // conversația în doi: inițialele colegului (ca o persoană, nu ca un grup)
  if (chat?.direct) return <Avatar name={chat.name} userId={chat.celalalt || chat.id} size={size} T={T} />
  return <div style={{ width: size, height: size, borderRadius: '50%', background: chat?.is_general ? T.accent : T.purple + '33', display: 'flex', alignItems: 'center',
    justifyContent: 'center', fontSize: Math.round(size * 0.5), flexShrink: 0 }}>{chat?.avatar_emoji || '💬'}</div>
}

// ─── lista conversațiilor (căutare + Toate / Necitite) ───────────────────────
// subCautare: element opțional sub căutare și filtre (pagina Chat Web pune aici banda „Instalează”; panoul ERP nu-l folosește)
export function ListaConversatii({ st, activId, onAlege, mobil, T = PALETA_INCHISA, subCautare = null }) {
  const [cautare, setCautare] = useState('')
  const [filtru, setFiltru] = useState('toate')
  // căutarea: fără diacritice și majuscule (ș = s, ț = t), pe numele afișat (în doi: numele colegului) și pe ultimul mesaj
  const vizibile = st.chats
    .filter(c => potrivesteCautarea(c.name, cautare) || potrivesteCautarea(c.last_message, cautare))
    .filter(c => filtru !== 'necitite' || (c.unread_count || 0) > 0)
    .sort((a, b) => new Date(b.last_message_at || b.created_at || 0) - new Date(a.last_message_at || a.created_at || 0))
  return (
    <>
      <div style={{ padding: '8px 12px 6px', display: 'flex', flexDirection: 'column', gap: 8, background: T.fundalLista }}>
        <input value={cautare} onChange={e => setCautare(e.target.value)} placeholder="🔍 Caută sau începe o conversație" aria-label="Caută o conversație"
          style={{ width: '100%', boxSizing: 'border-box', background: T.caseta, border: `1px solid ${T.border}`, color: T.text, borderRadius: 10, padding: '9px 14px', fontSize: 14, fontFamily: 'inherit', outline: 'none' }} />
        <div style={{ display: 'flex', gap: 6 }}>
          {[['toate', 'Toate'], ['necitite', `Necitite${st.totalNecitite ? ` ${st.totalNecitite}` : ''}`]].map(([k, t]) => (
            <button key={k} onClick={() => setFiltru(k)} aria-pressed={filtru === k}
              style={{ background: filtru === k ? T.selectat : 'transparent', border: `1px solid ${filtru === k ? T.accent : T.border}`, color: filtru === k ? T.accent : T.muted,
                borderRadius: 16, padding: '4px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>{t}</button>
          ))}
        </div>
        {subCautare}
      </div>
      <div style={{ flex: 1, overflowY: 'auto', position: 'relative', background: T.fundalLista }}>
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
          const necitite = (c.unread_count || 0) > 0
          return (
            <button key={c.id} onClick={() => onAlege(c.id)} data-chat-id={c.id} aria-current={activ ? 'true' : undefined}
              onMouseEnter={e => { if (!activ) e.currentTarget.style.background = T.hover }} onMouseLeave={e => { if (!activ) e.currentTarget.style.background = 'transparent' }}
              style={{ width: '100%', background: activ ? T.selectat : 'transparent', border: 'none', color: T.text, textAlign: 'left', padding: '0 0 0 12px', cursor: 'pointer',
                display: 'flex', alignItems: 'center', gap: 12, fontFamily: 'inherit', minHeight: 72 }}>
              <AvatarChat chat={c} size={49} T={T} />
              <div style={{ flex: 1, minWidth: 0, borderBottom: `1px solid ${T.border}`, padding: '12px 14px 12px 0', alignSelf: 'stretch', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ flex: 1, fontSize: 16, fontWeight: necitite ? 800 : 600, color: T.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
                  <span style={{ fontSize: 12, color: necitite && !c.muted ? T.accent : T.dim, fontWeight: necitite ? 700 : 400, flexShrink: 0 }}>{oraLista(c.last_message_at)}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3 }}>
                  <span style={{ flex: 1, fontSize: 13.5, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.last_message || (c.last_message_at ? '🖼️ Poză' : 'Niciun mesaj încă')}
                  </span>
                  {c.muted && <span title="Fără sunet" style={{ fontSize: 12, color: T.dim }}>🔕</span>}
                  {/* printre necitite e un mesaj care te menționează (dispare odată cu necititele) */}
                  {necitite && st.mentiuni?.[c.id] && (
                    <span data-test="semn-mentiune" title="Te-a menționat cineva" aria-label="Te-a menționat cineva" style={{ background: c.muted ? T.dim : T.badge, color: T.badgeText,
                      borderRadius: 11, width: 20, height: 20, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12.5, fontWeight: 800, flexShrink: 0 }}>@</span>
                  )}
                  {necitite && (
                    <span aria-label={`${c.unread_count} necitite`} style={{ background: c.muted ? T.dim : T.badge, color: T.badgeText, borderRadius: 11, padding: '1px 7px', fontSize: 12, fontWeight: 800, minWidth: 20, textAlign: 'center', flexShrink: 0 }}>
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
function StareMesaj({ m, T }) {
  if (m.local && m.stare === 'esuat') return <span title="Netrimis" aria-label="Netrimis" style={{ color: T.red, marginLeft: 4 }}>❗</span>
  if (m.local && m.stare === 'necunoscut') return <span title="Nu știm dacă a ajuns" aria-label="Nu știm dacă a ajuns" style={{ color: T.yellow, marginLeft: 4 }}>⚠️</span>
  if (m.local) return <span title="În așteptare" aria-label="În așteptare" style={{ marginLeft: 4 }}>🕓</span>
  return <span title="Trimis" aria-label="Trimis" style={{ marginLeft: 4 }}>✓</span>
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

// ─── documentul din bulă: iconița după tip, numele, mărimea; Deschide (PDF) / Descarcă cu un link scurt cerut la apăsare ──
function deschideLegatura(url, filaNoua, fereastra) {
  if (fereastra) { try { fereastra.opener = null; fereastra.location.href = url; return } catch { /* cade pe legătură */ } }
  const a = document.createElement('a')
  a.href = url
  if (filaNoua) { a.target = '_blank'; a.rel = 'noopener noreferrer' }
  document.body.appendChild(a); a.click(); a.remove()
}
export function CardDocument({ doc, local, motor, T = PALETA_INCHISA }) {
  const [eroare, setEroare] = useState(null)
  const [lucru, setLucru] = useState(false)
  // L24: generația cardului: crește la demontare (alt chat, panou închis) și la schimbarea documentului; un link venit după aceea
  // nu mai deschide / descarcă nimic (și fila provizorie a PDF-ului se închide)
  const gen = useRef(0)
  useEffect(() => { const g = gen; return () => { g.current++ } }, [doc.cale])
  const ext = String(doc.extensie || '').toLowerCase()
  const deschide = async descarca => {
    if (lucru || !motor) return
    const g = gen.current, cale = doc.cale, chatDoc = doc.chat_id
    setEroare(null); setLucru(true)
    // fila nouă se deschide ÎN apăsare (altfel blocată ca fereastră nedorită), apoi primește legătura
    let fereastra = null
    if (!descarca) { try { fereastra = window.open('', '_blank') } catch { fereastra = null } }
    const r = await motor.linkDocument(cale, doc.nume, { descarca })
    const chatAcum = motor.stare?.()?.conv?.chatId
    if (g !== gen.current || (chatDoc != null && chatAcum != null && Number(chatAcum) !== Number(chatDoc))) {
      try { fereastra?.close() } catch { /* nimic */ }
      return
    }
    setLucru(false)
    if (!r?.ok) { try { fereastra?.close() } catch { /* nimic */ } setEroare(r?.motiv || 'Documentul nu s-a putut deschide.'); return }
    deschideLegatura(r.url, !descarca, fereastra)
  }
  const btn = { background: 'transparent', border: `1px solid ${T.accent}88`, color: T.accent, borderRadius: 6, padding: '4px 10px', fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 700 }
  const procent = Math.round((doc.progres || 0) * 100)
  return (
    <div data-test="document" style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '6px 6px 2px', minWidth: 0, maxWidth: 'min(330px, 100%)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: T.caseta + '66', borderRadius: 8, padding: '8px 10px', border: `1px solid ${T.border}` }}>
        <span aria-hidden="true" style={{ fontSize: 30, lineHeight: 1, flexShrink: 0 }}>{iconitaDocument(ext)}</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div data-test="document-nume" style={{ fontWeight: 700, fontSize: 14, wordBreak: 'break-word', whiteSpace: 'normal' }}>{doc.nume}</div>
          <div style={{ fontSize: 12, opacity: 0.75 }}>{ext.toUpperCase()}{doc.marime ? ` · ${formatMarime(doc.marime)}` : ''}</div>
        </div>
      </div>
      {local ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {doc.stare === 'asteptare' && doc.faza === 'incarcare' && (
            <div role="progressbar" aria-label="Încărcare" aria-valuemin={0} aria-valuemax={100} aria-valuenow={procent}
              style={{ height: 5, borderRadius: 3, background: T.border, overflow: 'hidden' }}>
              <div style={{ width: `${procent}%`, height: '100%', background: T.accent, transition: 'width .2s' }} />
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, flexWrap: 'wrap' }}>
            <span data-test="document-stare" style={{ opacity: 0.8 }}>
              {doc.stare !== 'asteptare' ? '' : doc.faza === 'incarcare' ? `Se încarcă ${procent}%` : doc.faza === 'trimitere' ? 'Se trimite…'
                : doc.rpcNecunoscut ? 'Se verifică dacă a ajuns…' : 'În așteptare'}
            </span>
            {/* după o trimitere fără răspuns sigur mesajul poate fi deja scris: nu se mai poate anula, se verifică */}
            {doc.stare === 'asteptare' && doc.faza !== 'trimitere' && !doc.rpcNecunoscut && (
              <button onClick={() => motor?.anuleazaDocument(doc.client_id)} style={{ ...btn, color: T.muted, borderColor: T.border2 }}>Anulează</button>
            )}
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {ext === 'pdf' && <button onClick={() => deschide(false)} disabled={lucru} style={btn} aria-label={`Deschide ${doc.nume}`}>Deschide</button>}
          <button onClick={() => deschide(true)} disabled={lucru} style={btn} aria-label={`Descarcă ${doc.nume}`}>{lucru ? 'Se pregătește…' : 'Descarcă'}</button>
        </div>
      )}
      {eroare && <div role="alert" style={{ color: T.red, fontSize: 12 }}>{eroare}</div>}
    </div>
  )
}

// textul bulei cu mențiunile îngroșate și colorate: bucăți de text ca noduri React (niciun HTML din conținut), rândurile noi prin pre-wrap
function TextCuMentiuni({ text, numeMentiuni, propriu, T }) {
  const bucati = impartePeMentiuni(text, numeMentiuni)
  if (bucati.length < 2 && !bucati[0]?.user_id) return text
  return bucati.map((b, i) => (b.user_id == null ? b.text
    : <span key={i} data-mentiune={b.user_id} style={{ fontWeight: 800, color: propriu ? T.mentiuneMea : T.mentiune }}>{b.text}</span>))
}

// citat = { info, culoare, onApasa, onReincearca } (mesajul răspunde la altul) sau null; bulaRef / langa = gestul de răspuns (rândul)
function Bula({ m, propriu, numeExpeditor, aratExpeditor, inGrup, url, doc, docEroare, motor, strain, T, onDeschidePoza, numeMentiuni, pentruTine, citat = null, bulaRef = null, langa = null }) {
  const sursaPoza = m.local ? m.previzualizare : url
  const arePoza = !doc && !!(m.imagine_path || m.imagine)
  // textul „📎 nume” al documentului (și „🎤 Mesaj vocal (m:ss)” al vocalului) nu se mai repetă sub card
  const text = doc && (m.content === PREFIX_DOCUMENT + doc.nume || (doc.vocal && m.content === continutVocal(doc.durata_s))) ? '' : m.content
  // un mesaj de locație (EXACT formatul contractului, chatLocatie.js) = card cu „Deschide harta”; orice altceva rămâne text
  const loc = !doc && !arePoza ? citesteLocatie(m.content) : null
  const areAtasament = arePoza || !!doc || !!loc
  return (
    // pe ecran îngust bula poate ocupa mai mult (65% din 340 px ar fi prea puțin)
    <div ref={bulaRef} style={{ maxWidth: 'min(max(65%, 280px), 92%, 560px)', display: 'flex', flexDirection: 'column', alignItems: propriu ? 'flex-end' : 'flex-start', position: 'relative' }}>
      {langa}
      <div data-mesaj={m.local ? 'local' : 'server'} data-pentru-tine={pentruTine ? 'da' : undefined} style={{ position: 'relative', padding: areAtasament ? 4 : '6px 9px 8px', borderRadius: 8,
        borderTopRightRadius: propriu && aratExpeditor ? 0 : 8, borderTopLeftRadius: !propriu && aratExpeditor ? 0 : 8,
        background: propriu ? T.bulaMea : pentruTine ? T.bulaPentruTine : T.bulaAlta, color: propriu ? T.textBulaMea : T.textBulaAlta, boxShadow: T.umbra,
        ...(pentruTine ? { borderLeft: `3px solid ${T.margineTine}` } : {}),
        fontSize: 15, lineHeight: 1.4, whiteSpace: 'pre-wrap', wordBreak: 'break-word', opacity: m.local && m.stare === 'asteptare' ? 0.8 : 1 }}>
        {pentruTine && (
          <div data-test="pentru-tine" style={{ fontSize: 11, fontWeight: 800, color: T.margineTine, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 1, padding: areAtasament ? '2px 5px 0' : 0 }}>pentru tine</div>
        )}
        {aratExpeditor && !propriu && inGrup && (
          <div data-expeditor style={{ fontSize: 13, fontWeight: 700, color: culoareNume(m.sender_id, T), marginBottom: 2, padding: areAtasament ? '2px 5px 0' : 0 }}>{numeExpeditor}</div>
        )}
        {citat && <CitatInBula info={citat.info} culoare={citat.culoare} propriu={propriu} onApasa={citat.onApasa} onReincearca={citat.onReincearca} T={T} />}
        {doc && (doc.vocal ? <CardVocal doc={doc} local={!!m.local} motor={motor} T={T} /> : <CardDocument doc={doc} local={!!m.local} motor={motor} T={T} />)}
        {/* L18: citirea documentului a dat eroare (≠ mesaj fără document): se spune și se poate relua */}
        {!doc && docEroare && (
          <div role="alert" data-test="document-eroare" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12, padding: '4px 5px 0', color: T.yellow }}>
            <span>Documentul nu s-a putut încărca.</span>
            <button onClick={() => motor?.reincarcaDocumente?.()} style={{ background: 'transparent', border: `1px solid ${T.yellow}88`, color: T.yellow,
              borderRadius: 6, padding: '2px 8px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>Reîncearcă</button>
          </div>
        )}
        {arePoza && (sursaPoza ? (
          <img src={sursaPoza} alt="poză trimisă" onClick={() => { if (sursaPoza) onDeschidePoza?.(sursaPoza, m) }}
            onError={() => { if (!m.local && m.imagine_path) motor?.reinnoiesteUrl(m.imagine_path) }}
            style={{ maxWidth: 'min(330px, 100%)', maxHeight: 330, borderRadius: 6, cursor: 'zoom-in', display: 'block' }} />
        ) : <div style={{ fontSize: 13, color: T.metaBula, padding: '30px 50px' }}>🖼️ se încarcă…</div>)}
        {loc ? <CardLocatie loc={loc} propriu={propriu} T={T} />
          : <span data-text style={{ padding: areAtasament && text ? '4px 5px 0' : 0, display: areAtasament ? 'block' : 'inline' }}><TextCuMentiuni text={text} numeMentiuni={numeMentiuni} propriu={propriu} T={T} /></span>}
        {/* ora și starea, în bulă (jos-dreapta) */}
        <span data-meta style={{ float: 'right', fontSize: 11, color: T.metaBula, margin: areAtasament ? '2px 5px 0 10px' : '6px 0 -4px 10px', whiteSpace: 'nowrap', userSelect: 'none' }}>
          {m.edited_at && 'editat · '}{oraScurta(m.created_at)}{propriu && <StareMesaj m={m} T={T} />}
        </span>
      </div>
      <ActiuniMesaj m={m} strain={strain} motor={motor} T={T} />
    </div>
  )
}

// rândul unui mesaj: bula + răspunsul (glisare pe telefon; „Răspunde” la mouse / focus / atingere). poateRaspunde = mesaj confirmat de server
function RandMesaj({ propriu, aratExpeditor, poateRaspunde, atins, onAtinge, onRaspunde, T, bula }) {
  const [peste, setPeste] = useState(false)
  const [focus, setFocus] = useState(false)
  const { bulaRef, sagRef, handlers } = useGlisareRaspuns({ activ: poateRaspunde, onRaspunde, onAtinge })
  const langa = poateRaspunde ? (
    <>
      <SageataGlisare sagRef={sagRef} T={T} />
      <ButonRaspunde vizibil={peste || focus || atins} propriu={propriu} onApasa={onRaspunde} T={T} />
    </>
  ) : null
  return (
    <div data-rand-mesaj {...(poateRaspunde ? handlers : {})}
      onMouseEnter={() => setPeste(true)} onMouseLeave={() => setPeste(false)}
      onFocus={() => setFocus(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false) }}
      style={{ display: 'flex', justifyContent: propriu ? 'flex-end' : 'flex-start', marginTop: aratExpeditor ? 8 : 1, ...(poateRaspunde ? { touchAction: 'pan-y pinch-zoom' } : {}) }}>
      {bula(bulaRef, langa)}
    </div>
  )
}

const Separator = ({ children, T, ...rest }) => (
  <div style={{ textAlign: 'center', margin: '10px 0 6px' }} {...rest}>
    <span style={{ background: T.separator, color: T.muted, fontSize: 12, fontWeight: 700, padding: '4px 12px', borderRadius: 8, boxShadow: T.umbra }}>{children}</span>
  </div>
)

/** indexul primului mesaj necitit (al altcuiva, mai nou decât ultima citire de la deschidere) și câte sunt */
export function primulNecitit(afisate, citDinainte, uid) {
  const cit = microsDin(citDinainte)
  if (!Number.isFinite(cit)) return { index: -1, numar: 0 }
  let index = -1, numar = 0
  afisate.forEach((m, i) => { if (!m.local && m.sender_id !== uid && microsDin(m.created_at) > cit) { numar++; if (index < 0) index = i } })
  return { index, numar }
}

// ─── mesajele conversației (paginare în sus, derulare care nu sare, salt jos) ─
// onRaspunde(mesaj): răspunsul la un mesaj confirmat (lipsă = fără răspunsuri, ca înainte)
export function MesajeConversatie({ motor, st, uid, T = PALETA_INCHISA, onDeschidePoza, inGrup = true, onRaspunde = null }) {
  useDegetePagina()                 // glisarea de răspuns: degetele se numără pe toată pagina (al doilea deget, oriunde, oprește gestul)
  const ref = useRef(null)
  const sepRef = useRef(null)
  const prev = useRef({ chatId: null, incarcat: false, primul: null, ultim: null, inaltime: 0, sus: 0, jos: true, vizibil: 0 })
  const [departe, setDeparte] = useState(false)
  const [noiSub, setNoiSub] = useState(0)
  const conv = st.conv
  const afisate = mesajeAfisate(conv.mesaje, [...st.coada, ...st.imagini, ...(st.documente || [])], conv.chatId)
  const membri = new Map(st.membri.map(m => [m.user_id, m]))
  const primul = afisate[0]?.id ?? null, ultim = afisate[afisate.length - 1]?.id ?? null
  const necitite = primulNecitit(afisate, conv.citDinainte, uid)
  // mențiunile: numele membrilor ACESTEI conversații (cât nu sunt citiți: fără mențiuni, fără eroare)
  const numeMentiuni = st.membriChatId === conv.chatId ? st.membri.map(m => ({ user_id: m.user_id, nume: m.numeProfil })) : []
  const pentruMine = m => !m.local && m.sender_id !== uid && mentioneaza(m.content, uid, numeMentiuni)
  // „@ N”: mențiunile mele printre mesajele necitite la deschidere; butonul duce la prima, apoi la următoarea, și dispare după ultima
  const mentiuniNecitite = necitite.index < 0 ? [] : afisate.slice(necitite.index).filter(m => pentruMine(m) && microsDin(m.created_at) > microsDin(conv.citDinainte))
  // + cele mai vechi decât pagina încărcată (motorul le știe din conv.mentiuniVechi și aduce paginile la apăsare)
  const incarcate = new Set(afisate.map(m => String(m.id)))
  const toateMentiunile = [...(conv.mentiuniVechi || []).map(m => String(m.id)).filter(id => !incarcate.has(id)), ...mentiuniNecitite.map(m => String(m.id))]
  const [vazute, setVazute] = useState({ chatId: null, ids: [] })   // ce am parcurs, legat de conversație (alt chat = de la capăt)
  const ramase = toateMentiunile.filter(id => vazute.chatId !== conv.chatId || !vazute.ids.includes(id))
  const [cautMentiune, setCautMentiune] = useState(null)            // conversația în care se aduc paginile până la mențiune
  const [saltLa, setSaltLa] = useState(null)                        // { chatId, id }: derularea se face după randarea mesajului
  const laMentiune = async () => {
    const id = ramase[0], chatId = conv.chatId
    if (!id || cautMentiune === chatId) return
    if (!incarcate.has(id)) {
      setCautMentiune(chatId)
      let r = 'oprit'
      try { r = await motor?.incarcaPanaLa(id) } finally { setCautMentiune(null) }
      // neterminat (eroare, altă conversație): butonul rămâne, se poate reapăsa; mesaj dispărut între timp: se trece peste el
      if (r !== 'gasit' && r !== 'disparut') return
    }
    setVazute(v => ({ chatId, ids: [...(v.chatId === chatId ? v.ids : []), id] }))
    setSaltLa({ chatId, id })
  }
  // ─── răspunsuri: citatul din bulă (citit LIVE din original), saltul la original + evidențierea scurtă, „Răspunde” la atingere ───
  const harta = new Map(conv.mesaje.map(x => [String(x.id), x]))
  const numeAutor = id => membri.get(id)?.name || 'Necunoscut'
  const [evidentiat, setEvidentiat] = useEvidentiere()
  const [cautCitat, setCautCitat] = useState(null)
  const [atins, setAtins] = useState({ chatId: null, id: null })    // bula atinsă pe telefon (arată „Răspunde”), legată de conversație
  const raspunsuriActive = !!onRaspunde && st.suportClientId !== false
  const redus = miscareRedusa()
  const laCitat = async id => {
    const k = String(id), chatId = conv.chatId
    if (cautCitat === chatId) return
    if (!incarcate.has(k)) {
      setCautCitat(chatId)
      let r = 'oprit'
      try { r = await motor?.incarcaPanaLa(k) } finally { setCautCitat(null) }
      if (r !== 'gasit') return                                       // eroare / altă conversație: se poate apăsa din nou
    }
    if (motor?.stare?.()?.conv?.chatId !== chatId) return             // L24: omul a schimbat conversația între timp
    setSaltLa({ chatId, id: k })
    setEvidentiat({ chatId, id: k })
  }
  const citatPentru = m => {
    if (m.reply_to_id == null) return null
    const o = originalCitat(st, m.reply_to_id, harta)
    const info = descrieCitat(o, { uid, numeAutor })
    const culoare = o && typeof o === 'object' && o.sender_id === uid ? T.accent : culoareNume(o?.sender_id, T)
    return { info, culoare, onApasa: () => laCitat(m.reply_to_id), onReincearca: () => motor?.reincarcaCitate?.() }
  }

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const p = prev.current
    const ultimMsg = afisate[afisate.length - 1]
    const initial = p.chatId !== conv.chatId || (conv.incarcat && !p.incarcat)
    if (initial) {
      // la deschidere: la primul necitit (ca WhatsApp), altfel jos
      if (sepRef.current) el.scrollTop = Math.max(0, sepRef.current.offsetTop - 80)
      else el.scrollTop = el.scrollHeight
      setNoiSub(0)
    } else if (primul !== p.primul && ultim === p.ultim && p.inaltime) {
      el.scrollTop = el.scrollHeight - p.inaltime + p.sus           // mesaje mai vechi adăugate sus: rămâi pe loc
    } else if (ultim !== p.ultim) {
      if (p.jos || ultimMsg?.local || ultimMsg?.sender_id === uid) el.scrollTop = el.scrollHeight
      else setNoiSub(n => n + 1)
    } else if (ramaneJos(p, el.clientHeight)) el.scrollTop = el.scrollHeight   // tastatura a schimbat înălțimea în aceeași randare
    const jos = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    prev.current = { chatId: conv.chatId, incarcat: conv.incarcat, primul, ultim, inaltime: el.scrollHeight, sus: el.scrollTop, jos, vizibil: el.clientHeight }
    if (jos && departe) setDeparte(false)
  })
  // după efectul de mai sus (care ține locul la aducerea paginilor vechi): derularea la mențiunea cerută
  useLayoutEffect(() => {
    if (!saltLa) return
    const el = ref.current
    const nod = saltLa.chatId === conv.chatId && el?.querySelector(`[data-mesaj-id="${saltLa.id.replace(/[^\w:-]/g, '')}"]`)
    if (nod) { el.scrollTop = Math.max(0, nod.offsetTop - 80); prev.current = { ...prev.current, sus: el.scrollTop, jos: el.scrollHeight - el.scrollTop - el.clientHeight < 80 } }
    // mesajul la care s-a sărit primește focusul (cititoare de ecran / tastatură), fără să se mai deruleze încă o dată
    if (nod && evidentiat && evidentiat.chatId === saltLa.chatId && evidentiat.id === saltLa.id) { try { nod.focus?.({ preventScroll: true }) } catch { /* nimic */ } }
    setSaltLa(null)
  }, [saltLa, conv.chatId])
  const laDerulare = () => {
    const el = ref.current
    if (!el) return
    if (ramaneJos(prev.current, el.clientHeight)) el.scrollTop = el.scrollHeight
    const jos = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    prev.current = { ...prev.current, inaltime: el.scrollHeight, sus: el.scrollTop, jos, vizibil: el.clientHeight }
    setDeparte(!jos && el.scrollHeight - el.scrollTop - el.clientHeight > 300)
    if (jos) setNoiSub(0)
    if (el.scrollTop < 40 && conv.areMaiVechi && !conv.incarcaVechi) motor?.incarcaMaiVechi()
  }
  // tastatura / rotirea telefonului schimbă înălțimea: cine era la ultimul mesaj rămâne la ultimul mesaj
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const o = new ResizeObserver(() => {
      if (!ramaneJos(prev.current, el.clientHeight)) return
      el.scrollTop = el.scrollHeight
      prev.current = { ...prev.current, sus: el.scrollTop, vizibil: el.clientHeight }
    })
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const saltJos = () => { const el = ref.current; if (el) { el.scrollTop = el.scrollHeight; setNoiSub(0); setDeparte(false) } }

  return (
    <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex' }}>
      <div ref={ref} onScroll={laDerulare} data-test="mesaje"
        style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '12px 6%', display: 'flex', flexDirection: 'column', gap: 2,
          background: T.fundalConv, backgroundImage: T.modelConv, backgroundSize: '18px 18px' }}>
        {conv.eroare ? (
          <div role="alert" style={{ textAlign: 'center', color: T.red, fontSize: 14, marginTop: 40 }}>
            Mesajele nu s-au putut încărca: {conv.eroare}
            <div><button onClick={() => motor?.deschideConversatie(conv.chatId, { fortat: true })} style={{ marginTop: 10, background: T.surface, border: `1px solid ${T.border2}`, color: T.text, borderRadius: 8, padding: '6px 14px', cursor: 'pointer', fontFamily: 'inherit' }}>Reîncearcă</button></div>
          </div>
        ) : !conv.incarcat && !afisate.length ? (
          <div style={{ textAlign: 'center', color: T.muted, fontSize: 15, marginTop: 50 }}>Se încarcă…</div>
        ) : (
          <>
            {conv.areMaiVechi && (
              <div style={{ textAlign: 'center', margin: '4px 0 8px' }}>
                <button onClick={() => motor?.incarcaMaiVechi()} disabled={conv.incarcaVechi}
                  style={{ background: T.surface, border: `1px solid ${T.border}`, color: T.muted, borderRadius: 14, padding: '5px 14px', fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', boxShadow: T.umbra }}>
                  {conv.incarcaVechi ? 'Se încarcă…' : '⬆ Mesaje mai vechi'}
                </button>
                {conv.eroareVechi && <div role="alert" style={{ color: T.red, fontSize: 12, marginTop: 4 }}>Nu s-au putut încărca: {conv.eroareVechi}</div>}
              </div>
            )}
            {afisate.length === 0 && <div style={{ textAlign: 'center', color: T.muted, fontSize: 15, marginTop: 50 }}>Niciun mesaj încă. Începe conversația! 👋</div>}
            {afisate.map((m, idx) => {
              const propriu = !!m.local || m.sender_id === uid
              const precedent = afisate[idx - 1]
              const ziNoua = !precedent || zi(precedent.created_at) !== zi(m.created_at)
              const aratExpeditor = ziNoua || idx === necitite.index || !precedent || precedent.sender_id !== m.sender_id || !!precedent.local !== !!m.local
              const nume = membri.get(m.sender_id)?.name || 'Necunoscut'
              const ev = !!evidentiat && evidentiat.chatId === conv.chatId && evidentiat.id === String(m.id)
              // răspuns doar la un mesaj confirmat de server (nu la unul încă în coadă)
              const poateRaspunde = raspunsuriActive && !m.local && raspunsPermis(st, conv.chatId, m.id, harta)
              return (
                <div key={m.id} data-mesaj-id={m.id} tabIndex={ev ? -1 : undefined} data-evidentiat={ev ? 'da' : undefined}
                  style={{ borderRadius: 8, background: ev ? T.selectat : 'transparent', transition: redus ? 'none' : 'background-color .5s', outline: 'none' }}>
                  {ziNoua && <Separator T={T}>{etichetaZi(m.created_at)}</Separator>}
                  {idx === necitite.index && (
                    <div ref={sepRef} data-test="separator-necitite" style={{ textAlign: 'center', margin: '8px -6%', padding: '5px 0', background: T.separator + 'cc' }}>
                      <span style={{ color: T.accent, fontSize: 12.5, fontWeight: 700 }}>{necitite.numar === 1 ? '1 mesaj necitit' : `${necitite.numar} mesaje necitite`}</span>
                    </div>
                  )}
                  <RandMesaj propriu={propriu} aratExpeditor={aratExpeditor} poateRaspunde={poateRaspunde} T={T}
                    atins={atins.chatId === conv.chatId && atins.id === String(m.id)}
                    onAtinge={() => setAtins(a => (a.chatId === conv.chatId && a.id === String(m.id) ? { chatId: null, id: null } : { chatId: conv.chatId, id: String(m.id) }))}
                    onRaspunde={() => { setAtins({ chatId: null, id: null }); onRaspunde?.(m) }}
                    bula={(bulaRef, langa) => (
                      <Bula m={m} propriu={propriu} numeExpeditor={nume} aratExpeditor={aratExpeditor} inGrup={inGrup}
                        url={m.imagine_path ? st.urlImagini[m.imagine_path]?.url : null} motor={motor} T={T} onDeschidePoza={onDeschidePoza}
                        numeMentiuni={numeMentiuni} pentruTine={pentruMine(m)}
                        doc={m.local ? (m.document ? m : null) : (st.docInfo?.[m.id] || null)}
                        docEroare={!m.local && !!st.docEroare?.[m.id]}
                        strain={!!(m.local && !m.imagine && !m.document && st.preluareManuala && m.stare === 'asteptare' && m.tab !== st.tabId)}
                        citat={citatPentru(m)} bulaRef={bulaRef} langa={langa} />
                    )} />
                </div>
              )
            })}
          </>
        )}
      </div>
      {ramase.length > 0 && (
        <button onClick={laMentiune} disabled={cautMentiune === conv.chatId} data-test="salt-mentiune" aria-label={`Mergi la mențiunea ta (${ramase.length} ${ramase.length === 1 ? 'rămasă' : 'rămase'})`}
          title="Mergi la mesajul care te menționează"
          style={{ position: 'absolute', right: 18, bottom: departe || noiSub > 0 ? 66 : 14, minWidth: 44, height: 44, borderRadius: 22, border: 'none', background: T.badge,
            color: T.badgeText, fontSize: 14, fontWeight: 800, cursor: 'pointer', boxShadow: '0 2px 6px rgba(0,0,0,.25)', padding: '0 12px', fontFamily: 'inherit' }}>
          {cautMentiune === conv.chatId ? '@ …' : `@ ${ramase.length}`}
        </button>
      )}
      {(departe || noiSub > 0) && (
        <button onClick={saltJos} aria-label="Salt la ultimul mesaj" title="Salt la ultimul mesaj"
          style={{ position: 'absolute', right: 18, bottom: 14, width: 42, height: 42, borderRadius: '50%', border: `1px solid ${T.border}`, background: T.surface, color: T.muted,
            fontSize: 20, cursor: 'pointer', boxShadow: '0 2px 6px rgba(0,0,0,.25)' }}>
          ⌄{noiSub > 0 && <span style={{ position: 'absolute', top: -6, right: -4, background: T.badge, color: T.badgeText, borderRadius: 10, fontSize: 11, fontWeight: 800, padding: '1px 6px' }}>{noiSub}</span>}
        </button>
      )}
    </div>
  )
}

// ─── compozitorul (ciornă pe conversație, Enter trimite, Shift+Enter rând nou, Ctrl+V poză → previzualizare) ──
// meniul agrafei: Poză (galeria), Cameră (doar pe telefon), Document (Fișiere / Drive pe Android, Fișiere pe iPhone: accept fără image/*)
function MeniuAgrafa({ deschis, onInchide, onAlege, mobil, docSuport, cuLocatie = false, T }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!deschis) return undefined
    const afara = e => { if (ref.current && !ref.current.contains(e.target)) onInchide() }
    const tasta = e => { if (e.key === 'Escape') onInchide() }
    document.addEventListener('mousedown', afara)
    document.addEventListener('touchstart', afara)
    window.addEventListener('keydown', tasta)
    return () => { document.removeEventListener('mousedown', afara); document.removeEventListener('touchstart', afara); window.removeEventListener('keydown', tasta) }
  }, [deschis, onInchide])
  if (!deschis) return null
  const optiune = (cheie, iconita, eticheta, activ = true) => (
    <button key={cheie} role="menuitem" data-test={`agrafa-${cheie}`} disabled={!activ} onClick={() => { if (activ) onAlege(cheie) }}
      style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', background: 'transparent', border: 'none', color: activ ? T.text : T.dim,
        padding: '10px 14px', fontSize: 14.5, cursor: activ ? 'pointer' : 'default', fontFamily: 'inherit', textAlign: 'left' }}>
      <span aria-hidden="true" style={{ fontSize: 20 }}>{iconita}</span><span>{eticheta}</span>
    </button>
  )
  return (
    <div ref={ref} role="menu" aria-label="Atașează" data-test="meniu-agrafa"
      style={{ position: 'absolute', bottom: 'calc(100% + 6px)', left: 0, zIndex: 30, minWidth: 210, maxWidth: 'calc(100vw - 24px)', background: T.surface,
        border: `1px solid ${T.border2}`, borderRadius: 12, boxShadow: '0 6px 20px rgba(0,0,0,.25)', padding: '4px 0' }}>
      {optiune('poza', '🖼️', 'Poză')}
      {mobil && optiune('camera', '📷', 'Cameră')}
      {docSuport === false ? optiune('document', '📄', 'Document: indisponibil deocamdată', false) : optiune('document', '📄', 'Document')}
      {cuLocatie && optiune('locatie', '📍', 'Trimite locația')}
    </div>
  )
}

// lista mențiunilor, deasupra casetei: membrii conversației filtrați pe ce s-a scris după „@” (listbox; ținte de 44 px; apăsarea NU ia
// focusul casetei, ca tastatura telefonului să rămână deschisă)
function ListaMentiuni({ propuse, selectat, onAlege, idLista, T }) {
  useEffect(() => {
    const el = typeof document !== 'undefined' ? document.getElementById(`${idLista}-${selectat}`) : null
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [selectat, idLista])
  const tine = e => e.preventDefault()
  return (
    <div id={idLista} role="listbox" aria-label="Menționează un membru" data-test="lista-mentiuni"
      style={{ position: 'absolute', left: 12, right: 12, bottom: 'calc(100% + 4px)', zIndex: 30, maxHeight: 'min(240px, 40vh)', overflowY: 'auto', background: T.surface,
        border: `1px solid ${T.border2}`, borderRadius: 12, boxShadow: '0 6px 20px rgba(0,0,0,.25)', padding: '4px 0' }}>
      {propuse.map((m, i) => (
        <div key={m.user_id} id={`${idLista}-${i}`} role="option" aria-selected={i === selectat} data-test="optiune-mentiune"
          onPointerDown={tine} onMouseDown={tine} onClick={() => onAlege(m)}
          style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, padding: '0 14px', cursor: 'pointer', fontSize: 14.5, color: T.text,
            background: i === selectat ? T.selectat : 'transparent' }}>
          <Avatar name={m.nume} userId={m.user_id} size={28} T={T} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.nume}</span>
        </div>
      ))}
    </div>
  )
}

// raspuns = { chatId, id, info, valid, culoare } (bara de citat) sau null; onRenuntaRaspuns(raspuns) o închide; casetaRef = caseta de scris
// (focusul se pune pe ea chiar în gestul omului, ca telefonul să deschidă tastatura unde browserul permite)
export function Compozitor({ motor, chatId, mobil, T = PALETA_INCHISA, autoFocus = true, onPoza, onDocument, onLocatie = null, docSuport = null, membri = [], uid = null,
  raspuns = null, onRenuntaRaspuns = null, casetaRef = null, vocal = false, mediuVocal = null }) {
  const [text, setText] = useState(() => (motor ? motor.ciorna(chatId) : ''))
  const [eroare, setEroare] = useState(null)
  const [meniu, setMeniu] = useState(false)
  // mesajul vocal (etapa 3): bara de înregistrare înlocuiește caseta cât e deschisă; o înregistrare rămasă de la o filă închisă se spune
  const [inregistrare, setInregistrare] = useState(false)
  const [pierduta, setPierduta] = useState(null)
  useEffect(() => { setInregistrare(false) }, [chatId])
  useEffect(() => {
    if (!uid) return
    let stocare = null
    try { stocare = globalThis.localStorage } catch { stocare = null }
    const p = inregistrarePierduta(stocare, uid)
    if (p) setPierduta(p)
  }, [uid])
  // mențiuni: poziția cursorului (citită la fiecare schimbare / selecție, nu doar la taste: tastaturile de telefon compun cuvântul),
  // opțiunea evidențiată și „@”-ul închis cu Esc (lista revine doar la un „@” nou)
  const [cursor, setCursor] = useState(null)
  const [selectat, setSelectat] = useState(0)
  const [inchisLa, setInchisLa] = useState(null)
  const cursorDeSetat = useRef(null)
  const idLista = 'mentiuni' + useId()
  const activa = interogareActiva(text, cursor ?? text.length)
  const propuse = activa ? filtreazaMembri(membri.map(m => ({ ...m, nume: m.numeProfil })), activa.interogare, uid) : []
  const listaDeschisa = propuse.length > 0 && inchisLa !== activa.start
  const sel = Math.min(selectat, Math.max(0, propuse.length - 1))
  const inputIntern = useRef(null)
  const inputRef = casetaRef || inputIntern
  const fisierRef = useRef(null)
  const cameraRef = useRef(null)
  const documentRef = useRef(null)
  const inchideMeniu = useRef(() => setMeniu(false)).current
  const alege = cheie => {
    setMeniu(false)
    if (cheie === 'locatie') { onLocatie?.(); return }
    const r = cheie === 'poza' ? fisierRef : cheie === 'camera' ? cameraRef : documentRef
    r.current?.click()
  }
  const document_ = fisier => {
    if (!fisier) return
    const imagine = imagineCaPoza(fisier)          // jpg / png… ales din „Document”: pleacă pe calea pozelor, cu previzualizare
    if (imagine || !onDocument) { poza(imagine || fisier); return }
    onDocument?.(fisier)
  }
  useEffect(() => {
    setText(motor ? motor.ciorna(chatId) : '')
    setEroare(null); setCursor(null); setSelectat(0); setInchisLa(null)
    if (autoFocus) setTimeout(() => inputRef.current?.focus(), 50)
  }, [motor, chatId, autoFocus])
  // caseta crește cu textul (cel mult ~6 rânduri)
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight || 0, 150) + 'px'
  }, [text])
  // după alegerea unei mențiuni cursorul se pune după ea (la fiecare alegere, chiar dacă textul ar ieși la fel)
  const [alegeri, setAlegeri] = useState(0)
  useLayoutEffect(() => {
    const el = inputRef.current, c = cursorDeSetat.current
    cursorDeSetat.current = null
    if (el && c != null) { try { el.focus(); el.setSelectionRange(c, c) } catch { /* nimic */ } }
  }, [alegeri])
  // după o alegere, același eveniment de tastă (Enter / Tab) mai aduce un „select” cu poziția VECHE: se ignoră până se pune cursorul nou
  const citesteCursor = el => {
    if (cursorDeSetat.current != null) return
    const c = el?.selectionStart
    setCursor(Number.isInteger(c) && c === el.selectionEnd ? c : null)
  }
  const schimba = (v, el) => {
    setText(v); setEroare(null); motor?.scrieCiorna(chatId, v)
    const c = el && Number.isInteger(el.selectionStart) ? el.selectionStart : v.length
    setCursor(c); setSelectat(0)
    if (!interogareActiva(v, c)) setInchisLa(null)
  }
  const alegeMentiune = m => {
    if (!activa) return
    const r = inlocuiesteMentiune(text, activa.start, cursor ?? text.length, m.nume)
    cursorDeSetat.current = r.cursor
    schimba(r.text)
    setCursor(r.cursor); setAlegeri(n => n + 1)
  }
  // focus în casetă la alegerea unui mesaj de răspuns (și când gestul nu a putut-o face)
  const raspunsId = raspuns && raspuns.chatId === chatId ? raspuns.id : null
  useEffect(() => { if (raspunsId != null) inputRef.current?.focus() }, [raspunsId, inputRef])
  const trimite = () => {
    if (!motor || chatId == null) return
    const x = raspuns && raspuns.chatId === chatId ? raspuns : null
    // citatul pleacă doar dacă originalul e încă valabil (altfel bara spune deja „pleacă fără citat”)
    const r = motor.trimiteText(chatId, text, x?.valid ? { raspunsLa: x.id } : {})
    if (r.ok) { setText(''); motor.scrieCiorna(chatId, ''); if (x) onRenuntaRaspuns?.(x) } else if (r.motiv !== 'gol') setEroare(r.motiv)
    inputRef.current?.focus()
  }
  const poza = fisier => {
    if (!fisier) return
    if (!String(fisier.type || '').startsWith('image/')) { setEroare('Se pot trimite doar imagini.'); return }
    if (onPoza) { onPoza(fisier); return }
    const r = motor?.trimiteImagine(chatId, fisier, '')
    if (r && !r.ok) setEroare(r.motiv)
  }
  const poateTrimite = !!text.trim()
  const peste = text.trim().length > LUNGIME_MAXIMA
  // microfonul în locul lui „Trimite” cât caseta e goală (doar cu etapa 3 aplicată)
  const microfon = !!vocal && !poateTrimite && !!motor
  const ora = t => { try { return new Date(t).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' }) } catch { return '' } }
  const bandaPierduta = pierduta && (
    <div role="status" data-test="vocal-pierdut" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, color: T.yellow, marginBottom: 6 }}>
      <span style={{ flex: 1 }}>O înregistrare vocală{pierduta.inceput ? ` începută la ${ora(pierduta.inceput)}` : ''} nu s-a trimis: fila s-a închis și înregistrarea s-a pierdut.</span>
      <button type="button" onClick={() => setPierduta(null)} aria-label="Am înțeles" style={{ background: 'transparent', border: 'none', color: T.muted, fontSize: 18, lineHeight: 1, cursor: 'pointer' }}>×</button>
    </div>
  )
  if (inregistrare) {
    return (
      <div style={{ position: 'relative', padding: '8px 12px', paddingBottom: mobil ? 'calc(8px + env(safe-area-inset-bottom))' : 8, background: T.antet, borderTop: `1px solid ${T.border}` }}>
        {raspunsId != null && <BaraCitat info={raspuns.info} valid={raspuns.valid} culoare={raspuns.culoare} onRenunta={() => onRenuntaRaspuns?.(raspuns)} T={T} />}
        <InregistrareVocala motor={motor} chatId={chatId} uid={uid} raspuns={raspuns} onRenuntaRaspuns={onRenuntaRaspuns} T={T} mediu={mediuVocal}
          onInchide={() => { setInregistrare(false); setTimeout(() => inputRef.current?.focus(), 0) }} />
      </div>
    )
  }
  return (
    <div style={{ position: 'relative', padding: '8px 12px', paddingBottom: mobil ? 'calc(8px + env(safe-area-inset-bottom))' : 8, background: T.antet, borderTop: `1px solid ${T.border}` }}>
      {listaDeschisa && <ListaMentiuni propuse={propuse} selectat={sel} onAlege={alegeMentiune} idLista={idLista} T={T} />}
      {bandaPierduta}
      {raspunsId != null && <BaraCitat info={raspuns.info} valid={raspuns.valid} culoare={raspuns.culoare} onRenunta={() => { onRenuntaRaspuns?.(raspuns); inputRef.current?.focus() }} T={T} />}
      {(eroare || peste) && <div role="alert" style={{ color: T.red, fontSize: 12.5, marginBottom: 6 }}>{eroare || `Mesajul are ${text.trim().length} caractere; se pot trimite cel mult ${LUNGIME_MAXIMA}.`}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <input ref={fisierRef} type="file" accept="image/*" style={{ display: 'none' }} aria-label="Alege o poză"
          onChange={e => { const f = e.target.files?.[0]; if (f) poza(f); e.target.value = '' }} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} aria-label="Fă o poză"
          onChange={e => { const f = e.target.files?.[0]; if (f) poza(f); e.target.value = '' }} />
        <input ref={documentRef} type="file" accept={ACCEPT_DOCUMENTE} style={{ display: 'none' }} aria-label="Alege un document"
          onChange={e => { const f = e.target.files?.[0]; if (f) document_(f); e.target.value = '' }} />
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <button onClick={() => { const v = !meniu; setMeniu(v); if (v && docSuport !== true) motor?.verificaDocumente?.() }}
            title="Atașează o poză sau un document (sau trage fișierul aici)" aria-label="Atașează" aria-haspopup="menu" aria-expanded={meniu}
            style={{ background: meniu ? T.selectat : 'transparent', border: 'none', color: T.muted, borderRadius: 20, width: 42, height: 42, fontSize: 21, cursor: 'pointer' }}>📎</button>
          <MeniuAgrafa deschis={meniu} onInchide={inchideMeniu} onAlege={alege} mobil={mobil} docSuport={docSuport} cuLocatie={!!onLocatie} T={T} />
        </div>
        <textarea ref={inputRef} value={text} aria-label="Mesaj"
          aria-autocomplete="list" aria-expanded={listaDeschisa} aria-controls={listaDeschisa ? idLista : undefined}
          aria-activedescendant={listaDeschisa ? `${idLista}-${sel}` : undefined}
          onChange={e => schimba(e.target.value, e.target)}
          onSelect={e => citesteCursor(e.target)} onCompositionEnd={e => citesteCursor(e.target)}
          onKeyDown={e => {
            const compune = !!e.nativeEvent?.isComposing
            // (keyCode 229 singur nu înseamnă compunere: unele tastaturi Android îl trimit la orice tastă, inclusiv Enter)
            // cu lista deschisă: săgeți, Enter / Tab aleg (NU trimit), Esc închide
            if (listaDeschisa && !compune) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                const n = propuse.length
                setSelectat((sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n)
                return
              }
              if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); alegeMentiune(propuse[sel]); return }
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setInchisLa(activa.start); return }
            }
            // Esc (fără lista mențiunilor deschisă): renunță la răspuns
            if (e.key === 'Escape' && raspunsId != null && !compune) { e.preventDefault(); e.stopPropagation(); onRenuntaRaspuns?.(raspuns); return }
            if (e.key === 'Enter' && !e.shiftKey && !compune) { e.preventDefault(); trimite() }
          }}
          onPaste={e => {
            const item = [...(e.clipboardData?.items || [])].find(i => i.type?.startsWith('image/'))
            if (item) { e.preventDefault(); const f = item.getAsFile(); if (f) poza(f); return }
            // un fișier (nu poză) lipit din Explorer / Finder: document
            const f = [...(e.clipboardData?.files || [])][0]
            if (f && onDocument) { e.preventDefault(); document_(f) }
          }}
          placeholder="Scrie un mesaj" rows={1}
          style={{ flex: 1, background: T.caseta, border: `1px solid ${T.border}`, color: T.text, borderRadius: 10, padding: '10px 14px', fontSize: 15, fontFamily: 'inherit',
            resize: 'none', minHeight: 42, maxHeight: 150, outline: 'none', lineHeight: 1.4, boxSizing: 'border-box' }} />
        {microfon ? (
          // microfonul se cere DOAR la această apăsare (bara de înregistrare pornește înregistrarea)
          <button onClick={() => { setEroare(null); setMeniu(false); setInregistrare(true) }} aria-label="Înregistrează un mesaj vocal" title="Mesaj vocal" data-test="buton-microfon"
            style={{ background: T.accent, color: T.accentText, border: 'none', borderRadius: '50%', width: 42, height: 42, fontSize: 19, cursor: 'pointer', flexShrink: 0 }}>🎤</button>
        ) : (
          <button onClick={trimite} disabled={!poateTrimite} aria-label="Trimite" title="Trimite (Enter)"
            style={{ background: poateTrimite ? T.accent : T.border, color: T.accentText, border: 'none', borderRadius: '50%', width: 42, height: 42, fontSize: 18, fontWeight: 800,
              cursor: poateTrimite ? 'pointer' : 'default', flexShrink: 0 }}>➤</button>
        )}
      </div>
    </div>
  )
}

// ─── poza înainte de trimitere (Ctrl+V, tragere, 📎): previzualizare + text ──
// raspuns: bara de citat a conversației (poza pleacă și ea ca răspuns); arătată și aici, previzualizarea acoperă caseta
export function PrevizualizarePoza({ fisier, onTrimite, onRenunta, eroare = null, T = PALETA_INCHISA, raspuns = null, onRenuntaRaspuns = null }) {
  const [text, setText] = useState('')
  const [url, setUrl] = useState(null)
  const inputRef = useRef(null)
  useEffect(() => {
    let u = null
    try { u = URL.createObjectURL(fisier) } catch { u = null }
    setUrl(u)
    setTimeout(() => inputRef.current?.focus(), 30)
    return () => { try { if (u) URL.revokeObjectURL(u) } catch { /* nimic */ } }
  }, [fisier])
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onRenunta() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onRenunta])
  const trimite = () => onTrimite(text)
  return (
    <div role="dialog" aria-label="Trimite poza" style={{ position: 'absolute', inset: 0, zIndex: 20, background: T.antet, display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: `1px solid ${T.border}` }}>
        <button onClick={onRenunta} aria-label="Renunță" title="Renunță (Esc)" style={{ background: 'transparent', border: 'none', color: T.muted, fontSize: 24, cursor: 'pointer' }}>×</button>
        <div style={{ color: T.text, fontWeight: 700 }}>Previzualizare</div>
        <div style={{ color: T.dim, fontSize: 12.5, marginLeft: 'auto' }}>{fisier?.name || 'poză lipită'} · {Math.max(1, Math.round((fisier?.size || 0) / 1024))} KB</div>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: T.fundalConv }}>
        {url ? <img src={url} alt="previzualizare" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 6, boxShadow: T.umbra }} /> : <div style={{ color: T.muted }}>Previzualizarea nu e disponibilă</div>}
      </div>
      {/* refuzul trimiterii (ex. text prea lung) se vede AICI: previzualizarea acoperă restul conversației */}
      {(eroare || text.trim().length > LUNGIME_MAXIMA) && (
        <div role="alert" style={{ padding: '6px 14px', color: T.red, fontSize: 12.5, background: T.red + '12' }}>
          {eroare || `Textul are ${text.trim().length} caractere; se pot trimite cel mult ${LUNGIME_MAXIMA}.`}
        </div>
      )}
      {raspuns && (
        <div style={{ padding: '8px 14px 0' }}>
          <BaraCitat info={raspuns.info} valid={raspuns.valid} culoare={raspuns.culoare} onRenunta={() => onRenuntaRaspuns?.(raspuns)} T={T} />
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, padding: '10px 14px', borderTop: `1px solid ${T.border}`, alignItems: 'center' }}>
        <input ref={inputRef} value={text} onChange={e => setText(e.target.value)} aria-label="Text pentru poză" placeholder="Adaugă un text (opțional)"
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); trimite() } }}
          style={{ flex: 1, background: T.caseta, border: `1px solid ${T.border}`, color: T.text, borderRadius: 10, padding: '10px 14px', fontSize: 15, fontFamily: 'inherit', outline: 'none' }} />
        <button onClick={trimite} aria-label="Trimite poza" style={{ background: T.accent, color: T.accentText, border: 'none', borderRadius: '50%', width: 46, height: 46, fontSize: 19, cursor: 'pointer' }}>➤</button>
      </div>
    </div>
  )
}

// ─── poza mare ──────────────────────────────────────────────────────────────
export function PozaMare({ url, onInchide }) {
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onInchide() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onInchide])
  return (
    <div role="dialog" aria-label="Poza mare" onClick={onInchide}
      style={{ position: 'fixed', inset: 0, zIndex: 10010, background: 'rgba(5,10,18,.92)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, padding: 12 }}>
        <a href={url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} style={{ color: '#E6EDF3', fontSize: 14, textDecoration: 'none', padding: '6px 10px', border: '1px solid #30363D', borderRadius: 8 }}>Deschide originalul ↗</a>
        <button onClick={onInchide} aria-label="Închide" style={{ background: 'transparent', border: 'none', color: '#E6EDF3', fontSize: 28, cursor: 'pointer', lineHeight: 1 }}>×</button>
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 20px 20px' }}>
        <img src={url} alt="poză mărită" onClick={e => e.stopPropagation()} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
      </div>
    </div>
  )
}

// ─── bandă de stare: fără internet, coadă doar în memorie, citit eșuat ──────
export function BandaStare({ st, T = PALETA_INCHISA }) {
  const inAsteptare = st.coada.filter(x => x.stare === 'asteptare').length + st.imagini.filter(x => x.stare === 'asteptare').length
    + (st.documente || []).filter(x => x.stare === 'asteptare').length
  const randuri = []
  if (!st.online) randuri.push(`Fără internet${inAsteptare ? `: ${inAsteptare} ${inAsteptare === 1 ? 'mesaj pleacă' : 'mesaje pleacă'} singure când revine` : ''}.`)
  const necunoscute = st.coada.filter(x => x.stare === 'necunoscut').length
  if (necunoscute) randuri.push(`${necunoscute === 1 ? 'Un mesaj nu a fost confirmat' : `${necunoscute} mesaje nu au fost confirmate`} de server: verifică-le în conversație.`)
  if (st.coadaDoarInMemorie) randuri.push('Mesajele netrimise nu se pot păstra pe acest dispozitiv: nu închide fereastra până nu pleacă.')
  if (st.eroareCitit) randuri.push(`Conversația nu s-a putut marca citită: ${st.eroareCitit}`)
  if (!randuri.length) return null
  return (
    <div role="status" style={{ padding: '6px 14px', background: T.yellow + '1f', borderBottom: `1px solid ${T.yellow}55`, color: T.yellow, fontSize: 12.5 }}>
      {randuri.map((r, i) => <div key={i}>{r}</div>)}
    </div>
  )
}

// ─── corpul conversației: mesaje + compozitor + poză (previzualizare / mare) + tragere ──
const areFisiereTrase = e => [...(e.dataTransfer?.items || [])].some(i => i.kind === 'file' && String(i.type || '').startsWith('image/'))
  || [...(e.dataTransfer?.types || [])].includes('Files')
// cuLocatie: „Trimite locația” în meniul agrafei (Chat Web Gazpet; panoul din ERP nu o are)
export function CorpConversatie({ motor, st, uid, T = PALETA_INCHISA, mobil, inGrup = true, cuLocatie = false }) {
  const [poza, setPoza] = useState(null)
  const [pozaMare, setPozaMare] = useState(null)
  const [trage, setTrage] = useState(false)
  const [eroare, setEroare] = useState(null)
  const [eroarePoza, setEroarePoza] = useState(null)   // refuzul trimiterii pozei: arătat ÎN previzualizare (care acoperă restul)
  const [locatie, setLocatie] = useState(false)
  // răspunsul în lucru: { chatId, id } — legat de conversație (la schimbare se golește; până atunci nu se arată în alta)
  const [raspuns, setRaspuns] = useState(null)
  const casetaRef = useRef(null)
  const chatId = st.conv.chatId
  // conversația în doi (etapa 3): fără mențiuni sugerate; colegul inactiv / șters = doar citire
  const chatInfo = st.chats.find(c => c.id === chatId) || null
  const direct = !!chatInfo?.direct
  const doarCitire = direct && chatInfo.poate_scrie === false
  const chatCurent = useRef(chatId)
  chatCurent.current = chatId
  useEffect(() => { setPoza(null); setPozaMare(null); setTrage(false); setEroare(null); setEroarePoza(null); setLocatie(false); setRaspuns(null) }, [chatId])
  const inchideLocatie = useRef(() => setLocatie(false)).current
  const raspunsAici = raspuns && raspuns.chatId === chatId ? raspuns : null
  const infoRaspuns = (() => {
    if (!raspunsAici) return null
    const o = originalCitat(st, raspunsAici.id)
    const numeAutor = id => st.membri.find(x => x.user_id === id)?.name || 'Necunoscut'
    return { ...raspunsAici, info: descrieCitat(o, { uid, numeAutor }), valid: raspunsPermis(st, chatId, raspunsAici.id),
      culoare: o && typeof o === 'object' && o.sender_id === uid ? T.accent : culoareNume(o?.sender_id, T) }
  })()
  // alegerea mesajului: focusul în casetă CHIAR în gestul omului (telefonul deschide tastatura unde browserul permite)
  const raspundeLa = m => {
    if (!m || m.local || chatId == null) return
    setRaspuns({ chatId, id: Number(m.id) })
    try { casetaRef.current?.focus() } catch { /* nimic */ }
  }
  const renuntaRaspuns = x => setRaspuns(cur => (!x || (cur && cur.chatId === x.chatId && cur.id === x.id) ? null : cur))
  // poza / documentele: citatul îl ia PRIMUL fișier trimis (mai multe trase odată = doar primul e răspuns); refuzul local îl repune
  const raspunsRef = useRef(null)
  raspunsRef.current = raspunsAici
  const iaRaspuns = () => {
    const x = raspunsRef.current
    raspunsRef.current = null
    if (!x) return null
    renuntaRaspuns(x)
    const stAcum = motor?.stare?.() || st
    return { ...x, raspunsLa: raspunsPermis(stAcum, x.chatId, x.id) ? x.id : null }
  }
  const repuneRaspuns = x => { if (x && chatCurent.current === x.chatId) setRaspuns(cur => cur || { chatId: x.chatId, id: x.id }) }
  // document: verificările (tip, mărime, conținut) ÎNAINTE de încărcare; refuzul se arată doar dacă omul e tot în conversația aceea (L24)
  const alegeDocument = async f => {
    if (!f || !motor) return
    const id = chatId
    const x = iaRaspuns()
    const r = await motor.trimiteDocument(id, f, x?.raspunsLa != null ? { raspunsLa: x.raspunsLa } : {})
    if (chatCurent.current !== id) return
    if (r && !r.ok) repuneRaspuns(x)
    setEroare(r && !r.ok ? (r.motiv || 'Documentul nu s-a putut trimite.') : null)
  }
  // tragere: pozele → previzualizare (prima), restul → documente (câte un mesaj fiecare, cel mult 10 odată)
  const lasaFisiere = fisiere => {
    let pozaAleasa = false, docs = 0
    for (const f of fisiere) {
      if (ePoza(f)) { if (!pozaAleasa) { pozaAleasa = true; alegePoza(f) } }
      else if (docs < 10) { docs++; alegeDocument(f) }
    }
  }
  const alegePoza = f => {
    if (!f) return
    if (!String(f.type || '').startsWith('image/')) { setEroare('Se pot trimite doar imagini.'); return }
    setEroare(null); setEroarePoza(null); setPoza(f)
  }
  const trimitePoza = text => {
    const x = iaRaspuns()
    const r = motor?.trimiteImagine(chatId, poza, text, x?.raspunsLa != null ? { raspunsLa: x.raspunsLa } : {})
    if (r && !r.ok) { repuneRaspuns(x); setEroarePoza(r.motiv || 'Poza nu s-a putut trimite.'); return }
    setEroarePoza(null); setPoza(null)
  }
  return (
    <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
      onDragEnter={e => { if (areFisiereTrase(e)) { e.preventDefault(); setTrage(true) } }}
      onDragOver={e => { if (areFisiereTrase(e)) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy' } }}
      onDragLeave={e => { if (!e.relatedTarget || !e.currentTarget.contains(e.relatedTarget)) setTrage(false) }}
      onDrop={e => { e.preventDefault(); setTrage(false); lasaFisiere([...(e.dataTransfer?.files || [])]) }}>
      <BandaStare st={st} T={T} />
      {eroare && <div role="alert" style={{ padding: '6px 14px', color: T.red, fontSize: 12.5, background: T.red + '12' }}>{eroare}</div>}
      <MesajeConversatie motor={motor} st={st} uid={uid} T={T} inGrup={inGrup && !direct} onDeschidePoza={url => setPozaMare(url)} onRaspunde={doarCitire ? null : raspundeLa} />
      {doarCitire ? (
        // colegul nu mai are cont activ: conversația se citește, scrierea e refuzată de server; se spune clar, fără casetă
        <div role="status" data-test="direct-doar-citire" style={{ padding: '12px 16px', paddingBottom: mobil ? 'calc(12px + env(safe-area-inset-bottom))' : 12,
          background: T.antet, borderTop: `1px solid ${T.border}`, color: T.muted, fontSize: 13.5, textAlign: 'center', lineHeight: 1.45 }}>
          {MOTIV_COLEG_INACTIV}
        </div>
      ) : (
        // în doi: fără sugestii „@” (mențiunea nu ajută între doi; un „@” scris de mână rămâne text obișnuit)
        <Compozitor motor={motor} chatId={chatId} mobil={mobil} T={T} onPoza={alegePoza} onDocument={alegeDocument} docSuport={st.docSuport}
          onLocatie={cuLocatie ? () => setLocatie(true) : null} membri={!direct && st.membriChatId === chatId ? st.membri : []} uid={uid}
          raspuns={infoRaspuns} onRenuntaRaspuns={renuntaRaspuns} casetaRef={casetaRef} vocal={st.et3 === true} />
      )}
      {/* locația e un mesaj text: pleacă și ea ca răspuns (ia și consumă bara, ca textul / poza; refuzul local o repune) */}
      {locatie && chatId != null && <FereastraLocatie motor={motor} chatId={chatId} T={T} onInchide={inchideLocatie}
        raspuns={infoRaspuns} onRenuntaRaspuns={renuntaRaspuns} iaRaspuns={iaRaspuns} repuneRaspuns={repuneRaspuns} />}
      {trage && (
        <div data-test="zona-tragere" style={{ position: 'absolute', inset: 0, zIndex: 15, background: T.antet + 'ee', border: `3px dashed ${T.accent}`, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <div style={{ color: T.accent, fontSize: 18, fontWeight: 700 }}>Lasă fișierul aici</div>
        </div>
      )}
      {poza && <PrevizualizarePoza fisier={poza} T={T} eroare={eroarePoza} onTrimite={trimitePoza} onRenunta={() => { setEroarePoza(null); setPoza(null) }}
        raspuns={infoRaspuns} onRenuntaRaspuns={renuntaRaspuns} />}
      {pozaMare && <PozaMare url={pozaMare} onInchide={() => setPozaMare(null)} />}
    </div>
  )
}
