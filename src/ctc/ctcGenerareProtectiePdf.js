// ════════════════════════════════════════════════════════════════
// ctcGenerareProtectiePdf.js — PDF A4 portret pentru „PV verificare protecție mecanică”: un PV pe pagină (unul pe traversare), pe macheta comună a PV-ului
// de izolație (paginaDinTexte: antet firmă + cod formular + obiectivul, parametrii, concluzia, rubricile cu numele din fereastră, fără dată, nesemnat).
// ════════════════════════════════════════════════════════════════
import { paginaDinTexte, randeazaPagini } from './ctcGenerareIzolatiePdf.js'
import { textePvProtectie, CONFIG_PROTECTIE } from './ctcGenerareProtectie.js'

export function paginaPvProtectieHtml(p, ctx, cfg = CONFIG_PROTECTIE) {
  return paginaDinTexte(textePvProtectie(p, ctx, cfg), ctx, cfg)
}

/** → { blob, pagini }: un PV pe traversare. `pv` = pvPeTraversari(...).pv. */
export async function genereazaPdfProtectie({ pv, tronsonNr, aparat, obiectiv, semnatari, cfg = CONFIG_PROTECTIE }) {
  if (!Array.isArray(pv) || !pv.length) throw new Error('Nu e niciun PV de generat.')
  return randeazaPagini(pv.map(p => paginaPvProtectieHtml(p, { tronsonNr, aparat, obiectiv, semnatari }, cfg)))
}
