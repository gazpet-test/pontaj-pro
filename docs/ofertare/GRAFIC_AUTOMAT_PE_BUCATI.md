# Grafic automat — generarea pe bucăți, în apeluri separate (varianta B)

Decizia owner-ului, 12.12.2026: graficul se generează pe bucăți, în apeluri scurte separate, nu într-o singură conversație lungă.

## De ce
Testul Șincai–Balda Lot 2 (licitația 1: 522 de articole în 8 obiecte, 581 de cerințe, 61 de documente) a eșuat de 4 ori, ~14,3 $ în total, fără grafic.
Ultima încercare, cererea 8 (12.12, cod 15664dc7, după reparația cu fluxul):
- 3 răspunsuri de câte 32.000 de tokeni, toți numai gândire (0 text, nicio unealtă), deși efortul era setat pe „low”;
- motivul probabil: modelul are în față toate cele 522 de articole și încearcă să gândească tot graficul înainte de prima predare.

Remedierea: niciun apel nu mai vede tot graficul. Programul împarte lucrul, iar modelul face câte o parte mică într-un apel separat, cu context mic.

## Cum lucrează
1. **Programul împarte articolele în bucăți** (fără AI).
   - Fiecare obiect de deviz e o bucată; un obiect cu peste 50 de articole se taie în părți consecutive de cel mult 50.
   - Pe Șincai ies 15 bucăți (obiectul de 249 de articole = 5 părți).
2. **Apelul „cadru”** (unul singur), cu cerințele, răspunsurile, normele, parametrii, lista documentelor și lista bucăților.
   - Bucățile apar doar cu numele, numărul de articole și câteva denumiri, fără lista integrală.
   - Predă cu unealta `preda_cadru`:
     - termenul;
     - activitățile generale: organizare de șantier, notificări, recepții, jalonul de început și cel final;
     - legăturile dintre bucăți și cu activitățile generale (ordinea fronturilor, paralelismul, SS/FF cu decalaj);
     - notele.
   - Sau predă întrebări.
   - Fiecare bucată are două jaloane puse de program, `Pkk.START` și `Pkk.FINAL`; cadrul leagă doar jaloane și activitățile lui.
   - Regula „fiecare activitate are succesor” se verifică încă de la cadru: fiecare `Pkk.FINAL` trebuie să ducă undeva.
3. **Câte un apel pe bucată** (conversație nouă, scurtă), cu răspunsurile, normele, parametrii, rezumatul cadrului (termen, note) și NUMAI articolele bucății. Uneltele de citire a documentelor rămân.
   - Predă cu `preda_bucata`: activitățile care acoperă toate articolele bucății (cel mult 100) și legăturile dintre ele.
   - Sau predă întrebări.
   - Programul pune prefixul `Pkk.` pe coduri și leagă `Pkk.START` → activitățile fără predecesor, apoi activitățile fără succesor → `Pkk.FINAL`.
4. **Asamblarea** (fără AI): cadrul + bucățile = graficul întreg, apoi validarea și motorul, la fel ca acum (nemodificate).
5. **Întrebările**:
   - Dacă cadrul întreabă, cererea se oprește cu întrebările lui; bucățile nu mai pornesc.
   - Dacă bucățile întreabă, celelalte bucăți continuă. La final cererea se oprește cu toate întrebările strânse (fără dubluri pe cheie, cel mult 60), ca omul să răspundă o singură dată.
6. **Problemele motorului** din iterația anterioară ajung la cadru și la bucata de care țin (după prefix). Regenerarea se face întreagă, ca acum.

## Limite și cost
- Fiecare apel are max_tokens 64.000 (recomandarea Anthropic pentru Opus 5.5, unde gândirea intră în limită) și efort „low”.
- Conversația unei bucăți are cel mult 12 ture și 2 reluări după tăiere; nu există reluare în bucla mare.
- Plafonul pe apel rămâne 2 $. Contextul mic îl ține: un apel cu ~40.000 de tokeni de intrare rezervă ~1,5 $.
- Costul estimat pe Șincai: cadrul ~0,5–0,8 $, o bucată ~0,2–0,4 $, deci ~4–6 $ pentru un grafic complet.
- Plafonul cererii (BD, cel mult 10 $) oprește totul la depășire, ca acum.

## Ce nu se schimbă
Motorul (src/graficMotor), BD-ul și RPC-urile, fluxul cu cererea și întrebările, rezervarea și decontarea pe fiecare apel, validarea strictă (schema.mjs).
Nu există migrare.

## Alternative cântărite
- **A — limită 64.000 de tokeni într-o singură conversație:** mai puțin cod, dar riscul ca modelul să gândească tot graficul dintr-o dată rămâne. Owner-ul a ales B.
- **Bucăți decise de model** (forma de acum, cu `preda_bucata` în aceeași conversație): contextul crește la fiecare tură, iar gândirea de la început cuprinde tot. Exact asta a eșuat.
- **Bucăți fără apel „cadru”** (programul leagă bucățile în ordinea devizului): ar pierde ordinea fronturilor și termenul din documente, adică exact partea de judecată.
