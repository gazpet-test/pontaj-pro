// Financiar → 📊 Contabilitate — importul WinMentor Expert („Analiza descriptivă”), specificația v5.1 (docs/FINANCIAR/IMPORT_EXPERT_SPEC.md §9):
//   • Luna: importul ACTIV al lunii — caseta de control (venit ERP vs cheltuieli Expert, exact), categoriile efective, marja din export pe proiect, „nu include”,
//     iulie legacy afișată ca înainte (venit și cheltuieli din Expert, pe contract);
//   • Importuri: încărcarea exportului (edge contab-expert-propune → import PROPUS), lista importurilor pe lună cu stări, ecranul „Import propus” (categorii,
//     abateri, blocante, avertismente, diff față de activ, derogări — owner), activarea (review_hash + activul văzut; CONFLICT_STALE = reîncarcă), respingerea,
//     revizia din fișier (edge contab-expert-reia);
//   • Mapare: dicționarul contractelor, matricea conturilor, confirmările D1 (pe hash) / D6 — prin RPC-urile publice (dreptul îl decide BD-ul).
// Drepturile din BD sunt cele care contează (RPC-urile refuză); aici doar se ascund butoanele celor fără drept (contabExpertLogica.drepturi).
// Tot ce vine din BD / edge e date, afișat ca text (fără HTML). Fără nume de persoane în afara coloanei dedicate (vizibilă doar celor cu drept, LEFT JOIN).
import { useEffect, useState, useRef, useCallback, useMemo } from 'react'
import { supabase } from './lib/supabase.js'
import { CAP, STARI, VARIANTE, FAMILII, TRATAMENTE, CLASE, TIPURI_DESTINATIE, CONDITII, lei, lunaEticheta, lunaOptiuni, ultimaZi, validaUpload, cheieCerere, construiesteFormData, explicaCod,
  textNuInclude, venitErp, categorii, marjaPeProiect, blocante, avertismente, cereriActivare, stareAfisare, drepturi, numar, registruLaTrimitere, registruAplicaRaspuns, registruLaMontare,
  situatiaLunii, POZITII, STARE_CONTROL, controaleIntegritate } from './contabExpertLogica.js'
import { paginareKeyset } from './hrDeciziiUtil.js'

const G = { bg: '#0D1117', surface: '#161B22', card: '#1C2128', text: '#E6EDF3', muted: '#8B949E', dim: '#6E7681', border: '#30363D', blue: '#58A6FF', green: '#2EA043', yellow: '#D29922', orange: '#F0883E', red: '#F85149', purple: '#A371F7' }
const S = {
  card: { background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: '12px 16px', marginBottom: 12 },
  btn: (c = G.blue) => ({ padding: '6px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer', borderRadius: 8, background: c + '22', color: c, border: `1px solid ${c}66` }),
  input: { background: G.bg, border: `1px solid ${G.border}`, borderRadius: 6, padding: '6px 10px', color: G.text, fontSize: 13 },
  lbl: { fontSize: 11, color: G.muted, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.3px', display: 'block', marginBottom: 3 },
  td: { padding: '5px 8px', fontSize: 12.5, borderBottom: `1px solid ${G.border}` }, tdNum: { padding: '5px 8px', fontSize: 12.5, borderBottom: `1px solid ${G.border}`, textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  th: { padding: '6px 8px', fontSize: 11, color: G.muted, textAlign: 'left', borderBottom: `1px solid ${G.border}` },
  nota: { fontSize: 12, color: G.muted }, eroare: { background: G.red + '18', border: `1px solid ${G.red}55`, borderRadius: 8, padding: '8px 12px', fontSize: 12.5, color: G.red, marginBottom: 10 },
  ok: { background: G.green + '18', border: `1px solid ${G.green}55`, borderRadius: 8, padding: '8px 12px', fontSize: 12.5, color: G.green, marginBottom: 10 },
  badge: c => ({ display: 'inline-block', padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 700, background: (G[c] || G.dim) + '22', color: G[c] || G.dim }),
}
const EDGE = n => `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${n}`
// coloanele listei (tabelul e citibil prin RLS de cei cu drept de citire); sha256_fisier + manifest = pentru eticheta de poziție și controalele „Situația lunii” (F2)
const COL_IMPORTURI = 'id, luna, varianta, perioada_de, perioada_pana, stare, sursa, revizie, fisier_nume, nr_linii, total_venit, total_cheltuiala, importat_la, sigilat_la, activat_la, propus_de, activat_de, precedent_id, invalid_motiv, respins_motiv, gmail_message_id, sha256_fisier, manifest'

/** Apel edge cu JWT-ul sesiunii; răspunsul e { status, body } sau { status: 0, body: { cod: 'necunoscut' } } la rețea (L05: nu e eșec cert). */
async function apelEdge(nume, { json, formData } = {}) {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token) return { status: 401, body: { ok: false, cod: 'neautentificat' } }
  try {
    const resp = await fetch(EDGE(nume), { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, ...(json ? { 'Content-Type': 'application/json' } : {}) }, body: json ? JSON.stringify(json) : formData })
    let body = null
    try { body = await resp.json() } catch { body = { ok: false, cod: resp.status >= 500 ? 'necunoscut' : 'raspuns_invalid' } }
    if (resp.status >= 500) return { status: resp.status, body: { ...body, cod: body?.cod || 'necunoscut' } }
    return { status: resp.status, body }
  } catch (e) { return { status: 0, body: { ok: false, cod: 'necunoscut', mesaj: String(e?.message || e) } } }
}
/** RPC public: { data } (jsonb cu ok / cod) sau eroare PostgREST → cod. */
async function rpc(nume, args) {
  const { data, error } = await supabase.rpc(nume, args)
  if (error) return { ok: false, cod: error.code === 'PGRST202' ? 'FLUX_INACTIV' : (error.code || 'eroare'), mesaj: error.message }
  return data && typeof data === 'object' ? data : { ok: false, cod: 'raspuns_invalid' }
}

export default function ContabilitateWMTab() {
  const [profil, setProfil] = useState(null)
  const [module, setModule] = useState([])
  const [sub, setSub] = useState('luna')
  const [importuri, setImporturi] = useState(null)   // null = încă neîncărcat; [] = niciunul
  const [eroareLista, setEroareLista] = useState(null)
  const [proiecte, setProiecte] = useState([])
  const gen = useRef(0)
  const dr = useMemo(() => drepturi(profil, module), [profil, module])

  const incarca = useCallback(async () => {
    const g = ++gen.current
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const [p, m, i, pr] = await Promise.all([
      supabase.from('profiles').select('is_owner, can_access_salarii').eq('id', user.id).maybeSingle(),
      supabase.from('user_module_access').select('module, access_level').eq('profile_id', user.id).in('module', Object.values(CAP)),
      // L23: toate importurile prin keyset pe id (plafonul PostgREST = 1000 rânduri), apoi ordinea ecranului (luna desc, id desc); eroarea = mesaj vizibil, nu listă trunchiată
      paginareKeyset((ultim, pas) => { if (g !== gen.current) return Promise.resolve({ data: [], error: null }); let q = supabase.from('contab_expert_importuri').select(COL_IMPORTURI).order('id', { ascending: true }).limit(pas); if (ultim != null) q = q.gt('id', ultim); return q })
        .then(data => ({ data: [...data].sort((a, b) => (a.luna < b.luna ? 1 : a.luna > b.luna ? -1 : 0) || Number(b.id) - Number(a.id)), error: null }), e => ({ data: null, error: { message: e?.message || String(e) } })),
      supabase.from('executie_proiecte').select('id, nume, cod_intern').order('nume').limit(1000),
    ])
    if (g !== gen.current) return
    setProfil(p.data || null); setModule(m.data || [])
    if (i.error) { setEroareLista(i.error.message); setImporturi([]) } else { setEroareLista(null); setImporturi(i.data || []) }
    setProiecte(pr.data || [])
  }, [])
  useEffect(() => { incarca(); return () => { gen.current++ } }, [incarca])   // Jak F2 P2 (L24): la demontare răspunsurile întârziate nu se mai aplică, iar paginarea se oprește

  if (importuri === null) return <div style={{ padding: 40, color: G.muted }}>Se încarcă...</div>
  const taburi = [['luna', '📅 Luna'], ['importuri', '📥 Importuri'], ['mapare', '🗂 Mapare și confirmări']]
  return (
    <div style={{ padding: '18px 28px', maxWidth: 1250 }}>
      <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
        {taburi.map(([k, l]) => <button key={k} onClick={() => setSub(k)} style={{ ...S.btn(sub === k ? G.green : G.dim) }}>{l}</button>)}
        <span style={{ marginLeft: 'auto', ...S.nota }}>{dr.owner ? 'owner' : [dr.propune && 'propune', dr.activeaza && 'activează', dr.mapare && 'mapare'].filter(Boolean).join(' · ') || 'doar citire'}</span>
      </div>
      {eroareLista && <div style={S.eroare}>Lista importurilor nu s-a putut citi: {eroareLista}</div>}
      {sub === 'luna' && <LunaView importuri={importuri} proiecte={proiecte} dr={dr} />}
      {sub === 'importuri' && <ImporturiView importuri={importuri} proiecte={proiecte} dr={dr} reincarca={incarca} />}
      {sub === 'mapare' && <MapareView proiecte={proiecte} dr={dr} />}
    </div>
  )
}

// ─── Luna: situația lunii + activul lunii + caseta de control ──────────────────────────────────────────────────
function LunaView({ importuri, proiecte, dr }) {
  const sit = useMemo(() => situatiaLunii(importuri), [importuri])
  const [lunaAleasa, setLuna] = useState(null)
  // luna aleasă dacă mai există în listă (după o reîncărcare), altfel prima lună cu activ, altfel cea mai recentă
  const luna = sit.some(x => x.luna === lunaAleasa) ? lunaAleasa : (sit.find(x => x.activ)?.luna || sit[0]?.luna || null)
  const s = sit.find(x => x.luna === luna) || null
  const imp = s?.activ || null
  const numeProiect = id => { const p = proiecte.find(x => x.id === id); return p ? (p.cod_intern || p.nume) : `Proiect #${id}` }
  if (!sit.length) return <div style={{ ...S.card, color: G.muted }}>Niciun import. Exporturile lunare ale contabilității se încarcă din fila „Importuri” și se activează după verificare.</div>
  return (
    <div>
      <SituatiaLunii sit={sit} luna={luna} onLuna={setLuna} />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
        <select value={luna || ''} onChange={e => setLuna(e.target.value)} style={S.input}>
          {sit.map(x => <option key={x.luna} value={x.luna}>{x.luna === 'necunoscuta' ? 'lună necunoscută' : lunaEticheta(x.luna)}{x.activ ? '' : ' (fără activ)'}</option>)}
        </select>
        {imp && <span style={S.nota}>{VARIANTE[imp.varianta] || imp.varianta}{imp.revizie ? ` · revizia ${imp.revizie}` : ''} · {imp.perioada_de} → {imp.perioada_pana} · {imp.nr_linii} linii · activat {imp.activat_la ? new Date(imp.activat_la).toLocaleDateString('ro-RO') : '—'}</span>}
      </div>
      {s && !imp && <div style={{ ...S.card, color: G.muted }}>{s.alerta ? 'Activul lunii nu e unic — vezi alerta de mai sus.' : 'Luna aleasă nu are import activ: cifrele lunii apar după activarea unei variante (fila „Importuri”).'}</div>}
      {/* key = id-ul activului: la schimbarea lunii vederea se remontează (stare nouă, răspunsurile vechi ignorate prin tokenul de generație, L24) */}
      {imp && imp.sursa === 'legacy' && <LegacyView key={imp.id} imp={imp} dr={dr} numeProiect={numeProiect} />}
      {imp && imp.sursa !== 'legacy' && <ActivView key={imp.id} imp={imp} numeProiect={numeProiect} />}
    </div>
  )
}
// „Situația lunii” (F2): toate lunile din importuri — variantele cu stările lor, activul — și, pentru luna aleasă, fiecare import cu eticheta de POZIȚIE
// față de activ (calculată de pozitieImport; aici doar afișată). Informativ: activarea și refuzurile le decide BD-ul (§7.3), nu acest card.
function SituatiaLunii({ sit, luna, onLuna }) {
  const s = sit.find(x => x.luna === luna) || null
  const variante = v => Object.entries(v).map(([k, x]) => `${VARIANTE[k] || k}: ${x.nr} (${Object.entries(x.stari).map(([st, n]) => `${n} ${stareAfisare(st).eticheta}`).join(', ')})`).join(' · ')
  return (
    <div style={S.card}>
      <b>Situația lunii</b> <span style={S.nota}>ce variante există pe fiecare lună, starea lor și poziția față de activ — informativ, nu blochează nimic</span>
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
        <thead><tr><th style={S.th}>Luna</th><th style={S.th}>Variante (stări)</th><th style={S.th}>Activ</th><th style={S.th}></th></tr></thead>
        <tbody>{sit.map(x => (
          <tr key={x.luna} onClick={() => onLuna(x.luna)} style={{ cursor: 'pointer', background: x.luna === luna ? G.card : 'transparent' }}>
            <td style={S.td}>{x.luna === 'necunoscuta' ? 'lună necunoscută' : lunaEticheta(x.luna)}</td>
            <td style={S.td}>{variante(x.variante)}</td>
            <td style={S.td}>{x.activ ? `#${x.activ.id} ${VARIANTE[x.activ.varianta] || x.activ.varianta || '—'}${x.activ.perioada_pana ? `, ${x.activ.perioada_de || '?'} → ${x.activ.perioada_pana}` : ''}` : x.nrActive > 1 ? <span style={{ color: G.red }}>{x.nrActive} active!</span> : <span style={S.nota}>niciunul</span>}</td>
            <td style={S.td}>{x.alerta && <span style={S.badge('red')}>de verificat</span>}</td>
          </tr>))}</tbody>
      </table>
      {s && <div style={{ marginTop: 10 }}>
        {s.alerta && <div style={S.eroare}>{s.alerta}</div>}
        <div style={S.lbl}>{s.luna === 'necunoscuta' ? 'lună necunoscută' : lunaEticheta(s.luna)} — importurile</div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={S.th}>Import</th><th style={S.th}>Varianta</th><th style={S.th}>Stare</th><th style={S.th}>Perioada acoperită</th><th style={S.th}>Poziție față de activ</th><th style={S.th}>Fișier</th></tr></thead>
          <tbody>{s.randuri.map(i => { const st = stareAfisare(i.stare); const p = i.pozitie; const pa = p ? (POZITII[p.cod] || { eticheta: p.cod, culoare: 'dim' }) : null; return (
            <tr key={i.id}>
              <td style={S.td}>#{i.id}{i.stare === 'activ' ? ' ★' : ''}</td>
              <td style={S.td}>{VARIANTE[i.varianta] || i.varianta || '—'}{i.revizie ? ` r${i.revizie}` : ''}</td>
              <td style={S.td}><span style={S.badge(st.culoare)}>{st.eticheta}</span></td>
              <td style={S.td}>{i.perioada_de || i.perioada_pana ? `${i.perioada_de || '?'} → ${i.perioada_pana || '?'}` : '—'}</td>
              <td style={S.td}>{p ? <><span style={S.badge(pa.culoare)}>{pa.eticheta}</span> <span style={S.nota}>{p.text}</span></> : <span style={S.nota}>—</span>}</td>
              <td style={{ ...S.td, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={i.fisier_nume}>{i.fisier_nume}</td>
            </tr>) })}</tbody>
        </table>
        <div style={{ ...S.nota, marginTop: 6 }}>Eticheta descrie poziția față de activul lunii; regulile (ierarhie, regresie, motivul reviziei) le aplică doar activarea.</div>
      </div>}
    </div>
  )
}
// Controalele de integritate (§4) pe axele existente, din rezumat + manifestul importului: „bate” / „nu bate” / „indisponibil” (lipsa datelor nu e „bate”).
function ControaleIntegritate({ rez, manifest }) {
  const lista = controaleIntegritate(rez, manifest)
  return (
    <div style={S.card}>
      <b>Controale de integritate</b> <span style={S.nota}>exacte, pe venit și cheltuieli separat; egalitățile pe axe verifică împărțirea aceluiași set, nu completitudinea fișierului</span>
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
        <tbody>{lista.map(c => { const sc = STARE_CONTROL[c.stare] || STARE_CONTROL.indisponibil; return (
          <tr key={c.cod}><td style={S.td}>{c.eticheta}</td><td style={S.td}><span style={S.badge(sc.culoare)}>{sc.eticheta}</span></td><td style={{ ...S.td, color: G.muted }}>{c.detaliu}</td></tr>) })}</tbody>
      </table>
      {/* F4: departamente (D-A), pragul „nealocat” (D-B), balanța (D-C / D-D) — vezi controaleAmanateF4; nimic afișat până la decizii */}
    </div>
  )
}
// iulie (legacy): exact ca înainte (venit și cheltuieli din Expert, pe contract), cu badge-ul cerut de spec
function LegacyView({ imp, dr, numeProiect }) {
  const [sumar, setSumar] = useState([]); const [drill, setDrill] = useState(null); const g = useRef(0)
  useEffect(() => { (async () => {
    const k = ++g.current
    const { data, error } = await supabase.from('contab_expert_linii').select('proiect_id, santier_text, venit, cheltuiala').eq('import_id', imp.id).limit(5000)
    if (k !== g.current) return
    if (error) { setSumar([{ cheie: 'eroare', nume: 'Liniile nu s-au putut citi: ' + error.message, venit: 0, chelt: 0, doc: 0 }]); return }
    const agg = new Map()
    for (const l of data || []) {
      const cheie = l.proiect_id ? `p${l.proiect_id}` : `t:${l.santier_text || '(gol)'}`
      if (!agg.has(cheie)) agg.set(cheie, { cheie, nume: l.proiect_id ? numeProiect(l.proiect_id) : (l.santier_text || '(fără șantier)'), mapat: !!l.proiect_id, venit: 0, chelt: 0, doc: 0 })
      const a = agg.get(cheie); a.venit += numar(l.venit); a.chelt += numar(l.cheltuiala); a.doc++
    }
    setSumar([...agg.values()].sort((a, b) => (b.venit - b.chelt) - (a.venit - a.chelt)))
  })(); return () => { g.current++ } }, [imp.id, numeProiect])   // Jak F2 P2 (L24): invalidare la demontare
  const deschide = async row => {
    let q = supabase.from('contab_expert_linii').select('id, document_nr, document_data, partener, articol, gestiune, venit, cheltuiala, cont').eq('import_id', imp.id).order('cheltuiala', { ascending: false }).limit(300)
    q = row.cheie.startsWith('p') ? q.eq('proiect_id', Number(row.cheie.slice(1))) : q.eq('santier_text', row.cheie.slice(2))
    const { data } = await q
    let persoane = new Map()
    if (dr.salarii && data?.length) {
      const { data: pers } = await supabase.from('contab_expert_linii_persoane').select('linie_id, persoana_nume').in('linie_id', data.map(l => l.id))
      persoane = new Map((pers || []).map(p => [p.linie_id, p.persoana_nume]))
    }
    setDrill({ ...row, linii: (data || []).map(l => ({ ...l, persoana_nume: persoane.get(l.id) || null })) })
  }
  const totV = sumar.reduce((s, x) => s + x.venit, 0), totC = sumar.reduce((s, x) => s + x.chelt, 0)
  return (
    <div>
      <div style={{ ...S.card, borderColor: G.yellow + '66' }}>
        <span style={S.badge('yellow')}>legacy</span> <span style={S.nota}>venit din contabilitate, include salarii și diurne; necomparabil cu lunile de după. Reconciliere punctuală iulie: ERP 9.982.149,92 vs Expert 9.960.450,88 (Δ 21.699,04).</span>
        <div style={{ marginTop: 8, display: 'flex', gap: 16, fontSize: 13, fontWeight: 800 }}>
          <span style={{ color: G.green }}>Venit: {lei(totV)} lei</span><span style={{ color: G.red }}>Cheltuieli: {lei(totC)} lei</span><span style={{ color: totV - totC >= 0 ? G.green : G.red }}>Rezultat: {lei(totV - totC)} lei</span>
        </div>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={S.th}>Șantier / Proiect</th><th style={{ ...S.th, textAlign: 'right' }}>Venit</th><th style={{ ...S.th, textAlign: 'right' }}>Cheltuieli</th><th style={{ ...S.th, textAlign: 'right' }}>Rezultat</th><th style={{ ...S.th, textAlign: 'right' }}>Doc.</th></tr></thead>
        <tbody>{sumar.map(r => <tr key={r.cheie} onClick={() => deschide(r)} style={{ cursor: 'pointer' }}><td style={S.td}>{r.mapat ? '' : '⚠️ '}{r.nume}</td><td style={S.tdNum}>{lei(r.venit)}</td><td style={S.tdNum}>{lei(r.chelt)}</td><td style={{ ...S.tdNum, fontWeight: 800, color: r.venit - r.chelt >= 0 ? G.green : G.red }}>{lei(r.venit - r.chelt)}</td><td style={S.tdNum}>{r.doc}</td></tr>)}</tbody>
      </table>
      {drill && <Drill drill={drill} dr={dr} onClose={() => setDrill(null)} />}
    </div>
  )
}
function Drill({ drill, dr, onClose }) {
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}><b>📄 {drill.nume} — top documente ({drill.linii.length}{drill.linii.length === 300 ? '+' : ''})</b><button onClick={onClose} style={S.btn(G.dim)}>închide</button></div>
      <div style={{ overflow: 'auto', maxHeight: 420, border: `1px solid ${G.border}`, borderRadius: 12 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={S.th}>Doc</th><th style={S.th}>Data</th><th style={S.th}>Partener</th><th style={S.th}>Articol</th><th style={S.th}>Gestiune</th>{dr.salarii && <th style={S.th}>Persoană</th>}<th style={{ ...S.th, textAlign: 'right' }}>Venit</th><th style={{ ...S.th, textAlign: 'right' }}>Chelt.</th><th style={S.th}>Cont</th></tr></thead>
          <tbody>{drill.linii.map(l => <tr key={l.id}><td style={S.td}>{l.document_nr}</td><td style={S.td}>{l.document_data}</td><td style={S.td} title={l.partener}>{l.partener}</td><td style={S.td} title={l.articol}>{l.articol}</td><td style={S.td}>{l.gestiune}</td>{dr.salarii && <td style={S.td}>{l.persoana_nume}</td>}<td style={S.tdNum}>{lei(l.venit)}</td><td style={S.tdNum}>{lei(l.cheltuiala)}</td><td style={S.td}>{l.cont}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  )
}
// importul activ (regim ERP): caseta de control + categoriile + marja pe proiect + „nu include”
function ActivView({ imp, numeProiect }) {
  const [rez, setRez] = useState(null); const [venit, setVenit] = useState(null); const [calculatLa, setCalculatLa] = useState(null); const g = useRef(0)
  useEffect(() => { (async () => {
    const k = ++g.current
    const [r, f] = await Promise.all([rpc('contab_expert_rezumat', { p_import_id: imp.id }),
      supabase.from('facturi_emise').select('id, data, status, valoare_neta, proiect_id').gte('data', imp.perioada_de).lte('data', ultimaZi(imp.luna)).limit(5000)])
    if (k !== g.current) return
    setRez(r); setVenit(f.error ? { eroare: f.error.message } : f.data || []); setCalculatLa(new Date())
  })(); return () => { g.current++ } }, [imp.id, imp.perioada_de, imp.luna])   // L24: la demontare / schimbarea lunii răspunsul întârziat nu se mai aplică
  if (!rez) return <div style={S.nota}>Se calculează...</div>
  if (!rez.ok) return <div style={S.eroare}>{explicaCod(rez.cod, rez.mesaj)}</div>
  const cat = categorii(rez)
  const ve = venit && !venit.eroare ? venitErp(venit, imp.perioada_de, imp.perioada_pana) : null
  const veLuna = venit && !venit.eroare ? venitErp(venit, imp.perioada_de, ultimaZi(imp.luna)) : null
  const marja = ve ? marjaPeProiect(rez, ve) : []
  const ni = textNuInclude(rez)
  return (
    <div>
      <div style={S.card}>
        <b>Caseta de control lunar</b> <span style={S.nota}>calculată {calculatLa?.toLocaleString('ro-RO')} · venitul ERP se poate schimba după activare</span>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 8, fontSize: 13 }}>
          <div>
            <div style={S.lbl}>Venit ERP (facturi emise / trimise, {imp.perioada_de} → {imp.perioada_pana})</div>
            {venit?.eroare ? <div style={{ color: G.red }}>facturile nu s-au putut citi: {venit.eroare}</div> : ve && <>
              <div>Total: <b>{lei(ve.total)} lei</b> ({ve.nr} facturi) = alocat proiectelor {lei(ve.total - ve.faraProiect)} + <b style={{ color: ve.reconciliereIncompleta ? G.orange : G.text }}>fără proiect {lei(ve.faraProiect)}</b>{ve.reconciliereIncompleta && <span style={{ color: G.orange }}> — reconciliere incompletă</span>}</div>
              {imp.varianta === 'intermediar' && veLuna && <div style={S.nota}>informativ, toată luna: {lei(veLuna.total)} lei</div>}
            </>}
          </div>
          <div>
            <div style={S.lbl}>Cheltuieli Expert = Σ categorii efective (exact)</div>
            <div>Total: <b>{cat.totalChelt === null ? 'indisponibil (sumă nevalidă în rezumat)' : `${lei(cat.totalChelt)} lei`}</b>{cat.identitateExacta === false && <span style={{ color: G.red }}> — identitatea de control NU se verifică!</span>}</div>
            {cat.storno < 0 && <div style={S.nota}>storno (sume negative) incluse: {lei(cat.storno)} lei</div>}
            {cat.rotunjireAfisare !== 0 && <div style={S.nota}>rotunjire afișare: {lei(cat.rotunjireAfisare)} lei</div>}
            <div style={S.nota}>matricea conturilor: {rez.clasif_confirmata ? 'confirmată (D1)' : <span style={{ color: G.yellow }}>provizorie (D1 neconfirmată)</span>} · {rez.derogari?.length || 0} derogări</div>
          </div>
        </div>
      </div>
      <ControaleIntegritate rez={rez} manifest={imp.manifest} />
      <div style={S.card}>
        <b>Marjă din export, pe proiect</b>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
          <thead><tr><th style={S.th}>Proiect</th><th style={{ ...S.th, textAlign: 'right' }}>Venit ERP</th><th style={{ ...S.th, textAlign: 'right' }}>Cheltuieli Expert</th><th style={{ ...S.th, textAlign: 'right' }}>Marjă din export</th></tr></thead>
          <tbody>{marja.map(m => <tr key={m.proiectId}><td style={S.td}>{numeProiect(m.proiectId)}</td><td style={S.tdNum}>{lei(m.venit)}</td><td style={S.tdNum}>{lei(m.cheltuiala)}</td><td style={{ ...S.tdNum, fontWeight: 800, color: m.marja >= 0 ? G.green : G.red }}>{lei(m.marja)}</td></tr>)}</tbody>
        </table>
        <div style={{ ...S.nota, marginTop: 6 }}>Nu include: {ni.nu.join('; ')}.{ni.da.length ? ` Include: ${ni.da.join('; ')}.` : ''}</div>
      </div>
      <div style={S.card}>
        <b>Toate categoriile</b>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
          <thead><tr><th style={S.th}>Categorie</th><th style={{ ...S.th, textAlign: 'right' }}>Venit</th><th style={{ ...S.th, textAlign: 'right' }}>Cheltuieli</th><th style={{ ...S.th, textAlign: 'right' }}>Linii</th></tr></thead>
          <tbody>{cat.randuri.map(r => <tr key={r.categorie}><td style={S.td}>{r.tip === 'proiect' ? numeProiect(r.proiectId) : r.eticheta}</td><td style={S.tdNum}>{lei(r.venit)}</td><td style={S.tdNum}>{lei(r.cheltuiala)}</td><td style={S.tdNum}>{r.nr}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Importuri: încărcare, listă, ecranul „Import propus” ──────────────────────────────────────────────────────
function ImporturiView({ importuri, proiecte, dr, reincarca }) {
  const [sel, setSel] = useState(null)
  const selectat = importuri.find(i => i.id === sel) || null
  return (
    <div>
      {dr.propune && <UploadForm reincarca={reincarca} onPropus={id => setSel(id)} />}
      {dr.propune && <DinMail reincarca={reincarca} onPropus={id => setSel(id)} />}
      <div style={S.card}>
        <b>Importurile</b>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
          <thead><tr><th style={S.th}>Luna</th><th style={S.th}>Varianta</th><th style={S.th}>Stare</th><th style={S.th}>Perioada</th><th style={{ ...S.th, textAlign: 'right' }}>Linii</th><th style={{ ...S.th, textAlign: 'right' }}>Cheltuieli</th><th style={S.th}>Fișier</th><th style={S.th}>Când</th><th style={S.th}></th></tr></thead>
          <tbody>{importuri.map(i => { const st = stareAfisare(i.stare); return (
            <tr key={i.id} style={{ background: sel === i.id ? G.card : 'transparent' }}>
              <td style={S.td}>{lunaEticheta(i.luna)}</td><td style={S.td}>{VARIANTE[i.varianta] || i.varianta || '—'}{i.revizie ? ` r${i.revizie}` : ''}</td>
              <td style={S.td}><span style={S.badge(st.culoare)}>{st.eticheta}</span>{i.gmail_message_id ? ' 📧' : ''}</td>
              <td style={S.td}>{i.perioada_de ? `${i.perioada_de} → ${i.perioada_pana}` : '—'}</td><td style={S.tdNum}>{i.nr_linii ?? '—'}</td><td style={S.tdNum}>{i.total_cheltuiala != null ? lei(i.total_cheltuiala) : '—'}</td>
              <td style={{ ...S.td, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={i.fisier_nume}>{i.fisier_nume}</td>
              <td style={S.td}>{i.importat_la ? new Date(i.importat_la).toLocaleDateString('ro-RO') : '—'}</td>
              <td style={S.td}>{i.sursa === 'upload' && <button onClick={() => setSel(i.id === sel ? null : i.id)} style={S.btn()}>{sel === i.id ? 'închide' : 'detalii'}</button>}</td>
            </tr>) })}</tbody>
        </table>
        {!importuri.length && <div style={{ ...S.nota, marginTop: 8 }}>Niciun import încă.</div>}
      </div>
      {selectat && <ImportPropus key={selectat.id} imp={selectat} proiecte={proiecte} dr={dr} reincarca={reincarca} />}
    </div>
  )
}
function UploadForm({ reincarca, onPropus }) {
  const luni = useMemo(() => lunaOptiuni(14), [])
  const [f, setF] = useState({ luna: luni[1]?.value || luni[0].value, varianta: 'intermediar', perioada_pana: '', fisier: null })
  const [cerere, setCerere] = useState(cheieCerere)   // L04: aceeași cheie până la un răspuns cert
  const [stare, setStare] = useState(null); const [lucru, setLucru] = useState(false)
  const trimite = async () => {
    const v = validaUpload(f)
    if (!v.ok) { setStare({ eroare: v.erori.join('; ') }); return }
    setLucru(true); setStare({ info: 'Se încarcă și se verifică fișierul...' })
    const r = await apelEdge('contab-expert-propune', { formData: construiesteFormData({ ...f, cerere_id: cerere }) })
    setLucru(false)
    if (r.body?.ok && (r.body.cod === 'propus' || r.body.cod === 'existent')) {
      setStare({ ok: `Import #${r.body.import_id} ${r.body.cod === 'propus' ? 'propus' : 'exista deja'} (${r.body.nr_linii ?? '?'} linii). Verifică-l mai jos și activează-l dacă e corect.` })
      setCerere(cheieCerere()); setF(x => ({ ...x, fisier: null }))
      await reincarca(); onPropus(r.body.import_id)
    } else if (r.body?.cod === 'INVALID') { setStare({ eroare: `Fișierul a fost refuzat și importul #${r.body.import_id} marcat invalid: ${(r.body.probleme || [r.body.motiv]).join('; ')}` }); setCerere(cheieCerere()); await reincarca() }
    else if (r.body?.cod === 'necunoscut') { setStare({ eroare: explicaCod('necunoscut') + ' Butonul retrimite aceeași cerere.' }); await reincarca() }
    else { setStare({ eroare: explicaCod(r.body?.cod, r.body?.mesaj || r.body?.motiv) }); if (['FISIER_DUPLICAT', 'CONFLICT_CERERE'].includes(r.body?.cod)) setCerere(cheieCerere()) }
  }
  return (
    <div style={S.card}>
      <b>Încarcă exportul WinMentor Expert</b> <span style={S.nota}>(fișierul .xlsx din mailul contabilității; importul rămâne „propus” până îl activează un om cu drept)</span>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginTop: 8, flexWrap: 'wrap' }}>
        <div><span style={S.lbl}>Luna</span><select value={f.luna} onChange={e => setF({ ...f, luna: e.target.value })} style={S.input}>{luni.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}</select></div>
        <div><span style={S.lbl}>Varianta</span><select value={f.varianta} onChange={e => setF({ ...f, varianta: e.target.value })} style={S.input}><option value="intermediar">intermediară</option><option value="final">finală</option></select></div>
        {f.varianta === 'intermediar' && <div><span style={S.lbl}>Date până la</span><input type="date" value={f.perioada_pana} onChange={e => setF({ ...f, perioada_pana: e.target.value })} style={S.input} /></div>}
        <div><span style={S.lbl}>Fișier</span><input type="file" accept=".xlsx" onChange={e => setF({ ...f, fisier: e.target.files?.[0] || null })} style={{ color: G.text, fontSize: 12 }} /></div>
        <button disabled={lucru} onClick={trimite} style={{ ...S.btn(G.green), opacity: lucru ? .6 : 1 }}>{lucru ? 'se verifică...' : '📥 Propune importul'}</button>
      </div>
      {stare?.eroare && <div style={{ ...S.eroare, marginTop: 10 }}>{stare.eroare}</div>}
      {stare?.ok && <div style={{ ...S.ok, marginTop: 10 }}>{stare.ok}</div>}
      {stare?.info && !stare.eroare && !stare.ok && <div style={{ ...S.nota, marginTop: 10 }}>{stare.info}</div>}
    </div>
  )
}
/**
 * „Din mail” (feliile 2–3): caută în căsuța de mail exporturile (de la august 2026) și preia unul în așteptare — același flux ca încărcarea manuală, activarea
 * rămâne la om. Cererea per mesaj se păstrează până la un răspuns cert (L04). Tot ce vine din mail e afișat ca text.
 */
function DinMail({ reincarca, onPropus }) {
  const [deLa, setDeLa] = useState('2026-08-01'); const [lista, setLista] = useState(null); const [pag, setPag] = useState({ urm: null, partial: false, deLa: null })
  const [lucru, setLucru] = useState(null); const [msg, setMsg] = useState(null); const [msgPreia, setMsgPreia] = useState(null)   // mesajele preluării NU se șterg la recăutare
  const gen = useRef(0); const montat = useRef(true); const [uid, setUid] = useState(null); const [chei, setChei] = useState({})
  // registrul e PE UTILIZATOR (cheia localStorage conține id-ul contului) și se citește / scrie sub lock între file (Web Locks); la montare cererile rămase „în zbor” devin necunoscute
  useEffect(() => {
    montat.current = true
    ;(async () => { const { data: { user } } = await supabase.auth.getUser(); if (!montat.current || !user) return; setUid(user.id); setChei(await cuRegistru(user.id, reg => registruLaMontare(reg))) })()
    return () => { montat.current = false; gen.current++ }
  }, [])
  // L05 / L24: răspunsul se aplică doar dacă e al ultimei căutări (token de generație) și componenta e încă montată; parametrii se capturează la pornire
  const cauta = async ({ continua = false } = {}) => {
    const g = ++gen.current, de = continua ? pag.deLa : deLa, cursor = continua ? pag.urm : null
    setLucru(continua ? 'mai' : 'cauta'); setMsg(null)
    const r = await apelEdge('contab-expert-mail', { json: { mod: 'cauta', de_la: de, pagina: cursor || undefined } })
    if (g !== gen.current || !montat.current) return
    setLucru(null)
    if (r.body?.ok) { setLista(l => continua ? [...(l || []), ...(r.body.mesaje || [])] : (r.body.mesaje || [])); setPag({ urm: r.body.urmatoarea_pagina || null, partial: !!r.body.partial, deLa: de }) }
    else setMsg({ eroare: explicaCod(r.body?.cod, r.body?.mesaj || r.body?.detaliu) })
  }
  // L04 / L05: registrul intențiilor per mesaj (localStorage, pe utilizator, sub lock între file): intrarea e marcată „în zbor” și VERIFICATĂ înaintea apelului; după
  // răspuns, registruAplicaRaspuns modifică intrarea DOAR dacă e tot cererea trimisă (un răspuns întârziat al unei tentative vechi nu atinge una nouă) și păstrează
  // durabil dovada creării (import_id) / nesiguranța; cheia iese DOAR la o stare terminală dovedită
  const preia = async (m) => {
    if (!uid) return
    let cerere = null
    const dupaTrimitere = await cuRegistru(uid, reg => { const i = registruLaTrimitere(reg[m.id], cheieCerere()); cerere = i.cerere_id; return { ...reg, [m.id]: i } })
    if (!montat.current) return
    setChei(dupaTrimitere)
    if (dupaTrimitere[m.id]?.cerere_id !== cerere || !dupaTrimitere[m.id]?.in_zbor) { setMsgPreia({ eroare: 'Nu pot păstra cheia cererii în browser (localStorage); preluarea nu a fost trimisă.' }); return }
    const g = gen.current
    setLucru(m.id); setMsgPreia(null)
    const r = await apelEdge('contab-expert-mail', { json: { mod: 'preia', gmail_message_id: m.id, cerere_id: cerere } })
    let aplicat = false
    const dupaRaspuns = await cuRegistru(uid, reg => { const x = registruAplicaRaspuns(reg, m.id, cerere, r); aplicat = x.aplicat; return x.reg })
    if (!montat.current) return
    setChei(dupaRaspuns)
    if (!aplicat) { setLucru(null); setMsgPreia({ eroare: 'Răspunsul venit e al unei încercări mai vechi (altă filă a continuat între timp): registrul nu s-a schimbat. Reîncarcă lista.' }); return }
    if (!montat.current) return
    setLucru(null)
    if (r.body?.ok && ['propus', 'existent'].includes(r.body.cod)) {
      setMsgPreia({ ok: `Import #${r.body.import_id} ${r.body.cod === 'propus' ? 'propus' : 'exista deja'} din mailul „${m.subiect}” (${lunaEticheta(r.body.luna)}, ${VARIANTE[r.body.varianta]}${r.body.perioada_pana ? `, până la ${r.body.perioada_pana}${r.body.perioada_dedusa ? ' — DEDUS din data mailului; dacă nu e ziua reală, încarcă manual' : ''}` : ''}). Verifică-l și activează-l dacă e corect.` })
      await reincarca(); if (!montat.current || g !== gen.current) return; onPropus(r.body.import_id); await cauta()
    } else if (r.body?.cod === 'INVALID') { setMsgPreia({ eroare: `Fișierul din mail a fost refuzat; importul #${r.body.import_id} e marcat invalid: ${(r.body.probleme || [r.body.motiv]).join('; ')}` }); await reincarca(); if (montat.current && g === gen.current) await cauta() }
    else if (r.body?.cod === 'necunoscut' || r.status === 0 || r.status >= 500) { setMsgPreia({ eroare: explicaCod('necunoscut') + ' Cheia cererii e păstrată: „Continuă preluarea” retrimite aceeași cerere (nu creează alt import).' }); if (montat.current && g === gen.current) await cauta() }
    else setMsgPreia({ eroare: explicaCod(r.body?.cod, r.body?.mesaj || r.body?.motiv) + (dupaRaspuns[m.id] ? ' Cheia cererii rămâne păstrată (importul poate fi deja creat): după remediere, „Continuă preluarea”.' : '') })
  }
  const terminal = s => ['invalid', 'respins', 'depasit', 'inlocuit'].includes(s)
  return (
    <div style={S.card}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div><b>Din mail</b> <span style={S.nota}>(exporturile primite de contabilitate; preluarea creează un import „propus”, activarea rămâne la om)</span></div>
        <div style={{ marginLeft: 'auto' }}><span style={S.lbl}>De la</span><input type="date" value={deLa} onChange={e => setDeLa(e.target.value)} style={S.input} /></div>
        <button disabled={!!lucru} onClick={() => cauta()} style={S.btn()}>{lucru === 'cauta' ? 'se caută...' : '📧 Caută în mail'}</button>
      </div>
      {lista && <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
        <thead><tr><th style={S.th}>Primit</th><th style={S.th}>Subiect</th><th style={S.th}>Luna · varianta</th><th style={S.th}>Atașament</th><th style={S.th}>În ERP</th><th style={S.th}></th></tr></thead>
        <tbody>{lista.map(m => {
          const inLucru = (m.in_erp || []).find(x => !terminal(x.stare))
          const alMeu = inLucru?.stare === 'procesare' && chei[m.id] && inLucru.cerere_id === chei[m.id].cerere_id
          return (<tr key={m.id}>
            <td style={S.td}>{m.data ? new Date(m.data).toLocaleDateString('ro-RO') : '—'}</td>
            <td style={{ ...S.td, maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={m.subiect}>{m.subiect || '(fără subiect)'}</td>
            <td style={S.td}>{m.luna ? `${lunaEticheta(m.luna)} · ${VARIANTE[m.varianta] || m.varianta}` : '—'}{!m.potrivit && <div style={{ color: G.yellow, fontSize: 11.5 }}>⚠ {m.motiv}{/incarcare manuala|inline|MIME|atasament/i.test(m.motiv || '') ? ' → încarcă fișierul manual (formularul de mai sus)' : ''}</div>}</td>
            <td style={S.td}>{(m.atasamente || []).map(a => a.nume + (a.inline ? ' (inline)' : '')).join(', ') || '—'}</td>
            <td style={S.td}>{(m.in_erp || []).length ? m.in_erp.map(x => <div key={x.import_id}>#{x.import_id} <span style={S.badge(stareAfisare(x.stare).culoare)}>{stareAfisare(x.stare).eticheta}</span></div>) : <span style={S.nota}>—</span>}</td>
            <td style={S.td}>
              {m.potrivit && !inLucru && <button disabled={!!lucru || !uid} onClick={() => preia(m)} style={S.btn(G.green)} title={(m.in_erp || []).length ? 'importul anterior e invalid / respins: tentativă nouă din mail' : 'creează importul în așteptare'}>{lucru === m.id ? 'se preia...' : chei[m.id] ? '🔁 Continuă preluarea' : '📥 Preia în așteptare'}</button>}
              {m.potrivit && alMeu && <button disabled={!!lucru || !uid} onClick={() => preia(m)} style={S.btn(G.purple)} title="aceeași cerere (răspunsul anterior s-a pierdut): continuă același import">{lucru === m.id ? 'se continuă...' : '🔁 Continuă preluarea'}</button>}
              {m.potrivit && inLucru?.stare === 'procesare' && !alMeu && <span style={S.nota}>în procesare (altă sesiune sau rularea automată)</span>}
            </td>
          </tr>)
        })}</tbody>
      </table>}
      {lista && !lista.length && <div style={{ ...S.nota, marginTop: 8 }}>Niciun mail cu exportul de la data aleasă.</div>}
      {lista && pag.partial && <div style={{ marginTop: 8, display: 'flex', gap: 10, alignItems: 'center' }}><span style={{ ...S.nota, color: G.yellow }}>Lista e parțială (câte 50 pe pagină).</span><button disabled={!!lucru} onClick={() => cauta({ continua: true })} style={S.btn()}>{lucru === 'mai' ? 'se încarcă...' : 'Mai multe'}</button></div>}
      {msg?.eroare && <div style={{ ...S.eroare, marginTop: 10 }}>{msg.eroare}</div>}
      {msgPreia?.eroare && <div style={{ ...S.eroare, marginTop: 10 }}>{msgPreia.eroare}</div>}
      {msgPreia?.ok && <div style={{ ...S.ok, marginTop: 10 }}>{msgPreia.ok}</div>}
    </div>
  )
}
// Registrul intențiilor din mail: o cheie localStorage PE UTILIZATOR; citire–modificare–scriere SERIALIZATĂ între file prin Web Locks (navigator.locks) când există
// (altfel direct — un singur tab); întoarce registrul rezultat, recitit după scriere (verificarea „s-a scris” e a apelantului)
const CHEI_MAIL_LS = uid => `contab.mail.cereri.${uid}`
function citesteCheiMail(uid) { try { const o = JSON.parse(globalThis.localStorage?.getItem(CHEI_MAIL_LS(uid)) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {} } catch { return {} } }
function scrieCheiMail(uid, o) { try { globalThis.localStorage?.setItem(CHEI_MAIL_LS(uid), JSON.stringify(o)) } catch { /* fără localStorage: recitirea de după scriere oprește trimiterea */ } }
async function cuRegistru(uid, f) {
  const pas = () => { scrieCheiMail(uid, f(citesteCheiMail(uid))); return citesteCheiMail(uid) }
  const locks = globalThis.navigator?.locks
  if (locks?.request) return locks.request(`contab.mail.cereri.${uid}`, { mode: 'exclusive' }, async () => pas())
  return pas()
}
function ImportPropus({ imp, proiecte, dr, reincarca }) {
  const [rez, setRez] = useState(null); const [msg, setMsg] = useState(null); const [lucru, setLucru] = useState(false); const g = useRef(0)
  const [confirmRegresie, setConfirmRegresie] = useState(false); const [motiv, setMotiv] = useState(''); const [motivRespinge, setMotivRespinge] = useState('')
  const [der, setDer] = useState({ familie: 'cont_64', tratament: 'confirma_exclus', clasa_noua: 'cost', motiv: '' })
  const numeProiect = id => { const p = proiecte.find(x => x.id === id); return p ? (p.cod_intern || p.nume) : `Proiect #${id}` }
  const citeste = useCallback(async () => { const k = ++g.current; const r = await rpc('contab_expert_rezumat', { p_import_id: imp.id }); if (k === g.current) setRez(r) }, [imp.id])
  useEffect(() => { citeste(); return () => { g.current++ } }, [citeste, imp.stare])   // Jak F2 P2 (L24): la demontare / reciteste răspunsul vechi nu se mai aplică
  if (!rez) return <div style={S.nota}>Se citește rezumatul...</div>
  if (!rez.ok) return <div style={S.eroare}>{explicaCod(rez.cod, rez.mesaj)}</div>
  const cat = categorii(rez), bl = blocante(rez), av = avertismente(rez), cer = cereriActivare(rez)
  const actiune = async (fn) => { setLucru(true); setMsg(null); const r = await fn(); setLucru(false); if (r?.ok) { setMsg({ ok: r.text || 'Gata.' }); await reincarca(); await citeste() } else setMsg({ eroare: explicaCod(r?.cod, r?.mesaj) }); if (r?.cod === 'CONFLICT_STALE') await citeste() }
  const activeaza = () => actiune(async () => {
    const r = await rpc('contab_expert_activeaza', { p_import_id: imp.id, p_review_hash_vazut: rez.review_hash, p_activ_vazut_id: rez.activ_curent_id ?? null, p_confirm_regresie_fata_de: cer.regresie && confirmRegresie ? rez.activ_curent_id : null, p_motiv_revizie: motiv.trim() || null })
    return r.ok ? { ok: true, text: r.deja_activ ? 'Importul era deja activ.' : `Activat (revizia ${r.revizie})${r.inlocuit_id ? `, importul #${r.inlocuit_id} a fost înlocuit` : ''}.` } : r
  })
  const respinge = () => actiune(async () => { const r = await rpc('contab_expert_respinge', { p_import_id: imp.id, p_motiv: motivRespinge.trim() }); return r.ok ? { ok: true, text: 'Respins.' } : r })
  const derogare = () => actiune(async () => {
    const r = await rpc('contab_expert_derogare', { p_import_id: imp.id, p_familie: der.familie, p_tratament: der.tratament, p_clasa_noua: der.tratament === 'reclasifica' ? der.clasa_noua : null, p_motiv: der.motiv.trim() })
    return r.ok ? { ok: true, text: `Derogare înregistrată (${r.nr_perechi} perechi). Review-hash-ul s-a schimbat: verifică din nou înainte de activare.` } : r
  })
  const reia = () => actiune(async () => { const r = await apelEdge('contab-expert-reia', { json: { sursa_id: imp.id, cerere_id: cheieCerere() } }); return r.body?.ok ? { ok: true, text: `Tentativă nouă: importul #${r.body.import_id} (${r.body.cod}).` } : { cod: r.body?.cod, mesaj: r.body?.mesaj || r.body?.motiv } })
  return (
    <div style={{ ...S.card, borderColor: G.blue + '66' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <b>Import #{imp.id} — {lunaEticheta(imp.luna)}, {VARIANTE[imp.varianta]}</b><span style={S.badge(stareAfisare(imp.stare).culoare)}>{stareAfisare(imp.stare).eticheta}</span>
        <span style={S.nota}>{rez.nr_linii} linii · Σ cheltuieli {cat.totalChelt === null ? 'indisponibil' : `${lei(cat.totalChelt)} lei`} · venit {cat.totalVenit === null ? 'indisponibil' : `${lei(cat.totalVenit)} lei`} · configurarea v{rez.config_versiune_id} · review_hash <code style={{ fontSize: 11 }}>{String(rez.review_hash || '').slice(0, 12)}…</code></span>
        {imp.gmail_message_id && imp.varianta === 'intermediar' && <span style={{ ...S.nota, color: G.yellow }}>📧 „date până la” {imp.perioada_pana} = DEDUS din data mailului (subiectul nu o spune); dacă nu e ziua reală, respinge și încarcă manual</span>}
        <button onClick={citeste} style={{ ...S.btn(G.dim), marginLeft: 'auto' }}>reîncarcă</button>
      </div>
      {rez.stare === 'invalid' && <div style={S.eroare}>Invalid: {imp.invalid_motiv}</div>}
      {rez.stare === 'respins' && <div style={S.eroare}>Respins: {imp.respins_motiv}</div>}
      {rez.sigilat && <>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 10 }}>
          <div>
            <div style={S.lbl}>Categorii efective</div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>{cat.randuri.map(r => <tr key={r.categorie}><td style={S.td}>{r.tip === 'proiect' ? numeProiect(r.proiectId) : r.eticheta}</td><td style={S.tdNum}>{lei(r.cheltuiala)}</td><td style={S.tdNum}>{r.nr}</td></tr>)}</tbody></table>
          </div>
          <div>
            <div style={S.lbl}>Abateri (reguli convenite) · {rez.perechi_fara_derogare} perechi fără derogare</div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>{(rez.abateri || []).map(a => <tr key={a.familie}><td style={S.td}>{FAMILII[a.familie]?.eticheta || a.familie}{a.derogata ? ' ✓ derogată' : ''}</td><td style={S.tdNum}>{a.nr}</td><td style={S.tdNum}>{lei(a.cheltuiala)}</td></tr>)}</tbody></table>
            {rez.derogari?.length > 0 && <div style={{ ...S.nota, marginTop: 6 }}>Derogări: {rez.derogari.map(d => `${FAMILII[d.familie]?.eticheta || d.familie} → ${TRATAMENTE[d.tratament]}${d.clasa_noua ? ` (${d.clasa_noua})` : ''}`).join('; ')}</div>}
          </div>
        </div>
        {bl.length > 0 && <div style={{ ...S.eroare, marginTop: 10 }}>Blocante: {bl.join(' · ')}</div>}
        {av.length > 0 && <div style={{ ...S.nota, marginTop: 6 }}>Avertismente: {av.join(' · ')}</div>}
        <div style={{ marginTop: 10 }}><ControaleIntegritate rez={rez} manifest={imp.manifest} /></div>
        {rez.diff && <div style={{ ...S.nota, marginTop: 6 }}>Față de activul #{rez.diff.activ_id} ({VARIANTE[rez.diff.activ_varianta]}, până la {rez.diff.activ_perioada_pana}, {lei(rez.diff.activ_total_cheltuiala)} lei): {rez.diff.adaugate} linii adăugate, {rez.diff.eliminate} eliminate, {rez.diff.mutari?.length || 0} mutate între categorii.</div>}
        {rez.stare === 'propus' && <div style={{ marginTop: 12, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          {dr.activeaza && <>
            {cer.regresie && <label style={{ fontSize: 12 }}><input type="checkbox" checked={confirmRegresie} onChange={e => setConfirmRegresie(e.target.checked)} /> confirm regresia față de activul #{rez.activ_curent_id}</label>}
            {cer.motivRevizie && <div><span style={S.lbl}>Motivul reviziei (final peste final)</span><input value={motiv} onChange={e => setMotiv(e.target.value)} style={{ ...S.input, width: 260 }} /></div>}
            <button disabled={lucru || cer.ierarhie} onClick={activeaza} style={S.btn(G.green)} title={cer.ierarhie ? 'un intermediar nu poate înlocui un final activ' : 'activează exact ce vezi (hash)'}>✅ Activează</button>
            <div><span style={S.lbl}>Motivul respingerii</span><input value={motivRespinge} onChange={e => setMotivRespinge(e.target.value)} style={{ ...S.input, width: 220 }} /></div>
            <button disabled={lucru || !motivRespinge.trim()} onClick={respinge} style={S.btn(G.red)}>✖ Respinge</button>
          </>}
          {dr.propune && <button disabled={lucru} onClick={reia} style={S.btn(G.purple)} title="tentativă nouă din același fișier, cu configurarea curentă">🔁 Revizie din fișier</button>}
        </div>}
        {rez.stare === 'activ' && dr.propune && <div style={{ marginTop: 10 }}><button disabled={lucru} onClick={reia} style={S.btn(G.purple)}>🔁 Revizie din fișierul activ</button></div>}
        {rez.stare === 'propus' && dr.owner && <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap', borderTop: `1px solid ${G.border}`, paddingTop: 10 }}>
          <span style={{ ...S.lbl, width: '100%' }}>Derogare (doar owner; schimbă clasa efectivă a liniilor familiei)</span>
          <select value={der.familie} onChange={e => setDer({ ...der, familie: e.target.value, tratament: FAMILII[e.target.value].tratamente[0] })} style={S.input}>{Object.entries(FAMILII).map(([k, f]) => <option key={k} value={k}>{f.eticheta}</option>)}</select>
          <select value={der.tratament} onChange={e => setDer({ ...der, tratament: e.target.value })} style={S.input}>{FAMILII[der.familie].tratamente.map(t => <option key={t} value={t}>{TRATAMENTE[t]}</option>)}</select>
          {der.tratament === 'reclasifica' && <select value={der.clasa_noua} onChange={e => setDer({ ...der, clasa_noua: e.target.value })} style={S.input}>{CLASE.map(c => <option key={c} value={c}>{c}</option>)}</select>}
          <input placeholder="motiv" value={der.motiv} onChange={e => setDer({ ...der, motiv: e.target.value })} style={{ ...S.input, width: 240 }} />
          <button disabled={lucru || !der.motiv.trim()} onClick={derogare} style={S.btn(G.orange)}>Derogă</button>
        </div>}
      </>}
      {msg?.eroare && <div style={{ ...S.eroare, marginTop: 10 }}>{msg.eroare}</div>}
      {msg?.ok && <div style={{ ...S.ok, marginTop: 10 }}>{msg.ok}</div>}
    </div>
  )
}

// ─── Mapare și confirmări ──────────────────────────────────────────────────────────────────────────────────────
function MapareView({ proiecte, dr }) {
  const [cfg, setCfg] = useState(null); const [msg, setMsg] = useState(null); const g = useRef(0)
  const [nou, setNou] = useState({ contract: '', tip: 'proiect', proiect_id: '', motiv: '' })
  const [cl, setCl] = useState({ prefix: '', conditie: 'oricare', clasa: 'cost', motiv: '' })
  const citeste = useCallback(async () => { const k = ++g.current; const r = await rpc('contab_expert_config_curenta'); if (k === g.current) setCfg(r) }, [])
  useEffect(() => { citeste() }, [citeste])
  const numeProiect = id => { const p = proiecte.find(x => x.id === id); return p ? (p.cod_intern || p.nume) : `#${id}` }
  const actiune = async fn => { setMsg(null); const r = await fn(); if (r?.ok) { setMsg({ ok: `Salvat (configurarea v${r.versiune_id ?? cfg?.versiune_id ?? '?'}).` }); await citeste() } else setMsg({ eroare: explicaCod(r?.cod, r?.mesaj) }) }
  if (!cfg) return <div style={S.nota}>Se citește configurarea...</div>
  if (!cfg.ok) return <div style={S.eroare}>{explicaCod(cfg.cod, cfg.mesaj)}</div>
  return (
    <div>
      <div style={S.card}>
        <b>Confirmări</b> <span style={S.nota}>configurarea curentă v{cfg.versiune_id} · {cfg.motiv}</span>
        <div style={{ marginTop: 8, display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
          <div>D6 perimetru (exportul = doar Gazpet Instal SRL, RON): {cfg.perimetru_confirmare_id ? <span style={S.badge('green')}>confirmat</span> : <span style={S.badge('yellow')}>neconfirmat</span>}
            {dr.mapare && !cfg.perimetru_confirmare_id && <button onClick={() => actiune(() => rpc('contab_perimetru_confirma', { p_nota: 'confirmat din ecran' }))} style={{ ...S.btn(G.green), marginLeft: 8 }}>Confirmă D6</button>}</div>
          <div>D1 matricea conturilor (hash <code style={{ fontSize: 11 }}>{String(cfg.clasif_hash).slice(0, 12)}…</code>): {cfg.clasif_confirmare_id ? <span style={S.badge('green')}>confirmată</span> : <span style={S.badge('yellow')}>neconfirmată pe această versiune</span>}
            {dr.mapare && !cfg.clasif_confirmare_id && <button onClick={() => actiune(() => rpc('contab_clasif_confirma', { p_clasif_hash: cfg.clasif_hash, p_nota: 'confirmata din ecran' }))} style={{ ...S.btn(G.green), marginLeft: 8 }}>Confirmă D1</button>}</div>
        </div>
      </div>
      <div style={S.card}>
        <b>Contracte (din export) → destinație</b>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
          <thead><tr><th style={S.th}>Contract (normalizat)</th><th style={S.th}>Tip</th><th style={S.th}>Proiect</th></tr></thead>
          <tbody>{(cfg.map || []).map(m => <tr key={m.contract_norm}><td style={S.td}>{m.contract_norm}</td><td style={S.td}>{TIPURI_DESTINATIE[m.tip] || m.tip}</td><td style={S.td}>{m.proiect_id ? numeProiect(m.proiect_id) : '—'}</td></tr>)}</tbody>
        </table>
        {dr.mapare && <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <input placeholder="contract exact ca în export" value={nou.contract} onChange={e => setNou({ ...nou, contract: e.target.value })} style={{ ...S.input, width: 260 }} />
          <select value={nou.tip} onChange={e => setNou({ ...nou, tip: e.target.value })} style={S.input}>{Object.entries(TIPURI_DESTINATIE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          {nou.tip === 'proiect' && <select value={nou.proiect_id} onChange={e => setNou({ ...nou, proiect_id: e.target.value })} style={S.input}><option value="">— proiect —</option>{proiecte.map(p => <option key={p.id} value={p.id}>{p.cod_intern || p.nume}</option>)}</select>}
          <input placeholder="motiv" value={nou.motiv} onChange={e => setNou({ ...nou, motiv: e.target.value })} style={{ ...S.input, width: 200 }} />
          <button disabled={!nou.contract.trim() || (nou.tip === 'proiect' && !nou.proiect_id)} onClick={() => actiune(() => rpc('contab_mapare_seteaza', { p_contract: nou.contract, p_tip: nou.tip, p_proiect_id: nou.tip === 'proiect' ? Number(nou.proiect_id) : null, p_motiv: nou.motiv || null }))} style={S.btn(G.green)}>Salvează maparea</button>
        </div>}
      </div>
      <div style={S.card}>
        <b>Matricea conturilor (clasa după cont)</b> <span style={S.nota}>cel mai lung prefix câștigă; fără potrivire = „de clarificat”; regulile convenite (64x, 625 fără partener, venit) bat matricea</span>
        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
          <thead><tr><th style={S.th}>Prefix cont</th><th style={S.th}>Condiție</th><th style={S.th}>Clasă</th></tr></thead>
          <tbody>{(cfg.clasif || []).map(c => <tr key={c.prefix + c.conditie}><td style={S.td}>{c.prefix}</td><td style={S.td}>{CONDITII[c.conditie] || c.conditie}</td><td style={S.td}>{c.clasa}</td></tr>)}</tbody>
        </table>
        {dr.mapare && <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <input placeholder="prefix (ex. 628)" value={cl.prefix} onChange={e => setCl({ ...cl, prefix: e.target.value })} style={{ ...S.input, width: 120 }} />
          <select value={cl.conditie} onChange={e => setCl({ ...cl, conditie: e.target.value })} style={S.input}>{Object.entries(CONDITII).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select value={cl.clasa} onChange={e => setCl({ ...cl, clasa: e.target.value })} style={S.input}>{CLASE.map(c => <option key={c} value={c}>{c}</option>)}<option value="">(scoate rândul)</option></select>
          <input placeholder="motiv" value={cl.motiv} onChange={e => setCl({ ...cl, motiv: e.target.value })} style={{ ...S.input, width: 200 }} />
          <button disabled={!/^[0-9]{1,4}(\.[0-9]{1,4})?$/.test(cl.prefix)} onClick={() => actiune(() => rpc('contab_clasif_seteaza', { p_prefix: cl.prefix, p_conditie: cl.conditie, p_clasa: cl.clasa || null, p_motiv: cl.motiv || null }))} style={S.btn(G.green)}>Salvează clasificarea</button>
        </div>}
      </div>
      {msg?.eroare && <div style={S.eroare}>{msg.eroare}</div>}
      {msg?.ok && <div style={S.ok}>{msg.ok}</div>}
    </div>
  )
}
export { apelEdge, rpc }
