# CTC — accesul la proiectul cărții în RPC-urile S0a / S0b (migrarea 20270130b)

Decizia owner-ului (03.12.2026, varianta A): migrare separată, mică, înaintea S4a (20270131a). Doar corpurile funcțiilor: nicio politică, niciun drept pe
tabele, nicio dată atinsă. Owner-ul și conturile cu acces la proiect lucrează exact ca azi.

## 1. Scopul

RPC-urile S0a (scheletul cărții) și ale registrului S0b se aliniază la convenția S9a / S6 / S4a: pe lângă dreptul pe modulul CTC, cer și accesul la
proiectul cărții în Execuție (`fn_executie_proiect_permis(proiect, false)`), cu aceleași restricții pe proiect ca restul modulelor.

## 2. Inventarul (RPC-urile S0a / S0b / S9a / S6 care scriu sau întorc date ale unei cărți)

| Felia | Funcția | În 20270130b |
|---|---|---|
| S0a | `fn_ctc_config_noua`, `fn_ctc_unitate_adauga`, `fn_ctc_unitate_retrage`, `fn_ctc_pccvi_rand_salveaza`, `fn_ctc_pccvi_confirma` | aliniate aici |
| S0b | `fn_ctc_registru_emite`, `_tipareste`, `_versiune_noua`, `_anuleaza`, `_scan`, `_avanseaza`, `_bifa`, `_bifa_retrage`, `_serie_istorica`, `_import_istoric` | aliniate aici |
| S0b | `fn_ctc_doc_sursa_garda` (trigger BEFORE pe `ctc_documente_carte`, sursele noi) | **NU aici** (03.12.2026, varianta B): neschimbată; intră în migrarea politicilor de citire S0a / S0b (§5) |
| S0b | `fn_ctc_registru_intentie`, `fn_ctc_registru_aloca` (interne, fără EXECUTE pentru clienți) | neschimbate (chemate doar din RPC-urile de mai sus) |
| S0a | `fn_ctc_pccvi_amprenta` (INVOKER, citește sub RLS-ul apelantului) | neschimbată |
| S9a | `fn_ctc_executie_salveaza` / `_retrage`, `fn_ctc_sudor_adauga` / `_retrage`, `fn_ctc_sudori_propune` / `_verificare`, `fn_ctc_titulari`, `fn_ctc_semnatari_perioade` / `_verifica` | neschimbate (au deja accesul pe proiect) |
| S9a | procedurile, poansoanele, domeniile, `fn_ctc_sudori_persoane` | neschimbate (date ale firmei, nu ale unei cărți) |
| S6 | `fn_ctc_subtraversare_salveaza` / `_anuleaza` | neschimbate (au deja accesul pe proiect) |

## 3. Ce face 20270130b

Corpul nou = corpul aplicat (VERBATIM) + blocuri inserate, marcate `-- >>> 20270130b … -- <<< 20270130b` (generatorul `scripts/pglite/genereaza_20270130b.cjs`;
proba verifică: corpul nou fără blocuri = corpul aplicat, octet cu octet):

1. **PRE** (toate 15): imediat după dreptul pe carte, înaintea oricărui răspuns diferențiat (validări, cheia de intenție, stări) — accesul la proiectul cărții
   în Execuție, același 42501 ca o carte inexistentă.
2. **RETRY** (cele 10 ale registrului, cu cheie de intenție): la reîncercarea cu o cheie deja scrisă, dreptul pe carte și accesul sunt reverificate înainte de
   rezultatul vechi.
3. **FINAL** (toate 15): imediat înaintea rezultatului (ultima instrucțiune, după toate lock-urile, așteptările și scrierile), dreptul și accesul reverificate
   pe proiectul efectiv — acces retras oricând în timpul cererii = 42501, tot ce a scris cererea se anulează.
4. **INCEPUT** (doar `fn_ctc_unitate_retrage`, singura care valida motivul înaintea dreptului): dreptul pe cartea unității și accesul, înaintea oricărei validări.

Nivelul accesului = citire în Execuție: scrierea CTC o dă modulul CTC; proiectul trebuie doar să fie vizibil contului. Conturile nerestrânse (fără rânduri în
`executie_acces_proiect`) și owner-ul: neschimbat. Conturile restrânse: neschimbat pe proiectele lor; pe celelalte (și pe o carte fără proiect) = 42501
(„fără drept”, ca la S9a / S6). Ecranul nu se schimbă.

Livrarea: plafonul extins 15000 + amprenta globală L15 v2 (ca 20270129a / 20270130a); LOCK-ul `ctc_carti SHARE ROW EXCLUSIVE NOWAIT` scris static, la nivelul
de sus (se poate livra și ziua cu acordul owner-ului); nu blochează lock-urile de rând ale RPC-urilor. Ordinea: 20270130a → 20270130b → 20270131a (S4a).

## 4. Probe

- `scripts/pglite/test_ctc_acces_proiect_carte_local.mjs` (PGlite): validatorul runnerului, LOCK-ul static (verificarea de zi), sursele independente
  (corpurile, DETALII, STARE 20270130a, lista celor 89), aplicarea prin runner + dry-run, manifestul L15 = `supabase/tests/20270130b_ctc_acces_proiect_carte.l15.obiecte.tsv`,
  refuzurile migrării / revenirii, aplicare → revenire → reaplicare, **acces luat în timpul cererii** pe fiecare din cele 15 funcții (injecție pe funcția de
  acces, doar în probă) + mutanți (fiecare bloc FINAL / RETRY / PRE / INCEPUT scos), poarta E2 a Izometriei.
- `supabase/tests/20270130b_ctc_acces_proiect_carte_dryrun.sql` (clona, ROLLBACK): conturi sintetice nerestrâns / restrâns / restrâns căruia i se ia accesul;
  același refuz ca pentru un id inexistent, parametrii invalizi, reîncercarea după acces luat, acces luat în timpul cererii (trigger temporar pe jurnalul cheilor).
- `supabase/tests/20270130b_ctc_acces_proiect_carte_concurenta.sh` (cluster dispensabil, două sesiuni reale): NOWAIT-ul migrării / revenirii, migrarea nu
  blochează RPC-urile, acces luat în timpul confirmării / configurației / emiterii / tipăririi / versiunii noi / anulării, acces / drept luat la reîncercare.
- `supabase/tests/20270130b_ctc_acces_proiect_carte_preview.sql` (producția, doar citire): câte conturi / cărți sunt atinse, doar numărători.

## 5. Garda surselor (în afara acestei migrări)

Garda `fn_ctc_doc_sursa_garda` e un trigger BEFORE: după verificarea lui finală instrucțiunea mai poate aștepta (de ex. unicitatea cheii primare), deci
nicio verificare din corpul ei nu poate prinde un acces retras după acea așteptare. Decizia (03.12.2026, varianta B): 20270130b n-o atinge (rămâne exact
ca azi); accesul pe proiect la legarea surselor intră în migrarea separată a politicilor de citire S0a / S0b, cu o verificare la COMMIT (trigger de
constrângere amânat), unde se schimbă oricum drepturi pe tabele.
