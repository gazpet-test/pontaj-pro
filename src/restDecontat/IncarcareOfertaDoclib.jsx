// ═══════════════════════════════════════════════════════════════════════════
// restDecontat/IncarcareOfertaDoclib.jsx — încărcarea ofertei din Doclib (un .xls pe deviz, se pot alege toate odată, peste 150) în
// „Rest de decontat” (BD 20270402a). Fișierele se citesc în browser (ofertaDoclib.js, fără servicii externe); NIMIC nu se scrie înainte de „Confirm”.
// Previzualizarea: câte devize, totalul general, totalul cheltuielilor directe, devizele nereconciliate, dublurile, fișierele necitite, pe obiect.
// Scrierea: câte un apel fn_executie_jurnal_oferta_confirma pe OBIECT (liniile prin RPC-ul existent al bazei, fn_rest_decontat_confirma_baza,
// în aceeași tranzacție cu totalurile devizelor: cheltuieli directe, indirecte, profit, total general). Fiecare obiect e atomic și idempotent
// (amprenta lotului = amprentele fișierelor): retrimiterea aceluiași obiect = „deja”. Între obiecte oferta poate rămâne parțială — ecranul
// arată exact ce obiecte s-au scris și reia de unde a rămas.
// Baza incompletă (deviz nereconciliat) se confirmă DOAR cu accept explicit cu motiv (serverul îl cere). O ofertă deja confirmată a obiectului
// se înlocuiește DOAR cu „înlocuiește” bifat (cele vechi trec în istoric, prin RPC-ul bazei).
// L05: rezultat necunoscut pe un obiect = oprire, conținutul lui rămâne înghețat; „Continuă” retrimite identic (aceeași amprentă, același
// conținut → „deja” dacă se scrisese). Un refuz dat înaintea căutării lotului (drept, formă) nu dovedește nimic după un rezultat necunoscut.
// ═══════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { parseOfertaDoclib } from './ofertaDoclib.js'
import { sha256Hex, clasificaEroare, indiciuRefuz } from './incarcareLogica.js'
import { fmtLei } from './IncarcareDocument.jsx'
import { previzualizareOferta, amprentaLot, payloadOfertaObiect, rezultatTrimitere } from './jurnalEcranLogica.js'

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
const ETICHETA = { ok: 'scris', deja: 'era deja scris', refuz: 'refuzat', necunoscut: 'rezultat necunoscut', trimite: 'se trimite…' }

export default function IncarcareOfertaDoclib({ proiectId, client = supabase, surse, surseVechi = false, onGata, onBlocat, onInchide }) {
  const pid = Number(proiectId)
  const [fisiere, setFisiere] = useState(null)  // null | { citire: n, din } | [{ nume, amprenta, oferta } | { nume, eroare }]
  const [inlocuieste, setInlocuieste] = useState(false)
  const [acceptIncomplet, setAcceptIncomplet] = useState(false)
  const [motiv, setMotiv] = useState('')
  const [stari, setStari] = useState({})        // obiect_k → { stare, mesaj }
  const [ruleaza, setRuleaza] = useState(false)
  const gen = useRef(0)
  const ocupat = useRef(false)
  const cereri = useRef(new Map())              // obiect_k → cererea înghețată (după prima trimitere, până la un rezultat dovedit)
  const necunoscut = useRef(new Set())          // obiectele cu un rezultat necunoscut anterior
  useEffect(() => () => { gen.current++ }, [])
  const areNecunoscut = Object.values(stari).some(s => s.stare === 'necunoscut')
  useEffect(() => { onBlocat?.(ruleaza || areNecunoscut) }, [ruleaza, areNecunoscut, onBlocat])
  useEffect(() => () => onBlocat?.(false), [onBlocat])

  const alege = async lista => {
    if (ruleaza || areNecunoscut) return
    const g = ++gen.current
    setStari({}); cereri.current = new Map(); necunoscut.current = new Set(); setInlocuieste(false); setAcceptIncomplet(false); setMotiv('')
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

  const prev = useMemo(() => (Array.isArray(fisiere) ? previzualizareOferta(fisiere, { ofertaExistenta: surse?.oferta || [], devizeExistente: surse?.devize || [] }) : null), [fisiere, surse])
  const cereInlocuire = !!prev?.obiecte.some(o => o.cere_inlocuire)
  const lipsa = []
  if (prev?.incomplet && (!acceptIncomplet || !motiv.trim())) lipsa.push('bifați acceptul pentru devizele nereconciliate și scrieți motivul')
  if (cereInlocuire && !inlocuieste) lipsa.push('bifați „înlocuiește” pentru obiectele care au deja ofertă confirmată')
  const poate = !!prev && prev.obiecte.length > 0 && !prev.blocaje.length && !lipsa.length && !surseVechi

  const trimite = async () => {
    if (ocupat.current || !prev) return
    if (!poate && !areNecunoscut && !Object.keys(stari).length) return
    ocupat.current = true
    const g = gen.current
    setRuleaza(true)
    try {
      for (const o of prev.obiecte) {
        const s0 = stari[o.obiect_k]?.stare
        if (s0 === 'ok' || s0 === 'deja') continue
        let c = cereri.current.get(o.obiect_k)
        if (!c) {
          const amprenta = await amprentaLot(o.amprente, sha256Hex)
          c = { p_proiect: pid, ...payloadOfertaObiect(o, { amprenta, inlocuieste: o.cere_inlocuire && inlocuieste, motiv: acceptIncomplet ? motiv : null }) }
          cereri.current.set(o.obiect_k, c)
        }
        if (g !== gen.current) return
        setStari(s => ({ ...s, [o.obiect_k]: { stare: 'trimite' } }))
        let r
        try { r = await client.rpc('fn_executie_jurnal_oferta_confirma', c) } catch (e) { r = e instanceof Error ? e : new Error(String(e)) }
        if (g !== gen.current) return
        const t = rezultatTrimitere(r, clasificaEroare)
        if (t.stare === 'necunoscut' || (t.stare === 'nedovedit' && necunoscut.current.has(o.obiect_k))) {
          necunoscut.current.add(o.obiect_k)
          setStari(s => ({ ...s, [o.obiect_k]: { stare: 'necunoscut', mesaj: t.mesaj } }))
          return                                   // oprire: omul decide (Continuă = retrimitere identică)
        }
        necunoscut.current.delete(o.obiect_k)
        if (t.stare === 'ok') { setStari(s => ({ ...s, [o.obiect_k]: { stare: t.data?.deja ? 'deja' : 'ok', data: t.data } })); continue }
        if (t.stare === 'scris') { setStari(s => ({ ...s, [o.obiect_k]: { stare: 'deja', mesaj: 'aceleași fișiere erau deja confirmate (cu alt motiv / altă opțiune)' } })); continue }
        // refuz (dovedit sau la prima încercare): cererea se poate reface după corectură
        cereri.current.delete(o.obiect_k)
        const ind = indiciuRefuz(String(r?.error?.message || ''), r?.error?.code)
        setStari(s => ({ ...s, [o.obiect_k]: { stare: 'refuz', mesaj: t.mesaj + (ind ? ` — ${ind}` : '') } }))
        return
      }
    } finally {
      ocupat.current = false
      if (g === gen.current) { setRuleaza(false); onGata?.(null) }
    }
  }

  const scrise = prev ? prev.obiecte.filter(o => ['ok', 'deja'].includes(stari[o.obiect_k]?.stare)).length : 0
  const toate = prev && scrise === prev.obiecte.length && prev.obiecte.length > 0
  const inceput = Object.keys(stari).length > 0
  return (
    <div style={{ background: G.card2, border: `1px solid ${G.blue}44`, borderRadius: 10, padding: '10px 12px', marginTop: 10 }} data-incarcare-oferta="1">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: G.text }}>📥 Oferta din Doclib (un .xls pe deviz)</div>
        {!ruleaza && !areNecunoscut && <button style={{ ...S.btn, marginLeft: 'auto', padding: '2px 10px' }} onClick={() => onInchide?.()}>Închide</button>}
      </div>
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
              {prev.nereconciliate.length} devize nereconciliate (suma articolelor ≠ totalurile devizului sau citire cu probleme):
              {prev.nereconciliate.slice(0, 15).map(n => <div key={n.fisier}>• {n.deviz_cod} ({n.fisier}): {n.prima || `${n.probleme} probleme`}</div>)}
            </div>
          )}
          <table style={{ borderCollapse: 'collapse', marginTop: 6, width: '100%' }}>
            <thead><tr><th style={S.th}>Obiect</th><th style={{ ...S.th, ...num }}>Devize</th><th style={{ ...S.th, ...num }}>Articole</th><th style={S.th}>În ERP acum</th><th style={S.th}>Stare</th></tr></thead>
            <tbody>{prev.obiecte.map(o => {
              const s = stari[o.obiect_k]
              return (
                <tr key={o.obiect_k} data-obiect={o.obiect_k}>
                  <td style={S.td}>{o.obiect_cod || '—'} <span style={{ color: G.muted }}>{o.obiect_nume || ''}</span>{o.incomplet && <span style={{ color: G.yellow }}> · nereconciliat</span>}</td>
                  <td style={{ ...S.td, ...num }}>{o.devize.length}</td>
                  <td style={{ ...S.td, ...num }}>{o.linii}</td>
                  <td style={S.td}>{o.confirmat_deja ? 'ofertă confirmată (se înlocuiește)' : o.are_oferta_veche ? 'ofertă veche (trece în istoric)' : '—'}</td>
                  <td style={{ ...S.td, color: s?.stare === 'refuz' ? G.red : s?.stare === 'necunoscut' ? G.yellow : s ? G.green : G.dim }} data-stare-obiect={s?.stare || ''}>{s ? ETICHETA[s.stare] : 'neconfirmat'}{s?.mesaj ? ` — ${s.mesaj}` : ''}</td>
                </tr>
              )
            })}</tbody>
          </table>
          {prev.blocaje.map(b => <div key={b} style={S.err}>{b}</div>)}
          {(prev.incomplet || cereInlocuire) && (
            <div style={{ margin: '8px 0' }}>
              {prev.incomplet && <label style={S.lbl}><input type="checkbox" aria-label="accept nereconciliate" disabled={ruleaza || inceput} checked={acceptIncomplet} onChange={e => setAcceptIncomplet(e.target.checked)} /> Accept devizele nereconciliate (baza rămâne marcată incompletă)</label>}
              {prev.incomplet && <label style={S.lbl}>Motiv: <input aria-label="motivul acceptului" disabled={ruleaza || inceput} value={motiv} onChange={e => setMotiv(e.target.value)} style={{ ...S.inp, minWidth: 320 }} /></label>}
              {cereInlocuire && <label style={S.lbl}><input type="checkbox" aria-label="înlocuiește oferta" disabled={ruleaza || inceput} checked={inlocuieste} onChange={e => setInlocuieste(e.target.checked)} /> Înlocuiește oferta deja confirmată a obiectelor marcate (cea veche trece în istoric)</label>}
            </div>
          )}
          {lipsa.length > 0 && <div style={{ fontSize: 12, color: G.dim }}>Înainte de confirmare: {lipsa.join('; ')}.</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
            {!inceput && <button style={{ ...S.btn, color: G.green, fontWeight: 700 }} disabled={!poate || ruleaza} onClick={trimite}>✓ Confirm oferta ({prev.obiecte.length} obiecte)</button>}
            {inceput && !toate && <button style={{ ...S.btn, color: G.yellow, fontWeight: 700 }} disabled={ruleaza} onClick={trimite}>{ruleaza ? 'Se trimite…' : areNecunoscut ? '↻ Continuă (retrimite identic)' : '↻ Continuă'}</button>}
            {inceput && <span style={{ fontSize: 12.5, color: G.muted }}>{scrise} din {prev.obiecte.length} obiecte scrise</span>}
          </div>
          {areNecunoscut && <div style={S.warn}>Rezultatul unui obiect nu se știe. Nu s-a pierdut nimic: „Continuă” retrimite același conținut (aceleași fișiere nu se scriu de două ori).</div>}
          {toate && <div style={S.ok} data-oferta-confirmata="1">Oferta a fost confirmată pe toate cele {prev.obiecte.length} obiecte.</div>}
        </div>
      )}
    </div>
  )
}
