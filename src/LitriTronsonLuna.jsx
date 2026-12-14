// Logistica → Arhivă alimentări → „Litri pe tronson / lună” (decizia owner-ului 08.12.2026).
// Din vederea v_logistica_litri_tronson_luna (agregat în BD, o singură definiție): pe șantier → tronson → litri și nr. de alimentări,
// cu rândurile „nu știu” și „necompletat” SEPARATE (nu adunate la un tronson, nu 0 — L18). Eroarea = mesaj vizibil, nu tabel gol.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { citesteLitriTronsonLuna, grupeazaRaportTronson } from './lib/tronsoaneAlimentari.js'

/** Luna curentă în România (L17: nu ziua UTC), 'AAAA-LL'. */
export function lunaCurentaRo(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit' }).formatToParts(d)
  return `${p.find(x => x.type === 'year').value}-${p.find(x => x.type === 'month').value}`
}

const fmtL = n => n.toLocaleString('ro-RO', { minimumFractionDigits: 1, maximumFractionDigits: 2 })

export default function LitriTronsonLuna({ supabase, sites, harta, santiereCuTronsoane, G, S }) {
  const [luna, setLuna] = useState(() => lunaCurentaRo())
  const [siteId, setSiteId] = useState('')
  const [stare, setStare] = useState({ tip: 'incarcare' })   // incarcare | ok (grupe) | lipsa | eroare (text)
  const gen = useRef(0)

  // șantierele cu tronsoane (citite o dată de pagină; un proiect poate avea mai multe șantiere), pentru filtrul opțional
  const santiere = [...(santiereCuTronsoane || [])]
    .map(id => ({ id, name: (sites || []).find(s => Number(s.id) === id)?.name || `Șantier #${id}` }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ro'))

  useEffect(() => {
    const g = ++gen.current   // L24: doar ultimul răspuns (luna / șantierul curente) se aplică
    setStare({ tip: 'incarcare' })
    citesteLitriTronsonLuna(supabase, luna, siteId ? Number(siteId) : null)
      .then(r => {
        if (g !== gen.current) return
        setStare(r.stare === 'lipsa' ? { tip: 'lipsa' } : { tip: 'ok', randuri: r.randuri })
      })
      .catch(e => { if (g === gen.current) setStare({ tip: 'eroare', text: e?.message || String(e) }) })
    return () => { gen.current++ }
  }, [supabase, luna, siteId])   // citirea depinde doar de lună / șantier (numele vin la afișare)

  // gruparea la afișare; un rând nevalid = eroare vizibilă (nu se ignoră)
  const afisare = useMemo(() => {
    if (stare.tip !== 'ok') return stare
    try { return { tip: 'ok', grupe: grupeazaRaportTronson(stare.randuri, harta, sites) } }
    catch (e) { return { tip: 'eroare', text: e?.message || String(e) } }
  }, [stare, harta, sites])

  const th = { padding: '8px 12px', textAlign: 'left', color: G.muted, fontWeight: 700, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.4px' }
  return (
    <div style={{ ...S.card, padding: '14px 18px' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: G.text }}>🧭 Litri pe tronson</span>
        <input type="month" aria-label="Luna" value={luna} onChange={e => e.target.value && setLuna(e.target.value)} style={{ ...S.input, padding: '6px 10px', fontSize: 12 }} />
        <select aria-label="Șantier" value={siteId} onChange={e => setSiteId(e.target.value)} style={{ ...S.input, padding: '6px 10px', fontSize: 12 }}>
          <option value="">Toate șantierele cu tronsoane</option>
          {santiere.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
        </select>
      </div>
      <div style={{ fontSize: 11, color: G.muted, marginBottom: 10, lineHeight: 1.4 }}>
        Raportul are filtrele lui (luna și șantierul de aici); filtrele arhivei de mai sus nu se aplică. „Nu știu” = ales în pagina QR sau scris în fișă;
        „Necompletat” = alimentare pe un șantier cu tronsoane fără nicio alegere. Ambele rămân separate, nu se împart pe tronsoane.
      </div>
      {afisare.tip === 'incarcare' && <div style={{ color: G.muted, fontSize: 13, padding: 12 }}>⏳ Se încarcă...</div>}
      {afisare.tip === 'lipsa' && <div style={{ color: G.muted, fontSize: 13, padding: 12 }}>Raportul pe tronsoane nu e încă disponibil.</div>}
      {afisare.tip === 'eroare' && <div role="alert" style={{ color: G.red, fontSize: 13, padding: 12 }}>⚠️ Raportul nu s-a putut încărca: {afisare.text}</div>}
      {afisare.tip === 'ok' && afisare.grupe.length === 0 && (
        <div style={{ color: G.muted, fontSize: 13, padding: 12 }}>Nicio alimentare pe șantierele cu tronsoane în luna aleasă.</div>
      )}
      {afisare.tip === 'ok' && afisare.grupe.map(gr => (
        <div key={gr.site_id} style={{ marginBottom: 14 }}>
          <div style={{ fontWeight: 700, color: G.text, fontSize: 13, marginBottom: 6 }}>
            📍 {gr.nume} <span style={{ color: G.muted, fontWeight: 400 }}>· {fmtL(gr.totalLitri)} L · {gr.totalNr} alimentări</span>
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${G.border}` }}>
                <th style={th}>Tronson</th>
                <th style={{ ...th, textAlign: 'right' }}>Litri</th>
                <th style={{ ...th, textAlign: 'right' }}>Nr. alimentări</th>
              </tr>
            </thead>
            <tbody>
              {gr.randuri.map(r => {
                const slab = r.stare !== 'tronson'
                return (
                  <tr key={r.cheie} style={{ borderBottom: `1px solid ${G.border}` }}>
                    <td style={{ padding: '6px 12px', color: slab ? G.yellow : G.text, fontStyle: slab ? 'italic' : 'normal' }}>{r.eticheta}</td>
                    <td style={{ padding: '6px 12px', textAlign: 'right', color: G.orange, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fmtL(r.litri)} L</td>
                    <td style={{ padding: '6px 12px', textAlign: 'right', color: G.text, fontVariantNumeric: 'tabular-nums' }}>{r.nr}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}
