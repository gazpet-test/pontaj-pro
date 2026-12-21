# functii_pornire_N.ps1 - functii comune pentru pasii NE-elevati ai pornirii automate (install / dezinstalare sarcini, probe). ASCII.
# Se incarca dupa comun_N.ps1 si variabile_pornire.ps1.

# Argumentele sarcinii: conhost --headless powershell.exe ... -File "<script>" (fara fereastra; forma din README #1466).
function Get-ArgSarcina([string]$Ps, [string]$Script) {
  '--headless "{0}" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{1}"' -f $Ps, $Script
}

function Get-SarcinaRadacina([string]$Nume) {
  @(Get-ScheduledTask -TaskPath '\' -ErrorAction Stop | Where-Object { $_.TaskName -eq $Nume }) | Select-Object -First 1
}

# Dosarul instalat: exact fisierele revizuite (hash) si ACL doar-admin (proprietar admin, niciun scriitor ne-admin). Doar citire.
function Assert-AclDoarAdmin([string]$p) {
  $admini = @('S-1-5-18', 'S-1-5-32-544', 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')
  $x = Get-Item -LiteralPath $p -Force
  if ($x.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "legatura (reparse point): $p" }
  $acl = Get-Acl -LiteralPath $p
  if ($admini -notcontains $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value) { throw "proprietar ne-admin: $p" }
  $scriere = [int][Security.AccessControl.FileSystemRights]::Write -bor [int][Security.AccessControl.FileSystemRights]::Delete -bor [int][Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [int][Security.AccessControl.FileSystemRights]::ChangePermissions -bor [int][Security.AccessControl.FileSystemRights]::TakeOwnership -bor 0x10000000 -bor 0x40000000
  foreach ($r in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
    if ($r.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) { continue }
    if ($r.AccessControlType -eq 'Allow' -and ([int]$r.FileSystemRights -band $scriere) -and $admini -notcontains $r.IdentityReference.Value) { throw "scriitor ne-admin pe $p" }
  }
}
function Assert-PornireInstalata {
  if (-not (Test-Path -LiteralPath $DosarInstalat -PathType Container)) { throw "$DosarInstalat nu exista: intai instaleaza_pornire_ADMIN.ps1" }
  Assert-AclDoarAdmin $DosarInstalat
  $f = [ordered]@{ 'pornire_lib.ps1' = $HashPornireLib; 'porneste_tot.ps1' = $HashPornesteTot; 'verifica_pornire.ps1' = $HashVerificaPornire; 'blocheaza_ecran.ps1' = $HashBlocheazaEcran; 'inventar.ps1' = $HashInventar; 'componente.json' = $ConfigHash }
  $gasite = @(Get-ChildItem -LiteralPath $DosarInstalat -Force | ForEach-Object { $_.Name } | Sort-Object)
  if (($gasite -join '|') -cne (@($f.Keys | Sort-Object) -join '|')) { throw ('continut neasteptat in ' + $DosarInstalat + ': ' + ($gasite -join ', ')) }
  foreach ($n in $f.Keys) {
    $p = Join-Path $DosarInstalat $n
    Assert-AclDoarAdmin $p
    if ((Get-Sha $p) -ne $f[$n]) { throw "$n instalat nu e cel revizuit" }
  }
  J "  $DosarInstalat`: 6 fisiere revizuite, ACL doar-admin"
}

# Sarcina noua exact cum a fost ceruta: contul, Interactive, Limited, un declansator la logarea contului, actiunea conhost cu scriptul.
function Assert-SarcinaNoua([string]$Nume) {
  $t = Get-SarcinaRadacina $Nume
  if (-not $t) { throw "sarcina '$Nume' lipseste" }
  if ([string]$t.State -eq 'Disabled') { throw "sarcina '$Nume' e dezactivata" }
  if ([string]$t.Principal.UserId -notmatch ('(^|\\)' + [regex]::Escape($Operator) + '$')) { throw "sarcina '$Nume': alt cont ($($t.Principal.UserId))" }
  if ([string]$t.Principal.LogonType -ne 'Interactive' -or [string]$t.Principal.RunLevel -ne 'Limited') { throw "sarcina '$Nume': $($t.Principal.LogonType) / $($t.Principal.RunLevel) (asteptat Interactive / Limited)" }
  $tr = @($t.Triggers)
  if ($tr.Count -ne 1 -or $tr[0].CimClass.CimClassName -ne 'MSFT_TaskLogonTrigger' -or -not $tr[0].Enabled) { throw "sarcina '$Nume': declansatorul nu e 'la logare'" }
  if ([string]$tr[0].UserId -notmatch ('(^|\\)' + [regex]::Escape($Operator) + '$')) { throw "sarcina '$Nume': declansatorul e pentru alt cont" }
  # r2 (Jakarinos r1 P2): si temporizarea / limitele promise - blocarea fara intarziere, limita 2 min; pornirea la +2 min, limita 45 min,
  # StartWhenAvailable; ambele o singura instanta
  $e = $Nume -eq $SarcinaBlocare
  $del = [string]$tr[0].Delay
  if ($e -and $del -and $del -ne 'PT0S') { throw "sarcina '$Nume': are intarziere $del (blocarea trebuie sa fie imediata)" }
  if (-not $e -and $del -ne 'PT2M') { throw "sarcina '$Nume': intarzierea e '$del', asteptat PT2M" }
  $lim = if ($e) { 'PT2M' } else { 'PT45M' }
  if ([string]$t.Settings.ExecutionTimeLimit -ne $lim) { throw "sarcina '$Nume': limita '$($t.Settings.ExecutionTimeLimit)', asteptat $lim" }
  if ([string]$t.Settings.MultipleInstances -ne 'IgnoreNew') { throw "sarcina '$Nume': MultipleInstances '$($t.Settings.MultipleInstances)'" }
  if (-not $t.Settings.Enabled) { throw "sarcina '$Nume': setarile o dezactiveaza" }
  if (-not $e -and -not $t.Settings.StartWhenAvailable) { throw "sarcina '$Nume': StartWhenAvailable lipseste" }
  $ac = @($t.Actions)
  $script = if ($e) { 'blocheaza_ecran.ps1' } else { 'porneste_tot.ps1' }
  $asteptat = Get-ArgSarcina (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') (Join-Path $DosarInstalat $script)
  if ($ac.Count -ne 1 -or [string]$ac[0].Execute -ne (Join-Path $env:SystemRoot 'System32\conhost.exe') -or [string]$ac[0].Arguments -cne $asteptat) { throw "sarcina '$Nume': actiunea difera" }
}

# Iesirea JSON a lui verifica_pornire.ps1 -Json, validata pe structura (r2, Jakarinos r1 P1): versiune 2, fara "eroare", stare in
# OK / LIPSA / NECUNOSCUT si = codul de iesire, exact cate o intrare pe componenta din config, fiecare cu stare valida.
# Intoarce @{ stare; rele = id-urile obligatorii care nu sunt OK }. Orice abatere = exceptie (NECUNOSCUT, nu OK).
function Test-JsonVerifica($Linii, $Cod, [int]$NrComponente) {
  $text = ($Linii | ForEach-Object { [string]$_ }) -join "`n"
  try { $o = $text | ConvertFrom-Json } catch { throw 'verifica_pornire -Json: iesire care nu e JSON' }
  if ($null -eq $o -or $o.PSObject.Properties.Name -contains 'eroare') { throw ('verifica_pornire -Json: eroare: ' + $(if ($o) { $o.eroare } else { 'iesire goala' })) }
  if ($o.versiune -ne 2) { throw 'verifica_pornire -Json: versiune neasteptata' }
  $stari = @('OK', 'LIPSA', 'NECUNOSCUT')
  if ($stari -notcontains [string]$o.stare) { throw "verifica_pornire -Json: stare '$($o.stare)'" }
  $codAsteptat = @{ 'OK' = 0; 'LIPSA' = 1; 'NECUNOSCUT' = 2 }[[string]$o.stare]
  if ($Cod -ne $codAsteptat) { throw "verifica_pornire -Json: codul $Cod nu corespunde starii $($o.stare)" }
  $c = @($o.componente)
  if ($c.Count -ne $NrComponente) { throw "verifica_pornire -Json: $($c.Count) componente, asteptat $NrComponente" }
  foreach ($x in $c) { if ($stari -notcontains [string]$x.stare) { throw "verifica_pornire -Json: componenta $($x.id) are starea '$($x.stare)'" } }
  @{ stare = [string]$o.stare; rele = @($c | Where-Object { $_.obligatoriu -and $_.stare -ne 'OK' } | ForEach-Object { '{0}={1}' -f $_.id, $_.stare }) }
}

# Starea unei sarcini dupa repornire: @{ ruleaza; ultima; cod }.
function Get-RulareSarcina([string]$Nume) {
  $t = Get-SarcinaRadacina $Nume
  if (-not $t) { return $null }
  $i = $t | Get-ScheduledTaskInfo
  @{ stare = [string]$t.State; ultima = $i.LastRunTime; cod = [int64]$i.LastTaskResult }
}
