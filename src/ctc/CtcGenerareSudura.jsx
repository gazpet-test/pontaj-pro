// ════════════════════════════════════════════════════════════════
// CtcGenerareSudura.jsx — fereastra „⚙ Generează din ERP” pe o poziție a cărții: „Tabel de execuție a sudurilor” / „Buletin de examinare vizuală (VT)”.
// Pașii: tronsonul din Execuție (propus după eticheta poziției, ales explicit) → citirea datelor ERP O DATĂ → rezumatul lipsurilor pe coloane (gol în ERP vs
// necitit) → „Generează ciorna” = PDF A4 din EXACT acea citire, atașat pe poziție ca ciornă (status „încărcat”, nu „verificat”), regenerarea înlocuiește
// doar ciorna generată. Fără semnături: rubricile rămân goale, se semnează pe hârtie (decizia owner-ului 07.12.2026).
// Dreptul: scrierea CTC pe carte (fn_ctc_carte_drept(carte, true)); necunoscut = butonul oprit, cu motiv (L18). L24: token de generație pe citire / acțiune.
// ════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { G, inputSt, btn, Modal } from './ctcUi.jsx'
import { TIPURI_GENERARE, propuneTronson, construiesteRanduri, rezumatLipsuri, decizieCiorna, antetDocument, dataSituatie } from './ctcGenerareSudura.js'
import { dreptGenerare, tronsoaneProiect, citesteFotografie, ataseazaCiorna } from './ctcGenerareSuduraDb.js'
import { genereazaPdfSudura } from './ctcGenerareSuduraPdf.js'

const unicNou = () => `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`

export default function CtcGenerareSudura({ carte, doc, tip, profile, onClose, onAtasat, genereazaPdf = genereazaPdfSudura }) {
  const [baza, setBaza] = useState({ stare: 'incarc' })   // { stare, drept, tronsoane, propunere, mesaj }
  const [tronsonId, setTronsonId] = useState(null)
  const [foto, setFoto] = useState({ stare: 'nimic' })    // { stare: nimic | incarc | gata | eroare, f, mesaj, tronsonId }
  const [lucru, setLucru] = useState(null)                // null | 'genereaza'
  const [eroare, setEroare] = useState(null)
  const gen = useRef(0)
  const viu = useRef(true)
  // setup-ul repune `viu` (StrictMode montează → demontează → montează): altfel a doua montare ar ignora toate citirile
  useEffect(() => { viu.current = true; return () => { viu.current = false; gen.current++ } }, [])

  // 1. dreptul + tronsoanele proiectului (o dată)
  useEffect(() => {
    if (carte?.proiect_id == null) { setBaza({ stare: 'eroare', mesaj: 'Cartea nu e legată de un proiect din Execuție: sudurile nu se pot citi din ERP.' }); return }
    let activ = true   // efectul curent (StrictMode / schimbarea cărții): doar ultimul publică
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

  // 2. citirea datelor ERP pe tronsonul ales (token de generație: o citire veche terminată după una nouă nu mai atinge ecranul)
  const tronson = useMemo(() => (baza.tronsoane || []).find(t => t.id === tronsonId) || null, [baza, tronsonId])
  const citeste = async (tr) => {
    const g = ++gen.current
    setEroare(null)
    if (!tr) { setFoto({ stare: 'nimic' }); return }
    setFoto({ stare: 'incarc', tronsonId: tr.id })
    try {
      const f = await citesteFotografie(supabase, { carte, tronson: tr })
      if (g !== gen.current) return
      setFoto({ stare: 'gata', f, tronsonId: tr.id })
    } catch (e) { if (g === gen.current) setFoto({ stare: 'eroare', mesaj: e?.message || String(e), tronsonId: tr.id }) }
  }
  useEffect(() => { if (baza.stare === 'gata') citeste(tronson) }, [tronson, baza.stare])   // eslint-disable-line react-hooks/exhaustive-deps

  const rez = useMemo(() => (foto.stare === 'gata' ? construiesteRanduri(foto.f) : null), [foto])
  const rezumat = useMemo(() => (rez ? rezumatLipsuri(tip, rez, foto.f) : null), [rez, tip, foto])
  const dec = decizieCiorna(doc, carte.id)
  const titlu = TIPURI_GENERARE[tip].titlu

  // motivul pentru care butonul e oprit (unul singur, cel mai important); null = se poate genera
  const oprit = baza.stare !== 'gata' ? 'se încarcă' : baza.drept === null ? 'Dreptul de scriere în cartea CTC / accesul la proiect nu s-a putut verifica: reîncearcă.'
    : baza.drept !== true ? 'Nu ai drept de editare în cartea CTC sau acces la proiectul ei în Execuție.' : !dec.permis ? dec.motiv : !tronson ? 'Alege tronsonul din Execuție.'
      : foto.stare !== 'gata' || foto.tronsonId !== tronson.id ? 'Datele tronsonului nu sunt încă citite.' : rezumat.gol ? 'Tronsonul nu are nicio sudură în ERP: documentul ar fi gol.' : null

  const genereaza = async () => {
    if (oprit || lucru) return
    const g = gen.current, f = foto.f, tr = tronson, randuri = rez.randuri
    // cererea e validă cât timp fereastra e deschisă și nu s-a ales alt tronson; verificată și după încărcare, înaintea scrierii rândului (L24)
    const esteValid = () => viu.current && g === gen.current
    setLucru('genereaza'); setEroare(null)
    try {
      const { blob, pagini } = await genereazaPdf({ tip, antet: antetDocument(carte, tr), randuri, situatie: dataSituatie(f.citit_la) })
      if (!esteValid()) return   // alt tronson ales / fereastra închisă: nu se atașează nimic
      const r = await ataseazaCiorna(supabase, { carteId: carte.id, doc, tip, tronsonCod: tr.cod, blob, nrPagini: pagini, profileId: profile?.id, unic: unicNou(), esteValid })
      if (viu.current) onAtasat?.(r.row, { pagini, avertisment: r.avertisment, inlocuit: r.inlocuit })
    } catch (e) {
      if (!viu.current) return   // fereastra închisă: niciun callback al ferestrei vechi
      setEroare(e?.message || String(e))
      if (e?.necunoscut || e?.conflict) onAtasat?.(null, { reincarca: true, mesaj: e.message })
    } finally { if (viu.current) setLucru(null) }
  }

  return (
    <Modal titlu={`⚙ ${titlu} — din ERP`} onClose={lucru ? () => {} : onClose} latime={780}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
        Poziția: <b style={{ color: G.text }}>{doc.denumire_document}</b>{doc.tronson ? ` · ${doc.tronson}` : ''}.<br />
        Documentul se generează din datele ERP ale tronsonului, cu rubricile de semnătură <b>goale</b> (se semnează pe hârtie). Ce nu există în ERP rămâne
        necompletat. PDF-ul se pune pe poziție ca <b>ciornă</b> (încărcat, neverificat).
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
          {foto.stare === 'incarc' && <div style={{ color: G.muted, fontSize: 12.5 }}>Se citesc sudurile tronsonului…</div>}
          {foto.stare === 'eroare' && <div style={{ color: G.red, fontSize: 12.5 }}>⚠ Datele tronsonului nu s-au putut citi: {foto.mesaj}</div>}
          {rezumat && (
            <div data-rezumat="1" style={{ border: `1px solid ${G.border}`, borderRadius: 10, padding: '10px 12px', marginBottom: 10 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Rezumatul lipsurilor pe tronson: {rezumat.total} suduri în document</div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <tbody>{rezumat.coloane.map(c => (
                  <tr key={c.cheie} data-coloana={c.cheie}>
                    <td style={{ padding: '3px 6px', width: '34%' }}>{c.eticheta}</td>
                    <td style={{ padding: '3px 6px', width: '20%', color: c.goale ? (c.necitit ? G.red : G.yellow) : G.green, fontWeight: 700 }}>
                      {c.goale ? `${c.goale} / ${c.total} goale` : 'complet'}
                    </td>
                    <td style={{ padding: '3px 6px', color: G.dim }}>{c.goale ? (c.motiv ? `necitit — ${c.motiv}` : 'lipsă în ERP: se completează de mână') : ''}</td>
                  </tr>
                ))}</tbody>
              </table>
              {rezumat.note.map((n, i) => <div key={i} style={{ fontSize: 11.5, color: G.yellow, marginTop: 4 }}>• {n}</div>)}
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
