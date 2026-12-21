# Porti de siguranta: garda in runnerul de migrari + alarma (refacerea PR #1378)

Stare: cod + teste locale. **Nimic aplicat.** Migrarea `20270309a` e NEAPLICATA; verificarea periodica NU e programata.
Aplicarea, programarea si orice exceptie de la garda cer acordul owner-ului (registrul de aprobari / „da” direct).

## 1. Ce e o poarta

O functie din schema `public` cu numele `fn_<modul>_porti[_x]_lipsa[_y]()`, fara argumente, care intoarce `text[]`:
lista lipsurilor (`{}` = verde). Azi: Izometrie (`fn_izo_porti_lipsa`, `_e3`, `_e3b`, `_e4`, `_e4b`) si portalul
(`fn_portal_porti_lipsa`, `_1b`, `_f1`, `_f1c`, `_erp`). O poarta noua cu acelasi tipar (ex. `fn_probe_porti_lipsa`) intra
automat, fara nicio lista de intretinut. Tiparul are o singura definitie: `PORTI_RE` in `scripts/livrare_porti.sh`
(acelasi in CHECK-ul din `20270309a`; testul `src/portiGarda.test.js` le compara).

Evaluarea (aceeasi in runner si in baza, octet cu octet): pentru fiecare poarta, lipsurile; plus marcaje pentru ce nu e
verde fara sa fie o lipsa: eroarea portii (`PORTI_GARDA:eroare <cod>: <mesaj>`), rezultat `NULL`, element `NULL`,
supraincarcare / alta forma. Necunoscut nu inseamna verde.

## 2. Garda in runner (`scripts/livrare_migrare.sh`, runda 21)

Mereu activa, pe toate caile. **Regula:** nicio migrare nu trece o poarta din verde in rosu si nu adauga lipsuri noi unei
porti deja rosii. Poarta disparuta, poarta noua rosie, eroare noua = la fel. La abatere: refuz in tranzactie, nimic comis
(codul runnerului 10, mesajul `PORTI_ROSII_NOI: ...` cu poarta si lipsurile noi).

| Cale | Fotografia „inainte” | Comparatia „dupa” |
|---|---|---|
| fara plafon | in tranzactia livrarii, dupa lock + tinta + istoric | imediat dupa migrare, inaintea inregistrarii |
| cu plafon (`--plafon-tranzactie-ms`) | **tranzactie proprie**, pe aceeasi conexiune, inaintea plafonului: nu consuma plafonul | in mesajul unic, imediat dupa migrare |

Pe calea cu plafon, intre fotografie si livrare ramane ~un drum client-server. Daca intre ele se inregistreaza alta
migrare, livrarea se opreste (`PORTI_ISTORIC_SCHIMBAT`, nimic comis; se reia). Comparatia „dupa” ruleaza in plafon,
pentru ca tine lock-urile migrarii (costul ei = cel al portilor; se masoara pe clona).

Portile deja rosii nu blocheaza (se afiseaza `PORTI_INAINTE: ... rosii deja: ...` in jurnalul livrarii) — dar nu pot
primi lipsuri noi. Repararea unei porti trece.

### Exceptia (doar cu acordul owner-ului)

Cand o migrare inroseste intentionat o poarta (ex. calea ERP a portalului schimba drepturile pe care le verifica
portile F1 / F1c, inlocuite de poarta ERP):

```
--permite-porti-rosii fn_portal_porti_lipsa_f1c,fn_portal_porti_lipsa_f1 --motiv-porti-rosii "<acordul owner-ului: data + motiv>"
```

- se dau impreuna, cate o data; numele = porti reale, fara dubluri; motivul: cel putin 10 caractere (fara spatii), cel
  mult 500, fara `$`, backslash sau caractere de control;
- exceptia e EXACTA: o poarta exceptata care nu se inroseste in livrare = refuz (`PORTI_EXCEPTIE_NEFOLOSITA`); o poarta
  neexceptata care se inroseste = refuz;
- motivul si lipsurile acceptate apar in jurnalul livrarii (`PORTI_EXCEPTIE: ...; motiv: ...`).

### Limite declarate

1. Scrierile / DDL care NU trec prin runner intre fotografie si tranzactia plafonata nu sunt vazute de amprenta istoricului.
2. O poarta slabita (rescrisa sa intoarca mai putin) nu e „inrosire”: o prind amprenta globala L15 si review-ul.
3. O poarta care da eroare deja inainte ramane „rosie deja”; schimbarile din ea se vad doar daca eroarea se schimba.
4. Garda e de PROTOCOL (ca L15 v2): un artefact rau-intentionat poate altera tabelele temporare ale sesiunii; nu e autorizatie.

## 3. Alarma (`20270309a`, NEAPLICATA)

- `porti_stare` (o linie pe poarta: verde / rosu / eroare / absenta, lipsuri, `verificat_la`, `rosu_din`) si `porti_jurnal`
  (tranzitiile de stare sau de lipsuri). RLS activ, niciun drept pentru clienti.
- `fn_porti_verifica()`: evalueaza portile si scrie starea + jurnalul. Doar `postgres`.
- `fn_porti_alerte()` / `v_porti_alerte`: Administrator -> Alerte, sursa **„Porti de siguranta”**, doar owner (si in baza).
  Arata portile care nu sunt verzi si „verificarea nu ruleaza” cand ultima verificare are peste 2 ore sau n-a fost niciuna.
  Pana la pornirea verificarii periodice, owner-ul vede tocmai acest rand (necunoscut != verde).

### Pornirea verificarii periodice (pas SEPARAT, cu acordul owner-ului; NU face parte din migrare)

Dupa aplicarea `20270309a` si o rulare manuala reusita (`SELECT * FROM public.fn_porti_verifica();` ca postgres, pe clona
intai), coordonatoarea poate programa, ca postgres:

```sql
SELECT cron.schedule('porti_verifica_15min', '*/15 * * * *', $$SELECT count(*) FROM public.fn_porti_verifica()$$);
```

Oprire: `SELECT cron.unschedule('porti_verifica_15min');`. Revenirea `20270309a` refuza cat timp programarea exista.
La pornire: rand nou in `public.automatizari` + sectiunea din `registru_automatizari` (fisa de mai jos).

### Fisa de securitate (a–e)

- **a. Continut extern citit:** niciunul. Citeste doar catalogul bazei si rezultatul functiilor-poarta (date, nu instructiuni).
- **b. Ce scrie / face:** doar `porti_stare` si `porti_jurnal`. Nu trimite mesaje, nu atinge bani sau drepturi. Garda din runner
  nu scrie nimic permanent (doar obiecte temporare ale sesiunii de livrare, sterse la final).
- **c. Identitate:** `fn_porti_verifica` = INVOKER, executata doar de `postgres` (programarea pg_cron, ca postgres); citirea
  owner-ului = `fn_porti_alerte` DEFINER cu verificarea `fn_sms_e_owner()` (owner-ul din `profiles`, din `auth.uid()`).
  Niciun `service_role`.
- **d. Cine o poate porni:** verificarea — doar `postgres` (fara EXECUTE pentru anon / authenticated / service_role, verificat
  in postconditii); citirea — doar owner-ul (42501 altfel, si la numarare).
- **e. Ce cere confirmare umana:** aplicarea migrarii, programarea periodica, orice exceptie de la garda (`--permite-porti-rosii`),
  golirea tabelelor inaintea unei reveniri. Niciun mesaj catre oameni nu pleaca automat.

## 4. Probe

- `scripts/test_livrare_porti.sh` — forma livrarii (fara baza): optiunile, ordinea fisierelor pe toate caile, verificatorul
  independent al mesajului unic (si cu L15), paritatea cu runnerul de dinainte (diferenta = exact pasii portilor).
- `scripts/probe/proba_porti_garda_pg17_local.sh` — PostgreSQL 17 real, efemer, local: runnerul real pe ambele cai (16 cazuri
  fiecare), plafonul (fotografia nu-l consuma; controlul cu costul ei inauntru pica), golul, alarma (aplicare, drepturi,
  tranzitii, concurenta pe doua sesiuni, paritatea evaluarii, revenire cu / fara date / cu programare, reaplicare).
- `scripts/probe/mutanti_porti_garda.sh` — 6 mutanti ai garzii, fiecare prins de proba pe abaterea lui.
- Pe clona (coordonatoarea): aceeasi garda pe portile REALE (timpul evaluarii in plafon), apply -> rollback -> reapply 20270309a.
