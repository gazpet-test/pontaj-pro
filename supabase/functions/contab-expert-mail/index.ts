// contab-expert-mail — Financiar: preluarea exporturilor WinMentor Expert („Analiza descriptivă”) DIN MAIL + recuperarea lunilor lipsă (brief-ul owner-ului,
// 06.12.2026, feliile 2–3). Creează importuri ÎN AȘTEPTARE (staging → 'propus'); NU activează nimic (activarea = un om cu financiar.contab_activeaza, în ecran).
// NEDEPLOYATĂ: o publică coordonatorul DUPĂ migrările 20270208a / 1b / 1c, cu verify_jwt = true; jobul cron îl pune coordonatorul (docs/FINANCIAR/IMPORT_EXPERT_MAIL.md).
// Logica, testabilă în Node: ../_shared/contabExpertMail.mjs (cauta / preia / cron) peste ../_shared/contabExpertHandler.mjs (propuneCaActor) + parserul v1.
//
// Cerere (POST, JSON):
//   • cron:  antetul x-intern-secret = Vault INTERN_EDGE_SECRET (verificat în BD prin fn_verifica_secret) → modul `cron` indiferent de corp;
//   • om:    Authorization: Bearer <JWT> + { mod: 'cauta', de_la?: 'YYYY-MM-DD' } sau { mod: 'preia', gmail_message_id, cerere_id (uuid, din ecran) }.
// Răspuns: cauta 200 { ok, mesaje: [{ id, data, subiect, luna, varianta, atasamente, potrivit, motiv, in_erp: [{ import_id, stare, ... }] }] } ·
//   preia ca la contab-expert-propune (+ gmail_message_id, luna, varianta, perioada_pana) · 422 mesaj_nepotrivit · cron 200 { ok, gasite, raport } ·
//   409 FLUX_INACTIV / automat_neconfigurat · 403 automat_fara_drept · 502 gmail_indisponibil · 503 necunoscut.
//
// FIȘA DE SECURITATE (CLAUDE.md pct. 7):
//  (a) conținut EXTERN citit: căsuța Gmail a owner-ului (același refresh token ca redirect-mai-gov / import-evogps-gmail): DOAR mesajele care trec filtrul
//      Gmail (subiect cu „export winmentor”, atașament .xlsx) — subiectul e citit cu o expresie strictă (luna, anul, varianta), corpul mailului nu e citit și
//      nu e păstrat, atașamentul e parsat strict de parserul v1 (celule → text / numere, niciodată interpretat); orice abatere = mesaj „nepotrivit” (sărit);
//  (b) scrie: un obiect NOU în bucket-ul privat `contabilitate` + staging prin internele intern_creeaza / adauga_sursa / sigileaza / invalideaza (import
//      'propus' sau 'invalid'). NU activează, NU trimite mail, NU marchează / șterge nimic în Gmail, NU atinge bani sau drepturi;
//  (c) identități: la om — JWT → getUser + capabilitatea financiar.contab_propune din BD; la cron — contul de automatizare din contab_config_flux
//      (citit prin contab_expert_intern_mail_context, niciodată din cerere), al cărui drept e reverificat în BD la fiecare apel intern_*. service_role DOAR pentru
//      storage, pentru fn_verifica_secret și pentru internele `intern_*` (EXECUTE exclusiv service_role; ele REVERIFICĂ actorul în BD, L08 / L09);
//  (d) cine o pornește: jobul pg_cron (postgres, cu secretul din Vault) sau un om cu contab_propune — verificare de ROL în cod + în SQL; cheia anon singură = 401;
//  (e) confirmarea umană: activarea importului, în ecran, de un om cu contab_activeaza (alt RPC, altă capabilitate). Regula tare (a)+(b): citește conținut
//      extern ȘI scrie → poarta = cine pornește (cron + secret / om cu drept) + ce poate scrie (doar staging, listă închisă) + omul la activare.
import { createClient } from 'npm:@supabase/supabase-js@2'
import * as XLSX from 'https://esm.sh/xlsx@0.18.5'
import { esteApelIntern } from '../_shared/poartaIntern.ts'
import { cauta, preia, cron } from '../_shared/contabExpertMail.mjs'

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const raspuns = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
const GMAIL_CLIENT_ID = (Deno.env.get('GMAIL_CLIENT_ID') ?? '').trim(), GMAIL_CLIENT_SECRET = (Deno.env.get('GMAIL_CLIENT_SECRET') ?? '').trim(), GMAIL_REFRESH_TOKEN = (Deno.env.get('GMAIL_REFRESH_TOKEN') ?? '').trim()

// ── Gmail REST (doar citire: list / get / attachments.get) ───────────────────────────────────────────────────────────────
async function gmailToken(): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: GMAIL_CLIENT_ID, client_secret: GMAIL_CLIENT_SECRET, refresh_token: GMAIL_REFRESH_TOKEN, grant_type: 'refresh_token' }) })
  const j = await res.json()
  if (!res.ok || !j.access_token) throw new Error('OAuth Gmail: ' + (j.error || res.status))
  return j.access_token
}
function b64urlOcteti(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64)
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}
function gmailDeps(token: string) {
  const g = async (cale: string) => {
    const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${cale}`, { headers: { Authorization: `Bearer ${token}` } })
    if (!r.ok) throw new Error(`Gmail ${r.status}`)
    return r.json()
  }
  return {
    lista: async (q: string, max: number) => ((await g(`messages?q=${encodeURIComponent(q)}&maxResults=${Math.min(100, max)}`)).messages || []).map((m: { id: string }) => m.id),
    mesaj: (id: string) => g(`messages/${encodeURIComponent(id)}?format=full`),
    atasament: async (id: string, attId: string) => b64urlOcteti(String((await g(`messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attId)}`)).data || '')),
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return raspuns(405, { ok: false, cod: 'metoda_nepermisa' })
  const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), cheie = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !cheie) return raspuns(500, { ok: false, cod: 'configurare_lipsa' })
  if (!GMAIL_CLIENT_ID || !GMAIL_CLIENT_SECRET || !GMAIL_REFRESH_TOKEN) return raspuns(500, { ok: false, cod: 'gmail_neconfigurat' })
  const sc = createClient(url, cheie, { auth: { persistSession: false, autoRefreshToken: false } })
  const intern = await esteApelIntern(req, sc)   // poarta cronului: secretul verificat în BD; fals = calea omului
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer[ \t]+/i, '')
  if (!intern && !jwt) return raspuns(401, { ok: false, cod: 'neautentificat' })
  let cerere: Record<string, unknown> = {}
  if (!intern) { try { cerere = await req.json() } catch { return raspuns(400, { ok: false, cod: 'cerere_invalida' }) } }
  let token: string
  try { token = await gmailToken() } catch { return raspuns(502, { ok: false, cod: 'gmail_indisponibil', pas: 'oauth' }) }
  const uc = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false, autoRefreshToken: false } })
  const deps = {
    getUser: () => uc.auth.getUser(jwt),
    profil: (uid: string) => sc.from('profiles').select('is_owner').eq('id', uid).maybeSingle(),
    acces: (uid: string, cap: string) => sc.from('user_module_access').select('module, access_level').eq('profile_id', uid).eq('module', cap),
    sha256: (b: Uint8Array) => crypto.subtle.digest('SHA-256', b),
    uuid: () => crypto.randomUUID(),
    urca: (bucket: string, cale: string, b: Uint8Array) => sc.storage.from(bucket).upload(cale, b, { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', upsert: false }),
    sterge: (bucket: string, cale: string) => sc.storage.from(bucket).remove([cale]),
    rpcServer: (nume: string, args: Record<string, unknown>) => sc.rpc(nume, args),
    citesteWorkbook: (b: Uint8Array) => XLSX.read(b, { type: 'array', cellStyles: true, cellNF: true, cellDates: false }),
    gmail: gmailDeps(token),
  }
  const r = intern ? await cron(deps) : cerere.mod === 'cauta' ? await cauta({ jwt, cerere }, deps) : cerere.mod === 'preia' ? await preia({ jwt, cerere }, deps) : { status: 400, body: { ok: false, cod: 'cerere_invalida', camp: 'mod' } }
  return raspuns(r.status, r.body)
})
