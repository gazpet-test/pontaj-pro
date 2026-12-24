// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: clopoțelul notificărilor (Web Push) — starea, fereastra cu explicații și legătura cu service worker-ul.
// Logica (fără React) e în chatPush.js. Doar pe pagina Chat Web; panoul din ERP are doar o legătură spre aici.
// L24: fiecare acțiune primește un număr de generație; un rezultat întârziat (după altă acțiune sau după demontare) nu se mai aplică.
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef, useCallback } from 'react'
import {
  STARE, stareInitiala, sincronizeaza, pregateste, porneste, opreste, trimiteProba, citesteArataText, seteazaArataText,
  ascultaServiceWorker, peEcran, insigna, platforma, opriteExplicit, cheieMarcaj, CHEIE_EPOCA,
} from './chatPush.js'

/** starea notificărilor pe acest dispozitiv + acțiunile; `m` = mediul (navigator, Notification, localStorage), dat de teste */
export function usePushChat({ uid, client, m, idDeschis, deschide, necitite }) {
  const [s, setS] = useState(() => ({ stare: stareInitiala(m, uid) }))
  const [lucreaza, setLucreaza] = useState(false)
  const [arataText, setArataText] = useState(undefined)   // undefined = se citește; null = necunoscut (eroare)
  const gen = useRef(0)
  const viu = useRef(true)
  // operațiile pe abonament se opresc (înaintea efectului următor) când pagina contului se închide; vezi cuLacat în chatPush.js
  const esteViu = useCallback(() => viu.current, [])
  const cheie = useRef(null)
  const idRef = useRef(idDeschis)
  const deschideRef = useRef(deschide)
  idRef.current = idDeschis
  deschideRef.current = deschide

  const ruleaza = useCallback(async (f, { arataLucru = true } = {}) => {
    const g = ++gen.current
    if (arataLucru) setLucreaza(true)
    let r
    try { r = await f() } catch { r = { stare: STARE.OPRIT, mesaj: 'Ceva nu a mers. Încearcă din nou.' } }
    if (!viu.current || g !== gen.current) return null
    if (r.cheie) cheie.current = r.cheie
    // operația a fost întreruptă de altă intenție (altă filă / ieșire): starea o aduce resincronizarea declanșată de acea intenție
    if (r.intrerupta) { setLucreaza(false); return r }
    setS(v =>({ stare: r.stare, mesaj: r.mesaj, neconfirmat: r.pastreazaConfirmarea ? !!v.neconfirmat : !!r.neconfirmat }))
    setLucreaza(false)
    return r
  }, [])

  // la deschiderea paginii: fără marcajul contului, nicio cerere la server (vezi chatPush.js)
  useEffect(() => {
    viu.current = true
    ruleaza(() => sincronizeaza(m, { client, uid, viu: esteViu }), { arataLucru: false })
    return () => { viu.current = false }
  }, [m, client, uid, ruleaza, esteViu])

  // altă filă a pornit / oprit notificările sau a ieșit din cont (stocarea comună): starea se recitește (fără rețea dacă nu sunt pornite)
  useEffect(() => {
    const w = m.win
    if (!w || typeof w.addEventListener !== 'function') return undefined
    const h = e => { if (e?.key === cheieMarcaj(uid) || e?.key === CHEIE_EPOCA) ruleaza(() => sincronizeaza(m, { client, uid, viu: esteViu }), { arataLucru: false }) }
    w.addEventListener('storage', h)
    return () => w.removeEventListener('storage', h)
  }, [m, client, uid, ruleaza, esteViu])

  // service worker-ul întreabă dacă o conversație e pe ecran și cere deschiderea ei la clic pe notificare
  useEffect(() => ascultaServiceWorker({
    vizibil: id => idRef.current === id && peEcran(),
    deschide: id => { try { deschideRef.current?.(id); return true } catch { return false } },
  }, m.nav), [m])

  // numărul de pe iconița aplicației instalate urmează necititele
  useEffect(() => { if (Number.isFinite(necitite)) insigna(necitite, m.nav) }, [necitite, m])

  const incarcaArataText = useCallback(async () => {
    const g = gen.current
    const v = await citesteArataText(client, uid)
    if (viu.current && g === gen.current) setArataText(v)
  }, [client, uid])

  return {
    ...s, lucreaza, arataText, opriteExplicit: opriteExplicit(m.stocare, uid),
    // clic pe clopoțel: cheia serverului (ca „Pornește” să ceară permisiunea și să se aboneze imediat) sau setarea „arată textul”
    deschisa: () => {
      if (s.stare === STARE.PORNIT) { incarcaArataText(); return }
      if (s.stare === STARE.OPRIT || s.stare === STARE.INDISPONIBIL) ruleaza(() => pregateste(m, { client }))
    },
    porneste: () => ruleaza(async () => {
      const r = await porneste(m, { client, uid, cheie: cheie.current, viu: esteViu })
      if (r.stare === STARE.PORNIT) incarcaArataText()
      return r
    }),
    opreste: () => ruleaza(() => opreste(m, { client, uid })),
    proba: () => ruleaza(() => trimiteProba(m, { client, uid, viu: esteViu })),
    comutaText: () => ruleaza(async () => {
      const r = await seteazaArataText(client, arataText !== true)
      if (!r.eroare) setArataText(r.arataText)
      return { stare: STARE.PORNIT, mesaj: r.eroare ? 'Setarea nu s-a salvat (fără internet?). Încearcă din nou.' : undefined }
    }),
  }
}

const DEBLOCARE = {
  android: 'Ține apăsat pe iconița Chat Web Gazpet → Informații aplicație → Notificări → Permite. Din Chrome: ⋮ → Setări → Setări site → Notificări → chat.gazpet.ro → Permite.',
  ios: 'Setări (iPhone) → Notificări → Chat Web Gazpet → Permite notificările.',
  calculator: 'Apasă pe iconița din stânga adresei (lacătul) → Permisiuni pentru acest site → Notificări → Permite, apoi reîncarcă pagina.',
}

function Buton({ T, onClick, children, principal, dezactivat, test }) {
  return (
    <button type="button" data-test={test} onClick={onClick} disabled={dezactivat}
      style={{ background: principal ? T.accent : 'transparent', color: principal ? T.accentText : T.text, border: principal ? 'none' : `1px solid ${T.border2}`,
        borderRadius: 10, padding: '9px 16px', fontSize: 14, fontWeight: 700, cursor: dezactivat ? 'default' : 'pointer', opacity: dezactivat ? 0.6 : 1, fontFamily: 'inherit' }}>
      {children}
    </button>
  )
}

/** fereastra deschisă de clopoțel */
export function PanouNotificari({ T, push, onInchide, onInstaleaza, m }) {
  const p = platforma(m)
  const loc = p.android ? 'android' : p.ios ? 'ios' : 'calculator'
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') onInchide() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onInchide])
  const nota = { fontSize: 12.5, color: T.muted, lineHeight: 1.5, marginTop: 10 }
  const { stare, lucreaza } = push
  return (
    <div role="dialog" aria-label="Notificări" onClick={onInchide}
      style={{ position: 'fixed', inset: 0, zIndex: 10020, background: 'rgba(5,10,18,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div data-test="panou-notificari" data-stare={stare} onClick={e => e.stopPropagation()}
        style={{ background: T.surface, color: T.text, borderRadius: 12, maxWidth: 440, width: '100%', maxHeight: '85vh', overflowY: 'auto', boxShadow: '0 10px 40px rgba(0,0,0,.4)', padding: 20, boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
          <div style={{ fontSize: 17, fontWeight: 800, flex: 1 }}>🔔 Notificări</div>
          <button type="button" onClick={onInchide} aria-label="Închide" style={{ background: 'transparent', border: 'none', color: T.muted, fontSize: 24, cursor: 'pointer' }}>×</button>
        </div>
        <div style={{ fontSize: 13.5, color: T.muted, lineHeight: 1.5, marginBottom: 12 }}>
          Primești un semnal pe acest dispozitiv când îți scrie cineva, chiar dacă chat-ul e închis. Pe ecranul blocat se vede doar numele conversației și cine a scris.
        </div>

        <div data-test="stare-notificari" style={{ fontSize: 14, fontWeight: 700, marginBottom: 10,
          color: stare === STARE.PORNIT ? T.green : stare === STARE.BLOCAT ? T.red : T.text }}>
          {stare === STARE.VERIFIC && 'Se verifică…'}
          {stare === STARE.PORNIT && (push.neconfirmat ? '● Pornite (neconfirmate încă)' : '● Pornite pe acest dispozitiv')}
          {stare === STARE.OPRIT && '○ Oprite pe acest dispozitiv'}
          {stare === STARE.BLOCAT && '⛔ Blocate din browser'}
          {stare === STARE.INDISPONIBIL && 'Indisponibile deocamdată'}
          {stare === STARE.IPHONE && 'Pe iPhone merg doar din iconița de pe ecran'}
          {stare === STARE.NESUPORTAT && 'Browserul acesta nu poate primi notificări'}
        </div>
        {push.mesaj && <div role="status" data-test="mesaj-notificari" style={{ fontSize: 13, color: T.text, background: T.caseta, borderRadius: 8, padding: '8px 10px', marginBottom: 10 }}>{push.mesaj}</div>}

        {stare === STARE.OPRIT && (
          <Buton T={T} principal onClick={push.porneste} dezactivat={lucreaza} test="porneste-notificari">{lucreaza ? 'Se pornește…' : 'Pornește notificările'}</Buton>
        )}
        {stare === STARE.OPRIT && <div style={nota}>Browserul te va întreba dacă permiți notificările: alege „Permite”.</div>}
        {stare === STARE.PORNIT && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Buton T={T} principal onClick={push.proba} dezactivat={lucreaza} test="proba-notificari">Trimite o notificare de probă</Buton>
            {/* „Oprește” rămâne apăsabil și cât o probă / o setare așteaptă serverul: oprirea nu așteaptă operația blocată (r3 Jakarinos) */}
            <Buton T={T} onClick={push.opreste} test="opreste-notificari">Oprește pe acest dispozitiv</Buton>
          </div>
        )}
        {stare === STARE.PORNIT && (
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13.5, marginTop: 14, cursor: arataTextDisponibil(push) ? 'pointer' : 'default' }}>
            <input type="checkbox" data-test="arata-text" checked={push.arataText === true} disabled={!arataTextDisponibil(push)} onChange={push.comutaText} style={{ marginTop: 3 }} />
            <span>Arată începutul mesajului în notificare<br /><span style={{ fontSize: 12, color: T.muted }}>
              {push.arataText === undefined ? 'Se citește setarea…' : push.arataText === null ? 'Setarea nu s-a putut citi acum.' : 'Atenție: textul se vede și pe ecranul blocat. Se aplică pe toate dispozitivele tale.'}</span></span>
          </label>
        )}
        {stare === STARE.BLOCAT && <div style={nota} data-test="deblocare">Ca să le deblochezi: {DEBLOCARE[loc]}</div>}
        {stare === STARE.INDISPONIBIL && <div style={nota}>Funcția nu e încă activă pe server. Notificările din pagina deschisă merg în continuare.</div>}
        {stare === STARE.IPHONE && (
          <>
            <div style={nota}>Pe iPhone / iPad (iOS 16.4 sau mai nou) notificările merg doar dacă chat-ul e adăugat pe ecranul principal: în Safari Partajează → „Adaugă pe ecranul principal”, apoi deschide chat-ul din iconița nouă și apasă din nou pe clopoțel.</div>
            {onInstaleaza && <div style={{ marginTop: 10 }}><Buton T={T} onClick={onInstaleaza} test="pasi-iphone">Arată-mi pașii</Buton></div>}
          </>
        )}
        {stare === STARE.NESUPORTAT && !push.mesaj && (
          <div style={nota}>{p.iosVechi ? 'Ai nevoie de iOS 16.4 sau mai nou.' : 'Deschide chat-ul în Chrome, Edge sau Safari (nu din altă aplicație).'}</div>
        )}

        {stare === STARE.PORNIT && p.android && (
          <div style={nota} data-test="indiciu-android">Pe Android: dacă notificările întârzie, scoate Chrome (și Chat Web Gazpet) din economisirea bateriei: Setări → Aplicații → Chrome → Baterie → Fără restricții.</div>
        )}
        {stare === STARE.PORNIT && !p.android && !p.ios && (
          <div style={nota}>Pe calculator notificările vin cât timp Edge / Chrome rulează, chiar cu fereastra chat-ului închisă.</div>
        )}
      </div>
    </div>
  )
}
const arataTextDisponibil = push => !push.lucreaza && typeof push.arataText === 'boolean' && !push.neconfirmat
