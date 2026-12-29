// ============================================================
// QR Utilaj Page - Pagină publică mobile pentru scanare QR
// 07.06.2026 v2 - Flow refactorizat:
//   PIN → Șantier (denumiri scurte, butoane mari) → Sursă →
//   Bon tip → [Bon site activ / Bon cod] → Cantitate + Ore/Km → Submit
// 07.12.2026 „Rezervor șantier” (decizia owner-ului): butonul apare pe șantierul care are EXACT UN rezervor Gazpet activ legat
//   (rezervor_qr de la server, aceeași regulă ca la alimentare); mai multe = mesaj clar; lista picată = „nu s-a putut verifica”.
//   Cheia cererii (o dată pe intenție) face retrimiterea sigură: „nu știm dacă s-a salvat” → apasă din nou, nu se dublează.
//   Poza contorului pompei rezervorului: opțională. Orele / km de la bord: obligatorii, ca la celelalte surse.
// Bon comun bazat pe șantier — fără cod manual
// 29.12.2026 Cheia cererii și la Rompetrol / Alte stații („Doar acest utilaj” și „continui un bon”; NU la „bon comun nou”), după publicarea
//   funcției: cheia se naște la prima apăsare, stă în marcajul utilajului de pe telefon (cu amprenta datelor) și supraviețuiește reîncărcării;
//   rezultat necunoscut + aceleași date = „Trimite din nou (nu se dublează)”; date schimbate = blocarea din #1550; CERERE_ALTA = mesaj, nimic retrimis.
//   r2 (review #1555 r1): decizia cheii + scrierea marcajului sub lacăt, DUPĂ confirmare, imediat înaintea trimiterii (două file = aceeași cheie);
//   rezultatul atinge marcajul doar dacă e încă al trimiterii (cheie + token); urma cheilor confirmate; amprenta normalizată ca serverul;
//   trimiterea nesigură pe un bon comun: ambele decizii direct în avertismentul de la început (bonul închis nu mai apare în listă).
// ============================================================
import React, { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { tipCitireBord, valideazaCitireBord, textConfirmareCitireBord, TIP_KM, TIP_ORE } from './lib/qrCitireBord.js'
import { semnaturaCerere, cheiaCererii, incepeTrimiterea, terminaTrimiterea, rezultatIncheiat, eliberaCheia, clasificaRaspuns, MESAJ_NECUNOSCUT, butonRezervor, uuidNou } from './lib/qrCerere.js'
import { NU_STIU, campTronson, propunereTronson, valoriTronson, etichetaTronsonQr, eRefuzTronson, MESAJ_REFUZ_TRONSON,
  tronsonPentruCerere, NOTA_TRONSON_BON_COMUN_NOU } from './lib/qrTronson.js'  // 08.12.2026: tronsonul la alimentare (+ varianta B la bon comun nou)

// T4: sursele fără cheie de cerere (Rompetrol / Alte stații / bon comun) — un rezultat necunoscut nu se retrimite orbește: marcaj pe utilaj,
// trimiterea blocată până la bifa „Am verificat, nu s-a înregistrat” (review #1550 r1 P1; regulile în src/lib/qrNecunoscut.js)
import { felRaspunsFaraCheie, citesteNecunoscut, scrieNecunoscut, stergeNecunoscut, storageTelefon, oraTrimiterii, NUME_SURSA,
  cuCheieStatie, amprentaStatie, decizieTrimitere, ridicaMarcajCheie, eCerereAlta,
  actualizeazaMarcajCheie, noteazaConfirmata, urmaConfirmata, urmaCuAmprenta, subLacat } from './lib/qrNecunoscut.js'   // r2 (jak #1555 r1)
export const MESAJ_NECUNOSCUT_FARA_CHEIE = 'Nu știu dacă s-a înregistrat. Verifică în listă / întreabă la birou înainte să trimiți din nou: '
  + 'o a doua trimitere poate înregistra alimentarea de două ori. Ce ai completat e păstrat aici.'
// 29.12.2026: Rompetrol / Alte stații cu cheia cererii (după publicarea funcției): rezultatul necunoscut nu mai blochează, cât datele sunt aceleași
export const MESAJ_NECUNOSCUT_CU_CHEIE = 'Nu știu dacă s-a înregistrat (problemă de conexiune). Apasă «Trimite din nou» cu aceleași date — nu se dublează.'
export const MESAJ_DATE_SCHIMBATE = 'Datele de acum diferă de cele trimise atunci. Verifică întâi dacă alimentarea s-a înregistrat — sau completează exact '
  + 'aceleași date, ca să poți trimite din nou fără dublare.'
export const MESAJ_CERERE_ALTA_STATIE = 'Trimiterea aceasta e deja înregistrată pe server, cu alte date. Nimic nou nu s-a trimis. Verifică în listă / întreabă la birou.'
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://dxczwkbciseqniprspcu.supabase.co'
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || ''

const P = {
  bg: '#0D1117', surface: '#161B22', border: '#30363D',
  text: '#E6EDF3', muted: '#7D8590', primary: '#2563EB',
  success: '#10B981', warning: '#F59E0B', danger: '#EF4444',
  oscar: '#3B82F6', rompetrol: '#F59E0B', benzinarie: '#8B5CF6',
}

// Numele complet al santierului, curatat de prefixul de firma, ca soferul sa recunoasca locul.
// „GAzpet - Punere in siguranta subtraversare rau Doamnei ... - Transgaz" -> „Punere in siguranta subtraversare rau Doamnei ..."
function scurteazaNume(nume) {
  let n = String(nume || '').trim()
  n = n.replace(/^ga?zpet\s*[-–]\s*/i, '')
  if (n.length > 90) n = n.slice(0, 89).trimEnd() + '…'
  return n
}

async function fetchUtilajInfo(id) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/qr-utilaj-info?id=${id}`, {
    method: 'GET',
    headers: { 'Authorization': `Bearer ${SUPABASE_ANON_KEY}`, 'apikey': SUPABASE_ANON_KEY },
  })
  return await res.json()
}

// { status, corp } — corp = null când răspunsul nu e JSON (proxy / pagină de eroare): apelantul îl tratează ca necunoscut / eroare
async function submitAlimentare(payload) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/qr-alimentare-submit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
      'apikey': SUPABASE_ANON_KEY,
    },
    body: JSON.stringify(payload),
  })
  let corp = null
  try { corp = await res.json() } catch { corp = null }
  return { status: res.status, corp }
}

// Bonurile comune (09.12.2026, F05): serverul le arată doar cu PIN-ul șoferului (verificat acolo, cu limită pe PIN-uri greșite) →
// POST cu utilajul + PIN-ul în corp (nu în URL). Răspunsul fără `bonuri` / `bon` = eroare (mesajul serverului), nu „niciun bon”.
async function lookupBonComun(corp) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/qr-bon-comun-lookup`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${SUPABASE_ANON_KEY}`, 'apikey': SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(corp),
  })
  let data = null
  try { data = await res.json() } catch { data = null }
  return data && typeof data === 'object' ? data : { error: 'Răspuns invalid de la server. Încearcă din nou.' }
}
const lookupBonByCod = (activeId, pin, cod) => lookupBonComun({ active_id: activeId, pin, cod })
const lookupBonuriSite = (activeId, pin, siteId) => lookupBonComun({ active_id: activeId, pin, site_id: siteId })

// 📖 Caută în cartea tehnică (RAG) — răspuns AI în română + pasaje originale.
// Endpoint public rate-limitat server-side (rag_qr_log, 30/zi/utilaj).
async function askManual(activeId, question) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/rag-utilaj`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
      'apikey': SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ action: 'ask_qr', active_id: activeId, question }),
  })
  return await res.json()
}

// Render minimal pt răspunsul AI (markdown-lite: ## titluri, **bold**, - liste)
function MdLite({ text }) {
  const lines = String(text || '').split('\n')
  return (
    <div>
      {lines.map((ln, i) => {
        const t = ln.trim()
        const bold = (s) => s.split(/\*\*(.+?)\*\*/g).map((p, j) => j % 2 ? <b key={j}>{p}</b> : p)
        if (/^#{1,3}\s/.test(t)) return <div key={i} style={{ fontWeight: 800, fontSize: 14, margin: '10px 0 4px' }}>{bold(t.replace(/^#{1,3}\s/, ''))}</div>
        if (/^[-•]\s/.test(t)) return <div key={i} style={{ paddingLeft: 14, margin: '2px 0' }}>• {bold(t.replace(/^[-•]\s/, ''))}</div>
        if (t === '') return <div key={i} style={{ height: 6 }} />
        return <div key={i} style={{ margin: '2px 0' }}>{bold(t)}</div>
      })}
    </div>
  )
}

export default function QrUtilajPage() {
  const { id } = useParams()
  const navigate = useNavigate()

  const [step, setStep] = useState('loading')
  const [error, setError] = useState('')
  const [utilaj, setUtilaj] = useState(null)
  const [ultimeAlim, setUltimeAlim] = useState([])
  const [documente, setDocumente] = useState([])
  const [service, setService] = useState(null)
  const [pin, setPin] = useState('')
  const [sursa, setSursa] = useState(null)
  const [cantitate, setCantitate] = useState('')
  // „Rezervor șantier”: cheia cererii (o dată pe intenție, refolosită la retrimitere) — PE UTILAJ (r2): plecarea pe alt QR nu pierde cheia
  // unei trimiteri cu rezultat necunoscut; revenirea cu aceleași date o refolosește (serverul răspunde „deja”). Plus mesajul din formular.
  const cereriRef = useRef(new Map())   // utilaj.id → { cheie, semnatura }
  const [eroareRezervor, setEroareRezervor] = useState(null)   // { text, necunoscut }
  // Rompetrol / Alte stații / bon comun: { la, sursa, litri, pastrat } = o trimitere pentru ACEST utilaj are rezultat necunoscut (marcajul de pe
  // telefon, citit la încărcare și la apăsare); cât există, nimic nu se trimite. `pastrat` = false: telefonul nu-l poate ține peste o reîncărcare
  const [necunoscut, setNecunoscut] = useState(null)
  const [verificare, setVerificare] = useState(null)   // ultimele alimentări recitite: null | 'se_citeste' | 'eroare' | { lista }
  // L24: rezultatul unei trimiteri se aplică doar dacă pagina e tot pe același utilaj (alt QR fără demontare = generație nouă)
  const generatieRef = useRef(0)
  // r2 (jak #1555 r1 P1): o trimitere așteaptă lacătul cheii (înaintea lui setSubmitting) → a doua apăsare nu pornește încă una
  const trimitereInCursRef = useRef(false)
  const [geo, setGeo] = useState({ lat: null, lng: null })
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState(null)
  const [fotoBon, setFotoBon] = useState(null)
  const [fotoPreview, setFotoPreview] = useState(null)
  const [fotoProcessing, setFotoProcessing] = useState(false)
  const [fotoPompa, setFotoPompa] = useState(null)
  const [fotoPompaPreview, setFotoPompaPreview] = useState(null)
  const [fotoPompaProcessing, setFotoPompaProcessing] = useState(false)
  const [bonMode, setBonMode] = useState('individual')
  const [totalBon, setTotalBon] = useState('')
  const [bonCod, setBonCod] = useState('')
  const [bonVerificat, setBonVerificat] = useState(null)
  const [bonVerifLoading, setBonVerifLoading] = useState(false)
  const [bonuriSite, setBonuriSite] = useState([])
  const [bonuriSiteLoading, setBonuriSiteLoading] = useState(false)
  const [bonuriSiteEroare, setBonuriSiteEroare] = useState(null)   // mesajul serverului (PIN greșit, blocat, indisponibil) ≠ „niciun bon”
  const [santiere, setSantiere] = useState([])
  const [siteSelectat, setSiteSelectat] = useState(null)
  // Tronsonul (08.12.2026): '' = neales, 'nu_stiu', sau id-ul ca text; propus din `ultim` al șantierului, resetat la schimbarea șantierului
  const [tronsonAles, setTronsonAles] = useState('')
  const [mesajTronson, setMesajTronson] = useState(null)
  const [oreBord, setOreBord] = useState('')
  const [kmBord, setKmBord] = useState('')
  // Citirea de la bord e obligatorie (07.12.2026): lipsa se arată abia după prima apăsare pe „Trimite”
  const [aratLipsaBord, setAratLipsaBord] = useState(false)
  // Text pe care browserul nu-l poate citi într-un câmp numeric (value = '' dar validity.badInput) ≠ câmp gol
  const [kmInvalid, setKmInvalid] = useState(false)
  const [oreInvalid, setOreInvalid] = useState(false)
  const kmRef = useRef(null)
  const oreRef = useRef(null)
  // 📖 Manual (carte tehnică)
  const [manualQ, setManualQ] = useState('')
  const [manualLoading, setManualLoading] = useState(false)
  const [manualAnswer, setManualAnswer] = useState(null)
  const [manualSources, setManualSources] = useState([])
  const [manualErr, setManualErr] = useState('')

  async function handleAskManual() {
    const q = manualQ.trim()
    if (!q || manualLoading) return
    setManualLoading(true); setManualErr(''); setManualAnswer(null); setManualSources([])
    try {
      const res = await askManual(utilaj.id, q)
      if (res.error) { setManualErr(res.error); return }
      if (!res.sources || res.sources.length === 0) {
        setManualErr('Manualul acestui utilaj nu e încărcat/indexat încă. Întreabă biroul.')
        return
      }
      setManualAnswer(res.answer || 'Nu am găsit un răspuns clar — vezi pasajele de mai jos.')
      setManualSources(res.sources)
    } catch {
      setManualErr('Eroare de conexiune. Verifică internetul.')
    } finally {
      setManualLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    // Alt QR (/q/:id) fără demontarea paginii: citirile de bord ale activului anterior nu se păstrează (L24)
    setKmBord(''); setOreBord(''); setKmInvalid(false); setOreInvalid(false); setAratLipsaBord(false)
    // r2 (L24): formularul utilajului vechi nu mai e folosibil cât se încarcă noul QR (nicio trimitere pentru A cu pagina pe B)
    generatieRef.current += 1; setEroareRezervor(null); setSubmitting(false)   // r3: o trimitere în zbor pentru alt QR nu blochează pagina
    setNecunoscut(null); setVerificare(null)   // marcajul e al utilajului: se citește din nou pentru QR-ul încărcat
    setStep('loading'); setUtilaj(null); setResult(null); setSursa(null); setCantitate('')
    setFotoBon(null); setFotoPreview(null); setFotoPompa(null); setFotoPompaPreview(null)
    setBonMode('individual'); setTotalBon(''); setBonCod(''); setBonVerificat(null); setBonuriSite([])
    setBonuriSiteEroare(null); setBonuriSiteLoading(false); setBonVerifLoading(false)
    setTronsonAles(''); setMesajTronson(null)
    async function load() {
      try {
        const res = await fetchUtilajInfo(id)
        if (cancelled) return
        if (res.error) { setError(res.error); setStep('error'); return }
        setUtilaj(res.utilaj)
        // o trimitere anterioară (și dinaintea unei reîncărcări a paginii) cu rezultat necunoscut pentru acest utilaj
        const mk = citesteNecunoscut(storageTelefon(), res.utilaj?.id)
        setNecunoscut(mk ? { ...mk, pastrat: true } : null)
        setUltimeAlim(res.ultime_alimentari || [])
        setDocumente(res.documente || [])
        setService(res.service || null)
        setSantiere(res.santiere || [])
        setSiteSelectat(res.utilaj?.site_id || null)
        setTronsonAles(propunereTronson((res.santiere || []).find(s => s.id === res.utilaj?.site_id)))
        setStep('info')
      } catch { if (!cancelled) { setError('Eroare conectare. Verifică internetul.'); setStep('error') } }
    }
    load()
    return () => { cancelled = true }
  }, [id])

  async function comprimaImagine(file) {
    const img = new Image()
    const reader = new FileReader()
    const loaded = new Promise((resolve, reject) => {
      reader.onload = () => { img.src = reader.result }
      reader.onerror = reject
      img.onload = () => resolve()
      img.onerror = reject
    })
    reader.readAsDataURL(file)
    await loaded
    const maxDim = 1200
    let w = img.width, h = img.height
    if (w > maxDim || h > maxDim) {
      if (w > h) { h = Math.round(h * maxDim / w); w = maxDim }
      else { w = Math.round(w * maxDim / h); h = maxDim }
    }
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    canvas.getContext('2d').drawImage(img, 0, 0, w, h)
    return canvas.toDataURL('image/jpeg', 0.7)
  }

  async function handleFotoSelect(e) {
    const file = e.target.files?.[0]; if (!file) return
    setFotoProcessing(true)
    try { const b = await comprimaImagine(file); setFotoBon(b); setFotoPreview(b) }
    catch { setError('Eroare procesare poză bon.') } finally { setFotoProcessing(false) }
  }

  async function handleFotoPompaSelect(e) {
    const file = e.target.files?.[0]; if (!file) return
    setFotoPompaProcessing(true)
    try { const b = await comprimaImagine(file); setFotoPompa(b); setFotoPompaPreview(b) }
    catch { setError('Eroare procesare poză pompă.') } finally { setFotoPompaProcessing(false) }
  }

  // F05: lista cere PIN-ul (verificat de server); o eroare (PIN greșit / blocat / indisponibil / rețea) se arată ca eroare, nu ca listă goală.
  // Rezultatul se aplică doar dacă pagina e tot pe același QR și e ultima cerere de listă (L24).
  const cerereBonuriRef = useRef(0)
  async function incarcaBonuriSite(siteId) {
    const gen = generatieRef.current, nr = ++cerereBonuriRef.current
    const curent = () => gen === generatieRef.current && nr === cerereBonuriRef.current
    setBonuriSiteLoading(true); setBonuriSite([]); setBonuriSiteEroare(null)
    try {
      const data = await lookupBonuriSite(utilaj?.id, pin, siteId)
      if (!curent()) return
      if (Array.isArray(data.bonuri)) setBonuriSite(data.bonuri)
      else setBonuriSiteEroare(data.error || 'Bonurile nu au putut fi citite. Încearcă din nou.')
    } catch { if (curent()) setBonuriSiteEroare('Eroare conectare. Verifică internetul și încearcă din nou.') }
    finally { if (curent()) setBonuriSiteLoading(false) }
  }

  // r2b (jak F05 r2 P2): aceeași gardă ca lista — rezultatul (bonul, alerta, încărcarea) se aplică doar pe același QR și pe ultima verificare
  const cerereCodRef = useRef(0)
  async function verifBon() {
    const gen = generatieRef.current, nr = ++cerereCodRef.current
    const curent = () => gen === generatieRef.current && nr === cerereCodRef.current
    setBonVerifLoading(true)
    try {
      const data = await lookupBonByCod(utilaj?.id, pin, bonCod)
      if (!curent()) return
      if (data.error || !data.bon) { alert(data.error || 'Bonul nu a putut fi verificat. Încearcă din nou.'); return }
      setBonVerificat(data.bon)
    } catch { if (curent()) alert('Eroare verificare bon.') } finally { if (curent()) setBonVerifLoading(false) }
  }

  // O singură definiție (src/lib/qrCitireBord.js): ce citire cerem (km / ore / oricare) și dacă e validă
  const tipBord = tipCitireBord(utilaj)
  const valideazaBord = (kmInv, oreInv) => valideazaCitireBord({
    tip: tipBord, km: kmBord, ore: oreBord, kmInvalid: kmInv, oreInvalid: oreInv,
    ultimKm: utilaj?.km_actuali, ultimOre: utilaj?.ore_functionare,
  })
  const bord = valideazaBord(kmInvalid, oreInvalid)
  // 29.12.2026: amprenta formularului pentru cheia cererii la Rompetrol / Alte stații — aceleași valori ca în cererea trimisă (bonul, tronsonul,
  // citirea de bord validată); O singură definiție, folosită și la randare („Trimite din nou”), și la apăsare (L19)
  function amprentaFormular(valori) {
    const tcA = tronsonPentruCerere(santiere.find(s => s.id === siteSelectat), tronsonAles, bonMode)
    // r2 (P3): plăcuța decide, ca pe server, mutarea orelor > 100.000 în km
    const arePlacuta = !!(utilaj?.nr_inmatriculare && /\d/.test(String(utilaj.nr_inmatriculare)))
    return amprentaStatie({ activeId: utilaj?.id ?? null, sursa, siteId: siteSelectat, litri: parseFloat(cantitate), ore: valori?.ore ?? null, km: valori?.km ?? null,
      arePlacuta, tronsonId: tcA.campuri.tronson_id ?? null, tronsonNuStiu: tcA.campuri.tronson_nu_stiu === true, bonMode,
      bonId: bonVerificat?.id || null, bonCod: bonVerificat?.cod_bon || null })
  }

  // r6 (Jakarinos r5): cheia utilajului e deja salvată pe server → pagina arată CE s-a salvat, fără să trimită și fără cheie nouă.
  // Succes: ecranul de succes. CERERE_ALTA: cantitatea salvată + decizia explicită a omului (vezi panoul din formular).
  function arataIncheiat(inch, reafisat) {
    if (inch.rezultat) { setEroareRezervor(null); setResult(reafisat ? { ...inch.rezultat, reafisat: true } : inch.rezultat); setStep('success'); return }
    setEroareRezervor({ necunoscut: false, cerereAlta: true, posibile: inch.posibile, sigur: inch.sigur, probabil: inch.probabil, text: inch.mesaj || 'Trimiterea aceasta a fost deja înregistrată cu alte date.' })
  }
  // Decizia omului după CERERE_ALTA / „Altă alimentare” după succes: singurele locuri care eliberează cheia încheiată a utilajului
  function elibereazaCheiaUtilajului() {
    if (!utilaj) return
    const st = cereriRef.current.get(utilaj.id)
    if (!st) return
    const nou = eliberaCheia(st)
    if (nou) cereriRef.current.set(utilaj.id, nou); else cereriRef.current.delete(utilaj.id)
  }
  function golesteFormularul() {
    setPin(''); setSursa(null); setCantitate(''); setResult(null)
    setEroareRezervor(null)
    setFotoBon(null); setFotoPreview(null); setFotoPompa(null); setFotoPompaPreview(null)
    setBonMode('individual'); setTotalBon(''); setBonCod(''); setBonVerificat(null)
    setBonuriSite([]); setBonuriSiteEroare(null); cerereBonuriRef.current += 1; setBonuriSiteLoading(false)
    cerereCodRef.current += 1; setBonVerifLoading(false)
    setOreBord(''); setKmBord(''); setAratLipsaBord(false)
    setStep('info')
  }

  // Serverul a refuzat tronsonul (TRONSON_INVALID, nimic scris): recitește lista șantierelor (cu tronsoanele) pentru QR-ul curent și
  // întoarce omul pe ecranul șantierului cu alegerea golită (nu se repropune automat un tronson după un refuz). L24: doar pe aceeași generație.
  async function reincarcaTronsoane(gen) {
    let res = null
    try { res = await fetchUtilajInfo(id) } catch { res = null }
    if (gen !== generatieRef.current) return
    const ok = res && !res.error && Array.isArray(res.santiere)
    if (ok) setSantiere(res.santiere)
    setTronsonAles('')
    setMesajTronson(ok ? MESAJ_REFUZ_TRONSON : `${MESAJ_REFUZ_TRONSON} Lista nu s-a putut reîncărca: reîncarcă pagina.`)
    setStep('santier')
  }

  async function doSubmit() {
    if (submitting || trimitereInCursRef.current) return
    // L24 (r2): trimiterea doar pentru utilajul încărcat din QR-ul curent (nu pentru cel de dinainte, cât se încarcă noul QR)
    if (!utilaj || String(utilaj.id) !== String(id)) return
    // T4 r2: o trimitere anterioară pentru acest utilaj are rezultat necunoscut (marcajul din stare SAU de pe telefon — scris poate de altă filă):
    // nimic nu pleacă până la bifa „Am verificat, nu s-a înregistrat” (garda e aici, nu doar pe buton)
    const mkAcum = citesteNecunoscut(storageTelefon(), utilaj.id)
    // 29.12.2026: pe sursele cu cheia cererii decizia (aceeași cheie / blocat) vine mai jos, după ce se știu datele trimise (amprenta)
    const cuCheie = cuCheieStatie(sursa, bonMode)
    if ((necunoscut || mkAcum) && !cuCheie) { if (!necunoscut) setNecunoscut({ ...mkAcum, pastrat: true }); return }
    // Garda e aici, nu doar pe buton: nicio alimentare fără citirea de la bord. La trimitere se
    // recitește și starea curentă a câmpurilor (badInput), nu doar ultima valoare din state.
    const invalidLive = (ref, dinState) => (ref.current?.validity ? ref.current.validity.badInput === true : dinState)
    const kmInv = invalidLive(kmRef, kmInvalid)
    const oreInv = invalidLive(oreRef, oreInvalid)
    const bordLive = valideazaBord(kmInv, oreInv)
    if (!bordLive.ok) {
      setKmInvalid(kmInv); setOreInvalid(oreInv)
      setAratLipsaBord(true)
      const tinta = bordLive.erori.km && tipBord !== TIP_ORE ? kmRef.current : oreRef.current
      if (tinta) { tinta.scrollIntoView?.({ behavior: 'smooth', block: 'center' }); tinta.focus?.() }
      return
    }
    // Tronsonul (08.12.2026): la șantierele cu tronsoane, o alegere (un tronson sau „nu știu”) e obligatorie înainte de trimitere;
    // butonul de pe ecranul șantierului o cere deja, aici e garda pentru orice altă cale (ex. lista reîncărcată între timp)
    // Varianta B (owner 08.12.2026): la „bon comun nou” tronsonul NU intră în cerere (se completează din Logistică)
    const tc = tronsonPentruCerere(santiere.find(s => s.id === siteSelectat), tronsonAles, bonMode)
    const tronson = { ok: tc.ok, tronson_id: tc.campuri.tronson_id ?? null, tronson_nu_stiu: tc.campuri.tronson_nu_stiu === true }
    if (!tronson.ok) { setMesajTronson('Alege tronsonul (sau „Nu știu”) înainte de trimitere.'); setStep('santier'); return }
    // 29.12.2026 (cheia cererii, Rompetrol / Alte stații): marcajul utilajului (de pe telefon SAU din pagină) decide — niciunul = cheie nouă;
    // cu cheie și ACEEAȘI amprentă = aceeași cheie („Trimite din nou”, nu se dublează); altfel (marcaj vechi, alte date, CERERE_ALTA) = blocat
    // (aici doar o verificare din timp, ca omul să nu fie întrebat degeaba; decizia DEFINITIVĂ e sub lacăt, imediat înaintea trimiterii)
    const amprenta = cuCheie ? amprentaFormular(bordLive.valori) : null
    // blocat de marcajul de pe telefon (poate al altei file) → ecranul arată ACEL marcaj; blocat doar de starea paginii → rămâne cea afișată
    const arataBlocat = (mk, dinTelefon) => { if (dinTelefon) setNecunoscut({ ...mk, pastrat: true }); else if (!necunoscut) setNecunoscut(mk) }
    if (cuCheie && decizieTrimitere(mkAcum || necunoscut, amprenta).fel === 'blocat') { arataBlocat(mkAcum || necunoscut, !!mkAcum); return }
    // confirmarea avertismentelor citirii de bord rămâne (r2, Jakarinos r1: o scăpasem la adăugarea gărzii de tronson)
    if (bordLive.avertismente.length && !window.confirm(textConfirmareCitireBord(bordLive.avertismente))) return
    // Cheia + marcajul se scriu ÎNAINTEA trimiterii (după confirmare): o reîncărcare cât cererea e pe drum găsește cheia → aceeași trimitere.
    // Telefonul fără localStorage: marcajul rămâne doar în pagină (ca înainte), și ecranul o spune la un rezultat necunoscut.
    // r2 (jak #1555 r1 P1): după ORICE așteptare (confirmarea de mai sus — altă filă poate trimite între timp) se RECITEȘTE marcajul și se
    // decide + scrie într-o singură secțiune sincronă, sub navigator.locks unde există (subLacat): marcajul altei file cu aceeași amprentă =
    // cheia ei (aceeași alimentare, nu se dublează); altă amprentă / marcaj vechi / CERERE_ALTA = blocarea; niciunul = cheie nouă.
    let dateCheie = null
    if (cuCheie) {
      const gen0 = generatieRef.current, idU = utilaj.id, mkPagina = necunoscut
      const litriA = parseFloat(cantitate), peBon = bonMode === 'leaga_bon', bonCodA = bonVerificat?.cod_bon ? String(bonVerificat.cod_bon) : null
      // r3 (jak #1555 r2 P1): altă filă a trimis ACEEAȘI alimentare și a primit deja succesul (marcajul ei e ridicat) → fără întrebare, o cheie
      // nouă ar dubla-o. Omul decide; `acceptata` = cheia confirmată despre care a spus deja „da, e altă alimentare”.
      let acceptata = null
      const sectiune = () => {
        if (gen0 !== generatieRef.current) return { fel: 'abandon' }   // alt QR între timp: nimic scris, nimic trimis (L24)
        const storage = storageTelefon()
        const mk = citesteNecunoscut(storage, idU)
        const d = decizieTrimitere(mk || mkPagina, amprenta)
        if (d.fel === 'blocat') return { fel: 'blocat', mk: mk || mkPagina, dinTelefon: !!mk }
        if (d.fel === 'nou') {
          const urma = urmaCuAmprenta(storage, idU, amprenta)
          if (urma && urma.cheie !== acceptata) return { fel: 'confirmata', urma }
        }
        let cheie = d.cheie || null, token = null
        try { if (!cheie) cheie = uuidNou(); token = uuidNou() } catch { return { fel: 'fara_uuid' } }
        // retrimiterea (și cheia altei file): o trimitere cu cheia poate fi deja pe drum → „nesigur” orice ar răspunde aceasta (în afară de succes)
        const date = { sursa, litri: litriA, la: Date.now(), cheie, amprenta, nesigur: d.fel === 'retrimite', token, peBon, bonCod: bonCodA }
        scrieNecunoscut(storage, idU, date)
        return { fel: 'trimite', date }
      }
      trimitereInCursRef.current = true   // apăsările din timpul lacătului nu pornesc a doua trimitere
      let rez
      try {
        rez = await subLacat(`qr_alim_cheie|${idU}`, sectiune)
        while (rez.fel === 'confirmata') {   // întrebarea e în afara lacătului; după „da” se recitește tot (altă filă putea trimite între timp)
          if (gen0 !== generatieRef.current) return
          const ora = oraTrimiterii(rez.urma.la)
          if (!window.confirm(`O alimentare cu exact aceleași date (${litriA} L) s-a înregistrat de pe acest telefon la ${ora}. E ALTĂ alimentare și vrei să o trimiți și pe aceasta?`)) {
            setEroareRezervor({ text: `Nu s-a trimis nimic acum: alimentarea de ${litriA} L e deja înregistrată (${ora}).`, necunoscut: true })
            return
          }
          acceptata = rez.urma.cheie
          rez = await subLacat(`qr_alim_cheie|${idU}`, sectiune)
        }
      } finally { trimitereInCursRef.current = false }
      if (rez.fel === 'abandon') return
      if (rez.fel === 'blocat') { if (gen0 === generatieRef.current) arataBlocat(rez.mk, rez.dinTelefon); return }
      if (rez.fel === 'fara_uuid') { setEroareRezervor({ text: 'Telefonul nu poate trimite (browser prea vechi). Actualizează browserul sau anunță biroul.', necunoscut: false }); return }
      dateCheie = rez.date
      // alt QR chiar în timpul lacătului: nimic trimis → marcajul abia scris se ridică (doar o cheie nouă; cheia reluată rămâne, ca înainte)
      if (gen0 !== generatieRef.current) { if (!dateCheie.nesigur) ridicaMarcajCheie(storageTelefon(), idU, dateCheie.cheie, dateCheie.token); return }
    }
    const eRezervor = sursa === 'oscar'
    // „Rezervor șantier”: cheia intenției ÎNAINTEA trimiterii; aceleași date = aceeași cheie (retrimiterea nu dublează)
    let cerere = null, semTrimisa = null
    if (eRezervor) {
      // r5 / r6: cheia utilajului e deja încheiată pe server (succes sau CERERE_ALTA, văzut sau nu) → se arată ce s-a salvat, NIMIC trimis,
      // cheia NU se schimbă; o intenție nouă vine doar din butoanele explicite (elibereazaCheiaUtilajului)
      const inch = rezultatIncheiat(cereriRef.current.get(utilaj.id))
      if (inch) { arataIncheiat(inch, true); return }
      const litriTrimisi = parseFloat(cantitate)
      const sem = semnaturaCerere({ activeId: utilaj.id, siteId: siteSelectat, litri: litriTrimisi,
        ore: bordLive.valori.ore, km: bordLive.valori.km, foto: fotoPompa || null, pin,   // r7: și PIN-ul (șoferul), ca serverul
        tronsonId: tronson.tronson_id, tronsonNuStiu: tronson.tronson_nu_stiu })        // 08.12.2026: și tronsonul (serverul îl compară la cheie)
      semTrimisa = sem
      // r4: cheia + „în zbor” se înregistrează ÎNAINTEA primului await (o revenire pe utilaj cât cererea e pe drum folosește aceeași cheie)
      try { const c = cheiaCererii(cereriRef.current.get(utilaj.id) || null, sem); cereriRef.current.set(utilaj.id, incepeTrimiterea(c.stare, { semnatura: sem, litri: litriTrimisi })); cerere = c.cheie }
      catch { setEroareRezervor({ text: 'Telefonul nu poate trimite din rezervor (browser prea vechi). Actualizează browserul sau anunță biroul.', necunoscut: false }); return }
      setEroareRezervor(null)
    }
    if (!eRezervor) setEroareRezervor(null)   // T4: mesajul trimiterii anterioare (refuz / necunoscut) dispare la o nouă trimitere
    const gen = generatieRef.current
    const idTrimis = utilaj.id
    // T4 r2: ce se notează pe telefon dacă rezultatul acestei trimiteri (fără cheie de cerere) rămâne necunoscut
    const dateTrimise = { sursa, litri: parseFloat(cantitate), la: Date.now() }
    let plecat = false   // cererea a pornit spre server (de aici încolo, o eroare = rezultat necunoscut, nu „nimic trimis”)
    setSubmitting(true)
    try {
      navigator.geolocation?.getCurrentPosition(
        pos => setGeo({ lat: pos.coords.latitude, lng: pos.coords.longitude }), () => {}
      )
      let raspuns
      try {
        plecat = true
        raspuns = await submitAlimentare({
          active_id: utilaj.id,          // edge fn: active_id
          pin,
          qr_sursa: sursa,               // edge fn: qr_sursa
          cantitate_litri: parseFloat(cantitate),
          site_id: siteSelectat,
          bon_mode: bonMode,
          bon_comun_id: bonVerificat?.id || null,   // modul nou: ID direct
          bon_cod: bonVerificat?.cod_bon || null,    // modul vechi: fallback cod
          total_litri_bon: bonMode === 'creeaza_bon' ? parseFloat(totalBon) : null,
          foto_base64: fotoBon || null,              // edge fn: foto_base64
          foto_pompa_base64: fotoPompa || null,
          geo_lat: geo.lat, geo_lng: geo.lng,        // edge fn: geo_lat/geo_lng
          ore_la_alimentare: bordLive.valori.ore,  // edge fn (validat: număr > 0 sau null dacă nu se cere)
          km_la_alimentare:  bordLive.valori.km,   // edge fn
          ...tc.campuri,                           // edge fn: tronson_id / tronson_nu_stiu (null = fără / „nu știu”); lipsesc la bon comun nou
          ...(eRezervor ? { qr_cerere_id: cerere } : {}),   // la rezervor: cheia cererii
          ...(dateCheie ? { qr_cerere_id: dateCheie.cheie } : {}),   // 29.12.2026: Rompetrol / Alte stații („individual” / „leagă de bon”)
        })
      } catch {
        // rețea: necunoscut — starea cheii (pe utilajul trimis) se marchează chiar dacă pagina e acum pe alt QR
        raspuns = { status: undefined, corp: null, eroareRetea: true }
      }
      const fel = eRezervor ? clasificaRaspuns({ status: raspuns.status, corp: raspuns.corp, eroareRetea: raspuns.eroareRetea }) : null
      let stDupa = null
      if (eRezervor) {   // starea cheii utilajului TRIMIS, indiferent pe ce QR e pagina acum (r3 / r4)
        const st = terminaTrimiterea(cereriRef.current.get(idTrimis) || null, cerere, fel, raspuns.corp?.cod, raspuns.corp, semTrimisa)
        if (st) cereriRef.current.set(idTrimis, st)
        stDupa = st
      }
      // T4 r2: sursele fără cheie — refuz SIGUR doar 4xx cu mesajul funcției (înainte de orice scriere); orice altceva = NECUNOSCUT, notat pe
      // telefon pe utilajul TRIMIS (și dacă pagina e acum pe alt QR), ca o a doua trimitere să nu plece pe nimerite
      const felSursa = eRezervor ? null : felRaspunsFaraCheie(raspuns)
      // 29.12.2026, cu cheia: necunoscut = marcajul rămâne, cu aceeași cheie („Trimite din nou”); succes = marcajul ridicat (doar dacă e încă
      // al acestei trimiteri); CERERE_ALTA = blocat cu mesaj, nimic retrimis automat; alt refuz = ridicat doar dacă nicio trimitere anterioară
      // cu cheia n-a rămas necunoscută (altfel aceea poate fi încă pe drum spre server → cheia rămâne)
      // r2 (jak #1555 r1 P2): cu cheia, rezultatul atinge marcajul de pe telefon DOAR dacă e încă al acestei trimiteri (rezultatCuCheie);
      // succesul lasă o urmă scurtă a cheii confirmate, ca răspunsul întârziat al altei file să spună „înregistrată”, nu „nu știu”
      if (felSursa === 'necunoscut') return dateCheie ? rezultatCuCheie(idTrimis, gen, dateCheie, { ...dateCheie, nesigur: true }) : marcheazaNecunoscut(idTrimis, gen, dateTrimise)
      if (dateCheie && felSursa === 'refuz' && eCerereAlta(raspuns.status, raspuns.corp)) {
        return rezultatCuCheie(idTrimis, gen, dateCheie, { sursa: dateCheie.sursa, litri: dateCheie.litri, la: dateCheie.la, cerereAlta: true })
      }
      if (dateCheie && felSursa === 'ok') {
        noteazaConfirmata(storageTelefon(), idTrimis, dateCheie.cheie, raspuns.corp?.alimentare_id, Date.now(), dateCheie.amprenta)   // întâi urma, apoi ridicarea marcajului
        ridicaMarcajCheie(storageTelefon(), idTrimis, dateCheie.cheie)
      }
      if (dateCheie && felSursa === 'refuz' && !dateCheie.nesigur) ridicaMarcajCheie(storageTelefon(), idTrimis, dateCheie.cheie, dateCheie.token)
      if (dateCheie && felSursa === 'refuz' && dateCheie.nesigur) {
        if (rezultatCuCheie(idTrimis, gen, dateCheie, dateCheie) === 'confirmata') return
        if (gen === generatieRef.current) setEroareRezervor({ text: raspuns.corp?.error || 'Alimentarea a fost refuzată. Contactează biroul.', necunoscut: false })
        return
      }
      if (gen !== generatieRef.current) return   // alt utilaj între timp: rezultatul nu mai privește pagina
      if (dateCheie && (felSursa === 'ok' || felSursa === 'refuz')) setNecunoscut(null)
      if (eRezervor) {
        // r4: răspuns pentru o cheie deja eliberată — rezultatul ei a fost deja tratat; nu atinge formularul
        if (!stDupa || stDupa.cheie !== cerere) return
        // r6: cheia e încheiată (succesul acestei trimiteri, un succes anterior al cheii sau CERERE_ALTA) → succesul / panoul de decizie;
        // afișarea NU eliberează cheia
        const inch = rezultatIncheiat(stDupa)
        if (inch) { arataIncheiat(inch, fel !== 'ok'); return }
        // tronsonul nu (mai) aparține șantierului: refuz sigur, nimic scris → lista recitită, omul alege din nou (cheia nu e „nesigură”)
        if (fel === 'refuz' && eRefuzTronson(raspuns.status, raspuns.corp)) { await reincarcaTronsoane(gen); return }
        // refuz sigur (4xx): mesajul serverului, rămâi în formular (poți alege altă sursă); necunoscut: aceeași cheie, „apasă din nou”
        if (fel === 'refuz') setEroareRezervor({ text: raspuns.corp?.error || 'Alimentarea a fost refuzată. Contactează biroul.', necunoscut: false })
        else setEroareRezervor({ text: raspuns.eroareRetea ? MESAJ_NECUNOSCUT : (raspuns.corp?.error || MESAJ_NECUNOSCUT), necunoscut: true })
        return
      }
      // Rompetrol / Alte stații / bon comun (T4, audit teren 26.12.2026): orice problemă rămâne ÎN FORMULAR (înainte: ecranul „Eroare” cu
      // un singur buton, spre /login — șoferul pierdea tot ce completase, inclusiv poza bonului). Refuz sigur = textul serverului, corectezi și
      // trimiți; necunoscutul a fost tratat mai sus (marcaj; fără cheie = trimitere blocată până la verificare, cu cheie = „Trimite din nou”).
      const res = raspuns.corp
      if (felSursa === 'ok') { setResult(res); setStep('success'); return }
      if (felSursa === 'refuz' && eRefuzTronson(raspuns.status, res)) { await reincarcaTronsoane(gen); return }
      setEroareRezervor({ text: res.error, necunoscut: false })
    } catch {
      // o excepție după plecarea cererii (fără cheie) = rezultat necunoscut, ca mai sus; înainte de plecare = nimic trimis
      if (!eRezervor && plecat) { if (dateCheie) rezultatCuCheie(idTrimis, gen, dateCheie, { ...dateCheie, nesigur: true }); else marcheazaNecunoscut(idTrimis, gen, dateTrimise) }
      else {
        // cu cheia, nimic plecat: marcajul scris înaintea trimiterii se ridică (doar dacă e încă al ei și nicio trimitere anterioară nu e nesigură)
        if (dateCheie && !dateCheie.nesigur) ridicaMarcajCheie(storageTelefon(), idTrimis, dateCheie.cheie, dateCheie.token)
        if (gen === generatieRef.current) setEroareRezervor({ text: eRezervor ? MESAJ_NECUNOSCUT : 'Alimentarea NU s-a trimis (eroare pe telefon). Încearcă din nou.', necunoscut: eRezervor })
      }
    }
    finally { if (gen === generatieRef.current) setSubmitting(false) }   // r3: trimiterea altui QR nu atinge starea paginii curente
  }

  // T4 r2: rezultat necunoscut fără cheie de cerere → marcaj pe telefon pe utilajul trimis (supraviețuiește reîncărcării); pe pagină, dacă e tot
  // pe același QR: trimiterea blocată până la bifa explicită. Telefonul fără localStorage = marcaj doar în pagină, și i se spune omului.
  function marcheazaNecunoscut(idTrimis, gen, date) {
    const scris = scrieNecunoscut(storageTelefon(), idTrimis, date)
    if (gen !== generatieRef.current) return
    setEroareRezervor(null); setVerificare(null)
    setNecunoscut({ ...date, pastrat: scris === 'scris' })
  }
  // r2 (jak #1555 r1 P2): rezultatul unei trimiteri CU CHEIE (necunoscut / refuz după un necunoscut / CERERE_ALTA). (1) Cheia e deja confirmată
  // pe acest telefon (urma lăsată de succesul altei file) → ecranul spune „înregistrată”, marcajul nu reînvie. (2) Altfel marcajul de pe telefon
  // se actualizează DOAR dacă e încă al acestei trimiteri (cheie + token): lipsă = rezolvat între timp (nu reînvie), altă trimitere = nu se
  // suprascrie. Pagina (aceeași generație) arată oricum rezultatul ei; `pastrat` spune dacă telefonul ține o cheie pentru el.
  function rezultatCuCheie(idTrimis, gen, dateCheie, date) {
    const storage = storageTelefon()
    const urma = urmaConfirmata(storage, idTrimis, dateCheie.cheie)
    if (urma) {
      if (gen === generatieRef.current) {
        setNecunoscut(null); setVerificare(null); setEroareRezervor(null)
        setResult({ message: `Alimentarea trimisă la ${oraTrimiterii(dateCheie.la)} (${dateCheie.litri} L) e înregistrată — confirmarea a venit pe alt ecran deschis pe acest telefon. Nu s-a dublat.`,
          confirmataAltEcran: true, cantitate_litri: dateCheie.litri, alimentare_id: urma.alimentare_id ?? '—', sofer_nume: '—',
          utilaj: utilaj ? `${utilaj.marca || ''} ${utilaj.model || ''}`.trim() : '—' })
        setStep('success')
      }
      return 'confirmata'
    }
    const scris = actualizeazaMarcajCheie(storage, idTrimis, dateCheie.cheie, dateCheie.token, date)
    if (gen !== generatieRef.current) return scris
    const mk = citesteNecunoscut(storage, idTrimis)
    setEroareRezervor(null); setVerificare(null)
    setNecunoscut({ ...date, pastrat: scris === 'scris' || (!!mk && mk.cheie === dateCheie.cheie) })
    return scris
  }
  // marcajul îl ridică doar omul, după listă / birou, cu una din cele două decizii: „nu s-a înregistrat” (formularul rămâne, se poate retrimite)
  // sau „s-a înregistrat” (review r2 P2: formularul se GOLEȘTE și pagina pornește de la început, ca aceeași alimentare să nu plece din nou)
  function confirmaNeinregistrat() {
    if (utilaj) stergeNecunoscut(storageTelefon(), utilaj.id)
    setNecunoscut(null); setVerificare(null)
  }
  function confirmaInregistrat() {
    confirmaNeinregistrat()
    setEroareRezervor(null); setSursa(null); setCantitate(''); setOreBord(''); setKmBord(''); setKmInvalid(false); setOreInvalid(false); setAratLipsaBord(false)
    setFotoBon(null); setFotoPreview(null); setFotoPompa(null); setFotoPompaPreview(null)
    setBonMode('individual'); setTotalBon(''); setBonCod(''); setBonVerificat(null)
    setStep('info')
  }
  // ultimele alimentări ale utilajului, cu aceeași citire publică pe care pagina o face la încărcare (fără drept nou); fără concluzii automate
  async function verificaUltimele() {
    const gen = generatieRef.current
    setVerificare('se_citeste')
    let res = null
    try { res = await fetchUtilajInfo(id) } catch { res = null }
    if (gen !== generatieRef.current) return
    if (res && !res.error && Array.isArray(res.ultime_alimentari)) { setUltimeAlim(res.ultime_alimentari); setVerificare({ lista: res.ultime_alimentari }) }
    else setVerificare('eroare')
  }

  const siteInfo = santiere.find(s => s.id === siteSelectat)
  const rezervorSantier = butonRezervor(siteInfo)
  const campT = campTronson(siteInfo)
  const tronsonOk = valoriTronson(siteInfo, tronsonAles).ok
  const etichetaTronsonAles = !campT.arata ? null
    : tronsonAles === NU_STIU ? 'tronson: nu știu' : (() => { const t = campT.lista.find(x => String(x.id) === tronsonAles); return t ? etichetaTronsonQr(t) : null })()
  function alegeSantier(s) {
    if (s.id !== siteSelectat) { setSiteSelectat(s.id); setTronsonAles(propunereTronson(s)) }   // alt șantier = propunerea lui
    setMesajTronson(null)
  }
  // T4 r2: cele două decizii ale omului după un rezultat necunoscut (lista ultimelor alimentări + „nu s-a” / „S-A înregistrat”) — r2: un
  // singur bloc, folosit în formular și în avertismentul de la început (trimiterea nesigură pe un bon comun)
  const blocDecizie = () => (
    <>
      <button onClick={verificaUltimele} disabled={verificare === 'se_citeste'} style={{
        width: '100%', marginTop: 10, padding: 10, background: P.surface, color: P.text,
        border: `1px solid ${P.border}`, borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer',
      }}>{verificare === 'se_citeste' ? '⏳ Se citește lista…' : '🔄 Arată ultimele alimentări ale utilajului'}</button>
      {verificare === 'eroare' && <div style={{ marginTop: 8 }}>Lista nu s-a putut citi acum. Întreabă la birou.</div>}
      {Array.isArray(verificare?.lista) && (
        <div data-lista-verificare="1" style={{ marginTop: 8, color: P.text }}>
          <div style={{ color: '#FDE68A' }}>Ultimele alimentări înregistrate pe server (ziua, litrii, stația). Dacă o vezi aici pe a ta, NU trimite din nou.</div>
          {verificare.lista.length === 0 && <div style={{ marginTop: 4 }}>Nicio alimentare în listă.</div>}
          {verificare.lista.map((a, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, padding: '3px 0' }}>
              <span>{a.data}</span><span style={{ fontWeight: 700 }}>{a.litri}L</span><span>{a.statie}</span>
            </div>
          ))}
        </div>
      )}
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, color: P.text, cursor: 'pointer' }}>
        <input type="checkbox" checked={false} onChange={confirmaNeinregistrat} style={{ width: 20, height: 20 }} />
        Am verificat, nu s-a înregistrat
      </label>
      <button onClick={confirmaInregistrat} style={{
        width: '100%', marginTop: 10, padding: 10, background: P.surface, color: P.text,
        border: `1px solid ${P.border}`, borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer',
      }}>✅ Am verificat, S-A înregistrat (golește formularul)</button>
    </>
  )
  const labelSursa = sursa === 'oscar'
    ? `💧 ${rezervorSantier.nume || 'REZERVOR ȘANTIER'}`
    : sursa === 'rompetrol' ? '⛽ ROMPETROL (CARD GAZPET)' : '🏪 ALTE STAȚII'

  return (
    <div style={{
      minHeight: '100vh', background: P.bg, color: P.text,
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      maxWidth: 420, margin: '0 auto', padding: '16px 16px 40px',
    }}>
      {/* HEADER */}
      <div style={{ textAlign: 'center', marginBottom: 20, paddingTop: 12 }}>
        <div style={{ fontSize: 32, marginBottom: 4 }}>⛽🏗️</div>
        <div style={{ fontSize: 20, fontWeight: 800 }}>Gazpet QR</div>
        <div style={{ fontSize: 12, color: P.muted }}>Sistem alimentare rapidă</div>
      </div>

      {/* LOADING */}
      {step === 'loading' && (
        <div style={{ textAlign: 'center', padding: 40, color: P.muted }}>
          <div style={{ fontSize: 32, marginBottom: 12 }}>⏳</div>
          <div>Se încarcă informațiile utilajului...</div>
        </div>
      )}

      {/* ERROR */}
      {step === 'error' && (
        <div style={{ background: '#450A0A', border: `1px solid ${P.danger}`, padding: 20, borderRadius: 12, textAlign: 'center' }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>❌</div>
          <div style={{ fontWeight: 700, marginBottom: 8, color: '#FCA5A5' }}>Eroare</div>
          <div style={{ fontSize: 13, color: '#FECACA' }}>{error}</div>
          <button onClick={() => navigate('/login')} style={{
            marginTop: 16, padding: '10px 20px', background: P.danger,
            color: '#fff', border: 'none', borderRadius: 8, fontWeight: 700, cursor: 'pointer',
          }}>Închide</button>
        </div>
      )}

      {/* INFO */}
      {step === 'info' && utilaj && (
        <>
          <div style={{ background: P.surface, border: `1px solid ${P.border}`, borderRadius: 12, padding: 16, marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
              <div style={{ fontSize: 32 }}>🚛</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, fontSize: 15, lineHeight: 1.3 }}>{utilaj.marca} {utilaj.model}</div>
                <div style={{ fontSize: 12, color: P.muted, marginTop: 2 }}>{utilaj.cod_intern}</div>
                {utilaj.santier && <div style={{ fontSize: 11, color: P.primary, marginTop: 4 }}>📍 {utilaj.santier}</div>}
              </div>
            </div>
            {documente.filter(d => d.status !== 'valid').length > 0 && (
              <div style={{ marginTop: 10 }}>
                {documente.filter(d => d.status !== 'valid').map(d => (
                  <div key={d.nume} style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    padding: '4px 8px', borderRadius: 6, marginTop: 4,
                    background: d.status === 'expirat' ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)',
                  }}>
                    <span style={{ fontSize: 11 }}>{d.nume}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: d.status === 'expirat' ? P.danger : P.warning }}>
                      {d.status === 'expirat' ? '❌ Expirat' : `⚠️ ${d.zile}z`}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {service && service.nivel !== 'ok' && (
              <div style={{
                marginTop: 8, padding: '6px 10px', borderRadius: 6,
                background: service.nivel === 'critic' ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)',
              }}>
                <span style={{ fontSize: 11, color: service.nivel === 'critic' ? P.danger : P.warning }}>
                  🔧 {service.mesaj}
                </span>
              </div>
            )}
            {/* T4 r2: și după o reîncărcare a paginii, omul vede de la început că o trimitere anterioară are rezultat necunoscut */}
            {necunoscut && !(necunoscut.peBon && necunoscut.cheie) && (
              <div role="status" style={{ marginTop: 10, padding: 10, borderRadius: 8, fontSize: 12.5, fontWeight: 700, border: `1px solid ${P.warning}`, background: 'rgba(245,158,11,0.12)', color: '#FDE68A' }}>
                ⚠️ Alimentarea trimisă de pe acest telefon la {oraTrimiterii(necunoscut.la)}{Number.isFinite(necunoscut.litri) ? ` (${necunoscut.litri} L)` : ''}: {necunoscut.cerereAlta
                  ? 'e deja înregistrată cu alte date. Verifică înainte să trimiți alta.'
                  : necunoscut.cheie
                    ? 'nu știu dacă s-a înregistrat. Completează aceleași date și apasă «Trimite din nou» — nu se dublează; altfel verifică înainte să trimiți alta.'
                    : 'nu știu dacă s-a înregistrat. Verifică înainte să trimiți alta.'}
                <button onClick={confirmaInregistrat} style={{ display: 'block', width: '100%', marginTop: 8, padding: 10, background: P.surface, color: P.text, border: `1px solid ${P.border}`, borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                  ✅ Am verificat, S-A înregistrat
                </button>
              </div>
            )}
            {/* r2 (jak #1555 r1 P2, decizia coordonatorului: rămâne blocarea cu cele două butoane): trimiterea nesigură era pe un bon comun
                existent; după reîncărcare, un bon închis (de obicei chiar de această alimentare) nu mai apare la „continui un bon”, deci
                „aceleași date” nu se mai pot reface. Omul vede asta AICI, de la început, cu ambele decizii (nu trebuie să ghicească drumul). */}
            {necunoscut && necunoscut.peBon && necunoscut.cheie && (
              <div role="status" data-bon-necunoscut="1" style={{ marginTop: 10, padding: 10, borderRadius: 8, fontSize: 12.5, fontWeight: 700, border: `1px solid ${P.warning}`, background: 'rgba(245,158,11,0.12)', color: '#FDE68A' }}>
                ⚠️ Alimentarea trimisă de pe acest telefon la {oraTrimiterii(necunoscut.la)}{Number.isFinite(necunoscut.litri) ? ` (${necunoscut.litri} L)` : ''} pe bonul comun{necunoscut.bonCod ? ` ${necunoscut.bonCod}` : ''}: nu știu dacă s-a înregistrat.
                <div style={{ marginTop: 6, fontWeight: 600 }}>
                  Dacă bonul mai apare la «Bon comun — continui un bon», completează aceleași date și apasă «Trimite din nou» — nu se dublează.
                  Dacă bonul NU mai apare (s-a închis — de obicei chiar cu această alimentare), verifică lista de mai jos sau întreabă la birou și alege:
                </div>
                {blocDecizie()}
              </div>
            )}
            {ultimeAlim.length > 0 && (
              <details style={{ marginTop: 10 }}>
                <summary style={{ fontSize: 12, color: P.muted, cursor: 'pointer' }}>
                  ▶ Ultimele {ultimeAlim.length} alimentări
                </summary>
                <div style={{ marginTop: 6 }}>
                  {ultimeAlim.map((a, i) => (
                    <div key={i} style={{
                      display: 'flex', justifyContent: 'space-between',
                      fontSize: 11, color: P.muted, padding: '3px 0',
                      borderBottom: i < ultimeAlim.length - 1 ? `1px solid ${P.border}` : 'none',
                    }}>
                      <span>{a.data}</span>
                      <span style={{ fontWeight: 600, color: P.text }}>{a.litri}L</span>
                      <span>{a.statie}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button onClick={() => setStep('pin')} style={{
              padding: 18, background: P.success, color: '#fff', border: 'none',
              borderRadius: 12, fontWeight: 800, fontSize: 16, cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(16,185,129,.3)',
            }}>⛽ Alimentare nouă</button>
            <button onClick={() => setStep('manual')} style={{
              padding: 16, background: P.surface, color: P.text,
              border: `1px solid ${P.warning}55`, borderRadius: 12,
              fontWeight: 700, fontSize: 15, cursor: 'pointer',
            }}>📖 Manualul utilajului</button>
            <button disabled style={{
              padding: 14, background: 'transparent', color: P.muted,
              border: `1px solid ${P.border}`, borderRadius: 10,
              fontWeight: 600, fontSize: 13, cursor: 'not-allowed',
            }}>🐛 Raportează defect (în curând)</button>
          </div>
        </>
      )}

      {/* 📖 MANUAL — caută în cartea tehnică, fără PIN (nu e date sensibile) */}
      {step === 'manual' && utilaj && (
        <>
          <div style={{ background: P.surface, border: `1px solid ${P.border}`, borderRadius: 12, padding: 16, marginBottom: 12 }}>
            <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 2 }}>📖 Manualul utilajului</div>
            <div style={{ fontSize: 11, color: P.muted, marginBottom: 12 }}>
              {utilaj.marca} {utilaj.model} · întreabă în română — răspunsul vine tradus din carte, cu pagina citată
            </div>
            <textarea
              value={manualQ}
              onChange={e => setManualQ(e.target.value)}
              placeholder="ex: cum se demontează ventilele? ce presiune are supapa? ce ulei se pune?"
              rows={3}
              style={{
                width: '100%', boxSizing: 'border-box', background: P.bg, color: P.text,
                border: `1px solid ${P.border}`, borderRadius: 10, padding: '10px 12px',
                fontSize: 14, fontFamily: 'inherit', outline: 'none', resize: 'vertical',
              }}
            />
            <button onClick={handleAskManual} disabled={manualLoading || !manualQ.trim()} style={{
              marginTop: 10, width: '100%', padding: 14,
              background: manualLoading ? P.border : P.warning, color: '#1a1a1a',
              border: 'none', borderRadius: 10, fontWeight: 800, fontSize: 15,
              cursor: manualLoading ? 'wait' : 'pointer',
            }}>{manualLoading ? '⏳ Caut în manual...' : '🔍 Întreabă manualul'}</button>
            {manualErr && (
              <div style={{ marginTop: 10, padding: '8px 12px', borderRadius: 8, background: 'rgba(239,68,68,0.12)', color: '#FCA5A5', fontSize: 12 }}>
                {manualErr}
              </div>
            )}
          </div>

          {manualAnswer && (
            <div style={{ background: P.surface, border: `1px solid ${P.warning}55`, borderLeft: `3px solid ${P.warning}`, borderRadius: 12, padding: 14, marginBottom: 12, fontSize: 13, lineHeight: 1.5 }}>
              <MdLite text={manualAnswer} />
            </div>
          )}

          {manualSources.length > 0 && (
            <details style={{ background: P.surface, border: `1px solid ${P.border}`, borderRadius: 12, padding: '10px 14px', marginBottom: 12 }}>
              <summary style={{ fontSize: 12, color: P.muted, cursor: 'pointer' }}>
                ▶ Pasajele originale din carte ({manualSources.length}) — pot fi în germană/engleză
              </summary>
              {manualSources.map((s, i) => (
                <div key={i} style={{ marginTop: 10, paddingTop: 8, borderTop: `1px solid ${P.border}` }}>
                  <div style={{ fontSize: 10, color: P.primary, fontWeight: 700, marginBottom: 3 }}>{s.sursa} · {s.referinta}</div>
                  <div style={{ fontSize: 11, color: P.muted, lineHeight: 1.5 }}>{s.content}</div>
                </div>
              ))}
            </details>
          )}

          <button onClick={() => { setStep('info'); setManualErr('') }} style={{
            width: '100%', padding: 12, background: 'transparent', color: P.muted,
            border: `1px solid ${P.border}`, borderRadius: 10, fontWeight: 600, fontSize: 13, cursor: 'pointer',
          }}>← Înapoi</button>
        </>
      )}

      {/* PIN */}
      {step === 'pin' && (
        <div style={{ background: P.surface, border: `1px solid ${P.border}`, padding: 20, borderRadius: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>🔑 Introdu PIN-ul tău</div>
          <div style={{ fontSize: 12, color: P.muted, marginBottom: 16 }}>PIN-ul personal de șofer (4-6 cifre).</div>
          <input
            type="tel" inputMode="numeric" pattern="[0-9]*" maxLength={6}
            value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder="••••" autoFocus
            style={{
              width: '100%', padding: '16px 18px', fontSize: 28, textAlign: 'center',
              letterSpacing: '0.5em', fontWeight: 800,
              background: P.bg, color: P.text, border: `2px solid ${P.border}`,
              borderRadius: 10, outline: 'none', boxSizing: 'border-box',
            }}
          />
          <button
            onClick={() => pin.length >= 4 && setStep('santier')}
            disabled={pin.length < 4}
            style={{
              width: '100%', marginTop: 16, padding: 16,
              background: pin.length >= 4 ? P.success : P.border,
              color: '#fff', border: 'none', borderRadius: 10, fontWeight: 800, fontSize: 16,
              cursor: pin.length >= 4 ? 'pointer' : 'not-allowed', opacity: pin.length >= 4 ? 1 : 0.5,
            }}
          >Continuă →</button>
          <button onClick={() => setStep('info')} style={{
            width: '100%', marginTop: 8, padding: 10, background: 'transparent',
            color: P.muted, border: 'none', fontSize: 13, cursor: 'pointer',
          }}>← Înapoi</button>
        </div>
      )}

      {/* SANTIER — NOU — grid 2 coloane, butoane mari */}
      {step === 'santier' && (
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4, textAlign: 'center' }}>
            📍 Pe ce șantier ești?
          </div>
          <div style={{ fontSize: 12, color: P.muted, marginBottom: 16, textAlign: 'center' }}>
            Alege locul unde lucrezi azi
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
            {santiere.map(s => (
              <button
                key={s.id}
                onClick={() => alegeSantier(s)}
                style={{
                  padding: '18px 10px',
                  background: siteSelectat === s.id ? P.primary : P.surface,
                  border: `2px solid ${siteSelectat === s.id ? P.primary : P.border}`,
                  borderRadius: 12, color: '#fff', fontWeight: 800,
                  fontSize: 15, cursor: 'pointer', textAlign: 'center', lineHeight: 1.2,
                  boxShadow: siteSelectat === s.id ? '0 4px 12px rgba(37,99,235,.4)' : 'none',
                  transition: 'all 0.15s',
                }}
              >
                {butonRezervor(s).arata && (
                  <div style={{ fontSize: 16, marginBottom: 4 }}>💧</div>
                )}
                <div>{s.denumire_qr || s.name}</div>
                {s.denumire_qr && s.name && s.denumire_qr !== s.name && (
                  <div style={{
                    fontSize: 10, fontWeight: 500, marginTop: 5, opacity: .8,
                    lineHeight: 1.25, whiteSpace: 'normal', wordBreak: 'break-word',
                  }}>
                    {scurteazaNume(s.name)}
                  </div>
                )}
              </button>
            ))}
          </div>
          {/* TRONSON (08.12.2026): doar la șantierele cu cel puțin 2 tronsoane; „Nu știu” nu blochează, dar rămâne necompletat în rapoarte */}
          {siteSelectat && campT.arata && (
            <div style={{ marginBottom: 14 }}>
              <label htmlFor="qr-tronson" style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 6 }}>🧭 Tronson</label>
              <select id="qr-tronson" aria-label="Tronson" value={tronsonAles}
                onChange={e => { setTronsonAles(e.target.value); setMesajTronson(null) }}
                style={{
                  width: '100%', padding: 14, borderRadius: 10, fontSize: 15, fontWeight: 700,
                  background: P.surface, color: P.text, border: `2px solid ${tronsonOk ? P.border : P.warning}`,
                }}>
                <option value="">— alege tronsonul —</option>
                {campT.lista.map(t => <option key={t.id} value={String(t.id)}>{etichetaTronsonQr(t)}</option>)}
                <option value={NU_STIU}>Nu știu</option>
              </select>
              <div style={{ fontSize: 11, color: P.muted, marginTop: 4 }}>
                Propus: ultimul tronson pe care ai alimentat aici. Dacă nu știi, alege „Nu știu”.
              </div>
            </div>
          )}
          {siteSelectat && campT.nota && (
            <div style={{ padding: 10, borderRadius: 10, border: `1px solid ${P.border}`, color: P.muted, fontSize: 12, marginBottom: 12 }}>
              🧭 {campT.nota}
            </div>
          )}
          {mesajTronson && (
            <div role="alert" style={{ padding: 10, borderRadius: 10, border: `1px solid ${P.warning}`, background: 'rgba(245,158,11,0.12)', color: '#FDE68A', fontSize: 12, marginBottom: 12 }}>
              🧭 {mesajTronson}
            </div>
          )}
          <button
            onClick={() => siteSelectat && tronsonOk && setStep('sursa')}
            disabled={!siteSelectat || !tronsonOk}
            style={{
              width: '100%', padding: 16,
              background: siteSelectat && tronsonOk ? P.success : P.border,
              color: '#fff', border: 'none', borderRadius: 10, fontWeight: 800, fontSize: 16,
              cursor: siteSelectat && tronsonOk ? 'pointer' : 'not-allowed', opacity: siteSelectat && tronsonOk ? 1 : 0.5,
            }}
          >
            {!siteSelectat ? 'Alege șantierul' : !tronsonOk ? 'Alege tronsonul (sau „Nu știu”)' : `✅ ${siteInfo?.denumire_qr || 'Ales'} — Continuă →`}
          </button>
          <button onClick={() => setStep('pin')} style={{
            width: '100%', marginTop: 8, padding: 10, background: 'transparent',
            color: P.muted, border: 'none', fontSize: 13, cursor: 'pointer',
          }}>← Înapoi</button>
        </div>
      )}

      {/* SURSA */}
      {step === 'sursa' && (
        <div>
          <div style={{ fontSize: 13, color: P.muted, marginBottom: 12, textAlign: 'center' }}>
            📍 {siteInfo?.denumire_qr || 'Șantier ales'}{etichetaTronsonAles ? ` · 🧭 ${etichetaTronsonAles}` : ''}
          </div>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12, textAlign: 'center' }}>
            🛢️ De unde alimentezi?
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {rezervorSantier.arata && (
              <button
                onClick={() => {
                  setSursa('oscar')
                  setBonMode('individual')
                  setEroareRezervor(null)
                  setStep('cantitate')
                }}
                style={{
                  padding: 20, background: P.oscar, color: '#fff', border: 'none',
                  borderRadius: 12, fontWeight: 800, fontSize: 16, cursor: 'pointer',
                  textAlign: 'left', boxShadow: '0 4px 12px rgba(59,130,246,.3)',
                }}
              >
                <div style={{ fontSize: 24, marginBottom: 4 }}>💧</div>
                <div>Rezervor șantier — {rezervorSantier.nume}</div>
                <div style={{ fontSize: 12, opacity: 0.85, marginTop: 4, fontWeight: 500 }}>
                  Alimentare directă din rezervorul Gazpet de pe șantier
                </div>
              </button>
            )}
            {!rezervorSantier.arata && rezervorSantier.mesaj && (
              <div style={{ padding: 12, borderRadius: 10, border: `1px solid ${P.warning}`, background: 'rgba(245,158,11,0.12)', color: '#FDE68A', fontSize: 12 }}>
                💧 {rezervorSantier.mesaj}
              </div>
            )}
            <button
              onClick={() => { setSursa('rompetrol'); setEroareRezervor(null); setStep('bon_tip') }}
              style={{
                padding: 20, background: P.rompetrol, color: '#fff', border: 'none',
                borderRadius: 12, fontWeight: 800, fontSize: 16, cursor: 'pointer',
                textAlign: 'left', boxShadow: '0 4px 12px rgba(245,158,11,.3)',
              }}
            >
              <div style={{ fontSize: 24, marginBottom: 4 }}>⛽</div>
              <div>Rompetrol (CARD GAZPET)</div>
              <div style={{ fontSize: 12, opacity: 0.85, marginTop: 4, fontWeight: 500 }}>
                Stație Rompetrol cu cardul de combustibil Gazpet
              </div>
            </button>
            <button
              onClick={() => { setSursa('benzinarie'); setEroareRezervor(null); setStep('bon_tip') }}
              style={{
                padding: 20, background: P.benzinarie, color: '#fff', border: 'none',
                borderRadius: 12, fontWeight: 800, fontSize: 16, cursor: 'pointer',
                textAlign: 'left', boxShadow: '0 4px 12px rgba(139,92,246,.3)',
              }}
            >
              <div style={{ fontSize: 24, marginBottom: 4 }}>🏪</div>
              <div>Alte Stații</div>
              <div style={{ fontSize: 12, opacity: 0.85, marginTop: 4, fontWeight: 500 }}>
                OMV, Petrom, MOL, Rompetrol — card sau cash
              </div>
            </button>
          </div>
          <button onClick={() => setStep('santier')} style={{
            width: '100%', marginTop: 12, padding: 10, background: 'transparent',
            color: P.muted, border: 'none', fontSize: 13, cursor: 'pointer',
          }}>← Înapoi</button>
        </div>
      )}

      {/* BON_TIP */}
      {step === 'bon_tip' && (
        <div>
          <div style={{ fontSize: 13, color: P.muted, marginBottom: 4, textAlign: 'center' }}>
            📍 {siteInfo?.denumire_qr} · {sursa === 'rompetrol' ? '⛽ Rompetrol (CARD GAZPET)' : '🏪 Alte Stații'}
          </div>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4, textAlign: 'center' }}>
            🧾 Cum e bonul?
          </div>
          <div style={{ fontSize: 12, color: P.muted, marginBottom: 14, textAlign: 'center' }}>
            Bonul e doar pentru acest utilaj, sau alimentezi mai multe utilaje din același bon?
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button onClick={() => { setBonMode('individual'); setStep('cantitate') }} style={{
              padding: 18, background: P.surface, color: P.text, border: `1px solid ${P.border}`,
              borderRadius: 12, fontWeight: 700, fontSize: 15, cursor: 'pointer', textAlign: 'left',
            }}>
              <div style={{ fontSize: 22, marginBottom: 4 }}>🚛</div>
              <div>Doar acest utilaj</div>
              <div style={{ fontSize: 12, color: P.muted, marginTop: 4, fontWeight: 500 }}>
                Un bon = un utilaj (cazul normal)
              </div>
            </button>
            <button onClick={() => { setBonMode('creeaza_bon'); setStep('cantitate') }} style={{
              padding: 18, background: '#1E3A5F', color: '#fff', border: `1px solid ${P.primary}`,
              borderRadius: 12, fontWeight: 700, fontSize: 15, cursor: 'pointer', textAlign: 'left',
            }}>
              <div style={{ fontSize: 22, marginBottom: 4 }}>📋</div>
              <div>Bon comun — sunt primul</div>
              <div style={{ fontSize: 12, opacity: 0.85, marginTop: 4, fontWeight: 500 }}>
                Creez bonul (ex: 500L) — ceilalți șoferi de pe {siteInfo?.denumire_qr} îl văd automat
              </div>
              {campT.arata && (
                <div style={{ fontSize: 11, opacity: 0.85, marginTop: 4, fontWeight: 500 }}>🧭 Tronsonul nu se trimite la bon comun nou (se completează din Logistică).</div>
              )}
            </button>
            <button onClick={() => {
              setBonMode('leaga_bon'); setBonVerificat(null)
              incarcaBonuriSite(siteSelectat); setStep('bon_site')
            }} style={{
              padding: 18, background: '#3D2F5F', color: '#fff', border: `1px solid ${P.benzinarie}`,
              borderRadius: 12, fontWeight: 700, fontSize: 15, cursor: 'pointer', textAlign: 'left',
            }}>
              <div style={{ fontSize: 22, marginBottom: 4 }}>🔗</div>
              <div>Bon comun — continui un bon</div>
              <div style={{ fontSize: 12, opacity: 0.85, marginTop: 4, fontWeight: 500 }}>
                Alimentez din bonul deschis de alt șofer pe {siteInfo?.denumire_qr}
              </div>
            </button>
          </div>
          <button onClick={() => setStep('sursa')} style={{
            width: '100%', marginTop: 12, padding: 10, background: 'transparent',
            color: P.muted, border: 'none', fontSize: 13, cursor: 'pointer',
          }}>← Înapoi</button>
        </div>
      )}

      {/* BON_SITE — NOU — bonuri active azi pe șantier */}
      {step === 'bon_site' && (
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4, textAlign: 'center' }}>
            🔗 Bonuri deschise azi
          </div>
          <div style={{ fontSize: 12, color: P.muted, marginBottom: 16, textAlign: 'center' }}>
            📍 {siteInfo?.denumire_qr} · {sursa === 'rompetrol' ? '⛽ Rompetrol (CARD GAZPET)' : '🏪 Alte Stații'}
          </div>
          {bonuriSiteLoading && (
            <div style={{ textAlign: 'center', padding: 24, color: P.muted }}>⏳ Se caută bonurile...</div>
          )}
          {!bonuriSiteLoading && bonuriSiteEroare && (
            <div style={{ background: P.surface, border: `1px solid ${P.border}`, borderRadius: 12, padding: 20, textAlign: 'center' }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>⚠️</div>
              <div style={{ fontWeight: 700, marginBottom: 16 }}>{bonuriSiteEroare}</div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button onClick={() => incarcaBonuriSite(siteSelectat)} style={{
                  padding: '10px 20px', background: P.benzinarie, color: '#fff',
                  border: 'none', borderRadius: 8, fontWeight: 700, fontSize: 14, cursor: 'pointer',
                }}>↻ Încearcă din nou</button>
                <button onClick={() => setStep('pin')} style={{
                  padding: '10px 20px', background: 'transparent', color: P.muted,
                  border: `1px solid ${P.border}`, borderRadius: 8, fontWeight: 600, fontSize: 14, cursor: 'pointer',
                }}>🔑 Schimbă PIN-ul</button>
              </div>
            </div>
          )}
          {!bonuriSiteLoading && !bonuriSiteEroare && bonuriSite.length === 0 && (
            <div style={{ background: P.surface, border: `1px solid ${P.border}`, borderRadius: 12, padding: 20, textAlign: 'center' }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>🔍</div>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>Niciun bon deschis azi</div>
              <div style={{ fontSize: 12, color: P.muted, marginBottom: 16 }}>
                Nu există bonuri deschise azi pe {siteInfo?.denumire_qr}. Dacă știi codul, îl poți introduce manual.
              </div>
              <button onClick={() => { setBonCod(''); setStep('bon_cod') }} style={{
                padding: '10px 20px', background: P.benzinarie, color: '#fff',
                border: 'none', borderRadius: 8, fontWeight: 700, fontSize: 14, cursor: 'pointer',
              }}>🔢 Introdu cod manual</button>
            </div>
          )}
          {!bonuriSiteLoading && bonuriSite.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {bonuriSite.map(bon => (
                <button key={bon.id} onClick={() => {
                  setBonVerificat(bon); setBonCod(bon.cod_bon || ''); setStep('cantitate')
                }} style={{
                  padding: 18, background: '#1E3A5F', color: '#fff',
                  border: `2px solid ${P.primary}`, borderRadius: 12,
                  fontWeight: 700, fontSize: 14, cursor: 'pointer', textAlign: 'left',
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: 16 }}>
                      {/* lista de pe șantier nu mai are codul (09.12.2026): bonul se recunoaște după sursă și litri */}
                      {bon.qr_sursa === 'rompetrol' ? '⛽ Bon Rompetrol' : '🏪 Bon Alte Stații'}{bon.cod_bon ? ` #${bon.cod_bon}` : ''}
                    </span>
                    <span style={{
                      padding: '2px 8px', borderRadius: 6, fontSize: 11, fontWeight: 800,
                      background: bon.litri_ramasi > 0 ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)',
                      color: bon.litri_ramasi > 0 ? '#A7F3D0' : '#FCA5A5',
                    }}>
                      {bon.litri_ramasi > 0 ? `${bon.litri_ramasi}L disponibil` : 'Complet'}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, opacity: 0.85 }}>
                    Total: {bon.total_litri}L · Distribuit: {bon.litri_distribuiti}L · {bon.nr_utilaje} utilaje
                  </div>
                  {bon.creat_de && (
                    <div style={{ fontSize: 11, opacity: 0.7, marginTop: 4 }}>Creat de: {bon.creat_de}</div>
                  )}
                </button>
              ))}
              <button onClick={() => { setBonCod(''); setStep('bon_cod') }} style={{
                padding: 12, background: 'transparent', color: P.muted,
                border: `1px dashed ${P.border}`, borderRadius: 10,
                fontWeight: 600, fontSize: 13, cursor: 'pointer',
              }}>🔢 Alt bon (introdu cod manual)</button>
            </div>
          )}
          <button onClick={() => setStep('bon_tip')} style={{
            width: '100%', marginTop: 12, padding: 10, background: 'transparent',
            color: P.muted, border: 'none', fontSize: 13, cursor: 'pointer',
          }}>← Înapoi</button>
        </div>
      )}

      {/* BON_COD — fallback cod manual */}
      {step === 'bon_cod' && (
        <div style={{ background: P.surface, border: `1px solid ${P.border}`, padding: 20, borderRadius: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>🔗 Codul bonului</div>
          <div style={{ fontSize: 12, color: P.muted, marginBottom: 16 }}>Tastează codul bonului.</div>
          <input
            type="tel" inputMode="numeric" pattern="[0-9]*" maxLength={6}
            value={bonCod} onChange={e => { setBonCod(e.target.value.replace(/\D/g, '')); setBonVerificat(null) }}
            placeholder="••••" autoFocus
            style={{
              width: '100%', padding: '16px 18px', fontSize: 28, textAlign: 'center',
              letterSpacing: '0.4em', fontWeight: 800,
              background: P.bg, color: P.text, border: `2px solid ${P.border}`,
              borderRadius: 10, outline: 'none', boxSizing: 'border-box',
            }}
          />
          {bonVerificat && (
            <div style={{ marginTop: 12, padding: 12, background: '#064E3B', borderRadius: 8, border: `1px solid ${P.success}` }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#A7F3D0', marginBottom: 4 }}>✅ Bon găsit</div>
              <div style={{ fontSize: 12, color: '#D1FAE5' }}>
                {bonVerificat.qr_sursa === 'rompetrol' ? '⛽ Rompetrol (CARD GAZPET)' : '🏪 Alte Stații'} · Total {bonVerificat.total_litri}L
              </div>
              <div style={{ fontSize: 12, color: '#D1FAE5', marginTop: 2 }}>
                Rămas: <strong style={{ color: '#fff' }}>{bonVerificat.litri_ramasi}L</strong> ({bonVerificat.nr_utilaje} utilaje)
              </div>
            </div>
          )}
          {!bonVerificat ? (
            <button onClick={verifBon} disabled={bonCod.length < 3 || bonVerifLoading} style={{
              width: '100%', marginTop: 16, padding: 16,
              background: bonCod.length >= 3 ? P.benzinarie : P.border,
              color: '#fff', border: 'none', borderRadius: 10, fontWeight: 800, fontSize: 16,
              cursor: bonCod.length >= 3 ? 'pointer' : 'not-allowed',
              opacity: bonCod.length >= 3 ? 1 : 0.5,
            }}>{bonVerifLoading ? '⏳ Se verifică...' : '🔍 Verifică bonul'}</button>
          ) : (
            <button onClick={() => setStep('cantitate')} style={{
              width: '100%', marginTop: 16, padding: 16,
              background: P.success, color: '#fff', border: 'none', borderRadius: 10,
              fontWeight: 800, fontSize: 16, cursor: 'pointer',
            }}>Continuă →</button>
          )}
          <button onClick={() => setStep('bon_site')} style={{
            width: '100%', marginTop: 8, padding: 10, background: 'transparent',
            color: P.muted, border: 'none', fontSize: 13, cursor: 'pointer',
          }}>← Înapoi</button>
        </div>
      )}

      {/* CANTITATE */}
      {step === 'cantitate' && (
        <div style={{ background: P.surface, border: `1px solid ${P.border}`, padding: 20, borderRadius: 12 }}>
          <div style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
            <div style={{
              display: 'inline-block', padding: '4px 10px',
              background: sursa === 'oscar' ? P.oscar : (sursa === 'rompetrol' ? P.rompetrol : P.benzinarie),
              color: '#fff', borderRadius: 6, fontSize: 11, fontWeight: 700,
            }}>
              {labelSursa}
              {bonMode === 'creeaza_bon' && ' · 📋 BON COMUN NOU'}
              {bonMode === 'leaga_bon' && bonVerificat && ` · 🔗 BON${bonVerificat.cod_bon ? ` ${bonVerificat.cod_bon}` : ' COMUN'}`}
            </div>
            <div style={{
              display: 'inline-block', padding: '4px 10px',
              background: 'rgba(37,99,235,0.2)', color: P.primary,
              borderRadius: 6, fontSize: 11, fontWeight: 700,
            }}>📍 {siteInfo?.denumire_qr}</div>
          </div>

          {bonMode === 'leaga_bon' && bonVerificat && (
            <div style={{ padding: 10, background: P.bg, borderRadius: 8, marginBottom: 14, fontSize: 12, color: P.muted }}>
              🔗 Bon{bonVerificat.cod_bon ? ` ${bonVerificat.cod_bon}` : ' comun'}: rămas{' '}
              <strong style={{ color: P.success }}>{bonVerificat.litri_ramasi}L</strong> din {bonVerificat.total_litri}L
            </div>
          )}

          {/* Varianta B (owner 08.12.2026): la bon comun nou tronsonul ales nu se trimite — nota o spune (doar unde câmpul există) */}
          {bonMode === 'creeaza_bon' && campT.arata && (
            <div style={{ padding: 10, background: P.bg, borderRadius: 8, marginBottom: 14, fontSize: 12, color: P.muted }}>
              🧭 {NOTA_TRONSON_BON_COMUN_NOU}
            </div>
          )}

          {bonMode === 'creeaza_bon' && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: P.text, marginBottom: 4 }}>
                📋 Total litri pe bon (tot bonul)
              </div>
              <div style={{ fontSize: 11, color: P.muted, marginBottom: 8 }}>
                Cantitatea TOTALĂ de pe bonul fiscal (ex: 500L care se împarte la mai multe utilaje).
              </div>
              <div style={{ position: 'relative' }}>
                <input
                  type="number" inputMode="decimal" min="0.1" step="0.1"
                  value={totalBon} onChange={e => setTotalBon(e.target.value)} placeholder="500"
                  style={{
                    width: '100%', padding: '12px 50px 12px 16px', fontSize: 24, textAlign: 'right',
                    fontWeight: 700, background: P.bg, color: P.primary, border: `2px solid ${P.primary}`,
                    borderRadius: 10, outline: 'none', boxSizing: 'border-box',
                  }}
                />
                <div style={{
                  position: 'absolute', right: 16, top: '50%', transform: 'translateY(-50%)',
                  fontSize: 16, fontWeight: 700, color: P.muted, pointerEvents: 'none',
                }}>L</div>
              </div>
            </div>
          )}

          {/* Ore / Km ÎNAINTE de litri — obligatorii (07.12.2026): mașina = km, utilajul = ore,
              tip nesigur = ambele câmpuri, cel puțin unul. Regula: src/lib/qrCitireBord.js */}
          {utilaj && (() => {
            const tipSigur = tipBord === TIP_KM || tipBord === TIP_ORE
            const lipsaAmbele = !tipSigur && aratLipsaBord && bord.lipsa
            const camp = (c) => {
              const eKm = c === 'km'
              const val = eKm ? kmBord : oreBord
              const err = bord.erori[c]
              const scris = val.trim() !== '' || (eKm ? kmInvalid : oreInvalid)
              // Eroarea de format se vede imediat; lipsa doar după prima apăsare pe „Trimite”.
              // La tip nesigur, lipsa se spune o singură dată, sub ambele câmpuri.
              const arataEroare = !!err && (scris || (aratLipsaBord && tipSigur))
              const ultim = eKm ? utilaj.km_actuali : utilaj.ore_functionare
              const culoare = arataEroare || (lipsaAmbele && !scris) ? P.danger : scris ? P.primary : P.warning
              return (
                <div style={{ marginBottom: tipSigur ? 0 : 12 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: P.text, marginBottom: 4 }}>
                    {eKm ? '🛣️ Km la bord' : '⏱️ Ore funcționare bord'}{' '}
                    {tipSigur && (
                      <span style={{ fontWeight: 700, color: P.warning, fontSize: 12 }}>(obligatoriu)</span>
                    )}
                  </div>
                  {ultim != null && (
                    <div style={{ fontSize: 11, color: P.muted, marginBottom: 8 }}>
                      Ultima valoare: {Number(ultim).toLocaleString('ro-RO')} {eKm ? 'km' : 'ore'}
                    </div>
                  )}
                  <input
                    ref={eKm ? kmRef : oreRef}
                    type="number" inputMode={eKm ? 'numeric' : 'decimal'} min="0" step="any" value={val}
                    onChange={e => (eKm ? setKmBord : setOreBord)(e.target.value)}
                    // onInput vine la fiecare tastă, și când value rămâne '' (onChange din React nu vine atunci)
                    onInput={e => (eKm ? setKmInvalid : setOreInvalid)(e.target.validity?.badInput === true)}
                    onBlur={e => (eKm ? setKmInvalid : setOreInvalid)(e.target.validity?.badInput === true)}
                    placeholder={eKm ? 'ex: 125400' : 'ex: 3450'}
                    aria-invalid={culoare === P.danger}
                    style={{
                      width: '100%', padding: '12px 14px', fontSize: 16,
                      background: P.bg, color: P.text, border: `2px solid ${culoare}`,
                      borderRadius: 10, outline: 'none', boxSizing: 'border-box',
                    }}
                  />
                  {arataEroare && (
                    <div style={{ marginTop: 6, fontSize: 13, fontWeight: 700, color: '#FCA5A5' }}>⚠️ {err}</div>
                  )}
                </div>
              )
            }
            if (tipSigur) {
              return <div style={{ marginBottom: 16 }}>{camp(tipBord === TIP_KM ? 'km' : 'ore')}</div>
            }
            // Tip nesigur: ambele câmpuri, cel puțin unul completat
            return (
              <div style={{
                marginBottom: 16, padding: 12, borderRadius: 10,
                border: `1px solid ${lipsaAmbele ? P.danger : P.border}`,
              }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: P.warning, marginBottom: 10 }}>
                  Scrie km SAU orele de la bord (cel puțin una, obligatoriu)
                </div>
                {camp('km')}
                {camp('ore')}
                {lipsaAmbele && (
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#FCA5A5' }}>⚠️ {bord.mesaj}</div>
                )}
              </div>
            )
          })()}

          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>
            {bonMode === 'individual' ? '⛽ Câți litri ai alimentat?' : '⛽ Cât a luat ACEST utilaj?'}
          </div>
          <div style={{ fontSize: 12, color: P.muted, marginBottom: 16 }}>
            {bonMode === 'individual'
              ? 'Introduce cantitatea exactă (poți pune și zecimale).'
              : 'Cantitatea pusă în utilajul curent (din bonul comun).'}
          </div>
          <div style={{ position: 'relative' }}>
            <input
              type="number" inputMode="decimal" min="0.1" max="2000" step="0.1"
              value={cantitate} onChange={e => setCantitate(e.target.value)}
              placeholder="0" autoFocus
              style={{
                width: '100%', padding: '16px 70px 16px 18px', fontSize: 36, textAlign: 'right',
                fontWeight: 800, background: P.bg, color: P.text, border: `2px solid ${P.border}`,
                borderRadius: 10, outline: 'none', boxSizing: 'border-box',
              }}
            />
            <div style={{
              position: 'absolute', right: 18, top: '50%', transform: 'translateY(-50%)',
              fontSize: 20, fontWeight: 700, color: P.muted, pointerEvents: 'none',
            }}>L</div>
          </div>

          {sursa !== 'oscar' && bonMode !== 'leaga_bon' && (
            <div style={{ marginTop: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: P.text, marginBottom: 4 }}>
                📸 Poză bon{' '}
                {sursa === 'rompetrol' ? '(recomandat)' : '(obligatoriu pentru alte stații)'}
              </div>
              <div style={{ fontSize: 11, color: P.muted, marginBottom: 10 }}>
                Fotografiază bonul fiscal — ajută biroul la reconciliere și ANAF.
              </div>
              {!fotoPreview ? (
                <label style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  padding: 16, background: P.bg, border: `2px dashed ${P.border}`,
                  borderRadius: 10, cursor: 'pointer', color: P.muted, fontSize: 14, fontWeight: 600,
                }}>
                  {fotoProcessing ? '⏳ Se procesează...' : '📷 Fă o poză bonului'}
                  <input type="file" accept="image/*" capture="environment"
                    onChange={handleFotoSelect} style={{ display: 'none' }} disabled={fotoProcessing} />
                </label>
              ) : (
                <div style={{ position: 'relative' }}>
                  <img src={fotoPreview} alt="Bon" style={{
                    width: '100%', maxHeight: 200, objectFit: 'contain',
                    borderRadius: 10, border: `1px solid ${P.border}`, background: P.bg,
                  }} />
                  <button onClick={() => { setFotoBon(null); setFotoPreview(null) }} style={{
                    position: 'absolute', top: 8, right: 8, width: 32, height: 32,
                    background: P.danger, color: '#fff', border: 'none', borderRadius: '50%',
                    fontSize: 16, cursor: 'pointer', fontWeight: 700,
                  }}>×</button>
                  <div style={{
                    position: 'absolute', bottom: 8, left: 8, padding: '4px 10px',
                    background: 'rgba(16,185,129,0.9)', color: '#fff', borderRadius: 6,
                    fontSize: 11, fontWeight: 700,
                  }}>✅ Bon atașat</div>
                </div>
              )}
            </div>
          )}

          {/* Poza pompei: la stații (lângă bon) și, din 07.12.2026, la rezervorul șantierului (contorul pompei) — opțională */}
          {(sursa === 'oscar' || bonMode !== 'leaga_bon') && (
            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: P.text, marginBottom: 4 }}>
                {sursa === 'oscar' ? '⛽ Poză contor pompă rezervor' : '⛽ Poză pompă (afișaj litri/lei)'}{' '}
                <span style={{ color: P.muted, fontWeight: 400 }}>— opțional</span>
              </div>
              <div style={{ fontSize: 11, color: P.muted, marginBottom: 10 }}>
                {sursa === 'oscar'
                  ? 'Fotografiază contorul pompei rezervorului după alimentare — ajută biroul la închiderea zilei.'
                  : 'Fotografiază afișajul pompei — dublă dovadă alături de bon.'}
              </div>
              {!fotoPompaPreview ? (
                <label style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  padding: 16, background: P.bg, border: `2px dashed ${P.border}`,
                  borderRadius: 10, cursor: 'pointer', color: P.muted, fontSize: 14, fontWeight: 600,
                }}>
                  {fotoPompaProcessing ? '⏳ Se procesează...' : '📷 Fă o poză pompei'}
                  <input type="file" accept="image/*" capture="environment"
                    onChange={handleFotoPompaSelect} style={{ display: 'none' }} disabled={fotoPompaProcessing} />
                </label>
              ) : (
                <div style={{ position: 'relative' }}>
                  <img src={fotoPompaPreview} alt="Pompă" style={{
                    width: '100%', maxHeight: 200, objectFit: 'contain',
                    borderRadius: 10, border: `1px solid ${P.border}`, background: P.bg,
                  }} />
                  <button onClick={() => { setFotoPompa(null); setFotoPompaPreview(null) }} style={{
                    position: 'absolute', top: 8, right: 8, width: 32, height: 32,
                    background: P.danger, color: '#fff', border: 'none', borderRadius: '50%',
                    fontSize: 16, cursor: 'pointer', fontWeight: 700,
                  }}>×</button>
                  <div style={{
                    position: 'absolute', bottom: 8, left: 8, padding: '4px 10px',
                    background: 'rgba(245,158,11,0.9)', color: '#fff', borderRadius: 6,
                    fontSize: 11, fontWeight: 700,
                  }}>✅ Pompă atașată</div>
                </div>
              )}
            </div>
          )}

          {(() => {
            const cantOk = cantitate && parseFloat(cantitate) > 0
            const altStatiieFotoLipsa = sursa === 'benzinarie' && bonMode !== 'leaga_bon' && !fotoBon
            const totalBonLipsa = bonMode === 'creeaza_bon' && (!totalBon || parseFloat(totalBon) <= 0)
            const totalBonPreaMic = bonMode === 'creeaza_bon' && totalBon && cantitate && parseFloat(totalBon) < parseFloat(cantitate)
            // r6: după CERERE_ALTA formularul nu mai trimite până când omul alege în panoul de mai jos (nici cu date schimbate)
            const cerereAlta = sursa === 'oscar' && eroareRezervor?.cerereAlta === true
            // T4 r2: o trimitere anterioară fără cheie are rezultat necunoscut → nimic nu pleacă până la bifa „Am verificat, nu s-a înregistrat”
            // 29.12.2026: marcajul are cheia cererii și formularul are ACEEAȘI amprentă (sursă / mod cu cheie) → „Trimite din nou”, nu blocare
            const retrimiteCuCheie = !!necunoscut && cuCheieStatie(sursa, bonMode) && decizieTrimitere(necunoscut, amprentaFormular(bord.valori)).fel === 'retrimite'
            const blocatNecunoscut = !!necunoscut && !retrimiteCuCheie
            const blocat = !cantOk || submitting || altStatiieFotoLipsa || totalBonLipsa || totalBonPreaMic || cerereAlta || blocatNecunoscut
            // Citirea de la bord lipsă / greșită NU intră în `blocat`: când e singura problemă, butonul rămâne
            // apăsabil, ca apăsarea să arate câmpul (doSubmit nu trimite); altfel e dezactivat ca înainte.
            const lipsaBord = !bord.ok
            let label = '✅ Trimite alimentarea'
            if (submitting) label = '⏳ Se trimite...'
            else if (cerereAlta) label = '⬆️ Alege mai sus ce faci'
            else if (blocatNecunoscut) label = '🔒 Verifică întâi dacă s-a înregistrat'
            else if (retrimiteCuCheie && !lipsaBord && cantOk) label = '🔁 Trimite din nou (nu se dublează)'
            else if (sursa === 'oscar' && eroareRezervor?.necunoscut && !lipsaBord && cantOk) label = '🔁 Trimite din nou (nu se dublează)'
            else if (totalBonLipsa) label = '📋 Completează totalul bonului'
            else if (totalBonPreaMic) label = '⚠️ Cantitatea > total bon'
            else if (lipsaBord) label = `${tipBord === TIP_ORE ? '⏱️' : '🛣️'} ${bord.mesaj}`
            else if (altStatiieFotoLipsa) label = '📸 Adaugă poza bonului'
            else if (bonMode === 'creeaza_bon') label = '✅ Creează bon + trimite'
            const dezactivat = blocat
            return (
              <>
              {cerereAlta && (() => {
                // r8 (Jakarinos r7): „sigur” doar când toate trimiterile au avut aceeași cantitate; altfel lista + cel mult un indiciu
                const { posibile = [], sigur = null, probabil = null } = eroareRezervor
                const deAcum = parseFloat(cantitate)
                const ceSalvat = sigur != null
                  ? <>Pe server este deja înregistrată, din rezervor, alimentarea de <strong style={{ color: '#fff' }}>{sigur} L</strong> (trimisă mai devreme de pe acest telefon).</>
                  : posibile.length > 1
                    ? <>Pe server este deja înregistrată una dintre trimiterile de mai devreme de pe acest telefon: <strong style={{ color: '#fff' }}>{posibile.map(l => `${l} L`).join(' sau ')}</strong> — nu știm sigur care{probabil != null ? ` (cel mai probabil ${probabil} L)` : ''}. Întreabă biroul.</>
                    : <>Pe server este deja înregistrată o alimentare din rezervor cu alte date; cantitatea ei nu o știm. Întreabă biroul.</>
                return (
                  <div role="alert" style={{
                    marginTop: 16, padding: 12, borderRadius: 10, fontSize: 13, fontWeight: 600, lineHeight: 1.5,
                    border: `1px solid ${P.danger}`, background: 'rgba(239,68,68,0.12)', color: '#FCA5A5',
                  }}>
                    <div style={{ fontWeight: 800, marginBottom: 6 }}>⚠️ Nimic nou trimis.</div>
                    <div>{ceSalvat}</div>
                    <div style={{ marginTop: 6 }}>Ce ai completat acum{Number.isFinite(deAcum) && deAcum > 0 ? ` (${deAcum} L)` : ''} NU s-a trimis. Alege:</div>
                    <button onClick={() => golesteFormularul()} style={{
                      width: '100%', marginTop: 10, padding: 12, background: P.surface, color: P.text,
                      border: `1px solid ${P.border}`, borderRadius: 8, fontWeight: 700, fontSize: 14, cursor: 'pointer',
                    }}>✅ E aceeași alimentare — nu mai trimit nimic</button>
                    <button onClick={() => { elibereazaCheiaUtilajului(); setEroareRezervor(null) }} style={{
                      width: '100%', marginTop: 8, padding: 12, background: 'transparent', color: '#FDE68A',
                      border: `1px solid ${P.warning}`, borderRadius: 8, fontWeight: 700, fontSize: 14, cursor: 'pointer',
                    }}>➕ Am mai alimentat o dată — înregistrez ÎNCĂ o alimentare</button>
                  </div>
                )
              })()}
              {/* T4 r2: rezultat necunoscut fără cheie de cerere: trimiterea e BLOCATĂ până omul verifică (lista / biroul) și bifează explicit */}
              {/* 29.12.2026: cu cheia cererii și aceleași date → doar avertismentul + „Trimite din nou (nu se dublează)” (butonul de mai jos) */}
              {necunoscut && retrimiteCuCheie && (
                <div role="alert" data-retrimite-cheie="1" style={{
                  marginTop: 16, padding: 12, borderRadius: 10, fontSize: 13, fontWeight: 600, lineHeight: 1.5,
                  border: `1px solid ${P.warning}`, background: 'rgba(245,158,11,0.12)', color: '#FDE68A',
                }}>
                  <div style={{ fontWeight: 800, marginBottom: 6 }}>
                    ⚠️ Alimentarea trimisă la {oraTrimiterii(necunoscut.la)}{Number.isFinite(necunoscut.litri) ? ` (${necunoscut.litri} L${NUME_SURSA[necunoscut.sursa] ? `, ${NUME_SURSA[necunoscut.sursa]}` : ''})` : ''}: nu știu dacă s-a înregistrat.
                  </div>
                  <div>{MESAJ_NECUNOSCUT_CU_CHEIE}</div>
                  {!necunoscut.pastrat && <div style={{ marginTop: 6 }}>Telefonul nu poate păstra acest avertisment: dacă reîncarci pagina, nu-l mai vezi. Trimite din nou de aici, fără să reîncarci.</div>}
                </div>
              )}
              {necunoscut && !retrimiteCuCheie && (
                <div role="alert" style={{
                  marginTop: 16, padding: 12, borderRadius: 10, fontSize: 13, fontWeight: 600, lineHeight: 1.5,
                  border: `1px solid ${P.warning}`, background: 'rgba(245,158,11,0.12)', color: '#FDE68A',
                }}>
                  <div style={{ fontWeight: 800, marginBottom: 6 }}>
                    ⚠️ Alimentarea trimisă la {oraTrimiterii(necunoscut.la)}{Number.isFinite(necunoscut.litri) ? ` (${necunoscut.litri} L${NUME_SURSA[necunoscut.sursa] ? `, ${NUME_SURSA[necunoscut.sursa]}` : ''})` : ''}: {necunoscut.cerereAlta ? 'e deja înregistrată cu alte date.' : 'nu știu dacă s-a înregistrat.'}
                  </div>
                  {/* cu cheie (date schimbate) / CERERE_ALTA / fără cheie: blocarea de până acum, cu mesajul potrivit */}
                  <div>{necunoscut.cerereAlta ? MESAJ_CERERE_ALTA_STATIE : necunoscut.cheie ? MESAJ_DATE_SCHIMBATE : MESAJ_NECUNOSCUT_FARA_CHEIE}</div>
                  {!necunoscut.pastrat && <div style={{ marginTop: 6 }}>Telefonul nu poate păstra acest avertisment: dacă reîncarci pagina, nu-l mai vezi. Întreabă întâi la birou.</div>}
                  {blocDecizie()}
                </div>
              )}
              {/* T4: și la Rompetrol / Alte stații / bon comun mesajul stă în formular (nu mai există ecranul „Eroare” → /login) */}
              {eroareRezervor && !cerereAlta && (
                <div role="alert" style={{
                  marginTop: 16, padding: 12, borderRadius: 10, fontSize: 13, fontWeight: 700,
                  border: `1px solid ${eroareRezervor.necunoscut ? P.warning : P.danger}`,
                  background: eroareRezervor.necunoscut ? 'rgba(245,158,11,0.12)' : 'rgba(239,68,68,0.12)',
                  color: eroareRezervor.necunoscut ? '#FDE68A' : '#FCA5A5',
                }}>{eroareRezervor.necunoscut ? '⚠️' : '❌'} {eroareRezervor.text}</div>
              )}
              <button onClick={doSubmit} disabled={dezactivat} style={{
                width: '100%', marginTop: 16, padding: 18,
                background: (blocat || lipsaBord) && !submitting ? P.border : P.success,
                color: '#fff', border: 'none', borderRadius: 10, fontWeight: 800, fontSize: lipsaBord ? 16 : 18,
                cursor: submitting ? 'wait' : (dezactivat ? 'not-allowed' : 'pointer'),
                opacity: submitting ? 0.7 : 1,
              }}>{label}</button>
              </>
            )
          })()}
          {/* T4: mesajul unei trimiteri (refuz / necunoscut) e al acestei surse — la „Înapoi” dispare, ca să nu apară la Rompetrol mesajul rezervorului
              („nu se dublează” e adevărat doar cu cheia de cerere a rezervorului; verificarea 6.3). Cheia cererii rămâne în registrul ei. */}
          <button onClick={() => { setEroareRezervor(null); setStep(sursa === 'oscar' ? 'sursa' : 'bon_tip') }} style={{
            width: '100%', marginTop: 8, padding: 10, background: 'transparent',
            color: P.muted, border: 'none', fontSize: 13, cursor: 'pointer',
          }}>← Înapoi</button>
        </div>
      )}

      {/* SUCCESS */}
      {step === 'success' && result && (
        <div style={{
          background: '#064E3B', border: `1px solid ${P.success}`,
          padding: 24, borderRadius: 12, textAlign: 'center',
        }}>
          <div style={{ fontSize: 56, marginBottom: 12 }}>✅</div>
          <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 12, color: '#A7F3D0' }}>
            Alimentare înregistrată!
          </div>
          <div style={{ fontSize: 14, color: '#D1FAE5', marginBottom: 20, lineHeight: 1.5 }}>
            {result.message}
          </div>
          {result.reafisat && (
            <div style={{ fontSize: 13, color: '#FDE68A', marginBottom: 16, lineHeight: 1.5, fontWeight: 600 }}>
              Nu s-a trimis nimic nou: aceasta e alimentarea deja înregistrată pentru trimiterea de mai devreme.
              Dacă ai mai alimentat o dată, apasă «+ Altă alimentare».
            </div>
          )}
          {result.bon_mode === 'creeaza_bon' && result.bon_comun_cod && (
            <div style={{
              background: '#1E3A5F', border: `2px solid ${P.primary}`,
              borderRadius: 12, padding: 16, marginBottom: 20,
            }}>
              <div style={{ fontSize: 12, color: '#93C5FD', marginBottom: 6, fontWeight: 600 }}>
                📋 CODUL BONULUI (dacă e nevoie):
              </div>
              <div style={{ fontSize: 48, fontWeight: 900, color: '#fff', letterSpacing: '0.1em' }}>
                {result.bon_comun_cod}
              </div>
              <div style={{ fontSize: 11, color: '#93C5FD', marginTop: 6 }}>
                Ceilalți șoferi de pe {siteInfo?.denumire_qr} îl văd automat în aplicație.
              </div>
            </div>
          )}
          <div style={{
            background: 'rgba(0,0,0,0.3)', borderRadius: 8, padding: 12,
            fontSize: 12, color: '#A7F3D0', marginBottom: 20, textAlign: 'left',
          }}>
            <div>👤 Șofer: <strong style={{ color: '#fff' }}>{result.sofer_nume}</strong></div>
            <div>🚛 Utilaj: <strong style={{ color: '#fff' }}>{result.utilaj}</strong></div>
            <div>📍 Șantier: <strong style={{ color: '#fff' }}>{siteInfo?.denumire_qr}</strong></div>
            <div>⛽ Cantitate: <strong style={{ color: '#fff' }}>{result.cantitate_litri} L</strong></div>
            {result.bon_comun_cod && result.bon_mode !== 'creeaza_bon' && (
              <div>🔗 Bon comun: <strong style={{ color: '#fff' }}>{result.bon_comun_cod}</strong></div>
            )}
            <div>📡 Ref: #{result.alimentare_id}</div>
          </div>
          <button onClick={() => {
            // r6: decizia explicită pentru o intenție nouă → abia acum cheia încheiată a utilajului se uită (alte chei rămân)
            elibereazaCheiaUtilajului()
            golesteFormularul()
          }} style={{
            padding: '14px 28px', background: P.success, color: '#fff',
            border: 'none', borderRadius: 8, fontWeight: 700, fontSize: 14, cursor: 'pointer', marginRight: 8,
          }}>+ Altă alimentare</button>
          <button onClick={() => navigate('/login')} style={{
            padding: '14px 28px', background: 'transparent', color: P.muted,
            border: `1px solid ${P.border}`, borderRadius: 8, fontWeight: 600, fontSize: 13, cursor: 'pointer',
          }}>Închide</button>
        </div>
      )}

      {/* FOOTER */}
      <div style={{ marginTop: 30, textAlign: 'center', fontSize: 11, color: P.muted, padding: '12px 0' }}>
        <div>🔒 Sistem securizat · Gazpet Instal</div>
        <div style={{ marginTop: 6, fontSize: 12, fontWeight: 600, color: P.text, letterSpacing: '0.02em' }}>
          Sistem intern Gazpet · <span style={{ color: P.primary }}>by Trusu Razvan</span>
        </div>
        <div style={{ marginTop: 4, fontSize: 10, color: P.muted }}>{new Date().getFullYear()}</div>
      </div>
    </div>
  )
}
