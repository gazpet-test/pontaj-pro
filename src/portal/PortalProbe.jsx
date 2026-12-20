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
export const arataProbe = res => !!res && !res.error && res.data === true

// starea butonului: null = se verifică / fără drept; true = arată butonul. Un răspuns întârziat al altui client nu se aplică (L24).
export function useAccesProbe(client) {
  const [arata, setArata] = useState(false)
  const gen = useRef(0)
  useEffect(() => {
    const g = ++gen.current
    setArata(false)
    if (!client) return undefined
    let viu = true
    Promise.resolve().then(() => client.rpc(RPC_ACCES_PROBE, { p_scriere: true }))
      .then(r => { if (viu && g === gen.current) setArata(arataProbe(r)) }, () => { if (viu && g === gen.current) setArata(false) })
    return () => { viu = false }
  }, [client])
  return arata
}

export function EcranProbePortal({ client, uid, onBack }) {
  return <Suspense fallback={<div style={{ color: '#8B949E', padding: 20 }}>Se încarcă…</div>}>
    <ProbeTerenMobil clientSupabase={client} profile={{ id: uid }} pozePrinEdge onBack={onBack} />
  </Suspense>
}
