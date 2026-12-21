// ════════════════════════════════════════════════════════════════
// CTC.jsx — Modulul CTC - CĂRȚI TEHNICE (v0.6 — cărți tehnice + arhivă documente)
// LIVE: 19.05.2026 placeholder (Etapa 15 Faza 1)
// v0.5: 12.06.2026 — Arhivă reală per proiect: documentele de calitate
//   + facturile încărcate pe comenzile furnizor (Achiziții) migrează
//   automat aici, grupate pe proiect. Sursa: comenzi_furnizor_documente.
// v0.6: 30.09.2026 — tab „Cărți tehnice" (src/ctc/*): carte per proiect, template per beneficiar,
//   checklist pe tronsoane/probe, upload PDF, borderou PDF, ZIP. Arhiva v0.5 rămâne tab „Arhivă comenzi".
// TKT-2026-0421 (21.12.2026): „🗜 ZIP facturi (k)” pe fiecare lucrare din Arhivă — toate facturile ei într-o arhivă (src/ctc/ctcZipFacturi.js).
// Owner principal: Apostol Andrut (cont de creat la Faza 5)
// Next (Faza 5 completă): marcare arhivat, search full-text, export Excel
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useMemo, useRef } from 'react'
import { supabase } from './lib/supabase.js'
import { facturiPeLucrare, construiesteZipFacturi, FISIER_EROARE } from './ctc/ctcZipFacturi.js'
import { descarcaBlob } from './ctc/ctcExport.js'
import CtcCarti from './ctc/CtcCarti.jsx'
import CtcTemplate from './ctc/CtcTemplate.jsx'
import CtcAutorizatii from './ctc/CtcAutorizatii.jsx'
import CtcScheletCarte from './ctc/CtcScheletCarte.jsx'
import CtcResponsabili from './ctc/CtcResponsabili.jsx'
import CtcWpsSudori from './ctc/CtcWpsSudori.jsx'
import CtcSemnatari from './ctc/CtcSemnatari.jsx'
import CtcSubtraversari from './ctc/CtcSubtraversari.jsx'
import CtcCatalogPvla from './ctc/CtcCatalogPvla.jsx'
import CtcPvlaRegistru from './ctc/CtcPvlaRegistru.jsx'

const G = {
  bg:'#0D1117', surface:'#161B22', card2:'#1C2128', border:'#30363D',
  text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681',
  ctc:'#BC8CFF', green:'#3FB950', blue:'#58A6FF', orange:'#F0883E', red:'#F85149', yellow:'#E3B341',
}

const TIP_DOC = {
  calitate:   { label: 'Calitate',    emoji: '🏅', color: G.green },
  declaratie: { label: 'Declarație',  emoji: '📜', color: G.blue },
  aviz:       { label: 'Aviz',        emoji: '🚚', color: G.orange },
  factura:    { label: 'Factură',     emoji: '🧾', color: G.yellow },
  altele:     { label: 'Alt doc.',    emoji: '📄', color: G.muted },
}

function ArhivaComenzi() {
  const [rows, setRows] = useState([])        // documente îmbogățite
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filtruTip, setFiltruTip] = useState('toate')  // toate | calitate | factura
  const [eroareIncarcare, setEroareIncarcare] = useState(null)  // L18: o listă necitită ≠ listă goală (asocierea pe proiect nu mai e sigură)

  useEffect(() => {
    (async () => {
      setLoading(true)
      try {
        // Query-uri separate + merge manual (fără FK implicit joins)
        const [rDocs, rCmd, rFz, rProj] = await Promise.all([
          supabase.from('comenzi_furnizor_documente').select('*').order('uploadat_la', { ascending: false }),
          supabase.from('comenzi_furnizor').select('id, numar_comanda, furnizor_id, proiect_id, status'),
          supabase.from('logistica_furnizori').select('id, nume'),
          supabase.from('executie_proiecte').select('id, nume, cod_intern, activ'),
        ])
        const necitite = [['documentele', rDocs], ['comenzile', rCmd], ['furnizorii', rFz], ['proiectele', rProj]].filter(([, r]) => r.error || !Array.isArray(r.data))
        setEroareIncarcare(necitite.length ? `Nu s-au putut citi ${necitite.map(([n]) => n).join(', ')}: asocierea documentelor pe lucrări poate fi incompletă, așa că „ZIP facturi” e oprit. Reîncarcă pagina.` : null)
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
            // cheia grupului = identitatea proiectului găsit (nu eticheta: două lucrări pot avea același cod / nume); null = „Fără proiect”
            _proiectCheie: pj ? `p${pj.id}` : null,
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

  const filtered = useMemo(() => {
    let list = rows
    if (filtruTip !== 'toate') list = list.filter(r => r.tip === filtruTip)
    if (search) {
      const s = search.toLowerCase()
      list = list.filter(r => (r.fisier_nume || '').toLowerCase().includes(s)
        || (r._furnizor || '').toLowerCase().includes(s)
        || (r._cmd || '').toLowerCase().includes(s)
        || (r._proiect || '').toLowerCase().includes(s))
    }
    return list
  }, [rows, filtruTip, search])

  // Grupare pe proiect (proiectele cu cele mai multe documente primele)
  const grupe = useMemo(() => {
    const m = new Map()
    for (const r of filtered) {
      const k = r._proiectCheie || 'fara_proiect'
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(r)
    }
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length)
  }, [filtered])

  // TKT-2026-0421: „ZIP facturi” pe lucrare — TOATE facturile proiectului din `rows` (nu doar ce lasă căutarea / filtrul).
  // Un singur ZIP odată (zipOcupat = anti dublu-click); zipGen + montat = garda L24: după demontare nu mai scriem stare și nu descărcăm.
  // pe identitatea proiectului (`_proiectCheie`), nu pe etichetă; „Fără proiect” nu e o lucrare → fără buton ZIP (Jak r1)
  const facturiPeProiect = useMemo(() => facturiPeLucrare(rows), [rows])
  const [zip, setZip] = useState(null)              // { cheie, i, k } cât lucrează
  const [zipMesaj, setZipMesaj] = useState(null)    // { eroare?, text }
  const zipOcupat = useRef(false)
  const zipGen = useRef(0)
  const montat = useRef(true)
  useEffect(() => { montat.current = true; return () => { montat.current = false; zipGen.current++ } }, [])
  const descarcaZipFacturi = async (cheie) => {
    const facturi = facturiPeProiect.get(cheie) || []
    if (zipOcupat.current || eroareIncarcare || !facturi.length) return
    const proiect = facturi[0]._proiect
    zipOcupat.current = true
    const gen = ++zipGen.current
    const curent = () => montat.current && gen === zipGen.current
    setZipMesaj(null); setZip({ cheie, i: 0, k: facturi.length })
    try {
      const r = await construiesteZipFacturi({ docs: facturi, proiect, esteActiv: curent, onProgres: (i, k) => { if (curent()) setZip({ cheie, i, k }) } })
      if (!curent() || r.anulat) return
      if (!r.blob) { setZipMesaj({ eroare: true, text: `„${proiect}”: ${r.eroare}` }); return }
      descarcaBlob(r.blob, r.nume)
      setZipMesaj(r.esuate.length
        ? { eroare: true, text: `ZIP gata pentru „${proiect}”, dar ${r.esuate.length} din ${r.total} fișiere nu s-au putut citi (vezi ${FISIER_EROARE} din arhivă).` }
        : { text: `ZIP gata pentru „${proiect}”: ${r.adaugate} ${r.adaugate === 1 ? 'factură' : 'facturi'}.` })
    } catch (e) {
      if (curent()) setZipMesaj({ eroare: true, text: `ZIP-ul pentru „${proiect}” nu s-a putut crea: ${e?.message || e}` })
    } finally {
      zipOcupat.current = false
      if (curent()) setZip(null)
    }
  }

  const kpi = useMemo(() => ({
    total: rows.length,
    calitate: rows.filter(r => r.tip === 'calitate').length,
    facturi: rows.filter(r => r.tip === 'factura').length,
    proiecteAcoperite: new Set(rows.filter(r => r._proiectId).map(r => r._proiectId)).size,
  }), [rows])

  const Chip = ({ k, label, emoji, count, color }) => (
    <button onClick={() => setFiltruTip(k)} style={{
      padding: '7px 16px', borderRadius: 18, fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
      display: 'inline-flex', alignItems: 'center', gap: 8,
      background: filtruTip === k ? color + '22' : 'transparent',
      color: filtruTip === k ? color : G.muted,
      border: `2px solid ${filtruTip === k ? color : G.border}`,
    }}>
      <span style={{ fontSize: 15 }}>{emoji}</span>{label}
      <span style={{ background: filtruTip === k ? color + '33' : G.border, borderRadius: 10, padding: '1px 8px', fontSize: 11 }}>{count}</span>
    </button>
  )

  return (
    <div style={{ background: G.bg, minHeight: 'calc(100vh - 60px)', color: G.text }}>
      <div style={{ padding: '24px 28px', maxWidth: 1300, margin: '0 auto' }}>
        {/* KPI */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 12, marginBottom: 20 }}>
          {[
            ['📄', 'Documente total', kpi.total, G.ctc],
            ['🏅', 'Documente calitate', kpi.calitate, G.green],
            ['🧾', 'Facturi furnizori', kpi.facturi, G.yellow],
            ['📂', 'Proiecte acoperite', kpi.proiecteAcoperite, G.blue],
          ].map(([em, lbl, val, col]) => (
            <div key={lbl} style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: '14px 16px' }}>
              <div style={{ fontSize: 11, color: G.muted, fontWeight: 700, marginBottom: 6 }}>{em} {lbl.toUpperCase()}</div>
              <div style={{ fontSize: 24, fontWeight: 800, color: col }}>{val}</div>
            </div>
          ))}
        </div>

        {/* Filtre */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18, flexWrap: 'wrap' }}>
          <Chip k="toate" label="Toate" emoji="📄" count={rows.length} color={G.ctc} />
          {Object.entries(TIP_DOC).map(([k, t]) => (
            <Chip key={k} k={k} label={t.label} emoji={t.emoji} count={rows.filter(r => r.tip === k).length} color={t.color} />
          ))}
          <div style={{ flex: 1 }} />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="🔍 Caută (document, furnizor, comandă)..."
            style={{ padding: '9px 13px', background: G.surface, border: `1px solid ${G.border}`, borderRadius: 8, color: G.text, fontSize: 13, outline: 'none', minWidth: 280 }} />
        </div>

        {eroareIncarcare && !loading && (
          <div style={{ marginBottom: 14, padding: '10px 14px', borderRadius: 10, fontSize: 12.5, fontWeight: 600, background: G.red + '18', border: `1px solid ${G.red}55`, color: G.red }}>
            ⚠️ {eroareIncarcare}
          </div>
        )}

        {zipMesaj && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, padding: '10px 14px', borderRadius: 10, fontSize: 12.5, fontWeight: 600,
            background: (zipMesaj.eroare ? G.orange : G.green) + '18', border: `1px solid ${(zipMesaj.eroare ? G.orange : G.green)}55`, color: zipMesaj.eroare ? G.orange : G.green }}>
            <span style={{ flex: 1 }}>{zipMesaj.eroare ? '⚠️' : '✅'} {zipMesaj.text}</span>
            <button onClick={() => setZipMesaj(null)} title="Închide" style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: 14 }}>✕</button>
          </div>
        )}

        {loading && <div style={{ padding: 40, textAlign: 'center', color: G.muted }}>Se încarcă...</div>}

        {!loading && !grupe.length && (
          <div style={{ padding: 50, textAlign: 'center', background: G.surface, borderRadius: 12, border: `1px dashed ${G.border}` }}>
            <div style={{ fontSize: 36, marginBottom: 10 }}>📑</div>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{search || filtruTip !== 'toate' ? 'Niciun document pe filtrele curente.' : 'Niciun document încă.'}</div>
            <div style={{ fontSize: 12, color: G.muted }}>Documentele se încarcă pe comenzi în modulul Achiziții (secțiunea 📎) și migrează automat aici, grupate pe proiect.</div>
          </div>
        )}

        {/* Grupare pe proiect */}
        {!loading && grupe.map(([cheie, docs]) => { const proiect = docs[0]._proiect; return (
          <div key={cheie} style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, overflow: 'hidden', marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 16px', borderBottom: `1px solid ${G.border}`, background: G.card2 }}>
              <span style={{ fontSize: 16 }}>📂</span>
              <span style={{ fontSize: 14, fontWeight: 800, flex: 1 }}>{proiect}</span>
              <span style={{ background: G.ctc + '22', color: G.ctc, border: `1px solid ${G.ctc}55`, borderRadius: 12, padding: '2px 10px', fontSize: 11, fontWeight: 800 }}>
                {docs.length} {docs.length === 1 ? 'document' : 'documente'}
              </span>
              {(() => {
                const k = facturiPeProiect.get(cheie)?.length || 0
                if (!k || eroareIncarcare) return null
                const aici = zip?.cheie === cheie
                const blocat = !!zip
                return (
                  <button onClick={() => descarcaZipFacturi(cheie)} disabled={blocat}
                    title={`Descarcă într-o singură arhivă ZIP toate cele ${k} ${k === 1 ? 'factură' : 'facturi'} ale lucrării (indiferent de căutare sau de filtrul de tip)`}
                    style={{ padding: '3px 11px', background: G.yellow + '22', border: `1px solid ${G.yellow}55`, borderRadius: 12, color: G.yellow, fontSize: 11, fontWeight: 800, fontFamily: 'inherit',
                      cursor: blocat ? 'default' : 'pointer', opacity: blocat && !aici ? 0.45 : 1 }}>
                    {aici ? `⏳ Se descarcă ${zip.i}/${zip.k}` : `🗜 ZIP facturi (${k})`}
                  </button>
                )
              })()}
            </div>
            {docs.map(d => {
              const t = TIP_DOC[d.tip] || TIP_DOC.calitate
              return (
                <div key={d.id} style={{ display: 'grid', gridTemplateColumns: '90px 1fr 150px 150px 110px 140px', gap: 10, alignItems: 'center', padding: '9px 16px', borderBottom: `1px solid ${G.border}`, fontSize: 12.5 }}>
                  <span style={{ color: t.color, fontSize: 11, fontWeight: 800 }}>{t.emoji} {t.label}</span>
                  <button onClick={() => openDoc(d.fisier_path)} title={d.fisier_nume}
                    style={{ background: 'none', border: 'none', color: t.color, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600, textAlign: 'left', padding: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {d.fisier_nume || d.fisier_path.split('/').pop()}
                  </button>
                  <a href={`/achizitii?id=${d._comandaId}`} style={{ display: 'block', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: G.muted, fontSize: 11.5, fontFamily: 'monospace', textDecoration: 'none' }} title={`Deschide comanda în Achiziții: ${d._cmd}`}>🛒 {d._cmd}</a>
                  <span style={{ color: G.muted, fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>🏭 {d._furnizor}</span>
                  <span style={{ color: G.dim, fontSize: 11 }}>{d.uploadat_la ? new Date(d.uploadat_la).toLocaleDateString('ro-RO') : '—'}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button onClick={() => openDoc(d.fisier_path)} style={{ padding: '4px 10px', background: t.color + '22', border: `1px solid ${t.color}44`, borderRadius: 6, color: t.color, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>👁 Vezi</button>
                    <button onClick={() => downloadDoc(d.fisier_path, d.fisier_nume)} title="Descarcă" style={{ padding: '4px 10px', background: G.blue + '22', border: `1px solid ${G.blue}44`, borderRadius: 6, color: G.blue, cursor: 'pointer', fontSize: 11, fontWeight: 700 }}>⬇</button>
                  </div>
                </div>
              )
            })}
          </div>
        )})}

        {/* Roadmap Faza 5 */}
        <div style={{ marginTop: 20, padding: '14px 18px', background: G.card2, borderRadius: 10, border: `1px solid ${G.border}` }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: G.ctc, marginBottom: 8 }}>🔮 În dezvoltare (Faza 5 — owner: Apostol Andrut)</div>
          <div style={{ fontSize: 11.5, color: G.muted, lineHeight: 1.7 }}>
            Marcare „arhivat" cu observații per document · Search full-text (nr. factură, conținut) · Dashboard KPI documente noi/restante ·
            Export Excel per perioadă · Vizualizare PDF inline · PV-uri CTC și neconformități per șantier
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Pagina modulului: taburi ───────────────────────────────────
// TKT-2026-0389: „🪪 Autorizații” — autorizațiile sudorilor pentru cartea tehnică, doar citire, fără acces HR (20261222b)
// CTC S0a (20270122a): „🧱 Schelet carte” — profilul, configurația, unitățile și PCCVI-ul cărții generate (docs/ctc/S0_SCHELET_CARTE.md)
// CTC S2b (20270121a): „🧪 Responsabili CTC” — rubrica firmei care dă dreptul pe buletinele NDT pe toate proiectele; o schimbă doar owner-ul
// CTC S9a (20270126a): „🔥 WPS și sudori” (proceduri, poansoane, domeniul autorizațiilor, sudurile pe carte) și „✍️ Semnatari” (titularii pe roluri, doar citire)
// CTC S6 (20270129a): „🛣️ Subtraversări” — registrul subtraversărilor pe carte (docs/ctc/S6_SUBTRAVERSARI.md)
// CTC S4a (20270131a): „📑 Catalog PVLA” — catalogul fazelor, textele fixe (CTC → RTE → MP), regulile cărții, PCCVI pe coloane (docs/ctc/S4_PVLA.md)
// CTC S4b (20270205a): „📝 PVLA” — registrul PVLA: ciorne → verificare CTC → tipărire, pachetele zilei, seria „A”, semnatarii externi, șabloanele (docs/ctc/S4_PVLA.md §9)
const TABURI = [['carti', '📑 Cărți tehnice'], ['schelet', '🧱 Schelet carte'], ['template', '🧩 Template-uri'], ['arhiva', '🗄 Arhivă comenzi'], ['autorizatii', '🪪 Autorizații'], ['responsabili', '🧪 Responsabili CTC'],
  ['wps', '🔥 WPS și sudori'], ['semnatari', '✍️ Semnatari'], ['subtraversari', '🛣️ Subtraversări'], ['pvla', '📑 Catalog PVLA'], ['pvla_registru', '📝 PVLA']]

export default function CTCPage() {
  const [tab, setTab] = useState(() => { try { return localStorage.getItem('ctc_tab') || 'carti' } catch (_) { return 'carti' } })
  const [profile, setProfile] = useState(null)
  useEffect(() => { try { localStorage.setItem('ctc_tab', tab) } catch (_) { /* fără storage: ok */ } }, [tab])
  useEffect(() => {
    let anulat = false
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user || anulat) return
      const { data } = await supabase.from('profiles').select('id, name, is_owner').eq('id', user.id).single()
      if (!anulat) setProfile(data)
    })()
    return () => { anulat = true }
  }, [])

  return (
    <div style={{ background: G.bg, minHeight: 'calc(100vh - 60px)', color: G.text }}>
      <div style={{ background: G.surface, borderBottom: `1px solid ${G.border}`, padding: '0 28px', position: 'sticky', top: 60, zIndex: 50 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, height: 52 }}>
          <div style={{ width: 30, height: 30, background: `linear-gradient(135deg,${G.ctc},#8957E5)`, borderRadius: 7, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15 }}>📑</div>
          <div style={{ fontSize: 14, fontWeight: 700 }}>CTC — Cărți Tehnice</div>
          <div style={{ display: 'flex', gap: 6, marginLeft: 18 }}>
            {TABURI.map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} style={{
                padding: '6px 15px', borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                background: tab === k ? G.ctc + '22' : 'transparent', color: tab === k ? G.ctc : G.muted, border: `1px solid ${tab === k ? G.ctc + '66' : 'transparent'}`,
              }}>{l}</button>
            ))}
          </div>
        </div>
      </div>
      {tab === 'carti' ? <CtcCarti profile={profile} /> : tab === 'schelet' ? <CtcScheletCarte /> : tab === 'template' ? <CtcTemplate /> : tab === 'autorizatii' ? <CtcAutorizatii />
        : tab === 'responsabili' ? <CtcResponsabili profile={profile} /> : tab === 'wps' ? <CtcWpsSudori /> : tab === 'semnatari' ? <CtcSemnatari /> : tab === 'subtraversari' ? <CtcSubtraversari /> : tab === 'pvla' ? <CtcCatalogPvla /> : tab === 'pvla_registru' ? <CtcPvlaRegistru /> : <ArhivaComenzi />}
    </div>
  )
}
