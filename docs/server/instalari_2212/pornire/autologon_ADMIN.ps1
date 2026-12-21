# autologon_ADMIN.ps1 - logarea automata a contului Gazpet-Ai (decizia owner-ului: logare automata + ecran blocat imediat). ELEVAT.
# Autologonul e DEJA ACTIV pe server (inventar 20.12: AutoAdminLogon=1, utilizator setat, parola NU e in clar in registry; logare
# singura la 1 minut dupa repornirea din 20.11). De aceea scriptul are doua moduri:
#   (implicit, -DoarVerifica)  DOAR CITIRE: AutoAdminLogon / DefaultUserName / DefaultDomainName, lipsa parolei in clar (DefaultPassword
#                              in registry) si a lui AutoLogonCount, existenta secretului LSA "DefaultPassword" (deschis doar cu
#                              READ_CONTROL, continutul NU e citit). Rezultat: AUTOLOGON_ACTIV / AUTOLOGON_INCOMPLET / NECUNOSCUT.
#   -Reconfigureaza            DOAR daca proba de repornire arata ca logarea automata nu merge sau parola contului s-a schimbat:
#                              porneste Sysinternals Autologon (Microsoft, deja pe server) in fereastra lui; Razvan tasteaza parola
#                              ACOLO. Parola nu trece prin acest script, prin linia de comanda, prin fisiere sau prin jurnal; Autologon
#                              o pune criptata in secretul LSA "DefaultPassword" (nu in clar in registry). Apoi se reface verificarea.
# De ce Sysinternals Autologon si nu Read-Host -AsSecureString: e unealta semnata de Microsoft cu care s-a configurat deja serverul;
# varianta cu Read-Host ar cere cod propriu care scrie secretul LSA (LsaStorePrivateData) = cod nou, sensibil, de revizuit separat.
# Executabilul e COPIAT intai intr-un dosar doar-admin, iar copia e verificata (SHA-256 fixat + semnatura Microsoft valida) si abia
# apoi pornita: dosarul de pe Desktop-ul comun permite utilizatorilor sa stearga / inlocuiasca fisiere.
# Se porneste DOAR prin comun\lanseaza_admin.ps1 (-Comutatoare -DoarVerifica sau -Reconfigureaza).
# Ultima linie: GATA_OK (verificat complet) / GATA_NECUNOSCUT (secretul LSA neverificabil - NU e OK) / GATA_EROARE.
param([switch]$DoarVerifica, [switch]$Reconfigureaza)
$ErrorActionPreference = 'Stop'
$NUME = 'autologon_ADMIN'
$Utilizator = 'Gazpet-Ai'
$AutologonSursa = 'C:\Users\Public\Desktop\Autologon\Autologon64.exe'
$AutologonHash = '5D96BBC4E5B726D87C7CF547F5FE98F8F05434EC2130BD60CBF5671FD3A7381B'
$Winlogon = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon'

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

$CodLsa = @'
using System; using System.Runtime.InteropServices;
public static class GazpetLsaAutologon {
  [StructLayout(LayoutKind.Sequential)] struct LSA_UNICODE_STRING { public ushort Length; public ushort MaximumLength; public IntPtr Buffer; }
  [StructLayout(LayoutKind.Sequential)] struct LSA_OBJECT_ATTRIBUTES { public int Length; public IntPtr RootDirectory; public IntPtr ObjectName; public int Attributes; public IntPtr SecurityDescriptor; public IntPtr SecurityQualityOfService; }
  [DllImport("advapi32.dll")] static extern uint LsaOpenPolicy(IntPtr SystemName, ref LSA_OBJECT_ATTRIBUTES ObjectAttributes, int DesiredAccess, out IntPtr PolicyHandle);
  [DllImport("advapi32.dll")] static extern uint LsaOpenSecret(IntPtr PolicyHandle, ref LSA_UNICODE_STRING SecretName, int DesiredAccess, out IntPtr SecretHandle);
  [DllImport("advapi32.dll")] static extern uint LsaStorePrivateData(IntPtr PolicyHandle, ref LSA_UNICODE_STRING KeyName, IntPtr PrivateData);
  [DllImport("advapi32.dll")] static extern uint LsaClose(IntPtr ObjectHandle);
  [DllImport("advapi32.dll")] static extern int LsaNtStatusToWinError(uint Status);
  const uint STATUS_OBJECT_NAME_NOT_FOUND = 0xC0000034;
  static IntPtr Politica(int acces) {
    LSA_OBJECT_ATTRIBUTES oa = new LSA_OBJECT_ATTRIBUTES(); oa.Length = Marshal.SizeOf(typeof(LSA_OBJECT_ATTRIBUTES));
    IntPtr h; uint st = LsaOpenPolicy(IntPtr.Zero, ref oa, acces, out h);
    if (st != 0) throw new System.ComponentModel.Win32Exception(LsaNtStatusToWinError(st));
    return h;
  }
  static LSA_UNICODE_STRING Nume(IntPtr buf, int caractere) {
    LSA_UNICODE_STRING s = new LSA_UNICODE_STRING(); s.Buffer = buf; s.Length = (ushort)(caractere * 2); s.MaximumLength = (ushort)((caractere + 1) * 2); return s;
  }
  // 1 = secretul DefaultPassword exista, 0 = nu exista. Se deschide DOAR cu READ_CONTROL: valoarea secretului nu e citita.
  public static int Exista() {
    IntPtr pol = Politica(0x00000001);   // POLICY_VIEW_LOCAL_INFORMATION
    IntPtr n = Marshal.StringToHGlobalUni("DefaultPassword");
    try {
      LSA_UNICODE_STRING k = Nume(n, 15); IntPtr sec;
      uint st = LsaOpenSecret(pol, ref k, 0x00020000, out sec);   // READ_CONTROL
      if (st == STATUS_OBJECT_NAME_NOT_FOUND) return 0;
      if (st != 0) throw new System.ComponentModel.Win32Exception(LsaNtStatusToWinError(st));
      LsaClose(sec); return 1;
    } finally { Marshal.FreeHGlobal(n); LsaClose(pol); }
  }
  // sterge secretul DefaultPassword (LsaStorePrivateData cu NULL); lipsa lui nu e eroare
  public static void Sterge() {
    IntPtr pol = Politica(0x00000020);   // POLICY_CREATE_SECRET
    IntPtr n = Marshal.StringToHGlobalUni("DefaultPassword");
    try {
      LSA_UNICODE_STRING k = Nume(n, 15);
      uint st = LsaStorePrivateData(pol, ref k, IntPtr.Zero);
      if (st != 0 && st != STATUS_OBJECT_NAME_NOT_FOUND) throw new System.ComponentModel.Win32Exception(LsaNtStatusToWinError(st));
    } finally { Marshal.FreeHGlobal(n); LsaClose(pol); }
  }
}
'@

# Starea autologonului, DOAR CITIRE (nicio valoare de parola citita). Intoarce @{ stare; motive }.
function Get-StareAutologon {
  $k = Get-Item -LiteralPath $Winlogon
  $nume = @($k.GetValueNames())
  $motive = New-Object System.Collections.Generic.List[string]
  $aal = [string]$k.GetValue('AutoAdminLogon', '')
  $du = [string]$k.GetValue('DefaultUserName', '')
  $dd = [string]$k.GetValue('DefaultDomainName', '')
  J ("  registry: AutoAdminLogon='{0}' DefaultUserName='{1}' DefaultDomainName='{2}' | DefaultPassword in clar: {3} | AutoLogonCount: {4}" -f $aal, $du, $dd, ($nume -contains 'DefaultPassword'), ($nume -contains 'AutoLogonCount'))
  if ($aal -ne '1') { $motive.Add('AutoAdminLogon nu e 1') }
  if ($du -ine $Utilizator) { $motive.Add("DefaultUserName nu e $Utilizator") }
  if ($dd -ine $env:COMPUTERNAME) { $motive.Add("DefaultDomainName nu e $env:COMPUTERNAME") }
  if ($nume -contains 'DefaultPassword') { $motive.Add('parola e IN CLAR in registry (DefaultPassword) - de scos (Reconfigureaza)') }
  if ($nume -contains 'AutoLogonCount') { $motive.Add('AutoLogonCount setat (autologonul s-ar opri dupa N logari)') }
  $lsa = $null
  try {
    if (-not ('GazpetLsaAutologon' -as [type])) { Add-Type -TypeDefinition $CodLsa }
    $lsa = [GazpetLsaAutologon]::Exista()
    J ("  secretul LSA DefaultPassword: {0} (continutul nu e citit)" -f $(if ($lsa -eq 1) { 'EXISTA' } else { 'LIPSESTE' }))
  } catch { J ('  secretul LSA DefaultPassword: NECUNOSCUT (' + $_.Exception.Message + ')') }
  if ($lsa -eq 0) { $motive.Add('secretul LSA DefaultPassword lipseste (logarea automata nu are parola)') }
  $st = if ($motive.Count) { 'AUTOLOGON_INCOMPLET' } elseif ($null -eq $lsa) { 'NECUNOSCUT' } else { 'AUTOLOGON_ACTIV' }
  @{ stare = $st; motive = $motive.ToArray() }
}

$ok = $false
try {
  Start-JurnalAdmin
  if ($DoarVerifica -and $Reconfigureaza) { throw 'alege UN mod: -DoarVerifica sau -Reconfigureaza' }
  J ("START {0} ({1})" -f $NUME, $(if ($Reconfigureaza) { 'Reconfigureaza' } else { 'DoarVerifica' }))
  $s = Get-StareAutologon
  J ('STARE INAINTE: ' + $s.stare + $(if ($s.motive.Count) { ' - ' + ($s.motive -join '; ') } else { '' }))
  if ($Reconfigureaza) {
    # copia verificata a executabilului, intr-un dosar doar-admin
    $dir = Join-Path $script:DirJurnaleAdmin 'autologon'
    Initializeaza-DosarAdmin $dir
    $exe = Join-Path $dir ('Autologon64_' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.exe')
    $b = [IO.File]::ReadAllBytes($AutologonSursa)
    $sha = [Security.Cryptography.SHA256]::Create(); try { $h = ([BitConverter]::ToString($sha.ComputeHash($b))).Replace('-', '') } finally { $sha.Dispose() }
    if ($h -ine $AutologonHash) { throw "Autologon64.exe are alt hash ($h) - nu il pornesc" }
    $fs = [IO.File]::Open($exe, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $fs.Write($b, 0, $b.Length) } finally { $fs.Dispose() }
    Assert-AclAdmin $exe
    if ((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -ine $AutologonHash) { throw 'copia Autologon64.exe difera' }
    $sig = Get-AuthenticodeSignature -FilePath $exe
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') { throw ("semnatura Autologon64.exe nu e Microsoft valida: {0} / {1}" -f $sig.Status, $sig.SignerCertificate.Subject) }
    J ("Autologon64.exe verificat: hash fixat + semnatura {0} ({1})" -f $sig.Status, $sig.SignerCertificate.Subject)
    Write-Host ''
    Write-Host 'RAZVAN: se deschide fereastra Sysinternals Autologon (daca apare intai licenta: Agree).' -ForegroundColor Yellow
    Write-Host ("  Username: {0}   Domain: {1}   Password: parola contului (o tastezi DOAR in fereastra Autologon)" -f $Utilizator, $env:COMPUTERNAME) -ForegroundColor Yellow
    Write-Host '  Apoi butonul Enable, OK la mesajul de confirmare, si fereastra se inchide.' -ForegroundColor Yellow
    $p = Start-Process -FilePath $exe -WorkingDirectory $dir -PassThru -Wait
    J ("Autologon s-a inchis (cod {0})" -f $p.ExitCode)
    $s = Get-StareAutologon
    J ('STARE DUPA: ' + $s.stare + $(if ($s.motive.Count) { ' - ' + ($s.motive -join '; ') } else { '' }))
    if ($s.stare -ne 'AUTOLOGON_ACTIV') { throw 'dupa Autologon starea nu e AUTOLOGON_ACTIV (vezi motivele)' }
    J 'Parola nu e scrisa nicaieri de acest script. Dovada finala = repornirea de proba (proba_dupa_repornire.ps1).'
  } else {
    if ($s.stare -eq 'AUTOLOGON_INCOMPLET') { throw 'autologonul NU e complet (vezi motivele): -Reconfigureaza cu Razvan de fata' }
    # r2 (Jakarinos r1 P1): NECUNOSCUT != OK - fara dovada secretului LSA rezultatul e GATA_NECUNOSCUT, nu succes;
    # dovada ramane atunci DOAR repornirea de proba (proba_dupa_repornire.ps1, cu confirmarea lui Razvan)
    if ($s.stare -eq 'NECUNOSCUT') { $script:Necunoscut = $true; J 'NECUNOSCUT: registry-ul e corect, dar secretul LSA nu s-a putut verifica. Nu e OK: dovada = repornirea de proba.' }
  }
  $ok = $true
} catch { J ('EROARE: ' + $_.Exception.Message) } finally { Stop-JurnalAdmin $NUME }
$st = if (-not $ok) { 'EROARE' } elseif ((Get-Variable -Name Necunoscut -Scope Script -ErrorAction SilentlyContinue) -and $script:Necunoscut) { 'NECUNOSCUT' } else { 'OK' }
Write-Rezultat $st $NUME
