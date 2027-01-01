// ═══════════════════════════════════════════════════════════════════════════
// restDecontat/JurnalSantierSectiune.jsx — în „💰 Rest de decontat”: jurnalul de șantier (versiuni confirmate), oferta Doclib pe devize și
// comparația revizuit / lucrat / decontat / de facturat la o dată aleasă. BD: migrarea 20270402a (NEAPLICATĂ până la „da”-ul owner-ului).
// Până la aplicarea migrării secțiunea NU apare: sonda fn_executie_jurnal_stare răspunde „funcție inexistentă” (PGRST202 / 42883 / 404) →
// nimic afișat, restul tab-ului rămâne neschimbat. Orice altă eroare a sondei se arată (L18: eroare ≠ gol).
// Drepturile: exact ca la Rest de decontat (fn_rest_decontat_drept, verificat pe server în fiecare RPC); `poate_confirma` vine din BD.
// L24: fiecare citire poartă un token de generație; răspunsul altui proiect / după demontare nu se aplică.
// ═══════════════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { SCHEMA_JURNAL } from './jurnalEcranLogica.js'
import IncarcareJurnal from './IncarcareJurnal.jsx'
import IncarcareOfertaDoclib from './IncarcareOfertaDoclib.jsx'
import ComparatieJurnal from './ComparatieJurnal.jsx'

const G = { card: '#1C2128', card2: '#21262D', text: '#E6EDF3', muted: '#8B949E', dim: '#6E7681', border: '#30363D', blue: '#58A6FF',
  green: '#2EA043', yellow: '#D29922', red: '#F85149', purple: '#A371F7' }
const S = {
  btn: { background: 'transparent', border: `1px solid ${G.border}`, borderRadius: 6, color: G.blue, cursor: 'pointer', fontSize: 13, padding: '6px 12px', fontFamily: 'inherit' },
  err: { color: G.red, background: G.red + '14', border: `1px solid ${G.red}44`, borderRadius: 8, padding: '8px 12px', fontSize: 13, margin: '8px 0', whiteSpace: 'pre-wrap' },
}
const fmtZi = z => (z ? String(z).slice(0, 10).split('-').reverse().join('.') : '—')

/** funcția încă nu există pe server (migrarea neaplicată): PostgREST PGRST202 / 404, Postgres 42883 */
export const faraMigrare = r => !!r?.error && (r.error.code === 'PGRST202' || r.error.code === '42883' || r.status === 404)

export default function JurnalSantierSectiune({ proiectId, codProiect = null, client = supabase, onSchimbat }) {
  const pid = Number(proiectId)
  const [stare, setStare] = useState(null)          // null = se verifică | { absent } | { eroare } | { ok: răspunsul sondei }
  const [surse, setSurse] = useState(null)          // null | { citire } | { date } | { eroare }
  const [panou, setPanou] = useState(null)          // null | 'jurnal' | 'oferta' | 'comparatie'
  const [reload, setReload] = useState(0)
  const [blocat, setBlocat] = useState(false)       // o trimitere are rezultat nelămurit: panoul nu se închide
  const gen = useRef(0), genSurse = useRef(0)

  // L05 / L24: la RECITIRE (după o confirmare, inclusiv cu rezultat necunoscut) starea veche a ACELUIAȘI proiect rămâne afișată până vin
  // datele noi — secțiunea și panoul deschis (cu cererea în curs și progresul pe tronsoane) NU se demontează; o eroare a recitirii se arată
  // lângă datele vechi. Doar la schimbarea proiectului (sau la prima citire) se pornește de la zero.
  useEffect(() => {
    const g = ++gen.current
    setStare(s => (s?.ok && s.pid === pid ? { ...s, recitire: true, eroareRecitire: null } : null))
    ;(async () => {
      let r
      try { r = await client.rpc('fn_executie_jurnal_stare', { p_proiect: pid }) } catch (e) { r = { error: { message: e?.message || String(e) } } }
      if (g !== gen.current) return
      const pastreaza = m => setStare(s => (s?.ok && s.pid === pid ? { ...s, recitire: false, eroareRecitire: m } : null))
      if (faraMigrare(r)) { setStare(s => (s?.ok && s.pid === pid ? { ...s, recitire: false, eroareRecitire: 'funcția nu mai răspunde' } : { absent: true })); return }
      if (r?.error) { const m = r.error.message || String(r.error.code || 'eroare'); setStare(s => (s?.ok && s.pid === pid ? { ...s, recitire: false, eroareRecitire: m } : { eroare: m })); return }
      if (!r?.data || r.data.schema !== SCHEMA_JURNAL) { pastreaza('răspuns necunoscut de la server'); setStare(s => s || { absent: true }); return }
      setStare({ ok: r.data, pid })
    })()
    return () => { gen.current++ }
  }, [pid, client, reload])

  // sursele (un singur instantaneu din BD) se citesc la deschiderea unui panou și după fiecare confirmare
  const trebuieSurse = panou != null && !!stare?.ok
  useEffect(() => {
    if (!trebuieSurse) return undefined
    const g = ++genSurse.current
    // la recitire (după o confirmare) datele vechi rămân până vin cele noi: panoul deschis nu se demontează și își păstrează rezultatul
    setSurse(s => (s?.date && s.pid === pid ? { ...s, citire: true } : { citire: true }))
    ;(async () => {
      let r
      try { r = await client.rpc('fn_executie_jurnal_surse', { p_proiect: pid }) } catch (e) { r = { error: { message: e?.message || String(e) } } }
      if (g !== genSurse.current) return
      if (r?.error || !r?.data || r.data.schema !== SCHEMA_JURNAL) {
        const m = r?.error?.message || 'răspuns necunoscut de la server'
        setSurse(s => (s?.date && s.pid === pid ? { ...s, citire: false, eroare: m } : { eroare: m }))
        return
      }
      setSurse({ pid, date: r.data })
    })()
    return () => { genSurse.current++ }
  }, [trebuieSurse, pid, client, reload])
  useEffect(() => () => { gen.current++; genSurse.current++ }, [])
  useEffect(() => { setPanou(null); setBlocat(false) }, [pid])

  if (!stare || stare.absent) return null
  if (stare.eroare) {
    return (
      <div style={{ background: G.card, border: `1px solid ${G.border}`, borderRadius: 10, padding: '8px 12px', marginBottom: 10 }} data-jurnal-eroare="1">
        <div style={S.err}>Jurnalul de șantier nu s-a putut citi: {stare.eroare}</div>
        <button style={S.btn} onClick={() => setReload(x => x + 1)}>Reîncearcă</button>
      </div>
    )
  }
  const st = stare.ok
  const ja = st.jurnal_activ
  const comuta = p => { if (!blocat) setPanou(x => (x === p ? null : p)) }
  const gata = () => { setReload(x => x + 1); onSchimbat?.() }
  return (
    <div style={{ background: G.card, border: `1px solid ${G.purple}44`, borderRadius: 10, padding: '10px 12px', marginBottom: 12 }} data-jurnal-sectiune="1">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: G.text }}>📓 Jurnal de șantier și comparația cu oferta</div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {st.poate_confirma && <button style={{ ...S.btn, color: panou === 'jurnal' ? G.yellow : G.blue }} disabled={blocat} onClick={() => comuta('jurnal')}>📥 Încarcă jurnalul (.xlsx)</button>}
          {st.poate_confirma && <button style={{ ...S.btn, color: panou === 'oferta' ? G.yellow : G.blue }} disabled={blocat} onClick={() => comuta('oferta')}>📥 Încarcă oferta Doclib (.xls)</button>}
          <button style={{ ...S.btn, color: panou === 'comparatie' ? G.yellow : G.blue }} disabled={blocat} onClick={() => comuta('comparatie')}>📊 Comparația la o dată</button>
        </div>
      </div>
      <div style={{ fontSize: 12.5, color: G.muted, marginTop: 4 }} data-jurnal-activ={ja ? ja.id : ''}>
        {ja
          ? <>Versiunea activă: <strong style={{ color: G.text }}>{ja.fisier_nume}</strong> · zile {fmtZi(ja.prima_zi)} – {fmtZi(ja.ultima_zi)} · raport {fmtZi(ja.data_raport)} · {ja.articole} articole, {ja.celule} cantități pe zile · confirmată {fmtZi(ja.confirmat_la)}</>
          : 'Niciun jurnal confirmat pe acest proiect.'}
        {' '}· {st.versiuni || 0} versiuni în istoric · {st.oferta_loturi || 0} obiecte cu oferta din Doclib
        {stare.recitire && <span style={{ color: G.dim }} data-recitire="1"> · se recitește…</span>}
      </div>
      {stare.eroareRecitire && <div style={S.err} data-eroare-recitire="1">Recitirea stării n-a reușit — se arată cea de dinainte: {stare.eroareRecitire} <button style={S.btn} onClick={() => setReload(x => x + 1)}>Reîncearcă</button></div>}
      {panou && surse?.citire && <div style={{ color: G.dim, fontSize: 13, padding: '8px 0' }}>Se citesc datele proiectului…</div>}
      {panou && surse?.eroare && <div style={S.err}>{surse.date ? 'Recitirea datelor n-a reușit — se arată cele de dinainte' : 'Datele proiectului nu s-au putut citi'}: {surse.eroare} <button style={S.btn} onClick={() => setReload(x => x + 1)}>Reîncearcă</button></div>}
      {panou === 'jurnal' && surse?.date && (
        <IncarcareJurnal key={pid} proiectId={pid} client={client} surse={surse.date} surseVechi={!!surse.citire || !!surse.eroare} onGata={gata} onBlocat={setBlocat} onInchide={() => setPanou(null)} />
      )}
      {panou === 'oferta' && surse?.date && (
        <IncarcareOfertaDoclib key={pid} proiectId={pid} client={client} surse={surse.date} surseVechi={!!surse.citire || !!surse.eroare} onGata={gata} onBlocat={setBlocat} onInchide={() => setPanou(null)} />
      )}
      {panou === 'comparatie' && surse?.date && <ComparatieJurnal key={pid} surse={surse.date} codProiect={codProiect} />}
    </div>
  )
}
