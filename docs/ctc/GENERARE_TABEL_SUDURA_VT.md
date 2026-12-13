# CTC — „Tabel de execuție a sudurilor” și „Buletin de examinare vizuală (VT)” generate din ERP, pe tronson

Data: 07.12.2026 · Doar ecran + logică (`src/ctc`), fără schemă nouă, fără migrare.

## Decizia owner-ului (07.12.2026)
Ce lipsește din cartea tehnică se GENEREAZĂ din ERP FĂRĂ semnături: documentul iese cu rubricile de semnătură goale și se semnează pe hârtie, în original.
Lipsa semnăturii nu mai e motiv de „nu se poate genera”.

## Unde
Cartea CTC → poziția din checklist (pe un tronson, nu probă / generală) a cărei denumire e „Tabel … sudur…” (nu centralizator / NDT) sau
„Buletin … vizual…” / „Buletin … VT” → butonul **⚙ Din ERP** (doar pentru cine are scriere CTC pe carte — `fn_ctc_carte_drept(carte, true)` — ȘI acces la
proiectul cărții în Execuție — `fn_executie_proiect_permis(proiect, false)`, cerut de citirea sudurilor). Dreptul necunoscut (eroare) = butonul nu apare,
iar ecranul spune că nu s-a putut verifica (cu „Reîncearcă”).

## Pașii ferestrei
1. **Tronsonul din Execuție**: propus după eticheta poziției (cod identic sau același număr pe exact un tronson), ales explicit din listă; altfel îl alege omul.
2. **Citirea o singură dată** (`citesteFotografie`): sudurile tronsonului (`fn_ctc_sudori_propune`), execuțiile CTC, sudorii (`fn_ctc_sudori_verificare`
   + `ctc_sudura_sudori` / `ctc_poansoane`), procedurile WPS; opțional, cu dreptul fiecărei surse: Izometria (`fn_izo_citire`: seria țevii din schemă,
   țeava legată din pachet → dimensiunea, capetele sudurilor de teren) și arhiva NDT (`fn_sud_drept` citire: buletinele CONFIRMATE ale tronsonului).
3. **Rezumatul lipsurilor** pe fiecare coloană: câte celule rămân goale și de ce — „lipsă în ERP” (se completează de mână) sau „necitit” (fără drept / eroare
   la citire), plus notele: suduri anulate (nu intră), suduri din buletine fără sudură în ERP, rânduri NDT cu cod necitit, țevi / bucăți negăsite, rezultate
   VT contradictorii, suduri fără execuție CTC.
4. **Generează ciorna PDF** (A4: tabelul în vedere, buletinul în portret): din EXACT citirea arătată; se atașează pe poziție ca ciornă.

## Coloanele (nimic inventat: fără dată în ERP = celulă goală)
| Coloană | Sursa |
|---|---|
| Indicativ sudură | cheia ERP a sudurii (`T<n>S<nr><sufix>`); fără număr de tronson în cod: `<cod tronson> S<nr>` |
| Serii țevi | sudura de teren: seriile capetelor amonte / aval (registrul bucăților); sudura din dosar: seria țevii din rândul schemei (capătul celălalt nu e în ERP) |
| Diametru / grosime | corectura CTC a execuției inițiale; altfel textul „dimensiune” al țevii legate din pachetul de lansare, neschimbat |
| Data execuției | execuția inițială CTC; altfel data din Izometrie (teren); dosarul nu are dată |
| Sudor / Poanson | sudorii confirmați în CTC pe execuția inițială (+ poansoanele lor din registru); altfel poansonul din celula schemei; numele doar dacă e confirmat |
| Procedura WPS | procedura execuției inițiale |
| VT / NDT | starea pe metodă din buletinele confirmate (`starePeSudura`, aceeași definiție ca Izometria); contradicțiile → VT gol, NDT „de verificat în arhiva NDT” |
| Remedieri | execuțiile CTC cu remediere (cu data lor), remedierea din indicativul schemei, remedierile din buletinele NDT |
| Observații / Defecte | goale (se completează de mână) |

## Ciorna pe poziție
* Fișier `CIORNA_<tip>_<tronson>.pdf` în `ctc-documente/carte-<id>/generat/<poziție>_<tip>_<unic>.pdf`, status **„încărcat”** (nu „verificat”); în checklist
  apare „📝 ciornă din ERP, nesemnată”. Nimic din document nu spune cum a fost produs; rubricile de semnătură sunt goale.
* Se scrie doar pe sursa veche „upload”, pe o poziție fără fișier sau peste propria ciornă generată. Un document încărcat de om, o poziție verificată / N/A
  sau legată de registru / buletin / probă = refuz cu motiv (se scoate întâi explicit).
* Ordinea: încărcarea fișierului nou (cale unică) → fereastra încă deschisă și pe aceeași cerere (altfel fișierul nou se scoate, nimic scris) → rândul cu
  CAS pe starea citită (status + calea fișierului + denumirea + tronsonul poziției, care aleg tipul și conținutul documentului; 0 rânduri = conflict,
  fișierul nou se scoate; tipul cerut diferit de tipul poziției = refuz înainte de încărcare) → abia apoi se scoate ciorna veche. Refuz cert = răspuns
  HTTP 4xx (fără 408), după status-ul răspunsului; rețea / 5xx / 408 / fără status = rezultat necunoscut: nimic șters, ecranul recitește cartea.
* După semnare, exemplarul scanat se încarcă peste ciornă cu „⬆ Înlocuiește” (ciorna proprie se șterge din arhivă, ca la orice înlocuire).

## Limite (fără schemă nouă)
* Contul fără citire în Izometrie (`fn_izo_citire`: owner / atribuire pe proiect) nu vede seriile și dimensiunile: rezumatul le arată „necitit”. O citire
  prin RPC CTC (DEFINER) ar cere migrare + ritualul porților Izometriei — de decis separat.
* Sudura din dosar are în ERP o singură serie (țeava rândului din schemă); a doua serie nu se deduce din vecinătatea rândurilor.

## Fișiere
`src/ctc/ctcGenerareSudura.js` (logica pură), `ctcGenerareSuduraDb.js` (citiri + ciorna), `ctcGenerareSuduraPdf.js` (HTML + PDF), `CtcGenerareSudura.jsx`
(fereastra), `CtcCarteDetaliu.jsx` (butonul + eticheta). Teste: `ctcGenerareSudura*.test.js`, `CtcGenerareSudura.test.jsx`.

---

# „PV verificare izolație” (defectoscop cu scânteie) generat din ERP, pe tronson — al treilea generator

Data: 11.12.2026 · Doar ecran + logică (`src/ctc`), fără schemă nouă, fără migrare, fără RPC nou.

## Unde și cine
Poziția din checklist pe tronson a cărei denumire e un PV (PV / PVV / proces-verbal) de verificare / control / defectoscop al **izolației**
(ex. „PV verificare izolatie (defectoscop cu scanteie)”) → **⚙ Din ERP**, cu ACELEAȘI condiții de drept ca la tabelul de sudură / buletinul VT.
Recunoașterea vine după cele două tipuri existente: o denumire care le potrivea își păstrează tipul.

## Sursa (doar citire)
Țevile din pachetele de lansare ale tronsonului: `executie_pachete_lansare` (proiectul + tronsonul cărții) → `executie_tevi`
(`tip_rand`, `dimensiune`, `lungime_m`, `poz_in_pachet`), aceleași tabele și drepturi ca banda tronsonului din Izometrie; paginat keyset (L23).
Ordinea: pachetele după `km_start_m` (fără km la urmă), apoi poziția în pachet.

## Regulile (toate în `CONFIG_IZOLATIE`, `src/ctc/ctcGenerareIzolatie.js`)
1. Țeava se grupează pe grosime (din `dimensiune`: „610X7.1”, „610X7,1”, „610 X 10”, „610.00X8.00 15 grade”). Țeava **de linie** = grosimea cu lungimea
   totală cea mai mare (la egalitate, cea mai subțire).
2. Țeava de linie: PV-uri de câte `pasLungimeM` (500 m) pe lungimea cumulată a TOT tronsonului (peste pachete), ultimul cu restul EXACT.
   Sumele se fac în milimetri întregi; pe PV metrii întregi apar fără zecimale („500m”), restul cu 2 zecimale („413,05m”), iar un rest cu milimetri
   care nu încap în 2 zecimale apare cu 3 și e semnalat în rezumat (fără rotunjire).
3. Altă grosime de țeavă: PV-uri separate pe grosime, tot la câte `pasLungimeM`, restul exact (regula CTC 12.12.2026; `imparteToateGrosimile: false` = un PV cu lungimea totală).
4. Curbele (orice grosime): un PV pe tronson cu `<suduriPeCurba × nr. curbe> buc`; grosimile curbelor, crescător („610 x 8 / 10mm”).
5. Ordinea în PDF: linia, celelalte grosimi (crescător), curbele. Fără nicio țeavă / curbă = nimic de generat.
6. Dn din diametrul exterior după tabelul standard (`dnDupaDiametru`, 610 → Dn600); diametru necunoscut / mai multe diametre = rubrică goală + avertisment.
7. Aparatul: lista cu perioadele de valabilitate (`aparate`); ales după „Data lansării (prima / ultima)” completată de om (opțional, nu se tipărește).
   Fără dată = primul aparat + avertisment; ziua de graniță = primul aparat (cel vechi); date pe aparate diferite = aparatul primei date + avertisment;
   dată în afara tuturor perioadelor = rubrică goală + avertisment.
8. Rânduri fără lungime / cu dimensiune necitibilă / nici țeavă nici curbă, pachete „draft”: numărate în rezumat, nu ascunse (L12).

## Documentul
Un PDF A4 portret, un PV pe pagină, după modelul CTC: antetul formularului (cod `codFormular`, obiectivul din carte), titlul, „LA ȚEAVA Dn… -TRONSON n”,
parametrii (dimensiuni, lungime / bucăți, tip izolație, uniformitate, aspect, aparat + serie, tensiunea, normele), concluzia, rubricile ȘEF ȘANTIER /
CONTROLOR **goale**. Fără dată. Ciorna se pune pe poziție exact ca la celelalte două (`ataseazaCiorna`, fișier `CIORNA_PV_verificare_izolatie_<tronson>.pdf`).

## Fișiere
`ctcGenerareIzolatie.js` (logica pură + configurarea), `ctcGenerareIzolatieDb.js` (citirea țevilor), `ctcGenerareIzolatiePdf.js` (HTML + PDF),
`CtcGenerareIzolatie.jsx` (fereastra), `CtcCarteDetaliu.jsx` (alegerea ferestrei după tip). Teste: `ctcGenerareIzolatie.test.js`,
`ctcGenerareIzolatieDb.test.js`, `CtcGenerareIzolatie.test.jsx`.

---

# „PV verificare protecție mecanică” generat din ERP — al patrulea generator

Data: 12.12.2026 · Doar ecran + logică (`src/ctc`), fără schemă, fără migrare, fără RPC. Regulile: inginerul CTC, 12.12.2026.

* **Poziția:** „PV verificare protecție mecanică” pe tronson (PV, nu PVLA-ul de protecție) → **⚙ Din ERP**, cu aceleași condiții de drept și aceleași reguli de ciornă.
* **Un PV pe fiecare traversare cu tub** (protecția mecanică s-a aplicat doar în tuburile de protecție). Traversările se introduc în fereastră, pe rânduri:
  denumire, km început / sfârșit tub (`12+345`, `12+345,5` sau `12345`), mod (foraj / șanț deschis). ERP nu le are; nu se salvează nicăieri în afara ciornei.
* **Sudurile din tub:** rândurile din pachetele de lansare ale tronsonului cu km-ul în [început, sfârșit] (km scris de mână, altfel cel calculat), în ordinea km;
  pe PV: „N buc suduri <prima> - <ultima>” (cod scurt, ex. `S12`). Fără sudură în interval = avertisment și niciun PV pentru acea traversare.
* **Validare:** sfârșit înaintea începutului / mod lipsă / denumire lipsă = eroare (butonul oprit); traversare în afara tronsonului sau suprapusă = avertisment.
* **Texte** în `CONFIG_PROTECTIE` (`src/ctc/ctcGenerareProtectie.js`): tipul protecției, F.BUNĂ / CORESPUNDE, 35 kV, normele, concluzia după mod (foraj → gaura
  forată; șanț deschis → tuburile montate); aparatul ca la izolație (după data lansării, netipărită); numele șefului de șantier / controlorului din fereastră.
* **Macheta:** cea comună cu PV-ul de izolație (`paginaDinTexte` în `ctcGenerareIzolatiePdf.js`), titlul „PROCES VERBAL DE VERIFICARE A PROTECȚIEI MECANICE”,
  „LA ȚEAVA Dn… - <traversarea> - TRONSON n”; fără dată.
* **Fișiere:** `ctcGenerareProtectie.js`, `ctcGenerareProtectiePdf.js`, `CtcGenerareProtectie.jsx`; teste `ctcGenerareProtectie.test.js`, `CtcGenerareProtectie.test.jsx`.

---

# „PVRC materiale” generat din ERP — pe LOT, câte unul pe material

Data: 12.12.2026 · Doar ecran + logică (`src/ctc`), fără schemă / migrare / RPC. Regulile: inginerul CTC, 12.12.2026 (un PVRC pe tot lotul pentru
fiecare material; fără mastic și bicomponent; pe PV se trece data recepției).

* **Poziția (varianta A1, decisă cu sesiunea cărții):** o poziție GENERALĂ separată, adăugată de om în carte (cu aprobarea CTC), a cărei denumire începe cu
  „PVRC materiale” (ex. „PVRC materiale — Curbe”). Materialul = cuvintele de după liniuță. Pozițiile „<material> — PVRC + certificate” țin certificatele puse
  de om (o poziție are UN singur fișier) și NU primesc buton: generatorul nu le atinge. Generatorul nu creează poziții.
* **Cantitățile** (`src/ctc/ctcGenerarePvrc.js`, textele în `CONFIG_PVRC`): țeava = o linie pe (diametru, grosime) cu lungimea totală exactă din pachetele
  ÎNTREGULUI proiect; curbele = o linie pe (diametru, grosime) cu bucățile pe unghi (din textul dimensiunii, „15 grade”; necitit = „unghi necitit = n buc” +
  avertisment); tuburile = lungimea scrisă în fereastră sau suma traversărilor cu tub din registrul subtraversărilor; electrozii = linia fixă + WPQR-urile
  active din registrul procedurilor; manșoanele / izolația / robinetele = linia și cantitatea din fereastră.
* **Fereastra:** data recepției (lipsă = puncte), nr. proiectului, documentele citate (câte unul pe rând), numele semnatarilor (ca la izolație); rezumatul arată
  liniile, sursa (pachete / tronsoane / rânduri) și avertismentele. O pagină A4; ciorna prin `ataseazaCiorna` (CAS cu `tronson IS NULL` pe pozițiile generale).
* **Fișiere:** `ctcGenerarePvrc.js`, `ctcGenerarePvrcPdf.js`, `CtcGenerarePvrc.jsx`, citirea `citesteLotPvrc` în `ctcGenerareIzolatieDb.js`; teste
  `ctcGenerarePvrc.test.js`, `CtcGenerarePvrc.test.jsx`.

# „Tabel sudori autorizați” generat din ERP — poziție GENERALĂ (pe lot)

Data: 13.12.2026 · Doar ecran + logică (`src/ctc`), fără schemă / migrare / RPC nou. Decizia owner-ului: rândul A70 din registrul de aprobări,
varianta A (tabelul se face în ERP, din datele ERP, după modelul inginerului CTC, fără semnături).

* **Unde:** poziția generală (fără tronson) „Tabel sudori autorizați” (potrivire pe denumire, cu / fără diacritice). Butonul „⚙ Din ERP”, același drept
  (`dreptGenerare`) și aceleași reguli de ciornă ca la celelalte generatoare (`decizieCiorna`, `ataseazaCiorna`: un PDF pe poziție, „încărcat”, nesemnat).
* **Sursa (o singură citire, existentă):** `fn_ctc_sudori_persoane()` — pe persoană (angajat sau extern): numele din ERP, firma (la externi), autorizațiile de
  sudor din HR (fără cele șterse; cu „înlocuită”) și poansoanele din registrul CTC. Plafonul serverului atins = eroare, nu listă tăiată.
* **Rândurile** (`src/ctc/ctcTabelSudori.js`): câte unul pentru fiecare poanson ACTIV, cu persoana lui. Ordinea: angajații, apoi externii grupați pe firmă;
  în grup, după nume. Autorizația = numerele celor neînlocuite, „; ” între ele, ordonate după procedeu, cu procedeul în paranteză (din domeniul CTC, altfel din
  HR). Implicit: cele valabile la data de azi (Europe/Bucharest); omul le poate alege pe fiecare rând și poate debifa rânduri (numerotarea se reface).
  Sudor fără autorizație: „-”.
* **Avertismente:** sudori fără autorizație; autorizații expirate alese totuși; poansoane cu perioada închisă; același cod de poanson la persoane diferite.
* **Documentul** (`ctcTabelSudoriPdf.js`): A4 portret, antetul firmei + OBIECTIVUL din carte, „TABEL CU SUDORII AUTORIZAȚI”, tabelul cu 4 coloane; peste
  `randuriPrimaPagina` rânduri continuă pe pagina următoare cu capul de tabel repetat; pe ultima pagină, la stânga, „RTS” + numele din fereastră (opțional).
* **Siguranța datelor:** înaintea atașării datele se recitesc; altă amprentă = nu se atașează nimic, rezumatul se reface.
* **Fișiere:** `ctcTabelSudori.js`, `ctcTabelSudoriPdf.js`, `CtcGenerareTabelSudori.jsx`; teste `ctcTabelSudori.test.js`, `ctcTabelSudoriPdf.test.js`,
  `CtcGenerareTabelSudori.test.jsx`.
