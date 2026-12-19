// ═══════════════════════════════════════════════════════════════════════════
// HrObservatiiPortal.jsx — HR → „Observații” (mesajele angajaților din portal; spec 4.2, F1b; migrarea 20270305a).
// Citire directă din portal_observatii (politica SELECT doar HR / owner, coloane explicite), pe pagini, cu filtrul de stare pe server.
// Preluarea (fn_portal_obs_hr_preia) și răspunsul (fn_portal_obs_hr_raspunde) trimit versiunea văzută (CAS): la conflict lista se
// reîncarcă și ecranul spune ce s-a schimbat. Răspunsul e text simplu, cu avertismentul „nu include ore, șantier sau sume”.
// Observația NU modifică pontajul: o corecție reală merge pe tichetul HR existent (corectura de pontaj).
// Textul angajatului e conținut extern: se afișează ca text (React îl escapează), nu se execută nimic din el.
// ═══════════════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './lib/supabase.js'
import { etichetaTip, STARI_OBS, fmtZi, toatePaginile } from './portal/portalLogica.js'
import { mesajConcedii, rezultatActiune } from './concediiHr.js'
import { COLOANE_OBS, FILTRE_OBS, RASPUNS_MAX, AVERTISMENT_RASPUNS, semnaleRaspuns, valideazaRaspuns, poatePrelua, poateRaspunde } from './hrObservatiiLogica.js'

const G = {
  surface:'#161B22', card:'#1C2128', card2:'#21262D', text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681', border:'#30363D',
  blue:'#58A6FF', green:'#2EA043', yellow:'#D29922', orange:'#F0883E', red:'#F85149', hr:'#F778BA',
}
const S = {
  input: { width:'100%', padding:'10px 12px', background:G.card2, border:`1px solid ${G.border}`, borderRadius:8, color:G.text, fontSize:14, boxSizing:'border-box' },
  btnP:  { padding:'9px 16px', background:G.hr, color:'#0D1117', border:0, borderRadius:8, fontWeight:700, fontSize:13, cursor:'pointer' },
  btnS:  { padding:'8px 12px', background:'transparent', color:G.muted, border:`1px solid ${G.border}`, borderRadius:8, fontSize:13, cursor:'pointer' },
}
const CULORI = { yellow: G.yellow, blue: G.blue, green: G.green, red: G.red }
const apel = async (p) => { try { return await p } catch (e) { return { data: null, error: e || new Error('RETEA'), status: 0 } } }

export default function HrObservatiiPortal({ employees = [], showToast }) {
  const [filtru, setFiltru] = useState('deschise')
  const [lista, setLista] = useState({ stare: 'incarcare', randuri: [] })
  const [nume, setNume] = useState({})
  const [busy, setBusy] = useState(null)
  const [raspuns, setRaspuns] = useState(null)        // { obs, stare, text }
  const gen = useRef(0)
  const viuRef = useRef(true)
  const filtruRef = useRef(filtru)                    // filtrul CURENT: o reîncărcare pornită după o acțiune îl citește pe acesta
  filtruRef.current = filtru
  useEffect(() => { viuRef.current = true; return () => { viuRef.current = false; gen.current++ } }, [])
  const empMap = useMemo(() => Object.fromEntries(employees.map(e => [e.id, e.name])), [employees])

  useEffect(() => {
    supabase.from('profiles').select('id, name').then(({ data }) => { if (viuRef.current) setNume(Object.fromEntries((data || []).map(p => [p.id, p.name]))) })
  }, [])

  // L24: rezultatul se aplică doar dacă e ultima încărcare ȘI filtrul cu care a pornit e încă cel ales
  const incarca = useCallback(async () => {
    const g = ++gen.current
    const f = filtruRef.current
    const viu = () => viuRef.current && g === gen.current && f === filtruRef.current
    setLista(l => ({ stare: 'incarcare', randuri: l.randuri }))
    try {
      const stari = FILTRE_OBS[f].stari
      const r = await toatePaginile((dupa, lim) => {
        let q = supabase.from('portal_observatii').select(COLOANE_OBS).in('stare', stari).order('id', { ascending: false }).limit(lim)
        if (dupa != null) q = q.lt('id', dupa)
        return apel(q)
      }, viu)
      if (r === null || !viu()) return null
      setLista({ stare: 'ok', randuri: r })
      return r
    } catch (e) { if (viu()) setLista({ stare: 'eroare', randuri: [], eroare: mesajConcedii(e) }); return null }
  }, [])
  useEffect(() => { incarca() }, [filtru, incarca])

  // după o acțiune pierdută: reîncarc și spun ce s-a schimbat la observația respectivă
  // (x = undefined: reîncărcarea a eșuat / a fost depășită; x = null: reîncărcarea a reușit, dar rândul nu mai e pe filtrul curent)
  const dupaEsec = async (o, res, r) => {
    const noua = await incarca()
    if (!viuRef.current) return
    const x = noua ? (noua.find(y => y.id === o.id) ?? null) : undefined
    const ce = x === undefined ? '' : !x ? ' Observația nu mai apare pe filtrul curent.' :
      x.stare !== o.stare ? ` Starea e acum „${STARI_OBS[x.stare]?.label || x.stare}”${x.rezolvat_de || x.preluat_de ? ` (${nume[x.rezolvat_de || x.preluat_de] || 'alt utilizator'})` : ''}.` : ''
    showToast((r === 'conflict' ? mesajConcedii(res.error) : mesajConcedii({ message: 'RETEA' })) + ce, 'error')
  }

  const preia = async (o) => {
    if (busy) return
    setBusy(o.id)
    const res = await apel(supabase.rpc('fn_portal_obs_hr_preia', { p_id: o.id, p_versiune_asteptata: o.versiune }))
    if (!viuRef.current) return
    const r = rezultatActiune(res)
    if (r === 'ok') { showToast('Observație preluată'); incarca() }
    else if (r === 'refuz') showToast(mesajConcedii(res.error), 'error')
    else await dupaEsec(o, res, r)
    setBusy(null)
  }

  const trimiteRaspuns = async () => {
    if (busy || !raspuns) return
    const v = valideazaRaspuns(raspuns.text)
    if (v) { showToast(mesajConcedii({ message: v }), 'error'); return }
    const o = raspuns.obs
    setBusy(o.id)
    const res = await apel(supabase.rpc('fn_portal_obs_hr_raspunde', { p_id: o.id, p_stare: raspuns.stare, p_raspuns: raspuns.text, p_versiune_asteptata: o.versiune }))
    if (!viuRef.current) return
    const r = rezultatActiune(res)
    if (r === 'ok') { setRaspuns(null); showToast('Răspuns trimis'); incarca() }
    else if (r === 'refuz') showToast(mesajConcedii(res.error), 'error')
    else { setRaspuns(null); await dupaEsec(o, res, r) }
    setBusy(null)
  }

  const semnale = raspuns ? semnaleRaspuns(raspuns.text) : []
  return (
    <div>
      <div style={{ display:'flex', gap:10, alignItems:'center', flexWrap:'wrap', marginBottom:12 }}>
        <h3 style={{ margin:0, fontSize:17, color:G.text }}>📝 Observații din portalul angajaților</h3>
        <div style={{ flex:1 }} />
        <select value={filtru} onChange={e => setFiltru(e.target.value)} style={{ ...S.input, width:200 }}>
          {Object.entries(FILTRE_OBS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
        </select>
        <button onClick={incarca} style={S.btnS}>🔄 Reîncarcă</button>
      </div>
      <div style={{ fontSize:12, color:G.muted, marginBottom:12 }}>Observația nu schimbă pontajul. O corecție reală se face prin tichetul HR de corectură a pontajului (aprobat de Marilena / administrator).</div>
      {lista.stare === 'eroare' && <div style={{ padding:12, color:G.red, background:G.red + '11', border:`1px solid ${G.red}44`, borderRadius:8 }}>Eroare la citire: {lista.eroare} <button onClick={incarca} style={{ ...S.btnS, marginLeft:8 }}>Reîncearcă</button></div>}
      {lista.stare === 'incarcare' && lista.randuri.length === 0 && <div style={{ padding:30, textAlign:'center', color:G.muted }}>⏳ Se încarcă...</div>}
      {lista.stare === 'ok' && lista.randuri.length === 0 && <div style={{ padding:30, textAlign:'center', color:G.muted, background:G.surface, borderRadius:12, border:`1px solid ${G.border}` }}>Nicio observație pe acest filtru.</div>}
      {lista.stare !== 'eroare' && <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
        {lista.randuri.map(o => {
          const st = STARI_OBS[o.stare] || { label: o.stare, culoare: 'muted' }
          const c = CULORI[st.culoare] || G.muted
          return (
            <div key={o.id} style={{ padding:'12px 16px', background:G.surface, border:`1px solid ${c}44`, borderRadius:10 }}>
              <div style={{ display:'flex', gap:12, alignItems:'center', flexWrap:'wrap' }}>
                <b style={{ color:G.text }}>{empMap[o.employee_id] || `#${o.employee_id}`}</b>
                <span style={{ color:G.text, fontSize:13 }}>ziua {fmtZi(o.data)} · {etichetaTip(o.tip)}</span>
                <span style={{ padding:'3px 8px', borderRadius:6, fontSize:12, fontWeight:700, background:c + '22', color:c }}>{st.label}</span>
                {o.poza_path && <span style={{ fontSize:11, color:G.muted }}>📷 are poză</span>}
                <span style={{ fontSize:11, color:G.dim }}>trimisă {o.created_at ? new Date(o.created_at).toLocaleString('ro-RO') : '—'}{o.sef_santier_profile_id ? ` · copie: ${nume[o.sef_santier_profile_id] || 'șef de șantier'}` : ' · fără șef de șantier în copie'}</span>
                <div style={{ flex:1 }} />
                {poatePrelua(o) && <button disabled={busy != null} onClick={() => preia(o)} style={{ ...S.btnS, color:G.blue, borderColor:G.blue + '66' }}>{busy === o.id ? '⏳' : '✋ Preiau'}</button>}
                {poateRaspunde(o) && <button disabled={busy != null} onClick={() => setRaspuns({ obs: o, stare: 'rezolvata', text: '' })} style={{ ...S.btnS, color:G.green, borderColor:G.green + '66' }}>💬 Răspunde</button>}
              </div>
              <div style={{ marginTop:8, color:G.text, fontSize:14, whiteSpace:'pre-wrap', wordBreak:'break-word' }}>{o.mesaj}</div>
              {o.preluat_de && <div style={{ marginTop:4, fontSize:11, color:G.muted }}>Preluată de {nume[o.preluat_de] || '—'}{o.preluat_la ? ` la ${new Date(o.preluat_la).toLocaleString('ro-RO')}` : ''}</div>}
              {o.raspuns_hr && <div style={{ marginTop:6, padding:'6px 10px', borderLeft:`3px solid ${G.hr}`, background:G.card, borderRadius:6, fontSize:13, color:G.text, whiteSpace:'pre-wrap', wordBreak:'break-word' }}>
                <span style={{ color:G.hr, fontWeight:700 }}>Răspuns ({nume[o.rezolvat_de] || '—'}): </span>{o.raspuns_hr}</div>}
            </div>
          )
        })}
      </div>}

      {raspuns && (
        <div onClick={() => busy == null && setRaspuns(null)} style={{ position:'fixed', inset:0, background:'#000A', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
          <div onClick={e => e.stopPropagation()} style={{ width:520, maxWidth:'94vw', background:G.card, border:`1px solid ${G.border}`, borderRadius:14, padding:22 }}>
            <div style={{ fontSize:16, fontWeight:800, color:G.text, marginBottom:8 }}>💬 Răspuns pentru {empMap[raspuns.obs.employee_id] || 'angajat'}</div>
            <div style={{ fontSize:12, color:G.muted, marginBottom:10, whiteSpace:'pre-wrap' }}>„{raspuns.obs.mesaj}”</div>
            <div style={{ padding:'8px 10px', background:G.yellow + '18', border:`1px solid ${G.yellow}55`, borderRadius:8, color:G.yellow, fontSize:13, marginBottom:10 }}>⚠️ {AVERTISMENT_RASPUNS}</div>
            <div style={{ display:'flex', gap:8, marginBottom:10 }}>
              {[['rezolvata', '✅ Rezolvată'], ['respinsa', '❌ Respinsă']].map(([k, l]) => (
                <button key={k} onClick={() => setRaspuns(r => ({ ...r, stare: k }))} style={{ ...S.btnS, flex:1, color: raspuns.stare === k ? G.text : G.muted, borderColor: raspuns.stare === k ? G.hr : G.border }}>{l}</button>
              ))}
            </div>
            <textarea rows={5} maxLength={RASPUNS_MAX} value={raspuns.text} onChange={e => setRaspuns(r => ({ ...r, text: e.target.value }))} style={{ ...S.input, resize:'vertical' }} placeholder="Răspunsul pentru angajat" />
            {semnale.length > 0 && <div style={{ marginTop:6, fontSize:12, color:G.orange }}>Textul pare să conțină {semnale.join(', ')}. Verifică înainte de trimitere.</div>}
            <div style={{ display:'flex', gap:10, justifyContent:'flex-end', marginTop:14 }}>
              <button onClick={() => setRaspuns(null)} disabled={busy != null} style={S.btnS}>Anulează</button>
              <button onClick={trimiteRaspuns} disabled={busy != null} style={S.btnP}>{busy != null ? '⏳...' : 'Trimite răspunsul'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
