// ═══════════════════════════════════════════════════════════════════════════
// IzoDosarRelega.jsx — în „📥 Import suduri (dosar)”, pe tronsonul ales: „Recalculează legăturile cu pachetele” (CTC S1, migrarea 20270133a,
// docs/ctc/S1_IMPORT_SUDURI_DOSAR.md §7). Cazul: importul din dosar a intrat înaintea pachetelor de lansare (legături „nerezolvate”); pachetele
// există acum, iar reimportul aceleiași foi e refuzat (corect) de garda sursei. Pașii: previzualizarea serverului (fn_izo_dosar_relega_plan: câte se
// schimbă, pe tip) → motiv + confirmare → aplicarea (fn_izo_dosar_relega, cu AMPRENTA previzualizării: o schimbare între timp = refuz, nimic scris)
// → rezultatul. Doar pentru cine are dreptul de import (owner / managerul proiectului); serverul verifică oricum. Nu atinge sudurile, doar legăturile.
// ═══════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase.js'
import { relegaPlanAreForma, relegaRezultatAreForma, mapeazaEroareRelega, listaTranzitii, etichetaLegatura, departajari } from './lib/izoDosarRelega.js'
import { LEGATURI } from './lib/izoImportSuduriDosar.js'
import { afisareCodSudura } from './lib/izoNdt.js'

const G = { bg:'#0D1117', card:'#161B22', text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681', border:'#30363D', border2:'#21262D', green:'#2EA043', orange:'#F0883E', red:'#F85149', yellow:'#D29922', blue:'#58A6FF', purple:'#A371F7' }
const S = {
  card: { background:G.card, borderRadius:12, border:`1px solid ${G.border}`, padding:'14px 16px', marginBottom:12 },
  input: { background:G.bg, border:`1px solid ${G.border}`, borderRadius:8, padding:'8px 10px', color:G.text, fontSize:13, outline:'none', fontFamily:'inherit' },
  btnP: { padding:'8px 14px', background:G.purple, color:'#fff', border:'none', borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:600, fontFamily:'inherit' },
  btnS: { padding:'8px 14px', background:G.card, color:G.text, border:`1px solid ${G.border}`, borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:500, fontFamily:'inherit' },
  th: { padding:'6px 8px', textAlign:'left', fontSize:11, fontWeight:700, textTransform:'uppercase', letterSpacing:'.4px', color:G.muted },
  td: { padding:'4px 8px', fontSize:12, color:G.text, borderTop:`1px solid ${G.border2}`, verticalAlign:'top' },
  badge: { display:'inline-block', padding:'2px 8px', borderRadius:6, fontSize:11, fontWeight:600, marginRight:6 },
}
const Badge = ({ c, children }) => <span style={{ ...S.badge, background: c + '22', color: c }}>{children}</span>
const Mesaj = ({ c = G.red, children, ...rest }) => children ? <div style={{ fontSize:12, color:c, marginTop:6, lineHeight:1.5 }} {...rest}>{children}</div> : null
const MAX_AFISATE = 400
const GOL = { incarc: false, eroare: null }
const legaturaText = l => `${etichetaLegatura(l?.legatura)}${l?.cod_pachet ? ` · pachet: ${l.cod_pachet}` : ''}`

export default function IzoDosarRelega({ proiectId, tronson, blocat = false }) {
  const [plan, setPlan] = useState(null)                 // răspunsul fn_izo_dosar_relega_plan (cu amprenta), sau null
  const [planStare, setPlanStare] = useState(GOL)
  const [motiv, setMotiv] = useState('')
  const [aplicare, setAplicare] = useState({ incarc: false, eroare: null, rezultat: null })
  const gen = useRef(0)                                  // generația cererilor (L24): un răspuns pentru alt tronson / proiect / plan nu mai atinge nimic
  const tronsonId = tronson?.id ?? null
  // alt tronson / proiect: tot ce era afișat nu mai e valabil
  useEffect(() => { gen.current++; setPlan(null); setPlanStare(GOL); setAplicare({ incarc: false, eroare: null, rezultat: null }); setMotiv('') }, [proiectId, tronsonId])
  useEffect(() => () => { gen.current++ }, [])

  const previzualizeaza = async () => {
    if (!tronsonId || planStare.incarc || aplicare.incarc || blocat) return
    const g = ++gen.current
    setPlan(null); setPlanStare({ incarc: true, eroare: null }); setAplicare({ incarc: false, eroare: null, rezultat: null })
    try {
      const { data, error, status } = await supabase.rpc('fn_izo_dosar_relega_plan', { p_proiect: proiectId, p_tronson: tronsonId })
      if (g !== gen.current) return
      if (error) { setPlanStare({ incarc: false, eroare: mapeazaEroareRelega(error, status).mesaj }); return }
      if (!relegaPlanAreForma(data)) { setPlanStare({ incarc: false, eroare: 'Răspunsul serverului nu are forma așteptată (numărătorile, rândurile, amprenta). Nimic de aplicat.' }); return }
      setPlan(data); setPlanStare(GOL)
    } catch (e) { if (g === gen.current) setPlanStare({ incarc: false, eroare: e?.message || String(e) }) }
  }

  const aplica = async () => {
    if (!plan || aplicare.incarc || aplicare.rezultat || blocat || motiv.trim().length < 3 || plan.numar.schimbate === 0) return
    if (!window.confirm(`Refaci legăturile pe ${tronson?.cod || 'tronson'}: ${plan.numar.schimbate} suduri își schimbă legătura cu pachetele, ${plan.numar.neschimbate} rămân. Sudurile (cod, poanson, dată) și sursa importului nu se ating. Continui?`)) return
    // argumentele cererii îngheață aici: amprenta previzualizării afișate (serverul refuză dacă starea s-a schimbat de atunci)
    const cerere = { p_proiect: proiectId, p_tronson: tronsonId, p_motiv: motiv.trim(), p_amprenta: plan.amprenta }
    const g = gen.current
    setAplicare({ incarc: true, eroare: null, rezultat: null })
    try {
      const { data, error, status } = await supabase.rpc('fn_izo_dosar_relega', cerere)
      if (g !== gen.current) return
      if (error) {
        // refuz cert sau răspuns pierdut: previzualizarea afișată nu mai e o bază de aplicare → se scoate; utilizatorul previzualizează din nou (L03 / L05)
        setPlan(null); setAplicare({ incarc: false, eroare: mapeazaEroareRelega(error, status).mesaj, rezultat: null })
        return
      }
      if (!relegaRezultatAreForma(data)) {
        setPlan(null)
        setAplicare({ incarc: false, eroare: 'Serverul a răspuns fără forma așteptată a rezultatului. Nu se știe dacă re-legarea a trecut: previzualizează din nou (dacă a trecut, arată 0 schimbări).', rezultat: null })
        return
      }
      setPlan(null); setMotiv(''); setAplicare({ incarc: false, eroare: null, rezultat: data })
    } catch (e) {
      if (g !== gen.current) return
      setPlan(null); setAplicare({ incarc: false, eroare: mapeazaEroareRelega({ message: e?.message || String(e) }, null).mesaj, rezultat: null })
    }
  }

  const tranzitii = plan ? listaTranzitii(plan.tranzitii) : []
  const randuri = plan ? plan.randuri.slice(0, MAX_AFISATE) : []
  const dep = departajari(plan?.avertismente)
  return (
    <div style={S.card} data-testid="relega">
      <div style={{ display:'flex', gap:12, alignItems:'center', flexWrap:'wrap' }}>
        <div style={{ fontWeight:700, fontSize:14 }}>Legăturile cu pachetele de lansare <span style={{ color:G.muted, fontWeight:400 }}>· {tronson?.cod || '—'}</span></div>
        <button style={{ ...S.btnS, opacity: !planStare.incarc && !aplicare.incarc && !blocat ? 1 : .5 }} disabled={planStare.incarc || aplicare.incarc || blocat} onClick={previzualizeaza} data-testid="relega-previzualizeaza">
          {planStare.incarc ? 'Se calculează…' : 'Recalculează legăturile cu pachetele'}
        </button>
      </div>
      <Mesaj c={G.muted}>Pentru sudurile importate din dosar înaintea pachetelor de lansare (legătură „nerezolvată”). Reface doar legătura cu țeava / bucata, după seria din dosar, cu aceeași regulă ca importul; nu reimportă foaia.</Mesaj>
      <Mesaj>{planStare.eroare}</Mesaj>
      {plan && (
        <div data-testid="relega-plan" style={{ marginTop:10 }}>
          <div style={{ marginBottom:6 }}>
            <Badge c={plan.numar.schimbate ? G.yellow : G.dim}>{plan.numar.schimbate} se schimbă</Badge><Badge c={G.dim}>{plan.numar.neschimbate} rămân</Badge>
            <Badge c={G.blue}>{plan.numar.total} suduri din dosar active</Badge>
            <span style={{ fontSize:11, color:G.dim }}>starea {String(plan.amprenta).slice(0, 8)} (aplicarea e legată de ea)</span>
          </div>
          <table style={{ borderCollapse:'collapse', marginBottom:6 }} data-testid="relega-tipuri">
            <thead><tr>{['Legătură', 'Acum', 'După'].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
            <tbody>{LEGATURI.map(k => (
              <tr key={k}><td style={S.td}>{etichetaLegatura(k)}</td><td style={S.td}>{plan.inainte[k]}</td>
                <td style={{ ...S.td, color: plan.dupa[k] !== plan.inainte[k] ? G.yellow : G.text, fontWeight: plan.dupa[k] !== plan.inainte[k] ? 700 : 400 }}>{plan.dupa[k]}</td></tr>))}</tbody>
          </table>
          {tranzitii.map(t => <Mesaj key={t.din + '>' + t.in} c={G.text} data-testid="relega-tranzitie">{t.text}: <b>{t.n}</b></Mesaj>)}
          {dep.text && <Mesaj c={G.yellow} data-testid="relega-departajari">{dep.text}</Mesaj>}
          {plan.avertismente.length > 0 && <details style={{ marginTop:6 }}><summary style={{ fontSize:12, color:G.muted, cursor:'pointer' }}>{plan.avertismente.length} avertismente (departajări, codul din pachet diferit de schemă, serii ambigue) — toate</summary>
            <div style={{ maxHeight:260, overflow:'auto' }}>{plan.avertismente.map((a, i) => <Mesaj key={i} c={G.yellow}>{a.cod}{a.cheie ? ` (${afisareCodSudura(a.cheie)})` : ''}: {a.detaliu}</Mesaj>)}</div></details>}
          <Mesaj c={G.muted}>Km-ul din schemă nu e salvat la import, deci aici nu se compară km-ul: diferențele de km față de pachet apar doar la importul unei scheme.</Mesaj>
          {randuri.length > 0 && (
            <div style={{ overflow:'auto', maxHeight:360, marginTop:8, border:`1px solid ${G.border2}`, borderRadius:8 }}>
              <table style={{ width:'100%', borderCollapse:'collapse' }}>
                <thead><tr>{['Sudura', 'Serie', 'Acum', 'După'].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
                <tbody>{randuri.map(r => (
                  <tr key={r.dosar_id} data-testid="relega-rand"><td style={S.td}>{afisareCodSudura(r.cheie)}</td><td style={S.td}>{r.serie || '—'}</td>
                    <td style={S.td}>{legaturaText(r.din)}</td><td style={{ ...S.td, color:G.green }}>{legaturaText(r.in)}</td></tr>))}</tbody>
              </table>
              {plan.randuri.length > MAX_AFISATE && <div style={{ padding:8, fontSize:12, color:G.muted }}>… încă {plan.randuri.length - MAX_AFISATE} rânduri (toate intră în re-legare).</div>}
            </div>
          )}
          {plan.numar.schimbate === 0
            ? <Mesaj c={G.green} data-testid="relega-nimic">Toate legăturile sunt deja la zi: nimic de schimbat.</Mesaj>
            : (
              <div style={{ display:'flex', gap:10, alignItems:'center', marginTop:12, flexWrap:'wrap' }}>
                <input value={motiv} onChange={e => setMotiv(e.target.value)} disabled={aplicare.incarc || blocat} maxLength={500} style={{ ...S.input, minWidth:320 }}
                  placeholder="Motivul (ex. pachetele de lansare încărcate după import) — obligatoriu" data-testid="relega-motiv" />
                <button style={{ ...S.btnP, opacity: motiv.trim().length >= 3 && !aplicare.incarc && !blocat ? 1 : .5 }} disabled={motiv.trim().length < 3 || aplicare.incarc || blocat} onClick={aplica} data-testid="relega-aplica">
                  {aplicare.incarc ? 'Se aplică…' : `Aplică re-legarea (${plan.numar.schimbate})`}
                </button>
              </div>
            )}
        </div>
      )}
      <Mesaj data-testid="relega-eroare">{aplicare.eroare}</Mesaj>
      {aplicare.rezultat && (
        <Mesaj c={G.green} data-testid="relega-rezultat">
          {aplicare.rezultat.schimbate > 0
            ? `✅ Re-legate ${aplicare.rezultat.schimbate} suduri (înregistrarea #${aplicare.rezultat.relegare_id}).`
            : '✅ Nimic de schimbat: legăturile erau deja la zi.'}
          {listaTranzitii(aplicare.rezultat.numar?.tranzitii).map(t => ` ${t.text}: ${t.n}.`).join('')}
        </Mesaj>
      )}
    </div>
  )
}
