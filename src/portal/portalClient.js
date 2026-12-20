// portalClient.js — sesiunea AL PORTALULUI (angajat, rol „teren”), separată de clientul ERP (src/lib/supabase.js).
// Jakarinos r2 P1-1: clientul NU folosește modulul Auth al SDK-ului (supabase.auth): acela își ține sesiunea și ascultătorii (ex.
// visibilitychange) în interior, iar un logout eșuat (503) o lasă acolo. În schimb, clientul e creat cu opțiunea `accessToken`
// (supabase-js: fără GoTrueClient, fără ascultători, fără reîmprospătare, fără stocare): tokenul de acces stă în variabila `tok`, citită la
// fiecare cerere REST. `dezafecteaza()` o golește SINCRON (fără rețea) și întoarce tokenul doar pentru revocare; după asta, cererile REST ale
// clientului pleacă fără token de utilizator și garda comună (optiuniClient) le oprește pe loc (401 FARA_SESIUNE). Excepție (Jakarinos r3):
// componenta realtime a SDK-ului își ține o copie (`realtime.accessTokenValue`), golită abia după câteva microtask-uri (setAuth() își recitește
// tokenul nul); portalul nu deschide canale realtime, deci copia nu pleacă nicăieri. refresh_token-ul nu se
// păstrează nicăieri (sesiunea de date durează oricum cel mult 15 minute; tokenul de acces GoTrue trăiește mai mult).
// Revocarea (best-effort, în fundal, cu termen): fn_portal_sesiune_inchide + logout GoTrue (scope=local), apoi tokenul e uitat.
import { createClient } from '@supabase/supabase-js'
import { optiuniClient } from '../lib/sesiuneCereri.js'
import { subJwt } from './portalLogica.js'

const ENV_URL = () => import.meta.env.VITE_SUPABASE_URL
const ENV_CHEIE = () => import.meta.env.VITE_SUPABASE_ANON_KEY

export function creeazaSesiunePortal({ url = ENV_URL(), cheiePublica = ENV_CHEIE() } = {}) {
  let tok = null
  // tokenul e citit la FIECARE cerere (și de realtime, care oricum nu se conectează în portal); clientul se creează cu tokenul nul, deci
  // inițializarea SDK-ului nu primește niciodată o copie explicită a lui
  const client = createClient(url, cheiePublica, { ...optiuniClient(cheiePublica), accessToken: async () => tok })
  return {
    client,
    instaleaza(t) { tok = typeof t === 'string' && t ? t : null },
    // sincron: după întoarcere, cererile REST nu mai au token; copia din realtime se golește după microtask-uri (își recitește tokenul nul)
    dezafecteaza() {
      const vechi = tok
      tok = null
      try { Promise.resolve(client.realtime.setAuth()).catch(() => {}) } catch { /* realtime neinițializat: nimic de șters */ }
      return vechi
    },
  }
}

// Calea ERP (20270307a, Jakarinos r1 P1): portalul unui cont ERP NU folosește clientul ERP comun (a cărui sesiune se poate schimba pe alt
// cont: alt tab, deconectare + conectare), ci un client SEPARAT, legat de contul (uid) cu care s-a deschis portalul. La FIECARE cerere
// (opțiunea `accessToken`, citită de SDK imediat înaintea trimiterii) ia tokenul sesiunii ERP curente și îl întoarce DOAR dacă e al
// contului legat; altfel întoarce null și garda comună (optiuniClient) oprește cererea pe loc (401 FARA_SESIUNE, nimic trimis). Verificarea
// și folosirea sunt ACELAȘI token (fără fereastră între ele), deci o trimitere care a așteptat (lacătul formularului) și pornește după
// schimbarea contului nu pleacă niciodată cu sesiunea altui cont. `inchide()` o oprește definitiv (demontare / cont schimbat).
export function creeazaClientPortalErp(uid, citesteToken, { url = ENV_URL(), cheiePublica = ENV_CHEIE(), subDin = subJwt } = {}) {
  let activ = typeof uid === 'string' && uid !== '' && typeof citesteToken === 'function'
  const client = createClient(url, cheiePublica, {
    ...optiuniClient(cheiePublica),
    accessToken: async () => {
      if (!activ) return null
      let t = null
      try { t = await citesteToken() } catch { t = null }
      return activ && typeof t === 'string' && subDin(t) === uid ? t : null
    },
  })
  return { client, uid, inchide() { activ = false }, activ: () => activ }
}

const cuTermen = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), new Promise(r => setTimeout(r, ms))])

// Revocarea unei sesiuni abandonate: (1) sesiunea de portal în BD, cu o instanță temporară dezafectată imediat după; (2) sesiunea GoTrue
// (logout scope=local: doar sesiunea acestui telefon). Fiecare pas cu termen; nimic nu e așteptat de ecran; erorile se ignoră.
export async function revocaAccesPortal(token, { url = ENV_URL(), cheiePublica = ENV_CHEIE(), fetchFn = globalThis.fetch, termenMs = 5000 } = {}) {
  if (typeof token !== 'string' || !token || !url) return
  const tmp = creeazaSesiunePortal({ url, cheiePublica })
  tmp.instaleaza(token)
  try { await cuTermen(tmp.client.rpc('fn_portal_sesiune_inchide'), termenMs) } finally { tmp.dezafecteaza() }
  const ctl = typeof AbortController === 'function' ? new AbortController() : null
  const t = ctl ? setTimeout(() => ctl.abort(), termenMs) : null
  try {
    await cuTermen(fetchFn(`${String(url).replace(/\/+$/, '')}/auth/v1/logout?scope=local`, {
      method: 'POST', signal: ctl?.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
      headers: { ...(cheiePublica ? { apikey: cheiePublica } : {}), authorization: `Bearer ${token}` },
    }), termenMs)
  } catch { /* best-effort */ } finally { if (t) clearTimeout(t) }
}

// Adresa edge-ului de activare / intrare (publicarea lui = decizie separată, cu „da”)
export const urlPortalAcces = (url = ENV_URL()) => (url ? `${String(url).replace(/\/+$/, '')}/functions/v1/portal-acces` : null)
export const cheiePublica = () => ENV_CHEIE() || null
