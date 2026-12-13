// LogisticaAlocari.jsx — tab „Alocări utilaje” în Logistică (Mitrache & colegii): lista alocărilor pe șantier (active la data X / expirate / toate; filtru „puse de MP”), prelungire în masă,
// alocare / mutare, închidere, anulare. Totul prin RPC-urile migrării 20270227b (drept de Logistică verificat în BD, jurnal); aici doar ecranul. Eroarea NU e „listă goală”; încărcările au token „ultimul câștigă”.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { G } from '../NodCuplareVizualizare.jsx'
import { ziBucuresti } from '../adminAlerte.js'
import { ultimulCastiga } from '../instruiriZilnice/utilajeMpApi.js'
import * as api from './alocariApi.js'
import { ziRo } from '../instruiriZilnice/instruiriApi.js'

const Sx = {
  card: { background: G.surface, border: `1px solid ${G.border2}`, borderRadius: 12, padding: '10px 12px', marginBottom: 12 },
  mic: { fontSize: 12, color: G.muted },
  th: { textAlign: 'left', fontSize: 11, color: G.muted, padding: '4px 6px', borderBottom: `1px solid ${G.border2}` },
  td: { padding: '4px 6px', fontSize: 13, borderBottom: `1px solid ${G.border2}33` },
  inp: { background: G.bg, color: G.text, border: `1px solid ${G.border2}`, borderRadius: 6, padding: '4px 6px', fontSize: 13 },
  eroare: { background: G.red + '18', border: `1px solid ${G.red}66`, color: G.text, borderRadius: 10, padding: '8px 12px', fontSize: 13, margin: '8px 0' },
  ok: { background: G.green + '18', border: `1px solid ${G.green}66`, color: G.text, borderRadius: 10, padding: '6px 12px', fontSize: 13, margin: '8px 0' },
}
const plus = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const fmt = d => (d ? String(d).split('-').reverse().join('.') : '—')
const textEroare = e => { const m = e?.message || String(e || 'eroare necunoscută'); return api.MIGRARE_ALOCARI_LIPSA.test(m) ? 'Panoul de alocări nu e disponibil încă (baza de date nu are migrarea 20270227b aplicată).' : m }

export default function LogisticaAlocari({ client = supabase, canEdit: canEditPagina = false, azi = ziBucuresti() }) {
  const [eroareDrept, setEroareDrept] = useState('')
  const [dreptModul, setDreptModul] = useState(false)   // dreptul REAL din BD (owner / logistica / logistica.active admin|editor), aliniat cu RPC-urile; pagina știe doar intrarea „logistica”
  const canEdit = canEditPagina || dreptModul
  const [data, setData] = useState(azi)
  const [mod, setMod] = useState('active')
  const [siteId, setSiteId] = useState('')
  const [doarMp, setDoarMp] = useState(false)
  const [lista, setLista] = useState(null)             // null = se încarcă
  const [siteuri, setSiteuri] = useState([])
  const [utilaje, setUtilaje] = useState([])
  const [sel, setSel] = useState(new Set())
  const [panaNou, setPanaNou] = useState(plus(azi, 60))
  const [nou, setNou] = useState({ activeId: '', siteId: '', start: azi, end: plus(azi, 60) })
  const [eroare, setEroare] = useState('')
  const [mesaj, setMesaj] = useState('')
  const [lucru, setLucru] = useState(false)
  const gen = useRef(null); if (!gen.current) gen.current = ultimulCastiga()
  const act = useRef(0)
  const ocupat = useRef(false)

  const incarca = useCallback(async (pastreaza = false) => {
    const g = gen.current.nou()
    if (!pastreaza) { setLista(null); setEroare('') }
    try {
      const r = await api.citesteAlocari(client, { data, mod, siteId: siteId ? Number(siteId) : null, doarMp })
      if (!gen.current.curent(g)) return
      setLista(r); setSel(new Set())
    } catch (e) { if (gen.current.curent(g)) setEroare(textEroare(e)) }
  }, [client, data, mod, siteId, doarMp])
  const incarcaRef = useRef(incarca); incarcaRef.current = incarca   // reîncărcarea de după o scriere folosește MEREU filtrele curente, nu cele de la pornirea acțiunii
  useEffect(() => { incarca() }, [incarca])
  useEffect(() => () => { gen.current.invalideaza(); act.current++ }, [])
  // acțiunile (prelungire / alocare / închidere / anulare) NU depind de filtre: schimbarea filtrului nu atinge garda și nu ascunde rezultatul unei scrieri în curs
  useEffect(() => { let viu = true; api.areDreptScriere(client).then(d => { if (viu) { setDreptModul(!!d); setEroareDrept('') } }).catch(e => { if (viu) setEroareDrept(`Nu am putut verifica dreptul de scriere (butoanele pot lipsi): ${e?.message || e}`) }); return () => { viu = false } }, [client])
  useEffect(() => {
    let viu = true
    Promise.all([api.citesteSiteuri(client), canEdit ? api.citesteUtilajeFunctionale(client) : Promise.resolve([])]).then(([s, u]) => { if (viu) { setSiteuri(s); setUtilaje(u) } }).catch(e => { if (viu) setEroare(textEroare(e)) })
    return () => { viu = false }
  }, [client, canEdit])

  const ruleaza = async (f, okText) => {
    if (ocupat.current) return
    ocupat.current = true; setLucru(true); setEroare(''); setMesaj('')
    const a = act.current
    try { await f(); if (act.current === a) setMesaj(okText) } catch (e) { if (act.current === a) setEroare(textEroare(e)) }
    // garda se ține PÂNĂ după reîncărcarea listei (altfel rândurile / bifările vechi ar putea porni o a doua acțiune), inclusiv pe calea de eroare
    try { if (act.current === a) await incarcaRef.current(true) } finally { if (act.current === a) { ocupat.current = false; setLucru(false) } }
  }
  const randuri = lista?.rows || []
  const MAX_LOT = 200   // limita RPC-ului (lot atomic): bifarea nu depășește limita, ca „selectează toate” să nu producă un lot imposibil
  const comuta = id => setSel(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else if (n.size < MAX_LOT) n.add(id); return n })
  const toateSel = () => setSel(s => (s.size > 0 && s.size === Math.min(randuri.length, MAX_LOT) ? new Set() : new Set(randuri.slice(0, MAX_LOT).map(r => r.id))))
  const prelungeste = () => {
    if (!sel.size) return
    if (!panaNou || panaNou < azi) { setEroare('Data nouă de sfârșit trebuie să fie azi sau mai târziu.'); return }
    if (!window.confirm(`Prelungești ${sel.size} alocări până la ${fmt(panaNou)}?`)) return
    return ruleaza(() => api.prelungeste(client, [...sel], panaNou), `${sel.size} alocări prelungite până la ${fmt(panaNou)}.`)
  }
  const inchide = r => {
    const d = window.prompt(`Închizi alocarea ${r.eticheta} (${r.site}) de la ce dată? (AAAA-LL-ZZ)`, azi)
    if (!d) return
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { setEroare('Data trebuie să fie în formatul AAAA-LL-ZZ.'); return }
    return ruleaza(() => api.inchide(client, r.id, d), `Alocarea ${r.eticheta} s-a închis de la ${fmt(d)}.`)
  }
  const anuleaza = r => {
    const m = window.prompt(`Anulezi alocarea ${r.eticheta} (${r.site}, de la ${fmt(r.data_start)})? Motivul (obligatoriu):`)
    if (!m || m.trim().length < 3) { if (m !== null) setEroare('Motivul trebuie să aibă cel puțin 3 caractere.'); return }
    return ruleaza(() => api.anuleaza(client, r.id, m.trim()), `Alocarea ${r.eticheta} a fost anulată.`)
  }
  const aloca = () => {
    const n = nou
    if (!n.activeId || !n.siteId || !n.start || !n.end) { setEroare('Alege utilajul, șantierul și datele.'); return }
    if (n.end < n.start) { setEroare('Data de sfârșit trebuie să fie după start.'); return }
    return ruleaza(async () => {
      const cur = await api.alocareCurenta(client, Number(n.activeId), n.start)
      if (cur?.multiple) throw new Error('Utilajul are mai multe alocări suprapuse la acea dată: închide / anulează întâi pe cele greșite.')
      const util = utilaje.find(u => String(u.id) === String(n.activeId))?.eticheta || `utilaj #${n.activeId}`; const loc = siteuri.find(s => String(s.id) === String(n.siteId))?.name || `site ${n.siteId}`
      const intrebare = cur && cur.site_id !== Number(n.siteId) ? `Utilajul ${util} e acum pe ${cur.site}. Îl muți pe ${loc} de la ${fmt(n.start)} până la ${fmt(n.end)}? Alocarea de acolo se închide la această dată.` : `Aloci utilajul ${util} pe ${loc} de la ${fmt(n.start)} până la ${fmt(n.end)}?`
      if (!window.confirm(intrebare)) throw new Error('Acțiune anulată.')
      await api.aloca(client, { activeId: Number(n.activeId), siteId: Number(n.siteId), dataStart: n.start, dataEnd: n.end, alocareVazuta: cur ? cur.id : null })
    }, 'Alocarea s-a salvat.')
  }
  const titlu = useMemo(() => ({ active: `active la ${fmt(data)}`, expirate: `expirate înainte de ${fmt(data)}`, toate: 'toate (aprobate, nefinalizate)' }[mod]), [mod, data])

  return (
    <div style={Sx.card} data-test="alocari-panou">
      <div style={{ fontWeight: 700, marginBottom: 6 }}>🚜 Alocări utilaje pe șantier — {titlu}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
        <label style={Sx.mic}>la data <input type="date" style={Sx.inp} value={data} onChange={e => e.target.value && setData(e.target.value)} data-test="alocari-data" /></label>
        <select style={Sx.inp} value={mod} onChange={e => setMod(e.target.value)} data-test="alocari-mod"><option value="active">active la data</option><option value="expirate">expirate (sfârșit înainte de data)</option><option value="toate">toate nefinalizate</option></select>
        <select style={Sx.inp} value={siteId} onChange={e => setSiteId(e.target.value)} data-test="alocari-site"><option value="">toate șantierele</option>{siteuri.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <label style={Sx.mic}><input type="checkbox" checked={doarMp} onChange={e => setDoarMp(e.target.checked)} data-test="alocari-doar-mp" /> doar puse de MP</label>
      </div>
      {eroareDrept && <div style={Sx.eroare} data-test="alocari-eroare-drept">{eroareDrept}</div>}
      {lista === null && !eroare && <div style={Sx.mic}>Se încarcă…</div>}
      {eroare && <div style={Sx.eroare} data-test="alocari-eroare">{eroare}</div>}
      {mesaj && <div style={Sx.ok} data-test="alocari-mesaj">✓ {mesaj}</div>}
      {lista && lista.total > randuri.length && <div style={{ ...Sx.mic, color: G.yellow }} data-test="alocari-taiat">Se afișează primele {randuri.length} din {lista.total} alocări: restrânge filtrele (șantier / dată).</div>}
      {lista && (randuri.length === 0
        ? <div style={Sx.mic} data-test="alocari-gol">Nicio alocare pentru filtrele alese.</div>
        : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }} data-test="alocari-lista">
            <thead><tr>{canEdit && <th style={Sx.th}><input type="checkbox" checked={sel.size > 0 && sel.size === Math.min(randuri.length, MAX_LOT)} onChange={toateSel} data-test="alocari-toate" /></th>}<th style={Sx.th}>Utilaj</th><th style={Sx.th}>Șantier</th><th style={Sx.th}>Perioada</th><th style={Sx.th}>Marcaj</th>{canEdit && <th style={Sx.th} />}</tr></thead>
            <tbody>{randuri.map(r => (
              <tr key={r.id} data-test="alocari-rand">
                {canEdit && <td style={Sx.td}><input type="checkbox" checked={sel.has(r.id)} onChange={() => comuta(r.id)} data-test="alocari-bifa" /></td>}
                <td style={Sx.td}>{r.eticheta}{r.tip ? <span style={Sx.mic}> · {r.tip}</span> : null}</td>
                <td style={Sx.td}>{r.site}</td>
                <td style={Sx.td}>{fmt(r.data_start)} → {fmt(r.data_end)}</td>
                <td style={Sx.td}>{r.pusa ? <span style={Sx.mic} data-test="alocari-pusa">pusă de {r.pusa.sursa === 'mp' ? 'MP' : 'Logistică'}: {r.pusa.de_nume}, {fmt(ziRo(r.pusa.la))}</span> : ''}</td>
                {canEdit && <td style={Sx.td}><button style={Sx.inp} disabled={lucru} onClick={() => inchide(r)} data-test="alocari-inchide">Închide</button>{' '}<button style={{ ...Sx.inp, color: G.red }} disabled={lucru} onClick={() => anuleaza(r)} data-test="alocari-anuleaza">Anulează</button></td>}
              </tr>
            ))}</tbody>
          </table>
        ))}
      {canEdit && lista && randuri.length > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
          <span style={Sx.mic} data-test="alocari-nr-bifate">{sel.size} bifate{randuri.length > MAX_LOT ? ` (maxim ${MAX_LOT} pe lot: după prelungire, reia cu restul)` : ''}</span>
          <label style={Sx.mic}>prelungește până la <input type="date" style={Sx.inp} value={panaNou} min={azi} onChange={e => setPanaNou(e.target.value)} data-test="alocari-pana" /></label>
          <button style={{ ...Sx.inp, fontWeight: 700 }} disabled={lucru || !sel.size} onClick={prelungeste} data-test="alocari-prelungeste">⏩ Prelungește bifatele</button>
        </div>
      )}
      {canEdit && (
        <div style={{ borderTop: `1px solid ${G.border2}`, marginTop: 10, paddingTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <b style={Sx.mic}>Alocă / mută:</b>
          <select style={{ ...Sx.inp, maxWidth: 300 }} value={nou.activeId} onChange={e => setNou({ ...nou, activeId: e.target.value })} data-test="alocari-utilaj"><option value="">— utilaj —</option>{utilaje.map(u => <option key={u.id} value={u.id}>{u.eticheta}</option>)}</select>
          <select style={Sx.inp} value={nou.siteId} onChange={e => setNou({ ...nou, siteId: e.target.value })} data-test="alocari-site-nou"><option value="">— șantier —</option>{siteuri.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <label style={Sx.mic}>de la <input type="date" style={Sx.inp} value={nou.start} onChange={e => setNou({ ...nou, start: e.target.value })} data-test="alocari-start" /></label>
          <label style={Sx.mic}>până la <input type="date" style={Sx.inp} value={nou.end} onChange={e => setNou({ ...nou, end: e.target.value })} data-test="alocari-end" /></label>
          <button style={Sx.inp} disabled={lucru} onClick={aloca} data-test="alocari-aloca">➕ Alocă / mută</button>
        </div>
      )}
      <div style={{ ...Sx.mic, marginTop: 6 }}>Toate acțiunile intră în jurnal (cine, când). „Anulează” e posibil doar pentru alocări care nu au început; pentru cele începute se folosește „Închide” (trecutul nu se rescrie).</div>
    </div>
  )
}
