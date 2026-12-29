// ════════════════════════════════════════════════════════════════
// Marketing.jsx — postări pe pagina Facebook Gazpet Instal din rapoartele de șantier
// Flux (decizie Răzvan 04.09.2026): ciornă (poze din raport zilnic + text AI) → aprobată
// (Răzvan / Mari / Cristiana = marketing_aprobatori) → publicată (edge fn meta-publish).
// Nimic nu pleacă singur: postarea are întotdeauna un om care apasă „Publică".
// Șantierele se marchează „postabil" o dată (owner), cu descriere publică + restricții.
// Profilul personal „Gazpet Instal" nu e postabil prin API → butonul „Distribuie" deschide
// postarea de pe pagină ca s-o dai mai departe manual.
// Postare LIBERĂ (fără șantier, ex. o felicitare): titlu intern + text + poze proprii SAU un clip .mp4, urcate în
// bucket-ul privat marketing-media; trece prin aceeași aprobare / programare / publicare. Până la aplicarea
// regulilor din bază (migrarea 20270315a) varianta „Liberă” apare „indisponibilă deocamdată”.
// ════════════════════════════════════════════════════════════════
import { useState, useEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from './lib/supabase.js'
import { G, S, aplicaTema, temaSalvata, CHEIE_TEMA } from './marketing/marketingTema.js'
import { BUCKET_MEDIA, LIMITE, formatDurata, textConfirmare } from './marketing/marketingMedia.js'
import { STARI, STARI_LA_FACEBOOK, mesajBaza } from './marketing/marketingStari.js'
import PanouMedia from './marketing/PanouMedia.jsx'

// 20270318a: un clip „în prelucrare” la Facebook rămâne așa până când Facebook spune gata / eroare (nu trece la om: ar primi cale de
// republicare). După o zi se verifică mai rar; ecranul spune „de peste o zi”. Același prag ca meta-publish/acces.ts
// (CLIP_VERIFICARE_DEASA_MS; testul de paritate supabase/tests/20270318a_marketing_cron_clipuri.test.js leagă valorile).
const CLIP_VERIFICARE_DEASA_MS = 86400000
const clipVechi = (p, acumMs = Date.now()) => { const t = Date.parse(p?.publicare_inceput_la || ''); return !Number.isFinite(t) || acumMs - t > CLIP_VERIFICARE_DEASA_MS }

const BUCKET = 'rapoarte-zilnice'
// pentru urcarea cu reluare: adresa proiectului, cheia publică și tokenul sesiunii curente
const ctxUrcare = async () => {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) throw new Error('Sesiunea a expirat. Reîncarcă pagina și autentifică-te din nou.')
  return { baza: supabase.supabaseUrl || import.meta.env.VITE_SUPABASE_URL, apikey: supabase.supabaseKey || import.meta.env.VITE_SUPABASE_ANON_KEY, token }
}
// Dictare in browser (Razvan 26.10.2026): recunoastere vocala ro-RO (Web Speech API), fara server si fara cost.
// Textul dictat se adauga la capatul campului si ramane editabil. Fara suport (ex. Safari vechi) butonul nu apare.
function ButonDictare({ onText, disabled }) {
  const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null
  const [ascult, setAscult] = useState(false)
  const rec = useRef(null)
  const vreau = useRef(false)  // true cat timp utilizatorul vrea sa dicteze: repornim dupa pauza, ca sa nu se opreasca la prima propozitie
  useEffect(() => () => { vreau.current = false; try { rec.current?.stop() } catch { /* deja oprit */ } }, [])
  if (!SR) return null
  const porneste = () => {
    const r = new SR()
    r.lang = 'ro-RO'; r.continuous = false; r.interimResults = false  // continuous=true dubleaza cuvintele pe unele Chrome Android
    r.onresult = (ev) => {
      let t = ''
      for (let i = ev.resultIndex; i < ev.results.length; i++) if (ev.results[i].isFinal) t += ev.results[i][0].transcript
      t = t.trim(); if (t) onText(t)
    }
    r.onend = () => { if (vreau.current) { try { r.start(); return } catch { /* nu repornim */ } } setAscult(false) }
    r.onerror = () => { vreau.current = false; setAscult(false) }
    rec.current = r; vreau.current = true
    try { r.start(); setAscult(true) } catch { vreau.current = false; setAscult(false) }
  }
  const opreste = () => { vreau.current = false; try { rec.current?.stop() } catch { /* deja oprit */ } setAscult(false) }
  return <button type="button" disabled={disabled} onClick={ascult ? opreste : porneste} title={ascult ? 'Oprește dictarea' : 'Dictează indicațiile (română)'}
    style={{ ...S.btnS, padding:'7px 11px', ...(ascult ? { background:G.red + '22', color:G.red, borderColor:G.red + '88' } : null) }}>{ascult ? '⏹ Ascult…' : '🎤 Dictează'}</button>
}


// Clepsidra (Răzvan 07.09.2026): în timpul publicării/generării, o bară animată + cronometru, ca să nu pară blocat.
function Lucru({ text, detaliu }) {
  const [sec, setSec] = useState(0)
  useEffect(() => { setSec(0); const t = setInterval(() => setSec(x => x + 1), 1000); return () => clearInterval(t) }, [text])
  return (
    <div style={{ position:'fixed', top:14, left:'50%', transform:'translateX(-50%)', zIndex:1900, width:'min(560px, 92vw)', boxSizing:'border-box', background:G.surface, border:`1px solid ${G.accent}66`, borderRadius:12, padding:'12px 18px', boxShadow:`0 10px 40px ${G.umbra}` }}>
      <style>{`@keyframes mk-sp{to{transform:rotate(360deg)}}@keyframes mk-bar{0%{left:-40%}100%{left:100%}}`}</style>
      <div style={{ display:'flex', alignItems:'center', gap:10, fontSize:13.5, fontWeight:700, color:G.text }}>
        <span style={{ width:16, height:16, border:`2px solid ${G.accent}44`, borderTopColor:G.accent, borderRadius:'50%', animation:'mk-sp .9s linear infinite', flexShrink:0 }} />
        <span style={{ flex:1 }}>{text}</span>
        <span style={{ fontFamily:'monospace', color:G.muted, fontSize:12 }}>⏱ {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</span>
      </div>
      <div style={{ position:'relative', height:5, borderRadius:3, background:G.border, overflow:'hidden', marginTop:9 }}>
        <i style={{ position:'absolute', top:0, bottom:0, width:'40%', borderRadius:3, background:G.accent, animation:'mk-bar 1.4s ease-in-out infinite' }} />
      </div>
      {detaliu && <div style={{ fontSize:11.5, color:G.muted, marginTop:6 }}>{detaliu}</div>}
    </div>
  )
}

// Stereotip de postări pe etape (Răzvan 07.09.2026): fiecare șantier are 1 postare de START, N de EXECUȚIE, 1 de PROBE, 1 de FINAL
export const ETAPE = {
  start:    { l:'🚀 Început de proiect',   c:'#58A6FF', hint:'„Lucrările pentru proiectul X au demarat. Lucrarea constă în…” (din ce cuprinde lucrarea, la Șantiere postabile)' },
  executie: { l:'🔧 Proiectul continuă',   c:'#3FB950', hint:'echipele lucrează, confruntările cu terenul sunt inevitabile, ce s-a făcut săptămâna asta' },
  probe:    { l:'🧪 Probe de presiune',    c:'#E3B341', hint:'etapa standard: probele de presiune au fost finalizate cu succes, ce urmează' },
  final:    { l:'🏁 Proiect finalizat',    c:'#A371F7', hint:'lucrarea s-a încheiat, recepție, mulțumiri echipei și beneficiarului' },
  ofertare: { l:'📐 Echipa de ofertare',   c:'#2DD4BF', hint:'din culise: cum se naște un proiect în faza de ofertare — planuri, cantități, valori, imaginația traseului înainte de prima lopată' },
}

// culoarea stării se citește din paleta curentă (tema se poate schimba)
const stareAfisata = (status) => { const s = STARI[status]; return s ? { l: s.l, c: G[s.c] } : { l: status, c: G.dim } }
// supabase-js ascunde corpul erorii non-2xx: il citim din error.context ca sa vedem motivul real
const motivEroare = async (error, data) => { try { const j = await error?.context?.json?.(); if (j?.error) return j.error } catch { /* fara corp */ } return error?.message || data?.error }

const fmtD = (d) => d ? new Date(d).toLocaleDateString('ro-RO', { day:'2-digit', month:'2-digit', year:'numeric' }) : ''
const fmtDT = (d) => d ? new Date(d).toLocaleString('ro-RO', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }) : ''

export default function Marketing() {
  const [profile, setProfile] = useState(null)
  const [aprobatori, setAprobatori] = useState([])
  const [profiles, setProfiles] = useState([])
  const [sites, setSites] = useState([])
  const [mk, setMk] = useState({})            // site_id → marketing_santiere
  const [postari, setPostari] = useState([])
  const [status, setStatus] = useState(null)  // răspunsul meta-publish/status
  const [tab, setTab] = useState('postari')
  const [nou, setNou] = useState(null)        // panoul de ciornă nouă
  const [edit, setEdit] = useState(null)      // {id, text}
  const [rescrie, setRescrie] = useState(null)  // {id, ind}: panou Rescrie cu AI (indicatii tastate sau dictate)
  const [thumbs, setThumbs] = useState({})    // path → signed url
  const [busy, setBusy] = useState(null)
  const [busyDetaliu, setBusyDetaliu] = useState(null)
  const [analiza, setAnaliza] = useState(null)  // răspunsul meta-publish/analiza
  const [progr, setProgr] = useState({})        // postare_id → valoarea datetime-local
  const [toast, setToast] = useState(null)
  const showToast = (msg, tip = 'ok') => { setToast({ msg, tip }); setTimeout(() => setToast(null), 5000) }
  const [tema, setTema] = useState(() => temaSalvata(globalThis.localStorage))
  aplicaTema(tema)   // G / S urmează tema la fiecare randare (obiectele sunt comune cu panourile)
  const schimbaTema = () => { const t = tema === 'luminoasa' ? 'intunecata' : 'luminoasa'; try { globalThis.localStorage?.setItem(CHEIE_TEMA, t) } catch { /* fără stocare */ } setTema(t) }
  const [disponibil, setDisponibil] = useState(null)   // postările libere / clipurile: true după aplicarea regulilor din bază
  const [alegeNou, setAlegeNou] = useState(false)      // „Postare nouă”: Din șantier / Liberă
  const [nouL, setNouL] = useState(null)               // formularul postării libere {titlu, text, indicatii, fisiere}
  const [media, setMedia] = useState(null)             // {id, fisiere, porneste}: panoul de poze / clip al unei postări libere
  const [verif, setVerif] = useState(null)             // {id, incercare, candidati, incompleta, mesaj}: rezultatul „Verifică acum”
  const fisierL = useRef(null)

  const [nivel, setNivel] = useState(null)        // user_module_access.access_level pe 'marketing' (viewer = doar vede)
  const poateEdita = !!profile?.is_owner || ['admin', 'editor'].includes(nivel)
  const poateAproba = (!!profile?.is_owner || aprobatori.includes(profile?.id)) && poateEdita
  const numeProfil = (id) => profiles.find(p => p.id === id)?.name || '—'

  const load = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    const [{ data: prof }, { data: acc }, { data: apr }, { data: prs }, { data: st }, { data: m }, { data: ps }] = await Promise.all([
      user ? supabase.from('profiles').select('id, name, is_owner').eq('id', user.id).maybeSingle() : { data: null },
      user ? supabase.from('user_module_access').select('access_level').eq('profile_id', user.id).eq('module', 'marketing').maybeSingle() : { data: null },
      supabase.from('marketing_aprobatori').select('profile_id'),
      supabase.from('profiles').select('id, name'),
      supabase.from('sites').select('id, name, beneficiar_principal, tip_locatie, active').order('name'),
      supabase.from('marketing_santiere').select('*'),
      supabase.from('marketing_postari').select('*').order('created_at', { ascending: false }).limit(100),
    ])
    setProfile(prof); setNivel(acc?.access_level || null); setAprobatori((apr || []).map(a => a.profile_id)); setProfiles(prs || [])
    setSites((st || []).filter(s => s.active !== false))
    const map = {}; (m || []).forEach(x => { map[x.site_id] = x }); setMk(map)
    setPostari(ps || [])
    // thumbnails pentru pozele postărilor: șantier → rapoarte-zilnice; liberă → marketing-media (cheia „mm:” + calea), inclusiv clipul
    const libere = (ps || []).filter(p => p.tip === 'libera')
    const paths = [...new Set((ps || []).filter(p => p.tip !== 'libera').flatMap(p => p.poze || []))]
    const pathsMM = [...new Set(libere.flatMap(p => [...(p.poze || []), ...(p.clip ? [p.clip] : [])]))]
    if (paths.length) {
      const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600)
      const t = {}; (data || []).forEach(d => { if (d.signedUrl) t[d.path] = d.signedUrl }); setThumbs(x => ({ ...x, ...t }))
    }
    if (pathsMM.length) {
      const { data } = await supabase.storage.from(BUCKET_MEDIA).createSignedUrls(pathsMM, 3600)
      const t = {}; (data || []).forEach(d => { if (d.signedUrl) t['mm:' + d.path] = d.signedUrl }); setThumbs(x => ({ ...x, ...t }))
    }
  }
  useEffect(() => { load() }, [])
  // postările libere există doar după regulile din bază: le cerem coloanele; lipsă = „indisponibil deocamdată”
  useEffect(() => {
    supabase.from('marketing_postari').select('id, tip, titlu, clip, clip_durata_sec, publicare_incercare').limit(1)
      .then(({ error }) => setDisponibil(!error), () => setDisponibil(false))
  }, [])
  const srcMedia = (p, cale) => (p.tip === 'libera' ? thumbs['mm:' + cale] : thumbs[cale])
  const numePostare = (p) => (p.tip === 'libera' ? (p.titlu || 'Postare liberă') : siteNume(p.site_id))
  useEffect(() => {
    supabase.functions.invoke('meta-publish', { body: { actiune: 'status' } })
      .then(({ data, error }) => setStatus(error ? { error: error.message } : (data?.error ? { error: data.error } : data)))
  }, [])

  const siteNume = (id) => id == null ? 'General / fără șantier' : sites.find(s => s.id === id)?.name || `Șantier #${id}`
  const postabile = useMemo(() => sites.filter(s => mk[s.id]?.postabil), [sites, mk])

  // ── Șantiere postabile ──
  const setMkField = (siteId, k, v) => setMk(m => ({ ...m, [siteId]: { ...(m[siteId] || { site_id: siteId, postabil: false }), [k]: v, _dirty: true } }))
  const salveazaMk = async (siteId) => {
    const row = mk[siteId]; if (!row) return
    const { _dirty, ...payload } = row
    const { error } = await supabase.from('marketing_santiere').upsert({ ...payload, site_id: siteId, updated_at: new Date().toISOString(), updated_by: profile?.id || null }, { onConflict: 'site_id' })
    if (error) { showToast('Eroare: ' + error.message, 'err'); return }
    setMk(m => ({ ...m, [siteId]: { ...m[siteId], _dirty: false } })); showToast('Salvat.')
  }

  // ── Ciornă nouă ──
  const deschideNou = async (siteId) => {
    const sid = siteId || postabile[0]?.id || null
    setNou({ site_id: sid, rapoarte: [], pozeAlese: [], rapAlese: [], indicatii: '', etapa: postari.some(p => p.site_id === sid && p.status !== 'anulata') ? 'executie' : 'start' })
    if (siteId || postabile[0]?.id) await incarcaRapoarte(siteId || postabile[0].id)
  }
  const incarcaRapoarte = async (siteId) => {
    const de = new Date(); de.setDate(de.getDate() - 60)
    const { data } = await supabase.from('rapoarte_zilnice').select('id, data, sef_santier, lucrari_efectuate, poze')
      .eq('site_id', siteId).gte('data', de.toISOString().slice(0, 10)).order('data', { ascending: false })
    const rap = data || []
    setNou(n => ({ ...n, site_id: siteId, rapoarte: rap, pozeAlese: [], rapAlese: rap.slice(0, 5).map(r => r.id) }))
    const paths = rap.flatMap(r => r.poze || []).filter(p => !thumbs[p])
    if (paths.length) {
      const { data: su } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600)
      const t = {}; (su || []).forEach(d => { if (d.signedUrl) t[d.path] = d.signedUrl }); setThumbs(x => ({ ...x, ...t }))
    }
  }
  const togglePoza = (p) => setNou(n => ({ ...n, pozeAlese: n.pozeAlese.includes(p) ? n.pozeAlese.filter(x => x !== p) : (n.pozeAlese.length >= 10 ? n.pozeAlese : [...n.pozeAlese, p]) }))
  const toggleRap = (id) => setNou(n => ({ ...n, rapAlese: n.rapAlese.includes(id) ? n.rapAlese.filter(x => x !== id) : [...n.rapAlese, id] }))

  const creeazaCiorna = async (cuAI) => {
    if (!nou?.site_id) return
    setBusy('Se creează ciorna...')
    const { data: ins, error } = await supabase.from('marketing_postari').insert({
      site_id: nou.site_id, raport_ids: nou.rapAlese, poze: nou.pozeAlese, text_postare: '', creat_de: profile?.id || null, etapa: nou.etapa || 'executie',
    }).select('id').single()
    if (error) { showToast('Eroare: ' + mesajBaza(error), 'err'); setBusy(null); return }
    if (cuAI) {
      setBusy('AI scrie textul postării…'); setBusyDetaliu('Citește rapoartele zilnice alese și pozele; 10–30 secunde.')
      const { data, error: e2 } = await supabase.functions.invoke('meta-publish', { body: { actiune: 'genereaza', postare_id: ins.id, indicatii: nou.indicatii } })
      if (e2 || data?.error) showToast('Ciorna e creată, dar AI a dat eroare: ' + (await motivEroare(e2, data)), 'err')
    }
    setBusy(null); setBusyDetaliu(null); setNou(null); await load()
    setEdit({ id: ins.id, text: '' })
    showToast('Ciornă creată. Citește textul, ajustează, apoi Aprobă.')
  }

  // ── Postare liberă (fără șantier): titlu intern + text + poze proprii sau un clip ──
  const deschideLibera = () => { setAlegeNou(false); setNou(null); setNouL({ titlu: '', text: '', indicatii: '', fisiere: [] }) }
  const creeazaLibera = async (cuAI) => {
    const titlu = (nouL?.titlu || '').trim()
    if (!titlu) { showToast('Scrie un titlu (îl vedeți doar voi, în listă).', 'err'); return }
    if (cuAI && !(nouL.indicatii || '').trim()) { showToast('Pentru textul AI scrie sau dictează indicațiile (despre ce e postarea).', 'err'); return }
    setBusy('Se creează postarea...')
    // fără etapă și fără șantier: baza pune tipul „libera” și verifică restul
    const { data: ins, error } = await supabase.from('marketing_postari').insert({
      tip: 'libera', site_id: null, titlu: titlu.slice(0, LIMITE.titlu), text_postare: nouL.text || '', poze: [], raport_ids: [], creat_de: profile?.id || null,
    }).select('id').single()
    if (error) { setBusy(null); showToast('Eroare: ' + mesajBaza(error), 'err'); return }
    if (cuAI) {
      setBusy('AI scrie textul postării…'); setBusyDetaliu('Doar din indicațiile tale (fișierele nu se trimit); 10–30 secunde.')
      const { data, error: e2 } = await supabase.functions.invoke('meta-publish', { body: { actiune: 'genereaza', postare_id: ins.id, indicatii: nouL.indicatii } })
      if (e2 || data?.error) showToast('Postarea e creată, dar AI a dat eroare: ' + (await motivEroare(e2, data)), 'err')
    }
    const fisiere = nouL.fisiere || []
    // versiunea de la care pornește atașarea (după textul AI, dacă a fost)
    const { data: acum } = await supabase.from('marketing_postari').select('id, status, updated_at').eq('id', ins.id).maybeSingle()
    setBusy(null); setBusyDetaliu(null); setNouL(null); await load()
    if (fisiere.length && acum) setMedia({ id: ins.id, fisiere, porneste: true, status: acum.status, versiune: acum.updated_at ?? null })
    showToast(fisiere.length ? 'Postarea e creată. Se urcă fișierele…' : 'Postarea e creată. Adaugă poze sau un clip, apoi Aprobă.')
  }
  // atașarea scrie doar pe postarea așa cum era când s-a deschis panoul (starea + versiunea); altfel nu suprascrie ce a schimbat altcineva
  const salveazaMedia = async (m, patch) => {
    let q = supabase.from('marketing_postari').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', m.id).eq('status', m.status)
    q = m.versiune ? q.eq('updated_at', m.versiune) : q.is('updated_at', null)
    const { data, error } = await q.select('id')
    if (error) { showToast('Fișierele s-au urcat, dar nu s-au putut atașa: ' + mesajBaza(error), 'err'); return false }
    if (!data?.length) { showToast('Postarea s-a schimbat între timp (poate altcineva i-a pus alte fișiere). Am reîncărcat-o: verific-o și, dacă vrei, alege din nou fișierele (cele urcate nu se mai trimit o dată).', 'err'); setMedia(null); await load(); return false }
    await load(); return true
  }

  // ── Acțiuni pe postare ──
  const upd = async (id, payload) => {
    const { error } = await supabase.from('marketing_postari').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', id)
    if (error) { showToast('Eroare: ' + mesajBaza(error), 'err'); return false }
    await load(); return true
  }
  // aprobarea se scrie doar dacă postarea e exact cea văzută (nimeni n-a schimbat-o între timp)
  const aproba = async (p) => {
    let q = supabase.from('marketing_postari').update({ status: 'aprobata', aprobat_de: profile.id, aprobat_la: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', p.id).eq('status', p.status)
    q = p.updated_at ? q.eq('updated_at', p.updated_at) : q.is('updated_at', null)
    const { data, error } = await q.select('id')
    if (error) { showToast('Eroare: ' + mesajBaza(error), 'err'); return }
    if (!data?.length) { showToast('Postarea s-a schimbat între timp; am reîncărcat-o. Citește-o din nou și apoi aprob-o.', 'err'); await load(); return }
    showToast('Aprobată.'); await load()
  }
  // „Verifică acum”: ce s-a întâmplat la Facebook (fără să se retrimită nimic)
  const verifica = async (p) => {
    setBusy('Verific pe pagina de Facebook…')
    const { data, error } = await supabase.functions.invoke('meta-publish', { body: { actiune: 'verifica', postare_id: p.id } })
    setBusy(null)
    if (error) { showToast('Verificarea nu a mers: ' + (await motivEroare(error, data)), 'err'); await load(); return }
    if (data?.stare === 'de_verificat' && Array.isArray(data.candidati)) setVerif({ id: p.id, incercare: data.incercare, candidati: data.candidati, incompleta: !!data.incompleta, mesaj: data.mesaj })
    else { setVerif(null); showToast(data?.error || data?.mesaj || 'Verificat.', data?.error ? 'err' : 'ok') }
    await load()
  }
  const confirma = async (p, c) => {
    if (!window.confirm('Confirmi că postarea de la acest link este cea din ERP? Se leagă de ea (statistici, link).')) return
    setBusy('Leg postarea…')
    const { data, error } = await supabase.functions.invoke('meta-publish', { body: { actiune: 'confirma', postare_id: p.id, fb_id: c.id, incercare: verif?.incercare } })
    setBusy(null)
    if (error || data?.error) { showToast(await motivEroare(error, data), 'err'); setVerif(null); await load(); return }
    // 20270318a r3 (P1-04): clipul ales e legat (codul salvat) chiar dacă Facebook nu i-a spus starea: rămâne „de verificat”, fără „Nu a apărut”
    setVerif(null)
    showToast(data.stare === 'de_verificat' ? (data.mesaj || 'Legată de clipul ales; starea lui se citește la „Verifică acum”.')
      : data.stare === 'in_procesare' ? 'Legată. Facebook mai pregătește clipul.' : 'Legată. Postarea apare ca publicată.')
    await load()
  }
  const nuAAparut = async (p) => {
    if (!window.confirm('Ai verificat pagina de Facebook și postarea NU apare acolo? Abia după asta o poți aproba și publica din nou.')) return
    if (!p.publicare_incercare) { showToast('Postarea nu are o publicare de verificat; reîncarcă pagina.', 'err'); return }
    // 20270318a: clipul cu codul primit de la Facebook nu se marchează „nu a apărut” (reaprobarea l-ar trimite a doua oară)
    if (p.fb_video_id) { showToast('Clipul are deja codul de la Facebook; apasă „Verifică acum”.', 'err'); return }
    setVerif(null)
    // doar pentru încercarea văzută (altă încercare pornită între timp nu se marchează din acest ecran)
    let q = supabase.from('marketing_postari').update({ status: 'eroare', updated_at: new Date().toISOString() })
      .eq('id', p.id).eq('status', 'de_verificat').eq('publicare_incercare', p.publicare_incercare)
    q = p.updated_at ? q.eq('updated_at', p.updated_at) : q.is('updated_at', null)
    const { data, error } = await q.select('id')
    if (error) { showToast('Eroare: ' + mesajBaza(error), 'err'); await load(); return }
    if (!data?.length) { showToast('Postarea s-a schimbat între timp (poate o nouă publicare). Am reîncărcat-o: verifică din nou.', 'err'); await load(); return }
    showToast('Notat: nu a apărut. O poți aproba din nou.'); await load()
  }
  const regenereaza = async (p, indicatii) => {
    setBusy('AI rescrie textul…'); setBusyDetaliu('10–30 secunde.')
    const { data, error } = await supabase.functions.invoke('meta-publish', { body: { actiune: 'genereaza', postare_id: p.id, indicatii } })
    setBusy(null); setBusyDetaliu(null)
    if (error || data?.error) { showToast('Eroare AI: ' + (await motivEroare(error, data)), 'err'); return }
    setEdit({ id: p.id, text: data.text }); await load()
  }
  // Programare (Răzvan 05.09.2026): aprobată + programat_la → cron-ul marketing_publica_programate (la 10 min) o publică singur
  const programeaza = async (p) => {
    const v = progr[p.id] || toLocalInput(urmatorulSlot())
    const d = new Date(v); if (d.getTime() < Date.now() - 60e3) { showToast('Ora e în trecut.', 'err'); return }
    if (await upd(p.id, { programat_la: d.toISOString(), programat_de: profile.id })) showToast(`Programată pentru ${fmtDT(d)}. Pleacă singură, fără să mai apese cineva.`)
  }
  const incarcaAnaliza = async (forta) => {
    setBusy('Citesc statisticile de pe Facebook...')
    const { data, error } = await supabase.functions.invoke('meta-publish', { body: { actiune: 'analiza', forta: !!forta } })
    setBusy(null)
    if (error || data?.error) { showToast('Eroare statistici: ' + (error?.message || data?.error), 'err'); return }
    setAnaliza(data); await load()
    if (data?.erori?.length) showToast('Statistici Facebook parțiale: ' + data.erori[0], 'err')   // audit #17: motivul Graph nu mai e înghițit
  }
  useEffect(() => { if (tab === 'analiza' && !analiza) incarcaAnaliza(false) }, [tab])
  // Slot recomandat implicit (până avem destule postări proprii): marți–joi 18:30, sau duminică 10:30
  const urmatorulSlot = () => {
    const d = new Date(); d.setSeconds(0, 0)
    for (let i = 0; i < 8; i++) {
      const c = new Date(d); c.setDate(d.getDate() + i)
      const wd = c.getDay()
      if ([2, 3, 4].includes(wd)) c.setHours(18, 30, 0, 0); else if (wd === 0) c.setHours(10, 30, 0, 0); else continue
      if (c.getTime() > Date.now() + 10 * 60e3) return c
    }
    return d
  }
  const toLocalInput = (d) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60e3); return z.toISOString().slice(0, 16) }

  const publica = async (p) => {
    if (!window.confirm(textConfirmare(p, siteNume(p.site_id)))) return
    const nPoze = (p.poze || []).length
    setBusy(`Se publică pe Facebook: „${numePostare(p)}”…`)
    setBusyDetaliu(p.clip
      ? 'Clipul pleacă la Facebook; după aceea Facebook îl pregătește câteva minute. Nu închide pagina până nu se termină trimiterea.'
      : `Pozele (${nPoze}) se urcă una câte una pe Facebook, apoi se creează postarea și se salvează linkul. De obicei durează ${Math.max(15, nPoze * 8)}–${Math.max(40, nPoze * 15)} secunde — nu închide pagina.`)
    // versiunea văzută: dacă postarea s-a schimbat între timp, nu pleacă
    const { data, error } = await supabase.functions.invoke('meta-publish', { body: { actiune: 'publica', postare_id: p.id, ...(p.updated_at ? { versiune: p.updated_at } : {}) } })
    setBusy(null); setBusyDetaliu(null)
    // răspuns neclar de la Facebook: NU e un eșec sigur — postarea poate fi apărut; omul verifică pagina („Verifică acum”)
    if (!error && data?.stare === 'de_verificat') { showToast(data.error || data.mesaj || 'Facebook nu a dat un răspuns clar: verifică pagina.', 'err'); await load(); return }
    if (error || data?.error) { showToast('Publicarea a eșuat: ' + (await motivEroare(error, data)), 'err'); await load(); return }
    // 20270318a r3 (P2-01): clipul acceptat cu codul salvat (cod_salvat === true) și prima citire a stării fără rezultat NU e un eșec: avertisment,
    // nu „Publicarea a eșuat”. Orice alt avertisment (ex. codul NU s-a putut salva) se arată exact cum l-a spus serverul, ca atenționare.
    if (data.stare === 'in_procesare') {
      // avertismentul serverului se redă ca atare (citire fără rezultat SAU consemnare nescrisă), fără să-l reinterpretăm
      if (data.avertisment && data.cod_salvat === true) showToast(`Clipul a plecat și codul lui e salvat. ${data.avertisment} Se verifică automat, nu se retrimite.`)
      else if (data.avertisment) showToast(data.avertisment, 'err')
      else showToast('Clipul a plecat. Facebook îl pregătește; apare pe pagină în câteva minute (starea se actualizează singură).')
    }
    // (r3 Jakarinos P2) postarea a apărut, dar starea / linkul nu s-au salvat în ERP → avertismentul serverului, nu „Link salvat”
    else if (data.avertisment) showToast(data.avertisment, 'err')
    else showToast(`Publicat! ${p.clip ? 'Clipul e pe pagină.' : `${data.poze ?? nPoze} poze.`} ${data.permalink ? 'Link salvat.' : ''}`)
    await load()
  }

  if (!profile) return <div style={{ background:G.bg, minHeight:'100vh', color:G.muted, padding:40 }}>Se încarcă...</div>
  const lbl = { fontSize:11, color:G.muted, display:'block', marginBottom:3 }

  return (
    <div style={{ background:G.bg, minHeight:'100vh', color:G.text, padding:'16px clamp(10px, 3vw, 24px)', fontFamily:'system-ui, sans-serif', boxSizing:'border-box', overflowX:'hidden' }}>
      {toast && <div role="status" style={{ position:'fixed', top:16, right:'max(8px, 2vw)', left:'auto', zIndex:2000, padding:'11px 18px', borderRadius:9, fontSize:13, fontWeight:600, background: toast.tip === 'err' ? G.red : G.green, color:'#fff', maxWidth:'min(520px, 92vw)', boxSizing:'border-box', whiteSpace:'pre-wrap' }}>{toast.msg}</div>}
      <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:6, flexWrap:'wrap' }}>
        <Link to="/" style={{ color:G.muted, textDecoration:'none', fontSize:13 }}>← înapoi</Link>
        <div style={{ fontSize:19, fontWeight:800 }}>📣 Marketing</div>
        <span style={{ fontSize:12.5, color:G.muted, flex:'1 1 240px' }}>Postări pe Facebook din rapoartele de șantier sau postări libere · nimic nu pleacă fără aprobare</span>
        <button type="button" style={{ ...S.btnS, padding:'5px 10px' }} onClick={schimbaTema} title="Schimbă tema ecranului">{tema === 'luminoasa' ? '🌙 Întunecat' : '☀️ Luminos'}</button>
        {busy && <Lucru text={busy} detaliu={busyDetaliu} />}
      </div>
      {/* Starea legăturii cu Meta */}
      <div style={{ ...S.card, padding:'8px 14px', marginBottom:14, display:'flex', gap:16, alignItems:'center', fontSize:12.5, flexWrap:'wrap' }}>
        {!status ? <span style={{ color:G.dim }}>Verific legătura cu Facebook...</span>
          : status.error ? <span style={{ color:G.red }}>Facebook: {status.error}</span>
          : <>
            <span style={{ color:G.green, fontWeight:700 }}>● Facebook conectat</span>
            <span>Pagina <b>{status.pagina?.name}</b> · {status.pagina?.followers_count ?? '—'} urmăritori</span>
            <span style={{ color: status.pagina?.instagram_business_account ? G.green : G.dim }}>Instagram: {status.pagina?.instagram_business_account ? '@' + status.pagina.instagram_business_account.username : 'nelegat'}</span>
            <span style={{ color:G.muted }}>Tu: {status.user} · {poateAproba ? 'poți aproba și publica' : 'poți pregăti ciorne'}</span>
          </>}
      </div>

      <div style={{ display:'flex', gap:6, marginBottom:14, flexWrap:'wrap' }}>
        {[['postari', '📝 Postări'], ['santiere', '🏗️ Șantiere postabile'], ['analiza', '📊 Analiză']].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} style={{ ...S.btnS, background: tab === k ? G.accent : G.surface, color: tab === k ? '#fff' : G.text, fontWeight:700 }}>{l}</button>
        ))}
        {tab === 'postari' && poateEdita && <button style={{ ...S.btnP, marginLeft:'auto' }} onClick={() => setAlegeNou(x => !x)}>＋ Postare nouă</button>}
      </div>

      {/* ── „Postare nouă”: din șantier (rapoartele zilnice) sau liberă (poze / clip proprii) ── */}
      {tab === 'postari' && alegeNou && (
        <div style={{ ...S.card, padding:14, marginBottom:14, display:'grid', gap:10, gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 240px), 1fr))' }}>
          <button type="button" style={{ ...S.btnS, padding:14, textAlign:'left', opacity: postabile.length ? 1 : .55 }} disabled={!postabile.length} onClick={() => { setAlegeNou(false); setNouL(null); deschideNou() }}>
            <div style={{ fontSize:15, fontWeight:800 }}>🏗️ Din șantier</div>
            <div style={{ fontSize:12, color:G.muted, marginTop:4 }}>{postabile.length ? 'Poze și text din rapoartele zilnice ale unui șantier.' : 'Marchează întâi un șantier ca postabil.'}</div>
          </button>
          <button type="button" style={{ ...S.btnS, padding:14, textAlign:'left', opacity: disponibil ? 1 : .55 }} disabled={!disponibil} onClick={deschideLibera}>
            <div style={{ fontSize:15, fontWeight:800 }}>✨ Liberă</div>
            <div style={{ fontSize:12, color:G.muted, marginTop:4 }}>{disponibil ? 'Fără șantier: o felicitare, un anunț. Pozele tale sau un clip.' : disponibil === false ? 'Indisponibil deocamdată.' : 'Verific…'}</div>
          </button>
        </div>
      )}

      {/* ── Panou: postare liberă nouă ── */}
      {tab === 'postari' && nouL && (
        <div style={{ ...S.card, padding:14, marginBottom:14, borderColor:G.accent, display:'grid', gap:10 }} aria-label="Postare liberă nouă">
          <div style={{ display:'flex', gap:10, alignItems:'center' }}>
            <b>✨ Postare liberă</b><span style={{ fontSize:12, color:G.muted }}>fără șantier</span>
            <button style={{ ...S.btnS, marginLeft:'auto' }} onClick={() => setNouL(null)}>✕</button>
          </div>
          <label><span style={lbl}>Titlu (îl vedeți doar voi, în listă) · {(nouL.titlu || '').length}/{LIMITE.titlu}</span>
            <input aria-label="Titlu" style={S.input} maxLength={LIMITE.titlu} value={nouL.titlu} onChange={e => setNouL(n => ({ ...n, titlu: e.target.value }))} placeholder="ex: Felicitare de Crăciun" /></label>
          <label><span style={lbl}>Textul postării (ce apare pe Facebook)</span>
            <textarea aria-label="Textul postării" style={{ ...S.input, minHeight:110, fontSize:13, lineHeight:1.45 }} value={nouL.text} onChange={e => setNouL(n => ({ ...n, text: e.target.value }))} placeholder="Scrie textul aici sau lasă AI-ul să-l scrie din indicații" /></label>
          <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
            <input aria-label="Indicații pentru AI" style={{ ...S.input, flex:'1 1 220px', width:'auto' }} value={nouL.indicatii} onChange={e => setNouL(n => ({ ...n, indicatii: e.target.value }))} placeholder="indicații pentru AI: ex. urare de Crăciun pentru colegi și parteneri, ton cald" />
            <ButonDictare disabled={!!busy} onText={t => setNouL(n => n ? { ...n, indicatii: n.indicatii ? n.indicatii + ' ' + t : t } : n)} />
          </div>
          <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
            <input ref={fisierL} type="file" multiple accept=".jpg,.jpeg,.png,.mp4,image/jpeg,image/png,video/mp4" aria-label="Fișierele postării" style={{ display:'none' }}
              onChange={e => { const f = Array.from(e.target.files || []); e.target.value = ''; setNouL(n => n ? { ...n, fisiere: f } : n) }} />
            <button type="button" style={S.btnS} onClick={() => fisierL.current?.click()}>📂 Alege poze sau un clip</button>
            <span style={{ fontSize:12, color:G.muted }}>{(nouL.fisiere || []).length ? `${nouL.fisiere.length === 1 ? '1 fișier ales' : `${nouL.fisiere.length} fișiere alese`}: ${nouL.fisiere.map(f => f.name).join(', ').slice(0, 120)}` : 'Poze JPG / PNG (cel mult 10) sau un singur clip .mp4 (cel mult 200 MB). Se verifică și se urcă după ce creezi postarea.'}</span>
          </div>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            <button style={{ ...S.btnP, opacity: busy ? .5 : 1 }} disabled={!!busy} onClick={() => creeazaLibera(true)}>🤖 Creează cu text AI</button>
            <button style={S.btnS} disabled={!!busy} onClick={() => creeazaLibera(false)}>Creează (textul îl scriu eu)</button>
          </div>
          <div style={{ fontSize:11.5, color:G.dim }}>AI-ul primește doar indicațiile tale, nu și fișierele.</div>
        </div>
      )}

      {/* ── Tab: șantiere ── */}
      {tab === 'santiere' && (
        <div style={{ display:'grid', gap:10 }}>
          <div style={{ fontSize:12, color:G.dim }}>Doar șantierele bifate „postabil" apar la ciorne. Descrierea publică e ce are voie AI-ul să spună (fără valori, clauze, nume). Restricțiile sunt pentru cine alege pozele.</div>
          {sites.filter(s => !/sediu|parc auto/i.test(s.name)).map(s => {
            const r = mk[s.id] || {}
            return (
              <div key={s.id} style={{ ...S.card, padding:12, display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap:10, alignItems:'start', opacity: r.postabil ? 1 : .75 }}>
                <label style={{ display:'flex', gap:8, alignItems:'center', fontSize:13, fontWeight:700, paddingTop:4 }}>
                  <input type="checkbox" checked={!!r.postabil} disabled={!profile.is_owner} onChange={e => setMkField(s.id, 'postabil', e.target.checked)} style={{ accentColor:G.green, width:16, height:16 }} />
                  <span>{s.name}<div style={{ fontSize:11, color:G.dim, fontWeight:400 }}>{s.beneficiar_principal || ''}</div></span>
                </label>
                <label><span style={lbl}>Descriere publică</span><textarea readOnly={!poateEdita} style={{ ...S.input, minHeight:54 }} value={r.descriere_publica || ''} onChange={e => setMkField(s.id, 'descriere_publica', e.target.value)} placeholder="ex: rețea de distribuție gaze naturale în Valchid și Prod, comuna Hoghilag, pentru primăria comunei" /></label>
                <label><span style={lbl}>Ce cuprinde lucrarea (din caietul de sarcini — pentru postarea de început)</span><textarea readOnly={!poateEdita} style={{ ...S.input, minHeight:54 }} value={r.etape_lucrare || ''} onChange={e => setMkField(s.id, 'etape_lucrare', e.target.value)} placeholder="ex: terasamente, montaj conductă PEHD, branșamente, subtraversări, probe de presiune, refacere carosabil" /></label>
                <label><span style={lbl}>Hashtag-uri</span><input readOnly={!poateEdita} style={S.input} value={r.hashtaguri || ''} onChange={e => setMkField(s.id, 'hashtaguri', e.target.value)} placeholder="#GazpetInstal #gazenaturale #Hoghilag" /></label>
                <label><span style={lbl}>Restricții poze/text</span><textarea readOnly={!poateEdita} style={{ ...S.input, minHeight:54 }} value={r.restrictii || ''} onChange={e => setMkField(s.id, 'restrictii', e.target.value)} placeholder="ex: fără poze cu stația, fără fețe, fără plăcuțe" /></label>
                {poateEdita && <button style={{ ...S.btnS, opacity: r._dirty ? 1 : .4, marginTop:14, justifySelf:'start' }} disabled={!r._dirty} onClick={() => salveazaMk(s.id)}>💾</button>}
              </div>
            )
          })}
        </div>
      )}

      {/* ── Panou: ciornă nouă ── */}
      {tab === 'postari' && nou && (
        <div style={{ ...S.card, padding:14, marginBottom:14, borderColor:G.accent }}>
          <div style={{ display:'flex', gap:10, alignItems:'center', flexWrap:'wrap', marginBottom:10 }}>
            <b>Ciornă nouă</b>
            <select style={{ ...S.input, width:360 }} aria-label="Șantierul" value={nou.site_id || ''} onChange={e => incarcaRapoarte(Number(e.target.value))}>
              {postabile.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <span style={{ fontSize:12, color:G.muted }}>{nou.rapoarte.length} rapoarte în ultimele 2 luni · {nou.pozeAlese.length}/10 poze alese</span>
            <button style={{ ...S.btnS, marginLeft:'auto' }} onClick={() => setNou(null)}>✕</button>
          </div>
          {!nou.rapoarte.length && <div style={{ color:G.dim, fontSize:12.5 }}>Niciun raport zilnic în ultimele 3 săptămâni pe șantierul ăsta.</div>}
          {nou.rapoarte.map(r => (
            <div key={r.id} style={{ borderTop:`1px solid ${G.border2}`, padding:'8px 0' }}>
              <label style={{ display:'flex', gap:8, alignItems:'center', fontSize:12.5 }}>
                <input type="checkbox" checked={nou.rapAlese.includes(r.id)} onChange={() => toggleRap(r.id)} style={{ accentColor:G.accent }} />
                <b>{fmtD(r.data)}</b><span style={{ color:G.muted }}>{r.sef_santier}</span>
                <span style={{ color:G.dim, whiteSpace:'pre-wrap', fontSize:11.5 }} title={r.lucrari_efectuate || ''}>{(r.lucrari_efectuate || '(fără text)').replace(/\n/g, ' · ').slice(0, 160)}</span>
              </label>
              {!!(r.poze || []).length && (
                <div style={{ display:'flex', gap:6, flexWrap:'wrap', marginTop:6, marginLeft:24 }}>
                  {(r.poze || []).map(p => (
                    <div key={p} onClick={() => togglePoza(p)} style={{ width:96, height:72, borderRadius:6, overflow:'hidden', cursor:'pointer', border:`3px solid ${nou.pozeAlese.includes(p) ? G.green : 'transparent'}`, background:G.bg, position:'relative' }}>
                      {thumbs[p] ? <img src={thumbs[p]} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }} /> : <div style={{ color:G.dim, fontSize:10, padding:4 }}>…</div>}
                      {nou.pozeAlese.includes(p) && <span style={{ position:'absolute', top:2, left:4, color:G.green, fontWeight:800, fontSize:12 }}>{nou.pozeAlese.indexOf(p) + 1}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          <div style={{ display:'flex', gap:10, alignItems:'center', marginTop:10, flexWrap:'wrap' }}>
            <select style={{ ...S.input, width:'auto', minWidth:200, borderColor:(ETAPE[nou.etapa] || ETAPE.executie).c + '88' }} value={nou.etapa || 'executie'} onChange={e => setNou(n => ({ ...n, etapa: e.target.value }))} title={(ETAPE[nou.etapa] || ETAPE.executie).hint}>
              {Object.entries(ETAPE).map(([k, e]) => <option key={k} value={k}>{e.l}</option>)}
            </select>
            <input style={{ ...S.input, flex:'1 1 220px', width:'auto' }} value={nou.indicatii} onChange={e => setNou(n => ({ ...n, indicatii: e.target.value }))} placeholder="indicații pentru AI (opțional): ex. accent pe probele de presiune, ton mai scurt" />
            <ButonDictare disabled={!!busy} onText={t => setNou(n => n ? { ...n, indicatii: n.indicatii ? n.indicatii + ' ' + t : t } : n)} />
            <button style={{ ...S.btnP, opacity: nou.pozeAlese.length && !busy ? 1 : .5 }} disabled={!nou.pozeAlese.length || !!busy} onClick={() => creeazaCiorna(true)}>🤖 Creează ciornă cu text AI</button>
            <button style={S.btnS} disabled={!nou.pozeAlese.length || !!busy} onClick={() => creeazaCiorna(false)}>Creează goală (scriu eu)</button>
            <div style={{ width:'100%', fontSize:11.5, color:G.muted }}>{(ETAPE[nou.etapa] || ETAPE.executie).hint}{nou.etapa === 'start' && !(mk[nou.site_id]?.etape_lucrare || '').trim() ? <b style={{ color:G.orange }}> — completează „Ce cuprinde lucrarea” la Șantiere postabile, altfel AI-ul rămâne general.</b> : ''}</div>
          </div>
        </div>
      )}

      {/* ── Tab: analiză ── ce zi/oră merge cel mai bine (din postările noastre); până avem destule, recomandare generală */}
      {tab === 'analiza' && (() => {
        const ZILE = ['Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă', 'Duminică']
        const SLOT = [['dimineata', 'Dimineață 7–11'], ['pranz', 'Prânz 11–15'], ['dupa-amiaza', 'După-amiază 15–19'], ['seara', 'Seară 19–24']]
        const ag = analiza?.agregare || {}
        const posts = analiza?.postari || []
        const maxE = Math.max(1, ...Object.values(ag).map(a => a.n ? a.engaj / a.n : 0))
        return (
          <div style={{ display:'grid', gap:12 }}>
            <div style={{ ...S.card, padding:14, fontSize:12.5, lineHeight:1.5 }}>
              <b>Cum citim:</b> pentru fiecare postare publicată luăm de pe Facebook reach-ul (persoane unice), reacțiile, comentariile și distribuirile, apoi le grupăm pe ziua și intervalul orar în care a fost publicată (ora României).
              Statisticile devin relevante după vreo 15–20 de postări; până atunci folosim recomandarea generală pentru pagini de firmă din România:
              <b> marți–joi 18:00–20:00</b> (lumea e acasă, scrollează) și <b>duminică 10:00–12:00</b>. Butonul „Programează" propune automat următorul astfel de slot.
              <div style={{ marginTop:6, color:G.dim }}>Statisticile se reîmprospătează automat la 6 ore. Postări analizate: {posts.length}{analiza?.urmaritori != null ? ` · urmăritori pagină: ${analiza.urmaritori}` : ''}</div>
              <button style={{ ...S.btnS, marginTop:8 }} disabled={!!busy} onClick={() => incarcaAnaliza(true)}>🔄 Reîmprospătează acum</button>
            </div>
            <div style={{ ...S.card, padding:14, overflowX:'auto' }}>
              <div style={{ fontWeight:700, marginBottom:8 }}>Angajament mediu (reacții + comentarii + distribuiri) pe zi × interval</div>
              <table style={{ borderCollapse:'collapse', fontSize:12.5, minWidth:640 }}>
                <thead><tr><th style={{ textAlign:'left', padding:'4px 8px', color:G.muted }}>Zi</th>{SLOT.map(([k, l]) => <th key={k} style={{ padding:'4px 8px', color:G.muted, fontWeight:600 }}>{l}</th>)}</tr></thead>
                <tbody>{ZILE.map((z, wd) => (
                  <tr key={z} style={{ borderTop:`1px solid ${G.border2}` }}>
                    <td style={{ padding:'6px 8px', fontWeight:700 }}>{z}</td>
                    {SLOT.map(([k]) => { const a = ag[`${wd}|${k}`]; const e = a?.n ? a.engaj / a.n : null; const r = a?.n ? Math.round(a.reach / a.n) : null
                      const rec = ([2, 3, 4].includes(wd + 1) && k === 'seara') || (wd === 6 && k === 'dimineata')
                      return <td key={k} style={{ padding:'6px 8px', textAlign:'center', background: e != null ? `rgba(63,185,80,${0.12 + 0.5 * e / maxE})` : (rec ? G.purple + '22' : 'transparent'), borderRadius:4 }}>
                        {e != null ? <><b>{e.toFixed(1)}</b><div style={{ fontSize:10.5, color:G.muted }}>{a.n} post. · reach ~{r}</div></> : <span style={{ color:G.dim, fontSize:11 }}>{rec ? 'recomandat' : '—'}</span>}
                      </td> })}
                  </tr>))}</tbody>
              </table>
            </div>
            <div style={{ ...S.card, padding:14 }}>
              <div style={{ fontWeight:700, marginBottom:8 }}>Postări publicate</div>
              {!posts.length && <div style={{ color:G.dim, fontSize:12.5 }}>Nimic încă.</div>}
              {posts.map(o => <div key={o.id} style={{ display:'flex', gap:14, fontSize:12.5, padding:'5px 0', borderTop:`1px solid ${G.border2}`, flexWrap:'wrap' }}>
                <span style={{ minWidth:130 }}>{fmtDT(o.publicat_la)}</span><b style={{ minWidth:'min(220px, 100%)' }}>{o.tip === 'libera' ? (o.titlu || 'Postare liberă') : siteNume(o.site_id)}{o.video ? ' 🎬' : ''}</b>
                <span>reach <b>{o.fb_reach ?? '—'}</b></span><span>impresii <b>{o.fb_impresii ?? '—'}</b></span><span>👍 <b>{o.fb_reactii ?? 0}</b></span><span>💬 <b>{o.fb_comentarii ?? 0}</b></span><span>↗ <b>{o.fb_distribuiri ?? 0}</b></span>
              </div>)}
            </div>
          </div>
        )
      })()}

      {/* ── Tab: postări ── */}
      {tab === 'postari' && (
        <div style={{ display:'grid', gap:12 }}>
          {!postari.length && !nou && !nouL && <div style={{ ...S.card, padding:24, color:G.dim, textAlign:'center' }}>Nicio postare încă. Apasă „＋ Postare nouă”.</div>}
          {postari.map(p => {
            const st = stareAfisata(p.status)
            const inEdit = edit?.id === p.id
            const libera = p.tip === 'libera'
            const areMedia = !libera || (p.poze || []).length > 0 || !!p.clip
            const laFacebook = STARI_LA_FACEBOOK.includes(p.status)
            return (
              <div key={p.id} style={{ ...S.card, padding:14, display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap:16 }}>
                <div style={{ minWidth:0 }}>
                  <div style={{ display:'flex', gap:10, alignItems:'center', flexWrap:'wrap', marginBottom:6 }}>
                    <span style={{ padding:'2px 9px', borderRadius:12, background: st.c + '22', color: st.c, fontWeight:700, fontSize:11.5 }}>{st.l}</span>
                    {libera && <span style={{ padding:'2px 9px', borderRadius:12, background: G.teal + '22', color: G.teal, fontWeight:700, fontSize:11.5 }}>✨ Liberă{p.clip ? ' · 🎬 clip' : ''}</span>}
                    {!libera && p.etapa && ETAPE[p.etapa] && <span style={{ padding:'2px 9px', borderRadius:12, background: ETAPE[p.etapa].c + '22', color: ETAPE[p.etapa].c, fontWeight:700, fontSize:11.5 }}>{ETAPE[p.etapa].l}</span>}
                    <b style={{ fontSize:13.5 }}>{numePostare(p)}</b>
                    <span style={{ fontSize:11.5, color:G.dim }}>#{p.id} · creată {fmtDT(p.created_at)} de {numeProfil(p.creat_de)}{p.ai_generat ? ' · text AI' : ''}</span>
                  </div>
                  {inEdit ? (
                    <textarea style={{ ...S.input, minHeight:170, fontSize:13, lineHeight:1.45 }} value={edit.text} onChange={e => setEdit({ id: p.id, text: e.target.value })} />
                  ) : (
                    <div style={{ whiteSpace:'pre-wrap', fontSize:13, lineHeight:1.45, color: p.text_postare ? G.text : G.dim }}>{p.text_postare || '(fără text încă)'}</div>
                  )}
                  {p.eroare && !laFacebook && <div style={{ color:G.red, fontSize:12, marginTop:6 }}>Eroare: {p.eroare}</div>}
                  {laFacebook && <div style={{ color:G.orange, fontSize:12.5, marginTop:8, lineHeight:1.4 }}>{
                    p.status === 'in_publicare' ? 'Se trimite la Facebook. Dacă rămâne așa mai mult de 15 minute, apasă „Verifică acum”.'
                    : p.status === 'in_procesare' ? (clipVechi(p)
                      ? 'Facebook încă prelucrează clipul, de peste o zi. Se mai verifică din când în când (la câteva ore); clipul NU se retrimite. Poți apăsa și „Verifică acum”.'
                      : 'Clipul a ajuns la Facebook, care îl pregătește pentru pagină (de obicei câteva minute). Se verifică singur; poți apăsa și „Verifică acum”.')
                    : (p.eroare || 'Facebook nu a dat un răspuns clar. Postarea NU se retrimite singură. Apasă „Verifică acum” ca să vezi dacă a apărut pe pagină.')}</div>}
                  {libera && !areMedia && <div style={{ color:G.orange, fontSize:12, marginTop:6 }}>Postarea nu are încă poze sau clip.</div>}
                  {p.text_distribuire && <div style={{ fontSize:12, marginTop:8, padding:'6px 9px', background:G.surface, borderRadius:6, color:G.muted }}><b style={{ color:G.text }}>Text pentru distribuirea de pe profilul vechi:</b> {p.text_distribuire}</div>}
                  {p.status === 'aprobata' && p.programat_la && <div style={{ fontSize:12.5, marginTop:8, color:G.purple, fontWeight:700 }}>⏰ Programată: pleacă singură {fmtDT(p.programat_la)} (programat de {numeProfil(p.programat_de)})</div>}
                  {p.fb_permalink && <div style={{ fontSize:12, marginTop:6 }}><a href={p.fb_permalink} target="_blank" rel="noreferrer" style={{ color:G.blue }}>Vezi postarea pe Facebook ↗</a> · publicată {fmtDT(p.publicat_la)} de {numeProfil(p.publicat_de)}</div>}
                  <div style={{ display:'flex', gap:8, flexWrap:'wrap', marginTop:10 }}>
                    {poateEdita && (p.status === 'ciorna' || p.status === 'eroare') && !inEdit && <button style={S.btnS} onClick={() => setEdit({ id: p.id, text: p.text_postare || '' })}>✏️ Editează</button>}
                    {inEdit && <button style={S.btnP} onClick={async () => { if (await upd(p.id, { text_postare: edit.text })) setEdit(null) }}>💾 Salvează textul</button>}
                    {inEdit && <button style={S.btnS} onClick={() => setEdit(null)}>Renunță</button>}
                    {poateEdita && (p.status === 'ciorna' || p.status === 'eroare') && <button style={S.btnS} disabled={!!busy} onClick={() => setRescrie(r => r?.id === p.id ? null : { id: p.id, ind: '' })}>🤖 Rescrie cu AI</button>}
                    {rescrie?.id === p.id && <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap', width:'100%' }}>
                      <input style={{ ...S.input, flex:1, minWidth:240 }} value={rescrie.ind} onChange={e => setRescrie(r => ({ ...r, ind: e.target.value }))} placeholder="indicații pentru AI (opțional): scrie sau dictează" />
                      <ButonDictare disabled={!!busy} onText={t => setRescrie(r => r ? { ...r, ind: r.ind ? r.ind + ' ' + t : t } : r)} />
                      <button style={S.btnP} disabled={!!busy} onClick={() => { const ind = rescrie.ind; setRescrie(null); regenereaza(p, ind) }}>Rescrie</button>
                    </div>}
                    {poateEdita && libera && (p.status === 'ciorna' || p.status === 'eroare') && !inEdit && <button style={S.btnS} onClick={() => setMedia(m => m?.id === p.id ? null : { id: p.id, status: p.status, versiune: p.updated_at ?? null })}>📎 {areMedia ? 'Schimbă pozele / clipul' : 'Adaugă poze sau clip'}</button>}
                    {p.status === 'ciorna' && poateAproba && !inEdit && <button style={{ ...S.btnS, color:G.blue, borderColor:G.blue + '66', opacity: (p.text_postare || '').trim() && areMedia ? 1 : .45 }} disabled={!(p.text_postare || '').trim() || !areMedia} title={!areMedia ? 'Adaugă întâi poze sau un clip' : ''} onClick={() => aproba(p)}>✔ Aprobă</button>}
                    {p.status === 'aprobata' && poateAproba && <button style={{ ...S.btnP, background:G.green, color:'#0D1117', opacity: busy ? .6 : 1 }} disabled={!!busy} onClick={() => publica(p)}>{busy && String(busy).startsWith('Se publică') ? '⏳ Se publică…' : '📣 Publică pe Facebook'}</button>}
                    {poateAproba && p.status === 'aprobata' && !p.programat_la && <span style={{ display:'inline-flex', gap:6, alignItems:'center' }}>
                      <input type="datetime-local" style={{ ...S.input, width:'auto', padding:'5px 8px' }} value={progr[p.id] ?? toLocalInput(urmatorulSlot())} onChange={e => setProgr(x => ({ ...x, [p.id]: e.target.value }))} />
                      <button style={{ ...S.btnS, color:G.purple, borderColor:G.purple + '66' }} disabled={!poateAproba} title={poateAproba ? 'Pleacă singură la ora aleasă' : 'doar aprobatorii'} onClick={() => { if (!progr[p.id]) setProgr(x => ({ ...x, [p.id]: toLocalInput(urmatorulSlot()) })); programeaza(p) }}>⏰ Programează</button>
                    </span>}
                    {poateEdita && p.status === 'aprobata' && p.programat_la && <button style={S.btnS} onClick={() => upd(p.id, { programat_la: null })}>✕ Anulează programarea</button>}
                    {poateEdita && p.status === 'aprobata' && <button style={S.btnS} onClick={() => upd(p.id, { status: 'ciorna', programat_la: null })}>↩ Înapoi în ciornă</button>}
                    {p.status === 'eroare' && poateAproba && <button style={S.btnS} disabled={!(p.text_postare || '').trim() || !areMedia} onClick={() => aproba(p)}>🔁 Reîncearcă (re-aprobă)</button>}
                    {laFacebook && poateAproba && <button style={{ ...S.btnS, color:G.orange, borderColor:G.orange + '66' }} disabled={!!busy} onClick={() => verifica(p)}>🔎 Verifică acum</button>}
                    {p.status === 'de_verificat' && poateAproba && !p.fb_video_id && <button style={S.btnS} disabled={!!busy} onClick={() => nuAAparut(p)}>✕ Nu a apărut pe pagină</button>}
                    {p.status === 'de_verificat' && poateAproba && p.fb_video_id && <span style={{ fontSize:12, color:G.muted, alignSelf:'center' }}>Clipul are codul primit de la Facebook: „Verifică acum” îi citește starea direct (nu se marchează „nu a apărut”, ca să nu fie trimis de două ori).</span>}
                    {p.status === 'publicata' && p.fb_permalink && <a href={p.fb_permalink} target="_blank" rel="noreferrer" style={{ ...S.btnS, textDecoration:'none', color:G.text }}>↗ Distribuie de pe profil</a>}
                    {p.status === 'publicata' && p.text_distribuire && <button style={S.btnS} title={p.text_distribuire} onClick={() => { navigator.clipboard?.writeText(p.text_distribuire); showToast('Textul pentru profil e copiat — lipește-l la distribuire.') }}>📋 Copiază textul pentru profil</button>}
                    {poateEdita && (p.status === 'ciorna' || p.status === 'eroare') && <button style={{ ...S.btnS, color:G.red, marginLeft:'auto' }} onClick={() => { if (window.confirm('Anulezi ciorna?')) upd(p.id, { status: 'anulata' }) }}>✕ Anulează</button>}
                  </div>
                  {media?.id === p.id && libera && (p.status === 'ciorna' || p.status === 'eroare') && (
                    <PanouMedia key={p.id} postare={p} fisiereInitiale={media.fisiere} porneste={!!media.porneste} ctxUrcare={ctxUrcare}
                      salveaza={patch => salveazaMedia(media, patch)} laInchidere={() => setMedia(null)} />
                  )}
                  {verif?.id === p.id && p.status === 'de_verificat' && (
                    <div style={{ ...S.card, background:G.surface, padding:10, marginTop:10, display:'grid', gap:6, fontSize:12.5 }} aria-label="Ce am găsit pe pagină">
                      <div>{verif.mesaj}</div>
                      {verif.incompleta && <div role="alert" style={{ color:G.orange, fontWeight:700 }}>Atenție: nu am putut citi toată pagina de Facebook. Dacă postarea nu e în listă, asta NU înseamnă că nu a apărut — uită-te pe pagină înainte să apeși „Nu a apărut”.</div>}
                      {verif.candidati.map(c => (
                        <div key={c.id} style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap', borderTop:`1px solid ${G.border2}`, paddingTop:6 }}>
                          {c.permalink ? <a href={c.permalink} target="_blank" rel="noreferrer" style={{ color:G.blue }}>Deschide pe Facebook ↗</a> : <span style={{ color:G.dim }}>(fără link)</span>}
                          <span style={{ color:G.muted }}>apărută {fmtDT(c.la)}{c.video ? ' · clip' : ''}</span>
                          {c.legata_de ? <span style={{ color:G.dim }}>e deja postarea #{c.legata_de}</span>
                            : <button style={{ ...S.btnS, color:G.green, borderColor:G.green + '66' }} disabled={!!busy} onClick={() => confirma(p, c)}>✔ Da, asta e</button>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {/* previzualizare tip Facebook */}
                <div aria-label="Previzualizare Facebook" style={{ background:'#fff', color:'#050505', borderRadius:8, overflow:'hidden', fontFamily:'Segoe UI, Helvetica, Arial, sans-serif', alignSelf:'start', border:'1px solid #dddfe2', maxWidth:500, minWidth:0 }}>
                  <div style={{ padding:'10px 12px', display:'flex', gap:8, alignItems:'center' }}>
                    <div style={{ width:36, height:36, borderRadius:18, background:'#1877F2', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontWeight:800 }}>G</div>
                    <div><div style={{ fontWeight:600, fontSize:14 }}>Gazpet Instal</div><div style={{ fontSize:11, color:'#65676B' }}>{p.publicat_la ? fmtDT(p.publicat_la) : 'previzualizare'} · 🌐</div></div>
                  </div>
                  <div style={{ padding:'0 12px 10px', fontSize:13.5, whiteSpace:'pre-wrap', lineHeight:1.35 }}>{(inEdit ? edit.text : p.text_postare) || ' '}</div>
                  {p.clip && (
                    <div style={{ background:'#000', position:'relative' }}>
                      {srcMedia(p, p.clip)
                        ? <video src={srcMedia(p, p.clip)} controls playsInline preload="metadata" style={{ width:'100%', maxHeight:420, display:'block' }} aria-label="Clipul postării" />
                        : <div style={{ color:'#fff', padding:30, textAlign:'center', fontSize:13 }}>🎬 Clip</div>}
                      {p.clip_durata_sec && <span style={{ position:'absolute', right:8, top:8, background:'rgba(0,0,0,.6)', color:'#fff', borderRadius:4, padding:'1px 6px', fontSize:11.5 }}>{formatDurata(p.clip_durata_sec)}</span>}
                    </div>
                  )}
                  {!p.clip && !!(p.poze || []).length && (
                    <div style={{ display:'grid', gridTemplateColumns: (p.poze.length === 1 ? '1fr' : '1fr 1fr'), gap:2 }}>
                      {p.poze.slice(0, 4).map((ph, i) => (
                        <div key={ph} style={{ position:'relative', aspectRatio: p.poze.length === 1 ? '4/3' : '1/1', background:'#e4e6eb' }}>
                          {srcMedia(p, ph) && <img src={srcMedia(p, ph)} alt="" style={{ width:'100%', height:'100%', objectFit:'cover' }} />}
                          {i === 3 && p.poze.length > 4 && <div style={{ position:'absolute', inset:0, background:'rgba(0,0,0,.45)', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:24, fontWeight:700 }}>+{p.poze.length - 4}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                  <div style={{ padding:'8px 12px', fontSize:12, color:'#65676B', borderTop:'1px solid #e4e6eb', display:'flex', gap:18 }}><span>👍 Apreciez</span><span>💬 Comentează</span><span>↗ Distribuie</span></div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
