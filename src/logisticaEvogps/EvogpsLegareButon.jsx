// Logistică → butonul „🔗 Trackere EvoGPS” (20270306c, docs/logistica/EVOGPS_LEGARE.md): trackerele EvoGPS cu zile „de legat”, legăturile
// tracker → utilaj (cu istoric: de la / până la, închise, anulate) și formularele de legare / închidere / anulare.
// Citirea: orice cont cu acces la Logistică. Legarea / închiderea / anularea: doar owner / admin logistică (aceeași regulă ca FleetLink,
// verificată în BD de RPC-uri; aici doar se ascund butoanele). Dacă migrarea nu e aplicată (tabelele lipsesc), nu apare nimic.
import { useState, useEffect, useRef, useCallback } from 'react'
import { supabase } from '../lib/supabase.js'
import { paginareKeyset } from '../hrDeciziiUtil.js'
import { esteTabelLipsa, clasificaRaspunsLegare } from '../lib/evogpsLegare.js'

// L23: toate rândurile, pe pagini (keyset pe coloana-cheie; rândurile au câmpul `id`, eventual ca alias al ei)
const keyset = (cerere, col = 'id') => paginareKeyset((ultim, pas) => {
  let q = cerere().order(col).limit(pas)
  if (ultim != null) q = q.gt(col, ultim)
  return q
})
const ziUrmatoare = z => {
  const [a, l, d] = String(z).split('-').map(Number)
  return new Date(Date.UTC(a, l - 1, d + 1)).toISOString().slice(0, 10)
}
const cheieNoua = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID()
  : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)))
const etActiv = a => a ? [a.cod_intern, a.nr_inmatriculare, a.marca, a.model].filter(Boolean).join(' · ') || `#${a.id}` : '—'
const fmtZi = z => z ? z.split('-').reverse().join('.') : '—'

export default function EvogpsLegareButon({ G, showToast }) {
  const [instalat, setInstalat] = useState(null)   // null = nu se știe încă; false = migrarea neaplicată (nu apare nimic)
  const [deLegat, setDeLegat] = useState(null)
  const [eroare, setEroare] = useState('')
  const [deschis, setDeschis] = useState(false)
  const gen = useRef(0)
  const montat = useRef(true)
  useEffect(() => { montat.current = true; return () => { montat.current = false } }, [])

  const numara = useCallback(async () => {
    const g = ++gen.current
    const { count, error } = await supabase.from('v_evogps_trackere').select('tracker_id', { count: 'exact', head: true }).or('zile_de_legat.gt.0,zile_nume_comun.gt.0')
    if (!montat.current || g !== gen.current) return
    if (error) {
      if (esteTabelLipsa(error)) { setInstalat(false); return }
      setInstalat(true); setEroare('Lista nu s-a putut citi.'); return   // L18: eroare ≠ „nimic de legat”
    }
    setInstalat(true); setEroare(''); setDeLegat(count ?? 0)
  }, [])
  useEffect(() => { numara() }, [numara])

  if (!instalat) return null
  const c = { orange: G.orange || '#F59E0B', muted: G.muted || '#8B949E' }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <button onClick={() => setDeschis(true)}
        title="Trackerele EvoGPS și utilajele de care sunt legate. Zilele unui tracker nelegat nu se pun pe niciun utilaj până nu e legat (cu dovadă)."
        style={{ background: G.blue || '#58A6FF', color: '#0D1117', border: 'none', borderRadius: 8, padding: '9px 16px', fontSize: 12, fontWeight: 800,
          cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', justifyContent: 'flex-start' }}>
        🔗 Trackere EvoGPS
      </button>
      <span style={{ fontSize: 10, color: eroare || deLegat > 0 ? c.orange : c.muted }}>
        {eroare || (deLegat == null ? '…' : deLegat > 0 ? `${deLegat} trackere de verificat (zile de legat / nume comun)` : 'Nimic de legat.')}
      </span>
      {deschis && <PanouTrackere G={G} showToast={showToast} onClose={() => { setDeschis(false); numara() }} />}
    </div>
  )
}

function PanouTrackere({ G, showToast, onClose }) {
  const [trackere, setTrackere] = useState(null)
  const [legaturi, setLegaturi] = useState(null)
  const [active, setActive] = useState([])
  const [poate, setPoate] = useState(false)
  const [eroareDrept, setEroareDrept] = useState('')
  const [eroare, setEroare] = useState('')
  const [form, setForm] = useState(null)   // { tip: 'leaga' | 'inchide' | 'anuleaza', … }
  const [lucreaza, setLucreaza] = useState(false)
  const gen = useRef(0)

  const incarca = useCallback(async () => {
    const g = ++gen.current
    setEroare('')
    try {
      const [t, l, a, p] = await Promise.all([
        keyset(() => supabase.from('v_evogps_trackere').select('id:tracker_id, nume, legatura_azi_id, activ_azi_id, valabil_de_la, valabil_pana_la, zile_de_legat, prima_zi_de_legat, ultima_zi_de_legat, ultima_primire, zile_nume_comun, ultima_zi_nume_comun, activ_ales_de_import'), 'tracker_id'),
        keyset(() => supabase.from('logistica_evogps_legaturi').select('id, asset_id, valabil_de_la, valabil_pana_la, dovada, creata_la, inchisa_la, anulata_la, motiv_anulare, tracker:logistica_evogps_trackere(nume)')),
        keyset(() => supabase.from('logistica_active').select('id, cod_intern, nr_inmatriculare, marca, model, vandut')),
        supabase.rpc('fn_fleetlink_poate_porni'),
      ])
      if (g !== gen.current) return
      setTrackere(t); setLegaturi(l); setActive(a)
      // L18 (r1 P2-8): eroarea verificării dreptului NU e „fără drept”: se spune, iar acțiunile rămân ascunse până la o verificare reușită
      setPoate(!p.error && p.data === true); setEroareDrept(p.error ? 'Dreptul de legare nu s-a putut verifica (reîncarcă fereastra).' : '')
    } catch (e) {
      if (g !== gen.current) return
      setEroare('Datele nu s-au putut citi: ' + (e.message || e))   // L18
    }
  }, [])
  useEffect(() => { incarca() }, [incarca])

  const activId = new Map(active.map(a => [a.id, a]))
  // L24 (r1 P2-9): răspunsul unei acțiuni atinge DOAR formularul ei (dacă între timp e alt formular, nu-l închide și nu-i schimbă cheia);
  // cât se salvează, nu se poate deschide alt formular
  const trimite = async () => {
    if (lucreaza || !form) return
    const f = form
    setLucreaza(true)
    try {
      let res
      if (f.tip === 'leaga') {
        res = await supabase.rpc('fn_evogps_legatura_adauga', { p_cheie: f.cheie, p_tracker: f.tracker, p_asset_id: Number(f.asset) || null,
          p_de_la: f.deLa || null, p_pana_la: f.panaLa || null, p_dovada: f.dovada })
      } else {
        res = await supabase.rpc('fn_evogps_legatura_inchide', { p_legatura_id: f.legatura.id, p_pana_la_citit: f.legatura.valabil_pana_la,
          p_pana_la: f.tip === 'inchide' ? (f.panaLa || null) : null, p_anuleaza: f.tip === 'anuleaza', p_motiv: f.tip === 'anuleaza' ? f.motiv : null })
      }
      const r = clasificaRaspunsLegare(res.error, res.status)
      if (r.tip === 'ok') {
        const d = res.data || {}
        showToast?.(f.tip === 'leaga' ? `✓ Tracker legat${d.reluate ? `: ${d.reluate} zile puse pe utilaj` : ''}${d.duplicat ? ' (era deja salvat)' : ''}.`
          : f.tip === 'inchide' ? `✓ Legătura închisă${d.zile_de_legat ? `; ${d.zile_de_legat} zile redevin „de legat”` : ''}.`
          : `✓ Legătura anulată${d.zile_de_legat ? `; ${d.zile_de_legat} zile redevin „de legat”` : ''}.`, 'success')
        setForm(cur => (cur && cur.id === f.id ? null : cur))
      } else if (r.tip === 'refuz') {
        showToast?.('⚠️ ' + r.text, 'error')
        // refuz determinist: formularul rămâne (se poate corecta); legarea primește o cheie nouă (alte date = altă intenție)
        if (f.tip === 'leaga') setForm(cur => (cur && cur.id === f.id ? { ...cur, cheie: cheieNoua() } : cur))
      } else {
        // L05: rezultat necunoscut → lista se recitește; o retrimitere folosește ACEEAȘI cheie (dacă s-a salvat, RPC-ul întoarce „duplicat”)
        showToast?.('ℹ️ ' + r.text, 'warn')
      }
    } catch {
      showToast?.('ℹ️ ' + clasificaRaspunsLegare({ message: 'retea' }, 0).text, 'warn')
    } finally {
      setLucreaza(false)
      incarca()
    }
  }

  const c = { card: G.card || '#161B22', text: G.text || '#E6EDF3', muted: G.muted || '#8B949E', border: G.border || '#30363D', orange: G.orange || '#F59E0B',
    red: G.red || '#F85149', green: G.green || '#3FB950', blue: G.blue || '#58A6FF' }
  const th = { padding: 6, textAlign: 'left', color: c.muted, fontSize: 11, fontWeight: 600 }
  const td = { padding: 6, fontSize: 12, color: c.text, borderTop: `1px solid ${c.border}55`, verticalAlign: 'top' }
  const inp = { background: '#0D1117', color: c.text, border: `1px solid ${c.border}`, borderRadius: 4, padding: '5px 8px', fontSize: 12 }
  const btn = (bg, fg = '#fff') => ({ background: bg, color: fg, border: 'none', borderRadius: 6, padding: '5px 10px', fontSize: 11, fontWeight: 700, cursor: 'pointer' })
  // r2 P2: și trackerele legate azi, dar cu zile cu nume comun (ziua e scoasă din calcul; omul trebuie s-o vadă)
  const deLegat = (trackere || []).filter(t => Number(t.zile_de_legat) > 0 || Number(t.zile_nume_comun) > 0 || t.legatura_azi_id == null)
    .sort((a, b) => Number(b.zile_de_legat) - Number(a.zile_de_legat) || a.nume.localeCompare(b.nume))
  const stareLeg = l => l.anulata_la ? 'anulată' : l.valabil_pana_la ? `până la ${fmtZi(l.valabil_pana_la)}` : 'deschisă'
  const deschideLegare = t => {
    // ziua de început propusă: prima zi de legat, dar după ultima zi cu nume comun (altfel legarea e refuzată)
    let deLa = t.prima_zi_de_legat || ''
    if (t.ultima_zi_nume_comun && (!deLa || deLa <= t.ultima_zi_nume_comun)) deLa = ziUrmatoare(t.ultima_zi_nume_comun)
    setForm({ id: cheieNoua(), tip: 'leaga', cheie: cheieNoua(), tracker: t.nume, asset: '', deLa, panaLa: '', dovada: '' })
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.8)', zIndex: 260, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ background: c.card, color: c.text, border: `1px solid ${c.border}`, borderRadius: 8, width: '95vw', maxWidth: 1100, maxHeight: '88vh', overflowY: 'auto', padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>🔗 Trackere EvoGPS — legarea de utilaje</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: c.muted, cursor: 'pointer', fontSize: 20 }}>✕</button>
        </div>
        <div style={{ fontSize: 11, color: c.muted, marginBottom: 12, lineHeight: 1.5 }}>
          Un tracker EvoGPS se recunoaște după numele lui EXACT din raport. Zilele lui intră la km / orele unui utilaj DOAR dacă trackerul e legat de
          utilaj în ziua respectivă. Un tracker nelegat nu se potrivește „după nume”: zilele lui așteaptă aici, „de legat”. Un tracker mutat pe alt
          utilaj: închideți legătura veche la ultima zi, apoi legați-l pe utilajul nou de a doua zi. Un nume folosit de mai multe trackere nu se poate
          lega în zilele în care s-au amestecat: dați fiecărui tracker un nume unic în EvoGPS.
          {eroareDrept ? <><br /><strong style={{ color: c.red }}>{eroareDrept}</strong></>
            : !poate && <><br /><strong style={{ color: c.text }}>Doar owner-ul sau un administrator al Logisticii poate lega trackerele.</strong></>}
        </div>
        {eroare && <div style={{ color: c.red, fontSize: 13, marginBottom: 10 }}>{eroare}</div>}
        {!eroare && trackere === null && <div style={{ color: c.muted, fontSize: 13 }}>Se încarcă…</div>}

        {form && (
          <div style={{ border: `1px solid ${c.blue}66`, borderRadius: 8, padding: 12, marginBottom: 14, background: c.blue + '11' }}>
            {form.tip === 'leaga' && (
              <>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Leagă trackerul <span style={{ fontFamily: 'monospace', whiteSpace: 'pre' }}>„{form.tracker}”</span></div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <label style={{ fontSize: 11, color: c.muted }}>Utilaj<br />
                    <select value={form.asset} onChange={e => setForm({ ...form, asset: e.target.value })} style={{ ...inp, minWidth: 320 }}>
                      <option value="">— alege utilajul —</option>
                      {[...active].sort((a, b) => (a.vandut ? 1 : 0) - (b.vandut ? 1 : 0) || etActiv(a).localeCompare(etActiv(b))).map(a =>
                        <option key={a.id} value={a.id}>{etActiv(a)}{a.vandut ? ' (vândut)' : ''}</option>)}
                    </select>
                  </label>
                  <label style={{ fontSize: 11, color: c.muted }}>De la (prima zi)<br />
                    <input type="date" value={form.deLa} onChange={e => setForm({ ...form, deLa: e.target.value })} style={inp} />
                  </label>
                  <label style={{ fontSize: 11, color: c.muted }}>Până la (gol = în continuare)<br />
                    <input type="date" value={form.panaLa} onChange={e => setForm({ ...form, panaLa: e.target.value })} style={inp} />
                  </label>
                </div>
                <label style={{ fontSize: 11, color: c.muted, display: 'block', marginTop: 8 }}>Dovada (de unde știți că e trackerul acestui utilaj: montaj, plăcuța din EvoGPS, verificare la bord…)<br />
                  <textarea value={form.dovada} onChange={e => setForm({ ...form, dovada: e.target.value })} rows={2} style={{ ...inp, width: '100%', boxSizing: 'border-box' }} />
                </label>
              </>
            )}
            {form.tip === 'inchide' && (
              <>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Închide legătura <span style={{ fontFamily: 'monospace', whiteSpace: 'pre' }}>„{form.legatura.tracker?.nume}”</span> → {etActiv(activId.get(form.legatura.asset_id))}</div>
                <label style={{ fontSize: 11, color: c.muted }}>Ultima zi pe acest utilaj<br />
                  <input type="date" value={form.panaLa} onChange={e => setForm({ ...form, panaLa: e.target.value })} style={inp} />
                </label>
                <div style={{ fontSize: 11, color: c.muted, marginTop: 6 }}>Zilele de după ultima zi nu mai contează pe acest utilaj și redevin „de legat”.</div>
              </>
            )}
            {form.tip === 'anuleaza' && (
              <>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: c.red }}>Anulează legătura greșită <span style={{ fontFamily: 'monospace', whiteSpace: 'pre' }}>„{form.legatura.tracker?.nume}”</span> → {etActiv(activId.get(form.legatura.asset_id))}</div>
                <label style={{ fontSize: 11, color: c.muted, display: 'block' }}>Motivul<br />
                  <input value={form.motiv} onChange={e => setForm({ ...form, motiv: e.target.value })} style={{ ...inp, width: '100%', boxSizing: 'border-box' }} />
                </label>
                <div style={{ fontSize: 11, color: c.muted, marginTop: 6 }}>Toate zilele legăturii nu mai contează pe acest utilaj și redevin „de legat”. Legătura rămâne în istoric, marcată anulată.</div>
              </>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button onClick={trimite} disabled={lucreaza} style={{ ...btn(form.tip === 'anuleaza' ? c.red : c.green), opacity: lucreaza ? 0.5 : 1 }}>{lucreaza ? '⏳ Se salvează…' : 'Salvează'}</button>
              <button onClick={() => setForm(null)} disabled={lucreaza} style={btn('transparent', c.muted)}>Renunță</button>
            </div>
          </div>
        )}

        {trackere && (
          <>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Trackere fără legătură azi, cu zile de legat sau cu nume comun ({deLegat.length})</div>
            <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 18 }}>
              <thead><tr><th style={th}>Tracker (numele exact)</th><th style={th}>Zile de legat</th><th style={th}>Nume comun</th><th style={th}>Importul ghicise</th><th style={th}></th></tr></thead>
              <tbody>
                {deLegat.length === 0 && <tr><td style={td} colSpan={5}>Nimic de legat.</td></tr>}
                {deLegat.map(t => (
                  <tr key={t.id}>
                    <td style={{ ...td, fontFamily: 'monospace', whiteSpace: 'pre' }}>{t.nume}</td>
                    <td style={td}>{Number(t.zile_de_legat) > 0 ? `${t.zile_de_legat} (${fmtZi(t.prima_zi_de_legat)} – ${fmtZi(t.ultima_zi_de_legat)})` : '—'}</td>
                    <td style={{ ...td, color: Number(t.zile_nume_comun) > 0 ? c.red : c.muted }}>{Number(t.zile_nume_comun) > 0 ? `${t.zile_nume_comun} zile, ultima ${fmtZi(t.ultima_zi_nume_comun)}` : '—'}</td>
                    <td style={{ ...td, color: c.muted }}>{t.activ_ales_de_import ? etActiv(activId.get(t.activ_ales_de_import)) + ' (nu decide)' : '—'}</td>
                    <td style={td}>{poate && <button onClick={() => deschideLegare(t)} disabled={lucreaza} style={{ ...btn(c.blue, '#0D1117'), opacity: lucreaza ? 0.5 : 1 }}>Leagă…</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {legaturi && (
          <>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Legături (istoric complet: {legaturi.length})</div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Tracker</th><th style={th}>Utilaj</th><th style={th}>De la</th><th style={th}>Stare</th><th style={th}>Dovada</th><th style={th}></th></tr></thead>
              <tbody>
                {legaturi.length === 0 && <tr><td style={td} colSpan={6}>Nicio legătură încă.</td></tr>}
                {[...legaturi].sort((a, b) => (a.tracker?.nume || '').localeCompare(b.tracker?.nume || '') || String(b.valabil_de_la).localeCompare(String(a.valabil_de_la))).map(l => (
                  <tr key={l.id} style={{ opacity: l.anulata_la ? 0.55 : 1 }}>
                    <td style={{ ...td, fontFamily: 'monospace', whiteSpace: 'pre' }}>{l.tracker?.nume}</td>
                    <td style={td}>{etActiv(activId.get(l.asset_id))}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtZi(l.valabil_de_la)}</td>
                    <td style={{ ...td, color: l.anulata_la ? c.red : c.text }}>{stareLeg(l)}{l.motiv_anulare ? ` — ${l.motiv_anulare}` : ''}</td>
                    <td style={{ ...td, color: c.muted }}>{l.dovada}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      {poate && !l.anulata_la && <>
                        <button onClick={() => setForm({ id: cheieNoua(), tip: 'inchide', legatura: l, panaLa: '' })} disabled={lucreaza} style={{ ...btn(c.orange, '#0D1117'), marginRight: 4, opacity: lucreaza ? 0.5 : 1 }}>Închide…</button>
                        <button onClick={() => setForm({ id: cheieNoua(), tip: 'anuleaza', legatura: l, motiv: '' })} disabled={lucreaza} style={{ ...btn(c.red), opacity: lucreaza ? 0.5 : 1 }}>Anulează…</button>
                      </>}
                    </td>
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
