# Instruiri zilnice de șantier — documentul final (ce s-a livrat, cum se folosește, riscuri, ce urmează)

Stare la 13.12.2026, conform rapoartelor de livrare ale sesiunii coordonatoare (aplicările de migrări și publicările de funcții le face ea, după „da”-ul beneficiarului). Documentul cuprinde etapele E1–S4 (livrate) și E4 (pregătită, neaplicată). Planul inițial: `INSTRUIRI_ZILNICE.md`; planul semnăturilor: `INSTRUIRI_SEMNATURI.md`; fișele de securitate: `INSTRUIRI_SEMNATURI_S2.md` (funcțiile de semnătură) și `INSTRUIRI_E4.md` (trimitere / NAS — **fișierul vine cu PR-ul #1403 și apare pe main abia după îmbinarea lui**; până atunci referințele la el din acest document nu pot fi urmate din main); ordinea S4: `INSTRUIRI_S4_LIVRARE.md`. Modelele Word și ghidul de codificare nu sunt în repo (paw-data / NAS). Fără nume de oameni, contacte sau prețuri aici.

## 1. Ce face
Trei documente zilnice generate din ERP pentru fiecare proiect pornit, într-un singur PDF (permis → utilaje → PV): **permis de lucru cu foc**, **listă de echipamente**, **proces-verbal de instruire SSM**, pe tronson / echipă, luni–sâmbătă. Ecranul: **Execuție → proiect → „🦺 Instruiri zilnice”**.

## 2. Ce s-a livrat (etape, PR-uri, migrări)
| Etapă | PR | Conținut | Migrare |
|---|---|---|---|
| E1 | #1394 | baza de date: setări pe proiect, dosarul zilei, prezență, documente numerotate fără goluri, scanuri, invitații de semnătură; 7 RPC-uri | `20270223a` (aplicată) |
| E2 | #1395 | generarea documentelor și a PDF-ului unic (funcții pure, fără BD) | — |
| E3 | #1396 | ecranul MP: listă din pontaj, tronson / echipă, prezent, confirmare în masă, PDF, scan semnat, setări proiect | — |
| S1 | #1399 | semnături electronice în BD: invitație (link telefon / tabletă), în așteptare → confirmare, jurnal + limită de rată, „ajutat de” pe permis | `20270224a` (aplicată) |
| S2 | #1400 | funcțiile edge: pagina publică de desen + depunere (`instruiri-semnatura-primeste`) și citirea semnăturilor (`instruiri-semnaturi-zi`) | — (publicate; secret `INSTRUIRI_IP_HMAC_KEY`) |
| S3 + S4 | #1402 | coloana „Semnătură” în ecran (link / tabletă / confirmare cu vechea lângă noua), semnături în PDF, **persoană externă** la supraveghetor / „ajutat de”, **amprenta prezenței** la confirmare (atomică) | `20270225a` (aplicată) |
| E4 | #1403 (fișa a–e în `INSTRUIRI_E4.md`, în acel PR) | trimitere pe mail + alerte + copiere pe NAS | `20270226a`, `20270226b` (NEAPLICATE) |

## 3. Cum se folosește (MP / șef de șantier)
1. **Pornirea pe proiect** (o dată): „⚙️ Setări proiect” → bifează „Instruiri zilnice pornite”; alege **supraveghetorul** și, la permis, **„ajutat de”** (angajat SAU persoană externă, de ex. serviciul SSM extern); completează **codul Transgaz** din subsol (același pe toate documentele proiectului) și **ISU**; ownerul poate seta **numărul de pornire** al permiselor și al PV-urilor (doar înainte de primul număr emis). Rolurile (MP, șef de șantier) vin din proiect.
2. **În fiecare zi**: ecranul arată persoanele pontate în ziua respectivă (sau din ultima zi lucrătoare dacă pontajul nu e făcut). Pentru fiecare: **prezent** (debifezi cine lipsește), **tronson** și **echipă** (A / B / C…). Documentele planificate se văd dedesubt: un permis pe tronson unde lucrează sudori / lăcătuși / izolatori, un PV pe tronson / echipă, lista de utilaje alocate pe șantier.
3. **Semnături**: întâi **salvează ciorna** (starea semnăturilor se vede doar pentru persoanele din prezența salvată); coloana „Semnătură” arată ✓ activă / ⏳ în așteptare / — lipsă. La „lipsă”: **Trimite link** (apare un panou cu linkul; apeși **Copiază** și îl trimiți tu, de ex. pe WhatsApp; valabil 48 h, o singură folosire, se vede doar acum; nimic nu pleacă automat) sau **Pe tabletă** (omul semnează pe tableta ta). Semnătura venită prin link apare **în așteptare**; „Vezi și confirmă” o arată lângă cea veche și o confirmi sau o respingi. În PDF intră doar semnăturile **active** ale celor prezenți și confirmați; cine nu are semnătură electronică semnează de mână.
4. **„Confirmă prezența și generează PDF”**: prezența se confirmă în masă, numerele se rezervă (fără goluri), PDF-ul se generează, se încarcă și dosarul trece în „Confirmat”. Dacă prezența a fost schimbată de altcineva între timp, baza de date **refuză** confirmarea (amprenta prezenței) și reîncarci lista.
5. **După confirmare**: „Deschide PDF”, „Încarcă scan semnat” (pentru semnăturile de mână), „Anulează dosarul” (numerele consumate rămân în registru). Cu E4 aplicată: mailul pleacă singur la 5 minute după confirmare (nu după 09:00), apare starea mail / NAS, iar după 09:00 există „✉️ Trimite acum” cu confirmare explicită.

## 4. Reguli și garanții
- **Numerotare fără goluri**: rezervare atomică și idempotentă; contoare separate pentru permis și PV (PV cu litera echipei); utilajele doar cu data.
- **Drepturi**: scrierea o decid RPC-urile după accesul pe proiect (conturile restrânse văd / scriu doar proiectul lor); semnătura și invitațiile cer drept explicit; clienții nu scriu direct în dosar.
- **Semnături**: token de 64 de caractere hex (≈ 244 de biți aleatori; în BD doar hash), 48 h, o singură folosire; imaginea PNG e validată strict (structură, CRC, decodare, dimensiuni) înainte de urcare și de depunere (singurele scrieri dinainte sunt cele din jurnalul încercărilor, necesare limitei de rată: un rând nou, actualizarea rezultatului acelui rând (inclusiv pentru un token invalid) și, ocazional, curățarea rândurilor mai vechi de 30 de zile); limită de rată atomică (8 / token, 30 / IP, 300 global la 10 minute) — IP-ul e hash HMAC cu secret dedicat; confirmarea umană e obligatorie înainte ca o semnătură să devină activă.
- **Confirmare atomică**: sub lock-urile dosarului se compară amprenta prezenței (sha256 din `<angajat>:<octeți tronson>:<tronson>:<octeți echipă>:<echipă>`) cu cea din care s-au generat documentele.
- **Documentele NU intră în cartea tehnică**; PDF-ul stă în bucketul `executie-contracte`, la calea `<proiect>/instruiri/<data>/…`.

## 5. Riscuri rămase (cunoscute)
- **Lista de utilaje poate ieși goală**: se citesc alocările aprobate din Logistică la data zilei; pe Lot 1 toate alocările aprobate s-au terminat la 27.08.2026, deci trebuie reînnoite în Logistică înainte de pornire.
- **Prima zi**: fără istoric de prezență, tronsonul / echipa se aleg de la zero pentru toți (apoi se moștenesc din ultima prezență, dar numai dacă aceasta nu are mai mult de 120 de zile; după o pauză mai lungă se aleg din nou). Lista din pontaj poate include oameni care nu intră în instruire (gestionar, manager de proiect): se debifează.
- **Calea PDF-ului e scrisă de client la confirmare**; până la E4 nu există o verificare server-side a formei căii (E4 o adaugă în SQL, edge și worker).
- **Limita pe IP la linkul de semnătură** depinde de antetele proxy-ului platformei; garanțiile tari sunt limitele pe token (8) și globală (300), independente de antete (proba la deploy a ieșit: același hash cu antet fals).
- **Semnătura activă ilizibilă** (fișier lipsă / imagine nerecunoscută) oprește generarea PDF-ului cu eroare, nu produce un PDF fără semnătură.
- **Sărbători legale**: nu există calendar; alertele E4 rulează luni–sâmbătă.
- **Mailul E4 nu se poate retrage** după plecare (anularea dosarului nu retrage un mail trimis); un rezultat „necunoscut” cere verificare manuală (nu se retrimite orbește).

## 6. Ce urmează (E4, neaplicat)
Trimitere pe mail (Resend) către MP și șeful de șantier la +5 min după confirmare, niciodată după 09:00; alerte la 08:30 / 08:50 către MP; copiere pe NAS în `Proiecte_in_Executie\<proiect>\instruiri zilnice`; verificarea căii PDF. Detalii, fișa a–e și **ordinea de livrare** (migrare → merge → publicare funcție + probă manuală → cron → `folder_nas` și worker NAS): `INSTRUIRI_E4.md`.
Rămân și deschise (la decizia beneficiarului): setările efective pentru Lot 1 și Lot 2, numerele de pornire, reînnoirea alocărilor de utilaje și alegerea folderului NAS al fiecărui proiect.
