// ═══════════════════════════════════════════════════════════════════════════
// PortalProbe.jsx — intrarea contului „teren” în ecranul Probe presiune din portal (20270307b: Probe prin funcții DEFINER pentru rolul teren;
// 20270307c: pozele prin funcția edge poze-upload). Butonul apare DOAR dacă serverul răspunde probe_teren_acces(true) = true (predicatul
// unic: dreptul Probe + cont teren eligibil + sesiunea de 15 minute); orice eroare / alt răspuns = fără buton (fail-closed, fără mesaj).
// Ecranul e cel de azi (ProbeTerenMobil), cu clientul portalului și pozele prin funcția edge (contul teren nu are drepturi Storage).
// Doar în portalul contului teren: conturile ERP intră în Probe din lansatorul /m, ca azi.
// ═══════════════════════════════════════════════════════════════════════════
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
// încărcat DOAR la deschiderea ecranului Probe: portalul nu aduce modulul (și clientul ERP pe care îl importă) dacă butonul nu e folosit
const ProbeTerenMobil = lazy(() => import('../ProbeTerenMobil.jsx'))

export const RPC_ACCES_PROBE = 'probe_teren_acces'
// (Jakarinos r1 P2, L18) răspunsul serverului: 'da' (true) / 'nu' (false, refuz legitim) / 'eroare' (rețea, eroare RPC, răspuns cu altă formă).
// Accesul rămâne ÎNCHIS la eroare, dar ecranul o arată distinct, cu reîncercare (nu e „fără drept”).
export function stareAccesProbe(res) {
  if (!res || res.error) return 'eroare'
  if (res.data === true) return 'da'
  if (res.data === false) return 'nu'
  return 'eroare'
}

// { stare: 'verificare' | 'da' | 'nu' | 'eroare', reincearca }. Un răspuns întârziat al altui client / al unei verificări vechi nu se aplică (L24).
export function useAccesProbe(client) {
  const [stare, setStare] = useState('nu')
  const [runda, setRunda] = useState(0)
  const gen = useRef(0)
  useEffect(() => {
    const g = ++gen.current
    if (!client) { setStare('nu'); return undefined }
    setStare('verificare')
    let viu = true
    Promise.resolve().then(() => client.rpc(RPC_ACCES_PROBE, { p_scriere: true }))
      .then(r => { if (viu && g === gen.current) setStare(stareAccesProbe(r)) }, () => { if (viu && g === gen.current) setStare('eroare') })
    return () => { viu = false }
  }, [client, runda])
  return { stare, reincearca: () => setRunda(n => n + 1) }
}

export function EcranProbePortal({ client, uid, onBack }) {
  return <Suspense fallback={<div style={{ color: '#8B949E', padding: 20 }}>Se încarcă…</div>}>
    <ProbeTerenMobil clientSupabase={client} profile={{ id: uid }} pozePrinEdge onBack={onBack} />
  </Suspense>
}
