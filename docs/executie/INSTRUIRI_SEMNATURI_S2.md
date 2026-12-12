# Instruiri zilnice — E3b / S2: funcțiile edge pentru semnături (fișa de securitate a–e)

Completează `INSTRUIRI_SEMNATURI.md` (PR #1398). Depinde de migrarea `20270224a` (S1, PR #1399) — NEAPLICATĂ; funcțiile nu se publică înainte să fie aplicată.

## Ce adaugă
| Funcție | Cine o poate chema | Rol |
|---|---|---|
| `instruiri-semnatura-primeste` | publică (`--no-verify-jwt`, în lista NO_JWT din `deploy-edge-function.yml`) | GET: pagina de desen (canvas). POST `{token, imagine}`: depune semnătura în AȘTEPTARE (nu apare pe documente până o confirmă un om). |
| `instruiri-semnaturi-zi` | autentificată (JWT verificat) + dreptul pe proiect, verificat în BD | POST `{zi_id}`: întoarce, pentru persoanele prezente din dosar, semnătura activă și (dacă există) cea în așteptare, ca data-URL — pentru ecranul de confirmare și pentru PDF. |

Logica e în `supabase/functions/_shared/instruiriSemnatura.mjs` (pură, fără rețea; testată cu `src/instruiriSemnaturaEdge.test.js`, 30 de teste).

## Fișa a–e (pct. 7 din CLAUDE.md)
**(a) Conținut extern citit.** `instruiri-semnatura-primeste`: tokenul și imaginea trimise de oricine are linkul (conținut extern, nedemn de încredere). Imaginea e validată STRICT înainte de orice scriere: prefix `data:image/png;base64,`, base64 strict, ≤ 300 KB, semnătură PNG, IHDR valid, CRC corect pe TOATE bucățile, cel puțin un IDAT, IEND exact la sfârșit, dimensiuni 200–2000 × 60–800, fără interlace, ȘI decodare reală: datele IDAT se desfac (zlib) exact în h × (1 + octeți/rând) octeți, cu plafon de resurse (oprire la mărimea așteptată + 1) și octeți de filtru 0–4. Singura scriere dinaintea validării imaginii e rândul de jurnal / contor al încercării (`fn_instruiri_semnatura_admite`), necesar ca validarea să nu poată fi cerută nelimitat; nu atinge date de afaceri. Nu se interpretează ca instrucțiune; nu există text liber care ajunge în BD. `instruiri-semnaturi-zi`: citește fișiere deja acceptate (PNG validat la depunere / imagini ale HR); se re-validează înainte de afișare.
**(b) Ce poate scrie / face.** F1: un fișier PNG în `hr-semnaturi` la o cale decisă de server (`<angajat>/<data București>_<16 hex>.png`; angajatul vine din token, nu din corp) + RPC-urile `fn_instruiri_semnatura_admite` / `_rezultat` / `fn_instruiri_invitatie_valideaza` / `fn_instruiri_semnatura_depune` (doar rând „în așteptare” + jurnal de încercări). Nu trimite mailuri / mesaje, nu atinge bani, salarii, drepturi sau `hr_semnaturi_electronice` (doar confirmarea umană, în S1, creează rând activ). F2: NU scrie nimic.
**(c) Identitate.** F1 rulează cu `service_role` — justificat: apelantul nu are cont (omul de pe șantier primește un link), iar RPC-urile și bucketul `hr-semnaturi` sunt închise clienților; `service_role` e folosit EXCLUSIV pentru cele 4 RPC-uri rezervate și pentru urcarea / ștergerea fișierului la calea construită de server. F2: dreptul se verifică cu JWT-ul utilizatorului (`fn_instruiri_semnatura_status`); `service_role` doar pentru CITIREA semnăturilor persoanelor din dosarul la care BD a confirmat dreptul (MP-ul nu are drept pe tabelul / bucketul HR).
**(d) Cine o poate porni.** F1: oricine are un link valid; apărări: token de 256 de biți (doar sha256 în BD, 48 h, o singură folosire), limită de rată atomică în BD (8 / token, 30 / IP, 300 global la 10 minute, sub un lock global unic), IP hash-uit cu HMAC-SHA256 pe secretul dedicat `INSTRUIRI_IP_HMAC_KEY` (lipsește ⇒ funcția răspunde 503 și nu face nimic, fără fallback pe altă cheie), răspuns uniform la token necunoscut / expirat / folosit, plafon de corp 450 KB. F2: `verify_jwt = true` + verificarea de rol / proiect în BD (`fn_instruiri_semnatura_status`).
**(e) Confirmare umană.** Semnătura depusă rămâne „în așteptare” până o confirmă un om cu drept pe proiect, care vede imaginea nouă lângă cea veche (S3). Niciun mesaj automat: linkul se copiază și se trimite de către om.

**Secret nou (doar numele):** `INSTRUIRI_IP_HMAC_KEY` — Edge Secrets, citit doar de `instruiri-semnatura-primeste`; îl creează coordonatoarea la deploy (cu „da” direct de la Răzvan).

## Verificare la deploy (coordonatoare) — IP-ul din antete
Limita pe IP (30 / 10 min) e un strat suplimentar: IP-ul se ia din `cf-connecting-ip` / `x-real-ip` (puse de proxy), apoi din ULTIMUL element din `x-forwarded-for`. Garanțiile tari NU depind de antete: 8 încercări / token (token de 256 de biți) și 300 global / 10 min. După deploy, o probă de 1 minut: două POST-uri cu token invalid, unul cu `X-Forwarded-For: 1.2.3.4` fals, și se compară `ip_hash` din `instruiri_semnatura_incercari` (trebuie să fie identic, nu calculat din 1.2.3.4). Dacă diferă, limita pe IP se declară neîncrezătoare în fișa a–e și rămân doar limitele pe token și global.

## Rânduri de înregistrat la aplicare / deploy (NU s-au scris în BD din această sesiune)
- `public.automatizari`: 2 rânduri (`instruiri-semnatura-primeste`, `instruiri-semnaturi-zi`), stare `pregătit` → `activ` la deploy, fișa a–e de mai sus, `secrete_nume = INSTRUIRI_IP_HMAC_KEY` (doar F1).
- `claude_docs` slug `registru_automatizari`: secțiune nouă cu același conținut.

## Ordinea de livrare
1. Merge #1396 (E3), #1398 (plan), #1399 (S1) → 2. aplicarea migrării `20270224a` → 3. secretul `INSTRUIRI_IP_HMAC_KEY` → 4. deploy cele două funcții (workflow, NO_JWT) → 5. S3 (UI).
