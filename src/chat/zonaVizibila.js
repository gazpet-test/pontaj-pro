// Chat pe telefon: partea de ecran rămasă liberă când se deschide tastatura.
// Pe Android / iPhone tastatura NU micșorează pagina (100dvh rămâne tot ecranul), deci caseta de scris ajungea sub tastatură (văzut 24.12.2026).
// visualViewport spune cât se vede cu adevărat: înălțimea și cât a împins browserul pagina în sus (offsetTop).
import { useState, useEffect } from 'react'

/** { sus, inaltime } în px sau null = lasă CSS-ul (fără visualViewport, pagină mărită cu degetele, valori nefolosibile) */
export function zonaVizibila(win) {
  const v = win?.visualViewport
  if (!v || !(v.height > 0) || Math.abs((v.scale || 1) - 1) > 0.01) return null
  return { sus: Math.max(0, Math.round(v.offsetTop || 0)), inaltime: Math.round(v.height) }
}

/** stilul cadrului pe tot ecranul (telefon) */
export const stilZona = z => (z ? { position: 'fixed', left: 0, right: 0, top: z.sus, bottom: 'auto', height: z.inaltime } : {})

/**
 * Conversația era la ultimul mesaj ÎNAINTE de schimbarea înălțimii (tastatură, rotire)? Atunci rămâne la ultimul mesaj.
 * p = starea de la randarea dinainte { jos, vizibil }; „jos” nu se recalculează pe înălțimea nouă înainte de întrebarea asta.
 */
export const ramaneJos = (p, inaltimeAcum) => !!p?.jos && p.vizibil > 0 && p.vizibil !== inaltimeAcum

export function useZonaVizibila(activ) {
  const [zona, setZona] = useState(() => (activ ? zonaVizibila(window) : null))
  useEffect(() => {
    const v = window.visualViewport
    if (!activ || !v) { setZona(null); return undefined }
    const f = () => setZona(z => { const n = zonaVizibila(window); return z && n && z.sus === n.sus && z.inaltime === n.inaltime ? z : n })
    f()
    v.addEventListener('resize', f); v.addEventListener('scroll', f)
    return () => { v.removeEventListener('resize', f); v.removeEventListener('scroll', f) }
  }, [activ])
  return zona
}
