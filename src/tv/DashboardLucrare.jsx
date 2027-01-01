// ════════════════════════════════════════════════════════════════
// DashboardLucrare.jsx — fila „📈 Dashboard” din Execuție (citire; excepție: cardul tichetelor de șantier, prin RPC-urile lui)
// Aceeași sursă și aceeași logică ca ecranul TV (/tv/:proiect): citesteTot din tvDate.js (+ tvAlerte / tvProgres / tvComenzi).
// Alt aspect: paleta Execuție, toate cardurile pe o pagină, fără rotație; coloanele se strâng pe telefon (360 px, fără derulare
// orizontală). „Actualizat la HH:MM” + buton ↻; reîmprospătare la 5 minute DOAR cât fila e vizibilă (visibilitychange);
// la demontare / schimbarea proiectului totul se oprește, iar un răspuns vechi e ignorat (L24). Fiecare card își arată propria eroare (L18).
// Fără prețuri, sume, salarii (aceleași citiri ca pe TV).
// Pasul 2 (doar aici, NU pe televizor): Contract, Situații neîncasate (DOAR owner: citirea nici nu pornește pentru ceilalți), Autorizații la oamenii
// prezenți (cu nume, doar în filă), Suduri și respingeri pe lucrare / tronson / echipă (la cerere, buton: citire completă), Aprovizionare
// (comenzi + cereri + materiale primite, fiecare cu eroarea ei). Ordinea: Contract, Oameni, Utilaje, Alerte, Progres, Suduri, Aprovizionare,
// Vreme, Raport, Alimentări (situațiile după Contract, autorizațiile după Oameni).
// Pasul 3: sus un singur rând „Date vechi” (raport / utilaje / vreme peste prag, cu data ultimei actualizări) și avertizarea de ploaie pe 3 zile
// (tvVreme.js; prognoza lipsă / veche / incompletă nu devine „fără ploaie”); la fiecare comandă deschisă, materialele comandate
// (pliate, citite complet doar la deschidere, primit din comandat, fără prețuri). Pe televizor ajunge doar avertizarea de ploaie.
// Primul card: „🚧 Tichete de șantier” (CardTichete.jsx) — singurul care SCRIE (prin RPC-urile lui, cu drepturile verificate pe server).
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { iconMeteo, vremeRo } from '../Meteo.jsx'
import { citesteTot, combinaCuVechi, slideuriPicate, mesajOameniZero } from './tvDate.js'
import { textSuduri, textLungime } from './tvProgres.js'
import { fmtZiScurt, materialeComanda, citesteMaterialeComanda, MESAJ_FARA_TERMEN } from './tvComenzi.js'
import { avertizarePloaie, fmtMoment, fmtZiRo, PRAG_PROB_PLOAIE, PRAG_MM_CU_PROB, PRAG_MM_SIGUR } from './tvVreme.js'
import { ziBucuresti, zileRamase } from '../adminAlerte.js'
import { culoareTermen } from './tvRotatie.js'
import { poateDeschideTv, CHEIE_MODUL_TV } from './dashboardVizibilitate.js'
import { MESAJ_CONTRACT_GOL, MESAJ_FARA_DATA_FACTURA, MESAJ_AUT_NEVERIFICAT, ZILE_EXPIRARE, ZILE_PREZENTA, PRAG_UTILAJE_ZILE, etichetaAct, randDateVechi } from './dashFila.js'
import {
  citesteSuduri, calculeazaSuduri, construiesteExcelEchipe, numeFisierExcel, textAcoperire, textProcent, textProgres, METODA_IMPLICITA, NOTA_ECHIPA, PRAG_CONTROLATE,
} from './dashSuduri.js'
import CardTichete from './CardTichete.jsx'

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
export const CEAS_FILA_MS = 60000            // ceasul ecranului (zilele prognozei, ploaia, „Date vechi”)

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
// vechimea listei se socotește pe ziua CURENTĂ a ecranului (azi din ceas), nu pe ziua citirii
function CardUtilaje({ r, azi }) {
  return <Card id="utilaje" titlu="🚜 Utilaje" r={r}>{d => { if (!d.total) return <Gol>Nicio listă de utilaje în rapoartele de lucru ale șantierului.</Gol>
    const vz = d.dinData && azi ? (zileRamase(azi, String(d.dinData).slice(0, 10)) ?? d.vechimeZile) : d.vechimeZile
    return (<>
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
      <Cutie n={d.functional} et="bune" cul={G.green} /><Cutie n={d.defect} et="defecte" cul={G.red} /><Cutie n={d.service} et="în service" cul={G.yellow} />
      <Cutie n={d.deep_sleep} et="deep sleep" cul={G.muted} />{d.necunoscut ? <Cutie n={d.necunoscut} et="stare necunoscută" cul={G.yellow} /> : null}
    </div>
    {d.probleme.map((u, i) => <div key={i} style={S.rand}><span style={S.st}>{u.nume}</span><span style={{ ...S.st, color: u.stare === 'defect' ? G.red : G.yellow }}>{STARE_UTILAJ[u.stare]}{u.motiv ? `: ${u.motiv}` : ''}</span></div>)}
    {vz > PRAG_UTILAJE_ZILE
      ? <div data-utilaje-vechi="1" style={{ fontSize: 12, color: G.yellow, marginTop: 8 }}>⚠ Lista e din raportul din {fmtZiScurt(d.dinData)} ({vz} zile în urmă); poate nu mai e la zi.</div>
      : <div style={{ ...S.mic, marginTop: 8 }}>Din raportul de lucru din {fmtZi(d.dinData)} și starea din Logistică.</div>}
  </>) }}</Card>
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

// Secțiune într-un card comun (Aprovizionare): aceeași regulă ca un card — se încarcă / eroarea EI / date vechi marcate (L18)
function Sectiune({ id, titlu, r, children }) {
  const faraSantier = r && !r.ok && r.eroare === 'cod fără șantier legat'
  return (
    <div data-sectiune={id} style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: G.muted, marginBottom: 6 }}>{titlu}</div>
      {!r ? <div style={S.mic}>Se încarcă…</div>
        : faraSantier ? <div style={S.mic}>Proiectul nu are un șantier legat în Execuție.</div>
        : !r.ok ? <div data-card-eroare={id} style={{ fontSize: 13, color: G.yellow }}>⚠ Nu s-a putut citi acum ({r.eroare || 'citire nereușită'}). Apăsați ↻ ca să reîncercați.</div>
        : <>{children(r.date)}{r.vechi && <div style={{ ...S.mic, color: G.yellow, marginTop: 8 }}>⚠ Date vechi: ultima citire a eșuat ({r.eroare}).</div>}</>}
    </div>
  )
}
function CardAprovizionare({ comenzi, cereri, magazie, client, azi }) {
  return (
    <section data-card="aprovizionare" style={{ ...S.card, gridColumn: '1 / -1' }}>
      <div style={S.titlu}>🛒 Aprovizionare</div>
      <Sectiune id="comenzi" titlu="Comenzi către furnizori" r={comenzi}>{d => <ContinutComenzi d={d} client={client} azi={azi} />}</Sectiune>
      <Sectiune id="cereri" titlu="Cereri de pe șantier" r={cereri}>{d => <ContinutCereri d={d} />}</Sectiune>
      <Sectiune id="magazie" titlu="Materiale primite (14 zile)" r={magazie}>{d => <ContinutMagazie d={d} />}</Sectiune>
    </section>
  )
}

function ContinutComenzi({ d, client, azi }) {
  return (<>
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
      <Cutie n={d.sumar.in_aprobare} et="în aprobare" cul={G.yellow} /><Cutie n={d.sumar.emisa} et="comandate, în așteptare" cul={G.blue} />
      <Cutie n={d.sumar.in_tranzit} et="pe drum" cul={G.blue} /><Cutie n={d.sumar.ajunsa} et="ajunse, nerecepționate" cul={G.yellow} />
      <Cutie n={d.sumar.receptionate30} et="recepționate / în stoc (emise în ultimele 30 de zile)" cul={G.green} />
    </div>
    {!d.lista.length ? <Gol>Nicio comandă deschisă către furnizori.</Gol> : d.lista.map(c => (
      <div key={c.id} data-comanda={c.id} style={{ ...S.rand, flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
          <span style={S.st}><b>{c.numar}</b> · {c.furnizor}{c.data ? ` · ${fmtZi(c.data)}` : ''}{c.servicii ? ' · servicii' : ''}</span>
          <span style={{ ...S.st, color: c.intarziata ? G.red : c.livrare ? G.muted : G.yellow, fontWeight: c.livrare ? 400 : 700 }}>{c.stadiu} · {c.intarziata ? `întârziată ${c.zileIntarziere} ${c.zileIntarziere === 1 ? 'zi' : 'zile'} (livrare ${fmtZiScurt(c.livrare)})` : c.livrare ? `livrare estimată ${fmtZi(c.livrare)}` : MESAJ_FARA_TERMEN}</span>
        </div>
        <MaterialeComanda comandaId={c.id} client={client} azi={azi} />
      </div>
    ))}
  </>)
}

// Materialele comandate (reperele comenzii): pliate implicit; se citesc COMPLET (pe pagini) abia când omul le deschide, la fiecare deschidere.
// Un răspuns venit după închidere / altă comandă / demontare nu se aplică (L24); eroarea rămâne aici, cu „Reîncearcă” (L18). Fără prețuri.
const fmtCant = v => fmtNr(v, 3)
function MaterialeComanda({ comandaId, client, azi }) {
  const [st, setSt] = useState({ deschis: false, stare: 'inchis', linii: null, eroare: null })
  const gen = useRef(0)
  useEffect(() => { gen.current++; setSt({ deschis: false, stare: 'inchis', linii: null, eroare: null }); return () => { gen.current++ } }, [comandaId, client])
  const citeste = useCallback(async () => {
    if (!client) return
    const g = ++gen.current
    setSt({ deschis: true, stare: 'incarca', linii: null, eroare: null })
    try {
      const linii = await citesteMaterialeComanda(client, comandaId)
      if (g !== gen.current) return
      setSt({ deschis: true, stare: 'ok', linii, eroare: null })
    } catch (e) {
      if (g !== gen.current) return
      setSt({ deschis: true, stare: 'eroare', linii: null, eroare: e?.code ? `cod ${e.code}` : (e?.message || 'citire nereușită') })
    }
  }, [client, comandaId])
  const comuta = () => { if (st.deschis) { gen.current++; setSt({ deschis: false, stare: 'inchis', linii: null, eroare: null }) } else citeste() }
  const m = st.stare === 'ok' ? materialeComanda(st.linii, comandaId, azi) : null
  return (
    <div data-materiale={comandaId} style={{ minWidth: 0 }}>
      <button type="button" data-deschide-materiale={comandaId} aria-expanded={st.deschis} onClick={comuta} style={{ ...S.btn, padding: '2px 10px', fontSize: 12 }}>{st.deschis ? '▾' : '▸'} Materiale comandate</button>
      {st.stare === 'incarca' && <div style={{ ...S.mic, marginTop: 4 }}>Se citesc materialele…</div>}
      {st.stare === 'eroare' && <div data-materiale-eroare={comandaId} style={{ fontSize: 12, color: G.yellow, marginTop: 4 }}>⚠ Materialele nu s-au putut citi ({st.eroare}). <button type="button" onClick={citeste} style={{ ...S.btn, padding: '1px 8px', fontSize: 12 }}>Reîncearcă</button></div>}
      {m && (!m.lista.length ? <div style={{ ...S.mic, marginTop: 4 }}>Comanda nu are materiale trecute.</div> : (
        <div style={{ marginTop: 4 }}>
          <div style={{ ...S.mic, marginBottom: 2 }}>{m.lista.length} {m.lista.length === 1 ? 'reper' : 'repere'} · {m.complete} {m.complete === 1 ? 'primit complet' : 'primite complet'}{m.faraTermen ? <b style={{ color: G.yellow }}> · {m.faraTermen} {MESAJ_FARA_TERMEN}</b> : ''}</div>
          {m.lista.map(x => (
            <div key={x.id} data-material={x.id} style={{ ...S.rand, fontSize: 12, padding: '4px 0' }}>
              <span style={S.st}>{x.denumire}</span>
              <span style={{ ...S.st, textAlign: 'right' }}>
                <span data-primit={x.id} style={{ color: x.complet ? G.green : x.primit > 0 ? G.yellow : G.muted }}>
                  {x.comandat == null ? 'cantitate necompletată' : x.primit == null ? `comandat ${fmtCant(x.comandat)} ${x.um} · nicio recepție înregistrată` : `primit ${fmtCant(x.primit)} din ${fmtCant(x.comandat)} ${x.um}`}
                </span>
                {' · '}
                {x.faraTermen ? <b data-fara-termen={x.id} style={{ color: G.yellow }}>{MESAJ_FARA_TERMEN}</b>
                  : <span style={{ color: x.depasit ? G.red : G.muted, fontWeight: x.depasit ? 700 : 400 }}>{x.depasit ? `termen depășit (${fmtZi(x.termen)})` : `termen ${fmtZi(x.termen)}`}</span>}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

function ContinutCereri({ d }) {
  return (<>
    <div style={{ ...S.mic, marginBottom: 6 }}>{d.deschise.length} deschise{d.depasite ? ` · ${d.depasite} cu termenul depășit` : ''} · {d.finalizate30} finalizate (cereri din ultimele 30 de zile)</div>
    {!d.deschise.length ? <Gol>Nicio cerere deschisă.</Gol> : d.deschise.map(c => (
      <div key={c.id} data-cerere={c.id} style={S.rand}>
        <span style={S.st}><b>{c.numar}</b>{c.creata ? ` · ${fmtZi(c.creata)}` : ''}</span>
        <span style={{ ...S.st, color: c.depasit ? G.red : G.muted }}>{c.stadiu}{c.depasit ? ` · termen depășit cu ${c.zileDepasire} ${c.zileDepasire === 1 ? 'zi' : 'zile'}` : c.termen ? ` · termen ${fmtZi(c.termen)}` : ''}</span>
      </div>
    ))}
  </>)
}

function CardAlimentari({ r }) {
  return <Card id="alimentari" titlu="⛽ Alimentări azi" r={r}>{d => !d.lista.length ? <Gol>Nicio alimentare înregistrată azi pe acest șantier.</Gol> : (<>
    <div style={{ ...S.cifra, color: G.blue }}>{fmtNr(d.totalLitri, 1)} l</div>
    {d.lista.map(x => <div key={String(x.active_id)} style={S.rand}><span style={S.st}>{x.nume}</span><b>{fmtNr(x.litri, 1)} l</b></div>)}
  </>)}</Card>
}

// Vremea: acum + următoarele 3 zile (după dată), cu ploaia în % și mm și rafalele; dedesubt concluzia (plouă / nu plouă / nu se poate spune)
const CUL_PLOAIE = { ploaie: G.blue, fara: G.green, necunoscut: G.yellow }
const fmtMm = v => `${fmtNr(v, 1)} mm`
function CardVremea({ r, acumMs }) {
  return <Card id="vremea" titlu="🌤 Vremea" r={r}>{m => {
    if (!m) return <Gol>Vremea nu e urmărită pentru acest șantier (bifa „Meteo” din Execuție).</Gol>
    const p = avertizarePloaie(m, new Date(acumMs ?? Date.now()))
    return (<>
      {m.curent && <div style={{ fontSize: 22, fontWeight: 800, overflowWrap: 'anywhere' }}>{iconMeteo(m.curent.icon)} {Math.round(m.curent.temp)}° <span style={{ fontSize: 13, fontWeight: 400, color: G.muted }}>{vremeRo(m.curent.vreme)} · vânt {Math.round(m.curent.vant_kph || 0)} km/h</span></div>}
      {p.zile.map(z => (
        <div key={z.data} data-zi-prognoza={z.data} style={S.rand}>
          <span style={S.st}><b style={{ textTransform: 'capitalize' }}>{z.numeZi}</b> {fmtZi(z.data)}</span>
          {z.lipsa ? <span style={{ ...S.st, color: G.yellow }}>lipsește din prognoză</span> : (
            <span style={{ ...S.st, textAlign: 'right' }}>
              {iconMeteo(z.icon)} {z.min != null ? Math.round(z.min) : '—'}° / {z.max != null ? Math.round(z.max) : '—'}°{z.vreme ? ` · ${vremeRo(z.vreme)}` : ''}
              <br /><span style={{ color: z.ploua ? G.blue : z.ploua == null ? G.yellow : G.muted, fontWeight: z.ploua ? 700 : 400 }}>
                ploaie {z.prob != null ? `${Math.round(z.prob)}%` : '—'} · {z.precip_mm != null ? fmtMm(z.precip_mm) : '— mm'}</span>
              {z.rafale_kph != null && <span style={S.mic}> · rafale {Math.round(z.rafale_kph)} km/h</span>}
            </span>)}
        </div>
      ))}
      {p.mesaj && <div data-ploaie-stare={p.stare} style={{ fontSize: 13, fontWeight: 700, color: CUL_PLOAIE[p.stare] || G.yellow, marginTop: 8 }}>{p.stare === 'fara' ? '✓' : p.stare === 'ploaie' ? '🌧' : '⚠'} {p.mesaj}</div>}
      {p.nota && <div style={{ fontSize: 12, color: G.yellow, marginTop: 4 }}>⚠ {p.nota}</div>}
      <div style={{ ...S.mic, marginTop: 6 }}>Plouă = probabilitate de cel puțin {PRAG_PROB_PLOAIE}% și cel puțin {PRAG_MM_CU_PROB} mm, sau cel puțin {PRAG_MM_SIGUR} mm.</div>
      {/* prognoza nu are oră proprie: doar ziua în care a fost luată; ora (actualizat_la) e a vremii curente */}
      <div data-vreme-surse="1" style={{ ...S.mic, marginTop: 2 }}>Prognoza din {p.dataPrognoza ? fmtZiRo(p.dataPrognoza) : '— (fără dată)'}.{m.curent ? ` Vremea actuală: ${m.actualizat_la ? `actualizată ${fmtMoment(m.actualizat_la)}` : 'fără oră de actualizare'}.` : ''}</div>
      {(m.alerte || []).length > 0 && <div style={{ fontSize: 12, color: G.yellow, marginTop: 6 }}>⚠ {m.alerte.map(a => a.titlu).join(' · ')}</div>}
    </>)
  }}</Card>
}

// Avertizarea de ploaie sus în pagină: DOAR când plouă în următoarele 3 zile (restul stărilor se spun în cardul Vremea)
function AvertizarePloaie({ r, acumMs }) {
  if (!r?.ok || !r.date) return null
  const p = avertizarePloaie(r.date, new Date(acumMs ?? Date.now()))
  if (p.stare !== 'ploaie') return null
  return (
    <div data-avertizare-ploaie="1" style={{ background: '#0E2A47', border: `1px solid ${G.blue}`, borderRadius: 10, padding: '10px 14px', marginBottom: 14, fontSize: 14, fontWeight: 700, color: '#CFE6FF', overflowWrap: 'anywhere' }}>
      🌧 {p.mesaj}
      {p.nota && <div style={{ fontSize: 12, fontWeight: 400, color: G.yellow, marginTop: 4 }}>⚠ {p.nota}</div>}
    </div>
  )
}

function CardRaport({ r, ieri }) {
  return <Card id="raport" titlu={`📋 Raportul de lucru · ${fmtZi(ieri)}`} r={r}>{d => !d ? <Gol>Nu există raport de lucru pentru {fmtZi(ieri)}.</Gol> : (<>
    {[['Lucrări efectuate', d.lucrari_efectuate, G.muted], ['Probleme', d.probleme, G.yellow], ['Plan pentru azi', d.plan_maine, G.blue]].filter(([, t]) => t && String(t).trim()).map(([et, t, cul]) => (
      <div key={et} style={{ marginBottom: 8 }}><div style={{ fontSize: 11, color: cul, textTransform: 'uppercase', letterSpacing: '.06em' }}>{et}</div><div style={{ fontSize: 13, whiteSpace: 'pre-line', ...S.st }}>{t}</div></div>
    ))}
    {!d.lucrari_efectuate && !d.probleme && !d.plan_maine && <Gol>Raportul nu are text completat.</Gol>}
  </>)}</Card>
}

function ContinutMagazie({ d }) {
  return !(d || []).length ? <Gol>Nicio recepție de materiale confirmată în ultimele 14 zile.</Gol> : (<>
    {d.map(x => <div key={x.id} style={S.rand}><span style={S.st}>{fmtZi(x.data_document)} · {x.furnizor || 'furnizor necompletat'}</span><b style={S.st}>{[x.total_m ? `${fmtNr(x.total_m, 1)} m` : null, x.total_bucati ? `${fmtNr(x.total_bucati)} buc` : null].filter(Boolean).join(' · ') || (x.nr_document || '')}</b></div>)}
    {d.maiMulte && <div style={{ ...S.mic, marginTop: 6 }}>Cele mai recente; există și altele.</div>}
  </>)
}

// ---- B. Contract: termenul, actele adiționale active, termenele din fișa Contract (fără valori în lei) ----
const CUL_URG = { depasit: G.red, azi: G.red, urgent: G.red, curand: G.yellow, ok: G.green }
const MAX_TERMENE = 8
function CardContract({ r, ter, onDeschideFila }) {
  const link = onDeschideFila
    ? <button type="button" data-deschide-contract="1" onClick={() => onDeschideFila('contract')} style={{ ...S.btn, marginTop: 8 }}>📜 Deschide fila Contract</button>
    : null
  return <Card id="contract" titlu="📜 Contract" r={r} lat>{d => (<>
    <div style={{ fontSize: 13, marginBottom: 8 }}>
      {ter?.data
        ? <span data-contract-termen="1" style={{ color: CUL_TERMEN[culoareTermen(ter.zile)], fontWeight: 700 }}>Termen de execuție: {fmtZi(String(ter.data).slice(0, 10))}{ter.zile != null ? (ter.zile < 0 ? ` · depășit cu ${-ter.zile} zile` : ` · ${ter.zile} zile rămase`) : ''}</span>
        : <span style={{ color: G.yellow }}>Termenul de execuție nu e completat în fișa proiectului.</span>}
    </div>
    <div style={{ ...S.mic, fontWeight: 700, marginBottom: 2 }}>Acte adiționale active</div>
    {!d.acte.length ? <Gol>Niciun act adițional activ.</Gol> : d.acte.map(a => (
      <div key={a.id} data-act={a.id} style={S.rand}><span style={S.st}><b>{etichetaAct(a.numar)}</b>{a.dataSemnare ? ` · semnat ${fmtZi(a.dataSemnare)}` : ' · data semnării necompletată'}</span>
        <span style={{ ...S.st, color: G.muted }}>{a.prelungireLuni > 0 ? `+${a.prelungireLuni} ${a.prelungireLuni === 1 ? 'lună' : 'luni'}` : 'fără prelungire'}</span></div>
    ))}
    {d.prelungireLuni > 0 && <div style={{ ...S.mic, marginTop: 4 }}>Prelungiri din acte: +{d.prelungireLuni} luni în total (verificați dacă termenul de mai sus le include).</div>}
    <div style={{ ...S.mic, fontWeight: 700, margin: '10px 0 2px' }}>Următoarele termene de notificare / răspuns</div>
    {!d.completat ? <div data-contract-gol="1" style={{ fontSize: 13, color: G.yellow }}>⚠ {MESAJ_CONTRACT_GOL}</div> : (<>
      {d.termene.slice(0, MAX_TERMENE).map(t => (
        <div key={t.id} data-termen-contract={t.id} style={S.rand}>
          <span style={S.st}><b style={{ color: CUL_URG[t.nivel] || G.text }}>{fmtZi(t.termen)}</b> · {t.cod} · {t.titlu}{t.ce ? <span style={S.mic}> — {t.ce}</span> : null}</span>
          <span style={{ ...S.st, color: CUL_URG[t.nivel] || G.muted, fontWeight: t.nivel === 'depasit' ? 700 : 400 }}>{t.text} · {t.stare}</span>
        </div>
      ))}
      {d.termene.length > MAX_TERMENE && <div style={S.mic}>și încă {d.termene.length - MAX_TERMENE} termene (în fila Contract).</div>}
      {!d.termene.length && <Gol>Niciun eveniment deschis cu dată pentru următorul termen în registrul evenimentelor.</Gol>}
      {d.faraData.length > 0 && <div style={{ fontSize: 12, color: G.yellow, marginTop: 4 }}>⚠ {d.faraData.length} {d.faraData.length === 1 ? 'eveniment deschis fără dată' : 'evenimente deschise fără dată'} pentru următorul termen: {d.faraData.map(x => x.cod).join(', ')}.</div>}
      {d.reguli.length > 0 && (<>
        <div style={{ ...S.mic, fontWeight: 700, margin: '10px 0 2px' }}>Termenele din contract (reguli, fără dată)</div>
        {d.reguli.slice(0, 6).map(x => <div key={x.id} style={{ ...S.rand, fontSize: 12 }}><span style={S.st}><b>{x.cod}</b> · {x.titlu}{x.text ? `: ${x.text}` : ''}</span></div>)}
        {d.reguli.length > 6 && <div style={S.mic}>și încă {d.reguli.length - 6} (în fila Contract).</div>}
      </>)}
    </>)}
    {link}
  </>)}</Card>
}

// ---- C. Situații de plată facturate și neîncasate: DOAR owner (cardul nu există pentru ceilalți; citirea nici nu pornește) ----
function CardSituatii({ r }) {
  return <Card id="situatii" titlu="🧾 Situații facturate, neîncasate" r={r}>{d => !d.length ? <Gol>Nicio situație de plată facturată și neîncasată.</Gol> : (<>
    <div style={{ ...S.mic, marginBottom: 6 }}>{d.length} {d.length === 1 ? 'situație facturată și neîncasată' : 'situații facturate și neîncasate'} (fără valori)</div>
    {d.map(s => (
      <div key={s.id} data-situatie={s.id} style={S.rand}>
        <span style={S.st}><b>{s.numar}</b> · luna {s.luna}{s.factura ? ` · factura ${s.factura}` : ''}</span>
        {s.dataFactura
          ? <span style={{ ...S.st, color: s.zile > 60 ? G.red : s.zile > 30 ? G.yellow : G.muted }}>factură din {fmtZi(s.dataFactura)} · {s.zile} {s.zile === 1 ? 'zi' : 'zile'}</span>
          : <span style={{ ...S.st, color: G.yellow }}>{MESAJ_FARA_DATA_FACTURA}</span>}
      </div>
    ))}
  </>)}</Card>
}

// ---- D. Autorizații care expiră (≤ 45 zile) / au expirat, doar la oamenii prezenți pe șantier în ultimele 14 zile ----
function CardAutorizatii({ r }) {
  return <Card id="autorizatii" titlu="🪪 Autorizații de reînnoit" r={r}>{d => d.oameni === 0
    ? <Gol>Nimeni prezent pe șantier în ultimele {ZILE_PREZENTA} zile de pontaj.</Gol>
    : d.neverificat ? <div data-aut-neverificat="1" style={{ fontSize: 13, color: G.yellow }}>⚠ {MESAJ_AUT_NEVERIFICAT}.</div>
    : (<>
      <div style={{ ...S.mic, marginBottom: 6 }}>La cei {d.oameni} oameni prezenți pe șantier în ultimele {ZILE_PREZENTA} zile; expiră în {ZILE_EXPIRARE} de zile sau au expirat.</div>
      {!d.lista.length ? <Gol>Nicio autorizație expirată sau care expiră în {ZILE_EXPIRARE} de zile.</Gol> : (<>
        {d.peTip.map(t => <div key={t.tip} data-aut-tip={t.tip} style={S.rand}><span style={S.st}>{t.tip}</span><span style={S.st}>{t.expirate ? <b style={{ color: G.red }}>{t.expirate} expirate</b> : null}{t.expirate && t.expira ? ' · ' : ''}{t.expira ? <span style={{ color: G.yellow }}>{t.expira} expiră</span> : null}</span></div>)}
        <div style={{ marginTop: 8 }}>
          {d.lista.map(x => (
            <div key={x.id} data-aut={x.id} style={{ ...S.rand, fontSize: 12 }}>
              <span style={S.st}>{x.nume} · {x.tip}</span>
              <span style={{ ...S.st, color: x.expirata ? G.red : G.yellow }}>{x.expirata ? `expirată din ${fmtZi(x.expirare)}` : `expiră ${fmtZi(x.expirare)} (în ${x.zile} ${x.zile === 1 ? 'zi' : 'zile'})`}</span>
            </div>
          ))}
        </div>
      </>)}
      {d.faraData > 0 && <div style={{ fontSize: 12, color: G.yellow, marginTop: 6 }}>⚠ {d.faraData} {d.faraData === 1 ? 'autorizație fără dată' : 'autorizații fără dată'} de expirare în HR (valabilitatea nu se poate verifica).</div>}
    </>)}</Card>
}

// ---- A. Suduri și respingeri (la cerere): pe lucrare, pe tronson, pe echipă (poanson) + export Excel. NU pe televizor. ----
const MAX_CODURI = 40
// „1 sudură”, „5 suduri”, „20 de suduri” (româna cere „de” de la 20 în sus și la sutele rotunde) — doar înaintea unui SUBSTANTIV
const pl = (n, sing, plural) => (n === 1 ? `1 ${sing}` : `${n}${n >= 20 && (n % 100 === 0 || n % 100 >= 20) ? ' de' : ''} ${plural}`)
// înaintea unui participiu / adjectiv („45 făcute”, „45 controlate”) NU se pune „de”
const plAdj = (n, sing, plural) => `${n} ${n === 1 ? sing : plural}`
const listaCoduri = c => (c.length > MAX_CODURI ? `${c.slice(0, MAX_CODURI).join(', ')} și încă ${c.length - MAX_CODURI}` : c.join(', '))
const ziAzi = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
function descarca(octeti, nume) {
  if (typeof URL === 'undefined' || !URL.createObjectURL || typeof document === 'undefined') return false
  const url = URL.createObjectURL(new Blob([octeti], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a'); a.href = url; a.download = nume; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  return true
}
function CardSuduri({ proiect, client }) {
  const pid = proiect?.id ?? null
  const [st, setSt] = useState({ pentru: null, stare: 'inactiv', raw: null, eroare: null, la: null })
  const [metoda, setMetoda] = useState(METODA_IMPLICITA)
  const [mesajExport, setMesajExport] = useState(null)
  const [progres, setProgres] = useState(null)
  const gen = useRef(0)
  // alt proiect / demontare: o citire în drum nu se mai aplică (L24)
  useEffect(() => { gen.current++; setSt({ pentru: pid, stare: 'inactiv', raw: null, eroare: null, la: null }); setMetoda(METODA_IMPLICITA); setMesajExport(null); setProgres(null); return () => { gen.current++ } }, [pid, client])
  const calculeaza = useCallback(async () => {
    if (pid == null || !client) return
    const g = ++gen.current
    setSt(s => ({ ...s, pentru: pid, stare: 'incarca', eroare: null })); setMesajExport(null); setProgres(null)
    try {
      const raw = await citesteSuduri(client, proiect, { onProgres: p => { if (g === gen.current) setProgres(p) } })
      if (g !== gen.current) return
      setSt({ pentru: pid, stare: 'ok', raw, eroare: null, la: Date.now() })
    } catch (e) {
      if (g !== gen.current) return
      setSt({ pentru: pid, stare: 'eroare', raw: null, eroare: e?.message || (e?.code ? `cod ${e.code}` : 'citire nereușită'), la: null })
    }
  }, [pid, client, proiect])
  const rez = useMemo(() => (st.stare === 'ok' && st.pentru === pid && st.raw ? calculeazaSuduri(st.raw, metoda) : null), [st, pid, metoda])
  const exporta = async () => {
    if (!rez) return
    try {
      const azi = ziAzi()
      const octeti = await construiesteExcelEchipe(rez, { codProiect: proiect?.cod_intern, azi })
      setMesajExport(descarca(octeti, numeFisierExcel(proiect?.cod_intern, azi)) ? null : 'Descărcarea nu e posibilă în acest browser.')
    } catch (e) { setMesajExport(`Exportul nu s-a putut face (${e?.message || 'eroare'}).`) }
  }
  const metode = rez ? [...new Set([METODA_IMPLICITA, ...rez.metode])] : [METODA_IMPLICITA]
  const L = rez?.lucrare
  const ndtOk = rez?.ndtStare === 'ok'
  return (
    <section data-card="suduri" style={{ ...S.card, gridColumn: '1 / -1' }}>
      <div style={{ ...S.titlu, flexWrap: 'wrap' }}>🔥 Suduri și respingeri
        {st.stare === 'ok' && <span style={{ ...S.mic, fontWeight: 400 }}>· calculat la {ora(st.la)}</span>}
      </div>
      {st.stare === 'inactiv' && (<>
        <div style={{ ...S.mic, marginBottom: 8 }}>Se calculează la cerere: citește toate sudurile lucrării și buletinele de control confirmate (poate dura câteva secunde).</div>
        <button type="button" data-calculeaza-suduri="1" onClick={calculeaza} style={S.btn}>Calculează</button>
      </>)}
      {st.stare === 'incarca' && <div data-progres-suduri="1" style={S.mic}>Se citesc sudurile și buletinele…{progres ? ` ${textProgres(progres)}` : ''}</div>}
      {st.stare === 'eroare' && (<>
        <div data-card-eroare="suduri" style={{ fontSize: 13, color: G.yellow, marginBottom: 8 }}>⚠ Nu s-a putut calcula ({st.eroare}).</div>
        <button type="button" onClick={calculeaza} style={S.btn}>Reîncearcă</button>
      </>)}
      {rez && (<>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
          <span style={S.mic}>Metoda de control:</span>
          {metode.map(m => <button key={m} type="button" data-metoda={m} onClick={() => setMetoda(m)} style={{ ...S.btn, padding: '3px 10px', fontSize: 12, ...(m === rez.metoda ? { borderColor: G.blue, color: G.blue } : null) }}>{m}</button>)}
          <span style={{ flex: '1 1 auto' }} />
          <button type="button" onClick={calculeaza} style={{ ...S.btn, padding: '3px 10px', fontSize: 12 }}>↻ Recalculează</button>
        </div>
        {!ndtOk && <div data-ndt-neverificat="1" style={{ fontSize: 13, color: G.yellow, marginBottom: 8 }}>⚠ Controlul NDT: neverificat ({rez.ndtMesaj || 'arhiva NDT necitită'}). Mai jos apar doar sudurile înregistrate.</div>}
        <div data-suduri-lucrare="1" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          <Cutie n={L.inregistrate} et="suduri înregistrate" cul={G.text} />
          {ndtOk && (<>
            <Cutie n={L.controlate} et={`controlate ${rez.metoda}`} cul={G.blue} />
            <Cutie n={L.respinsePrim} et="respinse la primul control" cul={G.orange} />
            <Cutie n={L.refacuteAcceptate} et="refăcute și acceptate" cul={G.green} />
            <Cutie n={L.nerezolvate.length} et="încă nerezolvate" cul={G.red} />
            {L.deVerificat.length > 0 && <Cutie n={L.deVerificat.length} et="de verificat în arhivă" cul={G.yellow} />}
            {L.primNeclar.length > 0 && <Cutie n={L.primNeclar.length} et="primul control neclar" cul={G.yellow} />}
          </>)}
        </div>
        {ndtOk && L.nerezolvate.length > 0 && <div data-nerezolvate="1" style={{ fontSize: 13, color: G.red, marginBottom: 6, ...S.st }}>Nerezolvate: {listaCoduri(L.nerezolvate)}</div>}
        {ndtOk && L.deVerificat.length > 0 && <div style={{ fontSize: 12, color: G.yellow, marginBottom: 6, ...S.st }}>Rezultate care nu se pot ordona (de verificat în arhiva NDT): {listaCoduri(L.deVerificat)}</div>}
        {ndtOk && L.primNeclar.length > 0 && <div data-prim-neclar="1" style={{ fontSize: 12, color: G.yellow, marginBottom: 6, ...S.st }}>Primul control neclar (acceptat și respins la aceeași inspecție; nu se numără nici ca respinse, nici ca acceptate): {listaCoduri(L.primNeclar)}</div>}
        {ndtOk && <div style={{ ...S.mic, marginBottom: 8 }}>
          {[L.faraInregistrare ? `${pl(L.faraInregistrare, 'sudură controlată nu este înregistrată', 'suduri controlate nu sunt înregistrate')} în Izometrie.` : null,
            L.tronsonNecunoscut ? `${pl(L.tronsonNecunoscut, 'sudură controlată este pe un tronson care nu există', 'suduri controlate sunt pe tronsoane care nu există')} în Execuție.` : null,
            L.eliminate ? `${pl(L.eliminate, 'sudură respinsă este eliminată', 'suduri respinse sunt eliminate')} prin tăiere (nu se numără nerezolvate).` : null,
            L.faraCheie ? `${pl(L.faraCheie, 'sudură înregistrată nu se poate lega', 'suduri înregistrate nu se pot lega')} de buletine (tronson fără număr în cod).` : null,
            'Doar buletine confirmate; nerezolvată = respinsă fără un rezultat „acceptat” ulterior, pe aceeași sudură și aceeași metodă.'].filter(Boolean).join(' ')}
        </div>}
        {rez.avertismente.map((a, i) => <div key={i} style={{ fontSize: 12, color: G.yellow, marginBottom: 4 }}>⚠ {a}</div>)}

        <div style={{ fontSize: 13, fontWeight: 700, margin: '10px 0 4px' }}>Pe tronson</div>
        {rez.tronsoane.map(t => (
          <div key={t.id} data-suduri-tronson={t.id} style={S.rand}>
            <span style={S.st}><b>{t.cod}</b> · {plAdj(t.inregistrate, 'înregistrată', 'înregistrate')}</span>
            <span style={{ ...S.st, color: G.muted }}>{!t.ndt ? (!ndtOk ? '—' : t.numarComun ? 'număr comun cu alt tronson: controlul e la „neatribuibile”' : 'codul tronsonului nu are număr')
              : <>{plAdj(t.ndt.controlate, 'controlată', 'controlate')}
                {t.ndt.faraInregistrare > 0 && <span data-neinregistrate={t.ndt.faraInregistrare} style={{ color: G.yellow }}> (din care {plAdj(t.ndt.faraInregistrare, 'neînregistrată', 'neînregistrate')} în Izometrie)</span>}
                {' · '}{plAdj(t.ndt.respinsePrim, 'respinsă', 'respinse')} la primul control · {plAdj(t.ndt.refacuteAcceptate, 'refăcută', 'refăcute')}
                {t.ndt.nerezolvate.length ? <b style={{ color: G.red }}> · nerezolvate: {listaCoduri(t.ndt.nerezolvate)}</b> : ' · 0 nerezolvate'}
                {(t.ndt.deVerificat.length + t.ndt.primNeclar.length) > 0 && <span style={{ color: G.yellow }}> · de verificat: {listaCoduri([...new Set([...t.ndt.deVerificat, ...t.ndt.primNeclar])])}</span>}</>}</span>
          </div>
        ))}
        {rez.tronsoaneNeatribuibile?.controlate > 0 && (() => {
          const n = rez.tronsoaneNeatribuibile
          return <div data-suduri-tronson="neatribuibile" style={{ ...S.rand, color: G.muted }}>
            <span style={S.st}><b>neatribuibile</b> · {[n.motive.tronsonNecunoscut ? `${n.motive.tronsonNecunoscut} pe tronsoane care nu există în Execuție` : null, n.motive.numarComun ? `${n.motive.numarComun} pe tronsoane cu număr comun` : null].filter(Boolean).join(', ')}</span>
            <span style={S.st}>{plAdj(n.controlate, 'controlată', 'controlate')} · {plAdj(n.respinsePrim, 'respinsă', 'respinse')} la primul control · {plAdj(n.refacuteAcceptate, 'refăcută', 'refăcute')} · {plAdj(n.nerezolvate.length, 'nerezolvată', 'nerezolvate')}{n.nerezolvate.length ? `: ${listaCoduri(n.nerezolvate)}` : ''}</span>
          </div>
        })()}

        <div style={{ fontSize: 13, fontWeight: 700, margin: '14px 0 4px' }}>Pe echipă (poanson)</div>
        <div data-acoperire="1" style={{ fontSize: 13, fontWeight: 700, color: rez.acoperire.total && rez.acoperire.cuSudor < rez.acoperire.total ? G.yellow : G.text }}>{textAcoperire(rez.acoperire)}</div>
        <div style={{ ...S.mic, marginBottom: 6 }}>{NOTA_ECHIPA} Procentul de respingere se calculează din sudurile controlate, doar de la {PRAG_CONTROLATE} în sus.
          {rez.acoperire.dinCtc ? ` Echipa vine din CTC la ${rez.acoperire.dinCtc} suduri, din Izometrie la ${rez.acoperire.dinIzo}.` : ''}</div>
        {[...rez.echipe, rez.faraSudor, ...(rez.neatribuibile?.controlate > 0 ? [rez.neatribuibile] : [])].map(e => (
          <div key={e.echipa} data-echipa={e.echipa} style={{ ...S.rand, ...(e === rez.faraSudor || e === rez.neatribuibile ? { color: G.muted } : null) }}>
            <span style={S.st}><b>{e.echipa}</b>{e === rez.neatribuibile ? <span style={S.mic}> · {[e.motive.neinregistrate ? `${e.motive.neinregistrate} neînregistrate în Izometrie` : null, e.motive.cheieComuna ? `${e.motive.cheieComuna} cu cod comun mai multor suduri` : null].filter(Boolean).join(', ')}</span> : null}</span>
            <span style={S.st}>{e.facute != null ? plAdj(e.facute, 'făcută', 'făcute') : ''}{e.controlate != null ? `${e.facute != null ? ' · ' : ''}${plAdj(e.controlate, 'controlată', 'controlate')} · ${plAdj(e.respinse, 'respinsă', 'respinse')} · ` : ''}
              {e.controlate == null || e === rez.neatribuibile ? '' : e.procent != null ? <b style={{ color: e.procent >= 10 ? G.red : e.procent >= 5 ? G.yellow : G.green }}>{fmtNr(e.procent, 1)}%</b>
                : e.interval ? <b data-procent-interval="1" style={{ color: G.yellow }}>{textProcent(e)}</b> : <span style={S.mic}>prea puține pentru procent</span>}
              {e.nerezolvate ? <b style={{ color: G.red }}> · {plAdj(e.nerezolvate, 'nerezolvată', 'nerezolvate')}</b> : ''}
              {e.deVerificat ? <b data-de-verificat={e.deVerificat} style={{ color: G.yellow }}> · {e.deVerificat} de verificat</b> : ''}</span>
          </div>
        ))}
        {rez.neatribuibile?.controlate > 0 && <div style={{ ...S.mic, marginTop: 4 }}>„Neatribuibile” = suduri controlate care nu se pot lega de o singură sudură înregistrată, deci nici de o echipă; se numără o singură dată, pe lucrare.</div>}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
          <button type="button" data-export-suduri="1" onClick={exporta} style={S.btn}>⬇ Excel pe echipe</button>
          {mesajExport && <span style={{ fontSize: 12, color: G.yellow }}>{mesajExport}</span>}
        </div>
      </>)}
    </section>
  )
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

export default function DashboardLucrare({ proiect, client, isOwner = false, onDeschideFila = null, reimprospatareMs = REIMPROSPATARE_FILA_MS, timeoutMs = TIMEOUT_FILA_MS, ceasMs = CEAS_FILA_MS }) {
  const esteOwner = isOwner === true
  const proiectId = proiect?.id ?? null
  const proiectRef = useRef(proiect)
  proiectRef.current = proiect
  const [date, setDate] = useState(null)              // { pentru: proiectId, d }
  const [stare, setStare] = useState({ incarca: false, eroare: null, la: null })
  const gen = useRef(0)
  const incarcaRef = useRef(null)
  const poateTv = useAccesTv(client, isOwner)
  // ceasul CURENT (tick la ceasMs, implicit 1 minut, oprit la demontare): zilele prognozei, avertizarea de ploaie și rândul „Date vechi”
  // se socotesc pe el, nu pe ora ultimei citiri — o citire blocată nu înghețează „fără ploaie” peste miezul nopții
  const [acumCeas, setAcumCeas] = useState(() => Date.now())
  useEffect(() => { setAcumCeas(Date.now()); const t = setInterval(() => setAcumCeas(Date.now()), ceasMs); return () => clearInterval(t) }, [ceasMs])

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
        // fila: + contract, autorizații; situațiile DOAR pentru owner (pentru ceilalți citirea nu pornește)
        const d = await citesteTot(client, p, new Date(), { fila: true, isOwner: esteOwner })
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
  }, [proiectId, client, reimprospatareMs, timeoutMs, esteOwner])

  const reincarca = useCallback(() => { incarcaRef.current?.() }, [])

  if (proiectId == null) return <div style={{ ...S.pagina, ...S.mic }}>Se încarcă proiectul…</div>
  const d = date?.pentru === proiectId ? date.d : null
  const ter = d?.termen
  const vechi = d ? randDateVechi(d, acumCeas) : null
  const aziCeas = ziBucuresti(new Date(acumCeas))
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
      {vechi && <div data-date-vechi="1" style={{ fontSize: 13, color: G.yellow, background: '#2A2108', border: `1px solid ${G.yellow}55`, borderRadius: 8, padding: '6px 12px', marginBottom: 10, overflowWrap: 'anywhere' }}>⚠ {vechi.text}</div>}
      <AvertizarePloaie r={d?.meteo} acumMs={acumCeas} />
      <div style={S.grila}>
        {/* tichetele de șantier (urgențe): citire și scriere prin RPC-urile lor; ascuns până la instalarea migrării 20270401a */}
        <CardTichete proiect={proiect} client={client} />
        <CardContract r={d?.contract} ter={ter} onDeschideFila={onDeschideFila} />
        {esteOwner && <CardSituatii r={d?.situatii} />}
        <CardOameni r={d?.oameni} />
        <CardAutorizatii r={d?.autorizatii} />
        <CardUtilaje r={d?.utilaje} azi={aziCeas} />
        <CardAlerte r={d?.alerte} />
        <CardProgres r={d?.tronsoane} />
        <CardSuduri proiect={proiect} client={client} />
        <CardAprovizionare comenzi={d?.comenzi} cereri={d?.cereri} magazie={d?.magazie} client={client} azi={aziCeas} />
        <CardVremea r={d?.meteo} acumMs={acumCeas} />
        <CardRaport r={d?.raport} ieri={d?.ieri} />
        <CardAlimentari r={d?.alimentari} />
      </div>
    </div>
  )
}
