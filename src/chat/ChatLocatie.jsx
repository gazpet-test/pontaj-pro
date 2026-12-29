// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: locația. (1) CardLocatie: bula unui mesaj care respectă EXACT contractul din chatLocatie.js (link „Deschide harta”
// într-o filă nouă, noopener; fără hartă încărcată în chat). (2) FereastraLocatie: „Trimite locația” din meniul agrafei — o singură
// poziție (getCurrentPosition, precizie mare, cu limită de timp; fără urmărire), confirmarea cu precizia în metri, apoi Trimite =
// mesaj TEXT prin calea obișnuită a motorului (trimiteText). Refuz / fără semnal / timp depășit = mesaj clar cu ce e de făcut.
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef, useCallback } from 'react'
import { textLocatie, metriPrecizie, textEroareLocatie, PIN } from './chatLocatie.js'
import { BaraCitat } from './ChatRaspuns.jsx'

export const OPTIUNI_POZITIE = Object.freeze({ enableHighAccuracy: true, timeout: 20000, maximumAge: 0 })

export function CardLocatie({ loc, propriu, T }) {
  return (
    <div data-test="card-locatie" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 6px 2px', minWidth: 220 }}>
      <span aria-hidden="true" style={{ fontSize: 30, lineHeight: 1, flexShrink: 0 }}>{PIN}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 14.5 }}>Locație</div>
        <div style={{ fontSize: 12, color: T.metaBula }}>precizie ±{loc.precizie} m</div>
        <a href={loc.url} target="_blank" rel="noopener noreferrer" data-test="deschide-harta"
          style={{ display: 'inline-block', marginTop: 6, fontSize: 13, fontWeight: 700, textDecoration: 'none', borderRadius: 6, padding: '4px 10px',
            color: propriu ? T.textBulaMea : T.accent, border: `1px solid ${propriu ? T.textBulaMea + '66' : T.accent}` }}>Deschide harta ↗</a>
      </div>
    </div>
  )
}

// geolocația ferestrei (citită la apel: testele o pun pe fereastra jsdom)
const geoImplicit = () => { try { return globalThis.window?.navigator?.geolocation || null } catch { return null } }

// raspuns / iaRaspuns / repuneRaspuns: bara de citat a conversației (ChatComponente → CorpConversatie). Locația e un mesaj text, deci
// pleacă ca răspuns la fel ca textul: la Trimite ia citatul (și închide bara), la refuzul local îl repune. Fără ele: fără citat.
export function FereastraLocatie({ motor, chatId, T, onInchide, geo = null, raspuns = null, onRenuntaRaspuns = null, iaRaspuns = null, repuneRaspuns = null }) {
  const [stare, setStare] = useState({ faza: 'cere' })        // cere | gata { lat, lng, precizie } | eroare { motiv }
  const [eroareTrimitere, setEroareTrimitere] = useState(null)
  // L24: fiecare cerere are generația ei; un răspuns venit după închidere / o cerere nouă nu mai schimbă nimic
  const generatie = useRef(0)
  const trimis = useRef(false)
  const cere = useCallback(() => {
    const g = ++generatie.current
    setStare({ faza: 'cere' }); setEroareTrimitere(null)
    const G = geo || geoImplicit()
    if (!G || typeof G.getCurrentPosition !== 'function') { setStare({ faza: 'eroare', motiv: textEroareLocatie(null) }); return }
    try {
      G.getCurrentPosition(
        p => {
          if (g !== generatie.current) return
          const lat = p?.coords?.latitude, lng = p?.coords?.longitude, precizie = metriPrecizie(p?.coords?.accuracy)
          if (textLocatie(lat, lng, precizie) == null) { setStare({ faza: 'eroare', motiv: textEroareLocatie({ code: 2 }) }); return }
          setStare({ faza: 'gata', lat, lng, precizie })
        },
        e => { if (g === generatie.current) setStare({ faza: 'eroare', motiv: textEroareLocatie(e) }) },
        OPTIUNI_POZITIE,
      )
    } catch { setStare({ faza: 'eroare', motiv: textEroareLocatie(null) }) }
  }, [geo])
  useEffect(() => { cere(); return () => { generatie.current++ } }, [cere])
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onInchide() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onInchide])
  const trimite = () => {
    if (trimis.current || stare.faza !== 'gata' || !motor) return
    const text = textLocatie(stare.lat, stare.lng, stare.precizie)
    if (!text) return
    trimis.current = true                       // dublu-clic: o singură trimitere
    const x = iaRaspuns ? iaRaspuns() : null
    const r = motor.trimiteText(chatId, text, x?.raspunsLa != null ? { raspunsLa: x.raspunsLa } : {})
    if (r?.ok) { onInchide(); return }
    repuneRaspuns?.(x)
    trimis.current = false
    setEroareTrimitere(r?.motiv || 'Locația nu s-a putut trimite.')
  }
  const btn = { border: 'none', borderRadius: 10, padding: '9px 16px', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }
  return (
    <div role="dialog" aria-label="Trimite locația" data-test="fereastra-locatie"
      style={{ position: 'absolute', inset: 0, zIndex: 20, background: 'rgba(5,10,18,.55)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div style={{ background: T.surface, color: T.text, width: '100%', maxWidth: 460, borderRadius: '14px 14px 0 0', padding: 18, boxSizing: 'border-box', boxShadow: '0 -6px 24px rgba(0,0,0,.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <span aria-hidden="true" style={{ fontSize: 22 }}>{PIN}</span>
          <div style={{ fontSize: 16, fontWeight: 800, flex: 1 }}>Trimite locația</div>
          <button type="button" onClick={onInchide} aria-label="Închide" style={{ background: 'transparent', border: 'none', color: T.muted, fontSize: 24, cursor: 'pointer' }}>×</button>
        </div>
        {stare.faza === 'cere' && <div role="status" style={{ fontSize: 14, color: T.muted, marginBottom: 14 }}>Se caută poziția… (dacă browserul întreabă, alege „Permite”)</div>}
        {stare.faza === 'eroare' && <div role="alert" data-test="eroare-locatie" style={{ fontSize: 14, color: T.red, marginBottom: 14, lineHeight: 1.45 }}>{stare.motiv}</div>}
        {stare.faza === 'gata' && (
          <div data-test="pozitie-gasita" style={{ fontSize: 14, marginBottom: 14, lineHeight: 1.5 }}>
            Poziția ta, cu precizie de <b>±{stare.precizie} m</b>.
            {stare.precizie > 100 && <div style={{ fontSize: 12.5, color: T.yellow }}>Precizia e slabă: poți încerca din nou, de preferat în aer liber.</div>}
            <div style={{ fontSize: 12, color: T.dim }}>Se trimite o singură poziție (nu urmărire), ca link spre hartă.</div>
          </div>
        )}
        {/* fereastra acoperă caseta: bara de citat se vede și aici (locația pleacă ca răspuns) */}
        {raspuns && <BaraCitat info={raspuns.info} valid={raspuns.valid} culoare={raspuns.culoare} onRenunta={() => onRenuntaRaspuns?.(raspuns)} T={T} />}
        {eroareTrimitere && <div role="alert" style={{ fontSize: 13, color: T.red, marginBottom: 10 }}>{eroareTrimitere}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" onClick={onInchide} style={{ ...btn, background: 'transparent', color: T.text, border: `1px solid ${T.border2}` }}>Renunță</button>
          {stare.faza !== 'cere' && <button type="button" onClick={cere} style={{ ...btn, background: 'transparent', color: T.accent, border: `1px solid ${T.accent}` }}>Încearcă din nou</button>}
          {stare.faza === 'gata' && <button type="button" onClick={trimite} style={{ ...btn, background: T.accent, color: T.accentText }}>Trimite</button>}
        </div>
      </div>
    </div>
  )
}
