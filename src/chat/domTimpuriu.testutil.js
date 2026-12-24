// Pentru testele de ecran care importă react-router-dom (acesta încarcă react-dom ÎNAINTEA montării): react-dom își decide la încărcare
// dacă are DOM (fără el folosește calea veche de evenimente „onpropertychange” și câmpurile nu mai primesc textul). Acest modul, importat
// PRIMUL, pune o fereastră jsdom provizorie; montarea (restDecontat.testutil.jsx → monteaza) o înlocuiește apoi cu a ei, ca de obicei.
// Fără jsdom nu face nimic (suita pică oricum explicit, prin domObligatoriu).
import { createRequire } from 'node:module'
import path from 'node:path'

const surse = [import.meta.url, process.env.REDARI_JSDOM_DIR && path.join(process.env.REDARI_JSDOM_DIR, 'package.json')].filter(Boolean)
let JSDOM = null
for (const s of surse) { try { JSDOM = createRequire(s)('jsdom').JSDOM; break } catch { /* următoarea sursă */ } }
if (JSDOM && typeof globalThis.window === 'undefined') {
  const j = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true })
  globalThis.window = j.window
  globalThis.document = j.window.document
}
