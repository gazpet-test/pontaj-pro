# Banc de probă pentru cititori OCR locali noi (doar laborator)

Întrebarea la care răspunde: ce cititori locali folosim pentru documentele de licitație (română cu diacritice, tabele scanate cu
cantități, ștampile, rusă). Azi: LightOnOCR-2-1B + MinerU2.5-Pro-2604 + arbitraj pe diferențe. Candidați: PaddleOCR-VL-1.8 (cu
PP-DocLayoutV4, cu corecția de deformare și ștampilele PORNITE + varianta implicită ca martor), LightOnOCR-3-1B (și 0.8B),
dots.ocr / dots.mocr.

**Nu atinge producția**: nu folosește coada OCR, serverele vLLM ale ei (porturile 8017 / 8018), mediul `env_mineru`, ERP-ul sau
baza de date. Citește planurile OCR existente (doar citire) și scrie doar în dosarul de ieșire din `modele.json`. Imaginile nu
pleacă de pe server: serverul vLLM al bancului ascultă doar pe 127.0.0.1, fără proxy, cu telemetria oprită și Hugging Face offline
la citire. Singurele cereri în afară sunt descărcarea modelelor și metadatele lor de pe Hugging Face (`verifica`: doar numele
depozitului în cerere).

## Ce măsoară

Setul (`set`) se construiește din planurile OCR deja făcute (dezacorduri.jsonl + decizii.jsonl):

| selecție | ce e | adevăr |
|---|---|---|
| `aur` | deciziile arbitrului `ales_lighton` / `ales_mineru` / `text_propus` | textul ales / propus |
| `la_om` | deciziile `needs_human` | niciunul: rezultatele modelelor noi merg în `la_om.md`, pentru verificare umană pe imagine |
| `diacritice` | eșantion fix (150, sămânța 20261222) de dezacorduri „fara_ai” unde cititorii diferă la diacritice | PROXY: citirea veche cu mai multe diacritice (nu e adevăr confirmat) |

Pe fiecare model, separat pe categoriile `cifre`, `tabel`, `text`, `diacritice`, `rusa` (se suprapun): potrivire exactă a zonei,
distanța de editare (CER), cifrele (aceleași numere, în ordine), diacriticele păstrate, „acordul fals” (modelul nou dă exact ce a
dat un cititor vechi greșit: periculos într-o pereche), consensul păstrat pe toată banda, timp / bandă și / pagină, VRAM.

Zona se decupează din citirea modelului nou între două ancore de consens (text citit identic de LightOn și MinerU, lipit de zonă,
unic în citirea nouă). Zona negăsită = eșec (CER 1), nu e scoasă din numitor. **Autoverificarea**: pe zonele `ales_*`, cititorul
ales trebuie să-și regăsească exact textul; `evalueaza` iese cu codul 4 dacă nu (atunci cifrele nu sunt de încredere și mi se
trimite `rezultate.json` → `autoverificare.detalii`).

Atenție la citirea cifrelor: setul conține DOAR cazurile grele (unde cititorii actuali nu s-au înțeles). Pe `aur`, LightOn-2 și
MinerU au prin construcție ~jumătate fiecare; scorurile lor de aici nu sunt calitatea lor generală, ci reperul.

## Pașii (îi rulează sesiunea coordonatoare)

Toate comenzile în WSL (distribuția în care rulează deja vLLM-ul OCR), din `scripts/` al acestui branch. Fereastra: noaptea
(22:00–06:00), organizată de chat; ziua placa e a serviciului OCR Izometrie (`citeste` refuză ziua fără `--permite-zi`).

### 0. Codul și testele (CPU, fără GPU, fără rețea)

```bash
cd /mnt/c/Users/Gazpet-Ai/rdr-wt/ocr-banc-modele-noi/scripts    # sau o clonă curată a branch-ului
git log --oneline -1
python3 -B -m unittest ocr_banc.test_ocr_banc -v                 # doar biblioteca standard; trebuie OK
python3 -B -m ocr_banc lista
```

### 1. Setul (CPU)

```bash
python3 -B -m ocr_banc set
```
Tipărește câte zone pe selecție / categorie / decizie, ce s-a exclus și de ce, câte benzi și pagini se citesc. Setul e înghețat
(`set.json` + `set.json.sha256`); a doua rulare refuză (`--rescrie` doar intenționat — invalidează comparația cu rulările făcute).

### 2. Medii noi, separate (o singură dată)

Nu se instalează nimic în `env_mineru` și nici în mediul vLLM al cozii OCR.

```bash
python3 -m venv ~/ocr_banc/venv_vllm
~/ocr_banc/venv_vllm/bin/pip install -U pip
~/ocr_banc/venv_vllm/bin/pip install vllm huggingface_hub
#   versiunea vLLM: minimul cerut de fișele LightOnOCR-3 și dots.ocr; dacă cer versiuni incompatibile, câte un venv pe model.
#   `citeste` salvează `pip freeze` în citiri/<model>/mediu_pip.txt (versiunile intră în raport).

python3 -m venv ~/ocr_banc/venv_paddle
~/ocr_banc/venv_paddle/bin/pip install -U pip
#   paddlepaddle-gpu: roata pentru CUDA-ul plăcii (RTX 5070 Ti = Blackwell, cere CUDA 12.8+), din indexul oficial Paddle;
#   apoi pachetul care aduce PaddleOCR-VL-1.8 (versiunea din fișa modelului), de ex.:
~/ocr_banc/venv_paddle/bin/pip install "paddleocr[doc-parser]"
```

### 3. Pe fiecare model: licență → descărcare la revizie fixă → verificare

`<M>` = cheia din `modele.json` (`lighton3_1b`, `lighton3_08b`, `dots_ocr`, `dots_mocr`, `paddle_vl18_corectii`, `paddle_vl18_implicit`).
`D` = dosarul modelelor (`/mnt/c/Users/Gazpet-Ai/ocrlab_modele_noi`).

```bash
V=~/ocr_banc/venv_vllm/bin
$V/python3 -B -m ocr_banc verifica <M> --doar-licenta
```
Tipărește id-ul exact de pe Hugging Face, `revizie_sha`, licența și verdictul. **Refuz (cod 2)** = numele nu există / e altul,
licență necomercială / „research”, licență neclară, depozit cu acces condiționat → te oprești și îmi trimiți ieșirea (corectez
`modele.json`). O licență „other” trece doar după ce un om o citește și o acceptă: `--licenta-acceptata '<repo>=other'`
(se scrie în manifest).

Modele vLLM:
```bash
$V/hf download <repo> --revision <revizie_sha> --local-dir $D/<dosar>
$V/python3 -B -m ocr_banc verifica <M> --revizie <revizie_sha>      # amprentele locale = cele de pe Hugging Face la revizia fixată
```
- `dots_ocr` / `dots_mocr`: promptul de layout se copiază VERBATIM din depozitul GitHub al modelului (`dots_ocr/utils/prompts.py`,
  cheia `prompt_layout_all_en`) în `<iesire>/prompturi/dots_layout_all_en.txt` (respectiv `dots_mocr_layout.txt`). Fără fișier, `citeste` refuză.
- Dacă fișa unui model cere alt prompt, alte setări de server sau alt format, se schimbă în `modele.json` (commit pe branch), nu pe loc.

Paddle (modelele le descarcă biblioteca, în dosarul bancului):
```bash
P=~/ocr_banc/venv_paddle/bin
export PADDLE_PDX_CACHE_HOME=$D/paddlex_cache
$P/python3 -B -m ocr_banc verifica paddle_vl18_corectii --doar-licenta
#   prima încărcare, pe o imagine sintetică (fără documente), ca să se descarce TOATE modelele variantei cu corecții:
$P/python3 -c "from PIL import Image; Image.new('RGB',(800,400),'white').save('/tmp/alb.png')"
$P/python3 -c "from paddleocr import PaddleOCRVL; p=PaddleOCRVL(use_doc_unwarping=True, use_seal_recognition=True); list(p.predict('/tmp/alb.png'))"
ls $PADDLE_PDX_CACHE_HOME/official_models
$P/python3 -B -m ocr_banc verifica paddle_vl18_corectii --revizie <revizie_sha>
```
`verifica` cere ca fiecare dosar din `official_models` să fie legat (`dosare_paddle` în `modele.json`) de un depozit cu licența
verificată; dosarele auxiliare noi (deformare, ștampile etc.) = refuz până le adaug (îmi trimiți lista din `ls`). Dacă PaddleOCR-VL-1.8
cere alți parametri (ex. `pipeline_version`) sau alte nume pentru corecții, constructorul dă eroare explicită: îmi trimiți mesajul.
`paddle_vl18_implicit` folosește aceleași fișiere: `verifica paddle_vl18_implicit --revizie <același sha>`.

### 4. Citirea (GPU, noaptea)

Înainte: coada OCR oprită, serverele ei vLLM oprite (placa trebuie să aibă < 1,5 GB folosiți, altfel `citeste` refuză),
`gpu.lock` absent. `citeste` ia `gpu.lock` (proprietar `ocr_banc`), pornește și oprește singur serverul vLLM pe portul lui
(8027–8030), cedează placa dacă E3 o cere (`gpu.cerere`) și se reia cu aceeași comandă (sare benzile gata).

```bash
$V/python3 -B -m ocr_banc citeste lighton3_1b --max-benzi 3     # probă de fum: stare.json + citiri/lighton3_1b/...
$V/python3 -B -m ocr_banc citeste lighton3_1b
$V/python3 -B -m ocr_banc citeste dots_ocr
PADDLE_PDX_CACHE_HOME=$D/paddlex_cache $P/python3 -B -m ocr_banc citeste paddle_vl18_corectii
PADDLE_PDX_CACHE_HOME=$D/paddlex_cache $P/python3 -B -m ocr_banc citeste paddle_vl18_implicit
$V/python3 -B -m ocr_banc citeste lighton3_08b                  # opțional
```
Ordinea propusă = prioritatea din brief. Cod 0 = complet; 3 = oprit (vezi `status` din `citiri/<model>/stare.json`: `cedat_e3`,
`oprit_termen_paddle`, `intrerupt`). Benzile eșuate (termen 180 s, `finish_reason` ≠ stop) contează ca eșec, nu se reîncearcă
singure; `--reia-esuate` doar dacă vrem explicit a doua încercare.

### 5. Evaluarea (CPU)

```bash
python3 -B -m ocr_banc evalueaza            # toate modelele citite; sau --modele lighton3_1b,dots_ocr
```
În dosarul de ieșire: `raport.md` (tabelele), `rezultate.json` (cifrele), `zone_rezultate.jsonl` (zonă cu zonă), `la_om.md`
(zonele needs_human cu citirile tuturor, pentru verificare pe imagine). Cod 4 = autoverificarea a picat.

### 6. Curățenie (obligatoriu)

```bash
pgrep -af "vllm" || echo "niciun vllm"        # nimic pornit de banc
ls /mnt/c/Users/Public/paw-data/gpu.lock 2>/dev/null || echo "lacat liber"
nvidia-smi --query-gpu=memory.used --format=csv
```

## Fișiere

| fișier | rol |
|---|---|
| `setul.py` | setul înghețat din planurile existente |
| `zone.py` | decuparea zonei din orice citire + măsurile (refolosește tokenizarea / segmentele din `ocr_local.compare`, neschimbate) |
| `cititori.py` | citirea pe GPU: lacătul, cedarea către E3, serverul vLLM propriu, adaptorul Paddle |
| `verifica.py` | numele / revizia / licența de pe Hugging Face + amprentele greutăților |
| `evalueaza.py` | cifrele, raportul, lista pentru om |
| `modele.json` | modelele, porturile, setările (orice schimbare = commit) |
| `test_ocr_banc.py` | teste pe date sintetice |
