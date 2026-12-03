# CTC S4 — pregătirea care nu depinde de deciziile owner-ului: cititorul PV-urilor istorice + generatorul DOCX

Data: 03.12.2026 · Spec: `docs/ctc/S4_PVLA.md` (§2.10, §3, §5 „în paralel, de acum”, §6) · Fără migrare, fără bază de date, fără date reale în repo.

Două bucăți, gata pentru feliile S4d (import istoric) și S4c (emitere + DOCX). Ambele sunt **funcții pure** în `src/ctc/`
(merg în browser și în Node, doar cu JSZip / pdfjs-dist / `sax` deja în proiect, nicio librărie descărcată în plus) plus
câte o unealtă locală în `scripts/ctc/`, pentru rulările de acum pe PC.

## 1. Cititorul PV-urilor istorice (pentru S4d)

* Modul: `src/ctc/pvlaIstoric.js` — DOCX / rândurile unui PDF cu text → câte o înregistrare pe PV; regulile deterministe:
  regex ancorate pe rubricile formularului (Nr. / Data, Faza, Elemente de identificare, Verificările, Concluzii,
  Se poate trece la), „TRONSON n”, „km a+bbb”, numărul PV-ului. Numerele trec prin helperii existenți (`parseNumar`, `kmInMm`).
* **Regula „sigur” (gramatică strictă, după runda 14 de review):** o valoare e sigură DOAR dacă TOT textul rubricii (după
  normalizare: majuscule, fără diacritice, liniuțe „-”, spațiile reduse la unul) se potrivește, de la primul la ultimul
  caracter și într-un singur fel, cu o formă din gramatica rubricii. Orice rest neconsumat, caracter în plus sau a doua
  potrivire posibilă → câmpul nu se citește, PV-ul iese „de verificat” cu motivul „text în afara formei: <restul>”.
  Nu se caută „cea mai bună potrivire” în text liber.
  * Nr.: `[puncte] CIFRE[literă de serie] [puncte]` (fără zero în față, seria lipită). Data: cele 5 forme din `citesteData` (zi / interval de zile), ziua și luna cu exact
    2 cifre, nimic după an. Etichetele rubricilor sunt cele exacte ale formularului (ex. „Elemente de identificare ( sector ,
    portiune , ax , cota , etc. ) :”); tot textul de după etichetă intră în validare, nimic nu se înghite până la un „:”.
    În gramatică, „…” = trei puncte (nu punctul final).
  * Elemente de identificare: `SEGMENT (( și | ; | , ) SEGMENT)* [.]`, cu `SEGMENT = [între] km a+bbb[.z] (– | ÷) km a+bbb[.z]`
    sau `[la] km a+bbb[.z]` (metri = exact 3 cifre, zecimale fără zero la coadă).
  * Faza: pe fiecare fază din catalog, o listă ÎNCHISĂ de forme (`GRAMATICA_FAZE`, scrisă după formularele reale „la SL”),
    plus coada `[– TRONSON n][.]`. Din ea vin tronsonul, subtraversarea (drum `TDn D…`, `TA/TD/THC n` + nume de apă / „DE”,
    `Pr. Nume TAn`, `CF …`), intervalul `TRa Sb ÷ TRc Sd`, „– N buc [suduri]”, lungimile `L= …m`, obiectul. Textul fazei în
    afara formei: nimic din el; tronsonul rămâne cel al dosarului („TRONSON n”, sursa `dosar`) doar dacă textul nu pomenește
    niciun tronson (altfel `null` + `tronson_necitit`).
  * Proprietatea verificată în teste: pentru fiecare formă acceptată, un afix din `[. , / ÷ - litere cifre]` pus lângă o
    valoare (cu și fără spații) nu mai dă „sigur” cu aceeași valoare; afixele cu spațiu sau fără literă / cifră nu mai dau
    „sigur” deloc. Rămân „sigure” doar literele / cifrele lipite care formează alt token complet (ex. „TRONSON 17”), cu valoarea
    nouă, întreagă. Excepții scrise: punctele formularului din jurul numărului PV și punctul final al rubricii.
* **XML-ul din DOCX se citește cu un analizor XML real (decizia owner-ului 03.12.2026, varianta A, după rundele 17–19 de
  review).** Modulul `src/ctc/pvlaXmlCitire.js` e singurul loc unde se citește XML: biblioteca `sax` 1.6.1 (era deja în
  proiect prin `docx` → `xml-js` și deja în bundle-ul aplicației; acum declarată explicit în `package.json`), în **mod strict,
  cu spații de nume** — același cod în browser și în Node. Analizorul rezolvă elementele, atributele, entitățile (o singură
  decodare), CDATA, comentariile, instrucțiunile de procesare; cititorul lucrează doar pe arborele lui. Nu mai există
  curățări / înlocuiri cu expresii regulate pe XML brut și nici decodare proprie a entităților la citire.
  * Toate părțile citite (document, antete, subsoluri, stiluri) trec prin analizor. Octeții: UTF-8 strict (o secvență greșită =
    eroare, nu „�”) sau UTF-16 cu BOM; declarația `<?xml … encoding=…?>` trebuie să spună aceeași codare; sfârșitul de rând se
    normalizează înaintea analizei (XML 1.0 §2.11; o referință `&#13;` rămâne CR).
  * Ce `sax` nu verifică singur în modul strict și verifică modulul, pe evenimentele analizorului: caracterele permise în
    text / atribute / comentarii, al doilea element rădăcină, CDATA în afara rădăcinii, DOCTYPE și declarațiile `<!…>`
    (refuzate: un DOCX nu le are, iar entitățile proprii nu se citesc), numele cu mai multe „:” și prefixul `xmlns` pe element,
    atributele duble (și după spațiul de nume), declarația XML doar la început și doar cu spațiul alb XML, referințele scrise
    cu majuscule (`&AMP;`, `&#X31;` — `sax` le-ar accepta), spațiul după `<` / `</` / `<?`, CDATA în afara rădăcinii (și gol)
    sau scris altfel decât `<![CDATA[`, declarațiile de spațiu de nume rezervate (`xml` / `xmlns`, prefix „dezlegat”).
  * **XML invalid → fișierul iese `necitit`**, cu motivul („fișier necitibil: XML invalid în word/document.xml: …”) — niciodată
    citit pe jumătate. Asta include o referință greșită (`&foo;`, „&” singur, cod nepermis), XML trunchiat, prefix nedeclarat.
  * Ce `sax` acceptă deși XML nu permite, fără efect asupra textului citit: „<” direct într-o valoare de atribut și „]]>”
    direct în text (Word nu le scrie). Normalizarea spațiilor din valorile atributelor (§3.3.3) nu se face: cititorul folosește
    doar `w:val` (ascuns / neascuns), unde un spațiu în plus scoate valoarea din forma cunoscută → „de verificat”.
* **Textul din DOCX, pe arborele analizorului:** elementele se recunosc după **spațiul de nume Word** (formatul obișnuit sau
  Strict), oricare ar fi prefixul scris în fișier (`w:`, alt prefix, spațiul implicit); un element cu nume Word dar din alt
  spațiu de nume NU e luat drept Word. Paragrafele „frunză” se citesc pe o listă albă: `<w:t>` = textul, `<w:tab>` = tab,
  `<w:br>` / `<w:cr>` = rând nou, `<w:noBreakHyphen>` = „-”, `<w:softHyphen>` = U+00AD (nu încape în nicio formă). Se sar,
  fiind fără text vizibil: proprietățile (`*Pr`, inclusiv definițiile de tabulatori), textul șters, codurile de câmp, semnele
  de carte / corectură / comentarii, comentariile XML. Conținutul alternativ al casetelor (`<mc:Fallback>`) nu se citește
  (ar dubla textul). **Orice alt nod** (simbol `<w:sym>`, `<w:ptab>`, desen, obiect, formulă, element necunoscut sau din alt
  spațiu de nume, text în afara lui `<w:t>`, element de text cu conținut, instrucțiune de procesare) NU se pierde: PV-ul iese
  „de verificat” cu motivul `semn_nerecunoscut` („semn nerecunoscut în fișier: <w:sym> (paragraful N)”).
* **În afara paragrafelor** (corp, tabele, antet / subsol): structura (`w:body`, `w:tbl`, `w:tr`, `w:tc`, `w:sdt`,
  `w:customXml`) se parcurge, proprietățile (`w:sectPr`, `w:tblPr`, `w:tblGrid`, `w:trPr`, `w:tcPr` …) se sar, marcajele
  trebuie să fie goale. Orice altceva — text, `<w:altChunk>`, element necunoscut, rădăcina părții alta decât `w:document` /
  `w:hdr` / `w:ftr`, paragrafe cu casetă de text, instrucțiuni de procesare oriunde în fișier, semne necunoscute în antet /
  subsol — = semn pe tot documentul: toate PV-urile de verificat, fișierul `citit_incomplet` (și când nu s-a găsit niciun PV).
  Text ascuns, modificări urmărite sau un stil care ascunde text = `text_ascuns_sau_modificari` (runda 17).
* **Scrierea** (generatorul, unealta șablonului) rămâne în `src/ctc/pvlaXmlText.js`: codarea într-un singur pas, simetrică;
  un caracter care nu poate exista în Word = eroare, nimic generat. Textul fix al șablonului se citește tot prin analizor
  (`textDinXml`); o referință invalidă sau marcaj în interiorul unui `<w:t>` = șablon refuzat. Dus-întors verificat:
  `textDinXml(codeazaTextXml(t)) === t`.
* Unealtă: `node scripts/ctc/pvla_import/citeste.mjs --iesire <dir> [--tronsoane <limite.json>] [--fara <text>]… <fișiere / foldere>`.
  Sursele se citesc DOAR; ieșirea pe NAS / Drive (Y:, Z:, G:, UNC) e refuzată. Scrie `pvla_istoric.json`, `pvla_istoric_<Tn>.json`, `raport.md`.

### Ce iese pe fiecare PV (contractul pentru zona de import, spec §2.10)

| Câmp | Conținut |
|---|---|
| `id`, `sursa_sha256`, `sursa_nume`, `tip_sursa`, `ancora` | identitatea: sha256 al fișierului + ancora (paragraful titlului; la PDF și paginile) — reîncărcarea aceluiași fișier dă aceleași id-uri |
| `faza` | `{ cod, text }`: codul din catalogul §1.2 (expresii mutual exclusive; zero sau mai multe potriviri = `null` + motiv) și textul întreg |
| `numar` | `{ canonic, serie, brut }` („63A”) / `{ fara_numar: true }` (doar punctele formularului) / `{ ilizibil, brut }` |
| `data` | `{ inceput, sfarsit, brut }` ISO, fără obiecte Date; interval de zile păstrat; inversarea / anul nescris = motiv |
| `tronson` | `{ cod, sursa: 'text' | 'dosar' }`; text ≠ dosar = `null` + motiv „contradictoriu” |
| `localizare` | `{ tip: interval | punct | ca_in_document, segmente, brut }`; `ca_in_document` = capetele exacte ale tronsonului (cu `--tronsoane`) |
| `subtraversare` / `subtraversare_dedusa` | doar codul scris explicit (TA / TD / THC / CF); dedusa = între două PV-uri ale aceleiași subtraversări, aceeași zi (de confirmat) |
| `obiect`, `cantitati` | doar din forma completă a fazei: tub de protecție / conductă; lungimi (`L= …m`), număr de suduri / curbe („– N buc”), intervalul de suduri (`TRa Sb ÷ TRc Sd`, text); faza în afara formei = `{}` + motiv `faza_in_afara_formei` |
| `planse_brut`, `proiect_nr`, `dispozitie`, `concluzii`, `se_poate_trece_la` | textele actului, întregi |
| `texte_brute` | textul brut întreg al fiecărei rubrici (nr, data, faza, identificare, verificari, concluzii, se_poate), oricum s-ar fi citit valorile — pentru zona de import și cheia semantică |
| `semnatari_roluri` | DOAR rolurile (ctc, sef_santier, diriginte, rte, proiectant); numele din subsol nu se citesc și nu ies nicăieri |
| `stare` + `motive` | `sigur` / `de_verificat` (cu motivele: cod + fragment) / `necitit` (fără faza și fără km — ex. strat OCR stricat); textul de după ultima rubrică, înaintea subsolului, se numără fără să fie copiat (poate fi un nume) |
| `observatii` | fapte despre conținut care nu schimbă starea („fără «Se poate trece la»”, „subtraversarea nu e numită”) |
| `cheie_semantica`, `dublura_identica_a`, `grup_varianta` | dublurile identice (aceleași texte normalizate) și variantele (aceeași fază + dată + km, alt text) — nimic șters |

Pe fișier: `numitor_pvla` (aparițiile titlului „… ce devin ascunse”, numărate separat de împărțire) față de `pv_gasite`;
diferența, textul străin dinaintea primului PV, paginile fără text = `citit_incomplet`. Scanurile fără strat de text și
`.doc`-urile vechi ies `necitit — de citit manual` (cu numărul de pagini); nu se ghicește nimic din ele.

## 2. Generatorul DOCX (pentru S4c)

* Modul: `src/ctc/pvlaDocx.js` — `genereazaPvlaDocx(sablon, { pvuri, titlu, firma }, { ciorna })` → `{ octeti, sha256, campuri, subsol }`.
  Funcție pură: același șablon + aceleași date = aceiași octeți (intrări zip cu dată fixă, fără dată curentă, ordine stabilă).
* Șablonul = formularul real cu câmpuri `{{…}}`: corpul = un PV (repetat pe pagini), subsolul cu `<rol>.nume` / `<rol>.prenume`;
  varianta cu 5 roluri are și `proiectant.*` (locul condiționat, §1.1). `analizeazaSablon` refuză comentarii, modificări
  urmărite, text ascuns, galben, câmpuri rupte sau necunoscute, secțiuni multiple, mențiuni nepermise.
* **Tipărit** (implicit): strict — fiecare câmp are o formă (`valoare` / `text_act` / `necompletat_formular`), altfel eroare și
  nimic generat; câmp în plus = eroare; fără galben. **Ciornă**: câmpul lipsă apare `[necunoscut]` pe galben, valorile deduse
  pe galben, rândul de avertizare la început.
* Proiectantul: `a_participat` → numele; `absent_sondaj` → „nu a participat — control prin sondaj, conform programului de control”;
  `nu_se_aplica` → șablonul cu 4 roluri (altfel eroare); `necunoscut` → doar ciornă.
* În document nu apare nimic despre unelte sau despre cine l-a pregătit: autorul și „modificat de” = firma, fără date, fără
  proprietăți personalizate / customXml / șablon atașat / variabile de document; o mențiune interzisă în date = eroare.
* Un fișier = aceiași semnatari (`grupeazaPeFisiere` împarte pachetul).
* Unelte: `scripts/ctc/pvla_docx/sablon.mjs` (formularul real → cele două șabloane; rezultatul conține numele obiectivului,
  deci stă în arhiva internă, nu în repo; se aprobă de CTC) și `scripts/ctc/pvla_docx/genereaza.mjs` (șablon + JSON → DOCX + `.sha256`).

## 3. Teste

`npx vitest run src/ctc/pvlaIstoric.test.js src/ctc/pvlaXmlCitire.test.js src/ctc/pvlaXmlText.test.js src/ctc/pvlaDocx.test.js scripts/ctc/pvla_import scripts/ctc/pvla_docx` —
fixturi sintetice construite în teste (texte, km și nume inventate); valorile așteptate scrise de mână. Analizorul are teste
pe CDATA (inclusiv cazul din runda 19), comentarii, instrucțiuni, entități numerice / numite / codate de două ori, prefixe și
spațiul implicit, atribute în altă ordine, XML trunchiat (fiecare început al documentului = refuzat), BOM și codări, abateri
XML; plus o proprietate pe XML: un comentariu pus după oricare marcaj nu schimbă nimic, iar o instrucțiune de procesare sau un
element necunoscut pus oriunde (în afara formatării) scoate PV-ul din „sigur”.

## 4. Ce rămâne pentru felii

* S4d: ecranul „Import PVLA din dosar” folosește `citesteDocx` + `citesteSursa` direct în browser (sau JSON-ul uneltei),
  apoi RPC-ul de import din S4b; potrivirea scan ↔ PV și confirmarea variantelor rămân la CTC.
* S4c: manifestul `campuri` calculat în BD (§2.6) intră direct în `genereazaPvlaDocx` (aceleași forme); șablonul aprobat stă în
  `ctc-documente` cu sha256 verificat la fiecare generare; `GENERATOR_PVLA_VERSIUNE` intră în `ctc_pvla_artefacte`.
* Catalogul de citire (`FAZE_CITIRE`) e partea de citire a catalogului din §1.2; când catalogul intră în BD (S4a, L19), un test
  de paritate pe aceleași coduri.
