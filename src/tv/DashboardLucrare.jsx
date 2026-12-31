// ════════════════════════════════════════════════════════════════
// DashboardLucrare.jsx — fila „📈 Dashboard” din Execuție (DOAR citire)
// Aceeași sursă și aceeași logică ca ecranul TV (/tv/:proiect): citesteTot din tvDate.js (+ tvAlerte / tvProgres / tvComenzi).
// Alt aspect: paleta Execuție, toate cardurile pe o pagină, fără rotație; coloanele se strâng pe telefon (360 px, fără derulare
// orizontală). „Actualizat la HH:MM” + buton ↻; reîmprospătare la 5 minute DOAR cât fila e vizibilă (visibilitychange);
// la demontare / schimbarea proiectului totul se oprește, iar un răspuns vechi e ignorat (L24). Fiecare card își arată propria eroare (L18).
// Fără prețuri, sume, salarii, nume de oameni (aceleași citiri ca pe TV).
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef, useCallback } from 'react'
import { iconMeteo, vremeRo } from '../Meteo.jsx'
import { citesteTot, combinaCuVechi, slideuriPicate, mesajOameniZero } from './tvDate.js'
import { textSuduri, textLungime } from './tvProgres.js'
import { fmtZiScurt } from './tvComenzi.js'
import { culoareTermen } from './tvRotatie.js'
import { poateDeschideTv, CHEIE_MODUL_TV } from './dashboardVizibilitate.js'

// Paleta Execuție (aceeași ca filele vecine)
const G = {
  bg: '#0D1117', surface: '#161B22', card: '#1C2128', card2: '#21262D', text: '#E6EDF3', muted: '#8B949E', dim: '#6E7681', border: '#30363D',
  blue: '#58A6FF', green: '#2EA043', yellow: '#D29922', orange: '#F0883E', red: '#F85149', purple: '#A371F7', teal: '#2DD4BF',
}
const CUL_TERMEN = { verde: G.green, galben: G.yellow, rosu: G.red, necunoscut: G.muted }
const S = {
  pagina: { padding: '16px clamp(10px, 3vw, 28px) 32px', color: G.text, maxWidth: '100%', boxSizing: 'border-box', overflowX: 'hidden' },
  grila: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))', gap: 14, alignItems: 'start' },
  card: { background: G.surface, border: `1px solid ${G.border}`, borderRadius: 10, padding: '12px 14px', minWidth: 0, boxSizing: 'border-box' },
  titlu: { fontSize: 14, fontWeight: 700, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 },
  rand: { display: 'flex', justifyContent: 'space-between', gap: 10, padding: '6px 0', borderBottom: `1px solid ${G.border}`, fontSize: 13, flexWrap: 'wrap', minWidth: 0 },
  st: { minWidth: 0, overflowWrap: 'anywhere' },
  mic: { fontSize: 12, color: G.muted },
  cifra: { fontSize: 30, fontWeight: 800, lineHeight: 1.1 },
  btn: { background: G.card2, color: G.text, border: `1px solid ${G.border}`, borderRadius: 8, padding: '6px 12px', fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 },
}
const fmtNr = (n, z = 0) => Number(n).toLocaleString('ro-RO', { maximumFractionDigits: z })
const fmtZi = zi => zi ? `${String(zi).slice(8, 10)}.${String(zi).slice(5, 7)}.${String(zi).slice(0, 4)}` : '—'
const ora = ms => new Date(ms).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Bucharest', hour: '2-digit', minute: '2-digit' })

export const REIMPROSPATARE_FILA_MS = 5 * 60 * 1000
export const TIMEOUT_FILA_MS = 90000

// ---- Cardul: titlu + conținut sau eroarea LUI (nu golește celelalte carduri) ----
function Card({ id, titlu, r, lat = false, children }) {
  const faraSantier = r && !r.ok && r.eroare === 'cod fără șantier legat'
  return (
    <section data-card={id} style={{ ...S.card, ...(lat ? { gridColumn: '1 / -1' } : null) }}>
      <div style={S.titlu}>{titlu}</div>
      {!r ? <div style={S.mic}>Se încarcă…</div>
        : faraSantier ? <div style={S.mic}>Proiectul nu are un șantier legat în Execuție.</div>
        : !r.ok ? <div data-card-eroare={id} style={{ fontSize: 13, color: G.yellow }}>⚠ Nu s-a putut citi acum ({r.eroare || 'citire nereușită'}). Apăsați ↻ ca să reîncercați.</div>
        : <>{children(r.date)}{r.vechi && <div style={{ ...S.mic, color: G.yellow, marginTop: 8 }}>⚠ Date vechi: ultima citire a eșuat ({r.eroare}).</div>}</>}
    </section>
  )
}
const Gol = ({ children }) => <div style={{ fontSize: 13, color: G.muted }}>{children}</div>
const Bara = ({ pct, cul }) => <div style={{ height: 8, background: G.card2, borderRadius: 4, overflow: 'hidden', margin: '4px 0 10px' }}><div style={{ width: `${Math.max(0, Math.min(100, pct || 0))}%`, height: '100%', background: cul }} /></div>
const Cutie = ({ n, et, cul }) => (
  <div style={{ flex: '1 1 90px', minWidth: 0, background: G.card, borderRadius: 8, padding: '8px 6px', textAlign: 'center' }}>
    <div style={{ fontSize: 22, fontWeight: 800, color: n ? cul : G.dim }}>{n}</div><div style={{ ...S.mic, overflowWrap: 'anywhere' }}>{et}</div>
  </div>
)

function CardOameni({ r }) {
  return <Card id="oameni" titlu="👷 Oameni pe șantier azi" r={r}>{d => !d.total ? <Gol>{mesajOameniZero(d)}</Gol> : (
    <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
      <div><div style={{ ...S.cifra, color: G.green }}>{d.total}</div><div style={S.mic}>prezenți</div></div>
      <div style={{ flex: '1 1 160px', minWidth: 0 }}>{d.pe.map(x => <div key={x.eticheta} style={S.rand}><span>{x.eticheta}</span><b>{x.nr}</b></div>)}</div>
    </div>)}</Card>
}

const STARE_UTILAJ = { defect: 'defect', service: 'în service', deep_sleep: 'deep sleep', necunoscut: 'stare necunoscută' }
function CardUtilaje({ r }) {
  return <Card id="utilaje" titlu="🚜 Utilaje" r={r}>{d => !d.total ? <Gol>Nicio listă de utilaje în rapoartele de lucru ale șantierului.</Gol> : (<>
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
      <Cutie n={d.functional} et="bune" cul={G.green} /><Cutie n={d.defect} et="defecte" cul={G.red} /><Cutie n={d.service} et="în service" cul={G.yellow} />
      <Cutie n={d.deep_sleep} et="deep sleep" cul={G.muted} />{d.necunoscut ? <Cutie n={d.necunoscut} et="stare necunoscută" cul={G.yellow} /> : null}
    </div>
    {d.probleme.map((u, i) => <div key={i} style={S.rand}><span style={S.st}>{u.nume}</span><span style={{ ...S.st, color: u.stare === 'defect' ? G.red : G.yellow }}>{STARE_UTILAJ[u.stare]}{u.motiv ? `: ${u.motiv}` : ''}</span></div>)}
    {d.vechimeZile > 3
      ? <div data-utilaje-vechi="1" style={{ fontSize: 12, color: G.yellow, marginTop: 8 }}>⚠ Lista e din raportul din {fmtZiScurt(d.dinData)} ({d.vechimeZile} zile în urmă); poate nu mai e la zi.</div>
      : <div style={{ ...S.mic, marginTop: 8 }}>Din raportul de lucru din {fmtZi(d.dinData)} și starea din Logistică.</div>}
  </>)}</Card>
}

const CUL_PRIOR = { critical: G.red, week: G.yellow, attention: G.muted }
function CardAlerte({ r }) {
  return <Card id="alerte" titlu="🔔 Alerte" r={r}>{d => !d.grupuri.length ? <div style={{ fontSize: 13, color: G.green }}>✓ Nicio alertă deschisă.</div> : (<>
    <div style={{ fontSize: 13, marginBottom: 8 }}><b style={{ color: d.nrUrgente > 0 ? G.red : G.green }}>{d.nrUrgente} urgente</b> <span style={S.mic}>din {d.nrTotal} alerte</span></div>
    {d.grupuri.map(g => (
      <div key={g.cheie} data-grup-alerta={g.cheie} style={{ ...S.rand, flexDirection: 'column', gap: 2 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <span style={S.st}><span style={{ color: CUL_PRIOR[g.prioritate] || G.muted }}>●</span> {g.urgent ? <b>{g.titlu}</b> : g.titlu}</span><b>{g.nr}</b>
        </div>
        <div style={{ ...S.mic, ...S.st }}>{g.elemente.join(' · ')}</div>
      </div>
    ))}
  </>)}</Card>
}

function CardProgres({ r }) {
  return <Card id="progres" titlu="📏 Progres pe tronsoane" r={r} lat>{d => !d.nr ? <Gol>Proiectul nu are tronsoane definite în Execuție.</Gol> : (() => {
    const L = textLungime(d.km), Su = textSuduri(d.suduri)
    const linie = (et, x, cul) => (<div style={{ minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 13 }}><span>{et}</span><span style={S.st}><b data-progres={et}>{x.valoare}</b> <span style={S.mic}>{x.detaliu}</span></span></div>
      {x.pct != null ? <Bara pct={x.pct} cul={cul} /> : <div style={{ height: 10 }} />}
    </div>)
    return (<>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '0 20px' }}>{linie('Lungime finalizată', L, G.green)}{linie('Suduri', Su, G.blue)}</div>
      {d.tronsoane.map(t => <div key={t.id} data-tronson={t.id} style={S.rand}><span style={S.st}><b>{t.cod}</b></span><span style={{ ...S.st, color: G.muted }}>{t.text}{t.pct != null ? ` · ${t.pct}% din plan` : ''}</span></div>)}
    </>)
  })()}</Card>
}

function CardComenzi({ r }) {
  return <Card id="comenzi" titlu="🛒 Comenzi către furnizori" r={r} lat>{d => (<>
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
      <Cutie n={d.sumar.in_aprobare} et="în aprobare" cul={G.yellow} /><Cutie n={d.sumar.emisa} et="comandate, în așteptare" cul={G.blue} />
      <Cutie n={d.sumar.in_tranzit} et="pe drum" cul={G.blue} /><Cutie n={d.sumar.ajunsa} et="ajunse, nerecepționate" cul={G.yellow} />
      <Cutie n={d.sumar.receptionate30} et="recepționate / în stoc (emise în ultimele 30 de zile)" cul={G.green} />
    </div>
    {!d.lista.length ? <Gol>Nicio comandă deschisă către furnizori.</Gol> : d.lista.map(c => (
      <div key={c.id} data-comanda={c.id} style={S.rand}>
        <span style={S.st}><b>{c.numar}</b> · {c.furnizor}{c.data ? ` · ${fmtZi(c.data)}` : ''}{c.servicii ? ' · servicii' : ''}</span>
        <span style={{ ...S.st, color: c.intarziata ? G.red : G.muted }}>{c.stadiu} · {c.intarziata ? `întârziată ${c.zileIntarziere} ${c.zileIntarziere === 1 ? 'zi' : 'zile'} (livrare ${fmtZiScurt(c.livrare)})` : c.livrare ? `livrare estimată ${fmtZi(c.livrare)}` : 'fără termen de livrare'}</span>
      </div>
    ))}
  </>)}</Card>
}

function CardCereri({ r }) {
  return <Card id="cereri" titlu="📝 Cereri de pe șantier" r={r}>{d => (<>
    <div style={{ ...S.mic, marginBottom: 6 }}>{d.deschise.length} deschise{d.depasite ? ` · ${d.depasite} cu termenul depășit` : ''} · {d.finalizate30} finalizate (cereri din ultimele 30 de zile)</div>
    {!d.deschise.length ? <Gol>Nicio cerere deschisă.</Gol> : d.deschise.map(c => (
      <div key={c.id} data-cerere={c.id} style={S.rand}>
        <span style={S.st}><b>{c.numar}</b>{c.creata ? ` · ${fmtZi(c.creata)}` : ''}</span>
        <span style={{ ...S.st, color: c.depasit ? G.red : G.muted }}>{c.stadiu}{c.depasit ? ` · termen depășit cu ${c.zileDepasire} ${c.zileDepasire === 1 ? 'zi' : 'zile'}` : c.termen ? ` · termen ${fmtZi(c.termen)}` : ''}</span>
      </div>
    ))}
  </>)}</Card>
}

function CardAlimentari({ r }) {
  return <Card id="alimentari" titlu="⛽ Alimentări azi" r={r}>{d => !d.lista.length ? <Gol>Nicio alimentare înregistrată azi pe acest șantier.</Gol> : (<>
    <div style={{ ...S.cifra, color: G.blue }}>{fmtNr(d.totalLitri, 1)} l</div>
    {d.lista.map(x => <div key={String(x.active_id)} style={S.rand}><span style={S.st}>{x.nume}</span><b>{fmtNr(x.litri, 1)} l</b></div>)}
  </>)}</Card>
}

function CardVremea({ r }) {
  return <Card id="vremea" titlu="🌤 Vremea" r={r}>{m => !m?.curent ? <Gol>Vremea nu e urmărită pentru acest șantier (bifa „Meteo” din Execuție).</Gol> : (<>
    <div style={{ fontSize: 22, fontWeight: 800 }}>{iconMeteo(m.curent.icon)} {Math.round(m.curent.temp)}° <span style={{ fontSize: 13, fontWeight: 400, color: G.muted }}>{vremeRo(m.curent.vreme)} · vânt {Math.round(m.curent.vant_kph || 0)} km/h</span></div>
    {(m.prognoza || []).slice(1, 4).map(z => <div key={z.data} style={S.rand}><span>{fmtZi(z.data)}</span><span>{iconMeteo(z.icon)} {Math.round(z.min)}° / {Math.round(z.max)}° · ploaie {z.prob ?? 0}%</span></div>)}
    {(m.alerte || []).length > 0 && <div style={{ fontSize: 12, color: G.yellow, marginTop: 6 }}>⚠ {m.alerte.map(a => a.titlu).join(' · ')}</div>}
  </>)}</Card>
}

function CardRaport({ r, ieri }) {
  return <Card id="raport" titlu={`📋 Raportul de lucru · ${fmtZi(ieri)}`} r={r}>{d => !d ? <Gol>Nu există raport de lucru pentru {fmtZi(ieri)}.</Gol> : (<>
    {[['Lucrări efectuate', d.lucrari_efectuate, G.muted], ['Probleme', d.probleme, G.yellow], ['Plan pentru azi', d.plan_maine, G.blue]].filter(([, t]) => t && String(t).trim()).map(([et, t, cul]) => (
      <div key={et} style={{ marginBottom: 8 }}><div style={{ fontSize: 11, color: cul, textTransform: 'uppercase', letterSpacing: '.06em' }}>{et}</div><div style={{ fontSize: 13, whiteSpace: 'pre-line', ...S.st }}>{t}</div></div>
    ))}
    {!d.lucrari_efectuate && !d.probleme && !d.plan_maine && <Gol>Raportul nu are text completat.</Gol>}
  </>)}</Card>
}

function CardMagazie({ r }) {
  return <Card id="magazie" titlu="📦 Materiale primite (14 zile)" r={r}>{d => !(d || []).length ? <Gol>Nicio recepție de materiale confirmată în ultimele 14 zile.</Gol> : (<>
    {d.map(x => <div key={x.id} style={S.rand}><span style={S.st}>{fmtZi(x.data_document)} · {x.furnizor || 'furnizor necompletat'}</span><b style={S.st}>{[x.total_m ? `${fmtNr(x.total_m, 1)} m` : null, x.total_bucati ? `${fmtNr(x.total_bucati)} buc` : null].filter(Boolean).join(' · ') || (x.nr_document || '')}</b></div>)}
    {d.maiMulte && <div style={{ ...S.mic, marginTop: 6 }}>Cele mai recente; există și altele.</div>}
  </>)}</Card>
}

// Butonul TV: doar pentru cine trece de garda rutei /tv/ (owner sau cheia exactă „executie”); rândurile proprii de acces se citesc
// o dată; necitite / eroare = fără buton (nu se ghicește)
function useAccesTv(client, isOwner) {
  const [randuri, setRanduri] = useState(null)
  useEffect(() => {
    if (isOwner === true || !client?.auth?.getUser) return undefined
    let viu = true
    ;(async () => {
      try {
        const { data } = await client.auth.getUser()
        const uid = data?.user?.id
        if (!uid) return
        const { data: rows, error } = await client.from('user_module_access').select('module').eq('profile_id', uid).eq('module', CHEIE_MODUL_TV)
        if (viu && !error) setRanduri(rows || [])
      } catch { /* fără buton */ }
    })()
    return () => { viu = false }
  }, [client, isOwner])
  return poateDeschideTv({ isOwner, randuriAcces: randuri })
}

export default function DashboardLucrare({ proiect, client, isOwner = false, reimprospatareMs = REIMPROSPATARE_FILA_MS, timeoutMs = TIMEOUT_FILA_MS }) {
  const proiectId = proiect?.id ?? null
  const proiectRef = useRef(proiect)
  proiectRef.current = proiect
  const [date, setDate] = useState(null)              // { pentru: proiectId, d }
  const [stare, setStare] = useState({ incarca: false, eroare: null, la: null })
  const gen = useRef(0)
  const incarcaRef = useRef(null)
  const poateTv = useAccesTv(client, isOwner)

  useEffect(() => {
    if (proiectId == null || !client) return undefined
    const g = ++gen.current
    const viu = () => gen.current === g
    setDate(null); setStare({ incarca: false, eroare: null, la: null })
    let ruleaza = false, nrIncarcare = 0, ultimaPornire = 0, vechi = null, timer = null
    const incarca = async () => {
      if (!viu() || ruleaza) return
      ruleaza = true
      const n = ++nrIncarcare
      ultimaPornire = Date.now()
      const curenta = () => viu() && nrIncarcare === n
      setStare(s => ({ ...s, incarca: true }))
      // o cerere agățată nu blochează fila: după timeoutMs e abandonată, rezultatul ei (dacă vine) e ignorat
      const tt = setTimeout(() => { if (nrIncarcare === n && ruleaza) { nrIncarcare++; ruleaza = false; if (viu()) setStare(s => ({ ...s, incarca: false, eroare: 'citirea nu a răspuns' })) } }, timeoutMs)
      try {
        const p = proiectRef.current
        if (!p || p.id !== proiectId) return
        const d = await citesteTot(client, p, new Date())
        if (!curenta()) return
        const combinat = combinaCuVechi(d, vechi)
        vechi = combinat
        const picate = slideuriPicate(d)
        setDate({ pentru: proiectId, d: combinat })
        setStare({ incarca: false, eroare: picate.length ? `nu s-au putut citi: ${picate.join(', ')}` : null, la: Date.now() })
      } catch (e) {
        if (!curenta()) return
        setStare(s => ({ ...s, incarca: false, eroare: e?.code || e?.message || 'citire nereușită' }))
      } finally { clearTimeout(tt); if (nrIncarcare === n) ruleaza = false }
    }
    incarcaRef.current = incarca
    const vizibil = () => typeof document === 'undefined' || document.visibilityState !== 'hidden'
    const porneste = () => { if (timer == null) timer = setInterval(() => { if (vizibil()) incarca() }, reimprospatareMs) }
    const opreste = () => { if (timer != null) { clearInterval(timer); timer = null } }
    const laVizibilitate = () => {
      if (vizibil()) { if (Date.now() - ultimaPornire >= reimprospatareMs) incarca(); porneste() }
      else opreste()
    }
    incarca()
    if (vizibil()) porneste()
    document.addEventListener('visibilitychange', laVizibilitate)
    return () => { opreste(); document.removeEventListener('visibilitychange', laVizibilitate); gen.current++; incarcaRef.current = null }
  }, [proiectId, client, reimprospatareMs, timeoutMs])

  const reincarca = useCallback(() => { incarcaRef.current?.() }, [])

  if (proiectId == null) return <div style={{ ...S.pagina, ...S.mic }}>Se încarcă proiectul…</div>
  const d = date?.pentru === proiectId ? date.d : null
  const ter = d?.termen
  return (
    <div data-dashboard-lucrare={proiectId} style={S.pagina}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <div style={{ fontSize: 16, fontWeight: 700, flex: '1 1 200px', minWidth: 0 }}>Dashboard lucrare</div>
        {ter && <div data-termen="1" style={{ fontSize: 13, fontWeight: 700, color: CUL_TERMEN[culoareTermen(ter.zile)] }}>📅 {ter.data ? `Termen ${fmtZi(String(ter.data).slice(0, 10))}` : 'Termen necompletat'}{ter.zile != null ? (ter.zile < 0 ? ` · depășit cu ${-ter.zile} zile` : ` · ${ter.zile} zile rămase`) : ''}</div>}
        <span data-actualizat="1" style={{ ...S.mic, color: stare.eroare ? G.yellow : G.muted }}>
          {stare.incarca && !stare.la ? 'Se încarcă…' : stare.la ? `Actualizat la ${ora(stare.la)}` : ''}{stare.eroare ? ` · ⚠ ${stare.eroare}` : ''}
        </span>
        <button type="button" data-reimprospateaza="1" onClick={reincarca} disabled={stare.incarca} title="Reîmprospătează acum" style={{ ...S.btn, opacity: stare.incarca ? 0.6 : 1 }}>↻</button>
        {poateTv && <a data-buton-tv="1" href={`/tv/${encodeURIComponent(proiectId)}`} target="_blank" rel="noopener noreferrer" style={S.btn}>📺 Deschide pe televizor</a>}
      </div>
      <div style={S.grila}>
        <CardOameni r={d?.oameni} />
        <CardUtilaje r={d?.utilaje} />
        <CardAlerte r={d?.alerte} />
        <CardProgres r={d?.tronsoane} />
        <CardComenzi r={d?.comenzi} />
        <CardCereri r={d?.cereri} />
        <CardAlimentari r={d?.alimentari} />
        <CardVremea r={d?.meteo} />
        <CardRaport r={d?.raport} ieri={d?.ieri} />
        <CardMagazie r={d?.magazie} />
      </div>
    </div>
  )
}
