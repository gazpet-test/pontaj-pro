# Porti de siguranta: garda in runnerul de migrari + alarma (refacerea PR #1378)

Stare: cod + teste locale. **Nimic aplicat.** Migrarea `20270309a` e NEAPLICATA; verificarea periodica NU e programata.
Aplicarea, programarea si orice exceptie de la garda cer acordul owner-ului (registrul de aprobari / „da” direct).

## 1. Ce e o poarta

O functie din schema `public` cu numele `fn_<modul>_porti[_x]_lipsa[_y]()`, fara argumente, care intoarce `text[]`:
lista lipsurilor (`{}` = verde). Azi: Izometrie (`fn_izo_porti_lipsa`, `_e3`, `_e3b`, `_e4`, `_e4b`) si portalul
(`fn_portal_porti_lipsa`, `_1b`, `_f1`, `_f1c`, `_erp`). O poarta noua cu acelasi tipar (ex. `fn_probe_porti_lipsa`) intra
automat, fara nicio lista de intretinut. Tiparul are o singura definitie: `PORTI_RE` in `scripts/livrare_porti.sh`
(acelasi in CHECK-ul din `20270309a`; testul `src/portiGarda.test.js` le compara).

Evaluarea (aceeasi in runner si in baza, octet cu octet): pentru fiecare NUME de poarta, prezenta lui si lipsurile; plus
marcaje pentru ce nu e verde fara sa fie o lipsa: eroarea portii (`PORTI_GARDA:eroare <cod>` — doar codul SQLSTATE, fara
textul brut al erorii; diagnosticul = apelul direct al portii), rezultat `NULL`, element `NULL`, supraincarcare / alta
forma / poarta VOLATILE (o poarta trebuie sa fie STABLE, ca evaluarea sa citeasca un singur snapshot). Necunoscut nu
inseamna verde.

## 2. Garda in runner (`scripts/livrare_migrare.sh`, runda 21)

Mereu activa, pe toate caile. **Regula:** nicio migrare nu trece o poarta din verde in rosu si nu adauga lipsuri noi unei
porti deja rosii. Poarta disparuta, poarta noua rosie, eroare noua = la fel. La abatere: refuz in tranzactie, nimic comis
(codul runnerului 10, mesajul `PORTI_ROSII_NOI: ...` cu poarta si lipsurile noi).

| Cale | Fotografia „inainte” | Comparatia „dupa” |
|---|---|---|
| fara plafon | in tranzactia livrarii, dupa lock + tinta + istoric | imediat dupa migrare, inaintea inregistrarii |
| cu plafon (`--plafon-tranzactie-ms`) | **tranzactie proprie**, pe aceeasi conexiune, inaintea plafonului: nu consuma plafonul | in mesajul unic, imediat dupa migrare |

Fotografia si amprenta istoricului (`supabase_migrations.schema_migrations`) se iau in ACEEASI instructiune, deci din
acelasi snapshot; la fel evaluarea „dupa”. Daca intre cele doua evaluari se inregistreaza alta migrare (oricine ar livra-o),
livrarea se opreste (`PORTI_ISTORIC_SCHIMBAT`, nimic comis; se reia). Inaintea evaluarii „dupa” ruleaza triggerele amanate
(`SET CONSTRAINTS ALL IMMEDIATE`), ca efectele lor sa fie vazute. Un trigger amanabil (ne-intern) care ar reamana
evenimente ar lasa efecte dupa verificare, iar nici textul functiei, nici dependentele ei nu se pot fixa sigur. Regula se
sprijina pe faptul de baza: un eveniment amanat al unui trigger ne-intern exista DOAR daca tabelul lui a fost scris in
tranzactie. Deci, dupa golire, livrarea e refuzata (`PORTI_REAMANARE`) daca a scris (direct sau prin alte triggere, inclusiv
in timpul golirii) in vreun tabel cu trigger amanabil propriu — numaratorile tranzactiei curente (`pg_stat_get_xact_*`).
Contoarele trebuie sa fi mers pe TOATA tranzactia: `track_counts` e parametru de superuser, deci il pot schimba doar
superuser-ii si rolurile cu drept explicit pe el. Cand exista triggere amanabile proprii, refuz `PORTI_FARA_CONTOARE`
(verificat la fotografie si dupa migrare) daca: valoarea nu e `on`; ORICE rol are drept explicit pe `track_counts` (ACL-ul
parametrului nu e gol — un rol atins prin `SET ROLE`, fara mostenire, nu poate ocoli asa ceva); sesiunea poate deveni, pe
orice cale de apartenenta, un superuser; vreo functie are `track_counts` in configuratie. Un drept sau o apartenenta de
superuser se pot acorda doar de un superuser, deci nu apar si nu dispar in tranzactie fara cod privilegiat. Simpla existenta
a unui trigger amanabil nu blocheaza nimic. Triggerele interne amanabile (FK / UNIQUE) sunt ale PostgreSQL si nu reamana. Comparatia „dupa” ruleaza in plafon, pentru ca tine
lock-urile migrarii (costul ei = cel al portilor; se masoara pe clona).

**Scriitorii coordonati:** doar livrarile prin runner tin lock-ul consultativ pana la COMMIT. CLI-ul, `apply_migration` sau
DDL-ul manual NU sunt blocate: garda le vede doar daca inregistreaza o migrare intre cele doua evaluari sau daca efectul lor
apare in evaluarea „dupa”.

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

1. Scrierile / DDL NEINREGISTRATE in istoric, comise intre cele doua evaluari, nu sunt vazute de amprenta istoricului.
2. O poarta slabita (rescrisa sa intoarca mai putin) nu e „inrosire”: o prinde amprenta globala L15 doar cand livrarea o
   foloseste (`--amprenta-globala`); altfel ramane review-ul.
3. O poarta care da eroare deja inainte ramane „rosie deja”; o schimbare in ea se vede doar daca se schimba codul erorii.
4. Exceptia e exacta la nivel de POARTA, nu de lipsa: orice lipsa noua a unei porti exceptate e acceptata (si scrisa in jurnal).
5. O migrare care scrie intr-un tabel cu trigger amanabil propriu (azi doar `red_raspunsuri`, Redari) NU se poate livra prin
   runner (refuz) — o astfel de livrare se discuta separat. Scrierile de dupa verificare (doar inregistrarea in istoric, fara
   triggere amanabile) nu sunt acoperite.
6. Garda e de PROTOCOL (ca L15 v2): un artefact rau-intentionat poate altera tabelele temporare ale sesiunii; nu e autorizatie.
7. Calea cu plafon cere pooler in mod sesiune (in mod tranzactie obiectele temporare se pierd => `PORTI_FARA_INAINTE`, refuz).
8. Cerinta STABLE nu e tranzitiva: o poarta STABLE care cheama un helper VOLATILE iese din snapshot; dependentele portilor raman
   de revizuit la fiecare poarta noua.
9. Daca pe productie `track_counts` nu e `on`, un rol are drept explicit pe el, rolul de livrare poate deveni superuser sau o
   functie il seteaza, ORICE livrare e refuzata (`PORTI_FARA_CONTOARE`; se vede pe clona inainte de aplicare; clona are rolul
   `postgres` NOSUPERUSER, ca productia).
11. Regresiile vechi ale runnerului pe PostgreSQL real (`scripts/test_livrare_plafon.sh`, WSL; livreaza deja ca `postgres`
    NOSUPERUSER) au cazuri care SCRIU in tabele cu triggere amanabile proprii si asteapta alt rezultat: 8d (`a_pre`: controlul
    asteapta 0, forma livrata asteapta `PLAFON_DEPASIT`), 8f (`ra_*` / `rb_*`: controlul r4c asteapta 0, forma livrata asteapta
    `PLAFON_AMANABIL`), 8i (`h_pre`: asteapta 0). Cu garda portilor, toate primesc intai `PORTI_REAMANARE` (refuz, nimic comis).
    De adaptat la contractul actual si rerulat in WSL (restanta L25 din review, neblocanta); fara rulare locala aici.
10. Codul PREEXISTENT, proprietate a unui superuser, care schimba `track_counts` din corp (nu din configuratie) nu e acoperit:
    e cod privilegiat, in afara a ce poate face o migrare livrata fara superuser (aceeasi limita de incredere ca a runnerului).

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
- `scripts/probe/proba_porti_garda_pg17_local.sh` — PostgreSQL 17 real, efemer, local: runnerul real pe ambele cai (20 de cazuri
  fiecare, inclusiv poarta supraincarcata stearsa, poarta VOLATILE, trigger amanat preexistent, reamanare), plafonul (fotografia
  nu-l consuma; controlul cu costul ei inauntru pica), golul, un scriitor extern care comite IN TIMPUL fotografiei (bariera),
  alarma (aplicare, drepturi, tranzitii, concurenta pe doua sesiuni cu bariere, paritatea evaluarii, revenire cu / fara date /
  cu programare, reaplicare).
- `scripts/probe/mutanti_porti_garda.sh` — 15 mutanti ai garzii, fiecare prins de proba pe abaterea lui.
- Pe clona (coordonatoarea): aceeasi garda pe portile REALE (timpul evaluarii in plafon), apply -> rollback -> reapply 20270309a.
