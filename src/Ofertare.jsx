// ════════════════════════════════════════════════════════════════
// Ofertare.jsx — Modulul OFERTARE
// LIVE: 19.05.2026 placeholder (Etapa 15 Faza 1)
// v0.5: 12.06.2026 — Documente calitate materiale (din comenzi furnizor)
// v1.0: 25.06.2026 — Tab-uri + Modul 2 Probe de Presiune (Oferte):
//   • Tab „🏅 Documente calitate" (existent) | „🔬 Oferte probe presiune" (nou)
//   • CRUD oferte probe (preia probe_calcule → costuri comerciale → total + TVA)
//   • Export Excel (xlsx-js-style) + PDF (html2canvas + jsPDF) cu semnături
//   • Sub-filtru Pneumatic | Hidraulic
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useMemo, useRef } from 'react'
import { supabase } from './lib/supabase.js'
import { calcProbe, pretPropusProba, PRAG_MINIM_PROBA_LEI, etichetaDiametru } from './utils/probeCalc.js'
import { CONTACT_COLOANE, CONTACT_MAX, ETICHETE as ETICHETE_CONTACT, stareContactDinSonda, lipsaColoaneContact, avertismentTelefon, avertismentEmail,
  depasireLungime, contactPayload, randuriContactExport, esc } from './probeOfertaContact.js'
import { MAX_TRONSOANE, ETICHETA_MAX, RPC_SALVEAZA, agregaTronsoane, defalcareProba, tronsoaneLaDeschidere, lipsaMigrareTronsoane,
  rezultatNecunoscut, tronsoanePentruRpc, mesajEroareSalvare, antetOferta, conflictVersiune, MESAJ_CONFLICT, versiuneCitita } from './probeOfertaTronsoane.js'
import { paginareKeyset } from './hrDeciziiUtil.js'
import OfertareLicitatiiTab from './OfertareLicitatii.jsx'
import OfertareBiblioteca from './OfertareBiblioteca.jsx'

const G = {
  bg:'#0D1117', surface:'#161B22', card:'#1C2128', card2:'#1C2128', border:'#30363D', border2:'#21262D',
  text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681',
  ofertare:'#3FB6E2', green:'#3FB950', greenBg:'#238636', blue:'#58A6FF', orange:'#F0883E',
  yellow:'#E3B341', red:'#F85149', purple:'#A371F7', teal:'#2DD4BF',
}

const S = {
  input: { width:'100%', boxSizing:'border-box', background:G.bg, border:`1px solid ${G.border2}`, borderRadius:6, padding:'8px 12px', color:G.text, fontSize:13, outline:'none' },
  lbl: { display:'block', fontSize:11, color:G.muted, marginBottom:4, fontWeight:600, textTransform:'uppercase', letterSpacing:'.3px' },
  btnP: { padding:'9px 18px', background:G.ofertare, color:'#0D1117', border:'none', borderRadius:7, cursor:'pointer', fontSize:13, fontWeight:700 },
  btnS: { padding:'9px 18px', background:G.surface, color:G.text, border:`1px solid ${G.border2}`, borderRadius:7, cursor:'pointer', fontSize:13 },
}

const TVA_OFERTA = 21
// Marker deploy — confirmă în consolă (F12) că versiunea nouă e live
if (typeof window !== 'undefined') console.log('%c[Ofertare] build probe v2 — TVA 21% · checkbox include · discount · tarif/utilaj', 'color:#3FB6E2;font-weight:bold')
const fmtLei = v => (v||v===0) ? new Intl.NumberFormat('ro-RO',{minimumFractionDigits:2,maximumFractionDigits:2}).format(v) : '—'
const fmtH = h => { const n=Number(h)||0; if(n===0)return'0 h'; if(n<1)return`${Math.round(n*60)} min`; return`${n.toFixed(2)} h` }

const OFERTA_STATUS = {
  draft:     { label:'Draft',     color:G.muted,  icon:'📝' },
  trimisa:   { label:'Trimisă',   color:G.blue,   icon:'📤' },
  acceptata: { label:'Acceptată', color:G.teal,   icon:'✅' },
  respinsa:  { label:'Respinsă',  color:G.red,    icon:'❌' },
  castigata: { label:'Câștigată', color:G.green,  icon:'🏆' },
}

// ════════════════════════════════════════════════════════════════
// PAGINA PRINCIPALĂ — tab-uri
// ════════════════════════════════════════════════════════════════
export default function OfertarePage() {
  const [tab, setTab] = useState('licitatii')

  return (
    <div style={{ background: G.bg, minHeight: 'calc(100vh - 60px)', color: G.text }}>
      <div style={{ background: G.surface, borderBottom: `1px solid ${G.border}`, padding: '0 28px', position: 'sticky', top: 60, zIndex: 50 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, height: 52 }}>
          <div style={{ width: 30, height: 30, background: `linear-gradient(135deg,${G.ofertare},#1F6FEB)`, borderRadius: 7, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15 }}>📋</div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>Ofertare</div>
          <div style={{ display:'flex', gap:6, marginLeft:18 }}>
            {[
              { k:'licitatii', l:'🏛 Licitații' },
              { k:'calitate', l:'🏅 Documente calitate' },
              { k:'probe',    l:'🔬 Oferte probe presiune' },
              { k:'juridic',  l:'⚖️ Bibliotecă juridică' },
            ].map(t => (
              <button key={t.k} onClick={() => setTab(t.k)} style={{
                padding:'7px 16px', border:'none', background: tab===t.k ? G.ofertare+'22' : 'transparent',
                color: tab===t.k ? G.ofertare : G.muted, borderRadius:7, cursor:'pointer', fontSize:13, fontWeight:700,
              }}>{t.l}</button>
            ))}
          </div>
        </div>
      </div>

      <div style={{ padding: '24px 28px', maxWidth: 1300, margin: '0 auto' }}>
        {tab === 'licitatii' && <OfertareLicitatiiTab />}
        {tab === 'calitate' && <DocumenteCalitateTab />}
        {tab === 'probe' && <OferteProbeTab />}
        {tab === 'juridic' && <OfertareBiblioteca />}
      </div>
    </div>
  )
}

// ════════════════════════════════════════════════════════════════
// TAB 1 — Documente calitate materiale (existent, neschimbat)
// ════════════════════════════════════════════════════════════════
function DocumenteCalitateTab() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  useEffect(() => {
    (async () => {
      setLoading(true)
      try {
        const [rDocs, rCmd, rFz, rProj] = await Promise.all([
          supabase.from('comenzi_furnizor_documente').select('*').in('tip', ['calitate', 'declaratie', 'aviz']).order('uploadat_la', { ascending: false }),
          supabase.from('comenzi_furnizor').select('id, numar_comanda, furnizor_id, proiect_id'),
          supabase.from('logistica_furnizori').select('id, nume'),
          supabase.from('executie_proiecte').select('id, nume, cod_intern'),
        ])
        const cmdMap = Object.fromEntries((rCmd.data || []).map(c => [c.id, c]))
        const fzMap  = Object.fromEntries((rFz.data || []).map(f => [f.id, f.nume]))
        const pjMap  = Object.fromEntries((rProj.data || []).map(p => [p.id, p]))
        setRows((rDocs.data || []).map(d => {
          const cmd = cmdMap[d.comanda_id]
          const pj = cmd?.proiect_id ? pjMap[cmd.proiect_id] : null
          return {
            ...d,
            _cmd: cmd?.numar_comanda || `#${d.comanda_id}`,
            _comandaId: d.comanda_id,
            _furnizor: (cmd?.furnizor_id && fzMap[cmd.furnizor_id]) || '—',
            _proiectId: cmd?.proiect_id || null,
            _proiect: pj ? (pj.cod_intern || pj.nume) : 'Fără proiect',
          }
        }))
      } finally { setLoading(false) }
    })()
  }, [])

  const openDoc = async (path) => {
    const { data } = await supabase.storage.from('comenzi-furnizor').createSignedUrl(path, 120)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }
  const downloadDoc = async (path, nume) => {
    const { data } = await supabase.storage.from('comenzi-furnizor').createSignedUrl(path, 120, { download: nume || true })
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }
  const EMOJI_TIP = { calitate: '🏅', declaratie: '📜', aviz: '🚚' }

  const filtered = useMemo(() => {
    if (!search) return rows
    const s = search.toLowerCase()
    return rows.filter(r => (r.fisier_nume || '').toLowerCase().includes(s)
      || (r._furnizor || '').toLowerCase().includes(s)
      || (r._cmd || '').toLowerCase().includes(s)
      || (r._proiect || '').toLowerCase().includes(s))
  }, [rows, search])

  const grupe = useMemo(() => {
    const m = new Map()
    for (const r of filtered) {
      const k = r._proiect
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(r)
    }
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length)
  }, [filtered])

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 800 }}>🏅 Documente calitate materiale</div>
          <div style={{ fontSize: 12, color: G.muted, marginTop: 2 }}>
            Certificatele de pe comenzile furnizor (Achiziții) · {rows.length} {rows.length === 1 ? 'document' : 'documente'} · {grupe.length} proiecte
          </div>
        </div>
        <div style={{ flex: 1 }} />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="🔍 Caută document / furnizor / proiect..."
          style={{ padding: '9px 13px', background: G.surface, border: `1px solid ${G.border}`, borderRadius: 8, color: G.text, fontSize: 13, outline: 'none', minWidth: 260 }} />
      </div>

      {loading && <div style={{ padding: 40, textAlign: 'center', color: G.muted }}>Se încarcă...</div>}

      {!loading && !grupe.length && (
        <div style={{ padding: 50, textAlign: 'center', background: G.surface, borderRadius: 12, border: `1px dashed ${G.border}` }}>
          <div style={{ fontSize: 36, marginBottom: 10 }}>🏅</div>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{search ? 'Niciun document pe căutarea curentă.' : 'Niciun document de calitate încă.'}</div>
          <div style={{ fontSize: 12, color: G.muted }}>Certificatele se încarcă pe comenzi în modulul Achiziții (secțiunea 📎) și migrează automat aici.</div>
        </div>
      )}

      {!loading && grupe.map(([proiect, docs]) => (
        <div key={proiect} style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, overflow: 'hidden', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 16px', borderBottom: `1px solid ${G.border}`, background: G.card2 }}>
            <span style={{ fontSize: 16 }}>📂</span>
            <span style={{ fontSize: 14, fontWeight: 800, flex: 1 }}>{proiect}</span>
            <span style={{ background: G.ofertare + '22', color: G.ofertare, border: `1px solid ${G.ofertare}55`, borderRadius: 12, padding: '2px 10px', fontSize: 11, fontWeight: 800 }}>
              {docs.length} {docs.length === 1 ? 'document' : 'documente'}
            </span>
          </div>
          {docs.map(d => (
            <div key={d.id} style={{ display: 'grid', gridTemplateColumns: '1fr 150px 150px 110px 140px', gap: 10, alignItems: 'center', padding: '9px 16px', borderBottom: `1px solid ${G.border}`, fontSize: 12.5 }}>
              <button onClick={() => openDoc(d.fisier_path)} title={d.fisier_nume}
                style={{ background: 'none', border: 'none', color: G.green, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600, textAlign: 'left', padding: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {EMOJI_TIP[d.tip] || '📄'} {d.fisier_nume || d.fisier_path.split('/').pop()}
              </button>
              <a href={`/achizitii?id=${d._comandaId}`} style={{ display: 'block', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: G.muted, fontSize: 11.5, fontFamily: 'monospace', textDecoration: 'none' }} title={`Deschide comanda în Achiziții: ${d._cmd}`}>🛒 {d._cmd}</a>
              <span style={{ color: G.muted, fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>🏭 {d._furnizor}</span>
              <span style={{ color: G.dim, fontSize: 11 }}>{d.uploadat_la ? new Date(d.uploadat_la).toLocaleDateString('ro-RO') : '—'}</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button onClick={() => openDoc(d.fisier_path)} style={{ padding: '4px 10px', background: G.green + '22', border: `1px solid ${G.green}44`, borderRadius: 6, color: G.green, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>👁 Vezi</button>
                <button onClick={() => downloadDoc(d.fisier_path, d.fisier_nume)} title="Descarcă" style={{ padding: '4px 10px', background: '#58A6FF22', border: '1px solid #58A6FF44', borderRadius: 6, color: '#58A6FF', cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>⬇</button>
              </div>
            </div>
          ))}
        </div>
      ))}
    </>
  )
}

// ════════════════════════════════════════════════════════════════
// TAB 2 — Oferte Probe de Presiune
// ════════════════════════════════════════════════════════════════
function OferteProbeTab() {
  const [oferte, setOferte] = useState([])
  const [loading, setLoading] = useState(true)
  const [filtruFluid, setFiltruFluid] = useState('toate')
  const [editOferta, setEditOferta] = useState(null)
  const [profile, setProfile] = useState(null)
  const [toast, setToast] = useState(null)

  const showToast = (msg, kind) => { setToast({ msg, kind }); setTimeout(() => setToast(null), 3500) }

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        const { data: p } = await supabase.from('profiles').select('id, name, is_owner, can_manage_contracts').eq('id', user.id).single()
        setProfile(p)
      }
    })()
  }, [])

  // TKT-2026-0349: tronsoanele ofertelor (probe_oferta_tronsoane, migrarea 20270118a). Lipsă tabel = toate ofertele au un tronson (ca azi);
  // altă eroare = avertisment vizibil (L18), lista rămâne cu primul tronson. Citire pe pagini (keyset pe id, L23: plafonul de 1000 rânduri).
  const [tronsPeOferta, setTronsPeOferta] = useState({})
  const [eroareTronsoane, setEroareTronsoane] = useState(null)
  const genLista = useRef(0)   // r3 (L24): două încărcări suprapuse → se aplică doar ultima pornită
  const load = async () => {
    const gen = ++genLista.current
    setLoading(true)
    const { data } = await supabase.from('probe_oferte')
      .select('*, probe_calcule(tip_fluid, lungime_m, presiune_bar, durata_total_h, probe_diametre(dn_label))')
      .order('created_at', { ascending: false })
    let peOferta = {}, eroare = null
    try {
      const randuri = await paginareKeyset((ultim, pas) => {
        let q = supabase.from('probe_oferta_tronsoane')
          .select('id, oferta_id, ordine, probe_calcule(tip_fluid, lungime_m, presiune_bar, probe_diametre(dn_label))').order('id').limit(pas)
        if (ultim != null) q = q.gt('id', ultim)
        return q
      })
      for (const r of randuri) (peOferta[r.oferta_id] ||= []).push(r)
      for (const k of Object.keys(peOferta)) peOferta[k].sort((a, b) => a.ordine - b.ordine)
    } catch (e) {
      if (!lipsaMigrareTronsoane(e)) eroare = 'Tronsoanele ofertelor nu s-au putut citi (' + (e?.message || 'eroare') + '); lista arată doar primul tronson.'
      peOferta = {}
    }
    if (gen !== genLista.current) return data || []
    setOferte(data || [])
    setTronsPeOferta(peOferta)
    setEroareTronsoane(eroare)
    setLoading(false)
    return data || []
  }
  useEffect(() => { load() }, [])

  // r2 (review TKT-2026-0349 P1): după un conflict de versiune (40001) fereastra se redeschide pe rândul PROASPĂT al ofertei (antet + versiune),
  //   montată din nou (cheia `deschideri`), deci tronsoanele se recitesc și modificările vechi nu rămân în formular.
  const [deschideri, setDeschideri] = useState(0)
  // r3 (review TKT-2026-0349 P2, L24): generația ferestrei. Crește la ORICE deschidere / închidere / remontare a ferestrei și la ieșirea din tab.
  //   Un răspuns întârziat (reîncărcarea, salvarea unei ferestre închise între timp) se aplică doar în generația în care a pornit; altfel NU
  //   atinge nimic: nici cheia ferestrei (`deschideri`), nici oferta deschisă, nici lista, nici mesajele. Doar id-ul nu ajunge (A → închis → A).
  //   Excepție voită: eroarea de salvare a unei ferestre închise (onError) rămâne afișată, ca omul să afle că oferta aceea NU s-a salvat.
  const genFereastra = useRef(0)
  useEffect(() => () => { genFereastra.current++ }, [])
  const deschideFereastra = o => { genFereastra.current++; setEditOferta(o) }
  const inchideFereastra = () => deschideFereastra(null)
  // callback-urile date ferestrei poartă generația din momentul randării ei: apelate după închidere / altă ofertă = ignorate
  //   (`laVechi`: ce se face totuși — salvarea unei ferestre închise doar reîmprospătează lista, fără să atingă fereastra deschisă acum)
  const legatDeFereastra = (fn, laVechi) => { const gen = genFereastra.current; return (...a) => gen === genFereastra.current ? fn(...a) : laVechi?.() }
  const reincarcaOferta = async id => {
    const gen = genFereastra.current
    const { data, error } = await supabase.from('probe_oferte')
      .select('*, probe_calcule(tip_fluid, lungime_m, presiune_bar, durata_total_h, probe_diametre(dn_label))').eq('id', id).maybeSingle()
    if (gen !== genFereastra.current) return   // fereastra s-a închis / s-a deschis altă ofertă între timp: rezultatul vechi nu se aplică
    if (error) { inchideFereastra(); load(); return showToast('Oferta nu s-a putut reîncărca: ' + error.message, 'err') }
    if (!data) { inchideFereastra(); load(); return showToast('Oferta nu mai există (ștearsă între timp).', 'err') }
    load()
    genFereastra.current++
    setDeschideri(n => n + 1)
    setEditOferta(data)
    showToast('Oferta a fost reîncărcată (varianta actuală).')
  }

  const ofFiltered = useMemo(() => {
    if (filtruFluid === 'toate') return oferte
    // o ofertă cu mai multe tronsoane apare la fiecare fluid pe care îl are
    return oferte.filter(o => o.probe_calcule?.tip_fluid === filtruFluid
      || (tronsPeOferta[o.id] || []).some(t => t.probe_calcule?.tip_fluid === filtruFluid))
  }, [oferte, filtruFluid, tronsPeOferta])

  const canWrite = profile?.is_owner || profile?.can_manage_contracts

  return (
    <>
      {toast && (
        <div style={{position:'fixed', bottom:24, left:24, padding:'10px 16px', background: toast.kind==='err'?G.red:G.green, color:'#fff', borderRadius:8, fontSize:12, fontWeight:600, zIndex:10001}}>{toast.msg}</div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 800 }}>🔬 Oferte probe de presiune</div>
          <div style={{ fontSize: 12, color: G.muted, marginTop: 2 }}>
            Preia un calcul din Execuție → costuri comerciale → Excel/PDF · {oferte.length} oferte
          </div>
        </div>
        <div style={{ flex: 1 }} />
        <div style={{display:'inline-flex', background:G.surface, borderRadius:8, padding:3, gap:3, border:`1px solid ${G.border}`}}>
          {[{k:'toate',l:'Toate'},{k:'aer',l:'💨 Pneumatic'},{k:'apa',l:'💧 Hidraulic'}].map(t=>(
            <button key={t.k} onClick={()=>setFiltruFluid(t.k)} style={{padding:'6px 12px', border:'none', borderRadius:6, cursor:'pointer', fontSize:12, fontWeight:700, background: filtruFluid===t.k?G.ofertare:'transparent', color: filtruFluid===t.k?'#0D1117':G.muted}}>{t.l}</button>
          ))}
        </div>
        {canWrite && (
          <button onClick={() => deschideFereastra({})} style={{...S.btnP}}>＋ Ofertă nouă</button>
        )}
      </div>

      {loading && <div style={{ padding: 40, textAlign: 'center', color: G.muted }}>Se încarcă...</div>}
      {!loading && eroareTronsoane && <div style={{ padding: '8px 12px', marginBottom: 10, borderRadius: 8, background: G.orange + '18', color: G.orange, fontSize: 12 }}>⚠️ {eroareTronsoane}</div>}

      {!loading && !ofFiltered.length && (
        <div style={{ padding: 50, textAlign: 'center', background: G.surface, borderRadius: 12, border: `1px dashed ${G.border}` }}>
          <div style={{ fontSize: 36, marginBottom: 10 }}>🔬</div>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>Nicio ofertă de probe încă.</div>
          <div style={{ fontSize: 12, color: G.muted }}>Apasă „＋ Ofertă nouă" și pornește de la un calcul salvat din Execuție → Șantiere → Probe presiune.</div>
        </div>
      )}

      {!loading && ofFiltered.length > 0 && (
        <div style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, overflow: 'hidden' }}>
          <div style={{ display:'grid', gridTemplateColumns:'auto 1fr 160px 130px 120px 90px', gap:12, padding:'11px 16px', borderBottom:`1px solid ${G.border}`, background:G.card2, fontSize:11, fontWeight:800, color:G.muted, textTransform:'uppercase' }}>
            <span></span><span>Nr / Client</span><span>Parametri</span><span>Total + TVA</span><span>Status</span><span></span>
          </div>
          {ofFiltered.map((o, i) => {
            const si = OFERTA_STATUS[o.status] || OFERTA_STATUS.draft
            const calc = o.probe_calcule
            const trs = tronsPeOferta[o.id] || []
            return (
              <div key={o.id} style={{ display:'grid', gridTemplateColumns:'auto 1fr 160px 130px 120px 90px', gap:12, alignItems:'center', padding:'11px 16px', borderBottom: i<ofFiltered.length-1?`1px solid ${G.border}`:'none', fontSize:12.5, background: i%2?G.bg+'44':'transparent' }}>
                <span style={{fontSize:16}}>{calc?.tip_fluid==='apa'?'💧':'💨'}</span>
                <div>
                  <div style={{fontWeight:700, color:G.text}}>{o.nr_oferta}</div>
                  <div style={{fontSize:11, color:G.muted}}>{o.client||'—'}{o.localitate?` · ${o.localitate}`:''}</div>
                </div>
                <span style={{fontSize:11.5, color:G.muted}}>
                  {trs.length > 1
                    ? <>{trs.length} tronsoane · {fmtLei(trs.reduce((s, t) => s + (Number(t.probe_calcule?.lungime_m) || 0), 0))}m
                        <div style={{fontSize:10.5, color:G.dim}}>{trs.map(t => `${t.probe_calcule?.probe_diametre?.dn_label||'?'}/${fmtLei(t.probe_calcule?.presiune_bar)} bar`).join(' · ')}</div></>
                    : <>{calc?.probe_diametre?.dn_label||'—'} · {fmtLei(calc?.lungime_m)}m · {fmtLei(calc?.presiune_bar)} bar</>}
                </span>
                <div>
                  <div style={{fontWeight:800, color:G.green}}>{fmtLei(o.total_lei * (1+TVA_OFERTA/100))} lei</div>
                  <div style={{fontSize:10, color:G.dim}}>fără TVA: {fmtLei(o.total_lei)}</div>
                </div>
                <span style={{display:'inline-flex', alignItems:'center', gap:5, color:si.color, fontWeight:700, fontSize:12}}>{si.icon} {si.label}</span>
                <button onClick={()=>deschideFereastra(o)} style={{...S.btnS, padding:'5px 10px', fontSize:11}}>Deschide</button>
              </div>
            )
          })}
        </div>
      )}

      {editOferta && (
        <OfertaModal key={`${editOferta.id ?? 'nou'}:${deschideri}`} oferta={editOferta} profile={profile}
          onClose={legatDeFereastra(inchideFereastra)}
          onReincarca={editOferta.id ? legatDeFereastra(() => reincarcaOferta(editOferta.id)) : undefined}
          onSaved={legatDeFereastra(()=>{ inchideFereastra(); load(); showToast('✓ Ofertă salvată') }, () => load())}
          onError={e=>showToast(e,'err')} />
      )}
    </>
  )
}

// ════════════════════════════════════════════════════════════════
// MODAL OFERTĂ — tronsoane (fiecare cu calculul lui) + costuri + total + export
// TKT-2026-0349 (varianta A, 28.11.2026): o ofertă poate avea mai multe tronsoane cu setări diferite (ex. 10″ la 36 bar + 12″ la 48 bar).
//   Regula de preț (src/probeOfertaTronsoane.js): transport, stat la dispoziție, pistonare / uscare / calibrare O DATĂ; proba pe fiecare tronson;
//   pragul minim pe totalul probelor; discountul ca azi. O ofertă cu UN tronson se comportă și se exportă exact ca înainte.
//   Salvarea: RPC-ul atomic fn_probe_oferta_salveaza (20270118a); fără migrare (PGRST202) = calea de azi, doar pentru un tronson.
// ════════════════════════════════════════════════════════════════
// coloanele calculului (lista „Din calcul salvat” și embed-ul tronsoanelor — aceleași)
const CALC_SELECT = 'id, tip_fluid, lungime_m, presiune_bar, v_conducta_mc, durata_proba_h, durata_pistonare_h, durata_total_h, consum_motorina_l, proiect_id, config_id, probe_diametre(dn_label), probe_configuratii!config_id(denumire, tarif_lei_h, tarif_lei_mc, categorie_transport), executie_proiecte(cod_intern, nume)'
let cheieTronson = 0
const tronsonNou = (sursa = 'nou') => ({ cheie: ++cheieTronson, sursa, calc_id: '', calc: null, ci: { tipFluid:'aer', dnId:'', lungime:'', presiune:'', configId:'' }, eticheta: '', blocat: false })

export function OfertaModal({ oferta, profile, onClose, onSaved, onError, onReincarca }) {
  const isNew = !oferta.id
  const [calcule, setCalcule] = useState([])
  const [diametre, setDiametre] = useState([])
  const [configs, setConfigs] = useState([])
  const [transportTarife, setTransportTarife] = useState([])
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [showTarife, setShowTarife] = useState(false)
  // Tronsoanele: sursa 'nou' = calcul în fereastră (fără proiect, pentru ofertare) | 'salvat' = un calcul existent. Ofertă nouă = un tronson nou, ca azi.
  const [tronsoane, setTronsoane] = useState(() => isNew ? [tronsonNou('nou')] : [])
  // 'se_verifica' | 'da' (tabelul tronsoanelor există) | 'nu' (migrarea 20270118a neaplicată: un tronson, salvarea de azi) | 'eroare'
  const [stareTrons, setStareTrons] = useState('se_verifica')
  const [problemaTrons, setProblemaTrons] = useState(null)   // text = oferta nu se salvează / exportă din fereastră (L18)
  const [necunoscut, setNecunoscut] = useState(false)         // L05: rezultat necunoscut → nicio a doua salvare din aceeași fereastră
  const [conflict, setConflict] = useState(false)             // r2: 40001 (oferta schimbată între timp) → doar „Reîncarcă oferta”
  const setTrons = (cheie, fn) => setTronsoane(ts => ts.map(t => t.cheie === cheie ? { ...t, ...fn(t) } : t))
  const setCiK = (cheie, k, v) => setTrons(cheie, t => ({ ci: { ...t.ci, [k]: v } }))

  const [f, setF] = useState({
    nr_oferta: oferta.nr_oferta || '',
    data_oferta: oferta.data_oferta || new Date().toISOString().slice(0,10),
    client: oferta.client || '',
    localitate: oferta.localitate || '',
    distanta_km: oferta.distanta_km ?? '',
    transport_lei: oferta.transport_lei ?? 0,
    pistonare_lei: oferta.pistonare_lei ?? 0,
    uscare_lei: oferta.uscare_lei ?? 0,
    calibrare_lei: oferta.calibrare_lei ?? 0,
    proba_lei: oferta.proba_lei ?? 0,
    stat_dispozitie_lei: oferta.stat_dispozitie_lei ?? 0,
    extra_lei: oferta.extra_lei ?? 0,
    discount_pct: oferta.discount_pct ?? 0,
    inc_pistonare: oferta.inc_pistonare ?? true,
    inc_uscare: oferta.inc_uscare ?? true,
    inc_calibrare: oferta.inc_calibrare ?? true,
    status: oferta.status || 'draft',
    observatii: oferta.observatii || '',
    // TKT-2026-0374: contactul la beneficiar (coloanele vin din 20261215b; lipsă = câmpuri goale, dezactivate)
    client_contact_nume: oferta.client_contact_nume || '',
    client_contact_telefon: oferta.client_contact_telefon || '',
    client_contact_email: oferta.client_contact_email || '',
  })
  const setK = (k,v) => setF(p => ({...p,[k]:v}))
  const [contactStare, setContactStare] = useState(null)   // 'da' | 'nu' (migrarea neaplicată) | 'eroare' | null (se verifică)

  useEffect(() => {
    (async () => {
      const [cRes, dRes, cfgRes, ttRes, contactRes, trRes] = await Promise.all([
        supabase.from('probe_calcule').select(CALC_SELECT).order('created_at', { ascending: false }).limit(100),
        supabase.from('probe_diametre').select('*').eq('activ', true).order('ordine'),
        supabase.from('probe_configuratii').select('*').eq('activ', true).order('id'),
        supabase.from('probe_transport_tarife').select('*'),
        // TKT-2026-0374: sondă — există coloanele de contact (migrarea 20261215b)?
        supabase.from('probe_oferte').select(CONTACT_COLOANE.join(', ')).limit(1),
        // TKT-2026-0349: tronsoanele ofertei (ofertă nouă: doar sonda tabelului)
        isNew ? supabase.from('probe_oferta_tronsoane').select('id').limit(1)
          : supabase.from('probe_oferta_tronsoane').select(`oferta_id, calc_id, ordine, eticheta, probe_calcule(${CALC_SELECT})`).eq('oferta_id', oferta.id).order('ordine'),
      ])
      setContactStare(stareContactDinSonda(contactRes))
      // TKT-2026-0330: probe_calcule are două FK spre probe_configuratii (config_id + config_real_id) — fără !config_id
      // embed-ul era ambiguu (PGRST201), lista venea goală tăcut și „Din calcul salvat” nu mai avea nimic de ales
      if (cRes.error) onError('Calculele de probă nu s-au încărcat: ' + cRes.error.message)
      setCalcule(cRes.data || [])
      setDiametre(dRes.data || [])
      setConfigs(cfgRes.data || [])
      setTransportTarife(ttRes.data || [])
      // tronsoanele: lipsă tabel = oferta are un singur tronson (calc_id-ul ei), ca azi; altă eroare = oferta nu se salvează din fereastră
      let lista = null
      if (trRes.error) {
        if (lipsaMigrareTronsoane(trRes.error)) {
          setStareTrons('nu')
          if (!isNew) lista = tronsoaneLaDeschidere(oferta, []).tronsoane
        } else {
          setStareTrons('eroare')
          if (!isNew) setProblemaTrons('Tronsoanele ofertei nu s-au putut citi (' + trRes.error.message + '). Închideți și redeschideți oferta.')
        }
      } else {
        setStareTrons('da')
        if (!isNew) {
          const r = tronsoaneLaDeschidere(oferta, trRes.data)
          if (r.problema) setProblemaTrons(r.problema)
          else lista = r.tronsoane
        }
      }
      if (lista) {
        // calculul unei oferte vechi poate lipsi din ultimele 100 (lista de mai sus): se citește separat, după id
        const lipsa = lista.filter(t => !t.calc && !(cRes.data || []).some(c => Number(c.id) === t.calc_id)).map(t => t.calc_id)
        let extra = []
        if (lipsa.length) {
          const x = await supabase.from('probe_calcule').select(CALC_SELECT).in('id', lipsa)
          if (x.error) onError('Calculul ofertei nu s-a încărcat: ' + x.error.message)
          extra = x.data || []
        }
        setTronsoane(lista.length
          ? lista.map(t => ({ ...tronsonNou('salvat'), calc_id: String(t.calc_id), eticheta: t.eticheta || '', blocat: true,
              calc: t.calc || extra.find(c => Number(c.id) === t.calc_id) || null }))
          : [tronsonNou('salvat')])
      }
    })()
  }, [])

  // Tarif transport pentru o categorie (V1/V2)
  const tarifTransport = (categorie) => transportTarife.find(t => t.categorie === categorie)
  // Calcul transport: distanță × tarif × (2 dacă dus-întors)
  const calcTransport = (categorie, km) => {
    const t = tarifTransport(categorie)
    if (!t || !km) return 0
    return Number(km) * Number(t.tarif_lei_km) * (t.dus_intors ? 2 : 1)
  }

  // Referința LMF (etalon de preț) pentru prețul propus spre ofertare
  const refLMF = useMemo(() => configs.find(c => c.cod === 'LMF100') || configs.find(c => String(c.id) === '1') || null, [configs])

  // Un tronson, derivat: calculul (live pentru „nou”, salvat altfel), obiectul pentru afișaj / export și intrările prețului (aceleași surse ca azi:
  //   tariful și categoria de transport din configurația calculului, sporul din lista configurațiilor active)
  const deriva = t => {
    if (t.sursa === 'nou') {
      const ci = t.ci
      const dn = diametre.find(d => String(d.id) === String(ci.dnId))
      const cfg = configs.find(c => String(c.id) === String(ci.configId))
      const P = Number(ci.presiune)||0
      const cfgFiltrate = configs.filter(c => c.tip_fluid === ci.tipFluid && (P===0 || Number(c.presiune_max_bar) >= P))
      const rez = (dn && ci.lungime && ci.presiune && cfg) ? calcProbe({ dn, lungime_m: ci.lungime, presiune_bar: ci.presiune, cfg }) : null
      const calc = rez ? {
        tip_fluid: ci.tipFluid, lungime_m: Number(ci.lungime), presiune_bar: Number(ci.presiune),
        v_conducta_mc: rez.v_conducta_mc, durata_total_h: rez.durata_total_h, consum_motorina_l: rez.consum_motorina_l,
        probe_diametre: { dn_label: dn?.dn_label }, probe_configuratii: { denumire: cfg?.denumire },
      } : null
      const pret = rez ? { tip_fluid: ci.tipFluid, v_conducta_mc: rez.v_conducta_mc, presiune_bar: P, durata_proba_h: rez.durata_proba_h,
        durata_pistonare_h: rez.durata_pistonare_h, tarif_lei_h: cfg.tarif_lei_h, tarif_lei_mc: cfg.tarif_lei_mc, spor_pct: cfg.spor_pct,
        categorie_transport: cfg.categorie_transport } : null
      const lipsa = [!dn && 'diametru', !ci.lungime && 'lungime', !ci.presiune && 'presiune',
        !cfg && (cfgFiltrate.length ? 'configurație' : 'configurație (niciuna nu suportă fluidul/presiunea aleasă)')].filter(Boolean)
      return { t, dn, cfg, cfgFiltrate, rez, calc, pret, lipsa, categorie: cfg?.categorie_transport }
    }
    const c = t.calc || calcule.find(x => String(x.id) === String(t.calc_id)) || null
    const cfgFull = c ? configs.find(x => String(x.id) === String(c.config_id)) : null
    const pret = c ? { tip_fluid: c.tip_fluid, v_conducta_mc: c.v_conducta_mc, presiune_bar: c.presiune_bar, durata_proba_h: c.durata_proba_h,
      durata_pistonare_h: c.durata_pistonare_h, tarif_lei_h: c.probe_configuratii?.tarif_lei_h, tarif_lei_mc: c.probe_configuratii?.tarif_lei_mc,
      spor_pct: cfgFull?.spor_pct, categorie_transport: c.probe_configuratii?.categorie_transport } : null
    return { t, calc: c, pret, lipsa: c ? [] : ['calculul salvat'], categorie: c?.probe_configuratii?.categorie_transport }
  }
  const derivate = useMemo(() => tronsoane.map(deriva), [tronsoane, diametre, configs, calcule])
  const multi = derivate.length > 1
  const complete = derivate.length > 0 && derivate.every(d => d.pret && d.calc)
  const agregheaza = lista => agregaTronsoane(lista.map(d => d.pret), { refLMF, transportPeCategorie: cat => calcTransport(cat, f.distanta_km) })
  const agregat = useMemo(() => complete ? agregheaza(derivate) : null, [derivate, complete, refLMF, transportTarife, f.distanta_km])

  // Pre-completarea costurilor din tronsoane (regula 1; un tronson = exact valorile de azi)
  const aplicaPrefill = lista => {
    const a = agregheaza(lista)
    setF(p => ({ ...p, transport_lei: a.transport_lei, pistonare_lei: a.pistonare_lei, uscare_lei: a.uscare_lei, calibrare_lei: a.calibrare_lei, proba_lei: a.proba_lei }))
  }
  const prefill = () => {
    if (!complete) return onError('Completați întâi toate tronsoanele (diametru, lungime, presiune, configurație sau calculul salvat).')
    aplicaPrefill(derivate)
  }
  const onSelectCalc = (cheie, id) => {
    const noi = tronsoane.map(t => t.cheie === cheie ? { ...t, calc_id: id, calc: null } : t)
    setTronsoane(noi)
    if (isNew) { const d = noi.map(deriva); if (d.every(x => x.pret)) aplicaPrefill(d) }
  }
  const adaugaTronson = () => setTronsoane(ts => ts.length >= MAX_TRONSOANE ? ts : [...ts, tronsonNou('nou')])
  const scoateTronson = cheie => setTronsoane(ts => ts.length > 1 ? ts.filter(t => t.cheie !== cheie) : ts)
  const potAdauga = stareTrons === 'da' && !problemaTrons && tronsoane.length < MAX_TRONSOANE

  const discountProba = useMemo(() => (parseFloat(f.proba_lei)||0) * (parseFloat(f.discount_pct)||0) / 100, [f.proba_lei, f.discount_pct])

  // Preț propus spre ofertare: un tronson = badge-ul de azi; mai multe = suma probelor (fără prag pe tronson) + pragul o dată pe total
  const pretPropusActiv = useMemo(() => {
    if (derivate.length === 1) {
      if (!refLMF) return null
      const p = derivate[0].pret
      if (!p || p.tip_fluid !== 'aer') return null
      const pp = pretPropusProba({ v_conducta_mc: p.v_conducta_mc, presiune_bar: Number(p.presiune_bar)||0, ref: refLMF, spor_pct: p.spor_pct })
      return { ...pp, spor: Number(p.spor_pct)||0, valoare: pp.pret_final, multi: false }
    }
    // r2: la mai multe tronsoane pragul pe total se aplică și fără referință (apă / durată × tarif) → propunerea apare și atunci
    if (!agregat || !(agregat.are_referinta || agregat.prag_aplicat)) return null
    return { aplicabil: true, multi: true, valoare: agregat.proba_lei, sub_prag: agregat.prag_aplicat, suma: agregat.suma_probe, randuri: agregat.randuri }
  }, [derivate, agregat, refLMF])
  const folosestePretPropus = () => {
    if (pretPropusActiv?.aplicabil) setK('proba_lei', +pretPropusActiv.valoare.toFixed(2))
  }
  const totalFaraTva = useMemo(() => {
    let t = 0
    t += parseFloat(f.transport_lei)||0
    if (f.inc_pistonare) t += parseFloat(f.pistonare_lei)||0
    if (f.inc_uscare)    t += parseFloat(f.uscare_lei)||0
    if (f.inc_calibrare) t += parseFloat(f.calibrare_lei)||0
    t += (parseFloat(f.proba_lei)||0) - discountProba
    t += parseFloat(f.stat_dispozitie_lei)||0
    t += parseFloat(f.extra_lei)||0
    return t
  }, [f, discountProba])
  const tva = totalFaraTva * TVA_OFERTA / 100
  const totalCuTva = totalFaraTva + tva

  const genNrOferta = async () => {
    const an = new Date().getFullYear()
    const { data } = await supabase.from('probe_oferte').select('nr_oferta').like('nr_oferta', `PP-${an}-%`)
    const maxN = (data||[]).reduce((mx, r) => { const m=/PP-\d+-(\d+)/.exec(r.nr_oferta||''); return m?Math.max(mx,parseInt(m[1])):mx }, 0)
    return `PP-${an}-${String(maxN+1).padStart(3,'0')}`
  }

  // Notifică departamentul Achiziții să întocmească contractul (ofertă câștigată/acceptată)
  const notificaAchizitii = async (nrOferta, client) => {
    const { data: useri } = await supabase.from('profiles').select('id').eq('can_process_achizitii', true)
    if (!useri?.length) return
    const rows = useri.map(u => ({
      profile_id: u.id, type: 'oferta_castigata', modul: 'Comercial',
      title: '🏆 Ofertă câștigată — întocmește contract',
      message: `Oferta ${nrOferta}${client?` (${client})`:''} a fost marcată câștigată. Te rog întocmește contractul.`,
      link_to: '/ofertare?tab=probe',
    }))
    await supabase.from('notifications').insert(rows)
  }

  const save = async () => {
    if (necunoscut || conflict) return
    setBusy(true)
    try {
      if (problemaTrons) { setBusy(false); return onError(problemaTrons) }
      // 1. fiecare tronson are calculul (mesajele de azi; la mai multe tronsoane, cu numărul tronsonului)
      if (!derivate.length) { setBusy(false); return onError('Selectează sau creează un calcul de probă') }
      for (let i = 0; i < derivate.length; i++) {
        const d = derivate[i], pre = multi ? `Tronsonul ${i + 1}: ` : ''
        if (d.t.sursa === 'nou' && !d.rez) { setBusy(false); return onError(pre + 'Completează calculul (diametru, lungime, presiune, configurație)') }
        if (d.t.sursa === 'salvat' && !d.t.calc_id) { setBusy(false); return onError(pre + 'Selectează sau creează un calcul de probă') }
      }
      const ids = derivate.filter(d => d.t.sursa === 'salvat').map(d => String(d.t.calc_id))
      if (new Set(ids).size !== ids.length) { setBusy(false); return onError('Același calcul salvat apare la două tronsoane.') }
      const lung = derivate.findIndex(d => (d.t.eticheta || '').trim().length > ETICHETA_MAX)
      if (lung >= 0) { setBusy(false); return onError(`Tronsonul ${lung + 1}: denumirea are peste ${ETICHETA_MAX} de caractere.`) }
      const prea = contactStare === 'da' ? depasireLungime(f) : null
      if (prea) { setBusy(false); return onError(prea) }

      let nr = f.nr_oferta
      if (!nr) nr = await genNrOferta()
      // antetul = payload-ul de azi (fără calc_id / created_by: le pune serverul în RPC); contactul doar cu 20261215b aplicată
      const antet = antetOferta(f, nr, contactStare)

      // 2. salvarea atomică (RPC, 20270118a): calculele noi + antetul + tronsoanele (+ ștergerea calculelor proprii scoase), într-o tranzacție;
      //    CAS pe versiunea ofertei citită la deschidere (r2): oferta schimbată între timp = 40001, nimic scris → „Reîncarcă oferta”
      let salvat = false
      if (stareTrons !== 'nu') {
        const versiune = versiuneCitita(oferta)
        if (!isNew && versiune === null) {
          setBusy(false); setConflict(true)
          return onError('Versiunea ofertei nu e cunoscută (lista a fost încărcată înainte de actualizarea bazei de date). Apăsați „Reîncarcă oferta”.')
        }
        let res
        try {
          res = await supabase.rpc(RPC_SALVEAZA, {
            p_oferta_id: isNew ? null : oferta.id, p_versiune: versiune, p_oferta: antet,
            p_tronsoane: tronsoanePentruRpc(derivate.map(d => ({ calc_id: d.t.sursa === 'salvat' ? d.t.calc_id : null, eticheta: d.t.eticheta, rez: d.rez, ci: d.t.ci }))),
          })
        } catch (e) { res = { error: { code: '', message: e?.message || String(e) } } }
        const error = res?.error
        if (!error) salvat = true
        else if (lipsaMigrareTronsoane(error) && !multi) setStareTrons('nu')   // RPC lipsă (4xx determinist, nimic scris) → calea de azi
        else {
          setBusy(false)
          if (lipsaColoaneContact(error)) { setContactStare('nu'); return onError('Datele de contact vor putea fi salvate după actualizarea bazei de date. Oferta NU a fost salvată: apăsați din nou Salvează.') }
          if (lipsaMigrareTronsoane(error)) return onError('Mai multe tronsoane pe o ofertă: disponibil după actualizarea bazei de date. Lăsați un singur tronson ca să salvați acum.')
          if (conflictVersiune(error)) { setConflict(true); return onError(MESAJ_CONFLICT) }
          if (rezultatNecunoscut(error)) {
            setNecunoscut(true)
            return onError('Nu se știe dacă oferta s-a salvat (conexiunea s-a întrerupt). Închideți fereastra și verificați lista înainte să salvați din nou.')
          }
          return onError(mesajEroareSalvare(error))
        }
      }

      // 3. calea de AZI (migrarea 20270118a neaplicată): un singur tronson cu un calcul SALVAT = O SINGURĂ cerere (INSERT / UPDATE pe ofertă).
      //    Un calcul NOU nu se mai scrie aici (r2, review P2 / L02): calculul + oferta în două cereri lăsau calculul fără ofertă când a doua
      //    cădea; fără RPC, calculul nou nu are cale atomică → mesaj, nimic scris.
      if (!salvat) {
        const d = derivate[0]
        if (d.t.sursa === 'nou') {
          setBusy(false)
          return onError('Calcul nou în ofertă: disponibil după actualizarea bazei de date. Alegeți acum „Din calcul salvat” (un calcul din Execuție → Probe presiune). Oferta NU a fost salvată.')
        }
        const calcId = d.t.calc_id
        if (!calcId) { setBusy(false); return onError('Selectează sau creează un calcul de probă') }
        const payload = { calc_id: Number(calcId), ...antet, created_by: profile?.id||null }
        let error
        if (isNew) { ({ error } = await supabase.from('probe_oferte').insert(payload)) }
        else { ({ error } = await supabase.from('probe_oferte').update(payload).eq('id', oferta.id)) }
        if (error) {
          setBusy(false)
          if (lipsaColoaneContact(error)) { setContactStare('nu'); return onError('Datele de contact vor putea fi salvate după actualizarea bazei de date. Oferta NU a fost salvată: apăsați din nou Salvează.') }
          return onError('Eroare: ' + error.message)
        }
      }

      // 4. Dacă oferta tocmai a devenit câștigată/acceptată → notifică Achiziții
      const eraCastigata = ['castigata','acceptata'].includes(oferta.status)
      const esteCastigata = ['castigata','acceptata'].includes(f.status)
      if (esteCastigata && !eraCastigata) await notificaAchizitii(nr, f.client.trim())

      setBusy(false)
      onSaved()
    } catch(e) { setBusy(false); onError('Eroare: ' + e.message) }
  }

  const calc = derivate[0]?.calc || null
  const exportOk = derivate.length > 0 && derivate.every(d => d.calc) && !problemaTrons
  const exportData = () => ({
    ...f, calc, totalFaraTva, tva, totalCuTva, discountProba, nr_oferta: f.nr_oferta||'PP-DRAFT', intocmit: profile?.name||'',
    // TKT-2026-0349: tronsoanele (un singur tronson = exportul de azi, neschimbat)
    tronsoane: derivate.map(d => ({ calc: d.calc, eticheta: (d.t.eticheta || '').trim() })),
    defalcare: agregat ? defalcareProba(agregat, f.proba_lei) : null,
  })
  // TKT-2026-0328: exportul cere calculul probei; fără el butoanele erau doar estompate, fără nicio explicație
  const motivFaraCalc = exportOk ? null
    : problemaTrons ? problemaTrons
    : derivate.map((d, i) => {
        if (d.calc) return null
        const pre = multi ? `Tronsonul ${i + 1}: ` : ''
        return d.t.sursa === 'salvat' ? pre + 'Alege un calcul salvat ca să poți exporta.'
          : `${pre}Completează calculul ca să poți exporta: ${d.lipsa.join(', ')}.`
      }).filter(Boolean).join(' ') || 'Adaugă un tronson ca să poți exporta.'

  const handleExcel = async () => { setExporting(true); try { await generateOfertaExcel(exportData()) } catch(e){ onError('Eroare Excel: '+e.message) } setExporting(false) }
  const handlePDF = async () => { setExporting(true); try { await generateOfertaPDF(exportData()) } catch(e){ onError('Eroare PDF: '+e.message) } setExporting(false) }

  // ─── un tronson în fereastră (pentru un singur tronson: exact blocurile de azi) ───
  const randTronson = (d, i) => {
    const t = d.t, ci = t.ci, cheie = t.cheie
    const alteIds = tronsoane.filter(x => x.cheie !== cheie && x.sursa === 'salvat' && x.calc_id).map(x => String(x.calc_id))
    const pretRand = multi && agregat ? agregat.randuri[i] : null
    return (
      <div key={cheie} style={multi ? { border:`1px solid ${G.border}`, borderRadius:10, padding:'10px 12px 2px', marginBottom:12 } : undefined}>
        {multi && (
          <div style={{display:'flex', alignItems:'center', gap:8, marginBottom:10}}>
            <span style={{fontSize:12, fontWeight:800, color:G.ofertare, whiteSpace:'nowrap'}}>Tronson {i + 1}</span>
            <input value={t.eticheta} onChange={e=>setTrons(cheie, () => ({ eticheta: e.target.value }))} maxLength={ETICHETA_MAX}
              placeholder='denumire (opțional), ex: 10″ Domnești' style={{...S.input, padding:'5px 10px', fontSize:12}} />
            {pretRand && <span style={{fontSize:11, color:G.muted, whiteSpace:'nowrap'}}>probă {fmtLei(pretRand.proba_lei)} lei</span>}
            <button onClick={()=>scoateTronson(cheie)} title="Scoate tronsonul din ofertă" style={{background:'none', border:'none', color:G.red, cursor:'pointer', fontSize:16}}>✕</button>
          </div>
        )}

        {/* Sursă calcul: Calcul nou (inline, fără proiect) vs Din calcul salvat */}
        {!t.blocat && (
          <div style={{display:'inline-flex', background:G.bg, borderRadius:8, padding:3, gap:3, marginBottom:14, border:`1px solid ${G.border}`}}>
            {[{k:'nou',l:'🧮 Calcul nou'},{k:'salvat',l:'📋 Din calcul salvat'}].map(s=>(
              <button key={s.k} onClick={()=>setTrons(cheie, () => ({ sursa: s.k }))} style={{padding:'7px 16px', border:'none', borderRadius:6, cursor:'pointer', fontSize:12, fontWeight:700, background: t.sursa===s.k?G.ofertare:'transparent', color: t.sursa===s.k?'#0D1117':G.muted}}>{s.l}</button>
            ))}
          </div>
        )}

        {/* CALCUL NOU INLINE (fără proiect — fază comercială) */}
        {t.sursa === 'nou' && (
          <div style={{background:G.bg, borderRadius:10, padding:'16px 18px', marginBottom:14}}>
            <div style={{display:'inline-flex', background:G.surface, borderRadius:8, padding:3, gap:3, marginBottom:12, border:`1px solid ${G.border}`}}>
              {[{k:'aer',l:'💨 Pneumatic'},{k:'apa',l:'💧 Hidraulic'}].map(x=>(
                <button key={x.k} onClick={()=>setTrons(cheie, tt => ({ ci: { ...tt.ci, tipFluid: x.k, configId: '' } }))} style={{padding:'6px 14px', border:'none', borderRadius:6, cursor:'pointer', fontSize:12, fontWeight:700, background: ci.tipFluid===x.k?G.ofertare:'transparent', color: ci.tipFluid===x.k?'#0D1117':G.muted}}>{x.l}</button>
              ))}
            </div>
            <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:10}}>
              <div><label style={S.lbl}>Diametru (DN)</label>
                <select value={ci.dnId} onChange={e=>setCiK(cheie,'dnId',e.target.value)} style={S.input}>
                  <option value="">— DN —</option>
                  {diametre.map(dd=><option key={dd.id} value={dd.id}>{etichetaDiametru(dd, fmtLei)}</option>)}
                </select>
                {/* TKT-2026-0348: echivalentul în țoli e în listă (10″ = Ø273,1 mm, 12″ = Ø323,9 mm) */}
                <div style={{fontSize:10, color:G.dim, marginTop:3}}>Țeavă în țoli: 10″ = Ø273,1 mm · 12″ = Ø323,9 mm (căutați după țoli în listă)</div></div>
              <div><label style={S.lbl}>Configurație (≥ presiune)</label>
                <select value={ci.configId} onChange={e=>setCiK(cheie,'configId',e.target.value)} style={S.input}>
                  <option value="">— config —</option>
                  {d.cfgFiltrate.map(c=><option key={c.id} value={c.id}>{c.denumire} · {fmtLei(c.presiune_max_bar)} bar max</option>)}
                </select></div>
              <div><label style={S.lbl}>Lungime (m)</label><input type="number" value={ci.lungime} onChange={e=>setCiK(cheie,'lungime',e.target.value)} style={S.input} placeholder="ex: 1000" /></div>
              <div><label style={S.lbl}>Presiune probă (bar)</label><input type="number" value={ci.presiune} onChange={e=>setTrons(cheie, tt => ({ ci: { ...tt.ci, presiune: e.target.value, configId: '' } }))} style={S.input} placeholder="ex: 10" /></div>
            </div>
            {d.rez ? (
              <div style={{display:'flex', gap:16, flexWrap:'wrap', alignItems:'center', fontSize:12, color:G.muted, paddingTop:6, borderTop:`1px solid ${G.border}`}}>
                <span>Volum: <strong style={{color:G.blue}}>{fmtLei(d.rez.v_conducta_mc)} mc</strong></span>
                <span>Durată: <strong style={{color:G.text}}>{fmtH(d.rez.durata_total_h)}</strong></span>
                <span>Consum: <strong style={{color:G.orange}}>{fmtLei(d.rez.consum_motorina_l)} L</strong></span>
                <div style={{flex:1}} />
                <button onClick={prefill} style={{...S.btnS, padding:'5px 12px', fontSize:11}}>↓ Pre-completează costuri</button>
              </div>
            ) : (
              <div style={{fontSize:11, color:G.dim, paddingTop:6}}>Completează DN, lungime, presiune și configurație pentru calcul instant.</div>
            )}
            <div style={{fontSize:10, color:G.dim, marginTop:8}}>💡 Calcul pentru ofertă — nu necesită proiect. Se salvează automat la salvarea ofertei.</div>
          </div>
        )}

        {/* DIN CALCUL SALVAT */}
        {t.sursa === 'salvat' && t.blocat && (
          <div style={{marginBottom:14}}>
            <label style={S.lbl}>Calcul de probă</label>
            <div style={{...S.input, opacity:.8}}>
              {d.calc ? <>#{t.calc_id} · {d.calc.tip_fluid==='apa'?'💧':'💨'} {d.calc.probe_diametre?.dn_label||'?'} · {fmtLei(d.calc.lungime_m)}m · {fmtLei(d.calc.presiune_bar)}bar · {d.calc.executie_proiecte?.cod_intern||d.calc.executie_proiecte?.nume||'fără proiect'}</>
                : <>#{t.calc_id} · <span style={{color:G.orange}}>calculul nu s-a putut încărca</span></>}
            </div>
          </div>
        )}
        {t.sursa === 'salvat' && !t.blocat && (
          <div style={{marginBottom:14}}>
            <label style={S.lbl}>Calcul de probă existent</label>
            <select value={t.calc_id} onChange={e=>onSelectCalc(cheie, e.target.value)} style={S.input}>
              <option value="">— alege calculul —</option>
              {calcule.filter(c => !alteIds.includes(String(c.id))).map(c => (
                <option key={c.id} value={c.id}>
                  #{c.id} · {c.tip_fluid==='apa'?'💧':'💨'} {c.probe_diametre?.dn_label||'?'} · {fmtLei(c.lungime_m)}m · {fmtLei(c.presiune_bar)}bar · {c.executie_proiecte?.cod_intern||c.executie_proiecte?.nume||'fără proiect'}
                </option>
              ))}
            </select>
          </div>
        )}

        {t.sursa === 'salvat' && d.calc && (
          <div style={{background:G.bg, borderRadius:8, padding:'10px 14px', marginBottom:14, fontSize:12, color:G.muted, display:'flex', gap:18, flexWrap:'wrap'}}>
            <span>Durată totală: <strong style={{color:G.text}}>{fmtH(d.calc.durata_total_h)}</strong></span>
            <span>Consum: <strong style={{color:G.orange}}>{fmtLei(d.calc.consum_motorina_l)} L</strong></span>
            <span>Config: <strong style={{color:G.text}}>{d.calc.probe_configuratii?.denumire||'—'}</strong></span>
          </div>
        )}
      </div>
    )
  }

  return (
    <div onClick={onClose} style={{position:'fixed', inset:0, background:'rgba(0,0,0,.6)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:10000, padding:20}}>
      <div onClick={e=>e.stopPropagation()} style={{background:G.surface, border:`1px solid ${G.border}`, borderRadius:12, padding:24, width:'100%', maxWidth:680, maxHeight:'92vh', overflowY:'auto'}}>
        <div style={{display:'flex', alignItems:'center', gap:10, marginBottom:18}}>
          <h3 style={{margin:0, fontSize:17, color:G.text}}>{isNew?'➕ Ofertă nouă':`🔬 ${f.nr_oferta}`}</h3>
          <div style={{flex:1}} />
          <button onClick={onClose} style={{background:'none', border:'none', color:G.muted, fontSize:22, cursor:'pointer'}}>×</button>
        </div>

        {problemaTrons && <div style={{padding:'8px 12px', marginBottom:12, borderRadius:8, background:G.red+'18', color:G.red, fontSize:12}}>⚠️ {problemaTrons}</div>}

        {/* TKT-2026-0349: tronsoanele ofertei */}
        {derivate.map(randTronson)}
        <div style={{display:'flex', alignItems:'center', gap:10, marginBottom:14, flexWrap:'wrap'}}>
          <button onClick={adaugaTronson} disabled={!potAdauga}
            style={{...S.btnS, padding:'6px 14px', fontSize:12, opacity: potAdauga ? 1 : .5, cursor: potAdauga ? 'pointer' : 'not-allowed'}}>＋ Tronson</button>
          <span style={{fontSize:11, color:G.dim}}>
            {stareTrons === 'nu' ? 'Mai multe tronsoane pe o ofertă: disponibil după actualizarea bazei de date.'
              : stareTrons === 'eroare' ? 'Nu s-a putut verifica dacă oferta poate avea mai multe tronsoane. Redeschideți oferta.'
              : tronsoane.length >= MAX_TRONSOANE ? `Maximum ${MAX_TRONSOANE} tronsoane pe o ofertă.`
              : multi ? 'Transportul, stat la dispoziție și pistonarea / uscarea / calibrarea se pun o dată pe ofertă; proba, pe fiecare tronson.'
              : 'Probă pe mai multe tronsoane cu setări diferite (ex. 10″ la 36 bar + 12″ la 48 bar).'}
          </span>
        </div>

        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:14}}>
          <div><label style={S.lbl}>Client</label><input value={f.client} onChange={e=>setK('client',e.target.value)} style={S.input} placeholder="ex: Habau" /></div>
          <div><label style={S.lbl}>Localitate</label><input value={f.localitate} onChange={e=>setK('localitate',e.target.value)} style={S.input} /></div>
          <div><label style={S.lbl}>Distanță (km)</label><input type="number" value={f.distanta_km} onChange={e=>setK('distanta_km',e.target.value)} style={S.input} /></div>
          <div><label style={S.lbl}>Data ofertei</label><input type="date" value={f.data_oferta} onChange={e=>setK('data_oferta',e.target.value)} style={S.input} /></div>
        </div>

        {/* TKT-2026-0374: persoana de contact la beneficiar — apare în Excel / PDF doar dacă e completată */}
        {(() => {
          const activ = contactStare === 'da'
          const avert = { client_contact_telefon: avertismentTelefon(f.client_contact_telefon), client_contact_email: avertismentEmail(f.client_contact_email) }
          return (
            <div style={{marginBottom:14}}>
              <div style={{fontSize:12, fontWeight:800, color:G.text, marginBottom:6}}>👤 Contact la beneficiar <span style={{fontWeight:400, color:G.dim}}>(opțional)</span></div>
              {contactStare === 'nu' && <div style={{fontSize:11, color:G.muted, marginBottom:6}}>Disponibil după actualizarea bazei de date.</div>}
              {contactStare === 'eroare' && <div style={{fontSize:11, color:G.red, marginBottom:6}}>Nu s-a putut verifica dacă datele de contact sunt disponibile. Redeschideți oferta.</div>}
              <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:10}}>
                {[['client_contact_nume', 'text', 'ex: Popescu Ion'], ['client_contact_telefon', 'tel', 'ex: 0722 123 456'], ['client_contact_email', 'email', 'ex: nume@firma.ro']].map(([k, tip, ph]) => (
                  <div key={k}><label style={S.lbl}>{ETICHETE_CONTACT[k]}</label>
                    <input type={tip} value={f[k]} onChange={e=>setK(k, e.target.value)} disabled={!activ} maxLength={CONTACT_MAX[k]}
                      style={{...S.input, opacity: activ ? 1 : .5}} placeholder={activ ? ph : ''} />
                    {activ && avert[k] && <div style={{fontSize:10, color:G.orange, marginTop:3}}>{avert[k]}</div>}
                  </div>
                ))}
              </div>
            </div>
          )
        })()}

        <div style={{display:'flex', alignItems:'center', gap:8, marginBottom:8}}>
          <div style={{fontSize:12, fontWeight:800, color:G.text}}>💰 Costuri (lei, fără TVA)</div>
          <div style={{flex:1}} />
          {(() => {
            const cat = multi ? agregat?.categorie_transport : derivate[0]?.categorie
            const t = cat ? tarifTransport(cat) : null
            if (!t) return null
            return (
              <span style={{fontSize:11, color:G.muted}}>
                🚚 {cat} ({t.denumire}): <strong style={{color:G.ofertare}}>{fmtLei(t.tarif_lei_km)} lei/km</strong>{t.dus_intors?' ×2 dus-întors':''}
                {f.distanta_km ? <span> → <strong style={{color:G.green}}>{fmtLei(calcTransport(cat, f.distanta_km))} lei</strong></span> : ''}
                {multi && <span style={{color:G.dim}}> · o dată, categoria cea mai scumpă dintre tronsoane</span>}
              </span>
            )
          })()}
          {multi && <button onClick={prefill} style={{...S.btnS, padding:'4px 10px', fontSize:11}}>↓ Pre-completează din tronsoane</button>}
          <button onClick={()=>setShowTarife(true)} style={{...S.btnS, padding:'4px 10px', fontSize:11}}>⚙️ Tarife</button>
        </div>
        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:14}}>
          {/* Transport (fără checkbox) */}
          <div><label style={S.lbl}>🚚 Transport</label>
            <input type="number" value={f.transport_lei} onChange={e=>setK('transport_lei',e.target.value)} style={{...S.input, color:G.blue}} /></div>
          {/* Stat dispoziție */}
          <div><label style={S.lbl}>⏸️ Stat dispoziție</label>
            <input type="number" value={f.stat_dispozitie_lei} onChange={e=>setK('stat_dispozitie_lei',e.target.value)} style={{...S.input, color:G.blue}} /></div>

          {/* Pistonare / Uscare / Calibrare — cu checkbox include/exclude */}
          {[['pistonare','🔧 Pistonare'],['uscare','💨 Uscare'],['calibrare','🎯 Calibrare']].map(([base,lbl])=>{
            const incK = 'inc_'+base, valK = base+'_lei', on = f[incK]
            return (
              <div key={base}>
                <label style={{...S.lbl, display:'flex', alignItems:'center', gap:6, cursor:'pointer'}}>
                  <input type="checkbox" checked={on} onChange={e=>setK(incK, e.target.checked)} style={{margin:0}} />
                  {lbl} {!on && <span style={{color:G.dim, fontWeight:400, textTransform:'none'}}>(exclus)</span>}
                </label>
                <input type="number" value={f[valK]} onChange={e=>setK(valK,e.target.value)} disabled={!on}
                  style={{...S.input, color: on?G.blue:G.dim, opacity: on?1:0.45}} />
              </div>
            )
          })}

          {/* Probă presiune + discount */}
          <div style={{gridColumn:'1 / -1'}}>
            {pretPropusActiv?.aplicabil && (
              <div style={{display:'flex', alignItems:'center', justifyContent:'space-between', gap:10, flexWrap:'wrap',
                background: pretPropusActiv.sub_prag ? G.orange+'18' : G.green+'14',
                border:`1px solid ${pretPropusActiv.sub_prag ? G.orange : G.green}55`, borderRadius:8, padding:'8px 12px', marginBottom:8}}>
                <div style={{display:'flex', flexDirection:'column', gap:2}}>
                  <span style={{fontSize:12, fontWeight:700, color: pretPropusActiv.sub_prag ? G.orange : G.green}}>
                    💡 Preț propus spre ofertare: {fmtLei(pretPropusActiv.valoare)} lei
                  </span>
                  {pretPropusActiv.multi ? (
                    <span style={{fontSize:10, color:G.dim}}>
                      probele pe tronsoane: {pretPropusActiv.randuri.map((r, i) => `T${i + 1} ${fmtLei(r.proba_lei)}`).join(' + ')} = {fmtLei(pretPropusActiv.suma)} lei
                      {pretPropusActiv.sub_prag && ` · ⚠️ totalul sub prag, ridicat la ${fmtLei(PRAG_MINIM_PROBA_LEI)} lei`}
                    </span>
                  ) : (
                    <span style={{fontSize:10, color:G.dim}}>
                      referință LMF {fmtLei(pretPropusActiv.pret_referinta)} lei
                      {pretPropusActiv.spor>0 && ` · spor +${pretPropusActiv.spor}% → ${fmtLei(pretPropusActiv.pret_cu_spor)} lei`}
                      {pretPropusActiv.sub_prag && ` · ⚠️ sub prag, ridicat la ${fmtLei(PRAG_MINIM_PROBA_LEI)} lei`}
                    </span>
                  )}
                </div>
                <button onClick={folosestePretPropus} style={{padding:'6px 14px', borderRadius:6, border:'none', cursor:'pointer',
                  background: pretPropusActiv.sub_prag ? G.orange : G.green, color:'#fff', fontWeight:700, fontSize:12, whiteSpace:'nowrap'}}>
                  ↧ folosește
                </button>
              </div>
            )}
            <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:12}}>
              <div><label style={S.lbl}>🧪 Probă presiune{multi ? ' (toate tronsoanele)' : ''}</label>
                <input type="number" value={f.proba_lei} onChange={e=>setK('proba_lei',e.target.value)} style={{...S.input, color:G.blue}} /></div>
              <div><label style={S.lbl}>🏷️ Discount probă (%)</label>
                <input type="number" value={f.discount_pct} onChange={e=>setK('discount_pct',e.target.value)} style={{...S.input, color:G.orange}} placeholder="0" />
                {discountProba>0 && <div style={{fontSize:10, color:G.orange, marginTop:3}}>−{fmtLei(discountProba)} lei din probă</div>}
              </div>
            </div>
          </div>

          {/* Extra */}
          <div><label style={S.lbl}>➕ Extra</label>
            <input type="number" value={f.extra_lei} onChange={e=>setK('extra_lei',e.target.value)} style={{...S.input, color:G.blue}} /></div>
        </div>

        <div style={{background:G.bg, borderRadius:8, padding:'12px 16px', marginBottom:14, display:'flex', flexDirection:'column', gap:6}}>
          {discountProba>0 && (
            <div style={{display:'flex', justifyContent:'space-between', fontSize:12}}><span style={{color:G.orange}}>🏷️ Discount probă {fmtLei(f.discount_pct)}%</span><strong style={{color:G.orange, fontFamily:'monospace'}}>−{fmtLei(discountProba)} lei</strong></div>
          )}
          <div style={{display:'flex', justifyContent:'space-between', fontSize:13}}><span style={{color:G.muted}}>Total fără TVA</span><strong style={{color:G.text, fontFamily:'monospace'}}>{fmtLei(totalFaraTva)} lei</strong></div>
          <div style={{display:'flex', justifyContent:'space-between', fontSize:13}}><span style={{color:G.muted}}>TVA {TVA_OFERTA}%</span><strong style={{color:G.yellow, fontFamily:'monospace'}}>{fmtLei(tva)} lei</strong></div>
          <div style={{height:1, background:G.border, margin:'2px 0'}} />
          <div style={{display:'flex', justifyContent:'space-between', fontSize:15}}><span style={{fontWeight:800}}>TOTAL CU TVA</span><strong style={{color:G.green, fontFamily:'monospace', fontWeight:800}}>{fmtLei(totalCuTva)} lei</strong></div>
        </div>

        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginBottom:14}}>
          <div><label style={S.lbl}>Status</label>
            <select value={f.status} onChange={e=>setK('status',e.target.value)} style={S.input}>
              {Object.entries(OFERTA_STATUS).map(([k,v])=><option key={k} value={k}>{v.icon} {v.label}</option>)}
            </select></div>
          <div><label style={S.lbl}>Observații</label><input value={f.observatii} onChange={e=>setK('observatii',e.target.value)} style={S.input} /></div>
        </div>

        <div style={{display:'flex', gap:8, marginBottom: motivFaraCalc ? 6 : 14, flexWrap:'wrap'}}>
          <button onClick={handleExcel} disabled={!exportOk||exporting} title={motivFaraCalc||''} style={{...S.btnS, opacity:(!exportOk||exporting)?0.5:1, flex:1, cursor:(!exportOk||exporting)?'not-allowed':'pointer'}}>📥 Export Excel</button>
          <button onClick={handlePDF} disabled={!exportOk||exporting} title={motivFaraCalc||''} style={{...S.btnS, opacity:(!exportOk||exporting)?0.5:1, flex:1, cursor:(!exportOk||exporting)?'not-allowed':'pointer'}}>📄 Export PDF</button>
        </div>
        {motivFaraCalc && <div style={{fontSize:11.5, color:G.orange, marginBottom:14}}>⚠️ {motivFaraCalc}</div>}

        {necunoscut && <div style={{fontSize:11.5, color:G.orange, marginBottom:10}}>⚠️ Rezultatul salvării nu se cunoaște: închideți fereastra și verificați lista ofertelor.</div>}
        {conflict && (
          <div role="alert" style={{display:'flex', alignItems:'center', gap:10, padding:'8px 12px', marginBottom:10, borderRadius:8, background:G.red+'18', color:G.red, fontSize:12}}>
            <span style={{flex:1}}>⚠️ {MESAJ_CONFLICT}</span>
            {onReincarca && <button onClick={onReincarca} style={{...S.btnS, padding:'5px 12px', fontSize:12, whiteSpace:'nowrap'}}>↻ Reîncarcă oferta</button>}
          </div>
        )}
        <div style={{display:'flex', gap:10}}>
          <button onClick={onClose} style={{...S.btnS, flex:1}}>Anulează</button>
          <button onClick={save} disabled={busy||necunoscut||conflict} style={{...S.btnP, flex:2, opacity:(busy||necunoscut||conflict)?0.6:1}}>{busy?'Se salvează...':'💾 Salvează ofertă'}</button>
        </div>

        {showTarife && (
          <TarifeTransportModal tarife={transportTarife}
            onClose={()=>setShowTarife(false)}
            onSaved={(noi)=>{ setTransportTarife(noi); setShowTarife(false) }} />
        )}
      </div>
    </div>
  )
}

// ════════════════════════════════════════════════════════════════
// MODAL TARIFE TRANSPORT (editabil din UI)
// ════════════════════════════════════════════════════════════════
function TarifeTransportModal({ tarife, onClose, onSaved }) {
  const [rows, setRows] = useState(tarife.map(t => ({...t})))
  const [saving, setSaving] = useState(false)
  const setVal = (cat, k, v) => setRows(rs => rs.map(r => r.categorie===cat ? {...r,[k]:v} : r))

  const save = async () => {
    setSaving(true)
    for (const r of rows) {
      await supabase.from('probe_transport_tarife').update({
        tarif_lei_km: Number(r.tarif_lei_km)||0, dus_intors: !!r.dus_intors, denumire: r.denumire, updated_at: new Date().toISOString(),
      }).eq('categorie', r.categorie)
    }
    setSaving(false)
    onSaved(rows)
  }

  return (
    <div onClick={onClose} style={{position:'fixed', inset:0, background:'rgba(0,0,0,.7)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:10002, padding:20}}>
      <div onClick={e=>e.stopPropagation()} style={{background:G.surface, border:`1px solid ${G.border}`, borderRadius:12, padding:24, width:'100%', maxWidth:460}}>
        <h3 style={{margin:'0 0 4px', fontSize:16, color:G.text}}>⚙️ Tarife transport</h3>
        <div style={{fontSize:11, color:G.muted, marginBottom:16}}>lei/km · categoria se setează pe fiecare configurație de utilaj</div>
        <div style={{display:'flex', flexDirection:'column', gap:14}}>
          {rows.map(r => (
            <div key={r.categorie} style={{background:G.bg, borderRadius:8, padding:'12px 14px'}}>
              <div style={{display:'flex', alignItems:'center', gap:10, marginBottom:10}}>
                <span style={{background:G.ofertare+'22', color:G.ofertare, borderRadius:6, padding:'3px 10px', fontSize:13, fontWeight:800}}>{r.categorie}</span>
                <input value={r.denumire} onChange={e=>setVal(r.categorie,'denumire',e.target.value)} style={{...S.input, flex:1}} />
              </div>
              <div style={{display:'grid', gridTemplateColumns:'1fr auto', gap:12, alignItems:'end'}}>
                <div><label style={S.lbl}>Tarif (lei/km)</label>
                  <input type="number" value={r.tarif_lei_km} onChange={e=>setVal(r.categorie,'tarif_lei_km',e.target.value)} style={{...S.input, color:G.blue}} /></div>
                <label style={{display:'flex', alignItems:'center', gap:6, fontSize:12, color:G.muted, paddingBottom:9, cursor:'pointer'}}>
                  <input type="checkbox" checked={!!r.dus_intors} onChange={e=>setVal(r.categorie,'dus_intors',e.target.checked)} /> dus-întors (×2)
                </label>
              </div>
            </div>
          ))}
        </div>
        <div style={{display:'flex', gap:10, marginTop:18}}>
          <button onClick={onClose} style={{...S.btnS, flex:1}}>Anulează</button>
          <button onClick={save} disabled={saving} style={{...S.btnP, flex:1, opacity:saving?0.6:1}}>{saving?'...':'💾 Salvează tarife'}</button>
        </div>
      </div>
    </div>
  )
}

// ════════════════════════════════════════════════════════════════
// EXPORT EXCEL — xlsx-js-style
// ════════════════════════════════════════════════════════════════
export async function generateOfertaExcel(d) {
  const XLSX = await import('xlsx-js-style')
  const calc = d.calc || {}
  const dn = calc.probe_diametre?.dn_label || '—'
  const cfg = calc.probe_configuratii?.denumire || '—'

  const bBold = { font:{ bold:true } }
  const bHdr = { font:{ bold:true, color:{rgb:'FFFFFF'} }, fill:{ fgColor:{rgb:'3B6D11'} }, alignment:{horizontal:'center'} }
  const bNum = { alignment:{horizontal:'right'}, numFmt:'#,##0.00' }
  const bEdit = { font:{ color:{rgb:'1F6FEB'} }, alignment:{horizontal:'right'}, numFmt:'#,##0.00' }
  const bTotal = { font:{ bold:true, color:{rgb:'FFFFFF'} }, fill:{ fgColor:{rgb:'238636'} }, alignment:{horizontal:'right'}, numFmt:'#,##0.00' }
  // TKT-2026-0349: mai multe tronsoane → foaia cu tabelul tronsoanelor; un tronson = exact foaia de azi (mai jos, neschimbată)
  if ((d.tronsoane?.length || 0) > 1) return scrieExcelTronsoane(XLSX, d, { bBold, bHdr, bNum, bEdit, bTotal })

  const rows = [
    [{v:'GAZPET INSTAL SRL', s:{font:{bold:true,sz:16}}}],
    [{v:'Ofertă prestări servicii — Probe de presiune', s:{font:{bold:true,sz:12}}}],
    [{v:`Nr. ${d.nr_oferta}   ·   Data: ${d.data_oferta}`, s:{font:{italic:true}}}],
    [],
    [{v:'Client', s:bBold}, {v:d.client||'—'}],
    // TKT-2026-0374: contactul la beneficiar, doar rândurile completate
    ...randuriContactExport(d).map(([l, v]) => [{v:l, s:bBold}, {v}]),
    [{v:'Localitate', s:bBold}, {v:d.localitate||'—'}],
    [{v:'Distanță (km)', s:bBold}, {v:d.distanta_km||'—'}],
    [],
    [{v:'PARAMETRI TEHNICI', s:bHdr}, {v:'', s:bHdr}],
    [{v:'Tip fluid'}, {v:calc.tip_fluid==='apa'?'Hidraulic (apă)':'Pneumatic (aer)'}],
    [{v:'Diametru'}, {v:dn}],
    [{v:'Lungime (m)'}, {v:Number(calc.lungime_m)||0, s:bNum}],
    [{v:'Presiune (bar)'}, {v:Number(calc.presiune_bar)||0, s:bNum}],
    [{v:'Durată totală (h)'}, {v:Number(calc.durata_total_h)||0, s:bNum}],
    [{v:'Configurație'}, {v:cfg}],
    [],
    [{v:'DETALIERE COSTURI', s:bHdr}, {v:'Valoare (lei)', s:bHdr}],
    [{v:'Transport'}, {v:Number(d.transport_lei)||0, s:bEdit}],
    ...(d.inc_pistonare ? [[{v:'Pistonare'}, {v:Number(d.pistonare_lei)||0, s:bNum}]] : []),
    ...(d.inc_uscare    ? [[{v:'Uscare'}, {v:Number(d.uscare_lei)||0, s:bNum}]] : []),
    ...(d.inc_calibrare ? [[{v:'Calibrare'}, {v:Number(d.calibrare_lei)||0, s:bNum}]] : []),
    [{v:'Probă presiune'}, {v:Number(d.proba_lei)||0, s:bNum}],
    ...(d.discountProba>0 ? [[{v:`Discount probă ${Number(d.discount_pct)||0}%`, s:{font:{color:{rgb:'C2410C'}}}}, {v:-d.discountProba, s:{...bNum,font:{color:{rgb:'C2410C'}}}}]] : []),
    [{v:'Stat dispoziție'}, {v:Number(d.stat_dispozitie_lei)||0, s:bEdit}],
    [{v:'Extra'}, {v:Number(d.extra_lei)||0, s:bEdit}],
    [{v:'Total fără TVA', s:bBold}, {v:d.totalFaraTva, s:{...bNum,font:{bold:true}}}],
    [{v:`TVA ${TVA_OFERTA}%`, s:bBold}, {v:d.tva, s:bNum}],
    [{v:'TOTAL CU TVA', s:{font:{bold:true}}}, {v:d.totalCuTva, s:bTotal}],
  ]

  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = [{wch:28},{wch:22}]
  // antetele de secțiune se îmbină pe poziția lor reală (rândurile de contact sunt opționale, deci indicii nu mai sunt ficși)
  ws['!merges'] = ['PARAMETRI TEHNICI', 'DETALIERE COSTURI'].map(t => rows.findIndex(r => r[0]?.v === t)).filter(r => r >= 0)
    .map(r => ({s:{r,c:0},e:{r,c:1}}))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Ofertă')
  const clientClean = (d.client||'CLIENT').replace(/[^a-zA-Z0-9]/g,'').toUpperCase().slice(0,12)
  const dataClean = (d.data_oferta||'').replace(/-/g,'')
  XLSX.writeFile(wb, `Oferta_${d.nr_oferta}_${clientClean}_${dataClean}.xlsx`)
}

// ─── TKT-2026-0349: oferta pe mai multe tronsoane (Excel) ───
const etichetaTronson = (t, i) => `Tronson ${i + 1}${t?.eticheta ? ' — ' + t.eticheta : ''}`
// rândurile probei în detalierea costurilor: pe tronsoane DOAR dacă se adună la ban cu proba ofertei (defalcareProba), altfel un rând
export function randuriProbaTronsoane(d) {
  const def = d.defalcare
  if (!def) return [[`Probă presiune (${d.tronsoane.length} tronsoane)`, Number(d.proba_lei) || 0]]
  return [
    ...def.randuri.map((v, i) => [`Probă presiune — ${etichetaTronson(d.tronsoane[i], i)}`, v]),
    ...(def.ajustare_prag > 0 ? [['Ajustare la prag minim probă (pe total)', def.ajustare_prag]] : []),
  ]
}
function scrieExcelTronsoane(XLSX, d, { bBold, bHdr, bNum, bEdit, bTotal }) {
  const tr = d.tronsoane
  const cap = ['Nr', 'Tronson', 'Tip fluid', 'Diametru', 'Lungime (m)', 'Presiune (bar)', 'Durată (h)', 'Configurație']
  const sumL = tr.reduce((s, t) => s + (Number(t.calc?.lungime_m) || 0), 0)
  const sumH = tr.reduce((s, t) => s + (Number(t.calc?.durata_total_h) || 0), 0)
  const unaData = ' (o dată pe ofertă)'
  const rows = [
    [{v:'GAZPET INSTAL SRL', s:{font:{bold:true,sz:16}}}],
    [{v:'Ofertă prestări servicii — Probe de presiune', s:{font:{bold:true,sz:12}}}],
    [{v:`Nr. ${d.nr_oferta}   ·   Data: ${d.data_oferta}`, s:{font:{italic:true}}}],
    [],
    [{v:'Client', s:bBold}, {v:d.client||'—'}],
    ...randuriContactExport(d).map(([l, v]) => [{v:l, s:bBold}, {v}]),
    [{v:'Localitate', s:bBold}, {v:d.localitate||'—'}],
    [{v:'Distanță (km)', s:bBold}, {v:d.distanta_km||'—'}],
    [],
    [{v:`TRONSOANE (${tr.length})`, s:bHdr}],
    cap.map(v => ({v, s:bHdr})),
    ...tr.map((t, i) => {
      const c = t.calc || {}
      return [{v:i + 1}, {v:t.eticheta || `Tronson ${i + 1}`}, {v:c.tip_fluid==='apa'?'Hidraulic (apă)':'Pneumatic (aer)'}, {v:c.probe_diametre?.dn_label||'—'},
        {v:Number(c.lungime_m)||0, s:bNum}, {v:Number(c.presiune_bar)||0, s:bNum}, {v:Number(c.durata_total_h)||0, s:bNum}, {v:c.probe_configuratii?.denumire||'—'}]
    }),
    [{v:'Total', s:bBold}, {v:''}, {v:''}, {v:''}, {v:sumL, s:{...bNum,font:{bold:true}}}, {v:''}, {v:sumH, s:{...bNum,font:{bold:true}}}],
    [],
    [{v:'DETALIERE COSTURI', s:bHdr}, {v:'Valoare (lei)', s:bHdr}],
    [{v:'Transport' + unaData}, {v:Number(d.transport_lei)||0, s:bEdit}],
    ...(d.inc_pistonare ? [[{v:'Pistonare' + unaData}, {v:Number(d.pistonare_lei)||0, s:bNum}]] : []),
    ...(d.inc_uscare    ? [[{v:'Uscare' + unaData}, {v:Number(d.uscare_lei)||0, s:bNum}]] : []),
    ...(d.inc_calibrare ? [[{v:'Calibrare' + unaData}, {v:Number(d.calibrare_lei)||0, s:bNum}]] : []),
    ...randuriProbaTronsoane(d).map(([l, v]) => [{v:l}, {v, s:bNum}]),
    ...(d.discountProba>0 ? [[{v:`Discount probă ${Number(d.discount_pct)||0}%`, s:{font:{color:{rgb:'C2410C'}}}}, {v:-d.discountProba, s:{...bNum,font:{color:{rgb:'C2410C'}}}}]] : []),
    [{v:'Stat dispoziție' + unaData}, {v:Number(d.stat_dispozitie_lei)||0, s:bEdit}],
    [{v:'Extra'}, {v:Number(d.extra_lei)||0, s:bEdit}],
    [{v:'Total fără TVA', s:bBold}, {v:d.totalFaraTva, s:{...bNum,font:{bold:true}}}],
    [{v:`TVA ${TVA_OFERTA}%`, s:bBold}, {v:d.tva, s:bNum}],
    [{v:'TOTAL CU TVA', s:{font:{bold:true}}}, {v:d.totalCuTva, s:bTotal}],
  ]
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = [{wch:34},{wch:26},{wch:16},{wch:12},{wch:12},{wch:13},{wch:11},{wch:24}]
  const rTr = rows.findIndex(r => r[0]?.v === `TRONSOANE (${tr.length})`)
  ws['!merges'] = [{s:{r:rTr,c:0},e:{r:rTr,c:cap.length - 1}}]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Ofertă')
  const clientClean = (d.client||'CLIENT').replace(/[^a-zA-Z0-9]/g,'').toUpperCase().slice(0,12)
  const dataClean = (d.data_oferta||'').replace(/-/g,'')
  XLSX.writeFile(wb, `Oferta_${d.nr_oferta}_${clientClean}_${dataClean}.xlsx`)
}

// ════════════════════════════════════════════════════════════════
// EXPORT PDF — html2canvas + jsPDF (A4 portrait)
// ════════════════════════════════════════════════════════════════
// TKT-2026-0374: HTML-ul ofertei separat de randare (testabil fără DOM)
export function buildOfertaProbaHtml(d) {
  // TKT-2026-0349: mai multe tronsoane → tabelul tronsoanelor; un tronson = exact HTML-ul de azi (mai jos, neschimbat)
  if ((d.tronsoane?.length || 0) > 1) return buildOfertaProbaHtmlTronsoane(d)
  const calc = d.calc || {}
  const dn = calc.probe_diametre?.dn_label || '—'
  const cfg = calc.probe_configuratii?.denumire || '—'
  const fluidLbl = calc.tip_fluid==='apa'?'Hidraulic (apă)':'Pneumatic (aer)'

  const row = (l,v) => `<tr><td style="padding:5px 10px;color:#555;border-bottom:1px solid #eee">${l}</td><td style="padding:5px 10px;text-align:right;font-family:monospace;border-bottom:1px solid #eee">${v}</td></tr>`
  const costRow = (l,v) => `<tr><td style="padding:6px 12px;border-bottom:1px solid #eee">${l}</td><td style="padding:6px 12px;text-align:right;font-family:monospace;border-bottom:1px solid #eee">${fmtLei(v)} lei</td></tr>`

  const html = `
  <div style="width:794px;padding:36px 40px;font-family:Arial,sans-serif;color:#1a1a1a;box-sizing:border-box;background:#fff">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #3B6D11;padding-bottom:14px;margin-bottom:20px">
      <div><div style="font-size:22px;font-weight:bold;color:#3B6D11">GAZPET INSTAL SRL</div>
        <div style="font-size:11px;color:#777">Probe de presiune · prestări servicii</div></div>
      <div style="text-align:right"><div style="font-size:18px;font-weight:bold">OFERTĂ ${d.nr_oferta}</div>
        <div style="font-size:12px;color:#555">Data: ${d.data_oferta}</div></div>
    </div>
    <table style="width:100%;font-size:12px;margin-bottom:16px"><tbody>
      ${row('Client', d.client||'—')}${randuriContactExport(d).map(([l, v]) => row(l, esc(v))).join('')}${row('Localitate', d.localitate||'—')}${row('Distanță', (d.distanta_km||'—')+' km')}
    </tbody></table>
    <div style="font-size:13px;font-weight:bold;color:#3B6D11;margin:6px 0 6px">Parametri tehnici</div>
    <table style="width:100%;font-size:12px;margin-bottom:16px"><tbody>
      ${row('Tip fluid', fluidLbl)}${row('Diametru', dn)}${row('Lungime', fmtLei(calc.lungime_m)+' m')}
      ${row('Presiune probă', fmtLei(calc.presiune_bar)+' bar')}${row('Durată estimată', fmtH(calc.durata_total_h))}${row('Configurație echipament', cfg)}
    </tbody></table>
    <div style="font-size:13px;font-weight:bold;color:#3B6D11;margin:6px 0 6px">Detaliere costuri</div>
    <table style="width:100%;font-size:12px;border:1px solid #eee;margin-bottom:6px"><tbody>
      ${costRow('Transport', d.transport_lei)}
      ${d.inc_pistonare?costRow('Pistonare', d.pistonare_lei):''}${d.inc_uscare?costRow('Uscare', d.uscare_lei):''}${d.inc_calibrare?costRow('Calibrare', d.calibrare_lei):''}
      ${costRow('Probă presiune', d.proba_lei)}
      ${d.discountProba>0?`<tr><td style="padding:6px 12px;border-bottom:1px solid #eee;color:#c2410c">Discount probă ${Number(d.discount_pct)||0}%</td><td style="padding:6px 12px;text-align:right;font-family:monospace;border-bottom:1px solid #eee;color:#c2410c">−${fmtLei(d.discountProba)} lei</td></tr>`:''}
      ${costRow('Stat dispoziție', d.stat_dispozitie_lei)}
      ${Number(d.extra_lei)>0?costRow('Extra', d.extra_lei):''}
    </tbody></table>
    <table style="width:100%;font-size:12px;margin-bottom:18px"><tbody>
      <tr><td style="padding:5px 12px;text-align:right;color:#555">Total fără TVA:</td><td style="padding:5px 12px;text-align:right;font-family:monospace;width:140px">${fmtLei(d.totalFaraTva)} lei</td></tr>
      <tr><td style="padding:5px 12px;text-align:right;color:#555">TVA ${TVA_OFERTA}%:</td><td style="padding:5px 12px;text-align:right;font-family:monospace">${fmtLei(d.tva)} lei</td></tr>
      <tr><td style="padding:8px 12px;text-align:right;font-weight:bold;font-size:14px">TOTAL CU TVA:</td><td style="padding:8px 12px;text-align:right;font-family:monospace;font-weight:bold;font-size:14px;background:#e8f5e0;color:#236d11">${fmtLei(d.totalCuTva)} lei</td></tr>
    </tbody></table>
    <div style="font-size:11px;color:#999;font-style:italic;margin-bottom:24px">Ofertă valabilă 30 zile de la data emiterii. Estimare fără pauze de odihnă oameni/utilaje.</div>
    <div style="display:flex;justify-content:space-between;margin-top:30px">
      <div style="text-align:center;width:45%"><div style="font-size:11px;color:#777;margin-bottom:40px">SE APROBĂ</div><div style="border-top:1px solid #999;padding-top:4px;font-size:12px">Trusu Răzvan — Director</div></div>
      <div style="text-align:center;width:45%"><div style="font-size:11px;color:#777;margin-bottom:40px">ÎNTOCMIT</div><div style="border-top:1px solid #999;padding-top:4px;font-size:12px">${d.intocmit||'—'}</div></div>
    </div>
    <div style="margin-top:20px;font-size:9px;color:#bbb;text-align:right">Generat ${new Date().toLocaleString('ro-RO')}</div>
  </div>`
  return html
}

// TKT-2026-0349: HTML-ul ofertei pe mai multe tronsoane. Textele scrise de utilizatori (client, etichete, localitate) se scapă (esc).
//   Rândurile marcate data-taie sunt locurile unde PDF-ul poate trece pe pagina următoare (nu taie un rând în două).
export function buildOfertaProbaHtmlTronsoane(d) {
  const tr = d.tronsoane
  const td = 'padding:5px 8px;border-bottom:1px solid #eee'
  const tdN = td + ';text-align:right;font-family:monospace'
  const row = (l,v) => `<tr data-taie><td style="padding:5px 10px;color:#555;border-bottom:1px solid #eee">${l}</td><td style="padding:5px 10px;text-align:right;font-family:monospace;border-bottom:1px solid #eee">${v}</td></tr>`
  const costRow = (l,v) => `<tr data-taie><td style="padding:6px 12px;border-bottom:1px solid #eee">${l}</td><td style="padding:6px 12px;text-align:right;font-family:monospace;border-bottom:1px solid #eee">${fmtLei(v)} lei</td></tr>`
  const una = ' <span style="color:#999;font-size:10px">(o dată pe ofertă)</span>'
  const sumL = tr.reduce((s, t) => s + (Number(t.calc?.lungime_m) || 0), 0)
  const sumH = tr.reduce((s, t) => s + (Number(t.calc?.durata_total_h) || 0), 0)
  const randuri = tr.map((t, i) => {
    const c = t.calc || {}
    return `<tr data-taie><td style="${td}">${i + 1}</td><td style="${td}">${esc(t.eticheta || `Tronson ${i + 1}`)}</td>`
      + `<td style="${td}">${c.tip_fluid==='apa'?'Hidraulic (apă)':'Pneumatic (aer)'}</td><td style="${td}">${esc(c.probe_diametre?.dn_label || '—')}</td>`
      + `<td style="${tdN}">${fmtLei(c.lungime_m)}</td><td style="${tdN}">${fmtLei(c.presiune_bar)}</td><td style="${tdN}">${fmtH(c.durata_total_h)}</td>`
      + `<td style="${td}">${esc(c.probe_configuratii?.denumire || '—')}</td></tr>`
  }).join('')
  return `
  <div style="width:794px;padding:36px 40px;font-family:Arial,sans-serif;color:#1a1a1a;box-sizing:border-box;background:#fff">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #3B6D11;padding-bottom:14px;margin-bottom:20px">
      <div><div style="font-size:22px;font-weight:bold;color:#3B6D11">GAZPET INSTAL SRL</div>
        <div style="font-size:11px;color:#777">Probe de presiune · prestări servicii</div></div>
      <div style="text-align:right"><div style="font-size:18px;font-weight:bold">OFERTĂ ${esc(d.nr_oferta)}</div>
        <div style="font-size:12px;color:#555">Data: ${esc(d.data_oferta)}</div></div>
    </div>
    <table style="width:100%;font-size:12px;margin-bottom:16px"><tbody>
      ${row('Client', esc(d.client||'—'))}${randuriContactExport(d).map(([l, v]) => row(l, esc(v))).join('')}${row('Localitate', esc(d.localitate||'—'))}${row('Distanță', esc(d.distanta_km||'—')+' km')}
    </tbody></table>
    <div style="font-size:13px;font-weight:bold;color:#3B6D11;margin:6px 0 6px">Parametri tehnici — ${tr.length} tronsoane</div>
    <table style="width:100%;font-size:11px;margin-bottom:16px;border-collapse:collapse">
      <thead><tr style="background:#f3f7ef;color:#3B6D11">
        <th style="${td};text-align:left">Nr</th><th style="${td};text-align:left">Tronson</th><th style="${td};text-align:left">Tip fluid</th><th style="${td};text-align:left">Diametru</th>
        <th style="${td};text-align:right">Lungime (m)</th><th style="${td};text-align:right">Presiune (bar)</th><th style="${td};text-align:right">Durată</th><th style="${td};text-align:left">Configurație</th>
      </tr></thead>
      <tbody>${randuri}
        <tr data-taie><td style="${td};font-weight:bold" colspan="4">Total</td><td style="${tdN};font-weight:bold">${fmtLei(sumL)}</td><td style="${td}"></td><td style="${tdN};font-weight:bold">${fmtH(sumH)}</td><td style="${td}"></td></tr>
      </tbody></table>
    <div data-taie style="font-size:13px;font-weight:bold;color:#3B6D11;margin:6px 0 6px">Detaliere costuri</div>
    <table style="width:100%;font-size:12px;border:1px solid #eee;margin-bottom:6px"><tbody>
      ${costRow('Transport' + una, d.transport_lei)}
      ${d.inc_pistonare?costRow('Pistonare' + una, d.pistonare_lei):''}${d.inc_uscare?costRow('Uscare' + una, d.uscare_lei):''}${d.inc_calibrare?costRow('Calibrare' + una, d.calibrare_lei):''}
      ${randuriProbaTronsoane(d).map(([l, v]) => costRow(esc(l), v)).join('')}
      ${d.discountProba>0?`<tr data-taie><td style="padding:6px 12px;border-bottom:1px solid #eee;color:#c2410c">Discount probă ${Number(d.discount_pct)||0}%</td><td style="padding:6px 12px;text-align:right;font-family:monospace;border-bottom:1px solid #eee;color:#c2410c">−${fmtLei(d.discountProba)} lei</td></tr>`:''}
      ${costRow('Stat dispoziție' + una, d.stat_dispozitie_lei)}
      ${Number(d.extra_lei)>0?costRow('Extra', d.extra_lei):''}
    </tbody></table>
    <table data-taie style="width:100%;font-size:12px;margin-bottom:18px"><tbody>
      <tr><td style="padding:5px 12px;text-align:right;color:#555">Total fără TVA:</td><td style="padding:5px 12px;text-align:right;font-family:monospace;width:140px">${fmtLei(d.totalFaraTva)} lei</td></tr>
      <tr><td style="padding:5px 12px;text-align:right;color:#555">TVA ${TVA_OFERTA}%:</td><td style="padding:5px 12px;text-align:right;font-family:monospace">${fmtLei(d.tva)} lei</td></tr>
      <tr><td style="padding:8px 12px;text-align:right;font-weight:bold;font-size:14px">TOTAL CU TVA:</td><td style="padding:8px 12px;text-align:right;font-family:monospace;font-weight:bold;font-size:14px;background:#e8f5e0;color:#236d11">${fmtLei(d.totalCuTva)} lei</td></tr>
    </tbody></table>
    <div data-taie style="font-size:11px;color:#999;font-style:italic;margin-bottom:24px">Ofertă valabilă 30 zile de la data emiterii. Estimare fără pauze de odihnă oameni/utilaje.</div>
    <div data-taie style="display:flex;justify-content:space-between;margin-top:30px">
      <div style="text-align:center;width:45%"><div style="font-size:11px;color:#777;margin-bottom:40px">SE APROBĂ</div><div style="border-top:1px solid #999;padding-top:4px;font-size:12px">Trusu Răzvan — Director</div></div>
      <div style="text-align:center;width:45%"><div style="font-size:11px;color:#777;margin-bottom:40px">ÎNTOCMIT</div><div style="border-top:1px solid #999;padding-top:4px;font-size:12px">${esc(d.intocmit||'—')}</div></div>
    </div>
    <div data-taie style="margin-top:20px;font-size:9px;color:#bbb;text-align:right">Generat ${new Date().toLocaleString('ro-RO')}</div>
  </div>`
}

// TKT-2026-0349: tăieturile paginilor A4 (în pixeli de canvas) — cel mai jos loc permis (marginea de sus a unui rând data-taie) care încape pe
//   pagină; fără loc permis, tăietura cade la înălțimea paginii (un rând mai înalt decât o pagină). Pură, testată.
export function taieturiPagini(inaltime, pagina, locuri) {
  const out = []
  const sortate = [...new Set(locuri.map(Math.round))].filter(y => y > 0 && y < inaltime).sort((a, b) => a - b)
  let start = 0
  while (inaltime - start > pagina) {
    let taie = 0
    for (const y of sortate) if (y > start && y <= start + pagina) taie = y
    if (!taie) taie = start + pagina
    out.push([start, taie])
    start = taie
  }
  out.push([start, inaltime])
  return out
}

async function generateOfertaPDF(d) {
  const { jsPDF } = await import('jspdf')
  const html2canvas = (await import('html2canvas')).default
  const html = buildOfertaProbaHtml(d)

  const div = document.createElement('div')
  div.style.cssText = 'position:fixed;left:-9999px;top:0;width:794px;background:#fff'
  div.innerHTML = html
  document.body.appendChild(div)
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  // locurile permise de tăiere (marginea de sus a fiecărui rând data-taie), înainte de captură
  const sus = div.getBoundingClientRect().top
  const locuri = [...div.querySelectorAll('[data-taie]')].map(el => el.getBoundingClientRect().top - sus)
  const canvas = await html2canvas(div, { scale:2, useCORS:true, backgroundColor:'#ffffff', logging:false })
  document.body.removeChild(div)
  const doc = new jsPDF({ orientation:'portrait', unit:'mm', format:'a4' })
  const W=210, paginaPx = Math.floor(canvas.width * 297 / 210)
  if ((d.tronsoane?.length || 0) > 1 && canvas.height > paginaPx) {
    // mai multe pagini A4: câte o felie de canvas pe pagină, tăiată între rânduri
    const scara = canvas.width / 794
    taieturiPagini(canvas.height, paginaPx, locuri.map(y => y * scara)).forEach(([y0, y1], i) => {
      const felie = document.createElement('canvas')
      felie.width = canvas.width; felie.height = y1 - y0
      const ctx = felie.getContext('2d')
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, felie.width, felie.height)
      ctx.drawImage(canvas, 0, y0, canvas.width, y1 - y0, 0, 0, canvas.width, y1 - y0)
      if (i > 0) doc.addPage()
      doc.addImage(felie.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, W, (y1 - y0) / canvas.width * W, '', 'FAST')
    })
  } else {
    const imgData = canvas.toDataURL('image/jpeg', 0.92)
    const H=Math.min(297, (canvas.height/canvas.width)*210)
    doc.addImage(imgData,'JPEG',0,0,W,H,'','FAST')
  }
  const clientClean = (d.client||'CLIENT').replace(/[^a-zA-Z0-9]/g,'').toUpperCase().slice(0,12)
  const dataClean = (d.data_oferta||'').replace(/-/g,'')
  doc.save(`Oferta_${d.nr_oferta}_${clientClean}_${dataClean}.pdf`)
}
