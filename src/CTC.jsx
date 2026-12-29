// ════════════════════════════════════════════════════════════════
// CTC.jsx — Modulul CTC - CĂRȚI TEHNICE (v0.6 — cărți tehnice + arhivă documente)
// LIVE: 19.05.2026 placeholder (Etapa 15 Faza 1)
// v0.5: 12.06.2026 — Arhivă reală per proiect: documentele de calitate
//   + facturile încărcate pe comenzile furnizor (Achiziții) migrează
//   automat aici, grupate pe proiect. Sursa: comenzi_furnizor_documente.
// v0.6: 30.09.2026 — tab „Cărți tehnice" (src/ctc/*): carte per proiect, template per beneficiar,
//   checklist pe tronsoane/probe, upload PDF, borderou PDF, ZIP. Arhiva v0.5 rămâne tab „Arhivă comenzi".
// TKT-2026-0421 (21.12.2026): „🗜 ZIP facturi (k)” pe fiecare lucrare din Arhivă — toate facturile ei într-o arhivă (src/ctc/ctcZipFacturi.js).
// TKT-2026-0424 (29.12.2026): „🗜 ZIP calitate (k)” (certificate, declarații, avize, pe dosare) + „doar noi (n)” cu memoria „unde am rămas”
//   pe utilizator și proiect, în browser (src/ctc/ctcArhivaMemorie.js) + filtru pe proiect.
// Owner principal: Apostol Andrut (cont de creat la Faza 5)
// Next (Faza 5 completă): marcare arhivat, search full-text, export Excel
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useMemo, useRef } from 'react'
import { supabase } from './lib/supabase.js'
import { facturiPeLucrare, calitatePeLucrare, incarcaArhivaComenzi, construiesteZipFacturi, construiesteZipCalitate, FISIER_EROARE, TIPURI_CALITATE } from './ctc/ctcZipFacturi.js'
import { citesteDescarcate, marcheazaDescarcate, eMemorieDescarcate, documenteNoi, cheieDoc, optiuniProiecte, proiectValid, citesteFiltruProiect, salveazaFiltruProiect, TOATE_PROIECTELE } from './ctc/ctcArhivaMemorie.js'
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

// butoanele ZIP din antetul lucrării: un singur ZIP odată, celelalte estompate cât lucrează
const stilButonZip = (color, blocat, aici) => ({
  padding: '3px 11px', background: color + '22', border: `1px solid ${color}55`, borderRadius: 12, color, fontSize: 11, fontWeight: 800, fontFamily: 'inherit',
  whiteSpace: 'nowrap', cursor: blocat ? 'default' : 'pointer', opacity: blocat && !aici ? 0.45 : 1,
})

// `utilizator` = id-ul profilului curent (din CTCPage); fără el nu se citește / scrie memoria „unde am rămas” și nici filtrul salvat.
// `client` / `descarca` / `storage` = injectabile pentru testul de ecran (src/ctc/CtcArhivaComenzi.test.jsx); în aplicație rămân cele implicite.
export function ArhivaComenzi({ utilizator = null, client = supabase, descarca = descarcaBlob, storage } = {}) {
  const [rows, setRows] = useState([])        // documente îmbogățite
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filtruTip, setFiltruTip] = useState('toate')  // toate | calitate | factura
  const [eroareIncarcare, setEroareIncarcare] = useState(null)  // L18: o listă necitită ≠ listă goală (asocierea pe proiect nu mai e sigură)

  useEffect(() => {
    let anulat = false   // L24: după demontare nu mai scriem stare
    ;(async () => {
      setLoading(true)
      try {
        // TKT-2026-0421 (Jak r2): toate rândurile, pe chei, eroarea se aruncă (incarcaArhivaComenzi, testat în ctcZipFacturi.test.js)
        const randuri = await incarcaArhivaComenzi({ client })
        if (anulat) return
        setEroareIncarcare(null)
        setRows(randuri)
      } catch (e) {
        if (anulat) return
        setRows([])
        setEroareIncarcare(`Arhiva nu s-a putut citi complet (${e?.message || e}). Nu afișăm o listă parțială și descărcările ZIP sunt oprite. Reîncarcă pagina.`)
      } finally { if (!anulat) setLoading(false) }
    })()
    return () => { anulat = true }
  }, [client])

  const openDoc = async (path) => {
    const { data } = await client.storage.from('comenzi-furnizor').createSignedUrl(path, 120)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }
  const downloadDoc = async (path, nume) => {
    const { data } = await client.storage.from('comenzi-furnizor').createSignedUrl(path, 120, { download: nume || true })
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }

  // TKT-2026-0424: filtrul pe proiect (`_proiectCheie`), ținut minte în browser pe utilizator; proiectul salvat care nu mai are
  // documente în listă = „Toate proiectele” (proiectValid). Contoarele filtrelor de tip urmează proiectul ales.
  const [filtruProiect, setFiltruProiect] = useState(TOATE_PROIECTELE)
  useEffect(() => { setFiltruProiect(citesteFiltruProiect(utilizator, storage)) }, [utilizator, storage])
  const optiuniProiect = useMemo(() => optiuniProiecte(rows), [rows])
  const proiectAles = proiectValid(filtruProiect, optiuniProiect)
  const alegeProiect = (v) => { setFiltruProiect(v); salveazaFiltruProiect(utilizator, v, storage) }
  const rowsProiect = useMemo(() => (proiectAles === TOATE_PROIECTELE ? rows : rows.filter(r => r._proiectCheie === proiectAles)), [rows, proiectAles])

  const filtered = useMemo(() => {
    let list = rowsProiect
    if (filtruTip !== 'toate') list = list.filter(r => r.tip === filtruTip)
    if (search) {
      const s = search.toLowerCase()
      list = list.filter(r => (r.fisier_nume || '').toLowerCase().includes(s)
        || (r._furnizor || '').toLowerCase().includes(s)
        || (r._cmd || '').toLowerCase().includes(s)
        || (r._proiect || '').toLowerCase().includes(s))
    }
    return list
  }, [rowsProiect, filtruTip, search])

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
  // TKT-2026-0424: „ZIP calitate” = certificatele, declarațiile și avizele lucrării, tot din `rows` (indiferent de căutare / filtrul de tip)
  const calitatePeProiect = useMemo(() => calitatePeLucrare(rows), [rows])
  // memoria „unde am rămas”, pe utilizator + proiect, din browser; memVer = recitire după o descărcare
  const [memVer, setMemVer] = useState(0)
  const descarcatePeProiect = useMemo(() => {
    const m = new Map()
    if (!utilizator) return m
    for (const [k, docs] of calitatePeProiect) m.set(k, citesteDescarcate(utilizator, k, docs, storage))
    return m
  }, [calitatePeProiect, utilizator, storage, memVer])
  // alt tab a descărcat între timp → contoarele „doar noi” și semnele „descărcat” se recitesc (Jak r1)
  useEffect(() => {
    const laSchimbare = e => { if (eMemorieDescarcate(e.key)) setMemVer(v => v + 1) }
    window.addEventListener('storage', laSchimbare)
    return () => window.removeEventListener('storage', laSchimbare)
  }, [])
  const utilizatorRef = useRef(utilizator)
  utilizatorRef.current = utilizator
  const [zip, setZip] = useState(null)              // { cheie, fel, i, k } cât lucrează
  const [zipMesaj, setZipMesaj] = useState(null)    // { eroare?, text }
  const zipOcupat = useRef(false)
  const zipGen = useRef(0)
  const montat = useRef(true)
  useEffect(() => { montat.current = true; return () => { montat.current = false; zipGen.current++ } }, [])
  // fel: 'facturi' | 'calitate' (toate documentele de calitate) | 'noi' (doar cele nedescărcate încă de utilizator pe acest calculator)
  const descarcaZip = async (cheie, fel) => {
    if (zipOcupat.current || eroareIncarcare) return
    const calitate = fel !== 'facturi'
    const toate = (calitate ? calitatePeProiect : facturiPeProiect).get(cheie) || []
    const cine = utilizator   // memoria se scrie pe utilizatorul care a pornit descărcarea
    // „doar noi”: memoria se recitește acum (alt tab poate fi descărcat între timp)
    const docs = fel === 'noi' ? documenteNoi(toate, citesteDescarcate(cine, cheie, toate, storage)) : toate
    if (!docs.length) {
      if (fel === 'noi' && toate.length) { setMemVer(v => v + 1); setZipMesaj({ text: `„${toate[0]._proiect}”: nimic nou de la ultima descărcare.` }) }
      return
    }
    const proiect = docs[0]._proiect
    zipOcupat.current = true
    const gen = ++zipGen.current
    const curent = () => montat.current && gen === zipGen.current
    setZipMesaj(null); setZip({ cheie, fel, i: 0, k: docs.length })
    try {
      const opt = { docs, proiect, esteActiv: curent, client, onProgres: (i, k) => { if (curent()) setZip({ cheie, fel, i, k }) } }
      const r = calitate ? await construiesteZipCalitate({ ...opt, doarNoi: fel === 'noi' }) : await construiesteZipFacturi(opt)
      if (!curent() || r.anulat) return
      if (!r.blob) { setZipMesaj({ eroare: true, text: `„${proiect}”: ${r.eroare}` }); return }
      descarca(r.blob, r.nume)
      // abia după ce descărcarea a pornit se marchează, și DOAR id-urile puse efectiv în arhivă: cele eșuate rămân „noi”
      let nota = ''
      if (calitate && cine && utilizatorRef.current === cine) {
        const salvat = marcheazaDescarcate(cine, cheie, r.ids, storage)
        setMemVer(v => v + 1)   // și la eșec: poate s-a scris o parte
        if (!salvat && r.ids.length) nota = ' Memoria „unde am rămas” nu s-a putut salva complet în acest browser.'
      }
      const ce = n => (fel === 'facturi' ? `${n} ${n === 1 ? 'factură' : 'facturi'}`
        : fel === 'noi' ? `${n} ${n === 1 ? 'document nou' : 'documente noi'}`
        : `${n} ${n === 1 ? 'document de calitate' : 'documente de calitate'}`)
      setZipMesaj(r.esuate.length
        ? { eroare: true, text: `ZIP gata pentru „${proiect}”, dar ${r.esuate.length} din ${r.total} fișiere nu s-au putut citi (vezi ${FISIER_EROARE} din arhivă).${nota}` }
        : { text: `ZIP gata pentru „${proiect}”: ${ce(r.adaugate)}.${nota}` })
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
          <Chip k="toate" label="Toate" emoji="📄" count={rowsProiect.length} color={G.ctc} />
          {Object.entries(TIP_DOC).map(([k, t]) => (
            <Chip key={k} k={k} label={t.label} emoji={t.emoji} count={rowsProiect.filter(r => r.tip === k).length} color={t.color} />
          ))}
          <div style={{ flex: 1 }} />
          <select value={proiectAles} onChange={e => alegeProiect(e.target.value)} aria-label="Filtru pe proiect"
            title={utilizator ? 'Arată doar documentele unui proiect. Alegerea se ține minte doar pe acest calculator.' : 'Arată doar documentele unui proiect.'}
            style={{ padding: '9px 10px', background: G.surface, border: `1px solid ${proiectAles !== TOATE_PROIECTELE ? G.ctc : G.border}`, borderRadius: 8, color: G.text, fontSize: 13, outline: 'none', fontFamily: 'inherit', minWidth: 0, maxWidth: '100%', width: 260 }}>
            <option value={TOATE_PROIECTELE}>Toate proiectele</option>
            {optiuniProiect.map(o => <option key={o.cheie} value={o.cheie}>{o.eticheta} ({o.n})</option>)}
          </select>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="🔍 Caută (document, furnizor, comandă)..."
            style={{ padding: '9px 13px', background: G.surface, border: `1px solid ${G.border}`, borderRadius: 8, color: G.text, fontSize: 13, outline: 'none', width: 280, minWidth: 0, maxWidth: '100%' }} />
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

        {!loading && !eroareIncarcare && !grupe.length && (
          <div style={{ padding: 50, textAlign: 'center', background: G.surface, borderRadius: 12, border: `1px dashed ${G.border}` }}>
            <div style={{ fontSize: 36, marginBottom: 10 }}>📑</div>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{search || filtruTip !== 'toate' || proiectAles !== TOATE_PROIECTELE ?'Niciun document pe filtrele curente.' : 'Niciun document încă.'}</div>
            <div style={{ fontSize: 12, color: G.muted }}>Documentele se încarcă pe comenzi în modulul Achiziții (secțiunea 📎) și migrează automat aici, grupate pe proiect.</div>
          </div>
        )}

        {/* Grupare pe proiect */}
        {!loading && grupe.map(([cheie, docs]) => { const proiect = docs[0]._proiect; const descarcate = descarcatePeProiect.get(cheie); return (
          <div key={cheie} data-lucrare={cheie} style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, overflow: 'hidden', marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, rowGap: 6, flexWrap: 'wrap', padding: '11px 16px', borderBottom: `1px solid ${G.border}`, background: G.card2 }}>
              <span style={{ fontSize: 16 }}>📂</span>
              <span style={{ fontSize: 14, fontWeight: 800, flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' }}>{proiect}</span>
              <span style={{ background: G.ctc + '22', color: G.ctc, border: `1px solid ${G.ctc}55`, borderRadius: 12, padding: '2px 10px', fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap' }}>
                {docs.length} {docs.length === 1 ? 'document' : 'documente'}
              </span>
              {(() => {
                const k = facturiPeProiect.get(cheie)?.length || 0
                if (!k || eroareIncarcare) return null
                const aici = zip?.cheie === cheie && zip.fel === 'facturi'
                const blocat = !!zip
                return (
                  <button onClick={() => descarcaZip(cheie, 'facturi')} disabled={blocat}
                    title={`Descarcă într-o singură arhivă ZIP toate cele ${k} ${k === 1 ? 'factură' : 'facturi'} ale lucrării (indiferent de căutare sau de filtrul de tip)`}
                    style={stilButonZip(G.yellow, blocat, aici)}>
                    {aici ? `⏳ Se descarcă ${zip.i}/${zip.k}` : `🗜 ZIP facturi (${k})`}
                  </button>
                )
              })()}
              {(() => {
                // TKT-2026-0424: toate documentele de calitate; după prima descărcare (memoria nevidă), „doar noi (n)” sau „nimic nou”
                const toate = calitatePeProiect.get(cheie) || []
                const k = toate.length
                if (!k || eroareIncarcare) return null
                const blocat = !!zip
                const aici = fel => zip?.cheie === cheie && zip.fel === fel
                const dejaDescarcat = !!utilizator && !!descarcate && descarcate.size > 0
                const n = dejaDescarcat ? documenteNoi(toate, descarcate).length : 0
                const memorie = utilizator ? ' Ce ai descărcat se ține minte doar pe acest calculator (în acest browser).' : ''
                return (<>
                  <button onClick={() => descarcaZip(cheie, 'calitate')} disabled={blocat}
                    title={`Descarcă într-o singură arhivă ZIP toate cele ${k} ${k === 1 ? 'document de calitate' : 'documente de calitate'} ale lucrării (certificate, declarații, avize), pe dosare după tip, indiferent de căutare sau de filtrul de tip.${memorie}`}
                    style={stilButonZip(G.green, blocat, aici('calitate'))}>
                    {aici('calitate') ? `⏳ Se descarcă ${zip.i}/${zip.k}` : `🗜 ZIP calitate (${k})`}
                  </button>
                  {dejaDescarcat && n > 0 && (
                    <button onClick={() => descarcaZip(cheie, 'noi')} disabled={blocat}
                      title={`Descarcă doar cele ${n} ${n === 1 ? 'document de calitate' : 'documente de calitate'} pe care nu le-ai mai descărcat într-un ZIP de pe acest calculator. Memoria se păstrează doar în acest browser.`}
                      style={stilButonZip(G.blue, blocat, aici('noi'))}>
                      {aici('noi') ? `⏳ Se descarcă ${zip.i}/${zip.k}` : `🆕 doar noi (${n})`}
                    </button>
                  )}
                  {dejaDescarcat && n === 0 && (
                    <span title="Toate documentele de calitate ale lucrării au fost deja descărcate de tine de pe acest calculator." style={{ fontSize: 11, color: G.dim, whiteSpace: 'nowrap' }}>nimic nou de la ultima descărcare</span>
                  )}
                </>)
              })()}
            </div>
            {docs.map(d => {
              const t = TIP_DOC[d.tip] || TIP_DOC.calitate
              const descarcat = TIPURI_CALITATE.includes(d.tip) && !!descarcate?.has(cheieDoc(d.id))
              return (
                <div key={d.id} style={{ display: 'grid', gridTemplateColumns: '90px 1fr 150px 150px 110px 140px', gap: 10, alignItems: 'center', padding: '9px 16px', borderBottom: `1px solid ${G.border}`, fontSize: 12.5 }}>
                  <span style={{ color: t.color, fontSize: 11, fontWeight: 800 }}>{t.emoji} {t.label}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <button onClick={() => openDoc(d.fisier_path)} title={d.fisier_nume}
                      style={{ background: 'none', border: 'none', color: t.color, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600, textAlign: 'left', padding: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                      {d.fisier_nume || d.fisier_path.split('/').pop()}
                    </button>
                    {descarcat && <span data-descarcat="1" title="Pus deja de tine într-un ZIP calitate (memoria e doar pe acest calculator)" style={{ flexShrink: 0, fontSize: 10, color: G.dim, border: `1px solid ${G.border}`, borderRadius: 8, padding: '0 6px' }}>✓ descărcat</span>}
                  </div>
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
        : tab === 'responsabili' ? <CtcResponsabili profile={profile} /> : tab === 'wps' ? <CtcWpsSudori /> : tab === 'semnatari' ? <CtcSemnatari /> : tab === 'subtraversari' ? <CtcSubtraversari /> : tab === 'pvla' ? <CtcCatalogPvla /> : tab === 'pvla_registru' ? <CtcPvlaRegistru /> : <ArhivaComenzi utilizator={profile?.id || null} />}
    </div>
  )
}
