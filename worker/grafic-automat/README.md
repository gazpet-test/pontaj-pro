# Workerul graficului automat (Ofertare, etapa 2)

Specificația: `docs/ofertare/GRAFIC_AUTOMAT_SPEC.md`; etapa 2 (schema, RPC-urile, costul, fișa de securitate): `docs/ofertare/GRAFIC_AUTOMAT_ETAPA2.md`.

**Stare (09.12.2026):** instalat pe serverul AI (task „Grafic automat worker (Gazpet)”, la 2 minute; `automatizari` id 182) și **OPRIT** din
09.12.2026 13:22 (fișierul `OPRIT`, decizia owner-ului) până la instalarea reparațiilor P1-4 și P2-8 din review-ul adversarial. Migrarea 20270214a e
aplicată; secretul `GRAFIC_WORKER_SECRET` și cheia API dedicată sunt pe server. Repornirea = instalarea commit-ului cu reparațiile (lansatorul nou
+ `cod` actualizat) și ștergerea fișierului `OPRIT`, cu acordul owner-ului.

## Instalarea pe serverul AI (după merge și „da”-ul owner-ului)

Lansatorul `scripts/server/grafic_worker_lansator.py` face o singură preluare (`--o-data`) la fiecare pornire și iese; coada goală = fără apel AI.
1. `C:\ProgramData\Gazpet\grafic-automat\` (ACL fără moștenire: doar contul serverului, SYSTEM, Administrators — lansatorul refuză dacă un grup
   larg are drept de scriere) cu `lansator.py` = copia byte cu byte din main și `cod\` = clonă git a repo-ului făcută cu `-c core.autocrlf=false`
   (fișierele trebuie să fie identice byte cu byte cu blob-urile din commit), pe commit-ul din main care conține workerul; actualizarea = pas
   deliberat: `git -C cod fetch origin main` + `checkout <commit>`. Dosarul `cod` nu primește `npm install` (workerul nu are dependențe externe).
   **Risc acceptat (owner, 09.12.2026, după review Jakarinos r3):** lansatorul prinde deriva (cod editat, fișiere în plus, alt commit, drepturi
   lărgite pe SID-uri, legături / junction pe cale), dar NU poate autentifica proveniența față de cineva care are deja drept de scriere în
   dosar (contul serverului, administratori): acela poate schimba și lansatorul, și copia locală a lui `origin/main`. Protecția reală =
   drepturile dosarului + cine face `fetch`-ul.
2. Secretele în `C:\Users\Gazpet-Ai\.secrete\`: `grafic_worker_secret.txt` (scripts/server/secret_nou.sh) și `grafic_anthropic_api_key.txt` (cheia dedicată).
3. Proba: `python -I -B lansator.py --proba` (verifică tot, nu pornește workerul).
4. Task-ul: `bash scripts/server/task_nou.sh "Grafic automat worker (Gazpet)" C:/ProgramData/Gazpet/grafic-automat/lansator.py 2`.

Oprire de urgență: fișierul `OPRIT` în dosar. Lansatorul nu mai pornește nimic, iar o rulare deja pornită îl vede înaintea fiecărei rezervări de
apel AI, chiar înaintea fiecărui HTTP și înaintea salvării rezultatului (P1-4): apelul aflat deja la API se termină și se decontează, următorul
nu mai pleacă, iar rezultatul generat nu se mai salvează — cererea se închide cu „eroare” (oprire manuală), fără regenerare plătită la repornire.
Fereastra rămasă (declarată): `OPRIT` pus între ultima verificare și COMMIT-ul salvării; include așteptarea lock-urilor și reluările RPC-ului,
deci nu e garantat scurtă — rezultatul salvat atunci e cel normal (cererea poate ajunge în coadă; o oprești din ERP înainte de a șterge `OPRIT`). Jurnalul: `jurnal\grafic_AAAALL.log`.

## Supravegherea (review adversarial P2-8)

- **Fiecare rulare** lasă `stare.json` în dosar (ora, rezultatul `in_lucru` cât rulează workerul, apoi `ok` / `oprit` / `refuz` / `fara_jurnal` /
  `eroare_worker` / `timeout` / `eroare_lansator`, detaliul fără secrete, commit-ul, ora ultimului `ok`). Workerul iese cu 1 și când cererea se
  închide cu „eroare” (API refuzat / ocupat, cost necunoscut, ieșire invalidă…), cu 3 când a văzut `OPRIT`, deci un eșec nu apare „ok”. Codul de ieșire al lansatorului e 1 la refuz / eroare / limită de timp,
  deci se vede și în Task Scheduler („Last Run Result”). Fără jurnal scriibil, workerul nu pornește.
- **Verificarea independentă** (doar citește): `python -I -B -X utf8 scripts\server\grafic_worker_verifica.py` → `OK` / `OPRIT` (cod 0) sau
  `ALERTĂ …` (cod 1) când task-ul nu mai rulează (> 10 min), ultima rulare a eșuat sau nu există niciun `ok` în ultimele 30 de minute.
  Propunere: o rulează rutina zilnică a sesiunii coordonatoare și raportează în chat orice `ALERTĂ` (canalul de alertă nu trimite nimic în afară).
- **Progresul cozii** (nu se vede din fișier) — interogare doar-citire, pentru aceeași rutină:
  ```sql
  SELECT id, licitatie_id, stare, cerut_la, preluat_la, actualizat_la FROM public.ofertare_grafic_coada
   WHERE (stare = 'in_coada' AND actualizat_la < now() - interval '15 minutes')
      OR (stare IN ('genereaza', 'calculeaza') AND preluat_la < now() - interval '50 minutes')
      OR (stare = 'verifica' AND actualizat_la < now() - interval '3 days')
      OR (stare = 'eroare'   AND actualizat_la > now() - interval '1 day')
   ORDER BY actualizat_la;
  ```
  Orice rând = alertă: cerere care așteaptă fără să fie preluată de 15 minute (de la ultima schimbare: o recoadare legitimă nu alertează imediat),
  preluare blocată peste limita de 45 de minute, cerere închisă cu „eroare” în ultima zi (inclusiv oprirea prin OPRIT: se vede în `nota`), sau versiune care stă în
  `verifica` (etapa 3 nu e livrată: o cerere din `verifica` se oprește manual pentru a permite o cerere nouă pe aceeași licitație).

## Rulare manuală (pe serverul AI, după aprobare)

```
node worker/grafic-automat/main.mjs            # bucla: o cerere odată; coada goală → pauză (GRAFIC_PAUZA_S, implicit 60 s)
node worker/grafic-automat/main.mjs --o-data   # o singură preluare (proba pe licitația de test), apoi iese
```

Variabile de mediu (doar numele; valorile NU stau în repo, în jurnale sau în mesaje) — vezi `.env.example`:
`GRAFIC_SUPABASE_URL`, `GRAFIC_SUPABASE_ANON_KEY`, `GRAFIC_WORKER_SECRET`, `GRAFIC_ANTHROPIC_API_KEY`, opțional `GRAFIC_MODEL`, `GRAFIC_PAUZA_S`.

SIGINT / SIGTERM: termină cererea curentă și iese. O cerere întreruptă (proces oprit) nu se pierde: termenul preluării expiră în BD, iar următoarea
preluare o reia sau, dacă era un apel AI în zbor, o închide cu „cost necunoscut” (fără reîncercare plătită automată).

## Teste

```
npx vitest run worker/grafic-automat          # 78 de teste: costul (+ paritate), schema, RPC, generatorul (API simulat), workerul (motorul real)
node scripts/pglite/test_ofertare_grafic_coada_local.mjs   # migrarea pe PGlite 0.4 (.tmp/pglite), 123 de verificări, 35 de mutanți
```
