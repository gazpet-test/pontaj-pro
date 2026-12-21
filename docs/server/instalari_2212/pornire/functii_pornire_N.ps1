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
  $ac = @($t.Actions)
  $script = if ($Nume -eq $SarcinaBlocare) { 'blocheaza_ecran.ps1' } else { 'porneste_tot.ps1' }
  $asteptat = Get-ArgSarcina (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') (Join-Path $DosarInstalat $script)
  if ($ac.Count -ne 1 -or [string]$ac[0].Execute -ne (Join-Path $env:SystemRoot 'System32\conhost.exe') -or [string]$ac[0].Arguments -cne $asteptat) { throw "sarcina '$Nume': actiunea difera" }
}

# Starea unei sarcini dupa repornire: @{ ruleaza; ultima; cod }.
function Get-RulareSarcina([string]$Nume) {
  $t = Get-SarcinaRadacina $Nume
  if (-not $t) { return $null }
  $i = $t | Get-ScheduledTaskInfo
  @{ stare = [string]$t.State; ultima = $i.LastRunTime; cod = [int64]$i.LastTaskResult }
}
