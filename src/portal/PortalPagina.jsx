// PortalPagina.jsx — ambalajul ecranului de activare / intrare al angajatului (F1d) cu dependențele reale: fabrica clientului portalului
// (un client NOU la fiecare intrare, sesiune doar în memorie, portalClient.js), edge-ul portal-acces (fetch fără sesiune), localStorage-ul
// telefonului (doar cheia + id-ul dispozitivului + numele), codul din adresa QR (preluat și șters din adresă în main.jsx, înaintea telemetriei).
// Fără citiri de tabele.
import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { G } from './portalStil.js'
import PortalIntrare from './PortalIntrare.jsx'
import { creeazaSesiunePortal, revocaAccesPortal, urlPortalAcces, cheiePublica } from './portalClient.js'
import { apelPortalAcces, codDinAdresa, MESAJE } from './portalIntrareLogica.js'

const stocareTelefon = () => { try { return globalThis.localStorage || null } catch { return null } }

export default function PortalPagina({ dupaActivare = null }) {
  const loc = useLocation()
  const [cod] = useState(() => codDinAdresa())
  const [storage] = useState(stocareTelefon)
  const trimite = corp => apelPortalAcces(corp, { url: urlPortalAcces(), cheiePublica: cheiePublica() })
  return (
    <div style={{ minHeight: '100vh', background: G.bg, padding: '20px 16px', maxWidth: 520, margin: '0 auto', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' }}>
      <PortalIntrare creeazaSesiune={creeazaSesiunePortal} revocaAcces={revocaAccesPortal} trimite={trimite} storage={storage} codInitial={cod} laActivat={dupaActivare}
        infoInitial={loc.state?.portalActivat === true ? MESAJE.ACTIVAT : null} />
    </div>
  )
}
