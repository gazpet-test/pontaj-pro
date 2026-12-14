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
- **F1 (implementat, fara migrare)**: `supabase/functions/_shared/rapoarte/registru.mjs`. Semnatura = sha256 peste JSON-ul canonic `{algoritm: 'antet_v1',
  foi_vizibile, coloane, antet}`: nr. foilor vizibile; primele 2 randuri ale primei foi vizibile, normalizate cu `norm` din parser (§5.1); coloane = 1 + ultima
  coloana cu o celula nevida ORIUNDE in foaie. Un singur profil (`wme_analiza_descriptiva_v1`, familia `miscari_dimensiuni`) cu doua semnaturi exacte: antetul din
  §5.1 (B1 gol) si forma deja acceptata de parser (B1 = "Document"). Forma vine din parser (`SEMNATURA_ANTET`), semnaturile scrise in registru se recalculeaza
  la validare; coliziune (inclusiv cu un profil retras), cod duplicat sau semnatura neconcordanta = registru invalid, nu se proceseaza nimic. Rezultat:
  profil | `FORMAT_NECUNOSCUT` | `AMBIGUU` | `REGISTRU_INVALID`; importul se invalideaza cu `raport_validare = {cod, semnatura, nr_foi, nr_foi_vizibile,
  nr_coloane}` si motiv fix (fara text din fisier). Tipul din subiectul mailului (`analiza_descriptiva`) se compara cu cel detectat: diferit = `NEPOTRIVIT`.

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
- Acelasi sha: DUPLICAT (refuz, exista). Intermediar cu perioada mai mare: EXTINDERE. Intermediar cu perioada <= activul: **nu se refuza la creare**; la activare
  cere `confirm_regresie_fata_de` (v5.1 par. 7.3). Final peste intermediar: FINALIZARE. Final peste final, alt sha: REVIZIE cu motiv (exista).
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
  migrari neaplicate (20270208a/b/c sunt mai vechi decat 19 migrari aplicate; ultima live 20270227130000). Runnerul NU refuza automat versiuni mai vechi,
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
