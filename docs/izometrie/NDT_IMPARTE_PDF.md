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

## Idempotența fără migrare

Nu există un tabel pentru cererile de împărțire, așa că cererea se ține în Storage, unde unicitatea (bucket, cale) e atomică:

* ecranul generează o cheie (UUID) pe intenție și o păstrează la reluare (L05); o cheie nouă doar după un refuz cert „nimic consumat”;
* înaintea apelului plătit funcția creează obiectul-cerere `<uuid(cerere,'cerere')>.pdf` (`upsert: false`); există deja = aceeași cerere
  a pornit → 409 `impartire_in_curs`, **nu se plătește a doua oară** (omul poate porni explicit o citire nouă);
* după citirea validă se salvează obiectul-rezultat `<uuid(cerere,'rezultat')>.pdf` (citirea paginilor în metadatele unui PDF minim —
  bucket-ul primește doar `application/pdf`), ÎNAINTEA urcării părților; reluarea cu aceeași cheie îl refolosește fără AI;
* părțile au căi derivate din (cerere, amprenta sursei, pagini): reluarea găsește partea existentă și îi verifică amprenta;
* aceeași cheie cu alt fișier = 409 `cheie_alta_cerere`.

## Fișierele orfane

Rămân neînregistrate în `izo-ndt`: sursa unui PDF împărțit, părțile respinse de om, obiectele cerere / rezultat (câțiva KB). Politica
existentă `sud_ndt_sterge_orfan` (20270114a) permite ștergerea lor doar după 2 ore, doar de cel care le-a urcat și doar cât nu sunt într-un
buletin; `fn_sud_buletin_incarca` primește un fișier doar în prima oră de la urcare (o parte mai veche se împarte din nou, cu o cerere nouă).
**În depozit nu am găsit un job care să șteargă orfanii automat** (ecranul spune „se curăță automat”) — de confirmat de chat.

## Fișa de securitate (CLAUDE.md pct. 7)

* **(a) conținut extern:** PDF-ul scanat al laboratorului — text extras și imaginea trimisă la AI. Tratat ca DATE: promptul o spune,
  ieșirea AI e validată strict (chei, tipuri, lungimi, toate paginile exact o dată, în ordine), valorile doar propun și verifică.
* **(b) ce scrie:** obiecte noi în `izo-ndt` (părțile, cererea / rezultatul), registrul de cost `ai_plafon_*`. Nu scrie buletine, nu
  trimite nimic, nu atinge bani reali sau drepturi.
* **(c) identitate:** JWT-ul apelantului pentru drept și Storage (RLS); `service_role` DOAR pentru `fn_ai_plafon_rezerva` /
  `_deconteaza` și citirea plafonului (au EXECUTE doar pentru `service_role`).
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
2. **Registrul cererilor de împărțire:** tabel `sud_impartiri` (cheie UUID UNIQUE, proiect, tronson, amprenta sursei, stare
   in_curs / gata / esuat, citirea paginilor, cost, creat_de = `auth.uid()`), cu `fn_sud_impartire_rezerva` / `_salveaza` (CAS, ca
   `sud_citiri` din 20270115b) — înlocuiește obiectele cerere / rezultat din Storage și dă „în curs” vs „necunoscut” după timp.
3. **Curățenia orfanilor:** un job (cron) care șterge din `izo-ndt` obiectele neînregistrate mai vechi de 24 h (azi doar politica de 2 ore
   o permite, manual).
