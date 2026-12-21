# Instaleaza sarcina programata "Gazpet - Paznic supravegheri": paznic.py la 10 minute + la logare, pe contul Gazpet-Ai, fara fereastra
# (pythonw.exe nu are consola; paznicul isi porneste procesele copil cu CREATE_NO_WINDOW).
# O instaleaza coordonatoarea impreuna cu Razvan (NU Rocky). Fisierul e doar ASCII (PowerShell 5.1 citeste .ps1 fara BOM ca ANSI).
#   powershell -NoProfile -ExecutionPolicy Bypass -File install_paznic.ps1             # instaleaza / reinstaleaza + o rulare de proba
#   powershell -NoProfile -ExecutionPolicy Bypass -File install_paznic.ps1 -Arata      # starea sarcinii + ultimele randuri din paznic.log
#   powershell -NoProfile -ExecutionPolicy Bypass -File install_paznic.ps1 -Dezinstaleaza
param(
  [switch]$Arata,
  [switch]$Dezinstaleaza,
  [string]$Pythonw = 'C:\Program Files\Python313\pythonw.exe',
  [string]$Script = (Join-Path $PSScriptRoot 'paznic.py')
)
$ErrorActionPreference = 'Stop'
$Nume = 'Gazpet - Paznic supravegheri'
$Dosar = Split-Path -Parent $Script
$Jurnal = Join-Path $Dosar 'paznic.log'

function Ultimele-Randuri {
  if (Test-Path -LiteralPath $Jurnal) { Get-Content -LiteralPath $Jurnal -Encoding UTF8 -Tail 5 } else { 'paznic.log nu exista inca' }
}

if ($Arata) {
  $t = Get-ScheduledTask -TaskName $Nume
  $i = Get-ScheduledTaskInfo -TaskName $Nume
  'Sarcina: {0} | stare {1} | ultima rulare {2} (rezultat {3}) | urmatoarea {4}' -f $t.TaskName, $t.State, $i.LastRunTime, $i.LastTaskResult, $i.NextRunTime
  Ultimele-Randuri
  return
}

if ($Dezinstaleaza) {
  Unregister-ScheduledTask -TaskName $Nume -Confirm:$false
  'DEZINSTALAT: ' + $Nume
  return
}

if ($env:USERNAME -ne 'Gazpet-Ai') { throw ('Sarcina se instaleaza din contul Gazpet-Ai (acum: {0})' -f $env:USERNAME) }
foreach ($f in @($Pythonw, $Script, (Join-Path $Dosar 'registru.tsv'))) {
  if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { throw ('Lipseste: {0}' -f $f) }
}
if (-not (Test-Path -LiteralPath (Join-Path $Dosar 'paznic_config.json'))) {
  Write-Warning 'paznic_config.json lipseste: cutia se scrie, dar alerta WhatsApp va fi notata ca esec (wa_to lipsa).'
}

$user = '{0}\{1}' -f $env:USERDOMAIN, $env:USERNAME
$act = New-ScheduledTaskAction -Execute $Pythonw -Argument ('-I -X utf8 "{0}"' -f $Script) -WorkingDirectory $Dosar
# la 10 minute, la nesfarsit (fara RepetitionDuration = fara termen pe Windows 10/11), plus o rulare la logare (dupa repornire)
$t1 = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) -RepetitionInterval (New-TimeSpan -Minutes 10)
$t2 = New-ScheduledTaskTrigger -AtLogOn -User $user
# Interactive = ruleaza in sesiunea logata a contului, acolo unde stau si supravegherile si Edge-ul cu WhatsApp; fara parola salvata
$pr = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
# IgnoreNew = niciodata doua rulari deodata; limita 45 min > termenul trimiterii WhatsApp din paznic (30 min)
$st = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 45) -StartWhenAvailable `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -Hidden
$desc = 'Strat 3 al supravegherilor coordonatoarei: verifica registru.tsv, scrie in inbox_coordonatoare la veghe oprita > 15 min, ' +
        'un WhatsApp catre owner (07-22) daca e oprita chiar cutia. Fara AI. ' + $Dosar
Register-ScheduledTask -TaskName $Nume -Action $act -Trigger @($t1, $t2) -Principal $pr -Settings $st -Description $desc -Force | Out-Null

# proba: o rulare acum, apoi starea sarcinii si ultimele randuri din jurnal
Start-ScheduledTask -TaskName $Nume
$limita = (Get-Date).AddSeconds(90)
do { Start-Sleep -Seconds 3; $i = Get-ScheduledTaskInfo -TaskName $Nume } while ((Get-ScheduledTask -TaskName $Nume).State -eq 'Running' -and (Get-Date) -lt $limita)
'INSTALAT: {0} | ultima rulare {1} (rezultat {2}) | urmatoarea {3}' -f $Nume, $i.LastRunTime, $i.LastTaskResult, $i.NextRunTime
Ultimele-Randuri
