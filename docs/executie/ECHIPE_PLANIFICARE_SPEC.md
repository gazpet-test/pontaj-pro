# Execuție → „👥 Echipe”: planificarea oamenilor, utilajelor și mașinilor pe echipe

Stare: **PR 1 = ecran + logică + mod simulare, FĂRĂ scrieri.** Pasul 2 (salvarea) e descris mai jos ca propunere; are nevoie de aprobare (migrare + RPC).

## Ce face (PR 1)

- Pe proiect, în Execuție, fila „👥 Echipe” (imediat după „Șantiere”). Până la pasul 2 o vede **doar owner-ul** (regula `is_owner` existentă, fără drept nou); un link direct deschis de alt cont arată doar „în pregătire”, fără nicio citire.
- Planificare pe **săptămână** (începe luni, zilele la ora României), cu modificări pe **zi**. Fără pontaj, fără efect în salarii sau diurne.
- Coloana „Nealocați” + câte o coloană pe echipă. Pe telefon: o echipă pe ecran, cu trecere laterală și bara de echipe sus (apeși = mergi la echipă; tragi pe ea = muți în ea). Uneltele (căutare, filtre, echipă nouă, generator) stau sub „⚙ Unelte”.
- Mutări: tras cu mouse-ul sau cu degetul (Pointer Events, fără librărie; pe ecran tactil pornește la apăsare lungă, ca derularea să meargă normal; derulare automată la margine; ținta evidențiată; Escape / ieșire din fereastră / anularea gestului / **al doilea deget oriunde pe ecran**, și în așteptarea apăsării lungi / schimbarea săptămânii, a zilei sau trecerea miezului nopții în timpul gestului = nimic mutat), selecție multiplă (bife) și tras tot grupul, sau **fără tras**: bifezi → „Mută în…” → „Mută”.
- Modul mutării, în ordinea de pe ecran: **de la ziua aleasă încolo (implicit)** / doar ziua aleasă / toată săptămâna.
- Echipe: nouă, redenumire, sarcină (tronson / activitate / text), dizolvare de azi încolo (membrii merg la „Nealocați”; zilele trecute rămân). Anulare / refacere.
- Numărători pe echipă: oameni, sudori, utilaje, mașini.
- Avertismente (nu blochează mutarea; cele **grave** se confirmă la mutarea într-o echipă): același om / utilaj și pe alt proiect / șantier în aceeași zi (în **toate** zilele, și în cele fără alocare oficială aici); om în concediu aprobat (cerere în curs = atenție); utilaj nefuncțional / în service; mașină fără ITP valabil sau cu ITP expirat înaintea zilei; sudor fără autorizație valabilă (autorizație fără dată de expirare = neverificat).
- Om / utilaj fără alocare **oficială** pe proiect / șantier = doar o **notă discretă** în detaliile cartonașului (nu avertisment pe fiecare cartonaș; alocările oficiale sunt aproape goale azi — decizia owner-ului 30.12.2026).
- Datele care nu s-au putut citi apar **„neverificat”** (pe cartonașele afectate și în rezumat), niciodată „în regulă”: citirea dublurilor eșuată marchează doar tipul afectat (oameni sau utilaje / mașini); vederea ITP care răspunde dar omite utilaje = „neverificat (N lipsesc din verificare)”, nu „✓”.
- **Mod simulare**: banda „Simulare — nu se salvează nimic”; pornește din datele citite ale proiectului sau din date sintetice (150 oameni, 80 utilaje, 20 mașini, 12 echipe). Săptămânile modificate în simulare se țin **în memoria paginii** (nu se scriu nicăieri), ca preluarea zi la zi să se poată încerca peste mai multe săptămâni; se pierd la ieșirea din simulare (cu întrebare). Generatorul cu sămânță fixă rulează N mutări aleatoare și raportează: mutări, refuzate, pierduți, dublați, zile trecute schimbate, preluarea în săptămâna următoare, avertismente grave, timp, anularea completă.
- „💾 Salvează” e dezactivat: „Salvarea vine în pasul următor”. Modificările nesalvate cer confirmare înainte de schimbarea săptămânii, a simulării / sursei datelor, a filei sau a proiectului din Execuție, la închiderea paginii și la butonul **„Înapoi” al browserului** (vezi Limite).

## Echipele rămân de pe o zi pe alta (decizia owner-ului 30.12.2026)

- Planul are două straturi pe fiecare zi: **ce se vede** (`alocare`) și **baza** (`baza`) = ce se duce mai departe. O mutare „doar ziua” schimbă numai ce se vede (= **excepție**, marcată „1 zi” pe cartonaș); „de la ziua asta încolo” și „toată săptămâna” schimbă ambele straturi.
- O zi / săptămână fără plan propriu pornește **automat** din **ultima zi planificată** a proiectului (peste weekend, sărbători și schimbarea săptămânii): aceleași echipe, membri, utilaje, mașini, sarcini și ordine, luate din **baza** acelei zile (excepția „doar ziua” nu trece mai departe). Banda discretă: „Preluat din <zi>”.
- Fără nicio zi planificată: echipele pornesc din **ultima zi cu oameni pontați** pe șantierul proiectului, cu echipa din `instruiri_prezenta.echipa` (litera A–Z) a zilei aceleia (echipele „Echipa A”, „Echipa B”…). Fără pontaj în ultimele 45 de zile: echipele pornesc goale (banda o spune).
- **Zilele trecute** (față de azi, ora României) nu se schimbă: mutările „de la” / „săptămâna” se aplică doar de azi încolo, „doar ziua” pe o zi trecută e refuzată, dizolvarea păstrează echipa în zilele trecute; zilele trecute au 🔒.
- „Copiază săptămâna trecută” a fost **scos** (îl înlocuiește preluarea automată). Bifa „echipă completă” **nu** se preia.
- Resursele care nu mai există (om plecat, utilaj vândut) se raportează la preluare; cele noi pornesc din „Nealocați”.

## Listele din „Nealocați”

**Oamenii** pornesc din **ultima zi ANTERIOARĂ cu oameni prezenți** pontați pe șantierul proiectului (ziua de referință; zilele cu doar absențe se sar):

- prezent = `norma` goală; un cod de absență (CO, CM…) = absent (regula din `instruiriApi.js`);
- grupați după echipa lor din ziua aceea (planul, apoi `instruiri_prezenta.echipa`), în ordinea echipelor; în grup, în ordinea pontării (`created_at`, apoi `id`); cei fără echipă = grup separat, primii;
- dacă pontajul zilei planificate există deja, doar completează: un om pontat nou urcă sus în „Nealocați” cu „nou”; un absent rămâne în echipă, marcat „absent”; cine e într-o echipă dar n-a fost pontat în ultima zi cu pontaj = „nepontat <zi>”. Nimeni nu dispare singur dintr-o echipă;
- „Alți angajați” = pliat, se ajunge la ei și prin căutare;
- citirea pontajului eșuată = „nu am putut citi pontajul”, echipele preluate rămân, oamenii nealocați stau într-o secțiune marcată.

**Utilajele și mașinile**, în ordinea ultimei alimentări pe șantierul proiectului (`logistica_alimentari.site_id`), cea mai recentă sus; la aceeași dată, id descrescător:

1. „Alimentate recent” (deschisă) = ultimele **3 zile CU alimentări** pe șantier (nu zile calendaristice), până la ziua planificată inclusiv; pe cartonaș „alimentat ieri / acum 2 zile / data”;
2. „Fără alimentare recentă” (pliată) = întâi cele alimentate cândva pe șantier (după dată), apoi cele din alocarea logistică, apoi restul;
3. „Fără alimentare (remorci etc.)” (pliată) = `logistica_active.non_motor`; un utilaj marcat așa, dar alimentat recent, stă totuși la „recente”.

Căutarea caută în toate secțiunile. Ce e deja în echipe rămâne în echipe. Alimentat mai recent pe **alt** șantier = marcaj „ultima alimentare pe alt șantier”, **fără numele șantierului**; alimentarea fără șantier (`site_id` gol) contează ca „în altă parte”. Citirile sunt complete (keyset, fără plafonul de 1.000 de rânduri).

## Ce citește (doar SELECT, citiri complete pe keyset)

| Ce | De unde | Regula refolosită |
|---|---|---|
| Oamenii | `employees` (activi) + `executie_alocari_personal` (alocările oficiale, pentru notă) | — |
| Pontajul (oameni, ordinea, ziua de referință) | `pontaj_records` pe șantierul proiectului, ultimele 45 de zile până duminică | prezent / absent ca în `instruiriApi.js` |
| Echipele zilei de referință | `instruiri_prezenta.echipa` | — |
| Utilaje / mașini | toate `logistica_active` nevândute (inclusiv `non_motor`) + `logistica_categorii`; `logistica_alocari` aprobate pe șantier (ordinea secundară) | `activa()` / `detalii()` din `instruiriZilnice/utilajeMpApi.js`; mașini = `lib/tipuriMasini.js` |
| Alimentările | `logistica_alimentari`: tot istoricul pe șantier până duminică + celelalte șantiere / fără șantier din ultimele 60 de zile | — |
| Stare utilaj | `logistica_active.stare` | Functional / Nefunctional / In service (ca în Logistică) |
| ITP / revizie | `v_declaratie_tehnica_status` | aceeași sursă ca declarația tehnică |
| Concedii | `hr_cereri_concediu` (doar dacă e owner; RLS-ul le arată doar HR / owner) | stările din `TabConcedii` |
| Autorizații sudori | `hr_autorizatii` + `hr_autorizatii_tipuri` (categoria `sudura`), doar owner | `stareAutorizatie()` din `ctc/ctcTabelSudori.js` |
| Dubluri pe alte proiecte | `executie_alocari_personal` pe alte proiecte / `logistica_alocari` pe alte șantiere | regula din `v_executie_alocari_conflicte`, citită direct (keyset) |

Mutarea unui utilaj între echipe **nu** schimbă `logistica_alocari` și nu mută utilajul între șantiere.

## Contractul de date propus pentru PR 2 (necesită aprobare: migrare + RPC)

Tabele **separate** de `executie_alocari_personal` și de `logistica_alocari` (planul nu e alocare formală și nu atinge pontajul):

- `executie_echipe_plan` — un rând pe (proiect, săptămână): `proiect_id`, `saptamana` (lunea), `preluat_din` (ziua din care a pornit, NULL = pornit din pontaj / gol), `versiune` (incrementată de trigger la ORICE scriere), `actualizat_la`, `actualizat_de` (setat de server). `UNIQUE (proiect_id, saptamana)`.
- `executie_echipe_plan_echipe` — echipele planului: `id`, `plan_id`, `nume`, `sarcina_tip` (`tronson` / `activitate` / `text`, CHECK), `sarcina_valoare`, `ordine`, `dizolvata` (boolean). Unicitate pe numele canonic (fără diacritice, litere mici) între echipele nedizolvate ale planului. **Fără** bifa „completă” în ce se preia.
- `executie_echipe_plan_membri` — cine e în ce echipă, pe zi: `plan_id`, `zi`, `resursa_tip` (`om` / `utilaj` / `masina`), `resursa_id`, `echipa_id` (ce se vede), `echipa_baza_id` (ce se duce mai departe; diferit = excepție „doar ziua”), `ordine` (locul în echipă; se preia). **Cheie primară `(plan_id, zi, resursa_tip, resursa_id)`** = un om / utilaj are cel mult o echipă pe zi în planul proiectului (garantat de BD, nu doar de ecran). Lipsa rândului = „Nealocați”. CHECK: `zi` în săptămâna planului.

Forma unei zile pentru preluare (aceeași în ecran și în BD): `ziPlanificata(plan, i)` = `{ zi, echipe, baza, exceptii, ordine }` (`ordine` = ordinea membrilor, explicită); ultima zi planificată = duminica ultimei săptămâni salvate dinaintea celei cerute.

Scriere **doar prin RPC** (fără drepturi de INSERT / UPDATE / DELETE pe tabele pentru `authenticated`):

- `fn_echipe_plan_salveaza(p_proiect, p_saptamana, p_versiune_vazuta, p_cheie uuid, p_diferente jsonb)`, `SECURITY DEFINER`, `search_path = public, pg_temp`:
  - identitatea = `auth.uid()` (NULL = refuz); dreptul de editare = **funcția existentă de drept pe proiect** (răspunsul owner-ului 30.12.2026: fără regulă nouă);
  - ordinea lock-urilor (scrisă în comentariu): lock consultativ pe (proiect, săptămână) → rândul planului `FOR UPDATE` → copiii în ordinea cheii;
  - versiune (CAS): `p_versiune_vazuta` ≠ versiunea curentă = conflict (cod dedicat), nimic scris; ecranul reîncarcă și arată ce s-a schimbat;
  - idempotență: cheie UUID per intenție + hash pe diferențe (aceeași cheie + alt conținut = eroare); rețea / timeout = rezultat necunoscut → se recitește starea, nu se retrimite orb;
  - zilele trecute (față de data serverului, ora României) se refuză și pe server, nu doar în ecran;
  - `p_diferente` = exact ce produce `diferente()` din `echipePlanLogica.js` (echipe noi / dizolvate / redenumite / sarcini / mutări pe zi); toate aplicate într-o singură tranzacție + jurnal. Fiecare mutare pe zi poartă **ambele** componente, explicit: `{ cheie, zi, de, la, deBaza, laBaza, exceptie }` — `de` / `la` = ce se vede în ziua aceea (`echipa_id`), `deBaza` / `laBaza` = ce se preia mai departe (`echipa_baza_id`); `null` = Nealocați. Doar ce se vede NU ajunge: „doar ziua → C” și „de la ziua asta → B, apoi doar ziua → C” arată la fel în ziua aceea, dar săptămâna următoare preia A, respectiv B. `exceptie` = `la ≠ laBaza` (redundant, ca verificare).
  - Pe server, fiecare mutare se verifică înainte de scriere: `de` / `deBaza` = starea curentă a rândului (altfel conflict, nimic scris), `exceptie` = `la ≠ laBaza` (altfel refuz), `la` / `laBaza` = echipe ale planului sau `null`. Rândul scris: `echipa_id = la`, `echipa_baza_id = laBaza`; ambele `null` = rândul se șterge. Referința de comportament (aceleași reguli, aceleași refuzuri): `aplicaDiferente(initial, dif)` din `echipePlanLogica.js`, verificată în teste pe secvențe aleatoare (mutări, echipe noi, dizolvări, redenumiri, sarcini) și în raportul generatorului din modul simulare.
- `fn_echipe_plan_verificari(p_proiect, p_saptamana)` (DEFINER, același drept): pe om și zi doar indicatorii necesari avertismentelor (concediu aprobat / în curs; autorizație de sudor valabilă / expirată / lipsă / fără dată), **fără** detaliile HR; plus, pentru liste, verdictul de pontaj (prezent / absent / nepontat) și informația de alimentare (ultima locală, „alt șantier” fără nume). Fără ea, managerii de proiect văd concediile și autorizațiile „neverificat” (azi le vede doar owner-ul / HR).
- Citire: politici `SELECT` după accesul pe proiect (aceeași funcție ca restul Execuției); vederi `security_invoker`.
- Revenire: `LOCK … NOWAIT`, refuz dacă există planuri salvate, `DROP` la tot ce s-a creat; probă apply → rollback → re-apply pe clonă.

## Ce NU face

- Nu pontează, nu schimbă salarii, diurne, alocări formale de personal sau de utilaje, nu mută utilaje între șantiere.
- Nu trimite nimic nimănui (fără notificări, mailuri, mesaje).
- Nu rezolvă singur dublurile între proiecte: le arată ca avertisment.
- În PR 1 nu salvează nimic; planul se pierde la reîncărcare (în simulare: la ieșirea din simulare).

## Limite cunoscute (PR 1)

- Butonul „Înapoi” al browserului: cât există modificări nesalvate, fila pune o intrare-santinelă în istoric (aceeași adresă), deci primul „Înapoi” întreabă („rămân” o pune la loc, „plec” merge efectiv înapoi). Dacă pleci prin butoanele aplicației după ce ai confirmat, santinela rămâne în istoric ca o intrare dublă a aceleiași pagini (un „Înapoi” în plus, fără pierderi). Meniul altor module nu e oprit (aplicația folosește `BrowserRouter`, fără blocarea navigării).
- „Alimentat pe alt șantier” se vede doar pentru alimentările din ultimele 60 de zile; pontajul se citește pe ultimele 45 de zile.
- Starea ITP / revizia vine din vederea de azi (`CURRENT_DATE` pe server); data de expirare a ITP-ului se compară cu fiecare zi a planului.
- Fila lăsată deschisă peste miezul nopții: ziua de azi (ora României) se recitește din ceas la fiecare aplicare (mutare, confirmare, anulare, refacere, dizolvare, redenumire, sarcină, echipă nouă) și o dată pe minut. Dacă s-a schimbat, operația nu se aplică, ecranul arată ziua nouă (zilele de dinainte cu 🔒) și omul o reia; un gest de tragere în curs se anulează. Un pas de anulare / refacere care ar schimba o zi devenită trecută nu se face. În pasul 2 serverul verifică oricum zilele trecute după data lui.
- Rezumatul zilei numără doar resursele **din echipe** (cine stă la „Nealocați” nu lucrează); lipsurile de citire apar oricum în rândul verificărilor.

## Întrebări deschise

- Pornirea din pontaj se face o dată pe săptămână (din ziua de referință a lunii) sau pe fiecare zi fără plan? Acum: pe săptămână; zilele din interior păstrează echipele (marcajele „nou / absent / nepontat” folosesc însă ziua anterioară fiecărei zile).
- `executie_alocari_personal.echipa` să fie a treia sursă de echipe (după plan și instruiri)?
- Ziua de referință are oameni pontați, dar nicio echipă în instruiri: acum toți pornesc din „Nealocați” (banda o spune). Să se caute echipele în ultima zi care **are** echipe în instruiri?
