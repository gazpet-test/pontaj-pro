# Service pe TREPTE — utilaje pe senile (faza 1)

Decizia owner-ului (18.12.2026): nu plan separat pe fiecare componentă, ci **trepte fixe de service, cumulative**, calculate din orele utilajului.
Lista operațiilor pe treaptă e **dată** (șablon în BD), nu cod, și e **orientativă** până o confirmă șeful de parc.

| Treaptă | Ce se face (orientativ) |
|---|---|
| 500 h | ulei + filtru motor, filtre motorină + separator, gresare (și coroana de rotire) |
| 1000 h | tot de la 500 + filtru hidraulic retur + pilot, ulei reductor rotire, ulei reductoare marș stânga + dreapta, aerisitor hidraulic |
| 2000 h | tot de la 1000 + filtre aer, sită rezervor hidraulic, antigel |
| 4000–5000 h | ulei hidraulic complet (intervalul se alege pe linia șablonului) |
| 250 h, o singură dată | primul schimb la reductoarele de marș și de rotire (utilaj nou / după reparația reductoarelor) |

Treapta unui service = nivelul cel mai mare care o divide: 500, 1000, 1500 (= 500), 2000, 2500 (= 500), 3000 (= 1000), 4000 (= 2000)…

## Ce vede omul (Logistică → Service → „🪜 Trepte”)
- **De făcut**: utilajele depășite (orele au trecut de treaptă, sau au restanțe, sau rodajul e depășit) și cele aproape (cel mult 50 h).
- **Ore necunoscute**, **La zi**, **Fără bază**: utilajele fără istoric cunoscut stau separat și **nu** dau alertă (nu se înroșește parcul în prima zi).
- **Service &lt;treaptă&gt;**: fișa cu operațiile treptei **pre-bifate**; mecanicul scrie orele de la contor și debifează ce n-a făcut. Nebifatul
  rămâne **restanță** pe utilaj (alertă) până la un service care îl bifează. Pozele sunt opționale (din fișa creată).
- **Plan**: șablonul pus pe utilaj de un om cu drept de Logistică, cu **baza** = ultima treaptă făcută sigur și sursa ei (fișă, factură, inventar).

## Model de date (migrarea `20270302c`, neaplicată)
- `logistica_ment_sabloane` (clasă, versiune, stare orientativ → confirmat → retras, pasul 500 h) și `logistica_ment_sablon_linii`
  (operația = `logistica_service_itemi_preset.id`; `ciclic` la N ore sau `o_singura_data` = rodaj). Liniile se schimbă doar cât șablonul e orientativ.
- `logistica_ment_asignari`: un plan activ pe utilaj (bază, rodaj, versiune pentru CAS); schimbarea bazei / șablonului = rând nou (restanțele vechi
  nu se mai urmăresc), schimbarea rodajului = același rând.
- `logistica_ment_servicii` + `logistica_ment_efectuari`: fiecare service (legat de fișa creată) și fiecare operație așteptată — `facut` (cu ID-ul
  intrării din fișă) sau `nefacut` (restanță). Fișa cu service pe trepte nu se mai poate șterge (FK fără CASCADE).
- Calculul (o singură definiție): `fn_ment_treapta_tinta`, `fn_ment_eticheta`, `fn_ment_asteptate`, view-ul `v_ment_trepte_stare`.
- RPC-uri: `fn_ment_propunere` (citire), `fn_ment_asignare_salveaza`, `fn_ment_service_finalizeaza` (atomic: fișa + intrările + evidența + baza).
- Alerte: `v_logistica_alerte_globale` primește CTE-ul `trepte_service` (un rând pe utilaj, tip `revizie_ore`, `critic` = depășit / restanțe,
  `urgent` = cel mult 50 h); utilajele cu plan și bază ies din alertele vechi pe fișe (filtrul e în **toate** cele 3 CTE-uri vechi).
  Declarația tehnică, pagina QR și TV-ul citesc rândul fără schimbări.
- md5 al definiției view-ului de alerte: vechi `f4abd58fbf7db4c9da09eb17300e5a78` (dump-ul clonei 177 — de confirmat pe producție),
  nou `db2838940bd1921b49d3eee75cd9a1f4` (PG 17.5).

## Drepturi
- Service pe trepte (propunere, finalizare): owner sau `logistica` / `logistica.service` cu admin / editor.
- Planul utilajului (baza = afirmație despre istoric): owner sau `logistica` / `logistica.active` cu admin / editor.
- Citire: orice cont logat; `service_role` (pagina QR). `anon`: nimic.

## Livrare
1. Migrarea + revenirea (`supabase/revenire/…_ROLLBACK.sql`, refuză cu date) — proba pe clonă: `scripts/probe/proba_20270302c_mentenanta_trepte.sh`.
2. Șablonul orientativ: `scripts/logistica/20270302c_sablon_senile_orientativ.sql` (previzualizare → „da” → aplicare), **după** confirmarea șefului de parc.
3. Planurile pe utilaje: din ecran, de oameni (nu automat).

Proba locală: `node scripts/pglite/test_logistica_mentenanta_trepte_local.mjs` (aplicare, drepturi, calcul, service, rodaj, revenire, 26 de mutanți).
