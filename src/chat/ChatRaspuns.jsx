// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: RĂSPUNSUL LA UN MESAJ, partea de ecran (logica în chatRaspuns.js). Fără cereri: citește starea motorului.
//   - useGlisareRaspuns: glisarea spre dreapta pe o bulă (telefon): bula urmează degetul până la o limită, apare săgeata, la prag o
//     vibrație scurtă (dacă există), eliberarea peste prag = răspuns, sub prag = revine. Derularea verticală, apăsarea pe poze /
//     documente / legături, selecția textului, gestul „înapoi” de la margine și tragerea cu două degete rămân ale browserului
//     (touch-action: pan-y pinch-zoom; direcția se decide la începutul gestului). Un singur mesaj odată; pointercancel = revine.
//   - ButonRaspunde: „Răspunde” la trecerea mouse-ului / focus (tastatură) / atingere pe telefon (calea fără gest).
//   - CitatInBula: autorul + cel mult 2 rânduri din original, apăsarea duce la el; șters / indisponibil fără conținutul vechi.
//   - BaraCitat: deasupra casetei de scris, cu „Renunță” (și Esc din casetă).
// Textul vine din conținutul mesajelor: se pune ca text React (niciun HTML din conținut).
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { incepeGest, miscaGest, terminaGest, PRAG_RASPUNS } from './chatRaspuns.js'

/** prefers-reduced-motion: fără animații de revenire / evidențiere (bula tot urmează degetul: e mișcarea omului) */
export function miscareRedusa() {
  try { return !!globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches } catch { return false }
}

// degetele de pe ecran (toată pagina) și gestul în curs: un singur mesaj odată; al doilea deget oprește gestul (ciupire / două degete)
// Numărarea e la nivelul ferestrei (faza de captură, deci înaintea oricărui rând), cât e montat chat-ul (useDegetePagina): un deget pus
// oriunde (fundal, caseta de scris, antet) se numără, iar al doilea anulează gestul în curs, oriunde ar fi. Curățare: degetul ridicat /
// anulat oriunde, pierderea focusului ferestrei, fila ascunsă; un deget „principal” nou (isPrimary) înseamnă că nu mai e altul pe ecran.
const degete = new Set()
let gestActiv = null                 // { anuleaza } al rândului care glisează acum
let montari = 0, scoateAscultatori = null
function degetPus(e) {
  if (!e || e.pointerType === 'mouse') return
  if (e.isPrimary === true) degete.clear()              // primul deget al unei atingeri noi: cele rămase nenumărate (pierdute) nu mai contează
  degete.add(e.pointerId)
  if (degete.size > 1 || e.isPrimary === false) gestActiv?.anuleaza()
}
function urmaresteDegete() {
  if (scoateAscultatori || typeof window === 'undefined' || !window.addEventListener) return
  const scoate = e => { degete.delete(e.pointerId) }
  const goleste = () => { degete.clear(); gestActiv?.anuleaza() }
  const laVizibil = () => { if (globalThis.document?.visibilityState === 'hidden') goleste() }
  window.addEventListener('pointerdown', degetPus, true)
  window.addEventListener('pointerup', scoate, true)
  window.addEventListener('pointercancel', scoate, true)
  window.addEventListener('blur', goleste)
  globalThis.document?.addEventListener?.('visibilitychange', laVizibil)
  scoateAscultatori = () => {
    window.removeEventListener('pointerdown', degetPus, true)
    window.removeEventListener('pointerup', scoate, true)
    window.removeEventListener('pointercancel', scoate, true)
    window.removeEventListener('blur', goleste)
    globalThis.document?.removeEventListener?.('visibilitychange', laVizibil)
    scoateAscultatori = null
    degete.clear()
  }
}
/** cât e montat chat-ul (lista mesajelor): degetele se numără pe toată pagina; la demontarea ultimei liste ascultătorii se scot */
export function useDegetePagina() {
  useEffect(() => {
    montari++
    urmaresteDegete()
    return () => { if (--montari <= 0) { montari = 0; scoateAscultatori?.() } }
  }, [])
}

/** câmpuri în care apăsarea nu pornește glisarea (scrierea, alegerea) */
const FARA_GLISARE = 'input, textarea, select, [contenteditable="true"]'
/** ținte cu acțiunea lor la apăsare (poze, documente, legături, butoane): atingerea lor nu arată „Răspunde” */
const TINTE_PROPRII = 'button, a, img, input, textarea, select, [role="button"], [data-test="citat"]'

function textSelectat() {
  try { const s = window.getSelection?.(); return !!s && !s.isCollapsed && String(s).length > 0 } catch { return false }
}

/**
 * Gestul pe un rând de mesaj. activ = se poate răspunde la mesaj (confirmat de server). Întoarce: handlers pentru rând, bulaRef (elementul
 * care se mișcă) și sagRef (săgeata care apare). onAtinge = o atingere simplă pe bulă (telefon): arată / ascunde „Răspunde”.
 */
export function useGlisareRaspuns({ activ, onRaspunde, onAtinge }) {
  const bulaRef = useRef(null)
  const sagRef = useRef(null)
  const gest = useRef(null)
  const eu = useRef(null)
  const oprireClick = useRef(false)
  const ultimTip = useRef(null)
  const cb = useRef({ onRaspunde, onAtinge })
  cb.current = { onRaspunde, onAtinge }

  const aplica = (dep, prag, revenire) => {
    const b = bulaRef.current, s = sagRef.current
    if (b) {
      b.style.transition = revenire && !miscareRedusa() ? 'transform .18s ease-out' : 'none'
      b.style.transform = dep ? `translateX(${dep}px)` : ''
    }
    if (s) {
      s.style.opacity = String(Math.max(0, Math.min(1, dep / PRAG_RASPUNS)))
      s.style.transform = prag ? 'scale(1.15)' : 'scale(0.85)'
    }
  }
  const elibereaza = () => { gest.current = null; if (gestActiv === eu.current) gestActiv = null; eu.current = null }
  const revino = () => { elibereaza(); aplica(0, false, true) }
  // demontare în timpul gestului (alt chat, mesaj dispărut): lacătul comun nu rămâne ținut
  useEffect(() => () => { if (eu.current && gestActiv === eu.current) gestActiv = null }, [])

  const onPointerDown = e => {
    ultimTip.current = e.pointerType || null
    if (e.pointerType === 'mouse') return
    // degetul e deja numărat de ascultătorul ferestrei (captură, pus de lista mesajelor); fără listă montată, îl numără doar rândul
    if (!scoateAscultatori) degetPus(e)
    if (degete.size > 1 || e.isPrimary === false) { gestActiv?.anuleaza(); return }   // două degete: nicio glisare (nici cea începută)
    if (!activ || gestActiv) return
    if (e.target?.closest?.(FARA_GLISARE)) return
    const g = incepeGest({ x: e.clientX, y: e.clientY, t: e.timeStamp, latime: window.innerWidth, pointeri: degete.size, tip: e.pointerType, selectie: textSelectat() })
    if (!g) return
    gest.current = { ...g, pointerId: e.pointerId }
    eu.current = { anuleaza: revino }
    gestActiv = eu.current
  }
  const onPointerMove = e => {
    const g = gest.current
    if (!g || e.pointerId !== g.pointerId) return
    const n = miscaGest(g, { x: e.clientX, y: e.clientY, t: e.timeStamp })
    if (n.faza === 'abandonat') { revino(); return }               // derulare / spre stânga / apăsare lungă: a browserului
    gest.current = { ...n, pointerId: g.pointerId }
    if (n.faza !== 'orizontal') return
    if (g.faza !== 'orizontal') { try { e.currentTarget?.setPointerCapture?.(e.pointerId) } catch { /* fără captură: gestul merge și așa */ } }
    aplica(n.deplasare, n.pragAtins, false)
    if (n.vibreaza) { try { globalThis.navigator?.vibrate?.(12) } catch { /* fără vibrație */ } }
  }
  const onPointerUp = e => {
    degete.delete(e.pointerId)
    const g = gest.current
    if (!g || e.pointerId !== g.pointerId) return
    const rez = terminaGest(g)
    if (g.faza === 'orizontal') { oprireClick.current = true; setTimeout(() => { oprireClick.current = false }, 400) }
    revino()
    if (rez === 'raspunde') cb.current.onRaspunde?.()
  }
  const onPointerCancel = e => {
    degete.delete(e.pointerId)
    if (gest.current && e.pointerId === gest.current.pointerId) revino()
  }
  // după o glisare, clicul care ar urma (pe poză / legătură) nu se mai face
  const onClickCapture = e => { if (oprireClick.current) { oprireClick.current = false; e.stopPropagation(); e.preventDefault() } }
  const onClick = e => {
    if (ultimTip.current !== 'touch' && ultimTip.current !== 'pen') return
    if (!activ || e.target?.closest?.(TINTE_PROPRII) || textSelectat()) return
    cb.current.onAtinge?.()
  }
  return {
    bulaRef, sagRef,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture: onPointerCancel, onClickCapture, onClick },
  }
}

/** săgeata care apare în stânga bulei cât glisează (doar decor: butonul „Răspunde” e calea accesibilă) */
export function SageataGlisare({ sagRef, T }) {
  return (
    <span ref={sagRef} aria-hidden="true" data-test="sageata-raspuns"
      style={{ position: 'absolute', left: -38, top: '50%', marginTop: -15, width: 30, height: 30, borderRadius: '50%', background: T.surface, color: T.muted,
        boxShadow: T.umbra, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, opacity: 0, transform: 'scale(0.85)', pointerEvents: 'none' }}>↩</span>
  )
}

/** butonul „Răspunde” lângă bulă: vizibil la mouse / focus / atingere; ascuns rămâne accesibil de la tastatură (Tab îl arată) */
export function ButonRaspunde({ vizibil, propriu, onApasa, T }) {
  return (
    <button type="button" data-test="buton-raspunde" aria-label="Răspunde" title="Răspunde" onClick={onApasa} tabIndex={0}
      style={{ position: 'absolute', top: '50%', marginTop: -16, ...(propriu ? { right: 'calc(100% + 6px)' } : { left: 'calc(100% + 6px)' }),
        width: 32, height: 32, borderRadius: '50%', border: `1px solid ${T.border2}`, background: T.surface, color: T.muted, fontSize: 16, lineHeight: 1,
        cursor: 'pointer', boxShadow: T.umbra, padding: 0, fontFamily: 'inherit',
        opacity: vizibil ? 1 : 0, pointerEvents: vizibil ? 'auto' : 'none', transition: miscareRedusa() ? 'none' : 'opacity .12s' }}>↩</button>
  )
}

/** citatul din bulă: { stare, autor, rand } din descrieCitat; culoare = a autorului */
export function CitatInBula({ info, culoare, propriu, onApasa, onReincearca, T }) {
  const ok = info.stare === 'ok'
  const stil = { display: 'block', width: '100%', boxSizing: 'border-box', textAlign: 'left', border: 'none', borderLeft: `4px solid ${ok ? culoare : T.dim}`,
    background: propriu ? 'rgba(0,0,0,.13)' : T.nume === 'deschisa' ? 'rgba(11,31,58,.06)' : 'rgba(255,255,255,.07)', borderRadius: 6, padding: '4px 8px',
    margin: '0 0 4px', color: 'inherit', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.35, whiteSpace: 'normal', cursor: ok ? 'pointer' : 'default', minWidth: 120 }
  const text = (
    <span data-citat-text style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'break-word',
      opacity: ok ? 0.85 : 0.75, fontStyle: ok ? 'normal' : 'italic' }}>{info.rand}</span>
  )
  if (ok) {
    return (
      <button type="button" data-test="citat" data-citat-stare="ok" onClick={onApasa} aria-label={`Mergi la mesajul citat, de la ${info.autor}`} style={stil}>
        <span data-citat-autor style={{ display: 'block', fontWeight: 700, color: culoare, fontSize: 12.5 }}>{info.autor}</span>
        {text}
      </button>
    )
  }
  return (
    <div data-test="citat" data-citat-stare={info.stare} style={stil}>
      {text}
      {info.stare === 'eroare' && (
        <button type="button" onClick={onReincearca} style={{ marginTop: 3, background: 'transparent', border: `1px solid ${T.yellow}88`, color: T.yellow, borderRadius: 6,
          padding: '1px 8px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>Reîncearcă</button>
      )}
    </div>
  )
}

/** bara de deasupra casetei: la cine răspunzi + un rând; „Renunță”. valid = false: originalul a dispărut, mesajul pleacă fără citat */
export function BaraCitat({ info, valid, culoare, onRenunta, T }) {
  return (
    <div data-test="bara-citat" role="group" aria-label="Răspuns la un mesaj"
      style={{ display: 'flex', gap: 8, alignItems: 'center', background: T.caseta, border: `1px solid ${T.border}`, borderLeft: `4px solid ${valid ? culoare : T.dim}`,
        borderRadius: 8, padding: '6px 6px 6px 10px', marginBottom: 8 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        {valid && <div data-bara-autor style={{ fontSize: 12.5, fontWeight: 700, color: culoare }}>{info.autor}</div>}
        <div data-bara-text style={{ fontSize: 13, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontStyle: valid ? 'normal' : 'italic' }}>{info.rand}</div>
        {!valid && <div data-test="bara-fara-citat" style={{ fontSize: 12, color: T.yellow, marginTop: 2 }}>Mesajul tău pleacă fără citat.</div>}
      </div>
      <button type="button" onClick={onRenunta} aria-label="Renunță la răspuns" title="Renunță (Esc)" data-test="renunta-raspuns"
        style={{ background: 'transparent', border: 'none', color: T.muted, fontSize: 22, width: 34, height: 34, cursor: 'pointer', flexShrink: 0, lineHeight: 1 }}>×</button>
    </div>
  )
}

/** evidențierea scurtă a mesajului la care s-a sărit dintr-un citat (fără animație la prefers-reduced-motion) */
export function useEvidentiere(ms = 1600) {
  const [ev, setEv] = useState(null)
  useEffect(() => {
    if (!ev) return undefined
    const t = setTimeout(() => setEv(null), ms)
    return () => clearTimeout(t)
  }, [ev, ms])
  return [ev, setEv]
}
