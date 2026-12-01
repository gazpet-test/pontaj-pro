// ═══════════════════════════════════════════════════════════════════════════
// IzoCoordonateClase.jsx — Izometrie → „📍 Coordonate & clase” (PR4, docs/izometrie/BULETINE_NDT_SPEC.md §15, §16, §21 R6 / R8, §22)
// Pe tronson: coordonatele active ale sudurilor, încărcările (fișierul „cod X Y Z” al MP-ului sau lipit), verificările din §16 afișate
// ÎNAINTE de confirmare (coduri nesigure, dubluri, suduri din fișier fără pachet, suduri din pachete fără coordonate, distanța dintre vecini
// față de lungimea elementului — AVERTISMENT, nu blocaj), confirmarea cu lista EXACTĂ a înlocuirilor (CAS pe versiune) și anularea cu lista
// sudurilor rămase fără poziție. Clasele de locație: intervale km de–până → clasă, introduse de mână sau lipite (3 coloane), FĂRĂ AI.
// Toate scrierile prin fn_sud_coord_* / fn_sud_clase_* (20270116a), care verifică dreptul în corp; ecranul doar ascunde butoanele.
// Logica: src/izoCoordonateClaseLogica.js (+ src/lib/izoCoordonate.js). Fișierul și tabelul lipit sunt DATE.
// ═══════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './lib/supabase.js'
import { paginareKeyset } from './hrDeciziiUtil.js'
import { sha256Hex, fmtMoment } from './izoBuletineNdtLogica.js'
import {
  BUCKET_SUD_DOC, ETICHETA_STARE, caleDocSud, valideazaFisierText, decodeazaText, mapeazaEroareSud, citesteDrepturiSud,
  analizeazaCoordonate, rezolvaCoordonate, rezumatIncarcare, optiuniRand, decizieImplicita, codServerDinCheie, codAfisat,
  pregatesteConfirmareCoord, intervalGol, parseazaTabelClase, valideazaIntervale, acoperireSuduri, textFisierClase, citesteFisierClase,
  fmtKm, kmTextInMm,
} from './izoCoordonateClaseLogica.js'
import { lantSuduri } from './lib/izoCoordonate.js'
import { tronsonNrDinCod, cheieDinServer } from './izoBuletineNdtLogica.js'

const G = {
  bg:'#0D1117', card:'#161B22', surface:'#161B22', text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681', border:'#30363D', border2:'#21262D',
  green:'#2EA043', orange:'#F0883E', red:'#F85149', yellow:'#D29922', blue:'#58A6FF', purple:'#A371F7', gray:'#484F58',
}
const S = {
  card: { background:G.card, borderRadius:12, border:`1px solid ${G.border}`, padding:'14px 16px' },
  input: { background:G.bg, border:`1px solid ${G.border}`, borderRadius:8, padding:'8px 10px', color:G.text, fontSize:13, outline:'none', fontFamily:'inherit' },
  cell: { background:'transparent', border:`1px solid ${G.border2}`, borderRadius:4, padding:'3px 5px', color:G.text, fontSize:12, outline:'none', fontFamily:'inherit', width:'100%' },
  btnP: { padding:'8px 14px', background:G.purple, color:'#fff', border:'none', borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:600, fontFamily:'inherit' },
  btnS: { padding:'8px 14px', background:G.surface, color:G.text, border:`1px solid ${G.border}`, borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:500, fontFamily:'inherit' },
  btnM: { padding:'3px 8px', background:G.surface, color:G.text, border:`1px solid ${G.border}`, borderRadius:6, cursor:'pointer', fontSize:11, fontFamily:'inherit' },
  btnR: { padding:'8px 14px', background:'transparent', color:G.red, border:`1px solid ${G.red}66`, borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:600, fontFamily:'inherit' },
  th: { padding:'7px 8px', textAlign:'left', fontSize:11, fontWeight:700, textTransform:'uppercase', letterSpacing:'.4px', color:G.muted, background:G.card, position:'sticky', top:0 },
  td: { padding:'5px 8px', fontSize:12, color:G.text, borderTop:`1px solid ${G.border2}`, verticalAlign:'top' },
  badge: { display:'inline-block', padding:'2px 8px', borderRadius:6, fontSize:11, fontWeight:600 },
}
const CULOARE_STARE = { ciorna: G.yellow, confirmat: G.green, anulat: G.gray }
const BUCATA_IDS = 200
const AFISARE_MAX = 500
const COL_INCARCARE = 'id, proiect_id, tronson_id, fisier_path, fisier_nume, fisier_sha256, nr_randuri, rezumat, stare, versiune, incarcat_de, incarcat_la, confirmat_de, confirmat_la, anulat_de, anulat_la, anulat_motiv'
const COL_SURSA = 'id, proiect_id, tronson_id, fisier_path, fisier_nume, fisier_sha256, stare, versiune, incarcat_de, incarcat_la, confirmat_de, confirmat_la, anulat_de, anulat_la, anulat_motiv'
const COL_COORD = 'id, incarcare_id, linie, cod_raw, cod, cheie, cod_corectat, x, y, z, stare'

const Badge = ({ c, children }) => <span style={{ ...S.badge, background: c + '22', color: c }}>{children}</span>
const Mesaj = ({ c = G.red, children }) => children ? <div style={{ fontSize:12, color:c, marginTop:6, lineHeight:1.5 }}>{children}</div> : null
const nr3 = v => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('ro-RO', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : String(v ?? '—'))
const lista = (l, max = 30) => (l.length > max ? `${l.slice(0, max).join(', ')} … (+${l.length - max})` : l.join(', '))

// citire paginată (L23): keyset pe id până la pagina goală; `viu()` oprește bucla când ecranul a trecut la altă entitate (L24)
const tot = (construieste, viu) => paginareKeyset((ultim, pas) => {
  viu()
  let q = construieste().order('id').limit(pas)
  if (ultim != null) q = q.gt('id', ultim)
  return q
})
async function totPeBucati(ids, construieste, viu) {
  const out = []
  for (let i = 0; i < ids.length; i += BUCATA_IDS) {
    const parte = await tot(() => construieste(ids.slice(i, i + BUCATA_IDS)), viu)
    for (const x of parte) out.push(x)
  }
  return out
}
// fișierul text → bucket (upsert interzis de politici: cale nouă la fiecare urcare)
async function urcaText(proiectId, tronsonId, tip, octeti, contentType) {
  const path = caleDocSud(proiectId, tronsonId, tip, crypto.randomUUID(), 'txt')
  const up = await supabase.storage.from(BUCKET_SUD_DOC).upload(path, new Blob([octeti], { type: contentType }), { contentType, upsert: false })
  if (up.error) throw new Error(`Fișierul nu s-a putut urca: ${up.error.message}`)
  return path
}

export default function IzoCoordonateClase({ proiectId, tronsoane, initialTronsonId, onGarda }) {
  const [tronsonId, setTronsonId] = useState(initialTronsonId || tronsoane?.[0]?.id || null)
  const [date, setDate] = useState(null)         // { tronsonId, incarcari, active, surse, intervale, eliminate }
  const [ctx, setCtx] = useState(null)           // { tronsonId, pachete, tevi } | { tronsonId, eroare } — lanțul de suduri pentru verificări
  const [eroare, setEroare] = useState(null)
  const [loading, setLoading] = useState(false)
  const [drept, setDrept] = useState({ scriere: false, clase: false, eroare: null, citit: false })
  const [nume, setNume] = useState({})
  const [panou, setPanou] = useState(null)       // 'coord' | 'clase' | null
  const [deschis, setDeschis] = useState(null)   // id-ul încărcării de coordonate deschise
  const [filtru, setFiltru] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [toast, setToast] = useState(null)
  const gen = useRef(0), genCtx = useRef(0)
  const tronson = useMemo(() => (tronsoane || []).find(t => t.id === tronsonId) || null, [tronsoane, tronsonId])
  const reincarca = () => setReloadKey(k => k + 1)
  const anunta = (msg, c = G.green) => { setToast({ msg, c }); setTimeout(() => setToast(null), 5000) }

  // garda la schimbarea vederii din comutatorul Izometrie (ca la NDT): un panou deschis (încărcare / clase) = lucru nesalvat → confirmare
  const panouRef = useRef(null)
  panouRef.current = panou
  const poatePleca = () => !panouRef.current || window.confirm('Panoul deschis (încărcare / clase) se închide; ce n-ai salvat se pierde. Pleci din ecran?')
  useEffect(() => { if (!onGarda) return; onGarda(poatePleca); return () => onGarda(null) }, [onGarda])

  useEffect(() => { if (!tronsonId && tronsoane?.length) setTronsonId(tronsoane[0].id) }, [tronsoane, tronsonId])
  // alt tronson / proiect: panourile se închid (rezultatele vechi nu se aplică pe tronsonul nou, L24)
  useEffect(() => { setPanou(null); setDeschis(null); setFiltru('') }, [tronsonId, proiectId])

  // dreptul (R9: aceleași funcții ca serverul); eroare ≠ „n-ai drept” (L18)
  useEffect(() => {
    if (!proiectId) return
    let viu = true
    setDrept({ scriere: false, clase: false, eroare: null, citit: false })
    citesteDrepturiSud(supabase, proiectId)
      .then(d => { if (viu) setDrept({ ...d, citit: true }) })
      .catch(e => { if (viu) setDrept({ scriere: false, clase: false, eroare: e?.message || String(e), citit: true }) })
    return () => { viu = false }
  }, [proiectId])

  // datele tronsonului: încărcările, pozițiile active, sursele de clase + intervalele sursei vii, sudurile eliminate (R4)
  useEffect(() => {
    if (!proiectId || !tronsonId) return
    const g = ++gen.current
    const viu = () => { if (g !== gen.current) throw new Error('citire anulată') }
    setLoading(true); setEroare(null)
    ;(async () => {
      try {
        const [incarcari, active, surse, elim] = await Promise.all([
          tot(() => supabase.from('sud_coordonate_incarcari').select(COL_INCARCARE).eq('tronson_id', tronsonId), viu),
          tot(() => supabase.from('sud_coordonate').select(COL_COORD).eq('tronson_id', tronsonId).eq('stare', 'activ'), viu),
          tot(() => supabase.from('sud_clase_surse').select(COL_SURSA).eq('tronson_id', tronsonId), viu),
          tot(() => supabase.from('sud_suduri_eliminate').select('id, cheie, activ').eq('tronson_id', tronsonId).eq('activ', true), viu),
        ])
        const vie = surse.find(s => s.stare !== 'anulat') || null
        const intervale = vie ? await tot(() => supabase.from('sud_clase_interval').select('id, sursa_id, ordine, km_de, km_pana, clasa, anulat').eq('sursa_id', vie.id), viu) : []
        if (g !== gen.current) return
        setDate({ tronsonId, incarcari, active, surse, sursaVie: vie, intervale: intervale.filter(i => !i.anulat).sort((a, b) => a.ordine - b.ordine), eliminate: elim.map(e => e.cheie) })
        const ids = [...new Set([...incarcari, ...surse].flatMap(b => [b.incarcat_de, b.confirmat_de, b.anulat_de]).filter(Boolean))]
        if (ids.length) {
          const pr = await totPeBucati(ids, b => supabase.from('profiles').select('id, name').in('id', b), viu).catch(() => null)
          if (g === gen.current) setNume(pr ? Object.fromEntries(pr.map(p => [p.id, p.name])) : { _eroare: true })
        }
      } catch (e) {
        if (g !== gen.current) return
        setDate(null); setEroare(e?.message || String(e))
      } finally {
        if (g === gen.current) setLoading(false)
      }
    })()
    return () => { gen.current++ }
  }, [proiectId, tronsonId, reloadKey])

  // pachetele tronsonului + rândurile lor (lanțul de suduri pentru verificări și acoperirea claselor); eroare = „neverificat”, nu „curat” (L18)
  useEffect(() => {
    if (!tronsonId) return
    const g = ++genCtx.current
    const viu = () => { if (g !== genCtx.current) throw new Error('citire anulată') }
    setCtx(null)
    ;(async () => {
      try {
        const pachete = await tot(() => supabase.from('executie_pachete_lansare').select('id, cod_document_full, revizie, km_start_m').eq('tronson_id', tronsonId), viu)
        const tevi = await totPeBucati(pachete.map(p => p.id), b => supabase.from('executie_tevi').select('*').in('pachet_id', b), viu)
        if (g === genCtx.current) setCtx({ tronsonId, pachete, tevi })
      } catch (e) { if (g === genCtx.current) setCtx({ tronsonId, eroare: e?.message || String(e) }) }
    })()
    return () => { genCtx.current++ }
  }, [tronsonId, reloadKey])

  const dateT = date && date.tronsonId === tronsonId ? date : null
  const ctxT = ctx && ctx.tronsonId === tronsonId ? ctx : null
  const numeOm = id => !id ? '—' : nume[id] || (nume._eroare ? 'nume indisponibil' : '…')
  // lanțul de suduri al tronsonului (pentru acoperirea claselor și „fără coordonate”)
  const suduri = useMemo(() => {
    if (!ctxT || ctxT.eroare || !tronson) return null
    const tNr = tronsonNrDinCod(tronson.cod)
    if (tNr === null) return null
    const pe = new Map()
    for (const t of ctxT.tevi) { if (!pe.has(t.pachet_id)) pe.set(t.pachet_id, []); pe.get(t.pachet_id).push(t) }
    const elim = (dateT?.eliminate || []).map(cheieDinServer).filter(Boolean)
    return lantSuduri(ctxT.pachete.map(p => ({ ...p, tronson: tNr, tevi: pe.get(p.id) || [] })), { eliminate: elim }).suduri.filter(s => s.tronson === tNr)
  }, [ctxT, tronson, dateT])
  const faraCoord = useMemo(() => {
    if (!suduri || !dateT) return null
    const act = new Set(dateT.active.map(a => cheieDinServer(a.cheie)))
    return suduri.filter(s => !act.has(s.cheie)).length
  }, [suduri, dateT])
  const incarcareDeschisa = dateT?.incarcari.find(i => i.id === deschis) || null
  const ciornaCoord = dateT?.incarcari.find(i => i.stare === 'ciorna') || null

  if (!tronsoane?.length) return <div style={S.card}>Proiectul nu are tronsoane.</div>

  const faraDrept = txt => drept.eroare
    ? <span style={{ fontSize:12, color:G.red }}>Dreptul nu s-a putut verifica: {drept.eroare}</span>
    : drept.citit ? <span style={{ fontSize:12, color:G.muted }}>{txt}</span> : null

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
      {toast && <div style={{ position:'fixed', bottom:24, right:24, padding:'12px 18px', background:G.card, border:`1px solid ${toast.c}`, borderRadius:10, color:G.text, fontSize:13, zIndex:9999, maxWidth:460 }}>{toast.msg}</div>}
      <div style={{ ...S.card, display:'flex', flexWrap:'wrap', gap:12, alignItems:'center' }}>
        <div style={{ fontSize:18, fontWeight:700 }}>📍 Coordonate & clase de locație</div>
        <select value={tronsonId || ''} style={S.input} aria-label="Tronson"
          onChange={e => { if (!panou || window.confirm('Panoul deschis (încărcare / clase) se închide; ce n-ai salvat se pierde. Schimbi tronsonul?')) setTronsonId(Number(e.target.value)) }}>
          {tronsoane.map(t => <option key={t.id} value={t.id}>{t.cod}</option>)}
        </select>
        {!drept.scriere && faraDrept('Doar citire: coordonatele le încarcă doar managerul de proiect sau owner-ul.')}
      </div>

      {loading && <div style={S.card}>Se încarcă…</div>}
      {eroare && <div style={{ ...S.card, borderColor:G.red, color:G.red }}>Nu s-au putut citi coordonatele / clasele: {eroare}</div>}

      {dateT && tronson && (
        <div style={{ ...S.card, display:'flex', flexDirection:'column', gap:10 }}>
          <div style={{ display:'flex', flexWrap:'wrap', gap:12, alignItems:'center' }}>
            <b style={{ fontSize:15 }}>Coordonatele sudurilor</b>
            <span style={{ fontSize:12, color:G.muted }}>
              {dateT.active.length} poziții active
              {faraCoord !== null ? ` · ${faraCoord} suduri din pachete fără coordonate` : ctxT?.eroare ? ' · pachetele nu s-au putut citi' : ' · pachetele se citesc…'}
            </span>
            {drept.scriere && !panou && (ciornaCoord
              ? <span style={{ fontSize:12, color:G.yellow }}>Încărcarea #{ciornaCoord.id} e în lucru: confirm-o sau anuleaz-o înainte de una nouă.</span>
              : <button style={S.btnP} onClick={() => { setPanou('coord'); setDeschis(null) }}>⬆ Încărcare nouă</button>)}
          </div>

          {panou === 'coord' && drept.scriere && (
            <IncarcareCoordPanel key={`coord-${tronson.id}`} proiectId={proiectId} tronson={tronson} ctx={ctxT} date={dateT}
              onInchide={() => setPanou(null)}
              onIncarcat={id => { setPanou(null); setDeschis(id); anunta(`Încărcarea #${id} e salvată ca ciornă: verifică și confirmă.`); reincarca() }}
              onReincarca={reincarca} />
          )}

          <div style={{ overflow:'auto', maxHeight:'30vh' }}>
            <table style={{ width:'100%', borderCollapse:'collapse' }}>
              <thead><tr>{['#', 'Fișier', 'Rânduri', 'Stare', 'Încărcat', 'Confirmat / anulat'].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
              <tbody>
                {!dateT.incarcari.length && <tr><td style={S.td} colSpan={6}>Nicio încărcare de coordonate pe {tronson.cod}.</td></tr>}
                {[...dateT.incarcari].sort((a, b) => b.id - a.id).map(i => (
                  <tr key={i.id} onClick={() => setDeschis(deschis === i.id ? null : i.id)} style={{ cursor:'pointer', background: deschis === i.id ? G.purple + '18' : 'transparent' }}>
                    <td style={S.td}>{i.id}</td>
                    <td style={S.td}>{i.fisier_nume || '—'}</td>
                    <td style={S.td}>{i.nr_randuri}</td>
                    <td style={S.td}><Badge c={CULOARE_STARE[i.stare] || G.muted}>{ETICHETA_STARE[i.stare] || i.stare}</Badge></td>
                    <td style={S.td}>{numeOm(i.incarcat_de)}<div style={{ color:G.muted }}>{fmtMoment(i.incarcat_la)}</div></td>
                    <td style={S.td}>{i.stare === 'confirmat' ? <>{numeOm(i.confirmat_de)}<div style={{ color:G.muted }}>{fmtMoment(i.confirmat_la)}</div></>
                      : i.stare === 'anulat' ? <>{numeOm(i.anulat_de)}<div style={{ color:G.muted }}>{fmtMoment(i.anulat_la)} · {i.anulat_motiv}</div></> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {incarcareDeschisa && (
            <IncarcareDetaliu key={`det-${incarcareDeschisa.id}`} incarcare={incarcareDeschisa} active={dateT.active} poateScrie={drept.scriere}
              onInchide={() => setDeschis(null)} onSchimbat={(msg, c) => { if (msg) anunta(msg, c); reincarca() }} />
          )}

          <CoordonateActive active={dateT.active} filtru={filtru} setFiltru={setFiltru} />
        </div>
      )}

      {dateT && tronson && (
        <Clase key={`clase-${tronson.id}`} proiectId={proiectId} tronson={tronson} date={dateT} suduri={suduri} ctxEroare={ctxT?.eroare || null}
          poateScrie={drept.clase} faraDrept={faraDrept} numeOm={numeOm} panouDeschis={panou === 'clase'}
          onPanou={v => setPanou(v ? 'clase' : null)} onSchimbat={(msg, c) => { if (msg) anunta(msg, c); reincarca() }} />
      )}
    </div>
  )
}

// ── pozițiile active ────────────────────────────────────────────────────
function CoordonateActive({ active, filtru, setFiltru }) {
  const randuri = useMemo(() => {
    const f = filtru.trim().toUpperCase().replace(/\s+/g, '')
    return [...active].map(a => ({ ...a, afisat: codAfisat(a.cheie) }))
      .filter(a => !f || a.afisat.toUpperCase().replace(/\s+/g, '').includes(f) || String(a.cod_raw).toUpperCase().includes(f))
      .sort((a, b) => a.cheie.localeCompare(b.cheie, 'en', { numeric: true }))
  }, [active, filtru])
  return (
    <div>
      <div style={{ display:'flex', gap:10, alignItems:'center', margin:'4px 0 6px' }}>
        <b style={{ fontSize:13 }}>Poziții active</b>
        <input style={{ ...S.input, padding:'4px 8px', fontSize:12 }} placeholder="caută sudura (ex. T10 SA1)" value={filtru} onChange={e => setFiltru(e.target.value)} aria-label="Caută sudura" />
        <span style={{ fontSize:12, color:G.muted }}>{randuri.length > AFISARE_MAX ? `primele ${AFISARE_MAX} din ${randuri.length}` : `${randuri.length} poziții`}</span>
      </div>
      <div style={{ overflow:'auto', maxHeight:'35vh' }}>
        <table style={{ width:'100%', borderCollapse:'collapse' }}>
          <thead><tr>{['Sudura', 'X', 'Y', 'Z', 'Din fișier', 'Încărcarea'].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {!randuri.length && <tr><td style={S.td} colSpan={6}>{active.length ? 'Nicio poziție cu filtrul ales.' : 'Nicio poziție confirmată pe tronson.'}</td></tr>}
            {randuri.slice(0, AFISARE_MAX).map(a => (
              <tr key={a.id}>
                <td style={S.td}><b>{a.afisat}</b></td>
                <td style={S.td}>{nr3(Number(a.x))}</td><td style={S.td}>{nr3(Number(a.y))}</td><td style={S.td}>{nr3(Number(a.z))}</td>
                <td style={S.td}>{a.cod_raw}{a.cod_corectat && <span style={{ color:G.orange }} title={`Cod corectat de om: ${a.cod}`}> ✎ {a.cod}</span>}</td>
                <td style={S.td}>#{a.incarcare_id} · linia {a.linie}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── încărcarea nouă: fișier / lipire → verificări → ciornă ──────────────
function IncarcareCoordPanel({ proiectId, tronson, ctx, date, onInchide, onIncarcat, onReincarca }) {
  const [sursa, setSursa] = useState(null)       // { text, octeti, nume, sha, tip: 'fisier' | 'lipire' }
  const [lipit, setLipit] = useState('')
  const [eroareFisier, setEroareFisier] = useState(null)
  const [decizii, setDecizii] = useState({})
  const [vazut, setVazut] = useState(false)      // bifa „am văzut avertismentele”
  const [lucru, setLucru] = useState(false)
  const [rez, setRez] = useState(null)
  const tok = useRef(0)
  const urcat = useRef(null)                     // { path, sha } — refolosit la reîncercare (L05), nou după „fișier expirat”
  // salvarea în curs (upload + RPC): se ține și în ref, sincron, ca nicio decizie / sursă nouă să nu intre între click și randarea cu butoanele
  // dezactivate (Jak PR4 r1 P2): ce se trimite e exact ce se vedea la click
  const blocat = useRef(false)
  useEffect(() => () => { tok.current++ }, [])

  const alege = async file => {
    if (blocat.current) return
    const t = ++tok.current
    setSursa(null); setDecizii({}); setVazut(false); setRez(null); setEroareFisier(null); urcat.current = null
    if (!file) return
    const e1 = valideazaFisierText(file)
    if (e1) { setEroareFisier(e1); return }
    try {
      const octeti = new Uint8Array(await file.arrayBuffer())
      const d = decodeazaText(octeti)
      if (!d.ok) { if (t === tok.current) setEroareFisier(d.mesaj); return }
      const sha = await sha256Hex(octeti)
      if (t === tok.current) setSursa({ text: d.text, octeti, nume: file.name, sha, tip: 'fisier', contentType: /\.csv$/i.test(file.name) ? 'text/csv' : 'text/plain' })
    } catch (e) { if (t === tok.current) setEroareFisier(e?.message || String(e)) }
  }
  const folosesteLipit = async () => {
    if (blocat.current) return
    const t = ++tok.current
    setSursa(null); setDecizii({}); setVazut(false); setRez(null); setEroareFisier(null); urcat.current = null
    if (!lipit.trim()) { setEroareFisier('Lipește rândurile „cod X Y Z”.'); return }
    try {
      const octeti = new TextEncoder().encode(lipit)
      const sha = await sha256Hex(octeti)
      if (t === tok.current) setSursa({ text: lipit, octeti, nume: `coordonate_lipite_${tronson.cod}.txt`.replace(/[^\w.-]+/g, '_'), sha, tip: 'lipire', contentType: 'text/plain' })
    } catch (e) { if (t === tok.current) setEroareFisier(e?.message || String(e)) }
  }

  const analiza = useMemo(() => {
    if (!sursa) return null
    return analizeazaCoordonate({ text: sursa.text, tronsonCod: tronson.cod, pachete: ctx && !ctx.eroare ? ctx.pachete : null, tevi: ctx && !ctx.eroare ? ctx.tevi : null,
      eliminate: date.eliminate, active: date.active })
  }, [sursa, tronson.cod, ctx, date])
  const rezolvat = useMemo(() => (analiza && !analiza.eroare ? rezolvaCoordonate(analiza, decizii) : null), [analiza, decizii])
  // la o schimbare a deciziilor bifa de avertismente se cere din nou (omul confirmă ce vede acum)
  useEffect(() => { setVazut(false) }, [decizii, analiza])

  // deciziile se schimbă doar cât nu se salvează (blocat = ref, verificat la click, nu doar butoane dezactivate)
  const decide = (linie, d) => { if (blocat.current) return false; setDecizii(x => ({ ...x, [linie]: d })); return true }
  // de decis: orice rând cu problemă, orice rând deja decis de om și rândurile „ok” ale căror suduri nu sunt în pachete (omul le poate scoate)
  const faraPachet = useMemo(() => new Set((rezolvat?.verificari.inFisierNuInPachete || []).map(x => x.linie)), [rezolvat])
  const deDecis = analiza && !analiza.eroare ? analiza.randuri.filter(r => r.stare !== 'ok' || r.valoare || decizii[r.linie] || faraPachet.has(r.linie)) : []
  const scoateToate = pred => { if (!blocat.current) setDecizii(x => { const n = { ...x }; for (const r of analiza.randuri) if (pred(r)) n[r.linie] = { act: 'exclude' }; return n }) }
  const acceptaPropuneri = () => !blocat.current && setDecizii(x => {
    const n = { ...x }
    for (const r of analiza.randuri) {
      const p = analiza.propuneri.get(r.linie)
      if (r.stare === 'nesigur' && !r.valoare && p?.cheie && !p.conflict && !n[r.linie]) n[r.linie] = { act: 'cod', cod: codServerDinCheie(p.cheie) }
    }
    return n
  })

  const trimite = async () => {
    if (!rezolvat?.poateIncarca || lucru || blocat.current) return
    if (rezolvat.avertismente > 0 && !vazut) { setRez({ tip: 'validare', mesaj: 'Bifează că ai văzut avertismentele.' }); return }
    const t = ++tok.current
    blocat.current = true
    // fotografia de la click (înaintea primului await): rândurile și rezumatul trimise = cele afișate când omul a apăsat
    const s0 = sursa, randuriTrimise = rezolvat.randuri, rezumatTrimis = rezumatIncarcare(analiza, rezolvat, { sursa: s0.tip })
    setLucru(true); setRez(null)
    try {
      let path = urcat.current && urcat.current.sha === s0.sha ? urcat.current.path : null
      if (!path) {
        path = await urcaText(proiectId, tronson.id, 'coord', s0.octeti, s0.contentType)
        if (t !== tok.current) return
        urcat.current = { path, sha: s0.sha }
      }
      const { data, error, status } = await supabase.rpc('fn_sud_coord_incarca', {
        p_tronson: tronson.id, p_fisier_path: path, p_fisier_nume: s0.nume, p_sha256: s0.sha,
        p_randuri: randuriTrimise, p_rezumat: rezumatTrimis,
      })
      if (t !== tok.current) return
      if (!error && data != null) { onIncarcat(Number(data)); return }
      const m = mapeazaEroareSud(error || { message: 'răspuns gol' }, status)
      if (m.tip === 'necunoscut') {
        // L05: nu se știe dacă înregistrarea a trecut → se recitește după amprentă, nu se reîncearcă orbește
        const r = await supabase.from('sud_coordonate_incarcari').select('id').eq('proiect_id', proiectId).eq('fisier_sha256', s0.sha).neq('stare', 'anulat').limit(1)
        if (t !== tok.current) return
        if (!r.error && r.data?.length) { onIncarcat(r.data[0].id); return }
        m.mesaj += r.error ? ' Nici recitirea nu a mers: verifică lista înainte să reîncerci.' : ' Încărcarea nu apare în bază: poți reîncerca (același fișier).'
      }
      if (m.tip === 'fisier_expirat') urcat.current = null
      setRez(m)
      onReincarca()
    } catch (e) {
      if (t === tok.current) setRez({ tip: 'eroare', mesaj: e?.message || String(e) })
    } finally {
      if (t === tok.current) { blocat.current = false; setLucru(false) }
    }
  }

  const v = rezolvat?.verificari
  return (
    <div style={{ ...S.card, borderColor:G.purple + '88', display:'flex', flexDirection:'column', gap:10 }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
        <b>⬆ Coordonate noi pe {tronson.cod}</b>
        <button style={S.btnS} onClick={onInchide} disabled={lucru}>Închide</button>
      </div>
      <div style={{ display:'flex', flexWrap:'wrap', gap:16, alignItems:'flex-start' }}>
        <label style={{ display:'flex', flexDirection:'column', gap:4, fontSize:12, color:G.muted }}>
          Fișier text (câte o sudură pe rând: cod X Y Z — Stereo 70, metri)
          <input type="file" accept=".txt,.csv,.xyz,text/plain,text/csv" onChange={e => alege(e.target.files?.[0] || null)} disabled={lucru} aria-label="Fișier coordonate" />
        </label>
        <div style={{ display:'flex', flexDirection:'column', gap:4, fontSize:12, color:G.muted, flex:1, minWidth:260 }}>
          sau lipește rândurile
          <textarea style={{ ...S.input, minHeight:70, fontFamily:'monospace', fontSize:12 }} value={lipit} onChange={e => setLipit(e.target.value)} disabled={lucru} aria-label="Coordonate lipite" placeholder={'T10S1 512345.678 345678.901 120.450\nT10 SA1 512350.112 345680.004 120.470'} />
          <div><button style={S.btnS} onClick={folosesteLipit} disabled={lucru}>Verifică textul lipit</button></div>
        </div>
      </div>
      <Mesaj>{eroareFisier}</Mesaj>
      {analiza?.eroare && <Mesaj>{analiza.eroare}</Mesaj>}
      {sursa && <div style={{ fontSize:12, color:G.muted }}>{sursa.nume} · amprentă {sursa.sha.slice(0, 12)}… · {analiza?.randuri?.length ?? 0} rânduri cu date</div>}

      {rezolvat && (
        <>
          <div style={{ fontSize:13 }}>
            De trimis: <b>{rezolvat.randuri.length}</b> · scoase: <b>{rezolvat.excluse.length}</b> · nerezolvate: <b style={{ color: rezolvat.nerezolvate.length ? G.red : G.text }}>{rezolvat.nerezolvate.length}</b>
            {rezolvat.corectate.length > 0 && <> · coduri corectate: <b>{rezolvat.corectate.length}</b></>}
          </div>

          {deDecis.length > 0 && (
            <div>
              <div style={{ display:'flex', flexWrap:'wrap', gap:6, alignItems:'center', marginBottom:6 }}>
                <b style={{ fontSize:13 }}>Rânduri de decis</b>
                <button style={S.btnM} onClick={acceptaPropuneri} disabled={lucru}>Acceptă propunerile fără conflict</button>
                <button style={S.btnM} onClick={() => scoateToate(r => r.stare === 'ilizibil' || r.stare === 'nepotrivit' || !!r.valoare)} disabled={lucru}>Scoate ilizibilele / din alt tronson / cu valori greșite</button>
              </div>
              <div style={{ overflow:'auto', maxHeight:'35vh' }}>
                <table style={{ width:'100%', borderCollapse:'collapse' }}>
                  <thead><tr>{['Linia', 'Cod în fișier', 'X / Y / Z', 'Problema', 'Decizia'].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
                  <tbody>
                    {deDecis.map(r => <RandDecizie key={r.linie} r={r} d={decizii[r.linie] || decizieImplicita(r)} prop={analiza.propuneri.get(r.linie)} nota={faraPachet.has(r.linie) ? 'sudura nu e în pachetele tronsonului' : null} blocat={lucru} onDecide={d => decide(r.linie, d)} />)}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {rezolvat.erori.length > 0 && <div style={{ fontSize:12, color:G.red }}>{rezolvat.erori.map((e, i) => <div key={i}>{e.linie ? `Linia ${e.linie}: ` : ''}{e.mesaj}</div>)}</div>}

          <div style={{ fontSize:12, lineHeight:1.7 }}>
            <b style={{ fontSize:13 }}>Verificări (§16)</b>
            {!v.cititePachete && <div style={{ color:G.yellow }}>⚠ Pachetele tronsonului nu s-au putut citi{ctx?.eroare ? `: ${ctx.eroare}` : ' (încă)'} — comparația cu pachetele și distanțele NU sunt verificate.</div>}
            {v.cititePachete && <>
              <div style={{ color: v.inFisierNuInPachete.length ? G.yellow : G.muted }}>Suduri din fișier care nu sunt în pachete: {v.inFisierNuInPachete.length ? lista(v.inFisierNuInPachete.map(x => `${x.cod} (l. ${x.linie})`)) : 'niciuna'}</div>
              <div style={{ color: v.faraCoordonate.length ? G.yellow : G.muted }}>Suduri din pachete fără coordonate (nici în fișier, nici active): {v.faraCoordonate.length ? lista(v.faraCoordonate) : 'niciuna'}</div>
              <div style={{ color: v.abateri.length ? G.yellow : G.muted }}>
                Distanța dintre vecini față de lungimea elementului (avertisment — măsurătoarea din teren e cea reală): {v.abateri.length ? `${v.abateri.length} abateri` : 'fără abateri'}
                {v.neverificate.length > 0 && ` · ${v.neverificate.length} perechi neverificate (fără coordonate / lungime)`}
              </div>
              {v.abateri.length > 0 && (
                <div style={{ overflow:'auto', maxHeight:'20vh' }}>
                  <table style={{ borderCollapse:'collapse' }}>
                    <thead><tr>{['Între', 'Distanța', 'Lungimea', 'Abatere'].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
                    <tbody>{v.abateri.map((a, i) => <tr key={i}><td style={S.td}>{a.deAfisat} – {a.panaAfisat}</td><td style={S.td}>{nr3(a.distanta)} m</td><td style={S.td}>{nr3(a.lungime)} m</td><td style={S.td}>{nr3(a.abatere)} m</td></tr>)}</tbody>
                  </table>
                </div>
              )}
              {(v.problemeLant.length > 0 || v.conflicteLant.length > 0) && <div style={{ color:G.yellow }}>Pachetele au {v.problemeLant.length} probleme și {v.conflicteLant.length} conflicte de lanț (coduri nevalide, suduri dublate): verificările de distanță pot fi incomplete.</div>}
            </>}
            {!v.cititeActive && <div style={{ color:G.yellow }}>⚠ Pozițiile active nu s-au putut citi.</div>}
            <div style={{ color: v.inlocuiri.length ? G.orange : G.muted }}>
              Poziții active care se vor înlocui: {v.inlocuiri.length ? `${v.inlocuiri.length} cu ALTE valori (le confirmi una câte una la pasul următor)` : 'niciuna cu alte valori'}{v.identice ? ` · ${v.identice} identice` : ''}
            </div>
          </div>

          {rezolvat.avertismente > 0 && (
            <label style={{ fontSize:12, display:'flex', gap:6, alignItems:'center' }}>
              <input type="checkbox" checked={vazut} onChange={e => { if (!blocat.current) setVazut(e.target.checked) }} disabled={lucru} aria-label="Am văzut avertismentele" />
              Am văzut avertismentele de mai sus și trimit rândurile așa.
            </label>
          )}
          <div style={{ display:'flex', gap:8, alignItems:'center' }}>
            <button style={{ ...S.btnP, opacity: rezolvat.poateIncarca && (vazut || !rezolvat.avertismente) && !lucru ? 1 : 0.5 }}
              disabled={!rezolvat.poateIncarca || (rezolvat.avertismente > 0 && !vazut) || lucru} onClick={trimite}>
              {lucru ? 'Se salvează…' : `Salvează ca ciornă (${rezolvat.randuri.length} rânduri)`}
            </button>
            <span style={{ fontSize:12, color:G.muted }}>Nimic nu devine poziție confirmată până la confirmare.</span>
          </div>
          {rez && <Mesaj c={rez.tip === 'necunoscut' ? G.yellow : G.red}>{rez.mesaj}</Mesaj>}
        </>
      )}
    </div>
  )
}

const ETICHETA_STARE_RAND = { ok: 'ok', repetata: 'repetată', dublura: 'dublură', nesigur: 'cod nesigur', nepotrivit: 'alt tronson', ilizibil: 'ilizibil' }
function RandDecizie({ r, d, prop, nota, blocat = false, onDecide }) {
  const [cod, setCod] = useState(d?.act === 'cod' ? d.cod : '')
  const opt = optiuniRand(r)
  const coord = r.x === null ? '—' : `${r.x} / ${r.y} / ${r.z}`
  return (
    <tr>
      <td style={S.td}>{r.linie}</td>
      <td style={S.td}><code>{r.codRaw}</code></td>
      <td style={S.td}>{coord}</td>
      <td style={S.td}><Badge c={r.valoare || r.stare === 'ilizibil' || r.stare === 'nepotrivit' ? G.red : G.yellow}>{ETICHETA_STARE_RAND[r.stare] || r.stare}</Badge> <span style={{ color:G.muted }}>{r.valoare || r.motiv || nota}</span>
        {prop?.cheie && <div style={{ color:G.blue }}>propunere: {codAfisat(prop.cheie)} ({prop.distanta.toFixed(2)} m{prop.urmatoarea ? `; apoi ${codAfisat(prop.urmatoarea.cheie)} ${prop.urmatoarea.distanta.toFixed(2)} m` : ''}){prop.conflict && <span style={{ color:G.orange }}> · aceeași sudură propusă și altui rând</span>}</div>}
      </td>
      <td style={{ ...S.td, whiteSpace:'nowrap' }}>
        {opt.includes('include') && <button style={{ ...S.btnM, borderColor: d?.act === 'include' ? G.green : G.border }} disabled={blocat} onClick={() => onDecide({ act: 'include' })}>păstrez</button>}{' '}
        {opt.includes('cod') && <>
          {/* câmpul local se schimbă doar dacă decizia a fost primită (onDecide → false cât se salvează): ce se vede = ce se trimite */}
          {prop?.cheie && <button style={{ ...S.btnM, borderColor: d?.act === 'cod' && d.cod === codServerDinCheie(prop.cheie) ? G.green : G.border }} disabled={blocat} onClick={() => { const c = codServerDinCheie(prop.cheie); if (!blocat && onDecide({ act: 'cod', cod: c }) !== false) setCod(c) }}>acceptă {codAfisat(prop.cheie)}</button>}{' '}
          <input style={{ ...S.cell, width:110 }} value={cod} placeholder="alt cod" disabled={blocat} onChange={e => { const v = e.target.value; if (!blocat && onDecide(v.trim() ? { act: 'cod', cod: v } : undefined) !== false) setCod(v) }} aria-label={`Cod linia ${r.linie}`} />{' '}
        </>}
        {opt.includes('exclude') && <button style={{ ...S.btnM, borderColor: d?.act === 'exclude' ? G.red : G.border }} disabled={blocat} onClick={() => onDecide({ act: 'exclude' })}>scot rândul</button>}
        {d?.auto && <span style={{ color:G.muted }}> (scos automat)</span>}
      </td>
    </tr>
  )
}

// ── o încărcare: confirmare (CAS + înlocuirile exacte) / anulare ─────────
function IncarcareDetaliu({ incarcare, active, poateScrie, onInchide, onSchimbat }) {
  const [randuri, setRanduri] = useState(null)   // rândurile încărcării (orice stare)
  const [eroare, setEroare] = useState(null)
  const [bifat, setBifat] = useState(false)
  const [motiv, setMotiv] = useState('')
  const [lucru, setLucru] = useState(false)
  const [mesaj, setMesaj] = useState(null)
  const [faraPozitie, setFaraPozitie] = useState(null)
  const tok = useRef(0)
  useEffect(() => () => { tok.current++ }, [])
  useEffect(() => {
    let g = true
    const viu = () => { if (!g) throw new Error('citire anulată') }
    setRanduri(null); setEroare(null)
    tot(() => supabase.from('sud_coordonate').select(COL_COORD).eq('incarcare_id', incarcare.id), viu)
      .then(r => { if (g) setRanduri(r) }, e => { if (g) setEroare(e?.message || String(e)) })
    return () => { g = false }
  }, [incarcare.id, incarcare.versiune])

  const conf = useMemo(() => (randuri && incarcare.stare === 'ciorna' ? pregatesteConfirmareCoord(randuri.filter(r => r.stare === 'propus'), active) : null), [randuri, active, incarcare.stare])
  // bifa se referă la lista VĂZUTĂ: orice schimbare a ei (recitire după 40001, altă încărcare confirmată între timp) o șterge
  const semnInlocuiri = conf ? conf.diferite.map(d => `${d.cheie}:${d.vechi.x}:${d.vechi.y}:${d.vechi.z}:${d.nou.x}:${d.nou.y}:${d.nou.z}`).join('|') : ''
  useEffect(() => { setBifat(false) }, [semnInlocuiri])
  // după o anulare (sau la deschiderea uneia anulate): sudurile ei care nu mai au nicio poziție activă (recitit, L05)
  const ramaseFara = useMemo(() => {
    if (!randuri || incarcare.stare !== 'anulat') return null
    const act = new Set(active.map(a => a.cheie))
    return randuri.filter(r => r.stare === 'anulat' && !act.has(r.cheie)).sort((a, b) => a.linie - b.linie).map(r => r.cheie)
  }, [randuri, active, incarcare.stare])

  const confirma = async () => {
    if (!conf || lucru) return
    if (conf.diferite.length && !bifat) { setMesaj({ c: G.red, t: 'Bifează înlocuirea pozițiilor cu alte valori.' }); return }
    const t = ++tok.current
    setLucru(true); setMesaj(null)
    const { data, error, status } = await supabase.rpc('fn_sud_coord_confirma', { p_incarcare: incarcare.id, p_versiune: incarcare.versiune, p_inlocuiri: conf.inlocuiri })
    if (t !== tok.current) return
    setLucru(false)
    if (!error) { onSchimbat(`Încărcarea #${incarcare.id} e confirmată: ${data?.active ?? '?'} poziții active, ${data?.inlocuite_diferite ?? 0} înlocuite cu alte valori, ${data?.inlocuite_identice ?? 0} identice.`); return }
    const m = mapeazaEroareSud(error, status)
    setMesaj({ c: m.tip === 'necunoscut' || m.tip === 'versiune' ? G.yellow : G.red, t: m.mesaj })
    if (['versiune', 'stare', 'necunoscut'].includes(m.tip)) onSchimbat()
  }
  const anuleaza = async () => {
    if (motiv.trim().length < 3 || lucru) { setMesaj({ c: G.red, t: 'Motivul anulării e obligatoriu (cel puțin 3 caractere).' }); return }
    const t = ++tok.current
    setLucru(true); setMesaj(null)
    const { data, error, status } = await supabase.rpc('fn_sud_coord_anuleaza', { p_incarcare: incarcare.id, p_versiune: incarcare.versiune, p_motiv: motiv.trim() })
    if (t !== tok.current) return
    setLucru(false)
    if (!error) {
      const fp = Array.isArray(data?.fara_pozitie) ? data.fara_pozitie : null
      setFaraPozitie(fp)
      onSchimbat(`Încărcarea #${incarcare.id} e anulată (${data?.anulate ?? '?'} poziții scoase${fp ? `, ${fp.length} suduri rămase fără poziție` : ''}).`, G.yellow)
      return
    }
    const m = mapeazaEroareSud(error, status)
    setMesaj({ c: m.tip === 'necunoscut' || m.tip === 'versiune' ? G.yellow : G.red, t: m.mesaj })
    if (['versiune', 'stare', 'necunoscut'].includes(m.tip)) onSchimbat()
  }

  const listaFara = faraPozitie ?? ramaseFara
  return (
    <div style={{ ...S.card, background:G.bg, borderColor:(CULOARE_STARE[incarcare.stare] || G.border) + '88', display:'flex', flexDirection:'column', gap:8 }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
        <div><b>Încărcarea #{incarcare.id}</b> · {incarcare.fisier_nume || 'fișier'} · <Badge c={CULOARE_STARE[incarcare.stare]}>{ETICHETA_STARE[incarcare.stare]}</Badge> · {incarcare.nr_randuri} rânduri</div>
        <button style={S.btnS} onClick={onInchide}>Închide</button>
      </div>
      {eroare && <Mesaj>Rândurile nu s-au putut citi: {eroare}</Mesaj>}
      {!randuri && !eroare && <div style={{ fontSize:12 }}>Se citesc rândurile…</div>}
      {randuri && randuri.length !== incarcare.nr_randuri && <Mesaj c={G.yellow}>Rânduri citite {randuri.length} din {incarcare.nr_randuri} declarate.</Mesaj>}
      {incarcare.rezumat?.excluse && <RezumatIncarcare r={incarcare.rezumat} />}

      {conf && (
        <div style={{ fontSize:12, lineHeight:1.6 }}>
          <div>La confirmare: <b>{conf.noi}</b> suduri primesc prima poziție · <b>{conf.identice}</b> poziții identice se înlocuiesc fără confirmare · <b style={{ color: conf.diferite.length ? G.orange : G.text }}>{conf.diferite.length}</b> poziții active au ALTE valori.</div>
          {conf.diferite.length > 0 && (
            <>
              <div style={{ overflow:'auto', maxHeight:'25vh' }}>
                <table style={{ borderCollapse:'collapse' }}>
                  <thead><tr>{['Sudura', 'Acum (X / Y / Z)', 'Nou (X / Y / Z)', 'Diferența'].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
                  <tbody>{conf.diferite.map(d => (
                    <tr key={d.cheie}><td style={S.td}><b>{d.cod}</b></td>
                      <td style={S.td}>{nr3(d.vechi.x)} / {nr3(d.vechi.y)} / {nr3(d.vechi.z)} <span style={{ color:G.muted }}>(#{d.vechi.incarcare_id})</span></td>
                      <td style={S.td}>{nr3(d.nou.x)} / {nr3(d.nou.y)} / {nr3(d.nou.z)}</td>
                      <td style={S.td}>{nr3(Math.hypot(d.nou.x - d.vechi.x, d.nou.y - d.vechi.y, d.nou.z - d.vechi.z))} m</td></tr>
                  ))}</tbody>
                </table>
              </div>
              {poateScrie && <label style={{ display:'flex', gap:6, alignItems:'center' }}><input type="checkbox" checked={bifat} onChange={e => setBifat(e.target.checked)} aria-label="Confirm înlocuirile" /> Confirm înlocuirea celor {conf.diferite.length} poziții de mai sus (cele vechi rămân în istoric).</label>}
            </>
          )}
          {poateScrie && <button style={{ ...S.btnP, marginTop:6 }} onClick={confirma} disabled={lucru || (conf.diferite.length > 0 && !bifat)}>{lucru ? 'Se confirmă…' : 'Confirmă coordonatele'}</button>}
        </div>
      )}

      {poateScrie && incarcare.stare !== 'anulat' && (
        <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
          <input style={{ ...S.input, minWidth:260 }} value={motiv} onChange={e => setMotiv(e.target.value)} placeholder="motivul anulării" aria-label="Motivul anulării" />
          <button style={S.btnR} onClick={anuleaza} disabled={lucru}>Anulează încărcarea</button>
          {incarcare.stare === 'confirmat' && <span style={{ fontSize:12, color:G.muted }}>Pozițiile ei ies; cele înlocuite de ea NU revin singure.</span>}
        </div>
      )}
      {listaFara && (
        <div style={{ fontSize:12, color: listaFara.length ? G.orange : G.muted }}>
          Suduri rămase fără poziție după anulare: {listaFara.length ? lista(listaFara.map(codAfisat), 200) : 'niciuna'}
        </div>
      )}
      <Mesaj c={mesaj?.c}>{mesaj?.t}</Mesaj>
    </div>
  )
}

function RezumatIncarcare({ r }) {
  const n = x => (Array.isArray(x) ? x.length : x?.total ?? 0)
  const vf = r.verificari || {}
  return (
    <div style={{ fontSize:12, color:G.muted }}>
      La salvare: {r.randuri_fisier} rânduri în fișier, {r.trimise} trimise, {n(r.excluse)} scoase, {n(r.corectate)} coduri corectate
      {' · '}fără pachet {n(vf.in_fisier_nu_in_pachete)} · din pachete fără coordonate {n(vf.fara_coordonate)} · abateri de distanță {n(vf.abateri)}
      {vf.pachete_citite === false && ' · pachetele NU erau citite'}
    </div>
  )
}

// ── clasele de locație ──────────────────────────────────────────────────
function Clase({ proiectId, tronson, date, suduri, ctxEroare, poateScrie, faraDrept, numeOm, panouDeschis, onPanou, onSchimbat }) {
  const vie = date.sursaVie
  const [motiv, setMotiv] = useState('')
  const [lucru, setLucru] = useState(false)
  const [mesaj, setMesaj] = useState(null)
  const tok = useRef(0)
  useEffect(() => () => { tok.current++ }, [])
  const intervaleKm = useMemo(() => date.intervale.map(i => ({ km_de: Number(i.km_de), km_pana: Number(i.km_pana), clasa: i.clasa })), [date.intervale])
  const acop = useMemo(() => (vie?.stare === 'confirmat' ? acoperireSuduri(suduri, intervaleKm) : null), [vie, suduri, intervaleKm])

  const anuleaza = async () => {
    if (!vie || lucru) return
    if (motiv.trim().length < 3) { setMesaj({ c: G.red, t: 'Motivul anulării e obligatoriu (cel puțin 3 caractere).' }); return }
    const t = ++tok.current
    setLucru(true); setMesaj(null)
    const { error, status } = await supabase.rpc('fn_sud_clase_anuleaza', { p_sursa: vie.id, p_versiune: vie.versiune, p_motiv: motiv.trim() })
    if (t !== tok.current) return
    setLucru(false)
    if (!error) { setMotiv(''); onSchimbat(`Clasele de pe ${tronson.cod} au fost anulate; poți introduce altele.`, G.yellow); return }
    const m = mapeazaEroareSud(error, status)
    setMesaj({ c: m.tip === 'necunoscut' || m.tip === 'versiune' ? G.yellow : G.red, t: m.mesaj })
    if (['versiune', 'stare', 'necunoscut'].includes(m.tip)) onSchimbat()
  }
  const kmDin = v => fmtKm(Math.round(Number(v) * 1000))

  return (
    <div style={{ ...S.card, display:'flex', flexDirection:'column', gap:10 }}>
      <div style={{ display:'flex', flexWrap:'wrap', gap:12, alignItems:'center' }}>
        <b style={{ fontSize:15 }}>Clasele de locație</b>
        {vie ? <span style={{ fontSize:12, color:G.muted }}>sursa #{vie.id} · <Badge c={CULOARE_STARE[vie.stare]}>{ETICHETA_STARE[vie.stare]}</Badge> · introdusă de {numeOm(vie.incarcat_de)} {fmtMoment(vie.incarcat_la)}
            {vie.stare === 'confirmat' && <> · confirmată de {numeOm(vie.confirmat_de)} {fmtMoment(vie.confirmat_la)}</>}</span>
          : <span style={{ fontSize:12, color:G.muted }}>Tronsonul nu are clase.</span>}
        {poateScrie && !vie && !panouDeschis && <button style={S.btnP} onClick={() => onPanou(true)}>✎ Introdu clasele</button>}
        {!poateScrie && faraDrept('Doar citire: clasele le introduce managerul de proiect sau owner-ul.')}
      </div>

      {panouDeschis && poateScrie && !vie && <ClasePanel proiectId={proiectId} tronson={tronson} suduri={suduri} ctxEroare={ctxEroare} onInchide={() => onPanou(false)} onSchimbat={onSchimbat} onMesaj={setMesaj} />}
      {vie?.stare === 'ciorna' && poateScrie && <ClasePanel key={`ciorna-${vie.id}`} proiectId={proiectId} tronson={tronson} suduri={suduri} ctxEroare={ctxEroare} ciorna={vie} onSchimbat={onSchimbat} onMesaj={setMesaj} />}

      {vie?.stare === 'confirmat' && (
        <>
          <div style={{ overflow:'auto', maxHeight:'30vh' }}>
            <table style={{ borderCollapse:'collapse' }}>
              <thead><tr>{['#', 'De la (km)', 'Până la (km)', 'Clasa'].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
              <tbody>
                {!date.intervale.length && <tr><td style={S.td} colSpan={4} >Sursa confirmată nu are intervale citite.</td></tr>}
                {date.intervale.map(i => <tr key={i.id}><td style={S.td}>{i.ordine}</td><td style={S.td}>{kmDin(i.km_de)}</td><td style={S.td}>{kmDin(i.km_pana)}</td><td style={S.td}><b>{i.clasa}</b></td></tr>)}
              </tbody>
            </table>
          </div>
          <Acoperire acop={acop} ctxEroare={ctxEroare} />
        </>
      )}
      {vie && poateScrie && (
        <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
          <input style={{ ...S.input, minWidth:260 }} value={motiv} onChange={e => setMotiv(e.target.value)} placeholder="motivul anulării" aria-label="Motivul anulării claselor" />
          <button style={S.btnR} onClick={anuleaza} disabled={lucru}>Anulează clasele</button>
          <span style={{ fontSize:12, color:G.muted }}>Corectura = anulare + introducere nouă.</span>
        </div>
      )}
      <Mesaj c={mesaj?.c}>{mesaj?.t}</Mesaj>
    </div>
  )
}

function Acoperire({ acop, ctxEroare }) {
  if (ctxEroare) return <div style={{ fontSize:12, color:G.yellow }}>Pachetele nu s-au putut citi: acoperirea sudurilor nu e verificată ({ctxEroare}).</div>
  if (!acop) return <div style={{ fontSize:12, color:G.muted }}>Acoperirea sudurilor se calculează…</div>
  return (
    <div style={{ fontSize:12, lineHeight:1.6 }}>
      <span style={{ color:G.muted }}>Sudurile tronsonului după POZ KM: </span>{acop.cuClasa} cu clasă
      {acop.faraClasa.length > 0 && <div style={{ color:G.yellow }}>Fără clasă ({acop.faraClasa.length}): {lista(acop.faraClasa.map(s => `${s.cod} @ ${fmtKm(Math.round(s.pozKm * 1000))}`))}</div>}
      {acop.laGranita.length > 0 && <div style={{ color:G.orange }}>La granița dintre clase — le decide omul ({acop.laGranita.length}): {lista(acop.laGranita.map(s => `${s.cod} (${s.detaliu})`))}</div>}
      {acop.faraPozKm.length > 0 && <div style={{ color:G.yellow }}>Fără POZ KM în pachet ({acop.faraPozKm.length}): {lista(acop.faraPozKm)}</div>}
    </div>
  )
}

// introducerea (sau confirmarea unei ciorne rămase): tabel editabil / lipire → validare → fișierul sursei → fn_sud_clase_incarca → fn_sud_clase_confirma (CAS)
function ClasePanel({ proiectId, tronson, suduri, ctxEroare, ciorna = null, onInchide, onSchimbat, onMesaj }) {
  const [randuri, setRanduri] = useState(() => [intervalGol(), intervalGol(), intervalGol()])
  const [lipit, setLipit] = useState('')
  const [sarite, setSarite] = useState([])
  const [lucru, setLucru] = useState(false)
  const [mesaj, setMesaj] = useState(null)
  const [dinFisier, setDinFisier] = useState(ciorna ? 'citire' : null)  // ciorna: tabelul se recitește din fișierul ei
  const tok = useRef(0)
  useEffect(() => () => { tok.current++ }, [])
  useEffect(() => {
    if (!ciorna) return
    let g = true
    setDinFisier('citire')
    supabase.storage.from(BUCKET_SUD_DOC).download(ciorna.fisier_path)
      .then(async ({ data, error }) => {
        if (!g) return
        if (error || !data) { setDinFisier(`Fișierul sursei nu s-a putut citi: ${error?.message || 'gol'}. Anulează sursa și introdu clasele din nou.`); return }
        const r = citesteFisierClase(await data.text())
        if (!g) return
        if (!r.ok) { setDinFisier(r.mesaj); return }
        setRanduri(r.randuri); setDinFisier(null)
      }, e => { if (g) setDinFisier(`Fișierul sursei nu s-a putut citi: ${e?.message || e}`) })
    return () => { g = false }
  }, [ciorna?.id])

  const val = useMemo(() => valideazaIntervale(randuri), [randuri])
  const acop = useMemo(() => (val.valide.length ? acoperireSuduri(suduri, val.intervale) : null), [val, suduri])
  const seteaza = (i, k, v) => setRanduri(rs => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const lipeste = () => {
    const p = parseazaTabelClase(lipit)
    if (!p.randuri.length) { setMesaj({ c: G.red, t: 'Textul lipit nu are rânduri cu intervale (3 coloane: de, până, clasă).' }); return }
    setRanduri(p.randuri.map(r => ({ de: r.de, pana: r.pana, clasa: r.clasa, eroareForma: r.eroareForma, linie: r.linie })))
    setSarite(p.sarite); setMesaj(null)
  }

  const salveaza = async () => {
    if (!val.ok || lucru) return
    const t = ++tok.current
    setLucru(true); setMesaj(null)
    try {
      let sursa = ciorna
      if (!sursa) {
        const octeti = new TextEncoder().encode(textFisierClase(tronson, val.intervale))
        const sha = await sha256Hex(octeti)
        const path = await urcaText(proiectId, tronson.id, 'clase', octeti, 'text/plain')
        if (t !== tok.current) return
        const { data, error, status } = await supabase.rpc('fn_sud_clase_incarca', {
          p_tronson: tronson.id, p_fisier_path: path, p_fisier_nume: `clase_${tronson.cod}.txt`.replace(/[^\w.-]+/g, '_'), p_sha256: sha, p_citire: null,
        })
        if (t !== tok.current) return
        let id = !error && data != null ? Number(data) : null
        if (id === null) {
          const m = mapeazaEroareSud(error || { message: 'răspuns gol' }, status)
          if (m.tip === 'necunoscut') {
            const r = await supabase.from('sud_clase_surse').select('id').eq('tronson_id', tronson.id).eq('fisier_sha256', sha).neq('stare', 'anulat').limit(1)
            if (t !== tok.current) return
            if (!r.error && r.data?.length) id = r.data[0].id
            else { setMesaj({ c: G.yellow, t: m.mesaj + (r.error ? ' Nici recitirea nu a mers.' : ' Sursa nu apare în bază: poți reîncerca.') }); onSchimbat(); return }
          } else { setMesaj({ c: G.red, t: m.mesaj }); onSchimbat(); return }
        }
        // versiunea se citește de pe server (CAS pe ce există, nu pe o valoare presupusă)
        const s = await supabase.from('sud_clase_surse').select('id, versiune, stare').eq('id', id).maybeSingle()
        if (t !== tok.current) return
        if (s.error || !s.data) { const msg = { c: G.yellow, t: `Sursa #${id} e salvată ca ciornă, dar nu s-a putut reciti: confirm-o mai jos.` }; setMesaj(msg); onMesaj?.(msg); onSchimbat(); return }
        sursa = s.data
      }
      const { data, error, status } = await supabase.rpc('fn_sud_clase_confirma', { p_sursa: sursa.id, p_versiune: sursa.versiune, p_intervale: val.intervale })
      if (t !== tok.current) return
      if (!error) { onSchimbat(`Clasele de pe ${tronson.cod} sunt confirmate (${data ?? val.intervale.length} intervale).`); return }
      const m = mapeazaEroareSud(error, status)
      const msg = { c: m.tip === 'necunoscut' || m.tip === 'versiune' ? G.yellow : G.red, t: `Confirmarea claselor nu a trecut: ${m.mesaj}${ciorna ? '' : ' Sursa a rămas ciornă: o poți confirma sau anula mai jos.'}` }
      // panoul de introducere dispare la recitire (sursa e acum ciornă) → mesajul rămâne în secțiunea claselor (L12)
      setMesaj(msg); onMesaj?.(msg)
      onSchimbat()
    } catch (e) {
      if (t === tok.current) setMesaj({ c: G.red, t: e?.message || String(e) })
    } finally {
      if (t === tok.current) setLucru(false)
    }
  }

  const erPoz = new Map(val.erori.filter(e => e.poz).map(e => [e.poz, e.mesaj]))
  const supr = new Set(val.suprapuneri.flatMap(s => [s.a, s.b]))
  return (
    <div style={{ ...S.card, borderColor:G.purple + '88', display:'flex', flexDirection:'column', gap:10 }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
        <b>{ciorna ? `Sursa #${ciorna.id} e ciornă: verifică intervalele și confirmă` : `✎ Clase de locație pe ${tronson.cod}`}</b>
        {onInchide && <button style={S.btnS} onClick={onInchide} disabled={lucru}>Închide</button>}
      </div>
      {dinFisier === 'citire' && <div style={{ fontSize:12 }}>Se citește fișierul sursei…</div>}
      {dinFisier && dinFisier !== 'citire' && <Mesaj>{dinFisier}</Mesaj>}
      {!ciorna && (
        <div style={{ display:'flex', flexDirection:'column', gap:4, fontSize:12, color:G.muted }}>
          Lipește un tabel cu 3 coloane (de, până, clasă) — din Excel sau Word; km ca „12+350” sau metri („12350”)
          <textarea style={{ ...S.input, minHeight:60, fontFamily:'monospace', fontSize:12 }} value={lipit} onChange={e => setLipit(e.target.value)} aria-label="Tabel clase lipit" placeholder={'0+000\t1+250\t1b\n1+250\t3+400\t3'} />
          <div><button style={S.btnS} onClick={lipeste} disabled={lucru}>Preia tabelul lipit</button></div>
          {sarite.length > 0 && <span>Rânduri sărite ca antet: {sarite.map(s => `l. ${s.linie} „${s.text}”`).join('; ')}</span>}
        </div>
      )}
      <div style={{ overflow:'auto', maxHeight:'35vh' }}>
        <table style={{ borderCollapse:'collapse' }}>
          <thead><tr>{['#', 'De la (km)', 'Până la (km)', 'Clasa', '', ''].map((h, i) => <th key={i} style={S.th}>{h}</th>)}</tr></thead>
          <tbody>
            {randuri.map((r, i) => {
              const de = kmTextInMm(r.de), pana = kmTextInMm(r.pana)
              return (
                <tr key={i} style={{ background: supr.has(i + 1) ? G.red + '18' : 'transparent' }}>
                  <td style={S.td}>{i + 1}</td>
                  <td style={S.td}><input style={{ ...S.cell, width:110 }} value={r.de} onChange={e => seteaza(i, 'de', e.target.value)} disabled={lucru || !!ciorna} aria-label={`De la ${i + 1}`} />{!de.eroare && <div style={{ color:G.dim, fontSize:11 }}>{fmtKm(de.mm)}</div>}</td>
                  <td style={S.td}><input style={{ ...S.cell, width:110 }} value={r.pana} onChange={e => seteaza(i, 'pana', e.target.value)} disabled={lucru || !!ciorna} aria-label={`Până la ${i + 1}`} />{!pana.eroare && <div style={{ color:G.dim, fontSize:11 }}>{fmtKm(pana.mm)}</div>}</td>
                  <td style={S.td}><input style={{ ...S.cell, width:70 }} value={r.clasa} onChange={e => seteaza(i, 'clasa', e.target.value)} disabled={lucru || !!ciorna} aria-label={`Clasa ${i + 1}`} /></td>
                  <td style={S.td}>{!ciorna && <button style={S.btnM} onClick={() => setRanduri(rs => rs.filter((_, j) => j !== i))} disabled={lucru} aria-label={`Șterge rândul ${i + 1}`}>✕</button>}</td>
                  <td style={{ ...S.td, color:G.red, maxWidth:360 }}>{erPoz.get(i + 1) || ''}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!ciorna && <div><button style={S.btnM} onClick={() => setRanduri(rs => [...rs, intervalGol()])} disabled={lucru}>+ rând</button></div>}
      <div style={{ fontSize:12, lineHeight:1.6 }}>
        {val.erori.filter(e => !e.poz).map((e, i) => <div key={i} style={{ color:G.red }}>{e.mesaj}</div>)}
        {val.suprapuneri.length > 0 && <div style={{ color:G.red }}>Intervale care se suprapun (serverul le refuză): {val.suprapuneri.map(s => `${s.a} și ${s.b} (${fmtKm(s.de_mm)}–${fmtKm(s.pana_mm)})`).join('; ')}</div>}
        {val.goluri.length > 0 && <div style={{ color:G.yellow }}>Goluri între intervale (sudurile de acolo rămân fără clasă): {val.goluri.map(g => `${fmtKm(g.de_mm)}–${fmtKm(g.pana_mm)}`).join('; ')}</div>}
        {val.valide.length > 0 && <Acoperire acop={acop} ctxEroare={ctxEroare} />}
      </div>
      <div style={{ display:'flex', gap:8, alignItems:'center' }}>
        <button style={{ ...S.btnP, opacity: val.ok && !lucru && (!ciorna || !dinFisier) ? 1 : 0.5 }} disabled={!val.ok || lucru || (!!ciorna && !!dinFisier)} onClick={salveaza}>
          {lucru ? 'Se salvează…' : `Confirmă ${val.intervale.length} intervale`}
        </button>
        <span style={{ fontSize:12, color:G.muted }}>Clasa se scrie cu majuscule; capetele comune sunt permise.</span>
      </div>
      <Mesaj c={mesaj?.c}>{mesaj?.t}</Mesaj>
    </div>
  )
}
