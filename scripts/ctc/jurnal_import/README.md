# Jurnal J0 — unealtă locală

Rulează cu Node 24 și dependențele repo-ului (`xlsx-js-style`, deja în package.json). Nu apelează BD, servicii, AI sau macrocomenzi.

```powershell
node scripts/ctc/jurnal_import/citeste.mjs '<sursa.xlsx>' --verifica
node scripts/ctc/jurnal_import/citeste.mjs '<sursa.xlsx>' --iesire '<director-local-extern-nou>'
npx vitest run scripts/ctc/jurnal_import/citeste.test.mjs
npx vite build
```

`--verifica` nu scrie nimic: afișează numai numărători și motive, fără articole, nume sau cantități individuale. Modul cu ieșire produce `jurnal.json`, `raport.md`, `propuneri.csv`, `propuneri.md`. Directorul trebuie să fie în afara repo-ului, pe Windows pe C:, fără UNC/joncțiune către repo sau NAS. Fișierele existente nu se suprascriu. O eroare de scriere poate lăsa un set parțial: nu folosi acel director; cauza se rezolvă înaintea unei rulări într-un director nou. Nu există reluare sau import automat.

În această sesiune este autorizată numai scrierea în worktree. Modul cu ieșire reală externă **nu a fost executat**. Destinațiile din brief vor putea fi folosite de operatorul care are dreptul să scrie acolo; nu salva rezultate reale în repo. Exemplele `exemplu_sintetic.csv/.md` provin exclusiv din fixture.

Profilul acceptat este F3 „Baza Date”: B22 = CAPITOL DE LUCRĂRI, D22 = U.M., E22 = CANT.; datele sunt pe rândul 21, de la T; datele de lucru încep pe rândul 24. B/C/D sunt codul/denumirea/UM. „Obiect nr.” și „STADIUL FIZIC :” sunt singurele ancore de grup. Obiectele numerice se păstrează ca identificatori. Notele numai în C se raportează separat; nu sunt cantități. Alte forme slabe invalidează contextul până la un obiect/stadiu identificabil.

Se parcurge întreaga matrice declarată, inclusiv celulele goale și coloanele viitoare. Fiecare celulă intră într-una din: goală, înregistrare, ignorată cu motiv, de verificat cu motiv. Raportul reconciliază acest numitor; problemele de metadata se numără separat. Codurile repetate nu sunt deduplicate; sursa are rând și coloană. Fișierul întreg primește SHA-256 și versiunea cititorului. Nu se citesc observațiile, personalul, utilajele sau alte date din celelalte foi; lista foilor excluse apare în JSON.

Valorile numerice se păstrează în UM sursei, inclusiv semnul negativ. Textele ambigue, procentele, UM necunoscute (inclusiv monetare), formulele cantitative și erorile Excel rămân de verificat. Formulele nu se execută. Datele din cache-ul formulelor de antet sunt etichetate prin avertisment și `complet=false`; nu se pretinde actualizarea cache-ului. Datele duplicate, lipsă sau fuzionate nu se ghicesc din vecine. Km rămâne null și ziua neconfirmată pentru fiecare înregistrare. Schimbarea structurii cere profil/test nou, nu ajustare tăcută.

Propunerea conține **toate rândurile de articol**, inclusiv cele fără cantitate. Codurile fazelor sunt citite din tabelul S4 §1.2, fără duplicarea catalogului și fără acces la producție. Regulile locale pe cod+stadiu sunt propuneri conservatoare: necunoscut nu devine „fără PV”; controlul nedistructiv nu devine curățare/izolare; tubul nu devine conductă. Nu se deduce lanțul din articol și nu se inventează km sau subtraversare individuală. Nu se însumează articole în UM diferite și nu se generează câte un PV din fiecare articol. Confirmarea biroului și CTC este necesară pentru fiecare asociere.
