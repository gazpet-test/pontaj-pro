// ════════════════════════════════════════════════════════════════════════════
// LOGISTICĂ — Service pe TREPTE (utilaje pe senile), faza 1 (migrarea 20270302a)
// ════════════════════════════════════════════════════════════════════════════
// Treptele (500 / 1000 / 2000 / … h) și lista operațiilor pe treaptă vin din BD (șablonul), nu din cod; treapta următoare,
// restanțele și operațiile cerute le calculează SQL-ul (v_ment_trepte_stare, fn_ment_propunere). Ecranul:
//   * lista utilajelor cu plan: de făcut (depășit / aproape), ore necunoscute, la zi, „fără bază” (separat, NU roșu);
//   * „Service <treaptă>”: fișa cu operațiile treptei PRE-BIFATE; mecanicul debifează ce n-a făcut (rămâne restanță) și scrie orele;
//     finalizarea = UN RPC atomic (fișa + intrările + evidența + baza nouă), cu cheie de idempotență și registru local (L04 / L05);
//   * „Plan”: șablonul pus pe utilaj de om, cu baza (ultima treaptă făcută) și rodajul (o singură dată, 250 h).
// Pozele sunt opționale: se atașează din fișa creată (fila Service → fișa → documente).
import { useState, useEffect, useMemo, useRef } from 'react'
import { supabase } from './lib/supabase.js'
import { aziBucuresti } from './lib/service.js'
import { PRAG_CITIRI, verificaCitire } from './lib/citiriBord.js'
import * as T from './lib/mentenantaTrepte.js'

const G = {
  bg:'#0D1117', surface:'#161B22', border:'#21262D', border2:'#30363D',
  text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681',
  blue:'#58A6FF', green:'#3FB950', red:'#F85149', yellow:'#D29922', orange:'#F0883E',
  logistica:'#E3B341',
}
const S = {
  card: { background:G.surface, border:`1px solid ${G.border}`, borderRadius:12 },
  input: { background:G.bg, border:`1px solid ${G.border2}`, color:G.text, borderRadius:8, padding:'8px 12px', fontFamily:'inherit', fontSize:14, outline:'none', width:'100%' },
  btnP: { background:G.logistica, color:'#000', border:'none', borderRadius:8, padding:'9px 18px', fontFamily:'inherit', fontSize:14, fontWeight:700, cursor:'pointer' },
  btnS: { background:G.surface, color:G.text, border:`1px solid ${G.border}`, borderRadius:8, padding:'7px 14px', fontFamily:'inherit', fontSize:13, fontWeight:600, cursor:'pointer' },
  eticheta: { fontSize:11, color:G.logistica, fontWeight:700, textTransform:'uppercase', letterSpacing:'.6px', marginBottom:8 },
  overlay: { position:'fixed', inset:0, background:'#000000cc', zIndex:320, display:'flex', alignItems:'flex-start', justifyContent:'center', padding:'30px 16px', overflowY:'auto' },
}
const CULOARE = { red: G.red, orange: G.orange, yellow: G.yellow, green: G.green, muted: G.muted }
const numeActiv = a => a ? [a.cod_intern, a.nr_inmatriculare, [a.marca, a.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || `Utilaj #${a.id}` : 'Utilaj necunoscut'
const fmtOre = n => n == null ? '—' : `${Number(n).toLocaleString('ro-RO')} h`
const cheieNoua = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : null)
const stocare = () => { try { return window.localStorage } catch { return null } }

function Badge({ nivel }) {
  const n = T.NIVEL[nivel] || { eticheta: nivel || '?', culoare: 'muted' }
  const c = CULOARE[n.culoare] || G.muted
  return <span style={{padding:'2px 8px', borderRadius:10, background:c + '22', color:c, fontSize:11, fontWeight:700, whiteSpace:'nowrap'}}>{n.eticheta}</span>
}
function Orientativ({ stare }) {
  if (stare === 'confirmat') return null
  return <span title="Lista operațiilor nu e încă confirmată de șeful de parc" style={{padding:'1px 6px', borderRadius:6, border:`1px solid ${G.yellow}`, color:G.yellow, fontSize:10, fontWeight:700}}>{stare === 'retras' ? 'RETRAS' : 'ORIENTATIV'}</span>
}

// ════════════════════════════════════════════════════════════════════════════
// PANOUL: lista utilajelor pe trepte
// ════════════════════════════════════════════════════════════════════════════
export default function MentenantaTreptePanel({ active, canEdit, onClose, showToast, onFisaCreata }) {
  const [randuri, setRanduri] = useState(null)
  const [sabloane, setSabloane] = useState([])
  const [eroare, setEroare] = useState(null)
  const [lipsaMigrare, setLipsaMigrare] = useState(false)
  const [reload, setReload] = useState(0)
  const [service, setService] = useState(null)    // rândul de stare pentru care e deschisă fișa
  const [plan, setPlan] = useState(null)          // { activ_id, rand|null } pentru fereastra de plan
  const gen = useRef(0)
  const activePeId = useMemo(() => new Map((active || []).map(a => [String(a.id), a])), [active])

  useEffect(() => {
    const g = ++gen.current
    setEroare(null)
    ;(async () => {
      // L23: citire COMPLETĂ cu keyset (până la pagina goală), pe cheia unică a fiecărei liste
      const pag = (tabel, sel, cheie) => dupa => { let q = supabase.from(tabel).select(sel).order(cheie).limit(500); if (dupa != null) q = q.gt(cheie, dupa); return q }
      const [st, sb] = await Promise.all([
        T.citesteToate(pag('v_ment_trepte_stare', '*', 'asignare_id'), { cheie: 'asignare_id' }),
        T.citesteToate(pag('logistica_ment_sabloane', 'id, clasa, nume, versiune, stare, pas_ore', 'id')),
      ])
      if (g !== gen.current) return
      const err = st.error || sb.error
      if (err) {
        if (T.migrareLipsa(err)) { setLipsaMigrare(true); setRanduri([]); return }
        setEroare(err.message || String(err)); setRanduri(null); return
      }
      setRanduri(st.rows); setSabloane(sb.rows.sort((a, b) => String(a.clasa).localeCompare(String(b.clasa), 'ro') || b.versiune - a.versiune))
    })().catch(e => { if (g === gen.current) setEroare(e.message || String(e)) })
  }, [reload])

  const grupe = useMemo(() => T.grupeazaStare(randuri), [randuri])
  const faraPlan = useMemo(() => {
    const cu = new Set((randuri || []).map(r => String(r.activ_id)))
    return (active || []).filter(a => !cu.has(String(a.id)) && a.vandut !== true && a.categorie?.tip === 'Utilaj')
  }, [randuri, active])

  const Rand = ({ r }) => {
    const a = activePeId.get(String(r.activ_id))
    const restante = Array.isArray(r.restante) ? r.restante : []
    const rodaj = Array.isArray(r.rodaj) ? r.rodaj : []
    return (
      <div style={{padding:'10px 12px', borderBottom:`1px solid ${G.border}`, display:'grid', gridTemplateColumns:'minmax(0,2.2fr) minmax(0,1.6fr) 110px auto', gap:10, alignItems:'center'}}>
        <div style={{minWidth:0}}>
          <div style={{fontSize:13, fontWeight:700, color:G.text, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap'}}>{numeActiv(a || { id: r.activ_id })}</div>
          <div style={{fontSize:11, color:G.muted, display:'flex', gap:6, alignItems:'center', flexWrap:'wrap'}}>{r.sablon_nume} <Orientativ stare={r.sablon_stare} /></div>
        </div>
        <div style={{fontSize:12, color:G.text}}>
          {r.nivel === 'fara_baza' ? <span style={{color:G.muted}}>Ultima treaptă făcută: necunoscută</span> : <>
            <div><strong>{T.textTreapta(r.eticheta_ore, r.urmatoarea_treapta_ore)}</strong> · contor {fmtOre(r.ore_live)}</div>
            {r.ore_ramase != null && <div style={{color: r.ore_ramase < 0 ? G.red : r.ore_ramase <= T.PRAG_ORE ? G.orange : G.muted}}>
              {r.ore_ramase < 0 ? `depășit cu ${fmtOre(Math.abs(r.ore_ramase))}` : `${fmtOre(r.ore_ramase)} până la treaptă`}</div>}
            {restante.length > 0 && <div style={{color:G.red, fontSize:11}}>Restanțe: {restante.map(x => x.denumire).join(', ')}</div>}
            {rodaj.length > 0 && <div style={{color:G.yellow, fontSize:11}}>Rodaj: {rodaj.map(x => `${x.denumire} (la ${fmtOre(x.scadent_ore)})`).join(', ')}</div>}
          </>}
        </div>
        <div><Badge nivel={r.nivel} /></div>
        <div style={{display:'flex', gap:6, justifyContent:'flex-end', flexWrap:'wrap'}}>
          {canEdit && r.nivel !== 'fara_baza' && <button onClick={() => setService(r)} style={{...S.btnP, padding:'6px 12px', fontSize:12}}>
            {(restante.length > 0 || rodaj.length > 0) && r.ore_ramase != null && r.ore_ramase > T.PRAG_ORE ? 'Service restanțe' : T.textTreapta(r.eticheta_ore, r.urmatoarea_treapta_ore)}</button>}
          {canEdit && <button onClick={() => setPlan({ activ_id: r.activ_id, rand: r })} style={{...S.btnS, padding:'6px 10px', fontSize:12}}>{r.nivel === 'fara_baza' ? 'Stabilește baza' : 'Plan'}</button>}
        </div>
      </div>
    )
  }
  const Sectiune = ({ titlu, lista, gol, culoare = G.logistica }) => (
    <div style={{marginBottom:16}}>
      <div style={{...S.eticheta, color: culoare}}>{titlu} ({lista.length})</div>
      {lista.length === 0 ? <div style={{fontSize:12, color:G.dim, fontStyle:'italic'}}>{gol}</div>
        : <div style={{border:`1px solid ${G.border}`, borderRadius:8, overflow:'hidden'}}>{lista.map(r => <Rand key={r.asignare_id} r={r} />)}</div>}
    </div>
  )

  return (
    <div onClick={onClose} style={S.overlay}>
      <div onClick={e => e.stopPropagation()} style={{...S.card, padding:22, width:'100%', maxWidth:1080, borderTop:`3px solid ${G.logistica}`}}>
        <div style={{display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:14, paddingBottom:12, borderBottom:`1px solid ${G.border}`}}>
          <div>
            <div style={{fontSize:18, fontWeight:800, color:G.text}}>🪜 Service pe trepte — utilaje pe senile</div>
            <div style={{fontSize:11, color:G.muted, marginTop:3}}>Treptele (500 / 1000 / 2000 h …) sunt cumulative. Bifat = făcut; nebifat = rămâne restanță pe utilaj.</div>
          </div>
          <div style={{display:'flex', gap:8}}>
            {canEdit && !lipsaMigrare && <button onClick={() => setPlan({ activ_id: null, rand: null })} style={S.btnS}>+ Utilaj în plan</button>}
            <button onClick={onClose} style={{background:'transparent', border:'none', color:G.muted, fontSize:22, cursor:'pointer'}}>×</button>
          </div>
        </div>
        {lipsaMigrare ? <div style={{padding:20, color:G.muted, textAlign:'center'}}>Funcția nu e încă pornită în baza de date.</div>
          : eroare ? <div style={{padding:16, color:G.red}}>Nu s-a putut încărca lista: {eroare} <button onClick={() => setReload(x => x + 1)} style={{...S.btnS, marginLeft:8}}>Reîncearcă</button></div>
          : randuri === null ? <div style={{padding:20, color:G.muted}}>Se încarcă…</div>
          : <>
            <Sectiune titlu="De făcut" lista={grupe.deFacut} gol="Niciun utilaj depășit sau aproape de treaptă." culoare={G.red} />
            <Sectiune titlu="Ore necunoscute" lista={grupe.faraOre} gol="—" culoare={G.yellow} />
            <Sectiune titlu="La zi" lista={grupe.ok} gol="—" culoare={G.green} />
            <Sectiune titlu="Fără bază (istoric necunoscut — nu e alertă)" lista={grupe.faraBaza} gol="—" culoare={G.muted} />
            {grupe.necunoscut.length > 0 && <Sectiune titlu="Stare necunoscută" lista={grupe.necunoscut} gol="—" culoare={G.muted} />}
          </>}
      </div>
      {service && <ServiceTreaptaModal rand={service} activ={activePeId.get(String(service.activ_id))} showToast={showToast}
        onClose={() => setService(null)} onGata={r => { const rnd = service; setService(s => (s === rnd ? null : s)); setReload(x => x + 1); onFisaCreata?.(r) }} />}
      {plan && <PlanModal activId={plan.activ_id} rand={plan.rand} sabloane={sabloane} faraPlan={faraPlan} activePeId={activePeId} showToast={showToast}
        onClose={() => setPlan(null)} onGata={() => { setPlan(null); setReload(x => x + 1) }} />}
    </div>
  )
}

// ════════════════════════════════════════════════════════════════════════════
// FIȘA „Service <treaptă>”
// ════════════════════════════════════════════════════════════════════════════
function ServiceTreaptaModal({ rand, activ, showToast, onClose, onGata }) {
  const activId = rand.activ_id
  const [uid, setUid] = useState(undefined)
  const [ore, setOre] = useState(rand.ore_live != null ? String(rand.ore_live) : '')
  const [data, setData] = useState(aziBucuresti())
  const [observatii, setObservatii] = useState('')
  // treapta nu e încă scadentă, dar sunt restanțe / rodaj: fișa pornește pe „doar restanțe” (omul poate alege treapta)
  const [doarRestante, setDoarRestante] = useState(() => ((Array.isArray(rand.restante) && rand.restante.length > 0) || (Array.isArray(rand.rodaj) && rand.rodaj.length > 0))
    && rand.ore_ramase != null && rand.ore_ramase > T.PRAG_ORE)
  const [prop, setProp] = useState(null)
  const [eroareProp, setEroareProp] = useState(null)
  const [bife, setBife] = useState({})
  const [trimite, setTrimite] = useState(false)
  const [nelamurit, setNelamurit] = useState(null)   // intrarea din registru cu rezultat necunoscut (L05)
  const gen = useRef(0)
  const cheie = useRef(null)
  // r2 P2: un răspuns care sosește după închiderea ferestrei NU mai acționează (nu închide fișa deschisă între timp pentru alt utilaj)
  const montat = useRef(true)
  useEffect(() => { montat.current = true; return () => { montat.current = false } }, [])
  const gata = r => { if (montat.current) onGata(r) }
  const toast = (m, tip) => { if (montat.current) showToast(m, tip) }

  // r2 P1: fără identitate confirmată nu se trimite nimic (registrul local e pe cont; o cerere fără cont n-ar mai putea fi regăsită)
  const [reUid, setReUid] = useState(0)
  useEffect(() => {
    let viu = true
    setUid(undefined)
    supabase.auth.getUser().then(({ data: d, error }) => { if (viu) setUid(!error && d?.user?.id ? d.user.id : null) }).catch(() => { if (viu) setUid(null) })
    return () => { viu = false }
  }, [reUid])
  // o cerere rămasă cu rezultat necunoscut pe acest utilaj (alt tab / reîncărcare): se lămurește ÎNAINTE de orice cerere nouă
  useEffect(() => {
    if (!uid) return
    const r = T.citesteInZbor(stocare(), uid, activId)
    if (r.length) setNelamurit(r[0])
  }, [uid, activId])

  // propunerea serverului pentru orele scrise (generație: răspunsurile vechi se ignoră, L24)
  useEffect(() => {
    const g = ++gen.current
    const o = T.intreg(ore)
    setEroareProp(null)
    const t = setTimeout(async () => {
      const { data: d, error } = await supabase.rpc('fn_ment_propunere', { p_activ: activId, p_ore_contor: doarRestante ? null : o })
      if (g !== gen.current) return
      if (error) { setProp(null); setEroareProp(error.hint || T.MESAJ_COD[error.message] || error.message); return }
      setProp(d); setBife(prev => T.bifeDupaPropunere(prev, d))   // alegerile omului rămân (r1 P1)
    }, 350)
    return () => clearTimeout(t)
  }, [ore, doarRestante, activId])

  const v = useMemo(() => T.valideazaService({ ore, data, observatii, bife }, prop, aziBucuresti()), [ore, data, observatii, bife, prop])
  const areRestante = (Array.isArray(rand.restante) && rand.restante.length > 0) || (Array.isArray(rand.rodaj) && rand.rodaj.length > 0)

  // lămurirea pe cheie, pe intenția COMPLETĂ (r2): 'gasit' (a trecut → iese din registru) / 'absent' (nu s-a scris) /
  // 'necunoscut' (citirea a eșuat: cheia RĂMÂNE) / 'conflict' (pe cheie e alt service: NU e succes; rămâne până decide omul)
  const lamureste = async (payload) => {
    const res = await supabase.from('logistica_ment_servicii').select(T.COLOANE_LAMURIRE).eq('cheie', payload.p_cheie)
    const r = T.rezultatLamurire(res, payload, uid)
    if (r === 'gasit') {
      T.stergeInZbor(stocare(), payload.p_cheie); cheie.current = null
      if (montat.current) setNelamurit(null)
      toast('✓ Service-ul fusese salvat.', 'success'); gata(res.data[0])
    }
    if (r === 'conflict' && montat.current) setNelamurit({ ...(T.intrare(stocare(), payload.p_cheie) || { payload }), conflict: true })
    return r
  }
  const pastreazaNelamurit = (payload, motiv) => {
    if (montat.current) setNelamurit(T.intrare(stocare(), payload.p_cheie) || { payload })
    toast(`Nu se știe dacă s-a salvat (${motiv}). Apasă „Verifică / retrimite” — aceeași cerere, fără dublură.`, 'warn')
  }
  // decizia omului pe un conflict: cererea veche iese din registru (service-ul găsit pe cheie rămâne în BD, vizibil în listă)
  const renuntaLaCererea = () => {
    if (!nelamurit?.conflict || !window.confirm('Pe cheia acestei cereri e salvat alt service (vezi fișele utilajului). Renunți la cererea veche din acest browser?')) return
    T.stergeInZbor(stocare(), nelamurit.payload.p_cheie); cheie.current = null; setNelamurit(null)
  }

  const ruleaza = async (payload) => {
    if (!montat.current) return
    setTrimite(true)
    try {
      try { T.scrieInZbor(stocare(), payload, uid) } catch (e) { showToast('Nu pot ține evidența cererii în browser (' + e.message + '): nu trimit.', 'error'); return }
      const res = await supabase.rpc('fn_ment_service_finalizeaza', payload)
      const c = T.clasificaRaspuns(res, T.serviciuValid)
      if (c.tip === 'ok') {
        T.stergeInZbor(stocare(), payload.p_cheie); cheie.current = null
        if (montat.current) setNelamurit(null)
        toast(`✓ ${T.textTreapta(c.rezultat.eticheta_ore, c.rezultat.treapta_ore)} salvat: ${c.rezultat.facute} făcute${c.rezultat.nefacute ? `, ${c.rezultat.nefacute} rămase restanțe` : ''}.`, 'success')
        gata(c.rezultat); return
      }
      if (c.tip === 'necunoscut') { pastreazaNelamurit(payload, c.motiv); return }
      // refuz cert al ACESTUI apel: un apel anterior cu aceeași cheie poate totuși să fi trecut → se lămurește pe server înainte de a uita cheia
      const l = await lamureste(payload)
      if (l === 'gasit') return
      if (l === 'necunoscut') { pastreazaNelamurit(payload, 'verificarea pe server a eșuat'); return }
      if (l === 'conflict') { toast(c.mesaj + ' Pe cheie e salvat alt service: verifică fișele utilajului.', 'error'); return }
      T.stergeInZbor(stocare(), payload.p_cheie); cheie.current = null
      if (montat.current) setNelamurit(null)
      toast(c.mesaj, 'error')
    } finally { if (montat.current) setTrimite(false) }
  }
  const verificaSauRetrimite = async () => {
    const p = nelamurit.payload
    setTrimite(true)
    let l
    try { l = await lamureste(p) } finally { if (montat.current) setTrimite(false) }
    if (l === 'absent' && montat.current) await ruleaza(p)   // nu s-a scris: retrimitere IDENTICĂ, aceeași cheie (doar cu fereastra deschisă)
    else if (l === 'necunoscut') toast('Verificarea pe server a eșuat: cererea rămâne nelămurită, încearcă din nou.', 'warn')
    else if (l === 'conflict') toast('Pe cheia acestei cereri e salvat alt service: verifică fișele utilajului, apoi decide.', 'error')
  }

  const salveaza = async () => {
    if (!v.ok || !prop || !uid) return
    const o = T.intreg(ore)
    const av = verificaCitire('Ore contor', o, rand.ore_live, PRAG_CITIRI.ore)
    if (av && !window.confirm(`⚠️ ${av}\n\nO cifră greșită aici strică alertele utilajului. Salvez oricum?`)) return
    if (v.restanteNoi.length && !window.confirm(`${v.restanteNoi.length} operații ale treptei NU sunt bifate și rămân restanțe:\n• ${v.restanteNoi.map(l => l.denumire).join('\n• ')}\n\nContinui?`)) return
    if (!cheie.current) cheie.current = cheieNoua()
    if (!cheie.current) { showToast('Browserul nu poate genera cheia cererii.', 'error'); return }
    await ruleaza(T.payloadService(cheie.current, activId, prop, { ore, data, observatii, bife, doarRestante }))
  }

  return (
    <div onClick={e => { e.stopPropagation(); if (!trimite) onClose() }} style={{...S.overlay, zIndex:330}}>
      <div onClick={e => e.stopPropagation()} style={{...S.card, padding:22, width:'100%', maxWidth:760, borderTop:`3px solid ${G.logistica}`}}>
        <div style={{display:'flex', justifyContent:'space-between', marginBottom:12}}>
          <div>
            <div style={{fontSize:17, fontWeight:800, color:G.text}}>{prop && !doarRestante ? T.textTreapta(prop.eticheta_ore, prop.treapta_ore) : 'Service pe trepte'}</div>
            <div style={{fontSize:12, color:G.muted}}>{numeActiv(activ || { id: activId })} · {rand.sablon_nume} <Orientativ stare={rand.sablon_stare} /></div>
          </div>
          <button onClick={onClose} disabled={trimite} title={trimite ? 'Se salvează…' : 'Închide'} style={{background:'transparent', border:'none', color:G.muted, fontSize:22, cursor: trimite ? 'wait' : 'pointer'}}>×</button>
        </div>

        {uid === null && <div style={{padding:12, marginBottom:12, border:`1px solid ${G.red}`, borderRadius:8, color:G.red, fontSize:12}}>
          Contul nu a putut fi confirmat: nu se poate salva acum.
          <button onClick={() => setReUid(x => x + 1)} style={{...S.btnS, marginLeft:8, padding:'4px 10px', fontSize:12}}>Reîncearcă</button>
        </div>}
        {nelamurit && <div style={{padding:12, marginBottom:12, border:`1px solid ${nelamurit.conflict ? G.red : G.yellow}`, borderRadius:8, color: nelamurit.conflict ? G.red : G.yellow, fontSize:12}}>
          {nelamurit.conflict
            ? <>Pe cheia cererii anterioare ({nelamurit.payload.p_ore_contor} h, {nelamurit.payload.p_data}) e salvat ALT service: verifică fișele utilajului.</>
            : <>O cerere anterioară pe acest utilaj ({nelamurit.payload.p_ore_contor} h, {nelamurit.payload.p_data}) are rezultat necunoscut.</>}
          <div style={{display:'flex', gap:8, marginTop:8}}>
            {!nelamurit.conflict && <button disabled={trimite || !uid} onClick={verificaSauRetrimite} style={{...S.btnP, padding:'6px 12px', fontSize:12}}>Verifică / retrimite</button>}
            {nelamurit.conflict && <button disabled={trimite} onClick={renuntaLaCererea} style={{...S.btnS, padding:'6px 12px', fontSize:12, color:G.red}}>Renunță la cererea veche</button>}
          </div>
        </div>}

        <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:12}}>
          <label style={{fontSize:12, color:G.muted}}>Ore la contor *
            <input type="number" min="0" step="1" value={ore} onChange={e => setOre(e.target.value)} disabled={!!nelamurit} style={{...S.input, marginTop:4}} /></label>
          <label style={{fontSize:12, color:G.muted}}>Data service-ului *
            <input type="date" value={data} max={aziBucuresti()} onChange={e => setData(e.target.value)} disabled={!!nelamurit} style={{...S.input, marginTop:4}} /></label>
        </div>
        {areRestante && <label style={{display:'flex', gap:8, alignItems:'center', fontSize:12, color:G.text, marginBottom:10}}>
          <input type="checkbox" checked={doarRestante} onChange={e => setDoarRestante(e.target.checked)} disabled={!!nelamurit} /> Doar restanțele / rodajul (fără treaptă nouă)</label>}

        <div style={S.eticheta}>Operații ({prop?.linii?.length ?? 0}) — bifat = făcut</div>
        {eroareProp ? <div style={{color:G.red, fontSize:13, marginBottom:10}}>{eroareProp}</div>
          : !prop ? <div style={{color:G.muted, fontSize:13, marginBottom:10}}>Se calculează treapta…</div>
          : prop.linii.length === 0 ? <div style={{color:G.muted, fontSize:13, marginBottom:10}}>Nimic de făcut pentru aceste ore.</div>
          : <div style={{border:`1px solid ${G.border}`, borderRadius:8, marginBottom:12}}>
            {prop.linii.map(l => {
              const k = String(l.preset_id), b = bife[k] || { bifat: false, cantitate: '' }
              return (
                <div key={k} style={{padding:'8px 12px', borderBottom:`1px solid ${G.border}`, display:'grid', gridTemplateColumns:'24px 1fr 140px', gap:10, alignItems:'center', background: b.bifat ? G.logistica + '08' : 'transparent'}}>
                  <input type="checkbox" checked={b.bifat} disabled={!!nelamurit} onChange={e => setBife(p => ({ ...p, [k]: { ...b, bifat: e.target.checked } }))} style={{width:18, height:18, accentColor:G.logistica}} />
                  <div style={{fontSize:13, color:G.text}}>{l.denumire}
                    {l.motiv !== 'treapta' && <span style={{marginLeft:8, fontSize:10, color: l.motiv === 'restanta' ? G.red : G.yellow}}>{T.MOTIV[l.motiv] || l.motiv}</span>}
                    {!b.bifat && l.motiv === 'treapta' && <span style={{marginLeft:8, fontSize:10, color:G.red}}>rămâne restanță</span>}</div>
                  <input placeholder="Cantitate" value={b.cantitate} disabled={!b.bifat || !!nelamurit} maxLength={T.CANTITATE_MAX}
                    onChange={e => setBife(p => ({ ...p, [k]: { ...b, cantitate: e.target.value } }))} style={{...S.input, padding:'5px 8px', fontSize:12}} />
                </div>
              )
            })}
          </div>}

        <label style={{fontSize:12, color:G.muted, display:'block', marginBottom:12}}>Observații
          <textarea rows={2} value={observatii} maxLength={T.OBS_MAX} onChange={e => setObservatii(e.target.value)} disabled={!!nelamurit} style={{...S.input, marginTop:4, resize:'vertical'}} /></label>
        {!v.ok && prop && <div style={{color:G.orange, fontSize:12, marginBottom:8}}>{v.erori.join(' ')}</div>}
        <div style={{fontSize:11, color:G.dim, marginBottom:12}}>Pozele (opționale) se atașează după salvare, din fișa de service creată.</div>
        <div style={{display:'flex', justifyContent:'flex-end', gap:8}}>
          <button onClick={onClose} style={S.btnS} disabled={trimite}>Anulează</button>
          <button onClick={salveaza} disabled={trimite || !v.ok || !prop || !!nelamurit || !uid} style={{...S.btnP, opacity: (trimite || !v.ok || !prop || nelamurit || !uid) ? .5 : 1}}>
            {trimite ? '⏳ Se salvează…' : '✓ Finalizează service-ul'}</button>
        </div>
      </div>
    </div>
  )
}

// ════════════════════════════════════════════════════════════════════════════
// PLANUL utilajului: șablon + bază + rodaj (confirmat de om)
// ════════════════════════════════════════════════════════════════════════════
function PlanModal({ activId: activInitial, rand, sabloane, faraPlan, activePeId, showToast, onClose, onGata }) {
  const [activId, setActivId] = useState(activInitial ? String(activInitial) : '')
  const [sablon, setSablon] = useState(rand ? String(rand.sablon_id) : '')
  const [faraBaza, setFaraBaza] = useState(rand ? rand.baza_treapta_ore == null : false)
  const [baza, setBaza] = useState(rand?.baza_treapta_ore != null ? String(rand.baza_treapta_ore) : '')
  const [bazaSursa, setBazaSursa] = useState(rand?.baza_sursa || '')
  const [rodaj, setRodaj] = useState(rand?.rodaj_de_la_ore != null)
  const [rodajDeLa, setRodajDeLa] = useState(rand?.rodaj_de_la_ore != null ? String(rand.rodaj_de_la_ore) : '')
  const [trimite, setTrimite] = useState(false)
  const s = sabloane.find(x => String(x.id) === String(sablon))
  const disponibile = sabloane.filter(x => x.stare !== 'retras')
  const b = T.intreg(baza)
  const eroare = !activId ? 'Alege utilajul.' : !s ? 'Alege șablonul.'
    : !faraBaza && (b === null || b > T.ORE_MAX) ? T.MESAJ_COD.BAZA_INVALIDA
    : !faraBaza && b % s.pas_ore !== 0 ? `Baza trebuie să fie o treaptă (multiplu de ${s.pas_ore} h).`
    : !faraBaza && ((T.curata(bazaSursa) || '').length < T.SURSA_MIN || (T.curata(bazaSursa) || '').length > T.SURSA_MAX) ? T.MESAJ_COD.BAZA_SURSA_INVALIDA
    : rodaj && T.intreg(rodajDeLa) === null ? T.MESAJ_COD.RODAJ_INVALID : null

  const trimiteAsignare = async (scoate = false) => {
    if (!scoate && eroare) return
    if (scoate && !window.confirm('Scoți utilajul din planul pe trepte? Istoricul rămâne; alertele vechi pe fișe revin.')) return
    if (!scoate && rand && (String(rand.sablon_id) !== String(sablon) || (rand.baza_treapta_ore ?? null) !== (faraBaza ? null : b))
      && Array.isArray(rand.restante) && rand.restante.length
      && !window.confirm('Schimbi șablonul sau baza: planul pornește din nou, iar restanțele de acum NU se mai urmăresc. Continui?')) return
    setTrimite(true)
    try {
      const p = scoate ? { p_activ: Number(activId), p_sablon: null, p_baza: null, p_baza_sursa: null, p_rodaj_de_la_ore: null, p_versiune: rand?.asignare_versiune ?? null }
        : T.payloadAsignare(activId, { sablon, faraBaza, baza, bazaSursa, rodaj, rodajDeLa }, rand?.asignare_versiune)
      const c = T.clasificaRaspuns(await supabase.rpc('fn_ment_asignare_salveaza', p), T.asignareValida)
      if (c.tip === 'ok') { showToast(scoate ? '✓ Utilajul a ieșit din plan.' : '✓ Planul utilajului a fost salvat.', 'success'); onGata(); return }
      // necunoscut: CAS-ul pe versiune face retrimiterea sigură; reîncărcarea arată starea reală
      showToast(c.tip === 'necunoscut' ? `Nu se știe dacă s-a salvat (${c.motiv}): reîncarc lista.` : c.mesaj, c.tip === 'necunoscut' ? 'warn' : 'error')
      if (c.tip === 'necunoscut' || c.cod === 'VERSIUNE_SCHIMBATA') onGata()
    } finally { setTrimite(false) }
  }

  return (
    <div onClick={e => { e.stopPropagation(); if (!trimite) onClose() }} style={{...S.overlay, zIndex:330}}>
      <div onClick={e => e.stopPropagation()} style={{...S.card, padding:22, width:'100%', maxWidth:620, borderTop:`3px solid ${G.logistica}`}}>
        <div style={{fontSize:17, fontWeight:800, color:G.text, marginBottom:4}}>Plan pe trepte</div>
        <div style={{fontSize:12, color:G.muted, marginBottom:14}}>Baza = ultima treaptă făcută sigur (din fișe, facturi sau inventar). Dacă nu se știe, utilajul stă în lista „fără bază”, fără alertă.</div>
        <label style={{fontSize:12, color:G.muted, display:'block', marginBottom:10}}>Utilaj *
          {activInitial ? <div style={{color:G.text, fontSize:14, marginTop:4}}>{numeActiv(activePeId.get(String(activInitial)) || { id: activInitial })}</div>
            : <select value={activId} onChange={e => setActivId(e.target.value)} style={{...S.input, marginTop:4}}>
              <option value="">— alege —</option>
              {faraPlan.map(a => <option key={a.id} value={a.id}>{numeActiv(a)}</option>)}
            </select>}</label>
        <label style={{fontSize:12, color:G.muted, display:'block', marginBottom:10}}>Șablon *
          <select value={sablon} onChange={e => setSablon(e.target.value)} style={{...S.input, marginTop:4}}>
            <option value="">— alege —</option>
            {disponibile.map(x => <option key={x.id} value={x.id}>{x.clasa} · {x.nume} · v{x.versiune}{x.stare === 'orientativ' ? ' (ORIENTATIV)' : ''}</option>)}
          </select></label>
        <label style={{display:'flex', gap:8, alignItems:'center', fontSize:12, color:G.text, marginBottom:8}}>
          <input type="checkbox" checked={faraBaza} onChange={e => setFaraBaza(e.target.checked)} /> Nu se știe ultima treaptă făcută (fără bază)</label>
        {!faraBaza && <div style={{display:'grid', gridTemplateColumns:'160px 1fr', gap:10, marginBottom:10}}>
          <label style={{fontSize:12, color:G.muted}}>Ultima treaptă (h) *
            <input type="number" min="0" step={s?.pas_ore || 500} value={baza} onChange={e => setBaza(e.target.value)} style={{...S.input, marginTop:4}} /></label>
          <label style={{fontSize:12, color:G.muted}}>De unde se știe *
            <input value={bazaSursa} maxLength={T.SURSA_MAX} placeholder="ex. fișa de service din martie, factura dealerului" onChange={e => setBazaSursa(e.target.value)} style={{...S.input, marginTop:4}} /></label>
        </div>}
        <label style={{display:'flex', gap:8, alignItems:'center', fontSize:12, color:G.text, marginBottom:8}}>
          <input type="checkbox" checked={rodaj} onChange={e => setRodaj(e.target.checked)} /> Rodaj în curs (utilaj nou / după reparația reductoarelor): primul schimb o singură dată</label>
        {rodaj && <label style={{fontSize:12, color:G.muted, display:'block', marginBottom:10, maxWidth:220}}>Rodajul curge de la (h) *
          <input type="number" min="0" step="1" value={rodajDeLa} onChange={e => setRodajDeLa(e.target.value)} style={{...S.input, marginTop:4}} /></label>}
        {eroare && <div style={{color:G.orange, fontSize:12, marginBottom:8}}>{eroare}</div>}
        <div style={{display:'flex', justifyContent:'space-between', gap:8, marginTop:8}}>
          <div>{rand && <button onClick={() => trimiteAsignare(true)} disabled={trimite} style={{...S.btnS, color:G.red}}>Scoate din plan</button>}</div>
          <div style={{display:'flex', gap:8}}>
            <button onClick={onClose} style={S.btnS} disabled={trimite}>Anulează</button>
            <button onClick={() => trimiteAsignare(false)} disabled={trimite || !!eroare} style={{...S.btnP, opacity: (trimite || eroare) ? .5 : 1}}>{trimite ? '⏳…' : '✓ Salvează planul'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
