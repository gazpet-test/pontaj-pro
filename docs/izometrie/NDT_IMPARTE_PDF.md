# Buletine NDT: PDF cu mai multe buletine, împărțit la încărcare + garda „metodă ↔ număr” (02.12.2026)

Cererea lui Răzvan (02.12.2026): pe Lot 2 buletinele PA-UT și PM vin în **același PDF**; colegii le-au împărțit de mână, au încărcat de
două ori, iar numerele s-au inversat între PM și PA-UT. Corectura datelor existente o face chat-ul separat; aici e doar codul.

## Ce face

1. **Ecranul „Încarcă buletin”** (`src/IzoBuletineNdt.jsx`, logica în `src/izoNdtImparteLogica.js`):
   * alegi PDF-ul; „🔍 Citește antetul” (sau direct „Încarcă”) urcă PDF-ul în `izo-ndt/<proiect>/<tronson>/<uuid>.pdf` și cere funcției
     edge antetele;
   * **un buletin** → formularul obișnuit (precompletat la „Citește antetul”), cu garda;
   * **mai multe buletine** (găsite de funcție sau bifa „PDF cu mai multe buletine”) → câte o fișă pe buletin: paginile, antetul citit,
     previzualizarea PDF-ului părții, metoda / numărul / data precompletate; omul verifică, corectează și înregistrează fiecare parte
     (`fn_sud_buletin_incarca` cu calea și amprenta părții, numele „<fișier> - pag a-b.pdf”);
   * granițele greșite se corectează de mână („1-3, 4-6”), cu aceeași cerere (citirea antetelor nu se plătește din nou).
2. **Funcția edge `izo-ndt-citeste`, modul `imparte`** (`supabase/functions/izo-ndt-citeste/imparte.ts`, rutat din `ruta.ts`; citirea
   buletinului de până acum e neschimbată):
   * dreptul buletinelor (`fn_sud_drept_buletine`, cu rezerva `fn_sud_drept 'scriere'`), cu JWT-ul apelantului;
   * PDF-ul sursei cu JWT-ul apelantului (RLS Storage); amprenta trebuie să fie cea calculată de ecran;
   * antetele din **stratul de text** (gratuit, `pdfText.ts` cu pdf-lib — fără librărie nouă): „Annex no. N to Report no. X / ZZ.LL.AAAA
     (page a/b)” pe anexe, „Phased Array” / „Magnetic particle” pe rapoarte (aceleași reguli ca `scripts/ctc/ndt_import/extrage.py`);
   * dacă textul nu ajunge (scanări): **citire AI ieftină doar a antetelor** (Haiku 5.5, fără gândire), cu plafonul existent `izo_ndt_citire`;
   * granițele (`antet.ts`): grupurile de anexe cu același număr + dată = un buletin, începutul = paginile de raport dinaintea lor;
     toate paginile acoperite, o singură dată; dezacordurile (metode diferite, număr diferit pe raport / anexă, anexă incompletă) se
     semnalează ca „de verificat”, nu se rezolvă;
   * câte un PDF pe buletin, cu paginile **copiate** (pdf-lib `copyPages`, fără re-scanare, fără metadate noi → aceleași pagini = aceeași
     amprentă), urcat cu JWT-ul apelantului în `izo-ndt/<proiect>/<tronson>/<uuid>.pdf`; un singur buletin pe tot PDF-ul = propunerea e
     chiar sursa (nicio copie);
   * întoarce propunerile `[{ fisier_path, sha256, pagini, metoda_citita, numar_citit, data_citita, incredere, motive }]`. **Nu
     înregistrează buletine.** Erorile de business = JSON + return (fără throw).
3. **Garda** (la orice încărcare, și la PDF-ul simplu): metoda aleasă ≠ metoda citită sau numărul introdus ≠ numărul citit (fără spații,
   fără zerourile din față) → **blocaj** cu explicația („În antet e PM 331, ai scris PA-UT 331.”); deblocarea doar de MP / owner
   (`fn_sud_drept 'scriere'`), cu bifă + motiv. Antet necitit / citit parțial / data diferită → **avertisment** (se încarcă după bifa „am
   verificat singur pe PDF”). Funcția edge nepublicată (404) → încărcarea de până acum, fără gardă. Urma gărzii (citit, introdus, nivel,
   bifa / motivul deblocării, paginile părții și amprenta sursei) se păstrează în `sud_buletine.citiri` (parametrul `p_citiri`, format
   `gazpet-ndt-garda-antet` v1), fără migrare.

## Idempotența în tabel: `sud_impartiri` (migrarea 20270128a, runda 2 — varianta A, decizia lui Răzvan)

Review r1 (Jakarinos, NO-GO, 4 × P1): obiectele cerere / rezultat din Storage puteau fi șterse ca orfani după 2 ore (a doua plată cu aceeași
cheie), rezultatul nesalvat era raportat ca succes 200 (iar reluarea rămânea blocată „în curs”), ecranul ștergea cheia la „arhiva nu a
răspuns” chiar după o cerere plătită, iar garda accepta un număr contrazis de raport. Acum:

* **tabelul `sud_impartiri`** (prefix `sud_`, fără FK / ALTER pe `executie_*` / `izo_*`): un rând pe cererea plătită, cheia (UUID-ul
  ecranului) UNIQUE; legătura cererii = proiectul / tronsonul (din cale), fișierul + amprenta SHA-256, numărul de pagini, modelul; stările
  `rezervat` → `gata` (rezultatul = citirea paginilor, validată) | `esuat` (cod + cost). Clienții au doar SELECT (RLS:
  `fn_sud_drept_buletine`); scrierile doar prin RPC-uri DEFINER cu `auth.uid()`:
  * `fn_sud_impartire_rezerva(cheie, cale, amprentă, pagini, model)` — ÎNAINTEA plafonului și a apelului AI; cheia existentă = aceeași
    cerere: `gata` (rezultatul salvat, fără AI și fără plafon), `in_curs` (rezervată, < 5 min), `necunoscut` (rezervată, > 5 min: costul
    rămâne necunoscut, nu se reia orbește), `esuat` (cu costul; „nimic consumat” doar la 0 cunoscut); altă legătură pe aceeași cheie = 22023
    `cheie_alta_cerere`; altă cerere rezervată pe aceeași sursă = 55006; cel mult **3 cereri care costă pe sursă** = 54000. Lock consultativ
    pe sursă (proiect + amprentă) înaintea rândului (L01 / L06);
  * `fn_sud_impartire_salveaza(cheie, rezultat, cost, cost_cunoscut, eroare)` — închide cererea proprie: `gata` (rezultatul trece
    `fn_sud_impartire_valida`, paritate cu `valideazaRezultatImpartire` din edge pe `supabase/tests/20270128a_impartiri_cazuri.json`) sau
    `esuat`; repetarea identică = același id; altă închidere = 55000;
* **rezultatul plătit nesalvat NU e 200**: funcția răspunde 503 `rezultat_nesalvat` cu datele salvării (`reluare`: cheie, rezultat, cost);
  ecranul arată „⚠ Rezultat nesalvat” cu **„Reia salvarea”** (RPC-ul, aceeași cheie), apoi cere din nou împărțirea cu aceeași cheie → `gata`,
  fără plată nouă; „Încarcă” nu pleacă până atunci;
* **salvarea restantă nu se pierde (runda 3, review r2 P1)**: datele reluării stau SEPARAT de rezultatul afișat (un răspuns ulterior, ex.
  „în curs”, nu le mai poate înlocui) și în browser (localStorage, o intrare pe cheia cererii, prefix `izoNdtImpartire:`, scrisă și recitită;
  scrisă înaintea verificării tokenului, deci și cu panoul închis cât răspunsul era în drum). Cât există, **nicio cerere nouă** pe acel PDF:
  „Citește din nou antetul” / „Împarte PDF-ul” / granițele de mână sunt dezactivate, iar garda din cod (`citesteAntet`) refuză oricum,
  „Încarcă” la fel, „Pornește o împărțire nouă” nu apare. Redeschis panoul și ales același PDF (proiect + tronson + amprentă), salvarea
  restantă revine cu cheia și fișierul urcat ale ei. Iese DOAR la un rezultat dovedit al reluării: salvată (id) sau refuz cert al RPC-ului
  (55000 deja încheiată altfel / 22023 inexistentă sau altă formă); **42501**, rețeaua, 5xx = necunoscut → rămâne (ca la `sud_citiri`). Sau
  când omul alege „Renunță la el” (confirmare; o împărțire nouă se plătește din nou). Dacă browserul n-o poate păstra: avertisment, iar
  închiderea panoului / alt fișier cer confirmare;
* **registrul din browser recitit înaintea fiecărei cereri (runda 4, review r3 P1)**: garda (`gardaCerere`) recitește intrările
  `izoNdtImpartire:` chiar înaintea fiecărei cereri (și încă o dată după urcare), nu doar la alegerea fișierului; o restanță apărută între
  timp (răspunsul întârziat al unui panou închis, alt tab) e preluată cu cheia și fișierul ei, iar cererea nu pleacă. Scrierea restanței se
  anunță în același tab (evenimentul `izoNdtImpartire:schimbat`), iar alte taburi se aud prin evenimentul `storage`: butoanele se
  dezactivează imediat. **Registrul necitibil = blocaj (L18)**, nu avertisment: o cheie NOUĂ nu pleacă până nu reușește „Reîncearcă
  citirea” sau omul confirmă explicit „Știu că pot plăti din nou” (doar pentru PDF-ul ales, nu se moștenește la redeschidere); reluarea pe
  cheia deja trimisă rămâne permisă (nu poate plăti a doua oară);
* **garda părintelui (runda 4, review r3 P1)**: panoul de încărcare îi dă ecranului „Buletine NDT” funcția lui de risc; schimbarea
  tronsonului, alt panou, „Deschide buletinul”, alt tab din Izometrie și închiderea paginii cer confirmare cât există o salvare restantă
  NEpăstrată în browser sau o cerere plătită în drum al cărei răspuns browserul nu l-ar putea păstra (la închiderea paginii: orice cerere
  în drum);
* **cheia cererii păstrată în browser ÎNAINTEA trimiterii (runda 5, review r4 P1; runda 6, review r5 P1-1)**: înaintea fiecărei
  trimiteri, ecranul scrie (și recitește) intrarea `trimisa` (prefix `izoNdtImpCerere:`, o intrare pe cheie, `v: 2`): cheia + sursa
  (proiect, tronson, amprentă, calea urcată) + corpul cererii (`ai`, granițe) + `creat_la` / `trimis_la`. **Nescrisă sau nerecitită
  (stocare plină / blocată) = o cerere cu AI NU pleacă** fără confirmarea explicită „Știu că pot plăti din nou” (refuz = nimic trimis,
  mesaj). Cu confirmarea, cheia trăiește doar în memorie, iar închiderea panoului / alt tronson / alt tab / închiderea paginii întreabă
  (și după răspuns, nu doar cât e în drum). Granițele de mână fără AI nu pot costa: pleacă fără confirmare;
* **reconcilierea GRATUITĂ din `sud_impartiri` (runda 6, review r5 P1-4)**: principiul — ecranul **nu mai repetă niciodată singur o
  cerere care poate costa**. La alegerea aceluiași PDF (și la «Verifică din nou») starea cheilor păstrate se citește din `sud_impartiri`
  (SELECT prin RLS `fn_sud_drept_buletine`, coloanele `COLOANE_IMPARTIRI`, fără `rezultat`), fără funcția edge, fără cost:
  * `gata` → rezultatul se preia pe **aceeași cheie** (funcția edge răspunde `gata` din tabel, fără apel AI și fără plafon) — singurul
    apel făcut singur, și doar după ce rândul a fost citit `gata`. **Runda 7 (review r6 P1-1)**: apelul automat poartă ca parametru cheia
    (și fișierul) citite `gata` în acea verificare, nu cheia curentă a panoului; gărzile pot înlocui cheia panoului (alt tab a scos-o din
    registru după înregistrare), deci după fiecare gardă, după o recitire GRATUITĂ a rândului chiar înaintea trimiterii (tot `gata`, aceeași
    cheie, aceeași sursă) și încă o dată imediat înaintea apelului se compară cu cheia verificată — orice diferență = abandon, nimic trimis,
    nimic urcat, mesaj și «Verifică din nou»;
  * `rezervat` mai nou de 10 minute → „încă în lucru, așteaptă”: nicio cerere (butoanele dezactivate, garda din cod refuză și „Încarcă”),
    doar «Verifică din nou»; `rezervat` mai vechi (cost necunoscut) → mesaj, nimic automat;
  * **rând absent** → nimic automat: omul apasă explicit «Trimite din nou aceeași cerere» (aceeași cheie: dacă prima n-a ajuns, se plătește
    o singură dată) sau «Verifică din nou» (gratuit);
  * `esuat` → mesajul cu codul; o împărțire nouă e permisă (explicit);
  * citirea picată (rețea, RLS, rând al altei cereri / altă formă) = necunoscut = blocaj pentru o cheie nouă (L05 / L18), nu „absent”.
  Intrările fără AI și fără rând ies la alegere (pe ele nu se putea plăti nimic);
* **registru local necunoscut (runda 7, review r6 P1-2; L12 / L18)**: o intrare cu prefixul registrelor împărțirii (`izoNdtImpCerere:`,
  `izoNdtImpartire:`) care nu trece validarea formei curente (formă veche `v: 1`, JSON stricat, cheie ≠ nume) nu se mai sare tăcut: forma
  ei nu spune a cărui PDF e, nici dacă pe ea s-a plătit, deci blochează orice cheie NOUĂ (butoane + garda din cod + „Pornește o împărțire
  nouă”, nimic șters) cu mesajul „Registru local necunoscut”, până când omul apasă „Renunță la ele” (confirmare: „se plătește din nou”;
  intrările ies din browser, cele care nu se pot șterge rămân acceptate în panou). Reluarea pe o cheie existentă nu e blocată (aceeași
  cheie nu plătește de două ori). Intrările `v: 1` veneau doar din runda 5, nelivrată (PR draft), deci nu există la utilizatori;
* **starea explicită a cheii: `alocata` / `trimisa` (runda 8, review r7 P1)**: „reluare” înseamnă DOAR o cheie `trimisa` — cel puțin o
  cerere a plecat cu ea, sau e preluată din registrul browserului / dintr-o salvare restantă. O cheie nouă se generează `alocata` și stă
  doar în pasul de trimitere, nu în panou; devine `trimisa` și intră în panou abia în momentul în care cererea pleacă. Dacă nu pleacă
  (omul refuză „Știu că pot plăti din nou”, orice gardă oprește), cheia se aruncă: nu a costat nimic, iar intrarea ei din browser (scrisă
  poate fără să se fi putut reciti) se șterge, ca să nu reapară ca „cerere trimisă”. Toate gărzile care lasă reluarea să treacă de un
  blocaj (registru necitibil, registru local necunoscut, butoanele, preluarea automată `gata`, cheile de verificat la „împărțire nouă”)
  întreabă starea `trimisa`, nu simpla existență a unei chei;
* **când iese intrarea (runda 6, review r5 P1-2)**: DOAR (a) după ce buletinele rezultate s-au înregistrat (`fn_sud_buletin_incarca`
  reușit pe formular, sau pe TOATE fișele la mai multe buletine; și la recitirea după amprentă care găsește buletinul) sau omul renunță
  explicit; (b) când serverul arată cert că pe cheie nu s-a consumat nimic: un răspuns „nimic consumat” (`cheiaDupaRaspuns` = null) e
  urmat de citirea rândului — `esuat` iese, rând absent iese doar la PRIMA trimitere a cheii (altfel o trimitere anterioară poate fi încă în
  drum), citirea picată = rămâne. Rezultatul `ok` afișat NU mai scoate intrarea; nici fișierul expirat la înregistrare (rezultatul rămâne
  legat de cheie, iar ieșirea e prin „Pornește o împărțire nouă”);
* **„Pornește o împărțire nouă” (runda 6, review r5 P1-3)**: citește întâi starea cheilor vechi ale PDF-ului. `esuat` și absent CERT
  (ultima trimitere mai veche de 5 minute și nimic în drum în acest tab, sau cheie fără AI) ies; `gata` neînregistrat și `rezervat` vechi
  (cost necunoscut) ies DOAR cu renunțarea explicită a omului (confirmare: „se plătește din nou”); `rezervat` proaspăt, absent cu
  trimitere recentă sau citirea picată → „Împărțirea anterioară e încă în lucru”: nimic șters, nimic trimis. Abia apoi cheie nouă și o
  copie nouă a fișierului. Pragurile (`PRAG_IN_DRUM_MS` 5 min: funcția edge se oprește la ~150 s, rezervarea e primul ei apel cu efect;
  `PRAG_IN_LUCRU_MS` 10 min: serverul zice „necunoscută” după 5, plus marjă pentru diferența de ceas) sunt în `izoNdtImparteLogica.js`;
* **cheia în ecran** (`cheiaDupaRaspuns`): rămâne după orice posibilă plată (rețea, 5xx, termen, în curs, necunoscută, eșuată cu cost,
  nesalvat, succes); după un răspuns „nimic consumat” devine cheie nouă doar dacă verificarea de mai sus a scos intrarea. O cerere nouă
  după „necunoscută” / „eșuată” / „în curs” o pornește omul, explicit („Pornește o împărțire nouă”, cu regulile de mai sus);
* părțile au căi derivate din (cerere, amprenta sursei, pagini): reluarea găsește partea existentă și îi verifică amprenta; o parte ștearsă
  ca orfan se reface din rezultatul salvat, **fără plată**; granițele date de om pe aceeași cheie refolosesc citirea salvată;
* granițele omului se verifică pe numărul de pagini ÎNAINTEA oricărui cost (o formă greșită nu consumă o citire plătită);
* împărțirea din **stratul de text** (gratuită) nu atinge tabelul și merge și fără migrare.

## Garda „număr de raport ↔ număr de anexă” (r1 P1)

Pagina de raport poartă și ea numărul („Report no. 331”, „TESTING REPORT nr. 331”, „Raport … nr. 331”): `numarRaport` îl citește din
text (o singură valoare distinctă; două = `numar_raport_ambiguu`), citirea AI îl dă pe raport. Comparat cu numărul anexei:

* diferit → motivul `numar_raport_diferit_de_anexa`, **încredere `scazuta`**, iar garda ecranului **blochează** înregistrarea (deblocare
  doar MP / owner, cu motiv), chiar dacă omul scrie exact antetul citit (ex. raport PM 331 + anexă 332 → „PDF-ul se contrazice …”);
* necitit → motivul explicit `numar_raport_necitit` (neverificat): textul nu mai „ajunge” → citirea AI a antetelor; fără AI, propunerea
  rămâne cu motivul, iar garda dă avertisment („verifică pe PDF că raportul și anexa au același număr”);
* aceeași regulă de blocaj pentru numerele / metodele contradictorii între paginile aceluiași buletin (`MOTIVE_BLOCANTE`, o singură listă,
  paritate edge ↔ ecran în `cazuri_antet.json`). Niciodată „text, fără motive” pe o contradicție.

## Ordinea de livrare (ca la #1222)

1. **funcția edge `izo-ndt-citeste` nouă** (deploy de chat, cu „da”-ul lui Răzvan): fără migrare, modul `imparte` dă 503
   `actualizare_in_curs` la PRIMUL apel cu efect (rezervarea cererii) — nimic rezervat, niciun apel AI (fail-closed, fără cost); împărțirea
   din text merge; citirea buletinelor de până acum e neschimbată;
2. **migrarea 20270128a** (runnerul, plafonul extins 15000 ms în fereastra de noapte, amprenta globală L15 v2 + manifestul generat pe
   clonă); dry-run-ul `supabase/tests/20270128a_izometrie_ndt_impartiri_dryrun.sql` pe clonă (cu și fără 20270125a); revenirea
   `supabase/revenire/20270128a_izometrie_ndt_impartiri_ROLLBACK.sql` (refuză cu rânduri în tabel);
3. **merge-ul ecranului** (același PR; ecranul vechi nu are modul `imparte`, deci ordinea 1 → 2 → 3 nu lasă o fereastră cu plată fără
   idempotență).

## Fișierele orfane

Rămân neînregistrate în `izo-ndt`: sursa unui PDF împărțit și părțile respinse de om. Politica existentă `sud_ndt_sterge_orfan`
(20270114a) permite ștergerea lor doar după 2 ore, doar de cel care le-a urcat și doar cât nu sunt într-un buletin; `fn_sud_buletin_incarca`
primește un fișier doar în prima oră de la urcare. Ștergerea lor NU mai atinge idempotența (cererea stă în `sud_impartiri`; o parte ștearsă
se reface din rezultatul salvat, fără plată). **În depozit nu am găsit un job care să șteargă orfanii automat** — de confirmat de chat.

## Fișa de securitate (CLAUDE.md pct. 7)

* **(a) conținut extern:** PDF-ul scanat al laboratorului — text extras și imaginea trimisă la AI. Tratat ca DATE: promptul o spune,
  ieșirea AI e validată strict (chei, tipuri, lungimi, toate paginile exact o dată, în ordine), valorile doar propun și verifică.
* **(b) ce scrie:** obiecte noi în `izo-ndt` (părțile), cererea din `sud_impartiri` (doar prin `fn_sud_impartire_rezerva` /
  `_salveaza`), registrul de cost `ai_plafon_*`. Nu scrie buletine, nu trimite nimic, nu atinge bani reali sau drepturi.
* **(c) identitate:** JWT-ul apelantului pentru drept, Storage și `sud_impartiri` (RLS / DEFINER cu `auth.uid()`); `service_role` DOAR
  pentru `fn_ai_plafon_rezerva` / `_deconteaza` și citirea plafonului (au EXECUTE doar pentru `service_role`).
* **(d) cine o pornește:** utilizator autentificat (cheia anon nu are utilizator → 403) cu dreptul buletinelor pe proiectul din cale
  (owner / MP / responsabil CTC), verificat în cod.
* **(e) confirmarea umană:** fiecare propunere o confirmă / corectează omul înainte de înregistrare; deblocarea gărzii doar MP / owner,
  cu motiv; cheltuiala AI plafonată lunar (`izo_ndt_citire`, același plafon ca citirea buletinelor).

## Cost AI estimat (Haiku 5.5: 0,10 / 0,50 USD pe 1M tokeni)

* PDF cu strat de text (export Word / Excel): **0** (nu se cheamă AI).
* PDF scanat tipic cu 2 buletine (PA-UT raport + anexă 1–3 pagini, PM raport + anexă 1–2 pagini ≈ 6–8 pagini): ~2.000–3.000 de tokeni pe
  pagină (imaginea + textul) → ~15.000–25.000 intrare + ~500 ieșire → **≈ 0,002–0,003 USD pe PDF** (sub un cent). Rezerva pe apel
  (costul maxim impus: 90.000 intrare + 4.000 ieșire) = **0,02 USD**, decontată la costul real.
* Limite: 20 MB, 40 de pagini, 90.000 de tokeni de intrare (măsurați gratuit înaintea apelului).

## Ce nu face / limite

* Extragerea textului citește operatorii de text ai paginii (fonturi simple Latin-1 și ToUnicode), nu Form XObject-uri / adnotări;
  atunci pagina iese „fără text” și decide AI-ul (sau omul).
* Garda e în ecran (și în urma din `citiri`), **nu în BD**: o înregistrare directă prin RPC o ocolește. Impunerea în BD cere o migrare
  (propusă mai jos).
* Un singur cititor (AI) pentru numerele din scanări: valorile sunt doar propuneri / verificări; omul confirmă pe previzualizare.

## Propuneri de migrare (necesită aprobarea lui Răzvan; numărul îl alocă chat-ul)

1. **Garda în BD (L07):** `fn_sud_buletin_incarca` primește antetul citit + motivul deblocării ca parametri separați; refuză (42501)
   metoda / numărul diferite de antet dacă apelantul nu e owner / MP sau motivul lipsește; `citiri` cu format `gazpet-ndt-garda-antet`
   validat pe server (imuabil, L08).
2. ~~Registrul cererilor de împărțire~~ — făcut în runda 2: migrarea **20270128a** (secțiunea de mai sus), NEAPLICATĂ.
3. **Curățenia orfanilor:** un job (cron) care șterge din `izo-ndt` obiectele neînregistrate mai vechi de 24 h (azi doar politica de 2 ore
   o permite, manual).
