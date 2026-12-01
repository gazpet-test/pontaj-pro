// CtcScheletCarte.jsx — CTC · „🧱 Schelet carte” (S0a, migrarea 20270121a; contractul: docs/ctc/S0_SCHELET_CARTE.md).
// Pe o carte: profilul cărții (citire), configurația pe proiect (versiune nouă cu motiv), unitățile (adăugare / retragere cu motiv),
// PCCVI-ul structurat (rânduri + confirmarea listei), starea din v_ctc_carte_schelet. Registrul comun vine cu S0b (fila e doar anunțată).
// Toate scrierile trec prin RPC-urile serverului (dreptul, listele enumerate și regulile se verifică în BD; aici doar validare de confort).
// Fără migrare aplicată ecranul arată „încă neactiv” și nu scrie nimic. L24: tokenuri de generație pe încărcare, invalidate la ieșire.
// Dreptul scheletului = modulul ctc (nu steagul vechi can_access_ctc): cartea vizibilă fără rând în v_ctc_carte_schelet = „fără drept”, explicit.
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { G, inputSt, btn, btnMic, Modal, Camp, fmtData, useToast } from './ctcUi.jsx'
import {
  generatii, clasificaEroare, mesajRefuz, optiuniValide, configImplicita, configDinRand, valideazaSetari, configIdentica, numarNecunoscute,
  grupeazaPozitii, rezumatPozitii, descriereObligativitate, localizareText, pregatesteUnitate, ordoneazaUnitati, pregatestePccvi, ordoneazaPccvi,
  poateConfirmaPccvi, stareaPccvi, eticheta, ETICHETE_SETARI, ETICHETE_TIPURI_DOC, ETICHETE_TIP, ETICHETE_ORDONARE, TIPURI_CU_KM,
} from './ctcSchelet.js'

const th = { textAlign: 'left', padding: '6px 8px', fontSize: 11, color: G.muted, fontWeight: 700, borderBottom: `1px solid ${G.border}`, whiteSpace: 'nowrap' }
const td = { padding: '6px 8px', fontSize: 12, borderBottom: `1px solid ${G.border}`, verticalAlign: 'top' }
const culoare = (c) => ({ green: G.green, red: G.red, yellow: G.yellow, orange: G.orange }[c] || G.muted)
const Chip = ({ text, c }) => <span style={{ background: culoare(c) + '22', color: culoare(c), border: `1px solid ${culoare(c)}55`, borderRadius: 12, padding: '2px 10px', fontSize: 11, fontWeight: 700 }}>{text}</span>
const sel = (s) => ({ ...inputSt, padding: '6px 8px' })

// ── încărcarea tuturor datelor unei cărți (citiri prin RLS + RPC-ul listelor) ──
async function incarcaSchelet(sb, carteId) {
  const [opt, view, prof, vers, poz, cfg, uni, pcc, cart] = await Promise.all([
    sb.rpc('fn_ctc_config_optiuni'),
    sb.from('v_ctc_carte_schelet').select('*').eq('carte_id', carteId).maybeSingle(),
    sb.from('ctc_profiluri').select('*').order('cod'),
    sb.from('ctc_profil_versiuni').select('*').order('profil_id').order('versiune'),
    sb.from('ctc_profil_pozitii').select('*').order('ordine'),
    sb.from('ctc_carte_configuratii').select('*').eq('carte_id', carteId).order('versiune', { ascending: false }),
    sb.from('ctc_carte_unitati').select('*').eq('carte_id', carteId).order('ordine').order('id'),
    sb.from('ctc_pccvi_randuri').select('*').eq('carte_id', carteId).order('id'),
    sb.from('ctc_carti').select('id, proiect_id, denumire_obiectiv, beneficiar_nume').eq('id', carteId).maybeSingle(),
  ])
  const err = [opt, view, prof, vers, poz, cfg, uni, pcc, cart].find(r => r.error)?.error
  if (err) throw err
  if (!optiuniValide(opt.data)) throw new Error('listele de valori din baza de date nu au forma așteptată')
  let tronsoane = []
  if (cart.data?.proiect_id) {
    const t = await sb.from('executie_tronsoane').select('id, cod, km_start_m, km_end_m').eq('proiect_id', cart.data.proiect_id).order('cod')
    if (!t.error) tronsoane = t.data || []
  }
  return { optiuni: opt.data, view: view.data, profiluri: prof.data || [], versiuni: vers.data || [], pozitii: poz.data || [], configuratii: cfg.data || [],
    unitati: uni.data || [], pccvi: pcc.data || [], carte: cart.data, tronsoane }
}

function ConfigModal({ carte, optiuni, profiluri, versiuni, activa, onClose, onSalvat, showToast }) {
  const versiuniActive = versiuni.filter(v => v.stare === 'activa' && profiluri.find(p => p.id === v.profil_id)?.activ)
  const profilCod = (vid) => profiluri.find(p => p.id === versiuni.find(v => v.id === vid)?.profil_id)?.cod
  const [profilVersiuneId, setPV] = useState(activa?.profil_versiune_id ?? versiuniActive[0]?.id ?? '')
  const [setari, setSetari] = useState(() => (activa ? configDinRand(activa, optiuni) : configImplicita(optiuni, profilCod(versiuniActive[0]?.id))))
  const [motiv, setMotiv] = useState('')
  const [busy, setBusy] = useState(false)
  const probleme = useMemo(() => valideazaSetari(setari, optiuni), [setari, optiuni])
  const identica = useMemo(() => configIdentica(setari, profilVersiuneId, activa), [setari, profilVersiuneId, activa])
  const set = (k, v) => setSetari(s => ({ ...s, [k]: v }))
  const setNr = (t, v) => setSetari(s => ({ ...s, numerotare: { ...s.numerotare, [t]: v } }))
  const comutaVolum = (v) => setSetari(s => ({ ...s, volume: s.volume.includes(v) ? s.volume.filter(x => x !== v) : [...optiuni.volume.filter(x => s.volume.includes(x) || x === v)] }))
  const salveaza = async () => {
    if (probleme.length) { showToast(probleme[0], 'error'); return }
    if (!motiv.trim()) { showToast('Motivul schimbării e obligatoriu (configurarea inițială se scrie și ea).', 'error'); return }
    setBusy(true)
    try {
      const { error } = await supabase.rpc('fn_ctc_config_noua', { p_carte: carte.id, p_profil_versiune_id: Number(profilVersiuneId), p_setari: setari, p_motiv: motiv.trim() })
      if (error) throw error
      showToast('✓ Configurația cărții a primit o versiune nouă.')
      onSalvat()
    } catch (e) { showToast(mesajRefuz(e), 'error') } finally { setBusy(false) }
  }
  return (
    <Modal titlu={activa ? `⚙️ Configurație nouă (după versiunea ${activa.versiune})` : '⚙️ Configurarea cărții'} onClose={onClose} latime={820}>
      <div style={{ fontSize: 12, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
        Toate valorile sunt din liste închise. <b>Necunoscut</b> nu înseamnă „nu se aplică”: piesele care depind de setare rămân „necunoscut” până se alege o valoare.
        O schimbare = versiune nouă cu motiv; versiunea veche rămâne în istoric. Documentele deja emise nu se schimbă.
      </div>
      <Camp label="Profilul cărții (beneficiar) și versiunea lui">
        <select value={profilVersiuneId} onChange={e => { setPV(Number(e.target.value)); if (!activa) setSetari(configImplicita(optiuni, profilCod(Number(e.target.value)))) }} style={inputSt}>
          {!versiuniActive.length && <option value="">— niciun profil activ —</option>}
          {versiuniActive.map(v => { const p = profiluri.find(x => x.id === v.profil_id); return <option key={v.id} value={v.id}>{p?.denumire || p?.cod} — v{v.versiune}</option> })}
        </select>
      </Camp>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 14px' }}>
        {Object.entries(optiuni.setari).map(([k, lista]) => (
          <Camp key={k} label={ETICHETE_SETARI[k] || k}>
            <select value={setari[k] ?? ''} onChange={e => set(k, e.target.value)} style={sel()}>
              {lista.map(v => <option key={v} value={v}>{eticheta(v)}</option>)}
            </select>
          </Camp>
        ))}
      </div>
      <Camp label="Numerotarea documentelor emise (politica pe tip de document, D2 / S0-1 / S0-2)">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 14px' }}>
          {optiuni.numerotare.tipuri.map(t => (
            <label key={t} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
              <span style={{ minWidth: 120, color: G.muted }}>{ETICHETE_TIPURI_DOC[t] || t}</span>
              <select value={setari.numerotare?.[t] ?? ''} onChange={e => setNr(t, e.target.value)} style={sel()}>
                {optiuni.numerotare.politici.map(v => <option key={v} value={v}>{eticheta(v)}</option>)}
              </select>
            </label>
          ))}
        </div>
      </Camp>
      <Camp label="Volumele cărții (Conducta mereu; celelalte după contract)">
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          {optiuni.volume.map(v => (
            <label key={v} style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={setari.volume.includes(v)} disabled={v === 'conducta'} onChange={() => comutaVolum(v)} /> {eticheta(v)}
            </label>
          ))}
        </div>
      </Camp>
      <Camp label="Motivul schimbării *" hint="ex. „configurare inițială din contract”, „probele grupate, cerința beneficiarului”">
        <input value={motiv} onChange={e => setMotiv(e.target.value)} style={inputSt} maxLength={500} />
      </Camp>
      <div style={{ fontSize: 12, color: identica ? G.orange : G.muted, marginBottom: 10 }}>
        {identica ? '⚠ Configurația e identică cu versiunea activă: serverul nu va crea o versiune nouă.' : `Setări necunoscute: ${numarNecunoscute(setari)}`}
        {probleme.length ? <div style={{ color: G.red }}>{probleme.join(' · ')}</div> : null}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={onClose} style={btn(G.muted)}>Anulează</button>
        <button onClick={salveaza} disabled={busy || identica || !!probleme.length || !versiuniActive.length} style={btn(G.ctc, true)}>{busy ? 'Se salvează…' : 'Salvează versiunea'}</button>
      </div>
    </Modal>
  )
}

function UnitateModal({ carte, optiuni, activa, tronsoane, onClose, onSalvat, showToast }) {
  const [f, setF] = useState({ carte_id: carte.id, tip: 'tronson', cod: '', denumire: '', volum: activa.volume[0] || 'conducta', localizare: 'interval_km', km_start: '', km_end: '', segmente_text: '', tronson_id: '', pozitie_in_carte: 'normala' })
  const [busy, setBusy] = useState(false)
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))
  const alegeTronson = (id) => {
    const t = tronsoane.find(x => String(x.id) === String(id))
    setF(p => ({ ...p, tronson_id: id, cod: p.cod || t?.cod || '', denumire: p.denumire || (t ? 'Tronsonul ' + t.cod : ''),
      km_start: p.km_start || (Number.isInteger(t?.km_start_m) ? String(t.km_start_m) : ''), km_end: p.km_end || (Number.isInteger(t?.km_end_m) ? String(t.km_end_m) : '') }))
  }
  const salveaza = async () => {
    const r = pregatesteUnitate(f, { volumeConfig: activa.volume, optiuni })
    if (r.erori) { showToast(r.erori[0], 'error'); return }
    setBusy(true)
    try {
      const { error } = await supabase.rpc('fn_ctc_unitate_adauga', r.args)
      if (error) throw error
      showToast('✓ Unitate adăugată.')
      onSalvat()
    } catch (e) { showToast(mesajRefuz(e), 'error') } finally { setBusy(false) }
  }
  return (
    <Modal titlu="➕ Unitate a cărții" onClose={onClose} latime={640}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 14px' }}>
        <Camp label="Tip">
          <select value={f.tip} onChange={e => { const tip = e.target.value; setF(p => ({ ...p, tip, localizare: TIPURI_CU_KM.includes(tip) && p.localizare === 'fara_km' ? 'interval_km' : p.localizare })) }} style={inputSt}>
            {optiuni.unitati.tipuri.map(t => <option key={t} value={t}>{eticheta(t)}</option>)}
          </select>
        </Camp>
        <Camp label="Volum (din configurația activă)">
          <select value={f.volum} onChange={e => set('volum', e.target.value)} style={inputSt}>
            {activa.volume.map(v => <option key={v} value={v}>{eticheta(v)}</option>)}
          </select>
        </Camp>
        <Camp label="Cod (eticheta scurtă) *" hint="ex. T3, Mal drept, F6 — unic între unitățile active"><input value={f.cod} onChange={e => set('cod', e.target.value)} style={inputSt} maxLength={40} /></Camp>
        <Camp label="Denumire *"><input value={f.denumire} onChange={e => set('denumire', e.target.value)} style={inputSt} maxLength={200} /></Camp>
        <Camp label="Localizare">
          <select value={f.localizare} onChange={e => set('localizare', e.target.value)} style={inputSt}>
            {optiuni.unitati.localizari.map(l => <option key={l} value={l} disabled={l === 'fara_km' && TIPURI_CU_KM.includes(f.tip)}>{eticheta(l)}</option>)}
          </select>
        </Camp>
        <Camp label="Poziția în carte">
          <select value={f.pozitie_in_carte} onChange={e => set('pozitie_in_carte', e.target.value)} style={inputSt}>
            {optiuni.unitati.pozitii.map(p => <option key={p} value={p}>{eticheta(p)}</option>)}
          </select>
        </Camp>
        {f.localizare === 'interval_km' && <>
          <Camp label="Km de la" hint="12+500 sau 12500 (metri)"><input value={f.km_start} onChange={e => set('km_start', e.target.value)} style={inputSt} /></Camp>
          <Camp label="Km până la"><input value={f.km_end} onChange={e => set('km_end', e.target.value)} style={inputSt} /></Camp>
        </>}
        {f.localizare === 'segmente_km' && (
          <div style={{ gridColumn: '1 / -1' }}>
            <Camp label="Segmente de km" hint="în ordine, fără suprapuneri: 0+000-0+500; 0+500-0+900"><input value={f.segmente_text} onChange={e => set('segmente_text', e.target.value)} style={inputSt} /></Camp>
          </div>
        )}
        <div style={{ gridColumn: '1 / -1' }}>
          <Camp label="Tronsonul din Execuție (opțional)" hint={carte.proiect_id ? 'Doar tronsoanele proiectului cărții; completează codul și km-ii dacă sunt goi.' : 'Cartea nu are proiect în Execuție: fără legătură.'}>
            <select value={f.tronson_id} onChange={e => alegeTronson(e.target.value)} style={inputSt} disabled={!carte.proiect_id}>
              <option value="">— fără legătură —</option>
              {tronsoane.map(t => <option key={t.id} value={t.id}>{t.cod}{Number.isInteger(t.km_start_m) && Number.isInteger(t.km_end_m) ? ` (${localizareText({ localizare: 'interval_km', km_start_m: t.km_start_m, km_end_m: t.km_end_m })})` : ''}</option>)}
            </select>
          </Camp>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={onClose} style={btn(G.muted)}>Anulează</button>
        <button onClick={salveaza} disabled={busy} style={btn(G.ctc, true)}>{busy ? 'Se salvează…' : 'Adaugă'}</button>
      </div>
    </Modal>
  )
}

function MotivModal({ titlu, text, onClose, onConfirma }) {
  const [motiv, setMotiv] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Modal titlu={titlu} onClose={onClose} latime={520}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10 }}>{text}</div>
      <Camp label="Motiv *"><input value={motiv} onChange={e => setMotiv(e.target.value)} style={inputSt} maxLength={500} autoFocus /></Camp>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={onClose} style={btn(G.muted)}>Anulează</button>
        <button onClick={async () => { if (!motiv.trim()) return; setBusy(true); try { await onConfirma(motiv.trim()) } finally { setBusy(false) } }} disabled={busy || !motiv.trim()} style={btn(G.red, true)}>{busy ? '…' : 'Confirmă'}</button>
      </div>
    </Modal>
  )
}

function PccviModal({ carte, optiuni, tipuri, rand, onClose, onSalvat, showToast }) {
  const [f, setF] = useState({ carte_id: carte.id, identificator: rand?.identificator || '', tip_cerinta: rand?.tip_cerinta || tipuri[0] || '', descriere: rand?.descriere || '',
    faza_determinanta: !!rand?.faza_determinanta, piesa_ceruta: rand?.piesa_ceruta || '', stare: rand?.stare || 'extras' })
  const [busy, setBusy] = useState(false)
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))
  const salveaza = async () => {
    const r = pregatestePccvi(f, optiuni)
    if (r.erori) { showToast(r.erori[0], 'error'); return }
    setBusy(true)
    try {
      const { error } = await supabase.rpc('fn_ctc_pccvi_rand_salveaza', r.args)
      if (error) throw error
      showToast('✓ Rând PCCVI salvat.')
      onSalvat()
    } catch (e) { showToast(mesajRefuz(e), 'error') } finally { setBusy(false) }
  }
  return (
    <Modal titlu={rand ? `✏️ Rând PCCVI ${rand.identificator}` : '➕ Rând PCCVI'} onClose={onClose} latime={640}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 14px' }}>
        <Camp label="Identificator (nr. crt. din PT) *"><input value={f.identificator} onChange={e => set('identificator', e.target.value)} style={inputSt} maxLength={30} disabled={!!rand} /></Camp>
        <Camp label="Tipul cerinței">
          <select value={f.tip_cerinta} onChange={e => set('tip_cerinta', e.target.value)} style={inputSt}>{tipuri.map(t => <option key={t} value={t}>{t}</option>)}</select>
        </Camp>
      </div>
      <Camp label="Descriere *"><textarea value={f.descriere} onChange={e => set('descriere', e.target.value)} rows={3} style={{ ...inputSt, resize: 'vertical' }} maxLength={2000} /></Camp>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 14px' }}>
        <Camp label="Piesa cerută (opțional)"><input value={f.piesa_ceruta} onChange={e => set('piesa_ceruta', e.target.value)} style={inputSt} maxLength={300} /></Camp>
        <Camp label="Stare">
          <select value={f.stare} onChange={e => set('stare', e.target.value)} style={inputSt}>{optiuni.pccvi_stari.map(s => <option key={s} value={s}>{eticheta(s)}</option>)}</select>
        </Camp>
      </div>
      <label style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center', marginBottom: 14 }}>
        <input type="checkbox" checked={f.faza_determinanta} onChange={e => set('faza_determinanta', e.target.checked)} /> fază determinantă
      </label>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={onClose} style={btn(G.muted)}>Anulează</button>
        <button onClick={salveaza} disabled={busy} style={btn(G.ctc, true)}>{busy ? 'Se salvează…' : 'Salvează'}</button>
      </div>
    </Modal>
  )
}

export default function CtcScheletCarte() {
  const { showToast, ToastEl } = useToast()
  const [carti, setCarti] = useState([])
  const [carteId, setCarteId] = useState(() => { try { return Number(localStorage.getItem('ctc_schelet_carte')) || null } catch (_) { return null } })
  const [date, setDate] = useState(null)
  const [stareInc, setStareInc] = useState('incarc')   // incarc | gata | fara_drept | neactivat | eroare | fara_carte
  const [mesaj, setMesaj] = useState('')
  const [sectiune, setSectiune] = useState('configuratie')
  const [modal, setModal] = useState(null)
  const [reload, setReload] = useState(0)
  const gen = useRef(null)
  if (!gen.current) gen.current = generatii()
  useEffect(() => { try { if (carteId) localStorage.setItem('ctc_schelet_carte', String(carteId)) } catch (_) { /* fără storage */ } }, [carteId])

  useEffect(() => {
    const g = gen.current, t = g.nou()
    setStareInc('incarc'); setMesaj('')
    ;(async () => {
      const rc = await supabase.from('ctc_carti').select('id, denumire_obiectiv, beneficiar_nume, proiect_id, status').order('updated_at', { ascending: false })
      if (!g.eCurent(t)) return
      if (rc.error) { const c = clasificaEroare(rc.error); setStareInc(c.tip); setMesaj(c.mesaj); return }
      const lista = rc.data || []
      setCarti(lista)
      const ales = lista.find(c => c.id === carteId)?.id ?? lista[0]?.id ?? null
      if (ales !== carteId) { setCarteId(ales); return }
      if (!ales) { setStareInc('fara_carte'); return }
      try {
        const d = await incarcaSchelet(supabase, ales)
        if (!g.eCurent(t)) return
        // cartea se vede (politicile vechi, steagul can_access_ctc), dar view-ul scheletului dă rânduri doar cu dreptul de modul ctc:
        // fără rând = fără drept pe schelet (nu „fără configurație”)
        if (d.carte && !d.view) { setDate(null); setStareInc('fara_drept'); setMesaj('Contul vede cartea, dar nu are dreptul pe scheletul ei: cere modulul CTC (viewer / editor) în loc de steagul vechi de acces.'); return }
        setDate(d); setStareInc('gata')
      } catch (e) {
        if (!g.eCurent(t)) return
        const c = clasificaEroare(e); setDate(null); setStareInc(c.tip); setMesaj(c.mesaj)
      }
    })()
    return () => { g.invalideaza() }
  }, [carteId, reload])

  const reincarca = () => { setModal(null); setReload(x => x + 1) }
  const activa = useMemo(() => date?.configuratii.find(k => k.stare === 'activa') || null, [date])
  const grupe = useMemo(() => (date ? grupeazaPozitii(date.pozitii.filter(p => !activa || p.profil_versiune_id === activa.profil_versiune_id || !date.pozitii.some(x => x.profil_versiune_id === activa.profil_versiune_id))) : []), [date, activa])
  const rezumat = useMemo(() => rezumatPozitii(grupe.flatMap(g => g.pozitii)), [grupe])
  const unitati = useMemo(() => ordoneazaUnitati(date?.unitati), [date])
  const pccvi = useMemo(() => ordoneazaPccvi(date?.pccvi), [date])
  const tipuriPccvi = useMemo(() => [...new Set((date?.pozitii || []).map(p => p.pccvi_tip_cerinta).filter(Boolean))].sort(), [date])
  const stPccvi = stareaPccvi(date?.view)

  const retrage = async (u, motiv) => {
    try {
      const { error } = await supabase.rpc('fn_ctc_unitate_retrage', { p_unitate: u.id, p_motiv: motiv })
      if (error) throw error
      showToast('✓ Unitate retrasă (rămâne în istoric).')
      reincarca()
    } catch (e) { showToast(mesajRefuz(e), 'error') }
  }
  const confirmaPccvi = async () => {
    try {
      const { error } = await supabase.rpc('fn_ctc_pccvi_confirma', { p_carte: carteId, p_observatii: null })
      if (error) throw error
      showToast('✓ Lista PCCVI confirmată.')
      reincarca()
    } catch (e) { showToast(mesajRefuz(e), 'error') }
  }

  const SECTIUNI = [['configuratie', '⚙️ Configurație'], ['unitati', '📍 Unități'], ['pccvi', '📋 PCCVI'], ['profil', '📐 Profil'], ['registru', '🔢 Registru']]
  return (
    <div style={{ padding: '18px 28px', maxWidth: 1300, margin: '0 auto' }}>
      {ToastEl}
      <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16, marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
          <h3 style={{ margin: 0, color: G.ctc }}>🧱 Scheletul cărții tehnice</h3>
          <span style={{ fontSize: 12, color: G.muted }}>profilul beneficiarului · configurația pe proiect · unitățile cărții · PCCVI</span>
        </div>
        <div style={{ fontSize: 12, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
          Fundația pe care se generează piesele cărții (PVLA, PVV, tabelul de sudură, probele). Valorile sunt din liste închise; ce nu se știe rămâne „necunoscut”
          și blochează închiderea cărții, nu se presupune.
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <select value={carteId ?? ''} onChange={e => setCarteId(Number(e.target.value) || null)} style={{ ...inputSt, width: 420 }}>
            {!carti.length && <option value="">— nicio carte tehnică —</option>}
            {carti.map(c => <option key={c.id} value={c.id}>{c.denumire_obiectiv}{c.beneficiar_nume ? ' · ' + c.beneficiar_nume : ''}</option>)}
          </select>
          {stareInc === 'gata' && date?.view && (
            <>
              <Chip text={activa ? `configurație v${activa.versiune} · ${date.view.profil_denumire || date.view.profil_cod} v${date.view.profil_versiune}` : 'fără configurație'} c={activa ? (date.view.setari_necunoscute ? 'yellow' : 'green') : 'red'} />
              {activa && <Chip text={`${date.view.setari_necunoscute} setări necunoscute`} c={date.view.setari_necunoscute ? 'yellow' : 'green'} />}
              <Chip text={`${date.view.unitati_active} unități active`} c={date.view.unitati_active ? 'green' : 'yellow'} />
              <Chip text={stPccvi.text} c={stPccvi.culoare} />
            </>
          )}
        </div>
      </section>

      {stareInc === 'incarc' && <div style={{ padding: 30, textAlign: 'center', color: G.muted }}>Se încarcă…</div>}
      {stareInc === 'fara_carte' && <div style={{ padding: 30, textAlign: 'center', color: G.muted }}>Nicio carte tehnică: creează una în fila „📑 Cărți tehnice”.</div>}
      {['fara_drept', 'neactivat', 'eroare'].includes(stareInc) && (
        <div style={{ padding: 16, background: G.card2, border: `1px solid ${G.border}`, borderRadius: 10, color: stareInc === 'eroare' ? G.red : G.yellow, fontSize: 13 }}>{mesaj}</div>
      )}

      {stareInc === 'gata' && date && (
        <>
          <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
            {SECTIUNI.map(([k, l]) => (
              <button key={k} onClick={() => setSectiune(k)} style={{ ...btn(sectiune === k ? G.ctc : G.muted, sectiune === k), fontSize: 12 }}>{l}</button>
            ))}
          </div>

          {sectiune === 'configuratie' && (
            <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <h4 style={{ margin: 0 }}>⚙️ Configurația cărții pe proiect</h4>
                <div style={{ flex: 1 }} />
                <button onClick={() => setModal({ tip: 'config' })} style={btn(G.ctc, true)}>{activa ? '✏️ Versiune nouă' : '⚙️ Configurează cartea'}</button>
              </div>
              {!activa && <div style={{ fontSize: 12.5, color: G.yellow, marginBottom: 10 }}>Cartea nu are configurație: profilul, numerotarea și regulile de ordonare sunt necunoscute. Unitățile se adaugă după configurare.</div>}
              {activa && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '4px 18px', fontSize: 12.5, marginBottom: 12 }}>
                  {Object.keys(date.optiuni.setari).map(k => (
                    <div key={k} style={{ display: 'flex', gap: 8, borderBottom: `1px solid ${G.border}`, padding: '4px 0' }}>
                      <span style={{ color: G.muted, minWidth: 220 }}>{ETICHETE_SETARI[k] || k}</span>
                      <span style={{ color: activa[k] === 'necunoscut' ? G.yellow : G.text }}>{eticheta(activa[k])}</span>
                    </div>
                  ))}
                  {date.optiuni.numerotare.tipuri.map(t => (
                    <div key={t} style={{ display: 'flex', gap: 8, borderBottom: `1px solid ${G.border}`, padding: '4px 0' }}>
                      <span style={{ color: G.muted, minWidth: 220 }}>Numerotare {ETICHETE_TIPURI_DOC[t] || t}</span>
                      <span style={{ color: activa.numerotare?.[t] === 'necunoscut' ? G.yellow : G.text }}>{eticheta(activa.numerotare?.[t])}</span>
                    </div>
                  ))}
                  <div style={{ display: 'flex', gap: 8, borderBottom: `1px solid ${G.border}`, padding: '4px 0' }}>
                    <span style={{ color: G.muted, minWidth: 220 }}>Volume</span><span>{(activa.volume || []).map(v => eticheta(v)).join(', ')}</span>
                  </div>
                </div>
              )}
              {date.configuratii.length > 0 && (
                <div>
                  <div style={{ fontSize: 11, color: G.muted, fontWeight: 700, textTransform: 'uppercase', marginBottom: 4 }}>Istoricul versiunilor</div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={th}>v</th><th style={th}>Stare</th><th style={th}>Motiv</th><th style={th}>Creată</th><th style={th}>Înlocuită</th></tr></thead>
                    <tbody>{date.configuratii.map(k => (
                      <tr key={k.id}><td style={td}>{k.versiune}</td><td style={td}><Chip text={k.stare} c={k.stare === 'activa' ? 'green' : 'yellow'} /></td><td style={td}>{k.motiv}</td><td style={td}>{fmtData(k.creat_la)}</td><td style={td}>{k.inlocuita_la ? fmtData(k.inlocuita_la) : '—'}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {sectiune === 'unitati' && (
            <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <h4 style={{ margin: 0 }}>📍 Unitățile cărții</h4>
                <span style={{ fontSize: 12, color: G.muted }}>tronsoane, etape de montaj, subtraversări, robinete, stații, obiecte, porțiuni probate</span>
                <div style={{ flex: 1 }} />
                <button onClick={() => setModal({ tip: 'unitate' })} disabled={!activa} title={activa ? '' : 'Configurează cartea întâi'} style={{ ...btn(G.ctc, true), opacity: activa ? 1 : 0.5 }}>➕ Unitate</button>
              </div>
              {!unitati.length && <div style={{ fontSize: 12.5, color: G.muted }}>Nicio unitate încă.</div>}
              {unitati.length > 0 && (
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>{['Cod', 'Tip', 'Denumire', 'Volum', 'Localizare', 'Tronson Execuție', 'Poziție', 'Stare', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
                  <tbody>{unitati.map(u => {
                    const t = date.tronsoane.find(x => x.id === u.tronson_id)
                    return (
                      <tr key={u.id} style={{ opacity: u.stare === 'retrasa' ? 0.55 : 1 }}>
                        <td style={{ ...td, fontWeight: 700 }}>{u.cod}</td><td style={td}>{eticheta(u.tip)}</td><td style={td}>{u.denumire}</td><td style={td}>{eticheta(u.volum)}</td>
                        <td style={{ ...td, fontFamily: 'monospace' }}>{localizareText(u)}</td>
                        <td style={td}>{u.tronson_id ? (t ? t.cod : <span style={{ color: G.yellow }}>tronson negăsit (#{u.tronson_id})</span>) : '—'}</td>
                        <td style={td}>{u.pozitie_in_carte === 'bloc_final_cuplare' ? <Chip text="bloc final (cuplare)" c="orange" /> : 'normală'}</td>
                        <td style={td}>{u.stare === 'retrasa' ? <span title={u.motiv_retragere}>retrasă · {fmtData(u.retrasa_la)}</span> : <Chip text="activă" c="green" />}</td>
                        <td style={td}>{u.stare === 'activa' && <button onClick={() => setModal({ tip: 'retrage', u })} style={btnMic(G.red)} title="Retrage unitatea (rămâne în istoric)">↩ Retrage</button>}</td>
                      </tr>
                    )
                  })}</tbody>
                </table>
              )}
            </section>
          )}

          {sectiune === 'pccvi' && (
            <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                <h4 style={{ margin: 0 }}>📋 PCCVI structurat</h4>
                <Chip text={stPccvi.text} c={stPccvi.culoare} />
                {date.view?.pccvi_confirmat_la && <span style={{ fontSize: 11.5, color: G.muted }}>confirmat {fmtData(date.view.pccvi_confirmat_la)}</span>}
                <div style={{ flex: 1 }} />
                <button onClick={() => setModal({ tip: 'pccvi' })} style={btn(G.ctc)}>➕ Rând</button>
                <button onClick={confirmaPccvi} disabled={!poateConfirmaPccvi(pccvi) || date.view?.pccvi_stare === 'confirmat'} style={{ ...btn(G.green, true), opacity: poateConfirmaPccvi(pccvi) && date.view?.pccvi_stare !== 'confirmat' ? 1 : 0.5 }}
                  title="Toate rândurile trebuie confirmate sau respinse">✅ Confirmă lista</button>
              </div>
              <div style={{ fontSize: 12, color: G.muted, marginBottom: 10 }}>Rândurile programului de control din PT, cu identificatorul lor. Un rând „extras” e neconfirmat; lista confirmată poartă amprenta rândurilor — orice schimbare ulterioară o arată ca „schimbat”.</div>
              {!pccvi.length && <div style={{ fontSize: 12.5, color: G.muted }}>Niciun rând încă.</div>}
              {pccvi.length > 0 && (
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>{['Nr.', 'Tip cerință', 'Descriere', 'FD', 'Piesa cerută', 'Sursă', 'Stare', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
                  <tbody>{pccvi.map(r => (
                    <tr key={r.id}>
                      <td style={{ ...td, fontWeight: 700 }}>{r.identificator}</td><td style={td}>{r.tip_cerinta}</td><td style={td}>{r.descriere}</td>
                      <td style={td}>{r.faza_determinanta ? 'da' : '—'}</td><td style={td}>{r.piesa_ceruta || '—'}</td><td style={td}>{r.sursa}</td>
                      <td style={td}><Chip text={eticheta(r.stare)} c={r.stare === 'confirmat' ? 'green' : r.stare === 'respins' ? 'red' : 'yellow'} /></td>
                      <td style={td}><button onClick={() => setModal({ tip: 'pccvi', rand: r })} style={btnMic(G.muted)}>✏️</button></td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </section>
          )}

          {sectiune === 'profil' && (
            <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                <h4 style={{ margin: 0 }}>📐 Profilul cărții{activa ? ` — ${date.view?.profil_denumire} v${date.view?.profil_versiune}` : ''}</h4>
                <span style={{ fontSize: 12, color: G.muted }}>{rezumat.total} piese · {rezumat.generate} generate · {rezumat.atasate} atașate · {rezumat.comune} comune · {rezumat.conditionate} condiționate · {rezumat.deConfirmat} de confirmat</span>
              </div>
              <div style={{ fontSize: 12, color: G.muted, marginBottom: 10 }}>Doar citire: lista și ordinea pieselor pe volum și parte, cu obligativitatea, granularitatea, regula de ordonare și semnatarii pe rol. Se schimbă doar prin migrare (versiune nouă de profil).</div>
              {grupe.map(g => (
                <div key={g.volum + g.partea} style={{ marginBottom: 14 }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: G.ctc, marginBottom: 4 }}>{eticheta(g.volum)} · Partea {g.partea}</div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr>{['Ord.', 'Piesa', 'Formular', 'G/A/C', 'Granularitate', 'Obligativitate', 'PCCVI', 'Ordonare', 'Semnatari'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
                    <tbody>{g.pozitii.map(p => (
                      <tr key={p.id} title={p.observatii || ''}>
                        <td style={{ ...td, color: G.dim }}>{p.ordine}</td><td style={td}>{p.denumire}</td><td style={{ ...td, fontFamily: 'monospace' }}>{p.cod_formular || '—'}</td>
                        <td style={td}>{ETICHETE_TIP[p.tip] || p.tip}</td><td style={td}>{p.granularitate}</td>
                        <td style={{ ...td, color: p.obligativitate === 'de_confirmat' ? G.yellow : G.text }}>{descriereObligativitate(p)}</td>
                        <td style={td}>{p.pccvi_tip_cerinta || '—'}</td><td style={td}>{ETICHETE_ORDONARE[p.ordonare] || p.ordonare}</td>
                        <td style={td}>{(p.roluri_semnatari || []).join(', ') || '—'}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              ))}
            </section>
          )}

          {sectiune === 'registru' && (
            <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16, color: G.muted, fontSize: 12.5 }}>
              🔢 Registrul comun al documentelor emise (serii, numere, versiuni, bife pe rol) vine cu felia S0b. Politica de numerotare pe tip de document e deja fixată în configurație.
            </section>
          )}
        </>
      )}

      {modal?.tip === 'config' && date && <ConfigModal carte={date.carte} optiuni={date.optiuni} profiluri={date.profiluri} versiuni={date.versiuni} activa={activa} showToast={showToast} onClose={() => setModal(null)} onSalvat={reincarca} />}
      {modal?.tip === 'unitate' && date && activa && <UnitateModal carte={date.carte} optiuni={date.optiuni} activa={activa} tronsoane={date.tronsoane} showToast={showToast} onClose={() => setModal(null)} onSalvat={reincarca} />}
      {modal?.tip === 'retrage' && <MotivModal titlu={`↩ Retrage unitatea ${modal.u.cod}`} text="Unitatea rămâne în istoric ca retrasă; codul ei se poate refolosi pentru o unitate corectată." onClose={() => setModal(null)} onConfirma={m => retrage(modal.u, m)} />}
      {modal?.tip === 'pccvi' && date && <PccviModal carte={date.carte} optiuni={date.optiuni} tipuri={tipuriPccvi.length ? tipuriPccvi : ['alta']} rand={modal.rand} showToast={showToast} onClose={() => setModal(null)} onSalvat={reincarca} />}
    </div>
  )
}
