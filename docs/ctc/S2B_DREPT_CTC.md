# CTC S2b — dreptul responsabilului CTC pe buletinele NDT (decizia S0-4 / 4A, 30.11.2026)

Felia S2b din `docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md` v1.3 (§1 S0-4, §4 S2b). Decizia proprietarului (varianta 4A): responsabilul CTC al
proiectului primește **doar** încărcarea în masă și confirmarea buletinelor NDT (și citirea AI a buletinului, care are același drept), plus
documentele cărții tehnice unde există deja fluxuri CTC. Nu primește importul schemelor (S1), scrierile de teren, coordonatele / clasele /
subcontractorul (20270116a), drepturi pe alte proiecte.

## 1. Cine e „responsabilul CTC al proiectului” — legătura există deja

Registrul deciziilor HR (`20261018a`, `hr_decizii`) are tipul de decizie **`CTC_QC`** („Responsabil CTC / CQ / AQ”, nivel `proiect`, fără
`camp_efect` — spre deosebire de MP / RTE / RTS / șef de șantier, care au o coloană pe `executie_proiecte`). Ecranul Execuție → Echipă îl arată
deja ca „Echipă extinsă din decizii” (`src/ExecutieDeciziiEchipa.jsx`, `EXTINSA.CTC_QC`). Deci **nicio coloană și nicio tabelă nouă**:

> responsabilul CTC al proiectului P = contul (`profiles.employee_id`) cu o decizie `hr_decizii` de tip `CTC_QC`, `nivel = 'proiect'`,
> `proiect_id = P`, **`stare = 'semnata'`**, în vigoare în ziua de business (`data_efect ≤ _hr_azi() ≤ data_efect_pana`, capetele NULL = fără limită).

Aceeași regulă de „în vigoare” ca `v_hr_decizii_curente` și `inVigoare` din `src/hrDeciziiUtil.js` (L19), cu o singură strictețe în plus:
**doar `semnata`** (vederea și ecranul arată și deciziile `emisa`, dar o decizie nesemnată nu dă drept). Revocată / anulată / înlocuită / draft =
fără drept. Mai mulți responsabili pe același proiect (decizii semnate paralele) = toți au dreptul; `unic_activ` îl impune registrul la emitere.

Cum se „setează” un responsabil CTC: prin registrul HR (decizie de numire `CTC_QC` pe proiect, emisă și semnată), nu prin ecranul de echipă.
Pentru Lot 1: chat-ul, după „da”-ul owner-ului, verifică / emite decizia `CTC_QC` a responsabilului pe proiect; migrarea nu scrie nicio decizie.

## 2. Ce schimbă migrarea `20270121a_izometrie_ndt_drept_ctc` (PR-BD, NEAPLICATĂ)

* **`fn_sud_drept_buletine(proiect)`** — funcție NOUĂ, o singură definiție a dreptului „încarcă / confirmă buletine”:
  `fn_sud_drept(p, 'scriere')` (owner / MP, exact ca azi) **sau** (`fn_sud_drept(p, 'citire')` **și** responsabilul CTC de la §1).
  Condiția de citire înseamnă: cine confirmă buletine le poate și vedea (modulul `executie` / `ctc` + proiectul permis de `20261209a`); un
  responsabil CTC fără modul nu primește nimic. SQL `STABLE SECURITY DEFINER`, `search_path = public, pg_temp`, EXECUTE doar `authenticated`;
  `NULL` / fără identitate = fals, niciodată NULL.
* **`fn_sud_drept` NU se schimbă** (`citire` / `export` / `scriere` identice; amprenta `b95f48de…` rămâne cea cerută de preflight-urile
  20270117a și 20270120a — deci ordinea față de 20270117a nu e impusă).
* Trec pe dreptul buletinelor **doar**: `fn_sud_buletin_incarca` (corpul 20270114a), `fn_sud_buletin_confirma` (corpul 20270120a),
  `fn_sud_citire_rezerva` și `fn_sud_citire_salveaza` (corpurile 20270115b) — singura schimbare în fiecare = condiția de drept + mesajul
  42501 („doar managerul de proiect sau responsabilul CTC”) — și cele două politici de **încărcare** în bucket-ul `izo-ndt`
  (`sud_ndt_incarcare`, `sud_ndt_r_ins`; `ALTER POLICY … WITH CHECK`, aceeași formă).
* Rămân la `scriere` (owner / MP): anularea buletinului, metodele obligatorii, sudurile eliminate, deblocarea exportului, exportul incomplet,
  20270116a (coordonate / clase / subcontractor), 20270117a (`fn_izo_dosar_*`), scrierile de teren E4b. Citirea rămâne `citire` (nicio
  politică de SELECT nu se schimbă). Postcondițiile migrării verifică md5-ul **neschimbat** al tuturor acestor funcții și al lui `fn_sud_drept`.
* Jurnal: buletinul păstrează `incarcat_de` / `confirmat_de` (uuid-ul contului), ca azi; calitatea (MP sau CTC) rezultă din registrul
  deciziilor la data respectivă. Nimic în plus (decizia: fără extinderi).
* Cerințe la aplicare: starea 20270114a + 20270115b + 20270116a + **20270120a** (corpul 20270120a al confirmării, coloana `remediere`,
  normalizatorul v2), `_hr_azi` (20261018a) neschimbată, tipul `CTC_QC` în nomenclator, `hr_decizii` / `profiles` fără FORCE RLS, politicile
  de încărcare cu definițiile 20270114a. Plafon extins (aceeași amprentă globală L15 v2 ca 20270114a–20270120a).
* Revenire: `supabase/revenire/20270121a_…_ROLLBACK.sql` repune verbatim corpurile 20270114a / 20270120a / 20270115b și politicile, șterge
  funcția nouă. Buletinele încărcate / confirmate de un responsabil CTC **rămân** (rânduri valide și în modelul vechi; ciornele lui le confirmă
  în continuare MP-ul) — revenirea anunță numărul lor, nu refuză.

## 3. Ecranele (PR de cod, separat)

* „🧪 Buletine NDT” (`src/IzoBuletineNdt.jsx`): dreptul buletinelor (`fn_sud_drept_buletine`) deschide **Încarcă buletin**, **Import în masă din
  dosar** și confirmarea ciornei; nivelul `scriere` rămâne pentru anulare, metode obligatorii, suduri eliminate. Mesaj clar fără drept
  („încarcă managerul de proiect, responsabilul CTC sau owner-ul”).
* Până la aplicarea migrării, RPC-ul nou nu există (`42883` / `PGRST202`): ecranul și funcția edge `izo-ndt-citeste` cad pe nivelul `scriere`
  (comportamentul de azi), deci ordinea deploy ↔ migrare nu contează. După aplicare, `buletine ⊇ scriere`, deci rezerva nu se mai atinge; se
  poate scoate într-un PR ulterior.
* Importul schemelor (`IzoImportSuduriDosar.jsx`) rămâne pe `scriere`.

## 4. Probe

* PGlite: `scripts/pglite/test_izometrie_ndt_drept_ctc_local.mjs` (schelet `supabase/tests/20270121a_…_schelet.sql`: registrul HR redus la ce
  citește funcția, `_hr_azi` verbatim; matricea dreptului pe 13 conturi × 2 proiecte, nivelele vechi identice înainte / după, revenire, mutanți).
* Dry-run pentru clonă: `supabase/tests/20270121a_…_dryrun.sql` (8 blocuri: 11 conturi sintetice cu decizii în toate stările).
* Lista L15 revizuită: `supabase/tests/20270121a_….l15.obiecte.tsv` (1 „creat” — funcția nouă; 6 „schimbat” — 4 funcții + 2 politici).
