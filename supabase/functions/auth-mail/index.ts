// auth-mail — „Send Email Hook” Supabase Auth: mailul de resetare a parolei, trimis prin Resend. NEDEPLOYAT: publicarea, secretul și
// pornirea hook-ului din Dashboard = decizie separată, cu „da” (docs/AUTH_MAIL_HOOK.md).
// Publicare: verify_jwt = false (Supabase Auth nu trimite JWT; e în NO_JWT din deploy-edge-function.yml). Poarta e în cod, înaintea
// oricărei acțiuni: semnătura Standard Webhooks cu SEND_EMAIL_HOOK_SECRET + marcaj de timp + plafon de corp. Fără CORS (nu e apelată din browser).
// Secrete / variabile (DOAR nume): SEND_EMAIL_HOOK_SECRET (nou, generat în Dashboard la pornirea hook-ului), RESEND_API_KEY (existent).
// Logica: ../_shared/authMail.mjs (testată cu vitest în src/parola/authMail.test.js).
import { trateaza } from '../_shared/authMail.mjs'

Deno.serve((req: Request) => trateaza(req, { env: (k: string) => Deno.env.get(k), fetcher: fetch }))
