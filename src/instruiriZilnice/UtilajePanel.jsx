// UtilajePanel.jsx — „Utilaje pe șantier” în fila „🦺 Instruiri zilnice”: MP-ul alocă / mută / elimină utilaje pe proiectul lui (migrarea 20270227a, RPC-uri cu verificare de drept în BD).
// Alocarea intră imediat (aprobată) pe site-ul proiectului; dacă utilajul e pe alt șantier, alocarea veche se închide la data mutării. Eroarea NU e „listă goală”; încărcările au token de generație.
import { useCallback, useEffect, useRef, useState } from 'react'
import { G } from '../NodCuplareVizualizare.jsx'
import * as api from './utilajeMpApi.js'
import { ziRo } from './instruiriApi.js'

const Sx = {
  card: { background: G.surface, border: `1px solid ${G.border2}`, borderRadius: 12, padding: '10px 12px', marginBottom: 12 },
  mic: { fontSize: 12, color: G.muted },
  td: { padding: '4px 6px', fontSize: 13, borderBottom: `1px solid ${G.border2}33` },
  inp: { background: G.bg, color: G.text, border: `1px solid ${G.border2}`, borderRadius: 6, padding: '4px 6px', fontSize: 13 },
  eroare: { background: G.red + '18', border: `1px solid ${G.red}66`, color: G.text, borderRadius: 10, padding: '8px 12px', fontSize: 13, margin: '8px 0' },
  ok: { background: G.green + '18', border: `1px solid ${G.green}66`, color: G.text, borderRadius: 10, padding: '6px 12px', fontSize: 13, margin: '8px 0' },
}
const plus = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const fmt = d => (d ? String(d).split('-').reverse().join('.') : '—')
const textEroare = e => {
  const m = e?.message || String(e || 'eroare necunoscută')
  return api.MIGRARE_UTILAJE_LIPSA.test(m) ? 'Alocarea utilajelor din Instruiri zilnice nu e disponibilă încă (baza de date nu are migrarea 20270227a aplicată).' : m
}

export default function UtilajePanel({ client, proiect, data, canEdit = false, onSchimbat = () => {} }) {
  const [alocate, setAlocate] = useState(null)       // null = se încarcă
  const [disponibile, setDisponibile] = useState([])
  const [eroare, setEroare] = useState('')
  const [mesaj, setMesaj] = useState('')
  const [lucru, setLucru] = useState(false)
  const [alege, setAlege] = useState('')
  const [pana, setPana] = useState(plus(data, 30))
  const gen = useRef(0)
  const act = useRef(0)   // token de generație al ACȚIUNILOR: se schimbă la proiect / zi nouă și la demontare; o acțiune întoarsă după asta nu mai atinge starea (nici A → B → A)
  const ocupat = useRef(false)
  const cheie = `${proiect.id}|${data}`
  const cheieCurenta = useRef(cheie); cheieCurenta.current = cheie

  const incarca = useCallback(async (pastreaza = false) => {   // pastreaza = reîncărcare DUPĂ o acțiune: eroarea / mesajul acțiunii rămân vizibile
    const g = ++gen.current
    if (!pastreaza) { setAlocate(null); setEroare('') }
    try {
      const [a, d] = await Promise.all([api.utilajeAlocate(client, proiect, data), canEdit ? api.utilajeDisponibile(client, proiect, data) : Promise.resolve([])])
      if (g !== gen.current) return
      setAlocate(a); setDisponibile(d)
    } catch (e) { if (g === gen.current) setEroare(textEroare(e)) }
  }, [client, proiect, data, canEdit])
  useEffect(() => { incarca() }, [incarca])
  // la proiect / zi nouă și la demontare: acțiunea veche nu mai atinge starea ȘI nu mai ține comenzile blocate (lucru / gardă resetate)
  useEffect(() => { act.current++; ocupat.current = false; setLucru(false); return () => { act.current++; gen.current++ } }, [cheie])
  useEffect(() => { setAlege(''); setPana(plus(data, 30)); setMesaj('') }, [proiect.id, data])

  const ruleaza = async (f, ok) => {
    if (ocupat.current) return
    ocupat.current = true; setLucru(true); setEroare(''); setMesaj('')
    const a = act.current
    try { await f(); if (act.current === a) setMesaj(ok) }
    catch (e) { if (act.current === a) setEroare(textEroare(e)) }
    finally { if (act.current === a) { ocupat.current = false; setLucru(false) } }   // garda o eliberează DOAR acțiunea care o deține (una veche nu dezarmează garda uneia noi)
    if (act.current === a) { await incarca(true); if (act.current === a) onSchimbat() }
  }
  const aseaza = () => {
    const u = disponibile.find(x => String(x.active_id) === alege); if (!u) return
    if (!pana || pana < data) { setEroare('Data de sfârșit trebuie să fie în ziua alocării sau după ea.'); return }
    if (u.site_curent_id && !window.confirm(`Utilajul ${u.eticheta} e acum pe ${u.site_curent_nume}. Îl muți aici de la ${fmt(data)}? Alocarea de acolo se închide la această dată.`)) return
    return ruleaza(() => api.alocaUtilaj(client, { proiectId: proiect.id, activeId: u.active_id, dataStart: data, dataEnd: pana, alocareVazuta: u.alocare_curenta_id }),
      u.site_curent_id ? `Utilajul ${u.eticheta} a fost mutat aici de la ${fmt(data)}.` : `Utilajul ${u.eticheta} a fost alocat aici de la ${fmt(data)}.`)
  }
  const scoate = r => {
    if (!window.confirm(`Scoți utilajul ${r.eticheta} de pe acest șantier de la ${fmt(data)}?`)) return
    return ruleaza(() => api.elibereazaUtilaj(client, { proiectId: proiect.id, activeId: r.active_id, data, alocareVazuta: r.alocare_id }), `Utilajul ${r.eticheta} a fost scos de pe șantier de la ${fmt(data)}.`)
  }
  const aici = new Set((alocate || []).map(r => r.active_id))
  const optiuni = disponibile.filter(u => !aici.has(u.active_id))

  return (
    <div style={Sx.card} data-test="utilaje-panou">
      <div style={{ fontWeight: 700, marginBottom: 6 }}>🚜 Utilaje pe șantier la {fmt(data)}</div>
      {alocate === null && !eroare && <div style={Sx.mic}>Se încarcă…</div>}
      {eroare && <div style={Sx.eroare} data-test="utilaje-eroare">{eroare}</div>}
      {mesaj && <div style={Sx.ok} data-test="utilaje-mesaj">✓ {mesaj}</div>}
      {alocate && (alocate.length === 0
        ? <div style={{ ...Sx.mic, color: G.yellow }} data-test="utilaje-gol">Niciun utilaj alocat pe acest șantier la această dată — lista de utilaje din PDF va ieși goală.</div>
        : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }} data-test="utilaje-lista">
            <tbody>{alocate.map(r => (
              <tr key={r.alocare_id}>
                <td style={Sx.td}>{r.eticheta}{r.tip ? <span style={Sx.mic}> · {r.tip}</span> : null}</td>
                <td style={Sx.td}><span style={Sx.mic}>până la {fmt(r.data_end)}</span></td>
                <td style={Sx.td}>{r.pusa_de_mp ? <span style={Sx.mic} data-test="utilaj-mp">pusă de MP: {r.pusa_de_mp.de_nume}, {fmt(ziRo(r.pusa_de_mp.la))}</span> : ''}</td>
                <td style={Sx.td}>{canEdit && <button style={Sx.inp} disabled={lucru} onClick={() => scoate(r)} data-test="utilaj-scoate">Scoate</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        ))}
      {canEdit && alocate && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
          <select style={{ ...Sx.inp, maxWidth: 360 }} value={alege} disabled={lucru} onChange={e => setAlege(e.target.value)} data-test="utilaj-alege">
            <option value="">— alege utilajul de alocat / mutat aici —</option>
            {optiuni.map(u => <option key={u.active_id} value={u.active_id}>{u.eticheta}{u.tip ? ` (${u.tip})` : ''} — {u.site_curent_nume ? `acum pe ${u.site_curent_nume}` : 'liber'}</option>)}
          </select>
          <label style={Sx.mic}>până la <input type="date" style={Sx.inp} value={pana} min={data} disabled={lucru} onChange={e => setPana(e.target.value)} data-test="utilaj-pana" /></label>
          <button style={{ ...Sx.inp, fontWeight: 700 }} disabled={lucru || !alege} onClick={aseaza} data-test="utilaj-aloca">➕ Alocă / mută aici</button>
        </div>
      )}
      <div style={{ ...Sx.mic, marginTop: 6 }}>Alocarea intră imediat (aprobată) și apare în Logistică marcată „pusă de MP”; Logistica o poate corecta sau anula. Doar utilaje funcționale și nevândute; dacă utilajul are mai multe alocări suprapuse la data cerută, MP-ul nu le atinge (se rezolvă din Logistică).</div>
    </div>
  )
}
