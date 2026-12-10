// ===========================================================================
// MODUL IZOMETRIE — Pachete lansare țeavă · Tronsoane · Cumulat final
// ===========================================================================
// 21.05.2026 — FAZA 2:
//   • Editor inline țevi cu URL param ?pachet=ID (toggle list ↔ editor)
//   • Cell editing: click direct pe celulă, Tab/Enter/Esc/Ctrl+V paste
//   • POZ KM auto-cascade client-side (preview optimist) + refetch după save
//   • Validări live debounced 400ms (serie cross-proiect, sudură cross-tronson)
//   • Salvare hibridă: optimistic per blur + buton manual „Salvează tot"
//   • 4 butoane add rând: țeavă/curbă/legare/separator
//   • Sufix R automat → sudura_refacuta=true + badge
//   • Delete per rând + bulk delete prin checkbox
// 20.05.2026 — FAZA 1:
//   • Listare proiecte execuție (selectabile via dropdown header)
//   • Sidebar cu 11 tronsoane T1-T11 + KPI mini (pachete + lungime)
//   • Main: listă pachete pe tronson + creare pachet nou manual
//   • Placeholder pentru bulk import Excel (Faza B viitor)
// Stack: 8 tabele BD în public.executie_* + RLS permissive + 13 triggere
// ===========================================================================

import { lazy, Suspense, useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from './lib/supabase.js'
import ImportExcelModal from './ImportExcelIzometrie.jsx'
import IzoSubcontractorModal from './IzoSubcontractorModal.jsx'
import IzoSubcontractorMarcaj from './IzoSubcontractorMarcaj.jsx'
import { citesteMarcaje } from './lib/izoSubcontractor.js'
import { generateCentralizatorXlsx } from './exportCentralizatorXlsx.js'
import { citesteArhivaNdt, executaExportIzo, descarcaExportIstoric, stergeExportIstoric, esteLivrareSeparata } from './izoExportIzoBd.js'
import { evalueazaExportIzo, grupeazaLipsuri, cereMetode, stareButonExport, coloaneAfisate, METODA_CAMP, diferenteFotografie, numeExportIzo, codDocumentAfisat, MOTIV_DEBLOCARE_MIN } from './lib/izoExportIzo.js'
import { normalizeazaRandBuletin, stareMetoda } from './lib/izoNdt.js'
import IzoExportInventarModal from './IzoExportInventarModal.jsx'   // PR5 „Export INVENTAR după lansare” (BULETINE_NDT_SPEC §16, R6–R8)
import { pachetPermiteInventar } from './lib/izoExportInventar.js'
import IzoStocTeava from './IzoStocTeava.jsx'
import { patchDinRegistru, indexFolosite, sugestiiRegistru, citesteTot, paznicCereri, reimprospateaza, salveazaAlegereRegistru, dezleagaDinRegistru } from './lib/izoRegistru.js'
import { planMutare, ordineDinRanduri, lipsaRpcMutare, stareMutareDinSonda, mesajEroareMutare } from './izoMutaPozitie.js'
import { propuneKmStart, textPropunere, citesteKmStart, salveazaKmStart, efecteSchimbare, citestePacheteTronson, recitestePachet, kmText } from './lib/izoKmStart.js'   // TKT-2026-0401
import { parseazaKmManual, calculeazaPozKm } from './lib/izoKmManual.js'
import { adaugaRandLaFinal, citesteRandurilePachetului, mesajAdaugare } from './lib/izoPozitieRand.js'   // TKT-2026-0402
const IzometrieTeren = lazy(() => import('./IzometrieTeren.jsx'))
const IzometrieAprobare = lazy(() => import('./IzometrieAprobare.jsx'))
const IzometrieGestionar = lazy(() => import('./IzometrieAprobare.jsx').then(m => ({ default: m.IzometrieGestionar })))
const IzoBandaTronson = lazy(() => import('./IzoBandaTronson.jsx'))   // banda conductei pe km, doar citire (docs/izometrie/CONDUCTA_TRONSOANE_SPEC.md)
const IzoBuletineNdt = lazy(() => import('./IzoBuletineNdt.jsx'))     // arhiva buletinelor NDT pe tronson (docs/izometrie/BULETINE_NDT_SPEC.md)
const IzoImportSuduriDosar = lazy(() => import('./IzoImportSuduriDosar.jsx'))   // CTC S1: sudurile din dosar (schema la zi) → izo_suduri (docs/ctc/S1_IMPORT_SUDURI_DOSAR.md)
const IzoCoordonateClase = lazy(() => import('./IzoCoordonateClase.jsx'))   // coordonatele sudurilor + clasele de locație pe tronson (BULETINE_NDT_SPEC §15, §16; PR4)

// Theme — paletă G consistentă cu Logistica/HR/Admin
const G = {
  bg:'#0D1117', surface:'#161B22', card:'#161B22', text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681',
  border:'#30363D', border2:'#21262D',
  blue:'#1F6FEB', green:'#2EA043', yellow:'#D29922', orange:'#F0883E', red:'#F85149',
  purple:'#A371F7', // accent modul Izometrie
  purpleDim:'#1F1530', greenDim:'#0F2A1E', redDim:'#3F1A1F', yellowDim:'#332100',
}

const S = {
  page: { padding:'24px 28px', minHeight:'calc(100vh - 60px)', background:G.bg, color:G.text, fontFamily:'-apple-system,BlinkMacSystemFont,Inter,sans-serif' },
  card: { background:G.card, borderRadius:12, border:`1px solid ${G.border}` },
  input: { width:'100%', background:G.bg, border:`1px solid ${G.border}`, borderRadius:8, padding:'9px 12px', color:G.text, fontSize:13, outline:'none' },
  btnP: { padding:'9px 16px', background:G.purple, color:'#fff', border:'none', borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:600 },
  btnS: { padding:'9px 16px', background:G.surface, color:G.text, border:`1px solid ${G.border}`, borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:500 },
  badge: { display:'inline-block', padding:'2px 8px', borderRadius:6, fontSize:11, fontWeight:600 },
}

// ===========================================================================
// HELPERS
// ===========================================================================

const fmtKm = (m) => {
  if (m == null) return '—'
  const km = Math.floor(m / 1000)
  const rest = Math.round(m % 1000)
  return `${km}+${String(rest).padStart(3,'0')}`
}

const fmtLungime = (m) => m == null ? '—' : `${Number(m).toFixed(2)} m`

const fmtDate = (d) => {
  if (!d) return '—'
  const dt = new Date(d)
  return `${String(dt.getDate()).padStart(2,'0')}.${String(dt.getMonth()+1).padStart(2,'0')}.${dt.getFullYear()}`
}

// Extrage unghi din DIMENSIUNE (ex: "610.0X8.00 30°" → "30°")
// Suportă atât ° (U+00B0 degree sign) cât și ˚ (U+02DA ring above — folosit în Excel Transgaz)
const extractUnghi = (dim) => {
  if (!dim) return null
  const m = String(dim).match(/(\d+)\s*[°˚]/)
  return m ? `${m[1]}°` : null
}

// Parse SUDURĂ cu sufix R → returnează { cod, refacuta }
const parseSudura = (raw) => {
  if (!raw) return { cod: null, refacuta: false }
  const s = String(raw).trim()
  if (s.endsWith('R')) return { cod: s.slice(0, -1).trim(), refacuta: true }
  return { cod: s, refacuta: false }
}

// Toast minimal (consistent cu Logistica/HR)
function useToast() {
  const [toast, setToast] = useState(null)
  const show = (msg, kind='info') => {
    setToast({ msg, kind })
    setTimeout(() => setToast(null), 3500)
  }
  return { toast, show }
}

function Toast({ toast }) {
  if (!toast) return null
  const colors = { info: G.blue, success: G.green, error: G.red, warn: G.yellow }
  const c = colors[toast.kind] || G.blue
  return (
    <div style={{
      position:'fixed', bottom:24, right:24, padding:'12px 18px',
      background:G.card, border:`1px solid ${c}`, borderRadius:10,
      color:G.text, fontSize:13, fontWeight:500, zIndex:9999,
      boxShadow:`0 8px 24px ${c}33`, maxWidth: 420,
    }}>
      {toast.msg}
    </div>
  )
}

// ===========================================================================
// MAIN COMPONENT
// ===========================================================================

export default function IzometriePage({ initialProiectId } = {}) {
  // initialProiectId: când e furnizat din Executie.jsx → lock la acel proiect, ascunde dropdown
  const lockedMode = Boolean(initialProiectId)

  const [searchParams, setSearchParams] = useSearchParams()
  const pachetIdFromUrl = searchParams.get('pachet')
  const pachetEditorId = pachetIdFromUrl ? Number(pachetIdFromUrl) : null

  const [proiecte, setProiecte] = useState([])
  const [proiectId, setProiectId] = useState(lockedMode ? initialProiectId : null)
  const [tronsoane, setTronsoane] = useState([])
  const [tronsonId, setTronsonId] = useState(null)
  const [pachete, setPachete] = useState([])
  const [loading, setLoading] = useState(true)
  const [showNoPachet, setShowNoPachet] = useState(false)
  const [showSubcontractor, setShowSubcontractor] = useState(false)
  const [marcajeSubcontractor, setMarcajeSubcontractor] = useState({})
  const [eroarePachete, setEroarePachete] = useState('')
  const genPachete = useRef(0)
  const tintaPachete = useRef(null)
  tintaPachete.current = `${proiectId}:${tronsonId}`
  useEffect(() => () => { genPachete.current++ }, [])
  // E2b: vederea „Stoc țeavă (registru)” — doar citire, aceeași sursă ca Magazie → Țeavă proiecte
  const [vedere, setVedere] = useState('pachete')
  const gardaNdt = useRef(null)   // ecranul NDT înregistrează aici „poate pleca?” (citire nesalvată → confirmare la schimbarea vederii)
  const gardaDosar = useRef(null) // importul din dosar: aplicare în curs / cu rezultat necunoscut → confirmare (cererea rămâne salvată și reluată)
  const gardaCoord = useRef(null) // coordonate & clase: panou deschis (încărcare / clase nesalvate) → confirmare
  const schimbaVedere = k => {
    if (k === vedere) return
    if (vedere === 'ndt' && gardaNdt.current && !gardaNdt.current()) return
    if (vedere === 'dosar' && gardaDosar.current && !gardaDosar.current()) return
    if (vedere === 'coord' && gardaCoord.current && !gardaCoord.current()) return
    setVedere(k)
  }
  const { toast, show } = useToast()

  // Stats per tronson
  const [statsTronsoane, setStatsTronsoane] = useState({})

  useEffect(() => { loadProiecte() }, [])
  useEffect(() => { if (proiectId) loadTronsoane() }, [proiectId])
  useEffect(() => {
    setShowSubcontractor(false); setPachete([]); setMarcajeSubcontractor({})
    if (tronsonId) loadPachete()
    return () => { genPachete.current++ }
  }, [proiectId, tronsonId])
  useEffect(() => { if (proiectId) loadStatsTronsoane() }, [proiectId, pachete.length])

  async function loadProiecte() {
    setLoading(true)
    const { data, error } = await supabase
      .from('executie_proiecte').select('*')
      .eq('activ', true).order('created_at')
    if (error) { show('Eroare load proiecte: ' + error.message, 'error'); setLoading(false); return }
    setProiecte(data || [])
    // În mod lock (din Executie.jsx): rămânem pe proiectul primit
    // În mod standalone (/izometrie): selectăm primul proiect
    if (!lockedMode && data?.length && !proiectId) setProiectId(data[0].id)
    setLoading(false)
  }

  async function loadTronsoane() {
    const { data, error } = await supabase
      .from('executie_tronsoane').select('*')
      .eq('proiect_id', proiectId).order('cod')
    if (error) { show('Eroare load tronsoane: ' + error.message, 'error'); return }
    setTronsoane(data || [])
    if (data?.length && !tronsonId) setTronsonId(data[0].id)
  }

  async function loadPachete() {
    const token = ++genPachete.current, tinta = `${proiectId}:${tronsonId}`
    setEroarePachete('')
    try {
      // L23: keyset până la pagina goală, inclusiv când serverul plafonează sub limita cerută.
      const lista = async () => {
        const rows = []; let dupa = 0
        for (;;) {
          if (token !== genPachete.current || tinta !== tintaPachete.current) return []
          const { data, error } = await supabase.from('executie_pachete_lansare').select('*')
            .eq('proiect_id', proiectId).eq('tronson_id', tronsonId).gt('id', dupa).order('id').limit(500)
          if (error) throw new Error(error.message)
          if (!Array.isArray(data)) throw new Error('Răspuns invalid la citirea pachetelor')
          if (!data.length) return rows.sort((a,b) => b.numar_document - a.numar_document || b.id - a.id)
          if (data.some(r => r.id <= dupa)) throw new Error('Paginare inconsistentă')
          rows.push(...data); dupa = data.at(-1).id
        }
      }
      const [data, marcaje] = await Promise.all([lista(), citesteMarcaje(supabase, proiectId, tronsonId,
        () => token === genPachete.current && tinta === tintaPachete.current)])
      if (token !== genPachete.current || tinta !== tintaPachete.current) return
      setPachete(data); setMarcajeSubcontractor(Object.fromEntries(marcaje.map(m => [m.pachet_id, m])))
    } catch (e) {
      if (token !== genPachete.current || tinta !== tintaPachete.current) return
      setEroarePachete('Lista pachetelor / marcajelor nu poate fi verificată: ' + e.message)
    }
  }

  async function loadStatsTronsoane() {
    if (!proiectId) return
    const { data, error } = await supabase
      .from('executie_pachete_lansare')
      .select('tronson_id, total_lungime_m')
      .eq('proiect_id', proiectId)
    if (error) return
    const stats = {}
    for (const p of (data || [])) {
      if (!stats[p.tronson_id]) stats[p.tronson_id] = { nr_pachete: 0, total_m: 0 }
      stats[p.tronson_id].nr_pachete += 1
      stats[p.tronson_id].total_m += Number(p.total_lungime_m || 0)
    }
    setStatsTronsoane(stats)
  }

  // Deschide editor pachet via URL
  const openPachet = useCallback((pachetId) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.set('pachet', String(pachetId))
      return next
    }, { replace: false })
  }, [setSearchParams])

  const closePachet = useCallback(() => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.delete('pachet')
      return next
    }, { replace: false })
  }, [setSearchParams])

  const proiectSelectat = useMemo(() => proiecte.find(p => p.id === proiectId), [proiecte, proiectId])
  const tronsonSelectat = useMemo(() => tronsoane.find(t => t.id === tronsonId), [tronsoane, tronsonId])

  if (loading) {
    return (
      <div style={S.page}>
        <div style={{ color: G.muted, fontSize: 14 }}>Se încarcă...</div>
      </div>
    )
  }

  if (!proiecte.length) {
    return (
      <div style={S.page}>
        <div style={{...S.card, padding:'40px', textAlign:'center'}}>
          <div style={{ fontSize: 48, marginBottom: 12 }}>📐</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>Niciun proiect de execuție</div>
          <div style={{ color: G.muted, fontSize: 14 }}>
            Creează primul proiect din BD (Supabase Dashboard) și revino aici.
          </div>
        </div>
      </div>
    )
  }

  // === VIEW: Editor pachet (URL ?pachet=ID) ===
  if (pachetEditorId) {
    return (
      <div style={S.page}>
        <Toast toast={toast} />
        <PachetEditor
          pachetId={pachetEditorId}
          tronsoane={tronsoane}
          proiectId={proiectId}
          onClose={closePachet}
          onError={(msg) => show(msg, 'error')}
          onSuccess={(msg) => show(msg, 'success')}
          onWarn={(msg) => show(msg, 'warn')}
          onPachetChanged={() => loadPachete()}
          onDeschideBuletine={() => { closePachet(); setVedere('ndt') }}
        />
      </div>
    )
  }

  // comutatorul Pachete ↔ Stoc țeavă (registrul izometrie, doar citire)
  const comutator = (
    <div style={{ display:'flex', flexWrap:'wrap', gap:8, marginBottom:16 }}>
      {[['pachete', '📐 Pachete lansare'], ['stoc', '🧱 Stoc țeavă (registru)'], ['teren', '👷 Teren (tabletă)'], ['aprobare', '✅ Aprobare teren (MP)'], ['depozit', '📦 Gestionar (depozit)'], ['banda', '📏 Bandă tronson (citire)'], ['ndt', '🧪 Buletine NDT'], ['dosar', '📥 Import suduri (dosar)'], ['coord', '📍 Coordonate & clase']].map(([k, l]) => (
        <button key={k} onClick={() => schimbaVedere(k)} style={{
          padding:'8px 16px', fontSize:13, fontWeight:700, cursor:'pointer', borderRadius:8, fontFamily:'inherit',
          background: vedere === k ? '#58A6FF22' : 'transparent', color: vedere === k ? '#58A6FF' : G.muted,
          border: `1px solid ${vedere === k ? '#58A6FF66' : '#30363D'}`,
        }}>{l}</button>
      ))}
    </div>
  )

  if (vedere === 'teren') return <div style={S.page}>{comutator}<Suspense fallback={<p>Se încarcă ecranul de teren…</p>}><IzometrieTeren proiectId={proiectId} proiecte={proiecte} onProiect={setProiectId} tronsoane={tronsoane} initialTronsonId={tronsonId} lockedMode={lockedMode} /></Suspense></div>

  if (vedere === 'banda') return <div style={S.page}>{comutator}<Suspense fallback={<p>Se încarcă banda…</p>}><IzoBandaTronson key={proiectId} proiectId={proiectId} tronsoane={tronsoane} initialTronsonId={tronsonId} /></Suspense></div>

  if (vedere === 'ndt') return <div style={S.page}>{comutator}<Suspense fallback={<p>Se încarcă buletinele…</p>}><IzoBuletineNdt key={proiectId} proiectId={proiectId} tronsoane={tronsoane} initialTronsonId={tronsonId} onGarda={f => { gardaNdt.current = f }} /></Suspense></div>

  if (vedere === 'dosar') return <div style={S.page}>{comutator}<Suspense fallback={<p>Se încarcă importul…</p>}><IzoImportSuduriDosar key={proiectId} proiectId={proiectId} tronsoane={tronsoane} initialTronsonId={tronsonId} onGarda={f => { gardaDosar.current = f }} /></Suspense></div>

  if (vedere === 'coord') return <div style={S.page}>{comutator}<Suspense fallback={<p>Se încarcă coordonatele…</p>}><IzoCoordonateClase key={proiectId} proiectId={proiectId} tronsoane={tronsoane} initialTronsonId={tronsonId} onGarda={f => { gardaCoord.current = f }} /></Suspense></div>

  if (vedere === 'aprobare' || vedere === 'depozit') {
    const Birou = vedere === 'aprobare' ? IzometrieAprobare : IzometrieGestionar
    return <div style={S.page}>{comutator}<Suspense fallback={<p>Se încarcă ecranul de birou…</p>}><Birou key={`${vedere}-${proiectId}`} proiectId={proiectId} proiecte={proiecte} onProiect={setProiectId} tronsoane={tronsoane} lockedMode={lockedMode} /></Suspense></div>
  }

  if (vedere === 'stoc') {
    return (
      <div style={S.page}>
        <div style={{ fontSize: 22, fontWeight: 700, letterSpacing:'-.3px', marginBottom: 4 }}>🧱 Stoc țeavă Transgaz</div>
        <div style={{ color: G.muted, fontSize: 13, marginBottom: 14 }}>{proiectSelectat?.nume || ''}</div>
        {comutator}
        <IzoStocTeava proiectId={proiectId} citire />
      </div>
    )
  }

  // === VIEW: Listare pachete (default) ===
  return (
    <div style={S.page}>
      <Toast toast={toast} />

      {/* ─────────── HEADER ─────────── */}
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom: 20, flexWrap:'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 700, letterSpacing:'-.3px', marginBottom: 4 }}>
            📐 Izometrie · Pachete Lansare Țeavă
          </div>
          <div style={{ color: G.muted, fontSize: 13 }}>
            {proiectSelectat?.nume || 'Selectează proiect'}
          </div>
        </div>

        {/* Selector proiect: dropdown în modul standalone, badge locked în contextul proiectului */}
        {lockedMode ? (
          <div style={{
            display:'flex', alignItems:'center', gap:10,
            background: '#58A6FF22', border:'1px solid #58A6FF55',
            borderRadius:10, padding:'10px 16px',
          }}>
            <span style={{fontSize:16}}>🏗️</span>
            <div>
              <div style={{fontSize:13,fontWeight:800,color:'#58A6FF'}}>{proiectSelectat?.cod_intern}</div>
              <div style={{fontSize:11,color:'#8B949E',marginTop:1}}>{proiectSelectat?.beneficiar}</div>
            </div>
          </div>
        ) : (
          <select
            value={proiectId || ''}
            onChange={e => { setProiectId(Number(e.target.value)); setTronsonId(null) }}
            style={{ ...S.input, width: 280, fontWeight: 600, cursor:'pointer' }}
          >
            {proiecte.map(p => (
              <option key={p.id} value={p.id}>{p.cod_intern} — {p.beneficiar}</option>
            ))}
          </select>
        )}
      </div>

      {comutator}

      {/* ─────────── LAYOUT 2 COLOANE ─────────── */}
      <div style={{ display:'grid', gridTemplateColumns:'280px 1fr', gap: 16, alignItems:'start' }}>
        
        {/* SIDEBAR TRONSOANE */}
        <div style={{...S.card, padding: 14}}>
          <div style={{ fontSize: 12, fontWeight: 700, color: G.muted, textTransform:'uppercase', letterSpacing:'.5px', marginBottom: 12 }}>
            Tronsoane ({tronsoane.length})
          </div>
          <div style={{ display:'flex', flexDirection:'column', gap: 6 }}>
            {tronsoane.map(t => {
              const stats = statsTronsoane[t.id] || { nr_pachete: 0, total_m: 0 }
              const isActive = tronsonId === t.id
              return (
                <button
                  key={t.id}
                  onClick={() => setTronsonId(t.id)}
                  style={{
                    background: isActive ? G.purpleDim : G.surface,
                    border: `1px solid ${isActive ? G.purple : G.border2}`,
                    borderRadius: 8, padding: '10px 12px', cursor: 'pointer',
                    textAlign:'left', color: G.text, transition:'all .15s ease',
                  }}
                  onMouseEnter={e => { if (!isActive) e.currentTarget.style.borderColor = G.border }}
                  onMouseLeave={e => { if (!isActive) e.currentTarget.style.borderColor = G.border2 }}
                >
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: isActive ? G.purple : G.text }}>
                      {t.cod}
                    </span>
                    <span style={{
                      ...S.badge,
                      background: stats.nr_pachete > 0 ? G.purple+'22' : G.border2,
                      color: stats.nr_pachete > 0 ? G.purple : G.muted,
                    }}>
                      {stats.nr_pachete} pachete
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: G.muted, marginTop: 4 }}>
                    {t.km_start_m != null && t.km_end_m != null ? (
                      <>{fmtKm(t.km_start_m)} → {fmtKm(t.km_end_m)}</>
                    ) : t.km_start_m != null ? (
                      <>de la {fmtKm(t.km_start_m)}</>
                    ) : (
                      <span style={{ fontStyle:'italic' }}>km TBD</span>
                    )}
                    {stats.total_m > 0 && <> · {stats.total_m.toFixed(0)}m lansați</>}
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* MAIN — PACHETE */}
        <div style={{ display:'flex', flexDirection:'column', gap: 12 }}>
          {tronsonSelectat && (
            <>
              {/* Header tronson + acțiuni */}
              <div style={{...S.card, padding:'16px 20px', display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap: 12}}>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>
                    Tronson <span style={{ color: G.purple }}>{tronsonSelectat.cod}</span>
                  </div>
                  <div style={{ fontSize: 12, color: G.muted }}>
                    {pachete.length} pachete lansare ·{' '}
                    {pachete.reduce((s,p) => s + Number(p.total_lungime_m || 0), 0).toFixed(2)} m total lansat ·{' '}
                    {pachete.reduce((s,p) => s + (p.nr_pending_sant || 0), 0)} suduri pending șanț
                  </div>
                  {tronsonSelectat.observatii && (
                    <div style={{ fontSize: 11, color: G.muted, marginTop: 6, fontStyle:'italic' }}>
                      ℹ {tronsonSelectat.observatii}
                    </div>
                  )}
                </div>
                <div style={{ display:'flex', gap: 8 }}>
                  <button style={S.btnP} onClick={() => setShowNoPachet(true)}>+ Pachet nou</button>
                  <button style={S.btnS} disabled={Number(tronsonSelectat.proiect_id) !== Number(proiectId)} onClick={() => setShowSubcontractor(true)}
                    title="Pachet aprobat primit de la subcontractor: PDF aprobat + centralizator Excel, creat integral într-un singur pas">📦 Pachet de la subcontractor</button>
                  <button
                    style={{ ...S.btnS, opacity: 0.5, cursor:'not-allowed' }}
                    title="Disponibil în Faza B"
                    disabled
                  >
                    📥 Import Excel
                  </button>
                </div>
              </div>

              {/* Listă pachete */}
              {eroarePachete ? <div role="alert">{eroarePachete}<button onClick={loadPachete}>Reîncarcă</button></div> : pachete.length === 0 ? (
                <div style={{...S.card, padding:'40px', textAlign:'center'}}>
                  <div style={{ fontSize: 36, marginBottom: 12 }}>📭</div>
                  <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 6 }}>
                    Niciun pachet pe tronson {tronsonSelectat.cod}
                  </div>
                  <div style={{ color: G.muted, fontSize: 13, marginBottom: 16 }}>
                    Creează primul pachet manual sau importă dintr-un Excel.
                  </div>
                  <button style={S.btnP} onClick={() => setShowNoPachet(true)}>
                    + Pachet nou pe {tronsonSelectat.cod}
                  </button>
                </div>
              ) : (
                <div style={{...S.card, overflow:'hidden'}}>
                  <table style={{ width:'100%', borderCollapse:'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ background: G.surface, borderBottom: `1px solid ${G.border}` }}>
                        <th style={thStyle}>Cod document</th>
                        <th style={thStyle}>Rev.</th>
                        <th style={thStyle}>km start</th>
                        <th style={thStyle}>Lansare</th>
                        <th style={{...thStyle, textAlign:'right'}}>Țevi</th>
                        <th style={{...thStyle, textAlign:'right'}}>Lungime</th>
                        <th style={{...thStyle, textAlign:'right'}}>Pending șanț</th>
                        <th style={thStyle}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pachete.map(p => (
                        <tr
                          key={p.id}
                          onClick={() => openPachet(p.id)}
                          style={{ borderBottom: `1px solid ${G.border2}`, cursor:'pointer', transition:'background .15s' }}
                          onMouseEnter={e => e.currentTarget.style.background = G.surface}
                          onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                        >
                          <td style={tdStyle}>
                            <span style={{ fontFamily:'monospace', fontSize: 12, color: G.purple, fontWeight: 600 }}>
                              {p.cod_document_full}
                            </span>
                            {marcajeSubcontractor[p.id] && <IzoSubcontractorMarcaj marcaj={marcajeSubcontractor[p.id]} onChanged={loadPachete} />}
                          </td>
                          <td style={tdStyle}>
                            {p.revizie > 0 ? (
                              <span style={{...S.badge, background: G.yellow+'22', color: G.yellow}}>rev.{p.revizie}</span>
                            ) : (
                              <span style={{ color: G.muted, fontSize: 11 }}>—</span>
                            )}
                          </td>
                          <td style={tdStyle}>{fmtKm(p.km_start_m)}</td>
                          <td style={tdStyle}>{fmtDate(p.data_lansare)}</td>
                          <td style={{...tdStyle, textAlign:'right', fontWeight: 600}}>{p.nr_tevi}</td>
                          <td style={{...tdStyle, textAlign:'right'}}>{fmtLungime(p.total_lungime_m)}</td>
                          <td style={{...tdStyle, textAlign:'right'}}>
                            {p.nr_pending_sant > 0 ? (
                              <span style={{...S.badge, background: G.orange+'22', color: G.orange}}>
                                {p.nr_pending_sant}
                              </span>
                            ) : (
                              <span style={{ color: G.muted, fontSize: 11 }}>0</span>
                            )}
                          </td>
                          <td style={tdStyle}>
                            {p.respins_la ? (
                              <span style={{...S.badge, background: G.red+'22', color: G.red}}>Respins</span>
                            ) : p.status === 'aprobat' ? (
                              <span
                                style={{...S.badge, background: G.green+'22', color: G.green, fontWeight: 600}}
                                title={p.aprobat_la ? `Aprobat la ${fmtDate(p.aprobat_la.slice(0,10))}` : 'Aprobat de Transgaz'}
                              >
                                ✅ Aprobat
                              </span>
                            ) : p.status === 'lansat' ? (
                              <span style={{...S.badge, background: G.purple+'22', color: G.purple, fontWeight: 600}}>
                                🚀 Lansat
                              </span>
                            ) : p.status === 'finalizat' ? (
                              <span style={{...S.badge, background: G.blue+'22', color: G.blue, fontWeight: 600}}>
                                🏁 Finalizat
                              </span>
                            ) : p.status === 'trimis_aprobare' ? (
                              <span style={{...S.badge, background: G.yellow+'22', color: G.yellow}}>
                                ⏳ La aprobare
                              </span>
                            ) : (
                              <span style={{...S.badge, background: G.muted+'22', color: G.muted}}>Draft</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {!tronsonSelectat && (
            <div style={{...S.card, padding:'40px', textAlign:'center'}}>
              <div style={{ fontSize: 36, marginBottom: 12 }}>👈</div>
              <div style={{ color: G.muted, fontSize: 14 }}>Selectează un tronson din stânga</div>
            </div>
          )}
        </div>
      </div>

      {/* MODAL: Pachet nou */}
      {showSubcontractor && tronsonSelectat && Number(tronsonSelectat.proiect_id) === Number(proiectId) && <IzoSubcontractorModal key={`${proiectId}:${tronsonSelectat.id}`}
        proiectId={Number(proiectId)} tronson={tronsonSelectat} onClose={() => setShowSubcontractor(false)}
        onSuccess={() => { loadPachete(); loadStatsTronsoane() }} />}
      {showNoPachet && tronsonSelectat && (
        <NoPachetModal
          tronson={tronsonSelectat}
          proiectId={proiectId}
          onClose={() => setShowNoPachet(false)}
          onSuccess={(pachet) => {
            setShowNoPachet(false)
            show(`Pachet ${pachet.cod_document_full} creat ✓`, 'success')
            loadPachete()
            // Deschide automat editor pe pachetul nou creat
            openPachet(pachet.id)
          }}
          onError={(msg) => show(msg, 'error')}
        />
      )}
    </div>
  )
}

// ===========================================================================
// STILURI TABEL
// ===========================================================================

const thStyle = {
  padding: '10px 14px',
  textAlign: 'left',
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '.5px',
  color: G.muted,
}

const tdStyle = {
  padding: '11px 14px',
  fontSize: 13,
  color: G.text,
}

// ===========================================================================
// PACHET EDITOR — Faza 2 NOU
// ===========================================================================
// Editor inline pentru țevi dintr-un pachet de lansare.
// - URL: /executie?tab=izometrie&pachet=ID
// - Click pe celulă → edit; Tab/Enter/Esc navigation; Ctrl+V paste din Excel
// - Validări live debounced 400ms (serie cross-proiect, sudură cross-tronson)
// - Salvare hibridă: optimistic per blur + buton manual „Salvează tot"

// Definire coloane editor — config-driven render
const COL_DEFS = [
  { key:'_select',     label:'',       width:36,  align:'center', edit:false, sticky:true },
  { key:'poz_in_pachet', label:'#',     width:42,  align:'right',  edit:false },
  { key:'tip_rand',    label:'Tip',    width:110, edit:false }, // badge readonly
  { key:'lot',         label:'Lot',    width:50,  edit:'text' },
  { key:'serie_unica', label:'Serie unică', width:110, edit:'text', validate:'serie', mono:true },
  { key:'tip',         label:'Tip mat.',  width:62,  edit:'text' },
  { key:'dimensiune',  label:'Dimensiune',width:140, edit:'text' },
  { key:'sarja',       label:'Șarja', width:90,  edit:'text', mono:true },
  { key:'lungime_m',   label:'Cant (m)', width:60,  align:'right', edit:'number' },
  { key:'_poz_km',     label:'POZ KM', width:78,  align:'right', edit:'text', mono:true },
  { key:'sudura_cod',  label:'Sudură',width:88,  edit:'text', validate:'sudura', mono:true },
  { key:'pm_cod',      label:'PM',    width:80,  edit:'text', mono:true },
  { key:'pa_ut_cod',   label:'PA-UT', width:92,  edit:'text', mono:true },
  { key:'ut_cod',      label:'UT',    width:54,  edit:'text', mono:true },
  { key:'observatii',  label:'Obs',   width:104, edit:'text' },
  { key:'_actions',    label:'',      width:170, align:'center', edit:false },
]

// Câmpurile editabile pe tip_rand (separator = nimic, legare = doar sudura+PM)
const EDITABLE_FIELDS = {
  teava:    new Set(['_poz_km','lot','serie_unica','tip','dimensiune','sarja','lungime_m','sudura_cod','pm_cod','pa_ut_cod','ut_cod','observatii']),
  curba:    new Set(['_poz_km','lot','serie_unica','tip','dimensiune','sarja','lungime_m','sudura_cod','pm_cod','pa_ut_cod','ut_cod','observatii']),
  legare:   new Set(['_poz_km','sudura_cod','pm_cod','pa_ut_cod','ut_cod','observatii']),
  separator:new Set(['observatii']),
}

// Culori badge pe tip
const TIP_RAND_COLORS = {
  teava: G.blue, curba: G.orange, legare: G.green, separator: G.muted,
}

// Câmpuri care pot avea cap-la-cap navigation (pentru Tab/Enter)
const NAV_FIELDS = ['lot','serie_unica','tip','dimensiune','sarja','lungime_m','sudura_cod','pm_cod','pa_ut_cod','ut_cod','observatii']

function PachetEditor({ pachetId, tronsoane, proiectId, onClose, onError, onSuccess, onWarn, onPachetChanged, onDeschideBuletine }) {
  const [pachet, setPachet] = useState(null)
  const [tevi, setTevi] = useState([])
  const [tronson, setTronson] = useState(null)
  const [loading, setLoading] = useState(true)
  const [editingCell, setEditingCell] = useState(null) // { rowId, field }
  const [draft, setDraft] = useState('') // value în input curent
  const [dirty, setDirty] = useState(new Set()) // ids rânduri cu modificări nesalvate (după eroare optimistic)
  const [validation, setValidation] = useState({}) // { 'rowId:field': { ok: bool, msg: str } }
  const [selected, setSelected] = useState(new Set()) // ids rânduri bifate
  const [saving, setSaving] = useState(false)
  const [bulkSaving, setBulkSaving] = useState(false)
  const [swapping, setSwapping] = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [showExport, setShowExport] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportHistory, setExportHistory] = useState([]) // documente generate anterior
  const [showInventar, setShowInventar] = useState(false) // PR5: fereastra „Export INVENTAR după lansare”
  // Sub-faza Y: Upload PDF aprobat Transgaz
  const [showAprobat, setShowAprobat] = useState(false)
  const [uploadingAprobat, setUploadingAprobat] = useState(false)
  const [aprobariHistory, setAprobariHistory] = useState([])
  // TKT-2026-0401: fereastra „km start” = id-ul pachetului pentru care s-a deschis (null = închisă); se arată doar cât e deschis
  // ACELAȘI pachet; alt pachet deschis (URL / istoric) o închide (Jakarinos #1297 r1)
  const [showKmStart, setShowKmStart] = useState(null)
  useEffect(() => { setShowKmStart(null) }, [pachetId])

  const validationAborters = useRef({})
  // Registrul de țeavă (doar citire): bucățile transportate pe tronsonul pachetului (stare pe_tronson). RLS-ul registrului
  // le arată doar owner-ului și celor atribuiți proiectului; pentru ceilalți lista e goală și seria rămâne text liber.
  const [registru, setRegistru] = useState([])
  const [bucatiLegate, setBucatiLegate] = useState({})
  const [fluxMontaj, setFluxMontaj] = useState(null) // null = config încă necitit / eroare: picker blocat
  const [motivDezlegare, setMotivDezlegare] = useState('')
  // cheie pe tip (țeavă: serie; curbă: serie + șarjă + unghi) → [{ id, cod }] rânduri de pachet din proiect;
  // null = nu s-a putut verifica (eroare, nu „nimic folosit”)
  const [folosite, setFolosite] = useState({})
  const cerereRegistru = useRef(0) // cheia cererii curente: răspunsurile întârziate (alt pachet) se ignoră
  // generația încărcării pachetului (loadAll / refetch-uri): un răspuns pentru alt pachet, sosit târziu, nu mai e aplicat
  const paznicPachet = useRef(paznicCereri()).current
  // pachetul CURENT (refetch-urile pornite din closure-ul unei operații vechi reîncarcă acest pachet, nu pe cel vechi)
  const pachetIdRef = useRef(pachetId)
  pachetIdRef.current = pachetId
  // TKT-2026-0388: e aplicată migrarea 20261215c (RPC-ul „mută la început”)? Sonda nu citește și nu scrie nimic.
  const [mutaStare, setMutaStare] = useState(null)   // 'da' | 'nu' | 'eroare' | null (se verifică)
  useEffect(() => {
    let viu = true
    supabase.rpc('fn_executie_tevi_muta_pozitie', { p_id: null, p_poz_noua: null })
      .then(res => { if (viu) setMutaStare(stareMutareDinSonda(res)) }, () => { if (viu) setMutaStare('eroare') })
    return () => { viu = false }
  }, [])

  // proiectul PACHETULUI încărcat (nu prop-ul paginii, care în /izometrie?pachet=… poate fi alt proiect)
  const proiectPachet = pachet?.proiect_id ?? tronson?.proiect_id ?? null

  useEffect(() => { loadAll() }, [pachetId]) // eslint-disable-line
  useEffect(() => { loadRegistru() }, [pachet?.id, pachet?.tronson_id, proiectPachet, fluxMontaj]) // eslint-disable-line

  // ───────── PR3 „Export IZO înainte de lansare”: arhiva de buletine NDT a tronsonului ─────────
  // Pentru coloanele PM / PA-UT / UT din editor și badge-ul „export depășit” (R6). Fereastra de export își citește
  // propria fotografie la deschidere (verificarea și generarea folosesc aceeași citire).
  const [arhivaNdt, setArhivaNdt] = useState(null)   // null = se citește; { ok:false, eroare } = eroare (nu „gol”)
  const [reloadNdt, setReloadNdt] = useState(0)
  const cerereNdt = useRef(0)
  const [evidentiat, setEvidentiat] = useState(null)  // rândul la care s-a sărit din lista lipsurilor
  const [arataDepasit, setArataDepasit] = useState(false)
  useEffect(() => {
    const cheie = ++cerereNdt.current
    setArhivaNdt(null)
    const id = pachet?.id
    if (!id || !pachet?.tronson_id || !proiectPachet) return
    citesteArhivaNdt(supabase, { proiectId: proiectPachet, tronsonId: pachet.tronson_id, pachetId: id, kmStart: pachet.km_start_m })
      .then(a => { if (cheie === cerereNdt.current && pachetIdRef.current === id) setArhivaNdt(a) },
        e => { if (cheie === cerereNdt.current && pachetIdRef.current === id) setArhivaNdt({ ok: false, eroare: e?.message || String(e) }) })
  }, [pachet?.id, pachet?.tronson_id, pachet?.km_start_m, proiectPachet, reloadNdt]) // eslint-disable-line

  async function loadRegistru() {
    const cheie = ++cerereRegistru.current
    setRegistru([]); setFolosite({}); setBucatiLegate({})
    if (!pachet?.tronson_id || !proiectPachet || fluxMontaj === null) return
    const { data, error } = await citesteTot(() => {
      let query = supabase
      .from('magazie_bucati')
      .select('id, serie, sarja, lungime_mm, perete_mm, diametru_mm, unghi_curba, tip_cod, tronson_id, stare, executie_teava_id', { count: 'exact' })
      .eq('tronson_id', pachet.tronson_id)
      .eq('stare', fluxMontaj ? 'montata' : 'pe_tronson')
      .in('tip_cod', ['teava', 'curba'])
      .order('serie').order('id')
      return query
    })
    if (cheie !== cerereRegistru.current) return
    if (error) { onWarn && onWarn('Registrul de țeavă nu s-a putut citi: ' + error.message); return }
    if (!data.length) return   // fără atribuire (RLS) sau fără bucăți pe tronson: seria rămâne text liber
    setBucatiLegate(Object.fromEntries(data.filter(b => b.executie_teava_id != null).map(b => [b.executie_teava_id, b.id])))
    setRegistru(fluxMontaj ? data.filter(b => b.executie_teava_id == null) : data)
    if (!fluxMontaj) await loadFolosite(cheie) // în flux identitatea e bucata, nu seria comună copiilor unei tăieri
  }

  async function loadFolosite(cheie = cerereRegistru.current) {
    const { data, error } = await citesteTot(() => supabase
      .from('executie_tevi')
      .select('id, tip_rand, serie_unica, sarja, unghi_curba, pachet:executie_pachete_lansare!inner(cod_document_full, proiect_id)', { count: 'exact' })
      .eq('pachet.proiect_id', proiectPachet)
      .not('serie_unica', 'is', null)
      .order('id'))
    if (cheie !== cerereRegistru.current) return
    setFolosite(error ? null : indexFolosite(data))
  }

  // Alegerea unei bucăți din registru: completează seria, șarja, lungimea și dimensiunea (perete; la curbe și unghiul).
  // Pe flux: legătură + identitate într-un singur RPC. În afara fluxului rămâne editorul text.
  async function alegeDinRegistru(rowId, b) {
    const row = tevi.find(r => r.id === rowId)
    if (!row) return
    if (fluxMontaj === null || !['teava', 'curba'].includes(row.tip_rand)) return
    // apărare (Copilot / Jak #824 P1): pachetul afișat e cel cerut, rândul îi aparține, iar bucata e de pe tronsonul lui,
    // de tipul rândului; altfel nu scriu nimic și reîncarc
    if (pachet?.id !== pachetId || row.pachet_id !== pachet.id) {
      onError('Pachetul s-a schimbat între timp — reîncarc')
      cancelEdit()
      loadAll()
      return
    }
    if (b.tronson_id !== pachet?.tronson_id || b.stare !== (fluxMontaj ? 'montata' : 'pe_tronson') || b.tip_cod !== row.tip_rand) {
      onError('Bucata aleasă nu e pe tronsonul acestui pachet — lista se reîncarcă')
      cancelEdit()
      loadRegistru()
      return
    }
    if (fluxMontaj) {
      const gen = paznicPachet.actuala()
      cancelEdit(); setSaving(true)
      try {
        const { error } = await salveazaAlegereRegistru(supabase, row, pachet.id, b, true)
        if (!paznicPachet.curenta(gen)) return
        if (error) onError('Legare refuzată: ' + error.message)
        else onSuccess(`Bucată legată: ${b.serie}`)
        await Promise.all([refetchPachet(), refetchTevi(), loadRegistru()])
      } finally { if (paznicPachet.curenta(gen)) setSaving(false) }
      return
    }
    const patch = patchDinRegistru(b)   // la curbe, unghi_curba vine direct din registru (22.5° rămâne 22.5°)
    const original = { ...row }
    const gen = paznicPachet.actuala(), cheieReg = cerereRegistru.current
    setTevi(prev => prev.map(r => r.id === rowId ? { ...r, ...patch } : r))
    cancelEdit()
    setSaving(true)
    // CAS pe pachet: scrie doar dacă rândul e încă în pachetul afișat (alt utilizator l-ar fi putut muta)
    const rez = await salveazaAlegereRegistru(supabase, row, pachet.id, b, false)
    setSaving(false)
    if (!rez.ok) {
      if (paznicPachet.curenta(gen)) setTevi(prev => prev.map(r => r.id === rowId ? original : r))
      onError(rez.mutat ? 'Rândul a fost mutat în alt pachet între timp — nu am scris nimic; reîncarc' : `Eroare salvare: ${rez.error.message}`)
      if (rez.mutat && paznicPachet.curenta(gen)) loadAll()
      return
    }
    if (!paznicPachet.curenta(gen)) return   // între timp s-a deschis alt pachet: nu reîmprospătez nimic pe vechiul
    await Promise.all([refetchPachet(), refetchTevi(), loadFolosite(cheieReg)])
    debouncedValidate(rowId, 'serie_unica', b.serie)
    onSuccess(`Din registru: ${b.serie}`)
  }

  async function loadAll() {
    const gen = paznicPachet.porneste()
    setLoading(true)
    setFluxMontaj(null); setBucatiLegate({}); setMotivDezlegare(''); setSelected(new Set()); cancelEdit()
    setSaving(false)
    cerereRegistru.current++; setRegistru([]); setFolosite({})   // alt pachet: lista veche dispare imediat, răspunsurile ei se ignoră
    // Pachet + țevi în paralel
    const [pRes, tRes] = await Promise.all([
      supabase.from('executie_pachete_lansare').select('*').eq('id', pachetId).single(),
      supabase.from('executie_tevi').select('*').eq('pachet_id', pachetId).order('poz_in_pachet'),
    ])
    if (!paznicPachet.curenta(gen)) return   // între timp s-a deschis alt pachet: răspunsul ăsta nu se mai aplică
    if (pRes.error) { onError('Eroare load pachet: ' + pRes.error.message); setLoading(false); return }
    if (tRes.error) { onError('Eroare load țevi: ' + tRes.error.message); setLoading(false); return }
    setPachet(pRes.data)
    setTevi(tRes.data || [])
    const tron = tronsoane.find(t => t.id === pRes.data.tronson_id)
    setTronson(tron)
    const config = await supabase.from('izo_tronson_config').select('flux_montaj').eq('tronson_id', pRes.data.tronson_id).maybeSingle()
    if (!paznicPachet.curenta(gen)) return
    if (config.error) onError('Configurația fluxului nu s-a putut citi: ' + config.error.message)
    else setFluxMontaj(config.data?.flux_montaj === true)
    setLoading(false)
    setDirty(new Set())
  }

  async function modificaMontaj(op) {
    if (op !== 'dezleaga' || !fluxMontaj || saving || pachet?.id !== pachetId) return
    const gen = paznicPachet.actuala()
    const rowId = selected.size === 1 ? [...selected][0] : null
    if (op === 'dezleaga' && (!rowId || motivDezlegare.trim().length < 3)) return
    if (op === 'dezleaga' && !tevi.some(r => r.id === rowId && r.pachet_id === pachet.id)) return
    setSaving(true)
    try {
      const row = tevi.find(r => r.id === rowId && r.pachet_id === pachet.id)
      const { error } = await dezleagaDinRegistru(supabase, row, pachet.id, bucatiLegate[rowId], motivDezlegare)
      if (!paznicPachet.curenta(gen)) return
      if (error) onError(error.message === 'completare_necesita_E4b_suduri_capete_jurnal'
        ? 'Completarea necesită registrul de suduri și capete E4b.' : 'Operație refuzată: ' + error.message)
      else onSuccess(op === 'dezleaga' ? 'Bucată dezlegată' : 'Pachet completat')
      await Promise.all([refetchPachet(), refetchTevi(), loadRegistru()])
    } finally { if (paznicPachet.curenta(gen)) setSaving(false) }
  }

  // ───────── POZ KM cascade preview (client-side) ─────────
  // BD trigger recalculează exact la INSERT/UPDATE (TODO trigger fn_executie_tevi_calc_poz_km).
  // FORMULA: pachet.km_start_m = POZ KM al rândului 1 (= prima sudură pe pachet).
  // POZ KM al elementului i:
  //   - i=0 (primul): km_start (= prima sudură, fie legare fie capăt prima țeavă)
  //   - i>0 + teava/curba cu lungime: cumulat += lungime ÎNAINTE de atribuire (= poziția sudurii la capătul țevii)
  //   - legare: nu adaugă lungime, dar are POZ KM = poziția sudurii (= cumulat curent)
  //   - separator: POZ KM = NULL (fără semnificație fizică)
  const teviWithPozKm = useMemo(() => pachet ? calculeazaPozKm(tevi, pachet.km_start_m || 0) : tevi, [tevi, pachet])

  // ───────── Arhiva NDT → evaluarea curentă, coloanele pe rând, „export depășit” ─────────
  const evaluareNdt = useMemo(() => (arhivaNdt && pachet ? evalueazaExportIzo({ pachet, tronson, tevi, arhiva: arhivaNdt }) : null),
    [arhivaNdt, pachet, tronson, tevi])
  // pe rând: valorile PM / PA-UT / UT (din arhivă sau textul vechi) + starea fiecărei metode, pentru culoare și link la PDF
  const ndtPeRand = useMemo(() => {
    const stare = evaluareNdt?.stare
    if (!stare) return {}
    const oblig = Array.isArray(arhivaNdt?.metode) ? new Set(arhivaNdt.metode) : null
    const elim = new Set((arhivaNdt?.eliminate || []).map(e => normalizeazaRandBuletin(e.cheie, tronson?.cod)).filter(n => n.stare === 'ok').map(n => n.cheie))
    const out = {}
    for (const r of tevi) {
      if (r.tip_rand === 'separator') continue
      const n = r.sudura_cod ? normalizeazaRandBuletin(r.sudura_cod, tronson?.cod) : null
      const stari = {}
      for (const [camp, metoda] of Object.entries(METODA_CAMP)) {
        const s = n?.stare === 'ok' ? stareMetoda(stare, n.cheie, metoda) : null
        stari[camp] = s ? { stare: s.stare, pdf: s.valabil?.cale_pdf || null } : null
      }
      out[r.id] = { val: coloaneAfisate(r, stare, tronson?.cod), stari, oblig, eliminata: !!(n?.stare === 'ok' && elim.has(n.cheie)) }
    }
    return out
  }, [evaluareNdt, arhivaNdt, tevi, tronson])
  const depasit = useMemo(() => {
    if (!arhivaNdt?.ok) return null
    if (arhivaNdt.eroareUltimExport) return { la: null, dif: ['Ultimul export nu s-a putut citi: nu se poate spune dacă e la zi.'] }
    if (!arhivaNdt.ultimExport) return null
    return { la: arhivaNdt.ultimExport.creat_la, dif: diferenteFotografie(arhivaNdt.ultimExport.fotografie, evaluareNdt?.fotografie) }
  }, [arhivaNdt, evaluareNdt])

  async function deschidePdfBuletin(cale) {
    const { data, error } = await supabase.storage.from('izo-ndt').createSignedUrl(cale, 60)
    if (error || !data?.signedUrl) { onError('PDF-ul buletinului nu s-a putut deschide: ' + (error?.message || 'fără link')); return }
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  // salt la rândul unei lipse (rand = poz_in_pachet)
  function saltLaRand(poz) {
    const r = tevi.find(t => t.poz_in_pachet === poz)
    if (!r) return
    setShowExport(false)
    setEvidentiat(r.id)
    setTimeout(() => document.querySelector(`[data-izo-rand="${r.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60)
    setTimeout(() => setEvidentiat(x => (x === r.id ? null : x)), 8000)
  }

  // ───────── Refetch pachet (după save țeavă, trigger recalculează totaluri) ─────────
  async function refetchPachet() {
    await reimprospateaza(pachetIdRef, paznicPachet,
      async id => (await supabase.from('executie_pachete_lansare').select('*').eq('id', id).single()).data,
      data => { if (data) { setPachet(data); onPachetChanged && onPachetChanged() } })
  }

  // ───────── Refetch toate țevile (după save, pentru poz_km_m corect din BD) ─────────
  async function refetchTevi() {
    await reimprospateaza(pachetIdRef, paznicPachet,
      async id => (await supabase.from('executie_tevi').select('*').eq('pachet_id', id).order('poz_in_pachet')).data,
      data => { if (data) setTevi(data) })
  }

  // ───────── Validare debounced ─────────
  const debouncedValidate = useCallback((rowId, field, value) => {
    const key = `${rowId}:${field}`
    // Cancel previous
    if (validationAborters.current[key]) validationAborters.current[key].abort()
    if (!value || !String(value).trim()) {
      setValidation(v => { const n = {...v}; delete n[key]; return n })
      return
    }
    const ctrl = new AbortController()
    validationAborters.current[key] = ctrl

    const timeoutId = setTimeout(async () => {
      if (ctrl.signal.aborted) return
      try {
        if (field === 'serie_unica') {
          // serie unică cross-PROIECT: JOIN tevi → pachet → tronson → proiect
          const { data, error } = await supabase
            .from('executie_tevi')
            .select('id, pachet_id, pachet:executie_pachete_lansare!inner(cod_document_full, proiect_id)')
            .eq('serie_unica', String(value).trim())
            .eq('pachet.proiect_id', proiectId)
            .neq('id', rowId)
            .limit(1)
          if (ctrl.signal.aborted) return
          if (error) return
          if (data && data.length) {
            const dup = data[0]
            setValidation(v => ({ ...v, [key]: { ok:false, msg:`Serie duplicată în ${dup.pachet.cod_document_full}` } }))
          } else {
            setValidation(v => ({ ...v, [key]: { ok:true, msg:null } }))
          }
        } else if (field === 'sudura_cod') {
          // sudură unică cross-TRONSON: JOIN tevi → pachet → tronson
          const { cod } = parseSudura(value)
          if (!cod) {
            setValidation(v => { const n = {...v}; delete n[key]; return n })
            return
          }
          const { data, error } = await supabase
            .from('executie_tevi')
            .select('id, pachet:executie_pachete_lansare!inner(cod_document_full, tronson_id)')
            .eq('sudura_cod', cod)
            .eq('pachet.tronson_id', pachet.tronson_id)
            .neq('id', rowId)
            .limit(1)
          if (ctrl.signal.aborted) return
          if (error) return
          if (data && data.length) {
            const dup = data[0]
            setValidation(v => ({ ...v, [key]: { ok:false, msg:`Sudură duplicată în ${dup.pachet.cod_document_full}` } }))
          } else {
            setValidation(v => ({ ...v, [key]: { ok:true, msg:null } }))
          }
        }
      } catch (e) {
        // silent
      }
    }, 400)
    // Atașăm cleanup
    ctrl.signal.addEventListener('abort', () => clearTimeout(timeoutId))
  }, [proiectId, pachet?.tronson_id])

  // ───────── Add row ─────────
  // TKT-2026-0402: rândul nou la final = max(poziție) + 1, nu nr. rânduri + 1 (pozițiile au goluri → ajungea la mijloc).
  const adaugRand = useRef(false)   // un singur „adaugă” odată (dublu-click = aceeași poziție citită de 2 ori)
  const montat = useRef(true)       // editorul închis cât se citește poziția nu mai scrie nimic (Jak #1300 r1 P2)
  useEffect(() => { montat.current = true; return () => { montat.current = false } }, [])
  async function addRow(tip_rand) {
    if (fluxMontaj !== false || adaugRand.current) return
    adaugRand.current = true
    try {
      const gen = paznicPachet.actuala(), pachetCerut = pachetId
      const eValid = () => montat.current && paznicPachet.curenta(gen) && pachetIdRef.current === pachetCerut
      const r = await adaugaRandLaFinal(supabase, {
        pachetId: pachetCerut, randuriLocale: tevi, eValid,
        payload: { tip_rand, tip: tip_rand === 'curba' ? 'CIC' : tip_rand === 'teava' ? 'L360' : null },
      })
      // ecranul închis / alt pachet: niciun mesaj și nicio aplicare pe ecranul altui pachet (Jak #1300 r3)
      if (r.stare === 'abandonat' || !eValid()) return
      if (r.stare === 'eroare') { onError('Eroare adăugare rând: ' + r.eroare); return }
      // ordinea reală din BD (nu „la final” presupus); eroarea recitirii se spune, nu se ascunde (Jak #1300 r2).
      // „necunoscut” (răspuns pierdut): lista recitită arată dacă rândul s-a salvat — nu se adaugă din nou orbește (L05)
      const [lista] = await Promise.all([citesteRandurilePachetului(supabase, pachetCerut), refetchPachet()])
      if (!eValid()) return
      if (lista.ok) setTevi(lista.data)
      const m = mesajAdaugare({ tip_rand, poz: r.rand?.poz_in_pachet, laFinal: r.laFinal, listaOk: lista.ok, necunoscut: r.stare === 'necunoscut' })
      if (m.tip === 'succes') onSuccess(m.text)
      else (onWarn || onError)(m.text)
    } finally { adaugRand.current = false }
  }

  // ───────── Delete row(s) ─────────
  async function deleteRow(rowId) {
    if (!window.confirm('Ștergi acest rând? Acțiunea NU poate fi anulată.')) return
    const { error } = await supabase.from('executie_tevi').delete().eq('id', rowId)
    if (error) { onError('Eroare ștergere: ' + error.message); return }
    setTevi(prev => prev.filter(r => r.id !== rowId))
    setSelected(prev => { const n = new Set(prev); n.delete(rowId); return n })
    await refetchPachet()
    // Renumerotare automată via trigger BD — refetch pentru poz_in_pachet corect
    await refetchTevi()
    onSuccess('Rând șters')
  }

  async function deleteBulk() {
    if (!selected.size) return
    if (!window.confirm(`Ștergi ${selected.size} rânduri? Acțiunea NU poate fi anulată.`)) return
    const { error } = await supabase.from('executie_tevi').delete().in('id', Array.from(selected))
    if (error) { onError('Eroare ștergere bulk: ' + error.message); return }
    setSelected(new Set())
    await refetchPachet()
    await refetchTevi()
    onSuccess(`${selected.size} rânduri șterse`)
  }

  // ───────── Cell editing helpers ─────────
  function startEdit(rowId, field) {
    const row = tevi.find(r => r.id === rowId)
    if (!row) return
    if (fluxMontaj === null) return
    if (fluxMontaj && (field !== 'serie_unica' || !['teava', 'curba'].includes(row.tip_rand))) return
    if (!EDITABLE_FIELDS[row.tip_rand]?.has(field)) return
    // PM / PA-UT / UT luate din arhiva de buletine nu se editează aici (corectura = anularea buletinului, R5)
    if (METODA_CAMP[field] && ndtPeRand[rowId]?.val?.sursa?.[field] === 'arhiva') return
    setEditingCell({ rowId, field })
    const valoare = field === '_poz_km' ? row.poz_km_manual_m : row[field]
    setDraft(valoare != null ? String(valoare) : '')
  }

  function cancelEdit() {
    setEditingCell(null)
    setDraft('')
  }

  // commitEdit: saveBD + clear editing
  async function commitEdit(opts = {}) {
    if (!editingCell) return
    if (fluxMontaj !== false) { cancelEdit(); return } // pe flux alegerea din picker este singura scriere
    const { rowId, field } = editingCell
    const row = tevi.find(r => r.id === rowId)
    if (!row) { cancelEdit(); return }

    const original = field === '_poz_km' ? row.poz_km_manual_m : row[field]
    let newValue = draft
    if (field === '_poz_km') {
      const rezultat = parseazaKmManual(draft)
      if (rezultat.eroare) { onError(rezultat.eroare); cancelEdit(); return }
      newValue = rezultat.valoare
    }

    // Parse numeric
    if (field === 'lungime_m') {
      newValue = newValue.trim() === '' ? null : Number(newValue.replace(',', '.'))
      if (newValue != null && (isNaN(newValue) || newValue < 0)) {
        onError(`Valoare invalidă pentru ${field}: "${draft}"`)
        cancelEdit()
        return
      }
    } else if (field !== '_poz_km' && typeof newValue === 'string') {
      newValue = newValue.trim()
      if (newValue === '') newValue = null
    }

    // Dacă nu s-a schimbat nimic, doar închidem
    if (newValue === original || (newValue == null && original == null)) {
      cancelEdit()
      return
    }

    // Construim patch
    const patch = { [field === '_poz_km' ? 'poz_km_manual_m' : field]: newValue }

    // Special: sudura_cod cu sufix R → toggle sudura_refacuta
    if (field === 'sudura_cod' && typeof newValue === 'string') {
      const parsed = parseSudura(newValue)
      patch.sudura_cod = parsed.cod
      patch.sudura_refacuta = parsed.refacuta
    }
    // Special: serie_unica gol pe teava → flag sudura_sant_pending ștearsă auto?
    // NU automat — user e responsabil. Doar logăm o avertizare la export.

    // Special: dimensiune pe curba → re-extract unghi
    if (field === 'dimensiune' && row.tip_rand === 'curba') {
      patch.unghi_curba = extractUnghi(newValue)
    }

    if (field === '_poz_km') {
      const gen = paznicPachet.actuala()
      setTevi(prev => prev.map(r => r.id === rowId ? { ...r, ...patch } : r))
      cancelEdit()
      setSaving(true)
      try {
        let query = supabase.from('executie_tevi').update(patch).eq('id', rowId).eq('pachet_id', pachetId).eq('tip_rand', row.tip_rand)
        query = original == null ? query.is('poz_km_manual_m', null) : query.eq('poz_km_manual_m', original)
        const { data, error } = await query.select('id')
        if (!paznicPachet.curenta(gen)) return
        if (error) onError('Rezultatul salvării km poate fi necunoscut. Se reîncarcă datele: ' + error.message)
        else if (!data?.length) onError('Rândul a fost modificat între timp. Se reîncarcă datele.')
      } catch {
        if (!paznicPachet.curenta(gen)) return
        onError('Rezultatul salvării km este necunoscut. Se reîncarcă datele.')
      } finally {
        if (paznicPachet.curenta(gen)) {
          try {
            const rezultat = await citesteRandurilePachetului(supabase, pachetId)
            if (paznicPachet.curenta(gen)) {
              if (!rezultat.ok) {
                setTevi(prev => prev.map(r => r.id === rowId ? { ...r, poz_km_manual_m: original } : r))
                onError('Reîncărcarea a eșuat. Rezultatul salvării km rămâne necunoscut; reîncărcați pachetul.')
              } else setTevi(rezultat.data)
            }
            await refetchPachet()
          } catch {
            if (paznicPachet.curenta(gen)) {
              setTevi(prev => prev.map(r => r.id === rowId ? { ...r, poz_km_manual_m: original } : r))
              onError('Reîncărcarea a eșuat. Rezultatul salvării km rămâne necunoscut; reîncărcați pachetul.')
            }
          } finally { if (paznicPachet.curenta(gen)) setSaving(false) }
        }
      }
      return
    }
    // Optimistic update local
    setTevi(prev => prev.map(r => r.id === rowId ? { ...r, ...patch } : r))
    cancelEdit()

    // Salvare BD
    setSaving(true)
    const { error } = await supabase.from('executie_tevi').update(patch).eq('id', rowId)
    setSaving(false)

    if (error) {
      // Revert local
      setTevi(prev => prev.map(r => r.id === rowId ? { ...r, [field]: original } : r))
      setDirty(prev => new Set(prev).add(rowId))
      onError(`Eroare salvare: ${error.message}`)
      return
    }

    // Refetch pachet (totaluri actualizate de trigger) + tevi (poz_km_m din BD)
    if (field === 'lungime_m' || field === 'sudura_cod' || field === 'pm_cod' || field === 'pa_ut_cod') {
      await Promise.all([refetchPachet(), refetchTevi()])
    } else {
      // doar text update — refresh local pentru a vedea sudura_refacuta + unghi
      const { data } = await supabase.from('executie_tevi').select('*').eq('id', rowId).single()
      if (data) setTevi(prev => prev.map(r => r.id === rowId ? data : r))
    }

    // Validare pentru câmpul nou
    if (field === 'serie_unica' || field === 'sudura_cod') {
      debouncedValidate(rowId, field, newValue)
    }
    if (field === 'serie_unica' && registru.length) loadFolosite()

    // Nav la următoarea celulă dacă cerut
    if (opts.nav === 'tab' || opts.nav === 'enter') {
      const navTo = nextEditableCell(rowId, field, opts.nav)
      if (navTo) {
        setTimeout(() => startEdit(navTo.rowId, navTo.field), 30)
      }
    }
  }

  // ───────── Navigation: Tab → next field, Enter → next row ─────────
  function nextEditableCell(rowId, field, dir) {
    const rowIdx = tevi.findIndex(r => r.id === rowId)
    if (rowIdx === -1) return null
    const row = tevi[rowIdx]
    const allowed = EDITABLE_FIELDS[row.tip_rand]
    if (!allowed) return null

    if (dir === 'tab') {
      // next field în NAV_FIELDS care e editabil pentru row.tip_rand
      const idxField = NAV_FIELDS.indexOf(field)
      for (let i = idxField + 1; i < NAV_FIELDS.length; i++) {
        if (allowed.has(NAV_FIELDS[i])) return { rowId, field: NAV_FIELDS[i] }
      }
      // wrap la primul field din rândul următor
      if (rowIdx + 1 < tevi.length) {
        const nextRow = tevi[rowIdx + 1]
        const nextAllowed = EDITABLE_FIELDS[nextRow.tip_rand]
        for (const f of NAV_FIELDS) {
          if (nextAllowed.has(f)) return { rowId: nextRow.id, field: f }
        }
      }
      return null
    } else if (dir === 'enter') {
      // același field în rândul următor (dacă editabil acolo, altfel primul editabil)
      if (rowIdx + 1 < tevi.length) {
        const nextRow = tevi[rowIdx + 1]
        const nextAllowed = EDITABLE_FIELDS[nextRow.tip_rand]
        if (nextAllowed.has(field)) return { rowId: nextRow.id, field }
        for (const f of NAV_FIELDS) {
          if (nextAllowed.has(f)) return { rowId: nextRow.id, field: f }
        }
      }
      return null
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Escape') { e.preventDefault(); cancelEdit() }
    else if (e.key === 'Tab') { e.preventDefault(); commitEdit({ nav: 'tab' }) }
    else if (e.key === 'Enter') { e.preventDefault(); commitEdit({ nav: 'enter' }) }
  }

  // ───────── Paste handling — Ctrl+V din Excel ─────────
  async function handlePaste(e) {
    if (!editingCell) return
    const text = e.clipboardData.getData('text/plain')
    if (!text) return
    // Detect multi-cell paste (tab/newline)
    const rows = text.split(/\r?\n/).filter(r => r.length > 0)
    if (rows.length === 1 && !rows[0].includes('\t')) {
      // single cell — let default behavior
      return
    }
    e.preventDefault()
    const matrix = rows.map(r => r.split('\t'))
    const { rowId, field } = editingCell
    const rowIdx = tevi.findIndex(r => r.id === rowId)
    const fieldIdx = NAV_FIELDS.indexOf(field)
    if (rowIdx === -1 || fieldIdx === -1) return

    if (!window.confirm(`Lipesc ${matrix.length} rânduri × ${matrix[0].length} celule? Suprascriu valorile existente.`)) {
      cancelEdit()
      return
    }

    setSaving(true)
    let okCount = 0, failCount = 0
    for (let i = 0; i < matrix.length; i++) {
      const targetRow = tevi[rowIdx + i]
      if (!targetRow) break
      const allowed = EDITABLE_FIELDS[targetRow.tip_rand]
      const patch = {}
      for (let j = 0; j < matrix[i].length && (fieldIdx + j) < NAV_FIELDS.length; j++) {
        const targetField = NAV_FIELDS[fieldIdx + j]
        if (!allowed.has(targetField)) continue
        let val = matrix[i][j].trim()
        if (val === '') { patch[targetField] = null; continue }
        if (targetField === 'lungime_m') {
          const n = Number(val.replace(',', '.'))
          if (!isNaN(n)) patch[targetField] = n
        } else if (targetField === 'sudura_cod') {
          const p = parseSudura(val)
          patch.sudura_cod = p.cod
          patch.sudura_refacuta = p.refacuta
        } else if (targetField === 'dimensiune' && targetRow.tip_rand === 'curba') {
          patch.dimensiune = val
          patch.unghi_curba = extractUnghi(val)
        } else {
          patch[targetField] = val
        }
      }
      if (Object.keys(patch).length) {
        const { error } = await supabase.from('executie_tevi').update(patch).eq('id', targetRow.id)
        if (error) failCount++
        else okCount++
      }
    }
    setSaving(false)
    cancelEdit()
    await Promise.all([refetchPachet(), refetchTevi()])
    if (failCount) onWarn(`Paste: ${okCount} OK, ${failCount} erori`)
    else onSuccess(`Paste: ${okCount} rânduri actualizate`)
  }

  // ───────── Pending șanț toggle ─────────
  async function togglePending(rowId) {
    const row = tevi.find(r => r.id === rowId)
    if (!row) return
    const newVal = !row.sudura_sant_pending
    setTevi(prev => prev.map(r => r.id === rowId ? { ...r, sudura_sant_pending: newVal } : r))
    const { error } = await supabase.from('executie_tevi').update({ sudura_sant_pending: newVal }).eq('id', rowId)
    if (error) {
      setTevi(prev => prev.map(r => r.id === rowId ? { ...r, sudura_sant_pending: !newVal } : r))
      onError('Eroare toggle pending: ' + error.message)
      return
    }
    await refetchPachet()
  }

  // ───────── Swap pozitie randuri (butoanele ↑↓) ─────────
  // Apeleaza RPC fn_executie_swap_tevi_pozitie pentru swap atomic.
  // Triggerul BD recalculeaza automat POZ KM cascade.
  async function swapPosition(rowId, direction) {
    if (swapping) return
    const idx = tevi.findIndex(r => r.id === rowId)
    if (idx < 0) return
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1
    if (targetIdx < 0 || targetIdx >= tevi.length) return
    const otherRow = tevi[targetIdx]
    if (!otherRow) return

    setSwapping(true)
    const { error } = await supabase.rpc('fn_executie_swap_tevi_pozitie', {
      p_id_a: rowId,
      p_id_b: otherRow.id,
    })
    setSwapping(false)
    if (error) {
      onError('Eroare reordonare: ' + error.message)
      return
    }
    // Refresh pentru poz_km_m recalculat din BD
    await refetchTevi()
  }

  // ───────── TKT-2026-0388: mută o piesă la început, dintr-o dată (RPC atomic, 20261215c) ─────────
  // Serverul blochează pachetul și folosește același schimb ca ↑ / ↓ (gărzi, drept pe proiect, POZ KM), totul într-o tranzacție:
  // o întrerupere nu lasă piesa „la jumătatea drumului”. Fără migrare: butonul ⤒ e dezactivat.
  async function mutaLaInceput(rowId) {
    if (swapping || mutaStare !== 'da') return
    const plan = planMutare(ordineDinRanduri(tevi), rowId, 1)
    if (!plan.ok) { onError('Nu se poate muta: ' + plan.motiv); return }
    if (!plan.schimburi.length) return
    if (plan.schimburi.length > 1 && !window.confirm(`Muți rândul #${plan.pozVeche} la început? Celelalte ${plan.schimburi.length} rânduri de deasupra coboară cu o poziție.`)) return
    setSwapping(true)
    const pachetLaStart = pachetIdRef.current
    const { error } = await supabase.rpc('fn_executie_tevi_muta_pozitie', { p_id: rowId, p_poz_noua: 1 })
    setSwapping(false)
    if (pachetIdRef.current !== pachetLaStart) return   // L24: alt pachet deschis între timp
    if (error) {
      if (lipsaRpcMutare(error)) setMutaStare('nu')
      onError(mesajEroareMutare(error))
      await refetchTevi()
      return
    }
    await refetchTevi()
    onSuccess('Rândul a fost mutat la început')
  }

  // ───────── „Export IZO înainte de lansare” (PR3, BULETINE_NDT_SPEC §7–§8, R6) ─────────
  // Primește fotografia citită de fereastră la deschidere (aceeași citire pentru verificare și generare) + copia pachetului
  // din acel moment. ZIP (Excel + PDF-urile buletinelor) → Storage → fn_sud_export_inregistreaza → istoric → descărcare.
  // Nimic nu se descarcă local fără înregistrare (exportul incomplet consumă deblocarea MP-ului doar la înregistrare).
  async function handleExportIzo({ evaluare, arhiva, pachet: p, tronson: tr, tevi: tv, incomplet, motiv }) {
    if (exporting) return { ok: false, eroare: 'Un export e deja în curs.' }
    const idLaStart = p.id
    setExporting(true)
    try {
      const { data: proiect, error: errProiect } = await supabase
        .from('executie_proiecte').select('*').eq('id', p.proiect_id).single()
      if (errProiect) return { ok: false, eroare: 'Eroare load proiect: ' + errProiect.message }
      const rez = await executaExportIzo(supabase, { pachet: p, tronson: tr, proiect, tevi: tv, evaluare, arhiva, incomplet, motiv, genereazaXlsx: generateCentralizatorXlsx })
      if (!rez.ok) {
        // pachetul s-a schimbat în BD: editorul se reîncarcă ÎNAINTE ca „Redeschide verificarea” să-i copieze starea
        if (rez.surseSchimbate && pachetIdRef.current === idLaStart) await Promise.all([refetchPachet(), refetchTevi()])
        return rez
      }
      // descărcare locală (exportul e deja înregistrat)
      const url = URL.createObjectURL(new Blob([rez.bytes], { type: 'application/zip' }))
      const a = document.createElement('a')
      a.href = url
      a.download = rez.nume
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      if (rez.avertisment) onWarn(rez.avertisment)
      if (rez.separat) onWarn(`Arhiva are ${(rez.bytes.length / 1024 / 1024).toFixed(1)} MB, peste limita de 50 MB a serverului: pe server s-au salvat separat Excel-ul și cele ${rez.plan.length} PDF-uri; arhiva completă s-a descărcat pe calculator.`)
      onSuccess(`✓ ${rez.nume} (${(rez.bytes.length / 1024).toFixed(1)} KB · ${rez.plan.length} buletine)`)
      if (pachetIdRef.current === idLaStart) {   // L24: alt pachet deschis între timp → nu-i ating starea
        setShowExport(false)
        setReloadNdt(x => x + 1)
        loadExportHistory()
      }
      return rez
    } catch (e) {
      return { ok: false, eroare: 'Eroare export: ' + (e.message || String(e)) }
    } finally {
      setExporting(false)
    }
  }

  // ───────── Load istoric exporturi pentru pachet ─────────
  const loadExportHistory = useCallback(async () => {
    if (!pachetId) return
    const { data } = await supabase
      .from('executie_pachete_documente')
      .select('*')
      .eq('pachet_id', pachetId)
      .eq('tip_document', 'centralizator')
      .order('uploadat_la', { ascending: false })
    if (data) setExportHistory(data)
  }, [pachetId])

  // ───────── Load istoric aprobări Transgaz ─────────
  const loadAprobariHistory = useCallback(async () => {
    if (!pachetId) return
    const { data } = await supabase
      .from('executie_pachete_documente')
      .select('*')
      .eq('pachet_id', pachetId)
      .eq('tip_document', 'pdf_aprobare_transgaz')
      .order('uploadat_la', { ascending: false })
    if (data) setAprobariHistory(data)
  }, [pachetId])

  useEffect(() => { loadExportHistory(); loadAprobariHistory() }, [loadExportHistory, loadAprobariHistory])

  // Download fisier istoric - reutilizat pentru ambele tipuri. Un fișier → signed URL; exportul livrat separat
  // (> 50 MB) → toate fișierele lui (lista din sud_exporturi), puse în ZIP pe calculator.
  async function downloadHistory(doc) {
    const r = await descarcaExportIstoric(supabase, doc)
    if (!r.ok) { onError(r.eroare); return }
    if (r.url) { window.open(r.url, '_blank'); return }
    const url = URL.createObjectURL(new Blob([r.bytes], { type: 'application/zip' }))
    const a = document.createElement('a')
    a.href = url
    a.download = r.nume
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    onSuccess(`✓ ${r.nume} (${r.numar} fișiere de pe server, puse într-o arhivă)`)
  }

  // Ștergere din istoric: TOATE fișierele exportului din Storage, verificat, apoi rândul; ce rămâne = mesaj, rândul stă.
  async function deleteHistory(doc) {
    const r = await stergeExportIstoric(supabase, doc)
    if (!r.ok) onError('Ștergere: ' + r.eroare)
    else onSuccess(`Șters: ${doc.fisier_nume}${r.numar > 1 ? ` (+ ${r.numar - 1} PDF-uri din același export)` : ''}`)
    await loadExportHistory()
  }

  // ───────── Sub-faza Y: Upload PDF aprobat Transgaz ─────────
  async function handleUploadAprobat(file) {
    if (!file) return
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      onError('Doar fișiere PDF acceptate')
      return
    }
    if (file.size > 50 * 1024 * 1024) {
      onError('Fișier prea mare (max 50 MB)')
      return
    }
    setUploadingAprobat(true)
    try {
      const today = new Date().toISOString().slice(0, 10)
      const uniq = Math.random().toString(36).slice(2, 10)
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
      const storagePath = `${pachetId}/${today}_${uniq}_aprobat_${safeName}`

      // 1. Upload Storage
      const { error: errUp } = await supabase.storage
        .from('executie-pachete-pdf')
        .upload(storagePath, file, { contentType: 'application/pdf' })
      if (errUp) { onError('Upload eroare: ' + errUp.message); return }

      // 2. INSERT documente
      const { error: errDoc } = await supabase
        .from('executie_pachete_documente')
        .insert({
          pachet_id: pachetId,
          tip_document: 'pdf_aprobare_transgaz',
          fisier_path: storagePath,
          fisier_nume: file.name,
          fisier_size_bytes: file.size,
          mime_type: 'application/pdf',
        })
      if (errDoc) {
        // Rollback Storage
        await supabase.storage.from('executie-pachete-pdf').remove([storagePath])
        onError('Eroare BD documente: ' + errDoc.message)
        return
      }

      // 3. UPDATE pachet status → aprobat
      const { error: errUpd } = await supabase
        .from('executie_pachete_lansare')
        .update({
          status: 'aprobat',
          aprobat_la: new Date().toISOString(),
          pdf_aprobare_path: storagePath,
          pdf_aprobare_nume: file.name,
        })
        .eq('id', pachetId)
      if (errUpd) { onError('Eroare update pachet: ' + errUpd.message); return }

      onSuccess(`✅ Pachet APROBAT! PDF: ${file.name}`)
      await Promise.all([loadAprobariHistory(), refetchPachet()])
    } finally {
      setUploadingAprobat(false)
    }
  }

  async function deleteAprobatHistory(doc) {
    // 1. Șterg fișierul din Storage
    const { error: errStorage } = await supabase.storage
      .from('executie-pachete-pdf')
      .remove([doc.fisier_path])
    if (errStorage) console.warn('Storage delete:', errStorage.message)
    // 2. Șterg înregistrarea
    const { error: errDb } = await supabase
      .from('executie_pachete_documente')
      .delete()
      .eq('id', doc.id)
    if (errDb) { onError('Eroare ștergere: ' + errDb.message); return }

    // 3. Recalculez status pachet: dacă a rămas vreo aprobare → pun cea mai recentă; altfel revin la draft
    const { data: remaining } = await supabase
      .from('executie_pachete_documente')
      .select('*')
      .eq('pachet_id', pachetId)
      .eq('tip_document', 'pdf_aprobare_transgaz')
      .order('uploadat_la', { ascending: false })
      .limit(1)
    if (remaining && remaining.length > 0) {
      // Mai există aprobări — pun-o pe cea mai recentă ca activă
      await supabase
        .from('executie_pachete_lansare')
        .update({
          pdf_aprobare_path: remaining[0].fisier_path,
          pdf_aprobare_nume: remaining[0].fisier_nume,
          aprobat_la: remaining[0].uploadat_la,
        })
        .eq('id', pachetId)
    } else {
      // Nu mai există nicio aprobare — revin la draft
      await supabase
        .from('executie_pachete_lansare')
        .update({
          status: 'draft',
          aprobat_la: null,
          pdf_aprobare_path: null,
          pdf_aprobare_nume: null,
        })
        .eq('id', pachetId)
    }
    onSuccess(`Șters: ${doc.fisier_nume}`)
    await Promise.all([loadAprobariHistory(), refetchPachet()])
  }

  // ───────── Bulk save (pentru rânduri rămase dirty după erori) ─────────
  async function saveBulkDirty() {
    if (!dirty.size) {
      onSuccess('Nimic de salvat')
      return
    }
    setBulkSaving(true)
    let okCount = 0, failCount = 0
    for (const rowId of dirty) {
      const row = tevi.find(r => r.id === rowId)
      if (!row) continue
      // Trimit întregul rând (mai puține edge cases pentru bulk)
      const patch = {
        lot: row.lot, serie_unica: row.serie_unica, tip: row.tip,
        dimensiune: row.dimensiune, sarja: row.sarja, lungime_m: row.lungime_m,
        sudura_cod: row.sudura_cod, sudura_refacuta: row.sudura_refacuta,
        sudura_sant_pending: row.sudura_sant_pending,
        pm_cod: row.pm_cod, pa_ut_cod: row.pa_ut_cod, ut_cod: row.ut_cod,
        observatii: row.observatii, unghi_curba: row.unghi_curba,
      }
      const { error } = await supabase.from('executie_tevi').update(patch).eq('id', rowId)
      if (error) failCount++
      else okCount++
    }
    setBulkSaving(false)
    setDirty(new Set())
    await Promise.all([refetchPachet(), refetchTevi()])
    if (failCount) onWarn(`Salvare: ${okCount} OK, ${failCount} erori`)
    else onSuccess(`${okCount} rânduri salvate`)
  }

  // ───────── Validation summary ─────────
  const validationErrors = useMemo(() => {
    return Object.values(validation).filter(v => v && v.ok === false).length
  }, [validation])

  // ───────── LOADING ─────────
  if (loading) {
    return <div style={{ padding: 40, color: G.muted, fontSize: 14 }}>Se încarcă pachetul...</div>
  }
  if (!pachet) {
    return (
      <div style={{...S.card, padding: 40, textAlign:'center'}}>
        <div style={{ fontSize: 32, marginBottom: 8 }}>❌</div>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>Pachetul nu a fost găsit</div>
        <button style={S.btnS} onClick={onClose}>← Înapoi la listă</button>
      </div>
    )
  }

  // ───────── TKT-2026-0401: km start al pachetului (provizoriu) ─────────
  // Un singur UPDATE cu CAS; serverul recalculează pozițiile km ale rândurilor în aceeași instrucțiune (trigger-ul de pe pachet).
  // Blocat cât există rânduri nesalvate / editare în curs: reîncărcarea rândurilor de după salvare le-ar înlocui.
  const kmBlocat = dirty.size > 0 || editingCell != null || saving || bulkSaving || swapping
  // Rezultatul se aplică DOAR dacă e încă deschis același pachet (generația + id-ul, L24); altfel 'abandonat' (fereastra nu face nimic).
  // Reîncărcarea se raportează: reincarcat true / false + motivul (L18), nu se presupune.
  const curentKm = (gen, id) => paznicPachet.curenta(gen) && pachetIdRef.current === id
  async function aplicaKmStart(pachetVazut, kmNou) {
    const gen = paznicPachet.actuala()
    if (!pachetVazut || !curentKm(gen, pachetVazut.id)) return { stare: 'abandonat' }
    if (kmBlocat) return { stare: 'eroare', mesaj: 'Salvează întâi rândurile modificate.' }
    const rez = await salveazaKmStart(supabase, pachetVazut, kmNou)
    if (!curentKm(gen, pachetVazut.id)) return { stare: 'abandonat' }
    if (rez.stare === 'neschimbat' || rez.stare === 'eroare' || rez.stare === 'refuz') return rez
    // ok / conflict / necunoscut: omul trebuie să vadă valoarea de pe server
    const r = await recitestePachet(supabase, pachetVazut.id)
    if (!curentKm(gen, pachetVazut.id)) return { stare: 'abandonat' }
    if (r.eroare) return { ...rez, reincarcat: false, eroareReincarcare: r.eroare }
    setPachet(r.pachet); setTevi(r.tevi)
    onPachetChanged && onPachetChanged()
    return { ...rez, reincarcat: true }
  }

  // ───────── RENDER ─────────
  const totalLungime = tevi.reduce((s, t) => s + Number(t.lungime_m || 0), 0)
  const nrPending = tevi.filter(t => t.sudura_sant_pending).length

  return (
    <div>
      {/* HEADER PACHET */}
      <div style={{...S.card, padding:'16px 20px', marginBottom: 12}}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap: 12, flexWrap:'wrap' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display:'flex', alignItems:'center', gap: 10, flexWrap:'wrap', marginBottom: 6 }}>
              <button onClick={onClose} style={{...S.btnS, padding:'6px 10px'}}>
                ← Înapoi
              </button>
              <span style={{ fontSize: 18, fontWeight: 700, fontFamily:'monospace', color: G.purple }}>
                📦 {pachet.cod_document_full}
              </span>
              {pachet.revizie > 0 && (
                <span style={{...S.badge, background: G.yellow+'22', color: G.yellow, fontSize: 12, padding: '3px 10px'}}>
                  rev.{pachet.revizie}
                </span>
              )}
              {pachet.status === 'aprobat' && (
                <span style={{...S.badge, background: G.green+'22', color: G.green, fontSize: 12, padding: '3px 10px'}}>
                  ✅ APROBAT TRANSGAZ {pachet.aprobat_la && `· ${fmtDate(pachet.aprobat_la.slice(0,10))}`}
                </span>
              )}
              {pachet.respins_la && (
                <span style={{...S.badge, background: G.red+'22', color: G.red}}>Respins</span>
              )}
              {/* R6: ultimul export IZO față de starea curentă a surselor */}
              {depasit && depasit.dif.length > 0 && (
                <span onClick={() => setArataDepasit(v => !v)} title="Click pentru lista diferențelor"
                  style={{...S.badge, background: G.orange+'22', color: G.orange, fontSize: 12, padding: '3px 10px', cursor:'pointer'}}>
                  ⚠ export depășit — sursele s-au schimbat{depasit.la ? ` după ${fmtDate(depasit.la.slice(0, 10))}` : ''} ({depasit.dif.length})
                </span>
              )}
              {depasit && depasit.dif.length === 0 && (
                <span style={{...S.badge, background: G.green+'14', color: G.green, fontSize: 11}}>
                  export IZO la zi · {fmtDate(depasit.la?.slice(0, 10))}
                </span>
              )}
            </div>
            {arataDepasit && depasit && depasit.dif.length > 0 && (
              <div style={{ fontSize: 12, color: G.orange, margin: '4px 0 8px', padding: '8px 12px', background: G.orange+'11', border: `1px solid ${G.orange}44`, borderRadius: 6, maxHeight: 160, overflowY: 'auto' }}>
                {depasit.dif.slice(0, 40).map((d, i) => <div key={i}>• {d}</div>)}
                {depasit.dif.length > 40 && <div>… încă {depasit.dif.length - 40}</div>}
                <div style={{ color: G.muted, marginTop: 4 }}>Exportul vechi rămâne în istoric; un export nou face versiunea curentă.</div>
              </div>
            )}
            <div style={{ fontSize: 12, color: G.muted }}>
              Tronson <span style={{ color: G.purple, fontWeight: 600 }}>{tronson?.cod || '?'}</span>
              {' · '}KM start: <span style={{ fontFamily:'monospace' }}>{fmtKm(pachet.km_start_m)}</span>
              {pachet.tip_pachet !== 'final_tronson' && fluxMontaj === false && (
                <button onClick={() => setShowKmStart(pachet.id)} disabled={kmBlocat}
                  title={kmBlocat ? 'Salvează întâi rândurile modificate' : 'Schimbă km start al pachetului (provizoriu, până la ridicarea topo)'}
                  style={{...S.btnS, padding:'1px 8px', fontSize: 11, marginLeft: 6, opacity: kmBlocat ? 0.5 : 1}}>
                  ✏️ km
                </button>
              )}
              {' · '}Lansare: {fmtDate(pachet.data_lansare)}
              {' · '}<span style={{ color: G.text, fontWeight: 600 }}>{tevi.length}</span> elemente
              {' · '}<span style={{ color: G.text, fontWeight: 600 }}>{totalLungime.toFixed(2)}m</span>
              {nrPending > 0 && <> · <span style={{ color: G.orange, fontWeight: 600 }}>{nrPending}</span> pending șanț</>}
            </div>
            {pachet.observatii && (
              <div style={{ fontSize: 12, color: G.muted, marginTop: 8, fontStyle:'italic' }}>
                ℹ {pachet.observatii}
              </div>
            )}
            {arhivaNdt && arhivaNdt.ok === false && (
              <div style={{ fontSize: 12, color: G.red, marginTop: 6 }}>
                Buletine NDT: {arhivaNdt.eroare}. Coloanele PM / PA-UT / UT arată textul din rânduri.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* TOOLBAR */}
      {fluxMontaj && <div style={{...S.card, padding:'10px 14px', marginBottom:12, display:'flex', gap:8, flexWrap:'wrap', alignItems:'center'}}>
        <span style={{fontSize:12, color:G.muted}}>Completarea din montajele aprobate va fi disponibilă în E4b.</span>
        <input aria-label="Motivul dezlegării" placeholder="Motiv dezlegare" value={motivDezlegare}
          onChange={e => setMotivDezlegare(e.target.value)} style={{...S.input, width:180}} />
        <button style={S.btnS} disabled={saving || selected.size !== 1 || !bucatiLegate[[...selected][0]] || motivDezlegare.trim().length < 3}
          onClick={() => modificaMontaj('dezleaga')}>Dezleagă rândul selectat</button>
      </div>}
      <div style={{...S.card, padding:'10px 14px', marginBottom: 12, display:'flex', alignItems:'center', gap: 6, flexWrap:'wrap'}}>
        <button disabled={fluxMontaj !== false} onClick={() => addRow('teava')} style={{...S.btnS, padding:'6px 12px', borderColor: G.blue, color: G.blue, background: G.blue+'14'}}>
          ➕ Țeavă
        </button>
        <button disabled={fluxMontaj !== false} onClick={() => addRow('curba')} style={{...S.btnS, padding:'6px 12px', borderColor: G.orange, color: G.orange, background: G.orange+'14'}}>
          ➕ Curbă CIC
        </button>
        <button disabled={fluxMontaj !== false} onClick={() => addRow('legare')} style={{...S.btnS, padding:'6px 12px', borderColor: G.green, color: G.green, background: G.green+'14'}}>
          ➕ Legare
        </button>
        <button disabled={fluxMontaj !== false} onClick={() => addRow('separator')} style={{...S.btnS, padding:'6px 12px'}}>
          ➕ Separator
        </button>

        <div style={{ width: 1, height: 24, background: G.border, margin: '0 4px' }} />

        <button
          onClick={deleteBulk}
          disabled={!selected.size}
          style={{...S.btnS, padding:'6px 12px', opacity: selected.size ? 1 : 0.4, cursor: selected.size ? 'pointer' : 'not-allowed', borderColor: selected.size ? G.red : G.border, color: selected.size ? G.red : G.muted}}
        >
          🗑 Șterge ({selected.size})
        </button>

        <div style={{ flex: 1 }} />

        <button
          onClick={() => setShowImport(true)}
          style={{...S.btnS, padding:'6px 12px', borderColor: G.purple, color: G.purple, background: G.purple+'14'}}
          title="Import bulk din Excel Centralizator Transgaz"
        >
          📥 Import Excel
        </button>
        <button
          style={{ ...S.btnS, padding:'6px 12px', opacity: 0.5, cursor:'not-allowed' }}
          title="Disponibil în Faza C"
          disabled
        >
          🚧 Completează la șanț
        </button>
        <button
          onClick={() => setShowExport(true)}
          disabled={!tevi.length || exporting}
          style={{
            ...S.btnS, padding:'6px 12px',
            borderColor: tevi.length ? G.green : G.border,
            color: tevi.length ? G.green : G.muted,
            background: tevi.length ? G.green+'14' : 'transparent',
            opacity: exporting ? 0.6 : (tevi.length ? 1 : 0.5),
            cursor: (!tevi.length || exporting) ? 'not-allowed' : 'pointer',
          }}
          title={tevi.length ? 'Verifică pachetul și generează arhiva pentru Transgaz (Excel + buletinele NDT)' : 'Adaugă țevi în pachet întâi'}
        >
          {exporting ? '⏳ Generez...' : '📤 Export IZO înainte de lansare'}
        </button>
        <button
          onClick={() => setShowInventar(true)}
          disabled={!pachetPermiteInventar(pachet) || !tevi.length}
          style={{
            ...S.btnS, padding:'6px 12px',
            borderColor: pachetPermiteInventar(pachet) && tevi.length ? G.blue : G.border,
            color: pachetPermiteInventar(pachet) && tevi.length ? G.blue : G.muted,
            background: pachetPermiteInventar(pachet) && tevi.length ? G.blue+'14' : 'transparent',
            opacity: pachetPermiteInventar(pachet) && tevi.length ? 1 : 0.5,
            cursor: pachetPermiteInventar(pachet) && tevi.length ? 'pointer' : 'not-allowed',
          }}
          title={pachetPermiteInventar(pachet) ? 'Inventarul sudurilor pachetului: coordonate, clasa de locație, elementele amonte / aval' : 'Doar pentru pachetele aprobate / lansate'}
        >
          📋 Export INVENTAR după lansare
        </button>
        <button
          onClick={() => setShowAprobat(true)}
          style={{
            ...S.btnS, padding:'6px 12px',
            borderColor: pachet.status === 'aprobat' ? G.green : G.purple,
            color: pachet.status === 'aprobat' ? G.green : G.purple,
            background: (pachet.status === 'aprobat' ? G.green : G.purple) + '14',
            fontWeight: 600,
          }}
          title="Upload PDF aprobat de Transgaz"
        >
          {pachet.status === 'aprobat' ? `✅ Aprobat (${aprobariHistory.length})` : `📥 PDF aprobat${aprobariHistory.length ? ` (${aprobariHistory.length})` : ''}`}
        </button>
        <button
          onClick={saveBulkDirty}
          disabled={!dirty.size || bulkSaving}
          style={{...S.btnP, padding:'6px 14px', opacity: dirty.size ? 1 : 0.5, cursor: dirty.size ? 'pointer' : 'not-allowed'}}
        >
          {bulkSaving ? 'Salvez...' : `💾 Salvează (${dirty.size})`}
        </button>
      </div>

      {/* TABEL EDITOR */}
      <div style={{...S.card, overflow:'hidden'}}>
        {tevi.length === 0 ? (
          <div style={{ padding: '60px 20px', textAlign:'center' }}>
            <div style={{ fontSize: 36, marginBottom: 12 }}>📭</div>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 6 }}>Pachet gol</div>
            <div style={{ color: G.muted, fontSize: 13, marginBottom: 16 }}>
              Adaugă primul rând cu butoanele din toolbar (sau așteaptă Faza B pentru import Excel)
            </div>
            <div style={{ display:'inline-flex', gap: 8 }}>
              <button onClick={() => addRow('teava')} style={{...S.btnP, padding:'8px 14px'}}>➕ Prima țeavă</button>
            </div>
          </div>
        ) : (
          <div style={{ overflowX:'auto', maxHeight:'calc(100vh - 280px)' }}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize: 12, minWidth: 1356 }}>
              <thead style={{ position:'sticky', top: 0, background: G.surface, zIndex: 10 }}>
                <tr style={{ borderBottom: `1px solid ${G.border}` }}>
                  {COL_DEFS.map(col => (
                    <th key={col.key} style={{
                      ...thStyle,
                      width: col.width,
                      minWidth: col.width,
                      textAlign: col.align || 'left',
                      padding: '8px 8px',
                    }}>
                      {col.key === '_select' ? (
                        <input
                          type="checkbox"
                          checked={selected.size === tevi.length && tevi.length > 0}
                          onChange={(e) => setSelected(e.target.checked ? new Set(tevi.map(t => t.id)) : new Set())}
                        />
                      ) : col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {teviWithPozKm.map((row, idx) => (
                  <EditorRow
                    key={row.id}
                    row={row}
                    isEditing={editingCell?.rowId === row.id ? editingCell.field : null}
                    draft={draft}
                    setDraft={setDraft}
                    onStartEdit={(field) => startEdit(row.id, field)}
                    onCommit={commitEdit}
                    onCancel={cancelEdit}
                    onKeyDown={handleKeyDown}
                    onPaste={handlePaste}
                    validation={validation}
                    onValidate={(field, val) => debouncedValidate(row.id, field, val)}
                    selected={selected.has(row.id)}
                    onToggleSelect={() => setSelected(prev => {
                      const n = new Set(prev)
                      if (n.has(row.id)) n.delete(row.id); else n.add(row.id)
                      return n
                    })}
                    onDelete={() => deleteRow(row.id)}
                    onTogglePending={() => togglePending(row.id)}
                    onSwapUp={() => swapPosition(row.id, 'up')}
                    onSwapDown={() => swapPosition(row.id, 'down')}
                    onMutaInceput={() => mutaLaInceput(row.id)}
                    mutaStare={mutaStare}
                    isFirst={idx === 0}
                    isLast={idx === teviWithPozKm.length - 1}
                    swapping={swapping}
                    dirty={dirty.has(row.id)}
                    registru={registru.length && (row.tip_rand === 'teava' || row.tip_rand === 'curba') ? registru.filter(b => b.tip_cod === row.tip_rand) : null}
                    folosite={folosite}
                    tronsonCod={tronson?.cod}
                    onPick={(b) => alegeDinRegistru(row.id, b)}
                    ndt={ndtPeRand[row.id] || null}
                    onDeschidePdf={deschidePdfBuletin}
                    evidentiat={evidentiat === row.id}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* FOOTER STATUS */}
      <div style={{ padding: '12px 16px', marginTop: 8, display:'flex', justifyContent:'space-between', alignItems:'center', fontSize: 12, color: G.muted, flexWrap:'wrap', gap: 8 }}>
        <div style={{ display:'flex', gap: 14, flexWrap:'wrap' }}>
          {saving && <span style={{ color: G.blue }}>⏳ Salvez...</span>}
          {!saving && dirty.size === 0 && <span style={{ color: G.green }}>✓ Toate salvate</span>}
          {dirty.size > 0 && <span style={{ color: G.yellow }}>⚠ {dirty.size} nesalvate</span>}
          <span>{tevi.length} rânduri</span>
          {validationErrors > 0 && <span style={{ color: G.red }}>✕ {validationErrors} validări eșuate</span>}
        </div>
        <div style={{ fontFamily:'monospace', fontSize: 11 }}>
          Click pe celulă · Tab→next · Enter→jos · Esc→cancel · Ctrl+V→paste Excel
        </div>
      </div>

      {/* MODAL: Import Excel */}
      {showImport && (
        <ImportExcelModal
          pachet={pachet}
          tronson={tronson}
          onClose={() => setShowImport(false)}
          onSuccess={(msg) => {
            setShowImport(false)
            onSuccess(msg)
            // Refresh complet după import
            refetchPachet()
            refetchTevi()
          }}
          onError={onError}
          onWarn={onWarn}
        />
      )}

      {/* MODAL: Export IZO înainte de lansare (verificare + deblocare + ZIP) */}
      {showExport && (
        <ExportIzoModal
          pachet={pachet}
          tronson={tronson}
          tevi={tevi}
          exporting={exporting}
          history={exportHistory}
          onConfirm={handleExportIzo}
          onClose={() => setShowExport(false)}
          onDownloadHistory={downloadHistory}
          onDeleteHistory={deleteHistory}
          onSalt={saltLaRand}
          onDeschideBuletine={onDeschideBuletine}
        />
      )}

      {/* MODAL: Export INVENTAR după lansare (PR5): fereastra își citește singură fotografia tronsonului */}
      {showInventar && pachetPermiteInventar(pachet) && (
        <IzoExportInventarModal
          key={pachet.id}
          pachet={pachet}
          tronson={tronson}
          onClose={() => setShowInventar(false)}
          onSuccess={onSuccess}
          onError={onError}
          onWarn={onWarn}
          onSalt={poz => { setShowInventar(false); saltLaRand(poz) }}
          onSurseSchimbate={id => { if (pachetIdRef.current === id) { refetchPachet(); refetchTevi() } }}
        />
      )}

      {/* MODAL: Upload PDF aprobat Transgaz */}
      {showAprobat && (
        <UploadAprobatModal
          pachet={pachet}
          tronson={tronson}
          uploading={uploadingAprobat}
          history={aprobariHistory}
          onUpload={handleUploadAprobat}
          onClose={() => setShowAprobat(false)}
          onDownloadHistory={downloadHistory}
          onDeleteHistory={deleteAprobatHistory}
        />
      )}

      {/* MODAL: km start al pachetului (TKT-2026-0401) */}
      {showKmStart != null && pachet && showKmStart === pachet.id && pachet.id === pachetId && (
        <KmStartModal
          key={pachet.id}
          pachet={pachet}
          tronson={tronson}
          nrRanduri={tevi.filter(t => t.tip_rand !== 'separator').length}
          areExportIzo={arhivaNdt?.ok === true ? !!arhivaNdt.ultimExport : null}
          onSalveaza={aplicaKmStart}
          onClose={() => setShowKmStart(null)}
          onGata={(msg, avertisment) => { setShowKmStart(null); avertisment ? onWarn(msg) : onSuccess(msg) }}
        />
      )}
    </div>
  )
}

// ===========================================================================
// MODAL: km start al pachetului (TKT-2026-0401)
// ===========================================================================
// Pachetele din ERP sunt provizorii: km-ul se propune din pachetul precedent al tronsonului și omul îl poate scrie
// (ex. după o subtraversare / un foraj). Propunerea NU se aplică singură: doar la click pe „Folosește propunerea”.

function KmStartModal({ pachet, tronson, nrRanduri, areExportIzo, onSalveaza, onClose, onGata }) {
  const [text, setText] = useState(pachet.km_start_m == null ? '' : kmText(pachet.km_start_m))
  const [propunere, setPropunere] = useState(null)       // null = se citește
  const [eroareCitire, setEroareCitire] = useState(null)
  const [salvez, setSalvez] = useState(false)
  const [rezultat, setRezultat] = useState(null)         // { stare, mesaj } după o încercare nereușită
  const cerere = useRef(0)
  const pachetId = pachet.id, tronsonId = pachet.tronson_id

  useEffect(() => {
    const cheie = ++cerere.current
    setPropunere(null); setEroareCitire(null)
    citestePacheteTronson(supabase, tronsonId)
      .then(lista => { if (cheie === cerere.current) setPropunere(propuneKmStart({ pachete: lista, tronson: tronson || { id: tronsonId }, pachet })) },
        e => { if (cheie === cerere.current) setEroareCitire(e?.message || String(e)) })
    return () => { cerere.current++ }
  }, [pachetId, tronsonId, pachet.km_start_m, pachet.numar_document]) // eslint-disable-line

  const citit = citesteKmStart(text, tronson)
  const vechi = pachet.km_start_m ?? null
  const nou = citit.eroare ? undefined : citit.valoare
  const schimbat = nou !== undefined && nou !== vechi

  async function salveaza() {
    if (!schimbat || salvez) return
    if (nou === null && !window.confirm('Golești km start? Pozițiile km ale rândurilor se golesc și exportul IZO va cere din nou km-ul.')) return
    setSalvez(true); setRezultat(null)
    try {
      const rez = await onSalveaza(pachet, nou)
      if (rez.stare === 'abandonat') return   // între timp s-a deschis alt pachet: rezultatul nu se mai aplică aici (L24)
      const reinc = rez.reincarcat === true ? ' Pachetul a fost reîncărcat de pe server.'
        : rez.reincarcat === false ? ` Pachetul NU s-a putut reîncărca (${rez.eroareReincarcare}): închide și redeschide pachetul înainte să reîncerci.` : ''
      if (rez.stare === 'ok') {
        if (rez.reincarcat === false) onGata(`Km start ${nou === null ? 'golit' : kmText(nou)} salvat, dar pozițiile nu s-au putut reîncărca (${rez.eroareReincarcare}): redeschide pachetul.`, true)
        else onGata(`Km start ${nou === null ? 'golit' : kmText(nou)} · pozițiile recalculate`)
      }
      else if (rez.stare === 'neschimbat') onClose()
      else setRezultat({ ...rez, mesaj: rez.mesaj + reinc })
    } catch (e) {
      setRezultat({ stare: 'necunoscut', mesaj: 'Nu știm dacă km-ul s-a salvat: ' + (e?.message || String(e)) + '. Reîncarcă pachetul și verifică.' })
    } finally { setSalvez(false) }
  }

  const culoare = rezultat?.stare === 'conflict' || rezultat?.stare === 'necunoscut' ? G.orange : G.red
  return (
    <ModalShell onClose={salvez ? () => {} : onClose} maxWidth={560}>
      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>
        Km start · <span style={{ color: G.purple, fontFamily: 'monospace' }}>{pachet.cod_document_full}</span>
      </div>
      <div style={{ fontSize: 12, color: G.muted, marginBottom: 14 }}>
        Acum: <b style={{ color: G.text, fontFamily: 'monospace' }}>{fmtKm(vechi)}</b>
        {tronson && <> · tronson {tronson.cod} ({fmtKm(tronson.km_start_m)} – {fmtKm(tronson.km_end_m)})</>}
      </div>

      <div style={{ padding: '10px 12px', background: G.purpleDim, borderRadius: 8, fontSize: 12, color: G.muted, marginBottom: 12 }}>
        {eroareCitire ? <span style={{ color: G.red }}>Pachetele tronsonului nu s-au putut citi ({eroareCitire}): nu pot propune un km, îl poți scrie.</span>
          : !propunere ? 'Caut pachetul precedent de pe tronson…'
          : <>
              {textPropunere(propunere)}
              {propunere.valoare != null && propunere.valoare !== nou && (
                <button onClick={() => { setText(kmText(propunere.valoare)); setRezultat(null) }} disabled={salvez}
                  style={{ ...S.btnS, padding: '2px 10px', fontSize: 11, marginLeft: 8 }}>Folosește propunerea</button>
              )}
            </>}
      </div>

      <Field label="Km start (km+metri, ex. 1+250; sau metri, ex. 1250)">
        <input value={text} onChange={e => { setText(e.target.value); setRezultat(null) }} disabled={salvez}
          placeholder={propunere?.valoare != null ? kmText(propunere.valoare) : 'ex: 1+250'} style={{ ...S.input, fontFamily: 'monospace' }} autoFocus />
      </Field>
      {citit.eroare && <div style={{ fontSize: 12, color: G.red, marginTop: 6 }}>{citit.eroare}</div>}
      {citit.avertisment && <div style={{ fontSize: 12, color: G.yellow, marginTop: 6 }}>⚠ {citit.avertisment}</div>}
      <div style={{ fontSize: 11, color: G.dim, marginTop: 6 }}>
        Dacă între pachete s-a sărit o porțiune (subtraversare, foraj etc.), scrie km-ul real de unde începe acest pachet.
      </div>

      {schimbat && (
        <div style={{ marginTop: 12, fontSize: 12, color: G.muted }}>
          <div style={{ fontWeight: 600, color: G.text, marginBottom: 4 }}>Ce se întâmplă la salvare:</div>
          {efecteSchimbare({ vechi, nou, nrRanduri, areExportIzo, status: pachet.status }).map((t, i) => <div key={i}>• {t}</div>)}
        </div>
      )}
      {rezultat && <div style={{ marginTop: 12, fontSize: 12, color: culoare, padding: '8px 12px', border: `1px solid ${culoare}44`, borderRadius: 6 }}>{rezultat.mesaj}</div>}

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 18 }}>
        <button style={S.btnS} onClick={onClose} disabled={salvez}>Închide</button>
        <button style={{ ...S.btnP, opacity: schimbat && !salvez ? 1 : 0.5 }} onClick={salveaza} disabled={!schimbat || salvez}>
          {salvez ? 'Salvez…' : 'Salvează km start'}
        </button>
      </div>
    </ModalShell>
  )
}

// ===========================================================================
// EXPORT CENTRALIZATOR MODAL — confirmare + istoric versiuni
// ===========================================================================

// Etichetele codurilor de lipsă (doar afișare; regulile sunt în src/lib/izoNdt.js verificaExport)
const ETICHETE_LIPSURI = {
  randuri_lipsa: 'Rândurile pachetului necitite', setare_metode_lipsa: 'Metodele obligatorii nesetate pe proiect',
  stare_buletine_lipsa: 'Arhiva de buletine necitită', tronson_lipsa: 'Tronson necunoscut', eliminate_lipsa: 'Sudurile eliminate necitite',
  eliminata_invalida: 'Sudură eliminată cu cod invalid', km_start_lipsa: 'Km start lipsă', serie_dublata: 'Serie dublată',
  sudura_dublata: 'Sudură dublată', element_incomplet: 'Țeavă / curbă incompletă', spatiu_liber: 'Poziție lăsată liberă', sudura_cod_nerecunoscut: 'Cod de sudură nerecunoscut',
  buletin_lipsa: 'Sudură fără buletin la o metodă obligatorie', respins_fara_refacere: 'Respinsă, fără refacere acceptată',
  buletin_conflict: 'Buletine în conflict', buletin_fara_pdf: 'Buletin fără PDF', sudura_in_sant: 'Sudură „în șanț”',
  metoda_neobligatorie_lipsa: 'Metodă neobligatorie lipsă', sudura_eliminata: 'Sudură eliminată prin tăiere', gol_km: 'Gol de km față de pachetul anterior',
  km_anterior_necunoscut: 'Pachetul anterior fără km / lungime', km_anterior_necitit: 'Pachetul anterior necitit',
  pachet_fara_suduri: 'Pachet fără suduri', randuri_buletin_nepotrivite: 'Rânduri de buletin nepotrivite', buletin_fara_randuri: 'Buletin confirmat fără rânduri',
}
const CULOARE_GRUPA = { blocaj: G.red, deblocabil: G.orange, avertisment: G.yellow }

function ExportIzoModal({ pachet, tronson, tevi, exporting, history, onConfirm, onClose, onDownloadHistory, onDeleteHistory, onSalt, onDeschideBuletine }) {
  // R6: verificarea și generarea folosesc ACEEAȘI citire — copia pachetului și fotografia surselor din momentul deschiderii
  const copie = () => ({ pachet: { ...pachet }, tronson: tronson ? { ...tronson } : tronson, tevi: tevi.map(t => ({ ...t })) })
  const [inghetat, setInghetat] = useState(copie)
  const [arhiva, setArhiva] = useState(null)       // null = se citește
  const [citire, setCitire] = useState(0)
  const [bifa, setBifa] = useState(false)
  const [motiv, setMotiv] = useState('')
  const [eroare, setEroare] = useState(null)       // { text, surseSchimbate }
  const cerere = useRef(0)
  useEffect(() => {
    const cheie = ++cerere.current
    let viu = true
    setArhiva(null)
    const p = inghetat.pachet
    citesteArhivaNdt(supabase, { proiectId: p.proiect_id ?? inghetat.tronson?.proiect_id, tronsonId: p.tronson_id, pachetId: p.id, kmStart: p.km_start_m })
      .then(a => { if (viu && cheie === cerere.current) setArhiva(a) },
        e => { if (viu && cheie === cerere.current) setArhiva({ ok: false, eroare: e?.message || String(e), drept: {} }) })
    return () => { viu = false }
  }, [citire]) // eslint-disable-line
  function reincarca() { setEroare(null); setBifa(false); setInghetat(copie()); setCitire(x => x + 1) }

  const evaluare = useMemo(() => (arhiva ? evalueazaExportIzo({ pachet: inghetat.pachet, tronson: inghetat.tronson, tevi: inghetat.tevi, arhiva }) : null), [arhiva, inghetat])
  const grupe = useMemo(() => grupeazaLipsuri(evaluare?.verificare), [evaluare])
  const buton = stareButonExport({ evaluare, drept: arhiva?.drept || {}, bifa, motiv })
  const v = evaluare?.verificare
  const deblocabile = v && !v.blocaje.length && v.blocajeDeblocabile.length > 0
  const tv = inghetat.tevi
  const teviCount = tv.length
  const totalLungime = tv.reduce((s, t) => s + Number(t.lungime_m || 0), 0)
  const pendingSant = tv.filter(t => t.sudura_sant_pending).length
  const filename = numeExportIzo(inghetat.pachet, { incomplet: buton.incomplet })

  async function confirma() {
    setEroare(null)
    const r = await onConfirm({ evaluare, arhiva, ...inghetat, incomplet: buton.incomplet, motiv })
    if (r && !r.ok) setEroare({ text: r.eroare, surseSchimbate: !!r.surseSchimbate })
  }

  return (
    <div style={{
      position:'fixed', inset:0, background:'rgba(0,0,0,.75)', display:'flex',
      alignItems:'center', justifyContent:'center', zIndex:1000, padding:20,
    }}>
      <div style={{
        background: G.surface, borderRadius:12, border:`1px solid ${G.border}`,
        width:'100%', maxWidth:760, maxHeight:'90vh', overflowY:'auto',
      }}>
        {/* HEADER */}
        <div style={{ padding:'18px 24px', borderBottom:`1px solid ${G.border}`, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <div>
            <div style={{ fontSize:17, fontWeight:700, color:G.green }}>📤 Export IZO înainte de lansare</div>
            <div style={{ fontSize:12, color:G.muted, marginTop:4, fontFamily:'monospace' }}>
              {codDocumentAfisat(inghetat.pachet)} · Tronson {inghetat.tronson?.cod}
            </div>
          </div>
          <button onClick={onClose} disabled={exporting} style={{ ...S.btnS, padding:'6px 10px' }}>✕</button>
        </div>

        {/* CONFIRM ZONE */}
        <div style={{ padding:'18px 24px' }}>
          <div style={{ background:G.bg, border:`1px solid ${G.border}`, borderRadius:8, padding:14, marginBottom:14 }}>
            <div style={{ fontSize:13, fontWeight:600, marginBottom:8 }}>Conținut export:</div>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(4, 1fr)', gap:10, fontSize:12 }}>
              <div>
                <div style={{ color:G.muted }}>Rânduri totale</div>
                <div style={{ fontWeight:700, fontSize:16 }}>{teviCount}</div>
              </div>
              <div>
                <div style={{ color:G.muted }}>Lungime totală</div>
                <div style={{ fontWeight:700, fontSize:16 }}>{totalLungime.toFixed(2)} m</div>
              </div>
              <div>
                <div style={{ color:G.muted }}>Pending șanț</div>
                <div style={{ fontWeight:700, fontSize:16, color: pendingSant > 0 ? G.orange : G.text }}>{pendingSant}</div>
              </div>
              <div>
                <div style={{ color:G.muted }}>Buletine confirmate (tronson)</div>
                <div style={{ fontWeight:700, fontSize:16 }}>{evaluare?.info ? evaluare.info.nrBuletine : '—'}</div>
              </div>
            </div>
            <div style={{ marginTop:10, paddingTop:10, borderTop:`1px solid ${G.border2}`, fontSize:12 }}>
              <div><span style={{ color:G.muted }}>Fișier:</span> <span style={{ fontFamily:'monospace', color: buton.incomplet ? G.orange : G.green }}>{filename}</span></div>
              <div style={{ marginTop:4 }}>
                <span style={{ color:G.muted }}>Conține:</span> Excel (CENTRALIZATOR, IZOMETRIE cu țevi și curbe, BULETINE) + PDF-ul fiecărui buletin folosit de sudurile pachetului.
              </div>
            </div>
          </div>

          {/* VERIFICAREA ÎNAINTE DE EXPORT (§8) */}
          {!arhiva && <div style={{ fontSize:13, color:G.muted, marginBottom:14 }}>⏳ Citesc buletinele, sudurile eliminate și metodele obligatorii…</div>}
          {arhiva && arhiva.ok === false && (
            <div style={{ background:G.red+'14', border:`1px solid ${G.red}55`, borderRadius:8, padding:12, marginBottom:14, fontSize:12, color:G.red }}>
              Arhiva de buletine nu s-a putut citi: {arhiva.eroare}. Exportul e blocat.
              <button onClick={reincarca} style={{ ...S.btnS, marginLeft:10, padding:'3px 10px', fontSize:11 }}>↻ Reîncearcă</button>
            </div>
          )}
          {v && cereMetode(v) && (
            <div style={{ background:G.orange+'14', border:`1px solid ${G.orange}55`, borderRadius:8, padding:12, marginBottom:14, fontSize:13, color:G.orange }}>
              Setează metodele obligatorii ale proiectului (Buletine NDT) înainte de export. Fără ele verificarea nu are sens, iar ERP-ul nu presupune nicio valoare.
              {onDeschideBuletine && (
                <button onClick={onDeschideBuletine} disabled={exporting} style={{ ...S.btnS, marginLeft:10, padding:'4px 12px', fontSize:12, borderColor:G.orange, color:G.orange }}>
                  🧪 Deschide Buletine NDT
                </button>
              )}
            </div>
          )}
          {v && grupe.every(g => !g.total) && (
            <div style={{ fontSize:13, color:G.green, marginBottom:14 }}>✓ Nicio lipsă: exportul e complet.</div>
          )}
          {v && grupe.filter(g => g.total).map(g => (
            <div key={g.tip} style={{ border:`1px solid ${CULOARE_GRUPA[g.tip]}55`, borderRadius:8, marginBottom:10, overflow:'hidden' }}>
              <div style={{ padding:'8px 12px', background: CULOARE_GRUPA[g.tip] + '18', color: CULOARE_GRUPA[g.tip], fontSize:13, fontWeight:700 }}>
                {g.titlu} — {g.total}
              </div>
              <div style={{ padding:'6px 12px', maxHeight:220, overflowY:'auto', fontSize:12 }}>
                {g.coduri.map(c => (
                  <details key={c.cod} open={g.tip !== 'avertisment' && c.elemente.length <= 12} style={{ marginBottom:4 }}>
                    <summary style={{ cursor:'pointer', color:G.text }}>{ETICHETE_LIPSURI[c.cod] || c.cod} ({c.elemente.length})</summary>
                    <div style={{ padding:'4px 0 4px 14px' }}>
                      {c.elemente.slice(0, 300).map((x, i) => (
                        <div key={i} style={{ color:G.muted, padding:'1px 0' }}>
                          {x.rand != null && (
                            <button onClick={() => onSalt(x.rand)} title="Salt la rândul din tabel"
                              style={{ ...S.btnS, padding:'0 6px', fontSize:11, marginRight:6, fontFamily:'monospace' }}>#{x.rand}</button>
                          )}
                          {x.mesaj}
                        </div>
                      ))}
                      {c.elemente.length > 300 && <div style={{ color:G.dim }}>… încă {c.elemente.length - 300}</div>}
                    </div>
                  </details>
                ))}
              </div>
            </div>
          ))}

          {/* DEBLOCAREA (D11, §8, §24): doar MP / owner, bifă explicită + motiv */}
          {deblocabile && (
            arhiva?.drept?.scriere === true ? (
              <div style={{ background:G.orange+'11', border:`1px solid ${G.orange}55`, borderRadius:8, padding:12, marginBottom:14, fontSize:12 }}>
                <label style={{ display:'flex', alignItems:'center', gap:8, fontWeight:700, color:G.orange, cursor:'pointer' }}>
                  <input type="checkbox" checked={bifa} onChange={e => setBifa(e.target.checked)} disabled={exporting} />
                  Export cu documente lipsă
                </label>
                <div style={{ color:G.muted, margin:'6px 0' }}>
                  Arhiva va purta „INCOMPLET” în nume, iar foaia BULETINE va lista cele {v.blocajeDeblocabile.length} lipsuri.
                  Se înregistrează cine a deblocat, când, motivul și lista lipsurilor; deblocarea e valabilă o oră, pentru un singur export.
                </div>
                {bifa && (
                  <textarea value={motiv} onChange={e => setMotiv(e.target.value)} disabled={exporting} rows={2}
                    placeholder={`Motivul deblocării (minim ${MOTIV_DEBLOCARE_MIN} caractere)`}
                    style={{ ...S.input, width:'100%', fontSize:12, resize:'vertical' }} />
                )}
              </div>
            ) : (
              <div style={{ fontSize:12, color:G.orange, marginBottom:14 }}>
                Lipsesc documente. Doar managerul de proiect (sau owner-ul) poate debloca exportul{arhiva?.drept?.scriere == null ? ' (dreptul nu s-a putut verifica)' : ''}.
              </div>
            )
          )}

          {eroare && (
            <div style={{ background:G.red+'14', border:`1px solid ${G.red}55`, borderRadius:8, padding:12, marginBottom:14, fontSize:12, color:G.red }}>
              {eroare.text}
              {eroare.surseSchimbate && (
                <button onClick={reincarca} disabled={exporting} style={{ ...S.btnS, marginLeft:10, padding:'3px 10px', fontSize:11 }}>↻ Redeschide verificarea</button>
              )}
            </div>
          )}

          {/* ISTORIC EXPORTURI */}
          {history && history.length > 0 && (
            <div style={{ marginBottom:14 }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:8, color:G.muted }}>
                📜 Istoric exporturi ({history.length})
              </div>
              <div style={{ background:G.bg, border:`1px solid ${G.border}`, borderRadius:8, maxHeight:200, overflowY:'auto' }}>
                {history.map(doc => (
                  <div key={doc.id} style={{
                    padding:'8px 12px', borderBottom:`1px solid ${G.border2}`,
                    display:'flex', justifyContent:'space-between', alignItems:'center',
                  }}>
                    <div style={{ minWidth:0, flex:1 }}>
                      <div style={{ fontSize:12, fontFamily:'monospace', color:G.text, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                        {doc.fisier_nume}
                      </div>
                      <div style={{ fontSize:10, color:G.muted, marginTop:2 }}>
                        {doc.tip_document} · {fmtDate(doc.uploadat_la?.slice(0, 10))} · {(doc.fisier_size_bytes / 1024).toFixed(1)} KB
                        {esteLivrareSeparata(doc) && ' · + PDF-urile în fișiere separate (Descarcă le pune într-o arhivă)'}
                      </div>
                    </div>
                    <div style={{ display:'flex', gap:6, alignItems:'center' }}>
                      <button
                        onClick={() => onDownloadHistory(doc)}
                        style={{ ...S.btnS, padding:'4px 10px', fontSize:11, borderColor:G.blue, color:G.blue }}
                      >
                        ⬇ Descarcă
                      </button>
                      <button
                        onClick={() => {
                          const ce = esteLivrareSeparata(doc)
                            ? 'Excel-ul și toate PDF-urile acestui export (livrat în fișiere separate) vor fi eliminate din Storage, apoi rândul din istoric.'
                            : 'Fișierul va fi eliminat din Storage și din istoric.'
                          if (window.confirm(`Șterge definitiv "${doc.fisier_nume}"?\n\n${ce}`)) {
                            onDeleteHistory(doc)
                          }
                        }}
                        style={{ ...S.btnS, padding:'4px 8px', fontSize:11, borderColor:G.red, color:G.red }}
                        title="Șterge"
                      >
                        🗑
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* INFO */}
          <div style={{ background:G.purple+'11', border:`1px solid ${G.purple}33`, borderRadius:8, padding:12, fontSize:11, color:G.muted, lineHeight:1.6 }}>
            La generare:
            <ul style={{ margin:'6px 0 0 16px', padding:0 }}>
              <li>Se descarcă PDF-urile buletinelor (cu verificarea amprentei) și se face arhiva ZIP</li>
              <li>Arhiva e salvată în Storage (bucket <code style={{ color:G.purple }}>executie-pachete-pdf</code>) și înregistrată cu fotografia surselor</li>
              <li>Dacă buletinele s-au schimbat între timp, exportul se oprește și cere redeschiderea verificării</li>
              <li>Istoric în <code style={{ color:G.purple }}>executie_pachete_documente</code>; arhiva se descarcă la final</li>
            </ul>
          </div>
        </div>

        {/* FOOTER */}
        <div style={{ padding:'14px 24px', borderTop:`1px solid ${G.border}`, display:'flex', justifyContent:'flex-end', alignItems:'center', gap:8, flexWrap:'wrap' }}>
          {!buton.activ && buton.motiv && arhiva && <span style={{ fontSize:12, color:G.muted, marginRight:'auto' }}>{buton.motiv}{arhiva.eroareAmprenta && arhiva.drept?.export === true ? ` (${arhiva.eroareAmprenta})` : ''}</span>}
          <button onClick={onClose} disabled={exporting} style={{...S.btnS, padding:'9px 18px'}}>Anulează</button>
          <button
            onClick={confirma}
            disabled={exporting || !teviCount || !buton.activ}
            style={{
              ...S.btnP, padding:'9px 20px',
              background: buton.incomplet ? G.orange : G.green, color:'#fff',
              opacity: exporting || !teviCount || !buton.activ ? 0.5 : 1,
              cursor: exporting || !teviCount || !buton.activ ? 'not-allowed' : 'pointer',
            }}
          >
            {exporting ? '⏳ Generez...' : buton.incomplet ? '📤 Generează INCOMPLET & Descarcă' : '📤 Generează & Descarcă'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ===========================================================================
// UPLOAD APROBAT MODAL — Sub-faza Y: upload PDF aprobat de Transgaz
// ===========================================================================

function UploadAprobatModal({ pachet, tronson, uploading, history, onUpload, onClose, onDownloadHistory, onDeleteHistory }) {
  const [file, setFile] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef(null)
  const isAprobat = pachet.status === 'aprobat'

  function handleFileSelect(f) {
    if (!f) return
    if (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf') {
      alert('Doar fișiere PDF acceptate')
      return
    }
    if (f.size > 50 * 1024 * 1024) {
      alert('Fișier prea mare (max 50 MB)')
      return
    }
    setFile(f)
  }

  function handleDrop(e) {
    e.preventDefault(); setDragOver(false)
    const f = e.dataTransfer.files[0]
    handleFileSelect(f)
  }

  async function handleConfirm() {
    if (!file) return
    await onUpload(file)
    setFile(null)
  }

  return (
    <div style={{
      position:'fixed', inset:0, background:'rgba(0,0,0,0.6)', zIndex: 1000,
      display:'flex', alignItems:'center', justifyContent:'center', padding: 20,
    }}>
      <div style={{
        background: G.card, border:`1px solid ${G.border}`, borderRadius: 12,
        maxWidth: 640, width:'100%', maxHeight:'90vh', display:'flex', flexDirection:'column',
      }}>
        {/* HEADER */}
        <div style={{ padding:'18px 24px', borderBottom:`1px solid ${G.border}`, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, color: G.green }}>
              ✅ Upload PDF aprobat Transgaz
            </div>
            <div style={{ fontSize: 12, color: G.muted, marginTop: 4, fontFamily:'monospace' }}>
              {pachet.cod_document_full} · Tronson {tronson?.cod || '?'}
            </div>
          </div>
          <button onClick={onClose} style={{...S.btnS, padding:'6px 12px', fontSize: 18}}>×</button>
        </div>

        {/* CONȚINUT */}
        <div style={{ padding:'18px 24px', overflowY:'auto' }}>
          {/* Status curent */}
          <div style={{ background: G.bg, border:`1px solid ${G.border}`, borderRadius: 8, padding: 14, marginBottom: 16 }}>
            <div style={{ fontSize: 12, color: G.muted, marginBottom: 4 }}>Status pachet</div>
            <div style={{ display:'flex', alignItems:'center', gap: 10, flexWrap:'wrap' }}>
              <span style={{
                ...S.badge, padding:'4px 12px', fontSize: 13, fontWeight: 600,
                background: (isAprobat ? G.green : G.muted) + '22',
                color: isAprobat ? G.green : G.muted,
              }}>
                {isAprobat ? '✅ APROBAT' : '📝 DRAFT'}
              </span>
              {isAprobat && pachet.aprobat_la && (
                <span style={{ fontSize: 12, color: G.muted }}>
                  aprobat la {fmtDate(pachet.aprobat_la.slice(0, 10))}
                </span>
              )}
              {isAprobat && pachet.pdf_aprobare_nume && (
                <span style={{ fontSize: 12, color: G.muted, fontFamily:'monospace' }}>
                  · {pachet.pdf_aprobare_nume}
                </span>
              )}
            </div>
          </div>

          {/* DROP ZONE */}
          <div
            onDragOver={e => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            style={{
              border: `2px dashed ${dragOver ? G.green : (file ? G.green : G.border)}`,
              borderRadius: 10, padding: '28px 20px', textAlign:'center', cursor:'pointer',
              background: dragOver ? G.green+'14' : (file ? G.green+'08' : G.bg),
              transition: 'all 0.15s',
              marginBottom: 14,
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              onChange={e => handleFileSelect(e.target.files[0])}
              style={{ display:'none' }}
            />
            {file ? (
              <div>
                <div style={{ fontSize: 32, marginBottom: 8 }}>📄</div>
                <div style={{ fontSize: 14, fontWeight: 600, color: G.green, marginBottom: 4, wordBreak:'break-all' }}>
                  {file.name}
                </div>
                <div style={{ fontSize: 12, color: G.muted }}>
                  {(file.size / 1024).toFixed(1)} KB · gata de upload
                </div>
                <button
                  onClick={e => { e.stopPropagation(); setFile(null) }}
                  style={{...S.btnS, padding:'4px 10px', fontSize: 11, marginTop: 10, borderColor: G.red, color: G.red}}
                >
                  Schimbă fișier
                </button>
              </div>
            ) : (
              <div>
                <div style={{ fontSize: 32, marginBottom: 8, opacity: 0.6 }}>📥</div>
                <div style={{ fontSize: 14, fontWeight: 600, color: G.text, marginBottom: 4 }}>
                  Drag & drop PDF aprobat de Transgaz aici
                </div>
                <div style={{ fontSize: 12, color: G.muted }}>
                  sau click pentru a alege fișierul (max 50 MB)
                </div>
              </div>
            )}
          </div>

          {/* ISTORIC APROBĂRI */}
          {history && history.length > 0 && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: G.muted }}>
                📜 Istoric aprobări ({history.length})
              </div>
              <div style={{ background: G.bg, border:`1px solid ${G.border}`, borderRadius: 8, maxHeight: 200, overflowY:'auto' }}>
                {history.map(doc => (
                  <div key={doc.id} style={{
                    padding:'8px 12px', borderBottom:`1px solid ${G.border2}`,
                    display:'flex', justifyContent:'space-between', alignItems:'center',
                  }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 12, fontFamily:'monospace', color: G.text, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                        {doc.fisier_nume}
                      </div>
                      <div style={{ fontSize: 10, color: G.muted, marginTop: 2 }}>
                        {fmtDate(doc.uploadat_la?.slice(0, 10))} · {(doc.fisier_size_bytes / 1024).toFixed(1)} KB
                      </div>
                    </div>
                    <div style={{ display:'flex', gap: 6, alignItems:'center' }}>
                      <button
                        onClick={() => onDownloadHistory(doc)}
                        style={{...S.btnS, padding:'4px 10px', fontSize: 11, borderColor: G.blue, color: G.blue}}
                      >
                        ⬇ Descarcă
                      </button>
                      <button
                        onClick={() => {
                          if (window.confirm(`Șterge definitiv "${doc.fisier_nume}"?\n\nDacă e ultima aprobare, pachetul revine la status DRAFT.`)) {
                            onDeleteHistory(doc)
                          }
                        }}
                        style={{...S.btnS, padding:'4px 8px', fontSize: 11, borderColor: G.red, color: G.red}}
                        title="Șterge"
                      >
                        🗑
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* INFO */}
          <div style={{ background: G.green+'11', border:`1px solid ${G.green}33`, borderRadius: 8, padding: 12, fontSize: 11, color: G.muted, lineHeight: 1.6 }}>
            La upload:
            <ul style={{ margin:'6px 0 0 16px', padding: 0 }}>
              <li>PDF-ul e salvat în Storage (bucket <code style={{ color: G.green }}>executie-pachete-pdf</code>)</li>
              <li>Pachetul devine <strong style={{ color: G.green }}>APROBAT</strong> → gata de lansare în teren</li>
              <li>Audit log în <code style={{ color: G.green }}>executie_pachete_documente</code></li>
              <li>Istoricul aprobărilor e păstrat (poți avea revizii multiple)</li>
            </ul>
          </div>
        </div>

        {/* FOOTER */}
        <div style={{ padding:'14px 24px', borderTop:`1px solid ${G.border}`, display:'flex', justifyContent:'flex-end', gap: 8 }}>
          <button onClick={onClose} style={{...S.btnS, padding:'9px 18px'}}>Anulează</button>
          <button
            onClick={handleConfirm}
            disabled={!file || uploading}
            style={{
              ...S.btnP, padding:'9px 20px',
              background: G.green, color:'#fff',
              opacity: !file || uploading ? 0.5 : 1,
              cursor: !file || uploading ? 'not-allowed' : 'pointer',
            }}
          >
            {uploading ? '⏳ Upload...' : '✅ Salvează & Marchează aprobat'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ===========================================================================
// EDITOR ROW — un rând din tabel cu render condițional per coloană
// ===========================================================================

// TKT-2026-0388: butonul ⤒ „mută la început” (dezactivat până se aplică 20261215c)
function ButonMutaInceput({ onClick, isFirst, swapping, mutaStare, mare }) {
  const activ = !isFirst && !swapping && mutaStare === 'da'
  const titlu = mutaStare === 'nu' ? 'Mută la început — disponibil după actualizarea bazei de date'
    : mutaStare === 'eroare' ? 'Mută la început — nu s-a putut verifica dacă e disponibil (reîncarcă pagina)'
    : mutaStare == null ? 'Mută la început — se verifică…' : 'Mută rândul la începutul pachetului'
  return (
    <button onClick={onClick} disabled={!activ} title={titlu} aria-label="Mută rândul la început"
      style={{
        background:'transparent', border:`1px solid ${activ ? G.purple : G.border}`, color: activ ? G.purple : G.dim,
        cursor: activ ? 'pointer' : 'not-allowed', borderRadius: mare ? 4 : 3, lineHeight: 1, opacity: activ ? 1 : 0.35,
        ...(mare ? { fontSize: 16, padding:'4px 9px', minWidth: 28, fontWeight: 600 } : { fontSize: 11, padding:'1px 5px' }),
      }}
    >⤒</button>
  )
}

function EditorRow({ row, isEditing, draft, setDraft, onStartEdit, onCommit, onCancel, onKeyDown, onPaste, validation, onValidate, selected, onToggleSelect, onDelete, onTogglePending, onSwapUp, onSwapDown, onMutaInceput, mutaStare, isFirst, isLast, swapping, dirty, registru, folosite, tronsonCod, onPick, ndt, onDeschidePdf, evidentiat }) {
  const rowBg = row.sudura_sant_pending ? G.yellowDim+'44' :
                row.pachet_sudura_sant_id ? G.purpleDim+'44' :
                dirty ? G.yellowDim+'22' : 'transparent'
  // salt din lista lipsurilor (fereastra de export): rândul rămâne conturat
  const contur = evidentiat ? { outline: `2px solid ${G.orange}`, outlineOffset: -2 } : null

  // Separator → 1 colspan large
  if (row.tip_rand === 'separator') {
    return (
      <tr data-izo-rand={row.id} style={{ background: G.surface+'66', borderBottom: `1px solid ${G.border2}`, ...contur }}>
        <td style={{...tdStyle, padding:'6px 8px', textAlign:'center'}}>
          <input type="checkbox" checked={selected} onChange={onToggleSelect} />
        </td>
        <td style={{...tdStyle, padding:'6px 8px', color: G.muted, fontFamily:'monospace', textAlign:'right'}}>{row.poz_in_pachet}</td>
        <td style={{ padding:'6px 8px' }}>
          <span style={{...S.badge, background: G.muted+'22', color: G.muted}}>separator</span>
        </td>
        <td colSpan={COL_DEFS.length - 4} style={{ padding:'6px 14px', textAlign:'center', color: G.muted, fontStyle:'italic', fontSize: 11 }}>
          {isEditing === 'observatii' ? (
            <input
              autoFocus
              value={draft}
              onChange={e => setDraft(e.target.value)}
              onBlur={() => onCommit()}
              onKeyDown={onKeyDown}
              onPaste={onPaste}
              placeholder="— gap fizic în traseu mozaic —"
              style={{...S.input, padding:'4px 8px', fontSize: 11, background: G.bg}}
            />
          ) : (
            <div onClick={() => onStartEdit('observatii')} style={{ cursor:'pointer', padding: 4 }}>
              {row.observatii || '— gap fizic în traseu mozaic —'}
            </div>
          )}
        </td>
        <td style={{...tdStyle, padding:'6px 4px', textAlign:'center'}}>
          <div style={{ display:'flex', justifyContent:'center', gap: 2, alignItems:'center' }}>
            <ButonMutaInceput onClick={onMutaInceput} isFirst={isFirst} swapping={swapping} mutaStare={mutaStare} />
            <button
              onClick={onSwapUp}
              disabled={isFirst || swapping}
              title="Mută rândul sus"
              style={{
                background:'transparent', border:`1px solid ${isFirst ? G.border : G.purple}`,
                color: isFirst ? G.dim : G.purple,
                cursor: (isFirst || swapping) ? 'not-allowed' : 'pointer',
                fontSize: 11, padding:'1px 5px', borderRadius: 3, lineHeight: 1,
                opacity: (isFirst || swapping) ? 0.35 : 1,
              }}
            >↑</button>
            <button
              onClick={onSwapDown}
              disabled={isLast || swapping}
              title="Mută rândul jos"
              style={{
                background:'transparent', border:`1px solid ${isLast ? G.border : G.purple}`,
                color: isLast ? G.dim : G.purple,
                cursor: (isLast || swapping) ? 'not-allowed' : 'pointer',
                fontSize: 11, padding:'1px 5px', borderRadius: 3, lineHeight: 1,
                opacity: (isLast || swapping) ? 0.35 : 1,
              }}
            >↓</button>
            <button
              onClick={onDelete}
              title="Șterge rând"
              style={{ background:'transparent', border:'none', color: G.red, cursor:'pointer', fontSize: 14, padding: 2 }}
            >🗑</button>
          </div>
        </td>
      </tr>
    )
  }

  return (
    <tr data-izo-rand={row.id} style={{ background: rowBg, borderBottom: `1px solid ${G.border2}`, ...contur }}>
      {COL_DEFS.map(col => (
        <Cell
          key={col.key}
          row={row}
          col={col}
          ndt={ndt}
          onDeschidePdf={onDeschidePdf}
          isEditing={isEditing === col.key}
          draft={draft}
          setDraft={setDraft}
          onStartEdit={() => onStartEdit(col.key)}
          onCommit={onCommit}
          onCancel={onCancel}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          validation={validation}
          onValidate={(val) => col.validate && onValidate(col.key, val)}
          registru={col.key === 'serie_unica' ? registru : null}
          folosite={folosite}
          tronsonCod={tronsonCod}
          onPick={onPick}
          selected={selected}
          onToggleSelect={onToggleSelect}
          onDelete={onDelete}
          onTogglePending={onTogglePending}
          onSwapUp={onSwapUp}
          onSwapDown={onSwapDown}
          onMutaInceput={onMutaInceput}
          mutaStare={mutaStare}
          isFirst={isFirst}
          isLast={isLast}
          swapping={swapping}
        />
      ))}
    </tr>
  )
}

// ===========================================================================
// CELL — celula individuală cu render condițional editare
// ===========================================================================

function Cell({ row, col, isEditing, draft, setDraft, onStartEdit, onCommit, onCancel, onKeyDown, onPaste, validation, onValidate, selected, onToggleSelect, onDelete, onTogglePending, onSwapUp, onSwapDown, onMutaInceput, mutaStare, isFirst, isLast, swapping, registru, folosite, tronsonCod, onPick, ndt, onDeschidePdf }) {
  const vKey = `${row.id}:${col.key}`
  const vState = validation[vKey]
  const allowed = EDITABLE_FIELDS[row.tip_rand]
  const isEditableField = col.edit && allowed?.has(col.key)

  // Celula _select
  if (col.key === '_select') {
    return (
      <td style={{...tdStyle, padding:'6px 8px', textAlign:'center', width: col.width}}>
        <input type="checkbox" checked={selected} onChange={onToggleSelect} />
      </td>
    )
  }

  // Celula poz_in_pachet
  if (col.key === 'poz_in_pachet') {
    return (
      <td style={{...tdStyle, padding:'6px 8px', textAlign:'right', color: G.muted, fontFamily:'monospace', fontSize: 11, width: col.width}}>
        {row.poz_in_pachet}
      </td>
    )
  }

  // Celula tip_rand (badge readonly)
  if (col.key === 'tip_rand') {
    const c = TIP_RAND_COLORS[row.tip_rand] || G.muted
    return (
      <td style={{ padding:'6px 8px', width: col.width }}>
        <span style={{...S.badge, background: c+'22', color: c, fontSize: 10}}>
          {row.tip_rand}
        </span>
        {row.sudura_sant_pending && (
          <span
            onClick={onTogglePending}
            title="Click pentru a anula pending"
            style={{...S.badge, background: G.orange+'33', color: G.orange, fontSize: 10, marginLeft: 4, cursor:'pointer'}}
          >
            🚧 șanț
          </span>
        )}
        {row.sudura_refacuta && (
          <span style={{...S.badge, background: G.red+'33', color: G.red, fontSize: 10, marginLeft: 4}}>R</span>
        )}
      </td>
    )
  }

  // Celula POZ KM: preview și editare
  if (col.key === '_poz_km' && !isEditing) {
    return (
      <td onClick={isEditableField ? () => onStartEdit(col.key) : undefined}
        title={row.tip_rand !== 'separator' && row.poz_km_manual_m != null ? 'Km scris de mână — rândurile următoare continuă de aici. Șterge valoarea ca să revină la calculul automat.' : undefined}
        style={{...tdStyle, padding:'6px 8px', textAlign:'right', color: row.tip_rand !== 'separator' && row.poz_km_manual_m != null ? G.orange : G.muted, fontFamily:'monospace', fontSize: 11, width: col.width, cursor: isEditableField ? 'pointer' : 'default'}}>
        {row.tip_rand !== 'separator' && row.poz_km_manual_m != null && '✎ '}{fmtKm(row._poz_km)}
      </td>
    )
  }

  // Celula _actions (swap up/down + pending toggle + delete)
  if (col.key === '_actions') {
    return (
      <td style={{...tdStyle, padding:'6px 4px', textAlign:'center', width: col.width}}>
        <div style={{ display:'flex', justifyContent:'center', gap: 5, alignItems:'center' }}>
          <ButonMutaInceput onClick={onMutaInceput} isFirst={isFirst} swapping={swapping} mutaStare={mutaStare} mare />
          <button
            onClick={onSwapUp}
            disabled={isFirst || swapping}
            title="Mută rândul sus"
            style={{
              background:'transparent', border:`1px solid ${isFirst ? G.border : G.purple}`,
              color: isFirst ? G.dim : G.purple,
              cursor: (isFirst || swapping) ? 'not-allowed' : 'pointer',
              fontSize: 16, padding:'4px 9px', borderRadius: 4, lineHeight: 1,
              opacity: (isFirst || swapping) ? 0.35 : 1,
              minWidth: 28, fontWeight: 600,
            }}
          >↑</button>
          <button
            onClick={onSwapDown}
            disabled={isLast || swapping}
            title="Mută rândul jos"
            style={{
              background:'transparent', border:`1px solid ${isLast ? G.border : G.purple}`,
              color: isLast ? G.dim : G.purple,
              cursor: (isLast || swapping) ? 'not-allowed' : 'pointer',
              fontSize: 16, padding:'4px 9px', borderRadius: 4, lineHeight: 1,
              opacity: (isLast || swapping) ? 0.35 : 1,
              minWidth: 28, fontWeight: 600,
            }}
          >↓</button>
          {(row.tip_rand === 'teava' || row.tip_rand === 'curba') && (
            <button
              onClick={onTogglePending}
              title={row.sudura_sant_pending ? 'Anulează pending șanț' : 'Marchează pending șanț'}
              style={{
                background:'transparent', border:`1px solid ${row.sudura_sant_pending ? G.orange : G.border}`,
                color: row.sudura_sant_pending ? G.orange : G.muted,
                cursor:'pointer', fontSize: 18, padding:'3px 8px', borderRadius: 4, lineHeight: 1,
              }}
            >🚧</button>
          )}
          <button
            onClick={onDelete}
            title="Șterge rând"
            style={{ background:'transparent', border:'none', color: G.red, cursor:'pointer', fontSize: 20, padding: '3px 5px', lineHeight: 1 }}
          >🗑</button>
        </div>
      </td>
    )
  }

  // Celule data readonly (rând non-editabil pe acest câmp)
  if (!isEditableField) {
    return (
      <td style={{...tdStyle, padding:'6px 8px', color: G.dim, fontStyle:'italic', width: col.width}}>
        {row[col.key] || '—'}
      </td>
    )
  }

  // ────── Celulă editabilă ──────
  const value = row[col.key]
  const displayValue = value == null || value === '' ? '' : String(value)

  // Render specific pentru sudură cu R + PM warning
  const isSuduraCell = col.key === 'sudura_cod'
  const showR = isSuduraCell && row.sudura_refacuta
  // PM / PA-UT / UT: cu arhiva de buletine citită și metodele setate, culoarea = metodă obligatorie fără buletin acceptat
  // (textul vechi nu mai ține loc de buletin); altfel regula de până acum (text gol lângă o sudură)
  const metodaNdt = METODA_CAMP[col.key]
  const stareNdt = metodaNdt ? ndt?.stari?.[col.key] : null
  const isPMWarning = metodaNdt && ndt?.oblig
    ? !!row.sudura_cod && !row.sudura_sant_pending && !ndt.eliminata && ndt.oblig.has(metodaNdt) && stareNdt?.stare !== 'acceptat'
    : (col.key === 'pm_cod' || col.key === 'pa_ut_cod') && row.sudura_cod && !row[col.key] && !row.sudura_sant_pending
  const isPendingPM = (col.key === 'pm_cod' || col.key === 'pa_ut_cod' || col.key === 'sudura_cod') && row.sudura_sant_pending

  // valoarea din arhivă (buletin confirmat): afișată, cu legătură la PDF, needitabilă aici
  if (metodaNdt && ndt?.val?.sursa?.[col.key] === 'arhiva') {
    const rau = stareNdt && stareNdt.stare !== 'acceptat'
    return (
      <td style={{ padding:'6px 8px', width: col.width, fontFamily:'monospace', fontSize: 11, whiteSpace:'nowrap',
        color: rau ? G.red : G.green, background: rau ? G.redDim+'44' : (isPMWarning ? G.yellowDim+'66' : 'transparent') }}
        title={rau ? `Din arhivă: ultimul rezultat ${metodaNdt} nu e „acceptat” (${stareNdt.stare})` : `Din arhiva de buletine (${metodaNdt}, confirmat)`}>
        {ndt.val[col.key]}
        {stareNdt?.pdf && onDeschidePdf && (
          <button onClick={() => onDeschidePdf(stareNdt.pdf)} title="Deschide PDF-ul buletinului"
            style={{ background:'transparent', border:'none', cursor:'pointer', padding:'0 0 0 4px', fontSize: 11 }}>📄</button>
        )}
      </td>
    )
  }

  if (isEditing) {
    const borderColor = vState && vState.ok === false ? G.red : G.purple
    return (
      <td style={{ padding: 2, width: col.width, position:'relative' }}>
        <input
          autoFocus
          type={col.edit === 'number' ? 'number' : 'text'}
          step={col.edit === 'number' ? '0.01' : undefined}
          value={draft}
          onChange={e => {
            setDraft(e.target.value)
            if (col.validate) onValidate(e.target.value)
          }}
          onBlur={() => onCommit()}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          style={{
            width:'100%', padding:'5px 6px', background: G.bg, color: G.text,
            border:`2px solid ${borderColor}`, borderRadius: 4, outline:'none',
            fontSize: 12, fontFamily: col.mono ? 'monospace' : 'inherit',
            textAlign: col.align || 'left',
          }}
        />
        {registru && registru.length > 0 && (
          <RegistruSugestii registru={registru} folosite={folosite} draft={draft} rowId={row.id} tronsonCod={tronsonCod} onPick={onPick} />
        )}
        {vState && vState.ok === false && (
          <div style={{
            position:'absolute', top:'100%', left:0, marginTop: 2, zIndex: 20,
            background: G.red, color:'#fff', padding:'4px 8px', borderRadius: 4,
            fontSize: 11, whiteSpace:'nowrap', boxShadow:'0 4px 12px rgba(0,0,0,.4)',
          }}>
            ⚠ {vState.msg}
          </div>
        )}
      </td>
    )
  }

  // Celulă display (click → edit)
  const cellColor = isPendingPM ? G.orange : isPMWarning ? G.yellow : (col.mono ? G.text : G.text)
  const cellBg = isPMWarning ? G.yellowDim+'66' : (vState && vState.ok === false ? G.redDim+'44' : 'transparent')

  return (
    <td
      onClick={onStartEdit}
      style={{
        padding:'6px 8px', cursor:'cell', width: col.width,
        fontFamily: col.mono ? 'monospace' : 'inherit', fontSize: 12,
        color: cellColor, background: cellBg,
        textAlign: col.align || 'left',
        position:'relative',
      }}
      title={vState && vState.ok === false ? `⚠ ${vState.msg}` : (isPMWarning ? (metodaNdt && ndt?.oblig ? `Lipsește buletinul ${metodaNdt} acceptat în arhivă (metodă obligatorie)` : `${col.label} lipsește deși SUDURA e populat`) : '')}
    >
      {isPendingPM && !displayValue ? (
        <span style={{ color: G.orange, fontStyle:'italic' }}>pending</span>
      ) : displayValue || <span style={{ color: G.dim }}>—</span>}
      {showR && <span style={{ color: G.red, fontWeight: 700, marginLeft: 4 }}>R</span>}
      {col.key === 'dimensiune' && row.unghi_curba && (
        <span style={{ color: G.orange, marginLeft: 4, fontSize: 10 }}>· {row.unghi_curba}</span>
      )}
      {vState && vState.ok === false && (
        <span style={{ position:'absolute', top: 2, right: 2, color: G.red, fontSize: 11 }}>⚠</span>
      )}
    </td>
  )
}

// ===========================================================================
// SUGESTII DIN REGISTRU — bucățile pe_tronson ale tronsonului pachetului (doar citire)
// ===========================================================================

function RegistruSugestii({ registru, folosite, draft, rowId, tronsonCod, onPick }) {
  const lista = sugestiiRegistru(registru, folosite, draft, rowId)
  const vizibile = lista.slice(0, 40)
  return (
    <div style={{
      position:'absolute', top:'100%', left:0, marginTop: 2, zIndex: 30, width: 440, maxHeight: 280, overflowY:'auto',
      background: G.card, border:`1px solid ${G.purple}`, borderRadius: 6, boxShadow:'0 6px 18px rgba(0,0,0,.45)',
    }}>
      <div style={{ padding:'5px 8px', fontSize: 10, color: G.muted, borderBottom:`1px solid ${G.border2}`, position:'sticky', top: 0, background: G.card }}>
        Din registru · pe tronsonul {tronsonCod || '—'} · {lista.length} {lista.length === 1 ? 'bucată' : 'bucăți'}
        {lista.length > vizibile.length ? ` (primele ${vizibile.length} — scrie din serie ca să restrângi)` : ''}
        {folosite === null && (
          <div style={{ color: G.orange, marginTop: 2 }}>⚠ Nu am putut verifica seriile folosite deja în alte pachete — verifică manual</div>
        )}
      </div>
      {vizibile.length === 0 && (
        <div style={{ padding: 8, fontSize: 11, color: G.dim, fontStyle:'italic' }}>Nicio bucată pe tronson cu seria asta</div>
      )}
      {vizibile.map(({ b, alte }) => (
        <div
          key={b.id}
          onMouseDown={e => { e.preventDefault(); onPick(b) }}
          title={alte.length ? `Deja folosită în: ${alte.map(a => a.cod || '?').join(', ')}` : 'Completează rândul din registru'}
          style={{
            padding:'5px 8px', cursor:'pointer', fontSize: 11, display:'flex', gap: 8, alignItems:'baseline',
            borderBottom:`1px solid ${G.border2}`, opacity: alte.length ? 0.55 : 1,
          }}
          onMouseEnter={e => { e.currentTarget.style.background = G.purple + '22' }}
          onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}
        >
          <span style={{ fontFamily:'monospace', fontWeight: 600, color: G.text, minWidth: 96 }}>{b.serie}</span>
          <span style={{ fontFamily:'monospace', color: G.muted }}>{b.sarja || '—'}</span>
          <span style={{ color: G.muted }}>
            {b.tip_cod === 'curba'
              ? (b.unghi_curba != null ? `${Number(b.unghi_curba)}°` : '?°')
              : (b.lungime_mm != null ? `${(Number(b.lungime_mm) / 1000).toFixed(2)} m` : '? m')}
            {b.perete_mm != null ? ` · ${Number(b.perete_mm)} mm` : ''}
          </span>
          {alte.length > 0 && (
            <span style={{ marginLeft:'auto', color: G.orange, fontSize: 10, whiteSpace:'nowrap' }}>
              deja în {alte[0].cod || '?'}{alte.length > 1 ? ` +${alte.length - 1}` : ''}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

// ===========================================================================
// MODAL: Creare pachet nou (NEATINS din Faza 1)
// ===========================================================================

function NoPachetModal({ tronson, proiectId, onClose, onSuccess, onError }) {
  // TKT-2026-0401: km start NU mai e începutul tronsonului pentru fiecare pachet (pachetele se suprapuneau), ci sfârșitul
  // pachetului precedent de pe tronson (propunere); omul îl poate scrie (porțiune sărită: subtraversare, foraj…).
  const [form, setForm] = useState({
    revizie: 0,
    km_start: '',
    data_lansare: new Date().toISOString().slice(0, 10),
    observatii: '',
    parent_pachet_id: '',
  })
  const [saving, setSaving] = useState(false)
  const [propunere, setPropunere] = useState(null)   // null = se citește
  const [eroareCitire, setEroareCitire] = useState(null)
  const kmAtins = useRef(false)                       // omul a scris în câmp: propunerea sosită după aceea nu-l mai rescrie
  useEffect(() => {
    let viu = true
    citestePacheteTronson(supabase, tronson.id)
      .then(lista => {
        if (!viu) return
        const pr = propuneKmStart({ pachete: lista, tronson })
        setPropunere(pr)
        if (!kmAtins.current && pr.valoare != null) setForm(f => ({ ...f, km_start: kmText(pr.valoare) }))
      }, e => { if (viu) setEroareCitire(e?.message || String(e)) })
    return () => { viu = false }
  }, [tronson.id]) // eslint-disable-line
  const kmCitit = citesteKmStart(form.km_start, tronson)

  async function save() {
    if (kmCitit.eroare) { onError(kmCitit.eroare); return }
    setSaving(true)
    const payload = {
      proiect_id: proiectId,
      tronson_id: tronson.id,
      revizie: Number(form.revizie) || 0,
      km_start_m: kmCitit.valoare,
      data_lansare: form.data_lansare || null,
      observatii: form.observatii || null,
      parent_pachet_id: form.parent_pachet_id || null,
    }
    const { data, error } = await supabase
      .from('executie_pachete_lansare')
      .insert(payload)
      .select()
      .single()
    setSaving(false)
    if (error) {
      onError('Eroare creare pachet: ' + error.message)
      return
    }
    onSuccess(data)
  }

  return (
    <ModalShell onClose={onClose}>
      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 16 }}>
        + Pachet nou pe <span style={{ color: G.purple }}>{tronson.cod}</span>
      </div>
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap: 12, marginBottom: 16 }}>
        <Field label="Revizie">
          <input
            type="number" min={0} value={form.revizie}
            onChange={e => setForm({...form, revizie: e.target.value})}
            style={S.input}
          />
        </Field>
        <Field label="Km start — ex: 0+936 sau 936">
          <input
            value={form.km_start}
            onChange={e => { kmAtins.current = true; setForm({...form, km_start: e.target.value}) }}
            placeholder={propunere?.valoare != null ? kmText(propunere.valoare) : 'ex: 0+936'}
            style={{...S.input, fontFamily:'monospace'}}
          />
          {kmCitit.eroare && <div style={{ fontSize: 11, color: G.red, marginTop: 4 }}>{kmCitit.eroare}</div>}
          {kmCitit.avertisment && <div style={{ fontSize: 11, color: G.yellow, marginTop: 4 }}>⚠ {kmCitit.avertisment}</div>}
        </Field>
        <Field label="Data lansare">
          <input
            type="date" value={form.data_lansare}
            onChange={e => setForm({...form, data_lansare: e.target.value})}
            style={S.input}
          />
        </Field>
        <Field label="Cod document (auto)">
          <input
            disabled
            value="generat automat după save"
            style={{ ...S.input, opacity: 0.5, cursor:'not-allowed', fontStyle:'italic' }}
          />
        </Field>
      </div>
      <Field label="Observații">
        <textarea
          value={form.observatii}
          onChange={e => setForm({...form, observatii: e.target.value})}
          rows={3}
          placeholder="ex: completare segment km 0+936 — 1+177 + 2 curbe CIC..."
          style={{...S.input, resize:'vertical', fontFamily:'inherit'}}
        />
      </Field>
      <div style={{ marginTop: 12, padding: '8px 12px', background: G.purpleDim, borderRadius: 8, fontSize: 12, color: G.muted }}>
        {eroareCitire ? <span style={{ color: G.red }}>Pachetele tronsonului nu s-au putut citi ({eroareCitire}): nu pot propune km start, scrie-l tu.</span>
          : !propunere ? 'Caut pachetul precedent de pe tronson…'
          : <>
              {textPropunere(propunere)}
              {propunere.valoare != null && kmCitit.valoare !== propunere.valoare && (
                <button onClick={() => setForm(f => ({ ...f, km_start: kmText(propunere.valoare) }))}
                  style={{ ...S.btnS, padding: '2px 10px', fontSize: 11, marginLeft: 8 }}>Folosește propunerea</button>
              )}
            </>}
        <div style={{ color: G.dim, marginTop: 4 }}>Dacă între pachete s-a sărit o porțiune (subtraversare, foraj etc.), scrie km-ul real de unde începe pachetul. Km-ul rămâne provizoriu până la ridicarea topo.</div>
      </div>
      <div style={{ display:'flex', gap: 8, justifyContent:'flex-end', marginTop: 20 }}>
        <button style={S.btnS} onClick={onClose} disabled={saving}>Anulează</button>
        <button style={S.btnP} onClick={save} disabled={saving || !!kmCitit.eroare || (!propunere && !eroareCitire && !kmAtins.current)}>
          {saving ? 'Salvez...' : 'Crează pachet'}
        </button>
      </div>
      <div style={{ marginTop: 16, padding: '10px 12px', background: G.purpleDim, borderRadius: 8, fontSize: 12, color: G.muted }}>
        ℹ După creare se deschide automat editorul. Adaugă rândurile din toolbar sau așteaptă Faza B pentru import Excel.
      </div>
    </ModalShell>
  )
}

// ===========================================================================
// UTILITARE UI
// ===========================================================================

function Field({ label, children }) {
  return (
    <div>
      <label style={{ display:'block', fontSize: 11, color: G.muted, fontWeight: 600, textTransform:'uppercase', letterSpacing:'.3px', marginBottom: 6 }}>
        {label}
      </label>
      {children}
    </div>
  )
}

function ModalShell({ onClose, children, maxWidth = 720 }) {
  return (
    <div
      onClick={onClose}
      style={{
        position:'fixed', inset: 0, background:'rgba(0,0,0,.65)',
        display:'flex', alignItems:'center', justifyContent:'center',
        padding: 20, zIndex: 9000,
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          background: G.card, borderRadius: 12, border: `1px solid ${G.border}`,
          padding: 24, maxWidth, width:'100%', maxHeight:'90vh', overflow:'auto',
          boxShadow:'0 20px 60px rgba(0,0,0,.6)',
        }}
      >
        {children}
      </div>
    </div>
  )
}
