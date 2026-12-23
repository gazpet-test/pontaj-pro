# porneste_tot.ps1 - pornirea idempotenta a serverului AI dupa logare (propunere Rocky; NU e instalat). r2 dupa Jakarinos r1.
# Ordinea = ordinea din componente.json. Pentru fiecare componenta foloseste ACEEASI evaluare ca verifica_pornire.ps1 (Get-StareSigura).
#
# Ce face (doar ce lipseste, pe o stare RECITITA imediat inaintea fiecarei actiuni):
#   - Edge CDP oprit (nici portul, nici profilul in uz, toate liniile de comanda Edge citibile) -> il porneste cu profilul lui, CDP doar
#     pe 127.0.0.1 si TOATE taburile din config (URL-uri pe linia de comanda: browser nou = taburi noi, nimic existent atins).
#     Daca Edge-ul tine un cont WhatsApp si garda WhatsApp e ocupata (lacat / mentenanta / lucru manual) -> AMANAT, reincercat in aceeasi rulare.
#     Lansarea sta sub un mutex pe profil; starea se reciteste sub mutex chiar inaintea lansarii.
#   - proces / port / punti lipsa -> porneste SARCINA programata existenta (Start-ScheduledTask), cel mult o data pe rulare.
# Ce NU face: nu deschide / inchide / reincarca taburi intr-un Edge deja pornit (lipsurile se raporteaza), nu opreste nimic,
#   nu porneste servicii, nu trimite mesaje, nu citeste secrete, nu creeaza sarcini.
# Premisa instalarii: porneste_tot e SINGURUL lansator automat al profilurilor Edge din config (sarcinile vechi care lanseaza Edge la logare
#   se dezactiveaza la instalare; scurtaturile manuale se inlocuiesc cu porneste_tot). Mutexul nu poate opri un lansator care nu-l foloseste.
# -Simulare: o singura trecere, spune ce AR face, NU scrie nimic pe disc (nici jurnal), nu asteapta.
# Iesire: 0 = obligatoriile OK la final; 1 = ceva obligatoriu lipseste; 2 = necunoscut / eroare / alta instanta ruleaza.
param([string]$Config = '', [switch]$Simulare)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$aici = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Config) { $Config = Join-Path $aici 'componente.json' }
. (Join-Path $aici 'pornire_lib.ps1')

$script:Jurnal = $null
$script:AsteptareCdpS = 60
function Scrie([string]$m) {
  $linie = '{0} {1}{2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $(if ($Simulare) { '[SIMULARE] ' } else { '' }), (ConvertTo-TextSigur $m)
  [Console]::Out.WriteLine($linie)   # nu pe pipeline (functiile care intorc valori nu trebuie sa intoarca si textul)
  if ($script:Jurnal -and -not $Simulare) { try { [IO.File]::AppendAllText($script:Jurnal, $linie + "`r`n", (New-Object Text.UTF8Encoding $false)) } catch {} }
}

# Punctul unic prin care se lanseaza un proces Edge (testele il inlocuiesc).
function Invoke-LansareEdge([string]$Exe, [string[]]$Argumente) { Start-Process -FilePath $Exe -ArgumentList $Argumente | Out-Null }
# Punctul unic prin care se porneste o sarcina (testele il inlocuiesc).
function Invoke-PornesteSarcina([string]$Cale, [string]$Nume) { Start-ScheduledTask -TaskPath $Cale -TaskName $Nume }

# Edge: garda WhatsApp + mutex pe profil + recitirea starii sub mutex + lansare + asteptarea CDP. Intoarce LANSAT | AMANAT | NIMIC | ESEC.
function Invoke-ComponentaEdge($c, $cfg) {
  $lac = [string](Get-Camp $c 'lacat_wa')
  $ocupat = Get-OcupatWa ([string]$cfg.dosar_lacat_wa) $lac ([string]$cfg.fisier_wa_manual) (Get-Date)
  if ($ocupat) { Scrie "$($c.id): AMANAT - $ocupat"; return 'AMANAT' }
  # mutex pe PROFILUL canonic, in spatiul Global (aceeasi excludere din orice sesiune Windows)
  $mx = New-Object Threading.Mutex($false, (Get-NumeMutexProfil ([string]$c.profil)))
  $am = $false
  try {
    try { $am = $mx.WaitOne(30000) } catch [Threading.AbandonedMutexException] { $am = $true }
    if (-not $am) { Scrie "$($c.id): alt lansator tine profilul - AMANAT"; return 'AMANAT' }
    # starea RECITITA sub mutex, chiar inaintea lansarii (alt lansator / un om putea porni profilul intre timp)
    $r = Get-StareSigura $c $cfg (Get-InstantaneuProcese) (Get-Date)
    if ($r.actiune -ne 'porneste_edge') { Scrie "$($c.id): la recitire: $($r.stare) - $($r.detaliu); nu lansez"; return 'NIMIC' }
    $ocupat = Get-OcupatWa ([string]$cfg.dosar_lacat_wa) $lac ([string]$cfg.fisier_wa_manual) (Get-Date)
    if ($ocupat) { Scrie "$($c.id): AMANAT - $ocupat"; return 'AMANAT' }
    $arg = Get-ArgumenteEdge $c
    if ($Simulare) { Scrie "$($c.id): AR PORNI Edge pe $($c.port) cu $(@($c.taburi).Count) tab(uri) din config"; return 'NIMIC' }
    Scrie "$($c.id): pornesc Edge pe $($c.port) cu $(@($c.taburi).Count) tab(uri)"
    Invoke-LansareEdge ([string]$cfg.edge_exe) $arg
    $pana = (Get-Date).AddSeconds($script:AsteptareCdpS)
    while ((Get-Date) -lt $pana) { if (Test-CdpRaspunde ([int]$c.port)) { Scrie "$($c.id): CDP raspunde"; return 'LANSAT' }; Start-Sleep -Seconds 2 }
    # nu se relanseaza: la trecerea urmatoare profilul apare "deschis fara CDP" (LIPSA, de vazut de un om), nu "oprit"
    Scrie "$($c.id): CDP nu raspunde dupa $($script:AsteptareCdpS) s - nu relansez"; return 'ESEC'
  } finally { if ($am) { $mx.ReleaseMutex() }; $mx.Dispose() }
}

function Invoke-ComponentaSarcina($c, $cfg, $Pornite) {
  $nume = [string](Get-Camp $c 'sarcina')
  if (-not $nume) { return 'NIMIC' }
  if ($Pornite.ContainsKey($nume)) { return 'NIMIC' }   # cel mult o pornire pe rulare
  $t = Find-Sarcina (Get-SarciniToate) $nume
  $s = Split-NumeSarcina $nume
  if (-not $t) { Scrie "$($c.id): sarcina '$($s.nume)' nu exista - nu pornesc nimic altceva"; return 'NIMIC' }
  if ([string]$t.State -eq 'Disabled') { Scrie "$($c.id): sarcina '$($s.nume)' e dezactivata - o las asa (decizie umana)"; return 'NIMIC' }
  if ([string]$t.State -eq 'Running') { Scrie "$($c.id): sarcina '$($s.nume)' ruleaza deja (componenta lipsa ramane in grija ei)"; return 'NIMIC' }
  if ($Simulare) { Scrie "$($c.id): AR PORNI sarcina '$($s.nume)'"; return 'NIMIC' }
  $Pornite[$nume] = 1
  Invoke-PornesteSarcina $s.cale $s.nume
  Scrie "$($c.id): pornita sarcina '$($s.nume)'"
  'LANSAT'
}

# O trecere peste toate componentele; intoarce @{ actiuni; amanate; in_asteptare } (in_asteptare = componente pornite in aceasta
# rulare care inca nu sunt OK: se mai asteapta disponibilitatea lor, fara a le porni din nou).
function Invoke-Trecere($cfg, [int]$Nr, $Pornite) {
  $act = 0; $am = 0; $ast = 0
  foreach ($c in @($cfg.componente)) {
    try {
      $r = Get-StareSigura $c $cfg (Get-InstantaneuProcese) (Get-Date)
      if ($c.tip -eq 'retea' -and $r.stare -ne 'OK' -and $Nr -eq 1 -and -not $Simulare) {
        $max = if ((Get-Camp $c 'asteptare_max_s') -is [int]) { [int]$c.asteptare_max_s } else { 600 }
        $pana = (Get-Date).AddSeconds($max)
        while ($r.stare -ne 'OK' -and (Get-Date) -lt $pana) { Start-Sleep -Seconds 15; $r = Get-StareSigura $c $cfg @() (Get-Date) }
      }
      Scrie ("{0}: {1} - {2}" -f $c.id, $r.stare, $r.detaliu)
      $cheie = "componenta:$($c.id)"
      if ($r.stare -ne 'OK' -and $Pornite.ContainsKey($cheie)) { $ast++; continue }   # pornita deja in aceasta rulare: doar asteptam
      $rez = switch ($r.actiune) {
        'porneste_edge' { Invoke-ComponentaEdge $c $cfg }
        'porneste_sarcina' { Invoke-ComponentaSarcina $c $cfg $Pornite }
        default { 'NIMIC' }
      }
      if ($rez -eq 'LANSAT') { $act++; $Pornite[$cheie] = 1 } elseif ($rez -eq 'AMANAT') { $am++ }
    } catch { Scrie ("{0}: EROARE {1}" -f $c.id, $_.Exception.GetType().Name) }
  }
  @{ actiuni = $act; amanate = $am; in_asteptare = $ast }
}

# incarcat cu ". porneste_tot.ps1" (teste_pornire.ps1): doar functiile, fara rularea de mai jos
if ($MyInvocation.InvocationName -eq '.') { return }

$mutex = $null; $aMutex = $false
try {
  $cfg = Read-ConfigPornire $Config
  $jr = [string](Get-Camp $cfg 'jurnal')
  if ($jr -and -not $Simulare) {
    $script:Jurnal = $jr
    $dj = Split-Path -Parent $jr; if (-not (Test-Path -LiteralPath $dj)) { New-Item -ItemType Directory -Path $dj -Force | Out-Null }
  }
  $mutex = New-Object Threading.Mutex($false, 'Local\GazpetPornesteTot')
  try { $aMutex = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $aMutex = $true }
  if (-not $aMutex) { Scrie 'alta instanta porneste_tot ruleaza - ies'; exit 2 }
  $reluari = if ((Get-Camp $cfg 'reluari') -is [int]) { [int]$cfg.reluari } else { 5 }
  $pauza = if ((Get-Camp $cfg 'pauza_reluare_s') -is [int]) { [int]$cfg.pauza_reluare_s } else { 300 }
  if ($Simulare) { $reluari = 0 }
  Scrie "START porneste_tot ($(@($cfg.componente).Count) componente, cel mult $reluari reluari)"
  $pornite = @{}
  for ($nr = 1; $nr -le $reluari + 1; $nr++) {
    $t = Invoke-Trecere $cfg $nr $pornite
    if ($t.actiuni -eq 0 -and $t.amanate -eq 0 -and $t.in_asteptare -eq 0) { break }
    if ($nr -le $reluari) {
      # dupa o pornire / cat se asteapta o componenta pornita: pauza scurta; dupa o amanare: pauza lunga
      $s = if ($t.amanate -gt 0) { $pauza } else { [Math]::Min(60, $pauza) }
      Scrie "trecerea $nr`: $($t.actiuni) porniri, $($t.amanate) amanari, $($t.in_asteptare) in asteptare - reiau peste $s s"
      Start-Sleep -Seconds $s
    } else { Scrie "dupa $nr treceri: $($t.amanate) amanari, $($t.in_asteptare) in asteptare - raman pentru verificare / rularea urmatoare" }
  }
  $procese = Get-InstantaneuProcese
  $fin = @(foreach ($c in @($cfg.componente)) { Get-StareSigura $c $cfg $procese (Get-Date) })
  $agg = Get-StareAgregata $fin
  foreach ($r in @($fin | Where-Object { $_.stare -ne 'OK' })) { Scrie ("FINAL {0}{1}: {2} - {3}" -f $r.id, $(if ($r.obligatoriu) { '' } else { ' (optional)' }), $r.stare, $r.detaliu) }
  Scrie "GATA porneste_tot: $agg"
  exit (Get-CodIesire $agg)
} catch {
  Scrie ("EROARE porneste_tot: " + $_.Exception.Message)
  exit 2
} finally {
  if ($mutex) { if ($aMutex) { try { $mutex.ReleaseMutex() } catch {} }; $mutex.Dispose() }
}
