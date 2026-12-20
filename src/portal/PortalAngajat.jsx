// ═══════════════════════════════════════════════════════════════════════════
// PortalAngajat.jsx — ce vede în /m un cont „teren” (portalul angajatului, F1b): doar Concediu și Observații.
// Contul teren nu are drepturi pe tabele (rolul „teren”, 20261118a): ecranele lui cheamă DOAR funcțiile fn_portal_* (lista din
// portalLogica.js, verificată de testul static). Fără pontaj, fără alte module. Până la F1c (login + hook de token) nu există conturi
// cu rolul „teren” activ, deci în producție acest ecran nu apare nimănui.
// ═══════════════════════════════════════════════════════════════════════════
import { useState } from 'react'
import { G, S } from './portalStil.js'
import PortalConcediu from './PortalConcediu.jsx'
import PortalObservatii from './PortalObservatii.jsx'
import { EcranProbePortal, useAccesProbe } from './PortalProbe.jsx'

// cuProbe (20270307c): doar portalul contului teren (PortalIntrare) arată și Probe presiune, dacă serverul confirmă dreptul; calea ERP nu
// (conturile ERP intră în Probe din lansatorul /m, ca azi).
export default function PortalAngajat({ client, uid, onIesire, cuProbe = false }) {
  const [vedere, setVedere] = useState('acasa')
  const probe = useAccesProbe(cuProbe === true ? client : null)
  const inapoi = () => setVedere('acasa')
  if (vedere === 'concediu') return <PortalConcediu client={client} uid={uid} onBack={inapoi} />
  if (vedere === 'observatii') return <PortalObservatii client={client} uid={uid} onBack={inapoi} />
  if (vedere === 'probe' && probe.stare === 'da') return <EcranProbePortal client={client} uid={uid} onBack={inapoi} />
  const buton = (icon, label, culoare, onClick) => (
    <button onClick={onClick} style={{
      background: G.surface, border: `1px solid ${G.border}`, borderLeft: `4px solid ${culoare}`, borderRadius: 16, padding: '26px 14px',
      minHeight: 130, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, color: G.text,
      fontFamily: 'inherit', cursor: 'pointer',
    }}>
      <span style={{ fontSize: 42 }}>{icon}</span>
      <span style={{ fontSize: 16, fontWeight: 700 }}>{label}</span>
    </button>
  )
  return (
    <div>
      <div style={{ textAlign: 'center', marginBottom: 24, marginTop: 12 }}>
        <div style={{ fontSize: 24, fontWeight: 800, color: G.text }}>Bine ai venit! 👋</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        {buton('🌴', 'Concediu', G.green, () => setVedere('concediu'))}
        {buton('📝', 'Observații', G.orange, () => setVedere('observatii'))}
        {probe.stare === 'da' && buton('🧪', 'Probe presiune', G.blue, () => setVedere('probe'))}
      </div>
      {probe.stare === 'eroare' && (
        <div style={{ ...S.eroare, marginTop: 14 }}>Nu am putut verifica accesul la Probe presiune.
          <button onClick={probe.reincearca} style={{ ...S.btnS, marginLeft: 8, padding: '4px 10px' }}>Reîncearcă</button></div>
      )}
      {onIesire && <div style={{ textAlign: 'center', marginTop: 30 }}><button onClick={onIesire} style={S.btnS}>Ieșire</button></div>}
    </div>
  )
}
