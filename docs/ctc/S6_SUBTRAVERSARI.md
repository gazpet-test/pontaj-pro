# CTC S6 — Subtraversările (registrul pe carte, contractul BD ↔ ecran)

Data: 02.12.2026 · Spec-mamă: `docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md` v1.3 (§0 unitățile cărții, §1 D12 / D15, §4 rândul S6, §5 regula comună + 3 / 4 / 19,
§6, §7) · Depinde de: S0a (20270122a), S0b (20270123a), S9a (20270126a + 20270127a), **toate aplicate pe producție** · Migrarea:
**`20270129a_ctc_subtraversari`** (NEAPLICATĂ, PR-BD) · Ecranul: PR separat (fila „🛣️ Subtraversări”), după PR-BD. Pregătește S4 (PVLA: lanțul fir curent /
subtraversare cu lest / subtraversare cu tub de protecție).

## 1. Inventar: ce exista deja (se refolosește, nu se dublează)

| Ce | Unde | Ce are | Ce NU are (pentru S6) |
|---|---|---|---|
| Unitățile cărții | `ctc_carte_unitati` (S0a) | tipul `subtraversare` (cu km obligatoriu), cod, denumire, volum, interval de km, tronsonul opțional, retragere cu motiv | codul TA / TD / THC / CF, lungimile țeavă / tub, tipul (lest / tub / fir curent), metoda, planșa, starea execuției → **S6 nu dublează unitatea: o leagă opțional** |
| Tronsoanele | `executie_tronsoane` (Execuție / Izometrie) | proiect, cod, km | subtraversările (legătura e opțională, doar citită; fără FK: porțile Izometriei) |
| Sudurile Izometriei | `izo_suduri` + normalizatorul v3.1 (`20270125a`) | traversarea de drum în cheie: „TR10 TD14 SW1” → cheia `T10S1#SW@TD14`, sufixul `#SW@TD14`, câmpul informativ `localizare` = `TD14` | codurile TA / THC / CF (cheia ține doar TD); registrul subtraversărilor |
| Cartea predată (§7) | arhiva internă | lanțul pe obiect (coloana prin foraj, malurile, cuplările) | — (S4 / S10) |
| Exemple reale (Lot 1, doar în dry-run, cu denumiri / planșe INVENTATE) | conspectul intern | TA4 (pârâu, ~32 m, planșa proprie), TD14 (~75 m), TD15, TD16 (drum comunal), TD17, THC (fără număr) | — |

**Ce NU există nicăieri** (spec §3): subtraversările ca entitate. S6 o creează.

## 2. Modelul (migrarea 20270129a; obiecte noi `ctc_subtravers*` / `fn_ctc_subtravers*`; nimic pe `izo_*` / `executie_*` / S0a)

### 2.1 `ctc_subtraversari` — o subtraversare a proiectului cărții

| Câmp | Regula | Necunoscut / nu se aplică |
|---|---|---|
| `carte_id` | FK `ctc_carti`; cartea are proiect ȘI configurație activă (atunci S0a îi îngheață proiectul) | — |
| `proiect_id` | scris de gardă din carte (L08), înghețat | — |
| `cod` | majuscule, fără spații: `TA` / `TD` / `THC` / `CF` + numărul 1…999 fără zerouri în față, opțional (`THC` singur e valid); „ td 15 ” → `TD15`; unic între subtraversările VII ale cărții (L16) | — (obligatoriu) |
| `categorie` | prefixul codului, scris de server (CHECK: codul începe cu categoria) | — |
| `denumire` | obligatorie, ≤ 200 (ex. „Pârâul …”, „DC …”) | — |
| `unitate_id` | opțional: unitatea cărții de tip `subtraversare`, activă la legare; cel mult o subtraversare vie pe unitate | NULL = nelegată |
| `tronson_id` | opțional: tronsonul proiectului (verificat de gardă) | NULL = nelegat |
| `km_start_m`, `km_end_m` | metri (14+355 = 14355), ambele sau niciunul, de la ≤ până la | NULL = necunoscut |
| `lungime_teava_m` | > 0, ≤ 100000, cel mult 2 zecimale (altfel refuz, nu rotunjire) | NULL = necunoscută |
| `tip` | `lest` / `tub_protectie` / `fir_curent` / `necunoscut` (explicit) | `necunoscut` |
| `lungime_tub_m` | DOAR la `tub_protectie` (altfel refuz 22023); aceleași limite | la `tub_protectie`: NULL = necunoscută; la `lest` / `fir_curent`: **nu se aplică** (derivat din tip, nu din NULL); la `necunoscut`: necunoscută |
| `metoda` | `sapatura_deschisa` / `foraj_orizontal` / `necunoscut` (explicit) — pregătește S4 (lanțurile „subtraversare deschisă” / „prin foraj”) și condiția de profil `obiect_foraj` | `necunoscut` |
| `plansa` | numărul desenului, ≤ 60 | NULL = necunoscută |
| `executie` + `data_executie` | `planificat` / `executat`; data DOAR la `executat`, nu în viitor (Europe/Bucharest), nu înainte de 2000 | `executat` fără dată = data necunoscută |
| `observatii` | ≤ 500 | — |
| `versiune`, `motiv_modificare` | 1 la creare (fără motiv); fiecare modificare = +1 cu motiv | — |
| `stare` | `activa` / `anulata` (cu `motiv_anulare`, `anulata_de` / `_la` puse de server); anulata = finală | — |

**Regula comună §5 (pentru S4):** un câmp necunoscut nu e „concordanță”; validările S4 pe subtraversare (km-ul PV-ului în intervalul subtraversării,
codul ↔ km-ul, L față de lungime, toleranța configurată pe proiect) dau „necunoscut” cât timp km-ul / lungimea / tipul lipsesc. S6 nu validează nimic
peste registru (nicio toleranță inventată în cod).

### 2.2 Istoricul și cheile
* `ctc_subtraversari_istoric`: la ORICE modificare / anulare, trigger-ul AFTER UPDATE scrie rândul de dinainte și de după (jsonb), motivul, contul, ora;
  nu se modifică și nu se șterge.
* `ctc_subtraversari_intentii` (L04 / L05): cheia UUID a fiecărei scrieri (generată de client, refolosită la reîncercare), operația, amprenta cererii,
  rezultatul. Retry cu aceeași cheie = același rând; aceeași cheie cu altă cerere / alt cont = **CT409** (apelul nu a executat nimic, dar cheia există).
  Contul își vede doar cheile proprii (după un răspuns necunoscut ecranul își caută cheia).
* Fără DELETE / TRUNCATE pe niciun tabel S6 (trigger-e de refuz).

### 2.3 RPC-urile (SECURITY DEFINER, `search_path = public, pg_temp`, EXECUTE doar `authenticated`)

| RPC | Ce face |
|---|---|
| `fn_ctc_subtraversari_optiuni()` | listele (singura definiție, L19): categorii, `cod_re`, tipuri, `tipuri_cu_tub`, metode, execuție, `lungime_max_m`, `izometrie_cheie` (`{"TD": "@TD"}`), operații |
| `fn_ctc_subtraversare_salveaza(cheie, carte, id, versiune, cod, denumire, unitate, tronson, km_de_la, km_pana_la, teava, tip, tub, metoda, plansa, executie, data, observatii, motiv)` | creare (`id`, `versiune`, `motiv` = NULL) sau modificare (toate trei date: CAS pe IDENTITATEA citită și pe versiunea ei → 40001 dacă s-a schimbat) |
| `fn_ctc_subtraversare_anuleaza(cheie, id, versiune, motiv)` | anularea (CAS pe versiune, motiv obligatoriu, o singură dată) |

**Dreptul:** citire = `fn_ctc_carte_drept(carte, false)` ȘI `fn_executie_proiect_permis(proiect, false)` (RLS pe tabel și pe istoric); scriere =
`fn_ctc_carte_drept(carte, true)` (owner / editor / admin `ctc`) ȘI accesul pe proiect. O carte inexistentă și una a unui proiect nepermis dau același 42501
(fără oracol). Fără cont logat = 42501 (și pentru o sesiune administrativă).

**Proiectul efectiv (review r1 P1-1):** dreptul pe proiect se verifică o dată înaintea cheii (fără oracol) și **încă o dată după lock-ul cărții**, pe proiectul
RECITIT: o carte fără schelet își poate schimba proiectul și primi prima configurație într-o tranzacție concurentă (S0a o ține `FOR UPDATE`); după ea,
salvarea vede proiectul nou și refuză 42501 dacă nu e permis (cheia de intenție se anulează odată cu tranzacția). Proba: `_concurenta.sh` → `c_mutare_carte`.

**Textele (review r1 P2-1):** denumirea, planșa, observațiile și motivele au cel puțin un caracter care nu e alb și nu încep / nu se termină cu alb (spațiu,
tab, rând nou) — în RPC (normalizare) și în CHECK-uri; doar alb = gol.

**Ordinea lock-urilor (L06, scrisă în RPC-uri):** cheia intenției → `ctc_carti FOR KEY SHARE` (se serializează cu RPC-urile S0a, care iau cartea
`FOR UPDATE`: o configurație nouă / o retragere de unitate concurentă trece înainte sau după, niciodată la mijloc) → configurația activă `FOR SHARE` →
unitatea legată `FOR SHARE` → subtraversarea `FOR UPDATE`. Unicitatea (cod, unitate) o garantează indexurile unice parțiale (pre-verificarea dă doar
mesajul pentru ecran).

### 2.4 Codurile de eroare pentru ecran

| Cod | Când |
|---|---|
| 42501 | fără drept de scriere CTC / fără acces pe proiect / carte sau subtraversare inexistentă (la anulare) / fără cont logat |
| CT409 | cheia de intenție există deja pentru altă cerere / alt cont |
| 22023 | cod în afara formei; denumire goală; km doar „de la” / inversați; lungimi ≤ 0, > 100000 sau cu 3 zecimale; tip / metodă / execuție în afara listei; tub la lest / fir curent / necunoscut; dată la „planificat”, în viitor sau înainte de 2000; creare cu motiv / modificare fără motiv; anulare fără motiv |
| 23505 | cod deja viu pe carte; unitate deja legată de altă subtraversare vie |
| 23514 | cartea fără proiect / fără configurație activă; unitate de alt tip / a altei cărți / retrasă (la legare); tronsonul altui proiect; subtraversare din altă carte; subtraversare anulată (modificare / a doua anulare) |
| 40001 | versiunea citită nu mai e cea vie (modificare / anulare concurentă) → reîncarcă |
| 42P01 / PGRST202 | migrarea neaplicată → ecranul arată „încă neactiv”, fără scrieri |

### 2.5 Legătura cu Izometria (doar citire, în ecran)
* Cheia sudurii ține traversarea DOAR pentru `TD` (v3.1: sufixul `…@TD<n>`, cu `#S?` înainte și eventuala literă după). Ecranul citește sudurile proiectului
  pe calea existentă a Izometriei (`izo_suduri`, sub dreptul Izometriei: un cont CTC fără drept în Izometrie vede „fără drept”, nu „0 suduri”) și le
  potrivește pe sufix cu marcajul `@TD<n>` urmat de o ne-cifră (TD1 ≠ TD14). TA / THC / CF: „Izometria nu ține încă acest cod în cheie”.
* Nimic nu se scrie în Izometrie și nicio funcție SQL nouă nu citește `izo_*` (S6 nu intră în perimetrul porților: detectorul CI dă „nu atinge perimetrul”).

### 2.6 Ce NU intră în S6
* Validările pe PVLA (§5.3 / §5.4 / §5.19): S4, pe registrul acesta. S4 referă subtraversarea prin `id` și citește și `stare` (anularea NU crește versiunea:
  o legătură / un cache pe `(id, versiune)` nu vede anularea); documentele emise păstrează datele subtraversării ca fotografie la emitere (review r1).
* Unitatea cărții nu se creează automat din subtraversare (și nici invers): CTC le leagă explicit (o unitate = o subtraversare vie).
* Proba de presiune pe subtraversare: S7 (porțiunea probată, `proba_id`).
* Seed / import din dosare: nimic. Registrul se completează din ecran, pe proiectele de test întâi.

## 3. Ecranul (PR-ecran, după PR-BD): CTC → „🛣️ Subtraversări”
Alegerea cărții → lista subtraversărilor (filtru pe tronson, „anulate” ascunse implicit), cu km (14+355), lungimi, tip / metodă, planșă, execuție, unitatea /
tronsonul legate (retrasă / negăsită marcate) și, la TD, numărul sudurilor din Izometrie; adăugare / editare (motiv obligatoriu la editare) / anulare cu motiv;
istoricul pe rând. Scriere doar editor / admin `ctc`; cheia de intenție generată înaintea primului `await` și refolosită la reîncercare (L05: eroare de rețea =
„necunoscut”, cheia se caută în jurnal). Fără migrare aplicată: „încă neactiv”, fără scrieri.

## 4. Probe (PR-BD)
* `scripts/pglite/test_ctc_subtraversari_local.mjs` (PGlite 0.4.6 = PG 17.5): validatorul runnerului (15000 + `--plafon-extins` / 2000), detectorul porților,
  amprentele din `$pre$`, lista celor 80 de funcții străine (din revenirile S0b / S9a), dry-run-ul (6 blocuri), L15 v2 (manifestul =
  `supabase/tests/20270129a_ctc_subtraversari.l15.obiecte.tsv`), refuzurile migrării / revenirii, lanțul S6 → S9a+ → S9a desfăcut în ordine, mutanții
  (comportamentali, structurali, pe gărzi), poarta E2 reală a Izometriei verde cu funcțiile S6.
* `supabase/tests/20270129a_ctc_subtraversari_dryrun.sql` (clonă, ROLLBACK), `_preview.sql` (producție, doar citire), `_concurenta.sh` (cluster dispensabil:
  revenirea sub concurență, cod / unitate dublă, CAS modificare, anulare vs modificare, configurație S0a vs creare, retragere de unitate vs legare, cheia de intenție,
  cartea mutată pe alt proiect cât salvarea așteaptă — review r1 P1-1).
* Revenirea refuză (review r1 P2-2 / P2-3) și când FK-urile tabelelor noi nu au EXACT definițiile livrate (coloană, țintă, acțiuni, validare, deferrable) și când o
  funcție din afara migrării numește un tabel S6 în corp (dependență pe care catalogul nu o vede).
* Scripturile pentru clonă stau în afara depozitului (`claude-tasks\s6_clona\`, le rulează coordonatorul).
* **Plafonul:** extins din start (`--plafon-tranzactie-ms 15000 --plafon-extins`; regula din brief după 20270126a: garda pe clonă ~1,9 s, producția a depășit
  5000 de două ori la S9a); fereastra 21:00–06:00 sau ziua cu acordul owner-ului (opțiune de rulare, nu fixă în scripturi). Revenirea: 2000.

## 5. Întrebări pentru owner (nu blochează PR-BD)
1. **THC** — ce înseamnă exact în proiectele voastre (canal / lucrare hidrotehnică / altceva)? Codul e acceptat ca atare; eticheta din ecran rămâne „THC” până la răspuns.
2. **Metoda** (săpătură deschisă / foraj orizontal) — am adăugat-o pentru S4 (spec: lanțuri PVLA diferite pe subtraversare deschisă / prin foraj și piesele
   condiționate „obiect foraj”, §7 a–c). Dacă nu o vreți acum, rămâne „necunoscut” și nu încurcă nimic.
3. **Mai multe planșe** pe o subtraversare: azi un singur număr de desen. Dacă sunt cazuri cu 2+ planșe, devine listă (migrare mică, separată).
4. **Codul cu literă** (ex. „TD16A”) — azi refuzat (forma strictă, ca în cheia Izometriei). Dacă apare în dosare, se adaugă la formă.
