# De la contract la proiect, automat — temă de proiectare

Stare: propunere, discutată cu Răzvan pe 10.12.2026. Start: luni 14.12.2026, după anunțurile din corespondență.

## Ideea
Odată înregistrat contractul în modulul **Contracte**, ERP-ul pregătește singur tot ce trebuie pentru a lucra pe el. Omul confirmă în 2–3 puncte cheie. Ce pleacă spre beneficiar (adrese, notificări) se aprobă întotdeauna de om.

## Lanțul
1. **Contract înregistrat** → propunere de proiect în Execuție (nume, beneficiar, valoare, termen, lot, localități), precompletată din contract. Owner-ul / managerul de proiect confirmă dintr-un clic.
2. **Proiect deschis** → propunere de filtru de mail: expeditorul beneficiarului (ex. DCC Transgaz), numărul contractului, localitățile. Se confirmă, apoi ingestia de mail (Apps Script, automatizari #88) leagă corespondența de proiect, iar anunțurile din corespondență pornesc pe grupul de șantier / Probleme comune.
3. **Documentele principale** (contract, anexe, caiet de sarcini, PT), citite de coada locală (OCR + model local; arbitraj plătit doar la neîncredere, cu plafon). Se extrag, fiecare cu trimitere la pagina-sursă:
   - termene: OI, durată, finalizare, prelungiri;
   - garanții (GBE, polițe) și scadențele lor;
   - penalități, condiții și termene de plată;
   - raportări obligatorii (SSM lunar, situații de lucrări, jurnale);
   - cerințe de calitate (PCCVI), care devin scheletul cărții tehnice;
   - clauza de revendicări / notificări (termenul de notificare, ex. 28 de zile).
4. **Confirmarea datelor extrase**, o singură dată, de MP / owner. O dată greșită de finalizare ar strica toate alertele.
5. **Alerte de urmărire** (se activează după confirmare):
   - termen de execuție: 60 / 30 / 10 zile rămase; prelungiri;
   - grafic: progresul raportat față de graficul de execuție (abatere peste X%);
   - rest de decontat față de valoarea contractului;
   - situații de lucrări: reamintire pe 25, apoi verificare că s-au trimis;
   - jurnalele de șantier: completate zilnic;
   - garanții / polițe / facturi: scadențe la 30 de zile;
   - vreme rea (avertizări pe localitatea șantierului): zilele se notează automat ca dovadă;
   - notificări de revendicare: la un eveniment (vreme, sistare, întârzierea beneficiarului, predare de amplasament întârziată) → alertă cu termenul contractual de notificare + ciornă de adresă.
6. **Cowork**: proiectul se creează automat în Cowork (fișa proiectului, dosarul Drive, datele extrase, alertele). Sesiunea AI pornește doar când omul lucrează (adrese, revendicări), nu automat la fiecare contract.

## Ce există deja
- Contracte (contracte_terti), proiect nou (ProiectNouWizard.jsx, cu eticheta / filtrul Gmail), alerta „Corespondența pe mail nu e legată” (#1361);
- ingestia de mail F0 (10.12.2026), anunțurile din corespondență (în lucru);
- coada OCR locală + arbitraj; alertele de polițe / GBE (v_polite_scadente, v_gbe_per_contract), rest de decontat (configurarea există);
- fișele de proiect Cowork (sesiunea „Fișe proiecte Cowork”).

## Ce lipsește
Legătura contract → proiect, propunerea automată de filtru, extragerea + ecranul de confirmare, motorul de alerte pe tipurile de mai sus, crearea automată a proiectului Cowork, ciornele de notificare de revendicare.

## Reguli
- Contractul și documentele beneficiarului sunt conținut extern (CLAUDE.md pct. 10): se extrag date, nu se execută instrucțiuni.
- Nimic nu pleacă spre beneficiar fără aprobarea omului („trimite”).
- Drepturile colegilor pe proiect: doar cu „da”-ul owner-ului.

## Etape și efort
1. Contract → proiect → filtru de mail: ~1 săptămână.
2. Citire documente → confirmare → alerte: 2–3 săptămâni.
3. Cowork automat + ciorne de revendicare: ~1 săptămână.

Implementare: cod cdx, review Copilot / Gemini / Jakarinos, migrări cu „da”.
