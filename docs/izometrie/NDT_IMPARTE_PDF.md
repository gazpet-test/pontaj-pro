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
* **cheia cererii păstrată în browser ÎNAINTEA trimiterii (runda 5, review r4 P1)**: înaintea fiecărei trimiteri, ecranul scrie (și
  recitește) intrarea `trimisa` (prefix `izoNdtImpCerere:`, o intrare pe cheie): cheia + sursa (proiect, tronson, amprentă, calea urcată)
  + corpul cererii (`ai`, granițe). Panoul închis / pagina reîncărcată cât răspunsul era în drum nu mai pierd cheia: la alegerea aceluiași
  PDF intrarea se preia (cheie, fișier urcat, corp) și cererea se **repetă automat pe aceeași cheie** (`gata` = același rezultat, fără
  plată; „în curs” = se așteaptă; „necunoscută” / eșuată = decide omul). Cât intrarea există, „Citește” / „Încarcă” / granițele pleacă tot pe
  ea, nicio cheie nouă; garda dinaintea fiecărei cereri o recitește (și alte taburi se aud prin `storage`). Iese DOAR la rezultat cert
  (`decizieCerereTrimisa`): cheie dovedit nefolosită (`cheiaDupaRaspuns` = null) sau rezultatul `ok` ajuns în panoul deschis (cu AI, dacă
  vreo trimitere pe cheie a cerut AI); succesul ajuns după închiderea panoului o lasă pe loc. „Pornește o împărțire nouă” (explicit, apare
  și la o eroare care se repetă pe cheia păstrată) scoate intrările sursei și urcă o copie nouă a fișierului. Stocarea nescriibilă: cererea
  pleacă, iar închiderea panoului / alt tronson / alt tab cer confirmare cât e în drum (garda existentă). Citirea registrului picată =
  același blocaj ca la salvările restante (L18);
* **cheia în ecran** (`cheiaDupaRaspuns`): se șterge DOAR când e sigur că pe ea nu s-a plătit nimic, niciodată (refuzurile de după ce
  rezervarea a creat rândul în același apel: plafon, numărare; altă cerere pe sursă; limita; migrarea lipsă; `esuat` cu 0 cunoscut), sau la
  refuzurile de dinaintea cererii (arhiva, dreptul, fișierul, granițele) DOAR dacă cheia n-a mai fost folosită; orice posibilă plată (rețea,
  5xx, termen, în curs, necunoscută, eșuată cu cost, nesalvat, succes) o păstrează. O cerere nouă după „necunoscută” / „eșuată” / „în curs”
  o pornește omul, explicit („Pornește o împărțire nouă”, avertizat că se plătește din nou);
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
