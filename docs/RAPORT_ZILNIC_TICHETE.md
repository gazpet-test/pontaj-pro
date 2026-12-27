# Raport zilnic (/m) — tichetele automate de după salvare

Migrarea `20270323a_raport_zilnic_tichete_rpc` mută pe server ce făcea telefonul după salvarea raportului zilnic: tichetul către mecanic și
problema din „Probleme Parc” pentru utilajele bifate „✕ nefuncțional”, și cererea către Achiziții pentru textul de la „🛒 Aprovizionare
materiale”. Ecranul cheamă `fn_raport_zilnic_tichete(raport_id)` după `fn_raport_zilnic_salveaza` și arată răspunsul; poate rechema funcția
oricând („Reîncearcă tichetele”), fără să dubleze ceva.

## Regulile (aceleași la prima trimitere, la reeditare și la reluare)

| # | Regula |
|---|--------|
| R1 | Doar raportul **zilei de azi** (ora României). O zi trecută se salvează, dar nu deschide / nu schimbă tichete și nici starea utilajelor. |
| R2 | **Idempotență**: (raport, fel, utilaj) deja în evidența `raport_zilnic_tichete` = nimic nou; răspunsul repetă ce s-a făcut atunci (`deja: true`). Unicitatea e în bază (UNIQUE). |
| R3 | Utilajul cu număr de înmatriculare = tichet `defectiune_auto` pe entitatea `auto`; altfel `avarie_utilaj` pe `activ` (ca ecranul Tichete). |
| R4 | Starea din Logistica: **doar** „Functional” devine „Nefunctional”; orice altă stare (In service etc.) e a mecanicului și rămâne. |
| R5 | Tichet nou **doar** dacă utilajul nu are deja un tichet de avarie **deschis** (logistica, `avarie_utilaj` / `defectiune_auto`, entitate `activ` / `auto`, status deschis / in_analiza / programat_service / in_service / atribuit / in_lucru). Un tichet de alt fel (documente lipsă) nu oprește avaria; unul rezolvat / reparat / confirmat / închis / respins = avarie nouă. |
| R6 | Probleme Parc: problemă deschisă pe utilaj = o singură notă „Semnalat din raportul zilnic” pe zi; altfel problemă nouă, legată **doar** de tichetul creat acum (niciodată de un tichet sau o problemă scrise de mână). |
| R7 | Aprovizionare: **o cerere pe raport** — cea din evidență sau, pentru rapoartele de dinaintea migrării, cea legată de raport (`raport_aprovizionare`); textul schimbat la reeditare actualizează descrierea cererii deschise. |
| R8 | Cererea închisă sau ștearsă nu se redeschide și nu se dublează: răspunsul o spune, omul sună la Achiziții. |
| R9 | Responsabilul = implicitul departamentului din `tichete_default_responsabili` (logistica / comercial), dacă are `receive_tichete_<dep>` sau e owner — aceeași sursă ca ecranul Tichete. Lipsă = tichet „deschis” fără responsabil, spus în răspuns. |
| R10 | Utilajul fără fișă în Logistica (adăugat manual) nu primește tichet automat; e listat în răspuns, omul îl deschide din „🎫 Raportare problemă”. |

Autorul tichetelor = contul logat (`auth.uid()`); dreptul = `fn_raport_santier_drept` (owner sau lucrare alocată). Numărul tichetului îl pune
triggerul existent `trg_tichete_numar`.

## Răspunsul

```json
{ "ok": true, "raport_id": 55, "zi": "azi",
  "avarii": [{ "activ_id": 7, "eticheta": "EX01", "tichet": "nou|exista", "tichet_id": 901, "numar_tichet": "TKT-2026-0901", "responsabil": true,
               "problema": "noua|nota|nota_exista", "problema_id": 300, "stare": "Nefunctional", "stare_schimbata": true, "deja": false }],
  "manuale": ["Generator"],
  "aprovizionare": { "stare": "noua|actualizata|neschimbata|inchisa|stearsa|fara|zi_trecuta", "tichet_id": 902, "numar_tichet": "TKT-2026-0902", "responsabil": true } }
```

Pe ecran textul îl face `src/raportZilnicTichete.js` (`mesajTichete`). O eroare a apelului (rețea, drept) lasă raportul salvat și arată
„Reîncearcă tichetele”.

## Probe
- `scripts/pglite/test_raport_zilnic_tichete_local.mjs` — local (PGlite): reguli, drepturi, revenire, mutanți, `entitate_id` bigint și text.
- `scripts/probe/proba_20270323a_concurenta.sh` — pe clonă, două sesiuni reale: același raport din două telefoane; același utilaj din două rapoarte.
- Revenire: `supabase/revenire/20270323a_raport_zilnic_tichete_rpc_ROLLBACK.sql` (refuză dacă evidența are rânduri).
