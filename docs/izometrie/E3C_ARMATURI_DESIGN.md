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

## r2 (după Jakarinos design r1 NO-GO, 22.12.2026) — contractele care lipseau
R1. Cantitatea N (P1 confirmare). Un rând de document primit = EXACT o bucată de registru, iar `bucata.cantitate` = cantitatea
    rândului (1 la rândurile cu serie, ≥ 1 la cele fără). `fn_izo_doc_confirma` reconciliază DOUĂ mărimi, separat:
    (a) rânduri primite / neconforme = bucăți născute = mișcări, ca azi;
    (b) suma cantităților rândurilor = suma `cantitate` pe bucățile născute, verificată explicit.
    Mișcarea rămâne pe `bucata_id` (fără coloană nouă), iar faptul istoric acoperă tot lotul rândului.
    Cantitatea se dovedește din payload-ul evenimentului, unde intră câmpurile `cantitate_totala` și `randuri`.
R2. Storno = integral pe rând / document, niciodată parțial. Anularea documentului (E3b) anulează bucata întreagă,
    cu o mișcare de storno per bucată, ca azi. Nu există ieșire sau consum parțial dintr-un lot `alt` în acest PR.
R3. PV (P1). `fn_izo_doc_pv` primește harta completă șablon → tip_cod: `aviz_teava` → teava,
    `lista_ambalare_curbe` → curba, `aviz_armaturi` → alt. Răspunsul are separat `randuri_receptionate` și
    `cantitate_receptionata`, iar ecranul le afișează pe amândouă.
R4. Ieșire / tranzit / montaj (P1). Gardă EXPLICITĂ, în acest PR: `tip_cod = 'alt'` e refuzat cu un mesaj clar în
    `fn_izo_iesire_intern`, în calea cu aviz (`fn_izo_iesire_cu_aviz` / `fn_izo_aviz_iesire_intern`) și în orice RPC de
    tranzit / montaj care primește o bucată. Fiecare se testează pe clonă cu o bucată `alt` reală. Inventarul RPC-urilor
    se face din catalogul clonei (toate funcțiile care fac UPDATE pe `magazie_bucati.stare` / `locatie_tip`).
R5. Hash (P1). Proiecția `e3-doc-v1` rămâne OCTET CU OCTET aceeași pentru `aviz_teava` / `lista_ambalare_curbe`: ramură
    pe șablon, fără chei noi în obiectul vechi. `aviz_armaturi` are proiecția lui, cu cheile noi, sub prefixul
    `e3-doc-v1` (cu un câmp `sablon` care deosebește proiecțiile). Aceeași regulă la `fn_izo_doc_instantaneu` (E3b).
    Proba: hash-urile PERSISTATE ale documentelor confirmate de pe clonă (copie de producție), comparate înainte și după.
R6. Evenimentul (P1). Tip nou `intrare_aviz_armaturi`. Se schimbă: CHECK-ul tipurilor de eveniment,
    `ux_magbuc_ev_doc_intrare` (care îl include), `fn_izo_eveniment_asteptat`, `fn_izo_garda_receptie` (E3b), porțile.
    Nicio ramură `ELSE` nu mai acoperă șabloane necunoscute: orice șablon neprevăzut = excepție.
R7. Dubla recepție (P1).
    - Cu serie: cheia este `fn_izo_canon_serie(serie)` + `tip_material_id`, GLOBALĂ (toate proiectele), pe bucățile `alt`
      care nu sunt anulate. O serie care devine goală după canonizare = refuz. Validarea din `_blocante` și indexul
      `ux_magbuc_izo_alt` folosesc exact aceeași expresie. Preflight pe date: azi există 0 bucăți `alt`.
    - Fără serie: limită DECLARATĂ — baza nu poate deosebi același lot venit pe alt document. Atenuare: un avertisment
      (nu un refuz) în `_avertismente` când pe același proiect există deja un rând `alt` cu același tip + DN + clasă,
      venit de pe alt document. Gestionarul confirmă știind. (De acceptat de owner.)
R8. Corecții și carantină (P1). Pentru `alt`, în acest PR NU există corecții E3b; `fn_izo_coloane_corectabile('alt')`
    rămâne gol. Un rând greșit sau neconform se repară prin anularea documentului (rol administrativ, ca azi) și
    reintroducerea lui. Carantina (`primit_neconform`) funcționează ca la curbe: bucata intră în `carantina` și iese din
    ea doar prin PV / anulare. (De acceptat de owner.)
R9. Validare + ecran (P2). `fn_izo_doc_blocante`, pe `aviz_armaturi`:
    - tip din lista permisă; serie obligatorie la robinet / electroizolantă (D1);
    - cantitate ≥ 1; cantitate > 1 doar fără serie;
    - fără perete / lungime / unghi; DN 6–2000.
    Validările care depind de șablonul părinte se impun în BD (în garda rândului + `_blocante`), nu doar în ecran.
    Ecranul: OCR și lipirea din Excel DEZACTIVATE pe `aviz_armaturi` (buton ascuns + refuz în cod), iar totalurile
    afișează separat rânduri și cantitate. Grant-ul pe coloane pentru `izo_doc_editor` include coloanele noi.

## r3 (după Jakarinos design r2 NO-GO) — dovada cantității, carantina, PV la retry
R1'. Dovada cantității NU stă în payload-ul evenimentului (tabela nu are payload). R1 se înlocuiește cu un lanț de dovezi
    existent, fără schemă nouă de eveniment:
    (1) documentul confirmat: `hash_confirmat` (proiecția `aviz_armaturi`, R5) acoperă `nr_crt`, `tip_material_id`,
        `cantitate`, `serie`, `dn`, `clasa`, `actionare` și decizia fiecărui rând; după confirmare documentul e imuabil
        (garda E3 existentă);
    (2) legătura rând ↔ bucată: `izo_documente_intrare_randuri.bucata_id` (UNIQUE) și `magazie_bucati.aviz_intrare_id` +
        `nr_crt_aviz` (`ux_magbuc_izo_aviz_rand`);
    (3) bucata: `cantitate` = cantitatea rândului. Garda bucăților (`fn_izo_garda_bucati`) refuză ORICE schimbare de
        `cantitate`, `tip_material_id` și `atribute->dn/clasa/actionare` pe `tip_cod = 'alt'` după naștere; singura
        tranziție permisă e spre `anulata`, prin storno;
    (4) mișcarea: una per bucată, legată prin `bucata_id`, ca azi.
    Confirmarea verifică, pe rândurile `primit` + `primit_neconform` (NU pe cele refuzate):
    (a) nr. rânduri = nr. bucăți născute = nr. mișcări;
    (b) suma(rând.cantitate) = suma(bucată.cantitate), pe aceeași mulțime.
    Storno-ul (anularea E3b) verifică: toate bucățile documentului devin `anulata`, cu cantitatea neschimbată, și câte o
    mișcare de storno per bucată.
R8'. Carantina la `alt`. PV-ul procesează doar rândurile `primit` (`sosit` → `receptionat`), ca azi. Un lot
    `primit_neconform` intră în `carantina` și NU iese prin PV; singura ieșire, în acest PR, e anularea documentului
    (administrativ) + reintroducerea lui. Nu există cale de eliberare din carantină pentru `alt`.
R3'. Răspunsul PV, identic la primul apel și la retry (ramura idempotentă). Se calculează din BD, pe setul efectiv
    recepționat (rândurile `primit` ale documentului cu bucata în `receptionat`):
    - `randuri_receptionate` și `cantitate_receptionata`;
    - `bucati_receptionate` RĂMÂNE, cu aceeași valoare ca `randuri_receptionate`, pentru compatibilitate (ecranul vechi
      și consumatorii existenți).
    Test: răspuns pierdut + reapel → aceleași trei valori.
R9'. Constrângerile existente `izo_doc_rand_o_bucata` (cantitate = 1) și CHECK-ul pe `serie` NOT NULL se ÎNLOCUIESC cu
    variante condiționate de șablon, impuse prin garda rândului (care citește șablonul părintelui sub lock).
    CHECK-urile locale rămân stricte pentru tot ce nu depinde de părinte.

## r4 (după Jakarinos design r3 NO-GO) + limitele acceptate de owner
R1''. Garda bucăților `alt` — imuabile, după naștere, sunt DOAR câmpurile de identitate și cantitate:
    `cantitate`, `um`, `tip_material_id`, `serie`, `atribute->dn/clasa/actionare`, `proiect_id`, `aviz_intrare_id`,
    `nr_crt_aviz`. Tranzițiile de stare permise pentru `alt`, exhaustiv:
    (i) `sosit` → `receptionat`, doar din `fn_izo_doc_pv` (marcajul de context E3 existent, ca la țeavă / curbă);
    (ii) `sosit` / `carantina` / `receptionat` → `anulata`, doar din anularea documentului (storno E3b).
    Orice altă tranziție e refuzată, inclusiv `carantina` → orice altceva decât `anulata` și orice ieșire / tranzit / montaj (R4).
    Teste pozitive: confirmare → PV → `receptionat` pentru un rând `alt` conform. Teste negative: carantina nu iese prin PV;
    ieșirea și tranzitul refuză; câmpurile imuabile nu se pot schimba.
R3''. Răspunsul PV la retry, din setul ISTORIC: mișcările evenimentului PV (`eveniment_pv_id`), nu starea curentă a bucăților.
    - `randuri_receptionate` = numărul mișcărilor evenimentului PV;
    - `cantitate_receptionata` = suma `cantitate` pe bucățile acelor mișcări. E stabilă: la `alt` cantitatea e imuabilă
      (R1''), iar la țeavă / curbă bucata are mereu cantitatea 1;
    - `bucati_receptionate` = `randuri_receptionate` (compatibilitate).
    Egalitatea primul apel = retry e garantată DOAR pentru aceste trei valori. Restul răspunsului (`idempotent`,
    avertismentele, inclusiv `pv_fara_bucati` la primul apel vs listă goală la retry) rămâne exact contractul de azi.
    Documentul anulat: refuzul existent rămâne neschimbat.
    Teste: răspuns pierdut + reapel; reapel după o tranziție ulterioară legitimă (țeava trece mai departe pe traseu);
    PV fără rânduri conforme.

## Limite ACCEPTATE de owner (22.12.2026, „accept R7 și R8”, prin coordonatoare)
- R7: materialul fără serie — același tip + DN + clasă, venit pe alt document, dă AVERTISMENT, nu refuz. Cu serie,
  dubla recepție e refuzată global (toate proiectele).
- R8: fără corecturi pe câmp pentru `alt` în acest PR. Un rând greșit sau neconform se repară prin anularea documentului
  (administrativ) și reintroducerea lui.

## Ce NU face (în afara scopului, la cerere separată)
- Ieșirea armăturilor din depozit spre tronson (avize de ieșire, tranzit, montaj E4): rămân în depozit, `sosit` →
  `receptionat` (PV). Ieșirea / tranzitul / montajul le REFUZĂ explicit (R4), până la un PR separat.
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
