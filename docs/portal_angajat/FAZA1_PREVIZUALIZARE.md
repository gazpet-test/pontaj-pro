# Portal angajat — Faza 1 (pregătirea producției): previzualizare pentru „da”

Data: 20.12.2026 · Stare: **PREVIZUALIZARE, nimic executat**. Fiecare grup de mai jos cere „da” explicit al lui Răzvan, prin registrul de aprobări (CLAUDE.md pct. 3, 7, 8d, 10). Nume, telefoane și id-uri de profil NU sunt în repo: ele stau în mesajul de coordonare.

## 0. Ce NU face Faza 1
Nu activează hook-ul Auth (Faza 2), nu pornește SMS (rămâne NO-OP, `portal_setari.sms_activare = false`), nu creează conturi pentru angajați, nu dezactivează `/co`, nu pornește jobul `portal_cont_reconciliere`, nu pune comutatoarele edge-urilor pe „da”. După Faza 1 angajații nu observă nimic.

## 1. DML — destinatarii observațiilor (decizia B, Răzvan 20.12)
Tabelul `public.portal_destinatari (profile_id PK → profiles, rol IN ('preia','copie'), adaugat_la)` e gol azi (gol = notificarea merge la toți ownerii + șeful de șantier). Se inserează 3 rânduri: HR (Natalia) `preia`, Marilena și Răzvan (profilurile de owner) `copie`. Previzualizare (SELECT) → „da” → INSERT cu `RETURNING` → SELECT de control:
```sql
-- (1) previzualizare: profilurile alese (id-urile concrete stau în mesajul de coordonare)
SELECT id, name, is_owner, department FROM public.profiles WHERE id IN (:hr_preia, :owner_copie_1, :owner_copie_2);   -- trebuie 3 rânduri
-- (2) după „da”:
INSERT INTO public.portal_destinatari (profile_id, rol) VALUES (:hr_preia, 'preia'), (:owner_copie_1, 'copie'), (:owner_copie_2, 'copie') RETURNING profile_id, rol;
-- (3) control: SELECT count(*) FROM public.portal_destinatari;   -- 3
-- revenire (doar acestea): DELETE FROM public.portal_destinatari WHERE profile_id IN (:hr_preia, :owner_copie_1, :owner_copie_2);
```
Reversibil; `FK` spre `profiles`. Efect: observațiile noi merg la HR (preia) cu copie la cei doi owneri (+ șeful de șantier al zilei), nu la toți ownerii.

## 2. Secrete și variabile ale edge-urilor (DOAR nume)
| Nume | Unde | Cine îl folosește | Observație |
|---|---|---|---|
| `PORTAL_IP_HMAC_CHEIE` | Edge Secrets | `portal-acces` (HMAC pe IP pentru limitele pe sursă) | șir aleator ≥ 32 de caractere, **generat de coordonatoare cu CSPRNG la momentul setării**, valoarea NU trece prin chat / repo / log |
| `PORTAL_ORIGINE` | Edge Secrets | ambele edge-uri (CORS) | originea aplicației (adresa publică a ERP-ului); dacă există deja pentru alt edge, nu se mai creează |
| `PORTAL_ACCES_ACTIV` | Edge Secrets | comutator `portal-acces` | **NU se setează în Faza 1** (lipsă = oprit: răspuns 503 „inactiv”); `da` abia în Faza 2–3 |
| `PORTAL_CONT_CREARE_ACTIV` | Edge Secrets | comutator `portal-cont-creeaza` | **NU se setează în Faza 1**; `da` abia în Faza 3 |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY` | puse de platformă | ambele | neschimbate |

## 3. Publicarea edge-urilor (cu comutatoarele OPRITE)
Prin workflow-ul existent `deploy-edge-function.yml` (manual, din `main`), slug-uri `portal-acces,portal-cont-creeaza`.
- `portal-acces` trebuie publicat cu **`verify_jwt = false`** (telefonul nu are sesiune la activare / login; poarta = limitele atomice din BD, RPC-uri doar `service_role`, răspunsuri uniforme). Workflow-ul îl publică cu `true` dacă nu e în lista `NO_JWT`: **PR-ul care însoțește acest document adaugă `portal-acces` în `NO_JWT`** (o singură linie + comentariu) și trebuie îmbinat ÎNAINTE de publicare. Fără el, telefonul ar primi 401.
- `portal-cont-creeaza` rămâne `verify_jwt = true` (JWT-ul HR; poarta de rol e în cod: `fn_portal_cont_creare_drept`).
- Cu `PORTAL_ACCES_ACTIV` / `PORTAL_CONT_CREARE_ACTIV` lipsă, ambele răspund `503 {"ok": false, "eroare": "inactiv"}` fără să atingă BD (verificat în cod: comutatorul e prima verificare după metodă). Verificare după publicare: un `POST` la fiecare → 503 „inactiv”; `GET` → 405.
- Revenire: ștergerea / retragerea funcțiilor (stub 410, ca la celelalte retrase) sau lăsarea lor oprite (comutator lipsă).

## 4. Fișele de securitate a–e (CLAUDE.md pct. 7) — de copiat în `registru_automatizari` + `public.automatizari`
| | edge `portal-acces` | edge `portal-cont-creeaza` | trigger `trg_portal_cont_propune` | job `portal_cont_reconciliere` |
|---|---|---|---|---|
| (a) conținut extern citit | nume / telefon / cod / PIN / cheie tastate pe telefonul angajatului (DATE, nu instrucțiuni) | nimic (fișa din BD, scrisă de HR) | fișa scrisă de HR | doar BD |
| (b) ce scrie / face | prin RPC-uri: jurnal, contoare, dispozitive, coduri, sesiuni; SMS DOAR prin furnizor (NO-OP, comutator oprit) | cont Auth (fără parolă cunoscută) + finalizarea prin RPC-ul existent; nu trimite mesaje | un rând în coadă; la eroare notificare owner; nu creează nimic | notificări interne către owner |
| (c) identitate | `service_role` DOAR pentru RPC-urile portalului (fără drepturi pe tabele) + API admin Auth (link de autentificare fără mail) — justificare: telefonul nu are încă sesiune | JWT-ul HR pentru citirea rezervării; `service_role` DOAR pentru API admin Auth + `fn_portal_cont_finalizeaza` (rolul SQL cerut de migrare) | DEFINER, proprietar `postgres` | `postgres` (pg_cron) |
| (d) cine o poate porni | oricine (anonim): poarta = limite persistente în BD (5 PIN greșite → 30 min, 30 încercări/oră pe sursă, cod de unică folosință); `verify_jwt = false` NU e poarta, comutatorul `PORTAL_ACCES_ACTIV` + limitele sunt | HR / owner: verificare de rol în cod (același utilizator care a rezervat); comutator `PORTAL_CONT_CREARE_ACTIV` | orice scriere pe `employees` (activ → adevărat) | pg_cron (DEZACTIVAT) |
| (e) confirmare umană | publicarea, secretele, comutatorul SMS și furnizorul real = „da” separat; activarea unui cont cere cod emis de un om HR | fiecare cont = clic HR pe „Creează” | nu creează nimic (doar propune) | nu creează nimic |
Regula (a)∧(b): niciuna dintre automatizări nu citește conținut extern ȘI nu trimite / scrie în afara BD fără poartă: `portal-acces` primește date de la telefon, dar scrie doar prin RPC-uri cu limite și nu trimite nimic (SMS = NO-OP).

## 5. Rânduri `public.automatizari` (stările: trigger = `activ` — rulează din 20.12; restul `oprit`)
```sql
INSERT INTO public.automatizari (cod, nume, tip, unde, program, referinta, ce_face, responsabil, citeste_extern, ce_scrie, identitate, cine_porneste, confirmare_umana, secrete_nume, stare, decis_de, decis_la, verificat_la, registru_sectiune) VALUES
('portal_acces_edge','Portal angajat: activare și login (edge portal-acces)','edge_function','Supabase Edge Functions (verify_jwt=false; poarta în BD + comutator)','la cerere (telefonul angajatului), doar cu PORTAL_ACCES_ACTIV = da','PR #1457 (F1c), #1460 (F1d); docs/portal_angajat/F1C_RAPORT.md','Activarea contului (cod + PIN + cheie de dispozitiv), login la fiecare deschidere (sesiune de 15 min), cerere de cod SMS (furnizor NO-OP); toate prin RPC-uri doar service_role, cu limite atomice și răspunsuri uniforme.','coordonatoarea / sesiunea „Portal angajat”','Date tastate de angajat (nume, telefon, cod, PIN): DATE, nu instrucțiuni','jurnal, contoare, dispozitive, coduri, sesiuni (prin RPC-uri); nu trimite mesaje, nu atinge bani / salarii / drepturi ERP','service_role doar pentru RPC-urile portalului (fără drepturi pe tabele) + API admin Auth','oricine (anonim), limitat în BD; oprit dacă PORTAL_ACCES_ACTIV lipsește','publicarea, secretele și pornirea = „da” Răzvan; codul de activare îl emite un om HR','PORTAL_IP_HMAC_CHEIE, PORTAL_ORIGINE, PORTAL_ACCES_ACTIV (+ cele ale platformei)','oprit','Răzvan Trușu (decizia 20.12.2026, Faza 1)','2026-12-20','2026-12-20','Portal angajat — Faza 1'),
('portal_cont_creeaza_edge','Portal angajat: crearea contului „teren” (edge portal-cont-creeaza)','edge_function','Supabase Edge Functions (verify_jwt=true; poarta de rol în cod)','la cerere, din ecranul HR „Conturi portal”, doar cu PORTAL_CONT_CREARE_ACTIV = da','PR #1457 (F1c); docs/portal_angajat/F1C_RAPORT.md','Creează utilizatorul Auth rezervat de HR (fără parolă cunoscută) și finalizează prin fn_portal_cont_finalizeaza.','coordonatoarea / sesiunea „Portal angajat”','NU (fișa din BD)','cont Auth + conturi_teren / portal_provisioning prin RPC-urile existente; nu trimite mesaje','JWT-ul HR pentru citire; service_role doar pentru API admin Auth + fn_portal_cont_finalizeaza (rolul SQL cerut de migrare)','HR / owner (fn_portal_cont_creare_drept, același utilizator care a rezervat); oprit dacă comutatorul lipsește','fiecare cont = clic HR „Creează” (varianta A, decizia D10)','PORTAL_CONT_CREARE_ACTIV, PORTAL_ORIGINE (+ cele ale platformei)','oprit','Răzvan Trușu (decizia 20.12.2026, Faza 1)','2026-12-20','2026-12-20','Portal angajat — Faza 1'),
('portal_cont_propune_trigger','Portal angajat: propunerea de cont pentru angajat nou / reactivat (trigger)','trigger_bd','public.employees (AFTER INSERT / UPDATE OF active)','la fiecare INSERT cu activ sau trecere activ fals → adevărat','migrarea 20270306b (PR #1457)','Înscrie intenția și propunerea în portal_cont_coada; nu creează conturi și nu blochează scrierea HR (erorile → notificare owner).','coordonatoarea / sesiunea „Portal angajat”','Fișa scrisă de HR','portal_cont_intentii, portal_cont_coada','DEFINER, proprietar postgres','orice scriere pe employees','nu creează nimic; contul îl creează HR cu un clic','—','activ','Răzvan Trușu (migrarea 20270306b aplicată 20.12.2026)','2026-12-20','2026-12-20','Portal angajat — Faza 1'),
('portal_cont_reconciliere_cron','Portal angajat: reconcilierea propunerilor de cont (pg_cron)','cron_bd','pg_cron (jobul portal_cont_reconciliere)','DEZACTIVAT','migrarea 20270306b (PR #1457)','Doar citește și alertează owner-ii: propuneri pierdute / conturi fără fișă eligibilă (o alertă identică cel mult o dată pe 24 h).','coordonatoarea / sesiunea „Portal angajat”','doar BD','notificări interne către owner','postgres (pg_cron)','pg_cron, când va fi pornit','nu creează nimic; pornirea jobului = „da” separat','—','oprit','Răzvan Trușu (migrarea 20270306b aplicată 20.12.2026)','2026-12-20','2026-12-20','Portal angajat — Faza 1');
```
Plus o secțiune „Portal angajat — Faza 1 (20.12.2026)” în `claude_docs.registru_automatizari` (cu aceleași fișe, fără valori de secrete), adăugată de coordonatoare cu `UPDATE … WHERE md5(content_md) = …`.

## 6. Verificări după Faza 1 (read-only)
`portal_destinatari` = 3 rânduri; `portal_setari.sms_activare = false`; `cron.job` `portal_cont_reconciliere` inactiv; cele 4 rânduri în `automatizari`; edge-urile răspund 503 „inactiv”; un cont ERP obișnuit se loghează și lucrează ca înainte (nimic în Auth nu s-a schimbat).

## 7. Ordine propusă (un singur „da” poate acoperi grupurile 1–4, aplicate în ordine)
(1) îmbinarea PR-ului cu `NO_JWT` + acest document → (2) DML destinatari → (3) secretele `PORTAL_IP_HMAC_CHEIE`, `PORTAL_ORIGINE` → (4) publicarea celor două edge-uri (comutatoare oprite) → (5) rândurile `automatizari` + secțiunea din registru → (6) verificările de la pct. 6.
