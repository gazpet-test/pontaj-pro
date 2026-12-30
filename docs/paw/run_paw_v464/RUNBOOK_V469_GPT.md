# Paw v4.6.9 - canalul gpt (ChatGPT obisnuit prin Edge, "6.3 Astra Extra High") in locul lui cop - procedura pentru Razvan

NEINSTALAT. Numai operatorul executa pasii. Agentul nu a instalat nimic, nu a cerut elevare si nu a trimis nimic catre ChatGPT.
A = PowerShell 5.1 admin Gazpet-Ai; N = acelasi cont NE-elevat. Orice eroare = STOP.

## Ce se schimba si ce NU

- `run_paw.ps1`: canalul **gpt** (`run_paw.cmd gpt <brief.md> <iesire.log> [astra | astra:<eticheta>]`) si `gpt-inchide <eticheta>`;
  **cop** e scos (lista de conversatii si ramura lui); orice apel `cop` = `PAW_EROARE <id> validare: canal retras 23.12.2026,
  foloseste gpt`, fara sa porneasca nimic. jak / ollie / gem / cdx: liniile lor sunt neschimbate.
- `gpt_pw.py`: fisier NOU (langa lansator). Deschide un TAB NOU in Edge-ul de pe 9333 (taburile existente nu se ating), verifica
  conversatia (URL), modelul afisat (`6.3 Astra Extra High`; alt model sau alt efort = refuz, nimic trimis) si formularul casetei
  (amprenta EXACTA a structurii lui - toate elementele, vizibile sau ascunse, cu atributele, CSS-ul generat si textele - trebuie
  sa fie una calibrata la pasul 0; orice diferenta = `forma_necunoscuta`; fara calibrare refuza tot), scrie brief-ul (dupa
  scriere, fiecare rand din caseta are o forma calibrata), verifica ca in caseta e EXACT brief-ul (randuri, indentare; nimic ascuns in plus), apasa
  Send in acelasi pas cu ultima verificare, confirma ca a plecat (o tura noua "You said:" cu EXACT brief-ul; un mesaj restrans se
  extinde cu "Show more" din mesajul nostru), asteapta raspunsul (o singura urmarire de la Send pana la final: logat, aceeasi
  conversatie, exact tura noastra) si il scoate fara textul nostru, fara barele paginii si fara butoanele din tura, cu structura
  textului pastrata. Orice incertitudine dupa apasarea pe Send (inclusiv o eroare chiar in pasul care apasa) =
  `trimitere_incerta`: NU se retrimite, tabul ramane deschis.
- `install.ps1`: doar lista `$files` (+ `gpt_pw.py`). `SHA256.json`: 13 fisiere (+ `gpt_pw.py`; `run_paw.ps1`, `install.ps1` noi).
- Neschimbate, octet cu octet = instalate acum: `run_paw.cmd`, `cdx.ps1`, `cdx_security.ps1`, `certifica_cdx.ps1`, `cdx_wfp.ps1`,
  `cdx_wfp.cs`, `cdx_wfp_engine.ps1`, `jak.ps1`, `jak_config_probe.py`, `gemini_pw.py` (v4.6.7c, `6208C95C...`): markerul Gemini
  ramane valabil. `cgpt_pw.py` ramane in `bin` (Install il poarta, ca pana acum, cu `-LegacyHelperSha256`), dar nu mai e folosit.
- **De ce instalare completa (nu doar copiere ca la v4.6.7c):** hash-ul `run_paw.ps1` e legat in `cdx_sandbox_validat.json`
  (`GetCdxBinding`). Orice canal nou in lansator cere Install + recertificare cdx (Run / Seal). Dupa Install, jak / gem / gpt
  merg; **cdx e indisponibil pana la Seal** (pasul 7 se poate face in alta fereastra de mentenanta). `gpt_pw.py` NU e in
  legatura cdx (ca `gemini_pw.py`): corecturile ulterioare doar ale lui `gpt_pw.py` (ex. dupa calibrare) se instaleaza prin
  copiere + marcaj nou, ca v4.6.7c, fara recertificare.
- **Ordinea fata de celelalte pachete.** Baza = v4.6.7c (PR #1493) INSTALAT. Daca v4.6.7c nu e inca instalat, intai el (runbook-ul
  lui), apoi acesta. PR #1488 (v4.6.8, jak pe Codex 0.179.0) are propria copie a lui `run_paw.ps1` (= v4.6.1) si un `install.ps1`
  diferit: cel care se instaleaza AL DOILEA trebuie rebazat (cerere catre chat). Pasul 2 al fiecaruia pica singur daca ordinea nu
  e respectata (`Difera de instalat` / baseline), fara sa schimbe nimic.

Livrare: folderul din commit-ul aprobat ajunge in `$Source` (ex. `git archive` al commit-ului, dezarhivat in
`C:\Users\Public\livrare\run_paw_v469`). Hash-urile vin din raportul de review, nu din acest fisier.
Blocurile "v46 sect. x" se ruleaza NESCHIMBATE din `docs/paw/run_paw_v46/RUNBOOK_RAZVAN.md`, in aceeasi consola, dupa pasul 1.

## 0. Calibrare pe pagina reala (N, DOAR citire, INAINTE de review-ul final si de instalare)

`gpt_pw.py stare` citeste un tab ChatGPT deja deschis (fara click, fara scriere, fara navigare) si arata ce ar decide
`trimite`. Pagina fals-locala din teste a fost construita dupa constatarile din 23.12; calibrarea confirma pe pagina reala ca
titlurile turelor sunt gasite si stabileste lista alba a formularului casetei. In Edge-ul de pe 9333 deschide (de mana) o
conversatie cu cel putin un schimb (ideal cu un mesaj lung al nostru, afisat restrans cu "Show more") si un chat nou.

```powershell
$Src = 'C:\Users\Public\livrare\run_paw_v469\docs\paw\run_paw_v464'
& 'C:\Program Files\Python313\python.exe' -I "$Src\gpt_pw.py" stare 'https://chatgpt.com/c/<uuid-conversatie>'
& 'C:\Program Files\Python313\python.exe' -I "$Src\gpt_pw.py" stare 'https://chatgpt.com/'
```

Asteptat pe conversatie: `model afisat: 6.3 Astra Extra High` (sau `ChatGPT 6.3 Astra Extra High`), `butoane model: 1`,
`casete editabile: 1`, `blocaj: -`, `login cerut: False`, `DOM vechi: False`, `Stop vizibile: 0`, `semne de atasament: 0`,
`in caseta, elemente necunoscute: -`, `ture (titluri ascunse): You said: N / ChatGPT said: N` cu N >= 1,
`titluri VIZIBILE ignorate: 0 / 0`, semnaturile titlurilor (ex. `h5.sr-only`, `h6.sr-only`), `lungimi` > 0; daca ultimul
mesaj al nostru e lung si afisat restrans: `ultima tura a noastra: butoane 'Show more' (tura stricta): 1` (altfel 0; 2 sau mai
multe = STOP), `semne de atasament (toata tura): 0` in aceeasi linie (daca mesajul nu avea fisier), iar in linia `lungimi`
valoarea `tura stricta, cu titlul` >= lungimea ultimului mesaj al nostru (tura stricta cuprinde tot mesajul; mai mica = STOP:
"Show more" nu ar fi cautat unde trebuie). Pe chatul nou: ture `0 / 0`.

**Amprenta formularului (calibrare obligatorie; pana atunci canalul refuza TOT).** Pachetul vine cu `AMPRENTE_FORM = []` in
`gpt_pw.py`, deci orice `trimite` da `forma_necunoscuta` pana la calibrare. `stare` afiseaza
`structura formularului casetei: N randuri | sha256 ... | calibrata: True/False` si linia `AMPRENTA_JSON "<...>"`: structura
EXACTA a formularului casetei (formularul insusi si tot ce e in el, vizibil sau ascuns, inclusiv interiorul shadow root-urilor
deschise, in afara continutului casetei): fiecare element cu tagul si TOATE atributele cu valorile lor exacte (inclusiv `style`),
starea campurilor (valoare, numar de fisiere, bifat, optiunile selectate), continutul generat din CSS si fiecare proprietate de
imagine CSS cu numele ei (pe element si pe pseudo-elementele lui: ::before / ::after / ::marker / ::first-letter /
::first-line / ::placeholder / ::file-selector-button / ::picker(select) / controalele de derulare / ::column ...; in plus
orice alta proprietate CSS cu imagine / url in valoare,
ex. `cursor`), starea nativa de validare a campurilor (mesajul exact), `<template>`, interiorul svg-urilor si fiecare text,
exact. O singura normalizare: id-urile generate la fiecare incarcare (`:r1:`, `radix-...`) devin `<id1>`, `<id2>` ... in
ordinea aparitiei, cu aceeasi numerotare in formular si in caseta (legaturile dintre ele raman). Un `content` CSS calculat din
contoare sau ghilimele = refuz mereu (textul afisat nu se poate citi). Separat, linia `CASETA_JSON` = formele de RAND ale casetei
(fiecare paragraf cu tot ce e in el, in ordine: tag + atribute + clase exacte; textul apare doar ca `#t`); dupa ce scriem, fiecare
rand trebuie sa aiba o forma calibrata (`LINII_CASETA`, si ea goala in pachet = orice text scris e refuzat); regula se aplica si
INAINTE de scriere (o ciorna de forma necunoscuta se refuza, nu se sterge), deci formele casetei goale si ale ciornei scrise de
mana intra si ele in calibrare. In caseta nu sunt permise niciodata shadow root, `<template>`, comentarii, id-uri / referinte.
In formular, refuz mereu si: distribuirea manuala in sloturi (`slotAssignment=manual`) si markerele de lista numerotate
(textul lor vine din contor), markerul unui pseudo-element si legaturile dintre elemente setate prin proprietati (fara id-uri in
atribut); comentariile, atributele cu namespace si imaginile de pe ::first-letter / ::first-line intra in amprenta exact.
Pasul de scriere repeta TOATA verificarea dupa ce pune cursorul in caseta, in acelasi apel cu stergerea ciornei, si inca o
data DUPA stergerea ciornei, inainte de inserare (caseta trebuie sa fie goala, de forma calibrata, cu cursorul in ea); o
legatura setata prin proprietate conteaza doar cu atributul real (fara namespace) completat. Markerele de derulare ale
coloanelor (`::column::scroll-marker`, necitibile), orice `<details>` si orice select personalizat (`appearance:
base-select`; pseudo-elementele lor imbricate nu se pot citi) = refuz mereu. Semnele de atasament (imagine, canvas,
iframe ...) se cauta si in shadow root-urile deschise, la orice adancime, in formular si in tura mesajului nostru,
inclusiv pe containerul insusi.
Se ruleaza `stare` in PATRU stari, fara niciun fisier pus: (1) chat nou, caseta goala; (2) chat nou, caseta cu un text LIPIT
de mana (Ctrl+V; cateva randuri, un rand gol, un rand indentat cu spatii), NETRIMIS; (3) conversatia, caseta goala; (4)
conversatia, cu acelasi text lipit, netrimis; in starile (2) si (4) se ruleaza `stare` si dupa ce textul e sters de mana
(Ctrl+A, Delete; caseta golita trebuie sa dea o forma deja calibrata). Liniile `AMPRENTA_JSON` si `CASETA_JSON` (fara continutul mesajelor: caseta apare
ca `[continutul casetei]`, iar `CASETA_JSON` are doar tagurile, atributele si `#t` in locul textului) se lipesc in raportul de review; cele distincte intra
in `AMPRENTE_FORM` / `LINII_CASETA` (PR doar pe `gpt_pw.py`, ca `json.loads` pe textul lor ASCII, review inainte), apoi `stare`
se reia pana la `calibrata: True`, `toate calibrate: True` si `paza: OK` in toate cele patru stari. Daca singura diferenta
intre stari e o dimensiune din `style` (ex. inaltimea casetei dupa numarul de randuri), NU se normalizeaza automat: decizia
(ce proprietate exact) se ia in review si intra in acelasi PR. Orice schimbare ulterioara a paginii (buton nou, alt atribut,
alta clasa in caseta) da iar refuz, nimic trimis: se reface pasul 0 si corectura trece prin PR.

**Proba cu atasament (obligatorie, nimic trimis):** in chatul nou pune DE MANA un fisier mic (ex. un `.txt` de test) in caseta,
NU apasa Send, ruleaza a doua comanda de mai sus. Asteptat: `paza: REFUZ ciorna_cu_atasamente` sau `paza: REFUZ
forma_necunoscuta`; `paza: OK` cu atasament pus = STOP (corectura prin PR). Scoate fisierul din caseta.

STOP (nu se instaleaza; se cere corectura prin PR) daca: turele sunt 0 pe conversatie, titlurile apar ca VIZIBILE, `semne de
atasament` > 0 fara atasament pus, `casete editabile` != 1, elemente necunoscute in caseta, `paza: REFUZ` din alt motiv decat
calibrarea de mai sus, sau `paza: OK` cu atasament pus. `stare` afiseaza numere, eticheta modelului, semnaturi de elemente si
structura formularului casetei (interfata, nu continutul mesajelor).

## 1. Variabile (A si N, in orice consola noua, inclusiv la rollback)

```powershell
$ErrorActionPreference = 'Stop'
$Source = 'C:\Users\Public\livrare\run_paw_v469\docs\paw\run_paw_v464'
$PawRoot = 'C:\ProgramData\Gazpet\Paw'
$Bin = Join-Path $PawRoot 'bin'
$CdxHome = Join-Path $PawRoot 'state\codex-home'
$Stage = 'C:\Users\Public\paw-data\stage-v469'
$Audit = Join-Path $PawRoot 'operator-AAAALLZZ-v469'   # inlocuieste AAAALLZZ cu data instalarii
$ManifestHash = 'INLOCUIESTE_CU_HASH_MANIFEST_DIN_RAPORT'
$GptHash = 'INLOCUIESTE_CU_HASH_GPT_PW_DIN_RAPORT'
$LegacyHash = 'F2356E7C491C5D0C239AFAAAA481AB1EBD49C1957F000B22B20BDE6F7E0C51D2'   # cgpt_pw.py din bin (v4.6.7), purtat neschimbat
$Operator = "$env:COMPUTERNAME\Gazpet-Ai"
# baseline-ul instalat acum (v4.6.1 + Gemini v4.6.7c), confirmat pe bin
$BaseRunPaw = 'F5E31903D30A0A8F14C156AF270B54206837938CAD92503D6CA1483950A9E72F'
$BaseInstall = 'A520AB25910146406B770CAD7257AF9403F047C6E254FDE94F5BDABF2948C087'
$BaseGemini = '6208C95C149DB71A44778F7FB44B1F403DCA25B1ED40655BCA1450F5BA540998'
$ReaderSid = (New-Object Security.Principal.NTAccount($Operator)).Translate([Security.Principal.SecurityIdentifier]).Value
$Git = 'C:\Program Files\Git\bin\git.exe'
```

## 2. Verificari inainte de instalare (N, o data; NU dupa Install, NU la rollback)

Dupa Install `bin\run_paw.ps1` = cel nou, deci comparatiile de mai jos ar pica; nu le relua. `$manifest` definit aici traieste
doar in consola N; consola A il incarca si il verifica singura la pasul 4.

```powershell
if ($ManifestHash -notmatch '^[A-Fa-f0-9]{64}$' -or $GptHash -notmatch '^[A-Fa-f0-9]{64}$') { throw 'Pune hash-urile din raport' }
if ((Get-FileHash -LiteralPath "$Source\SHA256.json").Hash -ine $ManifestHash) { throw 'Alt pachet' }
$manifest = Get-Content -LiteralPath "$Source\SHA256.json" -Raw | ConvertFrom-Json
if (@($manifest.PSObject.Properties).Count -ne 13) { throw 'Manifestul nu are 13 fisiere' }
foreach ($e in $manifest.PSObject.Properties) {
    if ((Get-FileHash -LiteralPath (Join-Path $Source $e.Name)).Hash -ine $e.Value) { throw "Hash diferit in pachet: $($e.Name)" }
    if ($e.Name -notin @('run_paw.ps1','install.ps1','gpt_pw.py') -and (Get-FileHash -LiteralPath (Join-Path $Bin $e.Name)).Hash -ine $e.Value) { throw "Difera de instalat: $($e.Name)" }
}
if ($manifest.'gpt_pw.py' -ine $GptHash) { throw 'gpt_pw.py din pachet nu e cel revizuit' }
if (Test-Path -LiteralPath "$Bin\gpt_pw.py") { throw 'gpt_pw.py exista deja in bin' }
if ((Get-FileHash -LiteralPath "$Bin\run_paw.ps1").Hash -ine $BaseRunPaw) { throw 'bin\run_paw.ps1 nu e baseline-ul v4.6.1' }
if ((Get-FileHash -LiteralPath "$Bin\install.ps1").Hash -ine $BaseInstall) { throw 'bin\install.ps1 nu e baseline-ul v4.6.1' }
if ((Get-FileHash -LiteralPath "$Bin\gemini_pw.py").Hash -ine $BaseGemini) { throw 'gemini_pw.py instalat nu e v4.6.7c: intai v4.6.7c' }
if ((Get-FileHash -LiteralPath "$Bin\cgpt_pw.py").Hash -ine $LegacyHash) { throw 'cgpt_pw.py schimbat' }
# diff ORDONAT, de citit (iesirea 1 a git = exista diferente, nu e eroare): trebuie sa fie exact diff-ul din PR
& $Git --no-pager diff --no-index -- "$Bin\install.ps1" "$Source\install.ps1"   # doar linia $files (+ gpt_pw.py)
& $Git --no-pager diff --no-index -- "$Bin\run_paw.ps1" "$Source\run_paw.ps1"   # doar liniile gpt / cop din PR
$ErrorActionPreference = 'Continue'    # unittest scrie pe stderr
& 'C:\Program Files\Python313\python.exe' -I "$Source\teste\test_gpt_pw.py"
$codA = $LASTEXITCODE
& 'C:\Program Files\Python313\python.exe' -I "$Source\teste\test_run_paw_gpt.py"
$codB = $LASTEXITCODE
& 'C:\Program Files\Python313\python.exe' -I "$Source\teste\test_run_paw_v46_pe_gpt.py"
$codC = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($codA -ne 0) { throw 'Testele gpt_pw.py au picat' }
if ($codB -ne 0) { throw 'Testele lansatorului (gpt) au picat' }
if ($codC -ne 0) { throw 'Probele de proces v4.6 pe gpt au picat' }
if ((Get-Content 'C:\Users\Gazpet-Ai\AppData\Roaming\npm\node_modules\@openai\codex\package.json' -Raw | ConvertFrom-Json).version -cne '0.162.0') { throw 'Codex npm nu mai e 0.162.0' }
Write-Host 'OK pas2 v4.6.9'
```

Asteptat: hash-urile de baza trec; diff-ul pe `install.ps1` = doar linia `$files`; pe `run_paw.ps1` = exact diff-ul din PR fata
de `bin` (antet v4.6.9, `$TOOLS` fara cop si cu gpt / gpt-inchide, `$GPTPW`, `VerificaCanalGpt`, `GptUrl`, registrul cu
parametru, validarea cop / gpt, ramurile `gpt-inchide` / `gpt`, `GptCod`). Testele: Edge headless LOCAL (fara retea, fara 9333)
- `test_gpt_pw.py` 104 OK, `test_run_paw_gpt.py` 20 OK, `test_run_paw_v46_pe_gpt.py` 6 OK (foloseste si folderul vecin
`run_paw_v46` din aceeasi livrare). Orice alta linie sau test picat = STOP.

## 3. Mentenanta (A)

Ruleaza inventarul din **v46 sect. 1** (procese / taskuri / servicii). Daca nu ruleaza niciun Paw, dezactiveaza taskul
`Edge CDP 9333 Copilot (Gazpet)` ca in v46 sect. 1 (Edge-ul pornit NU se inchide; gem si gpt il folosesc). Noteaza starile initiale.

## 4. Arhiva, Prepare, WFP vechi, Install (A)

0. In consola A, dupa pasul 1 si INAINTE de orice mutatie (v46 sect. 2 compara helperii WFP cu `$manifest.$name`, iar o
   variabila din consola N nu exista aici):

   ```powershell
   if ($ManifestHash -notmatch '^[A-Fa-f0-9]{64}$') { throw 'Pune hash-ul manifestului din raport' }
   if ((Get-FileHash -LiteralPath "$Source\SHA256.json").Hash -ine $ManifestHash) { throw 'Alt pachet' }
   $manifest = Get-Content -LiteralPath "$Source\SHA256.json" -Raw | ConvertFrom-Json
   if (@($manifest.PSObject.Properties).Count -ne 13) { throw 'Manifestul nu are 13 fisiere' }
   foreach ($e in $manifest.PSObject.Properties) {
       if ((Get-FileHash -LiteralPath (Join-Path $Source $e.Name)).Hash -ine $e.Value) { throw "Hash diferit in pachet: $($e.Name)" }
   }
   if ($manifest.'gpt_pw.py' -ine $GptHash) { throw 'gpt_pw.py din pachet nu e cel revizuit' }
   Write-Host 'OK manifest in consola A'
   ```
1. **v46 sect. 2** integral: marker cdx retras in `$Audit`, `old_bin_hashes.json`, Prepare (acum 13 fisiere + manifest), apoi
   eliminarea celor trei GUID-uri WFP Paw cu helperul copiat in `$Audit`.
2. **v46 sect. 3** integral (Install cu `-LegacyStartsStopped -LegacyHelperSha256 $LegacyHash`, fara
   `-UseExistingGitCredentialManager`). Asteptat: `Installed, NOT certified`, versiune 0.162.0, marker `False`.
3. **v46 sect. 3a**: Grant engine cu receipt NOU in `$Audit`. Asteptat `state=granted`, `added=false`. Apoi verificarea N
   `GetCdxBinding` din acelasi pas.

Apoi, in N:

```powershell
foreach ($e in $manifest.PSObject.Properties) { if ((Get-FileHash -LiteralPath (Join-Path $Bin $e.Name)).Hash -ine $e.Value) { throw "Dupa Install difera: $($e.Name)" } }
if ((Get-FileHash -LiteralPath "$Bin\cgpt_pw.py").Hash -ine $LegacyHash) { throw 'cgpt_pw.py schimbat la Install' }
& icacls.exe "$Bin\gpt_pw.py"    # mostenit din bin: Users doar citire + executie
```

## 5. Testul de canal gpt (N; cu "6.3 Astra Extra High"; trimite 1 mesaj real, de test)

Pana la marcaj, `run_paw.cmd gpt` refuza (`canal gpt nevalidat`). Testul ruleaza `gpt_pw.py` direct (fara lansator), doar
Razvan, cu Edge-ul de pe 9333 logat in ChatGPT.

```powershell
$Id = Get-Date -Format 'yyyyMMdd-HHmmss'
$B = "C:\Users\Public\paw-data\brief\canal-gpt-v469-$Id.md"
'Test de canal. Raspunde exact, pe o singura linie: PAW_OK' | Set-Content -LiteralPath $B -Encoding ASCII
& 'C:\Program Files\Python313\python.exe' -I "$Bin\gpt_pw.py" trimite $B 600 | Tee-Object -FilePath "C:\Users\Public\paw-data\out\canal-gpt-v469-$Id.log"
```

Asteptat: `GPT_MODEL: 6.3 Astra Extra High`, `TRIMIS (...)`, `=== RASPUNS ...`, raspunsul `PAW_OK`, ultima linie
`GPT_CHAT_URL https://chatgpt.com/c/<uuid>`; in ChatGPT apare UN singur chat nou cu mesajul de test; tabul nou s-a inchis.

Proba negativa (nimic nu trebuie sa plece): in ChatGPT schimba de mana efortul (ex. "6.3 Astra High"), apoi:

```powershell
& 'C:\Program Files\Python313\python.exe' -I "$Bin\gpt_pw.py" trimite $B 600
```

Asteptat: `GPT_EROARE model_gresit afisat: "6.3 Astra High", cerut: "6.3 Astra Extra High"`, niciun chat nou in istoric.
Pune la loc "6.3 Astra Extra High". Daca ambele trec, scrie marcajul (legat de hash-ul instalat):

```powershell
. "$Bin\cdx_security.ps1"
('CANAL_VALIDAT ' + (HashCdx "$Bin\gpt_pw.py") + ' ' + (Get-Date -Format s) + ' Razvan test canal v4.6.9') | Set-Content -LiteralPath 'C:\Users\Public\paw-data\gpt_canal_validat' -Encoding ASCII
```

## 6. Smoke prin lansator (N)

```powershell
$Id = Get-Date -Format 'yyyyMMdd-HHmmss'
$B = "C:\Users\Public\paw-data\brief\smoke-v469-$Id.md"
'Raspunde exact: PAW_TEST_OK' | Set-Content -LiteralPath $B -Encoding ASCII
$O = 'C:\Users\Public\paw-data\out'
& "$Bin\run_paw.cmd" gpt $B "$O\smoke-v469-gpt-$Id.log"
& "$Bin\run_paw.cmd" gpt $B "$O\smoke-v469-gpt-l1-$Id.log" astra:smoke-v469
& "$Bin\run_paw.cmd" gpt $B "$O\smoke-v469-gpt-l2-$Id.log" astra:smoke-v469
& "$Bin\run_paw.cmd" gpt-inchide smoke-v469 "$O\smoke-v469-gpt-inchide-$Id.log"
& "$Bin\run_paw.cmd" gpt $B "$O\smoke-v469-gpt-neg-$Id.log" gpt-6.3
& "$Bin\run_paw.cmd" cop $B "$O\smoke-v469-cop-$Id.log" 6ae06a05
& "$Bin\run_paw.cmd" jak $B "$O\smoke-v469-jak-$Id.log"
& "$Bin\run_paw.cmd" gem $B "$O\smoke-v469-gem-$Id.log" argon
```

Asteptat (ultima linie din fiecare log / consola): gpt `PAW_GATA` (raspuns PAW_TEST_OK, chat nou); l1 `PAW_GATA` (chat nou);
l2 `PAW_GATA` in ACEEASI conversatie ca l1 (aceeasi linie `GPT_CHAT_URL`); gpt-inchide `PAW_GATA` (`GPT_LUCRARE_INCHISA`);
neg `PAW_EROARE ... model/tinta nepermis(a) 'gpt-6.3' pentru gpt`; cop `PAW_EROARE ... canal retras 23.12.2026, foloseste gpt`
(pe consola; fara log); jak `PAW_GATA`; gem `PAW_GATA`.

Opriri (STOP, nu se ocolesc):
- `login_cerut` = Edge-ul de pe 9333 nu e logat in ChatGPT; `dom_vechi` / `editor_lipsa` / `editor_multiplu` / titluri negasite
  = pagina s-a schimbat: se reface calibrarea (pasul 0) si se corecteaza prin PR;
- `model_gresit` = modelul / efortul din ChatGPT nu e "6.3 Astra Extra High": se pune de mana, nu se schimba codul;
- `forma_necunoscuta` / `editor_continut_necunoscut` = in caseta sau langa ea e ceva nevazut la calibrare (atasament, pastila,
  buton nou, alt atribut) sau canalul inca necalibrat: nimic trimis; se verifica de mana ce e acolo, iar daca e un element
  obisnuit al paginii se reface pasul 0 si amprentele se corecteaza prin PR (doar `gpt_pw.py`);
- `trimitere_incerta` = Send apasat (sau eroare chiar in pasul care apasa), dar tura noua nu s-a vazut in 30 s sau nu arata
  exact brief-ul: NU se retrimite; tabul ramane deschis (`GPT_TAB_PASTRAT <url>`), omul verifica in ChatGPT ce a plecat; o
  lucrare cu eticheta incepe dupa asta un chat nou;
- `raspuns_necitit` / `timeout_raspuns` = mesajul a plecat, raspunsul nu e complet sau pagina a cerut logare / a schimbat
  conversatia in timpul raspunsului: tabul ramane deschis, se citeste de mana.

## 7. Recertificare cdx (A, apoi N; se poate face si in alta fereastra)

**v46 sect. 7, sect. 7a, sect. 7b** neschimbate: Run r6 nou, review `admin_review.json` (20 intrari, exceptia DNS #031 si riscul
parent apply_patch #032), Seal in max 24h, smoke cdx. Asteptat schema 7 / r6 / PASS / 20. Nu reutiliza `certificate-retired.json`.

## 8. Final (A)

Reactiveaza numai taskurile notate la pasul 3 (`Enable-ScheduledTask`). Taburile ChatGPT ale Copilotului vechi pot fi inchise
de mana (gpt nu le foloseste; isi deschide singur tabul).

## Rollback la v4.6.1 + v4.6.7c (NU v46 sect. 8)

`cdx_wfp.ps1` / `cdx_wfp.cs` si `gemini_pw.py` sunt identice inainte si dupa, deci filtrele WFP de la pasul 4 si markerul Gemini
raman valabile. Rollback-ul e doar swap-ul de `bin` (ca la v4.6.2), fara RemoveCdxWfp, fara Revoke engine.
`paw-data\lock_gpt`, `paw-data\gpt_canal_validat` si `paw-data\state\gpt_lucrari.json` pot ramane (fara efect in v4.6.1).

```powershell
# A, proces nou, numai dupa pasul 1 (variabilele); pasul 2 NU se ruleaza la rollback
. "$Bin\cdx_security.ps1"
$PAW_ROOT = $PawRoot
$paths = Get-Content -LiteralPath "$Audit\install_paths.json" -Raw | ConvertFrom-Json
$RetiredBin = [IO.Path]::GetFullPath([string]$paths.retired_bin)
if ((Split-Path $RetiredBin -Parent) -ine $PawRoot -or (Split-Path $RetiredBin -Leaf) -notmatch '^bin-retired-\d{8}-\d{6}-\d{4}$') { throw 'Tinta rollback invalida' }
[void](AssertCdxPath $RetiredBin)
$barrier = OpenCdxInstallBarrier $true
try {
    $marker = Join-Path $Bin 'cdx_sandbox_validat.json'
    if (Test-Path -LiteralPath $marker) {
        AssertCdxSingleFile $marker; AssertCdxAdminAcl $marker
        Move-Item -LiteralPath $marker -Destination ("$Audit\certificate-v469-retired-" + [guid]::NewGuid().ToString('N') + '.json')
    }
    if (Test-Path -LiteralPath "$RetiredBin\cdx_sandbox_validat.json") { throw 'Marker in bin vechi; nu restaura automat' }
    AssertCdxAdminAcl $RetiredBin
    AssertCdxHashes (GetCdxTreeHashes $RetiredBin) (Get-Content -LiteralPath "$Audit\old_bin_hashes.json" -Raw | ConvertFrom-Json)
    $FailedBin = Join-Path $PawRoot ('bin-audit-rollback-' + [guid]::NewGuid().ToString('N'))
    if ([IO.Path]::GetFullPath($Bin) -ine 'C:\ProgramData\Gazpet\Paw\bin') { throw 'Cale bin invalida' }
    Move-Item -LiteralPath $Bin -Destination $FailedBin
    try { Move-Item -LiteralPath $RetiredBin -Destination $Bin }
    catch { Move-Item -LiteralPath $FailedBin -Destination $Bin; throw }
} finally { $barrier.Dispose() }
```

Apoi in N, proces nou, dupa pasul 1: blocul `GetCdxBinding` din v46 sect. 3a (trebuie sa treaca), apoi:

```powershell
$Id = Get-Date -Format 'yyyyMMdd-HHmmss'
$B = "C:\Users\Public\paw-data\brief\smoke-v469-rollback-$Id.md"
'Raspunde exact: PAW_TEST_OK' | Set-Content -LiteralPath $B -Encoding ASCII
& "$Bin\run_paw.cmd" jak $B "C:\Users\Public\paw-data\out\smoke-v469-rb-jak-$Id.log"
& "$Bin\run_paw.cmd" gem $B "C:\Users\Public\paw-data\out\smoke-v469-rb-gem-$Id.log" argon
& "$Bin\run_paw.cmd" gpt $B "C:\Users\Public\paw-data\out\smoke-v469-rb-gpt-$Id.log"
```

Asteptat: jak `PAW_GATA`; gem `PAW_GATA`; gpt `PAW_EROARE ... cine necunoscut 'gpt'`. Dupa rollback cdx ramane NECERTIFICAT
(`certificate-retired.json` din `$Audit` nu se restaureaza automat): Run / Seal nou (v46 sect. 7) sau decizie separata.

**Install esuat la pasul 4.2:** installerul reface singur swap-ul si sterge filtrul pe care l-a pus, deci `bin` ramane cel vechi,
dar filtrele WFP Paw lipsesc (scoase la 4.1) si cdx e indisponibil; jak / gem merg. STOP, pastreaza `$Audit\install.log`, fara
reincercari improvizate.

## Limite cunoscute (declarate)

- Pagina ChatGPT nu a fost citita de agent (nicio conexiune la 9333 din sesiunea de cod); forma vine din constatarile chat-ului
  din 23.12 si din textul capturat atunci. De aceea pasul 0 (calibrare, doar citire) e obligatoriu inainte de instalare.
- Titlurile turelor ("You said:" / "ChatGPT said:") sunt recunoscute doar daca sunt ascunse vizual (clasa sr-only, 1x1 px). Un
  paragraf vizibil cu acelasi text (ex. in raspuns) nu numara ca tura.
- Formularul casetei trebuie sa aiba EXACT una dintre structurile calibrate (amprenta de la pasul 0): orice element, atribut
  (si `style`, exact), stare de camp (valoare, fisiere, bifa, optiuni selectate), continut / imagine din CSS (cu numele
  proprietatii; inclusiv pe ::before / ::after / ::marker si pe formularul insusi), shadow root deschis si tot ce e in el,
  `<template>`, desen svg sau text (exact, cu spatiile) in plus / lipsa / schimbat = refuz, vizibil sau ascuns. Separat raman
  semnele generice de atasament (img / video / canvas / iframe, `data-testid` cu attachment / file-tile, "Remove...", campuri de
  fisier cu fisiere). Caseta: radacina ei intra in amprenta; continutul ei doar P / BR / SPAN / DIV editabile, iar dupa scriere
  fiecare element din ea (tag + atribute + clase exacte + CSS generat) = unul calibrat. Limite ramase (risc de
  acceptat explicit de Razvan): un atasament tinut doar in memoria aplicatiei (fara NICIO urma in formular); continutul unui
  shadow root INCHIS; un element pus in afara formularului casetei (ex. un panou separat al paginii); o regula din foaia de stil
  a paginii care schimba doar aspectul (culori, chenare, dimensiuni) fara continut sau imagine. Dupa Send, un semn de atasament
  oriunde in tura mesajului nostru opreste rularea (`trimitere_incerta`). Proba manuala cu fisier de la pasul 0 ramane
  obligatorie.
- Textul se compara pe forma canonica (randuri, indentare, spatii interioare; se ignora doar randurile goale si spatiile de la
  capat de rand) plus tot textul casetei fara spatii (prinde text ascuns). Daca editorul real schimba textul (ex. transforma
  `1. ` in lista), rularea e refuzata (`text_neintrat`), nu trimisa altfel.
- De la Send pana la rezultat, o singura urmarire verifica fiecare citire: logat, aceeasi conversatie (la chat nou prima
  `/c/<uuid>` vazuta dupa Send, apoi doar aceea), exact tura noastra, cel mult un raspuns nou, fara atasamente in mesajul nostru.
  Raspunsul se considera gata dupa 5 citiri identice CONSECUTIVE la 2 s, toate fara buton Stop, urmate de o verificare finala
  (mesajul nostru arata tot brief-ul, raspunsul neschimbat, aceeasi conversatie). Limita: la chat nou, daca aplicatia ar muta
  pagina pe ALTA conversatie inainte sa apara url-ul celei noi, iar aceea ar avea exact un mesaj identic cu brief-ul, cele doua
  nu se pot deosebi.
- Din tura se scot butoanele si barele de unelte (Copy / Retry / "Show more" / "Thought for ..."). Unde un buton sta langa text,
  textul se citeste dupa regulile de afisare ale browserului: in `pre` / cod randurile, indentarea si spatiile raman exact; un
  element bloc sta pe randul lui. Antetul "Thought / Worked for ..." de pe prima linie se scoate; pastilele de surse (ex.
  `cnsc.ro +1`) raman daca nu sunt butoane.
- "Show more" se apasa doar in tura STRICTA a mesajului nostru (cel mai mic bloc care contine titlul si mesajul), o singura data,
  in acelasi apel cu verificarea conversatiei si a turelor. Atasamentele mesajului se cauta pe toata tura lui, nu doar acolo.
- Ultima verificare si click-ul pe Send sunt in acelasi apel JavaScript; intre ele nu ruleaza nimic din pagina. Dupa click,
  confirmarea vine doar din pagina (tura noua); ChatGPT poate totusi respinge mesajul ulterior (ex. limita de mesaje) - atunci
  raspunsul nu vine si rularea se termina cu `timeout_raspuns`, fara retrimitere.
- gem si gpt au lock-uri separate si pot rula in paralel in acelasi Edge (gem pe tabul Gemini, gpt pe tabul lui nou).
- `cdx_security.ps1` (lista fisierelor sensibile verificate la rularile cdx) nu include `gpt_pw.py`: nu a fost atins, ca sa nu
  schimbe inca un fisier cdx; `bin` are oricum ACL admin. Se poate adauga la urmatoarea schimbare cdx.
