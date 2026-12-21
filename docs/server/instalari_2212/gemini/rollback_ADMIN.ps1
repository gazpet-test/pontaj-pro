# rollback_ADMIN.ps1 - Gemini v4.6.7, Rollback din RUNBOOK (ELEVAT): readuce in C:\ProgramData\Gazpet\Paw\bin copiile de siguranta
# .v466 din C:\ProgramData\Gazpet\Paw\operator-v467 (gemini_pw.py v4.6.6 AC8773B8..., SHA256.json, cgpt_pw.py F451BBFD...),
# apoi redenumeste operator-v467 in operator-v467-anulat-<data> (pasul 3 se poate relua de la capat).
# Se porneste DOAR prin comun\lanseaza_admin.ps1. Pasul 2 NU se reruleaza. Markerul canalului se pune la loc DUPA, ne-elevat:
# rollback_marker.ps1. Nu scrie sub paw-data. Ultima linie: GATA_OK / GATA_EROARE. Fisier ASCII.
param()
$ErrorActionPreference = 'Stop'
$NUME = 'rollback_ADMIN'
$PawRoot = 'C:\ProgramData\Gazpet\Paw'
$Bin = 'C:\ProgramData\Gazpet\Paw\bin'
$Audit = 'C:\ProgramData\Gazpet\Paw\operator-v467'
$SufVechi = '.v466'
$GemHashVechi = 'AC8773B830D30A43181DD8CC5D9BC100E6EEF0B627E207ED09876149ABCA092F'
$CgptHashVechi = 'F451BBFD03191406236028350EB4BB6C299EDB4128D718CE1C7CA73B68AC3FBF'
$CdxSecHash = 'C2319A28641FCCF863FEF5DBA58245248636394D2E38EA9077AA80ABEE6EE8DA'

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
  J "START $NUME (inapoi la v4.6.6 + cgpt_pw.py vechi)"
  if (-not (Test-Path -LiteralPath $Audit -PathType Container)) { throw "$Audit nu exista: pasul 3 nu a creat copii de siguranta, deci bin nu a fost atins de el (compara hash-urile de mana)" }
  . (Assert-CdxSecurity $Bin $CdxSecHash)
  $PAW_ROOT = $PawRoot
  AssertCdxAdminAcl $Audit
  $Inapoi = @('gemini_pw.py', 'SHA256.json', 'cgpt_pw.py')
  foreach ($n in $Inapoi) { J ("  inainte: {0} = {1}" -f $n, (HashCdx (Join-Path $Bin $n))) }
  $barrier = OpenCdxInstallBarrier $true
  try {
    foreach ($n in $Inapoi) {
      $src = Join-Path $Audit ($n + $SufVechi)
      if (-not (Test-Path -LiteralPath $src -PathType Leaf)) { throw ('Lipseste copia de siguranta pentru ' + $n + ' - bin nu a fost atins de pasul 3 (compara hash-urile de mana)') }
      AssertCdxAdminAcl $src; AssertCdxSingleFile $src
    }
    if ((HashCdx "$Audit\gemini_pw.py$SufVechi") -ine $GemHashVechi) { throw 'Copia de siguranta nu e gemini_pw.py asteptat (v4.6.6)' }
    if ((HashCdx "$Audit\cgpt_pw.py$SufVechi") -ine $CgptHashVechi) { throw 'Copia de siguranta nu e cgpt_pw.py asteptat' }
    foreach ($n in $Inapoi) {
      Copy-Item -LiteralPath (Join-Path $Audit ($n + $SufVechi)) -Destination (Join-Path $Bin $n) -Force
      AssertCdxAdminAcl (Join-Path $Bin $n); AssertCdxSingleFile (Join-Path $Bin $n)
      if ((HashCdx (Join-Path $Bin $n)) -ine (HashCdx (Join-Path $Audit ($n + $SufVechi)))) { throw "Rollback incomplet: $n" }
      J ("  dupa: {0} = {1}" -f $n, (HashCdx (Join-Path $Bin $n)))
    }
  } finally { $barrier.Dispose(); J 'bariera eliberata' }
  $nou = (Split-Path -Leaf $Audit) + '-anulat-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
  Rename-Item -LiteralPath $Audit -NewName $nou
  J "operator-v467 redenumit in $nou"
  J 'URMEAZA (ne-elevat): rollback_marker.ps1 (pune la loc markerul v4.6.6); apoi pas4_cdx.ps1 -DupaRollback ca verificare'
  $ok = $true
} catch { J ('EROARE: ' + $_.Exception.Message) } finally { Stop-JurnalAdmin $NUME }
Write-Rezultat $(if ($ok) { 'OK' } else { 'EROARE' }) $NUME
