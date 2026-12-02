# Codul de sudură, normalizatorul v3 — seriile SA / SW / SR și sufixele BIS / NOU (migrarea 20270124a)

Stare: PR-BD + cod, migrarea **NEAPLICATĂ** (o aplică coordonatorul după „da”-ul proprietarului).

## Decizia (proprietarul, 01.12.2026, Lot 1)
- `T10: SA1–SA6` = sudate într-o sâmbătă; `SW1–SW33` = sudate de subcontractor; `T7: SSR20, SSR21` = sudurile de la stația de robinet.
  SA / SW / SR sunt **serii separate pe tronson**: `T10SA1` nu e niciodată aceeași sudură cu `T10S1`.
- `S191BIS` = cuponul tăiat pentru probă și refăcut; `S210NOU` = sudura tăiată după 3 reparații și refăcută. BIS / NOU = sudură **nouă**, distinctă,
  care o **înlocuiește** pe cea tăiată.
- `R`, `R2`…`R9` rămân remedieri ale aceleiași suduri (v2, 20270120a); literele A, B, C… rămân suduri distincte (v1, 20270114a).

## Forma cheii (varianta D, convenită de coordonator cu sesiunea CTC)
Seria intră în **sufixul** cheii, marcată cu `#`: cheia = `T<tronson>S<nr><sufix>`, sufixul = [`#` + seria, dacă nu e S] + restul.

| Cod citit | nr | sufix | serie | cheie | inlocuieste | remediere |
|---|---|---|---|---|---|---|
| `T10SA1`, `T10 SA 6` (6), `SA1` (tronson din context) | 1 | `#SA` | SA | `T10S1#SA` | — | 0 |
| `T7SSR20` (= „S” + seria SR + 20), `T7SR20` | 20 | `#SR` | SR | `T7S20#SR` | — | 0 |
| `T10SA1A` | 1 | `#SAA` | SA | `T10S1#SAA` | — | 0 |
| `T10SA1R2` / `T10SA1AR3` | 1 | `#SA` / `#SAA` | SA | `T10S1#SA` / `T10S1#SAA` | — | 2 / 3 |
| `T3S191BIS`, `191BIS` | 191 | `BIS` | S | `T3S191BIS` | `T3S191` | 0 |
| `TR9 S210NOU` | 210 | `NOU` | S | `T9S210NOU` | `T9S210` | 0 |
| `S191BISR2` | 191 | `BIS` | S | `T3S191BIS` | `T3S191` | 2 |
| `T10SA1BIS` | 1 | `#SABIS` | SA | `T10S1#SABIS` | `T10S1#SA` | 0 |
| `T10S1#SA` (cheia citită înapoi) | 1 | `#SA` | SA | `T10S1#SA` | — | 0 |

De ce așa: toți consumatorii refac cheia din `tronson + nr + sufix` (ecranul NDT, centralizatorul, exportul IZO, importul din dosar 20270117a,
coordonatele, sudurile eliminate). Cu seria în sufix, fiecare obține exact cheia normalizatorului, fără coloană nouă și fără schimbări în
`izo_suduri` / importul S1; `sud_coordonate.cheie` (CHECK `^T[0-9]+S[0-9]+`) o acceptă. Seria are mereu două litere, deci `#` + 2 litere + rest e
neambiguu. Ieșirea funcției primește mereu `serie` și `inlocuieste` (pe `ok` și `alt_tronson`).

## Ce rămâne `nepotrivit` (nu se ghicește)
| Cod | motiv |
|---|---|
| `TD10SW5`, `TD 10 SW 5` | `prefix_td_neclar` — sensul lui „TD” nu e confirmat (tronson? altceva?) |
| `T10SA1#SA`, `T10S1 #SA`, `T10S1#SX`, `T10S1#` | `serie_ambigua` — „#” în afara formei canonice |
| `T10SA1R1`, `S191BISR1` | `remediere_ambigua` (ca în v2) |
| `T10SA1RR`, `T10SA1RR2`, `T10S1RR`, `T10S1/RR` | `remediere_ambigua` (r3): după scoaterea remedierii sufixul ar rămâne terminat în „R”, iar cheia (`T10S1#SAR`) s-ar reciti ca altă remediere (`T10S1#SA`) — cheie instabilă |
| `T10 S A1`, `T10SX1`, `T3S191/BIS`, `T3S191ABIS`, `T3S191BISA`, `T10S1BIS2` | `format` |

## Regula de construcție (paritate)
Formele v1 / v2 se încearcă **întâi**, cu exact regexurile de azi; ramura v3 doar când ambele lipsesc (azi `format`). Deci orice cod recunoscut
azi dă aceeași cheie și aceleași câmpuri (plus `serie = 'S'`, `inlocuieste = null`), cu **o singură abatere** (r3): forma „RR” (`T10S1RR`, `T10S1RR2`,
`T10S1/RR`), pe care v2 o citea `ok` cu cheia instabilă `T10S1R`, e acum `remediere_ambigua` pe toate ramurile. Migrarea refuză explicit (nimic schimbat,
decizie umană) dacă există deja astfel de chei în `sud_buletin_randuri` (`ok`), `sud_coordonate` sau `sud_suduri_eliminate`.
**Idempotența**: pentru orice cod acceptat, normalizarea cheii canonice dă aceeași cheie (fără remediere). Dovezi:
- `scripts/pglite/test_ndt_import_cod_local.mjs`: funcția SQL reală (din migrare) pe `cazuri_cod_sql.json` (132 de cazuri) + **30000 de coduri generate**:
  SQL = Python (`cod_sudura.py`) = JS (`src/lib/izoNdt.js`), v3 = v2 pe tot ce v2 citește (în afara „RR”), cheia canonică a TUTUROR codurilor acceptate
  (v1 / v2 / v3) se recitește identic în SQL, Python și JS, fiecare pe propria ieșire;
- `scripts/ctc/ndt_import/test_cod_sudura.py`, `src/izoNdtImportDosar.test.js`, `src/izoCodSudurav3.test.js`.

## Consumatorii verificați (SA1 ≠ S1 în fiecare)
- ecranul Buletine NDT: `randArhivaPentruStare` → `starePeSudura`, verificările de confirmare (`cod_dublat`, eliminate), formularul de eliminare;
- exportul IZO: `randuriPentruStare` → centralizator, `verificaExport` cu sudurile eliminate (`#SR` nu e luat drept refacere);
- importul din dosar: previzualizarea locală (`previzualizeazaLocal`) + serverul `fn_izo_dosar_plan` / `aplica` (secțiunea 3c din
  `scripts/pglite/test_izometrie_suduri_dosar_local.mjs`: S1 / SA1 / SW1 / SR1 = patru rânduri `izo_suduri` distincte);
- `sud_coordonate` (`fn_sud_coord_incarca` / `confirma`), `sud_suduri_eliminate` (`fn_sud_sudura_elimina`, BIS ca înlocuitoare).
- (r3) fișierul de coordonate citit în ecran (`parseazaCoordonate`, `src/lib/izoCoordonate.js`) și lanțul inventarului (`lantSuduri` →
  `construiesteRanduriInventar` / exportul Excel, `src/exportInventarXlsx.js`) folosesc acum `normalizeazaRandBuletin` (v3), nu regula veche:
  `T10SA1`, `T10 SA1` (cod scris cu spațiu, lipit înapoi doar dacă niciun câmp al codului nu e număr) și `T10S1#SA` → cheia `10|1|#SA` / codul `T10S1#SA`;
  S1 și SA1 sunt suduri separate în lanț, cu vecinii lor; eticheta din inventar = „T10 SA1” (`etichetaSudura`). Consecință aliniată cu serverul:
  `R2…R9` = aceeași sudură ca originalul (înainte, în inventar, `T10S1R2` era altă sudură), iar `R1` / `RR` / `TD…` apar ca `cod_sudura_nevalid`
  cu motivul în `detaliu` (sau `nesigur` / `cod_<motiv>` în fișierul de coordonate) — nimic nu dispare.
- (r3) extractorul fără AI (`scripts/ctc/ndt_import/extrage.py`, v1.3.0): numărătorul de coduri și ancora din textul liber recunosc aceeași familie
  (seriile, „S”+SR, „TD…”, o serie necunoscută); un cod în plus într-un comentariu / atribut / text liber face pagina `ai_necesar`, nu se pierde.
  Testul de familie: orice cod complet acceptat de normalizator (tabelul comun + un set generat) e văzut exact o dată.

## Decizii rămase deschise la proprietar (NU sunt schimbate de r3)
- `TD…` (ex. `TD10SW5`): refuzat explicit, `prefix_td_neclar`, până la confirmarea sensului lui „TD”. **Rezolvat în v3.1** (20270125a,
  `docs/izometrie/COD_SUDURA_V31.md`): TD = traversare de drum, intră în sufix ca `@TD<n>` (`TR10 TD14 SW1` → `T10S1#SW@TD14`).
- `T7SR20` = aceeași serie SR ca `T7SSR20` (cheia `T7S20#SR`); dacă proprietarul decide altfel, se schimbă gramatica în toate trei replicile.
- Afișarea pentru om: `afisareCodSudura` (`src/lib/izoNdt.js`, `afisare_cod` în Python): `T10S1#SA` → „T10 SA1”; doar afișare, niciodată cheie.

## Migrarea 20270124a
- `fn_sud_cod_normalizeaza` CREATE OR REPLACE (aceeași semnătură, IMMUTABLE, INVOKER, ACL păstrat) + re-normalizarea rândurilor `nepotrivit` din
  `sud_buletin_randuri` pe care v3 le citește altfel; rândurile `ok` nu se ating. Preflight: toate rândurile = v2 (altfel refuz, decizie umană);
  postcondiții: toate = v3, cheile coordonatelor / sudurilor eliminate identice v2 → v3 (amprentă pe id).
- **Ordinea**: după 20270117a, 20270120a, 20270121a, 20270122a (preflight-urile 0117a / 0121a cer amprenta v1 / v2 și ar refuza după v3).
- **Starea cerută (01.12.2026, după merge-ul cu main 1634e0a3)** = producția de azi: 20270121a e OBLIGATORIE (`fn_sud_drept_buletine` cu amprenta
  livrată 8c722a84…, aceeași constantă ca preflight-ul 20270122a, + rubrica `ctc_responsabili` cu RLS) → exact 27 de funcții `fn_sud_`; 20270122a
  NU e o dependență (obiectele ei sunt doar `ctc_*` / `fn_ctc_*` / `trg_ctc_*` / `v_ctc_*`, nenumărate de prefixele `sud_` / `fn_sud_`), doar se anunță.
  Revenirea și dry-run-ul cer la fel 27 de funcții cu `fn_sud_drept_buletine`.
- Revenirea repune v2 verbatim; refuză cât timp există chei v3 (rânduri `ok`, marcaje de eliminare, coordonate, `izo_suduri`).
- Probe: `scripts/pglite/test_izometrie_cod_sudura_v3_local.mjs` (baza = 20270114a + 20270115b + 20270116a + 20270120a + 20270121a + 20270122a
  livrate ca runnerul; scheletul `supabase/tests/20270124a_izometrie_cod_sudura_v3_schelet.sql` + blocul 20260930h luat verbatim din scheletul
  20270122a), dry-run-ul de clonă `supabase/tests/20270124a_izometrie_cod_sudura_v3_dryrun.sql`.

## Ce NU face
- Nu elimină automat sudura tăiată (BIS / NOU): ecranul / importul arată `inlocuieste`, omul marchează eliminarea (`fn_sud_sudura_elimina`).
- Nu decide ce e „TD”: rămâne `prefix_td_neclar` până la o decizie.
