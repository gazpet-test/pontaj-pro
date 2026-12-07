# CTC — autorizațiile sudorilor pentru cartea tehnică (TKT-2026-0389)

Tab-ul „🪪 Autorizații” din CTC: autorizațiile de sudor (angajați și personal extern), doar citire, fără acces la modulul HR.
Piese: migrarea `supabase/migrations/20261222b_ctc_autorizatii_citire.sql` (revenirea în `supabase/revenire/`), funcția edge
`ctc-autorizatie-fisier`, ecranul `src/ctc/CtcAutorizatii.jsx`. Probe: `scripts/pglite/test_ctc_autorizatii_local.mjs`,
`src/ctcAutorizatiiMigrare.test.js`.

## Scanul, pe fiecare rând

| Valoarea `scan` din listă | Ce vede utilizatorul în CTC |
|---|---|
| `atasat` (fișier pe autorizație) | butonul „Deschide” — link semnat de 60 de secunde, într-o filă nouă |
| `dosar_personal` (dovada e doar documentul din dosarul personal) | „scanul e în dosarul personal — cere HR să-l atașeze la autorizație”, fără buton; deasupra tabelului, câte astfel de autorizații sunt |
| `lipsa` | „fără scan” |

Dosarul personal NU se deschide din CTC (nicio semnare în alt bucket). Când HR atașează fișierul la autorizație, rândul trece singur pe
„Deschide”.

## Firmele de control nedistructiv (NDT) — 20270111a

A doua secțiune a tab-ului, „🔬 Firme de control nedistructiv”: autorizațiile firmelor care fac radiografia, ultrasunetele etc., doar
citire, fără acces la modulul Ofertare. Specificația: `docs/superpowers/specs/2026-11-25-ctc-autorizatii-ndt-design.md` (v4).
Piese: migrarea `supabase/migrations/20270111a_ctc_autorizatii_ndt.sql` (revenirea în `supabase/revenire/`, lista obiectelor L15 în
`supabase/tests/20270111a_ctc_autorizatii_ndt.l15.obiecte.tsv`, dry-run-ul pentru clonă în `supabase/tests/20270111a_ctc_autorizatii_ndt_dryrun.sql`),
ramura `ndt_document_id` a funcției edge `ctc-autorizatie-fisier`, ecranele `src/ctc/CtcAutorizatii.jsx` și `src/OfertareParteneri.jsx`.
Probe: `scripts/pglite/test_ctc_autorizatii_ndt_local.mjs`, `src/ctcAutorizatiiNdt.test.js`, `src/CtcAutorizatiiNdt.test.jsx`.

- **Introducerea:** Ofertare → Parteneri → firma → „📎 Documente” → categoria „🔬 Autorizație control nedistructiv (NDT)”; câmpul
  „Metoda (RT/UT/PT/MT/VT)”. Fișierul se urcă în `parteneri/<firmă>/ndt/`. Schimbarea categoriei unui document cu fișier (în sau din NDT)
  cere un fișier nou („Pentru categoria nouă, încărcați din nou fișierul (se mută în dosarul potrivit)”); cel vechi se șterge după salvare.
- **Garda din BD** (trigger pe `ofertare_parteneri_documente`, toate căile de scriere): NDT = exact `parteneri/<firma rândului>/ndt/<nume>`;
  altă categorie = nu sub `ndt/`; fără segmente `.` / `..`, backslash, `%`, caractere de control (lista explicită U+0001–U+001F și
  U+007F–U+009F, aceeași în BD, edge și ecran, independentă de colaționarea bazei), cale goală (doar spațiu / tab / LF / VT / FF / CR);
  o cale nu poate fi a două documente (index unic). Spațiile, diacriticele și lungimea numelui sunt permise.
- **În CTC:** firma, CUI, nr., emitent, metoda, datele, starea (Valabilă / Expirată / Valabilitate necunoscută, după ziua din România) și
  „Deschide scanul” doar când documentul are fișier. Calea, observațiile și contactul firmei NU ajung în CTC.
- **Deschiderea:** RPC-ul dă calea doar pentru un document NDT cu calea în forma de mai sus (altfel 404, același răspuns pentru
  „nu există” / „nu e NDT” / „fără fișier”); edge-ul reverifică forma cu EXACT regula din BD (fără firmă, pe care o verifică RPC-ul) și
  semnează 60 s în bucket-ul `ofertare`: orice cale pe care o întoarce RPC-ul se semnează (de ex. `scan cu spatii.pdf`, diacritice, nume
  lung). Regula e probată pe tabelul comun `supabase/tests/20270111a_ctc_autorizatii_ndt_cazuri_cale.json` (trigger + RPC în PGlite,
  edge + ecran în vitest) și pe căi aleatoare trecute prin trigger, RPC și codul edge-ului în aceeași probă. Ramura sudorilor e neschimbată.

### Ordinea livrării NDT (coordonatorul)

1. **Proba pe clonă PG17**: manifestul `scripts/livrare_l15_manifest.sh --iesire` (trebuie să conțină exact obiectele din lista revizuită),
   apoi apply → `supabase/tests/20270111a_ctc_autorizatii_ndt_dryrun.sql` (ROLLBACK, `DRY 20270111a TOTUL OK`) → revenire → re-apply.
2. **Migrarea** pe producție: `scripts/livrare_migrare.sh … --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale supabase/migrations/20270111a_ctc_autorizatii_ndt.l15.tsv`.
3. **Funcția edge** `ctc-autorizatie-fisier` v2, cu `verify_jwt = true`. Probele după publicare:

   | Cerere | Așteptat |
   |---|---|
   | `{ "autorizatie_id": <sudor cu scan> }`, cont CTC | 200 (neschimbat) |
   | `{ "ndt_document_id": <NDT cu fișier> }`, cont CTC | 200 + `url` (60 s) |
   | `{ "ndt_document_id": <document non-NDT> }`, cont CTC | 404 |
   | `{ "ndt_document_id": … }`, cont fără CTC | 403 |
   | `{ "autorizatie_id": 1, "ndt_document_id": 2 }` | 400 |

4. **Merge** (aplicația). Test în ERP: un document NDT pe o firmă de test din Parteneri, apoi CTC → Autorizații → „Deschide scanul”.

| Starea | Ecranul |
|---|---|
| merge FĂRĂ migrare | secțiunea NDT: „Secțiunea nu e încă activă…”; în Parteneri, categoria NDT e refuzată la salvare (CHECK-ul vechi), cu eroarea afișată |
| migrare + merge, FĂRĂ edge-ul nou | lista apare; „Deschide scanul” răspunde 400 (edge-ul vechi nu cunoaște cheia), mesajul se afișează |
| după revenire | ca „merge fără migrare”; edge-ul v2 răspunde 503 pe ramura NDT |

**Revenirea NDT** (ordinea: UI → edge fără ramura NDT → BD): refuză dacă există documente NDT sau căi în dosare `ndt/` (se lămuresc întâi
din Parteneri); verifică CHECK-ul, trigger-ul, indexul și detaliul complet al celor trei funcții; apoi CHECK-ul vechi, scoate trigger-ul,
funcția gărzii, indexul și cele două RPC-uri, și verifică absența lor. Revenirea 20261222b (sudorii) refuză cât timp 20270111a e aplicată.

## Încărcarea autorizațiilor NDT direct din CTC — 20270212a (decizia owner-ului 07.12.2026)

Responsabilul CTC încarcă singur autorizațiile firmelor NDT, din CTC, FĂRĂ acces la Ofertare. Piese: migrarea
`supabase/migrations/20270212a_ctc_ndt_incarcare.sql` (revenirea în `supabase/revenire/`, lista L15 în
`supabase/tests/20270212a_ctc_ndt_incarcare.l15.obiecte.tsv`, dry-run-ul în `supabase/tests/20270212a_ctc_ndt_incarcare_dryrun.sql`), funcția edge
NOUĂ `ctc-ndt-incarca` (separată de `ctc-autorizatie-fisier`, care rămâne doar citire), ecranul `src/ctc/CtcNdtFormular.jsx` + `SectiuneNdt`.
Probe: `scripts/pglite/test_ctc_ndt_incarcare_local.mjs`, `src/ctcNdtIncarcare.test.js`, `src/CtcNdtIncarcare.test.jsx`,
`supabase/functions/_shared/ctcNdtIncarca_test.ts` (Deno); tabelul comun de cazuri `supabase/tests/20270212a_ctc_ndt_incarcare_cazuri.json`.

- **Cine:** dreptul de SCRIERE în CTC = `fn_ctc_drept(true)` (20270122a, neschimbată): owner sau modulul `ctc` / `ctc.*` cu nivel editor /
  admin. Viewer-ul, contul doar cu Ofertare și cel fără CTC nu văd butoanele, iar BD-ul îi refuză (42501) pe orice RPC. Dreptul Ofertării
  (`fn_are_acces_ofertare`), politicile ei și bucket-ul `ofertare` NU se schimbă.
- **În CTC → Autorizații → Firme de control nedistructiv:** „+ Încarcă autorizație” (firma din listă SAU firmă nouă doar cu nume + CUI
  valid — cu cifra de control; dublura pe nume / CUI e refuzată cu numele firmei existente), număr, emitent, metoda (RT / UT / PT / MT / VT
  sau text), data emiterii, valabilă până la / fără expirare, PDF (doar PDF, până la 20 MB). Pe fiecare rând „✏️”: corectează datele sau
  înlocuiește fișierul. Fără ștergere din CTC (rămâne la Ofertare).
- **Calea îngustă:** totul trece prin RPC-urile `fn_ndt_aut_*` (SECURITY DEFINER, identitatea din `auth.uid()`). Categoria e forțată
  `autorizatie_ndt` (nu e parametru), fișierul stă în `parteneri/<firmă>/ndt/<cheie>.pdf` (garda 20270111a), un document de altă categorie
  nu se poate atinge de aici. Pe un document existent se schimbă DOAR numărul, emitentul, metoda, datele și fișierul.
- **Fișierul:** edge-ul validează PDF-ul (tip, mărime, semnătura `%PDF-`), cere în BD rezervarea căii CU JWT-ul utilizatorului (aici se verifică
  dreptul), urcă cu service_role DOAR pe calea rezervată, apoi BD-ul scrie rândul atomic doar dacă obiectul există, e PDF și are mărimea
  rezervată. Fișierul înlocuit NU se șterge (calea lui rămâne în jurnal). Nimic nu se suprascrie: calea trebuie să fie liberă la rezervare,
  urcarea e fără suprascriere, iar la o reluare un obiect deja existent pe cale e acceptat doar dacă are exact octeții cererii (SHA-256).
  Doar după această verificare edge-ul emite confirmarea (`fn_ndt_aut_confirma`, pe care o poate chema DOAR `service_role`); fără ea
  finalizarea refuză, deci contul CTC nu poate lega singur, printr-un apel direct, alt fișier apărut pe cale.
  **Risc rezidual declarat (review r3):** confirmarea nu face obiectul imutabil și nu expiră. După verificarea octeților de către edge, un cont
  cu drept de scriere pe bucket-ul `ofertare` (Ofertarea, considerată de încredere) poate înlocui obiectul înaintea unei finalizări, chiar mult
  mai târzii după o întrerupere. CTC nu are acest drept. Corpul cererii e citit cu plafon de octeți (20 MiB + 64 KiB), indiferent de antet.
- **Firmele** din formular vin dintr-o listă proprie (`fn_ndt_aut_firme`: toate firmele, și cele fără autorizații NDT; doar id, nume, CUI).
- **Jurnalul** (`ndt_aut_jurnal`, doar prin RPC-uri): cine, când, ce (firmă nouă / încărcare / fișier înlocuit / corectură), valorile de
  dinainte, starea (rezervat / aplicat / abandonat cu motiv). În „✏️” se văd: cine a încărcat documentul (`creat_de` / `created_at` existente)
  și istoricul din CTC.
- **Dublurile la reîncercare:** fiecare acțiune are o cheie (UUID) ținută în browser, separat pe cont, până la un rezultat sigur; un
  rezultat necunoscut (conexiune, 5xx) se reia IDENTIC, iar la următoarea deschidere a secțiunii cererile rămase se verifică la server:
  „s-a salvat” / „nu s-a încheiat” ies; o încărcare neterminată rămâne până la „Renunță” (renunțarea atomică din BD, `fn_ndt_aut_abandoneaza`:
  o finalizare concurentă fie a avut loc, fie nu mai poate avea loc); o cheie necunoscută serverului iese DOAR când serverul o declară
  „expirată”: cheile sunt UUID v7 (cu momentul creării), iar BD acceptă o cheie NOUĂ doar 10 minute (ceasul serverului, sub lock-ul cheii),
  deci o cheie expirată nu mai poate fi acceptată niciodată (o cheie deja în jurnal se reia oricând). Ceasul ecranului nu decide nimic.
  **Condițiile garanției (review ecran r3):** apelurile rulează în READ COMMITTED (implicit prin API) și ceasul serverului nu sare înapoi
  (sincronizare NTP); un salt înapoi al ceasului peste 10 minute ar putea readuce în fereastră o cheie declarată expirată — risc rezidual
  declarat, fără invalidare persistentă a cheilor. După un rezultat necunoscut, refuzul unei reluări (ex. dreptul retras) NU scoate cheia.
  Un dublu-clic sau închiderea formularului în timpul citirii fișierului nu trimit nimic în plus.
- **Ofertarea** vede documentele și firmele încărcate din CTC ca pe ale ei (același tabel), fără nicio schimbare în ecranul ei.

### Ordinea livrării 20270212a (coordonatorul; „da”-ul owner-ului pe migrare și pe deploy)

1. **Proba pe clonă PG17**: manifestul `scripts/livrare_l15_manifest.sh --iesire` (= lista revizuită), apply →
   `supabase/tests/20270212a_ctc_ndt_incarcare_dryrun.sql` (ROLLBACK, `DRY 20270212a TOTUL OK`) → revenire → re-apply.
   **Concurența** (două sesiuni psql reale, pe un cluster DISPENSABIL, nu pe clona de producție):
   `CP_CLUSTER_DISPENSABIL=da PGHOST=… PGPORT=… PGUSER=postgres bash supabase/tests/20270212a_ctc_ndt_incarcare_concurenta.sh <baza_noua>` → `TOTUL OK`.
   Scenariile (finalizare dublă, aceeași cheie cu alt fișier, firmă nouă cu același CUI, finalizare vs. ștergerea firmei în ambele ordini,
   finalizare vs. modificarea din Ofertare, obiect preexistent pe cale, corectură dublă, starea cheii vs. rezervarea în zbor) stau în `…_concurenta.json`; aceleași așteptări sunt
   probate secvențial în PGlite (secțiunea 6 a probei).
2. **Migrarea** pe producție: `scripts/livrare_migrare.sh … --plafon-tranzactie-ms 5000 --amprenta-globala <md5> --diferente-globale supabase/migrations/20270212a_ctc_ndt_incarcare.l15.tsv`.
3. **Funcția edge** `ctc-ndt-incarca`, cu `verify_jwt = true` (nu intră în NO_JWT). Probele după publicare (firmă de test, fișier PDF mic):

   | Cerere | Așteptat |
   |---|---|
   | cont CTC admin / editor, document nou pe o firmă de test | 200 `{ stare: 'aplicat', document_id }`; documentul apare în CTC și în Ofertare → Parteneri |
   | aceeași cerere, aceeași cheie | 200, același `document_id` (nimic dublat) |
   | cont CTC viewer / cont doar cu Ofertare | 403, nimic urcat |
   | fișier care nu e PDF | 422 / 415 |

4. **Merge** (ecranul). Până la edge, butonul de încărcare spune „încă neactivă”; corectura datelor merge din momentul migrării.

| Starea | Ecranul |
|---|---|
| merge FĂRĂ migrare | butoanele apar (pentru scriere CTC), dar orice salvare spune „Încărcarea din CTC nu e încă activă” (nimic scris) |
| migrare + merge, FĂRĂ edge | corectura merge; încărcarea / fișierul înlocuit: „nu e încă activă” (404 de la platformă) |
| după revenire | ca „merge fără migrare”; edge-ul răspunde 503 „încă neactivă” la rezervare (nimic urcat) |

**Revenirea 20270212a** (ordinea: UI → edge → BD): refuză cât timp jurnalul are rânduri (istoricul se exportă / se lămurește întâi);
verifică exact tabelul, constrângerile, indexurile, RLS (și FORCE) / politici / proprietarul / drepturile pe tabel și pe coloane și detaliul celor 10 funcții; scoate funcțiile și jurnalul.
Documentele și firmele încărcate din CTC rămân în Ofertare (sunt rânduri obișnuite ale ei).

## Ordinea livrării (coordonatorul)

1. **BASELINE**: `scripts/ctc_autorizatii_amprente.sql` pe producție (READ ONLY); coloana `linie_baseline` în blocul `BASELINE 20261222b`.
   Ultima secțiune dă numărătorile (atașat / dosar personal / lipsă).
2. **Proba pe clonă PG17**, prin runner, plafon 2000: apply → revenire → re-apply.
3. **Migrarea** pe producție: `scripts/livrare_migrare.sh … --plafon-tranzactie-ms 2000`.
4. **Funcția edge** `ctc-autorizatie-fisier`, cu `verify_jwt = true`.
5. **Probele după publicare** (cererea: `POST { "autorizatie_id": <id> }`):

   | Cerere | Așteptat |
   |---|---|
   | cont cu CTC, autorizație de sudor cu scan atașat | 200 + `url` (expiră în 60 s) |
   | cont fără CTC | 403 |
   | autorizație de alt tip (ex. ANRE) | 404 |
   | fără JWT | 401 |

6. **Merge** (deploy-ul aplicației vine automat). Test în ERP cu un cont CTC: lista, „Deschide”, rândurile „în dosarul personal”.

## Ce vede utilizatorul în stările intermediare

| Starea | Ecranul |
|---|---|
| după migrare, înainte de merge | nimic nou (aplicația veche nu are tab-ul) |
| după funcția edge, înainte de merge | nimic nou |
| după merge (ordinea de mai sus) | totul funcționează |
| merge FĂRĂ migrare | tab-ul spune „Secțiunea nu e încă activă (se activează odată cu actualizarea bazei de date).” |
| merge cu migrarea, FĂRĂ funcția edge | lista apare; „Deschide” spune „Deschiderea scanului nu e încă activă (se activează odată cu actualizarea serverului).” |
| după revenire | ca „merge fără migrare”; funcția edge răspunde 503 |

## Revenirea

Scoate doar cele trei funcții. Înainte, compară DETALIUL COMPLET al fiecăreia (tip, limbaj, definer, volatilitate, strict, leakproof,
proprietar, configurație, tipul întors, drepturi, corp) cu starea livrată; orice diferență (de exemplu un drept în plus) = refuz, cu
câmpurile care diferă, și nimic șters. Livrarea revenirii: tot prin runner, cu plafon (comanda e în antetul fișierului).
