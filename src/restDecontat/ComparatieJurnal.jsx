// ═══════════════════════════════════════════════════════════════════════════
// restDecontat/ComparatieJurnal.jsx — „📊 Comparația la o dată” (doar citire): pe tronson și pe tip de lucrare, revizuit / lucrat / decontat /
// de facturat; separat „de verificat” și „renunțat prin act, dar apare lucrat”; detaliul pe articol; export Excel.
// Sursele vin într-un singur instantaneu din BD (fn_executie_jurnal_surse): oferta din bază, totalurile devizelor Doclib (factorul), situațiile
// detaliate confirmate, jurnalul activ; modificările (NR / NCS / AA) citite SEPARAT din sursele lor (notele aprobate, actele active), pe
// cheie — ce nu se poate separa = revizuit necunoscut, cu motivul. Calculul: comparaLaData (jurnalOferta.js).
// Valorile sunt CHELTUIELI DIRECTE; coloana „cu indirecte + profit” apare doar unde factorul devizului e cunoscut (L18: necunoscut ≠ 0).
// ═══════════════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from 'react'
import { legaJurnalOferta, comparaLaData } from './jurnalOferta.js'
import { sursePentruComparatie, totaluriCuIndirecte } from './jurnalEcranLogica.js'
import { fmtLei, fmtCant } from './IncarcareDocument.jsx'
import { aziBucuresti } from '../hrDeciziiUtil.js'

const G = { card2: '#21262D', text: '#E6EDF3', muted: '#8B949E', dim: '#6E7681', border: '#30363D', blue: '#58A6FF',
  green: '#2EA043', yellow: '#D29922', orange: '#F0883E', red: '#F85149', purple: '#A371F7' }
const S = {
  btn: { background: 'transparent', border: `1px solid ${G.border}`, borderRadius: 6, color: G.blue, cursor: 'pointer', fontSize: 13, padding: '6px 12px', fontFamily: 'inherit' },
  inp: { background: '#161B22', border: `1px solid ${G.border}`, borderRadius: 6, color: G.text, fontSize: 12.5, padding: '5px 7px', fontFamily: 'inherit' },
  th: { textAlign: 'left', fontSize: 11, color: G.dim, padding: '5px 7px', borderBottom: `1px solid ${G.border}`, whiteSpace: 'nowrap' },
  td: { fontSize: 12.5, color: G.text, padding: '4px 7px', borderBottom: `1px solid ${G.border}`, verticalAlign: 'top' },
  err: { color: G.red, background: G.red + '14', border: `1px solid ${G.red}44`, borderRadius: 8, padding: '8px 12px', fontSize: 13, margin: '8px 0', whiteSpace: 'pre-wrap' },
  info: { color: G.muted, background: G.blue + '10', border: `1px solid ${G.blue}33`, borderRadius: 8, padding: '8px 12px', fontSize: 12.5, margin: '8px 0' },
}
const num = { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }
const COL = [['valoare_revizuita', 'Revizuit'], ['valoare_lucrata_in_limita', 'Lucrat'], ['valoare_decontata', 'Decontat'], ['valoare_nefacturata', 'De facturat']]
const LIMITA_DETALIU = 400

export default function ComparatieJurnal({ surse, codProiect = null, proiect = null }) {
  const [data, setData] = useState(() => aziBucuresti())
  const [filtru, setFiltru] = useState('de_facturat')
  const [text, setText] = useState('')
  const [exportBusy, setExportBusy] = useState(false)
  const [eroareExport, setEroareExport] = useState(null)
  const viu = useRef(true)
  useEffect(() => { viu.current = true; return () => { viu.current = false } }, [])
  const s = useMemo(() => sursePentruComparatie(surse), [surse])
  const legare = useMemo(() => (s.jurnal ? legaJurnalOferta(s.jurnal, s.oferte) : null), [s])
  const calc = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return { eroare: 'alegeți o dată' }
    try {
      const rez = comparaLaData({ oferte: s.oferte, legare, situatii: s.situatii, modificari: s.modificari, data })
      return { rez, cu: totaluriCuIndirecte(rez, s.oferte) }
    } catch (e) { return { eroare: e?.message || String(e) } }
  }, [s, legare, data])

  const rez = calc.rez
  const cu = calc.cu
  const vizibile = useMemo(() => {
    if (!rez) return []
    const L = rez.liste
    const set = filtru === 'toate' ? null : new Set(filtru === 'de_facturat' ? L.de_facturat : filtru === 'incerte' ? L.incerte : filtru === 'renuntat' ? L.renuntat_lucrat : filtru === 'fara_jurnal' ? L.fara_jurnal : L.lucrat_peste_revizuit)
    const t = text.trim().toUpperCase()
    return rez.articole.filter(a => (!set || set.has(a.cheie)) && (!t || `${a.cod} ${a.denumire} ${a.deviz_cod}`.toUpperCase().includes(t)))
  }, [rez, filtru, text])

  const exporta = async () => {
    if (!rez) return
    setExportBusy(true); setEroareExport(null)
    try {
      const { construiesteExportComparatie, numeFisierComparatie } = await import('./comparatieExport.js')
      const bytes = construiesteExportComparatie({ rez, cu, proiect: proiect || { cod_intern: codProiect }, jurnal: s.jurnal, generatLa: new Date().toLocaleString('ro-RO') })
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const a = document.createElement('a'); a.href = url; a.download = numeFisierComparatie(codProiect, data)
      document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch (e) { if (viu.current) setEroareExport(e?.message || String(e)) } finally { if (viu.current) setExportBusy(false) }
  }

  const randTotal = (cheie, et, t, c) => (
    <tr key={cheie} data-total-rand={cheie}>
      <td style={{ ...S.td, fontWeight: cheie === 'proiect' ? 700 : 400 }}>{et}</td>
      {COL.map(([k]) => <td key={k} style={{ ...S.td, ...num }}>{fmtLei(t[k])}{t[`${k}_incert`] ? <div style={{ fontSize: 10.5, color: G.yellow }}>+ {fmtLei(t[`${k}_incert`])} incert</div> : null}</td>)}
      <td style={{ ...S.td, ...num, color: t.valoare_renuntat_lucrat ? G.red : G.dim }}>{fmtLei(t.valoare_renuntat_lucrat)}</td>
      <td style={{ ...S.td, ...num, color: G.purple }} data-cu-indirecte={cheie}>{c && c.cunoscut ? fmtLei(c.valoare_nefacturata) : '—'}</td>
      <td style={{ ...S.td, ...num, color: t.incerte ? G.yellow : G.dim }}>{t.incerte}/{t.articole}</td>
    </tr>
  )
  const capTotal = prima => (
    <tr><th style={S.th}>{prima}</th>{COL.map(([k, e]) => <th key={k} style={{ ...S.th, ...num }}>{e}</th>)}<th style={{ ...S.th, ...num }}>Renunțat, dar lucrat</th>
      <th style={{ ...S.th, ...num }}>De facturat cu indirecte + profit</th><th style={{ ...S.th, ...num }}>Incerte</th></tr>
  )
  return (
    <div style={{ background: G.card2, border: `1px solid ${G.blue}44`, borderRadius: 10, padding: '10px 12px', marginTop: 10 }} data-comparatie="1">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: G.text }}>📊 Comparația la data</div>
        <input type="date" aria-label="data comparației" value={data} onChange={e => setData(e.target.value)} style={S.inp} />
        <button style={{ ...S.btn, marginLeft: 'auto' }} disabled={!rez || exportBusy} onClick={exporta}>{exportBusy ? 'Se pregătește…' : '⬇ Excel'}</button>
      </div>
      <div style={S.info} data-nota-directe="1">
        Valorile sunt <strong>cheltuieli directe</strong> (prețul unitar din ofertă, fără indirecte și profit). Coloana „cu indirecte + profit” apare doar pentru devizele
        încărcate din Doclib, unde se cunoaște totalul general; în rest „—”. Modificările (NR / NCS / AA) vin din ERP; fără ele, din coloanele jurnalului.
        {s.jurnal ? ` Jurnal: ${s.jurnal.fisier} (ultima zi ${s.jurnal.ultima_zi || '—'}).` : ' Niciun jurnal confirmat: lucratul e necunoscut.'}
      </div>
      {calc.eroare && <div style={S.err}>{calc.eroare}</div>}
      {eroareExport && <div style={S.err}>Export: {eroareExport}</div>}
      {rez && (
        <>
          {!rez.complet && (
            <div style={{ ...S.err, color: G.yellow, background: G.yellow + '14', borderColor: G.yellow + '44' }} data-incomplet={rez.motive_incomplet.length}>
              Comparația nu e completă:{'\n'}{rez.motive_incomplet.map(m => `• ${m}`).join('\n')}
            </div>
          )}
          {cu.devize_fara_factor.length > 0 && <div style={{ fontSize: 12, color: G.dim, margin: '4px 0' }}>Devize fără factor de indirecte + profit: {cu.devize_fara_factor.slice(0, 12).join(', ')}{cu.devize_fara_factor.length > 12 ? ' …' : ''}</div>}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', width: '100%', marginTop: 6 }} data-pe-tronson="1">
              <thead>{capTotal('Tronson')}</thead>
              <tbody>
                {rez.totaluri.pe_tronson.map(t => randTotal(t.id, `${t.obiect_cod || '—'} ${t.obiect_nume || ''}`, t, cu.pe_tronson.get(t.id)))}
                {rez.totaluri.proiect && randTotal('proiect', 'TOTAL PROIECT', rez.totaluri.proiect, cu.proiect)}
              </tbody>
            </table>
            <table style={{ borderCollapse: 'collapse', width: '100%', marginTop: 10 }} data-pe-tip="1">
              <thead>{capTotal('Tip de lucrare')}</thead>
              <tbody>{rez.totaluri.pe_tip_lucrare.map(t => randTotal(`tip:${t.id}`, t.tip_lucrare || '—', t, cu.pe_tip_lucrare.get(t.id)))}</tbody>
            </table>
          </div>
          {(() => {
            // o singură regulă: fiecare valoare pe articol e rotunjită la bani, totalurile = suma valorilor afișate; diferența față de suma
            // nerotunjită se spune (nu se ascunde)
            const d = [...(rez.totaluri.proiect?.diferente_rotunjire || []), ...(cu.proiect?.diferente_rotunjire || []).map(x => ({ ...x, camp: `${x.camp} (cu indirecte + profit)` }))]
            return d.length > 0 && (
              <div style={{ fontSize: 12, color: G.dim, margin: '4px 0' }} data-diferente-rotunjire={d.length}>
                Totalurile sunt suma valorilor pe articol rotunjite la bani. Fără rotunjire pe articol ar fi: {d.slice(0, 6).map(x => `${x.camp} ${fmtLei(x.nerotunjit)} (afișat ${fmtLei(x.afisat)})`).join('; ')}.
              </div>
            )
          })()}
          {rez.liste.modificari_nelegate.length > 0 && (
            <div style={{ ...S.err, color: G.yellow, background: G.yellow + '14', borderColor: G.yellow + '44' }} data-modificari-nelegate={rez.liste.modificari_nelegate.length}>
              Modificări (NR / NCS / AA) care nu intră în revizuit — revizuitul articolului e necunoscut:{'\n'}
              {rez.liste.modificari_nelegate.slice(0, 12).map(m => `• ${m.cheie || [m.obiect_cod, m.deviz_cod, m.cod].filter(Boolean).join(' · ') || '—'}: ${m.motiv}`).join('\n')}
              {rez.liste.modificari_nelegate.length > 12 ? '\n…' : ''}
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
            <div style={{ flex: '1 1 380px', background: '#1C2128', border: `1px solid ${G.orange}44`, borderRadius: 8, padding: '6px 10px' }} data-de-verificat={rez.liste.jurnal_de_verificat.length + rez.liste.incerte.length}>
              <div style={{ fontSize: 13, fontWeight: 700, color: G.orange }}>De verificat</div>
              <div style={{ fontSize: 12.5, color: G.muted }}>{rez.liste.jurnal_de_verificat.length} rânduri de jurnal nelegate de ofertă · {rez.liste.incerte.length} articole incerte · {rez.liste.decontat_nelegat.length} linii de situație fără articol</div>
              {rez.liste.jurnal_de_verificat.slice(0, 8).map(j => <div key={j.rand} style={{ fontSize: 12, color: G.text }}>rândul {j.rand} · {j.cod} — {j.motiv}</div>)}
            </div>
            <div style={{ flex: '1 1 380px', background: '#1C2128', border: `1px solid ${G.red}44`, borderRadius: 8, padding: '6px 10px' }} data-renuntat-lucrat={rez.liste.renuntat_lucrat.length}>
              <div style={{ fontSize: 13, fontWeight: 700, color: G.red }}>Renunțat prin act, dar apare lucrat</div>
              {!rez.liste.renuntat_lucrat.length && <div style={{ fontSize: 12.5, color: G.dim }}>niciunul</div>}
              {rez.liste.renuntat_lucrat.slice(0, 8).map(k => { const a = rez.articole.find(x => x.cheie === k); return <div key={k} style={{ fontSize: 12, color: G.text }}>{a.deviz_cod} · {a.cod} — lucrat {fmtCant(a.lucrat)} {a.um}</div> })}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 10 }}>
            <select aria-label="filtrul detaliului" value={filtru} onChange={e => setFiltru(e.target.value)} style={S.inp}>
              <option value="de_facturat">de facturat ({rez.liste.de_facturat.length})</option>
              <option value="incerte">incerte ({rez.liste.incerte.length})</option>
              <option value="renuntat">renunțat, dar lucrat ({rez.liste.renuntat_lucrat.length})</option>
              <option value="peste">lucrat peste revizuit ({rez.liste.lucrat_peste_revizuit.length})</option>
              <option value="fara_jurnal">fără rând în jurnal ({rez.liste.fara_jurnal.length})</option>
              <option value="toate">toate ({rez.articole.length})</option>
            </select>
            <input aria-label="caută în detaliu" placeholder="caută cod / denumire" value={text} onChange={e => setText(e.target.value)} style={{ ...S.inp, minWidth: 200 }} />
            <span style={{ fontSize: 12, color: G.dim }}>{vizibile.length} articole{vizibile.length > LIMITA_DETALIU ? ` (se arată primele ${LIMITA_DETALIU}; exportul le are pe toate)` : ''}</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 1100, marginTop: 6 }} data-detaliu="1">
              <thead><tr>
                <th style={S.th}>Deviz</th><th style={S.th}>Cod</th><th style={S.th}>Denumire</th><th style={S.th}>UM</th>
                <th style={{ ...S.th, ...num }}>Revizuit</th><th style={{ ...S.th, ...num }}>Lucrat</th><th style={{ ...S.th, ...num }}>Decontat</th>
                <th style={{ ...S.th, ...num }}>De facturat</th><th style={{ ...S.th, ...num }}>Lei (directe)</th><th style={S.th}>Semnale</th>
              </tr></thead>
              <tbody>{vizibile.slice(0, LIMITA_DETALIU).map(a => (
                <tr key={a.cheie} data-articol={a.cheie}>
                  <td style={{ ...S.td, whiteSpace: 'nowrap' }}>{a.obiect_cod} · {a.deviz_cod}</td>
                  <td style={{ ...S.td, fontFamily: 'monospace' }}>{a.cod}</td>
                  <td style={{ ...S.td, maxWidth: 360 }}>{a.denumire}</td>
                  <td style={S.td}>{a.um}</td>
                  <td style={{ ...S.td, ...num }}>{fmtCant(a.revizuit)}</td>
                  <td style={{ ...S.td, ...num }}>{fmtCant(a.lucrat)}</td>
                  <td style={{ ...S.td, ...num }}>{fmtCant(a.decontat)}</td>
                  <td style={{ ...S.td, ...num }}>{fmtCant(a.nefacturat)}</td>
                  <td style={{ ...S.td, ...num }}>{fmtLei(a.valoare_nefacturata)}</td>
                  <td style={{ ...S.td, fontSize: 11.5, color: G.muted, maxWidth: 360 }}>
                    {a.renuntat_lucrat && <span style={{ color: G.red }}>renunțat, dar lucrat · </span>}
                    {a.incert && <span style={{ color: G.yellow }}>incert: {[...a.oferta_incert, ...a.revizuit_incert, ...a.lucrat_incert, ...a.jurnal_incert, ...a.decontat_incert].slice(0, 2).join('; ') || 'revizuit necunoscut'} · </span>}
                    {a.avertismente.slice(0, 2).join('; ')}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
