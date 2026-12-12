> **STATUS (13.12.2026), conform rapoartelor de livrare ale sesiunii coordonatoare:** E1–S4 livrate, E4 pregătită (neaplicată); din repo nu se poate dovedi starea producției. Documentul final: `INSTRUIRI_ZILNICE_FINAL.md`; trimitere / NAS: `INSTRUIRI_E4.md` (în PR #1403, disponibil pe main după îmbinare). Acesta rămâne ca planul inițial pe etape.

# Instruiri zilnice de șantier — plan pe etape (12.12.2026)

Trei documente zilnice generate din ERP pe proiect: **permis de lucru cu foc**, **listă echipamente**, **PV de instruire SSM**. Modelele Word și ghidul de codificare stau pe NAS / paw-data (nu în repo). Fără nume, contacte sau prețuri în acest fișier (repo public).

## Reguli stabilite (owner, 12.12.2026)
- Zilnic, luni–sâmbătă, pe tronson / echipă (tronson din `executie_tronsoane.cod` + „OS”; echipe A / B / C ca literă). Duminica nu.
- PV: oamenii = cei pontați în ziua respectivă, cu lista moștenită din ultima zi lucrătoare; MP-ul confirmă în masă și debifează. Rezultat „ADMIS”, tematica fixă din model.
- Permis foc: unul pe zi pe tronson, doar unde sunt sudori / lăcătuși / izolatori pontați. Rubricile cu „…” rămân necompletate.
- Utilaje: cele alocate pe șantier, pe tipuri și bucăți, zilnic.
- Numerotare: contoare separate pe proiect pentru permis și pentru PV (la PV cu litera echipei); utilajele doar cu data. Codificarea Transgaz din subsol = un singur text pe proiect, identic pe cele 3 documente.
- Semnături: electronice (link pe telefon / tabletă) sau scan semnat de mână încărcat în ERP; semnătura apare doar pentru cei pontați și confirmați de MP.
- Trimitere: PDF unic (permis → utilaje → PV) către MP și șeful de șantier, la 5 minute după confirmare, **niciodată după 09:00**; confirmare între 08:55 și 09:00 → trimitere imediată; după 09:00 doar buton manual cu avertisment; alerte către MP la 08:30 și 08:50; fără confirmare nu pleacă nimic.
- Salvare: ERP + NAS (worker ca `gazpet-facturi-sync`: `pdf_path` / `nas_synced` / `nas_path`). Documentele NU intră în cartea tehnică.

## Etape (câte un PR)
1. **E1 — BD** (`20270223a_instruiri_zilnice_baza`, NEAPLICATĂ; refăcută 12.12.2026, varianta A): tabelul `instruiri_proiect_setari` (comutator pe proiect, supraveghetor, cod Transgaz, ISU, contoare — NICIO atingere pe `executie_proiecte`), `instruiri_prezenta`, `instruiri_zi`, `instruiri_zi_doc`, `instruiri_semnatura_invitatii`, `instruiri_scanuri`. Toate scrierile de lucru trec prin RPC-uri SECURITY DEFINER cu drept verificat în cod (`fn_instruiri_zi_deschide`, `_prezenta_seteaza`, `_doc_seteaza`, `_rezerva_numere`, `_confirma_zi`, `_anuleaza_zi`, `_seteaza_contor`); clienții au doar SELECT (plus scanuri / invitații). Ordine unică a lock-urilor: dosar → copii → setări. Numerele permisului / PV-ului sunt fără goluri (rezervare atomică, idempotentă; dosarul numerotat se anulează, nu se șterge). Pontajul și SalariiPage rămân neatinse (mutările / debifările MP-ului se țin în `instruiri_prezenta`).
2. **E2 — generare PDF** în browser (jspdf / html2canvas), cele 3 documente.
3. **E3 — ecranul MP** (confirmare în masă, semnături, scan) + funcția publică de înregistrare a semnăturii (token, doar hash în BD).
4. **E4 — automatizări**: trimitere Resend + alerte 08:30 / 08:50 + worker NAS; cu fișa a–e (CLAUDE.md pct. 7).

## Note de implementare
- `prefix_cod_document` / `urmator_numar_document` din `executie_proiecte` numerotează desenele cărții tehnice — nu se refolosesc.
- Accesul pe proiect: un cont fără rânduri în `executie_acces_proiect` e „nerestrâns” (regula platformei); politicile de citire și RPC-urile folosesc aceleași funcții `fn_executie_acces_*`.
- Timpii de livrare: ritualul porților Izometrie (cerut doar când se atinge `executie_proiecte`) costa ~1,6 s pe clonă și depășea plafonul de 5 s pe producție; de aceea setările stau într-un tabel nou, fără ritual (≈0,9 s pe clonă în total).
