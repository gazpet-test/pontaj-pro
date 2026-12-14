// ════════════════════════════════════════════════════════════════
// CtcFisaTaiere.jsx — fereastra „✂ Fișe tăiere țeavă” din cartea CTC (specificația docs/ctc/FISA_TAIERE_TEAVA.md). DOAR citire + descărcare (decizia 2):
// nicio scriere în BD / Storage. Citirea O DATĂ (izometria proiectului + registrul magaziei) → alegerea (un tronson sau o serie) → tabelul fișelor (L și sursa
// lui, restul, starea, semnalele) → PDF descărcat local. L24: fiecare încărcare are token + contextul; generarea ia o fotografie a intrărilor (fișele bifate,
// L-urile, numărul lucrării) și NU descarcă dacă ele s-au schimbat sau fereastra s-a închis între timp.
// ════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { G, inputSt, btn, Modal } from './ctcUi.jsx'
import { serieCanon } from '../izoDocumenteLogica.js'
import { construiesteFise, rezumatFise, parseazaLungimi, mmPozitiv, metriText } from './ctcFisaTaiere.js'
import { citesteDateTaiere } from './ctcFisaTaiereDb.js'
import { genereazaPdfFise, paginaFisaHtml } from './ctcFisaTaierePdf.js'
import { paginiCareNuIncap } from './ctcGenerarePvlaLiberPdf.js'

const SURSE = { magazie: 'magazie (1 potrivire vizibilă)', scrisa: 'scrisă', ambigua: 'ambiguă (mai multe în magazie)', necunoscuta: 'necunoscută (0 potriviri vizibile)', invalida: 'lungime invalidă în magazie' }
const STARI = { completa: ['completă', G.green], cu_lipsuri: ['cu lipsuri', G.yellow], blocata: ['blocată', G.red] }
const oraRo = (ms) => new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(ms))

export function descarcaBlob(blob, nume) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = nume
  document.body.appendChild(a); a.click(); document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export default function CtcFisaTaiere({ carte, onClose, citeste = citesteDateTaiere, genereazaPdf = genereazaPdfFise, masoara = paginiCareNuIncap, descarca = descarcaBlob }) {
  const [date, setDate] = useState({ stare: 'incarc' })
  const [alegere, setAlegere] = useState({ tronsonId: '', serie: '' })
  const [lScrise, setLScrise] = useState({})          // serieCanon → text scris de om
  const [lipire, setLipire] = useState({ text: '', erori: [], adaugate: null, straine: 0 })
  const [numarLucrare, setNumarLucrare] = useState('')
  const [debifate, setDebifate] = useState(() => new Set())
  const [lucru, setLucru] = useState(null)
  const [eroare, setEroare] = useState(null)
  const [masurare, setMasurare] = useState({ stare: 'gata', lungi: [] })
  const gen = useRef(0), tokMas = useRef(0), viu = useRef(true)
  useEffect(() => { viu.current = true; return () => { viu.current = false; gen.current++ } }, [])

  const incarca = async () => {
    const g = ++gen.current, ctx = carte?.proiect_id
    setDate({ stare: 'incarc' }); setEroare(null)
    try {
      const d = await citeste(supabase, carte?.proiect_id)
      if (g !== gen.current || !viu.current || ctx !== carte?.proiect_id) return
      setDate({ stare: 'gata', ...d })
    } catch (e) { if (g === gen.current && viu.current) setDate({ stare: 'eroare', mesaj: e?.message || String(e) }) }
  }
  useEffect(() => { incarca() }, [carte?.id, carte?.proiect_id])   // eslint-disable-line react-hooks/exhaustive-deps

  // schimbarea alegerii resetează imediat bifele (L24); invalidează și o generare în zbor
  const alege = (x) => { gen.current++; setAlegere(x); setDebifate(new Set()); setEroare(null) }

  const lMap = useMemo(() => {
    const m = new Map()
    for (const [s, t] of Object.entries(lScrise)) { const mm = mmPozitiv(t); if (mm != null) m.set(s, mm) }
    return m
  }, [lScrise])
  const lInvalide = useMemo(() => Object.entries(lScrise).filter(([, t]) => String(t).trim() && mmPozitiv(t) == null).map(([s]) => s), [lScrise])

  const serii = useMemo(() => {
    if (date.stare !== 'gata') return null
    if (alegere.serie.trim()) return new Set([serieCanon(alegere.serie)].filter(Boolean))
    if (!alegere.tronsonId) return new Set()
    const pe = new Set(date.pachete.filter(p => String(p.tronson_id) === String(alegere.tronsonId)).map(p => p.id))
    return new Set(date.randuri.filter(r => r.tip_rand === 'teava' && pe.has(r.pachet_id)).map(r => serieCanon(r.serie_unica)).filter(Boolean))
  }, [date, alegere])
  const rez = useMemo(() => (date.stare === 'gata' && serii ? construiesteFise({ ...date, lScrise: lMap, serii }) : { fise: [], faraSerie: 0 }), [date, serii, lMap])
  const rezumat = useMemo(() => rezumatFise(rez), [rez])
  // „bifată” = nedebifată de om (inclusiv o fișă blocată: blocarea NU o scoate tăcut din PDF, ci oprește generarea până o corectează sau o debifează omul)
  const bifateToate = useMemo(() => rez.fise.filter(f => !debifate.has(f.serie)), [rez, debifate])
  const bifate = useMemo(() => bifateToate.filter(f => f.stare !== 'blocata'), [bifateToate])
  const obiectiv = carte?.denumire_obiectiv || ''

  // măsurarea paginilor bifate (aceeași machetă ca PDF-ul), cu token
  useEffect(() => {
    const t = ++tokMas.current
    if (!bifate.length) { setMasurare({ stare: 'gata', lungi: [] }); return }
    setMasurare({ stare: 'masoara', lungi: [] })
    Promise.resolve().then(() => masoara(bifate.map(f => paginaFisaHtml(f, { numarLucrare, obiectiv }))))
      .then(nr => { if (t === tokMas.current && viu.current) setMasurare({ stare: 'gata', lungi: (nr || []).map(k => bifate[k - 1]?.serieAfisata).filter(Boolean) }) })
      .catch(() => { if (t === tokMas.current && viu.current) setMasurare({ stare: 'eroare', lungi: [] }) })
  }, [bifate, numarLucrare, obiectiv, masoara])

  const lipeste = () => {
    const p = parseazaLungimi(lipire.text)
    if (p.erori.length) { setLipire(x => ({ ...x, erori: p.erori, adaugate: 0 })); return }
    const prezente = new Set(rez.fise.map(f => f.serie))
    const straine = [...p.valori.keys()].filter(s => !prezente.has(s)).length
    // mm întregi → metri EXACȚI (până la 3 zecimale), fără rotunjire la cm (review #1422 cod P1: 12,401 nu devine 12,40)
    setLScrise(x => { const y = { ...x }; for (const [s, mm] of p.valori) y[s] = String(mm / 1000).replace('.', ','); return y })
    setLipire({ text: '', erori: [], adaugate: p.valori.size, straine })
  }

  // fotografia CURENTĂ a intrărilor (comparată după generare): orice schimbare de bife, L, număr sau alegere o modifică
  const refFoto = useRef('')
  refFoto.current = JSON.stringify({ s: bifate.map(f => f.serie), l: lScrise, n: numarLucrare, a: alegere })

  const blocateBifate = bifateToate.filter(f => f.stare === 'blocata')
  const oprit = date.stare !== 'gata' ? (date.stare === 'eroare' ? 'Citirea a eșuat: nicio fișă.' : 'se încarcă')
    : lipire.erori.length ? 'Lipirea lungimilor are linii respinse: corectează-le sau golește câmpul.'
      : lInvalide.length ? `Lungime scrisă invalidă la seria ${lInvalide[0]} (metri > 0).`
        : blocateBifate.length ? `Fișa ${blocateBifate[0].serieAfisata} e blocată (bucățile depășesc lungimea inițială): corectează L sau debifeaz-o.`
          : !bifate.length ? 'Alege un tronson sau o serie și bifează cel puțin o fișă.'
          : masurare.stare === 'masoara' ? 'se măsoară paginile'
            : masurare.lungi.length ? `Fișa ${masurare.lungi[0]} nu încape pe o pagină A4.` : null

  const genereaza = async () => {
    if (oprit || lucru) return
    const g = gen.current
    const foto = refFoto.current   // fotografia intrărilor la click
    const fise = bifate
    setLucru('genereaza'); setEroare(null)
    try {
      const { blob } = await genereazaPdf({ fise, numarLucrare, obiectiv })
      if (!viu.current || g !== gen.current || refFoto.current !== foto) {
        if (viu.current) setEroare('Datele s-au schimbat în timpul generării: generează din nou.')
        return
      }
      const nume = `CTC_Fise_taiere_${alegere.serie.trim() ? serieCanon(alegere.serie) : (date.tronsoane.find(t => String(t.id) === String(alegere.tronsonId))?.cod || 'tronson')}.pdf`
      descarca(blob, nume.replace(/[^A-Za-z0-9._-]+/g, '_'))
    } catch (e) { if (viu.current) setEroare(e?.message || String(e)) } finally { if (viu.current) setLucru(null) }
  }

  return (
    <Modal titlu="✂ Fișe evidență tăiere țeavă — din ERP" onClose={onClose} latime={980}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 10, lineHeight: 1.5 }}>
        O fișă pe țeavă (serie): bucățile montate din izometrie (pe toate tronsoanele), lungimea inițială (registrul magaziei sau scrisă aici), restul trecut
        <b> DEPOZIT</b>, sudurile „rândul anterior – rândul bucății”. Data, capetele (AD / DB) și semnăturile rămân <b>goale</b>. PDF-ul doar se <b>descarcă</b>.
      </div>
      {date.stare === 'incarc' && <div style={{ color: G.muted, fontSize: 12.5 }}>Se citesc izometria și registrul…</div>}
      {date.stare === 'eroare' && <div data-eroare-citire="1" style={{ color: G.red, fontSize: 12.5 }}>⚠ {date.mesaj}</div>}
      {date.stare === 'gata' && (
        <>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5, marginBottom: 8 }}>
            <b>Tronson:</b>
            <select data-tronson="1" value={alegere.tronsonId} disabled={!!lucru} onChange={e => alege({ tronsonId: e.target.value, serie: '' })} style={{ ...inputSt, width: 160, padding: '5px 8px' }}>
              <option value="">— alege —</option>
              {date.tronsoane.map(t => <option key={t.id} value={t.id}>{t.cod}</option>)}
            </select>
            <b>sau serie:</b>
            <input data-serie="1" value={alegere.serie} disabled={!!lucru} maxLength={40} placeholder="seria țevii" onChange={e => alege({ tronsonId: '', serie: e.target.value })} style={{ ...inputSt, width: 160, padding: '5px 8px' }} />
            <b>Nr. lucrare:</b>
            <input data-numar="1" value={numarLucrare} disabled={!!lucru} maxLength={60} onChange={e => setNumarLucrare(e.target.value)} style={{ ...inputSt, width: 140, padding: '5px 8px' }} />
            <span style={{ color: G.dim, fontSize: 11.5 }}>citit la {oraRo(date.cititLa)} · <a href="#" onClick={e => { e.preventDefault(); if (!lucru) incarca() }}>Recitește</a></span>
          </div>
          <div data-lipire="1" style={{ border: `1px solid ${G.border}`, borderRadius: 10, padding: '6px 10px', marginBottom: 8, fontSize: 12.5 }}>
            <b>Lipește lungimile inițiale</b> <span style={{ color: G.dim, fontSize: 11.5 }}>— o linie: serie TAB lungime (m)</span>
            <textarea data-lipire-text="1" rows={2} value={lipire.text} disabled={!!lucru} onChange={e => setLipire(x => ({ ...x, text: e.target.value, erori: e.target.value.trim() ? x.erori : [] }))} style={{ ...inputSt, width: '100%', boxSizing: 'border-box', fontFamily: 'monospace', fontSize: 12, marginTop: 4 }} />
            <button data-lipeste="1" onClick={lipeste} disabled={!!lucru || !lipire.text.trim()} style={btn(G.ctc)}>Adaugă</button>
            {lipire.adaugate != null && <span style={{ marginLeft: 8, fontSize: 11.5, color: lipire.erori.length ? G.yellow : G.dim }}>{lipire.erori.length ? `nimic adăugat: ${lipire.erori.length} linii respinse` : `${lipire.adaugate} lungimi adăugate${lipire.straine ? `, ${lipire.straine} serii nu au bucăți aici` : ''}`}</span>}
            {lipire.erori.map((e, i) => <div key={i} data-eroare-lipire={e.linie} style={{ fontSize: 11.5, color: G.yellow }}>• linia {e.linie}: {e.mesaj}</div>)}
          </div>
          {rez.fise.length > 0 && (
            <div style={{ maxHeight: 360, overflow: 'auto', border: `1px solid ${G.border}`, borderRadius: 10, marginBottom: 8 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead><tr style={{ color: G.dim, textAlign: 'left' }}><th style={{ padding: 4 }} /><th>Serie</th><th>Bucăți / tronsoane</th><th>L inițial</th><th>Sursa</th><th>Depozit</th><th>Stare</th></tr></thead>
                <tbody>{rez.fise.map(f => (
                  <tr key={f.serie} data-fisa={f.serie} style={{ borderTop: `1px solid ${G.border}` }}>
                    <td style={{ padding: 4 }}><input type="checkbox" data-bifa={f.serie} disabled={!!lucru} checked={!debifate.has(f.serie)}
                      onChange={e => setDebifate(x => { const y = new Set(x); e.target.checked ? y.delete(f.serie) : y.add(f.serie); return y })} /></td>
                    <td>{f.serieAfisata}</td>
                    <td>{f.bucati.length} · {f.tronsoane.join(', ')}<span data-stari-pachete={f.serie} style={{ color: G.dim }}> · pachete: {[...new Set(f.bucati.map(b => b.stare_pachet || 'fără stare'))].join(', ')}</span></td>
                    <td><input data-l={f.serie} value={lScrise[f.serie] ?? ''} placeholder={f.L.sursa === 'magazie' ? metriText(f.L.mm) : 'm'} disabled={!!lucru} maxLength={12}
                      onChange={e => setLScrise(x => ({ ...x, [f.serie]: e.target.value }))} style={{ ...inputSt, width: 70, padding: '3px 6px' }} /></td>
                    <td style={{ color: G.dim }}>{SURSE[f.L.sursa] || f.L.sursa}</td>
                    <td>{f.depozitMm != null ? `${metriText(f.depozitMm)}${f.restMic ? ' (rest sub 5 mm)' : ''}` : f.diferentaToleranta ? `— (+${f.diferentaToleranta} mm în toleranță)` : '—'}</td>
                    <td style={{ color: STARI[f.stare][1] }}>{STARI[f.stare][0]}{f.lipsuri.length ? `: ${f.lipsuri.join(', ')}` : ''}{f.blocata ? ': bucățile depășesc lungimea inițială' : ''}{f.semnale.length ? ` · ⚑ ${f.semnale.join('; ')}` : ''}</td>
                  </tr>))}</tbody>
              </table>
            </div>
          )}
          {serii && serii.size === 0 && (alegere.tronsonId || alegere.serie.trim()) && <div style={{ fontSize: 12.5, color: G.yellow, marginBottom: 8 }}>Nicio țeavă cu bucăți montate pentru alegerea făcută.</div>}
          {rez.fise.length > 0 && (
            <div data-rezumat="1" style={{ fontSize: 12, marginBottom: 8, lineHeight: 1.5 }}>
              <b>{rezumat.total} fișe</b> · {rezumat.complete} complete · {rezumat.cuLipsuri} cu lipsuri · {rezumat.blocate} blocate · {bifate.length} bifate
              {Object.entries(rezumat.lipsuriPeTip).map(([k, v]) => <span key={k}> · lipsă „{k}”: {v}</span>)}
              {rezumat.faraSerie > 0 && <div style={{ color: G.yellow }}>• {rezumat.faraSerie} bucăți din proiect nu au serie (nu intră în nicio fișă).</div>}
              {blocateBifate.length > 0 && <div style={{ color: G.yellow }}>• {blocateBifate.length} fișe blocate nu se pot genera.</div>}
              {masurare.stare === 'eroare' && <div style={{ color: G.yellow }}>• Paginile nu s-au putut măsura; verificarea se face oricum la generare.</div>}
              <div style={{ color: G.dim }}>Calculele sunt în mm; tipărirea rotunjește la cm, deci suma valorilor tipărite poate diferi ușor de TOTAL. Citirile nu sunt un instantaneu atomic: „Recitește” dacă s-a lucrat între timp.</div>
            </div>
          )}
        </>
      )}
      {oprit && date.stare === 'gata' && <div data-oprit="1" style={{ fontSize: 12, color: G.yellow, marginBottom: 8 }}>{oprit}</div>}
      {eroare && <div data-eroare="1" style={{ fontSize: 12, color: G.red, marginBottom: 8 }}>⚠ {eroare}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button onClick={onClose} style={btn(G.muted)}>Închide</button>
        <button data-genereaza="1" onClick={genereaza} disabled={!!oprit || !!lucru} style={{ ...btn(G.ctc, true), opacity: oprit || lucru ? 0.5 : 1 }}>{lucru ? 'Se generează…' : `⬇ Descarcă PDF (${bifate.length})`}</button>
      </div>
    </Modal>
  )
}
