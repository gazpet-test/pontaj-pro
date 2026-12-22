# E3c — documente de intrare pentru armături / fitinguri pe cantitate (design, 22.12.2026)

Stare: DESIGN, înainte de cod. Fără migrare aplicată. Decizia de principiu: varianta A a owner-ului (22.12.2026),
pentru materialele asigurate de beneficiar la stațiile de robinete (exemplu: Lot 2, SR3–SR7).

## Problema
- Recepția din Magazie (`ReceptieBucatiModal`) nu poate salva material al beneficiarului pe un proiect aflat în
  Izometrie (nivel `stoc` / `montaj`): politica restrictivă `magbuc_izo_client_ins` refuză INSERT-ul direct.
- Singura cale corectă, „Documente de intrare” (E3), are doar două șabloane, `aviz_teava` și
  `lista_ambalare_curbe`. Fiecare rând e o bucată, cu serie obligatorie și cantitate 1.
- Registrul (`magazie_bucati`) acceptă deja `tip_cod = 'alt'`: perete neobligatoriu, iar `fn_izo_tip_material`
  mapează tipurile care nu sunt țeavă / curbă la `alt`. Nu există însă niciun drum de intrare pentru `alt`.

## Ce adăugăm (o singură migrare + revenire, ritualul porților)
1. Șablon nou `aviz_armaturi` pe `izo_documente_intrare.sablon`; CHECK-ul se lărgește de la 2 la 3 valori.
2. `izo_documente_intrare_randuri`, coloane noi, nule pentru șabloanele vechi:
   - `tip_material_id` — doar tipurile active, care nu sunt țeavă / curbă / produs de producție: robinet, îmbinare
     electroizolantă, teu, weldolet, flanșă, flanșă oarbă, capac bombat, prezoane, piulițe, fitinguri, consumabil;
   - `dn` (int, 6–2000); `clasa` (text, de ex. `ANSI 300` / `PN 100`, ≤ 40); `actionare` (text, ≤ 60);
   - `cantitate` > 1 permisă DOAR pe `aviz_armaturi` și DOAR fără serie (vezi D2).
   - `serie` devine opțională DOAR pe `aviz_armaturi`; pe celelalte șabloane CHECK-ul rămâne exact cum e azi.
3. `fn_izo_doc_bucata_asteptata` (singura definiție a bucății așteptate). Pe `aviz_armaturi` produce:
   - `tip_cod = 'alt'`, `tip_material_id` și `um` din tipul ales, `cantitate` = cea de pe rând;
   - perete / lungime / unghi = NULL;
   - `atribute` cu `dn`, `clasa`, `actionare`, plus ce au deja (sursa e3, document, cod, item, decizie, motiv);
   - `cod_bucata = 'AB'`, `capat_stanga` / `capat_dreapta` ca la curbe.
4. `fn_izo_doc_salveaza` / `_blocante` / `_avertismente` / `_hash`: validările pe șablon; hash-ul `e3-doc-v1`
   include coloanele noi (un document vechi își păstrează hash-ul: coloanele nule nu schimbă proiecția — de probat).
5. Unicitate: index nou `ux_magbuc_izo_alt` pe (serie_canon, tip_material_id), DOAR pentru `tip_cod = 'alt'` cu serie
   și stare <> `anulata`, ca un robinet să nu intre de două ori. Rândurile fără serie: unicitatea e cea a rândului de
   document (`ux_magbuc_izo_aviz_rand`), plus identitatea documentului (furnizor + nr + dată).
6. Ecranul `IzoDocumenteIntrare.jsx`: al treilea șablon în alegere; coloanele tip / cantitate / DN / clasă /
   acționare; seria opțională. Gestionarul, PV-ul și anularea rămân aceleași.
7. Porțile Izometrie: definițiile e3 / e3b se schimbă → PRE verde → schimbare → cele 5 ștampile → POST verde,
   plafon extins + manifest L15, ca la 20270229f / 20270303a.

## Ce NU face (în afara scopului, la cerere separată)
- Ieșirea armăturilor din depozit spre tronson (avize de ieșire, tranzit, montaj E4): rămân în depozit, `sosit` →
  `receptionat` (PV). Funcțiile de ieșire / montaj refuză deja tot ce nu e `teava` / `curba` — de probat că refuză curat.
- Recepția Gazpet (provenienta `gazpet`) rămâne în Magazie, neschimbată.
- Nu se schimbă `magazie_tipuri_material` (fără tipuri noi; șaibele / garniturile → `Consumabil`).

## Decizii (owner, 22.12.2026 ~17:4x, „a la toate”, prin coordonatoare): D1 a · D2 a · D3 a · D4 a
- D1. Seria lipsă la piese care ar trebui să aibă una (robinete, electroizolante). Varianta (a), recomandată:
  serie obligatorie pe aceste două tipuri. Varianta (b): opțională peste tot, cu avertisment.
- D2. Cantitatea. Varianta (a), recomandată: rândul fără serie = un singur rând de registru cu cantitate N (prezoane,
  piulițe, garnituri, coturi fără serie). Rândul cu serie = o bucată (cantitate 1). Varianta (b): N rânduri de câte 1.
- D3. Coturile fără serie pe bucată. Owner-ul a ales seria = șarjă + nr. curent. Merg pe `lista_ambalare_curbe`
  ca azi (curbă cu unghi 90), NU pe șablonul nou. De confirmat că nu le vrea pe `aviz_armaturi`.
- D4. Atributele (DN / clasă / acționare). Varianta (a), recomandată: coloane pe rândul documentului +
  `atribute` pe bucată, fără coloane noi pe `magazie_bucati`. Varianta (b): coloane noi și pe `magazie_bucati`.

## Proba (pe clonă) și livrarea
Ca la 20270303a:
- manifest L15 + amprenta globală;
- aplicare → cazuri (document de armături confirmat, PV, anulare + storno, refuz pe tip nepermis / cantitate > 1
  cu serie / dublură de serie) → a doua aplicare refuzată → revenire → reaplicare → revenire;
- regresia celor două șabloane vechi neatinsă (hash identic pe un document vechi);
- teste JS pentru ecran; review Jakarinos (GO), înainte de raportul către coordonatoare.

Aplicarea și merge-ul: coordonatoarea, cu „da”-ul owner-ului.
