// Chat Web Gazpet: tema (deschisă / închisă, aleasă de om și păstrată pe dispozitiv) și marca Gazpet din antet / intrare.
import { useState, useEffect, useCallback } from 'react'
import { PALETA_INCHISA, PALETA_DESCHISA } from './ChatComponente.jsx'

export const CHEIE_TEMA = 'gazpetChatTema'

/** tema aleasă de om; fără alegere (sau valoare stricată): cea a sistemului */
export function temaInitiala(stocare, sistemInchis) {
  let v = null
  try { v = stocare?.getItem(CHEIE_TEMA) } catch { v = null }
  if (v === 'inchisa' || v === 'deschisa') return v
  return sistemInchis ? 'inchisa' : 'deschisa'
}

export function useTema() {
  const [tema, setTema] = useState(() => {
    let inchis = false
    try { inchis = !!window.matchMedia?.('(prefers-color-scheme: dark)')?.matches } catch { inchis = false }
    let stocare = null
    try { stocare = globalThis.localStorage } catch { stocare = null }
    return temaInitiala(stocare, inchis)
  })
  const T = tema === 'inchisa' ? PALETA_INCHISA : PALETA_DESCHISA
  useEffect(() => {
    // controalele native (derulare, câmpuri) urmează tema; culoarea barei browserului / ferestrei instalate la fel
    document.documentElement.style.colorScheme = tema === 'inchisa' ? 'dark' : 'light'
    document.body.style.background = T.bg
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', T.antet)
  }, [tema, T])
  const comuta = useCallback(() => setTema(t => {
    const nou = t === 'inchisa' ? 'deschisa' : 'inchisa'
    try { globalThis.localStorage.setItem(CHEIE_TEMA, nou) } catch { /* fără stocare: doar cât e deschisă pagina */ }
    return nou
  }), [])
  return { tema, T, comuta }
}

// numele produsului: „Chat Web Gazpet” (încape în antet și pe 360 px; la nevoie se taie cu „…”, nu împinge butoanele)
export function Marca({ T, mare }) {
  return (
    <div data-test="marca" style={{ display: 'flex', alignItems: 'center', gap: mare ? 10 : 7, minWidth: 0 }}>
      <img src="/chat/icon-192.png" alt="" width={mare ? 44 : 28} height={mare ? 44 : 28} style={{ borderRadius: mare ? 12 : 7, flexShrink: 0 }} />
      <div style={{ lineHeight: 1.1, minWidth: 0 }}>
        <div data-test="marca-nume" style={{ fontWeight: 800, fontSize: mare ? 22 : 15, color: T.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          Chat Web <span style={{ color: T.accent }}>Gazpet</span>
        </div>
        {mare && <div style={{ fontSize: 12, color: T.muted, marginTop: 4 }}>Mesageria internă Gazpet Instal</div>}
      </div>
    </div>
  )
}
