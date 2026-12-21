// SemnaturaPublicPage — pagină PUBLICĂ (fără cont): omul își desenează semnătura pe telefon / tabletă (invitațiile HR prin SMS și linkurile MP-ului).
// Ruta /s#<token> (link din SMS, token scurt base64url) sau /s#t=<hex64> (linkurile de telefon / tabletă din Instruiri, prin redirecționarea funcției).
// Tokenul stă în FRAGMENT: nu ajunge în jurnalele serverelor; pagina îl citește o dată și îl scoate din adresă.
// Depunerea merge prin funcția edge instruiri-semnatura-primeste (POST JSON, CORS doar pentru domeniul ERP); Supabase nu poate servi HTML pe
// supabase.co (îl transformă în text simplu), de aceea pagina e aici. Semnătura rămâne „în așteptare” până o verifică HR-ul.
import React, { useEffect, useRef, useState } from 'react'
import { tokenDinFragment } from '../supabase/functions/_shared/semnaturaLink.mjs'
import { desenSuficient, citesteRaspuns } from './semnaturaPublicaLogica.js'

const EDGE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/instruiri-semnatura-primeste`
const G = { bg: '#f4f6f8', card: '#fff', text: '#1a2733', titlu: '#0b4f8a', verde: '#0b7a3b', gri: '#e8eef3', okBg: '#e7f7ec', okBr: '#b2e2c3', okTx: '#186a34', erBg: '#fdeeee', erBr: '#f2c2c2', erTx: '#a33' }
const S = {
  pagina: { fontFamily: 'system-ui, Segoe UI, Arial, sans-serif', background: G.bg, minHeight: '100vh', margin: 0, padding: 16, color: G.text, boxSizing: 'border-box' },
  card: { maxWidth: 640, margin: '12px auto', background: G.card, borderRadius: 12, boxShadow: '0 2px 14px #0002', padding: 18 },
  h1: { fontSize: 19, margin: '0 0 6px', color: G.titlu },
  p: { fontSize: 14, lineHeight: 1.45, margin: '6px 0' },
  canvas: { width: '100%', height: 'auto', aspectRatio: '3 / 1', border: '2px dashed #8aa', borderRadius: 8, background: '#fff', touchAction: 'none', display: 'block' },
  rand: { display: 'flex', gap: 10, marginTop: 12 },
  buton: { flex: 1, padding: 13, border: 'none', borderRadius: 8, fontSize: 15, fontWeight: 700, cursor: 'pointer' },
}
const Mesaj = ({ ok, children }) => (
  <div role="status" style={{ marginTop: 12, padding: '10px 12px', borderRadius: 8, fontSize: 14, background: ok ? G.okBg : G.erBg, border: `1px solid ${ok ? G.okBr : G.erBr}`, color: ok ? G.okTx : G.erTx }}>{children}</div>
)

export default function SemnaturaPublicPage() {
  // tokenul se citește O DATĂ, la prima randare, apoi se scoate din adresă (useState cu inițializare leneșă: nu se recitește după ștergere)
  const [token] = useState(() => tokenDinFragment(typeof window !== 'undefined' ? window.location.hash : ''))
  const canvasRef = useRef(null)
  const desen = useRef({ activ: false, puncte: 0, minX: Infinity, maxX: -Infinity })
  const [stare, setStare] = useState({ tip: token ? 'gata' : 'eroare', text: token ? '' : 'Linkul nu este complet. Deschide din nou linkul primit în SMS.' })
  const [trimis, setTrimis] = useState(false)

  useEffect(() => {
    try { window.history.replaceState(null, '', window.location.pathname) } catch { /* ignorat */ }
  }, [])

  useEffect(() => {
    const c = canvasRef.current
    if (!c) return undefined
    const x = c.getContext('2d')
    if (!x) return undefined
    x.lineWidth = 5; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#111'
    const poz = e => { const r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) * c.width / r.width, y: (e.clientY - r.top) * c.height / r.height } }
    const jos = e => {
      e.preventDefault()
      try { c.setPointerCapture(e.pointerId) } catch { /* ignorat */ }
      desen.current.activ = true
      const p = poz(e); x.beginPath(); x.moveTo(p.x, p.y); x.lineTo(p.x + 0.1, p.y + 0.1); x.stroke()
    }
    const misca = e => {
      if (!desen.current.activ) return
      e.preventDefault()
      const p = poz(e); x.lineTo(p.x, p.y); x.stroke()
      const d = desen.current; d.puncte++; d.minX = Math.min(d.minX, p.x); d.maxX = Math.max(d.maxX, p.x)
    }
    const sus = () => { desen.current.activ = false }
    c.addEventListener('pointerdown', jos)
    c.addEventListener('pointermove', misca)
    for (const n of ['pointerup', 'pointercancel', 'pointerleave']) c.addEventListener(n, sus)
    return () => {
      c.removeEventListener('pointerdown', jos)
      c.removeEventListener('pointermove', misca)
      for (const n of ['pointerup', 'pointercancel', 'pointerleave']) c.removeEventListener(n, sus)
    }
  }, [])

  const sterge = () => {
    const c = canvasRef.current
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height)
    desen.current = { activ: false, puncte: 0, minX: Infinity, maxX: -Infinity }
    if (token && !trimis) setStare({ tip: 'gata', text: '' })
  }

  const trimite = async () => {
    const c = canvasRef.current
    if (!token || trimis || !c) return
    if (!desenSuficient(desen.current, c.width)) { setStare({ tip: 'eroare', text: 'Desenează o semnătură mai clară înainte să trimiți.' }); return }
    setStare({ tip: 'lucru', text: 'Se trimite…' })
    let r
    try {
      const raspuns = await fetch(EDGE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, imagine: c.toDataURL('image/png') }) })
      r = await citesteRaspuns(raspuns)
    } catch {
      setStare({ tip: 'eroare', text: 'Nu am putut trimite. Verifică internetul și încearcă din nou.' })
      return
    }
    if (r.ok) { setTrimis(true); setStare({ tip: 'ok', text: r.mesaj }) } else setStare({ tip: 'eroare', text: r.mesaj })
  }

  const lucru = stare.tip === 'lucru'
  return (
    <div style={S.pagina}>
      <div style={S.card}>
        <h1 style={S.h1}>Semnătura ta electronică — Gazpet Instal</h1>
        <p style={S.p}>Desenează semnătura în chenar, cu degetul sau cu creionul. Apoi apasă „Trimite”. Un responsabil o va verifica înainte să fie folosită.</p>
        <canvas ref={canvasRef} width={900} height={300} style={S.canvas} aria-label="Chenarul pentru semnătură" />
        <div style={S.rand}>
          <button type="button" onClick={sterge} disabled={lucru || trimis} style={{ ...S.buton, background: G.gri, color: '#234', opacity: lucru || trimis ? 0.5 : 1 }}>Șterge</button>
          <button type="button" onClick={trimite} disabled={!token || lucru || trimis} style={{ ...S.buton, background: G.verde, color: '#fff', opacity: !token || lucru || trimis ? 0.5 : 1 }}>Trimite</button>
        </div>
        {stare.text && <Mesaj ok={stare.tip === 'ok' || stare.tip === 'lucru'}>{stare.text}</Mesaj>}
      </div>
    </div>
  )
}
