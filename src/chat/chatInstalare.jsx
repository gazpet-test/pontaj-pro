// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: „Instalează pe calculator / telefon”.
// Unde browserul permite (Edge / Chrome pe Windows și Android: evenimentul beforeinstallprompt) butonul deschide fereastra lui de
// instalare. Altfel (iPhone / iPad, Firefox, Chrome fără eveniment) arată pașii pe scurt pentru dispozitivul omului, plus ceilalți.
// Aplicația deja instalată (fereastră proprie) nu mai arată butonul.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState } from 'react'

/** dispozitivul / browserul, doar pentru alegerea pașilor afișați întâi */
export function platformaInstalare(ua = '', atingeri = 0) {
  const u = String(ua)
  if (/iPhone|iPad|iPod/i.test(u) || (/Macintosh/i.test(u) && atingeri > 1)) return 'iphone'
  if (/Android/i.test(u)) return 'android'
  if (/Edg\//i.test(u)) return 'edge'
  if (/Chrome\//i.test(u)) return 'chrome'
  return 'alt'
}

export const PASI_INSTALARE = {
  edge: { titlu: 'Edge pe calculator (Windows)', pasi: ['Meniul ⋯ din dreapta sus', 'Aplicații → „Instalați acest site ca aplicație”', 'Confirmă cu „Instalare”. Chat-ul apare în meniul Start și se poate fixa pe bara de activități.'] },
  chrome: { titlu: 'Chrome pe calculator', pasi: ['Iconița de instalare din bara de adrese (monitor cu săgeată), sau meniul ⋮', '„Transmiteți, salvați și distribuiți” → „Instalați pagina ca aplicație”', 'Confirmă cu „Instalează”.'] },
  android: { titlu: 'Android (Chrome)', pasi: ['Meniul ⋮ din dreapta sus', '„Instalează aplicația” sau „Adaugă pe ecranul de pornire”', 'Confirmă. Iconița apare printre aplicații.'] },
  iphone: { titlu: 'iPhone / iPad (Safari)', pasi: ['Deschide pagina în Safari', 'Butonul Distribuie (pătratul cu săgeată în sus)', '„Adaugă pe ecranul principal” → „Adaugă”.'] },
}

const esteInstalata = () => {
  try { return window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator?.standalone === true } catch { return false }
}

/** starea instalării: { poate, instalata, instaleaza() } — instaleaza() întoarce true dacă browserul a deschis fereastra lui */
export function useInstalare() {
  const [eveniment, setEveniment] = useState(null)
  const [instalata, setInstalata] = useState(esteInstalata)
  useEffect(() => {
    const laPropunere = e => { e.preventDefault(); setEveniment(e) }
    const laInstalare = () => { setInstalata(true); setEveniment(null) }
    window.addEventListener('beforeinstallprompt', laPropunere)
    window.addEventListener('appinstalled', laInstalare)
    return () => { window.removeEventListener('beforeinstallprompt', laPropunere); window.removeEventListener('appinstalled', laInstalare) }
  }, [])
  const instaleaza = async () => {
    if (!eveniment) return false
    try { await eveniment.prompt(); const r = await eveniment.userChoice; if (r?.outcome === 'accepted') setInstalata(true) } catch { return false }
    setEveniment(null)
    return true
  }
  return { poate: !!eveniment, instalata, instaleaza }
}

export function PasiInstalare({ onInchide, T }) {
  const prima = platformaInstalare(window.navigator?.userAgent, window.navigator?.maxTouchPoints || 0)
  const ordine = [prima, ...['edge', 'chrome', 'android', 'iphone'].filter(k => k !== prima)].filter(k => PASI_INSTALARE[k])
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onInchide() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onInchide])
  return (
    <div role="dialog" aria-label="Instalează Chat Web Gazpet" onClick={onInchide}
      style={{ position: 'fixed', inset: 0, zIndex: 10020, background: 'rgba(5,10,18,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: T.surface, color: T.text, borderRadius: 12, maxWidth: 460, width: '100%', maxHeight: '85vh', overflowY: 'auto', boxShadow: '0 10px 40px rgba(0,0,0,.4)', padding: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
          <div style={{ fontSize: 17, fontWeight: 800, flex: 1 }}>Instalează Chat Web Gazpet</div>
          <button onClick={onInchide} aria-label="Închide" style={{ background: 'transparent', border: 'none', color: T.muted, fontSize: 24, cursor: 'pointer' }}>×</button>
        </div>
        <div style={{ fontSize: 13, color: T.muted, marginBottom: 12 }}>Chat-ul se deschide apoi ca o aplicație separată, fără bara browserului.</div>
        {ordine.map((k, i) => (
          <div key={k} data-platforma={k} style={{ border: `1px solid ${i === 0 ? T.accent : T.border}`, borderRadius: 10, padding: '10px 12px', marginBottom: 8 }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>{PASI_INSTALARE[k].titlu}{i === 0 && <span style={{ color: T.accent, fontWeight: 600, fontSize: 12 }}> · dispozitivul tău</span>}</div>
            <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13.5, lineHeight: 1.5 }}>{PASI_INSTALARE[k].pasi.map(p => <li key={p}>{p}</li>)}</ol>
          </div>
        ))}
      </div>
    </div>
  )
}
