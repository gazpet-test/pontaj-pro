// portal-cont-creeaza — entrypoint (portal angajat F1c, spec 6.1 varianta A). NEDEPLOYAT: publicarea și pornirea = decizie separată, cu „da”.
// Logica: ../_shared/portalContCreare.mjs (testată cu vitest). Publicare (când va fi cazul): verify_jwt = true (JWT-ul HR), iar poarta de
// rol e în cod (fn_portal_cont_creare_drept cu JWT-ul apelantului: owner / modulul hr, același utilizator care a rezervat).
// Secrete / variabile (DOAR nume): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY (platforma), PORTAL_CONT_CREARE_ACTIV ('da'),
// PORTAL_ORIGINE (originea aplicatiei: CORS pentru apelul din browserul HR prin supabase.functions.invoke).
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { trateazaCreare } from '../_shared/portalContCreare.mjs'

const URL_SB = Deno.env.get('SUPABASE_URL')!
const optiuni = { auth: { persistSession: false, autoRefreshToken: false } }
const sb = createClient(URL_SB, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, optiuni)
const sbUtilizator = (jwt: string) =>
  createClient(URL_SB, Deno.env.get('SUPABASE_ANON_KEY')!, { ...optiuni, global: { headers: { Authorization: `Bearer ${jwt}` } } })

Deno.serve((req: Request) => trateazaCreare(req, { sb, sbUtilizator, env: (k: string) => Deno.env.get(k) }))
