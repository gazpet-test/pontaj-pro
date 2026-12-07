# CTC — „Tabel de execuție a sudurilor” și „Buletin de examinare vizuală (VT)” generate din ERP, pe tronson

Data: 07.12.2026 · Doar ecran + logică (`src/ctc`), fără schemă nouă, fără migrare.

## Decizia owner-ului (07.12.2026)
Ce lipsește din cartea tehnică se GENEREAZĂ din ERP FĂRĂ semnături: documentul iese cu rubricile de semnătură goale și se semnează pe hârtie, în original.
Lipsa semnăturii nu mai e motiv de „nu se poate genera”.

## Unde
Cartea CTC → poziția din checklist (pe un tronson, nu probă / generală) a cărei denumire e „Tabel … sudur…” (nu centralizator / NDT) sau
„Buletin … vizual…” / „Buletin … VT” → butonul **⚙ Din ERP** (doar pentru cine are scriere CTC pe carte — `fn_ctc_carte_drept(carte, true)` — ȘI acces la
proiectul cărții în Execuție — `fn_executie_proiect_permis(proiect, false)`, cerut de citirea sudurilor). Dreptul necunoscut (eroare) = butonul nu apare,
iar ecranul spune că nu s-a putut verifica (cu „Reîncearcă”).

## Pașii ferestrei
1. **Tronsonul din Execuție**: propus după eticheta poziției (cod identic sau același număr pe exact un tronson), ales explicit din listă; altfel îl alege omul.
2. **Citirea o singură dată** (`citesteFotografie`): sudurile tronsonului (`fn_ctc_sudori_propune`), execuțiile CTC, sudorii (`fn_ctc_sudori_verificare`
   + `ctc_sudura_sudori` / `ctc_poansoane`), procedurile WPS; opțional, cu dreptul fiecărei surse: Izometria (`fn_izo_citire`: seria țevii din schemă,
   țeava legată din pachet → dimensiunea, capetele sudurilor de teren) și arhiva NDT (`fn_sud_drept` citire: buletinele CONFIRMATE ale tronsonului).
3. **Rezumatul lipsurilor** pe fiecare coloană: câte celule rămân goale și de ce — „lipsă în ERP” (se completează de mână) sau „necitit” (fără drept / eroare
   la citire), plus notele: suduri anulate (nu intră), suduri din buletine fără sudură în ERP, rânduri NDT cu cod necitit, țevi / bucăți negăsite, rezultate
   VT contradictorii, suduri fără execuție CTC.
4. **Generează ciorna PDF** (A4: tabelul în vedere, buletinul în portret): din EXACT citirea arătată; se atașează pe poziție ca ciornă.

## Coloanele (nimic inventat: fără dată în ERP = celulă goală)
| Coloană | Sursa |
|---|---|
| Indicativ sudură | cheia ERP a sudurii (`T<n>S<nr><sufix>`); fără număr de tronson în cod: `<cod tronson> S<nr>` |
| Serii țevi | sudura de teren: seriile capetelor amonte / aval (registrul bucăților); sudura din dosar: seria țevii din rândul schemei (capătul celălalt nu e în ERP) |
| Diametru / grosime | corectura CTC a execuției inițiale; altfel textul „dimensiune” al țevii legate din pachetul de lansare, neschimbat |
| Data execuției | execuția inițială CTC; altfel data din Izometrie (teren); dosarul nu are dată |
| Sudor / Poanson | sudorii confirmați în CTC pe execuția inițială (+ poansoanele lor din registru); altfel poansonul din celula schemei; numele doar dacă e confirmat |
| Procedura WPS | procedura execuției inițiale |
| VT / NDT | starea pe metodă din buletinele confirmate (`starePeSudura`, aceeași definiție ca Izometria); contradicțiile → VT gol, NDT „de verificat în arhiva NDT” |
| Remedieri | execuțiile CTC cu remediere (cu data lor), remedierea din indicativul schemei, remedierile din buletinele NDT |
| Observații / Defecte | goale (se completează de mână) |

## Ciorna pe poziție
* Fișier `CIORNA_<tip>_<tronson>.pdf` în `ctc-documente/carte-<id>/generat/<poziție>_<tip>_<unic>.pdf`, status **„încărcat”** (nu „verificat”); în checklist
  apare „📝 ciornă din ERP, nesemnată”. Nimic din document nu spune cum a fost produs; rubricile de semnătură sunt goale.
* Se scrie doar pe sursa veche „upload”, pe o poziție fără fișier sau peste propria ciornă generată. Un document încărcat de om, o poziție verificată / N/A
  sau legată de registru / buletin / probă = refuz cu motiv (se scoate întâi explicit).
* Ordinea: încărcarea fișierului nou (cale unică) → fereastra încă deschisă și pe aceeași cerere (altfel fișierul nou se scoate, nimic scris) → rândul cu
  CAS pe starea citită (status + calea fișierului + denumirea + tronsonul poziției, care aleg tipul și conținutul documentului; 0 rânduri = conflict,
  fișierul nou se scoate; tipul cerut diferit de tipul poziției = refuz înainte de încărcare) → abia apoi se scoate ciorna veche. Refuz cert = răspuns
  HTTP 4xx (fără 408), după status-ul răspunsului; rețea / 5xx / 408 / fără status = rezultat necunoscut: nimic șters, ecranul recitește cartea.
* După semnare, exemplarul scanat se încarcă peste ciornă cu „⬆ Înlocuiește” (ciorna proprie se șterge din arhivă, ca la orice înlocuire).

## Limite (fără schemă nouă)
* Contul fără citire în Izometrie (`fn_izo_citire`: owner / atribuire pe proiect) nu vede seriile și dimensiunile: rezumatul le arată „necitit”. O citire
  prin RPC CTC (DEFINER) ar cere migrare + ritualul porților Izometriei — de decis separat.
* Sudura din dosar are în ERP o singură serie (țeava rândului din schemă); a doua serie nu se deduce din vecinătatea rândurilor.

## Fișiere
`src/ctc/ctcGenerareSudura.js` (logica pură), `ctcGenerareSuduraDb.js` (citiri + ciorna), `ctcGenerareSuduraPdf.js` (HTML + PDF), `CtcGenerareSudura.jsx`
(fereastra), `CtcCarteDetaliu.jsx` (butonul + eticheta). Teste: `ctcGenerareSudura*.test.js`, `CtcGenerareSudura.test.jsx`.
