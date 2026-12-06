# scripts/wa — jurnalul WhatsApp în BD și colectorul (migrarea 20270209a)

Specificația: `docs/wa/CONTINUITATE_WHATSAPP.md`. Scripturile WhatsApp propriu-zise (trimitere, citire, descărcare) stau **în afara repo-ului**, pe server;
aici e doar ce pot chema ele ca să scrie / citească starea în BD, plus colectorul independent de Claude. Nimic de aici nu trimite mesaje.

## Fișiere
- `wa_jurnal.py` — modulul de jurnalizare: ajutătoare pure (aceeași regulă ca funcțiile SQL `public.wa_*`: numărul canonic, textul canonic + sha256, noaptea
  22–07 Europe/Bucharest fără tzdata), apelurile funcțiilor de server `wa.srv_*`, stratul de conexiune, un CLI mic pentru scripturile shell / vechi.
- `wa_colector.py` — colectorul: la fiecare trecere mătură lacătele expirate în `expediere` (devin `incert`), ia lista albă (`wa.srv_lista_alba`), deschide fiecare
  conversație (după număr, verifică antetul), citește ultimele N mesaje (fereastră suprapusă), le scrie într-un lot (deduplicare în BD), apoi — DOAR după persistare
  — salvează reperul (`wa.srv_colectare_stare`). Dacă reperul anterior nu e în fereastră, recitește de 3×; dacă tot nu, semnalează golul în BD.
- `test_wa_jurnal.py`, `test_wa_colector.py` — fără BD, fără WhatsApp: `python -m unittest discover -s scripts/wa -p "test_*.py"`.

## Conexiunea (fără secrete în repo)
- `WA_DB_DSN` = `postgresql://wa_colector@<host>:<port>/postgres` (**fără parolă**; modulul refuză un DSN cu parolă). Parola stă în `pgpass` (`PGPASSFILE` sau
  locația implicită libpq), pusă de coordonator după `ALTER ROLE wa_colector PASSWORD '…'`.
- Driverul: `psycopg` (v3) sau `psycopg2` dacă sunt instalate în interpretorul folosit; altfel `psql` din PATH (sau `WA_PSQL=<cale>`), cu variabile `-v` și `:'var'`
  (fără interpolare de text în SQL). Rolul `wa_colector` n-are drepturi pe tabele: doar `EXECUTE` pe `wa.srv_*`.
- Browserul (doar colectorul): `WA_CDP_OWNER` / `WA_CDP_ASISTENT` = portul CDP (loopback) al Edge-ului fiecărui cont. Fără valori implicite: un cont fără port e
  sărit și semnalat (`FARA_CITITOR`).

## Protocolul trimiterii (ce adaugă scriptul de trimitere existent)
```
python -I -X utf8 scripts/wa/wa_jurnal.py cheie-noua                      → {"ok": true, "cheie": "<uuid>"}   (o cheie pe INTENȚIE; la reîncercare aceeași)
python -I -X utf8 scripts/wa/wa_jurnal.py pune --cheie <uuid> --cont asistent --contact <id> --fir <id> --text-file msg.txt
     → {"ok": true, "stare": "queued", "existent": false}  |  {"ok": false, "cod": "CONFLICT_CHEIE"}  (oprire)
python -I -X utf8 scripts/wa/wa_jurnal.py preia --cheie <uuid> --executor "<nume proces>" [--secunde 300] [--noapte-acord "<acordul owner-ului>"]
     → {"ok": true, "generatie": N, "numar": "…", "eticheta_wa": "…", "text": "…"}  |  OCUPAT / TERMINAL / NOAPTE / INCERT_EXPIRAT (oprire)
  … dry-run în browser cu textul primit …
python -I -X utf8 scripts/wa/wa_jurnal.py marcheaza --cheie <uuid> --generatie N --stare dry_run_ok --rezultat "DRY_RUN_OK"
python -I -X utf8 scripts/wa/wa_jurnal.py marcheaza --cheie <uuid> --generatie N --stare expediere          ← IMEDIAT înainte de Enter
  … Enter …
python -I -X utf8 scripts/wa/wa_jurnal.py marcheaza --cheie <uuid> --generatie N --stare sent --rezultat "SENT_OK" [--ora <iso>] [--cheie-sursa <data-id>]
     sau --stare failed (ABORT_* înainte de Enter / semnul roșu după)  sau --stare incert (fără bifă, timeout, excepție)
```
Clasificarea codurilor scriptului e în `wa_jurnal.clasifica_rezultat_trimitere(cod, dupa_enter)`: după Enter, orice altceva decât `SENT_OK` / `ABORT_SEND_FAILED` e
**incert** (nu se retrimite; owner-ul rezolvă din ecran). `GENERATIE_VECHE` = lacătul a fost repreluat de alt executor: nu se mai marchează nimic.
Contul din scripturile vechi (`WA_CONT=razvan|milmoi`) se traduce cu `wa_jurnal.cont_din_wa_cont` (owner / asistent).

## Colectorul pe server
```
python -I -X utf8 scripts/wa/wa_colector.py --o-data [--n 40] [--doar-cont asistent]     # o trecere (Task Scheduler, la 5–10 minute)
python -I -X utf8 scripts/wa/wa_colector.py --interval 300                                 # buclă
```
Ieșirea: o linie JSON pe conversație (numărători, coduri; **niciodată textul mesajelor**). Pornirea pe server, parola rolului și programarea sunt pașii
coordonatorului, după aplicarea migrării. Efect secundar cunoscut: deschiderea conversației marchează mesajele ca citite în WhatsApp.

## Securitate
- Ce se citește din WhatsApp e **conținut extern**: se stochează ca date; nimic de aici nu îl interpretează, nu îl execută, nu îl trimite mai departe.
- Colectorul nu scrie în casetă, nu apasă Enter, nu descarcă, nu apasă Escape (tab-ul poate fi comun cu alte unelte).
- Textele către BD trec prin parametri (psycopg) sau prin variabile psql (`-v` + `:'var'`), niciodată concatenate în SQL.
