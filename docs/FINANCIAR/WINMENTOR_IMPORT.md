# Import WinMentor in ERP - extinderea specificatiei v5.1 (dezbatere 14.12.2026)

Stare: PROPUNERE (draft, fara cod nou). Nu inlocuieste `IMPORT_EXPERT_SPEC.md` v5.1 si PR #1293 (staging, activare umana, derogari, preluare din mail
sunt deja acolo si ramas valabile). Aici sunt doar GOLURILE ramase fata de cererea owner-ului (14.12): "toate datele din WinMentor sa poata fi bagate
in ERP, pe proiecte, pe departamente, pe tot ce trebuie". Exemplele sunt sintetice; fara sume, parteneri sau nume reale.

## 0. Ce ramane valabil din v5.1 (nu se redeschide)
Upload/mail -> staging sigilat -> om activeaza cu hash -> versiuni (`inlocuit`), fara UPDATE retroactiv; `final` = luna intreaga; format necunoscut = `invalid`
(fara fuzzy); date personale izolate; matricea conturilor + derogari owner (D9); nimic automat dupa staging.

## 1. Gol 1 - alte rapoarte WinMentor (registru de parsere)
Azi exista UN parser (`wme_analiza_descriptiva_v1`, 12 coloane A-L). Propunere:
- `tip_raport` pe import (`analiza_descriptiva` implicit) si un registru de parsere in cod: `{ cod, semnatura_antet, versiune, tabel_tinta }`.
  Un fisier se recunoaste DOAR dupa semnatura exacta a antetului; nimic recunoscut => `invalid` + semnatura gasita pastrata, ca owner-ul sa vada
  ce format nou a venit (nu se ghiceste).
- Alte rapoarte nu se scriu "pe presupuneri": intai se aduna mostre reale (mail / NAS), se fixeaza semnatura, apoi parser nou + teste pe fixturi sintetice.
  Candidate (de confirmat cu contabilitatea, NU stiute): balanta de verificare, fisa de cont / registru jurnal, stocuri pe gestiuni, clienti/furnizori (scadentar).
- Rapoartele nou venite NU se amesteca in `contab_expert_linii`: tabel de linii per tip, aceeasi masina de stari (procesare -> propus -> activ), aceleasi porti.

## 2. Gol 2 - departamente / centre de cost
Exportul NU are coloana de departament. Dimensiuni existente: `.CONTRACT` (proiect sau centru intern), `.Gestiuni`, `.Plan conturi`, `.Personal`, `.TRONSON`.
Propunere: dimensiune derivata `centru_cost`, rezolvata din dictionar versionat (acelasi mecanism ca `contab_config_versiuni`, imuabil pe snapshot):
`contab_centru_cost_map(sursa in {contract, gestiune, cont_prefix, persoana_dept}, valoare_norm, departament)`.
Ordinea de rezolvare (prima potrivire castiga): 1) derogare pe linie (owner, cu motiv); 2) contract: proiect -> departament "Executie" (cu proiectul pastrat),
PARC AUTO -> "Logistica", SEDIU -> "Administrativ", ACHIZITII -> "Achizitii", INVESTITII -> "Investitii"; 3) gestiune; 4) prefix de cont; 5) persoana ->
departamentul din `employees` (doar agregat, fara nume in raportul de departament); 6) altfel `nealocat`.
Pe `final`, suma `nealocat` peste un prag configurat = blocant pana la mapare (ca la contracte). Agregari: pe proiect, pe departament, pe clasa/cont; totalul
trebuie sa bata cu totalul fisierului pe fiecare axa (control de integritate afisat in ecran).

## 3. Gol 3 - retrimitere si variante (reguli explicite, peste cele din v5.1)
Cheie logica: `(societate, tip_raport, luna)`; `varianta` in {intermediara, finala}; `perioada_pana`.
| Situatie | Regula |
|---|---|
| Intermediara noua, aceeasi luna, perioada_pana mai mare | inlocuieste intermediara activa (versiune noua) |
| Intermediara cu perioada_pana mai mica sau egala decat cea activa | refuzata ("depasita") |
| Finala dupa intermediara | inlocuieste; totalurile se compara si diferenta se afiseaza (diff) |
| Intermediara dupa finala activa | refuzata |
| Aceeasi finala, acelasi sha256 | refuzata (folosesti "revizie din fisierul activ") |
| Alta finala, aceeasi luna (corectura contabilitatii) | revizie: cere motiv + `confirm_regresie` daca totalul scade; cea veche -> `inlocuit` |
| Mail cu subiect ambiguu (luna/varianta nu rezulta strict) | nu se preia automat; apare in lista "de clarificat" a omului |
Perioada acoperita din antet/continut are prioritate fata de subiectul mailului (subiectul e continut extern: orientativ, nu autoritate).

## 4. Recuperarea aug-nov (plan, fara aplicare)
Dupa aplicarea schemei (cu "da" Razvan): aug final (15.09), sep final (15.10), oct final (17.11), nov final (13.12) in staging, luna cu luna; intermediarele
(28.08, 21.09, 23.10) NU se activeaza istoric (sunt depasite de finale), raman doar ca sursa de verificare. Pentru fiecare luna: previzualizare cu cifre pe
proiect / departament / clasa, control fata de totalul din fisierul Mirelei, activare de catre om. Noiembrie: nota din mail "nu contine contul 704" ->
venitul lipseste din export; ecranul trebuie sa spuna asta, nu sa afiseze marja ca completa.

## 5. Intrebari deschise (decizii pentru owner / contabilitate)
1. Lista rapoartelor WinMentor pe care contabilitatea le poate trimite (si cu ce periodicitate).
2. Lista departamentelor tinta si maparea contract/gestiune -> departament (propunerea din sectiunea 2 e doar un punct de plecare).
3. Pragul pentru `nealocat` blocant pe final.
4. Migrarile 20270208a/b/c sunt mai vechi decat 19 migrari deja aplicate in productie (ultima 20270227130000): se renumeroteaza inainte de aplicare.
