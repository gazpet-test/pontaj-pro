# Dezinstalarea cozii WhatsApp (pasul 1). O ruleaza coordonatoarea / owner-ul, NU o sesiune de cod.
#   powershell -NoProfile -ExecutionPolicy Bypass -File dezinstaleaza.ps1 -DosarInstalare C:\ProgramData\Gazpet\wa-coada -DosarCoada C:\Users\Public\paw-data\wa_coada [-StergeTask]
# Ce face, in ordine:
#   1. pune OPRIT in dosarul cozii (executorul nu mai porneste nimic, chiar daca task-ul mai ruleaza);
#   2. asteapta ca trecerea in curs (daca exista) sa se termine: lacatul executor.lock liber (cel mult 10 minute);
#   3. cu -StergeTask: sterge task-ul "WA coada (Gazpet)" din Task Scheduler (fara -StergeTask doar il dezactiveaza);
#   4. arhiveaza coada (coada.sqlite + jurnal + mail_de_trimis) intr-un dosar datat; NU sterge nimic din coada si NU atinge lacatul tab-ului WhatsApp.
# Mesajele ramase "de_trimis" NU pleaca dupa dezinstalare; lista lor apare la final (stare din arhiva). Revenirea: scoate OPRIT si reactiveaza task-ul.
param(
  [Parameter(Mandatory = $true)][string]$DosarInstalare,
  [Parameter(Mandatory = $true)][string]$DosarCoada,
  [string]$NumeTask = 'WA coada (Gazpet)',
  [switch]$StergeTask
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $DosarCoada -PathType Container)) { Write-Output "REFUZ: dosarul cozii nu exista: $DosarCoada"; exit 2 }

# 1. oprirea de urgenta
$oprit = Join-Path $DosarCoada 'OPRIT'
if (-not (Test-Path -LiteralPath $oprit)) { New-Item -ItemType File -Path $oprit | Out-Null }
Write-Output "OPRIT pus: $oprit"

# 2. trecerea in curs: lacatul executorului (fisier deschis exclusiv de executor) trebuie sa fie liber
$lacat = Join-Path $DosarCoada 'executor.lock'
$liber = $false
for ($i = 0; $i -lt 120; $i++) {
  if (-not (Test-Path -LiteralPath $lacat)) { $liber = $true; break }
  try {
    $fs = [System.IO.File]::Open($lacat, 'Open', 'ReadWrite', 'ReadWrite')
    try { $fs.Lock(0, 1); $fs.Unlock(0, 1); $liber = $true } catch { $liber = $false } finally { $fs.Close() }
  } catch { $liber = $false }
  if ($liber) { break }
  Start-Sleep -Seconds 5
}
if (-not $liber) { Write-Output 'ATENTIE: o trecere a executorului inca ruleaza dupa 10 minute; OPRIT ramane pus, reia dezinstalarea mai tarziu.'; exit 3 }

# 3. task-ul
$t = Get-ScheduledTask -TaskName $NumeTask -ErrorAction SilentlyContinue
if ($null -eq $t) { Write-Output "Task-ul '$NumeTask' nu exista." }
elseif ($StergeTask) { Unregister-ScheduledTask -TaskName $NumeTask -Confirm:$false; Write-Output "Task-ul '$NumeTask' a fost sters." }
else { Disable-ScheduledTask -TaskName $NumeTask | Out-Null; Write-Output "Task-ul '$NumeTask' a fost dezactivat (nu sters)." }

# 4. arhiva (copie, nu mutare)
$arhiva = Join-Path $DosarCoada ('arhiva_' + (Get-Date -Format 'yyyyMMdd_HHmmss'))
New-Item -ItemType Directory -Path $arhiva | Out-Null
foreach ($n in @('coada.sqlite', 'jurnal', 'mail_de_trimis', 'executor_heartbeat.json')) {
  $p = Join-Path $DosarCoada $n
  if (Test-Path -LiteralPath $p) { Copy-Item -LiteralPath $p -Destination $arhiva -Recurse }
}
Write-Output "Arhiva: $arhiva"
$cfg = Join-Path $DosarInstalare 'wa_coada_config.json'
$mod = Join-Path $DosarInstalare 'wa_coada.py'
if ((Test-Path -LiteralPath $cfg) -and (Test-Path -LiteralPath $mod)) {
  Write-Output 'Mesaje ramase de trimis (nu mai pleaca):'
  & 'C:\Program Files\Python313\python.exe' -I -X utf8 $mod listeaza --config $cfg --stare de_trimis
}
Write-Output 'GATA: coada oprita. Fisierele din dosarul de instalare raman (sterge-le manual daca nu mai e nevoie de ele).'
exit 0
