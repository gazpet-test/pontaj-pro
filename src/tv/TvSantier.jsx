// ════════════════════════════════════════════════════════════════
// TvSantier.jsx — Dashboard TV în containerul de șantier (MVP, DOAR citire)
// Ruta: /tv/:proiect (id din Execuție), opțional ?interval=25 (secunde pe slide, 10–120).
// Bară fixă sus (proiect, termen, oameni azi, vremea acum, alerte, data + ceas), dedesubt slide-uri
// care se rotesc singure; o alertă roșie întrerupe rotația între două slide-uri cât timp e activă.
// Datele se reîmprospătează la 2 minute; la cădere de rețea rămân ultimele date, marcate „vechi”.
// Specificația: docs/proiectare/DASHBOARD_TV_SANTIER.md. Logica: tvRotatie.js + tvDate.js.
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef, useMemo } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase.js'
import { iconMeteo, vremeRo } from '../Meteo.jsx'
import {
  intervalDinParam, culoareTermen, alerteCareIntrerup, slideuriInRotatie, pasUrmator, normalizeazaStare,
  durataPas, stareDate, STARE_INITIALA, REIMPROSPATARE_MS,
} from './tvRotatie.js'
import { citesteProiect, citesteTot, combinaCuVechi, slideuriPicate } from './tvDate.js'

// Temă întunecată, contrast mare (citit de la 3–5 m)
const G = { bg: '#0B0F14', surface: '#141A22', card: '#1B232D', border: '#2C3744', text: '#F2F6FA', muted: '#A9B6C3', dim: '#7C8A98',
  green: '#3FB950', yellow: '#E3B341', red: '#F85149', blue: '#58A6FF' }
const CUL = { verde: G.green, galben: G.yellow, rosu: G.red, necunoscut: G.dim }
const S = {
  pagina: { position: 'fixed', inset: 0, background: G.bg, color: G.text, fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', display: 'flex', flexDirection: 'column', overflow: 'hidden', cursor: 'none' },
  bara: { display: 'flex', alignItems: 'stretch', gap: '1.2vw', padding: '1.2vh 1.6vw', background: G.surface, borderBottom: `0.4vh solid ${G.border}`, minHeight: '13vh' },
  celula: { display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '0.6vh 1.2vw', borderRadius: '1vh', background: G.card, flex: '1 1 0', minWidth: 0, whiteSpace: 'nowrap' },
  etichetaMica: { fontSize: '1.7vh', color: G.muted, textTransform: 'uppercase', letterSpacing: '0.1em' },
  valoareMare: { fontSize: '5.2vh', fontWeight: 800, lineHeight: 1.05 },
  slide: { flex: 1, display: 'flex', flexDirection: 'column', padding: '3vh 3vw 2vh', minHeight: 0 },
  titlu: { fontSize: '5.4vh', fontWeight: 800, marginBottom: '2.4vh' },
  rand: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '2vw', fontSize: '4.2vh', padding: '1.1vh 0', borderBottom: `0.15vh solid ${G.border}` },
  cifraUriasa: { fontSize: '16vh', fontWeight: 900, lineHeight: 1 },
  text: { fontSize: '3.6vh', lineHeight: 1.35, color: G.text },
  muted: { color: G.muted },
  subsol: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1vh 1.6vw', fontSize: '1.9vh', color: G.dim, borderTop: `0.15vh solid ${G.border}` },
}

const fmtNr = (n, z = 0) => Number(n).toLocaleString('ro-RO', { maximumFractionDigits: z, minimumFractionDigits: 0 })
const fmtZi = zi => zi ? new Date(`${String(zi).slice(0, 10)}T12:00:00Z`).toLocaleDateString('ro-RO', { timeZone: 'Europe/Bucharest', day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'
const ora = ms => new Date(ms).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour: '2-digit', minute: '2-digit' })
// max. 7 rânduri pe slide (spec: text mare și puțin)
const MAX_RANDURI = 6

// Ceasul are starea lui, ca să nu redeseneze tot ecranul în fiecare secundă
function Ceas() {
  const [acum, setAcum] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setAcum(new Date()), 1000); return () => clearInterval(t) }, [])
  return (
    <div style={{ ...S.celula, flex: '1.3 1 0', alignItems: 'flex-end' }}>
      <div style={S.etichetaMica}>{acum.toLocaleDateString('ro-RO', { timeZone: 'Europe/Bucharest', weekday: 'short', day: 'numeric', month: 'short' })}</div>
      <div style={{ ...S.valoareMare, fontVariantNumeric: 'tabular-nums' }}>{acum.toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour: '2-digit', minute: '2-digit' })}</div>
    </div>
  )
}

function Eroare({ r }) {
  return <div style={{ ...S.text, color: G.yellow }}>⚠ Datele nu s-au putut citi acum ({r?.eroare || 'citire nereușită'}). Se reîncearcă automat.</div>
}
function Gol({ children }) { return <div style={{ ...S.text, color: G.muted }}>{children}</div> }
function MarcajVechi({ r }) {
  return r?.vechi ? <div style={{ fontSize: '2.2vh', color: G.yellow, marginTop: '1.5vh' }}>⚠ Date vechi: ultima citire a eșuat ({r.eroare}).</div> : null
}

// ---- Slide-urile ----------------------------------------------------------------------------
function SlideOameni({ r }) {
  if (!r?.ok) return <Eroare r={r} />
  const d = r.date
  if (!d.total) return <Gol>Nimeni pontat azi pe acest șantier (încă).</Gol>
  return (
    <div style={{ display: 'flex', gap: '5vw', alignItems: 'center', flex: 1 }}>
      <div style={{ textAlign: 'center' }}><div style={{ ...S.cifraUriasa, color: G.green }}>{d.total}</div><div style={{ ...S.text, ...S.muted }}>oameni azi</div></div>
      <div style={{ flex: 1 }}>{d.pe.slice(0, 7).map(x => <div key={x.eticheta} style={S.rand}><span>{x.eticheta}</span><b>{x.nr}</b></div>)}</div>
    </div>
  )
}

function SlideAlimentari({ r }) {
  if (!r?.ok) return <Eroare r={r} />
  const d = r.date
  if (!d.lista.length) return <Gol>Nicio alimentare înregistrată azi pe acest șantier.</Gol>
  const rest = d.lista.length - MAX_RANDURI
  return (
    <div style={{ display: 'flex', gap: '5vw', alignItems: 'center', flex: 1 }}>
      <div style={{ textAlign: 'center' }}><div style={{ ...S.cifraUriasa, color: G.blue }}>{fmtNr(d.totalLitri)}</div><div style={{ ...S.text, ...S.muted }}>litri azi</div></div>
      <div style={{ flex: 1 }}>
        {d.lista.slice(0, MAX_RANDURI).map(x => <div key={String(x.active_id)} style={S.rand}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.nume}</span><b style={{ whiteSpace: 'nowrap' }}>{fmtNr(x.litri, 1)} l</b></div>)}
        {rest > 0 && <div style={{ ...S.text, ...S.muted, marginTop: '1vh' }}>+ încă {rest} utilaje</div>}
      </div>
    </div>
  )
}

function SlideVremea({ r }) {
  if (!r?.ok) return <Eroare r={r} />
  const m = r.date
  if (!m?.curent) return <Gol>Vremea nu e urmărită pentru acest șantier (bifa „Meteo” din Execuție).</Gol>
  const c = m.curent, zile = (m.prognoza || []).slice(1, 4)
  const zi = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('ro-RO', { timeZone: 'Europe/Bucharest', weekday: 'long' })
  const cell = { flex: 1, background: G.card, borderRadius: '1.4vh', padding: '2.4vh 1.6vw', textAlign: 'center' }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '3vh', flex: 1 }}>
      <div style={{ display: 'flex', gap: '2vw' }}>
        <div style={{ ...cell, flex: 1.4 }}>
          <div style={{ fontSize: '4vh', ...S.muted }}>Acum</div>
          <div style={{ fontSize: '13vh', fontWeight: 900, lineHeight: 1.1 }}>{iconMeteo(c.icon)} {Math.round(c.temp)}°</div>
          <div style={{ fontSize: '3.6vh' }}>{vremeRo(c.vreme)} · vânt {Math.round(c.vant_kph || 0)} km/h{c.rafale_kph >= 40 ? ` (rafale ${Math.round(c.rafale_kph)})` : ''}</div>
        </div>
        {zile.map(d => (
          <div key={d.data} style={cell}>
            <div style={{ fontSize: '3.6vh', ...S.muted, textTransform: 'capitalize' }}>{zi(d.data)}</div>
            <div style={{ fontSize: '9vh' }}>{iconMeteo(d.icon)}</div>
            <div style={{ fontSize: '4.4vh', fontWeight: 800 }}>{Math.round(d.min)}° / {Math.round(d.max)}°</div>
            <div style={{ fontSize: '3vh', color: d.prob >= 50 ? G.blue : G.muted }}>ploaie {d.prob ?? 0}%</div>
          </div>
        ))}
      </div>
      {(m.alerte || []).length > 0 && <div style={{ ...S.text, color: G.yellow }}>⚠ {m.alerte.map(a => a.titlu).join(' · ')}</div>}
      <div style={{ fontSize: '2vh', color: G.dim }}>Actualizat la {m.actualizat_la ? ora(m.actualizat_la) : '—'}</div>
    </div>
  )
}

function SlideRaport({ r, ieri }) {
  if (!r?.ok) return <Eroare r={r} />
  const d = r.date
  if (!d) return <Gol>Nu există raport de lucru pentru {fmtZi(ieri)}.</Gol>
  const bloc = (et, t, cul) => t && String(t).trim() ? (
    <div style={{ marginBottom: '2.2vh' }}>
      <div style={{ fontSize: '2.6vh', color: cul || G.muted, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{et}</div>
      <div style={{ ...S.text, whiteSpace: 'pre-line', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{t}</div>
    </div>) : null
  return (
    <div>
      {bloc('Lucrări efectuate', d.lucrari_efectuate)}
      {bloc('Probleme', d.probleme, G.yellow)}
      {bloc('Plan pentru azi', d.plan_maine, G.blue)}
      {!d.lucrari_efectuate && !d.probleme && !d.plan_maine && <Gol>Raportul din {fmtZi(ieri)} nu are text completat.</Gol>}
    </div>
  )
}

function SlideUtilaje({ r }) {
  if (!r?.ok) return <Eroare r={r} />
  const d = r.date
  if (!d.total) return <Gol>Nicio listă de utilaje în rapoartele de lucru ale șantierului.</Gol>
  const box = (n, et, cul) => <div style={{ flex: 1, textAlign: 'center', background: G.card, borderRadius: '1.4vh', padding: '2vh 1vw' }}><div style={{ fontSize: '11vh', fontWeight: 900, color: n ? cul : G.dim }}>{n}</div><div style={{ fontSize: '3.2vh', ...S.muted }}>{et}</div></div>
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2.5vh' }}>
      <div style={{ display: 'flex', gap: '1.6vw' }}>
        {box(d.functional, 'funcționale', G.green)}{box(d.defect, 'defecte', G.red)}{box(d.service, 'în service', G.yellow)}{box(d.deep_sleep, 'deep sleep', G.muted)}
        {d.necunoscut ? box(d.necunoscut, 'stare necunoscută', G.yellow) : null}
      </div>
      {d.probleme.slice(0, 4).map((u, i) => <div key={i} style={S.rand}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.nume}</span><span style={{ color: u.stare === 'defect' ? G.red : G.yellow, whiteSpace: 'nowrap' }}>{u.stare === 'defect' ? `defect${u.motiv ? ': ' + u.motiv.slice(0, 40) : ''}` : u.stare === 'service' ? 'în service' : u.stare === 'deep_sleep' ? 'deep sleep' : 'stare necunoscută'}</span></div>)}
      {d.probleme.length > 4 && <div data-mai-multe="utilaje" style={{ fontSize: '2.2vh', color: G.yellow }}>și încă {d.probleme.length - 4} utilaje cu probleme / stare necunoscută</div>}
      <div style={{ fontSize: '2vh', color: G.dim }}>Din raportul de lucru din {fmtZi(d.dinData)} și starea din Logistică.</div>
    </div>
  )
}

function Bara({ pct, cul }) {
  return <div style={{ height: '3.4vh', background: G.card, borderRadius: '1.7vh', overflow: 'hidden' }}><div style={{ width: `${Math.max(0, Math.min(100, pct || 0))}%`, height: '100%', background: cul }} /></div>
}
function SlideTronsoane({ r }) {
  if (!r?.ok) return <Eroare r={r} />
  const d = r.date
  if (!d.nr) return <Gol>Proiectul nu are tronsoane definite în Execuție.</Gol>
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2.6vh' }}>
      <div><div style={{ ...S.rand, borderBottom: 'none' }}><span>Lungime finalizată</span><b>{d.km.pct == null ? '—' : `${d.km.pct}%`} <span style={{ ...S.muted, fontWeight: 400 }}>({fmtNr(d.km.finalizat, 2)} din {fmtNr(d.km.total, 2)} km)</span></b></div><Bara pct={d.km.pct} cul={G.green} /></div>
      <div><div style={{ ...S.rand, borderBottom: 'none' }}><span>Suduri executate</span><b>{d.suduri.pct == null ? '—' : `${d.suduri.pct}%`} <span style={{ ...S.muted, fontWeight: 400 }}>({fmtNr(d.suduri.exec)} din {fmtNr(d.suduri.plan)})</span></b></div><Bara pct={d.suduri.pct} cul={G.blue} /></div>
      {d.inLucru.slice(0, 4).map((t, i) => <div key={i} style={S.rand}><span>{t.cod}</span><span style={S.muted}>{t.status}{t.pct != null ? ` · suduri ${t.pct}%` : ''}</span></div>)}
      {d.inLucru.length + (d.inLucruRest || 0) > 4 && <div data-mai-multe="tronsoane" style={{ fontSize: '2.2vh', color: G.dim }}>și încă {d.inLucru.length + (d.inLucruRest || 0) - 4} tronsoane în lucru</div>}
    </div>
  )
}

function SlideMagazie({ r }) {
  if (!r?.ok) return <Eroare r={r} />
  const d = r.date || []
  if (!d.length) return <Gol>Nicio recepție de materiale confirmată în ultimele 14 zile.</Gol>
  return (
    <div>
      <div style={{ fontSize: '2.8vh', ...S.muted, marginBottom: '1vh' }}>Recepții confirmate, ultimele 14 zile</div>
      {(d.length > MAX_RANDURI || d.maiMulte) && <div data-mai-multe="magazie" style={{ fontSize: '2.2vh', color: G.dim, marginBottom: '0.6vh' }}>Cele mai recente; există și altele în Execuție.</div>}
      {d.slice(0, MAX_RANDURI).map(x => (
        <div key={x.id} style={S.rand}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fmtZi(x.data_document)} · {x.furnizor || 'furnizor necompletat'}</span>
          <b style={{ whiteSpace: 'nowrap' }}>{[x.total_m ? `${fmtNr(x.total_m, 1)} m` : null, x.total_bucati ? `${fmtNr(x.total_bucati)} buc` : null].filter(Boolean).join(' · ') || (x.nr_document || '')}</b>
        </div>
      ))}
    </div>
  )
}

function SlideAlerte({ r }) {
  if (!r?.ok) return <Eroare r={r} />
  const d = r.date || []
  if (!d.length) return <div style={{ ...S.text, color: G.green, fontSize: '6vh' }}>✓ Nicio alertă deschisă.</div>
  const cul = p => p === 'critical' ? G.red : p === 'week' ? G.yellow : G.muted
  return (
    <div>
      {d.slice(0, MAX_RANDURI).map(a => <div key={a.id} style={{ ...S.rand, justifyContent: 'flex-start' }}><span style={{ color: cul(a.prioritate) }}>●</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.titlu}</span></div>)}
      {d.length > MAX_RANDURI && <div style={{ ...S.text, ...S.muted, marginTop: '1vh' }}>+ încă {d.length - MAX_RANDURI}</div>}
    </div>
  )
}

function SlideInCurand({ elemente }) {
  return (
    <div>
      <div style={{ ...S.text, ...S.muted, marginBottom: '2vh' }}>Urmează pe acest ecran:</div>
      {(elemente || []).map(e => <div key={e} style={S.rand}><span>{e}</span><span style={S.muted}>în curând</span></div>)}
    </div>
  )
}

function AlertaPeTotEcranul({ a, index, total }) {
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', textAlign: 'center', background: '#5A1114', padding: '4vh 5vw', gap: '3vh' }}>
      <div style={{ fontSize: '4vh', letterSpacing: '0.2em', color: '#FFD7D5' }}>⚠ ALERTĂ{total > 1 ? ` ${index + 1} / ${total}` : ''}</div>
      <div style={{ fontSize: '8vh', fontWeight: 900, lineHeight: 1.15, color: '#FFFFFF' }}>{a.titlu}</div>
      {a.detaliu && <div style={{ fontSize: '3.6vh', color: '#FFD7D5', maxWidth: '80vw' }}>{a.detaliu}</div>}
      <div style={{ fontSize: '2.4vh', color: '#FFB3AE' }}>Dispare de pe ecran după ce se rezolvă în ERP.</div>
    </div>
  )
}

// Slide-urile cerute de spec care nu au încă sursă în ERP (sau nu sunt legate de șantier)
const IN_CURAND = [
  'Comenzi achiziții pentru proiect',
  'Comenzi / cereri ale managerului de proiect',
  'Echipamente din magazie împrumutate (pe șantier)',
  'Jurnale de șantier și situații de lucrări (termene)',
  'Consum de motorină față de normă',
]

export function construiesteSlideuri(date) {
  const s = [
    { id: 'oameni', titlu: '👷 Oameni pe șantier azi', render: () => <SlideOameni r={date.oameni} />, r: date.oameni },
    { id: 'alimentari', titlu: '⛽ Alimentări azi', render: () => <SlideAlimentari r={date.alimentari} />, r: date.alimentari },
    { id: 'vremea', titlu: '🌤 Vremea', render: () => <SlideVremea r={date.meteo} />, r: date.meteo },
    { id: 'raport', titlu: `📋 Raportul de lucru · ${fmtZi(date.ieri)}`, render: () => <SlideRaport r={date.raport} ieri={date.ieri} />, r: date.raport },
    { id: 'utilaje', titlu: '🚜 Utilaje', render: () => <SlideUtilaje r={date.utilaje} />, r: date.utilaje },
    { id: 'tronsoane', titlu: '📏 Progres pe tronsoane', render: () => <SlideTronsoane r={date.tronsoane} />, r: date.tronsoane },
    { id: 'magazie', titlu: '📦 Magazia șantierului · materiale primite', render: () => <SlideMagazie r={date.magazie} />, r: date.magazie },
    { id: 'alerte', titlu: '🔔 Alerte', render: () => <SlideAlerte r={date.alerte} />, r: date.alerte },
    ...IN_CURAND.map((t, i) => ({ id: `curand_${i}`, titlu: t, inCurand: true })),
  ]
  return slideuriInRotatie(s)
}

export const TIMEOUT_INCARCARE_MS = 90000
export default function TvSantier({ reimprospatareMs = REIMPROSPATARE_MS, timeoutIncarcareMs = TIMEOUT_INCARCARE_MS } = {}) {   // parametrii: doar teste
  const { proiect: proiectParam } = useParams()
  const [sp] = useSearchParams()
  const interval = intervalDinParam(sp.get('interval'))
  const proiectId = /^\d{1,10}$/.test(proiectParam || '') ? Number(proiectParam) : null

  const [proiect, setProiect] = useState(null)        // undefined = inexistent / fără acces
  const [date, setDate] = useState(null)
  const [ultimaReusita, setUltimaReusita] = useState(null)
  const [ultimaEroare, setUltimaEroare] = useState(null)
  const [stare, setStare] = useState(STARE_INITIALA)
  const [acumMs, setAcumMs] = useState(() => Date.now())
  const gen = useRef(0)
  const dateRef = useRef(null)

  // Încărcare + reîmprospătare la 2 minute. L24 (review #1379): (1) tokenul generației + id-ul proiectului (nimic aplicat după demontare /
  // schimbarea proiectului); (2) încărcările SERIALIZATE — o reîmprospătare nu pornește cât rulează cea dinainte, deci o cerere veche nu se poate
  // termina după una nouă; (3) proiectul invizibil (acces revocat / șters) = datele se ȘTERG imediat (ref + stare), nu rămân pe ecran.
  // „Actualizat” doar când TOATE slide-urile s-au citit; altfel ultimaEroare = ce lipsește (subsolul arată DATE VECHI / incomplete).
  useEffect(() => {
    if (proiectId == null) return
    const g = ++gen.current
    dateRef.current = null
    setDate(null); setProiect(null); setUltimaReusita(null); setUltimaEroare(null); setStare(STARE_INITIALA)
    const viu = () => gen.current === g
    // (4) o încărcare care nu se mai termină (cerere agățată) NU blochează TV-ul (review #1379 r2): după timeoutIncarcareMs e abandonată —
    // rezultatul ei, dacă vine târziu, e ignorat (numărul încărcării), iar următoarea reîmprospătare pornește normal (inclusiv verificarea accesului).
    let ruleaza = false, incarcare = 0
    const incarca = async () => {
      if (ruleaza || !viu()) return
      ruleaza = true
      const n = ++incarcare
      const curenta = () => viu() && incarcare === n
      const tt = setTimeout(() => {
        if (incarcare !== n || !ruleaza) return
        incarcare++; ruleaza = false
        if (viu()) setUltimaEroare('timeout: citirea nu a răspuns')
      }, timeoutIncarcareMs)
      try {
        const p = await citesteProiect(supabase, proiectId)
        if (!curenta()) return
        if (!p) { dateRef.current = null; setDate(null); setProiect(undefined); setUltimaReusita(null); return }
        const d = await citesteTot(supabase, p, new Date())
        if (!curenta()) return
        const combinat = combinaCuVechi(d, dateRef.current)
        dateRef.current = combinat
        const picate = slideuriPicate(d)
        setProiect(p); setDate(combinat)
        if (picate.length) setUltimaEroare(`incomplete: ${picate.join(', ')}`)
        else { setUltimaReusita(Date.now()); setUltimaEroare(null) }
      } catch (e) {
        if (!curenta()) return
        setUltimaEroare(e?.code || e?.message || 'rețea')
      } finally { clearTimeout(tt); if (incarcare === n) ruleaza = false }
    }
    incarca()
    const t = setInterval(incarca, reimprospatareMs)
    return () => { clearInterval(t); gen.current++ }
  }, [proiectId, reimprospatareMs, timeoutIncarcareMs])

  // ceasul pentru „date vechi” (o dată pe minut ajunge)
  useEffect(() => { const t = setInterval(() => setAcumMs(Date.now()), 30000); return () => clearInterval(t) }, [])

  const slideuri = useMemo(() => date ? construiesteSlideuri(date) : [], [date])
  const alerteRosii = useMemo(() => alerteCareIntrerup(date?.alerte?.ok ? date.alerte.date : []), [date])

  // listele s-au schimbat (reîmprospătare) → starea se aduce în plajă; o alertă rezolvată dispare imediat
  useEffect(() => { setStare(s => normalizeazaStare(s, slideuri.length, alerteRosii.length)) }, [slideuri.length, alerteRosii.length])

  // rotația
  useEffect(() => {
    if (!slideuri.length && !alerteRosii.length) return
    const t = setTimeout(() => setStare(s => pasUrmator(s, slideuri.length, alerteRosii.length)), durataPas(stare, interval))
    return () => clearTimeout(t)
  }, [stare, interval, slideuri.length, alerteRosii.length])

  const ecranComplet = () => { try { document.documentElement.requestFullscreen?.() } catch (_) { /* browserul poate refuza */ } }

  if (proiectId == null) return <div style={{ ...S.pagina, cursor: 'default', alignItems: 'center', justifyContent: 'center' }}><div style={S.text}>Adresa trebuie să fie /tv/&lt;numărul proiectului din Execuție&gt;.</div></div>
  if (proiect === undefined) return <div style={{ ...S.pagina, cursor: 'default', alignItems: 'center', justifyContent: 'center' }}><div style={S.text}>Proiectul #{proiectId} nu există sau contul nu are acces la el.</div></div>
  if (!date) {
    return (
      <div style={{ ...S.pagina, cursor: 'default', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ ...S.text, color: ultimaEroare ? G.yellow : G.muted }}>{ultimaEroare ? `⚠ Nu s-au putut citi datele (${ultimaEroare}). Se reîncearcă automat.` : 'Se încarcă…'}</div>
      </div>
    )
  }

  const st = stareDate(ultimaReusita, ultimaEroare, acumMs)   // fără nicio actualizare completă: „eroare” → subsolul arată DATE VECHI / incomplete
  const ter = date.termen, culTer = CUL[culoareTermen(ter.zile)]
  // bara arată doar valori CURENTE (review #1379 r2): o valoare păstrată „vechi” după o citire eșuată apare „—”, nu ca cifră de azi
  const curent = r => r?.ok && !r.vechi
  const oameniAzi = curent(date.oameni) ? date.oameni.date.total : null
  const m = curent(date.meteo) ? date.meteo.date : null
  const nrAlerte = curent(date.alerte) ? date.alerte.date.length : null
  const peAlerta = stare.tip === 'alerta' && alerteRosii.length > 0
  const sl = slideuri[stare.slide] || slideuri[0]

  return (
    <div style={S.pagina} onDoubleClick={ecranComplet}>
      {/* Bara fixă */}
      <div style={S.bara}>
        <div style={{ ...S.celula, flex: '2.4 1 0', whiteSpace: 'normal' }}>
          <div style={S.etichetaMica}>{proiect.cod_intern || `Proiect #${proiect.id}`}</div>
          <div style={{ fontSize: '3.6vh', fontWeight: 800, lineHeight: 1.15, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{proiect.nume || '—'}</div>
        </div>
        <div style={{ ...S.celula, flex: '1.4 1 0', border: `0.4vh solid ${culTer}` }}>
          <div style={S.etichetaMica}>Termen {ter.data ? fmtZi(ter.data) : 'necompletat'}</div>
          <div style={{ ...S.valoareMare, color: culTer }}>{ter.zile == null ? '—' : ter.zile < 0 ? `depășit ${-ter.zile} z` : `${ter.zile} zile`}</div>
        </div>
        <div style={S.celula}>
          <div style={S.etichetaMica}>Oameni azi</div>
          <div style={S.valoareMare}>{oameniAzi == null ? '—' : oameniAzi}</div>
        </div>
        <div style={S.celula}>
          <div style={S.etichetaMica}>Vremea acum</div>
          <div style={S.valoareMare}>{m?.curent ? `${iconMeteo(m.curent.icon)} ${Math.round(m.curent.temp)}°` : '—'}</div>
        </div>
        <div style={{ ...S.celula, background: alerteRosii.length ? '#5A1114' : G.card }}>
          <div style={S.etichetaMica}>Alerte</div>
          <div data-bara-alerte="1" style={{ ...S.valoareMare, color: alerteRosii.length ? '#FFFFFF' : nrAlerte ? G.yellow : G.green }}>{nrAlerte == null ? '—' : nrAlerte}</div>
        </div>
        <Ceas />
      </div>

      {/* Slide sau alertă */}
      {peAlerta ? (
        <AlertaPeTotEcranul a={alerteRosii[stare.alerta % alerteRosii.length]} index={stare.alerta % alerteRosii.length} total={alerteRosii.length} />
      ) : sl ? (
        <div style={S.slide}>
          <div style={S.titlu}>{sl.titlu}</div>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {sl.inCurand ? <SlideInCurand elemente={sl.elemente} /> : sl.render()}
            {!sl.inCurand && <MarcajVechi r={sl.r} />}
          </div>
        </div>
      ) : <div style={S.slide} />}

      {/* Subsol: actualizare + poziția în rotație */}
      <div style={{ ...S.subsol, color: st === 'ok' ? G.dim : G.yellow, background: st === 'ok' ? 'transparent' : '#2A2108' }}>
        <span data-subsol="1">{st === 'ok' ? `Actualizat la ${ora(ultimaReusita)}` : `⚠ DATE VECHI / INCOMPLETE — ${ultimaReusita ? `ultima actualizare completă la ${ora(ultimaReusita)}` : 'nicio actualizare completă încă'}${ultimaEroare ? ` (${String(ultimaEroare).startsWith('incomplete') ? ultimaEroare : 'fără conexiune'})` : ''}`}</span>
        <span style={{ display: 'flex', gap: '0.6vw' }}>
          {slideuri.map((x, i) => <span key={x.id} style={{ width: '1.4vh', height: '1.4vh', borderRadius: '50%', background: !peAlerta && i === stare.slide ? G.text : G.border }} />)}
        </span>
      </div>
    </div>
  )
}
