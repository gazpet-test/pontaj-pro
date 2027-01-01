// ═══════════════════════════════════════════════════════════════════════════
// restDecontat/IncarcareOfertaDoclib.jsx — încărcarea ofertei din Doclib (un .xls pe deviz, se pot alege toate odată, peste 150) în
// „Rest de decontat” (BD 20270402a). Fișierele se citesc în browser (ofertaDoclib.js, fără servicii externe); NIMIC nu se scrie înainte de „Confirm”.
// Previzualizarea: câte devize, totalul general, totalul cheltuielilor directe, devizele nereconciliate, dublurile, fișierele necitite, pe obiect.
// Scrierea: câte un apel fn_executie_jurnal_oferta_confirma pe OBIECT (liniile prin RPC-ul existent al bazei, fn_rest_decontat_confirma_baza,
// în aceeași tranzacție cu totalurile devizelor: cheltuieli directe, indirecte, profit, total general). Fiecare obiect e atomic și idempotent
// (amprenta lotului = amprentele fișierelor): retrimiterea aceluiași obiect = „deja”. Între obiecte oferta poate rămâne parțială — ecranul
// arată exact ce obiecte s-au scris și reia de unde a rămas.
// Baza incompletă (deviz nereconciliat: citire cu probleme SAU totaluri care nu se leagă — regula serverului, reconciliereDeviz) se confirmă
// DOAR cu accept explicit cu motiv. O ofertă deja confirmată a obiectului se înlocuiește DOAR cu „înlocuiește” bifat.
// L05 (r2, review #1570):
//   * previzualizarea se ÎNGHEAȚĂ la prima trimitere, iar cererea fiecărui obiect rămâne înghețată până la un rezultat dovedit; recitirea
//     datelor proiectului (după fiecare obiect, după un timeout) NU demontează panoul (JurnalSantierSectiune păstrează starea veche);
//   * înaintea fiecărui obiect se scrie și se recitește o intrare în registrul browserului (cheia = proiect + amprenta lotului, cu opțiunile
//     trimise); eșec = nu se trimite; iese doar la rezultat dovedit;
//   * reconcilierea cu SERVERUL (loturile confirmate din fn_executie_jurnal_surse): un obiect ale cărui fișiere sunt deja pe server = „intrat”
//     (inclusiv după reîncărcarea paginii); o intrare rămasă fără lot pe server = rezultat necunoscut → „Continuă” retrimite IDENTIC, cu
//     opțiunile din registru. Alte fișiere pentru un obiect cu cerere nelămurită = blocat până omul alege acele fișiere sau renunță explicit.
// ═══════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { parseOfertaDoclib } from './ofertaDoclib.js'
import { sha256Hex, clasificaEroare, indiciuRefuz } from './incarcareLogica.js'
import { fmtLei } from './IncarcareDocument.jsx'
import {
  previzualizareOferta, amprentaLot, payloadOfertaObiect, rezultatTrimitere, citesteIntentiiOferta, scrieIntentieOferta, stergeIntentieOferta,
  stareObiecteOferta,
} from './jurnalEcranLogica.js'

const G = { card2: '#21262D', text: '#E6EDF3', muted: '#8B949E', dim: '#6E7681', border: '#30363D', blue: '#58A6FF',
  green: '#2EA043', yellow: '#D29922', orange: '#F0883E', red: '#F85149' }
const S = {
  btn: { background: 'transparent', border: `1px solid ${G.border}`, borderRadius: 6, color: G.blue, cursor: 'pointer', fontSize: 13, padding: '6px 12px', fontFamily: 'inherit' },
  inp: { background: '#161B22', border: `1px solid ${G.border}`, borderRadius: 6, color: G.text, fontSize: 12.5, padding: '5px 7px', fontFamily: 'inherit' },
  th: { textAlign: 'left', fontSize: 11, color: G.dim, padding: '4px 6px', borderBottom: `1px solid ${G.border}`, whiteSpace: 'nowrap' },
  td: { fontSize: 12, color: G.text, padding: '3px 6px', borderBottom: `1px solid ${G.border}`, verticalAlign: 'top' },
  err: { color: G.red, background: G.red + '14', border: `1px solid ${G.red}44`, borderRadius: 8, padding: '8px 12px', fontSize: 13, margin: '8px 0', whiteSpace: 'pre-wrap' },
  ok: { color: G.green, background: G.green + '14', border: `1px solid ${G.green}44`, borderRadius: 8, padding: '8px 12px', fontSize: 13, margin: '8px 0' },
  warn: { color: G.yellow, background: G.yellow + '14', border: `1px solid ${G.yellow}44`, borderRadius: 8, padding: '8px 12px', fontSize: 13, margin: '8px 0' },
  lbl: { fontSize: 12.5, color: G.muted, display: 'flex', gap: 6, alignItems: 'center', margin: '4px 0' },
}
const num = { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }
const ETICHETA = { ok: 'scris', deja: 'era deja scris', refuz: 'refuzat', necunoscut: 'rezultat necunoscut', trimite: 'se trimite…', blocat: 'blocat' }
const storageImplicit = () => { try { return globalThis.localStorage } catch { return null } }
const fmtLa = s => { const d = new Date(s); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest' }) }

export default function IncarcareOfertaDoclib({ proiectId, client = supabase, surse, surseVechi = false, onGata, onBlocat, onInchide, storage = storageImplicit() }) {
  const pid = Number(proiectId)
  const [fisiere, setFisiere] = useState(null)  // null | { citire: n, din } | [{ nume, amprenta, oferta } | { nume, eroare }]
  const [inlocuieste, setInlocuieste] = useState(false)
  const [acceptIncomplet, setAcceptIncomplet] = useState(false)
  const [motiv, setMotiv] = useState('')
  const [stari, setStari] = useState({})        // obiect_k → { stare, mesaj }
  const [ruleaza, setRuleaza] = useState(false)
  const [inghetat, setInghetat] = useState(null) // previzualizarea de la prima trimitere (nu se mai recalculează din datele recitite)
  const [amprente, setAmprente] = useState({})   // obiect_k → amprenta lotului (sha256 al amprentelor fișierelor)
  const [intentii, setIntentii] = useState(() => citesteIntentiiOferta(storage, pid))
  const gen = useRef(0)
  const ocupat = useRef(false)
  const cereri = useRef(new Map())              // obiect_k → cererea înghețată (după prima trimitere, până la un rezultat dovedit)
  const necunoscut = useRef(new Set())          // obiectele cu un rezultat necunoscut anterior (în sesiune sau din registru)
  useEffect(() => () => { gen.current++ }, [])
  const areNecunoscut = Object.values(stari).some(s => s.stare === 'necunoscut')
  useEffect(() => { onBlocat?.(ruleaza || areNecunoscut) }, [ruleaza, areNecunoscut, onBlocat])
  useEffect(() => () => onBlocat?.(false), [onBlocat])
  const reciteste = () => setIntentii(citesteIntentiiOferta(storage, pid))

  const alege = async lista => {
    if (ruleaza || areNecunoscut) return
    const g = ++gen.current
    setStari({}); cereri.current = new Map(); necunoscut.current = new Set(); setInghetat(null); setAmprente({})
    setInlocuieste(false); setAcceptIncomplet(false); setMotiv('')
    const fs = [...(lista || [])]
    if (!fs.length) { setFisiere(null); return }
    const out = []
    // unul câte unul (memoria browserului: peste 150 de fișiere), cu progres
    for (let i = 0; i < fs.length; i++) {
      if (g !== gen.current) return
      setFisiere({ citire: i + 1, din: fs.length })
      const f = fs[i]
      try {
        const buf = await f.arrayBuffer()
        const amprenta = await sha256Hex(buf)
        const oferta = await parseOfertaDoclib({ name: f.name, arrayBuffer: async () => buf })
        out.push({ nume: f.name, amprenta, oferta })
      } catch (e) { out.push({ nume: f.name, eroare: e?.message || String(e) }) }
    }
    if (g === gen.current) setFisiere(out)
  }

  const prevCurent = useMemo(() => (Array.isArray(fisiere) ? previzualizareOferta(fisiere, { ofertaExistenta: surse?.oferta || [], devizeExistente: surse?.devize || [] }) : null), [fisiere, surse])
  const prev = inghetat || prevCurent
  // amprentele loturilor depind doar de fișiere (nu de datele recitite)
  const semnAmprente = prevCurent ? prevCurent.obiecte.map(o => `${o.obiect_k}=${o.amprente.join(',')}`).join(';') : ''
  useEffect(() => {
    if (!prevCurent || inghetat) return undefined
    let viu = true
    ;(async () => {
      const m = {}
      for (const o of prevCurent.obiecte) m[o.obiect_k] = await amprentaLot(o.amprente, sha256Hex)
      if (viu) setAmprente(m)
    })()
    return () => { viu = false }
  }, [semnAmprente]) // eslint-disable-line react-hooks/exhaustive-deps

  const loturi = Array.isArray(surse?.loturi) ? surse.loturi : null
  const rc = useMemo(() => stareObiecteOferta({ obiecte: prev?.obiecte || [], amprente, loturi: loturi || [], intentii }), [prev, amprente, loturi, intentii])

  // reconcilierea cu serverul (doar pe date proaspete): intrările din registru găsite pe server ies; obiectele intrate = „era deja scris”;
  // cererile rămase fără lot pe server = rezultat necunoscut (retrimitere identică)
  useEffect(() => {
    if (surseVechi || !loturi || ruleaza) return
    if (rc.intrate.length) { for (const i of rc.intrate) stergeIntentieOferta(storage, pid, i.amprenta); reciteste() }
    if (!prev) return
    setStari(s => {
      let n = s
      const pune = (k, v) => { if (n === s) n = { ...s }; n[k] = v }
      for (const o of prev.obiecte) {
        const r = rc.pe_obiect[o.obiect_k], st = s[o.obiect_k]?.stare
        if (!r || st === 'trimite' || st === 'ok' || st === 'deja') continue
        if (r.server) {
          necunoscut.current.delete(o.obiect_k); cereri.current.delete(o.obiect_k)
          pune(o.obiect_k, { stare: 'deja', mesaj: r.server === 'activ' ? 'verificat pe server: aceste fișiere sunt confirmate' : 'verificat pe server: aceste fișiere au fost confirmate, apoi înlocuite' })
        } else if (r.intentie && !st) {
          necunoscut.current.add(o.obiect_k)
          pune(o.obiect_k, { stare: 'necunoscut', mesaj: `trimis pe ${fmtLa(r.intentie.la)}, rezultat necunoscut; serverul nu îl arată scris — „Continuă” îl retrimite identic` })
        }
      }
      return n
    })
  }, [rc, surseVechi, loturi, ruleaza, prev]) // eslint-disable-line react-hooks/exhaustive-deps

  const deTrimis = prev ? prev.obiecte.filter(o => !['ok', 'deja'].includes(stari[o.obiect_k]?.stare)) : []
  const fixata = o => cereri.current.has(o.obiect_k) || !!rc.pe_obiect[o.obiect_k]?.intentie
  const blocate = deTrimis.filter(o => rc.pe_obiect[o.obiect_k]?.alta)
  const cereInlocuire = deTrimis.some(o => o.cere_inlocuire && !fixata(o))
  const cereMotiv = deTrimis.some(o => o.incomplet && !fixata(o))
  const lipsa = []
  if (cereMotiv && (!acceptIncomplet || !motiv.trim())) lipsa.push('bifați acceptul pentru devizele nereconciliate și scrieți motivul')
  if (cereInlocuire && !inlocuieste) lipsa.push('bifați „înlocuiește” pentru obiectele care au deja ofertă confirmată')
  if (blocate.length) lipsa.push(`lămuriți întâi cererile anterioare ale obiectelor ${blocate.map(o => o.obiect_cod).join(', ')}`)
  const gataAmprente = !!prev && prev.obiecte.every(o => amprente[o.obiect_k])
  const poate = !!prev && deTrimis.length > 0 && !prev.blocaje.length && !lipsa.length && !surseVechi && !!loturi && gataAmprente

  const trimite = async () => {
    if (ocupat.current || !prev || !poate) return
    ocupat.current = true
    const g = gen.current
    const P = prev
    if (!inghetat) setInghetat(P)
    setRuleaza(true)
    try {
      for (const o of P.obiecte) {
        const k = o.obiect_k
        const s0 = stari[k]?.stare
        if (s0 === 'ok' || s0 === 'deja') continue
        const r0 = rc.pe_obiect[k]
        if (r0?.server) { setStari(s => ({ ...s, [k]: { stare: 'deja', mesaj: 'verificat pe server: aceste fișiere sunt confirmate' } })); continue }
        if (r0?.alta) { setStari(s => ({ ...s, [k]: { stare: 'blocat', mesaj: 'o cerere anterioară a obiectului (alte fișiere) are rezultat necunoscut' } })); return }
        let c = cereri.current.get(k)
        if (!c) {
          const amprenta = amprente[k]
          // retrimiterea unei cereri din registru: EXACT opțiunile trimise atunci
          const opt = r0?.intentie ? { inlocuieste: r0.intentie.inlocuieste, motiv: r0.intentie.motiv }
            : { inlocuieste: o.cere_inlocuire && inlocuieste, motiv: acceptIncomplet ? motiv : null }
          c = { p_proiect: pid, ...payloadOfertaObiect(o, { amprenta, ...opt }) }
          if (r0?.intentie) { c.p_inlocuieste = r0.intentie.inlocuieste; c.p_motiv = r0.intentie.motiv; necunoscut.current.add(k) }
          cereri.current.set(k, c)
        }
        // registrul ÎNAINTE de trimitere (scriere + recitire); eșec = nu se trimite
        if (!scrieIntentieOferta(storage, pid, { obiect_k: k, obiect_cod: o.obiect_cod, amprenta: c.p_amprenta, inlocuieste: c.p_inlocuieste, motiv: c.p_motiv, la: new Date().toISOString() })) {
          setStari(s => ({ ...s, [k]: { stare: 'refuz', mesaj: 'evidența trimiterii nu se poate păstra în acest browser (spațiul local e indisponibil): obiectul NU s-a trimis' } }))
          return
        }
        reciteste()
        if (g !== gen.current) return
        setStari(s => ({ ...s, [k]: { stare: 'trimite' } }))
        let r
        try { r = await client.rpc('fn_executie_jurnal_oferta_confirma', c) } catch (e) { r = e instanceof Error ? e : new Error(String(e)) }
        if (g !== gen.current) return                 // panou închis / alte fișiere: registrul rămâne, se lămurește la redeschidere
        const t = rezultatTrimitere(r, clasificaEroare)
        if (t.stare === 'necunoscut' || (t.stare === 'nedovedit' && necunoscut.current.has(k))) {
          necunoscut.current.add(k)
          setStari(s => ({ ...s, [k]: { stare: 'necunoscut', mesaj: t.mesaj } }))
          return                                   // oprire: omul decide (Continuă = retrimitere identică)
        }
        // rezultat dovedit: intrarea din registru iese
        stergeIntentieOferta(storage, pid, c.p_amprenta); reciteste()
        necunoscut.current.delete(k)
        if (t.stare === 'ok') { setStari(s => ({ ...s, [k]: { stare: t.data?.deja ? 'deja' : 'ok', data: t.data } })); continue }
        if (t.stare === 'scris') { setStari(s => ({ ...s, [k]: { stare: 'deja', mesaj: 'aceleași fișiere erau deja confirmate (cu alt motiv / altă opțiune)' } })); continue }
        // refuz (dovedit sau la prima încercare): cererea se poate reface după corectură
        cereri.current.delete(k)
        const ind = indiciuRefuz(String(r?.error?.message || ''), r?.error?.code)
        setStari(s => ({ ...s, [k]: { stare: 'refuz', mesaj: t.mesaj + (ind ? ` — ${ind}` : '') } }))
        return
      }
    } finally {
      ocupat.current = false
      // recitirea datelor proiectului (și după un rezultat necunoscut): panoul rămâne montat, cererile și progresul rămân
      if (g === gen.current) { setRuleaza(false); onGata?.(null) }
    }
  }

  // renunțarea explicită la o cerere nelămurită: doar pe date proaspete, când serverul NU are lotul ei
  const renunta = i => {
    if (surseVechi || !loturi || loturi.some(l => l.amprenta === i.amprenta)) return
    stergeIntentieOferta(storage, pid, i.amprenta); reciteste()
  }

  const scrise = prev ? prev.obiecte.filter(o => ['ok', 'deja'].includes(stari[o.obiect_k]?.stare)).length : 0
  const toate = prev && scrise === prev.obiecte.length && prev.obiecte.length > 0
  const inceput = !!inghetat
  const nelamurite = [...rc.orfane, ...blocate.map(o => rc.pe_obiect[o.obiect_k].alta)]
  return (
    <div style={{ background: G.card2, border: `1px solid ${G.blue}44`, borderRadius: 10, padding: '10px 12px', marginTop: 10 }} data-incarcare-oferta="1">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: G.text }}>📥 Oferta din Doclib (un .xls pe deviz)</div>
        {!ruleaza && !areNecunoscut && <button style={{ ...S.btn, marginLeft: 'auto', padding: '2px 10px' }} onClick={() => onInchide?.()}>Închide</button>}
      </div>
      {nelamurite.length > 0 && (
        <div style={S.warn} data-oferta-nelamurite={nelamurite.length}>
          Trimiteri anterioare cu rezultat necunoscut, pe care serverul nu le arată scrise:
          {nelamurite.map(i => (
            <div key={i.amprenta} style={{ marginTop: 4 }}>
              • obiectul {i.obiect_cod || i.obiect_k}, trimis pe {fmtLa(i.la)} — alegeți din nou ACELE fișiere (se retrimit identic, nu se pot scrie de două ori)
              {' '}<button style={{ ...S.btn, padding: '1px 8px', fontSize: 12 }} disabled={surseVechi || !loturi || ruleaza} onClick={() => renunta(i)}>Renunț la ea (serverul nu o are)</button>
            </div>
          ))}
        </div>
      )}
      <input type="file" multiple accept=".xls,.xlsx" aria-label="fișierele ofertei" disabled={ruleaza || areNecunoscut} onChange={e => alege(e.target.files)} />
      {fisiere && !Array.isArray(fisiere) && <div style={{ color: G.dim, fontSize: 13, padding: '6px 0' }}>Se citesc fișierele: {fisiere.citire} din {fisiere.din}…</div>}
      {surseVechi && prev && <div style={S.warn}>Datele proiectului se recitesc — confirmarea așteaptă datele noi.</div>}
      {prev && (
        <div style={{ marginTop: 8 }} data-previzualizare-oferta="1">
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 12.5, color: G.muted }}>
            <div>Devize: <strong style={{ color: G.text }} data-devize="1">{prev.devize}</strong></div>
            <div>Obiecte: <strong style={{ color: G.text }}>{prev.obiecte.length}</strong></div>
            <div>Total general: <strong style={{ color: G.text }} data-total-general="1">{prev.total_general == null ? `necunoscut (parțial ${fmtLei(prev.total_general_partial)})` : `${fmtLei(prev.total_general)} lei`}</strong></div>
            <div>Cheltuieli directe: <strong style={{ color: G.text }} data-total-directe="1">{prev.total_directe == null ? 'necunoscut' : `${fmtLei(prev.total_directe)} lei`}</strong></div>
            <div>Articole (suma valorilor): <strong style={{ color: G.text }}>{fmtLei(prev.total_articole)} lei</strong></div>
          </div>
          {prev.erori.length > 0 && <div style={S.err} data-erori-fisiere={prev.erori.length}>{prev.erori.length} fișiere necitite:{'\n'}{prev.erori.slice(0, 20).map(e => `• ${e.fisier}: ${e.motiv}`).join('\n')}{prev.erori.length > 20 ? '\n…' : ''}</div>}
          {prev.dubluri.length > 0 && <div style={prev.dubluri.some(d => d.blocheaza) ? S.err : S.warn} data-dubluri={prev.dubluri.length}>Dubluri:{'\n'}{prev.dubluri.slice(0, 20).map(d => `• ${d.fisier}: ${d.motiv}`).join('\n')}</div>}
          {prev.nereconciliate.length > 0 && (
            <div style={S.warn} data-nereconciliate={prev.nereconciliate.length}>
              {prev.nereconciliate.length} devize nereconciliate (citire cu probleme sau totalurile devizului nu se leagă — fără factor de indirecte + profit):
              {prev.nereconciliate.slice(0, 15).map(n => <div key={n.fisier}>• {n.deviz_cod} ({n.fisier}): {n.prima || `${n.probleme} probleme`}</div>)}
            </div>
          )}
          <table style={{ borderCollapse: 'collapse', marginTop: 6, width: '100%' }}>
            <thead><tr><th style={S.th}>Obiect</th><th style={{ ...S.th, ...num }}>Devize</th><th style={{ ...S.th, ...num }}>Articole</th><th style={S.th}>În ERP acum</th><th style={S.th}>Stare</th></tr></thead>
            <tbody>{prev.obiecte.map(o => {
              const s = stari[o.obiect_k]
              const cul = s?.stare === 'refuz' || s?.stare === 'blocat' ? G.red : s?.stare === 'necunoscut' ? G.yellow : s ? G.green : G.dim
              return (
                <tr key={o.obiect_k} data-obiect={o.obiect_k}>
                  <td style={S.td}>{o.obiect_cod || '—'} <span style={{ color: G.muted }}>{o.obiect_nume || ''}</span>{o.incomplet && <span style={{ color: G.yellow }}> · nereconciliat</span>}</td>
                  <td style={{ ...S.td, ...num }}>{o.devize.length}</td>
                  <td style={{ ...S.td, ...num }}>{o.linii}</td>
                  <td style={S.td}>{o.confirmat_deja ? 'ofertă confirmată (se înlocuiește)' : o.are_oferta_veche ? 'ofertă veche (trece în istoric)' : '—'}</td>
                  <td style={{ ...S.td, color: cul }} data-stare-obiect={s?.stare || ''}>{s ? ETICHETA[s.stare] : 'neconfirmat'}{s?.mesaj ? ` — ${s.mesaj}` : ''}</td>
                </tr>
              )
            })}</tbody>
          </table>
          {prev.blocaje.map(b => <div key={b} style={S.err}>{b}</div>)}
          {(cereMotiv || cereInlocuire) && (
            <div style={{ margin: '8px 0' }}>
              {cereMotiv && <label style={S.lbl}><input type="checkbox" aria-label="accept nereconciliate" disabled={ruleaza} checked={acceptIncomplet} onChange={e => setAcceptIncomplet(e.target.checked)} /> Accept devizele nereconciliate (baza rămâne marcată incompletă, fără factor de indirecte)</label>}
              {cereMotiv && <label style={S.lbl}>Motiv: <input aria-label="motivul acceptului" disabled={ruleaza} value={motiv} onChange={e => setMotiv(e.target.value)} style={{ ...S.inp, minWidth: 320 }} /></label>}
              {cereInlocuire && <label style={S.lbl}><input type="checkbox" aria-label="înlocuiește oferta" disabled={ruleaza} checked={inlocuieste} onChange={e => setInlocuieste(e.target.checked)} /> Înlocuiește oferta deja confirmată a obiectelor marcate (cea veche trece în istoric)</label>}
            </div>
          )}
          {lipsa.length > 0 && <div style={{ fontSize: 12, color: G.dim }}>Înainte de confirmare: {lipsa.join('; ')}.</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
            {!inceput && !toate && <button style={{ ...S.btn, color: G.green, fontWeight: 700 }} disabled={!poate || ruleaza} onClick={trimite}>{areNecunoscut ? '↻ Continuă (retrimite identic)' : `✓ Confirm oferta (${prev.obiecte.length} obiecte)`}</button>}
            {inceput && !toate && <button style={{ ...S.btn, color: G.yellow, fontWeight: 700 }} disabled={!poate || ruleaza} onClick={trimite}>{ruleaza ? 'Se trimite…' : areNecunoscut ? '↻ Continuă (retrimite identic)' : '↻ Continuă'}</button>}
            {(inceput || scrise > 0) && <span style={{ fontSize: 12.5, color: G.muted }} data-progres-oferta={scrise}>{scrise} din {prev.obiecte.length} obiecte scrise</span>}
          </div>
          {areNecunoscut && <div style={S.warn}>Rezultatul unui obiect nu se știe. Nu s-a pierdut nimic: „Continuă” retrimite același conținut (aceleași fișiere nu se scriu de două ori).</div>}
          {toate && <div style={S.ok} data-oferta-confirmata="1">Oferta a fost confirmată pe toate cele {prev.obiecte.length} obiecte.</div>}
        </div>
      )}
    </div>
  )
}
