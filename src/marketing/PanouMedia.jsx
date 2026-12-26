// Panoul „Poze / clip” al unei postări libere: alegerea fișierelor (verificate local), previzualizarea, urcarea cu progres,
// Oprește / Continuă / Renunță, apoi legarea fișierelor de postare (salveaza). Dacă pagina se închide la jumătate, aceleași fișiere
// alese din nou pe aceeași postare continuă de unde au rămas (registrul din marketingMedia.js).
import { useEffect, useRef, useState } from 'react'
import { G, S } from './marketingTema.js'
import { BUCKET_MEDIA, cheieUrcare, curataUrcariVechi, formatDurata, formatMarime, uitaUrcare, urcaReluabil, verificaFisiere, caleMedia } from './marketingMedia.js'

const previzualizare = (f) => { try { return URL.createObjectURL(f) } catch { return null } }   // fără previzualizare dacă browserul nu poate
const uuid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : null)

export default function PanouMedia({ postare, fisiereInitiale, porneste, ctxUrcare, salveaza, laInchidere, stocare }) {
  const st = stocare || globalThis.localStorage
  const [alegere, setAlegere] = useState(null)       // rezultatul verificaFisiere
  const [elemente, setElemente] = useState([])       // [{fisier, ext, contentType, durataSec, cale, urcat, total, stare, url}]
  const [lucreaza, setLucreaza] = useState(false)
  const [mesaj, setMesaj] = useState(null)           // {tip:'ok'|'err', text}
  const ctrl = useRef(null)
  const el = useRef([])
  const pornit = useRef(false)
  const viu = useRef(true)
  const intrare = useRef(null)
  useEffect(() => { viu.current = true; curataUrcariVechi(st); return () => { viu.current = false; ctrl.current?.abort(); el.current.forEach((x) => x.url && URL.revokeObjectURL?.(x.url)) } }, [])
  const seteaza = (lista) => { el.current = lista; if (viu.current) setElemente([...lista]) }

  // fiecare alegere are numărul ei: lotul anterior se invalidează imediat (nu mai poate fi urcat), iar rezultatul unei verificări
  // depășite se ignoră; cât se verifică, urcarea e oprită
  const generatie = useRef(0)
  const [validez, setValidez] = useState(false)
  const validezRef = useRef(false)
  const alege = async (lista) => {
    const g = ++generatie.current
    setMesaj(null); setAlegere(null)
    el.current.forEach((x) => x.url && URL.revokeObjectURL?.(x.url))
    seteaza([])
    validezRef.current = true; setValidez(true)
    const r = await verificaFisiere(lista)
    if (!viu.current || g !== generatie.current) return null
    validezRef.current = false; setValidez(false)
    setAlegere(r)
    if (!r.ok) { seteaza([]); return null }
    const noi = []
    for (const e of r.elemente) {
      const u = uuid()
      if (!u) { setAlegere({ ok: false, erori: ['Browserul nu poate pregăti urcarea. Folosește un browser actualizat.'] }); seteaza([]); return null }
      noi.push({ ...e, cale: caleMedia(postare.id, e.ext, u), urcat: 0, total: e.fisier.size, stare: 'asteapta', url: previzualizare(e.fisier) })
    }
    seteaza(noi)
    return noi
  }

  const urca = async () => {
    if (lucreaza || validezRef.current || !el.current.length) return
    // lotul validat și generația lui se iau ÎMPREUNĂ, în același moment
    const g = generatie.current
    const lot = el.current
    const arata = () => { if (g === generatie.current) seteaza(lot) }
    setLucreaza(true); setMesaj(null)
    const c = new AbortController(); ctrl.current = c
    try {
      const ctx = await ctxUrcare()
      for (const x of lot) {
        if (g !== generatie.current) return
        if (x.stare === 'gata') continue
        x.stare = 'urca'; arata()
        try {
          x.cale = await urcaReluabil({
            ...ctx, bucket: BUCKET_MEDIA, fisier: x.fisier, cale: x.cale, contentType: x.contentType, cheie: cheieUrcare(postare.id, x.fisier),
            stocare: st, semnal: c.signal, laProgres: (a, t) => { x.urcat = a; x.total = t; arata() },
          })
          x.stare = 'gata'; x.urcat = x.total; arata()
        } catch (e) {
          x.stare = e?.oprita ? 'oprit' : 'eroare'; arata()
          if (viu.current && g === generatie.current) setMesaj(e?.oprita ? { tip: 'ok', text: 'Urcarea e oprită. Apasă „Continuă” când vrei; merge și după ce închizi pagina (alegi aceleași fișiere).' } : { tip: 'err', text: e?.message || 'Urcarea nu a mers.' })
          return
        }
      }
      if (g !== generatie.current) return   // între timp s-a ales altceva: nu atașăm lotul vechi
      const tip = lot[0]?.ext === 'mp4' ? 'clip' : 'poze'
      const patch = tip === 'clip' ? { clip: lot[0].cale, clip_durata_sec: lot[0].durataSec, poze: [] } : { poze: lot.map((x) => x.cale), clip: null, clip_durata_sec: null }
      const ok = await salveaza(patch)
      if (ok) lot.forEach((x) => uitaUrcare(st, cheieUrcare(postare.id, x.fisier)))   // abia acum: fișierele sunt ale postării
      if (ok && viu.current) { setMesaj({ tip: 'ok', text: tip === 'clip' ? 'Clipul e atașat postării.' : 'Pozele sunt atașate postării.' }); laInchidere?.(true) }
    } catch (e) {
      if (viu.current) setMesaj({ tip: 'err', text: e?.message || 'Urcarea nu a mers.' })
    } finally {
      if (viu.current) setLucreaza(false)
    }
  }
  const opreste = () => ctrl.current?.abort()
  const renunta = () => {
    ctrl.current?.abort()
    el.current.forEach((x) => uitaUrcare(st, cheieUrcare(postare.id, x.fisier)))
    laInchidere?.(false)
  }

  // fișierele alese în formularul „Postare liberă” pornesc singure, o singură dată
  useEffect(() => {
    if (pornit.current || !fisiereInitiale?.length) return
    pornit.current = true
    alege(fisiereInitiale).then((noi) => { if (noi && porneste) urca() })
  }, [])

  const total = elemente.reduce((a, x) => a + x.total, 0) || 1
  const urcat = elemente.reduce((a, x) => a + x.urcat, 0)
  const procent = Math.floor((100 * urcat) / total)
  const oprit = elemente.some((x) => x.stare === 'oprit' || x.stare === 'eroare')
  const clip = alegere?.ok && alegere.tip === 'clip' ? elemente[0] : null
  return (
    <div style={{ ...S.card, padding: 12, marginTop: 10, borderColor: G.accent + '88', display: 'grid', gap: 8 }} aria-label="Poze sau clip">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 13 }}>📎 Poze sau un clip</b>
        <span style={{ fontSize: 11.5, color: G.muted }}>Poze JPG / PNG (cel mult 10, câte 15 MB) sau un singur clip .mp4 (cel mult 200 MB).</span>
      </div>
      {((postare.poze || []).length > 0 || postare.clip) && <div style={{ fontSize: 11.5, color: G.orange }}>Postarea are deja fișiere: cele alese acum le înlocuiesc.</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input ref={intrare} type="file" multiple accept=".jpg,.jpeg,.png,.mp4,image/jpeg,image/png,video/mp4" aria-label="Alege fișierele"
          style={{ display: 'none' }} onChange={(e) => { const f = Array.from(e.target.files || []); e.target.value = ''; if (f.length) alege(f) }} />
        <button type="button" style={S.btnS} disabled={lucreaza} onClick={() => intrare.current?.click()}>📂 Alege poze sau un clip</button>
        {elemente.length > 0 && !lucreaza && !oprit && <button type="button" style={S.btnP} onClick={urca}>⬆ Urcă {elemente.length === 1 ? 'fișierul' : `${elemente.length} fișiere`}</button>}
        {lucreaza && <button type="button" style={S.btnS} onClick={opreste}>⏸ Oprește</button>}
        {!lucreaza && oprit && <button type="button" style={S.btnP} onClick={urca}>▶ Continuă</button>}
        <button type="button" style={{ ...S.btnS, marginLeft: 'auto' }} onClick={renunta}>Renunță</button>
      </div>
      {validez && <div style={{ fontSize: 12, color: G.muted }}>Verific fișierele…</div>}
      {alegere && !alegere.ok && <div role="alert" style={{ color: G.red, fontSize: 12.5, display: 'grid', gap: 3 }}>{alegere.erori.map((e) => <div key={e}>• {e}</div>)}</div>}
      {clip && (
        <div style={{ display: 'grid', gap: 4 }}>
          {clip.url && <video src={clip.url} controls preload="metadata" style={{ width: '100%', maxHeight: 260, background: '#000', borderRadius: 6 }} />}
          <span style={{ fontSize: 12, color: G.muted }}>🎬 Clip · {formatDurata(clip.durataSec)} · {formatMarime(clip.total)}</span>
        </div>
      )}
      {!clip && elemente.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {elemente.map((x, i) => (
            <div key={x.cale} style={{ width: 84, height: 64, borderRadius: 6, overflow: 'hidden', background: G.bg, position: 'relative', border: `2px solid ${x.stare === 'gata' ? G.green : G.border2}` }}>
              {x.url && <img src={x.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
              <span style={{ position: 'absolute', top: 2, left: 4, fontSize: 11, fontWeight: 800, color: '#fff', textShadow: '0 0 3px #000' }}>{i + 1}</span>
            </div>
          ))}
        </div>
      )}
      {elemente.length > 0 && (lucreaza || urcat > 0) && (
        <div>
          <div role="progressbar" aria-valuenow={procent} aria-valuemin={0} aria-valuemax={100} style={{ height: 8, borderRadius: 4, background: G.border2, overflow: 'hidden' }}>
            <div style={{ width: `${procent}%`, height: '100%', background: oprit ? G.orange : G.green, transition: 'width .2s' }} />
          </div>
          <div style={{ fontSize: 11.5, color: G.muted, marginTop: 3 }}>{procent}% · {formatMarime(urcat)} din {formatMarime(total)}{lucreaza ? ' · se urcă…' : ''}</div>
        </div>
      )}
      {mesaj && <div style={{ fontSize: 12.5, color: mesaj.tip === 'err' ? G.red : G.green }}>{mesaj.text}</div>}
    </div>
  )
}
