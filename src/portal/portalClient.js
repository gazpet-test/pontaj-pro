// portalClient.js — clientul Supabase AL PORTALULUI (angajat, rol „teren”), separat de clientul ERP (src/lib/supabase.js):
//   * sesiunea stă DOAR în memoria paginii (persistSession: false => auth-js folosește stocare în memorie): nu ajunge în localStorage /
//     sessionStorage, nu se împarte cu alte taburi, dispare la închiderea / reîncărcarea paginii (intrarea cere din nou PIN-ul);
//   * fără reîmprospătare automată: sesiunea de date durează oricum cel mult 15 minute (poarta din BD), tokenul GoTrue trăiește mai mult;
//   * fără citirea sesiunii din adresă (detectSessionInUrl: false);
//   * aceeași gardă de cereri ca ERP-ul (optiuniClient: nicio cerere către tabele fără tokenul unui utilizator);
//   * cheie de stocare proprie pe instanță (fără avertismentul „Multiple GoTrueClient instances” și fără vreo atingere a sesiunii ERP).
import { createClient } from '@supabase/supabase-js'
import { optiuniClient } from '../lib/sesiuneCereri.js'

let nr = 0
export const OPTIUNI_AUTH = Object.freeze({ persistSession: false, autoRefreshToken: false, detectSessionInUrl: false })

export function creeazaClientPortal(url = import.meta.env.VITE_SUPABASE_URL, cheiePublica = import.meta.env.VITE_SUPABASE_ANON_KEY) {
  return createClient(url, cheiePublica, { ...optiuniClient(cheiePublica), auth: { ...OPTIUNI_AUTH, storageKey: `sb-portal-angajat-${++nr}` } })
}

// Adresa edge-ului de activare / intrare (publicarea lui = decizie separată, cu „da”)
export const urlPortalAcces = (url = import.meta.env.VITE_SUPABASE_URL) => (url ? `${String(url).replace(/\/+$/, '')}/functions/v1/portal-acces` : null)
export const cheiePublica = () => import.meta.env.VITE_SUPABASE_ANON_KEY || null
