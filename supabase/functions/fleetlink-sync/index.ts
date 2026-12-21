// fleetlink-sync — entrypoint (Logistică, FleetLink faza 1: orele de funcționare ale compresoarelor / uscătoarelor Atlas Copco).
// Logica (poarta, token, paginare, extragere, rularea): ../_shared/fleetlink.mjs. Specificația + fișa de securitate: docs/logistica/FLEETLINK.md.
// Publicare: verify_jwt=false (în NO_JWT din .github/workflows/deploy-edge-function.yml): cronul pg_cron (20270302b) nu are JWT; poarta din cod
//   cere x-intern-secret (Vault INTERN_EDGE_SECRET, prin _shared/poartaIntern.ts) SAU un JWT de utilizator real cu fn_fleetlink_poate_porni() = true
//   (owner / admin logistică), cerut CU JWT-ul lui. verify_jwt nu ajunge (cheia anon e un JWT valid, PR #318).
// FIȘA DE SECURITATE (CLAUDE.md pct. 7):
// (a) Conținut EXTERN citit: răspunsurile FleetLink (token + flotă; flota JSON sau XML ISO 15143-3 — parser propriu, fără DOCTYPE / ENTITY). Se păstrează DOAR seria canonică, momentul și valoarea orelor și
//     numele câmpurilor; răspunsul brut nu se salvează în BD. DOAR la un răspuns de neînțeles (raspuns_invalid / token_invalid), jurnalul
//     funcției și răspunsul către BUTON (nu și către cron: pg_net păstrează corpul în BD) au un diagnostic STRUCTURAL, fără text din corp:
//     statusul, tipul MIME de bază (din listă), mărimea, forma, cheile JSON DOAR dintr-o listă fixă + câte sunt altele, cuvintele dintr-o
//     listă fixă găsite în corp (diagnosticRaspuns). Totul e DATE, nu instrucțiuni.
// (b) Ce scrie: DOAR prin fn_fleetlink_rulare_porneste / fn_fleetlink_rulare_inchide (BD): jurnalul rulării, citirile, rândurile de telemetrie
//     'fleetlink' (→ trigger-ul existent urcă ore_actuale_evogps). Fără mail, SMS, bani, drepturi. Nicio scriere spre FleetLink.
// (c) Identitate: service_role (clientul `sb`) — singurul rol cu EXECUTE pe cele două RPC-uri (clientul aplicației nu poate trimite citiri
//     inventate); pe tabelele noi service_role NU are drepturi. Clientul cu JWT-ul utilizatorului doar pentru fn_fleetlink_poate_porni().
//     Credențialele FleetLink stau în Edge Secrets (FLEETLINK_TOKEN_URL, FLEETLINK_USERNAME, FLEETLINK_PASSWORD, FLEETLINK_ENDPOINT_EXT).
// (d) Cine pornește: pg_cron (jobul fleetlink_sync, o dată pe zi) cu x-intern-secret SAU butonul „Sincronizează FleetLink” (owner / admin
//     logistică, verificat în cod ȘI reverificat în BD).
// (e) Confirmare umană: nu e nevoie (doar citire la FleetLink; citirile suspecte NU se scriu, rămân de verificat de om în ecran).
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { esteApelIntern } from '../_shared/poartaIntern.ts'
import { handler } from '../_shared/fleetlink.mjs'

const URL_SB = Deno.env.get('SUPABASE_URL')!
const sb = createClient(URL_SB, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const sbUtilizator = (jwt: string) =>
  createClient(URL_SB, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } })

Deno.serve((req: Request) => handler(req, { sb, sbUtilizator, esteApelIntern, env: (k: string) => Deno.env.get(k), fetch }))
