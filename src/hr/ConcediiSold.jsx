// HR → Concedii → „Sold zile CO” (20270310b): câte zile de concediu mai are fiecare angajat activ în anul ales.
// Datele vin din fn_hr_concediu_sold (doar HR / owner, refuz explicit altfel). Logica (normalizare, sortare, totaluri) în concediiSold.js.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { anCurentRo, citesteSoldPaginat, PAS_SOLD, normalizeazaSold, sorteazaSold, filtreazaSold, totaluriSold, zileFaraCerere, stareSold, mesajEroareSold } from './concediiSold.js'

const G = {
  surface:'#161B22', card2:'#21262D', text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681', border:'#30363D',
  green:'#2EA043', yellow:'#D29922', orange:'#F0883E', red:'#F85149', hr:'#F778BA',
}
const S = {
  input: { padding:'8px 10px', background:G.card2, border:`1px solid ${G.border}`, borderRadius:8, color:G.text, fontSize:13 },
  btnS:  { padding:'8px 12px', background:'transparent', color:G.muted, border:`1px solid ${G.border}`, borderRadius:8, fontSize:13, cursor:'pointer' },
  th:    { textAlign:'right', padding:'8px 10px', fontSize:11, fontWeight:700, color:G.muted, textTransform:'uppercase', letterSpacing:0.4, borderBottom:`1px solid ${G.border}` },
  td:    { textAlign:'right', padding:'7px 10px', fontSize:13, color:G.text, borderBottom:`1px solid ${G.border}55` },
}
const CULOARE = { depasit: G.red, putin: G.yellow, ok: G.green }

// reloadKey: crește la fiecare reîncărcare a listei de cereri din ecranul Concedii (creare, ștergere, schimbarea perioadei, semnare...),
// ca soldul să nu rămână cel vechi (L24, review r5)
export default function ConcediiSold({ employees = [], fltEmp = '', reloadKey = 0 }) {
  const anAzi = anCurentRo()
  const [an, setAn] = useState(anAzi)
  const [stare, setStare] = useState({ incarcare: true, eroare: null, randuri: [], invalide: 0 })
  const [ordine, setOrdine] = useState('ramase')
  const [cauta, setCauta] = useState('')
  const genRef = useRef(0)
  const ctrlRef = useRef(null)

  const numeDupaId = useMemo(() => Object.fromEntries(employees.map(e => [e.id, e.name])), [employees])

  // L24: doar ultima încărcare (anul curent, ultima reîncărcare cerută) se aplică, iar cea veche se OPREȘTE (review jak r3): o încărcare
  // nouă, schimbarea anului, reîncărcarea sau demontarea anulează controlerul încărcării de dinainte -> bucla de pagini nu mai cere nimic,
  // cererea în zbor e anulată. L18: eroarea se arată, nu devine listă goală; L23: pagini keyset pe angajat_id până la pagina goală.
  const incarca = useCallback(async (anCerut) => {
    const g = ++genRef.current
    ctrlRef.current?.abort()
    const ctrl = new AbortController()
    ctrlRef.current = ctrl
    setStare(s => ({ ...s, incarcare: true, eroare: null }))
    const res = await citesteSoldPaginat((dupa, pas, signal) => {
      let q = supabase.rpc('fn_hr_concediu_sold', { p_an: anCerut }).order('angajat_id', { ascending: true }).limit(pas)
      if (dupa != null) q = q.gt('angajat_id', dupa)
      return q.abortSignal(signal)
    }, PAS_SOLD, { signal: ctrl.signal })
    if (res.anulat || g !== genRef.current) return
    if (res.error) { setStare({ incarcare: false, eroare: mesajEroareSold(res.error), randuri: [], invalide: 0 }); return }
    const n = normalizeazaSold(res.data, anCerut)
    setStare({ incarcare: false, eroare: n.eroare, randuri: n.randuri, invalide: n.invalide })
  }, [])
  useEffect(() => { incarca(an) }, [an, incarca, reloadKey])
  useEffect(() => () => { genRef.current++; ctrlRef.current?.abort() }, [])

  const vizibile = useMemo(() => sorteazaSold(
    filtreazaSold(stare.randuri, { angajatId: fltEmp ? Number(fltEmp) : null, numeDupaId, cauta }), numeDupaId, ordine),
  [stare.randuri, fltEmp, numeDupaId, cauta, ordine])
  const tot = useMemo(() => totaluriSold(vizibile), [vizibile])

  return (
    <div style={{ background:G.surface, border:`1px solid ${G.border}`, borderRadius:12, padding:'14px 16px' }}>
      <div style={{ display:'flex', gap:10, alignItems:'center', flexWrap:'wrap', marginBottom:10 }}>
        <div style={{ fontWeight:700, color:G.text, fontSize:15 }}>📊 Sold zile concediu de odihnă</div>
        <select value={an} onChange={e => setAn(Number(e.target.value))} style={S.input} aria-label="Anul">
          {[anAzi - 1, anAzi, anAzi + 1].map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <input value={cauta} onChange={e => setCauta(e.target.value)} placeholder="Caută angajat…" style={{ ...S.input, width:180 }} />
        <select value={ordine} onChange={e => setOrdine(e.target.value)} style={S.input} aria-label="Ordinea">
          <option value="ramase">Puține zile rămase întâi</option>
          <option value="nume">Alfabetic</option>
        </select>
        <div style={{ flex:1 }} />
        <button onClick={() => incarca(an)} style={S.btnS} disabled={stare.incarcare}>{stare.incarcare ? '⏳...' : '🔄 Reîncarcă'}</button>
      </div>
      <div style={{ fontSize:11, color:G.muted, marginBottom:10, lineHeight:1.5 }}>
        Drept anual = zilele din fișa angajatului (implicit 21). Se scad zilele lucrătoare din cererile aprobate și din cele în curs (depuse sau
        semnate de MP). Zilele rămase din anii trecuți (report) nu sunt încă în ERP: soldul e doar pentru anul ales.
      </div>
      {stare.eroare && <div style={{ padding:'10px 12px', marginBottom:10, color:G.red, background:G.red + '11', border:`1px solid ${G.red}44`, borderRadius:8, fontSize:13 }}>
        {stare.eroare} <button onClick={() => incarca(an)} style={{ ...S.btnS, marginLeft:8 }}>Reîncearcă</button></div>}
      {!stare.eroare && stare.invalide > 0 && <div style={{ padding:'8px 12px', marginBottom:10, color:G.yellow, fontSize:12 }}>
        ⚠️ {stare.invalide} rânduri au venit incomplete și nu sunt afișate.</div>}
      {stare.incarcare ? <div style={{ padding:30, textAlign:'center', color:G.muted }}>⏳ Se încarcă...</div> : stare.eroare ? null :
        vizibile.length === 0 ? <div style={{ padding:30, textAlign:'center', color:G.muted }}>Niciun angajat activ pe filtrele curente.</div> : (
        <>
          <div style={{ fontSize:12, color:G.muted, marginBottom:8 }}>
            {tot.angajati} angajați · {tot.aprobate} zile aprobate · {tot.inCurs} zile în curs
            {tot.faraCerere > 0 && <span style={{ color:G.orange }}> · {tot.faraCerere} zile CO din pontaj fără cerere</span>}
            {tot.depasiti > 0 && <span style={{ color:G.red }}> · {tot.depasiti} cu soldul depășit</span>}
          </div>
          <div style={{ overflowX:'auto' }}>
            <table style={{ width:'100%', borderCollapse:'collapse' }}>
              <thead><tr>
                <th style={{ ...S.th, textAlign:'left' }}>Angajat</th>
                <th style={S.th}>Drept {an}</th>
                <th style={S.th}>Aprobate</th>
                <th style={S.th}>În curs</th>
                <th style={S.th}>Rămase</th>
                <th style={S.th} title="Zile lucrătoare pontate CO în anul ales">CO în pontaj</th>
              </tr></thead>
              <tbody>
                {vizibile.map(r => {
                  const fara = zileFaraCerere(r)
                  return (
                    <tr key={r.angajat_id}>
                      <td style={{ ...S.td, textAlign:'left' }}>{numeDupaId[r.angajat_id] || `#${r.angajat_id}`}</td>
                      <td style={S.td}>{r.drept_zile}</td>
                      <td style={S.td}>{r.zile_aprobate}</td>
                      <td style={{ ...S.td, color: r.zile_in_curs > 0 ? G.yellow : G.dim }}>{r.zile_in_curs}</td>
                      <td style={{ ...S.td, fontWeight:700, color: CULOARE[stareSold(r)] }}>{r.zile_ramase}</td>
                      <td style={S.td}>{r.zile_co_pontaj}{fara > 0 && <span style={{ color:G.orange }} title="Zile CO din pontaj fără cerere"> ({fara} fără cerere)</span>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
