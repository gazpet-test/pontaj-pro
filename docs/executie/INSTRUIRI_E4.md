# Instruiri zilnice — E4: trimiterea pe mail, alertele de dimineață și copierea pe NAS

Stare: **pregătit, NEAPLICAT / NEPUBLICAT / NEINSTALAT** (decizia 12.12.2026: „nimic pe producție peste noapte”). Aplicarea, publicarea și instalarea le face coordonatoarea, după „da” Răzvan.

## Ce face (deciziile beneficiarului 12.12.2026)
1. **PDF-ul zilei** (permis → utilaje → PV, deja confirmat în ERP) se trimite pe mail (Resend) către **MP și șeful de șantier ai proiectului**, **la 5 minute după confirmare** și **niciodată după 09:00** (ora României, în ziua dosarului). Dacă a trecut de 08:55 sau confirmarea e din altă zi, NU se mai trimite singur: apare „✉️ Trimite acum” (cu confirmare explicită).
2. **Alerte către MP** la **08:30** și **08:50** (ultima, „URGENT”), luni–sâmbătă, doar pe proiectele cu instruiri pornite și FĂRĂ dosar confirmat în ziua respectivă. O singură dată pe proiect / zi / tip.
3. **Copiere pe NAS** în `\\192.168.1.52\Proiecte_in_Executie\<folder proiect>\instruiri zilnice\` (subfolderul se creează dacă lipsește; folderul proiectului trebuie să existe), după modelul `gazpet-facturi-sync`. Folderul vine DOAR din setarea proiectului `folder_nas` (nu se ghicește).
4. **Calea PDF-ului se verifică înainte de atașare / copiere** (riscul rezidual din E3: calea e scrisă de client la confirmare): trebuie să fie EXACT `<proiect>/instruiri/<data>/instruiri_<data>_<sufix>.pdf`, verificată în SQL (`fn_instruiri_cale_pdf_ok`), în edge și în worker.

## Piese
| Piesă | Fișier | Rol |
|---|---|---|
| Migrarea 20270226a | `supabase/migrations/20270226a_instruiri_trimitere_nas.sql` (+ `.l15.tsv`, revenire, teste) | coloane de stare pe dosar, `folder_nas`, tabela `instruiri_alerte`, 12 funcții (regulile de timp în SQL) |
| Migrarea 20270226b | `supabase/migrations/20270226b_instruiri_trimite_cron.sql` | UN job pg_cron `instruiri_trimite` (`* 5,6 * * 1-6` UTC); se aplică ULTIMA |
| Funcția edge | `supabase/functions/instruiri-trimite/index.ts` + `_shared/instruiriTrimite.mjs` | modul cron (poartă `x-intern-secret`) și modul manual („Trimite acum”, JWT) |
| Workerul NAS | `scripts/nas_instruiri_sync.cjs`, `nas_instruiri_lib.cjs`, `nas_instruiri_docker-compose.yml` | copiază PDF-urile; model de instalare (NEINSTALAT) |
| Ecranul | `src/instruiriZilnice/*` | „Trimite acum”, starea mail / NAS, câmpul „Folder NAS” în Setări proiect |

## Fișa de securitate a–e (CLAUDE.md pct. 7) — pentru `instruiri-trimite` și workerul NAS
**(a) Conținut extern citit.** NICIUNUL din surse externe: datele vin din tabelele ERP scrise de personal (prezență, nume, setări) și din PDF-ul generat de ERP. Singurul text care ajunge în mail din BD e numele proiectului și data (scăpate HTML în `emailDosar` / `emailAlerta`); adresele vin din `profiles.email` ale MP / șefului de șantier (validate cu regex, plafonate la 10 / 5). Workerul NAS citește PDF-ul din Storage la o cale verificată și NU interpretează conținutul (doar semnătura `%PDF-` și plafonul de 10 MB). Nu citește mailuri, formulare publice sau documente scanate ⇒ condiția (a)∧(b) din regula tare NU se atinge.
**(b) Ce poate scrie / face.** Edge: trimite mail prin Resend către MP / șeful de șantier ai proiectului (adrese din `profiles`, nu din cerere) și scrie starea prin RPC-uri dedicate (`fn_instruiri_trimitere_*`, `fn_instruiri_alerta_*`) — nu are INSERT / UPDATE direct pe tabele. Nu atinge bani, salarii, drepturi. Worker: scrie fișiere PDF în `<folder proiect>/instruiri zilnice/` (nu suprascrie, nu șterge) și marchează `nas_synced` prin `fn_instruiri_nas_marcheaza`.
**(c) Identitate.** Edge: `service_role` doar pentru RPC-urile rezervate lui și pentru CITIREA PDF-ului din `executie-contracte` la calea verificată; în modul manual dreptul îl verifică BD cu JWT-ul utilizatorului (`fn_executie_acces_*`). Worker: `service_role` pe NAS (ca `gazpet-facturi-sync`), justificat: rulează fără utilizator, RPC-urile lui sunt singurele scrieri. Funcțiile de serviciu au EXECUTE DOAR pentru `service_role` (postcondiție în migrare).
**(d) Cine o poate porni.** Cron: antet `x-intern-secret` verificat în BD (`fn_verifica_secret`, Vault `INTERN_EDGE_SECRET`, fail closed); orice altceva → 401 înainte de orice. Manual: JWT valid + drept de scriere pe proiect (în BD) + dosar confirmat + stare netrimis / eșuat; după 09:00 / altă zi doar cu `confirma_tarziu = true` (verificat în BD). `verify_jwt = false` e necesar pentru cron (în `NO_JWT`) și NU e suficient: poarta e în cod. Workerul nu are intrare de rețea (buclă cu interval).
**(e) Confirmare umană.** Trimiterea automată are loc DOAR pentru un dosar pe care MP-ul l-a confirmat explicit (butonul „Confirmă prezența și generează PDF”); alertele sunt interne (către MP). Retrimiterea după eșec și trimiterea târzie sunt acțiuni explicite („Trimite acum”). Un rezultat **necunoscut** (5xx / rețea / dosar anulat între timp) NU se retrimite singur: rămâne „rezultat necunoscut” până decide omul (verifică în Resend / Trimise).

### Garanții de corectitudine
- **O singură trimitere:** revendicare atomică (un UPDATE condiționat `netrimis → in_curs`, reguli de timp repetate în el) + cheie de idempotență Resend `instruiri-zi-<id>`; testat cu 12 sesiuni paralele și cu cursa automat ↔ manual (`..._concurenta.sh`, inclusiv mutant).
- **Fără blocaje:** `in_curs` fără răspuns peste 15 minute → `necunoscut` (`fn_instruiri_trimitere_expira`).
- **Dosar anulat în timpul trimiterii:** rezultatul „trimis” devine „necunoscut” (mailul a plecat, dosarul nu mai e confirmat).
- **Cine poate declanșa trimiterea AUTOMATĂ:** doar un dosar confirmat de MP-ul, șeful de șantier sau owner-ul proiectului (`confirmat_de`, verificat în SQL la listare și la revendicare). Orice alt scriitor poate confirma dosarul (regula din E3), dar mailul nu pleacă singur: rămâne „Trimite acum”.
- **Destinatari:** `profiles.email` pentru `mp_employee_id` și `sef_santier_employee_id`; se cer AMBELE roluri configurate (aceeași persoană pe ambele = o singură adresă). Dacă lipsește adresa valabilă a oricărui rol configurat ⇒ NU se trimite nimănui și starea e „eșuat” cu rolul lipsă în motiv (vizibil pe ecran).
- **Termenul de 09:00:** ora se citește din nou la fiecare revendicare, iar înainte de apelul Resend se reverifică (o rulare care trece de 09:00 nu mai trimite). „Trimite acum” (manual) NU e legat de fereastră: e decizia beneficiarului (planul din `INSTRUIRI_ZILNICE.md`: „după 09:00 doar buton manual cu avertisment”; confirmare între 08:55 și 09:00 → trimitere imediată), cu confirmare explicită verificată în BD.
- **Coada NAS:** intră doar dosarele proiectelor cu `folder_nas`; un dosar sărit / eșuat iese din coadă 10 minute (`nas_ultima_incercare`) și motivul se vede pe dosar (`nas_eroare`), deci un eșec persistent nu blochează dosarele de după el. Scrierea: lock exclusiv pe dosar în subfolderul de destinație, fișier temporar cu nume unic + rename, marcarea legată de calea PDF-ului și verificată (false = eroare).

## Ordinea de livrare (obligatorie)
1. `20270226a` (migrare L15, după „da” Răzvan; probă pe clonă făcută: apply → rollback → reapply, manifest, dry-run, probe cu mai multe sesiuni).
2. Merge-ul PR-ului E4 (clientul citește coloanele noi; înainte de migrare butoanele nu apar și ecranul se comportă ca azi).
3. Publicarea funcției `instruiri-trimite` (workflow de deploy; `verify_jwt=false` din `NO_JWT`) + **probă manuală**: dosar de test, „Trimite acum” către o adresă de probă (decizie Răzvan, nu în producție reală).
4. `20270226b` (cronul) — abia acum. Înainte de ea nimic nu pornește singur.
5. Setarea `folder_nas` pe proiecte (Setări proiect) și instalarea workerului NAS (model: `nas_instruiri_docker-compose.yml`, cheia service_role doar în mediul containerului).
6. Rânduri în `public.automatizari` (instruiri-trimite, cron, worker NAS) și în `registru_automatizari` — fără valori de secrete (nume: `RESEND_API_KEY`, `INTERN_EDGE_SECRET` în Vault, `SUPABASE_SERVICE_ROLE_KEY` pe NAS).
Revenire în ordine inversă: scoate cronul (`20270226b_…_ROLLBACK`), oprește workerul, apoi `20270226a_…_ROLLBACK` (refuză dacă există alerte / trimiteri începute / `folder_nas`).

## Riscuri rămase
- **Ora de iarnă / vară:** regulile folosesc `Europe/Bucharest` în SQL; cronul rulează în fiecare minut 05:00–06:59 UTC și acoperă ambele regimuri (testat pe clonă cu EET și EEST).
- **Sărbători legale:** alertele rulează luni–sâmbătă fără calendar de sărbători (o alertă în plus într-o zi liberă; nu trimite nimic altceva).
- **Destinatari fără email pe profil:** trimiterea nu pleacă (stare „eșuat” vizibilă). MP / șeful trebuie să aibă `profiles.email`.
- **Mailul pleacă fără intervenție** în fereastra 5 minute – 09:00: de aceea confirmarea prezenței rămâne gestul de control al MP-ului; după confirmare nu mai există „anulare mail” (anularea dosarului nu retrage un mail plecat).
- **Resend** poate răspunde ambiguu (timeout): starea „necunoscut” cere verificare manuală (nu retrimite orbește).
- **Workerul NAS** presupune un folder de proiect existent și setat; altfel sare și loghează (nu creează foldere de proiect).
