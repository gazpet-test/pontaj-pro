# Chat Web Gazpet — notificări cu aplicația închisă (Web Push)

Pasul 3 al Chat-ului Web. Când cineva scrie în chat, colegii primesc o notificare pe telefon / calculator chiar dacă aplicația e închisă.
Două livrări: **A** = baza de date (migrarea `20270313a`, NEAPLICATĂ) + funcția edge `chat-push` (NEPUBLICATĂ); **B** = clientul
(butonul de notificări, `public/sw.js`). B merge și fără A: butonul spune „indisponibil deocamdată”, fără eroare.

## Cum funcționează

1. Clientul cere permisiunea DOAR la apăsarea clopoțelului, se abonează la serviciul de push al browserului și trimite abonamentul prin
   `fn_chat_push_aboneaza` (un rând pe dispozitiv; endpoint unic; cel mult 20 de dispozitive pe cont).
2. La un mesaj nou, trigger-ul `tg_chat_push_mesaj_nou` (pe instrucțiune) pune în `chat_push_coada` câte o sarcină pe (mesaj, abonament) —
   în ACEEAȘI tranzacție cu mesajul — și cheamă funcția edge prin `pg_net` (pleacă doar după COMMIT). Coada și apelul au fiecare blocul
   lor de erori: orice eroare e prinsă, mesajul se scrie ORICUM; un apel picat lasă sarcinile în coadă, pentru plasă.
3. Edge-ul preia loturi (`fn_chat_push_preia`, lease cu token, `SKIP LOCKED`). Preluarea închide întâi TOATE sarcinile scadente care nu mai
   trebuie trimise (mesaj șters, destinatar ieșit, abonament expirat, cheie veche, 5 încercări), deci un lot mai scurt decât limita = nimic
   altceva de trimis. Chiar înainte de fiecare cerere, edge-ul întreabă din nou (`fn_chat_push_verifica`, CAS pe token): ce a devenit
   netrimisibil între timp se anulează și nu mai pleacă. Trimite notificările criptate (Web Push standard, `aes128gcm` + VAPID, biblioteca
   `web-push@3.6.7`, doar pe server) și scrie rezultatele (`fn_chat_push_rezultate`, CAS pe token).
4. Plasa: `pg_cron` la un minut (`chat_push_plasa`) șterge abonamentele expirate, ale conturilor inactive și pe cele cu un 404 / 410
   înregistrat în coadă după ultima reabonare, apoi curăță coada și cheamă edge-ul doar dacă a rămas ceva de trimis. O dovadă 404 / 410 încă
   valabilă nu se curăță oricât de veche ar fi (un abonament ocupat la o rulare se șterge la următoarea).

**Destinatari**: membrii ACTUALI ai chat-ului, fără autor, fără cei cu „fără sunet” (`muted`) sau `notifications_enabled = false`, chat
nearhivat, cont activ (`fn_chat_utilizator_activ`). Owner-ul ERP care nu e membru NU primește. Aceeași regulă (o singură funcție,
`fn_chat_push_destinatar`) se aplică la punerea în coadă ȘI din nou la trimitere (cine a ieșit între timp nu mai primește).

**Conținutul** (minim): titlul = numele chat-ului; textul = „Mesaj nou de la <prenume>”, FĂRĂ textul mesajului. Opțiunea pe utilizator
„arată textul” (`fn_chat_push_setari`) pune începutul mesajului (cel mult 160 de caractere). Plus numărul de necitite pentru iconiță și
calea RELATIVĂ a conversației (`u` = `/chat/c/<id>`, fără domeniu): `sw.js` o deschide pe originea lui (chat.gazpet.ro sau ERP-ul).
Forma (v = 1): `{ v, c: chat, m: mesaj, u, t: titlu, b: text, n: necitite }`; proba: `{ v, proba: true, u: '/chat/', t, b, n: 0 }`.

**Reluări**: 429 / 5xx / timeout / rețea = din nou după 30 s, 2, 10, 30, 60 min (sau `Retry-After`, cel mult 1 oră), cel mult 5 încercări;
404 / 410 = abonamentul expirat: sarcina rămâne „eșuat / abonament_expirat” (dovada), abonamentul e marcat dacă nu e ocupat și oricum șters
de plasă pe baza dovezii; alte 4xx = eșuat. Și notificarea de probă: 404 / 410 marchează abonamentul testat (`fn_chat_push_proba_expirat`,
cu JWT-ul omului, doar versiunea testată) și clientul primește 410 (își face abonament nou). Mesaj șters înainte de trimitere = nu se mai trimite. Coada se curăță
(terminate > 3 zile, netrimise > 1 zi). Unicitate (mesaj, abonament).

## Etapa 3 (migrarea `20270327a`, NEAPLICATĂ): mențiuni, conversații în doi, audio

- **Mențiunea trece de „fără sunet”** (decizia owner-ului, ca la WhatsApp): un membru menționat (`@Prenume Nume`, același contract ca
  `src/chat/chatMentiuni.js`, funcția `fn_chat_mentionati`) primește notificarea chiar dacă a pus chat-ul pe „fără sunet”. Rămân blocate:
  `notifications_enabled = false`, chat arhivat, cont inactiv, cine nu (mai) e membru, autorul. Aceeași funcție
  (`fn_chat_push_destinatar(chat, user, autor, mentionat)`; forma veche cu 3 argumente = fără mențiune) la punerea în coadă ȘI la
  preluare / verificare, cu textul de ACUM al mesajului (un mesaj editat fără mențiune nu mai trece de „fără sunet”).
- **Textul**: „<prenume> te-a menționat” sau, cu „arată textul”, „<prenume> te-a menționat: <început>” (cel mult 160). Mesaj vocal:
  „<prenume> a trimis un mesaj vocal”; fișier audio: „<prenume> a trimis un fișier audio”. Conversație în doi: titlul = numele celui care scrie.
- **Cheie nouă** `me: true`, DOAR când destinatarul e menționat (altfel cheia lipsește). `v` rămâne 1; `sw.js` de azi verifică `v === 1` și ignoră
  cheile necunoscute, deci notificarea merge și fără client nou.
- **Edge-ul `chat-push` NU trebuie republicat**: trimite conținutul primit de la BD (`fn_chat_push_preia` / `fn_chat_push_verifica`) fără să-l
  citească sau să-l refacă; numele RPC-urilor și forma rândurilor nu se schimbă.
- **Trigger-ul**: mențiunile se calculează O dată pe mesaj (nu pe destinatar), doar dacă textul are `@`; orice eroare (inclusiv a calculului) e
  prinsă: mesajul se scrie, doar notificarea lipsește. Măsurat pe PGlite, grup de 30 de membri cu 30 de abonamente: 3,4 ms / mesaj fără
  mențiune (ca înainte, 3,3), 5,7 ms cu o mențiune, 5,8 ms cu 5 mențiuni.
- **Mesajul vocal pe un ecran neactualizat**: notificarea arată textul de mai sus; în chat, un ecran de dinainte de etapa 3 arată doar textul
  mesajului (`🎤 Mesaj vocal (m:ss)`) și documentul atașat, fără player.
- **r2, `fn_is_chat_member` / `fn_is_chat_admin`**: pe o conversație în doi un client nemembru primește `false` (ca la un chat inexistent).
  Calea notificărilor nu se schimbă: coada se calculează în tranzacția autorului (membru) sau pe calea server (postgres / `service_role`), unde
  răspunsul e cel adevărat; testul SQL (secțiunile P și V) le verifică pe amândouă. Aplicarea: vezi `CHAT_WEB.md`, „Aplicare si revenire (comenzile exacte, r2)”
  (runner cu `--plafon-tranzactie-ms 15000`).

## Ce pune owner-ul (DOAR nume aici; valorile le generează el)

| Ce | Unde | Comanda de generare |
|---|---|---|
| `CHAT_PUSH_SECRET` | Vault (înainte de migrare; migrarea refuză fără el) | `select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'CHAT_PUSH_SECRET', 'apelul BD -> edge chat-push');` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Edge Secrets | `npx web-push@3.6.7 generate-vapid-keys --json` (publicKey -> PUBLIC, privateKey -> PRIVATE) |
| `VAPID_SUBJECT` | Edge Secrets | contactul serviciului (NU o adresă personală): `https://chat.gazpet.ro` (sau o căsuță generică a firmei, `mailto:...`) |
| `CHAT_PUSH_ORIGINE` | Edge Secrets | originile din care clientul cheamă edge-ul (CORS), separate prin virgulă: `https://chat.gazpet.ro,https://pontaj-pro-sooty.vercel.app` |

Cheia publică VAPID ajunge la client prin edge (`{ actiune: 'config' }`), fără rebuild. La schimbarea cheilor VAPID, clientul se reabonează
singur la pornire (abonamentele cu cheia veche sunt anulate la trimitere, `cheie_veche`). Rotirea `CHAT_PUSH_SECRET`: ca la celelalte
secrete interne (`_VECHI` acceptat de `fn_verifica_secret` doar pe durata rotirii).

## Ordinea de aplicare

1. Secretele de mai sus (Vault + Edge Secrets).
2. Proba pe clonă: `CHAT313A_CLONA=da supabase/tests/20270313a_chat_web_push_clona.sh <jurnal> <system_identifier>` (cere 20270312a aplicată
   și un `CHAT_PUSH_SECRET` DE PROBĂ pe clonă; nicio cerere HTTP nu pleacă).
3. Migrarea `20270313a` prin runner (`scripts/livrare_migrare.sh`, versiunea 20270313100000). Revenirea:
   `supabase/revenire/20270313a_chat_web_push_ROLLBACK.sql` (refuză dacă există abonamente / setări / sarcini: se golesc întâi, cu „da”).
4. Publicarea edge-ului `chat-push` (workflow-ul de deploy, verify_jwt = false — e în `NO_JWT`).
5. Livrarea B (clientul). Fără 1–4, clientul arată „indisponibil deocamdată”.

## Fișa de securitate (CLAUDE.md pct. 7)

- **(a) Conținut extern citit**: textul mesajelor (scris de colegi) — intră în notificare DOAR dacă destinatarul a pornit „arată textul”, nu e
  interpretat. Răspunsurile serviciilor de push: doar codul HTTP și `Retry-After`.
- **(b) Ce poate scrie / face**: trimite notificări DOAR spre serviciile de push ale browserelor (listă fixă: Google, Mozilla, Microsoft,
  Apple — aceeași regulă în BD și în edge, verificată de teste); scrie doar starea cozii și marcarea abonamentelor expirate. Fără mail / SMS,
  fără bani, fără drepturi.
- **(c) Identitate**: trigger-ul și plasa rulează ca proprietarul funcțiilor (DEFINER, `search_path` fix); edge-ul folosește service_role
  DOAR pentru `fn_verifica_secret`, `fn_chat_push_preia`, `fn_chat_push_verifica`, `fn_chat_push_rezultate` (EXECUTE doar service_role). Abonarea, setarea, proba și marcarea după o probă cu 404 / 410
  rulează cu JWT-ul omului (`auth.uid()`, niciodată un id din parametri); clientul vede / șterge doar abonamentele LUI (RLS).
- **(d) Cine o poate porni**: BD-ul, cu secretul din Vault (comparat în BD, fail closed — `verify_jwt` nu e poartă, cheia anon e și ea un
  JWT valid); un utilizator logat doar pentru `config` și o notificare de probă spre propriul dispozitiv (cel mult una la 30 s).
- **(e) Confirmare umană**: nu e nevoie — notificarea spune doar că a venit un mesaj; textul apare doar la cererea destinatarului.

Rând nou în `automatizari` / `registru_automatizari` (sesiunea care aplică): trigger `tg_chat_push_mesaj_nou`, cron `chat_push_plasa`,
edge `chat-push`, secretele de mai sus (doar numele).

## Limite cunoscute

- iPhone / iPad: notificările merg doar după „Adaugă pe ecranul principal” (iOS 16.4+); clientul spune asta.
- Android: economisirea bateriei poate întârzia notificările; clientul dă indiciul.
- `Topic` = chat-ul: dacă telefonul e offline, serviciul de push păstrează doar ultima notificare a fiecărui chat (TTL 1 zi).
- O preluare reluată după un lease expirat (edge oprit la mijloc) poate livra de două ori; pe dispozitiv a doua înlocuiește prima (aceeași
  etichetă pe chat).
- O cerere deja plecată spre serviciul de push nu se mai poate opri: un mesaj șters în secunda trimiterii poate tot ajunge ca notificare
  (fără text, dacă destinatarul n-a pornit „arată textul”).
- Un dispozitiv care se reabonează exact cât sosește un 410 pentru vechiul abonament poate fi șters de plasă; clientul se reabonează singur
  la următoarea pornire.

## Teste

- `supabase/tests/20270313a_chat_web_push.test.sql` — drepturi, abonare, destinatari, trigger (inclusiv coada stricată), preluare,
  rezultate, plasă, probă, setări, necitite (rulat local pe PGlite și pe clonă).
- `supabase/tests/pglite/20270313a_chat_web_push_local.mjs` — aplicare + test, revenire = starea de dinainte, refuzuri, reaplicare,
  mutanți (fiecare regulă slăbită pe rând trebuie să pice testul).
- `supabase/tests/20270313a_chat_web_push_migrare.test.js` — forma pentru runner, blocurile comune cu 20270312a, drepturile declarate.
- `src/chatPushEdge.test.js` — edge-ul cu rețeaua înlocuită: 201, 404, 410, 429 (+ `Retry-After`), 5xx, timeout, rețea, secretul, proba,
  verificarea dinaintea fiecărei cereri.
- `supabase/tests/20270313a_chat_web_push_clona.sh` — proba prin runner-ul real + concurență pe două sesiuni: abonament blocat la mesaj nou,
  preluare concurentă pe sarcini comise (`SKIP LOCKED`, cu control 55P03), 410 cu abonamentul blocat (dovada din coadă păstrată și când e
  veche, ștergerea de plasă). Curățarea ei e în `supabase/tests/20270313a_chat_web_push_clona_curata.sql`, rulată și pe PGlite (t4).
