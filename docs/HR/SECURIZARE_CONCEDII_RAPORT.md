# Securizarea `hr_cereri_concediu` — raport de implementare (20270304a)

Data: 19.12.2026 · Branch: `hr/securizare-concedii-impl` · Planul: `docs/HR/SECURIZARE_CONCEDII_PLAN.md` (PR #1449). **Nimic aplicat în producție.** Migrarea se aplică de coordonatoare, prin runner, după proba pe clonă și „da”-ul lui Răzvan.

## Ce face
- **Citirea** cererilor de concediu: doar HR (modulul `hr` cu `editor` / `admin`) și owner-ul. Ceilalți (inclusiv `hr.*` și `viewer`) văd lista goală.
- **Scrierile** directe pe tabel sunt închise pentru conturile logate (`authenticated` păstrează doar `SELECT`). Orice modificare trece prin 7 RPC-uri, cu dreptul verificat în BD, identitatea luată din contul logat și un rând în jurnal.
- **Jurnalul** `hr_cereri_concediu_jurnal`: cine, ce, înainte / după. Nu se poate modifica sau șterge, nici de proprietar.
- **Ecranul** (`src/TabConcedii.jsx`) cheamă RPC-urile. Arată la fel. Ce e nou: textul refuzurilor, reîncărcarea listei la conflict și butonul „📎 Atașează PDF-ul scanat” când urcarea scanului nu a fost confirmată.
- **Neatinse**: cron-ul (`fn_concediu_consolidare` / `_reconciliere` / `_autogen`), edge-ul `concediu-mobil` (service_role), datele existente, `HR.jsx`, `App.jsx`.

## Fișiere
| Fișier | Rol |
|---|---|
| `supabase/migrations/20270304a_hr_cereri_concediu_securizare.sql` | migrarea (gardă runner, preflight sub lock, postcondiții) |
| `supabase/revenire/20270304a_hr_cereri_concediu_securizare_ROLLBACK.sql` | revenirea exactă |
| `supabase/tests/20270304a_hr_cereri_concediu_schelet.sql` | schelet de test: tabelul ca în producție + fixture-uri pentru cron |
| `supabase/tests/hr_cereri_concediu_securizare.test.sql` | testele SQL (același text în psql și PGlite) |
| `scripts/test_hr_cereri_concediu_securizare.sh` | harness PG17 (runner oficial, două sesiuni, revenire, reaplicare) |
| `scripts/pglite/test_hr_cereri_concediu_securizare_local.mjs` | proba locală PGlite (PG 17.5) + mutanți |
| `src/TabConcedii.jsx` | scrierile pe RPC |
| `src/concediiHr.js` | regula L05 a urcării, căile fișierelor, textele refuzurilor |
| `src/tabConcediiSecurizare.test.js` | vitest (static + regula L05) |

SHA-256 (LF, cum sunt în repo):
- migrarea: `af86f3b74150cc6508f077456f12808c45f371625d6d1e72e626b5ad65be3de7`
- revenirea: `4b831de06817b4525c665ab84d5c14f3dcf20a57673951894a814c55fda243a3`
- scheletul: `9bcf8d24b44a6b9ac3f92eb819b27279e71cd4784cca999ecf653f9ef0f441cc`
- testele SQL: `acca91453d16b36b69ff380e0f4859a1df026c53927d918bf1e1892ec0d6ca72`

Versiuni pentru runner: migrarea `20270304100000`, revenirea `20270304100001`.

## RPC-uri (toate `SECURITY DEFINER`, `search_path = public, pg_temp`, EXECUTE doar `authenticated`)
| Semnătură | Ce face |
|---|---|
| `fn_concediu_este_hr(p_uid uuid DEFAULT auth.uid()) → boolean` | predicatul unic HR; răspunde **doar pentru apelant** (`p_uid` ≠ `auth.uid()` → false), ca nimeni să nu poată sonda alte conturi |
| `fn_concediu_hr_creeaza(p_employee_id int, p_data_start date, p_data_sfarsit date, p_nr_zile int, p_sursa text, p_aprobator uuid, p_observatii text) → bigint` | sursa doar `erp` / `import_scanat`; angajat și aprobator existenți; perioadă validă; `an` = anul începutului; `depusa` |
| `fn_concediu_hr_semneaza(p_id bigint, p_rol text) → jsonb` | `mp`: `depusa → aprobata_mp`; `hr`: `aprobata_mp → aprobata`; semnătura = contul logat; CAS pe stare; întoarce rândul (pentru PDF) |
| `fn_concediu_hr_respinge(p_id bigint, p_motiv text) → jsonb` | din `depusa` / `aprobata_mp` → `respinsa` |
| `fn_concediu_hr_actualizeaza_perioada(p_id bigint, p_data_start date, p_data_sfarsit date, p_nr_zile int) → jsonb` | doar `depusa` / `aprobata_mp`; `an` = anul începutului |
| `fn_concediu_hr_seteaza_fisier(p_id bigint, p_camp text, p_cale text) → jsonb` | `pdf_path` = `concedii/<angajat>/<an>_cerere_<id>.pdf`; `scan_path` = `concedii/<angajat>/scan_<id>.pdf` (doar la cererile importate) |
| `fn_concediu_hr_sterge(p_id bigint) → jsonb` | șterge cererea (jurnalul păstrează rândul); întoarce rândul șters |
| `fn_concediu_hr_sterge_import_esuat(p_id bigint) → jsonb` | compensarea importului scanat (review r1): șterge DOAR dacă cererea e încă exact cea creată de apelant, neatinsă (`depusa`, `import_scanat`, fără fișiere, un singur rând de jurnal — al lui —, rândul identic cu cel creat); altfel `IMPORT_MODIFICAT`, nimic șters |

Validarea perioadei e într-o singură funcție internă, `fn_concediu_hr_valideaza_perioada`, fără drept de apel pentru clienți. Regulile: început și sfârșit date, sfârșitul după început, an real, perioada de cel mult un an, zile între 1 și numărul de zile calendaristice ale perioadei. Nu există verificări noi de suprapunere, ca și azi.

Refuzurile: `42501` = fără drept; `PT400` / `PT404` / `PT409` = date invalide / cerere inexistentă / conflict de stare (PostgREST: HTTP 400 / 404 / 409). Mesajul e codul, iar HINT-ul e textul pentru om.

## Upload-ul scanat (L05) — regula
1. `fn_concediu_hr_creeaza` creează cererea.
2. PDF-ul se urcă la `concedii/<angajat>/scan_<id>.pdf`.
3. `fn_concediu_hr_seteaza_fisier` leagă fișierul de cerere.
- **Refuz clar** al stocării (`StorageApiError`, HTTP 4xx, fără 408 / 429): fișierul nu a fost scris. Ecranul cheamă `fn_concediu_hr_sterge_import_esuat` (cu jurnal) și arată eroarea. Dacă între timp altcineva a atins cererea, ea NU se șterge: rămâne în listă, cu mesaj.
- **Rezultat ambiguu** (rețea, timeout, 5xx, 408 / 429, excepție): cererea NU se șterge. Rămâne `depusa` fără `scan_path`, cu mesajul „Cererea a fost creată, încărcarea PDF-ului nu e confirmată — reîncearcă din cerere”. În rând apare „📎 Atașează PDF-ul scanat”, care urcă pe aceeași cale și apoi leagă fișierul. HR poate și șterge cererea manual.
- Regula e în `src/concediiHr.js` (`clasificaEroareUpload`) și e testată în `src/tabConcediiSecurizare.test.js`.

## Rezultate
- **Proba PGlite** (`node scripts/pglite/test_hr_cereri_concediu_securizare_local.mjs`, PostgreSQL 17.5, `postgres` NOSUPERUSER **și NOBYPASSRLS**): **TOTUL OK, 65 de verificări**.
  - **Runner și preflight:** validatorul runner-ului trece pe migrare și pe revenire. Preflight-ul refuză 10 abateri de la starea din producție și starea rămâne identică.
  - **Aplicarea** nu schimbă niciun rând, iar a doua aplicare e refuzată.
  - **Poarta 0e**: 0 rânduri înainte și după.
  - **Testele SQL**: 177 de verificări (catalog; 7 conturi non-HR; anon; service_role; HR editor / admin / owner; compensarea importului; jurnal; cron).
  - **Revenirea**: refuză 10 abateri (politică, drepturi, RPC schimbat, predicat folosit în altă parte, jurnalul fără trigger / cu trigger dezactivat / cu funcția înlocuită / cu drepturi în plus / cu politica relaxată). Cu jurnal gol dă starea EXACTĂ de dinainte. Reaplicarea trece testele din nou. Cu jurnal plin păstrează arhiva și reaplicarea merge lângă ea. A doua revenire cu arhivă existentă e refuzată.
  - **Mutanți**: 22 de mutanți ai migrării și 2 ai revenirii, toți prinși.
- **vitest**: `src/tabConcediiSecurizare.test.js` 15/15. Suita completă: 11.490 de teste trec. Pică 7, toate fără legătură cu PR-ul: 5 teste de ecran care cer jsdom (lipsă pe server), `scripts/noduri_cuplare_import_sql.test.js` (shebang + CRLF pe checkout-ul local) și 2 din `src/redari/anuntAfisare.test.js`, care rulate singure trec (39/39).
- **Review Jakarinos**: r1 NO-GO (2×P1, 2×P2) → reparate în r2 (compensarea importului doar pe cererea neatinsă, revenirea verifică jurnalul, editarea reîncarcă lista) → **r2 GO pentru cod**, fără P0 / P1 / P2. Condiția de livrare: harness-ul PG17 cu două sesiuni și comparația cu funcțiile cron reale, pe clonă.
- **Build**: `npx vite build` OK.
- **Harness-ul PG17** (`scripts/test_hr_cereri_concediu_securizare.sh`): **NU a fost rulat**. Contul de dezvoltare nu are psql / PostgreSQL 17 local. Doar sintaxa e verificată (`bash -n`). Conține și proba de concurență cu două sesiuni reale și barieră, care în PGlite nu se poate face: două semnături MP simultane → una trece, cealaltă `CONFLICT_STARE`; ștergere vs semnătură HR. Îl rulează coordonatoarea pe clonă.

## Ce NU a putut fi verificat (rămâne pe clona de producție, la coordonatoare)
1. **Definițiile reale ale funcțiilor cron-ului.** `fn_concediu_consolidare`, `_reconciliere` și `_autogen` nu sunt în repo. În probă am folosit fixture-uri cu același comportament (DEFINER, proprietar `postgres`, citesc tabelul, inserează cereri sintetice și notificări). Ele dovedesc că lucrează cu politicile noi, fiindcă tabelul nu are FORCE. Preflight-ul migrării verifică pe producție: cele trei există, sunt DEFINER ale lui `postgres`, iar alte funcții care numesc tabelul nu există. Corpurile reale nu au fost comparate.
2. **Tipurile coloanelor**: din brief (`semnat_*_la` acceptat ca `timestamptz` sau `timestamp`). Dacă diferă, preflight-ul refuză și nu se schimbă nimic.
3. **Concedentul (grantor)** drepturilor puse înapoi de revenire = `postgres`. Preflight-ul compară doar beneficiarul și dreptul.
4. **Poarta Izometrie de pe producție** (`fn_izo_porti_lipsa()`), după aplicare pe clonă. Detectorul textual din CI (`scripts/izometrie/porti_regula.mjs`) dă OK: migrarea nu atinge perimetrul. Corpurile RPC-urilor nu conțin `set_config`, `search_path`, `execute` sau `cast`.

## Riscuri rămase / de decis (în afara acestui PR)
- **Funcțiile cron-ului** (inclusiv cea din butonul „Generează cereri lipsă”) rămân neschimbate în acest PR. Observațiile despre ele sunt în raportul intern al coordonatoarei; o eventuală gardă în corpul lor cere definiția reală, deci un PR separat.
- **Lista din ecran e plafonată la 1000 de rânduri** (limita serverului), iar în producție sunt 1103 cereri. Cele mai vechi ~100 nu apar în listă. Problema există deja; corecția (citire pe pagini) merită un PR separat.
- **`loadAll` ignoră erorile de citire** (o eroare arată lista goală). Problema e veche, în afara acestui PR.
- **Crearea nu are cheie de idempotență** (paritate cu azi). Un „reîncearcă” după o eroare de rețea poate crea o a doua cerere. Se vede în listă și se poate șterge.
- **Fișierele din Storage**: politicile de stocare nu fac parte din acest PR (vezi raportul intern).
- **Ordinea la livrare.** Între aplicarea migrării și deploy-ul ecranului (~3 min), ecranul vechi primește refuz la scrieri (eroare explicită, nimic stricat). Recomandat: merge imediat după aplicare. La revenire, ordinea e inversă: întâi ecranul vechi, apoi revenirea BD.
- **Ecranul decide „HR” după departament / owner** (ca înainte). Un cont din departamentul HR fără modulul `hr` editor / admin vede lista goală, iar acțiunile sunt refuzate cu text clar. Așa a decis Răzvan (decizia 1).

## Regulile L01–L25
- **L01** — Lock înainte de verificare: fiecare RPC care modifică ia rândul `FOR UPDATE`, apoi verifică starea. UPDATE-ul are CAS pe stare (0 rânduri = `CONFLICT_STARE`). Ecranul reîncarcă lista la conflict. Teste: H5a–c, H7, H13, C1 în PG17.
- **L02** — Atomic: cererea și jurnalul se scriu în același RPC. La ștergere, fișierele se șterg doar DUPĂ ștergerea confirmată, pe căile întoarse de server (vitest „stergerea: intai RPC-ul”). Compensarea importului verifică și șterge sub același lock (H21b–j).
- **L03** — CAS pe stare la semnare / respingere / perioadă. Rândul e blocat pe toată durata operației.
- **L04** — n/a pentru bani sau cantități. Crearea nu are cheie de idempotență (paritate, vezi riscuri).
- **L05** — Upload ambiguu = nu se șterge (regula de mai sus). Teste: vitest „regula L05”.
- **L06** — Aceeași ordine de lock-uri: cererea, apoi jurnalul (comentariu în migrare). Revenirea: cereri → jurnal.
- **L07** — Drepturile sunt în BD: REVOKE pe tabel, fără politici de scriere, RPC DEFINER cu dreptul verificat. Jurnalul e append-only prin trigger, pe toate căile. Nu există view sau funcție care să ocolească (preflight).
- **L08** — Identitatea = `auth.uid()` (NULL = refuz). Predicatul HR răspunde doar despre apelant. Semnăturile nu mai vin din ecran. Teste: N1–N16, vitest „identitatea semnaturii”.
- **L09** — Calea fișierului e legată de cererea țintă (angajat + id). Refuzul are mesaj generic. Teste: H16a–h.
- **L10** — n/a (fără secrete).
- **L11–L13** — n/a (fără extragere sau parsare). Expresiile regulate din BD sunt ancorate `^…$` (H16h).
- **L14** — O tranzacție (runner), postcondiții, lock înainte de verificare. Revenirea: lock, refuz la abateri, apply → rollback → re-apply testat (PGlite; PG17 scris).
- **L15** — Preflight pe starea exactă citită în producție (politici, drepturi, trigger, coloane, view-uri, consumatori). Postcondiții pe diferențele declarate. Poarta 0e e verificată.
- **L16** — n/a (fără unicitate nouă).
- **L17** — `an` = anul datei de început (dată calendaristică, fără fus orar). Fără reparsări de numere.
- **L18** — Refuzurile RPC sunt erori afișate, nu liste goale. Predicatul nu întoarce niciodată NULL (`IS NOT TRUE`). Problema veche din `loadAll` e în riscuri.
- **L19** — O singură definiție: predicatul HR (politici + RPC-uri) și validarea perioadei (creare + editare). Căile fișierelor sunt identice în JS și SQL (testat).
- **L20** — Testate căile legitime (HR editor, admin, owner, cron, service_role) și tranzițiile refuzate (aprobată, respinsă, anulată).
- **L21–L22** — n/a (fără AI).
- **L23** — Citirea nu e schimbată; plafonul de 1000 de rânduri e în riscuri.
- **L24** — Acțiunile folosesc `busyId` ca înainte, iar lista se reîncarcă după fiecare acțiune.
- **L25** — Teste ca non-owner (`SET ROLE authenticated` / `anon` / `service_role`, claims JWT pe ambele surse), `postgres` NOSUPERUSER NOBYPASSRLS. Rezultatele așteptate vin din regula cerută, nu din cod. Testele SQL și PGlite folosesc același fișier. Concurența cu două sesiuni e scrisă în harness-ul PG17.
