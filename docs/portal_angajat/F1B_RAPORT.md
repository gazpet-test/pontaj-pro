# Portal angajat - FAZA 1b: raport (ecranele)

Autor: Rocky (redari@), 19.12.2026. Specificatia: `docs/HR/PORTAL_ANGAJAT_SPEC.md` v7 (PR #1448). Brief: `rocky_portal_f1bc.md` (+ `rocky_portal_f1.md`).
Branch `portal/f1b-ui`, pornit din `origin/portal/f1a-bd-rebased` (PR #1453). **Depinde de #1453 (migrarile 20270305a / 20270305b), de rebazat dupa merge.**
Nimic aplicat, nicio schimbare de drepturi, niciun deploy, niciun mesaj. F1c (login B + conturi) NU e in acest PR (vezi sectiunea 8).

## 1. Ordinea de punere in productie (obligatorie)

1. 20270304a (APLICATA) -> 2. **20270305a** (F1a, #1453) -> 3. **merge + deploy F1b** (acest PR) -> 4. **20270305b** (retrage cele 3 RPC-uri vechi).
- F1b NU se imbina inaintea aplicarii 20270305a: ecranul HR cheama deja `fn_concediu_hr_decide / _perioada / _reasigneaza` (fara 305a, butoanele
  de semnare / respingere / perioada ar primi "functia nu exista").
- 20270305b se aplica DOAR dupa ce F1b e in productie (cerinta din antetul ei). Proba de contract (sectiunea 4) ruleaza cu 305a + 305b aplicate.
- Pana la F1c nu exista conturi cu rolul `teren` activ (hook-ul de token e neactivat): sectiunile angajatului din /m raman inerte.

## 2. Ce face F1b

| Punct brief | Fisier | Ce face |
|---|---|---|
| 1 | `src/TabConcedii.jsx`, `src/concediiHr.js` | Semnare MP / HR si respingere -> `fn_concediu_hr_decide(cerere, pas, motiv, stare vazuta, versiune vazuta)`; perioada -> `fn_concediu_hr_perioada` (zilele le calculeaza serverul); buton nou "Reasigneaza" (alt MP sau HR) -> `fn_concediu_hr_reasigneaza` (CAS pe stare + aprobatorul vazut + versiune). Motivul pasului MP: cerut de la om pe cererile din portal si pe cele atribuite altui aprobator; pe cererile ERP la care HR e aprobatorul desemnat (aprobator unic) motivul e fix si adevarat (`MOTIV_HR_APROBATOR`), fiindca RPC-ul il cere mereu. Respingerea cere motiv. La conflict lista se reincarca si mesajul spune CE s-a schimbat (starea, aprobatorul, perioada sau "nu mai apare"). Rezultat necunoscut (retea / 5xx) = reincarcare + "verifica starea", fara repetare automata. Dupa aprobarea HR, PDF-ul se face din randul RECITIT (RPC-ul nou intoarce doar id / stare / versiune). Cele 3 RPC-uri retrase de 305b nu mai sunt chemate (test static). Badge "PORTAL" + motivul rutarii, motivul pasului 1. |
| 1 (L23) | `src/TabConcedii.jsx` | Lista cererilor era `select('*')` fara paginare: cu peste 1000 de cereri (azi ~1100) plafonul PostgREST o taia in tacere. Acum: pagini keyset pe id pana la pagina goala; eroarea de citire se arata (nu lista goala). |
| 2 | `src/ConcediiDeAprobat.jsx`, `src/App.jsx`, `src/AppMobilManageri.jsx` | Tab "Concedii de aprobat" pentru MP: ruta `/concedii-aprobare` (doar login, FARA cheie de modul), carte pe pagina principala si buton in /m, vizibile doar daca `fn_concediu_mp_este_aprobator()` = true (eroare = nu apar; accesul il decide serverul la fiecare apel). Lista din `fn_concediu_mp_lista` (toate paginile), Aprob / Resping cu motiv prin `fn_concediu_mp_decide` (stare + versiune vazute). |
| 3 | `src/HrObservatiiPortal.jsx`, `src/hrObservatiiLogica.js`, `src/HR.jsx` (+3 randuri: import, fila, afisare) | HR -> "Observatii portal" (deep-link-ul notificarii `/hr?tab=observatii`): citire directa cu coloane explicite si filtrul de stare pe server, pe pagini; "Preiau" (`fn_portal_obs_hr_preia`) si "Raspunde" (`fn_portal_obs_hr_raspunde`, rezolvata / respinsa) cu versiunea vazuta; avertismentul "nu include ore, santier sau sume" + semnalare (fara blocare) cand textul pare sa contina ore / sume / santier. Textul angajatului = text simplu (escapat de React). |
| 4 | `src/portal/*`, `src/AppMobilManageri.jsx` | /m: contul `teren` e recunoscut din rolul JWT INAINTEA oricarei citiri si primeste doar `PortalAngajat` (Concediu + Observatii). **Concediu**: sold (drept, zile CO luate, in curs, ramase), cerere noua cu calendar (zilele lucratoare le calculeaza serverul la trimitere; se afiseaza din raspuns + depasirea soldului), istoric cu "cui ajunge" si motivul respingerii, anulare cu versiunea vazuta. **Observatii**: ziua (ultimele 62, fusul Europe/Bucharest), tipul, textul <= 500 (contor pe caractere), lista cu raspunsul HR. Poza NU (p_poza = NULL). Nicio coloana de pontaj. |
| 4 (L04 / L05) | `src/portal/portalLogica.js` | Cheia de idempotenta (uuid din browser) intra intr-un registru local (o intrare pe cont + formular) SCRIS si RECITIT inaintea apelului (esec = nu se trimite); iese doar la rezultat dovedit (ok cu randul intors, sau un refuz din lista alba verificata dupa cautarea cheii / pe continut). Rezultat necunoscut (retea, 5xx, 401 / 403, 429 strain) = formularul ramane blocat pe aceeasi cerere: "Retrimite aceeasi cerere" (serverul intoarce cererea existenta, `deja = true`) sau "Renunt" (cu avertisment). Alt continut peste o intentie deschisa = blocat. Dublu-clic: garda inaintea primului await. |
| 5 | `src/concediiF1b.test.js`, `src/tabConcediiSecurizare.test.js` | vezi sectiunea 4. |

## 3. Deviatii / interpretari (de confirmat)

1. **Locul tabului MP**: brief-ul cere "ecranul de HR / zona potrivita"; ruta `/hr` cere modulul `hr`, pe care MP-ii nu il au. Am pus o ruta proprie
   (`/concedii-aprobare`, doar login) + cartea de pe pagina principala + butonul din /m, toate conditionate de `fn_concediu_mp_este_aprobator()`.
   `App.jsx` atins (lazy import, o ruta, o carte conditionata).
2. **Motivul fix la pasul MP** pe cererile ERP cu HR aprobator desemnat (vezi tabel). Alternativa: prompt la fiecare semnare (mai multa munca pentru HR).
3. **Butonul MP din TabConcedii** ramane doar pentru HR: un MP non-HR care avea acces la TabConcedii nu mai semneaza de acolo (calea lui e tabul MP).
4. **Cererea rutata la HR** apare ca "catre: HR" (aprobator NULL), cele ERP vechi fara aprobator raman "Natalia Udrea" ca azi.
5. **Recunoasterea contului teren** = claim-ul `role` din JWT (pus de hook in F1c), nu `app_metadata`: doar rolul efectiv decide ce poate citi contul.
6. **Avertismentul raspunsului HR** semnaleaza, nu blocheaza (serverul nu poate ghici sensul textului; D12 = avertisment).

## 4. Ce s-a rulat (19.12.2026, head-ul din PR)

- `npx vite build`: OK.
- vitest `src/concediiF1b.test.js` + `src/tabConcediiSecurizare.test.js` + `src/portal/PortalFormulare.dom.test.jsx` (jsdom, componentele
  reale, traseul clic -> componenta -> registru -> RPC): **3 fisiere, 111 teste, toate trec** (doua / trei taburi pe acelasi registru, lacat FIFO
  cu anulare, raspunsuri amanate, ordinea inversa, limita de asteptare fara AbortSignal.timeout).
  Logica pura (JWT, ziua in Europe/Bucharest inclusiv schimbarea orei, grila lunii, alegerea perioadei, validarile = regulile serverului, clasificarea
  rezultatelor, registrul intentiei, paginarea keyset) + static: ecranele angajatului fara `.from(` / stocare / fetch / HTML brut / identificatori de
  pontaj, doar cele 6 RPC-uri cu EXECUTE pentru teren (lista comparata cu GRANT-ul din migrare); fiecare RPC chemat de fisierele F1b exista in migrari
  si primeste exact parametrii semnaturii (obligatoriii inclusi); fiecare decizie / editare trimite starea + versiunea randului de pe ecran;
  TabConcedii nu cheama RPC-urile retrase; fiecare cod de refuz al RPC-urilor si al triggerului are text in ecran.
- Suita vitest completa (head final, cu jsdom + `PYTHONIOENCODING=utf-8`): **504 fisiere trec, 12.472 teste**; 2 picate fara legatura cu F1b:
  `scripts/noduri_cuplare_import_sql.test.js` (shebang + CRLF pe checkout-ul Windows, problema cunoscuta, trece pe CI) si un test de timp din
  `src/tv/TvSantier.test.jsx` sub incarcarea suitei (rulat singur: 5/5; F1b nu atinge `src/tv`).
- **Proba de contract pe PostgreSQL** (`scripts/portal/test_f1b_contract.mjs`; `scripts/portal/test_f1b_contract_pg17.sh` pe cluster efemer):
  fixture-ul F1a + 20270304a + **20270305a + 20270305b aplicate ca runnerul**; fiecare apel REAL din ecrane (functie + exact cheile obiectului
  trimis + rolul ecranului: teren / authenticated) e executat cu notatia pe nume, ca PostgREST, in fluxul complet: depunere -> retrimitere
  (deja) -> MP aproba -> conflict pe versiunea veche -> HR pasul HR -> recitire; perioada / reasignare / A->B->A / pas MP cu si fara motiv /
  respingere; anulare cu versiune gresita si buna; observatie -> HR citeste cu coloanele ecranului -> preia -> raspuns pe versiune veche
  (conflict) si buna -> angajatul vede raspunsul fara coloane de pontaj; izolare intre angajati si intre roluri; dupa 305b cele 3 RPC-uri vechi
  = 42501. Acoperire: fiecare apel al ecranelor are un pas reusit.
  - PGlite (PostgreSQL 17.5): **42 OK, 0 NU**.
  - PostgreSQL **17.6 real** (Windows, `C:\Users\Public\pgsql\bin`, cluster efemer 127.0.0.1): **42 OK, 0 NU, acoperire completa**.
- Mutanti (`scripts/portal/f1b_mutanti.mjs`; martorii - teste + proba de contract - trebuie sa treaca, altfel oprire; doar codul de iesire > 0
  al testelor = prins, procesele nepornite / semnalele = invalide; restaurare verificata pe SHA-256): **81 prinsi din 81** (clasificarea L05,
  registrul si trimiteIntentie, paginarea, ziua RO, validarile, detectarea contului teren, CAS-ul fiecarui ecran, RPC-urile retrase, select *,
  filtrul HR, avertismentul, motivul pasului MP, reasignarea, o cheie gresita prinsa de proba de contract).

NU s-a putut rula: testele de ecran in browser (Playwright pe ERP-ul live) - ecranele noi depind de 20270305a, neaplicata; proba vizuala se face
dupa aplicare, pe proiectele de test.

## 5. Regulile L01-L25

- L01: clientul nu face UPDATE direct; fiecare decizie / editare trimite starea + versiunea vazute (CAS in RPC); 0 randuri = PT409 = reincarcare
  (test static pe FIECARE apel, contract P12 / P20 / P25 / P33).
- L02: fiecare actiune = un singur RPC (decizie + jurnal in BD); PDF-ul / copia in dosar doar dupa aprobarea confirmata, din randul recitit.
- L03: rezultatul vechi nu suprascrie: CAS pe versiune; PDF-ul se face doar daca randul recitit e inca `aprobata`.
- L04: cheie uuid per intentie, refolosita la retrimitere (registrul local), continut canonic (acelasi ca hash-ul serverului: perioada / data + tip + text curatat).
- L05: necunoscut (status 0 / 5xx / 408 / 401 / 403 / 429 strain) != esec: intentia ramane, retrimitere identica; doar refuzurile dovedite o inchid
  (lista alba verificata in test fata de ordinea din migrare: dupa cautarea cheii sau pe continut). Deciziile ERP: necunoscut = reincarcare + verificare.
- L06: n/a (fara lock-uri in client). L07: toate regulile raman in BD (F1a); ecranele nu au cai directe de scriere (test static).
- L08: niciun employee_id / user trimis; identitatea din JWT (auth.uid() in RPC). Rolul teren detectat din JWT doar pentru alegerea ecranului.
- L09: tintele (cerere, observatie, aprobator nou) le verifica serverul; contract P27 / P36 (alt angajat), P10 / P19 (alt MP).
- L10: fara secrete. L11-L13: n/a (fara extragere); regex-urile avertismentului folosesc limite pe litere romanesti, nu `\b` (testat pozitiv + negativ).
- L14 / L15 / L16: n/a (fara migrare in F1b).
- L17: ziua de azi in Europe/Bucharest (`Intl`, testat la trecerea anului si vara / iarna); zile ISO fara `new Date('AAAA-LL-ZZ')` local.
- L18: eroare != gol in toate listele (mesaj + Reincearca); vizibilitatea tabului MP la eroare = ascuns, dar accesul il decide serverul.
- L19: o singura definitie pentru clasificare (`clasificaRezultat`, `rezultatActiune`), registru, paginare, validari (aceleasi reguli ca serverul, testate pe valorile din migrare).
- L20: caile legitime testate (aprobare, pas MP de HR cu motiv, respingere, reasignare, anulare, retrimitere).
- L21 / L22: n/a (fara AI).
- L23: toate listele noi + lista HR veche: keyset pe id pana la pagina GOALA; ordine neasteptata / plafon = eroare vizibila (teste + mutanti).
- L24: generatia incarcarii (useRef) in fiecare ecran; nimic aplicat dupa demontare; dupa actiune, reincarcare explicita.
- L25: asteptari scrise de mana (spec / migrare); apelurile reale executate pe PostgreSQL 17.6 real cu rolurile reale (teren / authenticated,
  postgres NOSUPERUSER in PGlite); mutanti.

## 6. Fisiere

Noi: `src/portal/portalLogica.js`, `src/portal/portalStil.js`, `src/portal/CalendarPerioada.jsx`, `src/portal/PortalConcediu.jsx`,
`src/portal/PortalObservatii.jsx`, `src/portal/PortalAngajat.jsx`, `src/ConcediiDeAprobat.jsx`, `src/HrObservatiiPortal.jsx`,
`src/hrObservatiiLogica.js`, `src/concediiF1b.test.js`, `scripts/portal/test_f1b_contract.mjs`, `scripts/portal/test_f1b_contract_pg17.sh`,
`scripts/portal/f1b_mutanti.mjs`, acest raport.
Modificate: `src/TabConcedii.jsx`, `src/concediiHr.js`, `src/tabConcediiSecurizare.test.js`, `src/AppMobilManageri.jsx`, `src/App.jsx`, `src/HR.jsx`.
Neatinse: SalariiPage, migrarile, drepturile, functiile edge.

## 7. Review Jakarinos

| Runda | Head | Verdict | Esential |
|---|---|---|---|
| r1 | deeaee8e | NO-GO (0 P0, 2 P1, 4 P2) | P1: retrimiterea dintr-un tab vechi genera cheie noua dupa ce alt tab lamurise intentia; registrul nu serializa taburile, iar stergerea neconditionata putea inchide o intentie mai noua. P2: refuzul 42501 la MP fara reincarcare; filtrul vechi la reincarcarea HR; "nu mai apare" inaccesibil; martorul mutantilor. |

Corectiile r2: toata trimiterea (registru -> cheie -> scriere + recitire -> apel -> decizie -> inchidere) intr-o singura functie pura
`trimiteIntentie`, sub lacatul Web Locks al formularului (comun taburilor; fara Web Locks = nu se trimite, mesaj clar); intentia pornita se
retrimite CU CHEIA si continutul ei, oricum ar arata registrul (alta intentie in zbor = blocat); inchiderea doar pe cheia ei (`finalizeazaIntentie`),
si la renuntare; registrul pastreaza ultima intentie finalizata, iar o trimitere NOUA identica cere confirmarea omului; teste cu doua taburi
(lacat FIFO real, raspunsuri amanate, ordine inversa). P2: MP reincarca si explica la orice refuz in afara de motivul lipsa; HR citeste filtrul
curent printr-un ref si aplica rezultatul doar pe acelasi filtru; `?? null` deosebeste "nu mai apare" de "reincarcarea a esuat";
mutantii se opresc daca martorul nu trece si nu numara procesele invalide.

| r2 | 1b499f38 | NO-GO (0 / 2 / 1) | P1: `onClick={trimite}` dadea evenimentul de clic drept "confirmare" a duplicarii; o retrimitere veche suprascria evidenta ultimei intentii finalizate (al treilea tab trimitea fara confirmare). P2: limita de 30 s lipsea fara `AbortSignal.timeout`. r1 P1-1 si toate P2-urile r1: reparate. |

Corectiile r3: butoanele cheama `trimite(false)`, iar confirmarea e acceptata doar ca `=== true` (in componenta si in `trimiteIntentie`);
registrul are doua parti separate - `in_zbor` (intentia fara rezultat) si `finalizate` (ultimele 20 cu rezultat dovedit / renuntate); o
retrimitere veche scrie doar `in_zbor`, finalizarea adauga in lista o singura data pe cheie si goleste `in_zbor` doar pe cheia ei; asteptarea
lacatului = AbortController + temporizator (cererea neacordata e anulata, fn nu mai ruleaza). Test de ecran jsdom pe componentele reale.

| r3 | 81b003bf | NO-GO (0 / 1 / 1) | P1: retrimiterea unei intentii vechi, iesite din lista de 20, o readucea si scotea o intentie mai noua (Y fara confirmare). P2: renuntarea nesalvata (registru plin) era prezentata ca reusita. Restul r2: reparat. |

Corectiile r4: fiecare intentie primeste la creare, sub lacat, un numar de ordine `nr` (contor `seq` persistent in registru, care nu coboara);
lista `finalizate` pastreaza cele 20 cu `nr` cel mai mare (o intentie veche reconciliata iese chiar ea, nu scoate una mai noua); renuntarea
deblocheaza formularul doar la un rezultat clar (`renuntareReusita`), altfel intentia ramane pornita si mesajul spune ca renuntarea nu s-a salvat.
Teste: scenariul exact (K0 evacuata, 20 noi, retry K0, Y cere confirmare), contorul dupa golirea registrului, renuntarea nesalvata (logica + ecran).

| r4 | 8e8e056e | NO-GO (0 / 1 / 1) | P1: dupa pierderea registrului, o intentie tinuta in memorie (nr vechi, mare) evacua finalizatele refacute. P2: stergerea esuata a registrului deteriorat era prezentata ca reusita. Restul r3: reparat. |

Corectiile r5: registrul are o generatie (`gen`, uuid creat odata cu el), purtata de fiecare intentie; numerele se compara doar in aceeasi
generatie: o intentie dintr-un registru pierdut se retrimite cu cheia ei, dar nu intra in lista curenta si nu muta contorul. Stergerea registrului
deteriorat se verifica (lipsa cheii dupa removeItem); exceptie / verificare esuata = `fara_registru`, formularul ramane blocat cu mesaj.
Teste: scenariul r4 exact (generatia 1 -> registru pierdut -> generatia 2 refacuta -> retry K0 -> lista neschimbata, Y cere confirmare) +
stergerea esuata (logica + jsdom pe ambele formulare).

| r5 | 70469964 | NO-GO (0 / 1 / 0) | P1: o intentie recuperata dintr-un registru pierdut, odata lamurita, nu mai lasa nicio urma (X se putea trimite din nou fara confirmare). Restul r4: confirmat reparat. |

Corectiile r6: lista separata `recuperate` (ultimele 20, in ordinea lamuririi, o data pe cheie) pentru intentiile din alte generatii lamurite /
renuntate; verificarea `identica_recenta` cauta in `finalizate` + `recuperate`; ordinea si contorul generatiei curente raman neatinse.
Teste: scenariul r5 exact (X recuperat -> C cu X: confirmare, zero apeluri; Y protejata; o intentie noua ulterioara nu sterge recuperatele).

| r6 | 497c0104 | NO-GO (0 / 1 / 0) | P1: "Renunt" direct dintr-un tab vechi (intentia doar in memorie, registrul pierdut si refacut) intorcea `neschimbat`, ecranul o stergea fara evidenta. Corectia r5 confirmata pentru retrimitere. |

Corectiile r7: `renuntaIntentie` primeste intentia COMPLETA de pe ecran si, sub lacat, ii salveaza mereu evidenta (generatia curenta ->
finalizate, alta generatie -> recuperate; registru gol -> generatie noua), goleste `in_zbor` doar daca e chiar ea; doar `renuntata` /
`sters_corupt` (salvare / stergere verificate) deblocheaza ecranul; `neschimbat` a disparut, `invalida` = intentia de pe ecran fara forma ceruta.
Teste: scenariul r6 exact (logica + jsdom), registru gol, salvare neverificabila, intentie invalida.

| r7 | 3bd5a1f6 | NO-GO (0 / 2 / 0) | P1: "Renunt" pe registrul deteriorat stergea registrul fara sa salveze intentia valida de pe ecran; P1: finalizarea esuata (registru pierdut in timpul apelului) era ignorata si ecranul elimina ultima copie a intentiei. Scenariul r6: confirmat reparat. |

Corectiile r8: `finalizeazaIntentie` = SINGURA salvare a evidentei (rezultat dovedit si renuntare), reface registrul lipsa cu o generatie noua
(intentia ajunge atunci in `recuperate`), iar rezultatul ei e verificat peste tot: la trimitere, un rezultat dovedit cu evidenta nesalvata
= `gata_nesalvat` / `refuz_nesalvat` (intentia ramane pe ecran, mesaj distinct, retrimiterea cu aceeasi cheie reincearca salvarea); la
renuntare pe registru deteriorat, dupa stergerea verificata se salveaza evidenta intentiei de pe ecran (esec = `fara_registru`).
Teste: ambele scenarii r7 exacte (logica + jsdom pentru `gata_nesalvat`).

| r8 | 9b2940ba | NO-GO (0 / 1 / 1) | P1: "Inapoi" dupa `gata_nesalvat` demonta formularul si pierdea ultima copie a intentiei (registrul gol la redeschidere). P2: la `refuz_nesalvat`, "Retrimite" retrimitea cererea, care putea trece a doua zi. Scenariile r7: confirmate reparate. |

Corectiile r9: depozit al paginii (pe localStorage + cont + formular) pentru intentia pastrata pe ecran (necunoscut / gata_nesalvat /
refuz_nesalvat): supravietuieste navigarii interne, `intentieDeschisa` il prefera registrului, iese doar la rezultat dovedit SI salvat
(gata / refuz / renuntata) pe cheia ei; pentru un rezultat dovedit nesalvat se retine si rezultatul, iar "Retrimite" reincearca DOAR
salvarea locala (zero apeluri la server); la redeschidere mesajul spune ca rezultatul a ajuns. Teste: logica + jsdom ("Inapoi" = demontare,
redeschidere, salvare fara al doilea apel, apoi formularul curat).

| r9 | 66ce64a1 | NO-GO (0 / 1 / 0) | P1: intentia RECUPERATA din registru la deschidere nu intra in depozitul paginii; o renuntare nesalvata pe registru deteriorat + "Inapoi" o pierdeau. Corectiile r8: confirmate. |

Corectiile r10: orice intentie afisata pe ecran intra in depozit inainte de orice operatie (`retinePeEcran`: la deschidere cand e recuperata
din registru, la retrimitere, la renuntare) si iese doar dupa rezultat salvat; fara intentia de pe ecran, o cerere noua e `blocat` cat
pagina tine o intentie nelamurita a formularului. Teste: scenariul r9 exact (logica + jsdom pe ambele formulare), retinerea inaintea
renuntarii / retrimiterii esuate; taburile simulate au acum fiecare depozitul lor (ca in browser).

| r10 | f841d12c | NO-GO (0 / 0 / 1) | P2: recuperarea intentiei rula la fiecare randare (retinea in depozitul paginii intentia altui tab), iar un `blocat` lasa formularul fara butoanele Retrimite / Renunt. P1 r9: confirmat reparat. |

Corectiile r11: recuperarea intentiei (care o retine in depozit) ruleaza o singura data, la initializarea formularului (initializator lenes
`useState(() => ...)`); un `blocat` cu intentie aduce intentia pe ecran (campurile + Retrimite / Renunt). Teste jsdom: intentia altui tab
pornita dupa deschidere si lamurita apoi nu mai blocheaza formularul; `blocat` de intentia in zbor a altui tab o aduce pe ecran (ambele formulare).

| r11 | 45418439 | NO-GO (0 / 1 / 0) | P1: intentia adoptata pe ecran dupa `blocat` nu intra si in depozitul paginii (registru pierdut + "Inapoi" o pierdeau). P2 r10: confirmat reparat. |

Corectia r12: un rezultat `blocat` cu intentie valida o retine in depozitul paginii (sub lacat, in `tinePeEcran`), la fel ca orice alta intentie
afisata. Teste jsdom pe ambele formulare: blocat -> registru pierdut -> "Inapoi" -> redeschidere -> Retrimite cu ACEEASI cheie.

| r12 | 374fe935 | NO-GO (0 / 1 / 0) | P1: o retrimitere a lui K1 blocata de K2 (alt tab) inlocuia K1 cu K2 in depozit si pe ecran (K1 se pierdea). r11: confirmat reparat. |

Corectia r13: adoptia intentiei dupa `blocat` (pe ecran si in depozit) doar cand formularul NU are deja o intentie; altfel intentia de pe
ecran ramane (si in depozit). Teste jsdom pe ambele formulare: K1 pe ecran, registru pierdut, alt tab porneste K2, Retrimite K1 -> blocat:
K1 ramane pe ecran si in depozit, si dupa "Inapoi" + redeschidere.

| r13 | a4b7f97b | **GO (0 / 0 / 0)** | P1 r12 confirmat reparat; verificare independenta in memorie 24/24. Deciziile de mai jos raman DECIZII, fara impact asupra verdictului. |

Rest declarat (DECIZIE, acceptat de Jakarinos r2 - r13): retentia de 20 de intentii pe formular (o observatie identica cu una iesita normal din
lista nu mai cere confirmare); daca browserul sterge registrul local si nu mai exista nicio copie in memorie (repornire
dupa un rezultat necunoscut), o cerere poate fi trimisa din nou cu cheie noua (la concediu serverul o refuza oricum prin suprapunere).
Fara Web Locks (browser foarte vechi: Chrome < 69, Safari < 15.4) portalul nu trimite; un tab care ramane blocat in
retea tine lacatul, celalalt asteapta cel mult 30 s si raspunde "ocupat".

## 8. F1c (login B + conturi)

NEINCEPUTA in aceasta rulare: brief-ul cere F1b intai si permite oprirea dupa F1b daca marimea o cere. F1c = o migrare noua cu limite atomice,
PIN bcrypt, coduri de activare, sesiunea de 15 minute in `fn_portal_angajat_curent`, coada de conturi + trigger, edge nedeployat, concurenta pe
2 sesiuni si mutanti - o rulare separata, cu propriul review Jakarinos.
