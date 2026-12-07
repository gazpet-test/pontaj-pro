// CtcAutorizatii.jsx — CTC · „🪪 Autorizații pentru cartea tehnică” (TKT-2026-0389, migrarea 20261222b), doar citire.
// Autorizațiile SUDORILOR (valabile și expirate), cu câmpurile profesionale, pentru atașat la cartea tehnică — fără acces la modulul HR.
// Lista: RPC fn_ctc_autorizatii_sudori (dreptul CTC verificat în BD). Scanul: edge fn ctc-autorizatie-fisier (link de 60 s, doar pentru
// autorizații de sudor, cu fișierul pe autorizație). Dovada ținută doar în dosarul personal NU se deschide de aici: rândul spune să o
// atașeze HR la autorizație (r2). L24: încărcarea și cererea de scan au tokenuri de generație, invalidate la ieșirea din tab.
// 20270111a: a doua secțiune, „Firme de control nedistructiv” (SectiuneNdt, mai jos), în același stil.
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { G, inputSt, btn, btnMic } from './ctcUi.jsx'
import { STARI, stareScan, generatii, fmtZi, filtreaza, ordoneaza, clasificaEroare, incarcaAutorizatii, cereScan,
  STARI_NDT, stareScanNdt, filtreazaNdt, ordoneazaNdt, incarcaNdt } from './ctcAutorizatiiUtil.js'
import { poateScrie, registru, stocareLocala, utilizatorCurent, intentie, abandoneaza, decizieReconciliere } from './ctcNdtIncarcareUtil.js'
import CtcNdtFormular from './CtcNdtFormular.jsx'

const th = { textAlign: 'left', padding: '7px 8px', fontSize: 11, color: G.muted, fontWeight: 700, borderBottom: `1px solid ${G.border}`, whiteSpace: 'nowrap' }
const td = { padding: '7px 8px', fontSize: 12, borderBottom: `1px solid ${G.border}`, verticalAlign: 'top' }

export default function CtcAutorizatii() {
  const [rows, setRows] = useState([])
  const [stareInc, setStareInc] = useState('incarc')   // incarc | gata | fara_drept | neactivat | eroare
  const [mesaj, setMesaj] = useState('')
  const [text, setText] = useState('')
  const [stare, setStare] = useState('toate')
  const [inlocuite, setInlocuite] = useState(true)
  const [busy, setBusy] = useState(null)
  const [eroareScan, setEroareScan] = useState('')
  const [reload, setReload] = useState(0)
  // L24: un token pentru încărcare și unul pentru cererea de scan; demontarea le invalidează pe amândouă (un răspuns întârziat nu mai
  // scrie în stare și nu mai deschide un scan după ce utilizatorul a plecat din tab). Filtrele lucrează pe lista deja încărcată (fără cereri).
  const genIncarcare = useRef(null)
  const genScan = useRef(null)
  if (!genIncarcare.current) { genIncarcare.current = generatii(); genScan.current = generatii() }
  const ferestre = useRef(new Set())

  useEffect(() => {
    const gi = genIncarcare.current, gs = genScan.current
    const t = gi.nou()
    setStareInc('incarc'); setMesaj(''); setBusy(null)   // o cerere de scan rămasă de la generația veche nu mai blochează butoanele
    incarcaAutorizatii(supabase)
      .then(r => { if (!gi.eCurent(t)) return; setRows(r); setStareInc('gata') })
      .catch(e => { if (!gi.eCurent(t)) return; const c = clasificaEroare(e); setRows([]); setStareInc(c.tip); setMesaj(c.mesaj) })
    return () => {
      gi.invalideaza(); gs.invalideaza()
      for (const f of ferestre.current) f.close()
      ferestre.current.clear()
    }
  }, [reload])

  const vizibile = useMemo(() => ordoneaza(filtreaza(rows, { text, stare, inlocuite })), [rows, text, stare, inlocuite])
  const nr = useMemo(() => ({
    valabila: rows.filter(r => r.stare === 'valabila').length,
    expirata: rows.filter(r => r.stare === 'expirata').length,
    dosar: rows.filter(r => r.scan === 'dosar_personal').length,
  }), [rows])

  const deschide = async (r) => {
    const gs = genScan.current
    // fereastra se deschide sincron (altfel blocată de browser după await)
    const f = window.open('about:blank', '_blank')
    if (!f) { setEroareScan('Permite deschiderea unei file noi pentru scan.'); return }
    f.opener = null
    ferestre.current.add(f)
    const t = gs.nou()
    setBusy(r.id); setEroareScan('')
    try {
      const rez = await cereScan(supabase, r.id)
      if (!gs.eCurent(t) || f.closed) { f.close(); return }   // linkul nu se folosește dacă utilizatorul a plecat din tab
      if (rez.url) f.location.replace(rez.url)
      else { f.close(); setEroareScan(rez.eroare) }
    } catch (e) {
      f.close()
      if (gs.eCurent(t)) setEroareScan(e?.message || 'Scanul nu poate fi deschis.')
    } finally {
      ferestre.current.delete(f)
      if (gs.eCurent(t)) setBusy(null)
    }
  }

  return (
    <div style={{ padding: '18px 28px' }}>
      <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16, marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
          <h3 style={{ margin: 0, color: G.ctc }}>🪪 Autorizații pentru cartea tehnică</h3>
          <span style={{ fontSize: 12, color: G.muted }}>doar citire · sudori (angajați și personal extern)</span>
        </div>
        <div style={{ fontSize: 12, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
          Autorizațiile de sudor din evidența firmei, valabile și expirate, cu procedeul, diametrul și materialul. Scanul se deschide într-o filă
          nouă (link valabil un minut) și se poate atașa la cartea tehnică a lucrării.
        </div>

        {stareInc === 'gata' && (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
            <input value={text} onChange={e => setText(e.target.value)} placeholder="Caută: nume, nr. autorizație, procedeu, firmă…" style={{ ...inputSt, maxWidth: 320 }} />
            <select value={stare} onChange={e => setStare(e.target.value)} style={{ ...inputSt, width: 'auto' }}>
              <option value="toate">Toate ({rows.length})</option>
              <option value="valabila">Valabile ({nr.valabila})</option>
              <option value="expirata">Expirate ({nr.expirata})</option>
              <option value="fara_data">Fără dată de expirare</option>
            </select>
            <label style={{ fontSize: 12, color: G.muted, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={inlocuite} onChange={e => setInlocuite(e.target.checked)} /> și cele înlocuite de o reînnoire
            </label>
          </div>
        )}

        {stareInc === 'incarc' && <div style={{ color: G.muted }}>Se încarcă autorizațiile…</div>}
        {stareInc === 'fara_drept' && <div role="alert" style={{ color: G.red }}>{mesaj}</div>}
        {stareInc === 'neactivat' && <div style={{ color: G.yellow }}>{mesaj}</div>}
        {stareInc === 'eroare' && (
          <div role="alert" style={{ color: G.red }}>{mesaj} <button onClick={() => setReload(x => x + 1)} style={btnMic(G.red)}>Reîncearcă</button></div>
        )}
        {eroareScan && <div role="alert" style={{ color: G.red, marginBottom: 8 }}>{eroareScan}</div>}
        {stareInc === 'gata' && nr.dosar > 0 && (
          <div style={{ color: G.yellow, fontSize: 12, marginBottom: 8 }}>
            {nr.dosar === 1 ? 'O autorizație are' : `${nr.dosar} autorizații au`} scanul doar în dosarul personal al sudorului: nu se deschide de aici.
            Cere HR să-l atașeze la autorizație.
          </div>
        )}
        {stareInc === 'gata' && !rows.length && <div style={{ color: G.muted }}>Nicio autorizație de sudor în evidență.</div>}
        {stareInc === 'gata' && rows.length > 0 && !vizibile.length && <div style={{ color: G.muted }}>Nicio autorizație nu corespunde filtrelor.</div>}

        {stareInc === 'gata' && vizibile.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                {['Titular', 'Tip', 'Nr. autorizație', 'Emitent', 'Emisă', 'Expiră', 'Procedeu', 'Ø țeavă (mm)', 'Material', 'Stare', 'Scan'].map(h => <th key={h} style={th}>{h}</th>)}
              </tr></thead>
              <tbody>
                {vizibile.map(r => {
                  const st = STARI[r.stare] || { label: r.stare || '—', culoare: 'muted' }
                  const sc = stareScan(r.scan)
                  return (
                    <tr key={r.id} style={{ opacity: r.inlocuita ? 0.6 : 1 }}>
                      <td style={td}>
                        <b>{r.titular || '—'}</b>
                        {r.extern && <div style={{ fontSize: 11, color: G.muted }}>extern{r.firma ? ' · ' + r.firma : ''}</div>}
                      </td>
                      <td style={td}>{r.tip || '—'}{r.subcategorie ? <div style={{ fontSize: 11, color: G.muted }}>{r.subcategorie}</div> : null}</td>
                      <td style={td}>{r.numar_autorizatie || '—'}</td>
                      <td style={td}>{r.emitent || '—'}</td>
                      <td style={td}>{fmtZi(r.data_emitere)}</td>
                      <td style={td}>{r.fara_expirare ? 'fără expirare' : fmtZi(r.data_expirare)}</td>
                      <td style={td}>{r.procedeu_sudura || '—'}</td>
                      <td style={td}>{r.diametru_teava_mm ?? '—'}</td>
                      <td style={td}>{r.calitate_material || '—'}</td>
                      <td style={td}>
                        <span style={{ color: G[st.culoare] || G.muted, fontWeight: 700 }}>{st.label}</span>
                        {r.inlocuita && <div style={{ fontSize: 11, color: G.muted }}>înlocuită de o reînnoire</div>}
                      </td>
                      <td style={td}>
                        {sc.deschide ? (
                          <button disabled={busy !== null} onClick={() => deschide(r)} style={btnMic(G.blue)}>
                            {busy === r.id ? 'Se deschide…' : sc.text}
                          </button>
                        ) : (
                          <span style={{ fontSize: 11, color: r.scan === 'dosar_personal' ? G.yellow : G.muted, display: 'inline-block', maxWidth: 190 }}>{sc.text}</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <SectiuneNdt />
    </div>
  )
}

// ── Firmele de control nedistructiv (20270111a): documentele 'autorizatie_ndt' (același tabel ca Ofertare → Parteneri), fără acces la Ofertare.
//    Lista: RPC fn_ctc_autorizatii_ndt; scanul: aceeași funcție edge, ramura ndt_document_id (link de 60 s), butonul doar când are_fisier.
//    20270212a: cine are SCRIERE în CTC (owner / ctc editor / admin — fn_ctc_drept(true), aceeași funcție ca în BD) vede „+ Încarcă
//    autorizație” și „✏️” pe rând (corectură / fișier nou, fără ștergere). Viewer-ul nu vede butoanele (și BD-ul îl refuză oricum).
//    Dreptul necitit (eroare) ≠ fără drept (L18): fără butoane, cu mesaj. La deschidere, cererile rămase cu rezultat necunoscut în registrul
//    local se reconciliază cu serverul (fn_ndt_aut_intentie, L05).
//    L24: tokenuri proprii de generație (încărcare + scan + drept), invalidate la demontare; `client` / `stocare` doar pentru teste.
export function SectiuneNdt({ client = supabase, stocare }) {
  const [scriere, setScriere] = useState('verific')   // verific | da | nu | eroare
  const [formular, setFormular] = useState(null)      // null | { documentId: null | id }
  const [info, setInfo] = useState([])                // rezultatele reconcilierii cererilor rămase: { cheie, text, renunta }
  const [uid, setUid] = useState(null)                // contul logat (registrul local e separat pe cont)
  const [renuntBusy, setRenuntBusy] = useState(null)  // cheia la care „Renunță” așteaptă; resetată la fiecare generație nouă (ecran r4)
  const genDrept = useRef(null)
  if (!genDrept.current) genDrept.current = generatii()
  const [rows, setRows] = useState([])
  const [stareInc, setStareInc] = useState('incarc')   // incarc | gata | fara_drept | neactivat | eroare
  const [mesaj, setMesaj] = useState('')
  const [text, setText] = useState('')
  const [stare, setStare] = useState('toate')
  const [busy, setBusy] = useState(null)
  const [eroareScan, setEroareScan] = useState('')
  const [reload, setReload] = useState(0)
  const genIncarcare = useRef(null)
  const genScan = useRef(null)
  if (!genIncarcare.current) { genIncarcare.current = generatii(); genScan.current = generatii() }
  const ferestre = useRef(new Set())

  useEffect(() => {
    const gi = genIncarcare.current, gs = genScan.current
    const t = gi.nou()
    setStareInc('incarc'); setMesaj(''); setBusy(null)
    incarcaNdt(client)
      .then(r => { if (!gi.eCurent(t)) return; setRows(r); setStareInc('gata') })
      .catch(e => { if (!gi.eCurent(t)) return; const c = clasificaEroare(e); setRows([]); setStareInc(c.tip); setMesaj(c.mesaj) })
    return () => {
      gi.invalideaza(); gs.invalideaza()
      for (const f of ferestre.current) f.close()
      ferestre.current.clear()
    }
  }, [reload, client])

  // dreptul de scriere (aceeași funcție ca în BD), contul curent (registrul local e separat pe cont) și reconcilierea cererilor rămase
  //   (ecran r1 P1): stări acceptate EXPLICIT (decizieReconciliere); cheia iese doar la un rezultat dovedit; o încărcare neterminată
  //   („rezervat”) se închide doar prin renunțarea ATOMICĂ din BD (butonul „Renunță”), nu prin ștergerea cheii
  useEffect(() => {
    const gd = genDrept.current
    const t = gd.nou()
    // (ecran r4 P2) generația nouă eliberează și „Renunță”: un răspuns vechi e ignorat (token), deci starea lui ocupată nu trebuie să rămână
    setScriere('verific'); setInfo([]); setUid(null); setRenuntBusy(null)
    Promise.all([poateScrie(client), utilizatorCurent(client)]).then(async ([da, id]) => {
      if (!gd.eCurent(t)) return
      setUid(id)
      setScriere(da ? 'da' : 'nu')
      if (!da || !id) return
      const reg = registru(stocare ?? stocareLocala(), id)
      const note = []
      for (const c of reg.toate()) {
        const r = await intentie(client, c.cheie)
        if (!gd.eCurent(t)) return
        const d = decizieReconciliere(c, r)
        if (d.decizie === 'scoate') reg.scoate(c.cheie)
        note.push({ cheie: c.cheie, text: d.text, renunta: d.decizie === 'renunta' })
      }
      if (note.length) setInfo(note)
    }).catch(() => { if (gd.eCurent(t)) setScriere('eroare') })
    return () => gd.invalideaza()
  }, [client, stocare, reload])

  // renunțarea la o încărcare neterminată: atomic în BD; cheia iese doar la rezultatul dovedit (abandonat / aplicat)
  const renunta = async (cheie) => {
    if (renuntBusy) return
    const gd = genDrept.current, t = gd.nou()
    setRenuntBusy(cheie)
    // (ecran r3 P2) o promisiune respinsă = rezultat necunoscut (cheia rămâne), iar butonul se eliberează
    let r
    try { r = await abandoneaza(client, cheie) } catch (e) { r = { eroare: { cert: false, mesaj: e?.message || 'eroare de rețea' } } }
    finally { if (gd.eCurent(t)) setRenuntBusy(null) }
    if (!gd.eCurent(t)) return
    const reg = registru(stocare ?? stocareLocala(), uid)
    const x = r.data
    if (!r.eroare && x && (x.stare === 'abandonat' || x.stare === 'aplicat')) {
      reg.scoate(cheie)
      setInfo(l => l.map(n => (n.cheie === cheie ? { cheie, renunta: false, text: x.stare === 'aplicat' ? 'Încărcarea se încheiase între timp: s-a salvat.' : 'Ai renunțat; nimic salvat. Poți relua încărcarea.' } : n)))
      if (x.stare === 'aplicat') setReload(v => v + 1)
    } else {
      setInfo(l => l.map(n => (n.cheie === cheie ? { ...n, text: n.text + ' (renunțarea nu a putut fi confirmată acum: ' + (r.eroare?.mesaj || 'răspuns neașteptat') + ')' } : n)))
    }
  }

  const vizibile = useMemo(() => ordoneazaNdt(filtreazaNdt(rows, { text, stare })), [rows, text, stare])
  const nr = useMemo(() => ({
    valabil: rows.filter(r => r.stare === 'valabil').length,
    expirat: rows.filter(r => r.stare === 'expirat').length,
    necunoscut: rows.filter(r => r.stare === 'necunoscut').length,
  }), [rows])

  const deschide = async (r) => {
    const gs = genScan.current
    const f = window.open('about:blank', '_blank')
    if (!f) { setEroareScan('Permite deschiderea unei file noi pentru scan.'); return }
    f.opener = null
    ferestre.current.add(f)
    const t = gs.nou()
    setBusy(r.id); setEroareScan('')
    try {
      const rez = await cereScan(client, r.id, 'ndt')
      if (!gs.eCurent(t) || f.closed) { f.close(); return }
      if (rez.url) f.location.replace(rez.url)
      else { f.close(); setEroareScan(rez.eroare) }
    } catch (e) {
      f.close()
      if (gs.eCurent(t)) setEroareScan(e?.message || 'Scanul nu poate fi deschis.')
    } finally {
      ferestre.current.delete(f)
      if (gs.eCurent(t)) setBusy(null)
    }
  }

  return (
    <section style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 12, padding: 16, marginBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
        <h3 style={{ margin: 0, color: G.ctc }}>🔬 Firme de control nedistructiv</h3>
        <span style={{ fontSize: 12, color: G.muted }}>{scriere === 'da' ? 'încărcare și corectură' : 'doar citire'} · autorizațiile firmelor (RT, UT, PT, MT, VT)</span>
        <span style={{ flex: 1 }} />
        {scriere === 'da' && <button onClick={() => setFormular({ documentId: null })} style={btn(G.ctc, true)}>+ Încarcă autorizație</button>}
      </div>
      <div style={{ fontSize: 12, color: G.muted, marginBottom: 12, lineHeight: 1.5 }}>
        Autorizațiile firmelor care fac controlul nedistructiv, încărcate din CTC sau la firmă în Ofertare → Parteneri. Scanul se deschide într-o
        filă nouă (link valabil un minut) și se poate atașa la cartea tehnică a lucrării.
        {scriere === 'da' && ' Ștergerea unei autorizații se face din Ofertare.'}
      </div>
      {scriere === 'eroare' && (
        <div role="alert" style={{ color: G.yellow, fontSize: 12, marginBottom: 8 }}>
          Nu am putut verifica dreptul de încărcare. <button onClick={() => setReload(x => x + 1)} style={btnMic(G.yellow)}>Reîncearcă</button>
        </div>
      )}
      {info.length > 0 && (
        <div role="status" style={{ color: G.blue, fontSize: 12, marginBottom: 8 }}>
          {info.map(x => (
            <div key={x.cheie}>
              {x.text}
              {x.renunta && <button disabled={renuntBusy !== null} onClick={() => renunta(x.cheie)} style={{ ...btnMic(G.yellow), marginLeft: 6 }}>{renuntBusy === x.cheie ? 'Se renunță…' : 'Renunță'}</button>}
            </div>
          ))}
        </div>
      )}
      {formular && (
        <CtcNdtFormular client={client} stocare={stocare} uid={uid} documentId={formular.documentId} onInchide={() => { setFormular(null); setReload(x => x + 1) }}
          onSalvat={() => { setFormular(null); setReload(x => x + 1) }} />
      )}

      {stareInc === 'gata' && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <input value={text} onChange={e => setText(e.target.value)} placeholder="Caută: firmă, CUI, nr., emitent, metodă…" style={{ ...inputSt, maxWidth: 320 }} />
          <select value={stare} onChange={e => setStare(e.target.value)} style={{ ...inputSt, width: 'auto' }}>
            <option value="toate">Toate ({rows.length})</option>
            <option value="valabil">Valabile ({nr.valabil})</option>
            <option value="expirat">Expirate ({nr.expirat})</option>
            <option value="necunoscut">Valabilitate necunoscută ({nr.necunoscut})</option>
          </select>
        </div>
      )}

      {stareInc === 'incarc' && <div style={{ color: G.muted }}>Se încarcă autorizațiile firmelor…</div>}
      {stareInc === 'fara_drept' && <div role="alert" style={{ color: G.red }}>{mesaj}</div>}
      {stareInc === 'neactivat' && <div style={{ color: G.yellow }}>{mesaj}</div>}
      {stareInc === 'eroare' && (
        <div role="alert" style={{ color: G.red }}>{mesaj} <button onClick={() => setReload(x => x + 1)} style={btnMic(G.red)}>Reîncearcă</button></div>
      )}
      {eroareScan && <div role="alert" style={{ color: G.red, marginBottom: 8 }}>{eroareScan}</div>}
      {stareInc === 'gata' && !rows.length && (
        <div style={{ color: G.muted }}>
          {scriere === 'da' ? 'Nicio autorizație de firmă NDT în evidență: încarcă prima cu „+ Încarcă autorizație”.'
            : 'Nicio autorizație de firmă NDT în evidență (se adaugă din CTC de cei cu drept de scriere sau în Ofertare → Parteneri, la documentele firmei).'}
        </div>
      )}
      {stareInc === 'gata' && rows.length > 0 && !vizibile.length && <div style={{ color: G.muted }}>Nicio autorizație nu corespunde filtrelor.</div>}

      {stareInc === 'gata' && vizibile.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>
              {['Firmă', 'Nr. autorizație', 'Emitent', 'Metodă', 'Emisă', 'Valabilă până la', 'Stare', 'Scan', ...(scriere === 'da' ? [''] : [])].map(h => <th key={h || 'actiuni'} style={th}>{h}</th>)}
            </tr></thead>
            <tbody>
              {vizibile.map(r => {
                const st = STARI_NDT[r.stare] || { label: r.stare || '—', culoare: 'muted' }
                const sc = stareScanNdt(r.are_fisier)
                return (
                  <tr key={r.id}>
                    <td style={td}><b>{r.firma || '—'}</b>{r.cui ? <div style={{ fontSize: 11, color: G.muted }}>{r.cui}</div> : null}</td>
                    <td style={td}>{r.numar_document || '—'}</td>
                    <td style={td}>{r.emitent || '—'}</td>
                    <td style={td}>{r.metoda || '—'}</td>
                    <td style={td}>{fmtZi(r.data_emitere)}</td>
                    <td style={td}>{r.fara_expirare ? 'fără expirare' : fmtZi(r.data_valabilitate)}</td>
                    <td style={td}><span style={{ color: G[st.culoare] || G.muted, fontWeight: 700 }}>{st.label}</span></td>
                    <td style={td}>
                      {sc.deschide ? (
                        <button disabled={busy !== null} onClick={() => deschide(r)} style={btnMic(G.blue)}>
                          {busy === r.id ? 'Se deschide…' : sc.text}
                        </button>
                      ) : (
                        <span style={{ fontSize: 11, color: G.muted }}>{sc.text}</span>
                      )}
                    </td>
                    {scriere === 'da' && (
                      <td style={td}>
                        <button title="Corectează datele sau înlocuiește fișierul" aria-label={`Corectează ${r.numar_document || r.id}`}
                          onClick={() => setFormular({ documentId: r.id })} style={btnMic(G.ctc)}>✏️</button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
