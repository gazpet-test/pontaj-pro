# Izometrie: avizele de ieșire scrise pe hârtie (A155, migrarea 20270229f)

Pe un lot de lucrări pot exista avize interne de ieșire din depozit pe tronson scrise **pe hârtie**, care lipsesc din ERP (lucrarea A) sau au
intrat în ERP cu alt tronson / alt număr (lucrarea B). Migrarea `20270229f_izometrie_avize_istorice` livrează **doar mașinăria generică**
pentru a le aduce în registru. Datele reale (bucăți, numere, date) nu stau în depozit: le produce un generator în afara lui, iar aplicarea pe
producție o face coordonatoarea, cu acordul owner-ului.

## Ce face și ce nu face

| | Lucrarea A (ieșiri lipsă) | Lucrarea B (corecții) |
|---|---|---|
| Bucata înainte | în depozit (`sosit` / `receptionat` / `retur`), fără etichetă de aviz | `pe_tronson`, cu eticheta de azi (`atribute.aviz_iesire.nr`) |
| Bucata după | `pe_tronson`, tronsonul de pe hârtie, `atribute.aviz_iesire = {nr, data}`, `depozit_origine_id` = depozitul de acum | alt tronson și / sau alt `nr` + `data` în etichetă; restul neschimbat |
| Evenimentul | `livrare` + mișcarea `mutat` (imaginile înainte / după) | `corectie` + mișcarea `corectat` |
| Contorul seriei | trece la numărul cel mai mare importat (numerele trebuie să fie exact contor+1 … max) | neatins (noul număr trebuie să fie deja emis: ≤ contor) |

Nu se folosește `izo_tronson_config` / `flux_montaj` (nici citit, nici scris, nici blocat; proba PGlite verifică lipsa oricărui lock pe el) și nu se creează
antete `izo_avize_iesire` (avizul de hârtie rămâne scanul de pe NAS; eticheta pe bucată are aceeași formă ca la importul soldului inițial).

## Fluxul

1. **Generatorul** (Python, în afara depozitului; port exact al `src/lib/izoAvizeIstorice.js`; paritatea lui pe cazurile comune din
   `supabase/tests/20270229f_izometrie_avize_istorice.cazuri.json` o verifică proba `scripts/probe/proba_20270303a_regula_b.sh`, pasul 0a) citește CSV-urile previzualizării și scrie:
   fișierul de încărcare `.sql` (o tranzacție: lotul, contoarele, rândurile, apoi baza recalculează sha256 și anulează încărcarea la orice
   diferență), sha256 lotului, forma canonică, rândurile respinse (B) și un raport.
2. **Încărcarea** (`psql -f`, sesiune postgres directă): staging-ul `izo_avize_istorice_*` (RLS fără politici, niciun drept API).
3. **Previzualizarea** (doar citire): `SELECT public.fn_izo_avize_istorice_previzualizare('<lot>')` → abaterile (trebuie 0), contoarele live /
   după, starea live și ținta fiecărei bucăți.
4. **Aplicarea** (cu „da”): `SELECT public.fn_izo_avize_istorice_aplica('<lot>', '<sha256>')` — tot sau nimic; reluarea cu același lot și același
   sha256 întoarce rezultatul anterior (`duplicat: true`), fără scrieri.
5. **Revenirea datelor** (doar la nevoie, cu „da”): `SELECT public.fn_izo_avize_istorice_revino('<lot>', '<sha256>', '<motiv>')` — câte un
   eveniment `storno` pe bucată, cu valorile exacte de dinainte; refuză dacă vreo bucată s-a schimbat după import. Contoarele NU coboară
   (numerele de pe hârtie rămân consumate; un aviz ERP nou nu le poate reemite).

Revenirea **codului** (`supabase/revenire/20270229f_…_ROLLBACK.sql`) refuză cât timp există loturi în staging sau evenimente
`izo_aviz_istoric` în registru.

## Garanțiile

* **Identitatea**: aplicarea / revenirea / scrierea cer `session_user = postgres` (sesiune directă); EXECUTE e retras tuturor rolurilor API.
  Scrierea bucății o face `fn_izo_avize_istorice_scrie(lot, bucată, operație)`, deținută de scriitorul registrului (`izo_registru_writer`,
  marcajul `izo.registru_tx` pus și golit în funcție), cu CAS pe imaginea completă a rândului. Scriitorul **nu primește JSON liber**: ținta o
  calculează `fn_izo_avize_istorice_tinta` din lotul verificat (sha256, starea lotului, bucata în lot, abaterile ei; la revenire efectul
  nestornat, rândul neschimbat, legăturile neschimbate), doar în contextul aplicării / revenirii: marcajul tranzacției
  `izo.avize_istorice_ctx` ȘI lock-ul exclusiv (73010, proiect) ținut de sesiune. O sesiune postgres care le falsifică pe amândouă
  ocolește oricum orice gardă (e membru SET al scriitorului) — riscul e al căii administrative, nu al API-ului.
* **Legăturile** (`fn_izo_avize_istorice_legaturi`): la aplicare se ține minte, pe fiecare bucată, amprenta rezervărilor, declarațiilor,
  bucăților declarate, capetelor de sudură, descendenților, avizelor ERP, pachetelor, rândurilor întregi din fișă (`executie_tevi`) și
  antetelor întregi ale pachetelor lor; revenirea refuză dacă s-a schimbat ceva (conservator: și o recalculare automată a pachetului)
  (o declarație / rezervare făcută după import nu lasă urmă în rândul bucății).
* **O singură definiție** (`fn_izo_avize_istorice_abateri`): previzualizarea și aplicarea folosesc aceeași funcție. Abaterile:
  la nivel de lot `lot_lipsa`, `lot_gol`, `proiect_nivel`, `proiect_site`, `rand_alt_tip`, `contoare_in_lot_b`, `contoare_serii`, `serie:<S>`,
  `contor_schimbat:<S>`, `numar_emis_erp:<S>`, `numere_neconsecutive:<S>`, `aviz_incoerent`; pe bucată `bucata_lipsa`, `proiect`, `tip`, `serie`,
  `stare`, `depozit`, `tronson`, `locatie`, `aviz`, `legata_in_fisa`, `descendenti`, `sudura`, `declaratie`, `rezervata`, `aviz_erp`,
  `tronson_nou`, `pachete`, `pachet_alt_tronson`, `pachet_aprobat` (B: un pachet care nu e ciornă, în afară de unul APROBAT de pe tronsonul-țintă al corecturii — 20270303a, decizia owner-ului 19.12.2026), `data_viitoare`, `serie_aviz`,
  `serie_depozit`, `aviz_folosit`, `depozit_invalid`, `fara_pv`, `instantaneu_incomplet`, `aviz_peste_contor`, `serie_schimbata`.
* **Lock-urile** (aceeași ordine în aplicare și revenire, toate NOWAIT / try: lotul nu așteaptă niciodată, ocupat = 55P03, nimic schimbat):
  livrarea (partajat) → porțile verzi → staging → lotul → tabelele, fiecare direct în modul final (fără upgrade ulterior care ar putea
  aștepta): registrul și seriile SHARE ROW EXCLUSIVE, evenimentele / mișcările ROW EXCLUSIVE, mulțimile citite (avizele ERP, rezervările,
  declarațiile, capetele de sudură, pachetele și rândurile lor) SHARE, tabelele referite ROW SHARE → proiectul (73010, exclusiv) →
  tronsoanele / depozitele → seriile → bucățile (la revenire și evenimentele lotului). Plasa: `lock_timeout = 1 s` pe funcții.
  `izo_tronson_config` nu e citit deloc.
* **sha256**: forma canonică e definită o singură dată (`fn_izo_avize_istorice_canonic`), reprodusă identic de generator; paritatea JS / Python /
  SQL se probează pe `supabase/tests/20270229f_izometrie_avize_istorice.cazuri.json` (date inventate, valori scrise de mână).

## Ce cere generatorul

* CSV-ul A: `aviz,data,tronson,tip,serie,id,stare,depozit,pachete,risc` (orice `risc` nevid = refuz pe tot lotul).
* CSV-ul B: `serie,tip,id,aviz_hartie,data_hartie,tronson_hartie,aviz_erp,tronson_erp,schimba,pachete` (`schimba` se verifică față de valori).
* Configurarea: proiectul, harta tronsoanelor (eticheta → id), seriile → depozitul, contoarele așteptate (A), ziua de azi (București),
  `--cu-aviz` (B) doar după confirmarea CTC a numerelor: fără ea se aplică numai schimbările de tronson.
* Rândurile B excluse (în fișierul „respinse”, cu motivul): `aviz_neconfirmat_ctc`, `pachet_aprobat`, `pachet_alt_tronson`.

## În arhiva avizelor (Izometrie → 📦 Gestionar (depozit), tichetele 0416 / 0417)

`ArhivaAvize` (`src/izoAvizIesire.jsx`) arată, sub avizele emise din ERP, și **avizele istorice**: bucățile proiectului din registru
(`provenienta = beneficiar`, `tip_cod` nevid) care au eticheta `atribute.aviz_iesire`, grupate pe `nr` (`grupeazaAvizeIstorice`,
`src/lib/izoAviz.js`). Pe fiecare aviz: numărul, data (sau intervalul, dacă bucățile au date diferite), tronsoanele și depozitul de
origine (`atribute.depozit_origine_id`, altfel `depozit_id`) ale bucăților, numărul de bucăți, m și kg, eticheta „istoric (fără PDF din
ERP)” și lista seriilor la cerere. Aceeași etichetă o au și bucățile din importul soldului inițial, deci apar și acele avize.

* **Doar citire**: fără PDF, fără regenerare, fără anulare; nicio migrare, niciun RPC nou — citirea trece prin politica existentă
  `magbuc_izo_client_sel` (owner / cei atribuiți proiectului), ca restul ecranului.
* **Fără numărare dublă**: debitarea copiază `atribute` pe copii, deci o bucată tăiată după ieșire și copiii ei au aceeași etichetă;
  se numără doar bucata care a ieșit (copilul cu aceeași etichetă ca părintele nu se adaugă). Bucățile `anulata` nu intră.
* **Filtre**: „Stare → Istorice (de pe hârtie)” le arată doar pe ele; depozitul / tronsonul se potrivesc pe oricare bucată a avizului,
  perioada pe oricare dată a lui (doar zile calendaristice reale). Depozitele referite de avize care lipsesc din lista ecranului
  (dezactivate) apar în filtru marcate „(inactiv)”, cu numele citit din `logistica_depozite` (altfel „depozit #id”). Citirea e keyset pe
  id până la pagina goală (L23) și se oprește la schimbarea proiectului (L24); o eroare la istorice se afișează separat și nu ascunde
  avizele ERP (nici invers).
* Probe: `src/lib/izoAvizIstoriceArhiva.test.js` (gruparea, filtrele) și `src/izoAvizArhivaIstorice.test.jsx` (ecranul cu client fals).

## Probe

* `src/lib/izoAvizeIstorice.test.js` — generatorul pe fixtură (forma canonică, refuzurile, CSV, încărcarea).
* `src/izoAvizeIstoriceMigrare.test.js` — textul migrației / revenirii (runner, ritualul porților, drepturi, ordinea lock-urilor, fără date reale).
* `scripts/pglite/test_izometrie_avize_istorice_local.mjs` — PostgreSQL real (PGlite) pe un schelet al registrului: aplicare, idempotență,
  mutanți cu abaterile exacte, loturi stricate, revenirea datelor, revenire → reaplicare a codului, identitatea.
* `scripts/probe/proba_20270229f_avize_istorice.sh` — pe clonă (o rulează coordonatoarea): runner + manifest L15, registrul real, două sesiuni.
