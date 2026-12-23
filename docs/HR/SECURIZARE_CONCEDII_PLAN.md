# Securizarea `hr_cereri_concediu` — plan și inventar (PR separat, ÎNAINTEA portalului)

Data: 19.12.2026 · Decizia lui Răzvan (19.12, prin coordonatoare): securizarea se face prima. Stare: **PLAN + inventar** (read-only); migrarea și codul se scriu de cdx / Rocky, verificate de sesiunea „Portal angajat”. **Nimic aplicat în producție.** Aplicarea: coordonatoarea, cu SHA + probă pe clonă + „da” Răzvan pe migrare.

## 1. Problema (verificată în producție, 19.12)
Politicile `hr_cereri_sel` (SELECT), `hr_cereri_upd` (UPDATE), `hr_cereri_ins` (INSERT) sunt `TO authenticated` cu `auth.uid() IS NOT NULL`, iar rolul `authenticated` are `INSERT, SELECT, UPDATE, DELETE, REFERENCES, TRIGGER` pe tabel. Efect: **orice cont ERP logat** (inclusiv viitoarele conturi „teren” dacă ar fi `authenticated`) poate citi toate cele 1103 cereri și poate modifica `status`, semnături, perioade, `pdf_path`, `aprobator_id`, direct prin PostgREST. Nu există politică `DELETE` (deci ștergerea din UI nu are efect — vezi §5).

## 2. Inventar — cine atinge tabelul azi
| Consumator | Cum | Impact al restrângerii |
|---|---|---|
| `src/TabConcedii.jsx` (montat în `HR.jsx`, tab `concedii`) | `select('*')`; `update` (semnare MP / HR, respingere, perioadă, `pdf_path`, `scan_path`); `insert` (cerere nouă `erp`, import scanat `import_scanat`); `delete` (ștergere + rollback la import eșuat) | **Trebuie mutat pe RPC** (scrieri). Citirea directă rămâne pentru HR / owner |
| Edge `concediu-mobil` (v37, `verify_jwt=false`) | `service_role`: citește / inserează cereri (`sursa='mobil'`), citește `v_hr_sold_co` | **Neafectat** (service_role sare peste RLS; grants neschimbate pentru el) |
| `fn_concediu_consolidare` / `fn_concediu_reconciliere` / `fn_concediu_autogen` (toate `SECURITY DEFINER`, owner postgres) + cron 16 / 48 | scriu / citesc tabelul | **Neafectate** (tabelul nu are `FORCE ROW LEVEL SECURITY`) — de dovedit în teste |
| Triggerul `trg_hr_cereri_touch` (`fn_hr_cereri_touch`, DEFINER, doar `updated_at`) | BEFORE UPDATE | Neschimbat. **Nu există** trigger de stare în producție (planul r3 îl cerea, dar nu e implementat) |
| Views / alte funcții | `pg_depend` și `prosrc`: **niciun view** nu depinde de tabel; doar cele două funcții de mai sus îl citesc | — |
| `scripts/portal/inventar_prod_e1.sql`, `scripts/sec/test_20261116a.sh` | inventare / teste de securitate | Doar referințe, de reverificat |
| Tichete / alte module | grep în `src/`, `supabase/functions/`, `scripts/`: **nicio** referință în afară de cele de mai sus | — |

Date: 3 cereri au `aprobator_id` ≠ Natalia; `semnat_mp_de` apare la 2 profile, **ambele** cu modulul `hr` editor / admin sau owner (deci nimeni din afara HR nu a semnat). UI-ul permite și unui non-HR care e `aprobator_id` să semneze pasul MP (`potSemnaMp`), dar un asemenea om nu poate deschide tabul HR → cale practic nefolosită; după restrângere dispare (e intenționat, vezi §4).

## 3. Ținta (restrângere + RPC)
**Predicat „HR” unic:** `fn_concediu_este_hr(uid)` = `profiles.is_owner` SAU `user_module_access` cu `module = 'hr'` și `access_level IN ('editor','admin')` (în producție: 3 owneri + 8 editori + 1 admin). **Nu** `hr.*` și **nu** `viewer`: cei cu doar `hr.training` / `hr.personal` / `hr.autorizatii` / `hr.recrutare` (viewer) nu primesc concediile.

1. **Politici:** `DROP` cele 3; `SELECT` nou `hr_cereri_sel_hr` `TO authenticated` `USING (fn_concediu_este_hr())`. **Fără** politici INSERT / UPDATE / DELETE pentru `authenticated`. `REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER` de la `authenticated` (rămâne `SELECT`); `anon` n-are drepturi (verificat). `service_role` și `postgres` neschimbate.
2. **RPC-uri** (`SECURITY DEFINER`, `search_path = public, pg_temp`, `REVOKE ... FROM PUBLIC, anon`, `GRANT EXECUTE TO authenticated`; fiecare începe cu `IF NOT fn_concediu_este_hr(auth.uid()) THEN RAISE 42501`; fiecare scrie un rând în jurnal): 
   - `fn_concediu_hr_creeaza(angajat, start, sfarsit, nr_zile, sursa 'erp'|'import_scanat', aprobator, observatii)` → id; `an` = anul lui `start`; status `depusa`.
   - `fn_concediu_hr_semneaza(id, rol 'mp'|'hr')`: păstrează tranzițiile de azi din UI — `mp`: `depusa → aprobata_mp`; `hr`: `aprobata_mp → aprobata`; `semnat_*_de = auth.uid()`, `semnat_*_la = now()`; CAS pe starea așteptată (0 rânduri = eroare cu cod clar).
   - `fn_concediu_hr_respinge(id, motiv)`: din `depusa` / `aprobata_mp` → `respinsa`.
   - `fn_concediu_hr_actualizeaza_perioada(id, start, sfarsit, nr_zile)`: doar în `depusa` / `aprobata_mp` (ca `potEdita`); `an` = anul lui `start`.
   - `fn_concediu_hr_seteaza_fisier(id, camp 'pdf_path'|'scan_path', cale)`: cale validată (`concedii/<employee_id>/...`).
   - `fn_concediu_hr_sterge(id)`: șterge cererea (vezi §5) și înregistrează în jurnal.
3. **Jurnal** `hr_cereri_concediu_jurnal` (append-only: RLS + `SELECT` doar owner / HR, fără drepturi de scriere pentru clienți; scris doar de RPC-uri): cerere, acțiune, cine (`auth.uid()`), vechi / nou (jsonb), moment.
4. **UI:** `TabConcedii.jsx` — toate scrierile pe RPC-uri; citirea `select('*')` rămâne. Un non-HR care ajunge în tab vede lista goală (nu eroare). Nicio altă schimbare vizuală.
5. **Revenire:** `supabase/revenire/..._ROLLBACK.sql` — repune exact cele 3 politici originale și grants-urile, șterge RPC-urile și helperul; jurnalul se păstrează (se redenumește) dacă are rânduri.
6. **Livrare:** prin `scripts/livrare_migrare.sh` (runner), apply + rollback + reapply pe clonă; apoi migrarea pe producție doar după „da” Răzvan, aplicată de coordonatoare.

## 4. Ce NU face acest PR
Nu implementează portalul, versiunea cererii, rutarea la manager de proiect, RPC-urile managerului sau reasignarea (sunt în `PORTAL_ANGAJAT_SPEC.md`, etapa următoare, peste această bază). Nu schimbă edge-ul `concediu-mobil`, nu atinge `hr_concediu_tokens` și nu modifică datele existente.

## 5. De decis / de știut (Răzvan)
- **Ștergerea nu funcționează azi:** nu există politică `DELETE`, deci, conform semanticii RLS din PostgreSQL, `delete()` din UI nu ar șterge niciun rând (fără eroare), dar fișierele din storage se șterg — **de dovedit în probă**. RPC-ul `fn_concediu_hr_sterge` o face să funcționeze cu adevărat (ireversibilă, cu jurnal). **Decizie:** o păstrăm funcțională (A, recomandat, cu confirmarea existentă din UI) sau o dezactivăm (B: butonul dispare).
- **Restrângerea la modulul `hr` editor / admin + owner** (nu `hr.*`, nu viewer) e o schimbare de acces în sensul strângerii; cele 4 intrări `hr.*` viewer (training, personal, autorizatii, recrutare) nu mai văd concediile.
- **Cererile semnate de un aprobator non-HR** (cazul `potSemnaMp` cu `aprobator_id` ≠ HR) nu mai sunt posibile; azi nu există cazuri în date.

## 6. Teste obligatorii (harness PG17 + vitest)
Ca non-HR `authenticated` și ca viewer `hr.training`: `SELECT` = 0 rânduri; `INSERT` / `UPDATE` / `DELETE` directe refuzate; RPC-uri → 42501. Ca HR editor / admin și owner: citire completă; fiecare RPC (cu CAS și refuzuri pentru tranziții nepermise, perioadă pe cerere aprobată, cale de fișier invalidă); jurnal scris; `anon` și `service_role`. Cron / funcții DEFINER (`fn_concediu_consolidare`, `fn_concediu_reconciliere`, `fn_concediu_autogen`) funcționează cu politicile noi. Revenire: apply → rollback → reapply, cu starea exactă a politicilor. UI: test static că `TabConcedii.jsx` nu mai conține `.from('hr_cereri_concediu').insert|update|delete`, plus vitest pe logica nouă dacă există.
