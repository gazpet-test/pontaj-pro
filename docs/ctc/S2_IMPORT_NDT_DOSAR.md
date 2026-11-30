# CTC S2 — Importul în masă al buletinelor NDT existente „din dosar” (varianta A)

Decizia lui Răzvan, 29.11.2026: **fără migrare**. Buletinele vechi, deja în dosarele de pe server, se citesc local, un program fără AI
scoate rândurile, iar AI-ul plătit se folosește doar unde citirea locală nu e sigură. MP-ul confirmă fiecare buletin, ca azi.
Spec-ul mare: `docs/ctc/SPEC_CARTE_TEHNICA_TRONSOANE.md` §4 (S2); fluxul NDT: `docs/izometrie/BULETINE_NDT_SPEC.md`.

## 1. Fluxul

1. **Citirea locală** (serverul firmei, fără cost): coada `ocr_local`, doi cititori din familii diferite (LightOn + MinerU), câte un
   director de citire pe PDF (`plan.json` + `page*/p*_b*/{lighton,mineru}/{raw.txt,result.json}`).
2. **Extractorul** (`scripts/ctc/ndt_import`, Python, fără AI): din directoarele de citire ale unui tronson scrie
   `ndt_import_<tronson>.json` și, cu `--pdf-sursa`, PDF-urile de încărcat (vezi §3).
3. **Ecranul** Izometrie → Buletine NDT → **📁 Import în masă din dosar** (doar MP / owner): MP-ul alege JSON-ul și PDF-urile.
   Previzualizarea arată numărătorile (sigure / de citit cu AI / de încărcat / deja în ERP / blocate) **înainte de orice scriere**.
4. **„Încarcă N ciorne”**: fiecare buletin intră ca ciornă prin fluxul existent (urcare în `izo-ndt` + `fn_sud_buletin_incarca`),
   cu citirea locală păstrată la buletin (`p_citiri`, coloana `sud_buletine.citiri`, existentă). Nu se confirmă nimic, nu pornește nicio citire AI.
5. **Confirmarea**, buletin cu buletin, în ecranul existent:
   - `local_sigur`: rândurile sunt precompletate, marcate „L” și cu bannerul „Citire locală din dosar”; verificările automate (§23) rulează ca azi;
     MP-ul le verifică pe PDF și apasă „Confirmă” (`fn_sud_buletin_confirma`).
   - `ai_necesar`: tabelul rămâne gol, bannerul spune de ce; MP-ul apasă butonul existent **🤖 Citește cu AI** (cu `cerere`, idempotent,
     plafonul `izo_ndt_citire`). Dacă AI-ul nu e disponibil, poate precompleta „totuși” din citirea locală: motivele rămân avertismente până la confirmare.

## 2. Când e o pagină „sigură”

O pagină de anexă e `local_sigur` doar dacă, la ambii cititori:
- antetul anexei e același (nr. raport, data, pagina x/y);
- tipul tabelului e clar (PAUT cu indicații / MT cu nr. crt.);
- fiecare rând se interpretează (cod normalizabil pe tronson, rezultat, data inspecției, 5 indicații la PAUT);
- rândurile sunt aceleași pe câmpurile care contează: sudura (cod + `R`), rezultatul, data inspecției, nr. crt., indicațiile;
- cel puțin un cititor s-a încheiat normal (unul oprit de gardă, cu aceleași rânduri, rămâne „sigur”, cu nota `cititor_oprit`).

La nivel de buletin se mai cer: pagina de raport (metoda din titlu = tipul tabelului), toate paginile anexei (1..y), nr. crt. fără goluri (MT),
rândul de final al tabelului („****”). Altfel: `ai_necesar`, cu motivul (listat în JSON, în raport și pe ecran).
Observațiile citite diferit nu trimit pagina la AI: rândul se marchează de verificat.

## 3. Două lucruri care nu se puteau face direct (fără migrare)

- **Un PDF din dosar conține două buletine** (PAUT + MT). În ERP amprenta fișierului e unică pe proiect, deci același PDF nu poate fi
  arhivat la ambele. Extractorul **împarte PDF-ul pe buletine** (paginile copiate întocmai cu PyMuPDF, fără re-scanare; ieșire deterministă)
  și scrie în JSON amprenta fiecărei părți + amprenta PDF-ului original. MP-ul încarcă părțile. Alternativa (același fișier la două
  buletine) ar cere o migrare → decizia chat-ului / a lui Răzvan.
- **Indicații multiple în aceeași celulă** („231/740”: două defecte pe aceeași sudură). Câmpurile din ERP țin un singur număr:
  extractorul mută valorile, întocmai, în observații („Indicații multiple: start 231/740; …”), marchează rândul de verificat și
  păstrează celulele originale în JSON (`indicatii_document`). Stocarea lor separată ar cere o migrare.

## 4. Rularea extractorului

```
python scripts/ctc/ndt_import --tronson T1 --citiri <dir_citire_1> <dir_citire_2> ... \
       --pdf-sursa <folderul cu PDF-urile originale> --iesire <folder de ieșire> --raport <raport.md>
```

- `--pdf-sursa` se citește doar (amprenta trebuie să fie cea citită de coadă, altfel PDF-ul nu se împarte).
- `--iesire` primește JSON-ul și PDF-urile de încărcat; nu se scrie nimic în altă parte.
- Teste: `python -m unittest discover -s scripts/ctc/ndt_import -p "test_*.py" -v` (PyMuPDF pentru testele de împărțire).
- Paritatea codului de sudură cu serverul: `node scripts/pglite/test_ndt_import_cod_local.mjs` (funcția SQL reală în PGlite pe
  `scripts/ctc/ndt_import/cazuri_cod_sql.json`; aceleași cazuri le verifică Python-ul și ecranul).

## 5. Formatul JSON (`gazpet-ndt-import-dosar`, versiunea 1)

`{ format, versiune, extractor, generat_la, tronson: {cod, nr}, fisiere: [ { nume, sha256, pagini, probleme[], verificare_paut_pm,
buletine: [ { metoda (PA-UT / PM), metoda_document (PAUT / MT), numar, data, pagini[], pagini_anexa[], stare, motive[], info[],
nr_randuri_tiparit, randuri[], incerte[], pagini_stare[], pdf: {nume, sha256, octeti, pagini, impartit} } ] } ], verificare_tronson, rezumat }`.

Rândul: `cod_raw` (textul din document, cu spațiile strânse), `cod` (forma serverului, ex. `T1S148`, din replica lui `fn_sud_cod_normalizeaza`),
`refacuta`, `rezultat` (acceptat / respins), `data_inspectie` (AAAA-LL-ZZ), `start_mm` … `adancime_mm`, `observatii`, `nr_crt`, `pagina`, `de_verificat[]`.
Ecranul validează strict forma și recalculează codul cu normalizarea lui; o diferență blochează buletinul.

JSON-ul nu conține texte din paginile de raport (nume, semnături, certificate): doar numere de buletin, metode, coduri de sudură, rezultate, date.

## 6. Limite

- Ecranul nu citește nimic de pe server-ul de fișiere: MP-ul primește JSON-ul și PDF-urile din folderul de ieșire al extractorului.
- O ciornă încărcată anterior manual (fără citire locală) primește precompletarea doar cât timp JSON-ul e ales în panoul de import.
- Verificarea PA-UT ↔ PM a extractorului e informativă (raport); pe ecran rulează verificările existente (§23) la fiecare confirmare.
