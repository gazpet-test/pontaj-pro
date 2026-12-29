// ═══════════════════════════════════════════════════════════════════════════
// AppMobilManageri.jsx — v1 (30.06.2026)
// Pagină mobile-first pentru managerii de proiect (rută /m, PWA add-to-home).
// Launcher cu butoane mari (fiecare doar cu dreptul lui, porțile din src/mobilPortiLogica.js) + Raport zilnic de lucrare (hibrid):
//   - Personal: automat din pontaj (v_pontaj_personal_santier), editabil
//   - Utilaje: carry-forward din ultimul raport + alimentări noi (raportUtilaje.js), stare bifabilă
//   - Activități/probleme/plan: text (paste din WhatsApp)
//   - Poze: din galerie/cameră → bucket rapoarte-zilnice
// Acces: fiecare manager vede DOAR șantierele lui (profile_sites); owner vede tot.
// ═══════════════════════════════════════════════════════════════════════════

import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from './lib/supabase.js'
import ProbeTerenMobil from './ProbeTerenMobil.jsx'
import { MeteoBadge } from './Meteo.jsx'
import MeteoZiXweather from './MeteoZiXweather.jsx'
import { combinaUtilaje } from './raportUtilaje.js'
// Tichetele automate după salvarea raportului (utilaj defect → mecanic + Probleme Parc, aprovizionare → Achiziții) se fac pe SERVER
// (fn_raport_zilnic_tichete, migrarea 20270323a); aici doar se povestește răspunsul (funcție pură)
import { mesajTichete } from './raportZilnicTichete.js'
// Ziua de lucru în ora României (audit teren 26.12.2026, T8): după miezul nopții „azi” nu mai e ziua de ieri (UTC); același helper ca HR
import { aziBucuresti } from './hrDeciziiUtil.js'
// Ciorna raportului pe telefon (T3 / T10, audit teren 26.12.2026): textul scris se păstrează pe cheia cont + lucrare + zi până la salvarea
// confirmată (regula simplă din src/raportCiorna.js)
import { cheiaCiorna, citesteCiorna, scrieCiorna, stergeCiorna, curataCiorneVechi, egalCiorna, deciziaCiorna, etichetaMoment, continutCiorna } from './raportCiorna.js'
import { DIAMETRE_PE, TIPURI_SUDURA, randNou, valideaza, pentruSalvare, dinBd, antetImplicit } from './raportDistributie.js'
import { exportRaportDistributiePDF } from './raportDistributiePdf.js'
// Raportul legat de devize (20261208a): obiecte pe raport, ținte din v_executie_tinte, linii salvate atomic prin RPC
import { blocNou, blocuriDinLinii, liniiDinBlocuri, activitatiBloc, tintaPe, fmtNr, citesteTinte, cantitateLinie } from './devizTinte.js'
// Rezumatul scurt salvat pe raport (20261216a): îl scrie serverul la salvare; aici se vede, se copiază, se corectează
import RubricaRezumat from './RubricaRezumat.jsx'
// Uscare conductă (20261225a) pe telefon: butonul apare după dreptul pe modulul Execuție (owner / editor / admin, din profilul AuthContext);
// proiectele și dreptul pe fiecare (fn_executie_nod_drept) se verifică abia la apăsare, în UscareMobil
import UscareMobil from './UscareMobil.jsx'
// Porțile de afișare (21.12.2026): FIECARE buton din lansator se arată doar cu dreptul cerut de ruta / serverul unde duce; „fără drept” și
// „necunoscut / eroare / încă se încarcă” = ascuns (L18). Regulile: src/mobilPortiLogica.js (aceleași funcții ca rutele, src/lib/accesModul.js)
import { vizibilitateButoane } from './mobilPortiLogica.js'
// Portalul angajatului (F1b, migrarea 20270305a): un cont „teren” (rolul din JWT) vede DOAR Concediu și Observații, fără nicio citire
// de tabele; un manager de proiect aprobator vede butonul „Concedii de aprobat” (fără drept nou: serverul spune dacă e aprobator)
// F1d: datele portalului cer sesiunea de 15 minute pornită cu PIN-ul (F1c) => un cont teren ajuns aici cu o sesiune ERP primește ecranul
// de intrare al portalului (nume + PIN, clientul portalului cu sesiunea doar în memorie), nu datele direct
// Calea ERP (migrarea 20270307a): un cont ERP legat de o fișă eligibilă vede butonul „Portalul meu” (Concediu + Observații) DOAR dacă
// serverul răspunde fn_portal_acces_disponibil() = true; ecranele sunt aceleași (PortalAngajat), cu clientul ERP, aceleași RPC-uri fn_portal_*
import PortalPagina from './portal/PortalPagina.jsx'
// Jakarinos r1 P1: portalul ERP are clientul LUI, legat de contul cu care s-a deschis (creeazaClientPortalErp: la fiecare cerere trimite
// tokenul sesiunii doar dacă e al acelui cont); la schimbarea contului sesiunii clientul se închide definitiv și portalul dispare
import PortalAngajat from './portal/PortalAngajat.jsx'
import { esteContTeren, arataPortalErp } from './portal/portalLogica.js'
import { creeazaClientPortalErp } from './portal/portalClient.js'
import ConcediiDeAprobat from './ConcediiDeAprobat.jsx'

const G = {
  bg: '#0D1117', surface: '#161B22', surface2: '#1C2230', border: '#21262D', border2: '#30363D',
  text: '#E6EDF3', muted: '#8B949E', dim: '#6E7681',
  blue: '#58A6FF', green: '#3FB950', red: '#F85149', yellow: '#D29922', purple: '#BC8CFF', orange: '#F0883E',
  logistica: '#E3B341',
}
const BUCKET = 'rapoarte-zilnice'
const fmtDate = (d) => d ? new Date(d).toLocaleDateString('ro-RO', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'
const azi = () => aziBucuresti()
// TKT-0135: cat de departe in urma se poate face un raport (zile)
const ZILE_INAPOI = 7
// limita de ZILE_INAPOI zile se scade CALENDARISTIC din ziua României (o scădere de durată ar da altă zi la schimbarea orei)
const minData = () => { const [a, l, z] = azi().split('-').map(Number); return new Date(Date.UTC(a, l - 1, z - ZILE_INAPOI)).toISOString().slice(0, 10) }
// începutul zilei (ora României) a unui raport 'AAAA-LL-ZZ', ca instant ISO: reperul unei avarii rămase FĂRĂ moment de declarare (snapshot
// de la un client vechi, utilaj pre-completat „nefuncțional” din Logistica) — cel mai TIMPURIU moment la care putea fi declarată în acel
// raport, deci niciodată după o reparație făcută între timp (R11b pe server o vede; review r7 P1 / Jakarinos r1: nu „acum” și nu
// `updated_at`, care poate fi o editare de text de după reparație). La 00:00 UTC ora României e 02 / 03 → scădem exact acele ore.
const inceputZi = zi => {
  const [a, l, z] = String(zi).slice(0, 10).split('-').map(Number)
  const t0 = Date.UTC(a, l - 1, z)
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Bucharest', hour: '2-digit', hourCycle: 'h23' }).format(new Date(t0)))
  return new Date(t0 - h * 3600000).toISOString()
}
// localStorage-ul telefonului (ciorna): lipsă / blocat (mod privat) = fără ciornă, ecranul merge ca înainte
const storageCiorna = () => { try { return window.localStorage || null } catch { return null } }
// Storage: a doua urcare a aceleiași poze pe aceeași cale (după un răspuns pierdut) = „există deja” → poza E urcată (L05)
const eDejaUrcata = err => String(err?.statusCode ?? err?.status ?? '') === '409' || /already exists|duplicate/i.test(`${err?.message || ''} ${err?.error || ''}`)

const inputStyle = { background: G.bg, border: `1px solid ${G.border2}`, color: G.text, borderRadius: 10, padding: '12px 14px', fontFamily: 'inherit', fontSize: 16, outline: 'none', width: '100%', boxSizing: 'border-box' }
const labelStyle = { fontSize: 13, color: G.muted, marginBottom: 6, display: 'block', fontWeight: 600 }

const PERSONAL_CAT = [
  { key: 'sudori', label: '🔥 Sudori' },
  { key: 'lacatusi', label: '🔧 Lăcătuși' },
  { key: 'operatori', label: '🚜 Operatori utilaje' },
  { key: 'soferi', label: '🚛 Șoferi' },
  { key: 'necalificati', label: '👷 Necalificați' },
  { key: 'tesa', label: '👔 TESA' },
  { key: 'altii', label: '👤 Alții' },
]
// Cât timp ținem un utilaj în raport fără nicio dovadă (alimentare) că mai e pe șantier
const PRAG_ATENTIE = 10   // zile → îl arătăm, dar cu semn de întrebare
const PRAG_SCOATERE = 30  // zile → nu-l mai pre-completăm deloc

const tipIcon = (tip) => /utilaj/i.test(tip || '') ? '🚜' : (tip ? '🚗' : '🔧')
const oreKm = (u) => /utilaj/i.test(u.tip || '')
  ? (u.ore != null ? `${Number(u.ore).toLocaleString('ro-RO')} ore` : '')
  : (u.km != null ? `${Number(u.km).toLocaleString('ro-RO')} km` : '')

// authProfile / authGata = profilul din AuthContext (module_access, module_access_levels) și profileReady, trimise de RutaMobil (App.jsx);
// lipsă / negata = necunoscut -> butoanele care depind de profil stau ascunse
export default function AppMobilManageri({ authProfile = null, authGata = false } = {}) {
  const nav = useNavigate()
  const [view, setView] = useState('launcher')   // launcher | raport
  const [profile, setProfile] = useState(null)
  const [sites, setSites] = useState([])
  const [sitesStare, setSitesStare] = useState(null)  // 'ok' | 'eroare' (null = încă se încarcă): lista goală din eroare ≠ zero lucrări (L18)
  const [userErp, setUserErp] = useState(null)       // utilizatorul pentru care s-a încărcat ecranul (getUser: e-mailul pentru „cont intern”)
  const [uidSesiune, setUidSesiune] = useState(null) // contul sesiunii ACUM (se schimbă la deconectare / alt cont); diferit de userErp = necunoscut
  const [loading, setLoading] = useState(true)
  const [probeWrite, setProbeWrite] = useState(false)
  const [teren, setTeren] = useState(null)        // { uid } = cont „teren” (portalul angajatului); null = cont ERP
  const [aprobatorMp, setAprobatorMp] = useState(false)
  const [portalErp, setPortalErp] = useState(null)  // { uid, client } = contul ERP are acces la portalul propriu (serverul a spus „disponibil”)
  const contRef = useRef(null)                     // contul sesiunii ERP pentru care s-a încărcat ecranul (null = încă nu / teren)
  const portalRef = useRef(null)                   // clientul portalului legat de cont (închis la demontare / schimbarea contului)

  const ascultaRef = useRef(false)                 // ascultătorul de schimbare a contului e instalat (fără el portalul ERP NU se oferă)
  // porțile butoanelor (Jakarinos r1 P1): contul sesiunii din ULTIMUL eveniment onAuthStateChange, ținut și ÎN TIMPUL încărcării inițiale
  // (undefined = niciun eveniment încă); încărcarea nu-l suprascrie, deci un rezultat al contului vechi sosit după schimbare nu arată nimic
  const sesiuneRef = useRef(undefined)
  // Jakarinos r2 P1: epoca identității — crește la ORICE schimbare reală a contului sesiunii (nu la primul eveniment, nici la același cont);
  // încărcarea inițială aplică un rezultat DOAR dacă epoca e cea de la pornirea ei (A -> B -> A în timpul încărcării = rezultate aruncate)
  const epocaRef = useRef(0)
  const [incarcareOprita, setIncarcareOprita] = useState(false)   // încărcarea a fost oprită de o schimbare de cont: niciun buton + mesaj

  // contul sesiunii se schimbă (alt tab, deconectare + conectare): portalul contului vechi se închide DEFINITIV, înaintea oricărei alte acțiuni
  useEffect(() => {
    let abonare = null
    try {
      abonare = supabase.auth.onAuthStateChange((_ev, session) => {
        const uid = session?.user?.id || null
        if (sesiuneRef.current !== undefined && sesiuneRef.current !== uid) epocaRef.current += 1
        sesiuneRef.current = uid
        setUidSesiune(uid)   // porțile butoanelor: alt cont decât cel încărcat = necunoscut (ascuns)
        if (contRef.current === null || uid === contRef.current) return
        contRef.current = uid
        if (portalRef.current) { portalRef.current.inchide(); portalRef.current = null }
        setPortalErp(null)
        setView(v => (v === 'portal_erp' ? 'launcher' : v))
      })?.data?.subscription || null
    } catch { abonare = null }
    ascultaRef.current = !!abonare
    return () => {
      ascultaRef.current = false
      try { abonare?.unsubscribe() } catch { /* deja dezabonat */ }
      if (portalRef.current) { portalRef.current.inchide(); portalRef.current = null }
    }
  }, [])

  useEffect(() => {
    (async () => {
      // L24 (Jakarinos r2 P1): după FIECARE așteptare, o schimbare de cont între timp oprește încărcarea; nimic din ea nu se mai aplică
      const epoca = epocaRef.current
      const viu = () => epocaRef.current === epoca
      const opreste = () => { setIncarcareOprita(true); setLoading(false) }
      // contul „teren” NU are drepturi pe tabele: se recunoaște din rolul JWT ÎNAINTEA oricărei citiri și primește doar portalul
      const { data: { session } } = await supabase.auth.getSession()
      // r3 P2: epoca se verifică ÎNAINTEA ramurii „teren” (o sesiune teren veche, sosită după schimbarea contului, nu se mai aplică)
      // ...și sesiunea citită trebuie să fie contul sesiunii știut de ascultător (primul eveniment poate fi deja alt cont)
      if (!viu() || (sesiuneRef.current !== undefined && sesiuneRef.current !== (session?.user?.id || null))) return opreste()
      if (esteContTeren(session)) { setTeren({ uid: session.user?.id || null }); setLoading(false); return }
      const { data: { user } } = await supabase.auth.getUser()
      if (!viu()) return opreste()
      if (!user) { setLoading(false); return }
      setUserErp(user)
      // sesiunea a trecut deja pe alt cont (eveniment sosit cât se citea utilizatorul): nimic din contul vechi nu se mai cere și nu se arată
      // r3 P2: oprire DEFINITIVĂ (o revenire ulterioară pe contul citit nu reactivează nimic din încărcarea abandonată)
      if (sesiuneRef.current !== undefined && sesiuneRef.current !== user.id) return opreste()
      if (sesiuneRef.current === undefined) { sesiuneRef.current = user.id; setUidSesiune(user.id) }
      // tabul MP: doar o întrebare către server (fără drept nou); o eroare = butonul nu apare (accesul real îl decide serverul la fiecare apel)
      Promise.resolve(supabase.rpc('fn_concediu_mp_este_aprobator')).then(({ data, error }) => { if (viu()) setAprobatorMp(!error && data === true) }).catch(() => { if (viu()) setAprobatorMp(false) })
      // portalul propriu (calea ERP): o singură întrebare, pe clientul LEGAT de cont; orice în afară de true = butonul nu apare; un răspuns
      // sosit după schimbarea contului (sau după închiderea clientului) nu deschide nimic
      // fără ascultătorul de schimbare a contului sau fără clientul legat (configurare lipsă) = fără portal (fail-closed), restul /m merge
      contRef.current = user.id
      let pc = null
      if (ascultaRef.current) {
        try { pc = creeazaClientPortalErp(user.id, async () => (await supabase.auth.getSession()).data?.session?.access_token || null) } catch { pc = null }
      }
      if (pc) {
        portalRef.current = pc
        Promise.resolve(pc.client.rpc('fn_portal_acces_disponibil'))
          .then(r => { if (pc.activ() && contRef.current === pc.uid && arataPortalErp(r)) setPortalErp({ uid: pc.uid, client: pc.client }) })
          .catch(() => {})
      }
      const { data: prof } = await supabase.from('profiles').select('id, name, role, is_owner').eq('id', user.id).maybeSingle()
      if (!viu()) return opreste()
      setProfile(prof || null)
      // dreptul probelor (20270307b: același predicat ca ecranul — dreptul modulului + pentru conturile teren sesiunea / eligibilitatea);
      // butonul „Uscare conductă” nu mai cere o citire proprie: regula se aplică pe profilul din AuthContext (porțile /m)
      const { data: probeDrept, error: probeErr } = await supabase.rpc('probe_teren_acces', { p_scriere: true })
      if (!viu()) return opreste()
      setProbeWrite(!probeErr && probeDrept === true)
      // lista lucrărilor: o eroare (sau un răspuns fără listă) NU e „zero lucrări” (L18): butonul „Raport lucrare” se ascunde și se spune
      let siteList = [], sitesOk = false
      if (prof?.is_owner) {
        const { data, error } = await supabase.from('sites').select('id, name').eq('active', true).order('name')
        if (!error && Array.isArray(data)) { siteList = data; sitesOk = true }
      } else {
        const { data: ps, error } = await supabase.from('profile_sites').select('site_id, sites(id, name)').eq('profile_id', user.id)
        if (!error && Array.isArray(ps)) { siteList = ps.map(r => r.sites).filter(Boolean).sort((a, b) => (a.name || '').localeCompare(b.name || '')); sitesOk = true }
      }
      if (!viu()) return opreste()
      setSites(siteList)
      setSitesStare(sitesOk ? 'ok' : 'eroare')
      setLoading(false)
    })()
  }, [])

  if (loading) return <Shell><div style={{ color: G.dim, textAlign: 'center', padding: 60 }}>Se încarcă…</div></Shell>

  if (teren) return <PortalPagina />
  if (view === 'portal_erp' && portalErp) return <Shell><PortalAngajat key={portalErp.uid} client={portalErp.client} uid={portalErp.uid}onIesire={() => setView('launcher')} /></Shell>
  if (view === 'concedii_mp' && aprobatorMp) return <Shell><ConcediiDeAprobat client={supabase} mobil onBack={() => setView('launcher')} /></Shell>
  // uidSesiune: contul sesiunii ACUM — ciorna de pe telefon se citește / scrie doar cât el e contul încărcat (ciornele altui cont nu se văd)
  if (view === 'raport') return <RaportZilnic profile={profile} sites={sites} uidSesiune={uidSesiune} onBack={() => setView('launcher')} />
  if (view === 'probe' && probeWrite) return <ProbeTerenMobil profile={profile} onBack={() => setView('launcher')} />
  // ecranul de uscare se deschide doar din butonul lui (vizibil numai cu dreptul); nu se închide când profilul AuthContext se reîncarcă
  // (reîmprospătarea sesiunii), iar dreptul real pe fiecare proiect îl verifică UscareMobil la server
  if (view === 'uscare') return <UscareMobil client={supabase} onBack={() => setView('launcher')} />

  // ── Launcher ──
  // porțile: un singur calcul (src/mobilPortiLogica.js); FIECARE buton are câmpul `vizibil` și se arată doar la vizibil === true
  const viz = vizibilitateButoane({ authProfile, authGata, uidIncarcat: userErp?.id || null, uidSesiune, user: userErp, sites, sitesStare })
  // contul sesiunii nu mai e cel pentru care s-a încărcat ecranul (Jakarinos r1 P1): niciun buton, nici cele decise de server pentru contul
  // vechi (Concedii / Portal / Probe); mesaj în loc de ecran gol
  const contSchimbat = incarcareOprita || (!!userErp && uidSesiune !== userErp.id)
  // „Cerere transport” (T6, audit teren 26.12.2026): direct pe fila transporturilor, nu pe lista flotei (fila implicită a paginii de birou)
  const butoane = contSchimbat ? [] : [
    { icon: '📋', label: 'Raport\nlucrare', color: G.logistica, onClick: () => setView('raport'), vizibil: viz.raport },
    { icon: '⏱️', label: 'Pontaj\nechipă', color: G.blue, onClick: () => nav('/pontaj'), vizibil: viz.pontaj },
    { icon: '🎫', label: 'Raportare\nproblemă', color: G.orange, onClick: () => nav('/tichete?action=new'), vizibil: viz.tichet },
    { icon: '🚛', label: 'Cerere\ntransport', color: G.green, onClick: () => nav('/logistica?tab=transporturi'), vizibil: viz.transport },
    { icon: '💨', label: 'Uscare\nconductă', color: G.purple, onClick: () => setView('uscare'), tot: true, vizibil: viz.uscare },
    { icon: '🌴', label: 'Concedii\nde aprobat', color: G.green, onClick: () => setView('concedii_mp'), tot: true, vizibil: aprobatorMp === true },
    { icon: '🧾', label: 'Portalul meu\n(concediu, observații)', color: G.purple, onClick: () => setView('portal_erp'), tot: true, vizibil: !!portalErp },
  ].filter(b => b.vizibil === true)
  return (
    <Shell>
      <div style={{ textAlign: 'center', marginBottom: 28, marginTop: 12 }}>
        <div style={{ fontSize: 26, fontWeight: 800, color: G.text }}>Salut{profile?.name ? `, ${profile.name.split(' ')[0]}` : ''}! 👋</div>
        <div style={{ fontSize: 14, color: G.muted, marginTop: 4 }}>{fmtDate(azi())} · {sitesStare === 'ok'
          ? `${sites.length} ${sites.length === 1 ? 'lucrare' : 'lucrări'}`
          : 'lista lucrărilor nu s-a putut încărca (redeschide pagina)'}</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        {butoane.map(b => (
          <button key={b.label} onClick={b.onClick} style={{
            ...(b.tot ? { gridColumn: '1 / -1' } : {}),
            background: G.surface, border: `1px solid ${G.border}`, borderLeft: `4px solid ${b.color}`,
            borderRadius: 16, padding: '26px 14px', cursor: 'pointer', minHeight: 130,
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12,
            color: G.text, fontFamily: 'inherit', transition: 'transform .1s',
          }}
            onTouchStart={e => e.currentTarget.style.transform = 'scale(.96)'}
            onTouchEnd={e => e.currentTarget.style.transform = 'scale(1)'}>
            <span style={{ fontSize: 42 }}>{b.icon}</span>
            <span style={{ fontSize: 15, fontWeight: 700, textAlign: 'center', whiteSpace: 'pre-line', lineHeight: 1.25 }}>{b.label}</span>
          </button>
        ))}
        {probeWrite && !contSchimbat && <button onClick={() => setView('probe')} style={{ background: G.surface, border: `1px solid ${G.border}`, borderLeft: `4px solid ${G.blue}`, borderRadius: 16, padding: '26px 14px', minHeight: 110, gridColumn: '1 / -1', color: G.text, fontSize: 19, fontWeight: 800, fontFamily: 'inherit', cursor: 'pointer' }}>Probe presiune</button>}
        {contSchimbat && <div style={{ gridColumn: '1 / -1', color: G.yellow, fontSize: 14, textAlign: 'center', padding: '20px 8px' }}>
          Contul cu care ești conectat s-a schimbat. Redeschide pagina ca să vezi acțiunile contului curent.</div>}
        {!contSchimbat && !butoane.length && !probeWrite && <div style={{ gridColumn: '1 / -1', color: G.muted, fontSize: 14, textAlign: 'center', padding: '20px 8px' }}>
          Nu ai încă nicio acțiune disponibilă aici. Dacă îți trebuie una, cere accesul celui care administrează conturile.</div>}
      </div>
      <div style={{ textAlign: 'center', marginTop: 30 }}>
        <button onClick={() => nav('/')} style={{ background: 'transparent', border: 'none', color: G.dim, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline' }}>
          ← Înapoi la aplicația completă
        </button>
      </div>
    </Shell>
  )
}

// ── Ecran Raport zilnic ──
function RaportZilnic({ profile, sites, uidSesiune = null, onBack }) {
  const [siteId, setSiteId] = useState(sites.length === 1 ? sites[0].id : null)
  // TKT-0135: raportul se poate face si pentru o zi anterioara (max ZILE_INAPOI zile).
  // Toata incarcarea (raport existent, pontaj, carry-forward utilaje) se face pe data aleasa.
  const [dataRaport, setDataRaport] = useState(azi())
  const [personal, setPersonal] = useState(null)
  const [utilaje, setUtilaje] = useState([])
  const [lucrari, setLucrari] = useState('')
  const [proiectId, setProiectId] = useState(null)          // proiectul legat de lucrare (sites.proiect_id)
  const [activitati, setActivitati] = useState([])          // proiect_activitati ale proiectului
  const [unitati, setUnitati] = useState([])                // proiect_unitati active (tronson/obiect/zonă)
  // 20261208a: cantitățile pe OBIECTE (un bloc = un obiect + cantitățile de azi), „+ alt obiect” dacă s-a lucrat în mai multe locuri
  const [blocuri, setBlocuri] = useState([])
  const [tinte, setTinte] = useState([])                    // v_executie_tinte (din deviz / executat / rest) pe proiect
  const [tinteErr, setTinteErr] = useState(null)
  const [nodZi, setNodZi] = useState({})                    // {"unitate:activitate": {zi, total}} din schema nodului, pe ziua raportului
  const [versiune, setVersiune] = useState(0)              // versiunea raportului citită (CAS la salvare); null = necitită (salvarea e blocată)
  const [incarcat, setIncarcat] = useState(null)            // „șantier|zi” pentru care s-au încărcat datele (salvarea e legată de ele, L24)
  const intentieRef = useRef(null)                          // salvarea în curs: {semn, cheie, antet, linii, ...} — reluată identic după o eroare de rețea (L05)
  const [liniiErr, setLiniiErr] = useState(null)
  const [actErr, setActErr] = useState(null)
  const genRef = useRef(0)                                  // L24: răspunsul unei încărcări vechi (alt șantier / altă zi) nu se aplică
  // Raport lucrări executate — distribuție gaze (13.10.2026): doar pe proiectele marcate raport_distributie
  const [distributie, setDistributie] = useState(false)
  const [dAntet, setDAntet] = useState('')                   // localitate / stradă (linia de sub titlu)
  const [dRanduri, setDRanduri] = useState([])               // rânduri conducte + branșamente
  const [masini, setMasini] = useState('')
  const [probleme, setProbleme] = useState('')
  const [subcontractori, setSubcontractori] = useState('')
  const [aprovizionare, setAprovizionare] = useState('')
  const [planMaine, setPlanMaine] = useState('')
  const [poze, setPoze] = useState([])           // File[] noi (de urcat)
  const [pozeExistente, setPozeExistente] = useState([])  // [{path, url}] din raport salvat
  const [existingId, setExistingId] = useState(null)      // id raport azi dacă există → editare
  const [raportSalvat, setRaportSalvat] = useState(null)  // rândul salvat (rezumatul lui), din același instantaneu cu versiunea
  const [loadingData, setLoadingData] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState(null)
  // raportul e SALVAT: { raportId, prefix, semn, versiune, gata } — `semn` = formularul exact care s-a salvat (o modificare după salvare readuce
  // „Actualizează raportul”: se salvează întâi, apoi se reiau tichetele — niciodată „succes + închidere” peste modificări nesalvate);
  // `versiune` = versiunea CONFIRMATĂ de server la acea salvare; `gata` = tichetele sunt confirmate de server (altfel butonul „Reîncearcă
  // tichetele”: același apel, fără dubluri). Se golește la altă lucrare / altă zi și la ÎNCEPUTUL oricărei salvări noi (Jakarinos r63 P1-1:
  // o salvare nouă al cărei răspuns s-a pierdut poate fi scrisă pe server cu alt conținut — o reluare pe semnătura veche ar confirma pe
  // ecran „5 kg” pentru o cerere trimisă cu „50 kg”); se pune la loc doar la un răspuns confirmat al salvării.
  const [dupaSalvare, setDupaSalvare] = useState(null)
  const formularRef = useRef('')                             // semnătura formularului la ultima redare: „s-a schimbat ceva după apăsare?”
  // semnătura formularului așa cum a fost ÎNCĂRCAT sau SALVAT ultima dată (confirmat): „sunt modificări nesalvate?” — schimbarea lucrării /
  // zilei cu modificări nesalvate cere confirmare înainte să golească formularul (Jakarinos r63 P1-2: „— alege lucrarea —” apăsat din
  // greșeală și înapoi pe aceeași lucrare ștergea textele fără avertisment)
  const bazaRef = useRef('')
  const inapoiRef = useRef(null)                             // întoarcerea automată în meniu după o salvare reușită
  const pozeInLucruRef = useRef(0)                           // poze alese, încă în comprimare (nu sunt încă în formular → întoarcerea automată așteaptă)
  // T2: poza nouă (File) → { path, gata }: calea se alege O DATĂ (prima încercare), o urcare picată se reia pe aceeași cale, iar cele urcate
  // (gata) nu se mai urcă — nici la „Actualizează raportul” după o salvare din acest ecran
  const urcateRef = useRef(new Map())
  const [personalSursa, setPersonalSursa] = useState(null)   // T7: 'raport' | 'azi' | 'ieri' | 'gol' | 'eroare' — de unde vin cifrele de personal
  const [ciornaReluata, setCiornaReluata] = useState(null)   // T3: { la } = formularul a pornit din ciorna de pe telefon (nu de pe server)
  const [ciornaVeche, setCiornaVeche] = useState(null)       // T3: ciorna de pe telefon e pe ALTĂ versiune a raportului (salvat între timp): omul alege
  const ciornaBazaRef = useRef(null)                         // T3: { cheie, server } = ce e pe server (sau gol) pentru lucrarea + ziua încărcate
  const ultimRef = useRef(null)                              // T3: ciorna care așteaptă să fie scrisă (întârzierea scurtă de după tastare)
  const versiuneRef = useRef(0)                              // versiunea citită, pentru ciorna scrisă după întârziere
  // demontat (← sau alt ecran): generația crește, deci niciun răspuns întârziat (salvare / tichete) nu mai atinge UI-ul și nu mai închide
  // ecranul deschis între timp (L24); salvarea și apelul de tichete merg însă până la capăt
  const montatRef = useRef(true)
  useEffect(() => { montatRef.current = true; return () => { montatRef.current = false; genRef.current++; clearTimeout(inapoiRef.current) } }, [])
  useEffect(() => { curataCiorneVechi(storageCiorna()) }, [])   // T3: ciornele mai vechi de 14 zile nu mai folosesc nimănui

  const siteName = sites.find(s => s.id === siteId)?.name || ''
  // contul ciornei: profilul încărcat, DOAR cât sesiunea e tot a lui (alt cont conectat între timp = fără ciornă: nu le vede pe ale altuia
  // și nu scrie pe cheia altuia); citit printr-un ref în încărcare (fără reîncărcarea ecranului la schimbarea contului)
  // review #1550 r1 P1: contul pentru care s-a deschis ecranul. Dacă sesiunea trece pe ALT cont (altă filă, deconectare + conectare) cât formularul
  // e deschis, formularul se ÎNCHIDE definitiv (contPierdut): textul / pozele primului cont nu rămân pe ecran și nu pot fi trimise de al doilea;
  // ce aștepta să fie scris în ciornă se scrie pe cheia PRIMULUI cont; o salvare pornită sub contul vechi se oprește (contul se verifică înaintea
  // fiecărei scrieri: fiecare poză, după poze, înaintea salvării și a tichetelor). Contul nou lucrează după redeschiderea paginii.
  const contEcranRef = useRef(profile?.id || uidSesiune || null)
  const uidSesiuneRef = useRef(uidSesiune)
  uidSesiuneRef.current = uidSesiune
  const [contPierdut, setContPierdut] = useState(false)
  const contPierdutRef = useRef(false)
  const uid = !contPierdut && profile?.id && uidSesiune === profile.id ? profile.id : null
  const uidRef = useRef(uid)
  uidRef.current = uid
  // T3 / review r1 P2: telefonul nu poate păstra ciorna (localStorage plin / blocat / lipsă): se spune pe ecran, iar ce aștepta rămâne în
  // așteptare și se reîncearcă la următoarea schimbare (nu se aruncă)
  const [ciornaNescrisa, setCiornaNescrisa] = useState(false)
  // ce aștepta să fie scris în ciornă se scrie acum (la plecarea de pe lucrare / zi / din ecran și la apăsarea „Trimite”); golit DOAR dacă s-a scris
  const scrieUltima = () => {
    const u = ultimRef.current
    if (!u) return
    const ok = scrieCiorna(storageCiorna(), u.cheie, u.continut, u.versiune) === 'scris'
    if (ok && ultimRef.current === u) ultimRef.current = null
    if (montatRef.current) setCiornaNescrisa(!ok)
  }
  // T3: după încărcare, formularul pornește din ciorna de pe telefon DACĂ există, diferă de ce e pe server și e pe aceeași versiune a raportului
  // (src/raportCiorna.js, deciziaCiorna): identică = nimic de aplicat (rămâne pe telefon); altă versiune (raportul a fost salvat între timp, de pe
  // alt telefon sau de aici) = NU se aplică singură peste ce e salvat, omul alege. Cheia e cont + lucrare + zi: textul unei lucrări nu ajunge pe alta (T10).
  const puneInFormular = (k) => {
    setLucrari(k.lucrari); setMasini(k.masini); setProbleme(k.probleme); setSubcontractori(k.subcontractori); setAprovizionare(k.aprovizionare); setPlanMaine(k.planMaine)
    if (k.blocuri.length) setBlocuri(k.blocuri.map(b => ({ ...blocNou(b.unitateId), valori: b.valori, toate: b.toate })))
  }
  const aplicaCiorna = (sid, zi, bazaServer, versiuneServer) => {
    const u = uidRef.current
    const cheie = u ? cheiaCiorna(u, sid, zi) : null
    setCiornaReluata(null); setCiornaVeche(null)
    ciornaBazaRef.current = cheie ? { cheie, server: bazaServer } : null
    if (!cheie) return
    const c = citesteCiorna(storageCiorna(), cheie)
    const decizie = deciziaCiorna(c, bazaServer, versiuneServer)
    if (decizie === 'aplica') { puneInFormular(c.continut); setCiornaReluata({ la: c.la }) }
    else if (decizie === 'veche') setCiornaVeche(c)
  }
  // contul sesiunii e tot cel al ecranului? Starea de pe ecran (evenimentul sesiunii) ȘI sesiunea citită acum (evenimentul poate întârzia; după
  // ieșirea din ecran — salvarea merge mai departe — doar citirea mai spune ceva). Trei răspunsuri: 'da'; 'alt' = alt cont sau deconectat, știut
  // sigur → formularul se închide; 'nestiut' = sesiunea nu s-a putut citi (tokenul expirat și rețeaua căzută: getSession dă sesiune null CU
  // eroare, sau aruncă) → se oprește doar trimiterea, formularul și pozele rămân (review r2 P1: lipsa internetului nu e schimbare de cont).
  const contTot = async () => {
    const c = contEcranRef.current
    if (!c || contPierdutRef.current || uidSesiuneRef.current !== c) return 'alt'
    let r = null
    try { r = await supabase.auth.getSession() } catch { r = null }
    if (contPierdutRef.current || uidSesiuneRef.current !== c) return 'alt'
    const u = r?.data?.session?.user?.id || null
    if (u) return u === c ? 'da' : 'alt'
    return !r || r.error ? 'nestiut' : 'alt'
  }
  // închiderea formularului la schimbarea contului: o singură dată, definitiv (și A → B → A rămâne închis: nimic din încărcările / salvările
  // contului A nu se mai aplică, generația crește)
  const inchideContul = () => {
    if (contPierdutRef.current) return
    contPierdutRef.current = true
    scrieUltima()   // ce aștepta pentru primul cont se scrie pe cheia LUI (cheia din ultimRef conține contul lui)
    genRef.current++; clearTimeout(inapoiRef.current)
    intentieRef.current = null; urcateRef.current = new Map(); ciornaBazaRef.current = null; ultimRef.current = null
    if (!montatRef.current) return
    setContPierdut(true)
    setSiteId(null); setIncarcat(null); setLoadingData(false); setMsg(null); setDupaSalvare(null); setRaportSalvat(null)
    setLucrari(''); setMasini(''); setProbleme(''); setSubcontractori(''); setAprovizionare(''); setPlanMaine('')
    setPoze([]); setPozeExistente([]); setExistingId(null); setUtilaje([]); setBlocuri([]); setDRanduri([]); setDAntet('')
    setPersonal(null); setPersonalSursa(null); setCiornaReluata(null); setCiornaVeche(null); setCiornaNescrisa(false)
  }
  const CONT_SCHIMBAT = 'Contul cu care ești conectat s-a schimbat: raportul NU s-a salvat (nimic nu pleacă sub alt cont).'
  const CONT_NESTIUT = 'Nu pot verifica acum contul (fără internet?). Raportul NU s-a salvat; ce ai scris și pozele au rămas aici. Când ai semnal, apasă din nou.'
  // evenimentul sesiunii: alt cont (sau niciunul) decât cel al ecranului → închidere
  useEffect(() => {
    const c = contEcranRef.current
    if (c && uidSesiune !== c) inchideContul()
  }, [uidSesiune])   // eslint-disable-line react-hooks/exhaustive-deps

  // tichetele automate de după salvare: UN apel pe server (fn_raport_zilnic_tichete, 20270323a), repetabil oricând fără dubluri (R2).
  // Răspunsul se aplică doar dacă ecranul e montat și tot pe aceeași lucrare / zi: `gen` = generația formularului din care a PORNIT
  // salvarea (nu cea de la sosirea răspunsului), comparată cu cea curentă (L24). `semnTrimis` = formularul la apăsare: ce a modificat omul
  // DUPĂ apăsare nu a plecat — i se spune, ecranul rămâne cu „Actualizează raportul”.
  // `ramasa` (T3) = după confirmare a rămas pe telefon o ciornă pe versiunea de la care s-a trimis, diferită de ce s-a trimis (ce s-a scris
  // după apăsare, aici sau în altă filă): nu e salvată, deci ecranul rămâne cu „Actualizează raportul”, ca la orice modificare de după apăsare
  const ticheteDupaSalvare = async ({ raportId, prefix, gen, semnTrimis, versiuneSalvata, ramasa = false }) => {
    // review r1 P1: și tichetele sunt o scriere — sub alt cont decât al ecranului nu se cer (le reia contul lui, la „Reîncearcă tichetele” /
    // următoarea salvare: apelul e idempotent)
    const cont = await contTot()
    if (cont === 'alt') { if (montatRef.current) inchideContul(); return }
    let rasp
    if (cont === 'nestiut') rasp = { data: null, error: { message: 'contul nu s-a putut verifica (fără internet?)' } }   // raportul e salvat; se reia din buton
    else try { rasp = await supabase.rpc('fn_raport_zilnic_tichete', { p_raport_id: raportId }) }
    catch (e) { rasp = { data: null, error: { message: e?.message || String(e) } } }
    if (!montatRef.current || gen !== genRef.current) return
    const { data, error } = rasp || {}
    let schimbat = ramasa || formularRef.current !== semnTrimis   // se recalculează după recitirea de mai jos (r5: editare cât se recitea)
    const notaPt = () => !schimbat ? ''
      : ramasa && formularRef.current === semnTrimis ? ' Pe telefon a rămas o ciornă a acestui raport, scrisă după apăsare, care NU a plecat: o găsești la redeschiderea raportului („Folosește ciorna” / „Renunț la ciornă”).'
        : ' Ce ai modificat între timp (personal, utilaje, poze…) NU a plecat: nu ieși din ecran, apasă din nou „Actualizează raportul”.'
    const m = error ? null : mesajTichete(data)
    // eroare SAU răspuns incomplet (ex. { ok: true, zi: 'azi' } fără liste — r63 P2) = necunoscut (L05 / L18), nu succes: raportul e salvat,
    // tichetele poate da, poate nu; reluarea = același apel idempotent
    const neconfirmat = (motiv) => {
      setDupaSalvare(schimbat ? null : { raportId, prefix, semn: semnTrimis, versiune: versiuneSalvata, gata: false })
      setMsg({ ok: false, text: `${prefix} Dar tichetele automate (utilaje defecte, aprovizionare) NU sunt confirmate: ${motiv}. Apasă „${schimbat ? 'Actualizează raportul' : 'Reîncearcă tichetele'}”; dacă tot nu merge, sună la mecanic (utilaje) / la Achiziții (materiale).${notaPt()}` })
    }
    if (error || m.neasteptat) return neconfirmat(error ? (error.message || 'eroare de rețea') : 'răspuns neașteptat de la server')
    // Funcția a lucrat pe raportul SALVAT în acel moment. Dacă ALT telefon a salvat între salvarea confirmată de aici și apel, tichetele s-au
    // făcut pe conținutul lui, nu pe ce vede omul (Jakarinos r3 P1; funcția nu primește versiunea — migrarea rămâne neatinsă): se recitește
    // rândul DUPĂ apel și versiunea lui trebuie să fie cea confirmată aici — orice salvare străină comisă înaintea citirii funcției e
    // prinsă (versiunea e mai mare), una comisă după ea nu schimbă ce a citit funcția. Aceeași citire aduce și rezumatul refăcut de server
    // (rubrica „Rezumat”, r63 P2): o singură citire, după apel, deci fără două răspunsuri care să se întreacă. Citirea picată = neconfirmat.
    let rand = null
    try { const r = await supabase.from('rapoarte_zilnice').select('id, versiune_salvare, rezumat_text, rezumat_sursa, rezumat_la, rezumat_de, rezumat_eroare, updated_at').eq('id', raportId).maybeSingle(); if (!r.error) rand = r.data }
    catch { rand = null }
    if (!montatRef.current || gen !== genRef.current) return
    schimbat = ramasa || formularRef.current !== semnTrimis
    if (!rand || rand.id !== raportId || !Number.isInteger(rand.versiune_salvare)) return neconfirmat('raportul salvat nu s-a putut reciti')
    if (rand.versiune_salvare !== versiuneSalvata) {
      // nimic nu se confirmă, nu se închide și NU se reîncarcă singur (r5, Astra 6.3 P1 + Jakarinos): o reîncărcare automată ar putea trece peste
      // ce scrie omul chiar atunci sau peste poze. Ecranul rămâne cum e; omul alege din nou data când vrea starea de pe server, iar „Actualizează
      // raportul” peste versiunea străină e refuzat de CAS. Salvarea străină poate fi și de după citirea funcției, deci mesajul nu afirmă cert.
      setDupaSalvare(null)
      setMsg({ ok: false, text: `${prefix} Dar între timp altcineva a salvat acest raport (alt telefon): tichetele automate e posibil să se fi făcut pe ce a salvat el, nu pe ce vezi aici — nu le pot confirma. Nimic nu s-a schimbat pe ecran.${schimbat ? ' Ce ai modificat după apăsare NU a plecat.' : ''} Alege din nou data ca să vezi ce e salvat acum (ce e nesalvat pe ecran se pierde), apoi completează și salvează din nou.` })
      return
    }
    setRaportSalvat(r => ({ ...(r || {}), ...rand }))   // doar rubrica; versiunea din stare e deja cea confirmată (identică)
    setMsg({ ok: !m.avert && !schimbat, avert: m.avert || schimbat, text: prefix + (m.text ? ' ' + m.text : '') + notaPt() })
    if (schimbat) { setDupaSalvare(null); return }   // formularul rămâne cu „Actualizează raportul” (salvează modificările și reia tichetele)
    setDupaSalvare({ raportId, prefix, semn: semnTrimis, versiune: versiuneSalvata, gata: true })
    // salvat și confirmat fără avertismente: întoarcere automată în meniu (ca înainte); cu avertisment ecranul rămâne, ca omul să citească
    // ce are de făcut. La declanșare se reverifică formularul: o modificare făcută între timp (sau poze alese, încă în comprimare, care nu
    // sunt încă în formular) lasă ecranul deschis, cu „Actualizează raportul” — nu se închide peste ce nu e salvat
    if (!m.avert) {
      const incearca = () => {
        if (!montatRef.current || gen !== genRef.current || formularRef.current !== semnTrimis) return
        if (pozeInLucruRef.current > 0) { inapoiRef.current = setTimeout(incearca, 300); return }
        onBack()
      }
      clearTimeout(inapoiRef.current)
      inapoiRef.current = setTimeout(incearca, 1200)
    }
  }
  // reia DOAR tichetele raportului deja salvat. Cu modificări nesalvate în formular REFUZĂ (nu „succes + închidere” peste ele): omul
  // apasă „Actualizează raportul”, care salvează întâi și reia tichetele (butonul reapare singur când formularul diferă de ce s-a salvat).
  const reincearcaTichete = async () => {
    // doar pentru ULTIMA salvare confirmată (versiunea din stare e cea confirmată atunci); altfel butonul nici nu se arată
    if (!dupaSalvare || dupaSalvare.gata || saving || dupaSalvare.versiune !== versiune) return
    // poze alese, încă în comprimare: vor intra în formular (nesalvate) — întâi ele, apoi „Actualizează raportul” (salvează și reia tichetele)
    if (pozeInLucruRef.current > 0) { setMsg({ ok: false, text: 'Pozele alese se pregătesc încă — așteaptă o clipă, apoi apasă „Actualizează raportul” (salvează pozele și reia tichetele).' }); return }
    if (formularRef.current !== dupaSalvare.semn) {
      setDupaSalvare(null)
      setMsg({ ok: false, text: 'Ai modificat raportul după salvare. Apasă „Actualizează raportul”: salvează modificările și reia tichetele (nimic nu se dublează).' })
      return
    }
    setSaving(true)
    try { await ticheteDupaSalvare({ raportId: dupaSalvare.raportId, prefix: dupaSalvare.prefix, gen: genRef.current, semnTrimis: dupaSalvare.semn, versiuneSalvata: dupaSalvare.versiune }) }
    finally { if (montatRef.current) setSaving(false) }
  }
  // modificări nesalvate = formularul diferă de cum a fost încărcat / salvat (confirmat) ultima dată, sau poze alese încă în comprimare
  const areNesalvate = () => !!siteId && !loadingData && (formularRef.current !== bazaRef.current || pozeInLucruRef.current > 0)
  // schimbarea lucrării / zilei golește formularul (izolarea A → B, T10): cu modificări nesalvate se cere confirmarea omului ÎNAINTE;
  // „Renunță” lasă selecția și textele exact cum erau (Jakarinos r63 P1-2)
  const confirmaGolirea = () => !areNesalvate() || window.confirm('Ai modificări nesalvate în raport (texte, utilaje, poze). Dacă schimbi lucrarea sau ziua, se pierd. Continui?')
  const schimbaLucrarea = (sid) => { if (confirmaGolirea()) setSiteId(sid) }
  const schimbaZiua = (zi) => { if (confirmaGolirea()) setDataRaport(zi) }

  const loadSiteData = useCallback(async (sid, dataSel) => {
    if (!sid) return
    const zi = dataSel || azi()
    const gen = ++genRef.current
    const viu = () => gen === genRef.current && montatRef.current
    setIncarcat(null)
    setLoadingData(true)
    setMsg(null)
    setDupaSalvare(null); clearTimeout(inapoiRef.current)
    setRaportSalvat(null)
    // T10: nimic din formularul altei lucrări / altei zile nu rămâne (textele, pozele noi și utilajele se goleau doar când exista raport salvat):
    // altfel cei „50 kg” din aprovizionare și avaria bifată ✕ pe lucrarea A ar pleca drept tichete pe lucrarea B
    setLucrari(''); setMasini(''); setProbleme(''); setSubcontractori(''); setAprovizionare(''); setPlanMaine('')
    setPoze([]); setPozeExistente([]); setExistingId(null); setUtilaje([]); urcateRef.current = new Map()
    setPersonal(null); setPersonalSursa(null); setCiornaReluata(null); setCiornaVeche(null)
    scrieUltima()   // T3: ce aștepta să fie scris pentru lucrarea / ziua de dinainte se scrie acum (nu se pierde la schimbare)
    // ce n-a putut fi scris pentru lucrarea / ziua de dinainte nu se mai poate păstra (telefonul refuză): nu trece peste noua lucrare
    ultimRef.current = null; setCiornaNescrisa(false)
    ciornaBazaRef.current = null
    // ── Activitățile proiectului legat de lucrare (Faza 5 pas 3) ──
    const { data: siteRow } = await supabase.from('sites').select('proiect_id, name, adresa').eq('id', sid).maybeSingle()
    if (!viu()) return
    const pid = siteRow?.proiect_id || null
    setProiectId(pid)
    // Distribuție gaze: dacă proiectul nu e marcat (sau coloana nu există încă) → secțiunea nu apare.
    let esteDistr = false
    if (pid) {
      const { data: pr, error: prErr } = await supabase.from('executie_proiecte').select('raport_distributie').eq('id', pid).maybeSingle()
      if (!viu()) return
      esteDistr = !prErr && !!pr?.raport_distributie
    }
    setDistributie(esteDistr)
    setDAntet(antetImplicit({ adresa: siteRow?.adresa, numeLucrare: siteRow?.name }))
    setDRanduri(esteDistr ? [randNou('conducta'), randNou('bransament')] : [])
    let acts = [], unis = []
    setActErr(null); setTinteErr(null); setLiniiErr(null); setTinte([]); setNodZi({})
    if (pid) {
      const [ra, ru] = await Promise.all([
        // TOATE (și cele inactive): un raport vechi poate avea linii pe ele — se arată și se pot corecta (review r1 P2-6)
        supabase.from('proiect_activitati').select('id, nume, um, ordine, tip_raportare, principala, sursa_executat, activ')
          .eq('proiect_id', pid).order('ordine').order('id'),
        supabase.from('proiect_unitati').select('id, tip, cod, nume, ordine, nod_cod, activ')
          .eq('proiect_id', pid).order('ordine').order('id'),
      ])
      if (!viu()) return
      if (ra.error || ru.error) setActErr((ra.error || ru.error).message)
      acts = ra.data || []
      unis = ru.data || []
    }
    setUnitati(unis)
    setActivitati(acts)
    const unisActive = unis.filter(u => u.activ !== false)
    let blocuriBaza = [blocNou(unisActive.length === 1 ? unisActive[0].id : null)]   // cantitățile de pe server (baza ciornei)
    setBlocuri(blocuriBaza)
    setVersiune(0)
    // ── Țintele (din deviz / executat / rest) și contorul nodului pe ziua raportului; o eroare se arată, nu devine „rest 0” (L18) ──
    if (pid && acts.length) {
      try {
        const t = await citesteTinte(supabase, pid, 'unitate_id,activitate_id,din_deviz,executat,rest,peste_deviz,executat_sursa')
        if (!viu()) return
        setTinte(t)
      } catch (e) { if (viu()) setTinteErr(e?.message || String(e)) }
      if (unis.some(u => u.nod_cod) && acts.some(a => a.sursa_executat === 'schema_nod')) {
        const { data: nz, error: nzErr } = await supabase.rpc('fn_executie_tinte_nod', { p_proiect: pid, p_data: zi })
        if (!viu()) return
        if (nzErr) setTinteErr(v => v || nzErr.message)
        else setNodZi(Object.fromEntries((nz || []).filter(r => r.activitate_id != null)
          .map(r => [`${r.unitate_id}:${r.activitate_id}`, { zi: r.sudate_zi, total: r.sudate_total }])))
      }
    }
    // ── Există deja raport azi pe lucrare? → încarcă pentru editare (anti-dublură) ──
    // antetul, liniile și versiunea, dintr-un singur instantaneu: versiunea se trimite înapoi la salvare (CAS: alt telefon a salvat între timp = conflict)
    const { data: cit, error: citErr } = await supabase.rpc('fn_raport_zilnic_citeste', { p_site: sid, p_data: zi })
    if (!viu()) return
    if (citErr || !cit || !Number.isInteger(cit.versiune) || !Array.isArray(cit.linii)) {
      // fără citire nu știm ce e salvat: nu se pre-completează nimic și salvarea rămâne blocată (L18)
      setLiniiErr(citErr?.message || 'răspuns neașteptat'); setVersiune(null); setLoadingData(false); return
    }
    const existing = cit.raport
    setVersiune(cit.versiune)
    if (existing) {
      if (acts.length) {
        const b = blocuriDinLinii(cit.linii)
        blocuriBaza = b.length ? b : [blocNou(unisActive.length === 1 ? unisActive[0].id : null)]
        setBlocuri(blocuriBaza)
      }
      if (esteDistr) {
        // din același instantaneu ca antetul și versiunea (distribuția se salvează acum în aceeași tranzacție)
        const r = dinBd(Array.isArray(cit.distributie) ? cit.distributie : [])
        if (!r.some(x => x.tabel === 'conducta')) r.unshift(randNou('conducta'))
        if (!r.some(x => x.tabel === 'bransament')) r.push(randNou('bransament'))
        setDRanduri(r)
        if (existing.distributie_antet) setDAntet(existing.distributie_antet)
      }
      setExistingId(existing.id)
      setRaportSalvat(existing)
      setLucrari(existing.lucrari_efectuate || '')
      setMasini(existing.masini || '')
      setProbleme(existing.probleme || '')
      setSubcontractori(existing.subcontractori || '')
      setAprovizionare(existing.aprovizionare || '')
      setPlanMaine(existing.plan_maine || '')
      const ps = existing.personal_snapshot || {}
      setPersonal({ sudori: ps.sudori || 0, lacatusi: ps.lacatusi || 0, operatori: ps.operatori || 0, soferi: ps.soferi || 0, necalificati: ps.necalificati || 0, tesa: ps.tesa || 0, altii: ps.altii || 0 })
      setPersonalSursa('raport')
      // declarat_la = momentul declarării avariei (apăsarea ✕), judecat de server (R11 / R11b); lipsă în snapshot (client vechi) = începutul
      // zilei raportului, fixat ACUM în listă (nu la salvare), nu „acum” (review r7 P1: un moment nou ar face dintr-o resalvare după reparație o a doua avarie)
      const momentExisting = inceputZi(existing.data || zi)
      setUtilaje((existing.utilaje_snapshot || []).map(u => ({ active_id: u.active_id ?? null, cod: u.cod || '', nume: u.nume || '', tip: u.tip || null, ore: u.ore ?? null, km: u.km ?? null, ultima_alimentare: null, stare: u.stare || 'functional', motiv: u.motiv || '', alimentat: !!u.alimentat, manual: !u.cod && !u.active_id,
        declarat_la: u.stare === 'nefunctional' ? (u.declarat_la || momentExisting) : null })))
      const urls = []
      for (const p of (existing.poze || [])) {
        let s = null
        try { s = (await supabase.storage.from(BUCKET).createSignedUrl(p, 3600))?.data || null } catch { s = null }
        if (!viu()) return
        // N2 (audit teren): fără previzualizare ≠ fără poză — calea rămâne în raport (altfel salvarea scotea din raport pozele deja salvate)
        urls.push({ path: p, url: s?.signedUrl || null })
      }
      setPozeExistente(urls)
      setPoze([])
      aplicaCiorna(sid, zi, { lucrari: existing.lucrari_efectuate || '', masini: existing.masini || '', probleme: existing.probleme || '', subcontractori: existing.subcontractori || '',
        aprovizionare: existing.aprovizionare || '', planMaine: existing.plan_maine || '', blocuri: blocuriBaza }, cit.versiune)
      setIncarcat(`${sid}|${zi}`)
      setLoadingData(false)
      return
    }
    // ── Raport nou: pre-populare din pontaj + alimentări ──
    setExistingId(null); setPozeExistente([])
    // Personal azi; dacă azi nu e pontat, cifrele de ieri — dar SPUS pe ecran (T7); o citire picată nu devine „ieri” pe tăcute (L18)
    const rAzi = await supabase.from('v_pontaj_personal_santier').select('*').eq('site_id', sid).eq('data', zi).maybeSingle()
    if (!viu()) return
    let per = rAzi.error ? null : rAzi.data
    let sursa = rAzi.error ? 'eroare' : per ? 'azi' : 'gol'
    if (!rAzi.error && !per) {
      const ieri = new Date(new Date(zi + 'T12:00:00').getTime() - 86400000).toISOString().slice(0, 10)
      const r = await supabase.from('v_pontaj_personal_santier').select('*').eq('site_id', sid).eq('data', ieri).maybeSingle()
      if (!viu()) return
      if (r.error) sursa = 'eroare'
      else if (r.data) { per = r.data; sursa = 'ieri' }
    }
    setPersonal(per ? { sudori: per.sudori, lacatusi: per.lacatusi, operatori: per.operatori, soferi: per.soferi, necalificati: per.necalificati, tesa: per.tesa || 0, altii: per.altii } : { sudori: 0, lacatusi: 0, operatori: 0, soferi: 0, necalificati: 0, tesa: 0, altii: 0 })
    setPersonalSursa(sursa)

    // ── Utilaje + mașini pe șantier ──
    // Prezența se auto-întreține: pornim de la ULTIMUL raport al lucrării
    // (carry-forward — utilajul rămâne cât e pe șantier) + alimentările din
    // ultimele 14 zile (pt. utilaje/mașini nou-venite). Managerul bifează
    // funcțional + alimentat azi și scoate ce a plecat.
    const azo = zi
    const { data: prev } = await supabase.from('rapoarte_zilnice').select('data, utilaje_snapshot')
      .eq('site_id', sid).lt('data', azo).order('data', { ascending: false }).limit(1).maybeSingle()
    if (!viu()) return
    const { data: ut } = await supabase.from('v_active_santier_recent').select('*').eq('site_id', sid)
    if (!viu()) return
    const { map, dinAlimentariRecente } = combinaUtilaje({
      prevSnapshot: prev?.utilaje_snapshot, dataPrev: prev?.data || null, alimentari: ut, azi: azo,
    })
    // 3) „a mai fost văzut pe șantier?" — carry-forward-ul nu avea expirare, așa că
    // un utilaj intrat o dată în raport rămânea la infinit dacă nimeni nu-l scotea
    // (ex. compresoarele de probă: vin pentru probă, pleacă, dar rămâneau în listă).
    // Pentru cele care NU au alimentare în ultimele 14 zile căutăm ultima alimentare
    // pe ACEST șantier și marcăm/scoatem după vechime.
    const deVerificat = [...map.values()].filter(u => u.active_id && !dinAlimentariRecente.has(u.active_id))
    if (deVerificat.length) {
      const { data: vechi } = await supabase.from('logistica_alimentari')
        .select('active_id, data_alimentare').eq('site_id', sid)
        .in('active_id', deVerificat.map(u => u.active_id))
        .order('data_alimentare', { ascending: false })
      if (!viu()) return
      const ultima = {}
      for (const r of (vechi || [])) if (!ultima[r.active_id]) ultima[r.active_id] = r.data_alimentare
      for (const u of deVerificat) {
        const d = ultima[u.active_id]
        u.zileFaraDovada = d ? Math.round((new Date(azo) - new Date(d)) / 86400000) : null
        u.ultimaDovada = d || null
      }
    }
    // >PRAG_SCOATERE zile fără nicio dovadă → nu mai pre-completăm (se poate readăuga manual)
    const lista = [...map.values()].filter(u => !(u.dinRaport && u.zileFaraDovada != null && u.zileFaraDovada > PRAG_SCOATERE))
    // ── Logistica = sursa de adevăr pentru stare (decizie Razvan 04.08.2026) ──
    // Utilajul defect rămâne defect până când Logistica (Mitrache) îl pune înapoi
    // pe Functional — atunci reapare funcțional aici automat.
    const idsStare = lista.filter(u => u.active_id).map(u => u.active_id)
    if (idsStare.length) {
      const { data: st } = await supabase.from('logistica_active').select('id, stare').in('id', idsStare)
      if (!viu()) return
      const sMap = Object.fromEntries((st || []).map(x => [x.id, x.stare]))
      for (const u of lista) {
        if (!u.active_id || !sMap[u.active_id]) continue
        if (sMap[u.active_id] === 'Nefunctional') {
          u.stare = 'nefunctional'
          u.motiv = u.motiv || 'Nefuncțional în Logistica'
        } else {
          u.stare = 'functional'
          u.motiv = ''
        }
      }
    }
    // declarat_la (review r7 P1, „mereu completat”; Jakarinos r1 P1): purtat din raportul anterior (raportUtilaje.js); lipsă = începutul zilei
    // raportului anterior (de atunci putea fi văzută avaria), iar fără raport anterior (doar din Logistica) începutul zilei raportului de acum —
    // FIXAT aici, în listă: o reparație făcută după încărcare rămâne DUPĂ reper (R11b o vede), iar resalvarea nu-l regenerează. Nu „acum”:
    // un moment nou ar deschide tichet peste o reparație făcută între timp
    const momentPrev = inceputZi(prev?.data || zi)
    for (const u of lista) u.declarat_la = u.stare === 'nefunctional' ? (u.declarat_la || momentPrev) : null
    setUtilaje(lista)
    aplicaCiorna(sid, zi, { lucrari: '', masini: '', probleme: '', subcontractori: '', aprovizionare: '', planMaine: '', blocuri: blocuriBaza }, cit.versiune)
    setIncarcat(`${sid}|${zi}`)
    setLoadingData(false)
  }, [])

  useEffect(() => { if (siteId) loadSiteData(siteId, dataRaport) }, [siteId, dataRaport, loadSiteData])
  // la sfârșitul oricărei încărcări (reușite sau nu) formularul de pe ecran e „baza”: față de el se judecă „ai modificări nesalvate?”
  useEffect(() => { if (!loadingData) bazaRef.current = formularRef.current }, [loadingData])

  const setPers = (k, v) => setPersonal(p => ({ ...p, [k]: Math.max(0, parseInt(v) || 0) }))
  const setUtil = (idx, patch) => setUtilaje(list => list.map((u, i) => i === idx ? { ...u, ...patch } : u))
  const adaugaUtilajManual = () => setUtilaje(list => [...list, { active_id: null, cod: '', inmatriculare: '', nume: '', tip: null, ore: null, km: null, ultima_alimentare: null, stare: 'functional', motiv: '', alimentat: false, manual: true }])
  const stergeUtilaj = (idx) => setUtilaje(list => list.filter((_, i) => i !== idx))

  // Compresie client-side: telefoanele fac poze de 5-10 MB; le aducem la ~max 1600px
  // JPEG 80% (~200-400 KB) inainte de upload — mai rapid pe semnal slab, storage mic.
  const comprimaPoza = async (file) => {
    try {
      const bmp = await createImageBitmap(file)
      const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
      if (scale === 1 && file.size < 500 * 1024) return file
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(bmp.width * scale)
      canvas.height = Math.round(bmp.height * scale)
      canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.8))
      if (!blob) return file
      return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
    } catch {
      return file // format neacceptat de canvas (ex. HEIC pe unele browsere) → urcam originalul
    }
  }

  const onPoze = async (e) => {
    const files = Array.from(e.target.files || [])
    const gen = genRef.current        // lucrarea / ziua pentru care s-au ales pozele (L24)
    pozeInLucruRef.current += 1   // cât se comprimă, întoarcerea automată în meniu așteaptă (pozele nu sunt încă în formular)
    let comprimate
    try { comprimate = await Promise.all(files.map(comprimaPoza)) } finally { pozeInLucruRef.current -= 1 }
    // între timp s-a schimbat lucrarea / ziua (sau ecranul s-a închis): pozele alese pe A nu intră în formularul lui B
    if (!montatRef.current || gen !== genRef.current) return
    setPoze(p => [...p, ...comprimate].slice(0, Math.max(0, 12 - pozeExistente.length)))
  }
  const stergePoza = (i) => setPoze(p => p.filter((_, idx) => idx !== i))

  // Minim 4 poze la raport (Răzvan 05.09.2026: „dacă nu avem poze nu avem ce posta”). Excepție: zi fără
  // personal pe șantier (total 0 = ploaie / pauză / deplasare) — atunci raportul se închide și fără poze.
  const MIN_POZE = 4
  const nrPoze = pozeExistente.length + poze.length
  const totalPersonal = PERSONAL_CAT.reduce((s, c) => s + (personal?.[c.key] || 0), 0)
  const pozeOk = nrPoze >= MIN_POZE || totalPersonal === 0
  // semnătura ÎNTREGULUI formular: „s-a schimbat ceva după apăsare?” (aceleași câmpuri ca intenția salvării)
  const semnFormular = () => JSON.stringify({ lucrari, utilaje, personal, masini, probleme, subcontractori, aprovizionare, planMaine, distributie, dAntet, dRanduri,
    blocuri: blocuri.map(b => [b.unitateId, b.valori]), pozeEx: pozeExistente.map(x => x.path), poze: poze.map(f => [f.name, f.size, f.lastModified]) })
  formularRef.current = semnFormular()

  // T3: ciorna se scrie la fiecare schimbare (după o întârziere scurtă), DOAR pentru lucrarea + ziua încărcate (src/raportCiorna.js: rămâne
  // până o închide omul, până e identică cu ce s-a salvat confirmat — nimic altceva nu o șterge). Personalul, utilajele, distribuția și
  // pozele nu intră în ciornă.
  const cheieCiorna = uid && siteId && incarcat === `${siteId}|${dataRaport}` ? cheiaCiorna(uid, siteId, dataRaport) : null
  const continutCurent = () => ({ lucrari, masini, probleme, subcontractori, aprovizionare, planMaine, blocuri })
  const semnCiorna = JSON.stringify(continutCurent())
  versiuneRef.current = versiune
  useEffect(() => {
    const b = ciornaBazaRef.current
    if (!cheieCiorna || b?.cheie !== cheieCiorna) return
    const continut = continutCurent()
    // o ciornă pe altă versiune își așteaptă omul („Folosește ciorna” / „Renunț”): până alege, nu se scrie nimic peste ea
    if (ciornaVeche) { ultimRef.current = null; return }
    const c = citesteCiorna(storageCiorna(), cheieCiorna)
    // ciorna de pe telefon e deja exact asta (de ex. tocmai a fost reluată) = nu se rescrie (își păstrează momentul); nimic schimbat față de ce e
    // pe server, nicio ciornă și nimic în așteptare = nimic de păstrat (altfel orice deschidere ar lăsa o ciornă)
    if (c ? egalCiorna(continut, c.continut) : (egalCiorna(continut, b.server) && !ultimRef.current)) { ultimRef.current = null; return }
    ultimRef.current = { cheie: cheieCiorna, continut, versiune: versiuneRef.current }
    const t = setTimeout(scrieUltima, 300)
    return () => clearTimeout(t)
  }, [cheieCiorna, semnCiorna])   // eslint-disable-line react-hooks/exhaustive-deps
  // la plecarea de pe lucrare / zi sau din ecran, ce aștepta să fie scris se scrie imediat (o schimbare rapidă nu pierde ultimele litere)
  useEffect(() => scrieUltima, [cheieCiorna])   // eslint-disable-line react-hooks/exhaustive-deps
  // „Renunț la ciornă” (review r1 P2): scoate DOAR ce a venit din ciornă — textele și cantitățile revin la ce e pe server (salvat); pozele noi,
  // personalul și utilajele, care nu fac parte din ciornă, rămân cum le-a lăsat omul (înainte: reîncărcarea întregului formular le pierdea)
  const renuntaCiorna = () => {
    if (cheieCiorna) stergeCiorna(storageCiorna(), cheieCiorna)
    ultimRef.current = null; setCiornaNescrisa(false)
    const b = ciornaBazaRef.current
    if (ciornaReluata && b?.server) puneInFormular(continutCiorna(b.server))   // ciorna „veche” nu era în formular: nimic de scos
    setCiornaReluata(null); setCiornaVeche(null)
  }
  // ciorna de pe altă versiune a raportului, aleasă de om peste ce e salvat: devine formularul și ciornă pe versiunea de acum (același moment)
  const folosesteCiorna = () => {
    const c = ciornaVeche
    if (!c) return
    if (cheieCiorna) setCiornaNescrisa(scrieCiorna(storageCiorna(), cheieCiorna, c.continut, versiune, c.la) !== 'scris')
    setCiornaVeche(null); puneInFormular(c.continut); setCiornaReluata({ la: c.la })
  }

  const trimite = async () => {
    if (!siteId) { setMsg({ ok: false, text: 'Alege lucrarea' }); return }
    if (distributie) {
      const erori = valideaza(dRanduri)
      if (erori.length) { setMsg({ ok: false, text: 'Raport lucrări: ' + erori.slice(0, 3).join(' · ') + (erori.length > 3 ? ` (+${erori.length - 3})` : '') }); return }
    }
    // cantitățile pe obiecte: aceleași reguli ca serverul, verificate ÎNAINTE de orice scriere (nimic nu se salvează pe jumătate)
    const deSalvat = activitati.length ? liniiDinBlocuri(blocuri, { activitati, unitati }) : null
    if (deSalvat?.erori.length) { setMsg({ ok: false, text: 'Cantități: ' + deSalvat.erori.slice(0, 3).join(' · ') + (deSalvat.erori.length > 3 ? ` (+${deSalvat.erori.length - 3})` : '') }); return }
    if (incarcat !== `${siteId}|${dataRaport}`) { setMsg({ ok: false, text: 'Raportul pentru lucrarea și ziua alese încă se încarcă — așteaptă o clipă și trimite din nou.' }); return }
    if (versiune == null) { setMsg({ ok: false, text: 'Raportul salvat deja pe această zi nu s-a putut citi — alege din nou data ca să-l reîncarci, apoi salvează.' }); return }
    if (!pozeOk) { setMsg({ ok: false, text: `Raportul se trimite cu minim ${MIN_POZE} poze de pe șantier (ai ${nrPoze}). Pozele ajung pe pagina firmei — fă-le cu lucrarea executată corect.` }); return }
    setSaving(true); setMsg(null)
    // o salvare NOUĂ pornește: ce era confirmat până acum nu mai e „ultima încercare” (serverul poate ajunge pe alt conținut chiar dacă
    // răspunsul se pierde) — „Reîncearcă tichetele” se pune la loc doar la răspunsul confirmat al ACESTEI salvări (r63 P1-1)
    setDupaSalvare(null); clearTimeout(inapoiRef.current)
    // formularul pentru care se salvează (L24): un rezultat întârziat nu se aplică peste altă lucrare / altă zi încărcată între timp
    const genSalvare = genRef.current
    const semnTrimis = semnFormular()   // formularul la apăsare: după salvare, o modificare față de el readuce „Actualizează raportul”
    // T3: ce pleacă acum spre server (textele și cantitățile la apăsare): după confirmare, ciorna de pe telefon se șterge DOAR dacă e identică cu asta
    const continutTrimis = continutCurent()
    const cheieSalv = uid ? cheiaCiorna(uid, siteId, dataRaport) : null
    // ce aștepta la întârziere se scrie ACUM (nu la confirmare: atunci ar putea acoperi ce a scris între timp altă filă)
    scrieUltima()
    // review r1 P1: contul se verifică înaintea FIECĂREI scrieri (fiecare poză, după poze, salvarea, tichetele); alt cont = oprire, nimic trimis
    const verificaContul = async () => {
      const cont = await contTot()
      if (cont === 'da') return
      if (cont === 'nestiut') throw new Error(CONT_NESTIUT)
      if (montatRef.current) inchideContul()
      throw new Error(CONT_SCHIMBAT)
    }
    try {
      // aceeași intenție (nimic schimbat în formular după o eroare de rețea) = aceeași cheie și același conținut, fără a reurca pozele (L04 / L05)
      const semn = JSON.stringify({ siteId, dataRaport, versiune, formular: semnTrimis })
      let intentie = intentieRef.current?.semn === semn ? intentieRef.current : null
      if (!intentie) {
        // T2 (audit teren): pozele noi se urcă TOATE înaintea salvării. Fiecare primește calea o singură dată (ținută pe fișier), o urcare
        // picată (semnal slab) se reia pe aceeași cale la următoarea apăsare, iar cele urcate (și cele urcate de o salvare anterioară din acest
        // ecran) nu se mai urcă — altfel „Actualizează raportul” ar pune aceeași poză de două ori în raport. Cu poze picate raportul NU se
        // salvează (nimic trimis) și omul află câte au rămas; un răspuns pierdut după care fișierul ajunsese totuși = „există deja” = urcată.
        const picate = []
        for (const f of poze) {
          let u = urcateRef.current.get(f)
          if (u?.gata) continue
          if (!u) {
            const ext0 = String(f.name || '').includes('.') ? f.name.split('.').pop().toLowerCase() : ''
            const ext = /^[a-z0-9]{1,5}$/.test(ext0) ? ext0 : 'jpg'   // numele fișierului nu intră în cale (doar o extensie scurtă, curată)
            // review r1 (409 = calea există, nu „același fișier”): numele e un UUID aleatoriu (122 de biți) ales O DATĂ pentru ACEST fișier și ținut
            // pe el (urcateRef), deci pe calea lui nu poate exista altă poză; un 409 pe ea vine doar din urcarea ei anterioară cu răspuns pierdut.
            // Înainte: ora în ms + 6 caractere aleatorii — două poze diferite (alt telefon, aceeași lucrare și zi) puteau, teoretic, primi aceeași cale.
            u = { path: `${siteId}/${dataRaport}/${crypto.randomUUID()}.${ext}`, gata: false }
            urcateRef.current.set(f, u)
          }
          await verificaContul()   // înaintea fiecărei poze (o excepție aici oprește tot: nimic din ce urmează nu pleacă)
          try {
            const { error } = await supabase.storage.from(BUCKET).upload(u.path, f, { contentType: f.type || 'image/jpeg', upsert: false })
            if (!error || eDejaUrcata(error)) u.gata = true; else picate.push(f)
          } catch { picate.push(f) }
        }
        if (picate.length) {
          throw new Error(`${picate.length} din ${poze.length} ${poze.length === 1 ? 'poză nouă' : 'poze noi'} nu au urcat (${picate.map(f => `„${f.name}”`).join(', ')}; semnal slab?). Raportul NU s-a salvat. Când ai semnal, apasă din nou: se urcă doar pozele rămase, apoi raportul.`)
        }
        // pozele deja salvate (la editare) + cele noi, urcate mai sus
        const pozePaths = [...pozeExistente.map(p => p.path), ...poze.map(f => urcateRef.current.get(f).path)]
        const totalPers = PERSONAL_CAT.reduce((s, c) => s + (personal?.[c.key] || 0), 0)
        // momentul declarării unei avarii (apăsarea ✕: ✓ → ✕ sau ✕ din nou) rămâne în snapshot: după el judecă serverul, la orice re-editare /
        // reluare, dacă un tichet închis înseamnă „reparat între timp” (R11 / R11b). E pus în listă la ✕ / la încărcare (raport salvat, raport
        // anterior, Logistica) și se trimite ca atare — MEREU completat (review r7 P1), niciodată „acum” (Jakarinos r1 P1: un moment luat la
        // salvare ar cădea după o reparație făcută între încărcare și salvare); plasa de siguranță = începutul zilei raportului
        const declaratLa = u => (u.stare !== 'nefunctional' ? null : (u.declarat_la || inceputZi(dataRaport)))
        // vremea la momentul raportului (din meteo_cache, Xweather) — dovadă pentru zilele nelucrate pe motive meteo
        let meteoSnap = null
        // TKT-0135: meteo_cache tine DOAR vremea curenta — pe un raport backdatat ar fi o dovada falsa, deci il sarim.
        if (dataRaport === azi())
        try { const { data: mc } = await supabase.from('meteo_cache').select('curent, alerte, actualizat_la').eq('site_id', siteId).maybeSingle(); if (mc?.curent) meteoSnap = { ...mc.curent, alerte: (mc.alerte || []).map(a => a.titlu), sursa_la: mc.actualizat_la } } catch { /* fără meteo */ }
        intentie = {
          semn, cheie: crypto.randomUUID(), site: siteId, data: dataRaport, versiune,
          antet: {
            sef_santier: profile?.name || null,
            lucrari_efectuate: lucrari.trim() || null,
            utilaje_snapshot: utilaje.map(u => ({ active_id: u.active_id ?? null, cod: u.cod, inmatriculare: u.inmatriculare || null, nume: u.nume, tip: u.tip || null, ore: u.ore ?? null, km: u.km ?? null, stare: u.stare, motiv: u.motiv || null, alimentat: !!u.alimentat, declarat_la: declaratLa(u) })),
            personal_snapshot: { ...personal, total: totalPers },
            masini: masini.trim() || null,
            probleme: probleme.trim() || null,
            subcontractori: subcontractori.trim() || null,
            aprovizionare: aprovizionare.trim() || null,
            plan_maine: planMaine.trim() || null,
            poze: pozePaths,
            meteo: meteoSnap,
            ...(distributie ? { distributie_antet: dAntet.trim() || null } : {}),
          },
          // proiect cu activități: liniile se înlocuiesc; altfel nu se ating (null)
          linii: proiectId && deSalvat ? deSalvat.linii : null,
          // distribuția gaze: în ACEEAȘI salvare atomică, sub același CAS (review r3 P1-2); altfel nu se atinge (null)
          distributie: distributie ? pentruSalvare(dRanduri, null).map(({ raport_id, ...x }) => x) : null,
        }
        intentieRef.current = intentie
      }
      // după urcarea pozelor (care poate dura minute pe semnal slab) și înaintea salvării: tot contul ecranului (și la reluarea unei intenții)
      await verificaContul()
      // ── antetul + cantitățile pe obiecte (20261208a): o singură tranzacție pe server, CAS pe versiune, cheie per intenție ──
      const { data: rs, error: rsErr } = await supabase.rpc('fn_raport_zilnic_salveaza', {
        p_site: intentie.site, p_data: intentie.data, p_antet: intentie.antet, p_linii: intentie.linii, p_distributie: intentie.distributie,
        p_versiune: intentie.versiune, p_cheie: intentie.cheie })
      if (rsErr) {
        // refuz cu cod SQL = tranzacția s-a anulat (determinat): o încercare nouă face o intenție nouă; altfel (rețea) rămâne pentru reluare
        if (/^[0-9A-Z]{5}$/.test(rsErr.code || '')) intentieRef.current = null
        throw rsErr
      }
      intentieRef.current = null
      if (rs?.ok !== true) throw new Error(rs?.motiv === 'conflict'
        ? 'Între timp altcineva a salvat acest raport (alt telefon). Alege din nou data ca să vezi ce e salvat, apoi completează.'
        : 'Raportul nu s-a salvat (răspuns neașteptat).')
      // reluarea unei salvări deja înregistrate, după care altcineva a salvat raportul: NU se mai scrie nimic peste (distribuția, tichetele);
      // se reîncarcă starea de pe server (L05; review r2 P1-3). Dacă nimeni n-a salvat între timp, se continuă restul aceleiași intenții.
      if (rs.duplicat === true && rs.versiune_curenta !== rs.versiune) {
        // fără reîncărcare automată (r5): ce e pe ecran rămâne; versiunea veche din stare = „Actualizează” e refuzat de CAS până la reîncărcare
        throw new Error('Salvarea fusese deja înregistrată, dar între timp altcineva a modificat raportul. Nimic nu s-a schimbat pe ecran: alege din nou data ca să vezi ce e salvat acum, apoi completează.')
      }
      if (genSalvare === genRef.current) {
        setVersiune(rs.versiune); setExistingId(rs.raport_id)
        bazaRef.current = semnTrimis   // formularul trimis e acum salvat (confirmat): nu mai e „modificare nesalvată”
        if (ciornaBazaRef.current?.cheie === cheieSalv) ciornaBazaRef.current = { ...ciornaBazaRef.current, server: continutTrimis }   // de acum, „ce e pe server” = ce s-a salvat
      }
      // T3: salvarea e confirmată de server → ce s-a trimis e pe server. Ciorna de pe telefon se șterge DOAR dacă e identică cu ce s-a salvat;
      // altfel rămâne (și dacă omul a ieșit între timp din ecran). Ce aștepta la întârziere: egal cu ce s-a trimis = nu mai are ce scrie (nu
      // acoperă ce a scris între timp altă filă), diferit = e ultima alegere a omului de aici și se scrie. „Rămasă” = o ciornă pe versiunea de la
      // care s-a trimis, diferită de ce s-a trimis (ce s-a modificat după apăsare): o ciornă pe altă versiune își așteaptă omul la redeschidere.
      const ciornaRamasa = (() => {
        if (!cheieSalv) return false
        const p = ultimRef.current
        // ce aștepta e chiar ce s-a salvat confirmat: nimic de păstrat pe telefon (nici avertismentul „nu se poate păstra” nu mai e adevărat)
        if (p && p.cheie === cheieSalv && egalCiorna(p.continut, continutTrimis)) { ultimRef.current = null; if (montatRef.current && genSalvare === genRef.current) setCiornaNescrisa(false) } else scrieUltima()
        const st = storageCiorna(), c = citesteCiorna(st, cheieSalv)
        if (!c || egalCiorna(c.continut, continutTrimis)) { stergeCiorna(st, cheieSalv); return false }
        return c.versiune === intentie.versiune
      })()
      // ── Tichetele automate (utilaj defect → mecanic + Probleme Parc; aprovizionare → Achiziții): pe SERVER (20270323a) ──
      // O singură funcție atomică, idempotentă pe (raport, fel, utilaj), care citește raportul SALVAT (nu formularul de acum); regulile
      // R1–R12 în docs/RAPORT_ZILNIC_TICHETE.md. O eroare aici NU strică raportul (deja salvat): mesajul spune că tichetele nu sunt
      // confirmate și oferă „Reîncearcă tichetele”. Se cheamă și dacă omul a ieșit din ecran (salvarea merge până la capăt); răspunsul
      // atinge ecranul doar dacă e montat și tot pe această lucrare / zi (L24).
      await ticheteDupaSalvare({ raportId: rs.raport_id, prefix: existingId ? '✅ Raport actualizat!' : '✅ Raport trimis cu succes!', gen: genSalvare, semnTrimis, versiuneSalvata: rs.versiune, ramasa: ciornaRamasa })
    } catch (e) {
      if (montatRef.current) setMsg({ ok: false, text: 'Eroare: ' + (e.message || e) })
    } finally { if (montatRef.current) setSaving(false) }
  }

  // review r1 P1: alt cont în sesiune = formularul primului cont nu mai există pe ecran (nici textul, nici pozele, nici butonul de trimitere)
  if (contPierdut) return (
    <Shell>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <button onClick={onBack} style={{ background: G.surface, border: `1px solid ${G.border}`, color: G.text, borderRadius: 10, width: 40, height: 40, fontSize: 18, cursor: 'pointer' }}>←</button>
        <div style={{ fontSize: 20, fontWeight: 800, color: G.text }}>📋 Raport zilnic</div>
      </div>
      <div role="alert" style={{ ...notaWarn, fontSize: 14, lineHeight: 1.5 }}>
        🔒 Contul cu care ești conectat s-a schimbat. Formularul contului anterior a fost închis: ce scrisese rămâne pe acest telefon doar pentru
        contul lui, iar o salvare pornită înainte nu continuă sub contul nou. Redeschide pagina ca să lucrezi cu contul curent.
      </div>
      <button onClick={() => { try { window.location.reload() } catch { /* fără reîncărcare: omul redeschide pagina */ } }}
        style={{ width: '100%', marginTop: 12, padding: 14, background: G.surface, border: `1px solid ${G.border}`, color: G.text, borderRadius: 10, fontSize: 15, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
        🔄 Redeschide pagina
      </button>
    </Shell>
  )

  return (
    <Shell>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: saving ? 8 : 20 }}>
        <button onClick={onBack} style={{ background: G.surface, border: `1px solid ${G.border}`, color: G.text, borderRadius: 10, width: 40, height: 40, fontSize: 18, cursor: 'pointer' }}>←</button>
        <div>
          <div style={{ fontSize: 20, fontWeight: 800, color: G.text }}>📋 Raport zilnic</div>
          <div style={{ fontSize: 13, color: G.muted }}>{fmtDate(dataRaport)}{dataRaport !== azi() ? ' · zi anterioară' : ''}</div>
        </div>
      </div>
      {/* salvarea pornită merge până la capăt și dacă omul iese (audit teren: ieșirea cu pozele pe jumătate urcate lăsa omul fără niciun cuvânt) */}
      {saving && <div role="status" style={{ ...notaWarn, marginBottom: 14 }}>⏳ Se salvează raportul (pozele urcă, apoi raportul). Dacă ieși din ecran, salvarea merge mai departe; verifică apoi că raportul apare salvat.</div>}

      {/* TKT-0135: ziua raportului (implicit azi, max ZILE_INAPOI zile în urmă, fără viitor) */}
      <div style={{ marginBottom: 18 }}>
        <label style={labelStyle}>Ziua raportului</label>
        <input type="date" value={dataRaport} min={minData()} max={azi()} disabled={saving}
          onChange={e => schimbaZiua(e.target.value || azi())}
          style={{ ...inputStyle }} />
        {dataRaport !== azi() && (
          <div style={{ marginTop: 6, fontSize: 12, color: G.yellow, fontWeight: 600 }}>
            ⚠️ Completezi raportul pentru {fmtDate(dataRaport)}, nu pentru azi.
          </div>
        )}
      </div>

      {/* Alege lucrarea */}
      <div style={{ marginBottom: 18 }}>
        <label style={labelStyle}>Lucrarea</label>
        <select value={siteId || ''} disabled={saving} onChange={e => schimbaLucrarea(Number(e.target.value) || null)} style={{ ...inputStyle, appearance: 'none' }}>
          <option value="">— alege lucrarea —</option>
          {sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        {siteId && <div style={{ marginTop: 8 }}><MeteoBadge siteId={siteId} /></div>}
        {/* vremea ZILEI raportului (20261221a): rezumatul Vaisala Xweather, preluat automat după miezul nopții; nimic de completat */}
        {siteId && <MeteoZiXweather siteId={siteId} data={dataRaport} compact />}
      </div>

      {siteId && (loadingData ? (
        <div style={{ color: G.dim, textAlign: 'center', padding: 30 }}>Se încarcă datele lucrării…</div>
      ) : (
        <>
          {existingId && (
            <div style={{ padding: '10px 14px', borderRadius: 10, marginBottom: 16, background: G.yellow + '22', color: G.yellow, fontSize: 13, fontWeight: 600, textAlign: 'center' }}>
              {`✏️ Există deja raport pe ${fmtDate(dataRaport)} pentru această lucrare — îl editezi (nu se creează duplicat).`}
            </div>
          )}
          {/* review r1 P2: telefonul refuză să păstreze ciorna (plin / blocat / mod privat) — omul trebuie să știe înainte să deschidă camera */}
          {ciornaNescrisa && (
            <div role="alert" style={notaErr}>⚠️ Textul nu se poate păstra pe telefon; salvează raportul înainte să faci poze (dacă telefonul închide pagina când pornește camera, ce ai scris se pierde).</div>
          )}
          {/* T3: formularul a pornit din ciorna păstrată pe telefon (nu din ce e pe server) — omul vede asta și poate renunța la ea */}
          {ciornaReluata && (
            <div role="status" style={{ ...notaWarn, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <span>✍️ Am reluat ce scriseseși la {etichetaMoment(ciornaReluata.la)} și nu apucaseși să trimiți (păstrat pe telefon: textele și cantitățile; personalul și utilajele sunt cele de acum).</span>
              <button onClick={renuntaCiorna} disabled={saving} style={butonNota}>Renunț la ciornă</button>
            </div>
          )}
          {/* ciorna e pe ALTĂ versiune a raportului (salvat între timp de pe alt telefon sau de aici): nu se pune singură peste ce e salvat — omul alege */}
          {ciornaVeche && (
            <div role="status" style={notaWarn}>
              <div>✍️ Ai pe telefon o ciornă de la {etichetaMoment(ciornaVeche.la)}, dar raportul a fost salvat între timp (de pe alt telefon sau de tine). Ce vezi acum e ce e salvat. „Folosește ciorna” pune textele și cantitățile din ciornă în locul celor salvate (nu le îmbină). Până alegi, ce scrii aici nu se păstrează pe telefon.</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button onClick={folosesteCiorna} disabled={saving} style={butonNota}>Folosește ciorna</button>
                <button onClick={renuntaCiorna} disabled={saving} style={butonNota}>Renunț la ciornă</button>
              </div>
            </div>
          )}
          {/* rezumatul raportului salvat (20261216a): de copiat pe WhatsApp; o corectură mărește versiunea, deci formularul o preia (CAS) */}
          {raportSalvat && 'rezumat_sursa' in raportSalvat && (
            <Section title="📝 Rezumat (pentru WhatsApp / director)" hint="al raportului salvat">
              <RubricaRezumat raport={raportSalvat} poateEdita={!saving} compact
                onActualizat={((genRandare) => (row) => {
                  // doar pentru formularul în care a pornit corectura: altă lucrare / zi între timp = versiunea lui nu se atinge (CAS-ul rămâne valid)
                  if (genRandare !== genRef.current || row.id !== existingId) return
                  setRaportSalvat(r => (r && r.id === row.id ? { ...r, ...row } : r))
                  if (Number.isInteger(row.versiune_salvare)) setVersiune(row.versiune_salvare)
                })(genRef.current)} />
            </Section>
          )}
          {/* Personal auto din pontaj */}
          <Section title="👷 Personal (din pontaj)" hint="completat automat — ajustează dacă e cazul">
            {/* T7 (audit teren): cifrele de ieri / lipsă / necitite se SPUN, nu trec drept pontajul zilei */}
            {personalSursa === 'ieri' && <div role="status" style={notaWarn}>⚠️ Pontajul de {fmtDate(dataRaport)} nu e făcut încă: cifrele de mai jos sunt din pontajul de IERI. Verifică-le înainte să trimiți.</div>}
            {personalSursa === 'gol' && <div role="status" style={notaWarn}>Niciun pontaj pe această zi (nici ieri): cifrele pornesc de la 0 — completează-le tu.</div>}
            {personalSursa === 'eroare' && <div role="status" style={notaErr}>Pontajul nu s-a putut citi: cifrele pornesc de la 0 — completează-le tu sau redeschide raportul.</div>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {PERSONAL_CAT.map(c => (
                <div key={c.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, background: G.bg, border: `1px solid ${G.border2}`, borderRadius: 10, padding: '8px 12px' }}>
                  <span style={{ fontSize: 13, color: G.text }}>{c.label}</span>
                  <input type="number" min="0" value={personal?.[c.key] ?? 0} onChange={e => setPers(c.key, e.target.value)}
                    style={{ width: 48, textAlign: 'center', background: G.surface2, border: `1px solid ${G.border2}`, color: G.text, borderRadius: 8, padding: '6px', fontSize: 16, fontWeight: 700 }} />
                </div>
              ))}
            </div>
            <div style={{ textAlign: 'right', marginTop: 8, fontSize: 13, color: G.muted }}>
              Total: <strong style={{ color: G.green }}>{PERSONAL_CAT.reduce((s, c) => s + (personal?.[c.key] || 0), 0)}</strong> persoane
            </div>
          </Section>

          {/* Utilaje + mașini pe șantier (prezență cu carry-forward) */}
          <Section title="🚜 Utilaje și mașini pe șantier" hint="rămân pe șantier zi de zi — scoate ce a plecat">
            {utilaje.length === 0 ? (
              <div style={{ color: G.dim, fontSize: 13, fontStyle: 'italic', padding: '6px 0' }}>Niciun utilaj/mașină pe lucrare. Adaugă manual ↓</div>
            ) : utilaje.map((u, i) => {
              const ctx = oreKm(u)
              const suspect = u.dinRaport && u.zileFaraDovada != null && u.zileFaraDovada >= PRAG_ATENTIE
              return (
              <div key={i} style={{ background: G.bg, border: `1px solid ${suspect ? G.yellow + '77' : G.border2}`, borderRadius: 10, padding: 10, marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {u.manual ? (
                      <input placeholder="Nume utilaj / mașină" value={u.nume} onChange={e => setUtil(i, { nume: e.target.value })} style={{ ...inputStyle, padding: '6px 10px', fontSize: 14 }} />
                    ) : (
                      <>
                        <div style={{ fontSize: 14, fontWeight: 700, color: G.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tipIcon(u.tip)} {u.nume}</div>
                        <div style={{ fontSize: 11, color: G.dim }}>{[u.cod, u.inmatriculare, ctx, u.ultima_alimentare ? `alim. ${fmtDate(u.ultima_alimentare)}` : (u.dinRaport ? 'din raport anterior' : '')].filter(Boolean).join(' · ')}</div>
                      </>
                    )}
                  </div>
                  <button onClick={() => stergeUtilaj(i)} title="Scoate de pe șantier" style={{ background: 'transparent', border: 'none', color: G.dim, fontSize: 18, cursor: 'pointer', lineHeight: 1, padding: '2px 4px' }}>×</button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8, alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ fontSize: 11, color: G.muted }}>Funcțional:</span>
                    <button onClick={() => setUtil(i, { stare: 'functional', motiv: '', declarat_la: null })} style={stareBtn(u.stare === 'functional', G.green)}>✓</button>
                    {/* apăsat de om = avarie declarată ACUM (și pe un utilaj deja ✕: „alt defect” după o reparație, R11); momentul e cel al
                        APĂSĂRII, nu al salvării: o reparație închisă de mecanic între apăsare și salvare rămâne reparație (R11b) */}
                    <button onClick={() => setUtil(i, { stare: 'nefunctional', declarat_la: new Date().toISOString() })} style={stareBtn(u.stare === 'nefunctional', G.red)}>✕</button>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ fontSize: 11, color: G.muted }}>Alimentat azi:</span>
                    <button onClick={() => setUtil(i, { alimentat: true })} style={stareBtn(u.alimentat === true, G.blue)}>DA</button>
                    <button onClick={() => setUtil(i, { alimentat: false })} style={stareBtn(u.alimentat === false, G.dim)}>NU</button>
                  </div>
                </div>
                {suspect && (
                  <div style={{ marginTop: 8, padding: '7px 10px', background: G.yellow + '18', borderRadius: 8, fontSize: 12, color: G.yellow, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span>⚠️ Fără alimentare de {u.zileFaraDovada} zile — mai e pe șantier?</span>
                    <button onClick={() => stergeUtilaj(i)} style={{ background: G.yellow + '28', border: `1px solid ${G.yellow}55`, color: G.yellow, borderRadius: 7, padding: '4px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' }}>Scoate</button>
                  </div>
                )}
                {u.stare === 'nefunctional' && (
                  <input placeholder="Ce problemă are?" value={u.motiv} onChange={e => setUtil(i, { motiv: e.target.value })}
                    style={{ ...inputStyle, padding: '8px 10px', fontSize: 14, marginTop: 8 }} />
                )}
              </div>
            )})}
            <button onClick={adaugaUtilajManual} style={{ background: 'transparent', border: `1px dashed ${G.border2}`, color: G.muted, borderRadius: 10, padding: '10px', width: '100%', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', marginTop: 4 }}>
              + Adaugă utilaj / mașină manual
            </button>
          </Section>

          {actErr && <div style={notaErr}>Activitățile proiectului nu s-au putut citi: {actErr}</div>}
          {/* Cantități pe obiecte (Faza 5 pas 3; 20261208a: legate de deviz, mai multe obiecte pe raport) */}
          {activitati.length > 0 && (
            <Section title="📏 Cantități pe obiecte" hint="doar ce s-a lucrat azi — restul lasă gol">
              {tinteErr && <div style={notaWarn}>Țintele din deviz nu s-au putut citi ({tinteErr}) — poți scrie cantitățile, dar fără „rest”.</div>}
              {liniiErr && <div style={notaErr}>Cantitățile salvate pe acest raport nu s-au putut citi ({liniiErr}). Alege din nou data ca să le reîncarci.</div>}
              {blocuri.map(b => (
                <BlocObiect key={b.cheie} bloc={b} activitati={activitati} unitati={unitati} tinte={tinte} nodZi={nodZi}
                  ocupate={blocuri.filter(x => x.cheie !== b.cheie).map(x => x.unitateId)} poateSterge={blocuri.length > 1}
                  onChange={patch => setBlocuri(list => list.map(x => (x.cheie === b.cheie ? { ...x, ...patch } : x)))}
                  onSterge={() => setBlocuri(list => list.filter(x => x.cheie !== b.cheie))} />
              ))}
              {unitati.some(u => u.activ !== false && !blocuri.some(x => x.unitateId === Number(u.id))) && (
                <button onClick={() => setBlocuri(list => [...list, blocNou(unitati.find(u => u.activ !== false && !list.some(x => x.unitateId === Number(u.id)))?.id ?? null)])}
                  style={{ background: 'transparent', border: `1px dashed ${G.border2}`, color: G.blue, borderRadius: 10, padding: '10px', width: '100%', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                  + alt obiect
                </button>
              )}
            </Section>
          )}

          {distributie && (
            <SectiuneDistributie antet={dAntet} setAntet={setDAntet} randuri={dRanduri} setRanduri={setDRanduri}
              unitati={unitati.filter(u => (u.tip || 'tronson') === 'tronson')} data={dataRaport} lucrare={siteName} />
          )}

          {/* Activități + text */}
          <Section title="🔧 Lucrări efectuate" hint={activitati.length ? 'detalii libere (opțional)' : 'scrie sau lipește din WhatsApp'}>
            <textarea value={lucrari} onChange={e => setLucrari(e.target.value)} rows={5} placeholder="Ce s-a lucrat azi…" style={{ ...inputStyle, resize: 'vertical', fontSize: 15 }} />
          </Section>

          <Section title="🤝 Subcontractori" hint="ce au lucrat azi subcontractorii (opțional)">
            <textarea value={subcontractori} onChange={e => setSubcontractori(e.target.value)} rows={3} placeholder="ex: Rominsta — Sudură obiecte speciale TR10 – 2 buc; Lansat TR10 – 147 m" style={{ ...inputStyle, resize: 'vertical', fontSize: 15 }} />
          </Section>

          <Section title="🛒 Aprovizionare materiale" hint="ce trebuie comandat — ajunge automat la Kostas (Achiziții)">
            <textarea value={aprovizionare} onChange={e => setAprovizionare(e.target.value)} rows={3} placeholder="ex: electrozi E7018 – 50 kg; discuri polizat 125mm – 30 buc; geotextil – 200 mp" style={{ ...inputStyle, resize: 'vertical', fontSize: 15 }} />
          </Section>

          <Section title="🚗 Mașini (probleme)">
            <textarea value={masini} onChange={e => setMasini(e.target.value)} rows={2} placeholder="Probleme la mașini (opțional)…" style={{ ...inputStyle, resize: 'vertical', fontSize: 15 }} />
          </Section>

          <Section title="⚠️ Probleme / Observații">
            <textarea value={probleme} onChange={e => setProbleme(e.target.value)} rows={3} placeholder="Probleme întâmpinate (opțional)…" style={{ ...inputStyle, resize: 'vertical', fontSize: 15 }} />
          </Section>

          <Section title="📅 Plan pentru mâine">
            <textarea value={planMaine} onChange={e => setPlanMaine(e.target.value)} rows={3} placeholder="Ce se face mâine…" style={{ ...inputStyle, resize: 'vertical', fontSize: 15 }} />
          </Section>

          {/* Poze */}
          <Section title="📷 Poze" hint={`${nrPoze}/12 · minim ${MIN_POZE}`}>
            {!pozeOk && <div style={{ padding: '8px 10px', borderRadius: 8, marginBottom: 10, background: G.red + '22', color: G.red, fontSize: 13, fontWeight: 600 }}>Mai ai nevoie de {MIN_POZE - nrPoze} {MIN_POZE - nrPoze === 1 ? 'poză' : 'poze'}. Pozele din raport ajung pe pagina de Facebook a firmei: lucrare executată corect, echipă cu EIP, fără fețe în prim-plan, fără numere de mașini, fără documente.</div>}
            {pozeExistente.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 10 }}>
                {pozeExistente.map((p, i) => (
                  <div key={p.path} style={{ position: 'relative', aspectRatio: '1', borderRadius: 10, overflow: 'hidden', border: `1px solid ${G.border2}` }}>
                    {/* N2: poza salvată rămâne în raport și când previzualizarea nu s-a putut încărca (semnal slab) */}
                    {p.url ? <img src={p.url} alt="" onError={() => setPozeExistente(list => list.map(x => (x.path === p.path ? { ...x, url: null } : x)))} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      : <div title={p.path} style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 6, boxSizing: 'border-box', background: G.surface2, color: G.muted, fontSize: 11, lineHeight: 1.3 }}>📷 poză salvată (previzualizarea nu s-a încărcat)</div>}
                    <button onClick={() => setPozeExistente(list => list.filter((_, idx) => idx !== i))} style={{ position: 'absolute', top: 4, right: 4, background: 'rgba(0,0,0,.7)', color: 'white', border: 'none', borderRadius: '50%', width: 24, height: 24, fontSize: 14, cursor: 'pointer', lineHeight: 1 }}>×</button>
                  </div>
                ))}
              </div>
            )}
            {/* Două intrări separate: cu capture = deschide camera; fără = lasă galeria */}
            <div style={{ display: 'flex', gap: 8 }}>
              <label style={{ flex: 1, background: G.surface2, border: `1px dashed ${G.border2}`, borderRadius: 12, padding: '18px 8px', textAlign: 'center', cursor: 'pointer', color: G.muted, fontSize: 14 }}>
                📷 Fă poză
                <input type="file" accept="image/*" capture="environment" onChange={onPoze} style={{ display: 'none' }} />
              </label>
              <label style={{ flex: 1, background: G.surface2, border: `1px dashed ${G.border2}`, borderRadius: 12, padding: '18px 8px', textAlign: 'center', cursor: 'pointer', color: G.muted, fontSize: 14 }}>
                🖼 Din galerie
                <input type="file" accept="image/*" multiple onChange={onPoze} style={{ display: 'none' }} />
              </label>
            </div>
            {poze.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 10 }}>
                {poze.map((f, i) => (
                  <div key={i} style={{ position: 'relative', aspectRatio: '1', borderRadius: 10, overflow: 'hidden', border: `1px solid ${G.border2}` }}>
                    <img src={URL.createObjectURL(f)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    <button onClick={() => stergePoza(i)} style={{ position: 'absolute', top: 4, right: 4, background: 'rgba(0,0,0,.7)', color: 'white', border: 'none', borderRadius: '50%', width: 24, height: 24, fontSize: 14, cursor: 'pointer', lineHeight: 1 }}>×</button>
                  </div>
                ))}
              </div>
            )}
          </Section>

          {msg && (() => {
            // avertisment (galben): ceva cere atenția omului (tichet fără responsabil, cerere închisă, utilaj fără fișă…) — ecranul rămâne
            const c = msg.avert ? G.yellow : msg.ok ? G.green : G.red
            return <div role={msg.avert ? 'alert' : undefined} style={{ padding: '12px 14px', borderRadius: 10, marginBottom: 12, background: c + '22', color: c, fontSize: 14, fontWeight: 600, textAlign: msg.avert ? 'left' : 'center', whiteSpace: 'pre-line' }}>{msg.text}</div>
          })()}

          {/* raport salvat, formular neschimbat: fără „Trimite raportul”; dacă tichetele nu sunt confirmate, doar ele se reiau. O modificare
              după salvare readuce „Actualizează raportul” (salvează întâi, apoi tichetele) — reluarea singură nu pleacă peste modificări nesalvate.
              Doar dacă versiunea confirmată atunci e tot cea din stare (nicio salvare / corectură de rezumat între timp) */}
          {dupaSalvare && dupaSalvare.versiune === versiune && formularRef.current === dupaSalvare.semn ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 30 }}>
              {!dupaSalvare.gata && <button onClick={reincearcaTichete} disabled={saving} style={{
                background: G.yellow, color: '#0D1117', border: 'none', borderRadius: 14, padding: '16px', width: '100%',
                fontSize: 17, fontWeight: 800, cursor: saving ? 'wait' : 'pointer', fontFamily: 'inherit', opacity: saving ? .6 : 1,
              }}>{saving ? 'Se trimite…' : '🔁 Reîncearcă tichetele'}</button>}
              <button onClick={onBack} disabled={saving} style={{ background: G.surface, border: `1px solid ${G.border2}`, color: G.text, borderRadius: 14, padding: '14px', width: '100%', fontSize: 15, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                ← Înapoi la meniu (raportul e salvat)
              </button>
              <div style={{ fontSize: 12, color: G.muted, textAlign: 'center' }}>Dacă mai schimbi ceva în raport, apare din nou „Actualizează raportul”.</div>
            </div>
          ) : (
          <button onClick={trimite} disabled={saving} style={{
            background: pozeOk ? G.green : G.border2, color: pozeOk ? '#0D1117' : G.muted, border: 'none', borderRadius: 14, padding: '16px', width: '100%',
            fontSize: 17, fontWeight: 800, cursor: saving ? 'wait' : 'pointer', fontFamily: 'inherit', marginBottom: 30, opacity: saving ? .6 : 1,
          }}>
            {saving ? 'Se trimite…' : !pozeOk ? `📷 Lipsesc ${MIN_POZE - nrPoze} poze` : (existingId ? '✓ Actualizează raportul' : '✓ Trimite raportul')}
          </button>
          )}
        </>
      ))}
    </Shell>
  )
}

// ── Raport lucrări executate — distribuție gaze (13.10.2026) ──
// Două tabele ca pe formularul de hârtie: conducte și branșamente; rândurile se adaugă după nevoie.
// ── Un obiect al raportului (20261208a): activitățile principale cu țintă pe obiect, „rest: X”, la nod contorul din schemă ──
const notaErr = { fontSize: 12.5, color: G.red, background: G.red + '14', border: `1px solid ${G.red}44`, borderRadius: 8, padding: '8px 10px', marginBottom: 10 }
const notaWarn = { ...notaErr, color: G.yellow, background: G.yellow + '14', border: `1px solid ${G.yellow}44` }
const butonNota = { background: 'transparent', border: `1px solid ${G.yellow}66`, color: G.yellow, borderRadius: 8, padding: '5px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' }
function BlocObiect({ bloc, activitati, unitati, tinte, nodZi, ocupate, poateSterge, onChange, onSterge }) {
  const u = unitati.find(x => Number(x.id) === bloc.unitateId) || null
  const lista = activitatiBloc({ activitati, tinte, unitateId: bloc.unitateId, toate: bloc.toate, valori: bloc.valori })
  const arePrincipale = activitati.some(a => a.principala)
  const setVal = (aid, v) => onChange({ valori: { ...bloc.valori, [aid]: v } })
  return (
    <div style={{ border: `1px solid ${G.border2}`, borderRadius: 12, padding: 10, marginBottom: 10, background: G.surface }}>
      {unitati.length > 0 && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
          <select value={bloc.unitateId ?? ''} onChange={e => onChange({ unitateId: e.target.value === '' ? null : Number(e.target.value) })}
            style={{ ...inputStyle, appearance: 'none', flex: 1, fontWeight: 700 }}>
            <option value="" disabled={ocupate.includes(null)}>— toată lucrarea / nespecificat —</option>
            {unitati.filter(x => x.activ !== false || Number(x.id) === bloc.unitateId).map(x => <option key={x.id} value={x.id} disabled={ocupate.includes(Number(x.id))}>{x.cod ? `${x.cod} · ` : ''}{x.nume}{x.activ === false ? ' (inactiv)' : ''}</option>)}
          </select>
          {poateSterge && <button onClick={onSterge} title="Scoate obiectul din raport" style={{ background: 'transparent', border: 'none', color: G.dim, fontSize: 22, cursor: 'pointer', padding: '0 6px' }}>×</button>}
        </div>
      )}
      {lista.map(a => {
        const t = tintaPe(tinte, bloc.unitateId, a.id)
        const bifa = (a.tip_raportare || 'cantitate') === 'bifa'
        const v = bloc.valori[a.id]
        const bifat = Number(v) > 0
        const c = bifa ? null : cantitateLinie(v)
        const sub = [t && t.rest != null ? `rest: ${fmtNr(t.rest)} ${a.um || ''}` : null,
          t && Number(t.peste_deviz) > 0 ? `peste deviz: +${fmtNr(t.peste_deviz)} ${a.um || ''}` : null].filter(Boolean).join(' · ')
        // la nod, sudurile vin din schemă; o cantitate veche (scrisă înainte) se arată mai jos, cu eroare, ca să poată fi golită
        if (a.sursa_executat === 'schema_nod' && u?.nod_cod && (v == null || v === '')) {
          const nz = nodZi[`${bloc.unitateId}:${a.id}`]
          return (
            <div key={a.id} style={{ background: G.bg, border: `1px dashed ${G.border2}`, borderRadius: 10, padding: '8px 12px', marginBottom: 6 }}>
              <div style={{ fontSize: 14, color: G.text }}>{a.nume}</div>
              <div style={{ fontSize: 12.5, color: G.blue, marginTop: 2 }}>din schema nodului: {nz ? `${nz.zi ?? '?'} sudate azi / ${nz.total} total` : '—'}</div>
              {sub && <div style={{ fontSize: 11.5, color: G.dim, marginTop: 2 }}>{sub}</div>}
            </div>
          )
        }
        return (
          <div key={a.id} onClick={bifa ? () => setVal(a.id, bifat ? '' : 1) : undefined}
            style={{ display: 'flex', alignItems: 'center', gap: 10, background: bifa && bifat ? G.green + '18' : G.bg, border: `1px solid ${c?.eroare ? G.red : bifa && bifat ? G.green + '66' : G.border2}`, borderRadius: 10, padding: '8px 12px', marginBottom: 6, cursor: bifa ? 'pointer' : 'default', userSelect: 'none' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, color: G.text }}>{a.nume}</div>
              {a.sursa_executat === 'schema_nod' && u?.nod_cod
                ? <div style={{ fontSize: 11.5, color: G.red, marginTop: 2 }}>sudurile nodului se iau din schema nodului — golește valoarea</div>
                : (sub || c?.eroare) && <div style={{ fontSize: 11.5, color: c?.eroare ? G.red : G.dim, marginTop: 2 }}>{c?.eroare || sub}</div>}
              {a.activ === false && <div style={{ fontSize: 11, color: G.yellow, marginTop: 2 }}>activitate inactivă — corectează sau golește</div>}
            </div>
            {bifa ? (
              <span style={{ width: 38, height: 38, borderRadius: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, fontWeight: 800, flexShrink: 0,
                background: bifat ? G.green : 'transparent', color: bifat ? '#0D1117' : G.dim, border: `1px solid ${bifat ? G.green : G.border2}` }}>
                {bifat ? '✓' : ''}
              </span>
            ) : (
              <>
                <input type="text" inputMode="decimal" placeholder="0" value={v ?? ''} onChange={e => setVal(a.id, e.target.value)}
                  style={{ width: 76, textAlign: 'center', background: G.surface2, border: `1px solid ${G.border2}`, color: G.text, borderRadius: 8, padding: '8px 6px', fontSize: 16, fontWeight: 700 }} />
                <span style={{ fontSize: 12, color: G.muted, width: 32 }}>{a.um || ''}</span>
              </>
            )}
          </div>
        )
      })}
      {arePrincipale && (
        <button onClick={() => onChange({ toate: !bloc.toate })}
          style={{ background: 'transparent', border: 'none', color: G.muted, fontSize: 12.5, cursor: 'pointer', padding: '4px 2px', fontFamily: 'inherit', textDecoration: 'underline' }}>
          {bloc.toate ? 'doar activitățile principale' : lista.length ? 'arată toate activitățile' : 'nicio activitate principală cu țintă aici — arată toate activitățile'}
        </button>
      )}
    </div>
  )
}

function SectiuneDistributie({ antet, setAntet, randuri, setRanduri, unitati, data, lucrare }) {
  const [pdfBusy, setPdfBusy] = useState(false)
  const set = (idx, patch) => setRanduri(list => list.map((r, i) => i === idx ? { ...r, ...patch } : r))
  const adauga = (tabel) => setRanduri(list => [...list, randNou(tabel)])
  const sterge = (idx) => setRanduri(list => list.filter((_, i) => i !== idx))
  const mic = { ...inputStyle, padding: '8px 10px', fontSize: 15 }
  const pdf = async () => {
    setPdfBusy(true)
    try { await exportRaportDistributiePDF({ antet, data, linii: pentruSalvare(randuri, null), unitati, lucrare }) }
    finally { setPdfBusy(false) }
  }
  const card = (r, idx, nr) => {
    const brans = r.tabel === 'bransament'
    return (
      <div key={idx} style={{ background: G.bg, border: `1px solid ${G.border2}`, borderRadius: 10, padding: 10, marginBottom: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: brans ? G.purple : G.blue }}>{brans ? 'Branșament' : 'Conductă'} {nr}</span>
          <button onClick={() => sterge(idx)} title="Șterge rândul" style={{ background: 'transparent', border: 'none', color: G.dim, fontSize: 18, cursor: 'pointer', lineHeight: 1 }}>×</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          {unitati.length > 0 ? (
            <select value={r.unitate_id || ''} onChange={e => set(idx, { unitate_id: Number(e.target.value) || null })} style={{ ...mic, appearance: 'none', gridColumn: '1 / -1' }}>
              <option value="">Tronson — alege sau scrie mai jos</option>
              {unitati.map(u => <option key={u.id} value={u.id}>{u.cod ? `${u.cod} · ` : ''}{u.nume}</option>)}
            </select>
          ) : null}
          {!r.unitate_id && <input placeholder="Tronson (ex. str. Mihai Bravu)" value={r.tronson} onChange={e => set(idx, { tronson: e.target.value })} style={{ ...mic, gridColumn: '1 / -1' }} />}
          <input placeholder="Descriere activitate" value={r.descriere} onChange={e => set(idx, { descriere: e.target.value })} style={{ ...mic, gridColumn: '1 / -1' }} />
          <select value={r.diametru_mm ?? ''} onChange={e => set(idx, { diametru_mm: e.target.value === '' ? '' : Number(e.target.value) })} style={{ ...mic, appearance: 'none' }}>
            <option value="">Diam. (mm)</option>
            {DIAMETRE_PE.map(d => <option key={d} value={d}>Ø {d}</option>)}
          </select>
          <input type="number" min="0" step="any" inputMode="decimal" placeholder="Lungime (m)" value={r.lungime_m} onChange={e => set(idx, { lungime_m: e.target.value })} style={mic} />
          {brans ? (
            <>
              <input placeholder="SE 1 (TEU)" value={r.se1} maxLength={40} onChange={e => set(idx, { se1: e.target.value })} style={mic} />
              <input placeholder="SE 2 (MUFĂ)" value={r.se2} maxLength={40} onChange={e => set(idx, { se2: e.target.value })} style={mic} />
              <input placeholder="SE 3 (MUFĂ)" value={r.se3} maxLength={40} onChange={e => set(idx, { se3: e.target.value })} style={{ ...mic, gridColumn: '1 / -1' }} />
            </>
          ) : (
            <>
              <input type="number" min="0" step="1" inputMode="numeric" placeholder="Nr. suduri" value={r.suduri_nr} onChange={e => set(idx, { suduri_nr: e.target.value })} style={mic} />
              <select value={r.sudura_tip || ''} onChange={e => set(idx, { sudura_tip: e.target.value })} style={{ ...mic, appearance: 'none' }}>
                <option value="">Tip sudură</option>
                {TIPURI_SUDURA.map(t => <option key={t.cod} value={t.cod}>{t.label}</option>)}
              </select>
            </>
          )}
          <input placeholder="Observații" value={r.observatii} maxLength={500} onChange={e => set(idx, { observatii: e.target.value })} style={{ ...mic, gridColumn: '1 / -1' }} />
        </div>
      </div>
    )
  }
  const grup = (tabel) => {
    let nr = 0
    return randuri.map((r, idx) => r.tabel === tabel ? card(r, idx, ++nr) : null)
  }
  const btnAdd = { background: 'transparent', border: `1px dashed ${G.border2}`, color: G.muted, borderRadius: 10, padding: '10px', width: '100%', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', marginBottom: 12 }
  return (
    <Section title="🧾 Raport lucrări executate" hint="distribuție gaze">
      <label style={{ ...labelStyle, marginBottom: 4 }}>Localitate / stradă</label>
      <input value={antet} maxLength={200} onChange={e => setAntet(e.target.value)} style={{ ...inputStyle, marginBottom: 12 }} />
      <div style={{ fontSize: 12, fontWeight: 700, color: G.blue, margin: '4px 0 6px' }}>Conducte</div>
      {grup('conducta')}
      <button onClick={() => adauga('conducta')} style={btnAdd}>+ Rând conductă</button>
      <div style={{ fontSize: 12, fontWeight: 700, color: G.purple, margin: '4px 0 6px' }}>Branșamente</div>
      {grup('bransament')}
      <button onClick={() => adauga('bransament')} style={btnAdd}>+ Rând branșament</button>
      <button onClick={pdf} disabled={pdfBusy} style={{ background: G.surface2, border: `1px solid ${G.border2}`, color: G.text, borderRadius: 10, padding: '10px', width: '100%', fontSize: 14, fontWeight: 700, cursor: pdfBusy ? 'wait' : 'pointer', fontFamily: 'inherit' }}>
        {pdfBusy ? 'Se generează…' : '📄 PDF raport lucrări'}
      </button>
    </Section>
  )
}

// ── Helpers UI ──
function Shell({ children }) {
  return (
    <div style={{ minHeight: '100vh', background: G.bg, padding: '20px 16px', maxWidth: 520, margin: '0 auto', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>
      {children}
    </div>
  )
}
function Section({ title, hint, children }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 700, color: G.text }}>{title}</span>
        {hint && <span style={{ fontSize: 11, color: G.dim }}>{hint}</span>}
      </div>
      {children}
    </div>
  )
}
function stareBtn(active, color) {
  return {
    width: 38, height: 38, borderRadius: 9, fontSize: 16, cursor: 'pointer', fontWeight: 800,
    background: active ? color : 'transparent', color: active ? '#0D1117' : G.dim,
    border: `1px solid ${active ? color : G.border2}`,
  }
}
