# CTC S2b — dreptul responsabilului CTC pe buletinele NDT (decizia S0-4 / 4A, 30.11.2026; rubrica „Responsabili CTC”, 01.12.2026)

Felia S2b din `docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md` v1.3 (§1 S0-4, §4 S2b). Decizia proprietarului (varianta 4A): responsabilul CTC primește
**doar** încărcarea în masă și confirmarea buletinelor NDT (și citirea AI a buletinului, care are același drept), plus documentele cărții tehnice
unde există deja fluxuri CTC. Nu primește importul schemelor (S1), scrierile de teren, coordonatele / clasele / subcontractorul (20270116a).

**Schimbarea de design cerută de proprietar pe 01.12.2026**: „Se emite automat pe toate proiectele pentru responsabilii CTC — sunt singurii
responsabili de CTC. Aș pune o rubrică în ERP pentru CTC.” Deci dreptul NU mai vine dintr-o decizie HR `CTC_QC` pe fiecare proiect (varianta r1–r2 a
acestui PR), ci dintr-o **rubrică a responsabililor CTC ai firmei**, valabilă pe **toate** proiectele. Registrul deciziilor HR nu mai e citit deloc
(o singură sursă a dreptului, L19).

## 1. Rubrica „Responsabili CTC” — tabelul `ctc_responsabili` (NOU, migrarea 20270121a)

| coloană | ce e |
|---|---|
| `employee_id` → `employees` | angajatul (fișa); contul lui se găsește prin `profiles.employee_id` |
| `activ` | în vigoare (`true`) sau retras (`false`); **un singur rând activ pe angajat** (index unic parțial `ctc_responsabili_activ_uq`) |
| `de_la` | de când e responsabil (implicit ziua de business la adăugare; se poate pune și o dată viitoare, la cel mult un an) |
| `pana_la` | `NULL` = în vigoare; după retragere = ziua retragerii (CHECK: `activ ⇔ pana_la IS NULL ⇔ retras_* IS NULL`) |
| `motiv`, `creat_de`, `creat_la` | cine și de ce l-a adăugat (owner-ul) |
| `retras_de`, `retras_la`, `retras_motiv` | cine, când și de ce l-a retras (motivul e obligatoriu) |

Rândurile **nu se șterg**: retragerea pune `activ = false` și păstrează rândul (istoricul: cine a fost responsabil și când). Re-adăugarea aceluiași
angajat după retragere = rând nou.

**Cine scrie**: DOAR owner-ul (`profiles.is_owner`), DOAR prin două RPC-uri `SECURITY DEFINER` (identitatea din `auth.uid()`, L08):
* `fn_ctc_responsabil_adauga(angajat, de_la, motiv)` — angajat existent; `de_la` implicit azi, la cel mult un an de azi; motiv opțional ≤ 500;
  **același angajat deja activ = refuz `23505`** (`responsabil_deja_activ`; unicitatea o impune indexul: `INSERT … ON CONFLICT DO NOTHING RETURNING`, L01 / L16);
* `fn_ctc_responsabil_retrage(id, motiv)` — rândul `FOR UPDATE` înaintea verificării stării (L01); motivul obligatoriu ≤ 500; deja retras = `55000`;
  **dreptul se pierde imediat** (nu la sfârșitul zilei).

Tabelul are RLS cu o singură politică — de **citire** pentru orice cont logat (`auth.uid() IS NOT NULL`; numele vin din `employees`, pe care ecranele
le citesc deja) — și **nicio** politică de scriere: un `INSERT` / `UPDATE` / `DELETE` direct = `42501`, inclusiv pentru owner (L07). Secvența nu are
drepturi pentru clienți. Migrarea **nu adaugă pe nimeni** (rubrica pleacă goală; postcondiția o cere): adăugarea responsabililor o face owner-ul din
ecran, după „da”.

## 2. Dreptul — `fn_sud_drept_buletine(proiect)` (NOU, o singură definiție)

> `fn_sud_drept(p, 'scriere')` (owner / MP, exact ca azi) **sau** (`fn_sud_drept(p, 'citire')` **și** contul curent (`profiles.employee_id`) are un
> rând **activ** în `ctc_responsabili` cu `de_la ≤ _hr_azi()` — ziua de business Europe/Bucharest, 20261018a).

Condiția de citire înseamnă: cine confirmă buletine le poate și vedea (modulul `executie` / `ctc` + proiectul permis de 20261209a); un responsabil CTC
fără modul nu primește nimic, iar unul cu acces **restrâns** la proiecte (20261209a) primește buletinele doar pe proiectele lui. Rândul retras sau cu
`de_la` în viitor nu dă drept. SQL `STABLE SECURITY DEFINER`, `search_path = public, pg_temp`, EXECUTE doar `authenticated`; `NULL` / fără identitate =
fals, niciodată NULL. Un proiect inexistent dă adevărat **doar** celor cu drept pe orice id (owner, responsabil nerestrâns) — existența proiectului o
verifică RPC-urile de scriere, sub lock (tronsonul / buletinul trebuie să existe), neschimbat.

* **`fn_sud_drept` NU se schimbă** (`citire` / `export` / `scriere` identice; amprenta `b95f48de…` rămâne cea cerută de preflight-urile 20270117a și
  20270120a — deci ordinea față de 20270117a nu e impusă).
* Trec pe dreptul buletinelor **doar**: `fn_sud_buletin_incarca` (corpul 20270114a), `fn_sud_buletin_confirma` (corpul 20270120a),
  `fn_sud_citire_rezerva` și `fn_sud_citire_salveaza` (corpurile 20270115b) — singura schimbare în fiecare = condiția de drept + mesajul 42501
  („doar managerul de proiect sau responsabilul CTC”) — și cele două politici de **încărcare** în bucket-ul `izo-ndt` (`sud_ndt_incarcare`,
  `sud_ndt_r_ins`; `ALTER POLICY … WITH CHECK`, aceeași formă).
* Rămân la `scriere` (owner / MP): anularea buletinului, metodele obligatorii, sudurile eliminate, deblocarea exportului, exportul incomplet,
  20270116a (coordonate / clase / subcontractor), 20270117a (`fn_izo_dosar_*`), scrierile de teren E4b. Citirea rămâne `citire` (nicio politică de
  SELECT nu se schimbă). Postcondițiile migrării verifică md5-ul **neschimbat** al tuturor acestor funcții și al lui `fn_sud_drept`.
* Jurnal: buletinul păstrează `incarcat_de` / `confirmat_de` (uuid-ul contului), ca azi; calitatea (MP sau CTC) rezultă din rubrică la data respectivă
  (rândurile retrase rămân, cu `de_la` / `pana_la`). Nimic în plus pe buletine.
* Cerințe la aplicare: starea 20270114a + 20270115b + 20270116a + **20270120a**, `_hr_azi` (20261018a) neschimbată, `employees` / `profiles` fără FORCE RLS
  și cu proprietarul `postgres`, `employees.id integer` / `profiles.employee_id bigint`, politicile de încărcare cu definițiile 20270114a, niciun obiect
  `ctc_responsabili*` / `fn_ctc_responsabil_*` înainte. Plafon extins (aceeași amprentă globală L15 v2 ca 20270114a–20270120a).
* Revenire: `supabase/revenire/20270121a_…_ROLLBACK.sql` repune verbatim corpurile 20270114a / 20270120a / 20270115b și politicile, șterge funcțiile noi
  și tabelul. **Refuză dacă rubrica are rânduri** (L14: tabelul s-ar pierde cu istoricul lui; numărate după `LOCK TABLE … ACCESS EXCLUSIVE`) — golirea
  rubricii e decizie umană (DELETE ca `postgres`, după „da”), apoi revenirea. Buletinele încărcate / confirmate de un responsabil CTC **rămân** (rânduri
  valide și în modelul vechi; ciornele lui le confirmă în continuare MP-ul) — revenirea anunță numărul lor, nu refuză.

## 3. Ecranele (PR de cod, separat)

* **„🧪 Responsabili CTC”** — tab nou în modulul CTC (`src/ctc/CtcResponsabili.jsx`, logica în `src/ctc/ctcResponsabiliUtil.js`): lista activă și
  istoricul retrașilor (nume din `employees`), vizibilă tuturor celor cu acces la modulul CTC; **editabilă doar de owner** (`profiles.is_owner` în ecran,
  impus de RPC-uri în BD): „Adaugă” (alegere angajat din listă + de la + motiv) și „Retrage” (motiv obligatoriu). Stă în CTC, nu în Administrator,
  pentru ca cei din CTC să vadă cine e responsabil; Administratorul rămâne pentru drepturile de acces (`user_module_access`), pe care rubrica nu le dă.
  Erorile RPC se arată ca atare (L18): `42501` = „doar owner-ul”, `23505` = „e deja în rubrică”, `55000` = „e deja retras”, tabel / RPC lipsă
  (`42P01` / `PGRST205` / `PGRST202`) = „migrarea nu e aplicată”, rețea / 5xx = necunoscut → lista se recitește.
* „🧪 Buletine NDT” (`src/IzoBuletineNdt.jsx`): dreptul buletinelor (`fn_sud_drept_buletine`) deschide **Încarcă buletin**, **Import în masă din
  dosar** și confirmarea ciornei; nivelul `scriere` rămâne pentru anulare, metode obligatorii, suduri eliminate. Mesaj clar fără drept
  („încarcă managerul de proiect, responsabilul CTC sau owner-ul”).
* Până la aplicarea migrării, RPC-ul nou nu există (`42883` / `PGRST202`): ecranul și funcția edge `izo-ndt-citeste` cad pe nivelul `scriere`
  (comportamentul de azi), deci ordinea deploy ↔ migrare nu contează. După aplicare, `buletine ⊇ scriere`, deci rezerva nu se mai atinge; se
  poate scoate într-un PR ulterior.
* Importul schemelor (`IzoImportSuduriDosar.jsx`) rămâne pe `scriere`.

## 4. Probe

* PGlite: `scripts/pglite/test_izometrie_ndt_drept_ctc_local.mjs` (schelet `supabase/tests/20270121a_…_schelet.sql`: doar `_hr_azi` verbatim; rubrica se
  populează prin RPC-uri ca owner; matricea dreptului pe 13 conturi × 2 proiecte, nivelele vechi identice înainte / după, revenirea cu rânduri =
  refuz, mutanți).
* Dry-run pentru clonă: `supabase/tests/20270121a_…_dryrun.sql` (10 blocuri: 9 conturi sintetice, rubrica scrisă prin RPC-uri, retragerea imediată).
* Lista L15 revizuită: `supabase/tests/20270121a_….l15.obiecte.tsv` (30 „creat” — funcția nouă, 2 RPC-uri, rubrica cu tot ce ține de ea: relația,
  secvența, pk, indexul unic, tipul ×2, 11 coloane, 5 constrângeri, politica, 4 trigger-e interne ale FK-ului; 6 „schimbat” — 4 funcții + 2 politici).
