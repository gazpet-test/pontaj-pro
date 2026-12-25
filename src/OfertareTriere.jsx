// ════════════════════════════════════════════════════════════════
// OfertareTriere.jsx — ETAPA 0: triere din Fișa de date (14.09.2026, cerut de Răzvan).
//
// Înainte: la orice licitație nouă colegii apăsau „Adu din SEAP" + „Procesează" și platforma citea
// TOATĂ documentația (46 fișiere la Simian, planșe de 90 MB la Potlogi) înainte ca cineva să
// decidă dacă vrem licitația. Facturile de API veneau de acolo. Înainte de platformă, trierea se
// făcea într-un Excel cu 3 coloane: cerința / ce cere / cine acoperă la Gazpet.
//
// Acum: (1) „Triere din Fișa de date" = un singur apel pe fișa de date (~0,3 USD), scoate exact
// Excel-ul ăla + verdict + clarificări de trimis; oricine din echipă o poate rula. (2) Citirea
// integrală, registrul și acoperirea le pornește DOAR ownerul sau responsabilul licitației —
// poarta e `poatePorniProcesarea` de mai jos, folosită în OfertareLicitatii.jsx.
// Trierea NU scrie în registrul de cerințe (varianta A): e o fișă ieftină, se reface liber.
// ════════════════════════════════════════════════════════════════
import { useState, useEffect } from 'react'
import * as XLSX from 'xlsx-js-style'
import { supabase } from './lib/supabase.js'
import { poateCheltuiUI } from './ofertareResponsabili.js'

const G = { bg:'#0D1117', surface:'#161B22', card:'#1C2128', border:'#30363D', border2:'#21262D',
  text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681', ofertare:'#3FB6E2', green:'#3FB950', blue:'#58A6FF',
  orange:'#F0883E', yellow:'#E3B341', red:'#F85149', purple:'#BC8CFF' }
const S = {
  btn: { padding:'7px 12px', background:G.surface, color:G.text, border:`1px solid ${G.border2}`, borderRadius:7, cursor:'pointer', fontSize:12 },
  btnP: { padding:'8px 14px', background:G.ofertare, color:'#0D1117', border:'none', borderRadius:7, cursor:'pointer', fontSize:12.5, fontWeight:700 },
  card: { background:G.card, border:`1px solid ${G.border}`, borderRadius:10 },
}

export const VERDICT = {
  mergem:         { t:'🟢 MERGEM', c:G.green,  d:'nimic eliminatoriu neacoperit din fișa de date' },
  cu_clarificari: { t:'🟡 CU CLARIFICĂRI', c:G.yellow, d:'mergem dacă se lămuresc punctele de mai jos' },
  nu_se_poate:    { t:'🔴 NU SE POATE', c:G.red, d:'o cerință eliminatorie clar neacoperită' },
  neclar:         { t:'⚪ NECLAR', c:G.muted, d:'fișa e incompletă — verifică manual' },
}

// Poarta pe cheltuială: cine are voie să pornească citirea integrală / registrul / acoperirea.
// 20261124a: aceeași regulă ca serverul (responsabil 1 / 2, nu autoatribuit; serverul verifică și cine l-a numit)
export const poatePorniProcesarea = (profile, licitatie) => poateCheltuiUI(licitatie, profile)
export const MOTIV_POARTA = 'Citirea integrală costă (documente + registru + acoperire ≈ 5–25 USD/licitație). O pornește doar ownerul sau un responsabil al licitației numit de owner / un admin Ofertare, după triere.'

// Rândurile fișei de triere, în ordinea Excel-ului colegilor
const RANDURI = [
  ['Autoritatea contractantă', r => r.autoritate],
  ['Nr. anunț SEAP', r => r.nr_anunt],
  ['Data depunere', r => r.termen_depunere],
  ['Zile pentru solicitări de clarificări', r => r.zile_clarificari],
  ['Termen răspuns AC la clarificări', r => r.termen_raspuns_ac],
  ['Amplasamentul lucrării', r => r.amplasament],
  ['Descrierea pe scurt', r => r.descriere],
  // TKT-2026-0268: tipul lucrării se deduce din obiect și date tehnice, nu din tipul autorității.
  // Badge-ul „Segment" rămâne separat — acolo nu există încă valoarea „transport".
  ['Tip lucrare gaze', r => {
    const t = r.tip_lucrare_gaze
    if (!t || !t.tip) return null
    const etichete = { transport: '🔴 TRANSPORT gaze', distributie: '🟢 Distribuție gaze', mixt: '🟠 Mixt (transport + distribuție)', neclar: '⚠️ Neclar', nu_e_gaze: 'Nu e lucrare de gaze' }
    const detalii = [t.presiune, t.diametru].filter(Boolean).join(' · ')
    return [etichete[t.tip] || t.tip, detalii, t.motiv].filter(Boolean).join(' — ')
  }],
  ['Valoare estimată', r => r.valoare_estimata],
  ['Termen de execuție', r => r.termen_executie],
  ['Criteriu de atribuire', r => r.criteriu],
  ['Experiență similară — cerința', r => r.experienta_similara?.cerinta],
  ['Lucrări similare acceptate', r => r.experienta_similara?.lucrari_acceptate],
  ['Cumul de funcții', r => r.cumul_functii_interzis == null ? null : (r.cumul_functii_interzis ? '⚠️ INTERZIS — o persoană nu poate îndeplini mai multe funcții' : 'permis / nespecificat')],
  ['Atestări / autorizații de firmă', r => r.atestari],
  // v1.9: verificate în cod față de documente_firma (id + valabilitate), nu pe cuvântul AI
  ['Autorizații de firmă — acoperire', r => (r.atestari_firma || []).map(a => `${a.status === 'indeplinita' ? '✅' : a.status === 'expira_inainte_de_termen' ? '⚠️' : '⛔'} ${a.cerinta} — ${a.sursa}`).join('\n') || null],
  ['Sursa de finanțare', r => r.sursa_finantare],
  ['Garanție de participare', r => r.garantie_participare],
  ['Garanție de bună execuție', r => r.garantie_buna_executie],
  ['Organizare de șantier', r => r.organizare_santier],
  ['Liste de cantități', r => r.liste_cantitati],
  ['Grafic de execuție', r => r.grafic],
  ['Laborator / încercări', r => r.laborator],
]

export function exportTriereXlsx(licitatie, rez) {
  const rows = [[licitatie.obiect || rez.obiect || '', '', 'GAZPET']]
  for (const [k, f] of RANDURI) rows.push([k, f(rez) || '', ''])
  rows.push(['Personal minim / roluri solicitate', rez.cumul_functii_interzis ? 'O persoană nu poate îndeplini în mod cumulativ mai multe funcții' : '', ''])
  for (const r of rez.roluri || []) {
    rows.push([r.rol || '', r.cerinte || '', (r.propunere || 'NIMENI') + (r.depinde_de_transport ? (r.risc_eliminare ? ' — RISC: cerința minimă depinde de acceptarea transportului' : ' — punctaj condiționat de acceptarea transportului') : '') +
      // v1.9: aceleași stări ca în UI (Jakarinos r1 P2)
      (['echivalenta_nevalidata', 'neconfirmata', 'persoana_nerezolvata', 'fara_persoana'].includes(r.validare_autorizatie) ? ` — ⛔ ${r.autorizatie_ceruta || 'autorizație'} neconfirmată` : '') +
      (r.bonus ? (r.bonus.acordat ? ` — +${r.bonus.puncte} pct bonus` : ` — +${r.bonus.puncte} pct posibil: ${r.bonus.conditie || ''}`) : '')])
    if (r.documente) rows.push(['', r.documente, r.propunere ? '' : (r.motiv || '')])
  }
  const rc = rez.repartizare_calculata
  if (rc?.conditionat && rc.scenariu_propus === 'conditionat') rows.push(['Punctaj echipă (scenarii)', `${rc.conditionat.total_puncte} pct dacă autoritatea acceptă transportul ca experiență similară; ${rc.aceeasi_echipa_fara_transport?.total_puncte ?? 0} pct aceeași echipă fără transport; cea mai bună echipă fără transport: ${rc.conservator?.total_puncte ?? 0} pct`, ''])
  for (const a of rez.alte_cerinte || []) rows.push(['Altă cerință', a, ''])
  ;(rez.clarificari_propuse || []).forEach((c, i) => rows.push([`Solicitare de clarificare nr.${i + 1}`, c, '']))
  rows.push(['Verdict triere', `${(VERDICT[rez.verdict] || VERDICT.neclar).t} — ${rez.motiv_verdict || ''}`, ''])
  for (const a of rez.avertismente_context || []) rows.push(['⚠️ Avertisment', a, ''])
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = [{ wch: 42 }, { wch: 110 }, { wch: 26 }]
  const bold = { font: { bold: true } }
  ws['A1'].s = bold; ws['C1'].s = bold
  rows.forEach((r, i) => { const c = ws[`A${i + 1}`]; if (c && r[0]) c.s = { font: { bold: true }, alignment: { wrapText: true, vertical: 'top' } }
    const b = ws[`B${i + 1}`]; if (b) b.s = { alignment: { wrapText: true, vertical: 'top' } } })
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'cerinte')
  XLSX.writeFile(wb, `cerinte_licitatie_${(licitatie.nr_anunt || 'triere').replace(/[^A-Za-z0-9]+/g, '_')}.xlsx`)
}

export function CostAI({ licitatieId, refresh = 0 }) {
  const [c, setC] = useState(null)
  useEffect(() => { supabase.rpc('fn_ofertare_cost_ai', { p_lic: licitatieId }).then(({ data }) => setC(data?.[0] || null)) }, [licitatieId, refresh])
  if (!c) return null
  const usd = Number(c.cost_usd || 0)
  const det = Object.entries(c.pe_functie || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k.replace('ofertare-', '')}: ${v} USD`).join(' · ')
  return (
    <span title={det || 'niciun apel AI'} style={{ fontSize:11.5, color: usd > 10 ? G.orange : G.muted, fontWeight:700, whiteSpace:'nowrap' }}>
      💸 AI până acum: {usd.toFixed(2)} USD ({c.apeluri} apeluri)
    </span>
  )
}

export default function OfertareTriere({ licitatie, profile, showToast = null, onChanged = null, onProceseaza = null, onMergiLaDocumente = null }) {
  const [tr, setTr] = useState(undefined)   // undefined = se încarcă, null = nu există
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [tick, setTick] = useState(0)
  const [areFisa, setAreFisa] = useState(null)
  const [nrDocs, setNrDocs] = useState(null)   // câte documente are licitația (0 = documentația din SEAP nu e adusă deloc)
  const load = async () => {
    const [{ data }, { data: f }, { count }] = await Promise.all([
      supabase.from('ofertare_triere').select('*, autor:profiles!ofertare_triere_created_by_fkey(name)').eq('licitatie_id', licitatie.id).maybeSingle(),
      supabase.from('ofertare_documente_atribuire').select('id, nume_original').eq('licitatie_id', licitatie.id).eq('tip', 'fisa_date').not('fisier_path', 'like', '%/neincarcat/%').limit(1),
      supabase.from('ofertare_documente_atribuire').select('id', { count:'exact', head:true }).eq('licitatie_id', licitatie.id),
    ])
    setTr(data || null); setAreFisa(f?.[0] || null); setNrDocs(count ?? null)
  }
  useEffect(() => { load() }, [licitatie.id])

  const ruleaza = async () => {
    setBusy(true); setErr(null)
    try {
      const { data, error } = await supabase.functions.invoke('ofertare-triere', { body: { licitatie_id: licitatie.id } })
      if (error) throw error
      if (data?.error) throw new Error(data.error)
      await load(); setTick(t => t + 1); onChanged?.()
      showToast?.(`Triere gata: ${(VERDICT[data.verdict] || VERDICT.neclar).t} · ${Number(data.cost_usd || 0).toFixed(2)} USD`, 'ok')
    } catch (e) { setErr(e?.message || String(e)) }
    finally { setBusy(false) }
  }

  const rez = tr?.rezultat || null
  const v = rez ? (VERDICT[rez.verdict] || VERDICT.neclar) : null
  const gate = poatePorniProcesarea(profile, licitatie)

  return (
    <div style={{ ...S.card, padding:16 }}>
      <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap', marginBottom:10 }}>
        <div style={{ fontSize:14, fontWeight:800 }}>⚡ Triere din Fișa de date</div>
        <span style={{ fontSize:11.5, color:G.muted }}>un singur apel pe fișa de date (~0,3 USD) — fără caiete, planșe sau formulare</span>
        <div style={{ marginLeft:'auto', display:'flex', gap:8, alignItems:'center' }}>
          <CostAI licitatieId={licitatie.id} refresh={tick} />
          {/* TKT-2026-0423: butonul Excel e vizibil mereu; până la triere e inactiv și spune de ce */}
          <button style={{ ...S.btn, ...(rez ? {} : { opacity:.5, cursor:'not-allowed' }) }} disabled={!rez} onClick={() => rez && exportTriereXlsx(licitatie, rez)}
            title={rez ? 'Excel în formatul folosit de colegi (cerință / ce cere / cine acoperă)' : 'Excel-ul cu cerințele se face după triere. Pașii: 1) Adu din SEAP  2) Triere din Fișa de date  3) Excel'}>📊 Excel</button>
          {!busy && <button style={{ ...S.btnP, background: rez ? G.surface : G.ofertare, color: rez ? G.text : '#0D1117', border: rez ? `1px solid ${G.border2}` : 'none' }} onClick={ruleaza}
            disabled={areFisa === null}
            title={areFisa === null ? 'Nu există Fișa de date în documentație — apasă „Adu din SEAP" (doar descarcă) sau urcă fișa' : 'Citește DOAR fișa de date și scoate fișa de triere'}>
            {rez ? '🔁 Refă trierea' : '⚡ Triere din Fișa de date'}
          </button>}
          {busy && <span style={{ fontSize:12, color:G.ofertare }}>⏳ citesc fișa de date…</span>}
        </div>
      </div>
      {err && <div style={{ color:G.red, fontSize:12.5, marginBottom:8 }}>⚠️ {err}</div>}
      {areFisa === null && tr !== undefined && (
        <div style={{ padding:'12px 14px', borderRadius:10, border:`1px solid ${G.orange}88`, background:G.orange + '14', marginBottom:10 }}>
          <div style={{ fontSize:13.5, fontWeight:800, color:G.orange, marginBottom:6 }}>
            {nrDocs === 0 ? '📭 Licitația nu are încă documentația din SEAP' : '📄 În documentație nu s-a găsit Fișa de date'} — de aceea nu se poate face încă Excel-ul cu cerințele.
          </div>
          <div style={{ fontSize:12.5, lineHeight:1.6 }}>
            <div><b>1.</b> {nrDocs === 0 ? <>Apasă <b>„⬇️ Adu din SEAP”</b> (în fila Documente). Doar descarcă documentația, gratis — nu o citește.</> : <>Verifică în fila Documente că fișa de date e acolo; dacă lipsește, apasă <b>„⬇️ Adu din SEAP”</b> sau urc-o cu <b>„📁 Urcă folder”</b>.</>}</div>
            <div><b>2.</b> Revino aici și apasă <b>„⚡ Triere din Fișa de date”</b> (~1 minut).</div>
            <div><b>3.</b> Apasă <b>„📊 Excel”</b> — se descarcă tabelul cu cerințele de participare.</div>
          </div>
          {onMergiLaDocumente && (
            <button style={{ ...S.btnP, marginTop:10, padding:'7px 12px', fontSize:12 }} onClick={onMergiLaDocumente}>⬇️ Mergi la Documente → Adu din SEAP</button>
          )}
        </div>
      )}
      {areFisa && !rez && !busy && (
        <div style={{ fontSize:12.5, color:G.muted }}>Fișa de date găsită: <b style={{ color:G.text }}>{areFisa.nume_original.split('/').pop()}</b>. Apasă „Triere" ca să vezi în ~1 minut dacă merită să mergem mai departe. După triere apare Excel-ul cu cerințele (butonul „📊 Excel”).</div>
      )}

      {rez && (
        <>
          {/* verdict */}
          <div style={{ display:'flex', gap:12, alignItems:'flex-start', flexWrap:'wrap', padding:'12px 14px', borderRadius:10, border:`1px solid ${v.c}66`, background:v.c + '12', marginBottom:14 }}>
            <div>
              <div style={{ fontSize:16, fontWeight:900, color:v.c }}>{v.t}</div>
              <div style={{ fontSize:11.5, color:G.muted }}>{v.d} · încredere {rez.confidence ?? '—'}% · din „{rez.sursa?.nume?.split('/').pop()}"{rez.sursa?.pagini ? `, ${rez.sursa.pagini} pag` : ''} · {tr.autor?.name || '—'}, {new Date(tr.updated_at).toLocaleString('ro-RO', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' })}</div>
              {rez.motiv_verdict && <div style={{ fontSize:13, marginTop:6 }}>{rez.motiv_verdict}</div>}
              {(rez.avertismente_context || []).map((a, i) => <div key={i} style={{ fontSize:12, marginTop:4, color:G.orange, fontWeight:700 }}>⚠️ {a}</div>)}
            </div>
            <div style={{ marginLeft:'auto', display:'flex', flexDirection:'column', gap:6, alignItems:'flex-end' }}>
              {onProceseaza && (gate
                ? <button style={{ ...S.btnP, background:G.green }} onClick={onProceseaza} title="Pornește citirea integrală a documentației (documente → registru → acoperire). Costă.">✅ Participăm → procesează tot</button>
                : <span style={{ fontSize:11.5, color:G.dim, maxWidth:320, textAlign:'right' }} title={MOTIV_POARTA}>🔒 Citirea integrală o pornește ownerul sau responsabilul licitației</span>)}
            </div>
          </div>

          {/* tabelul Excel */}
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
            <tbody>
              {RANDURI.map(([k, f]) => { const val = f(rez); return (
                <tr key={k} style={{ borderBottom:`1px solid ${G.border2}` }}>
                  <td style={{ padding:'6px 8px', color:G.muted, fontWeight:700, width:230, verticalAlign:'top' }}>{k}</td>
                  <td style={{ padding:'6px 8px', color: val ? (k === 'Cumul de funcții' && rez.cumul_functii_interzis ? G.orange : G.text) : G.dim, whiteSpace:'pre-wrap' }}>{val || '—'}</td>
                </tr>) })}
            </tbody>
          </table>

          {/* roluri */}
          <div style={{ fontSize:13, fontWeight:800, margin:'14px 0 6px' }}>👥 Personal minim / roluri solicitate ({(rez.roluri || []).length})</div>
          {!(rez.roluri || []).length && <div style={{ fontSize:12, color:G.dim }}>Fișa nu cere personal nominalizat (sau e în caietul de sarcini — se vede la citirea integrală).</div>}
          {(rez.roluri || []).length > 0 && (
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
              <thead><tr style={{ color:G.muted, fontSize:11, textTransform:'uppercase' }}>
                <th style={{ textAlign:'left', padding:'4px 8px', width:200 }}>Rol</th><th style={{ textAlign:'left', padding:'4px 8px' }}>Ce cere / documente</th><th style={{ textAlign:'left', padding:'4px 8px', width:220 }}>Gazpet</th>
              </tr></thead>
              <tbody>{rez.roluri.map((r, i) => (
                <tr key={i} style={{ borderTop:`1px solid ${G.border2}`, verticalAlign:'top' }}>
                  <td style={{ padding:'6px 8px', fontWeight:700 }}>{r.rol}</td>
                  <td style={{ padding:'6px 8px' }}>{r.cerinte}{r.documente ? <div style={{ color:G.muted, fontSize:11.5, marginTop:3 }}>📎 {r.documente}</div> : null}</td>
                  <td style={{ padding:'6px 8px' }}>
                    <div style={{ fontWeight:800, color: r.propunere ? G.green : G.red }}>{r.propunere || 'NIMENI'}</div>
                    {r.depinde_de_transport && (
                      <div style={{ fontSize:11.5, fontWeight:700, color: r.risc_eliminare ? G.red : G.orange, marginTop:2 }}>
                        {r.risc_eliminare ? '⛔ cerința minimă depinde de acceptarea transportului' : '⚠️ punctaj condiționat de acceptarea transportului'}
                        {Number.isFinite(r.puncte_conditionat) ? ` · ${r.puncte_conditionat} pct cu transport / ${r.puncte_conservator} fără${Number.isFinite(r.puncte_doar_verificate) ? ` / ${r.puncte_doar_verificate} doar pe verificate` : ''}` : ''}
                      </div>
                    )}
                    {r.cumul_cu && <div style={{ fontSize:11.5, fontWeight:700, color:G.orange, marginTop:2 }}>⚠️ cumul: aceeași persoană e repartizată pe „{r.cumul_cu}"</div>}
                    {['echivalenta_nevalidata', 'neconfirmata', 'persoana_nerezolvata', 'fara_persoana'].includes(r.validare_autorizatie) && <div style={{ fontSize:11.5, fontWeight:700, color:G.red, marginTop:2 }}>⛔ {r.autorizatie_ceruta || 'autorizație'}: neconfirmată ({r.validare_autorizatie === 'persoana_nerezolvata' ? 'persoană neidentificată unic' : r.validare_autorizatie === 'fara_persoana' ? 'nimeni propus' : r.validare_autorizatie === 'neconfirmata' ? 'cerință nestructurată' : 'nu e în platformă, nici prin echivalență aprobată'})</div>}
                    {r.bonus && <div style={{ fontSize:11.5, fontWeight:700, color: r.bonus.acordat ? G.green : G.orange, marginTop:2 }}>{r.bonus.acordat ? `+${r.bonus.puncte} pct bonus` : `+${r.bonus.puncte} pct posibil: ${r.bonus.conditie || 'document cerut'}`}</div>}
                    {r.motiv && <div style={{ color:G.muted, fontSize:11.5 }}>{r.motiv}</div>}
                  </td>
                </tr>))}
              </tbody>
            </table>
          )}

          {/* v1.7: două scenarii de punctaj (Jakarinos, 23.09.2026) — transport la cerință de distribuție e o ipoteză, nu o certitudine */}
          {rez.repartizare_calculata?.conditionat && rez.repartizare_calculata.scenariu_propus === 'conditionat' && (() => {
            const rc = rez.repartizare_calculata
            const echipa = a => (a || []).filter(x => x.persoana).map(x => `${x.persoana} (${x.rol})`).join(', ') || 'nimeni'
            const risc = rc.roluri_cu_risc_eliminare || []
            return (
              <div style={{ marginTop:10, padding:'10px 12px', borderRadius:10, background: risc.length ? G.red + '15' : G.orange + '15', border:`1px solid ${risc.length ? G.red : G.orange}66`, fontSize:12.5 }}>
                <div style={{ fontWeight:800, color: risc.length ? G.red : G.orange, marginBottom:4 }}>
                  {risc.length ? '⛔' : '⚠️'} {rc.depinde_de_transport ? 'Punctajul echipei depinde de acceptarea experienței pe TRANSPORT gaze la o cerință de DISTRIBUȚIE' : 'Echipa propusă folosește experiență pe TRANSPORT gaze la o cerință de DISTRIBUȚIE (punctajul nu se schimbă, dar cerința e condiționată)'}
                </div>
                <div>Echipa propusă: <b>{rc.conditionat.total_puncte} pct</b> dacă autoritatea acceptă transportul · <b>{rc.aceeasi_echipa_fara_transport?.total_puncte ?? 0} pct</b> aceeași echipă dacă îl refuză · doar pe recomandări verificate în HR: {rc.conditionat.total_doar_verificate ?? 0} pct</div>
                <div style={{ color:G.muted, marginTop:3 }}>Cea mai bună echipă FĂRĂ transport: {rc.conservator?.total_puncte ?? 0} pct — {echipa(rc.conservator?.alocare)}</div>
                {risc.length > 0 && <div style={{ color:G.red, fontWeight:700, marginTop:4 }}>La {risc.join(', ')} chiar cerința minimă se îndeplinește doar cu transportul: la refuz, oferta poate fi respinsă, nu doar depunctată.</div>}
                <div style={{ color:G.dim, fontSize:11.5, marginTop:4 }}>Clarificarea către autoritate e propusă automat mai jos — trimite-o din tab-ul „Clarificări" înainte de a miza pe punctajul condiționat.</div>
              </div>
            )
          })()}

          {!(rez.repartizare_calculata?.conditionat && rez.repartizare_calculata.scenariu_propus === 'conditionat') && (rez.risc_transport?.roluri_cu_risc_eliminare || []).length > 0 && (
            <div style={{ marginTop:10, padding:'10px 12px', borderRadius:10, background: G.red + '15', border:`1px solid ${G.red}66`, fontSize:12.5 }}>
              <div style={{ fontWeight:800, color:G.red, marginBottom:4 }}>⛔ La {rez.risc_transport.roluri_cu_risc_eliminare.join(', ')} cerința minimă se îndeplinește doar cu experiență pe TRANSPORT la o cerință de DISTRIBUȚIE</div>
              <div style={{ color:G.dim, fontSize:11.5 }}>La refuzul autorității oferta poate fi respinsă, nu doar depunctată. Clarificarea e propusă automat mai jos — trimite-o din tab-ul „Clarificări" înainte de a miza pe ea.</div>
            </div>
          )}

          {(rez.alte_cerinte || []).length > 0 && (
            <>
              <div style={{ fontSize:13, fontWeight:800, margin:'14px 0 6px' }}>📌 Alte cerințe de ținut minte</div>
              <ul style={{ margin:0, paddingLeft:18, fontSize:12.5 }}>{rez.alte_cerinte.map((a, i) => <li key={i} style={{ marginBottom:3 }}>{a}</li>)}</ul>
            </>
          )}
          {(rez.clarificari_propuse || []).length > 0 && (
            <>
              <div style={{ fontSize:13, fontWeight:800, margin:'14px 0 6px', color:G.yellow }}>❓ Clarificări de trimis autorității ({rez.clarificari_propuse.length})</div>
              <ol style={{ margin:0, paddingLeft:20, fontSize:12.5 }}>{rez.clarificari_propuse.map((c, i) => <li key={i} style={{ marginBottom:4 }}>{c}</li>)}</ol>
              <div style={{ fontSize:11.5, color:G.dim, marginTop:6 }}>Se trimit din tab-ul „Clarificări" — aici sunt doar propuse, nimic nu pleacă singur.</div>
            </>
          )}
        </>
      )}
    </div>
  )
}
