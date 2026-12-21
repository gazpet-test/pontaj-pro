# install_sarcina_logare.ps1 - Pornire automata: sarcinile "la logare" (NE-elevat, pe contul Gazpet-Ai; dupa instaleaza_pornire_ADMIN.ps1).
#   1. verifica fisierele instalate in C:\ProgramData\Gazpet\Pornire (hash-urile revizuite + ACL doar-admin);
#   2. dezactiveaza lansatorii vechi ai Edge-urilor ("Edge CDP 9333 Copilot (Gazpet)", "Edge CDP 9334 WhatsApp Milmoi (Gazpet)"):
#      premisa #1466 = porneste_tot e SINGURUL lansator automat al profilurilor (altfel 9333 ar porni iar doar cu ChatGPT, iar doi
#      lansatori pot dubla tabul WhatsApp). Daca Windows refuza (sarcini create de admin): STOP, nimic schimbat ->
#      sarcini_vechi_ADMIN.ps1 prin lanseaza_admin, apoi acest script din nou;
#   3. creeaza "Blocare ecran la logare (Gazpet)" (la logare, imediat; blocheaza_ecran.ps1, limita 2 min) si
#      "Pornire server (Gazpet)" (la logare + 2 min; porneste_tot.ps1, o singura instanta, limita 45 min);
#      ambele: contul Gazpet-Ai, Interactive (doar cand e logat), Limited (fara drepturi ridicate), fara fereastra (conhost --headless);
#   4. redenumeste scurtaturile manuale vechi de pe Desktop (*.dezactivat-2212) si pune in locul lor "Porneste serverul (Gazpet).cmd"
#      (ruleaza porneste_tot: porneste doar ce lipseste, nu dubleaza taburi).
# O eroare dupa pasul 2 = revenire automata (sarcinile noi scoase, cele vechi reactivate, scurtaturile puse la loc).
# Revenire manuala: dezinstaleaza_sarcina_logare.ps1. Iesire: 0 + "OK install_sarcina_logare" / 1 + "EROARE ...". Fisier ASCII.
param()
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'comun\comun_N.ps1')
. (Join-Path $PSScriptRoot 'variabile_pornire.ps1')
. (Join-Path $PSScriptRoot 'functii_pornire_N.ps1')
Start-Jurnal $PSScriptRoot 'install_sarcina_logare'
$dezactivate = New-Object System.Collections.Generic.List[string]
$create = New-Object System.Collections.Generic.List[string]
$redenumite = New-Object System.Collections.Generic.List[string]
$scurtaturaNouaFacuta = $false
try {
  if ($env:USERNAME -ne $Operator) { throw "se ruleaza din contul $Operator (acum: $env:USERNAME)" }
  Assert-PornireInstalata
  foreach ($n in @($SarcinaBlocare, $SarcinaPornire)) { if (Get-SarcinaRadacina $n) { throw "sarcina '$n' exista deja - intai dezinstaleaza_sarcina_logare.ps1" } }
  # 2. lansatorii vechi
  foreach ($n in $SarciniVechi) {
    $t = Get-SarcinaRadacina $n
    if (-not $t) { J "  lansator vechi '$n': nu exista"; continue }
    if ([string]$t.State -eq 'Disabled') { J "  lansator vechi '$n': deja dezactivat"; continue }
    try { [void](Disable-ScheduledTask -TaskPath '\' -TaskName $n) } catch { throw "Windows refuza dezactivarea '$n' din contul ne-elevat ($($_.Exception.Message)) -> ruleaza sarcini_vechi_ADMIN.ps1 prin lanseaza_admin, apoi acest script din nou" }
    $dezactivate.Add($n)
    if ([string](Get-SarcinaRadacina $n).State -ne 'Disabled') { throw "'$n' nu apare dezactivata dupa comanda" }
    J "  lansator vechi '$n': DEZACTIVAT"
  }
  # 3. sarcinile noi
  $user = "$env:COMPUTERNAME\$Operator"
  $pr = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  $conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
  $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $a1 = New-ScheduledTaskAction -Execute $conhost -Argument (Get-ArgSarcina $ps (Join-Path $DosarInstalat 'blocheaza_ecran.ps1'))
  $t1 = New-ScheduledTaskTrigger -AtLogOn -User $user
  $s1 = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  [void](Register-ScheduledTask -TaskPath '\' -TaskName $SarcinaBlocare -Action $a1 -Trigger $t1 -Principal $pr -Settings $s1 -Description 'Blocheaza ecranul imediat dupa logarea automata si verifica blocarea (WTS). Sesiunea ramane logata. PR #1466.')
  $create.Add($SarcinaBlocare)
  $a2 = New-ScheduledTaskAction -Execute $conhost -Argument (Get-ArgSarcina $ps (Join-Path $DosarInstalat 'porneste_tot.ps1'))
  $t2 = New-ScheduledTaskTrigger -AtLogOn -User $user; $t2.Delay = 'PT2M'
  $s2 = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 45) -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  [void](Register-ScheduledTask -TaskPath '\' -TaskName $SarcinaPornire -Action $a2 -Trigger $t2 -Principal $pr -Settings $s2 -Description 'Porneste doar ce lipseste pe serverul AI (Edge 9333/9334/9335 cu taburile lor, sarcinile cazute), dupa componente.json. PR #1466.')
  $create.Add($SarcinaPornire)
  foreach ($n in @($SarcinaBlocare, $SarcinaPornire)) { Assert-SarcinaNoua $n }
  J "  sarcinile noi create si verificate: '$SarcinaBlocare' (imediat), '$SarcinaPornire' (+2 min)"
  # 4. scurtaturile
  foreach ($f in $ScurtaturiVechi) {
    if (Test-Path -LiteralPath $f) {
      if (Test-Path -LiteralPath ($f + $SufixScurtatura)) { throw "exista deja $f$SufixScurtatura - lamureste de mana" }
      Rename-Item -LiteralPath $f -NewName ((Split-Path -Leaf $f) + $SufixScurtatura)
      $redenumite.Add($f)
      J "  scurtatura veche redenumita: $f -> *$SufixScurtatura"
    }
  }
  if (-not (Test-Path -LiteralPath $ScurtaturaNoua)) {
    $cmd = @(
      '@echo off',
      'rem Porneste ce lipseste pe serverul AI (Edge 9333 / 9334 / 9335 cu taburile lor, sarcinile cazute) - porneste_tot, PR #1466.',
      'rem Nu deschide, nu inchide si nu reincarca taburi intr-un Edge deja pornit (le raporteaza).',
      ('"{0}" -NoProfile -ExecutionPolicy Bypass -File "{1}"' -f $ps, (Join-Path $DosarInstalat 'porneste_tot.ps1')),
      'pause'
    )
    [IO.File]::WriteAllLines($ScurtaturaNoua, $cmd, (New-Object Text.ASCIIEncoding))
    $scurtaturaNouaFacuta = $true
    J "  scurtatura noua: $ScurtaturaNoua"
  }
  J 'URMEAZA: proba_inainte.ps1 (ne-elevat), apoi repornirea de proba cu Razvan de fata'
  Stop-Jurnal $true
  exit 0
} catch {
  $m = $_.Exception.Message
  J "EROARE: $m - revin la starea de dinainte"
  # r3 (Jakarinos r2 P1): sarcinile noi dezactivate si orice porneste_tot in curs oprit si dovedit oprit, INAINTE de stergere / reactivare
  $oprit = $false
  try { $oprit = Stop-PornireNoua 60 } catch { J "  nu pot opri / verifica porneste_tot: $($_.Exception.Message)" }
  foreach ($n in $create) { try { Unregister-ScheduledTask -TaskPath '\' -TaskName $n -Confirm:$false; J "  revenire: sarcina '$n' scoasa" } catch { J "  REVENIRE ESUATA pentru '$n': $($_.Exception.Message)" } }
  # r2 (Jakarinos r1 P1): lansatorii vechi se reactiveaza DOAR daca s-a confirmat ca sarcina noua de pornire nu mai exista
  # (altfel ar fi doi lansatori automati pe aceleasi profiluri Edge); neconfirmat = revenire INCOMPLETA, lansatorii vechi raman opriti
  $nouaPrezenta = $true
  try { $nouaPrezenta = [bool](Get-SarcinaRadacina $SarcinaPornire) } catch { J "  nu pot confirma lipsa sarcinii '$SarcinaPornire': $($_.Exception.Message)" }
  if ($dezactivate.Count -and -not $oprit) { J "  REVENIRE INCOMPLETA: oprirea lui porneste_tot nu e dovedita - NU reactivez lansatorii vechi ($($dezactivate -join ', ')); reia dezinstaleaza_sarcina_logare.ps1" }
  elseif ($dezactivate.Count -and $nouaPrezenta) { J "  REVENIRE INCOMPLETA: '$SarcinaPornire' exista sau nu se poate verifica - NU reactivez lansatorii vechi ($($dezactivate -join ', ')); lamureste de mana / dezinstaleaza_sarcina_logare.ps1" }
  elseif ($dezactivate.Count) { foreach ($n in $dezactivate) { try { [void](Enable-ScheduledTask -TaskPath '\' -TaskName $n); J "  revenire: '$n' reactivata" } catch { J "  REVENIRE ESUATA pentru '$n': $($_.Exception.Message)" } } }
  foreach ($f in $redenumite) { try { Rename-Item -LiteralPath ($f + $SufixScurtatura) -NewName (Split-Path -Leaf $f); J "  revenire: $f pusa la loc" } catch { J "  REVENIRE ESUATA pentru $f" } }
  if ($scurtaturaNouaFacuta) { try { Remove-Item -LiteralPath $ScurtaturaNoua; J '  revenire: scurtatura noua scoasa' } catch {} }
  Stop-Jurnal $false $m
  exit 1
}
