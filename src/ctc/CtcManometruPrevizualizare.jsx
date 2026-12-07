// ════════════════════════════════════════════════════════════════
// CtcManometruPrevizualizare.jsx — ce s-a citit din Excel-ul manometrului, ÎNAINTE de a genera diagrama (cerere din teren, 07.12.2026):
// intervalul, numărul de înregistrări, prima / ultima / minimul / maximul fiecărui canal, canalele neincluse, avertismentele (lipsuri, pauze, salturi,
// unități necunoscute) și imaginea paginii 1 așa cum va ieși în PDF. Doar afișare: generarea și încărcarea le face fereastra (CtcIncarcareModal).
// ════════════════════════════════════════════════════════════════
import { useMemo } from 'react'
import { G } from './ctcUi.jsx'
import { fmtMoment, fmtDurata, fmtDurataScurt, fmtNr, ETICHETA_MARIME, ziInCuvinte } from './ctcManometru.js'
import { previzualizarePagina1 } from './ctcManometruPdf.js'

const rand = { display: 'grid', gridTemplateColumns: '120px minmax(0,1fr)', gap: 8, fontSize: 12.5, padding: '2px 0' }

// canalele ignorate, comprimate: „CH3–CH16 fără date”
function textIgnorate(ignorate) {
  const fara = ignorate.filter(x => x.motiv === 'fara_date').map(x => x.nr).sort((a, b) => a - b)
  const grupe = []
  for (const n of fara) {
    const u = grupe[grupe.length - 1]
    if (u && n === u[1] + 1) u[1] = n; else grupe.push([n, n])
  }
  return grupe.map(([a, b]) => (a === b ? `CH${a}` : `CH${a}–CH${b}`)).join(', ')
}

export default function CtcManometruPrevizualizare({ citire, carte, unitate }) {
  const rez = citire?.stare === 'ok' ? citire.rez : null
  const imagine = useMemo(() => (rez ? previzualizarePagina1({ rez, carte, unitate }) : null), [rez, carte, unitate])
  if (!citire || citire.stare === 'incarc') return <div style={{ padding: 14, color: G.muted, fontSize: 12.5 }}>Se citește tabelul manometrului…</div>
  if (citire.stare === 'eroare') {
    return (
      <div style={{ background: G.red + '14', border: `1px solid ${G.red}55`, borderRadius: 8, padding: '10px 12px', marginBottom: 12, fontSize: 12.5, color: G.red, whiteSpace: 'pre-wrap' }}>
        ✕ {citire.mesaj}
      </div>
    )
  }
  const fara = textIgnorate(rez.ignorate)
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ background: G.card2, border: `1px solid ${G.border}`, borderRadius: 8, padding: '10px 12px', marginBottom: 10 }}>
        <div style={rand}><b>Început</b><span>{fmtMoment(rez.primulMs)} <span style={{ color: G.dim }}>({ziInCuvinte(rez.primulMs)})</span></span></div>
        <div style={rand}><b>Sfârșit</b><span>{fmtMoment(rez.sfarsitMs)} <span style={{ color: G.dim }}>({ziInCuvinte(rez.sfarsitMs)})</span></span></div>
        <div style={rand}><b>Durata</b><span>{fmtDurataScurt(rez.durata)} ({fmtDurata(rez.durata)})</span></div>
        <div style={rand}><b>Înregistrări</b><span>{rez.puncte.length}, la {fmtDurataScurt(rez.pas)}</span></div>
        {rez.canale.map((ch, i) => {
          const st = rez.statistici[i]
          return (
            <div key={ch.nr} style={rand} data-canal={ch.nr}>
              <b>{ETICHETA_MARIME[ch.marime]} CH{ch.nr}</b>
              <span>prima {fmtNr(st.prima.valoare)} · ultima {fmtNr(st.ultima.valoare)} · min {fmtNr(st.min.valoare)} · max {fmtNr(st.max.valoare)} {ch.um}
                {st.lipsa.length ? <span style={{ color: G.orange }}> · {st.lipsa.length} lipsă</span> : null}</span>
            </div>
          )
        })}
        {fara && <div style={{ ...rand, color: G.dim }}><b>Fără date</b><span>{fara} (neconectate, ignorate)</span></div>}
        <div style={{ ...rand, color: G.dim }}><b>Fișier</b><span style={{ overflowWrap: 'anywhere' }}>{rez.fisierNume}{rez.sha256 ? ` · SHA-256 ${rez.sha256.slice(0, 16)}…` : ''}</span></div>
      </div>
      {!!rez.avertismente.length && (
        <div data-avertismente="1" style={{ background: G.yellow + '14', border: `1px solid ${G.yellow}55`, borderRadius: 8, padding: '8px 12px', marginBottom: 10, fontSize: 12, color: G.yellow }}>
          {rez.avertismente.map((a, i) => <div key={i} style={{ padding: '2px 0' }}>⚠ {a.text}</div>)}
        </div>
      )}
      {!rez.sha256 && (
        <div style={{ fontSize: 11.5, color: G.orange, marginBottom: 8 }}>⚠ Amprenta fișierului (SHA-256) nu s-a putut calcula în acest browser: diagrama va avea doar numele fișierului sursă.</div>
      )}
      {imagine
        ? <img src={imagine} alt="Pagina 1 a diagramei" style={{ width: '100%', border: `1px solid ${G.border}`, borderRadius: 6, background: '#fff' }} />
        : <div style={{ fontSize: 11.5, color: G.dim }}>Previzualizarea paginii nu e disponibilă în acest browser (diagrama se generează la încărcare).</div>}
      <div style={{ fontSize: 11.5, color: G.dim, marginTop: 6 }}>
        PDF A4 peisaj: pagina cu diagrama + tabelul tuturor valorilor. Intră pe poziție ca ciornă nesemnată. Excel-ul nu se păstrează în arhiva cărții
        (arhiva primește doar PDF); numele și amprenta lui sunt tipărite pe diagramă — păstrează fișierul original.
      </div>
    </div>
  )
}
