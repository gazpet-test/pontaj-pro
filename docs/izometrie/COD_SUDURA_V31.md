# Codul de sudură, normalizatorul v3.1 — traversarea de drum „TD” (migrarea 20270125a)

Stare: PR-BD + cod, migrarea **NEAPLICATĂ** (o aplică coordonatorul după „da”-ul proprietarului). Se aplică DUPĂ 20270124a (v3).
Urmarea: v3.2 (sudura suplimentară „/k”, migrarea 20270132a) — `docs/izometrie/COD_SUDURA_V32.md`.

## Decizia (răspunsul CTC + proprietarul, 01.12.2026, Lot 1)
- `TD` = **Traversare Drum**. În datele Lot 1, pe T10 apar `GAZPET TR10 TD14 SW1` … `SW10` (buletinele 442 / 443) **și** `TR10 SW1` … `SW61`
  pe traseu (buletinele 395 / 396). SW1–SW10 de la TD14 sunt **alte suduri** decât SW1–SW10 de pe traseu → cheia conține traversarea.
- Tot ce v3 acceptă azi își păstrează **exact** cheia și câmpurile. Doar codurile cu `TD` (azi `format` / `prefix_td_neclar`) devin citite.

## Forma cheii
Traversarea intră în **sufix**, după serie, marcată cu `@`: sufixul = [`#` + seria, dacă nu e S] + [`@TD` + n] + restul (A, /A1, BIS, NOU).

| Cod citit | nr | sufix | serie | localizare | cheie | inlocuieste | remediere |
|---|---|---|---|---|---|---|---|
| `GAZPET TR10 TD14 SW1`, `T10TD14SW1`, `TR 10 - TD 14 - SW 1`, `TD14 SW1` (tronson din context) | 1 | `#SW@TD14` | SW | TD14 | `T10S1#SW@TD14` | — | 0 |
| `GAZPET TR10 SW1` (traseul, ca în v3) | 1 | `#SW` | SW | — | `T10S1#SW` | — | 0 |
| `TR10 TD14 S5`, `TD14 S5` (seria S) | 5 | `@TD14` | S | TD14 | `T10S5@TD14` | — | 0 |
| `TR10 TD14 SSR20` / `SR20` | 20 | `#SR@TD14` | SR | TD14 | `T10S20#SR@TD14` | — | 0 |
| `TR10 TD14 SW1A` | 1 | `#SW@TD14A` | SW | TD14 | `T10S1#SW@TD14A` | — | 0 |
| `TR10 TD14 SW1R2` / `SW1AR3` | 1 | `#SW@TD14` / `#SW@TD14A` | SW | TD14 | `T10S1#SW@TD14` / `T10S1#SW@TD14A` | — | 2 / 3 |
| `TR10 TD14 SW1BIS` (`BISR2`) | 1 | `#SW@TD14BIS` | SW | TD14 | `T10S1#SW@TD14BIS` | `T10S1#SW@TD14` | 0 (2) |
| `TR10 TD14 S5NOU` | 5 | `@TD14NOU` | S | TD14 | `T10S5@TD14NOU` | `T10S5@TD14` | 0 |
| `TR10 TD014 SW1` (zerouri în față) | 1 | `#SW@TD14` | SW | TD14 | `T10S1#SW@TD14` | — | 0 |
| `T10S1#SW@TD14`, `S1#SW@TD14` (cheia citită înapoi) | 1 | `#SW@TD14` | SW | TD14 | `T10S1#SW@TD14` | — | 0 |

De ce așa:
- **Litera după număr** (`SW1A`): restul vine DUPĂ traversare (`#SW@TD14` + `A`), deci identitatea sudurii (`T10S1#SW@TD14`) e mereu prefixul cheii, ca
  `#SA` + `A` în v3, iar BIS / NOU înlocuiesc exact acea identitate. **Neambiguu**: numărul TD are doar cifre, iar restul începe mereu cu o literă sau
  `/` (niciodată cu o cifră), deci `@TD14A` se citește într-un singur fel. **Idempotent**: cheia canonică se recitește în aceeași cheie (probat).
- **TD fără serie** (`TD14 S5`): același mecanism, fără `#` (seria S nu primește niciodată `#`, ca în v3) → `@TD14`. Neambiguu: `#` marchează seria,
  `@` marchează traversarea.
- **Formele scurte** (`TD14 SW1` fără tronson): tronsonul vine din context, exact ca `SA1` în v3 (buletinul / fișierul e pe un tronson). Fără
  tronson de context = `fara_tronson`.
- Toți consumatorii refac cheia din `tronson + nr + sufix` → obțin exact cheia normalizatorului, fără coloană nouă. `sud_coordonate.cheie`
  (CHECK `^T[0-9]+S[0-9]+`) o acceptă; `izo_suduri.sufix` e text fără CHECK de formă, iar unicitatea (proiect, tronson, nr, sufix) le ține separat.
- **`localizare`** (`'TD14'`) e un câmp nou, informativ, prezent în ieșirea funcției **doar** pe codurile cu traversare (`ok` și `alt_tronson`):
  pe tot ce citea v3, ieșirea jsonb rămâne octet cu octet aceeași (paritate pe tot setul). La fel în replicile Python (`cod_sudura.py`) și JS
  (`normalizeazaRandBuletin`): câmpul **lipsește** (nu e `null`) pe codurile fără traversare — paritatea câmpurilor e probată pe tot setul generat (r2).
- Remedierile `R`, `R2`…`R9` rămân în afara cheii (v2); `RR` = `remediere_ambigua` (v3); `R0` / `R1` = `remediere_ambigua`.

## Ce rămâne `nepotrivit` (nu se ghicește)
| Cod | motiv |
|---|---|
| `TR10 TD SW1`, `T10S1@TD` | `td_fara_numar` — TD fără numărul traversării |
| `TR10 TD0 SW1`, `TR10 TD000 SW1`, `TR10 TD1234 SW1`, `TR10 TD14.5 SW1`, `T10S1@TD0` | `td_numar` — număr nul, prea lung (> 3 cifre) sau zecimal |
| `TR10 SW1 TD14` (TD după sudură), `TR10 TD14` (fără sudură), `TR10 TD14 SX1`, `T10S1 @TD14` | `td_format` — are „TD”, dar forma nu e una citită |
| `T10S1#SW@`, `T10S1@SW` | `localizare_ambigua` — „@” în afara formei canonice |
| `TR10 TD14 SW1RR`, `TR10 TD14 SW1R1` | `remediere_ambigua` (ca în v3) |
| `T10SA1#SA`, `T10S1 #SA` | `serie_ambigua` (ca în v3) |

Motivul v3 `prefix_td_neclar` **nu mai e produs** (sensul lui TD e confirmat).

## Regula de construcție (paritate)
Formele v1 / v2 / v3 se încearcă **întâi**, cu exact regexurile de azi; ramura v3.1 doar unde v3 refuza. Dovezi:
- `scripts/pglite/test_ndt_import_cod_local.mjs`: funcția SQL reală (din migrare) pe `cazuri_cod_sql.json` (186 de cazuri: cele 132 de dinainte, din
  care doar cele 2 `TD…` s-au schimbat, + 54 noi) + **45000 de coduri generate** (setul v3 de 30000, neschimbat, + 15000 cu traversări):
  SQL = Python = JS; **v3.1 = v3 EXACT (jsonb)** pe tot ce v3 citește; pe refuzurile v3 fără `TD` / `@` același motiv; v3.1 = v2 pe tot ce v2 citește
  (cu abaterea „RR” a v3); cheia canonică a TUTUROR codurilor acceptate se recitește identic (SQL, Python, JS).
- `scripts/ctc/ndt_import/test_cod_sudura.py` (cazurile reale TR10 TD14 SW1…SW10 vs TR10 SW1…SW10), `src/izoCodSudurav31.test.js`,
  `src/izoNdtImportDosar.test.js`.

## Consumatorii verificați (TD14 SW1 ≠ SW1 de pe traseu în fiecare)
- ecranul Buletine NDT: `randArhivaPentruStare` → `starePeSudura`, verificările de confirmare (`cod_dublat`, eliminate), formularul de eliminare
  — lista de înlocuitoare se desparte ca înainte la `,` / `;` / rând nou și la spații („S1 S2”, „T10S1 S2” = **două** suduri). Singura excepție (r2):
  o bucată care e EXACT forma completă cu traversare scrisă cu spații — tronson („TR10” / „T10”) + traversare („TD14”) + sudura („SW1BIS”), opțional
  după „GAZPET” — rămâne un cod. Tronsonul și traversarea nu sunt numere de sudură, deci o cheie nu primește niciodată două numere de sudură; orice
  altă formă cu spații („TR10 TD14 SW1 S2”, „TD14 SW1BIS”, „TR10 TD 14 SW1”) se desparte, iar bucățile nevalide apar în erori;
- exportul IZO: `randuriPentruStare` → centralizator (fiecare rând de pachet își vede buletinul lui), `verificaExport` cu sudurile eliminate (`@TD14`
  nu e luat drept refacere);
- importul din dosar: previzualizarea locală + serverul `fn_izo_dosar_plan` / `aplica` (secțiunea 3d din `scripts/pglite/test_izometrie_suduri_dosar_local.mjs`:
  SW1 / SW2 de pe traseu și de pe TD14 = patru rânduri `izo_suduri` distincte);
- `sud_coordonate` (`fn_sud_coord_incarca` / `confirma`, și fișierul citit în ecran: „TR10 TD14 SW1 x y z” cu spații se lipește înapoi), `sud_suduri_eliminate`;
- lanțul inventarului și exportul Excel (`Nr_Sudura` = „T10 TD14 SW1”);
- extractorul fără AI (`extrage.py` v1.4.0): „TR10 TD14 SW1” e UN cod pentru numărător / ancoră / celula de cod (și fără „GAZPET”); formele TD refuzate
  sunt tot ancore (nu se pierd); „@” din cheia canonică nu începe alt cod.

## Afișarea pentru om
`afisareCodSudura` (JS) / `afisare_cod` (Python) / `etichetaSudura` (inventar): traversarea și seria înaintea numărului — `T10S1#SW@TD14` → „T10 TD14 SW1”,
`T10S5@TD14` → „T10 TD14 S5”, `T7S20#SR` → „T7 SR20” (SR e forma canonică; „SSR20” din buletin era scriere greșită și nu mai apare în ecran / inventar).
Forma afișată se recitește cu normalizatorul în aceeași cheie. Doar afișare, niciodată cheie.

**Exporturile (r2, decizia: „SSR” a fost greșeală de scriere)**: centralizatorul pachetului (`exportCentralizatorXlsx.js`: CENTRALIZATOR coloana
SUDURĂ, desenul IZOMETRIE, tabela BR–BY) tipărește codul prin `codSuduraExport` (`src/lib/izoNdt.js`): pe codurile cu serie SA / SW / SR sau cu
traversare, forma canonică pentru om, cu remedierea la coadă — „T7SSR20” → „T7 SR20”, „T7SSR20R2” → „T7 SR20R2”, „GAZPET TR10 TD14 SW1” → „T10 TD14 SW1”;
seria S (v1 / v2), codurile necitite și cele fără tronson rămân **exact cum sunt scrise în pachet** (documentele pachetelor vechi nu se schimbă).
Forma tipărită se recitește în aceeași cheie și remediere. Mesajele verificării exportului (ecran + foaia BULETINE) arată tot forma pentru om
(„Sudura T7 SR20 …”, nu cheia internă „T7S20#SR”); pe seria S mesajele rămân identice. Efect cunoscut: un export făcut ÎNAINTE, cu lipsuri blocante
pe coduri cu serie / traversare, își compară lipsurile după text → apare o dată „export depășit” (direcția sigură: se cere un export nou, nu se ascunde nimic). Inventarul (`Nr_Sudura`) folosea deja `etichetaSudura`.
Datele din pachet (`executie_tevi.sudura_cod`) nu se modifică.

## Migrarea 20270125a
- `fn_sud_cod_normalizeaza` CREATE OR REPLACE (aceeași semnătură, IMMUTABLE, INVOKER, ACL păstrat) + re-normalizarea rândurilor `nepotrivit` din
  `sud_buletin_randuri` pe care v3.1 le citește altfel; rândurile `ok` nu se ating. Preflight: normalizatorul = EXACT v3 (63b33ad0…), toate rândurile = v3
  (altfel refuz, decizie umană); postcondiții: toate = v3.1, cheile coordonatelor / sudurilor eliminate identice v3 → v3.1 (amprentă pe id).
- Tiparul 20270124a: gardă, porți, plafon extins 15000 + `--plafon-extins`, amprenta globală L15, lock ACCESS EXCLUSIVE NOWAIT pe
  `sud_buletin_randuri` înaintea verificărilor pe date, starea producției cerută (12 tabele `sud_`, 27 de funcții `fn_sud_` cu `fn_sud_drept_buletine`;
  `fn_ctc_*` / `trg_ctc_*` nenumărate).
- Revenirea repune v3 VERBATIM; refuză cât timp există chei cu `@TD` (rânduri `ok`, marcaje de eliminare, coordonate, `izo_suduri`).
- Probe: `scripts/pglite/test_izometrie_cod_sudura_v31_local.mjs` (baza = 20270114a … 20270122a + 20270124a livrate ca runnerul), dry-run-ul de clonă
  `supabase/tests/20270125a_izometrie_cod_sudura_v31_dryrun.sql`.
- Pe producție: rândurile buletinelor 442 / 443 (dacă sunt confirmate) trec din `nepotrivit` (`format`) în `ok` cu cheile `T10S<n>#SW@TD14`; numărul
  exact îl anunță migrarea (`NOTICE … randuri nepotrivite re-normalizate`).

## Ce NU face
- Nu elimină automat sudura tăiată (BIS / NOU): ecranul / importul arată `inlocuieste`, omul marchează eliminarea.
- Nu mută rânduri între tronsoane și nu ghicește tronsonul unei forme scurte fără context.
