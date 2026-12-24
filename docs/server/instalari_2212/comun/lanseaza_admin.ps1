# lanseaza_admin.ps1 - porneste UN script *_ADMIN.ps1 intr-o fereastra PowerShell elevata (o fereastra UAC: Razvan apasa "Da").
# Rulat NE-elevat de coordonatoare. Fisier ASCII (PowerShell 5.1 citeste .ps1 fara BOM ca ANSI).
#
# De ce asa: scripturile stau intr-un dosar scriibil de utilizator (claude-tasks). Partea ELEVATA nu ruleaza fisierul de pe disc:
# il citeste O SINGURA DATA in memorie, calculeaza SHA-256 pe octetii cititi, il compara cu -Sha256 (valoarea din raportul de
# review) si ruleaza EXACT acei octeti (ScriptBlock). Un fisier schimbat dupa review = alt hash = nimic rulat.
# Scripturile *_ADMIN.ps1 nu folosesc $PSScriptRoot si nu apeleaza "exit" (fereastra asteapta Enter la final, ca Razvan sa vada
# rezultatul); ultima linie e GATA_OK <nume> sau GATA_EROARE <nume> <motiv>; jurnalul lor sta in C:\ProgramData\Gazpet\Jurnale\install_2212.
#
# r2 (Jakarinos r1 P1): si lansatorul sta intr-un dosar scriibil de utilizator, deci NU se ruleaza din fisier (-File il refuza):
# coordonatoarea il citeste O DATA, verifica SHA-256-ul lui (din ORDINE.md al PR-ului revizuit) pe octetii cititi si ruleaza acei octeti:
#   $L = 'C:\Users\Gazpet-Ai\claude-tasks\install_2212\comun\lanseaza_admin.ps1'; $LH = '<hash lanseaza_admin.ps1 din ORDINE.md>'
#   $b = [IO.File]::ReadAllBytes($L); $s = [Security.Cryptography.SHA256]::Create(); $h = ([BitConverter]::ToString($s.ComputeHash($b))).Replace('-', '')
#   if ($h -ne $LH) { throw "lanseaza_admin.ps1 nu e cel revizuit ($h)" }
#   & ([ScriptBlock]::Create([Text.Encoding]::ASCII.GetString($b))) -Script <cale *_ADMIN.ps1> -Sha256 <hash din ORDINE.md> [-Comutatoare -DoarVerifica]
param(
  [Parameter(Mandatory = $true)][string]$Script,
  [Parameter(Mandatory = $true)][string]$Sha256,
  [string[]]$Comutatoare = @()
)
$ErrorActionPreference = 'Stop'
if ($MyInvocation.MyCommand.Path) { throw 'lanseaza_admin.ps1 se ruleaza DOAR din memorie, dupa verificarea hash-ului lui (vezi ORDINE.md), nu cu -File' }
$permise = @('-DoarVerifica', '-Reconfigureaza', '-Reactiveaza')
if ($Sha256 -notmatch '^[A-Fa-f0-9]{64}$') { throw 'Sha256 invalid (64 de caractere hex, din raport)' }
if ($Script -cnotmatch '^[A-Za-z]:\\[^"''`$;&|<>]+_ADMIN\.ps1$') { throw 'Script: cale absoluta X:\...\*_ADMIN.ps1, fara ghilimele / caractere speciale' }
if (-not (Test-Path -LiteralPath $Script -PathType Leaf)) { throw "Lipseste: $Script" }
foreach ($c in $Comutatoare) { if ($permise -cnotcontains $c) { throw "Comutator nepermis: $c (permise: $($permise -join ', '))" } }
# verificare informativa si pe partea ne-elevata (cea care conteaza e in fereastra elevata, pe octetii rulati)
$hNe = (Get-FileHash -LiteralPath $Script -Algorithm SHA256).Hash
if ($hNe -ine $Sha256) { throw "REFUZ: $Script are hash-ul $hNe, nu $Sha256 (nimic lansat)" }
$nume = Split-Path -Leaf $Script
# r3 (Jakarinos r2 P1): in fereastra elevata NU se incarca module din mediul utilizatorului: PSModulePath = doar dosarul de module al
# sistemului (scris de mana, nu din variabile de mediu), autoincarcarea oprita, modulele necesare importate explicit de acolo si
# verificate pe cale. Fara -NoExit (consola interactiva ar incarca PSReadLine): fereastra asteapta Enter la final ([Console]::ReadLine).
$boot = @"
`$ErrorActionPreference = 'Stop'
`$sys = 'C:\Windows\System32\WindowsPowerShell\v1.0\Modules'
`$env:PSModulePath = `$sys
`$PSModuleAutoLoadingPreference = 'None'
try { `$Host.UI.RawUI.WindowTitle = 'ADMIN - $nume' } catch {}
try {
  foreach (`$m in 'Microsoft.PowerShell.Management', 'Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Security', 'CimCmdlets', 'ScheduledTasks') {
    Import-Module -Name (`$sys + '\' + `$m) -ErrorAction Stop
  }
  foreach (`$mod in @(Get-Module)) {
    # 22.12 (proba reala): in PS 5.1 modulele de baza (Management / Utility / Security) au ModuleBase = dosarul motorului, exact
    # C:\Windows\System32\WindowsPowerShell\v1.0 (scris de mana, nu din `$PSHOME): acceptat DOAR pentru cele 3 nume; ModuleBase gol = REFUZ.
    `$motor = [string]::Equals(([string]`$mod.ModuleBase).TrimEnd('\'), 'C:\Windows\System32\WindowsPowerShell\v1.0', [StringComparison]::OrdinalIgnoreCase) -and (@('Microsoft.PowerShell.Management', 'Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Security') -ccontains `$mod.Name); if (-not `$mod.ModuleBase -or (-not `$mod.ModuleBase.StartsWith(`$sys + '\', [StringComparison]::OrdinalIgnoreCase) -and -not `$motor)) { throw ('REFUZ: modul incarcat din afara sistemului: ' + `$mod.Name + ' ' + `$mod.ModuleBase) }
  }
  `$b = [IO.File]::ReadAllBytes('$Script')
  `$s = [Security.Cryptography.SHA256]::Create()
  try { `$h = ([BitConverter]::ToString(`$s.ComputeHash(`$b))).Replace('-', '') } finally { `$s.Dispose() }
  if (`$h -ine '$Sha256') { throw ('REFUZ: hash ' + `$h + ' diferit de cel revizuit - nimic rulat') }
  foreach (`$x in `$b) { if (`$x -gt 126 -or (`$x -lt 32 -and `$x -ne 9 -and `$x -ne 10 -and `$x -ne 13)) { throw 'REFUZ: scriptul nu e ASCII - nimic rulat' } }
  `$sb = [ScriptBlock]::Create([Text.Encoding]::ASCII.GetString(`$b))
  & `$sb $($Comutatoare -join ' ')
} catch { [Console]::WriteLine('GATA_EROARE $nume ' + `$_.Exception.Message) }
[Console]::WriteLine('')
[Console]::WriteLine('Apasa Enter ca sa inchizi fereastra ADMIN (rezultatul e si in jurnal).')
[void][Console]::ReadLine()
"@
$enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($boot))
$ps = 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe'
Start-Process -FilePath $ps -Verb RunAs -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $enc)
"LANSAT_ADMIN $nume (UAC: Razvan apasa Da). Rezultatul = ultima linie din fereastra ADMIN + jurnalul din C:\ProgramData\Gazpet\Jurnale\install_2212\"
