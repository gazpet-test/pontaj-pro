// ════════════════════════════════════════════════════════════════
// CtcPaginiCarte.jsx — TKT-2026-0399: „✂ Pagini din cartea scanată”.
// Omul alege O DATĂ PDF-ul scanat al cărții (rămâne în browser, nu se urcă), vede miniaturile paginilor, bifează
// paginile unei poziții și apasă „Atașează”: browserul face un PDF doar din acele pagini (pdf.js din CDN → imagine
// ~160 dpi → jsPDF) și îl urcă pe poziție prin încărcarea obișnuită (incarcaFisier). Fără server, fără AI.
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef, useMemo } from 'react'
import jsPDF from 'jspdf'
import { G, inputSt, btn, btnMic, Modal } from './ctcUi.jsx'
import { parseIntervale, formatIntervale, comutaPagina, numeFisierPagini, scaraRandare, poateAtasa } from './ctcPagini.js'

// aceeași versiune / CDN ca OCR-ul de la Supape (fără pdf.js în bundle)
const CDN_PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'
const CDN_PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'
let pdfjsPromis = null
// exportat și pentru lipirea mai multor fișiere pe o poziție (CtcIncarcareModal.jsx), cu aceleași opțiuni de deschidere
export function incarcaPdfjs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib)
  if (!pdfjsPromis) {
    pdfjsPromis = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = CDN_PDFJS; s.async = true
      s.onload = () => window.pdfjsLib ? resolve(window.pdfjsLib) : reject(new Error('Componenta de citire PDF nu s-a încărcat'))
      s.onerror = () => reject(new Error('Nu am putut încărca componenta de citire PDF (verifică internetul)'))
      document.head.appendChild(s)
    }).then(lib => { lib.GlobalWorkerOptions.workerSrc = CDN_PDFJS_WORKER; return lib })
      .catch(e => { pdfjsPromis = null; throw e })   // o eroare de rețea nu blochează reîncercarea
  }
  return pdfjsPromis
}

// Opțiunile de deschidere: PDF-ul vine de la om (conținut extern). isEvalSupported:false = protecția recomandată de
// Mozilla pentru CVE-2024-4367 (pdf.js ≤ 4.1.392: un PDF construit poate rula JavaScript prin fonturi), plus fără
// scripturi / XFA din document. (Jak #1301 r1 P1)
export const OPTIUNI_PDFJS = Object.freeze({ isEvalSupported: false, enableXfa: false })
let idIncarcare = 0

/** Deschide PDF-ul cărții în browser. Întoarce { id, pdf, nrPagini, nume, marime } (id unic pe fiecare încărcare). */
export async function deschideCarteScanata(file) {
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) throw new Error('Alege un fișier PDF (cartea scanată).')
  const lib = await incarcaPdfjs()
  const pdf = await lib.getDocument({ ...OPTIUNI_PDFJS, data: new Uint8Array(await file.arrayBuffer()) }).promise
  return { id: ++idIncarcare, pdf, nrPagini: pdf.numPages, nume: file.name, marime: file.size }
}

export async function randeazaPagina(pdf, nr, scara) {
  const page = await pdf.getPage(nr)
  const vp1 = page.getViewport({ scale: 1 })
  const s = typeof scara === 'function' ? scara(vp1.width, vp1.height) : scara
  const vp = page.getViewport({ scale: s })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(vp.width)); canvas.height = Math.max(1, Math.floor(vp.height))
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)   // scanările cu transparență ies albe, nu negre în JPEG
  await page.render({ canvasContext: ctx, viewport: vp }).promise
  page.cleanup()
  return { canvas, latime: vp1.width, inaltime: vp1.height }
}

/** PDF nou din paginile alese (în ordinea lor), câte o imagine JPEG pe pagină, cu mărimea paginii originale. */
export async function construiestePdfPagini(pdf, pagini, { onProgres } = {}) {
  let doc = null
  for (let i = 0; i < pagini.length; i++) {
    onProgres && onProgres(i + 1, pagini.length)
    const { canvas, latime, inaltime } = await randeazaPagina(pdf, pagini[i], scaraRandare)
    const orient = latime > inaltime ? 'l' : 'p'
    if (!doc) doc = new jsPDF({ unit: 'pt', format: [latime, inaltime], orientation: orient, compress: true })
    else doc.addPage([latime, inaltime], orient)
    doc.addImage(canvas.toDataURL('image/jpeg', 0.82), 'JPEG', 0, 0, latime, inaltime, undefined, 'FAST')
    canvas.width = 0; canvas.height = 0   // eliberează memoria imediat
  }
  return doc.output('blob')
}

// Miniaturile se desenează una câte una (coadă comună), doar când ajung în fereastră.
function Miniatura({ pdf, nr, selectata, folosita, onClick, coada }) {
  const ref = useRef(null)
  const [stare, setStare] = useState('asteapta')   // asteapta | gata | eroare
  useEffect(() => {
    const el = ref.current
    if (!el || stare !== 'asteapta') return
    let viu = true
    const obs = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      obs.disconnect()
      coada.current = coada.current.then(async () => {
        if (!viu) return
        try {
          const { canvas } = await randeazaPagina(pdf, nr, (w, h) => 150 / Math.max(w, h))
          if (!viu || !ref.current) return
          ref.current.replaceChildren(canvas)
          canvas.style.width = '100%'; canvas.style.height = '100%'; canvas.style.objectFit = 'contain'
          setStare('gata')
        } catch (_) { if (viu) setStare('eroare') }
      })
    }, { rootMargin: '200px' })
    obs.observe(el)
    return () => { viu = false; obs.disconnect() }
  }, [pdf, nr, stare, coada])
  return (
    <div onClick={onClick} title={folosita ? `Pagina ${nr} — deja pusă pe: ${folosita}` : `Pagina ${nr}`}
      style={{ cursor: 'pointer', borderRadius: 8, padding: 4, background: selectata ? G.ctc + '33' : G.card2, border: `2px solid ${selectata ? G.ctc : folosita ? G.green + '88' : G.border}`, userSelect: 'none' }}>
      <div style={{ position: 'relative', height: 150, background: '#fff', borderRadius: 4, overflow: 'hidden' }}>
        {/* containerul canvas-ului NU are copii React (îi înlocuim conținutul din afara React-ului) */}
        <div ref={ref} style={{ position: 'absolute', inset: 0 }} />
        {stare !== 'gata' && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#999', fontSize: 11 }}>{stare === 'eroare' ? '⚠ nu se poate afișa' : '…'}</div>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4, fontSize: 11 }}>
        <input type="checkbox" readOnly checked={selectata} style={{ pointerEvents: 'none' }} />
        <b>{nr}</b>
        {folosita && <span style={{ color: G.green, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>✓ {folosita}</span>}
      </div>
    </div>
  )
}

/**
 * Fereastra „✂ Pagini din cartea scanată” pentru o poziție.
 * carteScanata / onCarteScanata: cartea aleasă rămâne în ecranul cărții (aceeași carte pentru toate pozițiile).
 * folosite: { [pagina]: denumirea poziției } — doar în sesiunea curentă, ca ajutor vizual.
 * onAtaseaza(file, pagini): urcă fișierul pe poziție (aruncă eroare dacă nu reușește).
 */
export default function CtcPaginiCarte({ doc, carteScanata, onCarteScanata, folosite, onAtaseaza, onClose }) {
  const [deschid, setDeschid] = useState(false)
  const [eroare, setEroare] = useState(null)
  const [sel, setSel] = useState(() => new Set())
  const [text, setText] = useState('')
  const [ultima, setUltima] = useState(null)
  const [progres, setProgres] = useState(null)   // 'i/n' cât se construiește + urcă
  const coada = useRef(Promise.resolve())
  const inputRef = useRef(null)
  // generația deschiderii: o carte care termină de încărcat după închiderea ferestrei sau după altă alegere nu mai
  // înlocuiește nimic și se distruge (Jak #1301 r1 P2)
  const genCarte = useRef(0)
  useEffect(() => () => { genCarte.current++ }, [])
  const lucrez = progres != null
  const max = carteScanata?.nrPagini || 0

  const alegeCarte = async (file) => {
    const g = ++genCarte.current
    setDeschid(true); setEroare(null)
    let c = null
    try {
      c = await deschideCarteScanata(file)
      if (g !== genCarte.current) { c.pdf?.destroy?.(); return }
      onCarteScanata(c)
      setSel(new Set()); setText(''); setUltima(null)
    } catch (e) {
      if (g === genCarte.current) setEroare(e.message || String(e))
    } finally { if (g === genCarte.current) setDeschid(false) }
  }

  const schimbaText = (v) => {
    setText(v)
    const r = parseIntervale(v, max)
    if (!r.eroare) setSel(new Set(r.pagini))
  }
  const eroareText = useMemo(() => parseIntervale(text, max).eroare, [text, max])
  const clickPagina = (nr, ev) => {
    if (lucrez) return
    const n = comutaPagina(sel, nr, { ultima, shift: ev.shiftKey })
    setSel(n); setUltima(nr); setText(formatIntervale([...n]))
  }
  const pagini = useMemo(() => [...sel].sort((a, b) => a - b), [sel])

  const atasabil = poateAtasa({ pagini, lucrez, deschid, eroareText, areCarte: !!carteScanata })
  const ataseaza = async () => {
    if (!atasabil) return   // și cât se deschide altă carte: paginile bifate sunt ale cărții vechi (Jak #1301 r2)
    if (doc.fisier_path && !window.confirm(`Poziția „${doc.denumire_document}” are deja un fișier (${doc.fisier_nume}). Îl înlocuiești cu paginile ${formatIntervale(pagini)}?`)) return
    setEroare(null); setProgres(`0/${pagini.length}`)
    try {
      const blob = await construiestePdfPagini(carteScanata.pdf, pagini, { onProgres: (i, n) => setProgres(`${i}/${n}`) })
      setProgres('se urcă')
      const file = new File([blob], numeFisierPagini(doc.denumire_document, pagini), { type: 'application/pdf' })
      await onAtaseaza(file, pagini)
    } catch (e) { setEroare(e.message || String(e)); setProgres(null) }
  }

  return (
    <Modal titlu={`✂ Pagini din cartea scanată → „${doc.denumire_document}”`} onClose={() => { if (!lucrez) onClose() }} latime={1100}>
      <input ref={inputRef} type="file" accept="application/pdf" style={{ display: 'none' }}
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) alegeCarte(f) }} />
      {!carteScanata ? (
        <div style={{ textAlign: 'center', padding: '26px 10px' }}>
          <div style={{ color: G.muted, fontSize: 13, marginBottom: 14 }}>
            Alege o dată PDF-ul scanat al cărții. Rămâne doar în browser până închizi cartea: nu se urcă întreg.<br />
            Apoi bifezi paginile fiecărei poziții, iar pe poziție se urcă doar paginile acelea.
          </div>
          <button onClick={() => inputRef.current?.click()} disabled={deschid} style={btn(G.ctc, true)}>{deschid ? 'Se deschide…' : '📂 Alege cartea scanată (PDF)'}</button>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12, fontSize: 12.5 }}>
            <span style={{ color: G.muted, flex: 1, minWidth: 200 }}>📘 <b style={{ color: G.text }}>{carteScanata.nume}</b> · {max} pagini</span>
            <button onClick={() => inputRef.current?.click()} disabled={deschid || lucrez} style={btnMic(G.muted)}>{deschid ? 'Se deschide…' : 'Altă carte'}</button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
            <span style={{ fontSize: 12, color: G.muted }}>Pagini:</span>
            <input value={text} onChange={e => schimbaText(e.target.value)} disabled={lucrez} placeholder="ex. 3-5, 8"
              style={{ ...inputSt, width: 260, borderColor: eroareText ? G.red : undefined }} />
            <span style={{ fontSize: 11.5, color: G.dim }}>sau click pe miniaturi (Shift + click = interval)</span>
            {!!sel.size && !lucrez && <button onClick={() => { setSel(new Set()); setText(''); setUltima(null) }} style={btnMic(G.muted)}>Golește</button>}
          </div>
          {eroareText && <div style={{ color: G.red, fontSize: 12, marginBottom: 6 }}>{eroareText}</div>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8, maxHeight: '52vh', overflowY: 'auto', padding: 2, margin: '8px 0 14px' }}>
            {Array.from({ length: max }, (_, i) => i + 1).map(nr => (
              <Miniatura key={carteScanata.id + ':' + nr} pdf={carteScanata.pdf} nr={nr} coada={coada}
                selectata={sel.has(nr)} folosita={folosite?.[nr]} onClick={(ev) => clickPagina(nr, ev)} />
            ))}
          </div>
        </>
      )}
      {eroare && <div style={{ color: G.red, fontSize: 12.5, marginBottom: 10 }}>⚠ {eroare}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}>
        {lucrez && <span style={{ fontSize: 12, color: G.muted, marginRight: 'auto' }}>{progres === 'se urcă' ? 'Se urcă pe poziție…' : `Se pregătește pagina ${progres}…`}</span>}
        <button onClick={onClose} disabled={lucrez} style={btn(G.muted)}>Închide</button>
        {carteScanata && (
          <button onClick={ataseaza} disabled={!atasabil} style={{ ...btn(G.ctc, true), opacity: atasabil ? 1 : 0.5 }}>
            {pagini.length ? `Atașează ${pagini.length} ${pagini.length === 1 ? 'pagină' : 'pagini'} (${formatIntervale(pagini)})` : 'Bifează paginile'}
          </button>
        )}
      </div>
    </Modal>
  )
}
