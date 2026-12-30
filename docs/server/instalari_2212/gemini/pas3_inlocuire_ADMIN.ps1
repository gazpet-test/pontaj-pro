# pas3_inlocuire_ADMIN.ps1 - Gemini v4.6.7, pasul 3 din RUNBOOK (ELEVAT, singurul pas Gemini cu UAC): inlocuieste in
# C:\ProgramData\Gazpet\Paw\bin cele TREI fisiere gemini_pw.py + SHA256.json + cgpt_pw.py, cu copii de siguranta .v466 in
# C:\ProgramData\Gazpet\Paw\operator-v467 si verificarea starii finale. Se porneste DOAR prin comun\lanseaza_admin.ps1 (care
# ruleaza octetii verificati prin hash). Inainte: pasul 2 OK si niciun Paw pornit (chat-ul nu lanseaza nimic pana la final).
# Garantii (RUNBOOK pasul 3): bariera exclusiva de instalare; nimic executat din livrare; fiecare sursa citita O SINGURA DATA in
# memorie, hash verificat pe octetii cititi, doar acei octeti scrisi in zona protejata si abia de acolo in bin.
# Nu scrie nimic sub C:\Users\Public\paw-data (markerul se face ne-elevat, la pasul 5). Nu apeleaza "exit" (fereastra ramane deschisa).
# Jurnal: C:\ProgramData\Gazpet\Jurnale\install_2212\pas3_inlocuire_ADMIN_<data>.log. Ultima linie: GATA_OK / GATA_EROARE. Fisier ASCII.
param()
$ErrorActionPreference = 'Stop'
$NUME = 'pas3_inlocuire_ADMIN'
# ---- valorile (aceleasi ca in variabile_v467.ps1; verifica_sintaxa.ps1 le compara) ----
$Source = 'C:\Users\Public\livrare\run_paw_v467\docs\paw\run_paw_v464'
$PawRoot = 'C:\ProgramData\Gazpet\Paw'
$Bin = 'C:\ProgramData\Gazpet\Paw\bin'
$Audit = 'C:\ProgramData\Gazpet\Paw\operator-v467'
$SufNou = '.v467'
$SufVechi = '.v466'
$ManifestHash = '5457CA74FF2DC3B44C92EE31581F310FA06A2013F69E1ACB7363F40E5314CDE8'
$GemHashNou = '095A85561525908EC4EEE0804561300630173E51C46F6ACDB4CE2D1928D1D317'
$CgptHashNou = 'F2356E7C491C5D0C239AFAAAA481AB1EBD49C1957F000B22B20BDE6F7E0C51D2'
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
  J "START $NUME (Gemini v4.6.7, head 1d38b18b)"
  $Fisiere = [ordered]@{ 'gemini_pw.py' = $GemHashNou; 'SHA256.json' = $ManifestHash; 'cgpt_pw.py' = $CgptHashNou }
  foreach ($v in @(@($Fisiere.Values) + @($GemHashVechi, $CgptHashVechi))) { if ($v -notmatch '^[A-F0-9]{64}$') { throw 'hash-uri necompletate' } }
  $p = @(Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -match '(?i)(run_paw|gemini_pw|cgpt_pw|certifica_cdx)' })
  if ($p.Count) { foreach ($x in $p) { J ("  proces Paw: {0} {1}" -f $x.ProcessId, $x.Name) }; throw 'Ruleaza un proces Paw - STOP, reia dupa ce termina' }
  . (Assert-CdxSecurity $Bin $CdxSecHash)
  $PAW_ROOT = $PawRoot
  $ReaderSid = Get-SidOperator
  if (Test-Path -LiteralPath $Audit) { throw "$Audit exista deja (instalare reluata? vezi rollback_ADMIN.ps1)" }
  $barrier = OpenCdxInstallBarrier $true
  try {
    J 'bariera de instalare luata (niciun lansator Paw nu poate porni pana la final)'
    [void][IO.Directory]::CreateDirectory($Audit); SetCdxAdminAcl $Audit $ReaderSid
    # (a) copii de siguranta ale fisierelor instalate
    foreach ($n in $Fisiere.Keys) {
      AssertCdxAdminAcl (Join-Path $Bin $n); AssertCdxSingleFile (Join-Path $Bin $n)
      Copy-Item -LiteralPath (Join-Path $Bin $n) -Destination (Join-Path $Audit ($n + $SufVechi))
      SetCdxAdminAcl (Join-Path $Audit ($n + $SufVechi)) $ReaderSid
    }
    if ((HashCdx "$Audit\gemini_pw.py$SufVechi") -ine $GemHashVechi) { throw 'Fisierul instalat nu e gemini_pw.py asteptat (v4.6.6)' }
    if ((HashCdx "$Audit\cgpt_pw.py$SufVechi") -ine $CgptHashVechi) { throw 'Fisierul instalat nu e cgpt_pw.py asteptat' }
    J "copii de siguranta .v466 in $Audit"
    # (b) pachetul: o singura citire in memorie, hash pe octetii cititi, doar acei octeti in zona protejata
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
      foreach ($n in $Fisiere.Keys) {
        $asteptat = $Fisiere[$n]
        $fs = [IO.File]::Open((Join-Path $Source $n), [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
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
        if (([BitConverter]::ToString($sha.ComputeHash($octeti))).Replace('-', '') -ine $asteptat) { throw "Sursa nu e cea revizuita: $n (nimic scris)" }
        $st = Join-Path $Audit ($n + $SufNou)
        [IO.File]::WriteAllBytes($st, $octeti)
        SetCdxAdminAcl $st $ReaderSid; AssertCdxSingleFile $st
      }
    } finally { $sha.Dispose() }
    if ((HashCdx "$Audit\SHA256.json$SufNou") -ine $ManifestHash) { throw 'Manifestul copiat nu e cel revizuit' }
    if ((HashCdx "$Audit\gemini_pw.py$SufNou") -ine $GemHashNou) { throw 'gemini_pw.py copiat nu e cel revizuit' }
    if ((HashCdx "$Audit\cgpt_pw.py$SufNou") -ine $CgptHashNou) { throw 'cgpt_pw.py copiat nu e cel revizuit' }
    $manifest = Get-Content -LiteralPath "$Audit\SHA256.json$SufNou" -Raw | ConvertFrom-Json
    if (@($manifest.PSObject.Properties).Count -ne 12 -or $manifest.'gemini_pw.py' -ine $GemHashNou) { throw 'Manifest neasteptat' }
    foreach ($e in $manifest.PSObject.Properties) {
      if ($e.Name -ne 'gemini_pw.py' -and (HashCdx (Join-Path $Bin $e.Name)) -ine $e.Value) { throw "Instalat difera de manifest: $($e.Name)" }
    }
    J 'fisierele noi .v467 verificate in zona protejata'
    # (c) inlocuirea, din zona protejata
    $script:InlocuireInceputa = $true
    foreach ($n in $Fisiere.Keys) {
      $dest = Join-Path $Bin $n
      Copy-Item -LiteralPath (Join-Path $Audit ($n + $SufNou)) -Destination $dest -Force
      AssertCdxAdminAcl $dest; AssertCdxSingleFile $dest
    }
    # (d) starea finala: cele 12 fisiere din bin = manifestul revizuit; + cgpt_pw.py = cel revizuit
    if ((HashCdx "$Bin\SHA256.json") -ine $ManifestHash) { throw 'Manifest instalat diferit de cel revizuit' }
    foreach ($e in $manifest.PSObject.Properties) {
      if ((HashCdx (Join-Path $Bin $e.Name)) -ine $e.Value) { throw "Dupa inlocuire difera: $($e.Name)" }
    }
    if ((HashCdx "$Bin\cgpt_pw.py") -ine $CgptHashNou) { throw 'Dupa inlocuire difera: cgpt_pw.py' }
    AssertCdxAdminAcl $Bin
    J ('Inlocuit: gemini_pw.py + SHA256.json + cgpt_pw.py. Copiile de siguranta sunt in ' + $Audit)
  } finally { $barrier.Dispose(); J 'bariera eliberata' }
  J 'URMEAZA: pas4_cdx.ps1 (ne-elevat), apoi pas5 (testul de canal; pana la markerul nou lansatorul refuza gem - sigur)'
  $ok = $true
} catch {
  J ('EROARE: ' + $_.Exception.Message)
  if ((Get-Variable -Name InlocuireInceputa -Scope Script -ErrorAction SilentlyContinue) -and $script:InlocuireInceputa) { J 'ATENTIE: eroare DUPA inceperea inlocuirii in bin -> ruleaza rollback_ADMIN.ps1' }
  else { J 'bin NU a fost atins (eroare inainte de inlocuire)' }
} finally { Stop-JurnalAdmin $NUME }
Write-Rezultat $(if ($ok) { 'OK' } else { 'EROARE' }) $NUME
