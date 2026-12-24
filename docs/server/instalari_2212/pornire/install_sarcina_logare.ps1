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
# Verificarile preliminare (cont, fisiere instalate, sarcini / scurtaturi deja existente) refuza FARA sa schimbe nimic. O eroare dupa
# inceperea schimbarilor = revenire automata DOAR a ce a schimbat acest apel, sub bariera porneste_tot (fara bariera: nimic vechi reactivat).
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
# r4 (Jakarinos r3 P1): verificarile PRELIMINARE sunt in afara tranzactiei - un refuz aici nu atinge nimic (nici sarcinile existente)
try {
  if ($env:USERNAME -ne $Operator) { throw "se ruleaza din contul $Operator (acum: $env:USERNAME)" }
  Assert-PornireInstalata
  foreach ($n in @($SarcinaBlocare, $SarcinaPornire)) { if (Get-SarcinaRadacina $n) { throw "sarcina '$n' exista deja - nimic schimbat (reinstalare: intai dezinstaleaza_sarcina_logare.ps1)" } }
  foreach ($f in $ScurtaturiVechi) { if ((Test-Path -LiteralPath $f) -and (Test-Path -LiteralPath ($f + $SufixScurtatura))) { throw "exista deja $f$SufixScurtatura - nimic schimbat, lamureste de mana" } }
  if (Test-Path -LiteralPath $ScurtaturaNoua) { throw "exista deja $ScurtaturaNoua - nimic schimbat, lamureste de mana" }
} catch {
  Stop-Jurnal $false ('REFUZ PRELIMINAR (nimic schimbat): ' + $_.Exception.Message)
  exit 1
}
# tranzactia: de aici, revenirea atinge DOAR ce a schimbat acest apel ($dezactivate / $create / $redenumite / scurtatura noua)
try {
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
  $create.Add($SarcinaBlocare)
  [void](Register-ScheduledTask -TaskPath '\' -TaskName $SarcinaBlocare -Action $a1 -Trigger $t1 -Principal $pr -Settings $s1 -Description 'Blocheaza ecranul imediat dupa logarea automata si verifica blocarea (WTS). Sesiunea ramane logata. PR #1466.')
  $a2 = New-ScheduledTaskAction -Execute $conhost -Argument (Get-ArgSarcina $ps (Join-Path $DosarInstalat 'porneste_tot.ps1'))
  $t2 = New-ScheduledTaskTrigger -AtLogOn -User $user; $t2.Delay = 'PT2M'
  $s2 = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 45) -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  $create.Add($SarcinaPornire)
  [void](Register-ScheduledTask -TaskPath '\' -TaskName $SarcinaPornire -Action $a2 -Trigger $t2 -Principal $pr -Settings $s2 -Description 'Porneste doar ce lipseste pe serverul AI (Edge 9333/9334/9335 cu taburile lor, sarcinile cazute), dupa componente.json. PR #1466.')
  foreach ($n in @($SarcinaBlocare, $SarcinaPornire)) { Assert-SarcinaNoua $n }
  J "  sarcinile noi create si verificate: '$SarcinaBlocare' (imediat), '$SarcinaPornire' (+2 min)"
  # 4. scurtaturile
  foreach ($f in $ScurtaturiVechi) {
    if (Test-Path -LiteralPath $f) {
      Rename-Item -LiteralPath $f -NewName ((Split-Path -Leaf $f) + $SufixScurtatura)
      $redenumite.Add($f)
      J "  scurtatura veche redenumita: $f -> *$SufixScurtatura"
    }
  }
  $cmd = @(
    '@echo off',
    'rem Porneste ce lipseste pe serverul AI (Edge 9333 / 9334 / 9335 cu taburile lor, sarcinile cazute) - porneste_tot, PR #1466.',
    'rem Nu deschide, nu inchide si nu reincarca taburi intr-un Edge deja pornit (le raporteaza).',
    ('"{0}" -NoProfile -ExecutionPolicy Bypass -File "{1}"' -f $ps, (Join-Path $DosarInstalat 'porneste_tot.ps1')),
    'pause'
  )
  $scurtaturaNouaFacuta = $true
  [IO.File]::WriteAllLines($ScurtaturaNoua, $cmd, (New-Object Text.ASCIIEncoding))
  J "  scurtatura noua: $ScurtaturaNoua"
  J 'URMEAZA: proba_inainte.ps1 (ne-elevat), apoi repornirea de proba cu Razvan de fata'
  Stop-Jurnal $true
  exit $script:CodFinal
} catch {
  $m = $_.Exception.Message
  J "EROARE: $m - revin DOAR la ce a schimbat acest apel"
  $mx = $null
  try {
    # r4 (Jakarinos r3 P1): scurtatura noua (daca a facut-o acest apel) scoasa intai; apoi BARIERA (sarcinile create aici dezactivate,
    # porneste_tot oprit, mutexul lui tinut pana la final). Fara bariera: nimic vechi reactivat, nicio scurtatura veche pusa la loc.
    if ($scurtaturaNouaFacuta -and (Test-Path -LiteralPath $ScurtaturaNoua)) {
      try { Remove-Item -LiteralPath $ScurtaturaNoua; J '  revenire: scurtatura noua scoasa' } catch {
        J "  nu pot scoate scurtatura noua: $($_.Exception.Message) - incerc s-o retrag (redenumire)"
        try { Rename-Item -LiteralPath $ScurtaturaNoua -NewName ((Split-Path -Leaf $ScurtaturaNoua) + '.retras-' + $script:Id); J '  revenire: scurtatura noua retrasa' } catch { J "  nu pot retrage scurtatura noua: $($_.Exception.Message)" }
      }
    }
    # r5 (Jakarinos r4 P1): scurtatura noua trebuie dovedit ABSENTA, altfel ar putea porni porneste_tot dupa reactivarea lansatorilor vechi
    $scurtaturaAbsenta = $false
    try { $scurtaturaAbsenta = -not (Test-Path -LiteralPath $ScurtaturaNoua) } catch { J "  nu pot verifica scurtatura noua: $($_.Exception.Message)" }
    if ($create.Count) { try { $mx = Enter-BarieraPornire 60 } catch { J "  bariera: $($_.Exception.Message)" } }
    foreach ($n in $create) { try { if (Get-SarcinaRadacina $n) { Unregister-ScheduledTask -TaskPath '\' -TaskName $n -Confirm:$false; J "  revenire: sarcina '$n' scoasa" } } catch { J "  REVENIRE ESUATA pentru '$n': $($_.Exception.Message)" } }
    $nouaPrezenta = $true
    try { $nouaPrezenta = @(@($SarcinaBlocare, $SarcinaPornire) | Where-Object { $create -contains $_ } | Where-Object { Get-SarcinaRadacina $_ }).Count -gt 0 } catch { J "  nu pot confirma lipsa sarcinilor noi: $($_.Exception.Message)" }
    $sigur = (-not $nouaPrezenta) -and ($create.Count -eq 0 -or $mx) -and ((-not $scurtaturaNouaFacuta) -or $scurtaturaAbsenta)
    if (-not $sigur) { J "  REVENIRE INCOMPLETA: sarcina noua prezenta, scurtatura noua inca pe Desktop sau porneste_tot neoprit dovedit - NU reactivez lansatorii vechi ($($dezactivate -join ', ')) si NU pun la loc scurtaturile vechi; reia dezinstaleaza_sarcina_logare.ps1" }
    else {
      foreach ($n in $dezactivate) { try { [void](Enable-ScheduledTask -TaskPath '\' -TaskName $n); J "  revenire: '$n' reactivata" } catch { J "  REVENIRE ESUATA pentru '$n': $($_.Exception.Message)" } }
      foreach ($f in $redenumite) { try { Rename-Item -LiteralPath ($f + $SufixScurtatura) -NewName (Split-Path -Leaf $f); J "  revenire: $f pusa la loc" } catch { J "  REVENIRE ESUATA pentru $f" } }
    }
  } finally { Exit-BarieraPornire $mx }
  Stop-Jurnal $false $m
  exit 1
}
