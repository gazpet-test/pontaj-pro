# Ofertare — OCR local ca drum IMPLICIT pentru documentele scanate (Faza 2)

Deciziile owner-ului din 21.12.2026 pe raportul Fazei 1: **Q1 = C** (Claude verifică TOATE diferențele dintre cele două citiri
locale, cu rezervare de buget înaintea fiecărui apel și plafon pe licitație aprobat de om înainte de pornire), **Q2 = C** (rotația
paginilor detectată automat, refolosind ce exista), **Q3 = A cu plasă** (fișa de date și clarificările scanate se citesc local; ce nu
se înțelege trece la Claude), **Q4 = A** (butonul vechi „Pornește OCR local” se ascunde, codul rămâne), **Q5 = DA** (pasul de pe server
folosește secretul pilotului, doar citit).

Stare: cod pe branch-ul `ofertare/ocr-local-implicit-f2`, PR draft. **Migrarea 20270310a NEAPLICATĂ, edge-ul `ofertare-ocrl`
NEPUBLICAT, sarcina de pe server NEINSTALATĂ** — le face coordonatoarea, cu „da”-ul owner-ului, în ordinea din §7.

## 1. Fluxul

```
ERP (ecran)          „Procesează” / „Pe server” → fn_ofertare_ocrl_porneste(licitație, plafon)  [om: owner / responsabil]
                     = plafonul verificării Claude pe licitație (0–50 USD, afișat și aprobat) + coada NAS pornită, atomic
Worker NAS           PDF cu text → pdftotext (gratuit, ca azi);  PDF SCANAT → fn_ofertare_ocrl_cere (cererea de citire locală;
                     încercarea gărzii documentului se închide „predat”; documentul „în lucru”) — NU mai pleacă la edge-ul plătit
Server AI            ocr_local erp-local (sarcină programată) → edge ofertare-ocrl (secretul OCR local) →
  preia (token, 2 h) → pdf (URL semnat 300 s, sha256 verificat) → plan + orientare automată → coada locală (LightOn + MinerU,
  comparare) → arbitraj Claude pe diferențe (bani în BD) → plasa pe documentele critice → text_scrie / esec
ERP (BD)             text_extras cu ⟦PAGINA n⟧ (prin garda documentului) + proveniența „OCR local neverificat”, atomic;
                     status procesat / partial (pagini_necitite); cerințele merg singure; cantitățile cer confirmarea omului
```

- **Identitatea** (L08): ecranul = `auth.uid()`; workerul și serverul = `service_role` în spatele porților lor (secretul
  workerului NAS, respectiv `OCR_LOCAL_SECRET` verificat în BD). `cerut_de` / `aprobat_de` se citesc din BD, nu vin ca parametru.
- **Tokenul cererii** (L03): orice scriere a serverului (pdf, semn de viață, rezervare, text, eșec) e CAS pe tokenul preluării; o
  preluare nouă (termen expirat) face tokenul vechi inutil. Textul se scrie doar dacă documentul e încă cel din cerere (aceeași cale,
  „în lucru”, același text ca la cerere); altfel cererea devine `depasita` și documentul nu se atinge.
- **Reluarea**: munca locală stă în `ocr_erp\e<cerere>_<sha12>\` (PDF, plan, starea, cererea din coadă). O preluare nouă a aceleiași
  cereri, pe același PDF, refolosește tot (fără a doua descărcare, fără a doua citire). Alt PDF = alt folder.

## 2. Banii (Q1 = C)

| Element | Unde | Valoare |
|---|---|---|
| Plafonul verificării Claude pe licitație | `ofertare_ocrl_plafon`, aprobat prin `fn_ofertare_ocrl_porneste` (poarta pe cheltuială) | 0–50 USD, 2 zecimale; 0 = citire locală fără Claude |
| Plafonul lunar general | `ai_plafon_lunar`, cheia `ofertare-ocr-local` (prin `fn_ai_plafon_rezerva`) | implicit 100 USD / lună (creat la prima rezervare a lunii) |
| Rezervarea unui apel | `fn_ofertare_ocrl_rezerva`, ÎNAINTEA apelului, cheia = uuid-ul apelului | limita de sus a costului (prompt + imagine + max_tokens), ≤ 1 USD |
| Decontarea | `fn_ofertare_ocrl_deconteaza`, o singură dată | costul real din `usage`; necunoscut (rețea / 5xx / usage lipsă) = suma rezervată rămâne cheltuită |
| Oprirea | ecranul, oricine cu acces Ofertare (`fn_ofertare_ocrl_plafon_opreste`) | următoarea rezervare e refuzată; textul se scrie oricum, diferențele rămase merg la om |

Refuzurile de buget (`plafon`, `plafon_lunar`, `plafon_oprit`, `poarta` — cel care a aprobat nu mai are drept de cheltuială) opresc
CURAT verificarea pe cererea respectivă: niciun apel fără rezervare confirmată, iar textul local se scrie cu diferențele nearbitrate
„la om”. Un rezultat necunoscut la rezervare = oprire (nimic trimis la Claude, rezervarea eventuală rămâne socotită).

**Cost estimat pe o licitație ca Drobeta** (~1.550 de pagini scanate, ~1.950 de diferențe cu cifre):
- citirea: 0 USD (GPU-ul serverului, ~5 h);
- verificarea Claude a TUTUROR diferențelor cu cifre: ~1.950 × 0,012–0,014 USD ≈ **24–27 USD** (costul măsurat pe coadă la 21.12:
  0,24–0,28 USD pe 20 de arbitraje Sonnet 5.5);
- plasa pe documentele critice: ~0,02–0,03 USD pe pagină transcrisă (Sonnet 5.5, pagina randată la 2.000 px) — de obicei sub 1 USD;
- **total ≈ 25–28 USD**, sub plafonul ales de om (maxim 50). Pentru comparație, citirea plătită de azi (Haiku 5.5 + Sonnet pe fișa de
  date) e ~2–4 USD, dar cu UN singur cititor pe cifre. Plafonul lunar implicit de 100 USD ajunge pentru ~3–4 licitații de mărimea
  Drobetei; peste atât îl ridică ownerul (rândul `ofertare-ocr-local` din `ai_plafon_lunar`).

## 3. Pragul „la om” (Q1: regula „peste 15 % după 20” revăzută)

Regula veche (cumulată pe cerere: oprire când peste 15 % din arbitraje merg la om, după 20) a oprit TOATE cererile reale după primele
20 de arbitraje — Drobeta 5/20, 4/20, 7/20; precedentele Drobeta 10/20; Cahul 13/20 —, deci verificarea a fost un eșantion
(60 din ~1.950 de diferențe, 0,77 USD), nu un pas complet. Rata reală de „la om” pe documente grele e 20–65 %, fără să fie un defect:
Claude spune corect „nu se poate decide din imagine” pe benzi slabe.

Pe drumul ERP pragul devine un **detector de defect sistematic**, nu o frână de cost (costul îl ține plafonul licitației):
- **fereastră glisantă**: se măsoară doar ULTIMELE 40 de arbitraje (nu tot istoricul cererii);
- **oprire** doar când peste **85 %** din fereastră merg la om, după minim 20 de arbitraje — semnul că pagina / banda e stricată
  (pagini întoarse nedetectate, benzi tăiate) și că banii nu mai cumpără decizii;
- regula veche rămâne neschimbată pe coada obișnuită (`coada lucreaza --arbitraj`).

**De ce 85 %** — datele din jurnalul cozii (21.12): Drobeta 20–35 % „la om”, precedente 50 %, Cahul 65–68 % (13/20 și 13/19).
Cu 70 %, un document greu ca Cahul (65–68 %) ar trece din când în când pragul pe o fereastră de 40 (abaterea statistică pe 40 de
arbitraje e ~7 puncte) și verificarea s-ar opri pe la mijloc — contrar deciziei Q1 („Claude verifică TOATE diferențele”). La 85 %
se oprește doar când aproape nimic nu mai primește o decizie (defect sistematic); pragul real de bani rămâne plafonul licitației.
Constanta e `erp_local.PRAG`. Testat: un document cu 30 % „la om” e verificat complet (regula veche se oprea după 20), unul cu 100 %
se oprește după 20.

## 4. Orientarea automată (Q2 = C) — ce exista și ce s-a refolosit

Ce exista în repo înainte (verificat):
- `geometry.orientation` (planul, din pipeline-ul Codex): dă doar **axa** rândurilor din proiecții (0/180 sau 90/270); nu deosebește
  sus de jos, deci fără confirmare pagina rămânea `orientare_nerezolvata`;
- `ocr_local plan --clockwise / --orientari` + `foaie-orientare` (foaia de contact): orientarea dată de OM, pe miniaturi; pe
  Drobeta / Bentu s-a pus `--clockwise 0` pe tot (presupunere);
- laboratorul Răcari (`docs/ocrlab/racari_noapte/racari_orientari.py`, 16.10): direcția din **stratul de text nativ** (PyMuPDF
  `dir`); concluzia raportului: proba LightOn pe fâșie NU deosebește 0/180 (modelul citește bine și textul întors), iar orientarea se
  confirmă pe imaginea rotită, nu pe miniatură;
- Izometrie E3 (`e3_read.citeste_orientat`): citește pagina în mai multe unghiuri CU MODELELE (GPU) și alege după antet — potrivit pentru
  o pagină de aviz, prea scump pentru sute de pagini de licitație;
- notele `claude_context` despre orientare / dots.mocr (#1732–#1733) nu sunt accesibile din sesiunea de cod (fără BD): de confirmat de
  coordonatoare dacă au ceva în plus față de cele de mai sus. În repo nu există cod dots.mocr.

Ce s-a refolosit și ce s-a adăugat (`orientare_auto.py`, deja pe branch): axa din `geometry.orientation` + direcția nativă (ca la Răcari)
+ un semnal nou pentru sus / jos pe SCANURI — asimetria cernelii în rândurile de text (deasupra benzii centrale: majuscule, b d f h k l t,
căciulile; dedesubt: g j p q y, virgulele lui ș ț), pe rândurile de înălțimea unui singur rând, fără liniile de tabel. Regula casei
rămâne: **nu se ghicește**. Pagina se rotește doar dacă semnalul trece pragul (raport ≥ 1,35 sau ≤ 1/1,35 pe cel puțin 8 rânduri), iar
direcția nativă și cerneala, când răspund amândouă și nu se potrivesc, lasă pagina nerezolvată. Paginile nerezolvate apar în ERP ca
pagini necitite, cu notă vizibilă; pe documentele critice trec la plasă (§5).

## 5. Plasa pe documentele critice (Q3 = A)

Critice = `fisa_date`, `raspuns_clarificare`, `formular` (coloana `critic` a cererii, fixată la creare). Pe ele, paginile pentru care
citirea locală n-a dat niciun text (orientare nerezolvată, toate benzile necitite / goale la ambii cititori) se transcriu cu Claude,
O pagină = un apel, cu rezervare `transcriere` înainte și decontare după, sub același plafon al licitației. Textul transcris intră cu
nota vizibilă „transcrisă cu UN SINGUR cititor (Claude) … cifrele se verifică pe document” (regula casei: niciodată un singur cititor
pentru cifre fără confirmarea omului). Fără plafon / la plafon atins, pagina rămâne necitită (notă vizibilă + `pagini_necitite`).
Conținutul paginii = DATE pentru model (promptul o spune explicit); marcajele ⟦ ⟧ din răspuns se neutralizează.

## 6. Fișa de securitate (CLAUDE.md pct. 7)

**Edge `ofertare-ocrl`** (antetul complet în `supabase/functions/ofertare-ocrl/handler.ts`):
- (a) citește doar corpul cererii de la serverul AI (id-uri, UUID-uri, sume, textul OCR = DATE) și `fisier_path` din BD (validat);
- (b) scrie doar prin RPC-urile 20270310a (starea cererii, rezervări / decontări pe plafonul aprobat, textul prin garda documentului +
  proveniența); emite un URL semnat de citire, 300 s; nu trimite mesaje, nu atinge drepturi;
- (c) `service_role`, pentru că apelantul n-are cont Supabase și RPC-urile au EXECUTE doar pentru el; identitatea omului vine din BD;
- (d) pornește doar deținătorul `OCR_LOCAL_SECRET` (fail closed); fiecare operație pe o cerere cere tokenul preluării;
- (e) confirmare umană: pornirea + plafonul (ecranul, owner / responsabil), oprirea oricând din ecran; cifrele rămân „neverificate”.

**Pasul `erp-local` (serverul AI)**:
- (a) conținut extern: PDF-urile documentelor de licitație (DATE), citite de modelele locale și, pentru diferențe / plasă, de Claude;
- (b) scrie în ERP doar prin edge-ul de mai sus; pe disc doar sub `ocr_erp\` și în coada locală (planul, citirile);
- (c) secretul `OCR_LOCAL_SECRET` (din mediu sau fișierul de secrete al pilotului, doar citit) și `ANTHROPIC_API_KEY` (pusă de lansator);
- (d) îl pornește sarcina programată de pe server; cererile apar doar după pornirea unui om din ERP;
- (e) orice cheltuială trece prin rezervarea din BD, sub plafonul aprobat de om; nimic nu se trimite la oameni.

## 7. Instalarea (coordonatoarea, cu „da”-ul owner-ului)

Ordinea: (1) migrarea 20270310a (probă pe clonă: apply → rollback → reapply), (2) edge-ul `ofertare-ocrl` (verify_jwt = false, e în
`NO_JWT`), (3) workerul NAS cu predarea scanatelor (același PR), (4) sarcina de pe server, (5) ecranul (merge → Vercel).
Până la pasul 4, cererile create de worker așteaptă în BD (vizibile în ecran); nimic nu se pierde.

Sarcina programată pe serverul AI (contul care rulează deja coada `ocr_coada`):
- lansatorul: `scripts/server/ocr_erp_lansator.py`, copiat byte cu byte în `C:\ProgramData\Gazpet\ocr-erp\lansator.py` și programat cu
  `scripts/server/task_nou.sh "OCR ERP local (Gazpet)" <copia> 10` (același model ca lansatorul cozii: cheia doar în mediul procesului,
  codul verificat pe origin/main, Job Object, oprire de urgență cu `ocr-erp\OPRIT`); `--proba` verifică tot fără să pornească;
- comanda: interpretorul mediului MinerU (cel al cozii), `-B -m ocr_local erp-local --bucla`, cu `PYTHONPATH` = folderul `scripts`
  al clonei serviciului (aceeași clonă ca a cozii, actualizată la main după merge);
- pornire: la boot + repornire la eșec (procesul e unic prin mutexul `ocr_erp\erp_local.lock`; o a doua instanță iese imediat);
- mediu (DOAR nume): `OCR_LOCAL_SECRET` (sau fișierul de secrete al pilotului), `ANTHROPIC_API_KEY` (lipsă = citire locală fără
  verificare Claude), `PYTHONPATH`;
- condiție: procesul cozii (`coada lucreaza`) rulează — fără el cererile stau în „citire” până la 36 h, apoi sunt lăsate (termenul
  expiră, o preluare nouă le reia; după 5 preluări cererea se anulează din ecran);
- verificare: `ocr_erp\jurnal.jsonl` (`erp_preluata`, `erp_in_coada`, `erp_scrisa` / `erp_esec`), starea cererii în ecranul Ofertare.

## 8. Limite cunoscute

- Runda 3-4 Jakarinos (21.12): workerul NAS citește candidații și sumarul final pe TOATE documentele (keyset pe id); o citire eșuată amână
  tura, nu închide coada; un rezultat necunoscut al cererii locale sau o încercare în curs (lease neexpirat) țin coada activă până la
  lămurire. Arbitrajul și plasa scriu cheia apelului pe disc ÎNAINTEA rezervării (faza „rezervare”) și „start” abia după rezervare: o
  rezervare neconfirmată sau o cădere înaintea apelului se închide cu cost 0 (apelul n-a plecat); „start” fără rezultat rămâne
  „necunoscut” (posibil plătit, fără repetare). Planul fără benzi trece prin asamblarea comună (textul nativ al paginilor păstrat).
- Runda 2 Jakarinos (21.12): (a) **Q1 = C pe drumul ERP înseamnă TOATE diferențele**: `Arbitraj(toate_diferentele=True)` trimite la
  Claude și diferențele doar de litere (ex. „obligatoriu” / „opțional”), DUPĂ cele cu cifre / cantități (la plafon rămân nearbitrate cele
  mai puțin importante). Rămân fără arbitraj, explicit: tipurile care nu se pot arbitra automat (structura de tabel diferită, bandă întreagă
  oprită de gardă, bandă goală la un cititor, tip necunoscut, citiri invalide) — la om — și cosmeticele (spații, diacritice, punctuație din
  afara numerelor, chenare, imagine / siglă) — fără efect. Coada obișnuită rămâne pe regula cifrelor. **Costul crește**: estimarea de
  ~25 USD pe Drobeta era doar pentru cele ~1.950 de diferențe cu cifre; diferențele de text vin peste ele (numărul exact se vede la prima
  rulare reală), iar plafonul licitației (max 50 USD) oprește curat. (b) Verificarea documentului la scrierea textului / eșec / anulare / cerere
  se face SUB lock (licitația FOR KEY SHARE, apoi documentul FOR NO KEY UPDATE), cu offsetul inclus. (c) Rezultatele deja plătite și salvate
  (deciziile arbitrajului, transcrierile din registru) se recuperează și fără buget; bugetul condiționează doar apelurile noi. (d) O pagină cu
  o bandă necitită intră în `pagini_necitite` (document „partial”), chiar dacă alte benzi au text.
- Runda 1 Jakarinos (21.12): (a) o rezervare existentă (aceeași cheie, reluată după un răspuns pierdut) trece și ea prin token / plafon
  activ / poarta pe cheltuială; refuzată, pasul o închide cu cost 0 (apelul nu s-a făcut), iar cheia unei rezervări deja decontate nu mai
  autorizează niciun apel; (b) plasa ține un registru persistent pe pagină (`transcriere.jsonl` în folderul cererii): cel mult UN apel plătit
  pe pagină, un apel început și neîncheiat înainte de o cădere rămâne „necunoscut” (suma rezervată socotită), fără repetare; (c) workerul
  NAS: `pdftotext` eșuat cu paginile cunoscute = citire locală; `pdfinfo` fără pagini = citirea plătită DOAR dacă funcția locală lipsește
  sigur (sondă refuzată înaintea oricărei scrieri), altfel eroare explicită; un scan ÎNTREG peste 60 MB (citirea pe felii) se predă și el
  citirii locale (serverul AI citește până la 200 MB = limita la care coada asamblează textul; peste ea cererea se închide cu eroare
  explicită „se sparge în bucăți”, înaintea oricărei descărcări sau cheltuieli). PDF-urile mari parțial scanate rămân pe drumul de azi (text + pagini necitite).
- Bucățile unui PDF spart (`pagina_offset` > 0): cererea copiază offsetul documentului, `preia` îl întoarce, iar marcajele
  ⟦PAGINA n⟧ și `pagini_necitite` se scriu în numerotarea ORIGINALULUI (offset + 1 … offset + pagini), ca pe drumul NAS
  (`citire_mare.compuneText`); `fn_ofertare_ocrl_text_scrie` refuză paginile necitite din afara acestui interval.
- Plafonul citit la preluare decide dacă se încearcă verificarea Claude; o mărire ulterioară se aplică la preluarea următoare, iar o
  oprire se aplică imediat (rezervarea o refuză).
- Paginile cu text nativ (PDF scanat cu strat OCR ascuns) iau textul nativ, ca în coada obișnuită (`asamblare`).
