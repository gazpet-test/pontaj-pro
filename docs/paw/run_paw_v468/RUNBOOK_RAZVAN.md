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
- **Runda 2 (dupa review):** inainte de fiecare rulare jak, sonda citeste de la Codex TOATA configuratia efectiva si
  de unde vine fiecare valoare; orice valoare in plus / alta (politica de aprobare, sandbox, furnizor de modele,
  profil, instructiuni etc.) sau orice strat de configurare din afara profilului jak (proiect, administrat, MDM)
  = jak refuza. Skills sunt oprite si inventariate (Codex trebuie sa raporteze zero skills), iar pe disc jak refuza
  daca gaseste skills / instructiuni / config de proiect in locurile din care Codex le-ar incarca. Exceptie declarata:
  `AGENTS.md` din radacina `gazpet-erp` (versionat, e contextul echipei pentru Jakarinos).
- **Runda 3 (dupa review):** (1) jak refuza si `AGENTS.md` / `AGENTS.override.md` / `.agents` din ORICE folder de
  deasupra repo-ului (de ex. `C:\Users\Gazpet-Ai\AGENTS.md`); exceptia ramane doar `AGENTS.md` din radacina repo-ului.
  (2) Sonda cere dovada de provenienta pentru FIECARE valoare efectiva: fiecare are o origine, originea numeste exact
  un strat raportat (acelasi nume si aceeasi versiune), iar stratul contine exact acea valoare; o lista de origini goala
  sau incompleta = refuz. (3) `Install` complet nu mai are parametrul `-CdxCodexVersion`: cdx e fixat pe 0.162.0 in cod
  (alt pachet = refuz; parametrul vechi e respins de PowerShell inainte sa ruleze ceva).
- **Runda 8 (forma reala a lui 0.179.0, dupa pasul 2b rulat pe 28.12):** sonda nu mai cere "nimic in afara profilului":
  compara configuratia efectiva cu un instantaneu EXACT al valorilor implicite din 0.179.0 (cheie, tip, valoare; null =
  nesetat), iar orice abatere ramane refuz. Valorile profilului jak si tot ce difera de instantaneu cer in continuare
  origine. 12 functii pornite implicit, fara efect asupra uneltelor lui jak, sunt acum oprite; restul functiilor pornite
  sunt o lista exacta. Proiectul nu mai e trimis din linia de comanda (crea o dublura).
- **Runda 9 (deciziile lui Razvan, 28.12.2026):** `daemon_updates` (pornita in 0.179.0 orice am pune in profil) e
  ACCEPTATA, doar ea si doar exact cum o arata binarul azi (`stable true`); orice alta forma (oprita, alt stadiu, de doua
  ori, lipsa) sau orice alta functie pornita in plus = jak refuza. `daemon_auto_start` ramane obligatoriu oprita.
  Shell-ul lui jak nu mai porneste ca "login" (`allow_login_shell = false` in profil si in linia de comanda; `true` = refuz).
  Unealta de sub-agenti a modelului ramane DECIZIE DESCHISA (dovezile in `RAPORT_V468.md`, runda 9), fara schimbare de cod.
- **Instalarea si revenirea nu mai lasa nimic pe jumatate:** `bin` nou se pregateste complet ALATURI si se
  verifica, apoi se schimba dintr-o data (redenumirea folderului); la orice eroare totul revine singur. Revenirea
  se poate relua oricand pana reuseste.

**Baza (r7, 28.12.2026): Gemini v4.6.7c (PR #1493, `6208C95C...`), instalat pe 28.12.** Cu alta versiune Gemini in `bin`, pasul 2
pica la `Difera de instalat: gemini_pw.py` (si `JakRuntime` la `jak_delta_nepermis: gemini_pw.py`): nu e periculos, nimic schimbat.
Orice alta versiune Paw instalata intre timp = rebazare ceruta chat-ului, apoi se reiau pasii.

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
$ov = GetJakOverrides                 # r8: fara proiect in linia de comanda (vine doar din config.toml)
$r = Ruleaza179 $Node @($Cli, '--version');                          $r.out + $r.err | Set-Content "$Out\versiune.txt"
$r = Ruleaza179 $Node (@($Cli) + $ov + @('exec', '--help'));         $r.out + $r.err | Set-Content "$Out\exec_help.txt"
$f = Ruleaza179 $Node (@($Cli) + $ov + @('features', 'list'));       $f.out + $f.err | Set-Content "$Out\features_list.txt"
$m = Ruleaza179 $Node (@($Cli) + $ov + @('mcp', 'list', '--json'));  $m.out + $m.err | Set-Content "$Out\mcp_list.txt"
AssertJakNoExternalContent $Home179 $Repo    # garda pe disc, ca la fiecare rulare jak (inainte)
$c = Ruleaza179 $Python (@('-I', '-B', "$Source\jak_config_probe.py", $Node, $Cli, $Repo) + $ov); $c.out + $c.err | Set-Content "$Out\config_probe.txt"
AssertJakNoExternalContent $Home179 $Repo    # si dupa (Codex nu a creat skills / hooks / plugins in home)
"features exit=$($f.exit) | mcp exit=$($m.exit) out=$($m.out.Trim()) | sonda exit=$($c.exit) out=$($c.out.Trim())"
if (Select-String -LiteralPath "$Out\exec_help.txt" -SimpleMatch '--ignore-rules' -Quiet) { 'exec --ignore-rules: DA' } else { throw 'exec --ignore-rules lipseste' }
# r8/r9: lista trebuie sa fie EXACT instantaneul (oprite = false, aliasurile absente cu canonica false, pornite = exact
# GetJakFeaturesTrue, daemon_updates = exact "stable true", decizia A din 28.12). Orice refuz = STOP.
AssertJakFeaturesList $f.out
if ($m.exit -ne 0 -or $m.out.Trim() -notmatch '^\[[ \t\r\n]*\]$') { throw 'mcp list nu e gol' }
if ($c.exit -ne 0 -or $c.out.Trim() -cne 'JAK_CONFIG_OK') { throw "sonda a refuzat: $($c.out.Trim()) (motivul = cheia / stratul; trimite-l chat-ului)" }
'Calibrare OK'
```

Probe NEGATIVE pe binarul real (aceeasi consola; fiecare trebuie sa fie REFUZATA, altfel STOP si spune-i chat-ului).
Arata ca sonda refuza abaterile in Codex 0.179.0 real, nu doar in testele cu configuratii sintetice:

```powershell
function Sonda179([string]$cwd, [string[]]$extra) {
    $ovx = (GetJakOverrides) + $extra
    (Ruleaza179 $Python (@('-I', '-B', "$Source\jak_config_probe.py", $Node, $Cli, $cwd) + $ovx)).out.Trim()
}
$neg = [ordered]@{}
# (a) o valoare implicita (null = nesetat) pusa: diferita de instantaneul 0.179.0
$neg.cheie = Sonda179 $Repo @('-c', 'model_reasoning_summary="detailed"')
# (a2) r8: o valoare implicita schimbata, un alias pus true, o functie oprita repornita, proiectul dublat din r7
$neg.implicit = Sonda179 $Repo @('-c', 'include_apps_instructions=false')
$neg.alias = Sonda179 $Repo @('-c', 'features.codex_hooks=true')
$neg.functie = Sonda179 $Repo @('-c', 'features.goals=true')
$neg.dublura = Sonda179 $Repo @('-c', ('projects."' + $Repo.Replace('\', '\\') + '".trust_level="untrusted"'))
# (a3) r9: shell-ul "login" repornit din linia de comanda (profilul il fixeaza false)
$neg.login_shell = Sonda179 $Repo @('-c', 'allow_login_shell=true')
# (b) un skill pus in home-ul jak: Codex il raporteaza, sonda refuza (si garda pe disc)
$sk = Join-Path $Home179 'skills\proba-paw'
[void][IO.Directory]::CreateDirectory($sk)
[IO.File]::WriteAllText((Join-Path $sk 'SKILL.md'), "---`nname: proba-paw`ndescription: proba`n---`nproba`n")
$neg.skill = Sonda179 $Repo @()
try { AssertJakNoExternalContent $Home179 $Repo; $neg.skill_disc = 'NEREFUZAT' } catch { $neg.skill_disc = $_.Exception.Message }
Remove-Item -LiteralPath (Join-Path $Home179 'skills\proba-paw') -Recurse -Force
# (c) config de proiect (.codex) intr-un repo de proba: stratul "project" = refuz
$RepoProba = "C:\Users\Public\livrare\jak179-repo-$Id"
[void][IO.Directory]::CreateDirectory((Join-Path $RepoProba '.git'))
[void][IO.Directory]::CreateDirectory((Join-Path $RepoProba '.codex'))
[IO.File]::WriteAllText((Join-Path $RepoProba '.codex\config.toml'), "model_verbosity = `"high`"`n")
$neg.proiect = Sonda179 $RepoProba @()
try { AssertJakNoExternalContent $Home179 $RepoProba; $neg.proiect_disc = 'NEREFUZAT' } catch { $neg.proiect_disc = $_.Exception.Message }
# (d) runda 3: AGENTS.md intr-un folder DE DEASUPRA unui repo de proba (fara .codex): garda pe disc refuza
$ParinteProba = "C:\Users\Public\livrare\jak179-parinte-$Id"
[void][IO.Directory]::CreateDirectory((Join-Path $ParinteProba 'repo\.git'))
[IO.File]::WriteAllText((Join-Path $ParinteProba 'AGENTS.md'), "proba`n")
try { AssertJakNoExternalContent $Home179 (Join-Path $ParinteProba 'repo'); $neg.parinte_disc = 'NEREFUZAT' } catch { $neg.parinte_disc = $_.Exception.Message }
$neg | ConvertTo-Json | Set-Content "$Out\probe_negative.txt"
$neg
foreach ($k in 'cheie', 'skill', 'implicit', 'alias', 'functie', 'dublura', 'login_shell') { if ($neg[$k] -notmatch '^JAK_CONFIG_REFUZAT ') { throw "Proba negativa $k NU a fost refuzata: STOP" } }
if ($neg.login_shell -cne 'JAK_CONFIG_REFUZAT allow_login_shell') { throw "Proba login_shell refuzata cu alt motiv: $($neg.login_shell) (STOP, spune-i chat-ului)" }
# proiect: refuz (stratul "project" e raportat) SAU OK (Codex nu incarca deloc config-ul unui proiect netrusted;
# daca l-ar fi incarcat, model_verbosity ar fi fost refuzat ca cheie in plus). Orice alt text = STOP.
if ($neg.proiect -notmatch '^JAK_CONFIG_(REFUZAT [a-z_]+|OK)$') { throw 'Proba negativa proiect: raspuns neasteptat, STOP' }
foreach ($k in 'skill_disc', 'proiect_disc', 'parinte_disc') { if ($neg[$k] -notmatch 'jak_continut_extern_refuzat') { throw "Garda pe disc nu a refuzat ($k): STOP" } }
'Probe negative OK'
```

Asteptat (r9): `cheie` si `implicit` = `JAK_CONFIG_REFUZAT valoare_implicita`, `alias` si `functie` =
`JAK_CONFIG_REFUZAT features`, `dublura` = `JAK_CONFIG_REFUZAT projects`, `login_shell` = `JAK_CONFIG_REFUZAT allow_login_shell`,
`skill` = `JAK_CONFIG_REFUZAT skills`, `proiect` =
`JAK_CONFIG_REFUZAT strat_nepermis` (sau `JAK_CONFIG_OK`, vezi comentariul), `skill_disc`, `proiect_disc` si
`parinte_disc` = `jak_continut_extern_refuzat`. Daca
`Calibrare OK` NU apare din cauza sondei (de ex. `JAK_CONFIG_REFUZAT valoare_implicita` / `cheie_in_plus` / `cheie_lipsa` /
`requirements` pe profilul curat), NU continua: trimite motivul chat-ului (alt binar sau alta forma decat instantaneul
0.179.0 din sonda = runda noua, nu ocolire).
La fel pentru `origine_lipsa` / `origine_strat` / `origine_valoare` / `origine_in_plus` / `origine_ambigua` pe profilul
curat: forma raspunsului `origins` din 0.179.0 difera de cea asteptata = runda noua (sonda refuza, nu trece).
Daca garda pe disc refuza deja la calibrare (`jak_continut_extern_refuzat` pe `$Repo`), cauta `AGENTS.md` /
`AGENTS.override.md` / `.agents` in `C:\Users\Gazpet-Ai`, `C:\Users`, `C:\` si spune-i chat-ului (nu le sterge tu).

Trimite chat-ului: `$JakTreeShaCalculat`, hash-ul binarului nativ de la 2a si folderul `$Out` (contine lista COMPLETA a
functiilor din 0.179.0 cu starea lor - chat-ul se uita si la cele ramase `true` - si `probe_negative.txt`). Chat-ul
confirma amprenta (de ex. fata de o a doua descarcare independenta) si abia apoi o pui in `$JakTreeSha`. `$Home179`,
`$RepoProba` si `$ParinteProba` se pot sterge (N).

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
ia bariera de instalare, verifica din nou totul, salveaza in `operator-v468-<data>` starea de dinainte (config-ul jak si
amprenta COMPLETA a lui `bin`), pregateste ALATURI un `bin` nou complet (`bin-staged-v468-<data>` = copia lui `bin` + cele
4 fisiere jak + cei doi pointeri) si Codex 0.179.0 intr-un folder `codex\partial-...` care devine `codex\0.179.0-<data>`
doar dupa verificarea completa (fata de amprenta de la pasul 2). Abia apoi schimba `bin` dintr-o data (doua redenumiri
de folder: cel vechi ramane ca `bin-retired-v468-<data>`) si inlocuieste config-ul jak printr-o singura operatie.
La orice eroare readuce singur totul (bin, config) si sterge folderele noi; mesajul spune `totul readus ... (verificat)`.
Daca apare `REVENIRE AUTOMATA INCOMPLETA`: nu porni lansatoarele, ruleaza Revenirea (mai jos) - se poate relua.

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

## 4. Certificatul cdx ramane valid (N, consola noua, dupa pasul 1)

Ruleaza EXACT verificarea pe care o face lansatorul inainte de fiecare rulare cdx (`GetCdxAuthorization` din `cdx.ps1`
instalat): legatura COMPLETA recalculata acum (fisierele din `bin`, `git.exe`, filtrele WFP, ACL-urile `auth.json` si ale
home-ului cdx, manifestul si `node.exe` din runtime-ul 0.162.0, versiunea, identitatea, izolarea) comparata camp cu camp cu
cea din `cdx_sandbox_validat.json`, plus campurile certificatului (rezultat PASS, 20 de probe, politica de valabilitate,
reteaua, patch-ul parinte) si contul ne-elevat.

```powershell
. "$Bin\cdx_security.ps1"
$PAW_ROOT = $PawRoot
. "$Bin\cdx.ps1"                     # doar definitii de functii (GitCdx, GetCdxAuthorization, RuleazaCdx)
if (Test-Path -LiteralPath "$Bin\cdx_certification_permit.json") { throw 'Permis de certificare prezent (certificare in curs): STOP' }
$b = GetCdxBinding                   # legatura completa, recalculata acum
$CdxInstall = Get-Content -LiteralPath "$Bin\cdx_install.json" -Raw | ConvertFrom-Json
$c = Get-Content -LiteralPath "$Bin\cdx_sandbox_validat.json" -Raw | ConvertFrom-Json
AssertCdxHashes $b $c.binding        # TOATE campurile legaturii, nu doar `bin`
[void](GetCdxAuthorization $b)       # validarea completa a certificatului, ca la fiecare rulare cdx
'Certificat cdx VALID; legatura identica pe toate campurile (' + (@($b.Keys) -join ', ') + '); cdx pe ' + $b.codex_version
```

Orice eroare (`cdx_hash_set_mismatch`, `cdx_sandbox_unverified`, `cdx_certificate_*`, `cdx_network_*`, `cdx_wrong_identity`)
= certificatul cdx NU mai e valid: Revenire (mai jos) si mesajul la chat.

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

Orice `PAW_EROARE` cu `jak_features_active_sau_necunoscute`, `jak_config_efectiv_refuzat <motiv>`, `jak_mcp_refuzat`,
`jak_rules_neverificabile`, `jak_continut_extern_refuzat` sau `jak_runtime_*` = jak refuza sigur (nimic trimis la model): copiaza logul pentru chat;
daca e nevoie de jak imediat, revenire (mai jos).

Dupa proba: sesiunea de chat actualizeaza `registru_automatizari`, randul `run_paw` din `public.automatizari`
(jak: Codex 0.179.0, model implicit gpt-6.3-astra / high; cdx: 0.162.0) si `LANSATOR_UNIC_PAW.md`.

## Revenire la jak pe 0.162.0 (A, consola noua, dupa pasul 1)

Pune inapoi `bin`-ul de dinainte INTREG (`bin-retired-v468-<data>`, verificat fata de amprenta salvata la instalare) prin
redenumiri de folder (`bin`-ul v4.6.8 ramane ca `bin-anulat-v468-<data>`), readuce `jak-home\config.toml` dintr-o singura
operatie, verifica `bin` fata de manifestul vechi si legatura cdx fata de cea de la instalare, apoi sterge folderele noi ale
acestei instalari (`codex\0.179.0-<data>`, eventualele `bin-staged-v468-*` / `codex\partial-*`). Daca e intrerupta sau da
eroare, se ruleaza din nou aceeasi comanda: continua de unde a ramas (si dupa o instalare esuata). Daca `bin` a fost schimbat
de altceva dupa instalare (de ex. alta versiune Paw), refuza fara sa atinga nimic: mesajul la chat. Daca instalarea a fost
oprita brusc inainte sa schimbe ceva (de ex. fereastra inchisa), aceeasi comanda doar sterge resturile din audit si scrie
`Nimic de revenit`; daca auditul arata o instalare mai avansata fara amprenta ei, refuza fara sa stearga nimic: mesajul la chat.

```powershell
$JakAudit = Join-Path $PawRoot 'operator-v468-INLOCUIESTE'    # din mesajul pasului 3
$ErrorActionPreference = 'Continue'
$lines = @(& powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$StageDir\install.ps1" -Phase JakRollback -Stage $StageDir -ManifestSha256 $ManifestHash -JakAudit $JakAudit -LegacyStartsStopped 2>&1)
$cod = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
$lines | ForEach-Object { Write-Host $_ }
if ($cod -ne 0) { throw 'JakRollback esuat - copiaza mesajul pentru chat' }
```

Apoi pasul 4 (certificatul cdx valid) si un smoke jak pe baza de dinainte (v4.6.7c): `& "$Bin\run_paw.cmd" jak $B1 <iesire> gpt-6-astra`
(pe 0.162.0 modelul 6.3 nu exista). `$StageDir` se redenumeste (A) inainte de o noua incercare a pasului 3.
