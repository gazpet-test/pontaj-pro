# Codul de sudură, normalizatorul v3.2 — sudura suplimentară „/k” (migrarea 20270132a)

Stare: PR-BD + cod, migrarea **NEAPLICATĂ** (o aplică coordonatorul după „da”-ul proprietarului). Se aplică DUPĂ 20270125a (v3.1).

## Decizia (proprietarul, 03.12.2026, varianta B)
- În Lot 1 / T10 există suduri suplimentare **normale** (nu remedieri, confirmat de inginerul CTC), numite pe buletine și pe actele semnate
  `T10SW65/2`, `T10SW61/3`, `SW 65/2`. **Numele rămâne exact ca pe acte** (fără rescriere cu literă, ex. nu `SW65B`). Forma va mai apărea (alte
  tronsoane, Lot 2).
- Tot ce v3.1 acceptă azi își păstrează **exact** cheia și câmpurile. Doar codurile cu „/” urmat de cifră (azi `format` / `td_format`) devin citite.

## Forma cheii
„/k” intră în **sufix**, după serie și după traversare, înaintea restului: sufixul = [`#` + seria, dacă nu e S] + [`@TD` + n] + [`/` + k] + restul
(BIS / NOU). Aceeași regulă de poziție ca litera din v3.1 (identitatea sudurii de bază e prefixul cheii).

| Cod citit | nr | sufix | serie | cheie | inlocuieste | remediere |
|---|---|---|---|---|---|---|
| `T10SW65/2`, `SW 65/2`, `GAZPET TR10 SW 65/2`, `TR10 SW 65 / 2`, `T10 SW65/2` (afișarea), `S65#SW/2` | 65 | `#SW/2` | SW | `T10S65#SW/2` | — | 0 |
| `T10SW61/3` | 61 | `#SW/3` | SW | `T10S61#SW/3` | — | 0 |
| `T10SW65` (sudura de bază, ca în v3) | 65 | `#SW` | SW | `T10S65#SW` | — | 0 |
| `T10SW65B` (forma cu literă, ca în v3) | 65 | `#SWB` | SW | `T10S65#SWB` | — | 0 |
| `TR10 TD14 SW65/2`, `T10 TD14 SW65/2`, `T10S65#SW@TD14/2` | 65 | `#SW@TD14/2` | SW | `T10S65#SW@TD14/2` (localizare `TD14`) | — | 0 |
| `T10S65/2`, `S65/2` (seria S) | 65 | `/2` | S | `T10S65/2` | — | 0 |
| `T10SW65/2R` / `T10SW65/2R2` / `T10SW65 / 2 R2` | 65 | `#SW/2` | SW | `T10S65#SW/2` | — | 1 / 2 / 2 |
| `T10SW65/2BIS` (`BISR2`) | 65 | `#SW/2BIS` | SW | `T10S65#SW/2BIS` | `T10S65#SW/2` | 0 (2) |
| `T10S65/2NOU` | 65 | `/2NOU` | S | `T10S65/2NOU` | `T10S65/2` | 0 |

De ce așa:
- **Distinctă** de sudura de bază și de forma cu literă: `T10S65#SW/2` ≠ `T10S65#SW` ≠ `T10S65#SWB` (unicitatea `izo_suduri` (proiect, tronson, nr,
  sufix) și cheile `sud_*` le țin separat).
- **Neambiguu**: în nicio formă v1…v3.1 „/” nu e urmat de cifră (acolo e urmat de literă: `/A1`, `/R`), iar k are doar cifre; restul de după k poate fi
  doar BIS / NOU. Cheia canonică se recitește în aceeași cheie (probat pe toate codurile acceptate, SQL / Python / JS).
- **Niciun câmp nou** în ieșirea normalizatorului (k se vede din cheie / sufix); `localizare` rămâne doar a traversării.
- k = 1…99, scris fără zero în față; spațiile din jurul „/” nu contează. Formele scurte cer seria (`SW65/2`, `S65/2`, tronsonul din context); un
  număr gol `65/2` e refuzat (poate fi o dată sau o fracție).

## Ce rămâne `nepotrivit` (nu se ghicește)
| Cod | motiv |
|---|---|
| `T10SW65/0`, `T10SW65/00`, `T10SW65/07`, `T10SW65/100`, `T10SW65/2.5` | `suplimentara_numar` — k nul, cu zero în față, prea lung sau zecimal |
| `T10SW65/`, `T10SW65 /`, `TR10 TD14 SW65/` | `suplimentara_fara_numar` — „/” fără număr (v3.1: `format` / `td_format`; excepția de compatibilitate, mai jos) |
| `T10SW65A/2`, `T10SW65BIS/2`, `T10SW65/2A`, `T10SW65/2AR` | `suplimentara_litera` — literă + „/k” (nu se ghicește care e sudura) |
| `T10SW65/66`, `T10SW1/2`, `T10SW65/99` | `suplimentara_ambigua` — k mai mare decât numărul sudurii: „65/66” se citește și „sudurile 65 și 66” |
| `65/2`, `T10SW65/2/3`, `T10SW/2` | `suplimentara_format` — alt cod cu „/<cifră>” (fără serie, două „/”, fără număr de sudură) |
| `T10SW65/2RR`, `T10SW65/2R1` | `remediere_ambigua` (ca în v3) |
| `TR10 TD0 SW65/2` / `TR10 TD SW65/2` | `td_numar` / `td_fara_numar` (ca în v3.1) |
| `T10SA65#SW/2` / `T10S65#SW@/2` | `serie_ambigua` / `localizare_ambigua` (ca în v3.1) |

Motivele noi înlocuiesc DOAR motivele v3.1 `format` / `td_format` ale codurilor cu „/”; restul refuzurilor v3.1 rămân cum erau.

## Compatibilitate cu v3.1 — excepția acceptată (runda 4, decizia coordonatorului 03.12.2026)
Review-ul r3 (Jakarinos P2) a găsit că `SW65/`, `T10SW65/`, `T10SW65 /` (slash fără cifră după el) primeau în v3.1 motivul `format`, iar în v3.2
`suplimentara_fara_numar`. Excepția se **acceptă**: starea rămâne `nepotrivit`, doar motivul e mai precis; **codul nu se schimbă**. Regula exactă:

| Clasa codului | Ce cere proba față de v3.1 |
|---|---|
| fără „/” | **EXACT** aceeași ieșire (jsonb: stare, motiv, cheie, toate câmpurile) |
| cu „/”, dar fără „/<cifră>” | stare + cheie + toate celelalte câmpuri **identice**; motivul e **același** sau una din perechile listei închise de mai jos |
| cu „/<cifră>” | ramura nouă „/k” (citit cu „/k” în sufix sau refuzat cu motivul `suplimentara_*`) |

„/<cifră>” = „/” urmat de o cifră, cu orice în afară de litere / cifre între ele (regex `/[^A-Za-z0-9]*[0-9]`, aceeași clasă ca regula brută din
migrare): `SW65/2`, `SW65 / 2`, `SW65/⏎2` sunt „/<cifră>”; `SW65/`, `SW65 /`, `/A1`, `/RR`, `//` nu sunt.

**Lista închisă** (singurele abateri admise, doar pe textul gardat — ASCII tipăribil cu spații simple — cu „/” la capăt):
- `format` → `suplimentara_fara_numar`: `SW65/`, `T10SW65/`, `T10SW65 /`;
- `td_format` → `suplimentara_fara_numar`: aceeași formă pe un cod cu traversare (`TR10 TD14 SW65/`, `T10S65#SW@TD14 /`), unde v3.1 dă `td_format`
  în loc de `format`. Migrarea le rafinează pe amândouă în același `IF` (`v_mot IN ('format', 'td_format')`); proba r4 a găsit-o pe a doua
  (82 de coduri din tabel + setul generat) — e aceeași excepție, scrisă explicit aici ca să rămână o listă închisă. **Perechea e acceptată
  explicit de coordonator (decizia chat-ului din 03.12.2026, runda 5)**: aceeași natură ca prima — „/” fără cifră pe forma cu TD; starea, cheia
  și restul câmpurilor rămân identice.

**Forma excepției, impusă de probă (runda 5, Jakarinos P2 r4)**: o pereche din listă e acceptată DOAR dacă textul brut (1) trece garda
normalizatorului — aceeași clasă ca `v_g` din migrare, `^[ -~]*$` (ASCII tipăribil și spațiul simplu; fără tab, sfârșit de rând, NBSP, U+2009
sau alt caracter non-ASCII) —, (2) are „/” la capăt (după el doar spații simple) și (3) nu are „/<cifră>”. Aceeași schimbare de motiv pe orice
alt text cu „/” fără cifră (`SW65/RR`, `SW65/A`, `SW65/A1`, `T10SW65 / R`, `SW65/-`, `SW65⇥/`, `SW65/<NBSP>`, `SW65/⏎`) pică proba. Predicatul
e verificat înaintea parității pe perechi scrise de mână (7 pozitive = formele de mai sus; 20 de negative: rest după „/”, text negardat, altă
stare, altă cheie, altă pereche, cod fără „/”), iar trei mutanți ai predicatului (forma r4 fără gardă și fără „/” la capăt; doar fără gardă;
doar fără „/” la capăt) pică toți. Pe datele probei nimic nu se schimbă: cele 112 excepții găsite (30 + 82) sunt toate în forma gardată cu
„/” la capăt.

Textul negardat (tab, sfârșit de rând, NBSP etc.) cu „/” fără cifră păstrează motivul v3.1 (`SW65/⏎` = `format`), deci acolo v3.2 = v3.1 EXACT.
Orice altă abatere pe primele două clase pică proba (`EXCEPTII_COMPAT` în `scripts/pglite/test_ndt_import_cod_local.mjs`, aplicată pe tabel, pe
setul generat de 67.500 și pe un set nou (c) de 5000 de coduri cu „/” fără cifră + un caracter ciudat). Dovada că regula prinde: trei mutanți ad-hoc
pe migrare (alt motiv pe „/” fără număr; `serie_ambigua` schimbat; rafinarea extinsă la `localizare_ambigua`) pică toți proba cu „abatere în afara listei”.

Pe datele reale: un rând `nepotrivit` cu „/” fără cifră își schimbă doar `motiv_cod`; migrarea îl numără separat („doar motivul”, vezi mai jos).

## Granițele de rând (runda 3, review Jakarinos P1 / P2)
Problema (runda 2): curățarea codului strânge ORICE spațiu alb (inclusiv sfârșitul de rând și tabul) într-un spațiu, așa că `SW65⏎/2` era citit
`T10S65#SW/2`, iar `SW65/2⏎R2` remedierea 2 — „/k” se lipea peste granița de rând (L11 / L13). În plus, JS curăță cu `.trim()` / `\s` (care prind
și NBSP / U+2009), iar SQL / Python nu: `SW65 NBSP /2` și `⇥GAZPET TR10 SW65/2` erau `ok` doar în ecran.

Regula (aceeași în SQL / Python / JS, calculată pe textul **brut**, înaintea curățării, cu clase scrise explicit — nu `\s`, care diferă între replici și
în Postgres depinde de locale: în PGlite prinde și U+0085, U+2000…U+200A, U+2028, U+205F, U+3000):
- formele „/k” se încearcă DOAR dacă textul brut are numai caractere ASCII tipăribile și spațiul simplu (`^[ -~]*$`: U+0020 … U+007E). Spațiile
  simple rămân permise oriunde (`SW 65 / 2`, `  T10SW65/2  `, `T10 - SW - 65 / 2`), ca și literele mici;
- textul care NU trece garda și are „/” urmat de o cifră (orice în afară de litere / cifre între ele: `/[^A-Za-z0-9]*[0-9]`) = `suplimentara_format`
  (nu se ghicește): tab, CR / LF / CRLF, form feed, NBSP, U+2009, U+3000, U+200B, `ſ` — oriunde în text, inclusiv la capete sau între „/k” și rest;
- textul care nu trece garda și NU are „/<cifră>” primește motivul v3.1 (rafinarea „/k” a motivelor — `suplimentara_fara_numar` etc. — se face doar
  pe textul care trece garda): `SW65/⏎` = `format`, ca în v3.1.
- Ce r3 schimbă față de runda 2: DOAR textele care nu trec garda (dovedit pe 60.283 de coduri aleatoare + tabel, SQL / Python / JS): cele cu „/<cifră>”
  devin `suplimentara_format`, celelalte revin la ieșirea v3.1. Față de v3.1 se schimbă tot doar coduri cu „/”. JS = SQL pe tot textul ASCII tipăribil.
- Replica JS folosește pe ramura „/k” curățarea EXACTĂ a SQL-ului (`curataCaSql`: btrim pe spații, upper, prefixul firmei, spațiile ASCII).

| Cod (⏎ = sfârșit de rând, ⇥ = tab) | runda 2 | runda 3 |
|---|---|---|
| `SW65⏎/2`, `SW65␍⏎/2` (CRLF), `SW65/⏎2`, `SW65⇥/2`, `T10SW65/2⏎`, `⏎T10SW65/2`, `TR10⏎TD14 SW65/2`, `T10S65#SW⏎/2` | `ok` `T10S65#SW/2` (…) | `suplimentara_format` |
| `SW65/2⏎R2`, `SW65/2⇥BIS` | `ok` (remediere 2 / BIS) | `suplimentara_format` |
| `SW65 NBSP /2`, `SW65 U+2009 /2`, `⇥GAZPET TR10 SW65/2` | `ok` doar în JS | `suplimentara_format` în toate trei |
| `SW65⏎/0` | `suplimentara_numar` | `suplimentara_format` |
| `SW65/⏎`, `SW65/ NBSP` | `suplimentara_fara_numar` (SQL) | `format` (= v3.1) |

**Divergențe VECHI (v3.1, preexistente pe `main`, NESCHIMBATE ca să nu se schimbe v3.1)** — toate pe coduri FĂRĂ „/”, cu spații ciudate:
- JS ↔ SQL / Python: `⇥GAZPET TR1 S148` (JS taie tabul cu `.trim()` → `T1S148`; SQL / Python: `format`) și `TD NBSP 14 SW1` (JS strânge NBSP → citit;
  SQL / Python: `td_fara_numar`). Importul din dosar refuză oricum codurile cu tab / sfârșit de rând / NBSP / spații duble („spații albe”).
- SQL ↔ Python: `\s` din Postgres prinde și spațiile Unicode de mai sus, Python doar spațiile ASCII (ex. `TD14 U+3000 S 00191A1`: SQL citește, Python
  refuză). Pe ramura „/k” nu contează (garda le exclude); pe v3.1 rămân de decis separat (o aliniere ar schimba v3.1).
Testul de paritate le ține într-o listă EXACTĂ (JS) / le numără separat (Python, doar fără „/<cifră>”); o abatere nouă pică testul.

**Decizie de confirmat de proprietar**: regula `k > nr` → refuz. Pe datele reale k e mic (2, 3) față de nr (61, 65), deci nu le atinge; dar o sudură
suplimentară la începutul tronsonului (`SW1/2`, `SW3/4`) ar fi refuzată și ar ajunge la om. Dacă se vrea altfel (ex. refuz doar pentru `k = nr + 1`),
se schimbă o linie în cele trei replici + cazurile.

## Regula de construcție (paritate)
Formele v1 / v2 / v3 / v3.1 se încearcă **întâi**, cu exact regexurile de azi; ramura v3.2 doar unde v3.1 refuza. Dovezi:
- `scripts/pglite/test_ndt_import_cod_local.mjs`: funcția SQL reală (din migrare) pe `cazuri_cod_sql.json` (248 de cazuri: cele 186 de dinainte,
  **neschimbate**, + 62 noi) + **67500 de coduri generate** (setul v3 + v3.1 de 45000, neschimbat, + 22500 cu „/k”): SQL = Python = JS; **v3.2 = v3.1
  EXACT (jsonb)** pe tot ce v3.1 citește; pe refuzurile v3.1 fără „/” același motiv; câmpurile JS = v3 (fără câmp nou); cheia canonică a TUTUROR
  codurilor acceptate se recitește identic; BIS / NOU pe „/k” înlocuiesc exact cheia „/k”.
- runda 3: tabelul are 287 de cazuri (+39: granițele de rând, CRLF, tab, NBSP, U+2009, U+3000, U+200B, litere non-ASCII care devin ASCII la majuscule: ſ, ı), comparate DIRECT pe toate trei replicile
  (Python = SQL jsonb întreg; JS = SQL stare + motiv + cheie + câmpuri, și pe refuzuri), cu lista exactă a divergențelor vechi; plus două seturi
  separate de câte 5000 (sămânța 20270133): coduri „/k” reale cu un caracter ciudat inserat (toate `suplimentara_format` pe SQL / Python / JS) și
  coduri fără „/” cu un caracter ciudat (v3.2 = v3.1 EXACT). Setul de 67500 rămâne neschimbat.
- runda 4: regula de compatibilitate pe trei clase (secțiunea „Compatibilitate”), tabelul are 289 de cazuri (+2: „/” fără număr pe cod cu traversare),
  plus setul (c) de 5000 de coduri cu „/” fără cifră și un caracter ciudat (v3.2 = v3.1 EXACT).
- `scripts/ctc/ndt_import/test_cod_sudura.py` (cazurile reale T10SW65/2, T10SW61/3, SW 65/2), `src/izoCodSudurav32.test.js`, `src/izoNdtImportDosar.test.js`.

## Consumatorii verificați (SW65/2 ≠ SW65 în fiecare)
- ecranul Buletine NDT: `randArhivaPentruStare` → `starePeSudura`, verificările de confirmare (`cod_dublat`, eliminate), formularul de eliminare
  (înlocuitoarea „SW61/3” e o singură sudură; „TR10 TD14 SW65/2BIS” scrisă cu spații rămâne un cod, ca în v3.1);
- exportul IZO: `randuriPentruStare` → centralizator, `verificaExport` cu sudurile eliminate (cheia `T10S65#SW/2R` rămâne refacere = invalidă);
- importul din dosar: previzualizarea locală + serverul `fn_izo_dosar_plan` / `aplica` (secțiunea 3e din
  `scripts/pglite/test_izometrie_suduri_dosar_local.mjs`: SW65, SW65/2, SW61/3, TD14 SW65/2, S65/2 = rânduri `izo_suduri` distincte);
- `sud_coordonate` (fișierul citit în ecran: „T10SW65/2 x y z”), `codServerDinCheie` (ecranul de coordonate / clase: acum și cheile cu traversare
  `10|1|#SW@TD14`, care până acum ieșeau `null`), `sud_suduri_eliminate`;
- lanțul inventarului și exportul Excel (`Nr_Sudura` = „T10 SW65/2”);
- CTC subtraversări (`sudurePeTraversare`): sudura `#SW@TD14/2` e văzută pe TD14 (marcajul e urmat de „/”, nu de cifră);
- extractorul fără AI (`extrage.py`, neschimbat): „GAZPET TR10 SW 65/2” e UN cod pentru numărător / ancoră / celula de cod; formele „/k” refuzate sunt
  tot ancore (nu se pierd).

## Afișarea pentru om
`afisareCodSudura` (JS) / `afisare_cod` (Python) / `etichetaSudura` (inventar): `T10S65#SW/2` → „T10 SW65/2”, `T10S65#SW@TD14/2` → „T10 TD14 SW65/2”;
seria S rămâne cum e (`T10S65/2`). Exporturile (`codSuduraExport`): codurile cu serie / traversare în forma pentru om („T10SW65/2” → „T10 SW65/2”,
„T10SW65/2R2” → „T10 SW65/2R2”); seria S și codurile necitite **exact cum sunt scrise** în pachet. Forma afișată se recitește în aceeași cheie.

## Migrarea 20270132a
- `fn_sud_cod_normalizeaza` CREATE OR REPLACE (aceeași semnătură, IMMUTABLE, INVOKER, ACL păstrat) + re-normalizarea rândurilor `nepotrivit` din
  `sud_buletin_randuri` pe care v3.2 le citește altfel. NOTICE (r4) cu numerele SEPARATE: „N randuri nepotrivite re-normalizate cu v3.2: A devenite
  ok, B doar motivul (stare nepotrivit neschimbata, restul coloanelor identice), C alt tronson cu sufixul v3.2” + un NOTICE cu tranzițiile
  („motiv format -> suplimentara_fara_numar: 1, ok format -> ok: 3, …”); dacă UPDATE-ul scrie alt număr decât clasificarea, migrarea se oprește.
  Preflight: normalizatorul = EXACT v3.1 (`ee4d7801…`), toate rândurile = v3.1 (altfel refuz, decizie umană); postcondiții: toate = v3.2, cheile
  coordonatelor / sudurilor eliminate identice v3.1 → v3.2 (amprentă pe id).
- **Rândurile `ok` de dinainte rămân octet cu octet (r4)**: preflight-ul ține minte numărul + md5 pe `to_jsonb` al RÂNDULUI ÎNTREG (toate coloanele,
  în ordinea id-ului) pentru rândurile `ok`; postcondiția cere ca rândurile `ok` nescrise de tranzacția livrării (`xmin`) să aibă exact același număr
  + md5, iar rândurile scrise de migrare să fie exact cele re-normalizate (număr total + câte au devenit ok). Un rând `ok` vechi atins — chiar rescris
  cu aceleași valori — oprește migrarea. Mutanți în probă: S14 (re-normalizarea nu scrie nimic → numărătoarea), S15 (`cod_raw` + spațiu pe un rând
  ok: aceeași cheie, dar alți octeți), S16 (rândurile ok rescrise identic), S17 (un rând nepotrivit neschimbat rescris).
- Tiparul 20270125a: gardă, porți, plafon extins 15000 + `--plafon-extins`, amprenta globală L15, lock ACCESS EXCLUSIVE NOWAIT pe
  `sud_buletin_randuri` înaintea verificărilor pe date, starea producției cerută (13 tabele `sud_`, 30 de funcții `fn_sud_`; obiectele CTC nenumărate).
  Înscrisă în `src/amprentaGlobalaL15v2.test.js`.
- **Rebazare pe producția din 03.12.2026 (runda 2):** 20270128a e aplicată (15:28: `sud_impartiri` + `fn_sud_impartire_valida` / `_rezerva` /
  `_salveaza`), deci starea cerută = 13 tabele `sud_` (12 + `sud_impartiri`) și 30 de funcții `fn_sud_` (26 + `fn_sud_drept_buletine` + cele 3 ale
  împărțirii). Preflight-ul cere 20270128a EXACT (amprentele corpurilor și atributele din postcondiția ei, `sud_impartiri` cu RLS nefortat); fără ea
  = refuz. v3.2 NU atinge obiectele 20270128a: amprenta lor completă (corpuri, atribute, ACL, comentarii, coloane, constrângeri, indexuri, politici,
  trigger-e) se calculează în preflight și postcondiția o cere identică — în migrare și în revenire (aceeași expresie, verificată în probă). Ordinea:
  20270132a se aplică DUPĂ 20270128a.
- Revenirea repune v3.1 VERBATIM; refuză cât timp există chei cu „/k” (rânduri `ok`, marcaje de eliminare — cheia sau înlocuitoarele —, coordonate,
  `izo_suduri` neanulate). „/” urmat de literă (`/A1`) nu e numărat.
- Probe: `scripts/pglite/test_izometrie_cod_sudura_v32_local.mjs` (baza = 20270114a … 20270122a + 20270124a + 20270125a + 20270128a livrate ca
  runnerul, cu un rând `sud_impartiri` rezervat care rămâne octet cu octet după migrare și după revenire; migrările
  CTC 20270123a / 20270126a / 20270127a / 20270129a nu se rejoacă — scheletele lor dublează `sud_buletine` / `storage` / `izo_suduri` —, iar proba
  dovedește din textul lor că nu ating nimic `sud_` / `fn_sud_` / `izo_` și nu cheamă normalizatorul), dry-run-ul de clonă
  `supabase/tests/20270132a_izometrie_cod_sudura_v32_dryrun.sql`.
- Pe producție: rândurile cu „SW 65/2” / „SW61/3” (dacă există în buletine confirmate) trec din `nepotrivit` (`format`) în `ok` cu cheile `T10S65#SW/2`;
  numărul exact îl anunță migrarea.

## Ce NU face
- Nu leagă automat sudura suplimentară de sudura de bază (sunt suduri diferite); nu elimină nimic automat.
- Nu citește „/k” fără serie (`65/2`) și nu ghicește `SW65/66`.
