# Cartea tehnică — inventarul generatoarelor de documente și planul pe felii

Direcția owner-ului, 17.12.2026: toate documentele cărții se produc din ERP; documentele făcute de mână de CTC au fost model, nu sursă. Acest document inventariază fiecare tip de document al cărții-etalon (Lot 1: 237 de poziții, 17.12.2026), spune ce generator există, ce lipsește și ce date nu sunt în ERP, și propune ordinea feliilor. Doar document: fără cod, fără migrare.
Repo public: fără nume, serii, coordonate sau texte reale. Cifrele sunt numărători.

**Regula de înlocuire (neschimbată):** un document al CTC aflat pe o poziție se înlocuiește cu cel din ERP numai cu plan (previzualizare + sha) și acordul CTC pe previzualizare. Generatorul nou nu înlocuiește nimic singur.

## 1. Trei feluri de documente
- **G — generabile din datele ERP**: conținutul e (sau poate fi) în ERP; documentul e o tipărire a lui.
- **A — de asamblat**: originalele sunt ale unui terț (laborator, furnizor, autoritate), dar ERP le are deja ca fișiere în registrele lui; „generatorul” e o lipire automată, în ordine, cu cuprins, din registrul-sursă — fără lipit de mână.
- **X — externe**: emise de alții și neînregistrate în vreun registru ERP; se atașează. Nu se „generează”.

## 2. Inventarul — poziții pe tronson (11 tronsoane; 16 tipuri)
| Tip de document | Poziții | Din ERP azi | Document CTC | N/A | Goale | Fel | Generator | Ce lipsește |
|---|---|---|---|---|---|---|---|---|
| PVLA culoar de lucru / decopertare | 11 | 0 | 11 | 0 | 0 | G | **lipsă** | datele PV-urilor (dată, sector, numere) — doar în documentele CTC |
| PVLA săpătură șanț | 11 | 0 | 11 | 0 | 0 | G | **lipsă** | la fel |
| PVLA pat de pământ mărunțit | 11 | 8 | 3 | 0 | 0 | G | există (texte pe rând, scrise de om) | datele pentru cele 3 tronsoane rămase |
| PVLA montaj fir conductă | 11 | 2 | 9 | 0 | 0 | G | există (texte pe rând) | datele pentru 9 tronsoane |
| PVLA sablare suduri / curbe | 11 | 0 | 11 | 0 | 0 | G | **lipsă** | datele PV-urilor; lista sudurilor pe PV (sudurile sunt în ERP) |
| PVLA izolare suduri / curbe | 11 | 0 | 11 | 0 | 0 | G | **lipsă** | la fel |
| PV verificare izolație (defectoscop) | 11 | 10 | 0 | 0 | 1 | G | există (din pachete) | — (T10: plan pregătit) |
| PVLA protecție mecanică zonă suduri | 11 | 0 | 0 | 11 | 0 | — | — | nu se aplică pe lot |
| PV verificare protecție mecanică | 11 | 8 | 0 | 3 | 0 | G | există (subtraversări scrise în fereastră) | registrul de subtraversări e gol: km-ii se scriu de mână la fiecare generare |
| PVLA tragere în gaura forată | 11 | 5 | 0 | 6 | 0 | G | există (texte pe rând) | — |
| PVLA astupare șanț | 11 | 0 | 11 | 0 | 0 | G | **lipsă** | datele PV-urilor |
| Tabel execuție suduri | 11 | 10 | 0 | 0 | 1 | G | există | execuțiile (dată, sudor, poanson, procedură) nu sunt înregistrate pe majoritatea tronsoanelor → rubrici goale |
| Buletin examinare vizuală | 11 | 10 | 0 | 0 | 1 | G | există | rezultatele VT lipsesc unde nu există buletin VT confirmat |
| Buletine control NDT | 11 | 0 | 10 | 0 | 1 | A | **lipsă** (azi: lipire de mână din arhiva NDT) | nimic: fișierele confirmate sunt în arhiva NDT a ERP |
| Schemă izometrică / red mark | 11 | 0 | 10 | 0 | 1 | G | **parțial**: exportul „IZO înainte de lansare” dă centralizatorul în Excel, nu PDF pe poziție și nu planșa desenată | desenul schemei; PDF direct |
| Protocol traseu foraj dirijat | 11 | 0 | 0 | 11 | 0 | — | — | nu se aplică pe lot |

Totaluri pe tronsoane: 55 de poziții PVLA (5 tipuri) fără generator, cu documentul CTC; 12 poziții (pat, montaj fir) cu generator, dar încă cu documentul CTC; 20 de poziții (NDT, scheme) lipite / puse de mână.

## 3. Inventarul — poziții generale (61 de poziții)
| Grupă | Poziții | Fel | Stare | Generator / ce lipsește |
|---|---|---|---|---|
| Tabel sudori autorizați | 1 | G | din ERP | există |
| PVRC materiale (țeavă, tuburi, curbe, izolație, manșoane, electrozi, robinete) | 7 | G | din ERP | există |
| PV golire / pistonare | 1 | G | document CTC, parțial | **lipsă**; faza există în catalogul PVLA; lipsesc numerele și regula lor |
| Plan as-built; profil longitudinal | 2 | G | goale | **lipsă** — `docs/ctc/AS_BUILT_DIN_COORDONATE.md`; lipsesc coordonatele pe tronsoane și fundalul |
| PV fază determinantă; PV probă de presiune | 2 | G | scanuri semnate, parțial | **lipsă**; modulul „Probe pe tronsoane” are calculele și jurnalul, nu și tipărirea PV-urilor pe carte |
| Diagramă înregistrator | 1 | A / X | scan | fișierul înregistratorului; de legat de probă |
| Lista WPS & WPQR | 1 | G | document | **lipsă** (registrul de proceduri există: tipărire simplă) |
| WPS, WPQR, certificate sudori | 3 | A | lipite de mână | **lipsă**: asamblare din registrul de proceduri și din autorizațiile HR |
| Certificate 3.1 țeavă / curbe, grupate | 8 | A | lipite de mână | **lipsă**: asamblare din certificatele legate de materiale (S13) |
| Celelalte „PVRC + certificate” pe material | 10 | A / X | documente; 4 N/A | asamblare, unde certificatele sunt în ERP |
| PV predare-primire materiale de la beneficiar | 5 | G / A | documente | **lipsă**; avizele de intrare sunt în Izometrie |
| Decizii de numire (RTE, RTS, MP, CTC, VT) | 5 | G | documente | **lipsă** pe carte; registrul de decizii HR există, de legat |
| Autorizații, avize, certificări ale firmei, calibrări, PCCVI, ordin de începere, predare amplasament, trasare, raport stație izolare, recepție | 15 | X | documente; 1 N/A | se atașează; unde există registru ERP (calibrări, autorizații firmă) — asamblare cu verificarea valabilității |

## 4. Registrul „📝 PVLA” din CTC — este drumul comun?
**Da, pentru toate PV-urile de lucrări ascunse și pentru pistonare; nu e încă folosibil.** Starea citită azi:
- Specificația (`docs/ctc/S4_PVLA.md`) îl definește exact pentru asta: catalog de faze legat de programul de control, texte fixe aprobate, serie de numere continuată din cea de pe hârtie, semnatari, pachetul zilei, document pe formularul real (DOCX), importul istoricului, raport de acoperire.
- **S4a** (catalog + reguli) și **S4b** (registrul: ciornă → verificare CTC → tipărire, serie, semnatari externi, șabloane) sunt implementate și aplicate. Catalogul are 22 de faze — toate cele 5 tipuri fără generator (culoar, șanț, sablare, izolare suduri, astupare), plus pat, montaj fir, lansare, redare teren, fazele de subtraversare și **pistonarea**.
- **Lipsesc**: S4c (emiterea din ecran cu sectorul și sudurile propuse + fișierul DOCX; funcția pură de DOCX și unealta de șablon există), S4d (importul celor ~700 de PV istorice ca date; parserul există ca funcție pură), S4e (raportul de acoperire).
- **Pe cartea-etalon registrul e neconfigurat**: 0 texte aprobate, 0 șabloane, seria nepornită, 0 PV. Configurarea cere roluri (CTC propune, RTE confirmă, MP aprobă) — pași ai oamenilor, nu cod.
- **Ce nu acoperă**: documentele care nu sunt PVLA (NDT, scheme, as-built, probe, materiale, decizii) — ele au generatoarele lor.

**Consecință:** generatoarele „cu texte pe rând” de pe pozițiile cărții (pat, montaj fir, foraj) sunt o punte: textul îl scrie omul. Drumul definitiv e registrul: PV-ul e o înregistrare, iar poziția din carte devine „toate PV-urile fazei pe tronson, din registru”. Ca să nu existe două surse, feliile de mai jos leagă pozițiile cărții de registru, nu adaugă tipuri noi la generatorul cu texte pe rând.

## 5. De unde vin datele care lipsesc
- **PV-urile istorice** (dată, sector, cantități, număr, sudurile): doar în documentele CTC. Devin date prin importul S4d (previzualizare → confirmare CTC), nu prin retastare. După import, documentele CTC nu mai sunt sursă de fișiere.
- **Pistonarea**: datele și cei prezenți au fost comunicate de șantier; numerele PV-urilor „cu o trecere” nu există — regula o dă seria registrului (decizia owner-ului + CTC la pornirea seriei).
- **Execuțiile de sudură** (dată, sudor, poanson, procedură): în ERP doar parțial; fără ele tabelul de suduri iese cu rubrici goale. Sursa: schema pe intervale de suduri completată de CTC / șantier, importată.
- **Subtraversările**: registrul e gol; de introdus o dată (denumire, tip, km), apoi folosite de PV-ul de protecție, de PV-urile de foraj și de as-built.
- **Coordonatele sudurilor**: de la CTC, pe tronson.

## 6. Planul pe felii (ordinea: întâi ce închide poziții deschise, apoi ce înlocuiește cel mai mult lipit de mână)
Fiecare felie: specificație în PR draft → cod la sesiunea de programare (lucrător izolat) → review independent → acordul owner-ului pe merge / migrare. Mărimi: S (zile), M, L.
| # | Felie | Ce închide / ce înlocuiește | Conține | Mărime | Depinde de |
|---|---|---|---|---|---|
| 1 | **NDT — dosarul buletinelor pe tronson, asamblat din arhiva NDT** | poziția NDT deschisă + 10 lipiri de mână; se reface singur la fiecare buletin confirmat | „Din ERP” pe poziția NDT: PDF = buletinele confirmate, în ordine, cu pagină de cuprins (număr, metodă, dată, nr. de suduri) și amprenta fiecărui fișier; lipire fără recomprimare | S–M (fără migrare) | — |
| 2 | **Schema izometrică din pachet, PDF pe poziție** | poziția de schemă deschisă + 10 puse de mână | centralizatorul „înainte de lansare” tipărit ca PDF direct (aceleași coloane ca exportul Excel), fără rânduri goale; planșa desenată = etapa a doua, după un model agreat | M | decizie: centralizator singur sau și planșa |
| 3 | **Registrul PVLA: emitere + DOCX (S4c)**, cu pistonarea ca primă fază folosită | PV-urile de pistonare (o trecere / două treceri) pe 7 tronsoane; deschide drumul pentru toate PVLA | fila „📝 PVLA”: ciornă cu sector și suduri propuse, verificare, tipărire, fișier; configurarea cărții (texte, șablon, serie, semnatari) | L | pornirea seriei; texte aprobate |
| 4 | **Importul PV-urilor istorice (S4d)** | datele pentru culoar, șanț, sablare, izolare suduri, astupare, pat, montaj fir | ecran „Import PVLA din dosar”: previzualizare → confirmare CTC → registru | L | felia 3 (BD există) |
| 5 | **Pozițiile PVLA ale cărții, din registru** | 55 + 12 poziții cu documentul CTC | „Din ERP” pe poziția PVLA: toate PV-urile fazei pe tronson, din registru, într-un PDF; generatoarele „texte pe rând” se retrag după trecere | M | feliile 3–4 |
| 6 | **As-built din coordonate** | 2 poziții goale | `AS_BUILT_DIN_COORDONATE.md`; prima livrare: tabelul-anexă + verificările | M–L | coordonatele; decizia de fundal (mai jos) |
| 7 | **Probe: PV fază determinantă + PV probă, din „Probe pe tronsoane”** | 2 poziții parțiale | tipărirea PV-urilor din datele probei (presiuni, durate, aparat, participanți), diagrama atașată | M | datele probelor în modul |
| 8 | **Asamblări din registre**: lista WPS & WPQR + WPS / WPQR; certificate sudori; certificate 3.1 pe material; decizii de numire | ~17 poziții lipite de mână | câte un „Din ERP” mic pe fiecare, din registrul-sursă | S fiecare | registrele complete |
| 9 | **Raportul de acoperire (S4e)** | „ce lipsește și de la cine”, pe toată cartea | — | M | feliile 3–5 |

În paralel, fără cod: introducerea subtraversărilor în registru; importul execuțiilor de sudură; încărcarea coordonatelor; configurarea registrului PVLA pe carte.

## 6a. Cerința CTC (17.12.2026): ieșirea în Word, pilot pe un tronson
CTC-ul lucrării a confirmat direcția: toate procesele-verbale ale unui tronson ca **ciorne generate, în Word (DOCX)**, nu scanurile lui; documentul generat se tipărește și se ștampilează. Tronsonul-pilot: T2, pentru toate PV-urile.
- **Formatul**: PV-urile de lucrări ascunse ies ca DOCX pe formularul real (calea din `S4_PVLA.md` §3.1; funcția `genereazaPvlaDocx` există și e deterministă). PDF-ul rămâne pentru documentele-tabel (tabel suduri, VT, PV izolație / protecție, PVRC) și pentru scanul semnat pus pe poziție. Consecință pentru felia 5: poziția cărții ține scanul semnat; DOCX-ul e artefactul de tipărit, păstrat în registru. Generatoarele PDF „cu texte pe rând” (pat, montaj fir, foraj) nu se extind.
- **Pilotul T2**, în doi pași:
  1. **Probă cu uneltele existente, în afara ecranului** (fără cod nou, fără scrieri în ERP): PV-urile T2 din dosarul „la SL” → parserul de import (`scripts/ctc/pvla_import`, `pvlaIstoric.js`) → date → `scripts/ctc/pvla_docx` → DOCX-uri ciornă pe faze (culoar, șanț, pat, montaj fir, sablare, izolare suduri, astupare; pe T2 pozițiile lor au azi 48 de pagini). Arată CTC-ului exact cum vor ieși documentele și scoate la iveală ce nu citește parserul. Cere șablonul pregătit din formularul real (unealta `sablon.mjs`) și aprobat de CTC.
  2. **Din ERP**: aceleași PV-uri importate în registru (felia 4) și emise din fila „📝 PVLA” (felia 3), cu seria, semnatarii și textele aprobate.
- **Estimare** (orientativă): pasul 1 — 1–2 zile de lucru pe date; pasul 2 — depinde de feliile 3 și 4 (fiecare „L”: specificație, cod, review, migrare / aplicare cu acord), realist 1–2 săptămâni până la primul PV emis din ecran, dacă deciziile de configurare (seria, textele, semnatarii) vin repede.
- Pilotul nu înlocuiește nimic pe pozițiile T2 până la acordul CTC pe previzualizare (regula de înlocuire).

## 7. Tipar pentru alte cărți (Lot 2 și următoarele)
Inventarul se reface din șablonul cărții: aceleași 16 tipuri pe tronson și aceleași grupe generale. Pentru o carte nouă ordinea e inversă față de Lot 1: registrul PVLA configurat de la început (seria, textele, semnatarii), PV-urile emise în ziua fazei, coordonatele încărcate pe măsură ce vin — importul istoricului nu mai e necesar decât pentru ce s-a făcut înainte de pornire.

## 8. Deciziile owner-ului (17.12.2026)
1. **Fundalul as-built: varianta A** — CTC dă fundalul topografic ca fișier georeferențiat și planșa iese din ERP (formatul: `AS_BUILT_DIN_COORDONATE.md`, punctul 3). Tabelul-anexă și verificările rămân prima livrare.
2. **Pilotul T2 în Word: pornit.** Pasul 1 făcut în aceeași zi cu uneltele existente, fără cod nou și fără scrieri în ERP: 59 de PV-uri citite din documentul-sursă al tronsonului (44 cu tronsonul scris, 15 de subtraversare fără tronson în text), 8 fișiere DOCX pe faze, pe formularul real, câte un PV pe pagină; recitite cu același cititor, toate câmpurile sunt identice cu sursa (la 10 PV-uri rubrica „se poate trece la” era goală și a rămas cu punctele formularului). Constatări pentru feliile 3–4: numerele PV-urilor lipsesc din sursă la toate; subtraversările nu au tronsonul în text (cititorul le lasă „de verificat”); numărul de PV-uri din sursă diferă de numărul de pagini de pe pozițiile cărții (59 față de 48), deci la trecerea pe registru se reconciliază.
3. **Ordinea feliilor**: cea din tabelul de la §6.
4. Rămân deschise: drumul unic prin registru (recomandat, neinfirmat) și schema izometrică (centralizator PDF întâi).
