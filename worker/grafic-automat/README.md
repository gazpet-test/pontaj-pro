# Workerul graficului automat (Ofertare, etapa 2)

Specificația: `docs/ofertare/GRAFIC_AUTOMAT_SPEC.md`; etapa 2 (schema, RPC-urile, costul, fișa de securitate): `docs/ofertare/GRAFIC_AUTOMAT_ETAPA2.md`.

**NU e pornit.** Migrarea 20270214a e aplicată (09.12.2026) și secretul `GRAFIC_WORKER_SECRET` e creat (09.12.2026); pornirea mai cere cheia API
dedicată, merge-ul și acordul owner-ului.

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

Oprire de urgență: fișierul `OPRIT` în dosar (lansatorul nu mai pornește nimic). Jurnalul: `jurnal\grafic_AAAALL.log`.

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
