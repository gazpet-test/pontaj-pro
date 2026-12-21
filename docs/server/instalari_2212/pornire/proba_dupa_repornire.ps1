# proba_dupa_repornire.ps1 - Pornire automata, proba DUPA repornirea de proba (NE-elevat, doar citire). Pe fiecare punct: OK / LIPSA / NECUNOSCUT.
#   repornire   Windows a pornit DUPA fotografia din proba_inainte.ps1
#   logare      contul s-a logat la cel mult 5 minute dupa pornire (explorer.exe din sesiunea noastra) SI Razvan confirma ca nu a
#               tastat parola la ecranul de logare (-LogareAutomataConfirmata DA); fara confirmare = NECUNOSCUT
#   blocare     sarcina "Blocare ecran la logare (Gazpet)" a rulat dupa pornire cu codul 0 (= blocare CONFIRMATA prin WTS)
#   pornire     sarcina "Pornire server (Gazpet)" a rulat dupa pornire; codul ei (0 = tot OK, 1 = ceva lipsa, 2 = necunoscut) +
#               ultimele linii din porneste_tot.log
#   componente  verifica_pornire.ps1 (instalat): OK / LIPSA / NECUNOSCUT pe fiecare componenta (Edge-uri cu taburi, punti, NAS ...)
#   vechi       lansatorii vechi au ramas dezactivati
# Iesire: 0 + "OK proba_dupa_repornire" (totul OK) / 1 + "EROARE proba_dupa_repornire LIPSA: ..." / 2 + "... NECUNOSCUT: ...".
# -AsteaptaMin N: daca "Pornire server" inca ruleaza, asteapta cel mult N minute (implicit 0 = raporteaza imediat).
param([int]$AsteaptaMin = 0, [ValidateSet('', 'DA')][string]$LogareAutomataConfirmata = '')
$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'comun\comun_N.ps1')
. (Join-Path $PSScriptRoot 'variabile_pornire.ps1')
. (Join-Path $PSScriptRoot 'functii_pornire_N.ps1')
Start-Jurnal $PSScriptRoot 'proba_dupa_repornire'
$PS = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$Rez = [ordered]@{}
function Set-Punct([string]$k, [string]$st, [string]$det) { $Rez[$k] = $st; J ("{0,-11} {1,-11} {2}" -f $k, $st, $det) }
try {
  $fFoto = Join-Path $script:DirJurnal 'proba_inainte_ultima.json'
  $boot = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
  # repornire
  if (-not (Test-Path -LiteralPath $fFoto)) { Set-Punct 'repornire' 'NECUNOSCUT' 'lipseste fotografia din proba_inainte.ps1' }
  else {
    $foto = Get-Content -LiteralPath $fFoto -Raw | ConvertFrom-Json
    if ($boot -gt [datetime]$foto.ora) { Set-Punct 'repornire' 'OK' "Windows pornit la $($boot.ToString('HH:mm:ss')) (proba_inainte la $(([datetime]$foto.ora).ToString('HH:mm:ss')))" }
    else { Set-Punct 'repornire' 'LIPSA' "ultima pornire $($boot.ToString('yyyy-MM-dd HH:mm')) e INAINTE de proba_inainte: serverul nu a fost repornit" }
  }
  # logare
  $ses = (Get-Process -Id $PID).SessionId
  $ex = @(Get-Process -Name explorer -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $ses } | Sort-Object StartTime | Select-Object -First 1)
  if (-not $ex.Count -or -not $ex[0].StartTime) { Set-Punct 'logare' 'NECUNOSCUT' 'nu gasesc explorer.exe in sesiune' }
  else {
    # r2 (Jakarinos r1 P1): ora singura nu deosebeste logarea automata de una manuala rapida -> OK DOAR cu confirmarea explicita a lui Razvan
    $dm = ($ex[0].StartTime - $boot).TotalMinutes
    if ($dm -lt 0 -or $dm -gt 5) { Set-Punct 'logare' 'NECUNOSCUT' ("sesiunea a pornit la {0:N1} min dupa Windows (peste 5 min: logare manuala sau autologon esuat?)" -f $dm) }
    elseif ($LogareAutomataConfirmata -ne 'DA') { Set-Punct 'logare' 'NECUNOSCUT' ("sesiunea a pornit la {0:N1} min dupa Windows; lipseste confirmarea lui Razvan (-LogareAutomataConfirmata DA = nu a tastat parola la ecranul de logare)" -f $dm) }
    else { Set-Punct 'logare' 'OK' ("sesiunea a pornit la {0:N1} min dupa Windows; Razvan confirma: fara parola la ecranul de logare" -f $dm) }
  }
  # blocare
  $bl = Get-RulareSarcina $SarcinaBlocare
  if (-not $bl) { Set-Punct 'blocare' 'LIPSA' "sarcina '$SarcinaBlocare' nu exista" }
  elseif (-not $bl.ultima -or $bl.ultima -lt $boot) { Set-Punct 'blocare' 'LIPSA' 'sarcina NU a rulat dupa pornire' }
  elseif ($bl.cod -eq 0) { Set-Punct 'blocare' 'OK' ("rulata la {0:HH:mm:ss}, cod 0 = blocare confirmata" -f $bl.ultima) }
  elseif ($bl.cod -eq 1) { Set-Punct 'blocare' 'LIPSA' 'cod 1 = blocarea NU s-a confirmat in 15 s' }
  else { Set-Punct 'blocare' 'NECUNOSCUT' ("cod 0x{0:X}" -f $bl.cod) }
  $b = Invoke-Proces $PS @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $DosarInstalat 'blocheaza_ecran.ps1'), '-DoarVerifica') 'blocare_acum' 60
  J ("            sesiunea ACUM: {0} (DEBLOCAT e normal daca Razvan s-a logat la consola sa vada)" -f ((@($b.out) -join ' ').Trim()))
  # pornire
  $po = Get-RulareSarcina $SarcinaPornire
  if ($po -and $po.stare -eq 'Running' -and $AsteaptaMin -gt 0) {
    $pana = (Get-Date).AddMinutes($AsteaptaMin)
    while ((Get-Date) -lt $pana -and (Get-RulareSarcina $SarcinaPornire).stare -eq 'Running') { Start-Sleep -Seconds 20 }
    $po = Get-RulareSarcina $SarcinaPornire
  }
  if (-not $po) { Set-Punct 'pornire' 'LIPSA' "sarcina '$SarcinaPornire' nu exista" }
  elseif (-not $po.ultima -or $po.ultima -lt $boot) { Set-Punct 'pornire' 'LIPSA' 'sarcina NU a rulat dupa pornire (porneste la logare + 2 min)' }
  elseif ($po.stare -eq 'Running') { Set-Punct 'pornire' 'NECUNOSCUT' 'porneste_tot inca ruleaza (reia cu -AsteaptaMin 20)' }
  elseif ($po.cod -eq 0) { Set-Punct 'pornire' 'OK' ("rulata la {0:HH:mm:ss}, cod 0 (porneste_tot: tot ce e obligatoriu e OK)" -f $po.ultima) }
  elseif ($po.cod -eq 1) { Set-Punct 'pornire' 'LIPSA' 'cod 1: porneste_tot a terminat cu ceva obligatoriu lipsa (vezi jurnalul si componentele)' }
  else { Set-Punct 'pornire' 'NECUNOSCUT' ("cod 0x{0:X}" -f $po.cod) }
  $cfg = Get-Content -LiteralPath (Join-Path $DosarInstalat 'componente.json') -Raw | ConvertFrom-Json
  $jr = [string]$cfg.jurnal
  if ($jr -and (Test-Path -LiteralPath $jr)) {
    $linii = @(Get-Content -LiteralPath $jr -Encoding UTF8 | Where-Object { $_ -match '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} ' -and ([datetime]$_.Substring(0, 19)) -ge $boot })
    J "            porneste_tot.log dupa pornire ($($linii.Count) linii, ultimele 25):"
    J-Linii ($linii | Select-Object -Last 25) '              '
  } else { J "            porneste_tot.log lipseste ($jr)" }
  # componente
  $v = Invoke-Proces $PS @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $DosarInstalat 'verifica_pornire.ps1')) 'verifica' 300
  J-Linii $v.out '            '
  $vj = Invoke-Proces $PS @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $DosarInstalat 'verifica_pornire.ps1'), '-Json') 'verifica_json' 300
  @($vj.out) | Set-Content -LiteralPath (Join-Path $script:DirJurnal ("proba_dupa_verifica_{0}.json" -f $script:Id)) -Encoding UTF8
  try {
    $V = Test-JsonVerifica $vj.out $vj.cod (@($cfg.componente).Count)
    Set-Punct 'componente' $V.stare $(if ($V.rele.Count) { 'obligatorii: ' + ($V.rele -join ', ') } else { 'toate obligatoriile OK' })
  } catch { Set-Punct 'componente' 'NECUNOSCUT' ('verificarea nu s-a putut citi: ' + $_.Exception.Message) }
  # vechi
  $act = @($SarciniVechi | Where-Object { $t = Get-SarcinaRadacina $_; $t -and [string]$t.State -ne 'Disabled' })
  if ($act.Count) { Set-Punct 'vechi' 'LIPSA' ('lansatori vechi activi: ' + ($act -join ', ')) } else { Set-Punct 'vechi' 'OK' 'lansatorii vechi au ramas dezactivati' }
  J 'Raman la om / sesiuni (nu le face scriptul): QR WhatsApp daca o sesiune s-a pierdut; login claude / Gemini daca au expirat; supravegherile coordonatoarei (le re-armeaza ea); clona PG din WSL la nevoie.'
  $lips = @($Rez.Keys | Where-Object { $Rez[$_] -eq 'LIPSA' })
  $nec = @($Rez.Keys | Where-Object { $Rez[$_] -eq 'NECUNOSCUT' })
  if ($lips.Count) { Stop-Jurnal $false ('LIPSA: ' + ($lips -join ', ')); exit 1 }
  if ($nec.Count) { Stop-Jurnal $false ('NECUNOSCUT: ' + ($nec -join ', ')); exit 2 }
  Stop-Jurnal $true
  exit 0
} catch {
  Stop-Jurnal $false ('NECUNOSCUT: eroare a probei: ' + $_.Exception.Message)
  exit 2
}
