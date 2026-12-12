// ════════════════════════════════════════════════════════════════
// CtcGenerareProtectie.jsx — fereastra „⚙ Din ERP” pe poziția „PV verificare protecție mecanică” a cărții CTC (un PV pe traversarea cu tub).
// Traversările (denumire, km început / sfârșit tub, mod) se introduc AICI (ERP nu le are; nu se salvează nicăieri în afara ciornei).
// Același tipar ca CtcGenerareSudura.jsx: tronsonul din Execuție (propus după eticheta poziției, ales explicit) → citirea țevilor O DATĂ → REZUMAT
// (câte PV-uri, traversarea, km, dimensiunea, „N buc suduri de la – până la”, modul, aparatul și de ce, avertismentele) → „Generează ciorna PDF” din EXACT acea citire, atașată pe
// poziție ca ciornă nesemnată (ataseazaCiorna: CAS, refuz pe document pus de om). Dreptul = dreptGenerare (scriere CTC pe carte + acces la proiect).
// Data lansării (prima / ultima) o completează omul, opțional: alege DOAR aparatul (certificatul valabil); nu se tipărește pe PV. L24: token de generație.
// ════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { G, inputSt, btn, Modal } from './ctcUi.jsx'
import { TIPURI_GENERARE, propuneTronson, decizieCiorna, antetDocument } from './ctcGenerareSudura.js'
import { dreptGenerare, tronsoaneProiect, ataseazaCiorna } from './ctcGenerareSuduraDb.js'
import { alegeAparat, tronsonDinCod } from './ctcGenerareIzolatie.js'
import { CONFIG_PROTECTIE, TIP_PROTECTIE, MODURI, valideazaTraversari, pvPeTraversari, rezumatProtectie, traversariPropuse } from './ctcGenerareProtectie.js'
import { citesteTeviTronson, citesteSubtraversariTronson } from './ctcGenerareIzolatieDb.js'
import { genereazaPdfProtectie } from './ctcGenerareProtectiePdf.js'

const unicNou = () => `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`

export default function CtcGenerareProtectie({ carte, doc, profile, onClose, onAtasat, genereazaPdf = genereazaPdfProtectie, cfg = CONFIG_PROTECTIE }) {
  const tip = TIP_PROTECTIE
  const [traversari, setTraversari] = useState([{ denumire: '', kmInceput: '', kmSfarsit: '', mod: '' }])
  const [baza, setBaza] = useState({ stare: 'incarc' })
  const [tronsonId, setTronsonId] = useState(null)
  const [foto, setFoto] = useState({ stare: 'nimic' })
  const [date, setDate] = useState({ prima: '', ultima: '' })
  const [semnatari, setSemnatari] = useState({ sefSantier: '', controlor: '' })   // doar numele, tipărite sub rubrici; fără valori implicite
  const [lucru, setLucru] = useState(null)
  const [eroare, setEroare] = useState(null)
  const gen = useRef(0)
  const travPentru = useRef(null)   // tronsonul pentru care sunt traversările din tabel
  const viu = useRef(true)
  useEffect(() => { viu.current = true; return () => { viu.current = false; gen.current++ } }, [])

  useEffect(() => {
    if (carte?.proiect_id == null) { setBaza({ stare: 'eroare', mesaj: 'Cartea nu e legată de un proiect din Execuție: țevile nu se pot citi din ERP.' }); return }
    let activ = true
    ;(async () => {
      try {
        const [drept, tronsoane] = await Promise.all([dreptGenerare(supabase, carte.id, carte.proiect_id), tronsoaneProiect(supabase, carte.proiect_id)])
        if (!activ || !viu.current) return
        const propunere = propuneTronson(doc.tronson, tronsoane)
        setBaza({ stare: 'gata', drept, tronsoane, propunere })
        if (propunere.tronson) setTronsonId(propunere.tronson.id)
      } catch (e) { if (activ && viu.current) setBaza({ stare: 'eroare', mesaj: 'Tronsoanele proiectului nu s-au putut citi: ' + (e?.message || e) }) }
    })()
    return () => { activ = false }
  }, [carte?.id, carte?.proiect_id, doc.tronson])

  const tronson = useMemo(() => (baza.tronsoane || []).find(t => t.id === tronsonId) || null, [baza, tronsonId])
  const citeste = async (tr) => {
    const g = ++gen.current
    setEroare(null)
    if (!tr) { setFoto({ stare: 'nimic' }); return }
    setFoto({ stare: 'incarc', tronsonId: tr.id })
    try {
      const [f, sub] = await Promise.all([citesteTeviTronson(supabase, { carte, tronson: tr }), citesteSubtraversariTronson(supabase, { carte, tronson: tr })])
      if (g !== gen.current) return
      setFoto({ stare: 'gata', f, tronsonId: tr.id, sub })
      // traversările țin de tronson (km-ii lor): la ALT tronson se pornește de la zero (propunerile lui sau un rând gol, L24);
      // pe același tronson (recitire) se propune doar dacă omul n-a scris încă nimic
      const prop = sub.stare === 'ok' ? traversariPropuse(sub.randuri, tr.id) : []
      const gol = [{ denumire: '', kmInceput: '', kmSfarsit: '', mod: '' }]
      if (travPentru.current !== tr.id) { travPentru.current = tr.id; setTraversari(prop.length ? prop : gol) }
      else if (prop.length) setTraversari(x => (x.length === 1 && !Object.values(x[0]).some(v => String(v).trim()) ? prop : x))
    } catch (e) { if (g === gen.current) setFoto({ stare: 'eroare', mesaj: e?.message || String(e), tronsonId: tr.id }) }
  }
  useEffect(() => { if (baza.stare === 'gata') citeste(tronson) }, [tronson, baza.stare])   // eslint-disable-line react-hooks/exhaustive-deps

  const validare = useMemo(() => valideazaTraversari(traversari, tronson), [traversari, tronson])
  const imp = useMemo(() => {
    if (foto.stare !== 'gata') return null
    try { return { ok: pvPeTraversari(foto.f.randuri, validare.ok, cfg) } } catch (e) { return { eroare: e?.message || String(e) } }
  }, [foto, validare, cfg])
  const aparatAles = useMemo(() => alegeAparat(cfg.aparate, { prima: date.prima, ultima: date.ultima }), [cfg, date])
  const rezumat = useMemo(() => (imp?.ok ? rezumatProtectie(imp.ok, { aparatAles, pachete: foto.f.pachete, validare }, cfg) : null), [imp, aparatAles, foto, validare, cfg])
  const dec = decizieCiorna(doc, carte.id)

  const oprit = baza.stare !== 'gata' ? 'se încarcă' : baza.drept === null ? 'Dreptul de scriere în cartea CTC / accesul la proiect nu s-a putut verifica: reîncearcă.'
    : baza.drept !== true ? 'Nu ai drept de editare în cartea CTC sau acces la proiectul ei în Execuție.' : !dec.permis ? dec.motiv : !tronson ? 'Alege tronsonul din Execuție.'
      : foto.stare !== 'gata' || foto.tronsonId !== tronson.id ? 'Datele tronsonului nu sunt încă citite.' : imp?.eroare ? imp.eroare
        : validare.erori.length ? `Traversarea ${validare.erori[0].index + 1}: ${validare.erori[0].mesaj}.`
          : !validare.ok.length ? 'Adaugă traversările cu tub ale tronsonului.'
            : rezumat.gol ? 'Nicio traversare nu are suduri în pachete în intervalul ei: nu e nimic de generat.' : null

  const genereaza = async () => {
    if (oprit || lucru) return
    const g = gen.current, tr = tronson, pv = imp.ok.pv, aparat = aparatAles.aparat, sem = { ...semnatari }
    const esteValid = () => viu.current && g === gen.current
    setLucru('genereaza'); setEroare(null)
    try {
      const { blob, pagini } = await genereazaPdf({ pv, tronsonNr: tronsonDinCod(tr.cod), aparat, obiectiv: antetDocument(carte, tr).obiectiv, semnatari: sem, cfg })
      if (!esteValid()) return
      const r = await ataseazaCiorna(supabase, { carteId: carte.id, doc, tip, tronsonCod: tr.cod, blob, nrPagini: pagini, profileId: profile?.id, unic: unicNou(), esteValid })
      if (viu.current) onAtasat?.(r.row, { pagini, avertisment: r.avertisment, inlocuit: r.inlocuit })
    } catch (e) {
      if (!viu.current) return
      setEroare(e?.message || String(e))
      if (e?.necunoscut || e?.conflict) onAtasat?.(null, { reincarca: true, mesaj: e.message })
    } finally { if (viu.current) setLucru(null) }
  }

  // datele aleg doar aparatul: rezumatul se recalculează pe aceeași citire; în timpul generării câmpurile sunt blocate (aparatul e luat la click)
  const schimbaData = (k, v) => setDate(d => ({ ...d, [k]: v }))
  const schimbaTrav = (i, k, v) => setTraversari(x => x.map((t, j) => (j === i ? { ...t, [k]: v } : t)))

  return (
    <Modal titlu={`⚙ ${TIPURI_GENERARE[tip].titlu} — din ERP`} onClose={lucru ? () => {} : onClose} latime={780}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
        Poziția: <b style={{ color: G.text }}>{doc.denumire_document}</b>{doc.tronson ? ` · ${doc.tronson}` : ''}.<br />
        Se generează câte un proces-verbal pe fiecare traversare cu tub, cu sudurile din pachete aflate între km-ii tubului, fără dată și cu rubricile de semnătură
        <b> goale</b> (se semnează pe hârtie). PDF-ul se pune pe poziție ca <b>ciornă</b> (încărcat, neverificat).
      </div>
      {baza.stare === 'incarc' && <div style={{ color: G.muted, fontSize: 12.5 }}>Se încarcă…</div>}
      {baza.stare === 'eroare' && <div style={{ color: G.red, fontSize: 12.5 }}>⚠ {baza.mesaj}</div>}
      {baza.stare === 'gata' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12.5, fontWeight: 700 }}>Tronsonul din Execuție:</span>
            <select value={tronsonId ?? ''} disabled={!!lucru} onChange={e => setTronsonId(e.target.value ? Number(e.target.value) : null)} style={{ ...inputSt, width: 220, padding: '6px 8px' }}>
              <option value="">— alege —</option>
              {baza.tronsoane.map(t => <option key={t.id} value={t.id}>{t.cod}</option>)}
            </select>
            <span style={{ fontSize: 11.5, color: baza.propunere.tronson ? G.dim : G.yellow }}>
              {baza.propunere.tronson ? (tronsonId === baza.propunere.tronson.id ? `propus după eticheta poziției (${baza.propunere.motiv})` : '') : `nu s-a putut propune: ${baza.propunere.motiv}`}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap', fontSize: 12.5 }}>
            <span style={{ fontWeight: 700 }}>Data lansării (prima / ultima):</span>
            <input type="date" data-data="prima" value={date.prima} disabled={!!lucru} onChange={e => schimbaData('prima', e.target.value)} style={{ ...inputSt, width: 150, padding: '5px 8px' }} />
            <input type="date" data-data="ultima" value={date.ultima} disabled={!!lucru} onChange={e => schimbaData('ultima', e.target.value)} style={{ ...inputSt, width: 150, padding: '5px 8px' }} />
            <span style={{ fontSize: 11.5, color: G.dim }}>opțional — alege doar aparatul; nu se tipărește</span>
          </div>
          <div data-traversari="1" style={{ border: `1px solid ${G.border}`, borderRadius: 10, padding: '8px 10px', marginBottom: 10, fontSize: 12.5 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Traversările cu tub ale tronsonului (un PV pe traversare)</div>
            {traversari.map((t, i) => (
              <div key={i} data-traversare={i} style={{ display: 'flex', gap: 6, marginBottom: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <input data-camp="denumire" placeholder="Denumire traversare" value={t.denumire} disabled={!!lucru} maxLength={60} onChange={e => schimbaTrav(i, 'denumire', e.target.value)} style={{ ...inputSt, width: 190, padding: '5px 8px' }} />
                <input data-camp="kmInceput" placeholder="km început (nn+nnn)" value={t.kmInceput} disabled={!!lucru} maxLength={14} onChange={e => schimbaTrav(i, 'kmInceput', e.target.value)} style={{ ...inputSt, width: 130, padding: '5px 8px' }} />
                <input data-camp="kmSfarsit" placeholder="km sfârșit" value={t.kmSfarsit} disabled={!!lucru} maxLength={14} onChange={e => schimbaTrav(i, 'kmSfarsit', e.target.value)} style={{ ...inputSt, width: 110, padding: '5px 8px' }} />
                <select data-camp="mod" value={t.mod} disabled={!!lucru} onChange={e => schimbaTrav(i, 'mod', e.target.value)} style={{ ...inputSt, width: 130, padding: '5px 8px' }}>
                  <option value="">— mod —</option>
                  {Object.entries(MODURI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <button onClick={() => setTraversari(x => x.filter((_, j) => j !== i))} disabled={!!lucru || traversari.length === 1} style={btn(G.muted)}>✕</button>
              </div>
            ))}
            <button onClick={() => setTraversari(x => [...x, { denumire: '', kmInceput: '', kmSfarsit: '', mod: '' }])} disabled={!!lucru} style={btn(G.ctc)}>+ Traversare</button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap', fontSize: 12.5 }}>
            <span style={{ fontWeight: 700 }}>Pe PV (doar numele):</span>
            <input data-semnatar="sefSantier" placeholder="Șef de șantier" value={semnatari.sefSantier} disabled={!!lucru} maxLength={40}
              onChange={e => setSemnatari(x => ({ ...x, sefSantier: e.target.value }))} style={{ ...inputSt, width: 200, padding: '5px 8px' }} />
            <input data-semnatar="controlor" placeholder="Controlor (CTC)" value={semnatari.controlor} disabled={!!lucru} maxLength={40}
              onChange={e => setSemnatari(x => ({ ...x, controlor: e.target.value }))} style={{ ...inputSt, width: 200, padding: '5px 8px' }} />
            <span style={{ fontSize: 11.5, color: G.dim }}>opțional — semnătura rămâne goală</span>
          </div>
          {foto.stare === 'incarc' && <div style={{ color: G.muted, fontSize: 12.5 }}>Se citesc țevile tronsonului…</div>}
          {foto.stare === 'eroare' && <div style={{ color: G.red, fontSize: 12.5 }}>⚠ Datele tronsonului nu s-au putut citi: {foto.mesaj}</div>}
          {foto.stare === 'gata' && foto.sub?.stare === 'eroare' && <div style={{ color: G.yellow, fontSize: 12 }}>Registrul subtraversărilor nu s-a putut citi ({foto.sub.mesaj}): traversările se scriu de mână.</div>}
          {rezumat && (
            <div data-rezumat="1" style={{ border: `1px solid ${G.border}`, borderRadius: 10, padding: '10px 12px', marginBottom: 10 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Rezumat: {rezumat.nrPv} procese-verbale</div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <tbody>{rezumat.lista.flatMap((p, i) => [
                  <tr key={i} data-pv="1">
                    <td style={{ padding: '2px 6px', width: 30, color: G.dim }}>{i + 1}.</td>
                    <td style={{ padding: '2px 6px' }}>{p.traversare} · {p.km} · {p.mod}</td>
                    <td style={{ padding: '2px 6px' }}>{p.dimensiune}</td>
                    <td style={{ padding: '2px 6px', fontWeight: 700, textAlign: 'right' }}>{p.suduri}</td>
                  </tr>,
                  <tr key={`c${i}`} data-concluzie={i}>
                    <td />
                    <td colSpan={3} style={{ padding: '0 6px 6px', color: G.dim, fontSize: 11.5 }}>Concluzia: {p.concluzie}</td>
                  </tr>,
                ])}</tbody>
              </table>
              <div data-aparat="1" style={{ fontSize: 12, marginTop: 4 }}>Aparat: <b>{rezumat.aparat}</b>{rezumat.motivAparat ? ` — ${rezumat.motivAparat}` : ''}</div>
              {rezumat.avertismente.map((n, i) => <div key={i} style={{ fontSize: 11.5, color: G.yellow, marginTop: 4 }}>• {n}</div>)}
            </div>
          )}
        </>
      )}
      {oprit && baza.stare === 'gata' && foto.stare !== 'incarc' && <div data-oprit="1" style={{ fontSize: 12, color: G.yellow, marginBottom: 8 }}>{oprit}</div>}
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
