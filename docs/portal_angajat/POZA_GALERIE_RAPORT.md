# Portal / Observații: poza din cameră SAU din galerie (21.12.2026)

Bug găsit la proba T1: în `/m` → „Portalul meu” → „Observații”, câmpul „Poză (opțional)” avea un singur
`<input type="file" accept="image/*" capture="environment">`. Pe Android atributul `capture` deschide DOAR camera, deci o poză
deja făcută nu se putea alege din galerie.

## Ce s-a schimbat (doar ecran)

- `src/portal/PortalObservatii.jsx`: în locul câmpului unic, două butoane mari, unul lângă altul:
  - „📷 Fă poza” → intrare ascunsă `accept="image/*" capture="environment"` (aria-label `Poza observației`, ca înainte);
  - „🖼️ Din galerie” → intrare ascunsă `accept="image/*"` FĂRĂ `capture` (aria-label nou `Poza observației din galerie`).
  - Ambele intrări cheamă același handler (`alege` → `urcaPoza(file)` → `comprima` → `incarcaPoza`), deci aceeași cale, aceeași cheie
    la reluare și aceleași mesaje. Stările de azi rămân: „Se urcă poza…”, eroare + „Reîncearcă”, „📷 Poză atașată” + „Scoate poza”.
  - Butoanele și intrările se opresc la fel (`pozaOprita` = observație pornită / trimitere în curs / poză în urcare); cu poza atașată
    nu se mai afișează niciuna (ca înainte).
- Fluxul de urcare (`src/lib/pozeIncarcare.js`, funcția edge `poze-upload`, RPC-urile) NU s-a schimbat.

## Teste

- NOU `src/portal/PortalObservatiiPoza.dom.test.jsx` (jsdom, ajutorul pozelor înlocuit cu funcții-spion):
  două intrări (una cu `capture="environment"`, una fără, ambele `image/*`); fiecare buton deschide intrarea lui; alegerea din
  cameră și din galerie cheamă `comprima` + `incarcaPoza` O SINGURĂ dată, cu exact fișierul ales, și trimite id-ul pozei ca `p_poza`;
  „Scoate poza” readuce cele două butoane active, iar o alegere nouă (din cealaltă sursă) urcă cu o cheie nouă; în urcare, la
  trimitere (busy) și cu observația pornită (blocat) AMBELE surse sunt oprite și un eveniment forțat nu pornește a doua urcare;
  imaginea care nu poate fi citită dă mesajul existent, fără urcare, și se poate alege alta.
- NOU `src/lib/pozeIncarcareComprima.test.js` (Node, Image / canvas / URL înlocuite): orice imagine pe care browserul o decodează
  (`image/heic`, `heif`, `png`, `webp`, `jpeg`) iese JPEG 0,8 cu latura mare ≤ 1600 px și URL-ul temporar eliberat; imaginea
  nedecodabilă = „Imaginea nu poate fi citita. Alege JPEG.” (fără canvas, URL eliberat); `toBlob` null = „Comprimarea a esuat.”;
  fișier fără tip de imagine = „Alege o imagine.”, necitit.
- Existente, neschimbate și verzi: `src/pozeUpload.dom.test.jsx` (folosește aria-label `Poza observației`, care a rămas pe intrarea
  camerei), `src/portal/PortalFormulare.dom.test.jsx` (nu atinge câmpul pozei).
- Mutanți pe ecran (toți PRINȘI de testul nou): codul vechi (6/7 pică), galeria cu `capture`, galeria oprită doar la „blocat”,
  butonul galeriei care deschide camera.
- `npx vite build` verde; suita completă vitest: vezi secțiunea Rezultate.

## iPhone (HEIC) - din cod

- Fără `capture`, iOS oferă „Bibliotecă foto / Fă o poză / Alege fișier”. Pentru `accept="image/*"` iOS Safari dă de regulă poza ca
  JPEG; chiar dacă vine HEIC, Safari îl decodează, iar `comprima()` îl redesenează pe canvas și produce JPEG (testat mai sus).
- Unde browserul NU decodează formatul (ex. HEIC pe Chrome Android), `comprima()` aruncă mesajul existent, ecranul îl afișează,
  nimic nu se urcă și se poate alege altă poză (testat). Butonul „Reîncearcă” rămâne afișat ca azi și repetă aceeași eroare - nu
  strică nimic; nu l-am schimbat (fluxul rămâne neatins).
- Un fișier fără tip declarat (`type` gol, rar, din unele aplicații de fișiere) primește „Alege o imagine.” - comportament existent.

## Caz separat: Probe teren („Poza dovada”) - NESCHIMBAT, decizie pentru Răzvan

`src/ProbeTerenMobil.jsx` are tot `capture="environment"`. Ce verifică serverul despre poza unei citiri, din cod:
- calea trebuie să fie a probei (`teren/<proba>/<fișier>`), canonică, iar obiectul să existe în bucket (`probe_teren_poza`);
- o cale = o singură dovadă (aceeași poză nu poate fi legată de două citiri);
- pe calea portalului (funcția edge): fișierul trebuie urcat în cel mult 10 minute de la cerere, cu mărimea declarată și forma JPEG;
- ora citirii e ora serverului.
- NU verifică nimic despre momentul în care a fost făcută fotografia: `comprima()` redesenează imaginea, deci datele EXIF (ora
  fotografiei) nu ajung la server. Singura piedică pentru o poză veche din galerie e azi chiar `capture` (pe Android).

Variante: **A** - rămâne doar camera la Probe (dovada se face pe loc); **B** - ambele butoane și la Probe (mai comod, dar se poate
atașa o poză veche a manometrului). Recomandare: **A**.

## Reguli L01-L25

- L04 / L05: aceeași funcție `urcaPoza` pentru ambele surse → aceeași cheie la reluare, rezultatul necunoscut nu schimbă cheia
  (fluxul existent, neatins); testul verifică un singur apel per alegere și cheie nouă doar pentru o poză nouă.
- L18: eroarea de decodare rămâne mesaj vizibil (nu dispare tacit), testat.
- L20: testate și căile legitime (camera, galeria, scoaterea pozei, a doua alegere) și cele oprite (urcare, busy, blocat).
- L24: neschimbat (gărzile `viuRef` / `pozaLacat` din `urcaPoza`); testul verifică garda la o a doua alegere în timpul urcării.
- L25: valorile așteptate vin din cerința brief-ului (atribute, texte, nr. de apeluri), nu din cod; evenimentul `change` e cel real
  al intrării; mutanții arată că testul pică pe codul vechi.
- L01-L03, L06-L17, L19, L21-L23: n/a (fără SQL, RPC, edge, AI, paginare, numere / timp).

## Rezultate / ce nu s-a putut rula

- Suitele atinse (4 fișiere, cu jsdom): 43 / 43 verzi.
- `npx vite build`: verde.
- Suita completă vitest (cu jsdom, Windows): 12.871 teste verzi, 9 sărite; 532 fișiere verzi, 1 picat:
  `scripts/noduri_cuplare_import_sql.test.js` - „Invalid or unexpected token” la importul unui script cu shebang pe checkout CRLF
  (problemă cunoscută doar pe Windows, trece pe CI; fișier neatins de acest PR).
- Neverificat: telefoane reale (Android / iPhone) - butoanele deschid selectorul sistemului, ce jsdom nu poate arăta; decodarea HEIC
  reală depinde de browser (testul simulează decodarea). De verificat la proba următoare în portal: „Din galerie” pe Android.
- Jakarinos runda 1 (pe codul și testele de mai sus): **GO**, fără P0 / P1 / P2. A notat ca limite de acoperire exact cele două
  de mai sus (HEIC pe dispozitiv real, realegerea aceluiași fișier în browser - resetarea `value` există în cod) și a confirmat
  afirmațiile despre verificările serverului la Probe (nu certifică momentul fotografierii, nu deduplică după conținut).
- Fără migrări, fără funcții edge, fără drepturi, fără date reale. Merge: nu l-am făcut (rămâne la sesiunea coordonatoare).
