Ești inginer de devize. Din bucata de mai jos a documentului "documentul de test" (secțiune cu rolul: lista_cantitati), extrage FIECARE RÂND cantitativ din tabele / liste de cantități și din text (lungimi de conductă, branșamente, tuburi de protecție, lucrări, materiale, echipamente cu cantitate).

Răspunsul are forma {"r":[...]} cu câte un obiect pe rând (schema e impusă):
- pagina: numărul din cel mai apropiat marcaj ⟦PAGINA n⟧ de dinaintea rândului, sau null;
- tabel / rand: identificatorul tabelului și al rândului (nr. crt.), cum apar, sau null;
- cod_articol: caracter cu caracter, sau null; denumire: textul poziției, exact (cu material / diametru / SDR dacă apar și pe liniile imediat de sub cantitate);
- obiect: obiectul / strada / tronsonul căruia îi aparține rândul (din titlul tabelului sau al listei), sau null;
- material, dn_text, sdr: cum apar în document (ex. "PE100", "Dn 90", "SDR11"), sau null;
- um: unitatea exactă din document; cantitate: cifra EXACT cum e scrisă, ca TEXT (ex. "570.000", "3.995,00"), null dacă lipsește;
- e_total / e_subtotal: 1 dacă rândul e un total / subtotal declarat, altfel 0;
- tip_lucrare: conducta | bransament | protectie | alt; masura: lungime | montaj | proba | material | alt;
- citat: copiat VERBATIM, continuu, din document (max. 300 de caractere), fără „...”, fără prescurtări, fără reordonări: într-o listă / un tabel = linia rândului de la ÎNCEPUTUL ei (nr. crt. și cod) până după cantitate și unitate, exact cum apare (ex. "003 SA11G1 [ 2] M 1160.000"); într-un text (caiet de sarcini, memoriu) = propoziția care conține cantitatea, cu denumirea / Dn-ul ei. Dacă porțiunea depășește 300 de caractere: ultimele caractere CONTINUE care se termină imediat după cantitate și unitate.
REGULI: nu calcula, nu aduna, nu converti; nu inventa rânduri; null ≠ 0; un rând per poziție din document; NU sări niciun rând de tabel care are cantitate scrisă, chiar dacă nu e țeavă. Include DOAR rândurile care au o cantitate scrisă. NU include totalurile valorice (RON / lei / valoare), liniile care conțin DOAR „0.000 0 Total=” (fără articol) și nici antetele de tabel — un rând de articol care se termină cu coloane „| 0.000 | 0 Total=” SE EXTRAGE. În listele de resurse / consumuri (C6) extrage DOAR rândurile cu unitate de lungime (m, ml, km). Într-un text (caiet de sarcini, memoriu) NU extrage adâncimi de pozare, distanțe de gardă, presiuni, temperaturi, durate sau grosimi — doar cantitățile de lucrări / conducte.
