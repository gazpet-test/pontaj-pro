// ════════════════════════════════════════════════════════════════
// CtcGenerarePat.jsx — fereastra „⚙ Din ERP” pe poziția „PVLA pat de pământ mărunțit” a cărții CTC (un PV de lucrări ce devin ascunse pe fiecare rând).
// Rândurile (data, identificarea, fir / subtraversare, obiectul, numărul) se scriu sau se LIPESC aici, din PV-urile de săpătură semnate (ERP nu are evidența
// șanțului); nu se salvează nicăieri în afara ciornei. Tiparul: CtcGenerareProtectie.jsx — tronsonul din Execuție (propus după eticheta poziției, ales
// explicit) → REZUMAT (câte PV-uri, pe fir / pe subtraversări, avertismente) → „Generează ciorna PDF”, atașată pe poziție ca ciornă nesemnată
// (ataseazaCiorna: CAS, refuz pe document pus de om). Dreptul = dreptGenerare (scriere CTC pe carte + acces la proiect). L24: token de generație.
// ════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { G, inputSt, btn, Modal } from './ctcUi.jsx'
import { TIPURI_GENERARE, propuneTronson, decizieCiorna, antetDocument } from './ctcGenerareSudura.js'
import { dreptGenerare, tronsoaneProiect, ataseazaCiorna } from './ctcGenerareSuduraDb.js'
import { tronsonDinCod } from './ctcGenerareIzolatie.js'
import { CONFIG_PAT, TIP_PAT, FELURI, randGol, randNeatins, eroarePlansa, parseazaLipire, valideazaRanduri, grosimeCm, rezumatPat } from './ctcGenerarePat.js'
import { genereazaPdfPat } from './ctcGenerarePatPdf.js'

const unicNou = () => `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
const tabelGol = (r) => r.length === 1 && randNeatins(r[0])

export default function CtcGenerarePat({ carte, doc, profile, onClose, onAtasat, genereazaPdf = genereazaPdfPat, cfg = CONFIG_PAT }) {
  const tip = TIP_PAT
  const [randuri, setRanduri] = useState([randGol()])
  const [lipire, setLipire] = useState({ text: '', erori: [], adaugate: null })
  const [baza, setBaza] = useState({ stare: 'incarc' })
  const [tronsonId, setTronsonId] = useState(null)
  // numărul proiectului și planșa: ERP nu le are azi (cartea CTC nu are câmpul, tronsonul din Execuție nu are planșa) → se scriu aici; lipsă = puncte + avertisment
  const [comune, setComune] = useState({ proiect: '', plansa: '', grosime: String(cfg.grosimeImplicita) })
  const [semnatari, setSemnatari] = useState({ sefSantier: '', controlor: '' })   // doar numele, tipărite sub rubrici; fără valori implicite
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

  // rândurile țin de tronson: la schimbarea tronsonului (după ce omul a ales unul) tabelul se golește, ca un PV să nu plece pe alt tronson (L24)
  const tronsonAnterior = useRef(null)
  useEffect(() => {
    gen.current++
    if (tronsonAnterior.current != null && tronsonAnterior.current !== tronsonId) { setRanduri([randGol()]); setLipire({ text: '', erori: [], adaugate: null }) }
    tronsonAnterior.current = tronsonId
  }, [tronsonId])

  const tronson = useMemo(() => (baza.tronsoane || []).find(t => t.id === tronsonId) || null, [baza, tronsonId])
  const validare = useMemo(() => valideazaRanduri(randuri), [randuri])
  const grosime = useMemo(() => grosimeCm(comune.grosime, cfg), [comune.grosime, cfg])
  const rezumat = useMemo(() => rezumatPat({ validare, proiect: comune.proiect, plansa: comune.plansa, grosime }), [validare, comune, grosime])
  const dec = decizieCiorna(doc, carte.id)

  const oprit = baza.stare !== 'gata' ? 'se încarcă' : baza.drept === null ? 'Dreptul de scriere în cartea CTC / accesul la proiect nu s-a putut verifica: reîncearcă.'
    : baza.drept !== true ? 'Nu ai drept de editare în cartea CTC sau acces la proiectul ei în Execuție.' : !dec.permis ? dec.motiv : !tronson ? 'Alege tronsonul din Execuție.'
      : lipire.erori.length ? 'Lipirea are linii respinse: corectează-le în câmp și apasă din nou „Adaugă din text” (sau golește câmpul).'
        : eroarePlansa(comune.plansa) ? `Planșa comună: ${eroarePlansa(comune.plansa)}.`
        : validare.erori.length ? `Rândul ${validare.erori[0].index + 1}: ${validare.erori[0].mesaj}.`
        : !grosime.ok ? grosime.mesaj
          : rezumat.gol ? 'Adaugă rândurile (din PV-urile de săpătură).' : null

  // lipirea e ATOMICĂ (review #1418): cu o singură linie respinsă nu se adaugă nimic și textul rămâne în câmp, ca după corectare să se relipească tot
  // o dată (fără rânduri dublate și fără un set incomplet generat între timp); fără erori, toate liniile intră și câmpul se golește
  const lipeste = () => {
    const p = parseazaLipire(lipire.text)
    if (p.erori.length) { setLipire(x => ({ ...x, erori: p.erori, adaugate: 0 })); return }
    if (p.randuri.length) setRanduri(x => (tabelGol(x) ? p.randuri : [...x, ...p.randuri]))
    setLipire({ text: '', erori: [], adaugate: p.randuri.length })
  }

  const genereaza = async () => {
    if (oprit || lucru) return
    const g = gen.current, tr = tronson, rs = validare.ok, sem = { ...semnatari }, c = { ...comune }, gr = grosime.valoare
    const esteValid = () => viu.current && g === gen.current
    setLucru('genereaza'); setEroare(null)
    try {
      const { blob, pagini } = await genereazaPdf({ randuri: rs, tronsonNr: tronsonDinCod(tr.cod), proiect: c.proiect, plansa: c.plansa, grosime: gr,
        obiectiv: antetDocument(carte, tr).obiectiv, semnatari: sem, cfg })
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

  return (
    <Modal titlu={`⚙ ${TIPURI_GENERARE[tip].titlu} — din ERP`} onClose={lucru ? () => {} : onClose} latime={860}>
      <div style={{ fontSize: 12.5, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
        Poziția: <b style={{ color: G.text }}>{doc.denumire_document}</b>{doc.tronson ? ` · ${doc.tronson}` : ''}.<br />
        Câte un proces-verbal de lucrări ce devin ascunse pe fiecare rând, în ordinea din tabel. Rândurile se iau din PV-urile de săpătură semnate (ERP nu are
        evidența șanțului). Rubricile de semnătură rămân <b>goale</b>; PDF-ul se pune pe poziție ca <b>ciornă</b> (încărcat, neverificat).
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
            <input data-comun="plansa" placeholder="Planșa comună" value={comune.plansa} disabled={!!lucru} onChange={e => setComune(x => ({ ...x, plansa: e.target.value }))} style={{ ...inputSt, width: 180, padding: '5px 8px' }} />
            <input data-comun="grosime" placeholder="Grosime pat (cm)" value={comune.grosime} disabled={!!lucru} maxLength={6} onChange={e => setComune(x => ({ ...x, grosime: e.target.value }))} style={{ ...inputSt, width: 70, padding: '5px 8px' }} />
            <span style={{ fontSize: 11.5, color: G.dim }}>cm grosime pat</span>
          </div>
          <div data-randuri="1" style={{ border: `1px solid ${G.border}`, borderRadius: 10, padding: '8px 10px', marginBottom: 10, fontSize: 12.5 }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Rândurile (un PV pe rând)</div>
            {randuri.map((r, i) => (
              <div key={i} data-rand={i} style={{ marginBottom: 6 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ width: 22, color: G.dim }}>{i + 1}.</span>
                  <input data-camp="data" placeholder="Data (27-29.04.2026)" value={r.data} disabled={!!lucru} maxLength={40} onChange={e => schimba(i, 'data', e.target.value)} style={{ ...inputSt, width: 140, padding: '5px 8px' }} />
                  <input data-camp="identificare" placeholder="între km10+000 – km10+850" value={r.identificare} disabled={!!lucru} maxLength={300} onChange={e => schimba(i, 'identificare', e.target.value)} style={{ ...inputSt, width: 230, padding: '5px 8px' }} />
                  <select data-camp="fel" value={r.fel} disabled={!!lucru} onChange={e => schimba(i, 'fel', e.target.value)} style={{ ...inputSt, width: 130, padding: '5px 8px' }}>
                    {Object.entries(FELURI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <input data-camp="numar" placeholder="Nr. PV (opțional)" value={r.numar} disabled={!!lucru} maxLength={30} onChange={e => schimba(i, 'numar', e.target.value)} style={{ ...inputSt, width: 110, padding: '5px 8px' }} />
                  <input data-camp="plansa" placeholder="Planșa (gol = comună)" value={r.plansa ?? ''} disabled={!!lucru} onChange={e => schimba(i, 'plansa', e.target.value)} style={{ ...inputSt, width: 150, padding: '5px 8px' }} />
                  <button onClick={() => setRanduri(x => (x.length === 1 ? [randGol()] : x.filter((_, j) => j !== i)))} disabled={!!lucru} style={btn(G.muted)}>✕</button>
                </div>
                {r.fel === 'subtraversare' && (
                  <input data-camp="obiect" placeholder="obiectul (ex. tubul de protecție DN… și conducta Dn… care formează subtraversarea drum …)" value={r.obiect} disabled={!!lucru} maxLength={300}
                    onChange={e => schimba(i, 'obiect', e.target.value)} style={{ ...inputSt, width: 'calc(100% - 40px)', marginLeft: 28, marginTop: 4, padding: '5px 8px' }} />
                )}
                {eroareRand(i) && !tabelGol(randuri) && <div data-eroare-rand={i} style={{ marginLeft: 28, fontSize: 11.5, color: G.yellow }}>{eroareRand(i)}</div>}
              </div>
            ))}
            <button onClick={() => setRanduri(x => [...x, randGol()])} disabled={!!lucru} style={btn(G.ctc)}>+ Rând</button>
          </div>
          <div data-lipire="1" style={{ border: `1px solid ${G.border}`, borderRadius: 10, padding: '8px 10px', marginBottom: 10, fontSize: 12.5 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Lipește rânduri</div>
            <div style={{ fontSize: 11.5, color: G.dim, marginBottom: 4 }}>O linie pe PV, câmpurile separate prin TAB (din tabel) sau „;”: data ; identificare ; fel (fir / subtraversare, gol = fir) ; obiect ; număr ; planșă (gol = cea comună)</div>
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
              <div style={{ fontWeight: 700 }}>Rezumat: {rezumat.nrPv} procese-verbale ({rezumat.peFir} pe fir, {rezumat.peSubtraversari} pe subtraversări){rezumat.grosime != null ? ` · pat ${String(rezumat.grosime).replace('.', ',')} cm` : ''}{rezumat.cuPlansaProprie ? ` · ${rezumat.cuPlansaProprie} cu planșa lor` : ''}</div>
              {validare.erori.length > 0 && <div style={{ fontSize: 11.5, color: G.yellow, marginTop: 4 }}>• {validare.erori.length} rânduri incomplete (vezi tabelul): generarea e oprită până se completează sau se șterg.</div>}
              {rezumat.avertismente.map((n, i) => <div key={i} style={{ fontSize: 11.5, color: G.yellow, marginTop: 4 }}>• {n}</div>)}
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
