// ════════════════════════════════════════════════════════════════
// TvSantier.jsx — Dashboard TV în containerul de șantier (MVP, DOAR citire)
// Ruta: /tv/:proiect (id din Execuție), opțional ?interval=25 (secunde pe slide, 10–120).
// Bară fixă sus (proiect, termen, oameni azi, vremea acum, alerte, data + ceas), dedesubt slide-uri
// care se rotesc singure; după un ciclu complet vin ecranele urgente (ITP / RCA expirat, meteo roșu), grupate, cel mult 3 (tvAlerte.js).
// Datele se reîmprospătează la 2 minute; la cădere de rețea rămân ultimele date, marcate „vechi”.
// Sub bară: banda albastră de ploaie pe următoarele 3 zile (tvVreme.js), DOAR când plouă; materialele comenzilor și rândul „date vechi” NU sunt pe televizor.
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
import { citesteProiect, citesteTot, combinaCuVechi, slideuriPicate, mesajOameniZero } from './tvDate.js'
import { TRONSOANE_PE_TV, textSuduri, textLungime } from './tvProgres.js'
import { fmtZiScurt } from './tvComenzi.js'
import { avertizarePloaie, fmtZiRo } from './tvVreme.js'
import { URGENTE_PE_TV, textUrgentaTv } from './tichete.js'
import { ziBucuresti } from '../adminAlerte.js'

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
  if (!d.total) return <Gol>{mesajOameniZero(d)}</Gol>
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

// Zilele vin din același helper ca fila și banda de ploaie (avertizarePloaie): următoarele 3 zile DUPĂ DATĂ, pe ceasul curent al ecranului
// (nu poziția 1–3 din listă); cifră lipsă = „—”, niciodată 0%; sub zile concluzia (plouă / nu plouă / nu se poate spune).
const CUL_PLOAIE_TV = { ploaie: G.blue, fara: G.green, necunoscut: G.yellow }
function SlideVremea({ r, acumMs }) {
  if (!r?.ok) return <Eroare r={r} />
  const m = r.date
  if (!m?.curent) return <Gol>Vremea nu e urmărită pentru acest șantier (bifa „Meteo” din Execuție).</Gol>
  const c = m.curent
  const p = avertizarePloaie(m, new Date(Number.isFinite(acumMs) ? acumMs : Date.now()))
  const cell = { flex: 1, background: G.card, borderRadius: '1.4vh', padding: '2.4vh 1.6vw', textAlign: 'center' }
  const grade = v => (v != null ? `${Math.round(v)}°` : '—')
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '3vh', flex: 1 }}>
      <div style={{ display: 'flex', gap: '2vw' }}>
        <div style={{ ...cell, flex: 1.4 }}>
          <div style={{ fontSize: '4vh', ...S.muted }}>Acum</div>
          <div style={{ fontSize: '13vh', fontWeight: 900, lineHeight: 1.1 }}>{iconMeteo(c.icon)} {Math.round(c.temp)}°</div>
          <div style={{ fontSize: '3.6vh' }}>{vremeRo(c.vreme)} · vânt {Math.round(c.vant_kph || 0)} km/h{c.rafale_kph >= 40 ? ` (rafale ${Math.round(c.rafale_kph)})` : ''}</div>
        </div>
        {p.zile.map(d => (
          <div key={d.data} data-tv-zi={d.data} style={cell}>
            <div style={{ fontSize: '3.6vh', ...S.muted, textTransform: 'capitalize' }}>{d.numeZi}</div>
            {d.lipsa ? <div style={{ fontSize: '3.6vh', color: G.yellow, marginTop: '3vh' }}>lipsește din prognoză</div> : (<>
              <div style={{ fontSize: '9vh' }}>{iconMeteo(d.icon)}</div>
              <div style={{ fontSize: '4.4vh', fontWeight: 800 }}>{grade(d.min)} / {grade(d.max)}</div>
              <div data-tv-ploaie-zi={d.data} style={{ fontSize: '3vh', color: d.ploua ? G.blue : d.ploua == null ? G.yellow : G.muted, fontWeight: d.ploua ? 800 : 400 }}>
                ploaie {d.prob != null ? `${Math.round(d.prob)}%` : '—'}
              </div>
            </>)}
          </div>
        ))}
      </div>
      {p.mesaj && <div data-tv-ploaie-stare={p.stare} style={{ fontSize: '3vh', fontWeight: 700, color: CUL_PLOAIE_TV[p.stare] || G.yellow }}>{p.mesaj}{p.nota ? ` ${p.nota}` : ''}</div>}
      {(m.alerte || []).length > 0 && <div style={{ ...S.text, color: G.yellow }}>⚠ {m.alerte.map(a => a.titlu).join(' · ')}</div>}
      {/* prognoza nu are oră proprie (doar ziua în care a fost luată); ora e a vremii curente */}
      <div data-tv-vreme-surse="1" style={{ fontSize: '2vh', color: G.dim }}>Vremea acum: actualizată la {m.actualizat_la ? ora(m.actualizat_la) : '—'} · prognoza din {p.dataPrognoza ? fmtZiRo(p.dataPrognoza) : '—'}</div>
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
      {d.vechimeZile > 3
        ? <div data-utilaje-vechi="1" style={{ fontSize: '2.4vh', color: G.yellow }}>⚠ Lista e din raportul din {fmtZiScurt(d.dinData)} ({d.vechimeZile} zile în urmă); poate nu mai e la zi.</div>
        : <div style={{ fontSize: '2vh', color: G.dim }}>Din raportul de lucru din {fmtZi(d.dinData)} și starea din Logistică.</div>}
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
  const L = textLungime(d.km), Su = textSuduri(d.suduri)
  // pe TV: primele câteva tronsoane nefinalizate + „încă N”; toate sunt în fila „Dashboard” din Execuție
  const deArata = d.tronsoane.filter(t => t.status !== 'finalizat')
  const rest = deArata.length - TRONSOANE_PE_TV
  const linie = (et, x, cul) => (
    <div><div style={{ ...S.rand, borderBottom: 'none' }}><span>{et}</span><b data-progres={et}>{x.valoare} <span style={{ ...S.muted, fontWeight: 400, fontSize: '3vh' }}>{x.detaliu}</span></b></div>{x.pct != null && <Bara pct={x.pct} cul={cul} />}</div>
  )
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2.2vh' }}>
      {linie('Lungime finalizată', L, G.green)}
      {linie('Suduri', Su, G.blue)}
      {deArata.slice(0, TRONSOANE_PE_TV).map(t => <div key={t.id} style={S.rand}><span>{t.cod}</span><span style={S.muted}>{t.text}{t.pct != null ? ` · ${t.pct}% din plan` : ''}</span></div>)}
      {rest > 0 && <div data-mai-multe="tronsoane" style={{ fontSize: '2.2vh', color: G.dim }}>și încă {rest} tronsoane nefinalizate</div>}
    </div>
  )
}

function SlideComenzi({ r }) {
  if (!r?.ok) return <Eroare r={r} />
  const d = r.date, s = d.sumar
  const box = (n, et, cul) => <div style={{ flex: 1, textAlign: 'center', background: G.card, borderRadius: '1.4vh', padding: '1.4vh 0.6vw' }}><div style={{ fontSize: '7vh', fontWeight: 900, color: n ? cul : G.dim }}>{n}</div><div style={{ fontSize: '2.4vh', ...S.muted }}>{et}</div></div>
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2vh' }}>
      <div style={{ display: 'flex', gap: '1.2vw' }}>
        {box(s.in_aprobare, 'în aprobare', G.yellow)}{box(s.emisa, 'comandate, în așteptare', G.blue)}{box(s.in_tranzit, 'pe drum', G.blue)}
        {box(s.ajunsa, 'ajunse, nerecepționate', G.yellow)}{box(s.receptionate30, 'recepționate / în stoc (emise în ultimele 30 de zile)', G.green)}
      </div>
      {!d.lista.length ? <Gol>Nicio comandă deschisă către furnizori.</Gol> : d.lista.slice(0, 5).map(c => (
        <div key={c.id} style={{ ...S.rand, fontSize: '3.2vh' }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.numar} · {c.furnizor}{c.data ? ` · ${fmtZiScurt(c.data)}` : ''}</span>
          <span style={{ whiteSpace: 'nowrap', color: c.intarziata ? G.red : G.muted }}>{c.stadiu} · {c.intarziata ? `întârziată ${c.zileIntarziere} z` : c.livrare ? `livrare ${fmtZiScurt(c.livrare)}` : 'fără termen de livrare'}</span>
        </div>
      ))}
      {d.lista.length > 5 && <div data-mai-multe="comenzi" style={{ fontSize: '2.2vh', color: G.dim }}>și încă {d.lista.length - 5} comenzi deschise</div>}
    </div>
  )
}

function SlideCereri({ r }) {
  if (!r?.ok) return <Eroare r={r} />
  const d = r.date
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.6vh' }}>
      <div style={{ ...S.text, ...S.muted }}>{d.deschise.length} deschise{d.depasite ? ` · ${d.depasite} cu termenul depășit` : ''} · {d.finalizate30} finalizate (cereri din ultimele 30 de zile)</div>
      {!d.deschise.length ? <Gol>Nicio cerere deschisă.</Gol> : d.deschise.slice(0, MAX_RANDURI).map(c => (
        <div key={c.id} style={S.rand}>
          <span>{c.numar}{c.creata ? ` · ${fmtZiScurt(c.creata)}` : ''}</span>
          <span style={{ whiteSpace: 'nowrap', color: c.depasit ? G.red : G.muted }}>{c.stadiu}{c.depasit ? ` · termen depășit cu ${c.zileDepasire} z` : c.termen ? ` · termen ${fmtZiScurt(c.termen)}` : ''}</span>
        </div>
      ))}
      {d.deschise.length > MAX_RANDURI && <div data-mai-multe="cereri" style={{ fontSize: '2.2vh', color: G.dim }}>și încă {d.deschise.length - MAX_RANDURI} cereri deschise</div>}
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

// Slide-ul „Alerte”: TOATE alertele, grupate pe tip, cu numărul de utilaje (nu câte un rând pe alertă)
function SlideAlerte({ r }) {
  if (!r?.ok) return <Eroare r={r} />
  const g = r.date?.grupuri || []
  if (!g.length) return <div style={{ ...S.text, color: G.green, fontSize: '6vh' }}>✓ Nicio alertă deschisă.</div>
  const cul = p => p === 'critical' ? G.red : p === 'week' ? G.yellow : G.muted
  return (
    <div>
      {g.slice(0, MAX_RANDURI).map(a => (
        <div key={a.cheie} data-grup-alerta={a.cheie} style={S.rand}>
          <span style={{ display: 'flex', gap: '1vw', minWidth: 0 }}><span style={{ color: cul(a.prioritate) }}>●</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.titlu}</span></span>
          <b style={{ whiteSpace: 'nowrap' }}>{a.nr}</b>
        </div>
      ))}
      {g.length > MAX_RANDURI && <div style={{ ...S.text, ...S.muted, marginTop: '1vh' }}>+ încă {g.length - MAX_RANDURI} tipuri de alerte</div>}
    </div>
  )
}

// Tichetele de șantier URGENTE, deschise: numărul + tipul, tronsonul și termenul fiecăreia. Titlul / descrierea (text scris de om, poate
// conține nume) și responsabilii NU apar pe televizor (review #1569 r1). Termenul „azi / mâine” e pe ziua României a ecranului.
function SlideTichete({ r, acumMs }) {
  if (!r?.ok) return <Eroare r={r} />
  const d = r.date
  if (!d.nr) return <div style={{ ...S.text, color: G.green, fontSize: '6vh' }}>✓ Nicio urgență de șantier deschisă.</div>
  const lista = Array.isArray(d.urgente) ? d.urgente : []
  const azi = ziBucuresti(new Date(Number.isFinite(acumMs) ? acumMs : Date.now()))
  const rest = d.nr - Math.min(lista.length, URGENTE_PE_TV)
  return (
    <div style={{ display: 'flex', gap: '5vw', alignItems: 'center', flex: 1 }}>
      <div style={{ textAlign: 'center' }}><div data-tichete-nr="1" style={{ ...S.cifraUriasa, color: G.red }}>{d.nr}</div><div style={{ ...S.text, ...S.muted }}>{d.nr === 1 ? 'urgență deschisă' : 'urgențe deschise'}</div></div>
      <div style={{ flex: 1, minWidth: 0 }}>
        {lista.slice(0, URGENTE_PE_TV).map((u, i) => <div key={i} data-tichet-tv="1" style={S.rand}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{textUrgentaTv(u, azi)}</span></div>)}
        {rest > 0 && <div data-mai-multe="tichete" style={{ fontSize: '2.2vh', color: G.dim, marginTop: '1vh' }}>și încă {rest} (în fila Dashboard din Execuție)</div>}
      </div>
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
      <div style={{ fontSize: '4vh', letterSpacing: '0.2em', color: '#FFD7D5' }}>⚠ URGENT{total > 1 ? ` ${index + 1} / ${total}` : ''}</div>
      <div data-ecran-urgent={a.id} style={{ fontSize: '8vh', fontWeight: 900, lineHeight: 1.15, color: '#FFFFFF' }}>{a.titlu}</div>
      {(a.elemente || []).length > 0 && <div style={{ fontSize: '4.4vh', color: '#FFD7D5', maxWidth: '85vw', lineHeight: 1.35 }}>{a.elemente.join(' · ')}{a.rest > 0 ? ` · și încă ${a.rest}` : ''}</div>}
      <div style={{ fontSize: '2.4vh', color: '#FFB3AE' }}>Dispare de pe ecran după ce se rezolvă în ERP.</div>
    </div>
  )
}

// Slide-urile cerute de spec care nu au încă sursă în ERP (sau nu sunt legate de șantier)
// (comenzile către furnizori și cererile de pe șantier au devenit slide-uri reale pe 31.12.2026)
const IN_CURAND = [
  'Echipamente din magazie împrumutate (pe șantier)',
  'Jurnale de șantier și situații de lucrări (termene)',
  'Consum de motorină față de normă',
]

// acumMs = ceasul CURENT al ecranului (zilele din slide-ul Vremea se aleg pe el, nu pe ora citirii)
export function construiesteSlideuri(date, acumMs) {
  const s = [
    { id: 'oameni', titlu: '👷 Oameni pe șantier azi', render: () => <SlideOameni r={date.oameni} />, r: date.oameni },
    { id: 'alimentari', titlu: '⛽ Alimentări azi', render: () => <SlideAlimentari r={date.alimentari} />, r: date.alimentari },
    { id: 'vremea', titlu: '🌤 Vremea', render: () => <SlideVremea r={date.meteo} acumMs={acumMs} />, r: date.meteo },
    { id: 'raport', titlu: `📋 Raportul de lucru · ${fmtZi(date.ieri)}`, render: () => <SlideRaport r={date.raport} ieri={date.ieri} />, r: date.raport },
    { id: 'utilaje', titlu: '🚜 Utilaje', render: () => <SlideUtilaje r={date.utilaje} />, r: date.utilaje },
    { id: 'tronsoane', titlu: '📏 Progres pe tronsoane', render: () => <SlideTronsoane r={date.tronsoane} />, r: date.tronsoane },
    { id: 'comenzi', titlu: '🛒 Comenzi către furnizori', render: () => <SlideComenzi r={date.comenzi} />, r: date.comenzi },
    { id: 'cereri', titlu: '📝 Cereri de pe șantier', render: () => <SlideCereri r={date.cereri} />, r: date.cereri },
    { id: 'magazie', titlu: '📦 Magazia șantierului · materiale primite', render: () => <SlideMagazie r={date.magazie} />, r: date.magazie },
    { id: 'alerte', titlu: '🔔 Alerte', render: () => <SlideAlerte r={date.alerte} />, r: date.alerte },
    // tichetele: slide-ul apare doar după instalarea migrării (tabel lipsă = ascuns); o citire picată se arată ca eroare, nu ca „0”
    ...(date.tichete && (!date.tichete.ok || date.tichete.date?.instalat)
      ? [{ id: 'tichete', titlu: '🚧 Urgențe de șantier', render: () => <SlideTichete r={date.tichete} acumMs={acumMs} />, r: date.tichete }] : []),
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

  const slideuri = useMemo(() => date ? construiesteSlideuri(date, acumMs) : [], [date, acumMs])
  // ecranele urgente (grupate, cel mult 3) — doar din alerte citite ACUM (alertele nu se păstrează „vechi”)
  const alerteRosii = useMemo(() => alerteCareIntrerup(date?.alerte?.ok ? date.alerte.date.urgente : []), [date])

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
  const nrUrgente = curent(date.alerte) ? date.alerte.date.nrUrgente : null
  const nrAlerte = curent(date.alerte) ? date.alerte.date.nrTotal : null
  // ploaia: din ultimul rând de vreme citit (vechimea prognozei o judecă avertizarePloaie, pe ceasul de acum)
  const pl = date.meteo?.ok && date.meteo.date ? avertizarePloaie(date.meteo.date, new Date(acumMs)) : null
  const ploaie = pl?.stare === 'ploaie' ? pl : null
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
        {/* „N urgente”, dedesubt mic „din M”; roșu DOAR când N > 0; eroarea de citire = „—”, nu „0” */}
        <div data-bara-rosu={nrUrgente > 0 ? '1' : '0'} style={{ ...S.celula, background: nrUrgente > 0 ? '#5A1114' : G.card }}>
          <div style={S.etichetaMica}>Urgente</div>
          <div data-bara-alerte="1" style={{ ...S.valoareMare, color: nrUrgente > 0 ? '#FFFFFF' : nrUrgente == null ? G.text : G.green }}>{nrUrgente == null ? '—' : nrUrgente}</div>
          <div data-bara-alerte-total="1" style={{ fontSize: '1.8vh', color: nrUrgente > 0 ? '#FFD7D5' : G.muted }}>{nrAlerte == null ? 'alerte necitite' : `din ${nrAlerte} alerte`}</div>
        </div>
        <Ceas />
      </div>

      {/* Avertizarea de ploaie (următoarele 3 zile): singura noutate a filei care apare și pe televizor; doar când plouă */}
      {ploaie && (
        <div data-tv-ploaie="1" style={{ background: '#0E2A47', color: '#CFE6FF', fontSize: '3.6vh', fontWeight: 800, padding: '1.2vh 1.6vw', borderBottom: `0.3vh solid ${G.blue}`, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
          🌧 {ploaie.mesaj}{ploaie.nota && <span style={{ fontSize: '2.4vh', fontWeight: 400, color: G.yellow }}> {ploaie.nota}</span>}
        </div>
      )}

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
