# Buletine NDT: citirea AI a anexelor lungi pe felii de pagini (07.12.2026)

## Problema
Un buletin PA-UT cu anexa de 6 pagini pline (~330 de rânduri, cu coloanele de indicații completate) pica la „Citește cu AI” cu
`raspuns_ai_incomplet`, de fiecare dată la același cost: răspunsul modelului se tăia la limita de ieșire (`MAX_TOKENS_NDT` = 16.000).
Limita nu se poate ridica: ~75 s pentru 16.000 de tokeni, iar bugetul unei cereri a funcției e 135 s.

## Ce face (edge `izo-ndt-citeste`, fără migrare, fără schimbare de ecran)
- PDF-ul de **cel mult 3 pagini** se citește ca până acum: un singur apel, același prompt, aceeași rezervă.
- Peste 3 pagini, PDF-ul se taie în **felii de pagini consecutive** (`felii.ts`): 2 pagini pe felie; peste 12 pagini felia crește ca
  să rămână **cel mult 6 felii**. Paginile se copiază cu pdf-lib (aceeași funcție ca la împărțirea dosarelor, `pdfPagini.ts`).
- Fiecare felie are numărarea ei gratuită (toate înaintea oricărui apel plătit) și un apel propriu, cu aceeași limită de ieșire;
  apelurile rulează **în paralel**, sub același termen global. Nu se reîncearcă nimic automat.
- **PDF cu restricții de editare** (criptat cu parola de deschidere goală, cum trimit unele laboratoare): pdf-lib nu poate copia
  paginile, deci fiecare apel primește **PDF-ul întreg** și transcrie DOAR paginile feliei lui (numerotarea din PDF). Granița o decide
  modelul; o suprapunere sau un gol la graniță apare în seria nr. crt. (rând repetat / nr. crt. lipsă = parțial). Intrarea fiecărui apel
  e tot documentul, deci limita de intrare a feliei e cea a citirii întregi (100.000) și rezerva pe măsură. Ca memoria funcției să nu
  se umple (un corp pe apel paralel), modul acesta se folosește doar dacă memoria estimată — PDF + base64 (o dată) + corpul și copia
  lui pe fiecare apel = mărimea × (1 + 4/3 × (1 + 2 × felii)) — rămâne ≤ 64 MiB (4 felii → PDF ≤ ~4,9 MB; 6 felii → ≤ ~3,5 MB).
  Codul nu atinge conținutul PDF-ului în acest mod (doar numărul de pagini, din arborele paginilor, care nu e criptat).
- PDF-ul pe care pdf-lib nu-l poate deschide deloc (deteriorat), sau un PDF cu restricții prea mare, se citește întreg, ca până acum.

## Lipirea și completitudinea (L11 / L12)
- Rândurile = concatenarea feliilor, în ordinea paginilor.
- Pe felii, fiecare rând poartă **nr. crt. tipărit** (cheie internă, scoasă înainte de salvare: forma salvată e aceeași ca înainte).
  Seria lipită trebuie să fie exact 1, 2, … N. Gol, repetare, început ≠ 1 sau rând fără număr = citire **parțială** + mențiune în
  „valori incerte”, cu rândul din tabel și paginile feliei. Lipsa numerelor nu înseamnă „complet”.
- Totalul tipărit: doar un total scris explicit în document (niciodată calculat din rândurile citite). Seria continuă dovedește doar că
  nu lipsește nimic ÎNTRE rânduri; capătul tabelului îl dovedește numai un total tipărit egal cu ultimul nr. crt. Fără total = parțial +
  mențiunea „Sfârșitul tabelului nu e dovedit”; total diferit = parțial + mențiune. „Complet” = serie 1…N + total tipărit N + nicio
  pagină necitită + niciun conflict la lipire (antet / total). O valoare incertă raportată de model (o cifră nesigură) NU face
  citirea parțială: rămâne semnalată separat pe ecran („valori incerte”, avertisment) — „parțial” înseamnă rânduri / pagini lipsă.
- O pagină raportată necitită face citirea parțială, chiar dacă felia a spus altfel.
- **Citirea întreagă** (≤ 3 pagini, sau PDF-ul care nu se poate tăia) primește aceleași reguli de bază (review r2): pagini necitite,
  total tipărit lipsă sau total ≠ numărul rândurilor citite = parțial + mențiune, oricare ar fi steagul modelului.
- Antetul (firmă, metodă, număr, dată, tronson): o valoare se păstrează doar dacă feliile care o tipăresc o dau identic; altfel
  rămâne goală + mențiune (omul alege).
- Paginile necitite raportate de o felie se trec în numerotarea buletinului întreg.
- Rezultatul lipit trece din nou prin validarea formei salvate (aceeași ca la citirea întreagă).
- „Parțial” pe ecran e un avertisment (nu blochează confirmarea): omul verifică pe PDF.

## Cost (plafonul existent `izo_ndt_citire`, aceeași poartă și aceeași cerere de citire)
- O singură rezervare atomică înaintea apelurilor: **n × costul maxim al unei felii** (intrare ≤ 40.000 de tokeni + 2.000 marjă,
  ieșire 16.000), rotunjită în sus la cent. Exemplu 7 pagini = 4 felii: Sonnet 0,98 USD, Opus 2,44 USD.
  Plafonul explicit al unei citiri (6 felii): Sonnet 1,47 USD, Opus 3,66 USD. PDF cu restricții (intrarea feliei ≤ 100.000):
  felia Sonnet 0,364 / Opus 0,91 USD → 4 felii 1,46 / 3,64 USD, 6 felii 2,19 / 5,46 USD (rezervă; costul real e mai mic).
- Decontarea, o singură dată: suma costurilor reale ale tuturor feliilor; dacă **oricare** apel n-are consum cunoscut (termen, rețea,
  HTTP ≠ 2xx, usage lipsă) costul e necunoscut și rezerva rămâne consumată întreagă.
- O felie peste 40.000 de tokeni la numărare = refuz înaintea oricărui apel plătit (rezerva eliberată cu 0).
- Costul real al unei citiri pe felii copiate e aproape cel al unei citiri întregi (paginile se împart, nu se repetă); în plus doar
  instrucțiunile, o dată pe felie. La PDF-ul cu restricții, intrarea se plătește o dată pe felie (de ex. 7 pagini ≈ 15.000 de tokeni ×
  4 felii ≈ 0,12 USD în plus pe Sonnet).

## Erori (aceleași coduri ca înainte; pe felii, răspunsul are în plus `felie: "pag. a–b"`)
`raspuns_ai_incomplet` (o felie tăiată), `raspuns_ai_invalid` (o felie sau lipirea nu trec validarea), `termen_depasit`,
`apel_ai_esuat`, `pdf_prea_multi_tokeni`, `numarare_indisponibila`, `pdf_neacceptat`. Răspunsul de succes are în plus
`felii: [[a, b], …]` și `felii_mod: "copiate" | "intreg"` (diagnostic; ecranul nu depinde de ele).

## Ce nu schimbă
Poarta (owner / MP / responsabil CTC, cu JWT-ul apelantului), cererea de citire cu cheie (idempotența, `sud_citiri`), limita de 5
citiri pe buletin, salvarea, ecranul și forma citirii salvate. Fără migrare.

## Teste
`deno test -A --node-modules-dir=none supabase/functions/izo-ndt-citeste/` — `felii_test.ts` (planul feliilor, copierea paginilor,
seria, lipirea) și `handler_test.ts` (scenarii complete cu un PDF inventat de 7 pagini / 330 de rânduri: modelul fals citește doar
paginile primite; rând sărit, dublat, fără număr, antet diferit, felie tăiată, apel picat, numărare peste limită, PDF de 3 pagini,
PDF cu restricții cu suprapunere la graniță).

## Publicare
Doar deploy-ul funcției `izo-ndt-citeste` (fără migrare, fără secrete noi). După deploy: o citire pe un buletin de test lung
(peste 3 pagini) și una pe unul scurt.
