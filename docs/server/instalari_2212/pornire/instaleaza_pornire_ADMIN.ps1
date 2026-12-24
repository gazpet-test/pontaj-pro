# instaleaza_pornire_ADMIN.ps1 - Pornire automata (PR #1466), instalarea fisierelor (ELEVAT, o fereastra UAC): copiaza in
# C:\ProgramData\Gazpet\Pornire, cu ACL strict (SYSTEM + Administrators control total, Gazpet-Ai doar citire), EXACT fisierele
# revizuite: pornire_lib.ps1, porneste_tot.ps1, verifica_pornire.ps1, blocheaza_ecran.ps1, inventar.ps1 (din livrarea b901f078)
# + componente.json real (hash-ul din raport). Fiecare sursa e citita O SINGURA DATA in memorie, hash-ul se verifica pe octetii
# cititi si doar acei octeti se scriu. Nimic nu se executa din livrare. NU creeaza sarcini si NU atinge sarcinile vechi
# (le face install_sarcina_logare.ps1, ne-elevat). Se porneste DOAR prin comun\lanseaza_admin.ps1.
# Dosarul exista deja = refuz (instalare reluata: intai dezinstaleaza_pornire_ADMIN.ps1). Ultima linie: GATA_OK / GATA_EROARE. ASCII.
param()
$ErrorActionPreference = 'Stop'
$NUME = 'instaleaza_pornire_ADMIN'
$SursaPornire = 'C:\Users\Public\livrare\pornire_1466\scripts\server\pornire'
$ConfigReal = 'C:\Users\Gazpet-Ai\claude-tasks\install_2212\pornire\componente.json'
$DosarInstalat = 'C:\ProgramData\Gazpet\Pornire'
$ConfigHash = '2EDA30D93B66AB575776E9FDC61AAA75FEAFEC2B90C1AF8881B8EFBACE4CFFDA'
$HashPornireLib = 'D541A363FF56324A093409B5654050782BAA0B77FB82A1FE2A661C9A2A2AFD9E'
$HashPornesteTot = 'B9C3421B210D8C952A0334B75507C65C7D95CE5B483CB3B505927AB8E2DCF42E'
$HashVerificaPornire = 'CCD56DCB471C72AAC744CB7A8F32329CD5FD3F6EA4880468D69BDB841EFEB415'
$HashBlocheazaEcran = '703C23B3CED36127710BE68EB1927B47044F5DE3AAE62B7B52744D98400AA323'
$HashInventar = '2C294E7689BCEB1108F9E7BDB8588BCAAC34D77AEFF8ACE362F2C2BD47EBE3C5'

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
  J "START $NUME (PR #1466, b901f078)"
  $Fisiere = [ordered]@{
    'pornire_lib.ps1' = @((Join-Path $SursaPornire 'pornire_lib.ps1'), $HashPornireLib)
    'porneste_tot.ps1' = @((Join-Path $SursaPornire 'porneste_tot.ps1'), $HashPornesteTot)
    'verifica_pornire.ps1' = @((Join-Path $SursaPornire 'verifica_pornire.ps1'), $HashVerificaPornire)
    'blocheaza_ecran.ps1' = @((Join-Path $SursaPornire 'blocheaza_ecran.ps1'), $HashBlocheazaEcran)
    'inventar.ps1' = @((Join-Path $SursaPornire 'inventar.ps1'), $HashInventar)
    'componente.json' = @($ConfigReal, $ConfigHash)
  }
  if (Test-Path -LiteralPath $DosarInstalat) { throw "$DosarInstalat exista deja (instalare reluata?) - intai dezinstaleaza_pornire_ADMIN.ps1" }
  # (a) toate sursele citite si verificate IN MEMORIE inainte de orice scriere (o sursa gresita = nimic creat)
  $continut = @{}
  $sha = [Security.Cryptography.SHA256]::Create()
  try {
    foreach ($n in $Fisiere.Keys) {
      $src = $Fisiere[$n][0]; $asteptat = $Fisiere[$n][1]
      $fs = [IO.File]::Open($src, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
      try {
        if ($fs.Length -lt 1 -or $fs.Length -gt 1048576) { throw "Sursa cu marime neasteptata: $n" }
        $octeti = New-Object byte[] ([int]$fs.Length)
        $citit = 0
        while ($citit -lt $octeti.Length) {
          $r = $fs.Read($octeti, $citit, $octeti.Length - $citit)
          if ($r -le 0) { throw "Citire incompleta: $n" }
          $citit += $r
        }
      } finally { $fs.Dispose() }
      $h = ([BitConverter]::ToString($sha.ComputeHash($octeti))).Replace('-', '')
      if ($h -ine $asteptat) { throw "Sursa nu e cea revizuita: $n ($h) - nimic scris" }
      $continut[$n] = $octeti
      J ("  {0,-22} verificat in memorie ({1} octeti)" -f $n, $octeti.Length)
    }
  } finally { $sha.Dispose() }
  # (b) dosarul, creat atomic cu ACL-ul admin; fisierele mostenesc ACL-ul (SYSTEM + Administrators scriu, Gazpet-Ai citeste)
  Initializeaza-DosarAdmin $DosarInstalat
  $script:DosarCreat = $true
  foreach ($n in $Fisiere.Keys) {
    $dest = Join-Path $DosarInstalat $n
    $fs = [IO.File]::Open($dest, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $fs.Write($continut[$n], 0, $continut[$n].Length) } finally { $fs.Dispose() }
    Assert-AclAdmin $dest
  }
  # (c) starea finala: exact cele 6 fisiere, fiecare cu hash-ul revizuit, ACL admin
  $gasite = @(Get-ChildItem -LiteralPath $DosarInstalat -Force | ForEach-Object { $_.Name } | Sort-Object)
  $asteptate = @($Fisiere.Keys | Sort-Object)
  if (($gasite -join '|') -cne ($asteptate -join '|')) { throw ('continut neasteptat in ' + $DosarInstalat + ': ' + ($gasite -join ', ')) }
  foreach ($n in $Fisiere.Keys) {
    $h = (Get-FileHash -LiteralPath (Join-Path $DosarInstalat $n) -Algorithm SHA256).Hash
    if ($h -ine $Fisiere[$n][1]) { throw "Dupa copiere difera: $n" }
    J ("  instalat {0,-22} {1}" -f $n, $h)
  }
  Assert-AclAdmin $DosarInstalat
  J "Instalat in $DosarInstalat (6 fisiere, ACL admin, Gazpet-Ai doar citire)."
  J 'URMEAZA (ne-elevat): install_sarcina_logare.ps1 (cele 2 sarcini la logare + dezactivarea lansatorilor vechi), apoi proba_inainte.ps1'
  $ok = $true
} catch {
  J ('EROARE: ' + $_.Exception.Message)
  if ((Get-Variable -Name DosarCreat -Scope Script -ErrorAction SilentlyContinue) -and $script:DosarCreat) { J "ATENTIE: $DosarInstalat a fost creat partial -> dezinstaleaza_pornire_ADMIN.ps1, apoi reia" }
  else { J 'nimic creat in ProgramData' }
} finally { Stop-JurnalAdmin $NUME }
Write-Rezultat $(if ($ok) { 'OK' } else { 'EROARE' }) $NUME
