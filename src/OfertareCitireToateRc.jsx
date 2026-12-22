// „🤖 Citește toate răspunsurile autorității (N)” (Răzvan 21.12.2026): un singur buton în locul a N click-uri „Citește cu AI”.
// Un singur controler pe fișa licitației (hook-ul de mai jos, ținut în LicitatieDetailModal), folosit de butonul din banda roșie
// și de cel din fila Clarificări — nu pot porni două rulări în paralel. Pașii: confirmare cu lista + costul estimat → citire
// SECVENȚIALĂ (cel mai vechi întâi) cu aceeași funcție ca butonul per document (citesteCuAi) → rezumat citite / sărite / erori →
// reîncărcarea benzii (gataN intră în reloadKey). Poarta pe cheltuială: butonul e activ doar pentru owner / responsabilul numit
// (poateCheltuiUI, ca restul procesărilor plătite din fișă); serverul decide oricum (refuzul porții oprește rularea).
// Review jak r1 (NO-GO): oprirea / generația se reverifică după recitirea stării, imediat înaintea apelului plătit; „citire per
// document în curs” e ținută de controler (ocupaDoc → eliberată la finalul citirii, nu la demontarea filei); starea canonică a benzii
// se recitește înaintea fiecărui document; eligibilitatea pe loturi se citește proaspăt la fiecare pregătire; citirile sunt paginate.
import { useState, useEffect, useRef, useCallback } from 'react'
import { supabase } from './lib/supabase.js'
import { citesteCuAi, MESAJ_POARTA } from './ofertareCitireDoc.js'
import { poateCheltuiUI } from './ofertareResponsabili.js'
import { incarcaEligibilitate, motivBlocat, mesajLot } from './OfertareLoturi.jsx'
import { paginareKeyset } from './hrDeciziiUtil.js'
import { candidatiRc, planCitire, costEstimat, costEstimatDoc, citesteToate, fmtUsd } from './ofertareCitireToateRc.js'

const G = {
  bg:'#0D1117', surface:'#161B22', card:'#1C2128', border:'#30363D', border2:'#21262D',
  text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681',
  ofertare:'#3FB6E2', green:'#3FB950', blue:'#58A6FF', orange:'#F0883E',
  yellow:'#E3B341', red:'#F85149',
}
const S = {
  btnP: { padding:'9px 18px', background:G.ofertare, color:'#0D1117', border:'none', borderRadius:7, cursor:'pointer', fontSize:13, fontWeight:700 },
  btnS: { padding:'9px 18px', background:G.surface, color:G.text, border:`1px solid ${G.border2}`, borderRadius:7, cursor:'pointer', fontSize:13 },
}

// coloanele pentru plan / cost; citit_la = analiza.citire_noi.citit_la (fără să aducem toată analiza)
const COLOANE = 'id, nume_original, tip, fisier_path, size_bytes, status_procesare, pagini, pagini_procesate, created_at, citit_la:analiza->citire_noi->>citit_la'
const fmtZi = (x) => { const d = new Date(x || ''); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('ro-RO', { timeZone: 'Europe/Bucharest' }) }
const numeDoc = (d) => d?.nume_original || `#${d?.id}`

// citirile complete, pe chei (L23): keyset pe id până la pagina goală (paginareKeyset), filtrele pe server înaintea limitei
const toateRandurile = (fac) => paginareKeyset((ultim, pas) => { let q = fac(); if (ultim != null) q = q.gt('id', ultim); return q.order('id').limit(pas) })
export const BUCATA_IN = 200   // id-uri pe o cerere .in() (URL scurt); fiecare bucată tot pe keyset

// licitatie, profile — din fișă; estePlaceholder / esteArhiva — aceleași reguli ca butonul per document (din OfertareLicitatii.jsx);
// invoke = supabase.functions.invoke (injectabil în teste). Poarta pe loturi: citită PROASPĂT la fiecare pregătire (incarcaEligibilitate).
export function useCitireToateRc({ licitatie: l, profile, estePlaceholder = () => false, esteArhiva = () => false,
  invoke = (fn, o) => supabase.functions.invoke(fn, o) }) {
  const [faza, setFaza] = useState('inactiv')       // inactiv | pregatesc | confirm | ruleaza | gata | eroare
  const [plan, setPlan] = useState(null)
  const [progres, setProgres] = useState(null)
  const [rezultat, setRezultat] = useState(null)
  const [eroare, setEroare] = useState(null)
  const [opresc, setOpresc] = useState(false)
  const [gataN, setGataN] = useState(0)             // crește la fiecare final de rulare → reloadKey pentru bandă și listă
  // Ocuparea e ținută AICI (controlerul trăiește cât fișa), nu în fila care se poate demonta (review jak r1 P1-2):
  // docRef = citiri per document în curs (ocupaDoc → eliberare la finalul citirii); lotRef = rulări „citește toate” încă în zbor
  // (inclusiv una veche care își termină documentul curent după „Oprește” / schimbarea licitației).
  const docRef = useRef(0), lotRef = useRef(0)
  const [ocupatExtern, setOcupatExtern] = useState(false)
  const [lotActiv, setLotActiv] = useState(false)
  const genRef = useRef(0), opritRef = useRef(false), licRef = useRef(l?.id)
  // L24: altă licitație / fișa închisă → generație nouă, rularea veche nu mai începe alt document și nu mai scrie în ecran
  useEffect(() => {
    licRef.current = l?.id
    genRef.current++; opritRef.current = true
    setFaza('inactiv'); setPlan(null); setProgres(null); setRezultat(null); setEroare(null); setOpresc(false)
    return () => { genRef.current++; opritRef.current = true }
  }, [l?.id])
  const poate = poateCheltuiUI(l, profile)

  // o citire per document începe: întoarce eliberarea (o singură dată), chemată când citirea se TERMINĂ (finally), oricând ar fi
  const ocupaDoc = useCallback(() => {
    let liber = false
    docRef.current++; setOcupatExtern(true)
    return () => { if (liber) return; liber = true; docRef.current--; setOcupatExtern(docRef.current > 0) }
  }, [])
  const lotInZbor = useCallback(() => lotRef.current > 0, [])

  const pregateste = async () => {
    if (!poate || faza === 'ruleaza' || faza === 'pregatesc') return
    const gen = ++genRef.current, lic = l.id
    const curent = () => gen === genRef.current && lic === licRef.current
    setFaza('pregatesc'); setEroare(null); setRezultat(null); setPlan(null)
    try {
      // starea proaspătă din ACEEAȘI funcție ca banda (ofertare_rc_stari), completă (paginată); eroarea ≠ „nimic de citit” (L18)
      const stari = await toateRandurile(() => supabase.rpc('ofertare_rc_stari', { p_licitatie_id: lic }))
      if (!curent()) return
      const ids = candidatiRc(stari).map(x => x.id)
      const detalii = []
      for (let k = 0; k < ids.length; k += BUCATA_IN) {
        const bucata = ids.slice(k, k + BUCATA_IN)
        detalii.push(...await toateRandurile(() => supabase.from('ofertare_documente_atribuire').select(COLOANE).eq('licitatie_id', lic).in('id', bucata)))
        if (!curent()) return
      }
      const el = await incarcaEligibilitate(lic)   // harta proaspătă: trierea pe loturi poate fi schimbat-o cu fișa deschisă
      if (!curent()) return
      const p = planCitire(stari, detalii, { estePlaceholder, esteArhiva, blocat: (id) => { const b = motivBlocat(el, id); return b ? mesajLot(b) : null } })
      setPlan({ ...p, cost: costEstimat(p.deCitit) }); setFaza('confirm')
    } catch (e) {
      if (curent()) { setEroare(e?.message || String(e)); setFaza('eroare') }
    }
  }

  const porneste = async () => {
    // refurile, nu starea randată: o citire per document / o rulare veche pornite între timp blochează (fără suprapunere)
    if (faza !== 'confirm' || !plan?.deCitit?.length || !poate || docRef.current > 0 || lotRef.current > 0) return
    const gen = ++genRef.current, lic = l.id
    const curent = () => gen === genRef.current && lic === licRef.current
    lotRef.current++; setLotActiv(true)
    opritRef.current = false; setOpresc(false); setFaza('ruleaza'); setProgres({ i: 0, n: plan.deCitit.length, nume: '', text: '' })
    let rez
    try {
      rez = await citesteToate(plan.deCitit, {
        citesteUnul: (d, status, onProgres) => citesteCuAi(invoke, d.id, status, { onProgres }),
        // ca butonul per document, starea se recitește chiar înainte: starea CANONICĂ a benzii (citit / text_neverificat / …) + rândul
        stareProaspata: async (d) => {
          const { data: s, error: e1 } = await supabase.rpc('ofertare_rc_stari', { p_licitatie_id: lic }).eq('id', d.id)
          if (e1) return { eroare: e1.message || 'eroare' }
          const { data, error } = await supabase.from('ofertare_documente_atribuire').select('id, status_procesare, citit_la:analiza->citire_noi->>citit_la')
            .eq('id', d.id).eq('licitatie_id', lic).maybeSingle()
          if (error) return { eroare: error.message || 'eroare' }
          if (!data || !Array.isArray(s) || s.length !== 1) return null
          return { ...data, stare: s[0].stare }
        },
        oprit: () => opritRef.current || !curent(),
        onProgres: (p) => { if (curent()) setProgres({ i: p.i, n: p.n, nume: numeDoc(p.doc), text: p.text }) },
      })
    } finally {
      lotRef.current--; setLotActiv(lotRef.current > 0)
    }
    if (!curent()) return   // fișa s-a închis / altă licitație: rularea s-a oprit după documentul în curs, nimic de afișat
    setRezultat({ ...rez, sarite: [...plan.sarite.map(x => ({ ...x, dinPlan: true })), ...rez.sarite] })
    setProgres(null); setFaza('gata'); setGataN(x => x + 1)
  }

  const opreste = () => { opritRef.current = true; setOpresc(true) }
  const inchide = () => { if (faza === 'ruleaza') return; genRef.current++; setFaza('inactiv'); setPlan(null); setRezultat(null); setEroare(null) }
  return { faza, plan, progres, rezultat, eroare, opresc, gataN, poate, ocupatExtern, lotActiv, ocupaDoc, lotInZbor, pregateste, porneste, opreste, inchide }
}

// Butonul (banda roșie și fila Clarificări). n = răspunsurile necitite / citite parțial (aceeași numărătoare ca banda).
export function ButonCitireToateRc({ c, n, mic = false }) {
  if (!c || !(n > 0)) return null
  const ocupat = c.faza === 'ruleaza' || c.faza === 'pregatesc'
  const dez = !c.poate || ocupat || c.ocupatExtern || c.lotActiv
  const title = !c.poate ? MESAJ_POARTA
    : c.ocupatExtern ? 'Se citește deja un document — așteaptă să termine'
    : c.lotActiv && !ocupat ? 'Se termină documentul în curs al rulării anterioare — încearcă după'
    : 'Citește cu AI (Sonnet), unul după altul, toate răspunsurile autorității necitite sau citite parțial — întâi vezi lista și costul estimat'
  const eticheta = c.faza === 'ruleaza' && c.progres ? `⏳ citesc ${c.progres.i}/${c.progres.n}…`
    : c.faza === 'pregatesc' ? '⏳ pregătesc lista…'
    : `${c.poate ? '🤖' : '🔒'} Citește toate răspunsurile autorității (${n})`
  return (
    <button data-citeste-toate="1" disabled={dez} onClick={c.pregateste} title={title}
      style={{ ...(mic ? S.btnS : S.btnP), ...(mic ? { padding:'4px 11px', fontSize:12, color:G.ofertare, borderColor:G.ofertare + '66' } : { borderRadius:10 }),
        cursor: dez ? 'default' : 'pointer', opacity: dez ? .55 : 1 }}>
      {eticheta}
    </button>
  )
}

// Panoul: confirmare → progres → rezumat. Se afișează o singură dată în fișă (sub bandă), oricare buton l-ar fi deschis.
export function PanouCitireToateRc({ c }) {
  const ref = useRef(null)
  useEffect(() => { if (c?.faza && c.faza !== 'inactiv') ref.current?.scrollIntoView?.({ block: 'nearest' }) }, [c?.faza])
  if (!c || c.faza === 'inactiv') return null
  const cadru = { background:G.surface, border:`1.5px solid ${G.ofertare}88`, borderRadius:12, padding:'12px 16px', margin:'-6px 0 16px', fontSize:13 }
  const titlu = <div style={{ fontWeight:800, fontSize:14, marginBottom:6 }}>🤖 Citește toate răspunsurile autorității</div>
  const listaSarite = (sarite) => sarite.length > 0 && (
    <div style={{ marginTop:8 }}>
      <div style={{ fontWeight:700, color:G.muted, fontSize:12.5 }}>Sărite ({sarite.length}):</div>
      <ul style={{ margin:'4px 0 0', paddingLeft:18, color:G.muted, fontSize:12.5 }}>
        {sarite.map((x, i) => <li key={`${x.doc.id}:${i}`}>{numeDoc(x.doc)} — {x.motiv}</li>)}
      </ul>
    </div>
  )
  if (c.faza === 'pregatesc') return <div ref={ref} data-panou-citeste-toate="1" style={cadru}>{titlu}<div style={{ color:G.muted }}>⏳ pregătesc lista și costul…</div></div>
  if (c.faza === 'eroare') return (
    <div ref={ref} data-panou-citeste-toate="1" style={cadru}>{titlu}
      <div style={{ color:G.red }}>⚠ Nu pot pregăti lista: {c.eroare}. Nu s-a pornit nicio citire.</div>
      <button style={{ ...S.btnS, marginTop:8 }} onClick={c.inchide}>Închide</button>
    </div>
  )
  if (c.faza === 'confirm') {
    const { deCitit, sarite, cost } = c.plan
    return (
      <div ref={ref} data-panou-citeste-toate="1" style={cadru}>{titlu}
        {deCitit.length === 0
          ? <div style={{ color:G.muted }}>Nimic de citit acum — toate răspunsurile din bandă sunt sărite (motivul e lângă fiecare).</div>
          : <>
            <div>Citesc <b>{deCitit.length}</b> {deCitit.length === 1 ? 'document' : 'documente'}, unul după altul, de la cel mai vechi la cel mai nou.
              Cost estimat <b style={{ color:G.yellow }}>≈ {fmtUsd(cost.usd)}</b> (Sonnet 5.5, ~{cost.pagini} pagini
              {cost.cuPaginiEstimate ? `; la ${cost.cuPaginiEstimate} ${cost.cuPaginiEstimate === 1 ? 'document paginile sunt estimate' : 'documente paginile sunt estimate'} din mărimea fișierului` : ''}).
              Costul real apare la „Cost AI”.</div>
            <ol style={{ margin:'6px 0 0', paddingLeft:22 }}>
              {deCitit.map(d => { const k = costEstimatDoc(d); return (
                <li key={d.id} style={{ marginBottom:2 }}>{numeDoc(d)} <span style={{ color:G.dim }}>· 📅 {fmtZi(d.created_at)} · {k.pagini} pag.{k.estimat ? ' (estimat)' : ''} ·{' '}
                  {k.peFelii ? 'citire pe felii + rezumat' : 'doar rezumat (textul e deja extras)'} · ~{fmtUsd(k.usd)}</span></li>) })}
            </ol>
          </>}
        {listaSarite(sarite)}
        <div style={{ display:'flex', gap:10, marginTop:10, flexWrap:'wrap', alignItems:'center' }}>
          {deCitit.length > 0 && <button style={{ ...S.btnP, opacity: c.ocupatExtern || c.lotActiv || !c.poate ? .55 : 1 }} disabled={c.ocupatExtern || c.lotActiv || !c.poate} onClick={c.porneste}>▶ Pornește citirea ({deCitit.length})</button>}
          <button style={S.btnS} onClick={c.inchide}>{deCitit.length ? 'Renunț' : 'Închide'}</button>
          {c.ocupatExtern && <span style={{ fontSize:12, color:G.yellow }}>Se citește deja un document — așteaptă să termine.</span>}
          {c.lotActiv && !c.ocupatExtern && <span style={{ fontSize:12, color:G.yellow }}>Se termină documentul în curs al rulării anterioare — încearcă după.</span>}
        </div>
      </div>
    )
  }
  if (c.faza === 'ruleaza') {
    const p = c.progres || {}
    return (
      <div ref={ref} data-panou-citeste-toate="1" style={cadru}>{titlu}
        <div style={{ display:'flex', gap:12, alignItems:'center', flexWrap:'wrap' }}>
          <div style={{ flex:1, minWidth:240 }}><b data-progres="1">{p.i || 0}/{p.n || 0}</b>{p.nume ? ` · ${p.nume}` : ''}{p.text ? <span style={{ color:G.muted }}> · {p.text}</span> : null}</div>
          <button style={{ ...S.btnS, color:G.red, borderColor:G.red + '66', opacity: c.opresc ? .55 : 1 }} disabled={c.opresc} onClick={c.opreste}>
            {c.opresc ? '⏹ se oprește după documentul în curs…' : '⏹ Oprește'}</button>
        </div>
      </div>
    )
  }
  const r = c.rezultat
  return (
    <div ref={ref} data-panou-citeste-toate="1" style={cadru}>{titlu}
      <div style={{ fontWeight:700 }} data-rezumat="1">
        <span style={{ color:G.green }}>✅ citite {r.citite.length}</span> · <span style={{ color:G.muted }}>sărite {r.sarite.length}</span> ·{' '}
        <span style={{ color: r.erori.length ? G.red : G.muted }}>erori {r.erori.length}</span>
        {r.neincepute.length > 0 && <span style={{ color:G.orange }}> · neîncepute {r.neincepute.length}</span>}
      </div>
      {r.oprit && <div style={{ marginTop:4, color:G.orange }}>Oprit la cererea ta — documentele neîncepute rămân în bandă.</div>}
      {r.poarta && <div style={{ marginTop:4, color:G.yellow }}>🔒 {MESAJ_POARTA}</div>}
      {r.citite.length > 0 && <div style={{ marginTop:6, color:G.green, fontSize:12.5 }}>Citite: {r.citite.map(x => numeDoc(x.doc)).join(' · ')}</div>}
      {r.erori.length > 0 && (
        <div style={{ marginTop:8 }}>
          <div style={{ fontWeight:700, color:G.red, fontSize:12.5 }}>Erori ({r.erori.length}):</div>
          <ul style={{ margin:'4px 0 0', paddingLeft:18, color:G.red, fontSize:12.5 }}>
            {r.erori.map((x, i) => <li key={`${x.doc.id}:${i}`}>{numeDoc(x.doc)} — {x.motiv}</li>)}
          </ul>
        </div>
      )}
      {listaSarite(r.sarite)}
      {r.neincepute.length > 0 && <div style={{ marginTop:6, color:G.orange, fontSize:12.5 }}>Neîncepute: {r.neincepute.map(numeDoc).join(' · ')}</div>}
      <button style={{ ...S.btnS, marginTop:10 }} onClick={c.inchide}>Închide</button>
    </div>
  )
}
