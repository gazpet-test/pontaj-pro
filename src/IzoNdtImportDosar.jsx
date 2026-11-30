// ═══════════════════════════════════════════════════════════════════════════
// IzoNdtImportDosar.jsx — Buletine NDT → „📁 Import în masă din dosar” (CTC S2, varianta A, fără migrare; decizia lui Răzvan 29.11.2026)
// MP-ul alege JSON-ul tronsonului (extractorul fără AI, scripts/ctc/ndt_import) + PDF-urile buletinelor. Potrivirea PDF ↔ JSON e prin amprenta
// SHA-256. Previzualizarea arată numărătorile ÎNAINTE de orice scriere. La „Încarcă”, fiecare buletin intră ca CIORNĂ prin fluxul existent
// (urcare în izo-ndt + fn_sud_buletin_incarca, cu laboratorul citit în p_firma), cu citirea locală păstrată la buletin (p_citiri); rândurile se confirmă apoi de MP, unul câte
// unul, în ecranul existent (fn_sud_buletin_confirma). Nimic nu se confirmă automat și nicio citire AI nu pornește de aici.
// ═══════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './lib/supabase.js'
import {
  BUCKET_NDT, valideazaFisier, sha256Hex, caleFisier, mapeazaEroareRpc, aziBucuresti, fmtData,
} from './izoBuletineNdtLogica.js'
import { citesteJsonImport, planImport, citireLocalaPentruServer, citireLocalaDinJson, descrieMotiv } from './izoNdtImportDosar.js'

const G = {
  bg:'#0D1117', card:'#161B22', text:'#E6EDF3', muted:'#8B949E', border:'#30363D', border2:'#21262D',
  green:'#2EA043', orange:'#F0883E', red:'#F85149', yellow:'#D29922', blue:'#58A6FF', purple:'#A371F7',
}
const S = {
  card: { background:G.card, borderRadius:12, border:`1px solid ${G.border}`, padding:'14px 16px' },
  btnP: { padding:'8px 14px', background:G.purple, color:'#fff', border:'none', borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:600, fontFamily:'inherit' },
  btnS: { padding:'8px 14px', background:G.card, color:G.text, border:`1px solid ${G.border}`, borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:500, fontFamily:'inherit' },
  th: { padding:'6px 8px', textAlign:'left', fontSize:11, fontWeight:700, textTransform:'uppercase', letterSpacing:'.4px', color:G.muted, background:G.card, position:'sticky', top:0 },
  td: { padding:'5px 8px', fontSize:12, color:G.text, borderTop:`1px solid ${G.border2}`, verticalAlign:'top' },
  badge: { display:'inline-block', padding:'2px 8px', borderRadius:6, fontSize:11, fontWeight:600 },
}
const Badge = ({ c, children }) => <span style={{ ...S.badge, background: c + '22', color: c }}>{children}</span>
const MAX_JSON_OCTETI = 20 * 1048576
const MAX_PDF_ALESE = 500
const BUCATA_SHA = 100

export default function ImportDosarPanel({ proiectId, tronson, buletineTronson, onInchide, onDeschide, onReincarca, onLocale }) {
  const [json, setJson] = useState(null)          // { nume, sha256, rez: citesteJsonImport(...) } | { eroare }
  const [pdfuri, setPdfuri] = useState([])        // [{ nume, sha256, file, eroare }]
  const [calcul, setCalcul] = useState(null)      // text de progres la citirea fișierelor
  const [existente, setExistente] = useState({ lista: [], eroare: null, gata: false })
  const [cheieExistente, setCheieExistente] = useState(0)
  const [rulare, setRulare] = useState({ lucru: false, rezultate: {}, oprit: null, progres: null })
  const tok = useRef(0)
  useEffect(() => () => { tok.current++ }, [])

  const date = json?.rez?.ok ? json.rez.date : null
  const shaJson = useMemo(() => (date ? [...new Set(date.buletine.map(b => b.pdf?.sha256).filter(Boolean))] : []), [date])

  // buletinele neanulate ale proiectului cu amprentele din JSON (dublura se verifică înainte de orice urcare; serverul o verifică oricum)
  useEffect(() => {
    if (!shaJson.length) { setExistente({ lista: [], eroare: null, gata: true }); return }
    let viu = true
    setExistente({ lista: [], eroare: null, gata: false })
    ;(async () => {
      const lista = []
      try {
        for (let i = 0; i < shaJson.length; i += BUCATA_SHA) {
          const { data, error } = await supabase.from('sud_buletine').select('id, tronson_id, metoda, numar, data_buletin, stare, fisier_sha256')
            .eq('proiect_id', proiectId).in('fisier_sha256', shaJson.slice(i, i + BUCATA_SHA)).neq('stare', 'anulat').order('id').limit(1000)
          if (error) throw error
          for (const x of data || []) lista.push(x)
        }
        if (viu) setExistente({ lista, eroare: null, gata: true })
      } catch (e) {
        if (viu) setExistente({ lista: [], eroare: mapeazaEroareRpc(e)?.mesaj || e?.message || String(e), gata: true })
      }
    })()
    return () => { viu = false }
  }, [proiectId, shaJson, cheieExistente])

  const plan = useMemo(() => {
    if (!date || !existente.gata) return null
    return planImport({ date, tronson, fisiere: pdfuri, existente: existente.lista, buletineTronson: Array.isArray(buletineTronson) ? buletineTronson : null, azi: aziBucuresti() })
  }, [date, tronson, pdfuri, existente, buletineTronson])

  // buletinele deja încărcate ca ciornă (fără citirea locală pe server, ex. încărcate manual): rândurile din JSON rămân în memorie pentru confirmare
  useEffect(() => {
    if (!plan || !onLocale) return
    const m = {}
    for (const b of plan.buletine) if (b.actiune === 'deschide' && b.existent?.id) m[b.existent.id] = citireLocalaDinJson(b)
    onLocale(m)
  }, [plan]) // eslint-disable-line react-hooks/exhaustive-deps

  const alegeJson = async (file) => {
    const t = ++tok.current
    setJson(null); setRulare({ lucru: false, rezultate: {}, oprit: null, progres: null })
    if (!file) return
    if (file.size > MAX_JSON_OCTETI) { setJson({ eroare: 'Fișierul JSON are peste 20 MB.' }); return }
    try {
      const octeti = await file.arrayBuffer()
      const text = new TextDecoder('utf-8', { fatal: true }).decode(octeti)
      const sha = await sha256Hex(octeti)
      if (t !== tok.current) return
      setJson({ nume: file.name, sha256: sha, rez: citesteJsonImport(text) })
    } catch (e) { if (t === tok.current) setJson({ eroare: `Fișierul nu s-a putut citi (${e?.message || e}).` }) }
  }

  const alegePdfuri = async (lista) => {
    const t = ++tok.current
    setPdfuri([]); setRulare({ lucru: false, rezultate: {}, oprit: null, progres: null })
    const files = Array.from(lista || [])
    if (files.length > MAX_PDF_ALESE) { setPdfuri([{ nume: `${files.length} fișiere`, sha256: null, eroare: `Alege cel mult ${MAX_PDF_ALESE} PDF-uri odată.` }]); return }
    const out = []
    for (let i = 0; i < files.length; i++) {
      const f = files[i]
      setCalcul(`Se calculează amprentele: ${i + 1} / ${files.length}…`)
      let eroare = valideazaFisier(f)
      let sha = null
      if (!eroare) {
        try {
          const octeti = await f.arrayBuffer()
          eroare = valideazaFisier(f, new Uint8Array(octeti, 0, Math.min(5, octeti.byteLength)))
          if (!eroare && f.name.length > 300) eroare = 'Numele fișierului are peste 300 de caractere.'
          if (!eroare) sha = await sha256Hex(octeti)
        } catch (e) { eroare = e?.message || String(e) }
      }
      if (t !== tok.current) return
      out.push({ nume: f.name, sha256: sha, file: f, eroare })
    }
    setCalcul(null)
    setPdfuri(out)
  }

  const deIncarcat = plan?.ok ? plan.buletine.filter(b => b.actiune === 'incarca' && !rulare.rezultate[b.idLocal]?.id) : []

  const incarcaToate = async () => {
    if (rulare.lucru || !deIncarcat.length || !date) return
    const nS = deIncarcat.filter(b => b.stare === 'local_sigur').length
    if (!window.confirm(`Se încarcă ${deIncarcat.length} buletine ca CIORNE pe ${tronson.cod} (${nS} cu rândurile din citirea locală, ${deIncarcat.length - nS} de citit cu AI). Nimic nu se confirmă automat: fiecare buletin îl confirmi tu, după verificarea pe PDF. Continui?`)) return
    const t = ++tok.current
    const rez = { ...rulare.rezultate }
    setRulare({ lucru: true, rezultate: rez, oprit: null, progres: `0 / ${deIncarcat.length}` })
    let oprit = null
    for (let i = 0; i < deIncarcat.length; i++) {
      const b = deIncarcat[i]
      if (t !== tok.current) return
      setRulare(r => ({ ...r, progres: `${i + 1} / ${deIncarcat.length}: ${b.metoda} ${b.numar}` }))
      const r = await incarcaUnul(b)
      if (t !== tok.current) return
      rez[b.idLocal] = r
      setRulare(x => ({ ...x, rezultate: { ...rez } }))
      // fără drept / funcția lipsă: toate celelalte ar pica la fel — se oprește aici
      if (r.tip === 'drept' || r.tip === 'lipsa_rpc') { oprit = r.mesaj; break }
    }
    if (t !== tok.current) return
    setRulare({ lucru: false, rezultate: rez, oprit, progres: null })
    setCheieExistente(k => k + 1)
    onReincarca()
  }

  // fișierele deja urcate, pe buletin (amprentă → cale + momentul urcării): o reîncercare refolosește fișierul cât e în fereastra de
  // înregistrare a serverului (o oră), ca să nu rămână copii orfane (Jakarinos r1 P2). Expirat / refuzat ca expirat = fișier nou.
  const urcate = useRef(new Map())
  const recitesteDupaAmprenta = async (b, mesaj) => {
    const r = await supabase.from('sud_buletine').select('id').eq('proiect_id', proiectId).eq('fisier_sha256', b.fisier.sha256).neq('stare', 'anulat').limit(1)
    if (!r.error && r.data?.length) return { tip: 'ok', id: Number(r.data[0].id), mesaj: 'Înregistrat (confirmat prin recitire).' }
    return { tip: 'necunoscut', mesaj: mesaj + (r.error ? ' Nici recitirea nu a mers: verifică lista înainte să reîncerci.' : ' Buletinul nu apare în bază: poți reîncerca (se refolosește fișierul deja urcat).') }
  }
  // un buletin: urcarea PDF-ului + înregistrarea ca ciornă. L05: un răspuns necunoscut (rețea / 5xx / excepție după urcare) se lămurește
  // recitind după amprentă, nu repetând orbește; serverul refuză oricum a doua înregistrare a aceleiași amprente.
  const incarcaUnul = async (b) => {
    let urcat = false
    try {
      const u = urcate.current.get(b.fisier.sha256)
      let path = u && Date.now() - u.la < 50 * 60 * 1000 ? u.path : null
      if (!path) {
        path = caleFisier(proiectId, tronson.id, crypto.randomUUID())
        const up = await supabase.storage.from(BUCKET_NDT).upload(path, b.fisier.file, { contentType: 'application/pdf', upsert: false })
        if (up.error) return { tip: 'urcare', mesaj: `PDF-ul nu s-a putut urca: ${up.error.message}` }
        urcate.current.set(b.fisier.sha256, { path, la: Date.now() })
      }
      urcat = true
      const { data, error, status } = await supabase.rpc('fn_sud_buletin_incarca', {
        p_tronson: tronson.id, p_metoda: b.metoda, p_numar: b.numar, p_data: b.data, p_firma: b.laborator ?? null,
        p_fisier_path: path, p_fisier_nume: b.fisier.nume, p_sha256: b.fisier.sha256,
        p_citiri: citireLocalaPentruServer(b, { jsonSha256: json.sha256, extractor: date.extractor }), p_forteaza_motiv: null,
      })
      if (!error && data != null) return { tip: 'ok', id: Number(data) }
      const m = mapeazaEroareRpc(error || { message: 'răspuns gol' }, status)
      if (m.tip === 'fisier_expirat') urcate.current.delete(b.fisier.sha256)
      if (m.tip === 'fisier_dublura' && m.id) return { tip: 'deja', id: m.id, mesaj: m.mesaj }
      if (m.tip === 'necunoscut') return await recitesteDupaAmprenta(b, m.mesaj)
      return m
    } catch (e) {
      // excepție după urcare: înregistrarea poate să fi trecut → necunoscut, lămurit prin recitire (nu „eroare” sigură)
      if (urcat) {
        try { return await recitesteDupaAmprenta(b, `Răspunsul serverului nu a ajuns (${e?.message || e}).`) } catch { /* mai jos */ }
        return { tip: 'necunoscut', mesaj: `Nu se știe dacă buletinul s-a înregistrat (${e?.message || e}): verifică lista înainte să reîncerci.` }
      }
      return { tip: 'eroare', mesaj: e?.message || String(e) }
    }
  }

  const n = plan?.numaratori
  const fisierInput = (eticheta, props) => (
    <label style={{ display:'flex', flexDirection:'column', gap:4, fontSize:12, color:G.muted }}>{eticheta}<input type="file" disabled={rulare.lucru} {...props} /></label>
  )
  return (
    <div style={{ ...S.card, borderColor:G.blue + '88' }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10 }}>
        <b>📁 Import în masă din dosar · {tronson.cod}</b>
        <button style={S.btnS} onClick={onInchide} disabled={rulare.lucru}>Închide</button>
      </div>
      <div style={{ fontSize:12, color:G.muted, marginBottom:10, lineHeight:1.5 }}>
        Buletinele vechi din dosar, citite pe serverul firmei (fără cost). Alegi fișierul <b>ndt_import_{tronson.cod}.json</b> și PDF-urile buletinelor
        din același folder. Fiecare buletin intră ca <b>ciornă</b>; rândurile citite sigur se precompletează, iar tu le confirmi pe fiecare, cu PDF-ul alături.
        Doar buletinele marcate „AI necesar” se citesc cu AI, la apăsarea ta.
      </div>
      <div style={{ display:'flex', flexWrap:'wrap', gap:16 }}>
        {fisierInput('1. JSON-ul tronsonului', { accept: 'application/json,.json', onChange: e => alegeJson(e.target.files?.[0] || null), 'aria-label': 'JSON import' })}
        {fisierInput('2. PDF-urile buletinelor (poți alege mai multe)', { accept: 'application/pdf,.pdf', multiple: true, onChange: e => alegePdfuri(e.target.files), 'aria-label': 'PDF-uri import' })}
      </div>
      {calcul && <div style={{ fontSize:12, color:G.muted, marginTop:6 }}>{calcul}</div>}
      {json?.eroare && <div style={{ fontSize:12, color:G.red, marginTop:6 }}>{json.eroare}</div>}
      {json?.rez && !json.rez.ok && <div style={{ fontSize:12, color:G.red, marginTop:6 }}>JSON-ul nu poate fi folosit:<ul style={{ margin:'4px 0' }}>{json.rez.erori.slice(0, 20).map((e, i) => <li key={i}>{e}</li>)}</ul>{json.rez.erori.length > 20 && `… și încă ${json.rez.erori.length - 20}`}</div>}
      {date && <div style={{ fontSize:12, color:G.muted, marginTop:6 }}>JSON: {json.nume} · tronson {date.tronson.cod} · {date.buletine.length} buletine{date.generatLa ? ` · generat ${date.generatLa}` : ''}{date.extractor ? ` · extractor v${date.extractor.versiune}` : ''}</div>}
      {existente.eroare && <div style={{ fontSize:12, color:G.red, marginTop:6 }}>Buletinele existente nu s-au putut verifica ({existente.eroare}): importul e oprit până se pot citi.</div>}

      {plan && !existente.eroare && (
        <>
          {plan.erori.map((e, i) => <div key={i} style={{ fontSize:12, color:G.red, marginTop:6 }}>{e}</div>)}
          <div style={{ display:'flex', flexWrap:'wrap', gap:8, margin:'10px 0', fontSize:12 }} aria-label="Numărători">
            <Badge c={G.text}>{n.total} buletine în JSON</Badge>
            <Badge c={G.green}>{n.local_sigur} sigure din citirea locală</Badge>
            <Badge c={G.orange}>{n.ai_necesar} de citit cu AI</Badge>
            <Badge c={G.purple}>{n.de_incarcat} de încărcat acum ({n.randuri_de_incarcat} rânduri)</Badge>
            <Badge c={G.blue}>{n.deja_ciorna} deja ciorne</Badge>
            <Badge c={G.muted}>{n.blocate} nu se încarcă</Badge>
            <Badge c={n.fisiere_nefolosite ? G.yellow : G.muted}>{n.fisiere_alese} PDF-uri alese, {n.fisiere_nefolosite} nefolosite</Badge>
          </div>
          <div style={{ overflow:'auto', maxHeight:'45vh', border:`1px solid ${G.border2}`, borderRadius:8 }}>
            <table style={{ width:'100%', borderCollapse:'collapse' }}>
              <thead><tr>{['Metodă', 'Număr', 'Data', 'Citire locală', 'Rânduri', 'PDF', 'Ce se face', 'Rezultat'].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
              <tbody>{plan.buletine.map(b => {
                const r = rulare.rezultate[b.idLocal]
                const idDeschis = r?.id || (b.actiune === 'deschide' ? b.existent?.id : null)
                return (
                  <tr key={b.idLocal}>
                    <td style={S.td}><b>{b.metoda || '?'}</b>{b.metodaDocument && b.metodaDocument !== b.metoda && <span style={{ color:G.muted }}> ({b.metodaDocument})</span>}</td>
                    <td style={S.td}>{b.numar || '?'}{b.laborator && <div style={{ color:G.muted, fontSize:11 }}>{b.laborator}</div>}</td>
                    <td style={S.td}>{fmtData(b.data)}</td>
                    <td style={S.td}>{b.stare === 'local_sigur' ? <Badge c={G.green}>sigură</Badge>
                      : <span title={b.motive.map(descrieMotiv).join('\n')}><Badge c={G.orange}>AI necesar</Badge><div style={{ color:G.muted, fontSize:11 }}>{b.motive.slice(0, 2).map(descrieMotiv).join('; ')}{b.motive.length > 2 ? ' …' : ''}</div></span>}</td>
                    <td style={S.td}>{b.randuri.length}</td>
                    <td style={S.td}>{b.fisier ? <span title={b.fisier.sha256}>✓ {b.fisier.nume}</span> : <span style={{ color:G.muted }}>{b.pdf?.nume || '—'}</span>}</td>
                    <td style={S.td}>{b.actiune === 'incarca' ? <span style={{ color:G.purple }}>se încarcă ca ciornă</span> : <span style={{ color: b.actiune === 'deschide' ? G.blue : G.muted }}>{b.motiv}</span>}
                      {b.avertismente.map((a, i) => <div key={i} style={{ color:G.yellow, fontSize:11 }}>{a}</div>)}</td>
                    <td style={S.td}>
                      {r && (r.tip === 'ok' || r.tip === 'deja') && <span style={{ color:G.green }}>✓ #{r.id}{r.mesaj ? ` · ${r.mesaj}` : ''}</span>}
                      {r && r.tip !== 'ok' && r.tip !== 'deja' && <span style={{ color: r.tip === 'necunoscut' ? G.yellow : G.red }}>{r.mesaj}</span>}
                      {idDeschis && <div><button style={{ ...S.btnS, padding:'2px 8px', fontSize:11, marginTop:3 }} onClick={() => onDeschide(idDeschis, tronson.id)} disabled={rulare.lucru}>Deschide pentru confirmare</button></div>}
                    </td>
                  </tr>
                )
              })}</tbody>
            </table>
          </div>
          {plan.fisiereNefolosite.length > 0 && (
            <details style={{ marginTop:8, fontSize:12, color:G.yellow }}><summary>PDF-uri alese care nu se folosesc ({plan.fisiereNefolosite.length})</summary>
              {plan.fisiereNefolosite.map((f, i) => <div key={i}>{f.nume}: {f.motiv}</div>)}</details>
          )}
          <div style={{ display:'flex', gap:10, alignItems:'center', marginTop:12, flexWrap:'wrap' }}>
            <button style={S.btnP} onClick={incarcaToate} disabled={rulare.lucru || !deIncarcat.length}>{rulare.lucru ? `Se încarcă… ${rulare.progres || ''}` : `⬆ Încarcă ${deIncarcat.length} ciorne`}</button>
            <span style={{ fontSize:12, color:G.muted }}>Nu se confirmă nimic și nu pornește nicio citire AI. Fiecare ciornă o deschizi, o verifici pe PDF și o confirmi.</span>
          </div>
          {rulare.oprit && <div style={{ fontSize:12, color:G.red, marginTop:6 }}>Importul s-a oprit: {rulare.oprit}</div>}
        </>
      )}
      {date && !plan && !existente.eroare && <div style={{ fontSize:12, color:G.muted, marginTop:6 }}>Se verifică buletinele existente…</div>}
    </div>
  )
}
