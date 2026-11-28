# CTC S1 — importul sudurilor „din dosar” (schema izometrică la zi): contractul BD ↔ cititor

Data: 28.11.2026 · Spec-mamă: `docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md` (§1 D1 / D10 / D12, §4 rândul S1, §5 validările 1, 6, 7) · Stare: PR-BD (migrarea
`20270117a_izometrie_suduri_dosar`, NEAPLICATĂ) + PR-import (cititorul, previzualizarea, aplicarea). Comun tuturor profilurilor de beneficiar: nimic
specific Transgaz în tabele; formatul fișierului e un detaliu al cititorului.

## 1. Ce intră în ERP

Un **import** = un fișier (o foaie), un tronson, o aplicare. Două formate citite în browser (`src/lib/izoImportSuduriDosar.js`):

| Format | Fișier | Coloane citite | Km |
|---|---|---|---|
| `centralizator_intern` | schema de montaj internă, foaia „Centralizator” (antet pe rândul 3: Indicativ sudura, Serie unica de identificare, Sarja, Lungime teava, Poanson sudor; Nr.WPS și Procedeu goale) | indicativ, serie, șarjă, lungime, poanson | lipsă (NULL) |
| `centralizator_dwg` | centralizatorul beneficiarului „înainte de lansare”, foaia CENTRALIZATOR (antet cu POZ., SERIE UNICĂ…, ȘARJĂ, CANT., TRONSON, POZ. KM, SUDURĂ) | indicativ (SUDURĂ), serie, șarjă, lungime (CANT.), km (POZ. KM) | `a+bbb.cc` → metri; `0` / gol = necunoscut |

Rândurile fără indicativ și fără serie se sar (rândurile goale ale formularului). Rândurile cu serie dar fără indicativ sunt raportate (nu intră).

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
  `lungime_m`, `km_m` numere cu cel mult 2 zecimale sau `null`; `data_sudura` `AAAA-LL-ZZ` sau `null` (nu e în nicio sursă de azi).
* Plafon: 5000 rânduri, 4 MB. Orice câmp de alt tip, prea lung sau nereprezentabil = refuz 22023 (nu tăiere, nu coerciție).

## 3. RPC-urile (ambele SECURITY DEFINER, `search_path = public, pg_temp`, fără EXECUTE pentru anon / service_role)

**Dreptul** (o singură definiție, ca buletinele NDT): `fn_sud_drept(proiect, 'scriere')` = owner sau managerul proiectului (`executie_proiecte.mp_employee_id` =
fișa contului) cu `fn_executie_proiect_permis(proiect, true)`. Editorul Execuție sau alt MP = 42501.

### `fn_izo_dosar_plan(p_proiect, p_tronson, p_payload) → jsonb` — previzualizarea, fără scriere
```
{ aplicabil, tronson_nr, blocante: [{cod, detaliu, rand?}], avertismente: [{cod, detaliu, rand}],
  numar: { total, adaugate, modificate, neschimbate, disparute, nerezolvate, racorduri, blocante },
  randuri: [{ rand, indicativ, cheie, nr, sufix, refacuta, serie, sarja, lungime_m, poanson, km_m, data_sudura,
              legatura, teava_id, bucata_id, cod_pachet, operatie, sudura_id, schimbari }],
  disparute: [{ sudura_id, cheie, nr, sufix }],
  amprenta }
```
`amprenta` = SHA-256 al planului + al perechilor `(id, server_ver)` ale **tuturor** sudurilor tronsonului (teren și dosar, anulate inclusiv). E starea pe
care utilizatorul o vede și o confirmă; ecranul o trimite neschimbată la aplicare. Orice import, anulare / declarare de teren sau schimbare în reconciliere
între previzualizare și aplicare o schimbă.
Indicativul se normalizează cu `fn_sud_cod_normalizeaza(indicativ, tronson_nr)` (regula legacy a Lotului 1: `R` final = **remediere**, scos din cheie — D1;
`cheie` = `T<tronson>S<nr><sufix>`).

| Cod | Fel | Când |
|---|---|---|
| `tronson_fara_numar` | blocant | codul tronsonului din ERP nu are număr (`T12` / `TR12` / `TR 1 FOD`) |
| `tronson_fisier_lipsa` / `tronson_fisier_diferit` | blocant | validarea 1: fișierul nu spune tronsonul / spune alt tronson (foaia „Centralizator” copiată de la T1 la T2) |
| `indicativ_necitit` | blocant (rând) | indicativul nu se citește |
| `indicativ_dublat` | blocant (rând) | aceeași identitate de două ori în fișier (`T1S5` și `T1S5R` = aceeași sudură) |
| `exista_din_teren` | blocant (rând) | identitatea e deja a unei suduri de **teren** active (dosarul nu suprascrie terenul) |
| `foaie_alt_tronson` | blocant | mai mult de 2 indicative ale altui tronson |
| `fara_randuri` | blocant | niciun indicativ al tronsonului |
| `racord_alt_tronson` | avertisment (rând) | sudura de racord aparține tronsonului următor (§5.7); se raportează și se sare (cel mult 2) |
| `cod_diferit_pachet` | avertisment (rând) | țeava din `executie_tevi` are alt `sudura_cod` decât indicativul din schemă (validarea 7; schema la zi câștigă, D12) |
| `serie_ambigua_pachete` / `serie_ambigua_stoc` | avertisment (rând) | aceeași serie pe mai multe țevi / bucăți |

`legatura`: `teava` (exact o țeavă cu seria în pachetele proiectului — același tronson are prioritate), altfel `bucata` (exact o rădăcină activă în
`magazie_bucati`), altfel `nerezolvata` (serie absentă) / `ambigua` / `fara_serie`. Nu se creează bucăți fictive și nici rânduri în `izo_suduri_capete`
(partea amonte / aval și litera capătului nu există în dosar); legătura stă în `izo_dosar_suduri`.

`operatie`: `adaugata` (identitate nouă), `modificata` (sudura dosar există; `schimbari` ⊆ poanson, km_m, data_sudura, serie, sarja, lungime_m, refacuta,
legatura, cod_pachet — adică și reconcilierea recalculată: o țeavă cu `sudura_cod` corectat în pachet între importuri face sudura „modificată” doar prin
`cod_pachet`, cu perechea în istoric), `neschimbata`. `disparute` = sudurile dosar active ale tronsonului absente din sursa nouă.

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
  poanson, km_m) + `izo_dosar_suduri` + istoric; `modificata` → UPDATE poanson / km_m / data_sudura / dosar_import_id + proveniența + istoric;
  `disparuta` → stare `anulata` + istoric. Fiecare scriere trece prin marcajul E4b (`fn_izo_suduri_marcheaza`, imaginea exactă).
* Istoricul (`izo_dosar_istoric`): `inainte` / `dupa` = **imaginile complete** `{ sudura: rândul izo_suduri, dosar: rândul izo_dosar_suduri }`, citite
  înapoi din tabele (nu din plan); `inainte` lipsește doar la `adaugata`. Forma e impusă de CHECK, deci și o schimbare doar de proveniență (șarjă,
  serie, lungime, refacere, legătură) are perechea întreagă.
* Răspuns: `{ import_id, duplicat, numar: {...}, avertismente }`.
* Concurență: două importuri pe același tronson se serializează pe tronson; al doilea primește 40001 (starea s-a schimbat) sau, cu aceeași cheie și
  aceleași argumente, `duplicat: true` (lock-ul pe cheie). RPC-urile E4b și importul de stoc intră cu `fn_izo_blocheaza_locuri` (proiect FOR SHARE →
  tronson FOR SHARE), iar INSERT-ul unei suduri de teren ține KEY SHARE pe tronson prin FK: tronsonul FOR UPDATE al importului se exclude cu ambele, deci
  importul și orice scriere de teren / stoc pe tronson se serializează în aceeași ordine (proiect → tronson → rânduri), fără ciclu. Cine ajunge al doilea
  vede starea comisă a primului: importul prin amprentă (40001; o sudură de teren nouă apare la previzualizarea următoare ca `exista_din_teren`), E4b
  prin propriile verificări. Proba cu două sesiuni reale: `supabase/tests/20270117a_izometrie_suduri_dosar_concurenta.sh` (clonă / cluster dispensabil).

## 4. Tabelele

* `izo_suduri` + `sursa` (`'dosar'`; **NULL = teren**, pentru că garda E4b compară imaginea exactă a rândului cu marcajul RPC-ului de teren, care nu
  cunoaște coloanele noi — un DEFAULT ar refuza toate inserările de teren), `dosar_import_id`, `km_m` (metri, 2 zecimale); `declaratie_id` și `data_sudura`
  NULL-abile doar pe `dosar` (CHECK `izo_suduri_dosar_ck`). Citirea „teren / dosar”: `fn_izo_sudura_sursa(sursa)`.
* `izo_dosar_importuri` (un rând pe aplicare: tronson, cheia, fișier + foaie + sha256, sha256 al payload-ului, `amprenta_plan`, motivul, rezultatul),
  `izo_dosar_suduri` (1:1 cu sudura dosar: rândul din fișier, indicativul brut, `refacuta`, seria, șarja, lungimea, poansonul, km, `legatura`,
  `teava_id` / `bucata_id` ca referințe la momentul importului, `cod_pachet`), `izo_dosar_istoric` (append-only, imagini `{sudura, dosar}`).
* Citirea tabelelor noi = `fn_izo_citire(proiect)` (owner sau atribuire activă pe proiect), ca `izo_suduri`. Clienții au doar SELECT. Postcondiția
  migrării compară politicile **exact** (rol, comandă, expresia deparsată), nu doar numărul lor.
* Gărzi: `a0_izo_suduri_proiectie` (E4b, neatins) + `a1_izo_suduri_dosar` (sursa imuabilă; dosar doar ca `izo_montaj_writer`; teren doar ca
  `izo_teren_editor`, fără coloanele dosar); ștergerea / trunchierea tabelelor noi și modificarea istoricului = 42501 pentru oricine. Rolul
  `izo_montaj_writer` (fără LOGIN, fără membri cu INHERIT) ar putea scrie direct cu marcajul E4b dintr-o sesiune administrativă, ca și azi — izolarea
  lui e premisa, nu obiectul migrării.

## 5. Ce rămâne pentru alte felii
* Data sudurii (nu e în nicio sursă): rămâne NULL = marcaj; S3 / S4 o cer sau o completează din PVLA.
* Poanson → sudor / echipă: S9a. Capetele (amonte / aval) și banda de montaj: S11. Stocul de țevi al Lotului 1: importul de stoc (`izoImportStoc.js`).
* Km pentru schema internă: din antetul benzilor (nu e în „Centralizator”); S11 sau o versiune viitoare a cititorului.
