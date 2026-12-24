// chat-push — entrypoint (Chat Web Gazpet, notificari Web Push; migrarea 20270313a). NEPUBLICATA: publicarea, secretele si aplicarea migrarii
// = decizie separata, cu „da” (ordinea: docs/chat/CHAT_PUSH.md). Publicare cu verify_jwt = false (in NO_JWT din
// .github/workflows/deploy-edge-function.yml): apelul intern vine din pg_net fara JWT; poarta e in cod (secretul verificat in BD, fail closed),
// iar actiunile utilizatorului trec prin RPC-uri cu JWT-ul lui (verify_jwt nu e poarta: cheia anon e si ea un JWT valid).
// Logica si contractul: ../_shared/chatPush.mjs (testata cu vitest: src/chatPushEdge.test.js).
// Variabile (DOAR nume): SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (puse de platforma); VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
//   VAPID_SUBJECT (Edge Secrets, noi); CHAT_PUSH_ORIGINE (originea aplicatiei, pentru CORS). Vault: CHAT_PUSH_SECRET (citit doar de BD).
//
// FISA DE SECURITATE (CLAUDE.md pct. 7; detaliata in docs/chat/CHAT_PUSH.md):
//  (a) continut EXTERN citit: textul mesajelor din chat (scris de colegi) intra DOAR in notificare, si doar daca destinatarul a pornit „arata
//      textul”; nu e interpretat. Raspunsurile serviciilor de push: doar codul HTTP si Retry-After;
//  (b) ce face: trimite notificari criptate (Web Push standard) DOAR spre serviciile de push ale browserelor (lista fixa, aceeasi ca in BD);
//      scrie DOAR prin fn_chat_push_preia / fn_chat_push_rezultate (starea cozii; marcarea abonamentelor expirate). Fara mail / SMS, fara bani,
//      fara drepturi;
//  (c) identitati: service_role DOAR pentru fn_verifica_secret, fn_chat_push_preia, fn_chat_push_rezultate (EXECUTE doar service_role); proba,
//      cu JWT-ul utilizatorului (fn_chat_push_proba: doar abonamentul lui);
//  (d) cine o porneste: BD-ul (trigger-ul mesajelor noi + pg_cron la un minut) cu secretul din Vault; un utilizator logat (config, proba: o
//      notificare spre propriul dispozitiv, cel mult una la 30 s); fara secret / fara JWT = 401;
//  (e) confirmare umana: nu e nevoie (notificarea spune doar ca a venit un mesaj; textul doar la cererea destinatarului).
import { createClient } from 'jsr:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { trateaza } from '../_shared/chatPush.mjs'

const URL_SB = Deno.env.get('SUPABASE_URL') || ''
const ANON = Deno.env.get('SUPABASE_ANON_KEY') || ''
const SERVICIU = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
const optiuni = { auth: { persistSession: false, autoRefreshToken: false } }
const sb = URL_SB && SERVICIU ? createClient(URL_SB, SERVICIU, optiuni) : null

Deno.serve((req: Request) => {
  if (!sb || !ANON) return new Response(JSON.stringify({ ok: false, eroare: 'CHAT_PUSH_CONFIGURARE' }), { status: 500, headers: { 'content-type': 'application/json' } })
  return trateaza(req, {
    env: (k: string) => Deno.env.get(k),
    server: { rpc: (nume: string, argumente: Record<string, unknown>) => sb.rpc(nume, argumente) },
    caUtilizator: (auth: string) => {
      const c = createClient(URL_SB, ANON, { ...optiuni, global: { headers: { Authorization: auth } } })
      return { rpc: (nume: string, argumente: Record<string, unknown>) => c.rpc(nume, argumente) }
    },
    // criptarea (aes128gcm) + antetele VAPID; trimiterea o face fetch-ul de mai jos (cu termen), nu biblioteca
    detalii: (abonament: unknown, text: string, o: Record<string, unknown>) => webpush.generateRequestDetails(abonament as never, text, o as never),
    fetchFn: (u: string, o: RequestInit) => fetch(u, o),
    uuid: () => crypto.randomUUID(),
    acum: () => Date.now(),
  })
})
