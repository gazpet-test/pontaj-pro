// instruiri-trimite — Instruiri zilnice, E4. DOUĂ moduri, o singură funcție (verify_jwt = false: în NO_JWT din .github/workflows/deploy-edge-function.yml; poarta e în cod):
//  • cron:   POST { "mod": "cron" } cu antetul x-intern-secret (Vault INTERN_EDGE_SECRET, verificat în BD prin fn_verifica_secret, fail closed) — trimite PDF-ul dosarelor confirmate (≥ 5 minute, înainte de 09:00)
//            și alertele de 08:30 / 08:50 către MP. Regulile de timp și revendicarea atomică sunt în BD (migrarea 20270226a); aici doar se execută.
//  • manual: POST { "zi_id": n, "confirma_tarziu": bool } cu JWT-ul utilizatorului („Trimite acum”): dreptul (scriitor pe proiect), starea și confirmarea de după 09:00 le verifică BD-ul (RPC cu JWT-ul lui).
// Identitate: service_role DOAR pentru RPC-urile rezervate lui (rezultat / listă) și pentru citirea PDF-ului din bucketul executie-contracte la o cale verificată (forma <proiect>/instruiri/<data>/…).
// Secrete (existente, fără nume noi): RESEND_API_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY; Vault INTERN_EDGE_SECRET. Fișa a–e: docs/executie/INSTRUIRI_E4.md.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { esteApelIntern } from '../_shared/poartaIntern.ts'
import { proceseazaCron, proceseazaManual, trimiteResend, MAX_PDF } from '../_shared/instruiriTrimite.mjs'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (corp: unknown, status = 200) => new Response(JSON.stringify(corp), { status, headers: new Headers({ ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }) })
const BUCKET = 'executie-contracte'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: new Headers(CORS) })
  if (req.method !== 'POST') return json({ ok: false, mesaj: 'Metoda nepermisa.' }, 405)
  const url = Deno.env.get('SUPABASE_URL')!
  const sb = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const rpc = async (nume: string, args: Record<string, unknown>) => { try { return await sb.rpc(nume, args) } catch (e) { return { data: null, error: e } } }
  // termene proprii pentru apelurile de rețea (o rulare nu rămâne agățată): 30 s pe Storage și pe Resend (expirarea Resend => „necunoscut”, nu se retrimite orbește)
  const conTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))])
  const descarca = async (cale: string): Promise<Uint8Array | null> => {
    const { data, error } = await conTimeout(sb.storage.from(BUCKET).download(cale), 30000)
    if (error || !data) throw new Error(String((error as Error)?.message || 'fisier lipsa'))
    if (data.size > MAX_PDF) return null
    return new Uint8Array(await conTimeout(data.arrayBuffer(), 30000))
  }
  const cheie = Deno.env.get('RESEND_API_KEY') || ''
  const trimite = (a: Record<string, unknown>) => trimiteResend({ fetchFn: (u: string, o: RequestInit) => fetch(u, { ...o, signal: AbortSignal.timeout(30000) }), cheie, ...a } as never)
  let corp: { mod?: string, zi_id?: unknown, confirma_tarziu?: unknown } = {}
  try { corp = await req.json() } catch { return json({ ok: false, mesaj: 'Cerere invalida.' }, 400) }

  if (corp.mod === 'cron') {
    if (!(await esteApelIntern(req, sb as never))) return json({ ok: false, mesaj: 'Neautorizat.' }, 401)   // fara antet intern valid: nimic nu ruleaza
    try { return json({ ok: true, ...(await proceseazaCron({ acum: () => new Date(), rpc, descarca, trimite, jurnal: (...a: unknown[]) => console.error('instruiri-trimite', ...a) })) }) }
    catch (e) { console.error('instruiri-trimite cron', e); return json({ ok: false, mesaj: 'Eroare la rulare.' }, 500) }
  }

  const auth = req.headers.get('Authorization') || ''
  if (!/^Bearer\s+\S+/i.test(auth)) return json({ ok: false, mesaj: 'Autentificare necesara.' }, 401)
  const utilizator = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
  const r = await proceseazaManual({
    ziId: Number(corp.zi_id), confirmaTarziu: corp.confirma_tarziu === true,
    rpcUser: async (nume: string, args: Record<string, unknown>) => { try { return await utilizator.rpc(nume, args) } catch (e) { return { data: null, error: e } } },
    rpc, descarca, trimite,
  })
  return json(r.corp, r.status)
})
