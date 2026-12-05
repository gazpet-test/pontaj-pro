import { useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase.js'
import { aplicaIntentie, citesteCentralizator, intentiiLocale, mesajCuRandExcel, pregatesteIntentie, randuriDeImportat, scrieIntentie, shaFisier,
  stergeIntentie } from './lib/izoSubcontractor.js'

// PR6 — „Pachet de la subcontractor”: o fereastră, ambele fișiere obligatorii, preview cu parserul existent, două încărcări fără upsert,
// apoi UN SINGUR apel fn_sud_subcontr_pachet_creeaza (antet + marcaj + toate rândurile, într-o tranzacție pe server).
// L05: intenția (cheia + payloadul exact) se salvează local ÎNAINTEA încărcărilor și rămâne până la un rezultat cert; la rezultat necunoscut
// se reia cu ACEEAȘI cheie. Componenta se montează cu key proiect/tronson.
const input = { display:'block', width:'100%', padding:8, margin:'4px 0 12px', background:'#0D1117', color:'#E6EDF3', border:'1px solid #30363D', borderRadius:6, boxSizing:'border-box' }
const btn = { padding:'8px 14px', borderRadius:6, border:'1px solid #30363D', background:'#21262D', color:'#E6EDF3', cursor:'pointer', marginRight:8 }
const btnP = { ...btn, background:'#238636', borderColor:'#2EA043' }
export default function IzoSubcontractorModal({ proiectId, tronson, onClose, onSuccess }) {
  const [cod, setCod] = useState(''), [rev, setRev] = useState('0'), [nume, setNume] = useState('')
  const [pdf, setPdf] = useState(null), [excel, setExcel] = useState(null), [parsed, setParsed] = useState(null)
  const [intentie, setIntentie] = useState(null), [busy, setBusy] = useState(false), [mesaj, setMesaj] = useState(''), [gata, setGata] = useState(false)
  const [renunta, setRenunta] = useState(false), [corupte, setCorupte] = useState([]), [altele, setAltele] = useState(0)
  const gen = useRef(0), excelGen = useRef(0), pending = useRef(false), user = useRef(null)
  // Intențiile nereconciliate ale acestui utilizator pe tronson (din orice filă): prima se afișează, restul se numără; cele ilizibile blochează.
  function incarcaLocale() {
    const { intentii, corupte: rele } = intentiiLocale(localStorage, user.current, proiectId, tronson.id)
    setCorupte(rele); setAltele(Math.max(0, intentii.length - 1)); setIntentie(intentii[0] || null)
    return { prima: intentii[0] || null, rele }
  }
  const mesajIntentie = i => i.faza === 'rpc' ? 'Există o intenție cu rezultat de verificat. Reia verificarea pe server.'
    : 'Încărcare întreruptă. Selectează din nou aceleași fișiere pentru a relua încărcarea.'
  useEffect(() => {
    const token = ++gen.current
    supabase.auth.getUser().then(({ data, error }) => {
      if (token !== gen.current) return
      if (error || !data?.user?.id) { setMesaj('Sesiunea nu poate fi verificată'); return }
      user.current = data.user.id
      try {
        const { prima, rele } = incarcaLocale()
        if (rele.length) setMesaj('O intenție salvată nu poate fi citită. Nu se poate porni un import nou până nu renunți la ea.')
        else if (prima) setMesaj(mesajIntentie(prima))
      } catch { setMesaj('Intențiile salvate nu pot fi citite. Nu se poate porni un import nou.'); pending.current = true }
    }).catch(() => { if (token === gen.current) setMesaj('Sesiunea nu poate fi verificată') })
    return () => { gen.current++; excelGen.current++ }
  }, [proiectId, tronson.id])
  const persist = i => { scrieIntentie(localStorage, i); setIntentie(i) }
  async function alegeExcel(file) {
    const token = ++excelGen.current, generatie = gen.current
    setExcel(file); setParsed(null); setMesaj('')
    if (!file) return
    try { const p = await citesteCentralizator(file, tronson.cod); if (token === excelGen.current && generatie === gen.current) setParsed(p) }
    catch (e) { if (token === excelGen.current && generatie === gen.current) setMesaj(e.message) }
  }
  async function salveaza() {
    if (pending.current) return
    pending.current = true; setBusy(true); setMesaj(''); setRenunta(false)
    const token = gen.current
    try {
      if (!user.current) throw new Error('Sesiunea încă nu este verificată')
      let i = intentie
      if (!i) {
        // altă filă poate fi salvat între timp o intenție pe același tronson: se reia aceea, nu se pornește una nouă peste ea
        const { prima, rele } = incarcaLocale()
        if (rele.length) throw new Error('O intenție salvată nu poate fi citită. Renunță la ea înainte de un import nou.')
        if (prima) throw new Error('Există o intenție nereconciliată (posibil din altă filă). ' + mesajIntentie(prima))
        i = await pregatesteIntentie({ user:user.current, proiect:proiectId, tronson:tronson.id, cod, revizie:rev === '' ? NaN : Number(rev), subcontractor:nume, pdf, excel, parsed })
        if (token !== gen.current) return
        persist(i) // L05: înaintea oricărei încărcări; lipsa spațiului local oprește totul aici
      }
      if (i.faza === 'upload') {
        if (!pdf || !excel) throw new Error('Selectează aceleași fișiere PDF și Excel pentru a relua încărcarea')
        for (const [file, tip] of [[pdf, 'pdf'], [excel, 'excel']]) {
          const expected = i.payload[`p_${tip}_sha256`]
          if (await shaFisier(file) !== expected) throw new Error('Fișier diferit de intenția salvată')
          if (token !== gen.current) return
          const path = i.payload[`p_${tip}_path`]
          // Fără upsert. La eroare (inclusiv „există deja” după un răspuns pierdut) obiectul se verifică prin conținut.
          const bucket = supabase.storage.from('izo-sud-doc')
          const { error } = await bucket.upload(path, file, { upsert:false, contentType:tip === 'pdf' ? 'application/pdf' : /\.xls$/i.test(file.name) ? 'application/vnd.ms-excel' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
          if (token !== gen.current) return
          if (error) {
            const check = await bucket.download(path)
            if (token !== gen.current) return
            if (check.error || !check.data || await shaFisier(check.data) !== expected) throw new Error('Încărcarea nu este confirmată. Reia cu aceleași fișiere; nimic nu a fost șters.')
          }
        }
        if (token !== gen.current) return
        i = { ...i, faza:'rpc' }; persist(i) // înainte de RPC: payloadul și cheia exacte
      }
      const r = await aplicaIntentie(supabase, i)
      if (token !== gen.current) return
      // la rezultat cert se șterge DOAR intrarea acestei intenții; ale altor file rămân
      if (r.stare === 'succes') {
        stergeIntentie(localStorage, i); const { prima } = incarcaLocale(); setGata(true)
        setMesaj(`Pachet ${r.rezultat.cod_document || ''} creat integral: ${r.rezultat.nr_randuri} rânduri, marcat ca pachet de la subcontractor.`
          + (prima ? ' Mai există o intenție nereconciliată pe tronson: redeschide fereastra ca s-o reiei.' : ''))
        onSuccess(r.rezultat)
      } else if (r.stare === 'refuz') {
        stergeIntentie(localStorage, i); incarcaLocale()
        setMesaj('Import refuzat integral (nimic scris): ' + mesajCuRandExcel(r.mesaj, i.randuriExcel))
      } else setMesaj(mesajCuRandExcel(r.mesaj, i.randuriExcel))
    } catch (e) { if (token === gen.current) setMesaj(e.message) }
    finally { if (token === gen.current) { pending.current = false; setBusy(false) } }
  }
  // Ieșirea explicită din intenția locală (cerută de om, cu confirmare). Pe server nu se șterge nimic; un import repetat al aceluiași
  // cod + revizie e refuzat de server („există deja”), deci renunțarea nu poate dubla pachetul.
  function renuntaLaIntentie() {
    if (!renunta) { setRenunta(true); return }
    // doar intenția afișată (sau intrările ilizibile ale acestui tronson); intențiile altor file nu se ating
    try {
      if (intentie) stergeIntentie(localStorage, intentie)
      else for (const k of corupte) localStorage.removeItem(k)
      incarcaLocale()
    } catch { setMesaj('Intenția locală nu a putut fi ștearsă.'); return }
    pending.current = false; setRenunta(false)
    setMesaj('Intenția locală a fost abandonată. Reîncarcă lista pachetelor ca să vezi dacă pachetul a fost creat.')
  }
  const inghetat = busy || !!intentie || gata
  const deImportat = parsed ? randuriDeImportat(parsed) : []
  return <div role="dialog" aria-modal="true" aria-label="Pachet de la subcontractor" style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.75)', zIndex:9100, display:'grid', placeItems:'center' }}>
    <div style={{ background:'#161B22', color:'#E6EDF3', padding:24, borderRadius:12, border:'1px solid #30363D', maxHeight:'90vh', overflow:'auto', width:'min(850px, 95vw)' }}>
      <h2 style={{ marginTop:0 }}>📦 Pachet de la subcontractor · {tronson.cod}</h2>
      <p style={{ color:'#8B949E', fontSize:13 }}>PDF-ul aprobat și centralizatorul Excel sunt obligatorii. Codul real are forma numerotării proiectului
        (ex. 30_GAZ_CTG1_DWG_00027); revizia se scrie separat. Pachetul, marcajul și toate rândurile se creează împreună sau deloc.</p>
      <label>Cod document real<input aria-label="Cod document real" style={input} disabled={inghetat} value={intentie?.payload.p_cod_document ?? cod} onChange={e => setCod(e.target.value)} /></label>
      <label>Revizie<input aria-label="Revizie" style={input} type="number" min="0" max="999" disabled={inghetat} value={intentie?.payload.p_revizie ?? rev} onChange={e => setRev(e.target.value)} /></label>
      <label>Subcontractor<input aria-label="Subcontractor" style={input} disabled={inghetat} value={intentie?.payload.p_subcontractor ?? nume} onChange={e => setNume(e.target.value)} /></label>
      <label>PDF aprobat<input aria-label="PDF aprobat" style={input} type="file" accept=".pdf" disabled={busy || gata || intentie?.faza === 'rpc'} onChange={e => setPdf(e.target.files[0] || null)} /></label>
      <label>Centralizator Excel<input aria-label="Centralizator Excel" style={input} type="file" accept=".xlsx,.xls" disabled={busy || gata || intentie?.faza === 'rpc'} onChange={e => alegeExcel(e.target.files[0] || null)} /></label>
      {parsed && <><p>{deImportat.length} rânduri de importat · {parsed.summary.totalLungime.toFixed(2)} m · document în Excel: {parsed.summary.codExcel || 'nespecificat'}
        {parsed.summary.separator > 0 && <> · {parsed.summary.separator} separatoare (goluri) nu se importă, ca la importul obișnuit</>}</p>
        <div style={{ maxHeight:240, overflow:'auto' }}><table style={{ fontSize:12, borderCollapse:'collapse', width:'100%' }}><thead><tr><th>Rând Excel</th><th>Tip</th><th>Serie</th><th>Sudură</th><th>Lungime m</th></tr></thead><tbody>
          {deImportat.map(r => <tr key={r._row}><td>{r._row}</td><td>{r.tip_rand}</td><td>{r.serie_unica}</td><td>{r.sudura_cod}</td><td>{r.lungime_m}</td></tr>)}
        </tbody></table></div></>}
      {mesaj && <p role="status" style={{ color:'#D29922' }}>{mesaj}</p>}
      {altele > 0 && <p style={{ color:'#D29922', fontSize:13 }}>Încă {altele} {altele === 1 ? 'intenție nereconciliată' : 'intenții nereconciliate'} pe acest tronson (din alte file / sesiuni): se reiau după aceasta.</p>}
      <div style={{ marginTop:12 }}>
        <button style={btn} disabled={busy} onClick={onClose}>Închide</button>
        {!gata && <button style={btnP} disabled={busy || (!intentie && (!parsed || !pdf))} onClick={salveaza}>{busy ? 'Se verifică…' : intentie?.faza === 'rpc' ? 'Reia verificarea' : intentie ? 'Reia încărcarea' : 'Creează pachetul integral'}</button>}
        {(intentie || corupte.length > 0) && !busy && !gata && <button style={btn} onClick={renuntaLaIntentie}>{renunta ? 'Confirm: renunț la intenția locală' : 'Renunță la intenția locală'}</button>}
      </div>
    </div>
  </div>
}
