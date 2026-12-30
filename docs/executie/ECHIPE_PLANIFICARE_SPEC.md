# Execuție → „👥 Echipe”: planificarea oamenilor, utilajelor și mașinilor pe echipe

Stare: **PR 1 = ecran + logică + mod simulare, FĂRĂ scrieri.** PR 2 = baza de date (migrarea `20270328a`, NEAPLICATĂ; contractul în `ECHIPE_BD.md`). **PR 3 = ecranul legat de baza de date** (secțiunea „Salvarea (PR 3)” de mai jos): cât migrarea lipsește, ecranul merge exact ca în PR 1.

## Ce face (PR 1)

- Pe proiect, în Execuție, fila „👥 Echipe” (imediat după „Șantiere”). Din 30.12.2026 (decizia owner-ului) o văd owner-ul și cei cu acces la proiect în Execuție, fără drept nou; modificarea o decide serverul (`poate_scrie`). Fără cont de owner, concediile și autorizațiile sudorilor apar „neverificat” până când ecranul folosește disponibilitatea de la server.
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
- „💾 Salvează” e dezactivat cât migrarea lipsește: „Salvarea vine în pasul următor” (cu baza de date: vezi „Salvarea (PR 3)”). Modificările nesalvate cer confirmare înainte de schimbarea săptămânii, a simulării / sursei datelor, a filei sau a proiectului din Execuție, la închiderea paginii și la butonul **„Înapoi” al browserului** (vezi Limite).

## Echipele rămân de pe o zi pe alta (decizia owner-ului 30.12.2026)

- Planul are două straturi pe fiecare zi: **ce se vede** (`alocare`) și **baza** (`baza`) = ce se duce mai departe. O mutare „doar ziua” schimbă numai ce se vede (= **excepție**, marcată „1 zi” pe cartonaș); „de la ziua asta încolo” și „toată săptămâna” schimbă ambele straturi.
- O zi / săptămână fără plan propriu pornește **automat** din **ultima zi planificată** a proiectului (peste weekend, sărbători și schimbarea săptămânii): aceleași echipe, membri, utilaje, mașini, sarcini și ordine, luate din **baza** acelei zile (excepția „doar ziua” nu trece mai departe). Banda discretă: „Preluat din <zi>”.
- Fără nicio zi planificată: echipele pornesc din **ultima zi cu oameni pontați** pe șantierul proiectului, cu echipa din `instruiri_prezenta.echipa` (litera A–Z) a zilei aceleia (echipele „Echipa A”, „Echipa B”…). Fără pontaj în ultimele 45 de zile: echipele pornesc goale (banda o spune).
- **Zilele trecute** (față de azi, ora României) nu se schimbă: mutările „de la” / „săptămâna” se aplică doar de azi încolo, „doar ziua” pe o zi trecută e refuzată, dizolvarea păstrează echipa în zilele trecute; zilele trecute au 🔒.
- „Copiază săptămâna trecută” a fost **scos** (îl înlocuiește preluarea automată). Bifa „echipă completă” **nu** se preia.
- Resursele care nu mai există (om plecat, utilaj vândut) se raportează la preluare; cele noi pornesc din „Nealocați”.

## „Echipă completă”, export și trimitere (doar ecran + logică, fără scrieri)

**Bifa „Echipă completă”** (pe fiecare echipă, pe săptămână; `echipe[].completa` în plan, `echipePlanLogica.js`):

- La bifare se arată avertismentele echipei pe zilele care se mai pot schimba (`avertismenteEchipa`): cele **grave** se confirmă într-o fereastră („Renunță” = nebifat; „Marchează completă oricum”); dacă planul s-a schimbat cât fereastra era deschisă, bifa nu se pune. Fără grave: bifa se pune direct, iar mesajul spune câte avertismente de atenție / neverificate rămân. Debifarea e directă. În săptămânile trecute bifa e doar de citit.
- **Orice schimbare a echipei îi scoate bifa**: o resursă care intră sau iese din ea într-o zi în care alocarea chiar se schimbă (orice mod de mutare), redenumirea, sarcina, dizolvarea. Mesajul e **galben**, cu numele echipelor: „„X” nu mai e marcată completă: echipa s-a schimbat (bifează din nou când e gata)”. Echipele neatinse își păstrează bifa.
- Bifa face parte din plan: anularea / refacerea o includ, intră în „modificări nesalvate” (`diferente().complete`) și trece dus-întors prin `aplicaDiferente`, iar săptămâna preluată (zi la zi sau în simulare) pornește **nebifată**.
- Editorul echipei (nume + sarcină împreună, `editeazaEchipa`) scoate bifa o singură dată: un singur pas de anulare readuce și numele, și sarcina, și bifa. Sarcina prea lungă se refuză înaintea comparației cu cea veche (nimic aplicat, editorul rămâne deschis).
- Numărătorul: „N din M echipe complete (pe săptămâna aceasta)”; în bara de echipe, echipele complete au „✓”.

**„📤 Exportă”** (`EchipeExport.jsx` + `echipePlanExport.js`):

- Ce: echipele complete / tot planul / o echipă. Perioada: săptămâna sau ziua aleasă. Formatul: PDF (A4) sau Excel. Fișierul arată planul de pe ecran.
- Conținut: proiectul, perioada, data generării; pe fiecare echipă numele, sarcina, oamenii cu meseria, utilajele, mașinile; pe săptămână, „Pe zile”: ✓ = în echipă, numele altei echipe = mutat acolo în ziua aceea, – = nealocat. În modul zi intră doar cine e în echipă în ziua aceea.
- **Nu intră** (listă albă, nu filtru): concedii sau orice motiv de absență, date medicale, CNP, telefon, salariu, avertismente, marcajele „absent / nepontat”.
- Echipele nebifate poartă „CIORNA - echipa incompleta” (pe fiecare pagină / foaie a lor); în simulare, „SIMULARE - nu este un plan aprobat” pe fiecare pagină / foaie, iar numele fișierului începe cu `SIMULARE_`.
- Excel: o foaie pe echipă (nume unice, ≤ 31 de caractere), toate celulele text (`t:'s'`, format `@`): un text din bază care începe cu `= + - @` **nu** devine formulă; capul de tabel se repetă la tipărire (`Print_Titles`).
- PDF: pagini HTML A4 randate în imagine (aceeași cale ca în CTC: `randeazaPagini`, fontul browserului, deci diacriticele corecte), paginare pe înălțimile măsurate: echipă nouă = pagină nouă, **rândurile nu se rup**, capul de tabel se repetă, subsol „Generat la … · Pagina i / N”.
- Numele fișierului: `[SIMULARE_]Echipe_<proiect>_<de>[_<până>][_CIORNA].pdf|xlsx` (fără diacritice și semne).

**„Trimite”** — omul alege canalul și apasă; nimic nu pleacă singur (`echipeTrimitere.js`):

- **Telefon**: meniul de partajare al sistemului cu fișierul (`navigator.canShare` / `share`, ca în `ttsFlux.js`), pornit direct din apăsare, cu fișierul pregătit dinainte. Anularea omului = „nu s-a trimis nimic”, nu eroare. Fără partajare de fișiere, butonul nu apare.
- **Chat-ul ERP**: lista conversațiilor în care ești membru (motorul existent din `src/chat`, pornit doar când deschizi secțiunea), cele fără drept de scriere sunt doar de citit; vezi fișierul și textul (editabil, opțional), confirmi. Trimiterea folosește **exact** încărcarea de documente a chat-ului (`trimiteDocument`: verificarea fișierului, încărcarea, reluarea) și coada de texte; cheile sunt stabile (SHA-256 al fișierului + conversația → `clientIdPartajare`), deci dublu-clicul, „Reîncearcă” și retrimiterea aceluiași fișier nu dublează mesajul. Stările: se trimite (procent) / trimis ✓ / nu s-a trimis (motivul + „Reîncearcă” cu aceeași cheie) / „nu se știe încă” (rezultat necunoscut: motorul reia singur, cu aceeași cheie). Fișierul refuzat = nici textul nu pleacă. Închiderea ferestrei cât trimiterea e nelămurită cere confirmare. **În simulare chat-ul e oprit** (butonul dezactivat, motorul nu se creează).
- **Calculator**: „Descarcă” + „Deschide mailul” (mailto cu subiect și text, fără destinatar) + „Deschide WhatsApp Web” (doar textul). Ecranul spune clar că fișierul **nu se atașează singur**.
- Textele mesajelor nu conțin termeni tehnici; menționează ciornele, dacă există.

## Salvarea (PR 3: ecranul legat de baza de date)

Codul: `src/echipePlan/echipePlanServer.js` (citirea, cererea, rezultatul, textele), `EchipeTab.jsx` (ecranul), `echipeVizibilitate.js` (cine vede fila).

- **Citirea**: întâi `fn_executie_plan_citeste`. Răspunsul „funcția nu există” (migrarea neaplicată) = ecranul ca în PR 1, fără niciun mesaj. Orice altă eroare a ei = eroare vizibilă („Datele nu s-au putut citi …” + „Reîncearcă”), nu revenire tăcută la PR 1.
  - Săptămâna **salvată**: planul vine exact din baza de date; banda „Plan salvat (ultima salvare …) · pornit din <zi>”.
  - Săptămâna **fără plan propriu**: preluată de server din ultima săptămână salvată (echipele cu id-urile sursei); banda „Preluat din <zi> (ultima zi planificată) · nesalvat încă”.
  - Proiectul **fără niciun plan salvat**: echipele pornesc ca în PR 1 din pontaj / instruiri, ca **propunere nesalvată** (echipe noi `n1`, `n2`…; zilele trecute rămân goale, pentru că în baza de date nu e nimic pe ele și nu se mai pot schimba).
  - Resursele din planul salvat intră mereu în lista ecranului (și cele inactive / vândute); o resursă din plan pe care ecranul n-o mai găsește apare în rezumat, nu dispare tăcut.
- **„💾 Salvează”** trimite `fn_executie_plan_salveaza_lot` cu `diferente(planul din baza de date, planul de pe ecran)`, versiunea și sursa citite și o **cheie per intenție** (UUID, aleasă înaintea primului `await`; aceeași cerere = aceeași cheie). O săptămână nesalvată se poate salva și fără modificări (preluarea / propunerea rămân). Peste 2.100 de mutări: refuz pe ecran, înainte de trimitere.
  - **Dublu-clic** = o singură salvare.
  - **Reușită**: planul se recitește din baza de date (id-urile reale, versiunea nouă); mesajul „✓ Planul a fost salvat” sau, dacă planul recitit diferă de ce era pe ecran, avertismentul galben care o spune.
  - **Rezultat necunoscut** (legătura căzută, fără răspuns în 30 s, eroare 5xx, răspuns de neînțeles): banda „Nu știm dacă salvarea a ajuns”; planul nu se mai poate schimba (nici săptămâna, simularea) până la lămurire: **„Încearcă din nou”** retrimite cererea IDENTICĂ, cu aceeași cheie (dacă prima a ajuns, serverul întoarce rezultatul ei, „deja”, fără a doua aplicare), sau **„Reîncarcă planul salvat”** (cu întrebare).
  - **Refuzul unei retrimiteri după un rezultat necunoscut** (review r1): prima cerere poate fi încă pe drum și poate comite după răspunsul retrimiterii, deci un refuz al retrimiterii lămurește doar dacă dovedește că prima cerere nu mai poate comite. Clasificarea, cod cu cod, e în `DUPA_NECUNOSCUT` (`echipePlanServer.js`, verificată în teste pe tabelul §5 din `ECHIPE_BD.md`):
    - **dovedește**: răspunsul reușit (inclusiv „deja”) și `PLAN_VERSIUNE` (serverul caută cheia înaintea versiunii: o primă cerere comisă ar fi dat „deja”; prima cerere poartă aceeași versiune veche, deci e refuzată oricând ar ajunge) → fluxul de conflict (recitire, cine / când).
    - **nu dovedește** (rămâne „necunoscut”: planul blocat, aceeași cerere și cheie, „Încearcă din nou” + „Reîncarcă planul”, fără textul „Nimic nu s-a salvat”): `PLAN_OCUPAT` (poate chiar prima cerere ține lacătul), fără cont / fără drept / 401 / 403 / 42501 (verificate înaintea cheii), `PLAN_CHEIE_ALT_CONTINUT` și orice alt refuz, orice 4xx fără cod cunoscut.
    - **Recitirea** după un rezultat necunoscut nu afirmă că nu s-a salvat (citirea poate preceda COMMIT-ul cererii vechi). Spune ce arată baza: versiunea neschimbată („planul e încă cel de dinainte de salvarea nelămurită; dacă ea ajunge totuși mai târziu, următoarea salvare de aici va fi oprită și ți se va arăta ce s-a schimbat”), planul recitit la fel cu cel trimis („salvarea a ajuns”) sau alt plan („s-a schimbat; verifică-l”). Protecția rămâne CAS-ul pe versiune. O recitire eșuată păstrează nelămurirea pentru recitirea următoare.
  - **Ocupat** (`PLAN_OCUPAT`) la o cerere proaspătă: „încearcă din nou peste câteva secunde”, cu aceeași cheie, sau „Reîncarcă planul”; munca rămâne pe ecran.
  - **Conflict** (`PLAN_VERSIUNE`, `PLAN_DIFERENTA_INVALIDA`): nimic suprascris; banda spune cine și când a salvat (din antetul săptămânii și profil, cât se poate citi) și dacă planul salvat e deja la fel cu cel de pe ecran; munca rămâne pe ecran (se poate exporta); „Salvează” oprit până la „Reîncarcă planul salvat” (cu întrebare).
  - **Celelalte refuzuri**: textul din `TEXTE_REFUZ` (un text pentru om pe fiecare cod din `ECHIPE_BD.md` §5, verificat în teste), fără coduri sau termeni tehnici; codul stă doar în `data-cod`, pentru teste.
- **Ziua de azi = ULTIMA zi spusă de server** (review r1 + r2): zilele încuiate (🔒), propunerea din pontaj, recitirea și săptămâna deschisă la pornire (dacă omul n-a ales alta) urmează ziua bazei de date. Ziua se ia din fiecare răspuns: citire, salvare reușită, refuzurile `PLAN_ZI_TRECUTA` / `PLAN_SAPTAMANA_TRECUTA` (din `details.azi`; fără el, se reverifică) și reverificare. Merge doar înainte (`ziMaiNoua`: un răspuns întârziat cu ziua de ieri nu întoarce ecranul).
  - **Ceasul calculatorului NU schimbă ziua** (nici înainte, nici în urmă, nici cu fus greșit: același rezultat). El doar declanșează o **reverificare** = o citire care nu atinge planul de pe ecran și nu blochează nimic: la schimbarea zilei locale (ora României; apoi la fiecare minut, cel mult o jumătate de oră, până când serverul ajunge și el în ziua aceea), la revenirea în fereastră și periodic, la 15 minute. O reverificare eșuată lasă ultima zi cunoscută; serverul decide oricum la salvare.
  - Când ziua serverului se schimbă cu fila deschisă: mesaj „A trecut miezul nopții … Modificările nesalvate au rămas pe ecran”; nimic nu se pierde. O operație pornită înainte de schimbare (tras, confirmare, anulare) nu se aplică pe ziua nouă.
  - Fără funcția de citire (modul de azi) și pe datele sintetice: ora României din ceasul local, ca înainte.
- **Sarcina fiecărei zile** (review r1 + r2): `echipe[].zile` (sarcina fixată de server pe zilele trecute, §4.3) se păstrează în plan (`sarciniZi`, cu `primaZi`), exact cum a fost citită; operațiile ecranului nu o schimbă. Sarcina **efectivă** a unei zile = `sarcinaZi()` (cea fixată, altfel a săptămânii), o singură definiție folosită de antetul echipei (ziua aleasă; pe o zi fixată apare și „de acum: …”), de export (pe o zi = sarcina zilei; pe săptămână = una singură sau pe intervale, „Lu–Ma: Tronson: T3 · Mi–Du: Tronson: T4”) și de ziua planificată (`ziPlanificata`). Preluarea în săptămâna următoare ia sarcina săptămânii (contractul §4.2: sarcinile fixate nu se preiau). `diferente()` nu le trimite (le scrie serverul).
  - **Ce arată ecranul înainte de salvare** = `cuTrecutulFixat(planul CITIT, planul de lucru, ziua serverului)`, aceeași regulă ca serverul (§4.3): pentru fiecare echipă a planului citit a cărei sarcină diferă acum de cea citită, zilele de dinainte de azi (de la prima zi a echipei, fără cele fixate deja) primesc sarcina CITITĂ; echipele noi ale ecranului încep în ziua salvării. Calculul nu depinde de pașii intermediari: „T3 salvat → T4 miercuri, nesalvat → T5 joi” arată miercuri T3 (ca serverul, care primește doar T3 → T5), nu T4. La fel după anulare / refacere, trecerea zilei cu modificări nesalvate, echipe noi nesalvate, redenumiri.
- **Schimbări rămase pe zile care au trecut** (review r2): dacă ziua serverului trece peste o zi pe care sunt schimbări nesalvate, serverul ar refuza toată salvarea (`PLAN_ZI_TRECUTA`). Ecranul o spune ÎNAINTE: banda galbenă „Ai schimbări nesalvate pe zile care au trecut între timp (Mi 24.03: 2 oameni / utilaje) …”, „Salvează” așteaptă (motivul e scris lângă buton), iar omul alege: **„Renunță la schimbările de pe zilele trecute”** (un pas în istoric: doar zilele trecute revin la planul citit, restul rămâne; o echipă dizolvată care avea oameni în acele zile revine, goală de azi încolo; dacă numele ei e luat între timp = refuz cu motiv), export sau reîncărcare. Anularea acelui pas nu se mai poate face (ar schimba o zi trecută). Refuzul `PLAN_ZI_TRECUTA` primit totuși de la server (ceasul serverului a trecut primul) aduce imediat ziua și aceeași bandă; „Reîncarcă planul” rămâne și el. O retrimitere după un rezultat necunoscut nu e oprită de bandă (poate primi „deja salvat”).
- **Bifa „completă”** ține de săptămână, nu de zi: nu are stări fixate pe zile; ce se salvează e `diferente()` față de planul citit, cu regula serverului (echipa schimbată pierde bifa), verificată în aceleași secvențe aleatoare.
- **Dreptul**: `poate_scrie` din răspuns. Fără el = **doar citire** (banda „👁 Doar citire”): fără tras, „Mută în…”, editare, echipă nouă, bifă; „Salvează” oprit; exportul merge. Dreptul pierdut la salvare (`PLAN_FARA_DREPT`) trece ecranul pe doar citire.
- **Simularea**: niciun apel de salvare (dovedit în test: zero apeluri, zero scrieri); citirea se face ca de obicei.
- **Cine vede fila**: o singură regulă, `vedeFilaEchipe` (`echipeVizibilitate.js`), folosită și de bara de file din Execuție, și de ecran. `ECHIPE_PENTRU_CEI_CU_ACCES = true` din 30.12.2026 (decizia owner-ului); `false` = revenire la doar owner-ul. Ce poate face fiecare decide serverul.
- **PDF**: capul de tabel și celulele își fixează inline fiecare proprietate a stilului global al aplicației (`th` gri / majuscule, `td` 13 px), ca în CTC (#1558).
- **Testele**: `echipePlanServer.test.js` (logica, contra contractului și a unui server fals independent, inclusiv secvențe aleatoare dus-întors; review r2: 300 de rulări cu sămânță fixă, câte 3 salvări, cu trecerea zilei, anulare / refacere, echipe noi, redenumiri, dizolvări, bife: ce arată ecranul înainte = ce întoarce serverul fals după salvare + recitire, iar schimbările rămase pe zile trecute prezise de ecran = refuzul serverului), `EchipeTab.test.jsx` (secțiunea „PR 3”, toate ramurile de mai sus, cu răspunsul pierdut după COMMIT), `echipeVizibilitate.test.js`, `echipePlanExport.test.js` (PDF).

Nu face încă: disponibilitatea (`disponibilitate`) și listele (`pontaj`, `alimentari`) din răspunsul serverului nu înlocuiesc încă citirile directe ale ecranului (fila o vede doar owner-ul, care le poate citi direct); se mută pe server când fila se deschide și altor conturi. Cine a bifat „completă” (`completa_de_nume`) nu se arată încă. Zilele dinaintea `prima_zi` a unei echipe create la mijlocul săptămânii arată coloana echipei goală (în server ea nu există atunci).

## Listele din „Nealocați”

**Oamenii** pornesc din **ultima zi NORMALĂ de lucru** dinaintea zilei planificate, pontată pe șantierul proiectului (ziua de referință; decizia owner-ului 30.12.2026, varianta A). Zi normală = cel puțin jumătate din prezența obișnuită a șantierului (mediana zilelor anterioare cu prezenți din fereastra citită); zilele cu doar absențe și cele cu foarte puțini oameni se sar. Regula e în ecran (`ziReferinta`); câmpul `referinte` din răspunsul serverului, nefolosit de ecran, rămâne „ultima zi cu prezenți”:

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
| Echipele zilei de referință | `instruiri_prezenta.echipa` (ziua de referință; fără echipe acolo: ultima zi anterioară cu echipe, în ultimele 45 de zile) | — |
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
- `executie_echipe_plan_echipe` — echipele planului: `id`, `plan_id`, `nume`, `sarcina_tip` (`tronson` / `activitate` / `text`, CHECK), `sarcina_valoare`, `ordine`, `dizolvata` (boolean), `completa` (boolean, implicit `false`; cine / când o setează: serverul). Unicitate pe numele canonic (fără diacritice, litere mici) între echipele nedizolvate ale planului. Bifa „completă” **nu** se preia în săptămâna următoare.
- `executie_echipe_plan_membri` — cine e în ce echipă, pe zi: `plan_id`, `zi`, `resursa_tip` (`om` / `utilaj` / `masina`), `resursa_id`, `echipa_id` (ce se vede), `echipa_baza_id` (ce se duce mai departe; diferit = excepție „doar ziua”), `ordine` (locul în echipă; se preia). **Cheie primară `(plan_id, zi, resursa_tip, resursa_id)`** = un om / utilaj are cel mult o echipă pe zi în planul proiectului (garantat de BD, nu doar de ecran). Lipsa rândului = „Nealocați”. CHECK: `zi` în săptămâna planului.

Forma unei zile pentru preluare (aceeași în ecran și în BD): `ziPlanificata(plan, i)` = `{ zi, echipe, baza, exceptii, ordine }` (`ordine` = ordinea membrilor, explicită); ultima zi planificată = duminica ultimei săptămâni salvate dinaintea celei cerute.

Scriere **doar prin RPC** (fără drepturi de INSERT / UPDATE / DELETE pe tabele pentru `authenticated`):

- `fn_echipe_plan_salveaza(p_proiect, p_saptamana, p_versiune_vazuta, p_cheie uuid, p_diferente jsonb)`, `SECURITY DEFINER`, `search_path = public, pg_temp`:
  - identitatea = `auth.uid()` (NULL = refuz); dreptul de editare = **funcția existentă de drept pe proiect** (răspunsul owner-ului 30.12.2026: fără regulă nouă);
  - ordinea lock-urilor (scrisă în comentariu): lock consultativ pe (proiect, săptămână) → rândul planului `FOR UPDATE` → copiii în ordinea cheii;
  - versiune (CAS): `p_versiune_vazuta` ≠ versiunea curentă = conflict (cod dedicat), nimic scris; ecranul reîncarcă și arată ce s-a schimbat;
  - idempotență: cheie UUID per intenție + hash pe diferențe (aceeași cheie + alt conținut = eroare); rețea / timeout = rezultat necunoscut → se recitește starea, nu se retrimite orb;
  - zilele trecute (față de data serverului, ora României) se refuză și pe server, nu doar în ecran;
  - `p_diferente` = exact ce produce `diferente()` din `echipePlanLogica.js` (echipe noi / dizolvate / redenumite / sarcini / bife „completă” / mutări pe zi); toate aplicate într-o singură tranzacție + jurnal. Fiecare mutare pe zi poartă **ambele** componente, explicit: `{ cheie, zi, de, la, deBaza, laBaza, exceptie }` — `de` / `la` = ce se vede în ziua aceea (`echipa_id`), `deBaza` / `laBaza` = ce se preia mai departe (`echipa_baza_id`); `null` = Nealocați. Doar ce se vede NU ajunge: „doar ziua → C” și „de la ziua asta → B, apoi doar ziua → C” arată la fel în ziua aceea, dar săptămâna următoare preia A, respectiv B. `exceptie` = `la ≠ laBaza` (redundant, ca verificare).
  - Bifa „completă” în diferență (**contract, decizia owner-ului 30.12.2026**; referința: `echipeSchimbate` / `diferente` / `aplicaDiferente` din `echipePlanLogica.js`):
    - **echipă schimbată** în aceeași diferență = redenumită, cu sarcina schimbată sau cu un membru care intră / iese într-o zi (mutare cu `de ≠ la`: echipa `de` și echipa `la`). O mutare doar pe componenta de bază (`de = la`, se schimbă doar `deBaza` / `laBaza`) **nu** schimbă echipa.
    - echipă schimbată **fără** intrare în `complete` = serverul îi **scoate** bifa, orice ar fi avut (regula serverului, nu a clientului).
    - omul a **rebifat** echipa după schimbare = diferența trimite **explicit** `{ id, de: true, la: true }` (sau `{ id, de: false, la: true }` dacă nu era bifată la pornire); serverul aplică întâi regula, apoi intrarea.
    - echipă neschimbată: intrare doar dacă bifa s-a schimbat (`de ≠ la`); echipa nouă pornește de la `false`.
    - `de` = bifa echipei din planul de pornire (pe server: starea curentă, altfel conflict, nimic scris). Refuz (nimic scris): valori ne-booleene, intrare dublată, echipă inexistentă după diferență, `de = la` în afara cazului `{ true, true }` pe o echipă schimbată. `{ true, false }` pe o echipă schimbată e redundant și acceptat.
    - săptămâna trecută în întregime nu se bifează / debifează.
  - Pe server, fiecare mutare se verifică înainte de scriere: `de` / `deBaza` = starea curentă a rândului (altfel conflict, nimic scris), `exceptie` = `la ≠ laBaza` (altfel refuz), `la` / `laBaza` = echipe ale planului sau `null`. Rândul scris: `echipa_id = la`, `echipa_baza_id = laBaza`; ambele `null` = rândul se șterge. Referința de comportament (aceleași reguli, aceleași refuzuri): `aplicaDiferente(initial, dif)` din `echipePlanLogica.js`, verificată în teste pe secvențe aleatoare (mutări, echipe noi, dizolvări, redenumiri, sarcini, bife „completă”) și în raportul generatorului din modul simulare.
- `fn_echipe_plan_verificari(p_proiect, p_saptamana)` (DEFINER, același drept): pe om și zi doar indicatorii necesari avertismentelor (concediu aprobat / în curs; autorizație de sudor valabilă / expirată / lipsă / fără dată), **fără** detaliile HR; plus, pentru liste, verdictul de pontaj (prezent / absent / nepontat) și informația de alimentare (ultima locală, „alt șantier” fără nume). Fără ea, managerii de proiect văd concediile și autorizațiile „neverificat” (azi le vede doar owner-ul / HR).
- Citire: politici `SELECT` după accesul pe proiect (aceeași funcție ca restul Execuției); vederi `security_invoker`.
- Revenire: `LOCK … NOWAIT`, refuz dacă există planuri salvate, `DROP` la tot ce s-a creat; probă apply → rollback → re-apply pe clonă.

## Ce NU face

- Nu pontează, nu schimbă salarii, diurne, alocări formale de personal sau de utilaje, nu mută utilaje între șantiere.
- Nu trimite nimic singur (fără notificări, mailuri, mesaje automate): fișierul exportat pleacă doar când omul alege canalul și apasă; în simulare, nici în chat.
- Nu rezolvă singur dublurile între proiecte: le arată ca avertisment.
- În PR 1 nu salvează nimic; planul se pierde la reîncărcare (în simulare: la ieșirea din simulare).

## Limite cunoscute (PR 1)

- Cât o trimitere în chat e în curs, orice apăsare pe un buton din afara filei (bara modulelor, ajunsă din tastatură) întreabă înainte; „nu” = apăsarea nu se execută.
- Butonul „Înapoi” al browserului: cât există modificări nesalvate, fila pune o intrare-santinelă în istoric (aceeași adresă), deci primul „Înapoi” întreabă („rămân” o pune la loc, „plec” merge efectiv înapoi). Dacă pleci prin butoanele aplicației după ce ai confirmat, santinela rămâne în istoric ca o intrare dublă a aceleiași pagini (un „Înapoi” în plus, fără pierderi). Meniul altor module nu e oprit (aplicația folosește `BrowserRouter`, fără blocarea navigării).
- „Alimentat pe alt șantier” se vede doar pentru alimentările din ultimele 60 de zile; pontajul se citește pe ultimele 45 de zile.
- Starea ITP / revizia vine din vederea de azi (`CURRENT_DATE` pe server); data de expirare a ITP-ului se compară cu fiecare zi a planului.
- Fila lăsată deschisă peste miezul nopții: ziua de azi (ora României) se recitește din ceas la fiecare aplicare (mutare, confirmare, anulare, refacere, dizolvare, redenumire, sarcină, echipă nouă) și o dată pe minut. Dacă s-a schimbat, operația nu se aplică, ecranul arată ziua nouă (zilele de dinainte cu 🔒) și omul o reia; un gest de tragere în curs se anulează. Un pas de anulare / refacere care ar schimba o zi devenită trecută nu se face. În pasul 2 serverul verifică oricum zilele trecute după data lui.
- Rezumatul zilei numără doar resursele **din echipe** (cine stă la „Nealocați” nu lucrează); lipsurile de citire apar oricum în rândul verificărilor.
- PDF-ul exportat e format din imagini de pagină (ca în CTC): textul nu se poate selecta sau căuta; ~0,3 MB pe pagină (12 echipe sintetice / 150 de oameni = 14 pagini, ~3,8 MB). Excelul are textul.
- Cheile de trimitere în chat țin de **conținutul** fișierului: același fișier = același mesaj. Un fișier pregătit din nou într-un alt minut are altă „Generat la”, deci e alt fișier și ar pleca ca mesaj nou; de aceea închiderea ferestrei cu o trimitere nelămurită cere confirmare („verifică în conversație înainte să-l trimiți din nou”).

## Întrebări deschise

- `executie_alocari_personal.echipa` să fie a treia sursă de echipe (după plan și instruiri)?

## Decise (răspunsurile owner-ului, runda 2)

- Fără plan salvat, echipele pornesc **o dată pe săptămână** (din ziua de referință a lunii); zilele din interior păstrează echipele (marcajele „nou / absent / nepontat” folosesc ziua anterioară fiecărei zile).
- Ziua de referință are oameni pontați, dar **nicio echipă** în instruiri: se caută **ultima zi anterioară care are echipe** în `instruiri_prezenta`, în aceeași fereastră de 45 de zile. Oamenii rămân cei pontați în ziua de referință; doar echipa fiecăruia vine din ziua mai veche (cine nu apare acolo stă la „Nealocați”, cine era în echipă atunci dar nu e pontat acum nu intră). Banda e galbenă și numește ambele zile. Nicio zi cu echipe în fereastră = toți la „Nealocați”, cu banda care o spune; citirea eșuată = „echipele din instruiri nu s-au putut citi” (nu „fără echipe”).
- Fereastra de 60 de zile pentru „alimentat pe alt șantier” rămâne.

## Decise (răspunsurile owner-ului, export)

- PDF-ul rămâne format din **imagini de pagină** (varianta A): diacriticele corecte, textul nu se poate selecta; Excelul are textul.
- „Exportă / Trimite” îl vede **oricine vede fila** (varianta A); fără drept separat.
- Bifa „completă” ține de săptămână: în săptămâna trecută în întregime nu se pune și nu se scoate (refuz și în logică, nu doar în ecran); o zi trecută dintr-o săptămână în curs nu o blochează. Anularea / refacerea unui pas cu bifa, după ce săptămâna a trecut între timp, nu se face.
