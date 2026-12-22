// ════════════════════════════════════════════════════════════════
// OfertareCitireLocala.jsx — „🖨️ Citire locală (scanate)” în documentația licitației (OCR local implicit, migrarea 20270310a, Faza 2).
// Scanatele pornite cu „Procesează” / „☁️ Pe server” se citesc pe serverul AI cu doi cititori; aici se vede, pe document, starea cererii
// (în coadă / se citește + faza / text scris / eșuată / anulată / depășită), ultimul semn de viață și plafonul verificării automate a
// diferențelor pe licitație (plafon, rezervat, consumat, activ). Acțiuni: „⏹ Oprește verificarea automată” (fn_ofertare_ocrl_plafon_opreste,
// oricine are acces Ofertare — siguranța nu costă) și „Anulează” pe o cerere vie blocată (fn_ofertare_ocrl_anuleaza: dreptul îl decide
// serverul, poarta pe cheltuială; ecranul arată eroarea). Citire: ofertare_ocrl_cereri / ofertare_ocrl_plafon (RLS: acces Ofertare).
// Tabelele lipsă (migrarea neaplicată) = secțiunea nu apare; orice altă eroare se arată (L18), nu „nicio cerere”.
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from './lib/supabase.js'
import { incarcaCereri, ultimaPeDocument, eticheteCerere, cerereBlocata, rezumatPlafon, esteLipsa, CERERE_VIE } from './ofertareOcrlLocal.js'

const G = {
  bg:'#0D1117', surface:'#161B22', card:'#1C2128', border:'#30363D', border2:'#21262D',
  text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681',
  ofertare:'#3FB6E2', green:'#3FB950', blue:'#58A6FF', orange:'#F0883E', yellow:'#E3B341', red:'#F85149', purple:'#A371F7',
}
const S = {
  btn: { padding:'5px 10px', background:G.surface, color:G.text, border:`1px solid ${G.border2}`, borderRadius:7, cursor:'pointer', fontSize:11.5 },
  card: { background:G.surface, border:`1px solid ${G.border2}`, borderRadius:8, padding:'9px 11px', marginBottom:8 },
}

export default function OfertareCitireLocala({ licitatieId, docs, reloadKey, showToast, onTerminata }) {
  const [stare, setStare] = useState(null)   // { licId, cereri, plafon } | { licId, lipsa:true } | { licId, eroare }
  const [busy, setBusy] = useState(false)
  const [eroareActiune, setEroareActiune] = useState(null)
  const gen = useRef(0)                       // L24: doar ultima încărcare, pe licitația curentă, își aplică rezultatul
  const licCurenta = useRef(licitatieId)      // (#1486 r7) o acțiune întârziată pe altă licitație nu mai atinge starea / reîncărcarea
  licCurenta.current = licitatieId
  // (#1486 r8) o cerere care trece din „vie” într-o stare finală (text scris / eșec / anulată / depășită) schimbă documentul: părintele își
  // reîncarcă lista (statusul, textul, proveniența). Doar pe ACEEAȘI licitație, între două încărcări reușite ale ei.
  const ultimeleVii = useRef({ licId: null, ids: new Set() })
  const laTerminare = useRef(onTerminata)
  laTerminare.current = onTerminata
  const toast = (m, t) => (showToast ? showToast(m, t) : null)

  const incarca = useCallback(async () => {
    if (!licitatieId) return
    const g = ++gen.current, lic = licitatieId
    const [rc, rp] = await Promise.all([
      incarcaCereri(supabase, lic).catch(e => ({ ok: false, eroare: e?.message || 'eroare de rețea' })),
      supabase.from('ofertare_ocrl_plafon').select('plafon_usd, rezervat_usd, consumat_usd, activ, aprobat_la, oprit_la')
        .eq('licitatie_id', lic).maybeSingle().then(r => r, e => ({ data: null, error: { message: e?.message || 'eroare de rețea' } })),
    ])
    if (g !== gen.current) return
    if (rc.lipsa || esteLipsa(rp.error)) { setStare({ licId: lic, lipsa: true }); return }
    if (!rc.ok || rp.error) { setStare({ licId: lic, eroare: rc.eroare || rp.error?.message || 'eroare' }); return }
    setStare({ licId: lic, cereri: rc.cereri, plafon: rp.data || null })
    const acumVii = new Set((rc.cereri || []).filter(c => CERERE_VIE.includes(c.stare)).map(c => c.id))
    const inainte = ultimeleVii.current
    const terminate = inainte.licId === lic && [...inainte.ids].some(id => !acumVii.has(id))
    ultimeleVii.current = { licId: lic, ids: acumVii }
    if (terminate && licCurenta.current === lic && laTerminare.current) laTerminare.current()
  }, [licitatieId])
  useEffect(() => { setStare(null); setEroareActiune(null); setBusy(false) }, [licitatieId])
  useEffect(() => { incarca() }, [incarca, reloadKey])
  useEffect(() => () => { gen.current++ }, [])   // demontare: un răspuns întârziat nu mai scrie nimic

  const curent = stare?.licId === licitatieId ? stare : null
  const vii = (curent?.cereri || []).filter(c => CERERE_VIE.includes(c.stare))
  // cât timp serverul AI are cereri vii pe licitație: reîmprospătare la 30 s (oprită la demontare / schimbarea licitației)
  useEffect(() => {
    if (!vii.length) return
    const t = setInterval(incarca, 30000)
    return () => clearInterval(t)
  }, [vii.length, incarca])

  if (!curent || curent.lipsa) return null
  if (curent.eroare) return <div style={{ ...S.card, color:G.red, fontSize:12 }}>⚠️ Citirea locală (scanate): starea nu s-a putut încărca — {curent.eroare}. <button style={S.btn} onClick={incarca}>↻ Reîncearcă</button></div>
  const peDoc = ultimaPeDocument(curent.cereri)
  if (!peDoc.size && !curent.plafon) return null
  const nume = new Map((docs || []).map(d => [d.id, String(d.nume_original || '').split('/').pop()]))
  const acum = Date.now()

  const opresteVerificarea = async () => {
    if (busy || !window.confirm('Oprești verificarea automată a diferențelor pe licitația asta? Citirea locală continuă gratuit; diferențele nerezolvate merg la om.')) return
    const lic = licitatieId
    setBusy(true); setEroareActiune(null)
    const { data, error } = await supabase.rpc('fn_ofertare_ocrl_plafon_opreste', { p_licitatie_id: lic })
    if (licCurenta.current !== lic) return   // s-a trecut pe altă licitație între timp: rezultatul nu mai privește ecranul curent
    setBusy(false)
    if (error) { setEroareActiune('Oprirea nu s-a făcut: ' + error.message); await incarca(); return }
    toast(data?.oprite ? 'Verificarea automată a fost oprită' : 'Verificarea automată era deja oprită', 'ok'); incarca()
  }
  const anuleaza = async (c) => {
    if (busy || !window.confirm(`Anulezi citirea locală pentru „${nume.get(c.document_id) || '#' + c.document_id}”? Documentul revine la „neprocesat”; ce s-a cheltuit rămâne în evidență.`)) return
    const lic = licitatieId
    setBusy(true); setEroareActiune(null)
    const { error } = await supabase.rpc('fn_ofertare_ocrl_anuleaza', { p_cerere_id: c.id })
    if (licCurenta.current !== lic) return   // s-a trecut pe altă licitație între timp
    setBusy(false)
    if (error) { setEroareActiune('Anularea nu s-a făcut: ' + error.message); await incarca(); return }
    toast('Cererea de citire locală a fost anulată', 'ok'); incarca()
  }

  const randuri = [...peDoc.values()].sort((a, b) => (CERERE_VIE.includes(b.stare) - CERERE_VIE.includes(a.stare)) || b.id - a.id)
  return (
    <div style={S.card}>
      <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap', marginBottom:6 }}>
        <span style={{ fontSize:12.5, fontWeight:800, color:G.text }}>🖨️ Citire locală (scanate)</span>
        <span style={{ fontSize:11, color:G.muted }}>doi cititori pe serverul firmei · {vii.length} în lucru · {peDoc.size} documente</span>
        <button style={{ ...S.btn, marginLeft:'auto' }} disabled={busy} onClick={incarca} title="Reîncarcă starea de pe server">↻</button>
      </div>
      <div style={{ fontSize:11.5, color: curent.plafon?.activ ? G.muted : G.orange, marginBottom:6, display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
        <span>💲 Verificarea automată a diferențelor: {rezumatPlafon(curent.plafon) || 'fără plafon aprobat (citire locală fără verificare automată)'}</span>
        {curent.plafon?.activ && <button style={{ ...S.btn, color:G.red, borderColor:G.red + '66' }} disabled={busy} onClick={opresteVerificarea}>⏹ Oprește verificarea automată</button>}
      </div>
      {eroareActiune && <div style={{ fontSize:11.5, color:G.red, marginBottom:6 }}>⚠️ {eroareActiune}</div>}
      <div style={{ display:'grid', gap:3, maxHeight:180, overflowY:'auto' }}>
        {randuri.map(c => (
          <div key={c.id} style={{ display:'flex', gap:8, alignItems:'center', fontSize:11.5 }}>
            <span style={{ flex:'0 1 40%', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', color:G.text }} title={nume.get(c.document_id) || ''}>
              {c.critic ? '★ ' : ''}{nume.get(c.document_id) || `document #${c.document_id}`}
            </span>
            <span style={{ flex:1, color: cerereBlocata(c, acum) ? G.orange : c.stare === 'scrisa' ? G.green : ['esuata', 'depasita'].includes(c.stare) ? G.orange : G.muted }}>
              {eticheteCerere(c, acum)}
            </span>
            {cerereBlocata(c, acum) && <button style={{ ...S.btn, color:G.red, borderColor:G.red + '66' }} disabled={busy} onClick={() => anuleaza(c)}>Anulează</button>}
          </div>
        ))}
      </div>
      <div style={{ fontSize:10.5, color:G.dim, marginTop:6 }}>★ = fișa de date / răspunsuri la clarificări / formulare (citite primele). Textul scanat intră „neverificat”: cifrele se confirmă pe document.</div>
    </div>
  )
}
