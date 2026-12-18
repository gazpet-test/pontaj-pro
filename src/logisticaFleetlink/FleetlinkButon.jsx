// Logistică → Alimentări: butonul „Sincronizează FleetLink” (orele compresoarelor / uscătoarelor Atlas Copco) + jurnalul sincronizărilor.
// Apare DOAR pentru cine are dreptul (fn_fleetlink_poate_porni: owner / admin logistică); dacă integrarea nu e încă instalată (funcția lipsește)
// sau verificarea dreptului pică, nu apare nimic. Sincronizarea o face funcția edge fleetlink-sync (aceeași ca rularea zilnică automată);
// ecranul doar o pornește și citește jurnalul (logistica_fleetlink_rulari / logistica_fleetlink_citiri).
import { useState, useEffect, useRef, useCallback } from 'react'
import { supabase } from '../lib/supabase.js'
import { rezumatRulare, areProbleme, clasificaRaspuns, textCitire, textEroare, fmtMoment } from '../lib/fleetlinkUi.js'

const SELECT_RULARE = 'id, apelant, pornit_la, terminat_la, stare, eroare, utilaje_citite, fara_ore, invalide, legate, nelegate, ambigue, noi_valide, suspecte, repetate, conflicte'

export default function FleetlinkButon({ G, showToast }) {
  const [poate, setPoate] = useState(false)
  const [ultima, setUltima] = useState(null)
  const [eroareJurnal, setEroareJurnal] = useState('')
  const [ruleaza, setRuleaza] = useState(false)
  const [deschis, setDeschis] = useState(false)
  const gen = useRef(0)
  const montat = useRef(true)
  // r2 (Jakarinos r1 P2-4): StrictMode rulează efectul de două ori (montare → demontare → montare) → montat se repune la fiecare montare
  useEffect(() => { montat.current = true; return () => { montat.current = false } }, [])

  const incarcaUltima = useCallback(async () => {
    const g = ++gen.current
    const { data, error } = await supabase.from('logistica_fleetlink_rulari').select(SELECT_RULARE).order('id', { ascending: false }).limit(1)
    if (!montat.current || g !== gen.current) return
    if (error) { setEroareJurnal('Jurnalul nu s-a putut citi.'); return }   // L18: eroare ≠ „nicio sincronizare”
    setEroareJurnal('')
    setUltima((data || [])[0] || null)
  }, [])

  useEffect(() => {
    let viu = true
    ;(async () => {
      const { data, error } = await supabase.rpc('fn_fleetlink_poate_porni')
      if (!viu || !montat.current) return
      const da = !error && data === true
      setPoate(da)
      if (da) incarcaUltima()
    })()
    return () => { viu = false }
  }, [incarcaUltima])

  const sincronizeaza = async () => {
    if (ruleaza) return
    setRuleaza(true)
    try {
      const { data, error } = await supabase.functions.invoke('fleetlink-sync', { body: { mod: 'buton' } })
      let status = 200, corp = data
      if (error) {
        status = error.context?.status ?? 0
        corp = null
        try { corp = await error.context?.json?.() } catch { /* corp ilizibil */ }
      }
      const r = clasificaRaspuns(status, corp)
      showToast?.((r.tip === 'ok' ? '✓ ' : r.tip === 'eroare' ? '⚠️ ' : 'ℹ️ ') + r.text, r.tip === 'ok' ? 'success' : r.tip === 'eroare' ? 'error' : 'warn')
    } catch {
      showToast?.('ℹ️ ' + clasificaRaspuns(0, null).text, 'warn')
    } finally {
      if (montat.current) { setRuleaza(false); incarcaUltima() }
    }
  }

  if (!poate) return null
  const atentie = areProbleme(ultima)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <button onClick={sincronizeaza} disabled={ruleaza}
        title="FleetLink (Atlas Copco): citește orele de funcționare ale compresoarelor și uscătoarelor. Rulează și automat, o dată pe zi."
        style={{ background: G.purple || '#8B5CF6', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 16px', fontSize: 12, fontWeight: 800,
          cursor: ruleaza ? 'wait' : 'pointer', opacity: ruleaza ? 0.6 : 1, display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', justifyContent: 'flex-start' }}>
        {ruleaza ? '⏳ Se sincronizează…' : '🛰️ Sincronizează FleetLink'}
      </button>
      <button onClick={() => setDeschis(true)} style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer',
        fontSize: 10, color: eroareJurnal || atentie ? (G.orange || '#F59E0B') : (G.muted || '#8B949E') }}>
        {eroareJurnal || (ultima ? `${fmtMoment(ultima.pornit_la)}: ${rezumatRulare(ultima)}` : 'Nicio sincronizare încă.')} ›
      </button>
      {deschis && <JurnalFleetlink G={G} onClose={() => setDeschis(false)} />}
    </div>
  )
}

function JurnalFleetlink({ G, onClose }) {
  const [rulari, setRulari] = useState(null)
  const [citiri, setCitiri] = useState(null)
  const [eroare, setEroare] = useState('')
  useEffect(() => {
    let viu = true
    ;(async () => {
      const [r, c] = await Promise.all([
        supabase.from('logistica_fleetlink_rulari').select(SELECT_RULARE).order('id', { ascending: false }).limit(15),
        // citirile care cer atenția omului (cele mai noi 200); cele intrate în ore se văd în orele utilajului
        supabase.from('logistica_fleetlink_citiri').select('id, serie, citit_la, ore, stare, motiv, ref_ore, activ:logistica_active!fk_lfc_activ(cod_intern, marca, model)')
          .neq('stare', 'valida').order('id', { ascending: false }).limit(200),
      ])
      if (!viu) return
      if (r.error || c.error) { setEroare('Jurnalul nu s-a putut citi.'); return }
      setRulari(r.data || []); setCitiri(c.data || [])
    })()
    return () => { viu = false }
  }, [])
  const c = { card: G.card || '#161B22', text: G.text || '#E6EDF3', muted: G.muted || '#8B949E', border: G.border || '#30363D', orange: G.orange || '#F59E0B', red: G.red || '#F85149', green: G.green || '#3FB950' }
  const th = { padding: 6, textAlign: 'left', color: c.muted, fontSize: 11, fontWeight: 600 }
  const td = { padding: 6, fontSize: 12, color: c.text, borderTop: `1px solid ${c.border}55` }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.8)', zIndex: 260, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ background: c.card, color: c.text, border: `1px solid ${c.border}`, borderRadius: 8, width: '95vw', maxWidth: 900, maxHeight: '85vh', overflowY: 'auto', padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>🛰️ FleetLink — jurnalul sincronizărilor</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: c.muted, cursor: 'pointer', fontSize: 20 }}>✕</button>
        </div>
        <div style={{ fontSize: 11, color: c.muted, marginBottom: 12, lineHeight: 1.5 }}>
          Orele citite din FleetLink intră la orele utilajului (ca orele din EvoGPS) doar dacă sunt plauzibile. O citire cu ore mai mici decât ultima
          citire bună, cu o creștere imposibilă sau cu o serie care nu e trecută pe niciun utilaj NU intră: apare mai jos, de verificat.
          Seria din FleetLink se potrivește cu câmpul „Serie șasiu” al utilajului (fără spații, litere mari).
        </div>
        {eroare && <div style={{ color: c.red, fontSize: 13 }}>{eroare}</div>}
        {!eroare && rulari === null && <div style={{ color: c.muted, fontSize: 13 }}>Se încarcă…</div>}
        {rulari && (
          <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 16 }}>
            <thead><tr><th style={th}>Pornită</th><th style={th}>Cine</th><th style={th}>Rezultat</th></tr></thead>
            <tbody>
              {rulari.length === 0 && <tr><td style={td} colSpan={3}>Nicio sincronizare încă.</td></tr>}
              {rulari.map(r => (
                <tr key={r.id}>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtMoment(r.pornit_la)}</td>
                  <td style={td}>{r.apelant === 'cron' ? 'automat' : 'buton'}</td>
                  <td style={{ ...td, color: r.stare === 'eroare' ? c.red : areProbleme(r) ? c.orange : c.text }}>{r.stare === 'eroare' ? textEroare(r.eroare) : rezumatRulare(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {citiri && (
          <>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>De verificat ({citiri.length}{citiri.length === 200 ? ', cele mai noi 200' : ''})</div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Serie</th><th style={th}>Utilaj</th><th style={th}>Moment</th><th style={th}>Ore</th><th style={th}>De ce nu a intrat</th></tr></thead>
              <tbody>
                {citiri.length === 0 && <tr><td style={td} colSpan={5}>Nimic de verificat.</td></tr>}
                {citiri.map(x => (
                  <tr key={x.id}>
                    <td style={{ ...td, fontFamily: 'monospace' }}>{x.serie}</td>
                    <td style={td}>{x.activ ? [x.activ.cod_intern, x.activ.marca, x.activ.model].filter(Boolean).join(' · ') : '—'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtMoment(x.citit_la)}</td>
                    <td style={td}>{Number(x.ore).toLocaleString('ro-RO')} h{x.ref_ore != null ? <span style={{ color: c.muted }}> (ultima bună {Number(x.ref_ore).toLocaleString('ro-RO')} h)</span> : null}</td>
                    <td style={{ ...td, color: c.orange }}>{textCitire(x)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  )
}
