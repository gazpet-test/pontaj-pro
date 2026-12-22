# ocr_local — pilot OCR local Ofertare (D3c)

Specificația: `docs/paw/PLAN_OCR_LOCAL_OFERTARE.md`. Adaptarea pipeline-ului Codex 0.1.0 (`Documents\Codex\2026-10-10\git\work\pipeline_ocr_local`)
de la un cititor (dots, prompt înghețat) la **două cititoare independente**: LightOnOCR-2-1B și MinerU2.5-Pro, ambele în vLLM pe loopback.
Din 22.12.2026 primul cititor este **LightOnOCR-3-1B** (comutator în config, revenire la LightOn-2 fără cod: secțiunea „LightOn-3” de la final).
Geometria (`geometry.py`), garda v3 (`guard*.py`) și regulile clientului (IP loopback literal, fără proxy / redirect / reîncercare, 180 s)
sunt cele din Codex; garda primește tokenizer-ul din `protocol.json` (cale + SHA-256).
Singura abatere de logică (14.10.2026, rularea r1, `guard_version` `empty-cells-v4-td-consecutive-rawrows`): în regula veche „linie lungă repetată”,
liniile de celule `<td>` se socotesc buclă doar de 4 ori **la rând**. Celelalte linii lungi rămân pe regula veche (de 4 ori oriunde), ca să
prindă și buclele cu spațiere variabilă pe care blocul de 200 de caractere nu le vede. Motiv: alarmă falsă pe un tabel corect (d772 p0255_b0).
Un rând de tabel întreg identic (cu conținut) de 4 ori la rând rămâne buclă; rândurile se caută pe textul brut, cu delimitatorii oriunde pe linie. Teste pe texte reale în `fixtures_garda/`. Pe tot corpusul Codex (5.964 de ieșiri) verdictul se schimbă doar la pagina d772.

**Garda v5 (15.10.2026, laborator OCR, `empty-cells-v5-td-consecutive-rawrows-pipelineimg`):** pe calea MinerU, vederea gărzii nu mai
conține payload-ul decupajelor de imagine puse de pipeline. `mineru_vl_utils` (`table_image_processor.replace_table_image_tokens`) maschează
imaginile din tabele cu un token și le pune înapoi ca `<img src="data:image/jpeg;base64,<payload>"/>` — zeci de KB cu ~65 de caractere
distincte, deci `unique_chars` suna fals. Scutirea e pe **proveniență înregistrată**: `read_mineru` înfășoară
`mineru_client.mask_and_encode_table_image` și notează, în firul citirii, fiecare data-URI pe care biblioteca îl codifică; garda
(`Guard(imagini)`) scoate din vedere doar acele payload-uri, în forma exactă `<img src="data:image/jpeg;base64,…"/>`, fiecare de cel mult
câte ori a fost codificat (un token de imagine repetat în buclă lasă copiile în plus vizibile). Orice altceva rămâne văzut: șir generat
cu antet de imagine (`QUJD…`, JPEG valid cu repetiții după EOI sau în COM), payload în `data-src` / `alt` / text simplu / `image/png`.
LightOn (în flux) nu are scutiri; dacă altă versiune a bibliotecii nu mai are funcția, nu se înregistrează nimic și garda e v4.
Textul brut rămâne neschimbat; `view_stats.pipeline_images_stripped` și `decupaje_pipeline` (în rezultat) arată câte s-au scos / codificat.

**Garda v6 (28.11.2026, buletinele NDT, `empty-cells-v6-td-consecutive-rawrows-pipelineimg-tablerows`):** anexele buletinelor PAUT / MT au
un rând pe sudură, aproape identic cu vecinii (`GAZPET TR1 S148 | Acc. Gazpet pipe book | - | … | Accepted | 29.10.2025`). Cu marcajul
HTML, între două chei (codul sudurii) sunt peste 200 de caractere identice, deci „blocul de 200 × 4” se repeta fără cheie, iar pe paginile
dense (55–56 de suduri) suna „caractere unice < 100 după 3000 de tokeni”: pe Tronsonul 1, 17 benzi de anexă tăiate erau tabele corecte.
Garda semantică (blocul de 200, caracterele unice) citește acum tabelele **rând cu rând, ca un registru** (`VedereTabele`, o singură
definiție pentru ambii cititori, incrementală în flux): fiecare rând ÎNCHIS și simplu (`<tr>` cu celule `<td>` / `<th>` despărțite doar de
spații, atribute doar `rowspan` / `colspan` / `text-align`; linie markdown `|…|` terminată) devine o linie `|c1|c2|` fără marcaj:
atributele rămân în celulă (`{colspan="2"}c`), o serie de `<td>` goale = un loc gol (ca în vederea v5), deci geometria rândului se vede;
o serie de celule identice (atribute + conținut, și goale) cu cele din același loc al rândului de deasupra (același tabel) se scrie
`"` + numărul lor („idem”, ex. `"103`), iar `|` `"` `{` `\` din conținut se escapează, ca linia să nu confunde rânduri diferite (r3).
**Garanția (r4):** blocul de 200 și caracterele unice opresc banda doar dacă sună pe AMBELE vederi, v5 și v6 (fiecare verdict rămâne
odată dat, ca în v5): vederea pe rânduri poate doar retrage o alarmă v5, niciodată adăuga una — orice rescriere a rândului (escapare,
„idem”) poate crea singură repetiții, iar review-urile r1–r3 au găsit de fiecare dată alt caz; conjuncția le închide pe toate.
În flux, un rând se fixează doar înaintea graniței sigure (ultima linie neterminată, ultimul `<tr>` neînchis), ca rezultatul să nu
depindă de felul în care sosesc pachetele (r2, după Jakarinos r1).
Cheia care variază rămâne în linie, deci blocul de 200 nu se mai repetă între rânduri diferite; rândurile repetate identic devin linii
`|"9|` identice și rămân buclă (4 la rând le prinde oricum regula veche a rândului identic). Rămân ca în v5: rândul deschis (în flux), rândurile fără conținut (`<tr></tr>`, doar celule goale,
`|  |  |`), cele cu alt marcaj / atribute / spații lungi (> 32), textul din afara tabelelor; regulile liniilor, a rândului identic de 4 ori
la rând și a celulelor goale nu se schimbă (vederea v5 / textul brut). Evenimentul gărzii poartă și `semantic_view_sha256` +
`view_stats.randuri_compacte` / `celule_ditto`. Limite: un tabel care doar numără (rânduri identice în afară de nr. crt.) nu mai e oprit de
gardă (îl opresc plafonul de tokeni și compararea celor doi cititori); un tabel foarte lung (~150+ rânduri într-o bandă) poate atinge
tot regula caracterelor unice. Banca (doar citire, 28.11, `--fata-de` v5): NDT T1 27 → 10 alarme (cele 10 = bucle reale: ștampile
repetate, `<tr></tr>`, „L. L. L.”, „0000”; din cele 17 dispărute, 16 sunt tabele de anexă, iar numărătoarea `image_N` din d2 p1_b2 e
prinsă cu ~500 de caractere mai târziu); pe toate citirile locale (~19.000: rularea r1 + celelalte, cu NDT și v11) dispar **71**
(70 + d772 p273 din r1, mai jos): **68** tabele corecte și 3 bucle reale prinse puțin mai târziu în flux (`image_N` +512, două ieșiri qwen din banca 14.10 +13 / +20
caractere, verificat prelungind bucla); nicio alarmă nouă.

Cele 10 alarme din r1 (licitația 102), revizuite pe text brut:

| bandă | cititor | regulă | verdict | v5 |
|---|---|---|---|---|
| d772 p342, p382, p384; d1247 p3 | MinerU | unique_chars | **fals**: imagine base64 inline | nu mai sună |
| d772 p273 | LightOn | unique_chars | fals: tabel numeric lung corect (60 de caractere distincte) | sună (nedeosebibil de o buclă); v6: nu mai sună |
| d772 p443 | MinerU | repeated200 | benign: grila graficului ca 80 de rânduri `\|  \|  \|` | sună (ca d1247 p964, buclă reală) |
| d1247 p1309 | MinerU | repeated200 | benign: chenarul F3 `=    =    =` | sună (ca d1247 p963, buclă reală) |
| d1247 p963, p964, p1623 | MinerU | repeated200 | **buclă reală** (`- - -`, `\| \| \|`, `1.03` în continuu) | sună |

Celelalte trei alarme false/benigne nu au o regulă care să le deosebească de buclele reale din același corpus, deci rămân (costul:
banda merge la om/arbitru). **Banca de probă:** `python -B -m ocr_local.banca_garda <iesire.jsonl> <radacina>... [--fata-de baza.jsonl]`
rulează garda ca la citire pe toate `raw*.txt` (LightOn / restul în flux la 128 de caractere; MinerU o dată pe text — rulările vechi nu au
înregistrarea, deci banca ia fiecare payload JPEG din forma exactă ca înregistrat o dată, aproximare; `--fara-scutire` = garda v4) și listează orice schimbare de motiv / detaliu / punct de oprire, plus fișierele noi / lipsă.
v4 → v5 pe r1 (8.104 benzi) + corpusul Codex (5.960): se schimbă exact cele 4 benzi cu base64, nimic altceva.

**Ce NU face pachetul:** nu pornește servere sau modele, nu cheamă cloud (arbitrajul — cascada Haiku 5.5 → Sonnet 5.5 din 17.10.2026, înainte Sonnet 5 — e în edge-ul `ofertare-ocr-arbitreaza`, D3b),
nu scrie în BD (scrierea e prin `ofertare-ocr-scrie`, D3b), nu promovează nimic.
Contractul cu BD (migrarea 20261029b, D3a): întâi manifestul planului (`fn_ofertare_ocr_plan`: benzile + `image_sha256` per pagină,
excluderile cu motiv), apoi fiecare citire cu `compare.segmente(raw)`; dezacordurile se încarcă din `dezacorduri.jsonl` cu `id` →
`item_id`, plus `document_id` / `pagina`. BD reface fiecare fragment `text` din `sursa` (segment + poziții, granițe de token) și
fiecare rând din `pozitie` (toate celulele), deci `compare.py` și BD trebuie să rămână la aceeași tokenizare (`NUM` / `TOKEN`).

## Pași

Interpretorul: `C:\Users\Gazpet-Ai\Documents\Codex\2026-10-10\git\work\env_mineru\Scripts\python.exe` (are Pillow, NumPy, PyMuPDF,
tokenizers, mineru_vl_utils 2.0.7). `PYTHONPATH=scripts` din rădăcina repo-ului.

| Pas | Comandă | Unde | Ce iese |
|---|---|---|---|
| 0 | `python -B -m ocr_local foaie-orientare <pdf> --output foaie.png --pagini 325-636` | CPU | miniaturi; omul scrie `orientari.json` `{"325": 0, …}` |
| 1 | `python -B -m ocr_local plan <pdf> --output <dir> --pagini 325-636 --orientari orientari.json` | CPU | `plan.json`, `pageNNNN/*.png` |
| 2 | `python -B -m ocr_local citeste <dir> --cititor lighton --rulare <id>` | GPU (serverul LightOn pornit de om, port 8017) | `<banda>/lighton/raw.txt + result.json` |
| 3 | `python -B -m ocr_local citeste <dir> --cititor mineru --rulare <id>` | GPU (serverul MinerU pornit de om, port 8018) | `<banda>/mineru/…` |
| 4 | `python -B -m ocr_local compara <dir>` | CPU | `comparatie.json`, `dezacorduri.jsonl` |
| 5 | arbitrajul (edge, D3b) → `decizii.jsonl` | cloud, plafon | o decizie pe dezacord |
| 6 | `python -B -m ocr_local reconciliaza <dir> --decizii decizii.jsonl` | CPU | `reconciliere/reconciliat.json`, `reconciliere/tripleti.jsonl` |

Comenzile `vllm serve` exacte (flagurile din benchmark) stau în `protocol.json` → `readers.*.vllm_serve`. Modelele se rulează pe rând.

## Legătura cu ERP — `client.py` (pasul de după D3b)

Singura cale a serverului AI spre ERP: cele 3 edge-uri D3b cu secretul `OCR_LOCAL_SECRET` (antet `x-ocr-local-secret`; din mediu sau
din `C:\Users\Gazpet-Ai\.secrete\ocr_local_secret.txt`, niciodată afișat). Fără service_role, fără acces direct la BD; BD refuză orice
abatere (stare, plan, imagine, proveniență). Rularea o cere un om din ERP (`fn_ofertare_ocr_cerere`, poarta pe cheltuială); clientul
doar o preia. Fiecare pas e o comandă separată, reluabilă (un pas încheiat se marchează în `<dir_rulare>/pasi.json`):

| Pas | Comandă (`python -B -m ocr_local erp …`) | Ce face |
|---|---|---|
| 1 | `preia --work C:/Users/Public/paw-data/ocr_rulari` | ia prima rulare `ceruta` → `preluata`; creează `r<id>/rulare.json` (documente + pagini înghețate) |
| 2 | `descarca <dir>` | `ofertare-pdf-link` → PDF-ul fiecărui document (URL acceptat DOAR pe bucketul `ofertare` al proiectului, fără redirect / proxy) |
| 3 | `foaie <dir>` | foile de contact `orientare/<doc>_pNNNN-NNNN.png` + șablonul `orientare/<doc>.DE_COMPLETAT.json` (valori `null`) |
| — | **om** | completează 0 / 90 / 180 / 270 și salvează `orientare/<doc>.json` (o pagină lipsă = `orientare_nerezolvata`, exclusă) |
| 4 | `plan <dir>` | planul CPU per document + manifestul în BD (o singură dată; reluarea compară amprenta) |
| — | **om** | pornește serverul vLLM al cititorului (`protocol.json` → `vllm_serve`), în fereastra GPU |
| 5 | `citeste <dir> --cititor lighton`, apoi `mineru` | `read.run_reader` pe toate documentele (GPU, `gpu.lock`), fără ERP |
| 6 | `incarca-citiri <dir>` | fiecare bandă × cititor (+ rândurile `exclus`) → `preluata → citita` |
| 7 | `compara <dir>` | `compare.compare` per document → dezacordurile în BD + marcajul (număr + amprentă) |
| 8 | `arbitreaza <dir>` | **PLĂTIT**: `ofertare-ocr-arbitreaza` pe fiecare dezacord (rezervarea + plafonul în BD); `structura_tabele` → `needs_human` fără AI → `arbitrata` |
| 9 | `reconciliaza <dir>` | `reconcile.reconcile` per document → textul reconciliat (`reconciliat` / `needs_human`) → `finalizata` |
| — | `oprire <dir> --motiv …` · `abandon --rezervare N` · `stare <dir>` | oprește rularea · abandonează o rezervare rămasă deschisă (după 15 min) · starea din BD (doar citire) + pașii locali |

- **Reîncercare per item** (pașii 6, 7, 9; laborator 15.10.2026): DOAR scrierile append-only `pagina` / `dezacord` (aceeași cerere → `deja`
  cu același id în BD; alt conținut → refuz 23505) se reiau pe același item după timeout / conexiune căzută / HTTP 429·502·503·504·546,
  cu pauze 5 s, 15 s, 45 s; apoi eroarea se ridică și pasul rămâne reluabil, ca înainte. Refuzurile (4xx, inclusiv cu corpul pierdut la citire),
  500, erorile TLS și tranzițiile de stare NU se reiau. Observat pe r1 (102), necorelat cerere cu cerere: 12 opriri ale `incarca-citiri` pe
  timeout de citire 60 s; în jurnalele edge din aceeași fereastră toate răspunsurile sunt 200, p99 < 1,5 s, cu ~6 cereri de 34–50 s.
  Cauza exactă (edge lent, rețea, gateway) nu e dovedită; reluarea per item acoperă toate trei. Rezultatul pasului raportează `reincercari`.

- **Egress din Supabase Storage** (cerere Răzvan 14.10, după Huedin — o eroare redescărca în buclă, ~600× plafonul), `erp descarca`
  sub lacătul rulării ȘI al registrului comun al documentelor (`<work>/_pdf_registru`): fiecare PDF se descarcă O SINGURĂ DATĂ PE
  RULARE; copia rulării (`pdf/<doc>.pdf`, SHA-256 + ETag în meta) e singura sursă pentru orice reluare — nicio redescărcare, nicio
  revalidare (versiunea e înghețată la prima descărcare completă a rulării; o copie înghețată lipsă sau coruptă BLOCHEAZĂ reluarea, nu se descarcă altă versiune; o rulare nouă, cerută de om din ERP, descarcă din nou).
  Registrul comun numără ÎNCERCĂRILE EȘUATE pe document, în toate rulările: cel mult 2, la ≥ 60 s una de alta; încercarea se notează
  ÎNAINTEA apelului, iar una rămasă fără rezultat (cădere) contează ca eșuată — doar dacă rularea ei n-a persistat succesul (meta); pauza se măsoară de la ultimul eșec. Plafon de egress pe rulare `OCR_EGRESS_MAX_MB`
  (implicit 2048 MB), REZERVAT pe disc înaintea cererii (coborât la `Content-Length` la antete, reconciliat la octeții reali la succes
  sau la un eșec în proces cu octeți știuți; un eșec ÎN TIMPUL corpului (timeout, conexiune) sau o cădere a procesului lasă rezervarea socotită) — depășire = rularea `oprita`. Un transfer trunchiat
  (lungime != `Content-Length`, PDF fără `%PDF-` / `%%EOF`) nu devine copia rulării; un fișier complet rămas fără meta se adoptă doar
  dacă e transferul în curs al ACELEIAȘI rulări. Jurnal: `<dir_rulare>/egress.json`, heartbeat, `erp stare`.
- **Reluare după cădere** (review r1, decizia B Răzvan): un pas unic (preia, planul, marcajul comparației, o tranziție) poate intra în
  BD și clientul să cadă înainte de marcajul local. La reluare clientul NU interpretează refuzul: citește starea din BD (op
  `stare_rulare` / `rulari_active`, doar citire, migrarea `20261029e`) — planul e confirmat doar dacă amprenta lui canonică din BD
  (`plan_sha`, aceeași formulă în SQL și Python) e a noastră, comparația doar cu același număr + amprentă, tranziția doar dacă rularea e
  deja în starea cerută; o preluare întreruptă (`preia_in_curs.json`, cu instantaneul rulărilor active de dinainte) se recuperează doar
  ca rulare NOUĂ față de instantaneu (`preluata`, fără plan, fără director local; mai multe = decide omul). Intenții locale înaintea
  pașilor unici, fișiere de control scrise atomic + fsync (pe Windows: garanție la căderea procesului).
- **Lacăt exclusiv** pe directorul rulării (`lacat.json`, O_EXCL) pentru toți pașii care scriu (și pe directorul de lucru pentru `preia`): două comenzi `erp` simultane pe aceeași rulare nu se suprapun (un lacăt rămas de la un proces mort se șterge manual). Excepție: `erp oprire` merge FĂRĂ lacăt, și cât rulează arbitrajul: scrie `oprire_ceruta.json` (verificat înaintea fiecărui apel plătit) și cere `oprita` în BD. **Jurnalul apelurilor plătite** `apeluri.jsonl` (per document, append-only + fsync; fiecare încercare cu identificator unic `a`): `start` ÎNAINTEA fiecărui POST, `gata`
  (`decizie` / `refuz` / `pierdut`) după. Un `start` fără `gata` = rezultat NECUNOSCUT (cădere oricând după POST, transport, 409
  decontat, 500, 502): pe acel item nu se mai cere NICIODATĂ un arbitraj Claude, la reluare merge la `needs_human` fără AI (după
  `abandon`, dacă rezervarea e deschisă). Refuzul dinaintea plății (`refuz` = poartă, plafon, stare, amprentă, în zbor) închide apelul și
  oprește pasul (item-ul se poate arbitra la reluare). `409 arbitrat` (decizie în BD pierdută local) → `pierdute.jsonl` = `needs_human` la
  reconciliere. `rezervare_id` apare în mesajul de eroare. O ultimă linie neterminată dintr-un jurnal (scriere întreruptă) se mută în `<jurnal>.coada-<timp>` și se taie (fail-closed: `start`-ul rămâne necunoscut); o linie invalidă în interior = refuz.
- **Oprire automată** (spec §8): gardă / citire incompletă / bandă lipsă (cititor oprit, inclusiv documentele neîncepute după oprire) pe
  > 20% din pagini (la `incarca-citiri`; un cititor încă neterminat = refuz, fără scriere); `needs_human` > 15% din arbitrajele Claude,
  după minim 20, cu necunoscutele + pierdutele Claude socotite PERMANENT `needs_human` (și după conversia la om) — verificat după
  reluare, înaintea FIECĂRUI apel plătit și înainte de `arbitrata` → `oprita` cu motiv.
- Decizia arbitrului se scrie local imediat (`decizii.jsonl`, fsync), înaintea următorului apel.
- **Teste**: `test_client.py` (55, CPU, edge simulat cu verificările BD relevante + căderi simulate) + cap-coadă pe funcțiile SQL REALE în harness
  (`supabase/tests/ofertare_ocr_local_client_e2e.py`, rularea R8 din `scripts/test_ofertare_ocr_local.sh`, fără apel plătit).
  `plan.py` importă PIL doar în funcțiile care randează, ca `load_plan` / `compare` / `reconcile` / `client` să ruleze și fără PIL.

## Reluarea după oprirea automată pe pragul §8 (20261030d, decizia A Razvan 15.10.2026)

`oprita` e stare finală pentru client și edge. O rulare oprită AUTOMAT pe pragul de needs_human (motivul exact
„needs_human pe N din M arbitraje Claude (> P%, spec §8)”) se poate relua, de cel mult 3 ori, doar așa:
1. **omul**, cu „da”-ul lui Razvan, în psql (rolul postgres; funcția nu are EXECUTE pentru nimeni altcineva, nici pentru edge):
   `SELECT public.fn_ofertare_ocr_reia(<rulare_id>, '<motiv, 10..300 caractere>');` — refuză dacă oprirea n-a fost cea automată,
   dacă sunt rezervări deschise, plafonul e consumat, compararea nu e încheiată sau există altă rulare activă pe licitație;
   scrie jurnalul `ofertare_ocr_reluari` (cine, când, de ce, costul și arbitrajele în acel moment), pune rularea în `citita` și lasă
   urma `reluata #k (reluare_id N): <motivul opririi>` în `oprit_motiv` (singura dovadă pe care o acceptă clientul);
2. pe server: `python -B -m ocr_local erp reluata <rulare_dir>` — confirmă din BD o reluare NOUĂ (urma cu un reluare_id nepreluat), mută marcajul local `oprita` în
   `opriri_anterioare` (istoric) și fixează baza ferestrei: pragul §8 devine „prag pe epocă de reluare” — numără doar arbitrajele
   de după reluare (semnalul vechi rămâne în istoric și în jurnal; necunoscutele vechi merg tot la om, fără apel); recuperează și
   căderea dintre oprirea din BD și marcajul local;
3. apoi pașii obișnuiți (`erp arbitreaza … [--max-apeluri N]`). O oprire cerută de om (`erp oprire`) NU se reia pe această cale.

## Comparatorul — varianta A (decizie Razvan 15.10.2026)

După 5 runde Jakarinos NO-GO pe normalizări „fără context” (Š/Ș, Ø/∅, chenar, spații, separator), comparatorul rămâne **literal**
(cum era în D3c) cu două excepții fără pierdere sau strict delimitate:
- **Regula A** (`compare.regula_a`): un rând de tabel e acord automat doar dacă e identic literal (`cell_key`, celulă cu celulă de la
  început) după ce se scot celulele goale de la **coada** rândului; rândurile acceptate apar în sumar (`acord_regula_a`). Orice altă
  diferență (spații în celulă, separator zecimal, celulă goală în interior / la început, coloană mutată) rămâne dezacord.
- **Imagini base64** (`compare.B64_IMG`): payload-ul din `src="data:image/…;base64,…"` al marcajului `⟦img …⟧` (atributele dinainte
  complete, între ghilimele) devine **un token = SHA-256 al payload-ului**. Egalitatea rămâne literală (payload diferit ⇒ token diferit);
  dispar doar miile de tokeni base64 din alinierea difflib. Textul citit, `sursa` și reconcilierea nu se schimbă; granițele tokenului
  sunt granițe și în tokenizarea literală din BD (`fn_ofertare_ocr_granita`) — de aceea payload-urile care încep cu cifră rămân literale.
  NB: `citire_*` (textul trimis la arbitru) rămâne literal, deci un dezacord cu imagine poartă tot payload-ul.

Măsurat pe r1 (`masoara --fata-de` baza din main): **12.994 → 12.669** dezacorduri (−325 `rand_tabel`), cu cantitate 6.454 → 6.142;
textul neschimbat (0 eliminări, 0 cifre/semne pierdute). Cele 4 benzi cu base64 rămân `banda_intreaga` până la o recitire cu garda v5.

## Reguli

- **Selecția paginilor** (spec §1): doar paginile cerute (`--pagini` = `pagini_necitite`); un strat de text nativ (≥ 200 caractere) e doar
  semnal (`text_nativ_prezent`) — pagina trece oricum prin ambele cititoare (poate fi un OCR ascuns, greșit); planșe / formulare (`grid_form`, `drawing`) și pagini neclasificate → excluse; **orientarea nu se ghicește**: fără
  confirmare (`--clockwise` sau `--orientari`) pagina rămâne `orientare_nerezolvata`.
- **Greutățile**: la `citeste`, SHA-256 al `model.safetensors` se compară cu `protocol.json`; diferit → refuz (LightOn-2 `cbe12d08…`, LightOn-3 `32879861…`,
  MinerU `f2650d91…`, calea existentă din folderul Codex — fără copie).
- **GPU**: `C:/Users/Public/paw-data/gpu.lock` creat exclusiv la începutul citirii (cu `run_id`), șters la final doar dacă e tot al rulării.
  Lock-ul altcuiva → refuz. **E3 are prioritate** (19.11.2026): înainte de fiecare bandă, o cerere E3 activă (`gpu.cerere`, vezi
  „GPU la cerere” mai jos) oprește citirea cu starea `cedat_e3` și eliberează lacătul; `citeste` din nou reia de la banda următoare.
- **Reluare**: banda cu `result.json` se sare; banda începută și neterminată (`request_started.json` fără rezultat) oprește rularea
  (`interrupted_needs_review`) — nu se reîncearcă automat. Termenul, o eroare de transport sau un rezultat neconfirmat opresc cititorul
  (`stopped_no_retry`, `gpu.lock` păstrat). **O bandă oprită de gardă oprește DOAR banda** (decizie Răzvan 14.10.2026): după ce
  `/metrics` din vLLM arată 0 cereri în lucru și 0 în așteptare (`backend_idle_confirmed`), banda rămâne incompletă (`benzi_garda` în
  `read_<cititor>.json`; în BD stare `incomplet` cu `signal` + `guard_event`) și citirea continuă. Fără confirmarea vLLM liber → oprire ca
  înainte. La comparare banda devine dezacord `banda_intreaga`, care la arbitraj merge la om (`needs_human`), **fără Claude**; pragul de
  pagini incomplete (> 20%) rămâne.
- **Comparare** (spec §2): cuvinte cu ș/ş, ț/ţ unificate DOAR la comparare; cifrele literal (separatorul zecimal niciodată normalizat);
  tabele rând cu rând (aliniere ordonată), rolurile cod / UM / cantitate din antet sau euristic. Celulele unite (LightOn: celule goale,
  MinerU: colspan) nu sunt dezacord DOAR dacă rândul n-are nicio cifră și conținutul nevid e identic; altfel merge la arbitru.
  Citire incompletă / gardă pe oricare cititor → toată banda merge la arbitru (`banda_intreaga`).
- **Reconciliere**: baza = citirea LightOn; deciziile se validează strict (schema spec §3); dezacord fără decizie validă = `needs_human`
  (fail-closed); o pagină cu `needs_human` nu are text propus. Benzile se cos doar pe 1–3 rânduri întregi identice (≥ 8 tokeni) — altfel pagina = `needs_human`.
  Fiecare dezacord → rând în `tripleti.jsonl` (LightOn / MinerU / ales + motiv + model + versiune prompt).

## După review-ul r1 (Copilot NO-GO, Jakarinos NO-GO, 14.10)

- Tokeni cu semn / exponent / procent și operatori (`-5` ≠ `5`, `5%` ≠ `5`, `10**2` ≠ `102`); `**` scos doar ca pereche de bold; cheile de
  rând literale (`AB-12C` ≠ `AB12-C`); fragmentele pentru arbitru = subșirul exact din citire (`10-20`, nu tokeni lipiți).
- Fiecare dezacord are `item_sha256` (plan, bandă, imagine, citiri, poziții, celule); decizia trebuie să-l poarte identic, cu model și
  versiune de prompt din `protocol.json` → `arbitru` (lista de prompturi e GOALĂ până la D3b ⇒ azi orice decizie = `needs_human`).
- Reconcilierea reface comparația din citiri și refuză dacă `raw.txt` / `result.json` / `dezacorduri.jsonl` nu mai corespund; nu rescrie o
  reconciliere existentă; celulele se iau ca vectori; un rând nou doar în interiorul aceluiași tabel (altfel `needs_human`); marcajul de
  cantitate al arbitrului se adaugă; cusătura benzilor acceptată doar pe ≥ 8 tokeni și 1–3 rânduri întregi, altfel pagina = `needs_human`.
- Citirea: rezultat vechi refolosit doar dacă e compatibil (cititor, protocol, greutăți, imagine, raw); `gpu.lock` cu jeton unic de
  achiziție, PĂSTRAT la termen depășit (backend neconfirmat idle); atestare `/v1/models` (nume servit + rădăcina greutăților); MinerU
  fără proxy și fără jurnalul de cereri al bibliotecii; căile din `plan.json` validate.

## După review-ul r2 (Copilot NO-GO fără P0, 14.10)

- Semnele și comparatorii sunt tokeni și când stau separat (`± 0,5`, `- 5`, `≤ 50`, `> 100`); colspan scutit doar pe rânduri fără cifre.
- `item_sha256` peste TOT obiectul dezacordului (id, ancore, marcaje, protocolul și greutățile cititorilor); reconcilierea cere egalitate
  canonică completă cu comparația refăcută și refuză ID-uri duplicate; `compara` acceptă doar rezultate ale protocolului și greutăților curente.
- Cusătura pe rânduri întregi (nu pe tokeni); `raw.txt` scris ca octeți exacți (hash stabil pe Windows); `reconciliat.json` + `tripleti.jsonl`
  publicate împreună din fișiere temporare; `__pycache__` scos din git — rulați cu `python -B`.

## După review-ul Jakarinos r2 (14.10)

- `**` scos doar ca bold nelipit de cifre/litere (`10**2 + 3**2` rămâne); `.5` ≠ `5`; se șterg doar etichete HTML reale
  (`x < 5 si y > 3` rămâne text).
- Granițele tabelelor: dacă rândurile potrivite leagă un tabel de mai multe tabele ale celuilalt cititor → dezacord `structura_tabele`
  (doar `ales_lighton` e acceptat automat, altfel `needs_human`); un rând găsit doar de MinerU se inserează automat DOAR între doi vecini
  consecutivi din același tabel la ambii cititori (la început / sfârșit de tabel = om).
- `|` din celule escapat la ieșire; orice rezultat incomplet (termen, eroare de transport, gardă) păstrează `gpu.lock`.
- Cu regulile r2–r3, proba pe benchmark marchează 20 de dezacorduri ca posibilă cantitate (rânduri cu cifre și celule unite), dintre
  care unul singur e o diferență reală de valoare (`0,056` / `0.056`) — preț acceptat pentru fail-closed (merg la audit).

## După review-ul Copilot r3 (14.10)

- Politica inversă la tokeni: orice caracter nespațiu care nu e număr sau literă e token (`5 %`, `‰`, `_`, `(5)`, `€` rămân dezacorduri);
  `<sup>` / `<sub>` devin `^x` / `_x` (nu dispar: `m<sup>2</sup>` ≠ `m2`); niciun rând de tabel cu alt număr de celule sau alte
  poziții nu mai e scutit (parserul nu păstrează `colspan`, deci echivalența nu se poate dovedi).
- Reconcilierea publică `reconciliere/` (ambele artefacte) printr-un singur rename; pachetul nu scrie `__pycache__` (`python -B`).

## După review-ul Jakarinos r3 (14.10)

- Etichete HTML șterse doar dintr-o listă închisă, cu atribute bine formate (`x<y si z>3` rămâne text); `\|` în markdown = bară
  în celulă, nu separator.
- Tabelul e un marcaj `⟦tabel⟧` în fluxul de text: text mutat de o parte pe alta a unui tabel = dezacord (`contine_tabel`), aplicat
  doar ca `ales_lighton`, altfel `needs_human`.
- `e_cantitate`: orice dezacord pe pagini `quantity_table`; în text, cifră în fragment sau număr vecin; în tabele, orice celulă cu cifre
  care diferă (inclusiv mutată de coloană fără antet).
- `gpu.lock` marcat „de păstrat” din momentul cererii până la scrierea rezultatului complet (o eroare la scriere nu-l mai eliberează).
- În proba de mai jos toate benzile sunt rulate ca `quantity_table` (și cele de text), deci contorul `e_cantitate` din probă (76/84)
  e supraestimat față de o rulare reală.

## După review-urile r4 (Copilot și Jakarinos, 14.10, fără P0)

- Tabel la un cititor, text la celălalt → dezacord explicit `structura_tabele` (și când textul aplatizat e identic); cu `ales_lighton`
  se păstrează structura LightOn.
- `#` scos doar la titlu markdown real (`# Titlu`); `#12`, `##ABC` rămân. Exponent / indice grupate: `^{...}` / `_{...}`.
- Geometria celulelor: `colspan=N` → celulă + N−1 celule goale (aceeași grilă ca LightOn); `rowspan` → marcaj vizibil comparat;
  `<caption>` devine segment de text înaintea tabelului (tronsonul se compară). Etichete HTML doar cu atribute între ghilimele.
- `e_cantitate` = orice dezacord pe pagini `quantity_table`, inclusiv rândurile de tabel și cazul structură diferită.
- Inserare după un tabel final → `needs_human` (fără excepție).

## După review-ul Copilot r5 (14.10, fără P0)

- Tabel vs text: decizia de structură domină — `ales_lighton` pe structură cere `ales_lighton` peste tot în bandă (rezultat =
  citirea LightOn neschimbată), orice altă combinație = `needs_human`.
- `colspan` / `rowspan`: doar întreg valid 1–50 se interpretează; orice altă valoare rămâne marcaj vizibil `⟦colspan_invalid=…⟧`.
- `<img>` nu mai dispare: `alt` / `title` devin marcajul comparat `⟦img alt=…⟧`.
- (Jakarinos r5) Tabel cu etichete neînchise → tot conținutul intră ca text marcat `⟦tabel_neparsat⟧` (comparat), nu se pierde;
  text barat (`<s>`, `<del>`, `<strike>`, `~~…~~`) → marcaj `⟦barat: …⟧`, nu text activ; `rowspan="0"` / `colspan` > 50 = marcaj invalid.
- (Copilot r6) Bucăți de tabel HTML neconsumate (`<table>` fără `</table>`, `</table>` orfan) → text marcat `⟦tabel_neparsat⟧`.
- (Jakarinos r6, P2) Text în tabel în afara rândurilor / celulelor → `⟦tabel_neparsat⟧`; `<img>` păstrează textual toate atributele
  (inclusiv `>` în valori, valori neghilimelate, `src`); bararea prin CSS (`line-through`) → `⟦barat: …⟧`.
- (Copilot r7) Dominanța structurii se aplică ORICĂRUI `structura_tabele` (și granițelor tabel↔tabel): toate deciziile benzii
  `ales_lighton` → citirea LightOn neschimbată, altfel `needs_human`.
- (Jakarinos r7, P2) Bararea CSS și pe `<p>` / `<div>` / `<td>`; slash-ul final al unei valori neghilimelate din `<img>` se păstrează.
- **Recuperare:** dacă reconcilierea pică la mijloc rămâne `reconciliere.tmp/` și orice reluare e refuzată (intenționat). Omul
  verifică ce e în el, îl șterge manual și rulează din nou `reconciliaza`.

## Probă pe benchmark-ul 14.10 (CPU, citirile reale redate din disc)

38 de benzi (30 benzi de text din 10 pagini + 8 pagini de tabel, 5.767 tokeni, 179 rânduri de tabel): **84 de dezacorduri** (~2,2 pe bandă),
dintre care **1 pe cantitate** — `0,056` (LightOn) vs `0.056` (MinerU), marcat și `anomalie_separator`. Restul: diacritice (`protecție` /
`protectie`, `Ștefănești` / `Štefănești`), `m³` / `m3`, `Ø` / `∅`, LaTeX la MinerU (`\( 100m^{2} \)`). Volum estimat pentru arbitraj pe 102
(~1.447 pagini): de ordinul a câteva sute de decupaje, în plafonul de 15 $ din spec §8.

## Teste

Banca exclude din esantion si masuratori zonele cu ancore lipsa/neunice in B sau ordine ancora sus → text → ancora jos incalcata in oricare cititor; le numara separat ca `ambigue_ancora`.

`python -B -m unittest ocr_local.test_ocr_local ocr_local.test_client -v` — 89 + 55 teste CPU (clientul ERP: vezi mai sus), fără endpoint (geometrie, gardă, plan, citire cu cititori falși:
redirect, reluare, oprire, lock, SHA greutăți, atestare server; comparare; reconciliere; regresii pe cazurile din review-ul r1; regresie pe
a_098 din benchmark, sărit dacă lipsește).

## Limite cunoscute

- Atributele HTML de pe alte elemente decât `<img>` (în afară de `colspan` / `rowspan` și `line-through`) nu se compară
  (`data-*`, `aria-label`, `title` pe celule). Cititorii pilotului nu le produc (LightOn: tabele HTML tip pandas, MinerU: json2md); la generalizare pe HTML
  arbitrar trebuie tratate (Copilot r6, P2 neblocant pentru pilot).
- Decupajul trimis arbitrului = banda (text) sau pagina întreagă (tabel), nu bbox-ul rândului; contextul (rândul precedent, nr. crt.) ajută
  la localizare.
- `m³` vs `m3`, `Ø` vs `∅` ajung la arbitru (nu normalizăm nimic pe UM / cantități) — ieftin, dar zgomot.
- Cusătura benzilor e euristică (suprapunere de tokeni); lipsa avertismentului nu dovedește completitudinea.
- Clasificatorul de pixeli dă candidați; un tabel dens poate ieși `grid_form` (exclus) — se vede în `plan.json` → `summary.routes`.
# E9 / E3 — worker separat (B3, design r3)

Codul E3 este în `e3_*.py`; nu modifică fluxul Ofertare sau `protocol.json`.
Intrarea din CLI delegă numai subcomanda nouă `e3`. Serviciul folosește exclusiv
edge-ul `izo-e3-ocr-local` și contractele B2; nu accesează SQL sau tabelele ERP.
Nu există scripturi noi PowerShell / CMD / shell.

Cu `PYTHONPATH` setat la directorul absolut `scripts`, intrările sunt:

```text
python -B -m ocr_local e3 serveste --config C:/ProgramData/Gazpet/e3_ocr/config.json
python -B -m ocr_local e3 stare
python -B -m ocr_local e3 opreste
```

Alternativ: `python -B -m ocr_local.e3_serviciu ...`. `--root` permite un director
local diferit pentru stare / work; toate cele trei comenzi trebuie să primească
același root. `opreste` solicită oprirea, iar `stare` citește ultimul heartbeat local
(verificați și ora lui, nu este o interogare a procesului). Task Scheduler trebuie
să aibă „Do not start a new instance”, restart la cădere și fără limită de durată.
Action = calea absolută a `python.exe` din mediul Windows cu dependențele OCR;
Arguments = `-B -m ocr_local e3 serveste --config ...`; Start in = directorul
`scripts`. Se rulează sub contul care are acces la distribuția WSL și la GPU.
Nu se pune secretul în configurație, variabilele task-ului sau argumente.

Secretul este citit numai din
`C:/Users/Gazpet-Ai/.secrete/izo_ocr_local_secret.txt`, 64 hex, antet
`x-izo-ocr-local-secret`. Nici `OCR_LOCAL_SECRET`, nici variabilele de mediu nu
sunt fallback. Descărcarea Storage nu primește acest antet, nu urmează redirecturi
și este limitată la bucket-ul E3 de pe aceeași origine. Excepțiile transportului
nu includ URL-ul semnat, corpul OCR sau secretul. Jurnalul reține numai id, cod,
stare și durate; tokenul exclusiv nu este persistat local.

Dependențe: `e3_requirements.txt` fixează inclusiv OpenCV headless. Pe Windows,
`tzdata` este necesar pentru `ZoneInfo('Europe/Bucharest')`; lipsa lui oprește
serviciul înainte de accesarea GPU. Interpretoarele WSL pentru vLLM rămân cele din
laborator. Modelul se verifică folosind numele, rădăcina și SHA-ul din protocol.

Configurația locală, fără secrete, are forma de mai jos. Fracțiile **sunt doar
exemplu de configurație, nu măsurători sau o recomandare validată**:

```json
{
  "distributie": "Ubuntu",
  "python_control": "/usr/bin/python3",
  "vram_baza_mb": 500,
  "modele": {
    "lighton": {"python": "/cale/env_lighton/bin/python", "gpu_memory_utilization": 0.30},
    "mineru": {"python": "/cale/env_mineru/bin/python", "gpu_memory_utilization": 0.40}
  }
}
```

Operatorul măsoară baza VRAM și memoria simultană înainte de pornire; serviciul
refuză să folosească implicit cele două fracții 0.85 ale laboratorului. Suma
fracțiilor din config trebuie să fie ≤ 0.85. Această livrare nu dovedește că ambele
modele încap sau ating ținta de 30 s. Dacă nu încap, varianta MinerU pornit la
cerere necesită măsurare și ajustare înainte de B4; nu este selectată prin ghicire.

Heartbeat-ul rulează separat, la 15 s, inclusiv în timpul hash-urilor / pornirii.
Preluarea se încearcă la 1 s numai în `disponibil`. Un `preia` eșuat (rețea, edge
indisponibil, refuz) nu se mai reia la 1 s: pauza crește min(2^k, 300) s, cu
jitter de cel mult 10% sub plafon, și revine la 1 s la primul `preia` reușit. În
`jurnal.jsonl` intră doar schimbarea treptei / a cauzei (`pauza`) și revenirea
(`reluat`), nu o linie pe încercare. Reconcilierea este la pornire,
la 60 s și la schimbarea ferestrei 06–22, Europe/Bucharest. `servicii.json`
conține PID WSL, ora pornirii și SHA; adoptarea cere și `/health` / `/v1/models`.
Un lock E3 mort sau anterior boot-ului poate fi reluat; un lock viu sau al
laboratorului nu se modifică (reluare după 5 minute). Lacătul OS `instanta.lock`
exclude două servicii E3 simultane. La 22:00 / restart la 22:05 se opresc modelele,
se verifică absența proceselor și VRAM < bază + 1024 MB, apoi se eliberează GPU.
Un refuz / control WSL neconfirmat păstrează lacătul și starea `eroare`.
O reconciliere căzută se reia după min(60 * 2^k, 3600) s (nu la fiecare secundă, cum
se întâmpla la pornire și la schimbarea zi / noapte), cu o linie în jurnal doar la
schimbarea treptei, cu cauza reală (ex. `vllm_control`), și `intretinere_reluata` la revenire.

## GPU la cerere (decizia Răzvan 19.11.2026, `gpu_mod`)

Config: `"gpu_mod": "la_cerere"` (implicit) sau `"zi"` (comportamentul de mai sus,
modele pornite 06–22 — revenirea fără reinstalare); `"inactiv_minute"`: 1..120,
implicit 10. Orice altă valoare oprește serviciul la pornire (`config_gpu`).

În modul `la_cerere` (`e3_gpu.GpuLaCerere`, pasul îl face doar firul de întreținere):
- **rece**: coada goală = fără modele și fără `gpu.lock`; nici un apel WSL. Ziua,
  edge-ul vede `disponibil` (admiterea rămâne deschisă: lucrarea trezește modelele).
- **lucrare nouă**: `preia` → încălzirea pornește imediat, în paralel cu descărcarea
  și randarea PDF-ului. Lacăt liber → E3 îl ia și pornește modelele (`incalzire`).
  Lacăt ținut de altcineva → E3 scrie `gpu.cerere` (protocolul din `gpu_cedare.py`)
  și celălalt proces cedează după pagina curentă; lacătul altuia nu se atinge.
  Memorie ocupată fără lacăt (ex. un model Ollama) → vLLM nu se pornește peste ea.
- **cald**: modelele gata; jurnalul notează `incarcat` cu durata încărcării (secunde).
  O lucrare e **admisă** la citire (`asteapta(bilet)` = True) și ține modelele până la
  `gata(bilet)`. După `inactiv_minute` fără lucrări: faza trece în **descarcare**
  (indisponibilă citirii) în ACELAȘI pas cu decizia, sub același lacăt de fir ca
  admiterea (r2, Jakarinos #1147 P1-1: înainte faza rămânea `cald` cât dura oprirea și
  o lucrare sosită atunci era admisă pe modele care se opreau). Apoi oprire, dovada
  opririi (fără procese, VRAM sub nivelul de dinainte + 1 GB), `servicii.json` golit,
  lacăt eliberat (`descarcat`). Lucrarea sosită în `descarcare` așteaptă reîncărcarea.
- **dovada VRAM** (r2, P1-2): obligația de a citi memoria stă pe disc, în
  `servicii.json` (modele pornite sau marcajul `vram_neconfirmat`, scris ÎNAINTE de
  oprire); se șterge doar odată cu eliberarea lacătului. O reîncercare în care procesele
  au dispărut deja, sau o repornire după cădere, citește din nou memoria; fișier stricat
  = obligație. Fără urme E3 (lipsă / `{}`), memoria altcuiva nu ține lacătul.
- **termenul**: dacă modelele nu sunt gata cu `REZERVA_CITIRE_S` (45 s) înainte de
  `termen_local` (BD: 90 s de la upload), lucrarea (deja admisă de edge) merge pe
  fallback-ul Haiku din `izo-e3-ocr-local` cu `model_indisponibil` („Serverul local nu
  e pregătit”), FĂRĂ invalidare: încălzirea continuă pentru lucrarea următoare. Dacă
  lacătul altuia n-a fost cedat, E3 anunță `ocupat` 5 minute: cererile noi sunt
  refuzate la admitere și UI-ul citește direct cu Sonnet (`aviz_e3`), fără așteptare.
- **gardă / intern / model / termen în citire**: modelele se descarcă (repornirea =
  încărcarea curată la lucrarea următoare). `invalidate()` trece faza în `descarcare`
  imediat (nicio admitere nouă pe modelele invalidate); oprirea începe după `gata`.
  Citirea în sine e neschimbată.
- **eșecuri** (pornire care pică, modele care nu devin gata în 300 s, descărcare
  neconfirmată, WSL căzut): fereastră `eroare` min(60 * 2^k, 3600) s, cel mult ~24 de
  încercări pe zi, o linie `gpu_pauza` pe treaptă; după o pornire picată lacătul se
  eliberează imediat (dacă oprirea se dovedește), nu după pauză.
- **noaptea**: modelele (dacă sunt calde) se descarcă la 22:00 — fără admiteri noi din
  prima secundă, oprirea după citirea deja admisă (are termen); noaptea E3 nu mai ia
  lacătul deloc (înainte îl lua și elibera la fiecare minut pentru verificare).
- **pornirea serviciului**: modele E3 rămase după o cădere / lacăt E3 vechi →
  oprite, lacăt eliberat. Lacătul laboratorului nu se atinge.

### Protocolul `gpu.cerere` (pentru ORICE proces care folosește GPU-ul)
Fișierele stau lângă `gpu.lock` (`protocol.json` → `gpu_lock`). `gpu.cerere` îl scrie
doar E3, cât așteaptă lacătul, reîmprospătat la ≤ 10 s; e valabil 60 s de la ultima
reîmprospătare (E3 căzut = nu blochează pe nimeni). Regula pentru ceilalți:
1. înainte de fiecare pagină / bandă / document: `gpu_cedare.cerere_activa(cale_lock)`;
2. True → nu începi pagina următoare; eliberezi memoria plăcii (oprești serverul /
   descarci modelul; Ollama: `keep_alive: 0`), ștergi `gpu.lock` (doar al tău), ieși
   sau aștepți;
3. reiei când `cerere_activa` e False ȘI `gpu.lock` e liber.
`read.run_reader` (citirea Ofertare, `lock=True`) face pasul 1–2 între benzi: ieșire
cu starea `cedat_e3`, lacăt eliberat; `erp citeste` din nou reia de la banda
următoare (cele gata se sar). Serverul vLLM al laboratorului îl oprește cine l-a
pornit; dacă rămâne pe aceleași căi de model, E3 îl oprește la preluare (ca până acum
pentru orice `vllm serve` neadoptat de pe căile lui). Citirile E3 (`lock=False`) nu
verifică cererea.

### Coada de citire (24.11.2026, `coada.py`)
Sesiunile nu mai pornesc modele: `python -B -m ocr_local coada adauga <plan_dir>... --cine <eticheta>`
(apoi `coada stare` / `coada anuleaza <id>`). Un singur proces (`coada lucreaza`, Task Scheduler) ține
`gpu.lock` cu deținătorul `ocr_coada` (`GpuLock(detinator=...)`) doar cât un model e pornit, citește cu
`read.run_reader(lock=False, cedare=...)` (cererea E3 + oprirea cozii, între benzi) și eliberează lacătul
prin `Coordinator.descarca` (memoria confirmată). Instanța unică (`ocr_coada.instanta.lock`) și obligația
memoriei (`ocr_coada.modele.json`) stau lângă `gpu.lock`, oricare ar fi `--root`. Destinațiile scrierilor
(arborele planului, rădăcina cozii) se verifică fără reparse / legături fizice înaintea fiecărei citiri; o cerere
cu structură invalidă se izolează ca `eroare` (originalul în `cereri\invalide\`). Comenzi, stări, instalare și revenire:
`docs/ocrlab/COADA_CITIRE.md`. Teste: `python -B -m pytest scripts/ocr_local/tests/coada -q -p no:cacheprovider`.
**Arbitrajul Claude în coadă (09.12.2026, `arbitraj.py`, OPRIT implicit):** după `compara`, doar dezacordurile cu cifre /
cantități merg la Sonnet (contractul edge-ului `ofertare-ocr-arbitreaza`, promptul citit din `prompt.ts`), cu plafon pe cerere /
zi în `ocr_coada\arbitraj_cost.jsonl`, prag 15 %, reluare idempotentă pe `item_sha256`, un singur apel pe item (fără
reîncercare: rezultatul ambiguu = `necunoscut`, la om); rezultatul: `text_final.txt` + `rezolvare.json` în plan (publicate atomic,
aceeași generație; ce nu e doar cosmetic rămâne la om, iar textul e atunci provizoriu). Pornire: `coada lucreaza --arbitraj <fișier>` + `ANTHROPIC_API_KEY` în mediu (`COADA_CITIRE.md`).

### Drumul ERP implicit pentru scanate (21.12.2026, `erp_local.py`, Faza 2)
Documentele SCANATE din Ofertare nu mai pleacă la Claude plătit: workerul NAS creează în BD o cerere de citire locală
(migrarea 20270310a), iar pe serverul AI `python -B -m ocr_local erp-local --bucla` (sarcină programată, proces unic: mutex de OS
pe `ocr_erp\erp_local.lock`) le ia prin edge-ul `ofertare-ocrl` (secretul `OCR_LOCAL_SECRET`, ca pilotul):
`preia` → PDF (URL semnat, sha256 = cel din cerere) → planul cu **orientarea automată** (`orientare_auto.py`; pagina nedecisă rămâne
`orientare_nerezolvata`) → cererea în coadă (`cine = erp-ocrl`; coada NU o arbitrează) → arbitrajul Claude pe diferențe cu banii în BD
(`BancaERP`: rezervare pe plafonul licitației ÎNAINTEA fiecărui apel, decontare după; refuz de buget = oprire curată; prag pe fereastră:
> 85 % la om din ultimele 40, după 20) → plasa pe documentele critice (pagini necitite transcrise de Claude, sub același plafon, cu notă
vizibilă „un singur cititor”) → `text_scrie` (text cu „⟦PAGINA n⟧” + proveniența `ocr_local_neverificat`, atomic) sau `esec`.
Semn de viață la fiecare fază și la 15 min (termenul cererii = 2 h). Rezultat ambiguu = reluat cu aceeași cheie / același text.
Starea locală: `ocr_erp\e<cerere>_<sha12>\stare.json`; jurnalul `ocr_erp\jurnal.jsonl` (doar id-uri, stări, numere, costuri).
Design, bani, prag, instalare: `docs/ofertare/OCR_LOCAL_IMPLICIT.md`. Teste: `python -B -m unittest ocr_local.test_erp_local`
(cu `PYTHONPATH=scripts`; edge / coadă / Claude falși, arbitrajul real).

Ambele cititoare primesc cadrul întreg, în paralel. Adaptorul apelează
`read.run_reader(..., lock=False)` în procese separate, cu garda v5 și termen
absolut; terminarea procesului oprește și firul intern MinerU. La gardă, la
`model_indisponibil`, la `intern` și la termenul depășit în timpul citirii,
modelele sunt invalidate pentru reconciliere înaintea unei alte preluări (nu și
la rețea, PDF, noapte / oprire sau termenul trecut înainte / după citire).
Rotația este în sens orar; după găsirea antetului de LightOn, MinerU recitește
aceeași imagine. Nu se păstrează sau refolosește o citire incompletă.

PDF-ul este clasificat cu PyMuPDF într-un proces cu timeout 3 s: `mono`, `multi`,
`invalid`, `neverificabil` (documentul a oprit copilul), `termen` (n-a terminat la
timp), `mediu` (copilul / biblioteca / limita de memorie nu pornesc). Criptarea
inclusiv cu parolă goală, repararea structurii, trunchierea și lipsa antetului sunt
refuzate. Numărul de pagini vine din bibliotecă. La validare și la randare:
`multi` → `multipagina`, `invalid` → `pdf_invalid`, `neverificabil` → `pdf_corupt`,
`termen` → `timeout`, `mediu` / necunoscut → `intern` (`verificare_indisponibila`
există numai la `cere`).

Coduri `rezultat` (E9, aceeași listă ca `ERORI_LOCALE` din edge, test de
paritate). Pe lângă cele de conținut (`structura_incerta`, `tabel_negasit`,
`garda`, `prea_multe_dezacorduri`, `limita_randuri`), PDF (`pdf_invalid`,
`multipagina`), cele de mai sus și:
- `retea`: transport căzut sau 5xx spre edge / Storage; descărcarea separă rețeaua de `pdf_invalid` (sha, mărime, 4xx);
- `model_indisponibil`: cititorul raportează eroare de transport spre modelul local (conexiune refuzată, HTTP, flux rupt,
  inclusiv `ServerError` / `HttpResponseError` din clientul MinerU, ridicate și la construcția lui); un defect local
  prins de cititor (ex. `KeyError` în gardă, `RequestError`) rămâne `intern`;
- `timeout`: termenul local (înainte / după citire) sau al cititorului;
- `oprit`: fereastra de noapte sau oprirea cerută;
- `intern`: numai defecte reale (inclusiv refuzuri 4xx neașteptate ale edge-ului).

Livrarea `rezultat` se face O SINGURĂ dată: după o livrare reușită edge-ul
răspunde 409 `token_invalid` (nu „deja primit”), deci o reîncercare n-ar putea
deosebi livrarea reușită de tokenul expirat. O livrare eșuată rămâne în jurnal
(`nelivrat`, cu `retea` / `refuzat` / `intern`). Workerul cu aceste coduri se
instalează DUPĂ deploy-ul edge-ului care le acceptă.
Randarea este la 150 dpi, plafon 25 MP. La perspectivă nesigură se păstrează
originalul. Corecția cere dovada de luminanță / gradient a foii și transformă
toate colțurile cadrului, cu plafon 25 MP; nu decupează tabelul.

Workerul validează ambii cititori înainte de comparare, cu regulile R3-2. Avizul
are lungime în metri și `cantitate=null`; o coloană BUC / PCS / QTY îl exclude.
La curbe, cantitatea trebuie să fie exact 1, iar codul începe cu seria. Originea
celulelor decide propagarea pachetului și greutatea numai pe primul rând. Un
pachet repetat cu origini distincte este ambiguu și se refuză. Un singur rând
lipsă, duplicat sau structural diferit refuză documentul complet. Numerele din
payload rămân text, inclusiv „1,343” și „12.50”; conversia Python este numai
pentru comparație. După arbitraj se revalidează schema brută și structura.

Arbitrajul nu se reîncearcă și pornește numai strict înainte de termen_local −
40 s. Răspunsul trebuie să acopere exact celulele cerute. Orice răspuns invalid,
incomplet, refuzat sau pierdut lasă câmpurile nestructurale `null`, cu avertisment.
Totalurile avizului se arbitrează prin `rand=0`, `total_m` / `total_kg`, singura
adresare permisă de B2, apoi se sincronizează cu `totaluri_tiparite`.

Work-ul se șterge în `finally`, inclusiv dacă edge-ul refuză tokenul. La restart
se șterg directoarele UUID rămase (nu se reia tokenul); orar, cele mai vechi de
1 h, exceptând cererea activă. Nu se urmează symlink-uri / junction-uri.
Expirarea și refuzul autoritativ al tokenului vechi rămân responsabilitatea B1/B2.

Teste complet offline, din rădăcina repo-ului, cu `PYTHONPATH=scripts`:

```text
python -B -m pytest scripts/ocr_local/tests/e3 -q -p no:cacheprovider
python -B -m unittest discover -s scripts/ocr_local/tests/e3 -p "test_e3_*.py" -v
```

Suita folosește `unittest.TestCase`, deci este descoperită și de pytest; temporarele
sunt sub `.e3-test-work` din worktree. Apelurile modelelor și edge-ului sunt fake.
Node 24 execută funcțiile reale TS și prefill-ul JS pentru paritate și verifică
kg, mm și conversia 12.50 m → 12500 mm. Exporturile reale E9 sunt păstrate ca
fixture-uri; tabelul așteptat este transcris explicit în `asteptat_tabele.json`,
iar cele două payload-uri brute sunt salvate separat. Adjudecarea umană pe poze
rămâne acceptarea, nu un rezultat pe care testul îl poate certifica singur.
Testele OpenCV / fus orar se omit explicit dacă dependențele lipsesc.

### LightOn-3 în locul lui LightOn-2 (decizia owner-ului 22.12.2026, după bancul PR #1489)

- **Un singur loc**: `protocol.json` → `variante_lighton` (`lighton2` = protocolul `lighton-mineru-v2`, neschimbat; `lighton3` =
  `lighton3-mineru-v3`: LightOnOCR-3-1B, revizia `23d544085c886bbdace647bcfab91203299417e2`, apache-2.0, greutățile
  `C:/Users/Public/paw-data/models/LightOnOCR-3-1B/model.safetensors`, SHA-256 `32879861d5cdc3b2…68b358dbb` = SHA-ul FIȘIERULUI,
  identic cu ETag-ul de pe Hugging Face; `7a1c577a…` din banc e amprenta setului, nu a fișierului). MinerU neschimbat.
- **Comutatorul** (fără cod): cheia `"cititor_lighton"` în `C:/Users/Gazpet-Ai/e3_ocr/config.json` (config-ul dat cozii de
  `scripts/server/ocr_coada_lansator.py` și lui E3). Lipsă = `lighton3`. Altă valoare, JSON stricat sau fișier ilizibil = refuz la orice
  pas (`read.protocol`); `--config`-ul cozii / E3 cu altă variantă decât comutatorul = `config_cititor`. Planul notează varianta
  (`versions.cititor_lighton`), fiecare `result.json` poartă protocolul și SHA-ul greutăților.
- **Memoria plăcii (16 GB)**: coada pornește modelele PE RÂND (`coada.ia_placa`: LightOn, oprit cu dovadă, apoi MinerU), E3 le ține
  ÎMPREUNĂ (`Coordinator.reconcile`); ambele cu fracțiile din config (0,3 + 0,4; `WslModels` refuză suma > 0,85 și fiecare în afara
  0,05–0,8), deci 0,3 trebuie să încapă și alături de MinerU. LightOn-3 are exact arhitectura lui LightOn-2 (Qwen3 28 de
  straturi, 8 capete KV × 128, Pixtral 24 de straturi, 1,006 mld. parametri, 2,01 GB bf16), deci KV-ul pentru `--max-model-len 16384` cu
  `--max-num-seqs 1` (~1,8 GB) și greutățile încap în aceeași fracție 0,3 ca azi. Cei ~15,9 GB din banc vin din `0.85` (vLLM rezervă
  toată fracția pentru KV), nu din nevoia modelului. Nu se schimbă nimic în config pentru memorie.
- **Comutarea** (în ambele sensuri) se face cu coada GOALĂ și oprită (procedura); codul nu o impune, dar o face sigură dacă e încălcată (Jakarinos #1497 r1-r3):
  - procesele lungi (`coada lucreaza`, `e3 serveste`) își FIXEAZĂ varianta la pornire (`read.fixeaza_varianta`; copilul de citire E3
    o primește explicit): config-ul schimbat cât rulează are efect abia la repornire, nu la jumătatea unui lot;
  - la FIECARE lot (`Lucrator.preia_lot`: scanarea planurilor ÎNAINTEA lacătului tranziției, apoi `Coada.preia_lot(admite=...)` admite
    sub lacăt doar cererile scanate curat și nescrise de atunci — aceeași `versiune`; un rezultat stricat nu oprește coada), o cerere activă cu citiri ale
    altui protocol (`protocoale_straine`) e AMÂNATĂ: nu intră în lot și nu se atinge (nimic citit / comparat / marcat), deci niciun
    document ajunge „eșuat” din cauza comutării; cererile compatibile merg mai departe. Semnal: jurnal `comutare_amanata` (cererile și
    protocoalele, la fiecare schimbare a listei), starea procesului `comutare_amanata` când nu e altceva de făcut. Ieșirea: revii la
    varianta veche până se termină cererile amânate, apoi comuți. **Limită (ERP)**: o cerere ERP amânată mai mult de 36 h e lăsată de
    `erp-local` („coada nu a terminat”), iar preluările următoare o lasă imediat (limita veche de 5 preluări din 20270310a) → peste
    36 h cererea cere intervenție manuală; de aceea comutarea se face cu coada goală, iar amânarea e doar plasa;
  - o bandă citită cu cealaltă variantă tot nu se refolosește și nu se suprascrie (`interrupted_needs_review`), compararea refuză
    citirile altui protocol; un vLLM rămas din cealaltă variantă e recunoscut (`radacini_servite`) și oprit cu dovadă la pornire.
- **Căile vechi** (`client.py` = pilotul D3b, comanda `reconcile`) verifică citirile cu protocolul ACTIV: după comutare refuză
  rezultatele citite cu cealaltă variantă (fail-closed, nimic scris); pentru ele se pune temporar varianta veche. Arbitrajul și
  textul din `erp-local` nu revalidează citirile (folosesc ce a produs coada), deci cererile deja `gata` se termină normal.
- **Proveniența în ERP**: `erp_local.cititori_folositi` → `rezumat.cititori` al cererii (`{"lighton": {"varianta": "lighton3", …}}`,
  din SHA-ul benzilor, nu din comutator). Producătorul textului rămâne `ocr-local-lighton-mineru…`: e singura gramatică acceptată de
  `fn_ofertare_ocrl_text_scrie` (20270310a) și de `src/ofertareProvenienta.js` (test de paritate în `test_cititor_lighton.py`).
- **Proba de calitate** (fără ERP, fără AI plătit): `python -B -m ocr_local.proba_cititor pregateste <plan_vechi> <plan_nou>` →
  `python -B -m ocr_local coada adauga <plan_nou> --cine erp-proba-lighton3` (prefixul `erp-` = coada nu arbitrează) → după `gata`,
  `python -B -m ocr_local.proba_cititor compara <plan_vechi> <plan_nou> --iesire <raport.md>`.
- **Revenirea la LightOn-2**: `coada opreste` (+ `ocr-erp\OPRIT` pentru pasul erp-local; `e3 opreste` dacă E3 rulează) → așteaptă
  `coada stare` fără cereri active și modelele oprite → în config `"cititor_lighton": "lighton2"` → pornire normală (Task Scheduler;
  E3 repornit, dacă era pornit). Textele deja scrise rămân, cu
  `rezumat.cititori` = `lighton3`. Teste: `python -B -m unittest ocr_local.test_cititor_lighton -v`.

---

