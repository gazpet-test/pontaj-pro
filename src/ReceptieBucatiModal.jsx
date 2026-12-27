// ════════════════════════════════════════════════════════════════════════════
// ReceptieBucatiModal — recepție materiale conductă PE BUCATĂ (21.06.2026)
// ─────────────────────────────────────────────────────────────────────────────
// Reutilizabil din Magazie (tab „Stoc trasabil") ȘI din Achiziții (pe comandă).
// Flux: alege proiect + proveniență (beneficiar/gazpet) → OCR packing list (Haiku
// Vision, edge `ocr-packing-list`) SAU adăugare manuală SAU „Fără packing list" →
// listă bucăți editabilă → INSERT în magazie_bucati cu stare 'sosit'.
// Confirmarea fizică (PV recepție MP, 'sosit'→'receptionat') e pas SEPARAT.
//
// Props:
//   open                – bool, randează doar când true
//   onClose()           – închide
//   onSuccess(n)        – după salvare (n = nr bucăți inserate); declanșează reload în părinte
//   proiectId           – number|null, preselectat (din Achiziții); dacă null → selector
//   comandaFurnizorId   – number|null, leagă bucățile de comandă (din Achiziții)
//   defaultProvenienta  – 'gazpet'|'beneficiar' (default 'gazpet')
// ════════════════════════════════════════════════════════════════════════════

import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { supabase } from './lib/supabase.js'
import { seriiDuplicate, areLungime, areUnghi } from './receptieBucatiSerii.js'
import { citesteCantitateRo } from './sumeRo.js'

const G = {
  bg:'#0D1117', surface:'#161B22', border:'#21262D', border2:'#30363D',
  text:'#E6EDF3', muted:'#8B949E', dim:'#6E7681',
  blue:'#58A6FF', green:'#3FB950', red:'#F85149', yellow:'#D29922',
  purple:'#BC8CFF', orange:'#F0883E', magazie:'#FF7B72', cyan:'#2FB6C9',
}
const S = {
  input: { background:G.bg, border:`1px solid ${G.border2}`, color:G.text, borderRadius:8, padding:'8px 10px', fontFamily:'inherit', fontSize:13.5, outline:'none', width:'100%', boxSizing:'border-box' },
  btnS: { background:G.surface, color:G.text, border:`1px solid ${G.border2}`, borderRadius:8, padding:'9px 16px', fontFamily:'inherit', fontSize:14, fontWeight:600, cursor:'pointer' },
  btnP: { background:G.green, color:'#06210F', border:'none', borderRadius:8, padding:'10px 18px', fontFamily:'inherit', fontSize:14, fontWeight:800, cursor:'pointer' },
  label: { fontSize:11.5, fontWeight:700, color:G.muted, marginBottom:4, display:'block', textTransform:'uppercase', letterSpacing:0.3 },
}

const BUCKET_PACKING = 'packing-lists'
const SCRAP_DEFAULT_M = 2  // info; pragul real de scrap se aplică la retur/consum

// Mapare string (din edge `ocr-packing-list`) → magazie_tipuri_material.id (seed fix)
const OCR_TIP_TO_ID = {
  teava: 1, tub_protectie: 2, curba: 3, teu: 4, weldolet: 5, flansa: 6,
  flansa_oarba: 7, capac_bombat: 8, prezoane: 9, piulite: 10, robinet: 11,
  fitinguri: 12, imbinare_electroizolanta: 13, godevil: 14, altele: null,
}

const PROV_META = {
  gazpet:     { label:'Achiziționate de Gazpet', sub:'cost real în lucrare', color:G.green },
  beneficiar: { label:'Puse la dispoziție de beneficiar', sub:'doar evidență, fără cost', color:G.blue },
}
const IZOLATIE_OPT = [['neizolata','Neizolată'],['PEHD','PEHD'],['GRP','GRP']]
const SURSA_OPT = [['packing_list','Packing list'],['aviz','Aviz însoțire'],['mtc','MTC / Certificat'],['manual','Manual']]

const todayISO = () => new Date().toISOString().slice(0, 10)
const uniq8 = () => Math.random().toString(36).slice(2, 10)
// numerele scrise de om pe rând trec prin cititorul comun (review r3 #1527: „1 250” pleca drept 1, „1.234,56” drept 1,234);
// o formă neînțeleasă sau ambiguă („12.500”) = refuz la validare, cu rândul și câmpul, nu o valoare tăiată.
// Câmpurile care depind de tip (lungimea, unghiul) se validează și se salvează DOAR când tipul le are (jak r9, P2: o lungime rămasă într-un
// câmp dezactivat după schimbarea tipului bloca recepția, deși nu s-ar fi salvat) — aceeași condiție la validare, la salvare și pe ecran
// (areLungime / areUnghi stau în receptieBucatiSerii.js, folosite și la cheia de dublură).
const CAMPURI_NUMERICE = [['cantitate', 'cantitatea', () => true], ['lungime_m', 'lungimea', areLungime], ['greutate_kg', 'greutatea', () => true], ['unghi_curba', 'unghiul', areUnghi]]
const nr = v => citesteCantitateRo(v).valoare
// Unghiul CITIT din packing list (rândul poartă `_unghi_doc`) pe un tip care n-are unghi (OCR-ul pune un cot de 45° la „fitinguri”): nu pleacă
// NULL tăcut (review r2 #1537, P1 — main trimitea 45, PR-ul NULL). Omul alege: corectează tipul (curbă → unghiul se salvează) sau șterge
// unghiul din câmp (renunțare explicită). Câmpul rămâne editabil cât are o valoare de rezolvat. O valoare scrisă de om pe o curbă și
// rămasă după schimbarea tipului NU e în această situație (nu e din document): se pierde ca lungimea, regula r9.
const unghiDeRezolvat = (l, tip) => !areUnghi(tip) && l._unghi_doc != null && String(l.unghi_curba ?? '').trim() !== ''

// linie editabilă goală
const linieGoala = (tip_material_id = null) => ({
  _k: uniq8(),
  tip_material_id,
  serie: '', sarja: '', dimensiune: '', grad_otel: '',
  lungime_m: '', greutate_kg: '', unghi_curba: '',
  cantitate: 1, observatii: '',
})

export default function ReceptieBucatiModal({
  open, onClose, onSuccess,
  proiectId = null, comandaFurnizorId = null, defaultProvenienta = 'gazpet',
}) {
  const [proiecte, setProiecte] = useState([])
  const [tipuri, setTipuri] = useState([])
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  const [pid, setPid] = useState(proiectId ? String(proiectId) : '')
  const [head, setHead] = useState({
    provenienta: defaultProvenienta, izolatie: 'neizolata', sursa_receptie: 'packing_list',
    furnizor: '', producator: '', nr_document: '', standard: '',
    data_receptie: todayISO(), locatie_tip: 'sediu', fara_packing_list: false,
  })
  const [linii, setLinii] = useState([])
  const [mtcPath, setMtcPath] = useState(null)
  const [ocrInfo, setOcrInfo] = useState(null)   // {count, confidence}
  const [ocrBusy, setOcrBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)       // {kind, msg}
  const fileRef = useRef(null)
  // al doilea click pe același buton nu trimite a doua oară (ref sincron, înaintea oricărui await) și după succes formularul rămâne „salvat”.
  // Atât: protecția între taburi / browsere sau după un răspuns pierdut cere o regulă în bază (unicitate / cheie de intenție), separat.
  const inZbor = useRef(false)
  const [salvat, setSalvat] = useState(false)
  // închiderea amânată de după salvare se anulează la demontare / închidere (review r2, P1: temporizatorul vechi — 4 s după o eroare la
  // packing list — închidea următoarea recepție deschisă între timp, cu datele introduse pierdute)
  // `deschis` = formularul e pe ecran: o salvare al cărei răspuns sosește DUPĂ închidere nu mai atinge ecranul și nu mai programează
  // închiderea (review r7: temporizatorul creat după demontare ar fi închis tot următoarea recepție)
  const inchidereAmanata = useRef(null)
  const deschis = useRef(false)
  useEffect(() => {
    deschis.current = !!open
    return () => { deschis.current = false; clearTimeout(inchidereAmanata.current); inchidereAmanata.current = null }
  }, [open])

  const tipuriMap = useMemo(() => Object.fromEntries(tipuri.map(t => [t.id, t])), [tipuri])
  const proiecteMap = useMemo(() => Object.fromEntries(proiecte.map(p => [p.id, p])), [proiecte])

  // un mesaj nou anulează temporizatorul celui vechi (r2 #1537, P2: temporizatorul mesajului OCR ștergea avertizarea de atașare a packing
  // list-ului după 100 ms, dacă omul salva la 4,1 s după citire)
  const toastTimer = useRef(null)
  const flash = useCallback((kind, msg) => {
    clearTimeout(toastTimer.current)
    setToast({ kind, msg })
    toastTimer.current = setTimeout(() => setToast(null), 4200)
  }, [])
  const setH = (k, v) => setHead(h => ({ ...h, [k]: v }))

  useEffect(() => {
    if (!open) return
    let alive = true
    ;(async () => {
      setLoading(true)
      try {
        const { data: { user } } = await supabase.auth.getUser()
        let prof = null
        if (user) {
          const { data } = await supabase.from('profiles')
            .select('id, role, is_owner, can_process_achizitii').eq('id', user.id).maybeSingle()
          prof = data || null
        }
        const [rProj, rTip] = await Promise.all([
          supabase.from('executie_proiecte').select('id, nume, cod_intern, site_id').order('id'),
          // `cheie` = felul bucății ca pe server (fn_izo_tip_cod: teava / curba / alt) — unghiul pe ecran și cheia de dublură se iau după ea
          supabase.from('magazie_tipuri_material').select('id, nume, cheie, categorie, um_implicit, are_serie, are_lungime, activ').eq('activ', true).order('id'),
        ])
        if (!alive) return
        setProfile(prof)
        setProiecte(rProj.data || [])
        setTipuri(rTip.data || [])
        // o citire picată se VEDE (eroare ≠ listă goală): fără nomenclator validarea refuză oricum fiecare rând
        const lipsa = [rProj.error && 'proiectele', rTip.error && 'nomenclatorul de materiale'].filter(Boolean)
        if (lipsa.length) flash('err', `Nu s-au putut citi ${lipsa.join(' și ')}: ${(rProj.error || rTip.error)?.message || 'eroare'}. Reîncarcă pagina; recepția nu se poate salva fără nomenclator.`)
      } catch (e) { console.error(e); if (alive) flash('err', 'Eroare la încărcarea datelor.') }
      finally { if (alive) setLoading(false) }
    })()
    return () => { alive = false }
  }, [open, flash])

  // reset la deschidere/închidere
  useEffect(() => {
    if (!open) return
    setPid(proiectId ? String(proiectId) : '')
    setHead({
      provenienta: defaultProvenienta, izolatie: 'neizolata', sursa_receptie: 'packing_list',
      furnizor: '', producator: '', nr_document: '', standard: '',
      data_receptie: todayISO(), locatie_tip: 'sediu', fara_packing_list: false,
    })
    setLinii([]); setMtcPath(null); setOcrInfo(null); setSalvat(false)
  }, [open, proiectId, defaultProvenienta])

  // ── OCR packing list ──────────────────────────────────────────────
  const handleFilePick = () => fileRef.current?.click()

  const handleOcr = async (file) => {
    if (!file) return
    if (!pid) { flash('err', 'Alege întâi proiectul.'); return }
    const sizeMb = file.size / 1024 / 1024
    if (sizeMb > 15) { flash('err', `Fișier prea mare (${sizeMb.toFixed(1)}MB, max 15MB).`); return }
    setOcrBusy(true)
    try {
      const ext = (file.name.split('.').pop() || 'pdf').toLowerCase()
      const path = `${pid}/${todayISO()}_${uniq8()}.${ext}`
      const { error: eUp } = await supabase.storage.from(BUCKET_PACKING)
        .upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: true })
      if (eUp) throw eUp
      setMtcPath(path)

      const { data, error } = await supabase.functions.invoke('ocr-packing-list', {
        body: { path, bucket: BUCKET_PACKING, comanda_id: comandaFurnizorId || null },
      })
      if (error) throw error
      if (data?.error) throw new Error(data.error)

      const h = data?.header || {}
      setHead(prev => ({
        ...prev,
        furnizor: prev.furnizor || h.furnizor || '',
        producator: prev.producator || h.producator || '',
        nr_document: prev.nr_document || h.nr_document || '',
        standard: prev.standard || h.standard || '',
        data_receptie: h.data || prev.data_receptie,
      }))
      const noi = (data?.linii || []).map(l => {
        // greutatea nu are câmp pe ecran: o valoare citită pe care cititorul o refuză (negativă, neînțeleasă) ar bloca recepția fără să poată
        // fi corectată (r2 #1537, P2) → câmp gol + notă pe rând (salvată în observații), nu refuz
        const g = l.greutate_kg
        const greutateRea = g != null && g !== '' && !!citesteCantitateRo(g).eroare
        return {
          _k: uniq8(),
          tip_material_id: OCR_TIP_TO_ID[l.tip_material] ?? null,
          serie: l.serie || '', sarja: l.sarja || '', dimensiune: l.dimensiune || '',
          grad_otel: l.grad_otel || '', lungime_m: l.lungime_m ?? '', greutate_kg: greutateRea ? '' : (g ?? ''),
          unghi_curba: l.unghi_curba ?? '', _unghi_doc: l.unghi_curba ?? null, cantitate: l.cantitate ?? 1,
          observatii: greutateRea ? `Greutatea citită din packing list („${g}” kg) nu e validă (negativă sau neînțeleasă): lăsată necompletată, de verificat pe document.` : '',
        }
      })
      setLinii(prev => [...prev, ...noi])
      setOcrInfo({ count: noi.length, confidence: data?.confidence ?? null })
      const faraGreutate = noi.filter(l => l.observatii).length
      flash('ok', `OCR: ${noi.length} bucăți extrase (încredere ${data?.confidence ?? '—'}%).${faraGreutate ? ` ${faraGreutate} cu greutatea necitită (vezi nota de pe rând).` : ''} Verifică și corectează înainte de salvare.`)
    } catch (e) {
      console.error(e)
      flash('err', 'OCR eșuat: ' + (e?.message || 'eroare necunoscută') + '. Poți adăuga manual.')
    } finally {
      setOcrBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const handleFaraPackingList = () => {
    setH('fara_packing_list', true)
    setH('sursa_receptie', 'manual')
    setMtcPath(null); setOcrInfo(null)
    if (linii.length === 0) setLinii([linieGoala()])
    flash('ok', 'Mod „Fără packing list": introdu manual bucățile. Le poți completa ulterior când vine documentul.')
  }

  const addLinie = () => setLinii(prev => [...prev, linieGoala()])
  const updLinie = (k, field, val) => setLinii(prev => prev.map(l => l._k === k ? { ...l, [field]: val } : l))
  const delLinie = (k) => setLinii(prev => prev.filter(l => l._k !== k))

  // ── Salvare ───────────────────────────────────────────────────────
  const validare = () => {
    if (!pid) return 'Alege proiectul.'
    if (linii.length === 0) return 'Nu există nicio bucată de recepționat.'
    for (const [i, l] of linii.entries()) {
      if (!l.tip_material_id) return 'Fiecare rând trebuie să aibă un tip de material ales.'
      const tip = tipuriMap[l.tip_material_id]
      // tipul trebuie să fie în nomenclatorul ÎNCĂRCAT (review r4 #1527, P1): fără el nu se știe ce câmpuri are rândul, iar unghiul unei curbe
      // citite din packing list ar fi plecat NULL (areUnghi(undefined)); refuz înainte de orice scriere, nu valoare pierdută
      if (!tip) return `Rândul ${i + 1}: tipul de material (id ${l.tip_material_id}) nu e în nomenclatorul încărcat (nomenclatorul nu s-a putut citi sau tipul e inactiv). Reîncarcă pagina și reia recepția; nimic nu s-a salvat.`
      if (unghiDeRezolvat(l, tip)) return `Rândul ${i + 1}: unghiul „${String(l.unghi_curba).trim()}” citit din packing list nu se poate salva pe tipul „${tip.nume}” (nu e curbă). Alege tipul corect (curbă) sau șterge unghiul din rând dacă renunți la el; nimic nu s-a salvat.`
      for (const [camp, eticheta, activ] of CAMPURI_NUMERICE) {
        if (!activ(tip)) continue
        const r = citesteCantitateRo(l[camp])
        if (r.eroare) return `Rândul ${i + 1}, ${eticheta}: ${r.eroare}`
      }
      const c = nr(l.cantitate)
      if (c == null || c <= 0) return 'Cantitatea trebuie să fie > 0 pe fiecare rând.'
    }
    const dup = seriiDuplicate(linii, tipuriMap)
    if (dup) return dup
    return null
  }

  const handleSave = async () => {
    if (inZbor.current || salvat) return
    const err = validare()
    if (err) { flash('err', err); return }
    inZbor.current = true
    setSaving(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      const proj = proiecteMap[Number(pid)]
      const locatie_site_id = head.locatie_tip === 'proiect' ? (proj?.site_id ?? null) : null

      const rows = linii.map(l => {
        const tip = tipuriMap[l.tip_material_id]
        const lung = areLungime(tip) ? nr(l.lungime_m) : null
        return {
          proiect_id: Number(pid),
          comanda_furnizor_id: comandaFurnizorId || null,
          tip_material_id: l.tip_material_id,
          serie: tip?.are_serie ? (l.serie?.trim() || null) : (l.serie?.trim() || null),
          sarja: l.sarja?.trim() || null,
          dimensiune: l.dimensiune?.trim() || null,
          grad_otel: l.grad_otel?.trim() || null,
          standard: head.standard?.trim() || null,
          lungime_m: lung,
          lungime_originala_m: lung,
          greutate_kg: nr(l.greutate_kg),
          unghi_curba: areUnghi(tip) ? nr(l.unghi_curba) : null,
          cantitate: nr(l.cantitate),   // validată > 0 mai sus (nu mai cade tăcut pe 1)
          um: tip?.um_implicit || 'buc',
          provenienta: head.provenienta,
          izolatie: head.izolatie || 'neizolata',
          furnizor: head.furnizor?.trim() || null,
          producator: head.producator?.trim() || null,
          sursa_receptie: head.fara_packing_list ? 'manual' : head.sursa_receptie,
          fara_packing_list: !!head.fara_packing_list,
          nr_document: head.nr_document?.trim() || null,
          data_receptie: head.data_receptie || null,
          mtc_path: mtcPath || null,
          stare: 'sosit',
          locatie_tip: head.locatie_tip,
          locatie_site_id,
          observatii: l.observatii?.trim() || null,
          created_by: user?.id || null,
        }
      })

      const { error } = await supabase.from('magazie_bucati').insert(rows)
      if (error) throw error
      setSalvat(true)

      // Dacă recepția vine dintr-o comandă furnizor și am un packing list uploadat,
      // îl atașăm și pe comandă (câmp comenzi_furnizor.packing_list_path). Eroarea nu anulează recepția, dar se VEDE (review 26.12).
      let notaPl = ''
      if (comandaFurnizorId && mtcPath) {
        // cu rândul întors (0 rânduri = comanda nu mai există → tot „nu s-a legat”); o excepție aici nu mai raportează recepția ca eșuată (r2, P2)
        try {
          const { data: dPl, error: ePl } = await supabase.from('comenzi_furnizor')
            .update({ packing_list_path: mtcPath, updated_at: new Date().toISOString() })
            .eq('id', comandaFurnizorId).select('id')
          if (ePl) throw ePl
          if (!Array.isArray(dPl) || dPl.length !== 1) throw new Error('comanda nu a fost găsită')
        } catch (ePl) { console.error('packing_list_path update:', ePl); notaPl = ` ATENȚIE: packing list-ul NU s-a putut lega de comandă (${ePl?.message || 'eroare'}) — leagă-l din comandă.` }
      }

      onSuccess?.(rows.length)
      // închis / demontat cât aștepta răspunsul: părintele a fost anunțat (reîncarcă), dar nimic pe ecran și niciun temporizator
      if (!deschis.current) return
      flash(notaPl ? 'err' : 'ok', `${rows.length} bucăți recepționate (stare „sosit"). Urmează PV recepție cantitativă/calitativă (MP).${notaPl}`)
      inchidereAmanata.current = setTimeout(() => onClose?.(), notaPl ? 4000 : 900)
    } catch (e) {
      console.error(e)
      flash('err', 'Salvare eșuată: ' + (e?.message || 'eroare necunoscută'))
    } finally {
      inZbor.current = false
      setSaving(false)
    }
  }

  if (!open) return null

  const totalBuc = linii.reduce((s, l) => s + (nr(l.cantitate) || 0), 0)
  const provColor = PROV_META[head.provenienta]?.color || G.muted

  return (
    <div onClick={onClose} style={{
      position:'fixed', inset:0, background:'rgba(1,4,9,0.78)', zIndex:1000,
      display:'flex', alignItems:'flex-start', justifyContent:'center', padding:'24px 14px', overflowY:'auto',
      fontFamily:"'Syne','Barlow',sans-serif",
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background:G.bg, border:`1px solid ${G.border2}`, borderRadius:16, width:'100%', maxWidth:1080,
        color:G.text, boxShadow:'0 24px 80px rgba(0,0,0,0.6)',
      }}>
        {/* Header */}
        <div style={{ display:'flex', alignItems:'center', gap:12, padding:'16px 20px', borderBottom:`1px solid ${G.border}` }}>
          <div style={{ width:40, height:40, borderRadius:11, background:G.magazie+'22', display:'flex', alignItems:'center', justifyContent:'center', fontSize:21 }}>🔍</div>
          <div style={{ flex:1 }}>
            <div style={{ fontSize:18, fontWeight:800 }}>Recepție materiale pe bucată</div>
            <div style={{ fontSize:12, color:G.muted }}>
              packing list → stoc trasabil (serie + sarjă) · stare inițială „sosit"
              {comandaFurnizorId ? ` · legat de comanda #${comandaFurnizorId}` : ''}
            </div>
          </div>
          <button onClick={onClose} style={{ ...S.btnS, padding:'7px 12px' }}>✕</button>
        </div>

        {loading ? (
          <div style={{ padding:40, textAlign:'center', color:G.muted }}>Se încarcă…</div>
        ) : (
          <div style={{ padding:20 }}>
            {/* Proveniență */}
            <div style={{ marginBottom:16 }}>
              <span style={S.label}>Proveniență materiale</span>
              <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
                {Object.entries(PROV_META).map(([k, m]) => {
                  const active = head.provenienta === k
                  return (
                    <button key={k} onClick={() => setH('provenienta', k)} style={{
                      flex:'1 1 240px', textAlign:'left', cursor:'pointer', borderRadius:10, padding:'10px 14px',
                      background: active ? m.color+'1A' : G.surface,
                      border:`1.5px solid ${active ? m.color : G.border2}`,
                      color: active ? m.color : G.text,
                    }}>
                      <div style={{ fontSize:13.5, fontWeight:800 }}>{active ? '●' : '○'} {m.label}</div>
                      <div style={{ fontSize:11.5, color:G.muted, marginTop:2 }}>{m.sub}</div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Header recepție */}
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(180px, 1fr))', gap:12, marginBottom:16 }}>
              <div>
                <span style={S.label}>Proiect *</span>
                <select style={S.input} value={pid} disabled={!!proiectId} onChange={e => setPid(e.target.value)}>
                  <option value="">— alege proiect —</option>
                  {proiecte.map(p => <option key={p.id} value={p.id}>{p.cod_intern ? p.cod_intern + ' · ' : ''}{p.nume}</option>)}
                </select>
              </div>
              <div>
                <span style={S.label}>Locație stoc</span>
                <select style={S.input} value={head.locatie_tip} onChange={e => setH('locatie_tip', e.target.value)}>
                  <option value="sediu">🏢 Sediu (Ploiești)</option>
                  <option value="proiect">📍 Pe proiect/șantier</option>
                </select>
              </div>
              <div>
                <span style={S.label}>Furnizor</span>
                <input style={S.input} value={head.furnizor} onChange={e => setH('furnizor', e.target.value)} placeholder="Sintax / IZOCOND / Hatboru…" />
              </div>
              <div>
                <span style={S.label}>Producător (din MTC)</span>
                <input style={S.input} value={head.producator} onChange={e => setH('producator', e.target.value)} placeholder="Cangzhou / Hatboru…" />
              </div>
              <div>
                <span style={S.label}>Nr. document</span>
                <input style={S.input} value={head.nr_document} onChange={e => setH('nr_document', e.target.value)} placeholder="nr packing list / aviz" />
              </div>
              <div>
                <span style={S.label}>Data recepție</span>
                <input type="date" style={S.input} value={head.data_receptie} onChange={e => setH('data_receptie', e.target.value)} />
              </div>
              <div>
                <span style={S.label}>Izolație</span>
                <select style={S.input} value={head.izolatie} onChange={e => setH('izolatie', e.target.value)}>
                  {IZOLATIE_OPT.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div>
                <span style={S.label}>Tip document sursă</span>
                <select style={S.input} value={head.sursa_receptie} disabled={head.fara_packing_list} onChange={e => setH('sursa_receptie', e.target.value)}>
                  {SURSA_OPT.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div>
                <span style={S.label}>Standard / grad oțel comun</span>
                <input style={S.input} value={head.standard} onChange={e => setH('standard', e.target.value)} placeholder="EN ISO 3183 L360…" />
              </div>
            </div>

            {/* Acțiuni sursă bucăți */}
            <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center', marginBottom:14,
              padding:'12px 14px', background:G.surface, border:`1px solid ${G.border}`, borderRadius:10 }}>
              <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" style={{ display:'none' }}
                onChange={e => handleOcr(e.target.files?.[0])} />
              <button onClick={handleFilePick} disabled={ocrBusy || !pid} style={{
                ...S.btnP, background: ocrBusy ? G.dim : G.cyan, color:'#04181C',
                opacity: (!pid) ? 0.55 : 1, cursor: (ocrBusy || !pid) ? 'not-allowed' : 'pointer',
              }}>{ocrBusy ? '⏳ Citesc documentul…' : '📷 OCR packing list (Haiku)'}</button>
              <button onClick={addLinie} style={S.btnS}>＋ Adaugă bucată manual</button>
              <button onClick={handleFaraPackingList} style={{ ...S.btnS, color:G.yellow, borderColor:G.yellow+'66' }}>📋 Fără packing list</button>
              <div style={{ flex:1 }} />
              {ocrInfo && <span style={{ fontSize:12, color:G.muted }}>OCR: {ocrInfo.count} linii · încredere {ocrInfo.confidence ?? '—'}%</span>}
              {head.fara_packing_list && <span style={{ fontSize:12, color:G.yellow, fontWeight:700 }}>⚠ fără document (completabil ulterior)</span>}
            </div>

            {/* Listă bucăți */}
            {linii.length === 0 ? (
              <div style={{ padding:'28px 16px', textAlign:'center', color:G.muted, border:`1px dashed ${G.border2}`, borderRadius:10 }}>
                Nicio bucată încă. Folosește <b style={{ color:G.cyan }}>OCR</b>, <b>Adaugă manual</b> sau <b style={{ color:G.yellow }}>Fără packing list</b>.
              </div>
            ) : (
              <div style={{ border:`1px solid ${G.border}`, borderRadius:10, overflow:'hidden' }}>
                <div style={{ display:'grid', gridTemplateColumns:'1.6fr 1.2fr 1fr 1fr 0.8fr 0.7fr 0.7fr 0.6fr 32px',
                  gap:6, padding:'8px 10px', background:G.surface, fontSize:10.5, fontWeight:800, color:G.muted, textTransform:'uppercase', letterSpacing:0.3 }}>
                  <div>Tip material *</div><div>Serie</div><div>Sarjă/Heat</div><div>Dimensiune</div>
                  <div>Lung. (m)</div><div>Unghi °</div><div>Grad oțel</div><div>Cant. *</div><div></div>
                </div>
                <div style={{ maxHeight:320, overflowY:'auto' }}>
                  {linii.map(l => {
                    const tip = tipuriMap[l.tip_material_id]
                    const showLung = areLungime(tip)
                    const showUnghi = areUnghi(tip)
                    const unghiRamas = !!tip && unghiDeRezolvat(l, tip)   // unghi din document pe un tip fără unghi: editabil, marcat, de rezolvat
                    return (
                      <div key={l._k} style={{ display:'grid', gridTemplateColumns:'1.6fr 1.2fr 1fr 1fr 0.8fr 0.7fr 0.7fr 0.6fr 32px',
                        gap:6, padding:'6px 10px', borderTop:`1px solid ${G.border}`, alignItems:'center' }}>
                        <select style={{ ...S.input, padding:'6px 8px', fontSize:12.5, borderColor: l.tip_material_id ? G.border2 : G.red }}
                          value={l.tip_material_id || ''} onChange={e => updLinie(l._k, 'tip_material_id', e.target.value ? Number(e.target.value) : null)}>
                          <option value="">— tip —</option>
                          {tipuri.map(t => <option key={t.id} value={t.id}>{t.nume}</option>)}
                        </select>
                        <input style={{ ...S.input, padding:'6px 8px', fontSize:12.5 }} value={l.serie} onChange={e => updLinie(l._k, 'serie', e.target.value)} placeholder="serie" />
                        <input style={{ ...S.input, padding:'6px 8px', fontSize:12.5 }} value={l.sarja} onChange={e => updLinie(l._k, 'sarja', e.target.value)} placeholder="heat" />
                        <input style={{ ...S.input, padding:'6px 8px', fontSize:12.5 }} value={l.dimensiune} onChange={e => updLinie(l._k, 'dimensiune', e.target.value)} placeholder="508x8.0" />
                        <input style={{ ...S.input, padding:'6px 8px', fontSize:12.5, opacity: showLung ? 1 : 0.4 }} value={l.lungime_m} disabled={!showLung} onChange={e => updLinie(l._k, 'lungime_m', e.target.value)} placeholder={showLung ? 'm' : '—'} />
                        <input style={{ ...S.input, padding:'6px 8px', fontSize:12.5, opacity: (showUnghi || unghiRamas) ? 1 : 0.4, borderColor: unghiRamas ? G.red : G.border2 }}
                          value={l.unghi_curba} disabled={!showUnghi && !unghiRamas} onChange={e => updLinie(l._k, 'unghi_curba', e.target.value)} placeholder={showUnghi ? '45' : '—'}
                          title={unghiRamas ? 'Unghi citit din packing list pe un tip fără unghi: alege tipul „curbă” sau șterge unghiul' : undefined} />
                        <input style={{ ...S.input, padding:'6px 8px', fontSize:12.5 }} value={l.grad_otel} onChange={e => updLinie(l._k, 'grad_otel', e.target.value)} placeholder="L360" />
                        <input style={{ ...S.input, padding:'6px 8px', fontSize:12.5 }} value={l.cantitate} onChange={e => updLinie(l._k, 'cantitate', e.target.value)} />
                        <button onClick={() => delLinie(l._k)} title="Șterge rând" style={{ background:'transparent', border:'none', color:G.red, cursor:'pointer', fontSize:16 }}>🗑</button>
                        {l.observatii && <div style={{ gridColumn:'1 / -1', fontSize:11.5, color:G.yellow }}>⚠ {l.observatii}</div>}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Footer */}
            <div style={{ display:'flex', alignItems:'center', gap:12, marginTop:18, flexWrap:'wrap' }}>
              <div style={{ fontSize:13, color:G.muted }}>
                <b style={{ color:provColor }}>{linii.length}</b> rânduri · <b style={{ color:G.text }}>{totalBuc}</b> bucăți total
              </div>
              <div style={{ flex:1 }} />
              <button onClick={onClose} style={S.btnS}>Anulează</button>
              <button onClick={handleSave} disabled={saving || salvat || linii.length === 0} style={{
                ...S.btnP, background: head.provenienta === 'beneficiar' ? G.blue : G.green,
                color: head.provenienta === 'beneficiar' ? '#04121F' : '#06210F',
                opacity: (saving || salvat || linii.length === 0) ? 0.55 : 1,
                cursor: (saving || salvat || linii.length === 0) ? 'not-allowed' : 'pointer',
              }}>{saving ? 'Se salvează…' : salvat ? '✓ Salvat' : `✓ Recepționează ${linii.length} rânduri`}</button>
            </div>

            {toast && (
              <div style={{
                marginTop:14, padding:'10px 14px', borderRadius:9, fontSize:13, fontWeight:600,
                background: toast.kind === 'ok' ? G.green+'1A' : G.red+'1A',
                border:`1px solid ${toast.kind === 'ok' ? G.green : G.red}`,
                color: toast.kind === 'ok' ? G.green : G.red,
              }}>{toast.msg}</div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
