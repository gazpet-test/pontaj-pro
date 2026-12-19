# Portal angajat - FAZA 1: raport (F1a = BD)

Autor: Rocky (redari@), 19.12.2026. Specificatia: `docs/HR/PORTAL_ANGAJAT_SPEC.md` v7 (PR #1448). Brief: `rocky_portal_f1.md`.
Stare: **F1a livrata ca PR draft; F1b (UI) si F1c (login + conturi) NEINCEPUTE** (marimea F1a: o migrare de ~1100 de randuri + proba;
brief-ul permite oprirea dupa F1a). Nimic aplicat in productie, nicio schimbare de drepturi, niciun mesaj.

## 1. DEPENDENTA (blocheaza aplicarea)

Securizarea `hr_cereri_concediu` (20270304a, brief `rocky_concedii_securizare.md`) **nu exista inca in repo** (PR #1449 = doar planul).
F1a e construita din `origin/main` pe CONTRACTUL din acel brief: `fn_concediu_este_hr(uuid DEFAULT auth.uid())`, politica unica
`hr_cereri_sel_hr`, scrierile retrase de la `authenticated`, jurnalul `hr_cereri_concediu_jurnal(cerere_id, actiune, facut_de, date_vechi,
date_noi, creat_la)` si RPC-urile HR (`fn_concediu_hr_semneaza / _respinge / _actualizeaza_perioada / _creeaza ...`).
- Proba foloseste un INLOCUITOR fidel contractului: `supabase/tests/20270305a_portal_f1a_securizare_standin.sql`.
- Preflight-ul migrarii cere securizarea (politici, drepturi, jurnal, corpul `fn_concediu_este_hr` cu md5 fixat). Constanta md5 e a
  inlocuitorului => **pe productie migrarea REFUZA pana la rebazare** (fail-closed, voit).
- **La rebazarea peste 20270304a**: (1) se actualizeaza in migrare md5-ul `fn_concediu_este_hr` (comentariul `C_MD5_ESTE_HR`);
  (2) harness-ul ia automat migrarea reala in locul inlocuitorului (`portal_f1a_baza.mjs`, `SECURIZARE_REALA`); (3) se reruleaza proba.
- Ordinea de aplicare: 20270304a, apoi 20270305a.

## 2. Ce face F1a (migrarea 20270305a, NEAPLICATA)

| Punct brief | Ce s-a facut |
|---|---|
| 1 | `hr_cereri_concediu`: `versiune` (NOT NULL DEFAULT 1, monotona, pusa DOAR de trigger la orice UPDATE, si pe caile de sistem), `motiv_rutare` (lista din brief + `hr_reasignat`), `motiv_pas_mp` (motivul HR la pasul MP pe o cerere din portal), `portal_cheie` + `portal_hash` (idempotenta), sursa noua `portal`. Trigger `trg_hr_cereri_stare` (BEFORE INSERT OR UPDATE; ruleaza inaintea lui `trg_hr_cereri_touch`, neatins): imuabile, tranzitii pe actor (MP / HR / angajat), semnaturile = actorul, nimeni nu-si decide propria cerere. In productie NU exista trigger de stare (verificat in dump-ul clonei 177 si cerut exact in preflight). |
| 2 | `fn_portal_ruta(angajat, zi, 'mp')`: regulile spec 4.1 exact (14 zile incluzand D, rand valid = site_id, orele = check_out - check_in - 1 h daca lunch_break, NULL / iesire <= intrare / peste 24 h = 0, egalitate cu o singura regula, motivul separat). Eroarea tehnica nu e prinsa: depunerea esueaza. Lock-uri: sites -> executie_proiecte -> employees (MP) -> profiles, FOR SHARE, ORDER BY id; valorile citite DUPA lock. |
| 3 | Acelasi lant cu `'sef'` (`sef_santier_employee_id`); fara sef / profil invalid = `copie_fara_sef`. |
| 4 | `portal_observatii` (coloana textului se numeste `mesaj`), `portal_observatii_jurnal` (append-only: trigger pe UPDATE / DELETE / TRUNCATE), `portal_destinatari` (cine primeste notificarea). Limita 10 / zi / angajat sub lock-ul persoanei, ziua in Europe/Bucharest. RLS activ, zero drepturi teren / anon; HR / owner citesc prin `fn_concediu_este_hr`. |
| 5 | RPC-uri teren (EXECUTE doar teren): `fn_portal_concediu_sold`, `_lista`, `_depune(cheie, start, sfarsit)`, `_anuleaza(cerere, versiune)`, `fn_portal_observatie_depune(cheie, data, tip, text, poza)`, `_lista`. Identitatea: `auth.uid()` -> `conturi_teren` activ + `fn_teren_eligibil` la fiecare apel (`fn_portal_angajat_curent`). |
| 6 | `fn_concediu_mp_lista`, `fn_concediu_mp_este_aprobator`, `fn_concediu_mp_decide(cerere, decizie, motiv, stare, versiune)`, `fn_concediu_hr_decide(cerere, pas, motiv, stare, versiune)`, `fn_concediu_hr_reasigneaza(cerere, nou, motiv, stare, anterior, versiune)`, `fn_portal_obs_hr_preia / _raspunde` (HR, CAS pe versiune). Predicat MP unic: `fn_concediu_aprobator_valid`. Fara cheie de modul noua, fara `user_module_access`. |
| 7 | Proba PGlite (PG 17.5) + scriptul de concurenta PG17 (sectiunea 4). |
| Poarta E1 | `fn_portal_porti_lipsa` (amprentata si in portile Izometrie) **neatinsa**; poarta noua `fn_portal_porti_lipsa_f1` = E1 + cele 6 RPC-uri teren in forma revizuita + **amprenta md5 a corpului fiecarei functii F1** (24). Postconditia: poarta F1 dupa = poarta E1 inainte (nicio abatere noua). |
| r2 (Jakarinos r1) | Triggerul impune pe TOATE caile cu JWT: suprapunerea (sub lock-ul persoanei, predicat unic `fn_concediu_suprapunere`) si interdictia de a-ti crea singur o cerere (in afara portalului); calea fara JWT doar pentru rolurile de sistem (fara SET ROLE / service_role); HR are prioritate fata de ramura MP. RPC nou `fn_concediu_hr_perioada` (cu versiune). Listele: paginare keyset (1..200). Retry-ul observatiei intoarce observatia existenta inaintea verificarilor dependente de zi. |
| r3 (Jakarinos r2) | Toate RPC-urile HR reverifica dreptul HR DUPA lock-ul randului; garda observatiei impune autorizarea la scriere (HR, nu pe propria fisa, semnatura = actorul). Un om HR nu decide pe calea MP (`fn_concediu_mp_decide` -> 42501); pe cererile din portal pasul MP facut de HR cere MEREU motiv. Poarta F1: amprenta = corp + DEFINER / proprietar / search_path / volatilitate (generator `scripts/portal/f1a_amprente.mjs`). INSERT cu JWT porneste din `depusa`, fara semnaturi. |
| r4 (Jakarinos r3) | Regula generala: **autorizarea se evalueaza DUPA ultima asteptare**. Triggerul de stare ia lock-ul persoanei (cand schimbarea perioadei / INSERT-ul il cer) INAINTEA calculului actorului / dreptului HR / MP; RPC-urile portalului reverifica contul teren + fisa dupa lock-ul persoanei si imediat inaintea INSERT-ului (dupa lock-urile rutarii); anularea, dupa lock-ul cererii. |
| r5 (Jakarinos r4) | Triggerele iau FOR KEY SHARE pe randurile referite de cheile straine (fisa; profilurile aprobator / semnatari / preluat_de / rezolvat_de), in ordinea employees -> profiles, INAINTEA autorizarii: verificarile FK de la final nu mai pot astepta dupa ea. INSERT-ul cu JWT e autorizat in trigger dupa asteptari: sursa portal = contul teren activ si eligibil al fisei; altfel = HR. |
| r6 (Jakarinos r5) | Anularea proprie e autorizata in trigger DUPA lock-uri: doar contul teren ACTIV si eligibil al fisei (v_self ramane doar detectarea identitatii proprii pentru interdictia auto-aprobarii). PG17 S18. |
| r7 (Jakarinos r6, GO cu un P2) | fn_concediu_mp_este_aprobator: tabul MP ramane vizibil si pentru un MP inlocuit pe proiect care are inca cereri depuse inghetate pe el (D13), pana la reasignare. |
| 20270305b | Migrare mica, pasul 2: retrage EXECUTE pentru authenticated pe `fn_concediu_hr_semneaza / _respinge / _actualizeaza_perioada` (securizarea, fara versiune). **Se aplica DOAR dupa ce ecranul HR (TabConcedii, F1b) foloseste `fn_concediu_hr_decide` / `fn_concediu_hr_perioada`.** Revenirea 305a refuza cat timp 305b e aplicata. |

## 3. Deviatii / interpretari fata de spec (de confirmat)

1. **Perioada editabila de HR** (spec: data_start / data_sfarsit / nr_zile imuabile): imuabile pentru MP si angajat; HR le poate schimba DOAR in
   `depusa` / `aprobata_mp` (paritate cu `fn_concediu_hr_actualizeaza_perioada` din securizare). Altfel securizarea s-ar rupe.
2. **Motivul HR la pasul MP** e obligatoriu in `fn_concediu_hr_decide` mereu, iar triggerul il cere doar pe cererile **din portal**
   (pe cererile ERP vechi, `fn_concediu_hr_semneaza('mp')` merge ca azi, fara motiv - altfel TabConcedii se rupe). Tranzitoriu: dupa
   20270305b toate deciziile HR trec prin `fn_concediu_hr_decide` (motiv obligatoriu la pasul MP).
3. **Caile de sistem** = fara JWT SI rolul de sistem (fara SET ROLE: cron-urile / migrarile ca postgres; sau service_role: edge-ul
   `concediu-mobil`): pastreaza comportamentul de azi (versiunea + imuabilele). Fara JWT cu alt rol (ex. anon printr-o functie DEFINER veche)
   = refuz. Consolidarea pornita de HR din ecran (`fn_concediu_autogen`, cu JWT-ul omului) are o ramura explicita: anuleaza doar cereri
   `reconciliere` depuse, schimband doar starea si observatiile.
3b. **Suprapunerea** se verifica acum pe toate caile cu JWT (creare HR, perioada HR, portal); cererile `reconciliere` (generate de sistem) nu
   blocheaza si nu sunt blocate (consolidarea le anuleaza cand o cerere reala acopera perioada). Caile de sistem: ca azi.
3c. **Fereastra de tranzitie**: intre aplicarea 305a si 305b, RPC-urile vechi ale securizarii (fara versiune) raman pentru ecranul HR de azi;
   ele trec prin trigger (stari, semnaturi, auto-aprobare, suprapunere), dar nu au CAS pe versiune. 305b inchide fereastra.
4. **Cerere rutata la HR** = `aprobator_id` NULL (nu un profil HR anume); HR o aproba cu pasul MP (cu motiv) sau o reasigneaza.
5. **Ore "invalide"** = iesire <= intrare sau peste 24 h (0 ore).
6. **Soldul**: anul = anul folosit de `v_hr_sold_co` (CURRENT_DATE al serverului), ca "luate" si "in curs" sa fie din acelasi an; in curs = doar
   `depusa` / `aprobata_mp` (literal din spec; o cerere `aprobata` dar inca nepontata nu intra nici in luate, nici in curs).
7. **Destinatarii observatiilor**: tabel de configurare `portal_destinatari` (preia / copie), gol la aplicare => notificarea merge la TOTI ownerii
   (+ seful de santier). Completarea (HR care preia, Marilena, Razvan) = DML separat cu "da". Mesajul contine si numele angajatului.
8. **Poza**: RPC-ul accepta doar un obiect EXISTENT in bucket-ul privat `portal-observatii` la `observatii/<angajat>/<uuid>.jpg`. Bucket-ul si
   calea de incarcare NU sunt create (vezi 5.A).
9. **Sesiunea de 15 minute** (spec 2.5) nu e in F1a: punctul unic de identitate `fn_portal_angajat_curent` e locul unde o adauga F1c.
   Drepturile date rolului `teren` sunt INERTE pana la activarea hook-ului de token (F1c): fara hook, conturile teren primesc rolul implicit,
   nu `teren`. Activarea portalului (hook + login + sesiune) = F1c, cu propria proba si "da".
10. **HR citeste cererile direct** (politica securizarii) - nu s-a creat `fn_concediu_hr_lista`; coloana `versiune` e in `select('*')`.
11. **Notificare pentru MP la o cerere noua**: nu exista (spec nu o cere); tabul "Concedii de aprobat" o arata.
12. **Retentia de 12 luni** (observatii + jurnale): nu e implementata (cere un job programat = automatizare noua, cu fisa a-e).

## 4. Ce s-a rulat

- **Proba PGlite** (`node scripts/pglite/test_portal_f1a_local.mjs`, PostgreSQL 17.5): **84 OK, 0 NU** - validatorul runnerului pe cele
  4 fisiere, refuzurile migrarii (fara marcaj / fara securizare / poarta E1 schimbata / trigger nou / predicat HR altul / UPDATE direct), aplicarea,
  drepturile (teren: zero drepturi pe tabele, EXECUTE exact pe 6 + 2 functii), rutarea (31 de cazuri, toate exemplele din spec), fluxul complet cu
  versiune, A -> B -> A, doi operatori, auto-aprobarea si auto-crearea pe toate caile (si RPC-urile securizarii), masina de stari prin UPDATE direct,
  consolidarea HR, suprapunerea pe caile HR, idempotenta, sold, fail-closed (cont revocat / fisa inactiva / cont blocat / fara JWT / rol gresit /
  anon printr-o functie DEFINER veche), observatiile (notificari, limita, poza, izolare, HR, retry dupa fereastra), paginarea, amprenta corpurilor
  in poarta F1, revenirea (refuz cu date / istoric, aplicare -> revenire -> stare identica -> reaplicare), 20270305b (aplicare, efect, ordinea
  reveniilor) si **39 de mutanti, toti prinsi de comportament** (si de amprenta portii, unde mutantul schimba un corp).
  Generatorul amprentelor: `node scripts/portal/f1a_amprente.mjs --verifica` -> OK 24.
- **Fixture-ul PG17** (`--scrie-fixture`) incarcat pe PGlite ca superuser + migrarea + o depunere ca teren: OK.
- Detectorul portilor Izometrie: migrarea si revenirea "nu ating perimetrul"; `vitest src/izoPortiRegula src/izoPortiReconciliere`: 66/66.
- `npx vite build`: vezi sectiunea 6.

**NU s-a putut rula (fara acces):** scriptul de concurenta pe PG17 real (`scripts/portal/test_f1a_concurenta_pg17.sh`, 23 de scenarii cu doua sesiuni (S1-S18 + S13b, R1-R4; cele cu asteptare urmaresc ACELASI apel
in fundal pana la rezultat):
reasignari simultane, depunere vs schimbare MP / santier / profil / pontaj in AMBELE ordini (R1-R3: modificarea deschisa intai, depunerea
asteapta si reciteste), stergerea pontajului, cheie dubla, limita observatiilor, decizie MP vs reasignare, HR-creare / HR-perioada vs
portal pe aceeasi persoana, dreptul HR revocat in timpul asteptarii pe observatie / decizie / lock-ul persoanei din trigger, contul teren
revocat in timpul asteptarii la depunere si la observatie) si
proba pe clona de productie prin runner (apply -> rollback -> reapply). Le ruleaza coordonatoarea:
`F1A_CLUSTER_DISPENSABIL=da PGHOST=... PGUSER=postgres bash scripts/portal/test_f1a_concurenta_pg17.sh f1a_proba` (cluster DISPENSABIL).

## 5. De decis (Razvan / coordonatoare)

- **A. Poza observatiei**: (A) edge de incarcare cu service_role (deploy + fisa a-e) - recomandat; (B) politica pe `storage.objects` pentru teren,
  doar pe dosarul propriu (exceptie de la "zero drepturi teren"); (C) fara poza in pilot.
- **B. Destinatarii observatiilor**: profilurile pentru "preia" (HR) si "copie" (Marilena, Razvan) - DML in `portal_destinatari` dupa aplicare.
- **C. Deviatiile 1, 2, 6** de mai sus (perioada editabila de HR, motivul doar pe portal, soldul literal).

## 6. Fisiere si amprente

SHA-256 (LF), la head-ul revizuit de Jakarinos (runda 7):
- `supabase/migrations/20270305a_portal_f1a_concediu_observatii.sql` 0e011766d4a706321fc2bd2057077afc7cd38b19a7b45f0c6cc3e4d9aa5b3f5f
- `supabase/revenire/20270305a_portal_f1a_concediu_observatii_ROLLBACK.sql` 2d19b8a76d1c57845b1d529a61337c9511063d7fade4e60188a76c2984b2607b
- `supabase/migrations/20270305b_portal_f1a_retrage_rpc_vechi.sql` 9fcc696b3c3320a0466d8c27031df624f1fdaaa68cde22960296b13a217c6bc7
- `supabase/revenire/20270305b_portal_f1a_retrage_rpc_vechi_ROLLBACK.sql` f3d1fa64c2d86e95eda1721cb461f7eba2fa14218ae313c43891e8214a6b6333

Fisiere: migrarile + revenirile de mai sus; `supabase/tests/20270305a_portal_f1a_schelet.sql` (dump clona 177),
`supabase/tests/20270305a_portal_f1a_securizare_standin.sql` (de scos la rebazare); `scripts/pglite/portal_f1a_baza.mjs`,
`scripts/pglite/test_portal_f1a_local.mjs` (proba + `--scrie-fixture`), `scripts/portal/f1a_amprente.mjs` (constantele portii F1),
`scripts/portal/test_f1a_concurenta_pg17.sh` (concurenta PG17, cluster dispensabil).

## 7. Regulile L01-L25

- L01: fiecare RPC care scrie ia intai lock-ul (advisory pe persoana / randul cererii sau observatiei FOR UPDATE), apoi verifica drept / stare / contor;
  limita de 10 numarata sub lock-ul persoanei (t4 "a 11-a", PG17 S7).
- L02: depunerea (cerere + jurnal), deciziile (stare + jurnal), observatia (rand + jurnal + notificari) = cate un RPC.
- L03: CAS pe `versiune` + stare (+ aprobator la MP / reasignare); 0 randuri = PT409 (t3 flux, mutantii CAS).
- L04: cheie uuid per intentie + sha256 pe continut, UNIQUE; aceeasi cheie + alt continut / alt angajat = PT409 (t3 portal, t4).
- L05: retry-ul cu aceeasi cheie intoarce randul existent (`deja = true`), fara notificari noi (t4); UI-ul (F1b) va folosi aceeasi cheie.
- L06: ordinea scrisa in antetul migrarii si in comentariile RPC-urilor; aceeasi pe toate caile; revenirea in aceeasi ordine.
- L07: masina de stari in trigger (toate caile: RPC-urile F1, RPC-urile securizarii, UPDATE direct); fara drepturi de scriere directa.
- L08: identitatea doar din `auth.uid()`; niciun employee_id / user din parametri; provenienta (sursa, cheie, hash, versiune) pusa de server.
- L09: fiecare id primit (cerere, observatie, aprobator nou) e verificat fata de angajatul / actorul din sesiune; refuz generic 42501 / PT404.
- L10: fara secrete; telefonul nu e folosit. L11-L13: n/a (fara extragere / parsare; regex-urile din CHECK sunt ancorate).
- L14: o tranzactie (runner), preflight sub LOCK, postconditii; revenirea refuza cu date / istoric, DROP la tot; apply -> rollback -> reapply (t5).
- L15: amprentele fixate ale functiilor de care depinde F1 (dump clona 177 + poarta E1 = valoarea de productie 38488af5...); poarta F1 = E1 + exceptia
  declarata exact; diferenta postconditionata.
- L16: UNIQUE pe `portal_cheie` / `cheie_client` (NULLS DISTINCT pe randurile vechi fara cheie).
- L17: ziua in Europe/Bucharest pentru rutare, fereastra observatiei si limita; ore ca interval exact (fara reparsare).
- L18: eroare != gol: rutarea nu prinde exceptii; lista MP goala doar cand nu exista cereri; `IS NOT TRUE` peste tot.
- L19: un singur predicat MP (`fn_concediu_aprobator_valid`), o singura rutare (`fn_portal_ruta`), un singur sold, o singura identitate teren.
- L20: caile legitime testate (aprobare MP, pas HR, anulare, reasignare, calea veche a securizarii pe cereri ERP, caile de sistem).
- L21, L22: n/a (fara AI). L23: listele (portal concediu / observatii, MP) au paginare keyset pe id (1..200 pe pagina, limita in afara intervalului = refuz);
  cererile active nu se mai filtreaza dupa vechime. L24: n/a (F1b).
- L25: asteptarile scrise de mana din spec; roluri reale (teren / authenticated / anon), postgres NOSUPERUSER; concurenta = scriptul PG17 (nerulat aici).

## 8. Review Jakarinos

| Runda | Verdict | Esential |
|---|---|---|
| r1 | NO-GO (0 P0, 4 P1, 5 P2) | CAS ocolit prin RPC-urile vechi, suprapunere / auto-creare pe caile HR, p_pas NULL, HR = aprobator, retry observatie, amprenta corpurilor, paginare, scenarii inverse |
| r2 | NO-GO (0 / 2 / 1) | drept HR revocat in asteptare (observatii), HR aprobator pe calea MP, metadatele in poarta |
| r3 | NO-GO (0 / 2 / 1) | cont teren revocat in asteptare, autorizarea dupa lock-ul persoanei din trigger, S9 / S10 pe acelasi apel |
| r4 | NO-GO (0 / 2 / 0) | autorizarea crearii in trigger, asteptarile FK dupa autorizare |
| r5 | NO-GO (0 / 1 / 0) | anularea proprie dupa revocarea contului |
| r6 | **GO** (0 / 0 / 1) | P2: tabul MP pentru cererile inghetate pe un MP inlocuit |
| r7 | **GO** (0 / 0 / 0) | confirmare pe head-ul final `c2fb872f` |

Ce mentioneaza Jakarinos in toate rundele ca ramas (nu defecte): derogarile din sectiunea 3 (de confirmat ca decizii de produs), rebazarea peste
securizarea reala 20270304a, rularea scriptului PG17 (23 de scenarii) si proba pe clona prin runner (cu consolidarea reala).
Brief-urile si raspunsurile: `paw-data/brief/rocky_f1a_jak_r1..r7.md`, `paw-data/out/rocky_f1a_jak_r1..r7.log`.

## Rebazare peste 20270304a (APLICATA pe productie la 19.12.2026) - sesiunea Portal angajat, 19.12

Rocky a scris F1a pe un inlocuitor al securizarii (`supabase/tests/20270305a_portal_f1a_securizare_standin.sql`). Securizarea reala (PR #1451, migrarea `20270304a`) e acum pe `main` si in productie. Schimbari la rebazare (SQL ASCII, aceeasi forma a migrarii):
- **Preflight `C_MD5_ESTE_HR`**: `a5353227ea48174a643ef0ec9ab356fc` (corpul real, citit pe productie; celelalte 4 md5-uri, poarta E1 si `v_hr_sold_co` au fost recitite pe productie si coincid).
- **Forma politicii** `hr_cereri_sel_hr` asteptata de preflight = cea reala: `hr_cereri_sel_hr:r:( SELECT fn_concediu_este_hr() AS fn_concediu_este_hr):`.
- **Jurnalul securizarii**: constrangerea reala `ck_hccj_actiune` accepta doar cele 9 actiuni ale securizarii; RPC-urile F1 scriu `f1_*` (`f1_portal_depune`, `f1_mp_<decizie>`, `f1_hr_<pas>`, ...) si ar fi esuat cu 23514 pe productie. Migrarea o inlocuieste (cele 9 vechi + `^f1_[a-z_]{1,40}$`), cu preflight pe forma exacta veche si `LOCK` pe jurnal; revenirea o repune exact (revenirea refuza oricum cand exista randuri `f1_`).
- **Teste**: fixture-ul PG17 aplica acum securizarea REALA (`fixturaPG`); schelet cu fixture-urile functiilor cron (`fn_concediu_consolidare` / `_reconciliere` / `_autogen`); apelurile `fn_concediu_hr_creeaza` din teste primesc un aprobator valid (RPC-ul real il cere); scriptul de concurenta taie CR-ul `psql` de pe Windows.
- **Rezultate (19.12, PostgreSQL 17.6 / PGlite 0.4)**: proba PGlite `test_portal_f1a_local.mjs` cu securizarea reala: **84 OK, 0 NU**; `scripts/portal/test_f1a_concurenta_pg17.sh` pe un cluster PG17 dispensabil: **123 OK, 0 NU, cod 0** (S1-S18, R1-R4).
- **SHA-256 dupa rebazare**: 8999e2cb19488247b312e79216a6a5bf3704db48c1b0e5fb255096e932aee830 supabase/migrations/20270305a_portal_f1a_concediu_observatii.sql; cab555d50aa59e735eff6c79dc69c1c99a6174efb61e4edac53900faf108ffba supabase/revenire/20270305a_portal_f1a_concediu_observatii_ROLLBACK.sql; 9fcc696b3c3320a0466d8c27031df624f1fdaaa68cde22960296b13a217c6bc7 supabase/migrations/20270305b_portal_f1a_retrage_rpc_vechi.sql; f3d1fa64c2d86e95eda1721cb461f7eba2fa14218ae313c43891e8214a6b6333 supabase/revenire/20270305b_portal_f1a_retrage_rpc_vechi_ROLLBACK.sql.
- **t7 (constrangerea jurnalului)**: 68 OK, 0 NU (t5 + t7); **Jakarinos pe delta: GO** (19.12; fara P0 / P1 nou; P2 = comentariul de ordine din revenire, corectat).
