# Codul de sudură v3.4 — seria „SCP”

Migrarea `20270229c_izometrie_cod_sudura_v34` (NEAPLICATĂ; aplicarea doar cu „da”-ul owner-ului). Cerere: cartea tehnică Lot 1, 17.12.2026
(`docs/izometrie/COD_SUDURA_V34_CERERE.md`, PR #1434). Codurile de mai jos sunt forme, nu date.

## Problema

Pachetul final al unui tronson conține două suduri scrise `T4SCP1` și `T4SCP2`. Buletinele lor NDT le scriu `GAZPET TR4 SCP1` și `GAZPET TR4 SCP2`.
Normalizatorul v3.3 le refuza (`format`) în toate formele.
- „📥 Import suduri (dosar)” le marca `indicativ necitit`, blocant: dosarul tronsonului nu se putea reface după înlocuirea pachetului.
- La verificarea buletinelor ieșeau „nepotrivit”.
- `coduriDinPachete` le număra la „nerecunoscute”.

## Regula v3.4 (forma minimă)

| Scris | Cheie | Serie | Sufix | Remediere | Afișat |
|---|---|---|---|---|---|
| `T4SCP1`, `TR4 SCP1`, `GAZPET TR4 SCP1`, `T4 SCP 1` | `T4S1#SCP` | SCP | `#SCP` | 0 | `T4 SCP1` |
| `T4SCP1R` | `T4S1#SCP` | SCP | `#SCP` | 1 | `T4 SCP1R` |
| `GAZPET TR4 SCP1R2` (R2…R9) | `T4S1#SCP` | SCP | `#SCP` | 2 | `T4 SCP1R2` |
| `T4S1#SCP` (cheia citită înapoi) | `T4S1#SCP` | SCP | `#SCP` | 0 | `T4 SCP1` |

- **Cheia `T4S1#SCP` ≠ `T4S1`.** Diferența e obligatorie: sudura 1 de pe traseu (`T4S1`) e în același pachet.
- **Doar cu tronsonul scris**, ca la v3.3. Forma scurtă `SCP1` rămâne refuzată (`format`).
- **Remedierea** urmează regula tuturor seriilor: `R` = prima, `R2`…`R9` = a n-a, pe aceeași cheie. `R0` / `R1` = `remediere_ambigua`.
- **Rămân refuzate, ca azi:**
  - cu `format`: litera după număr (`SCP1A`), sudura suplimentară `SCP1/2`, `BIS` / `NOU`, `SC<nr>`, `SP<nr>`, `SSCP<nr>`, `SCP` fără număr,
    `R` cu două cifre;
  - cu `numar`: `SCP0`;
  - cu `serie_ambigua` (motivul v3.3): `#SC` / `#SCPX` în cheie.

**De ce forma minimă** (decizia la cod, cererea lăsând-o deschisă). Singurele coduri reale sunt `SCP<nr>`, eventual remediate. Fiecare sufix în plus
(literă, `/k`, `BIS` / `NOU`, traversare `TD`) ar fi gramatică nouă fără niciun exemplu de verificat, în trei implementări. Dacă apare un cod real
cu un astfel de sufix, el rămâne refuzat vizibil (`format`, „indicativ necitit”) și se adaugă într-o versiune următoare, pe tiparul de aici. Nu
se citește greșit. Remedierea e inclusă fiindcă o sudură „CP” se poate remedia ca oricare alta, iar regula ei e deja aceeași pentru toate
seriile.

## Paritate și compatibilitate

Ramura v3.4 se încearcă după ramura v3.3 și e **disjunctă** de tot ce citeau v1…v3.3:
- după „S” urmează „CP”: nu o cifră, nu A / W / R, nu X;
- `#SCP` nu e `#S[AWR]` și nici `#SXNOU`.

Pe orice alt cod, ieșirea jsonb rămâne EXACT v3.3. Nu se adaugă niciun câmp.

Aceeași regulă în trei locuri: SQL `fn_sud_cod_normalizeaza`, Python `scripts/ctc/ndt_import/cod_sudura.py`, JS `src/lib/izoNdt.js`. JS citește pe
textul curățat ca SQL-ul. Pe lângă normalizator, s-au extins cu seria `SCP`:
- afișarea cheii: `afisareCodSudura` și `afisare_cod`;
- cheia serverului ↔ ecran: `cheieDinServer` în `src/izoBuletineNdtLogica.js`, `codServerDinCheie` în `src/izoCoordonateClaseLogica.js`;
- sudurile eliminate: `cheiEliminate`.

În `cheieDinServer` și `codServerDinCheie` s-a adăugat și seria `SX` (v3.3). Până acum, o cheie `T10S1#SXNOU` venită de la server era întoarsă
`null` în aceste două locuri: buletinele și coordonatele n-o legau de sudura ei.

Probe:
- **Paritate:** `scripts/pglite/test_ndt_import_cod_local.mjs`. Rulează SQL v3.4 lângă v3.3 și v3.2. Pe tabel, pe setul generat de 67.500, pe
  granițe, pe setul v3.3 și pe un set v3.4 de 9.000 verifică:
  - v3.4 = v3.3 EXACT, în afara formelor `SCP`;
  - pe formele `SCP`, v3.3 refuza;
  - Python = SQL, JS = SQL;
  - cheia recitită e identică, iar exportul recitit dă aceeași cheie și aceeași remediere.

  Rezultat: ~98.600 de coduri = v3.3 EXACT; 922 de forme `SCP` citite ok (232 cu remediere); 0 diferențe.
- **Ecran:** `src/izoCodSudurav34.test.js` (import din dosar, `coduriDinPachete`, cheia serverului, afișare și export).
- **Python:** `scripts/ctc/ndt_import/test_cod_sudura.py` (seria `SCP` în tabelul de cazuri).

## Migrarea

Pe tiparul 20270229a (r7): marcajul runnerului, plafonul extins de 15.000 ms și amprenta globală L15. Lock-urile, toate NOWAIT și ținute până la
COMMIT, se iau **înaintea** datelor:
1. `sud_buletin_randuri` ACCESS EXCLUSIVE;
2. `sud_buletine` și `executie_tronsoane` EXCLUSIVE. Funcțiile care normalizează și scriu așteaptă astfel înainte de normalizare.

Gărzile:
- normalizatorul de azi trebuie să fie EXACT v3.3 (md5 `79fc65aa…`);
- niciun rând `ok` nu are deja text în forma `SCP`;
- toate rândurile = normalizatorul v3.3 (o trecere completă);
- amprenta tuturor obiectelor `sud_` / `fn_sud_` (fără normalizator) e identică înainte și după;
- re-normalizarea atinge DOAR rândurile `nepotrivit` care se citesc altfel; rândurile `ok` rămân octet cu octet;
- cheile din `sud_coordonate` / `sud_suduri_eliminate` se recitesc identic.

Corpul nou are md5 `13699c38…`.

Revenirea, `supabase/revenire/20270229c_izometrie_cod_sudura_v34_ROLLBACK.sql`:
- repune corpul v3.3 verbatim;
- refuză cât timp există chei `#SCP` în date: rânduri de buletin `ok`, marcaje de eliminare, coordonate, suduri Izometrie, inclusiv cele anulate;
- readuce rândurile `nepotrivit` la ieșirea v3.3.

**Citirea fișierelor de dosar se face în browser.** Migrarea singură nu deblochează ecranul: trebuie și PR-ul îmbinat și publicat (lecția v3.3).

## Ordinea cu datele

1. v3.4 pe producție și ecranul publicat.
2. Înlocuirea pachetului tronsonului (plan aprobat separat) și, în aceeași zi, re-importul dosarului de suduri.
3. Încărcarea și confirmarea celor două buletine.
