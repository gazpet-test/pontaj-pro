# Codul de sudură v3.3 — sudurile NOI de pe T10 („/<L>NOU”, „SX<nr>NOU”)

Migrarea `20270229a_izometrie_cod_sudura_v33` (NEAPLICATĂ; aplicarea doar cu „da”-ul owner-ului). Cerere: cartea tehnică Lot 1, 16.12.2026 (varianta A, cheile confirmate de coordonatoare).

## Problema
Fișierul de suduri T10 și buletinele NDT (434 / 435, 504 / 505) scriu patru suduri noi ca `T10S82/ANOU`, `T10SX1NOU`, `T10SX2NOU`, `T10SX3NOU`. Normalizatorul v3.2 le refuza (`format`):
- „📥 Import suduri (dosar)” le marca `indicativ necitit`, blocant;
- la verificarea buletinelor ieșeau „nepotrivit”.

## Regula v3.3
Formele se citesc doar cu tronsonul scris și doar cu NOU.

| Scris | Cheie | Serie | Sufix | Înlocuiește |
|---|---|---|---|---|
| `T10S82/ANOU` | `T10S82/ANOU` | S | `/ANOU` | `T10S82/A` |
| `T10SX1NOU` | `T10S1#SXNOU` | SX | `#SXNOU` | `T10S1#SX` |
| `T10S1#SXNOU` (cheia citită înapoi) | `T10S1#SXNOU` | SX | `#SXNOU` | `T10S1#SX` |

- **Litera după „/”:** o singură literă, oricare în afară de R, fiindcă R înseamnă remediere.
- **Afișare și export:** `T10 SX1NOU`, la fel ca seriile SA / SW / SR. Forma afișată se recitește în aceeași cheie.
- **Rămân refuzate, ca azi:** `SX<nr>` fără NOU, `SX<nr>BIS`, remedierea după NOU, `/RNOU`, `/A1NOU`, formele scurte fără tronson.

## Paritate și compatibilitate
Ramura v3.3 se încearcă prima, după testul „gol”. Este disjunctă de tot ce citea v3.2: orice text care se potrivește aici era refuzat de toate ramurile v1…v3.2. Pe orice alt cod, ieșirea jsonb e EXACT v3.2, fără niciun câmp nou.

Aceeași regulă e implementată în trei locuri:
- SQL: `fn_sud_cod_normalizeaza`;
- Python: `scripts/ctc/ndt_import/cod_sudura.py`;
- JS: `src/lib/izoNdt.js`, unde citirea se face pe textul curățat ca SQL-ul (`curataCaSql`).

Probe:
- **Paritate:** `scripts/pglite/test_ndt_import_cod_local.mjs`. Rulează SQL v3.3 lângă v3.2 și verifică „v3.3 = v3.2 EXACT” pe tabel, pe setul generat de 67.500, pe granițe și pe un set v3.3 de 9.000. Formele v3.3 au ieșirea scrisă independent în test. Replicile Python / JS = SQL. Cheile se recitesc identic, iar exportul se recitește.
- **Ecran:** `src/izoCodSudurav33.test.js`.

## Migrarea
Aceleași gărzi ca la 20270132a:
- marcajul runnerului, plafonul, amprenta globală L15 și lock-ul înaintea datelor;
- normalizatorul de azi trebuie să fie EXACT v3.2 (md5 `528957e2…`);
- amprenta tuturor obiectelor `sud_` / `fn_sud_` (fără normalizator) e identică înainte și după;
- re-normalizarea atinge DOAR rândurile `nepotrivit` care se citesc altfel; rândurile `ok` rămân octet cu octet;
- cheile din `sud_coordonate` / `sud_suduri_eliminate` se recitesc identic;
- porțile Izometrie sunt verzi înainte și după.

Revenirea, `supabase/revenire/20270229a_izometrie_cod_sudura_v33_ROLLBACK.sql`:
- repune corpul v3.2 verbatim;
- refuză cât timp există chei v3.3 în date;
- readuce rândurile `nepotrivit` la ieșirea v3.2.
