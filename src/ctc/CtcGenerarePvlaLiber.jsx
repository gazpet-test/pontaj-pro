// ════════════════════════════════════════════════════════════════
// CtcGenerarePvlaLiber.jsx — fereastra „⚙ Din ERP” pe pozițiile PVLA cu texte PE RÂND („montaj fir conductă”, „tragere în gaura forată”), tipul dat de
// TIPURI_PVLA_LIBER (ctcGenerarePvlaLiber.js). Același tipar ca CtcGenerarePat.jsx (pat de pământ, neschimbat): tronsonul din Execuție → rândurile scrise
// sau LIPITE (7 câmpuri, TAB; lipirea atomică) → REZUMAT → „Generează ciorna PDF”, atașată pe poziție ca ciornă nesemnată (ataseazaCiorna: CAS, refuz pe
// document pus de om). Dreptul = dreptGenerare. L24: token de generație; la alt tronson tabelul se golește.
// ════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { G, inputSt, btn, Modal } from './ctcUi.jsx'
import { TIPURI_GENERARE, propuneTronson, decizieCiorna, antetDocument } from './ctcGenerareSudura.js'
import { dreptGenerare, tronsoaneProiect, ataseazaCiorna } from './ctcGenerareSuduraDb.js'
import { tronsonDinCod } from './ctcGenerareIzolatie.js'
import { CONFIG_PVLA_LIBER, randGolLiber, randNeatinsLiber, parseazaLipireLiber, valideazaRanduriLiber, rezumatLiber } from './ctcGenerarePvlaLiber.js'
import { eroarePlansa } from './ctcGenerarePat.js'
import { genereazaPdfLiber, paginiCareNuIncap, paginaPvLiberHtml } from './ctcGenerarePvlaLiberPdf.js'

const unicNou = () => `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
const tabelGol = (r) => r.length === 1 && randNeatinsLiber(r[0])

export default function CtcGenerarePvlaLiber({ tip, carte, doc, profile, onClose, onAtasat, genereazaPdf = genereazaPdfLiber, masoara = paginiCareNuIncap, cfg = CONFIG_PVLA_LIBER }) {
  const [randuri, setRanduri] = useState([randGolLiber()])
  const [lipire, setLipire] = useState({ text: '', erori: [], adaugate: null })
  const [baza, setBaza] = useState({ stare: 'incarc' })
  const [tronsonId, setTronsonId] = useState(null)
  // numărul proiectului și planșa comună: ERP nu le are (cartea CTC / tronsonul) → se scriu aici; lipsă = puncte + avertisment
  const [comune, setComune] = useState({ proiect: '', plansa: '' })
  const [semnatari, setSemnatari] = useState({ sefSantier: '', controlor: '' })   // doar numele, fără valori implicite
  const [lucru, setLucru] = useState(null)
  const [eroare, setEroare] = useState(null)
  const gen = useRef(0)
  const viu = useRef(true)
  useEffect(() => { viu.current = true; return () => { viu.current = false; gen.current++ } }, [])

  useEffect(() => {
    if (carte?.proiect_id == null) { setBaza({ stare: 'eroare', mesaj: 'Cartea nu e legată de un proiect din Execuție: tronsonul nu se poate alege.' }); return }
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

  const tronsonAnterior = useRef(null)
  useEffect(() => {
    gen.current++
    if (tronsonAnterior.current != null && tronsonAnterior.current !== tronsonId) { setRanduri([randGolLiber()]); setLipire({ text: '', erori: [], adaugate: null }) }
    tronsonAnterior.current = tronsonId
  }, [tronsonId])

  const tronson = useMemo(() => (baza.tronsoane || []).find(t => t.id === tronsonId) || null, [baza, tronsonId])
  const validare = useMemo(() => valideazaRanduriLiber(randuri), [randuri])
  const rezumat = useMemo(() => rezumatLiber({ validare, proiect: comune.proiect, plansa: comune.plansa }, cfg), [validare, comune, cfg])
  const dec = decizieCiorna(doc, carte.id)

  // măsurarea reală a paginilor (aceeași machetă ca PDF-ul), la fiecare schimbare a rândurilor / câmpurilor comune / numelor; rezultatul unei măsurări
  // vechi se ignoră (token). → { stare: 'gata' | 'masoara' | 'eroare', lungi: [numerele rândurilor din tabel] }
  const [masurare, setMasurare] = useState({ stare: 'gata', lungi: [] })
  const tokMas = useRef(0)
  useEffect(() => {
    const t = ++tokMas.current
    if (!tronson || !validare.ok.length) { setMasurare({ stare: 'gata', lungi: [] }); return }
    const ctx = { tronsonNr: tronsonDinCod(tronson.cod), proiect: comune.proiect, plansa: comune.plansa, obiectiv: antetDocument(carte, tronson).obiectiv, semnatari }
    setMasurare({ stare: 'masoara', lungi: [] })   // rezultatul vechi nu rămâne afișat cât se măsoară din nou (review #1420 r3)
    Promise.resolve().then(() => masoara(validare.ok.map(r => paginaPvLiberHtml(r, ctx, cfg))))
      .then(nr => { if (t === tokMas.current && viu.current) setMasurare({ stare: 'gata', lungi: (nr || []).map(k => validare.ok[k - 1]?.index + 1).filter(Boolean) }) })
      .catch(() => { if (t === tokMas.current && viu.current) setMasurare({ stare: 'eroare', lungi: [] }) })
  }, [validare, comune, semnatari, tronson, carte, cfg, masoara])

  const oprit = !tip || !TIPURI_GENERARE[tip] ? 'Tipul poziției nu e cunoscut.' : baza.stare !== 'gata' ? 'se încarcă'
    : baza.drept === null ? 'Dreptul de scriere în cartea CTC / accesul la proiect nu s-a putut verifica: reîncearcă.'
      : baza.drept !== true ? 'Nu ai drept de editare în cartea CTC sau acces la proiectul ei în Execuție.' : !dec.permis ? dec.motiv : !tronson ? 'Alege tronsonul din Execuție.'
        : lipire.erori.length ? 'Lipirea are linii respinse: corectează-le în câmp și apasă din nou „Adaugă din text” (sau golește câmpul).'
          : eroarePlansa(comune.plansa) ? `Planșa comună: ${eroarePlansa(comune.plansa)}.`
          : validare.erori.length ? `Rândul ${validare.erori[0].index + 1}: ${validare.erori[0].mesaj}.`
            : rezumat.gol ? 'Adaugă rândurile.' : null

  // lipirea e ATOMICĂ (ca la #1418): o singură linie respinsă = nimic adăugat, textul rămâne în câmp
  const lipeste = () => {
    const p = parseazaLipireLiber(lipire.text)
    if (p.erori.length) { setLipire(x => ({ ...x, erori: p.erori, adaugate: 0 })); return }
    if (p.randuri.length) setRanduri(x => (tabelGol(x) ? p.randuri : [...x, ...p.randuri]))
    setLipire({ text: '', erori: [], adaugate: p.randuri.length })
  }

  const genereaza = async () => {
    if (oprit || lucru) return
    const g = gen.current, tr = tronson, rs = validare.ok, sem = { ...semnatari }, c = { ...comune }
    const esteValid = () => viu.current && g === gen.current
    setLucru('genereaza'); setEroare(null)
    try {
      const { blob, pagini } = await genereazaPdf({ randuri: rs, tronsonNr: tronsonDinCod(tr.cod), proiect: c.proiect, plansa: c.plansa, obiectiv: antetDocument(carte, tr).obiectiv, semnatari: sem, cfg })
      if (!esteValid()) return
      const r = await ataseazaCiorna(supabase, { carteId: carte.id, doc, tip, tronsonCod: tr.cod, blob, nrPagini: pagini, profileId: profile?.id, unic: unicNou(), esteValid })
      if (viu.current) onAtasat?.(r.row, { pagini, avertisment: r.avertisment, inlocuit: r.inlocuit })
    } catch (e) {
      if (!viu.current) return
      setEroare(e?.message || String(e))
      if (e?.necunoscut || e?.conflict) onAtasat?.(null, { reincarca: true, mesaj: e.message })
    } finally { if (viu.current) setLucru(null) }
  }

  const schimba = (i, k, v) => setRanduri(x => x.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const eroareRand = (i) => validare.erori.find(e => e.index === i)?.mesaj
  const camp = (r, i, k, ph, w, max = 300) => (
    <input data-camp={k} placeholder={ph} value={r[k] ?? ''} disabled={!!lucru} maxLength={max ?? undefined} onChange={e => schimba(i, k, e.target.value)} style={{ ...inputSt, width: w, padding: '5px 8px', boxSizing: 'border-box' }} />
  )

  return (
    <Modal titlu={`⚙ ${TIPURI_GENERARE[tip]?.titlu || 'PVLA'} — din ERP`} onClose={lucru ? () => {} : onClose} latime={900}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
        Poziția: <b style={{ color: G.text }}>{doc.denumire_document}</b>{doc.tronson ? ` · ${doc.tronson}` : ''}.<br />
        Câte un proces-verbal de lucrări ce devin ascunse pe fiecare rând, în ordinea din tabel; faza, concluziile și „se poate trece la” se scriu pe fiecare rând
        (din evidențele șantierului). Rubricile de semnătură rămân <b>goale</b>; PDF-ul se pune pe poziție ca <b>ciornă</b> (încărcat, neverificat).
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
            <span style={{ fontWeight: 700 }}>Pe toate PV-urile:</span>
            <input data-comun="proiect" placeholder="Nr. proiect" value={comune.proiect} disabled={!!lucru} maxLength={60} onChange={e => setComune(x => ({ ...x, proiect: e.target.value }))} style={{ ...inputSt, width: 150, padding: '5px 8px' }} />
            <input data-comun="plansa" placeholder="Planșa comună" value={comune.plansa} disabled={!!lucru} onChange={e => setComune(x => ({ ...x, plansa: e.target.value }))} style={{ ...inputSt, width: 220, padding: '5px 8px' }} />
          </div>
          <div data-randuri="1" style={{ border: `1px solid ${G.border}`, borderRadius: 10, padding: '8px 10px', marginBottom: 10, fontSize: 12.5 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Rândurile (un PV pe rând)</div>
            {randuri.map((r, i) => (
              <div key={i} data-rand={i} style={{ marginBottom: 8, paddingBottom: 6, borderBottom: `1px dashed ${G.border}` }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ width: 22, color: G.dim }}>{i + 1}.</span>
                  {camp(r, i, 'data', 'Data', 120, 40)}
                  {camp(r, i, 'identificare', 'Identificare (între km… – km…)', 220)}
                  {camp(r, i, 'plansa', 'Planșa (gol = comună)', 170, null)}
                  {camp(r, i, 'numar', 'Nr. PV (opțional)', 100, 30)}
                  <button onClick={() => setRanduri(x => (x.length === 1 ? [randGolLiber()] : x.filter((_, j) => j !== i)))} disabled={!!lucru} style={btn(G.muted)}>✕</button>
                </div>
                <div style={{ marginLeft: 28, marginTop: 4, display: 'grid', gap: 4 }}>
                  {camp(r, i, 'faza', 'Faza din lucrare supusă verificării', '100%', 600)}
                  <textarea data-camp="concluzii" placeholder="Concluzii" value={r.concluzii ?? ''} disabled={!!lucru} maxLength={1200} rows={2}
                    onChange={e => schimba(i, 'concluzii', e.target.value)} style={{ ...inputSt, width: '100%', boxSizing: 'border-box', padding: '5px 8px' }} />
                  {camp(r, i, 'seTrece', 'Se poate trece la (opțional)', '100%', 300)}
                </div>
                {eroareRand(i) && !tabelGol(randuri) && <div data-eroare-rand={i} style={{ marginLeft: 28, fontSize: 11.5, color: G.yellow }}>{eroareRand(i)}</div>}
              </div>
            ))}
            <button onClick={() => setRanduri(x => [...x, randGolLiber()])} disabled={!!lucru} style={btn(G.ctc)}>+ Rând</button>
          </div>
          <div data-lipire="1" style={{ border: `1px solid ${G.border}`, borderRadius: 10, padding: '8px 10px', marginBottom: 10, fontSize: 12.5 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Lipește rânduri</div>
            <div style={{ fontSize: 11.5, color: G.dim, marginBottom: 4 }}>O linie pe PV, 7 câmpuri separate prin TAB (din tabel): data · faza · identificare · planșa (gol = comună) · concluzii · se poate trece la · număr. Textele pot conține „;” și „,”.</div>
            <textarea data-lipire-text="1" value={lipire.text} disabled={!!lucru} rows={4} onChange={e => setLipire(x => ({ ...x, text: e.target.value, erori: e.target.value.trim() ? x.erori : [] }))} style={{ ...inputSt, width: '100%', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 12 }} />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
              <button data-lipeste="1" onClick={lipeste} disabled={!!lucru || !lipire.text.trim()} style={btn(G.ctc)}>Adaugă din text</button>
              {lipire.adaugate != null && <span style={{ fontSize: 11.5, color: lipire.erori.length ? G.yellow : G.dim }}>{lipire.erori.length ? `nimic adăugat: ${lipire.erori.length} linii respinse (textul a rămas în câmp, corectează și apasă din nou)` : `${lipire.adaugate} rânduri adăugate`}</span>}
            </div>
            {lipire.erori.map((e, i) => <div key={i} data-eroare-lipire={e.linie} style={{ fontSize: 11.5, color: G.yellow }}>• linia {e.linie}: {e.mesaj}</div>)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap', fontSize: 12.5 }}>
            <span style={{ fontWeight: 700 }}>Pe PV (doar numele):</span>
            {cfg.semnatari.map(s => (
              <input key={s.cheie} data-semnatar={s.cheie} placeholder={s.eticheta.replace(/,$/, '')} value={semnatari[s.cheie] ?? ''} disabled={!!lucru} maxLength={40}
                onChange={e => setSemnatari(x => ({ ...x, [s.cheie]: e.target.value }))} style={{ ...inputSt, width: 200, padding: '5px 8px' }} />
            ))}
            <span style={{ fontSize: 11.5, color: G.dim }}>opțional — semnătura rămâne goală</span>
          </div>
          {!rezumat.gol && (
            <div data-rezumat="1" style={{ border: `1px solid ${G.border}`, borderRadius: 10, padding: '10px 12px', marginBottom: 10, fontSize: 12.5 }}>
              <div style={{ fontWeight: 700 }}>Rezumat: {rezumat.nrPv} procese-verbale{rezumat.cuPlansaProprie ? ` · ${rezumat.cuPlansaProprie} cu planșa lor` : ''}{rezumat.cuSeTrece ? ` · ${rezumat.cuSeTrece} cu „se poate trece la”` : ''}</div>
              {validare.erori.length > 0 && <div style={{ fontSize: 11.5, color: G.yellow, marginTop: 4 }}>• {validare.erori.length} rânduri incomplete (vezi tabelul): generarea e oprită până se completează sau se șterg.</div>}
              {rezumat.avertismente.map((n, i) => <div key={i} style={{ fontSize: 11.5, color: G.yellow, marginTop: 4 }}>• {n}</div>)}
              {masurare.lungi.length > 0 && <div data-prea-lung="1" style={{ fontSize: 11.5, color: G.yellow, marginTop: 4 }}>• Textul nu încape pe o pagină la rândurile {masurare.lungi.join(', ')} (măsurat pe pagină): scurtează-l, altfel generarea se oprește.</div>}
              {masurare.stare === 'eroare' && <div style={{ fontSize: 11.5, color: G.yellow, marginTop: 4 }}>• Paginile nu s-au putut măsura înainte de generare; verificarea se face oricum la generare.</div>}
            </div>
          )}
        </>
      )}
      {oprit && baza.stare === 'gata' && <div data-oprit="1" style={{ fontSize: 12, color: G.yellow, marginBottom: 8 }}>{oprit}</div>}
      {eroare && <div style={{ fontSize: 12, color: G.red, marginBottom: 8 }}>⚠ {eroare}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={onClose} disabled={!!lucru} style={btn(G.muted)}>Închide</button>
        <button data-genereaza="1" onClick={genereaza} disabled={!!oprit || !!lucru} style={{ ...btn(G.ctc, true), opacity: oprit || lucru ? 0.5 : 1 }}>
          {lucru ? 'Se generează…' : dec.inlocuieste ? '↻ Regenerează ciorna' : '⚙ Generează ciorna PDF'}
        </button>
      </div>
    </Modal>
  )
}
