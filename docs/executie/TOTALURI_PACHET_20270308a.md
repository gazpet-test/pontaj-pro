# Execuție — totalurile antetului pachetului și pentru pachetul VECHI la mutarea țevilor (migrarea 20270308a, NEAPLICATĂ)

PR #1421. Fostă `20270228a` (renumerotată 21.12.2026 peste maximul de pe toate branch-urile, `20270307c`).

## Ce rezolvă

Antetul unui pachet de lansare ține trei totaluri: numărul de țevi, lungimea totală și sudurile de șanț în așteptare. Azi, când o țeavă
e mutată dintr-un pachet în altul, se recalculează doar pachetul NOU; pachetul VECHI rămâne cu totalurile de dinainte (găsit pe
14.12.2026, la împărțirea pachetului 64). Azi e greșit un singur antet.

## Ce face migrarea (varianta B, decizia owner-ului 15.12.2026; direcția aprobată 21.12.2026)

- **Înlocuiește triggerul pe RÂND** `tg_tevi_update_totaluri` (care chema `fn_executie_update_pachet_totaluri()`) cu **trei triggere pe
  INSTRUCȚIUNE** (`tg_tevi_totaluri_ins` / `_upd` / `_del`, cu tabele de tranziție) și o **funcție nouă**,
  `fn_executie_pachet_totaluri_instr()`. Funcția veche rămâne NEATINSĂ (nefolosită), ca revenirea să repună exact triggerul de azi.
- Pe fiecare instrucțiune: pachetele atinse (vechi ȘI noi; la UPDATE doar rândurile cu `pachet_id` / `tip_rand` / `lungime_m` /
  `sudura_sant_pending` schimbate, plus imaginile fără pereche când se schimbă `id`), fiecare o dată; antetele se blochează ÎNTÂI, toate,
  în ordinea id-urilor (`FOR NO KEY UPDATE`, compatibil cu lock-ul verificării FK); totalurile se recalculează DUPĂ lock, într-o instrucțiune
  nouă, deci includ scrierile comise de tranzacția care ținea antetul.
- Aceeași formulă ca azi: țevi = rânduri cu `tip_rand <> 'separator'`; lungime = suma pe toate rândurile; în așteptare = `sudura_sant_pending`.
- **Ritualul porților Izometrie** (`docs/izometrie/PORTI_REGULA.md`): triggerele de pe `executie_tevi` și funcțiile lor sunt în amprenta
  porții E4 ⇒ PRE (poarta verde, înaintea lock-ului) → schimbarea → verificările structurale → cele 5 ștampile calculate → POST (poarta verde).
- **Lock-ul**: șablonul cu buget de 1 s (`docs/LIVRARE_L15_V2.md`), `executie_tevi` în ACCESS EXCLUSIVE (DROP TRIGGER îl cere), încercări NOWAIT.
- **Plafonul**: 15000 ms, `--plafon-extins` (porțile PRE + POST + ștampilele nu încap în 5000), deci livrarea doar în fereastra orară a runnerului.
- **Datele nu se ating.** Antetul pachetului 64 se recalculează separat, cu „da”-ul owner-ului (NU în acest PR).
- **Limită declarată**: două tranzacții cu MAI MULTE instrucțiuni care ating pachete în ordine opusă pot face deadlock (PostgreSQL îl
  detectează și anulează una, integral). În aplicație fiecare scriere e o instrucțiune; în interiorul unei instrucțiuni ordinea e globală.

## Revenirea

`supabase/revenire/20270308a_executie_totaluri_pachet_vechi_ROLLBACK.sql`: șterge cele trei triggere + funcția nouă și repune triggerul pe rând
identic (definiția exactă verificată). Refuză dacă funcția nouă nu e EXACT cea pusă de migrare (md5 `46242a7b…`), dacă owner / ACL / triggerele
au derivat sau dacă poarta e roșie. Același ritual al porților, același plafon extins și aceeași formă de lock. Nu atinge datele.

## Gărzi și amprente

| Ce | Valoare |
|---|---|
| funcția de azi (neatinsă), `md5(pg_get_functiondef)` | `b49f7c1c41f8850904457663b0ad9376` (citit pe producție 14.12.2026; reprodus pe PG17 local din corpul octet cu octet) |
| funcția nouă, `md5(pg_get_functiondef)` | `46242a7bfce01e27dc75b390e454be91` (clona 17.12 și PG17 local) |
| ACL funcția nouă / veche | `{postgres=X/postgres,service_role=X/postgres}` |
| sha256 migrare (LF) | `4c30627976476b47df84cfd4accc7a3f01c8c97fc0005859e848099ea1272ada` |
| sha256 revenire (LF) | `56c3fc1c8eab41ec0355d923cbe214669fb2a6ae166b5f33e218e8b3ab4eadad` |
| versiuni | migrare `20270308100000`, revenire `20270308100001` |

Listele revizuite ale obiectelor din manifest (5 rânduri fiecare):
`supabase/tests/20270308a_executie_totaluri_pachet_vechi.l15.obiecte.tsv` și
`supabase/tests/20270308a_executie_totaluri_pachet_vechi_ROLLBACK.l15.obiecte.tsv`.

## Probe

### Locală, PG17 real și efemer (rulată 21.12.2026: 0 abateri)

`bash scripts/probe/proba_20270308a_pg17_local.sh` — cluster nou în `.tmp/`, doar 127.0.0.1, schelet
`supabase/tests/20270308a_executie_totaluri_pachet_vechi_schelet.sql`, runner simulat (marcaj legat de txid, `15000/session`, tabelul
`ag_ina_` al pasului „înainte”). Acoperă: comportamentul de azi (bug-ul se reproduce: T1, I, M, B); 7 refuzuri cu „nimic schimbat” (fără marcaj,
plafon 5000, poartă roșie înainte, tabel ocupat = `BUGET_LOCK` în ~1,3 s, mutantul fără ștampile = POST roșu, funcția veche derivată prinsă de
PRE și, cu ștampilele refăcute, de garda de stare); aplicarea; a doua aplicare refuzată; comportament + concurență cu două sesiuni reale și
bariere (T1, I, S, M, B, K verzi; X = deadlock detectat, antete corecte); **mutantul de concurență** (funcția fără lock-ul antetelor) prins
pe S; revenirea refuză funcția derivată; revenirea; comportamentul de azi revine; a doua revenire refuzată; re-aplicarea + aceeași probă verde.
**Limitele probei locale**: porțile sunt simulate (regula ștampilelor + amprenta triggerelor `executie_tevi`), amprenta globală L15 nu rulează,
tabelele sunt reduse la coloanele atinse, gărzile Izometrie / de acces de pe producție nu există în schelet.
**Observație**: cu un trigger vecin care rescrie rânduri ale pachetului după INSERT (ca recalcularea km de pe producție), triggerul de azi
se re-declanșează cu o fotografie nouă și ascunde cursa S (două inserări simultane). Bug-ul pachetului vechi la mutare rămâne.

### Pe clonă (coordonatoarea; comenzile exacte)

Clona adusă la starea producției (cu `20270307a` aplicată), PG17, în fereastra orară a plafonului extins. `<…>` = valorile clonei.

```bash
# 0. starea de pornire pe clonă: poarta verde, funcția de azi = baseline, triggerul pe rând
psql … -XAtc "SELECT public.fn_izo_porti_lipsa()"                                                     # {}
psql … -XAtc "SELECT md5(pg_get_functiondef('public.fn_executie_update_pachet_totaluri()'::regprocedure))"  # b49f7c1c41f8850904457663b0ad9376

# 1. manifestul MIGRĂRII (ROLLBACK, nimic comis) + comparația cu lista revizuită
bash scripts/livrare_l15_manifest.sh --migrare supabase/migrations/20270308a_executie_totaluri_pachet_vechi.sql --versiune 20270308100000 \
  --tinta-host <clona> --tinta-port <P> --tinta-db postgres --tinta-sistem <SIS clona> --user <U> --plafon-tranzactie-ms 15000 --plafon-extins \
  --iesire supabase/migrations/20270308a_executie_totaluri_pachet_vechi.l15.tsv --detalii <în afara repo-ului>/20270308a.l15.detalii.txt
diff <(grep -v '^#' supabase/tests/20270308a_executie_totaluri_pachet_vechi.l15.obiecte.tsv | sort) \
     <(grep -v '^#' supabase/migrations/20270308a_executie_totaluri_pachet_vechi.l15.tsv | cut -f1-3 | sort)   # gol

# 2. APLICAREA pe clonă (runnerul real) + proba de comportament / concurență
sha256sum supabase/migrations/20270308a_executie_totaluri_pachet_vechi.sql   # 4c306279…2ada
bash scripts/livrare_migrare.sh --migrare supabase/migrations/20270308a_executie_totaluri_pachet_vechi.sql --sha256 <sha256 de mai sus> \
  --versiune 20270308100000 --tinta-db postgres --tinta-sistem <SIS clona> --tinta-host <clona> --tinta-port <P> --user <U> \
  --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <GLOBAL clona> \
  --diferente-globale supabase/migrations/20270308a_executie_totaluri_pachet_vechi.l15.tsv
bash scripts/probe/proba_20270308a_totaluri_pachet.sh nou        # ultima linie PROBA_OK (T1, I, S, M, B, K OK; X)
psql … -XAtc "SELECT public.fn_izo_porti_lipsa()"                # {}

# 3. manifestul REVENIRII (pe clona cu migrarea aplicată) + comparația
bash scripts/livrare_l15_manifest.sh --migrare supabase/revenire/20270308a_executie_totaluri_pachet_vechi_ROLLBACK.sql --versiune 20270308100001 \
  --tinta-host <clona> --tinta-port <P> --tinta-db postgres --tinta-sistem <SIS clona> --user <U> --plafon-tranzactie-ms 15000 --plafon-extins \
  --iesire supabase/revenire/20270308a_executie_totaluri_pachet_vechi_ROLLBACK.l15.tsv --detalii <în afara repo-ului>/20270308a_ROLLBACK.l15.detalii.txt
diff <(grep -v '^#' supabase/tests/20270308a_executie_totaluri_pachet_vechi_ROLLBACK.l15.obiecte.tsv | sort) \
     <(grep -v '^#' supabase/revenire/20270308a_executie_totaluri_pachet_vechi_ROLLBACK.l15.tsv | cut -f1-3 | sort)   # gol

# 4. REVENIREA pe clonă, apoi comportamentul de azi
bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270308a_executie_totaluri_pachet_vechi_ROLLBACK.sql --sha256 <sha256 revenire> \
  --versiune 20270308100001 … --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <GLOBAL clona după aplicare> \
  --diferente-globale supabase/revenire/20270308a_executie_totaluri_pachet_vechi_ROLLBACK.l15.tsv
bash scripts/probe/proba_20270308a_totaluri_pachet.sh vechi      # PROBA_OK; T1 / M = BUG_REPRODUS sau FARA_BUG (informativ, triggerele vecine)
psql … -XAtc "SELECT public.fn_izo_porti_lipsa()"                # {}

# 5. RE-APLICAREA (istoricul clonei: rândurile 20270308100000 / 20270308100001 curățate ca la celelalte probe) + proba nou din nou
```

Proba pe clonă folosește un fixture propriu (proiectul 900001, pachetele 900001–900003), comis și șters la final; refuză orice altă țintă
(system_identifier). Pe producție se rulează doar `livrare_l15_manifest.sh --compara-cu` (ROLLBACK) și runnerul, cu „da”-ul owner-ului.

## Istoric

- 14.12.2026: bug găsit (pachetul 64, aprobarea A94); 15.12: varianta B aleasă de owner; 17.12: manifestul pe clonă (31148 → 31151 rânduri, 5 obiecte).
- 20.12.2026: review Jakarinos NO-GO (P1 numărul migrării sub cele aplicate; P2 descrierea; lipsă manifest actualizat și probe).
- 21.12.2026: renumerotată 20270308a; ritualul porților Izometrie (lipsea; CI `izometrie-porti-regula` ar fi picat); plafon extins; lock cu buget;
  verificările structurale înaintea ștampilelor; proba locală PG17; liste revizuite pentru ambele manifeste.
