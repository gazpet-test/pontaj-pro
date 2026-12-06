// contab-expert-propune — Financiar: încarcă exportul WinMentor Expert („Analiza descriptivă”, XLSX) și creează un import ÎN AȘTEPTARE (staging → 'propus').
// NU activează nimic: activarea o face un om cu financiar.contab_activeaza, din ecran, prin RPC-ul public contab_expert_activeaza. NEDEPLOYATĂ: o publică
// coordonatorul DUPĂ migrarea 20270208a (și 1b pentru poarta deschisă; până atunci RPC-urile răspund FLUX_INACTIV → 409), cu verify_jwt = true.
// Logica, testabilă în Node: ../_shared/contabExpertHandler.mjs (propune) + ../_shared/wmeAnalizaDescriptiva.mjs (parserul v1). Spec: docs/FINANCIAR/IMPORT_EXPERT_SPEC.md §3, §5, §8.
//
// Cerere: POST multipart/form-data cu Authorization: Bearer <JWT-ul utilizatorului>, câmpurile: luna (YYYY-MM-01), varianta (intermediar | final),
//   perioada_pana (YYYY-MM-DD, doar la intermediar), cerere_id (uuid, generat de client o dată per intenție — retrimiterea e idempotentă), fisier (.xlsx ≤ 10 MB).
// Răspuns: 200 { ok, cod: 'propus' | 'existent', import_id, snapshot_hash, nr_linii, blocante, avertismente } · 400 cerere invalidă · 401 fără JWT · 403 fără
//   contab_propune · 409 FLUX_INACTIV / CONFLICT_CERERE / FISIER_DUPLICAT · 413 fișier prea mare · 422 fisier_respins (arhiva) sau INVALID (import invalidat
//   durabil, cu problemele) · 502 storage · 503 necunoscut (rezultat nesigur al unui RPC: importul rămâne în procesare, reia cu aceeași cerere_id).
//
// FIȘA DE SECURITATE (CLAUDE.md pct. 7):
//  (a) conținut EXTERN citit: fișierul XLSX (trimis de contabilitate, încărcat de un coleg) — parsat strict, text afișat ca text, niciodată interpretat;
//  (b) scrie: un obiect NOU în bucket-ul privat `contabilitate` (fără overwrite) + staging prin internele intern_creeaza / adauga_sursa / sigileaza /
//      invalideaza. Nu activează, nu trimite mail, nu atinge bani sau drepturi;
//  (c) identități: JWT-ul omului → getUser + capabilitatea citită din BD (profiles.is_owner / user_module_access 'financiar.contab_propune' admin / editor);
//      service_role DOAR pentru storage și pentru internele `intern_*` (EXECUTE exclusiv service_role; ele REVERIFICĂ dreptul actorului în BD, L08 / L09).
//      Motivul (spec §8 c): liniile, manifestul și sha-ul trebuie să vină DOAR de la parserul server-side; service_role n-are DML pe tabelele contab_*;
//  (d) cine o pornește: utilizator cu contab_propune — verificat în cod (aici) și din nou în SQL; cheia anon singură = 401;
//  (e) confirmarea umană: activarea (alt RPC, altă capabilitate, alt om).
import { createClient } from 'npm:@supabase/supabase-js@2'
import * as XLSX from 'https://esm.sh/xlsx@0.18.5'
import { propune, CAPABILITATE_PROPUNE } from '../_shared/contabExpertHandler.mjs'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const raspuns = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return raspuns(405, { ok: false, cod: 'metoda_nepermisa' })
  const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), cheie = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !cheie) return raspuns(500, { ok: false, cod: 'configurare_lipsa' })
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer[ \t]+/i, '')
  if (!jwt) return raspuns(401, { ok: false, cod: 'neautentificat' })
  let form: FormData
  try { form = await req.formData() } catch { return raspuns(400, { ok: false, cod: 'cerere_invalida', camp: 'multipart' }) }
  const camp = (n: string) => { const v = form.get(n); return typeof v === 'string' ? v : null }
  const fisier = form.get('fisier')
  if (!(fisier instanceof File)) return raspuns(400, { ok: false, cod: 'cerere_invalida', camp: 'fisier' })
  if (fisier.size > 10 * 1024 * 1024) return raspuns(413, { ok: false, cod: 'fisier_prea_mare', limita: 10 * 1024 * 1024 })
  const bytes = new Uint8Array(await fisier.arrayBuffer())
  const uc = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false, autoRefreshToken: false } })
  const sc = createClient(url, cheie, { auth: { persistSession: false, autoRefreshToken: false } })
  const r = await propune({ jwt, cerere: { luna: camp('luna'), varianta: camp('varianta'), perioada_pana: camp('perioada_pana'), cerere_id: camp('cerere_id'), fisier_nume: fisier.name, bytes } }, {
    getUser: () => uc.auth.getUser(jwt),
    // citirile de poartă cu service_role (profiles / user_module_access sunt sub RLS pentru alți utilizatori), DOAR pe id-ul din JWT-ul verificat
    profil: (uid: string) => sc.from('profiles').select('is_owner').eq('id', uid).maybeSingle(),
    acces: (uid: string, cap: string) => sc.from('user_module_access').select('module, access_level').eq('profile_id', uid).eq('module', cap),
    sha256: (b: Uint8Array) => crypto.subtle.digest('SHA-256', b),
    uuid: () => crypto.randomUUID(),
    urca: (bucket: string, cale: string, b: Uint8Array) => sc.storage.from(bucket).upload(cale, b, { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', upsert: false }),
    sterge: (bucket: string, cale: string) => sc.storage.from(bucket).remove([cale]),
    rpcServer: (nume: string, args: Record<string, unknown>) => sc.rpc(nume, args),
    citesteWorkbook: (b: Uint8Array) => XLSX.read(b, { type: 'array', cellStyles: true, cellNF: true, cellDates: false }),
  })
  return raspuns(r.status, r.body)
})
export { CAPABILITATE_PROPUNE }
