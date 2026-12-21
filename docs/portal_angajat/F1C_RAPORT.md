# Portal angajat - FAZA 1c: raport (login B + conturi propuse)

Autor: Rocky (redari@), 20.12.2026. Specificatia: `docs/HR/PORTAL_ANGAJAT_SPEC.md` v7 (sectiunile 2.5, 5, 6, 7, 7b). Brief: `rocky_portal_f1bc.md`
(sectiunea F1c) + `rocky_portal_f1c.md`. Stare: **PR draft, NIMIC aplicat, nimic deployat, niciun mesaj trimis, nicio schimbare de drepturi.**

## 1. Dependente si ordine

- Branch `portal/f1c-login`, pornit din `portal/f1b-ui` (#1454, care sta peste `portal/f1a-bd-rebased` #1453): ecranul HR "Conturi portal"
  se monteaza langa fila F1b "Observatii portal" in `HR.jsx`. De rebazat dupa merge-ul #1453 / #1454.
- **Numarul migrarii: `20270306b`, nu `20270306a`** (cum cerea brief-ul): `20270306a` exista deja pe `origin/logistica/km-ore-bord`
  (`20270306a_logistica_km_ore_bord.sql`); runnerul deriva versiunea din nume, deci doua `20270306a` s-ar ciocni.
- Ordinea de aplicare: 20270304a (aplicata) -> 20270305a (F1a) -> [deploy #1454] -> 20270305b -> **20270306b (F1c)**. Preflight-ul F1c cere
  F1a aplicata EXACT (amprenta `fn_portal_angajat_curent` = cea din poarta F1 + md5 pe corpul portii F1).
- Revenirea: **20270306b se revine INAINTEA lui 20270305a** (F1c redefineste `fn_portal_angajat_curent` din F1a). Revenirea F1c pune corpul
  F1a VERBATIM si verifica amprenta F1a la final.

## 2. Ce face migrarea 20270306b (NEAPLICATA)

| Punct brief | Ce s-a facut |
|---|---|
| Dispozitive | `portal_dispozitive`: cheia (32 octeti aleatori generati in browser) se pastreaza DOAR ca sha256; max 2 active / cont, numarate sub lock-ul contului. Revocare de HR (`fn_portal_dispozitiv_revoca`) sau automata (10 PIN gresite / 24 h). |
| Coduri de activare | `portal_coduri_activare`: doar sha256(cont:cod); SMS = 6 cifre, 10 min, **legat de numarul catre care a plecat** (`telefon_e164`); QR = 24 de caractere, 10 min; hartie = 10 caractere (XXXXX-XXXXX), 7 zile; alfabet fara confuzii, generat prin respingere (fara bias). Un cod activ pe cont SI pe canal (SMS / fata in fata). Consum atomic: CAS pe `stare = 'activ'` SI pe expirare cu ceasul real (`expira_la > clock_timestamp()`, dupa lock-uri); legat de contul fisei alese de HR; jurnal. |
| PIN | bcrypt cost 10 (`extensions.crypt` + `gen_salt('bf', 10)`); refuz: aceeasi cifra, secvente +1 / -1 (si cu trecere 9 -> 0), ababab, abcabc, aabbcc, data nasterii (ZZLLAA / AALLZZ / LLZZAA din `data_nasterii` SI din CNP), ultimele 6 cifre ale telefonului din fisa. |
| Limite (persistente, atomice) | sursa (HMAC pe IP, calculat de edge cu `PORTAL_IP_HMAC_CHEIE`, doar numele) 30 / ora, sub lock consultativ, refuzurile pe sursa NU se jurnalizeaza (jurnalul nu creste nelimitat); PIN: 5 gresite consecutive -> blocare 30 min (si PIN-ul corect e refuzat), 10 gresite / 24 h pe dispozitiv -> dispozitiv revocat (reactivare prin HR); cheia sau numele gresit consuma la fel o incercare; coduri: 5 gresite -> codul blocat + activarea contului blocata 24 h (inclusiv cererile SMS); HR emite un cod nou -> deblocat; SMS: 3 / 24 h / cont. Toate scrise prin `RETURN`, nu prin `RAISE` (altfel contoarele s-ar anula). |
| Raspunsuri uniforme | `fn_portal_login` / `fn_portal_activare_confirma` intorc EXACT `{"ok": false}` la orice refuz, dupa un calcul bcrypt (si pe calea de refuz); `fn_portal_sms_cere` intoarce mereu `ok = true` (doar edge-ul vede daca trimite). Raspunsuri distincte (`pin_slab`, `dispozitive_maxim`) DOAR dupa un cod valid (nu se pot folosi la enumerare); codul nu se consuma. Edge-ul: aceeasi durata minima (900 ms), lista alba de campuri. |
| Sesiunea de 15 minute | `fn_portal_angajat_curent` (punctul unic de identitate F1a) cere in plus `fn_portal_sesiune_valida`: `auth.uid()` + `session_id` din JWT (`auth.jwt()`, corp verificat = ancora de productie din 19a) + sesiune pornita, nerevocata, `expira_la > clock_timestamp()` (TTL ABSOLUT, CHECK <= 15 min de la verificarea PIN-ului), pe versiunea curenta a contului, de pe un dispozitiv activ. Login nou = versiunea creste (CAS sub lock) si sesiunile vechi se revoca. Tichet unic (2 min) emis la login, legat o singura data de sesiunea GoTrue prin `fn_portal_sesiune_porneste`. Restul corpului F1a neschimbat. |
| Rezolvarea fisei | nume (cuvinte sortate, fara diacritice, cel putin doua) + telefon normalizat `+407xxxxxxxx` (`fn_portal_candidati`, o singura definitie). B (SMS) DOAR daca numarul e confirmat fata in fata pe fisa (`portal_telefon_confirmat`: HR tasteaza numarul vazut; se confirma doar daca e cel din fisa) SI e unic intre fisele active (`fn_portal_telefon_valabil`, la emitere SI la consum). **Orice schimbare a numarului din fisa anuleaza confirmarea** (trigger `trg_portal_telefon_schimbat`, fail-closed; A -> B -> A ramane neconfirmat; o schimbare doar de forma nu). Candidatii se recitesc DUPA lock-uri (fisele FOR SHARE -> conturile). Altfel C. |
| Calea B | `fn_portal_sms_cere` -> rand `portal_sms_trimiteri` "de_trimis" INAINTEA predarii (L04) -> edge -> furnizor (DOAR NO-OP) -> `fn_portal_sms_rezultat` (CAS, o singura data). Comutator `portal_setari.sms_activare` OPRIT la instalare, fara RPC de pornire. |
| Calea C | `fn_portal_activare_emite(fisa, 'qr'|'hartie')` (HR / owner, nu pe propria fisa): codul afisat O SINGURA DATA operatorului. |
| Conturi propuse | `portal_cont_coada` + trigger `trg_portal_cont_propune` (AFTER INSERT activ / UPDATE OF active fals -> adevarat pe `employees`): DOAR inscrie (1) intentia (`portal_cont_intentii`: ultima activare) si (2) propunerea (o propunere deschisa pe fisa, UNIQUE partial), in sub-blocuri separate; sare propunerea pe fisele cu cont ERP sau cu cont teren (orice stare); EXCEPTION + `lock_timeout = 1s` pe functie: o eroare sau o coada blocata NU blocheaza scrierea HR, owner-ii primesc o notificare. Stergerea unei fise nu e blocata (FK-urile coada / confirmare / intentii = ON DELETE CASCADE). |
| Reconciliere | `fn_portal_cont_reconciliere()`: doar citeste si alerteaza owner-ii (o alerta identica cel mult o data / 24 h): propuneri lipsa = intentie (activare dupa instalare, inclusiv REACTIVAREA unei fise de la instalare) fara propunere deschisa sau creata DUPA ea, pe fisa eligibila fara profil / cont / rezervare (fara backfill), conturi active pe fise neeligibile, rezervari blocate > 1 h, conturi "in_creare" > 1 h. Job pg_cron `portal_cont_reconciliere` la 15 min, **creat DEZACTIVAT**. |
| Ecranul HR | `src/HrConturiPortal.jsx` (fila "Conturi portal"): propuneri, starea contului, telefonul (doar starea + ultimele 3 cifre), dispozitive; confirmare telefon, cod pe hartie / QR (biblioteca `qrcode`, deja in dependinte), revocare dispozitiv, resetare acces, "Nu crea (motiv)". "Creeaza cont" = fluxul EXISTENT `fn_portal_cont_pregateste` cu JWT-ul HR + edge-ul de creare; **dezactivat** (`CREARE_ACTIVA = false`) pana la publicarea edge-ului (o rezervare fara edge ar ramane blocata). |
| Edge (NEDEPLOYAT) | `supabase/functions/portal-acces` (activare B / C + login; logica in `_shared/portalAcces.mjs`) si `supabase/functions/portal-cont-creeaza` (logica in `_shared/portalContCreare.mjs`). Hook-ul Auth ramane NEACTIVAT. |
| Poarta F1c | `fn_portal_porti_lipsa_f1c()` = poarta F1 (neatinsa) + exceptiile F1c declarate exact (functiile teren de sesiune, identitatea redefinita, ACL pe clase, amprentele a 33 de functii, tabele fara drepturi client, **structura tabelelor** (constrangeri + indecsi, amprenta), **definitia completa a trigger-elor** (`pg_get_triggerdef`: evenimente, UPDATE OF, WHEN, functie) + niciun alt trigger pe tabelele F1c). Postconditia: poarta F1c dupa = poarta F1 dinainte. Generator: `node scripts/portal/f1c_amprente.mjs [--verifica]`. |

Rolul `teren` primeste EXECUTE DOAR pe 3 functii noi (`fn_portal_sesiune_porneste / _inchide / _stare`) si nimic pe tabele. Login-ul, activarea
si SMS-ul: EXECUTE DOAR `service_role` (verificat si in corp: rolul SQL real, nu un claim). HR: `authenticated` + `fn_concediu_este_hr` in corp,
inainte si DUPA lock-uri, niciodata pe propria fisa.

## 3. Fise de securitate (a-e) - de copiat in `registru_automatizari` + `public.automatizari` la punerea in productie

| | edge `portal-acces` | edge `portal-cont-creeaza` | trigger `trg_portal_cont_propune` | job `portal_cont_reconciliere` |
|---|---|---|---|---|
| (a) continut extern | nume / telefon / cod / PIN / cheie tastate pe telefon (DATE) | nimic (fisa din BD) | fisa scrisa de HR | doar BD |
| (b) scrie / face | prin RPC-uri: jurnal, contoare, dispozitive, coduri, sesiuni; SMS DOAR prin furnizor (NO-OP in F1c) | cont Auth (fara parola cunoscuta) + finalizarea prin RPC-ul existent | un rand in coada; la eroare notificare owner | notificari interne owner |
| (c) identitate | `service_role` DOAR pentru RPC-urile portalului (fara drepturi pe tabele) + API admin Auth (link de autentificare fara mail) | JWT-ul HR pentru citirea rezervarii; `service_role` DOAR pentru API admin Auth + `fn_portal_cont_finalizeaza` (rolul cerut de 19a) | DEFINER postgres | postgres (pg_cron) |
| (d) cine porneste | oricine (anonim): poarta = limitele din BD; comutator `PORTAL_ACCES_ACTIV` | HR / owner: poarta de rol in cod (`fn_portal_cont_creare_drept`, acelasi utilizator care a rezervat); comutator `PORTAL_CONT_CREARE_ACTIV` | orice scriere pe employees | pg_cron (DEZACTIVAT) |
| (e) confirmare umana | publicarea, secretele, comutatorul SMS si furnizorul real = "da" separat | fiecare cont = clic HR | nu creeaza nimic | nu creeaza nimic |

Secrete (doar nume): `PORTAL_IP_HMAC_CHEIE`, `PORTAL_ACCES_ACTIV`, `PORTAL_ORIGINE`, `PORTAL_CONT_CREARE_ACTIV` (+ cele puse de platforma).

## 4. Deviatii / interpretari (de confirmat)

1. **Numarul migrarii 20270306b** (coliziune, sectiunea 1).
2. **Emiterea codurilor C**: doar HR / owner (`fn_concediu_este_hr`), nu si "seful de santier cu drept" (ar cere un drept nou).
3. **Confirmarea telefonului "pe fisa"**: tabel separat `portal_telefon_confirmat` (fara coloana noua pe `employees`); anulata de trigger la orice
   schimbare a numarului (spec: "se invalideaza la orice schimbare"); trigger-ul e fail-closed (o eroare anuleaza scrierea HR).
4. **Cheia de intentie a propunerii**: "o propunere deschisa pe fisa" (UNIQUE partial), nu "employee_id + versiunea fisei" (`employees` nu are
   versiune). Starea "rezolvat" o pune HR (doar daca exista cont teren).
5. **Reconcilierea nu re-inscrie** propunerile pierdute (brief: "doar citeste si alerteaza"); spec 6.1 spunea "se re-inscriu". Intentia de cont
   (`portal_cont_intentii`, ultima activare) o scrie trigger-ul separat de propunere, ca reconcilierea sa vada propunerile pierdute.
6. **Eligibilitatea pe calea server** (`fn_portal_cont_eligibil_server`) dubleaza predicatul `fn_teren_eligibil` fara garda de identitate (care
   cere `auth.uid() = cont`); paritate testata pe 8 cazuri. Dreptul de creare (`fn_portal_cont_creare_drept`) dubleaza predicatul
   `fn_portal_cont_pregateste` (owner sau orice rand `hr`); paritate testata pe 5 profiluri.
7. **Un singur PIN pe cont**: activarea unui al doilea dispozitiv (cu cod) seteaza PIN-ul ales atunci si revoca sesiunile.
8. **Dezactivarea `/co` la activare** (spec 4.1 / D8): NU e in F1c (atinge `employees` / edge-ul `concediu-mobil`); de facut cu "da", separat.
9. **Revocarea dispozitivelor la incetarea contractului**: nu se face automat; `fn_teren_eligibil` (la login si la fiecare apel) blocheaza oricum.
10. **Retentia de 12 luni** a jurnalului: nu e implementata (job nou, cu fisa a-e).
11. **Ecranul angajatului pentru activare / login** (in `/m`): NU e in F1c (brief-ul cere migrarea, edge-ul si ecranul HR); propun F1d dupa "da"
    pe edge + hook.

## 5. Ce s-a rulat

- **PGlite 0.4 (PostgreSQL 17.5)**, `node scripts/pglite/test_portal_f1c_local.mjs`: validatorul runnerului pe ambele fisiere, refuzurile
  migrarii (fara F1a / fara marcaj / `auth.jwt()` schimbat / identitatea F1a schimbata / a doua aplicare), drepturile si poarta, utilitarele,
  paritatea predicatelor dublate, comportamentul (sesiune, limite, uniformitate, activare, SMS, HR, coada + reconciliere), revenirea (refuz cu
  date / cu jobul pornit / fara marcaj; aplicare -> revenire -> stare F1a identica -> reaplicare) si **mutantii migrarii, fiecare prins DE
  COMPORTAMENT (aplicat fara postconditii) SI de poarta / postconditie (aplicat intreg)**; cei 2 mutanti de CONCURENTA ("fara recitire dupa
  lock-uri", "ceasul de dinaintea lock-urilor") se probeaza pe PostgreSQL real (`F1C_MUTANT=<nume>`: scriptul pica pe C12, respectiv C10).
- **PostgreSQL 17.6 REAL** (cluster efemer local, `scripts/portal/test_f1c_concurenta_pg17.sh`): **12 scenarii** cu doua sesiuni (C1-C12; C10 = codul expira in timp ce activarea asteapta, C11 = cererea SMS vs schimbarea numarului, C12 = cererea SMS vs redenumirea fisei), asteptarea
  dovedita in `pg_stat_activity`, rezultatul ACELUIASI apel B dupa deblocare.
- vitest: `src/portal/hrConturiLogica.test.js` + `src/portal/portalAcces.test.js` (logica ecranului, statice fata de migrare, edge-urile cu
  clienti falsi, CORS) + `src/HrConturiPortal.dom.test.jsx` (ecranul real in jsdom: clic -> RPC, codul afisat o singura data); `src/izoPortiRegula` + `src/izoPortiReconciliere`; detectorul `scripts/izometrie/porti_regula.mjs`: F1c "nu atinge perimetrul".
- `npx vite build`: OK.

**NU s-a putut rula**: proba pe clona de productie prin runner (apply -> rollback -> reapply), cu securizarea + F1a aplicate (coordonatoarea);
edge-urile pe Deno (nedeployate; logica testata pe Node).

## 6. Regulile L01-L25

- L01: fiecare RPC care scrie ia intai lock-ul (sursa -> contul FOR UPDATE -> dispozitive / coduri ORDER BY id), apoi verifica drept / stare /
  contor (C1-C8 pe PG real).
- L02: login (contoare + sesiune + jurnal), activarea (cod + dispozitiv + PIN + sesiuni + jurnal), SMS (cod + trimitere + jurnal) = cate un RPC.
- L03: CAS pe `stare = 'activ'` (cod), `session_id IS NULL` + versiune (tichet), `de_trimis` (SMS), versiunea propunerii.
- L04: trimiterea SMS "de_trimis" inaintea predarii, rezultatul o singura data; crearea contului: cheie per fisa in browser + provisioning_id.
- L05: edge: eroare RPC / Auth = 503 "temporar" (necunoscut), nu refuz; creare: necunoscut -> recitire pe acelasi provisioning_id, fara creare oarba.
- L06: ordinea scrisa in antetul migrarii, aceeasi pe toate caile (si revenirea).
- L07: tabelele fara niciun drept client (nici service_role); scrierile doar prin DEFINER; jurnal append-only.
- L08: teren = `auth.uid()` + `session_id` din JWT; HR = `auth.uid()`; server = rolul SQL `service_role` (exceptie declarata); niciun employee_id ca identitate.
- L09: tintele HR verificate (cont activ / eligibil, nu propria fisa); dispozitivul revocat verificat fata de contul lui.
- L10: PIN bcrypt, refuz data nasterii / CNP / telefon; telefonul NU e parola (B = cod SMS + PIN + cheia dispozitivului); secrete doar ca nume.
- L11-L13: n/a (regex-urile din SQL ancorate, fara backslash).
- L14: o tranzactie (runner), preflight + postconditii; revenirea: LOCK, refuz cu date / configurare, DROP la tot, aplicare -> revenire -> reaplicare.
- L15: amprentele functiilor de care depinde F1c (F1a, eligibilitatea, HR, `auth.jwt()` = ancora de productie); poarta F1c = F1 + exceptii exacte.
- L16: UNIQUE pe cheie (sha256) / cod / tichet / session_id; un cod activ pe cont + canal; o propunere deschisa pe fisa.
- L17: expirarile pe `clock_timestamp()`; ziua nu intervine.
- L18: refuz != eroare (edge 503); lista HR: eroare afisata, lista goala = "nimic de afisat".
- L19: o singura cheie de nume / telefon / PIN slab; predicatele dublate au teste de paritate.
- L20: caile legitime testate (activare, login, a doua sesiune, iesire, reset, reactivare); operatiile de siguranta (revocare, reset) fara cote.
- L21, L22: n/a (fara AI).
- L23: lista HR pe pagini keyset (1..200) pana la pagina goala; ordine neasteptata = eroare.
- L24: ecranul HR: token de generatie + montat; o singura actiune in zbor; reincarcare dupa fiecare actiune.
- L25: asteptarile scrise din spec; roluri reale (teren / authenticated / service_role / anon), postgres NOSUPERUSER; concurenta pe PG real cu doua sesiuni.

## 7. Review Jakarinos

| Runda | Verdict | Esential |
|---|---|---|
| r1 | NO-GO (0 / 5 / 3) | SMS: codul nelegat de numar + recitirea dupa lock; expirarea cu ceasul de dinaintea lock-ului; cota pe sursa numara candidatii (oracol de omonimi); CORS lipsa pe edge-ul de creare; "Creeaza" disparea dupa un rezultat necunoscut; reconcilierea la reactivare; definitia exacta a trigger-ului; bcrypt pe fiecare refuz. DECIZIE: A -> B -> A |
| r2 | NO-GO (0 / 1 / 2) | toate punctele r1 inchise; P1: un refuz la reluarea crearii stergea cheia unei rezervari existente; P2: pierderea simultana a ambelor scrieri ale trigger-ului; P2: DEFAULT-urile lipseau din amprenta structurii |
| r3 | NO-GO (0 / 1 / 1) | P2-3 inchis; P1: cheia stearsa si la cont in_creare (finalizarea neconfirmata); P2: ramurile fara rand / cu rand "inactiv" nu verificau propunerea |
| r4 | NO-GO (0 / 0 / 1) | ambele puncte r3 inchise; P2: propunerea putea ramane deschisa dupa crearea contului (raspuns pierdut / inchidere esuata), fara actiune in ecran |
| r5 | **GO (0 / 0 / 0)** | punctul r4 inchis, fara regresii pe corectiile r1-r3; DECIZIE: F1c acceptat ca schelet inert; productia cere proba pe clona, Deno si aprobarile de activare |

Brief-urile si raspunsurile: `paw-data/brief/rocky_f1c_jak_r1..r5.md`, `paw-data/out/rocky_f1c_jak_r1..r5.log`.

SHA-256 (LF) pe head-ul cu GO (commit eba778af; migrarea neschimbata de la r4):
- `supabase/migrations/20270306b_portal_f1c_login_conturi.sql` 41acd22ddd6136009dc63af2696af9510e528824341c8af05a6b8e120a629c6c
- `supabase/revenire/20270306b_portal_f1c_login_conturi_ROLLBACK.sql` 54cf49abec93224e37b915b72833d83b2c72be413865cd9a2b6e4b7e198bb352

## 8. Corectiile r1 (runda 2)

- P1-1: codul SMS poarta numarul (`telefon_e164`); la consum: numarul tastat = numarul codului, confirmat si unic ACUM (`fn_portal_telefon_valabil`, aceeasi la
  emitere); la emitere si la consum, candidatii se recitesc dupa lock-uri (fisele FOR SHARE -> conturile). Plus trigger-ul care anuleaza confirmarea
  la orice schimbare a numarului (rezolva si DECIZIA A -> B -> A, conform spec). Probe: PGlite (anulare, numar devenit comun, numar schimbat +
  reconfirmat, A -> B -> A), PG real C11 / C12 + mutantul "fara recitire" prins de C12.
- P1-2: ceasul (`v_now`) dupa lock-uri; expirarea pe `clock_timestamp()` in potrivire SI in CAS-ul de consum. PG real C10 + mutantul "ceasul de dinaintea
  lock-urilor" prins de C10.
- P1-3: o singura intrare CU sursa pe cerere; auditul pe candidat fara sursa (si revocarea automata a dispozitivului fara sursa). Proba: 2 candidati =
  1 intrare pe sursa; mutant prins.
- P1-4: `portal-cont-creeaza`: OPTIONS + CORS (originea `PORTAL_ORIGINE`, antetele supabase-js) pe toate raspunsurile; acelasi set de antete pe `portal-acces`.
- P1-5: "In creare" cu cheia locala = "Continua crearea" (aceeasi cheie, aceeasi rezervare); cheia se sterge doar la cont finalizat sau la refuzul cert
  al rezervarii; un refuz / necunoscut al edge-ului o pastreaza. `CREARE_ACTIVA` ramane `false`. localStorage indisponibil = nimic trimis.
- P2-6: `portal_cont_baseline` inlocuit de `portal_cont_intentii` (ultima activare, scrisa separat de propunere); reconcilierea: intentie fara propunere
  deschisa sau creata dupa ea. Probe: reactivarea unei fise de la instalare; propunerea veche respinsa nu ascunde reactivarea.
- P2-7: poarta compara `pg_get_triggerdef` complet (+ stare) si structura tabelelor (constrangeri + indecsi); mutantii "WHEN (false)" si "FK fara CASCADE" prinsi.
- P2-8: bcrypt pe TOATE refuzurile (format invalid, cheie folosita, pin_slab, dispozitive_maxim); PIN-ul trivial nu mai e verificat inaintea codului (doar
  dupa un cod valid). Proba: fiecare refuz >= 20 ms (bcrypt ~40 ms; o cale fara bcrypt raspunde in cativa ms) + mutantul "format fara bcrypt" prins.
- In plus (proactiv): IP-ul pentru plafon = antet pus de infrastructura (cf-connecting-ip / x-real-ip / ULTIMA intrare x-forwarded-for), nu prima valoare
  aleasa de client; antetul real al platformei se confirma la publicare.

## 9. Corectiile r2 (runda 3)

- P1: cheia crearii se sterge DOAR cand contul exista (finalizat de edge sau vazut de server la incarcarea listei); un refuz al unei reincercari
  (sesiune expirata, drept retras) nu o mai sterge. Test de ecran (jsdom): rezervare comisa + raspuns pierdut -> 401 -> continuare cu ACEEASI cheie
  -> cheia stearsa abia la cont finalizat, propunerea inchisa "rezolvat".
- P2-2: `portal_cont_intentii` = STAREA fiselor (activ / inactiv): fotografia de la instalare + fiecare schimbare a lui `active` (si dezactivarea),
  scrisa de trigger separat de propunere. Reconcilierea vede: fisa noua fara rand (ambele scrieri pierdute la INSERT), randul "inactiv" pe o fisa
  activa (ambele scrieri pierdute la reactivare), activarea dupa instalare fara propunere deschisa / ulterioara. Probe: PGlite (ambele scrieri
  blocate, la INSERT si la reactivare; propunerea normala respinsa nu e "lipsa"), PG real C13. Ramane (declarat): o dezactivare SI reactivarea
  ulterioara pierdute amandoua (doua esecuri la momente diferite) + notificarea owner esuata.
- P2-3: amprenta structurii include coloanele (tip, NOT NULL, DEFAULT, IDENTITY, GENERATED); mutantul "DEFAULT creat_la = now()" prins de poarta si
  de comportament.

## 10. Corectiile r3 (runda 4)

- P1: cheia crearii se sterge la incarcare DOAR pentru `cont_stare = 'activ'` (cont finalizat); `in_creare` (Auth creat, finalizarea neconfirmata)
  o pastreaza. Test de ecran: Auth creat -> finalizarea 503 -> reincarcare (cont in_creare) -> "Continua crearea" cu ACEEASI cheie -> stearsa abia
  la cont activ.
- P2: reconcilierea cere acoperirea prin propunere pe TOATE ramurile (propunere deschisa, sau creata dupa ultima stare inregistrata / dupa
  instalare cand randul lipseste); starile inconsistente (scrierea starii pierduta) se numara separat (`stari_inconsistente`), fara alerta.
  Probe: doar starea pierduta + propunerea reusita (fisa noua si reactivare), inainte si dupa respingere; mutantul "fara acoperire cand randul
  lipseste" prins.

## 11. Corectia r4 (runda 5)

- P2: actiunea HR "Marcheaza rezolvat" pe orice propunere deschisa a unei fise care are deja cont (serverul o inchide doar atunci), cu rezultatul
  verificat (CAS pe versiune; necunoscut = reincarcare + verificare); fisa ramane in "De lucru" cat propunerea e deschisa; dupa crearea contului,
  esecul inchiderii propunerii e spus explicit. Teste de ecran: raspunsul finalizarii pierdut -> cont activ + propunere deschisa -> "Marcheaza
  rezolvat"; inchiderea esuata dupa finalizare -> mesaj -> "Marcheaza rezolvat".
