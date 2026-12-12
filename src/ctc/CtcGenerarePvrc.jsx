// ════════════════════════════════════════════════════════════════
// CtcGenerarePvrc.jsx — fereastra „⚙ Din ERP” pe o poziție GENERALĂ „PVRC materiale — <material>” a cărții CTC (un PVRC pe lot pentru fiecare material).
// Materialul = după denumirea poziției → citirea O DATĂ (pachetele întregului proiect, traversările cu tub, procedurile) → REZUMAT (liniile de material cu
// cantitățile calculate, pe ce se bazează, avertismentele) → „Generează ciorna PDF” din EXACT ce arată rezumatul; ciorna se pune pe poziție (ataseazaCiorna:
// CAS, refuz pe document pus de om). Completate de om: data recepției, nr. proiectului (cartea nu are câmp pentru el), documentele citate, linia / cantitatea (la materialele fără sursă în
// ERP), numele semnatarilor. Dreptul = dreptGenerare. L24: token de generație; câmpurile blocate în timpul generării, valorile luate la click.
// ════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { G, inputSt, btn, Modal } from './ctcUi.jsx'
import { TIPURI_GENERARE, decizieCiorna, antetDocument } from './ctcGenerareSudura.js'
import { dreptGenerare, ataseazaCiorna } from './ctcGenerareSuduraDb.js'
import { CONFIG_PVRC, TIP_PVRC, tipMaterial, construiestePvrc, traversariTub, amprentaLot } from './ctcGenerarePvrc.js'
import { citesteLotPvrc } from './ctcGenerareIzolatieDb.js'
import { genereazaPdfPvrc } from './ctcGenerarePvrcPdf.js'

const unicNou = () => `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
const MANUAL = new Set(['mansoane', 'electrozi', 'izolatie', 'robinete', 'tuburi'])

export default function CtcGenerarePvrc({ carte, doc, profile, onClose, onAtasat, genereazaPdf = genereazaPdfPvrc, cfg = CONFIG_PVRC }) {
  const tip = TIP_PVRC
  const material = tipMaterial(doc.denumire_document)
  const [baza, setBaza] = useState({ stare: 'incarc' })
  const [foto, setFoto] = useState({ stare: 'nimic' })
  const CAMP_GOL = { dataIso: '', proiectNr: '', documente: '', linieManuala: '', cantitateManuala: '', sefSantier: '', controlor: '' }
  const [camp, setCamp] = useState(CAMP_GOL)
  const [lucru, setLucru] = useState(null)
  const [eroare, setEroare] = useState(null)
  const gen = useRef(0)
  const viu = useRef(true)
  useEffect(() => { viu.current = true; return () => { viu.current = false; gen.current++ } }, [])

  useEffect(() => {
    const g = ++gen.current   // orice schimbare a cărții invalidează citirile / generarea în curs (L24)
    setBaza({ stare: 'incarc' }); setFoto({ stare: 'nimic' }); setEroare(null); setLucru(null); setCamp(CAMP_GOL)   // datele altei cărți nu se reutilizează
    if (carte?.proiect_id == null) { setBaza({ stare: 'eroare', mesaj: 'Cartea nu e legată de un proiect din Execuție: pachetele nu se pot citi din ERP.' }); return }
    ;(async () => {
      try {
        const drept = await dreptGenerare(supabase, carte.id, carte.proiect_id)
        if (g !== gen.current || !viu.current) return
        setBaza({ stare: 'gata', drept })
        setFoto({ stare: 'incarc' })
        const f = await citesteLotPvrc(supabase, { carte })
        if (g !== gen.current || !viu.current) return
        setFoto({ stare: 'gata', f })
      } catch (e) { if (g === gen.current && viu.current) setFoto({ stare: 'eroare', mesaj: e?.message || String(e) }) }
    })()
  }, [carte?.id, carte?.proiect_id])   // eslint-disable-line react-hooks/exhaustive-deps

  const pv = useMemo(() => {
    if (foto.stare !== 'gata' || !material) return null
    try {
      return { ok: construiestePvrc(material, { randuri: foto.f.randuri, traversari: foto.f.sub.stare === 'ok' ? traversariTub(foto.f.sub.randuri) : [],
        proceduri: foto.f.proceduri.stare === 'ok' ? foto.f.proceduri.randuri : [], linieManuala: camp.linieManuala, cantitateManuala: camp.cantitateManuala }, cfg) }
    } catch (e) { return { eroare: e?.message || String(e) } }
  }, [foto, material, camp.linieManuala, camp.cantitateManuala, cfg])
  const avertismente = useMemo(() => {
    if (!pv?.ok) return []
    const a = [...pv.ok.avertismente]
    const f = foto.f
    const drafturi = (f.pachete || []).filter(p => p.status === 'draft').length
    if (drafturi && (material === 'teava' || material === 'curbe')) a.push(`${drafturi} pachete de lansare sunt încă în stare „draft”: rândurile lor intră în calcul.`)
    if ((material === 'teava' || material === 'curbe') && f.tronsoaneFaraPachet?.length) a.push(`Tronsoane fără niciun pachet de lansare: ${f.tronsoaneFaraPachet.join(', ')} — totalul pe lot nu le cuprinde.`)
    if (material === 'tuburi' && f.sub.stare === 'eroare') a.push(`Registrul subtraversărilor nu s-a putut citi (${f.sub.mesaj}).`)
    if (material === 'electrozi' && f.proceduri.stare === 'eroare') a.push(`Registrul procedurilor de sudare nu s-a putut citi (${f.proceduri.mesaj}).`)
    if (!camp.proiectNr.trim()) a.push('Numărul proiectului nu e completat: pe PV rămân puncte.')
    if (!camp.dataIso) a.push('Data recepției nu e completată: pe PV rămân puncte.')
    return a
  }, [pv, foto, material, camp.proiectNr, camp.dataIso])
  const dec = decizieCiorna(doc, carte.id)
  const oprit = !material ? 'Poziția nu e una „PVRC materiale — <material>” recunoscută.'
    : baza.stare !== 'gata' ? 'se încarcă' : baza.drept === null ? 'Dreptul de scriere în cartea CTC / accesul la proiect nu s-a putut verifica: reîncearcă.'
      : baza.drept !== true ? 'Nu ai drept de editare în cartea CTC sau acces la proiectul ei în Execuție.' : !dec.permis ? dec.motiv
        : foto.stare !== 'gata' ? 'Datele lotului nu sunt încă citite.' : pv?.eroare ? pv.eroare : pv.ok.gol ? 'PVRC-ul n-ar avea nicio linie de material.' : null

  const genereaza = async () => {
    if (oprit || lucru) return
    const g = gen.current, p = pv.ok, c = { ...camp }, fCitit = foto.f
    const esteValid = () => viu.current && g === gen.current
    setLucru('genereaza'); setEroare(null)
    try {
      const ctx = { obiectiv: antetDocument(carte, null).obiectiv, proiectNr: c.proiectNr.trim(), dataIso: c.dataIso,
        documente: c.documente.split('\n').map(x => x.trim()).filter(Boolean), semnatari: { sefSantier: c.sefSantier, controlor: c.controlor } }
      const { blob, pagini } = await genereazaPdf({ pv: p, ctx, cfg })
      if (!esteValid()) return
      // varianta B: sursele se recitesc chiar înaintea atașării; altă amprentă = nu se atașează, rezumatul se reface din datele noi
      const nou = await citesteLotPvrc(supabase, { carte })
      if (!esteValid()) return
      if (amprentaLot(nou) !== amprentaLot(fCitit)) {
        setFoto({ stare: 'gata', f: nou })
        setEroare('Datele lotului s-au schimbat de la citire: rezumatul s-a refăcut din datele noi. Verifică-l și generează din nou (nu s-a atașat nimic).')
        return
      }
      const r = await ataseazaCiorna(supabase, { carteId: carte.id, doc, tip, tronsonCod: cfg.materiale[material].eticheta, blob, nrPagini: pagini, profileId: profile?.id, unic: unicNou(), esteValid })
      if (esteValid()) onAtasat?.(r.row, { pagini, avertisment: r.avertisment, inlocuit: r.inlocuit })
    } catch (e) {
      if (!esteValid()) return   // cererea altei cărți / ferestre închise: nicio urmă în fereastra curentă (L24)
      setEroare(e?.message || String(e))
      if (e?.necunoscut || e?.conflict) onAtasat?.(null, { reincarca: true, mesaj: e.message })
    } finally { if (esteValid()) setLucru(null) }
  }
  const set = (k) => (e) => setCamp(x => ({ ...x, [k]: e.target.value }))
  const inp = (k, ph, w, extra = {}) => <input data-camp={k} placeholder={ph} value={camp[k]} disabled={!!lucru} onChange={set(k)} style={{ ...inputSt, width: w, padding: '5px 8px' }} {...extra} />

  return (
    <Modal titlu={`⚙ ${TIPURI_GENERARE[tip].titlu}${material ? ' — ' + cfg.materiale[material].eticheta : ''} — din ERP`} onClose={lucru ? () => {} : onClose} latime={780}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
        Poziția: <b style={{ color: G.text }}>{doc.denumire_document}</b>.<br />
        Un proces-verbal de recepție calitativă pe tot lotul pentru acest material, fără semnături (se semnează pe hârtie). PDF-ul se pune pe poziție ca
        <b> ciornă</b> (încărcat, neverificat); certificatele de pe celelalte poziții nu se ating.
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8, fontSize: 12.5 }}>
        <span style={{ fontWeight: 700 }}>Data recepției:</span>{inp('dataIso', '', 150, { type: 'date' })}
        <span style={{ fontWeight: 700 }}>Proiect nr:</span>{inp('proiectNr', 'nr. proiect tehnic', 160, { maxLength: 40 })}
      </div>
      {MANUAL.has(material) && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8, fontSize: 12.5 }}>
          <span style={{ fontWeight: 700 }}>{material === 'tuburi' ? 'Lungimea tuburilor (opțional):' : 'Linia de material:'}</span>
          {material !== 'tuburi' && inp('linieManuala', cfg.materiale[material].linieImplicita || 'material', 340, { maxLength: 200 })}
          {inp('cantitateManuala', material === 'tuburi' ? 'ex. 120,50' : 'cantitate (opțional)', 150, { maxLength: 40 })}
        </div>
      )}
      <div style={{ marginBottom: 8, fontSize: 12.5 }}>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>Documente citate (câte unul pe rând, opțional):</div>
        <textarea data-camp="documente" value={camp.documente} disabled={!!lucru} onChange={set('documente')} rows={3} maxLength={1200} style={{ ...inputSt, width: '100%', padding: '5px 8px' }} />
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10, fontSize: 12.5 }}>
        <span style={{ fontWeight: 700 }}>Pe PV (doar numele):</span>
        <input data-semnatar="sefSantier" placeholder="Șef de șantier" value={camp.sefSantier} disabled={!!lucru} maxLength={40} onChange={set('sefSantier')} style={{ ...inputSt, width: 200, padding: '5px 8px' }} />
        <input data-semnatar="controlor" placeholder="Controlor (CTC)" value={camp.controlor} disabled={!!lucru} maxLength={40} onChange={set('controlor')} style={{ ...inputSt, width: 200, padding: '5px 8px' }} />
      </div>
      {foto.stare === 'incarc' && <div style={{ color: G.muted, fontSize: 12.5 }}>Se citesc pachetele lotului…</div>}
      {foto.stare === 'eroare' && <div style={{ color: G.red, fontSize: 12.5 }}>⚠ Datele lotului nu s-au putut citi: {foto.mesaj}</div>}
      {pv?.ok && (
        <div data-rezumat="1" style={{ border: `1px solid ${G.border}`, borderRadius: 10, padding: '10px 12px', marginBottom: 10, fontSize: 12 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Rezumat: {pv.ok.linii.length} linii de material</div>
          {pv.ok.linii.map((l, i) => <div key={i} data-linie={i} style={{ marginBottom: 3 }}>{i + 1}. {l}</div>)}
          {pv.ok.documente.length > 0 && <div style={{ marginTop: 6 }}>Proceduri citate: {pv.ok.documente.join(', ')}</div>}
          <div style={{ marginTop: 6, color: G.dim }}>Sursa: {foto.f.pachete.length} pachete de lansare, {foto.f.tronsoaneCuPachete} din {foto.f.tronsoaneTotal} tronsoane, {foto.f.randuri.length} rânduri.</div>
          {avertismente.map((n, i) => <div key={i} style={{ fontSize: 11.5, color: G.yellow, marginTop: 4 }}>• {n}</div>)}
        </div>
      )}
      {oprit && baza.stare !== 'incarc' && foto.stare !== 'incarc' && <div data-oprit="1" style={{ fontSize: 12, color: G.yellow, marginBottom: 8 }}>{oprit}</div>}
      {eroare && <div style={{ fontSize: 12, color: G.red, marginBottom: 8 }}>⚠ {eroare}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={onClose} disabled={!!lucru} style={btn(G.muted)}>Închide</button>
        <button onClick={genereaza} disabled={!!oprit || !!lucru} style={{ ...btn(G.ctc, true), opacity: oprit || lucru ? 0.5 : 1 }}>
          {lucru ? 'Se generează…' : dec.inlocuieste ? '↻ Regenerează ciorna' : '⚙ Generează ciorna PDF'}
        </button>
      </div>
    </Modal>
  )
}
