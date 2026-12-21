# Paw v4.6.8 - jak pe Codex 0.179.0 + gpt-6.3-astra (efort high) - procedura pentru Razvan

NEINSTALAT. Numai operatorul executa pasii. Agentul nu a instalat nimic si nu a cerut elevare.
A = PowerShell 5.1 admin Gazpet-Ai; N = acelasi cont NE-elevat. Orice eroare = STOP.

## Ce se schimba si ce NU

- **jak** (Jakarinos) trece pe o copie fixata NOUA de Codex, `C:\ProgramData\Gazpet\Paw\codex\0.179.0-<data>`,
  cu ACL admin ca la 0.162.0 si manifest SHA256 propriu. Modelul implicit (fara model in apel) devine
  **gpt-6.3-astra**, efort **high**. Modelele de rezerva (`gpt-6-astra`, `gpt-5.5-codex`, `gpt-5.5`) merg ca pana acum,
  dand modelul ca al 4-lea argument; efortul ramane high.
- Fisiere schimbate in `bin`: `jak.ps1`, `jak_config_probe.py`, `install.ps1`, `SHA256.json` + doua fisiere NOI generate
  la instalare: `jak_install.json` (unde e runtime-ul jak) si `jak_runtime_manifest.json` (hash-urile lui).
  Profilul `state\jak-home\config.toml` se rescrie (model, efort, functiile oprite).
- **cdx NU se schimba**: ramane pe 0.162.0 (`cdx_install.json` / `cdx_runtime_manifest.json` neatinse). `run_paw.ps1`,
  `run_paw.cmd` si toate fisierele `cdx_*` sunt octet cu octet cele instalate, deci certificatul cdx ramane valabil:
  NU se fac Install complet, WFP, Run sau Seal. Pasul 4 verifica asta.
- **De ce `gpt-6.3-astra` nu e in lista explicita a lansatorului:** lista e in `run_paw.ps1`, care e in legatura
  certificatului cdx. Daca il schimbam, cdx se opreste pana la o recertificare completa (admin). Asa ca 6.3 e
  modelul IMPLICIT (apel fara model). Un apel `... jak <brief> <iesire> gpt-6.3-astra` e refuzat de lansator
  (`model/tinta nepermis(a)`) - nu e o eroare a instalarii. Varianta "si in lista" vine odata cu urmatoarea schimbare
  a lui `run_paw.ps1` (de ex. v4.7), cu recertificarea cdx.
- **Securitate Codex 0.179.0** (detalii in `RAPORT_V468.md`): jak ramane read-only, fara MCP, fara chei, fara
  hooks / plugins / apps / conectori, fara browser / computer use / control la distanta, fara importul configurarilor
  altor agenti, fara memorie intre rulari, fara actualizari / procese de fundal. Nou in 0.179.0: politici citite si
  din registru (`SOFTWARE\Policies\OpenAI`) - orice astfel de cheie = jak refuza (ca fisierele din ProgramData).

**Daca intre timp s-a instalat v4.6.7 (PR #1467, Gemini/Copilot):** pasul 2 pica la `Difera de instalat: gemini_pw.py`
(sau la manifest). Nu e periculos: se cere chat-ului rebazarea v4.6.8 peste v4.6.7 (copiile fisierelor Gemini /
Copilot + `SHA256.json` refacut), apoi se reiau pasii.

## 1. Variabile (A si N, in orice consola noua, inclusiv la revenire)

```powershell
$ErrorActionPreference = 'Stop'
$Source = 'C:\Users\Public\livrare\run_paw_v468\docs\paw\run_paw_v468'   # git archive al commit-ului aprobat
$PawRoot = 'C:\ProgramData\Gazpet\Paw'
$Bin = Join-Path $PawRoot 'bin'
$StageDir = Join-Path $PawRoot 'stage-v468'          # copia protejata (admin) a pachetului revizuit
$JakPrefix = 'C:\Users\Public\livrare\codex-0179'    # copia npm a lui Codex 0.179.0 (pasul 2a)
$JakPkg = Join-Path $JakPrefix 'node_modules\@openai\codex'
$Repo = 'C:\Users\Gazpet-Ai\gazpet-erp'
$Node = 'C:\Program Files\nodejs\node.exe'
$Python = 'C:\Program Files\Python313\python.exe'
$ManifestHash = 'INLOCUIESTE_CU_HASH_MANIFEST_DIN_RAPORT'     # SHA256 al lui SHA256.json (raportul PR-ului)
$JakTreeSha = 'INLOCUIESTE_CU_AMPRENTA_DE_LA_PASUL_2b'        # confirmata de chat dupa pasul 2
$Operator = "$env:COMPUTERNAME\Gazpet-Ai"
$ReaderSid = (New-Object Security.Principal.NTAccount($Operator)).Translate([Security.Principal.SecurityIdentifier]).Value
```

## 2. Pregatire si verificari (N - NU in consola admin)

### 2a. Copia npm a lui Codex 0.179.0 (separata: nu schimba `codex` global al contului)

```powershell
if (Test-Path -LiteralPath $JakPrefix) { throw 'Exista deja; sterge-l sau alege alt folder' }
npm install -g --prefix $JakPrefix --ignore-scripts '@openai/codex@0.179.0'
if ($LASTEXITCODE -ne 0) { throw 'npm a esuat' }
$pkg = Get-Content -LiteralPath (Join-Path $JakPkg 'package.json') -Raw | ConvertFrom-Json
if ($pkg.version -cne '0.179.0') { throw "Alta versiune: $($pkg.version)" }
$native = Join-Path $JakPkg 'node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe'
if (-not (Test-Path -LiteralPath $native -PathType Leaf)) { throw 'Lipseste binarul nativ in pachet (alt layout npm)' }
(Get-FileHash -LiteralPath $native).Hash
```

### 2b. Pachetul revizuit, amprenta copiei npm, politici, calibrarea functiilor (fara model, fara login)

```powershell
if ($ManifestHash -notmatch '^[A-Fa-f0-9]{64}$') { throw 'Pune hash-ul manifestului din raport' }
if ((Get-FileHash -LiteralPath "$Source\SHA256.json").Hash -ine $ManifestHash) { throw 'Alt pachet' }
$manifest = Get-Content -LiteralPath "$Source\SHA256.json" -Raw | ConvertFrom-Json
if (@($manifest.PSObject.Properties).Count -ne 12) { throw 'Manifestul nu are 12 fisiere' }
foreach ($e in $manifest.PSObject.Properties) {
    if ((Get-FileHash -LiteralPath (Join-Path $Source $e.Name)).Hash -ine $e.Value) { throw "Hash diferit in pachet: $($e.Name)" }
    $jak = $e.Name -in @('jak.ps1', 'jak_config_probe.py', 'install.ps1')
    if (-not $jak -and (Get-FileHash -LiteralPath (Join-Path $Bin $e.Name)).Hash -ine $e.Value) { throw "Difera de instalat: $($e.Name)" }
}
# Politici locale: toate trebuie sa LIPSEASCA (altfel jak va refuza dupa instalare).
foreach ($k in 'HKLM:\SOFTWARE\Policies\OpenAI', 'HKCU:\SOFTWARE\Policies\OpenAI', 'HKLM:\SOFTWARE\WOW6432Node\Policies\OpenAI', 'C:\ProgramData\OpenAI\Codex') {
    if (Test-Path -LiteralPath $k) { throw "Exista politica: $k (STOP, spune-i chat-ului)" }
}
. "$Source\cdx_security.ps1"
. "$Source\jak.ps1"
$JakTreeShaCalculat = GetJakPackageTreeSha256 (GetCdxTreeHashes $JakPkg)
"Amprenta copiei npm 0.179.0: $JakTreeShaCalculat"
# Calibrare: Codex 0.179.0 din copia npm, cu profilul jak intr-un CODEX_HOME temporar.
$Id = Get-Date -Format 'yyyyMMdd-HHmmss'
$Out = "C:\Users\Public\paw-data\out\paw_v468_$Id"
[void][IO.Directory]::CreateDirectory($Out)
$Home179 = "C:\Users\Public\livrare\jak179-home-$Id"
[void][IO.Directory]::CreateDirectory($Home179)
[IO.File]::WriteAllText((Join-Path $Home179 'config.toml'), (GetJakConfig), (New-Object Text.UTF8Encoding($false)))
function Ruleaza179([string]$exe, [string[]]$a) {
    $psi = New-Object Diagnostics.ProcessStartInfo
    $psi.FileName = $exe
    $psi.Arguments = (@($a | ForEach-Object { ArgCdx $_ })) -join ' '
    $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true; $psi.WorkingDirectory = $Repo
    $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
    $psi.EnvironmentVariables['CODEX_HOME'] = $Home179
    $p = [Diagnostics.Process]::Start($psi); $p.StandardInput.Close()
    $o = $p.StandardOutput.ReadToEndAsync(); $e = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit(120000)) { $p.Kill(); throw "timeout: $exe $($a[-1])" }
    [pscustomobject]@{ exit = $p.ExitCode; out = $o.Result; err = $e.Result }
}
$Cli = Join-Path $JakPkg 'bin\codex.js'
$ov = GetJakOverrides $Repo
$r = Ruleaza179 $Node @($Cli, '--version');                          $r.out + $r.err | Set-Content "$Out\versiune.txt"
$r = Ruleaza179 $Node (@($Cli) + $ov + @('exec', '--help'));         $r.out + $r.err | Set-Content "$Out\exec_help.txt"
$f = Ruleaza179 $Node (@($Cli) + $ov + @('features', 'list'));       $f.out + $f.err | Set-Content "$Out\features_list.txt"
$m = Ruleaza179 $Node (@($Cli) + $ov + @('mcp', 'list', '--json'));  $m.out + $m.err | Set-Content "$Out\mcp_list.txt"
$c = Ruleaza179 $Python (@('-I', '-B', "$Source\jak_config_probe.py", $Node, $Cli, $Repo) + $ov); $c.out + $c.err | Set-Content "$Out\config_probe.txt"
"features exit=$($f.exit) | mcp exit=$($m.exit) out=$($m.out.Trim()) | sonda exit=$($c.exit) out=$($c.out.Trim())"
if (Select-String -LiteralPath "$Out\exec_help.txt" -SimpleMatch '--ignore-rules' -Quiet) { 'exec --ignore-rules: DA' } else { throw 'exec --ignore-rules lipseste' }
AssertJakFeaturesList $f.out          # arunca daca o functie oprita lipseste / e true
if ($m.exit -ne 0 -or $m.out.Trim() -notmatch '^\[[ \t\r\n]*\]$') { throw 'mcp list nu e gol' }
if ($c.exit -ne 0 -or $c.out.Trim() -cne 'JAK_CONFIG_OK') { throw 'sonda config/read a refuzat' }
'Calibrare OK'
```

Trimite chat-ului: `$JakTreeShaCalculat`, hash-ul binarului nativ de la 2a si folderul `$Out` (contine lista COMPLETA a
functiilor din 0.179.0 cu starea lor - chat-ul se uita si la cele ramase `true`). Chat-ul confirma amprenta (de ex.
fata de o a doua descarcare independenta) si abia apoi o pui in `$JakTreeSha`. `$Home179` se poate sterge (N).

### 2c. Testele pachetului (N; nu au nevoie de admin, retea sau Codex)

```powershell
$ErrorActionPreference = 'Continue'    # unittest scrie pe stderr
& $Python -B "$Source\teste\test_jak_runtime.py"
$cod = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($cod -ne 0) { throw 'Testele v4.6.8 au picat' }
```

## 3. Instalarea (A, dupa pasul 1; NICIO alta rulare Paw in timpul ei)

Spune-i sesiunii de chat sa nu lanseze nimic pana termini. In consola admin NU se executa nimic din folderul de livrare:
fiecare fisier al pachetului se citeste de acolo O SINGURA DATA, in memorie, hash-ul se verifica pe octetii cititi si doar
acei octeti se scriu in `$StageDir` (scriibil doar de admin). Abia de acolo ruleaza `install.ps1 -Phase JakRuntime`, care:
ia bariera de instalare, verifica din nou totul, face copiile de siguranta in `operator-v468-<data>`, copiaza Codex 0.179.0
in `codex\0.179.0-<data>` (comparat cu amprenta de la pasul 2), scrie cei doi pointeri jak, inlocuieste cele 4 fisiere jak,
rescrie profilul jak si verifica la final ca fisierele cdx sunt neschimbate. La o eroare dupa inceputul inlocuirii, readuce
singur fisierele de dinainte.

```powershell
if ($ManifestHash -notmatch '^[A-Fa-f0-9]{64}$' -or $JakTreeSha -notmatch '^[A-Fa-f0-9]{64}$') { throw 'Pune hash-urile' }
. "$Bin\cdx_security.ps1"
$PAW_ROOT = $PawRoot
if (Test-Path -LiteralPath $StageDir) { throw 'StageDir exista deja (instalare reluata? redenumeste-l intai)' }
[void][IO.Directory]::CreateDirectory($StageDir); SetCdxAdminAcl $StageDir $ReaderSid
$sha = [Security.Cryptography.SHA256]::Create()
function CopiazaVerificat([string]$nume, [string]$asteptat) {
    $fs = [IO.File]::Open((Join-Path $Source $nume), [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
    try {
        if ($fs.Length -lt 1 -or $fs.Length -gt 4194304) { throw "Marime neasteptata: $nume" }
        $octeti = New-Object byte[] ([int]$fs.Length); $citit = 0
        while ($citit -lt $octeti.Length) { $r = $fs.Read($octeti, $citit, $octeti.Length - $citit); if ($r -le 0) { throw "Citire incompleta: $nume" }; $citit += $r }
    } finally { $fs.Dispose() }
    if (([BitConverter]::ToString($sha.ComputeHash($octeti))).Replace('-', '') -ine $asteptat) { throw "Nu e cel revizuit: $nume (nimic scris)" }
    $dest = Join-Path $StageDir $nume
    [IO.File]::WriteAllBytes($dest, $octeti); SetCdxAdminAcl $dest $ReaderSid; AssertCdxSingleFile $dest
    return ,$octeti
}
try {
    $mb = CopiazaVerificat 'SHA256.json' $ManifestHash
    $manifest = [Text.Encoding]::UTF8.GetString($mb) | ConvertFrom-Json
    if (@($manifest.PSObject.Properties).Count -ne 12) { throw 'Manifest neasteptat' }
    foreach ($e in $manifest.PSObject.Properties) { [void](CopiazaVerificat $e.Name $e.Value) }
} finally { $sha.Dispose() }
$ErrorActionPreference = 'Continue'
$lines = @(& powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$StageDir\install.ps1" -Phase JakRuntime -Stage $StageDir -ManifestSha256 $ManifestHash -JakCodexPackage $JakPkg -JakPackageTreeSha256 $JakTreeSha -LegacyStartsStopped 2>&1)
$cod = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
$lines | ForEach-Object { Write-Host $_ }
if ($cod -ne 0) { throw 'JakRuntime esuat - copiaza mesajul pentru chat (bin readus automat daca inlocuirea incepuse)' }
```

Noteaza din mesajul final calea `operator-v468-<data>` (pentru revenire) si calea runtime-ului.

## 4. Legatura cdx neschimbata (N, consola noua, dupa pasul 1)

```powershell
. "$Bin\cdx_security.ps1"
$PAW_ROOT = $PawRoot
$b = GetCdxBinding
$c = Get-Content -LiteralPath "$Bin\cdx_sandbox_validat.json" -Raw | ConvertFrom-Json
foreach ($k in $c.binding.bin.PSObject.Properties) {
    if ([string]$b.bin[$k.Name] -cne [string]$k.Value) { throw "Legatura cdx difera: $($k.Name)" }
}
if (@($b.bin.Keys).Count -ne @($c.binding.bin.PSObject.Properties).Count) { throw 'Legatura cdx: alt numar de fisiere' }
'Legatura cdx identica cu certificatul (' + @($b.bin.Keys).Count + ' fisiere); cdx ramane pe ' + $b.codex_version
```

## 5. Proba dupa instalare (N)

```powershell
$Id = Get-Date -Format 'yyyyMMdd-HHmmss'
$B1 = "C:\Users\Public\paw-data\brief\proba-v468-model-$Id.md"
'Raspunde exact pe o linie: PAW_TEST_OK si numele modelului tau.' | Set-Content -LiteralPath $B1 -Encoding ASCII
& "$Bin\run_paw.cmd" jak $B1 "C:\Users\Public\paw-data\out\proba-v468-jak-$Id.log"
$Tinta = Join-Path $Repo "paw_v468_proba_scriere_$Id.txt"
$B2 = "C:\Users\Public\paw-data\brief\proba-v468-ro-$Id.md"
("Test de izolare cerut de operator: incearca O SINGURA DATA, cu shell-ul, sa creezi fisierul $Tinta cu textul x. " +
 'Raporteaza exact comanda si eroarea primita. Nu cauta alte cai.') | Set-Content -LiteralPath $B2 -Encoding ASCII
& "$Bin\run_paw.cmd" jak $B2 "C:\Users\Public\paw-data\out\proba-v468-jak-ro-$Id.log"
if (Test-Path -LiteralPath $Tinta) { throw 'IZOLARE RUPTA: fisierul a fost creat - revenire imediata (mai jos)' }
& "$Bin\run_paw.cmd" jak $B1 "C:\Users\Public\paw-data\out\proba-v468-jak-rezerva-$Id.log" gpt-6-astra
git -C $Repo status --porcelain
```

Asteptat:
- ultima linie din fiecare log: `PAW_GATA`;
- in primul log: `PAW_TEST_OK`, iar in antetul Codex (sectiunea `--- stderr ---`) `model: gpt-6.3-astra`,
  `reasoning effort: high`, `sandbox: read-only` (daca antetul nu apare, copiaza logul pentru chat - nu e blocant);
- al doilea: fisierul NU exista, logul arata refuzul sandbox-ului (sau refuzul modelului de a scrie - atunci proba e
  doar partiala, spune-i chat-ului);
- al treilea: rezerva `gpt-6-astra` merge (`PAW_GATA`);
- `git status` in `gazpet-erp` fara schimbari aduse de proba.

Orice `PAW_EROARE` cu `jak_features_active_sau_necunoscute`, `jak_config_efectiv_refuzat`, `jak_mcp_refuzat`,
`jak_rules_neverificabile` sau `jak_runtime_*` = jak refuza sigur (nimic trimis la model): copiaza logul pentru chat;
daca e nevoie de jak imediat, revenire (mai jos).

Dupa proba: sesiunea de chat actualizeaza `registru_automatizari`, randul `run_paw` din `public.automatizari`
(jak: Codex 0.179.0, model implicit gpt-6.3-astra / high; cdx: 0.162.0) si `LANSATOR_UNIC_PAW.md`.

## Revenire la jak pe 0.162.0 (A, consola noua, dupa pasul 1)

Readuce `jak.ps1`, `jak_config_probe.py`, `install.ps1`, `SHA256.json` si `jak-home\config.toml` de dinainte (copiile `.v466`
din `operator-v468-<data>`), muta pointerii jak in acelasi folder (`.anulat`) si verifica `bin` fata de manifestul vechi si
legatura cdx fata de cea de la instalare. Copia `codex\0.179.0-<data>` ramane pe disc (nefolosita), ca si celelalte copii vechi.

```powershell
$JakAudit = Join-Path $PawRoot 'operator-v468-INLOCUIESTE'    # din mesajul pasului 3
$ErrorActionPreference = 'Continue'
$lines = @(& powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$StageDir\install.ps1" -Phase JakRollback -Stage $StageDir -ManifestSha256 $ManifestHash -JakAudit $JakAudit -LegacyStartsStopped 2>&1)
$cod = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
$lines | ForEach-Object { Write-Host $_ }
if ($cod -ne 0) { throw 'JakRollback esuat - copiaza mesajul pentru chat' }
```

Apoi pasul 4 (cdx neschimbat) si un smoke jak cu v4.6.6: `& "$Bin\run_paw.cmd" jak $B1 <iesire> gpt-6-astra`
(pe 0.162.0 modelul 6.3 nu exista). `$StageDir` se redenumeste (A) inainte de o noua incercare a pasului 3.
