// instruiri-semnaturi-zi — AUTENTIFICATĂ (verify_jwt = true + dreptul se verifică în BD cu JWT-ul utilizatorului). E3b / S2 al „Instruirilor zilnice”.
// POST { zi_id } → semnăturile persoanelor PREZENTE din dosar, ca data-URL: pentru fiecare om, semnătura ACTIVĂ și (dacă există) rândul ÎN AȘTEPTARE (id + imagine), ca cel care confirmă
// să vadă cea nouă lângă cea veche. MP-ul nu are drept pe tabelul / bucketul HR: de aceea citirea se face cu service_role, DAR numai după ce fn_instruiri_semnatura_status (chemată cu
// JWT-ul utilizatorului) a confirmat dreptul pe proiectul dosarului și a întors persoanele; nu scrie nimic. Fișa a–e: docs/executie/INSTRUIRI_SEMNATURI.md.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { proceseazaSemnaturiZi, BUCKET_SEMNATURI } from '../_shared/instruiriSemnatura.mjs'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (corp: unknown, status = 200) => new Response(JSON.stringify(corp), { status, headers: new Headers({ ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }) })

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: new Headers(CORS) })
  if (req.method !== 'POST') return json({ ok: false, mesaj: 'Metodă nepermisă.' }, 405)
  const auth = req.headers.get('Authorization') || ''
  if (!/^Bearer\s+\S+/i.test(auth)) return json({ ok: false, mesaj: 'Autentificare necesară.' }, 401)
  let corp: { zi_id?: unknown } = {}
  try { corp = await req.json() } catch { return json({ ok: false, mesaj: 'Cerere invalidă.' }, 400) }
  const url = Deno.env.get('SUPABASE_URL')!
  const utilizator = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
  const sb = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const rez = await proceseazaSemnaturiZi({
    ziId: Number(corp.zi_id),
    rpcUser: async (nume: string, args: Record<string, unknown>) => { try { return await utilizator.rpc(nume, args) } catch (e) { return { data: null, error: e } } },
    citesteActive: async (ids: number[]) => {
      const { data, error } = await sb.from('hr_semnaturi_electronice').select('employee_id,fisier_path,id').in('employee_id', ids).eq('activ', true).is('deleted_at', null).order('id', { ascending: false })
      if (error) throw error
      return data || []
    },
    citesteAsteptare: async (ids: number[]) => {
      const { data, error } = await sb.from('instruiri_semnatura_asteptare').select('id,employee_id,fisier_path').in('id', ids).eq('stare', 'asteptare')
      if (error) throw error
      return data || []
    },
    descarca: async (cale: string) => {
      const { data, error } = await sb.storage.from(BUCKET_SEMNATURI).download(cale)
      if (error) {
        const st = Number((error as { status?: number, statusCode?: number | string }).status ?? (error as { statusCode?: number | string }).statusCode)
        if (st === 404 || st === 400 || /not.?found/i.test(String((error as Error).message))) return null   // fișier inexistent
        throw error                                                                                         // orice altă eroare de Storage = eroare de serviciu (502), nu „lipsă”
      }
      return data ? new Uint8Array(await data.arrayBuffer()) : null
    },
  })
  return json(rez.corp, rez.status)
})
