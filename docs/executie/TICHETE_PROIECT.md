# Tichete de șantier pe lucrare (Execuție)

Stare: cod + migrare **NEAPLICATĂ** (`supabase/migrations/20270401a_executie_tichete_proiect.sql`). Până la aplicare, ecranul nu arată nimic nou.

## La ce folosesc

Urgențele unei lucrări, urmărite până se rezolvă: drum blocat / inundat, defrișare urgentă, lipsă material / transport, utilaj defect, altul.
Se văd în Execuție → lucrare → fila **📈 Dashboard** (primul card, „🚧 Tichete de șantier”) și, pe scurt, pe televizorul din container.

## Cine ce poate (verificat pe server)

| Acțiune | Cine |
|---|---|
| Vede tichetele, comentează, atașează poze / PDF | oricine are acces la lucrare în Execuție (dreptul de citire pe proiect, neschimbat) |
| Deschide un tichet | owner-ul; managerul proiectului, RTE, RTS și șeful de șantier **ai acelei lucrări** (fișa proiectului), cu acces la lucrare |
| Modifică, trece „în lucru”, închide, redeschide | cine l-a deschis, responsabilul lui, managerul proiectului, owner-ul |

Nu se acordă niciun drept nou: regulile citesc doar ce există deja (accesul pe modul / pe proiect și rolurile din fișa lucrării).
Fișierele au același drept de citire ca tichetul. Nu se șterge nimic: tichetele se închid, comentariile / fișierele / istoricul doar se adaugă.

## Câmpuri

Lucrarea, tronsonul (opțional), tipul, titlul (un rând, cel mult 120 de caractere), descrierea (opțional), urgența (normală / urgentă),
termenul (opțional), responsabilul (un angajat activ, opțional), starea (deschis / în lucru / închis), cine și când a deschis / a închis,
explicația închiderii sau numărul dovezilor, motivul ultimei redeschideri, numărul redeschiderilor. Fiecare schimbare intră în istoric
(câmp → valoarea veche și cea nouă, cine, când).

**Închiderea** cere o explicație scrisă **sau** cel puțin o poză de dovadă atașată înainte. **Redeschiderea** cere motivul.

## Contractul ecranului (RPC-uri)

Toate întorc `jsonb`; refuzurile au mesajul în română și un cod stabil în `hint` (`TICHET_*`).

| Funcție | Ce face |
|---|---|
| `fn_executie_tichete_lista(p_proiect)` | toate deschise (peste 1.000 = refuz `TICHET_PREA_MULTE`, nu listă tăiată) + ultimele 100 închise, cu totalul; `poate_deschide`; pe fiecare `poate_gestiona` |
| `fn_executie_tichet_detalii(p_tichet)` | câmpurile, comentariile, fișierele (cu calea pentru link), istoricul |
| `fn_executie_tichet_deschide(p_cheie, p_date)` | `p_cheie` = UUID generat o dată pe cerere și refolosit la reluare (aceeași cheie + aceeași cerere = același tichet) |
| `fn_executie_tichet_modifica(p_tichet, p_versiune, p_date)` | doar câmpurile trimise; starea doar deschis ↔ în lucru; versiune veche = `TICHET_VERSIUNE` |
| `fn_executie_tichet_inchide(p_tichet, p_versiune, p_explicatie)` | explicație sau dovadă obligatorie |
| `fn_executie_tichet_redeschide(p_tichet, p_versiune, p_motiv)` | motiv obligatoriu |
| `fn_executie_tichet_comenteaza(p_tichet, p_cheie, p_text)` | cheie per comentariu, refolosită la reluare |
| `fn_executie_tichet_ataseaza(p_tichet, p_cale, p_nume_fisier, p_rol)` | fișierul e urcat ÎNAINTE în bucket-ul privat `executie-tichete`, pe calea `<proiect>/<tichet>/<uuid>.jpg` sau `.pdf`; tipul și mărimea se iau din Storage |

Ecranul (`src/tv/tichete.js`, `src/tv/CardTichete.jsx`):

* funcția lipsă (`PGRST202` / `PGRST205` / `42883` / `42P01`) = cardul nu apare;
* rețea / 5xx / timeout = „nu știm dacă s-a salvat”: cererea rămâne blocată și se retrimite identic (nu se dublează); doar un refuz 4xx e sigur;
* modificarea / închiderea / redeschiderea merg pe versiune: după orice rezultat tichetul se recitește;
* pozele se comprimă (JPEG, latura mare ≤ 1600 px), PDF-urile până la 10 MB;
* pe telefon (390 px) totul se așază pe o coloană, fără derulare orizontală.

## Televizorul

Doar **numărul urgențelor deschise** și, pentru fiecare (cel mult 6 + „și încă N”), **tipul, tronsonul și termenul**, de ex.
„Drum blocat / inundat - T5 - până mâine”. Titlul și descrierea (text scris de om, pot conține nume), responsabilul și cine a deschis NU apar
pe televizor și nici nu se citesc. Citire directă din `executie_tichete` (coloanele `id, tip, tronson_id, termen`, filtrată pe urgență și
stare, cu dreptul contului TV) + codul tronsonului din `executie_tronsoane`. Slide-ul apare doar după aplicarea migrării.

## Ce NU face

Nicio notificare, niciun mail / SMS, nicio automatizare. Tabelul `tichete` (butonul de raportare din ERP), notificările și rutinele lui rămân neatinse.

## Probe

* `supabase/tests/20270401a_executie_tichete_proiect.test.js` — verificări statice (forma pentru runner, amprente, drepturi);
* `supabase/tests/pglite/20270401a_executie_tichete_proiect_local.mjs` — aplicare / revenire / reaplicare, comportament, mutanți (PGlite, local);
* `supabase/tests/20270401a_executie_tichete_proiect_clona.sql` — proba pe clonă (într-o tranzacție anulată): `psql -v ON_ERROR_STOP=1 -f …`,
  după aplicarea migrării pe clonă; ultima linie `PROBA_20270401a_GATA neacoperite=…`;
* `src/tv/tichete.test.js`, `src/tv/CardTichete.test.jsx`, `src/tv/TvSlideuri.test.jsx` — ecranul.
