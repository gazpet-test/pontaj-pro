# HR -> Observatii: butonul "Vezi poza" (citire controlata prin `poze-upload`)

Autor: Rocky (redari@), 22.12.2026. Cerere: coordonatoarea, dupa semnalarea din HR ("poza nu se vede"). Stare: **PR draft, fara migrari,
fara politici noi de Storage, functia edge NEREPUBLICATA (deploy-ul il face coordonatoarea cu "da"-ul ownerului).**

## Problema

Ecranul HR "Observatii" arata doar eticheta "are poza". Poza urcata din portal sta in bucket-ul privat `portal-observatii`, inchis clientilor
prin politica restrictiva a Storage-ului (intentionat, 20270307c), iar functia edge `poze-upload` avea doar urcare. Deci nu exista nicio cale
de a vedea poza.

## Ce s-a facut

| Fisier | Ce e |
|---|---|
| `supabase/functions/_shared/pozeUpload.mjs` | actiunea noua `vezi_observatie` (doar citire) |
| `supabase/functions/poze-upload/index.ts` | citirea randului ca utilizatorul + semnarea URL-ului de descarcare; fisa a-e completata |
| `src/hrObservatiiPoza.js` | ajutorul din browser: cere URL-ul, il verifica, descarca poza ca blob |
| `src/HrObservatiiPortal.jsx` | butonul "Vezi poza" + fereastra cu poza (mesaj clar la eroare, "Reincearca") |
| `src/pozeUpload.test.js`, `src/hrObservatiiPoza.test.js`, `src/HrObservatiiPortal.dom.test.jsx` | teste (edge pe roluri, ajutor, ecran in jsdom) |

Fluxul `vezi_observatie` (corp: EXACT `{ actiune, id }`, nicio cale / bucket de la client):
1. `fn_concediu_este_hr()` chemata CA UTILIZATORUL: trece doar `true` (owner sau `hr` editor / admin). Aceeasi functie e politica SELECT a
   tabelului `portal_observatii` (o singura definitie). Contul teren / cheia anon nu au EXECUTE (403), alt utilizator ERP primeste `false` (403).
2. Randul `portal_observatii` citit CA UTILIZATORUL (RLS): nevazut = inexistent = 404 generic.
3. `poza_path` din rand reverificata pe forma CHECK-ului tabelului (`observatii/<fisa randului>/<uuid>.jpg`); altfel 500, nimic semnat.
4. service_role semneaza un URL de DESCARCARE de 5 minute doar pe calea aceea; URL-ul intors e verificat (originea proiectului, calea de
   semnare pe `portal-observatii`, token) inainte sa plece la client.
5. Browserul verifica din nou forma URL-ului, descarca poza fara cookie-uri, o arata dintr-un URL local (eliberat la inchidere / demontare).

Nimic nu se scrie (niciun RPC service_role, nicio urcare / stergere). Comutatorul `POZE_UPLOAD_ACTIV` opreste si citirea (503).

## Cine mai vede poza (verificat, NEextins)

- **Angajatul (portal)**: lista lui (`fn_portal_observatie_lista`) intoarce doar `are_poza` (bifa 📷), nu calea. Nu vede poza dupa trimitere.
- **Seful de santier in copie**: primeste notificarea cu link spre `/hr?tab=observatii`, dar politica SELECT a tabelului il lasa sa vada
  observatia DOAR daca e si HR (owner / `hr` editor-admin). Un sef fara HR nu vede nici observatia, nici poza. Daca trebuie sa le vada,
  e decizie separata (alt predicat in BD = migrare).

## Regulile L01-L25

- L07 / L09 / L19: poarta e in BD (predicatul HR + RLS pe rand), apelata ca utilizatorul; calea vine din randul vazut, nu de la client.
- L08: identitatea = JWT-ul cererii (auth.uid() in BD); niciun parametru de utilizator.
- L13: forma caii ancorata `^...$`, test pozitiv + negativ (traversare, alta fisa, alt bucket, majuscule, extensie).
- L18: eroare != gol: refuz 403, inexistent 404, fara poza 404 distinct, fisier lipsa 404 distinct, retea / 5xx = "incearca din nou".
- L24: cererea de poza poarta un numar de generatie; fereastra inchisa / alta observatie = raspuns aruncat; URL-ul local eliberat.
- L25: asteptarile testelor din migrari (20270304a predicatul, 20270305a politica + CHECK, 20270307c politica Storage).
- L01-L06, L10-L12, L14-L17, L20-L23: n/a (citire, fara scrieri / migrari / AI / paginare noua).

## Inainte de publicare (coordonatoarea)

- Build + vitest (`src/pozeUpload.test.js`, `src/hrObservatiiPoza.test.js`, `src/HrObservatiiPortal.dom.test.jsx` cu `REDARI_JSDOM_DIR`,
  `src/concediiF1b.test.js`).
- Republicarea `poze-upload` (verify_jwt implicit, neschimbat), dupa merge, cu "da"-ul ownerului. Fara variabile noi.
- Proba live: HR -> Observatii -> "Test Poza" -> "Vezi poza" (contul de test cu drept HR); un cont fara HR trebuie sa primeasca refuz.
- `registru_automatizari` / `automatizari`: randul `poze-upload` primeste mentiunea actiunii de citire (fara secrete noi).
