// contab-expert-fisier — Financiar: URL semnat de 60 s către fișierul BRUT al unui import WinMentor Expert (spec §4.4: conține nume de persoane → doar owner
// sau contab_activeaza + can_access_salarii). Dreptul și calea vin din BD, CA UTILIZATORUL (RPC contab_expert_fisier_drept pe auth.uid()); service_role DOAR
// pentru createSignedUrl pe EXACT calea întoarsă, în bucket-ul fix `contabilitate` (fără politici de citire pentru authenticated). NEDEPLOYATĂ (după 20270208a).
// Cerere: POST JSON { import_id } cu Authorization: Bearer <JWT>. Răspuns: 200 { url, expira_in_sec, fisier_nume } · 400 · 401 · 403 · 404 · 409 FLUX_INACTIV · 502.
// FIȘA DE SECURITATE: (a) extern: niciunul (fișierul nu e citit aici); (b) nu scrie nimic; (c) JWT-ul omului pentru drept + cale, service_role doar pentru semnare;
//   (d) orice cont logat poate cere, dreptul îl decide BD-ul; (e) n/a (citire).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { fisier } from '../_shared/contabExpertHandler.mjs'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const raspuns = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return raspuns(405, { ok: false, cod: 'metoda_nepermisa' })
  const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), cheie = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !cheie) return raspuns(500, { ok: false, cod: 'configurare_lipsa' })
  const auth = req.headers.get('Authorization') || ''
  const jwt = auth.replace(/^Bearer[ \t]+/i, '')
  if (!jwt) return raspuns(401, { ok: false, cod: 'neautentificat' })
  let cerere: unknown
  try { cerere = await req.json() } catch { return raspuns(400, { ok: false, cod: 'cerere_invalida' }) }
  const uc = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } })
  const sc = createClient(url, cheie, { auth: { persistSession: false, autoRefreshToken: false } })
  const r = await fisier({ jwt, cerere }, {
    rpcUtilizator: (nume: string, args: Record<string, unknown>) => uc.rpc(nume, args),
    semneaza: (bucket: string, cale: string, secunde: number) => sc.storage.from(bucket).createSignedUrl(cale, secunde),
  })
  return raspuns(r.status, r.body)
})
