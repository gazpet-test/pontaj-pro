# sarcini_vechi_ADMIN.ps1 - REZERVA (ELEVAT), doar daca install_sarcina_logare.ps1 / dezinstaleaza_sarcina_logare.ps1 spun ca Windows
# refuza din contul ne-elevat: dezactiveaza (implicit) sau reactiveaza (-Reactiveaza) EXACT cele doua sarcini vechi care lanseaza Edge:
# "\Edge CDP 9333 Copilot (Gazpet)" si "\Edge CDP 9334 WhatsApp Milmoi (Gazpet)". Nu le sterge, nu le modifica altfel, nu atinge alte
# sarcini. Se porneste DOAR prin comun\lanseaza_admin.ps1. Ultima linie: GATA_OK / GATA_EROARE. Fisier ASCII.
param([switch]$Reactiveaza)
$ErrorActionPreference = 'Stop'
$NUME = 'sarcini_vechi_ADMIN'
$SarciniVechi = @('Edge CDP 9333 Copilot (Gazpet)', 'Edge CDP 9334 WhatsApp Milmoi (Gazpet)')

# ---- bloc comun ADMIN (identic in toate scripturile *_ADMIN.ps1 din install_2212) ----
$script:Linii = New-Object System.Collections.Generic.List[string]
$script:DirJurnaleAdmin = 'C:\ProgramData\Gazpet\Jurnale\install_2212'
$script:JurnalEsuat = $false
function J([string]$m) { $l = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $m; [void]$script:Linii.Add($l); Write-Host $l }
$script:Admini = @('S-1-5-18', 'S-1-5-32-544', 'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')
function Assert-FaraReparse([string]$p) {
  for ($x = [IO.Path]::GetFullPath($p); $x; $x = Split-Path $x -Parent) {
    if (Test-Path -LiteralPath $x) { if ((Get-Item -LiteralPath $x -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "legatura (reparse point) refuzata: $x" } }
  }
}
function Assert-AclAdmin([string]$p) {
  Assert-FaraReparse $p
  $acl = Get-Acl -LiteralPath $p
  if ($script:Admini -notcontains $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value) { throw "proprietar ne-admin: $p" }
  $scriere = [int][Security.AccessControl.FileSystemRights]::Write -bor [int][Security.AccessControl.FileSystemRights]::Delete -bor [int][Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [int][Security.AccessControl.FileSystemRights]::ChangePermissions -bor [int][Security.AccessControl.FileSystemRights]::TakeOwnership -bor 0x10000000 -bor 0x40000000
  foreach ($r in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
    if ($r.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) { continue }
    if ($r.AccessControlType -eq 'Allow' -and ([int]$r.FileSystemRights -band $scriere) -and $script:Admini -notcontains $r.IdentityReference.Value) { throw "scriitor ne-admin pe $p ($($r.IdentityReference.Value))" }
  }
}
function Get-SidOperator { (New-Object Security.Principal.NTAccount("$env:COMPUTERNAME\Gazpet-Ai")).Translate([Security.Principal.SecurityIdentifier]).Value }
function New-SecuritateDosarAdmin {
  $a = New-Object Security.AccessControl.DirectorySecurity
  $a.SetAccessRuleProtection($true, $false)
  $a.SetOwner((New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')))
  $drepturi = [ordered]@{ 'S-1-5-18' = 'FullControl'; 'S-1-5-32-544' = 'FullControl' }
  $drepturi[(Get-SidOperator)] = 'ReadAndExecute'
  foreach ($sid in $drepturi.Keys) {
    $a.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule((New-Object Security.Principal.SecurityIdentifier($sid)), $drepturi[$sid], 'ContainerInherit,ObjectInherit', 'None', 'Allow')))
  }
  $a
}
# dosar nou creat ATOMIC cu ACL-ul admin (fara fereastra in care un utilizator ar putea scrie in el); existent = doar verificat
function Initializeaza-DosarAdmin([string]$p) {
  Assert-AclAdmin (Split-Path $p -Parent)
  if (-not (Test-Path -LiteralPath $p)) { [void][IO.Directory]::CreateDirectory($p, (New-SecuritateDosarAdmin)) }
  Assert-AclAdmin $p
}
function Start-JurnalAdmin {
  if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'consola NU e elevata (porneste prin comun\lanseaza_admin.ps1)' }
  Initializeaza-DosarAdmin 'C:\ProgramData\Gazpet\Jurnale'
  Initializeaza-DosarAdmin $script:DirJurnaleAdmin
  Initializeaza-DosarAdmin (Join-Path $script:DirJurnaleAdmin 'tmp')
  # Add-Type (cdx_security.ps1) compileaza in TMP: in consola elevata TMP = dosarul admin, nu %TEMP% al utilizatorului
  $env:TMP = Join-Path $script:DirJurnaleAdmin 'tmp'; $env:TEMP = $env:TMP
}
function Stop-JurnalAdmin([string]$Nume) {
  try {
    Assert-AclAdmin $script:DirJurnaleAdmin
    $f = Join-Path $script:DirJurnaleAdmin ($Nume + '_' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.log')
    [IO.File]::WriteAllLines($f, $script:Linii, (New-Object Text.UTF8Encoding $false))
    Write-Host "Jurnal: $f"
  } catch { $script:JurnalEsuat = $true; Write-Host ('Jurnalul NU s-a putut scrie: ' + $_.Exception.Message) -ForegroundColor Red }
}
# Ultima linie a ferestrei: GATA_OK / GATA_NECUNOSCUT / GATA_EROARE. Jurnal nescris = niciodata GATA_OK (spune si daca operatia s-a aplicat).
function Write-Rezultat([string]$Stare, [string]$Nume) {
  if ($script:JurnalEsuat) {
    $ce = if ($Stare -eq 'OK') { 'operatia S-A APLICAT' } elseif ($Stare -eq 'NECUNOSCUT') { 'rezultat NECUNOSCUT' } else { 'operatia a ESUAT' }
    Write-Host ('GATA_EROARE ' + $Nume + ' - ' + $ce + ', DAR jurnalul NU s-a scris: copiaza textul din fereastra pentru chat') -ForegroundColor Red
    return
  }
  switch ($Stare) {
    'OK' { Write-Host ('GATA_OK ' + $Nume) -ForegroundColor Green }
    'NECUNOSCUT' { Write-Host ('GATA_NECUNOSCUT ' + $Nume + ' (NU e OK - vezi jurnalul)') -ForegroundColor Yellow }
    default { Write-Host ('GATA_EROARE ' + $Nume + ' (vezi jurnalul de mai sus)') -ForegroundColor Red }
  }
}
# cdx_security.ps1 sta in zona protejata (doar adminii scriu): se verifica ACL-ul si hash-ul, apoi apelantul il incarca cu "."
function Assert-CdxSecurity([string]$BinDir, [string]$Hash) {
  $p = Join-Path $BinDir 'cdx_security.ps1'
  Assert-AclAdmin $BinDir; Assert-AclAdmin $p
  $s = [Security.Cryptography.SHA256]::Create(); try { $h = ([BitConverter]::ToString($s.ComputeHash([IO.File]::ReadAllBytes($p)))).Replace('-', '') } finally { $s.Dispose() }
  if ($h -ine $Hash) { throw "cdx_security.ps1 are alt hash ($h)" }
  $p
}
# ---- sfarsit bloc comun ----

$ok = $false
try {
  Start-JurnalAdmin
  J ("START {0} ({1})" -f $NUME, $(if ($Reactiveaza) { 'reactivare' } else { 'dezactivare' }))
  foreach ($n in $SarciniVechi) {
    $t = @(Get-ScheduledTask -TaskPath '\' -ErrorAction Stop | Where-Object { $_.TaskName -eq $n }) | Select-Object -First 1
    if (-not $t) { J "  '$n' nu exista"; continue }
    if ($Reactiveaza) { [void](Enable-ScheduledTask -TaskPath '\' -TaskName $n) } else { [void](Disable-ScheduledTask -TaskPath '\' -TaskName $n) }
    $s = [string](@(Get-ScheduledTask -TaskPath '\' -ErrorAction Stop | Where-Object { $_.TaskName -eq $n }) | Select-Object -First 1).State
    $vrut = if ($Reactiveaza) { $s -ne 'Disabled' } else { $s -eq 'Disabled' }
    if (-not $vrut) { throw "'$n' are starea $s dupa comanda" }
    J "  '$n': $s"
  }
  $ok = $true
} catch { J ('EROARE: ' + $_.Exception.Message) } finally { Stop-JurnalAdmin $NUME }
Write-Rezultat $(if ($ok) { 'OK' } else { 'EROARE' }) $NUME
