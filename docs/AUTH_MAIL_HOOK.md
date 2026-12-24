# Mailurile de cont prin „Send Email Hook” (funcția edge `auth-mail` → Resend)

Completează „Am uitat parola” (PR #1512, `docs/PAROLA_UITATA.md`): SMTP-ul propriu al Supabase e oprit, deci mailul de resetare îl trimite
funcția edge `auth-mail`, prin Resend, cu cheia existentă `RESEND_API_KEY`, de la `PontajPRO <rapoarte@gazpet.ro>`.

Cod: `supabase/functions/auth-mail/index.ts` (doar pornirea) + `supabase/functions/_shared/authMail.mjs` (toată logica, fără importuri).
Teste: `src/parola/authMail.test.js` (vitest; semnături calculate independent cu `node:crypto`, Resend fals, mutanți pe porți).

## Ce face

1. Doar `POST`, corp ≤ 64 KB, fără CORS (nu e apelată din browser).
2. Verifică semnătura Standard Webhooks: antetele `webhook-id`, `webhook-timestamp`, `webhook-signature`; HMAC-SHA256 pe
   `<id>.<timestamp>.<corp>` cu secretul `SEND_EMAIL_HOOK_SECRET` (forma din Dashboard `v1,whsec_<base64>`), comparat în timp constant;
   marcajul de timp în ±5 minute. Altfel `401`, nimic trimis. Secret lipsă / stricat = `500`, nimic trimis.
3. Acceptă DOAR `email_action_type = recovery`. Orice alt tip (signup, invite, magiclink, email_change, reauthentication, notificări)
   = refuz `400` „Tipul de mail … nu este folosit de ERP”, logat doar cu tipul. Motiv: în ERP înscrierea publică e oprită, conturile se
   creează din Dashboard / API-ul admin (fără mail), emailul se schimbă prin RPC-ul admin `update_user_email_by_admin`, portalul de teren
   folosește `generateLink` pe server (fără mail).
4. Conturile de teren (`@teren.gazpet.ro` sau `app_metadata.tip_cont = teren`) și conturile dezactivate (`banned_until` în viitor; o
   valoare ilizibilă = tratată ca dezactivat) = `200 {}` fără trimitere (nu se dezvăluie nimic).
5. Linkul: `https://pontaj-pro-sooty.vercel.app/parola-noua` (constantă, aceeași ca `ORIGINE_ERP` din `src/redari/domeniuPublic.js`)
   + `?din=chat` DOAR dacă `redirect_to` e exact `…/parola-noua?din=chat` + `#token_hash=<hash>&type=recovery`. Orice alt `redirect_to`
   = varianta implicită; gazda nu vine niciodată din payload. `token_hash` în afara formei `[A-Za-z0-9_-]{8,256}` = `400`, nimic trimis.
6. Mailul (română, HTML simplu + text): subiect „Resetarea parolei contului Gazpet”, ce e, butonul „Alege parola nouă”, linkul în clar,
   „merge o singură dată și expiră după o oră”, „dacă nu ai cerut tu, ignoră mailul”. Destinatar = exact `user.email` din payload.
7. Resend: `Idempotency-Key = auth-mail/<webhook-id>` (Resend deduplică aceeași cheie 24 h; o cerere nouă de resetare = alt
   webhook-id = alt mail, ca înainte), încercare de cel mult 2,5 s, trimiterea în cel mult 4 s de la sosirea cererii. Corpul cererii
   trebuie să sosească în 1 s (altfel `400`, fără să aștepte anularea fluxului). O singură reluare, doar la 429 / 5xx și doar dacă mai
   încape. Timeout / rețea = rezultat necunoscut, fără reluare din funcție. Răspuns: `200 {}` la trimis; altfel
   `{"error":{"http_code","message"}}`: `503` + `Retry-After: 1` = necunoscut / reîncercabil, `500` = refuzat de furnizor sau eroare
   internă. Supabase reia un hook HTTP doar la 429 / 503 cu `Retry-After` (până la 3 ori, cu pauză), dar în ACELAȘI buget total de 5 s:
   după o trimitere care a consumat ~4 s, reluarea Supabase practic nu mai încape, iar omul vede mesajul neutru și poate cere alt link.
8. Jurnal (Edge Functions → `auth-mail` → Logs): `ev`, `motiv`, `tip`, `domeniu` (doar domeniul adresei), `rezultat`, `status`,
   `incercari`. Fără token, fără cod OTP, fără adresa întreagă, fără corpul furnizorului.

## Fișa de securitate (CLAUDE.md pct. 7)

- **(a) Conținut extern citit**: payload-ul semnat de Supabase Auth. Singurul text venit de la un om e adresa scrisă la „Am uitat parola”,
  dar Supabase cheamă hook-ul doar pentru un cont existent, iar destinatarul e adresa contului (`user.email`), nu ce a scris cineva.
  `redirect_to` e tratat ca ostil (doar alege între două variante fixe).
- **(b) Ce poate face**: trimite UN mail de resetare, doar către titularul contului. Nu scrie în BD, nu atinge bani sau drepturi.
- **(c) Identitate**: fără client Supabase, fără `service_role`. Folosește doar `RESEND_API_KEY` (existent) și `SEND_EMAIL_HOOK_SECRET`.
- **(d) Cine o poate porni**: `verify_jwt = false` (Supabase Auth nu trimite JWT; e în `NO_JWT` din `deploy-edge-function.yml`).
  Poarta = semnătura HMAC cu secretul hook-ului, verificată înaintea oricărei acțiuni. Indirect, oricine poate cere un mail de resetare
  pentru o adresă (comportamentul standard „Am uitat parola”), limitat de Supabase (rate limit) și de pauza de 60 s din ecran; mailul
  ajunge doar la titular.
- **(e) Confirmare umană**: nu e nevoie de un pas suplimentar: mailul pleacă doar la titularul contului, la cererea făcută în ecranul de
  intrare, și nu face nimic până când titularul nu deschide linkul și apasă „Continuă”. (a) și (b) se ating doar prin adresa contului,
  nu prin conținutul cererii.

## Pornirea (o face sesiunea coordonatoare, cu „da”-ul owner-ului; ordinea contează)

1. Merge PR + deploy funcția `auth-mail` din workflow-ul „Deploy edge function (manual)” (slug `auth-mail`, intră automat cu `--no-verify-jwt`).
2. Proba fără secret: un `POST` fără antete de semnătură la `https://<proiect>.supabase.co/functions/v1/auth-mail` → `401`,
   nimic trimis (funcția refuză și cât timp secretul lipsește: `500 Configurare incompletă`).
3. Dashboard → **Authentication → Auth Hooks** (în unele versiuni „Hooks”) → **Add hook → Send Email hook** → tip **HTTPS** →
   URL-ul de la pasul 2 → **Generate secret** → se copiază secretul (`v1,whsec_…`). NU se activează încă.
4. Dashboard → **Edge Functions → Secrets** → secret nou **`SEND_EMAIL_HOOK_SECRET`** = valoarea copiată (întreagă, cu `v1,whsec_`).
5. Înapoi la hook → **Enable / Create**. De acum TOATE mailurile de cont trec prin funcție (Supabase nu mai trimite nimic singur).
6. Verificări: Authentication → URL Configuration → Redirect URLs cu `…/parola-noua**` (Supabase validează `redirect_to` înaintea
   hook-ului); „Email OTP Expiration” = 3600 s (altfel textul „o oră” nu mai e adevărat); notificările de securitate ale contului
   (Authentication → Emails / Notifications: „password changed” etc.) rămân OPRITE — funcția le-ar refuza și acțiunea ar putea pica.
   Șablonul „Reset Password” din Dashboard nu mai e folosit (textul e în funcție).

## Proba (pe un cont de test cu căsuța proprie, nu pe colegi)

- „Am uitat parola” în ERP → mailul vine de la `PontajPRO <rapoarte@gazpet.ro>`; linkul duce la `/parola-noua`, „Continuă” → parola nouă.
- Din `/chat/` → linkul are `?din=chat`. Un cont `@teren.gazpet.ro` → nu pleacă nimic (în jurnal `cont_teren`).
- Jurnalul funcției: `auth_mail_trimitere … rezultat: trimis`; Resend → Emails: un singur mail pe cerere.
- Notă: linkul duce MEREU la ERP-ul de producție (și pentru cereri făcute de pe preview / local).

## Oprirea

- **Oprirea tuturor mailurilor de resetare, cu hook-ul activ (recomandat la incident)**: Edge Functions → Secrets → se șterge
  `SEND_EMAIL_HOOK_SECRET`. Funcția răspunde imediat `500 Configurare incompletă` și nu mai trimite nimic; în ERP omul vede mesajul neutru.
  Repornire: se pune înapoi secretul din hook (sau Generate secret nou → secret actualizat → hook salvat).
  Pentru ca blocarea să țină, hook-ul RĂMÂNE ACTIV: dezactivarea lui anulează această blocare (funcția nu mai e chemată deloc).
- **Dezactivarea hook-ului** (Authentication → Auth Hooks → Send Email hook → **Disable**) NU este o oprire: cu providerul Email activ și
  fără SMTP propriu, Supabase revine la serviciul lui implicit de mail (limitat la membrii echipei proiectului și la foarte puține mailuri
  pe oră), cu șablonul din Dashboard, fără filtrele de aici (teren / dezactivat). Se folosește DOAR când revenirea la mecanismul de mail
  al Supabase (sau la un SMTP propriu) este intenționată. `RESEND_API_KEY` NU se șterge (o folosesc și alte funcții).
- Rotirea secretului: Generate secret nou în hook → actualizat `SEND_EMAIL_HOOK_SECRET` → salvat hook-ul (între cei doi pași cererile primesc 401).
