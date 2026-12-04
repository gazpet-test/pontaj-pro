// ═══════════════════════════════════════════════════════════════════════════
// IzoImportSuduriDosar.jsx — Izometrie → „📥 Import suduri (dosar)” (CTC S1, docs/ctc/S1_IMPORT_SUDURI_DOSAR.md)
// Încarci schema de montaj internă (foaia „Centralizator”) sau centralizatorul beneficiarului (format DWG) — unul sau MAI MULTE fișiere ale aceluiași
// tronson (pachet final împărțit în „FINAL 1” + „FINAL 2”, 02.12.2026), comasate într-un singur import, în ordinea aleasă —, alegi tronsonul, vezi
// previzualizarea locală (identitate, validarea 1, duplicate, racorduri), apoi cea de pe server (fn_izo_dosar_plan: drept, reconciliere
// cu pachetele / stocul, diff față de importurile anterioare) și abia apoi „Aplică” (fn_izo_dosar_aplica, totul-sau-nimic, idempotent pe
// cheia per intenție). Planul serverului vine cu AMPRENTA stării previzualizate; aplicarea o trimite înapoi neschimbată, iar serverul refuză
// (40001) dacă pe tronson s-a scris între timp — atunci ecranul cere o previzualizare nouă (L03). Excelul e DATE: nimic de aici nu scrie
// fără apăsarea butonului, iar serverul verifică tot din nou. Logica pură: src/lib/izoImportSuduriDosar.js (testată pe fixture-uri sintetice).
// ═══════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import * as XLSX from 'xlsx-js-style'
import { supabase } from './lib/supabase.js'
import { sha256Hex, mapeazaEroareRpc } from './izoBuletineNdtLogica.js'
import { citesteWorkbook, previzualizeazaLocal, construiestePayload, mapeazaEroareDosar, planAreForma, aplicareAreForma, randuriDinFoaie, OPTIUNI_CITIRE, etichetaRemediere,
  compuneCitiri, amprentaCompusa, pozitieRand } from './lib/izoImportSuduriDosar.js'
import { afisareCodSudura } from './lib/izoNdt.js'
import IzoDosarRelega from './IzoDosarRelega.jsx'
import { departajari } from './lib/izoDosarRelega.js'

const G = { bg:'#0D1117', card:'#161B22', text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681', border:'#30363D', border2:'#21262D', green:'#2EA043', orange:'#F0883E', red:'#F85149', yellow:'#D29922', blue:'#58A6FF', purple:'#A371F7' }
const S = {
  card: { background:G.card, borderRadius:12, border:`1px solid ${G.border}`, padding:'14px 16px', marginBottom:12 },
  input: { background:G.bg, border:`1px solid ${G.border}`, borderRadius:8, padding:'8px 10px', color:G.text, fontSize:13, outline:'none', fontFamily:'inherit' },
  btnP: { padding:'8px 14px', background:G.purple, color:'#fff', border:'none', borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:600, fontFamily:'inherit' },
  btnS: { padding:'8px 14px', background:G.card, color:G.text, border:`1px solid ${G.border}`, borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:500, fontFamily:'inherit' },
  th: { padding:'6px 8px', textAlign:'left', fontSize:11, fontWeight:700, textTransform:'uppercase', letterSpacing:'.4px', color:G.muted },
  td: { padding:'4px 8px', fontSize:12, color:G.text, borderTop:`1px solid ${G.border2}`, verticalAlign:'top' },
  badge: { display:'inline-block', padding:'2px 8px', borderRadius:6, fontSize:11, fontWeight:600, marginRight:6 },
}
const Badge = ({ c, children }) => <span style={{ ...S.badge, background: c + '22', color: c }}>{children}</span>
const Mesaj = ({ c = G.red, children, ...rest }) => children ? <div style={{ fontSize:12, color:c, marginTop:6, lineHeight:1.5 }} {...rest}>{children}</div> : null
const MAX_AFISATE = 400
const ETICHETA_LEGATURA = { teava: 'țeavă (pachet)', bucata: 'bucată (stoc)', nerezolvata: 'nerezolvată', ambigua: 'serie ambiguă', fara_serie: 'fără serie' }
const ETICHETA_OP = { adaugata: 'nouă', modificata: 'modificată', neschimbata: 'neschimbată' }
const CULOARE_OP = { adaugata: G.green, modificata: G.yellow, neschimbata: G.dim }
// eticheta unei valori enumerate: doar proprietățile PROPRII ale tabelului (o cheie moștenită ca „constructor” n-ar fi text); altfel textul brut sau „—”
const eticheta = (tabel, k) => (typeof k === 'string' && Object.hasOwn(tabel, k) ? tabel[k] : (typeof k === 'string' ? k : '—'))

// citirea fișierului (separată ca să poată fi înlocuită în teste): octeți → amprentă + foi
export async function citesteFisierXlsx(f) {
  const buf = await f.arrayBuffer()
  const fisier_sha256 = await sha256Hex(buf)
  const wb = XLSX.read(buf, { type: 'array', ...OPTIUNI_CITIRE })   // sheetStubs: formulele fără rezultat memorat rămân vizibile (nu dispar ca „goale”)
  // rândurile numerotate de la rândul 1 al foii (nu de la începutul zonei folosite) și cu erorile Excel păstrate ca { eroare } (randuriDinFoaie)
  const foi = wb.SheetNames.map(nume => ({ nume, rows: randuriDinFoaie(wb.Sheets[nume], XLSX.utils, XLSX.SSF) }))
  return { fisier_sha256, citire: citesteWorkbook({ fisier: f.name, foi }) }
}
// cheia per intenție: UUID v4 (crypto.randomUUID sau, fără el, getRandomValues în același format — contractul acceptă ^[A-Za-z0-9_.:-]{3,80}$)
const uuid = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  const b = new Uint8Array(16); (globalThis.crypto?.getRandomValues ? globalThis.crypto.getRandomValues(b) : b.forEach((_, i) => { b[i] = Math.floor(Math.random() * 256) }))
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

// cererea cu rezultat NECUNOSCUT supraviețuiește demontării (altă filă din Izometrie, reîncărcare): stă în sessionStorage, pe proiect, până la un răspuns cert
const CHEIE_DEPOZIT = p => `izo_dosar_cerere:${p}`
const depozitImplicit = () => { try { return globalThis.window?.sessionStorage ?? null } catch { return null } }
const citesteCererePendinta = (depozit, proiectId) => {
  try { const t = depozit?.getItem(CHEIE_DEPOZIT(proiectId)); const o = t ? JSON.parse(t) : null; return o && o.cerere && typeof o.cerere.p_import_id === 'string' ? o : null } catch { return null }
}

export default function IzoImportSuduriDosar({ proiectId, tronsoane, initialTronsonId, citesteFisier = citesteFisierXlsx, onGarda = null, depozit = depozitImplicit() }) {
  const pendinta0 = useMemo(() => citesteCererePendinta(depozit, proiectId), [depozit, proiectId])
  const [tronsonId, setTronsonId] = useState(pendinta0?.tronsonId || initialTronsonId || tronsoane?.[0]?.id || null)
  const [drept, setDrept] = useState({ scriere: false, eroare: null })
  const [fisier, setFisier] = useState(null)         // citirea care merge mai departe: { nume, sha256, citire } (un fișier) sau compusă (+ fisiere)
  const [fisiere, setFisiere] = useState([])          // fișierele alese, în ORDINEA ALEASĂ: [{ id, nume, sha256, citire }] (citite o singură dată)
  const idFisier = useRef(0)
  const [citind, setCitind] = useState(false)
  const citindRef = useRef(false); citindRef.current = citind
  const [plan, setPlan] = useState(null)             // răspunsul serverului (fn_izo_dosar_plan)
  const [planStare, setPlanStare] = useState({ incarc: false, eroare: null })
  const [motiv, setMotiv] = useState('')
  const [pendinta, setPendinta] = useState(pendinta0) // cererea reluată din depozit (fără planul ei: doar argumentele + rezumatul), până la răspuns cert
  const [aplicare, setAplicare] = useState(pendinta0 ? { incarc: false, eroare: 'O aplicare anterioară are rezultatul necunoscut (răspunsul nu a ajuns). Reîncearcă exact aceeași cerere ca să afli dacă a trecut.', rezultat: null, necunoscut: true }
    : { incarc: false, eroare: null, rezultat: null, necunoscut: false })
  const cheie = useRef(pendinta0?.cerere.p_import_id || null)   // cheia per intenție (L04 / L05): aceeași la retry, nouă după un rezultat cert
  const cerere = useRef(pendinta0?.cerere || null)             // ARGUMENTELE primei aplicări (cheie, tronson, payload, motiv, amprentă): retry-ul le retrimite identic
  const gen = useRef(0)                                // generația cererilor către server (plan / aplicare) (L24)
  const genFisier = useRef(0)                          // generația citirii fișierului (separată: schimbarea tronsonului nu pierde fișierul în curs de citire)
  const tronson = useMemo(() => (tronsoane || []).find(t => t.id === tronsonId) || null, [tronsoane, tronsonId])
  const local = useMemo(() => (fisier ? previzualizeazaLocal(fisier.citire, { tronsonCod: tronson?.cod }) : null), [fisier, tronson])
  // cât o aplicare e în curs sau cu rezultat NECUNOSCUT, cererea nu se abandonează: fără alt fișier, alt tronson, altă previzualizare (L04 / L05)
  const blocat = aplicare.incarc || aplicare.necunoscut
  const blocatRef = useRef(blocat); blocatRef.current = blocat
  const [depozitOk, setDepozitOk] = useState(true)   // false = cererea NU a putut fi salvată (fără sessionStorage / plin): recuperarea după plecarea din filă nu e promisă
  const scrieDepozit = (o) => {
    try {
      if (!depozit) return false
      if (o) { depozit.setItem(CHEIE_DEPOZIT(proiectId), JSON.stringify(o)); return depozit.getItem(CHEIE_DEPOZIT(proiectId)) !== null }
      depozit.removeItem(CHEIE_DEPOZIT(proiectId)); return true
    } catch { return false }
  }

  useEffect(() => { if (!tronsonId && tronsoane?.length) setTronsonId(tronsoane[0].id) }, [tronsoane, tronsonId])
  // demontare: răspunsurile care mai vin nu mai ating nimic (L24); cererea necunoscută rămâne în depozit și e reluată la remontare
  useEffect(() => () => { gen.current++; genFisier.current++ }, [])
  // garda părintelui (ca la NDT): schimbarea filei cu o aplicare în curs / necunoscută cere confirmare; cererea rămâne oricum în depozit
  const depozitOkRef = useRef(true); depozitOkRef.current = depozitOk
  useEffect(() => { onGarda?.(() => !blocatRef.current || window.confirm(depozitOkRef.current
    ? 'O aplicare are rezultatul necunoscut (sau e în curs). Cererea e salvată și o poți relua din această filă. Pleci totuși?'
    : 'O aplicare are rezultatul necunoscut (sau e în curs) și NU a putut fi salvată în browser: dacă pleci, n-o mai poți relua cu aceeași cheie. Pleci totuși?')) }, [onGarda])
  // dreptul de scriere (owner sau MP): aceeași funcție ca serverul (fn_sud_drept 'scriere'); eroare ≠ „n-ai drept” (L18)
  useEffect(() => {
    if (!proiectId) return
    let viu = true
    setDrept({ scriere: false, eroare: null })
    supabase.rpc('fn_sud_drept', { p_proiect: proiectId, p_nivel: 'scriere' }).then(({ data, error, status }) => {
      if (!viu) return
      if (error) setDrept({ scriere: false, eroare: mapeazaEroareRpc(error, status)?.mesaj || error.message })
      else setDrept({ scriere: data === true, eroare: null })
    })
    return () => { viu = false }
  }, [proiectId])
  // alt tronson / proiect: planul serverului și aplicarea nu mai sunt valabile (L24); fișierul citit rămâne (se previzualizează local pe tronsonul nou)
  const APLICARE_GOALA = { incarc: false, eroare: null, rezultat: null, necunoscut: false }
  // alt tronson: planul și aplicarea nu mai sunt valabile (L24) — dar nu cât o cerere e în curs / necunoscută (selectorul e blocat; reluarea nu atinge nimic)
  useEffect(() => { if (blocatRef.current) return; gen.current++; setPlan(null); setPlanStare({ incarc: false, eroare: null }); setAplicare(APLICARE_GOALA); cheie.current = null; cerere.current = null }, [tronsonId, proiectId])  // eslint-disable-line react-hooks/exhaustive-deps

  // orice schimbare a listei de fișiere: planul, aplicarea și cheia de dinainte nu mai sunt valabile (L24)
  const reseteazaCererea = () => { gen.current++; setPlan(null); setPlanStare({ incarc: false, eroare: null }); setAplicare(APLICARE_GOALA); setPendinta(null); cheie.current = null; cerere.current = null }
  // un fișier: octeți → amprentă + citire; eșecul = citire necunoscută cu motivul (ca înainte), nu fișier pierdut
  const citesteUnul = async f => {
    try { const { fisier_sha256, citire } = await citesteFisier(f); return { id: ++idFisier.current, nume: f.name, sha256: fisier_sha256, citire } }
    catch (e) { return { id: ++idFisier.current, nume: f.name, sha256: null, citire: { necunoscuta: true, probleme: [`fișierul nu s-a putut citi: ${e?.message || e}`], randuri: [], sarite: [] } } }
  }
  // lista (în ordinea aleasă) → citirea care merge mai departe: UN fișier = citirea lui, exact ca înainte; mai multe = compunerea + amprenta compusă
  const aplicaLista = async (lista, g) => {
    if (lista.length === 0) { setFisiere([]); setFisier(null); return }
    if (lista.length === 1) { setFisiere(lista); setFisier({ nume: lista[0].nume, sha256: lista[0].sha256, citire: lista[0].citire }); return }
    const citire = compuneCitiri(lista)
    let sha = null
    try { sha = await amprentaCompusa(lista) } catch (e) { citire.probleme.push(`amprenta sursei compuse nu s-a putut calcula: ${e?.message || e}`) }
    if (g !== genFisier.current) return
    // (un plan cerut cât se calcula amprenta ar fi al compunerii vechi: se invalidează aici, odată cu noua citire — L24)
    reseteazaCererea()
    setFisiere(lista); setFisier({ nume: citire.fisier, sha256: sha, citire, fisiere: lista })
  }
  // alegerea din câmpul principal ÎNLOCUIEȘTE lista (unul sau mai multe fișiere deodată); „încă un fișier” o COMPLETEAZĂ la final
  const citesteSiAplica = async (fs, baza) => {
    const g = ++genFisier.current
    reseteazaCererea(); setCitind(true)
    if (!baza.length) { setFisier(null); setFisiere([]) }
    try {
      const noi = []
      for (const f of fs) { noi.push(await citesteUnul(f)); if (g !== genFisier.current) return }
      await aplicaLista([...baza, ...noi], g)
    } finally { if (g === genFisier.current) setCitind(false) }
  }
  const alegeFisiere = async lista => { const fs = [...(lista || [])]; if (!fs.length || blocat) return; await citesteSiAplica(fs, []) }
  const adaugaFisiere = async lista => { const fs = [...(lista || [])]; if (!fs.length || blocat || citindRef.current) return; await citesteSiAplica(fs, fisiere) }
  // reordonare / scoatere: fără recitire (fișierele sunt deja citite), doar compunerea din nou
  const schimbaLista = async lista => {
    if (blocat || citindRef.current) return
    const g = ++genFisier.current
    reseteazaCererea(); setCitind(true)   // „Se citește…” cât se recompune (previzualizarea e blocată până la citirea nouă)
    try { await aplicaLista(lista, g) } finally { if (g === genFisier.current) setCitind(false) }
  }
  const muta = (i, d) => { const l = [...fisiere], j = i + d; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; schimbaLista(l) }
  const scoate = i => schimbaLista(fisiere.filter((_, k) => k !== i))
  const nFisiere = fisier?.fisiere?.length || 0
  // eticheta poziției unui mesaj: „Fk:rând” la compunere (local: `poz`; serverul: decodat din rândul compus), altfel „rândul N” ca înainte
  const pozMesaj = m => { const p = m.poz || pozitieRand(m.rand, nFisiere); return p ? ` (${p})` : (m.rand ? ` (rândul ${m.rand})` : '') }
  const payload = () => construiestePayload(fisier.citire, { fisierSha256: fisier.sha256 })
  const previzualizeaza = async () => {
    if (!fisier || !local?.aplicabil || !tronsonId || blocat || citindRef.current) return
    const g = ++gen.current
    setPlanStare({ incarc: true, eroare: null }); setPlan(null); setAplicare(APLICARE_GOALA); setPendinta(null); cheie.current = null; cerere.current = null
    try {
      const { data, error, status } = await supabase.rpc('fn_izo_dosar_plan', { p_proiect: proiectId, p_tronson: tronsonId, p_payload: payload() })
      if (g !== gen.current) return
      if (error) { setPlanStare({ incarc: false, eroare: mapeazaEroareDosar(error, status).mesaj }); return }
      if (!planAreForma(data)) { setPlanStare({ incarc: false, eroare: 'Răspunsul serverului nu are forma așteptată (amprenta previzualizării, numărătorile, listele). Nimic de aplicat.' }); return }
      cheie.current = uuid()   // intenție nouă: planul acesta (cu amprenta lui), cu această cheie
      setPlan(data); setPlanStare({ incarc: false, eroare: null })
    } catch (e) { if (g === gen.current) setPlanStare({ incarc: false, eroare: e?.message || String(e) }) }
  }
  const aplica = async () => {
    if (aplicare.incarc || aplicare.rezultat || !drept.scriere) return
    // prima aplicare îngheață TOATE argumentele cererii (L04): retry-ul după necunoscut le retrimite identic, oricât s-ar fi schimbat ecranul între timp
    if (!cerere.current) {
      if (!plan?.aplicabil || !cheie.current || motiv.trim().length < 3) return
      const n = plan.numar
      if (!window.confirm(`Aplici importul pe ${tronson?.cod || 'tronson'}${nFisiere ? ` (${nFisiere} fișiere comasate)` : ''}: ${n.adaugate} suduri noi, ${n.modificate} modificate, ${n.disparute} dispărute (se anulează). Sudurile de teren nu sunt atinse. Continui?`)) return
      cerere.current = { p_proiect: proiectId, p_tronson: tronsonId, p_import_id: cheie.current, p_payload: payload(), p_motiv: motiv.trim(), p_amprenta: plan.amprenta }
    }
    const g = gen.current
    const rezumat = pendinta || { fisier: fisier?.nume || cerere.current.p_payload?.fisier, tronsonId: cerere.current.p_tronson, la: new Date().toISOString() }
    // cererea intră în depozit ÎNAINTE de trimitere (L04 / L05): dacă fila se schimbă sau pagina se reîncarcă cât RPC-ul e în curs, revenirea o găsește și o
    // reia cu aceeași cheie (serverul întoarce rezultatul, dacă a apucat să scrie). Fără depozit, se spune (nu se promite recuperarea).
    const salvata = scrieDepozit({ cerere: cerere.current, ...rezumat })
    setDepozitOk(salvata)
    const necunoscut = mesaj => {
      // răspunsul n-a ajuns (sau nu are forma contractului): cererea rămâne înghețată ȘI în depozit; butonul devine „Reîncearcă” (serverul întoarce rezultatul anterior la aceeași cerere)
      setAplicare({ incarc: false, eroare: mesaj, rezultat: null, necunoscut: true })
    }
    setAplicare(a => ({ ...a, incarc: true, eroare: null }))
    try {
      const { data, error, status } = await supabase.rpc('fn_izo_dosar_aplica', cerere.current)
      if (g !== gen.current) return
      if (error) {
        const m = mapeazaEroareDosar(error, status)
        if (m.tip === 'necunoscut') { necunoscut(m.mesaj); return }
        // refuz CERT (40001 confirmare veche, 22023, 42501, 23505 …): cererea e consumată (și scoasă din depozit), planul afișat nu mai e o bază de
        // aplicare → se scoate, cu mesajul la previzualizare; utilizatorul cere un plan nou (cheie nouă, amprentă nouă), corectând între timp ce e de corectat.
        // O cerere RELUATĂ (fără plan) își arată refuzul în cardul ei.
        cheie.current = null; cerere.current = null; scrieDepozit(null)
        if (pendinta) { setAplicare({ ...APLICARE_GOALA, eroare: m.mesaj }); return }
        setPlan(null); setPlanStare({ incarc: false, eroare: m.mesaj }); setAplicare(APLICARE_GOALA)
        return
      }
      // fără eroare, dar fără forma contractului (import_id, duplicat, numărători) = rezultat NEDOVEDIT: nu se consumă cheia (L05 / L18)
      if (!aplicareAreForma(data)) { necunoscut('Serverul a răspuns fără forma așteptată a rezultatului (import_id, duplicat, numărători). Nu se știe dacă importul a trecut: reîncearcă aceeași cerere.'); return }
      cheie.current = null; cerere.current = null; scrieDepozit(null)   // (cardul cererii reluate rămâne, cu rezultatul; dispare la un fișier / plan nou)
      setAplicare({ incarc: false, eroare: null, rezultat: data, necunoscut: false })
    } catch (e) { if (g === gen.current) necunoscut(e?.message || String(e)) }
  }

  const randuriAfisate = plan ? plan.randuri.slice(0, MAX_AFISATE) : []
  return (
    <div>
      <div style={{ fontSize:22, fontWeight:700, letterSpacing:'-.3px', marginBottom:4 }}>📥 Import suduri din dosar</div>
      <div style={{ color:G.muted, fontSize:13, marginBottom:14 }}>Schema izometrică la zi (foaia „Centralizator” a schemei de montaj sau centralizatorul beneficiarului) → suduri în Izometrie, cu proveniență și istoric. Aplică doar managerul proiectului.</div>
      <div style={S.card}>
        <div style={{ display:'flex', gap:12, flexWrap:'wrap', alignItems:'center' }}>
          <label style={{ fontSize:13, color:G.muted }}>Tronson
            <select value={tronsonId ?? ''} onChange={e => setTronsonId(Number(e.target.value) || null)} disabled={blocat} style={{ ...S.input, marginLeft:8 }} data-testid="dosar-tronson">
              {(tronsoane || []).map(t => <option key={t.id} value={t.id}>{t.cod}{t.denumire ? ` · ${t.denumire}` : ''}</option>)}
            </select>
          </label>
          <label style={{ fontSize:13, color:G.muted }}>Fișier (.xlsx)
            <input type="file" multiple accept=".xlsx,.xlsm,.xls" onChange={e => alegeFisiere(e.target.files)} disabled={blocat} style={{ ...S.input, marginLeft:8 }} data-testid="dosar-fisier" />
          </label>
          {/* pachetul unui tronson împărțit în mai multe fișiere: se adaugă la final; ordinea se poate schimba din lista de mai jos */}
          {fisiere.length > 0 && (
            <label style={{ fontSize:13, color:G.muted }}>+ încă un fișier (același tronson)
              <input type="file" multiple accept=".xlsx,.xlsm,.xls" onChange={e => { adaugaFisiere(e.target.files); e.target.value = '' }} disabled={blocat || citind} style={{ ...S.input, marginLeft:8 }} data-testid="dosar-fisier-adauga" />
            </label>
          )}
          {citind && <span style={{ fontSize:12, color:G.muted }}>Se citește…</span>}
        </div>
        <Mesaj c={G.yellow}>{drept.eroare ? `Dreptul de import nu s-a putut verifica: ${drept.eroare}` : (!drept.scriere ? 'Nu ai drept de import pe acest proiect (doar managerul de proiect sau owner-ul). Poți doar previzualiza local.' : null)}</Mesaj>
      </div>

      {/* re-legarea la pachetele încărcate după import (20270133a): același drept ca importul; blocată cât o aplicare de import e în curs / necunoscută */}
      {drept.scriere && tronson && <IzoDosarRelega proiectId={proiectId} tronson={tronson} blocat={blocat} />}

      {pendinta && !plan && (
        <div style={{ ...S.card, border:`1px solid ${G.yellow}66` }} data-testid="dosar-pendinta">
          <div style={{ fontWeight:700, fontSize:14, marginBottom:6 }}>Aplicare cu rezultat necunoscut, reluată</div>
          <div style={{ fontSize:12, color:G.muted, lineHeight:1.6 }}>
            Fișier: {pendinta.fisier || '—'} · tronson: {(tronsoane || []).find(t => t.id === pendinta.tronsonId)?.cod || pendinta.tronsonId} · motiv: „{pendinta.cerere.p_motiv}” · cheie: {pendinta.cerere.p_import_id} · trimisă: {pendinta.la ? new Date(pendinta.la).toLocaleString('ro-RO') : '—'}<br />
            Răspunsul serverului nu a ajuns. Reîncercarea trimite exact aceeași cerere: dacă importul a trecut, serverul întoarce rezultatul lui (nu se importă de două ori); dacă nu, îl aplică acum (sau îl refuză, dacă starea s-a schimbat).
          </div>
          {aplicare.necunoscut && (
            <div style={{ display:'flex', gap:10, alignItems:'center', marginTop:10 }}>
              <button style={{ ...S.btnP, opacity: drept.scriere && !aplicare.incarc ? 1 : .5 }} disabled={!drept.scriere || aplicare.incarc} onClick={aplica} data-testid="dosar-aplica">
                {aplicare.incarc ? 'Se aplică…' : 'Reîncearcă (aceeași cerere)'}
              </button>
              {!drept.scriere && <span style={{ fontSize:12, color:G.yellow }}>Reluarea cere dreptul de import pe proiect.</span>}
            </div>
          )}
          <Mesaj>{aplicare.eroare}</Mesaj>
          {aplicare.rezultat && <Mesaj c={G.green} data-testid="dosar-rezultat">✅ {aplicare.rezultat.duplicat ? 'Importul fusese deja aplicat — rezultatul lui: ' : 'Import aplicat: '}{aplicare.rezultat.numar.adaugate} noi, {aplicare.rezultat.numar.modificate} modificate, {aplicare.rezultat.numar.neschimbate} neschimbate, {aplicare.rezultat.numar.disparute} anulate (import #{aplicare.rezultat.import_id}).</Mesaj>}
        </div>
      )}

      {fisier && local && (
        <div style={S.card} data-testid="dosar-local">
          {!nFisiere && <div style={{ fontWeight:700, fontSize:14, marginBottom:6 }}>1. Citirea fișierului <span style={{ color:G.muted, fontWeight:400 }}>· {fisier.nume} · {fisier.citire.foaie ? `foaia „${fisier.citire.foaie}” (${fisier.citire.format === 'centralizator_dwg' ? 'centralizator beneficiar' : 'schemă internă'})` : 'foaie nerecunoscută'} · tronsonul din fișier: {fisier.citire.tronson_text || '—'}{fisier.citire.tronson_sursa === 'nume_fisier' ? ' (din numele fișierului)' : ''}</span></div>}
          {nFisiere > 0 && (
            <div data-testid="dosar-fisiere">
              <div style={{ fontWeight:700, fontSize:14, marginBottom:6 }}>1. Citirea fișierelor <span style={{ color:G.muted, fontWeight:400 }}>· {nFisiere} fișiere comasate într-un singur import, în ordinea de mai jos · tronsonul din fișiere: {fisier.citire.tronson_text || '—'}</span></div>
              <div style={{ overflow:'auto', border:`1px solid ${G.border2}`, borderRadius:8, marginBottom:6 }}>
                <table style={{ width:'100%', borderCollapse:'collapse' }}>
                  <thead><tr>{['', 'Fișier', 'Foaie', 'Tronson', 'Suduri', 'R2…', 'Racorduri', 'Sărite', 'Blocante', 'Amprentă', ''].map((h, i) => <th key={i} style={S.th}>{h}</th>)}</tr></thead>
                  <tbody>{fisier.citire.compus.fisiere.map((f, i) => {
                    const pf = local.numar.pe_fisier?.[i] || {}
                    return (
                      <tr key={fisier.fisiere[i]?.id ?? i} data-testid="dosar-fisier-rand">
                        <td style={S.td}><b>F{f.k}</b></td><td style={S.td}>{f.nume}</td>
                        <td style={S.td}>{f.foaie ? `„${f.foaie}” (${f.format === 'centralizator_dwg' ? 'centralizator beneficiar' : 'schemă internă'})` : 'nerecunoscută'}</td>
                        <td style={S.td}>{f.tronson_text || '—'}{f.tronson_sursa === 'nume_fisier' ? ' (din nume)' : ''}</td>
                        <td style={S.td}>{pf.suduri ?? 0}</td><td style={S.td}>{pf.remedieri ?? 0}</td><td style={S.td}>{pf.racorduri ?? 0}</td><td style={S.td}>{pf.sarite ?? 0}</td><td style={{ ...S.td, color: pf.blocante ? G.red : G.text }}>{pf.blocante ?? 0}</td>
                        <td style={{ ...S.td, fontFamily:'monospace', fontSize:11 }}>{f.sha256 ? f.sha256.slice(0, 12) : '—'}</td>
                        <td style={{ ...S.td, whiteSpace:'nowrap' }}>
                          <button style={{ ...S.btnS, padding:'2px 8px' }} disabled={blocat || citind || i === 0} onClick={() => muta(i, -1)} title="mai sus" data-testid="dosar-fisier-sus">↑</button>{' '}
                          <button style={{ ...S.btnS, padding:'2px 8px' }} disabled={blocat || citind || i === nFisiere - 1} onClick={() => muta(i, 1)} title="mai jos" data-testid="dosar-fisier-jos">↓</button>{' '}
                          <button style={{ ...S.btnS, padding:'2px 8px' }} disabled={blocat || citind} onClick={() => scoate(i)} title="scoate din import" data-testid="dosar-fisier-scoate">✕</button>
                        </td>
                      </tr>)
                  })}</tbody>
                </table>
              </div>
              <Mesaj c={G.muted}>Rândurile se numerotează „F2:97” (fișierul F2, rândul 97). Sursa importului = amprenta compusă {fisier.sha256 ? fisier.sha256.slice(0, 12) : '—'} (din amprentele fișierelor; aceleași fișiere în altă ordine = aceeași sursă).</Mesaj>
            </div>
          )}
          <div style={{ marginBottom:6 }}>
            <Badge c={G.blue}>{local.numar.total} suduri</Badge><Badge c={G.purple}>{local.numar.refaceri} refaceri (R)</Badge>
            {/* remedierile numerotate (R2, R3…): identitatea și numărul le stabilește serverul (spec v1.3 D1); înainte de migrarea 20270120a serverul le refuză */}
            <Badge c={G.orange}>{local.numar.remedieri_numerotate} cu R2… (le decide serverul)</Badge><Badge c={G.dim}>{local.numar.racorduri} racorduri (alt tronson)</Badge>
            <Badge c={G.yellow}>{local.numar.fara_serie} fără serie</Badge><Badge c={G.dim}>{local.numar.sarite} rânduri sărite</Badge>
            <Badge c={local.aplicabil ? G.green : G.red}>{local.aplicabil ? 'poate merge la server' : `${local.blocante.length} blocante`}</Badge>
          </div>
          {local.blocante.map((b, i) => <Mesaj key={i}>⛔ {b.cod}{pozMesaj(b)}: {b.detaliu}</Mesaj>)}
          {local.avertismente.length > 0 && <details style={{ marginTop:6 }}><summary style={{ fontSize:12, color:G.muted, cursor:'pointer' }}>{local.avertismente.length} avertismente locale (toate)</summary>
            <div style={{ maxHeight:260, overflow:'auto' }}>{local.avertismente.map((a, i) => <Mesaj key={i} c={G.yellow}>{a.cod}{pozMesaj(a)}: {a.detaliu}</Mesaj>)}</div></details>}
          <div style={{ marginTop:10 }}>
            <button style={{ ...S.btnS, opacity: local.aplicabil && !planStare.incarc && !blocat && !citind ? 1 : .5 }} disabled={!local.aplicabil || planStare.incarc || blocat || citind} onClick={previzualizeaza} data-testid="dosar-previzualizeaza">
              {planStare.incarc ? 'Se verifică pe server…' : '2. Previzualizează pe server'}
            </button>
          </div>
          <Mesaj>{planStare.eroare}</Mesaj>
        </div>
      )}

      {plan && (
        <div style={S.card} data-testid="dosar-plan">
          <div style={{ fontWeight:700, fontSize:14, marginBottom:6 }}>2. Previzualizarea serverului <span style={{ color:G.muted, fontWeight:400 }}>· tronsonul {plan.tronson_nr != null ? `T${plan.tronson_nr}` : '—'} · starea {String(plan.amprenta).slice(0, 8)} (aplicarea e legată de ea)</span></div>
          <div style={{ marginBottom:6 }}>
            <Badge c={G.green}>{plan.numar.adaugate} noi</Badge><Badge c={G.yellow}>{plan.numar.modificate} modificate</Badge><Badge c={G.dim}>{plan.numar.neschimbate} neschimbate</Badge>
            <Badge c={G.red}>{plan.numar.disparute} dispărute (se anulează)</Badge><Badge c={G.orange}>{plan.numar.nerezolvate} nereconciliate</Badge><Badge c={G.dim}>{plan.numar.racorduri} racorduri</Badge>
            <Badge c={plan.aplicabil ? G.green : G.red}>{plan.aplicabil ? 'aplicabil' : `${plan.numar.blocante} blocante`}</Badge>
          </div>
          {(plan.blocante || []).map((b, i) => <Mesaj key={i}>⛔ {b.cod}{pozMesaj(b)}: {b.detaliu}</Mesaj>)}
          {/* (20270133a r5) departajările seriei pe mai multe poziții (țeavă tăiată): vizibile, nu doar în lista pliată */}
          {departajari(plan.avertismente).text && <Mesaj c={G.yellow} data-testid="dosar-departajari">{departajari(plan.avertismente).text}</Mesaj>}
          {plan.avertismente.length > 0 && <details style={{ marginTop:6 }}><summary style={{ fontSize:12, color:G.muted, cursor:'pointer' }}>{plan.avertismente.length} avertismente ale serverului (departajări, codul din pachet diferit, km diferit de pachet, racorduri, serii ambigue) — toate</summary>
            <div style={{ maxHeight:260, overflow:'auto' }}>{plan.avertismente.map((a, i) => <Mesaj key={i} c={G.yellow}>{a.cod}{pozMesaj(a)}: {a.detaliu}</Mesaj>)}</div></details>}
          {(plan.disparute || []).length > 0 && <Mesaj c={G.red}>Dispar din schemă (vor fi anulate, cu istoric): {plan.disparute.map(d => d.cheie).join(', ')}</Mesaj>}
          {/* un singur km pe sudură (decizia owner-ului 28.11): poziția rămâne cea a țevii din pachet (poz_km_m); km-ul din schemă se compară (±1 m) și nu se stochează */}
          <Mesaj c={G.muted} data-testid="dosar-km-nota">Km-ul din schemă nu se salvează: poziția sudurii rămâne cea a țevii din pachetul de lansare („Km pachet”). O diferență peste 1 m apare ca avertisment (km_diferit_pachet), nu oprește importul.</Mesaj>
          <div style={{ overflow:'auto', maxHeight:420, marginTop:10, border:`1px solid ${G.border2}`, borderRadius:8 }}>
            <table style={{ width:'100%', borderCollapse:'collapse' }}>
              <thead><tr>{['Rând', 'Indicativ', 'Cheie', 'R', 'Serie', 'Șarjă', 'Lungime', 'Km schemă', 'Km pachet', 'Poanson', 'Legătură', 'Operație', 'Schimbări'].map(h => <th key={h} style={S.th}>{h}</th>)}</tr></thead>
              <tbody>{randuriAfisate.map(r => (
                <tr key={r.rand}>
                  <td style={S.td}>{pozitieRand(r.rand, nFisiere) ?? r.rand}</td><td style={S.td}>{r.indicativ}</td><td style={S.td}>{afisareCodSudura(r.cheie)}</td><td style={S.td}>{etichetaRemediere(r.remediere)}</td>
                  <td style={S.td}>{r.serie || '—'}</td><td style={S.td}>{r.sarja || '—'}</td><td style={S.td}>{r.lungime_m ?? '—'}</td><td style={S.td}>{r.km_m ?? '—'}</td>
                  <td style={S.td}>{r.poz_km_m ?? '—'}</td>
                  <td style={S.td}>{r.poanson || '—'}</td>
                  <td style={S.td}><Badge c={r.legatura === 'teava' || r.legatura === 'bucata' ? G.green : G.orange}>{eticheta(ETICHETA_LEGATURA, r.legatura)}</Badge>{r.cod_pachet && r.cod_pachet !== r.cheie ? <span style={{ color:G.yellow, fontSize:11 }}> pachet: {r.cod_pachet}</span> : null}</td>
                  <td style={S.td}><Badge c={Object.hasOwn(CULOARE_OP, r.operatie) ? CULOARE_OP[r.operatie] : G.dim}>{eticheta(ETICHETA_OP, r.operatie)}</Badge></td>
                  <td style={S.td}>{(r.schimbari || []).join(', ')}</td>
                </tr>))}</tbody>
            </table>
            {plan.randuri.length > MAX_AFISATE && <div style={{ padding:8, fontSize:12, color:G.muted }}>… încă {plan.randuri.length - MAX_AFISATE} rânduri (toate intră în import).</div>}
          </div>
          <div style={{ display:'flex', gap:10, alignItems:'center', marginTop:12, flexWrap:'wrap' }}>
            <input value={cerere.current ? cerere.current.p_motiv : motiv} onChange={e => setMotiv(e.target.value)} disabled={blocat} placeholder="Motivul importului (ex. schema la zi rev.2) — obligatoriu" style={{ ...S.input, minWidth:320 }} data-testid="dosar-motiv" maxLength={500} />
            <button style={{ ...S.btnP, opacity: plan.aplicabil && drept.scriere && (aplicare.necunoscut || (motiv.trim().length >= 3 && !!cheie.current)) && !aplicare.incarc && !aplicare.rezultat ? 1 : .5 }}
              disabled={!plan.aplicabil || !drept.scriere || !(aplicare.necunoscut || (motiv.trim().length >= 3 && !!cheie.current)) || aplicare.incarc || !!aplicare.rezultat} onClick={aplica} data-testid="dosar-aplica">
              {aplicare.incarc ? 'Se aplică…' : (aplicare.necunoscut ? '3. Reîncearcă (aceeași cerere)' : '3. Aplică importul')}
            </button>
            {aplicare.necunoscut && <span style={{ fontSize:12, color:G.yellow }}>Cererea rămâne aceeași (cheie, fișier, motiv, previzualizare) până primim un răspuns cert; fișierul, tronsonul și previzualizarea sunt blocate.</span>}
            {blocat && !depozitOk && <span style={{ fontSize:12, color:G.red }} data-testid="dosar-fara-depozit">Cererea nu a putut fi salvată în browser: nu părăsi fila până la un răspuns cert.</span>}
          </div>
          <Mesaj>{aplicare.eroare}</Mesaj>
          {aplicare.rezultat && (
            <Mesaj c={G.green} data-testid="dosar-rezultat">
              ✅ {aplicare.rezultat.duplicat ? 'Importul era deja aplicat (aceeași cerere: cheie, tronson, fișier, motiv, previzualizare) — rezultatul anterior: ' : 'Import aplicat: '}
              {aplicare.rezultat.numar?.adaugate ?? 0} noi, {aplicare.rezultat.numar?.modificate ?? 0} modificate, {aplicare.rezultat.numar?.neschimbate ?? 0} neschimbate, {aplicare.rezultat.numar?.disparute ?? 0} anulate (import #{aplicare.rezultat.import_id}).
            </Mesaj>
          )}
        </div>
      )}
    </div>
  )
}
