// ════════════════════════════════════════════════════════════════════════════
// Chat Web Gazpet: MESAJELE VOCALE pe ecran (etapa 3; logica în chatVocal.js, trimiterea în chatMotor.js: trimiteVocal).
//   - CardVocal: în bulă: play / pauză, durata, bara de progres (cu derulare), UN singur vocal se aude odată; legătura semnată
//     se cere LA REDARE (nu la încărcarea listei) și se cere din nou dacă a expirat; dacă telefonul nu poate reda formatul, „Descarcă”.
//     Local (în trimitere): durata + încărcarea / trimiterea, ca la documente.
//   - InregistrareVocala: bara de înregistrare (cronometru, Renunță, Oprește, Trimite), apoi ascultarea înainte de trimitere;
//     trimiterea DOAR la apăsarea omului; explicațiile la microfon refuzat (Android / iPhone / calculator).
// ════════════════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef } from 'react'
import { creeazaInregistrare, textDurata, textMotiv, DURATA_MAXIMA_S } from './chatVocal.js'

// un singur vocal se aude odată (în toată pagina)
let redareCurenta = null
const pornesteRedarea = el => { if (redareCurenta && redareCurenta !== el) { try { redareCurenta.pause() } catch { /* nimic */ } } redareCurenta = el }

const VALABILITATE_URL_MS = 100 * 1000          // legătura semnată ține 120 s (chatMotor: linkDocument); se cere din nou după 100 s

export function CardVocal({ doc, local, motor, T }) {
  const audio = useRef(null)
  const url = useRef(null)                 // { url, la }
  const gen = useRef(0)
  const reincercat = useRef(false)
  const vrea = useRef(false)               // omul a cerut redarea (după o legătură expirată, redarea se reia singură)
  const [canta, setCanta] = useState(false)
  const [pozitie, setPozitie] = useState(0)
  const [lucru, setLucru] = useState(false)
  const [eroare, setEroare] = useState(null)
  const [nuRedare, setNuRedare] = useState(false)
  const total = Math.max(1, Number(doc.durata_s) || 1)
  // L24: la demontare / alt document: oprit, nimic venit după nu mai pornește redarea
  useEffect(() => {
    const g = gen
    return () => { g.current++; try { audio.current?.pause() } catch { /* nimic */ } if (redareCurenta === audio.current) redareCurenta = null }
  }, [doc.cale])

  const cereUrl = async () => {
    const g = gen.current
    const r = await motor.linkDocument(doc.cale, doc.nume, { descarca: false })
    if (g !== gen.current) return null
    if (!r?.ok) { setEroare(r?.motiv || 'Mesajul vocal nu s-a putut încărca.'); return null }
    url.current = { url: r.url, la: Date.now() }
    return r.url
  }
  const reda = async () => {
    const el = audio.current
    if (!el || !motor || lucru) return
    setEroare(null)
    vrea.current = true
    if (!url.current || Date.now() - url.current.la > VALABILITATE_URL_MS) {
      setLucru(true)
      const u = await cereUrl()
      setLucru(false)
      if (!u) return
      const t = el.currentTime || 0
      el.src = u
      try { if (t) el.currentTime = t } catch { /* nimic */ }
    }
    pornesteRedarea(el)
    try { await el.play() } catch (e) {
      if (e?.name === 'NotAllowedError') setEroare('Apasă din nou pe ▶ ca să asculți.')
      else if (e?.name !== 'AbortError') setNuRedare(true)
    }
  }
  const pauza = () => { vrea.current = false; try { audio.current?.pause() } catch { /* nimic */ } }
  // eroare la redare: legătura a expirat (se cere o dată din nou) sau formatul nu se poate reda aici (atunci „Descarcă”)
  const laEroare = async () => {
    if (!url.current) return
    if (!reincercat.current) {
      reincercat.current = true
      url.current = null
      if (vrea.current) await reda()
      return
    }
    setCanta(false)
    setNuRedare(true)
  }
  const descarca = async () => {
    if (!motor || lucru) return
    setLucru(true)
    const g = gen.current
    const r = await motor.linkDocument(doc.cale, doc.nume, { descarca: true })
    if (g !== gen.current) return
    setLucru(false)
    if (!r?.ok) { setEroare(r?.motiv || 'Mesajul vocal nu s-a putut descărca.'); return }
    const a = document.createElement('a')
    a.href = r.url
    document.body.appendChild(a); a.click(); a.remove()
  }
  const derulare = v => {
    const el = audio.current
    setPozitie(v)
    if (el && el.src) { try { el.currentTime = v } catch { /* nimic */ } }
  }

  const btn = { background: T.accent, color: T.accentText, border: 'none', borderRadius: '50%', width: 38, height: 38, fontSize: 16, fontWeight: 800, cursor: 'pointer', flexShrink: 0 }
  const procent = Math.round((doc.progres || 0) * 100)
  if (local) {
    return (
      <div data-test="vocal" data-local="da" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '6px 8px 2px', minWidth: 200 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 700 }}>
          <span aria-hidden="true" style={{ fontSize: 20 }}>🎤</span> Mesaj vocal · {textDurata(doc.durata_s)}
        </div>
        {doc.stare === 'asteptare' && doc.faza === 'incarcare' && (
          <div role="progressbar" aria-label="Încărcare" aria-valuemin={0} aria-valuemax={100} aria-valuenow={procent}
            style={{ height: 5, borderRadius: 3, background: T.border, overflow: 'hidden' }}>
            <div style={{ width: `${procent}%`, height: '100%', background: T.accent }} />
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, flexWrap: 'wrap' }}>
          <span data-test="document-stare" style={{ opacity: 0.8 }}>
            {doc.stare !== 'asteptare' ? '' : doc.faza === 'incarcare' ? `Se încarcă ${procent}%` : doc.faza === 'trimitere' ? 'Se trimite…'
              : doc.rpcNecunoscut ? 'Se verifică dacă a ajuns…' : 'În așteptare'}
          </span>
          {doc.stare === 'asteptare' && doc.faza !== 'trimitere' && !doc.rpcNecunoscut && (
            <button onClick={() => motor?.anuleazaDocument(doc.client_id)} style={{ background: 'transparent', border: `1px solid ${T.border2}`, color: T.muted, borderRadius: 6, padding: '3px 9px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>Anulează</button>
          )}
        </div>
      </div>
    )
  }
  return (
    <div data-test="vocal" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '6px 8px 2px', minWidth: 220, maxWidth: 'min(330px, 100%)' }}>
      <audio ref={audio} preload="none" data-test="vocal-audio"
        onPlay={() => { setCanta(true); pornesteRedarea(audio.current) }} onPause={() => setCanta(false)}
        onEnded={() => { vrea.current = false; setCanta(false); setPozitie(0) }} onTimeUpdate={e => setPozitie(e.currentTarget.currentTime || 0)}
        onPlaying={() => { reincercat.current = false }} onError={laEroare} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {canta
          ? <button type="button" onClick={pauza} aria-label="Pauză" data-test="vocal-pauza" style={btn}>❚❚</button>
          : <button type="button" onClick={reda} disabled={lucru} aria-label={`Ascultă mesajul vocal (${textDurata(doc.durata_s)})`} data-test="vocal-play" style={{ ...btn, opacity: lucru ? 0.6 : 1 }}>▶</button>}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <input type="range" min={0} max={total} step={0.1} value={Math.min(pozitie, total)} aria-label="Poziția în mesajul vocal"
            onChange={e => derulare(Number(e.target.value))} data-test="vocal-progres" style={{ width: '100%', accentColor: T.accent }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, opacity: 0.75 }}>
            <span data-test="vocal-pozitie">{textDurata(pozitie)}</span>
            <span data-test="vocal-durata">{textDurata(doc.durata_s)}</span>
          </div>
        </div>
      </div>
      {nuRedare && (
        <div role="alert" data-test="vocal-nu-reda" style={{ fontSize: 12, color: T.yellow, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>Mesajul nu se poate asculta pe acest dispozitiv.</span>
          <button type="button" onClick={descarca} disabled={lucru} style={{ background: 'transparent', border: `1px solid ${T.accent}88`, color: T.accent, borderRadius: 6, padding: '2px 8px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>Descarcă</button>
        </div>
      )}
      {eroare && <div role="alert" style={{ color: T.red, fontSize: 12 }}>{eroare}</div>}
    </div>
  )
}

const NOTE_OPRIRE = {
  maxim: `Ai ajuns la ${DURATA_MAXIMA_S / 60} minute; înregistrarea s-a oprit. Ascult-o și trimite-o sau renunță.`,
  ascuns: 'Înregistrarea s-a oprit pentru că ecranul s-a stins sau ai ieșit din aplicație. Ce s-a înregistrat până atunci e aici: ascult-o și trimite-o sau renunță.',
  microfon: 'Microfonul s-a oprit (poate un apel). Ce s-a înregistrat până atunci e aici: ascult-o și trimite-o sau renunță.',
}

/**
 * Bara de înregistrare (înlocuiește caseta de scris cât e deschisă). raspuns = bara de citat a conversației (vocalul pleacă și el ca
 * răspuns, dacă originalul e valabil). mediu = injectabil în teste (chatVocal.js: creeazaInregistrare).
 */
export function InregistrareVocala({ motor, chatId, uid = null, raspuns = null, onRenuntaRaspuns = null, onInchide, T, mediu = null }) {
  const [st, setSt] = useState({ faza: 'cere', secunde: 0 })
  const [eroare, setEroare] = useState(null)
  const [urlAscultare, setUrlAscultare] = useState(null)
  const ctrl = useRef(null)
  const trimis = useRef(false)
  const lucreaza = useRef(false)
  useEffect(() => {
    let stocare = null
    try { stocare = globalThis.localStorage } catch { stocare = null }
    const c = creeazaInregistrare({ mediu: { stocare, uid, ...(mediu || {}) }, onStare: s => setSt(s) })
    ctrl.current = c
    c.porneste()
    // plecarea din conversație / închiderea: microfonul se eliberează, nimic nu se trimite
    return () => { if (!trimis.current) c.renunta() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // ascultarea înainte de trimitere (legătura locală se eliberează la schimbare / închidere)
  useEffect(() => {
    if (st.faza !== 'gata' || !st.blob) { setUrlAscultare(null); return undefined }
    let u = null
    try { u = URL.createObjectURL(st.blob) } catch { u = null }
    setUrlAscultare(u)
    return () => { try { if (u) URL.revokeObjectURL(u) } catch { /* nimic */ } }
  }, [st.faza, st.blob])
  // o înregistrare netrimisă: browserul întreabă înainte de închiderea filei
  useEffect(() => {
    if (!['cere', 'inregistreaza', 'opreste', 'gata'].includes(st.faza)) return undefined
    const f = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', f)
    return () => window.removeEventListener('beforeunload', f)
  }, [st.faza])
  useEffect(() => {
    const k = e => { if (e.key === 'Escape') { e.preventDefault(); renunta() } }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  const renunta = () => { ctrl.current?.renunta(); onInchide?.() }
  const opreste = () => { ctrl.current?.opreste('om') }
  const trimite = async () => {
    if (lucreaza.current || !ctrl.current) return
    lucreaza.current = true
    try {
      let s = ctrl.current.stare()
      if (s.faza === 'inregistreaza') s = await ctrl.current.opreste('om')
      if (s.faza !== 'gata') return                              // prea scurt / eroare: motivul e pe ecran
      const x = raspuns && raspuns.chatId === chatId ? raspuns : null
      const r = motor?.trimiteVocal(chatId, { blob: s.blob, durata_s: s.durata_s, extensie: s.extensie, mime: s.mime }, x?.valid ? { raspunsLa: x.id } : {})
      if (!r?.ok) { setEroare(r?.motiv || 'Mesajul vocal nu s-a putut trimite.'); return }
      trimis.current = true
      ctrl.current?.incheie()
      if (x) onRenuntaRaspuns?.(x)
      onInchide?.()
    } finally { lucreaza.current = false }
  }
  const ua = (() => { try { return navigator.userAgent || '' } catch { return '' } })()
  const atingeri = (() => { try { return navigator.maxTouchPoints || 0 } catch { return 0 } })()
  const buton = (fundal, culoare) => ({ background: fundal, color: culoare, border: fundal === 'transparent' ? `1px solid ${T.border2}` : 'none', borderRadius: 20, padding: '9px 14px', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 })
  const rosu = st.faza === 'inregistreaza'
  return (
    <div data-test="inregistrare-vocala" data-faza={st.faza} role="group" aria-label="Mesaj vocal" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {st.faza === 'eroare' ? (
        <div role="alert" data-test="vocal-eroare" style={{ fontSize: 13.5, color: T.text, lineHeight: 1.45 }}>{textMotiv(st.motiv, { ua, atingeri })}</div>
      ) : st.faza === 'gata' ? (
        <>
          {st.oprire && NOTE_OPRIRE[st.oprire] && <div role="status" data-test="vocal-nota" style={{ fontSize: 12.5, color: T.yellow, lineHeight: 1.4 }}>{NOTE_OPRIRE[st.oprire]}</div>}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span aria-hidden="true" style={{ fontSize: 18 }}>🎤</span>
            {urlAscultare && <audio controls src={urlAscultare} data-test="vocal-ascultare" aria-label="Ascultă înainte de trimitere" style={{ flex: 1, minWidth: 0, height: 36 }} />}
            <span data-test="vocal-durata-gata" style={{ fontSize: 13, color: T.muted, flexShrink: 0 }}>{textDurata(st.durata_s)}</span>
          </div>
        </>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, color: T.text }}>
          <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: '50%', background: rosu ? T.red : T.border2, flexShrink: 0 }} />
          <span role="timer" data-test="vocal-cronometru" style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>{textDurata(st.secunde)}</span>
          <span style={{ fontSize: 12.5, color: T.muted }}>
            {st.faza === 'cere' ? 'Se cere acces la microfon…' : st.faza === 'opreste' ? 'Se oprește…' : `din ${textDurata(DURATA_MAXIMA_S)}`}
          </span>
        </div>
      )}
      {eroare && <div role="alert" style={{ color: T.red, fontSize: 12.5 }}>{eroare}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button type="button" onClick={renunta} data-test="vocal-renunta" style={buton('transparent', T.text)}>{st.faza === 'eroare' ? 'Închide' : 'Renunță'}</button>
        {st.faza === 'eroare' && ['refuzat', 'ocupat', 'scurt', 'gol', 'eroare'].includes(st.motiv) && (
          <button type="button" onClick={() => ctrl.current?.porneste()} data-test="vocal-din-nou" style={buton('transparent', T.accent)}>Încearcă din nou</button>
        )}
        {st.faza === 'inregistreaza' && <button type="button" onClick={opreste} data-test="vocal-opreste" style={buton('transparent', T.text)}>⏹ Oprește și ascultă</button>}
        {(st.faza === 'inregistreaza' || st.faza === 'gata') && (
          <button type="button" onClick={trimite} data-test="vocal-trimite" aria-label="Trimite mesajul vocal" style={buton(T.accent, T.accentText)}>➤ Trimite</button>
        )}
      </div>
    </div>
  )
}
