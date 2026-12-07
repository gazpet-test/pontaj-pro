// CtcScheletCarte.jsx — CTC · „🧱 Schelet carte” (S0a, migrarea 20270122a; contractul: docs/ctc/S0_SCHELET_CARTE.md).
// Pe o carte: profilul cărții (citire), configurația pe proiect (versiune nouă cu motiv), unitățile (adăugare / retragere cu motiv),
// PCCVI-ul structurat (rânduri + confirmarea listei), starea din v_ctc_carte_schelet. Registrul comun (S0b, 20270123a): fila „🔢 Registru” =
// componenta CtcRegistru.jsx (încărcarea, jetoanele și intențiile ei proprii; fără migrare arată „încă neactiv”).
// Toate scrierile trec prin RPC-urile serverului (dreptul, listele enumerate și regulile se verifică în BD; aici doar validare de confort).
// Fără migrare aplicată ecranul arată „încă neactiv” și nu scrie nimic.
// Dreptul scheletului = modulul ctc (nu steagul vechi can_access_ctc): cartea vizibilă fără rând în v_ctc_carte_schelet = „fără drept”, explicit.
// L23: toate listele se citesc keyset pe id până la pagina goală (paginareKeyset), nu cu .limit(1000) tăcut; pozițiile doar pentru versiunea
//   de profil relevantă.
// Starea ecranului (cartea, datele, modalul + SESIUNEA lui, DRAFTURILE formularelor, reconcilierea) stă în controlerul FĂRĂ React
//   ctcScheletControler.js (testat cu vitest pe tranzițiile L24 / L05); componenta doar îi redă fotografia și îi trimite acțiunile:
//   L24: un răspuns întârziat pentru altă carte sau pentru un modal închis / înlocuit nu atinge formularul deschis acum (datele se recitesc).
//   L05: refuzul determinist (42501 / 22023) se afișează; 23505 / 23514 și rezultatul necunoscut (rețea / 5xx) RECITESC starea cu draftul
//   păstrat; dacă recitirea pică, draftul și datele vechi rămân, cu „Reîncearcă recitirea” — „recitit” se spune doar după o citire reușită.
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { paginareKeyset } from '../hrDeciziiUtil.js'
import { G, inputSt, btn, btnMic, Modal, Camp, fmtData, useToast } from './ctcUi.jsx'
import {
  optiuniValide, configDinImplicite, impliciteProfil, configDinRand, valideazaSetari, configIdentica, numarNecunoscute,
  grupeazaPozitii, rezumatPozitii, descriereObligativitate, localizareText, pregatesteUnitate, ordoneazaUnitati, pregatestePccvi, ordoneazaPccvi,
  poateConfirmaPccvi, pregatesteConfirmareToate, confirmaPccviInLot, PCCVI_CAMPURI_VAZUTE, stareaPccvi, eticheta, ETICHETE_SETARI, ETICHETE_TIPURI_DOC, ETICHETE_TIP, ETICHETE_ORDONARE, TIPURI_CU_KM, cartiCitibile,
} from './ctcSchelet.js'
import { creeazaControlerSchelet } from './ctcScheletControler.js'
import CtcRegistru from './CtcRegistru.jsx'

const th = { textAlign: 'left', padding: '6px 8px', fontSize: 11, color: G.muted, fontWeight: 700, borderBottom: `1px solid ${G.border}`, whiteSpace: 'nowrap' }
const td = { padding: '6px 8px', fontSize: 12, borderBottom: `1px solid ${G.border}`, verticalAlign: 'top' }
const culoare = (c) => ({ green: G.green, red: G.red, yellow: G.yellow, orange: G.orange }[c] || G.muted)
const Chip = ({ text, c }) => <span style={{ background: culoare(c) + '22', color: culoare(c), border: `1px solid ${culoare(c)}55`, borderRadius: 12, padding: '2px 10px', fontSize: 11, fontWeight: 700 }}>{text}</span>
const sel = () => ({ ...inputSt, padding: '6px 8px' })
// răspunsul unui RPC de scriere: eroarea poartă codul ȘI statusul HTTP (clasificaRefuz: doar 4xx = refuz sigur; rețea / 5xx = necunoscut)
const ok = (res, ctx) => { if (res.error) { const e = new Error(`${ctx}: ${res.error.message}`); e.code = res.error.code; e.status = res.status; throw e } return res.data }
// draftul unui formular din fotografia controlerului (cheia modalului), altfel valoarea inițială
const draftul = (drafturi, cheie, initial) => (Object.prototype.hasOwnProperty.call(drafturi, cheie) ? drafturi[cheie] : initial)

// TOATE rândurile unui tabel, keyset pe id până la pagina goală (L23); filtrele se pun pe cerere
const toate = (sb, tabel, select, filtre = (q => q)) => paginareKeyset((ultim, n) => {
  const q = filtre(sb.from(tabel).select(select)).order('id', { ascending: true }).limit(n)
  return ultim == null ? q : q.gt('id', ultim)
})
// keyset pe altă coloană unică (vederea implicitelor active are o linie pe profil_versiune_id), aceeași regulă: până la pagina goală; cheia lipsă / neordonată = eroare (L23).
// Vederea lipsă (migrarea 20270206a neaplicată: 42P01 / PGRST205): eroarea se propagă din citirea EFECTIVĂ (orice pagină), cu codul ei; apelantul deosebește
// „indisponibil” de „listă goală” (L18) — nu se întoarce [] pentru o vedere lipsă.
export const TABEL_LIPSA = ['42P01', 'PGRST205']
export const esteTabelLipsa = (e) => TABEL_LIPSA.includes(String(e?.code || ''))
export async function toateDupa(sb, tabel, select, col) {
  const tot = []
  for (let ultim = null; ;) {
    let q = sb.from(tabel).select(select).order(col, { ascending: true }).limit(1000)
    if (ultim != null) q = q.gt(col, ultim)
    const { data, error } = await q
    if (error) { const e = error instanceof Error ? error : Object.assign(new Error(error.message || 'eroare'), error); throw e }
    if (!data || !data.length) return tot
    tot.push(...data)
    const u = data[data.length - 1][col]
    if (u == null || (ultim != null && !(u > ultim))) throw new Error(`paginare ${tabel}: cheia lipsă sau neordonată`)
    ultim = u
  }
}

// ── încărcarea tuturor datelor unei cărți (citiri prin RLS + RPC-urile listelor) ──
export async function incarcaSchelet(sb, carteId) {
  const [opt, tipuri, view, cart, configuratii, unitati, pccvi, profiluri, versiuni, impl] = await Promise.all([
    sb.rpc('fn_ctc_config_optiuni'),
    sb.rpc('fn_ctc_pccvi_tipuri'),
    sb.from('v_ctc_carte_schelet').select('*').eq('carte_id', carteId).maybeSingle(),
    sb.from('ctc_carti').select('id, proiect_id, denumire_obiectiv, beneficiar_nume').eq('id', carteId).maybeSingle(),
    toate(sb, 'ctc_carte_configuratii', '*', q => q.eq('carte_id', carteId)),
    toate(sb, 'ctc_carte_unitati', '*', q => q.eq('carte_id', carteId)),
    toate(sb, 'ctc_pccvi_randuri', '*', q => q.eq('carte_id', carteId)),
    toate(sb, 'ctc_profiluri', '*'),
    toate(sb, 'ctc_profil_versiuni', '*'),
    // implicitele ACTIVE ale profilului (ultima versiune; vederea 20270206a, o singură definiție cu RPC-ul de creare) cu STAREA citirii: 'ok' (lista e
    // adevărul) / 'neactivat' (vederea lipsă = migrarea 20270206a neaplicată) / 'eroare' — ecranul nu afirmă „profilul nu are implicite” decât la 'ok' (L18)
    toateDupa(sb, 'v_ctc_config_implicite_active', '*', 'profil_versiune_id').then(date => ({ date, stare: 'ok' }))
      .catch(e => ({ date: [], stare: esteTabelLipsa(e) ? 'neactivat' : 'eroare', eroare: e?.message || 'eroare' })),
  ])
  const err = [opt, tipuri, view, cart].find(r => r.error)?.error
  if (err) throw err
  const implicite = impl.date, impliciteStare = impl.stare
  if (!optiuniValide(opt.data)) throw new Error('listele de valori din baza de date nu au forma așteptată')
  if (!Array.isArray(tipuri.data) || !tipuri.data.length || !tipuri.data.every(t => typeof t === 'string')) throw new Error('lista tipurilor de cerință PCCVI din baza de date nu are forma așteptată')
  const activa = configuratii.find(k => k.stare === 'activa') || null
  // pozițiile: DOAR versiunea de profil a configurației active; fără configurație, catalogul versiunilor active (afișat pe profil / versiune, nu amestecat)
  const versiuniAfisate = activa ? versiuni.filter(v => v.id === activa.profil_versiune_id) : versiuni.filter(v => v.stare === 'activa' && profiluri.find(p => p.id === v.profil_id)?.activ)
  const pozitii = versiuniAfisate.length ? await toate(sb, 'ctc_profil_pozitii', '*', q => q.in('profil_versiune_id', versiuniAfisate.map(v => v.id))) : []
  let tronsoane = [], tronsoaneEroare = null
  if (cart.data?.proiect_id) {
    try { tronsoane = await toate(sb, 'executie_tronsoane', 'id, cod, km_start_m, km_end_m', q => q.eq('proiect_id', cart.data.proiect_id)) }
    catch (e) { tronsoane = null; tronsoaneEroare = e?.message || 'eroare necunoscută' }   // L18: eroarea NU e „fără tronsoane”
  }
  return { optiuni: opt.data, tipuri: tipuri.data, view: view.data, profiluri, versiuni, versiuniAfisate, pozitii, configuratii, unitati, pccvi, carte: cart.data, tronsoane, tronsoaneEroare, implicite, impliciteStare }
}

// starea reconcilierii (după un rezultat incert / conflict): în curs · eșuată (cu reîncercare) · recitită — vizibilă în modal și pe pagină
function BannerReconciliere({ reconciliere, onReincearca }) {
  if (!reconciliere) return null
  const r = reconciliere
  const c = r.stare === 'esuata' ? G.red : r.stare === 'recitita' ? G.green : G.yellow
  return (
    <div style={{ fontSize: 12.5, color: c, background: c + '14', border: `1px solid ${c}55`, borderRadius: 8, padding: '8px 12px', marginBottom: 12, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      {r.stare === 'in_curs' && <span>⏳ Se recitește starea cărții din baza de date… Ce ai scris rămâne în formular.</span>}
      {r.stare === 'esuata' && <><span>⚠ Recitirea stării a eșuat ({r.mesaj}). Ce ai scris e păstrat; nu repeta salvarea până nu vezi starea recitită.</span><button onClick={onReincearca} style={btnMic(G.red)}>↻ Reîncearcă recitirea</button></>}
      {r.stare === 'recitita' && <span>✓ Starea cărții s-a recitit: verifică ce s-a schimbat înainte să repeți.</span>}
    </div>
  )
}

function ConfigModal({ carte, optiuni, profiluri, versiuni, implicite, impliciteStare = 'ok', activa, cheie, drafturi, reconciliere, ctrl, showToast }) {
  const versiuniActive = versiuni.filter(v => v.stare === 'activa' && profiluri.find(p => p.id === v.profil_id)?.activ)
  // prima configurare: valorile propuse vin din implicitele ACTIVE ale profilului de pe SERVER (v_ctc_config_implicite_active); profil fără implicite = totul „necunoscut”
  const propune = (vid) => configDinImplicite(impliciteProfil(implicite, vid), optiuni)
  const initial = useMemo(() => ({
    profilVersiuneId: activa?.profil_versiune_id ?? versiuniActive[0]?.id ?? '',
    setari: activa ? configDinRand(activa, optiuni) : propune(versiuniActive[0]?.id),
    motiv: '',
  }), [])  // eslint-disable-line react-hooks/exhaustive-deps
  const f = draftul(drafturi, cheie, initial)
  const { profilVersiuneId, setari, motiv } = f
  const setF = (patch) => ctrl.setDraft(cheie, p => ({ ...(p ?? initial), ...patch }))
  const [busy, setBusy] = useState(false)
  const probleme = useMemo(() => valideazaSetari(setari, optiuni), [setari, optiuni])
  const identica = useMemo(() => configIdentica(setari, profilVersiuneId, activa), [setari, profilVersiuneId, activa])
  const areImplicite = !activa && !!impliciteProfil(implicite, profilVersiuneId)
  const set = (k, v) => setF({ setari: { ...setari, [k]: v } })
  const setNr = (t, v) => setF({ setari: { ...setari, numerotare: { ...setari.numerotare, [t]: v } } })
  const comutaVolum = (v) => setF({ setari: { ...setari, volume: setari.volume.includes(v) ? setari.volume.filter(x => x !== v) : [...optiuni.volume.filter(x => setari.volume.includes(x) || x === v)] } })
  const alegeProfil = (vid) => setF(activa ? { profilVersiuneId: vid } : { profilVersiuneId: vid, setari: propune(vid) })
  const salveaza = async () => {
    if (probleme.length) { showToast(probleme[0], 'error'); return }
    if (!motiv.trim()) { showToast('Motivul schimbării e obligatoriu (configurarea inițială se scrie și ea).', 'error'); return }
    setBusy(true)
    try {
      await ctrl.ruleaza(async () => ok(await supabase.rpc('fn_ctc_config_noua', { p_carte: carte.id, p_profil_versiune_id: Number(profilVersiuneId), p_setari: setari, p_motiv: motiv.trim() }), 'Configurația'),
        '✓ Configurația cărții a primit o versiune nouă.', { cheieDraft: cheie })
    } finally { setBusy(false) }
  }
  return (
    <Modal titlu={activa ? `⚙️ Configurație nouă (după versiunea ${activa.versiune})` : '⚙️ Configurarea cărții'} onClose={() => ctrl.inchideModal()} latime={820}>
      <BannerReconciliere reconciliere={reconciliere} onReincearca={ctrl.reincearcaRecitirea} />
      <div style={{ fontSize: 12, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
        Toate valorile sunt din liste închise. <b>Necunoscut</b> nu înseamnă „nu se aplică”: piesele care depind de setare rămân „necunoscut” până se alege o valoare.
        O schimbare = versiune nouă cu motiv; versiunea veche rămâne în istoric. Documentele deja emise nu se schimbă. Un volum cu unități active nu se poate scoate.
        {!activa && (areImplicite
          ? <> Valorile propuse sunt <b>implicitele profilului</b> de pe server (cărțile noi le primesc automat la creare); ce e „necunoscut” nu a fost decis de owner.</>
          : impliciteStare === 'ok'
            ? <> Profilul ales nu are implicite pe server (confirmat): totul pornește de la „necunoscut”.</>
            : <span style={{ color: G.yellow }}> Implicitele profilului nu sunt disponibile pe server ({impliciteStare === 'neactivat' ? 'vederea implicitelor active lipsește: migrarea 20270206a neaplicată' : 'eroare la citire'}): nu se știe dacă profilul are implicite; totul pornește de la „necunoscut”, fără nicio valoare din client.</span>)}
      </div>
      <Camp label="Profilul cărții (beneficiar) și versiunea lui">
        <select value={profilVersiuneId} onChange={e => alegeProfil(Number(e.target.value))} style={inputSt}>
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
        <input value={motiv} onChange={e => setF({ motiv: e.target.value })} style={inputSt} maxLength={500} />
      </Camp>
      <div style={{ fontSize: 12, color: identica ? G.orange : G.muted, marginBottom: 10 }}>
        {identica ? '⚠ Configurația e identică cu versiunea activă: serverul nu va crea o versiune nouă.' : `Setări necunoscute: ${numarNecunoscute(setari)}`}
        {probleme.length ? <div style={{ color: G.red }}>{probleme.join(' · ')}</div> : null}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={() => ctrl.inchideModal()} disabled={busy} style={btn(G.muted)}>Anulează</button>
        <button onClick={salveaza} disabled={busy || identica || !!probleme.length || !versiuniActive.length} style={btn(G.ctc, true)}>{busy ? 'Se salvează…' : 'Salvează versiunea'}</button>
      </div>
    </Modal>
  )
}

function UnitateModal({ carte, optiuni, activa, tronsoane, tronsoaneEroare, cheie, drafturi, reconciliere, ctrl, showToast }) {
  const initial = useMemo(() => ({ carte_id: carte.id, tip: 'tronson', cod: '', denumire: '', volum: activa.volume[0] || 'conducta', localizare: 'interval_km', km_start: '', km_end: '', segmente_text: '', tronson_id: '', pozitie_in_carte: 'normala' }), [])  // eslint-disable-line react-hooks/exhaustive-deps
  const f = draftul(drafturi, cheie, initial)
  const setF = (fn) => ctrl.setDraft(cheie, p => fn(p ?? initial))
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))
  const [busy, setBusy] = useState(false)
  const alegeTronson = (id) => {
    const t = (tronsoane || []).find(x => String(x.id) === String(id))
    setF(p => ({ ...p, tronson_id: id, cod: p.cod || t?.cod || '', denumire: p.denumire || (t ? 'Tronsonul ' + t.cod : ''),
      km_start: p.km_start || (Number.isInteger(t?.km_start_m) ? String(t.km_start_m) : ''), km_end: p.km_end || (Number.isInteger(t?.km_end_m) ? String(t.km_end_m) : '') }))
  }
  const salveaza = async () => {
    const r = pregatesteUnitate(f, { volumeConfig: activa.volume, optiuni })
    if (r.erori) { showToast(r.erori[0], 'error'); return }
    setBusy(true)
    try { await ctrl.ruleaza(async () => ok(await supabase.rpc('fn_ctc_unitate_adauga', r.args), 'Unitatea'), '✓ Unitate adăugată.', { cheieDraft: cheie }) } finally { setBusy(false) }
  }
  return (
    <Modal titlu="➕ Unitate a cărții" onClose={() => ctrl.inchideModal()} latime={640}>
      <BannerReconciliere reconciliere={reconciliere} onReincearca={ctrl.reincearcaRecitirea} />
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
          <Camp label="Tronsonul din Execuție (opțional)" hint={!carte.proiect_id ? 'Cartea nu are proiect în Execuție: fără legătură.' : tronsoane === null ? `Lista tronsoanelor nu s-a putut citi (${tronsoaneEroare}); legătura se poate adăuga mai târziu.` : 'Doar tronsoanele proiectului cărții; completează codul și km-ii dacă sunt goi.'}>
            <select value={f.tronson_id} onChange={e => alegeTronson(e.target.value)} style={inputSt} disabled={!carte.proiect_id || tronsoane === null}>
              <option value="">— fără legătură —</option>
              {(tronsoane || []).map(t => <option key={t.id} value={t.id}>{t.cod}{Number.isInteger(t.km_start_m) && Number.isInteger(t.km_end_m) ? ` (${localizareText({ localizare: 'interval_km', km_start_m: t.km_start_m, km_end_m: t.km_end_m })})` : ''}</option>)}
            </select>
          </Camp>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={() => ctrl.inchideModal()} disabled={busy} style={btn(G.muted)}>Anulează</button>
        <button onClick={salveaza} disabled={busy} style={btn(G.ctc, true)}>{busy ? 'Se salvează…' : 'Adaugă'}</button>
      </div>
    </Modal>
  )
}

function MotivModal({ titlu, text, cheie, drafturi, reconciliere, ctrl, onConfirma }) {
  const f = draftul(drafturi, cheie, { motiv: '' })
  const [busy, setBusy] = useState(false)
  return (
    <Modal titlu={titlu} onClose={() => ctrl.inchideModal()} latime={520}>
      <BannerReconciliere reconciliere={reconciliere} onReincearca={ctrl.reincearcaRecitirea} />
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10 }}>{text}</div>
      <Camp label="Motiv *"><input value={f.motiv} onChange={e => ctrl.setDraft(cheie, { motiv: e.target.value })} style={inputSt} maxLength={500} autoFocus /></Camp>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={() => ctrl.inchideModal()} disabled={busy} style={btn(G.muted)}>Anulează</button>
        <button onClick={async () => { if (!f.motiv.trim()) return; setBusy(true); try { await onConfirma(f.motiv.trim()) } finally { setBusy(false) } }} disabled={busy || !f.motiv.trim()} style={btn(G.red, true)}>{busy ? '…' : 'Confirmă'}</button>
      </div>
    </Modal>
  )
}

function PccviModal({ carte, optiuni, tipuri, rand, cheie, drafturi, reconciliere, ctrl, showToast }) {
  const initial = useMemo(() => ({ carte_id: carte.id, identificator: rand?.identificator || '', tip_cerinta: rand?.tip_cerinta || tipuri[0] || '', descriere: rand?.descriere || '',
    faza_determinanta: !!rand?.faza_determinanta, piesa_ceruta: rand?.piesa_ceruta || '', stare: rand?.stare || 'extras' }), [])  // eslint-disable-line react-hooks/exhaustive-deps
  const f = draftul(drafturi, cheie, initial)
  const set = (k, v) => ctrl.setDraft(cheie, p => ({ ...(p ?? initial), [k]: v }))
  const [busy, setBusy] = useState(false)
  const salveaza = async () => {
    const r = pregatestePccvi(f, optiuni, tipuri)
    if (r.erori) { showToast(r.erori[0], 'error'); return }
    setBusy(true)
    try { await ctrl.ruleaza(async () => ok(await supabase.rpc('fn_ctc_pccvi_rand_salveaza', r.args), 'Rândul PCCVI'), '✓ Rând PCCVI salvat.', { cheieDraft: cheie }) } finally { setBusy(false) }
  }
  return (
    <Modal titlu={rand ? `✏️ Rând PCCVI ${rand.identificator}` : '➕ Rând PCCVI'} onClose={() => ctrl.inchideModal()} latime={640}>
      <BannerReconciliere reconciliere={reconciliere} onReincearca={ctrl.reincearcaRecitirea} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 14px' }}>
        <Camp label="Identificator (nr. crt. din PT) *"><input value={f.identificator} onChange={e => set('identificator', e.target.value)} style={inputSt} maxLength={30} disabled={!!rand} /></Camp>
        <Camp label="Tipul cerinței (lista din BD)">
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
        <button onClick={() => ctrl.inchideModal()} disabled={busy} style={btn(G.muted)}>Anulează</button>
        <button onClick={salveaza} disabled={busy} style={btn(G.ctc, true)}>{busy ? 'Se salvează…' : 'Salvează'}</button>
      </div>
    </Modal>
  )
}

const carteDinStorage = () => { try { return Number(localStorage.getItem('ctc_schelet_carte')) || null } catch (_) { return null } }

export default function CtcScheletCarte() {
  const { showToast, ToastEl } = useToast()
  const [st, setSt] = useState(null)
  const ctrlRef = useRef(null)
  if (!ctrlRef.current) {
    ctrlRef.current = creeazaControlerSchelet({
      // doar cărțile pe care contul le poate citi (dreptul CTC + accesul la proiectul cărții, regula serverului — 20270201a)
      citesteCarti: async (continua) => cartiCitibile(await toate(supabase, 'ctc_carti', 'id, denumire_obiectiv, beneficiar_nume, proiect_id, status'), (nume, args) => supabase.rpc(nume, args), continua),
      citesteSchelet: (id) => incarcaSchelet(supabase, id),
      peToast: (m, t) => showToast(m, t),
      peSchimbare: setSt,
      carteInitiala: carteDinStorage(),
    })
  }
  const ctrl = ctrlRef.current
  const s = st || ctrl.stare()
  const { carti, carteId, date, stareInc, mesaj, modal, drafturi, reconciliere } = s
  const [sectiune, setSectiune] = useState('configuratie')
  useEffect(() => { ctrl.incarca(); return () => { ctrl.demonteaza() } }, [ctrl])
  useEffect(() => { try { if (carteId) localStorage.setItem('ctc_schelet_carte', String(carteId)) } catch (_) { /* fără storage */ } }, [carteId])

  const activa = useMemo(() => date?.configuratii.find(k => k.stare === 'activa') || null, [date])
  const grupeProfil = useMemo(() => (date ? date.versiuniAfisate.map(v => ({ versiune: v, profil: date.profiluri.find(p => p.id === v.profil_id), grupe: grupeazaPozitii(date.pozitii.filter(p => p.profil_versiune_id === v.id)) })) : []), [date])
  const rezumat = useMemo(() => rezumatPozitii(date?.pozitii), [date])
  const unitati = useMemo(() => ordoneazaUnitati(date?.unitati), [date])
  const pccvi = useMemo(() => ordoneazaPccvi(date?.pccvi), [date])
  const stPccvi = stareaPccvi(date?.view)

  // acțiunile de pe pagină (fără formular lung): trec prin același controler (token + carte + sesiune)
  const retrage = (u, motiv) => ctrl.ruleaza(async () => ok(await supabase.rpc('fn_ctc_unitate_retrage', { p_unitate: u.id, p_motiv: motiv }), 'Retragerea'), '✓ Unitate retrasă (rămâne în istoric).', { cheieDraft: `retrage:${u.id}` })
  const confirmaPccvi = () => ctrl.ruleaza(async () => ok(await supabase.rpc('fn_ctc_pccvi_confirma', { p_carte: carteId, p_observatii: null }), 'Confirmarea PCCVI'), '✓ Lista PCCVI confirmată.')
  // confirmă toate rândurile „extras” deodată (același RPC ca formularul, rând cu rând); la o eroare se oprește, iar ce s-a confirmat rămâne
  const nrExtras = pccvi.filter(r => r.stare === 'extras').length
  const confirmaToatePccvi = async () => {
    const r = pregatesteConfirmareToate(pccvi, carteId, date?.optiuni, date?.tipuri)
    if (r.erori) { showToast('Rânduri nevalide, nu s-a confirmat nimic: ' + r.erori.slice(0, 3).join('; '), 'error'); return }
    if (!r.args.length) return
    if (!window.confirm(`Confirmi toate cele ${r.args.length} rânduri PCCVI rămase „extras”? Fiecare rând trece în „confirmat”. Rândurile greșite le poți trece apoi în „respins” din ✏️.`)) return
    const { epoca: e0, carteId: c0 } = ctrl.stare()
    let reusite = 0, schimbat = false
    const valid = () => { const a = ctrl.stare(); return a.epoca === e0 && a.carteId === c0 }   // altă carte / ecran închis: nu se mai trimite nimic
    const rez = await ctrl.ruleaza(async () => {
      try {
        const x = await confirmaPccviInLot({
          args: r.args, randuri: r.randuri, valid,
          // recitire chiar înaintea scrierii (fereastra rămasă recitire → scriere e cea a formularului de un rând; CAS pe server = follow-up)
          citeste: async (rand) => ok(await supabase.from('ctc_pccvi_randuri').select(PCCVI_CAMPURI_VAZUTE.join(', ')).eq('id', rand.id).maybeSingle(), `Recitirea rândului ${rand.identificator}`),
          scrie: async (a) => ok(await supabase.rpc('fn_ctc_pccvi_rand_salveaza', a), `Rândul PCCVI ${a.p_identificator}`),
        })
        reusite = x.reusite
      } catch (e) { reusite = e?.reusite ?? reusite; schimbat = !!e?.schimbat; throw e }
    }, `✓ ${r.args.length} rânduri PCCVI confirmate. Acum poți confirma lista.`)
    // succes parțial + refuz (de ex. drept retras) sau rând schimbat: recitire, ca ecranul să arate starea reală (r1 P2-3)
    if ((reusite > 0 || schimbat) && rez && rez.efect !== 'succes' && rez.efect !== 'ignorat') await ctrl.incarca()
  }
  const deschide = (tip, extra = {}) => ctrl.deschideModal({ tip, cheie: tip === 'retrage' ? `retrage:${extra.u.id}` : tip === 'pccvi' ? `pccvi:${carteId}:${extra.rand?.id || 'nou'}` : `${tip}:${carteId}`, ...extra })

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
          <select value={carteId ?? ''} onChange={e => ctrl.alegeCarte(Number(e.target.value) || null)} style={{ ...inputSt, width: 420 }}>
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
        {!modal && <div style={{ marginTop: 10 }}><BannerReconciliere reconciliere={reconciliere} onReincearca={ctrl.reincearcaRecitirea} /></div>}
      </section>

      {stareInc === 'incarc' && <div style={{ padding: 30, textAlign: 'center', color: G.muted }}>Se încarcă…</div>}
      {stareInc === 'fara_carte' && <div style={{ padding: 30, textAlign: 'center', color: G.muted }}>Nicio carte tehnică vizibilă: creează una în fila „📑 Cărți tehnice” (lista cărților cere steagul vechi de acces CTC; scheletul cere modulul CTC).</div>}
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
                <button onClick={() => deschide('config')} style={btn(G.ctc, true)}>{activa ? '✏️ Versiune nouă' : '⚙️ Configurează cartea'}</button>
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
                  <div style={{ fontSize: 11, color: G.muted, fontWeight: 700, textTransform: 'uppercase', marginBottom: 4 }}>Istoricul versiunilor ({date.configuratii.length})</div>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={th}>v</th><th style={th}>Stare</th><th style={th}>Motiv</th><th style={th}>Creată</th><th style={th}>Înlocuită</th></tr></thead>
                    <tbody>{[...date.configuratii].sort((a, b) => b.versiune - a.versiune).map(k => (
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
                <button onClick={() => deschide('unitate')} disabled={!activa} title={activa ? '' : 'Configurează cartea întâi'} style={{ ...btn(G.ctc, true), opacity: activa ? 1 : 0.5 }}>➕ Unitate</button>
              </div>
              {date.tronsoane === null && <div style={{ fontSize: 12, color: G.yellow, marginBottom: 8 }}>⚠ Lista tronsoanelor din Execuție nu s-a putut citi ({date.tronsoaneEroare}): legăturile nu se pot verifica pe ecran acum.</div>}
              {!unitati.length && <div style={{ fontSize: 12.5, color: G.muted }}>Nicio unitate încă.</div>}
              {unitati.length > 0 && (
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>{['Cod', 'Tip', 'Denumire', 'Volum', 'Localizare', 'Tronson Execuție', 'Poziție', 'Stare', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
                  <tbody>{unitati.map(u => {
                    const t = (date.tronsoane || []).find(x => x.id === u.tronson_id)
                    return (
                      <tr key={u.id} style={{ opacity: u.stare === 'retrasa' ? 0.55 : 1 }}>
                        <td style={{ ...td, fontWeight: 700 }}>{u.cod}</td><td style={td}>{eticheta(u.tip)}</td><td style={td}>{u.denumire}</td><td style={td}>{eticheta(u.volum)}</td>
                        <td style={{ ...td, fontFamily: 'monospace' }}>{localizareText(u)}</td>
                        <td style={td}>{!u.tronson_id ? '—' : t ? t.cod : date.tronsoane === null ? <span style={{ color: G.muted }}>#{u.tronson_id} (lista indisponibilă)</span> : <span style={{ color: G.yellow }}>tronson negăsit (#{u.tronson_id})</span>}</td>
                        <td style={td}>{u.pozitie_in_carte === 'bloc_final_cuplare' ? <Chip text="bloc final (cuplare)" c="orange" /> : 'normală'}</td>
                        <td style={td}>{u.stare === 'retrasa' ? <span title={u.motiv_retragere}>retrasă · {fmtData(u.retrasa_la)}</span> : <Chip text="activă" c="green" />}</td>
                        <td style={td}>{u.stare === 'activa' && <button onClick={() => deschide('retrage', { u })} style={btnMic(G.red)} title="Retrage unitatea (rămâne în istoric)">↩ Retrage</button>}</td>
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
                <button onClick={() => deschide('pccvi', { rand: null })} style={btn(G.ctc)}>➕ Rând</button>
                {nrExtras > 0 && <button onClick={confirmaToatePccvi} style={btn(G.green)} title="Trece toate rândurile „extras” în „confirmat” (rând cu rând, cu dreptul tău)">✔ Confirmă toate rândurile ({nrExtras})</button>}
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
                      <td style={td}><button onClick={() => deschide('pccvi', { rand: r })} style={btnMic(G.muted)}>✏️</button></td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
            </section>
          )}

          {sectiune === 'profil' && (
            <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                <h4 style={{ margin: 0 }}>📐 Profilul cărții{activa ? ` — ${date.view?.profil_denumire} v${date.view?.profil_versiune}` : ' — catalogul profilurilor active (cartea nu are configurație)'}</h4>
                <span style={{ fontSize: 12, color: G.muted }}>{rezumat.total} piese · {rezumat.generate} generate · {rezumat.atasate} atașate · {rezumat.comune} comune · {rezumat.conditionate} condiționate · {rezumat.deConfirmat} de confirmat</span>
              </div>
              <div style={{ fontSize: 12, color: G.muted, marginBottom: 10 }}>Doar citire: lista și ordinea pieselor pe volum și parte, cu obligativitatea, granularitatea, regula de ordonare și semnatarii pe rol. Se schimbă doar prin migrare (versiune nouă de profil).</div>
              {!grupeProfil.length && <div style={{ fontSize: 12.5, color: G.yellow }}>Niciun profil activ în baza de date.</div>}
              {grupeProfil.map(gp => (
                <div key={gp.versiune.id} style={{ marginBottom: 18 }}>
                  <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>{gp.profil?.denumire || gp.profil?.cod} — v{gp.versiune.versiune} ({gp.versiune.stare})</div>
                  {!gp.grupe.length && <div style={{ fontSize: 12.5, color: G.yellow }}>Această versiune nu are nicio poziție.</div>}
                  {gp.grupe.map(g => (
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
                </div>
              ))}
            </section>
          )}

          {sectiune === 'registru' && (
            <CtcRegistru key={carteId} carte={date.carte} activa={activa} pozitii={date.pozitii} unitati={date.unitati} showToast={showToast} />
          )}
        </>
      )}

      {/* modalele: cheia = sesiunea formularului (controlerul o schimbă la deschidere / înlocuire / închidere); draftul stă în controler */}
      {modal?.tip === 'config' && date && <ConfigModal key={modal.cheie} carte={date.carte} optiuni={date.optiuni} profiluri={date.profiluri} versiuni={date.versiuni} implicite={date.implicite || []} impliciteStare={date.impliciteStare || 'ok'} activa={activa} cheie={modal.cheie} drafturi={drafturi} reconciliere={reconciliere} ctrl={ctrl} showToast={showToast} />}
      {modal?.tip === 'unitate' && date && activa && <UnitateModal key={modal.cheie} carte={date.carte} optiuni={date.optiuni} activa={activa} tronsoane={date.tronsoane} tronsoaneEroare={date.tronsoaneEroare} cheie={modal.cheie} drafturi={drafturi} reconciliere={reconciliere} ctrl={ctrl} showToast={showToast} />}
      {modal?.tip === 'retrage' && <MotivModal key={modal.cheie} titlu={`↩ Retrage unitatea ${modal.u.cod}`} text="Unitatea rămâne în istoric ca retrasă; codul ei se poate refolosi pentru o unitate corectată." cheie={modal.cheie} drafturi={drafturi} reconciliere={reconciliere} ctrl={ctrl} onConfirma={m => retrage(modal.u, m)} />}
      {modal?.tip === 'pccvi' && date && <PccviModal key={modal.cheie} carte={date.carte} optiuni={date.optiuni} tipuri={date.tipuri} rand={modal.rand} cheie={modal.cheie} drafturi={drafturi} reconciliere={reconciliere} ctrl={ctrl} showToast={showToast} />}
    </div>
  )
}
