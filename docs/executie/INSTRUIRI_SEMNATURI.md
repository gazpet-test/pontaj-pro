# Instruiri zilnice — E3b: semnături electronice (plan + fișa de securitate a–e)

Context: decizia owner-ului 12.12.2026 (pct. 6): fiecare om își înregistrează semnătura (a) printr-un **link trimis pe telefon** și (b) **pe tabletă**, în paralel; până le avem pe toate, în PDF rămâne loc liber de semnat de mână și **scanul semnat** se încarcă în ERP (făcut în E3, #1396). Semnătura unui om apare pe PV doar dacă e **pontat** și **MP-ul a confirmat prezența**. Azi: `hr_semnaturi_electronice` (14 active din 126), bucketul `hr-semnaturi` (cale `<employee_id>/<data>_<hash>.png`), citibil doar de HR / de omul însuși — deci MP-ul NU poate citi semnăturile altora direct (nici tabelul, nici fișierele).

## Piese (3 PR-uri, în ordine)
**S1 — migrarea 20270224a (mică; nu atinge `executie_proiecte`, `storage.objects`, funcții / triggere existente).** RPC-uri `SECURITY DEFINER` (search_path fix, `auth.uid()` cerut, drept verificat în cod), fără extensii (token din 2 × `gen_random_uuid()`, hash `sha256`):
- `fn_instruiri_invitatie_creeaza(p_employee_id, p_canal)` → întoarce tokenul **o singură dată**; în BD rămâne doar hash-ul (tabela `instruiri_semnatura_invitatii` din 20270223a). Drept: owner / HR cu date personale / superadmin / manager_santier SAU scriitor pe un proiect în ale cărui prezențe recente (30 de zile) apare omul. Expirare 48 h (CHECK-ul din tabel: ≤ 7 zile). Cel mult 5 invitații active pe om.
- `fn_instruiri_semnatura_status(p_zi)` → pentru fiecare persoană din dosar: are semnătură activă / are una în așteptare (doar booleeni, fără căi).
- `fn_instruiri_semnatura_confirma(p_employee_id)` → trece din „în așteptare” în activă cea mai nouă înregistrare venită prin link (și dezactivează activa veche); aceleași drepturi ca la creare. **Pasul de confirmare umană.**
- `fn_instruiri_invitatie_consuma(p_token_hash)` și `fn_instruiri_semnatura_inregistreaza(p_employee_id, p_cale, …)` — EXECUTE **doar `service_role`** (le cheamă funcția publică de mai jos).
**S2 — două funcții edge + pagina publică.**
- `instruiri-semnatura-primeste` (public, `verify_jwt = false`): primește `{token, imagine}`; validează imaginea ÎNAINTE (PNG, magic bytes + IHDR, ≤ 300 KB, 200–2000 × 60–800 px), apoi consumă tokenul atomic (`UPDATE … WHERE folosit_la IS NULL AND expira_la > now() RETURNING employee_id`), urcă fișierul în `hr-semnaturi/<employee_id>/…` (calea o decide serverul din tokenul consumat, niciodată cererea) și înregistrează rândul **în așteptare** (`activ = false`). Răspuns identic pentru token necunoscut / expirat / folosit.
- `instruiri-semnaturi-zi` (JWT): `{zi_id}` → verifică dreptul chemând `fn_instruiri_semnatura_status` CU JWT-ul utilizatorului, apoi (service_role, doar citire) întoarce ca data-URL semnăturile ACTIVE ale celor prezenți și, separat, previzualizarea celor în așteptare, doar pentru persoanele din acel dosar.
- Pagina publică `/semnatura/<token>` (canvas, atingere / mouse, „Șterge” / „Trimite”), fără date despre persoană.
**S3 — ecranul MP:** coloana „Semnătură” (✓ activă / ⏳ în așteptare cu „Vezi și confirmă” / — lipsă cu „Trimite link” (copiat, de lipit în WhatsApp de MP — NU trimitem noi mesaje automat) și „Pe tabletă”), iar la generarea PDF-ului semnăturile active ale celor prezenți și confirmați intră în PV / permis (E2 le suportă deja ca data-URL).

## Fișa de securitate (CLAUDE.md pct. 7) — a–e
### F1 `instruiri-semnatura-primeste` (public)
- **(a) Conținut extern citit:** imaginea desenată de oricine deține linkul (octeți nesiguri) + tokenul. Nimic altceva (fără mail, fără text liber stocat sau afișat altor utilizatori).
- **(b) Ce scrie / face:** un fișier în `hr-semnaturi` pentru omul legat de token, un rând `hr_semnaturi_electronice` cu `activ = false` („în așteptare”), marchează invitația folosită. Nu trimite mailuri / mesaje, nu atinge bani, drepturi, salarii sau alte tabele.
- **(c) Identitate:** `service_role` — necesar pentru că apelantul nu are sesiune (e un om cu un link pe telefon); folosit DOAR pentru: RPC-urile din S1 rezervate `service_role` + o scriere în bucketul `hr-semnaturi` la o cale construită de server din id-ul angajatului legat de token (nu din cerere). Nicio interogare liberă, nicio cale din input.
- **(d) Cine o poate porni:** doar cine deține un token valid: ≥ 244 de biți aleatori, în BD doar hash-ul, valabil 48 h, **o singură folosire**, creat exclusiv de RPC-ul cu drept verificat. `verify_jwt` este oprit pentru că funcția e publică prin construcție; în locul rolului, controlul e posesia tokenului. Răspunsuri uniforme (fără oracol), limită de mărime a cererii, CORS doar pentru originea aplicației; încercările eșuate se numără în jurnal.
- **(e) Confirmare umană:** semnătura rămâne **în așteptare și invizibilă pe documente** până o confirmă un MP / șef de șantier (după ce o vede) sau HR (`fn_instruiri_semnatura_confirma`); și apoi apare pe un PV doar pentru omul pontat și confirmat în ziua respectivă. Semnătura activă veche rămâne în vigoare până la confirmare.
### F2 `instruiri-semnaturi-zi` (autentificată)
- **(a)** doar parametrul `zi_id`; citește imagini stocate de F1 (octeți nesiguri; se re-verifică PNG la citire și se întorc doar ca data-URL către clienți autentificați cu drept pe dosar).
- **(b)** nimic scris.
- **(c)** `service_role` DOAR pentru citirea obiectelor din `hr-semnaturi` ale persoanelor din dosar (MP-ul nu are drept pe acel bucket), după verificarea dreptului cu JWT-ul utilizatorului prin RPC.
- **(d)** JWT valid + RPC-ul de status (drept pe proiect) — rolul se verifică în cod, nu doar `verify_jwt`.
- **(e)** n/a (citire); ce se întoarce e limitat la persoanele prezente din dosarul la care contul are drept.
### Secrete și registre
Niciun secret nou (cheia `service_role` a funcțiilor edge există deja ca secret de proiect). La livrare: rând în `public.automatizari` + secțiune în `claude_docs.registru_automatizari` pentru FIECARE funcție (cu fișa de mai sus, fără valori de secrete).

## Riscuri / limite declarate
- Tokenul ajunge la om prin WhatsApp / mesaj trimis de MP: cine îl interceptează în cele 48 h poate depune O semnătură — de aceea rămâne în așteptare până o vede un om.
- Un desen necorespunzător (nu o semnătură) e prins doar de omul care confirmă; nu există recunoaștere automată.
- Pe tabletă, MP-ul deschide pagina publică în aceeași aplicație (token creat în momentul respectiv); semnăturile electronice rămân „semnătură simplă” a firmei, nu semnătură calificată (decizia owner-ului: complementară scanului semnat de mână).
