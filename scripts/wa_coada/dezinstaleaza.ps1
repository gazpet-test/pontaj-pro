# Dezinstalarea cozii WhatsApp (pasul 1). O ruleaza coordonatoarea / owner-ul, NU o sesiune de cod. PowerShell 5.1.
#   powershell -NoProfile -ExecutionPolicy Bypass -File dezinstaleaza.ps1 -DosarInstalare C:\ProgramData\Gazpet\wa-coada -DosarCoada C:\Users\Public\paw-data\wa_coada [-StergeTask]
# Ce face, in ordine:
#   1. pune OPRIT in dosarul cozii: executorul nu mai incepe nicio trecere, iar o trecere in curs nu mai lanseaza nimic (OPRIT e reverificat inaintea
#      fiecarei lansari); `adauga` refuza (REFUZ_OPRIT);
#   2. asteapta ca trecerea in curs sa se termine (lacatul executor.lock liber), cel mult 10 minute;
#   3. asteapta ca uneltele lansate de coada (wa_send / wa_citeste / sonda: procese cu dosarul `lucru` al cozii in linia de comanda) sa se termine,
#      cel mult 15 minute: o unealta deja pornita isi termina trimiterea (OPRIT nu o poate opri dupa lansare);
#   4. cu -StergeTask: sterge task-ul din Task Scheduler (fara -StergeTask doar il dezactiveaza);
#   5. arhiveaza coada: copie COERENTA a bazei (API-ul de backup SQLite, prin wa_coada.py arhiveaza) + jurnal + mail_de_trimis, intr-un dosar datat;
#      lista mesajelor ramase netrimise se citeste din ARHIVA (nu din configurare). Nu sterge nimic din coada si nu atinge lacatul tab-ului WhatsApp.
# Revenirea: scoate OPRIT si reactiveaza task-ul.
param(
  [Parameter(Mandatory = $true)][string]$DosarInstalare,
  [Parameter(Mandatory = $true)][string]$DosarCoada,
  [string]$NumeTask = 'WA coada (Gazpet)',
  [string]$Python = 'C:\Program Files\Python313\python.exe',
  [switch]$StergeTask
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $DosarCoada -PathType Container)) { Write-Output "REFUZ: dosarul cozii nu exista: $DosarCoada"; exit 2 }
$modul = Join-Path $DosarInstalare 'wa_coada.py'
if (-not (Test-Path -LiteralPath $modul -PathType Leaf)) { Write-Output "REFUZ: wa_coada.py lipseste din $DosarInstalare"; exit 2 }

# 1. oprirea
$oprit = Join-Path $DosarCoada 'OPRIT'
if (-not (Test-Path -LiteralPath $oprit)) { New-Item -ItemType File -Path $oprit | Out-Null }
Write-Output "OPRIT pus: $oprit"

# 2. trecerea in curs: executor.lock e blocat (octetul 0) cat ruleaza o trecere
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

# 3. uneltele lansate de coada (linia lor de comanda contine fisierul de mesaj din <DosarCoada>\lucru, sau sunt cititorul / sonda pornite de executor)
$lucru = (Join-Path $DosarCoada 'lucru').ToLowerInvariant()
$ramase = 1
for ($i = 0; $i -lt 180; $i++) {
  $proc = @(Get-CimInstance Win32_Process -Filter "Name like 'python%'" | Where-Object {
      $cl = [string]$_.CommandLine
      $cl.ToLowerInvariant().Contains($lucru) -or ($cl -match 'wa_citeste\.py' -and $cl -match '--media' -and $cl -match '--n 60') -or ($cl -match 'wa_coada_sonda\.py')
    })
  $ramase = $proc.Count
  if ($ramase -eq 0) { break }
  Start-Sleep -Seconds 5
}
if ($ramase -ne 0) { Write-Output "ATENTIE: $ramase unelte lansate de coada inca ruleaza dupa 15 minute; OPRIT ramane pus, reia mai tarziu."; exit 3 }

# 4. task-ul
$t = Get-ScheduledTask -TaskName $NumeTask -ErrorAction SilentlyContinue
if ($null -eq $t) { Write-Output "Task-ul '$NumeTask' nu exista." }
elseif ($StergeTask) { Unregister-ScheduledTask -TaskName $NumeTask -Confirm:$false; Write-Output "Task-ul '$NumeTask' a fost sters." }
else { Disable-ScheduledTask -TaskName $NumeTask | Out-Null; Write-Output "Task-ul '$NumeTask' a fost dezactivat (nu sters)." }

# 5. arhiva: baza prin API-ul de backup SQLite (coerenta chiar daca un cititor e deschis), restul copiat
$arhiva = Join-Path $DosarCoada ('arhiva_' + (Get-Date -Format 'yyyyMMdd_HHmmss'))
New-Item -ItemType Directory -Path $arhiva | Out-Null
$bazaArhiva = Join-Path $arhiva 'coada.sqlite'
if (Test-Path -LiteralPath (Join-Path $DosarCoada 'coada.sqlite')) {
  & $Python -I -X utf8 $modul arhiveaza --dosar $DosarCoada --tinta $bazaArhiva
  if ($LASTEXITCODE -ne 0) { Write-Output 'EROARE: arhivarea bazei a esuat; coada ramane oprita si neatinsa.'; exit 4 }
}
foreach ($n in @('jurnal', 'mail_de_trimis', 'executor_heartbeat.json')) {
  $p = Join-Path $DosarCoada $n
  if (Test-Path -LiteralPath $p) { Copy-Item -LiteralPath $p -Destination $arhiva -Recurse }
}
Write-Output "Arhiva: $arhiva"
if (Test-Path -LiteralPath $bazaArhiva) {
  Write-Output 'Mesaje ramase de trimis (din arhiva; nu mai pleaca):'
  & $Python -I -X utf8 $modul listeaza --dosar $arhiva --stare de_trimis
  Write-Output 'Mesaje cu stare necunoscuta (verifica pe telefon):'
  & $Python -I -X utf8 $modul listeaza --dosar $arhiva --stare incert
  Write-Output 'Mesaje lansate fara rezultat inregistrat (in_curs; verifica pe telefon):'
  & $Python -I -X utf8 $modul listeaza --dosar $arhiva --stare in_curs
}
Write-Output 'GATA: coada oprita. Fisierele din dosarul de instalare raman (sterge-le manual daca nu mai e nevoie de ele).'
exit 0
