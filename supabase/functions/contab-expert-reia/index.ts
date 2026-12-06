// contab-expert-reia — Financiar: tentativă nouă din FIȘIERUL unui import propus / activ (configurarea s-a schimbat sau revizie din fișierul activ), spec §3 /
// §7.1 (intern_tentativa): import nou în procesare cu precedent_id, același obiect din storage, parserul rerulat, sigilat din nou → 'propus'. NU activează.
// NEDEPLOYATĂ (publicată de coordonator după 20270208a / 1b, verify_jwt = true). Logica: ../_shared/contabExpertHandler.mjs (reia).
// Cerere: POST JSON { sursa_id, cerere_id } cu Authorization: Bearer <JWT-ul utilizatorului>. Răspunsuri ca la contab-expert-propune.
// FIȘA DE SECURITATE: ca la contab-expert-propune — (a) extern = obiectul xlsx deja urcat (reparsat strict); (b) staging prin internele intern_tentativa /
//   adauga_sursa / sigileaza / invalideaza, fără upload nou; (c) JWT-ul omului + capabilitatea din BD; service_role doar pentru citirea obiectului și internele
//   intern_* (care reverifică actorul); (d) utilizator cu contab_propune; (e) confirmarea = activarea, de alt om, prin alt RPC.
import { createClient } from 'npm:@supabase/supabase-js@2'
import * as XLSX from 'https://esm.sh/xlsx@0.18.5'
import { reia } from '../_shared/contabExpertHandler.mjs'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const raspuns = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return raspuns(405, { ok: false, cod: 'metoda_nepermisa' })
  const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), cheie = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !cheie) return raspuns(500, { ok: false, cod: 'configurare_lipsa' })
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer[ \t]+/i, '')
  if (!jwt) return raspuns(401, { ok: false, cod: 'neautentificat' })
  let cerere: unknown
  try { cerere = await req.json() } catch { return raspuns(400, { ok: false, cod: 'cerere_invalida' }) }
  const uc = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false, autoRefreshToken: false } })
  const sc = createClient(url, cheie, { auth: { persistSession: false, autoRefreshToken: false } })
  const r = await reia({ jwt, cerere }, {
    getUser: () => uc.auth.getUser(jwt),
    profil: (uid: string) => sc.from('profiles').select('is_owner').eq('id', uid).maybeSingle(),
    acces: (uid: string, cap: string) => sc.from('user_module_access').select('module, access_level').eq('profile_id', uid).eq('module', cap),
    sha256: (b: Uint8Array) => crypto.subtle.digest('SHA-256', b),
    descarca: async (bucket: string, cale: string) => {
      const d = await sc.storage.from(bucket).download(cale)
      if (d.error || !d.data) return { error: d.error || { message: 'gol' } }
      return { data: new Uint8Array(await d.data.arrayBuffer()) }
    },
    rpcServer: (nume: string, args: Record<string, unknown>) => sc.rpc(nume, args),
    citesteWorkbook: (b: Uint8Array) => XLSX.read(b, { type: 'array', cellStyles: true, cellNF: true, cellDates: false }),
  })
  return raspuns(r.status, r.body)
})
