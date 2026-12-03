# CTC S6 — Subtraversările (registrul pe carte, contractul BD ↔ ecran)

> **S6+ (02.12.2026, migrarea `20270130a`, NEAPLICATĂ):** codul de cale ferată e **TCF** (nu CF), THC = Traversare canal hidrografic, planșa devine o
> **listă** `{numar, fel}`. Tabelele de mai jos descriu 20270129a; diferențele sunt în **§8**.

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

## 5. Întrebări pentru owner — RĂSPUNSE (inginerul CTC + owner-ul, 02.12.2026; puse în practică de S6+, §8)
1. **THC** = Traversare Canal Hidrografic.
2. **Metoda** (săpătură deschisă / foraj orizontal) — **se păstrează** (decizia owner-ului).
3. **Mai multe planșe** pe o subtraversare: da (detaliul de execuție + planul de situație) → lista de planșe (§8).
4. **Codul cu literă** — NU: codurile nu au literă la final; litera apare doar în numele drumului (ex. „DJ 607A TD4”: denumirea, codul rămâne TD4). Refuzul rămâne.
5. **Calea ferată** se codifică **TCF** (nu „CF”): tipurile de cod sunt TD (traversare drum), TCF (traversare cale ferată), TA (traversare apă), THC (traversare
   canal hidrografic).

## 8. S6+ — corecturile după răspunsurile inginerului CTC (migrarea `20270130a_ctc_subtraversari_tcf_planse`, NEAPLICATĂ; PR-BD + PR-ecran)
Vine peste 20270129a (pe producție din 02.12.2026, registrul gol) și o cere EXACT în `$pre$` (detaliul celor 8 funcții = blocul DETALII din revenirea ei,
CHECK-urile, trigger-ele, securitatea tabelelor). Refuză și când un obiect din afara S6 citește tabelul (vedere sau funcție care îl numește în corp, orice
schemă): coloana `plansa` se redenumește și își schimbă tipul, iar un astfel de cititor s-ar strica în tăcere (review r1 P2-1). Plafonul extins din start (aceeași regulă ca 20270129a). Proba: `scripts/pglite/test_ctc_subtraversari_tcf_planse_local.mjs`.

### 8.1 Ce se schimbă
| Ce | Înainte (20270129a) | După (20270130a) |
|---|---|---|
| categoriile codului | TA / TD / THC / **CF** | TA / TD / THC / **TCF**; „CF” refuzat (22023 în RPC, 23514 pe calea directă: CHECK-urile pe liste sunt REVALIDATE) |
| textele de ajutor | — | `categorii_denumiri`: TA = Traversare apă, TD = Traversare drum, THC = Traversare canal hidrografic, TCF = Traversare cale ferată (ecranul le citește din BD, L19) |
| planșa | `plansa text` (una, NULL = necunoscută) | `planse jsonb NOT NULL DEFAULT '[]'`: listă de `{numar, fel}` (§8.2); `[]` = nicio planșă cunoscută |
| RPC-ul de salvare | `…, p_metoda text, p_plansa text, p_executie text, …` | `…, p_metoda text, p_planse jsonb, p_executie text, …` (aceeași poziție); semnătura veche SCOASĂ |
| funcții noi | — | `fn_ctc_subtraversari_planse_valide(jsonb)` (IMMUTABLE, EXECUTE `authenticated`): singura definiție a formei listei (CHECK + RPC) |
| neschimbate | garda, cheile de intenție, istoricul, refuzul ștergerii, anularea, politicile, drepturile, indexurile, trigger-ele, metoda | la fel (amprentele 20270129a cerute în `$post$`) |

### 8.2 Lista de planșe
* Element = EXACT `{"numar": text, "fel": text}`: numărul / codul planșei (1…60 de caractere, cel puțin unul care nu e alb, fără alb la capete — RPC-ul
  taie albul de la capete), felul ∈ `detaliu_executie` / `plan_situatie` / `altul` / `necunoscut` („necunoscut” se alege explicit, ca la tip / metodă).
* Cel mult 20 de planșe pe subtraversare; numerele unice **fără deosebire de majuscule** („PL-1” = „pl-1”); ordinea dată se păstrează; `NULL` la RPC = `[]`.
* Refuzuri 22023 (RPC): obiect în loc de listă, element ne-obiect, cheie lipsă / în plus, număr ne-text / gol / doar alb / peste 60, fel în afara listei,
  număr repetat, peste 20. Pe calea directă (UPDATE ca proprietar cu JWT) CHECK-ul dă 23514, `NULL` dă 23502.
* Amprenta cheii de intenție conține lista CANONICĂ (jsonb, albul tăiat): aceeași listă scrisă altfel pe aceeași cheie = același rând; altă listă (inclusiv
  altă ordine) pe aceeași cheie = CT409.
* Orice schimbare a listei = modificare obișnuită: versiune + 1 cu motiv, istoricul păstrează lista de dinainte / de după (`inainte.planse` / `dupa.planse`).

### 8.3 Datele existente și codurile CF (decizia „refuz, nu recodificare”)
* Planșa unică trece în listă FĂRĂ PIERDERE prin `ALTER COLUMN … TYPE jsonb USING …` (aceeași coloană, aceeași poziție): `X` → `[{"numar": X, "fel":
  "necunoscut"}]`, `NULL` → `[]`. E o schimbare de formă, nu de conținut: versiunea nu crește, nu se scrie istoric (`$post$` dovedește rând cu rând: același
  număr, aceleași versiuni / stări / ore, istoricul neatins).
* Un cod **CF** existent (activ SAU anulat) = **refuz** în `$pre$`, după `LOCK TABLE … NOWAIT`, nimic schimbat. De ce refuz și nu recodificare automată:
  (1) o recodificare ar scrie un rând de istoric fără cont logat (proveniența ar fi inventată, L08); (2) ar rescrie și rândurile anulate, care sunt finale;
  (3) codul apare pe planșe / documente: schimbarea lui e o decizie a omului. Pe producție registrul e gol (preview-ul numără); un CF apărut până la
  aplicare îl vede preview-ul, iar chat-ul / owner-ul decide (ex. anulare + migrare manuală separată).

### 8.4 Ordinea livrării și clientul vechi
(1) migrarea 20270130a → (2) imediat merge-ul PR-ului de ecran S6+. Între ele, ecranul vechi: citirea merge (`select *`), salvarea dă „funcția nu există”
(PGRST202 → „încă neactiv”), nimic scris. O intenție veche rămasă „de lămurit” în browser (cheia generată de ecranul vechi) se lămurește în ecranul nou DOAR
din jurnalul cheilor (`ctc_subtraversari_intentii`): găsită = rezultatul ei; negăsită = nu s-a executat și nici nu se mai poate executa (semnătura veche nu
mai există), deci se renunță la ea cu mesaj. Un RPC vechi aflat în zbor în timpul migrării așteaptă lock-ul și pică la coloana `plansa` (42703, nimic scris).

**Cheia de intenție peste schimbarea de contract (review r1 P2-3).** Amprenta cheii se calculează pe forma cererii din momentul scrierii (veche: planșa text;
nouă: lista). O cerere veche COMISĂ cu răspunsul pierdut, retrimisă după migrare cu aceeași cheie pe forma nouă, primește **CT409** (nimic scris) — nu o
dublură. Regula de lămurire peste migrare (și peste revenire, în sens invers) este: **jurnalul cheilor e sursa de adevăr**, nu retrimiterea. Cheia găsită
în `ctc_subtraversari_intentii` cu `rezultat_id` = cererea s-a executat (rezultatul ei); negăsită = nu s-a executat și, cu semnătura veche scoasă, nici
nu se mai poate executa. Ecranul S6+ aplică regula: o intenție de formă veche nu se mai retrimite, se lămurește doar din jurnal (CT409 lasă oricum
intenția „de lămurit” până apare în jurnal). Proba: PGlite §2 („cheia veche peste migrare”), testele controlerului din PR-ul de ecran.

### 8.5 Revenirea (`supabase/revenire/20270130a_ctc_subtraversari_tcf_planse_ROLLBACK.sql`, plafon 2000)
Repune 20270129a VERBATIM (corpurile + detaliul cerut de revenirea 20270129a, ca lanțul să se poată desface mai departe). Refuză, nimic schimbat: un cod TCF
(activ sau anulat); o listă care nu încape în planșa unică (mai multe planșe sau o planșă cu felul cunoscut); derivă (detaliul celor 9 funcții, coloana și
CHECK-urile, trigger-ele, securitatea celor 3 tabele: RLS activ fără FORCE, proprietar, drepturile exacte inclusiv pe coloane, politica exactă — review r1
P2-2); obiecte din afara S6 care cheamă validatorul / salvarea / listele sau citesc tabelul (vederi, funcții). Lista reprezentabilă
(`[]` / o planșă cu fel necunoscut) se întoarce exact.

### 8.6 Probe (PR-BD)
* PGlite (`test_ctc_subtraversari_tcf_planse_local.mjs`): validatorul runnerului; sursele independente (STARE 20270129a = DETALII din revenirea ei, corpurile
  repuse = md5-urile 20270129a); datele de dinainte → listă; dry-run-ul (`…_dryrun.sql`, 7 blocuri, regresiile S6 rescrise pe semnătura nouă + `t_planse`);
  L15 v2 (manifestul = `….l15.obiecte.tsv`); refuzurile migrării (CF activ / anulat, 20270129a lipsă / schimbată, …) și ale revenirii; aplicare → revenire
  (starea 20270129a EXACT, cu datele) → reaplicare; lanțul S6+ → S6 → S9a+ → S9a; mutanți; poarta E2 reală a Izometriei.
* Clonă: `…_preview.sql` (producție, doar citire), `…_dryrun.sql` (ROLLBACK), `…_concurenta.sh` (cluster dispensabil: migrarea / revenirea sub concurență,
  CF văzut după lock, salvarea veche în zbor, CAS pe listă, cheia de intenție cu lista).

### 8.7 Propunere (NU intră acum; așteaptă decizia owner-ului)
* **Traversările de utilități** cerute de PCCVI (conducte, cabluri): s-ar așeza ca o **categorie nouă** în aceeași listă (ex. `TU` = traversare utilitate,
  cu `fel_utilitate` conductă / cablu / altul ca câmp nou nullable) — aceeași tabelă, același RPC, aceeași regulă „necunoscut explicit”; sau, dacă PCCVI le
  cere ca obiect separat, un tabel-copil al subtraversării. Decizia: dacă o traversare de utilitate are cod propriu pe planșe (atunci categorie) sau e doar o
  intersecție notată pe o subtraversare existentă (atunci listă pe rândul subtraversării, ca planșele).
* **Actele suplimentare la subtraversările cu tub** (anozi de zinc, contactul tub–conductă, fibra cu cameretele): aceeași formă ca planșele — o listă jsonb pe
  rând, validată de o singură funcție (ex. `acte_tub`: `{tip, numar, data}`, tipul ∈ anozi / contact_tub_conducta / fibra_camerete / altul), cerută DOAR
  la tipul `tub_protectie` (CHECK derivat din tip, ca lungimea tubului); S4 / PVLA le-ar citi ca „necunoscut” cât lipsesc. Fiecare = migrare mică, separată.
