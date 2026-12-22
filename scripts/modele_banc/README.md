# Bancul de modele: vechi vs nou (pregătirea trecerii pe 5.6)

`compara_56.mjs` trimite **același prompt + aceleași documente** la două modele Claude (implicit: Sonnet-ul curent din
`supabase/functions/_shared/modele.mjs` vs modelul nou dat cu `--nou`) și salvează, pentru fiecare: răspunsul brut, textul, tokenii,
costul și durata. Nu atinge ERP-ul și baza de date: doar Anthropic API + fișiere locale.

Rezultatele merg **doar** în `C:\Users\Public\paw-data\out\modele_56\` (NU în repo): un dosar pe rulare + `rezumat.csv` cumulat +
registrul de cost. Destinația e fixă, nu există opțiune care s-o schimbe. Scriptul refuză dacă dosarul (sau un dosar din el) e o
legătură / joncțiune spre altă parte, și nu suprascrie fișiere existente. `paw-data\out` trebuie să existe deja: scriptul îl verifică
ÎNAINTE de a crea ceva și creează doar `modele_56`. `rezumat.csv` și registrul cu hard link (alt nume spre același fișier) = refuz.

## Siguranță

- Cheia: **doar** din variabila de mediu `ANTHROPIC_API_KEY`, setată de coordonatoare la rulare. Nu se scrie în fișiere, nu se afișează.
- Înaintea oricărui apel plătit, scriptul numără tokenii (gratuit) și calculează costul **maxim** al rulării.
- **Plafonul e TOTAL, pe toate rulările** (`--plafon-usd`, implicit 1 USD, cel mult 20): `registru_cost.jsonl` din destinație ține
  fiecare apel plătit (rezervarea la costul maxim, scrisă pe disc ÎNAINTEA apelului, apoi rezultatul). La pornire se adună ce e deja
  angajat (costurile reale + apelurile fără rezultat sau cu rezultat necunoscut, la costul maxim); deja angajat + maximul rulării peste
  plafon = oprire fără niciun apel plătit. Plafonul se mărește doar cu acordul pe cheltuială. `--doar-estimare` = doar numărarea,
  costul maxim și ce e deja angajat.
- O singură rulare odată: `registru_cost.lock` se creează exclusiv la pornire și se șterge la final (și la Ctrl+C). Dacă a rămas de
  la o rulare oprită brusc, scriptul refuză până verifici că procesul nu mai rulează și ștergi manual fișierul.
- Model fără tarif cunoscut (modelul nou nu e încă în `modele.mjs`) = oprire, până dai tariful oficial cu `--pret-nou intrare,iesire`
  ($ pe 1M tokeni, punct zecimal, ex. `2,10`). Tariful se ia de pe pagina oficială de prețuri, nu din mail.
- Eroare de rețea / timeout / 5xx / oprire bruscă = rezultat „necunoscut”, **fără reîncercare automată**: costul rămâne la maxim în
  registru și **același apel** (aceeași cerere, același model, aceeași repetare) nu mai pornește până nu îl închide un om, după ce a
  văzut costul în consola Anthropic:
  `node scripts/modele_banc/compara_56.mjs --reconciliaza <id rezervare> --cost-real-usd 0.0123` (ID-ul apare în mesaj și în registru).
- ID-ul modelului nou vine din mailul Anthropic (conținut extern): primul apel îl confirmă; un 404 / 400 pe model = ID greșit.

## Pași (coordonatoarea)

1. Pe server, în rădăcina repo-ului, pe acest branch (Node 20+). Nu e nevoie de `npm install`.
2. Setează cheia doar în sesiunea curentă (PowerShell): `$env:ANTHROPIC_API_KEY = '<cheia>'`. La final: `Remove-Item Env:ANTHROPIC_API_KEY`.
3. Rulează întâi cu `--doar-estimare`, apoi fără. Câte un caz pe rulare:

| Caz | `--caz` | Document (`--doc`) | Prompt (`--prompt`) | Extra |
|---|---|---|---|---|
| Citire document Ofertare (scan) | `ofertare_scan` | PDF scanat, 2–8 pagini | `prompturi/ofertare_scan.md` | `--max-tokens 12000` pe Haiku, 8000 pe Sonnet (ca în producție) |
| Aviz E3 | `aviz_e3` | PDF aviz | `prompturi/aviz_e3.md` (sau `aviz_e3_curbe.md`) | producția: `--gandire between_tools` pe Sonnet 5.5, `--max-tokens 10400` |
| Buletin NDT | `buletin_ndt` | PDF buletin | `prompturi/buletin_ndt.md` | producția: `--gandire between_tools` pe Sonnet 5.5 |
| Extragere cantități | `cantitati` | `.txt` cu textul bucății (cu marcaje ⟦PAGINA n⟧) | `prompturi/cantitati.md` | `--schema scripts/modele_banc/prompturi/cantitati_schema.json` |
| Arbitraj OCR | `arbitraj_ocr` | imaginea benzii (PNG) | `prompturi/arbitraj_ocr.md` | `--text <fișier cu cele două citiri + context>`, `--max-tokens 1024` |

Exemplu (Sonnet 5.5 vs Sonnet 5.6 pe un aviz):

```
node scripts/modele_banc/compara_56.mjs --caz aviz_e3 --doc "C:\cale\aviz.pdf" --prompt scripts/modele_banc/prompturi/aviz_e3.md --nou claude-sonnet-5-6 --pret-nou 2,10 --gandire between_tools --max-tokens 10400 --doar-estimare
```

Opus: `--vechi claude-opus-5-5 --nou claude-opus-5-6`. Haiku nu are 5.6 (nu e nimic de comparat).

Alte opțiuni: `--repetari N` (1–5, aceeași cerere de N ori pe fiecare model, pentru variabilitate), `--loc-prompt system`
(promptul ca system în loc de text după documente).

## Ce te uiți în rezultate

- `stare` / `status_http`: dacă modelul nou **acceptă parametrii** de azi (ex. `--gandire between_tools` sau `disabled`); un 400 aici
  e informație pentru trecere (configurația de gândire e pe versiune în `_shared/gandire.ts`).
- `stop_reason`: `max_tokens` = răspuns tăiat (tokenizer diferit?), `refusal` = refuz.
- `tokeni_in` / `tokeni_out` / `cost_usd`: același document, alt tokenizer = alt cost.
- `numere_doar_vechi` / `numere_doar_nou`: câte numere apar doar într-unul din răspunsuri (comparație grosieră; cifrele se verifică
  de om pe document, ca la regula OCR cu doi cititori).

## Prompturile

`prompturi/` = prompturile de producție generate din modulele funcțiilor edge (nu copiate de mână) de `extrage_prompturi.ts`.
După o schimbare de prompt în funcții, regenerează-le (Deno):

```
deno run --allow-read --allow-write=scripts/modele_banc/prompturi --no-lock --node-modules-dir=none scripts/modele_banc/extrage_prompturi.ts
```

Limite: la `ofertare_scan` lipsește regula marcajelor de pagină (depinde de felie); la `cantitati` numele documentului și rolul
secțiunii sunt generice; schemele de răspuns există doar la cantități. Pentru o comparație de cost exactă cu producția, folosește
documentele și plafoanele de ieșire de acolo.

## Testele

`npx vitest run scripts/modele_banc/` (fără rețea: fetch fals; destinația și registrul pe un dosar temporar real, lacătul probat și
cu două procese Node pornite deodată; `compara_56.cursa.test.js` înlocuiește fișierul cumulat cu un hard link între verificare și
deschidere).
