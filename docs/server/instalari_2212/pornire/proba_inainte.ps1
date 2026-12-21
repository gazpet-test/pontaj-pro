# proba_inainte.ps1 - Pornire automata, proba INAINTE de repornire (NE-elevat, doar citire). Poarta pentru repornirea de proba:
#   - fisierele instalate (hash + ACL doar-admin), cele 2 sarcini noi exact cum trebuie, lansatorii vechi dezactivati;
#   - verifica_pornire.ps1 (instalat): OK / LIPSA / NECUNOSCUT pe fiecare componenta;
#   - porneste_tot.ps1 -Simulare (instalat): cu serverul pornit trebuie sa nu aiba nimic de pornit;
#   - blocheaza_ecran.ps1 -DoarVerifica; autologon (doar valoarea AutoAdminLogon); ora pornirii Windows.
# Scrie jurnal\proba_inainte_ultima.json (fotografia pentru proba_dupa_repornire.ps1).
# Iesire: 0 + "OK proba_inainte" = se poate reporni; 1 + "EROARE proba_inainte <motiv>" = NU se reporneste.
param()
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'comun\comun_N.ps1')
. (Join-Path $PSScriptRoot 'variabile_pornire.ps1')
. (Join-Path $PSScriptRoot 'functii_pornire_N.ps1')
Start-Jurnal $PSScriptRoot 'proba_inainte'
$PS = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
function Invoke-Instalat([string]$Script, [string[]]$Argumente, [string]$Eticheta, [int]$TimeoutS = 300) {
  Invoke-Proces $PS (@('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $DosarInstalat $Script)) + $Argumente) $Eticheta $TimeoutS
}
try {
  Assert-PornireInstalata
  foreach ($n in @($SarcinaBlocare, $SarcinaPornire)) { Assert-SarcinaNoua $n; J "  sarcina '$n': OK (Gazpet-Ai, Interactive, Limited, la logare)" }
  foreach ($n in $SarciniVechi) { $t = Get-SarcinaRadacina $n; if ($t -and [string]$t.State -ne 'Disabled') { throw "lansatorul vechi '$n' e inca activ ($($t.State)) - ar fi al doilea lansator" }; J "  lansator vechi '$n': $(if ($t) { 'dezactivat' } else { 'nu exista' })" }
  $r = Invoke-Instalat 'verifica_pornire.ps1' @() 'verifica'
  J "verifica_pornire.ps1: cod $($r.cod)"; J-Linii $r.out
  $rj = Invoke-Instalat 'verifica_pornire.ps1' @('-Json') 'verifica_json'
  @($rj.out) | Set-Content -LiteralPath (Join-Path $script:DirJurnal ("proba_inainte_verifica_{0}.json" -f $script:Id)) -Encoding UTF8
  $V = Test-JsonVerifica $rj.out $rj.cod (@((Get-Content -LiteralPath (Join-Path $DosarInstalat 'componente.json') -Raw | ConvertFrom-Json).componente).Count)
  if ($V.stare -ne 'OK') { throw ('componente obligatorii ' + $V.stare + ': ' + ($V.rele -join ', ')) }
  $s = Invoke-Instalat 'porneste_tot.ps1' @('-Simulare') 'simulare'
  J "porneste_tot.ps1 -Simulare: cod $($s.cod)"; J-Linii $s.out
  $ar = @($s.out | Where-Object { $_ -match 'AR PORNI' })
  if (@($s.out | Where-Object { $_ -match 'GATA porneste_tot: OK$' }).Count -ne 1) { throw 'simularea nu s-a terminat cu "GATA porneste_tot: OK"' }
  $b = Invoke-Instalat 'blocheaza_ecran.ps1' @('-DoarVerifica') 'blocare' 60
  $blocare = (@($b.out) -join ' ').Trim()
  J "sesiunea acum: $blocare"
  if ($blocare -notmatch '^(BLOCAT|DEBLOCAT)$') { throw "starea sesiunii nu se poate citi ('$blocare'): blocarea dupa repornire nu ar putea fi verificata" }
  $aal = [string](Get-Item -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon').GetValue('AutoAdminLogon', '')
  $boot = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
  J "Windows: pornit la $($boot.ToString('yyyy-MM-dd HH:mm')); AutoAdminLogon = '$aal'"
  $foto = [ordered]@{ ora = (Get-Date).ToString('o'); boot = $boot.ToString('o'); verifica_cod = $r.cod; simulare_cod = $s.cod; ar_porni = @($ar).Count; autologon = $aal }
  ($foto | ConvertTo-Json) | Set-Content -LiteralPath (Join-Path $script:DirJurnal 'proba_inainte_ultima.json') -Encoding UTF8
  if ($aal -ne '1') { throw 'AutoAdminLogon nu e 1: dupa repornire contul NU s-ar loga singur -> autologon_ADMIN.ps1 -Reconfigureaza intai' }
  if ($r.cod -ne 0) { throw "verifica_pornire nu e OK (cod $($r.cod)): lamureste componentele LIPSA / NECUNOSCUT inainte de repornire" }
  if ($s.cod -ne 0 -or $ar.Count) { throw "simularea ar porni ceva acum ($($ar.Count)) sau nu e OK (cod $($s.cod)): lamureste inainte de repornire" }
  J 'POARTA: se poate reporni. Inainte: sesiunile salveaza ce au deschis, chat-ul nu lanseaza nimic; Razvan de fata (ecranul se blocheaza dupa logare).'
  Stop-Jurnal $true
  exit 0
} catch {
  Stop-Jurnal $false $_.Exception.Message
  exit 1
}
