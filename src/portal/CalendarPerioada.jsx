// Calendar de o lună pentru alegerea unei perioade (prima atingere = început, a doua = sfârșit). Logica e în portalLogica.js.
import { useState } from 'react'
import { G } from './portalStil.js'
import { grilaLuna, lunaVecina, alegeZi, inPerioada, LUNI, anDin } from './portalLogica.js'

const ZILE = ['L', 'Ma', 'Mi', 'J', 'V', 'S', 'D']

export default function CalendarPerioada({ azi, sel, onSel, anMin, anMax, dezactivat }) {
  const start = sel?.start || azi
  const [luna, setLuna] = useState({ an: anDin(start), luna: Number(start.slice(5, 7)) - 1 })
  const prev = lunaVecina(luna.an, luna.luna, -1), next = lunaVecina(luna.an, luna.luna, 1)
  const poatePrev = prev.an >= anMin, poateNext = next.an <= anMax
  const btn = ok => ({ background: 'transparent', border: `1px solid ${G.border2}`, color: ok ? G.text : G.dim, borderRadius: 8, padding: '6px 12px', fontSize: 18, cursor: ok ? 'pointer' : 'default', fontFamily: 'inherit' })
  return (
    <div style={{ background: G.surface, border: `1px solid ${G.border}`, borderRadius: 14, padding: 12, opacity: dezactivat ? 0.6 : 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <button type="button" aria-label="Luna anterioară" disabled={!poatePrev} onClick={() => poatePrev && setLuna(prev)} style={btn(poatePrev)}>‹</button>
        <div style={{ color: G.text, fontWeight: 700, fontSize: 16 }}>{LUNI[luna.luna]} {luna.an}</div>
        <button type="button" aria-label="Luna următoare" disabled={!poateNext} onClick={() => poateNext && setLuna(next)} style={btn(poateNext)}>›</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
        {ZILE.map((z, i) => <div key={z} style={{ textAlign: 'center', fontSize: 12, color: i >= 5 ? G.dim : G.muted, fontWeight: 700 }}>{z}</div>)}
        {grilaLuna(luna.an, luna.luna).flat().map(z => {
          const ales = inPerioada(sel, z.iso)
          const capat = z.iso === sel?.start || z.iso === sel?.sfarsit
          return (
            <button key={z.iso} type="button" disabled={dezactivat || !z.inLuna} onClick={() => onSel(alegeZi(sel, z.iso))}
              style={{
                padding: '10px 0', borderRadius: 8, fontSize: 15, fontFamily: 'inherit', cursor: z.inLuna && !dezactivat ? 'pointer' : 'default',
                border: z.iso === azi ? `1px solid ${G.blue}` : '1px solid transparent',
                background: capat ? G.blue : ales ? G.blue + '33' : 'transparent',
                color: !z.inLuna ? 'transparent' : capat ? '#0D1117' : z.weekend ? G.dim : G.text, fontWeight: capat ? 800 : 500,
              }}>{z.inLuna ? z.zi : '·'}</button>
          )
        })}
      </div>
    </div>
  )
}
