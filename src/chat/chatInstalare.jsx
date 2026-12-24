// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: „Instalează pe calculator / telefon”.
// Unde browserul permite (Edge / Chrome pe Windows și Android: evenimentul beforeinstallprompt) butonul deschide fereastra lui de
// instalare. Altfel (iPhone / iPad, Firefox, Chrome fără eveniment — de ex. fiindcă ERP-ul e deja instalat și scope-ul lui „/” include
// „/chat/”) arată pașii din meniul browserului, întâi pentru browserul curent. Browserul din altă aplicație (WhatsApp, Facebook, WebView)
// nu poate instala: se spune „Deschide în Chrome / Edge”, cu adresa de copiat.
// Banda din listă („Instalează Chat Web Gazpet”) se ascunde cu X pentru 14 zile pe dispozitiv (iconița din antet rămâne) și nu apare
// când chat-ul e deschis ca aplicație sau a fost instalat de pe acest dispozitiv.
// ════════════════════════════════════════════════════════════════════════════
import { useEffect, useState, useCallback } from 'react'

export const CHEIE_AMANARE = 'gazpetChatInstalareAmanata'   // momentul (ms) apăsării X-ului
export const CHEIE_INSTALATA = 'gazpetChatInstalata'        // instalată de pe acest dispozitiv (evenimentul appinstalled)
export const ZILE_AMANARE = 14
const MS_ZI = 24 * 60 * 60 * 1000
export const MESAJ_GATA = 'Gata, iconița e pe ecran'

const stocareImplicita = () => { try { return globalThis.localStorage || null } catch { return null } }
const citeste = (stocare, cheie) => { try { return stocare?.getItem(cheie) ?? null } catch { return null } }
const scrie = (stocare, cheie, v) => { try { if (v == null) stocare?.removeItem(cheie); else stocare?.setItem(cheie, v); return !!stocare } catch { return false } }

/** banda e amânată („mai târziu”) dacă X-ul a fost apăsat acum mai puțin de 14 zile; valoare lipsă / stricată / din viitor = neamânată */
export function bandaAmanata(stocare, acum = Date.now()) {
  const v = citeste(stocare, CHEIE_AMANARE)
  if (typeof v !== 'string' || !/^\d{1,15}$/.test(v)) return false
  const t = Number(v)
  return Number.isSafeInteger(t) && t <= acum && acum - t < ZILE_AMANARE * MS_ZI
}
export const amanaBanda = (stocare, acum = Date.now()) => scrie(stocare, CHEIE_AMANARE, String(acum))
export const instalataPeDispozitiv = stocare => citeste(stocare, CHEIE_INSTALATA) === '1'

/** dispozitivul / browserul, doar pentru alegerea pașilor afișați întâi */
export function platformaInstalare(ua = '', atingeri = 0) {
  const u = String(ua)
  if (/iPhone|iPad|iPod/i.test(u) || (/Macintosh/i.test(u) && atingeri > 1)) return 'iphone'
  if (/Android/i.test(u)) return 'android'
  if (/Edg\//i.test(u)) return 'edge'
  if (/Chrome\//i.test(u)) return 'chrome'
  if (/Macintosh/i.test(u) && /Version\/[\d.]+.*Safari\//i.test(u) && !/Firefox\//i.test(u)) return 'mac'
  return 'alt'
}

/** browserul din altă aplicație (WhatsApp, Facebook, Instagram, aplicația Google, WebView): nu poate instala */
export function browserInAplicatie(ua = '') {
  const u = String(ua)
  if (/FBAN|FBAV|FB_IAB|Instagram|\bLine\/|MicroMessenger|WhatsApp|Snapchat|TikTok|musical_ly|Telegram|GSA\//i.test(u)) return true
  if (/Android/i.test(u) && /;[ ]?wv\)/.test(u)) return true                   // WebView pe Android
  if (/iPhone|iPad|iPod/i.test(u) && !/Safari\//i.test(u)) return true         // WebView pe iPhone (Safari, Chrome, Edge au „Safari/”)
  return false
}

/** ce arată fereastra de pași: 'aplicatie' (browser din altă aplicație), 'faraSuport' (ex. Firefox pe calculator) sau platforma */
export function situatieInstalare(ua = '', atingeri = 0) {
  if (browserInAplicatie(ua)) return 'aplicatie'
  const p = platformaInstalare(ua, atingeri)
  return p === 'alt' ? 'faraSuport' : p
}

export const PASI_INSTALARE = {
  edge: { titlu: 'Edge pe calculator', pasi: ['Meniul ⋯ din dreapta sus → Aplicații → „Instalați acest site ca aplicație”', 'Apasă „Instalare”', 'În fereastra de după bifează „Creează comandă rapidă pe desktop” (și, dacă vrei, „Fixează pe bara de activități”), apoi confirmă'] },
  chrome: { titlu: 'Chrome pe calculator', pasi: ['Meniul ⋮ din dreapta sus → „Transmiteți, salvați și distribuiți” → „Instalați pagina ca aplicație…”', 'Apasă „Instalează”. Iconița apare pe desktop și în meniul Start'] },
  // filele deschise din altă aplicație (custom tab) au același userAgent ca Chrome: nu se pot recunoaște, deci se spune în pași
  android: { titlu: 'Telefon Android (Chrome)', pasi: ['Meniul ⋮ din dreapta sus → „Adaugă pe ecranul de pornire” (sau „Instalează aplicația”)', 'Alege „Instalează” și confirmă. Iconița apare pe ecran'],
    nota: 'Ai deschis linkul din WhatsApp sau din mail și nu vezi aceste opțiuni? Întâi meniul ⋮ → „Deschide în Chrome”.' },
  iphone: { titlu: 'iPhone / iPad', pasi: ['Butonul Distribuie (pătratul cu săgeată în sus)', '„Adaugă pe ecranul principal” → „Adaugă”'],
    nota: 'Ai deschis linkul din WhatsApp sau din mail? Întâi „Deschide în Safari” (busola sau meniul ⋯).' },
  mac: { titlu: 'Safari pe Mac', pasi: ['Meniul Fișier → „Adaugă în Dock”', 'Apasă „Adaugă”'] },
}
const ORDINE = ['edge', 'chrome', 'android', 'iphone', 'mac']
/** browserul ales când cel curent nu poate instala */
const TINTA = { aplicatie: { android: 'android', iphone: 'iphone' }, faraSuport: {} }

/** adresa de deschis în alt browser: pagina de început a chat-ului */
export const adresaChat = loc => `${loc?.origin || ''}/chat/`

const deschisaCaAplicatie = () => {
  try {
    if (window.navigator?.standalone === true) return true
    return ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some(m => window.matchMedia?.(`(display-mode: ${m})`)?.matches === true)
  } catch { return false }
}

/**
 * starea instalării: { poate, instalata, arataBanda, gata, instaleaza(), amana(), inchideGata() }
 *  instaleaza() întoarce true dacă browserul a deschis fereastra lui (altfel pagina arată pașii).
 */
export function useInstalare() {
  const [eveniment, setEveniment] = useState(null)
  const [caAplicatie] = useState(deschisaCaAplicatie)
  const [instalataAcum, setInstalataAcum] = useState(false)
  const [marcata, setMarcata] = useState(() => instalataPeDispozitiv(stocareImplicita()))
  const [amanata, setAmanata] = useState(() => bandaAmanata(stocareImplicita()))
  const [gata, setGata] = useState(false)
  useEffect(() => {
    const laPropunere = e => {
      e.preventDefault(); setEveniment(e)
      // browserul propune instalarea = nu e instalată (dezinstalată între timp): banda poate reveni
      scrie(stocareImplicita(), CHEIE_INSTALATA, null); setMarcata(false)
    }
    const laInstalare = () => {
      setInstalataAcum(true); setEveniment(null); setGata(true)
      scrie(stocareImplicita(), CHEIE_INSTALATA, '1'); setMarcata(true)
    }
    window.addEventListener('beforeinstallprompt', laPropunere)
    window.addEventListener('appinstalled', laInstalare)
    return () => { window.removeEventListener('beforeinstallprompt', laPropunere); window.removeEventListener('appinstalled', laInstalare) }
  }, [])
  const instaleaza = async () => {
    const ev = eveniment
    if (!ev) return false
    setEveniment(null)   // fereastra browserului se poate deschide o singură dată pe eveniment
    try {
      await ev.prompt()
      const r = await ev.userChoice
      if (r?.outcome === 'accepted') { setInstalataAcum(true); setGata(true); scrie(stocareImplicita(), CHEIE_INSTALATA, '1'); setMarcata(true) }
    } catch { return false }
    return true
  }
  const amana = useCallback(() => { amanaBanda(stocareImplicita()); setAmanata(true) }, [])   // fără stocare: ascunsă cât e deschisă pagina
  const inchideGata = useCallback(() => setGata(false), [])   // stabilă: temporizatorul mesajului nu repornește la fiecare randare
  const instalata = caAplicatie || instalataAcum
  return { poate: !!eveniment, instalata, arataBanda: !instalata && !marcata && !amanata, gata, instaleaza, amana, inchideGata }
}

/** banda din lista de conversații: iconița chat-ului + „Instalează” + X („mai târziu”) */
export function BandaInstalare({ T, onInstaleaza, onAmana }) {
  return (
    <div data-test="banda-instalare" role="region" aria-label="Instalează Chat Web Gazpet"
      style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 4px 8px 10px', borderRadius: 10, background: T.selectat, border: `1px solid ${T.accent}66` }}>
      <img src="/chat/icon-192.png" alt="" width={34} height={34} style={{ borderRadius: 8, flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0, lineHeight: 1.25 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: T.text }}>Instalează Chat Web Gazpet</div>
        <div style={{ fontSize: 12, color: T.muted }}>Iconiță pe calculator și pe telefon</div>
      </div>
      <button type="button" onClick={onInstaleaza}
        style={{ background: T.accent, color: T.accentText, border: 'none', borderRadius: 16, padding: '7px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>Instalează</button>
      <button type="button" onClick={onAmana} aria-label="Mai târziu" title="Mai târziu (ascunde 14 zile; iconița 📲 din antet rămâne)"
        style={{ background: 'transparent', border: 'none', color: T.muted, fontSize: 20, lineHeight: 1, width: 30, height: 30, cursor: 'pointer', flexShrink: 0, fontFamily: 'inherit' }}>×</button>
    </div>
  )
}

/** mesajul scurt de după instalare (se închide singur) */
export function MesajGata({ T, onInchide }) {
  useEffect(() => { const t = setTimeout(onInchide, 5000); return () => clearTimeout(t) }, [onInchide])
  return (
    <div role="status" data-test="instalare-gata" onClick={onInchide}
      style={{ position: 'fixed', left: '50%', bottom: 'calc(72px + env(safe-area-inset-bottom))', transform: 'translateX(-50%)', zIndex: 10030, background: T.accent, color: T.accentText,
        borderRadius: 20, padding: '10px 18px', fontSize: 14, fontWeight: 700, boxShadow: '0 6px 24px rgba(0,0,0,.35)', maxWidth: 'calc(100vw - 32px)', textAlign: 'center', whiteSpace: 'nowrap', cursor: 'pointer' }}>
      ✅ {MESAJ_GATA}
    </div>
  )
}

function DeschideInBrowser({ T, situatie, platforma }) {
  const adresa = adresaChat(window.location)
  const [copiat, setCopiat] = useState(null)   // null | 'ok' | 'manual'
  const copiaza = async e => {
    const camp = e.currentTarget.parentElement.querySelector('input')
    try { await window.navigator.clipboard.writeText(adresa); setCopiat('ok') } catch { camp?.select(); setCopiat('manual') }
  }
  const browsere = situatie === 'aplicatie' && platforma === 'iphone' ? 'Safari (sau Chrome / Edge)' : 'Chrome / Edge'
  return (
    <div data-test="deschide-in-browser" style={{ border: `1px solid ${T.accent}`, borderRadius: 10, padding: '10px 12px', marginBottom: 8 }}>
      <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>Deschide în {browsere}</div>
      <div style={{ fontSize: 13, color: T.muted, marginBottom: 8 }}>
        {situatie === 'aplicatie' ? 'Pagina e deschisă în browserul altei aplicații, care nu poate instala.' : 'Browserul acesta nu instalează aplicații.'} Copiază adresa și deschide-o în {browsere}, apoi apasă din nou „Instalează”.
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <input readOnly value={adresa} aria-label="Adresa chat-ului" onFocus={e => e.target.select()}
          style={{ flex: 1, minWidth: 0, background: T.caseta, border: `1px solid ${T.border}`, color: T.text, borderRadius: 8, padding: '7px 10px', fontSize: 13, fontFamily: 'inherit' }} />
        <button type="button" onClick={copiaza}
          style={{ background: T.accent, color: T.accentText, border: 'none', borderRadius: 8, padding: '7px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>Copiază</button>
      </div>
      {copiat && <div role="status" style={{ fontSize: 12.5, color: T.muted, marginTop: 6 }}>{copiat === 'ok' ? 'Adresa e copiată.' : 'Adresa e selectată: copiaz-o (ține apăsat → Copiază).'}</div>}
    </div>
  )
}

function BlocPasi({ T, k, principal }) {
  return (
    <div data-platforma={k} style={{ border: `1px solid ${principal ? T.accent : T.border}`, borderRadius: 10, padding: '10px 12px', marginBottom: 8 }}>
      <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>{PASI_INSTALARE[k].titlu}{principal && <span style={{ color: T.accent, fontWeight: 600, fontSize: 12 }}> · browserul tău</span>}</div>
      <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13.5, lineHeight: 1.5 }}>{PASI_INSTALARE[k].pasi.map(p => <li key={p}>{p}</li>)}</ol>
      {PASI_INSTALARE[k].nota && <div style={{ fontSize: 12.5, color: T.muted, marginTop: 6, lineHeight: 1.45 }}>{PASI_INSTALARE[k].nota}</div>}
    </div>
  )
}

export function PasiInstalare({ onInchide, T }) {
  const ua = window.navigator?.userAgent || ''
  const atingeri = window.navigator?.maxTouchPoints || 0
  const situatie = situatieInstalare(ua, atingeri)
  const platforma = platformaInstalare(ua, atingeri)
  // pașii browserului curent primii; din altă aplicație: ai browserului în care se deschide (Android → Chrome, iPhone → Safari)
  const prima = PASI_INSTALARE[situatie] ? situatie : (TINTA[situatie]?.[platforma] || null)
  const altele = ORDINE.filter(k => k !== prima)
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onInchide() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onInchide])
  return (
    <div role="dialog" aria-label="Instalează Chat Web Gazpet" onClick={onInchide}
      style={{ position: 'fixed', inset: 0, zIndex: 10020, background: 'rgba(5,10,18,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: T.surface, color: T.text, borderRadius: 12, maxWidth: 460, width: '100%', maxHeight: '85vh', overflowY: 'auto', boxShadow: '0 10px 40px rgba(0,0,0,.4)', padding: 20, boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
          <div style={{ fontSize: 17, fontWeight: 800, flex: 1 }}>Instalează Chat Web Gazpet</div>
          <button onClick={onInchide} aria-label="Închide" style={{ background: 'transparent', border: 'none', color: T.muted, fontSize: 24, cursor: 'pointer' }}>×</button>
        </div>
        <div style={{ fontSize: 13, color: T.muted, marginBottom: 12 }}>Chat-ul primește iconița lui și se deschide ca o aplicație separată, fără bara browserului.</div>
        {(situatie === 'aplicatie' || situatie === 'faraSuport') && <DeschideInBrowser T={T} situatie={situatie} platforma={platforma} />}
        {prima && <BlocPasi T={T} k={prima} principal={situatie !== 'aplicatie'} />}
        {/* ERP-ul instalat (scope „/” include „/chat/”) poate opri fereastra browserului; meniul browserului merge tot */}
        {['edge', 'chrome', 'android'].includes(situatie) && (
          <div data-test="nota-erp" style={{ fontSize: 12.5, color: T.muted, margin: '2px 0 10px', lineHeight: 1.45 }}>
            Ai deja ERP-ul instalat? Pașii merg la fel: fă-i din meniul browserului, de aici, de pe pagina chat-ului. Chat-ul primește iconița lui separată.
          </div>
        )}
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 13, color: T.accent, fontWeight: 700, marginBottom: 8 }}>Alt dispozitiv sau browser</summary>
          {altele.map(k => <BlocPasi key={k} T={T} k={k} />)}
        </details>
      </div>
    </div>
  )
}
