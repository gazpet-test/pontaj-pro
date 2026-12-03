# CTC S1 — importul sudurilor „din dosar” (schema izometrică la zi): contractul BD ↔ cititor

Data: 28.11.2026 · Spec-mamă: `docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md` (§1 D1 / D10 / D12, §4 rândul S1, §5 validările 1, 6, 7) · Stare: PR-BD (migrarea
`20270117a_izometrie_suduri_dosar`, NEAPLICATĂ) + PR-import (cititorul, previzualizarea, aplicarea). Comun tuturor profilurilor de beneficiar: nimic
specific Transgaz în tabele; formatul fișierului e un detaliu al cititorului.

## 1. Ce intră în ERP

Un **import** = un fișier (o foaie), un tronson, o aplicare. Două formate citite în browser (`src/lib/izoImportSuduriDosar.js`):

| Format | Fișier | Coloane citite | Km (doar comparat, nu stocat) |
|---|---|---|---|
| `centralizator_intern` | schema de montaj internă, foaia „Centralizator” (antet pe rândul 3: Indicativ sudura, Serie unica de identificare, Sarja, Lungime teava, Poanson sudor; Nr.WPS și Procedeu goale) | indicativ, serie, șarjă, lungime, poanson | lipsă (NULL) |
| `centralizator_dwg` | centralizatorul beneficiarului „înainte de lansare”, foaia CENTRALIZATOR (antet cu POZ., SERIE UNICĂ…, ȘARJĂ, CANT., TRONSON, POZ. KM, SUDURĂ) | indicativ (SUDURĂ), serie, șarjă, lungime (CANT.), km (POZ. KM) | `a+bbb.cc` → metri; număr cu formatul de km (mai jos) → metri; `0` / gol = necunoscut |

Rândurile fără indicativ și fără serie se sar (rândurile goale ale formularului). Rândurile cu serie dar fără indicativ sunt raportate (nu intră).

**Formatul numeric de km (01.12.2026, DWG_00145 T2).** Centralizatoarele pot ține POZ. KM ca NUMĂR (metri, adesea formulă cumulativă `I15+G16`) cu formatul
Excel `0\+000.00` (afișat „2+009.03”). Se acceptă exact variantele `0\+000`, `0\+000.0`, `0\+000.00`, cu „+” scăpat sau între ghilimele (`0"+"000.00`), și
DOAR dacă afișarea arată exact valoarea: număr finit ≥ 0 cu cel mult atâtea zecimale câte arată formatul (2009,035 cu `.00` sau 2009,03 cu `0\+000` = eroare
pe rând). Domeniul: cel mult 9 999 999,99 m („9999+999.99”, ca forma text; peste el virgula mobilă nu mai garantează cele 2 zecimale → eroare, nu valoare
rotunjită) — același plafon și pe numărul brut din `kmDinText`, iar lungimea (`numar2`) are plafonul formei ei text, 999 999,99. Textul afișat se calculează din
valoare (în .xlsx nu e scris în fișier; biblioteca îl regenerează greșit sub 1 000 m: „+48.97” în loc de „0+048.97”); afișarea bibliotecii se compară cu el PE
COMPONENTE (km, exact 3 cifre de metri, zecimalele formatului; fără semn sau alt text) — singura formă tolerată în plus e a bibliotecii sub 1 000 m („+48.97”). O celulă cu formatul de km în ORICE altă coloană citită (CANT., SERIE, TRONSON, lungimea schemei interne) rămâne
eroare pe rând, ca înainte. Orice altă formă (3 zecimale, secțiuni `;`, culori, unități, `00\+000`) rămâne refuzată de lista albă a formatelor numerice.

**Un singur km pe sudură (decizia owner-ului, 28.11.2026, runda 2).** Poziția sudurii în ERP este `executie_tevi.poz_km_m` (întreg, metri) a țevii legate, din
pachetele de lansare. Km-ul citit din schemă / POZ. KM rămâne **doar în payload și în previzualizare**: planul îl compară cu `poz_km_m` al țevii legate
(`legatura = 'teava'`) cu toleranța **±1 m** (constanta `c_km_toleranta_m` din `fn_izo_dosar_plan`; 1,00 m = ok, 1,01 m = avertismentul `km_diferit_pachet`);
fără țeavă legată sau fără `poz_km_m` pe țeavă = fără comparație. Nu se stochează a doua poziție (nici pe `izo_suduri`, nici în `izo_dosar_suduri`); singura
urmă a km-ului din schemă este avertismentul păstrat în `izo_dosar_importuri.rezultat`. Zecimalele pe km (migrare pe `executie_tevi`) sunt o decizie deschisă,
NU a S1. `poz_km_m` **nu se scrie de mână**: îl derivă cascada pachetului de lansare (`fn_executie_recalc_poz_km`, trigger-e AFTER INSERT / UPDATE / DELETE pe
`executie_tevi` și la schimbarea `km_start_m` pe pachet) din `km_start_m` al pachetului + lungimile cumulate ale țevilor, rotunjit la metru; un pachet **fără
`km_start_m`** are toate țevile fără poziție, deci importul nu compară km-ul și nu dă `km_diferit_pachet` (completarea `km_start_m` pe pachet e a Izometriei,
nu a importului). Fixturile probelor (dry-run, PGlite, concurență) dau `km_start_m` + lungimi și verifică pozițiile derivate — proba pe clonă din 30.11.2026 a
picat fiindcă fixtura le punea direct, iar cascada le făcea NULL.

**Punct de integrare cu încărcarea comună a schemei (Izometrie D17, PR #1224).** Schema de montaj se încarcă o singură dată, de MP, pe tronson; Izometrie va
citi din același fișier clasa de locație (D17). Până la ecranul comun, S1 citește fișierul local în previzualizare; sursa se înregistrează pe import ca
`fisier` + `foaie` + `fisier_sha256` (SHA-256 al fișierului întreg), astfel încât o încărcare ulterioară a aceluiași fișier în fluxul Izometrie să-l
recunoască după `fisier_sha256` (aceeași cheie de identitate a fișierului, nu numele). S1 nu construiește încărcarea comună.

## 2. Payload-ul (JSON, conținut extern = date)

```
{ format, fisier, foaie, fisier_sha256, tronson_text,
  randuri: [ { rand, indicativ, serie, sarja, lungime_m, poanson, km_m, data_sudura } ] }
```
* `fisier_sha256` = SHA-256 al fișierului; **sursa** = fișierul + foaia (`fisier_sha256`, `foaie`): aceeași foaie a aceluiași fișier nu se aplică de două
  ori pe proiect; altă foaie a aceluiași registru (ex. L1 / L2) e altă sursă.
* `tronson_text` = tronsonul **scris în fișier** (titlul foii interne „… Tronson 1 …” / coloana TRONSON din DWG), nu cel ales în ecran — validarea 1.
  Când foaia nu îl spune (DWG cu coloana TRONSON goală), cititorul îl ia din numele fișierului (`T3`, `TRONSON 3`), cu avertisment
  `tronson_din_nume_fisier`; serverul primește tot `T<n>` / `TR<n>` și îl compară cu tronsonul ales.
* `rand` = rândul din foaie (1 = primul rând al foii; întreg 1..1000000, același interval ca CHECK-ul tabelului — refuzat de plan, nu la scriere);
  `indicativ` brut (`T1S108`, `T1S78R`, `GAZPET TR1 S148`); `serie`, `sarja`, `poanson` text sau `null`;
  `lungime_m`, `km_m` numere cu cel mult 2 zecimale sau `null` (`km_m` = km-ul din schemă, folosit doar la comparația cu `poz_km_m`, nu stocat);
  `data_sudura` `AAAA-LL-ZZ` sau `null` (nu e în nicio sursă de azi).
* Plafon: 5000 rânduri, 4 MB. Orice câmp de alt tip, prea lung sau nereprezentabil = refuz 22023 (nu tăiere, nu coerciție).

## 3. RPC-urile (ambele SECURITY DEFINER, `search_path = public, pg_temp`, fără EXECUTE pentru anon / service_role)

**Dreptul** (o singură definiție, ca buletinele NDT): `fn_sud_drept(proiect, 'scriere')` = owner sau managerul proiectului (`executie_proiecte.mp_employee_id` =
fișa contului) cu `fn_executie_proiect_permis(proiect, true)`. Editorul Execuție sau alt MP = 42501.

### `fn_izo_dosar_plan(p_proiect, p_tronson, p_payload) → jsonb` — previzualizarea, fără scriere
```
{ aplicabil, tronson_nr, blocante: [{cod, detaliu, rand?}], avertismente: [{cod, detaliu, rand}],
  numar: { total, adaugate, modificate, neschimbate, disparute, nerezolvate, racorduri, blocante },
  randuri: [{ rand, indicativ, cheie, nr, sufix, refacuta, remediere, serie, sarja, lungime_m, poanson, km_m, poz_km_m, data_sudura,
              legatura, teava_id, bucata_id, cod_pachet, operatie, sudura_id, schimbari }],
  disparute: [{ sudura_id, cheie, nr, sufix }],
  amprenta }
```
`amprenta` = SHA-256 al planului + al perechilor `(id, server_ver)` ale **tuturor** sudurilor tronsonului (teren și dosar, anulate inclusiv). E starea pe
care utilizatorul o vede și o confirmă; ecranul o trimite neschimbată la aplicare. Orice import, anulare / declarare de teren sau schimbare în reconciliere
între previzualizare și aplicare o schimbă.
Indicativul se normalizează cu `fn_sud_cod_normalizeaza(indicativ, tronson_nr)` (regula legacy a Lotului 1: `R` final = **remediere**, scos din cheie — D1;
`cheie` = `T<tronson>S<nr><sufix>`).

**Remedierea numerotată (spec v1.3 D1, 30.11.2026; coerent cu S2 #1237 și cu migrarea 20270120a din #1239).** `R`, `R2`, `R3`… sunt remedieri succesive ale
**aceleiași** suduri; numărul se păstrează în `izo_dosar_suduri.remediere` (0 = originală, 1 = `R`, 2..9 = `R2`..`R9`; CHECK `refacuta = (remediere > 0)`, ca
`sud_buletin_randuri.remediere`) și apare în fiecare rând al planului (`remediere`). Numărul vine **doar din normalizator** (o singură definiție, L19): cheia
`remediere` a lui `fn_sud_cod_normalizeaza` există din 20270120a. Cu normalizatorul de azi (20270114a, fără cheia `remediere`) `T9S438R2` ar fi **altă** sudură
(sufix `R2`, identitate fantomă), deci planul **refuză rândul** cu blocantul `remediere_numerotata` (vizibil în ecran, cu trimiterea la 20270120a); după
aplicarea 20270120a aceleași rânduri intră ca remedieri (`cheie` = `T9S438`, `refacuta`, `remediere` = 2), fără alt deploy al ecranului. `R0` / `R1` nu sunt în
convenție: v2 le întoarce `nepotrivit` (`remediere_ambigua`) → `indicativ_necitit`. Precondiția 20270117a acceptă **oricare** dintre cele două corpuri revizuite
ale normalizatorului (v1 `32a36281…` = producție; v2 `0e6d9be4…` = #1239 head c03e0154, copiat verbatim în `supabase/tests/20270117a_normalizator_v2_fixture.sql`),
deci ordinea 20270117a ↔ 20270120a nu e impusă de S1; 20270120a are propriile precondiții (vezi §5).

| Cod | Fel | Când |
|---|---|---|
| `tronson_fara_numar` | blocant | codul tronsonului din ERP nu are număr (`T12` / `TR12` / `TR 1 FOD`) |
| `tronson_fisier_lipsa` / `tronson_fisier_diferit` | blocant | validarea 1: fișierul nu spune tronsonul / spune alt tronson (foaia „Centralizator” copiată de la T1 la T2) |
| `indicativ_necitit` | blocant (rând) | indicativul nu se citește |
| `indicativ_dublat` | blocant (rând) | aceeași identitate de două ori în fișier (`T1S5` și `T1S5R` = aceeași sudură; cu v2 și `T1S5R2`) |
| `remediere_numerotata` | blocant (rând) | sufixul se termină în `R<cifră>` (`R2`, `/R2`, `AR3`, și `R1`) iar normalizatorul instalat nu are cheia `remediere` (înainte de 20270120a): rândul nu intră ca identitate fantomă |
| `exista_din_teren` | blocant (rând) | identitatea e deja a unei suduri de **teren** active (dosarul nu suprascrie terenul) |
| `foaie_alt_tronson` | blocant | mai mult de 2 indicative ale altui tronson |
| `fara_randuri` | blocant | niciun indicativ al tronsonului |
| `racord_alt_tronson` | avertisment (rând) | sudura de racord aparține tronsonului următor (§5.7); se raportează și se sare (cel mult 2) |
| `cod_diferit_pachet` | avertisment (rând) | țeava din `executie_tevi` are alt `sudura_cod` decât indicativul din schemă (validarea 7; schema la zi câștigă, D12) |
| `km_diferit_pachet` | avertisment (rând) | km-ul din schemă (`km_m`) diferă de `poz_km_m` al țevii legate cu mai mult de `c_km_toleranta_m` = 1,00 m (1,00 = ok, 1,01 = avertisment); detaliul dă cheia, ambii km și toleranța; doar la `legatura = 'teava'` cu `poz_km_m` nenul |
| `serie_ambigua_pachete` / `serie_ambigua_stoc` | avertisment (rând) | aceeași serie pe mai multe țevi / bucăți (rămasă nedepartajată, §7.1) |
| `departajat_sudura` / `departajat_lungime` | avertisment (rând) | (20270133a) seria e pe mai multe poziții (țeavă tăiată) și a fost aleasă UNA după codul sudurii din pachet / după lungime (§7.1); detaliul dă cheia, seria, numărul pozițiilor, pachetul + poziția aleasă (și lungimile) |
| `departajare_conflict` | avertisment (rând) | (20270133a) codul sudurii și lungimea arată poziții diferite → rămâne `ambigua` (§7.1) |

`legatura`: `teava` (exact o țeavă cu seria în pachetele proiectului — același tronson are prioritate), altfel `bucata` (exact o rădăcină activă în
`magazie_bucati`), altfel `nerezolvata` (serie absentă) / `ambigua` / `fara_serie`. Nu se creează bucăți fictive și nici rânduri în `izo_suduri_capete`
(partea amonte / aval și litera capătului nu există în dosar); legătura stă în `izo_dosar_suduri`.

`operatie`: `adaugata` (identitate nouă), `modificata` (sudura dosar există; `schimbari` ⊆ poanson, data_sudura, serie, sarja, lungime_m, refacuta,
remediere (`R` → `R2` pe aceeași sudură = `remediere` singur; `R` → fără `R` = `refacuta` + `remediere`), legatura, cod_pachet — adică și reconcilierea recalculată: o țeavă cu `sudura_cod` corectat în pachet între importuri face sudura „modificată” doar prin
`cod_pachet`, cu perechea în istoric; km-ul din schemă NU intră în diff, nefiind stocat), `neschimbata`. `disparute` = sudurile dosar active ale tronsonului
absente din sursa nouă. `poz_km_m` = km-ul țevii legate (NULL fără țeavă), afișat lângă `km_m` din schemă.

### `fn_izo_dosar_aplica(p_proiect, p_tronson, p_import_id, p_payload, p_motiv, p_amprenta) → jsonb` — aplicarea, totul-sau-nimic
* `p_import_id` = cheia per intenție a clientului (UUID / `^[A-Za-z0-9_.:-]{3,80}$`), refolosită la retry; `p_motiv` obligatoriu (3..500);
  `p_amprenta` = `amprenta` din planul previzualizat și confirmat (hex 64, obligatorie).
* Lock-uri (L01 / L06), înaintea verificărilor: `pg_advisory_xact_lock_shared('gazpet.livrare_migrare')` → lock consultativ exclusiv pe cheia
  (proiect, import_id) → proiect FOR SHARE → tronson FOR UPDATE → sudurile tronsonului FOR UPDATE. Apoi planul (dreptul, validările, diff-ul) sub lock.
* Ordinea verificărilor (nimic scris la vreun refuz):
  1. **identitatea cererii** pe (proiect, `import_id`): tronson + `sha256(payload)` + motiv + amprentă identice cu importul existent → rezultatul anterior,
     `duplicat: true` (retry după o eroare de rețea, L04 / L05); orice alt argument pe aceeași cheie → 23505 „exista deja cu alt continut” (nu
     rezultatul altui tronson, nu motivul vechi tăcut);
  2. **confirmarea veche** (L03): amprenta planului recalculat sub lock ≠ `p_amprenta` → **40001** „starea tronsonului s-a schimbat de la previzualizare”
     — ecranul previzualizează din nou și cere o confirmare nouă (cheie nouă); altfel A ar putea anula suduri adăugate de B între timp;
  3. plan cu blocante → 22023;
  4. aceeași sursă (`fisier_sha256` + `foaie`) deja aplicată pe proiect → 23505 `sursa_deja_importata:<id>`.
* Scrierile: `adaugata` → INSERT în `izo_suduri` (sursa `dosar`, stare `aprobata`, tip `linie`, declaratie_id NULL, data_sudura din payload sau NULL,
  poanson) + `izo_dosar_suduri` + istoric; `modificata` → UPDATE poanson / data_sudura / dosar_import_id + proveniența + istoric;
  `disparuta` → stare `anulata` + istoric. Fiecare scriere trece prin marcajul E4b (`fn_izo_suduri_marcheaza`, imaginea exactă).
* Istoricul (`izo_dosar_istoric`): `inainte` / `dupa` = **imaginile complete** `{ sudura: rândul izo_suduri, dosar: rândul izo_dosar_suduri }`, citite
  înapoi din tabele (nu din plan); `inainte` lipsește doar la `adaugata`. Forma e impusă de CHECK, deci și o schimbare doar de proveniență (șarjă,
  serie, lungime, refacere, legătură) are perechea întreagă.
* Răspuns: `{ import_id, duplicat, numar: {...}, avertismente }` (avertismentele planului, inclusiv `km_diferit_pachet`, rămân și în `izo_dosar_importuri.rezultat`).
* Concurență: două importuri pe același tronson se serializează pe tronson; al doilea primește 40001 (starea s-a schimbat) sau, cu aceeași cheie și
  aceleași argumente, `duplicat: true` (lock-ul pe cheie). RPC-urile E4b și importul de stoc intră cu `fn_izo_blocheaza_locuri` (proiect FOR SHARE →
  tronson FOR SHARE), iar INSERT-ul unei suduri de teren ține KEY SHARE pe tronson prin FK: tronsonul FOR UPDATE al importului se exclude cu ambele, deci
  importul și orice scriere de teren / stoc pe tronson se serializează în aceeași ordine (proiect → tronson → rânduri), fără ciclu. Cine ajunge al doilea
  vede starea comisă a primului: importul prin amprentă (40001; o sudură de teren nouă apare la previzualizarea următoare ca `exista_din_teren`), E4b
  prin propriile verificări. Proba cu două sesiuni reale: `supabase/tests/20270117a_izometrie_suduri_dosar_concurenta.sh` (clonă / cluster dispensabil).

## 4. Tabelele

* `izo_suduri` + `sursa` (`'dosar'`; **NULL = teren**, pentru că garda E4b compară imaginea exactă a rândului cu marcajul RPC-ului de teren, care nu
  cunoaște coloanele noi — un DEFAULT ar refuza toate inserările de teren), `dosar_import_id`; **fără coloană de km** (poziția = `executie_tevi.poz_km_m`
  a țevii legate); `declaratie_id` și `data_sudura` NULL-abile doar pe `dosar` (CHECK `izo_suduri_dosar_ck`). Citirea „teren / dosar”: `fn_izo_sudura_sursa(sursa)`.
* `izo_dosar_importuri` (un rând pe aplicare: tronson, cheia, fișier + foaie + sha256, sha256 al payload-ului, `amprenta_plan`, motivul, rezultatul),
  `izo_dosar_suduri` (1:1 cu sudura dosar: rândul din fișier, indicativul brut, `refacuta` + `remediere` (smallint 0..9, CHECK `izo_dosar_suduri_remediere_ck`:
  `refacuta = (remediere > 0)`), seria, șarja, lungimea, poansonul, `legatura`, `teava_id` / `bucata_id` ca referințe la momentul importului, `cod_pachet`; fără km),
  `izo_dosar_istoric` (append-only, imagini `{sudura, dosar}`).
* Citirea tabelelor noi = `fn_izo_citire(proiect)` (owner sau atribuire activă pe proiect), ca `izo_suduri`. Clienții au doar SELECT. Postcondiția
  migrării compară politicile **exact** (rol, comandă, expresia deparsată), nu doar numărul lor.
* Secvențele identity ale tabelelor noi (`izo_dosar_*_id_seq`) nu au **niciun** drept în afara proprietarului — nici USAGE pentru `izo_montaj_writer`:
  o coloană identity își ia valoarea intern (fără verificarea dreptului), iar poarta E4 „ACL schema/secvente” (`fn_izo_porti_e4_lipsa`, 20261111a) ține
  lista exactă a secvențelor pe care scriitorul are USAGE (proba pe clonă din 30.11.2026 a picat pe un GRANT USAGE în plus; lista porții nu se lărgește
  aici). Proba PGlite reproduce regula porții, nu doar stub-ul ștampilelor.
* Gărzi: `a0_izo_suduri_proiectie` (E4b, neatins) + `a1_izo_suduri_dosar` (sursa imuabilă; dosar doar ca `izo_montaj_writer`; teren doar ca
  `izo_teren_editor`, fără coloanele dosar); ștergerea / trunchierea tabelelor noi și modificarea istoricului = 42501 pentru oricine. Rolul
  `izo_montaj_writer` (fără LOGIN, fără membri cu INHERIT) ar putea scrie direct cu marcajul E4b dintr-o sesiune administrativă, ca și azi — izolarea
  lui e premisa, nu obiectul migrării.

## 5. Remedierea numerotată: ce depinde de ce (30.11.2026)

* **20270117a (S1) nu cere 20270120a** și nici invers prin precondiții: S1 acceptă normalizatorul v1 sau v2 (§3) și se comportă după cel instalat
  (v1: `remediere_numerotata` blocant; v2: remedieri numerotate). **20270120a** (#1239) înlocuiește normalizatorul și cere starea exactă 20270114a + 20270115b
  (7 tabele `sud_`, 15 funcții `fn_sud_`, `fn_sud_export_inregistreaza` = corpul 20270115b); 20270117a nu creează obiecte `sud_` / `fn_sud_`, deci nu o deranjează.
  Atenție (constatare, nu obiectul S1): **20270116a** (#1224, PR1b) adaugă 5 tabele `sud_*`, funcții `fn_sud_*` și rescrie `fn_sud_export_inregistreaza`, deci
  după aplicarea ei pe producție preflight-ul 20270120a de azi (c03e0154) refuză până la rebazarea lui.
* **Ordinea propusă**: 20270116a (aplicată de Izometrie) → **20270117a** (S1) → merge PR-import #1229 + deploy → 20270120a (după rebazarea #1239 pe 20270116a).
  Până la 20270120a, rândurile cu `R2`..`R9` din schemele de montaj apar în ecran ca blocante `remediere_numerotata` (fișierul respectiv se importă după
  20270120a); cu 20270120a aplicată, același ecran și același server le importă ca remedieri, fără alt deploy.
* **Cititorul / ecranul** (#1229): previzualizarea locală marchează rândurile cu `R<cifră>` ca `remediere_numerotata` (avertisment, nu blocant local — identitatea
  o stabilește serverul, singura definiție) și le trimite în payload; planul serverului e autoritatea (blocant sau remediere). Coloana „R” a tabelului arată
  `R` / `R2` / … din `remediere`; forma planului cere câmpul `remediere` prezent (întreg 0..9) pe fiecare rând.

## 5b. Mai multe fișiere pe același tronson (02.12.2026, fără migrare)
Pachetul final al unui tronson poate fi împărțit în două sau mai multe xlsx („… FINAL 1” + „… FINAL 2”, fiecare cu foaia lui). Ecranul acceptă 1..9 fișiere
pentru același tronson, în **ordinea aleasă** (afișată ca F1, F2 …, cu ↑ / ↓ / ✕ și „+ încă un fișier”). Fiecare fișier se citește cu regulile de mai sus,
apoi citirile se compun (`compuneCitiri`, `src/lib/izoImportSuduriDosar.js`) într-o singură citire → o singură previzualizare, un singur plan, o singură aplicare.
**Un singur fișier = citirea lui neschimbată** (payload identic cu cel de dinainte).
* **Reguli la compunere** (probleme = blocante locale, nimic nu ajunge la server): același format în toate fișierele; fiecare fișier spune tronsonul și e
  același în toate (`fișierele sunt ale unor tronsoane diferite: F1 T3, F2 T4`); același conținut ales de două ori = refuz; un fișier fără niciun rând de
  sudură = refuz; cel mult 9 fișiere.
* **Aceeași sudură (aceeași cheie normalizată) în două fișiere** = blocant `sudura_in_doua_fisiere` cu ambele poziții (`T3S12 (F1:322 și F2:97)`) — nu se
  alege tacit una. În același fișier rămâne `indicativ_dublat` (cu pozițiile `Fk:rând`). Și remedierile numerotate: identitatea de bază a unui `R2…` vine
  din normalizatorul aliniat cu serverul (`T3S5R2` → `T3S5`), deci `T3S5` în F1 + `T3S5R2` în F2 (sau R2 în ambele) = tot `sudura_in_doua_fisiere`; o
  pereche sudură + R2 în ACELAȘI fișier o decide serverul, ca la un singur fișier. Tabelul pe fișier arată separat sudurile și remedierile R2….
* **Racordurile și rândurile sărite** se raportează pe fișierul lor (avertismentele au `Fk:rând`, tabelul fișierelor are numărătorile pe fișier). Plafonul
  de racorduri (cel mult 2) rămâne pe tot importul, ca la server.
* **`rand` în payload** = `k·100000 + rândul din fișierul k` (F2:97 → 200097; încape în 1..1000000 pentru k ≤ 9 și rânduri ≤ 99 999). Rămâne decodabil
  și din `izo_dosar_suduri.rand`, cu lista fișierelor din `fisier`.
* **Proveniența în coloanele de azi**: `fisier` = numele fișierelor în ordinea aleasă, separate de ` | ` (≤ 300 caractere, altfel refuz, nu tăiere);
  `foaie` = foile, sortate, separate de ` | ` (≤ 200); `fisier_sha256` = **amprenta compusă** = SHA-256 al manifestului canonic
  `izo_dosar_compus_v1` + câte o linie `<sha256 fișier>\t<foaie>` pe fișier, liniile sortate. Același set de fișiere în altă ordine = aceeași sursă
  (refuz `sursa_deja_importata` la reimport); un set diferit (ex. doar F1, apoi F1 + F2) = altă sursă.
* **Ce NU încape fără migrare**: amprenta fiecărui fișier în parte (BD are un singur `fisier_sha256`), deci legătura „același fișier” cu încărcarea comună
  a schemei (§1, PR #1224) se pierde pentru importurile compuse. Propunere separată (neinclusă, versiune de cerut): o coloană `surse jsonb` pe
  `izo_dosar_importuri` (`[{ fisier, foaie, fisier_sha256, randuri }]`, CHECK pe formă), scrisă de `fn_izo_dosar_aplica` din payload, cu serverul
  recalculând amprenta compusă din ea.

## 6. Ce rămâne pentru alte felii
* Data sudurii (nu e în nicio sursă): rămâne NULL = marcaj; S3 / S4 o cer sau o completează din PVLA.
* Poanson → sudor / echipă: S9a. Capetele (amonte / aval) și banda de montaj: S11. Stocul de țevi al Lotului 1: importul de stoc (`izoImportStoc.js`).
* Km pentru schema internă: din antetul benzilor (nu e în „Centralizator”); S11 sau o versiune viitoare a cititorului. Oricum doar comparat cu `poz_km_m`.
* Încărcarea comună a schemei de montaj (o dată, de MP, pe tronson; clasa de locație D17 din același fișier): PR #1224 / ecranul Izometrie; S1 se leagă prin `fisier_sha256`.

## 7. Re-legarea la pachetele încărcate după import (20270133a, 03.12.2026)
Cazul (Lot 1): importurile din dosar ale lui T5 / T6 / T9 au intrat **înaintea** pachetelor de lansare, deci `izo_dosar_suduri.legatura = 'nerezolvata'`
pe 405 / 419 / 439 de suduri. Pachetele există acum; reimportul aceleiași foi e refuzat corect de garda sursei (`sursa_deja_importata`, 23505), iar garda
**nu se ocolește**. Re-legarea reface DOAR legătura, din seria stocată la import, fără să reimporte nimic.
* **O singură regulă** (L19): `fn_izo_dosar_reconciliaza(proiect, tronson, tronson_nr, cheie, serie, km, lungime)` — regula din §3 (serie canonică; pachetele
  proiectului, același tronson are prioritate; rădăcinile active din stoc; avertismentele `cod_diferit_pachet`, `km_diferit_pachet` cu toleranța 1,00 m,
  `serie_ambigua_pachete`, `serie_ambigua_stoc`), mutată din `fn_izo_dosar_plan` cu interogările neschimbate, + **departajarea** (§7.1). Planul de import o
  cheamă pe fiecare rând (lungimea din fișier), re-legarea pe fiecare rând dosar (lungimea stocată la import). Pe tot ce nu e `ambigua`, **rezultatul
  planului de import e neschimbat octet cu octet, cu amprenta** (proba de paritate: `scripts/pglite/test_izometrie_dosar_relega_local.mjs`, 44 de payload-uri
  înainte / după migrare și după revenire). INVOKER, fără EXECUTE pentru clienți.
* **7.1 Departajarea seriei pe mai multe poziții** (cerința 03.12.2026; date reale Lot 1: 73 de suduri `ambigua` = țevi tăiate, T1 12, T2 18, T3 13, T4 27,
  T5 2, T9 1): când seria apare pe MAI MULTE poziții candidate (aceeași condiție ca numărătoarea: același tronson are prioritate), în locul lui `ambigua`:
  1. exact O poziție are `sudura_cod` cu aceeași **cheie normalizată** (`fn_sud_cod_normalizeaza(cod, tronson)->>'cheie'` = cheia rândului) → acea poziție
     (`departajat_sudura`; ex. două bucăți egale de 1,50 m pe aceeași serie);
  2. altfel, exact O poziție are `|lungime_m − lungimea din schemă| ≤ 0,01 m` (0,010 da, 0,011 nu) → acea poziție (`departajat_lungime`). Fără lungime în
     schemă sau pe poziție = criteriul nu se aplică pe ea. Dacă codul se potrivește pe mai multe poziții, lungimea trebuie să aleagă una DINTRE ele;
  3. codul și lungimea arată poziții diferite → `ambigua` + `departajare_conflict` (nu se alege);
  4. altfel `ambigua` — ex. **dublura de graniță** (aceeași țeavă ca ultima poziție a unui pachet și prima a următorului, aceeași lungime, fără cod):
     nu se alege la întâmplare între două poziții identice.
  Poziția aleasă se tratează exact ca o serie unică (bucata din stoc, `cod_diferit_pachet`, `km_diferit_pachet`). Ecranele (importul și re-legarea) arată
  vizibil câte suduri au fost departajate și câte au rămas în conflict (`departajari()` din `src/lib/izoDosarRelega.js`); regula e DOAR pe server.
  Amprenta re-legării include și lungimea stocată a rândurilor dosar.
* **`fn_izo_dosar_relega_plan(p_proiect, p_tronson) → jsonb`** (DEFINER, STABLE, nu scrie): rândurile `izo_dosar_suduri` ale sudurilor dosar **neanulate**
  ale tronsonului; cheia = `T<n>S<nr><sufix>` (ca „dispărutele”). Întoarce `{ tronson_nr, numar: { total, schimbate, neschimbate }, inainte: { teava, bucata,
  nerezolvata, ambigua, fara_serie }, dupa: { … }, tranzitii: { "din>in": n }, randuri: [{ dosar_id, sudura_id, cheie, rand, serie, din: { legatura, teava_id,
  bucata_id, cod_pachet }, in: { … } }] (doar cele care se schimbă), avertismente: [{ cod, detaliu, rand, cheie, sudura_id }], amprenta }`. „Se schimbă” = oricare
  dintre legătură, țeavă, bucată, cod din pachet (aceleași câmpuri ca diff-urile `legatura` + `cod_pachet` ale importului). **Km-ul din schemă nu e stocat**
  (decizia 28.11.2026), deci re-legarea nu compară km-ul: `km_diferit_pachet` rămâne al importului.
* **`fn_izo_dosar_relega(p_proiect, p_tronson, p_motiv, p_amprenta) → jsonb`** (DEFINER): dreptul (înaintea lock-urilor) → rândurile: proiect FOR SHARE →
  tronson FOR SHARE (se exclude cu importul, care îl ia FOR UPDATE) → rândurile dosar ale tronsonului ORDER BY id FOR UPDATE → **protocolul lock-ului pe
  proiect** (20261102a): `fn_izo_lock_proiect(proiect, true)` = ACCESS SHARE pe pachete / țevi / tronsoane / bucăți, apoi lock-ul consultativ EXCLUSIV
  `(73010, proiect)`, pe care scriitorii surselor reconcilierii (gărzile pachetelor / țevilor, bucățile beneficiar, registrul, intrările E4b) îl iau
  PARTAJAT → între recalculare și COMMIT sursele nu se mai schimbă (review Jakarinos r1 P1). Tronsonul e FOR SHARE, nu FOR UPDATE: inserarea unui pachet
  ține lock-ul partajat și cere apoi KEY SHARE pe tronson (FK) — un FOR UPDATE aici ar face ciclu. → pachetele proiectului FOR UPDATE NOWAIT și țevile lor
  FOR SHARE NOWAIT (review r2 P1: un scriitor care a citit proiectul VECHI al unui pachet mutat ține lock-ul partajat pe alt proiect; rândurile lui necomise
  se văd aici → refuz **PT409** (HTTP 409 prin PostgREST; 55P03 ar fi venit ca HTTP 500 = „necunoscut” în ecran — review r3), nimic scris, ecranul cere
  reîncercarea; NOWAIT nu așteaptă, deci nu face ciclu) → planul recalculat sub lock →
  amprenta confirmată (≠ = **PT412** = HTTP 412, refuz cert — 40001 ar ajunge ca HTTP 500 = „necunoscut” în ecran; nimic scris: un import, o scriere de teren sau o corectare în pachet între previzualizare și aplicare) → scrie DOAR
  `legatura`, `teava_id`, `bucata_id`, `cod_pachet`, `actualizat_la`. NU atinge `izo_suduri` (identitate, poanson, dată, server_ver), sursa importului,
  `izo_dosar_istoric`. Motivul 3..500 (22023). Întoarce `{ relegare_id, schimbate, numar: { …, inainte, dupa, tranzitii } }`.
* **Idempotentă**: a doua rulare = 0 schimbări, **nimic scris** (`relegare_id: null`). Fără cheie per intenție (nu e cantitate / bani / mail): după un
  răspuns pierdut, ecranul cere o previzualizare nouă — dacă a trecut, arată 0 schimbări; o reîncercare cu amprenta veche primește PT412.
* **Dreptul** = cel al importului: `fn_sud_drept(proiect, 'scriere')` (owner sau managerul proiectului). Responsabilul CTC NU îl are (20270121a i-a dat
  doar buletinele NDT). Ecranul arată butonul doar cu dreptul; serverul verifică oricum (42501).
* **Urma**: `izo_dosar_relegari` (append-only; UPDATE / DELETE / TRUNCATE refuzate de trigger): proiect, tronson, motivul, amprenta confirmată, `creat_de`
  (din `auth.uid()`), `creat_la`, `n_schimbate`, `numar` (numărătorile înainte / după + tranzițiile) și `schimbari` = imaginile COMPLETE înainte / după ale
  rândurilor schimbate. Citire ca importurile (`fn_izo_citire`); fără scriere pentru clienți. `izo_dosar_istoric` nu se folosește: cere un import (FK, NOT NULL).
* **Ecranul**: în „📥 Import suduri (dosar)”, pe tronsonul ales, cardul „Legăturile cu pachetele de lansare” (`src/IzoDosarRelega.jsx`, logica în
  `src/lib/izoDosarRelega.js`): „Recalculează legăturile cu pachetele” → tabelul „Acum / După” pe tip, tranzițiile, rândurile, avertismentele → motiv +
  confirmare → „Aplică re-legarea (N)” → rezultatul. Blocat cât importul are o aplicare în curs / necunoscută.
* **Revenirea** (`supabase/revenire/20270133a_izometrie_dosar_relega_ROLLBACK.sql`): refuză cât există rânduri în `izo_dosar_relegari`; repune planul
  20270117a verbatim. Legăturile refăcute rămân (sunt cele pe care le-ar calcula și un import nou). Excepție: legăturile **departajate** (§7.1) scrise de
  un import după migrare rămân și ele `teava`, dar planul 20270117a repus le-ar calcula `ambigua` → un reimport după revenire le arată ca schimbare de legătură.
