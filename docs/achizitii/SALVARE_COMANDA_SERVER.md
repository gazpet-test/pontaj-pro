# Achiziții: salvarea comenzii furnizor pe server (propunerea B)

Stare: propunere, fără cod (27.12.2026). Separată din PR #1527 după review-ul r4 (NO-GO): partea dovedită a intrat prin PR-ul „achizitii/dovedite-fix-bani”, iar salvarea comenzii rămâne ca pe `main` până la implementarea de mai jos.

## Problema

Astăzi formularul comenzii scrie în trei-patru cereri separate din browser: antetul (`comenzi_furnizor`), ștergerea liniilor vechi, inserarea liniilor noi și, implicit prin ele, legătura cu cererea internă (`comanda_linie_id`, refăcută de potrivirea automată din bază). Între cereri nu există tranzacție și nici versiune, deci:

- o legătură cu cererea internă poate rămâne pe o linie cu cantitatea redusă, iar recepția „finalizează” cererea cu jumătate din ce s-a cerut;
- două salvări concurente pot lăsa comanda pe proiectul B cu cererea proiectului A;
- un formular lăsat deschis rescrie liniile unei comenzi emise sau recepționate între timp.

Protecțiile încercate în client (CAS pe antet, păstrarea legăturii, reconcilierea panoului) au fost respinse de review tocmai pentru că fereastra dintre cereri rămâne.

## Propunerea B

O singură funcție pe server (RPC `SECURITY DEFINER`, `search_path = public, pg_temp`) care primește TOT ce înseamnă intenția omului și scrie totul într-o tranzacție, sau nimic:

1. **Intrare**: id-ul comenzii (sau null la creare), antetul, lista completă de linii (cu `comanda_linie_id` acolo unde linia vine dintr-o cerere internă), **versiunea** citită la deschidere și o **cheie de intenție** (UUID generat în browser înaintea primului `await`, refolosită la reîncercare).
2. **Identitate și drept**: apelantul = `auth.uid()` (NULL = refuz); dreptul pe modulul Achiziții și pe proiectul comenzii se verifică în funcție, nu în client.
3. **Ordinea lock-urilor** (scrisă în comentariu în funcție): `LOCK comenzi_furnizor_linii IN ROW EXCLUSIVE MODE`, apoi rândul comenzii `FOR UPDATE`, apoi liniile `ORDER BY id`; rândurile cererii interne atinse se blochează ultimele, `NOWAIT` (ocupat = refuz curat, nimic scris).
4. **Versiunea**: coloană pe rândul comenzii, incrementată de triggere la ORICE scriere pe antet **și pe linii** (`INSERT`/`UPDATE`/`DELETE` pe `comenzi_furnizor_linii`, inclusiv pe căile directe vechi), altfel o linie ștearsă concurent nu e detectată. Salvarea reușește doar dacă versiunea primită = versiunea din bază; altfel întoarce „conflict” cu starea curentă (versiunea antetului și liniile cu id-urile lor), iar ecranul păstrează ce a scris omul și arată diferența pe identitatea stabilă a liniilor (id-ul), nu pe poziție.
5. **Regulile de legătură**, în funcție, nu în ecran: o linie legată de o cerere internă nu își schimbă UM-ul, materialul sau proiectul; cantitatea pe o linie legată nu poate scădea sub cantitatea cerută cât nu există gestiunea restului (refuz cu mesaj); felul comenzii (materiale / servicii) nu se schimbă cât are linii legate; după emitere sau recepție liniile nu se mai rescriu (refuz). **Mutarea comenzii pe alt proiect** cât are linii legate e refuzată; devine posibilă doar dacă încărcătura cere explicit desprinderea acelor linii (confirmată de om în ecran), în aceeași intenție.
6. **Drept pe fiecare țintă**: accesul se verifică pe proiectul comenzii (sursă și destinație la mutare) și pe fiecare linie de cerere internă referită (`comanda_linie_id`), nu doar pe existența lor prin FK.
7. **Idempotență**: cheia de intenție se scrie într-un jurnal cu hash-ul încărcăturii, `INSERT … ON CONFLICT DO NOTHING RETURNING`; aceeași cheie cu același hash = același rezultat, fără a doua scriere; aceeași cheie cu alt hash = eroare. Un răspuns pierdut (rețea, 5xx) e „necunoscut” pentru ecran: reapelează cu aceeași cheie, nu cu una nouă. După un „conflict” și reconcilierea pe ecran (linie dispărută scoasă, versiune nouă), încărcătura s-a schimbat → intenție NOUĂ, cheie nouă; cheia veche rămâne în jurnal ca refuzată.
8. **Căile directe în tranziție**: până la retragerea drepturilor, triggere `BEFORE` pe linii impun aceleași reguli (UM / material / proiect pe linii legate, fără rescriere după emitere); după deploy și o perioadă de tranziție, `UPDATE`/`DELETE`/`INSERT` direct pe `comenzi_furnizor_linii` din rolul `authenticated` se retrag printr-o migrare separată.

Migrarea vine cu revenire (`supabase/revenire/`), probă pe clonă (apply → rollback → re-apply) și verificarea listei exacte de funcții din lanțul Achiziții. Ordinea lock-urilor se demonstrează pe tot lanțul (triggere, FK, potrivirea automată cu cererea), nu doar în corpul funcției: `ROW EXCLUSIVE` nu serializează singur două salvări, rândul comenzii `FOR UPDATE` o face; testele includ intercalări controlate (două sesiuni + barieră) și refuzul `NOWAIT` fără scrieri parțiale.

## Teste de acceptare (scenariile din verificarea r4)

1. **Cantitatea redusă pe linia legată.** Cererea internă cere 100 m de țeavă; comanda legată are 100 m; omul reduce la 50 m și salvează. Așteptat: refuz cu mesaj („linia e legată de cererea X: cantitatea nu poate scădea sub 100 m până nu există gestiunea restului”), nimic scris; legătura rămâne; recepția a 50 m nu finalizează cererea. Variantă: cantitatea crește → salvare acceptată, legătura păstrată.
2. **Două salvări concurente pe proiecte diferite.** Sesiunea 1 deschide comanda (versiunea v) și schimbă prețul; sesiunea 2 mută comanda pe proiectul B (cu desprinderea explicită a liniilor legate de cererile lui A) și salvează (versiunea devine v+1); sesiunea 1 salvează. Așteptat: sesiunea 1 primește „conflict” cu starea curentă, nimic scris; comanda rămâne pe B, fără legături către cererile lui A; ecranul sesiunii 1 păstrează prețul scris și arată diferența. Variantă: sesiunea 2 încearcă mutarea FĂRĂ desprindere → refuz cu mesaj, nimic scris. Test cu două sesiuni reale și barieră (intercalare controlată), codul de ieșire păstrat.
3. **Conflict urmat de o reîncărcare picată.** Omul modifică trei linii (8 / 7 / 6); un coleg șterge linia a doua (versiunea crește prin trigger-ul de pe linii); salvarea întoarce „conflict”; reîncărcarea comenzii pică (eroare de rețea simulată). Așteptat: în bază nimic din cele trei modificări (o singură tranzacție); ecranul rămâne deschis cu 8 / 7 / 6 și ultima listă validă, arată eroarea de reîncărcare; la reîncărcarea reușită linia ștearsă dispare din formular cu notă, celelalte își păstrează valorile, iar retrimiterea pleacă ca intenție nouă (cheie nouă, versiune nouă).

Scenariile se rulează pe clonă ca non-owner (`SET LOCAL ROLE authenticated`, fixturi cu FK și CHECK reale), iar rezultatul așteptat vine din cerință, nu din codul testat.
