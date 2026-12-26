// ════════════════════════════════════════════════════════════════
// ContracteTertiTab.jsx — Sub-tab Administrativ „Contracte cu terți"
// v3 LIVE 02.06.2026 — Extensie: categorii + sens + partener liber
//                       + acte adiționale + acces can_manage_contracts
// v4 03.06.2026 — Drag & drop PDF + link la Proiect Execuție
//   • Zona PDF: drag & drop + highlight vizual
//   • Câmp „Proiect Execuție asociat" (vizibil când categorie=executie)
//   • La salvare: UPDATE executie_proiecte.contract_id + sync date
// v5 11.06.2026 — Vizibilitate unificată cross-module:
//   • Acte adiționale din AMBELE module (v_acte_aditionale_toate): cele din
//     Execuție apar cu badge, read-only aici (se editează în Execuție)
//   • Valoare actuală cu acte + termen actual (v_contract_efecte_acte)
//   • Ordin de începere (data_start, editabil, sync executie_proiecte)
//     + Ordine de sistare (read-only din Execuție)
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useMemo, useRef } from 'react'
import { supabase } from './lib/supabase.js'
import { norm } from './lib/diacritice.js'
import GeneratorContractMontaj from './GeneratorContractMontaj.jsx'
import { stareLegaturaDinCitire, santierInitial, salveazaContractSiLegatura } from './executieContractLegatura.js'
import { confirmaNrContractNou } from './lib/contracteNrDuplicat.js'
// Polițe 20261205a: citirea documentului la încărcare (propunere de confirmat) + salvarea confirmată
import PolitaCitire, { stilCampPropus } from './PolitaCitire.jsx'
import { formDinPropunere, mesajEroare, aplicaPropunere, esecDeterminist } from './polite.js'
import { expirareEfectivaPolita, zilePolita } from './lib/alerteBirou.js'   // audit 26.12.2026 D4: expirarea cu acte adiționale, o singură regulă
import { zileRamase } from './adminAlerte.js'
import { aziBucuresti } from './hrDeciziiUtil.js'

const G = {
  bg:'#0D1117', surface:'#161B22', border:'#21262D', border2:'#30363D',
  text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681',
  blue:'#58A6FF', green:'#3FB950', red:'#F85149', yellow:'#D29922',
  purple:'#BC8CFF', orange:'#F0883E', pink:'#EC6CB9', teal:'#2DD4BF',
}

const S = {
  input: { width:'100%', padding:'8px 12px', background:G.bg, border:`1px solid ${G.border2}`, borderRadius:6, color:G.text, fontSize:13, outline:'none', boxSizing:'border-box' },
  btnP:  { padding:'9px 16px', background:G.green, color:'#fff', border:'none', borderRadius:7, cursor:'pointer', fontSize:13, fontWeight:700 },
  btnS:  { padding:'9px 16px', background:G.surface, color:G.text, border:`1px solid ${G.border2}`, borderRadius:7, cursor:'pointer', fontSize:13, fontWeight:600 },
  btnD:  { padding:'9px 16px', background:G.red+'22', color:G.red, border:`1px solid ${G.red}44`, borderRadius:7, cursor:'pointer', fontSize:13, fontWeight:600 },
  card:  { background:G.surface, border:`1px solid ${G.border}`, borderRadius:10, padding:18 },
  lbl:   { display:'block', fontSize:11, color:G.muted, marginBottom:4, fontWeight:600, textTransform:'uppercase', letterSpacing:'0.3px' },
}

const STATUS_INFO = {
  draft:      { label:'Draft',      color:G.dim,    icon:'📝' },
  activ:      { label:'Activ',      color:G.green,  icon:'✓'  },
  suspendat:  { label:'Suspendat',  color:G.yellow, icon:'⏸'  },
  finalizat:  { label:'Finalizat',  color:G.blue,   icon:'🏁' },
  reziliat:   { label:'Reziliat',   color:G.red,    icon:'⛔' },
}

const CAT_INFO = {
  executie:        { label:'Execuție',         icon:'🏗️', color:G.orange },
  prestari_servicii: { label:'Prestări servicii', icon:'🔧', color:G.blue   },
  furnizare_materiale: { label:'Furnizare materiale', icon:'📦', color:G.orange },
  // TKT-2026-0077: aceeași listă alimentează formularul, filtrele și badge-urile.
  comodat:         { label:'Comodat',           icon:'🤝', color:G.teal },
  paza:            { label:'Pază',              icon:'🛡️', color:G.purple },
  // TKT-2026-0327: contractele de împrumut (categorie = text liber în BD, fără CHECK — doar opțiunea din listă)
  imprumut:        { label:'Împrumut',          icon:'💰', color:G.yellow },
  altele:          { label:'Altele',            icon:'📄', color:G.muted  },
}

const SENS_INFO = {
  incasare: { label:'Încasare', icon:'⬇', color:G.green },
  plata:    { label:'Plată',    icon:'⬆', color:G.orange },
}

const TIP_ACT_INFO = {
  prelungire: { label:'Prelungire', icon:'📅', color:G.blue   },
  majorare:   { label:'Majorare',   icon:'📈', color:G.green  },
  reducere:   { label:'Reducere',   icon:'📉', color:G.yellow },
  modificare: { label:'Modificare', icon:'✏️', color:G.purple },
  reziliere:  { label:'Reziliere',  icon:'⛔', color:G.red    },
}

const TIP_POLITA_INFO = {
  GBE: { label:'GBE',  icon:'🛡️',  color:'#2EA043', desc:'Garanție Bună Execuție'  },
  CAR: { label:'CAR',  icon:'🏗️',  color:'#58A6FF', desc:'Asigurare Lucrare (CAR)' },
  GPL: { label:'GPL',  icon:'📋',  color:'#D29922', desc:'Garanție Participare'     },
  avans:{ label:'Avans', icon:'💶', color:'#A371F7', desc:'Returnare avans'         },   // Polițe 20261205a (D4)
  altul:{ label:'Alt', icon:'📄',  color:'#8B949E', desc:'Alt tip poliță'           },
}

const STATUS_POLITA = {
  activa:   { label:'Activă',   color:G.green,  icon:'✓' },
  expirata: { label:'Expirată', color:G.red,    icon:'⚠' },
  retrasa:  { label:'Retrasă',  color:G.yellow, icon:'↩' },
  anulata:  { label:'Anulată',  color:G.dim,    icon:'⛔' },
}

const fmtLei = n => n ? new Intl.NumberFormat('ro-RO', { style:'currency', currency:'RON', maximumFractionDigits:0 }).format(n) : '—'
const fmtEur = n => n ? new Intl.NumberFormat('ro-RO', { style:'currency', currency:'EUR', maximumFractionDigits:0 }).format(n) : '—'
const fmtDate = s => s ? new Date(s).toLocaleDateString('ro-RO', { day:'2-digit', month:'short', year:'numeric' }) : '—'
// TKT-2026-0215: tarif afișat doar în lipsa unei valori totale, fără conversii în valoare_lei.
const TARIF_UNITATI = { luna:'lună', ora:'oră', zi:'zi', buc:'buc', km:'km', mc:'mc', ml:'ml', mp:'mp', alt:'alt' }
const fmtVal = c => Number(c.valoare_actuala_lei) ? fmtLei(c.valoare_actuala_lei) : Number(c.valoare_lei) ? fmtLei(c.valoare_lei) : Number(c.valoare_eur) ? fmtEur(c.valoare_eur)
  : Number(c.tarif_valoare) > 0 ? `${Number(c.tarif_valoare).toLocaleString('ro-RO', { maximumFractionDigits:2 })} ${c.tarif_moneda === 'EUR' ? 'EUR' : 'lei'} / ${TARIF_UNITATI[c.tarif_unitate] || c.tarif_unitate || 'unitate'}` : '—'

function valoriContract(f, modValoare) {
  const numeric = v => v === '' || v == null ? null : Number(v)
  const payload = {
    valoare_lei:modValoare === 'total' ? numeric(f.valoare_lei) : null,
    valoare_eur:modValoare === 'total' ? numeric(f.valoare_eur) : null,
    tarif_valoare:modValoare === 'tarif' ? numeric(f.tarif_valoare) : null,
    tarif_unitate:modValoare === 'tarif' ? f.tarif_unitate || null : null,
    tarif_moneda:modValoare === 'tarif' ? f.tarif_moneda || 'RON' : 'RON',
    tarif_descriere:modValoare === 'tarif' ? (f.tarif_descriere || '').trim() || null : null,
  }
  if ([payload.valoare_lei, payload.valoare_eur, payload.tarif_valoare].some(v => v !== null && (!Number.isFinite(v) || v < 0))) {
    return { error:'Valoarea și tariful trebuie să fie numere pozitive sau zero.' }
  }
  if (modValoare === 'tarif' && payload.tarif_valoare != null && (!(payload.tarif_valoare > 0) || !Object.hasOwn(TARIF_UNITATI, payload.tarif_unitate) || !['RON', 'EUR'].includes(payload.tarif_moneda))) {
    return { error:'Completează un tarif mai mare decât zero, unitatea și moneda.' }
  }
  // TKT-2026-0077: comodatul poate rămâne fără valoare sau cu valoare zero.
  if (f.categorie !== 'comodat' && !(payload.valoare_lei > 0 || payload.valoare_eur > 0 || payload.tarif_valoare > 0)) {
    return { error:'Completează cel puțin o valoare totală sau un tarif mai mare decât zero.' }
  }
  return { payload }
}
const getPartener = (c, benefMap) => c.partener_text || benefMap[c.beneficiar_id] || '—'

function useToast() {
  const [toast, setToast] = useState(null)
  const show = (msg, kind='ok') => { setToast({ msg, kind }); setTimeout(() => setToast(null), 4000) }
  const Toast = () => toast ? (
    <div style={{
      position:'fixed', bottom:24, right:24, padding:'12px 18px',
      background: toast.kind === 'err' ? G.red : toast.kind === 'warn' ? G.yellow : G.green,
      color:'#fff', borderRadius:8, fontWeight:600, fontSize:13, zIndex:10000,
      boxShadow:'0 8px 24px rgba(0,0,0,0.4)'
    }}>{toast.msg}</div>
  ) : null
  return { show, Toast }
}

// ══════════════════════════════════════════════════════════
// MAIN COMPONENT
// ══════════════════════════════════════════════════════════
export default function ContracteTertiTab() {
  const [subTab, setSubTab] = useState('contracte')
  const [profile, setProfile] = useState(null)
  const [beneficiari, setBeneficiari] = useState([])
  const [contracte, setContracte] = useState([])
  const [politeMap, setPoliteMap] = useState({})   // contract_id -> [polite] (pt badge-uri alertă)
  const [gbeRetinutMap, setGbeRetinutMap] = useState({})  // contract_id -> gbe_retinut (din v_gbe_per_contract)
  const [loading, setLoading] = useState(true)
  const { show, Toast } = useToast()

  const [editBen, setEditBen] = useState(null)
  const [editCon, setEditCon] = useState(null)
  const [viewCon, setViewCon] = useState(null)
  const [genMama, setGenMama] = useState(null)   // contract-mamă pt „Generează contract prestări servicii"

  const loadAll = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (user) {
      const { data } = await supabase.from('profiles')
        .select('id, name, is_owner, can_manage_contracts').eq('id', user.id).single()
      setProfile(data)
    }
    const [bRes, cRes, pRes, gRes, efRes] = await Promise.all([
      supabase.from('beneficiari').select('*').order('nume'),
      supabase.from('contracte_terti').select('*')
        .order('data_semnare', { ascending: false, nullsFirst: false })
        .order('id', { ascending: false }),
      // D4: și actele adiționale — insigna din listă se calculează pe expirarea EFECTIVĂ (prelungită), ca panoul poliței și alertele din BD
      supabase.from('contracte_polite').select('id, contract_id, tip, status, data_expirare, contracte_polite_acte(data_expirare_noua)'),
      supabase.from('v_gbe_per_contract').select('contract_id, gbe_retinut'),
      // valoarea cu acte adiționale (calculată în view) — lista folosea coloana
      // `valoare_actuala_lei` care nu se populează, deci arăta doar valoarea de bază
      supabase.from('v_contract_efecte_acte').select('contract_id, valoare_actuala_calc'),
    ])
    setBeneficiari(bRes.data || [])
    // suprapunem valoarea actuală cu acte (dacă diferă de bază) peste fiecare contract,
    // ca `fmtVal` să afișeze în listă exact ce arată și detaliul contractului
    const efMap = {}
    for (const e of (efRes.data || [])) efMap[e.contract_id] = e.valoare_actuala_calc
    setContracte((cRes.data || []).map(c => (
      efMap[c.id] != null ? { ...c, valoare_actuala_lei: efMap[c.id] } : c
    )))
    const pm = {}
    for (const p of (pRes.data || [])) { (pm[p.contract_id] = pm[p.contract_id] || []).push(p) }
    setPoliteMap(pm)
    const gm = {}
    for (const g of (gRes.data || [])) { gm[g.contract_id] = Number(g.gbe_retinut || 0) }
    setGbeRetinutMap(gm)
    setLoading(false)
  }

  useEffect(() => { loadAll() }, [])

  const canWrite = profile?.is_owner === true || profile?.can_manage_contracts === true
  const isOwner  = profile?.is_owner === true

  if (loading) {
    return <div style={{padding:40, textAlign:'center', color:G.muted, fontSize:13}}>⏳ Se încarcă...</div>
  }

  return (
    <div style={{display:'flex', flexDirection:'column', gap:18}}>
      {/* HERO */}
      <div style={{
        padding:'20px 24px',
        background:`linear-gradient(135deg, ${G.orange}22, ${G.surface})`,
        border:`1px solid ${G.orange}44`, borderRadius:12
      }}>
        <div style={{display:'flex', alignItems:'center', gap:14, flexWrap:'wrap'}}>
          <span style={{fontSize:32}}>📃</span>
          <div style={{flex:1}}>
            <div style={{fontSize:20, fontWeight:800, color:G.orange}}>Contracte cu terți</div>
            <div style={{fontSize:12, color:G.muted, marginTop:2}}>
              Execuție · Prestări servicii · Pază · Altele — Upload PDF + extract AI automat al clauzelor
            </div>
          </div>
          <div style={{textAlign:'right', fontSize:11, color:G.muted}}>
            <div>📊 <strong style={{color:G.text}}>{beneficiari.filter(b=>b.activ).length}</strong> beneficiari</div>
            <div>📃 <strong style={{color:G.text}}>{contracte.length}</strong> contracte</div>
          </div>
        </div>
        {!canWrite && (
          <div style={{marginTop:12, padding:'8px 12px', background:G.yellow+'22', borderRadius:6, fontSize:11, color:G.yellow}}>
            ⚠ Poți doar vizualiza contractele. Adăugarea/editarea necesită drepturi speciale.
          </div>
        )}
        {canWrite && !isOwner && (
          <div style={{marginTop:12, padding:'8px 12px', background:G.green+'22', borderRadius:6, fontSize:11, color:G.green}}>
            ✓ Ai acces de editare pentru contracte. Ștergerea este rezervată proprietarilor.
          </div>
        )}
      </div>

      {/* SUB-TABS */}
      <div style={{display:'flex', gap:6, padding:6, background:G.surface, borderRadius:10, border:`1px solid ${G.border}`, width:'fit-content', flexWrap:'wrap'}}>
        {[
          { key:'contracte',   icon:'📃', label:'Contracte',   count:contracte.length },
          { key:'beneficiari', icon:'🏢', label:'Beneficiari', count:beneficiari.length },
        ].map(t => (
          <button key={t.key} onClick={() => setSubTab(t.key)} style={{
            padding:'9px 16px', borderRadius:7, border:'none', cursor:'pointer',
            background: subTab === t.key ? G.orange+'33' : 'transparent',
            color: subTab === t.key ? G.orange : G.muted,
            fontWeight:700, fontSize:13, display:'flex', alignItems:'center', gap:8
          }}>
            <span>{t.icon}</span> {t.label}
            <span style={{
              padding:'1px 7px', borderRadius:10, fontSize:11,
              background: subTab === t.key ? G.orange+'44' : G.border2,
              color: subTab === t.key ? G.orange : G.dim
            }}>{t.count}</span>
          </button>
        ))}
      </div>

      {subTab === 'beneficiari' && (
        <BeneficiariSubTab 
          beneficiari={beneficiari} contracte={contracte} isOwner={isOwner}
          onAdd={() => setEditBen({})}
          onEdit={b => setEditBen(b)}
          onToggleActiv={async b => {
            const { error } = await supabase.from('beneficiari').update({ activ: !b.activ }).eq('id', b.id)
            if (error) show('Eroare: ' + error.message, 'err')
            else { show(`✓ ${b.nume} ${!b.activ ? 'activat' : 'dezactivat'}`); loadAll() }
          }}
        />
      )}

      {subTab === 'contracte' && (
        <ContracteSubTab
          contracte={contracte} beneficiari={beneficiari}
          canWrite={canWrite} isOwner={isOwner}
          onAdd={() => setEditCon({})}
          onGenPrestari={c => setGenMama(c)}
          onView={c => setViewCon(c)}
          onEdit={c => setEditCon(c)}
          onDelete={async c => {
            if (!confirm(`Șterge contract „${c.denumire}"?\n\nIREVERSIBIL. PDF-ul rămâne în Storage.`)) return
            const { error } = await supabase.from('contracte_terti').delete().eq('id', c.id)
            if (error) show('Eroare: ' + error.message, 'err')
            else { show('✓ Contract șters'); loadAll() }
          }}
         politeMap={politeMap} gbeRetinutMap={gbeRetinutMap} />
      )}

      {editBen && (
        <BeneficiarModal
          item={editBen}
          onClose={() => setEditBen(null)}
          onSaved={() => { setEditBen(null); loadAll(); show('✓ Beneficiar salvat') }}
          onError={e => show('Eroare: ' + e, 'err')}
        />
      )}
      {editCon && (
        <ContractModal
          item={editCon} beneficiari={beneficiari}
          onClose={() => setEditCon(null)}
          onSaved={() => { setEditCon(null); loadAll(); show('✓ Contract salvat') }}
          onError={e => show('Eroare: ' + e, 'err')}
          onAiSuccess={() => { setEditCon(null); loadAll(); show('🤖 AI extract complet · contract actualizat', 'ok') }}
        />
      )}
      {genMama && (
        <GeneratorContractMontaj
          contractMama={genMama}
          beneficiarMamaNume={beneficiari.find(b => b.id === genMama.beneficiar_id)?.nume || ''}
          showToast={show}
          onClose={() => setGenMama(null)}
          onSaved={() => { setGenMama(null); loadAll() }}
        />
      )}
      {viewCon && (
        <ContractDetailModal
          contract={viewCon} beneficiari={beneficiari} canWrite={canWrite} isOwner={isOwner}
          onClose={() => setViewCon(null)}
          onEdit={() => { setEditCon(viewCon); setViewCon(null) }}
          onReload={() => { loadAll() }}
        />
      )}

      <Toast />
    </div>
  )
}

// ══════════════════════════════════════════════════════════
// BENEFICIARI SUB-TAB (nemodificat față de v2)
// ══════════════════════════════════════════════════════════
function BeneficiariSubTab({ beneficiari, contracte, isOwner, onAdd, onEdit, onToggleActiv }) {
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(false)

  const filtered = useMemo(() => {
    let list = beneficiari
    if (!showInactive) list = list.filter(b => b.activ)
    if (search.trim()) {
      const s = norm(search)
      list = list.filter(b => norm(b.nume).includes(s) || norm(b.cod_fiscal).includes(s))
    }
    return list
  }, [beneficiari, search, showInactive])

  const contracteCount = id => contracte.filter(c => c.beneficiar_id === id).length

  return (
    <div style={{display:'flex', flexDirection:'column', gap:14}}>
      <div style={{display:'flex', gap:10, alignItems:'center', flexWrap:'wrap'}}>
        <input placeholder="🔍 Caută beneficiar..." style={{...S.input, flex:1, minWidth:240, maxWidth:380, boxSizing:'border-box'}}
          value={search} onChange={e => setSearch(e.target.value)} />
        <label style={{display:'flex', alignItems:'center', gap:6, fontSize:12, color:G.muted, cursor:'pointer', whiteSpace:'nowrap'}}>
          <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} />
          Afișează inactivi
        </label>
        {isOwner && <button onClick={onAdd} style={{...S.btnP, marginLeft:'auto', whiteSpace:'nowrap'}}>+ Adaugă beneficiar</button>}
      </div>
      {filtered.length === 0 ? (
        <div style={{padding:40, textAlign:'center', color:G.muted, fontSize:13, ...S.card}}>
          {search ? '🔍 Niciun rezultat' : '📭 Niciun beneficiar de afișat'}
        </div>
      ) : (
        <div style={{display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(280px, 1fr))', gap:12}}>
          {filtered.map(b => (
            <div key={b.id} style={{...S.card, opacity: b.activ ? 1 : 0.55}}>
              <div style={{display:'flex', alignItems:'flex-start', gap:10, marginBottom:10}}>
                <div style={{width:40, height:40, borderRadius:8, background:G.orange+'22', border:`1px solid ${G.orange}44`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:20}}>🏢</div>
                <div style={{flex:1, minWidth:0}}>
                  <div style={{fontSize:14, fontWeight:700, color:G.text, marginBottom:2}}>{b.nume}</div>
                  {b.cod_fiscal && <div style={{fontSize:11, color:G.dim, fontFamily:'monospace'}}>{b.cod_fiscal}</div>}
                </div>
                {!b.activ && <span style={{fontSize:10, padding:'2px 6px', background:G.red+'22', color:G.red, borderRadius:4, fontWeight:600}}>INACTIV</span>}
              </div>
              {(b.contact_email || b.telefon) && (
                <div style={{fontSize:11, color:G.dim, marginBottom:8, display:'flex', flexDirection:'column', gap:2}}>
                  {b.contact_email && <div>📧 {b.contact_email}</div>}
                  {b.telefon && <div>☎ {b.telefon}</div>}
                </div>
              )}
              <div style={{display:'flex', alignItems:'center', gap:8, paddingTop:10, borderTop:`1px solid ${G.border}`}}>
                <span style={{fontSize:11, color:G.dim}}>Contracte:</span>
                <span style={{fontSize:12, fontWeight:700, color: contracteCount(b.id) > 0 ? G.green : G.dim}}>{contracteCount(b.id)}</span>
                {isOwner && (
                  <div style={{marginLeft:'auto', display:'flex', gap:6}}>
                    <button onClick={() => onEdit(b)} style={{...S.btnS, padding:'4px 10px', fontSize:11}}>✏️</button>
                    <button onClick={() => onToggleActiv(b)} style={{...S.btnS, padding:'4px 10px', fontSize:11, color: b.activ ? G.yellow : G.green}}>{b.activ ? '⏸' : '▶'}</button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ══════════════════════════════════════════════════════════
// CONTRACTE SUB-TAB — cu filtre categorie + sens
// ══════════════════════════════════════════════════════════
function ContracteSubTab({ contracte, beneficiari, canWrite, isOwner, onAdd, onGenPrestari, onView, onEdit, onDelete, politeMap = {}, gbeRetinutMap = {} }) {
  // 11.06.2026: alerte polițe pe rând (contracte de încasare active): lipsă GBE / expiră curând
  // 24.06.2026: GBE poate fi acoperit și prin REȚINERE (din IPC), nu doar prin poliță. Dacă
  //             contractul are gbe_tip='retinere' SAU reținut>0 → nu mai e „fără GBE", ci „GBE prin reținere".
  const politeAlerte = (c) => {
    if (c.sens !== 'incasare' || c.status !== 'activ') return []
    const ps = politeMap[c.id] || []
    const out = []
    const azi = aziBucuresti()
    const areGbePolita   = ps.some(p => p.tip === 'GBE' && p.status === 'activa')
    const areGbeRetinere = c.gbe_tip === 'retinere' || Number(gbeRetinutMap[c.id] || 0) > 0
    if (areGbeRetinere && !areGbePolita) out.push({ txt: 'GBE prin reținere', sev: 'green' })
    else if (!areGbePolita)              out.push({ txt: 'fără GBE', sev: 'red' })
    if (!ps.some(p => p.tip === 'CAR' && p.status === 'activa')) out.push({ txt: 'fără CAR', sev: 'orange' })
    for (const p of ps) {
      if (p.status !== 'activa') continue
      // audit 26.12.2026 D4: expirarea EFECTIVĂ (cea mai târzie dată din actele adiționale), pe zi calendaristică în România —
      // polița prelungită prin act nu mai apare „EXPIRATĂ”, iar ziua expirării nu mai devine „expirat” după-amiaza
      const zile = zilePolita(p, azi)
      if (zile == null) continue
      if (zile < 0) out.push({ txt: `${p.tip} EXPIRATĂ`, sev: 'red' })
      else if (zile <= 30) out.push({ txt: `${p.tip} expiră în ${zile}z`, sev: 'orange' })
    }
    return out.slice(0, 3)
  }
  const [search, setSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState('all')
  const [filterCat, setFilterCat] = useState('all')
  const [filterSens, setFilterSens] = useState('incasare')
  const [sortBy, setSortBy] = useState('recent')  // recent | nume | valoare_desc | valoare_asc | termen
  const [expandedId, setExpandedId] = useState(null)

  const benefMap = useMemo(() => Object.fromEntries(beneficiari.map(b => [b.id, b.nume])), [beneficiari])

  const filtered = useMemo(() => {
    let list = contracte
    if (filterStatus !== 'all') list = list.filter(c => c.status === filterStatus)
    if (filterCat   !== 'all') list = list.filter(c => c.categorie === filterCat)
    if (filterSens  !== 'all') list = list.filter(c => c.sens === filterSens)
    if (search.trim()) {
      const s = norm(search)   // normalizat pe diacritice: „Onești" găsește și „Oneşti"/„Onesti"
      list = list.filter(c =>
        norm(c.denumire).includes(s) ||
        norm(c.numar_contract).includes(s) ||
        norm(c.partener_text).includes(s) ||
        norm(benefMap[c.beneficiar_id]).includes(s)
      )
    }
    // Sortare (12.06.2026): copie ca să nu mutez array-ul original
    if (sortBy !== 'recent') {
      list = [...list]
      if (sortBy === 'nume') list.sort((a,b) => (a.denumire||'').localeCompare(b.denumire||'', 'ro', { sensitivity:'base' }))
      else if (sortBy === 'valoare_desc') list.sort((a,b) => Number(b.valoare_lei||0) - Number(a.valoare_lei||0))
      else if (sortBy === 'valoare_asc') list.sort((a,b) => Number(a.valoare_lei||0) - Number(b.valoare_lei||0))
      else if (sortBy === 'termen') list.sort((a,b) => (a.data_termen||'9999-12-31').localeCompare(b.data_termen||'9999-12-31'))
    }
    return list
  }, [contracte, search, filterStatus, filterCat, filterSens, sortBy, benefMap])

  return (
    <div style={{display:'flex', flexDirection:'column', gap:14}}>
      {/* Filtre */}
      <div style={{display:'flex', gap:10, alignItems:'center', flexWrap:'wrap'}}>
        <input placeholder="🔍 Caută contract / beneficiar..." style={{...S.input, flex:1, minWidth:200, maxWidth:280, boxSizing:'border-box'}}
          value={search} onChange={e => setSearch(e.target.value)} />
        <select value={filterCat} onChange={e => setFilterCat(e.target.value)} style={{...S.input, width:'auto', minWidth:160, boxSizing:'border-box'}}>
          <option value="all">📂 Toate categoriile</option>
          {Object.entries(CAT_INFO).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}
        </select>
        <select value={filterSens} onChange={e => setFilterSens(e.target.value)} style={{...S.input, width:'auto', minWidth:140, boxSizing:'border-box'}}>
          <option value="all">↕ Ambele sensuri</option>
          {Object.entries(SENS_INFO).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}
        </select>
        <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} style={{...S.input, width:'auto', minWidth:140, boxSizing:'border-box'}}>
          <option value="all">📊 Toate statusurile</option>
          {Object.entries(STATUS_INFO).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}
        </select>
        <select value={sortBy} onChange={e => setSortBy(e.target.value)} style={{...S.input, width:'auto', minWidth:150, boxSizing:'border-box'}} title="Sortare listă">
          <option value="recent">🕐 Recente</option>
          <option value="nume">🔤 Nume A→Z</option>
          <option value="valoare_desc">💰 Valoare ↓</option>
          <option value="valoare_asc">💰 Valoare ↑</option>
          <option value="termen">⏳ Termen apropiat</option>
        </select>
        {canWrite && <button onClick={onAdd} style={{...S.btnP, marginLeft:'auto', whiteSpace:'nowrap'}}>+ Contract nou</button>}
      </div>

      {filtered.length === 0 ? (
        <div style={{padding:40, textAlign:'center', color:G.muted, fontSize:13, ...S.card}}>
          {search || filterStatus !== 'all' || filterCat !== 'all' || filterSens !== 'all'
            ? '🔍 Niciun rezultat pentru filtrele alese'
            : (canWrite ? '📭 Niciun contract. Apasă „+ Contract nou".' : '📭 Niciun contract înregistrat.')}
        </div>
      ) : (
        <div style={{display:'flex', flexDirection:'column', gap:10}}>
          {filtered.map(c => {
            const si = STATUS_INFO[c.status] || STATUS_INFO.draft
            const ci = CAT_INFO[c.categorie] || CAT_INFO.altele
            const sei = SENS_INFO[c.sens] || SENS_INFO.incasare
            const isExpanded = expandedId === c.id
            return (
              <div key={c.id} style={{...S.card, padding:0, overflow:'hidden'}}>
                {/* Row principal */}
                <div style={{display:'grid', gridTemplateColumns:'auto 1fr auto auto auto auto auto', alignItems:'center', gap:0, padding:'12px 14px', cursor:'pointer'}}
                  onClick={() => onView(c)}
                  onMouseEnter={e => e.currentTarget.style.background = G.bg}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                  
                  {/* Categorie */}
                  <div style={{marginRight:12, fontSize:20}} title={ci.label}>{ci.icon}</div>
                  
                  {/* Info */}
                  <div style={{minWidth:0}}>
                    <div style={{fontSize:13, fontWeight:700, color:G.text, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis'}}>{c.denumire}</div>
                    <div style={{fontSize:11, color:G.muted, marginTop:2}}>
                      {c.numar_contract && <span style={{fontFamily:'monospace'}}>{c.numar_contract} · </span>}
                      {getPartener(c, benefMap)}
                      {c.data_termen && <span> · ⏰ {fmtDate(c.data_termen)}</span>}
                    </div>
                  </div>

                  {/* Valoare */}
                  <div style={{textAlign:'right', fontSize:12, fontWeight:700, color:sei.color, marginRight:12, whiteSpace:'nowrap'}}>
                    {sei.icon} {fmtVal(c)}
                  </div>

                  {/* Status */}
                  <div style={{marginRight:8}}>
                    <span style={{padding:'3px 9px', borderRadius:12, background:si.color+'22', color:si.color, fontSize:10, fontWeight:700, whiteSpace:'nowrap'}}>
                      {si.icon} {si.label}
                    </span>
                  </div>

                  {/* Alerte polițe (GBE/CAR lipsă sau expiră) + GBE prin reținere (verde) */}
                  {politeAlerte(c).length > 0 && (
                    <div style={{display:'flex', gap:4, marginRight:8, flexWrap:'wrap'}}>
                      {politeAlerte(c).map((a, i) => {
                        const col = a.sev === 'red' ? G.red : a.sev === 'green' ? G.green : G.orange
                        return (
                          <span key={i} style={{padding:'3px 8px', borderRadius:10, fontSize:10, fontWeight:800, whiteSpace:'nowrap',
                            background: col + '22', color: col, border: `1px solid ${col}55`}}>
                            {a.sev === 'green' ? '🛡️' : '⚠️'} {a.txt}
                          </span>
                        )
                      })}
                    </div>
                  )}

                  {/* AI icon */}
                  <div style={{marginRight:8, fontSize:20}} title={c.ai_extracted_at ? 'AI extras' : c.pdf_path ? 'PDF fără AI' : 'Fără PDF'}>
                    {c.ai_extracted_at ? '🤖' : c.pdf_path ? '📄' : <span style={{color:G.dim}}>—</span>}
                  </div>

                  {/* Actions */}
                  <div style={{display:'flex', gap:4}} onClick={e => e.stopPropagation()}>
                    {canWrite && c.sens === 'incasare' && c.categorie === 'executie' && (
                      <button onClick={() => onGenPrestari(c)}
                        title="Generează contract prestări servicii (montaj conducte) din acest contract"
                        style={{...S.btnS, padding:'8px 13px', fontSize:16, color:G.blue}}>📄⚡</button>
                    )}
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : c.id)}
                      title="Acte adiționale"
                      style={{...S.btnS, padding:'8px 13px', fontSize:16, color: isExpanded ? G.orange : G.muted}}
                    >📎 {isExpanded ? '▲' : '▼'}</button>
                    <button onClick={() => onView(c)} title="Detalii" style={{...S.btnS, padding:'8px 13px', fontSize:16}}>👁</button>
                    {canWrite && <button onClick={() => onEdit(c)} title="Editează" style={{...S.btnS, padding:'8px 13px', fontSize:16}}>✏️</button>}
                    {isOwner  && <button onClick={() => onDelete(c)} title="Șterge" style={{...S.btnD, padding:'8px 13px', fontSize:16}}>🗑</button>}
                  </div>
                </div>

                {/* Acte adiționale expandable */}
                {isExpanded && (
                  <>
                    <ActeAditionaleSection contractId={c.id} canWrite={canWrite} />
                    <AnexaContractSection contractId={c.id} canWrite={canWrite} />
                    {/* 11.06.2026: polițele vizibile direct din listă (nu doar din View) */}
                    <PoliteSection contractId={c.id} canWrite={canWrite} />
                  </>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ══════════════════════════════════════════════════════════
// ACTE ADIȚIONALE — expandable inline
// ══════════════════════════════════════════════════════════
function ActeAditionaleSection({ contractId, canWrite }) {
  const [acte, setActe] = useState([])
  const [efecte, setEfecte] = useState(null)        // v_contract_efecte_acte: valoare/termen actual
  const [proiect, setProiect] = useState(null)      // executie_proiecte legat (ordin începere)
  const [ordineSistare, setOrdineSistare] = useState([])
  const [dataStartEdit, setDataStartEdit] = useState('')
  const [loading, setLoading] = useState(true)
  const [editAct, setEditAct] = useState(null)
  const [toast, setToast] = useState(null)
  const show = (msg, kind='ok') => { setToast({ msg, kind }); setTimeout(() => setToast(null), 3500) }

  const load = async () => {
    setLoading(true)
    // 11.06.2026: lista UNIFICATĂ — actele introduse în Contracte ȘI cele din Execuție
    const [{ data: acteData }, { data: ef }, { data: pr }] = await Promise.all([
      supabase.from('v_acte_aditionale_toate').select('*').eq('contract_id', contractId).order('data_semnare', { ascending: true }),
      supabase.from('v_contract_efecte_acte').select('*').eq('contract_id', contractId).maybeSingle(),
      supabase.from('executie_proiecte').select('id, cod_intern, data_start').eq('contract_id', contractId).limit(1).maybeSingle(),
    ])
    setActe(acteData || [])
    setEfecte(ef || null)
    setProiect(pr || null)
    setDataStartEdit(pr?.data_start || '')
    if (pr?.id) {
      const { data: os } = await supabase.from('executie_ordine_sistare')
        .select('*').eq('proiect_id', pr.id).eq('activ', true).order('data_sistare', { ascending: true })
      setOrdineSistare(os || [])
    } else setOrdineSistare([])
    setLoading(false)
  }

  useEffect(() => { load() }, [contractId])  // eslint-disable-line react-hooks/exhaustive-deps

  const handleDelete = async act => {
    if (act.sursa !== 'contracte') { show('Actele din Execuție se șterg din modulul Execuție', 'err'); return }
    if (!confirm(`Șterge actul adițional „${act.numar_act}"?`)) return
    const { error } = await supabase.from('contracte_acte_aditionale').delete().eq('id', act.id)
    if (error) show('Eroare: ' + error.message, 'err')
    else { show('✓ Act șters'); load() }
  }

  const handleSaveDataStart = async () => {
    if (!proiect?.id) return
    const { error } = await supabase.from('executie_proiecte')
      .update({ data_start: dataStartEdit || null }).eq('id', proiect.id)
    if (error) show('Eroare: ' + error.message, 'err')
    else { show('✓ Ordin de începere salvat (sincronizat în Execuție)'); load() }
  }

  const valoareInitiala = Number(efecte?.valoare_initiala || 0)
  const valoareActuala = Number(efecte?.valoare_actuala_calc || 0)
  const areModificari = efecte && valoareActuala !== valoareInitiala

  return (
    <div style={{borderTop:`1px solid ${G.border}`, background:G.bg, padding:'12px 16px'}}>
      {toast && (
        <div style={{position:'fixed', bottom:24, left:24, padding:'10px 16px', background: toast.kind==='err' ? G.red : G.green, color:'#fff', borderRadius:8, fontSize:12, fontWeight:600, zIndex:10001}}>{toast.msg}</div>
      )}
      <div style={{display:'flex', alignItems:'center', gap:10, marginBottom:10, flexWrap:'wrap'}}>
        <span style={{fontSize:12, fontWeight:700, color:G.orange}}>📎 Acte adiționale</span>
        <span style={{fontSize:11, color:G.dim}}>({acte.length})</span>
        {areModificari && (
          <span style={{fontSize:11, color:G.purple, fontWeight:700}}>
            Valoare actuală cu acte: {fmtLei(valoareActuala)}
            {efecte?.termen_nou_din_acte ? ` · termen actual: ${fmtDate(efecte.termen_nou_din_acte)}` : ''}
          </span>
        )}
        {canWrite && (
          <button onClick={() => setEditAct({ contract_id: contractId })}
            style={{...S.btnP, padding:'4px 12px', fontSize:11, marginLeft:'auto', background:G.orange}}>
            + Adaugă act
          </button>
        )}
      </div>

      {loading ? (
        <div style={{fontSize:11, color:G.dim}}>⏳ Se încarcă...</div>
      ) : acte.length === 0 ? (
        <div style={{fontSize:11, color:G.dim, fontStyle:'italic'}}>
          Niciun act adițional (în niciun modul). {canWrite ? 'Apasă „+ Adaugă act" pentru a adăuga.' : ''}
        </div>
      ) : (
        <div style={{display:'flex', flexDirection:'column', gap:6}}>
          {acte.map(act => {
            const dinExecutie = act.sursa === 'executie'
            const ti = dinExecutie ? { label:'Act din Execuție', icon:'🏗️', color:G.blue } : (TIP_ACT_INFO[act.tip] || { label:'—', icon:'📄', color:G.muted })
            return (
              <div key={`${act.sursa}-${act.id}`} style={{
                display:'flex', alignItems:'center', gap:10,
                padding:'8px 12px', background:G.surface, borderRadius:7,
                border:`1px solid ${dinExecutie ? G.blue + '44' : G.border}`
              }}>
                <span title={ti.label} style={{fontSize:16, color:ti.color}}>{ti.icon}</span>
                <div style={{flex:1, minWidth:0}}>
                  <div style={{fontSize:12, fontWeight:700, color:G.text}}>
                    {act.numar_act}
                    {dinExecutie && <span style={{fontSize:9, color:G.blue, fontWeight:700, marginLeft:8, padding:'1px 6px', border:`1px solid ${G.blue}66`, borderRadius:6}}>EXECUȚIE</span>}
                  </div>
                  <div style={{fontSize:10, color:G.muted}}>
                    {fmtDate(act.data_semnare)}
                    {act.valoare_noua_lei ? ` · valoare nouă: ${fmtLei(act.valoare_noua_lei)}` : ''}
                    {act.modificare_valoare_lei ? ` · ${Number(act.modificare_valoare_lei) >= 0 ? '+' : ''}${fmtLei(act.modificare_valoare_lei)}` : ''}
                    {act.prelungire_luni ? ` · +${act.prelungire_luni} luni` : ''}
                    {act.data_termen_noua ? ` · termen: ${fmtDate(act.data_termen_noua)}` : ''}
                    {act.descriere ? ` · ${act.descriere}` : ''}
                  </div>
                </div>
                {act.pdf_path && (
                  <button onClick={async () => {
                    const { data } = await supabase.storage.from('contracte-terti').createSignedUrl(act.pdf_path, 600)
                    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
                  }} style={{...S.btnS, padding:'3px 8px', fontSize:10}}>📄 PDF</button>
                )}
                {canWrite && !dinExecutie && (
                  <>
                    <button onClick={() => setEditAct(act)} style={{...S.btnS, padding:'3px 8px', fontSize:10}}>✏️</button>
                    <button onClick={() => handleDelete(act)} style={{...S.btnD, padding:'3px 8px', fontSize:10}}>🗑</button>
                  </>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* 11.06.2026: Ordin de începere + Ordine de sistare (din Execuție, prin proiectul legat) */}
      {proiect && (
        <div style={{marginTop:12, paddingTop:10, borderTop:`1px dashed ${G.border}`}}>
          <div style={{fontSize:12, fontWeight:700, color:G.teal, marginBottom:8}}>
            🚦 Ordine — proiect Execuție: {proiect.cod_intern}
          </div>
          <div style={{display:'flex', alignItems:'center', gap:8, flexWrap:'wrap', marginBottom: ordineSistare.length > 0 ? 8 : 0}}>
            <span style={{fontSize:11, color:G.muted}}>Ordin de începere:</span>
            <input type="date" value={dataStartEdit} onChange={e => setDataStartEdit(e.target.value)}
              disabled={!canWrite}
              style={{background:G.surface, border:`1px solid ${G.border}`, borderRadius:6, color:G.text, padding:'4px 8px', fontSize:11}} />
            {canWrite && dataStartEdit !== (proiect.data_start || '') && (
              <button onClick={handleSaveDataStart} style={{...S.btnP, padding:'4px 10px', fontSize:10, background:G.teal}}>✓ Salvează</button>
            )}
            {!proiect.data_start && !dataStartEdit && <span style={{fontSize:10, color:G.orange}}>⚠️ nesetat — termenul de execuție curge de aici</span>}
          </div>
          {ordineSistare.length > 0 && (
            <div style={{display:'flex', flexDirection:'column', gap:4}}>
              {ordineSistare.map(os => (
                <div key={os.id} style={{fontSize:10.5, color:G.muted, padding:'5px 10px', background:G.surface, borderRadius:6, border:`1px solid ${G.red}33`}}>
                  ⛔ Sistare {os.numar_ordin ? `nr. ${os.numar_ordin}` : ''} · {fmtDate(os.data_sistare)}
                  {os.data_reluare ? ` → reluat ${fmtDate(os.data_reluare)}` : ' · ÎN VIGOARE'}
                  {os.motiv ? ` · ${os.motiv}` : ''}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {editAct && (
        <ActAditionalModal
          item={editAct}
          onClose={() => setEditAct(null)}
          onSaved={() => { setEditAct(null); load(); show('✓ Act adițional salvat') }}
          onError={e => show('Eroare: ' + e, 'err')}
        />
      )}
    </div>
  )
}

// ══════════════════════════════════════════════════════════
// ANEXA LA CONTRACT — cantități & prețuri, cu VERSIONARE prin acte adiționale
// (11.06.2026) Linia modificată de un act rămâne în istoric (activa=false),
// iar versiunea nouă poartă act_aditional_id + linie_inlocuita_id.
// ══════════════════════════════════════════════════════════
function AnexaContractSection({ contractId, canWrite }) {
  const [linii, setLinii] = useState([])
  const [acte, setActe] = useState([])
  const [loading, setLoading] = useState(true)
  const [showIstoric, setShowIstoric] = useState(false)
  const [editLinie, setEditLinie] = useState(null)   // {linie sau {} nou, _modificaPrinAct}
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)
  const [aiImporting, setAiImporting] = useState(false)
  const [toast, setToast] = useState(null)
  const show = (msg, kind='ok') => { setToast({ msg, kind }); setTimeout(() => setToast(null), 3500) }

  const load = async () => {
    setLoading(true)
    const [{ data: l }, { data: a }] = await Promise.all([
      supabase.from('contracte_linii').select('*').eq('contract_id', contractId).order('pozitie', { ascending: true, nullsFirst: false }).order('id'),
      supabase.from('contracte_acte_aditionale').select('id, numar_act, data_semnare').eq('contract_id', contractId).order('data_semnare'),
    ])
    setLinii(l || []); setActe(a || []); setLoading(false)
  }
  useEffect(() => { load() }, [contractId])  // eslint-disable-line react-hooks/exhaustive-deps

  const active = linii.filter(l => l.activa !== false)
  const istoric = linii.filter(l => l.activa === false)
  const totalAnexa = active.reduce((s, l) => s + (Number(l.valoare_totala) || Number(l.cantitate || 0) * Number(l.pret_unitar || 0)), 0)

  const openEdit = (linie) => {
    setEditLinie(linie)
    setForm({
      denumire: linie?.denumire || '', unitate_masura: linie?.unitate_masura || '',
      cantitate: linie?.cantitate ?? '', pret_unitar: linie?.pret_unitar ?? '',
      pozitie: linie?.pozitie ?? (active.length + 1), observatii: linie?.observatii || '',
      act_aditional_id: '',   // dacă e selectat la editare → versionare
    })
  }
  const setF = (k, v) => setForm(p => ({ ...p, [k]: v }))

  const handleSave = async () => {
    if (!form.denumire.trim()) { show('Denumirea articolului e obligatorie', 'err'); return }
    const cant = Number(form.cantitate) || 0
    const pret = Number(form.pret_unitar) || 0
    setSaving(true)
    const payload = {
      contract_id: contractId, denumire: form.denumire.trim(),
      unitate_masura: form.unitate_masura || null,
      cantitate: cant, pret_unitar: pret,
      valoare_totala: Math.round(cant * pret * 100) / 100,
      pozitie: form.pozitie !== '' ? Number(form.pozitie) : null,
      observatii: form.observatii || null,
    }
    let error
    if (editLinie?.id && form.act_aditional_id) {
      // VERSIONARE: linia veche → istoric; inserăm versiunea nouă legată de act
      const r1 = await supabase.from('contracte_linii').update({ activa: false }).eq('id', editLinie.id)
      error = r1.error
      if (!error) {
        const r2 = await supabase.from('contracte_linii').insert({
          ...payload, activa: true,
          act_aditional_id: Number(form.act_aditional_id),
          linie_inlocuita_id: editLinie.id,
        })
        error = r2.error
      }
    } else if (editLinie?.id) {
      // corecție simplă (typo etc.) — fără versionare
      const r = await supabase.from('contracte_linii').update(payload).eq('id', editLinie.id)
      error = r.error
    } else {
      const r = await supabase.from('contracte_linii').insert({ ...payload, activa: true })
      error = r.error
    }
    setSaving(false)
    if (error) { show('Eroare: ' + error.message, 'err'); return }
    show(editLinie?.id && form.act_aditional_id ? '✓ Linie actualizată prin act adițional (versiunea veche în istoric)' : '✓ Linie salvată')
    setEditLinie(null); setForm(null); load()
  }

  const handleDelete = async (l) => {
    if (!confirm(`Șterge linia „${l.denumire}"?`)) return
    const { error } = await supabase.from('contracte_linii').delete().eq('id', l.id)
    if (error) show('Eroare: ' + error.message, 'err')
    else { show('✓ Linie ștearsă'); load() }
  }

  const actLabel = id => { const a = acte.find(x => x.id === id); return a ? a.numar_act : `act #${id}` }

  // 11.06.2026: import anexa din PDF cu extracție AI (edge function parse-anexa-pdf)
  const handleImportPdf = async (file) => {
    if (!file) return
    if (file.type !== 'application/pdf') { show('Doar fișiere PDF', 'err'); return }
    if (file.size > 10 * 1024 * 1024) { show('PDF prea mare (max 10MB)', 'err'); return }
    setAiImporting(true)
    try {
      const path = `anexe/${contractId}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
      const { error: upErr } = await supabase.storage.from('contracte-terti').upload(path, file, { upsert: false })
      if (upErr) throw new Error('Upload: ' + upErr.message)
      const { data: { session } } = await supabase.auth.getSession()
      const resp = await fetch(`${supabase.supabaseUrl}/functions/v1/parse-anexa-pdf`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${session?.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ contract_id: contractId, pdf_path: path }),
      })
      const result = await resp.json()
      if (!resp.ok) throw new Error(result.error || `HTTP ${resp.status}`)
      show(`🤖 ${result.inserted} linii importate din anexă (confidence ${result.confidence}%${result.moneda_detectata ? ' · ' + result.moneda_detectata : ''}) — verifică-le!`)
      load()
    } catch (e) {
      show('Import AI eșuat: ' + e.message, 'err')
    }
    setAiImporting(false)
  }

  return (
    <div style={{borderTop:`1px solid ${G.border}`, background:G.bg, padding:'12px 16px'}}>
      {toast && (
        <div style={{position:'fixed', bottom:24, left:24, padding:'10px 16px', background: toast.kind==='err' ? G.red : G.green, color:'#fff', borderRadius:8, fontSize:12, fontWeight:600, zIndex:10001}}>{toast.msg}</div>
      )}
      <div style={{display:'flex', alignItems:'center', gap:10, marginBottom:10, flexWrap:'wrap'}}>
        <span style={{fontSize:12, fontWeight:700, color:G.teal}}>📋 Anexă la contract — cantități & prețuri</span>
        <span style={{fontSize:11, color:G.dim}}>({active.length} articole)</span>
        {totalAnexa > 0 && <span style={{fontSize:11, fontWeight:700, color:G.green}}>Total anexă: {fmtLei(totalAnexa)}</span>}
        {istoric.length > 0 && (
          <button onClick={() => setShowIstoric(v => !v)} style={{...S.btnS, padding:'3px 10px', fontSize:10, color:G.muted}}>
            {showIstoric ? 'Ascunde istoricul' : `Istoric (${istoric.length})`}
          </button>
        )}
        {canWrite && (
          <div style={{marginLeft:'auto', display:'flex', gap:6}}>
            <label style={{...S.btnS, padding:'6px 12px', fontSize:11, color:G.purple, borderColor:G.purple+'66', cursor: aiImporting ? 'wait' : 'pointer', opacity: aiImporting ? .6 : 1}}>
              {aiImporting ? '🤖 AI extrage...' : '🤖 Import anexă PDF'}
              <input type="file" accept="application/pdf" style={{display:'none'}} disabled={aiImporting}
                onChange={e => { handleImportPdf(e.target.files?.[0]); e.target.value = '' }} />
            </label>
            <button onClick={() => openEdit(null)} style={{...S.btnP, padding:'6px 12px', fontSize:11, background:G.teal}}>
              + Adaugă linie
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div style={{fontSize:11, color:G.dim}}>⏳ Se încarcă...</div>
      ) : active.length === 0 ? (
        <div style={{fontSize:11, color:G.dim, fontStyle:'italic'}}>Nicio linie în anexă. {canWrite ? 'Apasă „+ Adaugă linie".' : ''}</div>
      ) : (
        <div style={{overflowX:'auto'}}>
          <table style={{width:'100%', borderCollapse:'collapse', fontSize:11}}>
            <thead>
              <tr style={{color:G.dim, textAlign:'left'}}>
                <th style={{padding:'4px 6px'}}>#</th>
                <th style={{padding:'4px 6px'}}>Articol</th>
                <th style={{padding:'4px 6px'}}>UM</th>
                <th style={{padding:'4px 6px', textAlign:'right'}}>Cantitate</th>
                <th style={{padding:'4px 6px', textAlign:'right'}}>Preț unitar</th>
                <th style={{padding:'4px 6px', textAlign:'right'}}>Valoare</th>
                <th style={{padding:'4px 6px'}}></th>
              </tr>
            </thead>
            <tbody>
              {active.map(l => (
                <tr key={l.id} style={{borderTop:`1px solid ${G.border}`}}>
                  <td style={{padding:'5px 6px', color:G.dim}}>{l.pozitie ?? '—'}</td>
                  <td style={{padding:'5px 6px', color:G.text, fontWeight:600}}>
                    {l.denumire}
                    {l.act_aditional_id && <span title={`Modificat prin ${actLabel(l.act_aditional_id)}`} style={{fontSize:9, color:G.orange, fontWeight:700, marginLeft:6, padding:'1px 5px', border:`1px solid ${G.orange}66`, borderRadius:5}}>AA {actLabel(l.act_aditional_id)}</span>}
                  </td>
                  <td style={{padding:'5px 6px', color:G.muted}}>{l.unitate_masura || '—'}</td>
                  <td style={{padding:'5px 6px', textAlign:'right', color:G.text}}>{Number(l.cantitate || 0).toLocaleString('ro-RO')}</td>
                  <td style={{padding:'5px 6px', textAlign:'right', color:G.text}}>{Number(l.pret_unitar || 0).toLocaleString('ro-RO', {maximumFractionDigits:2})}</td>
                  <td style={{padding:'5px 6px', textAlign:'right', color:G.green, fontWeight:700}}>{fmtLei(l.valoare_totala ?? (Number(l.cantitate||0) * Number(l.pret_unitar||0)))}</td>
                  <td style={{padding:'5px 6px', whiteSpace:'nowrap'}}>
                    {canWrite && (
                      <>
                        <button onClick={() => openEdit(l)} style={{...S.btnS, padding:'2px 7px', fontSize:10}}>✏️</button>{' '}
                        <button onClick={() => handleDelete(l)} style={{...S.btnD, padding:'2px 7px', fontSize:10}}>🗑</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showIstoric && istoric.length > 0 && (
        <div style={{marginTop:8, padding:'8px 10px', background:G.surface, borderRadius:7, border:`1px dashed ${G.border}`}}>
          <div style={{fontSize:10, fontWeight:700, color:G.muted, marginBottom:6}}>🕓 ISTORIC (versiuni înlocuite)</div>
          {istoric.map(l => (
            <div key={l.id} style={{fontSize:10.5, color:G.dim, padding:'3px 0', textDecoration:'line-through'}}>
              {l.denumire} · {Number(l.cantitate||0).toLocaleString('ro-RO')} {l.unitate_masura || ''} × {Number(l.pret_unitar||0).toLocaleString('ro-RO')} = {fmtLei(l.valoare_totala)}
            </div>
          ))}
        </div>
      )}

      {form && (
        <div onClick={() => { setEditLinie(null); setForm(null) }} style={{position:'fixed', inset:0, background:'#000000cc', zIndex:10000, display:'flex', alignItems:'center', justifyContent:'center', padding:16}}>
          <div onClick={e => e.stopPropagation()} style={{...S.card, borderRadius:12, padding:20, width:'100%', maxWidth:520}}>
            <div style={{fontSize:14, fontWeight:800, color:G.text, marginBottom:14}}>
              {editLinie?.id ? '✏️ Editare linie anexă' : '➕ Linie nouă în anexă'}
            </div>
            <div style={{display:'grid', gridTemplateColumns:'2fr 1fr', gap:10, marginBottom:10}}>
              <div>
                <label style={{fontSize:10, color:G.muted, display:'block', marginBottom:3}}>ARTICOL *</label>
                <input value={form.denumire} onChange={e => setF('denumire', e.target.value)} style={S.input} />
              </div>
              <div>
                <label style={{fontSize:10, color:G.muted, display:'block', marginBottom:3}}>UM</label>
                <input value={form.unitate_masura} onChange={e => setF('unitate_masura', e.target.value)} placeholder="ml / buc / mp" style={S.input} />
              </div>
            </div>
            <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:10, marginBottom:10}}>
              <div>
                <label style={{fontSize:10, color:G.muted, display:'block', marginBottom:3}}>CANTITATE</label>
                <input type="number" value={form.cantitate} onChange={e => setF('cantitate', e.target.value)} style={S.input} />
              </div>
              <div>
                <label style={{fontSize:10, color:G.muted, display:'block', marginBottom:3}}>PREȚ UNITAR</label>
                <input type="number" value={form.pret_unitar} onChange={e => setF('pret_unitar', e.target.value)} style={S.input} />
              </div>
              <div>
                <label style={{fontSize:10, color:G.muted, display:'block', marginBottom:3}}>POZIȚIE</label>
                <input type="number" value={form.pozitie} onChange={e => setF('pozitie', e.target.value)} style={S.input} />
              </div>
            </div>
            <div style={{fontSize:11, color:G.green, fontWeight:700, marginBottom:10}}>
              Valoare: {fmtLei((Number(form.cantitate)||0) * (Number(form.pret_unitar)||0))}
            </div>
            <div style={{marginBottom:10}}>
              <label style={{fontSize:10, color:G.muted, display:'block', marginBottom:3}}>OBSERVAȚII</label>
              <input value={form.observatii} onChange={e => setF('observatii', e.target.value)} style={S.input} />
            </div>
            {editLinie?.id && (
              <div style={{marginBottom:14, padding:10, background:G.bg, borderRadius:8, border:`1px dashed ${G.orange}66`}}>
                <label style={{fontSize:10, color:G.orange, fontWeight:700, display:'block', marginBottom:4}}>📎 MODIFICARE PRIN ACT ADIȚIONAL (opțional)</label>
                <select value={form.act_aditional_id} onChange={e => setF('act_aditional_id', e.target.value)} style={S.input}>
                  <option value="">— corecție simplă, fără versionare —</option>
                  {acte.map(a => <option key={a.id} value={a.id}>{a.numar_act} ({fmtDate(a.data_semnare)})</option>)}
                </select>
                <div style={{fontSize:10, color:G.dim, marginTop:4}}>
                  Dacă selectezi un act: versiunea veche a liniei rămâne în istoric, iar cea nouă apare marcată cu actul.
                </div>
              </div>
            )}
            <div style={{display:'flex', justifyContent:'flex-end', gap:8}}>
              <button onClick={() => { setEditLinie(null); setForm(null) }} style={{...S.btnS, fontSize:12}} disabled={saving}>Anulează</button>
              <button onClick={handleSave} disabled={saving} style={{...S.btnP, fontSize:12, background:G.teal, opacity:saving?.6:1}}>{saving ? '⏳' : '✓ Salvează'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ══════════════════════════════════════════════════════════
// CONTRACT MODAL — cu categorie + sens + partener_text
// ══════════════════════════════════════════════════════════
function ContractModal({ item, beneficiari, onClose, onSaved, onError, onAiSuccess }) {
  // Jakarinos r3 P2 (#709): id-ul contractului stă în starea editorului. După un INSERT reușit se reține imediat,
  // ca o salvare repetată (modal rămas deschis după o eroare la legare) să facă UPDATE, nu un al doilea INSERT.
  const [idContract, setIdContract] = useState(item.id || null)
  const isNew = !idContract
  // formularul încă deschis (L24): verificarea numărului e asincronă; închis între timp = nu se mai salvează nimic
  const deschis = useRef(true)
  useEffect(() => { deschis.current = true; return () => { deschis.current = false } }, [])
  const fCurent = useRef(null)   // ultima stare a formularului (setată la fiecare randare), ca verificarea asincronă să vadă o modificare făcută între timp
  const [f, setF] = useState({
    beneficiar_id: item.beneficiar_id || '',
    partener_text: item.partener_text || '',
    numar_contract: item.numar_contract || '',
    denumire: item.denumire || '',
    categorie: item.categorie || 'executie',
    sens: item.sens || 'incasare',
    valoare_lei: item.valoare_lei ?? '',
    valoare_eur: item.valoare_eur ?? '',
    // TKT-2026-0215
    tarif_valoare: item.tarif_valoare ?? '',
    tarif_unitate: item.tarif_unitate || 'luna',
    tarif_moneda: item.tarif_moneda || 'RON',
    tarif_descriere: item.tarif_descriere || '',
    data_semnare: item.data_semnare || '',
    termen_executie_zile: item.termen_executie_zile || '',
    data_termen: item.data_termen || '',
    pdf_path: item.pdf_path || '',
    status: item.status || 'draft',
    observatii: item.observatii || '',
    contact_factura_nume: item.contact_factura_nume || '',
    contact_factura_email: item.contact_factura_email || '',
    contact_factura_telefon: item.contact_factura_telefon || '',
    contact_mng_nume: item.contact_mng_nume || '',
    contact_mng_email: item.contact_mng_email || '',
    contact_mng_telefon: item.contact_mng_telefon || '',
    contact_resp_exec_nume: item.contact_resp_exec_nume || '',
    contact_resp_exec_email: item.contact_resp_exec_email || '',
    contact_resp_exec_telefon: item.contact_resp_exec_telefon || '',
    santiere_ids: (item.santiere_ids || []).map(Number),
  })
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [aiLoading, setAiLoading] = useState(false)
  // Mod partener: 'beneficiar' (din lista) sau 'text' (ad-hoc)
  const [partenerMode, setPartenerMode] = useState(item.partener_text ? 'text' : 'beneficiar')
  const [modValoare, setModValoare] = useState(!Number(item.valoare_lei) && !Number(item.valoare_eur) && Number(item.tarif_valoare) > 0 ? 'tarif' : 'total')
  // Drag & drop PDF
  const [dragOver, setDragOver] = useState(false)
  // Link la Șantier (site_id) → auto-găsit proiect Execuție
  const [siteLista, setSiteLista]         = useState([])
  const [siteIdSelectat, setSiteIdSelectat] = useState('')
  // Alias pentru compatibilitate cu codul de salvare existent
  const proiecteExec = siteLista
  const proiectExecId = siteIdSelectat   // ⚠️ acum e site_id, nu project_id
  const setProiectExecId = setSiteIdSelectat
  // TKT-2026-0333 (Jakarinos r1 P2 pe #709): proiectul legat deja (după contract_id, cu sau fără șantier)
  // și cererea explicită de dezlegare — fără ele, salvarea dezlega proiectele fără șantier
  const [proiectLegat, setProiectLegat] = useState(null)
  const [dezleagaCerut, setDezleagaCerut] = useState(false)
  // Jakarinos r2 P2: „citire eșuată” ≠ „nicio legătură”. 'in_curs' | 'ok' | 'eroare' — cât nu e 'ok', salvarea
  // nu atinge legătura, șantierul nu se ghicește și câmpul Șantier e blocat (până la o citire reușită)
  const [stareLegatura, setStareLegatura] = useState(isNew ? 'ok' : 'in_curs')
  // instantaneul stărilor din care se construiește salvarea (verificarea asincronă a numărului îl compară, L24)
  fCurent.current = [f, partenerMode, modValoare, siteIdSelectat, proiectLegat, dezleagaCerut, stareLegatura]
  const [eroareLegatura, setEroareLegatura] = useState(null)

  // Proiectul legat se caută după contract_id (cu sau fără șantier); șantierul lui (sau cel ghicit după denumire,
  // doar dacă nu e nimic legat) precompletează câmpul
  const citesteLegatura = async (sites) => {
    setStareLegatura('in_curs'); setEroareLegatura(null)
    let citire = null
    if (!isNew) {
      try {
        citire = await supabase
          .from('executie_proiecte')
          .select('id, cod_intern, nume, site_id')
          .eq('contract_id', idContract)
          .maybeSingle()
      } catch (e) { citire = { data: null, error: { message: e?.message || String(e) } } }
    }
    const st = stareLegaturaDinCitire({ isNew, citire })
    setProiectLegat(st.proiectLegat)
    setEroareLegatura(st.eroare)
    setStareLegatura(st.stare)
    const site = santierInitial({ stare: st.stare, proiectLegat: st.proiectLegat, categorie: f.categorie, denumire: f.denumire, sites })
    if (site) setSiteIdSelectat(site)
  }

  // Încarcă SITES (nu executie_proiecte) + detectează linkul curent
  useEffect(() => {
    const loadSites = async () => {
      // Încarcă toate șantierele active (fără Sediu)
      const { data: sites } = await supabase
        .from('sites')
        .select('id, name')
        .not('name', 'ilike', '%sediu%')
        .order('name')
      setSiteLista(sites || [])
      await citesteLegatura(sites || [])
    }
    loadSites()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const handleUpload = async file => {
    if (saving) return   // în timpul salvării nu se schimbă PDF-ul (nici prin tragere în zona PDF, care nu e câmp de formular)
    if (!file) return
    if (file.size > 20 * 1024 * 1024) return onError('PDF prea mare (max 20MB)')
    if (file.type !== 'application/pdf') return onError('Doar fișiere PDF')
    setUploading(true)
    const ts = new Date().toISOString().replace(/[:.]/g, '-')
    const path = `${idContract || 'new'}/${ts}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
    const { error } = await supabase.storage.from('contracte-terti').upload(path, file, { upsert: false })
    setUploading(false)
    if (error) return onError(`Upload eșuat: ${error.message}`)
    setF({...f, pdf_path: path})
  }

  const handleDrop = e => {
    e.preventDefault(); setDragOver(false)
    const file = e.dataTransfer?.files?.[0]
    if (file) handleUpload(file)
  }

  const handleSaveAndAi = async (alsoAi = false) => {
    if (!f.denumire.trim()) return onError('Denumirea e obligatorie')
    if (partenerMode === 'beneficiar' && !f.beneficiar_id) return onError('Selectează beneficiar')
    if (partenerMode === 'text' && !f.partener_text.trim()) return onError('Completează partenerul')
    const valori = valoriContract(f, modValoare)
    if (valori.error) return onError(valori.error)
    setSaving(true)
    // instantaneul TUTUROR stărilor din care se construiește salvarea (câmpuri, mod partener, mod valoare, legătura cu Execuția), luat la click;
    // reverificat după fiecare așteptare și imediat înaintea scrierii (L24): o schimbare (inclusiv o citire asincronă a legăturii) = nu se scrie
    const laClick = fCurent.current
    const neschimbat = () => fCurent.current.length === laClick.length && fCurent.current.every((v, i) => Object.is(v, laClick[i]))
    // Contract nou cu același număr ca unul ACTIV: avertisment + confirmare (nu blochează; citire eșuată = întreabă)
    if (!idContract) {
      // valid = formularul e deschis ȘI neschimbat față de ce s-a verificat (altfel s-ar salva valorile vechi, L24)
      const esteValid = () => deschis.current && neschimbat()
      let continua
      try { continua = await confirmaNrContractNou(supabase, f.numar_contract, t => window.confirm(t), esteValid) }
      catch (e) { if (deschis.current) { setSaving(false); onError('Verificarea numărului de contract a eșuat: ' + (e?.message || e)) } return }
      if (!deschis.current) return   // formularul s-a închis în timpul verificării: nimic salvat
      if (!neschimbat()) { setSaving(false); onError('Formularul s-a modificat în timpul verificării numărului: apasă din nou Salvează.'); return }
      if (!continua) { setSaving(false); return }
    }
    const payload = {
      beneficiar_id: partenerMode === 'beneficiar' && f.beneficiar_id ? Number(f.beneficiar_id) : null,
      partener_text: partenerMode === 'text' ? f.partener_text.trim() : null,
      numar_contract: f.numar_contract.trim() || null,
      denumire: f.denumire.trim(),
      categorie: f.categorie,
      sens: f.sens,
      ...valori.payload,
      data_semnare: f.data_semnare || null,
      termen_executie_zile: f.termen_executie_zile ? Number(f.termen_executie_zile) : null,
      data_termen: f.data_termen || null,
      status: f.status || 'draft',
      observatii: (f.observatii || '').trim() || null,
      contact_factura_nume: f.contact_factura_nume.trim() || null,
      contact_factura_email: f.contact_factura_email.trim() || null,
      contact_factura_telefon: f.contact_factura_telefon.trim() || null,
      contact_mng_nume: f.contact_mng_nume.trim() || null,
      contact_mng_email: f.contact_mng_email.trim() || null,
      contact_mng_telefon: f.contact_mng_telefon.trim() || null,
      contact_resp_exec_nume: f.contact_resp_exec_nume.trim() || null,
      contact_resp_exec_email: f.contact_resp_exec_email.trim() || null,
      contact_resp_exec_telefon: f.contact_resp_exec_telefon.trim() || null,
      pdf_path: f.pdf_path || null,
      // Multi-șantier (12.06.2026): contractele de furnizare/prestări deservesc mai multe lucrări
      santiere_ids: f.santiere_ids.length ? f.santiere_ids : null,
      site_id: f.santiere_ids[0] || null,
      // TKT-2026-0077: inclusiv la schimbarea categoriei unui comodat existent.
      ...(['furnizare_materiale', 'prestari_servicii', 'comodat'].includes(f.categorie)
        ? { tip_contract:f.categorie }
        : item.tip_contract === 'comodat' ? { tip_contract:'prestari_servicii' } : {}),
    }
    // ─── Contract (INSERT o singură dată, apoi UPDATE pe același id) + Sincronizare Șantier → Proiect Execuție ───
    // Logica stă în executieContractLegatura.js (testată cu client fals): id-ul nou se reține imediat după INSERT
    // (setIdContract), fiecare pas de legare își verifică eroarea, „dezlegat” apare doar la succes, iar legătura
    // necitită (eroare / în curs) nu se atinge. Butonul rămâne blocat (saving) până se termină și legarea.
    let rez
    try {
      let creatDe = null
      if (!idContract) { const { data: { user } } = await supabase.auth.getUser(); creatDe = user?.id ?? null }
      if (!deschis.current) { rez = null; return }   // formularul închis în timpul ultimei așteptări: nu se mai scrie nimic
      if (!neschimbat()) { setSaving(false); onError('Formularul s-a actualizat în timpul salvării (de ex. legătura cu șantierul): verifică și apasă din nou Salvează.'); return }
      rez = await salveazaContractSiLegatura(supabase, {
        idCurent: idContract, payload, creatDe, laInserat: setIdContract,
        legatura: {
          categorie: f.categorie, siteSelectat: proiectExecId, proiectLegat, dezleagaCerut, stareLegatura,
          dateSync: {
            nr_contract:   f.numar_contract.trim() || null,
            data_contract: f.data_semnare || null,
            valoare_lei:   payload.valoare_lei,
            valoare_eur:   payload.valoare_eur,
          },
        },
      })
    } catch (e) {
      setSaving(false)
      return onError(`Salvarea nu s-a încheiat (${e?.message || e}). Verifică lista de contracte înainte să salvezi din nou.`)
    }
    setSaving(false)
    if (rez.eroareContract) return onError(rez.eroareContract.message)
    const contractId = rez.id
    const rezLegatura = rez.legatura
    if (rezLegatura.dezlegat) { setProiectLegat(null); setDezleagaCerut(false) }
    if (rezLegatura.mesaj) {
      onError(rezLegatura.mesaj)
      setSaving(false)
      return
    }

    if (alsoAi && f.pdf_path) {
      setAiLoading(true)
      const { data: { session } } = await supabase.auth.getSession()
      try {
        const resp = await fetch(`${supabase.supabaseUrl}/functions/v1/parse-contract-pdf`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${session?.access_token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ contract_id: contractId, pdf_path: f.pdf_path })
        })
        const result = await resp.json()
        setAiLoading(false)
        if (!resp.ok) return onError(`AI parser eroare: ${result.error || resp.status}`)
        onAiSuccess()
      } catch (e) {
        setAiLoading(false)
        onError(`AI parser exception: ${e.message}`)
      }
    } else { onSaved() }
  }

  return (
    <ModalShell title={isNew ? '+ Contract nou' : `✏️ ${item.denumire || f.denumire}`} onClose={onClose} wide>
      {/* cât timp se salvează (inclusiv verificarea asincronă a numărului) formularul e blocat: nu se poate edita ce urmează să fie scris (L24) */}
      <fieldset disabled={saving} style={{border:0, margin:0, padding:0, minWidth:0}}>
      <div style={{display:'flex', flexDirection:'column', gap:14}}>
        {/* Categorie + Sens */}
        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:12}}>
          <div>
            <label style={S.lbl}>Categorie</label>
            <select style={S.input} value={f.categorie} onChange={e => setF({...f, categorie:e.target.value})}>
              {Object.entries(CAT_INFO).map(([k,v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}
            </select>
          </div>
          <div>
            <label style={S.lbl}>Sens financiar</label>
            <select style={S.input} value={f.sens} onChange={e => setF({...f, sens:e.target.value})}>
              {Object.entries(SENS_INFO).map(([k,v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}
            </select>
          </div>
        </div>

        {/* Partener */}
        <div>
          <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:4}}>
            <label style={S.lbl}>Partener <span style={{color:G.red}}>*</span></label>
            <div style={{display:'flex', gap:6}}>
              <button onClick={() => setPartenerMode('beneficiar')}
                style={{padding:'2px 8px', borderRadius:5, border:'none', cursor:'pointer', fontSize:10, fontWeight:700,
                  background: partenerMode==='beneficiar' ? G.orange : G.border2, color: partenerMode==='beneficiar' ? '#fff' : G.muted}}>
                Din lista
              </button>
              <button onClick={() => setPartenerMode('text')}
                style={{padding:'2px 8px', borderRadius:5, border:'none', cursor:'pointer', fontSize:10, fontWeight:700,
                  background: partenerMode==='text' ? G.orange : G.border2, color: partenerMode==='text' ? '#fff' : G.muted}}>
                Liber
              </button>
            </div>
          </div>
          {partenerMode === 'beneficiar' ? (
            <select style={S.input} value={f.beneficiar_id} onChange={e => setF({...f, beneficiar_id:e.target.value})}>
              <option value="">— Selectează din lista beneficiari —</option>
              {beneficiari.filter(b => b.activ).map(b => <option key={b.id} value={b.id}>{b.nume}</option>)}
            </select>
          ) : (
            <input style={S.input} value={f.partener_text} onChange={e => setF({...f, partener_text:e.target.value})}
              placeholder="Denumire firmă furnizor / prestator / partener ad-hoc" />
          )}
        </div>

        {/* Nr contract + Denumire */}
        <div style={{display:'grid', gridTemplateColumns:'1fr 2fr', gap:12}}>
          <div>
            <label style={S.lbl}>Număr contract</label>
            <input style={S.input} value={f.numar_contract} onChange={e => setF({...f, numar_contract:e.target.value})} placeholder="12345/2026" />
          </div>
          <div>
            <label style={S.lbl}>Denumire <span style={{color:G.red}}>*</span></label>
            <input style={S.input} value={f.denumire} onChange={e => setF({...f, denumire:e.target.value})} placeholder="Obiectul contractului" />
          </div>
        </div>

        {/* TKT-2026-0215: se salvează alternativa selectată. */}
        <div style={{display:'flex', gap:14, flexWrap:'wrap'}}>
          {[['total', 'Valoare totală'], ['tarif', 'Tarif (preț pe unitate)']].map(([v, label]) => <label key={v} style={{fontSize:13}}>
            <input type="radio" name="mod-valoare-contract" checked={modValoare === v} onChange={() => setModValoare(v)} /> {label}
          </label>)}
        </div>
        <div style={{fontSize:11, color:G.muted}}>La salvare se păstrează varianta selectată. {f.categorie === 'comodat' ? 'Pentru comodat, valoarea este opțională.' : ''}</div>
        {modValoare === 'total' ? <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:12}}>
          <div>
            <label style={S.lbl}>Valoare LEI (RON)</label>
            <input type="number" style={S.input} value={f.valoare_lei} onChange={e => setF({...f, valoare_lei:e.target.value})} placeholder="1500000" />
          </div>
          <div>
            <label style={S.lbl}>Valoare EUR</label>
            <input type="number" style={S.input} value={f.valoare_eur} onChange={e => setF({...f, valoare_eur:e.target.value})} placeholder="300000" />
          </div>
        </div>

        : <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:12}}>
          <label style={S.lbl}>Tarif<input style={S.input} type="number" min="0" step="any" value={f.tarif_valoare} onChange={e => setF({...f, tarif_valoare:e.target.value})} placeholder="500" /></label>
          <label style={S.lbl}>Unitate<select style={S.input} value={f.tarif_unitate} onChange={e => setF({...f, tarif_unitate:e.target.value})}>{Object.entries(TARIF_UNITATI).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></label>
          <label style={S.lbl}>Monedă<select style={S.input} value={f.tarif_moneda} onChange={e => setF({...f, tarif_moneda:e.target.value})}><option value="RON">RON</option><option value="EUR">EUR</option></select></label>
          <label style={S.lbl}>Descriere serviciu<input style={S.input} value={f.tarif_descriere} onChange={e => setF({...f, tarif_descriere:e.target.value})} placeholder="abonament mentenanță" /></label>
        </div>}

        {/* Date */}
        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:12}}>
          <div>
            <label style={S.lbl}>Data semnare</label>
            <input type="date" style={S.input} value={f.data_semnare} onChange={e => setF({...f, data_semnare:e.target.value})} />
          </div>
          <div>
            <label style={S.lbl}>Termen (zile)</label>
            <input type="number" style={S.input} value={f.termen_executie_zile} onChange={e => setF({...f, termen_executie_zile:e.target.value})} placeholder="180" />
          </div>
          <div>
            <label style={S.lbl}>Data termen</label>
            <input type="date" style={S.input} value={f.data_termen} onChange={e => setF({...f, data_termen:e.target.value})} />
          </div>
        </div>

        <div>
          <label style={S.lbl}>Status</label>
          <select style={S.input} value={f.status} onChange={e => setF({...f, status:e.target.value})}>
            {Object.entries(STATUS_INFO).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}
          </select>
        </div>

        <div>
          <label style={S.lbl}>Observații</label>
          <textarea style={{...S.input, minHeight:50, fontFamily:'inherit', resize:'vertical'}} value={f.observatii} onChange={e => setF({...f, observatii:e.target.value})} />
        </div>

        {/* ── 📇 Persoane de contact beneficiar (pe contract, pot diferi per lucrare) ── */}
        <div style={{padding:12, background:G.surface, border:`1px solid ${G.blue}33`, borderRadius:8}}>
          <label style={{...S.lbl, color:G.blue}}>📇 Persoane de contact (beneficiar)</label>
          <div style={{fontSize:10, color:G.dim, marginBottom:8}}>
            Se completează pe contract (pot diferi per lucrare). „Responsabil primire factură" pre-completează automat factura emisă pe acest contract.
          </div>
          <div style={{marginBottom:10}}>
            <div style={{fontSize:11, fontWeight:700, color:G.text, marginBottom:4}}>📄 Responsabil primire factură</div>
            <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:8}}>
              <input style={S.input} value={f.contact_factura_nume} onChange={e=>setF({...f, contact_factura_nume:e.target.value})} placeholder="Nume" />
              <input style={S.input} value={f.contact_factura_email} onChange={e=>setF({...f, contact_factura_email:e.target.value})} placeholder="Email" />
              <input style={S.input} value={f.contact_factura_telefon} onChange={e=>setF({...f, contact_factura_telefon:e.target.value})} placeholder="Telefon" />
            </div>
          </div>
          <div style={{marginBottom:10}}>
            <div style={{fontSize:11, fontWeight:700, color:G.text, marginBottom:4}}>👤 Manager de proiect</div>
            <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:8}}>
              <input style={S.input} value={f.contact_mng_nume} onChange={e=>setF({...f, contact_mng_nume:e.target.value})} placeholder="Nume" />
              <input style={S.input} value={f.contact_mng_email} onChange={e=>setF({...f, contact_mng_email:e.target.value})} placeholder="Email" />
              <input style={S.input} value={f.contact_mng_telefon} onChange={e=>setF({...f, contact_mng_telefon:e.target.value})} placeholder="Telefon" />
            </div>
          </div>
          <div>
            <div style={{fontSize:11, fontWeight:700, color:G.text, marginBottom:4}}>🛠️ Responsabil din execuție</div>
            <div style={{display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:8}}>
              <input style={S.input} value={f.contact_resp_exec_nume} onChange={e=>setF({...f, contact_resp_exec_nume:e.target.value})} placeholder="Nume" />
              <input style={S.input} value={f.contact_resp_exec_email} onChange={e=>setF({...f, contact_resp_exec_email:e.target.value})} placeholder="Email" />
              <input style={S.input} value={f.contact_resp_exec_telefon} onChange={e=>setF({...f, contact_resp_exec_telefon:e.target.value})} placeholder="Telefon" />
            </div>
          </div>
        </div>

          {/* ── 📍 Șantier asociat → sincronizare automată cu Proiect Execuție ── */}
        {/* ── 📦 Șantiere deservite — multi-select pentru furnizare materiale / prestări servicii (12.06.2026) ── */}
        {['furnizare_materiale','prestari_servicii','comodat'].includes(f.categorie) && (
          <div style={{padding:12, background:G.surface, border:`1px solid ${G.orange}33`, borderRadius:8}}>
            <label style={{...S.lbl, color:G.orange}}>📍 Șantiere deservite (selectare multiplă)</label>
            <div style={{fontSize:10, color:G.dim, marginBottom:6}}>
              Contractul se descarcă pe lucrări prin comenzile furnizor — selectează toate șantierele pe care le deservește.
            </div>
            <div style={{display:'flex', flexWrap:'wrap', gap:6, maxHeight:120, overflowY:'auto'}}>
              {siteLista.map(s => {
                const on = f.santiere_ids.includes(Number(s.id))
                return (
                  <button key={s.id} type="button" onClick={() => setF(prev => ({
                    ...prev,
                    santiere_ids: prev.santiere_ids.includes(Number(s.id))
                      ? prev.santiere_ids.filter(x => x !== Number(s.id))
                      : [...prev.santiere_ids, Number(s.id)]
                  }))} style={{
                    padding:'4px 10px', borderRadius:12, fontSize:11, fontWeight:700, cursor:'pointer',
                    background: on ? G.orange+'33' : 'transparent', color: on ? G.orange : G.muted,
                    border:`1px solid ${on ? G.orange : G.border}`,
                  }}>{on ? '✓ ' : ''}{s.name}</button>
                )
              })}
            </div>
            {f.santiere_ids.length > 0 && (
              <div style={{fontSize:11, marginTop:6, color:G.teal}}>✓ {f.santiere_ids.length} {f.santiere_ids.length === 1 ? 'șantier selectat' : 'șantiere selectate'}</div>
            )}
          </div>
        )}

        {f.categorie === 'executie' && (
          <div style={{padding:12, background:G.surface, border:`1px solid ${G.blue}33`, borderRadius:8}}>
            <label style={{...S.lbl, color:G.blue}}>📍 Șantier asociat</label>
            <div style={{fontSize:10, color:G.dim, marginBottom:6}}>
              Selectează șantierul → contractul se sincronizează automat cu proiectul de Execuție al acelui șantier.
            </div>
            <select
              value={proiectExecId}
              onChange={e => setProiectExecId(e.target.value)}
              disabled={stareLegatura !== 'ok'}
              style={{...S.input, opacity: stareLegatura !== 'ok' ? 0.5 : 1}}
            >
              <option value="">— Neselectat —</option>
              {proiecteExec.map(s => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            {stareLegatura === 'eroare' ? (
              // Jakarinos r2 P2: fără citire reușită nu știm ce proiect e legat → nu se ghicește, nu se modifică nimic
              <div style={{fontSize:11, marginTop:6, padding:'8px 10px', background:G.red+'18', border:`1px solid ${G.red}55`, borderRadius:6, color:G.red, display:'flex', alignItems:'center', gap:10, flexWrap:'wrap'}}>
                <span style={{flex:1, minWidth:220, fontWeight:600}}>
                  ⛔ Nu am putut citi proiectul din Execuție legat de acest contract ({eroareLegatura}). Până la o citire reușită, salvarea nu modifică legătura.
                </span>
                <button type="button" onClick={() => citesteLegatura(siteLista)} style={{...S.btnS, padding:'4px 10px', fontSize:11}}>↻ Reîncearcă citirea</button>
              </div>
            ) : stareLegatura === 'in_curs' ? (
              <div style={{fontSize:11, marginTop:6, color:G.muted}}>⏳ Se citește legătura cu Execuția…</div>
            ) : proiectExecId ? (
              <div style={{fontSize:11, marginTop:6, display:'flex', alignItems:'center', gap:8, flexWrap:'wrap'}}>
                <span style={{color:G.teal}}>✓</span>
                <span style={{color:G.teal}}>La salvare: nr. contract, valoare și data semnare se sincronizează automat în Execuție.</span>
                {(() => {
                  // Indicator auto-detectat (compară site name cu denumire contract)
                  const d = (f.denumire||'').toLowerCase()
                  const site = proiecteExec.find(s => String(s.id) === proiectExecId)
                  if (!site) return null
                  const stopWords = new Set(['gazpet','transgaz','gaze','natural','naturale','conducta','transport'])
                  const kws = site.name.toLowerCase().split(/[\s\-_\/]+/).filter(w=>w.length>3 && !stopWords.has(w))
                  const sc = kws.length ? Math.round(kws.filter(w=>d.includes(w)).length/kws.length*100) : 0
                  return sc >= 35 ? (
                    <span style={{background:G.green+'22',color:G.green,borderRadius:8,padding:'1px 7px',fontSize:10}}>🎯 Auto-detectat {sc}%</span>
                  ) : null
                })()}
              </div>
            ) : proiectLegat && proiectLegat.site_id == null ? (
              // TKT-2026-0333: proiect fără șantier legat deja (manual din Execuție) — legătura rămâne dacă nu se cere altfel
              <div style={{fontSize:11, marginTop:6, display:'flex', alignItems:'center', gap:10, flexWrap:'wrap'}}>
                <span style={{color: dezleagaCerut ? G.orange : G.teal, fontWeight:600}}>
                  🔗 Legat de proiectul {proiectLegat.cod_intern || proiectLegat.nume || '#' + proiectLegat.id} (fără șantier) — {dezleagaCerut ? 'se dezleagă la salvare.' : 'legătura se păstrează la salvare.'}
                </span>
                <label style={{color:G.muted, display:'flex', alignItems:'center', gap:5, cursor:'pointer'}}>
                  <input type="checkbox" checked={dezleagaCerut} onChange={e => setDezleagaCerut(e.target.checked)} /> Dezleagă de proiect la salvare
                </label>
              </div>
            ) : (
              <div style={{fontSize:11, color:G.orange, marginTop:6, fontWeight:600}}>
                ⚠️ Fără șantier — contractul de execuție nu va apărea în modulul Execuție.
                {proiectLegat && ` La salvare se dezleagă proiectul ${proiectLegat.cod_intern || proiectLegat.nume || '#' + proiectLegat.id}.`}
              </div>
            )}
          </div>
        )}

        {/* ── PDF Upload cu Drag & Drop ──────────────────────────────────── */}
        <div
          onDragOver={e => { e.preventDefault(); setDragOver(true) }}
          onDragEnter={e => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          style={{
            padding:14, background:G.bg,
            border:`2px dashed ${dragOver ? G.blue : f.pdf_path ? G.green + '88' : G.border2}`,
            borderRadius:8, transition:'border-color .15s ease',
            outline: dragOver ? `1px solid ${G.blue}44` : 'none',
          }}>
          <div style={{fontSize:12, fontWeight:700, color: dragOver ? G.blue : G.muted, marginBottom:8}}>
            📄 PDF Contract {dragOver && <span style={{fontWeight:400, color:G.blue}}>· Eliberați pentru upload</span>}
          </div>
          {f.pdf_path ? (
            <div style={{display:'flex', alignItems:'center', gap:10}}>
              <span style={{fontSize:22}}>📄</span>
              <div style={{flex:1, minWidth:0}}>
                <div style={{fontSize:12, color:G.green, fontWeight:600}}>✓ PDF încărcat</div>
                <div style={{fontSize:10, color:G.dim, fontFamily:'monospace', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap'}}>{f.pdf_path}</div>
              </div>
              <button onClick={() => setF({...f, pdf_path:''})} style={{...S.btnS, padding:'4px 10px', fontSize:11, color:G.red}}>✕</button>
            </div>
          ) : (
            <div>
              <label style={{
                display:'inline-flex', alignItems:'center', gap:8, cursor:'pointer',
                padding:'8px 16px', background: G.surface, border:`1px solid ${G.border2}`,
                borderRadius:7, fontSize:13, color:G.text, fontWeight:600,
              }}>
                📎 Alege fișier
                <input type="file" accept="application/pdf" onChange={e => handleUpload(e.target.files?.[0])} disabled={uploading} style={{display:'none'}} />
              </label>
              <span style={{fontSize:11, color:G.dim, marginLeft:12}}>
                {uploading ? '⏳ Upload...' : 'sau trage PDF-ul direct aici · Max 20MB'}
              </span>
            </div>
          )}
        </div>

        {/* Butoane */}
        <div style={{display:'flex', gap:10, marginTop:6}}>
          <button onClick={onClose} style={{...S.btnS, flex:1}}>Anulează</button>
          <button onClick={() => handleSaveAndAi(false)} disabled={saving||uploading||aiLoading}
            style={{...S.btnP, flex:1.5, background:G.surface, color:G.text, border:`1px solid ${G.border2}`, opacity:(saving||uploading||aiLoading)?0.6:1}}>
            {saving ? '⏳...' : '✓ Salvează'}
          </button>
          <button onClick={() => handleSaveAndAi(true)} disabled={saving||uploading||aiLoading||!f.pdf_path}
            style={{...S.btnP, flex:1.5, background:G.purple, opacity:(!f.pdf_path||saving||uploading||aiLoading)?0.6:1}}
            title={!f.pdf_path ? 'Încarcă întâi PDF' : 'Salvează + extrage cu Claude AI'}>
            {aiLoading ? '🤖 AI extrage...' : '🤖 Salvează + Extract AI'}
          </button>
        </div>
        {aiLoading && (
          <div style={{padding:10, background:G.purple+'22', borderRadius:6, fontSize:11, color:G.purple, textAlign:'center'}}>
            ⏳ Claude analizează PDF-ul... (10-30 secunde)
          </div>
        )}
      </div>
      </fieldset>
    </ModalShell>
  )
}

// ══════════════════════════════════════════════════════════
// ACT ADIȚIONAL MODAL
// ══════════════════════════════════════════════════════════
function ActAditionalModal({ item, onClose, onSaved, onError }) {
  const isNew = !item.id
  const [f, setF] = useState({
    numar_act: item.numar_act || '',
    data_semnare: item.data_semnare || '',
    tip: item.tip || 'modificare',
    valoare_noua_lei: item.valoare_noua_lei || '',
    valoare_noua_eur: item.valoare_noua_eur || '',
    durata_noua_zile: item.durata_noua_zile || '',
    data_termen_noua: item.data_termen_noua || '',
    observatii: item.observatii || '',
    pdf_path: item.pdf_path || '',
  })
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)

  const handleUpload = async file => {
    if (!file || file.size > 20*1024*1024 || file.type !== 'application/pdf') return onError('PDF max 20MB')
    setUploading(true)
    const ts = new Date().toISOString().replace(/[:.]/g, '-')
    const path = `acte/${item.contract_id}/${ts}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
    const { error } = await supabase.storage.from('contracte-terti').upload(path, file, { upsert: false })
    setUploading(false)
    if (error) return onError(`Upload eșuat: ${error.message}`)
    setF({...f, pdf_path: path})
  }

  const handleSave = async () => {
    if (!f.numar_act.trim()) return onError('Numărul actului e obligatoriu')
    setSaving(true)
    const payload = {
      contract_id: item.contract_id,
      numar_act: f.numar_act.trim(),
      data_semnare: f.data_semnare || null,
      tip: f.tip || null,
      valoare_noua_lei: f.valoare_noua_lei ? Number(f.valoare_noua_lei) : null,
      valoare_noua_eur: f.valoare_noua_eur ? Number(f.valoare_noua_eur) : null,
      durata_noua_zile: f.durata_noua_zile ? Number(f.durata_noua_zile) : null,
      data_termen_noua: f.data_termen_noua || null,
      observatii: f.observatii.trim() || null,
      pdf_path: f.pdf_path || null,
    }
    const { error } = isNew
      ? await supabase.from('contracte_acte_aditionale').insert(payload)
      : await supabase.from('contracte_acte_aditionale').update(payload).eq('id', item.id)
    setSaving(false)
    if (error) onError(error.message)
    else onSaved()
  }

  return (
    <ModalShell title={isNew ? '+ Act adițional nou' : `✏️ ${item.numar_act}`} onClose={onClose}>
      <div style={{display:'flex', flexDirection:'column', gap:12}}>
        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:12}}>
          <div>
            <label style={S.lbl}>Număr act *</label>
            <input style={S.input} value={f.numar_act} onChange={e => setF({...f, numar_act:e.target.value})} placeholder="Act. 1/2026" autoFocus />
          </div>
          <div>
            <label style={S.lbl}>Tip</label>
            <select style={S.input} value={f.tip} onChange={e => setF({...f, tip:e.target.value})}>
              {Object.entries(TIP_ACT_INFO).map(([k,v]) => <option key={k} value={k}>{v.icon} {v.label}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label style={S.lbl}>Data semnare</label>
          <input type="date" style={S.input} value={f.data_semnare} onChange={e => setF({...f, data_semnare:e.target.value})} />
        </div>
        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:12}}>
          <div>
            <label style={S.lbl}>Valoare nouă LEI</label>
            <input type="number" style={S.input} value={f.valoare_noua_lei} onChange={e => setF({...f, valoare_noua_lei:e.target.value})} placeholder="0" />
          </div>
          <div>
            <label style={S.lbl}>Durată nouă (zile)</label>
            <input type="number" style={S.input} value={f.durata_noua_zile} onChange={e => setF({...f, durata_noua_zile:e.target.value})} placeholder="90" />
          </div>
        </div>
        <div>
          <label style={S.lbl}>Termen nou</label>
          <input type="date" style={S.input} value={f.data_termen_noua} onChange={e => setF({...f, data_termen_noua:e.target.value})} />
        </div>
        <div>
          <label style={S.lbl}>Observații</label>
          <textarea style={{...S.input, minHeight:50, fontFamily:'inherit', resize:'vertical'}} value={f.observatii} onChange={e => setF({...f, observatii:e.target.value})} />
        </div>
        {/* PDF */}
        <div style={{padding:10, background:G.bg, border:`1px dashed ${G.border2}`, borderRadius:7}}>
          <div style={{fontSize:11, fontWeight:700, color:G.muted, marginBottom:6}}>📄 PDF Act adițional</div>
          {f.pdf_path ? (
            <div style={{display:'flex', alignItems:'center', gap:8}}>
              <span style={{color:G.green, fontSize:12}}>✓ {f.pdf_path.split('/').pop()}</span>
              <button onClick={() => setF({...f, pdf_path:''})} style={{...S.btnS, padding:'3px 8px', fontSize:10, color:G.red}}>✕</button>
            </div>
          ) : (
            <input type="file" accept="application/pdf" onChange={e => handleUpload(e.target.files?.[0])} disabled={uploading} style={{fontSize:11, color:G.muted}} />
          )}
          {uploading && <div style={{fontSize:10, color:G.dim, marginTop:4}}>⏳ Upload...</div>}
        </div>
        <div style={{display:'flex', gap:10}}>
          <button onClick={onClose} style={{...S.btnS, flex:1}}>Anulează</button>
          <button onClick={handleSave} disabled={saving||uploading} style={{...S.btnP, flex:2, opacity:(saving||uploading)?0.6:1}}>
            {saving ? '⏳...' : isNew ? '+ Adaugă act' : '✓ Salvează'}
          </button>
        </div>
      </div>
    </ModalShell>
  )
}

// ══════════════════════════════════════════════════════════
// POLITE SECTION — GBE / CAR / GPL
// ══════════════════════════════════════════════════════════
function PoliteSection({ contractId, canWrite }) {
  const [polite, setPolite] = useState([])
  const [loading, setLoading] = useState(true)
  const [editPolita, setEditPolita] = useState(null)
  const [editAct, setEditAct] = useState(null)
  const [expandedId, setExpandedId] = useState(null)
  const { show, Toast } = useToast()

  const load = async () => {
    setLoading(true)
    const { data } = await supabase.from('contracte_polite')
      .select('*, contracte_polite_acte(*)')
      .eq('contract_id', contractId)
      .order('created_at', { ascending: true })
    setPolite((data || []).map(p => ({ ...p, contracte_polite_acte: (p.contracte_polite_acte || []).sort((a,b)=>a.nr_act-b.nr_act) })))
    setLoading(false)
  }
  useEffect(() => { load() }, [contractId])

  // Polițe 20261205a: întâi rândul (o poliță legată în Registru nu se poate șterge), abia apoi fișierul (L02);
  // PDF-urile citite (polite/propuneri/<sha256>.pdf) rămân: sunt ale propunerii, nu ale rândului
  const scoatePdf = async cale => { if (cale && !cale.startsWith('polite/propuneri/')) await supabase.storage.from('contracte-terti').remove([cale]) }
  const delPolita = async p => {
    if (!confirm(`Șterge polița ${p.tip} ${p.nr_polita||''}?`)) return
    const { data, error } = await supabase.from('contracte_polite').delete().eq('id', p.id).select('id')
    if (error) { show('Eroare: '+mesajEroare(error),'err'); return }
    if (!data?.length) { show('Polița nu a fost ștearsă (lipsă drept sau deja ștearsă). Reîncarcă.','err'); return }
    await scoatePdf(p.pdf_path); for (const a of (p.contracte_polite_acte || [])) await scoatePdf(a.pdf_path)
    show('✓ Poliță ștearsă'); load()
  }
  const delAct = async act => {
    if (!confirm(`Șterge actul adițional nr.${act.nr_act}?`)) return
    const { data, error } = await supabase.from('contracte_polite_acte').delete().eq('id', act.id).select('id')
    if (error) { show('Eroare: '+mesajEroare(error),'err'); return }
    if (!data?.length) { show('Actul nu a fost șters (lipsă drept sau deja șters). Reîncarcă.','err'); return }
    await scoatePdf(act.pdf_path)
    show('✓ Act șters'); load()
  }

  // D4: aceeași regulă ca insigna din listă (lib/alerteBirou.js) — expirarea efectivă cu acte, zile pe calendar (ziua expirării = 0, nu -1 după-amiaza)
  const getExpEf = expirareEfectivaPolita
  const getZile = p => zilePolita(p, aziBucuresti())
  const zileColor = z => z===null?G.dim:z<0?G.red:z<=30?G.red:z<=60?G.yellow:G.green

  return (
    <div style={{borderTop:`1px solid ${G.border}`,background:G.bg,padding:'12px 16px'}}>
      <Toast/>
      <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:10}}>
        <span>🛡️</span>
        <span style={{fontSize:12,fontWeight:700,color:'#2EA043'}}>Polițe</span>
        {['GBE','CAR','GPL'].map(t=>polite.filter(p=>p.tip===t).length>0&&(
          <span key={t} style={{fontSize:10,padding:'1px 6px',background:TIP_POLITA_INFO[t].color+'22',color:TIP_POLITA_INFO[t].color,borderRadius:10,fontWeight:700}}>{t}</span>
        ))}
        <span style={{fontSize:11,color:G.dim}}>({polite.length})</span>
        {canWrite&&<button onClick={()=>setEditPolita({contract_id:contractId})} style={{...S.btnP,padding:'4px 12px',fontSize:11,marginLeft:'auto',background:'#2EA043'}}>+ Adaugă polița</button>}
      </div>
      {loading?<div style={{fontSize:11,color:G.dim}}>⏳ Se încarcă...</div>
      :polite.length===0?<div style={{fontSize:11,color:G.dim,fontStyle:'italic'}}>Nicio poliță adăugată.{canWrite?' Apasă „+ Adaugă polița" pentru GBE / CAR / GPL.':''}</div>
      :<div style={{display:'flex',flexDirection:'column',gap:8}}>
        {polite.map(p=>{
          const ti=TIP_POLITA_INFO[p.tip]||TIP_POLITA_INFO.altul
          const zile=getZile(p); const zCol=zileColor(zile)
          const expEf=getExpEf(p); const acte=p.contracte_polite_acte||[]; const isExp=expandedId===p.id
          return (
            <div key={p.id} style={{background:G.surface,borderRadius:8,border:`1px solid ${ti.color}44`,borderLeft:`3px solid ${ti.color}`,overflow:'hidden'}}>
              <div style={{display:'flex',alignItems:'center',gap:8,padding:'10px 12px'}}>
                <span style={{color:ti.color}}>{ti.icon}</span>
                <span style={{fontSize:12,fontWeight:700,color:ti.color,minWidth:32}}>{p.tip}</span>
                {p.nr_polita&&<span style={{fontSize:11,color:G.muted,fontFamily:'monospace'}}>{p.nr_polita}</span>}
                {p.asigurator&&<span style={{fontSize:11,color:G.text}}>· {p.asigurator}</span>}
                <div style={{flex:1}}/>
                {zile!==null&&<span style={{fontSize:10,padding:'2px 8px',borderRadius:10,fontWeight:700,background:zCol+'22',color:zCol}}>{zile<0?`Expirat ${Math.abs(zile)}z`:`${zile} zile`}</span>}
                {p.pdf_path&&<button onClick={async()=>{const{data}=await supabase.storage.from('contracte-terti').createSignedUrl(p.pdf_path,600);if(data?.signedUrl)window.open(data.signedUrl,'_blank')}} style={{...S.btnS,padding:'3px 8px',fontSize:10}}>📄</button>}
                {canWrite&&<><button onClick={()=>setEditPolita(p)} style={{...S.btnS,padding:'3px 8px',fontSize:10}}>✏️</button><button onClick={()=>delPolita(p)} style={{...S.btnD,padding:'3px 8px',fontSize:10}}>🗑</button></>}
              </div>
              <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8,padding:'6px 12px 10px',borderTop:`1px solid ${G.border}`}}>
                <div><div style={{fontSize:10,color:G.dim}}>Valoare</div><div style={{fontSize:12,fontWeight:600,color:G.text}}>{p.valoare_lei?fmtLei(p.valoare_lei):'—'}</div></div>
                <div><div style={{fontSize:10,color:G.dim}}>Emitere → Expirare</div><div style={{fontSize:11,color:G.muted}}>{fmtDate(p.data_emitere)} → <span style={{color:zCol,fontWeight:600}}>{fmtDate(expEf)}</span></div></div>
                <div><div style={{fontSize:10,color:G.dim}}>Status</div><div style={{fontSize:11,color:(STATUS_POLITA[p.status]||{}).color||G.muted,fontWeight:600}}>{(STATUS_POLITA[p.status]||{}).icon} {(STATUS_POLITA[p.status]||{}).label||p.status}</div></div>
              </div>
              <div style={{borderTop:`1px solid ${G.border}`}}>
                <button onClick={()=>setExpandedId(isExp?null:p.id)} style={{width:'100%',background:'transparent',border:'none',cursor:'pointer',padding:'7px 12px',display:'flex',alignItems:'center',gap:6,color:G.muted,fontSize:11}}>
                  <span>{isExp?'▾':'▸'}</span><span>Acte adiționale ({acte.length})</span>
                  {canWrite&&<button onClick={e=>{e.stopPropagation();setEditAct({polita_id:p.id,nr_act:acte.length+1})}} style={{...S.btnS,padding:'2px 8px',fontSize:10,marginLeft:'auto',color:ti.color,borderColor:ti.color+'44'}}>+ Act</button>}
                </button>
                {isExp&&<div style={{padding:'4px 12px 10px'}}>
                  {acte.length===0?<div style={{fontSize:11,color:G.dim,fontStyle:'italic'}}>Niciun act adițional.</div>
                  :acte.map(act=>(
                    <div key={act.id} style={{display:'flex',alignItems:'center',gap:8,padding:'7px 10px',background:G.bg,borderRadius:6,marginBottom:4,border:`1px solid ${G.border}`}}>
                      <span style={{fontSize:11,fontWeight:700,color:ti.color}}>Act nr.{act.nr_act}</span>
                      <div style={{flex:1,fontSize:11,color:G.muted}}>
                        {act.descriere&&<span>{act.descriere}</span>}
                        {act.valoare_noua_lei&&<span> · {fmtLei(act.valoare_noua_lei)}</span>}
                        {act.data_expirare_noua&&<span> · exp: <span style={{color:zileColor(zileRamase(act.data_expirare_noua, aziBucuresti())),fontWeight:600}}>{fmtDate(act.data_expirare_noua)}</span></span>}
                      </div>
                      {act.pdf_path&&<button onClick={async()=>{const{data}=await supabase.storage.from('contracte-terti').createSignedUrl(act.pdf_path,600);if(data?.signedUrl)window.open(data.signedUrl,'_blank')}} style={{...S.btnS,padding:'2px 7px',fontSize:10}}>📄</button>}
                      {canWrite&&<><button onClick={()=>setEditAct(act)} style={{...S.btnS,padding:'2px 7px',fontSize:10}}>✏️</button><button onClick={()=>delAct(act)} style={{...S.btnD,padding:'2px 7px',fontSize:10}}>🗑</button></>}
                    </div>
                  ))}
                </div>}
              </div>
            </div>
          )
        })}
      </div>}
      {editPolita&&<PolitaModal item={editPolita} contractId={contractId} onClose={()=>setEditPolita(null)} onSaved={()=>{setEditPolita(null);load();show('✓ Poliță salvată')}} onError={e=>show('Eroare: '+e,'err')}/>}
      {editAct&&<PolitaActModal item={editAct} onClose={()=>setEditAct(null)} onSaved={()=>{setEditAct(null);load();show('✓ Act salvat')}} onError={e=>show('Eroare: '+e,'err')}/>}
    </div>
  )
}

// ══════════════════════════════════════════════════════════
// POLITA MODAL — add/edit
// ══════════════════════════════════════════════════════════
function PolitaModal({ item, contractId, onClose, onSaved, onError }) {
  const isEdit=!!item?.id
  const init=useRef(null)
  if(!init.current)init.current={tip:item?.tip||'GBE',asigurator:item?.asigurator||'',nr_polita:item?.nr_polita||'',valoare_lei:item?.valoare_lei||'',moneda:item?.moneda||'RON',data_emitere:item?.data_emitere||'',data_expirare:item?.data_expirare||'',executie_de_la:item?.executie_de_la||'',executie_pana_la:item?.executie_pana_la||'',garantie_de_la:item?.garantie_de_la||'',garantie_pana_la:item?.garantie_pana_la||'',status:item?.status||'activa',observatii:item?.observatii||''}
  const [form,setForm]=useState(init.current)
  const [pdfFile,setPdfFile]=useState(null); const [saving,setSaving]=useState(false)
  // Polițe 20261205a: propunerea citită din document (nimic nu se scrie până la „Salvează”)
  const [citire,setCitire]=useState(null)
  const set=(k,v)=>setForm(f=>({...f,[k]:v}))
  const ti=TIP_POLITA_INFO[form.tip]||TIP_POLITA_INFO.altul
  const stil=k=>stilCampPropus(S.input,k,form[k],citire)
  // r2 (P2-4): câmpurile propuse de documentul anterior revin la valoarea inițială înainte de noua propunere (sau la schimbarea PDF-ului)
  const citireRef=useRef(null)
  const laPropunere=p=>{
    const f=p?formDinPropunere(p,'polita',{valoare:'valoare_lei'}):null
    const vechi=citireRef.current?.propuse||[]
    citireRef.current=p?{propunere:p,...f}:null
    setCitire(citireRef.current)
    setForm(x=>aplicaPropunere(x,init.current,vechi,f?.valori))
  }
  const pc=citire?.propunere?.contract_propus
  const avertizari=citire?[
    citire.propunere?.este_act&&'Documentul pare un act adițional: adaugă-l cu „+ Act” la polița de bază, nu ca poliță nouă.',
    pc&&Number(pc.id)!==Number(contractId)&&`Documentul pomenește contractul ${pc.numar_contract||'#'+pc.id}${pc.denumire?' ('+pc.denumire+')':''}, nu pe acesta. Verifică.`,
    citire.propunere?.polita_baza_propusa&&!citire.propunere?.este_act&&`Există deja o poliță cu același număr (#${citire.propunere.polita_baza_propusa.id}). Nu o adăuga a doua oară.`,
  ].filter(Boolean):[]
  const optionale=()=>({...(form.moneda&&(form.moneda!=='RON'||(item?.moneda&&item.moneda!==form.moneda))&&{moneda:form.moneda}),
    ...Object.fromEntries(['executie_de_la','executie_pana_la','garantie_de_la','garantie_pana_la'].filter(k=>form[k]||item?.[k]).map(k=>[k,form[k]||null]))})

  const handleSave=async()=>{
    if(form.data_emitere&&form.data_expirare&&form.data_expirare<form.data_emitere){onError('Data expirării e înaintea datei emiterii.');return}
    for(const [a,b] of [['executie_de_la','executie_pana_la'],['garantie_de_la','garantie_pana_la']]) if(form[a]&&form[b]&&form[b]<form[a]){onError('O perioadă se termină înainte să înceapă.');return}
    setSaving(true)
    try {
      if(citire?.propunere&&!citire.propunere.doar_valori){
        // salvarea confirmată: polița + marcarea propunerii, într-o singură tranzacție (fn_polita_salveaza)
        const p_date={tinta:'polita',contract_id:contractId,tip:form.tip,asigurator:form.asigurator.trim()||null,nr_polita:form.nr_polita.trim()||null,
          valoare:String(form.valoare_lei??'').trim()||null,moneda:form.moneda||'RON',data_emitere:form.data_emitere||null,data_expirare:form.data_expirare||null,
          executie_de_la:form.executie_de_la||null,executie_pana_la:form.executie_pana_la||null,garantie_de_la:form.garantie_de_la||null,garantie_pana_la:form.garantie_pana_la||null,
          status:form.status,observatii:form.observatii.trim()||null}
        const{error}=await supabase.rpc('fn_polita_salveaza',{p_propunere_id:citire.propunere.id,p_date,p_registru:null})
        if(error)throw new Error(mesajEroare(error))
        onSaved();return
      }
      let pdf_path=item?.pdf_path||null, nou=null
      if(pdfFile){
        const ext=pdfFile.name.split('.').pop()
        const path=`polite/${contractId}/${Date.now()}_${form.tip}.${ext}`
        const{error:upErr}=await supabase.storage.from('contracte-terti').upload(path,pdfFile)
        if(upErr)throw new Error(upErr.message)
        pdf_path=nou=path
      }
      const payload={contract_id:contractId,tip:form.tip,asigurator:form.asigurator.trim()||null,nr_polita:form.nr_polita.trim()||null,valoare_lei:form.valoare_lei?parseFloat(form.valoare_lei):null,data_emitere:form.data_emitere||null,data_expirare:form.data_expirare||null,status:form.status,observatii:form.observatii.trim()||null,...optionale(),...(pdf_path!==undefined&&{pdf_path})}
      // Polițe r3 (L02): fișierul vechi se șterge DOAR după scrierea confirmată; la eșec se șterge cel nou urcat
      const{data:scris,error}=isEdit?await supabase.from('contracte_polite').update(payload).eq('id',item.id).select('id'):await supabase.from('contracte_polite').insert(payload).select('id')
      if(error||!scris?.length){
        const sigur=!error||esecDeterminist(error)
        if(nou&&sigur)await supabase.storage.from('contracte-terti').remove([nou])
        throw new Error(!error?'Polița nu a fost salvată (lipsă drept sau ștearsă între timp).':sigur?mesajEroare(error):'Nu se știe dacă salvarea a reușit (conexiune întreruptă). Reîncarcă pagina înainte să încerci din nou.')
      }
      if(nou&&item?.pdf_path&&item.pdf_path!==nou&&!item.pdf_path.startsWith('polite/propuneri/'))await supabase.storage.from('contracte-terti').remove([item.pdf_path])
      onSaved()
    }catch(e){onError(e.message)}finally{setSaving(false)}
  }

  const lat=!isEdit&&!!pdfFile
  const formular=(
    <div>
      <label style={S.lbl}>Tip *</label>
      <div style={{display:'flex',gap:6,marginBottom:14,flexWrap:'wrap'}}>
        {Object.entries(TIP_POLITA_INFO).map(([k,v])=>(
          <button key={k} onClick={()=>set('tip',k)} style={{flex:1,minWidth:70,padding:'8px 4px',fontSize:12,fontWeight:700,borderRadius:6,cursor:'pointer',background:form.tip===k?v.color+'33':G.bg,color:form.tip===k?v.color:G.muted,border:`1px solid ${form.tip===k?v.color:(citire?.propuse?.includes('tip')&&citire.valori.tip===k?'#E3B341':G.border2)}`}}>{v.icon} {v.label}</button>
        ))}
      </div>
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:10}}>
        <div><label style={S.lbl}>Asigurător</label><input value={form.asigurator} onChange={e=>set('asigurator',e.target.value)} style={stil('asigurator')} placeholder="ex: ABC Asigurări"/></div>
        <div><label style={S.lbl}>Nr. poliță</label><input value={form.nr_polita} onChange={e=>set('nr_polita',e.target.value)} style={stil('nr_polita')} placeholder="ex: AV072963"/></div>
        <div><label style={S.lbl}>Valoare</label><div style={{display:'flex',gap:6}}><input type="number" value={form.valoare_lei} onChange={e=>set('valoare_lei',e.target.value)} style={stil('valoare_lei')} placeholder="0" min="0" step="0.01"/>
          <select value={form.moneda} onChange={e=>set('moneda',e.target.value)} style={{...stil('moneda'),width:76}}><option>RON</option><option>EUR</option></select></div></div>
        <div><label style={S.lbl}>Status</label><select value={form.status} onChange={e=>set('status',e.target.value)} style={{...S.input}}><option value="activa">✓ Activă</option><option value="expirata">⚠ Expirată</option><option value="retrasa">↩ Retrasă</option><option value="anulata">⛔ Anulată</option></select></div>
        <div><label style={S.lbl}>Data emitere</label><input type="date" value={form.data_emitere} onChange={e=>set('data_emitere',e.target.value)} style={stil('data_emitere')}/></div>
        <div><label style={S.lbl}>Valabilă până la (alerte)</label><input type="date" value={form.data_expirare} onChange={e=>set('data_expirare',e.target.value)} style={stil('data_expirare')}/></div>
        <div><label style={S.lbl}>Execuție de la</label><input type="date" value={form.executie_de_la} onChange={e=>set('executie_de_la',e.target.value)} style={stil('executie_de_la')}/></div>
        <div><label style={S.lbl}>Execuție până la</label><input type="date" value={form.executie_pana_la} onChange={e=>set('executie_pana_la',e.target.value)} style={stil('executie_pana_la')}/></div>
        <div><label style={S.lbl}>Garanție de la</label><input type="date" value={form.garantie_de_la} onChange={e=>set('garantie_de_la',e.target.value)} style={stil('garantie_de_la')}/></div>
        <div><label style={S.lbl}>Garanție până la</label><input type="date" value={form.garantie_pana_la} onChange={e=>set('garantie_pana_la',e.target.value)} style={stil('garantie_pana_la')}/></div>
      </div>
      <div style={{fontSize:10.5,color:G.dim,marginBottom:10}}>Alertele de expirare (60 / 30 / 15 zile, la expirare, apoi săptămânal) pleacă de la „Valabilă până la” sau de la noua dată din actele adiționale.</div>
      <label style={S.lbl}>Observații</label>
      <textarea value={form.observatii} onChange={e=>set('observatii',e.target.value)} style={{...S.input,minHeight:60,resize:'vertical',marginBottom:10}} placeholder="Detalii..."/>
      {isEdit&&<><label style={S.lbl}>PDF Poliță</label>
        <input type="file" accept=".pdf" onChange={e=>setPdfFile(e.target.files[0]||null)} style={{fontSize:12,color:G.muted,marginBottom:14}}/>
        {item?.pdf_path&&!pdfFile&&<div style={{fontSize:11,color:G.green,marginBottom:10}}>✓ PDF existent salvat</div>}</>}
      {avertizari.map((a,i)=><div key={i} style={{fontSize:11.5,color:G.yellow,background:G.yellow+'14',border:`1px solid ${G.yellow}44`,borderRadius:6,padding:'6px 9px',marginBottom:8}}>⚠ {a}</div>)}
      <div style={{display:'flex',gap:8}}>
        <button onClick={onClose} style={{...S.btnS,flex:1}}>Anulează</button>
        <button onClick={handleSave} disabled={saving} style={{...S.btnP,flex:2,background:ti.color,opacity:saving?0.6:1}}>{saving?'⏳ Salvare...':isEdit?'✓ Salvează':citire&&!citire.propunere?.doar_valori?'✓ Confirmă și salvează':'+ Adaugă polița'}</button>
      </div>
    </div>
  )

  return (
    <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.75)',zIndex:9995,display:'flex',alignItems:'center',justifyContent:'center'}}>
      <div style={{background:G.surface,borderRadius:12,padding:24,width:lat?1080:520,maxWidth:'96vw',maxHeight:'92vh',overflowY:'auto',border:`1px solid ${ti.color}44`}}>
        <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:16}}>
          <span style={{fontSize:20}}>{ti.icon}</span>
          <h3 style={{margin:0,fontSize:15,color:G.text}}>{isEdit?'Editează':'Adaugă'} poliță</h3>
          <button onClick={onClose} style={{...S.btnS,marginLeft:'auto',padding:'4px 10px',fontSize:12}}>✕</button>
        </div>
        {isEdit?formular:(
          <div style={{display:'grid',gridTemplateColumns:lat?'minmax(0,1fr) minmax(0,1fr)':'1fr',gap:18}}>
            <div><PolitaCitire fisier={pdfFile} onFisier={setPdfFile} onPropunere={laPropunere} eticheta="PDF Poliță"/></div>
            {formular}
          </div>
        )}
      </div>
    </div>
  )
}

// ══════════════════════════════════════════════════════════
// POLITA ACT MODAL — add/edit act adițional
// ══════════════════════════════════════════════════════════
function PolitaActModal({ item, onClose, onSaved, onError }) {
  const isEdit=!!item?.id
  const init=useRef(null)
  if(!init.current)init.current={nr_act:item?.nr_act||'',descriere:item?.descriere||'',valoare_noua_lei:item?.valoare_noua_lei||'',data_emitere:item?.data_emitere||'',data_expirare_noua:item?.data_expirare_noua||'',executie_de_la:item?.executie_de_la||'',executie_pana_la:item?.executie_pana_la||'',garantie_de_la:item?.garantie_de_la||'',garantie_pana_la:item?.garantie_pana_la||''}
  const [form,setForm]=useState(init.current)
  const [pdfFile,setPdfFile]=useState(null); const [saving,setSaving]=useState(false)
  const [citire,setCitire]=useState(null)
  const set=(k,v)=>setForm(f=>({...f,[k]:v}))
  const stil=k=>stilCampPropus(S.input,k,form[k],citire)
  const citireRef=useRef(null)
  const laPropunere=p=>{
    const f=p?formDinPropunere(p,'act'):null
    const vechi=citireRef.current?.propuse||[]
    citireRef.current=p?{propunere:p,...f}:null
    setCitire(citireRef.current)
    setForm(x=>aplicaPropunere(x,init.current,vechi,f?.valori))
  }
  const pb=citire?.propunere?.polita_baza_propusa
  const avertizari=citire?[
    citire.propunere&&!citire.propunere.este_act&&'Documentul pare o poliță nouă, nu un act adițional. Verifică.',
    pb&&Number(pb.id)!==Number(item.polita_id)&&`Documentul pomenește polița ${pb.nr_polita||'#'+pb.id}, nu pe aceasta. Verifică.`,
  ].filter(Boolean):[]

  const handleSave=async()=>{
    if(!form.nr_act){onError('Nr. act este obligatoriu');return}
    for(const [a,b] of [['executie_de_la','executie_pana_la'],['garantie_de_la','garantie_pana_la']]) if(form[a]&&form[b]&&form[b]<form[a]){onError('O perioadă se termină înainte să înceapă.');return}
    setSaving(true)
    try {
      if(citire?.propunere&&!citire.propunere.doar_valori){
        const p_date={tinta:'act',polita_id:item.polita_id,nr_act:parseInt(form.nr_act),descriere:form.descriere.trim()||null,valoare:String(form.valoare_noua_lei??'').trim()||null,
          data_emitere:form.data_emitere||null,data_expirare_noua:form.data_expirare_noua||null,executie_de_la:form.executie_de_la||null,executie_pana_la:form.executie_pana_la||null,
          garantie_de_la:form.garantie_de_la||null,garantie_pana_la:form.garantie_pana_la||null}
        const{error}=await supabase.rpc('fn_polita_salveaza',{p_propunere_id:citire.propunere.id,p_date,p_registru:null})
        if(error)throw new Error(mesajEroare(error))
        onSaved();return
      }
      let pdf_path=item?.pdf_path||null, nou=null
      if(pdfFile){
        const path=`polite/acte/${item.polita_id}/${Date.now()}_act${form.nr_act}.pdf`
        const{error:upErr}=await supabase.storage.from('contracte-terti').upload(path,pdfFile)
        if(upErr)throw new Error(upErr.message)
        pdf_path=nou=path
      }
      const perioade=Object.fromEntries(['executie_de_la','executie_pana_la','garantie_de_la','garantie_pana_la'].filter(k=>form[k]||item?.[k]).map(k=>[k,form[k]||null]))
      const payload={polita_id:item.polita_id,nr_act:parseInt(form.nr_act),descriere:form.descriere.trim()||null,valoare_noua_lei:form.valoare_noua_lei?parseFloat(form.valoare_noua_lei):null,data_emitere:form.data_emitere||null,data_expirare_noua:form.data_expirare_noua||null,...perioade,...(pdf_path!==undefined&&{pdf_path})}
      // Polițe r3 (L02): fișierul vechi se șterge DOAR după scrierea confirmată; la eșec se șterge cel nou urcat
      const{data:scris,error}=isEdit?await supabase.from('contracte_polite_acte').update(payload).eq('id',item.id).select('id'):await supabase.from('contracte_polite_acte').insert(payload).select('id')
      if(error||!scris?.length){
        const sigur=!error||esecDeterminist(error)
        if(nou&&sigur)await supabase.storage.from('contracte-terti').remove([nou])
        throw new Error(!error?'Actul nu a fost salvat (lipsă drept sau șters între timp).':sigur?mesajEroare(error):'Nu se știe dacă salvarea a reușit (conexiune întreruptă). Reîncarcă pagina înainte să încerci din nou.')
      }
      if(nou&&item?.pdf_path&&item.pdf_path!==nou&&!item.pdf_path.startsWith('polite/propuneri/'))await supabase.storage.from('contracte-terti').remove([item.pdf_path])
      onSaved()
    }catch(e){onError(e.message)}finally{setSaving(false)}
  }

  const lat=!isEdit&&!!pdfFile
  const formular=(
    <div>
      <div style={{display:'grid',gridTemplateColumns:'100px 1fr',gap:10,marginBottom:10}}>
        <div><label style={S.lbl}>Nr. act *</label><input type="number" value={form.nr_act} onChange={e=>set('nr_act',e.target.value)} style={stil('nr_act')} min="1"/></div>
        <div><label style={S.lbl}>Descriere</label><input value={form.descriere} onChange={e=>set('descriere',e.target.value)} style={S.input} placeholder="ex: Prelungire + majorare"/></div>
      </div>
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,marginBottom:10}}>
        <div><label style={S.lbl}>Valoare nouă (RON)</label><input type="number" value={form.valoare_noua_lei} onChange={e=>set('valoare_noua_lei',e.target.value)} style={stil('valoare_noua_lei')} placeholder="0" step="0.01"/></div>
        <div><label style={S.lbl}>Nouă dată expirare</label><input type="date" value={form.data_expirare_noua} onChange={e=>set('data_expirare_noua',e.target.value)} style={stil('data_expirare_noua')}/></div>
        <div><label style={S.lbl}>Data emitere act</label><input type="date" value={form.data_emitere} onChange={e=>set('data_emitere',e.target.value)} style={stil('data_emitere')}/></div>
        <div/>
        <div><label style={S.lbl}>Execuție de la</label><input type="date" value={form.executie_de_la} onChange={e=>set('executie_de_la',e.target.value)} style={stil('executie_de_la')}/></div>
        <div><label style={S.lbl}>Execuție până la</label><input type="date" value={form.executie_pana_la} onChange={e=>set('executie_pana_la',e.target.value)} style={stil('executie_pana_la')}/></div>
        <div><label style={S.lbl}>Garanție de la</label><input type="date" value={form.garantie_de_la} onChange={e=>set('garantie_de_la',e.target.value)} style={stil('garantie_de_la')}/></div>
        <div><label style={S.lbl}>Garanție până la</label><input type="date" value={form.garantie_pana_la} onChange={e=>set('garantie_pana_la',e.target.value)} style={stil('garantie_pana_la')}/></div>
      </div>
      {isEdit&&<><label style={S.lbl}>PDF Act adițional</label>
        <input type="file" accept=".pdf" onChange={e=>setPdfFile(e.target.files[0]||null)} style={{fontSize:12,color:G.muted,marginBottom:14}}/>
        {item?.pdf_path&&!pdfFile&&<div style={{fontSize:11,color:G.green,marginBottom:10}}>✓ PDF existent</div>}</>}
      {avertizari.map((a,i)=><div key={i} style={{fontSize:11.5,color:G.yellow,background:G.yellow+'14',border:`1px solid ${G.yellow}44`,borderRadius:6,padding:'6px 9px',marginBottom:8}}>⚠ {a}</div>)}
      <div style={{display:'flex',gap:8}}>
        <button onClick={onClose} style={{...S.btnS,flex:1}}>Anulează</button>
        <button onClick={handleSave} disabled={saving} style={{...S.btnP,flex:2,opacity:saving?0.6:1}}>{saving?'⏳...':isEdit?'✓ Salvează':citire&&!citire.propunere?.doar_valori?'✓ Confirmă și salvează':'+ Adaugă act'}</button>
      </div>
    </div>
  )

  return (
    <div style={{position:'fixed',inset:0,background:'rgba(0,0,0,0.8)',zIndex:9998,display:'flex',alignItems:'center',justifyContent:'center'}}>
      <div style={{background:G.surface,borderRadius:12,padding:24,width:lat?1040:460,maxWidth:'96vw',maxHeight:'92vh',overflowY:'auto',border:`1px solid ${G.border2}`}}>
        <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:16}}>
          <span style={{fontSize:18}}>📎</span>
          <h3 style={{margin:0,fontSize:14,color:G.text}}>{isEdit?'Editează':'Adaugă'} act adițional poliță</h3>
          <button onClick={onClose} style={{...S.btnS,marginLeft:'auto',padding:'4px 10px',fontSize:12}}>✕</button>
        </div>
        {isEdit?formular:(
          <div style={{display:'grid',gridTemplateColumns:lat?'minmax(0,1fr) minmax(0,1fr)':'1fr',gap:18}}>
            <div><PolitaCitire fisier={pdfFile} onFisier={setPdfFile} onPropunere={laPropunere} eticheta="PDF Act adițional"/></div>
            {formular}
          </div>
        )}
      </div>
    </div>
  )
}

// ══════════════════════════════════════════════════════════
// CONTRACT DETAIL MODAL — cu categorie + sens + acte aditionale
// ══════════════════════════════════════════════════════════
function ContractDetailModal({ contract, beneficiari, canWrite, isOwner, onClose, onEdit }) {
  const [toast, setToast] = useState(null)
  const benefMap = Object.fromEntries(beneficiari.map(b => [b.id, b.nume]))
  const si = STATUS_INFO[contract.status] || STATUS_INFO.draft
  const ci = CAT_INFO[contract.categorie] || CAT_INFO.altele
  const sei = SENS_INFO[contract.sens] || SENS_INFO.incasare
  const clauze = contract.ai_clauze_jsonb || {}
  const subClauze = clauze.clauze || {}

  return (
    <ModalShell title={contract.denumire} onClose={onClose} wide>
      {toast && (
        <div style={{position:'fixed', bottom:24, left:24, padding:'10px 16px', background: toast.kind==='err' ? G.red : G.green, color:'#fff', borderRadius:8, fontSize:12, fontWeight:600, zIndex:10001}}>{toast.msg}</div>
      )}
      <div style={{display:'flex', flexDirection:'column', gap:16}}>
        {/* Badges */}
        <div style={{display:'flex', alignItems:'center', gap:8, flexWrap:'wrap'}}>
          <span style={{padding:'4px 10px', borderRadius:14, background:ci.color+'22', color:ci.color, fontSize:11, fontWeight:700}}>{ci.icon} {ci.label}</span>
          <span style={{padding:'4px 10px', borderRadius:14, background:sei.color+'22', color:sei.color, fontSize:11, fontWeight:700}}>{sei.icon} {sei.label}</span>
          <span style={{padding:'4px 10px', borderRadius:14, background:si.color+'22', color:si.color, fontSize:11, fontWeight:700}}>{si.icon} {si.label}</span>
          {contract.numar_contract && <span style={{fontSize:11, color:G.muted, fontFamily:'monospace'}}>📄 {contract.numar_contract}</span>}
          <div style={{flex:1}} />
          <button
            disabled={!contract.pdf_path}
            title={contract.pdf_path ? 'Deschide PDF-ul contractului în tab nou' : 'Contractul nu are PDF încărcat'}
            onClick={async () => {
              if (!contract.pdf_path) return
              try {
                const { data, error } = await supabase.storage.from('contracte-terti').createSignedUrl(contract.pdf_path, 600)
                if (error || !data?.signedUrl) { setToast({ msg: 'Nu am putut deschide PDF-ul', kind: 'err' }); setTimeout(() => setToast(null), 4000); return }
                window.open(data.signedUrl, '_blank')
              } catch { setToast({ msg: 'Eroare la deschiderea PDF-ului', kind: 'err' }); setTimeout(() => setToast(null), 4000) }
            }}
            style={{...S.btnP, padding:'6px 12px', fontSize:12, background:G.blue, opacity: contract.pdf_path ? 1 : 0.45, cursor: contract.pdf_path ? 'pointer' : 'not-allowed'}}>
            📄 Vezi PDF contract
          </button>
          {canWrite && <button onClick={onEdit} style={{...S.btnS, padding:'6px 12px', fontSize:12}}>✏️ Editează</button>}
        </div>

        {/* Grid info */}
        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:12}}>
          {[
            ['🏢 Partener', getPartener(contract, benefMap)],
            ['💰 Valoare', fmtVal(contract)],
            // TKT-2026-0215
            ...(contract.tarif_descriere ? [['Serviciu tarifat', contract.tarif_descriere]] : []),
            ['📅 Data semnare', fmtDate(contract.data_semnare)],
            ['📅 Data termen', fmtDate(contract.data_termen)],
            ['⏱ Termen execuție', contract.termen_executie_zile ? `${contract.termen_executie_zile} zile` : '—'],
            ['🤖 Extract AI', contract.ai_extracted_at ? fmtDate(contract.ai_extracted_at) : 'Neaplicat'],
          ].map(([lbl, val]) => (
            <div key={lbl} style={{background:G.bg, borderRadius:7, padding:'8px 12px'}}>
              <div style={{fontSize:10, color:G.muted, textTransform:'uppercase', letterSpacing:'.4px', marginBottom:2}}>{lbl}</div>
              <div style={{fontSize:13, fontWeight:600, color:G.text}}>{val}</div>
            </div>
          ))}
        </div>

        {contract.observatii && (
          <div style={{...S.card, background:G.bg, padding:'10px 14px'}}>
            <div style={S.lbl}>📝 Observații</div>
            <div style={{fontSize:13, color:G.text, lineHeight:1.5}}>{contract.observatii}</div>
          </div>
        )}

        {/* AI extras */}
        {contract.ai_extracted_at && (
          <div style={{padding:14, background:G.purple+'11', border:`1px solid ${G.purple}44`, borderRadius:10}}>
            <div style={{display:'flex', alignItems:'center', gap:8, marginBottom:10}}>
              <span style={{fontSize:16}}>🤖</span>
              <span style={{fontSize:13, fontWeight:700, color:G.purple}}>Clauze extrase de Claude AI</span>
              {clauze.confidence && <span style={{marginLeft:'auto', padding:'2px 8px', background:G.purple+'22', borderRadius:10, fontSize:10, color:G.purple, fontWeight:700}}>Confidence: {clauze.confidence}%</span>}
            </div>
            {[['⚠', 'Penalități', subClauze.penalitati], ['🛡', 'Garanții', subClauze.garantii], ['💰', 'Plată', subClauze.plata], ['⛔', 'Reziliere', subClauze.reziliere], ['📌', 'Alte clauze', subClauze.observatii]]
              .filter(([,, val]) => val)
              .map(([icon, lbl, val]) => (
                <div key={lbl} style={{padding:'7px 12px', background:G.surface, borderRadius:6, marginBottom:6}}>
                  <div style={{fontSize:10, fontWeight:700, color:G.purple, marginBottom:2}}>{icon} {lbl}</div>
                  <div style={{fontSize:12, color:G.text, lineHeight:1.5}}>{val}</div>
                </div>
              ))
            }
          </div>
        )}

        {/* Acte adiționale în detail modal */}
        <ActeAditionaleSection contractId={contract.id} canWrite={canWrite} />
        <AnexaContractSection contractId={contract.id} canWrite={canWrite} />

        {/* Polițe GBE / CAR / GPL */}
        <PoliteSection contractId={contract.id} canWrite={canWrite} />

        <button onClick={onClose} style={{...S.btnS, marginTop:4}}>Închide</button>
      </div>
    </ModalShell>
  )
}

// ══════════════════════════════════════════════════════════
// BENEFICIAR MODAL (nemodificat)
// ══════════════════════════════════════════════════════════
function BeneficiarModal({ item, onClose, onSaved, onError }) {
  const isNew = !item.id
  const [f, setF] = useState({ nume:item.nume||'', cod_fiscal:item.cod_fiscal||'', adresa:item.adresa||'', contact_email:item.contact_email||'', telefon:item.telefon||'', observatii:item.observatii||'', activ:item.activ!==false })
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    if (!f.nume.trim()) return onError('Numele e obligatoriu')
    setSaving(true)
    const payload = { nume:f.nume.trim(), cod_fiscal:f.cod_fiscal.trim()||null, adresa:f.adresa.trim()||null, contact_email:f.contact_email.trim()||null, telefon:f.telefon.trim()||null, observatii:f.observatii.trim()||null, activ:f.activ }
    const { error } = isNew ? await supabase.from('beneficiari').insert(payload) : await supabase.from('beneficiari').update(payload).eq('id', item.id)
    setSaving(false)
    if (error) onError(error.message)
    else onSaved()
  }

  return (
    <ModalShell title={isNew ? '+ Adaugă beneficiar' : `✏️ ${item.nume}`} onClose={onClose}>
      <div style={{display:'flex', flexDirection:'column', gap:12}}>
        <div><label style={S.lbl}>Nume *</label><input style={S.input} value={f.nume} onChange={e => setF({...f,nume:e.target.value})} autoFocus /></div>
        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:12}}>
          <div><label style={S.lbl}>Cod fiscal</label><input style={S.input} value={f.cod_fiscal} onChange={e => setF({...f,cod_fiscal:e.target.value})} placeholder="RO12345678" /></div>
          <div><label style={S.lbl}>Telefon</label><input style={S.input} value={f.telefon} onChange={e => setF({...f,telefon:e.target.value})} /></div>
        </div>
        <div><label style={S.lbl}>Email contact</label><input style={S.input} type="email" value={f.contact_email} onChange={e => setF({...f,contact_email:e.target.value})} /></div>
        <div><label style={S.lbl}>Adresă</label><input style={S.input} value={f.adresa} onChange={e => setF({...f,adresa:e.target.value})} /></div>
        <div><label style={S.lbl}>Observații</label><textarea style={{...S.input, minHeight:50, fontFamily:'inherit', resize:'vertical'}} value={f.observatii} onChange={e => setF({...f,observatii:e.target.value})} /></div>
        <label style={{display:'flex', alignItems:'center', gap:8, cursor:'pointer'}}>
          <input type="checkbox" checked={f.activ} onChange={e => setF({...f,activ:e.target.checked})} style={{accentColor:G.green}} />
          <span style={{fontSize:13, color:G.text, fontWeight:600}}>Beneficiar activ</span>
        </label>
        <div style={{display:'flex', gap:10}}>
          <button onClick={onClose} style={{...S.btnS, flex:1}}>Anulează</button>
          <button onClick={handleSave} disabled={saving} style={{...S.btnP, flex:2, opacity:saving?0.6:1}}>{saving ? '⏳...' : isNew ? '+ Adaugă' : '✓ Salvează'}</button>
        </div>
      </div>
    </ModalShell>
  )
}

// ══════════════════════════════════════════════════════════
// MODAL SHELL
// ══════════════════════════════════════════════════════════
function ModalShell({ title, onClose, children, wide }) {
  return (
    <div onClick={onClose} style={{position:'fixed', inset:0, background:'rgba(0,0,0,0.7)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:9999, padding:20}}>
      <div onClick={e => e.stopPropagation()} style={{background:G.surface, border:`1px solid ${G.border2}`, borderRadius:14, width:'100%', maxWidth: wide ? 720 : 480, maxHeight:'90vh', overflow:'auto', padding:'22px 26px', boxShadow:'0 20px 60px rgba(0,0,0,0.5)'}}>
        <div style={{display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:16}}>
          <div style={{fontSize:17, fontWeight:800, color:G.text}}>{title}</div>
          <button onClick={onClose} style={{background:'transparent', border:'none', color:G.muted, fontSize:22, cursor:'pointer', padding:0, lineHeight:1}}>×</button>
        </div>
        {children}
      </div>
    </div>
  )
}
