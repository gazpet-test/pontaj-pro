# Review artifact. Run explicitly as administrator; never from an agent task.
[CmdletBinding()]
param([ValidateSet('Prepare','Install','JakRuntime','JakRollback')][string]$Phase='Prepare',
 [Parameter(Mandatory=$true)][string]$Stage,
 [Parameter(Mandatory=$true)][string]$ManifestSha256,
 [string]$CodexPackage='C:\Users\Gazpet-Ai\AppData\Roaming\npm\node_modules\@openai\codex',
 [string]$JakCodexPackage,
 [string]$JakPackageTreeSha256,
 [string]$JakAudit,
 [string]$NodeExe='C:\Program Files\nodejs\node.exe',
 [string]$Reader='Gazpet-Ai',
 [switch]$UseExistingGitCredentialManager,
 [switch]$LegacyStartsStopped,
 [string]$LegacyHelperSha256)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'cdx_security.ps1')
$PAW_ROOT='C:\ProgramData\Gazpet\Paw';$Destination=Join-Path $PAW_ROOT 'bin'
$files=@('run_paw.cmd','run_paw.ps1','cdx.ps1','cdx_security.ps1','certifica_cdx.ps1','cdx_wfp.ps1','cdx_wfp.cs','cdx_wfp_engine.ps1','gemini_pw.py','jak.ps1','jak_config_probe.py','install.ps1')
# Fisierele legate de certificatul cdx (GetCdxBinding) + certificatul: JakRuntime / JakRollback nu le ating.
$cdxBound=@('run_paw.cmd','run_paw.ps1','cdx.ps1','cdx_security.ps1','certifica_cdx.ps1','cdx_wfp.ps1','cdx_wfp.cs','cdx_wfp_engine.ps1','cdx_install.json','cdx_runtime_manifest.json','cdx_sandbox_validat.json')
$Stage=AssertCdxPath $Stage
# r3 (Jakarinos r2, P2): versiunea cdx e o CONSTANTA a pachetului revizuit, nu un parametru: Install complet
# accepta doar 0.162.0 (versiunea certificata). Alta versiune cdx = pachet nou + review + recertificare.
function GetCdxPinnedVersion { return '0.162.0' }
function AssertCdxInstallPackage($pkg) {
 if($pkg.name -cne '@openai/codex' -or $pkg.version -cne (GetCdxPinnedVersion)){throw ('Codex package/version invalid (cdx fixat pe '+(GetCdxPinnedVersion)+')')}
}
function GetLegacyHelperPlan([string]$destination,[string]$expectedHash) {
 # BEFORE changing any ancestor ACL: never turn an untrusted old helper into trusted code.
 # Only cgpt_pw.py is an unshipped dependency. All other old files stay out of incoming.
 $destination=AssertCdxPath $destination
 $helper=Join-Path $destination 'cgpt_pw.py'
 if(-not(Test-Path -LiteralPath $helper)){
  if($expectedHash){throw 'Legacy helper hash supplied but cgpt_pw.py missing'}
  return $null
 }
 if($expectedHash -notmatch '^[A-Fa-f0-9]{64}$'){throw 'Review cgpt_pw.py first; explicit -LegacyHelperSha256 required'}
 foreach($p in @((Split-Path (Split-Path $destination)),(Split-Path $destination),$destination,$helper)){AssertCdxAdminAcl $p}
 AssertCdxSingleFile $helper
 if((HashCdx $helper) -ine $expectedHash){throw 'Legacy helper does not match reviewed hash'}
 return [pscustomobject]@{name='cgpt_pw.py';source=$helper;sha256=$expectedHash.ToUpperInvariant();sddl=(Get-Acl -LiteralPath $helper).Sddl}
}
function CopyLegacyHelper($plan,[string]$incoming) {
 if(-not $plan){return}
 if($plan.name -cne 'cgpt_pw.py' -or (Split-Path $plan.source -Leaf) -cne 'cgpt_pw.py'){throw 'Legacy helper outside allowlist'}
 $again=GetLegacyHelperPlan (Split-Path $plan.source) $plan.sha256
 if(-not $again -or $again.sddl -cne $plan.sddl){throw 'Legacy helper ACL changed after review'}
 $dest=Join-Path (AssertCdxPath $incoming) 'cgpt_pw.py'
 if(Test-Path -LiteralPath $dest){throw 'Legacy destination already exists'}
 Copy-Item -LiteralPath $plan.source -Destination $dest
 AssertCdxSingleFile $dest
 if((HashCdx $dest) -cne $plan.sha256 -or (HashCdx $plan.source) -cne $plan.sha256){throw 'Legacy helper changed during copy'}
}
function ProtectLegacyHelperPlan($plan,[string]$readerSid) {
 if(-not $plan){return $null}
 $before=GetLegacyHelperPlan (Split-Path $plan.source) $plan.sha256
 if($before.sddl -cne $plan.sddl){throw 'Legacy helper ACL changed before protection'}
 SetCdxAdminAcl $plan.source $readerSid
 return GetLegacyHelperPlan (Split-Path $plan.source) $plan.sha256
}
function VerifyStage($root) {
 $m=Join-Path $root 'SHA256.json';AssertCdxSingleFile $m
 if((HashCdx $m) -ne $ManifestSha256){throw 'Untrusted or changed manifest'}
 $manifest=Get-Content -LiteralPath $m -Raw|ConvertFrom-Json
 foreach($n in $files){$f=Join-Path $root $n;AssertCdxSingleFile $f;if((HashCdx $f) -ne $manifest.$n){throw ('Runtime mismatch: '+$n)}}
}
if($Phase -eq 'Prepare') {
 VerifyStage $PSScriptRoot
 if(Test-Path -LiteralPath $Stage){throw 'Stage already exists'}
 [void][IO.Directory]::CreateDirectory($Stage)
 foreach($n in ($files+@('SHA256.json'))){Copy-Item -LiteralPath (Join-Path $PSScriptRoot $n) -Destination $Stage}
 VerifyStage $Stage
 Write-Output 'Prepared only. No installation, account, auth or certificate created.';exit
}
$me=New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if(-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Administrator required'}
if(-not $LegacyStartsStopped){throw 'Stop legacy starts in maintenance window; v4.3 has no installation barrier'}
[void](AssertCdxPath $PAW_ROOT);AssertCdxSingleFile $NodeExe
$readerSid=(New-Object Security.Principal.NTAccount($Reader)).Translate([Security.Principal.SecurityIdentifier]).Value
if($Phase -eq 'Install') {
 VerifyStage $Stage
 [void](AssertCdxPath $CodexPackage)
 # v4.6.8: jak are runtime separat; un Install complet il instaleaza si pe el (altfel jak ar ramane fara runtime).
 if(-not $JakCodexPackage -or $JakPackageTreeSha256 -notmatch '^[A-Fa-f0-9]{64}$'){throw 'Install cere -JakCodexPackage si -JakPackageTreeSha256 (runtime-ul jak, v4.6.8)'}
 # Exact source tree before and after copy: no dependencies outside this npm package accepted.
 $source=GetCdxTreeHashes $CodexPackage;$nodeHash=HashCdx $NodeExe
 $pkg=Get-Content -LiteralPath (Join-Path $CodexPackage 'package.json') -Raw|ConvertFrom-Json
 # cdx ramane pe versiunea certificata; o alta versiune cdx = decizie separata + recertificare.
 AssertCdxInstallPackage $pkg
 $native=Join-Path $CodexPackage 'node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin\codex.exe'
 if(-not(Test-Path -LiteralPath $native -PathType Leaf)){throw 'Bundled native Codex missing; refusing external module resolution'}
}
function AssertLegacyInventory($processes,$tasks,$services) {
 # Direct launchers + named Paw wrappers. Unknown indirect launchers still require maintenance.
 $pattern='(?i)(run_paw|gemini_pw|copilot_pw|certifica_cdx|paw-data|Gazpet[\\/]Paw)'
 foreach($p in $processes){if($p.ProcessId -ne $PID -and $p.CommandLine -match $pattern){throw 'Active Paw process; no installation performed'}}
 foreach($t in $tasks){
  $actionText=($t.Actions|ForEach-Object { $_.Execute+' '+$_.Arguments+' '+$_.WorkingDirectory }) -join ' '
  if(($t.TaskPath+' '+$t.TaskName+' '+$actionText) -match $pattern){
   if($t.State -ne 'Disabled' -or $t.Settings.Enabled -ne $false){throw 'Paw scheduled task must be disabled AND stopped'}
  }
 }
 foreach($s in $services){if(($s.Name+' '+$s.DisplayName+' '+$s.PathName) -match $pattern){
  if($s.State -ne 'Stopped' -or $s.StartMode -ne 'Disabled'){throw 'Paw service must be disabled AND stopped'}
 }}
}
function AssertNoPawProcesses {
 # Enumeration failures are fatal; the switch alone is NEVER sufficient.
 $processes=@(Get-CimInstance Win32_Process -ErrorAction Stop)
 $tasks=@(Get-ScheduledTask -ErrorAction Stop)
 $services=@(Get-CimInstance Win32_Service -ErrorAction Stop)
 AssertLegacyInventory $processes $tasks $services
}

# --- v4.6.8: doar runtime-ul jak (Codex 0.179.0), FARA Install complet / WFP / recertificare cdx ---
$jakRestoreNames=@('jak.ps1','jak_config_probe.py','install.ps1','SHA256.json')
function AssertNoPawLaunchers {
 # Ca la instalarile usoare v4.6.4-v4.6.6: niciun lansator, client Paw sau Codex din Paw pornit.
 $pattern='(?i)(run_paw|gemini_pw|cgpt_pw|certifica_cdx|jak-home|Gazpet[\\/]Paw[\\/]codex)'
 foreach($p in @(Get-CimInstance Win32_Process -ErrorAction Stop)){if($p.ProcessId -ne $PID -and $p.CommandLine -match $pattern){throw 'Active Paw process; no installation performed'}}
}
function GetCdxBoundHashes {
 $h=[ordered]@{}
 foreach($n in $cdxBound){$p=Join-Path $Destination $n;if(Test-Path -LiteralPath $p){AssertCdxSingleFile $p;$h[$n]=HashCdx $p}else{$h[$n]='ABSENT'}}
 return $h
}
function PrepareJakStage {
 # Pachetul revizuit e stabilizat (ACL admin) INAINTE de verificare; nimic din el nu ruleaza inainte.
 foreach($e in @(GetCdxTree $Stage)){SetCdxAdminAcl $e.FullName $readerSid};SetCdxAdminAcl $Stage $readerSid
 VerifyStage $Stage
 $m=Get-Content -LiteralPath (Join-Path $Stage 'SHA256.json') -Raw|ConvertFrom-Json
 if(@($m.PSObject.Properties).Count -ne $files.Count){throw 'Manifest: alt numar de fisiere'}
 return $m
}
function AssertJakLists {
 if((@(GetJakDeltaFiles)+@('SHA256.json') -join '|') -cne ($jakRestoreNames -join '|')){throw 'Lista fisierelor jak difera intre jak.ps1 si install.ps1'}
 foreach($n in $jakRestoreNames){if($cdxBound -ccontains $n){throw ('Delta jak atinge legatura cdx: '+$n)}}
}
if($Phase -eq 'JakRuntime') {
 if(-not $JakCodexPackage -or $JakPackageTreeSha256 -notmatch '^[A-Fa-f0-9]{64}$'){throw 'JakRuntime cere -JakCodexPackage si -JakPackageTreeSha256'}
 AssertNoPawLaunchers
 $barrier=OpenCdxInstallBarrier $true
 $id=Get-Date -Format 'yyyyMMdd-HHmmss-ffff'
 $audit=Join-Path $PAW_ROOT ('operator-v468-'+$id)
 $touched=$false;$done=$false
 try {
  AssertNoPawLaunchers
  $manifest=PrepareJakStage
  # Codul de instalare / revenire = jak.ps1 din pachetul revizuit (Stage, admin, hash verificat).
  . (Join-Path $Stage 'jak.ps1')
  AssertJakLists
  # Tot ce NU e jak trebuie sa fie exact ce e instalat (cdx, lansator, Gemini): altfel pachetul e pe alta baza.
  AssertJakDelta $manifest $Stage $Destination
  foreach($n in @('jak_install.json','jak_runtime_manifest.json')){if(Test-Path -LiteralPath (Join-Path $Destination $n)){throw ('Exista deja '+$n+' (instalare reluata? vezi JakRollback)')}}
  $cdxBefore=GetCdxBoundHashes
  $jakConfig=Join-Path $PAW_ROOT 'state\jak-home\config.toml'
  AssertCdxAdminAcl $jakConfig;AssertCdxSingleFile $jakConfig
  if(Test-Path -LiteralPath $audit){throw 'Audit exista deja'}
  [void][IO.Directory]::CreateDirectory($audit);SetCdxAdminAcl $audit $readerSid
  WriteCdxJson (Join-Path $audit 'cdx_inainte.json') $cdxBefore;SetCdxAdminAcl (Join-Path $audit 'cdx_inainte.json') $readerSid
  $touched=$true
  # r2: bin nou pregatit ALATURI + runtime in folder partial, verificate complet, apoi comutare prin redenumiri
  # si config.toml prin File.Replace (InstallJakBin, jak.ps1). Nicio copiere fisier cu fisier in bin-ul activ.
  InstallJakBin $PAW_ROOT $Destination $Stage $audit $id $JakCodexPackage $NodeExe $JakPackageTreeSha256 $readerSid
  VerifyStage $Destination
  $runtime=(GetJakRuntime $Destination).exe
  $cdxAfter=GetCdxBoundHashes
  if(($cdxBefore|ConvertTo-Json -Compress) -cne ($cdxAfter|ConvertTo-Json -Compress)){throw 'Legatura cdx schimbata'}
  $done=$true
  Write-Output ('jak pe Codex '+(GetJakCodexVersion)+'. Runtime: '+(Split-Path $runtime -Parent)+'; audit (pentru revenire): '+$audit+'. cdx neatins.')
 } finally {
  try {
   if($touched -and -not $done){
    # Aceeasi functie ca JakRollback (reluabila): bin vechi, config vechi, folderele noi sterse.
    try {RestoreJakState $PAW_ROOT $Destination $audit $id $readerSid;Write-Output ('Esec: totul readus la starea de dinainte (verificat). Audit: '+$audit)}
    catch {Write-Output ('REVENIRE AUTOMATA INCOMPLETA ('+$_.Exception.Message+'). Orice stare intermediara e refuzata de jak (bin complet + config nepotrivit). NU porni lansatoarele; ruleaza JakRollback -JakAudit '+$audit+' (reluabil) si trimite mesajul chat-ului.')}
   }
  } finally {$barrier.Dispose()}
 }
 exit
}
if($Phase -eq 'JakRollback') {
 if(-not $JakAudit){throw 'JakRollback cere -JakAudit <C:\ProgramData\Gazpet\Paw\operator-v468-...>'}
 $audit=AssertCdxPath $JakAudit
 if((Split-Path $audit -Parent) -ine $PAW_ROOT -or (Split-Path $audit -Leaf) -cnotmatch '^operator-v468-\d{8}-\d{6}-\d{4}$'){throw 'JakAudit invalid'}
 $id=(Split-Path $audit -Leaf).Substring('operator-v468-'.Length)
 AssertNoPawLaunchers
 $barrier=OpenCdxInstallBarrier $true
 try {
  AssertNoPawLaunchers
  # Codul de revenire = jak.ps1 din pachetul revizuit (Stage), nu din bin (bin poate fi in oricare stare).
  [void](PrepareJakStage)
  . (Join-Path $Stage 'jak.ps1')
  AssertJakLists
  AssertCdxAdminAcl $audit
  if(-not(Test-Path -LiteralPath (Join-Path $audit 'bin_inainte.json'))){
   # r5 (Jakarinos r4, P2): instalare oprita brusc INAINTE de marker = bin, config si runtime neatinse; raman cel mult
   # resturile din audit (copia config, temporarul markerului). Aceeasi functie ca la revenirea completa le sterge
   # (urme de dupa marker fara marker = refuz, nimic sters). Nu citeste cdx_inainte.json (poate fi scris pe jumatate).
   RestoreJakState $PAW_ROOT $Destination $audit $id $readerSid
   Write-Output ('Nimic de revenit: instalarea s-a oprit inainte sa schimbe bin / config.toml; resturile din audit (daca erau) sterse. Audit: '+$audit)
  } else {
  $cdxBeforeFile=Join-Path $audit 'cdx_inainte.json';AssertCdxAdminAcl $cdxBeforeFile;AssertCdxSingleFile $cdxBeforeFile
  $cdxBefore=Get-Content -LiteralPath $cdxBeforeFile -Raw|ConvertFrom-Json
  # Reluabila: din orice punct (instalare reusita, esuata sau revenire intrerupta) duce la starea de dinainte.
  RestoreJakState $PAW_ROOT $Destination $audit $id $readerSid
  # bin = exact manifestul de dinainte (v4.6.6), iar legatura cdx = cea de la instalare.
  $old=Get-Content -LiteralPath (Join-Path $Destination 'SHA256.json') -Raw|ConvertFrom-Json
  foreach($p in $old.PSObject.Properties){$f=Join-Path $Destination $p.Name;AssertCdxSingleFile $f;if((HashCdx $f) -ine [string]$p.Value){throw ('Dupa revenire difera: '+$p.Name)}}
  $now=GetCdxBoundHashes
  foreach($p in $cdxBefore.PSObject.Properties){if([string]$now[$p.Name] -cne [string]$p.Value){throw ('Legatura cdx difera: '+$p.Name)}}
  Write-Output ('Revenit: jak pe runtime-ul din cdx_install.json (0.162.0); bin-ul v4.6.8 (daca a fost activ) pastrat in bin-anulat-v468-'+$id+'. Audit: '+$audit)
  }
 } finally {$barrier.Dispose()}
 exit
}

$legacyPlan=GetLegacyHelperPlan $Destination $LegacyHelperSha256
AssertNoPawProcesses
# Resolve existing local setup, read-only; do not load another editable source script as admin.
$offlineAccount=New-Object Security.Principal.NTAccount([Environment]::MachineName,'CodexSandboxOffline')
$offlineSid=$offlineAccount.Translate([Security.Principal.SecurityIdentifier]).Value
# Trust/hash review happened BEFORE any ACL changes. Protect the reviewed helper's
# own ACL before changing ancestors, so inheritance cannot invalidate its SDDL snapshot.
$legacyPlan=ProtectLegacyHelperPlan $legacyPlan $readerSid
$gazpet=Split-Path $PAW_ROOT
foreach($d in @($gazpet,$PAW_ROOT)){
 if(-not(Test-Path -LiteralPath $d)){[void][IO.Directory]::CreateDirectory($d)}
 SetCdxAdminAcl $d $readerSid
}
$lock=Join-Path $PAW_ROOT 'install.lock'
if(-not(Test-Path -LiteralPath $lock)){[IO.File]::WriteAllText($lock,'Paw installation barrier')}
AssertCdxSingleFile $lock;SetCdxAdminAcl $lock $readerSid
$barrier=OpenCdxInstallBarrier $true
$held=@();$backup=$null;$newRuntime=$null;$wfpInstalled=$false;$swapComplete=$false
try {
 # Open existing public locks READ ONLY and never truncate/write them as admin.
 $data='C:\Users\Public\paw-data';[void](AssertCdxPath $data)
 foreach($l in Get-ChildItem -LiteralPath $data -Filter 'lock_*' -Force){
  if($l.PSIsContainer){throw 'Lock directory refused'}
  AssertCdxSingleFile $l.FullName
  $h=[IO.File]::Open($l.FullName,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None)
  if([PawCdx.Files]::Links($h.SafeFileHandle) -ne 1){$h.Dispose();throw 'Lock hardlink refused'}
  $held+=$h
 }
 AssertNoPawProcesses
 # Stabilize reviewed artifacts before copying; no staged script is executed as admin.
 foreach($e in @(GetCdxTree $Stage)){SetCdxAdminAcl $e.FullName $readerSid};SetCdxAdminAcl $Stage $readerSid
 VerifyStage $Stage
 $id=Get-Date -Format 'yyyyMMdd-HHmmss-ffff'
 $codexRoot=Join-Path $PAW_ROOT 'codex';[void][IO.Directory]::CreateDirectory($codexRoot);SetCdxAdminAcl $codexRoot $readerSid
 $newRuntime=Join-Path $codexRoot ($pkg.version+'-'+$id);[void][IO.Directory]::CreateDirectory($newRuntime);SetCdxAdminAcl $newRuntime $readerSid
 Copy-Item -LiteralPath $CodexPackage -Destination (Join-Path $newRuntime 'package') -Recurse
 Copy-Item -LiteralPath $NodeExe -Destination (Join-Path $newRuntime 'node.exe')
 AssertCdxHashes $source (GetCdxTreeHashes (Join-Path $newRuntime 'package'))
 AssertCdxHashes $source (GetCdxTreeHashes $CodexPackage)
 if((HashCdx (Join-Path $newRuntime 'node.exe')) -ne $nodeHash){throw 'Node changed during copy'}
 foreach($e in GetCdxTree $newRuntime){SetCdxAdminAcl $e.FullName $readerSid}
 $incoming=Join-Path $PAW_ROOT ('bin-staged-'+$id);[void][IO.Directory]::CreateDirectory($incoming);SetCdxAdminAcl $incoming $readerSid
 # Audit backup is NOT trusted runtime. Never carry arbitrary files into incoming.
 if(Test-Path -LiteralPath $Destination){
  [void]@(GetCdxTree $Destination)
  Copy-Item -LiteralPath $Destination -Destination (Join-Path $PAW_ROOT ('backup-'+$id)) -Recurse
  $backup=Join-Path $PAW_ROOT ('backup-'+$id)

 }
 CopyLegacyHelper $legacyPlan $incoming
 foreach($n in ($files+@('SHA256.json'))){Copy-Item -LiteralPath (Join-Path $Stage $n) -Destination $incoming -Force}
 foreach($n in @('cdx_sandbox_validat.json','cdx_certification_permit.json')){if(Test-Path -LiteralPath (Join-Path $incoming $n)){Remove-Item -LiteralPath (Join-Path $incoming $n)}}
 $noHooks=Join-Path $incoming 'no-hooks'
 if(Test-Path -LiteralPath $noHooks){if(@(Get-ChildItem -LiteralPath $noHooks -Force).Count){throw 'Existing hooks directory not empty'}}else{[void][IO.Directory]::CreateDirectory($noHooks)}
 $cdxHomePath=Join-Path $PAW_ROOT 'state\codex-home'
 $helper=$null
 if($UseExistingGitCredentialManager){
  $helper='C:\Program Files\Git\mingw64\bin\git-credential-manager.exe'
  AssertCdxAdminAcl $helper;AssertCdxSingleFile $helper
 }
 # Auth is NOT copied/generated. Admin/operator provisions login separately before certification.
 WriteCdxJson (Join-Path $incoming 'cdx_install.json') ([ordered]@{schema=2;isolation='native-elevated-candidate';reader_sid=$readerSid;reader=$Reader;offline_sid=$offlineSid;runtime_root=$newRuntime;codex_home=$cdxHomePath;git_credential_helper=$helper;version=$pkg.version})
 . (Join-Path $incoming 'jak.ps1')
 InitializeJakProfile $PAW_ROOT $readerSid
 # v4.6.8: runtime-ul jak separat (jak_install.json + jak_runtime_manifest.json in incoming).
 [void](InstallJakRuntime $PAW_ROOT $JakCodexPackage $NodeExe $readerSid $id $JakPackageTreeSha256 $incoming)
 WriteCdxJson (Join-Path $incoming 'cdx_runtime_manifest.json') (GetCdxTreeHashes $newRuntime)
 VerifyStage $incoming
 foreach($e in GetCdxTree $incoming){SetCdxAdminAcl $e.FullName $readerSid}
 AssertNoPawProcesses
 # All artifacts checked before any WFP mutation. Existing fixed GUIDs cause a
 # transactional failure: operator must review/remove the old test filter in maintenance.
 # Load the exact protected incoming code, not an editable source-tree implementation.
 . (Join-Path $incoming 'cdx_wfp.ps1')
 InstallCdxWfp $offlineSid $readerSid
 $wfpInstalled=$true
 [void](GetCdxWfpBinding $offlineSid)
 # With the global lock held and legacy starts administratively stopped, swap directories.
 $old=Join-Path $PAW_ROOT ('bin-retired-'+$id)
 if(Test-Path -LiteralPath $Destination){Move-Item -LiteralPath $Destination -Destination $old}
 try{Move-Item -LiteralPath $incoming -Destination $Destination;VerifyStage $Destination;AssertCdxAdminAcl $Destination}
 catch{if(Test-Path -LiteralPath $Destination){Move-Item -LiteralPath $Destination -Destination (Join-Path $PAW_ROOT ('bin-failed-'+$id))};if(Test-Path -LiteralPath $old){Move-Item -LiteralPath $old -Destination $Destination};throw}
 $swapComplete=$true
 Write-Output ('Installed, NOT certified. Retired bin: '+$old+'; backup: '+$backup+'; runtime: '+$newRuntime)
} finally {
 try {if($wfpInstalled -and -not $swapComplete){RemoveCdxWfp}} finally {foreach($h in $held){$h.Dispose()};$barrier.Dispose()}
}
