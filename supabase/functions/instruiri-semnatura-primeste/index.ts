// instruiri-semnatura-primeste — PUBLICĂ (verify_jwt = false, prin construcție: omul care își înregistrează semnătura n-are cont). E3b / S2 al „Instruirilor zilnice”.
// GET     → 302 spre pagina de desen din ERP (/s, src/SemnaturaPublicPage.jsx). Supabase servește HTML-ul funcțiilor ca TEXT SIMPLU pe supabase.co (la fel ca la /co și
//           /aplica), deci pagina stă în ERP; browserul păstrează fragmentul (#t=…) la redirecționare, iar linkurile vechi (telefon / tabletă) merg mai departe.
// OPTIONS → 204 cu CORS doar pentru originea ERP (pagina e pe alt domeniu decât funcția). 21.12.2026 (invitațiile HR prin SMS, migrarea 20270308a).
// POST    → { token, imagine } (JSON, data-URL PNG): totul în supabase/functions/_shared/instruiriSemnatura.mjs → proceseazaDepunere (limită de rată atomică în BD, token valid o singură
//           dată, imagine PNG validată strict ÎNAINTE de orice scriere, cale decisă de server, depunere atomică). Semnătura rămâne ÎN AȘTEPTARE până o confirmă un om (nu apare pe documente).
// Identitate: service_role, DOAR pentru RPC-urile rezervate ei (fn_instruiri_semnatura_admite / _rezultat / fn_instruiri_invitatie_valideaza / fn_instruiri_semnatura_depune) și pentru
// urcarea / ștergerea fișierului în hr-semnaturi la o cale construită de server. Secret dedicat: INSTRUIRI_IP_HMAC_KEY (lipsește ⇒ 503, fail-closed; nu cade pe altă cheie).
// CORS nu e o poartă de securitate (tokenul de unică folosință e dovada); doar împiedică alte site-uri să citească răspunsul în browser.
// Fișa a–e: docs/executie/INSTRUIRI_SEMNATURI.md.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { proceseazaDepunere, BUCKET_SEMNATURI, MESAJE } from '../_shared/instruiriSemnatura.mjs'
import { decizieCererePagina } from '../_shared/semnaturaLink.mjs'

const MAX_CORP = 450_000   // octeți; data-URL-ul PNG plafonat în modul la 420 000 de caractere + câmpurile JSON
const ANTETE = {
  'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
}

Deno.serve(async (req: Request) => {
  const d = decizieCererePagina(req.method, req.headers.get('origin'))
  if (d.tip !== 'post') return new Response(null, { status: d.status, headers: new Headers({ ...ANTETE, ...d.antete }) })
  const json = (corp: unknown, status = 200) => new Response(JSON.stringify(corp), { status, headers: new Headers({ ...ANTETE, ...d.antete, 'Content-Type': 'application/json; charset=utf-8' }) })
  const lungime = Number(req.headers.get('content-length') || '0')
  if (lungime > MAX_CORP) return json({ ok: false, mesaj: MESAJE.cerere }, 413)
  // citire INCREMENTALĂ, oprită la plafon (nu se bazează pe Content-Length): corpul peste MAX_CORP nu ajunge niciodată integral în memorie
  let text = ''
  try {
    const rd = req.body?.getReader()
    if (!rd) return json({ ok: false, mesaj: MESAJE.cerere }, 400)
    const parti: Uint8Array[] = []; let total = 0
    for (;;) {
      const { done, value } = await rd.read()
      if (done) break
      total += value.length
      if (total > MAX_CORP) { try { await rd.cancel() } catch { /* ignorat */ } return json({ ok: false, mesaj: MESAJE.cerere }, 413) }
      parti.push(value)
    }
    const toti = new Uint8Array(total); let q = 0; for (const x of parti) { toti.set(x, q); q += x.length }
    text = new TextDecoder().decode(toti)
  } catch { return json({ ok: false, mesaj: MESAJE.cerere }, 400) }
  let corp: unknown = null
  try { corp = JSON.parse(text) } catch { return json({ ok: false, mesaj: MESAJE.cerere }, 400) }
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const rez = await proceseazaDepunere({
    corp: corp as { token?: string, imagine?: string }, get: (n: string) => req.headers.get(n), cheieHmac: Deno.env.get('INSTRUIRI_IP_HMAC_KEY') || '',
    rpc: async (nume: string, args: Record<string, unknown>) => { try { return await sb.rpc(nume, args) } catch (e) { return { data: null, error: e } } },
    urca: async (cale: string, octeti: Uint8Array) => { try { return await sb.storage.from(BUCKET_SEMNATURI).upload(cale, octeti, { contentType: 'image/png', upsert: false }) } catch (e) { return { error: e } } },
    sterge: async (cale: string) => { await sb.storage.from(BUCKET_SEMNATURI).remove([cale]) },
    acum: () => new Date(), hexAleator: () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (v) => v.toString(16).padStart(2, '0')).join(''),
  })
  return json(rez.corp, rez.status)
})
