# Execuție → „👥 Echipe”: planificarea oamenilor, utilajelor și mașinilor pe echipe

Stare: **PR 1 = ecran + logică + mod simulare, FĂRĂ scrieri.** Pasul 2 (salvarea) e descris mai jos ca propunere; are nevoie de aprobare (migrare + RPC).

## Ce face (PR 1)

- Pe proiect, în Execuție, fila „👥 Echipe” (imediat după „Șantiere”). Până la pasul 2 o vede **doar owner-ul** (regula `is_owner` existentă, fără drept nou); un link direct deschis de alt cont arată doar „în pregătire”, fără nicio citire.
- Planificare pe **săptămână** (începe luni, zilele la ora României), cu modificări pe **zi**. Fără pontaj, fără efect în salarii sau diurne.
- Coloana „Nealocați” + câte o coloană pe echipă. Pe telefon: o echipă pe ecran, cu trecere laterală și bara de echipe sus (apeși = mergi la echipă; tragi pe ea = muți în ea). Uneltele (căutare, filtre, copiere, echipă nouă, generator) stau sub „⚙ Unelte”.
- Mutări: tras cu mouse-ul sau cu degetul (Pointer Events, fără librărie; pe ecran tactil pornește la apăsare lungă, ca derularea să meargă normal; derulare automată la margine; ținta evidențiată; Escape / ieșire din fereastră / anularea gestului = nimic mutat), selecție multiplă (bife) și tras tot grupul, sau **fără tras**: bifezi → „Mută în…” → „Mută”.
- Modul mutării: toată săptămâna / doar ziua aleasă / de la ziua aleasă încolo.
- Echipe: nouă, redenumire, sarcină (tronson / activitate / text), dizolvare (membrii merg la „Nealocați”). Copierea săptămânii trecute (echipele după nume, zilele după poziție). Anulare / refacere.
- Numărători pe echipă: oameni, sudori, utilaje, mașini.
- Avertismente (nu blochează mutarea; cele **grave** se confirmă la mutarea într-o echipă): același om / utilaj și pe alt proiect / șantier în aceeași zi; om în concediu aprobat (cerere în curs = atenție); utilaj nefuncțional / în service; mașină fără ITP valabil sau cu ITP expirat înaintea zilei; sudor fără autorizație valabilă (autorizație fără dată de expirare = neverificat); om / utilaj fără alocare pe proiect / șantier în ziua aceea (atenție).
- Datele care nu s-au putut citi apar **„neverificat”** (pe cartonaș și în rezumat), niciodată „în regulă”.
- **Mod simulare**: banda „Simulare — nu se salvează nimic”; pornește din datele citite ale proiectului sau din date sintetice (150 oameni, 80 utilaje, 20 mașini, 12 echipe). Generatorul cu sămânță fixă rulează N mutări aleatoare și raportează: mutări, refuzate, pierduți, dublați, avertismente grave, timp, anularea completă.
- „💾 Salvează” e dezactivat: „Salvarea vine în pasul următor”. Modificările nesalvate cer confirmare înainte de schimbarea săptămânii, a simulării / sursei datelor, a filei sau a proiectului din Execuție și la închiderea paginii.

## Ce citește (doar SELECT, citiri complete pe keyset)

| Ce | De unde | Regula refolosită |
|---|---|---|
| Oamenii și echipele de pornire | `executie_alocari_personal` (câmpul `echipa`) + `employees` | — |
| Utilaje / mașini | `logistica_alocari` aprobate pe șantierul proiectului + `logistica_active` / `logistica_categorii` | `activa()` / `detalii()` din `instruiriZilnice/utilajeMpApi.js`; mașini = `lib/tipuriMasini.js` (aceeași listă ca naveta din TabSantiere) |
| Stare utilaj | `logistica_active.stare` | Functional / Nefunctional / In service (ca în Logistică) |
| ITP / revizie | `v_declaratie_tehnica_status` | aceeași sursă ca declarația tehnică |
| Concedii | `hr_cereri_concediu` (doar dacă e owner; RLS-ul le arată doar HR / owner) | stările din `TabConcedii` |
| Autorizații sudori | `hr_autorizatii` + `hr_autorizatii_tipuri` (categoria `sudura`), doar owner | `stareAutorizatie()` din `ctc/ctcTabelSudori.js` |
| Dubluri pe alte proiecte | `executie_alocari_personal` pe alte proiecte / `logistica_alocari` pe alte șantiere | regula din `v_executie_alocari_conflicte`, citită direct (keyset) |

Mutarea unui utilaj între echipe **nu** schimbă `logistica_alocari` și nu mută utilajul între șantiere.

## Contractul de date propus pentru PR 2 (necesită aprobare: migrare + RPC)

Tabele **separate** de `executie_alocari_personal` și de `logistica_alocari` (planul nu e alocare formală și nu atinge pontajul):

- `executie_echipe_plan` — un rând pe (proiect, săptămână): `proiect_id`, `saptamana` (lunea), `versiune` (incrementată de trigger la ORICE scriere), `actualizat_la`, `actualizat_de` (setat de server). `UNIQUE (proiect_id, saptamana)`.
- `executie_echipe_plan_echipe` — echipele planului: `id`, `plan_id`, `nume`, `sarcina_tip` (`tronson` / `activitate` / `text`, CHECK), `sarcina_valoare`, `ordine`, `dizolvata` (boolean). Unicitate pe numele canonic (fără diacritice, litere mici) între echipele nedizolvate ale planului.
- `executie_echipe_plan_membri` — cine e în ce echipă, pe zi: `plan_id`, `zi`, `resursa_tip` (`om` / `utilaj` / `masina`), `resursa_id`, `echipa_id`. **Cheie primară `(plan_id, zi, resursa_tip, resursa_id)`** = un om / utilaj are cel mult o echipă pe zi în planul proiectului (garantat de BD, nu doar de ecran). Lipsa rândului = „Nealocați”. CHECK: `zi` în săptămâna planului.

Scriere **doar prin RPC** (fără drepturi de INSERT / UPDATE / DELETE pe tabele pentru `authenticated`):

- `fn_echipe_plan_salveaza(p_proiect, p_saptamana, p_versiune_vazuta, p_cheie uuid, p_diferente jsonb)`, `SECURITY DEFINER`, `search_path = public, pg_temp`:
  - identitatea = `auth.uid()` (NULL = refuz); dreptul verificat pe proiectul țintă: owner sau dreptul de editare existent pe proiect (accesul pe proiect din 20261209a, nivel `editor`, + rolul de manager de proiect / șef de șantier al proiectului) — **de confirmat de owner care rol exact**;
  - ordinea lock-urilor (scrisă în comentariu): lock consultativ pe (proiect, săptămână) → rândul planului `FOR UPDATE` → copiii în ordinea cheii;
  - versiune (CAS): `p_versiune_vazuta` ≠ versiunea curentă = conflict (cod dedicat), nimic scris; ecranul reîncarcă și arată ce s-a schimbat (doi oameni care editează deodată);
  - idempotență: cheie UUID per intenție + hash pe diferențe (aceeași cheie + alt conținut = eroare); rețea / timeout = rezultat necunoscut → se recitește starea, nu se retrimite orb;
  - `p_diferente` = exact ce produce `diferente()` din `echipePlanLogica.js` (echipe noi / dizolvate / redenumite / sarcini / mutări pe zi); toate aplicate într-o singură tranzacție + jurnal.
- `fn_echipe_plan_verificari(p_proiect, p_saptamana)` (DEFINER, același drept): pe om și zi doar indicatorii necesari avertismentelor (concediu aprobat / în curs; autorizație de sudor valabilă / expirată / lipsă / fără dată), **fără** detaliile HR. Fără ea, managerii de proiect văd concediile și autorizațiile „neverificat” (azi le vede doar owner-ul / HR).
- Citire: politici `SELECT` după accesul pe proiect (aceeași funcție ca restul Execuției); vederi `security_invoker`.
- Revenire: `LOCK … NOWAIT`, refuz dacă există planuri salvate, `DROP` la tot ce s-a creat; probă apply → rollback → re-apply pe clonă.

## Ce NU face

- Nu pontează, nu schimbă salarii, diurne, alocări formale de personal sau de utilaje, nu mută utilaje între șantiere.
- Nu trimite nimic nimănui (fără notificări, mailuri, mesaje).
- Nu rezolvă singur dublurile între proiecte: le arată ca avertisment.
- În PR 1 nu salvează nimic; planul se pierde la reîncărcare.

## Limite cunoscute (PR 1)

- „Modificări nesalvate”: întrebarea apare la butoanele Execuției (filă, proiect, înapoi la proiecte) și la închiderea paginii; butonul „Înapoi” al browserului și meniul altor module nu sunt oprite (aplicația folosește `BrowserRouter`, fără blocarea navigării).
- Resursele planului = cei alocați pe proiect / utilajele alocate pe șantier în săptămână; adăugarea altor oameni din firmă vine odată cu salvarea.
- Starea ITP / revizia vine din vederea de azi (`CURRENT_DATE` pe server); data de expirare a ITP-ului se compară cu fiecare zi a planului.
