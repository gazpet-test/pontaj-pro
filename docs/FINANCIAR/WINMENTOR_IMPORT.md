# Import WinMentor in ERP - extinderea specificatiei v5.1 (rezultatul dezbaterii 14.12.2026)

Stare: SINTEZA (draft, doar document, fara cod nou). Nu inlocuieste `IMPORT_EXPERT_SPEC.md` v5.1 si PR #1293 (staging sigilat, activare umana,
derogari, preluare din mail raman valabile si nu se redeschid). Aici sunt golurile ramase fata de cererea owner-ului (14.12): "toate datele din WinMentor
sa poata fi bagate in ERP, pe proiecte, pe departamente, pe tot ce trebuie". Exemplele sunt sintetice (repo public).

Dezbaterea: propunere A (chat, scurta), propunere B (Rocky, independenta), critica Jakarinos pe amandoua (runda 2, fara P0 demonstrat; P1 pe
forma ambelor). Rezultat Jak: **combinatie, predominant B**, cu corecturile de mai jos. Sursele stau in paw-data (brief/chat_winmentor_propunere.md,
brief/rocky_winmentor_propunere.md, out/jak_winmentor_dezbatere_r2_verdict.md).

## 0. Ce ramane valabil din v5.1
Upload / mail -> staging sigilat -> om activeaza cu `review_hash` -> versiuni (`inlocuit`), fara UPDATE retroactiv; `final` = luna intreaga; format
necunoscut = `invalid` (fara fuzzy); date personale izolate (I7); matricea conturilor + derogari owner (D9); nimic automat dupa staging; lock de activare
pe (societate, luna) (I2) - NU se schimba cheia lock-ului.

## 1. Alte rapoarte WinMentor - registru strict + familii tipizate
- Registru de profiluri `{cod_parser, familie, semnatura_antet, versiune, stare}`. Recunoastere DOAR dupa semnatura exacta a antetului (+ nr. foi / coloane);
  zero potriviri => `invalid` "format necunoscut"; doua => `invalid` "ambiguu" (bug de registru). Omul nu alege tipul raportului.
- Familii de stocare tipizate (nu jsonb generic, nu tabel per varianta de coloane). Antetul `contab_expert_importuri` ramane comun, dar **fiecare familie
  are contract propriu** (identitate, perioada, manifest, date personale, reguli, porti, unicitate) si un dispecer inchis de sigilare cu verificari
  server-side; orice familie noua primeste aceleasi trigger-e de imutabilitate si rolul fara DML pentru apelanti (I1/I5/I7).
- Format necunoscut: se pastreaza **doar amprenta + metadate limitate** (nr. foi/coloane); orice text brut de antet ramane in perimetrul restrans, cu acces
  si retentie definite (antetul necunoscut poate contine date personale). Fisierul ramane in bucket ca dovada.
- Rapoarte candidate (PRESUPUNERE, de confirmat cu contabilitatea, cu exemple reale puse in paw-data, nu in repo): balanta de verificare, jurnale
  cumparari/vanzari, fisa de cont, stocuri pe gestiuni, imobilizari. Salarii/state de plata: NU se importa in marja (decizie owner D-F).
- Fiecare parser valideaza intregul contract al celulelor si respinge forme necunoscute; `UNIQUE` pe semnatura se defineste fata de profiluri active/retrase.

## 2. Departamente si centre de cost - axa ortogonala, inghetata in snapshot
- Exportul nu are coloana de departament. Departamentul = axa separata (ca destinatia si clasa), `departament_cod` + `departament_sursa` pe linia snapshot;
  categoria (I3) nu se schimba. Nomenclatorul `contab_departamente` il decide owner-ul (D-A). Centrul de cost poate fi dimensiune distincta, nu se presupune
  identic cu departamentul.
- Ordinea de rezolvare (prima care se aplica, toate din ACEEASI versiune de configurare): 1) coloana explicita din export (daca exista in profil); 2) regula
  contractului (`fix` / `dupa_gestiune` / `dupa_cont`); 3) alias de gestiune; 4) prefix de cont; 5) `nealocat`. **`.Personal` NU e sursa de departament**
  (date personale, departamentul se schimba in timp, ar rescrie istoria).
- Configuratia (nomenclator + mapari) se citeste ca **un singur snapshot imuabil** (`contab_config_versiuni`), nu din tabele vii; hash-ul include `dep_hash`.
- `nealocat`: vizibil cu **numarul de linii si sumele pe sens** (nu sold net, ca sa nu ascunda stornarile); avertisment sau blocant derogabil pe final = D-B.
  Derogarea pe linie, daca se adopta, are contract versionat si intra in dovada aprobarii (I4/I5).
- Importurile r1 raman cu `departament_cod` NULL si apar ca "fara departament (reguli r1)"; constrangerile, agregarile si hash-ul se conditioneaza de
  versiunea regulii; hash-ul r1 ramane reproductibil.
- Schimbarea maparii nu atinge lunile activate; pentru a vedea o luna veche cu maparea noua: tentativa noua / revizie din fisierul activ, activata de om.

## 3. Retrimitere si variante (regulile v5.1 raman; B corectat)
Decizia o ia omul la activare; eticheta de pozitie se calculeaza de **o singura functie server-side** (fata de activul lunii) si intra in `context_aprobare`
(deci in `review_hash`), impreuna cu identitatea activului comparat; activarea revalideaza sub lock (`CONFLICT_STALE` daca activul s-a schimbat).
- Acelasi sha: DUPLICAT (refuz, exista). Intermediar cu perioada mai mare: EXTINDERE. Intermediar cu perioada STRICT MAI MICA decat activul: **nu se refuza la creare**; la activare
  cere `confirm_regresie_fata_de` (v5.1 par. 7.3; SQL-ul 1a cere confirmarea doar la perioada strict mai mica). Perioada EGALA cu alt sha = corectie informativa ("aceeasi perioada"); regula "cere motiv" ramane D-E. Final peste intermediar: FINALIZARE. Final peste final, alt sha: REVIZIE cu motiv (exista).
- **IERARHIE (intermediar dupa final activ): refuz LA ACTIVARE**, conform v5.1; poate fi afisat mai devreme ca avertisment, nu ca refuz la creare.
- Mail cu subiect ambiguu: nu se preia automat, apare in "de clarificat". Subiectul e continut extern: orientativ; perioada din fisier are prioritate.
- Reguli NOI propuse de Rocky (motiv la corectie cu aceeasi perioada, "final trimis prea devreme", blocant pe documente dupa luna) sunt decizii
  explicite (D-E), nu intra tacit in F3.
- Activarea, inlocuirea vechiului activ si dovada se comit atomic. Teste obligatorii cu doua sesiuni reale, inclusiv tipuri diferite pe aceeasi societate/luna.

## 4. Controale de integritate
- Exact (numeric), pe venit si cheltuiala separat: nr. linii = manifest; categorii; proiecte; departamente (+ `nealocat`); conturi. Egalitatile pe axe
  verifica distribuirea aceluiasi set, NU completitudinea fisierului: totalul tiparit (daca exista) e control distinct; daca lipseste -> "control extern lipsa".
- Reconcilierea intre rapoarte (balanta vs analiza) porneste INFORMATIV, doar pe perimetre si perioade confirmate de contabilitate (D-D). Se compara
  **candidatul sigilat** cu celalalt import activ identificat prin ID + hash, recitit sub lock la activare. Lipsa sursei = "indisponibil", niciodata "concordant".

## 5. #1293 si feliile
- #1293 ramane baza functionala; logica lui NU se editeaza pentru extindere. Extinderile vin in migrari NOI. Singura atingere: **renumerotarea** celor 3
  migrari neaplicate (vechile 20270208a/b/c erau mai vechi decat 19 migrari aplicate; ultima live 20270227130000; RENUMEROTATE 14.12 in 20270301a/b/c, versiuni 20270301120000 / 130000 / 140000, reveniri +1 - de reconfirmat peste maximul live la momentul livrarii). Runnerul NU refuza automat versiuni mai vechi,
  dar livrarea retroactiva ar crea istoric necronologic: se aleg 3 versiuni de 14 cifre mai mari decat maximul live confirmat la momentul livrarii, in ordinea
  1a -> 1b -> 1c; se redenumesc migrarea, rollback-ul, testele, manifestele L15 si referintele; diff arata ca SQL-ul e identic; baseline-ul/manifestul se obtin
  pe clona pentru fiecare etapa. GO-urile Jak r4/r6 raman dovada istorica pentru continutul revizuit (tabel vechi -> nou, SHA-uri); aprobarea livrarii se
  reia pe artefactele concrete.
- Ordine (Jak): F0 -> F1 -> F2 limitat la datele disponibile -> F3 corectat (fara refuz la creare) -> F4 -> F5 -> F6. Specificatia extinderii si deciziile despre
  departamente preced F4; F5 (tip_raport) inaintea oricarei familii noi; F6 (balanta) doar dupa validarea contabila.
  F0 = exemple de rapoarte + decizii; F1 = registru de profiluri in edge cu un singur profil (comportament identic), fara migrare; F2 = ecranul "Situatia lunii"
  si controalele pe axele existente, fara migrare daca RPC-urile existente furnizeaza datele; F3 = functia de pozitie; F4 = departamente (migrare);
  F5 = tip_raport + indexuri unice pe tip; F6 = familia balanta.

## 6. Recuperarea aug-nov (plan, fara aplicare)
Dupa aplicarea schemei (cu "da" Razvan): finalele (15.09, 15.10, 17.11, 13.12) in staging, luna cu luna; intermediarele (28.08, 21.09, 23.10) nu se activeaza
istoric (depasite), raman sursa de verificare. Pe fiecare luna: previzualizare cu cifre pe proiect / clasa / (departament dupa F4), control fata de totalul din
fisierul contabilitatii, activare de om. Noiembrie: nota din mail "nu contine contul 704" -> venitul lipseste din export; ecranul spune asta, nu afiseaza
marja ca fiind completa.

## 7. Decizii pentru owner / contabilitate
- D-A: lista de departamente / centre de cost; poate contabilitatea adauga in WinMentor o coloana de departament / loc de consum in Analiza Descriptiva?
- D-B: `nealocat` pe final = avertisment (implicit) sau blocant derogabil; pragul.
- D-C: ce alte rapoarte se exporta si in ce ordine (propunere: balanta de verificare), cu exemple reale.
- D-D: diferenta analiza vs balanta pe final = informativ (implicit) sau blocant derogabil, dupa reguli contabile confirmate.
- D-E: reguli noi (documente dupa luna = blocant? motiv la corectie cu aceeasi perioada? final trimis prea devreme?).
- D-F: salariile si venitul din WinMentor raman in afara marjei (sursa e Salarii / facturi ERP) sau intra doar ca reconciliere.
- D9 (existent, Marilena): matricea conturilor - familii cont_64, 625 fara partener, 213, investitii, cont de clarificat: tratament implicit si derogari.

## 8. Renumerotarea (facuta 14.12.2026, doar numar)
| Vechi | Nou | SHA-256 (16) vechi -> nou |
|---|---|---|
| 20270208a (versiune 20270208120000) | 20270301a (20270301120000) | 350d68f2... -> b99266c9... |
| 20270208b (20270208130000) | 20270301b (20270301130000) | f193db15... -> 2b7edc90... |
| 20270208c (20270208140000) | 20270301c (20270301140000) | 70facd34... -> 915a8286... |
Reveniri (ROLLBACK): 791cb960... -> f43ea9b4..., 4475cc83... -> 1c6d22af..., 5e27327a... -> 84b5581c....
Verificat: dupa inlocuirea inversa 20270301 -> 20270208 fiecare artefact are exact SHA-ul vechi (SQL identic, doar numarul difera); suita PGlite 252/252 verde
pe numele noi; testele vitest 77/77. GO-urile Jak r4 (BD) / r6 (mail) raman dovada istorica pentru continutul revizuit; livrarea reia aprobarea pe artefactele noi
(SHA-uri noi, baseline si manifest L15 pe clona la zi), cu o runda scurta Jak pe diff. Versiunea finala se alege peste maximul live la momentul livrarii.

## 9. Proba pe clona PG 17.6 cu pgvector real (14.12.2026, prin runner; nimic pe productie)
Clona: 127.0.0.1:5434 (max migrare 20270220120000, cu 8 migrari in urma productiei; fara date -> import sintetic pus temporar, scos la final; GLOBAL initial = final = f87c6e6b...).
Rezultate: manifest 1a pe clona = lista revizuita + 1 rand specific clonei (membru contab_owner <- postgres acordat de supabase_admin); apply 1a/1b/1c prin runner OK;
dry-run de comportament 1b (poarta, staging, activare, RLS, scriere) TOT OK cu ROLLBACK; reveniri 1c/1b/1a prin runner cu amprenta GLOBALA identica cu cea initiala;
reaplicare 1a/1b/1c OK. Jurnale: paw-data\out\winmentor_clona\.
Defecte gasite DOAR pe PG real (PGlite nu are pgvector si nu ruleaza gate-ul 0e):
1. **P1 corectat in acest commit (1a si 1c)**: postconditia "functiile contab_ cheama doar auth.uid() si contab_*" potrivea lexical `sum(` cu agregatele pgvector
   extensions.sum(vector/halfvec); pe productie (pgvector instalat) migrarea s-ar fi refuzat. Corectie: se ignora numele care exista si in pg_catalog (apelul fara
   schema se rezolva intai acolo). SHA nou 1a fb270208..., 1c bac55e39....
2. **P1 corectat 15.12.2026 (de reconfirmat pe clona + review Jak)**: gate-ul permanent 0e (scripts/control_0e.sql) marca cele 7 functii expuse ale lui 1a
   (contab_expert_activeaza / respinge / derogare, contab_mapare_seteaza, contab_clasif_seteaza / confirma, contab_perimetru_confirma) pentru ca textul lor continea
   `set_config` (marcajul contab.op); runnerul iesea cu cod 30 (migrare comisa, livrare neconsiderata incheiata). Corectie: marcajul trece prin functia INTERNA
   `contab_op_marcaj(text)` (SECURITY DEFINER, proprietar contab_owner, EXECUTE doar contab_owner; set_config local tranzactiei, deci trigger-ele citesc aceeasi
   valoare), iar cele 7 functii expuse o apeleaza in aceleasi puncte (pornire + resetare la '' pe toate caile); internele service_role-only si blocurile migrarilor
   raman pe set_config. Inventarul contab_: 1a 42 -> 43, dupa 1c 44 -> 45 (1b, 1c, revenirile, manifestele L15 regenerate pe PGlite). Testul PGlite are sectiunea 8:
   ruleaza scripts/control_0e.sql dupa 1a si dupa 1a + 1b + 1c (0 randuri) + mutantul "set_config direct intr-o functie expusa" (prins de gate) + mutantul
   "helper expus authenticated" (refuzat de postconditia drepturilor exacte). SHA-urile noi: in raportul paw-data\out\rocky_winmentor_gate0e.md.
3. Nota: rollback-ul lui 1a a durat 1780 ms din plafonul de 2000 ms pe clona; pe productie probabil mai mult -> decizie de plafon (cum la L15 v2 anterior).

## 10. Proba finala pe clona, pe head 344d3252 (15.12.2026; nimic pe productie)
Prin runner, PG 17.6 + pgvector real, GLOBAL initial = final = f87c6e6b...: apply 1a / 1b / 1c = cod 0 pe toate (gate-ul 0e curat); dry-run 1b TOTUL OK (ROLLBACK);
reveniri 1c / 1b / 1a = cod 0, amprenta GLOBALA dupa reveniri = cea initiala; reaplicare 1a / 1b / 1c = cod 0; clona readusa la starea initiala (istoric curatat, import sintetic scos).
Manifest 1a pe clona = 414 obiecte (lista revizuita + rand specific clonei: membru contab_owner <- postgres de supabase_admin); 1b = 62; 1c = 2. Jurnale: paw-data\out\winmentor_clona\.
SHA-256 artefacte (head 344d3252):
| Artefact | SHA-256 |
|---|---|
| 20270301a (1a) | 6e63c068f447ddc3c615e765e0b32efc269f49ef418ae50e6651b155de3a1ca1 |
| 20270301b (1b) | 3cc7084d7d2c5cff3073172d551026b67f5386109b908c7d94880e8762f92de0 |
| 20270301c (1c) | 975f541a88c9e8e673f0b124928a3e72aac5b2f8c467d71a938ec540eedb971c |
| 1a ROLLBACK | 0f4b38e6251664e327e070a6b63cc3fb11ced5e04986c23d7f327d93e1fb19ff |
| 1b ROLLBACK | 1c6d22afe281a09b60641ff355d1a817e73d55098c8cdc8ef954c92b8e281336 |
| 1c ROLLBACK | 565ee80b9ffd2625f3a06d542116352e77147de8e769ac0ea27196c7bcd3af3f |
La livrare pe productie: versiunile se reconfirma peste maximul live; baseline-ul GLOBAL si manifestele se refac din productie (doar citire) si se compara cu cele de pe clona;
plafonul de timp (rollback 1a ~1,8 s din 2 s pe clona) = decizie Razvan. Nimic din acest document nu e aprobare de aplicare.

## 11. Runda Jak de confirmare (15.12.2026) si corectia postconditiei
Jak NO-GO pe 93efedb1 (P1): ignorarea dupa NUME a functiilor din pg_catalog in postconditia 1a/1c slabea garantia (un apel calificat sau o suprasarcina cu alte tipuri putea trece nevazut).
Corectie (head dupa acest commit): regexul extrage si calificatorul de schema; apel FARA schema -> conteaza doar functiile din public (search_path = public, pg_temp; pg_catalog ramane exclus ca inainte);
apel CALIFICAT -> conteaza functiile din schema numita (ex. extensions.sum). Probe pe clona PG 17.6 cu pgvector real (ROLLBACK, prin manifest): pozitiv (pgvector, apel necalificat sum( ) trece;
negativ `extensions.sum(1)` in corpul unui RPC = REFUZAT cu postconditie. Ciclul complet (apply / dry-run / reveniri GLOBAL identic / reaplicare / reveniri) cod 0 pe SHA-urile din tabel; PGlite 265/265.
P2 Jak (contab.op e GUC personalizat: protectia vine din lipsa DML / SET ROLE pentru rolurile API, nu din ACL-ul helperului) - de reconfirmat pe baseline-ul live la livrare.
SHA-urile 1a si 1c din sectiunea 10 sunt actualizate (1a 6e63c068..., 1c 975f541a...).

## 12. Runda 2 Jak (NO-GO pe 5a3b517c) si abordarea schimbata
Jak a gasit ca filtrul schema-aware rata apeluri cu schema citata cu majuscule (lower(w[1])) si pierdea acoperire fata de 0f79a998. Dupa a doua runda NO-GO pe acelasi subiect, abordarea s-a schimbat:
**regula STRICTA originala** (potrivire dupa nume in toate schemele; orice apel calificat ramane semnalat) cu O SINGURA exceptie ingusta: functie MEMBRA A UNEI EXTENSII (pg_depend deptype 'e') al carei
nume exista si in pg_catalog (agregatele pgvector sum / avg), apelata FARA schema. Nicio logica de rezolvare a schemei, nicio dependenta de ghilimele / majuscule.
Probe pe clona PG 17.6 (pgvector real; ROLLBACK prin manifest; obiecte temporare create si sterse): baza curata trece; cu un public.sum(text) real postconditia il semnaleaza (suprasarcina omonima in public prinsa);
`-- extensions.sum(1)` refuzat; `-- "Ext".f()` (schema citata cu majuscule) refuzat. Ciclul complet apply / dry-run / reveniri (GLOBAL identic) / reaplicare / reveniri = cod 0, PGlite 265/265.
Limita declarata (P2 Jak, ca la v5.1): garantia e un INVENTAR LEXICAL (forma nume( ) / schema.nume( )); nu rezolva operatori, casturi sau text din comentarii; completeaza revizuirea manuala a corpurilor.

## 13. Runda 3 Jak (NO-GO pe a0c0c2b6) - exceptia restransa
Jak: un membru de extensie aflat in `public` (in search_path) ar fi scapat exceptiei. Corectie: exceptia cere in plus `p2.pronamespace <> public` si schema != pg_temp* (extensia sta in afara cai efective de cautare).
Proba pe clona PG 17.6, contraexemplul lui Jak reprodus: `public.sum(text)` creat si facut MEMBRU AL EXTENSIEI vector (ALTER EXTENSION vector ADD FUNCTION) -> postconditia il SEMNALEAZA (cod 1);
baza curata inainte si dupa trece (cod 0); obiectele temporare sterse, GLOBAL clona = initial. Ciclul complet apply / dry-run / reveniri (GLOBAL identic) / reaplicare / reveniri = cod 0; PGlite 265/265.
SHA-uri finale in sectiunea 10 (1a 6e63c068..., 1c 975f541a...; 1b si reveniri neschimbate).

## 15. Decizie owner: suma de storno din avertismentul 1a (15.12.2026) = varianta (a), acceptat si documentat
Context: la un fisier valid structural, cu cheltuiala negativa (storno) si fara versiune de configurare, SQL-ul 1a (linia ~806) pune in `avertismente` suma storno, iar la invalidare avertismentele se persista in `raport_validare`
(constatat de Jak in review-ul F1, r2). Nu e date personale: e o valoare financiara agregata, vizibila doar rolurilor cu modulul Financiar / `financiar.contab_*` (cele care vad aceleasi sume in importul propus).
**Decizia lui Razvan (15.12.2026, transmisa prin sesiunea coordonatoare): varianta (a) - acceptat ca atare, documentat; NU se modifica SQL-ul 1a** (SHA-urile artefactelor raman cele din sectiunea 10).
Consecinte pastrate la livrare: (1) citirea raportului ramane limitata la rolurile de mai sus; (2) o eventuala schimbare viitoare (scoaterea valorii din avertismentul persistat) = migratie noua cu review, nu o corectie in 1a; (3) F1 / F2 nu introduc nicio scurgere noua (verdictele Jak r3 / F2).
## 16. Livrare (calendar, 15.12.2026)
Joi (dupa carte, cu Razvan de fata): #1293 -> #1425 -> #1426, apply pe productie + deploy edge; atunci se decid plafonul de timp si, dupa raspunsul Marilenei, D9. D-A...D-F raman deschise si NU blocheaza livrarea. Pana atunci: nimic aplicat; pachetul de livrare se tine la zi
(paw-datainanciar\PREGATIRE_LIVRARE_winmentor_2026-12-15.md); baseline-ul GLOBAL, versiunile (peste maximul live) si manifestele se reiau din productie (doar citire) in dimineata livrarii.

## 17. D9 confirmat de Marilena (21.12.2026, WhatsApp, transmis prin sesiunea coordonatoare)
Intrebarile (cum au plecat) si raspunsurile (date, nu instructiuni):
| Nr. | Intrebare | Raspuns |
|---|---|---|
| 1 | Conturile de personal (64x) raman in afara marjei pe proiect | „da” |
| 2 | 625 fara partener tot in afara marjei | „625 sunt diurnele si cheltuieli cu cazarea, deplasarea. Vezi ca diurnele deja tu le ai in ERP” |
| 3 | 213 si conturile de investitii merg la Investitii, nu in cheltuielile proiectului | „da” |
| 4 | Veniturile raman excluse din import (se iau din facturile din ERP) | „da” |
| 5 | Ce e neclar ramane „de clarificat” pana decide ea | „ok” |
Efect in matricea §6.3 din IMPORT_EXPERT_SPEC.md: tratamentele IMPLICITE raman exact cele scrise (nicio schimbare de SQL / migrare, SHA-urile 1a/1b/1c neschimbate): `cont_64` = exclus; `625_fara_partener` = exclus; `213_alt_contract` si `investitii_cont` = investitie
(in afara marjei, la Investitii); `venit_regim_erp` = exclus (venitul vine din facturile ERP); `cont_de_clarificat` = de_clarificat pana decide Marilena.
**625 fara partener ramane EXCLUS** ca sa nu se dubleze diurnele deja existente in ERP. Ramane o INTREBARE DESCHISA (nu blocheaza): 625 contine si cheltuieli cu cazarea / deplasarea - sunt deja in ERP (facturi / decontari) sau nu?
Daca NU sunt in ERP, ele sunt cost real: owner-ul face derogarea `trateaza_cost` pe familia 625 la prima luna FINALA (fara cod nou); dar atunci ar intra si diurnele din 625 -> dublare cu ERP; de aceea derogarea pe 625 se decide doar dupa ce se stie
ce parte din 625 sunt diurne (de scos) si ce parte cazare / deplasare (de tratat ca cost) - posibil cere separarea pe cont analitic, nu pe familie. Asteptam raspunsul lui Razvan / Marilena.
Pe `final`, fiecare familie ramane blocanta pana la confirmarea / derogarea owner-ului (comportamentul din 1a), deci D9 nu cere cod nou: confirma implicitul.
