// ════════════════════════════════════════════════════════════════════════
// IZOMETRIE — fereastra „Export INVENTAR după lansare” a unui pachet (BULETINE_NDT_SPEC §16, §21 R6–R8, §24)
// ════════════════════════════════════════════════════════════════════════
// Citește O DATĂ fotografia (toate pachetele tronsonului + rândurile, amprentele serverului, pozițiile confirmate, clasele, sudurile
// eliminate, buletinele confirmate, metodele); verificarea, alegerea clasei la graniță și generarea folosesc aceeași citire.
// Blocaj fără deblocare = documentul ar ieși greșit; blocaj cu deblocare = doar MP-ul / owner-ul, cu motiv (ca la exportul IZO).
// Excel → executie-pachete-pdf → fn_sud_export_inregistreaza(…, 'inventar', …) → istoric → descărcare. 40001 = „sursele s-au schimbat”.

import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './lib/supabase.js'
import { citesteFotografieInventar, executaExportInventar, citesteIstoricInventar, recupereazaDocumentInventar } from './izoExportInventarBd.js'
import { descarcaExportIstoric } from './izoExportIzoBd.js'
import { evalueazaExportInventar, diferenteFotografieInventar, numeExportInventar, lipsuriNerezolvate } from './lib/izoExportInventar.js'
import { grupeazaLipsuri, stareButonExport, codDocumentAfisat, MOTIV_DEBLOCARE_MIN } from './lib/izoExportIzo.js'

// Theme — aceeași paletă ca Izometrie.jsx
const G = {
  bg:'#0D1117', surface:'#161B22', text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681', border:'#30363D', border2:'#21262D',
  blue:'#1F6FEB', green:'#2EA043', yellow:'#D29922', orange:'#F0883E', red:'#F85149', purple:'#A371F7',
}
const S = {
  input: { width:'100%', background:G.bg, border:`1px solid ${G.border}`, borderRadius:8, padding:'9px 12px', color:G.text, fontSize:13, outline:'none' },
  btnP: { padding:'9px 16px', background:G.purple, color:'#fff', border:'none', borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:600 },
  btnS: { padding:'9px 16px', background:G.surface, color:G.text, border:`1px solid ${G.border}`, borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:500 },
}
const fmtDate = d => {
  if (!d) return '—'
  const dt = new Date(d)
  return `${String(dt.getDate()).padStart(2, '0')}.${String(dt.getMonth() + 1).padStart(2, '0')}.${dt.getFullYear()}`
}
const CULOARE_GRUPA = { blocaj: G.red, deblocabil: G.orange, avertisment: G.yellow }
// etichetele codurilor (doar afișare; regulile sunt în src/exportInventarXlsx.js / src/lib/izoExportInventar.js)
const ETICHETE = {
  fara_coordonate: 'Sudură fără coordonate confirmate', fara_clasa: 'Sudură fără clasă de locație', fara_poz_km: 'Sudură fără POZ KM',
  clasa_la_granita: 'Sudură la granița a două clase', element_fara_serie: 'Element fără serie', element_fara_lungime: 'Element fără lungime',
  element_fara_sarja: 'Element fără șarjă', dimensiune_nerecunoscuta: 'Dimensiune nerecunoscută', curba_fara_unghi: 'Curbă fără unghi',
  fara_element_amonte: 'Fără element amonte', fara_element_aval: 'Fără element aval', capat_de_tronson: 'Capăt de tronson',
  coordonate_nevalide: 'Coordonate nevalide', coordonate_dublate: 'Două poziții confirmate diferite', coordonate_fara_sudura: 'Coordonate fără sudură',
  coordonate_sudura_eliminata: 'Coordonate pe sudură eliminată', sudura_eliminata: 'Sudură eliminată prin tăiere',
  sudura_dublata_in_pachete: 'Sudură în mai multe pachete', pachet_revizie_dublata: 'Pachete cu aceeași revizie', pachet_inactiv: 'Pachet înlocuit de o revizie nouă',
  pachet_fara_km_start: 'Pachet fără km start', pachet_revizie_nevalida: 'Revizie nevalidă', pozitie_dublata: 'Poziție dublată în pachet',
  cod_sudura_nevalid: 'Cod de sudură nerecunoscut', cod_alt_tronson: 'Cod de pe alt tronson', legare_fara_cod: 'Legare fără cod',
  amprenta_lipsa: 'Amprenta serverului lipsă', date_necitite: 'Date necitite', tronson_lipsa: 'Tronson necunoscut', pachet_necitit: 'Pachet necitit',
  cheie_coordonata_necitita: 'Poziție cu cheie necunoscută', cheie_eliminata_necitita: 'Sudură eliminată cu cheie necunoscută',
  clase_neconfirmate: 'Clase de locație neconfirmate', inventar_gol: 'Inventar gol', alte_pachete: 'Probleme pe alte pachete ale tronsonului',
}

export default function IzoExportInventarModal({ pachet, tronson, onClose, onSuccess, onError, onWarn, onSalt, onSurseSchimbate }) {
  // R6: verificarea și generarea folosesc ACEEAȘI citire, făcută la deschidere (și la „Redeschide verificarea”)
  const copie = () => ({ pachet: { ...pachet }, tronson: tronson ? { ...tronson } : tronson })
  const [inghetat, setInghetat] = useState(copie)
  const [totTronsonul, setTotTronsonul] = useState(false)
  const [date, setDate] = useState(null)          // null = se citește
  const [citire, setCitire] = useState(0)
  const [alegeri, setAlegeri] = useState({})      // cheie sudură → clasa aleasă la graniță
  const [bifa, setBifa] = useState(false)
  const [motiv, setMotiv] = useState('')
  const [eroare, setEroare] = useState(null)       // { text, surseSchimbate }
  const [exporting, setExporting] = useState(false)
  const [istoric, setIstoric] = useState(null)     // null = se citește; { eroare } / { data, faraDocument, eroareExporturi? }
  const [recuperez, setRecuperez] = useState(null) // id-ul exportului fără document în recuperare
  const cerere = useRef(0)
  const cerereIst = useRef(0)
  const viu = useRef(true)
  // L24: rezultatele async se aplică doar cât fereastra e montată (repus la montare: StrictMode montează de două ori)
  useEffect(() => { viu.current = true; return () => { viu.current = false } }, [])
  useEffect(() => {
    if (pachet.id !== inghetat.pachet.id || tronson?.id !== inghetat.tronson?.id) {
      cerere.current++; cerereIst.current++
      setInghetat(copie()); setDate(null); setAlegeri({}); setBifa(false); setMotiv(''); setEroare(null)
    }
  }, [pachet.id, tronson?.id, inghetat]) // eslint-disable-line

  useEffect(() => {
    const cheie = ++cerere.current
    setDate(null)
    const p = inghetat.pachet
    citesteFotografieInventar(supabase, { proiectId: p.proiect_id ?? inghetat.tronson?.proiect_id, tronsonId: p.tronson_id, pachetId: p.id, totTronsonul })
      .then(d => { if (viu.current && cheie === cerere.current) setDate(d) },
        e => { if (viu.current && cheie === cerere.current) setDate({ ok: false, eroare: e?.message || String(e), drept: {} }) })
    incarcaIstoric()
  }, [citire, totTronsonul, inghetat]) // eslint-disable-line
  function reincarca() { setEroare(null); setBifa(false); setAlegeri({}); setInghetat(copie()); setCitire(x => x + 1) }
  // istoricul (documente + exporturi înregistrate fără document): reîncărcat și după un export eșuat / necunoscut și după o recuperare
  function incarcaIstoric() {
    const cheie = ++cerereIst.current
    const id = inghetat.pachet.id
    setIstoric(null)
    citesteIstoricInventar(supabase, id, inghetat.tronson?.id)
      .then(r => { if (viu.current && cheie === cerereIst.current) setIstoric(r) },
        e => { if (viu.current && cheie === cerereIst.current) setIstoric({ eroare: e?.message || String(e) }) })
  }

  const evaluare = useMemo(() => (date ? evalueazaExportInventar({ pachet: inghetat.pachet, tronson: inghetat.tronson, date, alegeri, totTronsonul }) : null), [date, inghetat, alegeri, totTronsonul])
  const grupe = useMemo(() => grupeazaLipsuri(evaluare?.verificare), [evaluare])
  const buton = stareButonExport({ evaluare, drept: date?.drept || {}, bifa, motiv })
  const v = evaluare?.verificare
  // fără fotografie (amprentă lipsă / date necitite) motivul e primul blocaj, nu mesajul generic al exportului IZO
  const motivButon = !evaluare?.fotografie && v?.blocaje?.length ? `${v.blocaje.length} blocaje: ${v.blocaje[0].mesaj}` : buton.motiv
  const deblocabile = v && !v.blocaje.length && v.blocajeDeblocabile.length > 0
  const nerezolvate = v ? lipsuriNerezolvate(v).length : 0
  const filename = numeExportInventar(inghetat.pachet, { incomplet: nerezolvate > 0, tronson: totTronsonul ? inghetat.tronson : null })
  // R6: ultimul export inventar față de starea citită acum
  const depasit = useMemo(() => {
    if (!date?.ok || !date.ultimExport || !evaluare?.fotografie) return null
    const coduri = Object.fromEntries((date.pachete || []).map(p => [String(p.id), codDocumentAfisat(p)]))
    return { la: date.ultimExport.creat_la, dif: diferenteFotografieInventar(date.ultimExport.fotografie, evaluare.fotografie, coduri) }
  }, [date, evaluare])

  async function confirma() {
    if (exporting) return
    setEroare(null)
    setExporting(true)
    const idLaStart = inghetat.pachet.id
    const generatie = cerere.current
    try {
      const r = await executaExportInventar(supabase, { pachet: inghetat.pachet, evaluare, incomplet: buton.incomplet, motiv })
      if (!viu.current || generatie !== cerere.current) return
      if (!r.ok) {
        setEroare({ text: r.eroare, surseSchimbate: !!r.surseSchimbate })
        if (r.surseSchimbate && onSurseSchimbate) onSurseSchimbate(idLaStart)
        else incarcaIstoric()   // necunoscut (L05): exportul poate fi totuși înregistrat → apare în istoric „fără document”
        return
      }
      // descărcare locală (exportul e deja înregistrat)
      const url = URL.createObjectURL(new Blob([r.bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const a = document.createElement('a')
      a.href = url
      a.download = r.nume
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      if (r.avertisment && onWarn) onWarn(r.avertisment)
      onSuccess && onSuccess(`✓ ${r.nume} (${evaluare.randuri.length} suduri)`)
      onClose()
    } catch (e) {
      if (viu.current && generatie === cerere.current) setEroare({ text: 'Eroare export: ' + (e?.message || String(e)), surseSchimbate: false })
    } finally {
      if (viu.current) setExporting(false)
    }
  }

  async function descarca(doc) {
    const generatie = cerere.current
    const r = await descarcaExportIstoric(supabase, doc)
    if (!viu.current || generatie !== cerere.current) return
    if (!r.ok) { onError && onError(r.eroare); return }
    if (r.url) window.open(r.url, '_blank')
  }

  // export înregistrat fără rând în istoric: re-scrie rândul pentru fișierul deja urcat (nimic generat din nou)
  async function recupereaza(exp) {
    if (recuperez != null) return
    const generatie = cerere.current
    setRecuperez(exp.exportId)
    try {
      const r = await recupereazaDocumentInventar(supabase, exp)
      if (!viu.current || generatie !== cerere.current) return
      if (!r.ok) onError && onError(r.eroare)
      else onSuccess && onSuccess(r.deja ? 'Exportul avea deja rândul în istoric.' : `✓ Exportul #${exp.exportId} e din nou în istoric.`)
      incarcaIstoric()
    } catch (e) {
      if (viu.current && generatie === cerere.current) { onError && onError('Recuperare: ' + (e?.message || String(e))); incarcaIstoric() }
    } finally {
      if (viu.current) setRecuperez(null)
    }
  }

  const nrPachete = date?.pachete?.length ?? null
  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.75)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000, padding:20 }}>
      <div style={{ background:G.surface, borderRadius:12, border:`1px solid ${G.border}`, width:'100%', maxWidth:760, maxHeight:'90vh', overflowY:'auto' }}>
        {/* HEADER */}
        <div style={{ padding:'18px 24px', borderBottom:`1px solid ${G.border}`, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <div>
            <div style={{ fontSize:17, fontWeight:700, color:G.blue }}>📋 Export INVENTAR după lansare</div>
            <div style={{ fontSize:12, color:G.muted, marginTop:4, fontFamily:'monospace' }}>
              {codDocumentAfisat(inghetat.pachet)} · Tronson {inghetat.tronson?.cod}
            </div>
          </div>
          <button onClick={onClose} disabled={exporting} style={{ ...S.btnS, padding:'6px 10px' }}>✕</button>
        </div>

        <div style={{ padding:'18px 24px' }}>
          <div role="group" aria-label="Întinderea inventarului" style={{ display:'flex', gap:8, marginBottom:14 }}>
            {[['Pachet', false], ['Tot tronsonul', true]].map(([label, tot]) => <button key={label} aria-pressed={totTronsonul === tot}
              disabled={exporting || recuperez != null} style={{ ...S.btnS, borderColor: totTronsonul === tot ? G.blue : G.border }}
              onClick={() => { if (totTronsonul === tot) return; cerere.current++; cerereIst.current++; setDate(null); setTotTronsonul(tot); setAlegeri({}); setBifa(false); setMotiv(''); setEroare(null) }}>{label}</button>)}
          </div>
          {totTronsonul && evaluare?.pacheteIncluse && <div style={{ fontSize:12, color:G.muted, marginBottom:12 }}>
            Pachete incluse (revizii active): {evaluare.pacheteIncluse.map(p => codDocumentAfisat(p)).join(', ')}
          </div>}
          {/* CONȚINUT */}
          <div style={{ background:G.bg, border:`1px solid ${G.border}`, borderRadius:8, padding:14, marginBottom:14 }}>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(4, 1fr)', gap:10, fontSize:12 }}>
              <div><div style={{ color:G.muted }}>{totTronsonul ? 'Suduri pe tronson' : 'Suduri în pachet'}</div><div style={{ fontWeight:700, fontSize:16 }}>{evaluare?.info ? evaluare.info.suduriPachet : '—'}</div></div>
              <div><div style={{ color:G.muted }}>Rânduri în inventar</div><div style={{ fontWeight:700, fontSize:16 }}>{evaluare?.info ? evaluare.info.inInventar : '—'}</div></div>
              <div><div style={{ color:G.muted }}>Poziții confirmate (tronson)</div><div style={{ fontWeight:700, fontSize:16 }}>{evaluare?.info ? evaluare.info.coordonate : '—'}</div></div>
              <div><div style={{ color:G.muted }}>Pachete pe tronson</div><div style={{ fontWeight:700, fontSize:16 }}>{nrPachete ?? '—'}</div></div>
            </div>
            <div style={{ marginTop:10, paddingTop:10, borderTop:`1px solid ${G.border2}`, fontSize:12 }}>
              <div><span style={{ color:G.muted }}>Fișier:</span> <span style={{ fontFamily:'monospace', color: nerezolvate ? G.orange : G.green }}>{filename}</span></div>
              <div style={{ marginTop:4, color:G.muted }}>
                Un rând pe sudură cu coordonate confirmate: clasa de locație, elementul amonte și aval (tip, diametru, grosime, lungime, serie, șarjă), X / Y / Z.
                Elementul aval al ultimei suduri vine din pachetul următor al tronsonului. „Nr. situație de lucrări” rămâne gol până există sursa.
              </div>
            </div>
          </div>

          {/* R6: ultimul export */}
          {date?.eroareUltimExport && <div style={{ fontSize:12, color:G.orange, marginBottom:10 }}>Ultimul export inventar nu s-a putut citi ({date.eroareUltimExport}).</div>}
          {depasit && depasit.dif.length > 0 && (
            <div style={{ fontSize:12, color:G.orange, marginBottom:14, padding:'8px 12px', background:G.orange + '11', border:`1px solid ${G.orange}44`, borderRadius:6, maxHeight:160, overflowY:'auto' }}>
              <div style={{ fontWeight:700, marginBottom:4 }}>⚠ Export depășit — sursele s-au schimbat după {fmtDate(depasit.la)} ({depasit.dif.length})</div>
              {depasit.dif.slice(0, 40).map((d, i) => <div key={i}>• {d}</div>)}
              {depasit.dif.length > 40 && <div>… încă {depasit.dif.length - 40}</div>}
              <div style={{ color:G.muted, marginTop:4 }}>Exportul vechi rămâne în istoric; un export nou face versiunea curentă.</div>
            </div>
          )}
          {depasit && depasit.dif.length === 0 && <div style={{ fontSize:12, color:G.green, marginBottom:10 }}>Ultimul export inventar ({fmtDate(depasit.la)}) e la zi.</div>}

          {/* VERIFICAREA (R8) */}
          {!date && <div style={{ fontSize:13, color:G.muted, marginBottom:14 }}>⏳ Citesc pachetele tronsonului, coordonatele confirmate și clasele de locație…</div>}
          {date && date.ok === false && (
            <div style={{ background:G.red + '14', border:`1px solid ${G.red}55`, borderRadius:8, padding:12, marginBottom:14, fontSize:12, color:G.red }}>
              Datele inventarului nu s-au putut citi: {date.eroare}. Exportul e blocat.
              <button onClick={reincarca} disabled={exporting} style={{ ...S.btnS, marginLeft:10, padding:'3px 10px', fontSize:11 }}>↻ Reîncearcă</button>
            </div>
          )}
          {v && date?.ok && grupe.every(g => !g.total) && <div style={{ fontSize:13, color:G.green, marginBottom:14 }}>✓ Nicio lipsă: inventarul e complet.</div>}
          {v && grupe.filter(g => g.total).map(g => (
            <div key={g.tip} style={{ border:`1px solid ${CULOARE_GRUPA[g.tip]}55`, borderRadius:8, marginBottom:10, overflow:'hidden' }}>
              <div style={{ padding:'8px 12px', background:CULOARE_GRUPA[g.tip] + '18', color:CULOARE_GRUPA[g.tip], fontSize:13, fontWeight:700 }}>{g.titlu} — {g.total}</div>
              <div style={{ padding:'6px 12px', maxHeight:220, overflowY:'auto', fontSize:12 }}>
                {g.coduri.map(c => (
                  <details key={c.cod} open={g.tip !== 'avertisment' && c.elemente.length <= 12} style={{ marginBottom:4 }}>
                    <summary style={{ cursor:'pointer', color:G.text }}>{ETICHETE[c.cod] || c.cod} ({c.elemente.length})</summary>
                    <div style={{ padding:'4px 0 4px 14px' }}>
                      {c.elemente.slice(0, 300).map((x, i) => (
                        <div key={i} style={{ color:G.muted, padding:'1px 0' }}>
                          {x.rand != null && onSalt && (
                            <button onClick={() => onSalt(x.rand)} title="Salt la rândul din tabel"
                              style={{ ...S.btnS, padding:'0 6px', fontSize:11, marginRight:6, fontFamily:'monospace' }}>#{x.rand}</button>
                          )}
                          {x.mesaj}{x.alegere ? <span style={{ color:G.green }}> — aleasă: {x.alegere}</span> : null}
                        </div>
                      ))}
                      {c.elemente.length > 300 && <div style={{ color:G.dim }}>… încă {c.elemente.length - 300}</div>}
                    </div>
                  </details>
                ))}
              </div>
            </div>
          ))}

          {/* GRANIȚA DINTRE DOUĂ CLASE: clasa o alege omul (§15); alegerea intră în lista deblocată de MP */}
          {evaluare?.granite?.length > 0 && date?.drept?.scriere === true && (
            <div style={{ border:`1px solid ${G.orange}55`, borderRadius:8, padding:12, marginBottom:14, fontSize:12 }}>
              <div style={{ fontWeight:700, color:G.orange, marginBottom:6 }}>Suduri la granița a două clase — alege clasa</div>
              {evaluare.granite.map(gr => (
                <div key={gr.cheie} style={{ display:'flex', alignItems:'center', gap:8, padding:'2px 0' }}>
                  <span style={{ fontFamily:'monospace', minWidth:120 }}>{gr.nrSudura}</span>
                  <select aria-label={`Clasa pentru ${gr.nrSudura}`} value={gr.ales || ''} disabled={exporting}
                    onChange={e => { const val = e.target.value; setAlegeri(a => { const n = { ...a }; if (val) n[gr.cheie] = val; else delete n[gr.cheie]; return n }) }}
                    style={{ ...S.input, width:160, padding:'4px 8px', fontSize:12 }}>
                    <option value="">— fără clasă —</option>
                    {gr.optiuni.map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
              ))}
            </div>
          )}

          {/* DEBLOCAREA (§24): doar MP / owner, bifă explicită + motiv */}
          {deblocabile && (
            date?.drept?.scriere === true ? (
              <div style={{ background:G.orange + '11', border:`1px solid ${G.orange}55`, borderRadius:8, padding:12, marginBottom:14, fontSize:12 }}>
                <label style={{ display:'flex', alignItems:'center', gap:8, fontWeight:700, color:G.orange, cursor:'pointer' }}>
                  <input type="checkbox" checked={bifa} onChange={e => setBifa(e.target.checked)} disabled={exporting} />
                  Export cu documente lipsă
                </label>
                <div style={{ color:G.muted, margin:'6px 0' }}>
                  Confirmi cele {v.blocajeDeblocabile.length} lipsuri{nerezolvate ? ` (${nerezolvate} nerezolvate: fișierul va purta „INCOMPLET”; sudurile fără coordonate rămân afară)` : ' (clasele alese de tine la graniță)'}.
                  Se înregistrează cine a deblocat, când, motivul și lista; deblocarea e valabilă o oră, pentru un singur export.
                </div>
                {bifa && (
                  <textarea value={motiv} onChange={e => setMotiv(e.target.value)} disabled={exporting} rows={2}
                    placeholder={`Motivul deblocării (minim ${MOTIV_DEBLOCARE_MIN} caractere)`} style={{ ...S.input, width:'100%', fontSize:12, resize:'vertical' }} />
                )}
              </div>
            ) : (
              <div style={{ fontSize:12, color:G.orange, marginBottom:14 }}>
                Lipsesc date (coordonate / clasă). Doar managerul de proiect (sau owner-ul) poate debloca exportul{date?.drept?.scriere == null ? ' (dreptul nu s-a putut verifica)' : ''}.
              </div>
            )
          )}

          {eroare && (
            <div style={{ background:G.red + '14', border:`1px solid ${G.red}55`, borderRadius:8, padding:12, marginBottom:14, fontSize:12, color:G.red }}>
              {eroare.text}
              {eroare.surseSchimbate && <button onClick={reincarca} disabled={exporting} style={{ ...S.btnS, marginLeft:10, padding:'3px 10px', fontSize:11 }}>↻ Redeschide verificarea</button>}
            </div>
          )}

          {/* ISTORIC (doar descărcare: exportul vechi rămâne, R6) */}
          {istoric?.eroare && <div style={{ fontSize:12, color:G.orange, marginBottom:10 }}>Istoricul exporturilor inventar nu s-a putut citi ({istoric.eroare}).</div>}
          {istoric?.eroareExporturi && <div style={{ fontSize:12, color:G.orange, marginBottom:10 }}>Exporturile înregistrate nu s-au putut citi ({istoric.eroareExporturi}): un export fără rând în istoric nu se vede aici.</div>}
          {istoric?.faraDocument?.length > 0 && (
            <div style={{ marginBottom:14 }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:8, color:G.orange }}>⚠ Exporturi înregistrate fără rând în istoric ({istoric.faraDocument.length})</div>
              <div style={{ background:G.bg, border:`1px solid ${G.orange}55`, borderRadius:8, maxHeight:180, overflowY:'auto' }}>
                {istoric.faraDocument.map(exp => (
                  <div key={'e' + exp.exportId} style={{ padding:'8px 12px', borderBottom:`1px solid ${G.border2}`, display:'flex', justifyContent:'space-between', alignItems:'center', gap:6 }}>
                    <div style={{ minWidth:0, flex:1 }}>
                      <div style={{ fontSize:12, fontFamily:'monospace', color:G.text, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{exp.fisier_nume || '— fără fișier —'}</div>
                      <div style={{ fontSize:10, color:G.muted, marginTop:2 }}>{fmtDate(exp.creat_la)} · export #{exp.exportId}{exp.incomplet ? ' · cu deblocare MP' : ''}{exp.recuperabil ? '' : ' · cale de fișier nevalidă, nu se poate recupera'}</div>
                    </div>
                    {exp.recuperabil && <>
                      <button onClick={() => descarca(exp)} style={{ ...S.btnS, padding:'4px 10px', fontSize:11, borderColor:G.blue, color:G.blue }}>⬇ Descarcă</button>
                      <button onClick={() => recupereaza(exp)} disabled={recuperez != null}
                        style={{ ...S.btnS, padding:'4px 10px', fontSize:11, borderColor:G.orange, color:G.orange, opacity: recuperez != null ? 0.5 : 1 }}>
                        {recuperez === exp.exportId ? '⏳' : '↺ Trece în istoric'}
                      </button>
                    </>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {istoric?.data?.length > 0 && (
            <div style={{ marginBottom:14 }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:8, color:G.muted }}>📜 Istoric exporturi inventar ({istoric.data.length})</div>
              <div style={{ background:G.bg, border:`1px solid ${G.border}`, borderRadius:8, maxHeight:180, overflowY:'auto' }}>
                {istoric.data.map(doc => (
                  <div key={doc.id} style={{ padding:'8px 12px', borderBottom:`1px solid ${G.border2}`, display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                    <div style={{ minWidth:0, flex:1 }}>
                      <div style={{ fontSize:12, fontFamily:'monospace', color:G.text, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{doc.fisier_nume}</div>
                      <div style={{ fontSize:10, color:G.muted, marginTop:2 }}>{fmtDate(doc.uploadat_la)} · {doc.observatii}</div>
                    </div>
                    <button onClick={() => descarca(doc)} style={{ ...S.btnS, padding:'4px 10px', fontSize:11, borderColor:G.blue, color:G.blue }}>⬇ Descarcă</button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* FOOTER */}
        <div style={{ padding:'14px 24px', borderTop:`1px solid ${G.border}`, display:'flex', justifyContent:'flex-end', alignItems:'center', gap:8, flexWrap:'wrap' }}>
          {!buton.activ && motivButon && date && <span style={{ fontSize:12, color:G.muted, marginRight:'auto' }}>{motivButon}</span>}
          <button onClick={onClose} disabled={exporting} style={{ ...S.btnS, padding:'9px 18px' }}>Anulează</button>
          <button onClick={confirma} disabled={exporting || !buton.activ}
            style={{ ...S.btnP, padding:'9px 20px', background: buton.incomplet ? G.orange : G.blue, color:'#fff',
              opacity: exporting || !buton.activ ? 0.5 : 1, cursor: exporting || !buton.activ ? 'not-allowed' : 'pointer' }}>
            {exporting ? '⏳ Generez...' : buton.incomplet ? '📋 Generează cu deblocare & Descarcă' : '📋 Generează & Descarcă'}
          </button>
        </div>
      </div>
    </div>
  )
}
