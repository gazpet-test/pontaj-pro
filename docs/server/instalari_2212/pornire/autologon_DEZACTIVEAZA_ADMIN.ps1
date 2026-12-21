# autologon_DEZACTIVEAZA_ADMIN.ps1 - opreste logarea automata (ELEVAT): AutoAdminLogon = 0, sterge secretul LSA "DefaultPassword"
# (parola salvata pentru autologon) si, daca exista, valoarea DefaultPassword in clar din registry. DefaultUserName / DefaultDomainName
# raman (nu sunt secrete). Dupa repornire, Windows cere parola la ecranul de logare; sarcinile "la logare" pornesc abia dupa logarea manuala.
# Revenire: autologon_ADMIN.ps1 -Reconfigureaza (Razvan tasteaza parola in Sysinternals Autologon).
# Se porneste DOAR prin comun\lanseaza_admin.ps1. Ultima linie: GATA_OK / GATA_EROARE. Fisier ASCII.
param()
$ErrorActionPreference = 'Stop'
$NUME = 'autologon_DEZACTIVEAZA_ADMIN'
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
public static class GazpetLsaAutologonOff {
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
  public static int Exista() {
    IntPtr pol = Politica(0x00000001);
    IntPtr n = Marshal.StringToHGlobalUni("DefaultPassword");
    try {
      LSA_UNICODE_STRING k = Nume(n, 15); IntPtr sec;
      uint st = LsaOpenSecret(pol, ref k, 0x00020000, out sec);
      if (st == STATUS_OBJECT_NAME_NOT_FOUND) return 0;
      if (st != 0) throw new System.ComponentModel.Win32Exception(LsaNtStatusToWinError(st));
      LsaClose(sec); return 1;
    } finally { Marshal.FreeHGlobal(n); LsaClose(pol); }
  }
  public static void Sterge() {
    IntPtr pol = Politica(0x00000020);
    IntPtr n = Marshal.StringToHGlobalUni("DefaultPassword");
    try {
      LSA_UNICODE_STRING k = Nume(n, 15);
      uint st = LsaStorePrivateData(pol, ref k, IntPtr.Zero);
      if (st != 0 && st != STATUS_OBJECT_NAME_NOT_FOUND) throw new System.ComponentModel.Win32Exception(LsaNtStatusToWinError(st));
    } finally { Marshal.FreeHGlobal(n); LsaClose(pol); }
  }
}
'@

$ok = $false
try {
  Start-JurnalAdmin
  J "START $NUME"
  $k = Get-Item -LiteralPath $Winlogon
  J ("  inainte: AutoAdminLogon='{0}' DefaultUserName='{1}' DefaultDomainName='{2}' DefaultPassword in clar: {3}" -f $k.GetValue('AutoAdminLogon', ''), $k.GetValue('DefaultUserName', ''), $k.GetValue('DefaultDomainName', ''), (@($k.GetValueNames()) -contains 'DefaultPassword'))
  Set-ItemProperty -LiteralPath $Winlogon -Name 'AutoAdminLogon' -Value '0' -Type String
  if (@($k.GetValueNames()) -contains 'DefaultPassword') { Remove-ItemProperty -LiteralPath $Winlogon -Name 'DefaultPassword'; J '  valoarea DefaultPassword (in clar) stearsa' }
  if (-not ('GazpetLsaAutologonOff' -as [type])) { Add-Type -TypeDefinition $CodLsa }
  [GazpetLsaAutologonOff]::Sterge()
  $k = Get-Item -LiteralPath $Winlogon
  $aal = [string]$k.GetValue('AutoAdminLogon', '')
  $lsa = [GazpetLsaAutologonOff]::Exista()
  J ("  dupa: AutoAdminLogon='{0}' | DefaultPassword in clar: {1} | secretul LSA DefaultPassword: {2}" -f $aal, (@($k.GetValueNames()) -contains 'DefaultPassword'), $(if ($lsa -eq 1) { 'EXISTA' } else { 'sters' }))
  if ($aal -ne '0' -or $lsa -ne 0 -or (@($k.GetValueNames()) -contains 'DefaultPassword')) { throw 'dezactivarea nu s-a confirmat' }
  J 'AUTOLOGON_DEZACTIVAT. La repornire: logare manuala; revenire = autologon_ADMIN.ps1 -Reconfigureaza'
  $ok = $true
} catch { J ('EROARE: ' + $_.Exception.Message) } finally { Stop-JurnalAdmin $NUME }
Write-Rezultat $(if ($ok) { 'OK' } else { 'EROARE' }) $NUME
