// portal-acces — entrypoint (portal angajat F1c). NEDEPLOYAT: publicarea, secretele și pornirea = decizie separată, cu „da”.
// Logica și contractul: ../_shared/portalAcces.mjs (testată cu vitest). Publicare (când va fi cazul): verify_jwt = false (telefonul nu are
// încă sesiune; poarta e în BD: RPC-uri doar service_role, limite atomice, răspunsuri uniforme).
// Secrete / variabile (DOAR nume): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY (puse de platformă), PORTAL_ACCES_ACTIV ('da'),
//   PORTAL_IP_HMAC_CHEIE, PORTAL_ORIGINE (originea aplicației, pentru CORS). Furnizorul SMS = NO-OP (nicio trimitere reală din F1c).
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { trateaza, furnizorNoop } from '../_shared/portalAcces.mjs'

const URL_SB = Deno.env.get('SUPABASE_URL')!
const optiuni = { auth: { persistSession: false, autoRefreshToken: false } }
const sb = createClient(URL_SB, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, optiuni)
const anon = () => createClient(URL_SB, Deno.env.get('SUPABASE_ANON_KEY')!, optiuni)

Deno.serve((req: Request) => trateaza(req, { sb, admin: sb, anon: anon(), env: (k: string) => Deno.env.get(k), furnizor: furnizorNoop }))
