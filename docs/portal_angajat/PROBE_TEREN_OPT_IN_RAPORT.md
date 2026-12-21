# Probe teren - DESCHIDEREA OPT-IN pentru rolul "teren" (varianta A, planul r4): raport

Autor: Rocky (redari@), 20.12.2026. Brief: `rocky_probe_teren_opt_in`. Stare: **PR draft, NIMIC aplicat, nimic deployat, niciun mesaj trimis,
nicio schimbare de drepturi pe user_module_access / is_owner / roluri, niciun secret, hook-ul Auth NEACTIVAT.**
Baza: branch-ul caii ERP (`portal/calea-erp`, PR #1463, inca neimbinat): **depinde de PR-ul caii ERP, de rebazat dupa merge.**

## 1. Fisiere

| Fisier | Ce e |
|---|---|
| `supabase/migrations/20270307b_probe_teren_opt_in_teren.sql` | migrarea (NEAPLICATA, prin runner) |
| `supabase/revenire/20270307b_probe_teren_opt_in_teren_ROLLBACK.sql` | revenirea (NEAPLICATA) |
| `supabase/tests/20270307b_probe_teren_opt_in_schelet.sql` | schelet de proba: tabelele citite de ecran (forma de dinaintea E1), politicile de productie (textul exact din dump-ul clonei 177) |
| `scripts/pglite/probe_teren_opt_in_baza.mjs`, `..._date.mjs`, `test_probe_teren_opt_in_local.mjs` | proba PGlite (t0 / t1 / t3 / t4 / t5) + fixture-ul PG17 |
| `scripts/portal/probe_amprente.mjs` | generatorul constantelor (preflight, poarta, revenire; `--verifica`) |
| `scripts/portal/test_probe_concurenta_pg17.sh` | proba PostgreSQL 17 real, doua sesiuni (cazul i) |
| `src/ProbeTerenMobil.jsx`, `src/probeTerenLogica.js` | ecranul citeste prin RPC-urile noi (acelasi cod pentru ambele roluri); clientul se poate primi ca parametru; alt client = ecran nou (cheie), raspunsurile intarziate ale ecranului inchis nu mai ating nimic (Jakarinos r1 P2) |
| `src/AppMobilManageri.jsx` | butonul "Probe presiune" intreaba acelasi predicat (`probe_teren_acces`) |
| `src/probeTerenOptIn.test.js`, `src/probeTerenClient.dom.test.jsx`, `src/UscareMobil.test.jsx` | vitest: statice + logica; ecranul REAL in jsdom cu clienti falsi (doar RPC-uri, forma raspunsului, schimbarea clientului); mock-ul /m actualizat la noul predicat |

Numarul migrarii: `20270307b` reverificat pe toate cele 698 de branch-uri `origin/*` (20.12): liber; ultimul existent `20270306c` (+ `20270307a` pe branch-ul caii ERP).

SHA-256 (LF):
- `supabase/migrations/20270307b_probe_teren_opt_in_teren.sql` 94ebbcdf2601e47ab0697328e427c22a654f166c6a57ac035ea003fd5ddbdddc
- `supabase/revenire/20270307b_probe_teren_opt_in_teren_ROLLBACK.sql` b329e042d5c8d88fc17a24ac41e105ff3254c5bbfde2423c7987dd2cb8a3b246
- `supabase/tests/20270307b_probe_teren_opt_in_schelet.sql` f3ce99eddc3ea82e2896a4b1bc326929b6d273d7e11df2af09061320a8d694df

## 2. Ce face migrarea (NEAPLICATA)

| Punct brief | Ce s-a facut |
|---|---|
| A2 ajutatorul unic | `probe_teren_acces(p_scriere)` (NOU, L19): `probe_teren_drept(p_scriere)` PRIMUL; apoi orice cont cu rand `conturi_teren` (ORICE stare) sau rolul SQL real `teren` = EXCLUSIV calea teren: rolul real `teren` + `fn_teren_eligibil` + `fn_portal_sesiune_valida` (15 minute). Altfel (cont ERP) = dreptul, ca azi. DEFINER, STABLE, search_path fix; intoarce doar true / false. EXECUTE authenticated + teren. |
| A1 citirile | 6 functii NOI `fn_probe_teren_proiecte()`, `_active()`, `_tronsoane(proiect)`, `_calcule(proiect)`, `_referinte(tip)`, `_stare(calcul)`: DEFINER, STABLE, search_path fix, coloane explicite, jsonb (fara plafonul max-rows tacut al PostgREST) cu limita 5000 (peste = eroare `pt_limita`, L23). Fiecare verifica `probe_teren_acces(false)` INAINTEA oricarei citiri; refuz generic 42501 `pt_acces`. Filtrul de rand = cel de azi, prin ACELEASI functii ca politicile: proiectele / tronsoanele prin `fn_executie_acces_nerestrans()` + `fn_executie_acces_proprii_citire()` (politica RESTRICTIVE `executie_acces_citire`), ofertele prin `fn_are_acces_ofertare()` (`probe_oferte_rls_sel`), restul tuturor celor cu dreptul (politicile de azi le deschid la `probe_teren_drept(false)` / `true` / `auth.uid() IS NOT NULL`). Fara parametru de identitate. |
| A2 scrierile | Invelisurile `fn_probe_porneste / _citire / _schimba_faza / _opreste_utilaj / _inchide / _completeaza_executie` devin plpgsql: `probe_teren_acces(true)` INAINTE si DUPA writer-ul neschimbat `probe_teren_scrie` (dupa toate asteptarile lui: lacatul global, randul calculului, utilajele, pozele); refuzul de dupa anuleaza toata scrierea. Payload-ul catre writer = VERBATIM cel de azi (idempotenta pe cheie compara continutul; test static). `fn_probe_creeaza_teren` = corpul 20261115a VERBATIM cu dreptul inlocuit de `probe_teren_acces(true)` si reverificat inaintea fiecarui RETURN (test static linie cu linie). |
| A2 GRANT | teren: EXECUTE pe `probe_teren_acces`, cele 6 citiri, `fn_probe_creeaza_teren` si cele 5 RPC-uri de executie ale ecranului (13). Nimic pe tabele, nimic pe storage. |
| A4 poarta | `fn_portal_porti_lipsa_probe()` NOUA = `fn_portal_porti_lipsa_erp()` NEATINSA + exceptiile exacte: `functie:` scos DOAR pentru cele 13, cu ACL exact `{authenticated, postgres, teren}` pe intrari complete (grantor, optiunea de delegare), DEFINER, proprietar postgres, search_path fix; completarea: ACL exact `{authenticated, postgres}`; nicio functie Probe executabila de anon; amprentele (corp / DEFINER / proprietar / configuratie / volatilitate) a 34 de functii (7 noi, 7 redefinite, 20 de dependente: writer-ul, pozele, contorul, dreptul, eligibilitatea, sesiunea, filtrele de proiect / oferta, triggerele); definitia vederii `v_probe_raport`; poarta insasi INVOKER, doar postgres. Portile E1 / F1 / F1c / ERP NU se modifica. Postconditia: poarta Probe dupa = poarta ERP dinainte; EXECUTE-urile authenticated / teren = inainte + EXACT cele declarate; teren fara niciun drept pe tabele / vederi / secvente. |
| preflight | ERP (20270307a) aplicata in forma revizuita (md5 al portii ERP), amprentele celor 7 functii redefinite + 20 de dependente = forma revizuita, ACL-ul celor 7 scrieri = `{authenticated, postgres}` (intrari complete), **politicile de CITIRE de azi ale celor 9 tabele citite direct sau prin `v_probe_raport` (inclusiv `probe_log_utilaje`, Jakarinos r1 P1) + definitia vederii** (amprenta: o politica noua / schimbata = refuz, ca "aceleasi randuri" sa ramana adevarat la aplicare), coloanele citite exista. |
| A6 revenirea | Inainte de orice schimbare: md5 al corpului portii Probe = cel instalat si poarta fara nicio abatere `probe ...` (altfel refuz, nimic suprascris). Apoi REVOKE teren pe cele 6 scrieri, corpurile 20261114a / 20261115a VERBATIM, DROP la cele 8 functii noi; la final amprentele = cele de dinainte, ACL-urile, functiile sterse, poarta ERP = starea de dinainte. **Datele raman** (calculele / operatiile scrise intre timp; NOTICE agregat). |

Fapte verificate (nu presupuse), din dump-ul de schema al clonei 177 (15.12.2026) si din migrari:
- corpurile de productie ale celor 7 functii redefinite si ale dependentelor Probe / Executie / Ofertare = cele din migrarile din depozit (md5 pe `prosrc`, 23 de functii, verificat in t1);
- vederea `v_probe_raport` din proba = productie (md5 pe definitia cu nume calificate);
- politicile de citire ale celor 9 tabele (inclusiv `probe_log_utilaje`): exact cele din schelet (textul din dump).

## 3. Deviatii fata de brief / OPRIRI (de confirmat)

1. **OPRIT: storage (punctul A3).** NU am livrat nimic pe `probe-citiri`. Varianta (i) (politici TO teren + GRANT pe `storage.objects`) nu se poate demonstra sigura in acest PR:
   - rolul `teren` nu are azi USAGE pe schema `storage` (poarta E1 cere exact `information_schema, net, public`); orice deschidere schimba poarta E1;
   - pe `storage.objects` exista politici `TO public` pe alte bucket-uri (ex. documente cu `auth.uid() IS NOT NULL`): un GRANT catre teren le-ar deschide si lui; izolarea ar cere o politica RESTRICTIVE `TO teren` pe bucket + cale (demonstrabila in SQL), DAR
   - serviciul Storage seteaza rolul din token (`teren`) cu propria conexiune: e nevoie ca rolul serviciului sa fie membru al lui `teren` = **schimbare de roluri (interzisa aici)**, iar comportamentul serviciului (cautarea bucket-ului, functiile storage) nu se poate proba local.
   Optiuni (decizie Razvan / coordonatoare):
   - **A.** varianta (i) intr-un PR separat: USAGE pe `storage` + GRANT SELECT, INSERT pe `storage.objects` pentru teren + politica RESTRICTIVE `TO teren` (`bucket_id = 'probe-citiri'`, cale `teren/<calc>/<uuid>.jpg`, `probe_teren_acces`) + apartenenta rolului serviciului Storage la `teren` (rol, cu "da") + proba pe un proiect Supabase de test; schimba poarta E1.
   - **B.** varianta (ii): o functie edge care emite URL semnat de incarcare / citire DOAR dupa `probe_teren_acces(true)` cu JWT-ul apelantului, pe calea `teren/<calc>/<uuid>.jpg` a unui calcul existent; ecranul urca pe URL. Fara drept nou pe storage pentru teren; cere deploy edge (cu fisa a-e).
   - **C.** pana la A / B, **NU se aplica nici aceasta migrare, nici ecranul dependent**, iar conturile teren care lucreaza in Probe raman pe tokenul `authenticated` (hook-ul neactivat pentru ele). Atentie (Jakarinos r1 P2): cu migrarea APLICATA, un cont cu rand `conturi_teren` pe `authenticated` e refuzat (punctul 5), deci C nu inseamna "aplic migrarea si las conturile pe authenticated".
   **Consecinta: fara A / B, un cont `teren` poate crea / porni / citi probe, dar NU poate urca pozele (manometru, ore de bord) => nu poate face citirile si inchiderile care cer poza. Hook-ul NU trebuie activat pentru conturile Probe pana la A / B.**
2. **Brief vs cod: `logistica_active` NU are coloanele `nume` / `cod`** (dump 15.12: `cod_intern`, `marca`, `model`, `nr_inmatriculare` ...). Ecranul de azi cere `select('id,nume,cod')` => citirea utilajelor esueaza (42703) la incarcare, deci ecranul Probe /m da eroare azi la deschidere (de verificat pe productie). `fn_probe_teren_active()` intoarce coloanele REALE (`id, cod_intern, marca, model, nr_inmatriculare`), ordonate dupa `cod_intern`; ecranul compune eticheta ("C-01 Kaeser M50", altfel numarul de inmatriculare). Asta CORECTEAZA un defect existent (comportament vizibil schimbat: ecranul se incarca). De confirmat.
3. **Intrarea contului teren in ecranul Probe NU e livrata**: azi /m da contului teren DOAR portalul (Concediu + Observatii, F1b), cu clientul portalului (sesiunea de 15 minute). Ecranul Probe primeste acum clientul ca parametru (`clientSupabase`), deci se poate monta din portal, dar butonul din portal ramane pentru dupa decizia pe pozele (punctul 1) - altfel teren ar vedea un ecran in care nu poate termina probele.
4. **Mai putin drept decat lista din brief**: teren NU primeste EXECUTE pe `fn_probe_completeaza_executie` (PV / responsabil / diagrama, folosit doar de ecranul ERP) si nici pe ajutatoarele `probe_teren_drept / _bazin / _norma / _referinta_exista / _statii_externe` (citirile si scrierile le cheama ca proprietar). Completarea are totusi aceeasi garda (`probe_teren_acces`) pentru authenticated.
5. **Contul cu rand `conturi_teren` pe rolul `authenticated` (azi: cele 3 conturi teren, hook neactivat) e refuzat de la aplicare** (calea teren cere rolul real `teren` + sesiunea), exact ca regula caii ERP. **Consecinta operationala: dupa aplicarea migrarii si PANA la hook + sesiuni, cele 3 conturi NU mai au Probe.** Migrarea trebuie aplicata in aceeasi fereastra cu activarea hook-ului, si doar dupa decizia pe poze (punctul 1). Alternativa (calea dupa rolul real, nu dupa `conturi_teren`) ar lasa contul teren pe authenticated fara poarta de 15 minute; n-am ales-o (brief: "daca contul e in conturi_teren").
6. **Calcul inexistent**: azi `.single()` dadea eroare generica; acum `pt_proba` ("Proba nu mai exista."). Limita de 5000 / lista: azi PostgREST taia tacut la 1000.
7. **Erorile 42501 pe scrieri** sterg operatia salvata local (comportamentul de azi, neschimbat): o sesiune de 15 minute expirata in timpul unei trimiteri cu raspuns pierdut nu se mai reincearca automat cu aceeasi cheie (pozele sunt legate de cheie, deci o retrimitere cu alta cheie e refuzata `pt_poza_reutilizata`). De discutat la pasul cu pozele (risc rezidual declarat).

## 4. Fisa de securitate a-e

| | Deschiderea Probe pentru rolul teren |
|---|---|
| (a) continut extern citit | nimic nou: datele ERP (proiecte, utilaje, probe); observatiile scrise de teren sunt DATE (se salveaza si se afiseaza ca text) |
| (b) ce scrie / face | DOAR prin writer-ul Probe existent: calcule, citiri, intervale de utilaje, registrul operatiilor; fara mail / SMS, fara bani, fara drepturi |
| (c) identitate | DEFINER postgres, search_path fix; identitatea = `auth.uid()` + rolul SQL real; DOUA surse: profilul ERP cu dreptul (authenticated) SAU contul teren cu dreptul + eligibilitate + sesiunea de 15 minute (teren); fara service_role |
| (d) cine poate apela | doar cine are dreptul explicit Probe (owner / `user_module_access` 'probe_teren'); scrierea: editor / admin; anon / service_role fara EXECUTE; teren fara niciun drept pe tabele |
| (e) confirmare umana | nicio actiune noua; inchiderea probei ramane la teren, ca azi |

## 5. Ce s-a rulat

- **PGlite 0.4 (PostgreSQL 17.5)**, `node scripts/pglite/test_probe_teren_opt_in_local.mjs` (postgres NOSUPERUSER, roluri Supabase, F1a + F1c + calea ERP prin runner, E1 / E2a REALE prin runner, politicile de productie):
  - t0 (11 OK): validatorul runnerului accepta ambele fisiere; refuzuri: fara marcaj, ACL schimbat, WITH GRANT OPTION, politica de citire noua, politica restrictiva noua pe `probe_log_utilaje` (citit doar prin vedere), dependenta schimbata, a doua aplicare, fara 20270307a.
  - t1 (30 OK): 23 de corpuri = productie (dump), vederea = productie; poarta Probe dupa = poarta ERP dinainte; poarta ERP neatinsa vede EXACT cele 13 functii noi ale lui teren; EXECUTE exact; DEFINER / STABLE / VOLATILE / plpgsql; `probe_amprente --verifica`.
  - t3 (4 grupuri, toate asteptarile; oracolul = citirile directe de AZI cu rolul authenticated si politicile reale): (a) paritate ERP pentru owner / editor / viewer / cont restrans pe proiect / cont cu Ofertare pe TOATE citirile (inclusiv starea unei probe pneumatice cu citiri de utilaje la limitele fazelor, Jakarinos r1 P1), scrieri ERP (creare, pornire, schimbare de faza cu poza), idempotenta pe cheie; (f) viewer ERP nu scrie; fara modul -> 42501; tip invalid / calcul inexistent -> eroare, nu gol; (b) teren cu sesiune (flux F1c real: activare + login + sesiune): paritate cu citirile aceluiasi cont azi, creare + pornire + faza + inchidere, autorul = contul teren; (f) viewer teren nu scrie; contul teren pe rolul authenticated (si cu sesiunea pornita) -> refuz; fara session_id -> refuz; (c) sesiune expirata (16 min) / revocata -> 42501 pe TOATE cele 12 functii + acces = false; (d) teren fara modul -> 42501; (e) fisa incetata / cont banat DUPA ce a mers -> 42501; cont teren revocat pe authenticated -> 42501; (g) anon / service_role -> permission denied pe toate; teren NU executa completarea si ajutatoarele; (h) teren cu sesiune: SELECT direct pe 8 tabele / vedere -> permission denied, niciun drept pe relatii, fara storage; (j) contul restrans vede doar lucrarea lui, nu tronsoanele altei lucrari.
  - t4 (18 OK): aplicare -> date teren -> revenire -> functiile (corp, DEFINER, volatilitate, ACL, limbaj) si poarta ERP = exact ca inainte, datele raman, citirile noi dispar, teren nu mai scrie, ERP scrie ca inainte -> reaplicare; revenire fara marcaj -> refuz; DERIVA (corp schimbat pe un invelis / pe acces, GRANT pentru anon, WITH GRANT OPTION) -> revenirea refuza, nimic suprascris.
  - t5 (65 OK): **22 de mutanti** (drept, eligibilitate, sesiune, rolul real, calea dupa conturi_teren, viewer care scrie, filtrul de proiect pe proiecte / tronsoane, proiecte inactive, oferte fara Ofertare, starea / calculele fara acces, crearea fara verificari / cu dreptul vechi, pornirea fara reverificarea de dupa writer / fara cea de la intrare / fara amandoua, GRANT pe tabel / pe coloana pentru teren, completarea / ajutatorul deschise lui teren, citire pentru anon, WITH GRANT OPTION): **fiecare vazut de poarta Probe cu abaterea EXACTA asteptata si refuzat de postconditie**; 18 prinsi si de comportament; 4 doar de poarta, declarat: reverificarea de dupa writer (o prinde PG17), verificarea de la intrare (o acopera reverificarea de dupa), crearea cu dreptul vechi la intrare (idem).
- **PostgreSQL 17.6 REAL** (cluster efemer local, `scripts/portal/test_probe_concurenta_pg17.sh`): C1 crearea teren asteapta lacatul scrierilor, sesiunea de 15 min expira -> 42501, nimic scris; C2 pornirea teren, contul revocat -> 42501, proba neschimbata; C3 pornirea ERP, modulul retras -> 42501; C4 pornirea teren, contul banat -> 42501; C5 control (A elibereaza fara schimbari) -> pornirea reuseste. Asteptarea dovedita in `pg_stat_activity`. **0 abateri.** Mutantul de concurenta (`PROBE_MUTANT=1`, pornirea fara reverificarea de dupa writer): scriptul pica pe C2 / C3 / C4 (7 abateri), cum trebuie.
- Total PGlite: **128 OK, 0 NU** (t0 11, t1 30, t3 4 grupuri, t4 18, t5 65).
- vitest: `src/probeTerenOptIn.test.js` (11: fara citiri directe din tabele, RPC-urile din cod = migrarea, GRANT-urile = listele, payload VERBATIM + verificarea inainte / dupa writer, crearea = 20261115a + inlocuirile declarate, revenirea verbatim, ASCII, erori / forma raspunsurilor / eticheta utilajului), `src/probeTerenLogica.test.js` (15, existente), `src/probeTerenClient.dom.test.jsx` (7: ecranul REAL in jsdom: doar RPC-urile clientului primit, nimic pe clientul global, raspuns fara forma = eroare, refuz = mesajul de drept, clientul schimbat -> ecran nou si raspunsul intarziat ignorat, aceleasi doua cazuri si in React StrictMode (Jakarinos r2; varianta veche a efectului pica pe ele, verificat cu mutant), control cu acelasi client), `src/UscareMobil.test.jsx` + `src/appMobilPortalErp.dom.test.jsx` cu jsdom (25). **Suita completa cu jsdom (head-ul r3, Python UTF-8): 518 fisiere verzi, 12688 de teste** (la prima rulare, cu Python in cp1252, 4 picasera DOAR de mediu si au fost reconfirmate verzi separat - 3 teste ale validatorului: Python pe Windows tiparea "instructiuni" in cp1252 - verzi cu UTF-8; `TvSantier.test.jsx`: temporizare sub incarcare - verde singur); singurul esec, `scripts/noduri_cuplare_import_sql.test.js`, e cunoscut doar local (shebang + CRLF), fisier neatins.
- `npx vite build`: OK. Detectorul portilor Izometrie (`scripts/izometrie/porti_regula.mjs`): OK.

**NU s-a putut rula**: proba pe clona de productie prin runner (aplicare -> revenire -> reaplicare) - o face coordonatoarea; comportamentul serviciului Storage cu rolul teren (punctul 3.1); numarul real de conturi afectate (preflight-ul nu citeste date personale).

## 6. De stiut inainte de aplicare (coordonatoarea / Razvan)

- Ordinea: 20270307a (calea ERP) -> 20270307b. Revenirea: 20270307b INAINTEA lui 20270307a.
- **NU se aplica inaintea deciziei pe poze (3.1) si se aplica in aceeasi fereastra cu activarea hook-ului** (3.5): altfel cele 3 conturi teren pierd Probe intre aplicare si hook.
- Ecranul din acest branch cere migrarea (citirile noi): deploy-ul ecranului DUPA aplicare; revenirea = revenirea ecranului.
- Preflight-ul refuza daca politicile de citire de pe cele 9 tabele s-au schimbat fata de dump-ul din 15.12 (atunci se revede filtrul de rand).

## 7. Regulile L01-L25

- L01: accesul se reevalueaza DUPA ultima asteptare (dupa writer, inaintea fiecarui RETURN la creare), intr-o instructiune noua (READ COMMITTED); PG17 C1-C4.
- L02: n/a (nicio scriere noua in mai multi pasi; fiecare actiune ramane un RPC).
- L03: n/a.
- L04: idempotenta pe cheie neschimbata: payload-ul catre writer VERBATIM (test static), retry cu aceeasi cheie = acelasi calcul (t3).
- L05: comportamentul ecranului la retea / 5xx neschimbat (operatia ramane salvata); 42501 sterge operatia ca azi - risc rezidual declarat (3.7).
- L06: nicio ordine noua de lock-uri (invelisurile si citirile nu iau lock-uri); ordinea writer-ului in antetul migrarii.
- L07: regula impusa in BD (functii DEFINER); teren fara niciun drept pe tabele (t3 h, postconditie, poarta E1).
- L08: `auth.uid()` + rolul SQL real; fara parametru de identitate.
- L09: tinta fiecarui RPC = aceleasi reguli ca azi (proiectul prin filtrele Executie la citire; scrierile prin writer-ul existent); izolarea j.
- L10: n/a (fara secrete).
- L11-L13: n/a.
- L14: o tranzactie (runner), preflight + postconditii; revenirea testata aplicare -> revenire -> reaplicare + deriva.
- L15: poarta noua = poarta ERP + exceptii exacte, amprente din generator (34 de functii + vederea), baseline = productie (dump), postconditia = poarta dinainte.
- L16: n/a.
- L17: n/a (timpul il decid functiile existente: sesiunea, eligibilitatea pe ziua Europe/Bucharest).
- L18: eroare != gol: RPC-urile refuza cu 42501 (nu lista goala), tip invalid = eroare, ecranul cere tablou / forma completa (altfel eroare vizibila), SQL `IS NOT TRUE`.
- L19: un singur predicat (`probe_teren_acces`) folosit de citiri, scrieri si de ecran / /m; filtrele de rand prin functiile politicilor.
- L20: caile legitime testate (owner, editor, viewer, restrans, Ofertare, teren cu sesiune) si refuzurile.
- L21, L22: n/a.
- L23: liste jsonb fara plafonul max-rows tacut, limita explicita cu eroare vizibila.
- L24: ecranul pastreaza tiparul de azi (`live` pe efecte, cheia de creare, blocarea mutatiilor).
- L25: asteptarile din brief + oracolul = citirile directe de azi cu politicile reale; postgres NOSUPERUSER, roluri reale; concurenta pe PG real cu doua sesiuni, bariera si control pozitiv.

## 8. Review Jakarinos

| Runda | Head | Verdict | Esential |
|---|---|---|---|
| r1 | 235bb871 | NO-GO (0 / 1 / 2) | P1: preflight-ul nu fixa politicile pe `probe_log_utilaje` (citit prin `v_probe_raport`) -> adaugat in amprenta + test negativ + paritate pe o proba pneumatica cu citiri de utilaje. P2: schimbarea clientului cu ecranul deschis -> ecran nou pe cheie + raspunsurile intarziate oprite + test DOM. P2: varianta C din raport contrazicea predicatul -> corectata. Q1-Q5: fara alte obiectii |
| r2 | 2680a858 | NO-GO (0 / 0 / 1) | P1 si varianta C inchise; schimbarea clientului corectata, DAR efectul `viu` nu se repunea la setup -> in React StrictMode (setup -> cleanup -> setup) ecranul ramanea blocat cu mesaj fals de drept. Corectat: setup-ul pune `viu = true`; doua teste StrictMode (incarcare + schimbarea clientului cu raspuns intarziat) |
| r3 | 394bb804 | **GO (0 / 0 / 0)** | P2 din r2 inchis (reverificat de el cu React + jsdom: 7 cazuri DOM, mutantul cu efectul vechi pica pe ambele teste StrictMode, demontarea reala nu mai continua citirile). Storage, intrarea din portal si coordonarea cu hook-ul raman DECIZII; GO-ul nu e aprobarea aplicarii |

Commitul de dupa GO schimba doar acest raport.

Brief-urile si raspunsurile: `paw-data/brief/rocky_probe_opt_in_jak_r*.md`, `paw-data/out/rocky_probe_opt_in_jak_r*.log`.
