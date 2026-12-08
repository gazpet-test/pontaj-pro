# Workerul graficului automat (Ofertare, etapa 2)

Specificația: `docs/ofertare/GRAFIC_AUTOMAT_SPEC.md`; etapa 2 (schema, RPC-urile, costul, fișa de securitate): `docs/ofertare/GRAFIC_AUTOMAT_ETAPA2.md`.

**NU e pornit.** Pornirea cere aplicarea migrării 20270214a, secretul `GRAFIC_WORKER_SECRET` în Vault, cheia API dedicată și acordul owner-ului.

## Rulare (pe serverul AI, după aprobare)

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
